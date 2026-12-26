"""Exchange bounded Logseq DB Build EDN exports and offline SQLite snapshots."""

from __future__ import annotations

import argparse
from copy import deepcopy
from datetime import date
from itertools import islice
import json
import os
import re
import subprocess
import sys
import tempfile
from math import isfinite
from pathlib import Path
from urllib.parse import quote
from uuid import UUID

from scripts.ingest.obsidian_vault import DOCUMENTS, CoreError, digest, original_bytes
from shared import core_client

SCHEMA = "archeaxis.logseq-db-build-edn/v1"
NATIVE_SCHEMA = {":major": 65, ":minor": 22}
EXPORT = ":logseq.db.sqlite.export/"
MAX_EDN = 512 * 1024
MAX_SQLITE = 4 * 1024 * 1024
MAX_NODES = 350
MAX_ASSET_BYTES = 64 * 1024 * 1024
CLI = "@logseq/cli"
CLI_VERSION = "0.4.3"
EDN_TOKEN = re.compile(r'(?P<skip>[\s,]+|;[^\r\n]*)|"(?:[^"\\]|\\.)*"|#\{|#uuid\b|[{}\[\]]|[^\s,{}\[\]"#;()]+')
NUMERIC = re.compile(r"-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?\Z")
TYPE_MAP = {":checkbox": "boolean", ":number": "number", ":node": "relation"}
ASSET = ":logseq.class/Asset"
UUID_IN_TITLE = re.compile(r"\[\[([0-9a-f-]{36})\]\]")
LOSSES = (
    "Build EDN schema 65.22, graph exports, ordinary pages, nested blocks, single checkbox/number values and UUID node properties.",
    "Only explicit exported UUIDs become native IDs. Other blocks use AAOS position anchors. Built-in pages and unknown metadata remain in the original.",
    "Inline Logseq markup, tags, other property types, graph files and assets remain in the original export. They are not interpreted as active content.",
    "Edited EDN returns a selected existing plain-text block title or single UUID relation from a saved version. Other native graph values and original files are preserved.",
    "No direct SQLite write or sync.",
)


class EdnUuid(str):
    """An explicitly tagged EDN UUID literal."""


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")


def tokens(text):
    pos = 0
    while pos < len(text):
        item = EDN_TOKEN.match(text, pos)
        if item is None:
            raise ValueError("unsupported form in Logseq Build EDN")
        pos = item.end()
        if item.lastgroup != "skip":
            yield item


def parse_edn(raw, *, title_spans=None, property_starts=None):
    """Decode the bounded literal forms emitted by the supported Build EDN exporter."""
    if not 0 < len(raw) <= MAX_EDN:
        raise ValueError("Logseq Build EDN must be at most 512 KiB")
    stream = iter(tokens(raw.decode("utf-8-sig")))
    remaining = 40000

    def value(item, depth=0):
        nonlocal remaining
        remaining -= 1
        if depth > 32 or remaining < 0 or item is None:
            raise ValueError("unexpected end of Logseq Build EDN or form budget exceeded")
        token = item.group()
        if token in {"{", "[", "#{"}:
            end = "]" if token == "[" else "}"
            items = []
            while (child := next(stream, None)) is None or child.group() != end:
                items.append((value(child, depth + 1), child))
            if token != "{":
                values = [parsed for parsed, _ in items]
                return values if token == "[" else {"edn_set": values}
            result = {}
            if len(items) % 2:
                raise ValueError("incomplete map in Logseq Build EDN")
            for (key, key_token), (data, data_token) in zip(items[::2], items[1::2], strict=True):
                if not isinstance(key, str) or key in result:
                    raise ValueError("unsupported or duplicate key in Logseq Build EDN")
                result[key] = data
                if (title_spans is not None and key_token.group() == ":block/title"
                        and data_token.group().startswith('"')):
                    title_spans[id(result)] = data_token.span()
                if property_starts is not None and data_token.group() == "[":
                    property_starts[id(result), key] = data_token.start()
            return result
        if token.startswith('"'):
            return json.loads(token)
        if token == "#uuid":
            data = value(next(stream, None), depth + 1)
            if not isinstance(data, str) or str(UUID(data)) != data:
                raise ValueError("invalid Logseq UUID literal")
            return EdnUuid(data)
        if token.startswith(":"):
            return token
        if token in {"nil", "true", "false"}:
            return {"nil": None, "true": True, "false": False}[token]
        if NUMERIC.fullmatch(token):
            number = json.loads(token)
            if type(number) is int or isfinite(number):
                return number
        raise ValueError("unsupported scalar in Logseq Build EDN")

    root = value(next(stream, None))
    if next(stream, None) is not None or not isinstance(root, dict):
        raise ValueError("select one Logseq Build EDN graph map")
    if root.get(EXPORT + "schema-version") != NATIVE_SCHEMA or root.get(EXPORT + "export-type") != ":graph":
        raise ValueError("supported Logseq profile requires Build EDN graph schema 65.22")
    encoded(root)
    return root


def native_uuid(node):
    value = node.get(":block/uuid")
    if value is not None and not isinstance(value, EdnUuid):
        raise ValueError("invalid native Logseq page or block UUID")
    return value


def supported_properties(graph):
    properties = graph.get(":properties", {})
    if not isinstance(properties, dict) or len(properties) > 60:
        raise ValueError("invalid or oversized Logseq property definitions")
    mapped = {}
    for key, config in properties.items():
        if not isinstance(config, dict):
            raise ValueError("invalid Logseq property definition")
        kind = TYPE_MAP.get(config.get(":logseq.property/type"))
        if kind is None or config.get(":db/cardinality") != ":db.cardinality/one":
            continue
        name = config.get(":block/title")
        if not isinstance(name, str) or not name.strip() or len(name.encode("utf-8")) > 300:
            raise ValueError("invalid Logseq property name")
        mapped[key] = {"property_id": "native-" + digest(key.encode("utf-8"))[:24], "name": name,
                       "kind": kind, "source_payload": {"native_key": key, "native_definition": config}}
    return mapped


def page_title(page, blocks):
    if ":block/title" in page:
        return page[":block/title"]
    if ":build/journal" in page:
        day = page[":build/journal"]
        if type(day) is not int or not 10000101 <= day <= 99991231:
            raise ValueError("invalid Logseq journal day")
        return date.fromisoformat(str(day)).isoformat()
    if (set(page) == {":block/uuid"} and native_uuid(page) and isinstance(blocks, list) and blocks
            and all(isinstance(block, dict) and ASSET in block.get(":build/tags", []) for block in blocks)):
        return "Logseq assets " + page[":block/uuid"]
    return None


def graph_plan(raw, *, title_spans=None, property_starts=None):
    graph = parse_edn(raw, title_spans=title_spans, property_starts=property_starts)
    definitions = supported_properties(graph)
    pages, targets, total = {}, {}, 0

    def register(identifier, page, anchor=None):
        if identifier is not None:
            if identifier in targets:
                raise ValueError("duplicate exported Logseq UUID")
            targets[identifier] = (page, anchor)

    def traverse(nodes, title, parent, lineage, result):
        nonlocal total
        if not isinstance(nodes, list) or len(lineage) > 24:
            raise ValueError("invalid Logseq block list or hierarchy depth")
        for ordinal, block in enumerate(nodes):
            total += 1
            if total > MAX_NODES or not isinstance(block, dict) or not isinstance(block.get(":block/title"), str):
                raise ValueError("invalid or oversized Logseq block contents")
            native = native_uuid(block)
            path = [*lineage, ordinal]
            anchor = native or "logseq-pos-" + digest(encoded([title, path]))[:24]
            register(native, title, anchor)
            result.append({"anchor": anchor, "native_uuid": native, "parent_anchor": parent,
                           "path": path, "native": {key: val for key, val in block.items() if key != ":build/children"}})
            children = block.get(":build/children", [])
            if children:
                traverse(children, title, anchor, path, result)

    source_pages = graph.get(":pages-and-blocks")
    if not isinstance(source_pages, list) or len(source_pages) > 100:
        raise ValueError("invalid or oversized Logseq page list")
    for row in source_pages:
        page = row[":page"]
        attrs = page.get(":build/properties", {})
        if attrs.get(":logseq.property/built-in?") is True:
            continue
        children = row.get(":blocks", [])
        title = page_title(page, children)
        if not isinstance(title, str) or not title.strip() or len(title.encode("utf-8")) > 1024 or title in pages:
            raise ValueError("invalid or repeated Logseq page title")
        identifier = native_uuid(page)
        register(identifier, title)
        blocks = []
        traverse(children, title, None, [], blocks)
        pages[title] = {"native": page, "native_uuid": identifier, "blocks": blocks}
    if not pages:
        raise ValueError("Logseq export contains no ordinary pages")
    return graph, pages, targets, definitions


def file_bytes(path, limit):
    with path.open("rb") as stream:
        raw = stream.read(limit + 1)
    if not 0 < len(raw) <= limit:
        raise ValueError(f"invalid size for {path.name}")
    return raw


def sqlite_edn(raw, node, cli, staging):
    cli = cli.resolve(strict=True)
    node = node.resolve(strict=True)
    metadata = json.loads(file_bytes(cli.parent / "package.json", 64 * 1024))
    if cli.name != "cli.mjs" or metadata.get("name") != CLI or metadata.get("version") != CLI_VERSION:
        raise ValueError("select the installed @logseq/cli@0.4.3 cli.mjs")
    # The official reader opens its input in write-capable mode, so it gets its own private copy.
    environment = {key: val for key, val in os.environ.items() if not key.upper().startswith((
        "LOGSEQ_", "NODE_OPTIONS", "ARCHEAXIS_CORE_", "ORIGINAL_PWD",
    ))}
    with tempfile.TemporaryDirectory(prefix="aaos-logseq-db-", dir=staging) as folder:
        work = Path(folder).resolve()
        snapshot = work / "db.sqlite"
        graph = work / "export.edn"
        snapshot.write_bytes(raw)
        result = subprocess.run(
            [str(node), str(cli), "export-edn", "-g", str(snapshot), "-f", str(graph), "--validate"],
            cwd=work, env=environment, stdin=subprocess.DEVNULL, capture_output=True, timeout=45, check=False,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        if result.returncode != 0:
            raise ValueError(f"official Logseq EDN export failed with exit {result.returncode}")
        if not graph.is_file():
            raise ValueError("official Logseq EDN exporter did not produce a file")
        return file_bytes(graph, MAX_EDN)


def input_graph(path, node, cli, staging):
    extension = path.suffix.lower()
    if extension == ".edn":
        raw = file_bytes(path, MAX_EDN)
        return raw, raw, "build_edn"
    if extension not in {".sqlite", ".db"} or node is None or cli is None:
        raise ValueError("select a Build EDN export, or a closed SQLite export with --node and --logseq-cli")
    if any(path.with_name(path.name + suffix).exists() for suffix in ("-wal", "-journal")):
        raise ValueError("select a closed SQLite export without WAL or journal sidecars")
    raw = file_bytes(path, MAX_SQLITE)
    if not raw.startswith(b"SQLite format 3\x00"):
        raise ValueError("the selected file is not a SQLite snapshot")
    return raw, sqlite_edn(raw, node, cli, staging), "sqlite_via_official_cli"


def store(call, name, raw):
    result = call("POST", "/api/v1/imports", core_client.import_request(name, raw))
    if result["sha256"] != digest(raw):
        raise ValueError("Core returned different Logseq source bytes")
    return {key: result[key] for key in ("source_id", "sha256")}


def save(call, marker, role, key, title, attrs, content):
    request = "logseq-db-build-v1-" + digest(encoded([marker["original"]["sha256"], marker["edn"]["sha256"], role, key]))
    result = call("POST", DOCUMENTS, {"create_request_id": request, "title": title,
                  "source_id": marker["original"]["source_id"], "source_revision": marker["original"]["sha256"],
                  "editor_json": {"type": "doc", "attrs": attrs, "content": content}})
    return {key: result[key] for key in ("document_id", "version", "content_sha256")}


def project_value(raw, kind, targets, ref):
    if kind == "boolean" and type(raw) is bool:
        return raw, None
    if kind == "number" and type(raw) in (float, int) and abs(raw) < 10 ** 15:
        return raw, None
    if kind == "relation" and isinstance(raw, list) and len(raw) == 2 and raw[0] == ":block/uuid" and isinstance(raw[1], EdnUuid):
        if raw[1] in targets:
            return [ref(*targets[raw[1]])], None
        return [], "uuid_target_absent"
    return None, "unsupported_native_value"


def read_assets(directory, pages):
    root = directory.resolve(strict=True)
    if not root.is_dir():
        raise ValueError("select a Logseq assets directory")
    assets = []
    unavailable = []
    remaining = MAX_ASSET_BYTES
    for title, page in pages.items():
        for block in page["blocks"]:
            native = block["native"]
            uuid = block["native_uuid"]
            if not uuid or ASSET not in (native.get(":build/tags") or []):
                continue
            props = native.get(":build/properties", {})
            extension = props.get(":logseq.property.asset/type")
            size = props.get(":logseq.property.asset/size")
            checksum = props.get(":logseq.property.asset/checksum")
            if (not isinstance(extension, str) or not re.fullmatch(r"[a-z0-9]{1,16}", extension)
                    or type(size) is not int or size <= 0
                    or not isinstance(checksum, str) or not re.fullmatch(r"[a-f0-9]{64}", checksum)):
                unavailable.append({"uuid": uuid, "reason": "incomplete_or_unsupported_asset_metadata"})
                continue
            path = root / f"{uuid}.{extension}"
            if path.is_symlink() or path.resolve().parent != root:
                raise ValueError(f"unsafe Logseq asset path: {path.name}")
            if not path.exists():
                unavailable.append({"uuid": uuid, "filename": path.name, "reason": "asset_file_missing"})
                continue
            if not path.is_file() or size > remaining or path.stat().st_size != size:
                raise ValueError(f"invalid or excessive Logseq asset size: {path.name}")
            data = file_bytes(path, size)
            if len(data) != size or digest(data) != checksum:
                raise ValueError(f"Logseq asset differs from declared size or checksum: {path.name}")
            assets.append((uuid, path.name, data, title, block["anchor"]))
            remaining -= size
    return assets, unavailable


def import_graph(call, path, node=None, cli=None, staging=None, *, assets_dir=None):
    raw, edn, profile = input_graph(path, node, cli, staging)
    _, pages, targets, definitions = graph_plan(edn)
    assets, unavailable = read_assets(assets_dir, pages) if assets_dir is not None else ([], [])
    original = store(call, path.name, raw)
    marker = {"schema": SCHEMA, "native_schema": NATIVE_SCHEMA, "source_profile": profile, "original": original,
              "edn": original if profile == "build_edn" else store(call, path.stem + ".edn", edn)}
    if profile != "build_edn":
        marker["reader"] = CLI + "@" + CLI_VERSION
    documents = {}
    for title, page in pages.items():
        content = [{"type": "paragraph", "attrs": {"block_id": block["anchor"], "logseq_db": block},
                    "content": [{"type": "text", "text": block["native"][":block/title"]}] if block["native"][":block/title"] else []}
                   for block in page["blocks"]]
        documents[title] = save(call, marker, "page", title, title, {
            "logseq_db_page": {"schema": SCHEMA, "native": page["native"], "native_uuid": page["native_uuid"]},
        }, content)

    def ref(title, anchor=None):
        doc = documents[title]
        value = {"kind": "document", "document_id": doc["document_id"], "version": doc["version"]}
        if anchor is not None:
            value["block_id"] = anchor
        return value

    records = []
    # Preserve the order and interpretation of existing asset and :block/link projections.
    project_native_links = any(":block/title" not in page["native"] for page in pages.values())
    asset_ids = set()
    if project_native_links:
        asset_ids = {block["native_uuid"] for page in pages.values() for block in page["blocks"]
                     if block["native_uuid"] and ASSET in block["native"].get(":build/tags", [])}
    native_links = False
    added_inline_links = False
    for title, page in pages.items():
        for block in page["blocks"]:
            native = block["native"].get(":build/properties", {})
            values = {"page": title, "parent": [ref(title, block["parent_anchor"])],
                      "depth": len(block["path"]) - 1, "order": len(records)}
            unbound = {}
            targets_in_body = []
            if project_native_links:
                targets_in_body = [
                    ref(*targets[uuid]) for uuid in dict.fromkeys(UUID_IN_TITLE.findall(block["native"][":block/title"]))
                    if uuid in asset_ids
                ]
                if ":block/link" in block["native"]:
                    target, issue = project_value(block["native"][":block/link"], "relation", targets, ref)
                    if target:
                        targets_in_body.extend(target)
                    if issue:
                        unbound[":block/link"] = issue
            links = {encoded(target): target for target in targets_in_body}
            # Only literal UUID references to nodes exported by this graph. Leave
            # code-bearing titles and escaped examples in the original text.
            text = block["native"][":block/title"]
            if "`" not in text:
                for match in UUID_IN_TITLE.finditer(text):
                    uuid = match[1]
                    if uuid not in targets or (match.start() and text[match.start() - 1] in "\\["):
                        continue
                    target = ref(*targets[uuid])
                    key = encoded(target)
                    if key not in links:
                        links[key] = target
                        added_inline_links = True
            if links:
                values["native-links"] = list(links.values())
                native_links = True
            for key, raw_value in native.items():
                definition = definitions.get(key)
                if definition is None:
                    continue
                value, issue = project_value(raw_value, definition["kind"], targets, ref)
                if value is not None:
                    values[definition["property_id"]] = value
                if issue:
                    unbound[key] = issue
            records.append({"record_id": block["anchor"], "reference": ref(title, block["anchor"]),
                            "values": values, "source_payload": {"native_uuid": block["native_uuid"],
                                "path": block["path"], "native_properties": native, "unbound_properties": unbound}})
    properties = [{"property_id": key, "name": name, "kind": kind} for key, name, kind in (
        ("page", "Page", "text"), ("parent", "Parent block or page", "relation"),
        ("depth", "Depth", "number"), ("order", "Source order", "number"),
    )]
    if native_links:
        properties.append({"property_id": "native-links", "name": "Logseq native links", "kind": "relation"})
    sort = [{"property_id": "order", "descending": False}]
    views = [{"view_id": "outline", "name": "Source order", "kind": "table", "sort": sort}]
    for definition in [item for item in definitions.values() if item["kind"] == "boolean"][:15]:
        key = definition["property_id"]
        views.append({"view_id": key + "-checked", "name": definition["name"], "kind": "table", "sort": sort,
                      "filter": {"op": "equal", "property_id": key, "value": True}})
    if sum(len(value) for row in records for value in row["values"].values() if isinstance(value, list)) + len(records) > 2048:
        raise ValueError("Logseq projection exceeds the Core reference budget")
    collection = {"schema": "archeaxis.collection/v1", "properties": properties + list(definitions.values()),
                  "records": records, "views": views}
    # The same create request must never acquire a different payload. Keep all
    # page IDs and older indexes readable, including exports made before this projection.
    index_key = "inline-uuid-v2" if added_inline_links else ""
    index = save(call, marker, "index", index_key, "Logseq DB outline", {
        "logseq_db_archive": marker, "archeaxis_collection": collection,
    }, [])
    report = {**marker, "index": index, "documents": documents, "blocks": len(records),
              "views": views, "losses": LOSSES}
    if assets_dir is not None:
        attachments = {}
        for uuid, filename, data, title, anchor in assets:
            source = {"kind": "source", **store(call, filename, data)}
            native_block = ref(title, anchor)
            relations = [
                {"id": "logseq-asset-original", "kind": "related", "label": filename, "target": source},
                {"id": "logseq-asset-native-block", "kind": "related", "label": title, "target": native_block},
            ]
            doc = save(call, marker, "asset", uuid, filename, {
                "archeaxis_relations": {"schema": "archeaxis.relations/v1", "relations": relations},
            }, [])
            attachments[uuid] = {"document": doc, "source": source, "native_block": native_block}
        report["attachments"] = attachments
        report["unavailable_attachments"] = unavailable
        report["losses"] = LOSSES[:2] + (
            "Inline Logseq markup, tags and other property types remain uninterpreted. "
            "Selected external assets matching the native size and checksum are stored separately. "
            "Native export remains a single file.",
        ) + LOSSES[3:]
    return report


def plain_block_text(text):
    return (isinstance(text, str) and bool(text.strip()) and "::" not in text
            and not set("[]#*_~`<>{}\\").intersection(text)
            and all(ord(character) >= 32 and character not in "\u0085\u2028\u2029" for character in text))


def relation_edit(text, property_key, start, definitions, targets, origin, block):
    if definitions.get(property_key, {}).get("kind") != "relation":
        raise ValueError("select a declared single-value Logseq node property")
    original = origin["native"].get(":build/properties", {}).get(property_key)
    if (not isinstance(original, list) or len(original) != 2 or original[0] != ":block/uuid"
            or not isinstance(original[1], EdnUuid) or original[1] not in targets or start is None):
        raise ValueError("select an existing Logseq relation bound to a target in this graph")
    projected = deepcopy(block["attrs"]["logseq_db"])
    native = projected["native"][":build/properties"]
    replacement = native.get(property_key)
    if (not isinstance(replacement, list) or len(replacement) != 2 or replacement[0] != ":block/uuid"
            or not isinstance(replacement[1], str) or replacement[1] not in targets):
        raise ValueError("select a replacement Logseq relation target in this graph")
    native[property_key] = original
    title = origin["native"][":block/title"]
    expected_content = [{"type": "text", "text": title}] if title else []
    if encoded(projected) != encoded(origin) or block.get("content") != expected_content:
        raise ValueError("the selected block changes other native fields alongside its relation")
    if replacement == original:
        return None
    opening, key, tag, literal = islice(tokens(text[start:]), 4)
    if (opening.group(), key.group(), tag.group()) != ("[", ":block/uuid", "#uuid") or json.loads(literal.group()) != original[1]:
        raise ValueError("the selected Build EDN relation does not match the original UUID literal")
    return start + literal.start(), start + literal.end(), replacement[1]


def edited_edn(call, saved, marker, raw, page_document, version, block_id, property_key=None):
    collection = saved["editor_json"]["attrs"]["archeaxis_collection"]
    reference = {"kind": "document", "document_id": page_document, "version": 1, "block_id": block_id}
    record = next((row for row in collection["records"] if row["reference"] == reference), None)
    if record is None:
        raise ValueError("select an existing block on a page pinned by the Logseq DB index")
    spans, starts = {}, {}
    graph, pages, targets, definitions = graph_plan(raw, title_spans=spans,
                                                   property_starts=starts if property_key is not None else None)
    title = record["values"]["page"]
    origin = next((block for block in pages[title]["blocks"] if block["anchor"] == block_id), None)
    if origin is None or origin["path"] != record["source_payload"]["path"]:
        raise ValueError("the block does not match its pinned Build EDN position")

    route = f"{DOCUMENTS}/{quote(page_document, safe='')}/versions/{version}"
    page = call("GET", route)
    expected_page = {"schema": SCHEMA, "native": pages[title]["native"], "native_uuid": pages[title]["native_uuid"]}
    editor = page["editor_json"]
    if (page["version"] != version or page["source_id"] != marker["original"]["source_id"]
            or page["source_revision"] != marker["original"]["sha256"]
            or editor.get("attrs", {}).get("logseq_db_page") != expected_page):
        raise ValueError("the selected saved page does not match the pinned Logseq DB source")
    block = next((node for node in editor["content"] if node.get("attrs", {}).get("block_id") == block_id), None)
    if block is None or block.get("type") != "paragraph":
        raise ValueError("the selected version does not retain the imported block identity")

    row = next(row for row in graph[":pages-and-blocks"] if row[":page"] == pages[title]["native"])
    node = row[":blocks"][origin["path"][0]]
    for ordinal in origin["path"][1:]:
        node = node[":build/children"][ordinal]
    text = raw.decode("utf-8-sig")
    if property_key is not None:
        begin = starts.get((id(node.get(":build/properties")), property_key))
        change = relation_edit(text, property_key, begin, definitions, targets, origin, block)
        if change is None:
            return raw
        start, end, replacement = change
    else:
        if block["attrs"].get("logseq_db") != origin:
            raise ValueError("the selected version does not retain the imported block identity")
        content = block.get("content")
        replacement = content[0].get("text") if content and len(content) == 1 else None
        original = origin["native"][":block/title"]
        if (content != [{"type": "text", "text": replacement}] or not plain_block_text(replacement)
                or not plain_block_text(original)):
            raise ValueError("Logseq DB return supports one plain single-line text node without native markup")
        if replacement == original:
            return raw
        span = spans.get(id(node))
        if span is None:
            raise ValueError("the selected Build EDN title is not a string literal")
        start, end = span
    edited = text[:start] + json.dumps(replacement, ensure_ascii=False) + text[end:]
    result = edited.encode("utf-8-sig" if raw.startswith(b"\xef\xbb\xbf") else "utf-8")
    graph_plan(result)
    return result


def export_graph(call, document, kind, output, *, page_document=None, version=None, block_id=None, property_key=None):
    if kind == "edited-edn":
        if not page_document or type(version) is not int or version < 1 or not block_id:
            raise ValueError("edited-edn requires --page-document, --version and --block")
    elif any(value is not None for value in (page_document, version, block_id, property_key)):
        raise ValueError("saved version and block selectors require --format edited-edn")
    saved = call("GET", DOCUMENTS + "/" + quote(document, safe="") + "/versions/1")
    marker = saved["editor_json"].get("attrs", {}).get("logseq_db_archive", {})
    if (marker.get("schema") != SCHEMA or marker.get("original") != {
        "source_id": saved["source_id"], "sha256": saved["source_revision"],
    }):
        raise ValueError("select the index document of a Logseq DB import")
    reference = marker["edn" if kind == "edited-edn" else kind]
    raw = original_bytes(call, reference["source_id"], reference["sha256"])
    if kind == "edited-edn":
        raw = edited_edn(call, saved, marker, raw, page_document, version, block_id, property_key)
    with output.open("xb") as stream:
        try:
            stream.write(raw)
        except BaseException:
            stream.close()
            output.unlink(missing_ok=True)
            raise
    receipt = {"schema": SCHEMA, "document_id": document, "kind": kind, "sha256": digest(raw), "losses": LOSSES}
    if kind == "edited-edn":
        receipt.update(page_document_id=page_document, version=version, block_id=block_id,
                       changed=digest(raw) != reference["sha256"])
        if property_key is not None:
            receipt["property_key"] = property_key
    return receipt


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    incoming = actions.add_parser("import")
    incoming.add_argument("graph", type=Path)
    incoming.add_argument("--node", type=Path)
    incoming.add_argument("--logseq-cli", type=Path)
    incoming.add_argument("--staging-dir", type=Path, help="existing directory for temporary SQLite conversion")
    incoming.add_argument("--assets-dir", type=Path, help="select external native Logseq UUID-named assets to preserve")
    outgoing = actions.add_parser("export")
    outgoing.add_argument("--document", required=True, help="imported Logseq DB index document ID")
    outgoing.add_argument("--format", choices=("original", "edn", "edited-edn"), default="original")
    outgoing.add_argument("--page-document")
    outgoing.add_argument("--version", type=int, help="saved version of the selected page")
    outgoing.add_argument("--block", help="existing block ID from the Logseq DB outline")
    outgoing.add_argument("--property", help="existing single-value native node property key, such as :user.property/evidence")
    outgoing.add_argument("--output", required=True, type=Path, help="new output file")
    args = cli.parse_args(argv)
    if not args.core:
        cli.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, route, body=None):
        status, value = core_client.call(args.core, method, route, token, body)
        if status not in (200, 201, 202):
            raise CoreError(method, route, status, value)
        return value

    try:
        if args.action == "import":
            report = import_graph(call, args.graph, args.node, args.logseq_cli, args.staging_dir, assets_dir=args.assets_dir)
        else:
            report = export_graph(call, args.document, args.format, args.output,
                                  page_document=args.page_document, version=args.version, block_id=args.block,
                                  property_key=args.property)
    except (OSError, ValueError, TypeError, AttributeError, KeyError, RecursionError, subprocess.SubprocessError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(report, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

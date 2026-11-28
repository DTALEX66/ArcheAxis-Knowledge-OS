"""Exchange bounded Logseq DB Build EDN exports and offline SQLite snapshots."""

from __future__ import annotations

import argparse
import json
from math import isfinite
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from urllib.parse import quote
from uuid import UUID

from scripts.ingest.obsidian_vault import CoreError, DOCUMENTS, digest, original_bytes
from shared import core_client


SCHEMA = "archeaxis.logseq-db-build-edn/v1"
NATIVE_SCHEMA = {":major": 65, ":minor": 22}
EXPORT = ":logseq.db.sqlite.export/"
MAX_EDN = 512 * 1024
MAX_SQLITE = 4 * 1024 * 1024
MAX_NODES = 350
CLI = "@logseq/cli"
CLI_VERSION = "0.4.3"
EDN_TOKEN = re.compile(r'(?P<skip>[\s,]+|;[^\r\n]*)|"(?:[^"\\]|\\.)*"|#\{|#uuid\b|[{}\[\]]|[^\s,{}\[\]"#;()]+')
NUMERIC = re.compile(r"-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?\Z")
TYPE_MAP = {":checkbox": "boolean", ":number": "number", ":node": "relation"}
LOSSES = (
    "Build EDN schema 65.22, graph exports, ordinary pages, nested blocks, single checkbox/number values and UUID node properties.",
    "Only explicit exported UUIDs become native IDs. Other blocks use AAOS position anchors. Built-in pages and unknown metadata remain in the original.",
    "Inline Logseq markup, tags, other property types, graph files and assets remain in the original export. They are not interpreted as active content.",
    "Return retrieves exact original bytes or the captured official Build EDN. It does not write AAOS edits or synchronize databases.",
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
            yield item.group()


def parse_edn(raw):
    """Decode the bounded literal forms emitted by the supported Build EDN exporter."""
    if not 0 < len(raw) <= MAX_EDN:
        raise ValueError("Logseq Build EDN must be at most 512 KiB")
    stream = iter(tokens(raw.decode("utf-8-sig")))
    remaining = 40000

    def value(token, depth=0):
        nonlocal remaining
        remaining -= 1
        if depth > 32 or remaining < 0 or token is None:
            raise ValueError("unexpected end of Logseq Build EDN or form budget exceeded")
        if token in {"{", "[", "#{"}:
            end = "]" if token == "[" else "}"
            items = []
            while (child := next(stream, None)) != end:
                items.append(value(child, depth + 1))
            if token == "[":
                return items
            if token == "#{":
                return {"edn_set": items}
            result = {}
            if len(items) % 2:
                raise ValueError("incomplete map in Logseq Build EDN")
            for key, data in zip(items[::2], items[1::2], strict=True):
                if not isinstance(key, str) or key in result:
                    raise ValueError("unsupported or duplicate key in Logseq Build EDN")
                result[key] = data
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


def graph_plan(raw):
    graph = parse_edn(raw)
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
        title = page.get(":block/title")
        if not isinstance(title, str) or not title.strip() or len(title.encode("utf-8")) > 1024 or title in pages:
            raise ValueError("invalid or repeated Logseq page title")
        identifier = native_uuid(page)
        register(identifier, title)
        blocks = []
        traverse(row.get(":blocks", []), title, None, [], blocks)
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


def import_graph(call, path, node=None, cli=None, staging=None):
    raw, edn, profile = input_graph(path, node, cli, staging)
    _, pages, targets, definitions = graph_plan(edn)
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
    for title, page in pages.items():
        for block in page["blocks"]:
            native = block["native"].get(":build/properties", {})
            values = {"page": title, "parent": [ref(title, block["parent_anchor"])],
                      "depth": len(block["path"]) - 1, "order": len(records)}
            unbound = {}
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
    index = save(call, marker, "index", "", "Logseq DB outline", {
        "logseq_db_archive": marker, "archeaxis_collection": collection,
    }, [])
    return {**marker, "index": index, "documents": documents, "blocks": len(records),
            "views": views, "losses": LOSSES}


def export_graph(call, document, kind, output):
    saved = call("GET", DOCUMENTS + "/" + quote(document, safe="") + "/versions/1")
    marker = saved["editor_json"].get("attrs", {}).get("logseq_db_archive", {})
    if (marker.get("schema") != SCHEMA or marker.get("original") != {
        "source_id": saved["source_id"], "sha256": saved["source_revision"],
    }):
        raise ValueError("select the index document of a Logseq DB import")
    reference = marker[kind]
    raw = original_bytes(call, reference["source_id"], reference["sha256"])
    with output.open("xb") as stream:
        try:
            stream.write(raw)
        except BaseException:
            stream.close()
            output.unlink(missing_ok=True)
            raise
    return {"schema": SCHEMA, "document_id": document, "kind": kind, "sha256": digest(raw), "losses": LOSSES}


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    incoming = actions.add_parser("import")
    incoming.add_argument("graph", type=Path)
    incoming.add_argument("--node", type=Path)
    incoming.add_argument("--logseq-cli", type=Path)
    incoming.add_argument("--staging-dir", type=Path, help="existing directory for temporary SQLite conversion")
    outgoing = actions.add_parser("export")
    outgoing.add_argument("--document", required=True, help="imported Logseq DB index document ID")
    outgoing.add_argument("--format", choices=("original", "edn"), default="original")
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
        report = (import_graph(call, args.graph, args.node, args.logseq_cli, args.staging_dir)
                  if args.action == "import" else export_graph(call, args.document, args.format, args.output))
    except (OSError, ValueError, TypeError, AttributeError, KeyError, RecursionError, subprocess.SubprocessError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(report, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""Read a Notion Markdown & CSV export into Core and return selected edits to a new ZIP."""

from __future__ import annotations

import argparse
import csv
import io
import json
import posixpath
import re
import sys
import zipfile
from pathlib import Path, PurePosixPath
from urllib.parse import parse_qs, unquote, urlsplit
from uuid import UUID

from markdown_it import MarkdownIt

from scripts.ingest.obsidian_vault import DOCUMENTS, _markdown, digest, markdown_bytes, original_bytes
from shared import core_client

NOTION_NAME = re.compile(r"^(?P<title>.+) (?P<id>[0-9a-f]{32})(?P<all>_all)?$", re.I)
ARCHIVE_BYTES = 64 * 1024 * 1024
MARKDOWN = MarkdownIt("commonmark")
API_VERSION = "2026-03-11"
CAPTURE_SCHEMA = "archeaxis.notion-api-capture/v1"
API_ROUTE = re.compile(r"/v1/(?:pages/([^/?#]+)(?:/properties/([^/?#]+))?|blocks/([^/?#]+)/children)\Z")
CAPTURE_FILE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,100}\.json\Z")
PAGINATED_PROPERTIES = {"relation", "title", "rich_text", "people", "rollup"}
TEXT_BLOCK_TYPES = {"paragraph", "heading_1", "heading_2", "heading_3", "heading_4", "quote",
                    "bulleted_list_item", "numbered_list_item", "to_do", "toggle", "callout", "code"}


class ProjectionLimit(ValueError):
    """A native member is preserved but cannot be represented as this Core object."""


def members(archive):
    entries = archive.infolist()
    if len(entries) > 5000 or sum(entry.file_size for entry in entries) > ARCHIVE_BYTES:
        raise ValueError("this export exceeds the single ZIP reader budget (5000 members, 64 MiB expanded)")
    names = [entry.filename for entry in entries if not entry.is_dir()]
    if len(names) != len(set(names)):
        raise ValueError("repeated ZIP member paths cannot identify a unique page")
    return [name for name in names if not any(
        part in {"", ".", "..", "__MACOSX"} or part.startswith(".") for part in name.split("/")
    ) and "\\" not in name and ":" not in name]


def title(name):
    stem = PurePosixPath(name).stem
    match = NOTION_NAME.fullmatch(stem)
    return (match["title"] if match else stem)[:120]


def store_source(call, name, raw):
    stored = call("POST", "/api/v1/imports", core_client.import_request(PurePosixPath(name).name, raw))
    if stored["sha256"] != digest(raw):
        raise ValueError(f"Core returned different source bytes for {name}")
    return {k: stored[k] for k in ("source_id", "sha256")}


def paragraph(key, text):
    return {"type": "paragraph", "attrs": {"block_id": key},
            "content": [{"type": "text", "text": text}] if text else []}


def save(call, archive_source, paths, source, role, content, attrs=None):
    identity = {"archive": archive_source, "paths": paths, "role": role}
    key = digest(json.dumps([archive_source["sha256"], paths, role], ensure_ascii=False).encode())
    editor = {"type": "doc", "attrs": {"notion": identity, **(attrs or {})}, "content": content}
    if len(json.dumps(editor, ensure_ascii=False, separators=(",", ":")).encode()) > 1024 * 1024:
        raise ProjectionLimit("original member retained; editor representation exceeds 1 MiB")
    return call("POST", DOCUMENTS, {"title": title(paths[0]), "source_id": source["source_id"],
                "source_revision": source["sha256"], "create_request_id": "notion-" + key, "editor_json": editor})


def page_relations(name, markdown, sources):
    links, losses = [], []

    def bind(path, label, embed=False):
        if len(links) >= 256 or len(label.encode()) > 1024:
            losses.append({"target": path, "reason": "Core relation count or label limit reached"})
            return
        item = {"id": f"link-{len(links) + 1}", "kind": "related", "label": label,
                "target": {"kind": "source", **sources[path]}}
        if embed:
            item["presentation"] = "embed"
        links.append(item)

    parent = posixpath.dirname(name)
    if NOTION_NAME.fullmatch(posixpath.basename(parent)):
        for suffix in (".md", "_all.csv", ".csv"):
            if parent + suffix in sources:
                bind(parent + suffix, "Containing Notion page or database")
                break
        # Database row exports put properties immediately below the title. File properties
        # can be bare relative paths and row relations use "Title (path.md)" without brackets.
        lines = iter(markdown.splitlines())
        if next(lines, "").startswith("# "):
            line = next((line for line in lines if line.strip()), "")
            while line:
                field, sep, value = line.partition(": ")
                if not sep:
                    break
                path = posixpath.normpath(posixpath.join(parent, unquote(value)))
                if path in sources:
                    bind(path, field)
                else:
                    for match in re.finditer(r"(?:^|, )(.+?) \(([^()\r\n]+\.(?:md|csv))\)(?=, |$)", value, re.I):
                        target = posixpath.normpath(posixpath.join(parent, unquote(match[2])))
                        if target in sources:
                            bind(target, field + ": " + match[1])
                        else:
                            losses.append({"target": match[2], "reason": "row property target absent from export"})
                line = next(lines, "")
    for token in MARKDOWN.parse(markdown):
        for inline in token.children or []:
            if inline.type not in {"link_open", "image"}:
                continue
            image = inline.type == "image"
            target = inline.attrGet("src" if image else "href")
            parts = urlsplit(target)
            path = posixpath.normpath(posixpath.join(parent, unquote(parts.path))) if parts.path else name
            if parts.scheme or parts.netloc or parts.query or parts.path.startswith("/"):
                losses.append({"target": target, "reason": "non-local reference retained in Markdown"})
            elif path not in sources:
                losses.append({"target": target, "reason": "no corresponding file in this export"})
            else:
                bind(path, inline.content or target, image)
                if parts.fragment:
                    losses.append({"target": target, "reason": "linked file resolved; fragment retained in Markdown"})
    return {"schema": "archeaxis.relations/v1", "relations": links}, losses


def read_table(raw):
    try:
        rows = list(csv.reader(io.StringIO(raw.decode("utf-8-sig"), newline=""), strict=True))
    except (UnicodeError, csv.Error) as exc:
        raise ProjectionLimit(f"not a readable UTF-8 CSV: {exc}") from exc
    if not rows or not 1 <= len(rows[0]) <= 64 or len(rows) - 1 > 500:
        raise ProjectionLimit("table exceeds Core's 64-column / 500-row collection or has no headers")
    headers = rows[0]
    if any(not name.strip() or len(name.encode()) > 512 for name in headers):
        raise ProjectionLimit("CSV column name is empty or exceeds Core's name size")
    if any(len(row) != len(headers) or any(len(cell.encode()) > 16384 for cell in row) for row in rows[1:]):
        raise ProjectionLimit("CSV has a row with a different width or a cell above Core's text limit")
    return headers, rows[1:]


def table_groups(sources):
    groups = {}
    for path, source in sources.items():
        name = PurePosixPath(path)
        match = NOTION_NAME.fullmatch(name.stem)
        if name.suffix.lower() == ".csv" and match:
            # A full table and its view can share the same UUID while containing different rows.
            key = (name.parent, match["title"], match["id"].lower(), source["sha256"])
            groups.setdefault(key, []).append(path)
    return [sorted(paths) for paths in groups.values()]


def save_table(call, package, paths, source, raw):
    headers, rows = read_table(raw)
    props = [{"property_id": f"col-{i}", "name": heading, "kind": "text"} for i, heading in enumerate(headers, 1)]
    records, blocks = [], []
    for i, cells in enumerate(rows, 1):
        key = f"row-{i:06}"
        blocks.append(paragraph(key, json.dumps(cells, ensure_ascii=False)))
        records.append({"record_id": key, "values": dict(zip((p["property_id"] for p in props), cells))})
    # An exported CSV has no reliable row-page IDs. Pin each occurrence, including identical rows.
    content = blocks or [paragraph("headers", json.dumps(headers, ensure_ascii=False))]
    row_doc = save(call, package, paths, source, "row-sources", content)
    for record in records:
        record["reference"] = {"kind": "document", "document_id": row_doc["document_id"],
                               "version": 1, "block_id": record["record_id"]}
    definition = {"schema": "archeaxis.collection/v1", "properties": props, "records": records,
                  "views": [{"view_id": "table", "name": "Table", "kind": "table"}]}
    doc = save(call, package, paths, source, "table", [], {"archeaxis_collection": definition})
    return doc["document_id"]


def import_export(call, file):
    with file.open("rb") as stream:
        raw = stream.read(ARCHIVE_BYTES + 1)
    if len(raw) > ARCHIVE_BYTES:
        raise ValueError("the single ZIP reader supports up to 64 MiB")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        names = members(archive)
        package = store_source(call, file.name, raw)
        sources, pages, tables, losses = {}, {}, {}, {}
        for name in names:
            data = archive.read(name)
            if data:
                sources[name] = store_source(call, name, data)
            else:
                losses[name] = "empty member retained in the original ZIP"
        for name, source in sources.items():
            if PurePosixPath(name).suffix.lower() != ".md":
                continue
            try:
                body = archive.read(name).decode("utf-8-sig")
            except UnicodeDecodeError:
                losses[name] = "non-UTF-8 page retained as an original source"
                continue
            rel, missing = page_relations(name, body, sources)
            if missing:
                losses[name] = missing
            try:
                doc = save(call, package, [name], source, "page", [paragraph("markdown", body)],
                           {"archeaxis_markup": "markdown", "archeaxis_relations": rel})
            except ProjectionLimit as exc:
                losses[name] = str(exc)
                continue
            pages[name] = doc["document_id"]
        for paths in table_groups(sources):
            try:
                doc_id = save_table(call, package, paths, sources[paths[0]], archive.read(paths[0]))
            except ProjectionLimit as exc:
                losses.update(dict.fromkeys(paths, str(exc)))
                continue
            tables.update(dict.fromkeys(paths, doc_id))
    return {"schema": "archeaxis.notion-exchange/v1", "archive": package, "sources": sources,
            "pages": pages, "tables": tables, "losses": losses,
            "archive_only": [n for n in archive.namelist() if not n.endswith("/") and n not in sources]}


def csv_bytes(raw, initial, current):
    """Write text cells while retaining the identity of the native columns and row occurrences."""
    if initial == current:
        return raw
    if initial["properties"] != current["properties"]:
        raise ValueError("selected CSV writeback supports the original text columns")
    keys = [p["property_id"] for p in initial["properties"]]
    before = [(r["record_id"], r["reference"]) for r in initial["records"]]
    if [(r["record_id"], r["reference"]) for r in current["records"]] != before:
        raise ValueError("selected CSV writeback supports the original ordered rows")
    values = [[record["values"].get(key) for key in keys] for record in current["records"]]
    if any(not isinstance(cell, str) for row in values for cell in row):
        raise ValueError("native CSV cells require text (an empty cell is the empty string)")
    header, old_rows = read_table(raw)
    if old_rows == values:
        return raw
    original = raw.decode("utf-8-sig")
    header_stream = io.StringIO(original, newline="")
    next(csv.reader(header_stream))
    end_of_header = original[:header_stream.tell()]
    separator = "\r\n" if end_of_header.endswith("\r\n") else "\r" if end_of_header.endswith("\r") else "\n"
    stream = io.StringIO(newline="")
    # csv.writer must quote both CR and LF even in exports that used LF record separators.
    writer = csv.writer(stream, lineterminator="\r\n")
    def line(row):
        stream.seek(0)
        stream.truncate()
        writer.writerow(row)
        return stream.getvalue()[:-2]
    result = separator.join(line(row) for row in [header, *values])
    if original.endswith(("\r", "\n")):
        result += separator
    return result.encode("utf-8-sig" if raw.startswith(b"\xef\xbb\xbf") else "utf-8")


def export_selected(call, ids, destination):
    package = None
    changes, versions = {}, []
    for doc_id in dict.fromkeys(ids):
        route = DOCUMENTS + "/" + doc_id
        first, doc = call("GET", route + "/versions/1"), call("GET", route)
        info = first["editor_json"].get("attrs", {}).get("notion", {})
        if info.get("role") not in {"table", "page"} or (package and info["archive"] != package):
            raise ValueError("select pages and tables from one Notion export")
        if doc["title"] != first["title"]:
            raise ValueError("ZIP writeback keeps the original paths; edit the page heading in the Markdown body")
        if package is None:
            package = info["archive"]
            raw = original_bytes(call, package["source_id"], package["sha256"])
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            for name in info["paths"]:
                old = archive.read(name)
                if digest(old) != first["source_revision"] or doc["source_id"] != first["source_id"]:
                    raise ValueError("selected source revision does not match the archived member")
                if info["role"] == "page":
                    new = markdown_bytes(_markdown(doc["editor_json"]), old)
                else:
                    new = csv_bytes(old, first["editor_json"]["attrs"]["archeaxis_collection"],
                                    doc["editor_json"]["attrs"]["archeaxis_collection"])
                if new != old:
                    changes[name] = new
        versions.append({"document_id": doc_id, "version": doc["version"], "content_sha256": doc["content_sha256"]})
    if not package:
        raise ValueError("select at least one imported page or table")
    if changes:
        output = io.BytesIO()
        with zipfile.ZipFile(io.BytesIO(raw)) as source, zipfile.ZipFile(output, "w") as target:
            target.comment = source.comment
            for entry in source.infolist():
                data = changes[entry.filename] if entry.filename in changes else source.read(entry)
                target.writestr(entry, data)
        raw = output.getvalue()
    with destination.open("xb") as stream:
        stream.write(raw)
    return {"archive": package, "sha256": digest(raw), "changed_members": sorted(changes), "documents": versions,
            "scope": "Selected Markdown bodies and original CSV text cells. Core views and graph metadata stay in the workspace."}


def native_id(value):
    if not isinstance(value, str) or str(UUID(value)) != value:
        raise ValueError("invalid canonical Notion UUID")
    return value


def strict_json(raw):
    def checked(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("duplicate field in captured Notion JSON")
            result[key] = value
        return result

    def invalid_number(value):
        raise ValueError(f"invalid Notion JSON number: {value}")

    return json.loads(raw, object_pairs_hook=checked, parse_constant=invalid_number)


def read_capture(root):
    root = root.resolve(strict=True)
    files = {}
    file_keys = set()

    def read(name):
        if not CAPTURE_FILE.fullmatch(name) or name.casefold() in file_keys:
            raise ValueError("captured responses need distinct local JSON basenames")
        path = root / name
        if path.is_symlink() or path.resolve(strict=True).parent != root or not path.is_file():
            raise ValueError("captured Notion response is not a local regular file")
        with path.open("rb") as stream:
            raw = stream.read(512 * 1024 + 1)
        if not 0 < len(raw) <= 512 * 1024 or sum(map(len, files.values())) + len(raw) > 4 * 1024 * 1024:
            raise ValueError("captured Notion response exceeds the import budget")
        files[name] = raw
        file_keys.add(name.casefold())
        value = strict_json(raw)
        if not isinstance(value, dict):
            raise ValueError("captured Notion response must be an object")
        return value

    manifest = read("capture.json")
    if (set(manifest) != {"schema", "notion_version", "responses"} or manifest["schema"] != CAPTURE_SCHEMA
            or manifest["notion_version"] != API_VERSION or not isinstance(manifest["responses"], list)
            or not 1 <= len(manifest["responses"]) <= 64):
        raise ValueError(f"select a captured Notion {API_VERSION} API directory")
    response_map = {}
    for capture in manifest["responses"]:
        if (set(capture) != {"method", "path", "query", "status", "file"} or capture["method"] != "GET"
                or type(capture["status"]) is not int or capture["status"] != 200):
            raise ValueError("only successful, credential-free Notion GET response records are supported")
        route = capture["path"]
        match = API_ROUTE.fullmatch(route)
        if not match:
            raise ValueError("unsupported Notion API capture path")
        page, prop, block = match.groups()
        native_id(page or block)
        if prop and (len(prop) > 128 or not re.fullmatch(r"(?:[A-Za-z0-9._~-]|%[0-9A-Fa-f]{2})+", prop)):
            raise ValueError("Notion property path must use the API's URL-encoded property ID")
        query = capture["query"]
        if not isinstance(query, dict) or set(query) - {"start_cursor", "page_size"} or (page and not prop and query):
            raise ValueError("unsupported Notion capture query")
        cursor = query.get("start_cursor")
        if "start_cursor" in query and (not isinstance(cursor, str) or not 0 < len(cursor) <= 512):
            raise ValueError("invalid Notion opaque cursor")
        if "page_size" in query and (type(query["page_size"]) is not int or not 1 <= query["page_size"] <= 100):
            raise ValueError("invalid Notion page size")
        key = route, cursor
        if key in response_map:
            raise ValueError("repeated Notion response path and cursor")
        response_map[key] = capture["file"], read(capture["file"])
    return files, response_map


def response_chain(responses, route, kind, consumed, prop=None, property_type=None):
    cursor = None
    result, members = [], []
    while True:
        key = route, cursor
        if key not in responses or key in consumed:
            raise ValueError("missing or repeated Notion pagination cursor")
        consumed.add(key)
        name, body = responses[key]
        members.append(name)
        if body.get("object") == "property_item" and kind == "property_item" and cursor is None:
            if (body.get("id") != prop or body.get("type") != property_type
                    or property_type in PAGINATED_PROPERTIES):
                raise ValueError("Notion property result identity or pagination shape disagrees")
            return [body], members
        if kind == "property_item" and property_type not in PAGINATED_PROPERTIES:
            raise ValueError("Notion scalar property must be one property_item")
        if (body.get("object") != "list" or body.get("type") != kind or type(body.get("has_more")) is not bool
                or not isinstance(body.get("results"), list) or len(body["results"]) > 100):
            raise ValueError("unexpected Notion paginated result")
        cursor = body.get("next_cursor")
        if body["has_more"] != bool(isinstance(cursor, str) and 0 < len(cursor) <= 512):
            raise ValueError("Notion cursor and has_more disagree")
        if not body["has_more"] and cursor is not None:
            raise ValueError("final Notion response must have a null cursor")
        if kind == "property_item":
            metadata = body.get("property_item", {})
            if metadata.get("id") != prop or metadata.get("type") != property_type:
                raise ValueError("paged Notion property identity mismatch")
            next_url = metadata.get("next_url")
            if cursor is not None:
                url = urlsplit(next_url)
                if (url.scheme != "https" or url.netloc != "api.notion.com" or url.path != route or url.fragment
                        or parse_qs(url.query).get("start_cursor") != [cursor]):
                    raise ValueError("Notion property next_url does not identify this page, property and cursor")
            elif next_url is not None:
                raise ValueError("final Notion property response must have a null next_url")
            if any(item.get("object") != "property_item" or item.get("id") != prop
                   or item.get("type") != metadata.get("type") for item in body["results"]):
                raise ValueError("Notion property item disagrees with its property identity")
        result.extend(body["results"])
        if len(result) > 256:
            raise ValueError("Notion capture did not fit the projection budget")
        if cursor is None:
            return result, members


def rich_text(items):
    if not isinstance(items, list) or any(not isinstance(item.get("plain_text"), str) for item in items):
        raise ValueError("Notion text needs the original API plain_text fields")
    return "".join(item["plain_text"] for item in items)


def display_property(kind, value):
    if kind in {"status", "select"} and isinstance(value, dict) and isinstance(value.get("name"), str):
        return value["name"]
    if kind == "date" and isinstance(value, dict) and isinstance(value.get("start"), str):
        return " – ".join(item for item in (value["start"], value.get("end")) if isinstance(item, str))
    if (kind == "number" and type(value) in {int, float}) or (kind == "checkbox" and type(value) is bool):
        return json.dumps(value, allow_nan=False)
    if kind == "rich_text" and isinstance(value, list):
        return rich_text(value)
    return None


def plan_capture(responses):
    consumed, blocks_seen = set(), set()
    pages, relations = {}, []

    def children(parent_id, parent_type, depth=0):
        route = f"/v1/blocks/{parent_id}/children"
        if (route, None) not in responses:
            return [], [], [{"parent_id": parent_id, "reason": "children_not_captured"}]
        if depth > 12:
            raise ValueError("Notion nesting budget exceeded")
        items, members = response_chain(responses, route, "block", consumed)
        output, losses = [], []
        for item in items:
            ident = native_id(item["id"])
            kind = item["type"]
            parent = item.get("parent", {})
            if (item.get("object") != "block" or ident in blocks_seen or "archived" in item
                    or type(item.get("has_children")) is not bool or type(item.get("in_trash")) is not bool
                    or (parent and (parent.get("type") != parent_type or parent.get(parent_type) != parent_id))):
                raise ValueError("Notion block identity, ownership or capture version disagrees")
            blocks_seen.add(ident)
            if kind in TEXT_BLOCK_TYPES:
                doc_block = paragraph(ident, rich_text(item[kind]["rich_text"]))
                doc_block["attrs"]["notion_capture"] = {"parent_id": parent_id, "type": kind, "depth": depth}
                output.append(doc_block)
            else:
                losses.append({"block_id": ident, "type": kind, "reason": "raw_block_only"})
            if item["has_children"]:
                nested, sources, gaps = children(ident, "block_id", depth + 1)
                output.extend(nested)
                members.extend(sources)
                losses.extend(gaps)
        return output, members, losses

    for (route, cursor), (name, page) in responses.items():
        page_id, prop, block = API_ROUTE.fullmatch(route).groups()
        if cursor is not None or not page_id or prop:
            continue
        if (page.get("object") != "page" or page_id != page.get("id") or "archived" in page
                or type(page.get("in_trash")) is not bool or not isinstance(page.get("properties"), dict)):
            raise ValueError("Notion page identity or 2026-03-11 response shape disagrees")
        parent = page.get("parent", {})
        if parent.get("type") in {"page_id", "block_id", "data_source_id", "database_id"}:
            native_id(parent[parent["type"]])
            if parent["type"] == "data_source_id" and "database_id" in parent:
                native_id(parent["database_id"])
        consumed.add((route, None))
        content, members, gaps = children(page_id, "page_id")
        properties, labels, readable_properties = {}, {}, []
        for label, value in page["properties"].items():
            property_id, kind = value["id"], value["type"]
            if (not isinstance(property_id, str) or len(property_id) > 128
                    or not re.fullmatch(r"(?:[A-Za-z0-9._~-]|%[0-9A-Fa-f]{2})+", property_id)
                    or not isinstance(kind, str)):
                raise ValueError("invalid native Notion property identity")
            if property_id in properties:
                raise ValueError("duplicate native Notion property ID")
            properties[property_id] = {"name": label, "type": kind, "native": value}
            prop_route = f"{route}/properties/{property_id}"
            if (prop_route, None) in responses:
                items, sources = response_chain(responses, prop_route, "property_item", consumed, property_id, kind)
                members.extend(sources)
                properties[property_id]["captured_items"] = items
            else:
                items = None
            if kind == "title":
                labels[property_id] = rich_text(value["title"] if items is None else [item["title"] for item in items])
            if kind == "relation":
                targets = [item["id"] for item in value["relation"]] if items is None else [item["relation"]["id"] for item in items]
                if len(set(targets)) != len(targets):
                    raise ValueError("repeated Notion related page")
                complete = items is not None or value.get("has_more") is False
                relations.append((page_id, property_id, [native_id(target) for target in targets], complete))
            if kind not in {"title", "relation"}:
                raw_value = value.get(kind) if items is None else (
                    [item[kind] for item in items] if kind == "rich_text" else items[0].get(kind) if items else None
                )
                readable = display_property(kind, raw_value)
                if readable is not None:
                    key = "notion-property-" + digest(property_id.encode())[:24]
                    displayed = paragraph(key, f"{label}: {readable}")
                    displayed["attrs"]["notion_property_id"] = property_id
                    readable_properties.append(displayed)
        if len(labels) > 1:
            raise ValueError("repeated Notion title property")
        pages[page_id] = {"name": name, "header": {key: page[key] for key in ("parent", "in_trash", "url", "last_edited_time")
                                                  if key in page},
                          "properties": properties, "members": members, "gaps": gaps, "content": readable_properties + content,
                          "title": next(iter(labels.values()), "").strip()[:120] or f"Notion page {page_id}"}
    if not pages or consumed != responses.keys():
        raise ValueError("Notion capture contains an orphan response or has no captured page")
    return pages, relations


def import_api(call, root):
    raw, responses = read_capture(root)
    pages, relations = plan_capture(responses)
    if len(relations) > 256 or sum(len(targets) for _, _, targets, _ in relations) > 2048:
        raise ValueError("Notion relation capture exceeds the Core reference budget")
    capture_sha = digest(json.dumps(sorted((name, digest(value)) for name, value in raw.items())).encode())
    stored = {name: store_source(call, name, value) for name, value in raw.items()}

    def save_api(role, ident, title, source, attrs, content):
        key = digest(json.dumps([API_VERSION, capture_sha, role, ident]).encode())
        editor = {"type": "doc", "attrs": attrs, "content": content}
        if len(json.dumps(editor, ensure_ascii=False).encode()) > 1024 * 1024:
            raise ValueError("Notion capture exceeds the document projection budget")
        value = call("POST", DOCUMENTS, {"create_request_id": "notion-api-" + key, "title": title,
                     "source_id": source["source_id"], "source_revision": source["sha256"], "editor_json": editor})
        return {key: value[key] for key in ("document_id", "version", "content_sha256")}

    documents = {}
    for ident, page in pages.items():
        metadata = {"schema": CAPTURE_SCHEMA, "notion_version": API_VERSION, "page_id": ident,
                    "header": page["header"], "properties": page["properties"], "gaps": page["gaps"],
                    "responses": {name: stored[name] for name in (page["name"], *page["members"])}}
        documents[ident] = save_api("page", ident, page["title"], stored[page["name"]],
                                    {"notion_api_page": metadata}, page["content"])

    def ref(page):
        return {"kind": "document", **{key: documents[page][key] for key in ("document_id", "version")}}

    records = [{"record_id": digest(json.dumps([page, prop]).encode())[:32], "reference": ref(page),
                "values": {"related": [ref(target) for target in targets if target in documents]},
                "source_payload": {"page_id": page, "property_id": prop, "target_ids": targets,
                                   "targets_not_captured": [target for target in targets if target not in documents],
                                   "captured_all_items": complete}}
               for page, prop, targets, complete in relations]
    collection = {"schema": "archeaxis.collection/v1", "records": records,
                  "properties": [{"property_id": "related", "name": "Related Notion page", "kind": "relation"}],
                  "views": [{"view_id": "relations", "name": "Notion relations", "kind": "table"}]}
    marker = {"schema": CAPTURE_SCHEMA, "notion_version": API_VERSION, "capture_sha256": capture_sha, "response_sources": stored,
              "authentication_executed": False, "network_executed": False}
    index = save_api("index", "", "Notion API capture", stored["capture.json"],
                     {"notion_api_capture": marker, "archeaxis_collection": collection}, [])
    return {**marker, "index": index, "pages": documents}


def main(argv=None, *, session=None):
    parser = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(parser, session)
    actions = parser.add_subparsers(dest="action", required=True)
    imp = actions.add_parser("import")
    imp.add_argument("zip", type=Path)
    api = actions.add_parser("import-api", help="import local captured Notion API responses")
    api.add_argument("directory", type=Path)
    exp = actions.add_parser("export")
    exp.add_argument("--document", action="append", required=True)
    exp.add_argument("--output", type=Path, required=True)
    args = parser.parse_args(argv)
    if not args.core:
        parser.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, path, body=None):
        status, value = core_client.call(args.core, method, path, token, body)
        if status not in (200, 201, 202):
            raise ValueError(f"{method} {path} returned {status}: {str(value)[:240]}")
        return value

    try:
        if args.action == "import-api":
            result = import_api(call, args.directory)
        elif args.action == "import":
            result = import_export(call, args.zip)
        else:
            result = export_selected(call, args.document, args.output)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0
    except (OSError, ValueError, KeyError, TypeError, AttributeError, RecursionError, zipfile.BadZipFile) as exc:
        print(str(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())

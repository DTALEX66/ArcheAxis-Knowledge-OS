"""Exchange a BookStack Portable ZIP and supported plain HTML page edits."""

from __future__ import annotations

import argparse
import json
import re
import stat
import sys
from copy import copy, deepcopy
from html import escape
from html.parser import HTMLParser
from io import BytesIO
from pathlib import Path, PurePosixPath
from urllib.parse import quote, unquote
from zipfile import BadZipFile, ZipFile

from markdown_it import MarkdownIt

from scripts.ingest.obsidian_vault import DOCUMENTS, CoreError, digest, original_bytes
from shared import core_client

SCHEMA = "archeaxis.bookstack-portable-zip/v1"
KINDS = ("book", "chapter", "page")
ARCHIVE_LIMIT = 4 * 1024 * 1024
FILE_LIMIT = 3 * 1024 * 1024
EXPANDED_LIMIT = 12 * 1024 * 1024
ENTITY_LIMIT = 100
FILES_LIMIT = 256
TEXT_LIMIT = 256 * 1024
SAFE_FILE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,179}\Z")
NATIVE_LINK = re.compile(r"\[\[bsexport:(book|chapter|page|image|attachment):([1-9][0-9]{0,15})\]\](?:#[^\s]{1,160})?\Z")
MARKDOWN = MarkdownIt("commonmark", {"html": False}).enable("table")
LOSSES = (
    "Portable ZIP hierarchy uses native BookStack priorities. IDs stay scoped by object kind and source archive.",
    "HTML is imported as readable text with recognized BookStack links. Rich styling, interactive HTML and drawing behavior remain in the original.",
    "Files bind through native IDs and archived names. External attachment URLs are preserved as metadata without retrieval.",
    "Export returns the original or selected plain HTML paragraph edits. BookStack application restore, shelves and synchronization are outside this operation.",
)


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")


def object_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate key in BookStack data.json")
        result[key] = value
    return result


def file_reference(value):
    if not isinstance(value, str) or not SAFE_FILE.fullmatch(value) or value.endswith("."):
        raise ValueError("invalid BookStack files/ member reference")
    return "files/" + value


def archive_data(raw):
    if not 0 < len(raw) <= ARCHIVE_LIMIT:
        raise ValueError("select a BookStack Portable ZIP of at most 4 MiB")
    with ZipFile(BytesIO(raw)) as archive:
        rows = archive.infolist()
        if len(rows) > FILES_LIMIT or sum(row.file_size for row in rows) > EXPANDED_LIMIT:
            raise ValueError("BookStack Portable ZIP exceeds the file or expansion budget")
        seen, files = set(), {}
        for row in rows:
            name = row.filename
            if (name.casefold() in seen or row.orig_filename != name or row.flag_bits & 1
                    or stat.S_ISLNK(row.external_attr >> 16)):
                raise ValueError("ambiguous, linked or ZIP-encrypted BookStack member")
            seen.add(name.casefold())
            if name == "files/" and row.is_dir():
                continue
            if name != "data.json" and (not name.startswith("files/") or file_reference(name[6:]) != name):
                raise ValueError("BookStack Portable ZIP expects data.json and files/ members")
            if row.file_size > FILE_LIMIT:
                raise ValueError("BookStack Portable ZIP member exceeds 3 MiB")
            files[name] = archive.read(row)
    if "data.json" not in files:
        raise ValueError("BookStack Portable ZIP is missing data.json")
    graph = json.loads(files["data.json"], object_pairs_hook=object_keys)
    if not isinstance(graph, dict):
        raise ValueError("BookStack data.json must be an object")
    encoded(graph)
    return graph, files


def link_key(value):
    if not isinstance(value, str) or len(value) > 512:
        return None
    result = NATIVE_LINK.fullmatch(unquote(value))
    return (result[1], int(result[2])) if result else None


class BookHtml(HTMLParser):
    IGNORE = {"script", "style", "iframe", "object", "template", "noscript", "svg"}
    BLOCKS = {"p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "pre", "br", "tr"}

    def __init__(self, html):
        super().__init__(convert_charrefs=True)
        self.line_offsets = [0, *(match.end() for match in re.finditer(r"\n", html))]
        self.hidden = []
        self.buffer = []
        self.paragraphs = []
        self.references = []
        self.plain_regions = {}
        self.open_paragraph = None

    def source_position(self):
        row, col = self.getpos()
        return self.line_offsets[row - 1] + col

    def flush(self):
        value = " ".join("".join(self.buffer).split())
        if value:
            self.paragraphs.append(value)
        self.buffer.clear()

    def handle_starttag(self, tag, attrs):
        self.open_paragraph = None
        if tag in self.IGNORE:
            self.hidden.append(tag)
        if self.hidden:
            return
        if tag in self.BLOCKS:
            self.flush()
        if tag == "p":
            self.open_paragraph = self.source_position() + len(self.get_starttag_text())
        if tag in {"a", "img"}:
            values = dict(attrs)
            target = link_key(values.get("href" if tag == "a" else "src"))
            if target:
                self.references.append(target)
            if tag == "img" and isinstance(values.get("alt"), str):
                self.buffer.append(values["alt"])

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if self.hidden:
            if self.hidden[-1] == tag:
                self.hidden.pop()
            return
        if tag in self.BLOCKS:
            index = len(self.paragraphs)
            self.flush()
            if (tag == "p" and self.open_paragraph is not None and self.open_paragraph < self.source_position()
                    and len(self.paragraphs) > index):
                self.plain_regions[index] = (self.open_paragraph, self.source_position())
        self.open_paragraph = None

    def handle_data(self, data):
        if not self.hidden:
            self.buffer.append(data)

    def handle_comment(self, data):
        self.open_paragraph = None


def parse_html(html):
    if not isinstance(html, str) or len(html.encode("utf-8")) > TEXT_LIMIT:
        raise ValueError("invalid or oversized BookStack HTML body")
    parser = BookHtml(html)
    parser.feed(html)
    parser.close()
    parser.flush()
    return parser


def visible_body(data, kind):
    markdown = data.get("markdown")
    if kind == "page" and isinstance(markdown, str) and markdown.strip():
        if len(markdown.encode("utf-8")) > TEXT_LIMIT:
            raise ValueError("BookStack Markdown body exceeds 256 KiB")
        links = []
        for token in MARKDOWN.parse(markdown):
            for child in token.children or []:
                attr = {"image": "src", "link_open": "href"}.get(child.type)
                ref = link_key(child.attrGet(attr)) if attr else None
                if ref:
                    links.append(ref)
        return [markdown], links, "markdown"
    html = data.get("html" if kind == "page" else "description_html") or ""
    parser = parse_html(html)
    return parser.paragraphs, parser.references, "html_text"


def entity_id(data):
    identifier = data.get("id")
    if identifier is not None and (type(identifier) is not int or not 0 < identifier < 10 ** 16):
        raise ValueError("invalid BookStack native ID")
    return identifier


def list_field(data, key):
    items = data.get(key, [])
    if not isinstance(items, list) or not all(isinstance(item, dict) for item in items):
        raise ValueError(f"invalid BookStack {key} array")
    return items


def plan(graph, files):
    roots = [kind for kind in KINDS if kind in graph]
    if len(roots) != 1:
        raise ValueError("BookStack data.json requires a single book, chapter or page")
    records, known, assets = {}, {}, {}

    def identify(kind, identifier, value, index):
        if identifier is not None:
            key = (kind, identifier)
            if key in index:
                raise ValueError(f"repeated BookStack {kind} ID: {identifier}")
            index[key] = value

    def asset(kind, item):
        identifier = entity_id(item)
        name = item.get("name")
        if not isinstance(name, str) or not name.strip() or len(name.encode("utf-8")) > 500:
            raise ValueError("invalid BookStack file or attachment name")
        member = file_reference(item["file"]) if "file" in item else None
        external = item.get("link")
        if external is not None and (not isinstance(external, str) or len(external.encode("utf-8")) > 2048):
            raise ValueError("invalid BookStack external attachment link")
        if not member and (kind != "attachment" or not external):
            raise ValueError("BookStack image or attachment is missing its source")
        row = {"kind": kind, "native_id": identifier, "name": name, "member": member, "external": external,
               "state": "packaged" if files.get(member) else "missing_file" if member else "external"}
        identify(kind, identifier, row, assets)
        return row

    def visit(kind, node, path, parent):
        if len(records) >= ENTITY_LIMIT or not isinstance(node, dict):
            raise ValueError("invalid or oversized BookStack entity hierarchy")
        identifier = entity_id(node)
        title = node.get("name")
        priority = node.get("priority")
        if not isinstance(title, str) or not title.strip() or len(title.encode("utf-8")) > 1024:
            raise ValueError("invalid BookStack entity title")
        if priority is not None and (type(priority) is not int or abs(priority) >= 10 ** 12):
            raise ValueError("invalid BookStack priority")
        key = f"{kind}-{identifier}" if identifier is not None else kind + "-position-" + digest(encoded(path))[:24]
        identify(kind, identifier, key, known)
        paragraphs, links, render = visible_body(node, kind)
        members = [asset(native, item) for native, field in (("image", "images"), ("attachment", "attachments"))
                   for item in list_field(node, field)] if kind == "page" else []
        if kind == "book" and node.get("cover"):
            members.append(asset("cover", {"file": node["cover"], "name": "Book cover"}))
        tags = [{"name": tag["name"], "value": tag.get("value", "")} for tag in list_field(node, "tags")]
        if len(links) > 100 or len(members) > 100 or len(encoded(tags)) > 8192:
            raise ValueError("BookStack source exceeds the entity relation or tag budget")
        records[key] = {"kind": kind, "native_id": identifier, "title": title, "priority": priority, "path": path,
                        "parent": parent, "paragraphs": paragraphs, "refs": list(dict.fromkeys(links)), "tags": tags,
                        "assets": members, "render": render}
        descendants = [(child_kind, field, ordinal, child)
                       for child_kind, field in (("chapter", "chapters"), ("page", "pages"))
                       for ordinal, child in enumerate(list_field(node, field))
                       if (kind == "book" or kind == "chapter" and child_kind == "page")]

        def order(entry):
            priority = entry[3].get("priority")
            if priority is not None and type(priority) is not int:
                raise ValueError("invalid child BookStack priority")
            return (priority is None, priority if priority is not None else 0)

        for child_kind, field, ordinal, child in sorted(descendants, key=order):
            visit(child_kind, child, [*path, field, ordinal], key)

    root = roots[0]
    visit(root, graph[root], [root], None)
    for note in records.values():
        direct, missing = [], []
        for target in note["refs"]:
            if target in known:
                direct.append(known[target])
            elif target in assets:
                linked = assets[target]
                if linked not in note["assets"]:
                    note["assets"].append(linked)
            else:
                missing.append({"kind": target[0], "native_id": target[1]})
        note["linked_entities"], note["unbound_refs"] = direct, missing
    if sum(1 + int(note["parent"] is not None) + len(note["linked_entities"]) for note in records.values()) > 2048:
        raise ValueError("BookStack projection exceeds the Core reference budget")
    return records


def store(call, name, raw):
    value = call("POST", "/api/v1/imports", core_client.import_request(name, raw))
    if value["sha256"] != digest(raw):
        raise ValueError("Core stored bytes that differ from the BookStack original")
    return {key: value[key] for key in ("source_id", "sha256")}


def save(call, source, key, title, attrs, blocks):
    request = "bookstack-zip-v1-" + digest(encoded([source["sha256"], key]))
    editor = {"type": "doc", "attrs": attrs, "content": blocks}
    if len(encoded(editor)) > 768 * 1024:
        raise ValueError("BookStack projection exceeds the document budget")
    value = call("POST", DOCUMENTS, {"title": title, "source_id": source["source_id"],
                 "source_revision": source["sha256"], "create_request_id": request, "editor_json": editor})
    return {key: value[key] for key in ("document_id", "version", "content_sha256")}


def editor_blocks(paragraphs):
    return [{"type": "paragraph", "attrs": {"block_id": f"bookstack-text-{ordinal}"},
             "content": [{"type": "text", "text": text}]} for ordinal, text in enumerate(paragraphs, 1)]


def tag_collection(notes, reference):
    records = []
    for key, note in notes.items():
        if note["kind"] != "page":
            continue
        for slot, tag in enumerate(note["tags"]):
            if not isinstance(tag["name"], str) or not isinstance(tag["value"], str):
                continue
            records.append({"record_id": "tag-" + digest(encoded([key, slot]))[:24], "reference": reference(key),
                            "values": {"page": note["title"], "name": tag["name"], "value": tag["value"]},
                            "source_payload": {"key": key, "slot": slot}})
            if len(records) > 128:
                return None
    if not records:
        return None
    properties = [{"property_id": key, "name": label, "kind": "text"}
                  for key, label in (("page", "Page"), ("name", "Tag"), ("value", "Value"))]
    return {"schema": "archeaxis.collection/v1", "properties": properties, "records": records,
            "views": [{"view_id": "tags", "name": "BookStack page tags", "kind": "table"}]}


def import_zip(call, path):
    if path.suffix.lower() != ".zip":
        raise ValueError("select a BookStack Portable ZIP")
    with path.open("rb") as stream:
        raw = stream.read(ARCHIVE_LIMIT + 1)
    graph, files = archive_data(raw)
    notes = plan(graph, files)
    archive = store(call, path.name, raw)
    known = dict.fromkeys(asset["member"] for note in notes.values() for asset in note["assets"]
                          if asset["state"] == "packaged")
    originals = {name: store(call, PurePosixPath(name).name, files[name]) for name in known}
    instance = graph.get("instance") or {}
    marker = {"schema": SCHEMA, "archive": archive,
              "instance": {key: instance[key] for key in ("id", "version") if key in instance},
              "exported_at": graph.get("exported_at")}
    documents = {}
    for key, note in notes.items():
        refs = [{"id": "bookstack-file-" + digest(asset["member"].encode())[:24], "kind": "related",
                 "label": asset["name"], "target": {"kind": "source", **originals[asset["member"]]}}
                for asset in {item["member"]: item for item in note["assets"] if item["state"] == "packaged"}.values()]
        meta = {name: note[name] for name in
                ("kind", "native_id", "priority", "path", "parent", "tags", "assets", "render", "unbound_refs")}
        documents[key] = {**save(call, archive, ["entity", key], note["title"], {
            "bookstack": {**marker, **meta},
            "archeaxis_relations": {"schema": "archeaxis.relations/v1", "relations": refs},
        }, editor_blocks(note["paragraphs"])), **meta}

    def ref(key):
        doc = documents[key]
        return {"kind": "document", "document_id": doc["document_id"], "version": doc["version"]}

    properties = [{"property_id": key, "name": name, "kind": kind} for key, name, kind in (
        ("entity-kind", "Kind", "text"), ("title", "Title", "text"), ("native-id", "BookStack ID", "number"),
        ("priority", "Native priority", "number"), ("order", "Outline order", "number"),
        ("parent", "Parent entity", "relation"), ("document-links", "Native document links", "relation"),
    )]
    rows = [{"record_id": key, "reference": ref(key),
             "values": {"entity-kind": note["kind"], "title": note["title"], "native-id": note["native_id"],
                        "priority": note["priority"], "order": ordinal,
                        "parent": [ref(note["parent"])] if note["parent"] else [],
                        "document-links": [ref(target) for target in note["linked_entities"]]},
             "source_payload": {"native_path": note["path"], "unbound_refs": note["unbound_refs"]}}
            for ordinal, (key, note) in enumerate(notes.items())]
    collection = {"schema": "archeaxis.collection/v1", "properties": properties, "records": rows,
                  "views": [{"view_id": "outline", "name": "BookStack order", "kind": "table",
                             "sort": [{"property_id": "order", "descending": False}]}]}
    index = save(call, archive, ["index"], "BookStack Portable ZIP index", {
        "bookstack_archive": marker, "archeaxis_collection": collection,
    }, [])
    report = {**marker, "index": index, "documents": documents, "assets": originals, "losses": LOSSES}
    tags = tag_collection(notes, ref)
    if tags is not None:
        report["tags"] = save(call, archive, ["page-tags"], "BookStack page tags", {
            "bookstack_tags": {**marker, "index": index}, "archeaxis_collection": tags,
        }, [])
    return report


def replace_html(html, baseline, edited):
    parser = parse_html(html)
    if baseline != editor_blocks(parser.paragraphs) or len(baseline) != len(edited):
        raise ValueError("BookStack return keeps the original projected paragraphs")
    replacements = []
    expected = parser.paragraphs[:]
    for index, (first, current) in enumerate(zip(baseline, edited, strict=True)):
        if current == first:
            continue
        children = current.get("content")
        if not isinstance(children, list) or len(children) != 1 or not isinstance(children[0], dict):
            raise ValueError("BookStack return supports one text node per edited paragraph")
        text = children[0].get("text")
        if (index not in parser.plain_regions or not isinstance(text, str)
                or not text or " ".join(text.split()) != text
                or current != {**first, "content": [{"type": "text", "text": text}]}):
            raise ValueError("BookStack return supports plain text inside original standalone HTML paragraphs")
        start, end = parser.plain_regions[index]
        original = html[start:end]
        start += len(original) - len(original.lstrip())
        end -= len(original) - len(original.rstrip())
        replacements.append((start, end, escape(text, quote=False)))
        expected[index] = text
    for start, end, text in reversed(replacements):
        html = html[:start] + text + html[end:]
    revised = parse_html(html)
    if revised.paragraphs != expected or revised.references != parser.references:
        raise ValueError("BookStack edited HTML failed projection or reference verification")
    return html


def edited_archive(raw, graph, first, current, marker):
    if (marker.get("kind") != "page" or marker.get("render") != "html_text"
            or first["title"] != current["title"] or first["source_id"] != current["source_id"]
            or first["source_revision"] != current["source_revision"]
            or first["editor_json"]["attrs"] != current["editor_json"]["attrs"]):
        raise ValueError("BookStack return requires an HTML page with its original identity and relations")
    node = graph
    for segment in marker["path"]:
        node = node[segment]
    if node.get("id") != marker["native_id"] or node.get("name") != first["title"]:
        raise ValueError("the selected page does not match its BookStack entity path")
    html = replace_html(node["html"], first["editor_json"]["content"], current["editor_json"]["content"])
    if html == node["html"]:
        return raw, []
    node["html"] = html
    return rewrite_manifest(raw, graph), [marker["path"]]


def rewrite_manifest(raw, graph):
    manifest = encoded(graph)
    if len(manifest) > FILE_LIMIT:
        raise ValueError("updated BookStack data.json exceeds the member budget")
    result = BytesIO()
    with ZipFile(BytesIO(raw)) as source, ZipFile(result, "w") as target:
        target.comment = source.comment
        for entry in source.infolist():
            target.writestr(copy(entry), manifest if entry.filename == "data.json" else source.read(entry))
    updated = result.getvalue()
    archive_data(updated)
    return updated


def edited_tag(call, raw, graph, files, first, current, marker):
    keys = ("document_id", "source_id", "source_revision", "title")
    if any(first[key] != current[key] for key in keys) or first["title"] != "BookStack page tags":
        raise ValueError("BookStack tag return keeps its original identity")
    ref = marker["index"]
    original_index = call("GET", DOCUMENTS + "/" + quote(ref["document_id"], safe="") + "/versions/1")
    if (any(original_index[key] != ref[key] for key in ("document_id", "version", "content_sha256"))
            or original_index["editor_json"]["attrs"]["bookstack_archive"] != {key: value for key, value in marker.items() if key != "index"}):
        raise ValueError("BookStack tag return requires the original archive index")
    refs = {row["record_id"]: row["reference"]
            for row in original_index["editor_json"]["attrs"]["archeaxis_collection"]["records"]}
    notes = plan(graph, files)
    original = first["editor_json"]
    old_collection = tag_collection(notes, refs.__getitem__)
    edited = current["editor_json"]
    if old_collection is None or original != {"type": "doc", "attrs": {"bookstack_tags": marker,
            "archeaxis_collection": old_collection}, "content": []}:
        raise ValueError("saved BookStack tag projection differs from the original archive")
    before, after = old_collection["records"], edited["attrs"]["archeaxis_collection"]["records"]
    if len(before) != len(after):
        raise ValueError("BookStack tag return keeps every original tag row")
    changes = [i for i, (a, b) in enumerate(zip(before, after, strict=True)) if a != b]
    if not changes and edited == original:
        return raw, [], None
    if len(changes) != 1:
        raise ValueError("BookStack tag return changes one existing value")
    index = changes[0]
    value = after[index]["values"]["value"]
    if not isinstance(value, str) or len(value.encode()) > 255 or any(ord(c) < 32 for c in value):
        raise ValueError("BookStack tag values must be bounded plain text")
    expected = deepcopy(original)
    expected["attrs"]["archeaxis_collection"]["records"][index]["values"]["value"] = value
    if expected != edited:
        raise ValueError("BookStack tag return keeps tag names, page identities and order")
    row = before[index]
    if value == row["values"]["value"]:
        raise ValueError("select an existing BookStack tag with a changed value")
    key, slot = (row["source_payload"][name] for name in ("key", "slot"))
    path = notes[key]["path"]
    node = graph
    for segment in path:
        node = node[segment]
    node["tags"][slot]["value"] = value
    return rewrite_manifest(raw, graph), [path], {"page": key, "name": row["values"]["name"], "slot": slot}


def export_zip(call, document, output, version=1):
    if output.suffix.lower() != ".zip":
        raise ValueError("choose a new ZIP output")
    route = DOCUMENTS + "/" + quote(document, safe="") + "/versions/"
    snapshot = call("GET", route + "1")
    attrs = snapshot["editor_json"].get("attrs", {})
    marker = attrs.get("bookstack_archive") or attrs.get("bookstack_tags") or attrs.get("bookstack", {})
    source = {"source_id": snapshot["source_id"], "sha256": snapshot["source_revision"]}
    if marker.get("schema") != SCHEMA or marker.get("archive") != source:
        raise ValueError("select the index or a page of an imported BookStack Portable ZIP")
    raw = original_bytes(call, source["source_id"], source["sha256"])
    graph, files = archive_data(raw)
    changed = []
    tag = None
    if version != 1:
        current = call("GET", route + str(version))
        if "bookstack_tags" in attrs:
            raw, changed, tag = edited_tag(call, raw, graph, files, snapshot, current, marker)
        else:
            raw, changed = edited_archive(raw, graph, snapshot, current, marker)
    with output.open("xb") as stream:
        try:
            stream.write(raw)
        except BaseException:
            stream.close()
            output.unlink(missing_ok=True)
            raise
    report = {"schema": SCHEMA, "archive": source, "sha256": digest(raw), "version": version,
              "changed_entities": changed, "losses": LOSSES}
    if tag is not None:
        report["changed_tag"] = tag
    return report


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    incoming = actions.add_parser("import")
    incoming.add_argument("zip", type=Path)
    outgoing = actions.add_parser("export")
    outgoing.add_argument("--document", required=True, help="BookStack import index, HTML page or native page tags document ID")
    outgoing.add_argument("--version", type=int, default=1, help="page version for finite edited return")
    outgoing.add_argument("--output", type=Path, required=True, help="new output ZIP")
    args = cli.parse_args(argv)
    if not args.core:
        cli.error("pass --core or set ARCHEAXIS_CORE_BASE")
    if args.action == "export" and args.version < 1:
        cli.error("--version must be positive")

    def call(method, route, body=None):
        status, value = core_client.call(args.core, method, route, token, body)
        if status not in (200, 201, 202):
            raise CoreError(method, route, status, value)
        return value

    try:
        report = (import_zip(call, args.zip) if args.action == "import"
                  else export_zip(call, args.document, args.output, args.version))
    except (OSError, ValueError, TypeError, KeyError, AttributeError, RuntimeError, BadZipFile) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(report, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

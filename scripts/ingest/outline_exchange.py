"""Import an Outline Markdown ZIP and return a selected, optionally edited note in a ZIP copy."""

from __future__ import annotations

import argparse
import json
import ntpath
import posixpath
import re
import stat
import sys
from copy import copy
from io import BytesIO
from pathlib import Path, PurePosixPath, PureWindowsPath
from urllib.parse import quote, unquote, urlsplit
from zipfile import BadZipFile, ZipFile

from markdown_it import MarkdownIt

from scripts.ingest.obsidian_vault import (
    DOCUMENTS,
    CoreError,
    digest,
    markdown_bytes,
    original_bytes,
)
from shared import core_client

SCHEMA = "archeaxis.outline-markdown-zip/v1"
MAX_ZIP = 4 * 1024 * 1024
MAX_EXPANDED = 12 * 1024 * 1024
MAX_MEMBER = 2 * 1024 * 1024
MAX_TEXT = 256 * 1024
MAX_ENTRIES = 256
MAX_NOTES = 100
MAX_LINKS = 100
MARKDOWN_EXTENSIONS = {".md", ".markdown"}
BUCKETS = {"uploads", "public", "attachments"}
MARKDOWN = MarkdownIt("commonmark", {"html": False}).enable("table")
is_reserved = getattr(ntpath, "isreserved", lambda part: PureWindowsPath(part).is_reserved())
LOSSES = (
    "Collection folders and matching page/folder pairs supply the hierarchy in this Markdown ZIP profile.",
    "Local paths bind to exact archived members. Outline /doc identifiers without a manifest and remote files stay unresolved.",
    "Empty or hidden ZIP metadata remains in the original. Unrepresented folder parents are recorded without creating synthetic pages.",
    "Return copies preserve ZIP structure and link destinations. Outline application restore, sharing and live synchronization are outside this operation.",
)


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")


def validate_name(name):
    parts = name.split("/")
    if len(name.encode("utf-8")) > 512 or len(parts) > 24 or any(
        not part or part in {".", ".."} or part.endswith((".", " ")) or is_reserved(part)
        or re.search(r'[\x00-\x1f<>:"|?*\\]', part)
        for part in parts
    ):
        raise ValueError(f"unsafe Outline ZIP path: {name!r}")
    return parts


def read_archive(raw):
    if not 0 < len(raw) <= MAX_ZIP:
        raise ValueError("select an Outline Markdown ZIP of at most 4 MiB")
    with ZipFile(BytesIO(raw)) as archive:
        entries = archive.infolist()
        if not 1 <= len(entries) <= MAX_ENTRIES or sum(entry.file_size for entry in entries) > MAX_EXPANDED:
            raise ValueError("Outline ZIP exceeds the file count or byte budget")
        paths, spellings, data = set(), {}, {}
        for entry in entries:
            name = entry.filename.removesuffix("/") if entry.is_dir() else entry.filename
            parts = validate_name(name)
            key = name.casefold()
            if (key in paths or entry.orig_filename != entry.filename
                    or entry.flag_bits & 1 or stat.S_ISLNK(entry.external_attr >> 16)):
                raise ValueError("repeated, linked or ZIP-encrypted Outline member")
            paths.add(key)
            for pos in range(1, len(parts) + 1):
                prefix = "/".join(parts[:pos])
                if spellings.setdefault(prefix.casefold(), prefix) != prefix:
                    raise ValueError("ambiguous case in Outline ZIP member path")
            if not entry.is_dir():
                if entry.file_size > MAX_MEMBER:
                    raise ValueError("Outline ZIP member exceeds 2 MiB")
                data[name] = archive.read(entry)
        if any(parent in data for name in data for parent in map(str, PurePosixPath(name).parents)):
            raise ValueError("Outline ZIP contains a file and its descendant")
        return entries, archive.comment, data


def visible_members(data):
    return {name: raw for name, raw in data.items() if not any(
        part == "__MACOSX" or part.startswith(".") for part in name.split("/")
    )}


def page_title(body, path):
    first = body.split("\n", 1)[0].rstrip("\r")
    title = first[2:].strip() if first.startswith("# ") else PurePosixPath(path).stem
    if not title or len(title.encode("utf-8")) > 1024:
        raise ValueError("Outline note title is empty or too long")
    return title


def markdown_links(body):
    links = []
    for token in MARKDOWN.parse(body):
        for child in token.children or []:
            field = {"image": "src", "link_open": "href"}.get(child.type)
            target = child.attrGet(field) if field else None
            if target:
                links.append((child.type == "image", target))
    if len(links) > MAX_LINKS:
        raise ValueError("Outline note exceeds the supported Markdown reference budget")
    return links


def resolve_path(path, destination, files, collection):
    try:
        url = urlsplit(destination)
        if url.scheme or url.netloc:
            return None, "external_link"
        target = unquote(url.path, errors="strict")
        if target.startswith("/doc/"):
            return None, "outline_id_absent_from_markdown_zip"
        if not target:
            return None, "local_anchor"
        if target.startswith("/") or url.query:
            return None, "unsupported_absolute_or_query_path"
        candidate = posixpath.normpath(posixpath.join(posixpath.dirname(path), target))
        validate_name(candidate)
    except (ValueError, UnicodeError):
        return None, "unsafe_relative_path"
    if candidate in files:
        return candidate, None
    relative = posixpath.normpath(target)
    if relative.split("/", 1)[0] in BUCKETS:
        rooted = posixpath.join(collection, relative)
        if rooted in files:
            return rooted, None
    return None, "member_absent_from_markdown_zip"


def note_plan(data):
    files = visible_members(data)
    notes = {}
    stems = {}
    for path, raw in files.items():
        member = PurePosixPath(path)
        parts = member.parts
        if member.suffix.lower() not in MARKDOWN_EXTENSIONS or any(item in BUCKETS for item in parts[:-1]):
            continue
        if not raw:
            continue
        if len(raw) > MAX_TEXT:
            raise ValueError("Outline Markdown member exceeds 256 KiB")
        body = raw.decode("utf-8-sig")
        prefix = member.with_suffix("").as_posix()
        if prefix in stems:
            raise ValueError("Outline ZIP has two Markdown files for the same page path")
        stems[prefix] = path
        notes[path] = {"title": page_title(body, path), "body": body,
                       "collection": parts[0] if len(parts) > 1 else "",
                       "links": [], "assets": [], "unbound": []}
    if not 1 <= len(notes) <= MAX_NOTES:
        raise ValueError("select an Outline Markdown ZIP with 1 to 100 readable pages")
    for path, note in notes.items():
        member = PurePosixPath(path)
        enclosing = member.parent.as_posix()
        note["parent"] = stems.get(enclosing) if len(member.parts) > 2 else None
        note["folder_parent"] = enclosing if len(member.parts) > 2 and note["parent"] is None else None
        for image, destination in markdown_links(note["body"]):
            target, issue = resolve_path(path, destination, files, note["collection"])
            if target in notes and not image:
                if target not in note["links"]:
                    note["links"].append(target)
            elif target in files and target not in notes and files[target]:
                attachment = (target, image)
                if attachment not in note["assets"]:
                    note["assets"].append(attachment)
            elif issue not in {"external_link", "local_anchor"}:
                note["unbound"].append({"target": destination, "reason": issue or "unreadable_member"})
    if sum(len(note["links"]) for note in notes.values()) > 1000:
        raise ValueError("Outline ZIP exceeds the total document reference budget")
    return notes


def store(call, name, raw):
    response = call("POST", "/api/v1/imports", core_client.import_request(PurePosixPath(name).name, raw))
    if response["sha256"] != digest(raw):
        raise ValueError("Core stored bytes that differ from Outline ZIP input")
    return {key: response[key] for key in ("source_id", "sha256")}


def save(call, archive, kind, key, title, source, editor):
    request = "outline-markdown-v1-" + digest(encoded([archive["sha256"], kind, key]))
    response = call("POST", DOCUMENTS, {"create_request_id": request, "title": title, "editor_json": editor,
                  "source_id": source["source_id"], "source_revision": source["sha256"]})
    return {key: response[key] for key in ("document_id", "version", "content_sha256")}


def note_editor(path, note, archive, assets):
    relations = []
    for member, image in note["assets"]:
        edge = {"id": "outline-attachment-" + digest(encoded([member, image]))[:24],
                "kind": "related", "label": member, "target": {"kind": "source", **assets[member]}}
        if image:
            edge["presentation"] = "embed"
        relations.append(edge)
    meta = {"schema": SCHEMA, "archive": archive, "member": path, "collection_folder": note["collection"],
            "parent_member": note["parent"], "unrepresented_folder_parent": note["folder_parent"],
            "attachment_paths": {member: assets[member] for member, _ in note["assets"]},
            "unbound": note["unbound"]}
    return {"type": "doc", "attrs": {"outline_note": meta, "archeaxis_markup": "markdown",
                                     "archeaxis_relations": {"schema": "archeaxis.relations/v1", "relations": relations}},
            "content": [{"type": "paragraph", "attrs": {"block_id": "outline-markdown"},
                         "content": [{"type": "text", "text": note["body"]}]}]}


def import_archive(call, path):
    if path.suffix.lower() != ".zip":
        raise ValueError("select an Outline Markdown ZIP")
    with path.open("rb") as stream:
        raw = stream.read(MAX_ZIP + 1)
    _, _, data = read_archive(raw)
    notes = note_plan(data)
    archive = store(call, path.name, raw)
    asset_paths = dict.fromkeys(member for note in notes.values() for member, _ in note["assets"])
    assets = {member: store(call, member, data[member]) for member in asset_paths}
    pages = {}
    for member, note in notes.items():
        source = store(call, member, data[member])
        editor = note_editor(member, note, archive, assets)
        pages[member] = save(call, archive, "note", member, note["title"], source, editor)

    def ref(member):
        doc = pages[member]
        return {"kind": "document", "document_id": doc["document_id"], "version": doc["version"]}

    records = []
    for member, note in notes.items():
        records.append({"record_id": "outline-" + digest(member.encode("utf-8"))[:24], "reference": ref(member),
                        "values": {"title": note["title"], "collection": note["collection"], "path": member,
                                   "parent": [ref(note["parent"])] if note["parent"] else [],
                                   "linked-pages": [ref(target) for target in note["links"]]},
                        "source_payload": {"folder_parent": note["folder_parent"], "unbound": note["unbound"]}})
    properties = [{"property_id": key, "name": title, "kind": kind} for key, title, kind in (
        ("title", "Document", "text"), ("collection", "Collection folder", "text"), ("path", "ZIP path", "text"),
        ("parent", "Parent document", "relation"), ("linked-pages", "Internal document links", "relation"),
    )]
    collection = {"schema": "archeaxis.collection/v1", "properties": properties, "records": records,
                  "views": [{"view_id": "all", "name": "Outline documents", "kind": "table"}]}
    index = save(call, archive, "index", "", "Outline Markdown export index", archive, {
        "type": "doc", "attrs": {"outline_archive": {"schema": SCHEMA, "source": archive},
                                 "archeaxis_collection": collection}, "content": [],
    })
    return {"schema": SCHEMA, "archive": archive, "index": index, "notes": pages, "assets": assets,
            "unbound": {name: note["unbound"] for name, note in notes.items() if note["unbound"]}, "losses": LOSSES}


def editor_body(editor):
    blocks = editor["content"]
    if len(blocks) != 1 or blocks[0]["attrs"]["block_id"] != "outline-markdown":
        raise ValueError("Outline return keeps the single imported Markdown block")
    nodes = blocks[0]["content"]
    if (len(nodes) != 1 or not isinstance(nodes[0].get("text"), str)
            or nodes[0] != {"type": "text", "text": nodes[0]["text"]}):
        raise ValueError("Outline return expects plain Markdown source text")
    return nodes[0]["text"]


def image_replacement(path, note, body, data):
    original = markdown_links(note["body"])
    revised = markdown_links(body)
    if original == revised:
        return None
    if len(original) != len(revised):
        raise ValueError("Outline return preserves reference count and order")
    changed = [(before, after) for before, after in zip(original, revised, strict=True) if before != after]
    if len(changed) != 1 or not all(is_image for is_image, _ in changed[0]):
        raise ValueError("Outline return preserves original link destinations or changes one archived PNG image")
    (_, previous), (_, selected) = changed[0]
    old_token, new_token = f"]({previous})", f"]({selected})"
    if note["body"].count(old_token) != 1 or note["body"].replace(old_token, new_token, 1) != body:
        raise ValueError("change only one unambiguous inline Outline image destination")
    files = visible_members(data)
    prefix = note["collection"] + "/uploads/"
    targets = []
    for target in (previous, selected):
        url = urlsplit(target)
        if url.scheme or url.netloc or url.query or url.fragment:
            raise ValueError("Outline PNG replacement needs a plain local upload path")
        member, _ = resolve_path(path, target, files, note["collection"])
        if (not member or not member.startswith(prefix) or not member.lower().endswith(".png")
                or not files[member].startswith(b"\x89PNG\r\n\x1a\n")):
            raise ValueError("both Outline PNGs must be present in the same archived collection's uploads")
        targets.append(member)
    previous_member, selected_member = targets
    if previous_member == selected_member:
        raise ValueError("select a different archived Outline PNG")
    return {"previous_member": previous_member, "selected_member": selected_member,
            "selected_sha256": digest(files[selected_member])}


def export_archive(call, document, version, output):
    if output.suffix.lower() != ".zip":
        raise ValueError("choose a new ZIP file")
    route = DOCUMENTS + "/" + quote(document, safe="") + "/versions/"
    first = call("GET", route + "1")
    current = first if version == 1 else call("GET", route + str(version))
    meta = first["editor_json"].get("attrs", {}).get("outline_note", {})
    if meta.get("schema") != SCHEMA:
        raise ValueError("select a document imported from an Outline Markdown ZIP")
    if any(first[key] != current[key] for key in ("source_id", "source_revision", "title")):
        raise ValueError("Outline return keeps the original source and title")
    archive = meta["archive"]
    raw = original_bytes(call, archive["source_id"], archive["sha256"])
    entries, comment, data = read_archive(raw)
    path = meta["member"]
    notes = note_plan(data)
    note = notes[path]
    if (first["source_revision"] != digest(data[path])
            or original_bytes(call, first["source_id"], first["source_revision"]) != data[path]
            or editor_body(first["editor_json"]) != note["body"] or first["title"] != note["title"]):
        raise ValueError("the document does not match the original Outline member")
    baseline, edited = first["editor_json"], current["editor_json"]
    body = editor_body(edited)
    patched_shape = {**edited, "content": [{**edited["content"][0], "content": baseline["content"][0]["content"]}]}
    if patched_shape != baseline or page_title(body, path) != note["title"]:
        raise ValueError("Outline return preserves the Markdown block and source title")
    image = image_replacement(path, note, body, data)
    replaced = markdown_bytes(body, data[path])
    if len(replaced) > MAX_TEXT:
        raise ValueError("Outline return exceeds the Markdown member budget")
    changed = replaced != data[path]
    if changed:
        buffer = BytesIO()
        with ZipFile(buffer, "w") as result:
            result.comment = comment
            for entry in entries:
                content = b"" if entry.is_dir() else replaced if entry.filename == path else data[entry.filename]
                result.writestr(copy(entry), content)
        raw = buffer.getvalue()
        read_archive(raw)
    with output.open("xb") as stream:
        try:
            stream.write(raw)
        except BaseException:
            stream.close()
            output.unlink(missing_ok=True)
            raise
    result = {"schema": SCHEMA, "document_id": document, "version": version, "archive": archive,
              "sha256": digest(raw), "changed_members": [path] if changed else [], "losses": LOSSES}
    if image is not None:
        result["image_replacement"] = image
        result["losses"] = LOSSES[:-1] + (
            "Selected return replaces one archived PNG destination. Remaining link destinations and members stay fixed.",
            "Outline application restore, sharing and live synchronization are outside this operation.",
        )
    return result


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    incoming = actions.add_parser("import")
    incoming.add_argument("zip", type=Path)
    outgoing = actions.add_parser("export")
    outgoing.add_argument("--document", required=True, help="imported Outline note ID")
    outgoing.add_argument("--version", required=True, type=int)
    outgoing.add_argument("--output", required=True, type=Path, help="new ZIP file")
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
        report = (import_archive(call, args.zip) if args.action == "import"
                  else export_archive(call, args.document, args.version, args.output))
    except (OSError, ValueError, KeyError, TypeError, AttributeError, RuntimeError, BadZipFile) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(report, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

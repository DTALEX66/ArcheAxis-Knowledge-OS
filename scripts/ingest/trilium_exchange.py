"""Exchange selected Trilium format-version 2 HTML notes through Core."""

from __future__ import annotations

import argparse
import copy
import html
import io
import json
import re
import stat
import sys
import zipfile
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from urllib.parse import quote

from scripts.ingest.obsidian_vault import CoreError, DOCUMENTS, digest, original_bytes
from shared import core_client


SCHEMA = "archeaxis.trilium-note-exchange/v1"
INCLUDED_PDF = "archeaxis.trilium-included-pdf/v1"
META = "!!!meta.json"
ZIP_LIMIT = 16 * 1024 * 1024
EXPANDED_LIMIT = 64 * 1024 * 1024
MEMBER_LIMIT = 5000
HTML_LIMIT = 512 * 1024
ITEM_LIMIT = 200
LIST = re.compile(r"\s*<(?P<tag>ul|ol)>(?P<items>.*?)</(?P=tag)>\s*", re.DOTALL)
ITEM = re.compile(r"\s*<li>(?P<text>[^<>]*)</li>")
TYPES = {"ul": "bulletList", "ol": "orderedList"}
LOSSES = (
    "Only plain text in existing list items can be updated. Rich text, nested lists, "
    "list restructuring and note renaming are outside this exchange.",
    "Only the selected note is projected to an AAOS document. Other notes, attributes, "
    "relationships, attachments and scripts are retained in the ZIP without being interpreted.",
    "A changed ZIP is recompressed. Other member payloads, including !!!meta.json, "
    "are preserved byte for byte.",
)


def input_zip(raw):
    if not raw or len(raw) > ZIP_LIMIT:
        raise ValueError("select a nonempty Trilium ZIP of at most 16 MiB")
    archive = zipfile.ZipFile(io.BytesIO(raw))
    try:
        entries = archive.infolist()
        if len(entries) > MEMBER_LIMIT or sum(entry.file_size for entry in entries) > EXPANDED_LIMIT:
            raise ValueError("Trilium ZIP exceeds the member or expanded size budget")
        names = set()
        for entry in entries:
            name = entry.orig_filename.removesuffix("/") if entry.is_dir() else entry.orig_filename
            path = PurePosixPath(name)
            if (not path.parts or path.is_absolute() or name != path.as_posix() or ".." in path.parts
                    or any(char in name for char in ("\x00", "\\", ":")) or entry.filename in names
                    or entry.flag_bits & 1 or stat.S_ISLNK(entry.external_attr >> 16)):
                raise ValueError("Trilium ZIP contains an ambiguous or unsupported member path or type")
            names.add(entry.filename)
        return archive
    except BaseException:
        archive.close()
        raise


def note_metadata(archive, member):
    entry = archive.getinfo(member)
    path = PurePosixPath(entry.filename).parts
    if not path or len(path) > 64 or entry.is_dir() or not member.lower().endswith(".html"):
        raise ValueError("select one HTML member in the Trilium ZIP")
    meta = json.loads(archive.read(META))
    if not isinstance(meta, dict) or meta.get("formatVersion") != 2 or not isinstance(meta.get("files"), list):
        raise ValueError("select a native Trilium ZIP with formatVersion 2 metadata")
    pending = [(path, (), note) for note in meta["files"]]
    matches = []
    visited = 0
    while pending:
        remaining, ancestors, note = pending.pop()
        visited += 1
        if visited > MEMBER_LIMIT or not isinstance(note, dict):
            raise ValueError("Trilium metadata exceeds the supported tree budget")
        selected = len(remaining) == 1 and note.get("dataFileName") == remaining[0]
        parent = len(remaining) > 1 and note.get("dirFileName") == remaining[0]
        if not selected and not parent:
            continue
        ident = note.get("noteId")
        if not isinstance(ident, str) or not ident or len(ident) > 128:
            raise ValueError("Trilium metadata does not contain a valid note identifier")
        lineage = (*ancestors, ident)
        if selected:
            if (note.get("isClone") is not False or note.get("type") != "text" or note.get("format") != "html"
                    or note.get("mime") != "text/html" or note.get("notePath") != list(lineage)
                    or not isinstance(note.get("title"), str) or not note["title"].strip()
                    or len(note["title"].encode("utf-8")) > 1024):
                raise ValueError("select a non-cloned Trilium HTML text note with a consistent metadata identity")
            matches.append(note)
        else:
            children = note.get("children", [])
            if not isinstance(children, list):
                raise ValueError("Trilium metadata contains invalid child notes")
            pending.extend((remaining[1:], lineage, child) for child in children)
    if len(matches) != 1:
        raise ValueError("the selected member does not identify one Trilium note in !!!meta.json")
    return matches[0], meta.get("appVersion")


class NoteBody(HTMLParser):
    """Locate the exported ck-content wrapper without reserializing the original HTML."""

    def __init__(self, source):
        super().__init__(convert_charrefs=False)
        self.line_offsets = [0, *(line.end() for line in re.finditer("\n", source))]
        self.level = 0
        self.start = None
        self.body = None

    def source_offset(self):
        line, column = self.getpos()
        return self.line_offsets[line - 1] + column

    def handle_starttag(self, tag, attrs):
        if tag != "div":
            return
        if self.level:
            self.level += 1
        if ("class", "ck-content") in attrs:
            if self.start is not None:
                raise ValueError("multiple Trilium HTML note bodies")
            self.start = self.source_offset() + len(self.get_starttag_text())
            self.level = 1

    def handle_endtag(self, tag):
        if tag == "div" and self.level:
            self.level -= 1
            if not self.level:
                self.body = (self.start, self.source_offset())


def validate_text(value):
    if (not value or value != value.strip() or any(c in value for c in ("\x00", "\r", "\n", "\t"))
            or len(value.encode("utf-8")) > 16 * 1024):
        raise ValueError("each list item must contain one nonempty line of plain text")


def parse_note(raw):
    if not raw or len(raw) > HTML_LIMIT:
        raise ValueError("selected HTML note exceeds the plain-list size budget")
    source = raw.decode("utf-8")
    parser = NoteBody(source)
    parser.feed(source)
    parser.close()
    if not parser.body:
        raise ValueError("selected HTML lacks the Trilium ck-content note wrapper")
    left, right = parser.body
    match = LIST.fullmatch(source[left:right])
    if not match:
        raise ValueError("selected note body must be one plain HTML list")
    items = match["items"]
    offset = left + match.start("items")
    positions, values, cursor = [], [], 0
    while one := ITEM.match(items, cursor):
        value = html.unescape(one["text"])
        validate_text(value)
        positions.append((offset + one.start("text"), offset + one.end("text")))
        values.append(value)
        cursor = one.end()
    if items[cursor:].strip() or not 1 <= len(values) <= ITEM_LIMIT:
        raise ValueError("select one list with 1–200 plain items and no nested or formatted content")
    return source, match["tag"], positions, values


def editor_json(tag, items, marker):
    attrs = {"block_id": "trilium-list"}
    if tag == "ol":
        attrs["start"] = 1
    children = []
    for i, text in enumerate(items):
        paragraph = {"type": "paragraph", "attrs": {"block_id": f"trilium-text-{i}"},
                     "content": [{"type": "text", "text": text}]}
        children.append({"type": "listItem", "attrs": {"block_id": f"trilium-item-{i}"}, "content": [paragraph]})
    return {"type": "doc", "attrs": {"trilium": marker},
            "content": [{"type": TYPES[tag], "attrs": attrs, "content": children}]}


def edited_items(editor, tag, original, marker):
    blocks = editor["content"]
    expected = editor_json(tag, original, marker)["content"]
    if (editor["type"] != "doc" or editor.get("attrs", {}).get("trilium") != marker
            or len(blocks) != 1 or len(blocks[0]["content"]) != len(original)):
        raise ValueError("writeback requires the same list and list item identities")
    projected = copy.deepcopy(blocks)
    values = []
    for shape, baseline in zip(projected[0]["content"], expected[0]["content"], strict=True):
        if len(shape["content"]) != 1:
            raise ValueError("writeback requires one plain paragraph per original list item")
        para = shape["content"][0]
        parts = para["content"]
        if any(span.get("type") != "text" or span.get("marks") or not isinstance(span.get("text"), str)
               for span in parts):
            raise ValueError("formatted inline content cannot be written to a plain list item")
        value = "".join(part["text"] for part in parts)
        validate_text(value)
        values.append(value)
        para["content"] = baseline["content"][0]["content"]
    if projected != expected:
        raise ValueError("writeback cannot change list type, structure or item identities")
    return values


def replace_items(source, positions, original, values):
    slices = []
    cursor = 0
    for (start, end), before, after in zip(positions, original, values, strict=True):
        slices.append(source[cursor:start])
        slices.append(source[start:end] if before == after else html.escape(after, quote=False))
        cursor = end
    slices.append(source[cursor:])
    result = "".join(slices).encode("utf-8")
    if parse_note(result)[3] != values:
        raise ValueError("the returned HTML could not be verified against the edited list")
    return result


def store(call, name, raw):
    source = call("POST", "/api/v1/imports", core_client.import_request(name, raw))
    if source["sha256"] != digest(raw):
        raise ValueError("stored bytes differ from the selected Trilium source")
    return {key: source[key] for key in ("source_id", "sha256")}


def marker_for(member, note, archive_source):
    return {"schema": SCHEMA, "member": member, "note_id": note["noteId"],
            "note_path": note["notePath"], "archive": archive_source}


def import_note(call, zip_path, member):
    with zip_path.open("rb") as stream:
        raw = stream.read(ZIP_LIMIT + 1)
    with input_zip(raw) as archive:
        note, app_version = note_metadata(archive, member)
        if archive.getinfo(member).file_size > HTML_LIMIT:
            raise ValueError("selected HTML note exceeds the plain-list size budget")
        note_bytes = archive.read(member)
        try:
            _, tag, _, items = parse_note(note_bytes)
        except ValueError:
            if not native_inclusions(note):
                raise
            inclusion = included_pdf(archive, member, note, note_bytes)
        else:
            inclusion = None
    if inclusion is not None:
        return save_included_pdf(call, zip_path.name, raw, member, note, app_version, note_bytes, inclusion)
    archive_source = store(call, zip_path.name, raw)
    note_source = store(call, PurePosixPath(member).name, note_bytes)
    marker = marker_for(member, note, archive_source)
    request = digest(json.dumps([archive_source["sha256"], member], ensure_ascii=False).encode("utf-8"))
    document = call("POST", DOCUMENTS, {"create_request_id": "trilium-" + request, "title": note["title"],
                    "source_id": note_source["source_id"], "source_revision": note_source["sha256"],
                    "editor_json": editor_json(tag, items, marker)})
    return {**marker, "app_version": app_version, "note_source": note_source,
            "document_id": document["document_id"], "version": document["version"], "items": len(items),
            "losses": LOSSES}


class IncludedNotes(HTMLParser):
    HIDDEN = {"script", "style", "iframe", "object", "template", "noscript", "svg"}
    BLOCKS = {"p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "pre", "br", "tr"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.hidden = []
        self.includes = []
        self.blocks = []
        self.buffer = []

    def flush(self):
        text = " ".join("".join(self.buffer).split())
        if text:
            self.blocks.append(text)
        self.buffer.clear()

    def handle_starttag(self, tag, attrs):
        if tag in self.HIDDEN:
            self.hidden.append(tag)
        if self.hidden:
            return
        if tag in self.BLOCKS:
            self.flush()
        if tag == "section" and ("class", "include-note") in attrs:
            self.flush()
            self.includes.append([value for key, value in attrs if key == "data-note-id"])
            self.blocks.append(None)
            self.hidden.append(tag)

    def handle_endtag(self, tag):
        if self.hidden:
            if tag == self.hidden[-1]:
                self.hidden.pop()
            return
        if tag in self.BLOCKS:
            self.flush()

    def handle_data(self, data):
        if not self.hidden:
            self.buffer.append(data)


def native_inclusions(note):
    return [attr for attr in note.get("attributes", [])
            if attr.get("type") == "relation" and attr.get("name") == "includeNoteLink"]


def included_pdf(archive, member, note, raw):
    source = raw.decode("utf-8")
    wrapper = NoteBody(source)
    wrapper.feed(source)
    wrapper.close()
    links = native_inclusions(note)
    if not wrapper.body or len(links) != 1 or links[0].get("isInheritable") is not False:
        raise ValueError("select an HTML note with one direct Trilium inclusion")
    left, right = wrapper.body
    body = IncludedNotes()
    body.feed(source[left:right])
    body.close()
    body.flush()
    if len(body.blocks) > ITEM_LIMIT or body.hidden:
        raise ValueError("included-note body exceeds the block budget or contains unclosed elements")
    relation = links[0]
    target_id = relation.get("value")
    if not isinstance(target_id, str) or not target_id or body.includes != [[target_id]]:
        raise ValueError("the Trilium HTML inclusion disagrees with its native relation")
    children = [child for child in note.get("children", []) if child.get("noteId") == target_id]
    if len(children) != 1:
        raise ValueError("the included note is not one direct archived child")
    child = children[0]
    directory, filename = note.get("dirFileName"), child.get("dataFileName")
    if (child.get("isClone") is not False or child.get("type") != "file" or child.get("mime") != "application/pdf"
            or child.get("notePath") != [*note["notePath"], target_id]
            or any(not isinstance(part, str) or not part or PurePosixPath(part).parts != (part,)
                   or part == ".." for part in (directory, filename))
            or not filename.lower().endswith(".pdf")):
        raise ValueError("the included child is not a uniquely pinned archived PDF")
    target = (PurePosixPath(member).parent / directory / filename).as_posix()
    if archive.getinfo(target).file_size > ZIP_LIMIT:
        raise ValueError("included PDF exceeds the size budget")
    binary = archive.read(target)
    if not binary.startswith(b"%PDF-"):
        raise ValueError("included member is not a PDF")
    return relation, child, target, binary, body.blocks


def included_editor(member, note, relation, child, target, archive_source, pdf_source, blocks):
    marker = {**marker_for(member, note, archive_source), "schema": INCLUDED_PDF,
              "native_relation": relation, "pdf_note_path": child["notePath"], "pdf_member": target,
              "pdf_source": pdf_source}
    label = PurePosixPath(target).name
    edge = {"id": "trilium-include-note", "kind": "related", "label": label, "presentation": "embed",
            "target": {"kind": "source", **pdf_source}}
    content = []
    for index, text in enumerate(blocks):
        anchor = "trilium-include-note" if text is None else f"trilium-body-{index}"
        content.append({"type": "paragraph", "attrs": {"block_id": anchor},
                        "content": [{"type": "text", "text": label if text is None else text}]})
    return {"type": "doc", "attrs": {"trilium": marker,
                "archeaxis_relations": {"schema": "archeaxis.relations/v1", "relations": [edge]}},
            "content": content}


def save_included_pdf(call, archive_name, raw, member, note, version, html_bytes, inclusion):
    relation, child, target, binary, blocks = inclusion
    archive_source = store(call, archive_name, raw)
    note_source = store(call, PurePosixPath(member).name, html_bytes)
    pdf_source = store(call, PurePosixPath(target).name, binary)
    editor_args = (member, note, relation, child, target, archive_source, pdf_source)
    editor = included_editor(*editor_args, blocks)
    request = digest(json.dumps([archive_source["sha256"], member], ensure_ascii=False).encode("utf-8"))
    body = {"create_request_id": "trilium-included-pdf-" + request, "title": note["title"],
            "source_id": note_source["source_id"], "source_revision": note_source["sha256"], "editor_json": editor}
    try:
        document = call("POST", DOCUMENTS, body)
    except CoreError as error:
        if error.status != 409:
            raise
        # Preserve immutable v1 of the earlier PDF-only prototype when Core confirms exact replay.
        document = call("POST", DOCUMENTS, {**body, "editor_json": included_editor(*editor_args, [None])})
    return {**editor["attrs"]["trilium"], "app_version": version, "note_source": note_source,
            "document_id": document["document_id"], "version": document["version"]}


def write_archive(destination, raw):
    with destination.open("xb") as stream:
        try:
            stream.write(raw)
        except BaseException:
            stream.close()
            destination.unlink(missing_ok=True)
            raise


def export_included_pdf(call, first, marker, version, destination):
    if version != 1:
        raise ValueError("the included-PDF profile returns the original ZIP from imported version 1")
    member, archive_source, pdf = marker["member"], marker["archive"], marker["pdf_source"]
    raw = original_bytes(call, archive_source["source_id"], archive_source["sha256"])
    with input_zip(raw) as archive:
        note, app_version = note_metadata(archive, member)
        if archive.getinfo(member).file_size > HTML_LIMIT:
            raise ValueError("selected HTML note exceeds the size budget")
        html_bytes = archive.read(member)
        relation, child, target, binary, blocks = included_pdf(archive, member, note, html_bytes)
    editor_args = (member, note, relation, child, target, archive_source, pdf)
    permitted = (included_editor(*editor_args, blocks), included_editor(*editor_args, [None]))
    if (first["title"] != note["title"] or first["editor_json"] not in permitted
            or html_bytes != original_bytes(call, first["source_id"], first["source_revision"])
            or binary != original_bytes(call, pdf["source_id"], pdf["sha256"])):
        raise ValueError("stored note or included PDF differs from the native Trilium archive")
    write_archive(destination, raw)
    return {**marker, "app_version": app_version, "document_id": first["document_id"], "version": version,
            "content_sha256": first["content_sha256"], "sha256": digest(raw), "changed_members": []}


def export_note(call, document_id, version, destination):
    route = f"{DOCUMENTS}/{quote(document_id, safe='')}/versions/"
    first = call("GET", route + "1")
    marker = first["editor_json"].get("attrs", {}).get("trilium", {})
    if marker.get("schema") == INCLUDED_PDF:
        return export_included_pdf(call, first, marker, version, destination)
    current = first if version == 1 else call("GET", route + str(version))
    if marker.get("schema") != SCHEMA:
        raise ValueError("select a document imported from a Trilium ZIP")
    if (current["title"] != first["title"] or current["source_id"] != first["source_id"]
            or current["source_revision"] != first["source_revision"]):
        raise ValueError("writeback keeps the original Trilium note title and source")
    member = marker["member"]
    archive_source = marker["archive"]
    raw = original_bytes(call, archive_source["source_id"], archive_source["sha256"])
    with input_zip(raw) as archive:
        note, app_version = note_metadata(archive, member)
        original = archive.read(member)
        if (marker != marker_for(member, note, archive_source) or first["title"] != note["title"]
                or original != original_bytes(call, first["source_id"], first["source_revision"])):
            raise ValueError("saved note does not match its Trilium archive metadata and original HTML")
        source, tag, positions, before = parse_note(original)
        if edited_items(first["editor_json"], tag, before, marker) != before:
            raise ValueError("initial document does not match the original Trilium note")
        values = edited_items(current["editor_json"], tag, before, marker)
        if values != before:
            replacement = replace_items(source, positions, before, values)
            output = io.BytesIO()
            with zipfile.ZipFile(output, "w") as target:
                target.comment = archive.comment
                for entry in archive.infolist():
                    data = replacement if entry.filename == member else archive.read(entry)
                    target.writestr(copy.copy(entry), data)
            raw = output.getvalue()
            with input_zip(raw):
                pass
    write_archive(destination, raw)
    return {**marker, "app_version": app_version, "document_id": document_id, "version": version,
            "content_sha256": current["content_sha256"], "sha256": digest(raw),
            "changed_members": [member] if values != before else [], "losses": LOSSES}


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    incoming = actions.add_parser("import")
    incoming.add_argument("zip", type=Path)
    incoming.add_argument("--member", required=True, help="exact ZIP member path")
    outgoing = actions.add_parser("export")
    outgoing.add_argument("--document", required=True)
    outgoing.add_argument("--version", required=True, type=int)
    outgoing.add_argument("--output", required=True, type=Path)
    args = cli.parse_args(argv)
    if not args.core:
        cli.error("pass --core or set ARCHEAXIS_CORE_BASE")
    if args.action == "export" and args.version < 1:
        cli.error("--version must be positive")

    def call(method, path, body=None):
        status, value = core_client.call(args.core, method, path, token, body)
        if status not in (200, 201, 202):
            raise CoreError(method, path, status, value)
        return value

    try:
        if args.action == "import":
            result = import_note(call, args.zip, args.member)
        else:
            result = export_note(call, args.document, args.version, args.output)
    except (OSError, ValueError, KeyError, TypeError, AttributeError, IndexError, RuntimeError, zipfile.BadZipFile) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

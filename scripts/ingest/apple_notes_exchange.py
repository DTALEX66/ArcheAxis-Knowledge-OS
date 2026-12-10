"""Import a selected Apple Notes note-data record and return its source bytes."""
from __future__ import annotations

import argparse
import gzip
from io import BytesIO
from pathlib import Path
import re
import sys
from urllib.parse import quote, urlsplit
import json

from google.protobuf import descriptor_pb2, descriptor_pool, message_factory
from google.protobuf.message import DecodeError

from scripts.ingest.notion_exchange import store_source
from scripts.ingest.obsidian_vault import CoreError, DOCUMENTS, digest, original_bytes
from shared import core_client

SCHEMA = "archeaxis.apple-notes-zdata/v1"
MAX_BYTES = 512 * 1024


def message_type():
    # Wire fields from threeplanetssoftware/apple_cloud_notes_parser proto/notestore.proto.
    # Unknown wire fields remain in the retained original and aren't interpreted.
    file = descriptor_pb2.FileDescriptorProto(name="aaos_apple_notes_projection.proto",
                                              package="aaos.apple_notes", syntax="proto2")
    kind = descriptor_pb2.FieldDescriptorProto
    definitions = {
        "Attachment": ((1, "identifier", kind.TYPE_STRING), (2, "uti", kind.TYPE_STRING)),
        "Run": ((1, "length", kind.TYPE_INT32), (5, "weight", kind.TYPE_INT32),
                (6, "underline", kind.TYPE_INT32), (7, "strike", kind.TYPE_INT32),
                (9, "link", kind.TYPE_STRING), (12, "attachment", "Attachment")),
        "Note": ((2, "text", kind.TYPE_STRING), (5, "runs", "Run", True)),
        "Document": ((2, "version", kind.TYPE_INT32), (3, "note", "Note")),
        "Envelope": ((2, "document", "Document"),),
    }
    for name, fields in definitions.items():
        msg = file.message_type.add(name=name)
        for number, key, value_type, *repeated in fields:
            item = msg.field.add(number=number, name=key, label=kind.LABEL_REPEATED if repeated else kind.LABEL_OPTIONAL)
            if isinstance(value_type, str):
                item.type = kind.TYPE_MESSAGE
                item.type_name = f".{file.package}.{value_type}"
            else:
                item.type = value_type
    pool = descriptor_pool.DescriptorPool()
    pool.Add(file)
    return message_factory.GetMessageClass(pool.FindMessageTypeByName(file.package + ".Envelope"))


Envelope = message_type()


def link_mark(value):
    if any(ord(char) <= 32 for char in value):
        return None
    uri = urlsplit(value)
    if (uri.scheme in ("https", "http") and uri.hostname and not uri.username and not uri.password):
        return {"type": "link", "attrs": {"href": value}}
    return None


def decode(raw):
    if not raw or len(raw) > MAX_BYTES:
        raise ValueError("select an Apple Notes record up to 512 KiB")
    if raw.startswith(b"\x1f\x8b"):
        with gzip.GzipFile(fileobj=BytesIO(raw)) as source:
            payload = source.read(MAX_BYTES + 1)
    else:
        payload = raw
    if len(payload) > MAX_BYTES:
        raise ValueError("Apple Notes record exceeds the decoded limit")
    value = Envelope.FromString(payload)
    doc = value.document
    if not (value.HasField("document") and doc.HasField("version") and doc.HasField("note")
            and doc.note.HasField("text") and doc.note.text.strip()):
        raise ValueError("select an unencrypted Apple Notes note-data protobuf record")
    return doc


def project(raw):
    doc = decode(raw)
    note = doc.note
    title = next(line.strip() for line in note.text.splitlines() if line.strip())[:120]
    lines = [[]]
    links, attachments = [], []
    text = note.text.encode("utf-16-le")
    position = 0

    def emit(value, marks):
        parts = value.split("\n")
        for index, part in enumerate(parts):
            if index:
                lines.append([])
            if part:
                node = {"type": "text", "text": part}
                if marks:
                    node["marks"] = marks
                lines[-1].append(node)

    for run in note.runs:
        end = position + 2 * run.length
        if not run.HasField("length") or not position <= end <= len(text):
            raise ValueError("Apple Notes formatting range falls outside the note")
        chunk = text[position:end].decode("utf-16-le")
        marks = []
        for applied, kind in ((run.weight in (1, 3), "bold"), (run.weight in (2, 3), "italic"),
                              (run.underline, "underline"), (run.strike, "strike")):
            if applied:
                marks.append({"type": kind})
        if run.link:
            link = link_mark(run.link)
            links.append({"utf16_start": position // 2, "utf16_end": end // 2, "href": run.link,
                          "projected": link is not None})
            if link:
                marks.append(link)
        if run.HasField("attachment"):
            attachments.append({"utf16_start": position // 2, "identifier": run.attachment.identifier,
                                "uti": run.attachment.uti, "binary": "absent_from_note_record"})
            chunk = chunk.replace("\ufffc", "[Apple Notes attachment]")
        emit(chunk, marks)
        position = end
    emit(text[position:].decode("utf-16-le"), [])
    editor = {"type": "doc", "attrs": {"apple_notes": {
        "schema": SCHEMA, "document_wire_version": doc.version,
        "links": links, "attachments": attachments}},
        "content": [{"type": "paragraph", "attrs": {"block_id": f"apple-notes-line-{i}"}, "content": runs}
                    for i, runs in enumerate(lines, 1)]}
    if len(json.dumps(editor, ensure_ascii=False).encode()) > 768 * 1024:
        raise ValueError("Apple Notes projection exceeds the document limit")
    return title, editor


def import_record(call, path):
    with path.open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    title, editor = project(raw)
    source = store_source(call, path.name, raw)
    return call("POST", DOCUMENTS, {"create_request_id": "apple-notes-zdata-v1-" + source["sha256"],
                                    "title": title, "editor_json": editor, "source_id": source["source_id"],
                                    "source_revision": source["sha256"]})


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    actions.add_parser("import").add_argument("record", type=Path)
    out = actions.add_parser("export")
    out.add_argument("--document", required=True)
    out.add_argument("--output", type=Path, required=True)
    args = cli.parse_args(argv)
    if not args.core:
        cli.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, path, body=None):
        status, value = core_client.call(args.core, method, path, token, body)
        if status not in (200, 201, 202):
            raise CoreError(method, path, status, value)
        return value

    try:
        if args.action == "import":
            saved = import_record(call, args.record)
            result = {name: saved[name] for name in ("document_id", "version", "source_id", "source_revision")}
        else:
            saved = call("GET", DOCUMENTS + "/" + quote(args.document, safe="") + "/versions/1")
            marker = saved["editor_json"].get("attrs", {}).get("apple_notes", {})
            if marker.get("schema") != SCHEMA:
                raise ValueError("select an imported Apple Notes record")
            raw = original_bytes(call, saved["source_id"], saved["source_revision"])
            if project(raw)[1] != saved["editor_json"]:
                raise ValueError("the first document revision does not match its Apple Notes record")
            with args.output.open("xb") as stream:
                stream.write(raw)
            result = {"bytes": len(raw), "sha256": digest(raw), "version": 1}
    except (DecodeError, OSError, ValueError, KeyError, TypeError, AttributeError, EOFError) as exc:
        print(str(exc), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

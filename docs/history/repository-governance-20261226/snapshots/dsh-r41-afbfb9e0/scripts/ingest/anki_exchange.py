"""Save Anki notes as Core documents and export selected, edited fields for Anki text import."""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import csv
import hashlib
from html.parser import HTMLParser
import io
import json
import re
import sys
from pathlib import Path
from urllib.parse import quote, unquote

from scripts.ingest.obsidian_vault import original_bytes
from shared import core_client


def save_notes(call, job_id: str) -> dict:
    transform, loss = core_client.archive_job_result(call, job_id, "anki-package")
    graph = loss["params"]["structure"]["anki"]
    saved = []
    for note in graph["notes"]:
        fields = note["fields"]
        catalog = graph["note_types"].get(str(note["note_type_id"]), {})
        editor = {"type": "doc", "attrs": {"anki_guid": note["guid"], "anki_note_type": note["note_type"],
                  "anki_field_names": catalog.get("fields", {}), "anki_source_tags": note["tags"]},
                  "content": [{"type": "paragraph", "attrs": {"block_id": f"anki-field-{i}"},
                               "content": [{"type": "text", "text": field}] if field else []}
                              for i, field in enumerate(fields)]}
        doc = call("POST", "/api/v1/documents", {
            "create_request_id": f"anki-{transform['raw_sha256']}-{note['note_id']}",
            "source_id": transform["source_id"], "source_revision": transform["raw_sha256"],
            "title": (fields[0].strip() if fields else "")[:120] or note["note_type"], "editor_json": editor})
        saved.append({"guid": note["guid"], "document_id": doc["document_id"], "version": doc["version"]})
    return {"source_id": transform["source_id"], "documents": saved}


def _field_text(node):
    if node.get("type") != "paragraph":
        raise ValueError("Anki fields require source paragraphs with literal field HTML")
    pieces = []
    for child in node.get("content", []):
        if child.get("marks") or child.get("type") not in {"text", "hardBreak"}:
            raise ValueError("use literal Anki field HTML or line breaks for text export")
        pieces.append("\n" if child["type"] == "hardBreak" else child["text"])
    return "".join(pieces)


def _selected_fields(call, transform, notes, document_id, version=None):
    route = "/api/v1/documents/" + quote(document_id, safe="")
    doc = call("GET", route if version is None else f"{route}/versions/{version}")
    if version is not None and (doc["document_id"] != document_id or doc["version"] != version):
        raise ValueError("the selected Anki document version was not returned")
    editor = doc["editor_json"]
    guid = editor.get("attrs", {}).get("anki_guid")
    note = notes.get(guid)
    if (not note or doc["source_id"] != transform["source_id"]
            or doc["source_revision"] != transform["raw_sha256"]):
        raise ValueError("select an Anki source note from this archive job")
    original = doc if doc["version"] == 1 else call("GET", route + "/versions/1")
    if original["editor_json"].get("attrs", {}).get("anki_guid") != guid:
        raise ValueError("Anki note identity changed from the saved document")
    nodes = editor.get("content", [])
    field_ids = [f"anki-field-{i}" for i in range(len(note["fields"]))]
    by_field = {node.get("attrs", {}).get("block_id"): node for node in nodes}
    if len(nodes) != len(field_ids) or set(by_field) != set(field_ids):
        raise ValueError("the document no longer has one block per native Anki field")
    return note, doc["version"], [_field_text(by_field[key]) for key in field_ids]


_PREVIEW_LIMIT = 64 * 1024
_EMPTY_FIELD = re.compile(r"(?:[\t-\r ]|</?(?:br|div) ?/?>)*", re.IGNORECASE | re.ASCII)
_CLOZE_OPEN = re.compile(r"\{\{c(?=[0-9])")
_CLOZE_NUMBER = re.compile(r"([0-9]{1,5})::")
# Anki's data-cloze attribute encodes ASCII punctuation, controls and spaces.
_ATTRIBUTE_ESCAPES = {i: f"&#x{i:02X};" for i in range(128) if not chr(i).isalnum()}
_ATTRIBUTE_ESCAPES.update({ord('"'): "&quot;", ord("<"): "&lt;", ord(">"): "&gt;", ord("&"): "&amp;"})


def _cloze_field(text, selected, answer):
    """Expand flat numbered deletions, keeping all generated markup as inert text."""
    if len(text) > _PREVIEW_LIMIT:
        raise ValueError("Anki cloze field exceeds the preview limit")
    if "\\(" in text or "\\[" in text:
        raise ValueError("unsupported Anki MathJax cloze")
    parts = []
    cursor = 0
    found = False
    for marker in _CLOZE_OPEN.finditer(text):
        number = _CLOZE_NUMBER.match(text, marker.end())
        if not number or marker.start() < cursor:
            raise ValueError("unsupported Anki cloze notation")
        end = text.find("}}", number.end())
        if end < 0:
            raise ValueError("unclosed Anki cloze deletion")
        deletion = text[number.end():end]
        if "{{" in deletion or deletion.startswith("image-occlusion:"):
            raise ValueError("unsupported nested or image Anki cloze")
        value, has_hint, hint = deletion.partition("::")
        ordinal = int(number[1])
        if not 1 <= ordinal <= 65535:
            raise ValueError("unsupported Anki cloze number")
        active = ordinal == selected
        found |= active
        css = "cloze" if active else "cloze-inactive"
        attribute = ""
        if active and not answer:
            attribute = f' data-cloze="{value.translate(_ATTRIBUTE_ESCAPES)}"'
            value = f"[{hint if has_hint else '...'}]"
        parts.extend((text[cursor:marker.start()], f'<span class="{css}"{attribute} data-ordinal="{ordinal}">{value}</span>'))
        cursor = end + 2
    parts.append(text[cursor:])
    return "".join(parts) if found else ""


def _expand_format(source, values, *, cloze_number=None, answer=False):
    """Evaluate supported template tokens once, never parsing an inserted field as a template."""
    if len(source) > _PREVIEW_LIMIT:
        raise ValueError("Anki preview exceeds the 64 Ki-character limit per side")
    result = []
    size = 0
    sections = []
    enabled = True
    conditions = {}
    clozes = {}
    for part in re.split(r"(\{\{[^{}]*\}\})", source):
        if part.startswith("{{") and part.endswith("}}"):
            name = part[2:-2].strip()
            if name.startswith(("#", "^", "/")):
                operator, field = name[0], name[1:].strip()
                if operator == "/":
                    if not sections or sections[-1][0] != field:
                        raise ValueError("mismatched Anki conditional section")
                    _, enabled = sections.pop()
                else:
                    if field not in values:
                        raise ValueError(f"unsupported Anki conditional field: {field[:100]}")
                    sections.append((field, enabled))
                    if enabled:
                        if field not in conditions:
                            conditions[field] = _EMPTY_FIELD.fullmatch(values[field]) is None
                        enabled = conditions[field] == (operator == "#")
                continue
            if cloze_number is not None and name.startswith("cloze:") and name[6:] in values:
                field = name[6:]
                if enabled and field not in clozes:
                    clozes[field] = _cloze_field(values[field], cloze_number, answer)
                part = clozes.get(field, "")
            elif name in values and ":" not in name and not name.startswith("!"):
                part = values[name]
            else:
                raise ValueError(f"unsupported Anki preview expression: {name[:100]}")
        elif "{{" in part or "}}" in part:
            raise ValueError("unsupported Anki preview expression")
        if enabled:
            size += len(part)
            if size > _PREVIEW_LIMIT:
                raise ValueError("Anki preview exceeds the 64 Ki-character limit per side")
            result.append(part)
    if sections:
        raise ValueError("unclosed Anki conditional section")
    if cloze_number is not None and not answer and not any(clozes.values()):
        raise ValueError("selected version has no visible deletion for this Anki card")
    return "".join(result)


class _CardImages(HTMLParser):
    def __init__(self):
        super().__init__()
        self.references = []

    def handle_starttag(self, tag, attrs):
        if tag == "img":
            sources = [value for key, value in attrs if key == "src"]
            if sources:
                self.references.append(tuple(sources))


def _media_name(src):
    if not src or any(char in src for char in "?#"):
        return None
    try:
        name = unquote(src, errors="strict").removeprefix("./")
    except UnicodeDecodeError:
        return None
    if not name or name in {".", ".."} or re.search(r"[/\\:\x00-\x1f\x7f]", name):
        return None
    return name


def _card_media(call, transform, structure, front, back):
    references, omissions = {}, []
    for side, markup in (("question", front), ("answer", back)):
        parser = _CardImages()
        parser.feed(markup)
        parser.close()
        for sources in dict.fromkeys(parser.references):
            name = _media_name(sources[0]) if len(sources) == 1 else None
            if name is None:
                omissions.append({"side": side, "src": sources[0], "reason": "unsupported_image_source"})
            elif side not in references.setdefault(name, []):
                references[name].append(side)
    if not references:
        return [], omissions

    catalog = Counter(entry["name"] for entry in structure["anki"].get("media", []))
    extracted = defaultdict(list)
    for entry in structure.get("extractable_members", []):
        if entry["name"] in references:
            extracted[entry["name"]].append(entry)

    claims = {}
    for name, sides in references.items():
        if catalog[name] == 1 and len(extracted[name]) == 1:
            claims[name] = extracted[name][0]
        else:
            reason = ("media_ambiguous" if catalog[name] > 1 or len(extracted[name]) > 1
                      else "media_not_extracted" if catalog[name] else "media_not_in_archive")
            omissions.append({"name": name, "sides": sides, "reason": reason})
    if not claims:
        return [], omissions

    source = transform["source_id"]
    family = call("GET", f"/api/v1/sources/{quote(source, safe='')}/members")
    if family["container_source_id"] != source:
        raise ValueError("the Anki media members belong to another archive")
    members = defaultdict(list)
    for row in family["members"]:
        if row["member"] in claims:
            members[row["member"]].append(row)
    matched = []
    for name, claim in claims.items():
        rows = members[name]
        if len(rows) == 1 and rows[0]["sha256"] == claim["sha256"]:
            matched.append({"name": name, "sides": references[name], "source_id": rows[0]["source_id"],
                            "sha256": claim["sha256"], "bytes": claim["bytes"]})
        else:
            reason = "media_ambiguous" if len(rows) > 1 else "media_member_unverified"
            omissions.append({"name": name, "sides": references[name], "reason": reason})
    return matched, omissions


def preview_card(call, job_id, document_id, version, ordinal, *, media_name=None, media_output=None):
    if (media_name is None) != (media_output is None):
        raise ValueError("select both a card media name and a new output file")
    transform, loss = core_client.archive_job_result(call, job_id, "anki-package")
    structure = loss["params"]["structure"]
    graph = structure["anki"]
    notes = {n["guid"]: n for n in graph["notes"]}
    note, _, fields = _selected_fields(call, transform, notes, document_id, version)
    model = graph["note_types"].get(str(note["note_type_id"]), {})
    kind = model.get("kind")
    if kind not in (0, 1):
        raise ValueError("unsupported Anki note type")
    cloze_number = None
    template = str(ordinal)
    if kind == 1:
        if not any(card["template_ordinal"] == ordinal for card in note["cards"]):
            raise ValueError("select a cloze card ordinal from the source note")
        template = "0"
        cloze_number = ordinal + 1
    formats = model.get("card_formats", {}).get(template, {})
    if "qfmt" not in formats or "afmt" not in formats:
        raise ValueError("this source projection has no front/back formats for the selected template")
    values = {name: fields[int(i)] for i, name in model["fields"].items() if 0 <= int(i) < len(fields)}
    front = _expand_format(formats["qfmt"], values, cloze_number=cloze_number)
    back = _expand_format(formats["afmt"], {**values, "FrontSide": front}, cloze_number=cloze_number, answer=True)
    media, omissions = _card_media(call, transform, structure, front, back)
    result = {"document_id": document_id, "version": version, "guid": note["guid"],
              "source_revision": transform["raw_sha256"], "template_ordinal": ordinal,
              "template_name": model["templates"][template], "mode": "literal_markup",
              "question": front, "answer": back, "media": media, "media_omissions": omissions}
    if media_output is not None:
        selected = next((item for item in media if item["name"] == media_name), None)
        if selected is None:
            raise ValueError("select a verified media name referenced by this card")
        raw = original_bytes(call, selected["source_id"], selected["sha256"])
        if len(raw) != selected["bytes"]:
            raise ValueError("the Anki media length differs from the archive receipt")
        with media_output.open("xb") as handle:
            handle.write(raw)
        result["media_export"] = {**selected, "file": str(media_output)}
    return result


def export_fields(call, job_id: str, document_ids: list[str], output: Path) -> dict:
    """Update native notes by GUID, including when the first field itself changes."""
    transform, loss = core_client.archive_job_result(call, job_id, "anki-package")
    notes = {n["guid"]: n for n in loss["params"]["structure"]["anki"]["notes"]}
    rows = []
    revisions = {}
    for document_id in document_ids:
        note, version, fields = _selected_fields(call, transform, notes, document_id)
        guid = note["guid"]
        if guid in revisions:
            raise ValueError("select each Anki source note once from this archive job")
        # Anki may rename an incoming native type (for example Basic to Basic+)
        # when another type already has its display name. The source ID survives.
        rows.append([guid, str(note["note_type_id"]), *fields])
        revisions[guid] = {"document_id": document_id, "version": version}
    if not rows:
        raise ValueError("select at least one document")
    stream = io.StringIO(newline="")
    stream.write("#separator:Tab\n#html:true\n#guid column:1\n#notetype column:2\n")
    writer = csv.writer(stream, delimiter="\t", lineterminator="\n", quoting=csv.QUOTE_ALL)
    width = max(map(len, rows))
    for row in rows:
        writer.writerow(row + [""] * (width - len(row)))
    payload = stream.getvalue().encode("utf-8")
    with output.open("xb") as handle:
        handle.write(payload)
    return {"file": str(output), "sha256": hashlib.sha256(payload).hexdigest(), "documents": revisions,
            "source_revision": transform["raw_sha256"],
            "scope": "UTF-8 field update for an existing Anki collection with matching note types, GUIDs and media"}


def main(argv=None, *, session=None):
    parser = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(parser, session)
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("save-notes").add_argument("job_id")
    preview = commands.add_parser("preview-card", help="preview standard or cloze cards as literal markup")
    preview.add_argument("job_id")
    preview.add_argument("--document", required=True)
    preview.add_argument("--version", required=True, type=int)
    preview.add_argument("--template-ordinal", required=True, type=int, help="zero-based card ordinal (c1=0 for cloze)")
    preview.add_argument("--media", help="verified media name from this card's media list")
    preview.add_argument("--media-output", type=Path, help="write the selected member to a new file")
    export = commands.add_parser("export-fields")
    export.add_argument("job_id")
    export.add_argument("--document", required=True, action="append")
    export.add_argument("--output", required=True, type=Path)
    args = parser.parse_args(argv)
    if not args.core:
        parser.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, path, body=None):
        code, value = core_client.call(args.core, method, path, token, body)
        if code not in (200, 201, 202):
            raise ValueError(f"{method} {path} returned {code}: {str(value)[:240]}")
        return value

    try:
        if args.action == "save-notes":
            result = save_notes(call, args.job_id)
        elif args.action == "preview-card":
            result = preview_card(call, args.job_id, args.document, args.version, args.template_ordinal,
                                  media_name=args.media, media_output=args.media_output)
        else:
            result = export_fields(call, args.job_id, args.document, args.output)
    except (ValueError, OSError) as exc:
        print(str(exc), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

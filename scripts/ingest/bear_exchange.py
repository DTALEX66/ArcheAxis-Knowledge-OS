"""Import Bear backup or TextPack notes and return a selected note version."""

from __future__ import annotations

import argparse
from copy import deepcopy
from io import BytesIO
import json
import ntpath
from pathlib import Path, PurePosixPath, PureWindowsPath
import re
import stat
import sys
from urllib.parse import quote, unquote, urlsplit
from zipfile import BadZipFile, ZIP_DEFLATED, ZipFile, ZipInfo

from markdown_it import MarkdownIt

from scripts.ingest.obsidian_vault import CoreError, DOCUMENTS, digest, original_bytes
from shared import core_client


SCHEMA = "archeaxis.bear-backup/v1"
NATIVE = "net.shinyfrog.bear"
MAX_ARCHIVE = 4 * 1024 * 1024
MAX_MEMBER = 2 * 1024 * 1024
MAX_TOTAL = 12 * 1024 * 1024
MAX_ENTRIES = 256
MAX_TEXT = 256 * 1024
MAX_NOTES = 100
MAX_ASSETS_PER_NOTE = 64
STATES = ("active", "archived", "trashed", "encrypted")
MARKDOWN = MarkdownIt("commonmark", {"html": False})
is_reserved = getattr(ntpath, "isreserved", lambda part: PureWindowsPath(part).is_reserved())
LOSSES = (
    "Only active, unencrypted Markdown notes become documents. Archived, trashed and encrypted notes remain in the original backup and status index.",
    "The tag view projects declared backup tags found in ordinary Markdown text. Other tag forms remain in the source.",
    "Local asset links resolve within their own note package. External links and unreferenced assets are not fetched.",
    "TextPack return preserves the original members. A later version may append one plain paragraph without modifying existing Markdown.",
    "A standalone TextPack retains inline tags but carries no backup tag catalogue. Whole-backup restoration and synchronization are outside this route.",
)


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")


def member_path(name):
    parts = name.split("/")
    if len(name) > 380 or len(parts) > 16 or any(
        not part or part in {".", ".."} or part.endswith((".", " ")) or is_reserved(part)
        or re.search(r'[\x00-\x1f<>:"|?*\\]', part)
        for part in parts
    ):
        raise ValueError(f"unsafe Bear archive path: {name!r}")
    return parts


def archive_members(raw):
    if not 0 < len(raw) <= MAX_ARCHIVE:
        raise ValueError("select a Bear backup of at most 4 MiB")
    with ZipFile(BytesIO(raw)) as archive:
        entries = archive.infolist()
        if not 1 <= len(entries) <= MAX_ENTRIES or sum(entry.file_size for entry in entries) > MAX_TOTAL:
            raise ValueError("Bear archive member count or size budget exceeded")
        names, files = set(), {}
        for entry in entries:
            name = entry.filename.removesuffix("/") if entry.is_dir() else entry.filename
            member_path(name)
            key = name.casefold()
            if (key in names or entry.orig_filename != entry.filename
                    or stat.S_ISLNK(entry.external_attr >> 16) or entry.flag_bits & 1):
                raise ValueError("duplicate, linked or ZIP-encrypted Bear archive member")
            names.add(key)
            if not entry.is_dir():
                if entry.file_size > MAX_MEMBER:
                    raise ValueError("Bear archive member exceeds 2 MiB")
                files[name] = archive.read(entry)
        leaves = {path.casefold() for path in files}
        for name in files:
            if any(parent.as_posix().casefold() in leaves for parent in PurePosixPath(name).parents):
                raise ValueError("Bear archive contains both a file and its descendant")
        return files


def json_object(raw):
    def unique_keys(pairs):
        values = {}
        for key, value in pairs:
            if key in values:
                raise ValueError("duplicate key in Bear metadata")
            values[key] = value
        return values

    result = json.loads(raw, object_pairs_hook=unique_keys)
    if not isinstance(result, dict):
        raise ValueError("Bear metadata must be a JSON object")
    encoded(result)
    return result


def flag(native, name, *, default=None):
    value = native.get(name, default)
    if type(value) not in (bool, int) or value not in (0, 1):
        raise ValueError(f"invalid Bear {name} flag")
    return bool(value)


def tag_catalog(files, root):
    raw = files.get(root + "tags.json")
    if raw is None:
        return {}
    tags = json_object(raw)["tags"]
    if not isinstance(tags, list) or len(tags) > 64:
        raise ValueError("Bear tag catalogue must contain at most 64 tags")
    result = {}
    for tag in tags:
        title = tag["title"]
        if (not isinstance(title, str) or not title.strip() or len(title.encode("utf-8")) > 128
                or any(char in title for char in "\r\n#") or title in result):
            raise ValueError("invalid or repeated Bear tag title")
        result[title] = tag
    return result


def local_asset(destination):
    url = urlsplit(destination)
    if url.scheme or url.netloc:
        return None
    path = unquote(url.path, errors="strict")
    if not path.startswith("assets/"):
        return None
    try:
        member_path(path)
    except ValueError:
        return None
    return path


def markdown_facts(text, known_tags):
    tags, targets = [], []
    for token in MARKDOWN.parse(text):
        if token.type != "inline":
            continue
        children = token.children or []
        if all(child.type in ("text", "softbreak", "hardbreak") for child in children):
            for tag in known_tags:
                closing = "#" if any(char.isspace() for char in tag) else r"(?![\w/-])"
                if tag not in tags and re.search(r"(?<![\w#\\])#" + re.escape(tag) + closing, token.content):
                    tags.append(tag)
        for child in children:
            attr = {"image": "src", "link_open": "href"}.get(child.type)
            target = local_asset(child.attrGet(attr)) if attr and child.attrGet(attr) else None
            if target and target not in targets:
                targets.append(target)
    if len(targets) > MAX_ASSETS_PER_NOTE:
        raise ValueError("Bear note exceeds the local attachment reference budget")
    return tags, targets


def backup_profile(raw, *, textpack=False):
    files = archive_members(raw)
    packages = {}
    roots = set()
    for path, data in files.items():
        parts = path.split("/")
        for index, name in enumerate(parts[:-1]):
            if not name.endswith(".textbundle"):
                continue
            root = "/".join(parts[:index])
            roots.add(root + "/" if root else "")
            bundle = "/".join(parts[:index + 1])
            member = "/".join(parts[index + 1:])
            packages.setdefault(bundle, {})[member] = data
            break
    if not 1 <= len(packages) <= MAX_NOTES or len(roots) != 1:
        raise ValueError("select a Bear backup with one TextBundle folder layout")
    if textpack:
        if len(packages) != 1 or roots != {""} or len(next(iter(packages.values()))) != len(files):
            raise ValueError("select one Bear TextPack with a top-level TextBundle")
    catalog = tag_catalog(files, roots.pop())
    notes = {}
    for path, members in packages.items():
        header = json_object(members["info.json"])
        native = header.get(NATIVE)
        if (header.get("version") != 2 or header.get("creatorIdentifier") != NATIVE
                or header.get("type") != "net.daringfireball.markdown" or not isinstance(native, dict)):
            raise ValueError("select Bear-created Markdown TextBundle v2 notes")
        identifier = native.get("uniqueIdentifier")
        if not isinstance(identifier, str) or not identifier.strip() or len(identifier.encode("utf-8")) > 128:
            raise ValueError("Bear note has no bounded native identity")
        flags = {name: flag(native, name, default=0 if name == "encrypted" else None)
                 for name in ("archived", "trashed", "pinned", "encrypted")}
        if not flags["encrypted"] and "encryptedData" in native:
            raise ValueError("Bear note encryption fields disagree")
        state = next((name for name in ("encrypted", "trashed", "archived") if flags[name]), "active")
        if textpack and state != "active":
            raise ValueError("select an active Bear TextPack")
        safe_native = {name: native[name] for name in
                       ("creationDate", "modificationDate", "archivedDate", "trashedDate", "pinnedDate")
                       if name in native}
        safe_native.update(flags)
        body = members["text.md"]
        tags, links = [], []
        title = PurePosixPath(path).stem
        text = None
        if state == "active":
            if not 0 < len(body) <= MAX_TEXT:
                raise ValueError("active Bear Markdown is empty or exceeds 256 KiB")
            text = body.decode("utf-8-sig")
            first = text.split("\n", 1)[0].rstrip("\r")
            if first.startswith("# ") and first[2:].strip():
                title = first[2:].strip()
            tags, links = markdown_facts(text, catalog)
        if len(title.encode("utf-8")) > 1024:
            raise ValueError("Bear title exceeds the document limit")
        notes[path] = {"id": identifier, "state": state, "native": safe_native, "title": title,
                       "text": text, "members": members, "tags": tags, "links": links}
    return notes, catalog


def store(call, name, raw):
    reply = call("POST", "/api/v1/imports", core_client.import_request(name, raw))
    if reply["sha256"] != digest(raw):
        raise ValueError("Core stored bytes that differ from the Bear source")
    return {"source_id": reply["source_id"], "sha256": reply["sha256"]}


def save(call, archive, key, source, title, attrs, content):
    request = "bear-backup-v1-" + digest(encoded([archive["sha256"], key]))
    reply = call("POST", DOCUMENTS, {"create_request_id": request, "title": title,
                 "source_id": source["source_id"], "source_revision": source["sha256"],
                 "editor_json": {"type": "doc", "attrs": attrs, "content": content}})
    return {name: reply[name] for name in ("document_id", "version", "content_sha256")}


def import_backup(call, path):
    kind = path.suffix.lower()
    if kind not in {".bear2bk", ".textpack"}:
        raise ValueError("select a native .bear2bk backup or .textpack note")
    with path.open("rb") as stream:
        raw = stream.read(MAX_ARCHIVE + 1)
    notes, catalog = backup_profile(raw, textpack=kind == ".textpack")
    archive = store(call, path.name, raw)
    records, receipt = [], {}
    for member, note in notes.items():
        state = note["state"]
        meta = {"schema": SCHEMA, "backup": archive, "member": member, "native_id": note["id"],
                "state": state, "native": note["native"], "tags": note["tags"]}
        reference = {"kind": "source", **archive}
        result = {}
        if state == "active":
            assets = {path: store(call, PurePosixPath(path).name, note["members"][path])
                      for path in note["links"] if note["members"].get(path)}
            meta["attachment_paths"] = assets
            meta["missing_attachment_paths"] = [path for path in note["links"] if path not in assets]
            source = store(call, "text.md", note["members"]["text.md"])
            relations = [{"id": "bear-asset-" + digest(name.encode("utf-8"))[:24], "kind": "related", "label": name,
                          "target": {"kind": "source", **target}} for name, target in assets.items()]
            attrs = {"bear_note": meta, "archeaxis_relations": {"schema": "archeaxis.relations/v1",
                                                                "relations": relations}}
            content = [{"type": "paragraph", "attrs": {"block_id": "bear-markdown"},
                        "content": [{"type": "text", "text": note["text"]}]}]
            result = save(call, archive, ["note", member], source, note["title"], attrs, content)
            reference = {"kind": "document", "document_id": result["document_id"], "version": result["version"]}
        records.append({"record_id": "bear-" + digest(member.encode("utf-8"))[:24], "reference": reference,
                        "values": {"title": note["title"], "state": state, "native-id": note["id"],
                                   "tags": "\n" + "\n".join(note["tags"]) + "\n", "pinned": note["native"]["pinned"]},
                        "source_payload": {"member": member, "native": note["native"]}})
        receipt[member] = {**meta, **result}
    properties = [
        {"property_id": "title", "name": "Note", "kind": "text"},
        {"property_id": "state", "name": "Source state", "kind": "select", "options": list(STATES)},
        {"property_id": "native-id", "name": "Bear identifier", "kind": "text"},
        {"property_id": "tags", "name": "Declared tags", "kind": "text"},
        {"property_id": "pinned", "name": "Pinned in Bear", "kind": "boolean"},
    ]
    views = [{"view_id": "all", "name": "All backup entries", "kind": "table"}]
    views.extend({"view_id": state, "name": state.title(), "kind": "table",
                  "filter": {"op": "equal", "property_id": "state", "value": state}} for state in STATES)
    views.extend({"view_id": "tag-" + digest(tag.encode("utf-8"))[:24], "name": "#" + tag, "kind": "table",
                  "filter": {"op": "contains", "property_id": "tags", "value": "\n" + tag + "\n"}}
                 for tag in list(catalog)[:11])
    index = save(call, archive, ["index"], archive, "Bear backup index", {
        "bear_backup": {"schema": SCHEMA, "source": archive, "tag_catalogue": catalog},
        "archeaxis_collection": {"schema": "archeaxis.collection/v1", "properties": properties,
                                 "records": records, "views": views},
    }, [])
    return {"schema": SCHEMA, "backup": archive, "index": index, "notes": receipt, "views": views, "losses": LOSSES}


def selected_markdown(initial, selected, note):
    if any(initial[name] != selected[name] for name in ("title", "source_id", "source_revision")):
        raise ValueError("select a version of the same Bear note")
    original = note["members"]["text.md"]
    editor = deepcopy(selected["editor_json"])
    try:
        [block] = editor["content"]
        [item] = block["content"]
        text = item["text"]
        item["text"] = note["text"]
    except (KeyError, ValueError, TypeError) as error:
        raise ValueError("Bear writeback requires the original note block") from error
    if encoded(editor) != encoded(initial["editor_json"]) or not isinstance(text, str):
        raise ValueError("Bear writeback keeps the original metadata and note block")
    if text == note["text"]:
        return original
    before = note["text"]
    separator = "\n" if before.endswith("\n") else "\n\n"
    prefix = before + separator
    if not text.startswith(prefix):
        raise ValueError("Bear writeback can only append one plain paragraph")
    paragraph = text.removeprefix(prefix)
    if (not paragraph or paragraph.strip() != paragraph or any(char in paragraph for char in "\r\n#[]")
            or any(ord(char) < 32 for char in paragraph)):
        raise ValueError("Bear writeback can only append one plain paragraph")
    tokens = MARKDOWN.parse(paragraph)
    if ([token.type for token in tokens] != ["paragraph_open", "inline", "paragraph_close"]
            or any(token.type != "text" for token in tokens[1].children or [])
            or MARKDOWN.render(text) != MARKDOWN.render(before) + MARKDOWN.render(paragraph)):
        raise ValueError("Bear writeback can only append one plain paragraph")
    result = original + (separator + paragraph).encode("utf-8")
    if len(result) > MAX_TEXT:
        raise ValueError("edited Bear Markdown exceeds 256 KiB")
    return result


def export_note(call, document_id, output, version=1):
    if output.suffix.lower() != ".textpack":
        raise ValueError("choose a new .textpack file")
    if version < 1:
        raise ValueError("select a positive Bear note version")
    route = DOCUMENTS + "/" + quote(document_id, safe="") + "/versions/"
    initial = call("GET", route + "1")
    marker = initial["editor_json"].get("attrs", {}).get("bear_note", {})
    if marker.get("schema") != SCHEMA or marker.get("state") != "active":
        raise ValueError("select an active note imported from Bear")
    archive = marker["backup"]
    notes, _ = backup_profile(original_bytes(call, archive["source_id"], archive["sha256"]))
    member = marker["member"]
    note = notes[member]
    members = note["members"]
    if (note["id"] != marker["native_id"] or note["state"] != "active"
            or initial["source_revision"] != digest(members["text.md"])
            or original_bytes(call, initial["source_id"], initial["source_revision"]) != members["text.md"]):
        raise ValueError("the Core document does not match the original Bear TextBundle")
    body = members["text.md"] if version == 1 else selected_markdown(initial, call("GET", route + str(version)), note)
    root = PurePosixPath(member).name
    bundle = BytesIO()
    with ZipFile(bundle, "w", compression=ZIP_DEFLATED) as target:
        for name, data in members.items():
            target.writestr(ZipInfo(root + "/" + name), body if name == "text.md" else data, compress_type=ZIP_DEFLATED)
    raw = bundle.getvalue()
    with output.open("xb") as stream:
        try:
            stream.write(raw)
        except BaseException:
            stream.close()
            output.unlink(missing_ok=True)
            raise
    return {"schema": SCHEMA, "document_id": document_id, "version": version, "member": member,
            "sha256": digest(raw), "textpack_members": len(members), "losses": LOSSES}


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    incoming = actions.add_parser("import")
    incoming.add_argument("backup", type=Path)
    outgoing = actions.add_parser("export")
    outgoing.add_argument("--document", required=True, help="imported active Bear note ID")
    outgoing.add_argument("--version", type=int, default=1, help="fixed note version (default: original)")
    outgoing.add_argument("--output", required=True, type=Path, help="new .textpack file")
    args = cli.parse_args(argv)
    if not args.core:
        cli.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, route, body=None):
        status, value = core_client.call(args.core, method, route, token, body)
        if status not in (200, 201, 202):
            raise CoreError(method, route, status, value)
        return value

    try:
        result = (import_backup(call, args.backup) if args.action == "import"
                  else export_note(call, args.document, args.output, args.version))
    except (OSError, ValueError, TypeError, AttributeError, KeyError, RuntimeError, BadZipFile) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

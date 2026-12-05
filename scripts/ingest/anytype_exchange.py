"""Exchange a small unpacked Anytype AnyBlock v2 bundle with an AAOS workspace."""

from __future__ import annotations

import argparse
from copy import deepcopy
from datetime import date, datetime
import json
import ntpath
from pathlib import Path, PurePosixPath, PureWindowsPath
import re
import stat
import sys
from urllib.parse import quote

from scripts.ingest.obsidian_vault import CoreError, DOCUMENTS, digest, original_bytes
from shared import core_client


SCHEMA = "archeaxis.anyblock-v2-bundle/v1"
FORMAT = "2.0"
MAX_FILES = 128
MAX_MEMBER = 2 * 1024 * 1024
MAX_BUNDLE = 8 * 1024 * 1024
MAX_NOTES = 100
MAX_BLOCKS = 256
MAX_LINK_BLOCKS = 128
is_reserved = getattr(ntpath, "isreserved", lambda part: PureWindowsPath(part).is_reserved())
TOKEN = re.compile(r"[A-Za-z0-9_.-]{1,128}\Z")
NATIVE_TIME = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})\Z")
LINK_BLOCK_TYPES = {"link", "image", "file"}
LOSSES = (
    "AnyBlock inline formatting is retained as literal text. Explicit link/image/file blocks and typed object properties supply relationships.",
    "Block order and source indentation, check state and other native attributes are kept. Native interactions, widget layouts and live queries are not rendered.",
    "Single-choice arrays and calendar dates have bounded query projections. Other source values and missing IDs remain in the original bundle and note metadata.",
    "Export reconstructs the original bundle, or returns one selected note revision with one plain paragraph changed. Only the selected UTF-8 JSON string is replaced.",
)


def encode(data):
    return json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")


def identity(value):
    return isinstance(value, str) and TOKEN.fullmatch(value) is not None and value not in {".", ".."}


def reject_duplicate_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate AnyBlock JSON key: {key!r}")
        result[key] = value
    return result


def native_json(members, path):
    value = json.loads(members[path], object_pairs_hook=reject_duplicate_keys)
    if not isinstance(value, dict) or value.get("formatVersion") != FORMAT:
        raise ValueError(f"{path} is not an AnyBlock v2 object")
    encode(value)  # Refuse non-JSON numeric constants and invalid Unicode before writing to Core.
    return value


def relative_path(value):
    if not isinstance(value, str) or len(value) > 240:
        raise ValueError("invalid AnyBlock relative path")
    parts = value.split("/")
    if len(parts) > 16 or any(
        not part or part in {".", ".."} or part.endswith((" ", "."))
        or any(character in '\\:*?"<>|' or ord(character) < 32 for character in part)
        or is_reserved(part)
        for part in parts
    ):
        raise ValueError(f"unsafe AnyBlock relative path: {value!r}")
    return value


def path_key(value):
    return tuple(part.casefold() for part in relative_path(value).split("/"))


def check_paths(paths):
    keys = set()
    prefixes = {}
    for name in paths:
        key = path_key(name)
        if key in keys:
            raise ValueError(f"duplicate AnyBlock member path: {name}")
        keys.add(key)
        parts = name.split("/")
        for length in range(1, len(key) + 1):
            prefix = key[:length]
            spelling = parts[length - 1]
            if prefixes.setdefault(prefix, spelling) != spelling:
                raise ValueError(f"conflicting AnyBlock member path case: {name}")
    if any(key[:size] in keys for key in keys for size in range(1, len(key))):
        raise ValueError("AnyBlock member is both a file and a directory")


def entry_info(path):
    info = path.lstat()
    if stat.S_ISLNK(info.st_mode) or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        raise ValueError(f"AnyBlock bundle contains a link or junction: {path.name}")
    return info


def read_bundle(root):
    if not stat.S_ISDIR(entry_info(root).st_mode):
        raise ValueError("select an unpacked AnyBlock v2 bundle directory")
    members = {}
    total = 0
    directories = [root]
    visited = 0
    while directories:
        folder = directories.pop()
        for path in folder.iterdir():
            visited += 1
            if visited > 2 * MAX_FILES:
                raise ValueError("AnyBlock directory entry budget exceeded")
            name = relative_path(path.relative_to(root).as_posix())
            info = entry_info(path)
            if stat.S_ISDIR(info.st_mode):
                directories.append(path)
                continue
            if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= MAX_MEMBER:
                raise ValueError(f"unsupported empty, oversized or non-file bundle member: {name}")
            if len(members) >= MAX_FILES or total + info.st_size > MAX_BUNDLE:
                raise ValueError("AnyBlock bundle file count or byte budget exceeded")
            with path.open("rb") as stream:
                raw = stream.read(MAX_MEMBER + 1)
            if len(raw) != info.st_size:
                raise ValueError(f"AnyBlock member size changed while reading: {name}")
            total += len(raw)
            members[name] = raw
    return dict(sorted(members.items()))


def object_models(members):
    check_paths(members)
    index = native_json(members, "index.json")
    manifest = index.get("manifest", {})
    dictionary_path = relative_path(manifest.get("properties", "properties.json"))
    blobs = manifest.get("files", {})
    if not isinstance(blobs, dict):
        raise ValueError("invalid AnyBlock file manifest")
    reserved = {"index.json", dictionary_path}
    for identifier, path in blobs.items():
        if not identity(identifier) or relative_path(path) in reserved or path not in members:
            raise ValueError(f"invalid or absent AnyBlock manifest file: {identifier}")
    if dictionary_path == "index.json":
        raise ValueError("AnyBlock index cannot also be the property dictionary")
    dictionary = native_json(members, dictionary_path)["properties"]
    if not isinstance(dictionary, list):
        raise ValueError("invalid AnyBlock property dictionary")
    docs = {}
    excluded = reserved | set(blobs.values())
    for path in members:
        if path in excluded or not path.lower().endswith(".json"):
            continue
        doc = native_json(members, path)
        identifier = doc.get("id")
        if not identity(identifier) or identifier in docs:
            raise ValueError(f"invalid or repeated AnyBlock object ID in {path}")
        docs[identifier] = (path, doc)
    if any(identifier not in docs or docs[identifier][1].get("kind") != "file_object" for identifier in blobs):
        raise ValueError("AnyBlock attachment must name a file_object present in the bundle")
    return index, dictionary, docs, blobs


def definitions(dictionary):
    by_key = {}
    by_spelling = {}
    for entry in dictionary:
        key = entry["internal_key"]
        spelling = entry["property"]
        if not identity(key) or not isinstance(spelling, str) or not spelling or key in by_key:
            raise ValueError("invalid or duplicate AnyBlock dictionary identity")
        by_key[key] = entry
        by_spelling[spelling] = entry if spelling not in by_spelling else None
    return by_key, by_spelling


def select_options(entry):
    options = entry.get("options", [])
    if not isinstance(options, list) or not 1 <= len(options) <= 64:
        return {}
    names = {}
    keys = set()
    for option in options:
        name, key = option.get("name"), option.get("internal_key")
        if not isinstance(name, str) or not 0 < len(name.encode("utf-8")) <= 512 or not identity(key):
            return {}
        if name in names or key in keys:
            return {}
        names[name] = key
        keys.add(key)
    return names


def calendar_day(raw):
    if not isinstance(raw, str):
        return None
    try:
        if NATIVE_TIME.fullmatch(raw):
            datetime.fromisoformat(raw.replace("Z", "+00:00"))
            return raw[:10]
        if len(raw) == 10 and date.fromisoformat(raw).isoformat() == raw:
            return raw
    except ValueError:
        return None
    return None


def project_properties(native, by_key, by_spelling):
    values = native.get("properties", {})
    aliases = native.get("property_internal_keys", {})
    choices = native.get("option_ids", {})
    if not all(isinstance(item, dict) for item in (values, aliases, choices)):
        raise ValueError("invalid AnyBlock property values or legends")
    properties, projected, omitted = {}, {}, {}
    for spelling, raw in values.items():
        key = aliases.get(spelling, spelling)
        entry = by_key.get(key) or by_spelling.get(key)
        if not entry or entry["format"] == "unknown":
            omitted[spelling] = "undefined_property"
            continue
        prop_id = entry["internal_key"]
        fmt = entry["format"]
        options = select_options(entry) if fmt == "select" else {}
        if fmt == "select":
            ids = choices.get(spelling, {})
            selected = raw[0] if isinstance(raw, list) and len(raw) == 1 else None
            if not isinstance(selected, str) or selected not in options or not isinstance(ids, dict):
                omitted[spelling] = "unsupported_select_value"
                continue
            if selected in ids and ids[selected] != options[selected]:
                omitted[spelling] = "option_identity_mismatch"
                continue
            value = selected
        elif fmt == "date" and (value := calendar_day(raw)) is not None:
            pass
        elif fmt == "text" and isinstance(raw, str) and len(raw.encode("utf-8")) <= 16_384:
            value = raw
        elif fmt == "objects" and (
            identity(raw) or isinstance(raw, list) and len(raw) <= 100 and all(identity(ref) for ref in raw)
        ):
            value = [raw] if isinstance(raw, str) else raw
        else:
            omitted[spelling] = "unsupported_value_projection"
            continue
        title = entry.get("name")
        if not isinstance(title, str) or not title.strip() or len(title.encode("utf-8")) > 512:
            omitted[spelling] = "unsupported_property_name"
            continue
        if prop_id in properties:
            raise ValueError(f"multiple AnyBlock values resolve to property identity {prop_id}")
        definition = {"property_id": prop_id, "name": title,
                      "kind": "relation" if fmt == "objects" else fmt, "source_payload": entry}
        if options:
            definition["options"] = list(options)
        properties[prop_id], projected[prop_id] = definition, value
    return properties, projected, omitted


def editor_blocks(blocks):
    if not isinstance(blocks, list) or len(blocks) > MAX_BLOCKS:
        raise ValueError("invalid or oversized AnyBlock block array")
    result, links, seen = [], [], set()
    previous_indent = -1
    for block in blocks:
        identifier, kind = block.get("id"), block.get("type")
        indent = block.get("indent", 0)
        text = block.get("text")
        if not identity(identifier) or identifier in seen or not isinstance(kind, str) or not kind:
            raise ValueError("invalid or duplicate AnyBlock block ID or type")
        if type(indent) is not int or not 0 <= indent <= previous_indent + 1:
            raise ValueError("invalid AnyBlock block indentation")
        if text is not None and not isinstance(text, str):
            raise ValueError("invalid AnyBlock block text")
        previous_indent = indent
        seen.add(identifier)
        attrs = {"block_id": identifier, "anyblock": {key: val for key, val in block.items() if key != "text"}}
        editor_kind = "paragraph"
        if kind in {"heading_1", "heading_2", "heading_3"}:
            editor_kind = "heading"
            attrs["level"] = int(kind[-1])
        elif kind == "code":
            editor_kind = "codeBlock"
            if isinstance(block.get("language"), str):
                attrs["language"] = block["language"]
        if kind in LINK_BLOCK_TYPES:
            target = block.get("object_id")
            if not identity(target):
                raise ValueError("invalid AnyBlock block target")
            links.append((identifier, kind, target))
            if text is None:
                label = block.get("name")
                text = label if isinstance(label, str) and label else f"[{kind}: {target}]"
        result.append({"type": editor_kind, "attrs": attrs,
                       "content": [{"type": "text", "text": text}] if text else []})
    return result, links


def manifest_digest(rows):
    return digest(encode([[row["path"], row["sha256"]] for row in rows]))


def save_sources(call, members):
    rows = []
    for path, raw in members.items():
        source = call("POST", "/api/v1/imports", core_client.import_request(PurePosixPath(path).name, raw))
        if source["sha256"] != digest(raw):
            raise ValueError(f"Core stored bytes that differ from {path}")
        rows.append({"path": path, "source_id": source["source_id"], "sha256": source["sha256"]})
    return rows


def source_ref(source):
    return {"kind": "source", "source_id": source["source_id"], "sha256": source["sha256"]}


def document_ref(document, block=None):
    result = {"kind": "document", "document_id": document["document_id"], "version": document["version"]}
    if block is not None:
        result["block_id"] = block
    return result


def save_document(call, bundle, identity_key, title, source, attrs, blocks):
    editor = {"type": "doc", "attrs": attrs, "content": blocks}
    if len(encode(editor)) > 768 * 1024:
        raise ValueError("AnyBlock projection exceeds the supported document size")
    request = "anyblock-v2-" + digest(encode([bundle, identity_key]))
    result = call("POST", DOCUMENTS, {"create_request_id": request, "title": title, "editor_json": editor,
                  "source_id": source["source_id"], "source_revision": source["sha256"]})
    return {key: result[key] for key in ("document_id", "version", "content_sha256")}


def note_plans(docs, dictionary):
    by_key, by_spelling = definitions(dictionary)
    properties = {}
    notes = {}
    for identifier, (path, native) in docs.items():
        if native.get("kind") not in (None, "object"):
            continue
        defs, values, omitted = project_properties(native, by_key, by_spelling)
        blocks, links = editor_blocks(native.get("blocks", []))
        name = native.get("properties", {}).get("Name")
        title = name if isinstance(name, str) and name.strip() and len(name.encode("utf-8")) <= 1024 else identifier
        notes[identifier] = {"path": path, "native": native, "title": title, "blocks": blocks,
                             "links": links, "values": values, "omitted": omitted}
        properties.update(defs)
    if len(notes) > MAX_NOTES or len(properties) > 64 or sum(len(note["links"]) for note in notes.values()) > MAX_LINK_BLOCKS:
        raise ValueError("AnyBlock bundle exceeds the supported note, property or link-block budget")
    return notes, properties


def property_views(definitions):
    views = [{"view_id": "all", "name": "All objects", "kind": "table"}]
    for entry in definitions.values():
        key = entry["property_id"]
        for option in entry.get("options", []):
            name = f'{entry["name"]}: {option}'
            if len(name.encode("utf-8")) > 512:
                continue
            views.append({"view_id": "select-" + digest(encode([key, option]))[:24], "name": name,
                          "kind": "table", "filter": {"op": "equal", "property_id": key, "value": option}})
            if len(views) == 16:
                return views
    return views


def collection(properties, records, views):
    return {"schema": "archeaxis.collection/v1", "properties": properties, "records": records, "views": views}


def import_bundle(call, root):
    members = read_bundle(root)
    index, dictionary, docs, blobs = object_models(members)
    notes, definitions = note_plans(docs, dictionary)
    rows = save_sources(call, members)
    by_path = {row["path"]: row for row in rows}
    index_source = by_path["index.json"]
    bundle = manifest_digest(rows)
    documents = {}
    for identifier, note in notes.items():
        native = note["native"]
        marker = {"schema": SCHEMA, "bundle_sha256": bundle, "object_id": identifier, "path": note["path"],
                  "native": {key: native[key] for key in ("type", "type_internal_key", "properties",
                             "property_internal_keys", "option_ids") if key in native},
                  "unprojected_properties": note["omitted"]}
        documents[identifier] = save_document(call, bundle, ["note", identifier], note["title"],
                                              by_path[note["path"]], {"anyblock_note": marker}, note["blocks"])

    def resolve(identifier):
        if identifier in documents:
            return document_ref(documents[identifier]), "document"
        if identifier in blobs:
            return source_ref(by_path[blobs[identifier]]), "local_blob"
        if identifier in docs:
            return None, "metadata_only"
        return None, "reserved" if identifier.startswith("_") else "missing"

    records, block_records = [], []
    unresolved = {}
    for identifier, note in notes.items():
        values = {}
        missing = {}
        for prop_id, val in note["values"].items():
            if definitions[prop_id]["kind"] != "relation":
                values[prop_id] = val
                continue
            values[prop_id] = []
            for target in val:
                reference, state = resolve(target)
                if reference is None:
                    missing.setdefault(prop_id, []).append({"id": target, "state": state})
                elif reference not in values[prop_id]:
                    values[prop_id].append(reference)
        if missing:
            unresolved[identifier] = missing
        records.append({"record_id": identifier, "reference": document_ref(documents[identifier]),
                        "values": values, "source_payload": {"unbound_properties": missing}})
        for block, kind, target in note["links"]:
            reference, state = resolve(target)
            if kind in {"image", "file"} and state == "document":
                reference, state = None, "not_a_file_object"
            block_records.append({"record_id": "edge-" + digest(encode([identifier, block]))[:24],
                                  "reference": document_ref(documents[identifier], block),
                                  "values": {"target": [reference] if reference else []},
                                  "source_payload": {"object_id": identifier, "block_id": block, "block_type": kind,
                                                     "target_id": target, "resolution": state}})
    views = property_views(definitions)
    marker = {"schema": SCHEMA, "bundle_sha256": bundle, "formatVersion": FORMAT,
              "members": rows, "attachments": blobs, "index_unresolved": index.get("unresolved", {})}
    title = index.get("name")
    if not isinstance(title, str) or not title.strip() or len(title.encode("utf-8")) > 900:
        title = "AnyBlock v2"
    links = None
    if block_records:
        attrs = {"archeaxis_collection": collection(
            [{"property_id": "target", "name": "Native block target", "kind": "relation"}], block_records,
            [{"view_id": "all", "name": "Native block links", "kind": "table"}]
        )}
        links = save_document(call, bundle, ["block-links"], title + " / links", index_source, attrs, [])
    marker["block_links"] = links
    attrs = {"anyblock_bundle": marker,
             "archeaxis_collection": collection(list(definitions.values()), records, views)}
    saved = save_document(call, bundle, ["bundle"], title, index_source, attrs, [])
    return {**marker, **saved, "notes": documents, "views": views,
            "unbound_properties": unresolved, "unbound_blocks": [
                row["source_payload"] for row in block_records if not row["values"]["target"]
            ], "losses": LOSSES}


def write_bundle(destination, members):
    created_dirs = []
    created_files = []
    destination.mkdir()
    created_dirs.append(destination)
    try:
        for name, raw in members.items():
            current = destination
            for part in name.split("/")[:-1]:
                current /= part
                if current not in created_dirs:
                    current.mkdir()
                    created_dirs.append(current)
            target = destination.joinpath(*name.split("/"))
            with target.open("xb") as stream:
                created_files.append(target)
                stream.write(raw)
    except BaseException:
        for path in reversed(created_files):
            path.unlink()
        for path in reversed(created_dirs):
            path.rmdir()
        raise


def literal_paragraph(block):
    from markdown_it import MarkdownIt

    if block["type"] != "paragraph":
        raise ValueError("select a plain AnyBlock paragraph")
    content = block.get("content", [])
    if not content:
        return ""
    if (len(content) != 1 or set(content[0]) != {"type", "text"}
            or content[0]["type"] != "text" or not isinstance(content[0]["text"], str)):
        raise ValueError("only an unformatted text run can be returned")
    value = content[0]["text"]
    if "\n" in value or "\r" in value:
        raise ValueError("only a single line of plain text can be returned")
    tokens = MarkdownIt("commonmark").parseInline(value)[0].children or []
    if any(token.type != "text" for token in tokens) or "".join(t.content for t in tokens) != value:
        raise ValueError("AnyBlock inline markup or escapes cannot be rewritten by this profile")
    return value


def replace_native_text(raw, native, block, replacement):
    from scripts.ingest.siyuan_exchange import string_fields

    source = raw.decode("utf-8")  # Preserve an existing BOM and every surrounding byte.
    decoder = json.JSONDecoder()
    cursor = 0
    for expected, identity_key in string_fields(native):
        start = source.index('"', cursor)
        actual, cursor = decoder.raw_decode(source, start)
        if actual != expected:
            raise ValueError("AnyBlock JSON does not match the saved source order")
        if identity_key == (id(block), "text"):
            token = json.dumps(replacement, ensure_ascii=False)
            return (source[:start] + token + source[cursor:]).encode("utf-8")
    raise ValueError("the selected native text string was not found")


def updated_note(call, bundle, members, objects, note_id, version):
    attrs = bundle["editor_json"]["attrs"]
    records = attrs["archeaxis_collection"]["records"]
    selected = [record["reference"] for record in records if record["record_id"] == note_id]
    if len(selected) != 1 or note_id not in objects or type(version) is not int or version < 2:
        raise ValueError("select an imported note and an edited version of that note")
    reference = selected[0]
    doc = reference["document_id"]
    path, native = objects[note_id]
    route = DOCUMENTS + "/" + quote(doc, safe="") + "/versions/"
    original = call("GET", route + str(reference["version"]))
    if document_ref(original) != reference or original["version"] != 1:
        raise ValueError("the bundle does not identify the original imported note version")
    edited = call("GET", route + str(version))
    old, new = original["editor_json"], edited["editor_json"]
    marker = old["attrs"]["anyblock_note"]
    manifest = attrs["anyblock_bundle"]
    member = next(row for row in manifest["members"] if row["path"] == path)
    if (marker["object_id"] != note_id or marker["path"] != path or marker["bundle_sha256"] != manifest["bundle_sha256"]
            or original["source_id"] != member["source_id"] or original["source_revision"] != member["sha256"]
            or any(edited[k] != original[k] for k in ("title", "source_id", "source_revision", "document_id"))
            or any(new.get(k) != old.get(k) for k in set(old) | set(new) if k != "content")
            or edited["version"] != version):
        raise ValueError("the selected version changed its imported identity or metadata")
    blocks = native["blocks"]
    original_blocks, _ = editor_blocks(blocks)
    if old["content"] != original_blocks or len(new["content"]) != len(original_blocks):
        raise ValueError("the selected version changed the imported block structure")
    changed = [i for i, (before, after) in enumerate(zip(original_blocks, new["content"])) if before != after]
    if len(changed) != 1:
        raise ValueError("select a version with one changed plain paragraph")
    i = changed[0]
    before, after = original_blocks[i], new["content"][i]
    if (blocks[i]["type"] != "paragraph" or before["attrs"] != after.get("attrs")
            or (set(before) - {"content"}) != (set(after) - {"content"})
            or literal_paragraph(before) != blocks[i].get("text", "")):
        raise ValueError("preserve native block identities, attributes and paragraph type")
    replacement = literal_paragraph(after)
    if replacement == blocks[i].get("text", ""):
        raise ValueError("the selected paragraph has no text change")
    updated = replace_native_text(members[path], native, blocks[i], replacement)
    if len(updated) > MAX_MEMBER or sum(map(len, members.values())) - len(members[path]) + len(updated) > MAX_BUNDLE:
        raise ValueError("edited AnyBlock member exceeds the import limits")
    members[path] = updated
    return {"note": note_id, "note_document": doc, "note_version": version, "member": path,
            "block_id": blocks[i]["id"], "member_sha256": digest(updated)}


def json_member_bounds(source, path):
    """Locate a value in an already validated JSON object."""
    decoder = json.JSONDecoder()
    whitespace = re.compile(r"[ \t\r\n]*")

    def token(offset):
        return whitespace.match(source, offset).end()

    cursor = token(0)
    for wanted in path:
        if source[cursor] != "{":
            raise ValueError("selected AnyBlock JSON field is not in an object")
        cursor = token(cursor + 1)
        while source[cursor] != "}":
            name, after = decoder.raw_decode(source, cursor)
            start = token(token(after) + 1)
            _, end = decoder.raw_decode(source, start)
            if name == wanted:
                cursor = start
                break
            cursor = token(end)
            if source[cursor] == ",":
                cursor = token(cursor + 1)
        else:
            raise ValueError("selected AnyBlock JSON field is absent")
    return start, end


def patch_option_tokens(raw, spelling, old, new, ids):
    source = raw.decode("utf-8")
    offset = int(source.startswith("\ufeff"))
    body = source[offset:]
    fields = [
        (("properties", spelling), [old], [new]),
        (("option_ids", spelling), [old, ids[old]], [new, ids[new]]),
    ]
    edits = []
    for path, before, after in fields:
        start, end = json_member_bounds(body, path)
        tokens = list(re.finditer(r'"(?:[^"\\]|\\.)*"', body[start:end]))
        if [json.loads(token[0]) for token in tokens] != before:
            raise ValueError("the saved AnyBlock option tokens do not match the pinned source")
        for token, value in zip(tokens, after, strict=True):
            edits.append((offset + start + token.start(), offset + start + token.end(),
                          json.dumps(value, ensure_ascii=False)))
    for start, end, replacement in sorted(edits, reverse=True):
        source = source[:start] + replacement + source[end:]
    return source.encode("utf-8")


def selected_option(call, bundle, members, dictionary, objects, note, property_id, version):
    if not identity(note) or not identity(property_id) or type(version) is not int or version < 2:
        raise ValueError("choose an existing note, property and edited collection version")
    route = DOCUMENTS + "/" + quote(bundle["document_id"], safe="") + "/versions/"
    edited = call("GET", route + str(version))
    if edited["version"] != version or any(edited[key] != bundle[key] for key in
                                           ("document_id", "title", "source_id", "source_revision")):
        raise ValueError("the selected collection changed its imported identity")
    expected = bundle["editor_json"]
    restored = deepcopy(edited["editor_json"])
    old_collection = expected["attrs"]["archeaxis_collection"]
    new_records = restored["attrs"]["archeaxis_collection"]["records"]
    [old_record] = [record for record in old_collection["records"] if record["record_id"] == note]
    [new_record] = [record for record in new_records if record["record_id"] == note]
    old = old_record["values"][property_id]
    new = new_record["values"][property_id]
    new_record["values"][property_id] = old
    if restored != expected:
        raise ValueError("edit exactly one selected AnyBlock collection cell")

    path, native = objects[note]
    reference = old_record["reference"]
    marker = expected["attrs"]["anyblock_bundle"]
    original = call("GET", DOCUMENTS + "/" + quote(reference["document_id"], safe="") + "/versions/1")
    note_marker = original["editor_json"]["attrs"]["anyblock_note"]
    member = next(row for row in marker["members"] if row["path"] == path)
    if (document_ref(original) != reference or original["version"] != 1
            or note_marker["object_id"] != note or note_marker["path"] != path
            or note_marker["bundle_sha256"] != marker["bundle_sha256"]
            or original["source_id"] != member["source_id"] or original["source_revision"] != member["sha256"]):
        raise ValueError("the selected row does not identify its pinned native object")
    by_key, by_spelling = definitions(dictionary)
    entry = by_key[property_id]
    if entry["format"] != "select" or entry.get("readonly") is True:
        raise ValueError("choose an editable native AnyBlock single-choice property")
    keys = native.get("property_internal_keys", {})
    values = native["properties"]
    matching = [spelling for spelling in values
                if (by_key.get(keys.get(spelling, spelling)) or by_spelling.get(keys.get(spelling, spelling))) == entry]
    if len(matching) != 1:
        raise ValueError("the native property must resolve to exactly one object field")
    spelling = matching[0]
    ids = select_options(entry)
    if (not isinstance(old, str) or not isinstance(new, str) or old == new
            or old not in ids or new not in ids or values[spelling] != [old]
            or native.get("option_ids", {}).get(spelling) != {old: ids[old]}):
        raise ValueError("the native value must change to a different defined choice with a pinned option ID")
    patched = patch_option_tokens(members[path], spelling, old, new, ids)
    if len(patched) > MAX_MEMBER or sum(map(len, members.values())) - len(members[path]) + len(patched) > MAX_BUNDLE:
        raise ValueError("edited AnyBlock member exceeds the import limits")
    members[path] = patched
    expected_native = deepcopy(native)
    expected_native["properties"][spelling] = [new]
    expected_native["option_ids"][spelling] = {new: ids[new]}
    if native_json(members, path) != expected_native:
        raise ValueError("the edited AnyBlock option did not round-trip against its source object")
    return {"note": note, "member": path, "property_id": property_id, "collection_version": version,
            "previous_option_id": ids[old], "selected_option_id": ids[new], "member_sha256": digest(patched)}


def export_bundle(call, document, destination, note=None, version=None, *, property_id=None, collection_version=None):
    if property_id is not None or collection_version is not None:
        if note is None or property_id is None or collection_version is None or version is not None:
            raise ValueError("select --note, --property and --collection-version together")
    elif (note is None) != (version is None):
        raise ValueError("select both --note and --version for edited export")
    saved = call("GET", DOCUMENTS + "/" + quote(document, safe="") + "/versions/1")
    marker = saved["editor_json"].get("attrs", {}).get("anyblock_bundle", {})
    if marker.get("schema") != SCHEMA or marker.get("formatVersion") != FORMAT:
        raise ValueError("select an AnyBlock v2 bundle collection")
    rows = marker["members"]
    if not 1 <= len(rows) <= MAX_FILES:
        raise ValueError("invalid saved AnyBlock member count")
    check_paths(row["path"] for row in rows)
    index = next((row for row in rows if row["path"] == "index.json"), {})
    if (manifest_digest(rows) != marker["bundle_sha256"]
            or index.get("source_id") != saved["source_id"] or index.get("sha256") != saved["source_revision"]):
        raise ValueError("saved AnyBlock manifest does not match its pinned index")
    members = {}
    total = 0
    for row in rows:
        raw = original_bytes(call, row["source_id"], row["sha256"])
        total += len(raw)
        if not 0 < len(raw) <= MAX_MEMBER or total > MAX_BUNDLE:
            raise ValueError("saved AnyBlock member exceeds the supported byte budget")
        members[row["path"]] = raw
    _, dictionary, objects, _ = object_models(members)
    if property_id is not None:
        edit = selected_option(call, saved, members, dictionary, objects, note, property_id, collection_version)
    else:
        edit = updated_note(call, saved, members, objects, note, version) if note is not None else {}
    write_bundle(destination, members)
    if edit:
        output_manifest = [{"path": name, "sha256": digest(members[name])} for name in sorted(members)]
        losses = LOSSES if property_id is None else LOSSES[:3] + (
            "Only the selected native single-choice value and its corresponding option name and ID are changed.",
        )
        return {"schema": SCHEMA, "document_id": document, "version": 1,
                "source_bundle_sha256": marker["bundle_sha256"], "returned_bundle_sha256": manifest_digest(output_manifest),
                "direction": "selected_collection_choice" if property_id is not None else "selected_note_revision",
                "losses": losses, **edit}
    return {**marker, "document_id": document, "version": 1,
            "direction": "original_bundle_reconstruction", "losses": LOSSES}


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    incoming = actions.add_parser("import", help="import an unpacked AnyBlock v2 directory")
    incoming.add_argument("directory", type=Path)
    outgoing = actions.add_parser("export", help="return the original bundle or one saved paragraph revision")
    outgoing.add_argument("--document", required=True, help="AnyBlock bundle collection ID")
    outgoing.add_argument("--note", help="native object ID of the selected imported note")
    outgoing.add_argument("--version", type=int, help="saved AAOS version of the selected note")
    outgoing.add_argument("--property", help="native internal key of an editable single-choice property")
    outgoing.add_argument("--collection-version", type=int, help="AAOS collection version for property return")
    outgoing.add_argument("--output", required=True, type=Path, help="new output directory")
    args = cli.parse_args(argv)
    if not args.core:
        cli.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, route, body=None):
        status, value = core_client.call(args.core, method, route, token, body)
        if status not in (200, 201, 202):
            raise CoreError(method, route, status, value)
        return value

    try:
        result = (import_bundle(call, args.directory) if args.action == "import" else
                  export_bundle(call, args.document, args.output, args.note, args.version,
                                property_id=args.property, collection_version=args.collection_version))
    except (OSError, ValueError, KeyError, TypeError, AttributeError, RecursionError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

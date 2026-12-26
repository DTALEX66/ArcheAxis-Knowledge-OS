"""Import a Vault through Core or write a new Vault from a saved folder batch."""

from __future__ import annotations

import argparse
import base64
import hashlib
import html
import json
import re
import stat
import sys
import tempfile
from collections import Counter
from itertools import groupby
from pathlib import Path, PurePosixPath
from urllib.parse import quote

from markdown_it import MarkdownIt

from scripts.ingest.directory_batch import _is_reparse, iter_files, sha256_of
from shared import core_client

BATCHES = "/api/v1/ingest-batches"
DOCUMENTS = "/api/v1/documents"
PAGE = 200
RELATION_NOTE_BYTES = 256 * 1024
RELATION_MEMBER_BYTES = 2 * 1024 * 1024
RELATION_BATCH_BYTES = 8 * 1024 * 1024
BLOCK_SUFFIX = re.compile(r"[ \t]+\^([A-Za-z0-9-]{1,1024})[ \t]*\n?\Z")
PLAIN_HEADING = re.compile(r"(#{1,6}) ([^\n]+)")
PROPERTY_TYPES_PATH = Path(".obsidian/types.json")
PROPERTY_TYPES_MAX_BYTES = 64 * 1024
PROPERTY_TYPES = frozenset({"checkbox", "date", "datetime", "text"})
PROPERTY_TYPES_ATTR = "obsidian_property_types"
PROPERTY_TYPES_SCHEMA = "archeaxis.obsidian-property-types/v1"
PROPERTY_TYPES_BATCH = "vault-types-"


class CoreError(ValueError):
    def __init__(self, method, path, status, value):
        super().__init__(f"{method} {path} returned {status}: {str(value)[:220]}")
        self.status = status


class UnsupportedMarkdownError(ValueError):
    """This editor content has no lossless representation in the Vault exporter."""


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def chunks(items):
    for start in range(0, len(items), PAGE):
        yield items[start:start + PAGE]


def classify(call, names):
    members = {}
    for page in chunks(names):
        result = call("POST", "/api/v1/vault/members", {"members": page})
        members.update((row["member"], row) for row in result["members"])
    return members


def batch_members(call, batch_id):
    route = BATCHES + "/" + quote(batch_id, safe="")
    request = route + f"?limit={PAGE}"
    members = []
    while True:
        page = call("GET", request)
        if not page["complete"]:
            raise ValueError("the Core folder manifest is incomplete")
        members.extend(page["members"])
        if page["next_ordinal"] is None:
            return route, page["workspace_id"], members
        request = route + f"?limit={PAGE}&after_ordinal={page['next_ordinal']}"


def literal_paragraph(text, **attrs):
    return {"type": "paragraph", "attrs": attrs,
            "content": [{"type": "text", "text": text}] if text else []}


def named_paragraphs(text, *, headings=False):
    """Project source-backed blocks while preserving literal Markdown around them."""
    if ("^" not in text and (not headings or "#" not in text)) or len(text.encode("utf-8")) > RELATION_NOTE_BYTES:
        return [], {}
    normalized = text.replace("\r\n", "\n")
    if "\r" in normalized or ("\r\n" in text and "\n" in text.replace("\r\n", "")):
        return [], {}
    offsets = [0, *(match.end() for match in re.finditer("\n", normalized)), len(normalized)]
    frontmatter_end = (re.match(r"\A---[ \t]*\n.*?^---[ \t]*(?:\n|\Z)", normalized, re.M | re.S)
                       if normalized.startswith("---") else None)
    found = []
    tokens = MarkdownIt("commonmark").parse(normalized)
    for index, token in enumerate(tokens):
        if token.level != 0 or (token.type != "paragraph_open" and not (headings and token.type == "heading_open")):
            continue
        start, end = (offsets[line] for line in token.map)
        if frontmatter_end and start < frontmatter_end.end():
            continue
        if end < len(normalized):
            end -= 1
        if (start and normalized[start - 2:start] != "\n\n") or (
                end < len(normalized) and normalized[end:end + 2] != "\n\n"):
            continue
        raw = normalized[start:end]
        if token.type == "heading_open":
            match = PLAIN_HEADING.fullmatch(raw)
            inline = tokens[index + 1]
            if match and inline.type == "inline" and inline.content == match[2] and all(
                    child.type == "text" for child in inline.children or ()) and "".join(
                        child.content for child in inline.children or ()) == match[2]:
                found.append((start, end, match[2], str(len(match[1])), match[2], "heading"))
        else:
            match = BLOCK_SUFFIX.search(raw)
            if match and raw[:match.start()].strip():
                found.append((start, end, raw[:match.start()], match[0], match[1], "paragraph"))
    counts = Counter((kind, fragment.lower() if kind == "heading" else fragment)
                     for _, _, _, _, fragment, kind in found)
    blocks, fragments, cursor = [], {}, 0
    for start, end, body, detail, fragment, kind in found:
        if counts[(kind, fragment.lower() if kind == "heading" else fragment)] != 1:
            continue
        if start > cursor:
            blocks.append(literal_paragraph(normalized[cursor:start - 2]))
        if kind == "heading":
            block_id = "vault-heading-" + digest(fragment.encode("utf-8"))[:32]
            block = literal_paragraph(body, block_id=block_id, level=int(detail), obsidian_heading_fragment=fragment)
            blocks.append({**block, "type": "heading"})
        else:
            block_id = "vault-block-" + digest(fragment.encode("ascii"))[:32]
            blocks.append(literal_paragraph(body, block_id=block_id, obsidian_block_suffix=detail))
            fragments[fragment] = block_id
        cursor = end + 2
    if not blocks:
        return [], {}
    if cursor <= len(normalized):
        blocks.append(literal_paragraph(normalized[cursor:]))
    return blocks, fragments


def _note_request_id(batch_id, path, source_sha):
    return "vault-" + digest(json.dumps([batch_id, path, source_sha], ensure_ascii=False).encode())


def _read_property_types(root):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("duplicate Obsidian property type declaration")
            result[key] = value
        return result

    registry = root / PROPERTY_TYPES_PATH
    try:
        folder_info = registry.parent.lstat()
        if _is_reparse(folder_info) or not stat.S_ISDIR(folder_info.st_mode):
            raise ValueError("Obsidian property type registry requires an ordinary .obsidian directory")
        info = registry.lstat()
    except FileNotFoundError:
        return {}
    if _is_reparse(info) or not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= PROPERTY_TYPES_MAX_BYTES:
        raise ValueError("Obsidian property type registry is not an ordinary bounded file")
    with registry.open("rb") as stream:
        raw = stream.read(PROPERTY_TYPES_MAX_BYTES + 1)
    if len(raw) != info.st_size:
        raise ValueError("Obsidian property type registry changed while reading")
    try:
        record = json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique)
    except (UnicodeDecodeError, json.JSONDecodeError, RecursionError) as exc:
        raise ValueError("Obsidian property type registry is not valid JSON") from exc
    if not isinstance(record, dict) or not isinstance(record.get("types"), dict):
        raise ValueError("Obsidian property type registry requires a types object")
    return {name: kind for name, kind in record["types"].items()
            if isinstance(kind, str) and kind in PROPERTY_TYPES and _property_name(name)}


def _property_name(name):
    return isinstance(name, str) and 0 < len(name.encode("utf-8", errors="surrogatepass")) <= 512 and not any(
        ord(char) < 32 or 0xD800 <= ord(char) <= 0xDFFF for char in name)


def _note_property_types(text, declared):
    if not declared:
        return {}
    import yaml

    block = re.match(r"\A---\n(.*?)^(?:---|\.\.\.)(?:\n|\Z)",
                     text.removeprefix("\ufeff").replace("\r\n", "\n")[:PROPERTY_TYPES_MAX_BYTES], re.M | re.S)
    if block is None:
        return {}
    try:
        root = yaml.compose(block.group(1), Loader=yaml.BaseLoader)
    except (yaml.YAMLError, RecursionError):
        return {}
    if not isinstance(root, yaml.MappingNode) or len(root.value) > 64:
        return {}
    keys = [key.value for key, _ in root.value if isinstance(key, yaml.ScalarNode)]
    if len(keys) != len(root.value) or len(set(keys)) != len(keys):
        return {}
    relevant = {name.casefold() for name in keys}
    folded = _merge_property_types({}, {name: kind for name, kind in declared.items() if name.casefold() in relevant})
    return {name: folded[name.casefold()][1] for name in keys if _property_name(name) and name.casefold() in folded}


def _merge_property_types(target, declared):
    for name, kind in declared.items():
        key = name.casefold()
        other = target.get(key)
        if other is not None and other[1] != kind:
            raise ValueError(f"conflicting Obsidian property types for {name!r}")
        if other is None:
            target[key] = (name, kind)
    return target


def _save_note(call, source, name, text, batch_id, *, project_blocks=False, property_types=None):
    attrs = {"obsidian_batch": batch_id, "obsidian_path": name}
    if property_types:
        attrs[PROPERTY_TYPES_ATTR] = {"schema": PROPERTY_TYPES_SCHEMA, "types": property_types}
    legacy = {"type": "doc", "attrs": attrs, "content": [literal_paragraph(text, block_id="vault-markdown")]}
    blocks, fragments = named_paragraphs(text, headings=True) if project_blocks else ([], {})
    editor = {**legacy, "content": blocks} if blocks else legacy
    if blocks and _markdown(editor) != text.replace("\r\n", "\n"):
        raise ValueError("the native block projection changed the original Markdown")
    if len(json.dumps(editor, ensure_ascii=False, separators=(",", ":")).encode()) > 1024 * 1024:
        if not blocks or len(json.dumps(legacy, ensure_ascii=False, separators=(",", ":")).encode()) > 1024 * 1024:
            return None  # Core still holds the complete source when it exceeds the editor's limit.
        editor, fragments = legacy, {}
    body = {"create_request_id": _note_request_id(batch_id, name, source["sha256"]), "title": PurePosixPath(name).stem[:120],
            "source_id": source["source_id"], "source_revision": source["sha256"], "editor_json": editor}
    try:
        doc = call("POST", DOCUMENTS, body)
    except CoreError as exc:
        if not blocks or exc.status != 409 or editor == legacy:
            raise
        # Replay the exact older v1 shape, retaining its original block identities.
        prior_blocks, prior_fragments = named_paragraphs(text)
        if prior_blocks and prior_blocks != blocks:
            try:
                doc = call("POST", DOCUMENTS, {**body, "editor_json": {**legacy, "content": prior_blocks}})
                fragments = prior_fragments
            except CoreError as prior:
                if prior.status != 409:
                    raise
                doc = call("POST", DOCUMENTS, {**body, "editor_json": legacy})
                fragments = {}
        else:
            doc = call("POST", DOCUMENTS, {**body, "editor_json": legacy})
            fragments = {}
    # Original link targets pin the original document revision, including on replay after editing.
    return {**{key: doc[key] for key in ("document_id", "version", "content_sha256")},
            "fragment_blocks": fragments}


def _bind_links(call, route, scope, bindings, notes, sizes, named_blocks):
    results = {}
    omissions = {}
    targets = {entry["ordinal"]: entry for entry in bindings}
    for ordinal, name in notes.items():
        if sizes[ordinal] > RELATION_NOTE_BYTES:
            omissions[name] = "note saved; Core indexes original links in Markdown up to 256 KiB"
            continue
        source = targets[ordinal]
        route_for_note = route + f"/members/{ordinal}/relations"
        document = call("GET", DOCUMENTS + "/" + quote(source["document"]["document_id"], safe=""))
        body = {**scope, "source_id": source["source_id"], "source_revision": source["source_revision"],
                "document_id": document["document_id"], "expected_version": document["version"],
                "content_sha256": document["content_sha256"], "targets": []}
        # Core resolves names and relative paths. Only pass bindings for the files actually linked.
        try:
            result = call("POST", route_for_note, body)
        except ValueError as exc:
            if "original link count exceeds relation budget" not in str(exc):
                raise
            omissions[name] = "Core can bind up to 256 links per note; all Markdown remains in the source"
            continue
        links = result["links"]
        fragments = {}
        selected = set()
        for link in links:
            target = link["target_ordinal"]
            if link["reason"] == "target_binding_required" and target in targets:
                selected.add(target)
            elif link["reason"] == "fragment_resolution_not_supported" and link.get("fragment_is_block"):
                name_key = link["fragment"]
                block_id = named_blocks.get(target, {}).get(name_key)
                if block_id:
                    fragments.setdefault(target, []).append({"link_ordinal": link["ordinal"], "target_ordinal": target,
                                                            "fragment": name_key, "fragment_is_block": True,
                                                            "block_id": block_id})
                    selected.add(target)
        candidates = []
        total = sizes[ordinal]
        groups = []
        for target in sorted(selected):
            if sizes[target] > RELATION_MEMBER_BYTES:
                for link in links:
                    if link["target_ordinal"] == target and link["reason"] == "target_binding_required":
                        link["reason"] = "source_preserved_above_relation_byte_limit"
                continue
            if target in fragments:
                groups.append([target])
                continue
            if len(candidates) == PAGE or total + sizes[target] > RELATION_BATCH_BYTES:
                groups.append(candidates)
                candidates, total = [], sizes[ordinal]
            candidates.append(target)
            total += sizes[target]
        if candidates:
            groups.append(candidates)
        for group in groups:
            body["targets"] = [targets[i] for i in group]
            body["fragment_bindings"] = [binding for i in group for binding in fragments.get(i, ())]
            try:
                result = call("POST", route_for_note, body)
            except CoreError as exc:
                if not body["fragment_bindings"] or "fragment definition is missing, ambiguous or unsupported" not in str(exc):
                    raise
                # Core authoritatively checks the original bytes. Retry only the
                # ordinary links when the original has unsupported containers.
                body["fragment_bindings"] = []
                result = call("POST", route_for_note, body)
            body["expected_version"] = result["document"]["version"]
            body["content_sha256"] = result["document"]["content_sha256"]
            for i, link in enumerate(result["links"]):
                if link["target_ordinal"] in group:
                    links[i] = link
        results[name] = links
    return results, omissions


def import_vault(call, root: Path):
    root = root.resolve(strict=True)
    files, skipped = iter_files(root)
    by_name = {path.relative_to(root).as_posix(): path for path in files}
    classified = classify(call, list(by_name))
    inventory = []
    excluded = list(skipped)
    for name, path in sorted(by_name.items()):
        member = classified[name]
        if member["disposition"] not in {"import_as_knowledge", "import_as_source"}:
            excluded.append(f"{name} ({member['disposition']})")
            continue
        size = path.stat().st_size
        if size > 64 * 1024 * 1024:
            excluded.append(f"{name} (above the Core folder import limit)")
            continue
        inventory.append((name, size, sha256_of(path)))
    if not inventory:
        raise ValueError("the folder contains no supported Vault content")
    declared = _read_property_types(root)
    note_types, known_types = {}, {}
    if declared:
        for name, _, _ in inventory:
            if classified[name]["role"] != "note":
                continue
            with by_name[name].open("rb") as stream:
                prefix = stream.read(PROPERTY_TYPES_MAX_BYTES + 1)
            types = _note_property_types(prefix.decode("utf-8-sig", errors="replace"), declared)
            if types:
                _merge_property_types(known_types, types)
                note_types[name] = types
    info = call("GET", BATCHES + "?limit=1")
    scope = {k: info[k] for k in ("workspace_id", "restore_epoch")}
    basis = [root.name, inventory]
    prefix = "vault-"
    if note_types:
        basis.append(note_types)
        prefix = PROPERTY_TYPES_BATCH
    batch_id = prefix + digest(json.dumps(basis, ensure_ascii=False).encode())
    route = BATCHES + "/" + batch_id
    rows = [{"ordinal": i, "relative_path": name, "byte_length": size, "disposition": "pending"}
            for i, (name, size, _) in enumerate(inventory)]
    for page in chunks(rows):
        call("POST", BATCHES, {**scope, "batch_id": batch_id, "folder_label": root.name,
                               "expected_members": len(rows), "members": page})
    bindings, notes, documents, source_only, named_blocks = [], {}, {}, [], {}
    for i, (name, _, sha) in enumerate(inventory):
        raw = by_name[name].read_bytes()
        source = call("POST", route + "/imports", {**scope, "ordinal": i, "expected_sha256": sha,
                      "content_base64": base64.b64encode(raw).decode("ascii")})
        if source["sha256"] != sha:
            raise ValueError(f"stored source differs from {name}")
        bound = {"ordinal": i, "source_id": source["source_id"], "source_revision": sha}
        if classified[name]["role"] == "note":
            try:
                text = raw.decode("utf-8-sig")
            except UnicodeDecodeError:
                source_only.append({"path": name, "reason": "non-UTF-8 note kept in original bytes"})
            else:
                doc = _save_note(call, source, name, text, batch_id, project_blocks=True, property_types=note_types.get(name))
                if doc is None:
                    source_only.append({"path": name, "reason": "note exceeds the Core document limit"})
                else:
                    named_blocks[i] = doc.pop("fragment_blocks")
                    bound["document"] = doc
                    documents[name] = doc["document_id"]
                    notes[i] = name
        bindings.append(bound)
    links, omissions = _bind_links(call, route, scope, bindings, notes, [size for _, size, _ in inventory], named_blocks)
    receipt = {"schema": "archeaxis.vault-exchange/v1", **scope, "batch_id": batch_id, "documents": documents,
               "members": len(rows), "excluded": excluded, "source_only": source_only, "original_links": links,
               "link_omissions": omissions}
    if note_types:
        receipt["native_property_types"] = {name: note_types[name] for name in documents if name in note_types}
    return receipt


def _inline_markdown(nodes):
    spans = []
    for marks, group in groupby(nodes, key=lambda node: node.get("marks") or []):
        parts = []
        for node in group:
            if node["type"] == "text":
                parts.append(node["text"])
            elif node["type"] == "hardBreak":
                parts.append("  \n")
            else:
                raise UnsupportedMarkdownError(f"Vault writeback has no Markdown mapping for {node['type']!r}")
        value = "".join(parts)
        if marks:
            if len(marks) != 1 or marks[0].get("type") != "bold" or marks[0].get("attrs"):
                raise UnsupportedMarkdownError("Vault writeback has no lossless mapping for these text marks")
            if value and value[0].isalnum() and value[-1].isalnum() and "*" not in value and "\n" not in value:
                value = "**" + value + "**"
            else:
                # Inline HTML also preserves emphasis on punctuation, where Markdown delimiters can be literal.
                value = "<strong>" + html.escape(value, quote=False) + "</strong>"
        spans.append(value)
    return "".join(spans)


def _markdown(editor):
    paragraphs = []
    for block in editor["content"]:
        kind = block.get("type")
        if kind not in {"paragraph", "heading"}:
            raise UnsupportedMarkdownError(f"Vault writeback has no lossless Markdown mapping for {kind!r}")
        prefix = ""
        if kind == "heading":
            level = block.get("attrs", {}).get("level")
            if type(level) is not int or not 1 <= level <= 6:
                raise UnsupportedMarkdownError("a Vault Markdown heading needs a level from 1 to 6")
            prefix = "#" * level + " "
        suffix = block.get("attrs", {}).get("obsidian_block_suffix", "")
        if not isinstance(suffix, str) or (suffix and (kind != "paragraph" or not BLOCK_SUFFIX.fullmatch(suffix))):
            raise UnsupportedMarkdownError("invalid native Obsidian block suffix")
        paragraphs.append(prefix + _inline_markdown(block.get("content", [])) + suffix)
    return "\n\n".join(paragraphs)


def original_bytes(call, source_id, sha256):
    original = call("GET", "/api/v1/sources/" + quote(source_id, safe="") + "/original")
    raw = base64.b64decode(original["content_base64"], validate=True)
    if original["sha256"] != sha256 or digest(raw) != sha256:
        raise ValueError("the retrieved file differs from its source revision")
    return raw


def markdown_bytes(text, raw):
    baseline = raw.decode("utf-8-sig")
    if text.removeprefix("\ufeff") == baseline:
        return raw
    text = text.removeprefix("\ufeff")
    if "\r\n" in baseline and "\n" not in baseline.replace("\r\n", ""):
        text = text.replace("\r\n", "\n").replace("\n", "\r\n")
    return text.encode("utf-8-sig" if raw.startswith(b"\xef\xbb\xbf") else "utf-8")


def current_markdown(call, doc, original):
    attrs = doc["editor_json"].get("attrs", {})
    source = attrs.get("obsidian_sync_source")
    if source:
        original = original_bytes(call, source["source_id"], source["sha256"])
    return markdown_bytes(_markdown(doc["editor_json"]), original)


def _saved_property_types(document):
    attr = document["editor_json"].get("attrs", {}).get(PROPERTY_TYPES_ATTR)
    if attr is None:
        return {}
    if not isinstance(attr, dict) or set(attr) != {"schema", "types"} or attr["schema"] != PROPERTY_TYPES_SCHEMA:
        raise ValueError("invalid saved Obsidian property types")
    types = attr["types"]
    if not isinstance(types, dict) or len(types) > 64 or not all(
        _property_name(name) and isinstance(kind, str) and kind in PROPERTY_TYPES for name, kind in types.items()
    ):
        raise ValueError("invalid saved Obsidian property types")
    return types


def _include_exported_property_types(target, document, data):
    types = _saved_property_types(document)
    if types:
        _merge_property_types(target, _note_property_types(data.decode("utf-8-sig"), types))


def _write_exported_property_types(folder, property_types):
    if not property_types:
        return None
    types = dict(sorted(property_types.values()))
    content = (json.dumps({"types": types}, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    if len(content) > PROPERTY_TYPES_MAX_BYTES:
        raise ValueError("exported Obsidian property types exceed the supported size")
    registry = folder / PROPERTY_TYPES_PATH
    registry.parent.mkdir()
    registry.write_bytes(content)
    return {"path": PROPERTY_TYPES_PATH.as_posix(), "sha256": digest(content), "types": types}


def _edited_note(call, id_, member, raw, property_types=None):
    route = DOCUMENTS + "/" + quote(id_, safe="")
    original = call("GET", route + "/versions/1")
    latest = call("GET", route)
    for doc in (original, latest):
        if doc["source_id"] != member["source_id"] or doc["source_revision"] != member["source_revision"]:
            raise ValueError(f"the selected note is bound to another source: {member['relative_path']}")
    # Older folder imports also stored a single literal Markdown paragraph, without Vault attributes.
    initial = _markdown(original["editor_json"])
    baseline = raw.decode("utf-8-sig")
    if initial.removeprefix("\ufeff").replace("\r\n", "\n") != baseline.replace("\r\n", "\n"):
        raise ValueError(f"the selected document was not created from the complete Markdown note: {member['relative_path']}")
    unchanged = _markdown(latest["editor_json"]) == initial and not latest["editor_json"].get("attrs", {}).get("obsidian_sync_source")
    data = raw if unchanged else current_markdown(call, latest, raw)
    if property_types is not None:
        _include_exported_property_types(property_types, latest, data)
    return data, {"document_id": id_, "version": latest["version"], "content_sha256": latest["content_sha256"]}


def export_vault(call, batch_id, output: Path, documents, workspace_id=None):
    _, workspace, members = batch_members(call, batch_id)
    if workspace_id is not None and workspace != workspace_id:
        raise ValueError("the Vault import receipt belongs to a different Core workspace")
    names = [member["relative_path"] for member in members]
    classified = classify(call, names)
    for name in documents:
        if name not in classified or classified[name]["role"] != "note":
            raise ValueError(f"the selected Markdown path is absent from this batch: {name}")
    if output.exists():
        raise ValueError("choose a new directory for the exported Vault")
    saved, excluded = [], []
    property_types = {}
    # Publish the folder only after all selected versions and source bytes have been read and written.
    with tempfile.TemporaryDirectory(prefix=".aaos-vault-", dir=output.parent) as temp:
        folder = Path(temp) / "vault"
        folder.mkdir()
        for member in members:
            name = member["relative_path"]
            role = classified[name]
            if member["disposition"] != "pending" or role["disposition"] not in {"import_as_source", "import_as_knowledge"}:
                if name in documents:
                    raise ValueError(f"the selected note cannot be exported: {name}")
                excluded.append(name)
                continue
            relative = PurePosixPath(name)
            if relative.is_absolute() or ".." in relative.parts or "\\" in name or ":" in name:
                raise ValueError(f"invalid Vault member path: {name}")
            if not member["source_id"]:
                raise ValueError(f"folder import is unfinished for {name}")
            raw = original_bytes(call, member["source_id"], member["source_revision"])
            if len(raw) != member["byte_length"]:
                raise ValueError(f"source custody check failed for {name}")
            data, revision = (_edited_note(call, documents[name], member, raw, property_types) if name in documents else (raw, None))
            if batch_id.startswith(PROPERTY_TYPES_BATCH) and role["role"] == "note" and name not in documents:
                request_id = _note_request_id(batch_id, name, member["source_revision"])
                id_ = "doc_req_" + digest(request_id.encode("ascii"))
                try:
                    original = call("GET", DOCUMENTS + "/" + id_ + "/versions/1")
                except CoreError as exc:
                    if exc.status != 404:
                        raise
                else:
                    if original["source_id"] != member["source_id"] or original["source_revision"] != member["source_revision"]:
                        raise ValueError("saved Obsidian property types belong to another source")
                    _include_exported_property_types(property_types, original, data)
            target = folder.joinpath(*relative.parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as stream:
                stream.write(data)
            saved.append({"path": name, "role": role["role"], "source_sha256": member["source_revision"],
                          "export_sha256": digest(data), "document": revision})
        settings = _write_exported_property_types(folder, property_types)
        folder.rename(output)
    result = {"schema": "archeaxis.vault-export/v1", "batch_id": batch_id, "workspace_id": workspace,
              "path": str(output), "files": saved, "excluded": excluded}
    if settings is not None:
        result["native_property_types"] = settings
    return result


def _bases_yaml(raw):
    import yaml

    if not 0 < len(raw) <= 16384:
        raise ValueError("Bases descriptor exceeds the supported size")
    try:
        text = raw.decode("utf-8-sig")
        tokens = list(yaml.scan(text, Loader=yaml.BaseLoader))
        if len(tokens) > 500 or any(isinstance(token, (yaml.tokens.TagToken, yaml.tokens.AnchorToken,
                                                        yaml.tokens.AliasToken)) for token in tokens):
            raise ValueError("Bases descriptor must use bounded literal YAML without aliases or tags")
        root = yaml.compose(text, Loader=yaml.BaseLoader)
    except yaml.YAMLError as exc:
        raise ValueError("Bases descriptor is not valid YAML") from exc

    def literal(node):
        if isinstance(node, yaml.ScalarNode):
            return node.value
        if isinstance(node, yaml.SequenceNode):
            return [literal(child) for child in node.value]
        if isinstance(node, yaml.MappingNode):
            result = {}
            for key, value in node.value:
                if not isinstance(key, yaml.ScalarNode) or key.value in result:
                    raise ValueError("Bases descriptor has a complex or duplicate key")
                result[key.value] = literal(value)
            return result
        raise ValueError("Bases descriptor requires literal YAML")

    return literal(root)


def _genre_view(raw, view_name):
    base = _bases_yaml(raw)
    if not isinstance(base, dict) or set(base) != {"filters", "properties", "views"} or not isinstance(base["views"], list):
        raise ValueError("This Bases descriptor shape cannot be projected")
    matches = [view for view in base["views"] if isinstance(view, dict) and view.get("name") == view_name]
    if len(matches) != 1 or matches[0] != {
        "type": "table", "name": "Genre", "filters": {"and": ["list(genre).contains(this)"]},
        "order": ["file.name", "artist", "rating", "year", "genre"],
    }:
        raise ValueError("The selected Bases view is not the supported contextual Genre table")
    if base["filters"] != {"and": ['note.categories.contains(link("Albums"))', '!file.name.contains("Template")']}:
        raise ValueError("The Bases table uses an unsupported global filter")
    expected = {"file.name": "Album", "note.artist": "Artist", "note.rating": "Rating",
                "note.year": "Year", "note.genre": "Genre"}
    labels = base["properties"]
    if not isinstance(labels, dict) or any(labels.get(key) != {"displayName": value} for key, value in expected.items()):
        raise ValueError("The Bases table uses unsupported property labels")


def _standalone_bases_marker(text, marker):
    return ([token.content.strip() for token in MarkdownIt("commonmark").parse(text)
             if token.type == "inline" and token.level == 1 and token.content.strip() == marker] == [marker]
            and sum(line.strip() == marker for line in text.split("\n")) == 1)


def _bind_bases_context(call, original, marker, target):
    attr = "archeaxis_obsidian_bases_embed"
    binding = {"schema": "archeaxis.obsidian-bases-embed/v1", "block_id": "vault-markdown",
               "marker": marker, "view_id": "genre", "target": target}
    route = DOCUMENTS + "/" + quote(original["document_id"], safe="")
    current = call("GET", route)
    editor = current["editor_json"]
    attrs = editor.get("attrs", {})
    identity = ("document_id", "source_id", "source_revision")
    vault_identity = ("obsidian_batch", "obsidian_path")
    if (any(current[key] != original[key] for key in identity)
        or any(attrs.get(key) != original["editor_json"]["attrs"][key] for key in vault_identity)):
        raise ValueError("The current note does not have the selected Vault source identity")
    matching = [block for block in current["blocks"] if block["block_id"] == binding["block_id"]]
    if len(matching) != 1 or not _standalone_bases_marker(matching[0]["text_projection"], marker):
        raise ValueError("The current note does not have the original standalone Bases marker")
    if attr in attrs:
        if attrs[attr] != binding:
            raise ValueError("The current note already has a different fixed Bases binding")
        return current
    edited = {**editor, "attrs": {**attrs, attr: binding}}
    saved = call("PUT", route + "/draft", {"expected_version": current["version"], "editor_json": edited})
    if (saved["version"] != current["version"] + 1 or saved["editor_json"] != edited
        or any(saved[key] != current[key] for key in identity)):
        raise ValueError("The contextual Bases binding did not read back as the expected note revision")
    return saved


def project_bases_view(call, imported, base_path, context_path, view_name, *, bind_context=False):
    """Materialize the named Genre table over the ordinary notes pinned at Vault import."""
    if imported.get("schema") != "archeaxis.vault-exchange/v1":
        raise ValueError("Select an ordinary Vault import receipt")
    batch = imported["batch_id"]
    _, workspace, batch_rows = batch_members(call, batch)
    if workspace != imported["workspace_id"]:
        raise ValueError("The Vault import receipt belongs to a different Core workspace")
    members = {row["relative_path"]: row for row in batch_rows}
    if len(members) != len(batch_rows) or base_path not in members or context_path not in members:
        raise ValueError("The exact Bases and context paths must belong to the same saved Vault batch")
    roles = classify(call, list(members))
    if roles[base_path]["role"] != "base" or roles[context_path]["role"] != "note":
        raise ValueError("The selected paths must identify a Bases file and an ordinary Markdown note")
    base = members[base_path]
    if not 0 < base["byte_length"] <= 16384:
        raise ValueError("Bases descriptor exceeds the supported size")
    raw = original_bytes(call, base["source_id"], base["source_revision"])
    _genre_view(raw, view_name)

    note_paths = [path for path in sorted(members) if roles[path]["role"] == "note"]
    selection = imported["documents"]
    if len(note_paths) > 128 or set(note_paths) != set(selection) or len(set(selection.values())) != len(note_paths):
        raise ValueError("The saved Vault note inventory is incomplete, reused or exceeds this projection's limit")

    def find_name(name, paths):
        matches = [path for path in paths if PurePosixPath(path).stem.casefold() == name.casefold()]
        if len(matches) != 1:
            raise ValueError(f"Vault link {name!r} has a missing or ambiguous same-batch target")
        return matches[0]

    note_names = {PurePosixPath(path).stem.casefold() for path in note_paths}
    unresolved_links = 0

    # Only a standalone original note wikilink participates. Do not treat code, links
    # in prose or unrelated named views as this bounded contextual collection input.
    context = members[context_path]
    if context["byte_length"] > RELATION_NOTE_BYTES:
        raise ValueError("The Bases context note exceeds its read budget")
    context_raw = original_bytes(call, context["source_id"], context["source_revision"])
    embeds = [match.group(1) for token in MarkdownIt("commonmark").parse(context_raw.decode("utf-8-sig"))
              if token.type == "inline"
              for match in [re.fullmatch(r"!\[\[([^/\[\]|#]+)\.base#Genre\]\]", token.content.strip())] if match]
    if len(embeds) != 1 or find_name(embeds[0], [
        path for path in members if roles[path]["role"] == "base"
    ]) != base_path:
        raise ValueError("The context note lacks the exact supported named Bases embed")
    marker = f"![[{embeds[0]}.base#Genre]]"
    if bind_context and not _standalone_bases_marker(context_raw.decode("utf-8-sig"), marker):
        raise ValueError("The original note has no unique standalone Bases marker")
    category = find_name("Albums", note_paths)

    def pin_note(path):
        member = members[path]
        doc_id = selection[path]
        expected = "doc_req_" + digest(_note_request_id(batch, path, member["source_revision"]).encode("ascii"))
        if doc_id != expected:
            raise ValueError(f"The receipt does not identify the original Vault note: {path}")
        doc = call("GET", DOCUMENTS + "/" + quote(doc_id, safe="") + "/versions/1")
        attrs = doc["editor_json"].get("attrs", {})
        if (doc["document_id"], doc["version"], doc["source_id"], doc["source_revision"],
            attrs.get("obsidian_path"), attrs.get("obsidian_batch")) != (
            doc_id, 1, member["source_id"], member["source_revision"], path, batch
        ):
            raise ValueError(f"The selected document is not the original imported note: {path}")
        if doc["metadata_status"] != "COMPLETE" or not isinstance(doc["properties"], dict):
            raise ValueError(f"Imported properties are incomplete for {path}; selection was not projected")
        return doc

    def links(values, property_name, path, *, accept_missing=False):
        nonlocal unresolved_links
        values = [values] if isinstance(values, str) else values
        if not isinstance(values, list) or len(values) > 32:
            raise ValueError(f"Unsupported {property_name} links in {path}")
        result = []
        for value in values:
            match = re.fullmatch(r"\[\[([^/\[\]|#]+)\]\]", value) if isinstance(value, str) else None
            if not match:
                raise ValueError(f"Unsupported {property_name} link in {path}")
            name = match.group(1)
            if accept_missing and name.casefold() not in note_names:
                # An absent same-batch path cannot equal the fixed category or
                # context. Keep the uncertainty visible without dropping the view.
                unresolved_links += 1
                continue
            result.append(find_name(name, note_paths))
        return result

    def pin(doc):
        return {key: doc[key] for key in ("document_id", "version", "content_sha256")}

    docs = {path: pin_note(path) for path in note_paths}
    columns = [("album", "Album", "text"), ("artist", "Artist", "text"), ("rating", "Rating", "number"),
               ("year", "Year", "number"), ("genre", "Genre", "text")]
    records = []
    for path, doc in docs.items():
        name = PurePosixPath(path).stem
        properties = doc["properties"]
        if "Template" in name or category not in links(properties.get("categories", []), "categories", path, accept_missing=True):
            continue
        genres = links(properties.get("genre", []), "genre", path, accept_missing=True)
        if context_path not in genres:
            continue
        artists = links(properties.get("artist", []), "artist", path)
        values = {"album": name, "artist": ", ".join(PurePosixPath(row).stem for row in artists),
                  "genre": ", ".join(PurePosixPath(row).stem for row in genres)}
        for number in ("rating", "year"):
            if number in properties:
                value = properties[number]
                if type(value) not in (int, float) or not -1e12 <= value <= 1e12:
                    raise ValueError(f"Unsupported numeric {number} in {path}")
                values[number] = value
        records.append({"record_id": "note-" + digest(path.encode())[:32],
                        "reference": {"kind": "document", "document_id": doc["document_id"],
                                      "version": doc["version"], "block_id": None},
                        "values": values, "source_payload": {"path": path, **pin(doc)}})

    basis = {"schema": "archeaxis.obsidian-bases-snapshot/v1", "batch_id": batch,
             "base": {"path": base_path, "source_id": base["source_id"], "sha256": base["source_revision"]},
             "context": {"path": context_path, **pin(docs[context_path])}, "view": view_name,
             "note_versions": [{"path": path, **pin(doc)} for path, doc in docs.items()],
             "nonmatching_unresolved_links": unresolved_links,
             "losses": ["Only the named Genre table was projected", "Rows use import-time v1; no query refresh or Bases writeback",
                        "Artist and Genre cells show resolved names; the note links remain in the originals"]}
    definition = {"schema": "archeaxis.collection/v1", "source_payload": basis, "records": records,
                  "properties": [{"property_id": key, "name": label, "kind": kind} for key, label, kind in columns],
                  "views": [{"view_id": "genre", "name": "Genre", "kind": "table"}]}
    key = "vault-base-" + digest(json.dumps(basis, ensure_ascii=False, sort_keys=True).encode())
    editor = {"type": "doc", "attrs": {"archeaxis_collection": definition},
              "content": [literal_paragraph("固定 Vault 导入版本的 Genre 集合快照。", block_id="bases-summary")]}
    doc = call("POST", DOCUMENTS, {"create_request_id": key, "title": f"Genre · {PurePosixPath(context_path).stem}",
                                  "source_id": base["source_id"], "source_revision": base["source_revision"],
                                  "editor_json": editor})
    projection = call("GET", DOCUMENTS + "/" + quote(doc["document_id"], safe="") + "/collection?version=1&view_id=genre")
    if (doc["version"] != 1 or doc["editor_json"] != editor or projection["document_id"] != doc["document_id"]
        or projection["version"] != doc["version"] or projection["content_sha256"] != doc["content_sha256"]
        or projection["definition"] != definition or projection["total"] != len(records)):
        raise ValueError("The saved named collection did not read back as the selected source snapshot")
    receipt = {"schema": basis["schema"], "workspace_id": workspace, "batch_id": batch, "document": pin(doc),
               "base": basis["base"], "context": basis["context"], "view": view_name, "rows": len(records),
               "nonmatching_unresolved_links": unresolved_links, "losses": basis["losses"]}
    if bind_context:
        receipt["bound_context"] = pin(_bind_bases_context(call, docs[context_path], marker, receipt["document"]))
    return receipt


def _export_selection(call, args):
    workspace, documents, batch = None, {}, args.batch
    if args.receipt:
        receipt = json.loads(args.receipt.read_text(encoding="utf-8-sig"))
        if receipt.get("schema") == "archeaxis.vault-sync/v1":
            from scripts.ingest.obsidian_sync import export_synced

            if args.document:
                raise ValueError("use the synchronized selection in the cursor or select the original batch")
            return export_synced(call, receipt, args.output, after_restore=args.after_restore)
        if receipt.get("schema") != "archeaxis.vault-exchange/v1":
            raise ValueError("select a Vault import receipt or a sync cursor")
        workspace, batch = receipt["workspace_id"], receipt["batch_id"]
        documents.update(receipt["documents"])
    if args.after_restore:
        raise ValueError("--after-restore requires the saved sync cursor for this workspace")
    documents.update(args.document)
    return export_vault(call, batch, args.output, documents, workspace)


def main(argv=None, *, session=None):
    parser = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(parser, session)
    actions = parser.add_subparsers(dest="action", required=True)
    imp = actions.add_parser("import")
    imp.add_argument("folder", type=Path)
    imp.add_argument("--receipt", dest="save_receipt", type=Path, help="save the note-to-path selection for subsequent export")
    exp = actions.add_parser("export")
    origin = exp.add_mutually_exclusive_group(required=True)
    origin.add_argument("--batch", help="export original members plus edits named by --document")
    origin.add_argument("--receipt", type=Path, help="use the current versions of notes in an import receipt or sync cursor")
    exp.add_argument("--document", nargs=2, metavar=("VAULT_PATH", "DOCUMENT_ID"), action="append", default=[])
    exp.add_argument("--output", type=Path, required=True)
    exp.add_argument("--save-receipt", type=Path, help="save the exported versions for the new Vault's first sync")
    exp.add_argument("--after-restore", action="store_true", help="verify a prior connection against a restored Core backup before exporting")
    bases = actions.add_parser("project-base", help="save a supported contextual Bases view as a fixed collection")
    bases.add_argument("--receipt", type=Path, required=True, help="ordinary Vault import receipt")
    bases.add_argument("--base", required=True, help="exact .base path in that batch")
    bases.add_argument("--context", required=True, help="exact path of the note embedding the view")
    bases.add_argument("--view", required=True, choices=["Genre"])
    bases.add_argument("--bind-context", action="store_true", help="bind the fixed view at the original note marker")
    bases.add_argument("--save-receipt", type=Path)
    sync = actions.add_parser("sync", help="exchange changes since the last local Vault sync")
    sync.add_argument("folder", type=Path)
    sync.add_argument("--receipt", type=Path, help="an import or export receipt, required only for the first sync")
    sync.add_argument("--resolve", nargs=3, action="append", default=[],
                      metavar=("VAULT_PATH", "vault|aaos", "CONFLICT_ID"),
                      help="choose a side using conflict_id from the sync result you reviewed")
    sync.add_argument("--add-document", nargs=2, action="append", default=[], metavar=("VAULT_PATH", "DOCUMENT_ID"),
                      help="connect a new AAOS note at this path in the Vault")
    args = parser.parse_args(argv)
    if not args.core:
        parser.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, path, body=None):
        payload = None if body is None else json.dumps(body, ensure_ascii=False, separators=(",", ":"))
        status, value = core_client.call(args.core, method, path, token, payload)
        if status not in {200, 201, 202}:
            raise CoreError(method, path, status, value)
        return value

    try:
        output_receipt = getattr(args, "save_receipt", None)
        if output_receipt and (output_receipt.exists() or not output_receipt.parent.is_dir()):
            raise ValueError("select a new receipt file in an existing directory")
        if output_receipt and args.action == "export" and output_receipt.resolve() == args.output.resolve():
            raise ValueError("save the receipt separately from the exported Vault")
        if args.action == "import":
            result = import_vault(call, args.folder)
        elif args.action == "project-base":
            receipt = json.loads(args.receipt.read_text(encoding="utf-8-sig"))
            result = project_bases_view(call, receipt, args.base, args.context, args.view, bind_context=args.bind_context)
        elif args.action == "sync":
            from scripts.ingest.obsidian_sync import sync_vault

            receipt = json.loads(args.receipt.read_text(encoding="utf-8-sig")) if args.receipt else None
            resolutions = {name: (side, conflict_id) for name, side, conflict_id in args.resolve}
            result = sync_vault(call, args.folder, receipt, resolutions, dict(args.add_document))
        else:
            result = _export_selection(call, args)
        if output_receipt:
            with output_receipt.open("x", encoding="utf8") as stream:
                json.dump(result, stream, ensure_ascii=False, indent=2)
    except (OSError, ValueError, KeyError) as exc:
        print(str(exc), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    unresolved = ("conflicts", "property_type_conflicts", "retry", "issues")
    return 2 if args.action == "sync" and any(result.get(key) for key in unresolved) else 0


if __name__ == "__main__":
    raise SystemExit(main())

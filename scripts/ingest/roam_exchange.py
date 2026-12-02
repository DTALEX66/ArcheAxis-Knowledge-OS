"""Import an unpacked Roam Research graph JSON and export a bounded edited copy."""

from __future__ import annotations

import argparse
from copy import deepcopy
import json
from pathlib import Path
import re
import sys
from urllib.parse import quote

from scripts.ingest.obsidian_vault import CoreError, DOCUMENTS, digest, original_bytes
from shared import core_client


SCHEMA = "archeaxis.roam-graph/v1"
MAX_BYTES = 2 * 1024 * 1024
MAX_PAGES = 100
MAX_BLOCKS = 1000
MAX_DEPTH = 32
MAX_REF_ROWS = 400
MAX_REFS = 1000
UID = re.compile(r"[A-Za-z0-9_-]{1,128}\Z")
DIRECT_REFERENCE = re.compile(r"\(\(([A-Za-z0-9_-]{1,128})\)\)")
REFERENCE_ARRAYS = (("refs", "uid"), (":block/refs", ":block/uid"))
PLAIN_SYNTAX = frozenset("[]{}()#*_^\\`~<>$\r\n")
LOSSES = (
    "Roam syntax and outline order are kept. AAOS does not execute Roam queries, embeds or macros.",
    "The relation graph binds only the explicit native UID reference arrays in the supplied JSON.",
    "Return copies can change plain single-line block text or retarget a standalone direct block reference "
    "whose text and native UID arrays agree. Other fields and pages stay as in the source, including native timestamps.",
    "Attachment URLs remain in the source. This adapter does not fetch attachments or connect to a live Roam graph.",
)


def encode(value, *, indent=None):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, indent=indent).encode("utf-8")


def unique_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate Roam JSON key: {key!r}")
        result[key] = value
    return result


def uid(value):
    return isinstance(value, str) and UID.fullmatch(value) is not None


def native_refs(node):
    """Use the native arrays, which can both represent the same source references."""
    refs = []
    for name, key in REFERENCE_ARRAYS:
        if name not in node:
            continue
        items = node[name]
        if not isinstance(items, list) or len(items) > 100:
            raise ValueError("unsupported Roam native reference array")
        ids = []
        for row in items:
            if not isinstance(row, dict) or not uid(row.get(key)):
                raise ValueError("invalid Roam native reference target UID")
            ids.append(row[key])
        refs.append(list(dict.fromkeys(ids)))
    if len(refs) == 2 and set(refs[0]) != set(refs[1]):
        raise ValueError("Roam native reference arrays disagree")
    return refs[0] if refs else []


def parse_graph(raw):
    if not 0 < len(raw) <= MAX_BYTES:
        raise ValueError("Roam JSON must be nonempty and at most 2 MiB")
    pages = json.loads(raw, object_pairs_hook=unique_keys)
    if not isinstance(pages, list) or not 1 <= len(pages) <= MAX_PAGES:
        raise ValueError("select a small Roam graph JSON array of pages")
    blocks = {}
    targets = {}
    links = []

    def visit(node, page, parent=None, depth=0):
        if not isinstance(node, dict) or not uid(node.get("uid")):
            raise ValueError("invalid Roam node UID")
        identifier = node["uid"]
        if identifier in targets or depth > MAX_DEPTH or len(targets) >= MAX_BLOCKS + len(pages):
            raise ValueError("duplicate Roam UID or outline budget exceeded")
        kids = node.get("children", [])
        if not isinstance(kids, list):
            raise ValueError("invalid Roam outline children")
        if parent is not None and not isinstance(node.get("string"), str):
            raise ValueError("Roam outline block needs a string")
        targets[identifier] = (page, identifier if parent is not None else None)
        if parent is not None:
            blocks[page].append((node, parent, depth - 1))
        refs = native_refs(node)
        if refs:
            links.append((identifier, refs))
        for child in kids:
            visit(child, page, identifier, depth + 1)

    for page in pages:
        if not isinstance(page, dict) or not uid(page.get("uid")):
            raise ValueError("invalid Roam page UID")
        title = page.get("title")
        if not isinstance(title, str) or not title.strip() or len(title.encode("utf-8")) > 1024:
            raise ValueError("invalid Roam page title")
        identifier = page["uid"]
        blocks[identifier] = []
        visit(page, identifier)
    if len(links) > MAX_REF_ROWS or sum(len(refs) for _, refs in links) > MAX_REFS:
        raise ValueError("Roam native reference budget exceeded")
    encode(pages)  # Reject non-JSON numeric constants and malformed Unicode.
    return pages, blocks, targets, links


def editor_for(page, blocks, sha256):
    def fields(node, omitted):
        return {key: value for key, value in node.items() if key not in omitted}

    projected = []
    for block, parent, depth in blocks:
        text = block["string"]
        heading = block.get("heading")
        attrs = {"block_id": block["uid"], "roam": fields(block, {"children", "string"}),
                 "roam_parent_uid": parent, "roam_depth": depth}
        kind = "paragraph"
        if type(heading) is int and 1 <= heading <= 3:
            kind = "heading"
            attrs["level"] = heading
        projected.append({"type": kind, "attrs": attrs,
                          "content": [{"type": "text", "text": text}] if text else []})
    attrs = {"roam_page": {"schema": SCHEMA, "source_sha256": sha256, "page_uid": page["uid"],
                           "native": fields(page, {"children"})}}
    return {"type": "doc", "attrs": attrs, "content": projected}


def save(call, source, key, title, editor):
    request = "roam-graph-v1-" + digest(encode([source["sha256"], key]))
    saved = call("POST", DOCUMENTS, {"title": title, "create_request_id": request, "editor_json": editor,
                 "source_id": source["source_id"], "source_revision": source["sha256"]})
    return {name: saved[name] for name in ("document_id", "version", "content_sha256")}


def import_graph(call, path):
    with path.open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    pages, blocks, targets, links = parse_graph(raw)
    sha256 = digest(raw)
    editors = {page["uid"]: editor_for(page, blocks[page["uid"]], sha256) for page in pages}
    if any(len(encode(editor)) > 768 * 1024 for editor in editors.values()):
        raise ValueError("Roam page projection exceeds the document size budget")
    uploaded = call("POST", "/api/v1/imports", core_client.import_request(path.name, raw))
    if uploaded["sha256"] != sha256:
        raise ValueError("Core stored bytes that differ from the Roam graph")
    source = {"source_id": uploaded["source_id"], "sha256": sha256}
    saved = {page["uid"]: save(call, source, ["page", page["uid"]], page["title"], editors[page["uid"]])
             for page in pages}

    def reference(identifier):
        page, block = targets[identifier]
        document = saved[page]
        result = {"kind": "document", "document_id": document["document_id"], "version": document["version"]}
        if block is not None:
            result["block_id"] = block
        return result

    records = []
    missing = {}
    for identifier, refs in links:
        unresolved = [target for target in refs if target not in targets]
        if unresolved:
            missing[identifier] = unresolved
        records.append({"record_id": identifier, "reference": reference(identifier),
                        "values": {"target": [reference(target) for target in refs if target in targets]},
                        "source_payload": {"native_target_uids": refs, "missing_target_uids": unresolved}})
    collection = {"schema": "archeaxis.collection/v1",
                  "properties": [{"property_id": "target", "name": "Native Roam reference", "kind": "relation"}],
                  "records": records, "views": [{"view_id": "all", "name": "Native references", "kind": "table"}]}
    summary = save(call, source, ["graph-references"], "Roam Research references", {
        "type": "doc", "attrs": {"roam_graph": {"schema": SCHEMA, "source": source}, "archeaxis_collection": collection},
        "content": [],
    })
    block_count = sum(len(entries) for entries in blocks.values())
    return {"schema": SCHEMA, "source": source, "pages": saved, "blocks": block_count,
            "references": summary, "missing_targets": missing, "losses": LOSSES}


def plain_text(text):
    return bool(text.strip()) and "::" not in text and not PLAIN_SYNTAX.intersection(text)


def direct_retarget(native, text, targets):
    before = DIRECT_REFERENCE.fullmatch(native["string"])
    after = DIRECT_REFERENCE.fullmatch(text)
    if not before or not after or targets is None:
        return None
    former, target = before[1], after[1]
    if (target == native["uid"] or former not in targets or target not in targets
            or targets[former][1] is None or targets[target][1] is None):
        return None
    arrays = [(name, key) for name, key in REFERENCE_ARRAYS if name in native]
    if not arrays or any(native[name] != [{key: former}] for name, key in arrays):
        return None
    return target


def edited_payload(snapshot, original, entries, targets=None):
    """Plan ordinary text edits and retargeting of standalone direct block references."""
    editor = deepcopy(snapshot)
    expected = original["content"]
    if not isinstance(editor.get("content"), list) or len(editor["content"]) != len(expected):
        raise ValueError("Roam writeback keeps the imported block order and structure")
    changed = []
    for block, baseline, (native, _, _) in zip(editor["content"], expected, entries, strict=True):
        new_content = block["content"]
        if new_content == baseline["content"]:
            continue
        if not isinstance(new_content, list) or len(new_content) != 1 or not isinstance(new_content[0], dict):
            raise ValueError("Roam writeback supports one plain text node per edited block")
        text = new_content[0].get("text")
        if not isinstance(text, str) or new_content != [{"type": "text", "text": text}]:
            raise ValueError("Roam writeback supports one plain text node per edited block")
        target = direct_retarget(native, text, targets)
        if target is None and (not plain_text(text) or not plain_text(native["string"]) or native_refs(native)):
            raise ValueError("Roam writeback supports only plain single-line text without native references")
        changed.append((native, text, target))
        block["content"] = baseline["content"]
    if editor != original:
        raise ValueError("Roam writeback keeps the imported block IDs and structural metadata")
    return changed


def export_graph(call, document_id, version, output):
    route = DOCUMENTS + "/" + quote(document_id, safe="") + "/versions/"
    first = call("GET", route + "1")
    selected = first if version == 1 else call("GET", route + str(version))
    marker = first["editor_json"].get("attrs", {}).get("roam_page", {})
    if marker.get("schema") != SCHEMA or marker.get("source_sha256") != first["source_revision"]:
        raise ValueError("select a page imported from a Roam graph JSON")
    if any(first[key] != selected[key] for key in ("title", "source_id", "source_revision")):
        raise ValueError("Roam writeback keeps the imported page title and source")
    raw = original_bytes(call, first["source_id"], first["source_revision"])
    graph, entries, targets, _ = parse_graph(raw)
    page = next((item for item in graph if item["uid"] == marker.get("page_uid")), None)
    if page is None:
        raise ValueError("the saved Roam UID does not identify a page in the source")
    source_editor = editor_for(page, entries[page["uid"]], first["source_revision"])
    if first["title"] != page["title"] or first["editor_json"] != source_editor:
        raise ValueError("the initial page does not match its pinned Roam graph source")
    changed = edited_payload(selected["editor_json"], source_editor, entries[page["uid"]], targets)
    for node, text, target in changed:
        node["string"] = text
        if target is not None:
            for name, key in REFERENCE_ARRAYS:
                if name in node:
                    node[name][0][key] = target
    if changed:
        raw = encode(graph, indent=2) + b"\n"
        parse_graph(raw)
    with output.open("xb") as stream:
        try:
            stream.write(raw)
        except BaseException:
            stream.close()
            output.unlink(missing_ok=True)
            raise
    return {"schema": SCHEMA, "page_uid": page["uid"], "document_id": document_id, "version": version,
            "sha256": digest(raw), "changed_block_uids": [node["uid"] for node, _, _ in changed], "losses": LOSSES}


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    incoming = actions.add_parser("import", help="import an unpacked Roam graph JSON")
    incoming.add_argument("json", type=Path)
    outgoing = actions.add_parser("export", help="write a new Roam graph JSON from a page version")
    outgoing.add_argument("--document", required=True, help="imported Roam page document ID")
    outgoing.add_argument("--version", required=True, type=int)
    outgoing.add_argument("--output", required=True, type=Path)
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
        report = (import_graph(call, args.json) if args.action == "import"
                  else export_graph(call, args.document, args.version, args.output))
    except (OSError, ValueError, KeyError, TypeError, AttributeError, RecursionError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(report, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""Import a bounded Tana Intermediate Format 2.1 workspace and return a versioned copy."""

import argparse
from copy import deepcopy
from html import escape, unescape
import json
from pathlib import Path
import re
import sys
from urllib.parse import quote

from scripts.ingest.obsidian_vault import CoreError, DOCUMENTS, digest, original_bytes
from shared import core_client


FORMAT = "TanaIntermediateFile V2.1"
SCHEMA = "archeaxis.tana-tif/v1"
TITLE = "Tana workspace (TIF 2.1)"
RELATIONS_TITLE = "Tana native relations"
MAX_BYTES = 512 * 1024
ROOTS = ("schema", "workspace", "inbox", "library")
LOSSES = [
    "The editable TIF file is scoped to ordinary nodes, local references, supertags and fields. Full storage JSON and live sync are outside this route.",
    "The relation table binds explicit in-file targets. Inline date and mention markup stays in its native name.",
    "Return edits are limited to ordinary plain leaf names and existing checklist completion on outline leaves. IDs, schema and other source values are retained.",
]


def encode(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, indent=2).encode("utf-8")


def unique(pairs):
    value = dict(pairs)
    if len(value) != len(pairs):
        raise ValueError("duplicate property in Tana JSON")
    return value


def array(value):
    if not isinstance(value, list):
        raise ValueError("expected a Tana array")
    return value


def identities(node):
    keys = []
    for key in ("uid", "id"):
        if key in node:
            value = node[key]
            if not isinstance(value, str) or not value.strip() or len(value) > 256:
                raise ValueError("invalid Tana identity")
            if key == "id" and (not re.fullmatch(r"[A-Za-z0-9_@=\-]{1,79}", value) or value.startswith("SYS_")):
                raise ValueError("this Tana route requires ordinary local IDs")
            keys.append((key, value))
    return keys


def display_name(node):
    if "nameParts" in node:
        parts = node["nameParts"]
        if ("name" in node or not isinstance(parts, list) or len(parts) != 1
                or not isinstance(parts[0], dict) or set(parts[0]) != {"type", "text"}
                or parts[0]["type"] != "text" or not isinstance(parts[0]["text"], str)):
            raise ValueError("only a single plain Tana name part is supported")
        return unescape(parts[0]["text"])
    value = node.get("name", "")
    if not isinstance(value, str):
        raise ValueError("invalid Tana name")
    return value


def parse(raw):
    if not 0 < len(raw) <= MAX_BYTES:
        raise ValueError("select a Tana TIF file of at most 512 KiB")
    item = json.loads(raw, object_pairs_hook=unique)
    if not isinstance(item, dict) or item.get("version") != FORMAT:
        raise ValueError("select a TanaIntermediateFile V2.1 file")
    containers = item.get("contents")
    if not isinstance(containers, dict) or not containers or set(containers).difference(ROOTS):
        raise ValueError("select a TIF with named workspace, inbox, library or schema roots")
    encode(item)  # Verify Unicode and numeric constants before any Core writes.
    blocks, nodes, declared, pending = [], [], {}, []

    def link(origin, role, value):
        if not isinstance(value, dict) or set(value).difference({"uid", "id", "isRef"}):
            raise ValueError("this Tana route requires a simple local reference")
        if "isRef" in value and value["isRef"] is not True:
            raise ValueError("invalid Tana reference marker")
        ids = identities(value)
        if len(ids) != 1 or len(pending) >= 400:
            raise ValueError("invalid Tana reference or relation budget exceeded")
        pending.append((origin, role, ids[0]))

    def visit(node, parent, location, depth=0):
        if not isinstance(node, dict) or depth > 32 or len(nodes) >= 256:
            raise ValueError("invalid Tana node or outline budget exceeded")
        block = f"tana-{len(nodes) + 1}"
        nodes.append(node)
        kind = node.get("type", "node")
        if "isRef" in node and type(node["isRef"]) is not bool:
            raise ValueError("invalid Tana reference marker")
        if node.get("isRef"):
            if parent is None:
                raise ValueError("a Tana container cannot be a reference")
            link(block, "reference", node)
            kind = "reference"
        elif kind not in ("node", "field", "supertag", "fieldDefinition") or (parent is None and kind != "node"):
            raise ValueError("unsupported Tana declaration type")
        else:
            ids = identities(node)
            if any(key in declared for key in ids) or (kind == "fieldDefinition" and not ids):
                raise ValueError("duplicate or missing Tana declaration identity")
            for key in ids:
                declared[key] = (block, kind)
        if "isDone" in node and type(node["isDone"]) is not bool:
            raise ValueError("invalid Tana checkbox state")
        if node.get("childrenOmitted") or "transcripts" in node:
            raise ValueError("select Tana nodes with complete outline content")
        text = location if parent is None else display_name(node)
        if kind == "reference":
            text = "Reference: " + identities(node)[0][1]
        if kind == "field":
            link(block, "field", node.get("field"))
            text = "Field: " + identities(node["field"])[0][1]
            for entry in array(node.get("values")):
                if isinstance(entry, dict):
                    if entry.get("isRef") is not True:
                        raise ValueError("only literal and local reference field values are supported")
                    link(block, "value", entry)
                elif type(entry) not in (int, float, bool, str):
                    raise ValueError("unsupported Tana field value")
        for key, role in (("tags", "tag"), ("extends", "extends"), ("fixedOptionIds", "option")):
            for ref in array(node.get(key, [])):
                link(block, role, ref)
        attrs = {"block_id": block, "tana_parent": parent, "tana_position": location, "tana_kind": kind,
                 "tana": {k: v for k, v in node.items() if k not in ("children", "inlineNodes")}}
        blocks.append({"type": "paragraph", "attrs": attrs, "content": [{"type": "text", "text": text}] if text else []})
        if kind in ("field", "fieldDefinition") and "children" in node:
            raise ValueError("Tana fields do not own outline children")
        for ordinal, child in enumerate(array(node.get("children", []))):
            visit(child, block, f"children/{ordinal}", depth + 1)
        inline = node.get("inlineNodes", {})
        if not isinstance(inline, dict):
            raise ValueError("invalid Tana inline declarations")
        for key, child in sorted(inline.items()):
            visit(child, block, "inlineNodes/" + key, depth + 1)

    for root in ROOTS:
        if root in containers:
            visit(containers[root], None, root)
    edges = []
    for origin, role, key in pending:
        target = declared.get(key)
        required = {"tag": "supertag", "extends": "supertag", "field": "fieldDefinition"}.get(role)
        if target is None or (required and target[1] != required):
            raise ValueError(f"missing or incompatible local Tana {role} target: {key[1]}")
        edges.append((origin, role, target[0]))
    editor = {"type": "doc", "attrs": {"tana_tif": {"schema": SCHEMA, "source_sha256": digest(raw)}}, "content": blocks}
    if len(encode(editor)) > 768 * 1024:
        raise ValueError("Tana projection exceeds the document size budget")
    return item, editor, nodes, edges


def relations_editor(document, edges):
    def target(block):
        return {"kind": "document", "document_id": document, "version": 1, "block_id": block}

    records = [{"record_id": f"edge-{i}", "reference": target(origin), "values": {"target": [target(dest)]},
                "source_payload": {"tana_role": role}} for i, (origin, role, dest) in enumerate(edges, 1)]
    collection = {"schema": "archeaxis.collection/v1", "records": records,
                  "properties": [{"property_id": "target", "name": "Tana local target", "kind": "relation"}],
                  "views": [{"view_id": "all", "name": "Native relations", "kind": "table"}]}
    return {"type": "doc", "attrs": {"archeaxis_collection": collection}, "content": []}


def import_tif(call, path):
    with path.open("rb") as file:
        raw = file.read(MAX_BYTES + 1)
    _, editor, nodes, edges = parse(raw)
    stored = call("POST", "/api/v1/imports", core_client.import_request(path.name, raw))
    sha = digest(raw)
    if stored["sha256"] != sha:
        raise ValueError("Core stored different Tana bytes")
    source = {"source_id": stored["source_id"], "source_revision": sha}

    def save(title, role, body):
        receipt = call("POST", DOCUMENTS, {**source, "title": title, "editor_json": body,
                       "create_request_id": "tana-tif-v1-" + role + "-" + sha})
        return receipt["document_id"]

    document = save(TITLE, "outline", editor)

    graph = save(RELATIONS_TITLE, "relations", relations_editor(document, edges))
    return {"schema": SCHEMA, **source, "document_id": document, "relations_document_id": graph,
            "node_count": len(nodes), "relation_count": len(edges), "losses": LOSSES}


def plain(value):
    return bool(value.strip()) and not any(c in value for c in "[]*_`~^\\\r\n")


def replace_option_token(raw, native, reference, key, new_value):
    from scripts.ingest.siyuan_exchange import string_fields

    source = raw.decode("utf8")
    decoder = json.JSONDecoder()
    cursor = 0
    for expected, field in string_fields(native):
        start = source.index('"', cursor)
        actual, cursor = decoder.raw_decode(source, start)
        if actual != expected:
            raise ValueError("Tana source token order disagrees with the selected reference")
        if field == (id(reference), key):
            replacement = json.dumps(new_value, ensure_ascii=False)
            return (source[:start] + replacement + source[cursor:]).encode("utf8")
    raise ValueError("Tana option reference token not found")


def field_selection(call, first, selected, raw):
    native, outline_editor, nodes, edges = parse(raw)
    before = first["editor_json"]["attrs"]["archeaxis_collection"]["records"]
    if not before:
        raise ValueError("select a Tana relations document with an original field edge")
    outline_id = before[0]["reference"]["document_id"]
    outline = call("GET", DOCUMENTS + "/" + quote(outline_id, safe="") + "/versions/1")
    if (outline["title"] != TITLE or outline["editor_json"] != outline_editor
            or any(outline[key] != first[key] for key in ("source_id", "source_revision"))
            or first["editor_json"] != relations_editor(outline_id, edges)):
        raise ValueError("Tana saved relations do not match their pinned original outline")
    expected = deepcopy(first["editor_json"])
    records = expected["attrs"]["archeaxis_collection"]["records"]
    edited = selected["editor_json"]["attrs"]["archeaxis_collection"]["records"]
    if len(edited) != len(records):
        raise ValueError("Tana writeback keeps the original relation records")
    changed = [i for i, (old, new) in enumerate(zip(records, edited, strict=True)) if old != new]
    if not changed and expected == selected["editor_json"]:
        return raw, []
    if len(changed) != 1:
        raise ValueError("select one changed Tana fixed-option relation")
    i = changed[0]
    origin, role, former = edges[i]
    [new_target] = edited[i]["values"]["target"]
    wanted = new_target.get("block_id")
    if role != "value" or wanted == former:
        raise ValueError("only an existing Tana field value relation may be retargeted")
    records[i]["values"]["target"] = [{"kind": "document", "document_id": outline_id, "version": 1, "block_id": wanted}]
    if json.dumps(expected, sort_keys=True) != json.dumps(selected["editor_json"], sort_keys=True):
        raise ValueError("preserve other relations and select a fixed block of the original Tana outline")

    by_block = {block["attrs"]["block_id"]: node for block, node in zip(outline_editor["content"], nodes, strict=True)}
    [definition] = [by_block[target] for source, role, target in edges if source == origin and role == "field"]
    [reference] = by_block[origin]["values"]
    [key_pair] = identities(reference)
    key, _ = key_pair
    option = by_block.get(wanted, {})
    new_value = option.get(key)
    options = [identity for ref in definition.get("fixedOptionIds", []) for identity in identities(ref)]
    if (definition.get("dataType") != "options" or option.get("type", "node") != "node"
            or option.get("isRef") is True or key_pair not in options or (key, new_value) not in options):
        raise ValueError("the new target must be a declared fixed option of this same Tana field")
    result = replace_option_token(raw, native, reference, key, new_value)
    reference[key] = new_value
    reparsed, _, _, updated_edges = parse(result)
    expected_edges = edges[:]
    expected_edges[i] = (origin, "value", wanted)
    if reparsed != native or updated_edges != expected_edges:
        raise ValueError("Tana option writeback did not preserve the original graph")
    return result, [origin]


def write_tif(output, raw):
    with output.open("xb") as file:
        try:
            file.write(raw)
            file.flush()
        except OSError:
            file.close()
            output.unlink(missing_ok=True)
            raise


def export_tif(call, document, version, output):
    route = DOCUMENTS + "/" + quote(document, safe="") + "/versions/"
    first = call("GET", route + "1")
    selected = first if version == 1 else call("GET", route + str(version))
    if (first["title"] not in {TITLE, RELATIONS_TITLE}
            or any(first[k] != selected[k] for k in ("title", "source_id", "source_revision"))):
        raise ValueError("select a version of the original Tana outline document")
    raw = original_bytes(call, first["source_id"], first["source_revision"])
    if first["title"] == RELATIONS_TITLE:
        returned, changed = field_selection(call, first, selected, raw)
        write_tif(output, returned)
        return {"schema": SCHEMA, "document_id": document, "version": version, "changed_blocks": changed,
                "sha256": digest(returned), "direction": "selected_fixed_option",
                "losses": LOSSES[:2] + ["A single existing value relation can select another fixed option of the same field."]}
    item, baseline, nodes, _ = parse(raw)
    saved = deepcopy(selected["editor_json"])
    if baseline != first["editor_json"] or len(saved["content"]) != len(nodes):
        raise ValueError("Tana source and outline structure must match")
    changed = []
    for row, old, node in zip(saved["content"], baseline["content"], nodes, strict=True):
        attrs = old["attrs"]
        outline_leaf = (attrs["tana_parent"] is not None and attrs["tana_kind"] == "node"
                        and attrs["tana_position"].startswith("children/")
                        and not node.get("children") and not node.get("inlineNodes"))
        completion = None
        if outline_leaf and "isDone" in node:
            source = row.get("attrs")
            native = source.get("tana") if isinstance(source, dict) else None
            state = native.get("isDone") if isinstance(native, dict) else None
            if type(state) is bool and state is not node["isDone"]:
                completion = state
                native["isDone"] = node["isDone"]
        text = None
        content = row["content"]
        if content != old["content"]:
            if (not outline_leaf or not isinstance(content, list) or len(content) != 1
                    or not isinstance(content[0], dict)):
                raise ValueError("Tana writeback requires a plain leaf name")
            text = content[0].get("text")
            if (not isinstance(text, str) or content != [{"type": "text", "text": text}]
                    or not plain(text) or not plain(display_name(node))):
                raise ValueError("Tana writeback requires a plain leaf name")
            row["content"] = old["content"]
        if text is not None or completion is not None:
            changed.append((attrs["block_id"], node, text, completion))
    # JSON distinguishes boolean flags from numbers, even though Python equates 1 and True.
    if json.dumps(saved, sort_keys=True, allow_nan=False) != json.dumps(baseline, sort_keys=True, allow_nan=False):
        raise ValueError("Tana writeback keeps native metadata and outline order")
    if changed:
        for _, node, text, completion in changed:
            if completion is not None:
                node["isDone"] = completion
            if text is not None:
                if "nameParts" in node:
                    node["nameParts"][0]["text"] = escape(text, quote=False)
                else:
                    node["name"] = text
        raw = encode(item) + b"\n"
        parse(raw)
    write_tif(output, raw)
    return {"schema": SCHEMA, "document_id": document, "version": version,
            "changed_blocks": [block for block, _, _, _ in changed],
            "sha256": digest(raw), "losses": LOSSES}


def main(argv=None, *, session=None):
    parser = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(parser, session)
    actions = parser.add_subparsers(dest="action", required=True)
    actions.add_parser("import").add_argument("file", type=Path)
    outgoing = actions.add_parser("export")
    outgoing.add_argument("--document", required=True)
    outgoing.add_argument("--version", required=True, type=int)
    outgoing.add_argument("--output", required=True, type=Path)
    args = parser.parse_args(argv)
    if not args.core or (args.action == "export" and args.version < 1):
        parser.error("pass a Core endpoint and a positive version for export")

    def call(method, path, body=None):
        status, value = core_client.call(args.core, method, path, token, body)
        if status not in (200, 201, 202):
            raise CoreError(method, path, status, value)
        return value

    try:
        result = (import_tif(call, args.file) if args.action == "import"
                  else export_tif(call, args.document, args.version, args.output))
    except (ValueError, OSError, TypeError, KeyError, AttributeError, RecursionError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

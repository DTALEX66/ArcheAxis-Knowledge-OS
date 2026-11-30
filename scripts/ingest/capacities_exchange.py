"""Return a Capacities 1.0 object or one selected text run in a block or property."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from urllib.parse import quote

from scripts.ingest.notion_exchange import paragraph, store_source
from scripts.ingest.obsidian_vault import CoreError, DOCUMENTS, digest, original_bytes
from shared import core_client

SCHEMA = "archeaxis.capacities-object/v1"
MAX_BYTES = 512 * 1024


def encode(value):
    return (json.dumps(value, ensure_ascii=False, allow_nan=False, indent=2) + "\n").encode()


def unique_object(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("duplicate keys in Capacities object JSON")
    return result


def required_text(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Capacities object needs nonempty identifiers and title")
    return value


def native_blocks(groups):
    def walk(group, siblings, parent):
        if not isinstance(siblings, list):
            raise ValueError("Capacities block group must be an ordered list")
        for block in siblings:
            key = required_text(block["id"])
            yield group, key, parent, block
            yield from walk(group, block.get("blocks", []), key)

    for group, siblings in groups.items():
        yield from walk(group, siblings, None)


def text_tokens(tokens):
    content = []
    for token in tokens:
        if token["type"] != "TextToken":
            continue
        if isinstance(token.get("text"), str) and token["text"]:
            marks = [{"type": name} for name in ("bold", "italic", "strike", "code")
                     if token.get("style", {}).get(name) is True]
            node = {"type": "text", "text": token["text"]}
            if marks:
                node["marks"] = marks
            content.append(node)
    return content


def project(obj):
    if not isinstance(obj, dict) or set(obj) - {"id", "structureId", "collections", "properties", "blocks", "files"}:
        raise ValueError("select a Capacities GET /object response")
    immediate = required_text(obj["id"]), required_text(obj["structureId"])
    collections = obj["collections"]
    if not isinstance(collections, list) or any(not isinstance(x, str) or not x for x in collections):
        raise ValueError("Capacities collection identities must be strings")
    props = obj["properties"]
    title = required_text(props["title"]["title"]["value"])
    if props["title"]["type"] != "title":
        raise ValueError("Capacities title property needs its native type")
    projected, identities, editable = [], [], {}
    for index, (name, info) in enumerate(props.items(), 1):
        kind = required_text(info["type"])
        if kind == "richText":
            native = info[kind]["value"]
            tokens = text_tokens(native)
            block_id = f"capacities-property-{index}"
            projected.append({"type": "paragraph", "attrs": {"block_id": block_id},
                              "content": [{"type": "text", "text": f"{name} · "}, *tokens]})
            if len(native) == len(tokens) == 1:
                editable[block_id] = (1, native[0])
        elif name != "title":
            value = json.dumps(info[kind], ensure_ascii=False, allow_nan=False)
            projected.append(paragraph(f"capacities-property-{index}", f"{name} · {value}"))

    property_ids = {block["attrs"]["block_id"] for block in projected}
    for group, key, parent, block in native_blocks(obj.get("blocks", {})):
        kind = required_text(block["type"])
        identities.append({"id": key, "parent": parent, "group": group, "type": kind})
        if kind != "TextBlock":
            continue
        if key in property_ids:
            raise ValueError("Capacities native block collides with a projected property")
        tokens = block["tokens"]
        projected.append({"type": "paragraph", "attrs": {"block_id": key}, "content": text_tokens(tokens)})
        if (len(tokens) == 1 and tokens[0]["type"] == "TextToken"
                and not tokens[0].get("style") and isinstance(tokens[0].get("text"), str)):
            editable[key] = (0, tokens[0])

    if len({x["id"] for x in identities}) != len(identities):
        raise ValueError("duplicate Capacities native block identity")
    editor = {"type": "doc", "attrs": {"capacities_object": {
        "schema": SCHEMA, "object_id": immediate[0], "structure_id": immediate[1], "collection_ids": collections,
        "properties": props, "native_blocks": identities,
        "unprojected_types": sorted({x["type"] for x in identities if x["type"] != "TextBlock"}),
    }}, "content": projected}
    if len(encode(editor)) > 768 * 1024:
        raise ValueError("Capacities editable projection exceeds the document limit")
    return title, editor, editable


def parse(raw):
    if len(raw) > MAX_BYTES:
        raise ValueError("Capacities object exceeds 512 KiB")
    obj = json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique_object)
    return obj, project(obj)


def import_object(call, path):
    with path.open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    _, (title, editor, _) = parse(raw)
    source = store_source(call, path.name, raw)
    return call("POST", DOCUMENTS, {"create_request_id": "capacities-object-v1-" + source["sha256"],
                 "title": title, "editor_json": editor, "source_id": source["source_id"], "source_revision": source["sha256"]})


def export_object(call, document, version):
    prefix = DOCUMENTS + "/" + quote(document, safe="") + "/versions/"
    original = call("GET", prefix + "1")
    marker = original["editor_json"].get("attrs", {}).get("capacities_object", {})
    if marker.get("schema") != SCHEMA:
        raise ValueError("select an imported Capacities object")
    raw = original_bytes(call, original["source_id"], original["source_revision"])
    obj, (_, editor, editable) = parse(raw)
    if original["editor_json"] != editor:
        raise ValueError("the original Capacities projection does not match its source")
    if version == 1:
        return raw

    selected = call("GET", prefix + str(version))
    if any(selected[name] != original[name] for name in ("document_id", "source_id", "source_revision", "title")):
        raise ValueError("the selected version changes its Capacities object identity")
    target = selected["editor_json"]
    changed = []
    for block in target["content"]:
        block_id = block.get("attrs", {}).get("block_id")
        if block_id not in editable:
            continue
        index, native = editable[block_id]
        content = block["content"]
        if len(content) == index + 1 and content[index].get("type") == "text":
            value = content[index].get("text")
            if isinstance(value, str) and value != native["text"]:
                changed.append((native, value))
    if len(changed) != 1:
        raise ValueError("select a version with one existing Capacities text run changed")
    if {**target, "content": editor["content"]} != editor:
        raise ValueError("the selected version changes Capacities source metadata outside that text run")
    native, new_value = changed[0]
    native["text"] = new_value
    # The saved draft keeps the imported property metadata. A new import rebuilds it from the returned object.
    if project(obj)[1]["content"] != target["content"]:
        raise ValueError("the selected version changes fields outside that Capacities text run")
    revised = encode(obj)
    if len(revised) > MAX_BYTES:
        raise ValueError("the revised Capacities object exceeds 512 KiB")
    return revised


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    actions.add_parser("import").add_argument("json", type=Path)
    outgoing = actions.add_parser("export")
    outgoing.add_argument("--document", required=True)
    outgoing.add_argument("--version", type=int, default=1)
    outgoing.add_argument("--output", type=Path, required=True)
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
            saved = import_object(call, args.json)
            result = {name: saved[name] for name in ("document_id", "version", "source_id", "source_revision")}
        else:
            if args.version < 1:
                raise ValueError("select a positive Capacities object version")
            raw = export_object(call, args.document, args.version)
            with args.output.open("xb") as stream:
                stream.write(raw)
            result = {"bytes": len(raw), "sha256": digest(raw), "version": args.version}
    except (OSError, ValueError, KeyError, TypeError, AttributeError, RecursionError) as exc:
        print(str(exc), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

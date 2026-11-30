"""Import an unpacked RemNote rem.json outline and export its original or readable Markdown."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from urllib.parse import quote

from scripts.ingest.notion_exchange import paragraph, store_source
from scripts.ingest.obsidian_vault import DOCUMENTS, CoreError, digest, original_bytes
from shared import core_client

SCHEMA = "archeaxis.remnote-outline/v1"
CARD_SCHEMA = "archeaxis.remnote-text-card/v1"
CARD_LINE = re.compile(r"(.+?)\s+(>>|==|<<|<>|>-)\s+(.+)")
CARD_DIRECTIONS = {">>": "forward", "==": "forward", "<<": "backward",
                   "<>": "bidirectional", ">-": "disabled"}
MAX_BYTES = 1024 * 1024
MAX_REMS = 100
MAX_DEPTH = 32
UID = re.compile(r"[A-Za-z0-9_-]{1,128}\Z")
LOSSES = (
    "The supported rem.json subset includes plain text, marked text, native hierarchy and explicit Rem references.",
    "Unsupported fragment kinds and absent target IDs stay in the original. Media and portals are not resolved.",
    "The JSON export retrieves the exact original. Markdown exports the imported outline; later AAOS edits are not written back.",
    "Card generation, review history, scheduling and live RemNote synchronization are outside this profile.",
)


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")


def object_keys(pairs):
    result = {}
    for key, data in pairs:
        if key in result:
            raise ValueError("duplicate key in RemNote JSON")
        result[key] = data
    return result


def uid(value):
    return isinstance(value, str) and UID.fullmatch(value) is not None


def ids(value):
    if not isinstance(value, list) or len(value) > MAX_REMS or not all(uid(item) for item in value):
        raise ValueError("RemNote relationship needs a bounded list of source IDs")
    return list(dict.fromkeys(value))


def fragment_list(value):
    if value is None:
        return []
    if isinstance(value, str):
        return [value]
    if not isinstance(value, list) or len(value) > 256:
        raise ValueError("RemNote key/value needs bounded text or a fragment array")
    return value


def parse_outline(raw):
    if not 0 < len(raw) <= MAX_BYTES:
        raise ValueError("select an unpacked RemNote rem.json of at most 1 MiB")
    source = json.loads(raw, object_pairs_hook=object_keys)
    if not isinstance(source, dict) or source.get("exportVersion", 2) != 2:
        raise ValueError("unsupported RemNote JSON container")
    records = source.get("docs")
    if not isinstance(records, list) or not 1 <= len(records) <= MAX_REMS:
        raise ValueError("RemNote rem.json must contain 1 to 100 Rem records")
    encoded(source)
    nodes = {}
    for record in records:
        if not isinstance(record, dict) or not uid(record.get("_id")) or record["_id"] in nodes:
            raise ValueError("invalid or duplicate Rem source ID")
        identifier = record["_id"]
        parent = record.get("parent")
        if parent is not None and not uid(parent):
            raise ValueError("invalid RemNote parent ID")
        nodes[identifier] = {"key": fragment_list(record.get("key")), "value": fragment_list(record.get("value")),
                             "declared_parent": parent, "children": ids(record.get("children", [])),
                             "references": ids(record.get("references", []))}
    parent_of = {identifier: node["declared_parent"] for identifier, node in nodes.items()}
    for parent, node in nodes.items():
        for child in node["children"]:
            if child not in nodes:
                continue
            if parent_of[child] not in (None, parent):
                raise ValueError("RemNote parent and child declarations disagree")
            parent_of[child] = parent
    children = {identifier: [child for child in node["children"] if child in nodes]
                for identifier, node in nodes.items()}
    for identifier, parent in parent_of.items():
        if parent in children and identifier not in children[parent]:
            children[parent].append(identifier)
    order, visited = [], set()

    def visit(identifier, depth):
        if depth > MAX_DEPTH or identifier in visited:
            raise ValueError("invalid RemNote hierarchy or outline depth exceeded")
        visited.add(identifier)
        order.append((identifier, depth))
        for child in children[identifier]:
            visit(child, depth + 1)

    for identifier, parent in parent_of.items():
        if parent not in nodes:
            visit(identifier, 0)
    if len(visited) != len(nodes):
        raise ValueError("RemNote hierarchy contains a parent cycle")
    return source.get("name"), nodes, parent_of, order


def label(identifier, node):
    text = "".join(item if isinstance(item, str) else item["text"]
                   for item in node["key"] if isinstance(item, str)
                   or isinstance(item, dict) and item.get("i") == "m" and isinstance(item.get("text"), str))
    text = " ".join(text.split())
    if len(text.encode("utf-8")) > 1024:
        raise ValueError("RemNote key exceeds the title limit")
    return text or identifier


def rendered_fragments(sequence, labels):
    output, targets, unsupported = [], [], []
    for item in sequence:
        if isinstance(item, str):
            output.append({"type": "text", "text": item})
        elif isinstance(item, dict) and item.get("i") == "m" and isinstance(item.get("text"), str):
            text = {"type": "text", "text": item["text"]}
            if item.get("b") is True:
                text["marks"] = [{"type": "bold"}]
            output.append(text)
        elif isinstance(item, dict) and item.get("i") == "q" and uid(item.get("_id")):
            target = item["_id"]
            targets.append(target)
            output.append({"type": "text", "text": labels.get(target, f"[Missing Rem: {target}]")})
        else:
            kind = item.get("i") if isinstance(item, dict) else None
            kind = "portal" if kind == "portal" else "image" if isinstance(item, dict) and isinstance(
                item.get("content"), dict) and "imageUrl" in item["content"] else "unknown"
            unsupported.append(kind)
            output.append({"type": "text", "text": f"[Unsupported RemNote {kind}]"})
    return output, targets, unsupported


def plan_notes(raw):
    name, nodes, parents, order = parse_outline(raw)
    labels = {identifier: label(identifier, node) for identifier, node in nodes.items()}
    notes = {}
    for ordinal, (identifier, depth) in enumerate(order):
        node = nodes[identifier]
        key, key_targets, key_issues = rendered_fragments(node["key"], labels)
        value, value_targets, value_issues = rendered_fragments(node["value"], labels)
        refs = list(dict.fromkeys(node["references"] + key_targets + value_targets))
        if len(refs) > MAX_REMS:
            raise ValueError("RemNote reference budget exceeded")
        parent = parents[identifier]
        meta = {"schema": SCHEMA, "native_id": identifier, "parent": parent, "depth": depth,
                "position": ordinal, "declared_parent": node["declared_parent"], "declared_children": node["children"],
                "unbound_parent": parent if parent not in nodes else None,
                "unbound_children": [child for child in node["children"] if child not in nodes],
                "unbound_references": [ref for ref in refs if ref not in nodes],
                "unsupported_fragments": key_issues + value_issues}
        content = [{"type": "paragraph", "attrs": {"block_id": name}, "content": items}
                   for name, items in (("rem-key", key), ("rem-value", value)) if items]
        notes[identifier] = {"meta": meta, "content": content, "title": labels[identifier], "references": refs}
    if sum(len(note["references"]) for note in notes.values()) > 1000:
        raise ValueError("RemNote total reference budget exceeded")
    return (name if isinstance(name, str) and 0 < len(name.encode("utf-8")) <= 1024 else "RemNote outline"), notes


def save(call, source, key, title, attrs, content):
    request = "remnote-outline-v1-" + digest(encoded([source["sha256"], key]))
    result = call("POST", DOCUMENTS, {"create_request_id": request, "title": title,
                  "source_id": source["source_id"], "source_revision": source["sha256"],
                  "editor_json": {"type": "doc", "attrs": attrs, "content": content}})
    return {key: result[key] for key in ("document_id", "version", "content_sha256")}


def import_outline(call, path):
    with path.open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    name, notes = plan_notes(raw)
    if any(len(encoded(note)) > 384 * 1024 for note in notes.values()):
        raise ValueError("RemNote document projection exceeds the supported size")
    loaded = call("POST", "/api/v1/imports", core_client.import_request(path.name, raw))
    if loaded["sha256"] != digest(raw):
        raise ValueError("Core stored bytes that differ from RemNote rem.json")
    source = {"source_id": loaded["source_id"], "sha256": loaded["sha256"]}
    documents = {identifier: save(call, source, ["rem", identifier], note["title"],
                                 {"remnote_rem": note["meta"]}, note["content"]) for identifier, note in notes.items()}

    def ref(identifier):
        doc = documents[identifier]
        return {"kind": "document", "document_id": doc["document_id"], "version": doc["version"]}

    properties = [
        {"property_id": prop_id, "name": title, "kind": kind}
        for prop_id, title, kind in (
            ("title", "Rem", "text"), ("parent", "Parent Rem", "relation"),
            ("references", "Referenced Rem", "relation"), ("position", "Outline order", "number"),
            ("depth", "Depth", "number"),
        )
    ]
    records = []
    for identifier, note in notes.items():
        meta = note["meta"]
        parent = meta["parent"]
        records.append({"record_id": identifier, "reference": ref(identifier),
                        "values": {"title": note["title"], "parent": [ref(parent)] if parent in documents else [],
                                   "references": [ref(target) for target in note["references"] if target in documents],
                                   "position": meta["position"], "depth": meta["depth"]},
                        "source_payload": meta})
    collection = {"schema": "archeaxis.collection/v1", "properties": properties, "records": records,
                  "views": [{"view_id": "outline", "name": "Outline order", "kind": "table",
                             "sort": [{"property_id": "position", "descending": False}]}]}
    marker = {"schema": SCHEMA, "source": source, "notes": documents}
    index = save(call, source, ["index"], name, {"remnote_outline": marker, "archeaxis_collection": collection}, [])
    return {**marker, "index": index, "unbound": {identifier: note["meta"] for identifier, note in notes.items()
            if any(note["meta"][key] for key in ("unbound_parent", "unbound_children", "unbound_references",
                                                "unsupported_fragments"))}, "losses": LOSSES}


def markdown_text(text):
    escapes = {character: "\\" + character for character in r"\`*_{}[]<>#+.!|"}
    return " ".join(text.split()).translate(str.maketrans(escapes))


def markdown_outline(call, title, source, documents, notes):
    if documents.keys() != notes.keys():
        raise ValueError("saved RemNote outline index differs from its source IDs")
    lines = ["# " + markdown_text(title), ""]
    for identifier, note in notes.items():
        pinned = documents[identifier]
        route = f'{DOCUMENTS}/{quote(pinned["document_id"], safe="")}/versions/{pinned["version"]}'
        snapshot = call("GET", route)
        meta = note["meta"]
        editor = snapshot["editor_json"]
        if (snapshot["source_id"] != source["source_id"] or snapshot["source_revision"] != source["sha256"]
                or snapshot["content_sha256"] != pinned["content_sha256"] or editor["attrs"]["remnote_rem"] != meta):
            raise ValueError("saved Rem does not match its pinned source and outline snapshot")
        indent = "  " * meta["depth"]
        name = markdown_text(snapshot["title"])
        lines.append(f'{indent}- <a id="rem-{identifier}"></a> **{name}**')
        for block in editor["content"]:
            if block["attrs"]["block_id"] == "rem-value":
                value = "".join(item["text"] for item in block["content"])
                lines.append(indent + "  - " + markdown_text(value))
        links = [f'[{markdown_text(notes[target]["title"])}](#rem-{target})'
                 for target in note["references"] if target in notes]
        if links:
            lines.append(indent + "  - References: " + ", ".join(links))
    return ("\n".join(lines) + "\n").encode("utf-8")


def export_outline(call, document, kind, output):
    saved = call("GET", DOCUMENTS + "/" + quote(document, safe="") + "/versions/1")
    marker = saved["editor_json"].get("attrs", {}).get("remnote_outline", {})
    if marker.get("schema") != SCHEMA:
        raise ValueError("select the summary document of an imported RemNote outline")
    source = marker["source"]
    if source != {"source_id": saved["source_id"], "sha256": saved["source_revision"]}:
        raise ValueError("the saved RemNote index does not match its source")
    raw = original_bytes(call, source["source_id"], source["sha256"])
    name, notes = plan_notes(raw)
    if kind == "markdown":
        raw = markdown_outline(call, name, source, marker["notes"], notes)
    with output.open("xb") as stream:
        try:
            stream.write(raw)
        except BaseException:
            stream.close()
            output.unlink(missing_ok=True)
            raise
    return {"schema": SCHEMA, "document_id": document, "version": 1, "format": kind,
            "sha256": digest(raw), "rem_count": len(notes), "losses": LOSSES}


def card_editor(raw):
    if not 0 < len(raw) <= MAX_BYTES:
        raise ValueError("select RemNote text cards up to 1 MiB")
    nodes, cards = [], []
    for line in raw.decode("utf-8-sig").splitlines():
        if not line.strip():
            continue
        value = CARD_LINE.fullmatch(line.removeprefix("- "))
        if line[0].isspace() or value is None:
            raise ValueError("select flat RemNote basic flashcards, one pair per line")
        front, delimiter, back = (token.strip() for token in value.groups())
        if not front or not back or CARD_LINE.fullmatch(front) or CARD_LINE.fullmatch(back):
            raise ValueError("each RemNote card needs one direction and two text fields")
        i = len(cards) + 1
        front_id, back_id = f"card-{i}-front", f"card-{i}-back"
        cards.append({"front": front_id, "back": back_id, "direction": CARD_DIRECTIONS[delimiter],
                      "delimiter": delimiter})
        nodes += [paragraph(front_id, front), paragraph(back_id, back)]
    if not 1 <= len(cards) <= MAX_REMS:
        raise ValueError("select 1 to 100 RemNote text cards")
    editor = {"type": "doc", "attrs": {"remnote_cards": {"schema": CARD_SCHEMA, "cards": cards}}, "content": nodes}
    if len(encoded(editor)) > 768 * 1024:
        raise ValueError("RemNote flashcard projection exceeds the document limit")
    return editor


def import_cards(call, path):
    with path.open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    editor = card_editor(raw)
    source = store_source(call, path.name, raw)
    saved = save(call, source, "cards", path.stem[:120] or "RemNote cards", editor["attrs"], editor["content"])
    return {**saved, "source_id": source["source_id"], "source_revision": source["sha256"],
            "cards": len(editor["attrs"]["remnote_cards"]["cards"])}


def export_cards(call, document, version, output):
    if version < 1:
        raise ValueError("select a positive RemNote flashcard version")
    prefix = f"{DOCUMENTS}/{quote(document, safe='')}/versions/"
    base = call("GET", prefix + "1")
    marker = base["editor_json"].get("attrs", {}).get("remnote_cards", {})
    if marker.get("schema") != CARD_SCHEMA:
        raise ValueError("select an imported RemNote flashcard document")
    raw = original_bytes(call, base["source_id"], base["source_revision"])
    if card_editor(raw) != base["editor_json"]:
        raise ValueError("the original flashcard projection differs from its source")
    if version > 1:
        saved = call("GET", prefix + str(version))
        if any(saved[key] != base[key] for key in ("document_id", "source_id", "source_revision", "title")):
            raise ValueError("preserve the RemNote deck identity")
        values = {node["attrs"]["block_id"]: node["content"][0]["text"]
                  for node in saved["editor_json"]["content"]}
        raw = ("\n".join(f"{values[card['front']]} {card['delimiter']} {values[card['back']]}"
                         for card in marker["cards"]) + "\n").encode()
        if card_editor(raw) != saved["editor_json"]:
            raise ValueError("preserve the RemNote card order, directions and two plain-text fields")
    with output.open("xb") as stream:
        stream.write(raw)
    return {"version": version, "bytes": len(raw), "sha256": digest(raw)}


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    incoming = actions.add_parser("import")
    incoming.add_argument("json", type=Path)
    outgoing = actions.add_parser("export")
    outgoing.add_argument("--document", required=True, help="imported RemNote outline summary ID")
    outgoing.add_argument("--format", choices=("json", "markdown"), default="json")
    outgoing.add_argument("--output", required=True, type=Path, help="new output file")
    incoming_cards = actions.add_parser("import-cards")
    incoming_cards.add_argument("text", type=Path)
    outgoing_cards = actions.add_parser("export-cards")
    outgoing_cards.add_argument("--document", required=True)
    outgoing_cards.add_argument("--version", type=int, default=1)
    outgoing_cards.add_argument("--output", required=True, type=Path)
    args = cli.parse_args(argv)
    if not args.core:
        cli.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, route, body=None):
        status, value = core_client.call(args.core, method, route, token, body)
        if status not in (200, 201, 202):
            raise CoreError(method, route, status, value)
        return value

    try:
        if args.action == "import-cards":
            receipt = import_cards(call, args.text)
        elif args.action == "export-cards":
            receipt = export_cards(call, args.document, args.version, args.output)
        elif args.action == "import":
            receipt = import_outline(call, args.json)
        else:
            receipt = export_outline(call, args.document, args.format, args.output)
    except (OSError, ValueError, KeyError, TypeError, AttributeError, IndexError, RecursionError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(receipt, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

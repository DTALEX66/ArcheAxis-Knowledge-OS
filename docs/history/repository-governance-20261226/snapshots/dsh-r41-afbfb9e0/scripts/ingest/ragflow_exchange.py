"""Read a RAGFlow workflow canvas as a static document and return its original or JSON Canvas."""

from __future__ import annotations

import argparse
import json
from decimal import Decimal
import sys
from pathlib import Path
from urllib.parse import quote

from scripts.ingest.obsidian_vault import CoreError, DOCUMENTS, digest, original_bytes
from shared import core_client
from shared.json_canvas import validate_json_canvas

SCHEMA = "archeaxis.ragflow-workflow/v1"
MAX_BYTES = 1024 * 1024


def encoded(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()


def distinct_keys(items):
    result = dict(items)
    if len(result) != len(items):
        raise ValueError("duplicate keys in RAGFlow JSON")
    return result


def invalid_constant(value):
    raise ValueError(f"invalid JSON number {value}")


def text(value):
    if not isinstance(value, str) or not value:
        raise ValueError("expected a nonempty RAGFlow name or identifier")
    return value


def number(value):
    if type(value) not in (int, Decimal) or not -((1 << 53) - 1) <= value <= (1 << 53) - 1:
        raise ValueError("RAGFlow node position or size is invalid")
    return value


def project(raw):
    if len(raw) > MAX_BYTES:
        raise ValueError("RAGFlow file exceeds 1 MiB")
    data = json.loads(
        raw.decode("utf-8-sig"),
        object_pairs_hook=distinct_keys,
        parse_float=Decimal,
        parse_constant=invalid_constant,
    )
    dsl = data.get("dsl", data)
    graph, components = dsl["graph"], dsl["components"]
    nodes, edges = graph["nodes"], graph["edges"]
    if (
        not isinstance(components, dict)
        or not isinstance(nodes, list)
        or not 0 < len(nodes) <= 256
        or not isinstance(edges, list)
        or len(edges) > 512
    ):
        raise ValueError("unsupported RAGFlow canvas shape or size")
    title = data.get("title")
    if isinstance(title, dict):
        title = title.get("zh") or title.get("en")
    title = text(title) if title is not None else "RAGFlow workflow"
    reading, projected, native_nodes, identifiers = [], [], [], set()
    for node in nodes:
        key, kind, info = text(node["id"]), text(node["type"]), node["data"]
        if key in identifiers:
            raise ValueError("duplicate RAGFlow node ID")
        identifiers.add(key)
        label = text(info.get("name") or info.get("label") or key)
        if kind == "noteNode":
            note = info.get("form", {}).get("text", "")
            if not isinstance(note, str):
                raise ValueError("RAGFlow note content must be text")
            body = label + ("\n" + note if note else "")
        else:
            if key not in components:
                raise ValueError("RAGFlow node has no corresponding component")
            body = label + " (" + text(components[key]["obj"]["component_name"]) + ")"
        pos = node["position"]
        size = node.get("measured", {})
        width, height = (
            number(size.get("width", node.get("width", 200))),
            number(size.get("height", node.get("height", 80))),
        )
        if width <= 0 or height <= 0:
            raise ValueError("RAGFlow node size must be positive")
        projected.append(
            {
                "id": key,
                "type": "text",
                "text": body,
                "x": round(number(pos["x"])),
                "y": round(number(pos["y"])),
                "width": max(1, round(width)),
                "height": max(1, round(height)),
            }
        )
        native_nodes.append(
            {
                "id": key,
                "type": kind,
                "name": label,
                "source_position_decimal": {"x": str(pos["x"]), "y": str(pos["y"])},
                "component": components[key]["obj"]["component_name"]
                if key in components
                else None,
            }
        )
        reading.append(body)
    if not set(components).issubset(identifiers):
        raise ValueError("RAGFlow contains components absent from the drawing")
    links, native_edges = [], []
    for edge in edges:
        source, target = text(edge["source"]), text(edge["target"])
        if source not in identifiers or target not in identifiers:
            raise ValueError("RAGFlow edge references a missing node")
        links.append(
            {"id": text(edge["id"]), "fromNode": source, "toNode": target, "toEnd": "arrow"}
        )
        native_edges.append(
            {
                k: edge[k]
                for k in ("id", "source", "target", "sourceHandle", "targetHandle")
                if k in edge
            }
        )
        reading.append(source + " → " + target)
    canvas = validate_json_canvas({"nodes": projected, "edges": links})
    # The source keeps fractional geometry, native handles, all forms, prompts and settings.
    # Only literal text cards and directional edges go into the portable drawing.
    meta = {
        "schema": SCHEMA,
        "component_count": len(components),
        "node_count": len(nodes),
        "edge_count": len(edges),
        "mode": "static",
        "nodes": native_nodes,
        "edges": native_edges,
        "canvas_sha256": digest(encoded(canvas)),
    }
    editor = {
        "type": "doc",
        "attrs": {"ragflow_workflow": meta},
        "content": [
            {
                "type": "paragraph",
                "attrs": {"block_id": f"ragflow-{num}"},
                "content": [{"type": "text", "text": value}],
            }
            for num, value in enumerate(reading, 1)
        ],
    }
    if len(encoded(editor)) > 240 * 1024:
        raise ValueError("RAGFlow reading projection exceeds the document budget")
    return title, editor, canvas


def import_workflow(call, path):
    with path.open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    title, editor, _ = project(raw)
    source = call("POST", "/api/v1/imports", core_client.import_request(path.name, raw))
    checksum = digest(raw)
    if source["sha256"] != checksum:
        raise ValueError("RAGFlow source digest mismatch")
    saved = call(
        "POST",
        DOCUMENTS,
        {
            "create_request_id": "ragflow-workflow-v1-" + checksum,
            "title": title,
            "source_id": source["source_id"],
            "source_revision": checksum,
            "editor_json": editor,
        },
    )
    return {
        "source_id": source["source_id"],
        "source_revision": checksum,
        "document_id": saved["document_id"],
        "version": saved["version"],
        "content_sha256": saved["content_sha256"],
        **{
            k: v
            for k, v in editor["attrs"]["ragflow_workflow"].items()
            if k not in ("nodes", "edges")
        },
    }


def export_workflow(call, document, kind, output):
    saved = call("GET", DOCUMENTS + "/" + quote(document, safe="") + "/versions/1")
    marker = saved["editor_json"].get("attrs", {}).get("ragflow_workflow", {})
    if marker.get("schema") != SCHEMA:
        raise ValueError("select an imported RAGFlow workflow document")
    raw = original_bytes(call, saved["source_id"], saved["source_revision"])
    _, editor, canvas = project(raw)
    if saved["editor_json"] != editor:
        raise ValueError("the pinned workflow reading projection differs from its source")
    content = raw if kind == "original" else encoded(canvas)
    with output.open("xb") as stream:
        stream.write(content)
    return {
        "format": kind,
        "version": 1,
        "source_revision": saved["source_revision"],
        "sha256": digest(content),
        "bytes": len(content),
    }


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    actions.add_parser("import").add_argument("json", type=Path)
    outgoing = actions.add_parser("export")
    outgoing.add_argument("--document", required=True)
    outgoing.add_argument("--format", choices=("original", "canvas"), default="original")
    outgoing.add_argument("--output", type=Path, required=True)
    args = cli.parse_args(argv)
    if not args.core:
        cli.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, route, body=None):
        status, value = core_client.call(args.core, method, route, token, body)
        if status not in (200, 201, 202):
            raise CoreError(method, route, status, value)
        return value

    try:
        reply = (
            import_workflow(call, args.json)
            if args.action == "import"
            else export_workflow(call, args.document, args.format, args.output)
        )
    except (
        OSError,
        ValueError,
        KeyError,
        TypeError,
        AttributeError,
        RecursionError,
        OverflowError,
    ) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(reply, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""Exchange a Dify knowledge pipeline as inert YAML and a readable JSON Canvas."""

from __future__ import annotations

import argparse
from decimal import Decimal, InvalidOperation
import json
from pathlib import Path
import sys
from urllib.parse import quote

import yaml

from scripts.ingest.notion_exchange import paragraph, store_source
from scripts.ingest.obsidian_vault import CoreError, DOCUMENTS, digest, original_bytes
from shared import core_client
from shared.json_canvas import validate_json_canvas

MAX_BYTES = 1024 * 1024
SCHEMA = "archeaxis.dify-knowledge-pipeline/v1"


class PipelineLoader(yaml.BaseLoader):
    """Keep native scalar spelling and reject aliases, explicit tags and duplicate keys."""

    def compose_node(self, parent, index):
        event = self.peek_event()
        if isinstance(event, yaml.AliasEvent) or event.tag is not None:
            raise ValueError("Dify pipeline YAML aliases and explicit tags are unsupported")
        return super().compose_node(parent, index)

    def construct_mapping(self, node, deep=False):
        result = super().construct_mapping(node, deep)
        if len(result) != len(node.value):
            raise ValueError("duplicate keys in Dify pipeline YAML")
        return result


def encoded(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def text(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("expected a nonempty Dify DSL scalar")
    return value


def geometry(value):
    number = Decimal(text(value))
    if not number.is_finite() or abs(number) > (1 << 53) - 1:
        raise ValueError("Dify node geometry is outside the supported range")
    return number


def project(raw):
    if len(raw) > MAX_BYTES:
        raise ValueError("Dify knowledge pipeline exceeds 1 MiB")
    data = yaml.load(raw.decode("utf-8-sig"), Loader=PipelineLoader)
    if data["kind"] != "rag_pipeline" or data["version"] != "0.1.0":
        raise ValueError("select a Dify rag_pipeline DSL file with version 0.1.0")
    title = text(data["rag_pipeline"]["name"])
    graph = data["workflow"]["graph"]
    nodes, edges = graph["nodes"], graph["edges"]
    if not isinstance(nodes, list) or not 0 < len(nodes) <= 256 or not isinstance(edges, list) or len(edges) > 512:
        raise ValueError("unsupported Dify pipeline graph shape or size")

    blocks, cards, links, native_nodes, native_edges = [], [], [], [], []
    for i, node in enumerate(nodes, 1):
        key, info = text(node["id"]), node["data"]
        label, kind = text(info["title"]), text(info["type"])
        pos = node["position"]
        x, y = (geometry(pos[axis]) for axis in ("x", "y"))
        width, height = geometry(node.get("width", "242")), geometry(node.get("height", "80"))
        if width <= 0 or height <= 0:
            raise ValueError("Dify node size must be positive")
        body = f"{label} ({kind})"
        cards.append({"id": key, "type": "text", "text": body, "x": round(x), "y": round(y),
                      "width": max(1, round(width)), "height": max(1, round(height))})
        native_nodes.append({"id": key, "type": kind, "title": label,
                             "source_position_decimal": {axis: pos[axis] for axis in ("x", "y")}})
        blocks.append(paragraph(f"dify-node-{i}", body))

    node_ids = {node["id"] for node in native_nodes}
    for edge in edges:
        key, source, target = (text(edge[field]) for field in ("id", "source", "target"))
        if source not in node_ids or target not in node_ids:
            raise ValueError("Dify edge references an unknown node")
        links.append({"id": key, "fromNode": source, "toNode": target, "toEnd": "arrow"})
        native_edges.append({field: text(edge[field])
                             for field in ("id", "source", "target", "sourceHandle", "targetHandle")
                             if edge.get(field) not in (None, "", "null")})

    canvas = validate_json_canvas({"nodes": cards, "edges": links})
    meta = {"schema": SCHEMA, "dsl_version": data["version"], "mode": "static",
            "nodes": native_nodes, "edges": native_edges, "canvas_sha256": digest(encoded(canvas))}
    editor = {"type": "doc", "attrs": {"dify_pipeline": meta}, "content": blocks}
    if len(encoded(editor)) > 240 * 1024:
        raise ValueError("Dify pipeline reading projection exceeds the document budget")
    return title, editor, canvas


def import_pipeline(call, path):
    with path.open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    title, editor, _ = project(raw)
    source = store_source(call, path.name, raw)
    saved = call("POST", DOCUMENTS, {
        "create_request_id": "dify-knowledge-pipeline-v1-" + source["sha256"],
        "title": title,
        "source_id": source["source_id"],
        "source_revision": source["sha256"],
        "editor_json": editor,
    })
    meta = editor["attrs"]["dify_pipeline"]
    return {"document_id": saved["document_id"], "version": saved["version"],
            "content_sha256": saved["content_sha256"], "source_id": source["source_id"],
            "source_revision": source["sha256"], "dsl_version": meta["dsl_version"],
            "node_count": len(meta["nodes"]), "edge_count": len(meta["edges"]),
            "canvas_sha256": meta["canvas_sha256"]}


def export_pipeline(call, document, kind, output):
    saved = call("GET", DOCUMENTS + "/" + quote(document, safe="") + "/versions/1")
    marker = saved["editor_json"].get("attrs", {}).get("dify_pipeline", {})
    if marker.get("schema") != SCHEMA:
        raise ValueError("select an imported Dify knowledge pipeline document")
    raw = original_bytes(call, saved["source_id"], saved["source_revision"])
    _, editor, canvas = project(raw)
    if editor != saved["editor_json"]:
        raise ValueError("the pinned Dify reading projection differs from its source")
    content = raw if kind == "original" else encoded(canvas)
    with output.open("xb") as stream:
        stream.write(content)
    return {"format": kind, "version": 1, "source_revision": saved["source_revision"],
            "sha256": digest(content), "bytes": len(content)}


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    actions.add_parser("import").add_argument("yaml", type=Path)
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
        reply = (import_pipeline(call, args.yaml) if args.action == "import"
                 else export_pipeline(call, args.document, args.format, args.output))
    except (OSError, ValueError, KeyError, TypeError, AttributeError, RecursionError,
            OverflowError, InvalidOperation, yaml.YAMLError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(reply, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

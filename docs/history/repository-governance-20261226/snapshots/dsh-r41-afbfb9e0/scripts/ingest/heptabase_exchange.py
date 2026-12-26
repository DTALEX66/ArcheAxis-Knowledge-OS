"""Export a saved Heptabase public-board projection or a Markdown note card."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from urllib.parse import quote

from scripts.ingest.anytype_exchange import write_bundle
from scripts.ingest.obsidian_vault import DOCUMENTS, CoreError, _markdown, digest, original_bytes
from shared import core_client
from shared.json_canvas import validate_json_canvas

BOARD_SCHEMA = "archeaxis.heptabase-public-board-export/v1"
CARD_SCHEMA = "archeaxis.heptabase-markdown-card/v1"


def fixed_document(call, document, version):
    if version < 1:
        raise ValueError("select a positive saved document version")
    return call("GET", DOCUMENTS + "/" + quote(document, safe="") + "/versions/" + str(version))


def export_board(call, document, version, canvas_id, destination):
    """Retrieve both source bytes through the saved research version's fixed references."""
    saved = fixed_document(call, document, version)
    research = saved["editor_json"].get("attrs", {}).get("archeaxis_research", {})
    pins = [
        item["reference"] for item in research.get("materials", [])
        if item["reference"]["kind"] == "source"
    ]
    canvases = [pin for pin in pins if pin["source_id"] == canvas_id]
    if len(canvases) != 1:
        raise ValueError("select the canvas source pinned once in the saved research version")
    canvas_pin = canvases[0]
    canvas_bytes = original_bytes(call, canvas_pin["source_id"], canvas_pin["sha256"])
    canvas = validate_json_canvas(json.loads(canvas_bytes))
    observation = canvas.get("heptabase_public_observation", {})
    observed = [
        pin for pin in pins
        if pin != canvas_pin and pin["sha256"] == observation.get("published_observation_sha256")
    ]
    if len(observed) != 1:
        raise ValueError("the saved version must also pin the public Heptabase observation")
    evidence_pin = observed[0]
    evidence_bytes = original_bytes(call, evidence_pin["source_id"], evidence_pin["sha256"])
    evidence = json.loads(evidence_bytes)
    root, child = observation["root"], observation["child"]
    if evidence.get("root") != root or evidence.get("fresh_reopen", {}).get("public_url") != child:
        raise ValueError("the saved projection and public observation board identities differ")
    manifest = {
        "schema": BOARD_SCHEMA,
        "document_id": document,
        "version": version,
        "content_sha256": saved["content_sha256"],
        "board_url": root,
        "child_url": child,
        "geometry_units_per_css_px": observation["units_per_css_px"],
        "edge_origin": observation["edge_origin"],
        "members": {"board.canvas": canvas_pin, "public-observation.json": evidence_pin},
    }
    write_bundle(destination, {
        "board.canvas": canvas_bytes,
        "public-observation.json": evidence_bytes,
        "manifest.json": (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8"),
    })
    return manifest


def export_card(call, document, version, output):
    saved = fixed_document(call, document, version)
    markdown = (_markdown(saved["editor_json"]).rstrip("\n") + "\n").encode("utf-8")
    with output.open("xb") as stream:
        stream.write(markdown)
    return {
        "schema": CARD_SCHEMA, "document_id": document, "version": version,
        "content_sha256": saved["content_sha256"], "sha256": digest(markdown),
    }


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    board = actions.add_parser("export-board", help="return a pinned public projection and its observation")
    board.add_argument("--canvas-source", required=True)
    card = actions.add_parser("export-card", help="return a fixed note version for Markdown card import")
    for action in (board, card):
        action.add_argument("--document", required=True)
        action.add_argument("--version", required=True, type=int)
        action.add_argument("--output", required=True, type=Path)
    args = cli.parse_args(argv)
    if not args.core:
        cli.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, route):
        status, value = core_client.call(args.core, method, route, token)
        if status != 200:
            raise CoreError(method, route, status, value)
        return value

    try:
        if args.action == "export-board":
            result = export_board(call, args.document, args.version, args.canvas_source, args.output)
        else:
            result = export_card(call, args.document, args.version, args.output)
    except (OSError, ValueError, TypeError, KeyError, CoreError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

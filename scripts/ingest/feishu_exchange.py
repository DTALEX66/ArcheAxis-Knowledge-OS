"""Read a saved Feishu Docx v1 list-blocks response as a document without calling Feishu."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import sys
from urllib.parse import quote, unquote, urlsplit

from scripts.ingest.notion_exchange import store_source
from scripts.ingest.obsidian_vault import CoreError, DOCUMENTS, digest, original_bytes
from shared import core_client

MAX_BYTES = 1024 * 1024
SCHEMA = "archeaxis.feishu-docx-list-blocks/v1"
BLOCK_ID = re.compile(r"[A-Za-z0-9_-]{1,128}\Z")
MARKS = {"bold": "bold", "italic": "italic", "strikethrough": "strike", "underline": "underline"}


def unique_keys(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("duplicate field in Feishu JSON")
    return obj


def identifier(value):
    if not isinstance(value, str) or not BLOCK_ID.fullmatch(value):
        raise ValueError("invalid Feishu block ID")
    return value


def safe_link(raw):
    if not isinstance(raw, str) or not raw:
        return None
    try:
        url = raw if urlsplit(raw).scheme else unquote(raw, errors="strict")
        parts = urlsplit(url)
        if (parts.scheme not in ("http", "https") or not parts.hostname or parts.username is not None
                or any(c.isspace() or ord(c) < 32 or c in "<>\\\"" for c in url)):
            return None
    except ValueError:
        return None
    return url


def blocks_in_order(items):
    by_id, child_lists, parent_ids = {}, {}, {}
    for block in items:
        key = identifier(block["block_id"])
        if key in by_id:
            raise ValueError("duplicate Feishu block ID")
        if type(block["block_type"]) is not int or block["block_type"] not in (1, 2):
            raise ValueError("this profile only reads native Page (1) and Text (2) blocks")
        parent = block["parent_id"]
        if parent != "":
            identifier(parent)
        children = block.get("children", [])
        if not isinstance(children, list) or len(set(map(identifier, children))) != len(children):
            raise ValueError("invalid or duplicate Feishu child IDs")
        by_id[key], child_lists[key], parent_ids[key] = block, children.copy(), parent

    roots = [key for key, block in by_id.items() if block["block_type"] == 1]
    if len(roots) > 1 or any(parent_ids[key] != "" for key in roots):
        raise ValueError("a Feishu document can only have one root Page block")
    if any(parent == "" and key not in roots for key, parent in parent_ids.items()):
        raise ValueError("a Feishu Text block must identify its parent")
    missing_children = []
    for key, children in child_lists.items():
        for child in children:
            if child not in by_id:
                missing_children.append(child)
            elif parent_ids[child] != key:
                raise ValueError("Feishu parent and child IDs disagree")
    missing_parents, inferred_child_order = [], []
    for key, parent in parent_ids.items():
        if parent and parent not in by_id:
            missing_parents.append(parent)
        elif parent and key not in child_lists[parent]:
            inferred_child_order.append(key)
            child_lists[parent].append(key)

    order, visited = [], set()

    def walk(key, depth):
        if depth > 64 or key in visited:
            raise ValueError("invalid Feishu block hierarchy or outline depth")
        visited.add(key)
        order.append((key, depth))
        for child in child_lists[key]:
            if child in by_id:
                walk(child, depth + 1)

    for key in roots + [key for key, parent in parent_ids.items() if parent and parent not in by_id]:
        walk(key, 0)
    if len(visited) != len(items):
        raise ValueError("Feishu blocks contain a parent cycle")
    return by_id, order, {
        "root_id": roots[0] if roots else None,
        "missing_child_ids": list(dict.fromkeys(missing_children)),
        "missing_parent_ids": list(dict.fromkeys(missing_parents)),
        "inferred_child_order": inferred_child_order,
    }


def escape_markdown(value):
    escapes = str.maketrans({character: "\\" + character for character in r"\`*_[]{}()<>#+.!|~-"})
    return value.translate(escapes).replace("\n", "  \n")


def project(raw):
    if not 0 < len(raw) <= MAX_BYTES:
        raise ValueError("select a Feishu list-blocks response of at most 1 MiB")
    document = json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique_keys)
    if type(document["code"]) is not int or document["code"] != 0:
        raise ValueError("select a successful Feishu list-blocks response")
    data = document["data"]
    items, more = data["items"], data["has_more"]
    if not isinstance(items, list) or len(items) > 500 or type(more) is not bool:
        raise ValueError("invalid Feishu list-blocks page")
    token = data.get("page_token")
    if token is not None and not isinstance(token, str):
        raise ValueError("Feishu page_token must be a string")
    by_id, order, boundary = blocks_in_order(items)
    partial = (more or bool(token) or boundary["root_id"] is None
               or bool(boundary["missing_child_ids"]) or bool(boundary["missing_parent_ids"])
               or bool(boundary["inferred_child_order"]))
    metadata = {
        "schema": SCHEMA, **boundary, "has_more": more, "page_token": token,
        "completeness": "partial_response" if partial else "standalone_tree_complete",
        "native_blocks": [], "unsupported_inline_style_fields": [],
    }
    content, markdown, unsupported_styles = [], [], set()
    title = "Feishu Docx · saved block response"
    if partial:
        warning = "Partial Feishu block response. The full document may contain additional blocks."
        content.append({"type": "paragraph", "attrs": {"block_id": "feishu-page-warning"},
                        "content": [{"type": "text", "text": warning}]})
        markdown.append("> " + warning)
    for key, depth in order:
        block = by_id[key]
        is_page = block["block_type"] == 1
        value = block["page" if is_page else "text"]
        elements = value.get("elements", [])
        if not isinstance(elements, list):
            raise ValueError("Feishu text elements must be an array")
        text_nodes, display_runs, native_links = [], [], []
        for number, elem in enumerate(elements):
            if not isinstance(elem, dict) or set(elem) != {"text_run"}:
                raise ValueError("this profile only projects native text_run elements")
            run = elem["text_run"]
            text_id = run["content"]
            style = run.get("text_element_style", {})
            if not isinstance(text_id, str) or not isinstance(style, dict):
                raise ValueError("invalid Feishu text run")
            unsupported_styles.update(set(style) - set(MARKS) - {"link"})
            marks = [{"type": tiptap} for field, tiptap in MARKS.items() if style.get(field) is True]
            display = escape_markdown(text_id)
            upstream = style.get("link")
            if upstream is not None:
                native = upstream.get("url")
                decoded = safe_link(native)
                native_links.append({"run": number, "original_url": native, "projected_url": decoded})
                if decoded:
                    marks.append({"type": "link", "attrs": {"href": decoded}})
                    display = f"[{display}](<{decoded}>)"
            if text_id:
                item = {"type": "text", "text": text_id}
                if marks:
                    item["marks"] = marks
                text_nodes.append(item)
                display_runs.append(display)
        if is_page and text_nodes:
            title = "".join(node["text"] for node in text_nodes).strip()[:200] or title
        content.append({"type": "heading" if is_page else "paragraph",
                        "attrs": {"block_id": key, **({"level": 1} if is_page else {})},
                        "content": text_nodes})
        if display_runs:
            markdown.append(("# " if is_page else "") + "".join(display_runs))
        metadata["native_blocks"].append({
            "block_id": key, "block_type": block["block_type"], "parent_id": block["parent_id"],
            "children": block.get("children", []), "depth": depth, "links": native_links,
        })
    metadata["unsupported_inline_style_fields"] = sorted(unsupported_styles)
    editor = {"type": "doc", "attrs": {"feishu_docx": metadata}, "content": content}
    if len(json.dumps(editor, ensure_ascii=False).encode()) > 240 * 1024:
        raise ValueError("Feishu block response exceeds the document projection budget")
    return title, editor, ("\n\n".join(markdown) + "\n").encode()


def import_response(call, path):
    with path.open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    title, editor, _ = project(raw)
    source = store_source(call, path.name, raw)
    saved = call("POST", DOCUMENTS, {
        "create_request_id": "feishu-docx-list-page-v1-" + source["sha256"],
        "title": title, "source_id": source["source_id"], "source_revision": source["sha256"],
        "editor_json": editor,
    })
    meta = editor["attrs"]["feishu_docx"]
    return {"document_id": saved["document_id"], "version": saved["version"],
            "content_sha256": saved["content_sha256"], "source_id": source["source_id"],
            "source_revision": source["sha256"], "completeness": meta["completeness"],
            "blocks": len(meta["native_blocks"]), "has_more": meta["has_more"], "page_token": meta["page_token"]}


def export_response(call, document, version, kind, output):
    saved = call("GET", f"{DOCUMENTS}/{quote(document, safe='')}/versions/{version}")
    meta = saved["editor_json"].get("attrs", {}).get("feishu_docx", {})
    if meta.get("schema") != SCHEMA:
        raise ValueError("select a saved Feishu block response document version")
    raw = original_bytes(call, saved["source_id"], saved["source_revision"])
    _, editor, markdown = project(raw)
    if editor != saved["editor_json"]:
        raise ValueError("the selected document version differs from the original Feishu projection")
    content = raw if kind == "original" else markdown
    with output.open("xb") as stream:
        stream.write(content)
    return {"version": version, "format": kind, "source_revision": saved["source_revision"],
            "sha256": digest(content), "bytes": len(content)}


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    actions = cli.add_subparsers(dest="action", required=True)
    actions.add_parser("import").add_argument("json", type=Path)
    export = actions.add_parser("export")
    export.add_argument("--document", required=True)
    export.add_argument("--version", type=int, default=1)
    export.add_argument("--format", choices=("original", "markdown"), default="original")
    export.add_argument("--output", type=Path, required=True)
    args = cli.parse_args(argv)
    if not args.core:
        cli.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, route, body=None):
        status, value = core_client.call(args.core, method, route, token, body)
        if status not in (200, 201, 202):
            raise CoreError(method, route, status, value)
        return value

    try:
        if args.action == "import":
            result = import_response(call, args.json)
        else:
            if args.version < 1:
                raise ValueError("select a positive saved document version")
            result = export_response(call, args.document, args.version, args.format, args.output)
    except (OSError, ValueError, KeyError, TypeError, AttributeError, RecursionError) as err:
        print(str(err), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

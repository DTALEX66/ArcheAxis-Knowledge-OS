"""Exchange AFFiNE BlockSuite snapshot ZIPs and return selected plain-text revisions."""

from __future__ import annotations

import argparse
import base64
import json
import re
import stat
import sys
from copy import copy
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from urllib.parse import quote, urlsplit
from zipfile import BadZipFile, ZipFile

from scripts.ingest.obsidian_vault import DOCUMENTS, CoreError, digest, original_bytes
from shared import core_client

SCHEMA = "archeaxis.affine-blocksuite-snapshot/v1"
MARKED_TEXT = "link-italic/v1"
MAX_ARCHIVE = 4 * 1024 * 1024
MAX_EXPANDED = 8 * 1024 * 1024
MAX_MEMBER = 2 * 1024 * 1024
MAX_ENTRIES = 96
MAX_PAGES = 24
MAX_BLOCKS = 256
NATIVE_ID = re.compile(r"[A-Za-z0-9_:.-]{1,120}")
CONTENT_ADDRESS = re.compile(r"[A-Za-z0-9_-]{43}=")
LOSSES = (
    "Supports bounded AFFiNE BlockSuite document snapshot ZIPs and starter workspace ZIPs declaring version 2.",
    "Keeps native block IDs, tree order, basic text and deltas, explicit LinkedPage IDs and local assets.",
    "Canvas geometry, databases, unknown block props and unrelated members remain in the original ZIP.",
    "Original return provides the exact ZIP. A selected page revision can replace one plain paragraph.",
    "Native SQLite .affine workspaces, structural and rich-text edits and live sync are outside this profile.",
)
PROPERTIES = (
    ("page", "Native page ID", "text"),
    ("native-id", "Native block ID", "text"),
    ("flavour", "Block type", "text"),
    ("order", "Source order", "number"),
    ("parent", "Parent block", "relation"),
    ("linked-pages", "Linked pages", "relation"),
    ("assets", "Native asset references", "relation"),
)


def marked_losses():
    return LOSSES[:3] + (
        "Selected marked-text pages can return one existing text run with its link or italic mark fixed.",
        "Original return provides the exact ZIP. SQLite workspaces, unknown formatting changes and live sync are outside this profile.",
    )


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def load_object(raw):
    def object_without_duplicates(pairs):
        obj = dict(pairs)
        if len(obj) != len(pairs):
            raise ValueError("duplicate key in a BlockSuite snapshot")
        return obj

    data = json.loads(raw, object_pairs_hook=object_without_duplicates)
    if not isinstance(data, dict):
        raise ValueError("expected a BlockSuite snapshot object")
    return data


def member_data(raw):
    if not 0 < len(raw) <= MAX_ARCHIVE:
        raise ValueError("select a BlockSuite ZIP up to 4 MiB")
    with ZipFile(BytesIO(raw)) as archive:
        entries = archive.infolist()
        if not 1 <= len(entries) <= MAX_ENTRIES or sum(item.file_size for item in entries) > MAX_EXPANDED:
            raise ValueError("snapshot ZIP exceeds the file count or expanded size budget")
        names, data = set(), {}
        for item in entries:
            name = item.filename.removesuffix("/")
            if (not name or len(name.encode()) > 512 or re.search(r"[\x00-\x1f\\]", name)
                    or any(part in {"", ".", ".."} for part in name.split("/"))
                    or name.casefold() in names or item.filename != item.orig_filename
                    or item.flag_bits & 1 or stat.S_ISLNK(item.external_attr >> 16)
                    or item.file_size > MAX_MEMBER):
                raise ValueError("unsafe, ambiguous or oversized member in BlockSuite ZIP")
            names.add(name.casefold())
            if not item.is_dir():
                data[name] = archive.read(item)
    return data


def native_id(value):
    if not isinstance(value, str) or not NATIVE_ID.fullmatch(value):
        raise ValueError("invalid BlockSuite page or block ID")
    return value


def block_text(props, field):
    rich = props.get(field)
    if not isinstance(rich, dict) or rich.get("$blocksuite:internal:text$") is not True:
        return "", [], []
    delta = rich.get("delta")
    if not isinstance(delta, list) or len(delta) > 512:
        raise ValueError("unsupported BlockSuite text delta")
    text, references = [], []
    for item in delta:
        value = item.get("insert") if isinstance(item, dict) else None
        metadata = item.get("attributes", {}) if isinstance(item, dict) else None
        if not isinstance(value, str) or not isinstance(metadata, dict):
            raise ValueError("expected a BlockSuite text insert")
        text.append(value)
        reference = metadata.get("reference")
        if isinstance(reference, dict) and reference.get("type") == "LinkedPage":
            references.append(native_id(reference.get("pageId")))
    body = "".join(text)
    if len(body.encode()) > 64 * 1024:
        raise ValueError("BlockSuite text exceeds the block budget")
    return body, delta, list(dict.fromkeys(references))


def read_blocks(root, page):
    pending = [(root, None, 0, 0)]
    rows = {}
    while pending:
        block, parent, sibling, depth = pending.pop()
        if len(rows) == MAX_BLOCKS or depth > 24 or not isinstance(block, dict):
            raise ValueError("snapshot exceeds the BlockSuite block limit")
        ident = native_id(block.get("id"))
        flavour = block.get("flavour")
        revision = block.get("version")
        props = block.get("props")
        children = block.get("children")
        if (ident in rows or block.get("type") != "block" or not isinstance(flavour, str)
                or not flavour.startswith("affine:") or len(flavour) > 80
                or type(revision) is not int or revision < 1
                or not isinstance(props, dict) or not isinstance(children, list)):
            raise ValueError("invalid or repeated BlockSuite block")
        text, delta, references = block_text(props, "title" if parent is None else "text")
        asset = props.get("sourceId") if flavour in {"affine:image", "affine:attachment"} else None
        if asset is not None and (not isinstance(asset, str) or len(asset) > 160):
            raise ValueError("invalid BlockSuite asset reference")
        source_fields = {key: props[key] for key in ("type", "checked", "caption", "url")
                         if isinstance(props.get(key), (str, bool))}
        rows[ident] = {"id": ident, "anchor": "affine-" + digest(encoded([page, ident]))[:30],
                       "flavour": flavour, "version": revision, "parent": parent,
                       "sibling": sibling, "text": text, "delta": delta,
                       "references": references, "asset": asset, "fields": source_fields}
        pending.extend((item, ident, offset, depth + 1) for offset, item in reversed(list(enumerate(children))))
    return rows


def archive_plan(raw):
    data = member_data(raw)
    info = load_object(data["info.json"]) if "info.json" in data else None
    if info is not None and (info.get("type") != "info" or info.get("pageVersion") != 2
                             or info.get("workspaceVersion") != 2 or not isinstance(info.get("pages"), list)):
        raise ValueError("expected a version 2 BlockSuite workspace manifest")
    workspace = native_id(info.get("id")) if info is not None else None
    assets, pages = {}, {}
    for name, content in data.items():
        if name.startswith("assets/") and name.count("/") == 1 and content:
            asset = name.split("/")[1].rpartition(".")[0]
            if not asset or asset in assets:
                raise ValueError("invalid or ambiguous BlockSuite asset path")
            if CONTENT_ADDRESS.fullmatch(asset) and base64.urlsafe_b64encode(sha256(content).digest()).decode() != asset:
                raise ValueError("BlockSuite asset content does not match its native SHA-256 ID")
            assets[asset] = name
        elif "/" not in name and name.endswith(".snapshot.json"):
            snapshot = load_object(content)
            meta = snapshot.get("meta")
            root = snapshot.get("blocks")
            if (snapshot.get("type") != "page" or not isinstance(meta, dict)
                    or not isinstance(root, dict) or root.get("flavour") != "affine:page"):
                raise ValueError("expected a BlockSuite document snapshot with an AFFiNE root block")
            page = native_id(meta.get("id"))
            title = meta.get("title")
            if page in pages or not isinstance(title, str) or len(title.encode()) > 300:
                raise ValueError("invalid or repeated BlockSuite document")
            pages[page] = {"meta": meta, "title": title.strip() or f"AFFiNE page {page}",
                           "member": name, "blocks": read_blocks(root, page)}
    if not 1 <= len(pages) <= MAX_PAGES or sum(len(page["blocks"]) for page in pages.values()) > MAX_BLOCKS:
        raise ValueError("select a ZIP with 1 to 24 AFFiNE pages and at most 256 blocks")
    if info is not None:
        declared = [native_id(item.get("id")) for item in info["pages"] if isinstance(item, dict)]
        if len(declared) != len(info["pages"]) or set(declared) != set(pages) or len(declared) != len(pages):
            raise ValueError("BlockSuite manifest and snapshot IDs disagree")
        pages = {page: pages[page] for page in declared}
    return workspace, pages, assets, data


def store(call, name, raw):
    result = call("POST", "/api/v1/imports", core_client.import_request(name, raw))
    if result["sha256"] != digest(raw):
        raise ValueError("Core source SHA differs from the BlockSuite input")
    return {key: result[key] for key in ("source_id", "sha256")}


def save(call, archive, page, title, attrs, blocks, *, marked=False):
    identity = [archive["sha256"], page]
    if marked:
        identity.append(MARKED_TEXT)
    result = call("POST", DOCUMENTS, {
        "create_request_id": "affine-snapshot-v1-" + digest(encoded(identity)),
        "title": title, "source_id": archive["source_id"], "source_revision": archive["sha256"],
        "editor_json": {"type": "doc", "attrs": attrs, "content": blocks},
    })
    return {key: result[key] for key in ("document_id", "version", "content_sha256")}


def asset_name(member, raw):
    name = member.split("/")[1]
    if name.endswith(".blob") and raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return name[:-5] + ".png"
    return name


def marked_nodes(row):
    if row["flavour"] != "affine:paragraph" or row["fields"].get("type") not in (None, "text"):
        return None
    nodes = []
    for item in row["delta"]:
        text = item["insert"]
        if not text or any(char in text for char in "\r\n\0") or set(item) - {"insert", "attributes"}:
            return None
        attrs = item.get("attributes", {})
        node = {"type": "text", "text": text}
        if attrs == {"italic": True} and attrs["italic"] is True:
            node["marks"] = [{"type": "italic"}]
        elif set(attrs) == {"link"} and isinstance(href := attrs["link"], str):
            if any(ord(char) < 33 or char == "\\" for char in href):
                return None
            try:
                url = urlsplit(href)
            except ValueError:
                return None
            if url.scheme not in {"http", "https"} or not url.hostname or url.username is not None or url.password is not None:
                return None
            node["marks"] = [{"type": "link", "attrs": {"href": href, "target": "_blank",
                              "rel": "noopener noreferrer nofollow", "class": None, "title": None}}]
        elif attrs:
            return None
        if nodes and nodes[-1].get("marks") == node.get("marks"):
            return None  # The document editor would merge adjacent equal runs.
        nodes.append(node)
    return nodes if any(node.get("marks") for node in nodes) else None


def import_archive(call, path, *, marked=False):
    if path.suffix.lower() != ".zip":
        raise ValueError("select an AFFiNE BlockSuite ZIP")
    with path.open("rb") as stream:
        raw = stream.read(MAX_ARCHIVE + 1)
    workspace, pages, members, data = archive_plan(raw)
    archive = store(call, path.name, raw)
    use = {row["asset"].removeprefix("/") for page in pages.values() for row in page["blocks"].values()
           if row["asset"] and row["asset"].removeprefix("/") in members}
    assets = {key: store(call, asset_name(members[key], data[members[key]]), data[members[key]]) for key in sorted(use)}
    documents = {}
    for ident, page in pages.items():
        relations, blocks = [], []
        for row in page["blocks"].values():
            asset_id = (row["asset"] or "").removeprefix("/")
            metadata = {key: row[key] for key in
                        ("id", "parent", "sibling", "flavour", "version", "delta", "references", "asset", "fields")}
            metadata["unresolved_pages"] = [target for target in row["references"] if target not in pages]
            if asset_id in assets:
                metadata["asset_member"] = members[asset_id]
                relation = {"id": row["anchor"], "kind": "related", "label": members[asset_id],
                            "target": {"kind": "source", **assets[asset_id]}}
                if row["flavour"] == "affine:image":
                    relation["presentation"] = "embed"
                relations.append(relation)
            content = marked_nodes(row) if marked else None
            if content is None:
                content = [{"type": "text", "text": row["text"]}] if row["text"] else []
            blocks.append({"type": "paragraph", "attrs": {"block_id": row["anchor"], "affine_block": metadata},
                           "content": content})
        attrs = {"affine_page": {"schema": SCHEMA, "workspace_id": workspace, "member": page["member"],
                                 "meta": page["meta"], "archive": archive},
                 "archeaxis_relations": {"schema": "archeaxis.relations/v1", "relations": relations}}
        if marked:
            attrs["affine_page"]["text_profile"] = MARKED_TEXT
        documents[ident] = save(call, archive, ident, page["title"], attrs, blocks, marked=marked)

    def reference(page, block=None):
        doc = {"kind": "document", "document_id": documents[page]["document_id"], "version": 1}
        if block is not None:
            doc["block_id"] = pages[page]["blocks"][block]["anchor"]
        return doc

    records = []
    for ident, page in pages.items():
        for row in page["blocks"].values():
            asset = (row["asset"] or "").removeprefix("/")
            values = {"page": ident, "native-id": row["id"], "flavour": row["flavour"], "order": len(records),
                      "parent": [reference(ident, row["parent"])] if row["parent"] else [],
                      "linked-pages": [reference(key) for key in row["references"] if key in documents],
                      "assets": [{"kind": "source", **assets[asset]}] if asset in assets else []}
            records.append({"record_id": row["anchor"], "reference": reference(ident, row["id"]), "values": values})
    collection = {"schema": "archeaxis.collection/v1", "records": records,
                  "properties": [{"property_id": key, "name": label, "kind": kind} for key, label, kind in PROPERTIES],
                  "views": [{"view_id": "outline", "name": "BlockSuite outline", "kind": "table",
                             "sort": [{"property_id": "order", "descending": False}]}]}
    index_attrs = {
        "affine_archive": {"schema": SCHEMA, "archive": archive, "workspace_id": workspace},
        "archeaxis_collection": collection,
    }
    if marked:
        index_attrs["affine_archive"]["text_profile"] = MARKED_TEXT
    index = save(call, archive, "", "AFFiNE BlockSuite index", index_attrs, [], marked=marked)
    return {"schema": SCHEMA, "index": index, "archive": archive, "workspace_id": workspace,
            "pages": documents, "blocks": len(records), "assets": assets, "losses": marked_losses() if marked else LOSSES}


def plain_paragraph(block):
    if not isinstance(block, dict) or block.get("type") != "paragraph":
        raise ValueError("only a plain paragraph can be returned")
    content = block.get("content", [])
    if content == []:
        return ""
    if (not isinstance(content, list) or len(content) != 1 or not isinstance(content[0], dict)
            or set(content[0]) != {"type", "text"} or content[0]["type"] != "text"
            or not isinstance(content[0]["text"], str)):
        raise ValueError("only one unformatted text run can be returned")
    text = content[0]["text"]
    if "\\n" in text or "\\r" in text or "\\x00" in text or len(text.encode()) > 64 * 1024:
        raise ValueError("plain paragraph exceeds the BlockSuite text profile")
    return text


def revised_marked_run(before, after, projected):
    current = after.get("content")
    if before.get("content") != projected or not isinstance(current, list) or len(current) != len(projected):
        raise ValueError("keep the original marked text run boundaries")
    changes = [(i, new) for i, (old, new) in enumerate(zip(projected, current, strict=True)) if old != new]
    if len(changes) != 1:
        raise ValueError("change exactly one marked-paragraph text run")
    index, replacement = changes[0]
    if not isinstance(replacement, dict):
        raise ValueError("keep the selected run and its marks")
    text = replacement.get("text")
    if (not isinstance(text, str) or not text or text == projected[index]["text"]
            or any(char in text for char in "\r\n\0") or len(text.encode()) > 64 * 1024
            or replacement != {**projected[index], "text": text}):
        raise ValueError("keep the selected run and its marks")
    return index, text


def revised_page_bytes(original, revised, marker, workspace, pages, data):
    old_json, new_json = original["editor_json"], revised["editor_json"]
    old_blocks, new_blocks = old_json["content"], new_json["content"]
    if ({key: value for key, value in old_json.items() if key != "content"}
            != {key: value for key, value in new_json.items() if key != "content"}
            or len(old_blocks) != len(new_blocks) or revised["title"] != original["title"]):
        raise ValueError("page attributes, title and block order must remain unchanged")
    different = [(old, new) for old, new in zip(old_blocks, new_blocks, strict=True) if old != new]
    if len(different) != 1:
        raise ValueError("select a revision editing exactly one paragraph")
    old, new = different[0]
    if ({key: value for key, value in old.items() if key != "content"}
            != {key: value for key, value in new.items() if key != "content"}):
        raise ValueError("preserve the saved block attributes")
    page_id = marker["meta"]["id"]
    page = pages[page_id]
    if (marker["member"] != page["member"] or marker["workspace_id"] != workspace
            or marker["meta"] != page["meta"]):
        raise ValueError("saved page binding differs from the original snapshot")
    attributes = old["attrs"]
    block_id = attributes["affine_block"]["id"]
    row = page["blocks"][block_id]
    if attributes["block_id"] != row["anchor"]:
        raise ValueError("preserve the original BlockSuite block identity")
    projected = marked_nodes(row) if marker.get("text_profile") == MARKED_TEXT else None
    if projected is not None:
        slot, after = revised_marked_run(old, new, projected)
    else:
        before, after = plain_paragraph(old), plain_paragraph(new)
        if before == after:
            raise ValueError("select a plain paragraph with changed text")
        if (row["text"] != before or row["flavour"] != "affine:paragraph" or row["delta"] != [{"insert": before}]
                or row["fields"].get("type") not in (None, "text")):
            raise ValueError("source block is not a matching plain BlockSuite paragraph")
        slot = 0
    snapshot = load_object(data[page["member"]])
    pending = [snapshot["blocks"]]
    while pending:
        block = pending.pop()
        if block["id"] == block_id:
            block["props"]["text"]["delta"][slot]["insert"] = after
            return page["member"], block_id, encoded(snapshot)
        pending.extend(block["children"])
    raise ValueError("source block is missing")


def replace_page_member(raw, member, updated):
    result = BytesIO()
    with ZipFile(BytesIO(raw)) as original, ZipFile(result, "w") as returned:
        returned.comment = original.comment
        for item in original.infolist():
            entry = copy(item)
            returned.writestr(entry, updated if item.filename == member else original.read(item))
            # zipfile supplies permissions for zero attributes before writing the central directory.
            entry.external_attr = item.external_attr
    payload = result.getvalue()
    archive_plan(payload)
    return payload


def export_archive(call, document, output, version=None):
    if output.suffix.lower() != ".zip":
        raise ValueError("choose a new ZIP output")
    route = DOCUMENTS + "/" + quote(document, safe="") + "/versions/"
    doc = call("GET", route + "1")
    attrs = doc["editor_json"].get("attrs", {})
    marker = attrs.get("affine_archive") or attrs.get("affine_page", {})
    source = {"source_id": doc["source_id"], "sha256": doc["source_revision"]}
    if marker.get("schema") != SCHEMA or marker.get("archive") != source:
        raise ValueError("select an imported BlockSuite index or page")
    raw = original_bytes(call, source["source_id"], source["sha256"])
    workspace, pages, _, data = archive_plan(raw)
    change = {}
    if version is not None:
        if version < 2 or attrs.get("affine_page") is not marker:
            raise ValueError("select an imported page with a saved version at least 2")
        revised = call("GET", route + str(version))
        if (revised["document_id"] != doc["document_id"] or revised["version"] != version
                or revised["source_id"] != doc["source_id"] or revised["source_revision"] != doc["source_revision"]):
            raise ValueError("revised document must retain the same fixed source")
        member, block, updated = revised_page_bytes(doc, revised, marker, workspace, pages, data)
        raw = replace_page_member(raw, member, updated)
        change = {"revision": version, "member": member, "native_block_id": block}
    with output.open("xb") as stream:
        try:
            stream.write(raw)
        except OSError:
            stream.close()
            output.unlink(missing_ok=True)
            raise
    losses = marked_losses() if marker.get("text_profile") == MARKED_TEXT else LOSSES
    return {"schema": SCHEMA, "archive": source, "sha256": digest(raw), "losses": losses, **change}


def main(argv=None, *, session=None):
    parser = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(parser, session)
    actions = parser.add_subparsers(dest="action", required=True)
    incoming = actions.add_parser("import")
    incoming.add_argument("zip", type=Path)
    incoming.add_argument("--marked-text", action="store_true", help="project supported AFFiNE link and italic text runs")
    outgoing = actions.add_parser("export")
    outgoing.add_argument("--document", required=True, help="imported BlockSuite index or page ID")
    outgoing.add_argument("--version", type=int, help="return one text change from a saved page revision")
    outgoing.add_argument("--output", required=True, type=Path, help="new ZIP file")
    args = parser.parse_args(argv)
    if not args.core:
        parser.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, route, body=None):
        status, result = core_client.call(args.core, method, route, token, body)
        if status not in (200, 201, 202):
            raise CoreError(method, route, status, result)
        return result

    try:
        result = (import_archive(call, args.zip, marked=args.marked_text) if args.action == "import"
                  else export_archive(call, args.document, args.output, args.version))
    except (OSError, ValueError, TypeError, KeyError, BadZipFile, RecursionError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

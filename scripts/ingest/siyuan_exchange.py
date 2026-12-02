"""Save and link SiYuan documents, edit native text and export new .sy copies."""

from __future__ import annotations

import argparse
from collections import defaultdict
import json
import ntpath
import os
import re
import sys
import tempfile
from datetime import datetime
from pathlib import Path, PureWindowsPath
from urllib.parse import quote, unquote

from scripts.ingest.obsidian_vault import DOCUMENTS, CoreError, batch_members, digest, original_bytes
from shared import core_client

ID = re.compile(r"[0-9]{14}-[a-z0-9]{7}")
SHA256 = re.compile(r"[a-f0-9]{64}")
QUERY_RELATION = re.compile(rf"siyuan-query-({ID.pattern})-{ID.pattern}")
EMBED_ID = re.compile(
    rf"\s*select\s+\*\s+from\s+blocks\s+where\s+id\s*=\s*(['\"])((?-i:{ID.pattern}))\1\s*;?\s*",
    re.IGNORECASE | re.ASCII,
)
CONTAINERS = {"NodeDocument", "NodeSuperBlock", "NodeList", "NodeListItem", "NodeBlockquote",
              "NodeCallout", "NodeTabs", "NodeTabItem"}


def unique_object(pairs):
    obj = dict(pairs)
    if len(pairs) != len(obj):
        raise ValueError("duplicate JSON key in the SiYuan original")
    return obj


def native_blocks(raw):
    tree = json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique_object)
    if (not isinstance(tree, dict) or tree.get("Type") != "NodeDocument"
            or tree.get("Spec") not in ("2", "3") or not ID.fullmatch(str(tree.get("ID")))):
        raise ValueError("select a SiYuan Spec 2 or 3 document")
    leaves = {}
    seen = set()
    todo = [tree]
    while todo:
        node = todo.pop()
        if not isinstance(node, dict):
            raise ValueError("invalid SiYuan child node")
        kind = node.get("Type")
        children = node.get("Children", [])
        if not isinstance(children, list):
            raise ValueError("invalid SiYuan child list")
        ident = node.get("ID")
        if ident is not None:
            props = node.get("Properties", {})
            if (not isinstance(props, dict) or not isinstance(ident, str)
                    or ident in seen or props.get("id", ident) != ident):
                raise ValueError("inconsistent or duplicate native block identity")
            seen.add(ident)
        if kind in CONTAINERS:
            todo.extend(reversed(children))
        elif kind in ("NodeHeading", "NodeParagraph") and ID.fullmatch(str(ident)) and len(children) == 1:
            leaf = children[0]
            if (isinstance(leaf, dict) and leaf.get("Type") == "NodeText" and not leaf.get("Children")
                    and isinstance(leaf.get("Data"), str)):
                leaves[ident] = leaf
    return tree, leaves


def string_fields(value):
    """Yield string tokens in source order, including object keys."""
    if isinstance(value, dict):
        for key, child in value.items():
            yield key, None
            if isinstance(child, str):
                yield child, (id(value), key)
            else:
                yield from string_fields(child)
    elif isinstance(value, list):
        for item in value:
            yield from string_fields(item)
    elif isinstance(value, str):
        yield value, None


def affected_blocks(tree, edits):
    """Collect edited nodes, their block ancestors and enclosing heading sections."""
    affected = {}

    def visit(node, ancestors):
        if node.get("ID") in edits:
            for item in (*ancestors, node):
                affected[item["ID"]] = item
        if node.get("Type") not in CONTAINERS:
            return
        headings = []
        for child in node.get("Children", []):
            if child.get("Type") == "NodeHeading":
                level = child.get("HeadingLevel")
                if type(level) is not int or not 1 <= level <= 6:
                    raise ValueError("invalid native heading level")
                while headings and headings[-1]["HeadingLevel"] >= level:
                    headings.pop()
                visit(child, (*ancestors, node, *headings))
                headings.append(child)
            else:
                visit(child, (*ancestors, node, *headings))

    visit(tree, ())
    return affected.values()


def timestamp_changes(tree, edits):
    stamp = datetime.now().strftime("%Y%m%d%H%M%S")
    changes = {}
    for node in affected_blocks(tree, edits):
        props = node.get("Properties", {})
        previous = props.get("updated")
        if not isinstance(previous, str) or not re.fullmatch(r"[0-9]{14}", previous):
            raise ValueError(f"native block {node['ID']} lacks a supported updated timestamp")
        changes[id(props), "updated"] = max(stamp, previous, node["ID"][:14])
    return changes


def render(raw, tree, leaves, edits):
    if not edits:
        return raw
    # Change only the supported string tokens, preserving numeric spellings,
    # whitespace and unknown metadata. New SiYuan writes use UTF-8 without a BOM.
    replacements = {(id(leaves[key]), "Data"): text for key, text in edits.items()}
    replacements.update(timestamp_changes(tree, edits))
    source = raw.decode("utf-8-sig")
    cursor = copied = 0
    parts = []
    decoder = json.JSONDecoder()
    for expected, leaf in string_fields(tree):
        start = source.index('"', cursor)
        actual, cursor = decoder.raw_decode(source, start)
        if actual != expected:
            raise ValueError("could not locate the native JSON string")
        if leaf in replacements:
            parts.extend((source[copied:start], json.dumps(replacements.pop(leaf), ensure_ascii=False)))
            copied = cursor
    if replacements:
        raise ValueError("could not locate a selected native text node")
    parts.append(source[copied:])
    return "".join(parts).encode("utf-8")


def load_conversion(call, job_id):
    job_path = "/api/v1/jobs/" + quote(job_id, safe="")
    job = call("GET", job_path)
    if job["state"] != "succeeded":
        raise ValueError("select a completed SiYuan text conversion")
    source = job["input_ref"]
    transform = call("GET", "/api/v1/sources/" + quote(source, safe="") + "/jobs/" + quote(job_id, safe="") + "/transform")
    output = call("GET", job_path + "/outputs/loss_report")
    if digest(output["content"].encode()) != output["metadata"]["sha256"] or transform["source_id"] != source:
        raise ValueError("incomplete conversion receipt")
    facts = json.loads(output["content"])["params"]["format"]
    if facts.get("format") != "siyuan" or facts.get("parsed") is not True:
        raise ValueError("select a completed SiYuan text conversion")
    revision = transform["raw_sha256"]
    tree, _ = native_blocks(original_bytes(call, source, revision))
    if tree["ID"] != facts["document_id"] or tree["Spec"] != facts["spec"]:
        raise ValueError("conversion belongs to a different native document")
    text = transform["content"]
    blocks = []
    for fact in facts["blocks"]:
        if "char_start" not in fact:
            continue
        start, stop = fact["char_start"], fact["char_end"]
        if not 0 <= start < stop <= len(text):
            raise ValueError("incomplete converted text for a native block")
        attrs = {"block_id": fact["id"]}
        kind = "paragraph"
        if fact["node_type"] == "NodeHeading":
            kind, attrs["level"] = "heading", fact["heading_level"]
        blocks.append({"type": kind, "attrs": attrs, "content": [{"type": "text", "text": text[start:stop]}]})
    return {"create_request_id": "siyuan-" + revision, "source_id": source, "source_revision": revision,
            "title": tree["Properties"]["title"], "editor_json": {"type": "doc", "content": blocks}}, facts, tree


def save_conversion(call, job_id):
    payload, _, _ = load_conversion(call, job_id)
    doc = call("POST", DOCUMENTS, payload)
    return {"document_id": doc["document_id"], "version": doc["version"], "source_id": payload["source_id"]}


def bind_initial_references(call, first, relations):
    route = DOCUMENTS + "/" + quote(first["document_id"], safe="")
    original = first["editor_json"]
    bundle = {"schema": "archeaxis.relations/v1", "relations": relations}
    editor = {**original, "attrs": {**original.get("attrs", {}), "archeaxis_relations": bundle}}
    if len(json.dumps(editor, ensure_ascii=False, separators=(",", ":")).encode("utf-8")) > 1024 * 1024:
        return "editor_limit"
    current = call("GET", route)
    if current["version"] == 1:
        try:
            current = call("PUT", route + "/draft", {"expected_version": 1, "editor_json": editor})
        except CoreError as exc:
            if exc.status != 409:
                raise
            current = call("GET", route)
    projected = call("GET", route + "/versions/2") if current["version"] > 2 else current
    if projected["version"] != 2 or projected["editor_json"] != editor:
        return "document_edited_before_reference_binding"
    return None


def native_embeds(tree, blocks):
    """Translate the native single-ID embed form without executing its query."""
    ids = {block["id"] for block in blocks if block["node_type"] == "NodeBlockQueryEmbed"}
    pending = [tree] if ids else []
    while pending:
        node = pending.pop()
        ident = node.get("ID")
        children = node.get("Children", [])
        if ident in ids and node.get("Type") == "NodeBlockQueryEmbed":
            scripts = [child.get("Data") for child in children if child.get("Type") == "NodeBlockQueryEmbedScript"]
            script = scripts[0] if len(scripts) == 1 and isinstance(scripts[0], str) else None
            match = EMBED_ID.fullmatch(script) if script is not None else None
            yield ident, match[2] if match else None, digest(script.encode("utf-8")) if script is not None else None
            ids.remove(ident)
        elif node.get("Type") in CONTAINERS:
            pending.extend(reversed(children))
    for missing in sorted(ids):
        yield missing, None, None


def read_embed_results(path):
    with path.open("rb") as stream:
        raw = stream.read(256 * 1024 + 1)
    if len(raw) > 256 * 1024:
        raise ValueError("SiYuan embed result file exceeds 256 KiB")
    receipt = json.loads(raw, object_pairs_hook=unique_object)
    if not isinstance(receipt, dict) or receipt.get("schema") != "archeaxis.siyuan-embed-results/v1":
        raise ValueError("expected a SiYuan embed result file")
    runtime, captures = receipt.get("runtime_version"), receipt.get("captures")
    if (not isinstance(runtime, str) or not 1 <= len(runtime.strip()) <= 120
            or not isinstance(captures, list) or not 1 <= len(captures) <= 256):
        raise ValueError("invalid SiYuan runtime version or embed capture count")
    indexed = {}
    for row in captures:
        if not isinstance(row, dict):
            raise ValueError("invalid SiYuan embed capture")
        source, block, query, targets = (row.get(key) for key in ("source_sha256", "block_id", "query_sha256", "block_ids"))
        if (not isinstance(source, str) or not SHA256.fullmatch(source) or not isinstance(query, str)
                or not SHA256.fullmatch(query) or not isinstance(block, str) or not ID.fullmatch(block)
                or not isinstance(targets, list) or len(targets) > 256
                or not all(isinstance(item, str) and ID.fullmatch(item) for item in targets)
                or len(set(targets)) != len(targets) or (source, block) in indexed):
            raise ValueError("invalid or duplicate SiYuan embed capture identity")
        indexed[source, block] = (query, targets)
    return runtime, indexed


def sync_query_embeds(call, first, captures):
    """Replace only the result rows belonging to explicitly refreshed embed nodes."""
    route = DOCUMENTS + "/" + quote(first["document_id"], safe="")
    current = call("GET", route)
    editor = current["editor_json"]
    attrs = editor.get("attrs", {})
    bundle = attrs.get("archeaxis_relations", {"schema": "archeaxis.relations/v1", "relations": []})
    existing = bundle["relations"]
    pending = dict(captures)
    replacement = []
    for row in existing:
        match = QUERY_RELATION.fullmatch(row["id"])
        if match and match[1] in captures:
            replacement.extend(pending.pop(match[1], ()))
        else:
            replacement.append(row)
    for rows in pending.values():
        replacement.extend(rows)
    if replacement == existing:
        return current["version"], None
    if len(replacement) > 256:
        return current["version"], "relation_limit"
    updated = {**editor, "attrs": {**attrs, "archeaxis_relations": {**bundle, "relations": replacement}}}
    if len(json.dumps(updated, ensure_ascii=False, separators=(",", ":")).encode("utf-8")) > 1024 * 1024:
        return current["version"], "editor_limit"
    try:
        saved = call("PUT", route + "/draft", {"expected_version": current["version"], "editor_json": updated})
    except CoreError as exc:
        if exc.status != 409:
            raise
        return current["version"], "document_changed_during_embed_binding"
    return saved["version"], None


def bind_embeds(call, first, embeds):
    route = DOCUMENTS + "/" + quote(first["document_id"], safe="")
    current = call("GET", route)
    editor = current["editor_json"]
    attrs = editor.get("attrs", {})
    bundle = attrs.get("archeaxis_relations", {"schema": "archeaxis.relations/v1", "relations": []})
    saved = {row["id"]: row for row in bundle["relations"]}
    additions = []
    rejected = {}
    for row in embeds:
        ident = row["id"]
        if ident in saved:
            if saved[ident] != row:
                rejected[ident] = "embed_relation_changed"
        elif len(saved) + len(additions) == 256:
            rejected[ident] = "relation_limit"
        else:
            additions.append(row)
    if not additions:
        return current["version"], rejected

    replacement = {**bundle, "relations": [*bundle["relations"], *additions]}
    updated = {**editor, "attrs": {**attrs, "archeaxis_relations": replacement}}
    if len(json.dumps(updated, ensure_ascii=False, separators=(",", ":")).encode("utf-8")) > 1024 * 1024:
        return current["version"], {**rejected, **dict.fromkeys((row["id"] for row in additions), "editor_limit")}
    try:
        current = call("PUT", route + "/draft", {"expected_version": current["version"], "editor_json": updated})
    except CoreError as exc:
        if exc.status != 409:
            raise
        current = call("GET", route)
        persisted = current["editor_json"].get("attrs", {}).get("archeaxis_relations", {}).get("relations", [])
        rejected.update((row["id"], "document_changed_during_embed_binding") for row in additions if row not in persisted)
    return current["version"], rejected


def save_batch_references(call, batch_id, job_ids, embed_results=None):
    _, workspace, members = batch_members(call, batch_id)
    selected = set(job_ids)
    notes = [member for member in members if member["job_id"] in selected
             and member["relative_path"].endswith(".sy")]
    if len(notes) != len(job_ids) or {note["job_id"] for note in notes} != selected:
        raise ValueError("select distinct SiYuan conversion jobs from this batch")

    sources = []
    for note in notes:
        payload, facts, tree = load_conversion(call, note["job_id"])
        if (payload["source_id"], payload["source_revision"]) != (note["source_id"], note["source_revision"]):
            raise ValueError("the SiYuan conversion differs from the selected batch revision")
        sources.append((note, payload, facts, list(native_embeds(tree, facts["blocks"]))))
    runtime, captures = read_embed_results(embed_results) if embed_results is not None else (None, {})
    available = {(payload["source_revision"], source): query for _, payload, _, embeds in sources
                 for source, target, query in embeds if target is None and query is not None}
    if any(available.get(key) != query for key, (query, _) in captures.items()):
        raise ValueError("SiYuan embed capture differs from the exact selected original or query")

    targets = defaultdict(list)
    documents = []
    for note, payload, facts, embeds in sources:
        first = call("POST", DOCUMENTS, payload)
        if first["version"] != 1 or (first["source_id"], first["source_revision"]) != (
                payload["source_id"], payload["source_revision"]):
            raise ValueError("the Core did not return the initial SiYuan source projection")
        projected = {node["attrs"]["block_id"] for node in first["editor_json"]["content"]}
        documents.append((note, facts, first, projected, embeds))
        for fact in facts["blocks"]:
            block_id = fact["id"]
            targets[block_id].append(first["document_id"] if block_id in projected else None)

    bound, omissions, result = [], [], []
    embed_bound, embed_omissions, captured = [], [], []
    for note, facts, first, projected, embeds in documents:
        doc = {"job_id": note["job_id"], "path": note["relative_path"], "native_id": facts["document_id"],
               "document_id": first["document_id"], "version": 1, "source_id": first["source_id"]}
        result.append(doc)
        relations = []
        references = dict.fromkeys((ref["source_block_id"], ref["target_block_id"])
                                   for ref in facts["block_references"])
        for source, target in references:
            matches = targets[target]
            if source not in projected:
                reason = "source_block_not_projected"
            elif len(matches) != 1:
                reason = "target_ambiguous" if matches else "target_absent"
            elif matches[0] is None:
                reason = "target_block_not_projected"
            elif len(relations) == 256:
                reason = "relation_limit"
            else:
                relations.append({"id": f"siyuan-{source}-{target}", "kind": "related",
                                  "label": f"SiYuan {source} → {target}",
                                  "target": {"kind": "document", "document_id": matches[0],
                                             "version": 1, "block_id": target}})
                continue
            omissions.append({"path": doc["path"], "source_block_id": source, "target_block_id": target,
                              "reason": reason})
        if relations:
            reason = bind_initial_references(call, first, relations)
            if reason:
                omissions.append({"path": doc["path"], "reason": reason})
            else:
                bound.append({"document_id": doc["document_id"], "version": 2, "relations": len(relations)})
        embed_rows = {}
        query_groups, query_receipts = {}, {}
        for source, target, query in embeds:
            capture = captures.get((first["source_revision"], source))
            if capture is not None:
                result_ids = capture[1]
                missing = [item for item in result_ids if len(targets.get(item, [])) != 1 or targets[item][0] is None]
                query_receipts[source] = {"path": doc["path"], "source_sha256": first["source_revision"],
                                          "block_id": source, "query_sha256": query, "block_ids": result_ids}
                if missing:
                    query_receipts[source].update(status="unresolved", reason="capture_targets_incomplete", missing=missing)
                else:
                    query_groups[source] = [
                        {"id": f"siyuan-query-{source}-{item}", "kind": "related", "presentation": "embed",
                         "label": f"思源查询嵌入 {source} → {item}", "target": {"kind": "document",
                         "document_id": targets[item][0], "version": 1, "block_id": item}}
                        for item in result_ids]
                continue
            matches = targets.get(target, [])
            record = {"path": doc["path"], "source_block_id": source, "target_block_id": target}
            if target is None:
                reason = "query_not_supported"
            elif len(matches) != 1:
                reason = "target_ambiguous" if matches else "target_absent"
            elif matches[0] is None:
                reason = "target_block_not_projected"
            else:
                ident = f"siyuan-embed-{source}-{target}"
                row = {"id": ident, "kind": "related", "presentation": "embed",
                       "label": f"思源嵌入 {source} → {target}",
                       "target": {"kind": "document", "document_id": matches[0], "version": 1, "block_id": target}}
                embed_rows[ident] = row, record
                continue
            embed_omissions.append({**record, "reason": reason})
        if embed_rows:
            version, rejected = bind_embeds(call, first, [row for row, _ in embed_rows.values()])
            embed_omissions.extend({**embed_rows[ident][1], "reason": reason} for ident, reason in rejected.items())
            if count := len(embed_rows) - len(rejected):
                embed_bound.append({"document_id": doc["document_id"], "version": version, "relations": count})
        if query_groups:
            version, reason = sync_query_embeds(call, first, query_groups)
            for source in query_groups:
                if reason:
                    query_receipts[source].update(status="unresolved", reason=reason)
                else:
                    query_receipts[source].update(status="bound", version=version)
        captured.extend(query_receipts.values())
    embeds = {"bound": embed_bound, "omissions": embed_omissions}
    if runtime is not None:
        embeds["external_results"] = {"runtime_version": runtime, "captures": captured}
    return {"workspace_id": workspace, "batch_id": batch_id, "documents": result,
            "block_references": {"bound": bound, "omissions": omissions}, "block_embeds": embeds}


def mapped_blocks(first, current, leaves):
    baseline = first["editor_json"]["content"]
    nodes = current["editor_json"]["content"]
    if len(baseline) != len(nodes):
        raise ValueError("added or removed document blocks cannot be written to the native copy")
    mapped = {}
    for before, after in zip(baseline, nodes, strict=True):
        key = before.get("attrs", {}).get("block_id")
        leaf = leaves.get(key)
        if (leaf is None or before.get("content") != [{"type": "text", "text": leaf["Data"]}]
                or before.get("type") not in ("heading", "paragraph")):
            if before != after:
                raise ValueError("a changed block cannot be represented as a native plain-text edit")
            continue
        content = after.get("content", [])
        if (len(content) != 1 or not isinstance(content[0], dict) or set(content[0]) != {"type", "text"}
                or content[0]["type"] != "text" or not isinstance(content[0]["text"], str)
                or {**after, "content": before["content"]} != before or key in mapped):
            raise ValueError("edited block structure or identity differs from its original projection")
        mapped[key] = content[0]
    return mapped


def publish_copy(output, data):
    if output.suffix.lower() != ".sy":
        raise ValueError("choose a new .sy output file")
    with tempfile.TemporaryDirectory(prefix=".aaos-siyuan-", dir=output.parent) as folder:
        temp = Path(folder) / "copy.sy"
        temp.write_bytes(data)
        if os.name == "nt":
            temp.rename(output)  # Windows rename fails when the destination exists.
        else:
            os.link(temp, output)


def member_parts(name):
    parts = name.split("/")
    reserved = getattr(ntpath, "isreserved", lambda s: PureWindowsPath(s).is_reserved())
    if any(not part or part.endswith((".", " ")) or reserved(part)
           or re.search(r'[\x00-\x1f<>:"|?*\\]', part) for part in parts):
        raise ValueError(f"unsafe batch member path: {name}")
    return parts


def export_folder(call, args, doc, native_id, data):
    if os.path.lexists(args.output):
        raise FileExistsError(f"choose a new output directory: {args.output}")
    route, workspace, members = batch_members(call, args.batch)
    notes = [m for m in members if m["source_id"] == doc["source_id"]
             and m["source_revision"] == doc["source_revision"] and m["relative_path"].endswith(".sy")]
    if len(notes) != 1:
        raise ValueError("the batch must contain exactly one matching SiYuan source revision")
    note = notes[0]
    note_parts = member_parts(note["relative_path"])
    if note_parts[-1] != native_id + ".sy":
        raise ValueError("the batch filename differs from the native document ID")
    job = note["job_id"]
    if not job:
        raise ValueError("the selected batch note requires a completed SiYuan conversion")
    report = call("GET", "/api/v1/jobs/" + quote(job, safe="") + "/outputs/loss_report")
    loss_sha = digest(report["content"].encode())
    facts = json.loads(report["content"])["params"]["format"]
    if (loss_sha != report["metadata"]["sha256"] or facts["format"] != "siyuan"
            or facts["parsed"] is not True or facts["document_id"] != native_id):
        raise ValueError("batch conversion differs from the native note")
    omitted = facts["omitted_subtrees"]
    # Read the root even for a note without links so Core verifies the conversion and source binding.
    by_block = {native_id: []}
    for link in facts["attachment_paths"]:
        by_block.setdefault(link["source_block_id"], []).append(link["relative_path"])
    by_ordinal = {m["ordinal"]: m for m in members}
    assets = {}
    for block, paths in by_block.items():
        projection = call("GET", f"{route}/members/{note['ordinal']}/siyuan-blocks/{quote(block, safe='')}/assets")
        if (projection["native_source_block"] != {"source_id": doc["source_id"], "sha256": doc["source_revision"], "block_id": block}
                or projection["conversion"]["loss_sha256"] != loss_sha or projection["conversion"]["job_id"] != job
                or [a["relative_path"] for a in projection["assets"]] != paths):
            raise ValueError("batch attachment projection differs from its conversion")
        for asset in projection["assets"]:
            path = asset["relative_path"]
            if asset["status"] != "resolved_reference":
                raise ValueError(f"unresolved attachment in block {block}: {path} ({asset['reason']})")
            target = by_ordinal[asset["target_ordinal"]]
            name = target["relative_path"]
            if (member_parts(name)[0] != "assets" or unquote(path, errors="strict") != name
                    or asset["target"] != {"kind": "source", "source_id": target["source_id"], "sha256": target["source_revision"]}
                    or (name in assets and assets[name] != target)):
                raise ValueError(f"attachment identity conflict for {path}")
            assets[name] = target

    with tempfile.TemporaryDirectory(prefix=".aaos-siyuan-", dir=args.output.parent) as temp:
        folder = Path(temp) / "notebook"
        target = folder.joinpath(*note_parts)
        target.parent.mkdir(parents=True)
        target.write_bytes(data)
        for name, member in assets.items():
            raw = original_bytes(call, member["source_id"], member["source_revision"])
            if len(raw) != member["byte_length"]:
                raise ValueError(f"attachment length differs from its manifest: {name}")
            target = folder.joinpath(*member_parts(name))
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as stream:
                stream.write(raw)
        if os.name == "nt":
            folder.rename(args.output)
        else:
            # POSIX rename can replace an existing empty directory. Reserve the new name exclusively.
            args.output.mkdir()
            try:
                folder.rename(args.output)
            except OSError:
                args.output.rmdir()
                raise
    return {"workspace_id": workspace, "batch_id": args.batch, "note_path": note["relative_path"],
            "assets": [{"path": name, "sha256": m["source_revision"], "bytes": m["byte_length"]}
                       for name, m in assets.items()], "omitted_subtrees": omitted}


def exchange(call, args):
    if args.action == "save":
        return save_conversion(call, args.job_id)
    if args.action == "save-batch-references":
        return save_batch_references(call, args.batch, args.job_ids, getattr(args, "embed_results", None))
    route = DOCUMENTS + "/" + quote(args.document, safe="")
    first = call("GET", route + "/versions/1")
    version = getattr(args, "version", None)
    if version is not None and version < 1:
        raise ValueError("select a positive SiYuan document version")
    doc = call("GET", route + f"/versions/{version}" if version is not None else route)
    if (first["document_id"] != doc["document_id"]
            or not first["source_id"] or first["source_id"] != doc["source_id"]
            or first["source_revision"] != doc["source_revision"]):
        raise ValueError("document requires a fixed SiYuan source revision")
    raw = original_bytes(call, doc["source_id"], doc["source_revision"])
    tree, leaves = native_blocks(raw)
    mapped = mapped_blocks(first, doc, leaves)
    result = {"document_id": doc["document_id"], "source_revision": doc["source_revision"], "version": doc["version"]}
    if args.action == "blocks":
        return {**result, "blocks": [{"block_id": key, "text": val["text"]} for key, val in mapped.items()]}
    if args.action == "block":
        node = mapped.get(args.block_id)
        if node is None:
            raise ValueError("select a native block listed by the blocks command")
        if args.text is not None and args.text != node["text"]:
            if not args.text.strip() or any(ch in args.text for ch in "\r\n\x00"):
                raise ValueError("provide one nonempty line of plain text")
            timestamp_changes(tree, {args.block_id})
            node["text"] = args.text
            saved = call("PUT", route + "/draft", {"expected_version": doc["version"], "editor_json": doc["editor_json"]})
            result["version"] = saved["version"]
        return {**result, "block_id": args.block_id, "text": node["text"]}
    if args.action == "export" and args.output.name != tree["ID"] + ".sy":
        raise ValueError(f"choose a new directory with the native filename {tree['ID']}.sy")
    edits = {key: val["text"] for key, val in mapped.items() if val["text"] != leaves[key]["Data"]}
    data = render(raw, tree, leaves, edits)
    if args.action == "export-folder":
        exported = export_folder(call, args, doc, tree["ID"], data)
        return {**result, **exported, "output": str(args.output), "sha256": digest(data), "edited_blocks": list(edits)}
    publish_copy(args.output, data)
    return {**result, "output": str(args.output), "sha256": digest(data), "edited_blocks": list(edits),
            "scope": "Native text only. Asset paths stay in the note. Attachment files and AAOS metadata are not exported."}


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    commands = cli.add_subparsers(dest="action", required=True)
    commands.add_parser("save", help="save the projection of an existing .sy text conversion").add_argument("job_id")
    references = commands.add_parser("save-batch-references", help="save notes and pin their native block references")
    references.add_argument("batch", help="existing folder import batch")
    references.add_argument("job_ids", nargs="+", metavar="JOB_ID", help="completed .sy conversion jobs in this batch")
    references.add_argument("--embed-results", type=Path, help="explicit snapshot of results observed in SiYuan")
    blocks = commands.add_parser("blocks", help="list mapped, editable native blocks")
    block = commands.add_parser("block", help="read a native block or update its plain text")
    export = commands.add_parser("export", help="write a native copy to a new file")
    folder = commands.add_parser("export-folder", help="write the note and its recorded assets under a new folder")
    folder.add_argument("--batch", required=True, help="folder import batch containing this note and its assets")
    for sub in (blocks, block, export, folder):
        sub.add_argument("--document", required=True)
    block.add_argument("block_id")
    block.add_argument("--text")
    for outgoing in (export, folder):
        outgoing.add_argument("--version", type=int, help="saved document version (default: latest)")
        outgoing.add_argument("--output", type=Path, required=True)
    args = cli.parse_args(argv)
    if not args.core:
        cli.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, path, body=None):
        status, result = core_client.call(args.core, method, path, token, body)
        if status not in (200, 201, 202):
            raise CoreError(method, path, status, result)
        return result

    try:
        print(json.dumps(exchange(call, args), ensure_ascii=False, indent=2))
    except (ValueError, OSError, KeyError, RecursionError) as exc:
        print(str(exc), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

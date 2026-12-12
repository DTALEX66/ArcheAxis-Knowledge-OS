"""Exchange changed Vault files with the same Core documents across local sync runs."""

from __future__ import annotations

import base64
import json
import os
import shutil
import tempfile
from collections import Counter
from contextlib import contextmanager, suppress
from difflib import SequenceMatcher
from pathlib import Path, PurePosixPath
from unicodedata import category
from urllib.parse import quote

from scripts.ingest import obsidian_vault as vault
from scripts.ingest.directory_batch import EXCLUDED_DIRS, iter_files, sha256_of, source_folder
from scripts.runtime.dev import safe_path

SCHEMA = "archeaxis.vault-sync/v1"
EXPORT_SCHEMA = "archeaxis.vault-sync-export/v1"
FILE_LIMIT = 64 * 1024 * 1024


class UnprovedVaultMove(ValueError):
    """A connected note cannot change its link context without a path witness."""


def member_path(root, name):
    parts = name.split("/")
    if (not name or ":" in name or "\\" in name or any(not p or p.startswith(".") or p.casefold() in EXCLUDED_DIRS
                                                        or any(ord(c) < 32 for c in p) for p in parts)):
        raise ValueError(f"invalid Vault file path: {name}")
    return safe_path(root.joinpath(*parts))


def write_json(path, value):
    data = json.dumps(value, ensure_ascii=False, indent=2).encode()
    if path.is_file() and path.read_bytes() == data:
        return
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        temp = Path(stream.name)
        try:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        except BaseException:
            stream.close()
            temp.unlink(missing_ok=True)
            raise
    try:
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


@contextmanager
def connection_lock(directory):
    # A crashed process releases the OS lock. The same lock covers all receipts for this Vault.
    with safe_path(directory / "sync.lock").open("a+b") as lock:
        if os.name == "nt":
            import msvcrt

            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def source(call, batch, name, data):
    result = call("POST", "/api/v1/imports", {"name": name, "origin_kind": "path",
                  "origin_ref": "vault/" + batch + "/" + quote(name), "origin_name": name,
                  "content_base64": base64.b64encode(data).decode("ascii")})
    if result["sha256"] != vault.digest(data):
        raise ValueError(f"Core stored a different file for {name}")
    return {"source_id": result["source_id"], "sha256": result["sha256"]}


def install_if_absent(staged, target):
    # Both operations publish the complete file without replacing a name another writer just created.
    if os.name == "nt":
        staged.rename(target)
    else:
        os.link(staged, target)


def finish_write(call, root, directory, batch):
    """Finish a journaled write. Capture a racing writer's displaced bytes before clearing the journal."""
    journal = directory / "pending.json"
    op = json.loads(journal.read_text(encoding="utf8"))
    target = member_path(root, op["path"])
    old, new = safe_path(directory / "previous"), safe_path(directory / "next")
    expected, wanted = op["previous"], op["next"]
    if not old.exists() and expected is not None and target.is_file() and sha256_of(target) == expected:
        target.rename(old)
    displaced = None
    if old.is_file() and sha256_of(old) != expected:
        displaced = source(call, batch, op["path"], old.read_bytes())
        if not target.exists():
            with suppress(FileExistsError):
                install_if_absent(old, target)
    elif (old.is_file() or expected is None) and not target.exists():
        if not new.is_file() or sha256_of(new) != wanted:
            raise ValueError(f"incomplete pending Vault write: {op['path']}")
        with suppress(FileExistsError):
            install_if_absent(new, target)
    installed = target.is_file() and sha256_of(target) == wanted
    # A present previous file is either the already-preserved common revision or the captured racing revision.
    old.unlink(missing_ok=True)
    new.unlink(missing_ok=True)
    journal.unlink()
    return {"path": op["path"], "installed": installed, "intervening_source": displaced}


def push(call, root, directory, batch, name, expected, data):
    target = member_path(root, name)
    target.parent.mkdir(parents=True, exist_ok=True)
    staged = safe_path(directory / "next")
    with staged.open("wb") as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())
    if target.is_file():
        shutil.copymode(target, staged)
    write_json(directory / "pending.json", {"path": name, "previous": expected, "next": vault.digest(data)})
    return finish_write(call, root, directory, batch)


def document_summaries(call, ids):
    needed = set(ids)
    result = {}
    route = vault.DOCUMENTS
    while needed:
        page = call("GET", route)
        for doc in page["documents"]:
            if doc["document_id"] in needed:
                result[doc["document_id"]] = doc
                needed.remove(doc["document_id"])
        if not page["next_cursor"]:
            break
        route = vault.DOCUMENTS + "?cursor=" + quote(page["next_cursor"], safe="")
    if needed:
        raise ValueError("a synchronized document is absent from this Core workspace")
    return result


def verified_baseline(call, name, row, document_sha=None):
    if row["doc"]:
        route = vault.DOCUMENTS + "/" + quote(row["doc"], safe="") + f"/versions/{row['version']}"
        doc = call("GET", route)
        if document_sha is not None and doc["content_sha256"] != document_sha:
            raise ValueError(f"exported document version differs for {name}")
        raw = rendered(call, row, doc)
    else:
        raw = vault.original_bytes(call, row["blob"]["source_id"], row["blob"]["sha256"])
    if vault.digest(raw) != row["common"]:
        raise ValueError(f"saved document or source differs from the selected Vault baseline for {name}")


def initial_state(call, receipt, identity):
    batch = receipt["batch_id"]
    _, workspace, members = vault.batch_members(call, batch)
    if receipt["workspace_id"] != workspace or workspace != identity["workspace_id"]:
        raise ValueError("the Vault receipt belongs to another Core workspace")
    state = {"schema": SCHEMA, "workspace_id": workspace, "restore_epoch": identity["restore_epoch"],
             "batch_id": batch, "files": {}, "conflicts": {}}
    files = state["files"]
    if receipt.get("schema") == EXPORT_SCHEMA:
        if receipt["restore_epoch"] != identity["restore_epoch"]:
            raise ValueError("the Vault export belongs to another restore epoch")
        for item in receipt["files"]:
            name = item["path"]
            if name in files:
                raise ValueError(f"duplicate exported path: {name}")
            row = {"origin": item["origin"], "blob": item["blob"], "common": item["sha256"],
                   "doc": item["document_id"], "version": item["version"]}
            row.update({key: item[key] for key in ("move_proof", "late_move_proof", "late_note_path",
                                                   "late_note_indexed", "unresolved_wikilinks") if key in item})
            if row["doc"] and not item["document_sha256"]:
                raise ValueError(f"exported document digest is missing for {name}")
            verified_baseline(call, name, row, item["document_sha256"])
            files[name] = row
        return state
    imported = receipt.get("schema") == "archeaxis.vault-exchange/v1"
    if not imported and not (receipt.get("schema") in {None, "archeaxis.vault-export/v1"} and "files" in receipt):
        raise ValueError("select a Vault import or export receipt")
    selections = {} if imported else {item["path"]: item for item in receipt["files"]}
    classes = vault.classify(call, [m["relative_path"] for m in members])
    for member in members:
        name = member["relative_path"]
        if (not member["source_id"] or classes[name]["disposition"] not in {"import_as_source", "import_as_knowledge"}
                or (not imported and name not in selections)):
            continue
        raw = {"source_id": member["source_id"], "sha256": member["source_revision"]}
        if imported:
            doc_id = receipt["documents"].get(name)
            common, version = raw["sha256"], 1 if doc_id else None
        else:
            selected = selections[name]
            if selected["source_sha256"] != raw["sha256"]:
                raise ValueError(f"exported source identity differs from the batch for {name}")
            doc = selected["document"] or {}
            common, version, doc_id = selected["export_sha256"], doc.get("version"), doc.get("document_id")
        files[name] = {"origin": raw, "blob": raw, "common": common, "doc": doc_id, "version": version}
        if doc_id:
            verified_baseline(call, name, files[name], None if imported else selected["document"]["content_sha256"])
    return state


def rendered(call, row, doc):
    origin = row["origin"]
    if origin and (doc["source_id"], doc["source_revision"]) != (origin["source_id"], origin["sha256"]):
        raise ValueError("document and original Vault member belong to different sources")
    raw = b""
    baseline = row["blob"] or origin
    if baseline and not doc["editor_json"].get("attrs", {}).get("obsidian_sync_source"):
        raw = vault.original_bytes(call, baseline["source_id"], baseline["sha256"])
    return vault.current_markdown(call, doc, raw)


def changed_block(previous, text):
    node = {"type": "paragraph"}
    value = text
    if len(previous) == 1:
        old = previous[0]
        if old["type"] == "paragraph":
            old_attrs = old.get("attrs", {})
            if old_attrs.get("obsidian_block_suffix"):
                blocks, fragments = vault.named_paragraphs(text)
                if len(blocks) == 1 and old_attrs.get("block_id") in fragments.values():
                    block = blocks[0]
                    return {**block, "attrs": {**old_attrs, **block["attrs"]}}
                return vault.literal_paragraph(text)
            node = dict(old)
            prefix = vault._markdown({"content": previous})
            if prefix and text.startswith(prefix):
                extra = text[len(prefix):]
                node["content"] = list(old.get("content", []))
                if extra:
                    node["content"].append({"type": "text", "text": extra})
                return node
        elif old["type"] == "heading":
            marker = "#" * old["attrs"]["level"] + " "
            if text.startswith(marker) and "\n" not in text:
                node, value = dict(old), text[len(marker):]
    node["content"] = [{"type": "text", "text": value}] if value else []
    return node


def updated_editor(editor, text, raw_source):
    """Keep untouched blocks, their identities, and unrelated document attributes when importing an edit."""
    attrs = {**editor.get("attrs", {}), "obsidian_sync_source": raw_source}
    blocks = editor["content"]
    if "\r\n" in text and "\n" not in text.replace("\r\n", "") and any(
            block.get("attrs", {}).get("obsidian_block_suffix") for block in blocks):
        text = text.replace("\r\n", "\n")
    if vault._markdown(editor) == text:
        return {**editor, "attrs": attrs}
    before, after = [], []
    first, last = 0, len(blocks)
    while first < last:
        fragment = vault._markdown({"content": [blocks[first]]})
        if not text.startswith(fragment + "\n\n"):
            break
        before.append(blocks[first])
        text = text[len(fragment) + 2:]
        first += 1
    while last > first:
        fragment = vault._markdown({"content": [blocks[last - 1]]})
        if not text.endswith("\n\n" + fragment):
            break
        after.append(blocks[last - 1])
        text = text[:-(len(fragment) + 2)]
        last -= 1
    region = blocks[first:last]
    if len(region) <= 1:
        middle = [changed_block(region, text)]
    else:
        # Disjoint edits can surround an unchanged heading or cited block. Carry its exact node across.
        previous = [vault._markdown({"content": [b]}) for b in region]
        parts = text.split("\n\n")
        middle = []
        for tag, a, b, c, d in SequenceMatcher(None, previous, parts).get_opcodes():
            if tag == "equal":
                middle.extend(region[a:b])
            elif c < d:
                middle.append(changed_block(region[a:b], "\n\n".join(parts[c:d])))
    return {**editor, "attrs": attrs, "content": [*before, *middle, *reversed(after)]}


def remember_missing_wikilinks(row, revision, links):
    row["unresolved_wikilinks"] = {"revision": revision, "links": [
        {"ordinal": link["ordinal"], "target": link["target"]} for link in links
        if link.get("syntax") == "wiki" and link.get("reason") == "missing_target"
    ]}


def uncached_refresh_bytes(path, revision, new_names):
    raw = observed_bytes(path, revision)
    if raw is not None and len(raw) <= vault.RELATION_NOTE_BYTES:
        # Only choose which notes to check; the Core determines the links.
        literal = raw.decode("utf-8-sig", errors="replace").casefold()
        if "[[" in literal and any(name in literal for name in new_names):
            return raw
    return None


def save_external(call, row, name, data, blob, doc, connection, link_members, property_types=None,
                  refresh=None):
    if refresh:
        existing = doc["editor_json"]
        editor = {**existing, "attrs": {**existing["attrs"], "obsidian_sync_source": blob}}
    else:
        editor = updated_editor(doc["editor_json"], data.decode("utf-8-sig"), blob)
    if property_types is not None:
        editor = editor_with_property_types(editor, property_types)
    bundle = editor["attrs"].get("archeaxis_relations", {"schema": "archeaxis.relations/v1", "relations": []})
    link_id = "obsidian_sync_" + vault.digest(row["doc"].encode())[:32]
    links = [link for link in bundle["relations"] if link["id"] != link_id]
    links.append({"id": link_id, "kind": "related", "label": "Obsidian Vault · " + name,
                  "target": {"kind": "source", **blob}})
    editor["attrs"]["archeaxis_relations"] = {**bundle, "relations": links}
    basis = {"reference_version": doc["version"], "rationale": "Updated from the connected Obsidian Vault.",
             "position": {"vault_path": name, **blob}}
    workspace, restore_epoch, batch = connection
    attrs = editor["attrs"]
    unproved_late_move = False
    if row["origin"] and attrs.get("obsidian_batch") == batch:
        route, members, moved, unproved, late, moved_late = link_members()
        member = members.get(name)
        unproved_late_move = name in unproved and bool(row.get("late_note_path"))
        if name in unproved and not unproved_late_move:
            raise UnprovedVaultMove("the connected note has no verified move baseline; its existing links were kept")
        late_owner = late.get(name)
        member_matches = member and attrs.get("obsidian_path") == member["relative_path"] and row["origin"] == {
            "source_id": member["source_id"], "sha256": member["source_revision"]}
        if member_matches or (late_owner and late_owner["document_id"] == row["doc"]):
            endpoint = (route + f"/members/{member['ordinal']}/relations" if member_matches
                        else route + "/documents/" + quote(row["doc"], safe="") + "/vault-relations")
            result = call("PUT", endpoint, {
                "workspace_id": workspace, "restore_epoch": restore_epoch,
                "source_id": row["origin"]["source_id"], "source_revision": row["origin"]["sha256"],
                "document_id": row["doc"], "expected_version": doc["version"],
                "content_sha256": doc["content_sha256"], "targets": [],
                "vault_pull": {"source_id": blob["source_id"], "source_revision": blob["sha256"],
                               "editor_json": editor, "revision_basis": basis,
                               "visible_ordinals": sorted(value["ordinal"] for value in members.values()),
                               **({"late_notes": list(late.values())} if late else {}),
                               **({"moved_members": moved} if moved else {}),
                               **({"moved_late_notes": moved_late} if moved_late else {}),
                               **({"refresh_missing_links": refresh} if refresh else {})},
            })
            projection = {"links": result["links"]}
            for key in ("removed_relations", "loss", "projection_status"):
                if key in result:
                    projection[key] = result[key]
            return result["document"]["version"], {"link_projection": projection}
    if refresh:
        return doc["version"], {}
    saved = call("PUT", vault.DOCUMENTS + "/" + quote(row["doc"], safe="") + "/draft", {
        "expected_version": doc["version"], "editor_json": editor, "revision_basis": basis})
    if unproved_late_move:
        return saved["version"], {"link_projection": {"links": [], "projection_status": "late_path_unverified",
                                                       "loss": ["existing_fixed_vault_relationships_kept"]}}
    return saved["version"], {}


def inventory(call, root):
    paths, skipped = iter_files(root)
    paths = {path.relative_to(root).as_posix(): path for path in paths}
    roles = vault.classify(call, list(paths))
    available, excluded = {}, set()
    for name, path in paths.items():
        if roles[name]["disposition"] not in {"import_as_source", "import_as_knowledge"} or path.stat().st_size > FILE_LIMIT:
            excluded.add(name)
            skipped.append(name)
        else:
            available[name] = sha256_of(path)
    return available, roles, excluded, skipped


def bind_moves(files, disk, excluded, actions):
    missing, added = {}, {}
    previous_count = Counter(row["common"] for row in files.values() if not row.get("detached"))
    current_count = Counter(disk.values())
    for name, row in files.items():
        if name not in disk and name not in excluded and not row.get("detached") and row["common"]:
            missing.setdefault(row["common"], []).append(name)
    for name, digest in disk.items():
        if name not in files:
            added.setdefault(digest, []).append(name)
    for digest, old_names in missing.items():
        new_names = added.get(digest, [])
        if len(old_names) == len(new_names) == previous_count[digest] == current_count[digest] == 1:
            old, new = old_names[0], new_names[0]
            if PurePosixPath(old).suffix.casefold() == PurePosixPath(new).suffix.casefold():
                files[new] = files.pop(old)
                files[new].pop("move_proof", None)
                files[new].pop("late_move_proof", None)
                actions.append({"action": "renamed", "from": old, "path": new, "match": "unique_file_digest"})


def external_add(call, state, name, data, role, declarations=None):
    blob = source(call, state["batch_id"], name, data)
    doc, types = None, {}
    if role == "note":
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = None
        if text is not None:
            types = vault._note_property_types(text, declarations)
            doc = vault._save_note(call, blob, name, text, state["batch_id"], project_blocks=True, property_types=types)
    return {"origin": blob, "blob": blob, "common": blob["sha256"],
            "doc": doc["document_id"] if doc else None, "version": doc["version"] if doc else None,
            **({"late_note_path": name} if doc else {}),
            **({"property_types": types} if doc and types else {})}


def observed_bytes(path, expected):
    try:
        data = path.read_bytes()
    except FileNotFoundError:
        return None
    return data if vault.digest(data) == expected else None


def moved_member_proof(call, root, batch, name, row, member, revision, *, late=False):
    # Core path aliases require a fixed Markdown Document and the same shape its resolver accepts.
    if (not row["doc"] or len(name.encode("utf-8")) > 4096 or "?" in name or (not late and "%" in name)
            or any(category(char) == "Cc" for char in name)):
        return None
    proof_key, identity_key = ("late_move_proof", "document_id") if late else ("move_proof", "ordinal")
    identity = member[identity_key]
    proof = row.get(proof_key)
    if proof and proof[identity_key] == identity and proof["current_path"] == name:
        return proof
    common = row["common"]
    if not common or revision != common:
        return None
    if common != member["source_revision"]:
        if not row["version"]:
            return None
        route = vault.DOCUMENTS + "/" + quote(row["doc"], safe="") + f"/versions/{row['version']}"
        doc = call("GET", route)
        attrs = doc["editor_json"].get("attrs", {})
        if (doc["source_id"], doc["source_revision"], attrs.get("obsidian_batch"), attrs.get("obsidian_path")) != (
                member["source_id"], member["source_revision"], batch, member["relative_path"]
        ) or attrs.get("obsidian_sync_source", {}).get("sha256") != common:
            return None
    raw = observed_bytes(member_path(root, name), common)
    if raw is None:
        raise ValueError(f"the Vault file moved or changed during synchronization; retry: {name}")
    blob = source(call, batch, name, raw)
    proof = {identity_key: identity, "current_path": name, "proof_source_id": blob["source_id"],
             "proof_sha256": blob["sha256"]}
    row[proof_key] = proof
    return proof


def conflict_id(root, connection, name, snapshot):
    scope = [os.path.normcase(root), *connection, name]
    data = json.dumps([scope, snapshot], ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return vault.digest(data.encode("utf-8"))


def saved_property_types(doc):
    types = vault._saved_property_types(doc)
    return vault._note_property_types(vault._markdown(doc["editor_json"]), types) if types else {}


def editor_with_property_types(editor, types):
    attrs = dict(editor.get("attrs", {}))
    if types:
        attrs[vault.PROPERTY_TYPES_ATTR] = {"schema": vault.PROPERTY_TYPES_SCHEMA, "types": types}
    else:
        attrs.pop(vault.PROPERTY_TYPES_ATTR, None)
    return {**editor, "attrs": attrs}


def reconcile_property_types(call, root, connection, name, row, declarations, previous, resolution):
    """Pull declarations without replacing the note content or writing Vault settings."""
    route = vault.DOCUMENTS + "/" + quote(row["doc"], safe="")
    doc = call("GET", route)
    if doc["version"] != row["version"]:
        return {"action": "retry"}
    local = saved_property_types(doc)
    common = row["property_types"]
    external = vault._note_property_types(vault._markdown(doc["editor_json"]), declarations)
    if local == external:
        row["property_types"] = local
        if resolution is not None:
            return {"action": "retry", "reason": "the selected property type conflict changed"}
        return {"action": "property_types_converged" if local != common else "unchanged"}
    snapshot = {"kind": "property_types", "document_id": row["doc"], "version": doc["version"],
                "content_sha256": doc["content_sha256"], "common": common, "vault": external, "aaos": local}
    if local != common or resolution is not None:
        selected = conflict_id(root, connection, name, snapshot)
        conflict = {"action": "conflict", **snapshot, "conflict_id": selected}
        if resolution is None or resolution[1] != selected or previous.get("conflict_id") != selected:
            return {**conflict, **({"resolution_status": "stale"} if resolution else {})}
        if resolution[0] == "aaos":
            return {**conflict, "resolution_status": "export_required",
                    "reason": "export a new Vault to use the AAOS property type declarations"}
    if vault._read_property_types(root) != declarations or observed_bytes(member_path(root, name), row["common"]) is None:
        return {"action": "retry", "reason": "the Vault note or property type registry changed during synchronization"}
    try:
        saved = call("PUT", route + "/draft", {"expected_version": doc["version"],
                                                "editor_json": editor_with_property_types(doc["editor_json"], external)})
    except vault.CoreError as exc:
        if exc.status != 409:
            raise
        return {"action": "retry"}
    if saved["version"] != doc["version"] + 1 or saved_property_types(saved) != external:
        raise ValueError("saved Obsidian property type declarations differ from the Vault selection")
    row.update(property_types=external, version=saved["version"])
    return {"action": "property_types_pulled", "document_id": row["doc"], "version": saved["version"],
            "types": external}


def reconcile_file(call, root, directory, connection, name, row, external, version, previous, resolution, link_members,
                   declarations=None):
    """Compare both sides with the last common bytes, then apply at most one direction."""
    path = member_path(root, name)
    batch = connection[2]
    common, doc_id = row["common"], row["doc"]
    doc = body = raw = None
    local = common
    if doc_id and version != row.get("version"):
        doc = call("GET", vault.DOCUMENTS + "/" + quote(doc_id, safe=""))
        version = doc["version"]
        body = rendered(call, row, doc)
        local = vault.digest(body)
    if external == local and resolution is None:
        action = "converged" if common != local or row.get("detached") else "unchanged"
        if common != local and external is not None:
            raw = observed_bytes(path, external)
            if raw is None:
                return {"action": "retry"}
            row["blob"] = source(call, batch, name, raw)
        row.update(common=local, version=version)
        row.pop("detached", None)
        return {"action": action}

    if external is not None:
        raw = observed_bytes(path, external)
        if raw is None:
            return {"action": "retry"}

    conflict = external != local and ((local != common and external != common) or bool(previous.get("reason"))
                                     or (external is None and row.get("detached") and local != common))
    take_vault = local == common
    conflict_info = {"common_sha256": common, "vault_sha256": external, "aaos_sha256": local,
                     "document_id": doc_id, "version": version}
    if conflict:
        current_id = conflict_id(root, connection, name, conflict_info)
        if resolution is None or resolution[1] != current_id or previous.get("conflict_id") != current_id:
            kept = previous.get("vault_source") if previous.get("vault_sha256") == external else None
            blob = (kept or source(call, batch, name, raw)) if raw is not None else None
            return {"action": "conflict", **conflict_info, "vault_source": blob, "conflict_id": current_id,
                    **({"resolution_status": "stale"} if resolution is not None else {}),
                    **({"reason": previous["reason"]} if "reason" in previous else {})}
        take_vault = resolution[0] == "vault"
    elif resolution is not None:
        return {"action": "retry", "reason": "the selected conflict changed; run sync to review the current file"}

    if take_vault and external is None:
        action = "unchanged" if row.get("detached") else "removed_from_vault"
        row.update(detached=True, common=local, version=version)
        return {"action": action, "retained_document": doc_id}

    if take_vault:
        blob = source(call, batch, name, raw)
        link_projection = {}
        if doc_id:
            doc = doc or call("GET", vault.DOCUMENTS + "/" + quote(doc_id, safe=""))
            if doc["version"] != version:
                return {"action": "retry"}
            try:
                property_types = None
                if declarations is not None and saved_property_types(doc) == row.get("property_types", {}):
                    if vault._read_property_types(root) != declarations:
                        return {"action": "retry"}
                    property_types = vault._note_property_types(raw.decode("utf-8-sig"), declarations)
                version, link_projection = save_external(call, row, name, raw, blob, doc, connection, link_members, property_types)
            except UnprovedVaultMove as exc:
                return {"action": "retry", "reason": str(exc)}
            except (UnicodeDecodeError, vault.CoreError) as exc:
                if isinstance(exc, vault.CoreError):
                    if exc.status == 409:
                        return {"action": "retry"}
                    if exc.status not in {400, 413, 422}:
                        raise
                return {"action": "conflict", **conflict_info, "vault_source": blob,
                        "conflict_id": conflict_id(root, connection, name, conflict_info),
                        "reason": "original bytes retained; " + str(exc)[:220]}
        elif PurePosixPath(name).suffix.casefold() in {".md", ".markdown"}:
            # A formerly source-only note can become editable when its encoding or size changes.
            with suppress(UnicodeDecodeError):
                text = raw.decode("utf-8-sig")
                attached = vault._save_note(call, blob, name, text, batch, property_types=vault._note_property_types(text, declarations))
                if attached:
                    doc_id, version = attached["document_id"], attached["version"]
                    row.update(doc=doc_id, origin=blob)
        row.update(blob=blob, common=external, version=version)
        change = {"action": "pulled", "source": blob, "document_id": doc_id, "version": version, **link_projection}
    else:
        doc = doc or call("GET", vault.DOCUMENTS + "/" + quote(doc_id, safe=""))
        if doc["version"] != version:
            return {"action": "retry"}
        body = body if body is not None else rendered(call, row, doc)
        if raw is not None and (not row["blob"] or row["blob"]["sha256"] != external):
            source(call, batch, name, raw)
        result = push(call, root, directory, batch, name, external, body)
        if not result["installed"]:
            return {"action": "retry", **result}
        row.update(common=local, version=version)
        change = {"action": "pushed", "document_id": doc_id, "version": version}
    row.pop("detached", None)
    return change


def sync_vault(call, root: Path, receipt=None, resolutions=None, additions=None):
    resolutions, additions = resolutions or {}, additions or {}
    if any(side not in {"vault", "aaos"} for side, _ in resolutions.values()):
        raise ValueError("choose vault or aaos for each conflict")
    root = source_folder(root)
    declarations = vault._read_property_types(root)
    vault._merge_property_types({}, declarations)
    identity = call("GET", vault.BATCHES + "?limit=1")
    directory = safe_path(root / ".aaos-sync")
    cursor = safe_path(directory / "cursor.json")
    if receipt is None and not cursor.is_file():
        raise ValueError("for the first sync, pass --receipt with this Vault's import or export receipt")
    if receipt is not None and receipt["workspace_id"] != identity["workspace_id"]:
        raise ValueError("select the Core workspace named by the receipt")
    directory.mkdir(exist_ok=True)
    with connection_lock(directory):
        fresh = not cursor.exists()
        if fresh and any(entry.name != "sync.lock" for entry in directory.iterdir()):
            raise ValueError("the existing .aaos-sync folder has no matching connection cursor")
        state = initial_state(call, receipt, identity) if fresh else json.loads(cursor.read_text(encoding="utf8"))
        batch = state["batch_id"]
        if (state["schema"] != SCHEMA or (receipt is not None and receipt["batch_id"] != batch)
                or any(state[key] != identity[key] for key in ("workspace_id", "restore_epoch"))):
            raise ValueError("the connected Vault and the current workspace or restore epoch differ")
        connection = (identity["workspace_id"], identity["restore_epoch"], batch)
        if fresh:
            for name in state["files"]:
                member_path(root, name)
        actions, conflicts, retry, issues = [], {}, [], {}
        previous_types = state.get("property_type_conflicts", {})
        type_conflicts = {}
        if (directory / "pending.json").exists():
            actions.append({"action": "recovered_file_write", **finish_write(call, root, directory, batch)})
        disk, roles, excluded, skipped = inventory(call, root)
        files = state["files"]
        if receipt and receipt.get("schema") == "archeaxis.vault-exchange/v1":
            for name, reports in receipt.get("original_links", {}).items():
                row = files.get(name)
                if (row and "unresolved_wikilinks" not in row and row["origin"]
                        and row["doc"] == receipt["documents"].get(name) and row["common"] == row["origin"]["sha256"]):
                    remember_missing_wikilinks(row, row["common"], reports)
        if set(resolutions) - state["conflicts"].keys() - previous_types.keys():
            raise ValueError("only a previously reported conflict can be resolved")
        bind_moves(files, disk, excluded, actions)
        # Capture all new source/document identities before projecting any
        # referrer. A target must be visible regardless of path sort order.
        added = {}
        for name in sorted(disk.keys() - files.keys()):
            path = member_path(root, name)
            raw = observed_bytes(path, disk[name])
            if raw is None or (roles[name]["role"] == "note" and vault._read_property_types(root) != declarations):
                retry.append(name)
                continue
            files[name] = external_add(call, state, name, raw, roles[name]["role"], declarations)
            added[name] = {"path": name, "action": "added_from_vault", "source": files[name]["blob"],
                           "document_id": files[name]["doc"]}
            actions.append(added[name])
        relation_manifest = None
        pending_links = set(state.get("pending_late_link_targets", ()))
        pending_links.update(name for name in added if files[name].get("late_note_path") == name)
        pending_links.intersection_update(disk)
        if pending_links:
            state["pending_late_link_targets"] = sorted(pending_links)

        def link_members():
            nonlocal relation_manifest
            if relation_manifest is None:
                route, workspace, members = vault.batch_members(call, batch)
                if workspace != connection[0]:
                    raise ValueError("the Vault manifest belongs to another Core workspace")
                visible, moved, origins, unproved, late, moved_late = {}, [], {}, set(), {}, []
                original_paths = {member["relative_path"].casefold() for member in members}
                for member in members:
                    if member["source_id"]:
                        origins.setdefault((member["source_id"], member["source_revision"]), []).append(member)
                for name, row in files.items():
                    if name not in disk or not row["origin"]:
                        continue
                    candidates = origins.get((row["origin"]["source_id"], row["origin"]["sha256"]), ())
                    member = next((candidate for candidate in candidates if candidate["relative_path"] == name), None)
                    if member:
                        visible[name] = member
                        continue
                    if row.get("doc") and not row.get("late_note_path") and name.casefold() not in original_paths:
                        fixed = call("GET", vault.DOCUMENTS + "/" + quote(row["doc"], safe="") + "/versions/1")
                        attrs = fixed["editor_json"].get("attrs", {})
                        source_path = attrs.get("obsidian_path")
                        if (attrs.get("obsidian_batch") == batch and isinstance(source_path, str)
                                and source_path.casefold() not in original_paths
                                and fixed["source_id"] == row["origin"]["source_id"]
                                and fixed["source_revision"] == row["origin"]["sha256"]):
                            row["late_note_path"] = source_path
                    if original_late_path := row.get("late_note_path"):
                        note = {"document_id": row["doc"], "source_id": row["origin"]["source_id"],
                                "source_revision": row["origin"]["sha256"]}
                        if original_late_path != name:
                            if PurePosixPath(original_late_path).suffix.casefold() != PurePosixPath(name).suffix.casefold():
                                unproved.add(name)
                                continue
                            proof = moved_member_proof(call, root, batch, name, row,
                                                       {**note, "relative_path": original_late_path}, disk[name], late=True)
                            if proof is None:
                                unproved.add(name)
                                continue
                            moved_late.append(proof)
                        late[name] = {**note, "path": original_late_path}
                    elif candidates and PurePosixPath(name).suffix.casefold() in {".md", ".markdown"}:
                        suffix = PurePosixPath(name).suffix.casefold()
                        if len(candidates) == 1 and PurePosixPath(candidates[0]["relative_path"]).suffix.casefold() == suffix:
                            member = candidates[0]
                            proof = moved_member_proof(call, root, batch, name, row, member, disk[name])
                            if proof:
                                visible[name] = member
                                moved.append(proof)
                                continue
                        unproved.add(name)
                if len({member["ordinal"] for member in visible.values()}) != len(visible):
                    raise ValueError("multiple connected Vault paths claim one original manifest member")
                relation_manifest = (route, visible, sorted(moved, key=lambda proof: proof["ordinal"]), unproved,
                                     late, sorted(moved_late, key=lambda proof: proof["document_id"]))
            return relation_manifest

        if any(action["action"] == "renamed" for action in actions):
            # Save the path witness with the cursor before any link update can commit.
            link_members()
        if not state.get("late_note_index_checked") and (not fresh or receipt.get("schema") == EXPORT_SCHEMA):
            link_members()
        state["late_note_index_checked"] = True

        # This is only a candidate filter. The Core checks the parsed ordinal,
        # target text, namespace and immutable source before adding any edge.
        new_names = {key for name in pending_links for key in
                     (PurePosixPath(name).stem.casefold(), PurePosixPath(name).name.casefold())}
        needs_link_retry = False

        attached = {row["doc"] for row in files.values() if row["doc"]}
        for name, doc_id in additions.items():
            member_path(root, name)
            if name in files and files[name]["doc"] == doc_id:
                continue
            if name in files or doc_id in attached or PurePosixPath(name).suffix.casefold() not in {".markdown", ".md"}:
                raise ValueError(f"choose an unused Markdown path and document for {name}")
            files[name] = {"origin": None, "blob": None, "common": None, "doc": doc_id, "version": None}
            attached.add(doc_id)
        summaries = document_summaries(call, attached)
        track_types = bool(declarations or previous_types or batch.startswith(vault.PROPERTY_TYPES_BATCH)
                           or any("property_types" in row for row in files.values()))
        if fresh or additions or actions:
            write_json(cursor, state)
        unchanged = 0
        for name in sorted(set(disk) | files.keys()):
            if name in excluded:
                continue
            path = member_path(root, name)
            external = disk.get(name)
            row = files.get(name)
            if row is None:
                continue
            if name in added and not row["doc"]:
                continue
            doc_id = row["doc"]
            version = summaries[doc_id]["version"] if doc_id else None
            if track_types and doc_id and "property_types" not in row:
                baseline = {}
                if row["version"] is not None:
                    route = vault.DOCUMENTS + "/" + quote(doc_id, safe="") + f"/versions/{row['version']}"
                    baseline = saved_property_types(call("GET", route))
                row["property_types"] = baseline
            resolution = resolutions.get(name)
            resolving_types = resolution is not None and name in previous_types and (
                name not in state["conflicts"] or resolution[1] == previous_types[name]["conflict_id"])
            try:
                change = reconcile_file(call, root, directory, connection, name, row, external, version,
                                        state["conflicts"].get(name, {}), None if resolving_types else resolution,
                                        link_members, declarations if track_types and name not in previous_types else None)
            except vault.UnsupportedMarkdownError as exc:
                issues[name] = {"document_id": doc_id, "version": version, "reason": str(exc)}
                if name in state["conflicts"]:
                    conflicts[name] = state["conflicts"][name]
                if name in previous_types:
                    type_conflicts[name] = previous_types[name]
                continue
            action = change.pop("action")
            if action == "unchanged":
                unchanged += 1
            elif action == "conflict":
                conflicts[name] = change
            elif action == "retry":
                retry.append(name)
                if "reason" in change:
                    issues[name] = {"document_id": doc_id, "version": version, "reason": change["reason"]}
                if change.get("intervening_source"):
                    actions.append({"action": "intervening_file_change", **change})
            else:
                actions.append({"path": name, "action": action, **change})
            if action == "pulled" and change.get("link_projection"):
                remember_missing_wikilinks(row, external, change["link_projection"]["links"])
                if row.get("late_note_path") and change["link_projection"].get("projection_status") != "late_path_unverified":
                    row["late_note_indexed"] = True
            if (action == "unchanged" and external is not None and row.get("late_note_path") == name
                    and not row.get("late_note_indexed") and resolution is None):
                raw = observed_bytes(path, external)
                if raw is None:
                    retry.append(name)
                    continue
                doc = call("GET", vault.DOCUMENTS + "/" + quote(row["doc"], safe=""))
                previous = doc["editor_json"].get("attrs", {}).get("archeaxis_obsidian_late_note_projection")
                if previous and previous.get("source_revision") == external:
                    row["late_note_indexed"] = True
                elif doc["version"] == row["version"] and row["common"] == external:
                    blob = row["blob"]
                    if not blob or blob["sha256"] != external:
                        blob = source(call, batch, name, raw)
                    try:
                        changed_version, projected = save_external(call, row, name, raw, blob, doc, connection, link_members)
                    except vault.CoreError as exc:
                        if exc.status not in {400, 409, 413, 422}:
                            raise
                        retry.append(name)
                        issues[name] = {"document_id": doc_id, "version": doc["version"], "reason": str(exc)}
                        continue
                    if projected:
                        row.update(blob=blob, version=changed_version, late_note_indexed=True)
                        remember_missing_wikilinks(row, external, projected["link_projection"]["links"])
                        record = {"version": changed_version, **projected}
                        if name in added:
                            added[name].update(record)
                        else:
                            actions.append({"path": name, "action": "indexed_late_note", "document_id": doc_id, **record})
            if (action in {"unchanged", "pushed", "converged"} and name not in added and doc_id and row["common"] and new_names
                    and resolution is None and name not in state["conflicts"]):
                saved = row.get("unresolved_wikilinks", {})
                observed = row["common"]
                cached = saved.get("revision") == observed
                interested = ({str(link["ordinal"]): link["target"] for link in saved["links"]
                               if PurePosixPath(link["target"]).name.casefold() in new_names} if cached else {})
                raw = None if cached or not row["origin"] else uncached_refresh_bytes(path, observed, new_names)
                if interested or raw is not None:
                    _, _, _, unproved, late, _ = link_members()
                    fresh_targets = sorted(late[target]["document_id"] for target in pending_links if target in late and target != name)
                    if fresh_targets and name not in unproved:
                        if raw is None:
                            raw = observed_bytes(path, observed)
                        if raw is None:
                            retry.append(name)
                            needs_link_retry = True
                            continue
                        doc = call("GET", vault.DOCUMENTS + "/" + quote(doc_id, safe=""))
                        if doc["version"] != row["version"]:
                            retry.append(name)
                            needs_link_retry = True
                            continue
                        blob = source(call, batch, name, raw)
                        try:
                            refreshed_version, projected = save_external(
                                call, row, name, raw, blob, doc, connection, link_members,
                                refresh={"links": interested, "added_documents": fresh_targets,
                                         **({"discover": True} if not cached else {})})
                        except vault.CoreError as exc:
                            if exc.status != 409:
                                raise
                            retry.append(name)
                            needs_link_retry = True
                            continue
                        link_projection = projected.get("link_projection", {})
                        if link_projection.get("projection_status") == "authored_markdown_unverified":
                            issues[name] = {"document_id": doc_id, "version": row["version"],
                                            "projection_status": "authored_markdown_unverified",
                                            "reason": "Core could not verify the authored Markdown bytes; existing relationships were kept."}
                        if link_projection and cached:
                            resolved = {link["ordinal"] for link in link_projection["links"]
                                        if link.get("status") == "resolved_reference"}
                            saved["links"] = [link for link in saved["links"] if link["ordinal"] not in resolved]
                        if refreshed_version != row["version"]:
                            row["version"] = refreshed_version
                            if action == "unchanged":
                                unchanged -= 1
                            actions.append({"path": name, "action": "refreshed_wikilinks", "document_id": doc_id,
                                            "version": refreshed_version, **projected})
            if action in {"conflict", "retry"}:
                if name in previous_types:
                    type_conflicts[name] = previous_types[name]
                continue
            if not track_types or not row["doc"] or row.get("detached"):
                continue
            row.setdefault("property_types", {})
            change = reconcile_property_types(call, root, connection, name, row, declarations,
                                              previous_types.get(name, {}), resolution if resolving_types else None)
            type_action = change.pop("action")
            if type_action == "conflict":
                type_conflicts[name] = change
            elif type_action == "retry":
                retry.append(name)
                if "reason" in change:
                    issues[name] = {"document_id": row["doc"], "version": row["version"], "reason": change["reason"]}
            elif type_action != "unchanged":
                actions.append({"path": name, "action": type_action, **change})
            if action == "unchanged" and type_action != "unchanged":
                unchanged -= 1
        state["conflicts"] = conflicts
        if track_types:
            state["property_type_conflicts"] = type_conflicts
        if not needs_link_retry:
            state.pop("pending_late_link_targets", None)
        write_json(cursor, state)
        return {"schema": "archeaxis.vault-sync-result/v1", "cursor": str(cursor), "batch_id": batch,
                "actions": actions, "unchanged": unchanged, "conflicts": conflicts,
                **({"property_type_conflicts": type_conflicts} if track_types else {}),
                "retry": retry, "issues": issues, "excluded": [s for s in skipped if not s.startswith(".aaos-sync ")]}


def export_synced(call, cursor, output, after_restore=False):
    actual = call("GET", vault.BATCHES + "?limit=1")
    if cursor["workspace_id"] != actual["workspace_id"]:
        raise ValueError("the sync cursor belongs to a different workspace")
    restored = cursor["restore_epoch"] != actual["restore_epoch"]
    if restored and not after_restore:
        raise ValueError("the restore epoch changed; use export --after-restore to recover a new Vault")
    if output.exists():
        raise ValueError("choose a new directory for the exported Vault")
    if restored:
        vault.batch_members(call, cursor["batch_id"])
        for name, conflict in cursor["conflicts"].items():
            observed = conflict.get("vault_source")
            if observed:
                vault.original_bytes(call, observed["source_id"], conflict["vault_sha256"])
            if conflict.get("document_id"):
                row = {**cursor["files"][name], "version": conflict["version"], "common": conflict["aaos_sha256"]}
                verified_baseline(call, name, row)
    saved, property_types = [], {}
    with tempfile.TemporaryDirectory(prefix=".aaos-vault-", dir=output.parent) as tmp:
        folder = Path(tmp) / "vault"
        folder.mkdir()
        for name, row in cursor["files"].items():
            if row.get("detached"):
                continue
            target = member_path(folder, name)
            version = document_sha = None
            if row["doc"]:
                doc = call("GET", vault.DOCUMENTS + "/" + quote(row["doc"], safe=""))
                raw = rendered(call, row, doc)
                version = doc["version"]
                document_sha = doc["content_sha256"]
                vault._include_exported_property_types(property_types, doc, raw)
            else:
                raw = vault.original_bytes(call, row["blob"]["source_id"], row["blob"]["sha256"])
            if restored:
                if row["doc"] and version != row["version"]:
                    verified_baseline(call, name, row)
                elif vault.digest(raw) != row["common"]:
                    raise ValueError(f"restored bytes differ from the selected Vault baseline for {name}")
                for key in ("move_proof", "late_move_proof"):
                    if proof := row.get(key):
                        vault.original_bytes(call, proof["proof_source_id"], proof["proof_sha256"])
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as stream:
                stream.write(raw)
            saved.append({"path": name, "sha256": vault.digest(raw), "document_id": row["doc"], "version": version,
                          "document_sha256": document_sha, "origin": row["origin"], "blob": row["blob"],
                          **{key: row[key] for key in ("move_proof", "late_move_proof", "late_note_path",
                                                       "late_note_indexed", "unresolved_wikilinks") if key in row}})
        registry = vault._write_exported_property_types(folder, property_types)
        folder.rename(output)
    return {"schema": EXPORT_SCHEMA, "workspace_id": actual["workspace_id"], "restore_epoch": actual["restore_epoch"],
            **({"recovered_from_epoch": cursor["restore_epoch"]} if restored else {}),
            "batch_id": cursor["batch_id"], "path": str(output), "files": saved, "conflicts": cursor["conflicts"],
            **({"native_property_types": registry} if registry else {}),
            **({"property_type_conflicts": cursor["property_type_conflicts"]} if cursor.get("property_type_conflicts") else {})}

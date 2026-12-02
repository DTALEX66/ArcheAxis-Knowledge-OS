"""Import and return legacy AppFlowy Folder snapshots from saved Core documents."""

from __future__ import annotations

import argparse
import io
import json
import os
import re
import sqlite3
import stat
import subprocess
import sys
import zipfile
from contextlib import closing
from copy import copy, deepcopy
from pathlib import Path, PurePosixPath
from urllib.parse import quote
from uuid import UUID

from scripts.ingest.obsidian_vault import DOCUMENTS, CoreError, digest, original_bytes
from shared import core_client

SCHEMA = "archeaxis.appflowy-legacy-folder/v1"
DB_MEMBER = re.compile(r"(?:data_dev/)?[0-9]+/flowy-database[.]db\Z")
ZIP_LIMIT = 16 * 1024 * 1024
DB_LIMIT = 8 * 1024 * 1024
SNAPSHOT_LIMIT = 1024 * 1024
MAX_VIEWS = 100
STATE_TRASHED = "Recorded in historical trash."
STATE_ACTIVE = "No matching record in historical trash."
SCOPE = (
    "Historical SQLite collab_snapshot Folder profile with one workspace and plain views.",
    "Native hierarchy, trash membership, and the last-opened pointer are separate historical facts.",
    "The returned local backup contains either the original ZIP or one selected saved view name change.",
    "RocksDB updates, current boards, page bodies, and live synchronization have separate support.",
)


def native_uuid(value):
    if not isinstance(value, str) or str(UUID(value)) != value:
        raise ValueError("invalid canonical UUID in the AppFlowy snapshot")
    return value


def bounded_name(value):
    if not isinstance(value, str) or not value.strip() or len(value.encode("utf-8")) > 512:
        raise ValueError("invalid or oversized name in the AppFlowy snapshot")
    return value


def native_integer(value):
    if (not isinstance(value, dict) or set(value) != {"nativeInteger"}
            or not isinstance(value["nativeInteger"], str)
            or not re.fullmatch(r"-?(?:0|[1-9][0-9]{0,18})", value["nativeInteger"])):
        raise ValueError("invalid AppFlowy integer encoding")
    integer = int(value["nativeInteger"])
    if not -(2**63) <= integer < 2**63:
        raise ValueError("AppFlowy integer outside the signed 64-bit range")
    return value["nativeInteger"]


def archive_member(raw, member):
    if not DB_MEMBER.fullmatch(member):
        raise ValueError("select the exact numeric AppFlowy workspace flowy-database.db member")
    if not raw or len(raw) > ZIP_LIMIT:
        raise ValueError("AppFlowy ZIP exceeds the 16 MiB input budget")
    with zipfile.ZipFile(io.BytesIO(raw)) as zipped:
        entries = zipped.infolist()
        if len(entries) > 5000 or sum(entry.file_size for entry in entries) > 64 * 1024 * 1024:
            raise ValueError("AppFlowy ZIP exceeds the archive budget")
        names = [entry.filename for entry in entries]
        if len(names) != len(set(names)):
            raise ValueError("AppFlowy ZIP has duplicate member paths")
        selected = zipped.getinfo(member)
        if (selected.is_dir() or selected.orig_filename != member or selected.flag_bits & 1
                or stat.S_ISLNK(selected.external_attr >> 16) or not 0 < selected.file_size <= DB_LIMIT):
            raise ValueError("AppFlowy SQLite member is not a supported standalone database")
        return zipped.read(selected)


def read_member(path, member):
    with path.open("rb") as stream:
        raw = stream.read(ZIP_LIMIT + 1)
    return raw, archive_member(raw, member)


def read_snapshot(raw):
    with closing(sqlite3.connect(":memory:")) as conn:
        conn.deserialize(raw)
        conn.execute("PRAGMA trusted_schema=OFF")
        conn.execute("PRAGMA query_only=ON")
        tables = conn.execute("PRAGMA table_list('collab_snapshot')").fetchall()
        if not any(row[:3] == ("main", "collab_snapshot", "table") for row in tables):
            raise ValueError("AppFlowy SQLite does not expose the legacy collab_snapshot table")
        names = [row[1] for row in conn.execute("PRAGMA table_info(collab_snapshot)").fetchall()]
        if names != ["id", "object_id", "title", "desc", "collab_type", "timestamp", "data"]:
            raise ValueError("AppFlowy SQLite collab_snapshot schema does not match this legacy profile")
        rows = conn.execute(
            "SELECT id, object_id, timestamp, data FROM collab_snapshot "
            "WHERE title = ? AND collab_type = ? LIMIT 2", ("workspace", ""),
        ).fetchall()
    if len(rows) != 1:
        raise ValueError("select an AppFlowy archive containing exactly one legacy workspace snapshot")
    snapshot_id, object_id, timestamp, update = rows[0]
    if not isinstance(update, bytes) or not 0 < len(update) <= SNAPSHOT_LIMIT or type(timestamp) is not int:
        raise ValueError("invalid or oversized legacy AppFlowy Folder update")
    return {"snapshot_id": native_uuid(snapshot_id), "object_id": native_uuid(object_id),
            "timestamp": timestamp}, update


def transform_update(update, node, yjs, *arguments):
    helper = Path(__file__).with_name("appflowy_folder.cjs")
    environment = {key: value for key, value in os.environ.items()
                   if key.upper() not in {"ARCHEAXIS_CORE_TOKEN", "NODE_OPTIONS"}}
    result = subprocess.run([node, str(helper), str(yjs.resolve(strict=True)), *arguments], input=update,
                            capture_output=True, timeout=20, check=False, env=environment)
    if result.returncode:
        raise ValueError("AppFlowy Folder operation failed: " + result.stderr.decode("utf-8", "replace")[:350])
    limit = SNAPSHOT_LIMIT if arguments else 2 * SNAPSHOT_LIMIT
    if not 0 < len(result.stdout) <= limit:
        raise ValueError("AppFlowy Folder operation exceeds its output budget")
    return result.stdout


def decode_update(update, node, yjs):
    return json.loads(transform_update(update, node, yjs))


def normalize(folder, sqlite_object_id):
    workspace, = folder["workspaces"]
    workspace_id = native_uuid(workspace["id"])
    if workspace_id != sqlite_object_id or folder["meta"]["current_workspace"] != workspace_id:
        raise ValueError("AppFlowy workspace identity does not match the selected SQLite snapshot")
    views = folder["views"]
    if not isinstance(views, dict) or not 1 <= len(views) <= MAX_VIEWS or workspace_id in views:
        raise ValueError("AppFlowy view count or identity is unsupported")
    bounded_name(workspace["name"])
    native_integer(workspace["created_at"])
    for ident, view in views.items():
        if (native_uuid(ident) != view["id"] or native_integer(view["layout"]) != "0"
                or view["bid"] not in {workspace_id, *views}):
            raise ValueError("only the verified AppFlowy plain-view layout and parent identities are supported")
        if not isinstance(view["desc"], str) or len(view["desc"].encode("utf-8")) > 8192:
            raise ValueError("invalid AppFlowy view description")
        bounded_name(view["name"])
        native_integer(view["created_at"])

    relations = folder["relation"]
    if set(relations) != {workspace_id, *views}:
        raise ValueError("AppFlowy relation keys do not match the workspace and views")
    children = {}
    incoming = set()
    for parent, refs in relations.items():
        children[parent] = []
        for ref in refs:
            child = ref["id"]
            if child not in views or child in incoming or views[child]["bid"] != parent:
                raise ValueError("AppFlowy parent and child records disagree")
            incoming.add(child)
            children[parent].append(child)

    order = []
    visited = set()

    def visit(ident):
        if ident in visited:
            raise ValueError("AppFlowy relation graph contains a cycle")
        visited.add(ident)
        for child in children[ident]:
            visit(child)
        order.append(ident)

    visit(workspace_id)
    if set(views) != incoming or visited != {workspace_id, *views}:
        raise ValueError("AppFlowy snapshot contains unreachable or unparented views")

    trash = {}
    for row in folder["trash"]:
        ident = row["id"]
        if ident not in views or ident in trash or row["workspace_id"] != workspace_id:
            raise ValueError("AppFlowy trash record does not match the selected workspace")
        trash[ident] = native_integer(row["created_at"])
    pointer = native_uuid(folder["meta"]["current_view"])
    if pointer not in views:
        raise ValueError("AppFlowy current-view pointer does not name a historical view")
    return workspace, views, children, trash, pointer, order


def store(call, name, raw):
    result = call("POST", "/api/v1/imports", core_client.import_request(name, raw))
    if result["sha256"] != digest(raw):
        raise ValueError("Core stored a different AppFlowy source revision")
    return {key: result[key] for key in ("source_id", "sha256")}


def paragraph(ident, text):
    return {"type": "paragraph", "attrs": {"block_id": ident}, "content": [{"type": "text", "text": text}]}


def import_folder(call, input_path, member, node, yjs):
    zip_bytes, db_bytes = read_member(input_path, member)
    row, update = read_snapshot(db_bytes)
    folder = decode_update(update, node, yjs)
    workspace, views, children, trash, pointer, order = normalize(folder, row["object_id"])
    source_zip = store(call, input_path.name, zip_bytes)
    source_db = store(call, PurePosixPath(member).name, db_bytes)
    source_update = store(call, "AppFlowy-" + row["snapshot_id"] + ".update", update)
    provenance = {**row, "sqlite_member": member,
                  "sources": {"zip": source_zip, "sqlite": source_db, "update": source_update}}
    documents = {}
    for ident in order:
        root = ident == workspace["id"]
        item = workspace if root else views[ident]
        relations = [{"id": "native-child-" + child, "kind": "related", "label": "AppFlowy historical child",
                      "target": {"kind": "document", "document_id": documents[child], "version": 1}}
                     for child in children[ident]]
        attrs = {"schema": SCHEMA, "workspace_id": workspace["id"], "uuid": ident,
                 "native_children": children[ident], "provenance": provenance}
        content = [paragraph("identity", f"AppFlowy historical {'workspace' if root else 'view'}: {item['name']}")]
        if root:
            attrs["last_opened"] = {"view_id": pointer, "in_trash": pointer in trash}
            content.append(paragraph("last-opened", f"Last-opened pointer: {views[pointer]['name']}"
                                     + (" (in historical trash)" if pointer in trash else "")))
            relations.extend({"id": "native-source-" + key, "kind": "related", "label": "AppFlowy original " + key,
                              "target": {"kind": "source", **source}}
                             for key, source in provenance["sources"].items())
        else:
            attrs.update({"native_parent": item["bid"], "in_trash": ident in trash,
                          "trash_recorded_at": trash.get(ident), "native_layout": native_integer(item["layout"])})
            content.append(paragraph("state", STATE_TRASHED if ident in trash else STATE_ACTIVE))
            if item["desc"]:
                content.append(paragraph("description", item["desc"]))
        attrs["created_at"] = native_integer(item["created_at"])
        editor = {"type": "doc", "attrs": {"appflowy_legacy_folder": attrs,
                  "archeaxis_relations": {"schema": "archeaxis.relations/v1", "relations": relations}},
                  "content": content}
        native_identity = json.dumps([source_zip["sha256"], member, row["snapshot_id"], ident]).encode("utf-8")
        request = "appflowy-v1-" + digest(native_identity)
        body = {"title": item["name"], "create_request_id": request, "source_id": source_update["source_id"],
                "source_revision": source_update["sha256"], "editor_json": editor}
        document = call("POST", DOCUMENTS, body)
        documents[ident] = document["document_id"]
    return {"schema": SCHEMA, "provenance": provenance, "workspace_id": workspace["id"],
            "documents": documents, "view_count": len(views), "trash_view_ids": sorted(trash),
            "last_opened": {"view_id": pointer, "in_trash": pointer in trash}, "scope": SCOPE}


def saved_view_name(base, selected):
    before = base["editor_json"]
    candidate = deepcopy(selected["editor_json"])
    marker = before["attrs"]["appflowy_legacy_folder"]
    if marker["uuid"] == marker["workspace_id"]:
        raise ValueError("select a historical AppFlowy view document for an editable return")
    prefix = "AppFlowy historical view: "
    identity = candidate["content"][0]
    text = identity["content"][0]["text"]
    if not text.startswith(prefix) or identity != paragraph("identity", text):
        raise ValueError("edit the plain name in the first AppFlowy view paragraph")
    candidate["content"][0] = before["content"][0]
    if candidate != before:
        raise ValueError("the selected version must change only the AppFlowy view name")
    return native_uuid(marker["uuid"]), bounded_name(text.removeprefix(prefix))


def saved_trash_restore(base, selected):
    before = base["editor_json"]
    marker = before["attrs"]["appflowy_legacy_folder"]
    if marker.get("in_trash") is not True or len(before["content"]) < 2:
        return None
    if before["content"][1] != paragraph("state", STATE_TRASHED):
        return None
    updated = deepcopy(before)
    updated["content"][1] = paragraph("state", STATE_ACTIVE)
    if updated != selected["editor_json"]:
        return None
    return native_uuid(marker["uuid"])


def updated_database(raw, snapshot, update):
    with closing(sqlite3.connect(":memory:")) as conn:
        conn.deserialize(raw)
        conn.execute("PRAGMA trusted_schema=OFF")
        if conn.execute(
            "SELECT 1 FROM sqlite_schema WHERE type='trigger' AND tbl_name='collab_snapshot'"
        ).fetchone():
            raise ValueError("AppFlowy Folder snapshots with write triggers cannot be returned")
        wrote = conn.execute(
            "UPDATE collab_snapshot SET data=? WHERE id=? AND object_id=? AND title='workspace' AND collab_type=''",
            (update, snapshot["snapshot_id"], snapshot["object_id"]),
        )
        if wrote.rowcount != 1:
            raise ValueError("the return must update exactly one original AppFlowy snapshot")
        conn.commit()
        result = conn.serialize()
    if len(result) > DB_LIMIT:
        raise ValueError("updated AppFlowy database exceeds its size limit")
    return result


def rewrite_archive(raw, member, replacement):
    target = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(raw)) as incoming, zipfile.ZipFile(target, "w") as outgoing:
        if any(member + suffix in incoming.namelist() for suffix in ("-wal", "-shm", "-journal")):
            raise ValueError("return requires the original AppFlowy database without SQLite sidecars")
        outgoing.comment = incoming.comment
        for stamp in incoming.infolist():
            payload = replacement if stamp.filename == member else incoming.read(stamp)
            outgoing.writestr(copy(stamp), payload)
    result = target.getvalue()
    if len(result) > ZIP_LIMIT:
        raise ValueError("updated AppFlowy ZIP exceeds its output limit")
    return result


def export_folder(call, document, version, output, node, yjs):
    if version < 1:
        raise ValueError("select a positive saved AppFlowy version")
    prefix = DOCUMENTS + "/" + quote(document, safe="") + "/versions/"
    original = call("GET", prefix + "1")
    marker = original["editor_json"].get("attrs", {}).get("appflowy_legacy_folder", {})
    if marker.get("schema") != SCHEMA:
        raise ValueError("select a document from an imported legacy AppFlowy Folder")
    provenance = marker["provenance"]
    sources = provenance["sources"]
    revision = sources["update"]
    if (original["source_id"], original["source_revision"]) != (revision["source_id"], revision["sha256"]):
        raise ValueError("saved AppFlowy document does not match its original Folder update")
    raw = original_bytes(call, sources["zip"]["source_id"], sources["zip"]["sha256"])
    changed = None
    restored = None
    if version > 1:
        if yjs is None:
            raise ValueError("the edited AppFlowy return requires --yjs")
        selected = call("GET", prefix + str(version))
        if (selected["source_id"], selected["source_revision"]) != (revision["source_id"], revision["sha256"]):
            raise ValueError("selected AppFlowy version changed its Folder source")
        restored = saved_trash_restore(original, selected)
        if restored is None:
            view, name = saved_view_name(original, selected)
        member = provenance["sqlite_member"]
        database = archive_member(raw, member)
        snapshot, update = read_snapshot(database)
        if (any(provenance[key] != snapshot[key] for key in snapshot)
                or digest(database) != sources["sqlite"]["sha256"] or digest(update) != revision["sha256"]):
            raise ValueError("original AppFlowy archive, database and Folder update do not agree")
        folder = decode_update(update, node, yjs)
        _, _, _, trash, _, _ = normalize(folder, snapshot["object_id"])
        operation = None
        if restored is not None:
            if restored not in trash or trash[restored] != marker["trash_recorded_at"]:
                raise ValueError("saved AppFlowy state does not match its original trash record")
            operation = ("restore", restored)
            folder["trash"] = [item for item in folder["trash"] if item["id"] != restored]
        elif name != folder["views"][view]["name"]:
            operation = ("rename", view, name)
            folder["views"][view]["name"] = name
            changed = view
        if operation is not None:
            edited = transform_update(update, node, yjs, *operation)
            if decode_update(edited, node, yjs) != folder:
                raise ValueError("AppFlowy Folder return changed another native field")
            raw = rewrite_archive(raw, member, updated_database(database, snapshot, edited))
    with output.open("xb") as stream:
        try:
            stream.write(raw)
        except BaseException:
            stream.close()
            output.unlink(missing_ok=True)
            raise
    report = {"schema": SCHEMA, "document_id": document, "version": version, "sha256": digest(raw),
              "renamed_view": changed, "scope": SCOPE}
    if restored is not None:
        report["restored_view"] = restored
        report["scope"] = (*SCOPE[:2], "Removed one original trash entry. View identity and hierarchy stay fixed.", SCOPE[3])
    return report


def main(argv=None, *, session=None):
    cli = argparse.ArgumentParser(description=__doc__)
    token = core_client.configure_cli_connection(cli, session)
    commands = cli.add_subparsers(dest="action", required=True)
    importer = commands.add_parser("import")
    importer.add_argument("zip", type=Path)
    importer.add_argument("--sqlite-member", required=True, help="exact path of the SQLite member within the ZIP")
    importer.add_argument("--node", default="node", help="Node.js executable")
    importer.add_argument("--yjs", required=True, type=Path, help="local yjs 13.6.28 npm package directory")
    exporter = commands.add_parser("export")
    exporter.add_argument("--document", required=True)
    exporter.add_argument("--version", type=int, default=1,
                          help="saved revision with one view rename or one original trash state restored")
    exporter.add_argument("--output", required=True, type=Path)
    exporter.add_argument("--node", default="node", help="Node.js executable for an edited return")
    exporter.add_argument("--yjs", type=Path, help="local yjs 13.6.28 directory for an edited return")
    args = cli.parse_args(argv)
    if not args.core:
        cli.error("pass --core or set ARCHEAXIS_CORE_BASE")

    def call(method, path, body=None):
        status, payload = core_client.call(args.core, method, path, token, body)
        if status not in (200, 201, 202):
            raise CoreError(method, path, status, payload)
        return payload

    try:
        if args.action == "import":
            result = import_folder(call, args.zip, args.sqlite_member, args.node, args.yjs)
        else:
            result = export_folder(call, args.document, args.version, args.output, args.node, args.yjs)
    except (OSError, ValueError, TypeError, KeyError, IndexError, AttributeError, zipfile.BadZipFile,
            RuntimeError, sqlite3.Error, subprocess.SubprocessError) as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""Boundary cases for the AppFlowy legacy Folder profile."""

import base64
import sqlite3
import zipfile
from copy import deepcopy

import pytest

from scripts.ingest import appflowy_exchange as exchange

WORKSPACE = "aaaaaaaa-0000-4000-8000-000000000001"
PARENT = "bbbbbbbb-0000-4000-8000-000000000002"
TRASH = "cccccccc-0000-4000-8000-000000000003"
SNAPSHOT = "dddddddd-0000-4000-8000-000000000004"
MEMBER = "data_dev/12345/flowy-database.db"
STAMP = {"nativeInteger": "1686297911"}
LAYOUT = {"nativeInteger": "0"}


def fixture():
    return {
        "workspaces": [{"id": WORKSPACE, "name": "Workspace", "created_at": STAMP}],
        "views": {
            PARENT: {"id": PARENT, "bid": WORKSPACE, "name": "Parent", "desc": "", "layout": LAYOUT,
                     "created_at": STAMP},
            TRASH: {"id": TRASH, "bid": PARENT, "name": "Hidden", "desc": "", "layout": LAYOUT,
                    "created_at": STAMP},
        },
        "relation": {WORKSPACE: [{"id": PARENT}], PARENT: [{"id": TRASH}], TRASH: []},
        "trash": [{"id": TRASH, "workspace_id": WORKSPACE, "created_at": STAMP}],
        "meta": {"current_workspace": WORKSPACE, "current_view": TRASH},
    }


def database():
    conn = sqlite3.connect(":memory:")
    try:
        conn.execute("CREATE TABLE collab_snapshot (id TEXT, object_id TEXT, title TEXT, desc TEXT, "
                     "collab_type TEXT, timestamp INTEGER, data BLOB)")
        conn.execute("INSERT INTO collab_snapshot VALUES (?, ?, 'workspace', '', '', 1686297911, x'0102')",
                     (SNAPSHOT, WORKSPACE))
        conn.commit()
        return conn.serialize()
    finally:
        conn.close()


def test_verified_snapshot_storage_has_separate_parent_trash_and_last_opened(tmp_path, monkeypatch):
    archive = tmp_path / "local-board.zip"
    with zipfile.ZipFile(archive, "w") as zipped:
        zipped.writestr(MEMBER, database())
    monkeypatch.setattr(exchange, "decode_update", lambda *_: fixture())
    posted = []

    def call(method, path, body):
        assert method == "POST"
        posted.append((path, body))
        if path == "/api/v1/imports":
            checksum = exchange.digest(base64.b64decode(body["content_base64"], validate=True))
            return {"source_id": "source-" + checksum, "sha256": checksum}
        return {"document_id": "doc-" + body["create_request_id"]}

    result = exchange.import_folder(call, archive, MEMBER, "unused-node", tmp_path)
    assert result["last_opened"] == {"view_id": TRASH, "in_trash": True}
    assert result["trash_view_ids"] == [TRASH]
    assert result["provenance"]["snapshot_id"] == SNAPSHOT
    assert len(result["provenance"]["sources"]) == 3
    docs = [body for path, body in posted if path == "/api/v1/documents"]
    assert [d["title"] for d in docs] == ["Hidden", "Parent", "Workspace"]
    hidden, parent, root = [doc["editor_json"]["attrs"] for doc in docs]
    assert hidden["appflowy_legacy_folder"]["in_trash"]
    assert hidden["appflowy_legacy_folder"]["native_parent"] == PARENT
    assert "last_opened" not in hidden["appflowy_legacy_folder"]
    assert parent["archeaxis_relations"]["relations"][0]["target"]["document_id"] == result["documents"][TRASH]
    assert root["archeaxis_relations"]["relations"][0]["target"]["document_id"] == result["documents"][PARENT]
    assert len(root["archeaxis_relations"]["relations"]) == 4
    assert root["appflowy_legacy_folder"]["last_opened"]["view_id"] == TRASH
    assert len({d["create_request_id"] for d in docs}) == 3
    assert all(len(d["create_request_id"]) <= 128 for d in docs)


def test_unsupported_snapshot_rejected_before_originals_or_docs_are_written(tmp_path, monkeypatch):
    archive = tmp_path / "local-board.zip"
    with zipfile.ZipFile(archive, "w") as zipped:
        zipped.writestr(MEMBER, database())
    unsupported = fixture()
    unsupported["views"][PARENT]["layout"] = {"nativeInteger": "4"}
    monkeypatch.setattr(exchange, "decode_update", lambda *_: unsupported)
    writes = []
    with pytest.raises(ValueError, match="plain-view layout"):
        exchange.import_folder(lambda *args: writes.append(args), archive, MEMBER, "unused-node", tmp_path)
    assert writes == []


@pytest.mark.parametrize("failure", ["parent", "pointer", "duplicate_trash"])
def test_inconsistent_native_references_do_not_make_a_projection(failure):
    folder = deepcopy(fixture())
    if failure == "parent":
        folder["views"][TRASH]["bid"] = WORKSPACE
    elif failure == "pointer":
        folder["meta"]["current_view"] = SNAPSHOT
    else:
        folder["trash"].append(folder["trash"][0].copy())
    with pytest.raises(ValueError):
        exchange.normalize(folder, WORKSPACE)


def test_saved_view_return_allows_only_its_plain_name_change():
    base = {"editor_json": {
        "type": "doc",
        "attrs": {"appflowy_legacy_folder": {"uuid": PARENT, "workspace_id": WORKSPACE}},
        "content": [exchange.paragraph("identity", "AppFlowy historical view: Parent"),
                    exchange.paragraph("state", "Original state")],
    }}
    edited = deepcopy(base)
    edited["editor_json"]["content"][0] = exchange.paragraph("identity", "AppFlowy historical view: 入门")
    assert exchange.saved_view_name(base, edited) == (PARENT, "入门")
    edited["editor_json"]["content"][1] = exchange.paragraph("state", "Other change")
    with pytest.raises(ValueError, match="only the AppFlowy view name"):
        exchange.saved_view_name(base, edited)


def test_replaces_only_the_selected_snapshot_payload():
    raw = database()
    before, update = exchange.read_snapshot(raw)
    after = exchange.updated_database(raw, before, b"changed")
    assert update == b"\x01\x02"
    assert exchange.read_snapshot(after) == (before, b"changed")
    assert exchange.read_snapshot(raw) == (before, update)

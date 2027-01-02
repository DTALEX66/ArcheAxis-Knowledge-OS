"""AXW-094A: open-exchange manifest/export tests.

Verifies:
- mixed-kind export writes files + manifest with hashes and loss notes;
- verification passes on an intact export and re-hashes every file;
- corruption, missing files, partial exports and schema drift fail with
  explicit messages;
- empty exports are refused;
- the live-store bridge collects raw/evidence/learning artifacts.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pytest

from app.exchange.export import (
    ExportError,
    export_knowledge_exchange,
    extract_exchange_items,
    import_knowledge_exchange,
    verify_export,
)


def _mixed_payload() -> dict[str, object]:
    return {
        "raw_assets": {"sha256:aaa": b"raw bytes"},
        "evidence": {
            "ev_1": {"raw_sha256": "sha256:aaa", "locator": {"page": 1}},
        },
        "relations": [{"claim_id": "cl_1", "evidence_id": "ev_1", "kind": "supports"}],
        "learning": {"deck/note.md": b"# note"},
        "ai_assets": {"kmu_1": {"source": "derived", "status": "candidate"}},
    }


def test_export_roundtrip_verifies(tmp_path: Path) -> None:
    dest = tmp_path / "exchange"
    manifest = export_knowledge_exchange(destination=dest, **_mixed_payload())

    assert manifest["schema_version"] == "v1"
    # raw(1) + evidence(1) + relations(1, kind=evidence) + learning(1) + ai_asset(1)
    assert manifest["item_count"] == 5
    kinds = {item["kind"] for item in manifest["items"]}
    assert kinds == {"raw", "evidence", "learning", "ai_asset"}

    result = verify_export(dest)
    assert result["valid"] is True
    assert result["verified_items"] == 5
    # Every file on disk re-hashes to the manifest's digest (verify_export
    # already proved this; double-check the raw item path mapping).
    raw_item = next(i for i in manifest["items"] if i["kind"] == "raw")
    assert raw_item["path"] == "raw/sha256:aaa"
    assert (dest / raw_item["path"]).read_bytes() == b"raw bytes"


def test_verify_detects_corruption(tmp_path: Path) -> None:
    dest = tmp_path / "exchange"
    export_knowledge_exchange(destination=dest, **_mixed_payload())

    corrupted = dest / "learning" / "deck" / "note.md"
    corrupted.write_bytes(b"tampered")
    with pytest.raises(ExportError, match="hash mismatch"):
        verify_export(dest)


def test_verify_detects_missing_file(tmp_path: Path) -> None:
    dest = tmp_path / "exchange"
    export_knowledge_exchange(destination=dest, **_mixed_payload())

    (dest / "evidence" / "ev_1.json").unlink()
    with pytest.raises(ExportError, match="missing file"):
        verify_export(dest)


def test_verify_detects_manifest_tamper(tmp_path: Path) -> None:
    dest = tmp_path / "exchange"
    export_knowledge_exchange(destination=dest, **_mixed_payload())

    # Modify a payload file AND the manifest body so the manifest self-hash
    # no longer matches its own recomputation.
    (dest / "ai_asset" / "kmu_1.json").write_text("{}", encoding="utf-8")
    with pytest.raises(ExportError, match="hash mismatch"):
        verify_export(dest)


def test_verify_detects_partial_export(tmp_path: Path) -> None:
    dest = tmp_path / "exchange"
    dest.mkdir()
    (dest / "raw").mkdir()
    (dest / "raw" / "sha256:aaa").write_bytes(b"raw bytes")  # files but no manifest
    with pytest.raises(ExportError, match="manifest.json missing"):
        verify_export(dest)


def test_verify_rejects_schema_drift(tmp_path: Path) -> None:
    dest = tmp_path / "exchange"
    export_knowledge_exchange(destination=dest, **_mixed_payload())

    manifest_path = dest / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["schema_version"] = "v2"
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
    with pytest.raises(ExportError, match="unsupported schema version"):
        verify_export(dest)


def test_empty_export_refused(tmp_path: Path) -> None:
    with pytest.raises(ExportError, match="nothing to export"):
        export_knowledge_exchange(destination=tmp_path / "empty")


def test_nonempty_destination_refused_without_overwrite(tmp_path: Path) -> None:
    dest = tmp_path / "occupied"
    dest.mkdir()
    (dest / "stale.txt").write_text("x", encoding="utf-8")
    with pytest.raises(ExportError, match="not empty"):
        export_knowledge_exchange(destination=dest, raw_assets={"a": b"b"})


def test_store_bridge_collects_artifacts(tmp_path: Path) -> None:
    raw_root = tmp_path / "raw"
    (raw_root / "originals").mkdir(parents=True)
    # Windows forbids ":" in file names; real store digests are hex, so use
    # a plain hex name here.
    (raw_root / "originals" / "abc123").write_bytes(b"original")

    learning_root = tmp_path / "learning"
    (learning_root / "deck").mkdir(parents=True)
    (learning_root / "deck" / "note.md").write_text("# note", encoding="utf-8")

    ai_asset_root = tmp_path / "ai-assets"
    ai_asset_root.mkdir()
    (ai_asset_root / "rule.json").write_text(
        '{"asset":{"unit_id":"rule"},"evidence_binding":{"source_record_ids":["s1"]}}',
        encoding="utf-8",
    )

    payload = extract_exchange_items(
        raw_root=raw_root,
        learning_root=learning_root,
        ai_asset_root=ai_asset_root,
    )
    assert payload["raw_assets"] == {"abc123": b"original"}
    assert payload["learning"] == {"deck/note.md": b"# note"}
    assert payload["ai_assets"]["rule"]["asset"]["unit_id"] == "rule"

    dest = tmp_path / "exchange"
    manifest = export_knowledge_exchange(destination=dest, **payload)
    assert manifest["item_count"] == 3
    verify_export(dest)


def test_store_bridge_collects_current_raw_asset_store_layout(tmp_path: Path) -> None:
    raw_root = tmp_path / "raw-assets"
    raw_root.mkdir()
    digest = "a" * 64
    (raw_root / digest).write_bytes(b"original")
    (raw_root / "_metadata").mkdir()

    payload = extract_exchange_items(raw_root=raw_root)

    assert payload["raw_assets"] == {digest: b"original"}


def test_verified_exchange_imports_into_fresh_four_library_workspace(tmp_path: Path) -> None:
    source = tmp_path / "exchange"
    raw_digest = "b" * 64
    export_knowledge_exchange(
        destination=source,
        raw_assets={raw_digest: b"original"},
        evidence={"ev_1": {"raw_sha256": raw_digest, "locator": {"page": 1}}},
        learning={"Learning/note.md": b"# Imported learning\n"},
        ai_assets={"rule": {"asset": {"unit_id": "rule"}}},
    )

    result = import_knowledge_exchange(
        source=source,
        workspace_parent=tmp_path / "isolated",
        workspace_name="imported",
    )

    from shared.workspace_manifest import load

    workspace_root = tmp_path / "isolated" / "imported"
    manifest = load(result["workspace_manifest"])
    assert result["status"] == "imported_untrusted"
    assert result["imported_items"] == 4
    assert (Path(manifest.domains["source_archive"].path) / "raw-assets" / raw_digest).read_bytes() == b"original"
    assert (Path(manifest.domains["human_learning_vault"].path) / "Learning" / "note.md").read_bytes() == b"# Imported learning\n"
    assert (Path(manifest.domains["ai_asset_vault"].path) / "rule.json").is_file()
    receipt = json.loads(Path(result["receipt_path"]).read_text(encoding="utf-8"))
    assert receipt["status"] == "imported_untrusted"
    assert all(item["sha256"] for item in receipt["imported_items"])
    assert Path(result["receipt_path"]).is_relative_to(workspace_root)


def test_exchange_import_requires_fresh_workspace_destination(tmp_path: Path) -> None:
    source = tmp_path / "exchange"
    export_knowledge_exchange(destination=source, raw_assets={"c" * 64: b"original"})
    parent = tmp_path / "isolated"
    import_knowledge_exchange(source=source, workspace_parent=parent, workspace_name="imported")

    with pytest.raises(ExportError, match="fresh workspace"):
        import_knowledge_exchange(source=source, workspace_parent=parent, workspace_name="imported")


def test_exchange_import_rejects_unsafe_manifest_before_creating_workspace(tmp_path: Path) -> None:
    source = tmp_path / "exchange"
    export_knowledge_exchange(destination=source, raw_assets={"d" * 64: b"original"})
    manifest_path = source / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["items"][0]["path"] = "../outside"
    body = {key: value for key, value in manifest.items() if key != "manifest_sha256"}
    manifest["manifest_sha256"] = hashlib.sha256(
        json.dumps(body, ensure_ascii=False, sort_keys=True, indent=2).encode("utf-8")
    ).hexdigest()
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")

    parent = tmp_path / "isolated"
    with pytest.raises(ExportError, match="unsafe exchange relative path"):
        import_knowledge_exchange(source=source, workspace_parent=parent, workspace_name="blocked")
    assert not (parent / "blocked").exists()


def test_exchange_import_preserves_dotted_evidence_ids(tmp_path: Path) -> None:
    source = tmp_path / "exchange"
    evidence = {
        "research.note.v1": {"locator": {"page": 1}},
        "research.note.v2": {"locator": {"page": 2}},
    }
    manifest = export_knowledge_exchange(destination=source, evidence=evidence)
    result = import_knowledge_exchange(
        source=source,
        workspace_parent=tmp_path / "isolated",
        workspace_name="dotted-evidence",
    )
    from shared.workspace_manifest import load

    workspace = load(result["workspace_manifest"])
    imported = Path(workspace.domains["evidence_ledger"].path) / "imported-exchange"
    assert result["status"] == "imported_untrusted"
    assert result["imported_items"] == len(evidence)
    receipt = json.loads(Path(result["receipt_path"]).read_text(encoding="utf-8"))
    by_id = {item["id"]: item for item in receipt["imported_items"]}
    assert set(by_id) == set(evidence)
    for row in manifest["items"]:
        item_id = row["id"]
        destination = imported / "evidence" / (item_id + ".json")
        assert destination.read_bytes() == (source / row["path"]).read_bytes()
        assert by_id[item_id]["sha256"] == row["sha256"]
        assert Path(by_id[item_id]["destination"]).name == item_id + ".json"


def test_exchange_import_roundtrip_preserves_nested_dotted_ai_asset_ids(tmp_path: Path) -> None:
    vault = tmp_path / "original-ai"
    folder = vault / "course"
    folder.mkdir(parents=True)
    assets = {
        "rule.v1.json": {"status": "candidate", "text": "version one"},
        "rule.v2.json": {"status": "candidate", "text": "version two"},
        "single.json": {"status": "candidate", "text": "plain identity"},
    }
    for filename, value in assets.items():
        (folder / filename).write_text(json.dumps(value), encoding="utf-8")
    payload = extract_exchange_items(ai_asset_root=vault)
    assert set(payload["ai_assets"]) == {"course/rule.v1", "course/rule.v2", "course/single"}

    source = tmp_path / "exchange"
    manifest = export_knowledge_exchange(destination=source, **payload)
    result = import_knowledge_exchange(
        source=source,
        workspace_parent=tmp_path / "isolated",
        workspace_name="dotted-ai",
    )
    from shared.workspace_manifest import load

    workspace = load(result["workspace_manifest"])
    imported = Path(workspace.domains["ai_asset_vault"].path) / "course"
    assert result["status"] == "imported_untrusted"
    assert result["imported_items"] == len(assets)
    receipt = json.loads(Path(result["receipt_path"]).read_text(encoding="utf-8"))
    by_id = {item["id"]: item for item in receipt["imported_items"]}
    assert set(by_id) == set(payload["ai_assets"])
    assert {p.name for p in imported.iterdir()} == set(assets)
    for row in manifest["items"]:
        item_id = row["id"]
        destination = imported / (Path(item_id).name + ".json")
        assert destination.read_bytes() == (source / row["path"]).read_bytes()
        assert by_id[item_id]["sha256"] == row["sha256"]


def test_exchange_import_route_reports_actual_imported_item_count(tmp_path: Path, monkeypatch) -> None:
    from importlib import import_module
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    workspace_router = import_module("app.workspace.router")
    data = tmp_path / "data"
    source = data / "exchange" / "packet"
    export_knowledge_exchange(
        destination=source,
        raw_assets={"e" * 64: b"original"},
        ai_assets={"rule": {"status": "candidate"}},
    )
    monkeypatch.setattr(workspace_router, "resolve_runtime_path", lambda _name: data)
    # Synthetic local launch credential: exercise the existing route write gate,
    # not an unprotected/direct function call or a production account.
    monkeypatch.setenv("ARCHEAXIS_DESKTOP_LAUNCH_TOKEN", "exchange-route-fixture-token")
    monkeypatch.setenv("ARCHEAXIS_DESKTOP_WRITE_SCOPES", "workspace:write")
    app = FastAPI()
    app.include_router(workspace_router.router)
    client = TestClient(app)
    request = {"name": "packet", "workspace_name": "imported"}
    denied = client.post("/workspace/api/exchange/import", json=request)
    assert denied.status_code == 403
    assert not (tmp_path / "imported").exists()

    response = client.post(
        "/workspace/api/exchange/import",
        json=request,
        headers={
            "x-archeaxis-launch-token": "exchange-route-fixture-token",
            "x-archeaxis-scopes": "workspace:write",
            "idempotency-key": "exchange-route-fixture",
        },
    )
    assert response.status_code == 200, response.text
    receipt_path = tmp_path / "imported" / "evidence_ledger" / "imported-exchange" / "import-receipt.json"
    receipt = json.loads(receipt_path.read_text(encoding="utf-8"))
    assert receipt["status"] == "imported_untrusted"
    assert response.json()["item_count"] == len(receipt["imported_items"]) == 2
    assert Path(response.json()["workspace_path"]) == tmp_path / "imported"

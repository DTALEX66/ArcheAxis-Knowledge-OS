from __future__ import annotations

import hashlib
import json
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXPECTED_DEVELOPMENT_VERSION = "0.1.1"


def test_development_version_is_one_truth_across_runtime_and_desktop_surfaces() -> None:
    manifest = json.loads((ROOT / "app/release-manifest.json").read_text(encoding="utf-8"))
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    package = json.loads((ROOT / "desktop/package.json").read_text(encoding="utf-8"))
    package_lock = json.loads((ROOT / "desktop/package-lock.json").read_text(encoding="utf-8"))
    tauri = json.loads((ROOT / "desktop/src-tauri/tauri.conf.json").read_text(encoding="utf-8"))
    cargo = tomllib.loads((ROOT / "desktop/src-tauri/Cargo.toml").read_text(encoding="utf-8"))
    frontend = json.loads((ROOT / "frontend/package.json").read_text(encoding="utf-8"))
    frontend_lock = json.loads((ROOT / "frontend/package-lock.json").read_text(encoding="utf-8"))
    formal_tauri = json.loads((ROOT / "src-tauri/tauri.conf.json").read_text(encoding="utf-8"))
    formal_cargo = tomllib.loads((ROOT / "src-tauri/Cargo.toml").read_text(encoding="utf-8"))
    release_workflow = (ROOT / ".github/workflows/release.yml").read_text(encoding="utf-8")
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    status = (ROOT / "docs/history/repository-consolidation-20261019/legacy-docs/PROJECT_STATUS.md").read_text(encoding="utf-8")
    lifecycle = (ROOT / "desktop/scripts/verify_nsis_install.ps1").read_text(encoding="utf-8")

    assert manifest["product"]["version"] == EXPECTED_DEVELOPMENT_VERSION
    assert project["project"]["version"] == EXPECTED_DEVELOPMENT_VERSION
    assert package["version"] == EXPECTED_DEVELOPMENT_VERSION
    assert package_lock["version"] == EXPECTED_DEVELOPMENT_VERSION
    assert package_lock["packages"][""]["version"] == EXPECTED_DEVELOPMENT_VERSION
    assert tauri["version"] == EXPECTED_DEVELOPMENT_VERSION
    assert cargo["package"]["version"] == EXPECTED_DEVELOPMENT_VERSION
    assert frontend["version"] == EXPECTED_DEVELOPMENT_VERSION
    assert frontend_lock["version"] == EXPECTED_DEVELOPMENT_VERSION
    assert frontend_lock["packages"][""]["version"] == EXPECTED_DEVELOPMENT_VERSION
    assert formal_tauri["version"] == EXPECTED_DEVELOPMENT_VERSION
    assert formal_cargo["package"]["version"] == EXPECTED_DEVELOPMENT_VERSION
    assert f"--version {EXPECTED_DEVELOPMENT_VERSION}" not in release_workflow  # dynamic since AXW-REL-002
    assert "--version ${{ steps.resolve_version.outputs.release_version }}" in release_workflow
    assert "ArcheAxis.Knowledge-v${{ steps.resolve_version.outputs.release_version }}-Windows-x64-Setup.exe" in release_workflow
    assert f"`frontend/package.json` 的源码版本为 `{EXPECTED_DEVELOPMENT_VERSION}`" in readme
    assert "不据此宣称该版本已发布、安装或完成整体验收" in readme
    assert "源码版本为 `0.6.14`" in status  # Frozen historical status, not the current version.
    assert "V0.1.1 BETA（内部测试版）" in readme
    for config in (formal_tauri, tauri):
        assert "V0.1.1 BETA（内部测试版）" in config["bundle"]["shortDescription"]
        assert "V0.1.1 BETA（内部测试版）" in config["bundle"]["copyright"]
    assert formal_tauri["identifier"] == "com.archeaxis.workspace"
    assert formal_tauri["productName"] == manifest["product"]["english_name"] == "ArcheAxis Knowledge"
    assert "productEdition" in (ROOT / "frontend/src/spaces/StitchSettingsSpace.tsx").read_text(encoding="utf-8")
    for prefix in ("src-tauri", "desktop/src-tauri"):
        locked = tomllib.loads((ROOT / prefix / "Cargo.lock").read_text(encoding="utf-8"))
        root_crate = tomllib.loads((ROOT / prefix / "Cargo.toml").read_text(encoding="utf-8"))["package"]
        assert [p["version"] for p in locked["package"] if p["name"] == root_crate["name"]] == [EXPECTED_DEVELOPMENT_VERSION]
    assert formal_tauri["bundle"]["windows"]["allowDowngrades"] is False
    assert tauri["bundle"]["windows"]["allowDowngrades"] is False
    assert f'summary["version"] == "{EXPECTED_DEVELOPMENT_VERSION}"' in lifecycle
    assert f'summary["tag"] == "v{EXPECTED_DEVELOPMENT_VERSION}"' in lifecycle


def test_beta_locks_and_offline_verifiers_match_the_project_version() -> None:
    from shared.config import _DEFAULTS

    lock = (ROOT / "uv.lock").read_bytes()
    editable = [p for p in tomllib.loads(lock.decode())["package"] if p["source"] == {"editable": "."}]
    assert [(p["name"], p["version"]) for p in editable] == [
        ("archeaxis-workspace", EXPECTED_DEVELOPMENT_VERSION)
    ]
    manifest = json.loads((ROOT / "app/release-manifest.json").read_text(encoding="utf-8"))
    digest = hashlib.sha256(lock).hexdigest()
    assert manifest["dependency_lock"]["digest"] == digest
    adapter = (ROOT / "app/ingestion/ocr_adapter.py").read_text(encoding="utf-8")
    assert f'EXPECTED_OCR_LOCK_SHA256 = "{digest}"' in adapter.splitlines()
    assert _DEFAULTS["app"]["version"] == EXPECTED_DEVELOPMENT_VERSION
    verifier = (ROOT / "desktop/scripts/verify_zip_distributions.ps1").read_text(encoding="utf-8")
    assert f"$version.release.tag -ne 'v{EXPECTED_DEVELOPMENT_VERSION}'" in verifier
    assert f"$status.release.version -ne '{EXPECTED_DEVELOPMENT_VERSION}'" in verifier


def test_source_release_remains_private_beta() -> None:
    manifest = json.loads((ROOT / "app/release-manifest.json").read_text(encoding="utf-8"))
    assert manifest["release"] == {
        "status": "unreleased",
        "channel": "beta",
        "public": False,
    }


def test_stale_pre_alpha_version_does_not_remain_in_current_truth_docs() -> None:
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    status = (ROOT / "docs/history/repository-consolidation-20261019/legacy-docs/PROJECT_STATUS.md").read_text(encoding="utf-8")
    assert "**当前版本**：`0.4.2`" not in readme
    assert "源码版本为 `0.4.2`" not in status

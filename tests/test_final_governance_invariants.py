"""Invariants for the 2026-12-26 final governance, archive and license closure."""

from __future__ import annotations

import hashlib
import json
import subprocess
import sys
from pathlib import Path

import yaml
import pytest

from scripts import check_repository_conventions as scanner

ROOT = Path(__file__).resolve().parents[1]
RESEARCH = ROOT / "reports/history/aaos-research-20261225"
MANIFEST = ROOT / "config/governance/repository-governance-20261226.json"
AUTHORITY = ROOT / "DIRECTORY_AUTHORITY.yaml"
CREATIVOMA_BLOB = "5b11cef712315026d7db0607dd7452dd02fcaeda"
CREATIVOMA_SHA256 = "b9fc44f0234ca3cb245f7167fec94c6431d857844cd816456617ced862684c03"
CREATIVOMA = (
    "frontend/public/Creativoma-liquid-glass-LICENSE.txt",
    "frontend/src/design-system/vendor/creativoma/LICENSE",
)


def _git(*args: str) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True)


def test_public_research_archive_manifest_matches_all_members_and_readme() -> None:
    manifest = json.loads((RESEARCH / "PUBLIC-ARCHIVE-MANIFEST.json").read_bytes())
    entries = manifest["entries"]
    assert len(entries) == 26
    files = {path.relative_to(RESEARCH).as_posix() for path in RESEARCH.rglob("*") if path.is_file()}
    assert files == {entry["path"] for entry in entries} | {"README.md", "PUBLIC-ARCHIVE-MANIFEST.json"}
    exact = 0
    for entry in entries:
        raw = (RESEARCH / entry["path"]).read_bytes()
        assert len(raw) == entry["archive_bytes"], entry["path"]
        assert hashlib.sha256(raw).hexdigest() == entry["archive_sha256"], entry["path"]
        if entry["status"] == "EXACT_ORIGINAL_BYTES":
            exact += 1
            assert entry["archive_bytes"] == entry["original_bytes"], entry["path"]
            assert entry["archive_sha256"] == entry["original_sha256"], entry["path"]
    assert exact == 13
    readme = (RESEARCH / "README.md").read_bytes()
    generated = manifest["generated_readme"]
    assert len(readme) == generated["bytes"]
    assert hashlib.sha256(readme).hexdigest() == generated["sha256"]


def test_sideglass_reference_pins_match_the_visual_source_index() -> None:
    index = json.loads((ROOT / "docs/current/AAOS-VISUAL-SOURCE-INDEX.json").read_text(encoding="utf-8"))
    refs = index["reference_inputs"]
    assert len(refs) == 3
    for ref in refs:
        raw = (ROOT / ref["path"]).read_bytes()
        assert len(raw) == ref["bytes"]
        assert hashlib.sha256(raw).hexdigest() == ref["sha256"]
        assert scanner._PRESERVED_EXACT_ORIGINALS[ref["path"]] == ref["sha256"]


def test_creativoma_license_and_its_two_copies_remain_byte_identical() -> None:
    raws = []
    for relative in CREATIVOMA:
        raw = (ROOT / relative).read_bytes()
        raws.append(raw)
        assert len(raw) == 1077
        assert hashlib.sha256(raw).hexdigest() == CREATIVOMA_SHA256
        assert hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest() == CREATIVOMA_BLOB
        assert scanner._PRESERVED_EXACT_ORIGINALS[relative] == CREATIVOMA_SHA256
    assert raws[0] == raws[1]
    notice = (ROOT / "THIRD_PARTY_NOTICES.md").read_text(encoding="utf-8")
    assert CREATIVOMA_BLOB in notice
    assert CREATIVOMA_SHA256 in notice
    assert "461ade2859300ac5f4ece8bfeacf80570f72a968" in notice
    assert all(relative in notice for relative in CREATIVOMA)
    provenance = [
        ROOT / "frontend/public/Creativoma-liquid-glass-PROVENANCE.md",
        ROOT / "frontend/src/design-system/vendor/creativoma/PROVENANCE.md",
    ]
    assert provenance[0].read_bytes() == provenance[1].read_bytes()


def test_governance_deny_rules_cover_the_manifest_and_retired_paths_stay_out() -> None:
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    authority = yaml.safe_load(AUTHORITY.read_text(encoding="utf-8"))
    yaml_denies = {
        rule["path"] for rule in authority["authorities"]
        if rule.get("write_mode") == "deny-commit"
    }
    manifest_denies = {
        pattern for retirement in manifest["retirements"]
        for pattern in retirement.get("deny_commit", [])
    }
    assert len(manifest_denies) == 46
    assert manifest_denies <= yaml_denies, sorted(manifest_denies - yaml_denies)
    tracked = {
        p.decode("utf-8") for p in _git("-c", "core.quotepath=false", "ls-files", "-z").stdout.split(b"\0") if p
    }
    for pattern in manifest_denies:
        prefix = pattern[:-2] if pattern.endswith("/**") else pattern
        assert not [path for path in tracked if path == prefix or path.startswith(prefix + "/")], pattern
    for path in scanner._PRESERVED_PACKAGE_MEMBER_HASHES:
        assert (ROOT / path).is_file(), f"preserved pin points at an absent path: {path}"


@pytest.mark.parametrize("fault", ["none", "truncated", "tree", "repository", "missing", "duplicate",
                                    "wrong_blob", "wrong_local_size", "invalid_size"])
def test_partial_archive_checkout_must_still_match_the_entire_tree(fault):
    from scripts.maintenance.check_repository_governance import check_tree_metadata
    tree = "a" * 40
    local = {"one": ("b" * 40, 12), "sub/two": ("c" * 40, None)}
    rows = [{"path": k, "sha": oid, "type": "blob", "size": size or 21} for k, (oid, size) in local.items()]
    meta = {"sha": tree, "url": f"https://api.github.com/repos/DTALEX66/ArcheAxis-Knowledge-OS/git/trees/{tree}",
            "truncated": False, "tree": rows}
    if fault == "none":
        assert check_tree_metadata(meta, tree, local) == {"one": 12, "sub/two": 21}
        return
    if fault == "truncated":
        meta["truncated"] = True
    elif fault == "tree":
        meta["sha"] = "d" * 40
    elif fault == "repository":
        meta["url"] = "https://example.invalid/"
    elif fault == "missing":
        rows.pop()
    elif fault == "duplicate":
        rows.append(rows[-1])
    elif fault == "wrong_blob":
        rows[-1]["sha"] = "e" * 40
    elif fault == "wrong_local_size":
        rows[0]["size"] = 13
    elif fault == "invalid_size":
        rows[-1]["size"] = True
    with pytest.raises(ValueError):
        check_tree_metadata(meta, tree, local)


def test_historical_intake_stays_in_the_archive_only() -> None:
    from scripts.maintenance.check_repository_governance import check_historical_intake

    data = json.loads((ROOT / "config/governance/historical-intake-20261228.json").read_bytes())
    for item in data["entries"]:
        path = "workspace/intake/" + item["path"]
        assert not (ROOT / path).exists()
        with pytest.raises(ValueError, match="re-entered"):
            check_historical_intake({path.upper()}, require_archive=False)


def test_repository_governance_gate_passes_on_the_tracked_tree() -> None:
    result = subprocess.run(
        [sys.executable, "-B", str(ROOT / "scripts/maintenance/check_repository_governance.py")],
        cwd=ROOT, capture_output=True, text=True, encoding="utf-8",
    )
    assert result.returncode == 0, result.stdout + result.stderr

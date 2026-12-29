"""H01 local source regressions against the real registered input CSVs/ledger.

No copied fixture baseline is generated. Missing local registered source bytes fail
collection/setup honestly; this gate is not an automatically enabled cloud-CI gate.
"""
from __future__ import annotations

import copy
import importlib.util
import os
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts/ci/check_h01_source_trace.py"
spec = importlib.util.spec_from_file_location("h01_source_gate", SCRIPT)
assert spec and spec.loader
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)


@pytest.fixture(scope="module")
def current_sources():
    if os.environ.get("CI") and not os.environ.get("AAOS_H01_REPO"):
        pytest.skip("H01 original containers are owner-local; cloud tests do not qualify local preservation. Supply AAOS_H01_REPO explicitly to require this gate.")
    repo = Path(os.environ.get("AAOS_H01_REPO", str(ROOT)))
    scope = gate.owning_root(repo)
    trace = Path(os.environ.get("AAOS_H01_TRACE", str(repo / gate.TRACE)))
    document = gate.load(trace, scope)
    # This loads original96 CSV, independent186 JSON, original270 ledger,
    # original97 CSV and source6 bytes, rather than trusting projection counts.
    assert gate.validate(document, repo, scope) == []
    return repo, scope, document


def problems(current_sources, mutation):
    repo, scope, baseline = current_sources
    document = copy.deepcopy(baseline)
    mutation(document)
    return gate.validate(document, repo, scope)


def test_real_input_source_preservation_and_96_22_270_coverage(current_sources):
    repo, scope, document = current_sources
    assert gate.validate(document, repo, scope) == []


def test_missing_historical_locator_cannot_hide_270_coverage(current_sources):
    result = problems(current_sources, lambda d: d["source_locators"].pop(0))
    assert any("426 unique" in item for item in result)
    assert any("old source row hash" in item for item in result)


def test_duplicate_namespace_locator_fails(current_sources):
    def mutate(d):
        d["source_locators"].append(copy.deepcopy(d["source_locators"][0]))
    assert any("426 unique" in item for item in problems(current_sources, mutate))


def test_original96_row_hash_tamper_fails(current_sources):
    def mutate(d):
        next(row for row in d["source_locators"] if row["source_locator_key"] == "FINAL-20261009:R003")["source_row_sha256"] = "0" * 64
    assert any("original96 row hash: R003" in item for item in problems(current_sources, mutate))


def test_invented_target_or_erased_disposition_fails(current_sources):
    def mutate(d):
        d["source_locators"][0]["target_slices"] = ["NOT_A_TASK"]
        d["source_locators"][0]["reason"] = ""
    result = problems(current_sources, mutate)
    assert any("old destination/reason preservation" in item for item in result)
    assert any("unknown target slice" in item for item in result)


def test_missing_original_page_row_fails(current_sources):
    assert any("22 original" in item for item in problems(current_sources, lambda d: d["page_coverage"].pop()))


def test_missing_or_false_pass_child_fails(current_sources):
    def mutate(d):
        d["design_source_signals"].pop()
        d["design_source_signals"][0]["implementation_qualification"] = "PASS"
    result = problems(current_sources, mutate)
    assert any("186 source-signal" in item for item in result)
    assert any("design false qualification" in item for item in result)


def test_invented_independent_lexical_match_fails(current_sources):
    def mutate(d):
        d["design_source_signals"][0]["independent_exact_text_sources"] = ["invented-source.md"]
    assert any("independent lexical signal" in item for item in problems(current_sources, mutate))


def test_source_container_hash_tamper_fails(current_sources):
    def mutate(d):
        d["independent_source_readback"][0]["sha256"] = "0" * 64
        d["input_bindings"]["source_register"]["sha256"] = "0" * 64
    result = problems(current_sources, mutate)
    assert any("six source byte preservation" in item for item in result)
    assert any("source binding: source_register" in item for item in result)


def test_97_table_never_claims_all_original_bodies_or_public_artifacts(current_sources):
    def mutate(d):
        d["asset_read_scope"]["all97_original_bodies_verified"] = True
        d["evidence_references"][-1]["publication"] = "PUBLIC"
    result = problems(current_sources, mutate)
    assert "97 false body verification" in result
    assert "local artifact claimed public" in result


def test_wrong_current_authority_or_progress_db_fails(current_sources):
    def mutate(d):
        d["current_authority"]["active_taskpack"] = "docs/authority/taskpack-0919-r6"
        d["source_locators"][0]["completed"] = True
    result = problems(current_sources, mutate)
    assert "current authority routing" in result
    assert "second progress database field" in result


def test_outside_and_private_sources_rejected_before_stat(monkeypatch, tmp_path):
    def forbidden_stat(self):
        raise AssertionError(f"forbidden target was probed: {self}")
    monkeypatch.setattr(Path, "lstat", forbidden_stat)
    for path in (tmp_path.parent / "outside.txt", tmp_path / ".codex/sessions/item.json", tmp_path / "../outside.txt", tmp_path / ".env"):
        with pytest.raises(ValueError):
            gate.safe_path(path, tmp_path)


def test_source_root_cannot_widen_project_boundary(current_sources):
    repo, scope, document = current_sources
    with pytest.raises(ValueError, match="project owning root"):
        gate.validate(document, repo, scope.parent)


def test_retirement_never_exempts_a_missing_input(current_sources, monkeypatch):
    repo, scope, document = current_sources
    registered = gate.load(repo / gate.PACK / "SOURCE-REGISTER.json", scope)
    matrix = next(Path(row["file"]) for row in registered["extracted_members"]
                  if row["member"].startswith("AAOS_Final_Task_Package_20261009/04_"))
    original = Path.lstat

    def lost_input(path):
        if path == matrix:
            raise FileNotFoundError("registered matrix missing")
        return original(path)

    monkeypatch.setattr(Path, "lstat", lost_input)
    with pytest.raises(FileNotFoundError, match="registered matrix missing"):
        gate.validate(document, repo, scope)


def test_strict_check_requires_even_retired_outputs(current_sources, monkeypatch):
    repo, scope, document = current_sources
    original = Path.lstat

    def lost_output(path):
        if path in {scope / name for name in gate.RETIRED_OUTPUTS}:
            raise FileNotFoundError("retired output missing")
        return original(path)

    monkeypatch.setattr(Path, "lstat", lost_output)
    status = {}
    problems = gate.validate(document, repo, scope, require_historical_outputs=True, output_status=status)
    assert any("historical output bytes unavailable" in issue for issue in problems)
    assert status["status"] == "UNVERIFIED" and status["verified"] == 0
    assert status["unverified"] == len(status["missing"]) == 3


@pytest.mark.parametrize("mutation", ["authority", "status", "path", "sha256", "removed", "duplicate"])
def test_retired_output_registration_cannot_be_altered(tmp_path, mutation):
    document = gate.load(ROOT / gate.TRACE, ROOT)
    records = document["evidence_references"]
    if mutation in {"authority", "status"}:
        document["evidence_retention_20261024"][mutation] = "altered"
    elif mutation == "path":
        records[-1]["path"] = "../outside.json"
    elif mutation == "sha256":
        records[-1]["sha256"] = "0" * 64
    elif mutation == "removed":
        records.pop()
    else:
        records.append(records[-1])
    with pytest.raises(ValueError, match="retention declaration|historical output identity"):
        gate.check_historical_outputs(document, ROOT, ROOT)


@pytest.mark.parametrize("mutation", ["kind", "removed", "duplicate"])
def test_independent_retirement_registration_is_required(tmp_path, mutation):
    import json

    document = gate.load(ROOT / gate.TRACE, ROOT)
    audit = gate.load(ROOT / gate.RETENTION_AUDIT, ROOT)
    rows = [row for row in audit["detail"] if row["doc"] == gate.TRACE]
    if mutation == "kind":
        rows[0]["kind"] = "OTHER"
    elif mutation == "removed":
        rows.pop()
    else:
        rows.append(rows[-1])
    path = tmp_path / gate.RETENTION_AUDIT
    path.parent.mkdir(parents=True)
    path.write_text(json.dumps({"schema": audit["schema"], "detail": rows}), encoding="utf-8")
    with pytest.raises(ValueError, match="independent retention audit"):
        gate.check_historical_outputs(document, tmp_path, tmp_path)


def test_retained_output_still_requires_real_bytes_and_read_permission(tmp_path, monkeypatch):
    import shutil

    document = gate.load(ROOT / gate.TRACE, ROOT)
    audit = tmp_path / gate.RETENTION_AUDIT
    audit.parent.mkdir(parents=True)
    shutil.copyfile(ROOT / gate.RETENTION_AUDIT, audit)
    output = tmp_path / next(iter(gate.RETIRED_OUTPUTS))
    output.parent.mkdir(parents=True)
    output.write_bytes(b"wrong historical bytes")
    with pytest.raises(ValueError, match="local evidence source hash"):
        gate.check_historical_outputs(document, tmp_path, tmp_path)
    original = Path.lstat

    def inaccessible(path):
        if path == output:
            raise PermissionError("access denied")
        return original(path)

    monkeypatch.setattr(Path, "lstat", inaccessible)
    with pytest.raises(PermissionError, match="access denied"):
        gate.check_historical_outputs(document, tmp_path, tmp_path)


def _snapshot_migration_fixture(tmp_path):
    import hashlib
    import json

    raw = b'{"task_rows":[{"key":"P001"}]}\n'
    record = {"root": str(tmp_path / ".project-local/worktrees/gov-ui-20261008"),
              "relative_path": "docs/current/ledger.json", "exists": True,
              "bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest()}
    archive_path = "docs/history/repository-consolidation-20261019/current/ledger.json"
    archive = tmp_path / archive_path
    archive.parent.mkdir(parents=True)
    archive.write_bytes(raw)
    migration = {"schema": "archeaxis.repository-consolidation/v1", "files": [
        {"original_path": record["relative_path"], "archive_path": archive_path,
         "bytes": record["bytes"], "sha256": record["sha256"]}]}
    manifest = tmp_path / gate.CONSOLIDATION
    manifest.write_text(json.dumps(migration), encoding="utf-8")
    return record, migration, manifest, archive


def test_registered_snapshot_uses_exact_archive_without_probing_old_worktree(tmp_path, monkeypatch):
    record, _, _, _ = _snapshot_migration_fixture(tmp_path)
    original = copy.deepcopy(record)
    real_lstat = Path.lstat

    def reject_old_worktree(self, *args, **kwargs):
        assert "gov-ui-20261008" not in self.parts, "retired worktree was probed"
        return real_lstat(self, *args, **kwargs)

    monkeypatch.setattr(Path, "lstat", reject_old_worktree)
    assert gate.load_registered_snapshot(record, tmp_path, tmp_path) == {"task_rows": [{"key": "P001"}]}
    assert record == original


@pytest.mark.parametrize("field,value", [("sha256", "0" * 64), ("bytes", 1),
                                        ("relative_path", "docs/current/unregistered/ledger.json")])
def test_registered_snapshot_rejects_source_identity_mismatch(tmp_path, monkeypatch, field, value):
    record, _, _, archive = _snapshot_migration_fixture(tmp_path)
    record[field] = value
    real_read = Path.read_bytes

    def reject_archive_read(self):
        assert self != archive, "mismatched source identity reached archive bytes"
        return real_read(self)

    monkeypatch.setattr(Path, "read_bytes", reject_archive_read)
    with pytest.raises(ValueError, match="snapshot migration"):
        gate.load_registered_snapshot(record, tmp_path, tmp_path)


@pytest.mark.parametrize("field,value", [("sha256", "0" * 64), ("bytes", 1)])
def test_registered_snapshot_rejects_manifest_identity_mismatch(tmp_path, field, value):
    import json

    record, migration, manifest, _ = _snapshot_migration_fixture(tmp_path)
    migration["files"][0][field] = value
    manifest.write_text(json.dumps(migration), encoding="utf-8")
    with pytest.raises(ValueError, match="SHA/bytes identity mismatch"):
        gate.load_registered_snapshot(record, tmp_path, tmp_path)


@pytest.mark.parametrize("changed", [b'{"task_rows":[{"key":"P999"}]}\n', b'{}\n'])
def test_registered_snapshot_rejects_changed_archive_bytes(tmp_path, changed):
    record, _, _, archive = _snapshot_migration_fixture(tmp_path)
    archive.write_bytes(changed)
    with pytest.raises(ValueError, match="archive bytes/SHA mismatch"):
        gate.load_registered_snapshot(record, tmp_path, tmp_path)


def test_registered_snapshot_rejects_duplicate_original_paths(tmp_path):
    import json

    record, migration, manifest, _ = _snapshot_migration_fixture(tmp_path)
    migration["files"].append(copy.deepcopy(migration["files"][0]))
    manifest.write_text(json.dumps(migration), encoding="utf-8")
    with pytest.raises(ValueError, match="one exact original_path"):
        gate.load_registered_snapshot(record, tmp_path, tmp_path)


def test_registered_snapshot_rejects_unsafe_archive_path(tmp_path):
    import json

    record, migration, manifest, _ = _snapshot_migration_fixture(tmp_path)
    migration["files"][0]["archive_path"] = "docs/history/repository-consolidation-20261019/../outside.json"
    manifest.write_text(json.dumps(migration), encoding="utf-8")
    with pytest.raises(ValueError, match="private/traversal"):
        gate.load_registered_snapshot(record, tmp_path, tmp_path)


def test_linked_worktree_evidence_roots_only_admit_git_owner_before_lstat(tmp_path):
    repo = tmp_path / "owner"
    wt = tmp_path / "sibling-wt"
    repo.mkdir()
    wt.mkdir()
    (wt / ".git").write_text(f"gitdir: {repo.as_posix()}/.git/worktrees/sibling-wt\n", encoding="utf-8")
    roots = gate.evidence_roots(wt)
    assert roots == [wt, repo]

    evidence = repo / ".project-local" / "evidence" / "sample.csv"
    evidence.parent.mkdir(parents=True)
    evidence.write_text("id\n1\n", encoding="utf-8")
    assert gate.csv_rows(evidence, wt, evidence_roots=roots) == [{"id": "1"}]
    # Without the extra evidence root the same path is refused before any lstat.
    original_lstat = Path.lstat

    def forbidden_lstat(self):
        raise AssertionError("lstat must not run before lexical refusal")

    import unittest.mock as mock
    with mock.patch.object(Path, "lstat", forbidden_lstat):
        with pytest.raises(ValueError):
            gate.safe_path(evidence, wt)
        with pytest.raises(ValueError):
            gate.safe_path(tmp_path / "unrelated.txt", wt, evidence_roots=roots)
        with pytest.raises(ValueError, match="private/traversal"):
            gate.safe_path(repo / ".codex" / "x.json", wt, evidence_roots=roots)
        with pytest.raises(ValueError, match="private/traversal"):
            gate.safe_path(repo / ".project-local" / "../escape.txt", wt, evidence_roots=roots)
    assert original_lstat is not None


def test_evidence_roots_refuse_protected_drives_and_non_worktree_gitdirs(tmp_path):
    wt = tmp_path / "wt"
    wt.mkdir()
    (wt / ".git").write_text("gitdir: E:/protected/.git/worktrees/x\n", encoding="utf-8")
    assert gate.evidence_roots(wt) == [wt]
    (wt / ".git").write_text("gitdir: F://other//.git//worktrees//x/n", encoding="utf-8")
    assert gate.evidence_roots(wt) == [wt]
    (wt / ".git").write_text("gitdir: C:/elsewhere/.git/modules/sub\n", encoding="utf-8")
    assert gate.evidence_roots(wt) == [wt]
    # A normal .git directory (non-linked repo) never adds an extra root.
    (wt / ".git").unlink()
    (wt / ".git").mkdir()
    assert gate.evidence_roots(wt) == [wt]

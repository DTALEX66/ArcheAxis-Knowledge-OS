"""Small executable storage governance: owner split, lifecycle, GC and CAS."""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import pytest

from scripts.release import tauri_portable_candidate as portable
from scripts.runtime import dev, project_storage, storage_report

ROOT = Path(__file__).resolve().parents[1]
PYTHON = sys.executable


@pytest.fixture(autouse=True)
def _isolated_project_environment(monkeypatch):
    # Repository conftests allocate a run for the real checkout at import time.
    # These tests create their own temporary Git projects, never that run.
    for name in ("ARCHEAXIS_DEV_ROOT", "ARCHEAXIS_RUN_ROOT", "ARCHEAXIS_WORKTREE_ROOT",
                 "ARCHEAXIS_SOURCE_OWNER", "ARCHEAXIS_STORAGE_OWNER"):
        monkeypatch.delenv(name, raising=False)


def make_repo(path: Path) -> Path:
    path.mkdir(parents=True, exist_ok=True)
    subprocess.run(["git", "init", "-q", str(path)], check=True, capture_output=True)
    subprocess.run(["git", "-C", str(path), "config", "user.email", "fixture@example.invalid"], check=True)
    subprocess.run(["git", "-C", str(path), "config", "user.name", "Storage fixture"], check=True)
    (path / ".gitignore").write_text(".project-local/\n", encoding="utf-8")
    (path / "README.md").write_text("storage fixture\n", encoding="utf-8")
    subprocess.run(["git", "-C", str(path), "add", ".gitignore", "README.md"], check=True)
    subprocess.run(["git", "-C", str(path), "commit", "-qm", "fixture"], check=True, capture_output=True)
    return path


def add_linked_worktree(repo: Path, name: str) -> Path:
    linked = repo / ".project-local" / "worktrees" / name
    linked.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["git", "-C", str(repo), "worktree", "add", "--detach", str(linked)],
                   check=True, capture_output=True)
    return linked


def run_dev(repo: Path, run_id: str, *, exit_code: int = 0, task: str | None = None,
            preserve: bool = False) -> subprocess.CompletedProcess:
    script = (
        "import os,pathlib,sys\n"
        "pathlib.Path(os.environ['TMP'],'scratch.txt').write_text('regenerable',encoding='utf-8')\n"
        "print('output-marker')\n"
        f"sys.exit({exit_code})\n"
    )
    command = [PYTHON, "-B", str(ROOT / "scripts/runtime/dev.py"), "--root", str(repo), "--run-id", run_id]
    if task:
        command += ["--task", task]
    if preserve:
        command += ["--preserve-run"]
    command += ["--", PYTHON, "-B", "-c", script]
    return subprocess.run(command, capture_output=True, text=True, encoding="utf-8", errors="replace",
                          timeout=60)


def run_directory(repo: Path, run_id: str) -> Path:
    return next(repo.glob(f".project-local/runs/*/{run_id}"))


def run_key(repo: Path, run_id: str) -> str:
    run = run_directory(repo, run_id)
    return f"runs/{run.parent.name}/{run.name}"


def metadata(run: Path) -> dict:
    return json.loads((run / "run-metadata.json").read_text(encoding="utf-8"))


def test_linked_worktree_uses_common_storage_owner_and_own_source_identity(tmp_path):
    repo = make_repo(tmp_path / "repo")
    linked = add_linked_worktree(repo, "linked")
    main = dev.layout(repo, "same-id")
    other = dev.layout(linked, "same-id")
    assert main["storage_owner"] == other["storage_owner"] == repo
    assert main["source_owner"] == repo and other["source_owner"] == linked
    assert main["dev"] == other["dev"] == repo / ".project-local"
    assert main["run"] != other["run"]
    assert other["run"].is_relative_to(repo / ".project-local/runs")
    assert not other["run"].is_relative_to(linked)
    for key in ("root", "dev", "run", "tmp", "logs", "artifacts", "cache", "build",
                "frontend_dist", "tauri_config", "cargo_build", "tauri_build"):
        assert key in main and key in other
    by_linked = storage_report.measure(linked)
    assert by_linked["repository"] == str(repo)
    assert by_linked["measured_checkout"] == str(linked)
    assert storage_report.measure(repo)["repository"] == str(repo)


def test_run_lifecycle_and_confirmed_exact_scratch_reclaim(tmp_path):
    repo = make_repo(tmp_path / "repo")
    result = run_dev(repo, "ok-run", task="unit-fixture")
    assert result.returncode == 0, result.stderr
    run = run_directory(repo, "ok-run")
    key = run_key(repo, "ok-run")
    meta = metadata(run)
    assert meta["status"] == "finished"
    assert meta["retention"] == "REGENERABLE_RUN_SCRATCH"
    assert meta["task"] == {"name": "unit-fixture", "regenerable": True}
    assert meta["lease"]["state"] == "released"
    assert meta["output"]["lines"] == 1 and "output-marker" in meta["output"]["tail"]
    assert (run / "tmp/scratch.txt").is_file()
    assert (run / "logs/execution.log").is_file()
    assert (run / "artifacts/execution.json").is_file()

    # Default grace preserves the latest successful run.
    within = project_storage.build_plan(repo)
    assert key not in [row["key"] for row in within["candidates"]]
    assert next(row for row in within["preserved"] if row["key"] == key)["reason"] == "within_grace"

    plan = project_storage.build_plan(repo, grace_seconds=0)
    candidate = next(row for row in plan["candidates"] if row["key"] == key)
    assert set(candidate["paths"]) == {"tmp", "logs"}
    assert candidate["reclaimable_bytes"] > 0
    plan_path = repo / ".project-local/task-runtime/reclaim-plan.json"
    dev.atomic_write_json(plan_path, plan)
    preview = project_storage.preview_reclaim(repo, plan_path, [key])
    assert preview["dry_run"] is True and preview["plan_id"] == plan["plan_id"]
    assert (run / "tmp/scratch.txt").exists() and (run / "logs/execution.log").exists()

    with pytest.raises(ValueError, match="confirmation"):
        project_storage.execute_reclaim(repo, plan_path, [key], "0" * 64)
    assert (run / "tmp/scratch.txt").exists()

    removed = project_storage.execute_reclaim(repo, plan_path, [key], plan["plan_id"])
    assert removed["dry_run"] is False and removed["bytes_removed"] > 0
    assert not (run / "tmp").exists() and not (run / "logs").exists()
    assert (run / "artifacts/execution.json").is_file()
    final_meta = metadata(run)
    assert final_meta["status"] == "finished"
    assert final_meta["retention"] == "RUN_SCRATCH_RECLAIMED"
    assert final_meta["automatic_deletion"] is False
    assert {row["name"] for row in final_meta["reclaimed"]} == {"tmp", "logs"}
    ledger = json.loads((repo / ".project-local/task-runtime/run-ledger.json").read_text(encoding="utf-8"))
    assert ledger["runs"][key]["retention"] == "RUN_SCRATCH_RECLAIMED"
    assert key not in [row["key"] for row in project_storage.build_plan(repo, grace_seconds=0)["candidates"]]
    assert project_storage.status(repo)["runs"][0]["retention"] == "RUN_SCRATCH_RECLAIMED"


def test_nested_scratch_removes_each_directory_once(tmp_path):
    scratch = tmp_path / "scratch"
    leaf = scratch / "node-compile-cache" / "v24" / "nested"
    leaf.mkdir(parents=True)
    (leaf / "chunk").write_bytes(b"regenerable")
    (scratch / "empty").mkdir()
    keep = tmp_path / "evidence"
    keep.write_bytes(b"retained")
    project_storage._remove_plain_tree(scratch)
    assert not scratch.exists()
    assert keep.read_bytes() == b"retained"


@pytest.mark.parametrize("blocked", ["logs", "tmp"])
def test_blocked_scratch_requires_reassessment_before_retry(tmp_path, monkeypatch, blocked):
    repo = make_repo(tmp_path / "repo")
    assert run_dev(repo, "partial").returncode == 0
    run = run_directory(repo, "partial")
    key = run_key(repo, "partial")
    leaf = run / blocked / "nested"
    leaf.mkdir()
    (leaf / "busy").write_bytes(b"locked")
    receipt = (run / "artifacts/execution.json").read_bytes()
    plan = project_storage.build_plan(repo, grace_seconds=0)
    path = repo / ".project-local/task-runtime/partial-plan.json"
    dev.atomic_write_json(path, plan)
    unlink = os.unlink

    def block_file(target, *args, **kwargs):
        if Path(target).name == "busy":
            raise PermissionError("busy fixture")
        return unlink(target, *args, **kwargs)

    with monkeypatch.context() as patch:
        patch.setattr(os, "unlink", block_file)
        with pytest.raises(PermissionError, match="busy fixture"):
            project_storage.execute_reclaim(repo, path, [key], plan["plan_id"])
    assert (leaf / "busy").read_bytes() == b"locked"
    meta = metadata(run)
    assert meta["scratch"]["state"] == "partial"
    remaining = ["logs", "tmp"] if blocked == "logs" else ["tmp"]
    assert meta["scratch"]["remaining"] == remaining
    assert meta["retention"] == "REGENERABLE_RUN_SCRATCH"
    ledger = json.loads((repo / ".project-local/task-runtime/run-ledger.json").read_bytes())
    assert ledger["runs"][key]["scratch"] == meta["scratch"]
    fresh = project_storage.build_plan(repo, grace_seconds=0)
    assert sorted(fresh["candidates"][0]["paths"]) == remaining
    if blocked == "tmp":
        assert fresh["plan_id"] != plan["plan_id"]
        with pytest.raises(ValueError, match="stale reclaim plan"):
            project_storage.execute_reclaim(repo, path, [key], plan["plan_id"])
    dev.atomic_write_json(path, fresh)
    project_storage.execute_reclaim(repo, path, [key], fresh["plan_id"])
    assert not (run / "logs").exists() and not (run / "tmp").exists()
    assert metadata(run)["scratch"]["state"] == "reclaimed"
    assert metadata(run)["scratch"]["removed"] == ["logs", "tmp"]
    assert (run / "artifacts/execution.json").read_bytes() == receipt


def test_reclaim_preserves_failed_pinned_referenced_unknown_and_non_regenerable(tmp_path):
    repo = make_repo(tmp_path / "repo")
    for run_id, code in (("ok-a", 0), ("ok-b", 0), ("bad", 7)):
        result = run_dev(repo, run_id, exit_code=code)
        assert result.returncode == code, result.stderr
    assert run_dev(repo, "preserved", task="official", preserve=True).returncode == 0

    key_a, key_b, key_bad, key_preserved = (run_key(repo, name) for name in ("ok-a", "ok-b", "bad", "preserved"))
    project_storage.add_pin(repo, key_a, "operator pin preserves the whole run")
    project_storage.add_reference(repo, key_b, "rollback-candidate", "rollback receipt cites this run")

    legacy = repo / ".project-local/runs/0123456789/legacy"
    (legacy / "tmp").mkdir(parents=True)
    (legacy / "tmp/keep.txt").write_text("unknown legacy bytes", encoding="utf-8")
    legacy_meta = legacy / "run-metadata.json"
    legacy_meta.write_text(json.dumps({"schema": "aaos.run-retention/v1",
                                      "retention": "UNCLASSIFIED_PRESERVE", "status": "finished",
                                      "exit_code": 0}), encoding="utf-8")

    plan = project_storage.build_plan(repo, grace_seconds=0)
    assert plan["candidates"] == []
    reasons = {row["key"]: row["reason"] for row in plan["preserved"]}
    assert reasons[key_a] == "pinned"
    assert reasons[key_b] == "referenced"
    assert reasons[key_bad] == "not_successful"
    assert reasons[key_preserved] == "not_regenerable"
    assert plan["unknown_run_dirs"]["count"] >= 1
    assert legacy_meta.read_text(encoding="utf-8")
    assert (legacy / "tmp/keep.txt").is_file()

    assert project_storage.remove_pin(repo, key_a) == 1
    assert project_storage.remove_reference(repo, key_b, "rollback-candidate") == 1
    plan = project_storage.build_plan(repo, grace_seconds=0)
    candidates = {row["key"] for row in plan["candidates"]}
    assert candidates == {key_a, key_b}
    plan_path = repo / ".project-local/task-runtime/plan-selected.json"
    dev.atomic_write_json(plan_path, plan)
    # Precise candidate: only ok-a is confirmed; ok-b's scratch stays.
    project_storage.execute_reclaim(repo, plan_path, [key_a], plan["plan_id"])
    assert not (run_directory(repo, "ok-a") / "tmp").exists()
    assert (run_directory(repo, "ok-b") / "tmp/scratch.txt").is_file()
    assert (run_directory(repo, "bad") / "tmp/scratch.txt").is_file()
    assert (run_directory(repo, "preserved") / "tmp/scratch.txt").is_file()
    assert (legacy / "tmp/keep.txt").is_file()

    # A stale plan id or an unplanned key cannot be used for a further reclaim.
    with pytest.raises(ValueError, match="stale reclaim plan"):
        project_storage.preview_reclaim(repo, plan_path, [key_b])
    fresh = project_storage.build_plan(repo, grace_seconds=0)
    fresh_path = repo / ".project-local/task-runtime/plan-fresh.json"
    dev.atomic_write_json(fresh_path, fresh)
    with pytest.raises(ValueError, match="exact eligible planned key"):
        project_storage.preview_reclaim(repo, fresh_path, [key_bad])


def test_cli_status_plan_reclaim_requires_the_confirmation_token(tmp_path):
    repo = make_repo(tmp_path / "repo")
    assert run_dev(repo, "cli-run").returncode == 0
    run = run_directory(repo, "cli-run")
    key = run_key(repo, "cli-run")
    env = {name: value for name, value in os.environ.items() if not name.startswith("ARCHEAXIS_")}
    base = [PYTHON, "-B", "-m", "scripts.runtime.project_storage"]
    status_result = subprocess.run(base + ["status", "--repo", str(repo), "--json"],
                                   cwd=str(ROOT), env=env, capture_output=True, text=True, encoding="utf-8")
    assert status_result.returncode == 0, status_result.stderr
    assert json.loads(status_result.stdout)["runs"][0]["status"] == "finished"
    plan_path = repo / ".project-local/task-runtime/cli-plan.json"
    plan_result = subprocess.run(base + ["plan", "--repo", str(repo), "--grace-seconds", "0",
                                         "--out", str(plan_path), "--json"],
                                 cwd=str(ROOT), env=env, capture_output=True, text=True, encoding="utf-8")
    assert plan_result.returncode == 0, plan_result.stderr
    plan = json.loads(plan_result.stdout)
    assert [row["key"] for row in plan["candidates"]] == [key]
    preview_result = subprocess.run(base + ["reclaim", "--repo", str(repo), "--plan", str(plan_path),
                                            "--candidate", key, "--json"],
                                    cwd=str(ROOT), env=env, capture_output=True, text=True, encoding="utf-8")
    assert preview_result.returncode == 0, preview_result.stderr
    preview = json.loads(preview_result.stdout)
    assert preview["dry_run"] is True
    assert (run / "tmp/scratch.txt").is_file()
    bad_result = subprocess.run(base + ["reclaim", "--repo", str(repo), "--plan", str(plan_path),
                                        "--candidate", key, "--confirm", "0" * 64, "--json"],
                                cwd=str(ROOT), env=env, capture_output=True, text=True, encoding="utf-8")
    assert bad_result.returncode == 2 and (run / "tmp/scratch.txt").is_file()
    execute_result = subprocess.run(base + ["reclaim", "--repo", str(repo), "--plan", str(plan_path),
                                            "--candidate", key, "--confirm", preview["plan_id"], "--json"],
                                    cwd=str(ROOT), env=env, capture_output=True, text=True, encoding="utf-8")
    assert execute_result.returncode == 0, execute_result.stderr
    assert json.loads(execute_result.stdout)["dry_run"] is False
    assert not (run / "tmp").exists() and (run / "artifacts/execution.json").is_file()


def test_reclaim_rejects_hardlinks_and_reparse_scratch(tmp_path):
    repo = make_repo(tmp_path / "repo")
    assert run_dev(repo, "hard").returncode == 0
    hard_run = run_directory(repo, "hard")
    preserved = hard_run / "artifacts/keep.txt"
    preserved.write_text("unique evidence", encoding="utf-8")
    os.link(preserved, hard_run / "tmp/hardlink.txt")
    plan = project_storage.build_plan(repo, grace_seconds=0)
    hard_key = run_key(repo, "hard")
    assert hard_key not in [row["key"] for row in plan["candidates"]]
    reason = next(row for row in plan["preserved"] if row["key"] == hard_key)
    assert reason["reason"] == "unsafe_scratch"
    assert (hard_run / "tmp/hardlink.txt").is_file()
    assert preserved.read_bytes() == b"unique evidence"

    assert run_dev(repo, "junction").returncode == 0
    junction_run = run_directory(repo, "junction")
    target = junction_run / "artifacts/target"
    target.mkdir()
    (target / "keep.txt").write_text("preserved target", encoding="utf-8")
    link = junction_run / "tmp/junction"
    if os.name == "nt":
        created = subprocess.run(["cmd", "/c", "mklink", "/J", str(link), str(target)],
                                 capture_output=True)
        assert created.returncode == 0, created.stderr
    else:
        link.symlink_to(target, target_is_directory=True)
    plan = project_storage.build_plan(repo, grace_seconds=0)
    junction_key = run_key(repo, "junction")
    assert junction_key not in [row["key"] for row in plan["candidates"]]
    reason = next(row for row in plan["preserved"] if row["key"] == junction_key)
    assert reason["reason"] == "unsafe_scratch"
    assert (target / "keep.txt").read_text(encoding="utf-8") == "preserved target"


def test_cas_put_get_verify_atomic_index_and_corruption_detection(tmp_path):
    repo = make_repo(tmp_path / "repo")
    store = project_storage.BlobStore(repo)
    alpha = store.put(b"alpha")
    assert alpha["sha256"] == hashlib.sha256(b"alpha").hexdigest()
    assert store.put(b"alpha") == alpha
    assert store.get(alpha["sha256"]) == b"alpha"
    assert store.verify(alpha["sha256"])["bytes"] == 5

    entry = store.register("summary/run-a", alpha["sha256"], metadata={"run": "a"})
    assert store.get("summary/run-a") == b"alpha"
    assert store.verify("summary/run-a")["sha256"] == alpha["sha256"]
    assert store.register("summary/run-a", alpha["sha256"]) == entry
    assert store.read_index()["schema"] == "aaos.cas-index/v1"

    beta = store.put(b"beta")
    before = store.index_path.read_bytes()
    with pytest.raises(ValueError, match="conflict"):
        store.register("summary/run-a", beta["sha256"])
    assert store.index_path.read_bytes() == before
    with pytest.raises(ValueError, match="conflict"):
        store.transaction({"new/key": beta["sha256"], "summary/run-a": beta["sha256"]})
    assert "new/key" not in store.read_index()["entries"]
    entries = store.transaction({
        "summary/run-b": beta["sha256"],
        "summary/run-c": {"sha256": beta["sha256"], "metadata": {"kind": "summary"}},
    })
    assert len(entries) == 2
    assert store.get("summary/run-b") == store.get("summary/run-c") == b"beta"
    assert json.loads(store.index_path.read_text(encoding="utf-8"))["entries"]["summary/run-b"]["bytes"] == 4

    # Hard-linked blobs are not independent immutable files.
    beta_blob = store._blob_path(beta["sha256"])
    alias = tmp_path / "beta-alias"
    os.link(beta_blob, alias)
    try:
        with pytest.raises(ValueError, match="independent regular"):
            store.verify("summary/run-b")
    finally:
        alias.unlink()
    assert store.verify("summary/run-b")["sha256"] == beta["sha256"]

    alpha_blob = Path(storage_report.io_path(store._blob_path(alpha["sha256"])))
    alpha_blob.write_bytes(b"alphX")
    with pytest.raises(ValueError, match="corruption|digest mismatch"):
        store.verify("summary/run-a")
    with pytest.raises(ValueError, match="corruption|digest mismatch"):
        store.get("summary/run-a")
    report = store.verify_all()
    assert report["ok"] is False
    assert any(row["key"] == "summary/run-a" for row in report["errors"])


def test_cas_same_key_concurrent_registration_keeps_one_atomic_index(tmp_path):
    repo = make_repo(tmp_path / "repo")
    script = (
        "import sys\n"
        "from scripts.runtime import project_storage\n"
        "store = project_storage.BlobStore(sys.argv[1])\n"
        "blob = store.put(sys.argv[2].encode())\n"
        "try:\n"
        "    store.register('race/key', blob['sha256'])\n"
        "    print('OK:' + blob['sha256'])\n"
        "except ValueError as error:\n"
        "    print('CONFLICT:' + str(error))\n"
    )
    processes = [subprocess.Popen([PYTHON, "-B", "-c", script, str(repo), f"racing-payload-{index}"],
                                  cwd=str(ROOT), stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
                 for index in range(4)]
    outputs = [process.communicate(timeout=60) for process in processes]
    assert all(process.returncode == 0 for process in processes), outputs
    winners = [out.strip() for out, _ in outputs if out.startswith("OK:")]
    assert len(winners) == 1, outputs
    store = project_storage.BlobStore(repo)
    index = store.read_index()
    digest = index["entries"]["race/key"]["sha256"]
    assert winners[0] == "OK:" + digest
    assert store.get("race/key") in {f"racing-payload-{index}".encode("utf-8") for index in range(4)}
    assert store.verify("race/key")["sha256"] == digest


def test_real_linked_worktree_formal_runtime_passes_storage_pre(tmp_path, monkeypatch):
    # Force the real Git fixture under this repository so no C-drive temp is used.
    base = ROOT / ".project-local/task-runtime"
    base.mkdir(parents=True, exist_ok=True)
    import tempfile

    with tempfile.TemporaryDirectory(prefix="linked-formal-", dir=base) as temporary:
        repo = make_repo(Path(temporary) / "project")
        linked = add_linked_worktree(repo, "linked")
        paths = dev.layout(linked, "linked-formal")
        dev.prepare(paths, task="linked-formal-fixture")
        run = paths["run"]
        assert run.is_relative_to(repo / ".project-local/runs")
        assert metadata(run)["status"] == "active"

        baseline = repo / ".project-local/runs/0123456789/checkpoint/artifacts/storage.json"
        baseline.parent.mkdir(parents=True, exist_ok=True)
        pointer = repo / "docs/current/AAOS-ACTIVE-EXECUTION.json"
        pointer.parent.mkdir(parents=True, exist_ok=True)
        # Keep the documentation entry tracked before the real measurement so the
        # baseline describes the same layout class coverage as the pre-copy report.
        pointer.write_text("{}", encoding="utf-8")
        subprocess.run(["git", "-C", str(repo), "add", "docs/current/AAOS-ACTIVE-EXECUTION.json"], check=True)
        subprocess.run(["git", "-C", str(repo), "commit", "-qm", "fixture governance pointer"],
                       check=True, capture_output=True)
        report = storage_report.measure(repo)
        assert report["repository"] == str(repo)
        raw = (json.dumps(report, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
        baseline.write_bytes(raw)
        descriptor = {
            "schema": portable.CHECKPOINT_SCHEMA,
            "path": baseline.relative_to(repo).as_posix(),
            "bytes": len(raw),
            "sha256": hashlib.sha256(raw).hexdigest(),
            "report_schema": report["schema"],
            "recorded_by": "real linked-worktree test fixture",
            "measurement_scope": "test-only baseline for the real linked fixture",
        }
        pointer.write_text(json.dumps({"execution_control": {"owner_priority_20261030": {
            "operator_storage_checkpoint": descriptor}}}), encoding="utf-8")

        monkeypatch.setattr(portable, "REPO", linked)
        destination = repo / ".project-local/rt"
        context = {"paths": paths, "purpose": "linked formal runtime test",
                   "sharing": "shared project runtime", "retention_reason": "boundary evidence"}
        state = portable._storage_pre(destination, 123, context, formal_runtime=True)
        assert state["storage_owner"] == str(repo)
        assert state["source_owner"] == str(linked)
        assert state["artifacts"] == paths["artifacts"]
        assert state["baseline_report"]["repository"] == str(repo)
        assert state["checkpoint"]["pointer"]["path"] == "docs/current/AAOS-ACTIVE-EXECUTION.json"
        assert state["pre"]["path"] == paths["artifacts"].relative_to(repo).as_posix() + "/portable-storage-pre.json"
        assert (paths["artifacts"] / "portable-storage-pre.json").is_file()
        assert state["projected_storage_class"] == "rt/"
        assert state["pre_review"]["status"] == "NO_NEW_GROWTH_TRIGGER"
        assert state["projected_review"]["status"] == "NO_NEW_GROWTH_TRIGGER"
        assert not destination.exists()

        # A finished linked run is stale for producer storage review.
        value = metadata(run)
        value["status"] = "finished"
        (run / "run-metadata.json").write_text(json.dumps(value), encoding="utf-8")
        with pytest.raises(ValueError, match="active source run"):
            portable._storage_pre(destination, 123, context, formal_runtime=True)


def test_dead_owner_lease_becomes_expired_review_only_and_is_never_deleted(tmp_path):
    repo = make_repo(tmp_path / "repo")
    paths = dev.layout(repo, "dead-lease")
    dev.prepare(paths, task="crash fixture")
    run = paths["run"]
    key = dev.run_key(paths)
    # Simulate a launcher that died without its finally block. The run and
    # its only diagnostic bytes must survive the reconciliation.
    (paths["tmp"] / "crash-diagnostic.txt").write_text("unique failure bytes", encoding="utf-8")
    with dev.ledger_transaction(paths) as ledger:
        ledger["runs"][key]["pid"] = 2147483647
    meta = json.loads((run / "run-metadata.json").read_text(encoding="utf-8"))
    meta["pid"] = 2147483647
    (run / "run-metadata.json").write_text(json.dumps(meta), encoding="utf-8")
    result = project_storage.reap_expired_leases(repo)
    assert [row["key"] for row in result["expired"]] == [key]
    assert result["deleted"] == [] and result["killed"] == []
    entry = project_storage.status(repo)["runs"][0]
    assert entry["status"] == "expired"
    assert entry["retention"] == "EXPIRED_REVIEW"
    assert entry["lease_state"] == "expired"
    assert (paths["tmp"] / "crash-diagnostic.txt").read_bytes() == b"unique failure bytes"
    assert project_storage.build_plan(repo, grace_seconds=0)["candidates"] == []


@pytest.mark.parametrize("field,bad", [
    ("lease_id", "foreign"), ("lease_state", "released"),
    ("status", "expired"), ("pid", 2147483647),
    ("source_patch_sha256", "0" * 64),
])
def test_linked_run_rejects_ledger_disagreement(tmp_path, field, bad):
    repo = make_repo(tmp_path / "repo")
    linked = add_linked_worktree(repo, "linked")
    paths = dev.layout(linked, "lease-mismatch")
    dev.prepare(paths, task="ledger mismatch fixture")
    portable._verify_run_source(paths)
    with dev.ledger_transaction(paths) as ledger:
        ledger["runs"][dev.run_key(paths)][field] = bad
    with pytest.raises(ValueError, match="project ledger"):
        portable._verify_run_source(paths)


def test_linked_run_rejects_unobservable_owner(tmp_path, monkeypatch):
    repo = make_repo(tmp_path / "repo")
    linked = add_linked_worktree(repo, "linked")
    paths = dev.layout(linked, "unknown-owner")
    dev.prepare(paths, task="unknown owner fixture")
    monkeypatch.setattr(dev, "process_state", lambda pid: "unknown", raising=False)
    with pytest.raises(ValueError, match="not confirmed alive"):
        portable._verify_run_source(paths)


def test_windows_wait_does_not_equate_permission_error_with_dead():
    class Kernel:
        def __init__(self, handle, wait): self.handle, self.wait, self.closed = handle, wait, []
        def OpenProcess(self, access, inherit, pid): return self.handle
        def WaitForSingleObject(self, handle, timeout): return self.wait
        def CloseHandle(self, handle): self.closed.append(handle)
    # This is a deterministic Win32 API-result fixture, not a native Win32 run.
    cases = [(0,0,5,"unknown"),(0,0,87,"dead"),(123,0,0,"dead"),
             (123,258,0,"alive"),(123,0xffffffff,5,"unknown")]
    for handle,wait,error,expected in cases:
        kernel = Kernel(handle,wait)
        assert dev._windows_pid_state(42,kernel,lambda:error) == expected
        assert kernel.closed == ([handle] if handle else [])


def test_unknown_pid_cannot_be_marked_expired(tmp_path, monkeypatch):
    repo = make_repo(tmp_path / "repo")
    paths = dev.layout(repo, "unknown-lease")
    dev.prepare(paths, task="unobservable owner fixture")
    key = dev.run_key(paths)
    with dev.ledger_transaction(paths) as ledger:
        ledger["runs"][key]["pid"] = 2147483647
    monkeypatch.setattr(dev, "process_state", lambda pid: "unknown", raising=False)
    assert project_storage.reap_expired_leases(repo)["expired"] == []
    assert project_storage.status(repo)["runs"][0]["status"] == "active"


def test_pin_is_serialized_against_reclaim(tmp_path, monkeypatch):
    import threading
    from concurrent.futures import ThreadPoolExecutor
    repo = make_repo(tmp_path / "repo")
    result = run_dev(repo, "race")
    assert result.returncode == 0, result.stderr
    key = run_key(repo, "race")
    plan = project_storage.build_plan(repo, grace_seconds=0)
    assert len(plan["candidates"]) == 1
    plan_path = repo / ".project-local/task-runtime/plan.json"
    plan_path.write_text(json.dumps(plan), encoding="utf-8")
    entered = threading.Event()
    release = threading.Event()
    pin_started = threading.Event()
    pin_done = threading.Event()
    original_preview = project_storage.preview_reclaim
    def waiting_preview(*args, **kwargs):
        value = original_preview(*args, **kwargs)
        entered.set()
        assert release.wait(10)
        return value
    def pin():
        pin_started.set()
        result = project_storage.add_pin(repo, key, "concurrent explicit pin")
        pin_done.set()
        return result
    monkeypatch.setattr(project_storage, "preview_reclaim", waiting_preview)
    with ThreadPoolExecutor(max_workers=2) as pool:
        reclaim = pool.submit(project_storage.execute_reclaim,repo,plan_path,[key],plan["plan_id"])
        assert entered.wait(10)
        future_pin = pool.submit(pin)
        assert pin_started.wait(10)
        prematurely_pinned = pin_done.wait(1.0)
        release.set()
        reclaim.result(timeout=10)
        future_pin.result(timeout=10)
    assert not prematurely_pinned, "pin committed during unreserved deletion"

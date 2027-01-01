"""Real subprocess tests for the same CI run, not build or hosted-run qualification."""
import os
import subprocess
import sys
import tempfile
import textwrap
from pathlib import Path
import unittest
from unittest.mock import patch

from scripts.release import tauri_portable_candidate as portable
from scripts.runtime import dev

ROOT = Path(__file__).resolve().parents[1]
LAUNCHER = ROOT / "scripts/runtime/dev.py"


def make_job(tmp_path):
    repo = tmp_path / "checkout"
    repo.mkdir()
    subprocess.run(["git", "init", "-q", str(repo)], check=True)
    for name, raw in {".gitignore": ".project-local/\n", "file.txt": "source",
                      "uv.lock": "version = 1\n", "pyproject.toml": "[project]\nname='fixture'\nversion='1'\n"}.items():
        (repo / name).write_text(raw, encoding="utf-8")
    subprocess.run(["git", "-C", str(repo), "add", "."], check=True)
    subprocess.run(["git", "-C", str(repo), "-c", "user.name=Fixture",
                    "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"], check=True)
    temp = tmp_path / "runner-temp"
    temp.mkdir()
    env_file = temp / "github-env"
    env_file.touch()
    env = {**os.environ,
           "GITHUB_ACTIONS": "true", "RUNNER_ENVIRONMENT": "github-hosted",
           "GITHUB_REPOSITORY": "DTALEX66/ArcheAxis-Knowledge-OS",
           "GITHUB_WORKSPACE": str(repo), "GITHUB_SHA": dev.git(repo, "rev-parse", "HEAD"),
           "GITHUB_RUN_ID": "1234", "GITHUB_RUN_ATTEMPT": "1", "GITHUB_JOB": "desktop-fast",
           "RUNNER_TEMP": str(temp), "GITHUB_ENV": str(env_file)}
    return repo, env, env_file


def invoke(job, *args, override=None):
    repo, env, _ = job
    return subprocess.run([sys.executable, "-B", str(LAUNCHER), "--root", str(repo),
                           "--run-id", "fixture", *args],
                          env={**env, **(override or {})}, capture_output=True, text=True,
                          encoding="utf-8", errors="replace")


def init(job, *, reserve=True):
    result = invoke(job, "--github-env", *(["--reserve-ci-runtime"] if reserve else []))
    assert result.returncode == 0, result.stdout + result.stderr
    repo, env, env_file = job
    for line in env_file.read_text(encoding="utf-8").splitlines():
        key, value = line.split("=", 1)
        env[key] = value
    paths = dev.layout(repo, "fixture")
    assert env["ARCHEAXIS_RUN_ROOT"] == str(paths["run"])
    return paths


def state(paths):
    meta = dev._run_metadata(paths)
    entry = dev.read_ledger(paths)["runs"][dev.run_key(paths)]
    assert meta["status"] == entry["status"]
    assert meta["lease"]["state"] == entry["lease_state"]
    assert meta["lease"]["id"] == entry["lease_id"]
    return meta, entry


class CiRuntimeJobHandoff(unittest.TestCase):
    def setUp(self):
        env = {key: value for key, value in os.environ.items()
               if not key.startswith(("ARCHEAXIS_", "GITHUB_", "UV_", "RUNNER_"))}
        self.env_patch = patch.dict(os.environ, env, clear=True)
        self.env_patch.start()
        self.addCleanup(self.env_patch.stop)
        self.temp = tempfile.TemporaryDirectory(prefix="ci-runtime-job-handoff-")
        self.addCleanup(self.temp.cleanup)
        self.job = make_job(Path(self.temp.name))

    def test_original_github_env_exits_without_an_active_run(self):
        job = self.job
        paths = init(job, reserve=False)
        meta, _ = state(paths)
        assert meta["status"] == "cancelled"
        assert meta["receipt_status"] == "UNSETTLED_PROCESS_EXIT"
        with self.assertRaisesRegex(ValueError, "no longer active"):
            portable._verify_run_source(paths)
        assert invoke(job, "--claim-ci-runtime", "--", sys.executable, "-c", "pass").returncode == 2


    def test_reserved_handoff_claim_active_gate_and_finish(self):
        job = self.job
        paths = init(job)
        meta, entry = state(paths)
        assert meta["status"] == "ci_reserved"
        assert meta["pid"] is None and entry["pid"] is None
        assert meta["automatic_deletion"] is False
        with patch.dict(os.environ, {k: v for k, v in job[1].items()
                                    if k.startswith(("ARCHEAXIS_", "GITHUB_", "RUNNER_"))}):
            with self.assertRaisesRegex(ValueError, "live exact-job"):
                portable._verify_run_source(paths)
        # Execute a tiny real descendant while the actual launcher PID owns the
        # original run. Exercise official checkpoint and portable identity gates.
        script = textwrap.dedent(f"""
    import os, sys, subprocess
    from pathlib import Path
    sys.path.insert(0, {str(ROOT)!r})
    from scripts.runtime import dev
    from scripts.release import tauri_portable_candidate as portable, ci_runtime_checkpoint as checkpoint
    from scripts.release.stage_backend_runtime import prepared_context
    paths = dev.layout(Path(os.environ["GITHUB_WORKSPACE"]), os.environ["ARCHEAXIS_RUN_ID"])
    metadata = dev._run_metadata(paths)
    assert metadata["pid"] == os.getppid()
    assert metadata["status"] == "active"
    assert dev.process_state(metadata["pid"]) == "alive"
    portable._verify_run_source(paths)
    assert checkpoint._context(paths["root"], paths)["run"] == str(paths["run"])
    # Exercise the same lease and ledger across a producer heartbeat. No
    # runtime bytes are needed for this identity-only check.
    root = paths["dev"] / "rt"
    before = prepared_context(root, root / "runtime", dict(os.environ))
    dev.heartbeat(paths, pid=metadata["pid"])
    after = prepared_context(root, root / "runtime", dict(os.environ), previous=before)
    assert before != after
    portable._verify_run_source(paths)
    second = subprocess.run([sys.executable, "-B", {str(LAUNCHER)!r},
                             "--root", str(paths["root"]), "--run-id", paths["run"].name,
                             "--claim-ci-runtime", "--", sys.executable, "-c", "raise AssertionError()"])
    assert second.returncode == 2
    print("ACTUAL_ACTIVE_CHECKPOINT_AND_PORTABLE_GATE")
    """)
        # The Windows venv redirector inserts a waiting process. Run this stdlib
        # probe with the underlying interpreter so the direct parent is the real
        # launcher. Keep both PID equality and the live lease checks mandatory.
        child = (sys._base_executable if os.name == "nt" and sys.prefix != sys.base_prefix
                 else sys.executable)
        result = invoke(job, "--claim-ci-runtime", "--", child, "-B", "-c", script)
        assert result.returncode == 0, result.stdout + result.stderr
        assert "ACTUAL_ACTIVE_CHECKPOINT_AND_PORTABLE_GATE" in result.stdout
        meta, _ = state(paths)
        assert (meta["status"], meta["retention"], meta["source_consistent"]) == ("finished", "RETAINED_PRESERVE", True)
        assert (paths["artifacts"] / "execution.json").is_file()
        assert invoke(job, "--cancel-ci-runtime").returncode == 0
        assert invoke(job, "--claim-ci-runtime", "--", sys.executable, "-c", "pass").returncode == 2
        assert state(paths)[0]["status"] == "finished"


    def test_claim_rejects_changed_job_source_owner(self):
        job = self.job
        paths = init(job)
        before = (paths["run"] / "run-metadata.json").read_bytes()
        for override in [
            {"GITHUB_RUN_ID": "4321"}, {"GITHUB_RUN_ATTEMPT": "2"}, {"GITHUB_JOB": "desktop-build"},
            {"GITHUB_SHA": "0"*40}, {"ARCHEAXIS_SOURCE_TREE": "0"*40},
            {"ARCHEAXIS_STORAGE_OWNER": "foreign"}, {"ARCHEAXIS_RUN_ID": "another"},
            {"RUNNER_ENVIRONMENT": "self-hosted"}, {"GITHUB_REPOSITORY": "foreign/repo"},
        ]:
            with self.subTest(override=override):
                result = invoke(job, "--claim-ci-runtime", "--", sys.executable, "-c", "raise AssertionError()", override=override)
                assert result.returncode == 2, result.stdout + result.stderr
                assert (paths["run"] / "run-metadata.json").read_bytes() == before

    def test_dirty_source_is_not_claimed(self):
        job = self.job
        paths = init(job)
        (job[0] / "file.txt").write_text("changed", encoding="utf-8")
        assert invoke(job, "--claim-ci-runtime", "--", sys.executable, "-c", "pass").returncode == 2
        assert state(paths)[0]["status"] == "ci_reserved"


    def test_invalid_runner_command_path_before_allocation(self):
        job = self.job
        _, env, _ = job
        env["GITHUB_ENV"] = str(job[0] / "file.txt")
        assert invoke(job, "--github-env", "--reserve-ci-runtime").returncode == 2
        assert not (job[0] / ".project-local" / "runs").exists()


    def test_mismatched_ledger_lease_never_claimed(self):
        job = self.job
        paths = init(job)
        with dev.ledger_transaction(paths) as ledger:
            ledger["runs"][dev.run_key(paths)]["lease_id"] = "foreign"
        assert invoke(job, "--claim-ci-runtime", "--", sys.executable, "-c", "pass").returncode == 2
        assert dev._run_metadata(paths)["status"] == "ci_reserved"


    def test_actual_child_failure_and_cancellation_preserve(self):
        job = self.job
        paths = init(job)
        result = invoke(job, "--claim-ci-runtime", "--", sys.executable, "-c", "raise SystemExit(7)")
        assert result.returncode == 7
        meta, _ = state(paths)
        assert (meta["status"], meta["retention"], meta["exit_code"]) == ("failed", "DIAGNOSTIC_PRESERVE", 7)
        assert invoke(job, "--cancel-ci-runtime").returncode == 0
        assert invoke(job, "--claim-ci-runtime", "--", sys.executable, "-c", "pass").returncode == 2


    def test_cancel_before_producer_start_is_terminal_non_success(self):
        job = self.job
        paths = init(job)
        assert invoke(job, "--cancel-ci-runtime").returncode == 0
        meta, _ = state(paths)
        assert (meta["status"], meta["receipt_status"], meta["automatic_deletion"]) == (
            "cancelled", "CI_PRODUCER_NOT_STARTED", False)
        assert invoke(job, "--claim-ci-runtime", "--", sys.executable, "-c", "pass").returncode == 2


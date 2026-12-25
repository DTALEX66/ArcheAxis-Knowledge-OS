"""B11 Core release lifecycle probe: cold start, health readback, graceful shutdown.

This driver runs the real ``archeaxis-api.exe`` release binary against an isolated
workspace, reads the real HTTP ``/api/v1/system/version`` and
``/api/v1/workspaces/info`` responses, refuses malformed shutdown requests, sends
the documented human-session ``/api/v1/system/shutdown`` command, waits for the
process to exit, then restarts the same workspace and reads the persisted document
back before a second graceful shutdown.

It is not a Tauri host build, not an installed package, not a real user workspace and
not Owner acceptance. It never touches a model, the network or real data.

Usage:
  python -B scripts/runtime/dev.py --run-id <run> --preserve-run -- \
      <ci-python> -B scripts/ci/core_release_lifecycle_probe.py \
      --core-exe .project-local/build/cargo/release/archeaxis-api.exe \
      --workspace-dir .project-local/runs/<identity>/<run>/artifacts/workspace \
      --receipt .project-local/runs/<identity>/<run>/artifacts/lifecycle-receipt.json
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import real_core_grading_journey as grading  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
BOUNDARY = (
    "Real release Core process over real HTTP with synthetic data and synthetic "
    "fixtures; not a Tauri host, not an installed package, not real user data and "
    "not Owner acceptance. No model, network or paid service was used."
)


class LifecycleCore(grading.Core):
    """The shared real-Core launcher plus the session id needed for shutdown."""

    def __init__(self, exe: Path, workspace: Path, python: Path) -> None:
        super().__init__(exe, workspace, python)
        self.session_id: str | None = None

    def _launch_document(self) -> dict:
        document = super()._launch_document()
        self.session_id = document["session_id"]
        return document


def digest_file(path: Path) -> dict:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return {
        "relative_path": str(path.resolve().relative_to(ROOT)),
        "bytes": path.stat().st_size,
        "sha256": digest.hexdigest(),
        "mtime_unix": int(path.stat().st_mtime),
    }


def build_binding(path: Path, core_sha256: str) -> dict:
    """Bind the executed binary to its dev.py --qualify-core-build receipt."""
    data = json.loads(path.read_text(encoding="utf-8"))
    artifact = (data.get("core_build") or {}).get("artifact") or {}
    return {
        "receipt": str(path.resolve().relative_to(ROOT)),
        "receipt_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "build_status": data.get("status"),
        "build_exit_code": data.get("exit_code"),
        "build_source_commit": data.get("source_commit"),
        "build_source_tree": data.get("source_tree"),
        "build_dirty": data.get("dirty"),
        "build_source_patch_sha256": data.get("source_patch_sha256"),
        "artifact": artifact,
        "artifact_matches_executed_binary": artifact.get("sha256") == core_sha256,
    }


def source_identity() -> dict:
    return {
        "commit": os.environ.get("ARCHEAXIS_SOURCE_COMMIT", ""),
        "tree": os.environ.get("ARCHEAXIS_SOURCE_TREE", ""),
        "dirty": os.environ.get("ARCHEAXIS_SOURCE_DIRTY", ""),
        "patch_sha256": os.environ.get("ARCHEAXIS_SOURCE_PATCH_SHA256", ""),
        "worktree_root": os.environ.get("ARCHEAXIS_WORKTREE_ROOT", ""),
        "run_id": os.environ.get("ARCHEAXIS_RUN_ID", ""),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--core-exe", required=True, type=Path)
    parser.add_argument("--workspace-dir", required=True, type=Path)
    parser.add_argument("--python", type=Path, default=None)
    parser.add_argument("--receipt", type=Path, default=None)
    parser.add_argument("--build-receipt", type=Path, default=None,
                        help="optional dev.py --qualify-core-build execution.json to bind")
    args = parser.parse_args(argv)

    core_exe = args.core_exe.resolve()
    workspace = args.workspace_dir.resolve()
    python = (args.python or Path(sys.executable)).resolve()
    if not core_exe.is_file():
        print(f"core binary not found: {core_exe}", file=sys.stderr)
        return 2
    if not python.is_file():
        print(f"python interpreter not found: {python}", file=sys.stderr)
        return 2
    workspace.mkdir(parents=True, exist_ok=True)

    receipt: dict = {
        "schema": "aaos.core-release-lifecycle/v1",
        "executed_at": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        "status": "RUNNING",
        "core_exe": digest_file(core_exe),
        "core_build_binding": (build_binding(args.build_receipt, digest_file(core_exe)["sha256"])
                               if args.build_receipt is not None else None),
        "source": source_identity(),
        "environment": {
            "python": str(python),
            "python_version": platform.python_version(),
            "platform": platform.platform(),
            "archeaxis_python": os.environ.get("ARCHEAXIS_PYTHON", ""),
        },
        "workspace_db": str((workspace / "workspace.sqlite").resolve().relative_to(ROOT)),
        "steps": [],
        "boundary": BOUNDARY,
    }

    def step(name: str, value: dict) -> None:
        receipt["steps"].append({"step": name, **value})

    core = LifecycleCore(core_exe, workspace, python)
    try:
        # 1. Cold start on an empty workspace.
        core.start(timeout=60.0)
        step("cold start ready", {"port": core.port, "ready_lines": len(core.logs)})

        status, version = core.request("GET", "/api/v1/system/version")
        if status != 200 or not isinstance(version, dict):
            raise grading.CoreFailure(f"system version read failed: {status} {version}")
        step("system version", {"status": status, "runtime": version.get("runtime"),
                                 "sqlite_version": version.get("sqlite_version")})

        status, info = core.request("GET", "/api/v1/workspaces/info")
        if status != 200 or not isinstance(info, dict):
            raise grading.CoreFailure(f"workspace info read failed: {status} {info}")
        step("workspace info before writes", {"status": status, "info": info})

        # 2. Shutdown admission guards: wrong session id and machine credential fail.
        status, wrong_session = core.request(
            "POST", "/api/v1/system/shutdown", {"session_id": "0" * 32}
        )
        if status != 409:
            raise grading.CoreFailure(f"wrong session id was not 409: {status} {wrong_session}")
        step("wrong session id refused", {"status": status})

        status, machine_refusal = core.request(
            "POST", "/api/v1/system/shutdown",
            {"session_id": core.session_id}, token=core.machine_token,
        )
        if status != 403:
            raise grading.CoreFailure(f"machine token was not refused on shutdown: {status}")
        step("machine token refused on shutdown", {"status": status})

        # 3. One real write so the restart readback has something to preserve.
        status, document = core.request(
            "POST", "/api/v1/documents",
            {
                "create_request_id": "b11-lifecycle-synthetic",
                "title": "B11 lifecycle synthetic document",
                "editor_json": {
                    "type": "doc",
                    "content": [{"type": "paragraph",
                                 "content": [{"type": "text",
                                              "text": "B11 synthetic lifecycle readback."}]}],
                },
            },
        )
        if status != 201 or not document.get("document_id"):
            raise grading.CoreFailure(f"document create failed: {status} {document}")
        step("synthetic document created", {"status": status,
                                             "document_id": document["document_id"],
                                             "version": document.get("version"),
                                             "content_sha256": document.get("content_sha256")})

        status, before = core.request(
            "GET", f"/api/v1/documents/{document['document_id']}"
        )
        if status != 200 or before != document:
            raise grading.CoreFailure(f"document readback before shutdown differs: {status}")
        step("document readback before shutdown", {"status": status})

        # 4. Graceful shutdown through the documented human session command.
        status, shutdown = core.request(
            "POST", "/api/v1/system/shutdown", {"session_id": core.session_id}
        )
        if status != 202 or shutdown.get("state") != "draining":
            raise grading.CoreFailure(f"graceful shutdown not accepted: {status} {shutdown}")
        step("graceful shutdown accepted", {"status": status,
                                             "schema": shutdown.get("schema"),
                                             "state": shutdown.get("state")})
        process = core.proc
        assert process is not None
        try:
            exit_code = process.wait(timeout=30)
        except Exception as error:  # noqa: BLE001 - recorded as the observed failure
            core.stop()
            raise grading.CoreFailure(
                f"Core did not exit after graceful shutdown: {error}"
            ) from error
        core.proc = None
        step("Core exited after graceful shutdown", {"exit_code": exit_code})
        if exit_code != 0:
            raise grading.CoreFailure(f"graceful shutdown exited with {exit_code}")

        # 5. Cold restart on the same workspace: identity and write survive.
        core.start(timeout=60.0)
        step("restart ready", {"port": core.port})
        status, version2 = core.request("GET", "/api/v1/system/version")
        if status != 200:
            raise grading.CoreFailure(f"version read after restart failed: {status}")
        status, after = core.request(
            "GET", f"/api/v1/documents/{document['document_id']}"
        )
        if status != 200 or after != before:
            raise grading.CoreFailure(
                f"document changed across Core restart: {status} {after}"
            )
        step("document identical after restart", {"status": status,
                                                   "content_sha256": after.get("content_sha256")})

        # 6. Second graceful shutdown on the restarted process.
        status, shutdown2 = core.request(
            "POST", "/api/v1/system/shutdown", {"session_id": core.session_id}
        )
        if status != 202 or shutdown2.get("state") != "draining":
            raise grading.CoreFailure(f"second graceful shutdown not accepted: {status}")
        process = core.proc
        assert process is not None
        exit_code2 = process.wait(timeout=30)
        core.proc = None
        step("second graceful shutdown exited", {"exit_code": exit_code2})
        if exit_code2 != 0:
            raise grading.CoreFailure(f"second graceful shutdown exited with {exit_code2}")

        receipt["status"] = "PASS_SYNTHETIC_LIFECYCLE"
        receipt["result"] = {
            "cold_start": True,
            "system_version_200": True,
            "wrong_session_409": True,
            "machine_token_403": True,
            "graceful_shutdown_202": True,
            "graceful_exit_code": exit_code,
            "restart_readback_equal": True,
            "second_graceful_exit_code": exit_code2,
        }
    except Exception as error:  # noqa: BLE001 - failure is receipt data, not a crash
        receipt["status"] = "FAIL"
        receipt["error"] = f"{type(error).__name__}: {error}"
        try:
            core.stop()
        except Exception as cleanup:  # noqa: BLE001
            receipt["cleanup_error"] = str(cleanup)
    finally:
        db = workspace / "workspace.sqlite"
        receipt["workspace_db_exists"] = db.is_file()
        receipt["workspace_db_bytes"] = db.stat().st_size if db.is_file() else 0
        receipt["ended_at"] = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")
        text = json.dumps(receipt, ensure_ascii=False, indent=2) + "\n"
        if args.receipt is not None:
            args.receipt.parent.mkdir(parents=True, exist_ok=True)
            args.receipt.write_text(text, encoding="utf-8")
        print(json.dumps({
            "status": receipt["status"],
            "receipt": str(args.receipt) if args.receipt else None,
            "result": receipt.get("result"),
            "error": receipt.get("error"),
        }, ensure_ascii=False))
    return 0 if receipt["status"] == "PASS_SYNTHETIC_LIFECYCLE" else 1


if __name__ == "__main__":
    raise SystemExit(main())

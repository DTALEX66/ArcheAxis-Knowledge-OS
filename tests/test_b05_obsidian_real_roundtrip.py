"""B05: real Obsidian Vault <-> AAOS roundtrip through the real Core and CLI.

The probe in ``scripts/probes/b05_obsidian_real_roundtrip.py`` spawns the built release
Core (``archeaxis-api.exe``), imports real synthetic Vault files through the tracked
``scripts.ingest.obsidian_vault`` CLI, and drives external edits, AAOS edits, both
conflict choices, idempotent repeats, invalid-input refusals, old-version readback and a
cursor export re-imported into a fresh Core workspace.

It needs two local artifacts that this checkout may not have built: the release Core
binary and a Python environment with the declared ``markdown-it-py`` dependency (the
external CI venv is missing that package; the project-local uv environment has it). When
either is absent the test is skipped with the named reason, the same honest pattern the
live chain probes use; it never fabricates a pass. Run it directly for the full receipt:

    .project-local/build/<id>/venv/Scripts/python.exe scripts/probes/b05_obsidian_real_roundtrip.py \
        --workdir <new directory>
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
PROBE = ROOT / "scripts/probes/b05_obsidian_real_roundtrip.py"
CORE = ROOT / ".project-local/build/cargo/release/archeaxis-api.exe"


def _python_with_markdown_it() -> Path | None:
    """The declared dependency is installed in the project-local uv env, not always in CI."""
    candidates: list[Path] = [Path(sys.executable)]
    if os.environ.get("ARCHEAXIS_PYTHON"):
        candidates.insert(0, Path(os.environ["ARCHEAXIS_PYTHON"]))
    build = ROOT / ".project-local/build"
    if build.is_dir():
        candidates.extend(sorted(build.glob("*/venv/Scripts/python.exe")))
    venv = ROOT / ".venv/Scripts/python.exe"
    candidates.append(venv)
    for candidate in candidates:
        if not candidate.is_file():
            continue
        done = subprocess.run([str(candidate), "-c", "import markdown_it, yaml"],
                              capture_output=True, text=True, timeout=60)
        if done.returncode == 0:
            return candidate
    return None


def test_real_obsidian_roundtrip_runs_against_the_built_core(tmp_path: Path) -> None:
    if not CORE.is_file():
        pytest.skip("no built release Core in this checkout, so the real Vault roundtrip cannot run")
    if not PROBE.is_file():
        pytest.skip("the B05 probe is absent from this checkout")
    python = _python_with_markdown_it()
    if python is None:
        pytest.skip("no interpreter with markdown-it-py; the probe cannot run the Vault CLI")

    workdir = tmp_path / "b05-obsidian-roundtrip"
    completed = subprocess.run(
        [str(python), str(PROBE), "--workdir", str(workdir), "--python", str(python)],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=900,
    )
    lines = [line for line in completed.stdout.splitlines() if line.startswith("{")]
    assert lines, f"probe printed no receipt:\n{completed.stdout[-1500:]}\n{completed.stderr[-1500:]}"
    receipt = json.loads(lines[-1])
    assert completed.returncode == 0, f"{receipt}\n{completed.stderr[-1500:]}"
    assert receipt["ok"] is True, receipt
    assert receipt["check_count"] >= 200, receipt
    assert receipt["checks_passed"] == receipt["check_count"], receipt
    result = json.loads((workdir / "result.json").read_text(encoding="utf-8"))
    assert result["schema"] == "archeaxis.b05-obsidian-roundtrip/v1", result["schema"]
    assert result["ok"] is True
    assert all(check["ok"] for check in result["checks"])
    readings = result["readings"]
    # A real two-way, incremental and conflict-ridden roundtrip, not a single import.
    assert readings["external_round"]["actions"], readings["external_round"]
    assert {row["action"] for row in readings["external_round"]["actions"]} >= {
        "pulled", "added_from_vault", "renamed", "removed_from_vault"}
    assert {row["action"] for row in readings["aaos_round"]["actions"]} >= {"pushed"}
    assert set(readings["conflicts"]) == {"vault_choice", "aaos_choice"}
    assert readings["negative"]["stale_draft_status"] == 409
    assert readings["export"]["files"] == 11
    assert readings["fresh_import"]["documents"] == 9
    assert readings["workerless"]["vault_members_status"] == 200
    assert readings["workerless"]["second_sync_unchanged"] == 9

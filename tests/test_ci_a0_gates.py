from __future__ import annotations

import json
import re
import shlex
import tomllib
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = ROOT / ".github" / "workflows" / "ci.yml"


def test_os_tests_prepare_their_locked_dom_and_browser_dependencies() -> None:
    import yaml

    steps = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))["jobs"]["test"]["steps"]
    node = next(step for step in steps if step.get("name") == "Set up Node for OS-level DOM contract tests")
    assert node["with"]["node-version"] == "24"
    assert node["with"]["cache-dependency-path"] == "frontend/package-lock.json"
    dom = next(step for step in steps if step.get("name") == "Install locked OS-level DOM dependencies")
    assert "npm ci --prefix frontend --ignore-scripts" in dom["run"]
    assert "test -f frontend/node_modules/jsdom/package.json" in dom["run"]
    browser = next(step for step in steps if step.get("name") == "Install Chromium for OS-level layout regressions")
    assert browser["run"] == "python -m playwright install --with-deps chromium"
    tests = next(step for step in steps if step.get("name") == "Run OS-level tests")
    assert steps.index(node) < steps.index(dom) < steps.index(browser) < steps.index(tests)


def _job_section(workflow: str, name: str, next_name: str) -> str:
    return workflow.split(f"\n  {name}:", 1)[1].split(f"\n  {next_name}:", 1)[0]


def test_ci_runs_javascript_and_real_browser_gates() -> None:
    workflow = WORKFLOW.read_text(encoding="utf-8")

    assert "node --check app/workspace/ui/assets/app.js" not in workflow
    assert "browser-smoke:" in workflow
    assert "npm ci --prefix frontend" in workflow
    assert "python scripts/a0_browser_smoke.py" in workflow
    assert "python -m playwright install --with-deps chromium" in workflow


def test_browser_gate_runs_current_workbench_contracts_after_install() -> None:
    import yaml

    steps = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))["jobs"]["browser-smoke"]["steps"]
    install = next(step for step in steps if "npm ci --prefix frontend" in step.get("run", ""))
    workbench = next(step for step in steps if "src/__tests__/UiFirstWorkspace.test.tsx" in step.get("run", ""))
    assert steps.index(install) < steps.index(workbench)
    assert workbench.get("working-directory") == "frontend"
    assert "src/__tests__/App.test.tsx" in workbench["run"]
    assert not workbench.get("continue-on-error", False)
    assert "if" not in workbench


def test_windows_runtime_smoke_probes_only_the_api_and_retired_ui_boundary() -> None:
    smoke = (ROOT / "scripts/runtime_http_smoke.py").read_text(encoding="utf-8")

    assert "WORKSPACE_SCRIPT_PATH" not in smoke
    assert "WORKSPACE_STYLE_PATH" not in smoke
    assert "HTTPError" in smoke
    assert "error.code == 410" in smoke
    assert "def runtime_log_path" in smoke
    assert '".project-local" / "task-runtime"' in smoke
    assert "tempfile.gettempdir" not in smoke
    assert 'version["release"]["status"] == "unreleased"' not in smoke


def test_ci_supports_explicit_full_qualification_for_a_selected_sha() -> None:
    workflow = WORKFLOW.read_text(encoding="utf-8")

    assert "workflow_dispatch:" in workflow
    assert "force_full:" in workflow
    assert "Run every qualification gate for the selected SHA" in workflow
    assert "CI_FORCE_FULL: ${{ github.event_name == 'workflow_dispatch' && inputs.force_full }}" in workflow


def test_ci_cancels_superseded_main_runs() -> None:
    """The newest main SHA must never wait behind a stale failed release run."""
    workflow = WORKFLOW.read_text(encoding="utf-8")

    assert "group: ci-${{ github.event_name" in workflow
    assert "cancel-in-progress: true" in workflow


def test_ci_runs_risk_owned_python_targets_without_the_primary_suite() -> None:
    """Targeted GatePlan IDs must select a focused job, not the full suite."""
    workflow = WORKFLOW.read_text(encoding="utf-8")

    for job_name, gate_name, target in (
        ("format-targeted", "format-targeted", "tests/test_ingestion.py"),
        ("migration-targeted", "migration-targeted", "tests/test_migration_runner.py"),
        ("security-targeted", "security-targeted", "tests/test_approved_paths.py"),
    ):
        block = workflow.split(f"\n  {job_name}:", 1)[1]
        assert f"contains(needs.gateplan.outputs.required_gates, '{gate_name}')" in block
        assert target in block

    primary = _job_section(workflow, "test", "format-targeted")
    assert "contains(needs.gateplan.outputs.required_gates, 'format-targeted')" not in primary
    assert "contains(needs.gateplan.outputs.required_gates, 'migration-targeted')" not in primary
    assert "contains(needs.gateplan.outputs.required_gates, 'security-targeted')" not in primary


def test_ci_publishes_lock_bound_release_candidate_provenance() -> None:
    workflow = WORKFLOW.read_text(encoding="utf-8")
    desktop = _job_section(workflow, "desktop-build", "installer-lifecycle")

    assert "cache: npm" in desktop
    assert "release-candidate.json" in desktop
    assert "release-candidate" in desktop
    assert "src-tauri/Cargo.lock" in desktop
    assert "frontend/package-lock.json" in desktop
    assert "uv.lock" in desktop
    assert "frontend-dist.zip" in desktop
    assert "release_candidate_inject_identity.py" in desktop


def test_release_promotes_the_exact_ci_candidate_without_rebuilding_nsis() -> None:
    """A release must publish the lifecycle-qualified CI installer byte-for-byte."""
    workflow = (ROOT / ".github" / "workflows" / "release.yml").read_text(encoding="utf-8")

    assert "gh run download" in workflow
    assert "release-candidate" in workflow
    assert "release-candidate.json" in workflow
    assert "candidate provenance commit mismatch" in workflow
    assert "candidate installer SHA-256 mismatch" in workflow
    assert "candidate executable SHA-256 mismatch" in workflow
    assert "candidate frontend SHA-256 mismatch" in workflow
    assert "Expand-Archive" in workflow
    assert "promoted installer SHA-256 mismatch" in workflow
    release_build = "tauri.cmd build --config src-tauri/tauri.conf.json --bundles nsis"
    assert release_build not in workflow
    release_lifecycle = workflow.split("- name: Verify installed NSIS lifecycle", 1)[1].split(
        "- name: Build release wheel, installer, and distribution archives", 1
    )[0]
    assert "-RequireReleaseIdentity" not in release_lifecycle


def test_ci_lifecycle_verifies_the_published_release_candidate() -> None:
    """The lifecycle gate must install the same candidate Release later promotes."""
    workflow = WORKFLOW.read_text(encoding="utf-8")
    lifecycle = _job_section(workflow, "installer-lifecycle", "a0-gates")

    assert "name: release-candidate" in lifecycle
    assert "release-candidate.json" in lifecycle
    assert "candidate installer SHA-256 mismatch" in lifecycle
    assert "-RequireCandidateIdentity" in lifecycle


def test_ci_runs_windows_runtime_smoke() -> None:
    workflow = WORKFLOW.read_text(encoding="utf-8")

    assert "windows-runtime-smoke:" in workflow
    assert "runs-on: windows-latest" in workflow
    assert "python -m app.runtime_entrypoint migrate" in workflow
    assert "python scripts/runtime_http_smoke.py" in workflow


def test_ci_minimal_jobs_include_runtime_server_without_editable_install() -> None:
    workflow = WORKFLOW.read_text(encoding="utf-8")
    test_job = _job_section(workflow, "test", "lint")
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    ci_group = project["dependency-groups"]["ci"]

    assert "uvicorn[standard]>=0.22" in ci_group
    assert "playwright>=1.61,<1.62" in ci_group
    assert "uv export --frozen --only-group ci" in test_job
    assert '--require-hashes -r "$artifacts/locked-ci.txt"' in test_job
    assert "uv pip install --system --no-deps -e ." not in test_job
    assert "fetch-depth: 0" in test_job


def test_locked_dependency_exports_stay_out_of_source_identity() -> None:
    """Temporary locked exports must not pollute the exact CI source tree."""
    import re
    workflow = WORKFLOW.read_text(encoding="utf-8")
    exports = re.findall(r'uv export[^\n]*--output-file ([^\n]+)', workflow)
    assert len(exports) >= 12
    assert all(value.startswith('"$artifacts/locked-') for value in exports)
    for value in exports:
        assert '--require-hashes -r ' + value in workflow
    scheduler = _job_section(workflow, "rust-vnext", "contracts-vnext")
    assert 'artifacts="$(cygpath -u "$ARCHEAXIS_RUN_ROOT")/artifacts"' in scheduler
    assert 'mkdir -p "$artifacts"' in scheduler
    assert 'python -B scripts/runtime/dev.py --github-env' in scheduler


def test_owned_run_exports_preserve_committed_source_identity(tmp_path: Path) -> None:
    import subprocess
    from scripts.runtime.dev import worktree_identity

    def run(*args: str) -> None:
        subprocess.run(["git", *args], cwd=tmp_path, check=True, capture_output=True)

    run("init", "-q")
    run("config", "user.name", "CI fixture")
    run("config", "user.email", "ci-fixture@example.invalid")
    (tmp_path / ".gitignore").write_text(".project-local/\n", encoding="utf-8")
    run("add", ".gitignore")
    run("commit", "-qm", "tracked fixture")
    clean = worktree_identity(tmp_path)
    assert clean[0] is False
    misplaced = tmp_path / "locked-ci.txt"
    misplaced.write_text("synthetic locked export", encoding="utf-8")
    assert worktree_identity(tmp_path)[0] is True
    destination = tmp_path / ".project-local" / "runs" / "fixture" / "artifacts"
    destination.mkdir(parents=True)
    misplaced.rename(destination / "locked-ci.txt")
    assert worktree_identity(tmp_path) == clean
    (tmp_path / ".gitignore").write_text(".project-local/\nreal-source/\n", encoding="utf-8")
    assert worktree_identity(tmp_path)[0] is True


def test_desktop_runtime_declares_local_asr_dependency() -> None:
    """A released desktop runtime must include its advertised local ASR engine."""
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))

    assert "faster-whisper>=1.1" in project["project"]["dependencies"]


def test_ci_builds_and_tests_the_windows_desktop_shell() -> None:
    workflow = WORKFLOW.read_text(encoding="utf-8")
    desktop_job = _job_section(workflow, "desktop-build", "installer-lifecycle")

    assert "desktop-fast:" in workflow
    assert "desktop-build:" in workflow
    assert "installer-lifecycle:" in workflow
    assert '".project-local/task-runtime/tauri-build.log"' in desktop_job
    assert "Start-Process -FilePath 'cmd.exe'" in desktop_job
    assert "Tauri Windows build failed with exit code" in desktop_job
    assert "::error title=tauri-build::" in desktop_job
    assert 'python-version: "3.12"' in desktop_job
    assert "python -m desktop.scripts.prepare_bundle" in desktop_job
    desktop_fast = _job_section(workflow, "desktop-fast", "desktop-build")
    assert desktop_fast.index("Prepare the installed Python runtime") < desktop_fast.index(
        "Test the canonical Windows desktop shell"
    )
    assert "cargo install cargo-audit --version 0.22.2 --locked" in desktop_job
    assert '& $cargoAudit audit --file Cargo.lock' in desktop_job
    assert '$cargoBin = Join-Path $env:CARGO_HOME "bin"' in desktop_job
    assert '--locked --root $env:CARGO_HOME' in desktop_job
    assert 'scripts\\runtime\\frontend.mjs' in desktop_job
    assert 'tauri --receipt' in desktop_job
    assert '-- build --config src-tauri\\tauri.conf.json --bundles nsis' in desktop_job
    assert 'Compress-Archive -LiteralPath $frontendReceipt.frontend_dist' in desktop_job
    assert "timeout-minutes: 45" in desktop_job
    lifecycle_job = _job_section(workflow, "installer-lifecycle", "a0-gates")
    assert "./desktop/scripts/verify_nsis_install.ps1" in lifecycle_job
    assert "lifecycle-receipt.json" in lifecycle_job
    assert "actions/upload-artifact@" in desktop_job
    assert "actions/download-artifact@" in lifecycle_job
    assert (
        'Get-ChildItem "src-tauri/target/release/bundle/nsis/*.exe"'
        not in desktop_job
    )
    assert 'Remove-Item -LiteralPath ".project-local/build/tauri/release/bundle/nsis"' in desktop_job
    assert 'Get-ChildItem ".project-local/build/tauri/release/bundle/nsis" -Filter "*.exe" -File' in desktop_job
    assert 'ArcheAxis Knowledge_$($package.version)_x64-setup.exe' in desktop_job
    assert 'Write-Host "NSIS installers found:' in desktop_job


def test_desktop_jobs_prepare_the_same_authoritative_candidate() -> None:
    import yaml

    jobs = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))["jobs"]
    def candidate_commands(script: str) -> list[list[str]]:
        lines = [line.strip() for line in script.splitlines()
                 if line.strip() and not line.lstrip().startswith("#")]
        commands = [line for line in lines
                    if "cargo build" in line or "desktop.scripts.prepare_bundle" in line]
        expected = [
            ["python", "-B", "scripts/runtime/dev.py", "--", "cargo", "build",
             "-p", "archeaxis-api", "--bin", "archeaxis-api", "--release", "--locked"],
            ["python", "-m", "desktop.scripts.prepare_bundle", "--backend-candidate",
             "--repository", ".", "--destination", ".project-local/rt", "--core",
             "$env:CARGO_TARGET_DIR/release/archeaxis-api.exe",
               "--asr-model", ".project-local/cache/asr-models/faster-whisper-base",
               "--openmaic-node-dir", "$nodeDir",
               "--run-id", "$runtimeRunId", "--ci-runtime-checkpoint", "$runtimeCheckpoint",
             "--storage-purpose", "Locked runtime qualification", "--storage-sharing", "Shared cache and isolated runtime",
             "--storage-retention-reason", "Current job qualification evidence"],
        ]
        parsed = [shlex.split(line) for line in commands]
        assert parsed == expected, parsed
        for command in commands:
            assert lines[lines.index(command) + 1] == "if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }"
        assert "--core-only" not in script
        return parsed

    preparations = []
    scripts = []
    for job in ("desktop-fast", "desktop-build"):
        step = next(item for item in jobs[job]["steps"]
                    if item.get("name") == "Prepare the installed Python runtime")
        scripts.append(step["run"])
        preparations.append(candidate_commands(step["run"]))
        assert step["working-directory"] == "${{ github.workspace }}"
    # BE10 may additionally publish its just-built preview path; both jobs must
    # still build and package the same routed, locked Core in the same order.
    assert preparations[0] == preparations[1]
    for before, after in (
        ("--locked", ""),
        ("--backend-candidate", "--core-only"),
        ("scripts/runtime/dev.py -- ", ""),
        ("$env:CARGO_TARGET_DIR/release/archeaxis-api.exe", "stale/archeaxis-api.exe"),
        ("if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }", "Write-Host ignored"),
    ):
        assert before in scripts[1]
        with pytest.raises(AssertionError):
            candidate_commands(scripts[1].replace(before, after))


def test_desktop_build_has_a_process_level_deadline() -> None:
    """A hung Tauri child must not outlive the CI job timeout indefinitely."""
    workflow = WORKFLOW.read_text(encoding="utf-8")
    desktop_job = _job_section(workflow, "desktop-build", "installer-lifecycle")

    assert "Start-Process -FilePath 'cmd.exe'" in desktop_job
    assert "WaitForExit(1200000)" in desktop_job
    assert "Tauri Windows build exceeded the 20 minute process deadline" in desktop_job


def test_desktop_close_request_destroys_native_window_before_exit() -> None:
    source = (ROOT / "desktop/src-tauri/src/lib.rs").read_text(encoding="utf-8")

    close_handler = source.split(".on_window_event(|window, event|", 1)[1].split(
        ".build(tauri::generate_context!())", 1
    )[0]
    assert "WindowEvent::CloseRequested" in close_handler
    assert "api.prevent_close()" in close_handler
    assert "window.app_handle().exit(0)" in close_handler
    assert "window.destroy()" in close_handler
    assert "window.close()" not in close_handler
    assert "thread::sleep" not in close_handler


def test_desktop_shell_uses_the_product_version_everywhere() -> None:
    product_version = json.loads(
        (ROOT / "app/release-manifest.json").read_text(encoding="utf-8")
    )["product"]["version"]
    package = json.loads((ROOT / "desktop/package.json").read_text(encoding="utf-8"))
    package_lock = json.loads(
        (ROOT / "desktop/package-lock.json").read_text(encoding="utf-8")
    )
    tauri = json.loads(
        (ROOT / "desktop/src-tauri/tauri.conf.json").read_text(encoding="utf-8")
    )
    cargo_version = re.search(
        r'^version = "([^"]+)"$',
        (ROOT / "desktop/src-tauri/Cargo.toml").read_text(encoding="utf-8"),
        flags=re.MULTILINE,
    )
    assert cargo_version is not None

    cargo_lock_root = re.search(
        r'name = "archeaxis-desktop-shell"\nversion = "([^"]+)"',
        (ROOT / "desktop/src-tauri/Cargo.lock").read_text(encoding="utf-8"),
    )
    assert cargo_lock_root is not None, "Cargo.lock root package not found"

    assert {
        package["version"],
        package_lock["version"],
        package_lock["packages"][""]["version"],
        tauri["version"],
        cargo_version.group(1),
        cargo_lock_root.group(1),
    } == {product_version}

    root_tauri = json.loads((ROOT / "src-tauri/tauri.conf.json").read_text(encoding="utf-8"))
    root_cargo = tomllib.loads((ROOT / "src-tauri/Cargo.toml").read_text(encoding="utf-8"))
    frontend = json.loads((ROOT / "frontend/package.json").read_text(encoding="utf-8"))
    assert {root_tauri["version"], root_cargo["package"]["version"], frontend["version"]} == {
        product_version
    }


def test_v0_1_beta_development_version_uses_one_version_everywhere() -> None:
    expected_version = "0.1.0"
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    manifest = json.loads(
        (ROOT / "app/release-manifest.json").read_text(encoding="utf-8")
    )
    package = json.loads((ROOT / "desktop/package.json").read_text(encoding="utf-8"))
    package_lock = json.loads(
        (ROOT / "desktop/package-lock.json").read_text(encoding="utf-8")
    )
    tauri = json.loads(
        (ROOT / "desktop/src-tauri/tauri.conf.json").read_text(encoding="utf-8")
    )
    cargo = tomllib.loads(
        (ROOT / "desktop/src-tauri/Cargo.toml").read_text(encoding="utf-8")
    )
    release_workflow = (
        ROOT / ".github/workflows/release.yml"
    ).read_text(encoding="utf-8")

    assert {
        project["project"]["version"],
        manifest["product"]["version"],
        package["version"],
        package_lock["version"],
        package_lock["packages"][""]["version"],
        tauri["version"],
        cargo["package"]["version"],
    } == {expected_version}
    # release workflow consumes the tag-derived version dynamically and
    # verifies the four sources against the tag (AXW-REL-002): no hardcoded
    # version/asset names may remain
    assert "--version ${{ steps.resolve_version.outputs.release_version }}" in release_workflow
    assert "Resolve and verify release version" in release_workflow
    assert "release_version=" in release_workflow
    assert "'pyproject.toml' = $pyVersion" in release_workflow
    assert "'package.json' = $pkgVersion" in release_workflow
    assert "'tauri.conf.json' = $tauriVersion" in release_workflow
    assert "ArcheAxis.Knowledge-v${{ steps.resolve_version.outputs.release_version }}-Windows-x64-Setup.exe" in release_workflow
    assert "frontend/package-lock.json" in release_workflow
    assert "src-tauri/Cargo.lock" in release_workflow
    assert "--exe .project-local/build/tauri/release/ArcheAxis.exe" in release_workflow
    assert '--frontend "$env:ARCHEAXIS_FRONTEND_DIST"' in release_workflow
    assert f"--version {expected_version}" not in release_workflow
    assert (
        'name = "archeaxis-workspace"\nversion = "0.1.0"\nsource = { editable = "." }'
        in (ROOT / "uv.lock").read_text(encoding="utf-8")
    )
    assert 'load_release_manifest()["product"]["version"]' in (ROOT / "app/main.py").read_text(encoding="utf-8")
    for path in ("config/defaults.yaml", "desktop/scripts/verify_nsis_install.ps1"):
        text = (ROOT / path).read_text(encoding="utf-8")
        assert expected_version in text
        assert "0.5.0" not in text
    lifecycle = (ROOT / "desktop/scripts/verify_nsis_install.ps1").read_text(
        encoding="utf-8"
    )
    assert "v0.1.0" in lifecycle
    assert "function Wait-ArcheAxisWindow" in lifecycle
    assert "$Shell.Refresh()" in lifecycle
    assert "class ArcheAxisWindow" in lifecycle
    assert "FindVisibleTopLevelWindow([uint32]$Shell.Id)" in lifecycle
    assert "PostClose($WindowHandle, [uint32]$Shell.Id)" in lifecycle
    assert ".CloseMainWindow()" not in lifecycle
    assert "desktop shell rejected WM_CLOSE" in lifecycle
    assert "desktop shell did not exit after WM_CLOSE" in lifecycle


def test_wheel_gate_requires_release_but_not_the_retired_workspace_ui() -> None:
    workflow = WORKFLOW.read_text(encoding="utf-8")
    wheel_job = _job_section(workflow, "wheel-smoke", "browser-smoke")

    assert '"app/release-manifest.json"' in workflow
    assert '"app/workspace/ui/index.html"' not in workflow
    assert '"app/workspace/ui/assets/styles.css"' not in workflow
    assert '"app/workspace/ui/assets/app.js"' not in workflow
    assert "assert client.get(\"/workspace\").status_code == 410" in workflow
    assert "assert client.get(\"/kb\").status_code == 410" in workflow
    assert "assert client.get(\"/workspace/api/status\").status_code == 200" in workflow
    assert "payload['job_id']" not in wheel_job
    assert "SELECT job_id, aggregate_id FROM workspace_jobs_v1" in wheel_job


def test_wheel_ocr_smoke_uses_a_tesseract_identity_accepted_by_the_resolver() -> None:
    """A fake executable must satisfy the same product usability contract."""
    workflow = WORKFLOW.read_text(encoding="utf-8")
    wheel_job = _job_section(workflow, "wheel-smoke", "browser-smoke")

    # The workflow embeds a Python string literal, so its shell newline must
    # remain escaped in YAML source and become a real newline only at runtime.
    assert r'printf \"tesseract 5.0.0\\n\"' in wheel_job
    assert 'assert result["text"] == "installed wheel OCR"' in wheel_job


def test_ci_exposes_one_stable_a0_required_check() -> None:
    workflow = WORKFLOW.read_text(encoding="utf-8")

    assert "a0-gates:" in workflow
    assert "gateplan" in workflow.split("a0-gates:", 1)[0] or "needs:" in workflow
    assert 'if: ${{ always() }}' in workflow
    assert "exit 1" in workflow
    # ci-verdict semantics: validates required gates, allows legit not-required skip
    assert "Validate required gates against GatePlan" in workflow
    assert "REQUIRED_GATES" in workflow
    assert "ci-verdict: all required gates success" in workflow


def test_ci_verdict_requires_semantic_gate_ids_not_job_names() -> None:
    """AXW-003A: the aggregator must gate on GatePlan semantic IDs, not the
    GitHub job name. GatePlan emits `py-primary` for the OS/KB suite and
    `static` for convention/architecture checks. A `require test` that matches
    the job name instead of the gate ID can never fire, letting a required
    `py-primary` failure slip through as a green ci-verdict.
    """
    workflow = WORKFLOW.read_text(encoding="utf-8")
    verdict = workflow.split("Validate required gates against GatePlan", 1)[1]

    # The aggregator must reference every required-conditional gate by its
    # semantic GatePlan ID (the same string the classifier emits), not a bare
    # GitHub job name.
    for gate_id in (
        "py-primary",
        "static",
        "lint",
        "py-compat",
        "wheel-smoke",
        "browser-smoke",
        "windows-runtime",
        "desktop-fast",
        "desktop-build",
        "installer-lifecycle",
    ):
        assert f"require {gate_id}" in verdict, f"ci-verdict missing require {gate_id}"

    # The job name `test` is not a GatePlan ID; requiring it is a no-op that
    # would mask a required py-primary failure. Its presence is the AXW-003A bug.
    assert "require test " not in verdict.replace("test ", "", 0).replace(
        "py-primary", ""
    ) or "require test " not in verdict


def test_ci_verdict_does_not_require_orphan_job_name_test() -> None:
    """AXW-003A reverse regression: ci-verdict must never `require test` because
    GatePlan never emits a `test` gate; `py-primary` is the semantic ID for the
    OS/KB/integration suite. Requiring `test` (the GitHub job name) is dead code
    that lets a required py-primary suite failure pass the aggregate.
    """
    workflow = WORKFLOW.read_text(encoding="utf-8")
    verdict = workflow.split("Validate required gates against GatePlan", 1)[1]
    # The verdict body must not contain a `require test` invocation (job-name gate).
    # It may mention `test` in the env var TEST_RESULT only, not as a require key.
    assert "require test " not in verdict
    # Sanity: the suite env var that carries the OS/KB test result is present.
    assert "TEST_RESULT" in verdict


def test_selective_heavy_jobs_gate_on_gateplan() -> None:
    import yaml
    jobs = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))["jobs"]
    for job, gate in (
        ("wheel-smoke", "wheel-smoke"), ("browser-smoke", "browser-smoke"),
        ("windows-runtime-smoke", "windows-runtime"), ("desktop-fast", "desktop-fast"),
        ("desktop-build", "desktop-build"),
    ):
        assert {"gateplan", "lint"} <= set(jobs[job]["needs"])
        assert f"contains(needs.gateplan.outputs.required_gates, '{gate}')" in jobs[job]["if"]
        assert "full_qualification == 'true'" in jobs[job]["if"]
        assert "needs.gateplan.result != 'success'" not in jobs[job]["if"]
    assert "workflow_dispatch" in jobs["installer-lifecycle"]["if"]
    assert "inputs.force_full" in jobs["installer-lifecycle"]["if"]
    lifecycle_condition = jobs["installer-lifecycle"]["if"]
    assert "needs.desktop-build.result == 'success'" in lifecycle_condition
    assert "|| contains(needs.gateplan.outputs.required_gates, 'installer-lifecycle')" in lifecycle_condition
    # Missing/failed GatePlan stays red in the stable summary, without launching
    # the heavy matrix just to obtain a red result.
    assert 'if [ "${{ needs.gateplan.result }}" != "success" ]' in WORKFLOW.read_text(encoding="utf-8")


def test_runtime_policy_uses_python_311_floor_and_python_312_desktop() -> None:
    workflow = WORKFLOW.read_text(encoding="utf-8")
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    manifest = json.loads((ROOT / "app" / "release-manifest.json").read_text(encoding="utf-8"))
    test_job = _job_section(workflow, "test", "lint")

    assert project["project"]["requires-python"] == ">=3.11.5"
    assert manifest["product"]["requires_python"] == project["project"]["requires-python"]
    assert project["tool"]["ruff"]["target-version"] == "py311"
    assert {"UP017", "UP042"} <= set(project["tool"]["ruff"]["lint"]["ignore"])
    assert project["tool"]["mypy"]["python_version"] == "3.11"
    assert 'python-version: ["3.12"]' in test_job
    compat_job = _job_section(workflow, "py-compat", "lint")
    assert 'python-version: ["3.11", "3.13"]' in compat_job
    assert '"3.10"' not in test_job
    ci_adapters = project["dependency-groups"]["ci-adapters"]
    for requirement in (
        "markitdown[pdf,docx,pptx,xlsx]>=0.1",
        "newspaper4k>=0.9",
        "readabilipy>=0.3",
        "trafilatura>=1.6",
        "youtube-transcript-api>=1.2",
    ):
        assert requirement in ci_adapters
    assert "--only-group ci-adapters" in test_job
    assert "ffmpeg tesseract-ocr" in test_job
    assert "cache-dependency-glob: uv.lock" in workflow

    for job_name, next_name in (
        ("lint", "wheel-smoke"),
        ("wheel-smoke", "browser-smoke"),
        ("browser-smoke", "windows-runtime-smoke"),
        ("windows-runtime-smoke", "desktop-fast"),
        ("desktop-fast", "desktop-build"),
        ("desktop-build", "installer-lifecycle"),
    ):
        assert 'python-version: "3.12"' in _job_section(workflow, job_name, next_name)


def test_wheel_smoke_step_cannot_import_the_checkout_instead_of_the_wheel() -> None:
    """The installed-runtime smoke step must not silently test repository sources.

    `scripts/runtime/dev.py --github-env` publishes `PYTHONPATH=<checkout root>`
    through `GITHUB_ENV`, and `GITHUB_ENV` variables persist into every later
    step of the same job. The `wheel-smoke` job's first step calls it, so the
    step named "Smoke-test installed runtime outside repository" inherited a
    `sys.path` entry pointing at the checkout: `import app` and
    `load_release_manifest()` resolved to repository sources and
    `importlib.metadata` exposed the checkout's `archeaxis_workspace.egg-info`
    alongside the wheel's `.dist-info`.

    The step's original guard could not detect this, because it compared a
    `sys.path` entry's *basename* against the string `knowledge_base`; a checkout
    root is named after the repository, so the predicate stayed True while the
    leak was active.

    Reproduced with a wheel built from `0db29842` (the SHA whose forced
    qualification failed): with `PYTHONPATH=<checkout>` the probe reported
    `app.release.__file__` inside the checkout and *two* `archeaxis-workspace`
    distributions, while `PYTHONPATH=""` resolved both from the wheel.
    """
    import yaml

    doc = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))
    step = next(
        item
        for item in doc["jobs"]["wheel-smoke"]["steps"]
        if str(item.get("name", "")).startswith("Smoke-test")
    )

    # 1. The inherited checkout path is cleared, so the wheel is what is imported.
    assert step["env"]["PYTHONPATH"] == ""
    assert step["working-directory"] == "${{ runner.temp }}"

    script = step["run"]
    # 2. Exactly one installed distribution is asserted, so a second (stale or
    #    checkout-derived) archeaxis-workspace record cannot pass unnoticed.
    assert "len(records) == 1" in script
    # 3. The guard compares sys.path entries against the checkout root, which is
    #    what actually detects source shadowing.
    assert 'Path(os.environ["GITHUB_WORKSPACE"]).resolve()' in script
    assert "Path(entry).resolve() == checkout" in script
    # 4. The version assertion still demands equality - it may not be weakened -
    #    and its message now carries both observed values.
    assert "assert installed == manifest_version" in script
    assert "assert installed != manifest_version" not in script
    assert "product.version {manifest_version!r}" in script
    assert 'installed_version("archeaxis-workspace")' in script
    assert script.index("GITHUB_WORKSPACE") < script.index("manifest_version")

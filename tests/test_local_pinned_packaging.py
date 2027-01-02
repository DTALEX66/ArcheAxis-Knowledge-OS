"""Synthetic contract tests. No Tauri, Core, installer or model is executed."""
import builtins
import copy
import hashlib
import json
import os
from pathlib import Path
from types import SimpleNamespace

import pytest

from scripts.release import local_pinned_packaging as local


def put(path, content=b"synthetic"):
    os.makedirs(local.portable.native(path.parent), exist_ok=True)
    with open(local.portable.native(path), "wb") as stream:
        stream.write(content)
    return local.file_row(path)


def test_missing_generated_output_estimate_rejected_before_copy(tmp_path, monkeypatch):
    source = tmp_path / "candidate"
    member = put(source / "ArcheAxis.exe")
    nsis = tmp_path / "nsis"
    tool = put(nsis / "makensis.exe")
    identity = {"payload": {"files": {"ArcheAxis.exe": member}}}
    consumers = {"tool_trees": {"nsis": {"path": str(nsis), "files": {"makensis.exe": tool}}}}
    monkeypatch.setattr(local, "qualify", lambda *args: identity)
    monkeypatch.setattr(local, "bundle_consumer_inventory", lambda *args: consumers)
    monkeypatch.setattr(local, "owned_path", lambda root, path, **kwargs: path)
    monkeypatch.setattr(local, "copy_member", lambda *args: pytest.fail("unguarded copy attempted"))
    output = tmp_path / "output"
    with pytest.raises(ValueError, match="generated.*positive.*estimate"):
        local.bundle(tmp_path, {"candidate": str(source)}, output, tmp_path / "node.exe", consumers)
    assert not output.exists()


@pytest.mark.parametrize("estimate", [0, -1, True, 1.5, "1"])
def test_invalid_generated_output_estimate_rejected_before_any_write(tmp_path, monkeypatch, estimate):
    output = tmp_path / "output"
    monkeypatch.setattr(local, "qualify", lambda *args: pytest.fail("qualification should not start"))
    with pytest.raises(ValueError, match="generated.*positive.*estimate"):
        local.bundle(tmp_path, {}, output, tmp_path / "node.exe", {}, storage_generated_bytes=estimate)
    assert not output.exists()


def pinned_growth_fixture(tmp_path, monkeypatch):
    """Tiny copied inputs with the actual shared checkpoint/review code."""
    portable = local.portable
    monkeypatch.setattr(portable, "REPO", tmp_path)
    run = tmp_path / ".project-local/runs/0123456789/pinned"
    artifacts = run / "artifacts"
    artifacts.mkdir(parents=True)
    paths = {"root": tmp_path, "run": run, "artifacts": artifacts}
    monkeypatch.setattr(portable.dev, "layout", lambda *args: paths)
    report = {"schema": "aaos.storage-footprint/v2", "repository": str(tmp_path),
              "measured_at": "2026-11-01T00:00:00+00:00", "readable_bytes": 3 * 1024 ** 3,
              "measurement_status": "PARTIAL", "measurement_errors": [{"error": "synthetic denial"}],
              "excluded_private": ["private-preserved"], "excluded_checkouts": [], "out_of_layout": [],
              "dev_root": [{"name": "runs/", "bytes": 3 * 1024 ** 3, "budget_gb": 2.0,
                            "over_budget": True}]}
    baseline = tmp_path / ".project-local/runs/0123456789/checkpoint/artifacts/storage.json"
    raw = json.dumps(report).encode()
    put(baseline, raw)
    descriptor = {"schema": portable.CHECKPOINT_SCHEMA, "path": baseline.relative_to(tmp_path).as_posix(),
                  "bytes": len(raw), "sha256": hashlib.sha256(raw).hexdigest(), "report_schema": report["schema"],
                  "recorded_by": "authorized synthetic governance test", "measurement_scope": "partial test coverage"}
    pointer = tmp_path / "docs/current/AAOS-ACTIVE-EXECUTION.json"
    put(pointer, json.dumps({"execution_control": {"owner_priority_20261030": {
        "operator_storage_checkpoint": descriptor}}}).encode())
    calls = []
    def measure(root):
        calls.append(root)
        return copy.deepcopy(report)
    monkeypatch.setattr(portable.storage_report, "measure", measure)
    context = {"paths": paths, "purpose": "finite synthetic pinned bundle", "sharing": "reuse existing inputs",
               "retention_reason": "boundary regression evidence"}
    return artifacts / "new-run", context, report, calls, pointer, baseline


@pytest.mark.parametrize("path,existed", [
    ("desktop/scripts/verify_nsis_install.ps1", True),
    ("tests/test_release_manifest.py", True),
    ("tests/test_local_pinned_installer_identity.py", False),
    ("tests/fixtures/local_pinned_verifier_functions.ps1", False),
])
def test_explicit_installer_verification_tooling_delta(path, existed):
    before = {"bytes": 1, "sha256": "a" * 64}
    after = {"bytes": 2, "sha256": "b" * 64}
    files = {"frontend/a.ts": before}
    if existed:
        files[path] = before
    snapshot = {"schema": "aaos.per-file-source-snapshot/v1", "files": files}
    delta = {path: {"before": before if existed else None, "after": after}}
    assert local.compare_sources(snapshot, {"frontend/a.ts": before, path: after}, {}, delta) == delta


def test_explicit_document_delta_and_fixed_tool_delta():
    row = {"bytes": 1, "sha256": "a" * 64}
    after = {"bytes": 2, "sha256": "b" * 64}
    snapshot = {"schema": "aaos.per-file-source-snapshot/v1", "files": {
        "docs/current.md": {**row, "class": "documentation"}, "frontend/a.ts": row}}
    current = {"docs/current.md": after, "frontend/a.ts": row,
               "scripts/release/local_pinned_packaging.py": after}
    docs = {"docs/current.md": {"before": row, "after": after}}
    tools = {"scripts/release/local_pinned_packaging.py": {"before": None, "after": after}}
    assert set(local.compare_sources(snapshot, current, docs, tools)) == set(docs) | set(tools)
    current["frontend/new.svg"] = row
    with pytest.raises(ValueError, match="undeclared"):
        local.compare_sources(snapshot, current, docs, tools)
    with pytest.raises(ValueError, match="tool delta"):
        local.compare_sources(snapshot, current, docs, {"frontend/new.svg": {"before": None, "after": row}})


@pytest.mark.parametrize("mutation", ["changed", "deleted", "new", "stale"])
def test_product_changes_fail_closed(mutation):
    row = {"bytes": 1, "sha256": "a" * 64}
    snapshot = {"schema": "aaos.per-file-source-snapshot/v1", "files": {"src-tauri/main.rs": row}}
    current = {"src-tauri/main.rs": row}
    docs = {}
    if mutation == "changed":
        current["src-tauri/main.rs"] = {**row, "bytes": 2}
    elif mutation == "deleted":
        current.clear()
    elif mutation == "new":
        current["frontend/untracked.ts"] = row
    else:
        docs["docs/stale.md"] = {"before": row, "after": row}
    with pytest.raises(ValueError):
        local.compare_sources(snapshot, current, docs, {})


def test_only_named_packaging_contract_is_an_allowed_tool_delta():
    row = {"bytes": 1, "sha256": "a" * 64}
    snapshot = {"schema": "aaos.per-file-source-snapshot/v1", "files": {"frontend/a.ts": row}}
    contract = "workspace/intake/20261029-local-pinned-packaging-contract.md"
    current = {"frontend/a.ts": row, contract: row}
    delta = {contract: {"before": None, "after": row}}
    assert local.compare_sources(snapshot, current, {}, delta) == delta
    with pytest.raises(ValueError, match="tool delta"):
        local.compare_sources(snapshot, current, {}, {"workspace/intake/arbitrary.md": {"before": None, "after": row}})


@pytest.mark.parametrize("failure", [None, "digest", "patch", "snapshot", "commit", "index", "changed", "new_input", "extra_coverage"])
def test_reconstruction_only_supplements_exact_historical_bytes(tmp_path, monkeypatch, failure):
    monkeypatch.setattr(local, "owned_path", lambda root, path, **kwargs: path)
    row = {"bytes": 1, "sha256": "a" * 64}
    snapshot = {"schema": "aaos.per-file-source-snapshot/v1", "source_commit": "b" * 40,
                "source_patch_sha256": "c" * 64, "files": {"frontend/old.ts": row}}
    original = copy.deepcopy(snapshot)
    snapshot_pin = {"path": str(tmp_path / "source-files-after.json"), "sha256": "d" * 64}
    historical = [{"path": name, **row, "historical_individual_snapshot": False}
                  for name in sorted(local.RECONSTRUCTED_INPUTS)]
    evidence = {"schema": "aaos.frozen-worktree-reconstruction/v1",
                "status": "PASS_EXACT_ORIGINAL_FULL_WORKTREE_IDENTITY",
                "source_commit": snapshot["source_commit"], "expected_patch": "c" * 64,
                "reconstructed_patch": "c" * 64, "snapshot": snapshot_pin,
                "historical_untracked_inputs": historical, "reconstructed_tracked": [],
                "current_tool_delta": ["scripts/release/local_pinned_packaging.py"],
                "real_index_unchanged": True, "source_consistent": True,
                "candidate_built_again": False, "install_qualification": "NOT_GRANTED_BY_THIS_RECEIPT"}
    current = {"frontend/old.ts": row, **{name: row for name in local.RECONSTRUCTED_INPUTS}}
    if failure == "patch":
        evidence["reconstructed_patch"] = "0" * 64
    elif failure == "snapshot":
        evidence["snapshot"] = {**snapshot_pin, "sha256": "0" * 64}
    elif failure == "commit":
        evidence["source_commit"] = "0" * 40
    elif failure == "index":
        evidence["real_index_unchanged"] = False
    elif failure == "changed":
        current[historical[0]["path"]] = {**row, "bytes": 2}
    elif failure == "new_input":
        current["frontend/unrelated-new.ts"] = row
    elif failure == "extra_coverage":
        historical.append({"path": "frontend/unrelated-new.ts", **row, "historical_individual_snapshot": False})
    path = tmp_path / "reconstruction.json"
    pin = {"path": str(path), "sha256": put(path, json.dumps(evidence).encode())["sha256"]}
    if failure == "digest":
        pin["sha256"] = "0" * 64
    def verify():
        coverage = local.reconstructed_coverage(tmp_path, pin, snapshot_pin, snapshot, current)
        augmented = {**snapshot, "files": {**snapshot["files"], **coverage["supplemental_inputs"]}}
        assert local.compare_sources(augmented, current, {}, {}) == {}
        return coverage
    if failure:
        with pytest.raises(ValueError):
            verify()
    else:
        assert verify()["historical_individual_snapshot"] is False
    assert snapshot == original


def test_inventory_includes_untracked_frontend_and_tauri(tmp_path, monkeypatch):
    for name in ("tracked.txt", "frontend/new.svg", "src-tauri/new.rs"):
        put(tmp_path / name)
    def fake_git(root, *args):
        if args[0] == "rev-parse":
            return str(tmp_path).encode()
        return b"tracked.txt\0" if "--cached" in args else b"frontend/new.svg\0src-tauri/new.rs\0"
    monkeypatch.setattr(local, "git", fake_git)
    assert set(local.source_inventory(tmp_path, [])) == {"tracked.txt", "frontend/new.svg", "src-tauri/new.rs"}
    with pytest.raises(ValueError, match="exclusion"):
        local.source_inventory(tmp_path, ["missing-private"])


def test_source_inventory_accepts_real_dotfiles_and_unicode(tmp_path, monkeypatch):
    names = [".gitattributes", ".github/workflows/检查.yml", "frontend/素材/星环.svg", ".cargo/config.toml"]
    expected = {name: put(tmp_path / name, name.encode("utf-8")) for name in names}
    def fake_git(root, *args):
        if args[0] == "rev-parse":
            return os.fsencode(tmp_path)
        return b"\0".join(os.fsencode(name) for name in names) + b"\0" if "--cached" in args else b""
    monkeypatch.setattr(local, "git", fake_git)
    assert local.source_inventory(tmp_path, []) == expected


@pytest.mark.parametrize("name", ["", "/absolute", "../escape", "a/../escape", "./file", "a/./file",
                                  "a//file", "a/", "C:/absolute", "a\\file", "a\x00file", "a\nfile", "a\x7ffile", "a\x85file"])
def test_source_paths_reject_traversal_absolute_and_controls(tmp_path, name):
    with pytest.raises(ValueError, match="unsafe source"):
        local.source_path(tmp_path, name)


def test_source_path_rejects_real_symlink(tmp_path):
    target = tmp_path / "real.txt"
    put(target)
    link = tmp_path / ".linked"
    try:
        link.symlink_to(target)
    except OSError as error:
        pytest.skip("symlink creation unavailable: " + type(error).__name__)
    with pytest.raises(ValueError, match="linked"):
        local.source_path(tmp_path, ".linked")


def test_source_path_rejects_reparse_point(tmp_path, monkeypatch):
    original = Path.lstat
    def lstat(path, *args, **kwargs):
        if local.candidate._plain_path(str(path)) == tmp_path / ".reparse":
            return SimpleNamespace(st_mode=0, st_file_attributes=0x400)
        return original(path, *args, **kwargs)
    monkeypatch.setattr(Path, "lstat", lstat)
    with pytest.raises(ValueError, match="linked"):
        local.source_path(tmp_path, ".reparse")


def test_bundle_requires_exact_reviewed_consumers(tmp_path, monkeypatch):
    monkeypatch.setattr(local, "qualify", lambda *args: {})
    monkeypatch.setattr(local, "bundle_consumer_inventory", lambda *args: {"actual": True})
    with pytest.raises(ValueError, match="consumer inputs differ"):
        local.bundle(tmp_path, {}, tmp_path / "out", tmp_path / "node.exe", {"reviewed": True},
                     storage_generated_bytes=1)
    assert not (tmp_path / "out").exists()


def test_pinned_evidence_and_links_are_rejected(tmp_path):
    path = tmp_path / "evidence.json"
    row = put(path, b"{}")
    assert local.read_pinned(path, row["sha256"]) == {}
    with pytest.raises(ValueError, match="changed"):
        local.read_pinned(path, "0" * 64)
    link = tmp_path / "hardlink.json"
    os.link(path, link)
    with pytest.raises(ValueError, match="hardlinked"):
        local.file_row(link)


@pytest.mark.parametrize("name", ["runtime/Lib/site-packages/aiohttp/.hash/_cparser.pxd.hash", "runtime/Scripts/.empty"])
def test_formal_payload_dotdirs_are_valid(tmp_path, name):
    row = put(tmp_path / name)
    assert local.payload_path(tmp_path, name) == tmp_path / name
    assert local.file_row(local.payload_path(tmp_path, name)) == row


@pytest.mark.parametrize("name", ["../escape", "/absolute", "C:/absolute", "a\\file", "a//file",
                                  "a/./file", "a/../file", "a./file", "a /file", "a/file.", "a/file ",
                                  "a\x00file", "a\nfile", "runtime/.env/secret"])
def test_formal_payload_unsafe_paths_are_rejected(tmp_path, name):
    with pytest.raises(ValueError):
        local.payload_path(tmp_path, name)


def test_formal_payload_reparse_point_is_rejected(tmp_path, monkeypatch):
    original = os.lstat
    def lstat(path, *args, **kwargs):
        if local.candidate._plain_path(str(path)) == tmp_path / ".linked":
            return SimpleNamespace(st_mode=0, st_file_attributes=0x400)
        return original(path, *args, **kwargs)
    monkeypatch.setattr(os, "lstat", lstat)
    with pytest.raises(ValueError, match="Linked"):
        local.payload_path(tmp_path, ".linked/file")


def test_owned_output_refuses_foreign_existing_and_link(tmp_path, monkeypatch):
    runs = tmp_path / ".project-local/runs"
    runs.mkdir(parents=True)
    monkeypatch.setattr(local.candidate, "project_local_root", lambda root: tmp_path / ".project-local")
    monkeypatch.setattr(local.subprocess, "run", lambda *a, **kw: SimpleNamespace(returncode=0))
    assert local.owned_path(tmp_path, runs / "new", fresh=True) == runs / "new"
    with pytest.raises(ValueError, match="outside"):
        local.owned_path(tmp_path, tmp_path / "foreign", fresh=True)
    with pytest.raises(ValueError, match="exists"):
        local.owned_path(tmp_path, runs, fresh=True)


def test_linked_output_checks_ignored_paths_at_common_storage_owner(tmp_path, monkeypatch):
    root = tmp_path / "linked"
    root.mkdir()
    runs = tmp_path / ".project-local/runs"
    runs.mkdir(parents=True)
    monkeypatch.setattr(local.candidate, "project_local_root", lambda root: runs.parent)
    commands = []
    monkeypatch.setattr(local.subprocess, "run",
                        lambda args, **kw: commands.append(args) or SimpleNamespace(returncode=0))
    assert local.owned_path(root, runs / "new", fresh=True) == runs / "new"
    assert commands == [["git", "-C", str(tmp_path), "check-ignore", "-q", str(runs / "new")]]
    with pytest.raises(ValueError, match="outside"):
        local.owned_path(root, root / ".project-local/runs/new", fresh=True)


def build_fixture(tmp_path, monkeypatch):
    monkeypatch.setattr(local, "owned_path", lambda root, path, **kw: path)
    source = {"source_commit": "a" * 40, "source_tree": "b" * 40, "source_patch_sha256": "c" * 64}
    payload = {"files": {name: {"bytes": 1, "sha256": digest * 64} for name, digest in (
        ("ArcheAxis.exe", "d"), ("core/archeaxis-api.exe", "e"), ("backend-runtime-manifest.json", "f"))}}
    core = {**source, "status": "LOCAL_PASS", "exit_code": 0, "source_consistent": True,
            "source_commit_after": source["source_commit"], "source_patch_sha256_after": source["source_patch_sha256"],
            "core_build": {"schema": "archeaxis.core-build/v1", "artifact": {"sha256": "e" * 64}}}
    timing = {"schema": "archeaxis.build-timings/v1",
              "source": {"ARCHEAXIS_" + k.upper(): v for k, v in source.items()},
              "stages": [{"name": "tauri-with-bundle", "status": "PASS", "exit_code": 0, "ended_at": "then"}]}
    build = {**source, "schema": "archeaxis.frontend-build/v1", "mode": "tauri", "status": "PASS", "exit_code": 0,
             "source_consistent": True, "worktree_root": str(tmp_path),
             "source_patch_sha256_after": source["source_patch_sha256"],
             "portable_build_arguments": ["build", "--no-bundle", "--", "--offline", "--locked"],
             "host_sha256": "d" * 64, "core_sha256": "e" * 64, "backend_manifest_sha256": "f" * 64}
    for key, value in (("core_build_receipt", core), ("build_timings", timing)):
        path = tmp_path / (key + ".json")
        build[key] = {"path": str(path), **put(path, json.dumps(value).encode())}
    return build, source, payload


def test_original_build_receipt_dependencies_are_exact(tmp_path, monkeypatch):
    build, snapshot, payload = build_fixture(tmp_path, monkeypatch)
    assert local.verify_build(tmp_path, build, snapshot, payload) == snapshot
    put(Path(build["core_build_receipt"]["path"]), b"{}")
    with pytest.raises(ValueError, match="dependency changed"):
        local.verify_build(tmp_path, build, snapshot, payload)


@pytest.mark.parametrize("field,value", [("source_patch_sha256_after", "0" * 64), ("status", "FAIL"),
                                        ("source_consistent", False), ("core_sha256", "0" * 64)])
def test_build_failure_and_mismatched_payload_refused(tmp_path, monkeypatch, field, value):
    build, snapshot, payload = build_fixture(tmp_path, monkeypatch)
    build[field] = value
    with pytest.raises(ValueError):
        local.verify_build(tmp_path, build, snapshot, payload)


def test_ci_fields_are_not_local_qualification(tmp_path):
    with pytest.raises(ValueError, match="CI identities forbidden"):
        local.qualify(tmp_path, {"verification_ci_run_id": 123})


@pytest.mark.parametrize("failure", [None, "count", "payload", "new_input"])
def test_full_readonly_qualification_separates_build_and_packaging(tmp_path, monkeypatch, failure):
    build, source, payload = build_fixture(tmp_path, monkeypatch)
    row = {"bytes": 1, "sha256": "1" * 64}
    snapshot = {"schema": "aaos.per-file-source-snapshot/v1", **source,
                "files": {"frontend/a.ts": row}, "excluded_private_paths": []}
    snapshot_path = tmp_path / "source-files-after.json"
    host_path = tmp_path / "frontend-build.json"
    candidate_root = tmp_path / "candidate"
    request = {"snapshot": {"path": str(snapshot_path), **put(snapshot_path, json.dumps(snapshot).encode())},
               "snapshot_count": 2 if failure == "count" else 1,
               "host_receipt": {"path": str(host_path), **put(host_path, json.dumps(build).encode())},
               "candidate": str(candidate_root),
               "candidate_manifest": put(candidate_root / "candidate-manifest.json", json.dumps(payload).encode())["sha256"],
               "docs_delta": {}, "tools_delta": {}}
    current = {"frontend/a.ts": row}
    if failure == "new_input":
        current["frontend/new.svg"] = row
    monkeypatch.setattr(local, "source_inventory", lambda *args: current)
    visited = []
    def verify(path):
        visited.append(path)
        return {} if failure == "payload" else payload
    monkeypatch.setattr(local.portable, "verify", verify)
    monkeypatch.setattr(local, "git", lambda root, *args: b"f" * 40)
    if failure:
        with pytest.raises(ValueError):
            local.qualify(tmp_path, request)
    else:
        identity = local.qualify(tmp_path, request)
        assert identity["build_source"] == source
        assert identity["packaging_source"]["commit"] == "f" * 40
        assert identity["ci_qualification"] == "NOT_CLAIMED"
        assert identity["installed_qualification"] == "NOT_RUN"
        assert visited == [candidate_root]


def test_bundle_command_cannot_compile_or_sign():
    assert local.bundle_command(Path("node.exe"), Path("tauri.js"), Path("config.json")) == [
        "node.exe", "tauri.js", "bundle", "--config", "config.json", "--no-sign",
        "--no-binary-patching", "--bundles", "nsis"]


def test_tool_inventory_enumeration_failure_is_not_silent(tmp_path, monkeypatch):
    def inaccessible_walk(*args, **kwargs):
        kwargs["onerror"](PermissionError("synthetic enumeration denied"))
        return iter(())
    monkeypatch.setattr(local.os, "walk", inaccessible_walk)
    with pytest.raises(PermissionError, match="enumeration denied"):
        local.tree_inventory(tmp_path)


def test_overlay_removes_old_mutable_resource_keys(tmp_path):
    put(tmp_path / "src-tauri/tauri.conf.json", json.dumps({"bundle": {"resources": {
        "../.project-local/rt/runtime": "runtime", "../.project-local/rt/core": "core"}}}).encode())
    copies = {"/owned/new/runtime/python.exe": "runtime/python.exe"}
    overlay = local.bundle_overlay(tmp_path, copies, "/configuration/path/only")
    patch = overlay["bundle"]["resources"]
    assert patch == {"../.project-local/rt/runtime": None, "../.project-local/rt/core": None, **copies}
    assert {name: value for name, value in patch.items() if value is not None} == copies
    assert overlay["bundle"]["useLocalToolsDir"] is True
    assert overlay["build"]["beforeBundleCommand"] == ""


@pytest.mark.parametrize("failure", [None, "exit", "patch", "inputs", "resource", "overlay", "consumer", "precopy"])
def test_bundle_wrapper_only_runs_bundle_and_preserves_failures(tmp_path, monkeypatch, failure, storage_case=None, reuse=False):
    source = tmp_path / "candidate"
    row = put(source / "ArcheAxis.exe")
    put(source / "portable.flag", b"")
    resource = put(source / "workers/worker.py", b"worker")
    identity = {"payload": {"files": {"ArcheAxis.exe": row, "portable.flag": local.file_row(source / "portable.flag"),
                                      "workers/worker.py": resource}}}
    for name in ("runtime/Lib/site-packages/aiohttp/.hash/_cparser.pxd.hash", "runtime/Scripts/.empty"):
        identity["payload"]["files"][name] = put(source / name)
    # Exercise real filesystem creation/copy beyond MAX_PATH, without mocks,
    # junctions, a long-path policy change, or changing any payload content.
    long_member = "runtime/" + "/".join(["long-directory-segment"] * 14) + "/.hash/member.bin"
    assert len(str(source / long_member)) > 260
    long_row = put(source / long_member, b"synthetic-long-path")
    identity["payload"]["files"][long_member] = long_row
    calls = []
    def qualify(root, request):
        return {**identity, "changed": True} if failure == "inputs" and calls else copy.deepcopy(identity)
    monkeypatch.setattr(local, "qualify", qualify)
    monkeypatch.setattr(local, "owned_path", lambda root, path, **kw: path)
    monkeypatch.setattr(local, "build_frontend_dist", lambda *args: str(source))
    node = tmp_path / "node.exe"
    put(node)
    put(tmp_path / "frontend/node_modules/@tauri-apps/cli/tauri.js")
    put(tmp_path / "src-tauri/tauri.conf.json", b'{"bundle":{"resources":{"old-runtime":"runtime"}}}')
    nsis_root = tmp_path / "source-nsis"
    nsis_row = put(nsis_root / "makensis.exe")
    consumers = {"product": {"version": "0.1.0", "channel": "beta"},
                 "tool_trees": {"nsis": {"path": str(nsis_root), "files": {"makensis.exe": nsis_row}}}}
    monkeypatch.setattr(local, "bundle_consumer_inventory", lambda *args:
                        {} if failure == "consumer" and calls else copy.deepcopy(consumers))
    output, context, report, measures, pointer, baseline = pinned_growth_fixture(tmp_path, monkeypatch)
    checkpoint_before = (pointer.read_bytes(), baseline.read_bytes())
    total = sum(row["bytes"] for row in identity["payload"]["files"].values()) + nsis_row["bytes"]
    if reuse:
        total = row["bytes"] + nsis_row["bytes"]
    generated = 127
    projected = total + generated
    if storage_case == "pre":
        report["readable_bytes"] += 2 * 1024 ** 3 + 1
        report["dev_root"][0]["bytes"] += 2 * 1024 ** 3 + 1
    elif storage_case == "projected":
        # The known copies alone remain below the review line; the declared
        # generated estimate is what takes this projection over it.
        report["dev_root"][0]["bytes"] += 2 * 1024 ** 3 - projected + 1
    elif storage_case in {"post", "copy_posterror"}:
        measure = local.portable.storage_report.measure
        def changed_measure(root):
            if measures:
                if storage_case == "copy_posterror":
                    raise OSError("synthetic post measurement refusal")
                report["dev_root"][0]["bytes"] += 2 * 1024 ** 3 + 1
            return measure(root)
        monkeypatch.setattr(local.portable.storage_report, "measure", changed_measure)
    elif storage_case == "checkpoint":
        baseline.write_bytes(b"{}")
    def run(command, **kwargs):
        calls.append(command)
        overlay = json.loads((output / "bundle-config.json").read_text())
        assert overlay["build"]["beforeBundleCommand"] == ""
        assert overlay["build"]["beforeBuildCommand"] == ""
        assert overlay["bundle"]["resources"]["old-runtime"] is None
        assert kwargs["env"]["CARGO_TARGET_DIR"] == str(output / "target")
        assert kwargs["cwd"] == tmp_path / "src-tauri"
        put(output / "target/release/bundle/nsis/ArcheAxis Knowledge_0.1.0_x64-setup.exe")
        if failure == "patch":
            put(output / "target/release/ArcheAxis.exe", b"patched")
        if reuse:
            assert overlay["bundle"]["resources"][str(source / "workers/worker.py")] == "workers/worker.py"
            assert not (output / "target/release/workers").exists()
        if failure == "resource":
            put((source if reuse else output / "target/release") / "workers/worker.py", b"tampered")
        if failure == "overlay":
            put(output / "bundle-config.json", b"{}")
        return SimpleNamespace(returncode=7 if failure == "exit" else 0)
    monkeypatch.setattr(local.subprocess, "run", run)
    if failure in {"growth", "short"}:
        original_open = builtins.open
        changed = False
        def changing_source(path, mode="r", *args, **kwargs):
            nonlocal changed
            if mode == "rb" and local.candidate._plain_path(str(path)) == source / "ArcheAxis.exe" and not changed:
                changed = True
                put(source / "ArcheAxis.exe", b"x" * (row["bytes"] + 64) if failure == "growth" else b"x")
            return original_open(path, mode, *args, **kwargs)
        monkeypatch.setattr(builtins, "open", changing_source)
    if failure == "large_missing":
        # Even tiny copied inputs cannot bypass the required canonical run.
        context = None
    if failure == "precopy":
        real_copy = local.copy_member
        def fail_copy(incoming, outgoing, *args, **kwargs):
            if str(incoming).endswith("worker.py"):
                raise ValueError("synthetic payload copy refusal")
            return real_copy(incoming, outgoing, *args, **kwargs)
        monkeypatch.setattr(local, "copy_member", fail_copy)
    if storage_case == "copy_receipt_error":
        original_open = builtins.open
        def refuse_receipt(path, mode="r", *args, **kwargs):
            if mode == "x" and str(path).endswith("packaging-receipt.json"):
                raise OSError("synthetic packaging receipt refusal")
            return original_open(path, mode, *args, **kwargs)
        monkeypatch.setattr(local, "open", refuse_receipt, raising=False)
    if failure or storage_case in {"pre", "projected", "post", "checkpoint"}:
        with pytest.raises(ValueError) as caught:
            local.bundle(tmp_path, {"candidate": str(source)}, output, node, consumers, storage_context=context,
                         storage_generated_bytes=generated, reuse_candidate_resources=reuse)
    else:
        assert local.bundle(tmp_path, {"candidate": str(source)}, output, node, consumers,
                            storage_context=context, storage_generated_bytes=generated,
                            reuse_candidate_resources=reuse)["status"] == "LOCAL_PACKAGING_PASS"
    if storage_case:
        if storage_case == "checkpoint":
            assert not measures and not output.exists()
            return
        storage = json.loads((output.parent / "portable-storage-receipt.json").read_bytes())
        assert storage["planned_payload_bytes"] == projected
        assert storage["copy_plan"]["total_bytes"] == total
        assert storage["copy_plan"]["generated_bytes_estimate"] == generated
        assert storage["copy_plan"]["projected_bytes"] == projected
        assert "not a hard quota" in storage["projection_scope"]
        assert storage["copy_plan"]["nsis_bytes"] == nsis_row["bytes"]
        assert storage["copy_plan"]["payload_bytes"] == total - nsis_row["bytes"]
        assert storage["measurement_status"] == "PARTIAL"
        assert (pointer.read_bytes(), baseline.read_bytes()) == checkpoint_before
        if storage_case in {"pre", "projected"}:
            assert not output.exists() and not calls and len(measures) == 2
            key = "pre_review" if storage_case == "pre" else "projected_review"
            assert storage[key]["status"] == "REVIEW_REQUIRED"
            assert storage["copy_outcome"] == "NOT_STARTED"
            return
        if storage_case == "copy_receipt_error":
            assert str(caught.value) == "synthetic payload copy refusal"
            assert storage["original_error"]["message"] == str(caught.value)
            assert any("packaging receipt could not be sealed" in note for note in caught.value.__notes__)
            assert not (output / "packaging-receipt.json").exists()
            return
        packaged = json.loads((output / "packaging-receipt.json").read_bytes())
        assert packaged["copy_plan"] == storage["copy_plan"]
        if storage_case == "copy_posterror":
            assert str(caught.value) == "synthetic payload copy refusal"
            assert storage["post_error"]["message"] == "synthetic post measurement refusal"
            assert packaged["status"] == "FAIL" and packaged["stage"] == "PAYLOAD_COPY"
            assert any("post measurement" in note for note in caught.value.__notes__)
        elif storage_case == "post":
            assert packaged["status"] == "FAIL" and packaged["stage"] == "STORAGE_POST"
            assert packaged["exit_code"] == 0 and storage["post_review"]["status"] == "REVIEW_REQUIRED"
        else:
            assert len(measures) == 2 and packaged["status"] == "LOCAL_PACKAGING_PASS"
            assert storage["pre_review"]["status"] == "NO_NEW_GROWTH_TRIGGER"
            assert storage["projected_review"]["status"] == "NO_NEW_GROWTH_TRIGGER"
        return
    if failure == "large_missing":
        assert calls == [] and not output.exists() and not measures
        return
    receipt = json.loads((output / "packaging-receipt.json").read_text())
    assert receipt["installed_qualification"] == "NOT_RUN"
    assert receipt["status"] == ("FAIL" if failure else "LOCAL_PACKAGING_PASS")
    if not failure:
        expected_name = "ArcheAxis Knowledge_V0.1 BETA（内部测试版）_0.1.0_x64-setup.exe"
        labelled = Path(receipt["installer"]["path"])
        assert labelled.name == expected_name and list(labelled.parent.glob("*.exe")) == [labelled]
        assert receipt["product"] == {"version": "0.1.0", "channel": "beta"}
    if failure in {"precopy", "growth", "short"}:
        assert calls == [] and receipt["cli_started"] is False and receipt["exit_code"] is None
        assert receipt["stage"] == "PAYLOAD_COPY" and receipt["error_type"] == "ValueError"
    else:
        assert len(calls) == 1 and calls[0][2] == "bundle"
    if failure == "growth":
        assert (output / "target/release/ArcheAxis.exe").stat().st_size <= row["bytes"]
    if failure not in {"growth", "short"}:
        assert local.file_row(source / "ArcheAxis.exe") == row
    if failure not in {"precopy", "growth", "short"}:
        assert local.file_row((source if reuse else output / "target/release") / long_member) == long_row
        if reuse:
            assert receipt["copy_plan"]["resource_mode"] == "VERIFIED_CANDIDATE_READ_ONLY"
            assert receipt["copy_plan"]["referenced_payload_bytes"] >= resource["bytes"] + long_row["bytes"]


@pytest.mark.parametrize("failure,review", [(None, None), ("resource", None), ("patch", None),
                                             (None, "success"), (None, "projected"), (None, "post")])
def test_read_only_resource_bundle_retains_full_verification(tmp_path, monkeypatch, failure, review):
    test_bundle_wrapper_only_runs_bundle_and_preserves_failures(tmp_path, monkeypatch, failure, review, reuse=True)


@pytest.mark.parametrize("failure", ["growth", "short", "large_missing"])
def test_storage_boundary_regression(tmp_path, monkeypatch, failure):
    test_bundle_wrapper_only_runs_bundle_and_preserves_failures(tmp_path, monkeypatch, failure)


@pytest.mark.parametrize("case", ["success", "pre", "projected", "post", "copy_posterror", "copy_receipt_error", "checkpoint"])
def test_pinned_bundle_shared_storage_contract(tmp_path, monkeypatch, case):
    failure = "precopy" if case in {"copy_posterror", "copy_receipt_error"} else None
    test_bundle_wrapper_only_runs_bundle_and_preserves_failures(tmp_path, monkeypatch, failure, case)


@pytest.mark.parametrize("label,mutation", [("payload", "bytes"), ("nsis", "bytes"), ("payload", "bool")])
def test_copy_plan_rejects_false_threshold_inputs(tmp_path, label, mutation):
    source = tmp_path / "source"
    row = put(source / "member")
    members = {"member": copy.deepcopy(row)}
    nsis = {"path": str(source), "files": {"member": copy.deepcopy(row)}}
    invalid = members["member"] if label == "payload" else nsis["files"]["member"]
    invalid["bytes"] = False if mutation == "bool" else row["bytes"] - 1
    with pytest.raises(ValueError):
        local.copy_plan(source, members, nsis)


@pytest.mark.parametrize("review", [False, True])
def test_cli_routes_existing_storage_declarations_and_review_exit(tmp_path, monkeypatch, review):
    request_path, consumer_path = tmp_path / "request.json", tmp_path / "consumers.json"
    request, consumers = {"candidate": "pinned"}, {"tools": "pinned"}
    paths = {"run": tmp_path / "run"}
    monkeypatch.setattr(local, "owned_path", lambda root, path, **kwargs: path)
    monkeypatch.setattr(local, "read_pinned", lambda path, digest: request if path == request_path else consumers)
    monkeypatch.setattr(local.portable.dev, "layout", lambda root, run_id: paths if run_id == "finite" else None)
    called = []
    def bundle(root, requested, output, node, consumed, *, storage_context, storage_generated_bytes):
        called.append(True)
        assert requested is request and consumed is consumers
        assert storage_context == {"paths": paths, "purpose": "qualification", "sharing": "reuse", "retention_reason": "evidence"}
        assert storage_generated_bytes == 123
        if review:
            raise local.portable.GrowthReviewRequiredError("review required")
    monkeypatch.setattr(local, "bundle", bundle)
    monkeypatch.setattr(local.sys, "argv", ["local_pinned_packaging", "--request", str(request_path),
        "--request-sha256", "a" * 64, "--output", str(tmp_path / "output"), "--execute-bundle",
        "--node", str(tmp_path / "node.exe"), "--consumers", str(consumer_path), "--consumers-sha256", "b" * 64,
        "--run-id", "finite", "--storage-purpose", "qualification", "--storage-sharing", "reuse",
        "--storage-retention-reason", "evidence", "--storage-generated-bytes", "123"])
    assert local.main() == (2 if review else 0)
    assert called == [True]


@pytest.mark.skipif(os.name != "nt", reason="actual Windows long-path filesystem regression")
def test_windows_real_long_directory_payload_copy(tmp_path, monkeypatch):
    # The common synthetic wrapper executes real mkdir/open/stat operations;
    # only the external CLI is mocked. This verifies the production copy path.
    test_bundle_wrapper_only_runs_bundle_and_preserves_failures(tmp_path, monkeypatch, None)


@pytest.mark.parametrize("mutation", [None, "icon", "tool", "hook", "external", "implicit", "downgrade", "version",
                                     "missing_guard", "foreign_hook", "guard_byte", "template",
                                     "old_bom", "crlf", "disabled_abort"])
def test_real_bundle_consumer_inventory_binds_icons_tools_and_hooks(tmp_path, monkeypatch, mutation):
    # dev.py places tmp_path inside a checkout. Keep this fixture's NSIS tree independent.
    monkeypatch.setenv("GIT_CEILING_DIRECTORIES", str(tmp_path.parent))
    assert local.candidate.project_local_root(tmp_path) == tmp_path / ".project-local"
    config = {"version": "0.1.0", "build": {"frontendDist": "not-present"}, "bundle": {"icon": ["icons/icon.ico"],
              "useLocalToolsDir": True, "windows": {"allowDowngrades": False, "webviewInstallMode": {"type": "skip"}}}}
    put(tmp_path / "app/release-manifest.json", json.dumps({
        "product": {"version": "0.1.0"},
        "release": {"channel": "beta", "public": False, "status": "unreleased"},
    }).encode())
    config_path = tmp_path / "src-tauri/tauri.conf.json"
    icon = tmp_path / "src-tauri/icons/icon.ico"
    put(icon)
    node = tmp_path / "node.exe"
    put(node)
    for directory in ("frontend/node_modules/@tauri-apps/cli", "frontend/node_modules/@tauri-apps/cli-win32-x64-msvc",
                      ".project-local/build/tauri/.tauri/NSIS"):
        put(tmp_path / directory / "tool.bin")
    put(config_path, json.dumps(config).encode())
    config["bundle"]["windows"]["nsis"] = {"installerHooks": local.NSIS_GUARD}
    guard = tmp_path / "src-tauri" / local.NSIS_GUARD
    original = (Path(__file__).resolve().parents[1] / "src-tauri" / local.NSIS_GUARD).read_bytes()
    put(guard, original)
    put(config_path, json.dumps(config).encode())
    expected = local.bundle_consumer_inventory(tmp_path, node)
    assert expected["nsis_guard"] == {"path": local.NSIS_GUARD, "bytes": len(original),
                                      "sha256": hashlib.sha256(original).hexdigest()}
    assert expected["frontendDist"] == "CONFIG_PATH_ONLY_NOT_REBUILT"
    if mutation == "icon":
        put(icon, b"changed")
    elif mutation == "tool":
        put(tmp_path / "frontend/node_modules/@tauri-apps/cli/tool.bin", b"changed")
    elif mutation == "hook":
        config["build"]["beforeBundleCommand"] = "forbidden"
    elif mutation == "external":
        config["bundle"]["externalBin"] = ["unbound"]
    elif mutation == "implicit":
        del config["bundle"]["windows"]["allowDowngrades"]
    elif mutation == "downgrade":
        config["bundle"]["windows"]["allowDowngrades"] = True
    elif mutation == "version":
        config["version"] = "0.1.1"
    elif mutation == "missing_guard":
        del config["bundle"]["windows"]["nsis"]["installerHooks"]
    elif mutation == "foreign_hook":
        put(tmp_path / "src-tauri/other.nsh", original)
        config["bundle"]["windows"]["nsis"]["installerHooks"] = "other.nsh"
    elif mutation == "guard_byte":
        put(guard, original + b" ")
    elif mutation == "old_bom":
        # Reconstruct e2985de9^ exactly, including the reviewed conflict checks and message.
        header = b"# -*- coding: utf-8 -*-\n"
        assert original.startswith(header)
        previous = b"\xef\xbb\xbf" + original[len(header):]
        old_sha = "40df222fcaa0ddf3fa2bef90af447c61362e0c58da4e9456398eefb20334031d"
        assert hashlib.sha256(previous).hexdigest() == old_sha
        put(guard, previous)
    elif mutation == "crlf":
        put(guard, original.replace(b"\n", b"\r\n"))
    elif mutation == "disabled_abort":
        put(guard, original.replace(b"    Abort\n", b"    Nop\n"))
    elif mutation == "template":
        config["bundle"]["windows"]["nsis"]["template"] = "other.nsi"
    if mutation in {"guard_byte", "old_bom", "crlf", "disabled_abort"}:
        with pytest.raises(ValueError, match="unrecognized NSIS guard bytes"):
            local.bundle_consumer_inventory(tmp_path, node)
    elif mutation in {"hook", "external", "implicit", "downgrade", "version",
                      "missing_guard", "foreign_hook", "template"}:
        put(config_path, json.dumps(config).encode())
        with pytest.raises(ValueError):
            local.bundle_consumer_inventory(tmp_path, node)
    elif mutation:
        assert local.bundle_consumer_inventory(tmp_path, node) != expected
    else:
        assert local.bundle_consumer_inventory(tmp_path, node) == expected

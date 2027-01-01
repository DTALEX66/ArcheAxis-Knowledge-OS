"""New probe guard regressions; simulated receipts, no Host/Core or real model.

The loopback test uses only the probe's synthetic server. These tests do not
qualify the five native UI consumers; that requires the explicit native run.
"""
from __future__ import annotations

import base64
import copy
import importlib.util
import json
import os
from pathlib import Path
import sys
from types import SimpleNamespace
from urllib.request import ProxyHandler, Request, build_opener

import pytest

ROOT = Path(__file__).resolve().parents[2]


def module(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts/probes" / (name + ".py"))
    loaded = importlib.util.module_from_spec(spec)
    assert spec.loader
    spec.loader.exec_module(loaded)
    return loaded


@pytest.fixture
def probe():
    return module("aaos_v3_consumer_native")


@pytest.mark.parametrize("pane", ["courses", "imports"])
def test_installed_classroom_uses_current_tools_and_preserves_stored_title(probe, pane):
    actions = []
    j = SimpleNamespace(
        ui=SimpleNamespace(page=lambda page, **kwargs: actions.append(page)),
        js=lambda script: pane, wait=lambda script: None, scope=lambda label: "/" + label,
        summary=lambda text: actions.append(text), click=lambda text, scope: actions.append(text),
        list_button=lambda text, more, scope, by_aria_label: actions.append((text, by_aria_label)),
        text=lambda label, text: actions.append((label, text)),
    )
    title = "OpenMAIC candidate · Synthetic lesson"
    doc = {"title": title, "editor_json": {"attrs": {"archeaxis_openmaic_scene_candidate": {
        "worker_document": {"scene": {"title": "Lesson one"}}}}}}
    scope = probe.scene_panel(j, doc)
    assert "课程与视觉教学内容" in scope and "已生成课件" in scope
    tools = ["课程工具", "浏览已存课件"] if pane == "courses" else []
    assert actions == ["07", *tools, "浏览课件", ("打开场景 Synthetic lesson", True), ("固定版本课件", "Lesson one")]
    assert doc["title"] == title
    assert probe.scene_button({"title": "Notes " + title}) == "打开场景 Notes " + title


@pytest.mark.parametrize("fault", [None, "different_preview", "reader_did_not_read", "different_reader"])
def test_installed_srt_requires_import_preview_and_independent_reader_bytes(tmp_path, fault):
    srt = module("aaos_installed_srt")
    rows = []
    name = "test.srt"
    pin = dict(source_id="s", name=name, sha256=srt.REVISION, media_type="application/x-subrip",
               content_base64=base64.b64encode(srt.RAW).decode())

    def append(operation, body):
        rows.append(dict(operation=operation, state="returned", payload={"source_id": "s"},
                         response=dict(status=200, body=body)))

    def click(label, scope):
        if label == "查看文件与解析结果":
            append("source_original", {**pin, "sha256": "wrong"} if fault == "different_preview" else pin)
        if label == "阅读此原件与整理知识候选" and fault != "reader_did_not_read":
            append("source_original", {**pin, "content_base64": "YQ=="} if fault == "different_reader" else pin)

    ui = SimpleNamespace(page=lambda *a, **k: None, find=str, reveal_selector=str,
                         command=lambda *a: append("source_import", {**pin, "duplicate": False}))
    j = SimpleNamespace(work=tmp_path, ui=ui, report={}, scope=str, enabled=str, text=lambda *a: None,
                        click=click, observations=lambda: rows, screenshot=str, wait=str)
    if fault:
        with pytest.raises(AssertionError):
            srt._open(j, True, name, 0)
    else:
        assert srt._open(j, True, name, 0) == "s"


@pytest.mark.parametrize("count", [0, 1])
def test_installed_ods_opens_the_exact_evidence_branch(count):
    ods = module("aaos_installed_ods")
    actions = []
    j = SimpleNamespace(scope=lambda label: "/" + label, click=lambda text, scope: actions.append((text, scope)),
                        wait=actions.append)
    ods._evidence(j, count)
    assert actions[0] == ("文献与证据", "/研究内容导航")
    assert actions[1][0] == f"文献与批注 · 证据对比 ({count})" and "@role='group'" in actions[1][1]
    assert 'data-active-pane="evidence"' in actions[2]


def test_installed_ods_requires_one_exact_visible_cell_in_the_right_sheet_row_and_column():
    from tests.dom_harness import evaluate

    ods = module("aaos_installed_ods")
    mark = '<mark aria-label="西区 · A1 · 石英🌎">石英🌎</mark>'
    sheet = ('<article aria-label="原件单元格"><table aria-label="西区 工作表局部">'
             '<thead><tr><th>行号</th><th scope="col">A</th></tr></thead>'
             '<tbody><tr><th scope="row">1</th><td>' + mark + '</td></tr></tbody></table></article>')
    paths = []
    j = SimpleNamespace(report={}, scope=str, ui=SimpleNamespace(reveal_selector=paths.append),
                        js=lambda script: evaluate(script, markup))
    markup = sheet
    ods._reveal_cell(j)
    assert paths == ["原件单元格/table[@aria-label='西区 工作表局部']/tbody/tr/td/mark[@aria-label='西区 · A1 · 石英🌎']"]
    assert j.report["sheet_marks"] == [["西区 工作表局部", "1", "A", "西区 · A1 · 石英🌎", "石英🌎"]]
    for markup in (sheet + sheet, sheet.replace(mark, mark + mark), sheet.replace("<mark ", "<mark hidden "),
                   sheet.replace("西区 工作表", "东区 工作表"), sheet.replace(">1<", ">2<"),
                   sheet.replace(">A<", ">B<"), sheet.replace("A1", "B1"), sheet.replace(">石英🌎<", ">其他<")):
        with pytest.raises(AssertionError):
            ods._reveal_cell(j)


@pytest.mark.parametrize("fault", [None, "identity", "tree", "patch", "host", "core", "manifest", "dirty"])
def test_local_installed_binding_requires_each_live_file_and_exact_source(probe, tmp_path, fault):
    source = dict(source_commit="a" * 40, source_tree="b" * 40, source_patch_sha256="c" * 64)
    env = {"ARCHEAXIS_" + k.upper(): v for k, v in source.items()}
    env["ARCHEAXIS_SOURCE_DIRTY"] = "1"
    files = {}
    paths = {"host": "ArcheAxis.exe", "core": "core/archeaxis-api.exe", "manifest": "backend-runtime-manifest.json"}
    for name in paths.values():
        path = tmp_path / name
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(name.encode())
        files[name] = {"sha256": probe.digest(path.read_bytes()), "bytes": path.stat().st_size}
    local = tmp_path / "local-pinned-identity.json"
    local.write_bytes(probe.canonical(dict(schema="local-pinned-packaging/v1", status="PINNED_INPUTS_VERIFIED",
        public=False, release_status="unreleased", build_source=source,
        payload=dict(files=files, source_patch_sha256=source["source_patch_sha256"]))))
    pin = probe.digest(local.read_bytes())
    if fault in paths:
        (tmp_path / paths[fault]).write_bytes(b"unrelated file")
    elif fault == "identity":
        local.write_bytes(local.read_bytes() + b"\n")
    elif fault == "tree":
        env["ARCHEAXIS_SOURCE_TREE"] = "d" * 40
    elif fault == "patch":
        env["ARCHEAXIS_SOURCE_PATCH_SHA256"] = "d" * 64
    elif fault == "dirty":
        env["ARCHEAXIS_SOURCE_DIRTY"] = "0"
    args = (tmp_path / paths["host"], env, local, pin)
    if fault:
        with pytest.raises(AssertionError):
            probe.installed_source_binding(*args)
        return
    assert probe.installed_source_binding(*args) == {
        **source, "dirty": True, "installed_files": files, "identity_sha256": pin}


@pytest.mark.parametrize("dirty,wrong_caption", [(False, False), (True, False), (False, True), (True, True)])
def test_installed_identity_distinguishes_modified_tree_from_clean_commit(probe, dirty, wrong_caption):
    commit = "a" * 40
    source = {"source_commit": commit, "dirty": True} if dirty else None
    version = json.loads((ROOT / "src-tauri/tauri.conf.json").read_bytes())["version"]
    revision = "未记录可核对的提交" if dirty else "源码提交 " + commit
    observed = f"桌面版 {version} · {revision}" + (" stray" if wrong_caption else "")
    selectors = []
    journey = SimpleNamespace(js=lambda s: False if "?.open" in s else observed,
        ui=SimpleNamespace(click_revealed_selector=selectors.append), report={},
        click=lambda *a: None, enabled=lambda *a: None, text=lambda *a: None,
        wait=lambda *a: None, screenshot=lambda *a: None)
    if wrong_caption:
        with pytest.raises(AssertionError):
            probe.installed_build_identity(journey, commit, source=source)
        assert not journey.report
        return
    probe.installed_build_identity(journey, commit, source=source)
    assert journey.report["displayed_host_commit"] == (None if dirty else commit)
    assert journey.report["displayed_host_identity"] == observed
    assert all(key in selector for key, selector in zip(("Control+Alt+J", "系统与诊断", "关闭系统与诊断"),
                                                       selectors, strict=True))


def test_canvas_export_uses_host_receipt_relative_to_the_selected_workspace(probe, tmp_path):
    saved = {"document_id": "doc_demo", "version": 2}
    directory = "exports/doc_demo/canvas/v2-0123456789abcdef"
    receipt = {**saved, "format": "canvas", "directory": directory}
    target = tmp_path / directory / "document.canvas"
    target.parent.mkdir(parents=True)
    target.write_text("{}", encoding="utf-8")
    assert probe.canvas_export_file(receipt, saved, tmp_path) == target
    for mismatch in ({"document_id": "doc_other"}, {"version": 1}, {"format": "markdown"},
                     {"directory": str(target.parent)}, {"directory": "../" + directory},
                     {"directory": directory.replace("v2-", "v1-")},
                     {"directory": directory.replace("doc_demo", "doc_other")}):
        with pytest.raises(ValueError, match="selected saved version"):
            probe.canvas_export_file({**receipt, **mismatch}, saved, tmp_path)
    target.unlink()
    with pytest.raises(FileNotFoundError):
        probe.canvas_export_file(receipt, saved, tmp_path)


class EnvironmentReached(Exception):
    pass


def cli(monkeypatch, flags):
    # Load only the actual two sibling imports, without changing sys.path.
    for name in ("aaos01_office_runtime_loop", "native_tcp_listeners"):
        monkeypatch.setitem(sys.modules, name, module(name))
    native = module("aaos01_tauri_webdriver_loop")
    monkeypatch.setattr(sys, "argv", ["probe", "--host", "never-launched.exe", *flags])
    monkeypatch.setattr(native, "probe_environment", lambda: (_ for _ in ()).throw(EnvironmentReached()))
    native.main()


def test_v3_mode_reaches_environment_without_inherited_modes(monkeypatch):
    for key in ("AAOS01_TEACHING_DRAFT_ONLY", "AAOS01_LEARNING_DRAFT_ONLY"):
        monkeypatch.delenv(key, raising=False)
    with pytest.raises(EnvironmentReached):
        cli(monkeypatch, ["--v3-consumer-loop", "--build-receipt", "candidate.json"])


@pytest.mark.parametrize("flags", [
    ["--v3-consumer-loop"],
    ["--v3-consumer-loop", "--build-receipt", "candidate.json", "--grouped-common-owner-loop"],
    ["--v3-consumer-loop", "--build-receipt", "candidate.json", "--ui-format-conversion"],
    ["--v3-consumer-loop", "--build-receipt", "candidate.json", "--material-companion-cancel-loop"],
    ["--v3-consumer-loop", "--build-receipt", "candidate.json", "--v3-seed-receipt", "seed.json"],
    ["--v3-seed-receipt", "seed.json", "--v3-seed-receipt-sha256", "a" * 64],
])
def test_cli_refuses_ambiguous_authority_before_process_or_workspace(monkeypatch, flags):
    with pytest.raises(SystemExit) as error:
        cli(monkeypatch, flags)
    assert error.value.code == 2


def seed_fixture(tmp_path, probe):
    repo = tmp_path / "repo"
    output = repo / ".project-local/runs/w/s/artifacts/n"
    output.mkdir(parents=True)
    runtime = repo / ".project-local/runs/w/c/artifacts/r"
    core = runtime / "core/archeaxis-api.exe"
    core.parent.mkdir(parents=True)
    core.write_bytes(b"not executable: simulated identity")
    files = {"runtime/python.exe": b"synthetic Python identity", "workers/machine/worker_machine_answer.py": b"synthetic worker identity",
             "start-backend.py": b"synthetic launcher identity", "worker-profile.json": json.dumps({
                 "python": "runtime/python.exe", "routes": [{"capability": "machine.answer", "script": "workers/machine/worker_machine_answer.py"}]}).encode()}
    members = {}
    for name, content in files.items():
        member = runtime / name
        member.parent.mkdir(parents=True, exist_ok=True)
        member.write_bytes(content)
        members[name] = {"bytes": len(content), "sha256": probe.digest(content)}
    manifest = runtime / "backend-runtime-manifest.json"
    manifest.write_text(json.dumps({"files": members}), encoding="utf-8")
    binding = {"schema": "archeaxis.probe-runtime-binding/v1", "mode": "FORMAL_STAGED_RUNTIME",
               "manifest": {"sha256": probe.digest(manifest.read_bytes())},
               **{key: members[name] for key, name in {"python": "runtime/python.exe", "profile": "worker-profile.json",
                  "worker": "workers/machine/worker_machine_answer.py", "launcher": "start-backend.py"}.items()}}
    backup = output / "backups" / ("a" * 32 + ".sqlite")
    backup.parent.mkdir(); backup.write_bytes(b"simulated backup, no sqlite access")
    ref = {"document_id": "doc_seed", "version": 1, "content_sha256": "b" * 64}
    source = {"commit": "c" * 40, "patch_sha256": "d" * 64}
    seed = {"schema": "archeaxis.v3-native-seed/v1", "synthetic": True, "owner_acceptance": False,
        "source_worktree": str(repo), "source_commit": source["commit"], "source_patch_sha256": source["patch_sha256"],
        "core_sha256": probe.digest(core.read_bytes()), "workspace_id": "e" * 32, "restore_epoch": "initial",
        "runtime_manifest_sha256": probe.digest(manifest.read_bytes()), "runtime_binding": binding,
        "backup": {"path": str(backup), "sha256": probe.digest(backup.read_bytes()), "receipt": {
            "filename": backup.name, "verified": True, "schema": "archeaxis-core-backup-1", "sha256": probe.digest(backup.read_bytes())}},
        "snapshots": {name: copy.deepcopy(ref) for name in ("material_v1", "material_v2", "asset_candidate_v1", "asset_adopted_v1", "asset_candidate_v2", "asset_adopted_v2")}}
    path = output / "native-seed.json"
    def publish():
        path.write_text(json.dumps(seed), encoding="utf-8")
        return probe.digest(path.read_bytes())
    return SimpleNamespace(repo=repo, path=path, core=core, source=source, seed=seed, backup=backup, publish=publish)


def test_exact_project_owned_seed_is_accepted(probe, tmp_path_factory):
    f = seed_fixture(tmp_path_factory.mktemp("n"), probe)
    assert probe.load_seed(f.path, f.publish(), f.repo, f.core, f.source) == f.seed


@pytest.mark.parametrize("fault", ["missing_pin", "changed_manifest", "changed_python"])
def test_seed_rejects_different_runtime_even_with_the_same_core(probe, tmp_path_factory, fault):
    f = seed_fixture(tmp_path_factory.mktemp("n"), probe)
    if fault == "missing_pin":
        del f.seed["runtime_manifest_sha256"]
    elif fault == "changed_manifest":
        (f.core.parent.parent / "backend-runtime-manifest.json").write_bytes(b"{}")
    else:
        (f.core.parent.parent / "runtime/python.exe").write_bytes(b"other Python with unchanged Core")
    with pytest.raises(ValueError, match="runtime"):
        probe.load_seed(f.path, f.publish(), f.repo, f.core, f.source)


@pytest.mark.parametrize("fault", ["receipt_hash", "backup_hash", "candidate_core", "source_patch", "unverified_backup", "foreign_backup", "owner_claim"])
def test_seed_rejects_mismatched_or_foreign_handoff(probe, tmp_path, fault):
    f = seed_fixture(tmp_path, probe)
    expected = f.publish()
    if fault == "receipt_hash":
        f.path.write_bytes(f.path.read_bytes() + b" ")
    elif fault == "backup_hash":
        f.backup.write_bytes(b"changed")
    elif fault == "candidate_core":
        f.core.write_bytes(b"different executable")
    elif fault == "source_patch":
        f.source["patch_sha256"] = "f" * 64
    elif fault == "foreign_backup":
        foreign = tmp_path / "foreign.sqlite"; foreign.write_bytes(f.backup.read_bytes())
        f.seed["backup"]["path"] = str(foreign); expected = f.publish()
    elif fault == "owner_claim":
        f.seed["owner_acceptance"] = True; expected = f.publish()
    else:
        f.seed["backup"]["receipt"]["verified"] = False; expected = f.publish()
    with pytest.raises(ValueError):
        probe.load_seed(f.path, expected, f.repo, f.core, f.source)


def test_readonly_bridge_and_seed_allowlists_refuse_undeclared_writes(probe, tmp_path):
    calls = []
    j = probe.Journey(ui=None, bridge=lambda *args: calls.append(args), js=None, wait=None,
        restart=None, screenshot=None, work=tmp_path, report={}, model=None)
    for operation in ("document_create", "machine_answer", "learning_deeptutor_question_turn"):
        with pytest.raises(ValueError):
            j.read(operation, {"body": {}})
    with pytest.raises(ValueError):
        j.seed("machine_answer", {"body": {}})
    assert calls == []


def test_restore_uses_observed_target_and_normal_close_before_maintenance(probe, tmp_path, monkeypatch):
    f = seed_fixture(tmp_path, probe)
    work = f.repo / ".project-local/runs/worktree/native/tmp/journey"
    data = work / "data"; data.mkdir(parents=True)
    database = data / "archeaxis.sqlite"; database.write_bytes(b"empty simulated target")
    verbatim = "\\\\?\\" + str(database)
    events = []
    def run(command, **kwargs):
        events.append("maintenance")
        assert command == [str(f.core), "--maintenance-restore", str(database), str(f.backup)]
        assert kwargs["cwd"] == work and kwargs["env"] == {"OWNED": "child-only"}
        return SimpleNamespace(returncode=0, stdout=json.dumps({"ok": True, "verified": True,
            "authorization_requires_new_grants": True, "database": verbatim}))
    monkeypatch.setattr(probe.subprocess, "run", run)
    def read(operation):
        if operation == "system_version":
            return {"workspace_db": verbatim}
        return {"workspace_id": f.seed["workspace_id"], "restore_epoch": "f" * 32, "recovery_requires_confirmation": True}
    report = {}
    probe.restore_seed(f.seed, read=read, close=lambda: events.append("close"), launch=lambda: events.append("launch"),
        core=f.core, work=work, env={"OWNED": "child-only"}, report=report)
    assert events == ["close", "maintenance", "launch"]
    assert report["restore"]["receipt"]["authorization_requires_new_grants"] is True
    assert database.read_bytes() == b"empty simulated target", "Helper must never copy/patch SQLite"


@pytest.mark.parametrize("fault", ["unc_version", "other_filename", "foreign_maintenance"])
def test_restore_refuses_inexact_workspace_reports_before_consumer_actions(probe, tmp_path, monkeypatch, fault):
    f = seed_fixture(tmp_path, probe)
    work = f.repo / ".project-local/runs/worktree/native/tmp/journey"
    data = work / "data"; data.mkdir(parents=True)
    database = data / "archeaxis.sqlite"; database.write_bytes(b"empty simulated target")
    verbatim = "\\\\?\\" + str(database)
    reported = {"unc_version": "\\\\server\\share\\data\\archeaxis.sqlite",
                "other_filename": "\\\\?\\" + str(data / "other.sqlite"),
                "foreign_maintenance": verbatim}[fault]
    events = []
    def run(command, **kwargs):
        events.append("maintenance")
        assert command == [str(f.core), "--maintenance-restore", str(database), str(f.backup)]
        return SimpleNamespace(returncode=0, stdout=json.dumps({"ok": True, "verified": True,
            "authorization_requires_new_grants": True,
            "database": str(data / "other.sqlite") if fault == "foreign_maintenance" else verbatim}))
    monkeypatch.setattr(probe.subprocess, "run", run)
    def read(operation):
        if operation == "system_version":
            return {"workspace_db": reported}
        return {"workspace_id": f.seed["workspace_id"], "restore_epoch": "f" * 32, "recovery_requires_confirmation": True}
    with pytest.raises(ValueError):
        probe.restore_seed(f.seed, read=read, close=lambda: events.append("close"), launch=lambda: events.append("launch"),
            core=f.core, work=work, env={}, report={})
    assert "launch" not in events
    assert events == (["close", "maintenance"] if fault == "foreign_maintenance" else [])


@pytest.mark.parametrize("field", ["exit_code", "verified", "authorization_requires_new_grants"])
def test_unverified_restore_never_relaunches_consumers(probe, tmp_path, monkeypatch, field):
    f = seed_fixture(tmp_path, probe)
    work = f.repo / ".project-local/runs/worktree/native/tmp/journey"
    database = work / "data/archeaxis.sqlite"; database.parent.mkdir(parents=True); database.write_bytes(b"target")
    value = {"ok": True, "verified": True, "authorization_requires_new_grants": True, "database": str(database)}
    if field != "exit_code":
        value[field] = False
    monkeypatch.setattr(probe.subprocess, "run", lambda *_args, **_kwargs: SimpleNamespace(returncode=1 if field == "exit_code" else 0, stdout=json.dumps(value)))
    launches = []
    with pytest.raises(AssertionError):
        probe.restore_seed(f.seed, read=lambda _op: {"workspace_db": str(database)}, close=lambda: None,
            launch=lambda: launches.append(True), core=f.core, work=work, env={}, report={})
    assert launches == []


def test_controlled_model_uses_owned_loopback_without_changing_global_environment(probe):
    before = dict(os.environ)
    service = probe.ControlledModel()
    try:
        env = service.start()
        assert env["ARCHEAXIS_MACHINE_ENDPOINT"].startswith("http://127.0.0.1:")
        assert dict(os.environ) == before
        opener = build_opener(ProxyHandler({}))
        request = Request(env["ARCHEAXIS_MACHINE_ENDPOINT"] + "/chat/completions",
            data=json.dumps({"model": probe.MODEL, "messages": [{"role": "user", "content": "synthetic input"}]}).encode(),
            headers={"Content-Type": "application/json"})
        with opener.open(request, timeout=5) as response:
            content = json.load(response)
        question = json.loads(content["choices"][0]["message"]["content"])
        assert question["correct_answer"] == "B"
        assert len(service.calls) == 1 and "messages" not in service.calls[0]
    finally:
        service.close()
    assert dict(os.environ) == before and not service.thread.is_alive()


def test_cancel_probe_rejects_a_cancel_of_another_frozen_payload(probe):
    pending = {"kind": "generate", "payload": {"body": {"create_request_id": "original"}}}
    material = {"document_id": "material", "version": 1, "content_sha256": "a" * 64}
    model = SimpleNamespace(calls=[], arm_delay=lambda: None, entered=SimpleNamespace(wait=lambda _s: True))
    j = SimpleNamespace(model=model, material_panel=lambda _m: "scope", type=lambda *_a: None,
        check=lambda *_a: None, journey=lambda *_a: None, namespace=lambda *_a: [(material, {"pending": pending})])
    def click(label, _scope):
        if label == "生成一道题目候选":
            model.calls.append({"synthetic": True})
    j.click = click
    j.returned = lambda _op: [{"operation": "learning_deeptutor_question_turn_cancel", "payload": {"body": {"create_request_id": "other"}},
                               "response": {"body": {"provider_stop_state": "UNKNOWN"}}}]
    with pytest.raises(AssertionError, match="exact frozen request"):
        probe.cancellation(j, {"cancel_material": material})
    assert pending["payload"]["body"]["create_request_id"] == "original"


def test_x8_cold_readback_difference_refuses_pass(probe, monkeypatch):
    calls = []
    j = SimpleNamespace(tag="synthetic", seed=lambda *_a: {"knowledge_id": "new"},
        read=lambda *_a: {"active": False, "currentness": "superseded"}, cold=lambda: calls.append("cold"), report={"consumers": {}})
    def read(_j, _fixtures, stage):
        calls.append(stage)
        return {"fixed_course_id": "old" if stage == "before-cold" else "different"}
    monkeypatch.setattr(probe, "x8_read", read)
    with pytest.raises(AssertionError):
        probe.x8(j, {"knowledge": {"knowledge_id": "old", "body": "fixed text", "version": 1}})
    assert calls == ["before-cold", "cold", "after-cold"]
    assert "x8" not in j.report["consumers"]


def historical_fixture(probe):
    raw = b"source-v1"
    source = {"source_id": "source", "source_revision": probe.digest(raw), "sha256": probe.digest(raw),
              "job_id": "text_job", "transform_id": "transform", "anchor_id": "anchor"}
    knowledge, tasks, fixed, documents, answer_refs, evaluations = {}, {}, {}, {}, [], []
    refs = {"source": source, "knowledge_grants": [], "asset_grants": []}
    for i in (1, 2):
        kid, task_id, text = f"knowledge_{i}", f"answer_{i}", f"fixed answer {i}"
        body = f"knowledge body {i}"
        knowledge[kid] = {"knowledge_id": kid, "version": i, "body": body, "source_id": "source", "anchor_id": "anchor"}
        refs[f"knowledge_v{i}"] = {"knowledge_id": kid, "review_version": i, "body_sha256": probe.digest(body.encode()),
            "source_id": "source", "anchor_id": "anchor", "source_revision": source["sha256"]}
        tasks[task_id] = {"task_id": task_id, "knowledge_version": kid + "@v1",
                          "conditions": json.dumps({"answer": {"answer": text}, "knowledge_id": kid})}
        binding = {"task_id": task_id, "knowledge_id": kid, "answer_sha256": probe.digest(text.encode()), "task_receipt_sha256": str(i) * 64}
        answer_refs.append(binding)
        fixed[task_id] = {"task_id": task_id, "knowledge_id": kid, "original_answer": text,
            "original_answer_sha256": binding["answer_sha256"], "task_receipt_sha256": binding["task_receipt_sha256"]}
        reference = {"document_id": f"evaluation_{i}", "version": 1, "content_sha256": "e" * 64}
        evaluations.append(reference)
        documents[reference["document_id"]] = {**reference, "editor_json": {"attrs": {"archeaxis_machine_evaluation": {
            "task_id": task_id, "knowledge_id": kid, "original_answer_sha256": binding["answer_sha256"],
            "task_receipt_sha256": binding["task_receipt_sha256"]}}}}
    grant = {"document_id": "prior_grant", "version": 1, "content_sha256": "f" * 64}
    refs["knowledge_grants"].append(grant); documents[grant["document_id"]] = dict(grant)
    refs.update(answers=answer_refs, evaluations=evaluations)
    anchor = {"anchor_id": "anchor", "source_id": "source", "source_revision": source["sha256"]}
    def read(op, payload):
        if op == "source_get": return source
        if op == "source_original": return {"sha256": source["sha256"], "content_base64": base64.b64encode(raw).decode()}
        if op == "source_job_transform": return {"transform_id": "transform"}
        if op == "anchors_list": return {"anchors": [anchor]}
        if op == "knowledge_get": return knowledge[payload["id"]]
        if op == "machine_task_get": return tasks[payload["task_id"]]
        if op == "machine_answer_snapshot": return fixed[payload["task_id"]]
        if op == "document_version": return documents[payload["document_id"]]
        raise AssertionError("Unexpected operation " + op)
    return SimpleNamespace(seed={"snapshots": refs}, read=read, anchor=anchor, fixed=fixed,
                           documents=documents, knowledge=knowledge)


def test_restored_history_reads_both_real_answer_bindings_and_evaluations(probe):
    f = historical_fixture(probe)
    proof = probe.seed_history(f, f.seed)
    assert [row["binding"]["task_id"] for row in proof["answers"]] == ["answer_1", "answer_2"]
    assert proof["evaluations"] == f.seed["snapshots"]["evaluations"]
    assert proof["old_grant_readback"] == f.seed["snapshots"]["knowledge_grants"]
    assert "old_grant_consumption_refusal" not in proof, "Read-only history is not a negative authorization execution test"


@pytest.mark.parametrize("fault", ["answer_bytes", "task_receipt", "evaluation_rebound", "anchor_rebound",
                                     "knowledge_body", "grant_version", "knowledge_version_rebound", "conditions_rebound"])
def test_history_refuses_rebound_answers_evaluation_anchor_or_grant(probe, fault):
    f = historical_fixture(probe)
    if fault == "answer_bytes":
        f.fixed["answer_1"]["original_answer"] = "changed answer"
    elif fault == "task_receipt":
        f.fixed["answer_2"]["task_receipt_sha256"] = "0" * 64
    elif fault == "knowledge_version_rebound":
        f.seed["snapshots"]["answers"][0]["knowledge_id"] = "unrelated"
    elif fault == "conditions_rebound":
        f.fixed["answer_1"]["knowledge_id"] = "unrelated"
    elif fault == "evaluation_rebound":
        f.documents["evaluation_2"]["editor_json"]["attrs"]["archeaxis_machine_evaluation"]["knowledge_id"] = "knowledge_1"
    elif fault == "anchor_rebound":
        f.anchor["source_id"] = "other_source"
    elif fault == "knowledge_body":
        f.knowledge["knowledge_2"]["body"] = "unexpected current text"
    else:
        f.documents["prior_grant"]["version"] = 2
    with pytest.raises(AssertionError):
        probe.seed_history(f, f.seed)


def test_chinese_css_attribute_selectors_keep_literal_unicode(probe):
    scripts = []
    j = SimpleNamespace(wait=lambda script: scripts.append(script))
    probe.Journey.text(j, "历史机器回答", '{"loan_days": 7}')
    assert len(scripts) == 1
    inner = scripts[0].split("document.querySelectorAll(", 1)[1].split(")", 1)[0]
    selector = json.loads(inner)
    assert selector == '[aria-label="历史机器回答"]'
    assert "\\u5386" not in selector
    source = (ROOT / "scripts/probes/aaos_v3_consumer_native.py").read_text(encoding="utf-8")
    assert "json.dumps(scope, ensure_ascii=False)" in source


@pytest.mark.parametrize("fault", [
    None, "projection", "source", "material_text", "workspace", "step", "position_version", "attempt",
    "event", "start_rebound", "new_attempt", "wrong_answer", "wrong_reference", "wrong_score", "missing_score", "graded", "regenerate", "resubmit",
])
def test_installed_classroom_checks_fixed_learning_state_without_replaying_writes(probe, tmp_path, monkeypatch, fault):
    """Simulated evidence only. Fail if the reader can pass on the wrong records."""
    def pin(name):
        return {"document_id": name, "version": 1, "content_sha256": probe.digest(name.encode())}

    db = tmp_path / "data/archeaxis.sqlite"
    db.parent.mkdir()
    db.touch()
    scenes = {name: {**pin(name), "title": name} for name in ("slide", "quiz")}
    seeds = {"material": pin("material"), "material_text_sha256": probe.digest(b"optics"), "scenes": scenes}
    answer = {"schema": "archeaxis.openmaic-response/v1", "question_type": "single", "values": ["A"]}
    submitted = {"activity_id": "activity", "attempt_id": "attempt", "client_event_id": "event",
                 "provider_correct": None, "duplicate": False, "answer": json.dumps(answer),
                 "rating": None, "self_report": False}
    history = {"activity": {"activity_id": "activity", "material": pin("quiz")}, "next_cursor": None,
               "provider_result_verification": "unverified_client_report", "independent_mastery": "not_established",
               "attempts": [{"state": "submitted", "attempt_id": "attempt", "client_event_id": "event",
                             "origin_restore_epoch": "initial", "result": {k: submitted[k] for k in (
                                 "client_event_id", "answer", "provider_correct", "self_report", "rating")}}]}
    events, clicks, images = [], [], []
    restarted = False

    def read(op, payload=None):
        if op == "system_version":
            return {"workspace_db": str(db)}
        if op == "ui_state_read":
            return {"workspace_id": "other" if restarted and fault == "workspace" else "own", "restore_epoch": "initial"}
        if op == "document_get":
            name = payload["document_id"]
            if name == "material":
                return {**pin(name), "text_projection": "other" if restarted and fault == "material_text" else "optics"}
            source = pin("other") if restarted and fault == "source" else seeds["material"]
            return {**pin(name), "title": name, "editor_json": {"attrs": {
                "archeaxis_openmaic_scene_candidate": {"request_frame": json.dumps({"source": source})}}}}
        assert op == "learning_provider_activity_get" and payload == {"activity_id": "activity"}
        result = copy.deepcopy(history)
        if restarted:
            attempt = result["attempts"][0]
            if fault == "attempt":
                attempt["attempt_id"] = "other"
            elif fault == "event":
                attempt["client_event_id"] = "other"
            elif fault == "new_attempt":
                result["attempts"].append(dict(attempt))
            elif fault == "wrong_answer":
                attempt["result"]["answer"] = json.dumps({**answer, "values": ["B"]})
            elif fault == "graded":
                attempt["result"]["provider_correct"] = True
        return result

    def panel(_j, document):
        role = document["document_id"]
        row = {"document_id": role, "scene_type": role, "document_version": 1,
               "document_content_sha256": document["content_sha256"]}
        if restarted and fault == "projection":
            row["document_version"] = 2
        events.append({"operation": "course_openmaic_package_projection", "state": "returned",
                       "payload": {"body": {"document_ids": [role]}},
                       "response": {"status": 200, "body": {"scenes": [row]}}})
        return "//section"

    def click(label, _scope):
        clicks.append((restarted, label))
        if label == "保存阅读位置":
            events.append({"operation": "document_create"})
        elif label == "开始记录本次作答":
            pending = {"activity_id": "activity", "state": "pending", "duplicate": False,
                       "attempt_id": "other" if fault == "start_rebound" else "attempt"}
            events.extend([{"operation": "learning_provider_activity_create"},
                           {"operation": "learning_provider_attempt_start", "state": "returned",
                            "response": {"status": 200, "body": pending}}])
        elif label == "保存作答":
            events.append({"operation": "learning_provider_attempt_submit", "state": "returned",
                           "response": {"status": 200, "body": submitted}})

    def cold():
        nonlocal restarted
        restarted = True
        events.clear()
        if fault in ("regenerate", "resubmit"):
            events.append({"operation": "course_openmaic_scene_generate" if fault == "regenerate" else "learning_provider_attempt_submit"})
        j.report["cold_restarts"] = [{"old_pid": 1, "new_pid": 2, "old_session": "a", "new_session": "b",
                                      "normal_exit": True, "exit_code": 0}]

    def position(namespace, predicate):
        value = {"workspace_id": "own", "scene": pin("slide"), "learning_evidence": "NONE",
                 "step": 0 if restarted and fault == "step" else 1}
        assert namespace == "archeaxis_scene_position" and predicate(value)
        return [({**pin("position"), "version": 2 if restarted and fault == "position_version" else 1}, value)]

    def visible(_script, args):
        assert "@data-course-attempt-id='attempt'" in args[0]
        score = "本地评分 5 / 5 · "
        if fault == "missing_score":
            score = ""
        if fault == "wrong_score":
            score = "本地评分 0 / 5 · "
        return "已提交：Alpha" + score + ("与课件参考答案不同" if restarted and fault == "wrong_reference" else "与课件参考答案一致")

    monkeypatch.setattr(probe, "scene_panel", panel)
    ui = SimpleNamespace(reveal_selector=lambda _: None, click_revealed_selector=lambda selector: clicks.append((restarted, selector)))
    j = SimpleNamespace(work=tmp_path, report={"ui_operation_receipts": []}, observe=lambda: None,
                        observations=lambda: events, ui=ui, click=click, cold=cold, read=read, namespace=position,
                        screenshot=images.append, js=visible, text=lambda *_: None, scope=str, enabled=lambda _: None)
    if fault:
        with pytest.raises(AssertionError):
            probe.installed_classroom(j, seeds)
        assert "quiz_answer_submitted" not in j.report
        return
    probe.installed_classroom(j, seeds)
    assert [name for after, name in clicks if after] == ["读取已保存作答"]
    assert sum("Alpha" in label for _, label in clicks) == 1
    assert len(images) == 8 and len(set(images)) == 8
    assert j.report["quiz_answer_submitted"] and j.report["saved_position_restored"]
    assert j.report["quiz_local_grading"] == "OPENMAIC_1_3_0_CHOICE_5_OF_5"
    assert j.report["quiz_provider_grading"] == "NOT_PERFORMED"


@pytest.mark.parametrize("fault", [None, "empty", "wrong_text", "outline_source", "outline_text",
                                   "outline_version", "scene_index", "scene_source"])
def test_installed_generation_requires_saved_material_and_exact_chapter(fault):
    staged = module("aaos_openmaic_generation_staged_loop")
    source = {"document_id": "optics", "version": 1, "content_sha256": "a" * 64}
    outline = {"document_id": "outline", "version": 2, "content_sha256": "b" * 64}

    def request(method, path, body=None):
        if method == "POST":
            assert path == "/api/v1/documents"
            assert body["editor_json"]["content"][0]["content"][0]["text"] == "optics"
            return 201, source
        assert (method, path) == ("GET", "/api/v1/documents/optics/versions/1")
        return 200, {**source, "text_projection": "other" if fault == "wrong_text" else "optics"}

    def verify():
        ref, text = staged.create_material(SimpleNamespace(request=request), "probe", " " if fault == "empty" else "optics")
        field = "archeaxis_openmaic_outline_generate_candidate"
        frame = {"source": outline if fault == "outline_source" else source,
                 "source_text": "other" if fault == "outline_text" else "optics"}
        doc = {**outline, "editor_json": {"attrs": {field: {"request_frame": frame}}}}
        selection = staged.check_outline({"document": doc}, field, ref, text)
        meta = {"outline_document_id": "outline", "outline_document_version": 1 if fault == "outline_version" else 2,
                "outline_document_content_sha256": "b" * 64, "outline_index": 0 if fault == "scene_index" else 1}
        saved = {"request_frame": json.dumps({"source": outline if fault == "scene_source" else source}),
                 "derived_metadata": meta}
        scene = {"editor_json": {"attrs": {"archeaxis_openmaic_scene_candidate": saved}}}
        staged.check_selection({"document": scene}, selection, 1, ref)

    if fault:
        with pytest.raises(ValueError if fault == "empty" else RuntimeError):
            verify()
    else:
        verify()


@pytest.mark.parametrize("fault", [
    None, "wrong_version", "wrong_hash", "wrong_workspace", "journal_changed", "wrong_goal",
    "empty_field", "grant", "resave", "model", "submit",
])
def test_installed_quiz_to_study_goal_requires_the_same_saved_journal(probe, fault):
    """Synthetic probe guards only. Actual application actions run in the installed UI."""
    study = module("aaos_installed_study")

    def pin(name):
        return {"document_id": name, "version": 1, "content_sha256": probe.digest(name.encode())}

    source, quiz, journal = pin("source"), pin("quiz"), pin("journal")
    seeds = {"material": source, "scenes": {"quiz": quiz}}
    scope = {"workspace_id": "workspace", "restore_epoch": "epoch"}
    owner = {**scope, "history": {"activity": {"material": quiz}}}
    events, clicks, images = [], [], []
    record = {**scope, "schema": "archeaxis.deeptutor-journey/v1", "material": source,
              "purpose": "复习第 1 题：SYNTHETIC_QUIZ_QUESTION", "unknown_requests": []}
    created = {"operation": "document_create", "state": "returned", "response": {"status": 201, "body": journal}}
    historical = False

    def click(label, _scope):
        clicks.append((historical, label))
        if label == "用学伴复习这道题":
            doc = dict(source)
            if historical and fault == "wrong_version":
                doc["version"] = 2
            if historical and fault == "wrong_hash":
                doc["content_sha256"] = pin("other")["content_sha256"]
            events.append({"operation": "document_version", "payload": {"document_id": "source", "version": 1},
                           "state": "returned", "response": {"status": 200, "body": doc}})
            if historical and fault == "resave":
                events.append(created)
            if historical and fault in ("model", "submit"):
                events.append({"operation": "learning_deeptutor_question_turn" if fault == "model"
                               else "learning_provider_attempt_submit"})
        if label == "保存学习草稿":
            events.append(created)

    def journey(material, field):
        assert material == source and field == "purpose"
        if historical:
            if fault == "journal_changed":
                return pin("other"), record
            if fault == "grant":
                return journal, {**record, "material_grant": pin("grant")}
            if fault == "wrong_workspace":
                return journal, {**record, "workspace_id": "other"}
            if fault == "wrong_goal":
                return journal, {**record, "purpose": "other"}
        return journal, record

    statuses = []
    j = SimpleNamespace(report={"installed_classroom": {"restart": owner}}, observations=lambda: events,
                        scope=str, click=click, enabled=lambda _: None, text=lambda *args: statuses.append(args),
                        ui=SimpleNamespace(reveal_selector=lambda _: None), journey=journey, screenshot=images.append,
                        js=lambda *_: "" if historical and fault == "empty_field" else record["purpose"])
    study.run(j, seeds, "initial")
    assert ("围绕材料学习与练习", "本版暂无记录，请填写学习目标。") in statuses
    historical = True
    if fault:
        with pytest.raises(AssertionError):
            study.run(j, seeds, "historical")
        return
    study.run(j, seeds, "historical")
    assert [label for after, label in clicks if after] == ["用学伴复习这道题", "收起伴学"]
    assert {label for after, label in clicks if not after} == {"用学伴复习这道题", "加入本次学习目标", "保存学习草稿", "收起伴学"}
    assert images == ["installed-study-goal-initial.png", "installed-study-goal-historical.png"]
    assert j.report["classroom_review"]["historical"]["journal"] == journal

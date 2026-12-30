"""Synchronisation and honesty checks for the generated AAOS capability/interface docs.

These tests prove the generated markdown/CSV/JSON are derived from the existing
placement manifest, code registries and dated ledgers, and that the projection
never upgrades a leaf position to runtime qualification. They do not execute
the product, OpenMAIC/DeepTutor, models, installers or external software.
"""

from __future__ import annotations

import csv
import importlib.util
import json
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
GENERATOR = ROOT / "scripts/maintenance/generate_capability_interface_docs.py"
PLACEMENT = ROOT / "docs/current/AAOS-CAPABILITY-INTERFACE-PLACEMENT.json"
CAP_MD = ROOT / "docs/current/AAOS-CAPABILITY-INTERFACE-MAP.md"
CAP_CSV = ROOT / "docs/current/AAOS-CAPABILITY-INTERFACE-MAP.csv"
FUTURE_MD = ROOT / "docs/current/AAOS-FUTURE-EXTENSION-SLOTS.md"
FUTURE_JSON = ROOT / "docs/current/AAOS-FUTURE-EXTENSION-SLOTS.json"
COMP_MD = ROOT / "docs/current/AAOS-COMPONENT-ADOPTION.md"
COMP_CSV = ROOT / "docs/current/AAOS-COMPONENT-ADOPTION.csv"
UPSTREAM_MD = ROOT / "docs/current/AAOS-UPSTREAM-FUSION-GAPS.md"
OPEN_GAPS_MD = ROOT / "docs/current/AAOS-OPEN-GAPS-20261227.md"
RESEARCH_CSV = ROOT / "docs/current/AAOS-RESEARCH-132-MAPPING.csv"
ROUTES = ROOT / "docs/current/AAOS-AUTHORITY-ROUTES.json"
UI_CONTRACT = ROOT / "config/product/UI_CONTRACT_V2.json"
ACTIVE = ROOT / "docs/current/AAOS-ACTIVE-EXECUTION.json"
ROADMAP = ROOT / "docs/current/UI_V3_PRODUCT_ROADMAP.md"


def _load_generator():
    spec = importlib.util.spec_from_file_location("generate_capability_interface_docs", GENERATOR)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_live_pages_preserve_frozen_evidence_and_p23_identity():
    generator = _load_generator()
    pages = generator.read_ui_pages()
    assert set(pages) == {f"P{i:02d}" for i in range(1, 24)}
    assert set(pages) - set(generator.read_visual_pages()) == {"P23"}
    assert pages["P23"]["label"] == "我的资源"
    assert pages["P23"]["space"] == "my-assets"
    assert all(row["landingPage"] != "P23" for row in _read_json(PLACEMENT)["entries"])


def _read_csv(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def _read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def test_page_component_projection_does_not_depend_on_git_history(monkeypatch) -> None:
    module = _load_generator()
    def unexpected_git(*args, **kwargs):
        raise AssertionError("page evidence must use the checked-out source")
    monkeypatch.setattr(subprocess, "run", unexpected_git)
    evidence = module.load_page_evidence()
    entries = _read_json(PLACEMENT)["entries"]
    assert set(evidence) == {row["landingPage"] for row in entries}
    assert all(evidence[row["landingPage"]]["file"] == row["sourcePlacementEvidence"] for row in entries)
    assert all((ROOT / file).is_file() for page in evidence.values() for file in page["mounted_files"])


def test_local_imports_keep_code_and_exclude_static_assets(tmp_path, monkeypatch) -> None:
    generator = _load_generator()
    monkeypatch.setattr(generator, "ROOT", tmp_path)
    (tmp_path / "folder").mkdir()
    (tmp_path / "logo.png").write_bytes(b"\x89PNG\r\n\x1a\n")
    (tmp_path / "icon.svg").write_text('<svg>coreCommand("not_a_command")</svg>', encoding="utf-8")
    (tmp_path / "view.tsx").write_text('coreCommand("document_get")', encoding="utf-8")
    (tmp_path / "helper.js").write_text('coreCommand("sources_list")', encoding="utf-8")
    (tmp_path / "folder" / "index.ts").write_text('coreCommand("document_version")', encoding="utf-8")
    (tmp_path / "page.tsx").write_text(
        'import logo from "./logo.png";\n'
        'import icon from "./icon.svg";\n'
        'import View from "./view";\n'
        'import helper from "./helper.js";\n'
        'import nested from "./folder";\n', encoding="utf-8",
    )
    assert generator._local_imports("page.tsx") == ["view.tsx", "helper.js", "folder/index.ts"]
    assert {operation for path in generator._local_imports("page.tsx")
            for operation in generator.CORE_COMMAND_RE.findall(generator._page_text(path))} == {
        "document_get", "sources_list", "document_version",
    }


def test_local_source_imports_still_fail_for_invalid_utf8(tmp_path, monkeypatch) -> None:
    generator = _load_generator()
    monkeypatch.setattr(generator, "ROOT", tmp_path)
    (tmp_path / "page.tsx").write_text('import Broken from "./broken.tsx";', encoding="utf-8")
    (tmp_path / "broken.tsx").write_bytes(b"\x89PNG")
    assert generator._local_imports("page.tsx") == ["broken.tsx"]
    with pytest.raises(UnicodeDecodeError):
        generator._page_text("broken.tsx")


def test_generated_docs_are_byte_synchronised() -> None:
    completed = subprocess.run(
        [sys.executable, "-B", str(GENERATOR), "--check"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    assert completed.returncode == 0, completed.stdout + completed.stderr
    assert "9 generated files synchronized" in completed.stdout


def test_capability_map_covers_all_535_positions_without_leaf_qualification() -> None:
    placement = _read_json(PLACEMENT)
    rows = _read_csv(CAP_CSV)
    entries = placement["entries"]
    assert len(rows) == len(entries) == 535
    assert [row["id"] for row in rows] == [entry["id"] for entry in entries]
    assert len({row["id"] for row in rows}) == 535

    assert Counter(row["entry_state"] for row in rows) == Counter({"SOURCE_REGISTERED": 350, "PARTIAL": 104, "NOT_EXECUTED": 81})
    assert Counter(row["source"] for row in rows) == Counter(entry["source"] for entry in entries)
    assert Counter(row["registered_page"] for row in rows) == Counter(placement["coverage"]["byLandingPage"])
    assert [row["registered_page"] for row in rows] == [entry["landingPage"] for entry in entries]
    moved = {r["id"]: (r["landing_page"], r["state"]) for r in rows if r["registered_page"] != r["landing_page"]}
    assert moved == {
        **{f"CAP-0100#{n}": ("P16", "NOT_IMPLEMENTED") for n in (11, 12, 13, 15, 17, 18, 19)},
        "CAP-0070#9": ("P05", "NOT_IMPLEMENTED"),
    }
    assert {row["id"] for row in rows if row["id"].startswith("F")} == {f"F{n:02d}" for n in range(1, 27)}

    counts = Counter(row["state"] for row in rows)
    assert set(counts) <= {
        "RUNTIME_VERIFIED", "AUTOMATED_FLOW_VERIFIED", "UI_ENTRY_ONLY", "PARTIAL",
        "NOT_IMPLEMENTED", "NOT_EXECUTED", "PLANNED", "REFERENCE_ONLY", "DESIGN_INTENT_ONLY",
    }
    assert counts["AUTOMATED_FLOW_VERIFIED"] == 0
    assert counts == Counter({
        "UI_ENTRY_ONLY": 117, "PARTIAL": 104, "NOT_EXECUTED": 81, "REFERENCE_ONLY": 72,
        "NOT_IMPLEMENTED": 69, "DESIGN_INTENT_ONLY": 44, "PLANNED": 26, "RUNTIME_VERIFIED": 22,
    })
    # Only the 22 page responsibilities get the limited page-level native receipt.
    runtime_ids = {row["id"] for row in rows if row["state"] == "RUNTIME_VERIFIED"}
    assert runtime_ids == {f"UI-{n:02d}" for n in range(1, 23)}
    assert all(row["source"] == "页面职责" for row in rows if row["state"] == "RUNTIME_VERIFIED")
    assert all(row["leaf_runtime_qualified"] == "false" for row in rows)
    assert placement["coverage"]["leafExecutionQualifiedHere"] == 0
    for row in rows:
        assert row["status_basis"].strip()
        assert row["status_basis_short"].strip()
        assert row["mature_ui_components"].strip()
        assert row["functional_components"].strip()
        assert row["acceptance_case"].strip()
        assert row["permission_boundary"].strip()
        assert row["data_structure"].strip()
        assert (ROOT / row["placement_evidence_file"]).is_file()
        assert row["frontend_component"].split(" → ")[0] == row["placement_evidence_file"]
        if row["state"] == "RUNTIME_VERIFIED":
            assert "264/264" in row["status_basis_short"]
            assert "页面级" in row["status_basis"]
        if row["state"] == "UI_ENTRY_ONLY":
            assert row["family_id"]
            assert "叶级" in row["backend_interface_evidence"]
        if row["state"] == "PLANNED":
            assert "未接入" in row["status_basis"]
        if row["state"] in {"REFERENCE_ONLY", "DESIGN_INTENT_ONLY", "NOT_IMPLEMENTED"}:
            assert row["mature_ui_components"].startswith(("未接入；", "未实现；"))
        # Any ledger component ID cited in the page-level component cell must exist.
        for cid in re.findall(r"\(([A-Z]\d{3})\)", row["mature_ui_components"]):
            assert cid in {component["id"] for component in _read_json(ROOT / "docs/truth/SUPPLY_CHAIN_LEDGER.json")["components"]}

    markdown = CAP_MD.read_text(encoding="utf-8")
    assert "已退役的历史验收范围为 1280×800 / 1600×900 / 1920×1080" in markdown
    assert "现行桌面验收仅限 1280×800 默认窗口和 1920×1080 全屏" in markdown
    assert "leafExecutionQualifiedHere=0" in markdown
    assert "535 位置映射不等于 535 全通过" in markdown
    assert "RUNTIME_VERIFIED" in markdown and "AUTOMATED_FLOW_VERIFIED" in markdown
    for row in rows:
        assert f"| `{row['id']}` |" in markdown
    assert markdown.count("\n| `") >= 535
    # The Markdown must contain the status/four-state matrix and the receipt caveat.
    assert "已真实实现（限声明范围）" in markdown and "未来规划" in markdown
    assert "原生限定" in markdown and "最终视觉签收" in markdown


def test_current_business_contracts_match_all_frozen_ids_and_live_projections() -> None:
    rows = _read_csv(CAP_CSV)
    fields = ("l1", "l2", "l3_position", "object_context", "source_version", "interface_input",
              "interface_output", "permission", "failure_fallback", "display_status")
    for row in rows:
        assert all(row[key].strip() for key in fields), row["id"]
        assert row["l1"] != "我的资源"
        assert "personal_resources_" not in row["page_core_commands"]
        if row["source"] == "调研补充":
            assert row["display_status"] == "调研登记，未接入"
        if row["landing_page"] == "P16":
            assert (row["l1"], row["l2"]) == ("资料库", "导入导出与互通")
    directions = [row for row in rows if row["source"] == "兼容方向"]
    assert all(row["l3_position"] == "互通资格" and row["object_context"] == row["label"]
               for row in directions)
    assert all(not row["page_core_commands"] for row in directions)
    exchange = next(row for row in rows if row["id"] == "UI-16")
    commands = set(exchange["page_core_commands"].split(", "))
    assert {"source_import", "document_export", "teaching_import_preview", "teaching_export"} <= commands
    assert not {"job_execute", "knowledge_from_transform", "teaching_create", "document_create"} & commands
    assert len({row["interface_output"] for row in directions}) == 5
    assert len({row["id"].split("/")[0] for row in directions}) == 37
    # Check source → generated map → UI. Neither generator is allowed to write in this test.
    for generator in ("generate_capability_placement_index.py", "generate_future_slot_projection.py"):
        subprocess.run([sys.executable, "-B", str(ROOT / "scripts/contracts" / generator), "--check"],
                       check=True, cwd=ROOT)


def test_ai_commands_are_scoped_to_mounted_pages_and_object_panes() -> None:
    rows = {row["id"]: row for row in _read_csv(CAP_CSV)}

    def commands(key: str) -> set[str]:
        return set(rows[key]["page_core_commands"].split(", "))

    assert {"ai_asset_packet", "ai_assets_list", "machine_contexts_list"} <= commands("UI-13")
    assert not {"machine_tasks_list", "machine_answer", "job_execute"} & commands("UI-13")
    assert {"machine_answer", "machine_correction", "machine_retest", "machine_answer_snapshot",
            "machine_rubrics_list", "machine_evaluations_list", "character_memory_get"} <= commands("UI-14")
    assert not {"ai_asset_packet", "job_execute"} & commands("UI-14")
    processing = {"source_jobs", "jobs_get", "job_execution_status", "job_execute", "job_execution_cancel"}
    history = {"machine_tasks_list", "machine_task_get"}
    assert commands("UI-22") == processing | history | {"ingest_batches_list"}
    assert commands("F17") == history
    assert "已核历史回执" in rows["F17"]["l3_position"]
    assert "ai_asset_packet" not in commands("NEW-12")
    assert "machine_contexts_list" not in commands("F12")
    for key in ("CAP-0130#3", "CAP-0130#4", "CAP-0130#5", "NEW-20"):
        assert rows[key]["l3_position"].startswith("资料处理任务")
        assert "BoundedJobPanel.tsx" in rows[key]["host_evidence_files"]
        assert commands(key) == processing
    assert "检索" in rows["NEW-10"]["l3_position"] and "索引版本" in rows["NEW-10"]["interface_input"]
    assert "单次" in rows["NEW-12"]["l3_position"] and "过期" in rows["NEW-12"]["failure_fallback"]
    for key in ("NEW-10", "NEW-12"):
        assert rows[key]["display_status"] == "调研登记，未接入"


def test_learning_hosts_and_platform_families_are_not_runnable_adapters() -> None:
    rows = {row["id"]: row for row in _read_csv(CAP_CSV)}
    for row in rows.values():
        assert all((ROOT / file).is_file() for file in row["host_evidence_files"].split(";"))
    for n in range(11, 20):
        row = rows[f"CAP-0100#{n}"]
        assert (row["landing_page"], row["state"]) == ("P16", "NOT_IMPLEMENTED")
        assert "互通资格" in row["l3_position"] and not row["page_core_commands"]
    assert "Anki" in rows["CAP-0100#13"]["object_context"]
    assert "P06 复习" in rows["CAP-0100#13"]["interface_output"]
    assert "研发资料" in rows["CAP-0100#17"]["object_context"]
    assert "安全核验" in rows["CAP-0070#9"]["l3_position"]
    assert "事件 ID" in rows["CAP-0080#9"]["interface_input"]
    assert "重启" in rows["CAP-0080#9"]["interface_output"]
    assert "事件 ID" in rows["CAP-0070#7"]["interface_input"]
    assert "LearningKnowledge.tsx" in rows["NEW-04"]["host_evidence_files"]
    assert "LearningInteractiveCatalog.tsx" in rows["CAP-0070#1"]["host_evidence_files"]
    assert "DeepTutorLearningPanel.tsx" in rows["UI-07"]["host_evidence_files"]


def test_mobile_capture_uses_local_reading_and_manual_p16_inbox_only() -> None:
    rows = {row["id"]: row for row in _read_csv(CAP_CSV)}
    row = rows["CAP-0120#8"]
    assert row["registered_page"] == row["landing_page"] == "GLOBAL-COLLAB"
    assert row["state"] == "UI_ENTRY_ONLY" and row["leaf_runtime_qualified"] == "false"
    assert "我的资源" in row["l3_position"] and "手机收件" in row["l3_position"]
    assert "搜索" in row["interface_input"] and "阅读位置" in row["source_version"]
    assert "续读" in row["interface_output"] and "复习队列未接入" in row["interface_output"]
    assert "入库须另行确认" in row["permission"] and "不接收续点和批注" in row["failure_fallback"]
    assert {"mobile/app.js", "mobile/exchange.js", "frontend/src/components/MobileMaterials.tsx",
            "frontend/src/spaces/CanonicalExchangeSpace.tsx"} <= set(row["host_evidence_files"].split(";"))
    assert row["page_core_commands"] == "mobile_materials"
    assert "project_handoff_preview" in rows["CAP-0120#9"]["page_core_commands"]


def test_settings_contract_distinguishes_catalog_writes_and_native_restore() -> None:
    rows = {row["id"]: row for row in _read_csv(CAP_CSV)}
    resources, settings = rows["UI-15"], rows["UI-19"]
    assert "来源目录只读" in resources["permission"] and "工作区开关" in resources["permission"]
    assert "不自动重发" in resources["failure_fallback"]
    assert {"capabilities_list", "capability_set_enabled", "capability_template_change"} <= set(
        resources["page_core_commands"].split(", "))
    assert "templateLifecycle.ts" in resources["host_evidence_files"]
    assert rows["CAP-0130#6"]["state"] == "NOT_IMPLEMENTED"
    assert rows["F18"]["state"] == "PLANNED" and "仅查看登记" in rows["F18"]["permission"]
    assert "模型配置" in settings["object_context"] and "备份" in settings["object_context"]
    assert "云端请求另行授权" in settings["permission"] and "明确确认" in settings["permission"]
    assert "未保存草稿" in settings["failure_fallback"]
    assert {"model_configuration_get", "model_configuration_put", "model_configuration_probe",
            "model_configuration_probe_cancel", "workspace_backup", "workspace_backups"} == set(
        settings["page_core_commands"].split(", "))
    assert "workspaceRestore.ts" in settings["host_evidence_files"]
    assert "workspace_restore_confirm" not in settings["page_core_commands"]
    assert "需另行确认" in rows["CAP-0140#2"]["permission"]
    assert "不改用整库恢复" in rows["CAP-0140#3"]["failure_fallback"]
    for key in ("CAP-0140#2", "CAP-0140#3"):
        assert set(rows[key]["page_core_commands"].split(", ")) == {"workspace_backup", "workspace_backups"}
    for row in rows.values():
        if row["landing_page"] != "P19" or row["id"] == "UI-19":
            continue
        expected = {
            "数据与备份": {"workspace_backup", "workspace_backups"},
            "模型与匹配": {"model_configuration_get", "model_configuration_put",
                         "model_configuration_probe", "model_configuration_probe_cancel"},
        }.get(row["l2"], set())
        assert set(filter(None, row["page_core_commands"].split(", "))) == expected, row["id"]


def test_reserved_credential_and_adapter_contracts_match_their_visible_hosts() -> None:
    rows = {row["id"]: row for row in _read_csv(CAP_CSV)}
    credential, adapters = rows["CAP-0150#7"], rows["CAP-0130#8"]
    assert credential["state"] == adapters["state"] == "NOT_IMPLEMENTED"
    assert (credential["landing_page"], credential["l2"]) == ("P19", "模型与匹配")
    assert "云端凭证" in credential["l3_position"] and "安全存储" in credential["permission"]
    assert "不授权" in credential["permission"] and "重新绑定" in credential["failure_fallback"]
    assert "ModelConfigurationPanel.tsx" in credential["host_evidence_files"]
    assert set(credential["page_core_commands"].split(", ")) == {
        "model_configuration_get", "model_configuration_put",
        "model_configuration_probe", "model_configuration_probe_cancel",
    }
    assert "ModelConnectionProbe.tsx" in credential["host_evidence_files"]
    assert credential["leaf_runtime_qualified"] == "false"
    assert rows["CAP-0150#6"]["l2"] == rows["F15"]["l2"] == "隐私与权限"
    assert adapters["landing_page"] == "P15" and not adapters["page_core_commands"]
    assert "futurePlanningPresentation.ts" in adapters["host_evidence_files"]
    for key, protocol in zip(("F20", "F21", "F22", "F23"), ("API", "CLI", "SDK", "MCP"), strict=True):
        assert protocol in adapters["l3_position"] and protocol in rows[key]["l3_position"]
        assert rows[key]["state"] == "PLANNED"


def test_research_registrations_distinguish_evidence_expiry_disclosure_and_usage() -> None:
    rows = {row["id"]: row for row in _read_csv(CAP_CSV)}
    for key in ("NEW-08", "NEW-13", "NEW-15", "NEW-19", "NEW-20"):
        assert rows[key]["display_status"] == "调研登记，未接入"
        assert rows[key]["state"] == "DESIGN_INTENT_ONLY" and rows[key]["leaf_runtime_qualified"] == "false"
    assert "撤稿" in rows["NEW-08"]["interface_input"] and "引文" in rows["NEW-08"]["interface_output"]
    assert "坐标" in rows["NEW-19"]["source_version"] and "时间范围" in rows["NEW-19"]["interface_input"]
    assert rows["NEW-13"]["landing_page"] == rows["NEW-15"]["landing_page"] == "GLOBAL-COLLAB"
    assert "到期关闭正文" in rows["NEW-13"]["failure_fallback"]
    assert "脱敏" in rows["NEW-15"]["interface_input"] and "不发送" in rows["NEW-15"]["failure_fallback"]
    assert "毫秒" in rows["NEW-20"]["interface_input"] and "费用保持未知" in rows["NEW-20"]["failure_fallback"]


def test_future_slots_match_host_objects_and_research_work_areas() -> None:
    by_id = {row["id"]: row for row in _read_csv(CAP_CSV)}
    future = {item["id"]: item for item in _read_json(FUTURE_JSON)["items"]}
    for key, item in future.items():
        row = by_id[key]
        assert item["host_anchor"] and item["accepted_objects"]
        host = item["host_component"]
        assert host in row["host_evidence_files"].split(";")
        boundary = f'<FutureHostBoundary page="{item["landing_page"]}" anchor="{item["host_anchor"]}"'
        assert boundary in " ".join((ROOT / host).read_text(encoding="utf-8").split()), key
        assert item["display_context"] == f"{row['l2']} / {row['l3_position']}"
        for field in ("object_context", "source_version", "interface_input", "interface_output"):
            assert item[field] == row[field]
    assert future["F06"]["host_anchor"] == "research.evidence"
    assert by_id["F06"]["l2"] == "文献与证据" and "综述" in by_id["F06"]["l3_position"]
    assert by_id["F02"]["l2"] == "研究方案与方法"
    assert future["F09"]["host_anchor"] == "research.notes"
    assert by_id["F09"]["l2"] == "实验与仿真" and "仿真结果" in by_id["F09"]["l3_position"]
    assert "单位" in by_id["F09"]["interface_input"] and "算法版本" in by_id["F09"]["source_version"]
    assert future["F12"]["host_anchor"] == "ai.assetInspector"
    for key in ("F12", "CAP-0050#11", "CAP-0050#12"):
        assert by_id[key]["l3_position"].startswith("AI 资产候选")
    assert by_id["CAP-0050#9"]["l3_position"].startswith("授权上下文")
    assert "知知" in future["F12"]["cross_entry_points"][0]
    directory = "frontend/src/spaces/FullOriginalDirectory.tsx"
    assert directory in by_id["F10"]["host_evidence_files"].split(";")
    assert 'page="P02" anchor="library.originalInspector"' in (ROOT / directory).read_text(encoding="utf-8")
    for key in ("F13", "F14"):
        assert future[key]["host_component"].endswith("/ModelConfigurationPanel.tsx")
        assert "模型与匹配" in future[key]["container"] and "独立选项" not in future[key]["container"]
        assert set(by_id[key]["page_core_commands"].split(", ")) == {
            "model_configuration_get", "model_configuration_put",
            "model_configuration_probe", "model_configuration_probe_cancel",
        }
        assert "ModelConnectionProbe.tsx" in by_id[key]["host_evidence_files"]
        assert by_id[key]["state"] == "PLANNED" and by_id[key]["leaf_runtime_qualified"] == "false"
        assert future[key]["integrated"] is False and future[key]["ui_action_allowed"] is False
    assert future["F15"]["host_anchor"] == "settings.privacy" and not by_id["F15"]["page_core_commands"]
    for key in ("F04", "F05", "F07", "F08"):
        assert "研究对话" in future[key]["container"] and future[key]["host_anchor"] == "research.tools"
    for key in ("F16", "F24"):
        assert future[key]["host_component"].endswith("/ProjectHandoffReader.tsx")
        assert future[key]["host_anchor"] == "handoff.fixedReference" and "只读" in future[key]["toolbar"]
    assert future["F17"]["host_component"].endswith("/CanonicalMachineReceiptsSpace.tsx")
    assert future["F17"]["host_anchor"] == "ai.taskInspector" and "历史回执" in future["F17"]["toolbar"]


def test_future_extension_contract_covers_all_26_without_claiming_integration() -> None:
    placement = {row["id"]: row for row in _read_json(PLACEMENT)["entries"]}
    data = _read_json(FUTURE_JSON)
    items = data["items"]
    assert data["status"] == "PLANNED_NOT_INTEGRATED"
    assert [item["id"] for item in items] == [f"F{n:02d}" for n in range(1, 27)]
    assert data["summary"]["total"] == 26
    assert len({item["slot"] for item in items}) == 26
    assert all(item["integrated"] is False for item in items)
    assert all(item["installed"] is False and item["enabled"] is False and item["authorized"] is False for item in items)
    assert all(item["ui_action_allowed"] is False for item in items)
    assert all(item["current_state"] == "PLANNED_NOT_INTEGRATED" for item in items)
    assert all("不新增一级导航" in item["entry"] and "不渲染" in item["entry"] for item in items)
    required = ["registration", "entry", "version_compat", "permission", "enable_disable",
                "failure_fallback", "uninstall", "data_migration", "core_reject",
                "container", "toolbar", "slot", "objects", "acceptance", "candidates",
                "host_component", "dispatch"]
    for item in items:
        assert item["landing_page"] == placement[item["id"]]["landingPage"]
        assert item["label"] == placement[item["id"]]["label"]
        assert item["existing_refs"] == [item["id"]]
        for key in required:
            assert isinstance(item[key], str) and item[key].strip(), (item["id"], key)
        assert "未接" in item["toolbar"] or "未接" in item["entry"]
        assert "不得" in item["registration"] or "拒绝" in item["registration"]
    for key in ("registration", "entry", "enable_disable", "core_reject"):
        assert data["contract_template"][key].strip()
    assert data["contract_template"]["not_claimed"]
    markdown = FUTURE_MD.read_text(encoding="utf-8")
    assert "PLANNED_NOT_INTEGRATED" in markdown
    assert "不导入完整独立 UI" in markdown or "不嵌入网页" in markdown
    for item in items:
        assert f"`{item['id']}`" in markdown
        assert item["slot"] in markdown
    assert "F01" in markdown and "F26" in markdown
    assert "未新增 535" in markdown or "不新增能力 ID" in markdown


def test_component_adoption_83_rows_and_levels_are_not_runtime_claims() -> None:
    ledger = _read_json(ROOT / "docs/truth/SUPPLY_CHAIN_LEDGER.json")
    components = {component["id"]: component for component in ledger["components"]}
    rows = _read_csv(COMP_CSV)
    assert len(rows) == len(components) == 83
    assert {row["id"] for row in rows} == set(components)
    assert Counter(row["adoption_level"] for row in rows) == Counter({
        "参考": 27, "试验": 27, "局部复用": 17, "实际运行": 12, "完整融合": 0,
    })
    assert all(row["adoption_level"] != "完整融合" for row in rows)
    for row in rows:
        original = components[row["id"]]
        assert row["name"] == original["name"]
        assert row["code_license"] and row["canonical_url"]
        assert row["adoption_reason"].strip()
        assert row["runtime_evidence"].strip()
        assert row["current_gap"].strip()
        assert row["adoption_path"] != "" if original.get("product_path") else True
        assert "2026-12-27 路径存在性核对" in row["this_round_path_check"]
        if "声明" in row["this_round_path_check"]:
            assert "缺失" not in row["this_round_path_check"]
        if row["adoption_level"] == "实际运行":
            assert row["runtime_evidence"] != "" and "UNVERIFIED" not in row["runtime_evidence"]
            assert row["actual_evidence_raw"].strip()
        if row["adoption_level"] in {"局部复用", "试验"}:
            assert "UNVERIFIED" in row["runtime_evidence"] or "未证明" in row["runtime_evidence"]
        if row["adoption_level"] == "参考":
            assert "不适用" in row["runtime_evidence"]
    markdown = COMP_MD.read_text(encoding="utf-8")
    assert "完整融合" in markdown and "0 项" in markdown
    assert "登记、源码存在、装包、候选评估都不是已运行" in markdown
    assert "三层证据口径" in markdown and "本轮核验（2026-12-27）" in markdown
    for row in rows:
        assert f"`{row['id']}`" in markdown


def test_upstream_gaps_record_official_versions_as_of_and_132_mapping() -> None:
    module = _load_generator()
    absorption = _read_json(ROOT / "docs/current/AAOS-LEARNING-ABSORPTION.json")
    upstream = {item["repository"]: item for item in absorption["upstream"]}
    for name, expected in module.UPSTREAM.items():
        recorded = upstream[expected["repository"]]
        assert expected["retained"] == recorded["retained"]
        assert expected["release"] == recorded["release"]
        assert expected["commit"] == recorded["commit"]
        assert expected["retained_manifest"] == recorded["retained_manifest"]
    markdown = UPSTREAM_MD.read_text(encoding="utf-8")
    assert "data/AAOS-RESEARCH-132-MAPPING.csv" not in markdown
    assert "(AAOS-RESEARCH-132-MAPPING.csv)" in markdown
    for needle in ("as-of 2026-12-27", "v1.3.0", "v1.7.1", "v1.7.7", "2026-12-22",
                   "2026-12-12/13", "5452b1bd5e4ad4c6488da237aaccaca23882ab82",
                   "1961fbe95a16f03c9e0b79834c4b9344454e42a0",
                   "https://github.com/THU-MAIC/OpenMAIC/releases/tag/v1.7.1",
                   "https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.7",
                   "不导入完整独立 UI", "不嵌入网页", "132", "110", "14", "8",
                   "THU-MAIC/OpenMAIC", "HKUDS/DeepTutor"):
        assert needle in markdown, needle
    assert "runtime_integration=NOT_WIRED_BY_THIS_SNAPSHOT" in markdown
    assert "1.3.0 源码快照清单" in markdown and "1.7.1 源码快照清单" in markdown
    assert "完整 1.3.0 源码快照" not in markdown and "完整 1.7.1 源码快照" not in markdown
    # Governance verifies each archived selection against the live index and file hashes.
    manifest = ROOT / "config/governance/upstream-retention-20261226.json"
    paths = {Path(row["path"]) for row in json.loads(manifest.read_bytes())["retained"]}
    providers = Path("services/learning-providers")
    maic = providers / "openmaic/upstream/OpenMAIC-1.3.0"
    tutor = providers / "deeptutor/upstream"
    maic_count = sum(p.is_relative_to(maic) for p in paths)
    tutor_count = sum(p.parent == tutor and p.suffix in {".py", ".yaml"} for p in paths)
    assert maic_count == 11 and f"保留 {maic_count} 个原路径文件" in markdown
    assert tutor_count == 9 and f"保留 {tutor_count} 个代码或提示文件" in markdown
    assert (tutor / "THIRD_PARTY_NOTICES.md") in paths
    assert "未逐 PR 审计" in markdown

    rows = _read_csv(RESEARCH_CSV)
    # Never place generated data under a gitignored data/ directory: a clean
    # clone or CI checkout must contain every generated deliverable.
    relative_parts = RESEARCH_CSV.relative_to(ROOT).parts
    assert "data" not in relative_parts
    assert (ROOT / "docs/current/AAOS-RESEARCH-132-MAPPING.csv").is_file()
    assert len(rows) == 132
    assert Counter(row["domain"] for row in rows) == Counter({
        "资料与知识管理": 22, "教学与人的学习": 40, "AI 双向学习": 24,
        "科研工程复现实践": 24, "一般 AI 学习/证据检索/标准官方补充": 14,
        "MUSE R11 独立复核补充（去重后）": 8,
    })
    assert all(row["record_name"].strip() for row in rows)
    assert all((ROOT / row["archive_path"]).is_file() for row in rows)
    duplicate_groups = {row["duplicate_group"] for row in rows if row["duplicate_group"]}
    assert duplicate_groups
    assert any(int(row["duplicate_count"]) > 1 for row in rows)
    # Domain totals and the duplicate distinction must be visible in the prose.
    assert "22+40+24+24=110" in markdown
    assert "含交叉重复" in markdown and "不是 132 个独立应用" in markdown


def test_open_gaps_keeps_must_and_enhancement_gaps_distinct() -> None:
    text = OPEN_GAPS_MD.read_text(encoding="utf-8")
    for needle in ("MUST", "ENH", "G01", "G18", "H01", "P19", "185", "104", "81",
                   "541", "166", "七类", "安装器", "跨平台", "云端候选 CI", "BLOCKED"):
        assert needle in text, needle
    assert "第 4 门 FAIL" in text
    assert "截至基线 `88593db3`" in text
    assert "本轮修复结果见唯一执行记录" in text
    assert "不能称 185 互通全部完成" in text
    assert "不得声称" in text
    assert "唯一后续任务入口" in text
    module = _load_generator()
    assert len(module.GAPS) == 18
    assert len({gap["id"] for gap in module.GAPS}) == 18
    assert {gap["category"] for gap in module.GAPS} == {"MUST", "ENH"}
    for gap in module.GAPS:
        assert gap["evidence"].strip() and gap["follow_up"].strip() and gap["cannot_claim"].strip()
    assert all(f"| {gap['id']} |" in text for gap in module.GAPS)


def test_new_docs_are_registered_and_relative_links_resolve() -> None:
    routes = _read_json(ROUTES)
    route_paths = {entry["path"] for entry in routes["entries"]}
    for relative in (CAP_MD, CAP_CSV, FUTURE_MD, FUTURE_JSON, COMP_MD, COMP_CSV,
                     UPSTREAM_MD, OPEN_GAPS_MD, RESEARCH_CSV):
        assert relative.relative_to(ROOT).as_posix() in route_paths, relative
    # Exact routes must not be collapsed into broad rules.
    assert all(next(e for e in routes["entries"] if e["path"] == p.relative_to(ROOT).as_posix())["role"]
               for p in (CAP_MD, FUTURE_MD, COMP_MD, UPSTREAM_MD, OPEN_GAPS_MD))

    current = (ROOT / "PROJECT_CURRENT.md").read_text(encoding="utf-8")
    for name in ("AAOS-CAPABILITY-INTERFACE-MAP.md", "AAOS-FUTURE-EXTENSION-SLOTS.md",
                 "AAOS-COMPONENT-ADOPTION.md", "AAOS-UPSTREAM-FUSION-GAPS.md",
                 "AAOS-OPEN-GAPS-20261227.md"):
        assert name in current
    index = (ROOT / "docs/DOCUMENTATION_AUTHORITY_INDEX.md").read_text(encoding="utf-8")
    for name in ("AAOS-CAPABILITY-INTERFACE-MAP.md", "AAOS-OPEN-GAPS-20261227.md"):
        assert name in index

    link_re = re.compile(r"\]\(([^)]+)\)")
    for path in (CAP_MD, FUTURE_MD, COMP_MD, UPSTREAM_MD, OPEN_GAPS_MD):
        text = path.read_text(encoding="utf-8")
        for raw in link_re.findall(text):
            target = raw.strip("<> ").split("#", 1)[0]
            if not target or target.startswith(("http://", "https://", "mailto:")):
                continue
            resolved = (path.parent / target).resolve()
            assert resolved.exists(), f"{path.name}: unresolved link {raw}"
            assert resolved.is_relative_to(ROOT.resolve()), f"{path.name}: link escapes repo {raw}"


def test_theme_default_is_white_in_current_docs_contract_and_roadmap() -> None:
    pointer = _read_json(ACTIVE)
    contract = _read_json(UI_CONTRACT)
    theme = pointer["theme_policy"]
    assert theme["default"] == "white"
    assert theme["available"] == ["black", "white"]
    assert theme["authority"].endswith("#owner-p01-20261226")
    assert "default to white" in theme["preference"]
    assert "system" in theme["preference"]
    assert "black" in theme["preference"] and "white" in theme["preference"]
    assert contract["visualProjection"]["defaultTheme"] == "white"
    assert contract["visualProjection"]["themes"] == ["black", "white"]
    # The theme reader is the code fact behind the docs: black/system are
    # preserved, unknown/legacy fall through to white.
    theme_source = (ROOT / "frontend/src/design-system/theme.ts").read_text(encoding="utf-8")
    assert 'if (stored === "black" || stored === "system") return stored;' in theme_source
    assert 'return "white";' in theme_source
    frontend_theme_test = (ROOT / "frontend/src/__tests__/UiFirstThemes.test.ts").read_text(encoding="utf-8")
    assert 'readThemePreference({ getItem: () => null })).toBe("white")' in frontend_theme_test
    roadmap = ROADMAP.read_text(encoding="utf-8")
    current, historical = roadmap.split("## 历史视觉与路线说明", 1)
    assert "默认白色液态玻璃" in current and "white" in current and "black" in current
    assert "默认暗黑" not in current
    assert "black" in historical and "white" in historical


def test_document_authority_gate_passes_with_new_docs() -> None:
    completed = subprocess.run(
        [sys.executable, "-B", str(ROOT / "scripts/ci/check_document_authority.py")],
        cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace",
    )
    assert completed.returncode == 0, completed.stdout + completed.stderr
    assert "document authority:" in completed.stdout

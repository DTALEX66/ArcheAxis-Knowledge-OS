"""A-G 七大领域合成样本与断言（MINIMAX M3.1 FLASH）。

内存合成样本与仓内正式合同、静态目录对照。无业务写入或真实模型调用。
处理流程、运行结果和授权均需独立验证。
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from scripts.maintenance.minimax_flash import domain_samples as ds


ROOT = Path(__file__).resolve().parents[2]


def contract(name):
    return json.loads((ROOT / "packages/contracts/v2" / name).read_bytes())


# ------------------------------------------------------------------ 通用不变量
def test_all_samples_have_schema_and_declared_scope():
    payload = ds.all_samples()
    assert payload["schema"] == ds.SCHEMA
    assert payload["scope"] == "SYNTHETIC_INPUTS_ONLY"
    for key, value in payload.items():
        if key == "schema":
            continue
        assert value, key


def test_every_sample_id_unique():
    payload = ds.all_samples()
    seen = {}
    for key, value in payload.items():
        if key == "schema":
            continue
        if not isinstance(value, list):
            continue
        for item in value:
            if not isinstance(item, dict) or key == "F_credentials":
                continue
            assert item.get("id", "").strip(), key
            ident = key + "/" + item["id"]
            assert ident not in seen, "重复 id: " + ident
            seen[ident] = True


# ------------------------------------------------------------------------ A 工作台
def test_A_every_state_has_action_and_focus_target():
    for state in ds.WORKBENCH_STATES:
        assert "title" in state and state["title"]
        assert "body" in state and state["body"]
        assert "focus_after_action" in state and state["focus_after_action"]
        assert isinstance(state["empty"], bool)
        assert isinstance(state["error"], bool)
        assert isinstance(state["retryable"], bool)


def test_A_action_label_and_target_paired():
    for state in ds.WORKBENCH_STATES:
        has_label = bool(state["action_label"])
        has_target = bool(state["action_target"])
        assert has_label == has_target, state["id"]


def test_A_empty_and_non_empty_cover_both_branches():
    assert any(s["empty"] for s in ds.WORKBENCH_STATES)
    assert any(not s["empty"] for s in ds.WORKBENCH_STATES)
    assert any(s["error"] for s in ds.WORKBENCH_STATES)
    assert any(s["retryable"] for s in ds.WORKBENCH_STATES)


def test_A_text_cases_cover_required_shapes():
    values = [c["value"] for c in ds.WORKBENCH_TEXT_CASES]
    assert "" in values                       # 空值
    assert any(v and not v.strip() for v in values)   # 全空白
    assert any("\u200b" in v for v in values)         # 零宽
    assert any("\u0301" in v for v in values)          # 组合字符
    assert any(any(ord(ch) > 0xFFFF for ch in v) for v in values)  # 代理对
    assert any(any("\u202a" <= ch <= "\u202e" or "\u0590" <= ch <= "\u08ff" for ch in v)
               for v in values)                      # 双向文本


def test_A_blank_equals_empty_after_strip():
    blank = next(c for c in ds.WORKBENCH_TEXT_CASES if c["id"] == "TXT-BLANK")["value"]
    assert blank.strip() == ""


def test_A_combining_and_composed_differ_but_normalize_equal():
    combining = next(c for c in ds.WORKBENCH_TEXT_CASES if c["id"] == "TXT-COMBINING")["value"]
    assert combining != "éclair"
    assert ds.nfkc(combining) == "éclair"


def test_A_date_boundaries_include_invalid_non_leap_day():
    ids = {c["id"] for c in ds.WORKBENCH_DATE_BOUNDARIES}
    assert {"DATE-EPOCH", "DATE-9999", "DATE-LEAP", "DATE-NONLEAP", "DATE-ZONE"} <= ids


def test_A_non_leap_day_is_not_a_real_date():
    import datetime
    row = next(c for c in ds.WORKBENCH_DATE_BOUNDARIES if c["id"] == "DATE-NONLEAP")
    with pytest.raises(ValueError):
        datetime.datetime.fromisoformat(row["iso"])


# -------------------------------------------------------------------------- B 资料
def test_B_position_three_representations_differ_for_emoji():
    text = "🧭 海湾"
    pos = ds.position_of(text, 2)
    assert pos.as_dict()["bytes"] == 4 + 1          # emoji 4 字节 + 空格 1 字节
    assert pos.as_dict()["characters"] == 2          # emoji 1 个字符 + 空格
    assert pos.as_dict()["utf16_units"] == 3         # emoji 占 2 个 UTF-16 单元


def test_B_position_of_is_monotonic_and_consistent():
    text = "a🧭b"
    first = ds.position_of(text, 1)
    second = ds.position_of(text, 2)
    assert first.byte_offset < second.byte_offset
    assert first.char_offset < second.char_offset
    assert first.utf16_offset < second.utf16_offset


def test_B_same_place_requires_all_three():
    text = "海湾"
    a = ds.position_of(text, 1)
    b = ds.position_of(text, 1)
    c = ds.position_of(text, 2)
    assert a.same_place(b)
    assert not a.same_place(c)


@pytest.mark.parametrize("index", [-1, 3, True, 0.5])
def test_B_position_of_rejects_invalid_indexes(index):
    with pytest.raises(ValueError):
        ds.position_of("海湾", index)


def test_B_equal_offsets_do_not_identify_different_text():
    assert not ds.position_of("海湾", 1).same_place(ds.position_of("海风", 1))


def test_B_locator_types_match_the_reader_contract():
    by_id = {f["id"]: f["position_basis"] for f in ds.MATERIAL_FORMATS}
    assert by_id["FMT-SRT"] == by_id["FMT-VTT"] == "time"
    assert by_id["FMT-ODS"] == "odf_table_cell"
    assert by_id["FMT-PDF"] == "pdf_line"
    assert by_id["FMT-MD"] == "text"


def test_B_counterexamples_cover_required_set():
    kinds = {c["kind"] for c in ds.MATERIAL_COUNTEREXAMPLES}
    required = {"同名异件", "同字节异来源", "重试", "UTF-8 BOM", "代理对与组合字符",
                "ODS 多表", "ODS 重复单元格", "PDF 页码与页行", "HTML 惰性文本", "目录混合失败"}
    assert required <= kinds


def material(sample_id):
    return next(c for c in ds.MATERIAL_COUNTEREXAMPLES if c["id"] == sample_id)


def test_B_same_name_different_file_has_different_fingerprint():
    a, b = material("B-SAME-NAME-DIFFERENT-FILE")["files"]
    assert a["original_name"] == b["original_name"]
    assert a["fingerprint"] != b["fingerprint"]


def test_B_bom_input_changes_bytes_and_preserves_decoded_caption():
    case = material("B-BOM-SRT")
    raw = case["input"].encode("utf-8")
    assert raw.startswith(b"\xef\xbb\xbf")
    assert raw.decode("utf-8-sig") == ds.SRT_TEXT
    assert case["fingerprint"] != ds.fingerprint(ds.SRT_TEXT)
    assert raw.decode("utf-8-sig").splitlines()[2] == "你好"


def test_B_same_sheet_duplicate_is_ambiguous_but_other_sheet_is_distinct():
    target = "Beta/r14c3"
    duplicate = material("B-ODS-DUPLICATE-CELL")["locations"]
    multi_sheet = material("B-ODS-MULTI-SHEET")["locations"]
    for cell in duplicate + multi_sheet:
        assert cell["path"] == f'{cell["sheet"]}/r{cell["row"]}c{cell["column"]}'
    assert [cell["value"] for cell in duplicate if cell["path"] == target] == ["石英", "长石"]
    assert [cell["value"] for cell in multi_sheet if cell["path"] == target] == ["石英"]


def test_B_fingerprint_is_stable_and_content_bound():
    assert ds.fingerprint("海湾") == ds.fingerprint("海湾")
    assert ds.fingerprint("海湾") != ds.fingerprint("海湾 ")


# -------------------------------------------------------------------------- C 学习
def test_C_object_chain_is_complete_and_ordered():
    assert ds.LEARNING_OBJECT_CHAIN == ["knowledge", "course", "lesson", "exercise", "review", "source"]


def test_C_eleven_scenarios_present_and_unique():
    source = (ROOT / "frontend/src/spaces/capabilityTaskGroups.ts").read_text(encoding="utf-8")
    entries = re.findall(r'\["([^"]+)",\s*"教学情境",\s*"([^"]+)"\]', source)
    scenarios = [(s["id"], s["name"]) for s in ds.LEARNING_SCENARIOS]
    assert len(scenarios) == len({code for code, _ in entries}) == 11
    assert sorted(scenarios) == sorted(entries)


def test_C_every_scenario_declares_needs_and_readback():
    for scenario in ds.LEARNING_SCENARIOS:
        assert scenario["needs"]
        for need in scenario["needs"]:
            assert need in ds.LEARNING_OBJECT_CHAIN, scenario["id"]
        assert scenario["readback"]


def test_C_scenarios_cover_every_chain_object():
    used = {n for s in ds.LEARNING_SCENARIOS for n in s["needs"]}
    assert used == set(ds.LEARNING_OBJECT_CHAIN)


def test_C_failure_cases_cover_required_conditions():
    ids = {c["id"] for c in ds.LEARNING_FAILURES}
    assert {"C-CLASSROOM-VERSION", "C-MISSING-PAGE", "C-STALE-DRAFT", "C-BREAKPOINT",
            "C-LATE-REPLY", "C-SWITCH-COURSE", "C-REVOKED"} == ids


# -------------------------------------------------------------------------- D 研究
def test_D_counterexamples_cover_required_set():
    kinds = {c["kind"] for c in ds.RESEARCH_COUNTEREXAMPLES}
    required = {"同域镜像", "不同域同源", "相同标题", "错单位", "V1/V2 版本",
                "相同引文不同位置", "署名丢失", "引用丢失"}
    assert required <= kinds


def test_D_five_series_are_independent():
    assert len(ds.RESEARCH_SERIES) == 5
    assert all(s["independent"] for s in ds.RESEARCH_SERIES)
    assert len({s["id"] for s in ds.RESEARCH_SERIES}) == 5


def test_D_series_not_merged_into_one_pass():
    ids = {s["id"] for s in ds.RESEARCH_SERIES}
    assert {"ODS-BETA-C14", "BAY-SRT", "PDF-PAGES", "PRESSURE-LESSON", "BALANCE-EXPERIMENT"} == ids


# ------------------------------------------------------------------- E AI 与小栖
def test_E_permission_states_cover_required_set():
    ids = {s["id"] for s in ds.AI_PERMISSION_STATES}
    required = {"AI-PROPOSED", "AI-CANDIDATE", "AI-ADOPTED", "AI-CORRECTED",
                "AI-INDEPENDENT-RETEST", "AI-RETIRED", "AI-EXPIRED", "AI-REVOKED",
                "AI-REUSED", "AI-LATE", "AI-CACHED", "AI-DRAFT-SAVED"}
    assert required <= ids


def test_E_synthetic_observations_cannot_grant_access():
    for observation in ds.AI_PERMISSION_STATES:
        assert observation["grants_access"] is False
        assert "usable" not in observation
        assert observation["check"]


def test_E_companion_checks_cover_required_set():
    ids = {c["id"] for c in ds.COMPANION_IDENTITY_CHECKS}
    assert {"XIAOQI-ORIGINAL-VS-MIGRATED", "XIAOQI-FAILURE-NOT-MIXED", "XIAOQI-NO-SELF-SIGN"} == ids


# ------------------------------------------------------------------- F 设置与模型
def test_F_seven_settings_sections_present():
    source = (ROOT / "frontend/src/spaces/StitchSettingsSpace.tsx").read_text(encoding="utf-8")
    section_source = source.split("export const ORBIT_SETTINGS_SECTIONS = [", 1)[1].split("] as const", 1)[0]
    assert re.findall(r'label:\s*"([^"]+)"', section_source) == ds.SETTINGS_SECTIONS
    assert len(set(ds.SETTINGS_SECTIONS)) == 7


def test_F_product_purposes_and_lanes_match_v2_and_stay_separate_from_demo():
    definitions = contract("model-configuration.schema.json")["$defs"]
    purposes = {p["id"] for p in ds.SETTINGS_PURPOSES}
    assert purposes == set(definitions["ModelPurpose"]["enum"])
    for purpose in ds.SETTINGS_PURPOSES:
        assert set(purpose["lanes"]) == set(definitions["ModelLane"]["enum"])
    assert set(ds.DEMO_TASKS) - purposes == {"compare", "proof", "reply", "qi"}
    assert set(ds.DEMO_TASKS) & purposes == {"course", "material", "retest"}


def test_F_directory_addresses_are_explicit_loopback_examples():
    from urllib.parse import urlsplit
    positive = [case for case in ds.ADDRESS_CASES if case["expected_directory_base"]]
    assert {urlsplit(case["raw"]).hostname for case in positive} == {"127.0.0.1", "::1"}
    for case in positive:
        parsed = urlsplit(case["expected_directory_base"])
        assert parsed.scheme == "http" and parsed.port == 8080
        assert parsed.path == "/v1"
    assert {case["id"] for case in ds.ADDRESS_CASES if not case["expected_directory_base"]} == {
        "ADDR-LOCAL", "ADDR-NO-PORT", "ADDR-HTTPS", "ADDR-MISSING-SCHEME",
    }


def test_F_same_name_different_credential_case_changes_one_field():
    local, credential_bound = ds.CREDENTIAL_CASE
    assert {key for key in local if local[key] != credential_bound[key]} == {"credential_ref"}


def test_F_model_config_cases_cover_required_set():
    ids = {c["id"] for c in ds.MODEL_CONFIG_CASES}
    required = {"CFG-SAME-NAME", "CFG-CRED-REF", "CFG-BUDGET", "CFG-LIMIT", "CFG-TIMEOUT",
                "CFG-CANCEL", "CFG-OUT-OF-ORDER", "CFG-EMPTY-DIR", "CFG-REVISION", "CFG-NO-REAL-FIND"}
    assert required <= ids


# ------------------------------------------------------------------ G 交接与扩展
def test_G_proposal_excludes_body_which_belongs_to_the_separate_snapshot():
    proposal = contract("project-handoff.schema.json")
    snapshot = contract("project-handoff-snapshot.schema.json")
    assert set(ds.HANDOFF_PROPOSAL_FIELDS) == set(proposal["required"])
    assert "editor_json" not in proposal["properties"]
    assert "editor_json" in snapshot["required"]
    assert {"workspace_id", "restore_epoch"} <= set(proposal["$defs"]["ProducerIdentity"]["required"])


def test_G_counterexamples_cover_required_set():
    ids = {c["id"] for c in ds.HANDOFF_COUNTEREXAMPLES}
    assert {"H-META-BODY-SPLIT", "H-EXPIRED", "H-WORKSPACE-MISMATCH", "H-VERSION-MISMATCH",
            "H-NO-PERMISSION-INHERIT", "H-UNKNOWN-FIELD"} == ids


def test_G_permission_cannot_be_inherited():
    for name in ("project-handoff-preview.schema.json", "project-handoff-snapshot.schema.json"):
        properties = contract(name)["properties"]
        assert properties["grants_execution"]["const"] is False
        assert properties["grants_knowledge_acceptance"]["const"] is False


def test_G_extension_checks_left_pending():
    assert all(c["state"] == "待核" for c in ds.EXTENSION_CHECKS)
    assert {c["id"] for c in ds.EXTENSION_CHECKS} == {
        "X-OWNERSHIP", "X-ENTRY", "X-FALLBACK", "X-DEP-VERSION", "X-LICENSE"}


# ------------------------------------------------------------------ 跨域不变量
def test_sample_text_excludes_common_contact_markers():
    payload = ds.all_samples()
    text = repr(payload)
    for marker in ("@example.com", "@qq.com", "@163.com", "身份证", "手机号"):
        assert marker not in text, marker


def test_every_sample_domain_covered():
    payload = ds.all_samples()
    for prefix in "ABCDEFG":
        assert any(k.startswith(prefix + "_") for k in payload), prefix

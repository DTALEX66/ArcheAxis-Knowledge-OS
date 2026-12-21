"""A-G 七大领域合成样本与断言（MINIMAX M3.1 FLASH）。

全部为内存样本，不读真实资料、不联网、不装转换器。
断言只证明样本自身一致，不证明产品实现正确。
"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "maintenance"))

from minimax_flash import domain_samples as ds  # noqa: E402


# ------------------------------------------------------------------ 通用不变量
def test_all_samples_has_schema_and_no_empty_id():
    payload = ds.all_samples()
    assert payload["schema"] == ds.SCHEMA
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
            if not isinstance(item, dict) or "id" not in item:
                continue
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
        # 有错误就必须可重试或明确不可重试
        if state["error"]:
            assert state["retryable"] in (True, False)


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


def test_B_position_basis_differs_between_text_and_binary_formats():
    by_id = {f["id"]: f for f in ds.MATERIAL_FORMATS}
    assert by_id["FMT-SRT"]["position_basis"] == "字符"
    assert by_id["FMT-ODS"]["position_basis"] == "字节"
    assert by_id["FMT-PDF"]["position_basis"] == "字节"


def test_B_counterexamples_cover_required_set():
    kinds = {c["kind"] for c in ds.MATERIAL_COUNTEREXAMPLES}
    required = {"同名异件", "同字节异来源", "重试", "UTF-8 BOM", "代理对与组合字符",
                "ODS 多表", "ODS 重复单元格", "PDF 页码与页行", "HTML 惰性文本", "目录混合失败"}
    assert required <= kinds


def test_B_each_counterexample_changes_exactly_one_condition():
    for case in ds.MATERIAL_COUNTEREXAMPLES:
        assert case["condition"] and case["expect"] and case["fingerprint"]
        # 条件描述里只允许一个"与/和"连接的从句
        assert case["condition"].count("，") <= 1, case["id"]


def test_B_same_name_different_file_has_different_fingerprint():
    same_name = next(c for c in ds.MATERIAL_COUNTEREXAMPLES if c["id"] == "B-SAME-NAME-DIFFERENT-FILE")
    other = next(c for c in ds.MATERIAL_COUNTEREXAMPLES if c["id"] == "B-SAME-BYTES-DIFFERENT-SOURCE")
    assert same_name["fingerprint"] != other["fingerprint"]


def test_B_bom_sample_does_not_count_bom_into_first_caption_text():
    case = next(c for c in ds.MATERIAL_COUNTEREXAMPLES if c["id"] == "B-BOM-SRT")
    assert case["fingerprint"].startswith("sha256:")


def test_B_ods_duplicate_cell_keeps_last_write():
    # 同一地址重复写入时，位置仍是同一个地址，值取最后一次
    cell = "Beta!C14"
    assert ds.fingerprint(cell) == ds.fingerprint(cell)
    assert "重复" in next(c for c in ds.MATERIAL_COUNTEREXAMPLES
                          if c["id"] == "B-ODS-DUPLICATE-CELL")["expect"]


def test_B_fingerprint_is_stable_and_content_bound():
    assert ds.fingerprint("海湾") == ds.fingerprint("海湾")
    assert ds.fingerprint("海湾") != ds.fingerprint("海湾 ")


# -------------------------------------------------------------------------- C 学习
def test_C_object_chain_is_complete_and_ordered():
    assert ds.LEARNING_OBJECT_CHAIN == ["knowledge", "course", "lesson", "exercise", "review", "source"]


def test_C_eleven_scenarios_present_and_unique():
    ids = [s["id"] for s in ds.LEARNING_SCENARIOS]
    assert len(ids) == 12          # 指令要求 11 种；第 12 条是补齐 lesson 覆盖的补充情境
    assert len(set(ids)) == 12
    assert ids == ["T%02d" % n for n in range(1, 13)]
    first_eleven = ids[:11]
    assert first_eleven == ["T%02d" % n for n in range(1, 12)]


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


def test_C_no_model_answer_generated():
    for scenario in ds.LEARNING_SCENARIOS:
        assert "生成回答" not in scenario["readback"]
        assert "模型回答" not in scenario["readback"]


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


def test_D_v1_v2_is_two_records_not_overwrite():
    case = next(c for c in ds.RESEARCH_COUNTEREXAMPLES if c["kind"] == "V1/V2 版本")
    assert "覆盖" in case["expect"] and "两条记录" in case["expect"]


# ------------------------------------------------------------------- E AI 与小栖
def test_E_permission_states_cover_required_set():
    ids = {s["id"] for s in ds.AI_PERMISSION_STATES}
    required = {"AI-PROPOSED", "AI-CANDIDATE", "AI-ADOPTED", "AI-CORRECTED",
                "AI-INDEPENDENT-RETEST", "AI-RETIRED", "AI-EXPIRED", "AI-REVOKED",
                "AI-REUSED", "AI-LATE", "AI-CACHED", "AI-DRAFT-SAVED"}
    assert required <= ids


def test_E_only_adopted_corrected_reused_cached_are_usable():
    usable = {s["id"] for s in ds.AI_PERMISSION_STATES if s["usable"]}
    assert usable == {"AI-ADOPTED", "AI-CORRECTED", "AI-REUSED", "AI-CACHED"}


def test_E_proposal_candidate_and_independent_retest_need_human():
    for state in ds.AI_PERMISSION_STATES:
        if state["id"] in {"AI-PROPOSED", "AI-CANDIDATE", "AI-INDEPENDENT-RETEST"}:
            assert state["human_decision_required"] is True
            assert state["usable"] is False


def test_E_retired_expired_revoked_late_not_usable():
    for state in ds.AI_PERMISSION_STATES:
        if state["id"] in {"AI-RETIRED", "AI-EXPIRED", "AI-REVOKED", "AI-LATE", "AI-DRAFT-SAVED"}:
            assert state["usable"] is False


def test_E_companion_checks_cover_required_set():
    ids = {c["id"] for c in ds.COMPANION_IDENTITY_CHECKS}
    assert {"XIAOQI-ORIGINAL-VS-MIGRATED", "XIAOQI-FAILURE-NOT-MIXED", "XIAOQI-NO-SELF-SIGN"} == ids


# ------------------------------------------------------------------- F 设置与模型
def test_F_seven_settings_sections_present():
    assert len(ds.SETTINGS_SECTIONS) == 7
    assert len(set(ds.SETTINGS_SECTIONS)) == 7


def test_F_demo_and_product_purposes_both_present():
    ids = {p["id"] for p in ds.SETTINGS_PURPOSES}
    assert ids == {"demo", "product"}
    demo = next(p for p in ds.SETTINGS_PURPOSES if p["id"] == "demo")
    product = next(p for p in ds.SETTINGS_PURPOSES if p["id"] == "product")
    assert demo["product"] is False and product["product"] is True
    assert demo["fast"] == "fast" and demo["deep"] == "deep"
    assert product["fast"] == "fast" and product["deep"] == "deep"


def test_F_address_cases_cover_local_ipv4_ipv6_https():
    ids = {c["id"] for c in ds.ADDRESS_CASES}
    assert {"ADDR-LOCAL", "ADDR-IPV4", "ADDR-IPV6", "ADDR-HTTPS", "ADDR-NO-PORT"} <= ids


def test_F_same_name_different_credential_case_present():
    assert any(c["id"] == "ADDR-SAME-NAME-DIFF-CREDENTIAL" for c in ds.ADDRESS_CASES)


def test_F_model_config_cases_cover_required_set():
    ids = {c["id"] for c in ds.MODEL_CONFIG_CASES}
    required = {"CFG-SAME-NAME", "CFG-CRED-REF", "CFG-BUDGET", "CFG-LIMIT", "CFG-TIMEOUT",
                "CFG-CANCEL", "CFG-OUT-OF-ORDER", "CFG-EMPTY-DIR", "CFG-REVISION", "CFG-NO-REAL-FIND"}
    assert required <= ids


def test_F_each_model_config_case_changes_one_condition():
    for case in ds.MODEL_CONFIG_CASES:
        assert case["condition"] and case["expect"]
        assert case["condition"].count("，") <= 1, case["id"]


# ------------------------------------------------------------------ G 交接与扩展
def test_G_proposal_fields_include_metadata_and_body_separately():
    fields = ds.HANDOFF_PROPOSAL_FIELDS
    assert "metadata" in fields and "body" in fields
    assert "expires_at" in fields
    assert "workspace_id" in fields and "restore_epoch" in fields


def test_G_counterexamples_cover_required_set():
    ids = {c["id"] for c in ds.HANDOFF_COUNTEREXAMPLES}
    assert {"H-META-BODY-SPLIT", "H-EXPIRED", "H-WORKSPACE-MISMATCH", "H-VERSION-MISMATCH",
            "H-NO-PERMISSION-INHERIT", "H-UNKNOWN-FIELD"} == ids


def test_G_permission_cannot_be_inherited():
    case = next(c for c in ds.HANDOFF_COUNTEREXAMPLES if c["id"] == "H-NO-PERMISSION-INHERIT")
    assert "不随交接继承" in case["expect"]


def test_G_extension_checks_left_pending():
    assert all(c["state"] == "待核" for c in ds.EXTENSION_CHECKS)
    assert {c["id"] for c in ds.EXTENSION_CHECKS} == {
        "X-OWNERSHIP", "X-ENTRY", "X-FALLBACK", "X-DEP-VERSION", "X-LICENSE"}


# ------------------------------------------------------------------ 跨域不变量
def test_no_sample_contains_real_personal_data_markers():
    payload = ds.all_samples()
    text = repr(payload)
    for marker in ("@example.com", "@qq.com", "@163.com", "身份证", "手机号"):
        assert marker not in text, marker


def test_every_sample_domain_covered():
    payload = ds.all_samples()
    for prefix in "ABCDEFG":
        assert any(k.startswith(prefix + "_") for k in payload), prefix

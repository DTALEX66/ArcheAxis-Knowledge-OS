"""The 2026-12-27 interoperability overlay must stay 185-row complete and never overclaim.

It is a dated evidence overlay on the frozen compatibility matrix, not a replacement
for it.  These checks pin the baseline identities/counts, the one conservative
promotion (only the three declared B05 Obsidian directions), the future tier, and the
absence of any "185 complete"/"5/5" claim.
"""

from __future__ import annotations

import csv
import json
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MATRIX = ROOT / "docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json"
PLACEMENT = ROOT / "docs/current/AAOS-CAPABILITY-INTERFACE-PLACEMENT.json"
CSV_PATH = ROOT / "docs/current/AAOS-INTEROP-STATUS-20261227.csv"
DOC_PATH = ROOT / "docs/current/AAOS-INTEROP-STATUS-20261227.md"

CURRENT_ROWS = {
    ("obsidian", "external_aaos_external"),
    ("obsidian", "aaos_external_aaos"),
    ("obsidian", "incremental_sync"),
}
EXPECTED_LEVELS = {
    "CURRENT_REAL_CORE_ROUNDTRIP": 3,
    "PARTIAL_HISTORICAL": 101,
    "NOT_EXECUTED": 81,
}
COLUMNS = [
    "platform",
    "platform_name",
    "source_tier",
    "direction",
    "direction_label",
    "baseline_status",
    "current_evidence_level",
    "evidence_boundary",
    "verified_this_round",
    "source",
]


def _matrix() -> dict:
    return json.loads(MATRIX.read_text(encoding="utf-8"))


def _rows() -> list[dict[str, str]]:
    with CSV_PATH.open(encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def test_matrix_baseline_is_preserved_and_not_overwritten() -> None:
    matrix = _matrix()
    assert matrix["observed_on"] == "2026-10-22"
    assert matrix["directions"] == [
        "import",
        "export",
        "external_aaos_external",
        "aaos_external_aaos",
        "incremental_sync",
    ]
    assert len(matrix["platforms"]) == 37
    states = Counter(
        platform["direction_results"][direction]["state"]
        for platform in matrix["platforms"]
        for direction in matrix["directions"]
    )
    assert states == {"PARTIAL": 104, "NOT_EXECUTED": 81}
    assert "PASS" not in states
    assert {p["overall_parity"] for p in matrix["platforms"]} == {"PARTIAL"}
    assert {p["feature_inventory_status"] for p in matrix["platforms"]} == {"PARTIAL_DOCUMENTED"}
    assert matrix["inventory_complete"] is False
    assert matrix["all_personal_features_compatible"] is False
    assert not any(
        platform["overall_parity"] == "PASS" for platform in matrix["platforms"]
    )


def test_csv_has_exactly_185_unique_direction_rows() -> None:
    matrix = _matrix()
    rows = _rows()
    assert list(rows[0]) == COLUMNS
    assert len(rows) == 185 == 37 * 5
    expected = {
        (platform["platform_key"], direction)
        for platform in matrix["platforms"]
        for direction in matrix["directions"]
    }
    actual = [(row["platform"], row["direction"]) for row in rows]
    assert len(set(actual)) == 185
    assert set(actual) == expected


def test_baseline_columns_match_matrix_and_placement() -> None:
    matrix = _matrix()
    placement = json.loads(PLACEMENT.read_text(encoding="utf-8"))
    entries = {
        e["id"]: e for e in placement["entries"] if e.get("compatibilityDirection")
    }
    assert len(entries) == 185
    platforms = {p["platform_key"]: p for p in matrix["platforms"]}
    tiers = {
        m["platform_key"]: m["v3_source_plan"]["tier"]
        for m in matrix["source_identity_mapping"]
    }
    for row in _rows():
        key, direction = row["platform"], row["direction"]
        platform = platforms[key]
        assert row["platform_name"] == platform["name"]
        assert row["baseline_status"] == platform["direction_results"][direction]["state"]
        assert row["source_tier"] == tiers[key]
        entry = entries[f"{key}/{direction}"]
        assert row["direction_label"] == entry["label"]
        assert entry["entryState"] == row["baseline_status"]
        assert f"/{key}/" in row["source"] or f"{key}/" in row["source"]
        assert f"platforms/{key}/direction_results/{direction}" in row["source"]
        assert row["evidence_boundary"].strip()


def test_current_evidence_level_counts_are_honest() -> None:
    rows = _rows()
    levels = Counter(row["current_evidence_level"] for row in rows)
    assert dict(levels) == EXPECTED_LEVELS
    assert "PASS" not in levels
    current = {(row["platform"], row["direction"]) for row in rows
               if row["current_evidence_level"] == "CURRENT_REAL_CORE_ROUNDTRIP"}
    assert current == CURRENT_ROWS
    verified = {(row["platform"], row["direction"]) for row in rows
                if row["verified_this_round"] == "yes"}
    assert verified == CURRENT_ROWS
    assert {row["verified_this_round"] for row in rows} == {"yes", "no"}
    # Baseline PARTIAL minus the 3 promoted rows; NOT_EXECUTED is untouched.
    baseline = Counter(row["baseline_status"] for row in rows)
    assert baseline == {"PARTIAL": 104, "NOT_EXECUTED": 81}
    historical = [row for row in rows
                  if row["current_evidence_level"] == "PARTIAL_HISTORICAL"]
    assert all(row["baseline_status"] == "PARTIAL" for row in historical)
    not_executed = [row for row in rows
                    if row["current_evidence_level"] == "NOT_EXECUTED"]
    assert all(row["baseline_status"] == "NOT_EXECUTED" for row in not_executed)


def test_only_obsidian_three_declared_directions_are_current() -> None:
    rows = _rows()
    for row in rows:
        pair = (row["platform"], row["direction"])
        current = row["current_evidence_level"] == "CURRENT_REAL_CORE_ROUNDTRIP"
        assert current is (pair in CURRENT_ROWS)
        if current:
            # The receipt's declared direction list is the authority for these 3;
            # import/export operations are not promoted.
            assert "b05-obsidian" in row["source"]
            assert "219/219" in row["source"]
            assert "未启动" in row["evidence_boundary"]
            assert "合成" in row["evidence_boundary"]
            assert "非 PASS" in row["evidence_boundary"]
            assert "Obsidian 应用" in row["evidence_boundary"]
        else:
            assert "未启动" not in row["evidence_boundary"]
    obsidian_levels = Counter(
        row["current_evidence_level"] for row in rows if row["platform"] == "obsidian"
    )
    assert obsidian_levels == {
        "CURRENT_REAL_CORE_ROUNDTRIP": 3,
        "PARTIAL_HISTORICAL": 2,
    }
    for direction in ("import", "export"):
        row = next(r for r in rows
                   if r["platform"] == "obsidian" and r["direction"] == direction)
        assert row["current_evidence_level"] == "PARTIAL_HISTORICAL"
        assert row["verified_this_round"] == "no"
    # No other platform has current evidence.
    assert {row["platform"] for row in rows
            if row["current_evidence_level"] == "CURRENT_REAL_CORE_ROUNDTRIP"} == {"obsidian"}


def test_historical_rows_are_explicitly_not_reverified() -> None:
    for row in _rows():
        level = row["current_evidence_level"]
        if level == "PARTIAL_HISTORICAL":
            assert "未在 31defbdf 复验" in row["evidence_boundary"]
            assert "历史边界：" in row["evidence_boundary"]
            assert row["verified_this_round"] == "no"
        elif level == "NOT_EXECUTED":
            assert "基线 NOT_EXECUTED" in row["evidence_boundary"]
            assert "未执行不代表已支持或不可行" in row["evidence_boundary"]
            assert row["verified_this_round"] == "no"


def test_future_direction_tier_stays_in_185_and_unverified() -> None:
    rows = _rows()
    future = [row for row in rows if row["source_tier"] == "未来方向"]
    assert len(future) == 20
    assert {row["platform"] for row in future} == {
        "tana", "capacities", "remnote", "roam"
    }
    levels = Counter(row["current_evidence_level"] for row in future)
    assert levels == {"PARTIAL_HISTORICAL": 8, "NOT_EXECUTED": 12}
    assert all(row["verified_this_round"] == "no" for row in future)
    assert all("未来方向层（仍计入185）" in row["evidence_boundary"] for row in future)
    # Tier cross-cut covers all 185 exactly once.
    tier_counts = Counter(row["source_tier"] for row in rows)
    assert tier_counts == {
        "核心闭环": 15, "可选扩展": 125, "默认配套能力": 25, "未来方向": 20
    }


def test_markdown_states_counts_boundaries_and_does_not_overclaim() -> None:
    text = DOC_PATH.read_text(encoding="utf-8")
    # Counts appear exactly as the measured overlay counts.
    assert "| `CURRENT_REAL_CORE_ROUNDTRIP` | **3** |" in text
    assert "| `PARTIAL_HISTORICAL` | **101** |" in text
    assert "| `NOT_EXECUTED` | **81** |" in text
    assert "| **合计** | **185** |" in text
    assert "0 个平台五方向全 PASS" in text
    assert "**0 条 `PASS`，0 个平台五方向全 PASS**" in text
    assert "219/219" in text
    assert "Obsidian 桌面/官方 CLI 应用**未启动**" in text
    assert "不是 Obsidian 原生应用验收" in text
    assert "不得据此说 Obsidian 5/5" in text
    assert "101 条历史未复验 + 81 条未执行" in text
    assert "本 overlay 的 3 条当前证据**不回写**进矩阵" in text
    assert "AAOS-INTEROP-STATUS-20261227.csv" in text
    assert (DOC_PATH.parent / "AAOS-INTEROP-STATUS-20261227.csv").is_file()

    # Positive overclaim phrases must not appear anywhere.
    for phrase in (
        "185 全部完成",
        "185 条全部完成",
        "185 方向全部通过",
        "全平台 5/5",
        "所有平台全部通过",
        "185 已完成",
    ):
        assert phrase not in text, phrase

    # Any line mentioning "5/5" or "全部完成" must carry a negation, because the only
    # legitimate mentions are "not 5/5" / "not complete".
    negations = ("不", "未", "非", "除", "没有", "无", "0")
    for number, line in enumerate(text.splitlines(), 1):
        if re.search(r"5\s*/\s*5|全部完成|全完成", line):
            assert any(word in line for word in negations), (number, line)

    # No evidence level is a pass, and no row-level "PASS" claim sneaks in.
    assert "`PASS` 行数 0" in text

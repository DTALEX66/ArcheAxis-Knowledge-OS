"""Self-checks for the offline command audit tool.

The corpus here is a tiny synthetic tree written by hand, so every expected
finding is provable by reading the fixture below.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts" / "maintenance"))

from minimax_flash.audit_operations import (  # noqa: E402
    MemoryIndex,
    audit_commands,
    find_hits,
    read_table,
)


CORPUS = {
    "packages/contracts/v1/core-command.schema.json": json.dumps({
        "properties": {
            "operation": {"type": "string", "enum": ["system_version", "character_memory_get"]}
        }
    }),
    "frontend/src/api/generated/core-contract.ts":
        'export type CoreOperation = "system_version" | "character_memory_get";\n',
    "frontend/src/api/core.ts":
        'const responseSchemas = { character_memory_get: "CharacterProfile" };\n',
    "frontend/src/api/characterMemory.ts":
        'export async function characterMemoryGet() { return coreCommand("character_memory_get"); }\n',
    "frontend/src/components/CharacterMemoryPanel.tsx":
        'import { characterMemoryGet } from "../api/characterMemory"; // character_memory_get\n',
    "frontend/src/__tests__/CharacterMemoryBridge.test.ts":
        'it("character_memory_get", () => {});\n',
    "src-tauri/src/core_bridge.rs":
        "enum CoreOperation {\n"
        "    CharacterMemoryGet,\n"
        "}\n"
        "match op {\n"
        '    CharacterMemoryGet => "/api/v1/character-memory",\n'
        "}\n",
    "crates/archeaxis-api/src/lib.rs":
        "fn dispatch(op: CoreOperation) {\n"
        "    match op {\n"
        "        CoreOperation::CharacterMemoryGet => handler(),\n"
        "    }\n"
        "}\n",
    "frontend/src/api/unrelated.ts": "export const unrelated = 1;\n",
}


def row(operation, variant, ts_flag="是", api_hit="frontend/src/api/characterMemory.ts:1",
        consumer_hit="frontend/src/components/CharacterMemoryPanel.tsx:1"):
    return {
        "操作名": operation,
        "TS CoreOperation": ts_flag,
        "Rust Operation": variant,
        "core_bridge.rs 枚举行": "2",
        "前端非 api 文件静态字符串命中（不代表调用已到达）": consumer_hit,
        "api 适配层字符串命中": api_hit,
        "判读": "核适配器和动态入口",
    }


def test_normal_row_is_traced_across_layers():
    index = MemoryIndex(CORPUS)
    report = audit_commands([row("character_memory_get", "CharacterMemoryGet")], index)
    record = report["records"][0]
    assert record["issues"] == []
    assert record["ts_response_type"] == "CharacterProfile"
    assert "frontend/src/api/characterMemory.ts" in record["adapter_files"]
    assert "frontend/src/components/CharacterMemoryPanel.tsx" in record["consumer_files"]
    assert "frontend/src/__tests__/CharacterMemoryBridge.test.ts" in record["test_files"]
    assert "src-tauri/src/core_bridge.rs" in record["rust_dispatch_files"]


def test_missing_item_is_reported():
    index = MemoryIndex(CORPUS)
    report = audit_commands([row("not_a_real_operation", "NotARealOperation")], index)
    issues = report["records"][0]["issues"]
    assert "OPERATION_NOT_FOUND_IN_TREE" in issues
    assert "NOT_IN_V1_SCHEMA" in issues
    assert "RUST_VARIANT_MISSING" in issues


def test_duplicate_id_is_reported():
    index = MemoryIndex(CORPUS)
    report = audit_commands(
        [row("character_memory_get", "CharacterMemoryGet"), row("character_memory_get", "CharacterMemoryGet")],
        index,
    )
    assert "DUPLICATE_ID" in report["records"][1]["issues"]
    assert report["records"][1]["duplicate_rows"] == [1, 2]


def test_wrong_direction_v2_operation_inside_v1_is_reported():
    index = MemoryIndex(CORPUS)
    report = audit_commands([row("character_memory_get", "CharacterMemoryGet", ts_flag="否")], index)
    issues = report["records"][0]["issues"]
    assert "V2_OPERATION_PRESENT_IN_V1" in issues
    assert "V2_OPERATION_PRESENT_IN_TS_UNION" in issues


def test_cited_position_that_does_not_contain_the_operation_is_reported():
    index = MemoryIndex(CORPUS)
    bad = row("character_memory_get", "CharacterMemoryGet", api_hit="frontend/src/api/unrelated.ts:1")
    report = audit_commands([bad], index)
    assert "CITATION_LINE_MISMATCH" in report["records"][0]["issues"]


def test_abnormal_unicode_identifier_is_reported():
    index = MemoryIndex(CORPUS)
    report = audit_commands([row("character_memory_get\u202e", "CharacterMemoryGet")], index)
    issues = report["records"][0]["issues"]
    assert "BIDI_CONTROL" in issues
    assert "NON_ASCII" in issues


def test_cited_path_leaving_the_root_is_reported():
    index = MemoryIndex(CORPUS)
    bad = row("character_memory_get", "CharacterMemoryGet", api_hit="../../secrets/api.ts:1")
    report = audit_commands([bad], index)
    assert "CITATION_PATH_ESCAPE" in report["records"][0]["issues"]


def test_cited_line_outside_the_file_is_reported():
    index = MemoryIndex(CORPUS)
    bad = row("character_memory_get", "CharacterMemoryGet", api_hit="frontend/src/api/characterMemory.ts:99")
    report = audit_commands([bad], index)
    assert "CITATION_LINE_OUT_OF_RANGE" in report["records"][0]["issues"]


def test_stale_line_inside_a_consumer_file_is_reported_as_unconfirmed():
    corpus = dict(CORPUS)
    corpus["frontend/src/components/StaleConsumer.tsx"] = (
        "const title = \"panel\";\n" * 7 + 'const op = "character_memory_get";\n'
    )
    index = MemoryIndex(corpus)
    bad = row("character_memory_get", "CharacterMemoryGet",
              consumer_hit="frontend/src/components/StaleConsumer.tsx:1")
    report = audit_commands([bad], index)
    assert "CITATION_LINE_UNCONFIRMED" in report["records"][0]["issues"]


def test_hit_search_respects_identifier_boundaries():
    hits = find_hits(CORPUS, ["character_memory_get"])
    paths = {hit["path"] for hit in hits["character_memory_get"]}
    assert "frontend/src/api/characterMemory.ts" in paths
    assert all(hit["line"] >= 1 for hit in hits["character_memory_get"])


def test_table_reader_accepts_bom_and_returns_rows(tmp_path):
    table = tmp_path / "table.csv"
    table.write_text("\ufeff操作名,id\ncharacter_memory_get,1\n", encoding="utf-8")
    rows = read_table(table)
    assert rows[0]["操作名"] == "character_memory_get"

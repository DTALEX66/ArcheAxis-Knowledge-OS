"""Self-checks for the offline command audit tool.

The corpus here is a tiny synthetic tree written by hand, so every expected
finding is provable by reading the fixture below.
"""

from __future__ import annotations

import json

import pytest

from scripts.maintenance.minimax_flash.audit_operations import (
    FileIndex,
    TAURI_CORE_BRIDGE,
    TS_UI_HOST_CONTRACT,
    V2_UI_HOST_SCHEMA,
    MemoryIndex,
    audit_commands,
    check_citations,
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
        'import { characterMemoryGet } from "../api/characterMemory";\n'
        'export function read() { return characterMemoryGet(); }\n',
    "frontend/src/__tests__/CharacterMemoryBridge.test.ts":
        'it("character_memory_get", () => {});\n',
    "src-tauri/src/core_bridge.rs":
        "pub enum Operation {\n"
        "    CharacterMemoryGet,\n"
        "}\n"
        "fn route(op: Operation) {\n"
        "  match op {\n"
        '    CharacterMemoryGet => "/api/v1/character-memory",\n'
        "  }\n"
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
        consumer_hit=""):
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
    assert record["consumer_files"] == ["frontend/src/components/CharacterMemoryPanel.tsx"]
    assert record["consumer_calls"][0]["line"] == 2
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
    corpus = {**CORPUS, "other.ts": "character_memory_get_more\nmy_character_memory_get"}
    hits = find_hits(corpus, ["character_memory_get"])
    paths = {hit["path"] for hit in hits["character_memory_get"]}
    assert "other.ts" not in paths
    assert "frontend/src/api/characterMemory.ts" in paths
    assert all(hit["line"] >= 1 for hit in hits["character_memory_get"])


def test_table_reader_accepts_bom_and_returns_rows(tmp_path):
    table = tmp_path / "table.csv"
    table.write_text("\ufeff操作名,id\ncharacter_memory_get,1\n", encoding="utf-8")
    rows = read_table(table)
    assert rows[0]["操作名"] == "character_memory_get"


def test_file_index_reads_only_registered_sources(tmp_path):
    root = tmp_path / "repo"
    accepted = root / "frontend/src/api/source.ts"
    accepted.parent.mkdir(parents=True)
    accepted.write_text("export const sample = 1", encoding="utf-8")
    ignored = root / "frontend/src/build/other.ts"
    ignored.parent.mkdir()
    ignored.write_text("ignored", encoding="utf-8")
    (root / "private.txt").write_text("ignored", encoding="utf-8")
    index = FileIndex(root)
    assert set(index.corpus) == {"frontend/src/api/source.ts"}
    for path in ("../other", "/absolute", r"C:\outside", "private.txt", "frontend/src/build/other.ts"):
        assert index.resolve(path)[0] is None
    with pytest.raises(ValueError):
        FileIndex(root, roots=("..",))


def test_report_flags_omitted_operations_and_does_not_conflate_enum_and_dispatch():
    corpus = {**CORPUS, TAURI_CORE_BRIDGE: "pub enum Operation {\n    CharacterMemoryGet,\n}\n"}
    report = audit_commands([row("character_memory_get", "CharacterMemoryGet")], MemoryIndex(corpus))
    assert report["scope"] == "STATIC_ONLY"
    assert report["missing_operations"] == ["system_version"]
    assert report["records"][0]["rust_dispatch_files"] == []
    assert "RUST_ROUTE_UNCONFIRMED" in report["records"][0]["issues"]


def test_variant_exists_but_is_bound_to_another_operation():
    report = audit_commands([row("system_version", "CharacterMemoryGet")], MemoryIndex(CORPUS))
    assert "RUST_OPERATION_MISMATCH" in report["records"][0]["issues"]


def test_only_the_operation_enum_and_expected_serde_direction_count():
    corpus = {
        **CORPUS,
        TAURI_CORE_BRIDGE: "enum Other {\n    CharacterMemoryGet,\n}\n"
        "pub enum Operation {\n    #[serde(skip)]\n    WorkspaceRestorePreview,\n}\n",
    }
    rows = [row("character_memory_get", "CharacterMemoryGet"),
            row("workspace_restore_preview", "WorkspaceRestorePreview", "是")]
    records = audit_commands(rows, MemoryIndex(corpus))["records"]
    assert "RUST_VARIANT_MISSING" in records[0]["issues"]
    assert "RUST_SERDE_DIRECTION_MISMATCH" in records[1]["issues"]
    assert "RUST_ENUM_LINE_MISMATCH" in records[1]["issues"]


def test_only_matching_non_null_v2_ports_are_mapped_once():
    schema = {"memory.read": "character_memory_get", "memory.forget": None, "v.read": "system_version"}
    generated = {**schema, "v.read": "character_memory_get"}
    corpus = {
        **CORPUS,
        V2_UI_HOST_SCHEMA: json.dumps({"x-operations": schema, "description": "character_memory_get"}),
        TS_UI_HOST_CONTRACT: "export const UI_HOST_MAPPING = " + json.dumps(generated) + " as const;",
    }
    report = audit_commands([row("character_memory_get", "CharacterMemoryGet")], MemoryIndex(corpus))
    assert report["host_mismatches"] == ["v.read"]
    assert report["records"][0]["ui_host_keys"] == ["memory.read"]


def test_import_and_comment_are_not_calls():
    corpus = dict(CORPUS)
    corpus["frontend/src/components/CharacterMemoryPanel.tsx"] = (
        'import { characterMemoryGet } from "../api/characterMemory";\n'
        '// characterMemoryGet()\n'
    )
    report = audit_commands([row("character_memory_get", "CharacterMemoryGet")], MemoryIndex(corpus))
    assert not report["records"][0]["consumer_files"]


def test_nearby_line_and_substring_do_not_validate_an_exact_citation():
    index = MemoryIndex({"source.ts": 'const a = "semantic_search";\nconst b = "search";\n'})
    assert check_citations(index, [("source.ts", 1)], ["search"]) == [
        {"citation": "source.ts:1", "issue": "LINE_MISMATCH"},
    ]
    assert check_citations(index, [("source.ts", 2)], ["search"]) == []

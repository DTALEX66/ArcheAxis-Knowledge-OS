"""Regression tests for backend capability reconciliation and A wiring handoff."""

from __future__ import annotations

import csv
import json
from pathlib import Path

import jsonschema
import pytest

from scripts.maintenance import generate_backend_reconciliation as gen

REPO = Path(__file__).resolve().parents[2]


@pytest.fixture(scope="module")
def handoff() -> dict:
    path = REPO / "docs/current/AAOS-BACKEND-A-WIRING-HANDOFF.json"
    return json.loads(path.read_text(encoding="utf-8"))


def test_native_commands_keep_all_caller_parameters_and_real_sources(handoff: dict):
    names, details = gen.load_native_tauri_commands()
    expected = {
        "application_close_request": [],
        "application_close_response": ["requestId", "dirty"],
        "backend_info": [],
        "chatgpt_account": ["request"],
        "enter_safe_mode": [],
        "exit_application": [],
        "model_credential_create": ["secret"],
        "model_credential_remove": ["reference"],
        "model_inventory_read": ["request"],
        "open_canvas_web_link": ["address"],
        "open_openmaic_html_preview": ["html"],
        "recovery_log_tail": [],
        "recovery_status": [],
        "restore_backup": ["name"],
        "retry_backend": [],
        "stop_xiaoqi_voice": ["id"],
        "ui_host_command": ["request"],
        "wait_for_core_exit": [],
        "workspace_restore_confirm": ["backupId", "expectedSha256"],
        "workspace_restore_preview": ["backupId", "expectedSha256"],
        "workspace_storage": ["view"],
        "xiaoqi_voice": ["id", "text"],
    }
    assert len(names) == len(set(names)) == len(expected) + 1
    assert set(details) == set(names) == set(expected) | {"core_command"}
    assert details["core_command"]["rust_arg_names"] == ["request"]
    assert details["chatgpt_account"]["source_file"] == "src-tauri/src/siwc_auth.rs"
    assert details["open_openmaic_html_preview"]["source_file"] == "src-tauri/src/openmaic_html_preview.rs"
    rows = handoff["native_dedicated_tauri_commands"]
    assert {row["command"]: row["invoke_args_camel_case"] for row in rows} == expected
    for row in rows:
        path = row["source_file"]
        assert path in handoff["source_binding"]["inputs"]
        assert "fn " + row["command"] + "(" in (REPO / path).read_text(encoding="utf-8")
        assert row["signature_args"] == details[row["command"]]["signature_args"]
        assert len(row["signature_args"]) == len(expected[row["command"]])


def test_capability_family_counts_are_derived_from_real_config(handoff: dict, tmp_path: Path, monkeypatch):
    cap_data = json.loads(gen.CAP_MAP.read_text(encoding="utf-8"))["capabilities"]
    counts = {}
    for item in cap_data:
        counts[item["state"]] = counts.get(item["state"], 0) + 1
    assert len(cap_data) == 16
    assert counts == {"core_native": 5, "worker_backed": 5, "not_implemented": 6}
    assert handoff["counts"]["capability_families_by_state"] == counts
    assert handoff["counts"]["capability_families_total"] == 16

    md = gen.MD_OUT.read_text(encoding="utf-8")
    assert "8 core_native、5 worker_backed、5 not_implemented" not in md
    assert "5 core_native / 5 worker_backed / 6 not_implemented" in md

    # Mutating config states changes the generated summary (no hidden hardcoded 5/5/6 either).
    mutated = json.loads(json.dumps(json.loads(gen.CAP_MAP.read_text(encoding="utf-8"))))
    flip_idx = next(i for i, c in enumerate(mutated["capabilities"]) if c["state"] == "not_implemented")
    mutated["capabilities"][flip_idx]["state"] = "core_native"
    fake_map = tmp_path / "cap.json"
    fake_map.write_text(json.dumps(mutated), encoding="utf-8")
    monkeypatch.setattr(gen, "CAP_MAP", fake_map)
    outputs = gen.build_outputs()
    hand_json = json.loads(outputs[gen.HANDOFF_JSON_OUT])
    assert hand_json["counts"]["capability_families_by_state"] != counts
    assert hand_json["counts"]["capability_families_by_state"]["core_native"] == 6
    assert hand_json["counts"]["capability_families_by_state"]["not_implemented"] == 5


def test_535_unique_ids_and_26_future_slots_inside_not_added(handoff: dict):
    rows = list(csv.DictReader(gen.CSV_OUT.open(encoding="utf-8-sig", newline="")))
    assert len(rows) == 535
    assert len({r["id"] for r in rows}) == 535
    counts = handoff["counts"]
    assert counts["authoritative_unique_ids"] == 535
    assert sum(counts["backend_state_counts_mutually_exclusive"].values()) == 535
    assert counts["backend_state_counts_mutually_exclusive"] == {
        gen.WIRE_READY: 235,
        gen.INTEROP_STATE: 185,
        gen.FAMILY_UNIMPL: 69,
        gen.FUTURE_STATE: 26,
        gen.RESEARCH_STATE: 20,
    }
    assert counts["future_slots_included_in_535_not_added"] == 26
    assert counts["future_slots_external_addition_allowed"] is False
    assert sum(counts["a_wiring_bucket_counts_mutually_exclusive"].values()) == 535
    assert list(counts["a_wiring_bucket_counts_mutually_exclusive"].values()) == [235, 185, 115]
    assert all(r["leaf_runtime_qualified"] == "false" for r in rows)
    assert counts["leaf_runtime_qualified_false_count"] == 535
    assert handoff["future_slots"]["count"] == 26 and handoff["future_slots"]["included_in_535"] is True
    assert set(handoff["future_slots"]["ids"]) <= {r["id"] for r in rows}


def test_business_contract_preserves_scope_evidence_and_original_library(handoff: dict):
    assert gen.library_of({"business_owner": "AI 库 / 任务与记录 / 资料库引用"}) == "ai"
    assert gen.library_of({"business_owner": "设置 / 隐私与权限 / AI库"}) == "cross-library"
    with gen.PLACEMENT.open(encoding="utf-8-sig", newline="") as stream:
        rows = {row["id"]: row for row in csv.DictReader(stream)}
    with gen.HISTORICAL_CONTRACT.open(encoding="utf-8-sig", newline="") as stream:
        previous = {row["id"]: row for row in csv.DictReader(stream)}
    mapping = handoff["capability_mapping"]
    assert len(mapping) == len(rows) == len(previous) == 535
    assert sum(row["business_library"] == "ai" for row in mapping) == 36
    assert sum(row["registered_page"] in {"P13", "P14", "P22"} for row in mapping) == 37
    assert next(row for row in mapping if row["id"] == "CAP-0070#9")["business_library"] == "research"
    assert sum(row["page_interface_ready"] for row in mapping) == 235
    for cap in mapping:
        row = rows[cap["id"]]
        prior = previous[cap["id"]]
        assert cap["registered_page"] == prior["landing_page"]
        assert cap["business_contract"] == {field: row[field] for field in gen.POSITION_FIELDS}
        expected = {"资料库": "materials", "研究库": "research", "学习库": "learning", "AI库": "ai"}
        assert cap["business_library"] == expected.get(row["l1"], "cross-library")
        assert cap["historical_evidence"] == {
            "status": prior["status"], "scope": prior["evidence_scope"],
            "runs": prior["evidence_runs"].split(";") if prior["evidence_runs"] else [],
        }
        assert cap["callable_as_capability"] is False


def test_personal_resources_are_owned_by_p23_with_read_only_consumer_context(handoff: dict):
    pages = {page["page_id"]: page for page in handoff["ui_pages_p01_to_p23"]}
    resources = handoff["resource_index_contract"]
    assert resources["primary_page"] == "23"
    assert resources["fixed_pin"] == ["kind", "id", "revision"]
    assert pages["23"]["landing_capability_count"] == 0
    assert set(pages["23"]["page_wired_core_operations"]) == {
        "personal_resources_query", "personal_resources_preview", "personal_resources_organize", "ui_state_read"
    }
    for pid in ("02", "16", "22"):
        assert set(pages[pid]["shared_context_operations"]) == {"personal_resources_query", "ui_state_read"}
        assert all(not name.startswith("personal_resources_") for name in pages[pid]["page_wired_core_operations"])
    assert handoff["counts"]["landing_P16_rows_with_personal_resources_page_commands"] == 0
    assert all((REPO / path).is_file() for path in resources["evidence"])


def test_p23_index_library_and_object_destination_are_independent(handoff: dict):
    resources = handoff["resource_index_contract"]
    entries = resources["cross_library_objects"]
    assert {row["library"] for row in entries} == {"research"}
    assert len(entries) == 5
    assert {(r["pin_kind"], r["category"], r["page"], r["page_business_library"], r["access"])
            for r in entries} == {
        ("document", "graph", "04", "learning", "fixed-document"),
        ("document", "canvas", "21", "learning", "fixed-document"),
        ("document", "canvas", "03", "materials", "fixed-document"),
        ("check", "check", "03", "materials", "related-document"),
        ("canvas", "canvas", "21", "learning", "page-only"),
    }
    assert all(row["source"] in handoff["source_binding"]["inputs"] for row in entries)
    primary = [dict(item) for item in handoff["primary_navigation_seven_entries"]]
    # Simulate an unregistered change of page owner without touching sources.
    for item in primary:
        if item["label"] == "学习库":
            item["label"] = "资料库"
    with pytest.raises(ValueError, match="Review cross-library resource"):
        gen.cross_library_objects(primary)


def test_p19_local_settings_and_shared_diagnostics_have_only_page_level_readiness(handoff: dict):
    rows = {row["id"]: row for row in handoff["capability_mapping"]}
    local = {"CAP-0120#7", "CAP-0120#2", "CAP-0120#4"}
    shared = {"CAP-0020#17", "CAP-0120#1", "CAP-0120#3"}
    assert {key for key, row in rows.items() if "panel_binding" in row} == local | shared
    assert set(rows["UI-19"]["landing_page_wired_commands"]) == {
        "model_configuration_get", "model_configuration_put", "model_configuration_probe",
        "model_configuration_probe_cancel", "workspace_backup", "workspace_backups",
    }
    for key in local | shared:
        row = rows[key]
        panel = row["panel_binding"]
        assert panel["mode"] == ("local-preferences" if key in local else "shared-diagnostics")
        assert panel["page_context_id"] == "UI-19" and row["page_interface_ready"]
        assert panel["panel_core_commands"] == row["landing_page_wired_commands"] == []
        assert not row["callable_as_capability"] and not row["leaf_runtime_qualified"]
        assert any(path.endswith("ThemeProvider.tsx" if key in local else "DiagnosticConsole.tsx")
                   for path in panel["files"])


def test_p23_fixed_record_summaries_and_learning_documents_use_only_read_operations(handoff: dict):
    pages = {page["page_id"]: page for page in handoff["ui_pages_p01_to_p23"]}
    resources = handoff["resource_index_contract"]
    summaries = resources["shared_record_summaries"]
    assert {pid: row["category"] for pid, row in summaries.items()} == {
        "05": "experiment", "06": "activity", "13": "authorization",
    }
    for pid, row in summaries.items():
        assert row["operations"] == pages[pid]["shared_context_operations"] == ["personal_resources_preview"]
        assert "frontend/src/spaces/FixedRecordSummary.tsx" in row["files"]
        assert set(row["files"]) <= set(pages[pid]["host_evidence_files"])
    readers = resources["learning_documents"]
    assert {category: (doc["page"], doc["operations"]) for category, doc in readers.items()} == {
        "question": ("06", ["learning_deeptutor_question_view"]),
        "plan": ("06", ["document_version"]),
        "outline": ("07", ["document_get", "document_version"]),
    }
    for doc in readers.values():
        page = pages[doc["page"]]
        assert doc["fixed_document"] == ["document_id", "version", "content_sha256"]
        assert "frontend/src/spaces/LearningDocumentDialog.tsx" in doc["files"]
        assert set(doc["files"]) <= set(page["host_evidence_files"])
        assert set(doc["operations"]) <= set(page["page_wired_core_operations"])
    assert all(not op.startswith("personal_resources_") for pid, page in pages.items() if pid != "23"
               for op in page["page_wired_core_operations"])
    assert all(not op.startswith("personal_resources_") for row in handoff["capability_mapping"]
               for op in row["landing_page_wired_commands"])


def test_navigation_separates_the_handoff_dialog_from_the_settings_group(handoff: dict):
    primary = handoff["primary_navigation_seven_entries"]
    assert [n["label"] for n in primary] == ["工作台", "我的资源", "资料库", "学习库", "研究库", "AI库", "协作"]
    assert [n["page_id"] for n in primary] == ["01", "23", "02", "06", "05", "13", None]
    assert primary[-1]["global_tool"] == "GLOBAL-COLLAB" and not primary[-1]["page_ids"]
    settings, = handoff["independent_tool_entries"]
    assert (settings["label"], settings["page_id"]) == ("设置", "19")
    assert set(settings["page_ids"]) == {"15", "17", "18", "19"}
    pages = handoff["ui_pages_p01_to_p23"]
    assert len(pages) == 23
    assert {p["page_id"] for p in pages if p["is_primary_nav_target"]} == {n["page_id"] for n in primary[:-1]}
    assert {p["page_id"] for p in pages if p["primary_nav_label"] is None} == set(settings["page_ids"])


def test_interop_185_join_overlay_without_claiming_pass(handoff: dict):
    caps = [c for c in handoff["capability_mapping"] if c["source"] == "兼容方向"]
    assert len(caps) == 185 and len({c["id"] for c in caps}) == 185
    assert all(c["a_wiring_class"] == gen.BUCKET_WIRE for c in caps)
    assert all(c["callable_as_capability"] is False for c in caps)
    levels: dict[str, int] = {}
    for c in caps:
        lv = c["interop_evidence"]["current_evidence_level"]
        levels[lv] = levels.get(lv, 0) + 1
    assert levels == {"PARTIAL_HISTORICAL": 101, "NOT_EXECUTED": 81, "CURRENT_REAL_CORE_ROUNDTRIP": 3}
    reserved = [c for c in handoff["capability_mapping"] if c["a_wiring_class"] == gen.BUCKET_RESERVED]
    assert len(reserved) == 115
    assert all(c["callable_as_capability"] is False for c in reserved)
    ready = [c for c in handoff["capability_mapping"] if c["a_wiring_class"] == gen.BUCKET_READY]
    assert len(ready) == 235
    assert all(c["leaf_runtime_qualified"] is False for c in ready)


def test_all_schema_routes_exact_method_path_and_bridge_checks(handoff: dict):
    ops = handoff["operations"]
    canonical = [k for k, v in ops.items() if v["in_core_operation_schema"]]
    schema = json.loads(gen.SCHEMA.read_text(encoding="utf-8"))["properties"]["operation"]["enum"]
    assert len(schema) == len(set(schema)) == len(canonical)
    assert set(canonical) == set(schema)
    assert set(ops) == set(schema) | {"workspace_restore_preview"}
    assert handoff["counts"]["canonical_core_operations"] == len(schema)
    assert handoff["counts"]["bridge_enum_operations"] == len(ops) == len(schema) + 1
    assert ops["workspace_restore_preview"]["in_core_operation_schema"] is False

    expected_samples = {
        "material_review_read": ("POST", "/api/v1/material-reviews/read"),
        "material_review_record": ("POST", "/api/v1/material-reviews/record"),
        "layout_write": ("PUT", "/api/v1/workspace/layout"),
        "layout_recover": ("POST", "/api/v1/workspace/layout/recover"),
        "course_lesson_snapshot_read": ("POST", "/api/v1/courses/{course_id}/lesson-snapshot/read"),
        "course_lesson_snapshot_save": ("POST", "/api/v1/courses/{course_id}/lesson-snapshot"),
        "learning_provider_answer_draft_read": (
            "GET", "/api/v1/learning/provider-activities/{activity_id}/attempts/{attempt_id}/answer-draft",
        ),
        "learning_provider_answer_draft_write": (
            "PUT", "/api/v1/learning/provider-activities/{activity_id}/attempts/{attempt_id}/answer-draft",
        ),
        "operation_failure_log_read": ("POST", "/api/v1/workspace/operation-failures/read"),
        "operation_failure_log_clear": ("POST", "/api/v1/workspace/operation-failures/clear"),
        "capability_template_read": ("GET", "/api/v1/capabilities/template.T3"),
        "ui_state_write": ("PUT", "/api/v1/workspace/ui-state"),
        "ui_state_recover": ("POST", "/api/v1/workspace/ui-state/recover"),
        "personal_resources_organize": ("POST", "/api/v1/personal-resources/organize"),
        "job_execute": ("POST", "/api/v1/jobs/{job_id}/executions"),
        "workspace_restore_preview": ("POST", "/api/v2/workspace/restore/preview"),
        "model_configuration_probe": ("POST", "/api/v1/model-configuration/probe"),
        "model_configuration_probe_cancel": ("POST", "/api/v1/model-configuration/probe/cancel"),
    }
    for op, (method, path) in expected_samples.items():
        assert (ops[op]["method"], ops[op]["path"]) == (method, path), op

    for op, rec in ops.items():
        assert rec["matched_rust_routes"], f"{op} has no verified Rust route"
        assert set(rec["path_params"]) <= set(rec["top_level_keys"])
        if rec["body_only_strict"]:
            assert rec["body_required"] is True
            assert rec["top_level_keys"] == ["body"]
        if rec["body_required"]:
            assert "body" in rec["top_level_keys"]
        else:
            assert "body" not in rec["top_level_keys"]
        if rec["body_required"] and "payload" in rec["call_example"]:
            assert "body" in rec["call_example"]["payload"]

    for key in ("model_provider_resolve", "public_research_search", "public_research_egress_grant"):
        assert ops[key]["body_only_strict"] is True
    assert ops["personal_resources_query"]["body_only_strict"] is True
    assert ops["ui_state_write"]["body_only_strict"] is True
    assert ops["ui_state_read"]["top_level_keys"] == []


def test_provider_operations_and_unasserted_response_list(handoff: dict):
    ops = handoff["operations"]
    openmaic = [k for k, v in ops.items() if v["provider_family"] == "openmaic"]
    deeptutor = [k for k, v in ops.items() if v["provider_family"] == "deeptutor"]
    assert len(openmaic) == 6 and len(deeptutor) == 8
    assert ops["course_openmaic_scene_generate"]["transport_timeout_seconds"] == 830
    assert ops["course_openmaic_scene_generate"]["method"] == "POST"
    assert ops["learning_deeptutor_question_turn_cancel"]["path"] == "/api/v1/learning/deeptutor/question-turn/cancel"

    unasserted = handoff["counts"]["canonical_operations_without_frontend_response_assertion"]
    expected_unasserted = [
        k for k, v in ops.items() if v["in_core_operation_schema"] and not v["response_validated_on_frontend"]
    ]
    assert unasserted == expected_unasserted
    canonical = {k for k, v in ops.items() if v["in_core_operation_schema"]}
    asserted = canonical & (set(gen.load_response_schemas()) | set(gen.SPECIAL_RESPONSE_ASSERTIONS))
    assert set(unasserted) == canonical - asserted
    assert handoff["counts"]["operations_with_frontend_response_assertion"] == len(asserted)
    assert {"model_configuration_probe", "model_configuration_probe_cancel"} <= asserted


def test_model_probe_exact_envelope_budget_v2_schema_and_scoped_p19_mount(handoff: dict):
    schema = json.loads(gen.MODEL_CONFIG_SCHEMA.read_text(encoding="utf-8"))
    ops = handoff["operations"]
    for op, request, receipt, path, timeout, reply_limit in (
        ("model_configuration_probe", "ModelProbeRequest", "ModelProbeReceipt",
         "/api/v1/model-configuration/probe", 160, 8 * 1024 * 1024),
        ("model_configuration_probe_cancel", "ModelProbeCancel", "ModelProbeCancelReceipt",
         "/api/v1/model-configuration/probe/cancel", 30, 4096),
    ):
        record = ops[op]
        assert record["method"] == "POST" and record["path"] == path
        assert record["matched_rust_routes"] == [path]
        assert record["body_required"] and record["body_only_strict"]
        assert record["non_body_top_keys"] == [] and record["top_level_keys"] == ["body"]
        assert record["input_dto_precheck"] == request
        assert record["response_validated_on_frontend"]
        assert record["special_response_assertion"] == f'assertModelConfigurationDto("{receipt}", response.body)'
        assert record["transport_timeout_seconds"] == timeout
        assert record["request_byte_limit"] == 2048 and record["response_byte_limit"] == reply_limit
        assert receipt in schema["$defs"]
        validator = jsonschema.Draft202012Validator(dict(schema, **{"$ref": "#/$defs/" + request}))
        body = record["call_example"]["payload"]["body"]
        validator.validate(body)
        with pytest.raises(jsonschema.ValidationError):
            validator.validate(dict(body, unexpected=True))
    assert not ops["model_configuration_probe"]["call_example"]["payload"]["body"]["external_confirmed"]
    assert not ops["model_configuration_probe"]["call_example"]["payload"]["body"]["usage_confirmed"]
    ids = {"model_configuration_probe", "model_configuration_probe_cancel"}
    pages = {page["page_id"]: page for page in handoff["ui_pages_p01_to_p23"]}
    assert ids <= set(pages["19"]["page_wired_core_operations"])
    assert "frontend/src/components/ModelConnectionProbe.tsx" in pages["19"]["host_evidence_files"]
    assert all(not ids.intersection(page["page_wired_core_operations"])
               for key, page in pages.items() if key != "19")
    assert all(not row["leaf_runtime_qualified"] and not row["callable_as_capability"]
               for row in handoff["capability_mapping"])
    caps = {row["id"]: row for row in handoff["capability_mapping"]}
    assert all(not ids.intersection(caps[key]["landing_page_wired_commands"])
               for key in ("CAP-0120#7", "CAP-0120#2", "CAP-0120#4", "CAP-0020#17", "CAP-0120#1", "CAP-0120#3"))
    for key in ("F13", "F14"):
        assert caps[key]["a_wiring_class"] == gen.BUCKET_RESERVED
        assert not caps[key]["callable_as_capability"]


def test_nested_body_fields_never_become_outer_payload_keys():
    actual = gen.BRIDGE.read_text(encoding="utf-8")
    parsed = gen.parse_bridge_routes(actual)
    for op in ("model_configuration_probe", "model_configuration_probe_cancel"):
        assert parsed[op]["top_level_keys"] == ["body"] and parsed[op]["body_only_strict"]
    sample = 'p.as_object().filter(|v| v.len() == 1).and_then(|v| v.get("body")).and_then(Value::as_object)'
    assert gen.strict_root_body_chain(sample)
    assert not gen.strict_root_body_chain(sample.replace("== 1", ">= 1"))
    assert not gen.strict_root_body_chain(sample.replace('get("body")', 'get("payload")'))



def test_windows_registry_resolves_registered_owner_not_same_named_mac_command():
    names, details = gen.load_native_tauri_commands()
    assert names.count("wait_for_core_exit") == 1
    assert details["wait_for_core_exit"]["source_file"] == "src-tauri/src/main.rs"
    assert details["wait_for_core_exit"]["rust_arg_names"] == []
    mac = (REPO / "src-tauri/src/macos_host.rs").read_text(encoding="utf-8")
    assert "fn wait_for_core_exit(" in mac and "generate_handler![" in mac


def test_reading_place_payload_dispatch_preserves_pair_and_rejects_drift():
    src = gen.BRIDGE.read_text(encoding="utf-8")
    routes = gen.parse_bridge_routes(src)
    rec = routes["reading_place_read"]
    assert (rec["method"], rec["path"], rec["body_required"]) == ("GET", "/api/v1/reading-place", False)
    assert rec["top_level_keys"] == ["source_id", "source_revision"]
    assert rec["accepted_payload_key_sets"] == [[], ["source_id", "source_revision"]]
    assert gen.generic_shape_example("reading_place_read", rec)["payload_shape"] == {}
    marker = src.index("ReadingPlaceRead => {")
    start = src.index("match p.as_object().map(|v| v.len())", marker)
    brace = src.index("{", start)
    expr = src[start:gen.find_matching(src, brace) + 1]
    with pytest.raises(AssertionError, match="divergent routes"):
        gen.parse_payload_length_routes(expr.replace("/api/v1/reading-place?", "/api/v1/other?"), "ReadingPlaceRead", {})
    with pytest.raises(AssertionError, match="payload length"):
        gen.parse_payload_length_routes(expr.replace("Some(2)", "Some(1)"), "ReadingPlaceRead", {})
    with pytest.raises(AssertionError, match="explicit rejection"):
        gen.parse_payload_length_routes(expr.replace('return Err("CORE_READING_PAYLOAD_INVALID".into())', '("GET", "/api/v1/reading-place".into(), None)'), "ReadingPlaceRead", {})


def test_schema_and_bridge_drift_is_rejected_without_hardcoded_count(tmp_path: Path, monkeypatch):
    current = json.loads(gen.SCHEMA.read_text(encoding="utf-8"))
    path = tmp_path / "core-command.schema.json"
    monkeypatch.setattr(gen, "SCHEMA", path)
    operations = current["properties"]["operation"]["enum"]
    operations.append("model_configuration_probe")
    path.write_text(json.dumps(current), encoding="utf-8")
    with pytest.raises(AssertionError, match="duplicate canonical Core operation"):
        gen.load_core_routes()
    operations.pop()
    operations.remove("model_configuration_probe_cancel")
    path.write_text(json.dumps(current), encoding="utf-8")
    with pytest.raises(AssertionError, match="bridge/schema disagreement"):
        gen.load_core_routes()


def test_fixtures_and_curated_bodies_validate_against_core_document_schema(handoff: dict):
    doc_schema = json.loads(gen.CORE_DOC_SCHEMA.read_text(encoding="utf-8"))
    fixtures = handoff["fixtures"]

    def validate(name: str, instance: dict) -> None:
        schema = dict(doc_schema)
        schema["$ref"] = f"#/$defs/{name}"
        jsonschema.Draft202012Validator(schema).validate(instance)

    q = fixtures["queries"]
    validate("PersonalResourceQuery", q["personal_resources_query_request_body"])
    validate("PersonalResourcePreview", q["personal_resources_preview_request_body"])
    validate("PersonalResourceOrganize", q["personal_resources_organize_request_body"])
    validate("SemanticSearchInput", q["semantic_search_request_body"])

    r = fixtures["valid_responses"]
    validate("PersonalResourcePage", r["personal_resources_query_empty"])
    validate("PersonalResourcePage", r["personal_resources_query_one"])
    validate("PersonalResourceDetail", r["personal_resources_preview_historical_pin"])
    validate("PersonalResourceReceipt", r["personal_resources_organize_ok"])
    validate("DocumentsListDto", r["documents_list_empty"])
    validate("SourcesListDto", r["sources_list_empty"])

    # Negative control: schema validation must reject an invalid organize body.
    bad = dict(q["personal_resources_organize_request_body"], expected_revision=-1)
    with pytest.raises(jsonschema.ValidationError):
        validate("PersonalResourceOrganize", bad)


def test_frontend_bridge_symbol_claims_match_real_core_ts(handoff: dict):
    ts = (REPO / "frontend/src/api/core.ts").read_text(encoding="utf-8")
    bc = handoff["bridge_contract"]
    assert bc["exported_symbol"] == "coreCommand"
    assert "export async function coreCommand<T>" in ts
    assert "async function executeCoreCommand<T>" in ts
    assert "export async function executeCoreCommand" not in ts
    assert 'invoke("core_command", { request: { operation, payload } })' in ts


def test_check_mode_never_overwrites_and_catches_crlf(tmp_path: Path, monkeypatch, capsys):
    paths = [
        ("CSV_OUT", tmp_path / "a.csv"),
        ("MD_OUT", tmp_path / "b.md"),
        ("CONTRACT_OUT", tmp_path / "c.md"),
        ("HANDOFF_JSON_OUT", tmp_path / "d.json"),
        ("HANDOFF_MD_OUT", tmp_path / "e.md"),
    ]
    for attr, dst in paths:
        monkeypatch.setattr(gen, attr, dst)

    monkeypatch.setattr("sys.argv", ["generate_backend_reconciliation.py", "--check"])
    assert gen.main() == 1
    # Missing files must NOT be created by --check.
    assert all(not dst.exists() for _, dst in paths)

    monkeypatch.setattr("sys.argv", ["generate_backend_reconciliation.py"])
    assert gen.main() == 0
    assert all(dst.is_file() for _, dst in paths)

    monkeypatch.setattr("sys.argv", ["generate_backend_reconciliation.py", "--check"])
    assert gen.main() == 0

    # CRLF drift must fail --check and must not be silently rewritten to LF.
    md_path = tmp_path / "b.md"
    crlf_bytes = md_path.read_bytes().replace(b"\n", b"\r\n")
    md_path.write_bytes(crlf_bytes)
    assert gen.main() == 1
    assert md_path.read_bytes() == crlf_bytes
    err = capsys.readouterr().err
    assert "MISMATCH" in err

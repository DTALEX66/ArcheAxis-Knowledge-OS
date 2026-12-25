"""BULK-0907 P16: schema matrix gap coverage (worker-protocol hello/request).

Focused, genuinely additive single-field negatives for the two worker-protocol
shapes not isolated in the contract dir (hello/request); every other v1 schema's
positive+negative coverage lives in the existing focused contract cases, R2 cases,
P19 business fixtures and transport tests (see the status dict at the bottom).
"""

import json
from pathlib import Path

from jsonschema import Draft202012Validator
from referencing import Registry, Resource

ROOT = Path(__file__).resolve().parents[2]
CONTRACTS = ROOT / "packages" / "contracts" / "v1"


def _errors(schema_name: str, payload: object) -> list:
    schemas = {
        p.name: json.loads(p.read_text(encoding="utf-8"))
        for p in CONTRACTS.glob("*.schema.json")
    }
    registry = Registry().with_resources(
        (uri, Resource.from_contents(schema))
        for name, schema in schemas.items()
        # Relative references may use the package filename as the retrieval URI
        # even when the referenced schema declares a different canonical ID.
        for uri in (f"https://archeaxis.local/contracts/v1/{name}", schema["$id"])
    )
    validator = Draft202012Validator(schemas[schema_name], registry=registry)
    return list(validator.iter_errors(payload))


def _flatten(errors):
    for err in errors:
        yield err
        yield from _flatten(err.context)


HELLO = {
    "schema": "archeaxis.worker-hello/v1",
    "type": "hello",
    "protocol": {"major": 1, "min_minor": 0, "max_minor": 0},
    "worker": {"name": "python-worker-text-ndjson", "version": "1"},
    "capabilities": ["text.extract"],
    "schemas": ["archeaxis.text/v1"],
}

REQUEST = {
    "schema": "archeaxis.worker-request/v1",
    "type": "job_request",
    "request_id": "r",
    "job_id": "j",
    "attempt": 1,
    "protocol_minor": 0,
    "capability": "text.extract",
    "capability_version": "1",
    "deadline_ms": 30000,
    "inputs": [{"uri": "job://input/" + "a" * 64, "sha256": "a" * 64, "media_type": "text/plain"}],
    "parameters": {},
}


LIVE_SCHEMA_CASES = {
    "closed-loop.schema.json": {
        "schema": "archeaxis.closed-loop/v1",
        "journey_id": "journey-1",
        "canonical_writer": "archeaxis-core-rust-sqlite",
        "stages": [
            {"stage": stage, "status": "pass", "evidence_level": "real"}
            for stage in (
                "source",
                "knowledge",
                "human_learning",
                "machine_use",
                "evaluation",
                "correction",
                "lesson",
                "retest",
            )
        ],
        "overall_status": "complete",
        "synthetic": False,
    },
    "courseware-artifact.schema.json": {
        "schema": "archeaxis.courseware-artifact/v1",
        "artifact_id": "artifact-1",
        "artifact_type": "lesson",
        "title": "Lesson",
        "domain_pack_id": "general",
        "source_ids": ["source-1"],
        "knowledge_ids": ["knowledge-1"],
        "renderer": "renderer",
        "renderer_version": "1",
        "status": "ready",
        "interactive": False,
        "derived_only": True,
    },
    "derived-projection.schema.json": {
        "schema": "archeaxis.derived-projection/v1",
        "projection_id": "projection-1",
        "projection_kind": "fts",
        "query": "query",
        "algorithm": "bm25",
        "algorithm_version": "1",
        "canonical_source_ids": ["source-1"],
        "items": [{"source_id": "source-1", "source_revision": "1", "score": 1}],
        "generated_at": "2026-09-22T00:00:00Z",
        "rebuildable": True,
        "writes_canonical": False,
    },
    "desktop-routes.schema.json": {
        "schema": "archeaxis.desktop-routes/v1",
        "shell_project": "apps/ArcheAxis.Desktop",
        "routes": [
            {"page_id": page_id, "core_endpoint": f"/api/v1/{page_id}", "read_only": True}
            for page_id in (
                "knowledge",
                "source_reader",
                "learning",
                "jobs",
                "machine_growth",
                "settings",
                "recovery",
            )
        ],
        "canonical_writer": "archeaxis-core-rust-sqlite",
    },
    "domain-pack.schema.json": {
        "schema": "archeaxis.domain-pack/v1",
        "pack_id": "general",
        "domain": "general",
        "version": "1",
        "title": "General",
        "status": "content_ready",
        "source_policy": "canonical_only",
        "learning_modes": ["read"],
        "assessment_types": ["recall"],
        "canonical_object_types": ["source"],
        "entrypoint": "knowledge",
    },
    "format-execution-receipt.schema.json": {
        "schema": "archeaxis.format-execution-receipt/v1",
        "receipt_id": "receipt-1",
        "status": "complete",
        "original": {"sha256": "a" * 64, "name": "input.txt", "format": "txt", "retained": True},
        "transform": {"engine": "text", "engine_version": "1", "derived_document_id": "document-1"},
        "loss": {"status": "none"},
        "structure": {"block_count": 1},
        "anchors": [{"block_id": "block-1", "kind": "paragraph", "locator": {}}],
        "quality_facts": [{"name": "coverage", "status": "measured", "value": 1}],
        "fallback": {"used": False},
    },
    "local-green-identity.schema.json": {
        "schema": "archeaxis.local-green-identity/v1",
        "distribution": "local-green",
        "public_release_base": "v0.6.14",
        "source_commit": "a" * 40,
        "source_tree": "b" * 40,
        "build_timestamp": "2026-09-22T00:00:00Z",
        "runtime_manifest_digest": "c" * 64,
        "published": False,
        "candidate_status": "verified",
    },
    "machine-growth.schema.json": {
        "schema": "archeaxis.machine-growth/v1",
        "receipt_id": "receipt-1",
        "source_event_ids": ["event-1"],
        "goal": "learn",
        "outcome": "success",
        "steps": [{"stage": "experience", "state": "observed", "actor": "system"}],
        "machine_verified": False,
    },
    "model-capability-pool.schema.json": {
        "schema": "archeaxis.model-capability-pool/v1",
        "profile_id": "profile-1",
        "platform": "windows",
        "entries": [
            {
                "role": "llm_text",
                "model": "model",
                "quantization": "q4",
                "runtime": "runtime",
                "fallback": "fallback",
                "status": "unmeasured",
            }
        ],
        "inventory_scope": "repository_profile",
        "benchmark_status": "not_run",
    },
    "relation-projection-currentness.schema.json": "superseded",
    "semantic-search-classifier.schema.json": {
        "schema": "archeaxis.semantic-search/v1",
        "q": "Source interpretation",
        "status": "AVAILABLE",
        "complete": True,
        "candidate_count": 1,
        "candidates": [{
            "knowledge_id": "knowledge-1",
            "knowledge_version": "version-1",
            "body": "A fixed knowledge version.",
            "status": "accepted",
            "receipt_hash": "a" * 64,
            "anchor_id": None,
            "source_id": None,
            "source_revision": None,
            "current_source_revision": None,
        }],
        "embedding": {"complete": True, "rank": []},
        "reranker": {
            "protocol": "qwen-classifier-pooled-yes/v1",
            "complete": True,
            "rank": [{
                "knowledge_id": "knowledge-1",
                "knowledge_version": "version-1",
                "score": 0.92,
                "anchor_id": None,
                "source_id": None,
                "source_revision": None,
                "score_kind": "qwen-classifier-pooled-yes/v1",
            }],
        },
        "index_persisted": False,
    },
}


def test_hello_and_request_positives_pass():
    assert not _errors("worker-protocol.schema.json", HELLO)
    assert not _errors("worker-protocol.schema.json", REQUEST)


def test_live_schema_matrix_positives_pass():
    for schema_name, payload in LIVE_SCHEMA_CASES.items():
        assert not _errors(schema_name, payload), schema_name


def test_live_schema_matrix_single_field_negatives_hit_expected_subpaths():
    classifier = LIVE_SCHEMA_CASES["semantic-search-classifier.schema.json"]
    reranker = classifier["reranker"]
    cases = [
        ("closed-loop.schema.json", {**LIVE_SCHEMA_CASES["closed-loop.schema.json"], "canonical_writer": "other"}, ["canonical_writer"]),
        ("courseware-artifact.schema.json", {**LIVE_SCHEMA_CASES["courseware-artifact.schema.json"], "source_ids": []}, ["source_ids"]),
        ("derived-projection.schema.json", {**LIVE_SCHEMA_CASES["derived-projection.schema.json"], "rebuildable": False}, ["rebuildable"]),
        ("desktop-routes.schema.json", {**LIVE_SCHEMA_CASES["desktop-routes.schema.json"], "routes": [{**LIVE_SCHEMA_CASES["desktop-routes.schema.json"]["routes"][0], "read_only": "yes"}, *LIVE_SCHEMA_CASES["desktop-routes.schema.json"]["routes"][1:]]}, ["routes", 0, "read_only"]),
        ("domain-pack.schema.json", {**LIVE_SCHEMA_CASES["domain-pack.schema.json"], "domain": "unknown"}, ["domain"]),
        ("format-execution-receipt.schema.json", {**LIVE_SCHEMA_CASES["format-execution-receipt.schema.json"], "original": {**LIVE_SCHEMA_CASES["format-execution-receipt.schema.json"]["original"], "retained": False}}, ["original", "retained"]),
        ("local-green-identity.schema.json", {**LIVE_SCHEMA_CASES["local-green-identity.schema.json"], "published": True}, ["published"]),
        ("machine-growth.schema.json", {**LIVE_SCHEMA_CASES["machine-growth.schema.json"], "machine_verified": True}, ["machine_verified"]),
        ("model-capability-pool.schema.json", {**LIVE_SCHEMA_CASES["model-capability-pool.schema.json"], "entries": [{**LIVE_SCHEMA_CASES["model-capability-pool.schema.json"]["entries"][0], "status": "unknown"}]}, ["entries", 0, "status"]),
        ("relation-projection-currentness.schema.json", "unknown", []),
        (
            "semantic-search-classifier.schema.json",
            {**classifier, "reranker": {**reranker, "rank": [{**reranker["rank"][0], "score": 1.01}]}},
            ["reranker", "rank", 0, "score"],
        ),
    ]
    for schema_name, payload, expected_path in cases:
        errors = list(_flatten(_errors(schema_name, payload)))
        assert errors, schema_name
        assert any(list(error.absolute_path) == expected_path for error in errors), (schema_name, expected_path)


def _missing_required(errors, field: str) -> bool:
    return any(e.validator == "required" and field in (e.validator_value or []) for e in errors)


def test_hello_single_field_negatives():
    cases = [
        ({**HELLO, "schema": "archeaxis.worker-hello/v2"}, ["schema"], None),
        ({**HELLO, "protocol": {**HELLO["protocol"], "major": 2}}, ["protocol", "major"], None),
        ({**HELLO, "capabilities": ["text.extract", "text.extract"]}, ["capabilities"], None),
        ({k: v for k, v in HELLO.items() if k != "worker"}, None, "worker"),
    ]
    for payload, expected_path, missing_field in cases:
        errors = list(_flatten(_errors("worker-protocol.schema.json", payload)))
        assert errors, (expected_path, missing_field)
        if missing_field:
            assert _missing_required(errors, missing_field), missing_field
        else:
            assert any(list(e.absolute_path) == expected_path for e in errors), expected_path


def test_request_single_field_negatives_hit_expected_subpaths():
    base = REQUEST
    cases = [
        ({**base, "inputs": [{**base["inputs"][0], "uri": "job://input/zzz"}]}, ["inputs", 0, "uri"]),
        ({**base, "inputs": [{**base["inputs"][0], "sha256": "zzz"}]}, ["inputs", 0, "sha256"]),
        ({**base, "attempt": True}, ["attempt"]),
        ({**base, "protocol_minor": -1}, ["protocol_minor"]),
        ({k: v for k, v in base.items() if k != "inputs"}, None),
    ]
    for payload, expected in cases:
        errors = list(_flatten(_errors("worker-protocol.schema.json", payload)))
        assert errors, expected
        if expected is None:
            assert _missing_required(errors, "inputs")
        else:
            assert any(list(e.absolute_path) == expected for e in errors), expected


def test_knowledge_ledger_accepts_a_bounded_page_and_rejects_invalid_cursors_and_oversize_pages():
    schema = "knowledge-ledger.schema.json"
    item = {"knowledge_id": "knowledge-0", "active": True, "currentness": "current",
            "status": "verified", "head": "Fixture", "created_at": "2026-10-05"}
    items = [{**item, "knowledge_id": f"knowledge-{i}"} for i in range(50)]
    page = {"schema": "archeaxis.knowledge-ledger/v1", "items": items,
            "next_cursor": "fixture_page-2", "snapshot_count": 51}
    assert not _errors(schema, page)
    assert not _errors(schema, {**page, "items": [], "next_cursor": None, "snapshot_count": 0})
    for field, value in [("next_cursor", "not/a/cursor"), ("items", [*items, item])]:
        assert any(list(error.path) == [field] for error in _errors(schema, {**page, field: value}))


def test_schema_matrix_coverage_status_is_explicit():
    # Positive/negative coverage status for every v1 schema (audit contract).
    status = {
        "knowledge-ledger.schema.json": "covered (bounded pages, terminal cursors and invalid cursor syntax)",
        "core-command.schema.json": "covered (finite command positives and denied fields/operations)",
        "core-document.schema.json": "covered (canonical DTO definitions positive/negative cases)",
        "worker-protocol.schema.json": "covered (response negatives + hello/request here)",
        "job-status.schema.json": "covered",
        "anchor-coordinate.schema.json": "covered",
        "assessment-vocabulary.schema.json": "covered",
        "learning-feedback.schema.json": "covered",
        "machine-feedback.schema.json": "covered",
        "quality-report.schema.json": "covered",
        "coverage-receipt.schema.json": "covered",
        "loss-receipt.schema.json": "covered",
        "closed-loop.schema.json": "covered (test_live_schema_matrix_positives_pass; test_live_schema_matrix_single_field_negatives_hit_expected_subpaths)",
        "courseware-artifact.schema.json": "covered (test_live_schema_matrix_positives_pass; test_live_schema_matrix_single_field_negatives_hit_expected_subpaths)",
        "derived-projection.schema.json": "covered (test_live_schema_matrix_positives_pass; test_live_schema_matrix_single_field_negatives_hit_expected_subpaths)",
        "desktop-routes.schema.json": "covered (test_live_schema_matrix_positives_pass; test_live_schema_matrix_single_field_negatives_hit_expected_subpaths)",
        "domain-pack.schema.json": "covered (test_live_schema_matrix_positives_pass; test_live_schema_matrix_single_field_negatives_hit_expected_subpaths)",
        "format-execution-receipt.schema.json": "covered (test_live_schema_matrix_positives_pass; test_live_schema_matrix_single_field_negatives_hit_expected_subpaths)",
        "file-format-qualification.schema.json": "covered (test_file_format_qualification: recorded real-worker responses and single-field negatives)",
        "local-green-identity.schema.json": "covered (test_live_schema_matrix_positives_pass; test_live_schema_matrix_single_field_negatives_hit_expected_subpaths)",
        "machine-growth.schema.json": "covered (test_live_schema_matrix_positives_pass; test_live_schema_matrix_single_field_negatives_hit_expected_subpaths)",
        "model-capability-pool.schema.json": "covered (test_live_schema_matrix_positives_pass; test_live_schema_matrix_single_field_negatives_hit_expected_subpaths)",
        "relation-projection-currentness.schema.json": "covered (fixed historic target and invalid currentness in the live schema matrix)",
        "semantic-search-classifier.schema.json": "covered (classifier response and out-of-range score in the live schema matrix)",
        "benchmark.schema.json": "covered (B04 benchmark cases/trials/reviews; positive/negative examples in test_benchmark_contract.py and Rust HTTP responses validated against the same schema in blind_benchmark_api.rs)",
        "extension-manifest.schema.json": "covered (B08 typed worker extension manifest list/detail/refusal: test_extension_manifest_contract.py positive+negative shapes; Rust HTTP responses validated against the same schema in scripts/probes/r11_mcp_typed_read_probe.py; Rust unit test binds Manifest field/vocabulary sets)",
        "reproducible-experiment.schema.json": "covered (F09 reproducible experiment definition/run/read/list: valid and malformed request shapes plus response envelopes validated in test_reproducible_experiment_contract.py; the independent Python RK4 reproduces the Rust-pinned trajectory/definition digests; Rust domain and HTTP tests assert the same responses)",
        "model-provider.schema.json": "covered (R3/R4: registry snapshot positive + malformed provider/license/SDK/purpose/local-duplicate mutation negatives, 8-upstream+1-local-duplicate accounting, strict ResolveRequest/ResolvedRoute/Rejection/Readiness/LegacyConfiguration fixtures, shared boundary fixtures checked by Python jsonschema and generated TS assertModelProviderDto, captured real-Core responses validated by the generated DTO validator and generated TS --check in test_model_provider_contract.py; semantic loader/resolver negatives including embedding fixed-identity 409 in Rust model_provider tests)",
        "public-research-egress.schema.json": "covered (B01 R3 + R4.1 public research egress: grant create/revoke request/response, search egress extension, the exact 34-code grant/revoke/search refusal enum, control/C0/C1/lone-surrogate/Unicode-White_Space and query/purpose UTF-8 byte boundary positives/negatives in test_public_research_egress_contract.py; generated TS --check + Node validator, Core source field/error alignment, Tauri command/OpenAPI alignment)",
        "public-research-p05.schema.json": "covered (R4/R4.1 P05 complete public research contract: search/legacy replay/read/list/cancel/materialize/grant/revoke requests, response DTOs, all 49 real handler refusal codes (34-code egress subset) and old-history rules, shared control/C0/C1/lone-surrogate/Unicode-White_Space and UTF-8 byte boundary positives/negatives; captured real Core HTTP responses, generated TS --check + Node validator and Tauri/OpenAPI/HTTP contract alignment in test_public_research_p05_contract.py)",
    }
    present = {p.name for p in CONTRACTS.glob("*.schema.json")}
    assert set(status) == present


def test_native_finite_command_schema_rejects_unknown_operations_and_top_level_credentials():
    import copy
    valid = {"operation": "document_get", "payload": {"document_id": "doc_fixture"}}
    assert not _errors("core-command.schema.json", valid)
    invalid = copy.deepcopy(valid)
    invalid["operation"] = "arbitrary_http_request"
    assert _errors("core-command.schema.json", invalid)
    invalid = copy.deepcopy(valid)
    invalid["token"] = "fixture-not-a-credential"
    assert _errors("core-command.schema.json", invalid)


def test_native_canonical_dto_definitions_validate_without_copying_the_schema():
    import copy
    schema = json.loads((CONTRACTS / "core-document.schema.json").read_text(encoding="utf-8"))
    source = {"source_id":"src_fixture","source_revision":"a"*64,"sha256":"a"*64,"original_name":"fixture.txt","imported_at":"2026-10-05"}
    document = {"document_id":"doc_fixture","source_id":source["source_id"],"source_revision":source["source_revision"],"title":"Fixture","version":1,"editor_json":{"type":"doc","content":[]},"text_projection":"","content_sha256":"b"*64,"blocks":[]}
    cases = {
        "SourcesListDto": {"sources":[source]},
        "OriginalDto": {"source_id":source["source_id"],"name":"fixture.txt","media_type":"text/plain","sha256":"a"*64,"content_base64":"Rml4dHVyZQ=="},
        "DocumentDto": document,
        "DocumentsListDto": {"documents":[{key:document[key] for key in ("document_id","source_id","source_revision","title","version","content_sha256")}], "next_cursor":None, "snapshot_count":1},
        "AnchorsListDto": {"anchors":[{"anchor_id":"anchor_fixture","source_id":source["source_id"],"source_revision":"a"*64,"position":"{}","location_status":"unverified"}]},
    }
    for name, valid in cases.items():
        validator = Draft202012Validator({"$schema":schema["$schema"],"$defs":schema["$defs"],"$ref":f"#/$defs/{name}"})
        assert not list(validator.iter_errors(valid)), name
        invalid = copy.deepcopy(valid)
        invalid.pop(next(iter(valid)))
        assert list(validator.iter_errors(invalid)), name
    invalid = copy.deepcopy(document)
    invalid["version"] = "one"
    validator = Draft202012Validator({"$defs":schema["$defs"],"$ref":"#/$defs/DocumentDto"})
    assert list(validator.iter_errors(invalid))

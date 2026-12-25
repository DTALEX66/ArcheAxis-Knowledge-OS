"""B08 A0 contract: the typed worker-extension manifest schema is closed and bounded.

This file is the Python side of the contract. It checks the Draft 2020-12 schema itself and that
the documented response shapes are accepted while tampered ones are refused (unknown kind, extra
runtime state, bad hash shape, missing/extra manifest fields, a dependency marked absent, a
non-worker extension id). The Rust side binds the same schema to the real manifests and the real
Core HTTP readback is recorded by ``scripts/probes/r11_mcp_typed_read_probe.py``; this file does
not pretend a schema-valid example is a running extension.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
SCHEMA = json.loads(
    (ROOT / "packages/contracts/v1/extension-manifest.schema.json").read_text(encoding="utf-8")
)
VALIDATOR = Draft202012Validator(SCHEMA)


def manifest() -> dict:
    """A structurally complete manifest (synthetic values, no runtime claim)."""
    live_digest = "a" * 64
    return {
        "schema": "archeaxis.extension-manifest/v1",
        "manifest_version": 1,
        "extension_id": "worker.pdf.extract",
        "kind": "worker",
        "publisher": "archeaxis-first-party",
        "version": "0.0.0+sha256.0123456789ab",
        "version_basis": "content-addressed from the worker source sha256; the route manifest declares no independent semver",
        "source": {
            "path": "services/python-workers/document/worker_pdf.py",
            "path_basis": "repository-relative",
            "sha256": live_digest,
            "bytes": 29734,
        },
        "route": {
            "capability": "pdf.extract",
            "registered_by": "launch",
            "default_route": False,
            "declared_in_route_manifest": True,
            "declared_worker": "document/worker_pdf.py",
            "declaration_path": "services/python-workers/routes.json",
            "declaration_sha256": "b" * 64,
            "site_packages": True,
        },
        "host": {
            "host_id": "archeaxis-core",
            "api_version": "0.1.0",
            "os": "windows",
            "arch": "x86_64",
            "platform": "windows-x86_64",
            "worker_protocol": "archeaxis.worker-hello/v1",
        },
        "compatibility": {
            "api_range": {"minimum": "0.1.0", "maximum_exclusive": "1.0.0"},
            "platforms": ["windows-x86_64"],
            "worker_protocol_major": 1,
        },
        "refs": {
            "capability_ids": ["CAP-0020"],
            "future_ids": [],
            "capability_map": {
                "path": "config/capability-map.v1.json",
                "sha256": "c" * 64,
            },
            "future_refs_basis": "no machine-readable mapping from worker routes to future F-ids exists in this slice; none is invented",
        },
        "dependencies": [
            {"kind": "worker_source", "id": "services/python-workers/document/worker_pdf.py", "sha256": live_digest, "present": True},
            {"kind": "python_interpreter", "id": "python", "sha256": None, "present": True},
            {"kind": "route_manifest", "id": "services/python-workers/routes.json", "sha256": "b" * 64, "present": True},
            {"kind": "capability_map", "id": "config/capability-map.v1.json", "sha256": "c" * 64, "present": True},
            {"kind": "worker_protocol", "id": "packages/contracts/v1/worker-protocol.schema.json", "sha256": "d" * 64, "present": True},
            {"kind": "dependency_lock", "id": "uv.lock", "sha256": "e" * 64, "present": True},
        ],
        "allowed_actions": ["health.observe"],
        "io": {
            "request_schema": "archeaxis.worker-request/v1",
            "response_schema": "archeaxis.worker-response/v1",
            "hello_schema": "archeaxis.worker-hello/v1",
            "contract": {
                "path": "packages/contracts/v1/worker-protocol.schema.json",
                "sha256": "d" * 64,
            },
        },
        "permissions": {
            "grants_execution": False,
            "grants_knowledge_acceptance": False,
            "canonical_writer": "rust_core_only",
            "network": "NOT_DECLARED_PER_ROUTE",
            "destinations": "NOT_DECLARED_PER_ROUTE",
            "cost": "NOT_DECLARED_PER_ROUTE",
            "basis": "no per-route permission declaration exists; capability enablement, job admission and per-purpose grants remain the only authority",
        },
        "resource_budget": {
            "declared": False,
            "input_max_bytes": None,
            "timeout_ms": None,
            "basis": "enforced by the Core owned-worker path, not declared by this manifest",
        },
        "lifecycle": {
            "cancel": "host_propagated",
            "unknown_result": "preserve_unknown_no_auto_retry",
            "disable": "capability_setting_refuses_new_execution",
            "rollback": "preserve_previous_identity_and_originals",
        },
        "fallback": {"mode": "unavailable", "automatic": False},
        "migration": {
            "canonical_data_migration": False,
            "rollback": "preserve_previous_identity_and_originals",
        },
        "license": {"expression": None, "review": "UNVERIFIED"},
        "evidence": {
            "execution_verified": False,
            "health_observed": False,
            "scope": "READ_ONLY_REGISTRATION; no worker was started and no job was executed by this read",
        },
    }


def list_response() -> dict:
    return {
        "schema": "archeaxis.extensions/v1",
        "source": "worker routes registered by the Core at launch, joined at read time with actual files",
        "manifest_schema": "archeaxis.extension-manifest/v1",
        "read_only": True,
        "execution_verified": False,
        "count": 1,
        "rejected_count": 1,
        "extensions": [manifest()],
        "rejected": [
            {"extension_id": "worker.media.transcribe", "capability": "media.transcribe", "code": "EXT_WORKER_MISSING"}
        ],
    }


def detail_response() -> dict:
    return {
        "schema": "archeaxis.extension/v1",
        "read_only": True,
        "execution_verified": False,
        "extension": manifest(),
    }


def refusal() -> dict:
    return {
        "schema": "archeaxis.extension-refusal/v1",
        "code": "EXTENSION_NOT_ADMITTED",
        "extension_id": "worker.media.transcribe",
        "admission_code": "EXT_WORKER_MISSING",
        "message": "the route is registered, but the extension manifest did not pass the admission gate; list /api/v1/extensions reports every rejected registration",
    }


def test_schema_is_valid_draft_2020_12_and_closed():
    Draft202012Validator.check_schema(SCHEMA)
    for definition in ("Manifest", "ListResponse", "DetailResponse", "Refusal", "Rejected"):
        assert SCHEMA["$defs"][definition]["additionalProperties"] is False, definition
    assert set(SCHEMA["$defs"]["Manifest"]["required"]) == set(
        SCHEMA["$defs"]["Manifest"]["properties"]
    )
    assert SCHEMA["$defs"]["Kind"]["enum"] == ["worker"]


@pytest.mark.parametrize(
    "payload", [manifest(), list_response(), detail_response(), refusal()],
    ids=["manifest", "list", "detail", "refusal"],
)
def test_documented_shapes_validate(payload):
    assert not list(VALIDATOR.iter_errors(payload))


@pytest.mark.parametrize(
    "name",
    [
        "unknown-kind",
        "unknown-schema",
        "runtime-state",
        "bad-hash-shape",
        "missing-field",
        "missing-dependency",
        "absent-dependency",
        "wrong-host-protocol",
        "non-worker-id",
        "execution-granted",
        "future-refs-invented",
        "cap-id-shape",
        "non-verification-license",
    ],
)
def test_tampered_manifests_are_refused(name):
    value = copy.deepcopy(manifest())
    if name == "unknown-kind":
        value["kind"] = "plugin"
    elif name == "unknown-schema":
        value["schema"] = "archeaxis.extension-manifest/v2"
    elif name == "runtime-state":
        value["installed"] = True
    elif name == "bad-hash-shape":
        value["source"]["sha256"] = "not-a-hash"
    elif name == "missing-field":
        del value["evidence"]
    elif name == "missing-dependency":
        value["dependencies"] = value["dependencies"][:1]
    elif name == "absent-dependency":
        value["dependencies"][0]["present"] = False
    elif name == "wrong-host-protocol":
        value["host"]["worker_protocol"] = "archeaxis.worker-hello/v2"
    elif name == "non-worker-id":
        value["extension_id"] = "pdf.extract"
    elif name == "execution-granted":
        value["permissions"]["grants_execution"] = True
    elif name == "future-refs-invented":
        value["refs"]["future_ids"] = ["F15"]
    elif name == "cap-id-shape":
        value["refs"]["capability_ids"] = ["CAP-20"]
    elif name == "non-verification-license":
        value["license"] = {"expression": "MIT", "review": "VERIFIED"}
    assert list(VALIDATOR.iter_errors(value)), f"{name} must be refused"


def test_list_envelope_cannot_hide_count_disagreement_or_a_claimed_execution():
    value = copy.deepcopy(list_response())
    value["count"] = 2
    # The schema does not cross-check count against the array length (a Rust unit test does); the
    # schema does refuse a non-read-only or execution-verified envelope.
    assert not list(VALIDATOR.iter_errors(value))
    for field, bad in (("read_only", False), ("execution_verified", True), ("manifest_schema", "x")):
        broken = copy.deepcopy(list_response())
        broken[field] = bad
        assert list(VALIDATOR.iter_errors(broken)), field


def test_refusal_must_use_a_known_admission_code():
    value = refusal()
    value["admission_code"] = "EXT_INVENTED"
    assert list(VALIDATOR.iter_errors(value))
    broken = refusal()
    broken["code"] = "OK"
    assert list(VALIDATOR.iter_errors(broken))

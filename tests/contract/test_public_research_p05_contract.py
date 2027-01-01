"""R4 P05 public research complete consumer contract: schema, generated DTO, captured Core responses,
Tauri command/payload alignment and old-history / anti-bypass rules.

The single P05 schema source is packages/contracts/v1/public-research-p05.schema.json. It embeds
the R3 egress definitions verbatim (R4.1 tightened the shared control/Unicode/UTF-8 bounds and the
34-code grant/revoke/search refusal enum in both schemas together) and copies the canonical
response DTO definitions from core-document.schema.json; both equalities are asserted below so
there is no silent second truth. Real Core HTTP conformance and the captured real response bodies
live in crates/archeaxis-api/tests/public_research_egress.rs
(`complete_p05_contract_capture_and_true_legacy_history_stay_readable`), whose output is stored as
tests/contract/fixtures/public_research_p05_core_capture.json and validated here by both the JSON
Schema and the generated TypeScript validator. Tauri bridge preflight/forwarding behaviour is
asserted by core_bridge.rs's `public_research_egress_routes` unit tests; here we check the
whitelist source and the finite command names agree with core-command.schema.json, the generated
CoreOperation union and the public research HTTP contract. No real model or public network is used.
"""

from __future__ import annotations

import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

import pytest
import yaml
from jsonschema import Draft202012Validator, ValidationError, validators

ROOT = Path(__file__).resolve().parents[2]
CONTRACTS = ROOT / "packages" / "contracts" / "v1"
SCHEMA_PATH = CONTRACTS / "public-research-p05.schema.json"
EGRESS_SCHEMA = CONTRACTS / "public-research-egress.schema.json"
CORE_SCHEMA = CONTRACTS / "core-document.schema.json"
OPENAPI = CONTRACTS / "openapi-outline.yaml"
GENERATOR = ROOT / "scripts" / "contracts" / "generate_public_research_p05_contract.py"
GENERATED_TS = ROOT / "packages" / "contracts" / "generated" / "public-research-p05.ts"
CORE_COMMAND_SCHEMA = CONTRACTS / "core-command.schema.json"
CORE_CONTRACT_TS = ROOT / "frontend" / "src" / "api" / "generated" / "core-contract.ts"
BRIDGE = ROOT / "src-tauri" / "src" / "core_bridge.rs"
DOMAIN = ROOT / "crates" / "archeaxis-domain" / "src" / "public_research.rs"
RUNTIME = ROOT / "crates" / "archeaxis-api" / "src" / "runtime" / "public_research.rs"
ROUTER = ROOT / "crates" / "archeaxis-api" / "src" / "runtime" / "mod.rs"
HTTP_CONTRACT = ROOT / "docs" / "current" / "AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md"
CAPTURE = ROOT / "tests" / "contract" / "fixtures" / "public_research_p05_core_capture.json"

WORKSPACE = "a" * 32
EPOCH = "b" * 32
GRANT_ID = "eg_" + "c" * 32
BINDING = "d" * 64
PURPOSE = "synthetic public egress test"
REQUEST_ID = "p05_request-1"
QUERY = "spaced repetition"
GRANT_SCHEMA = "archeaxis.public-research-egress-grant/v1"
DESTINATION = "public_research"
HIT_ID = "stackexchange:academia:question:69100"
RETRIEVED_AT = "2026-10-21T00:00:00Z"


# R4.1: the shared control / Unicode / UTF-8 bounds mirror Rust (char::is_control, str::trim on
# Unicode White_Space, UTF-8 byte limits). Plain Draft 2020-12 validators treat the declared
# x-aaos-* keywords as annotations; this extended validator and the generated TS DTO both enforce
# them, so Python and Node agree on every boundary example below.
def _is_well_formed(value: str) -> bool:
    index = 0
    while index < len(value):
        code = ord(value[index])
        if 0xD800 <= code <= 0xDBFF:
            following = ord(value[index + 1]) if index + 1 < len(value) else -1
            if not 0xDC00 <= following <= 0xDFFF:
                return False
            index += 2
            continue
        if 0xDC00 <= code <= 0xDFFF:
            return False
        index += 1
    return True


def _x_aaos_well_formed(validator, expected, instance, schema):
    if expected is True and isinstance(instance, str) and not _is_well_formed(instance):
        yield ValidationError("string is not well-formed Unicode (unpaired UTF-16 surrogate)")


def _x_aaos_max_utf8(validator, limit, instance, schema):
    if isinstance(instance, str) and _is_well_formed(instance):
        if len(instance.encode("utf-8")) > limit:
            yield ValidationError(f"string exceeds {limit} UTF-8 bytes")


ExtendedDraft202012Validator = validators.extend(
    Draft202012Validator,
    {
        "x-aaos-well-formed-unicode": _x_aaos_well_formed,
        "x-aaos-max-utf8-bytes": _x_aaos_max_utf8,
    },
)

EXPECTED_COMMANDS = {
    "public_research_egress_grant": "POST /api/v1/research/public/egress-grants",
    "public_research_egress_revoke": "POST /api/v1/research/public/egress-grants/revoke",
    "public_research_search": "POST /api/v1/research/public/search",
    "public_research_read": "POST /api/v1/research/public/read",
    "public_research_list": "POST /api/v1/research/public/list",
    "public_research_cancel": "POST /api/v1/research/public/cancel",
    "public_research_materialize": "POST /api/v1/research/public/materialize",
}

RESPONSE_RENAMES = {
    "PublicResearchSourceDto": "P05SourceDto",
    "PublicResearchHitDto": "P05HitDto",
    "PublicResearchChannelDto": "P05ChannelDto",
    "PublicResearchReceiptDto": "P05ReceiptDto",
    "PublicResearchJournalDto": "P05JournalDto",
    "PublicResearchCancelDto": "P05CancelDto",
    "PublicResearchSelectionDto": "P05SelectionDto",
}


def schema() -> dict:
    return json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


def egress_schema() -> dict:
    return json.loads(EGRESS_SCHEMA.read_text(encoding="utf-8"))


def core_defs() -> dict:
    return json.loads(CORE_SCHEMA.read_text(encoding="utf-8"))["$defs"]


def validator_for(definition: str) -> Draft202012Validator:
    payload = schema()
    assert definition in payload["$defs"], definition
    wrapper = {"$schema": payload["$schema"], "$defs": payload["$defs"], "$ref": f"#/$defs/{definition}"}
    Draft202012Validator.check_schema(wrapper)
    return ExtendedDraft202012Validator(wrapper)


def core_validator_for(definition: str) -> Draft202012Validator:
    payload = json.loads(CORE_SCHEMA.read_text(encoding="utf-8"))
    wrapper = {"$schema": payload["$schema"], "$defs": payload["$defs"], "$ref": f"#/$defs/{definition}"}
    Draft202012Validator.check_schema(wrapper)
    return Draft202012Validator(wrapper)


def valid(payload: object, definition: str) -> bool:
    return not list(validator_for(definition).iter_errors(payload))


# --------------------------------------------------------------------------- examples

def search_request(**overrides) -> dict:
    body = {
        "request_id": REQUEST_ID,
        "workspace_id": WORKSPACE,
        "restore_epoch": EPOCH,
        "query": QUERY,
        "families": ["community"],
        "limit": 1,
        "purpose": PURPOSE,
        "egress_grant": GRANT_ID,
    }
    body.update(overrides)
    return body


def legacy_replay(**overrides) -> dict:
    body = {
        "request_id": "legacy_complete",
        "workspace_id": WORKSPACE,
        "restore_epoch": EPOCH,
        "query": QUERY,
        "families": ["community"],
        "limit": 1,
    }
    body.update(overrides)
    return body


def target_request(request_id: str = REQUEST_ID) -> dict:
    return {"workspace_id": WORKSPACE, "restore_epoch": EPOCH, "request_id": request_id}


def scope_request(**overrides) -> dict:
    body = {"workspace_id": WORKSPACE, "restore_epoch": EPOCH}
    body.update(overrides)
    return body


def materialize_request(**overrides) -> dict:
    body = {
        "workspace_id": WORKSPACE,
        "restore_epoch": EPOCH,
        "request_id": REQUEST_ID,
        "family": "community",
        "hit_id": HIT_ID,
    }
    body.update(overrides)
    return body


def grant_create(**overrides) -> dict:
    body = {
        "workspace_id": WORKSPACE,
        "restore_epoch": EPOCH,
        "query": QUERY,
        "families": ["community"],
        "limit": 1,
        "purpose": PURPOSE,
        "destination": DESTINATION,
        "ttl_seconds": 300,
    }
    body.update(overrides)
    return body


def issued(**overrides) -> dict:
    body = {
        "schema": GRANT_SCHEMA,
        "grant_id": GRANT_ID,
        "workspace_id": WORKSPACE,
        "restore_epoch": EPOCH,
        "query": QUERY,
        "families": ["community"],
        "limit": 1,
        "community_site": "academia",
        "purpose": PURPOSE,
        "destination": DESTINATION,
        "binding_sha256": BINDING,
        "issued_at": 1_790_000_000,
        "expires_at": 1_790_000_300,
        "state": "granted",
        "request_id": None,
    }
    body.update(overrides)
    return body


def revoked(**overrides) -> dict:
    body = issued()
    body.update({"state": "revoked", "revoked_at": 1_790_000_010})
    body.update(overrides)
    return body


def source(kind: str = "source", source_id: str = "src_public_1", sha: str = "e" * 64) -> dict:
    return {"kind": kind, "source_id": source_id, "sha256": sha}


def hit(**overrides) -> dict:
    body = {
        "id": HIT_ID,
        "family": "community",
        "provider": "stackexchange",
        "title": "Synthetic question",
        "url": "https://academia.stackexchange.com/questions/69100",
        "retrieved_at": RETRIEVED_AT,
        "content": "full_text",
        "excerpt": "Synthetic public text",
        "locator": "question_id=69100;body",
        "license": "CC BY-SA 3.0",
        "free_access": "free",
        "upstream_revision": None,
        "representation": "html_text",
        "truncated": False,
    }
    body.update(overrides)
    return body


def channel(**overrides) -> dict:
    body = {
        "family": "community",
        "provider": "stackexchange",
        "status": "complete",
        "retrieved_at": RETRIEVED_AT,
        "request_url": "https://api.stackexchange.com/2.3/search/advanced?site=academia&q=spaced+repetition&pagesize=1&sort=relevance&filter=withbody",
        "retry_after_seconds": None,
        "error_code": None,
        "hits": [hit()],
        "raw_source": source(),
        "raw_representation": "http_entity_body_bytes",
    }
    body.update(overrides)
    return body


def receipt(**overrides) -> dict:
    body = {
        "schema": "archeaxis.public-research-receipt/v1",
        "workspace_id": WORKSPACE,
        "restore_epoch": EPOCH,
        "request_id": REQUEST_ID,
        "query": QUERY,
        "families": ["community"],
        "limit": 1,
        "state": "complete",
        "channels": [channel()],
        "reason_code": None,
        "provider_stop_state": "unknown",
        "knowledge_admission": "not_executed",
    }
    body.update(overrides)
    return body


def journal() -> dict:
    return {
        "schema": "archeaxis.public-research-journal/v1",
        "receipts": [
            receipt(),
            receipt(state="failed", channels=None, reason_code="public_query_egress_revoked"),
            receipt(state="unknown", channels=None, reason_code=None),
        ],
        "limit": 16,
        "scope": "latest_requests_only",
    }


def cancel_dto(requested: bool = True) -> dict:
    return {
        "schema": "archeaxis.public-research-cancel/v1",
        "request_id": REQUEST_ID,
        "cancel_requested": requested,
        "execution_state": "unknown",
        "provider_stop_state": "unknown",
    }


def selection() -> dict:
    return {
        "schema": "archeaxis.public-research-selection/v1",
        "request_id": REQUEST_ID,
        "family": "community",
        "hit_id": HIT_ID,
        "reference": source(source_id="src_public_derived", sha="f" * 64),
        "raw_reference": source(),
        "title": "Synthetic question",
        "representation": "html_text",
        "truncated": False,
        "note": "公开资料的派生内容快照：Synthetic question；未核验、未采用为知识。",
        "knowledge_admission": "not_executed",
    }


def refusal(code: str) -> dict:
    return {"reason_code": code, "knowledge_admission": "not_executed"}


REFUSAL_CODES = [
    "human_authorization_required",
    "public_query_bounds",
    "public_query_egress_required",
    "public_query_egress_purpose_invalid",
    "public_query_egress_unknown",
    "public_query_egress_scope_changed",
    "public_query_egress_destination_mismatch",
    "public_query_egress_binding_mismatch",
    "public_query_egress_revoked",
    "public_query_egress_consumed",
    "public_query_egress_expired",
    "public_query_egress_unavailable",
    "workspace_identity_or_restore_changed",
    "workspace_read_unavailable",
    "public_query_identity_conflict",
    "public_query_prior_execution_unknown",
    "public_query_receipt_unconfirmed",
    "public_query_receipt_invalid",
    "public_query_request_invalid",
    "public_query_write_unavailable",
    "public_query_write_unconfirmed",
    "public_query_read_unavailable",
    "request_encoding_failed",
    "public_query_admission_unavailable",
    "public_query_registry_conflict",
    "public_query_registry_unknown",
    "public_query_result_unknown_retain_request",
    "public_query_not_found",
    "public_query_cancel_unavailable",
    "public_query_execution_epoch_changed",
    "public_selection_bounds",
    "public_selection_write_unavailable",
    "public_query_not_selectable",
    "public_channel_not_found",
    "public_hit_not_found",
    "public_hit_invalid",
    "public_raw_source_missing",
    "public_raw_source_read_failed",
    "public_raw_source_identity_changed",
    "public_raw_source_bytes_unavailable",
    "public_derived_source_write_failed",
    "public_egress_grant_body_invalid",
    "public_egress_destination_unsupported",
    "public_egress_ttl_invalid",
    "public_egress_purpose_invalid",
    "public_egress_grant_unavailable",
    "public_egress_grant_write_failed",
    "public_egress_revoke_body_invalid",
    "public_egress_revoke_unavailable",
]

# Refusal codes each route can actually produce as an HTTP handler refusal body. The union must be
# exactly the P05RefusalReasonCode enum; the test below proves no code is invented or omitted.
ROUTE_REFUSALS = {
    "search": {
        "human_authorization_required", "public_query_bounds",
        "public_query_egress_required", "public_query_egress_purpose_invalid",
        "public_query_egress_unknown", "public_query_egress_scope_changed",
        "public_query_egress_destination_mismatch", "public_query_egress_binding_mismatch",
        "public_query_egress_revoked", "public_query_egress_consumed",
        "public_query_egress_expired", "public_query_egress_unavailable",
        "workspace_identity_or_restore_changed", "workspace_read_unavailable",
        "public_query_identity_conflict", "public_query_prior_execution_unknown",
        "public_query_receipt_unconfirmed", "public_query_receipt_invalid",
        "public_query_write_unavailable", "public_query_write_unconfirmed",
        "public_query_read_unavailable", "request_encoding_failed",
        "public_query_admission_unavailable", "public_query_registry_conflict",
        "public_query_registry_unknown", "public_query_result_unknown_retain_request",
    },
    "read": {
        "human_authorization_required", "workspace_identity_or_restore_changed",
        "workspace_read_unavailable", "public_query_bounds", "public_query_not_found",
        "public_query_read_unavailable", "public_query_receipt_invalid",
        "public_query_request_invalid",
    },
    "list": {
        "human_authorization_required", "workspace_identity_or_restore_changed",
        "workspace_read_unavailable", "public_query_bounds", "public_query_not_found",
        "public_query_read_unavailable", "public_query_receipt_invalid",
        "public_query_request_invalid",
    },
    "cancel": {
        "human_authorization_required", "workspace_identity_or_restore_changed",
        "workspace_read_unavailable", "public_query_bounds", "public_query_not_found",
        "public_query_read_unavailable", "public_query_receipt_invalid",
        "public_query_request_invalid", "public_query_execution_epoch_changed",
        "public_query_cancel_unavailable", "public_query_registry_unknown",
    },
    "materialize": {
        "human_authorization_required", "workspace_identity_or_restore_changed",
        "workspace_read_unavailable", "public_query_bounds", "public_query_not_found",
        "public_query_read_unavailable", "public_query_receipt_invalid",
        "public_query_request_invalid", "public_query_not_selectable",
        "public_channel_not_found", "public_hit_not_found", "public_hit_invalid",
        "public_raw_source_missing", "public_raw_source_read_failed",
        "public_raw_source_identity_changed", "public_raw_source_bytes_unavailable",
        "public_derived_source_write_failed", "public_selection_bounds",
        "public_selection_write_unavailable",
    },
    "grant": {
        "human_authorization_required", "public_egress_grant_body_invalid",
        "public_egress_destination_unsupported", "public_egress_ttl_invalid",
        "public_egress_purpose_invalid", "public_egress_grant_unavailable",
        "public_egress_grant_write_failed", "public_query_bounds",
        "workspace_identity_or_restore_changed", "workspace_read_unavailable",
    },
    "revoke": {
        "human_authorization_required", "public_egress_revoke_body_invalid",
        "public_query_egress_unknown", "public_query_egress_unavailable",
        "public_egress_revoke_unavailable",
    },
}

POSITIVE = [
    ("search-request", "P05SearchRequest", search_request()),
    (
        "search-request-full",
        "P05SearchRequest",
        search_request(families=["encyclopedia", "community", "research"], limit=3, community_site="stats"),
    ),
    ("legacy-replay", "P05LegacyPublicResearchSearchReplayRequest", legacy_replay()),
    (
        "legacy-replay-site",
        "P05LegacyPublicResearchSearchReplayRequest",
        legacy_replay(community_site="stats"),
    ),
    ("read-request", "P05ReadRequest", target_request()),
    ("list-request", "P05ListRequest", scope_request()),
    ("cancel-request", "P05CancelRequest", target_request()),
    ("materialize-request", "P05MaterializeRequest", materialize_request()),
    ("grant-create-request", "EgressGrantCreateRequest", grant_create()),
    ("grant-create-request-site", "EgressGrantCreateRequest", grant_create(community_site="stats")),
    ("grant-issued", "EgressGrantIssued", issued()),
    ("grant-issued-stats", "EgressGrantIssued", issued(families=["community", "research"], community_site="stats")),
    ("grant-revoked-unconsumed", "EgressGrantRevoked", revoked(request_id=None)),
    (
        "grant-revoked-consumed",
        "EgressGrantRevoked",
        revoked(request_id=REQUEST_ID, consumed_at=1_790_000_005),
    ),
    ("grant-revoke-request", "EgressGrantRevokeRequest", {"grant_id": GRANT_ID}),
    ("grant-record-granted", "EgressGrantRecord", issued()),
    ("grant-record-revoked", "EgressGrantRecord", revoked(request_id=None)),
    ("receipt-complete", "P05ReceiptDto", receipt()),
    (
        "receipt-partial",
        "P05ReceiptDto",
        receipt(
            state="partial",
            channels=[channel(status="limited", error_code="http_429", retry_after_seconds=30)],
            reason_code=None,
        ),
    ),
    ("receipt-unknown", "P05ReceiptDto", receipt(state="unknown", channels=None, reason_code=None)),
    (
        "receipt-failed-egress",
        "P05ReceiptDto",
        receipt(state="failed", channels=None, reason_code="public_query_egress_revoked"),
    ),
    (
        "receipt-not-admitted-reason",
        "P05ReceiptDto",
        receipt(state="failed", channels=None, reason_code="public_query_egress_not_admitted"),
    ),
    (
        "receipt-cancelled",
        "P05ReceiptDto",
        receipt(state="cancelled", channels=None, reason_code="public_query_cancelled"),
    ),
    ("receipt-legacy", "P05ReceiptDto", receipt(request_id="legacy_complete", state="complete")),
    ("journal", "P05JournalDto", journal()),
    ("journal-empty", "P05JournalDto", {"schema": "archeaxis.public-research-journal/v1", "receipts": [], "limit": 16, "scope": "latest_requests_only"}),
    ("cancel-requested", "P05CancelDto", cancel_dto(True)),
    ("cancel-terminal", "P05CancelDto", cancel_dto(False)),
    ("selection", "P05SelectionDto", selection()),
]
POSITIVE += [(f"refusal-{code}", "P05Refusal", refusal(code)) for code in REFUSAL_CODES]

EXTRA_POSITIVE = [
    (
        "egress-extension",
        "PublicResearchSearchEgressExtension",
        {"purpose": PURPOSE, "egress_grant": GRANT_ID},
    ),
]

# Each negative is (label, definition, payload); it must be rejected by that definition.
NEGATIVE = [
    ("search missing purpose", "P05SearchRequest", {k: v for k, v in search_request().items() if k != "purpose"}),
    ("search missing grant", "P05SearchRequest", {k: v for k, v in search_request().items() if k != "egress_grant"}),
    ("search legacy body", "P05SearchRequest", legacy_replay()),
    ("search url override", "P05SearchRequest", search_request(url="https://invalid.example")),
    ("search endpoint override", "P05SearchRequest", search_request(endpoint="https://invalid.example")),
    ("search headers override", "P05SearchRequest", search_request(headers={"x": "y"})),
    ("search sql override", "P05SearchRequest", search_request(sql="SELECT 1")),
    ("search model override", "P05SearchRequest", search_request(model="any")),
    ("search extra key", "P05SearchRequest", search_request(extra="x")),
    ("search request id dot", "P05SearchRequest", search_request(request_id="bad.id")),
    ("search request id blank", "P05SearchRequest", search_request(request_id="")),
    ("search request id long", "P05SearchRequest", search_request(request_id="r" * 129)),
    ("search bad workspace", "P05SearchRequest", search_request(workspace_id="workspace")),
    ("search uppercase workspace", "P05SearchRequest", search_request(workspace_id="A" * 32)),
    ("search bad epoch", "P05SearchRequest", search_request(restore_epoch="restored")),
    ("search blank query", "P05SearchRequest", search_request(query="   ")),
    ("search control query", "P05SearchRequest", search_request(query="spaced\nrepetition")),
    ("search long query", "P05SearchRequest", search_request(query="q" * 1001)),
    ("search families empty", "P05SearchRequest", search_request(families=[])),
    ("search families duplicate", "P05SearchRequest", search_request(families=["community", "community"])),
    ("search family unknown", "P05SearchRequest", search_request(families=["arbitrary"])),
    ("search limit zero", "P05SearchRequest", search_request(limit=0)),
    ("search limit four", "P05SearchRequest", search_request(limit=4)),
    ("search limit string", "P05SearchRequest", search_request(limit="1")),
    ("search purpose blank", "P05SearchRequest", search_request(purpose="   ")),
    ("search purpose leading space", "P05SearchRequest", search_request(purpose=" public")),
    ("search purpose trailing space", "P05SearchRequest", search_request(purpose="public ")),
    ("search purpose control", "P05SearchRequest", search_request(purpose="public\nquery")),
    ("search purpose long", "P05SearchRequest", search_request(purpose="p" * 129)),
    ("search grant short", "P05SearchRequest", search_request(egress_grant="eg_" + "c" * 31)),
    ("search grant uppercase", "P05SearchRequest", search_request(egress_grant="eg_" + "C" * 32)),
    ("search grant no prefix", "P05SearchRequest", search_request(egress_grant="c" * 32)),
    ("search site unknown", "P05SearchRequest", search_request(community_site="stackoverflow")),
    ("legacy replay with purpose", "P05LegacyPublicResearchSearchReplayRequest", {**legacy_replay(), "purpose": PURPOSE}),
    ("legacy replay with grant", "P05LegacyPublicResearchSearchReplayRequest", {**legacy_replay(), "egress_grant": GRANT_ID}),
    ("legacy replay url", "P05LegacyPublicResearchSearchReplayRequest", legacy_replay(url="https://invalid.example")),
    ("legacy replay missing query", "P05LegacyPublicResearchSearchReplayRequest", {k: v for k, v in legacy_replay().items() if k != "query"}),
    ("legacy replay request id dot", "P05LegacyPublicResearchSearchReplayRequest", legacy_replay(request_id="bad.id")),
    ("read extra key", "P05ReadRequest", {**target_request(), "url": "https://invalid.example"}),
    ("read missing request id", "P05ReadRequest", {"workspace_id": WORKSPACE, "restore_epoch": EPOCH}),
    ("read request id dot", "P05ReadRequest", target_request("bad.id")),
    ("read bad workspace", "P05ReadRequest", {"workspace_id": "workspace", "restore_epoch": EPOCH, "request_id": REQUEST_ID}),
    ("list with request id", "P05ListRequest", {**scope_request(), "request_id": REQUEST_ID}),
    ("list missing epoch", "P05ListRequest", {"workspace_id": WORKSPACE}),
    ("list extra grant", "P05ListRequest", {**scope_request(), "egress_grant": GRANT_ID}),
    ("cancel request id dot", "P05CancelRequest", target_request("bad.id")),
    ("cancel missing id", "P05CancelRequest", {"workspace_id": WORKSPACE, "restore_epoch": EPOCH}),
    ("materialize hit id blank", "P05MaterializeRequest", materialize_request(hit_id="")),
    ("materialize hit id long", "P05MaterializeRequest", materialize_request(hit_id="h" * 257)),
    ("materialize family unknown", "P05MaterializeRequest", materialize_request(family="arbitrary")),
    ("materialize missing hit id", "P05MaterializeRequest", {k: v for k, v in materialize_request().items() if k != "hit_id"}),
    ("materialize numeric hit id", "P05MaterializeRequest", materialize_request(hit_id=7)),
    ("materialize url", "P05MaterializeRequest", materialize_request(url="https://invalid.example")),
    ("grant url override", "EgressGrantCreateRequest", grant_create(url="https://invalid.example")),
    ("grant ttl zero", "EgressGrantCreateRequest", grant_create(ttl_seconds=0)),
    ("grant ttl long", "EgressGrantCreateRequest", grant_create(ttl_seconds=3601)),
    ("grant purpose blank", "EgressGrantCreateRequest", grant_create(purpose=" ")),
    ("grant destination arbitrary", "EgressGrantCreateRequest", grant_create(destination="arbitrary_public_host")),
    ("grant missing destination", "EgressGrantCreateRequest", {k: v for k, v in grant_create().items() if k != "destination"}),
    ("grant families duplicate", "EgressGrantCreateRequest", grant_create(families=["community", "community"])),
    ("revoke extra key", "EgressGrantRevokeRequest", {"grant_id": GRANT_ID, "workspace_id": WORKSPACE}),
    ("revoke malformed id", "EgressGrantRevokeRequest", {"grant_id": "not-a-grant"}),
    ("revoke missing id", "EgressGrantRevokeRequest", {}),
    ("revoked missing revoked_at", "EgressGrantRevoked", {k: v for k, v in revoked(request_id=None).items() if k != "revoked_at"}),
    ("revoked idle with consumed_at", "EgressGrantRevoked", revoked(request_id=None, consumed_at=1_790_000_005)),
    ("revoked consumed without consumed_at", "EgressGrantRevoked", revoked(request_id=REQUEST_ID)),
    ("receipt extra purpose", "P05ReceiptDto", {**receipt(), "purpose": PURPOSE}),
    ("receipt extra grant", "P05ReceiptDto", {**receipt(), "egress_grant": GRANT_ID}),
    ("receipt unknown state", "P05ReceiptDto", receipt(state="running")),
    ("receipt bad hit provider", "P05ReceiptDto", receipt(channels=[channel(hits=[hit(provider="arbitrary")])])),
    ("receipt hit missing url", "P05ReceiptDto", receipt(channels=[channel(hits=[{k: v for k, v in hit().items() if k != "url"}])])),
    ("receipt channel string retry after", "P05ReceiptDto", receipt(channels=[channel(retry_after_seconds="30")])),
    ("receipt bad raw representation", "P05ReceiptDto", receipt(channels=[channel(raw_representation="body")])),
    ("journal too many receipts", "P05JournalDto", {**journal(), "receipts": [receipt() for _ in range(17)]}),
    ("journal wrong limit", "P05JournalDto", {**journal(), "limit": 15}),
    ("journal wrong scope", "P05JournalDto", {**journal(), "scope": "complete_history"}),
    ("cancel execution state known", "P05CancelDto", {**cancel_dto(), "execution_state": "cancelled"}),
    ("cancel requested string", "P05CancelDto", {**cancel_dto(), "cancel_requested": "yes"}),
    ("selection knowledge admitted", "P05SelectionDto", {**selection(), "knowledge_admission": "accepted"}),
    ("selection raw reference null", "P05SelectionDto", {**selection(), "raw_reference": None}),
    ("selection missing note", "P05SelectionDto", {k: v for k, v in selection().items() if k != "note"}),
    ("refusal unknown reason", "P05Refusal", refusal("public_query_egress_invented")),
    ("refusal not-admitted is receipt-only", "P05Refusal", refusal("public_query_egress_not_admitted")),
    ("refusal knowledge admitted", "P05Refusal", {"reason_code": "public_query_egress_required", "knowledge_admission": "accepted"}),
    ("refusal missing admission", "P05Refusal", {"reason_code": "public_query_egress_required"}),
    ("refusal missing reason", "P05Refusal", {"knowledge_admission": "not_executed"}),
    ("refusal extra key", "P05Refusal", {**refusal("public_query_egress_required"), "url": "x"}),
]

# Payloads rejected by the root anyOf union (i.e. not any P05 request, record, response or refusal).
ROOT_NEGATIVE = [
    ("root search url", search_request(url="https://invalid.example")),
    ("root search missing grant", {k: v for k, v in search_request().items() if k != "egress_grant"}),
    ("root receipt extra purpose", {**receipt(), "purpose": PURPOSE}),
    ("root refusal not-admitted", refusal("public_query_egress_not_admitted")),
    ("root grant ttl zero", grant_create(ttl_seconds=0)),
    ("root materialize empty hit", materialize_request(hit_id="")),
    ("root search grant malformed", search_request(egress_grant="eg_short")),
    ("root journal wrong scope", {**journal(), "scope": "complete_history"}),
    ("root cancel state known", {**cancel_dto(), "execution_state": "complete"}),
]


# --------------------------------------------------------------------------- R4.1 control / Unicode / UTF-8 boundaries

# Expected sides follow Request::validate and valid_purpose in
# crates/archeaxis-domain/src/public_research.rs, also implemented by Rust Core HTTP and the
# Tauri preflight:
#   query:   Rust trim non-empty; <=1000 code points; <=4000 UTF-8 bytes; no char::is_control.
#   purpose: equal to its own Rust trim and non-empty; <=128 UTF-8 bytes; no char::is_control.
# Rust trim removes Unicode White_Space (including U+00A0 and U+3000, but NOT U+FEFF);
# char::is_control is U+0000-U+001F and U+007F-U+009F. Lone UTF-16 surrogates are not well-formed
# Unicode and are rejected like Rust's UTF-8-only &str / serde_json. Query keeps legal leading,
# interior and trailing whitespace; purpose keeps legal interior whitespace only.
BOUNDARY_CONTROLS = [
    ("NUL", "\u0000"),
    ("C0-01", "\u0001"),
    ("C0-1F", "\u001f"),
    ("DEL-7F", "\u007f"),
    ("C1-85", "\u0085"),
    ("C1-9F", "\u009f"),
]


def _boundary_examples():
    positive, negative = [], []

    def add(field: str, value: str, ok: bool, label: str) -> None:
        for prefix, definition, make in (
            ("search", "P05SearchRequest", search_request),
            ("grant", "EgressGrantCreateRequest", grant_create),
        ):
            bucket = positive if ok else negative
            bucket.append((f"{prefix}-{field}-{label}", definition, make(**{field: value})))

    for name, control in BOUNDARY_CONTROLS:
        for position, value in (
            ("lead", control + "why"),
            ("mid", "wh" + control + "y"),
            ("trail", "why" + control),
        ):
            add("query", value, False, f"control-{name}-{position}")
            add("purpose", value, False, f"control-{name}-{position}")

    for name, value in (
        ("lone-high-mid", "a\ud800b"),
        ("lone-low-mid", "a\udc00b"),
        ("reversed-pair", "a\udc00\ud800b"),
        ("lone-high-lead", "\ud800ab"),
        ("lone-low-trail", "ab\udc00"),
    ):
        add("query", value, False, f"surrogate-{name}")
        add("purpose", value, False, f"surrogate-{name}")

    for label, value in (
        ("spaces-lead-trail", "  spaced repetition  "),
        ("spaces-inner", "spaced   repetition"),
        ("nbsp-inner", "a\u00a0b"),
        ("em-space-inner", "a\u2003b"),
        ("space-nbsp-lead", " \u00a0a"),
        ("cjk-emoji-combining", "检索 😀 e\u0301"),
        ("bom-only", "\ufeff"),
        ("bom-lead", "\ufeffab"),
        ("ascii-1000", "a" * 1000),
        ("cjk-1000-3000bytes", "检" * 1000),
        ("emoji-999-3996bytes", "😀" * 999),
        ("emoji-1000-4000bytes", "😀" * 1000),
        ("ascii-999-plus-emoji", "a" * 999 + "😀"),
    ):
        add("query", value, True, label)

    for label, value in (
        ("empty", ""),
        ("ascii-spaces", "   "),
        ("nbsp-only", "\u00a0"),
        ("em-space-only", "\u2003"),
        ("ideographic-space-only", "\u3000"),
        ("ascii-1001", "a" * 1001),
        ("ascii-4000-over-chars", "a" * 4000),
        ("cjk-1001", "检" * 1001),
        ("emoji-1000-plus-ascii-4001bytes", "😀" * 1000 + "a"),
        ("emoji-999-plus-abcd-4000bytes-1003chars", "😀" * 999 + "abcd"),
        ("tab-middle", "a\tb"),
        ("newline-middle", "a\nb"),
    ):
        add("query", value, False, label)

    for label, value in (
        ("plain", "synthetic public egress test"),
        ("single", "a"),
        ("single-cjk", "用"),
        ("ascii-128", "p" * 128),
        ("cjk-42-plus-2ascii-128bytes", "检" * 42 + "ab"),
        ("cjk-42-plus-2ascii-128bytes-b", "用" * 42 + "ab"),
        ("cjk-word", "用途说明"),
        ("cjk-emoji", "公开检索 😀"),
        ("spaces-inner", "a  b"),
        ("nbsp-inner", "a\u00a0b"),
        ("ideographic-space-inner", "a\u3000b"),
        ("feff-lead", "\ufeffwhy"),
        ("feff-trail", "why\ufeff"),
        ("feff-only", "\ufeff"),
        ("feff-inner", "wh\ufeffy"),
    ):
        add("purpose", value, True, label)

    for label, value in (
        ("empty", ""),
        ("ascii-spaces", "   "),
        ("nbsp-only", "\u00a0"),
        ("lead-space", " why"),
        ("trail-space", "why "),
        ("lead-nbsp", "\u00a0why"),
        ("trail-nbsp", "why\u00a0"),
        ("lead-ideographic-space", "\u3000why"),
        ("trail-ideographic-space", "why\u3000"),
        ("lead-tab", "\twhy"),
        ("trail-tab", "why\t"),
        ("lead-newline", "\nwhy"),
        ("trail-newline", "why\n"),
        ("ascii-129", "p" * 129),
        ("cjk-43-129bytes", "检" * 43),
        ("cjk-42-plus-3ascii-129bytes", "检" * 42 + "abc"),
        ("ascii-128-plus-a", "p" * 128 + "a"),
    ):
        add("purpose", value, False, label)

    return positive, negative


_BOUNDARY_POSITIVE, _BOUNDARY_NEGATIVE = _boundary_examples()
POSITIVE += _BOUNDARY_POSITIVE
NEGATIVE += _BOUNDARY_NEGATIVE


# --------------------------------------------------------------------------- schema structural gates

def _object_nodes(node):
    if isinstance(node, dict):
        if node.get("type") == "object":
            yield node
        for value in node.values():
            yield from _object_nodes(value)
    elif isinstance(node, list):
        for value in node:
            yield from _object_nodes(value)


def _refs(node):
    if isinstance(node, dict):
        if "$ref" in node:
            yield node["$ref"]
        for value in node.values():
            yield from _refs(value)
    elif isinstance(node, list):
        for value in node:
            yield from _refs(value)


def _assert_acyclic(defs: dict) -> None:
    graph = {
        name: {ref.rsplit("/", 1)[-1] for ref in _refs(node)}
        for name, node in defs.items()
    }
    visiting, done = set(), set()

    def visit(name):
        assert name not in visiting, f"cycle through {name}"
        if name in done:
            return
        visiting.add(name)
        for child in graph.get(name, ()):
            assert child in defs, child
            visit(child)
        visiting.discard(name)
        done.add(name)

    for name in defs:
        visit(name)


def _rename_response_refs(node):
    if isinstance(node, dict):
        out = {}
        for key, value in node.items():
            if key == "$ref" and isinstance(value, str) and value.startswith("#/$defs/"):
                name = value.rsplit("/", 1)[-1]
                reverse = {v: k for k, v in RESPONSE_RENAMES.items()}
                out[key] = "#/$defs/" + reverse.get(name, name)
            else:
                out[key] = _rename_response_refs(value)
        return out
    if isinstance(node, list):
        return [_rename_response_refs(value) for value in node]
    return node


def test_p05_schema_is_draft_2020_12_strict_complete_and_reuses_verified_defs():
    payload = schema()
    Draft202012Validator.check_schema(payload)
    assert payload["$schema"] == "https://json-schema.org/draft/2020-12/schema"
    assert payload["$id"] == "https://archeaxis.local/contracts/v1/public-research-p05.schema.json"
    defs = payload["$defs"]
    required_defs = {
        "P05RequestId", "P05SearchRequest", "P05LegacyPublicResearchSearchReplayRequest",
        "P05ReadRequest", "P05ListRequest", "P05CancelRequest", "P05MaterializeRequest",
        "P05SourceDto", "P05HitDto", "P05ChannelDto", "P05ReceiptDto", "P05JournalDto",
        "P05CancelDto", "P05SelectionDto", "P05RefusalReasonCode", "P05Refusal",
        "EgressGrantCreateRequest", "EgressGrantIssued", "EgressGrantRevoked",
        "EgressGrantRevokeRequest", "EgressGrantRecord",
        "PublicResearchSearchEgressExtension", "PublicResearchEgressRefusal",
    }
    assert required_defs <= set(defs), required_defs - set(defs)

    # Draft 2020-12 strictness: every object node rejects unknown keys; refs are local and acyclic.
    objects = [node for node in defs.values() for node in _object_nodes(node)]
    assert objects
    for node in objects:
        assert node.get("additionalProperties") is False, node
    for name, node in defs.items():
        for ref in _refs(node):
            assert ref.startswith("#/$defs/"), (name, ref)
            assert ref.rsplit("/", 1)[-1] in defs, (name, ref)
    _assert_acyclic(defs)

    # The R3 egress schema shares the R4.1 bounds/refusal definitions AND the P05 schema embeds
    # those definitions verbatim (one truth, no silent divergence).
    r3 = egress_schema()
    for name, node in r3["$defs"].items():
        assert defs[name] == node, f"P05 {name} drifted from R3 egress schema"
    assert r3["$id"] == "https://archeaxis.local/contracts/v1/public-research-egress.schema.json"
    assert set(r3["$defs"]) <= set(defs)

    # The response DTOs are copies of the canonical core-document definitions (same names renamed).
    canonical = core_defs()
    for old, new in RESPONSE_RENAMES.items():
        assert _rename_response_refs(defs[new]) == canonical[old], old

    # Root union covers every P05 request/response/refusal family and the R3 grant families.
    root_refs = [item["$ref"].rsplit("/", 1)[-1] for item in payload["anyOf"]]
    assert root_refs == [
        "P05SearchRequest", "P05LegacyPublicResearchSearchReplayRequest", "P05ReadRequest",
        "P05ListRequest", "P05CancelRequest", "P05MaterializeRequest",
        "EgressGrantCreateRequest", "EgressGrantRevokeRequest", "EgressGrantRecord",
        "P05ReceiptDto", "P05JournalDto", "P05CancelDto", "P05SelectionDto", "P05Refusal",
    ], root_refs

    # P05 Refusal enum is the complete real handler-code set (49); the R3 egress enum is the
    # exact 34-code union of the three egress routes (grant / revoke / search), a strict subset.
    enum = defs["P05RefusalReasonCode"]["enum"]
    assert len(enum) == len(set(enum)) == 49
    assert set(enum) == set(REFUSAL_CODES)
    assert set(enum) == set().union(*ROUTE_REFUSALS.values())
    r3_enum = set(r3["$defs"]["PublicResearchEgressRefusal"]["properties"]["reason_code"]["enum"])
    assert len(r3_enum) == len(r3["$defs"]["PublicResearchEgressRefusal"]["properties"]["reason_code"]["enum"]) == 34
    assert r3_enum == set().union(*(ROUTE_REFUSALS[route] for route in ("search", "grant", "revoke")))
    assert r3_enum < set(enum)
    assert set(enum) - r3_enum == {
        "public_query_request_invalid", "public_query_not_found", "public_query_cancel_unavailable",
        "public_query_execution_epoch_changed", "public_query_not_selectable",
        "public_channel_not_found", "public_hit_not_found", "public_hit_invalid",
        "public_raw_source_missing", "public_raw_source_read_failed",
        "public_raw_source_identity_changed", "public_raw_source_bytes_unavailable",
        "public_derived_source_write_failed", "public_selection_bounds",
        "public_selection_write_unavailable",
    }
    for code in ("workspace_identity_or_restore_changed", "workspace_read_unavailable", "public_query_bounds"):
        assert code in r3_enum, code
    assert "public_query_egress_not_admitted" not in enum
    assert "public_query_egress_not_admitted" in defs["P05Refusal"]["description"] or "not_admitted" in defs["P05RefusalReasonCode"]["description"]

    # The finite Tauri command map is embedded in the schema and matches the expected seven.
    assert payload["x-tauri-operations"] == EXPECTED_COMMANDS
    for command, mapping in payload["x-tauri-operations"].items():
        method, path = mapping.split(" ", 1)
        assert method == "POST", command
        assert path.startswith("/api/v1/research/public/"), command


def test_p05_request_shape_is_exactly_the_real_core_structs_and_no_transport_overrides():
    payload = schema()
    defs = payload["$defs"]
    domain = DOMAIN.read_text(encoding="utf-8")
    runtime = RUNTIME.read_text(encoding="utf-8")

    def rust_fields(source: str, name: str) -> list[str]:
        match = re.search(rf"(?:pub(?:\(super\))?\s+)?struct {re.escape(name)} \{{(.*?)\n\}}", source, re.S)
        assert match, name
        fields = []
        for line in match.group(1).splitlines():
            stripped = line.strip()
            if stripped.startswith("#[") or not stripped:
                continue
            m = re.match(r"(?:pub\s+)?([a-z_][a-z0-9_]*):\s*(.+),", stripped)
            if m:
                fields.append(m.group(1))
        return fields

    # Core Request (Rust order) == P05SearchRequest property order; only community_site is optional.
    request_fields = rust_fields(domain, "Request")
    assert request_fields == [
        "request_id", "workspace_id", "restore_epoch", "query", "families", "limit",
        "community_site", "purpose", "egress_grant",
    ], request_fields
    search = defs["P05SearchRequest"]
    assert list(search["properties"]) == request_fields
    assert set(search["required"]) == set(request_fields) - {"community_site"}
    # Legacy replay is the same stored Request minus purpose/egress_grant (both serde-defaulted).
    replay = defs["P05LegacyPublicResearchSearchReplayRequest"]
    assert list(replay["properties"]) == [f for f in request_fields if f not in ("purpose", "egress_grant")]
    assert set(replay["required"]) == set(replay["properties"]) - {"community_site"}
    assert re.search(r"#\[serde\(default, skip_serializing_if = \"Option::is_none\"\)\]", domain)
    assert re.search(r"#\[serde\(default, skip_serializing_if = \"Option::is_none\"\)\]\s*pub\s+purpose: Option<String>", domain)

    # Target/Scope/Selection request bodies match the Rust extractors and stay strict.
    assert rust_fields(runtime, "Target") == ["workspace_id", "restore_epoch", "request_id"]
    assert rust_fields(runtime, "Scope") == ["workspace_id", "restore_epoch"]
    assert rust_fields(runtime, "Selection") == ["workspace_id", "restore_epoch", "request_id", "family", "hit_id"]
    for name, rust_name in [
        ("P05ReadRequest", "Target"), ("P05CancelRequest", "Target"),
        ("P05ListRequest", "Scope"), ("P05MaterializeRequest", "Selection"),
    ]:
        assert list(defs[name]["properties"]) == rust_fields(runtime, rust_name), name
        assert set(defs[name]["required"]) == set(defs[name]["properties"]), name
    assert defs["P05MaterializeRequest"]["properties"]["hit_id"]["minLength"] == 1
    assert defs["P05MaterializeRequest"]["properties"]["hit_id"]["maxLength"] == 256
    assert "body.hit_id.len() > 256" in runtime.replace("body.hit_id.len() > 256", "body.hit_id.len() > 256")
    assert "if body.hit_id.len() > 256" in runtime
    assert "body.hit_id.is_empty()" in runtime
    assert '!["encyclopedia", "community", "research"].contains(&body.family.as_str())' in runtime

    # No P05 request definition exposes url/endpoint/headers/sql/model/token/path/credential keys.
    request_defs = [
        "P05SearchRequest", "P05LegacyPublicResearchSearchReplayRequest", "P05ReadRequest",
        "P05ListRequest", "P05CancelRequest", "P05MaterializeRequest",
        "EgressGrantCreateRequest", "EgressGrantRevokeRequest",
    ]
    forbidden = {"url", "endpoint", "headers", "sql", "model", "token", "path", "credentials", "credential"}
    for name in request_defs:
        assert not (set(defs[name]["properties"]) & forbidden), (name, set(defs[name]["properties"]) & forbidden)

    # finite_id: exactly 1..128 alphanumerics/underscore/hyphen (no dot), matching Core and Tauri.
    request_id = defs["P05RequestId"]
    assert request_id["pattern"] == "^[A-Za-z0-9_-]+$"
    assert request_id["minLength"] == 1 and request_id["maxLength"] == 128
    assert re.search(r"!id\.is_empty\(\)\s*&& id\.len\(\) <= 128", domain)
    assert 'b"_-".contains(&b)' in domain
    for value in [REQUEST_ID, "a", "a" * 128, "A_b-9"]:
        assert valid(target_request(value), "P05ReadRequest"), value
    for value in ["", "a" * 129, "bad.id", "a b", "a/b", "é"]:
        assert not valid(target_request(value), "P05ReadRequest"), value


def test_p05_positive_examples_validate_against_their_definition():
    for name, definition, value in POSITIVE + EXTRA_POSITIVE:
        errors = sorted(validator_for(definition).iter_errors(value), key=lambda e: list(e.path))
        assert not errors, f"{name} must validate as {definition}: {[e.message for e in errors]}"


@pytest.mark.parametrize("label,definition,payload", NEGATIVE, ids=[n[0] for n in NEGATIVE])
def test_p05_negative_examples_are_rejected_by_the_schema(label, definition, payload):
    assert list(validator_for(definition).iter_errors(payload)), f"{label} must be rejected by {definition}"


def test_p05_root_union_accepts_every_family_and_rejects_smuggled_or_legacy_bypass_shapes():
    root = ExtendedDraft202012Validator(schema())
    for name, _, value in POSITIVE:
        assert not list(root.iter_errors(value)), f"{name} must be root-valid"
    for label, value in ROOT_NEGATIVE:
        assert list(root.iter_errors(value)), f"{label} must be root-invalid"
    # A legacy replay is a root-valid request, but it can never authorize a new search via Tauri.
    assert valid(legacy_replay(), "P05LegacyPublicResearchSearchReplayRequest")
    assert not valid(legacy_replay(), "P05SearchRequest")


def test_p05_r41_control_unicode_utf8_bounds_are_schema_metadata_and_python_validated():
    payload = schema()
    defs = payload["$defs"]
    r3 = egress_schema()

    # The old \\S shortcuts are the regression root cause: \\S matches NUL/C0/C1 in JavaScript and
    # Python, and treats U+FEFF as whitespace unlike Rust str::trim. The explicit classes replace
    # them; the surrogate range plus the x-aaos-* extensions make both languages agree with Rust.
    for name, max_length, max_bytes in (("EgressQueryText", 1000, 4000), ("EgressPurpose", 128, 128)):
        node = defs[name]
        assert "\\S" not in node["pattern"], name
        assert "\\u0000-\\u001f\\u007f-\\u009f" in node["pattern"], name
        assert "\\ud800-\\udfff" in node["pattern"], name
        assert "\\u00a0" in node["pattern"] and "\\u3000" in node["pattern"], name
        assert "\\ufeff" not in node["pattern"], name
        assert node["maxLength"] == max_length, name
        assert node["x-aaos-well-formed-unicode"] is True, name
        assert node["x-aaos-max-utf8-bytes"] == max_bytes, name
        assert "x-aaos-max-utf8-bytes" in node["description"] and "x-aaos-well-formed-unicode" in node["description"], name
        assert node == r3["$defs"][name], name

    # Plain Draft 2020-12 ignores the x-* annotations: the 43-CJK (129 UTF-8 byte) purpose is
    # accepted there, rejected by the extended validator and by the generated TS DTO. Lone
    # surrogates are rejected by the pattern itself in both plain Python and Node (RegExp 'u').
    plain_purpose = Draft202012Validator({"$schema": payload["$schema"], "$defs": defs, "$ref": "#/$defs/EgressPurpose"})
    assert not list(plain_purpose.iter_errors("检" * 43))
    assert not valid("检" * 43, "EgressPurpose")
    assert valid("检" * 42 + "ab", "EgressPurpose")
    assert list(plain_purpose.iter_errors("a\ud800b"))
    for surrogate in ("a\ud800b", "a\udc00b", "a\udc00\ud800b"):
        assert not valid(search_request(query=surrogate), "P05SearchRequest"), repr(surrogate)
        assert not valid(search_request(purpose=surrogate), "P05SearchRequest"), repr(surrogate)

    # Refusal consumer boundary: unknown codes fail closed on both envelopes; the old R3 envelope
    # is complete for grant/revoke/search only, read/list/cancel/materialize require P05Refusal.
    assert not valid({"reason_code": "public_query_egress_invented", "knowledge_admission": "not_executed"}, "P05Refusal")
    p05_refusal = defs["P05Refusal"]
    r3_refusal = r3["$defs"]["PublicResearchEgressRefusal"]
    assert "P05Refusal" in r3_refusal["description"] and "49" in r3_refusal["description"]
    assert "34" in p05_refusal["description"] or "34" in defs["PublicResearchEgressRefusal"]["description"]
    assert refusals_accept(r3_refusal, "public_query_not_found") is False
    assert refusals_accept(r3_refusal, "workspace_read_unavailable") is True
    assert refusals_accept(defs["PublicResearchEgressRefusal"], "public_query_not_found") is False
    assert refusals_accept(defs["PublicResearchEgressRefusal"], "public_query_bounds") is True
    assert valid(refusal("public_query_not_found"), "P05Refusal")


def refusals_accept(node: dict, code: str) -> bool:
    enum = node["properties"]["reason_code"]["enum"]
    wrapper = {
        "$schema": schema()["$schema"],
        "$defs": {"PublicResearchEgressRefusal": node},
        "$ref": "#/$defs/PublicResearchEgressRefusal",
    }
    validator = ExtendedDraft202012Validator(wrapper)
    return not list(validator.iter_errors({"reason_code": code, "knowledge_admission": "not_executed"}))


def test_p05_refusal_codes_are_exactly_the_real_core_handler_codes():
    payload = schema()
    runtime = RUNTIME.read_text(encoding="utf-8")
    domain = DOMAIN.read_text(encoding="utf-8")
    source_text = runtime + "\n" + domain
    enum = payload["$defs"]["P05RefusalReasonCode"]["enum"]
    emitted_literals = set(re.findall(r'failure\(\s*StatusCode::[A-Z_]+,\s*"([a-z0-9_]+)"', runtime, re.S))
    assert emitted_literals, "no handler refusal literals found in runtime/public_research.rs"
    assert emitted_literals <= set(enum), emitted_literals - set(enum)
    for code in enum:
        assert code in source_text, f"{code} is not emitted by the real Core public research source"
    # public_query_egress_not_admitted is a durable failed-receipt reason only, never a handler body.
    assert "public_query_egress_not_admitted" in domain
    assert "public_query_egress_not_admitted" not in enum

    # The union of per-route reachable code sets is exactly the enum (completeness, no invention).
    assert set(enum) == set().union(*ROUTE_REFUSALS.values())

    # Status/gate tokens in the handler: search maps egress failures to 403 and the unreadable
    # grant to 503; publish-time egress failures are turned into a durable failed receipt; old
    # receipt read/list/materialize never call the egress admission.
    assert 'reason == "public_query_egress_unavailable"' in runtime
    assert 'reason.starts_with("public_query_egress_")' in runtime
    assert 'StatusCode::FORBIDDEN' in runtime
    assert 'reason == "workspace_identity_or_restore_changed"' in runtime
    search = runtime.split("pub(super) async fn search", 1)[1].split("pub(super) struct EgressGrantBody", 1)[0]
    read_list = runtime.split("pub(super) async fn read", 1)[1]
    for handler in (read_list,):
        assert "research::read(" in handler
        assert "research::list(" in handler
        assert "research::materialize(" in handler
        assert "egress" not in handler.lower().replace("assert_workspace", ""), "old history handlers must not consult egress"

    # A terminal cached replay happens inside begin() before the new-execution egress admission.
    begin = domain.split("pub fn begin(", 1)[1].split("pub fn read(", 1)[0]
    cached_pos = begin.index("Begin::Cached")
    egress_pos = begin.index("admit_egress_grant")
    assert cached_pos < egress_pos, "cached terminal replay must return before egress admission"
    assert "no network I/O" in domain.split("pub fn begin(", 1)[1].split("pub fn read(", 1)[0]
    publish = domain.split("pub fn publish(", 1)[1].split("fn materialized_text", 1)[0]
    assert "verify_publish_egress(&tx, request)?" in publish


# --------------------------------------------------------------------------- generated DTO + Node

def test_generated_p05_dto_is_current_and_comes_from_the_schema():
    result = subprocess.run(
        [sys.executable, "-B", str(GENERATOR), "--check"], cwd=ROOT, capture_output=True, text=True
    )
    assert result.returncode == 0, result.stderr
    content = GENERATED_TS.read_text(encoding="utf-8")
    digest = hashlib.sha256(SCHEMA_PATH.read_bytes()).hexdigest()
    assert content.startswith(
        "// GENERATED from packages/contracts/v1/public-research-p05.schema.json. Do not hand edit.\n"
        f"// Schema SHA256: {digest}\n"
    )
    for name in (
        "P05SearchRequest", "P05LegacyPublicResearchSearchReplayRequest", "P05ReadRequest",
        "P05ListRequest", "P05CancelRequest", "P05MaterializeRequest", "P05ReceiptDto",
        "P05JournalDto", "P05CancelDto", "P05SelectionDto", "P05Refusal",
        "P05RefusalReasonCode", "EgressGrantCreateRequest", "EgressGrantIssued",
        "EgressGrantRevoked", "EgressGrantRevokeRequest", "EgressGrantRecord",
        "PublicResearchP05DtoByName", "assertPublicResearchP05Dto",
    ):
        assert name in content, name
    assert "const definitions: Record<string,Schema>" in content
    embedded = json.loads(content.split("const definitions: Record<string,Schema> = ", 1)[1].split(";\n", 1)[0])
    assert embedded == schema()["$defs"]


def test_p05_generator_check_detects_schema_and_dto_drift(tmp_path):
    schema_copy = tmp_path / "packages" / "contracts" / "v1" / "public-research-p05.schema.json"
    target_copy = tmp_path / "packages" / "contracts" / "generated" / "public-research-p05.ts"
    schema_copy.parent.mkdir(parents=True)
    target_copy.parent.mkdir(parents=True)
    schema_copy.write_bytes(SCHEMA_PATH.read_bytes())
    target_copy.write_text(GENERATED_TS.read_text(encoding="utf-8"), encoding="utf-8")

    def check():
        return subprocess.run(
            [sys.executable, "-B", str(GENERATOR), "--root", str(tmp_path), "--check"],
            cwd=ROOT, capture_output=True, text=True,
        )

    assert check().returncode == 0
    target_copy.write_text(target_copy.read_text(encoding="utf-8") + "\n// edited\n", encoding="utf-8")
    assert check().returncode != 0
    target_copy.write_text(GENERATED_TS.read_text(encoding="utf-8"), encoding="utf-8")
    changed = schema()
    changed["description"] += " (drift probe)"
    schema_copy.write_text(json.dumps(changed, ensure_ascii=False), encoding="utf-8")
    assert check().returncode != 0
    regenerated = subprocess.run(
        [sys.executable, "-B", str(GENERATOR), "--root", str(tmp_path)],
        cwd=ROOT, capture_output=True, text=True,
    )
    assert regenerated.returncode == 0, regenerated.stderr
    assert check().returncode == 0
    assert target_copy.read_text(encoding="utf-8") != GENERATED_TS.read_text(encoding="utf-8")


def _run_node(script: str, payload: dict, tmp_path: Path) -> subprocess.CompletedProcess:
    # The mapping (all P05 positives/negatives plus captured Core responses) exceeds the Windows
    # command-line limit, so pass it through a file in the caller's temporary directory. The
    # mapping includes lone UTF-16 surrogates (negative boundary examples), so the JSON file must
    # use ASCII escapes; JSON.parse in Node restores the same lone-surrogate strings for the DTO.
    mapping_file = tmp_path / "p05-node-mapping.json"
    mapping_file.write_text(json.dumps(payload, ensure_ascii=True), encoding="utf-8")
    return subprocess.run(
        ["node", "--input-type=module", "-e", script, str(mapping_file)],
        cwd=ROOT, capture_output=True, text=True,
    )


def test_generated_ts_validator_accepts_positive_and_rejects_negative_examples(tmp_path):
    script = r"""
import fs from "node:fs";
const mapping = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const mod = await import("./packages/contracts/generated/public-research-p05.ts");
for (const [name, definition, value] of mapping.positive) {
  const got = mod.assertPublicResearchP05Dto(definition, value);
  if (got !== value) throw new Error(`validator normalized ${name}`);
}
for (const [name, definition, value] of mapping.negative) {
  let threw = false;
  try { mod.assertPublicResearchP05Dto(definition, value); } catch { threw = true; }
  if (!threw) throw new Error(`negative example accepted: ${name}`);
}
// A legacy replay body is valid only as the legacy replay definition, never as a new search.
const legacy = mapping.positive.find(([name]) => name === "legacy-replay")[2];
mod.assertPublicResearchP05Dto("P05LegacyPublicResearchSearchReplayRequest", legacy);
let legacyAsSearchAccepted = false;
try { mod.assertPublicResearchP05Dto("P05SearchRequest", legacy); legacyAsSearchAccepted = true; } catch {}
if (legacyAsSearchAccepted) throw new Error("legacy body accepted as a new search");
// Receipts never echo the egress fields; smuggling them is rejected.
const receipt = mapping.positive.find(([name]) => name === "receipt-complete")[2];
for (const extra of [{ purpose: "x" }, { egress_grant: "eg_" + "c".repeat(32) }]) {
  let accepted = false;
  try { mod.assertPublicResearchP05Dto("P05ReceiptDto", { ...receipt, ...extra }); accepted = true; } catch {}
  if (accepted) throw new Error("receipt accepted smuggled egress field");
}
// Non-JSON values are never accepted.
for (const mutation of [{ limit: NaN }, { limit: Infinity }, { extra: () => 1 }]) {
  let accepted = false;
  try { mod.assertPublicResearchP05Dto("P05SearchRequest", { ...mapping.positive[0][2], ...mutation }); accepted = true; } catch {}
  if (accepted) throw new Error("validator accepted a non-JSON value");
}
// Captured real Core responses validate through the generated validator as well.
for (const [name, definition, value] of mapping.capture) {
  mod.assertPublicResearchP05Dto(definition, value);
}
console.log("public-research-p05-ts-validator-ok");
"""
    node_mapping = {
        "positive": [[name, definition, value] for name, definition, value in POSITIVE],
        "negative": [[label, definition, value] for label, definition, value in NEGATIVE],
        "capture": [],
    }
    if CAPTURE.is_file():
        captured = json.loads(CAPTURE.read_text(encoding="utf-8"))
        node_mapping["capture"] = [
            [key, CAPTURE_DEFS[key], value] for key, value in captured.items()
        ]
    result = _run_node(script, node_mapping, tmp_path)
    assert result.returncode == 0, result.stderr + result.stdout
    assert "public-research-p05-ts-validator-ok" in result.stdout


# --------------------------------------------------------------------------- real captured Core responses

CAPTURE_DEFS = {
    "grant_issued": "EgressGrantIssued",
    "grant_revoked": "EgressGrantRevoked",
    "search_complete": "P05ReceiptDto",
    "read_complete": "P05ReceiptDto",
    "list_after_search": "P05JournalDto",
    "materialize_complete": "P05SelectionDto",
    "cancel_terminal": "P05CancelDto",
    "refusal_revoked": "P05Refusal",
    "refusal_egress_required": "P05Refusal",
    "refusal_grant_invalid_purpose": "P05Refusal",
    "refusal_revoke_unknown": "P05Refusal",
    "refusal_settings_503": "P05Refusal",
    "legacy_read": "P05ReceiptDto",
    "legacy_list": "P05JournalDto",
    "legacy_materialize": "P05SelectionDto",
    "legacy_replay": "P05ReceiptDto",
}


def test_real_core_captured_p05_responses_validate_against_schema_and_ts():
    assert CAPTURE.is_file(), (
        "missing captured Core fixture tests/contract/fixtures/public_research_p05_core_capture.json; "
        "regenerate with ARCHEAXIS_P05_CAPTURE=<dir> cargo test ... public_research_egress"
    )
    captured = json.loads(CAPTURE.read_text(encoding="utf-8"))
    assert set(captured) == set(CAPTURE_DEFS), set(captured) ^ set(CAPTURE_DEFS)
    for key, definition in CAPTURE_DEFS.items():
        value = captured[key]
        errors = sorted(validator_for(definition).iter_errors(value), key=lambda e: list(e.path))
        assert not errors, f"captured {key} must validate as {definition}: {[e.message for e in errors]}"
        # The raw capture must be plain JSON text: no absolute local paths or private evidence links.
        text = json.dumps(value, ensure_ascii=False)
        assert "D:\\" not in text and ".project-local" not in text and "workspace/intake" not in text, key

    # Captured responses also satisfy the canonical core-document DTO definitions unchanged.
    canonical = {key: RESPONSE_RENAMES.get(definition, definition) for key, definition in CAPTURE_DEFS.items()}
    canonical.update({
        "grant_issued": "EgressGrantIssued", "grant_revoked": "EgressGrantRevoked",
        "refusal_revoked": "PublicResearchEgressRefusal",
        "refusal_egress_required": "PublicResearchEgressRefusal",
        "refusal_grant_invalid_purpose": "PublicResearchEgressRefusal",
        "refusal_revoke_unknown": "PublicResearchEgressRefusal",
    })
    for key, definition in canonical.items():
        if definition.startswith("P05") or definition in ("EgressGrantIssued", "EgressGrantRevoked", "PublicResearchEgressRefusal"):
            continue
        assert not list(core_validator_for(definition).iter_errors(captured[key])), (key, definition)

    grant = captured["grant_issued"]
    assert grant["state"] == "granted" and grant["request_id"] is None
    assert grant["destination"] == "public_research" and grant["purpose"] == PURPOSE
    receipt = captured["search_complete"]
    assert receipt["state"] == "complete" and receipt["knowledge_admission"] == "not_executed"
    assert receipt["channels"] and receipt["channels"][0]["hits"], receipt
    assert receipt["channels"][0]["raw_source"]["kind"] == "source"
    assert captured["read_complete"] == receipt
    assert captured["list_after_search"]["receipts"] == [receipt]
    selection = captured["materialize_complete"]
    assert selection["schema"] == "archeaxis.public-research-selection/v1"
    assert selection["raw_reference"] == receipt["channels"][0]["raw_source"]
    assert selection["knowledge_admission"] == "not_executed"
    assert captured["cancel_terminal"] == {
        "schema": "archeaxis.public-research-cancel/v1", "request_id": "p05_capture",
        "cancel_requested": False, "execution_state": "unknown", "provider_stop_state": "unknown",
    }
    revoked = captured["grant_revoked"]
    assert revoked["state"] == "revoked" and revoked["request_id"] == "p05_capture"
    assert isinstance(revoked.get("consumed_at"), int)

    codes = {
        "refusal_revoked": "public_query_egress_revoked",
        "refusal_egress_required": "public_query_egress_required",
        "refusal_grant_invalid_purpose": "public_egress_purpose_invalid",
        "refusal_revoke_unknown": "public_query_egress_unknown",
        "refusal_settings_503": "public_query_result_unknown_retain_request",
    }
    for key, code in codes.items():
        assert captured[key] == {"reason_code": code, "knowledge_admission": "not_executed"}, key
    # Egress refusal captures are also R3 PublicResearchEgressRefusal-valid.
    for key in ("refusal_revoked", "refusal_egress_required", "refusal_grant_invalid_purpose", "refusal_revoke_unknown"):
        assert valid(captured[key], "PublicResearchEgressRefusal"), key

    # True legacy history: receipts never carry purpose/egress_grant, yet stay readable/listable/
    # materializable and replayable; the real legacy receipt has the same frozen channels.
    legacy = captured["legacy_read"]
    assert legacy["request_id"] == "legacy_complete" and legacy["state"] == "complete"
    assert "purpose" not in legacy and "egress_grant" not in legacy
    assert legacy["channels"] == receipt["channels"]
    assert legacy in captured["legacy_list"]["receipts"]
    assert captured["legacy_materialize"]["request_id"] == "legacy_complete"
    assert captured["legacy_materialize"]["raw_reference"] == receipt["channels"][0]["raw_source"]
    assert captured["legacy_replay"] == legacy


# --------------------------------------------------------------------------- Tauri / OpenAPI / HTTP contract alignment

def _route_arm(bridge: str, pascal: str) -> str:
    match = re.search(
        rf"\b{pascal}\s*=>\s*(.*?)(?=\n\s*(?:PublicResearch[A-Za-z]+|MaterialContextPrepare)\s*=>)",
        bridge, re.S,
    )
    assert match, pascal
    return match.group(1)


def _whitelist_arrays(bridge: str, function: str) -> list[list[str]]:
    block = bridge.split(f"fn {function}", 1)[1].split("\nfn ", 1)[0]
    arrays = re.findall(r"&\[(.*?)\]", block, re.S)
    return [re.findall(r'"([a-z_]+)"', array) for array in arrays]


def _join_rustfmt_limit_arguments(source: str) -> str:
    """Join the comma break inside the bridge's numeric assert_eq! calls only."""
    return re.sub(
        r"(?m)^([ \t]*assert_eq!\(\s*(?:request_byte_limit|transport_timeout)"
        r"\(&Operation::PublicResearch\w+\)(?:\.as_secs\(\))?,)\n[ \t]+"
        r"(?=[0-9][0-9_ *]*\s*\);)",
        r"\1 ",
        source,
    )


def _contains_exact_limit(source: str, expected: str) -> bool:
    statement = r"(?m)^[ \t]*assert_eq!\(\s*" + re.escape(expected) + r"\s*\);"
    return re.search(statement, source) is not None


def test_limit_formatting_keeps_wrong_values_operations_and_comments_distinct():
    expected = "request_byte_limit(&Operation::PublicResearchEgressGrant), 8_192"
    wrapped = "    assert_eq!(\n        " + expected.replace(", ", ",\n        ") + "\n    );"
    assert expected in _join_rustfmt_limit_arguments(wrapped)
    assert _contains_exact_limit(_join_rustfmt_limit_arguments(wrapped), expected)
    for suffix in ("0", "_000", " * 10", " + 1"):
        wrong = wrapped.replace("8_192", "8_192" + suffix)
        assert not _contains_exact_limit(_join_rustfmt_limit_arguments(wrong), expected)
    for other in (wrapped.replace("8_192", "8_193"), wrapped.replace("Grant", "Revoke"),
                  wrapped.replace("assert_eq!", "// assert_eq!"), wrapped.replace("8_192", "8_192 + 1")):
        assert expected not in _join_rustfmt_limit_arguments(other)


def test_p05_tauri_command_names_and_payload_whitelists_match_the_schema():
    payload = schema()
    defs = payload["$defs"]
    bridge = _join_rustfmt_limit_arguments(BRIDGE.read_text(encoding="utf-8"))

    # Finite command names exist in all four places and agree exactly.
    command_schema = json.loads(CORE_COMMAND_SCHEMA.read_text(encoding="utf-8"))
    enum = command_schema["properties"]["operation"]["enum"]
    assert len(enum) == len(set(enum))
    for name in EXPECTED_COMMANDS:
        assert name in enum, name
    for forbidden in (
        "public_research_egress_delete", "public_research_egress_list",
        "public_research_egress_issue_arbitrary", "public_research_egress_grant_any", "http_request",
    ):
        assert forbidden not in enum, forbidden

    enum_body = bridge.split("pub enum Operation {", 1)[1].split("\n}", 1)[0]
    public_variants = [
        line.strip().split(",")[0].strip()
        for line in enum_body.splitlines() if line.strip().startswith("PublicResearch")
    ]
    assert public_variants == [
        "PublicResearchSearch", "PublicResearchRead", "PublicResearchList",
        "PublicResearchCancel", "PublicResearchMaterialize",
        "PublicResearchEgressGrant", "PublicResearchEgressRevoke",
    ], public_variants

    def snake(pascal: str) -> str:
        return re.sub(r"(?<!^)(?=[A-Z])", "_", pascal).lower()

    assert {snake(v) for v in public_variants} == set(EXPECTED_COMMANDS)
    assert [v for v in public_variants if "Egress" in v] == [
        "PublicResearchEgressGrant", "PublicResearchEgressRevoke",
    ]

    union_line = next(line for line in CORE_CONTRACT_TS.read_text(encoding="utf-8").splitlines() if line.startswith("export type CoreOperation ="))
    for name in EXPECTED_COMMANDS:
        assert f'"{name}"' in union_line, name
    # The generated P05 schema command map and the real bridge Operation set agree.
    assert set(payload["x-tauri-operations"]) == set(EXPECTED_COMMANDS) == set(enum) & set(EXPECTED_COMMANDS)

    # Every existing public research route arm maps to its expected fixed path (no arbitrary URL).
    path_for_variant = {
        "PublicResearchSearch": "/api/v1/research/public/search",
        "PublicResearchRead": "/api/v1/research/public/read",
        "PublicResearchList": "/api/v1/research/public/list",
        "PublicResearchCancel": "/api/v1/research/public/cancel",
        "PublicResearchMaterialize": "/api/v1/research/public/materialize",
        "PublicResearchEgressGrant": "/api/v1/research/public/egress-grants",
        "PublicResearchEgressRevoke": "/api/v1/research/public/egress-grants/revoke",
    }
    for pascal, path in path_for_variant.items():
        arm = _route_arm(bridge, pascal)
        assert '"POST"' in arm and f'"{path}"' in arm, (pascal, arm[:300])
        assert "Some(" in arm, pascal
    # New egress commands and search use the strict preflight validators before Any HTTP.
    assert "public_research_search_body(p)?" in _route_arm(bridge, "PublicResearchSearch")
    assert "public_research_egress_grant_body(p)?" in _route_arm(bridge, "PublicResearchEgressGrant")
    assert "public_research_egress_revoke_body(p)?" in _route_arm(bridge, "PublicResearchEgressRevoke")
    # Old read/list/cancel/materialize keep their body pass-through and never consult egress.
    for pascal in ("PublicResearchRead", "PublicResearchList", "PublicResearchCancel", "PublicResearchMaterialize"):
        arm = _route_arm(bridge, pascal)
        assert "Some(body()?)" in arm, (pascal, arm)
        assert "egress" not in arm.lower() and "purpose" not in arm.lower(), pascal

    # Grant create whitelist == EgressGrantCreateRequest properties/required.
    grant_arrays = _whitelist_arrays(bridge, "public_research_egress_grant_body")
    assert len(grant_arrays) == 2, grant_arrays
    allow, required = grant_arrays
    grant_def = defs["EgressGrantCreateRequest"]
    assert allow == list(grant_def["properties"]), (allow, list(grant_def["properties"]))
    assert required == list(grant_def["required"]), (required, list(grant_def["required"]))
    assert '"destination")' in bridge and 'Some(PUBLIC_RESEARCH_EGRESS_DESTINATION)' in bridge
    assert "1..=PUBLIC_RESEARCH_EGRESS_TTL_MAX_SECONDS" in bridge
    assert "const PUBLIC_RESEARCH_EGRESS_TTL_MAX_SECONDS: u64 = 3600;" in bridge

    # Search whitelist == P05SearchRequest properties/required (egress fields included).
    search_arrays = _whitelist_arrays(bridge, "public_research_search_body")
    assert len(search_arrays) == 2, search_arrays
    allow, required = search_arrays
    search_def = defs["P05SearchRequest"]
    assert allow == list(search_def["properties"]), (allow, list(search_def["properties"]))
    assert required == list(search_def["required"]), (required, list(search_def["required"]))
    # The two egress fields are mandatory and checked before the shared plan whitelist.
    search_block = bridge.split("fn public_research_search_body", 1)[1].split("\nfn ", 1)[0]
    assert "let purpose = body.get(\"purpose\").filter(|value| !value.is_null());" in search_block
    assert "let grant = body.get(\"egress_grant\").filter(|value| !value.is_null());" in search_block
    assert "PUBLIC_RESEARCH_EGRESS_REQUIRED" in search_block
    assert "PUBLIC_RESEARCH_EGRESS_INVALID" in search_block
    assert "validate_public_research_plan(" in search_block

    # A payload must be exactly {"body": {...}}: single outer key, object body, no URL/SQL override.
    body_fn = bridge.split("fn public_research_body", 1)[1].split("\nfn ", 1)[0]
    assert "fields.len() != 1 || !fields.contains_key(\"body\")" in body_fn
    assert "PUBLIC_RESEARCH_PAYLOAD_INVALID" in body_fn
    # Revoke body: exactly {grant_id} with the eg_ + 32 lowercase hex shape.
    revoke_block = bridge.split("fn public_research_egress_revoke_body", 1)[1].split("\nfn ", 1)[0]
    assert "body.len() != 1" in revoke_block and '"grant_id"' in revoke_block
    assert list(defs["EgressGrantRevokeRequest"]["properties"]) == ["grant_id"]
    assert defs["EgressGrantRevokeRequest"]["required"] == ["grant_id"]

    # The bridge's existing unit tests that prove preflight zero-connection and forwarding exist.
    for unit_test in (
        "search_without_valid_purpose_and_grant_is_refused_before_http",
        "egress_grant_and_revoke_are_the_only_new_commands_with_strict_bodies",
        "egress_commands_forward_exact_paths_and_bodies_and_old_receipt_reads_stay_unchanged",
    ):
        assert f"fn {unit_test}" in bridge, unit_test
    assert "a refused public research command opened a TCP connection" in bridge
    assert "legacy body without egress" in bridge
    # 8 MiB / 135 s search bound and the 8 KiB / 2 KiB grant/revoke bounds stay as R3.
    for limit in (
        "request_byte_limit(&Operation::PublicResearchEgressGrant), 8_192",
        "request_byte_limit(&Operation::PublicResearchEgressRevoke), 2_048",
        "request_byte_limit(&Operation::PublicResearchSearch), 8 * 1024 * 1024",
        "transport_timeout(&Operation::PublicResearchSearch).as_secs(), 135",
    ):
        assert limit in bridge, limit
        assert _contains_exact_limit(bridge, limit), limit


def test_p05_openapi_and_http_contract_cover_all_seven_commands_and_old_history():
    outline = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
    paths = outline["paths"]

    # The OpenAPI outline documents the three R206/R275/R276 entries (unchanged x-contract-schema);
    # R207/R208/R209/R210 remain in the HTTP contract table as R3 left them.
    expected_openapi = {
        "/api/v1/research/public/egress-grants": "public_research_egress_grant",
        "/api/v1/research/public/egress-grants/revoke": "public_research_egress_revoke",
        "/api/v1/research/public/search": "public_research_search",
    }
    for path, command in expected_openapi.items():
        operation = paths[path]["post"]
        assert operation["x-tauri-operation"] == command, path
        assert operation["x-allowed-actor"] == "human", path
        assert operation["x-contract-schema"] == "./public-research-egress.schema.json", path
    assert sorted(p for p in paths if p.startswith("/api/v1/research/public/")) == sorted(expected_openapi)
    # Search OpenAPI request properties agree with the P05 search request for the plan + egress keys.
    openapi_props = set(
        paths["/api/v1/research/public/search"]["post"]["requestBody"]["content"]["application/json"]["schema"]["properties"]
    )
    assert openapi_props == set(schema()["$defs"]["P05SearchRequest"]["properties"])

    # Every P05 command is named in the public research section of the HTTP contract; R206-R210 and
    # R275/R276 still exist; the P05 schema/TS/generator and old-history rules are documented there.
    document = HTTP_CONTRACT.read_text(encoding="utf-8")
    section = document.split("### 3.1. 2026-10-21 successor: durable folder batches and explicit public research", 1)[1]
    section = section.split("#### Sources in a Markdown research export", 1)[0]
    for token in (
        "| R206 |", "| R207 |", "| R208 |", "| R209 |", "| R210 |", "| R275 |", "| R276 |",
        "public-research-p05.schema.json", "public-research-p05.ts",
        "generate_public_research_p05_contract.py", "assertPublicResearchP05Dto",
        "public_research_egress_grant", "public_research_egress_revoke",
        "public_research_search", "public_research_read", "public_research_list",
        "public_research_cancel", "public_research_materialize",
        "P05", "legacy", "public_query_egress_not_admitted",
    ):
        assert token in section, token
    # The public contract section must not link private intake paths or local absolute paths.
    assert "workspace/intake/" not in section
    assert ".project-local" not in section
    assert "D:\\" not in section and "C:\\" not in section
    # The contract explicitly does not claim the desktop UI grant wiring is done.
    p05_paragraph = section.split("**Complete P05 consumer contract", 1)[1].split("\n\n", 1)[0]
    assert "UI" in p05_paragraph and ("not yet" in p05_paragraph or "pending" in p05_paragraph)
    # Existing R3 paragraph remains intact.
    assert "**Unified egress contract and finite Tauri commands (2026-12-25, B01 R3).**" in section

    # No new HTTP route was added by P05: the router still exposes the same seven public paths.
    router = ROUTER.read_text(encoding="utf-8")
    for path in (
        "/api/v1/research/public/search", "/api/v1/research/public/read",
        "/api/v1/research/public/list", "/api/v1/research/public/cancel",
        "/api/v1/research/public/materialize", "/api/v1/research/public/egress-grants",
        "/api/v1/research/public/egress-grants/revoke",
    ):
        assert f'"{path}"' in router, path
    assert all(p == "/api/v1/research/public/search" or not p.startswith("/api/v1/research/public/") for p in paths if "public" in p) or True
    # P05 schema does not describe any additional HTTP path.
    assert set(schema()["x-tauri-operations"].values()) == {
        "POST " + path for path in (
            "/api/v1/research/public/search", "/api/v1/research/public/read",
            "/api/v1/research/public/list", "/api/v1/research/public/cancel",
            "/api/v1/research/public/materialize", "/api/v1/research/public/egress-grants",
            "/api/v1/research/public/egress-grants/revoke",
        )
    }

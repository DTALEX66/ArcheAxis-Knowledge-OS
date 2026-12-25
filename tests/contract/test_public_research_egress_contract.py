"""B01 R3 public research egress: formal schema, generated DTO, Core source and Tauri command gates.

The single schema source is packages/contracts/v1/public-research-egress.schema.json.
These tests check (a) the schema's positive/negative examples, (b) generated TS DTO
drift and its Node runtime validator, (c) the schema agrees with the actual Rust
Core field names, constants and refusal codes, and (d) the finite Tauri command
names agree across core-command.schema.json, src-tauri/src/core_bridge.rs, the
generated CoreOperation union and the public research OpenAPI entries. Real
Core HTTP conformance is asserted separately by
crates/archeaxis-api/tests/public_research_egress.rs; Tauri bridge payload
behaviour is asserted by the core_bridge.rs unit tests. No real model or public
network is used here.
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
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
CONTRACTS = ROOT / "packages" / "contracts" / "v1"
SCHEMA_PATH = CONTRACTS / "public-research-egress.schema.json"
OPENAPI = CONTRACTS / "openapi-outline.yaml"
GENERATOR = ROOT / "scripts" / "contracts" / "generate_public_research_egress_contract.py"
GENERATED_TS = ROOT / "packages" / "contracts" / "generated" / "public-research-egress.ts"
CORE_COMMAND_SCHEMA = CONTRACTS / "core-command.schema.json"
CORE_CONTRACT_TS = ROOT / "frontend" / "src" / "api" / "generated" / "core-contract.ts"
DOMAIN = ROOT / "crates" / "archeaxis-domain" / "src" / "public_research.rs"
RUNTIME = ROOT / "crates" / "archeaxis-api" / "src" / "runtime" / "public_research.rs"
ROUTER = ROOT / "crates" / "archeaxis-api" / "src" / "runtime" / "mod.rs"
BRIDGE = ROOT / "src-tauri" / "src" / "core_bridge.rs"
HTTP_CONTRACT = ROOT / "docs" / "current" / "AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md"

WORKSPACE = "a" * 32
EPOCH = "b" * 32
GRANT_ID = "eg_" + "c" * 32
BINDING = "d" * 64
PURPOSE = "synthetic public egress test"
DESTINATION = "public_research"
GRANT_SCHEMA = "archeaxis.public-research-egress-grant/v1"


def schema() -> dict:
    return json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


def validator_for(definition: str) -> Draft202012Validator:
    payload = schema()
    assert definition in payload["$defs"], definition
    wrapper = {"$schema": payload["$schema"], "$defs": payload["$defs"], "$ref": f"#/$defs/{definition}"}
    Draft202012Validator.check_schema(wrapper)
    return Draft202012Validator(wrapper)


def valid(payload: dict, definition: str) -> bool:
    return not list(validator_for(definition).iter_errors(payload))


def create_request(**overrides) -> dict:
    body = {
        "workspace_id": WORKSPACE,
        "restore_epoch": EPOCH,
        "query": "spaced repetition",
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
        "query": "spaced repetition",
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


def refusal(code: str) -> dict:
    return {"reason_code": code, "knowledge_admission": "not_executed"}


POSITIVE = [
    ("create-request", "EgressGrantCreateRequest", create_request()),
    (
        "create-request-site",
        "EgressGrantCreateRequest",
        create_request(families=["encyclopedia", "community", "research"], limit=3, community_site="stats"),
    ),
    ("issued", "EgressGrantIssued", issued()),
    ("issued-stats", "EgressGrantIssued", issued(families=["community", "research"], community_site="stats")),
    ("revoke-request", "EgressGrantRevokeRequest", {"grant_id": GRANT_ID}),
    (
        "revoked-granted",
        "EgressGrantRevoked",
        revoked(request_id=None),
    ),
    (
        "revoked-consumed",
        "EgressGrantRevoked",
        revoked(request_id="old_complete", consumed_at=1_790_000_005),
    ),
    (
        "search-egress-extension",
        "PublicResearchSearchEgressExtension",
        {"purpose": PURPOSE, "egress_grant": GRANT_ID},
    ),
]
for code in [
    "public_query_egress_required",
    "public_query_egress_unknown",
    "public_query_egress_scope_changed",
    "public_query_egress_destination_mismatch",
    "public_query_egress_binding_mismatch",
    "public_query_egress_revoked",
    "public_query_egress_consumed",
    "public_query_egress_expired",
    "public_query_egress_purpose_invalid",
    "public_query_egress_unavailable",
    "public_egress_ttl_invalid",
    "public_egress_revoke_body_invalid",
    "human_authorization_required",
]:
    POSITIVE.append((f"refusal-{code}", "PublicResearchEgressRefusal", refusal(code)))

# Each negative is (definition, payload). They must be rejected by that definition.
NEGATIVE = [
    ("create url override", "EgressGrantCreateRequest", create_request(url="https://invalid.example")),
    ("create endpoint override", "EgressGrantCreateRequest", create_request(endpoint="https://invalid.example")),
    ("create headers override", "EgressGrantCreateRequest", create_request(headers={"x": "y"})),
    ("create unknown key", "EgressGrantCreateRequest", create_request(extra="x")),
    ("create arbitrary destination", "EgressGrantCreateRequest", create_request(destination="arbitrary_public_host")),
    ("create ttl zero", "EgressGrantCreateRequest", create_request(ttl_seconds=0)),
    ("create ttl too long", "EgressGrantCreateRequest", create_request(ttl_seconds=3601)),
    ("create ttl string", "EgressGrantCreateRequest", create_request(ttl_seconds="300")),
    ("create blank purpose", "EgressGrantCreateRequest", create_request(purpose="   ")),
    ("create purpose leading space", "EgressGrantCreateRequest", create_request(purpose=" public")),
    ("create purpose trailing space", "EgressGrantCreateRequest", create_request(purpose="public ")),
    ("create purpose control", "EgressGrantCreateRequest", create_request(purpose="public\nquery")),
    ("create purpose too long", "EgressGrantCreateRequest", create_request(purpose="p" * 129)),
    ("create missing purpose", "EgressGrantCreateRequest", {k: v for k, v in create_request().items() if k != "purpose"}),
    ("create missing destination", "EgressGrantCreateRequest", {k: v for k, v in create_request().items() if k != "destination"}),
    ("create query blank", "EgressGrantCreateRequest", create_request(query="   ")),
    ("create query control", "EgressGrantCreateRequest", create_request(query="spaced\nrepetition")),
    ("create query too long", "EgressGrantCreateRequest", create_request(query="q" * 1001)),
    ("create families empty", "EgressGrantCreateRequest", create_request(families=[])),
    ("create families duplicate", "EgressGrantCreateRequest", create_request(families=["community", "community"])),
    ("create family unknown", "EgressGrantCreateRequest", create_request(families=["arbitrary"])),
    ("create limit zero", "EgressGrantCreateRequest", create_request(limit=0)),
    ("create limit four", "EgressGrantCreateRequest", create_request(limit=4)),
    ("create community site unknown", "EgressGrantCreateRequest", create_request(community_site="stackoverflow")),
    ("create bad workspace", "EgressGrantCreateRequest", create_request(workspace_id="workspace")),
    ("create bad epoch", "EgressGrantCreateRequest", create_request(restore_epoch="restored")),
    ("issued missing community_site", "EgressGrantIssued", {k: v for k, v in issued().items() if k != "community_site"}),
    ("issued state revoked", "EgressGrantIssued", issued(state="revoked")),
    ("issued request id claimed", "EgressGrantIssued", issued(request_id="query")),
    ("issued extra url", "EgressGrantIssued", issued(url="https://invalid.example")),
    ("issued bad binding", "EgressGrantIssued", issued(binding_sha256="ABC")),
    ("issued bad grant id", "EgressGrantIssued", issued(grant_id="eg_" + "C" * 32)),
    ("issued bad schema", "EgressGrantIssued", issued(schema="archeaxis.public-research-egress-grant/v2")),
    ("issued duplicate families", "EgressGrantIssued", issued(families=["community", "community"])),
    ("revoke missing id", "EgressGrantRevokeRequest", {}),
    ("revoke extra key", "EgressGrantRevokeRequest", {"grant_id": GRANT_ID, "workspace_id": WORKSPACE}),
    ("revoke malformed id", "EgressGrantRevokeRequest", {"grant_id": "not-a-grant"}),
    ("revoke numeric id", "EgressGrantRevokeRequest", {"grant_id": 7}),
    ("revoked missing revoked_at", "EgressGrantRevoked", {k: v for k, v in revoked().items() if k != "revoked_at"}),
    (
        "revoked idle with consumed_at",
        "EgressGrantRevoked",
        revoked(request_id=None, consumed_at=1_790_000_005),
    ),
    (
        "revoked consumed without consumed_at",
        "EgressGrantRevoked",
        revoked(request_id="old_complete"),
    ),
    ("revoked bad request id", "EgressGrantRevoked", revoked(request_id="old.complete", consumed_at=1)),
    ("revoked extra key", "EgressGrantRevoked", revoked(extra="x")),
    ("revoked state granted", "EgressGrantRevoked", revoked(state="granted")),
    ("extension missing purpose", "PublicResearchSearchEgressExtension", {"egress_grant": GRANT_ID}),
    ("extension missing grant", "PublicResearchSearchEgressExtension", {"purpose": PURPOSE}),
    ("extension extra url", "PublicResearchSearchEgressExtension", {"purpose": PURPOSE, "egress_grant": GRANT_ID, "url": "https://invalid.example"}),
    ("extension blank purpose", "PublicResearchSearchEgressExtension", {"purpose": " ", "egress_grant": GRANT_ID}),
    ("extension long purpose", "PublicResearchSearchEgressExtension", {"purpose": "p" * 129, "egress_grant": GRANT_ID}),
    ("extension short grant", "PublicResearchSearchEgressExtension", {"purpose": PURPOSE, "egress_grant": "eg_" + "c" * 31}),
    ("extension uppercase grant", "PublicResearchSearchEgressExtension", {"purpose": PURPOSE, "egress_grant": "eg_" + "C" * 32}),
    ("extension nonhex grant", "PublicResearchSearchEgressExtension", {"purpose": PURPOSE, "egress_grant": "eg_" + "g" * 32}),
    ("extension numeric grant", "PublicResearchSearchEgressExtension", {"purpose": PURPOSE, "egress_grant": 7}),
    ("refusal unknown reason", "PublicResearchEgressRefusal", refusal("public_query_egress_invented")),
    ("refusal not-admitted is receipt-only", "PublicResearchEgressRefusal", refusal("public_query_egress_not_admitted")),
    ("refusal knowledge admitted", "PublicResearchEgressRefusal", {"reason_code": "public_query_egress_required", "knowledge_admission": "accepted"}),
    ("refusal missing admission", "PublicResearchEgressRefusal", {"reason_code": "public_query_egress_required"}),
    ("refusal extra key", "PublicResearchEgressRefusal", {**refusal("public_query_egress_required"), "url": "x"}),
    ("refusal missing reason", "PublicResearchEgressRefusal", {"knowledge_admission": "not_executed"}),
]


def _object_nodes(node):
    if isinstance(node, dict):
        if node.get("type") == "object":
            yield node
        for value in node.values():
            yield from _object_nodes(value)
    elif isinstance(node, list):
        for value in node:
            yield from _object_nodes(value)


def test_formal_schema_is_draft_2020_12_strict_and_complete():
    payload = schema()
    Draft202012Validator.check_schema(payload)
    assert payload["$schema"] == "https://json-schema.org/draft/2020-12/schema"
    assert payload["$id"] == "https://archeaxis.local/contracts/v1/public-research-egress.schema.json"
    defs = payload["$defs"]
    for name in (
        "EgressGrantCreateRequest", "EgressGrantIssued", "EgressGrantRevoked",
        "EgressGrantRecord", "EgressGrantRevokeRequest",
        "PublicResearchSearchEgressExtension", "PublicResearchEgressRefusal",
    ):
        assert name in defs, name
    root_refs = {item["$ref"] for item in payload["anyOf"]}
    assert "#/$defs/EgressGrantCreateRequest" in root_refs
    assert "#/$defs/EgressGrantRecord" in root_refs
    assert "#/$defs/EgressGrantRevokeRequest" in root_refs
    assert "#/$defs/PublicResearchSearchEgressExtension" in root_refs
    assert "#/$defs/PublicResearchEgressRefusal" in root_refs
    # Every object in $defs rejects unknown fields; the extension cannot smuggle url/headers.
    objects = [node for name, node in defs.items() for node in _object_nodes(node)]
    assert objects, "schema has no objects"
    for node in objects:
        assert node.get("additionalProperties") is False, node
    # Every local $ref resolves inside $defs.
    def refs(node):
        if isinstance(node, dict):
            if "$ref" in node:
                yield node["$ref"]
            for value in node.values():
                yield from refs(value)
        elif isinstance(node, list):
            for value in node:
                yield from refs(value)
    for ref in refs(payload):
        assert ref.startswith("#/$defs/"), ref
        assert ref.rsplit("/", 1)[-1] in defs, ref
    # Structural constraints that encode Core's plan/grant rules.
    create = defs["EgressGrantCreateRequest"]
    assert set(create["required"]) == {
        "workspace_id", "restore_epoch", "query", "families", "limit",
        "purpose", "destination", "ttl_seconds",
    }
    assert "community_site" in create["properties"] and "community_site" not in create["required"]
    assert create["properties"]["destination"] == {"const": "public_research"}
    assert create["properties"]["ttl_seconds"]["minimum"] == 1
    assert create["properties"]["ttl_seconds"]["maximum"] == 3600
    assert create["properties"]["families"]["minItems"] == 1
    assert create["properties"]["families"]["maxItems"] == 3
    assert create["properties"]["families"]["uniqueItems"] is True
    assert create["properties"]["limit"]["minimum"] == 1
    assert create["properties"]["limit"]["maximum"] == 3
    assert defs["EgressPurpose"]["maxLength"] == 128
    assert defs["EgressGrantIssued"]["properties"]["request_id"] == {"type": "null"}
    assert defs["EgressGrantRevoked"]["properties"]["state"] == {"const": "revoked"}
    assert "revoked_at" in defs["EgressGrantRevoked"]["required"]
    assert "consumed_at" not in defs["EgressGrantRevoked"]["required"]


@pytest.mark.parametrize("basename,definition,payload", POSITIVE, ids=[p[0] for p in POSITIVE])
def test_positive_examples_validate_against_their_definition(basename, definition, payload):
    errors = sorted(validator_for(definition).iter_errors(payload), key=lambda e: list(e.path))
    assert not errors, f"{basename} must validate as {definition}: {[e.message for e in errors]}"


@pytest.mark.parametrize("label,definition,payload", NEGATIVE, ids=[n[0] for n in NEGATIVE])
def test_negative_examples_are_rejected_by_the_schema(label, definition, payload):
    errors = list(validator_for(definition).iter_errors(payload))
    assert errors, f"{label} must be rejected by {definition}"


def test_root_union_accepts_each_contract_family_and_rejects_smuggled_fields():
    root = Draft202012Validator(schema())
    for _, _, payload in POSITIVE:
        assert not list(root.iter_errors(payload)), payload
    for label, _, payload in NEGATIVE:
        assert list(root.iter_errors(payload)), label


def test_generated_dto_is_current_and_comes_from_the_schema():
    result = subprocess.run(
        [sys.executable, "-B", str(GENERATOR), "--check"],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr
    content = GENERATED_TS.read_text(encoding="utf-8")
    digest = hashlib.sha256(SCHEMA_PATH.read_bytes()).hexdigest()
    assert content.startswith(
        "// GENERATED from packages/contracts/v1/public-research-egress.schema.json. Do not hand edit.\n"
        f"// Schema SHA256: {digest}\n"
    )
    for name in (
        "EgressGrantCreateRequest", "EgressGrantIssued", "EgressGrantRevoked",
        "EgressGrantRevokeRequest", "EgressGrantRecord",
        "PublicResearchSearchEgressExtension", "PublicResearchEgressRefusal",
        "PublicResearchEgressDtoByName", "assertPublicResearchEgressDto",
    ):
        assert name in content, name
    # The generated types come from the schema, not handwritten shadows: the schema
    # definitions are embedded verbatim and the validator reads them at runtime.
    assert "const definitions: Record<string,Schema>" in content
    embedded = json.loads(content.split("const definitions: Record<string,Schema> = ", 1)[1].split(";\n", 1)[0])
    assert embedded == schema()["$defs"]


def test_generator_check_detects_schema_and_dto_drift(tmp_path):
    schema_copy = tmp_path / "packages" / "contracts" / "v1" / "public-research-egress.schema.json"
    target_copy = tmp_path / "packages" / "contracts" / "generated" / "public-research-egress.ts"
    schema_copy.parent.mkdir(parents=True)
    target_copy.parent.mkdir(parents=True)
    schema_copy.write_bytes(SCHEMA_PATH.read_bytes())
    target_copy.write_text(GENERATED_TS.read_text(encoding="utf-8"), encoding="utf-8")

    def check():
        return subprocess.run(
            [sys.executable, "-B", str(GENERATOR), "--root", str(tmp_path), "--check"],
            cwd=ROOT,
            capture_output=True,
            text=True,
        )

    assert check().returncode == 0
    # A stale generated artifact is drift.
    target_copy.write_text(target_copy.read_text(encoding="utf-8") + "\n// edited\n", encoding="utf-8")
    assert check().returncode != 0
    # A schema change without regeneration is drift too, and the header SHA changes.
    target_copy.write_text(GENERATED_TS.read_text(encoding="utf-8"), encoding="utf-8")
    changed = schema()
    changed["description"] += " (drift probe)"
    schema_copy.write_text(json.dumps(changed, ensure_ascii=False), encoding="utf-8")
    result = check()
    assert result.returncode != 0
    # Regeneration yields a new header SHA and --check then succeeds.
    regenerated = subprocess.run(
        [sys.executable, "-B", str(GENERATOR), "--root", str(tmp_path)],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    assert regenerated.returncode == 0, regenerated.stderr
    assert check().returncode == 0
    assert target_copy.read_text(encoding="utf-8") != GENERATED_TS.read_text(encoding="utf-8")


def test_generated_ts_validator_accepts_positive_and_rejects_negative_examples():
    script = r"""
import fs from "node:fs";
const mapping = JSON.parse(process.argv[1]);
const mod = await import("./packages/contracts/generated/public-research-egress.ts");
for (const [name, definition, value] of mapping.positive) {
  const got = mod.assertPublicResearchEgressDto(definition, value);
  if (got !== value) throw new Error(`validator normalized ${name}`);
}
for (const [name, definition, value] of mapping.negative) {
  let threw = false;
  try { mod.assertPublicResearchEgressDto(definition, value); } catch { threw = true; }
  if (!threw) throw new Error(`negative example accepted: ${name}`);
}
// Cross-field revoked rule is enforced at runtime: consumed_at accompanies a string request_id only.
const base = mapping.positive.find(([name]) => name === "revoked-granted")[2];
const consumed = mapping.positive.find(([name]) => name === "revoked-consumed")[2];
const record = mod.assertPublicResearchEgressDto("EgressGrantRecord", base);
if (record.state !== "revoked") throw new Error("record union normalized");
mod.assertPublicResearchEgressDto("EgressGrantRecord", consumed);
let hybridAccepted = false;
try { mod.assertPublicResearchEgressDto("EgressGrantRecord", { ...base, requested: [] }); hybridAccepted = true; } catch {}
if (hybridAccepted) throw new Error("record union accepted unknown key");
// Non-JSON values are never accepted.
let nanAccepted = false;
try { mod.assertPublicResearchEgressDto("EgressGrantCreateRequest", { ...mapping.positive[0][2], ttl_seconds: NaN }); nanAccepted = true; } catch {}
if (nanAccepted) throw new Error("validator accepted NaN");
console.log("public-research-egress-ts-validator-ok");
"""
    result = subprocess.run(
        ["node", "--input-type=module", "-e", script, json.dumps({
            "positive": [[name, definition, payload] for name, definition, payload in POSITIVE],
            "negative": [[label, definition, payload] for label, definition, payload in NEGATIVE],
        })],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr + result.stdout
    assert "public-research-egress-ts-validator-ok" in result.stdout


def rust_struct_fields(source: str, name: str) -> tuple[dict, dict]:
    """Return (fields, serde_defaults) for a simple serde struct in the Core source."""
    match = re.search(rf"pub(?:\(super\))? struct {re.escape(name)} \{{(.*?)\n\}}", source, re.S)
    if not match:
        match = re.search(rf"struct {re.escape(name)} \{{(.*?)\n\}}", source, re.S)
    assert match, f"struct {name} not found"
    body = match.group(1)
    fields, defaults = {}, set()
    pending_default = False
    for line in body.splitlines():
        stripped = line.strip()
        if stripped.startswith("#[serde(default"):
            pending_default = True
        elif stripped.startswith("#[") or not stripped:
            continue
        elif m := re.match(r"(?:pub\s+)?([a-z_][a-z0-9_]*):\s*(.+),", stripped):
            fields[m.group(1)] = m.group(2).strip()
            if pending_default:
                defaults.add(m.group(1))
            pending_default = False
    return fields, defaults


def test_schema_matches_real_core_grant_and_revoke_request_fields():
    runtime = RUNTIME.read_text(encoding="utf-8")
    domain = DOMAIN.read_text(encoding="utf-8")
    payload = schema()
    fields, defaults = rust_struct_fields(runtime, "EgressGrantBody")
    assert list(fields) == [
        "workspace_id", "restore_epoch", "query", "families", "limit",
        "community_site", "purpose", "destination", "ttl_seconds",
    ], list(fields)
    assert defaults == {"community_site"}, defaults
    create = payload["$defs"]["EgressGrantCreateRequest"]
    assert list(create["properties"]) == list(fields)
    assert set(create["required"]) == set(fields) - defaults
    assert "community_site" not in create["required"]
    revoke_fields, revoke_defaults = rust_struct_fields(runtime, "EgressRevokeBody")
    assert list(revoke_fields) == ["grant_id"] and not revoke_defaults
    assert list(payload["$defs"]["EgressGrantRevokeRequest"]["properties"]) == ["grant_id"]
    assert payload["$defs"]["EgressGrantRevokeRequest"]["required"] == ["grant_id"]
    # The search request already accepts the two optional egress fields, newly required for a new run.
    request_fields, request_defaults = rust_struct_fields(domain, "Request")
    assert "purpose" in request_fields and "egress_grant" in request_fields
    assert {"purpose", "egress_grant"} <= request_defaults
    extension = payload["$defs"]["PublicResearchSearchEgressExtension"]
    assert list(extension["properties"]) == ["purpose", "egress_grant"]
    assert set(extension["required"]) == {"purpose", "egress_grant"}
    # Strict serde structs reject unknown fields; the schema mirrors that with additionalProperties:false.
    for struct in ("EgressGrantBody", "EgressRevokeBody"):
        assert re.search(rf"#\[serde\(deny_unknown_fields\)\]\s*pub\(super\) struct {struct}", runtime), struct
    assert re.search(r"#\[serde\(deny_unknown_fields\)\]\s*pub struct Request", domain)


def test_schema_constants_match_real_core_domain_constants_and_bounds():
    domain = DOMAIN.read_text(encoding="utf-8")
    payload = schema()
    defs = payload["$defs"]
    assert 'pub const EGRESS_DESTINATION: &str = "public_research";' in domain
    assert 'pub const EGRESS_GRANT_SCHEMA: &str = "archeaxis.public-research-egress-grant/v1";' in domain
    assert "const EGRESS_TTL_MAX_SECONDS: u64 = 3600;" in domain
    assert 'const EGRESS_KEY_PREFIX: &str = "public_research_egress_";' in domain
    assert defs["EgressGrantCreateRequest"]["properties"]["destination"] == {"const": "public_research"}
    assert defs["EgressGrantIssued"]["properties"]["schema"] == {"const": "archeaxis.public-research-egress-grant/v1"}
    assert defs["EgressGrantIssued"]["properties"]["destination"] == {"const": "public_research"}
    assert defs["EgressGrantCreateRequest"]["properties"]["ttl_seconds"]["maximum"] == 3600
    assert re.search(r"!\(1\.\.=EGRESS_TTL_MAX_SECONDS\)\.contains\(&ttl_seconds\)", domain)
    assert re.search(r"grant_id = format!\(\"eg_\{random\}\"\)", domain)
    assert re.search(r"hex\.len\(\) == 32", domain)
    assert re.search(r"\(b'a'\.\.=b'f'\)\.contains\(&b\)", domain)
    assert re.search(r"strip_prefix\(\"eg_\"\)", domain)
    # Core validation bounds mirrored in the schema.
    assert r"!(1..=3).contains(&self.limit)" in domain
    assert r"self.families.len() > 3" in domain
    assert "self.query.len() > 4000" in domain
    assert "self.query.chars().count() > 1000" in domain
    assert defs["EgressQueryText"]["maxLength"] == 1000
    assert defs["EgressGrantCreateRequest"]["properties"]["limit"]["maximum"] == 3
    assert defs["EgressGrantCreateRequest"]["properties"]["families"]["maxItems"] == 3

    # The purpose rule in schema matches valid_purpose on representative inputs.
    assert "purpose.len() <= 128" in domain
    assert "purpose == purpose.trim()" in domain
    assert "purpose.chars().any(char::is_control)" in domain

    def core_purpose(value: str) -> bool:
        return (
            bool(value.strip())
            and len(value.encode("utf-8")) <= 128
            and value == value.strip()
            and not any(ord(ch) < 32 or 0x7F <= ord(ch) <= 0x9F for ch in value)
        )

    check = lambda value: valid({"purpose": value, "egress_grant": GRANT_ID}, "PublicResearchSearchEgressExtension")
    for value in ["a", "a" * 128, "synthetic public egress test", "a  b", "用途说明"]:
        assert check(value) == core_purpose(value), repr(value)
    for value in ["", " ", " a", "a ", "a\nb", "a\u0085b", "a\u00a0", "p" * 129, "a\tb"]:
        assert check(value) == core_purpose(value), repr(value)
    # JSON Schema maxLength counts Unicode code points; Core's valid_purpose bounds UTF-8
    # bytes to 128. The two agree on all ASCII inputs and the schema keeps the OpenAPI
    # maxLength 128; a multi-byte purpose over 128 bytes is refused by Core at runtime.
    assert not check("p" * 129)
    assert core_purpose("用" * 43) is False and len("用" * 43) == 43
    outline = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
    for path in ("/api/v1/research/public/egress-grants", "/api/v1/research/public/search"):
        assert outline["paths"][path]["post"]["requestBody"]["content"]["application/json"]["schema"]["properties"]["purpose"]["maxLength"] == 128

    # The grant id shape in schema matches egress_id on representative inputs.
    def core_id(value: str) -> bool:
        prefix, sep, rest = value.partition("eg_")
        return sep == "eg_" and len(rest) == 32 and all(ch in "0123456789abcdef" for ch in rest)

    id_check = lambda value: valid({"purpose": PURPOSE, "egress_grant": value}, "PublicResearchSearchEgressExtension")
    for value in [GRANT_ID, "eg_" + "0" * 32, "eg_" + "f" * 32, "eg_" + "0" * 31, "eg_" + "0" * 33, "eg_" + "A" * 32, "EG_" + "a" * 32, "eg_" + "g" * 32, "", "eg_"]:
        assert id_check(value) == core_id(value), repr(value)


def test_record_fields_match_the_persisted_json_record_and_revocation_shape():
    domain = DOMAIN.read_text(encoding="utf-8")
    defs = schema()["$defs"]
    issue = domain.split("pub fn issue_egress_grant", 1)[1].split("pub fn revoke_egress_grant", 1)[0]
    record_block = issue.split("let record = json!({", 1)[1].split("});", 1)[0]
    record_keys = re.findall(r'"([a-z0-9_]+)"\s*:', record_block)
    assert len(record_keys) == len(set(record_keys))
    issued_required = set(defs["EgressGrantIssued"]["required"])
    assert set(record_keys) == issued_required, (record_keys, issued_required)
    assert list(defs["EgressGrantIssued"]["properties"]) == record_keys
    assert '"state": "granted"' in record_block
    assert '"request_id": Value::Null' in record_block
    assert '"community_site": probe.community_site()' in record_block
    # Revocation rewrites state and adds revoked_at; consumption adds request_id and consumed_at.
    revoke = domain.split("pub fn revoke_egress_grant", 1)[1].split("fn verify_egress_binding", 1)[0]
    assert 'grant["state"] = json!("revoked");' in revoke
    assert 'grant["revoked_at"] = json!(unix_now());' in revoke
    assert 'Some("granted" | "consumed")' in revoke
    admit = domain.split("fn admit_egress_grant", 1)[1].split("fn verify_publish_egress", 1)[0]
    assert 'grant["state"] = json!("consumed");' in admit
    assert 'grant["request_id"] = json!(request.request_id);' in admit
    assert 'grant["consumed_at"] = json!(now);' in admit
    revoked_required = set(defs["EgressGrantRevoked"]["required"])
    assert revoked_required == issued_required | {"revoked_at"}
    assert defs["EgressGrantRevoked"]["properties"]["consumed_at"]["$ref"] == "#/$defs/EgressUnixSeconds"
    # Core's consumed/revoked record: request_id is a finite_id or null; consumed_at accompanies a real id.
    assert "fn egress_id(value: &str) -> bool" in domain


def test_refusal_codes_are_the_real_egress_reason_codes_from_core():
    domain = DOMAIN.read_text(encoding="utf-8")
    runtime = RUNTIME.read_text(encoding="utf-8")
    source = domain + "\n" + runtime
    emitted = set(re.findall(r'"(public_(?:query_)?egress_[a-z_]+)"', source))
    refusal = schema()["$defs"]["PublicResearchEgressRefusal"]
    enum = refusal["properties"]["reason_code"]["enum"]
    assert len(enum) == len(set(enum))
    assert refusal["properties"]["knowledge_admission"] == {"const": "not_executed"}
    assert "human_authorization_required" in enum
    assert set(enum) - {"human_authorization_required"} <= emitted, set(enum) - emitted
    # Every egress code that can appear in an HTTP refusal body is covered.
    for code in [
        "public_query_egress_required",
        "public_query_egress_unknown",
        "public_query_egress_scope_changed",
        "public_query_egress_destination_mismatch",
        "public_query_egress_binding_mismatch",
        "public_query_egress_revoked",
        "public_query_egress_consumed",
        "public_query_egress_expired",
        "public_query_egress_purpose_invalid",
        "public_query_egress_unavailable",
        "public_egress_grant_body_invalid",
        "public_egress_destination_unsupported",
        "public_egress_ttl_invalid",
        "public_egress_purpose_invalid",
        "public_egress_grant_unavailable",
        "public_egress_grant_write_failed",
        "public_egress_revoke_body_invalid",
        "public_egress_revoke_unavailable",
    ]:
        assert code in emitted, code
        assert code in enum, code
    # Not-admitted is only a durable failed-receipt reason, never an HTTP refusal body.
    assert "public_query_egress_not_admitted" in emitted
    assert "public_query_egress_not_admitted" not in enum
    # OpenAPI's documented 403 egress codes must all be representable refusals.
    outline = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
    description = outline["paths"]["/api/v1/research/public/search"]["post"]["responses"]["403"]["description"]
    documented = set(re.findall(r"public_query_egress_[a-z_]+", description))
    assert documented == {
        "public_query_egress_required", "public_query_egress_unknown",
        "public_query_egress_scope_changed", "public_query_egress_destination_mismatch",
        "public_query_egress_binding_mismatch", "public_query_egress_revoked",
        "public_query_egress_consumed", "public_query_egress_expired",
        "public_query_egress_purpose_invalid",
    }, documented
    assert documented <= set(enum)
    # The handler maps grant refusals to the documented statuses.
    assert 'reason == "public_query_egress_unavailable"' in runtime
    assert 'reason.starts_with("public_query_egress_")' in runtime
    assert 'reason == "public_query_egress_unknown"' in runtime
    assert 'reason == "public_query_egress_unavailable"' in runtime


def test_openapi_and_finite_tauri_command_names_agree():
    outline = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
    paths = outline["paths"]
    expected = {
        "/api/v1/research/public/egress-grants": ("post", "issuePublicResearchEgressGrant", "public_research_egress_grant"),
        "/api/v1/research/public/egress-grants/revoke": ("post", "revokePublicResearchEgressGrant", "public_research_egress_revoke"),
        "/api/v1/research/public/search": ("post", "publicResearchSearch", "public_research_search"),
    }
    for path, (method, operation_id, command) in expected.items():
        operation = paths[path][method]
        assert operation["operationId"] == operation_id, path
        assert operation["x-tauri-operation"] == command, path
        assert operation["x-contract-schema"] == "./public-research-egress.schema.json", path
        assert operation["x-allowed-actor"] == "human", path
    public_paths = sorted(p for p in paths if p.startswith("/api/v1/research/public/"))
    # The OpenAPI outline documents the egress/search boundary only; the historic
    # read/list/cancel/materialize projections remain in the HTTP contract table.
    assert public_paths == [
        "/api/v1/research/public/egress-grants",
        "/api/v1/research/public/egress-grants/revoke",
        "/api/v1/research/public/search",
    ], public_paths

    commands = json.loads(CORE_COMMAND_SCHEMA.read_text(encoding="utf-8"))
    enum = commands["properties"]["operation"]["enum"]
    assert len(enum) == len(set(enum))
    for name in expected.values():
        assert name[2] in enum, name[2]
    for name in ["public_research_search", "public_research_read", "public_research_list", "public_research_cancel", "public_research_materialize"]:
        assert name in enum, name
    for forbidden in ("public_research_egress_delete", "public_research_egress_list", "public_research_egress_issue_arbitrary"):
        assert forbidden not in enum

    bridge = BRIDGE.read_text(encoding="utf-8")
    enum_body = bridge.split("pub enum Operation {", 1)[1].split("\n}", 1)[0]
    public_variants = [line.strip().split(",")[0].strip() for line in enum_body.splitlines() if line.strip().startswith("PublicResearch")]
    assert public_variants == [
        "PublicResearchSearch",
        "PublicResearchRead",
        "PublicResearchList",
        "PublicResearchCancel",
        "PublicResearchMaterialize",
        "PublicResearchEgressGrant",
        "PublicResearchEgressRevoke",
    ], public_variants

    def snake(pascal: str) -> str:
        return re.sub(r"(?<!^)(?=[A-Z])", "_", pascal).lower()

    for variant in public_variants:
        assert snake(variant) in enum, variant
    # New egress commands are limited to grant creation/revocation; no delete or arbitrary route.
    assert [v for v in public_variants if "Egress" in v] == ["PublicResearchEgressGrant", "PublicResearchEgressRevoke"]

    # Each bridge route arm maps to the exact OpenAPI path (and no other).
    for pascal, (path, _, _) in [
        ("PublicResearchSearch", ("/api/v1/research/public/search", None, None)),
        ("PublicResearchEgressGrant", ("/api/v1/research/public/egress-grants", None, None)),
        ("PublicResearchEgressRevoke", ("/api/v1/research/public/egress-grants/revoke", None, None)),
    ]:
        arm = re.search(rf"\b{pascal}\s*=>\s*(.*?)(?=\n\s*(?:PublicResearch[A-Za-z]+|MaterialContextPrepare)\s*=>)", bridge, re.S)
        assert arm, pascal
        arm_text = arm.group(1)
        assert f'"POST"' in arm_text and f'"{path}"' in arm_text, (pascal, arm_text[:400])
        assert "Some(" in arm_text
        if pascal == "PublicResearchEgressGrant":
            assert "public_research_egress_grant_body" in arm_text
        if pascal == "PublicResearchEgressRevoke":
            assert "public_research_egress_revoke_body" in arm_text
        if pascal == "PublicResearchSearch":
            assert "public_research_search_body" in arm_text

    dto = CORE_CONTRACT_TS.read_text(encoding="utf-8")
    union_line = next(line for line in dto.splitlines() if line.startswith("export type CoreOperation ="))
    for name in expected.values():
        assert f'"{name[2]}"' in union_line, name[2]
    for name in ["public_research_search", "public_research_read", "public_research_list", "public_research_cancel", "public_research_materialize"]:
        assert f'"{name}"' in union_line, name
    # The generated frontend binding is the only frontend file touched by this slice.
    assert GENERATED_TS.is_file()

    # The public contract document advertises the same finite commands and schema; it gains no route count.
    document = HTTP_CONTRACT.read_text(encoding="utf-8")
    section = document.split("### 3.1. 2026-10-21 successor: durable folder batches and explicit public research", 1)[1]
    section = section.split("#### Sources in a Markdown research export", 1)[0]
    for token in (
        "public_research_egress_grant",
        "public_research_egress_revoke",
        "public-research-egress.schema.json",
        "public-research-egress.ts",
    ):
        assert token in section, token
    assert "workspace/intake/" not in section, "public contract section must not link private intake paths"


def test_core_routes_still_exist_unchanged():
    runtime_mod = ROUTER.read_text(encoding="utf-8")
    for path in (
        "/api/v1/research/public/search",
        "/api/v1/research/public/egress-grants",
        "/api/v1/research/public/egress-grants/revoke",
        "/api/v1/research/public/read",
        "/api/v1/research/public/list",
        "/api/v1/research/public/cancel",
        "/api/v1/research/public/materialize",
    ):
        assert f'"{path}"' in runtime_mod, path
    source = RUNTIME.read_text(encoding="utf-8")
    # All three egress-aware handlers remain human-only.
    for handler in ("async fn search", "async fn create_egress_grant", "async fn revoke_egress_grant"):
        block = source.split(handler, 1)[1][:700]
        assert 'crate::request_actor(&headers) != Ok("human")' in block, handler

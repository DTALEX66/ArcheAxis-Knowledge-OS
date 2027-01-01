"""R3/R4 model-provider registry/resolver contract checks.

Covers: tracked snapshot vs JSON Schema, the 8 real upstream paths + 1 local duplicate,
shared ResolveRequest boundary fixtures (Python JSON Schema + generated TypeScript validator),
captured real-Core responses validated by the generated DTO validator, the generated TS
validator (`--check`), and recomputation of the vendored upstream Git blobs and LICENSE hash.
This is source/contract evidence; real model/SDK execution is explicitly out.
"""

from __future__ import annotations

import copy
import hashlib
import json
import subprocess
import sys
from pathlib import Path

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
SCHEMA_PATH = ROOT / "packages/contracts/v1/model-provider.schema.json"
REGISTRY_PATH = ROOT / "config/model-providers/registry.json"
GENERATED = ROOT / "packages/contracts/generated/model-provider-contract.ts"
UPSTREAM = ROOT / "config/model-providers/upstream"
GENERATOR = "scripts/contracts/generate_model_provider_contract.py"
FIXTURES = ROOT / "config/model-providers/test-fixtures/resolve-boundary-cases.json"
CAPTURED = ROOT / "config/model-providers/test-fixtures/captured"
COMMIT = "6db105e3e575aae1e969d04e8d0c827e26f1f48a"
LICENSE_SHA256 = "7f87440f001716646259295ac197ef608a541a8eb099c26e4e159a2f95080438"
INDEX_EMBEDDING = "text-embedding-qwen3-embedding-0.6b"
LEGACY_NOTE = (
    "Read-only snapshot of the existing v1 model-configuration (no transport address, credential reference or key). "
    "This resolver does not write it or wire its channel; only answer and embedding have a known capability gate."
)
CAPTURED_ROUTES = [
    "resolve-answer-deep",
    "resolve-speech-fast",
    "resolve-document-check-deep",
    "resolve-embedding-no-binding",
    "resolve-answer-deep-v1-bound",
    "resolve-embedding-preserved",
]
CAPTURED_REJECTIONS = [
    "rejection-request-invalid",
    "rejection-cross-identity",
    "rejection-embedding-legacy-conflict",
]


def schema() -> dict:
    return json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


def registry() -> dict:
    return json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))


def validator(definition: str | None = None) -> Draft202012Validator:
    document = schema()
    base = {"$schema": document["$schema"], "$defs": document["$defs"]}
    if definition is None:
        return Draft202012Validator(document)
    base["$ref"] = f"#/$defs/{definition}"
    return Draft202012Validator(base)


def errors(definition: str, value: object) -> list:
    return sorted(validator(definition).iter_errors(value), key=lambda e: list(e.absolute_path))


def git_blob(data: bytes) -> str:
    return hashlib.sha1(b"blob " + str(len(data)).encode("ascii") + b"\0" + data).hexdigest()


def shared_cases() -> list[dict]:
    document = json.loads(FIXTURES.read_text(encoding="utf-8"))
    assert document["schema"] == "archeaxis.model-provider-resolve-cases/v1"
    cases = document["cases"]
    assert len(cases) >= 40, len(cases)
    return cases


def captured(name: str) -> dict:
    return json.loads((CAPTURED / f"{name}.json").read_text(encoding="utf-8"))


def test_schema_is_valid_and_the_registry_snapshot_conforms():
    Draft202012Validator.check_schema(schema())
    snapshot = registry()
    assert not errors(None, snapshot), errors(None, snapshot)
    assert snapshot["schema"] == "archeaxis.model-provider-registry/v1"
    assert snapshot["catalog"]["commit"] == COMMIT
    assert snapshot["catalog"]["license"] == "MIT"
    assert snapshot["providers"] and snapshot["models"] and snapshot["purposes"]
    assert {p["id"] for p in snapshot["providers"]} == {
        "openai", "anthropic", "gemini", "ollama", "lmstudio", "local-kokoro",
    }
    assert {p["purpose"] for p in snapshot["purposes"]} == {
        "answer", "retest", "material", "document_check", "embedding", "companion", "speech",
    }
    # No pinned SDK package is confirmed installed in this checkout: every installed flag is false.
    for name in ("openai", "anthropic", "gemini", "ollama", "lmstudio"):
        assert snapshot["sdk_pins"][name]["installed"] is False
    assert snapshot["sdk_pins"]["lmstudio"]["version"] == "2.0.0"
    assert snapshot["sdk_pins"]["local-kokoro"] is None
    # No price, credential or endpoint claims in the snapshot. The raw upstream files contain
    # historical public catalog prices and endpoint/documentation URLs, but the generated snapshot
    # drops them; historical prices are not real-time prices and links are provenance, not keys.
    blob = REGISTRY_PATH.read_text(encoding="utf-8")
    for forbidden in (
        "pricing", "perMillionTokens", "apiKey", "api_key", "baseUrl", "endpointConfigs",
        "real prices:",
    ):
        assert forbidden not in blob, forbidden
    notes = "\n".join(snapshot["policy"]["notes"]).lower()
    assert "not a real-time price" in notes
    assert "not api keys or credentials" in notes
    assert "historical public catalog data" in notes
    assert "historical public price fields" in notes
    assert "endpoint/documentation urls" in notes
    assert "drops" in notes
    assert snapshot["policy"]["real_prices"] is False
    assert snapshot["policy"]["real_calls"] is False
    assert snapshot["policy"]["auto_authorize"] is False
    assert snapshot["policy"]["implicit_fallback"] is False
    assert snapshot["policy"]["credentials_included"] is False


def test_catalog_pins_eight_upstream_paths_and_one_local_duplicate():
    snapshot = registry()
    catalog = snapshot["catalog"]
    assert len(catalog["source_files"]) == 8
    assert len(catalog["local_duplicates"]) == 1
    paths = [f["path"] for f in catalog["source_files"]]
    assert paths == [
        "package.json", "data/providers.json", "data/models.json", "data/provider-models.json",
        "src/registry.ts", "src/registry-loader.ts", "src/schemas/provider.ts", "src/schemas/model.ts",
    ]
    assert "providers.json" not in paths
    upstream = next(f for f in catalog["source_files"] if f["path"] == "data/providers.json")
    duplicate = catalog["local_duplicates"][0]
    assert duplicate["path"] == "providers.json"
    assert duplicate["vendored_as"] == "upstream/providers.json"
    assert duplicate["local_duplicate_of"] == "data/providers.json"
    assert duplicate["blob"] == upstream["blob"]
    assert duplicate["sha256"] == upstream["sha256"]
    assert "not a distinct upstream path" in duplicate["note"]
    assert not any(f["vendored_as"] == "upstream/providers.json" for f in catalog["source_files"])
    assert len({f["path"] for f in catalog["source_files"]}) == 8

    def mutated(function):
        value = copy.deepcopy(snapshot)
        function(value)
        return value

    def add_ninth_source(v):
        copied = copy.deepcopy(next(f for f in v["catalog"]["source_files"] if f["path"] == "data/providers.json"))
        copied["path"] = "providers.json"
        copied["vendored_as"] = "upstream/root-providers.json"
        v["catalog"]["source_files"].append(copied)

    def move_duplicate_into_sources(v):
        dup = copy.deepcopy(v["catalog"]["local_duplicates"][0])
        v["catalog"]["source_files"].append({
            "path": dup["local_duplicate_of"], "blob": dup["blob"], "sha256": dup["sha256"],
            "vendored_as": "upstream/extra-copy.json",
        })

    cases = {
        "missing upstream source": mutated(lambda v: v["catalog"]["source_files"].pop(0)),
        "ninth upstream source (root providers.json)": mutated(add_ninth_source),
        "wrong blob shape": mutated(lambda v: v["catalog"]["source_files"][0].__setitem__("blob", "zz")),
        "local duplicate moved into sources": mutated(move_duplicate_into_sources),
        "local duplicates empty": mutated(lambda v: v["catalog"].__setitem__("local_duplicates", [])),
        "two local duplicates": mutated(
            lambda v: v["catalog"]["local_duplicates"].append(copy.deepcopy(v["catalog"]["local_duplicates"][0]))
        ),
        "forged local blob shape": mutated(lambda v: v["catalog"]["local_duplicates"][0].__setitem__("blob", "1234")),
        "wrong local_duplicate_of": mutated(lambda v: v["catalog"]["local_duplicates"][0].__setitem__("local_duplicate_of", "providers.json")),
        "wrong duplicate path": mutated(lambda v: v["catalog"]["local_duplicates"][0].__setitem__("path", "root.json")),
        "extra credential field in catalog": mutated(lambda v: v["catalog"].__setitem__("api_key", "secret")),
        "extra credential field in duplicate": mutated(lambda v: v["catalog"]["local_duplicates"][0].__setitem__("credential_ref", "aak_cred_x")),
        "missing local duplicate note": mutated(lambda v: v["catalog"]["local_duplicates"][0].pop("note")),
    }
    for name, value in cases.items():
        assert errors("Registry", value), name


def test_schema_and_semantics_reject_tampered_registry_shapes():
    snapshot = registry()

    def mutated(function):
        value = copy.deepcopy(snapshot)
        function(value)
        return value

    cases = {
        "missing license": mutated(lambda v: v["catalog"].pop("license")),
        "empty license file": mutated(lambda v: v["catalog"].__setitem__("license_file", "")),
        "unsupported license": mutated(lambda v: v["providers"][0].__setitem__("license", "AGPL-3.0")),
        "bad sdk version": mutated(lambda v: v["sdk_pins"]["openai"].__setitem__("version", "next")),
        "missing sdk license": mutated(lambda v: v["sdk_pins"]["anthropic"].pop("license")),
        "duplicate capability": mutated(lambda v: v["models"][0].__setitem__("capabilities", ["text", "text"])),
        "unknown purpose": mutated(lambda v: v["purposes"][0].__setitem__("purpose", "transcribe")),
        "malformed model route": mutated(lambda v: v["purposes"][0]["routes"].__setitem__("fast", "not-a-model")),
        "extra price field": mutated(lambda v: v["models"][0].__setitem__("pricing", {"input": 1})),
        "extra credential field": mutated(lambda v: v["providers"][0].__setitem__("credential_ref", "aak_cred_x")),
    }
    for name, value in cases.items():
        assert errors("Registry", value), name


def resolved_fixture() -> dict:
    snapshot = registry()
    model = next(m for m in snapshot["models"] if m["id"] == "openai/gpt-5")
    provider = next(p for p in snapshot["providers"] if p["id"] == "openai")
    return {
        "schema": "archeaxis.model-provider-resolution/v1",
        "purpose": "answer",
        "lane": "deep",
        "required_capability": "text",
        "provider": {k: provider[k] for k in ("id", "display_name", "kind", "license", "adapter", "execution")},
        "model": model,
        "sdk": snapshot["sdk_pins"]["openai"],
        "execution": {"state": "NOT_WIRED", "invoked": False, "real_calls": 0, "sdk_installed": False},
        "fallback": {"mode": "none", "candidates": [], "attempted": []},
        "embedding_identity": None,
        "legacy_configuration": {
            "source": "v1_model_configuration", "read": True, "revision": 0, "v1_purpose": "answer",
            "binding_present": False, "profile_id": None, "credential_bound": False,
            "protocol_match": None, "model_match": None,
            "permission_gate": "machine.answer", "permission_gate_state": "ENABLED",
            "execution": "NOT_WIRED", "note": LEGACY_NOTE,
        },
        "readiness": {
            "registered": True, "sdk_pin_required": True, "sdk_installed": False,
            "execution": "NOT_WIRED", "wired": False, "authorization": "NOT_GRANTED",
            "invoked": False, "real_calls": 0,
            "classification": ["REGISTERED", "SDK_NOT_INSTALLED", "NOT_WIRED", "NOT_GRANTED"],
        },
        "authorization": "NOT_GRANTED",
    }


def test_resolved_route_fixture_is_valid_and_cannot_claim_execution_or_fallback():
    fixture = resolved_fixture()
    assert not errors("ResolvedRoute", fixture), errors("ResolvedRoute", fixture)

    def invalid(mutate):
        value = copy.deepcopy(fixture)
        mutate(value)
        return value

    cases = {
        "claims invocation": invalid(lambda v: v["execution"].__setitem__("invoked", True)),
        "claims real calls": invalid(lambda v: v["execution"].__setitem__("real_calls", 1)),
        "claims authorization": invalid(lambda v: v.__setitem__("authorization", "GRANTED")),
        "claims attempted fallback": invalid(lambda v: v["fallback"].__setitem__("attempted", ["anthropic/claude-sonnet-4-5"])),
        "unknown capability": invalid(lambda v: v.__setitem__("required_capability", "video")),
        "extra price field": invalid(lambda v: v.__setitem__("price", 0)),
        "missing readiness": invalid(lambda v: v.pop("readiness")),
        "readiness claims wired": invalid(lambda v: v["readiness"].__setitem__("wired", True)),
        "readiness claims authorization": invalid(lambda v: v["readiness"].__setitem__("authorization", "GRANTED")),
        "readiness claims invocation": invalid(lambda v: v["readiness"].__setitem__("invoked", True)),
        "readiness claims real calls": invalid(lambda v: v["readiness"].__setitem__("real_calls", 1)),
        "readiness unknown class": invalid(lambda v: v["readiness"].__setitem__("classification", ["REGISTERED", "READY", "NOT_GRANTED"])),
        "missing legacy configuration": invalid(lambda v: v.pop("legacy_configuration")),
        "legacy leaks credential_ref": invalid(lambda v: v["legacy_configuration"].__setitem__("credential_ref", "aak_cred_x")),
        "legacy leaks endpoint": invalid(lambda v: v["legacy_configuration"].__setitem__("endpoint", "http://127.0.0.1:1234/v1")),
        "legacy invents gate": invalid(lambda v: v["legacy_configuration"].__setitem__("permission_gate", "made.up")),
        "legacy invents gate state": invalid(lambda v: v["legacy_configuration"].__setitem__("permission_gate_state", "MAYBE")),
    }
    for name, value in cases.items():
        assert errors("ResolvedRoute", value), name

    explicit = copy.deepcopy(fixture)
    explicit["fallback"] = {
        "mode": "explicit",
        "candidates": [{"model_id": "anthropic/claude-sonnet-4-5", "provider_id": "anthropic",
                        "capability": "text", "execution": "NOT_WIRED"}],
        "attempted": [],
    }
    assert not errors("ResolvedRoute", explicit), errors("ResolvedRoute", explicit)
    embedding = copy.deepcopy(fixture)
    embedding["purpose"] = "embedding"
    embedding["required_capability"] = "embedding"
    embedding["embedding_identity"] = {
        "existing_model_id": None, "index_model_id": INDEX_EMBEDDING, "preserved": False,
        "state": "NO_EXISTING_BINDING", "migration": "NOT_PERFORMED",
        "index_persisted": False, "dimension": "UNKNOWN", "model_version": "UNVERIFIED",
        "identity_basis": "NO_V1_BINDING",
    }
    embedding["legacy_configuration"]["v1_purpose"] = "embedding"
    embedding["legacy_configuration"]["permission_gate"] = "search.semantic"
    assert not errors("ResolvedRoute", embedding), errors("ResolvedRoute", embedding)
    for name, mutate in {
        "missing index_persisted": lambda v: v["embedding_identity"].pop("index_persisted"),
        "missing dimension": lambda v: v["embedding_identity"].pop("dimension"),
        "missing model_version": lambda v: v["embedding_identity"].pop("model_version"),
        "missing identity_basis": lambda v: v["embedding_identity"].pop("identity_basis"),
        "claims a persistent index": lambda v: v["embedding_identity"].__setitem__("index_persisted", True),
        "invents a dimension": lambda v: v["embedding_identity"].__setitem__("dimension", 1536),
        "invents a model version": lambda v: v["embedding_identity"].__setitem__("model_version", "0.6b-verified"),
        "invents model-id-only basis": lambda v: v["embedding_identity"].__setitem__("identity_basis", "MODEL_ID_ONLY"),
    }.items():
        bad = copy.deepcopy(embedding)
        mutate(bad)
        assert errors("ResolvedRoute", bad), name
    preserved = copy.deepcopy(embedding)
    preserved["embedding_identity"] = {
        "existing_model_id": INDEX_EMBEDDING, "index_model_id": INDEX_EMBEDDING, "preserved": True,
        "state": "PRESERVED", "migration": "NOT_REQUIRED",
        "index_persisted": False, "dimension": "UNKNOWN", "model_version": "UNVERIFIED",
        "identity_basis": "FULL_V1_IDENTITY_MATCH",
    }
    preserved["legacy_configuration"].update({
        "revision": 1, "binding_present": True, "profile_id": "local-embed",
        "protocol_match": True, "model_match": True,
    })
    assert not errors("ResolvedRoute", preserved), errors("ResolvedRoute", preserved)
    speech = copy.deepcopy(fixture)
    speech["purpose"] = "speech"
    speech["required_capability"] = "speech"
    speech["sdk"] = None
    speech["provider"]["id"] = "local-kokoro"
    speech["provider"]["license"] = "LicenseRef-AAOS-Local-Channel"
    speech["provider"]["adapter"] = "existing-local-kokoro"
    speech["provider"]["execution"] = "EXISTING_CHANNEL_NOT_WIRED"
    speech["execution"]["state"] = "EXISTING_CHANNEL_NOT_WIRED"
    speech["readiness"].update({
        "sdk_pin_required": False,
        "execution": "EXISTING_CHANNEL_NOT_WIRED",
        "classification": ["REGISTERED", "SDK_NOT_APPLICABLE", "EXISTING_CHANNEL_NOT_WIRED", "NOT_GRANTED"],
    })
    speech["legacy_configuration"].update({
        "v1_purpose": "none", "permission_gate": None, "permission_gate_state": "NO_KNOWN_GATE",
        "execution": "EXISTING_CHANNEL_NOT_WIRED",
    })
    assert not errors("ResolvedRoute", speech), errors("ResolvedRoute", speech)


def test_resolve_request_is_strict_and_names_every_purpose():
    base = {"purpose": "answer", "lane": "deep"}
    assert not errors("ResolveRequest", base)
    explicit = {**base, "fallback_mode": "explicit", "fallback": ["anthropic/claude-sonnet-4-5"]}
    assert not errors("ResolveRequest", explicit)
    assert not errors("ResolveRequest", {**base, "model": "openai/gpt-5"})
    assert not errors("ResolveRequest", {**base, "model": None})
    long_model = "openai/" + "a" * 153
    assert len(long_model) == 160
    assert not errors("ResolveRequest", {**base, "model": long_model})
    for name, value in {
        "implicit fallback flag": {**base, "allow_fallback": True},
        "auto fallback mode": {**base, "fallback_mode": "auto"},
        "null fallback mode": {**base, "fallback_mode": None},
        "unknown purpose": {"purpose": "transcribe", "lane": "deep"},
        "missing purpose": {"lane": "deep"},
        "missing lane": {"purpose": "answer"},
        "unknown lane": {"purpose": "answer", "lane": "turbo"},
        "malformed model": {**base, "model": "gpt-5"},
        "empty model": {**base, "model": ""},
        "uppercase provider": {**base, "model": "OpenAI/gpt-5"},
        "overlong model": {**base, "model": "openai/" + "a" * 154},
        "numeric model": {**base, "model": 7},
        "too many fallbacks": {**base, "fallback_mode": "explicit", "fallback": ["openai/gpt-5"] * 9},
        "null fallback": {**base, "fallback_mode": "explicit", "fallback": None},
        "fallback string": {**base, "fallback_mode": "explicit", "fallback": "anthropic/claude-sonnet-4-5"},
        "fallback object item": {**base, "fallback_mode": "explicit", "fallback": [{"model_id": "anthropic/claude-sonnet-4-5"}]},
        "fallback number item": {**base, "fallback_mode": "explicit", "fallback": [7]},
        "fallback bad item": {**base, "fallback_mode": "explicit", "fallback": ["bad-id"]},
    }.items():
        assert errors("ResolveRequest", value), name
    for purpose in ("answer", "retest", "material", "document_check", "embedding", "companion", "speech"):
        assert not errors("ResolveRequest", {"purpose": purpose, "lane": "fast"}), purpose


def test_shared_resolve_boundary_fixtures_match_json_schema():
    cases = shared_cases()
    invalid = 0
    semantic = 0
    positive = 0
    for case in cases:
        name = case["name"]
        value = case["request"]
        actual_valid = not errors("ResolveRequest", value)
        assert actual_valid == case["request_schema_valid"], name
        rejection = case["rejection"]
        status = case["status"]
        if actual_valid:
            if rejection is None:
                positive += 1
                assert status is None, name
            else:
                semantic += 1
                assert status in (409, 422), name
                assert isinstance(rejection, str) and rejection, name
        else:
            invalid += 1
            assert rejection == "MODEL_RESOLVE_REQUEST_INVALID", name
            assert status == 422, name
    assert invalid >= 20 and semantic >= 10 and positive >= 5, (invalid, semantic, positive)
    assert sum(1 for c in cases if c["rejection"] == "NEEDS_INDEX_REBUILD" and c["status"] == 409) >= 2


def test_captured_core_responses_conform_to_schema_and_r4_semantics():
    snapshot = registry()
    assert captured("registry") == snapshot, "captured registry differs from the tracked snapshot"
    routes: dict[str, dict] = {}
    for name in CAPTURED_ROUTES:
        route = captured(name)
        routes[name] = route
        assert not errors("ResolvedRoute", route), (name, errors("ResolvedRoute", route))
        assert route["authorization"] == "NOT_GRANTED"
        assert route["execution"]["invoked"] is False and route["execution"]["real_calls"] == 0
        assert route["readiness"]["authorization"] == "NOT_GRANTED"
        assert route["readiness"]["wired"] is False and route["readiness"]["invoked"] is False
        assert route["readiness"]["real_calls"] == 0
        assert route["readiness"]["registered"] is True
        assert route["readiness"]["classification"][0] == "REGISTERED"
        assert route["readiness"]["classification"][-1] == "NOT_GRANTED"
        text = json.dumps(route, ensure_ascii=False)
        for secret in ("127.0.0.1", "aak_cred_", "credential_ref", "synthetic-answer-model"):
            assert secret not in text, (name, secret)
    for name in CAPTURED_REJECTIONS:
        rejection = captured(name)
        assert not errors("Rejection", rejection), (name, errors("Rejection", rejection))
        assert rejection["error"] in {"MODEL_RESOLVE_REQUEST_INVALID", "NEEDS_INDEX_REBUILD"}

    # answer/deep captured from a fresh v1 config (revision 0, no binding, known gate ENABLED).
    answer = routes["resolve-answer-deep"]
    assert answer["model"]["id"] == "openai/gpt-5"
    assert answer["readiness"]["classification"] == ["REGISTERED", "SDK_NOT_INSTALLED", "NOT_WIRED", "NOT_GRANTED"]
    assert answer["legacy_configuration"]["source"] == "v1_model_configuration"
    assert answer["legacy_configuration"]["read"] is True
    assert answer["legacy_configuration"]["revision"] == 0
    assert answer["legacy_configuration"]["v1_purpose"] == "answer"
    assert answer["legacy_configuration"]["binding_present"] is False
    assert answer["legacy_configuration"]["permission_gate"] == "machine.answer"
    assert answer["legacy_configuration"]["permission_gate_state"] == "ENABLED"
    assert answer["legacy_configuration"]["note"] == LEGACY_NOTE
    assert answer["embedding_identity"] is None

    # speech: no external SDK, no v1 purpose, no known gate.
    speech = routes["resolve-speech-fast"]
    assert speech["sdk"] is None and speech["provider"]["id"] == "local-kokoro"
    assert speech["readiness"]["classification"] == [
        "REGISTERED", "SDK_NOT_APPLICABLE", "EXISTING_CHANNEL_NOT_WIRED", "NOT_GRANTED",
    ]
    assert speech["legacy_configuration"]["v1_purpose"] == "none"
    assert speech["legacy_configuration"]["binding_present"] is False
    assert speech["legacy_configuration"]["permission_gate"] is None
    assert speech["legacy_configuration"]["permission_gate_state"] == "NO_KNOWN_GATE"

    # document_check: worker not wired, no known gate.
    check = routes["resolve-document-check-deep"]
    assert check["provider"]["id"] == "gemini"
    assert check["execution"]["state"] == "NOT_WIRED"
    assert check["legacy_configuration"]["v1_purpose"] == "document_check"
    assert check["legacy_configuration"]["permission_gate_state"] == "NO_KNOWN_GATE"

    # embedding without a v1 binding: NOT preserved, no migration claimed.
    embedding = routes["resolve-embedding-no-binding"]
    identity = embedding["embedding_identity"]
    assert embedding["model"]["model_id"] == INDEX_EMBEDDING
    assert identity == {
        "existing_model_id": None, "index_model_id": INDEX_EMBEDDING, "preserved": False,
        "state": "NO_EXISTING_BINDING", "migration": "NOT_PERFORMED",
        "index_persisted": False, "dimension": "UNKNOWN", "model_version": "UNVERIFIED",
        "identity_basis": "NO_V1_BINDING",
    }
    assert identity["identity_basis"] == "NO_V1_BINDING" and identity["preserved"] is False
    assert identity["index_persisted"] is False
    assert embedding["legacy_configuration"]["binding_present"] is False
    assert embedding["legacy_configuration"]["permission_gate"] == "search.semantic"
    assert embedding["legacy_configuration"]["permission_gate_state"] == "ENABLED"
    assert embedding["readiness"]["classification"] == [
        "REGISTERED", "SDK_NOT_INSTALLED", "EXISTING_CHANNEL_NOT_WIRED", "NOT_GRANTED",
    ]

    # With a complete matching v1 binding identity: preserved=true, migration not required, safe
    # legacy facts only; still no persistent vector index and no invented dimension/version.
    preserved = routes["resolve-embedding-preserved"]
    assert preserved["embedding_identity"] == {
        "existing_model_id": INDEX_EMBEDDING, "index_model_id": INDEX_EMBEDDING, "preserved": True,
        "state": "PRESERVED", "migration": "NOT_REQUIRED",
        "index_persisted": False, "dimension": "UNKNOWN", "model_version": "UNVERIFIED",
        "identity_basis": "FULL_V1_IDENTITY_MATCH",
    }
    # `preserved: true` is only coherent with the complete-identity basis, never model-id-only.
    assert preserved["embedding_identity"]["identity_basis"] == "FULL_V1_IDENTITY_MATCH"
    assert preserved["embedding_identity"]["index_persisted"] is False
    legacy = preserved["legacy_configuration"]
    assert legacy["revision"] == 1
    assert legacy["binding_present"] is True and legacy["profile_id"] == "local-embed"
    assert legacy["credential_bound"] is False
    assert legacy["protocol_match"] is True and legacy["model_match"] is True
    assert legacy["permission_gate"] == "search.semantic"
    assert legacy["permission_gate_state"] == "ENABLED"

    # v1-bound answer still reports a safe binding summary; execution stays NOT_WIRED.
    bound = routes["resolve-answer-deep-v1-bound"]
    legacy = bound["legacy_configuration"]
    assert legacy["revision"] == 1 and legacy["binding_present"] is True
    assert legacy["profile_id"] == "local-text" and legacy["credential_bound"] is False
    assert legacy["protocol_match"] is False and legacy["model_match"] is False
    assert legacy["permission_gate"] == "machine.answer"
    assert bound["execution"]["state"] == "NOT_WIRED"
    assert bound["readiness"]["wired"] is False
    assert bound["embedding_identity"] is None

    # captured refusals keep their named codes.
    assert captured("rejection-request-invalid")["error"] == "MODEL_RESOLVE_REQUEST_INVALID"
    assert captured("rejection-cross-identity")["error"] == "NEEDS_INDEX_REBUILD"
    assert captured("rejection-embedding-legacy-conflict")["error"] == "NEEDS_INDEX_REBUILD"


def test_generated_ts_validator_checks_shared_requests_and_captured_responses():
    script = r"""
import fs from "node:fs";
const mapping = JSON.parse(process.argv[1]);
const mod = await import("./packages/contracts/generated/model-provider-contract.ts");
const read = (rel) => JSON.parse(fs.readFileSync(rel, "utf8"));
const cases = read("config/model-providers/test-fixtures/resolve-boundary-cases.json").cases;
for (const c of cases) {
  let accepted = true;
  try { mod.assertModelProviderDto("ResolveRequest", c.request); } catch { accepted = false; }
  if (accepted !== c.request_schema_valid) throw new Error(`TS validator disagrees with shared fixture ${c.name}`);
  if (accepted) {
    const got = mod.assertModelProviderDto("ResolveRequest", c.request);
    if (got !== c.request) throw new Error(`validator normalized request ${c.name}`);
  }
}
const registry = read("config/model-providers/test-fixtures/captured/registry.json");
if (mod.assertModelProviderDto("Registry", registry) !== registry) throw new Error("validator normalized Registry");
for (const name of mapping.routes) {
  const value = read(`config/model-providers/test-fixtures/captured/${name}.json`);
  if (mod.assertModelProviderDto("ResolvedRoute", value) !== value) throw new Error(`validator normalized ${name}`);
}
for (const name of mapping.rejections) {
  const value = read(`config/model-providers/test-fixtures/captured/${name}.json`);
  if (mod.assertModelProviderDto("Rejection", value) !== value) throw new Error(`validator normalized ${name}`);
}
// The generated validator stays strict on a mutated route/readiness block.
const bad = JSON.parse(JSON.stringify(read("config/model-providers/test-fixtures/captured/resolve-answer-deep.json")));
bad.readiness.wired = true;
let threw = false;
try { mod.assertModelProviderDto("ResolvedRoute", bad); } catch { threw = true; }
if (!threw) throw new Error("validator accepted wired=true");
console.log("model-provider-ts-validator-ok");
"""
    result = subprocess.run(
        ["node", "--input-type=module", "-e", script, json.dumps({
            "routes": CAPTURED_ROUTES, "rejections": CAPTURED_REJECTIONS,
        })],
        cwd=ROOT, capture_output=True, text=True,
    )
    assert result.returncode == 0, result.stderr + result.stdout
    assert "model-provider-ts-validator-ok" in result.stdout


def test_rejection_shape_is_exactly_error_and_message():
    assert not errors("Rejection", {"error": "MODEL_UNKNOWN", "message": "model x is not registered"})
    assert errors("Rejection", {"error": "MODEL_UNKNOWN"})
    assert errors("Rejection", {"error": "NEEDS_INDEX_REBUILD", "message": "…", "status": 200})
    snapshot = registry()
    assert all(p["execution"] in ("NOT_WIRED", "EXISTING_CHANNEL_NOT_WIRED") for p in snapshot["providers"])


def test_vendored_upstream_blobs_sha256_and_license_are_recomputable():
    snapshot = registry()
    license_bytes = (ROOT / "config/model-providers/LICENSE").read_bytes()
    assert hashlib.sha256(license_bytes).hexdigest() == LICENSE_SHA256
    assert snapshot["catalog"]["license_sha256"] == LICENSE_SHA256
    assert snapshot["catalog"]["license_blob"] == git_blob(license_bytes)
    assert "MIT License" in license_bytes.decode("utf-8")
    assert len(snapshot["catalog"]["source_files"]) == 8
    vendored = set()
    for pinned in snapshot["catalog"]["source_files"]:
        path = ROOT / "config/model-providers" / pinned["vendored_as"]
        assert path.is_file(), path
        data = path.read_bytes()
        assert git_blob(data) == pinned["blob"], pinned["path"]
        assert hashlib.sha256(data).hexdigest() == pinned["sha256"], pinned["path"]
        assert git_blob(data) != git_blob(b"")  # a real non-empty source file
        vendored.add(pinned["vendored_as"])
    # The separately recorded ninth component is a local byte-identical duplicate.
    duplicate = snapshot["catalog"]["local_duplicates"][0]
    dup_path = ROOT / "config/model-providers" / duplicate["vendored_as"]
    dup_bytes = dup_path.read_bytes()
    assert git_blob(dup_bytes) == duplicate["blob"] == snapshot["catalog"]["source_files"][1]["blob"]
    assert hashlib.sha256(dup_bytes).hexdigest() == duplicate["sha256"]
    assert dup_path.read_bytes() == (UPSTREAM / "data/providers.json").read_bytes()
    assert duplicate["vendored_as"] not in vendored
    # Vendored files: 8 upstream source files + 1 local duplicate + separately vendored LICENSE.
    actual_files = sorted(
        p.relative_to(UPSTREAM).as_posix() for p in UPSTREAM.rglob("*") if p.is_file()
    )
    assert len(actual_files) == 9, actual_files
    assert len(vendored) + 1 == 9
    assert (ROOT / "config/model-providers/LICENSE").is_file()
    assert "config/model-providers/LICENSE" not in vendored

    notice = (ROOT / "config/model-providers/NOTICE.md").read_text(encoding="utf-8")
    notice_flat = " ".join(notice.split()).lower()
    # The raw upstream snapshot really does carry historical public prices and endpoint URLs;
    # NOTICE must say so and must not repeat the old "No prices are vendored" contradiction.
    raw_models = json.loads((UPSTREAM / "data/models.json").read_text(encoding="utf-8"))["models"]
    priced = [m for m in raw_models if "pricing" in m and "perMillionTokens" in json.dumps(m["pricing"])]
    assert len(priced) >= 500, len(priced)
    raw_providers = json.loads((UPSTREAM / "data/providers.json").read_text(encoding="utf-8"))["providers"]
    assert any("endpointConfigs" in p and "baseUrl" in json.dumps(p["endpointConfigs"]) for p in raw_providers)
    assert "api.siliconflow.cn" in (UPSTREAM / "data/providers.json").read_text(encoding="utf-8")
    # The raw `metadata.website.apiKey` entries are public console/documentation URLs, not keys.
    def api_key_urls(node):
        if isinstance(node, dict):
            for key, value in node.items():
                if key == "apiKey":
                    yield value
                yield from api_key_urls(value)
        elif isinstance(node, list):
            for item in node:
                yield from api_key_urls(item)
    raw_key_urls = list(api_key_urls(json.loads((UPSTREAM / "data/providers.json").read_text(encoding="utf-8"))))
    assert raw_key_urls and all(isinstance(v, str) and v.startswith("https://") for v in raw_key_urls)
    # The curated snapshot drops those raw endpoint hosts and prices.
    snapshot_blob = REGISTRY_PATH.read_text(encoding="utf-8")
    assert "api.siliconflow.cn" not in snapshot_blob and "perMillionTokens" not in snapshot_blob
    assert "no prices are vendored" not in notice.lower()
    assert "No prices are vendored or claimed" not in notice
    for phrase in (
        "historical public catalog data", "historical public price fields",
        "endpoint/documentation URLs", "drops", "metadata.website.apiKey",
        "console/documentation URLs, not API keys",
    ):
        assert phrase.lower() in notice_flat, phrase
    for needle in (
        COMMIT, "MIT", "AGPL-3.0", "not invoked", "not a real-time price",
        "not api keys or credentials", "local duplicate", "eight", "LICENSE",
        "8 real upstream source files + 1 local duplicate",
    ):
        assert needle.lower() in notice_flat, needle
    assert "providers.json` is **not** a ninth upstream path" in notice
    # The generator recomputes both the snapshot and the TypeScript DTO, and reports no drift.
    result = subprocess.run([sys.executable, "-B", GENERATOR, "--check"], cwd=ROOT,
                            capture_output=True, text=True)
    assert result.returncode == 0, result.stdout + result.stderr


def test_connection_presets_are_independent_of_saved_models_and_preview_routes():
    from scripts.contracts.generate_model_provider_contract import (
        CONNECTION_PRESETS,
        build_connection_presets,
        connection_presets_ts,
    )

    rows = build_connection_presets(ROOT)
    assert (ROOT / CONNECTION_PRESETS).read_bytes() == connection_presets_ts(ROOT).encode()
    by_id = {row["id"]: row for row in rows}
    assert len(by_id) == len(rows) >= 35
    assert set("""
        deepseek dashscope hunyuan doubao zhipu moonshot minimax baidu-cloud spark silicon
        openai openai-responses anthropic gemini grok mistral cohere azure-openai aws-bedrock
        vertexai groq together fireworks deepinfra openrouter openai-compatible private
        lmstudio ollama llama-cpp vllm sglang xinference localai docker-model-runner
    """.split()) <= by_id.keys()
    assert all(set(row) == {"id", "name", "destination", "protocol", "endpoint",
                            "auth", "setup", "source"} for row in rows)
    assert all(row["name"] and row["setup"] and row["source"].startswith("https://") for row in rows)
    assert all(row["id"] not in registry()["sdk_pins"] for row in rows if row["destination"] == "self_hosted")


def test_connection_preset_network_and_auth_boundaries():
    from urllib.parse import urlsplit

    from scripts.contracts.generate_model_provider_contract import build_connection_presets

    rows = build_connection_presets(ROOT)
    for row in rows:
        dest, protocol, endpoint = row["destination"], row["protocol"], row["endpoint"]
        if protocol == "unsupported":
            assert endpoint == "" and row["auth"] == "unsupported"
        elif dest == "local":
            address = urlsplit(endpoint)
            assert address.scheme == "http" and address.hostname == "127.0.0.1" and address.port
            assert row["auth"] == "none"
            assert address.path == {"openai": "/v1", "ollama": ""}[protocol]
        elif dest == "self_hosted":
            assert endpoint == "" and protocol == "openai-buffered"
            assert row["auth"] in {"none", "bearer"}
        else:
            assert dest == "cloud"
            assert endpoint.startswith("https://") or (not endpoint and row["id"] == "openai-compatible")
            assert row["auth"] == {
                "openai-buffered": "bearer", "openai-responses": "bearer",
                "anthropic": "x-api-key", "gemini": "x-goog-api-key",
            }[protocol]
        assert not endpoint.endswith(("/", "/chat/completions", "/responses", "/messages", "/api/tags"))
    by_id = {row["id"]: row for row in rows}
    for key in ("azure-openai", "aws-bedrock", "vertexai"):
        assert by_id[key]["protocol"] == "unsupported"
    assert by_id["anthropic"]["endpoint"] == "https://api.anthropic.com"
    assert by_id["gemini"]["endpoint"] == "https://generativelanguage.googleapis.com"
    assert by_id["openai"]["endpoint"] == by_id["openai-responses"]["endpoint"] == "https://api.openai.com/v1"
    assert by_id["docker-model-runner"]["protocol"] == "ollama"


def test_generated_typescript_is_strict_and_not_hand_written():
    text = GENERATED.read_text(encoding="utf-8")
    assert text.startswith("// GENERATED from packages/contracts/v1/model-provider.schema.json")
    for expected in (
        "export type Registry =", "export type ResolvedRoute =", "export type ResolveRequest =",
        "export type Rejection =", "export type Readiness =", "export type LegacyConfiguration =",
        "export type LocalDuplicate =", "export type EmbeddingIdentity =",
        "export function assertModelProviderDto<T>",
        "Invalid model-provider contract", "const definitions: Record<string,Schema>",
        "export type ModelProviderDtoByName =",
    ):
        assert expected in text, expected
    # The generated runtime is a strict JSON validator, not a permissive type cast.
    for guard in ("Number.isFinite", "additionalProperties===false", "Number.isSafeInteger", "isJson"):
        assert guard in text, guard
    assert "export type Registry = any" not in text

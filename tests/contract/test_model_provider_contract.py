"""R3 model-provider registry/resolver contract checks.

Covers: tracked snapshot vs JSON Schema, strict request/response fixtures, the generated
TypeScript validator (`--check`), and recomputation of the vendored upstream Git blobs and
LICENSE hash. This is source/contract evidence; real model/SDK execution is explicitly out.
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
COMMIT = "6db105e3e575aae1e969d04e8d0c827e26f1f48a"
LICENSE_SHA256 = "7f87440f001716646259295ac197ef608a541a8eb099c26e4e159a2f95080438"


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
    # No price, credential or endpoint claims in the snapshot.
    blob = REGISTRY_PATH.read_text(encoding="utf-8")
    for forbidden in ("pricing", "perMillionTokens", "apiKey", "api_key", "baseUrl", "real prices:"):
        assert forbidden not in blob, forbidden
    assert snapshot["policy"]["real_prices"] is False
    assert snapshot["policy"]["real_calls"] is False
    assert snapshot["policy"]["auto_authorize"] is False
    assert snapshot["policy"]["implicit_fallback"] is False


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
    embedding["embedding_identity"] = {"existing_model_id": "text-embedding-qwen3-embedding-0.6b", "preserved": True}
    assert not errors("ResolvedRoute", embedding), errors("ResolvedRoute", embedding)
    speech = copy.deepcopy(fixture)
    speech["purpose"] = "speech"
    speech["required_capability"] = "speech"
    speech["sdk"] = None
    speech["provider"]["id"] = "local-kokoro"
    speech["provider"]["license"] = "LicenseRef-AAOS-Local-Channel"
    speech["provider"]["adapter"] = "existing-local-kokoro"
    speech["provider"]["execution"] = "EXISTING_CHANNEL_NOT_WIRED"
    speech["execution"]["state"] = "EXISTING_CHANNEL_NOT_WIRED"
    assert not errors("ResolvedRoute", speech), errors("ResolvedRoute", speech)


def test_resolve_request_is_strict_and_names_every_purpose():
    base = {"purpose": "answer", "lane": "deep"}
    assert not errors("ResolveRequest", base)
    explicit = {**base, "fallback_mode": "explicit", "fallback": ["anthropic/claude-sonnet-4-5"]}
    assert not errors("ResolveRequest", explicit)
    assert not errors("ResolveRequest", {**base, "model": "openai/gpt-5"})
    for name, value in {
        "implicit fallback flag": {**base, "allow_fallback": True},
        "auto fallback mode": {**base, "fallback_mode": "auto"},
        "unknown purpose": {"purpose": "transcribe", "lane": "deep"},
        "unknown lane": {"purpose": "answer", "lane": "turbo"},
        "malformed model": {**base, "model": "gpt-5"},
        "too many fallbacks": {**base, "fallback_mode": "explicit", "fallback": ["openai/gpt-5"] * 9},
    }.items():
        assert errors("ResolveRequest", value), name
    for purpose in ("answer", "retest", "material", "document_check", "embedding", "companion", "speech"):
        assert not errors("ResolveRequest", {"purpose": purpose, "lane": "fast"}), purpose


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
    assert len(snapshot["catalog"]["source_files"]) == 9
    for pinned in snapshot["catalog"]["source_files"]:
        path = ROOT / "config/model-providers" / pinned["vendored_as"]
        assert path.is_file(), path
        data = path.read_bytes()
        assert git_blob(data) == pinned["blob"], pinned["path"]
        assert hashlib.sha256(data).hexdigest() == pinned["sha256"], pinned["path"]
        assert git_blob(data) != git_blob(b"")  # a real non-empty source file
    notice = (ROOT / "config/model-providers/NOTICE.md").read_text(encoding="utf-8")
    for needle in (COMMIT, "MIT", "AGPL", "no prices", "not invoked"):
        assert needle.lower() in notice.lower(), needle
    # The generator recomputes both the snapshot and the TypeScript DTO, and reports no drift.
    result = subprocess.run([sys.executable, "-B", GENERATOR, "--check"], cwd=ROOT,
                            capture_output=True, text=True)
    assert result.returncode == 0, result.stdout + result.stderr


def test_generated_typescript_is_strict_and_not_hand_written():
    text = GENERATED.read_text(encoding="utf-8")
    assert text.startswith("// GENERATED from packages/contracts/v1/model-provider.schema.json")
    for expected in (
        "export type Registry =", "export type ResolvedRoute =", "export type ResolveRequest =",
        "export type Rejection =", "export function assertModelProviderDto<T>",
        "Invalid model-provider contract", "const definitions: Record<string,Schema>",
        "export type ModelProviderDtoByName =",
    ):
        assert expected in text, expected
    # The generated runtime is a strict JSON validator, not a permissive type cast.
    for guard in ("Number.isFinite", "additionalProperties===false", "Number.isSafeInteger", "isJson"):
        assert guard in text, guard
    assert "export type Registry = any" not in text

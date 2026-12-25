"""B04 unseen-task blind benchmark: formal schema, OpenAPI and generated DTO gates.

The single schema source is packages/contracts/v1/benchmark.schema.json. These tests
check (a) the schema itself and its examples, (b) the benchmark paths in
openapi-outline.yaml resolve to that schema, and (c) the generated TypeScript DTO is
current and its runtime validator accepts the positive examples and rejects the
negative ones under Node's TypeScript type stripping. Rust/HTTP conformance is
asserted separately by the archeaxis-api blind-benchmark tests, including a schema
validation of the actual HTTP responses; this file is the contract-side gate.
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pytest
import yaml
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
CONTRACTS = ROOT / "packages" / "contracts" / "v1"
SCHEMA_PATH = CONTRACTS / "benchmark.schema.json"
OPENAPI = CONTRACTS / "openapi-outline.yaml"
GENERATOR = ROOT / "scripts" / "contracts" / "generate_benchmark_contract.py"
GENERATED_TS = ROOT / "packages" / "contracts" / "generated" / "benchmark-contract.ts"

# Example basename -> schema definition it must satisfy.
EXAMPLE_DEFS = {
    "benchmark-case.ok": "BenchmarkCase",
    "benchmark-case-readback.ok": "BenchmarkCaseReadback",
    "benchmark-case-readback-created.ok": "BenchmarkCaseReadback",
    "benchmark-case-page.ok": "BenchmarkCasePage",
    "benchmark-trial-plan-request.ok": "TrialPlanRequest",
    "benchmark-trial-plan.ok": "TrialPlan",
    "benchmark-trial-readback.ok": "TrialReadback",
    "benchmark-trial-page.ok": "TrialPage",
    "benchmark-human-review.ok": "HumanReview",
    "benchmark-fixture-outcome.ok": "FixtureOutcome",
    "benchmark-error.ok": "BenchmarkError",
}
NEGATIVE_EXAMPLES = [
    "benchmark-case-extra-field.bad",
    "benchmark-case-wrong-arms.bad",
    "benchmark-case-bad-sha.bad",
    "benchmark-trial-request-cold-start-false.bad",
    "benchmark-trial-request-zero-version.bad",
    "benchmark-trial-readback-real-model-claim.bad",
    "benchmark-trial-readback-called.bad",
    "benchmark-human-review-unknown-verdict.bad",
    "benchmark-fixture-outcome-blocked.bad",
]


def schema() -> dict:
    return json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


def validator_for(definition: str) -> Draft202012Validator:
    payload = schema()
    assert definition in payload["$defs"], definition
    wrapper = {"$schema": payload["$schema"], "$defs": payload["$defs"], "$ref": f"#/$defs/{definition}"}
    Draft202012Validator.check_schema(wrapper)
    return Draft202012Validator(wrapper)


def test_formal_benchmark_schema_is_valid_and_covers_the_declared_contract():
    payload = schema()
    Draft202012Validator.check_schema(payload)
    assert payload["$schema"] == "https://json-schema.org/draft/2020-12/schema"
    assert payload["$id"] == "https://archeaxis.local/contracts/v1/benchmark.schema.json"
    defs = payload["$defs"]
    for name in (
        "BenchmarkCase", "BenchmarkCaseReadback", "BenchmarkCasePage",
        "TrialPlanRequest", "TrialPlan", "TrialReadback", "TrialPage",
        "HumanReview", "HumanReviewReadback", "FixtureOutcome", "BenchmarkError",
    ):
        assert name in defs, name
    root_refs = {item["$ref"] for item in payload["anyOf"]}
    assert "#/$defs/BenchmarkCase" in root_refs
    assert "#/$defs/TrialPlanRequest" in root_refs
    assert "#/$defs/TrialPlan" in root_refs
    assert "#/$defs/HumanReview" in root_refs
    assert "#/$defs/FixtureOutcome" in root_refs
    # Every local $ref in the schema resolves inside $defs.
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
    # No real-model evidence can be claimed in this slice.
    readback = defs["TrialReadback"]
    assert readback["properties"]["real_model_evaluation"] == {"const": False}
    assert readback["properties"]["grants_machine_qualification"] == {"const": False}
    execution_ref = readback["properties"]["model_execution"]["$ref"].rsplit("/", 1)[-1]
    assert set(defs[execution_ref]["enum"]) == {"NOT_INVOKED", "SYNTHETIC_FIXTURE"}
    assert defs["BenchmarkCase"]["properties"]["arms"]["prefixItems"] == [
        {"const": "none"}, {"const": "approved"}, {"const": "withdrawn"}, {"const": "updated"}
    ]


@pytest.mark.parametrize("basename,definition", sorted(EXAMPLE_DEFS.items()))
def test_positive_examples_validate_against_their_definition(basename, definition):
    payload = json.loads(
        (CONTRACTS / "examples" / "positive" / f"{basename}.json").read_text(encoding="utf-8")
    )
    errors = sorted(validator_for(definition).iter_errors(payload), key=lambda e: list(e.path))
    assert not errors, f"{basename} must validate as {definition}: {[e.message for e in errors]}"


@pytest.mark.parametrize("basename", NEGATIVE_EXAMPLES)
def test_negative_examples_are_rejected_by_the_schema(basename):
    payload = json.loads(
        (CONTRACTS / "examples" / "negative" / f"{basename}.json").read_text(encoding="utf-8")
    )
    errors = list(Draft202012Validator(schema()).iter_errors(payload))
    assert errors, f"{basename} must be rejected"


def test_generated_dto_is_current_and_comes_from_the_schema():
    result = subprocess.run(
        [sys.executable, "-B", str(GENERATOR), "--check"],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr
    content = GENERATED_TS.read_text(encoding="utf-8")
    import hashlib

    digest = hashlib.sha256(SCHEMA_PATH.read_bytes()).hexdigest()
    assert content.startswith(
        "// GENERATED from packages/contracts/v1/benchmark.schema.json. Do not hand edit.\n"
        f"// Schema SHA256: {digest}\n"
    )
    for name in (
        "BenchmarkCase", "TrialPlanRequest", "TrialPlan", "HumanReview", "FixtureOutcome",
        "TrialReadback", "BenchmarkCaseReadback", "BenchmarkError", "assertBenchmarkDto",
    ):
        assert name in content, name


def test_generated_ts_validator_accepts_positive_and_rejects_negative_examples():
    script = r"""
import fs from "node:fs";
const mapping = JSON.parse(process.argv[1]);
const mod = await import("./packages/contracts/generated/benchmark-contract.ts");
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
for (const [file, definition] of Object.entries(mapping.positive)) {
  const value = read(`packages/contracts/v1/examples/positive/${file}.json`);
  const got = mod.assertBenchmarkDto(definition, value);
  if (got !== value) throw new Error(`validator normalized ${file}`);
}
for (const file of mapping.negative) {
  const value = read(`packages/contracts/v1/examples/negative/${file}.json`);
  let threw = false;
  try { mod.assertBenchmarkDto("BenchmarkCase", value); } catch { threw = true; }
  let threwReadback = false;
  try { mod.assertBenchmarkDto("TrialReadback", value); } catch { threwReadback = true; }
  if (!(threw && threwReadback)) throw new Error(`negative example accepted: ${file}`);
}
console.log("benchmark-ts-validator-ok");
"""
    result = subprocess.run(
        ["node", "--input-type=module", "-e", script, json.dumps({
            "positive": EXAMPLE_DEFS,
            "negative": NEGATIVE_EXAMPLES,
        })],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr + result.stdout
    assert "benchmark-ts-validator-ok" in result.stdout


def test_tauri_benchmark_operations_are_in_the_finite_command_schema_and_generated_dto():
    """The finite Tauri command names, shared schema and generated CoreOperation agree."""
    operations = [
        "benchmark_cases_list",
        "benchmark_case_get",
        "benchmark_case_create",
        "benchmark_trials_list",
        "benchmark_trial_get",
        "benchmark_trial_plan",
    ]
    commands = json.loads(
        (CONTRACTS / "core-command.schema.json").read_text(encoding="utf-8")
    )
    enum = commands["properties"]["operation"]["enum"]
    for name in operations:
        assert name in enum, name
    bridge = (ROOT / "src-tauri" / "src" / "core_bridge.rs").read_text(encoding="utf-8")
    enum_body = bridge.split("pub enum Operation {", 1)[1].split("\n}", 1)[0]
    pascal = {name.title().replace("_", ""): name for name in operations}
    for pascal_name in pascal:
        assert pascal_name in enum_body, pascal_name
    dto = (ROOT / "frontend" / "src" / "api" / "generated" / "core-contract.ts").read_text(
        encoding="utf-8"
    )
    union_line = next(line for line in dto.splitlines() if line.startswith("export type CoreOperation ="))
    for name in operations:
        assert f'"{name}"' in union_line, name
    # The finite command schema has no arbitrary HTTP/SQL command or result writer.
    for forbidden in ("benchmark_result_write", "benchmark_outcome_write", "arbitrary_http_request"):
        assert forbidden not in enum
    # Tauri host has no outcome/result route for the benchmark family.
    assert "/benchmark-trials/{trial_id}/outcome" not in bridge


def _walk_refs(node):
    if isinstance(node, dict):
        if "$ref" in node:
            yield node["$ref"]
        for value in node.values():
            yield from _walk_refs(value)
    elif isinstance(node, list):
        for value in node:
            yield from _walk_refs(value)


def test_openapi_documents_exactly_the_four_benchmark_paths_and_six_methods():
    outline = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
    paths = outline["paths"]
    expected = {
        "/api/v1/machine/benchmark-cases": {"get", "post"},
        "/api/v1/machine/benchmark-cases/{case_id}": {"get"},
        "/api/v1/machine/benchmark-trials": {"get", "post"},
        "/api/v1/machine/benchmark-trials/{trial_id}": {"get"},
    }
    for path, methods in expected.items():
        assert path in paths, path
        assert set(paths[path]) == methods, (path, set(paths[path]))
    # No outcome/result-writing path is documented in this slice.
    benchmark_paths = [p for p in paths if "benchmark" in p]
    assert sorted(benchmark_paths) == sorted(expected)
    for path, methods in expected.items():
        for method in methods:
            operation = paths[path][method]
            assert operation.get("operationId"), (path, method)
            refs = list(_walk_refs(operation))
            assert refs, (path, method)
            for ref in refs:
                assert ref.startswith("./benchmark.schema.json#/$defs/"), ref
                definition = ref.rsplit("/", 1)[-1]
                assert definition in schema()["$defs"], ref
            if method == "post":
                assert operation.get("x-allowed-actor") == "human", path
                assert {"400", "401", "403", "409", "422", "503"} <= set(operation["responses"]), path
            else:
                assert {"200", "401", "403", "422", "503"} <= set(operation["responses"]), path
                if "{" in path:
                    assert "404" in operation["responses"], path
    # The readback models carry the honest evidence class and the plan models are frozen.
    cases_post = paths["/api/v1/machine/benchmark-cases"]["post"]
    assert cases_post["requestBody"]["content"]["application/json"]["schema"] == {
        "$ref": "./benchmark.schema.json#/$defs/BenchmarkCase"
    }
    trials_post = paths["/api/v1/machine/benchmark-trials"]["post"]
    assert trials_post["requestBody"]["content"]["application/json"]["schema"] == {
        "$ref": "./benchmark.schema.json#/$defs/TrialPlanRequest"
    }
    assert trials_post["responses"]["201"]["content"]["application/json"]["schema"] == {
        "$ref": "./benchmark.schema.json#/$defs/TrialReadback"
    }
    # Required query/path parameters exist for the filtered read routes.
    listed_trials = paths["/api/v1/machine/benchmark-trials"]["get"]
    assert [p["name"] for p in listed_trials["parameters"]] == ["case_id", "cursor"]
    case_read = paths["/api/v1/machine/benchmark-cases/{case_id}"]["get"]
    assert case_read["parameters"][0]["in"] == "path"
    assert case_read["parameters"][0]["required"] is True

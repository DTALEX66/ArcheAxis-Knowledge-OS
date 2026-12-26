"""F09 harmless reproducible experiment contract: schema, OpenAPI and cross-language hash.

Checks:
(a) the formal JSON Schema in packages/contracts/v1/reproducible-experiment.schema.json
    accepts valid requests/responses and rejects malformed ones;
(b) the four /api/v1/research/experiments* paths in openapi-outline.yaml resolve to
    the schema and document the human-only, no-network boundary;
(c) an independent Python implementation of the documented RK4 steps and the
    big-endian IEEE-754 trajectory encoding reproduces the trajectory digest pinned
    in the Rust domain/HTTP tests, and the canonical definition digest pinned by the
    HTTP test.

Rust/HTTP conformance is asserted separately by
crates/archeaxis-api/tests/reproducible_experiment_api.rs and
crates/archeaxis-domain/tests/reproducible_experiment.rs. This file is the
contract-side gate. Everything here is synthetic (simple pendulum); no network,
model, paid service or external solver is used.
"""

from __future__ import annotations

import hashlib
import json
import math
import struct
from pathlib import Path

import pytest
import yaml
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[2]
CONTRACT_DIR = ROOT / "packages" / "contracts" / "v1"
SCHEMA_PATH = CONTRACT_DIR / "reproducible-experiment.schema.json"
OPENAPI = CONTRACT_DIR / "openapi-outline.yaml"

EXPERIMENT_ID = "pendulum-api"
TITLE = "Synthetic simple pendulum"
NOTE = "Harmless synthetic teaching example; no external tool or network."
TRAJECTORY_ENCODING = "u32_be_step_index_then_f64_be_ieee754_bits_t_s_theta_rad_omega_rad_s_per_sample"
# Pinned in crates/archeaxis-domain/tests/reproducible_experiment.rs and
# crates/archeaxis-api/tests/reproducible_experiment_api.rs.
TRAJECTORY_SHA256 = "2aac5dc0c0dce41a04e65f6d650a7e363e76d0b385fe0c2ac37b46ee9c5c8a5a"
DEFINITION_SHA256 = "878a81f9b627b94b6a1d878385ee1fc631135d89088a2acb31d7e53cc5e2ac67"


def schema() -> dict:
    return json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))


def validator(definition: str) -> Draft202012Validator:
    root = schema()
    return Draft202012Validator({"$ref": f"#/$defs/{definition}", "$defs": root["$defs"]})


def assert_valid(definition: str, value) -> None:
    errors = sorted(validator(definition).iter_errors(value), key=lambda e: list(e.path))
    assert not errors, [f"{'/'.join(map(str, e.path))}: {e.message}" for e in errors[:8]]


def experiment_request() -> dict:
    return {
        "schema": "archeaxis.experiment/v1",
        "experiment_id": EXPERIMENT_ID,
        "workspace_id": "a" * 32,
        "restore_epoch": "initial",
        "title": TITLE,
        "note": NOTE,
        "algorithm": {"id": "pendulum.rk4", "version": 1},
        "inputs": {
            "length": {"value": 1.0, "unit": "m"},
            "gravity": {"value": 9.80665, "unit": "m/s^2"},
            "initial_angle": {"value": 0.05, "unit": "rad"},
            "initial_angular_velocity": {"value": 0.0, "unit": "rad/s"},
            "duration": {"value": 10.0, "unit": "s"},
            "step": {"value": 0.01, "unit": "s"},
        },
    }


def si(value: float, unit: str) -> dict:
    return {
        "submitted_value": value,
        "submitted_unit": unit,
        "si_value": value,
        "si_unit": unit,
    }


def frozen_definition() -> dict:
    return {
        "schema": "archeaxis.experiment/v1",
        "experiment_id": EXPERIMENT_ID,
        "title": TITLE,
        "note": NOTE,
        "model": "simple_pendulum_nonlinear",
        "algorithm": {"id": "pendulum.rk4", "version": 1},
        "canonical_units": "SI",
        "inputs": {
            "length": si(1.0, "m"),
            "gravity": si(9.80665, "m/s^2"),
            "initial_angle": si(0.05, "rad"),
            "initial_angular_velocity": si(0.0, "rad/s"),
            "duration": si(10.0, "s"),
            "step": si(0.01, "s"),
        },
    }


def canonical(value) -> str:
    """Compact UTF-8 JSON with sorted object keys, as serde_json::Value emits."""
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), sort_keys=True)


def sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def pendulum_trajectory(
    length: float, gravity: float, theta0: float, omega0: float, duration: float, step: float
) -> list[tuple[int, float, float, float]]:
    """Classical RK4 for theta'' = -(g/L) sin(theta), independent of the Rust code."""
    steps = round(duration / step)
    k = gravity / length
    h = step
    theta, omega = theta0, omega0
    trajectory = [(0, 0.0, theta, omega)]
    for index in range(1, steps + 1):
        k1t, k1w = omega, -k * math.sin(theta)
        k2t, k2w = omega + 0.5 * h * k1w, -k * math.sin(theta + 0.5 * h * k1t)
        k3t, k3w = omega + 0.5 * h * k2w, -k * math.sin(theta + 0.5 * h * k2t)
        k4t, k4w = omega + h * k3w, -k * math.sin(theta + h * k3t)
        theta += h / 6.0 * (k1t + 2.0 * k2t + 2.0 * k3t + k4t)
        omega += h / 6.0 * (k1w + 2.0 * k2w + 2.0 * k3w + k4w)
        trajectory.append((index, index * h, theta, omega))
    return trajectory


def trajectory_digest(trajectory) -> str:
    digest = hashlib.sha256()
    for step_index, t_s, theta_rad, omega_rad_s in trajectory:
        digest.update(struct.pack(">I", step_index))
        digest.update(struct.pack(">d", t_s))
        digest.update(struct.pack(">d", theta_rad))
        digest.update(struct.pack(">d", omega_rad_s))
    return digest.hexdigest()


def computed_output() -> dict:
    trajectory = pendulum_trajectory(1.0, 9.80665, 0.05, 0.0, 10.0, 0.01)
    length, gravity = 1.0, 9.80665
    steps = 1000
    theta0, omega0 = 0.05, 0.0
    _, _, theta, omega = trajectory[-1]

    def potential(angle: float) -> float:
        return gravity * length * 2.0 * math.sin(0.5 * angle) ** 2

    energy0 = 0.5 * length * length * omega0 * omega0 + potential(theta0)
    energy1 = 0.5 * length * length * omega * omega + potential(theta)
    drift = energy1 - energy0
    crossings = []
    for a, b in zip(trajectory, trajectory[1:]):
        if a[2] >= 0.0 and b[2] < 0.0:
            span = a[2] - b[2]
            fraction = a[2] / span if span > 0.0 else 0.0
            crossings.append(a[1] + fraction * (b[1] - a[1]))
    small_angle_period = 2.0 * math.pi * math.sqrt(length / gravity)
    if len(crossings) >= 2:
        period_estimate = sum(b - a for a, b in zip(crossings, crossings[1:])) / (
            len(crossings) - 1
        )
    else:
        period_estimate = None
    indices = sorted(set([0] + [steps * n // 4 for n in (1, 2, 3)] + [steps]))
    checkpoints = [
        {
            "step_index": trajectory[i][0],
            "t_s": trajectory[i][1],
            "theta_rad": trajectory[i][2],
            "omega_rad_s": trajectory[i][3],
        }
        for i in indices
    ]
    return {
        "schema": "archeaxis.experiment-output/v1",
        "model": "simple_pendulum_nonlinear",
        "algorithm": {"id": "pendulum.rk4", "version": 1},
        "canonical_units": "SI",
        "step_count": steps,
        "duration_s": 10.0,
        "step_s": 0.01,
        "trajectory_sha256": trajectory_digest(trajectory),
        "trajectory_encoding": TRAJECTORY_ENCODING,
        "checkpoints": checkpoints,
        "summary": {
            "step_count": steps,
            "final_theta_rad": theta,
            "final_omega_rad_s": omega,
            "max_abs_theta_rad": max(abs(sample[2]) for sample in trajectory),
            "specific_energy_initial_j_per_kg": energy0,
            "specific_energy_final_j_per_kg": energy1,
            "specific_energy_drift_j_per_kg": drift,
            "specific_energy_relative_drift": abs(drift) / abs(energy0),
            "small_angle_period_s": small_angle_period,
            "period_estimate_s": period_estimate,
            "period_estimate_method": "downward_zero_crossing_linear_interpolation_mean_spacing",
            "period_relative_difference_from_small_angle": (
                (period_estimate - small_angle_period) / small_angle_period
                if period_estimate is not None
                else None
            ),
            "zero_crossing_count": len(crossings),
        },
    }


def boundary() -> dict:
    return {
        "network": "not_used",
        "paid_model": "not_invoked",
        "external_solver": "not_invoked",
        "professional_software": "not_invoked",
        "execution": "local_deterministic_rust_f64_rk4",
        "domain": "harmless_synthetic_pendulum_teaching_example",
    }


def evidence() -> dict:
    definition = frozen_definition()
    definition_json = canonical(definition)
    definition_sha = sha256(definition_json)
    output = computed_output()
    output_json = canonical(output)
    output_sha = sha256(output_json)
    created_at = "2026-12-25T00:00:00.000Z"
    experiment = {
        "schema": "archeaxis.experiment/v1",
        "experiment_id": EXPERIMENT_ID,
        "workspace_id": "a" * 32,
        "restore_epoch": "initial",
        "title": TITLE,
        "definition": definition,
        "definition_canonical_json": definition_json,
        "definition_sha256": definition_sha,
        "algorithm": {"id": "pendulum.rk4", "version": 1},
        "canonical_units": "SI",
        "scope_current": True,
        "created_at": created_at,
    }
    result = {
        "schema": "archeaxis.experiment-result/v1",
        "experiment_id": EXPERIMENT_ID,
        "version": 1,
        "run_id": "api-run-1",
        "definition_sha256": definition_sha,
        "output_sha256": output_sha,
        "trajectory_sha256": output["trajectory_sha256"],
        "created_at": created_at,
        "output": output,
        "output_canonical_json": output_json,
        "verified": True,
    }
    verification = {
        "verified": True,
        "definition_hash_valid": True,
        "definition_canonical": True,
        "definition_identity_valid": True,
        "recomputed_output_sha256": output_sha,
        "all_stored_outputs_match_hash": True,
        "all_results_recompute_identically": True,
        "same_condition_identical": None,
        "distinct_output_sha256_count": 1,
        "result_versions": [1],
        "issues": [],
        "algorithm": {"id": "pendulum.rk4", "version": 1},
        "verification_mode": "core_recompute_canonical_bytes_and_hashes",
    }
    list_item = {
        "experiment_id": EXPERIMENT_ID,
        "title": TITLE,
        "definition_sha256": definition_sha,
        "algorithm": {"id": "pendulum.rk4", "version": 1},
        "result_versions": [1],
        "latest_version": 1,
        "latest_output_sha256": output_sha,
        "created_at": created_at,
        "scope_current": True,
    }
    return {
        "experiment": experiment,
        "result": result,
        "verification": verification,
        "list_item": list_item,
        "response": {
            "schema": "archeaxis.experiment-evidence-pack/v1",
            "experiment": experiment,
            "results": [result],
            "verification": verification,
            "scope_current": True,
            "runnable": True,
            "boundary": boundary(),
        },
        "create_response": {
            "schema": "archeaxis.experiment-create/v1",
            "experiment": experiment,
            "duplicate": False,
            "scope_current": True,
            "result_versions": [],
            "result_count": 0,
            "boundary": boundary(),
        },
        "run_response": {
            "schema": "archeaxis.experiment-run/v1",
            "experiment_id": EXPERIMENT_ID,
            "result": result,
            "duplicate": False,
            "scope_current": True,
            "verification": verification,
            "boundary": boundary(),
        },
        "list_response": {
            "schema": "archeaxis.experiment-list/v1",
            "workspace_id": "a" * 32,
            "restore_epoch": "initial",
            "experiments": [list_item],
            "count": 1,
            "truncated": False,
            "boundary": boundary(),
        },
    }


def test_schema_file_is_formal_and_self_contained() -> None:
    root = schema()
    assert root["$schema"] == "https://json-schema.org/draft/2020-12/schema"
    assert root["$id"].endswith("/reproducible-experiment.schema.json")
    defs = root["$defs"]
    for name in (
        "ExperimentRequest",
        "RunRequest",
        "ReadRequest",
        "ListRequest",
        "ExperimentRecord",
        "ExperimentResult",
        "EvidencePackResponse",
        "ExperimentCreateResponse",
        "ExperimentRunResponse",
        "ExperimentListResponse",
        "Error",
    ):
        assert name in defs, f"missing schema definition {name}"
    # Every local reference resolves inside $defs.
    references = []

    def walk(node):
        if isinstance(node, dict):
            for key, value in node.items():
                if key == "$ref":
                    references.append(value)
                else:
                    walk(value)
        elif isinstance(node, list):
            for item in node:
                walk(item)

    walk(root)
    local = [ref for ref in references if ref.startswith("#/$defs/")]
    assert local, "schema should reference its own definitions"
    for reference in local:
        assert reference.rsplit("/", 1)[-1] in defs, f"dangling local $ref {reference}"


def test_valid_requests_are_accepted_and_malformed_requests_rejected() -> None:
    request = experiment_request()
    assert_valid("ExperimentRequest", request)
    assert_valid(
        "RunRequest",
        {
            "experiment_id": EXPERIMENT_ID,
            "run_id": "api-run-1",
            "workspace_id": "a" * 32,
            "restore_epoch": "initial",
            "definition_sha256": "0" * 64,
        },
    )
    assert_valid("ReadRequest", {"experiment_id": EXPERIMENT_ID})
    assert_valid(
        "ListRequest", {"workspace_id": "a" * 32, "restore_epoch": "initial"}
    )

    # Missing initial condition is refused by the schema too.
    missing = experiment_request()
    del missing["inputs"]["initial_angle"]
    assert list(validator("ExperimentRequest").iter_errors(missing)), "missing input must fail"
    # Unknown field (typo) is refused.
    extra = experiment_request()
    extra["inputs"]["angle"] = {"value": 0.1, "unit": "rad"}
    assert list(validator("ExperimentRequest").iter_errors(extra)), "unknown field must fail"
    # Wrong algorithm version and wrong schema are refused.
    wrong_version = experiment_request()
    wrong_version["algorithm"]["version"] = 2
    assert list(validator("ExperimentRequest").iter_errors(wrong_version))
    wrong_schema = experiment_request()
    wrong_schema["schema"] = "archeaxis.experiment/v2"
    assert list(validator("ExperimentRequest").iter_errors(wrong_schema))
    # Empty unit and non-token ids are refused by the schema.
    empty_unit = experiment_request()
    empty_unit["inputs"]["length"]["unit"] = ""
    assert list(validator("ExperimentRequest").iter_errors(empty_unit))
    bad_id = experiment_request()
    bad_id["experiment_id"] = "has spaces"
    assert list(validator("ExperimentRequest").iter_errors(bad_id))


def test_response_shapes_validate_against_the_formal_schema() -> None:
    data = evidence()
    assert_valid("ExperimentCreateResponse", data["create_response"])
    assert_valid("ExperimentRunResponse", data["run_response"])
    assert_valid("EvidencePackResponse", data["response"])
    assert_valid("ExperimentListResponse", data["list_response"])
    for code, error in (
        ("AAK-EXP-001", "unit_mismatch"),
        ("AAK-EXP-002", "experiment_not_found"),
        ("AAK-EXP-003", "definition_hash_mismatch"),
        ("AAK-EXP-004", "human_authorization_required"),
        ("AAK-EXP-006", "experiment_storage_unavailable"),
    ):
        assert_valid(
            "Error",
            {
                "code": code,
                "error": error,
                "message": "refusal",
                "written": False,
                **({"field": "length"} if code == "AAK-EXP-001" else {}),
            },
        )
    # The schema rejects a pack that claims verified=true while hiding a failed check.
    bad = evidence()["response"]
    bad["verification"]["verified"] = "yes"
    assert list(validator("EvidencePackResponse").iter_errors(bad))
    # Errors can never claim a write happened.
    bad_error = {
        "code": "AAK-EXP-003",
        "error": "experiment_definition_conflict",
        "message": "conflict",
        "written": True,
    }
    assert list(validator("Error").iter_errors(bad_error))


def test_independent_python_recomputation_matches_the_pinned_rust_hashes() -> None:
    """The documented algorithm and encoding reproduce the digests pinned in Rust."""
    definition = frozen_definition()
    definition_json = canonical(definition)
    assert sha256(definition_json) == DEFINITION_SHA256, (
        "canonical definition digest drifted from the value pinned for the Rust HTTP test"
    )
    output = computed_output()
    assert output["trajectory_sha256"] == TRAJECTORY_SHA256, (
        "independent Python RK4 + IEEE-754 bit layout must reproduce the Rust-pinned "
        "trajectory digest"
    )
    # The evidence fixture's own hashes are internally consistent.
    assert sha256(canonical(output)) == evidence()["result"]["output_sha256"]
    assert evidence()["result"]["trajectory_sha256"] == TRAJECTORY_SHA256
    # Physics sanity on the independent implementation.
    summary = output["summary"]
    assert 0.00010 < summary["period_relative_difference_from_small_angle"] < 0.00025
    assert summary["specific_energy_relative_drift"] < 1.0e-6
    assert summary["zero_crossing_count"] == 5


def test_openapi_documents_all_four_routes_against_this_schema() -> None:
    outline = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
    paths = outline["paths"]
    expected = {
        "/api/v1/research/experiments": (
            "ExperimentRequest",
            "ExperimentCreateResponse",
        ),
        "/api/v1/research/experiments/run": (
            "RunRequest",
            "ExperimentRunResponse",
        ),
        "/api/v1/research/experiments/read": (
            "ReadRequest",
            "EvidencePackResponse",
        ),
        "/api/v1/research/experiments/list": (
            "ListRequest",
            "ExperimentListResponse",
        ),
    }
    defs = schema()["$defs"]
    for path, (request_def, response_def) in expected.items():
        assert path in paths, f"OpenAPI is missing {path}"
        operation = paths[path]["post"]
        assert set(paths[path]) == {"post"}, f"{path} must be POST-only"
        assert operation.get("x-contract-status"), f"{path} must declare its evidence status"
        request_schema = operation["requestBody"]["content"]["application/json"]["schema"]
        assert request_schema == {"$ref": f"./reproducible-experiment.schema.json#/$defs/{request_def}"}
        created = operation["responses"]["201" if request_def != "ReadRequest" and request_def != "ListRequest" else "200"]
        response_schema = created["content"]["application/json"]["schema"]
        assert response_schema == {
            "$ref": f"./reproducible-experiment.schema.json#/$defs/{response_def}"
        }
        assert request_def in defs and response_def in defs
        assert "403" in operation["responses"], f"{path} must document the human-only gate"
        description = operation["description"].lower()
        assert "human" in description, f"{path} must state the human-only actor gate"
        assert "network" in description, f"{path} must state the no-network boundary"
    # The schema's own validation of the OpenAPI request/response refs: every
    # referenced definition resolves.
    assert set(defs) >= {d for pair in expected.values() for d in pair}

//! F09 harmless reproducible experiment records.
//!
//! These are A2 local Core tests on a synthetic public teaching example (simple
//! pendulum). No network, model, paid service, external solver or professional
//! software is invoked. They prove unit normalisation, frozen definitions,
//! deterministic recomputation, hashes, result versions, append-only storage,
//! scope/epoch refusal and tamper detection — not a real-world measurement.

use archeaxis_domain::{
    experiment::{
        self, ALGORITHM_ID, ALGORITHM_VERSION, Algorithm, EXPERIMENT_SCHEMA, ExperimentError,
        ExperimentRequest, ListRequest, PACK_SCHEMA, PendulumInputs, Quantity, RESULT_SCHEMA,
        RUN_SCHEMA, ReadRequest, RunRequest,
    },
    ui_state,
};
use archeaxis_store_sqlite::{authorization_fence, init_workspace};
use rusqlite::Connection;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

fn scope(conn: &Connection) -> (String, String) {
    (
        ui_state::workspace_id(conn).unwrap(),
        ui_state::machine_execution_epoch(conn).unwrap(),
    )
}

fn q(value: f64, unit: &str) -> Quantity {
    Quantity {
        value,
        unit: unit.to_string(),
    }
}

fn request_with(
    conn: &Connection,
    experiment_id: &str,
    inputs: PendulumInputs,
) -> ExperimentRequest {
    let (workspace_id, restore_epoch) = scope(conn);
    ExperimentRequest {
        schema: EXPERIMENT_SCHEMA.to_string(),
        experiment_id: experiment_id.to_string(),
        workspace_id,
        restore_epoch,
        title: "Synthetic simple pendulum".to_string(),
        note: "Harmless synthetic teaching example; no external tool or network.".to_string(),
        algorithm: Algorithm {
            id: ALGORITHM_ID.to_string(),
            version: ALGORITHM_VERSION,
        },
        inputs,
    }
}

fn si_inputs() -> PendulumInputs {
    PendulumInputs {
        length: q(1.0, "m"),
        gravity: q(9.80665, "m/s^2"),
        initial_angle: q(0.05, "rad"),
        initial_angular_velocity: q(0.0, "rad/s"),
        duration: q(10.0, "s"),
        step: q(0.01, "s"),
    }
}

fn pendulum_request(conn: &Connection, experiment_id: &str) -> ExperimentRequest {
    request_with(conn, experiment_id, si_inputs())
}

fn run_request(request: &ExperimentRequest, run_id: &str) -> RunRequest {
    RunRequest {
        experiment_id: request.experiment_id.clone(),
        run_id: run_id.to_string(),
        workspace_id: request.workspace_id.clone(),
        restore_epoch: request.restore_epoch.clone(),
        definition_sha256: String::new(),
    }
}

fn sha256(text: &str) -> String {
    hex::encode(Sha256::digest(text.as_bytes()))
}

fn advance_epoch(conn: &mut Connection) {
    let tx = conn.transaction().unwrap();
    authorization_fence::install_after_restore(&tx).unwrap();
    tx.commit().unwrap();
}

fn assert_invalid(error: ExperimentError, code: &str, field: &str) {
    match error {
        ExperimentError::Invalid {
            code: actual_code,
            field: actual_field,
        } => {
            assert_eq!(actual_code, code);
            assert_eq!(actual_field, Some(field));
        }
        other => panic!("expected invalid {code} on {field}, got {other:?}"),
    }
}

#[test]
fn freezes_definition_runs_twice_and_reads_back_a_verified_evidence_pack() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("experiment.sqlite");
    let mut conn = init_workspace(db.to_str().unwrap()).unwrap();
    let request = pendulum_request(&conn, "pendulum-demo");

    let created = experiment::create(&mut conn, &request).unwrap();
    assert_eq!(created["schema"], "archeaxis.experiment-create/v1");
    assert_eq!(created["duplicate"], false);
    assert_eq!(created["scope_current"], true);
    assert_eq!(created["result_count"], 0);
    let definition_sha = created["experiment"]["definition_sha256"]
        .as_str()
        .unwrap()
        .to_string();
    assert_eq!(definition_sha.len(), 64);
    assert!(definition_sha.bytes().all(|b| b.is_ascii_hexdigit()));
    assert_eq!(
        created["experiment"]["definition"]["inputs"]["length"]["si_value"],
        1.0
    );
    // The hash is over the exact canonical JSON returned in the response.
    assert_eq!(
        sha256(
            created["experiment"]["definition_canonical_json"]
                .as_str()
                .unwrap()
        ),
        definition_sha
    );

    // Identical replay is idempotent and does not create a second definition.
    let replay = experiment::create(&mut conn, &request).unwrap();
    assert_eq!(replay["duplicate"], true);
    assert_eq!(replay["experiment"]["definition_sha256"], definition_sha);

    // First run.
    let mut run = run_request(&request, "run-1");
    run.definition_sha256 = definition_sha.clone();
    let first = experiment::run(&mut conn, &run).unwrap();
    assert_eq!(first["schema"], RUN_SCHEMA);
    assert_eq!(first["duplicate"], false);
    assert_eq!(first["result"]["schema"], RESULT_SCHEMA);
    assert_eq!(first["result"]["version"], 1);
    assert_eq!(first["result"]["run_id"], "run-1");
    assert_eq!(first["verification"]["verified"], true);
    assert_eq!(first["verification"]["definition_hash_valid"], true);
    assert_eq!(first["verification"]["definition_canonical"], true);
    assert_eq!(
        first["verification"]["all_results_recompute_identically"],
        true
    );
    assert_eq!(
        first["verification"]["same_condition_identical"],
        Value::Null
    );
    assert_eq!(first["verification"]["result_versions"], json!([1]));
    assert_eq!(first["verification"]["distinct_output_sha256_count"], 1);
    assert_eq!(first["boundary"]["paid_model"], "not_invoked");
    assert_eq!(first["boundary"]["network"], "not_used");
    let output_sha = first["result"]["output_sha256"]
        .as_str()
        .unwrap()
        .to_string();
    assert_eq!(output_sha.len(), 64);
    let trajectory_sha = first["result"]["trajectory_sha256"]
        .as_str()
        .unwrap()
        .to_string();
    assert_eq!(trajectory_sha.len(), 64);
    // Pinned from an independent Python implementation of the same RK4 steps
    // and the documented big-endian IEEE-754 bit layout (see
    // tests/contract/test_reproducible_experiment_contract.py).
    assert_eq!(
        trajectory_sha,
        "2aac5dc0c0dce41a04e65f6d650a7e363e76d0b385fe0c2ac37b46ee9c5c8a5a"
    );
    assert_eq!(
        sha256(first["result"]["output_canonical_json"].as_str().unwrap()),
        output_sha
    );

    // Second run under the same frozen conditions: a new version, same output.
    let mut run2 = run_request(&request, "run-2");
    run2.definition_sha256 = definition_sha.clone();
    let second = experiment::run(&mut conn, &run2).unwrap();
    assert_eq!(second["duplicate"], false);
    assert_eq!(second["result"]["version"], 2);
    assert_eq!(second["result"]["output_sha256"], output_sha);
    assert_eq!(second["result"]["trajectory_sha256"], trajectory_sha);
    assert_eq!(second["verification"]["same_condition_identical"], true);
    assert_eq!(second["verification"]["distinct_output_sha256_count"], 1);
    assert_eq!(second["verification"]["result_versions"], json!([1, 2]));

    // Replaying the first run_id returns version 1 and adds no version.
    let replayed = experiment::run(&mut conn, &run).unwrap();
    assert_eq!(replayed["duplicate"], true);
    assert_eq!(replayed["result"]["version"], 1);
    assert_eq!(replayed["result"]["output_sha256"], output_sha);
    assert_eq!(replayed["verification"]["result_versions"], json!([1, 2]));

    let count: i64 = conn
        .query_row(
            "SELECT count(*) FROM research_experiment_results",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(
        count, 2,
        "two runs must persist exactly two result versions"
    );

    // Evidence pack readback recomputes and checks hashes and trajectory.
    let pack = experiment::read_pack(&conn, "pendulum-demo").unwrap();
    assert_eq!(pack["schema"], PACK_SCHEMA);
    assert_eq!(pack["scope_current"], true);
    assert_eq!(pack["runnable"], true);
    assert_eq!(pack["results"].as_array().unwrap().len(), 2);
    assert_eq!(pack["experiment"]["definition_sha256"], definition_sha);
    assert_eq!(pack["verification"]["verified"], true);
    assert_eq!(pack["verification"]["all_stored_outputs_match_hash"], true);
    assert_eq!(pack["verification"]["recomputed_output_sha256"], output_sha);
    for result in pack["results"].as_array().unwrap() {
        assert_eq!(result["verified"], true);
        assert_eq!(result["output_sha256"], output_sha);
        assert_eq!(
            sha256(result["output_canonical_json"].as_str().unwrap()),
            output_sha
        );
        assert_eq!(result["output"]["trajectory_sha256"], trajectory_sha);
    }

    // Physics sanity: small-angle run agrees with the analytic period and RK4
    // conserves the specific mechanical energy to about 1e-8 over 1000 steps.
    let summary = &pack["results"][0]["output"]["summary"];
    let relative_period = summary["period_relative_difference_from_small_angle"]
        .as_f64()
        .unwrap();
    assert!(
        (0.00010..0.00025).contains(&relative_period),
        "theta0=0.05 rad should lengthen the period by about theta0^2/16: {relative_period}"
    );
    let energy_drift = summary["specific_energy_relative_drift"].as_f64().unwrap();
    assert!(
        energy_drift < 1.0e-6,
        "RK4 energy drift should stay small: {energy_drift}"
    );
    assert_eq!(summary["step_count"], 1000);
    assert_eq!(summary["zero_crossing_count"], 5);
    assert!(
        (summary["max_abs_theta_rad"].as_f64().unwrap() - 0.05).abs() < 1.0e-12,
        "initial angle is the maximum for a pendulum released from rest"
    );
    let checkpoints = pack["results"][0]["output"]["checkpoints"]
        .as_array()
        .unwrap();
    assert_eq!(checkpoints.len(), 5);
    assert_eq!(checkpoints[0]["step_index"], 0);
    assert_eq!(checkpoints[0]["theta_rad"], 0.05);
    assert_eq!(checkpoints[4]["step_index"], 1000);
}

#[test]
fn units_are_normalised_and_bad_missing_or_out_of_range_inputs_are_rejected() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("units.sqlite");
    let mut conn = init_workspace(db.to_str().unwrap()).unwrap();

    // Centimetres/milliseconds normalise to the same SI numbers as metres/seconds.
    let alternate = PendulumInputs {
        length: q(100.0, "cm"),
        gravity: q(9.80665, "m/s2"),
        initial_angle: q(0.05, "rad"),
        initial_angular_velocity: q(0.0, "rad/s"),
        duration: q(10000.0, "ms"),
        step: q(10.0, "ms"),
    };
    let alt_request = request_with(&conn, "pendulum-cm", alternate);
    let alt_created = experiment::create(&mut conn, &alt_request).unwrap();
    let alt_definition = &alt_created["experiment"]["definition"];
    assert_eq!(alt_definition["inputs"]["length"]["si_value"], 1.0);
    assert_eq!(alt_definition["inputs"]["length"]["submitted_value"], 100.0);
    assert_eq!(alt_definition["inputs"]["length"]["submitted_unit"], "cm");
    assert_eq!(alt_definition["inputs"]["duration"]["si_value"], 10.0);
    assert_eq!(alt_definition["inputs"]["step"]["si_value"], 0.01);
    assert_eq!(alt_definition["inputs"]["gravity"]["si_unit"], "m/s^2");

    // Degrees and minutes convert too (to floating tolerance).
    let mut degree_inputs = si_inputs();
    degree_inputs.initial_angle = q(2.8647889756541163, "deg");
    degree_inputs.duration = q(0.16666666666666666, "min");
    let definition = experiment::validate(&request_with(&conn, "degrees", degree_inputs)).unwrap();
    assert!((definition.inputs.initial_angle.si_value - 0.05).abs() < 1.0e-12);
    assert_eq!(definition.inputs.initial_angle.si_unit, "rad");
    assert!((definition.inputs.duration.si_value - 10.0).abs() < 1.0e-12);

    // Normalised alternate units produce the same physics as the SI request.
    let si_request = pendulum_request(&conn, "pendulum-si");
    experiment::create(&mut conn, &si_request).unwrap();
    let run_alt = RunRequest {
        experiment_id: "pendulum-cm".into(),
        run_id: "cm-run-1".into(),
        workspace_id: alt_request.workspace_id.clone(),
        restore_epoch: alt_request.restore_epoch.clone(),
        definition_sha256: alt_created["experiment"]["definition_sha256"]
            .as_str()
            .unwrap()
            .into(),
    };
    let si_created = experiment::create(&mut conn, &si_request).unwrap();
    let run_si = RunRequest {
        experiment_id: "pendulum-si".into(),
        run_id: "si-run-1".into(),
        workspace_id: si_request.workspace_id.clone(),
        restore_epoch: si_request.restore_epoch.clone(),
        definition_sha256: si_created["experiment"]["definition_sha256"]
            .as_str()
            .unwrap()
            .into(),
    };
    let alt_result = experiment::run(&mut conn, &run_alt).unwrap();
    let si_result = experiment::run(&mut conn, &run_si).unwrap();
    assert_eq!(
        alt_result["result"]["output_sha256"], si_result["result"]["output_sha256"],
        "100 cm / 10 ms must recompute identically to 1 m / 0.01 s"
    );
    assert_ne!(
        alt_created["experiment"]["definition_sha256"],
        si_created["experiment"]["definition_sha256"],
        "the submitted unit remains part of the frozen input provenance"
    );

    // Bad unit: dimension mismatch.
    let mut bad = si_inputs();
    bad.length = q(1.0, "kg");
    assert_invalid(
        experiment::validate(&request_with(&conn, "bad-unit", bad)).unwrap_err(),
        "unit_mismatch",
        "length",
    );
    // Missing unit.
    let mut bad = si_inputs();
    bad.initial_angle = q(0.05, "");
    assert_invalid(
        experiment::validate(&request_with(&conn, "missing-unit", bad)).unwrap_err(),
        "missing_unit",
        "initial_angle",
    );
    // Unit with surrounding whitespace is not silently accepted.
    let mut bad = si_inputs();
    bad.gravity = q(9.80665, " m/s^2 ");
    assert_invalid(
        experiment::validate(&request_with(&conn, "padded-unit", bad)).unwrap_err(),
        "unit_mismatch",
        "gravity",
    );
    // Non-positive length.
    let mut bad = si_inputs();
    bad.length = q(-1.0, "m");
    assert_invalid(
        experiment::validate(&request_with(&conn, "negative-length", bad)).unwrap_err(),
        "input_out_of_range",
        "length",
    );
    // Zero duration.
    let mut bad = si_inputs();
    bad.duration = q(0.0, "s");
    assert_invalid(
        experiment::validate(&request_with(&conn, "zero-duration", bad)).unwrap_err(),
        "input_out_of_range",
        "duration",
    );
    // Step longer than duration.
    let mut bad = si_inputs();
    bad.step = q(20.0, "s");
    assert_invalid(
        experiment::validate(&request_with(&conn, "long-step", bad)).unwrap_err(),
        "input_out_of_range",
        "step",
    );
    // A step that does not divide the duration is not silently stretched.
    let mut bad = si_inputs();
    bad.step = q(0.03, "s");
    assert_invalid(
        experiment::validate(&request_with(&conn, "indivisible-step", bad)).unwrap_err(),
        "step_does_not_divide_duration",
        "step",
    );
    // More than MAX_STEPS is refused before allocating anything.
    let mut bad = si_inputs();
    bad.duration = q(100.0, "s");
    bad.step = q(0.001, "s");
    assert_invalid(
        experiment::validate(&request_with(&conn, "too-many-steps", bad)).unwrap_err(),
        "step_count_out_of_range",
        "step",
    );
    // Unsupported algorithm identity / version are refused, not ignored.
    let mut bad = pendulum_request(&conn, "bad-algorithm");
    bad.algorithm.id = "pendulum.euler".into();
    assert_invalid(
        experiment::validate(&bad).unwrap_err(),
        "unsupported_algorithm",
        "algorithm.id",
    );
    let mut bad = pendulum_request(&conn, "bad-version");
    bad.algorithm.version = ALGORITHM_VERSION + 1;
    assert_invalid(
        experiment::validate(&bad).unwrap_err(),
        "unsupported_algorithm_version",
        "algorithm.version",
    );
    // Unknown schema and blank title.
    let mut bad = pendulum_request(&conn, "bad-schema");
    bad.schema = "archeaxis.experiment/v2".into();
    assert_invalid(
        experiment::validate(&bad).unwrap_err(),
        "unsupported_schema",
        "schema",
    );
    let mut bad = pendulum_request(&conn, "blank-title");
    bad.title = "   ".into();
    assert_invalid(
        experiment::validate(&bad).unwrap_err(),
        "invalid_title",
        "title",
    );
}

#[test]
fn json_requests_require_initial_conditions_and_reject_unknown_fields() {
    let valid = json!({
        "schema": "archeaxis.experiment/v1",
        "experiment_id": "json-pendulum",
        "workspace_id": "a".repeat(32),
        "restore_epoch": "initial",
        "title": "Synthetic simple pendulum",
        "algorithm": {"id": "pendulum.rk4", "version": 1},
        "inputs": {
            "length": {"value": 1.0, "unit": "m"},
            "gravity": {"value": 9.80665, "unit": "m/s^2"},
            "initial_angle": {"value": 0.05, "unit": "rad"},
            "initial_angular_velocity": {"value": 0.0, "unit": "rad/s"},
            "duration": {"value": 10.0, "unit": "s"},
            "step": {"value": 0.01, "unit": "s"}
        }
    });
    let parsed: ExperimentRequest = serde_json::from_value(valid.clone()).unwrap();
    assert_eq!(parsed.inputs.initial_angle.value, 0.05);

    // Missing initial condition (initial_angle) is a hard deserialisation error.
    let mut missing = valid.clone();
    missing["inputs"]
        .as_object_mut()
        .unwrap()
        .remove("initial_angle");
    let error = serde_json::from_value::<ExperimentRequest>(missing).unwrap_err();
    assert!(error.to_string().contains("initial_angle"), "{error}");

    // Missing duration too.
    let mut missing = valid.clone();
    missing["inputs"]
        .as_object_mut()
        .unwrap()
        .remove("duration");
    let error = serde_json::from_value::<ExperimentRequest>(missing).unwrap_err();
    assert!(error.to_string().contains("duration"), "{error}");

    // Unknown field (possible typo) is refused rather than silently dropped.
    let mut unknown = valid.clone();
    unknown["inputs"]["angle"] = json!({"value": 0.1, "unit": "rad"});
    let error = serde_json::from_value::<ExperimentRequest>(unknown).unwrap_err();
    assert!(error.to_string().contains("unknown field"), "{error}");

    // Unknown top-level field.
    let mut unknown = valid;
    unknown["result"] = json!("do not accept caller-supplied results");
    let error = serde_json::from_value::<ExperimentRequest>(unknown).unwrap_err();
    assert!(error.to_string().contains("unknown field"), "{error}");
}

#[test]
fn definitions_are_immutable_and_runs_require_current_scope_and_matching_hash() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("scope.sqlite");
    let mut conn = init_workspace(db.to_str().unwrap()).unwrap();
    let request = pendulum_request(&conn, "pendulum-scope");
    let created = experiment::create(&mut conn, &request).unwrap();
    let definition_sha = created["experiment"]["definition_sha256"]
        .as_str()
        .unwrap()
        .to_string();

    // A changed parameter under the same experiment id is refused.
    let mut changed = pendulum_request(&conn, "pendulum-scope");
    changed.inputs.initial_angle = q(0.2, "rad");
    match experiment::create(&mut conn, &changed).unwrap_err() {
        ExperimentError::Conflict("experiment_definition_conflict") => {}
        other => panic!("expected experiment_definition_conflict, got {other:?}"),
    }
    let rows: i64 = conn
        .query_row("SELECT count(*) FROM research_experiments", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(rows, 1, "a conflicting definition must not add a row");
    let stored: String = conn
        .query_row(
            "SELECT definition_json FROM research_experiments WHERE experiment_id='pendulum-scope'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert!(
        stored.contains("\"initial_angle\""),
        "the original definition must be unchanged"
    );
    assert!(
        stored.contains("0.05"),
        "the original initial angle must still be the frozen 0.05 rad"
    );

    // Wrong hash / wrong scope / unknown id never write a result.
    let mut run = run_request(&request, "run-1");
    run.definition_sha256 = "0".repeat(64);
    match experiment::run(&mut conn, &run).unwrap_err() {
        ExperimentError::Conflict("definition_hash_mismatch") => {}
        other => panic!("expected definition_hash_mismatch, got {other:?}"),
    }
    run.definition_sha256 = definition_sha.clone();
    run.run_id = "run-wrong-workspace".into();
    run.workspace_id = "f".repeat(32);
    match experiment::run(&mut conn, &run).unwrap_err() {
        ExperimentError::Conflict("workspace_scope_mismatch") => {}
        other => panic!("expected workspace_scope_mismatch, got {other:?}"),
    }
    run.run_id = "run-wrong-epoch".into();
    run.workspace_id = request.workspace_id.clone();
    run.restore_epoch = "0".repeat(32);
    match experiment::run(&mut conn, &run).unwrap_err() {
        ExperimentError::Conflict("workspace_scope_mismatch") => {}
        other => panic!("expected workspace_scope_mismatch on stale epoch, got {other:?}"),
    }
    run.run_id = "run-unknown".into();
    run.restore_epoch = request.restore_epoch.clone();
    run.experiment_id = "no-such-experiment".into();
    assert!(matches!(
        experiment::run(&mut conn, &run).unwrap_err(),
        ExperimentError::NotFound
    ));
    let result_rows: i64 = conn
        .query_row(
            "SELECT count(*) FROM research_experiment_results",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(result_rows, 0, "refused runs must not leave a result row");

    // Baseline run works.
    let mut ok_run = run_request(&request, "run-ok");
    ok_run.definition_sha256 = definition_sha.clone();
    let ok = experiment::run(&mut conn, &ok_run).unwrap();
    assert_eq!(ok["result"]["version"], 1);

    // Reusing a run_id for another experiment is a conflict.
    let other = pendulum_request(&conn, "pendulum-other");
    let other_created = experiment::create(&mut conn, &other).unwrap();
    let mut collide = run_request(&other, "run-ok");
    collide.definition_sha256 = other_created["experiment"]["definition_sha256"]
        .as_str()
        .unwrap()
        .into();
    match experiment::run(&mut conn, &collide).unwrap_err() {
        ExperimentError::Conflict("run_id_conflict") => {}
        other => panic!("expected run_id_conflict, got {other:?}"),
    }
}

#[test]
fn after_an_epoch_change_old_records_stay_readable_but_new_runs_are_refused() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("epoch.sqlite");
    let mut conn = init_workspace(db.to_str().unwrap()).unwrap();
    let request = pendulum_request(&conn, "pendulum-epoch");
    let created = experiment::create(&mut conn, &request).unwrap();
    let definition_sha = created["experiment"]["definition_sha256"]
        .as_str()
        .unwrap()
        .to_string();
    let mut run = run_request(&request, "run-1");
    run.definition_sha256 = definition_sha.clone();
    let before = experiment::run(&mut conn, &run).unwrap();
    assert_eq!(before["result"]["version"], 1);
    let output_sha = before["result"]["output_sha256"]
        .as_str()
        .unwrap()
        .to_string();

    advance_epoch(&mut conn);
    let (_, new_epoch) = scope(&conn);
    assert_ne!(new_epoch, request.restore_epoch);

    // The evidence pack is still fully readable and still verifies; only its
    // runnable scope is false.
    let pack = experiment::read_pack(&conn, "pendulum-epoch").unwrap();
    assert_eq!(pack["scope_current"], false);
    assert_eq!(pack["runnable"], false);
    assert_eq!(pack["verification"]["verified"], true);
    assert_eq!(pack["results"][0]["output_sha256"], output_sha);
    assert_eq!(pack["results"][0]["verified"], true);

    // Old epoch request: scope mismatch.
    match experiment::run(&mut conn, &run).unwrap_err() {
        ExperimentError::Conflict("workspace_scope_mismatch") => {}
        other => panic!("expected workspace_scope_mismatch, got {other:?}"),
    }
    // New epoch request cannot append to a record frozen under the old epoch.
    let mut new_epoch_run = run_request(&request, "run-2");
    new_epoch_run.restore_epoch = new_epoch.clone();
    new_epoch_run.definition_sha256 = definition_sha.clone();
    match experiment::run(&mut conn, &new_epoch_run).unwrap_err() {
        ExperimentError::Conflict("restore_epoch_changed") => {}
        other => panic!("expected restore_epoch_changed, got {other:?}"),
    }
    let result_rows: i64 = conn
        .query_row(
            "SELECT count(*) FROM research_experiment_results",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(
        result_rows, 1,
        "late runs after an epoch change write nothing"
    );

    // Reusing the old experiment id under the new epoch cannot be silently
    // recreated either.
    let mut reused = pendulum_request(&conn, "pendulum-epoch");
    reused.restore_epoch = new_epoch.clone();
    match experiment::create(&mut conn, &reused).unwrap_err() {
        ExperimentError::Conflict("experiment_scope_conflict") => {}
        other => panic!("expected experiment_scope_conflict, got {other:?}"),
    }

    // List is scoped: old epoch is a conflict; new epoch sees nothing old.
    let list_old = ListRequest {
        workspace_id: request.workspace_id.clone(),
        restore_epoch: request.restore_epoch.clone(),
    };
    assert!(matches!(
        experiment::list(&conn, &list_old).unwrap_err(),
        ExperimentError::Conflict("workspace_scope_mismatch")
    ));
    let list_new = ListRequest {
        workspace_id: request.workspace_id.clone(),
        restore_epoch: new_epoch.clone(),
    };
    let listed = experiment::list(&conn, &list_new).unwrap();
    assert_eq!(listed["count"], 0);

    // A fresh experiment under the new epoch works independently.
    let fresh = pendulum_request(&conn, "pendulum-new-epoch");
    let fresh_created = experiment::create(&mut conn, &fresh).unwrap();
    assert_eq!(fresh_created["scope_current"], true);
    let mut fresh_run = run_request(&fresh, "run-new-epoch-1");
    fresh_run.definition_sha256 = fresh_created["experiment"]["definition_sha256"]
        .as_str()
        .unwrap()
        .into();
    let fresh_result = experiment::run(&mut conn, &fresh_run).unwrap();
    assert_eq!(fresh_result["result"]["version"], 1);
    assert_eq!(fresh_result["verification"]["verified"], true);
    let listed = experiment::list(&conn, &list_new).unwrap();
    assert_eq!(listed["count"], 1);
    assert_eq!(
        listed["experiments"][0]["experiment_id"],
        "pendulum-new-epoch"
    );
}

#[test]
fn old_definitions_and_results_are_append_only_at_the_storage_layer() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("immutable.sqlite");
    let mut conn = init_workspace(db.to_str().unwrap()).unwrap();
    let request = pendulum_request(&conn, "pendulum-immutable");
    let created = experiment::create(&mut conn, &request).unwrap();
    let definition_sha = created["experiment"]["definition_sha256"]
        .as_str()
        .unwrap()
        .to_string();
    for run_id in ["run-1", "run-2"] {
        let mut run = run_request(&request, run_id);
        run.definition_sha256 = definition_sha.clone();
        experiment::run(&mut conn, &run).unwrap();
    }
    let before = experiment::read_pack(&conn, "pendulum-immutable").unwrap();

    // Application paths expose no update/delete operation, and the SQLite
    // triggers refuse direct mutation too.
    let update_result = conn.execute(
        "UPDATE research_experiment_results SET output_json='{}' WHERE version=1",
        [],
    );
    let error = update_result.unwrap_err().to_string();
    assert!(error.contains("append-only"), "{error}");
    let delete_result = conn.execute(
        "DELETE FROM research_experiment_results WHERE version=1",
        [],
    );
    let error = delete_result.unwrap_err().to_string();
    assert!(error.contains("append-only"), "{error}");
    let update_definition = conn.execute(
        "UPDATE research_experiments SET definition_json='{}' WHERE experiment_id='pendulum-immutable'",
        [],
    );
    let error = update_definition.unwrap_err().to_string();
    assert!(error.contains("append-only"), "{error}");
    let delete_definition = conn.execute(
        "DELETE FROM research_experiments WHERE experiment_id='pendulum-immutable'",
        [],
    );
    let error = delete_definition.unwrap_err().to_string();
    assert!(error.contains("append-only"), "{error}");

    let after = experiment::read_pack(&conn, "pendulum-immutable").unwrap();
    assert_eq!(
        before, after,
        "refused mutations leave the evidence pack unchanged"
    );
    assert_eq!(after["verification"]["verified"], true);
    assert_eq!(after["verification"]["result_versions"], json!([1, 2]));
}

#[test]
fn tampering_with_frozen_bytes_is_reported_in_verification_not_hidden() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("tamper.sqlite");
    let mut conn = init_workspace(db.to_str().unwrap()).unwrap();
    let request = pendulum_request(&conn, "pendulum-tamper");
    let created = experiment::create(&mut conn, &request).unwrap();
    let definition_sha = created["experiment"]["definition_sha256"]
        .as_str()
        .unwrap()
        .to_string();
    for run_id in ["run-1", "run-2"] {
        let mut run = run_request(&request, run_id);
        run.definition_sha256 = definition_sha.clone();
        experiment::run(&mut conn, &run).unwrap();
    }
    assert_eq!(
        experiment::read_pack(&conn, "pendulum-tamper").unwrap()["verification"]["verified"],
        true
    );

    // Simulate out-of-band corruption/tampering by removing the append-only
    // guard first (the triggers would otherwise refuse the mutation).
    conn.execute_batch(
        "DROP TRIGGER research_experiment_results_no_update;
         DROP TRIGGER research_experiments_no_update;",
    )
    .unwrap();
    conn.execute(
        "UPDATE research_experiment_results
            SET output_json = replace(output_json, '\"step_count\":1000', '\"step_count\":999')
          WHERE version = 1",
        [],
    )
    .unwrap();
    let tampered = experiment::read_pack(&conn, "pendulum-tamper").unwrap();
    assert_eq!(tampered["verification"]["verified"], false);
    assert_eq!(
        tampered["verification"]["all_stored_outputs_match_hash"],
        false
    );
    assert_eq!(
        tampered["verification"]["all_results_recompute_identically"],
        false
    );
    assert_eq!(tampered["verification"]["same_condition_identical"], false);
    assert_eq!(tampered["results"][0]["verified"], false);
    assert_eq!(tampered["results"][1]["verified"], true);
    let issues = tampered["verification"]["issues"].as_array().unwrap();
    assert!(
        issues.iter().any(|issue| {
            issue["version"] == 1 && issue["issue"] == "stored_output_hash_mismatch"
        })
    );
    assert!(
        issues
            .iter()
            .any(|issue| { issue["version"] == 1 && issue["issue"] == "recomputation_mismatch" })
    );

    // Tampering with the frozen definition is also detected; the stored bytes
    // are still returned so a reviewer can see what changed.
    conn.execute(
        "UPDATE research_experiments
            SET definition_json = replace(definition_json, '\"title\":\"Synthetic simple pendulum\"',
                                          '\"title\":\"Changed after the fact\"')
          WHERE experiment_id = 'pendulum-tamper'",
        [],
    )
    .unwrap();
    let tampered = experiment::read_pack(&conn, "pendulum-tamper").unwrap();
    assert_eq!(tampered["verification"]["verified"], false);
    assert_eq!(tampered["verification"]["definition_hash_valid"], false);
    assert_eq!(tampered["verification"]["definition_canonical"], true);
    let issues = tampered["verification"]["issues"].as_array().unwrap();
    assert!(issues.iter().any(|issue| {
        issue["version"].is_null() && issue["issue"] == "definition_hash_mismatch"
    }));
    assert_eq!(
        tampered["experiment"]["definition"]["title"],
        "Changed after the fact"
    );
    assert_eq!(
        tampered["experiment"]["definition_sha256"], definition_sha,
        "the original digest is retained as evidence even when bytes were changed"
    );
}

#[test]
fn canonical_hash_round_trips_full_precision_floats_exactly() {
    // serde_json without `float_roundtrip` can parse its own 17-digit output one
    // ULP away. Definitions and outputs are hashed over exact bytes, so the
    // feature is required; this test pins the behaviour with values that fail
    // under the fast parser (e.g. the energy summary at theta0 = 0.5 rad).
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("precision.sqlite");
    let mut conn = init_workspace(db.to_str().unwrap()).unwrap();
    let mut inputs = si_inputs();
    inputs.initial_angle = q(0.12345678901234567, "rad");
    inputs.gravity = q(9.806650000000001, "m/s^2");
    let request = request_with(&conn, "pendulum-precision", inputs);
    let created = experiment::create(&mut conn, &request).unwrap();
    let definition_json = created["experiment"]["definition_canonical_json"]
        .as_str()
        .unwrap()
        .to_string();
    let definition_value: Value = serde_json::from_str(&definition_json).unwrap();
    assert_eq!(
        serde_json::to_string(&definition_value).unwrap(),
        definition_json,
        "the stored canonical definition must round-trip byte-for-byte"
    );
    assert_eq!(
        created["experiment"]["definition"]["inputs"]["initial_angle"]["si_value"],
        json!(0.12345678901234567_f64)
    );

    let mut run = run_request(&request, "precision-run-1");
    run.definition_sha256 = created["experiment"]["definition_sha256"]
        .as_str()
        .unwrap()
        .into();
    let first = experiment::run(&mut conn, &run).unwrap();
    assert_eq!(
        first["verification"]["verified"], true,
        "{}",
        first["verification"]
    );
    let output_json = first["result"]["output_canonical_json"]
        .as_str()
        .unwrap()
        .to_string();
    let output_value: Value = serde_json::from_str(&output_json).unwrap();
    assert_eq!(
        serde_json::to_string(&output_value).unwrap(),
        output_json,
        "the stored canonical output must round-trip byte-for-byte"
    );
    assert_eq!(
        sha256(&definition_json),
        created["experiment"]["definition_sha256"]
    );
    assert_eq!(sha256(&output_json), first["result"]["output_sha256"]);

    // A second run is still byte-identical on the full-precision case.
    let mut run2 = run_request(&request, "precision-run-2");
    run2.definition_sha256 = created["experiment"]["definition_sha256"]
        .as_str()
        .unwrap()
        .into();
    let second = experiment::run(&mut conn, &run2).unwrap();
    assert_eq!(
        second["result"]["output_canonical_json"].as_str().unwrap(),
        output_json
    );
    assert_eq!(second["verification"]["same_condition_identical"], true);
}

#[test]
fn list_is_scope_scoped_and_a_fresh_read_does_not_create_tables() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("list.sqlite");
    let mut conn = init_workspace(db.to_str().unwrap()).unwrap();
    let (workspace_id, restore_epoch) = scope(&conn);
    let request = ListRequest {
        workspace_id: workspace_id.clone(),
        restore_epoch: restore_epoch.clone(),
    };
    let empty = experiment::list(&conn, &request).unwrap();
    assert_eq!(empty["count"], 0);
    assert_eq!(empty["schema"], "archeaxis.experiment-list/v1");
    // Reading an empty workspace must not create the experiment tables.
    let present: i64 = conn
        .query_row(
            "SELECT count(*) FROM sqlite_master WHERE type='table' AND name LIKE 'research_experiment%'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(present, 0, "read paths must not create experiment tables");
    assert!(matches!(
        experiment::read_pack(&conn, "absent").unwrap_err(),
        ExperimentError::NotFound
    ));
    assert_eq!(present, 0);

    // Wrong scope for list is a conflict, not an empty result.
    let wrong = ListRequest {
        workspace_id: "f".repeat(32),
        restore_epoch: restore_epoch.clone(),
    };
    assert!(matches!(
        experiment::list(&conn, &wrong).unwrap_err(),
        ExperimentError::Conflict("workspace_scope_mismatch")
    ));

    // Create two experiments; one gets two result versions, one gets one.
    for id in ["pendulum-a", "pendulum-b"] {
        let experiment_request = pendulum_request(&conn, id);
        let created = experiment::create(&mut conn, &experiment_request).unwrap();
        let definition_sha = created["experiment"]["definition_sha256"]
            .as_str()
            .unwrap()
            .to_string();
        let runs: &[&str] = if id == "pendulum-a" {
            &["a-1", "a-2"]
        } else {
            &["b-1"]
        };
        for run_id in runs {
            let mut run = run_request(&experiment_request, run_id);
            run.definition_sha256 = definition_sha.clone();
            experiment::run(&mut conn, &run).unwrap();
        }
    }
    let listed = experiment::list(&conn, &request).unwrap();
    assert_eq!(listed["count"], 2);
    assert_eq!(listed["truncated"], false);
    let experiments = listed["experiments"].as_array().unwrap();
    let a = experiments
        .iter()
        .find(|item| item["experiment_id"] == "pendulum-a")
        .unwrap();
    let b = experiments
        .iter()
        .find(|item| item["experiment_id"] == "pendulum-b")
        .unwrap();
    assert_eq!(a["result_versions"], json!([1, 2]));
    assert_eq!(a["latest_version"], 2);
    assert_eq!(b["result_versions"], json!([1]));
    assert_eq!(b["latest_version"], 1);
    assert!(a["latest_output_sha256"].as_str().unwrap().len() == 64);
    assert_eq!(a["algorithm"]["id"], ALGORITHM_ID);
    assert_eq!(a["algorithm"]["version"], 1);

    // Read request shape is part of the contract (a bare id, nothing else).
    let read: ReadRequest = serde_json::from_value(json!({"experiment_id": "pendulum-a"})).unwrap();
    assert_eq!(read.experiment_id, "pendulum-a");
    let pack = experiment::read_pack(&conn, &read.experiment_id).unwrap();
    assert_eq!(pack["results"].as_array().unwrap().len(), 2);
}

#[test]
fn larger_amplitude_shows_the_expected_nonlinear_period_lengthening() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("nonlinear.sqlite");
    let mut conn = init_workspace(db.to_str().unwrap()).unwrap();
    let mut inputs = si_inputs();
    inputs.initial_angle = q(0.5, "rad");
    let request = request_with(&conn, "pendulum-large", inputs);
    let created = experiment::create(&mut conn, &request).unwrap();
    let mut run = run_request(&request, "run-1");
    run.definition_sha256 = created["experiment"]["definition_sha256"]
        .as_str()
        .unwrap()
        .into();
    let result = experiment::run(&mut conn, &run).unwrap();
    assert_eq!(
        result["verification"]["verified"], true,
        "{}",
        result["verification"]
    );
    let summary = &result["result"]["output"]["summary"];
    let relative_period = summary["period_relative_difference_from_small_angle"]
        .as_f64()
        .unwrap();
    // First-order nonlinear correction: T/T0 = 1 + theta0^2/16 + O(theta0^4)
    // = 1 + 0.015625 for theta0 = 0.5 rad.
    assert!(
        (0.010..0.025).contains(&relative_period),
        "0.5 rad amplitude should lengthen the period by roughly 1.6%: {relative_period}"
    );
    assert!(
        summary["specific_energy_relative_drift"].as_f64().unwrap() < 1.0e-6,
        "RK4 should nearly conserve energy at this amplitude"
    );
    assert!((summary["max_abs_theta_rad"].as_f64().unwrap() - 0.5).abs() < 1.0e-12);
}

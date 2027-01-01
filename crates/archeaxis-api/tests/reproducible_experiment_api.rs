//! F09 HTTP contract for harmless reproducible experiment records.
//!
//! Public router, temporary SQLite, synthetic pendulum teaching example. No
//! network, model, paid service or external solver is invoked; evidence level is
//! A2 local Core with synthetic data, not a real-world measurement.

use archeaxis_store_sqlite::{authorization_fence, init_workspace};
use axum::{Router, body::Body, http::Request};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tower::ServiceExt;

fn sha256(text: &str) -> String {
    format!("{:x}", Sha256::digest(text.as_bytes()))
}

async fn send(
    app: &Router,
    method: &str,
    path: &str,
    actor: Option<&str>,
    body: Option<Value>,
    expected: u16,
) -> Value {
    let mut builder = Request::builder()
        .method(method)
        .uri(format!("/api/v1/{path}"));
    if let Some(actor) = actor {
        builder = builder.header("x-archeaxis-actor", actor);
    }
    let request = if let Some(body) = body {
        builder
            .header("content-type", "application/json")
            .body(Body::from(body.to_string()))
            .unwrap()
    } else {
        builder.body(Body::empty()).unwrap()
    };
    let response = app.clone().oneshot(request).await.unwrap();
    let status = response.status().as_u16();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(status, expected, "{}", String::from_utf8_lossy(&bytes));
    serde_json::from_slice(&bytes).unwrap_or(Value::Null)
}

async fn post(app: &Router, path: &str, actor: Option<&str>, body: Value, expected: u16) -> Value {
    send(app, "POST", path, actor, Some(body), expected).await
}

async fn scope(app: &Router) -> Value {
    send(app, "GET", "reading-place", None, None, 200).await
}

fn experiment_body(owner: &Value, experiment_id: &str) -> Value {
    json!({
        "schema": "archeaxis.experiment/v1",
        "experiment_id": experiment_id,
        "workspace_id": owner["workspace_id"],
        "restore_epoch": owner["restore_epoch"],
        "title": "Synthetic simple pendulum",
        "note": "Harmless synthetic teaching example; no external tool or network.",
        "algorithm": {"id": "pendulum.rk4", "version": 1},
        "inputs": {
            "length": {"value": 1.0, "unit": "m"},
            "gravity": {"value": 9.80665, "unit": "m/s^2"},
            "initial_angle": {"value": 0.05, "unit": "rad"},
            "initial_angular_velocity": {"value": 0.0, "unit": "rad/s"},
            "duration": {"value": 10.0, "unit": "s"},
            "step": {"value": 0.01, "unit": "s"}
        }
    })
}

fn run_body(owner: &Value, experiment_id: &str, run_id: &str, definition_sha256: &str) -> Value {
    json!({
        "experiment_id": experiment_id,
        "run_id": run_id,
        "workspace_id": owner["workspace_id"],
        "restore_epoch": owner["restore_epoch"],
        "definition_sha256": definition_sha256,
    })
}

#[tokio::test]
async fn freezes_runs_twice_and_reads_verified_evidence_over_http() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("api.sqlite");
    let db = db.to_str().unwrap().to_string();
    init_workspace(&db).unwrap();
    let app = archeaxis_api::app(&db).unwrap();
    let owner = scope(&app).await;
    assert!(owner["workspace_id"].as_str().unwrap().len() == 32);
    let request = experiment_body(&owner, "pendulum-api");

    // Machine actor is refused before any write on every route.
    let refused = post(
        &app,
        "research/experiments",
        Some("machine"),
        request.clone(),
        403,
    )
    .await;
    assert_eq!(refused["error"], "human_authorization_required");
    assert_eq!(refused["written"], false);

    // Invalid requests: missing input, bad unit, unknown field, bad algorithm.
    let mut missing = request.clone();
    missing["inputs"]
        .as_object_mut()
        .unwrap()
        .remove("initial_angle");
    let reply = post(&app, "research/experiments", Some("human"), missing, 422).await;
    assert_eq!(reply["error"], "missing_input");
    assert_eq!(reply["field"], "initial_angle");
    assert_eq!(reply["written"], false);

    let mut missing_top = request.clone();
    missing_top.as_object_mut().unwrap().remove("schema");
    let reply = post(
        &app,
        "research/experiments",
        Some("human"),
        missing_top,
        422,
    )
    .await;
    assert_eq!(reply["error"], "missing_input");
    assert_eq!(reply["field"], "schema");

    let mut bad_unit = request.clone();
    bad_unit["inputs"]["length"]["unit"] = json!("kg");
    let reply = post(&app, "research/experiments", Some("human"), bad_unit, 422).await;
    assert_eq!(reply["error"], "unit_mismatch");
    assert_eq!(reply["field"], "length");
    assert_eq!(reply["written"], false);

    let mut unknown = request.clone();
    unknown["inputs"]["angle"] = json!({"value": 0.1, "unit": "rad"});
    let reply = post(&app, "research/experiments", Some("human"), unknown, 422).await;
    assert_eq!(reply["error"], "invalid_request");
    assert_eq!(reply["written"], false);

    let mut bad_algorithm = request.clone();
    bad_algorithm["algorithm"]["version"] = json!(2);
    let reply = post(
        &app,
        "research/experiments",
        Some("human"),
        bad_algorithm,
        422,
    )
    .await;
    assert_eq!(reply["error"], "unsupported_algorithm_version");
    assert_eq!(reply["field"], "algorithm.version");

    // Nothing was written by the refusals.
    let listed = post(
        &app,
        "research/experiments/list",
        Some("human"),
        json!({"workspace_id": owner["workspace_id"], "restore_epoch": owner["restore_epoch"]}),
        200,
    )
    .await;
    assert_eq!(listed["count"], 0);

    // Create: 201, frozen definition and canonical hash.
    let created = post(
        &app,
        "research/experiments",
        Some("human"),
        request.clone(),
        201,
    )
    .await;
    assert_eq!(created["schema"], "archeaxis.experiment-create/v1");
    assert_eq!(created["duplicate"], false);
    assert_eq!(created["scope_current"], true);
    assert_eq!(created["result_count"], 0);
    let definition_sha = created["experiment"]["definition_sha256"]
        .as_str()
        .unwrap()
        .to_string();
    assert_eq!(definition_sha.len(), 64);
    // Pinned from independent Python canonical-JSON bytes of the same request
    // (tests/contract/test_reproducible_experiment_contract.py recomputes it):
    assert_eq!(
        definition_sha,
        "878a81f9b627b94b6a1d878385ee1fc631135d89088a2acb31d7e53cc5e2ac67"
    );
    assert_eq!(
        sha256(
            created["experiment"]["definition_canonical_json"]
                .as_str()
                .unwrap()
        ),
        definition_sha
    );
    assert_eq!(
        created["experiment"]["definition"]["inputs"]["length"]["si_value"],
        1.0
    );

    // Identical replay is idempotent.
    let replay = post(
        &app,
        "research/experiments",
        Some("human"),
        request.clone(),
        201,
    )
    .await;
    assert_eq!(replay["duplicate"], true);
    assert_eq!(replay["experiment"]["definition_sha256"], definition_sha);

    // Run twice under the same frozen conditions.
    let first = post(
        &app,
        "research/experiments/run",
        Some("human"),
        run_body(&owner, "pendulum-api", "api-run-1", &definition_sha),
        201,
    )
    .await;
    assert_eq!(first["schema"], "archeaxis.experiment-run/v1");
    assert_eq!(first["duplicate"], false);
    assert_eq!(first["result"]["version"], 1);
    assert_eq!(first["verification"]["verified"], true);
    assert_eq!(
        first["verification"]["same_condition_identical"],
        Value::Null
    );
    assert_eq!(first["boundary"]["paid_model"], "not_invoked");
    assert_eq!(first["boundary"]["network"], "not_used");
    let output_sha = first["result"]["output_sha256"]
        .as_str()
        .unwrap()
        .to_string();
    let trajectory_sha = first["result"]["trajectory_sha256"]
        .as_str()
        .unwrap()
        .to_string();
    assert_eq!(output_sha.len(), 64);
    assert_eq!(trajectory_sha.len(), 64);
    // Independently recomputed in Python from the same RK4 steps and the
    // documented big-endian bit layout (see the contract test).
    assert_eq!(
        trajectory_sha,
        "2aac5dc0c0dce41a04e65f6d650a7e363e76d0b385fe0c2ac37b46ee9c5c8a5a"
    );

    let second = post(
        &app,
        "research/experiments/run",
        Some("human"),
        run_body(&owner, "pendulum-api", "api-run-2", &definition_sha),
        201,
    )
    .await;
    assert_eq!(second["duplicate"], false);
    assert_eq!(second["result"]["version"], 2);
    assert_eq!(second["result"]["output_sha256"], output_sha);
    assert_eq!(second["result"]["trajectory_sha256"], trajectory_sha);
    assert_eq!(second["verification"]["same_condition_identical"], true);
    assert_eq!(second["verification"]["distinct_output_sha256_count"], 1);
    assert_eq!(second["verification"]["result_versions"], json!([1, 2]));

    // Replaying an existing run_id returns that version; no third version.
    let replayed = post(
        &app,
        "research/experiments/run",
        Some("human"),
        run_body(&owner, "pendulum-api", "api-run-1", &definition_sha),
        201,
    )
    .await;
    assert_eq!(replayed["duplicate"], true);
    assert_eq!(replayed["result"]["version"], 1);
    assert_eq!(replayed["result"]["output_sha256"], output_sha);
    assert_eq!(replayed["verification"]["result_versions"], json!([1, 2]));

    // Refusals: wrong hash, stale scope, unknown experiment, machine actor.
    let wrong_hash = post(
        &app,
        "research/experiments/run",
        Some("human"),
        run_body(&owner, "pendulum-api", "api-run-bad-hash", &"0".repeat(64)),
        409,
    )
    .await;
    assert_eq!(wrong_hash["error"], "definition_hash_mismatch");
    assert_eq!(wrong_hash["written"], false);

    let mut wrong_epoch = run_body(&owner, "pendulum-api", "api-run-old-epoch", &definition_sha);
    wrong_epoch["restore_epoch"] = json!("0".repeat(32));
    let reply = post(
        &app,
        "research/experiments/run",
        Some("human"),
        wrong_epoch,
        409,
    )
    .await;
    assert_eq!(reply["error"], "workspace_scope_mismatch");

    let reply = post(
        &app,
        "research/experiments/run",
        Some("human"),
        run_body(
            &owner,
            "absent-experiment",
            "api-run-unknown",
            &definition_sha,
        ),
        404,
    )
    .await;
    assert_eq!(reply["error"], "experiment_not_found");

    let reply = post(
        &app,
        "research/experiments/run",
        Some("machine"),
        run_body(&owner, "pendulum-api", "api-run-machine", &definition_sha),
        403,
    )
    .await;
    assert_eq!(reply["error"], "human_authorization_required");

    // Evidence pack readback.
    let pack = post(
        &app,
        "research/experiments/read",
        Some("human"),
        json!({"experiment_id": "pendulum-api"}),
        200,
    )
    .await;
    assert_eq!(pack["schema"], "archeaxis.experiment-evidence-pack/v1");
    assert_eq!(pack["scope_current"], true);
    assert_eq!(pack["runnable"], true);
    assert_eq!(pack["results"].as_array().unwrap().len(), 2);
    assert_eq!(pack["verification"]["verified"], true);
    assert_eq!(pack["verification"]["all_stored_outputs_match_hash"], true);
    assert_eq!(
        pack["verification"]["all_results_recompute_identically"],
        true
    );
    assert_eq!(pack["verification"]["same_condition_identical"], true);
    assert_eq!(pack["verification"]["recomputed_output_sha256"], output_sha);
    assert_eq!(
        sha256(
            pack["experiment"]["definition_canonical_json"]
                .as_str()
                .unwrap()
        ),
        definition_sha
    );
    for result in pack["results"].as_array().unwrap() {
        assert_eq!(result["verified"], true);
        assert_eq!(result["output_sha256"], output_sha);
        assert_eq!(
            sha256(result["output_canonical_json"].as_str().unwrap()),
            output_sha
        );
        assert_eq!(result["output"]["trajectory_sha256"], trajectory_sha);
    }
    let summary = &pack["results"][0]["output"]["summary"];
    let relative_period = summary["period_relative_difference_from_small_angle"]
        .as_f64()
        .unwrap();
    assert!(
        (0.00010..0.00025).contains(&relative_period),
        "theta0=0.05 rad should lengthen the period by about theta0^2/16: {relative_period}"
    );
    assert!(summary["specific_energy_relative_drift"].as_f64().unwrap() < 1.0e-6);
    assert_eq!(summary["step_count"], 1000);
    assert_eq!(summary["zero_crossing_count"], 5);

    // Read unknown / machine denial.
    let reply = post(
        &app,
        "research/experiments/read",
        Some("human"),
        json!({"experiment_id": "absent-experiment"}),
        404,
    )
    .await;
    assert_eq!(reply["error"], "experiment_not_found");
    let reply = post(
        &app,
        "research/experiments/read",
        Some("machine"),
        json!({"experiment_id": "pendulum-api"}),
        403,
    )
    .await;
    assert_eq!(reply["error"], "human_authorization_required");

    // List readback.
    let listed = post(
        &app,
        "research/experiments/list",
        Some("human"),
        json!({"workspace_id": owner["workspace_id"], "restore_epoch": owner["restore_epoch"]}),
        200,
    )
    .await;
    assert_eq!(listed["schema"], "archeaxis.experiment-list/v1");
    assert_eq!(listed["count"], 1);
    let item = &listed["experiments"][0];
    assert_eq!(item["experiment_id"], "pendulum-api");
    assert_eq!(item["result_versions"], json!([1, 2]));
    assert_eq!(item["latest_version"], 2);
    assert_eq!(item["latest_output_sha256"], output_sha);
    assert_eq!(item["scope_current"], true);

    let mut bad_list =
        json!({"workspace_id": owner["workspace_id"], "restore_epoch": owner["restore_epoch"]});
    bad_list["restore_epoch"] = json!("0".repeat(32));
    let reply = post(
        &app,
        "research/experiments/list",
        Some("human"),
        bad_list,
        409,
    )
    .await;
    assert_eq!(reply["error"], "workspace_scope_mismatch");
}

#[tokio::test]
async fn epoch_change_keeps_old_pack_readable_and_refuses_new_runs_over_http() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("epoch-api.sqlite");
    let db = db.to_str().unwrap().to_string();
    init_workspace(&db).unwrap();
    let app = archeaxis_api::app(&db).unwrap();
    let owner = scope(&app).await;
    let request = experiment_body(&owner, "pendulum-epoch-api");
    let created = post(
        &app,
        "research/experiments",
        Some("human"),
        request.clone(),
        201,
    )
    .await;
    let definition_sha = created["experiment"]["definition_sha256"]
        .as_str()
        .unwrap()
        .to_string();
    let first = post(
        &app,
        "research/experiments/run",
        Some("human"),
        run_body(&owner, "pendulum-epoch-api", "epoch-run-1", &definition_sha),
        201,
    )
    .await;
    let output_sha = first["result"]["output_sha256"]
        .as_str()
        .unwrap()
        .to_string();

    // Advance the restore epoch through a separate connection, as a staged
    // archive restore would before publication.
    {
        let mut other = init_workspace(&db).unwrap();
        let tx = other.transaction().unwrap();
        authorization_fence::install_after_restore(&tx).unwrap();
        tx.commit().unwrap();
    }
    let new_owner = scope(&app).await;
    assert_eq!(new_owner["workspace_id"], owner["workspace_id"]);
    assert_ne!(new_owner["restore_epoch"], owner["restore_epoch"]);

    // Old pack remains fully readable and verified, but is no longer runnable.
    let pack = post(
        &app,
        "research/experiments/read",
        Some("human"),
        json!({"experiment_id": "pendulum-epoch-api"}),
        200,
    )
    .await;
    assert_eq!(pack["scope_current"], false);
    assert_eq!(pack["runnable"], false);
    assert_eq!(pack["verification"]["verified"], true);
    assert_eq!(pack["results"][0]["output_sha256"], output_sha);
    assert_eq!(pack["results"][0]["verified"], true);

    // Old epoch request: scope mismatch. New epoch request: restore_epoch_changed.
    let reply = post(
        &app,
        "research/experiments/run",
        Some("human"),
        run_body(&owner, "pendulum-epoch-api", "epoch-run-2", &definition_sha),
        409,
    )
    .await;
    assert_eq!(reply["error"], "workspace_scope_mismatch");
    let reply = post(
        &app,
        "research/experiments/run",
        Some("human"),
        run_body(
            &new_owner,
            "pendulum-epoch-api",
            "epoch-run-3",
            &definition_sha,
        ),
        409,
    )
    .await;
    assert_eq!(reply["error"], "restore_epoch_changed");

    // List: old epoch is a conflict; new epoch does not show old-epoch records.
    let reply = post(
        &app,
        "research/experiments/list",
        Some("human"),
        json!({"workspace_id": owner["workspace_id"], "restore_epoch": owner["restore_epoch"]}),
        409,
    )
    .await;
    assert_eq!(reply["error"], "workspace_scope_mismatch");
    let listed = post(
        &app,
        "research/experiments/list",
        Some("human"),
        json!({"workspace_id": new_owner["workspace_id"], "restore_epoch": new_owner["restore_epoch"]}),
        200,
    )
    .await;
    assert_eq!(listed["count"], 0);

    // A fresh experiment under the new epoch works independently.
    let fresh = experiment_body(&new_owner, "pendulum-new-epoch-api");
    let created = post(&app, "research/experiments", Some("human"), fresh, 201).await;
    let fresh_sha = created["experiment"]["definition_sha256"]
        .as_str()
        .unwrap()
        .to_string();
    let result = post(
        &app,
        "research/experiments/run",
        Some("human"),
        run_body(
            &new_owner,
            "pendulum-new-epoch-api",
            "new-epoch-run-1",
            &fresh_sha,
        ),
        201,
    )
    .await;
    assert_eq!(result["result"]["version"], 1);
    assert_eq!(result["verification"]["verified"], true);
    let listed = post(
        &app,
        "research/experiments/list",
        Some("human"),
        json!({"workspace_id": new_owner["workspace_id"], "restore_epoch": new_owner["restore_epoch"]}),
        200,
    )
    .await;
    assert_eq!(listed["count"], 1);
    assert_eq!(
        listed["experiments"][0]["experiment_id"],
        "pendulum-new-epoch-api"
    );
}

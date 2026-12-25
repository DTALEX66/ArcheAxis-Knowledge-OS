//! B04 HTTP projection tests for the unseen-task blind benchmark contract.
//!
//! Real HTTP over the real Store/runtime router. No worker or model is invoked:
//! the fixture worker is never spawned, and every record stays NOT_INVOKED.
//! These checks prove route shape, human-only creation, admission refusals and
//! readback; they are not a real-model measurement.

use archeaxis_application::executor::Executor;
use archeaxis_domain::{
    ai_asset, asset_context_grant, document, knowledge,
    machine_evaluation::{self, Criterion, Rubric},
};
use axum::{Router, body::Body, http::Request};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use std::path::PathBuf;
use tower::ServiceExt;

const PURPOSE: &str = "owned blind benchmark purpose";

struct Fixture {
    _dir: tempfile::TempDir,
    router: Router,
    case_body: Value,
    binding: Value,
    unrelated_binding: Value,
}

fn rubric(request: &str, criteria: &[&str]) -> Rubric {
    Rubric {
        schema: machine_evaluation::RUBRIC_SCHEMA.into(),
        request_id: request.into(),
        title: "SYNTHETIC API benchmark rubric".into(),
        purpose: "human scoring of an unseen-task trial; fixture only".into(),
        criteria: criteria
            .iter()
            .map(|id| Criterion {
                criterion_id: (*id).into(),
                label: (*id).into(),
                expectation: format!("synthetic expectation for {id}"),
            })
            .collect(),
        sources: vec![],
    }
}

fn adopt_asset(conn: &mut rusqlite::Connection, key: &str, rubric_doc: &Value) -> Value {
    let asset = json!({
        "schema":"archeaxis.ai-asset/v1","kind":"rule",
        "content":"SYNTHETIC BENCHMARK ASSET RULE — fixture only",
        "purpose":"owned blind-benchmark fixture","scope":[],"provenance":[],
        "state":"candidate","members":[],"conflicts":[],"revises":null,
        "expires_at":null,"review":null,"source_payload":null
    });
    let candidate = document::create_optional_with_request(
        conn,
        None,
        None,
        "SYNTHETIC benchmark asset",
        json!({"type":"doc","content":[],"attrs":{"archeaxis_ai_asset":asset}}),
        Some(key),
    )
    .unwrap();
    let mut editor = candidate["editor_json"].clone();
    editor["attrs"]["archeaxis_ai_asset"]["state"] = json!("adopted");
    editor["attrs"]["archeaxis_ai_asset"]["review"] = json!({
        "asset": ai_asset::snapshot(&candidate).unwrap(),
        "rubric": ai_asset::snapshot(rubric_doc).unwrap(),
        "reviewer": "synthetic fixture reviewer annotation",
        "basis": "SYNTHETIC fixture adoption; never a real professional review",
        "judgments": [{"criterion_id":"fit","basis":"synthetic observed fit","outcome":"passed"}],
        "outcome": "passed"
    });
    document::save(conn, candidate["document_id"].as_str().unwrap(), 1, editor).unwrap()
}

fn create_grant(conn: &mut rusqlite::Connection, key: &str, asset: &Value) -> Value {
    document::create_optional_with_request(
        conn,
        None,
        None,
        "SYNTHETIC benchmark asset grant",
        json!({"type":"doc","content":[],"attrs":{"archeaxis_asset_context_grant":{
            "schema": asset_context_grant::SCHEMA,
            "asset": ai_asset::snapshot(asset).unwrap(),
            "purpose": PURPOSE,
            "consumer": "local-machine",
            "operations": ["answer"],
            "authorization_basis": "SYNTHETIC fixture explicit human grant",
            "expires_at": null,
            "state": "granted"
        }}}),
        Some(key),
    )
    .unwrap()
}

async fn fixture() -> Fixture {
    let dir = tempfile::tempdir().unwrap();
    let python = PathBuf::from(std::env::var_os("ARCHEAXIS_PYTHON").unwrap());
    let unused_worker = dir.path().join("never-spawned-worker.py");
    std::fs::write(&unused_worker, "# never spawned by this fixture\n").unwrap();
    let executor = Executor::open_routes(
        &dir.path().join("db.sqlite"),
        &dir.path().join("staging"),
        &python,
        &unused_worker,
        &[],
    )
    .await
    .unwrap();
    let setup = executor
        .store()
        .submit(|conn| -> rusqlite::Result<Value> {
            let knowledge_id = knowledge::create_knowledge(
                conn,
                "NOTE",
                "SYNTHETIC source statement the blind rubric expects to be cited",
                "accepted",
                None,
                None,
                "human",
            )?;
            let asset_rubric = machine_evaluation::create_rubric(
                conn,
                "human",
                &rubric("bench-api-asset-review-rubric", &["fit"]),
            )
            .map_err(|_| rusqlite::Error::InvalidQuery)?;
            let asset_v1 = adopt_asset(conn, "bench-api-asset-v1", &asset_rubric);
            let asset_unrelated = adopt_asset(conn, "bench-api-asset-unrelated", &asset_rubric);
            let grant_v1 = create_grant(conn, "bench-api-grant-v1", &asset_v1);
            let grant_unrelated = create_grant(conn, "bench-api-grant-unrelated", &asset_unrelated);
            let case_rubric = machine_evaluation::create_rubric(
                conn,
                "human",
                &rubric(
                    "bench-api-blind-rubric",
                    &["task_success", "citations", "no_hallucination", "no_leak"],
                ),
            )
            .map_err(|_| rusqlite::Error::InvalidQuery)?;
            let rubric_pin = json!({
                "document_id": case_rubric["document_id"].clone(),
                "version": case_rubric["version"].clone(),
                "content_sha256": case_rubric["content_sha256"].clone()
            });
            let case_body = json!({
                "schema": "archeaxis.benchmark-case/v1",
                "case_id": "bench_api_1",
                "title": "SYNTHETIC HTTP unseen task",
                "task_prompt": "Using only the pinned source, explain why a retest of an old task is not an unseen benchmark task.",
                "sources": [{"kind":"knowledge","knowledge_id": knowledge_id}],
                "rubric": rubric_pin,
                "model": {"model":"synthetic/model-fixed","version":"v1","engine":"python-worker-machine-answer"},
                "budget": {"max_tokens":2048,"timeout_s":120},
                "rounds": 1,
                "arms": ["none","approved","withdrawn","updated"]
            });
            let binding = json!({
                "grant": ai_asset::snapshot(&grant_v1).unwrap(),
                "asset": ai_asset::snapshot(&asset_v1).unwrap()
            });
            let unrelated_binding = json!({
                "grant": ai_asset::snapshot(&grant_unrelated).unwrap(),
                "asset": ai_asset::snapshot(&asset_unrelated).unwrap()
            });
            Ok(json!({"case": case_body, "binding": binding, "unrelated": unrelated_binding}))
        })
        .await
        .unwrap()
        .unwrap();
    let router = archeaxis_api::runtime::router(executor);
    Fixture {
        _dir: dir,
        router,
        case_body: setup["case"].clone(),
        binding: setup["binding"].clone(),
        unrelated_binding: setup["unrelated"].clone(),
    }
}

async fn call(
    router: &Router,
    method: &str,
    path: &str,
    actor: Option<&str>,
    body: Option<Value>,
) -> (u16, Value) {
    let mut builder = Request::builder().method(method).uri(path);
    if let Some(actor) = actor {
        builder = builder.header("x-archeaxis-actor", actor);
    }
    let body = match body {
        Some(value) => {
            builder = builder.header("content-type", "application/json");
            Body::from(value.to_string())
        }
        None => Body::empty(),
    };
    let response = router
        .clone()
        .oneshot(builder.body(body).unwrap())
        .await
        .unwrap();
    let status = response.status().as_u16();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

fn plan_body(
    case_sha: &str,
    trial_id: &str,
    arm: &str,
    session: &str,
    binding: Option<Value>,
) -> Value {
    json!({
        "trial_id": trial_id,
        "case_id": "bench_api_1",
        "case_sha256": case_sha,
        "round": 1,
        "arm": arm,
        "session": {"session_id": session, "cold_start": true},
        "binding": binding
    })
}

#[tokio::test]
async fn benchmark_http_freezes_plans_and_reads_back_without_invoking_a_model() {
    let f = fixture().await;

    // Only a trusted human actor may freeze a case; a machine principal is refused.
    let (status, machine_denied) = call(
        &f.router,
        "POST",
        "/api/v1/machine/benchmark-cases",
        Some("machine"),
        Some(f.case_body.clone()),
    )
    .await;
    assert_eq!(status, 403, "{machine_denied}");
    assert_eq!(machine_denied["written"], false);

    let (status, created) = call(
        &f.router,
        "POST",
        "/api/v1/machine/benchmark-cases",
        Some("human"),
        Some(f.case_body.clone()),
    )
    .await;
    assert_eq!(status, 201, "{created}");
    assert_eq!(created["duplicate"], false);
    assert_eq!(created["schema"], "archeaxis.benchmark-case/v1");
    assert_eq!(created["case"]["case_id"], "bench_api_1");
    assert_eq!(created["case"]["arms"].as_array().unwrap().len(), 4);
    assert_eq!(created["real_model_evaluation"], false);
    assert_eq!(
        created["unseen_scope"],
        "local_workspace_runtime_history_only"
    );
    let case_sha = created["case_sha256"].as_str().unwrap().to_string();
    assert_eq!(case_sha.len(), 64);

    // Same frozen body replay is idempotent.
    let (status, replay) = call(
        &f.router,
        "POST",
        "/api/v1/machine/benchmark-cases",
        Some("human"),
        Some(f.case_body.clone()),
    )
    .await;
    assert_eq!(status, 201, "{replay}");
    assert_eq!(replay["duplicate"], true);

    // Same case id with a different body is a conflict, not an overwrite.
    let mut conflicting = f.case_body.clone();
    conflicting["title"] = json!("changed after freeze");
    let (status, conflict) = call(
        &f.router,
        "POST",
        "/api/v1/machine/benchmark-cases",
        Some("human"),
        Some(conflicting),
    )
    .await;
    assert_eq!(status, 409, "{conflict}");
    assert_eq!(conflict["written"], false);

    // A bad rubric SHA is refused before any row is written.
    let mut bad_pin = f.case_body.clone();
    bad_pin["case_id"] = json!("bench_api_bad_pin");
    bad_pin["task_prompt"] = json!("SYNTHETIC bad pin task");
    bad_pin["rubric"]["content_sha256"] = json!("0".repeat(64));
    let (status, bad) = call(
        &f.router,
        "POST",
        "/api/v1/machine/benchmark-cases",
        Some("human"),
        Some(bad_pin),
    )
    .await;
    assert_eq!(status, 422, "{bad}");

    // Case readback and bounded listing.
    let (status, read) = call(
        &f.router,
        "GET",
        "/api/v1/machine/benchmark-cases/bench_api_1",
        Some("machine"),
        None,
    )
    .await;
    assert_eq!(status, 200, "{read}");
    assert_eq!(read["case_sha256"], created["case_sha256"]);
    let (status, cases) = call(
        &f.router,
        "GET",
        "/api/v1/machine/benchmark-cases",
        Some("human"),
        None,
    )
    .await;
    assert_eq!(status, 200, "{cases}");
    assert_eq!(cases["items"].as_array().unwrap().len(), 1);
    let (status, missing) = call(
        &f.router,
        "GET",
        "/api/v1/machine/benchmark-cases/no_such_case",
        Some("human"),
        None,
    )
    .await;
    assert_eq!(status, 404, "{missing}");

    // A cross-object binding (grant names asset v1, trial binds an unrelated
    // asset) is refused, as is a none arm smuggling a binding. Checked before
    // the valid trials claim these arms/rounds.
    let mut cross = f.binding.clone();
    cross["asset"] = f.unrelated_binding["asset"].clone();
    let (status, cross_refused) = call(
        &f.router,
        "POST",
        "/api/v1/machine/benchmark-trials",
        Some("human"),
        Some(plan_body(
            &case_sha,
            "trial_api_cross_object",
            "approved",
            "cold_api_cross",
            Some(cross),
        )),
    )
    .await;
    assert_eq!(status, 422, "{cross_refused}");
    let (status, smuggled) = call(
        &f.router,
        "POST",
        "/api/v1/machine/benchmark-trials",
        Some("human"),
        Some(plan_body(
            &case_sha,
            "trial_api_none_binding",
            "none",
            "cold_api_smuggle",
            Some(f.binding.clone()),
        )),
    )
    .await;
    assert_eq!(status, 422, "{smuggled}");

    // Plan a none-arm trial: no binding, no material, NOT_INVOKED.
    let (status, none_trial) = call(
        &f.router,
        "POST",
        "/api/v1/machine/benchmark-trials",
        Some("human"),
        Some(plan_body(
            &case_sha,
            "trial_api_none",
            "none",
            "cold_api_none",
            None,
        )),
    )
    .await;
    assert_eq!(status, 201, "{none_trial}");
    assert_eq!(none_trial["duplicate"], false);
    assert_eq!(none_trial["status"], "planned");
    assert_eq!(none_trial["model_execution"], "NOT_INVOKED");
    assert_eq!(
        none_trial["plan"]["authorization_at_start"],
        "not_applicable"
    );
    assert_eq!(none_trial["plan"]["packet_delivery"], "not_delivered");
    assert!(none_trial["plan"]["material_packet"].is_null());
    assert_eq!(none_trial["real_model_evaluation"], false);
    assert_eq!(none_trial["grants_machine_qualification"], false);

    // Plan an approved-arm trial: the existing asset grant admission produces an
    // authorized packet digest, but nothing is sent and no model is called.
    let (status, approved_trial) = call(
        &f.router,
        "POST",
        "/api/v1/machine/benchmark-trials",
        Some("human"),
        Some(plan_body(
            &case_sha,
            "trial_api_approved",
            "approved",
            "cold_api_approved",
            Some(f.binding.clone()),
        )),
    )
    .await;
    assert_eq!(status, 201, "{approved_trial}");
    assert_eq!(approved_trial["plan"]["authorization_at_start"], "granted");
    assert_eq!(
        approved_trial["plan"]["packet_delivery"],
        "authorized_not_sent"
    );
    assert_eq!(
        approved_trial["plan"]["material_packet"]["packet_sha256"]
            .as_str()
            .unwrap()
            .len(),
        64
    );
    assert!(
        approved_trial["plan"]["material_packet"]["item_count"]
            .as_u64()
            .unwrap()
            >= 1
    );
    assert_eq!(approved_trial["status"], "planned");
    assert_eq!(approved_trial["model_execution"], "NOT_INVOKED");

    // A machine principal cannot plan a trial either.
    let (status, denied) = call(
        &f.router,
        "POST",
        "/api/v1/machine/benchmark-trials",
        Some("machine"),
        Some(plan_body(
            &case_sha,
            "trial_api_machine",
            "none",
            "cold_api_machine",
            None,
        )),
    )
    .await;
    assert_eq!(status, 403, "{denied}");

    // Reusing a cold-start session or a case/arm/round is a conflict.
    let (status, session_conflict) = call(
        &f.router,
        "POST",
        "/api/v1/machine/benchmark-trials",
        Some("human"),
        Some(plan_body(
            &case_sha,
            "trial_api_reused_session",
            "none",
            "cold_api_none",
            None,
        )),
    )
    .await;
    assert_eq!(status, 409, "{session_conflict}");
    let (status, round_conflict) = call(
        &f.router,
        "POST",
        "/api/v1/machine/benchmark-trials",
        Some("human"),
        Some(plan_body(
            &case_sha,
            "trial_api_second_none",
            "none",
            "cold_api_second_none",
            None,
        )),
    )
    .await;
    assert_eq!(status, 409, "{round_conflict}");

    // Trial readback and listing.
    let (status, read_trial) = call(
        &f.router,
        "GET",
        "/api/v1/machine/benchmark-trials/trial_api_approved",
        Some("human"),
        None,
    )
    .await;
    assert_eq!(status, 200, "{read_trial}");
    assert_eq!(read_trial["plan_sha256"], approved_trial["plan_sha256"]);
    assert_eq!(read_trial["status"], "planned");
    assert!(read_trial["metrics"].is_null());
    let (status, trials) = call(
        &f.router,
        "GET",
        "/api/v1/machine/benchmark-trials?case_id=bench_api_1",
        Some("machine"),
        None,
    )
    .await;
    assert_eq!(status, 200, "{trials}");
    assert_eq!(trials["items"].as_array().unwrap().len(), 2);
    let (status, missing) = call(
        &f.router,
        "GET",
        "/api/v1/machine/benchmark-trials/no_such_trial",
        Some("human"),
        None,
    )
    .await;
    assert_eq!(status, 404, "{missing}");

    // No outcome-writing route is exposed in this slice: a client cannot claim a
    // result or a real model call over HTTP. The records stay NOT_INVOKED.
    let (status, outcome_route) = call(
        &f.router,
        "POST",
        "/api/v1/machine/benchmark-trials/trial_api_approved/outcome",
        Some("human"),
        Some(json!({"status":"completed"})),
    )
    .await;
    assert_eq!(status, 404, "{outcome_route}");
    let (status, after) = call(
        &f.router,
        "GET",
        "/api/v1/machine/benchmark-trials/trial_api_approved",
        Some("human"),
        None,
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(after["status"], "planned");
    assert_eq!(after["model_execution"], "NOT_INVOKED");
    assert!(after["metrics"].is_null());

    // The legacy retest route stays mounted next to the new family: an empty
    // body is rejected by its own body extractor (422), not treated as unknown.
    let (status, legacy) = call(
        &f.router,
        "POST",
        "/api/v1/machine/retests",
        Some("human"),
        Some(json!({})),
    )
    .await;
    assert_eq!(status, 422, "{legacy}");
}

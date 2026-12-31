//! B04 blind-benchmark records survive the real workspace online backup and
//! authorized restore: cases, trials, synthetic-fixture outcomes, immutable human
//! reviews, trigger-enforced read-only rows and the restore fence/epoch semantics.
//!
//! SYNTHETIC fixture evidence only: no worker or model is invoked, the fixture
//! worker is never spawned, and every record stays NOT_INVOKED/SYNTHETIC_FIXTURE.

use archeaxis_application::executor::Executor;
use archeaxis_domain::{
    ai_asset, asset_context_grant,
    benchmark::{
        self, BenchmarkError, Citations, CorrectionDelta, FixtureOutcome, HumanReview,
        ReviewVerdict, TrialMetrics, TrialStatus, Usage,
    },
    document, knowledge,
    machine_evaluation::{self, Criterion, Rubric},
};
use axum::{Router, body::Body, http::Request};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use std::path::PathBuf;
use tower::ServiceExt;

const PURPOSE: &str = "owned blind benchmark purpose";
const NOW: u64 = 1_800_000_000;

fn rubric(request: &str, criteria: &[&str]) -> Rubric {
    Rubric {
        schema: machine_evaluation::RUBRIC_SCHEMA.into(),
        request_id: request.into(),
        title: "SYNTHETIC backup benchmark rubric".into(),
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

fn passed_outcome() -> FixtureOutcome {
    FixtureOutcome {
        status: TrialStatus::Completed,
        metrics: Some(TrialMetrics {
            task_success: true,
            citations: Citations {
                correct: 3,
                incorrect: 0,
                missing: 0,
            },
            hallucination: false,
            leakage: false,
        }),
        usage: Some(Usage {
            input_tokens: 200,
            output_tokens: 64,
            cost_micros: Some(4_200),
            latency_ms: 900,
        }),
        failure: None,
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
    round: u32,
    session: &str,
    binding: Option<Value>,
) -> Value {
    json!({
        "trial_id": trial_id,
        "case_id": "bench_backup_1",
        "case_sha256": case_sha,
        "round": round,
        "arm": arm,
        "session": {"session_id": session, "cold_start": true},
        "binding": binding
    })
}

fn trial<'a>(page: &'a Value, trial_id: &str) -> &'a Value {
    page["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["plan"]["trial_id"] == trial_id)
        .unwrap_or_else(|| panic!("trial {trial_id} missing from page"))
}

#[tokio::test]
async fn blind_benchmark_records_survive_backup_and_fenced_restore() {
    let dir = tempfile::tempdir().unwrap();
    let python = PathBuf::from(std::env::var_os("ARCHEAXIS_PYTHON").unwrap());
    let unused_worker = dir.path().join("never-spawned-worker.py");
    std::fs::write(&unused_worker, "# never spawned by this fixture\n").unwrap();
    let db = dir.path().join("workspace.sqlite");
    let original_executor = Executor::open_routes(
        &db,
        &dir.path().join("staging-original"),
        &python,
        &unused_worker,
        &[],
    )
    .await
    .unwrap();
    let original_store = original_executor.store().clone();
    let router = archeaxis_api::runtime::router(original_executor);

    // ---- synthetic canonical fixture: knowledge, rubric, adopted asset, grants --
    let setup = original_store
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
                &rubric("bench-backup-asset-rubric", &["fit"]),
            )
            .map_err(|_| rusqlite::Error::InvalidQuery)?;
            let asset = adopt_asset(conn, "bench-backup-asset", &asset_rubric);
            let grant = create_grant(conn, "bench-backup-grant", &asset);
            // A second, currently granted authorization that the backup will
            // fence. No trial uses it before the restore.
            let grant_keep = create_grant(conn, "bench-backup-grant-keep", &asset);
            let case_rubric = machine_evaluation::create_rubric(
                conn,
                "human",
                &rubric(
                    "bench-backup-blind-rubric",
                    &["task_success", "citations", "no_hallucination", "no_leak"],
                ),
            )
            .map_err(|_| rusqlite::Error::InvalidQuery)?;
            let case_body = json!({
                "schema": "archeaxis.benchmark-case/v1",
                "case_id": "bench_backup_1",
                "title": "SYNTHETIC backup unseen task",
                "task_prompt": "Using only the pinned source, explain which component writes canonical storage and why an unseen benchmark task is not a retest.",
                "sources": [{"kind":"knowledge","knowledge_id": knowledge_id}],
                "rubric": {
                    "document_id": case_rubric["document_id"].clone(),
                    "version": case_rubric["version"].clone(),
                    "content_sha256": case_rubric["content_sha256"].clone()
                },
                "model": {"model":"synthetic/model-fixed","version":"v1","engine":"python-worker-machine-answer"},
                "budget": {"max_tokens":2048,"timeout_s":120},
                "rounds": 3,
                "arms": ["none","approved","withdrawn","updated"]
            });
            let binding = json!({
                "grant": ai_asset::snapshot(&grant).unwrap(),
                "asset": ai_asset::snapshot(&asset).unwrap()
            });
            let binding_keep = json!({
                "grant": ai_asset::snapshot(&grant_keep).unwrap(),
                "asset": ai_asset::snapshot(&asset).unwrap()
            });
            Ok(json!({
                "case": case_body,
                "binding": binding,
                "binding_keep": binding_keep,
                "asset": ai_asset::snapshot(&asset).unwrap(),
                "grant": grant
            }))
        })
        .await
        .unwrap()
        .unwrap();
    let case_body = setup["case"].clone();
    let binding = setup["binding"].clone();
    let binding_keep = setup["binding_keep"].clone();
    let asset_snapshot = setup["asset"].clone();
    let grant_doc = setup["grant"].clone();

    // ---- real HTTP: freeze case and trials ----------------------------------
    let (status, created) = call(
        &router,
        "POST",
        "/api/v1/machine/benchmark-cases",
        Some("human"),
        Some(case_body),
    )
    .await;
    assert_eq!(status, 201, "{created}");
    let case_sha = created["case_sha256"].as_str().unwrap().to_string();

    let (status, approved_plan) = call(
        &router,
        "POST",
        "/api/v1/machine/benchmark-trials",
        Some("human"),
        Some(plan_body(
            &case_sha,
            "trial_backup_approved",
            "approved",
            1,
            "cold_backup_approved",
            Some(binding.clone()),
        )),
    )
    .await;
    assert_eq!(status, 201, "{approved_plan}");
    assert_eq!(approved_plan["status"], "planned");
    assert_eq!(approved_plan["model_execution"], "NOT_INVOKED");

    let (status, none_plan) = call(
        &router,
        "POST",
        "/api/v1/machine/benchmark-trials",
        Some("human"),
        Some(plan_body(
            &case_sha,
            "trial_backup_none",
            "none",
            1,
            "cold_backup_none",
            None,
        )),
    )
    .await;
    assert_eq!(status, 201, "{none_plan}");

    let (status, late_plan) = call(
        &router,
        "POST",
        "/api/v1/machine/benchmark-trials",
        Some("human"),
        Some(plan_body(
            &case_sha,
            "trial_backup_approved_late",
            "approved",
            2,
            "cold_backup_approved_late",
            Some(binding.clone()),
        )),
    )
    .await;
    assert_eq!(status, 201, "{late_plan}");

    // ---- synthetic-fixture outcome + human review through the Core writer ---
    let completed = original_store
        .submit(|conn| {
            benchmark::record_synthetic_fixture(
                conn,
                "trial_backup_approved",
                &passed_outcome(),
                NOW,
            )
        })
        .await
        .unwrap();
    let completed = completed.unwrap();
    assert_eq!(completed["status"], "completed");
    assert_eq!(completed["model_execution"], "SYNTHETIC_FIXTURE");
    assert_eq!(completed["metrics"]["task_success"], true);
    assert_eq!(completed["usage"]["cost_micros"], 4_200);

    let review = HumanReview {
        review_id: "review_backup_1".into(),
        trial_id: "trial_backup_approved".into(),
        reviewer: "independent human reviewer annotation".into(),
        basis: "Checked the synthetic answer against the frozen rubric.".into(),
        verdict: ReviewVerdict::Passed,
        correction_delta: Some(CorrectionDelta {
            before_task_success: false,
            after_task_success: true,
            correction_basis: "SYNTHETIC fixture correction of the wrong citation".into(),
        }),
    };
    let review_value = original_store
        .submit(move |conn| benchmark::record_human_review(conn, "human", &review))
        .await
        .unwrap();
    let review_value = review_value.unwrap();
    assert_eq!(review_value["duplicate"], false);
    assert_eq!(review_value["content_sha256"].as_str().unwrap().len(), 64);

    // ---- withdraw the grant: late result refused, honest blocked close -------
    let revoked = original_store
        .submit(move |conn| -> rusqlite::Result<Value> {
            let mut editor = grant_doc["editor_json"].clone();
            editor["attrs"]["archeaxis_asset_context_grant"]["state"] = json!("revoked");
            let doc = document::save(
                conn,
                grant_doc["document_id"].as_str().unwrap(),
                grant_doc["version"].as_i64().unwrap(),
                editor,
            )
            .map_err(|_| rusqlite::Error::InvalidQuery)?;
            Ok(doc)
        })
        .await
        .unwrap()
        .unwrap();
    assert_eq!(revoked["version"], 2);
    let binding_revoked = json!({
        "grant": ai_asset::snapshot(&revoked).unwrap(),
        "asset": asset_snapshot
    });
    let (status, withdrawn_plan) = call(
        &router,
        "POST",
        "/api/v1/machine/benchmark-trials",
        Some("human"),
        Some(plan_body(
            &case_sha,
            "trial_backup_withdrawn",
            "withdrawn",
            1,
            "cold_backup_withdrawn",
            Some(binding_revoked),
        )),
    )
    .await;
    assert_eq!(status, 201, "{withdrawn_plan}");
    assert_eq!(withdrawn_plan["plan"]["authorization_at_start"], "revoked");
    assert_eq!(withdrawn_plan["plan"]["packet_delivery"], "withheld");

    let late_refusal = original_store
        .submit(|conn| {
            benchmark::record_synthetic_fixture(
                conn,
                "trial_backup_approved_late",
                &passed_outcome(),
                NOW,
            )
        })
        .await
        .unwrap();
    assert!(
        matches!(
            late_refusal,
            Err(BenchmarkError::Invalid(_) | BenchmarkError::Document(_))
        ),
        "{late_refusal:?}"
    );
    let blocked = original_store
        .submit(|conn| {
            benchmark::record_not_invoked_outcome(
                conn,
                "human",
                "trial_backup_approved_late",
                "authorization was withdrawn before any owned model call",
                NOW,
            )
        })
        .await
        .unwrap();
    assert_eq!(blocked.unwrap()["status"], "blocked");

    let (status, before) = call(
        &router,
        "GET",
        "/api/v1/machine/benchmark-trials?case_id=bench_backup_1",
        Some("human"),
        None,
    )
    .await;
    assert_eq!(status, 200, "{before}");
    assert_eq!(before["items"].as_array().unwrap().len(), 4);
    assert_eq!(
        trial(&before, "trial_backup_approved")["status"],
        "completed"
    );
    assert_eq!(trial(&before, "trial_backup_none")["status"], "planned");
    assert_eq!(
        trial(&before, "trial_backup_approved_late")["status"],
        "blocked"
    );
    assert_eq!(
        trial(&before, "trial_backup_withdrawn")["status"],
        "planned"
    );

    // ---- real online backup, list, preview and rejection --------------------
    let (status, backup) = call(
        &router,
        "POST",
        "/api/v1/workspace/backups",
        Some("human"),
        Some(json!({})),
    )
    .await;
    assert_eq!(status, 201, "{backup}");
    assert_eq!(backup["verified"], true);
    assert_eq!(
        backup["schema_version"],
        archeaxis_store_sqlite::SCHEMA_VERSION.to_string()
    );
    let artifact = dir
        .path()
        .join("backups")
        .join(backup["filename"].as_str().unwrap());
    let artifact_bytes = std::fs::read(&artifact).unwrap();
    let backup_id = backup["backup_id"].as_str().unwrap();
    let backup_sha = backup["sha256"].as_str().unwrap();

    let (status, preview) = call(
        &router,
        "POST",
        "/api/v2/workspace/restore/preview",
        Some("human"),
        Some(json!({"backup_id": backup_id, "expected_sha256": backup_sha})),
    )
    .await;
    assert_eq!(status, 200, "{preview}");
    assert_eq!(preview["verified"], true);
    let (status, wrong_sha) = call(
        &router,
        "POST",
        "/api/v2/workspace/restore/preview",
        Some("human"),
        Some(json!({"backup_id": backup_id, "expected_sha256": "0".repeat(64)})),
    )
    .await;
    assert_eq!(status, 409, "{wrong_sha}");
    let (status, unknown_backup) = call(
        &router,
        "POST",
        "/api/v2/workspace/restore/preview",
        Some("human"),
        Some(json!({"backup_id": "f".repeat(32), "expected_sha256": backup_sha})),
    )
    .await;
    assert_eq!(status, 409, "{unknown_backup}");

    // ---- restore into a NEW workspace through the real maintenance entry ----
    let restored_path = dir.path().join("restored.sqlite");
    let output = std::process::Command::new(env!("CARGO_BIN_EXE_archeaxis-api"))
        .arg("--maintenance-restore")
        .arg(&restored_path)
        .arg(&artifact)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stdout)
    );
    let receipt: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(receipt["ok"], true);
    assert_eq!(receipt["verified"], true);
    assert_eq!(receipt["authorization_requires_new_grants"], true);
    assert_eq!(
        std::fs::read(&artifact).unwrap(),
        artifact_bytes,
        "the original backup artifact must not be rewritten by the restore"
    );

    let restored_executor = Executor::open_routes(
        &restored_path,
        &dir.path().join("staging-restored"),
        &python,
        &unused_worker,
        &[],
    )
    .await
    .unwrap();
    let restored_store = restored_executor.store().clone();
    let restored_router = archeaxis_api::runtime::router(restored_executor);

    // Case, trials, metrics, usage and human review are read back through HTTP.
    let (status, case_back) = call(
        &restored_router,
        "GET",
        "/api/v1/machine/benchmark-cases/bench_backup_1",
        Some("human"),
        None,
    )
    .await;
    assert_eq!(status, 200, "{case_back}");
    assert_eq!(case_back["case_sha256"], created["case_sha256"]);
    assert_eq!(case_back["real_model_evaluation"], false);

    let (status, after) = call(
        &restored_router,
        "GET",
        "/api/v1/machine/benchmark-trials?case_id=bench_backup_1",
        Some("human"),
        None,
    )
    .await;
    assert_eq!(status, 200, "{after}");
    assert_eq!(after["items"].as_array().unwrap().len(), 4);
    let approved_after = trial(&after, "trial_backup_approved");
    assert_eq!(approved_after["status"], "completed");
    assert_eq!(approved_after["model_execution"], "SYNTHETIC_FIXTURE");
    assert_eq!(approved_after["metrics"]["task_success"], true);
    assert_eq!(approved_after["metrics"]["citations"]["correct"], 3);
    assert_eq!(approved_after["usage"]["cost_micros"], 4_200);
    assert_eq!(approved_after["usage"]["latency_ms"], 900);
    assert_eq!(approved_after["human_reviews"].as_array().unwrap().len(), 1);
    assert_eq!(
        approved_after["human_reviews"][0]["correction_delta"]["after_task_success"],
        true
    );
    assert_eq!(approved_after["plan"]["epoch"], "initial");
    assert_eq!(
        approved_after["plan"]["binding"],
        approved_plan["plan"]["binding"]
    );
    assert_eq!(trial(&after, "trial_backup_none")["status"], "planned");
    assert_eq!(
        trial(&after, "trial_backup_none")["model_execution"],
        "NOT_INVOKED"
    );
    assert!(trial(&after, "trial_backup_none")["metrics"].is_null());
    let blocked_after = trial(&after, "trial_backup_approved_late");
    assert_eq!(blocked_after["status"], "blocked");
    assert_eq!(blocked_after["model_execution"], "NOT_INVOKED");
    assert_eq!(
        blocked_after["failure"],
        "authorization was withdrawn before any owned model call"
    );
    let withdrawn_after = trial(&after, "trial_backup_withdrawn");
    assert_eq!(withdrawn_after["status"], "planned");
    assert_eq!(withdrawn_after["plan"]["authorization_at_start"], "revoked");
    assert_eq!(withdrawn_after["plan"]["packet_delivery"], "withheld");

    // ---- the restored workspace has a fresh authorization epoch and fence -----
    let artifact_for_check = artifact.clone();
    let epoch = restored_store
        .submit(move |conn| {
            let epoch = archeaxis_store_sqlite::authorization_fence::authorization_epoch(conn)?;
            let source = rusqlite::Connection::open_with_flags(
                &artifact_for_check,
                rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
            )?;
            let restored = archeaxis_domain::backup::verify_restored_authorization(&source, conn)?;
            Ok::<_, rusqlite::Error>((epoch, restored))
        })
        .await
        .unwrap()
        .unwrap();
    assert_eq!(
        epoch.0.as_deref().map(str::len),
        Some(32),
        "restore must install a new epoch"
    );
    assert!(
        epoch.1,
        "restored database must match the backup plus the new fence"
    );

    // Old-epoch trials are read-only after restore, even for a NOT_INVOKED close.
    let late_after_restore = restored_store
        .submit(|conn| {
            benchmark::record_synthetic_fixture(conn, "trial_backup_none", &passed_outcome(), NOW)
        })
        .await
        .unwrap();
    assert!(
        matches!(late_after_restore, Err(BenchmarkError::Invalid(_))),
        "{late_after_restore:?}"
    );
    let close_after_restore = restored_store
        .submit(|conn| {
            benchmark::record_not_invoked_outcome(
                conn,
                "human",
                "trial_backup_none",
                "late close after restore",
                NOW,
            )
        })
        .await
        .unwrap();
    assert!(
        matches!(close_after_restore, Err(BenchmarkError::Invalid(_))),
        "{close_after_restore:?}"
    );
    let (status, unchanged) = call(
        &restored_router,
        "GET",
        "/api/v1/machine/benchmark-trials/trial_backup_none",
        Some("human"),
        None,
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(unchanged["status"], "planned");

    // SQLite triggers survived the restore: frozen/terminal rows stay read-only.
    let trigger_checks = restored_store
        .submit(|conn| -> rusqlite::Result<Vec<bool>> {
            let probes = [
                "UPDATE benchmark_trials SET status='completed' WHERE trial_id='trial_backup_approved_late'",
                "UPDATE benchmark_trials SET arm='none' WHERE trial_id='trial_backup_none'",
                "DELETE FROM benchmark_trials WHERE trial_id='trial_backup_none'",
                "UPDATE benchmark_cases SET content_sha256='tampered' WHERE case_id='bench_backup_1'",
                "UPDATE benchmark_human_reviews SET basis='tampered' WHERE review_id='review_backup_1'",
            ];
            let mut refused = Vec::new();
            for probe in probes {
                refused.push(conn.execute(probe, []).is_err());
            }
            Ok(refused)
        })
        .await
        .unwrap()
        .unwrap();
    assert_eq!(
        trigger_checks,
        vec![true; 5],
        "restored triggers must refuse every rewrite"
    );

    // A restored but unused grant is fenced: a new planned trial cannot rely on it.
    let (status, fenced) = call(
        &restored_router,
        "POST",
        "/api/v1/machine/benchmark-trials",
        Some("human"),
        Some(plan_body(
            &case_sha,
            "trial_restored_old_grant",
            "approved",
            3,
            "cold_restored_old_grant",
            Some(binding_keep),
        )),
    )
    .await;
    // The admission refusal is reported as an unprocessable binding, not a server error.
    assert_eq!(status, 422, "{fenced}");
    assert_eq!(fenced["code"], "AAK-BENCH-001");
    assert_eq!(fenced["written"], false);

    // Fresh explicit human authorization in the restored workspace is admitted.
    let new_grant_body = json!({
        "title": "New benchmark authorization after restore",
        "editor_json": {"type":"doc","content":[],"attrs":{"archeaxis_asset_context_grant":{
            "schema": asset_context_grant::SCHEMA,
            "asset": asset_snapshot,
            "purpose": PURPOSE,
            "consumer": "local-machine",
            "operations": ["answer"],
            "authorization_basis": "explicit new human authorization after restore",
            "expires_at": null,
            "state": "granted"
        }}}
    });
    let (status, new_grant) = call(
        &restored_router,
        "POST",
        "/api/v1/documents",
        Some("human"),
        Some(new_grant_body),
    )
    .await;
    assert_eq!(status, 201, "{new_grant}");
    let new_binding = json!({
        "grant": {
            "document_id": new_grant["document_id"].clone(),
            "version": new_grant["version"].clone(),
            "content_sha256": new_grant["content_sha256"].clone()
        },
        "asset": asset_snapshot
    });
    let (status, fresh_plan) = call(
        &restored_router,
        "POST",
        "/api/v1/machine/benchmark-trials",
        Some("human"),
        Some(plan_body(
            &case_sha,
            "trial_restored_new_grant",
            "approved",
            3,
            "cold_restored_new_grant",
            Some(new_binding),
        )),
    )
    .await;
    assert_eq!(status, 201, "{fresh_plan}");
    assert_eq!(fresh_plan["status"], "planned");
    assert_eq!(fresh_plan["plan"]["authorization_at_start"], "granted");
    assert!(
        fresh_plan["plan"]["epoch"].as_str().unwrap() != "initial",
        "a trial planned after restore freezes the new epoch"
    );
    let fresh_done = restored_store
        .submit(|conn| {
            benchmark::record_synthetic_fixture(
                conn,
                "trial_restored_new_grant",
                &passed_outcome(),
                NOW,
            )
        })
        .await
        .unwrap();
    let fresh_done = fresh_done.unwrap();
    assert_eq!(fresh_done["status"], "completed");
    assert_eq!(fresh_done["model_execution"], "SYNTHETIC_FIXTURE");
    assert_eq!(fresh_done["real_model_evaluation"], false);
}

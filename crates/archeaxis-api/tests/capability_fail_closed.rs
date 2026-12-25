//! B01: an unreadable capability record is unknown permission, not permission to run.
//!
//! These are real Core paths over the runtime router and a fresh on-disk workspace, with a
//! synthetic worker that records its own start. The worker file existing only after a spawn is
//! the execution evidence; the workspace tables are read back through the Core's own store.
//! No external model or network is involved.

use archeaxis_application::executor::Executor;
use archeaxis_domain::knowledge;
use axum::{Router, body::Body, http::Request};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use tower::ServiceExt;

fn python() -> PathBuf {
    std::env::var_os("ARCHEAXIS_PYTHON")
        .expect("ARCHEAXIS_PYTHON must name the declared interpreter")
        .into()
}

fn transport() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../services/python-workers/transport/text_ndjson.py")
}

async fn open(dir: &Path, extra: &[(&str, PathBuf)]) -> Executor {
    Executor::open_routes(
        &dir.join("db.sqlite"),
        &dir.join("staging"),
        &python(),
        &transport(),
        extra,
    )
    .await
    .unwrap()
}

/// Remove the capability record itself. Every read of it now fails like a broken workspace store.
async fn make_settings_unreadable(executor: &Executor) {
    executor
        .store()
        .submit_wait(|conn| conn.execute("DROP TABLE capability_settings", []))
        .await
        .unwrap()
        .unwrap();
}

async fn count(executor: &Executor, sql: &'static str) -> i64 {
    executor
        .store()
        .submit_wait(move |conn| conn.query_row(sql, [], |row| row.get::<_, i64>(0)))
        .await
        .unwrap()
        .unwrap()
}

async fn send(
    router: &Router,
    method: &str,
    path: &str,
    actor: Option<&str>,
    body: &str,
) -> (u16, Vec<u8>) {
    let mut builder = Request::builder()
        .method(method)
        .uri(path)
        .header("content-type", "application/json");
    if let Some(actor) = actor {
        builder = builder.header("x-archeaxis-actor", actor);
    }
    let response = router
        .clone()
        .oneshot(builder.body(Body::from(body.to_owned())).unwrap())
        .await
        .unwrap();
    let status = response.status().as_u16();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    (status, bytes.to_vec())
}

async fn send_json(
    router: &Router,
    method: &str,
    path: &str,
    actor: Option<&str>,
    body: &str,
) -> (u16, Value) {
    let (status, bytes) = send(router, method, path, actor, body).await;
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

/// An accepted knowledge item, one synthetic `machine.answer` worker, and the real router.
async fn machine_fixture() -> (tempfile::TempDir, Executor, Router, String) {
    let dir = tempfile::tempdir().unwrap();
    let worker = dir.path().join("answer.py");
    std::fs::write(
        &worker,
        r#"import json
from pathlib import Path
Path(__file__).with_suffix('.started').write_text('started')
print(json.dumps({'answer': 'SYNTHETIC_MUST_NOT_RUN', 'model': 'synthetic-model'}))
"#,
    )
    .unwrap();
    let executor = open(dir.path(), &[("machine.answer", worker)]).await;
    let knowledge_id = executor
        .store()
        .submit(|conn| {
            knowledge::create_knowledge(
                conn,
                "NOTE",
                "ArcheAxis Knowledge keeps its canonical store in SQLite, and only the Rust Core \
                 writes it.",
                "accepted",
                None,
                None,
                "human",
            )
        })
        .await
        .unwrap()
        .unwrap();
    let router = archeaxis_api::runtime::router(executor.clone());
    (dir, executor, router, knowledge_id)
}

/// Explicit current consent for one knowledge item, created through the real Document route.
async fn authorize(router: &Router, id: &str) -> Value {
    let purpose = "isolated fail-closed contract";
    let body = json!({"title":"Test authorization","editor_json":{
        "type":"doc","content":[],"attrs":{"archeaxis_context_grant":{
            "schema":"archeaxis.context-grant/v1","state":"granted","purpose":purpose,
            "consumer":"local-machine","knowledge_id":id,"operations":["answer","retest"],
            "authorization_basis":"synthetic test only","provenance":[],"expires_at":null
        }}
    }});
    let (status, doc) =
        send_json(router, "POST", "/api/v1/documents", None, &body.to_string()).await;
    assert_eq!(status, 201, "{doc}");
    json!({"document_id":doc["document_id"],"version":doc["version"],
        "content_sha256":doc["content_sha256"],"purpose":purpose})
}

fn machine_request(knowledge_id: &str, grant: &Value) -> String {
    json!({
        "knowledge_id": knowledge_id,
        "context_grant": grant,
        "question": "Synthetic fail-closed question",
        "max_tokens": 2048,
        "timeout_s": 120,
    })
    .to_string()
}

#[tokio::test]
async fn refusal_denies_when_capability_settings_cannot_be_read() {
    let dir = tempfile::tempdir().unwrap();
    let executor = open(dir.path(), &[]).await;
    // Baseline: an absent decision row means enabled, so no refusal.
    assert!(
        archeaxis_api::capabilities::refusal(&executor, "text.extract")
            .await
            .is_none()
    );
    make_settings_unreadable(&executor).await;

    let response = archeaxis_api::capabilities::refusal(&executor, "text.extract")
        .await
        .expect("unreadable settings must refuse rather than allow");
    assert_eq!(response.status().as_u16(), 503);
    let body: Value =
        serde_json::from_slice(&response.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(body["schema"], "archeaxis.capability-refusal/v1");
    assert_eq!(body["code"], "AAK-CAP-002");
    assert_eq!(body["capability"], "text.extract");
    assert_eq!(body["capability_state"], "UNKNOWN");
    assert_eq!(body["retryable"], true);
    let message = body["message"].as_str().unwrap();
    assert!(
        message.contains("text.extract") && message.contains("could not be read"),
        "{message}"
    );
    // The receipt names the state, never the underlying store error text.
    assert!(
        !message.contains("no such table") && !message.contains("sqlite"),
        "{message}"
    );

    // A recorded disable is still the existing conflict, not this unavailable receipt.
    let dir = tempfile::tempdir().unwrap();
    let executor = open(dir.path(), &[]).await;
    executor
        .store()
        .submit_wait(|conn| {
            archeaxis_store_sqlite::capability_settings::set_enabled(conn, "text.extract", false)
        })
        .await
        .unwrap()
        .unwrap();
    let response = archeaxis_api::capabilities::refusal(&executor, "text.extract")
        .await
        .expect("a recorded disable must refuse");
    assert_eq!(response.status().as_u16(), 409);
    let text = String::from_utf8_lossy(&response.into_body().collect().await.unwrap().to_bytes())
        .to_string();
    assert!(
        text.contains("capability text.extract is disabled in this workspace"),
        "{text}"
    );
}

#[test]
fn capability_record_never_claims_enabled_when_unreadable() {
    let python = python();
    let worker = python.clone();
    let readable = archeaxis_api::capabilities::capability_record(
        "text.extract",
        &worker,
        false,
        &python,
        &HashSet::new(),
        true,
        &worker,
        None,
    );
    assert_eq!(readable["enabled"], true);
    assert_eq!(readable["enabled_known"], true);
    assert!(
        readable["enabled_basis"]
            .as_str()
            .unwrap()
            .contains("absent record means enabled"),
        "{readable}"
    );

    let unknown = archeaxis_api::capabilities::capability_record(
        "text.extract",
        &worker,
        false,
        &python,
        &HashSet::new(),
        false,
        &worker,
        None,
    );
    assert_eq!(unknown["enabled"], false, "{unknown}");
    assert_eq!(unknown["enabled_known"], false, "{unknown}");
    let basis = unknown["enabled_basis"].as_str().unwrap();
    assert!(
        basis.contains("UNKNOWN") && basis.contains("could not be read"),
        "{basis}"
    );
}

#[tokio::test]
async fn capability_read_reports_unknown_instead_of_enabled_when_settings_unreadable() {
    let dir = tempfile::tempdir().unwrap();
    let executor = open(dir.path(), &[]).await;
    let router = archeaxis_api::runtime::router(executor.clone());
    make_settings_unreadable(&executor).await;

    let (status, body) = send_json(
        &router,
        "GET",
        "/api/v1/capabilities/text.extract",
        None,
        "",
    )
    .await;
    assert_eq!(status, 200, "{body}");
    let record = &body["capability"];
    assert_eq!(record["enabled"], false, "{record}");
    assert_eq!(record["enabled_known"], false, "{record}");
    assert!(
        record["enabled_basis"]
            .as_str()
            .unwrap()
            .contains("UNKNOWN"),
        "{record}"
    );

    // The whole listing also fails closed while the settings table is unreadable: the template
    // projection reads the same table and answers 503 instead of publishing a partial registry.
    let (status, bytes) = send(&router, "GET", "/api/v1/capabilities", None, "").await;
    assert_eq!(status, 503, "{}", String::from_utf8_lossy(&bytes));
}

/// The listing still counts every recorded disable, including the bundled template record whose
/// shape predates `enabled_known` and therefore has no such field.
#[tokio::test]
async fn capability_list_counts_recorded_disables_with_and_without_enabled_known() {
    let dir = tempfile::tempdir().unwrap();
    let executor = open(dir.path(), &[]).await;
    let router = archeaxis_api::runtime::router(executor.clone());
    executor
        .store()
        .submit_wait(|conn| {
            archeaxis_store_sqlite::capability_settings::set_enabled(conn, "text.extract", false)?;
            archeaxis_store_sqlite::capability_settings::set_enabled(conn, "template.T3", false)
        })
        .await
        .unwrap()
        .unwrap();

    let (status, body) = send_json(&router, "GET", "/api/v1/capabilities", None, "").await;
    assert_eq!(status, 200, "{body}");
    assert_eq!(body["enabled_known"], true, "{body}");
    assert_eq!(body["disabled"], 2, "{body}");
    let rows = body["capabilities"].as_array().unwrap();
    let text = rows
        .iter()
        .find(|row| row["capability"] == "text.extract")
        .unwrap_or_else(|| panic!("text.extract missing: {body}"));
    assert_eq!(text["enabled"], false);
    assert_eq!(text["enabled_known"], true);
    let template = rows
        .iter()
        .find(|row| row["capability"] == "template.T3")
        .unwrap_or_else(|| panic!("template.T3 missing: {body}"));
    assert_eq!(
        template["enabled"], false,
        "bundled template record must keep its recorded disable: {template}"
    );
}

#[tokio::test]
async fn unreadable_settings_deny_machine_answer_before_worker_or_execution_record() {
    let (dir, executor, router, knowledge_id) = machine_fixture().await;
    let grant = authorize(&router, &knowledge_id).await;
    make_settings_unreadable(&executor).await;

    let (status, body) = send_json(
        &router,
        "POST",
        "/api/v1/machine/answers",
        None,
        &machine_request(&knowledge_id, &grant),
    )
    .await;
    assert_eq!(status, 503, "{body}");
    assert_eq!(body["code"], "AAK-CAP-002", "{body}");
    assert_eq!(body["capability"], "machine.answer", "{body}");
    assert_eq!(body["capability_state"], "UNKNOWN", "{body}");
    assert_eq!(body["retryable"], true, "{body}");

    assert!(
        !dir.path().join("answer.started").exists(),
        "the answer worker must not start when permission is unknown"
    );
    assert_eq!(
        count(
            &executor,
            "SELECT count(*) FROM workspace_meta WHERE key LIKE 'machine_execution_claim_%'"
        )
        .await,
        0,
        "an unknown permission must not leave an execution claim behind"
    );
    assert_eq!(
        count(&executor, "SELECT count(*) FROM machine_tasks").await,
        0,
        "an unknown permission must not write a machine task receipt"
    );
}

/// Job admission re-reads the capability inside its claim transaction. With the record
/// unreadable, the HTTP pre-check answers 503 before the executor is even asked to start, so no
/// attempt row or staging entry exists for the job.
#[tokio::test]
async fn unreadable_settings_deny_job_execution_before_attempt_or_worker() {
    let dir = tempfile::tempdir().unwrap();
    let executor = open(dir.path(), &[]).await;
    executor
        .store()
        .submit(|conn| {
            let id = match archeaxis_domain::source::import_source(
                conn,
                b"alpha beta gamma\n",
                "n.txt",
                None,
            )
            .unwrap()
            {
                archeaxis_domain::source::ImportOutcome::Imported { source_id, .. } => source_id,
                _ => unreachable!(),
            };
            archeaxis_application::jobs::enqueue(conn, "job", "text", &id).unwrap();
        })
        .await
        .unwrap();
    let router = archeaxis_api::runtime::router(executor.clone());
    make_settings_unreadable(&executor).await;

    let response = router
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/jobs/job/executions")
                .header("content-type", "application/json")
                .header("idempotency-key", "key-job")
                .body(Body::from(r#"{"deadline_ms":60000}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status().as_u16();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let body: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    assert_eq!(status, 503, "{body}");
    // B01 R2: a settings read failure at claim time is an explicit capability refusal, not a
    // generic worker error and not a 409 job-state conflict.
    assert_eq!(body["schema"], "archeaxis.capability-refusal/v1", "{body}");
    assert_eq!(body["code"], "AAK-CAP-002", "{body}");
    assert_eq!(body["capability"], "text.extract", "{body}");
    assert_eq!(body["capability_state"], "UNKNOWN", "{body}");
    assert_eq!(body["retryable"], true, "{body}");
    assert_eq!(
        count(
            &executor,
            "SELECT count(*) FROM job_attempts WHERE job_id='job'"
        )
        .await,
        0,
        "an unknown permission must not create a job attempt"
    );
    assert_eq!(
        std::fs::read_dir(dir.path().join("staging"))
            .unwrap()
            .count(),
        0,
        "an unknown permission must not stage job input"
    );
}

#[tokio::test]
async fn disabled_machine_answer_is_still_a_conflict_without_worker_or_record() {
    let (dir, executor, router, knowledge_id) = machine_fixture().await;
    let grant = authorize(&router, &knowledge_id).await;
    executor
        .store()
        .submit_wait(|conn| {
            archeaxis_store_sqlite::capability_settings::set_enabled(conn, "machine.answer", false)
        })
        .await
        .unwrap()
        .unwrap();

    let (status, bytes) = send(
        &router,
        "POST",
        "/api/v1/machine/answers",
        None,
        &machine_request(&knowledge_id, &grant),
    )
    .await;
    let text = String::from_utf8_lossy(&bytes);
    assert_eq!(status, 409, "{text}");
    assert!(
        text.contains("capability machine.answer is disabled in this workspace"),
        "{text}"
    );
    assert!(!dir.path().join("answer.started").exists());
    assert_eq!(
        count(
            &executor,
            "SELECT count(*) FROM workspace_meta WHERE key LIKE 'machine_execution_claim_%'"
        )
        .await,
        0
    );
}

#[tokio::test]
async fn unreadable_settings_deny_course_general_before_worker_spawn() {
    let dir = tempfile::tempdir().unwrap();
    let worker = dir.path().join("course_worker.py");
    std::fs::write(
        &worker,
        r#"import json
from pathlib import Path
Path(__file__).with_suffix('.started').write_text('started')
print(json.dumps({'document': {'status': 'VALIDATED', 'derived_only': True, 'human_review_required': True, 'canonical_bindings_verified': False}}))
"#,
    )
    .unwrap();
    let executor = open(dir.path(), &[("course.general", worker)]).await;
    let router = archeaxis_api::runtime::router(executor.clone());
    make_settings_unreadable(&executor).await;

    let body = json!({"manifest": {}, "bindings": [{"component_id":"x","knowledge_id":"x","knowledge_version":"x","source_id":"x","source_revision":"x"}]});
    let (status, value) = send_json(
        &router,
        "POST",
        "/api/v1/courses",
        Some("human"),
        &body.to_string(),
    )
    .await;
    assert_eq!(status, 503, "{value}");
    assert_eq!(value["code"], "AAK-CAP-002", "{value}");
    assert_eq!(value["capability"], "course.general", "{value}");
    assert_eq!(value["capability_state"], "UNKNOWN", "{value}");
    assert_eq!(value["retryable"], true, "{value}");
    assert!(
        !dir.path().join("course_worker.started").exists(),
        "the course worker must not start when permission is unknown"
    );
    assert_eq!(
        count(&executor, "SELECT count(*) FROM general_courses").await,
        0
    );
}

#[tokio::test]
async fn disabled_course_general_is_still_a_conflict_without_worker_spawn() {
    let dir = tempfile::tempdir().unwrap();
    let worker = dir.path().join("course_worker.py");
    std::fs::write(
        &worker,
        r#"from pathlib import Path
Path(__file__).with_suffix('.started').write_text('started')
print('{}')
"#,
    )
    .unwrap();
    let executor = open(dir.path(), &[("course.general", worker)]).await;
    let router = archeaxis_api::runtime::router(executor.clone());
    executor
        .store()
        .submit_wait(|conn| {
            archeaxis_store_sqlite::capability_settings::set_enabled(conn, "course.general", false)
        })
        .await
        .unwrap()
        .unwrap();

    let body = json!({"manifest": {}, "bindings": [{"component_id":"x","knowledge_id":"x","knowledge_version":"x","source_id":"x","source_revision":"x"}]});
    let (status, bytes) = send(
        &router,
        "POST",
        "/api/v1/courses",
        Some("human"),
        &body.to_string(),
    )
    .await;
    let text = String::from_utf8_lossy(&bytes);
    assert_eq!(status, 409, "{text}");
    assert!(
        text.contains("capability course.general is disabled in this workspace"),
        "{text}"
    );
    assert!(!dir.path().join("course_worker.started").exists());
    assert_eq!(
        count(&executor, "SELECT count(*) FROM general_courses").await,
        0
    );
}

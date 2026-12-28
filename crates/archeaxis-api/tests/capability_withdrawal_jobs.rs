//! B01: disabling a capability withdraws a running ordinary job and settings read failures at
//! claim time are a 503 capability refusal, never a 409 state conflict.
//!
//! The worker is a synthetic wrapper around the repository's canonical text transport: one job
//! completes normally and another stalls after handshake until the Core cancels it. No model,
//! network or real data is involved.

use archeaxis_application::executor::Executor;
use archeaxis_domain::source::{self, ImportOutcome};
use axum::{Router, body::Body, http::Request};
use http_body_util::BodyExt;
use serde_json::Value;
use std::{
    path::{Path, PathBuf},
    time::{Duration, Instant},
};
use tower::ServiceExt;

async fn call(router: &Router, method: &str, path: &str, key: &str, body: &str) -> (u16, Value) {
    let mut builder = Request::builder()
        .method(method)
        .uri(path)
        .header("content-type", "application/json");
    if !key.is_empty() {
        builder = builder.header("idempotency-key", key);
    }
    let response = router
        .clone()
        .oneshot(builder.body(Body::from(body.to_owned())).unwrap())
        .await
        .unwrap();
    let status = response.status().as_u16();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

fn canonical_transport() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../services/python-workers/transport/text_ndjson.py")
}

async fn open(dir: &Path, worker: &Path) -> Executor {
    Executor::open(
        &dir.join("db.sqlite"),
        &dir.join("staging"),
        &PathBuf::from(std::env::var_os("ARCHEAXIS_PYTHON").unwrap()),
        worker,
    )
    .await
    .unwrap()
}

async fn open_with_pdf_route(dir: &Path, worker: &Path) -> Executor {
    Executor::open_routes(
        &dir.join("db.sqlite"),
        &dir.join("staging"),
        &PathBuf::from(std::env::var_os("ARCHEAXIS_PYTHON").unwrap()),
        worker,
        &[("pdf.extract", canonical_transport())],
    )
    .await
    .unwrap()
}

async fn enqueue(executor: &Executor, ids: &[&str]) {
    let ids: Vec<String> = ids.iter().map(|id| id.to_string()).collect();
    executor
        .store()
        .submit(move |conn| {
            let source = match source::import_source(
                conn,
                b"owned checkpoint synthetic input",
                "fixture.txt",
                None,
            )
            .unwrap()
            {
                ImportOutcome::Imported { source_id, .. } => source_id,
                _ => unreachable!(),
            };
            for id in ids {
                archeaxis_application::jobs::enqueue(conn, &id, "text", &source).unwrap();
            }
        })
        .await
        .unwrap();
}

/// Wraps the canonical text worker: job "old" behaves normally; job "slow" records that it
/// started and then stalls until the Core cancels and reaps it.
fn slow_wrapper(dir: &Path) -> PathBuf {
    let script = dir.join("mixed_owned_worker.py");
    let transport = serde_json::to_string(&canonical_transport().to_string_lossy()).unwrap();
    let ready = serde_json::to_string(&dir.join("worker.ready").to_string_lossy()).unwrap();
    let calls = serde_json::to_string(&dir.join("worker.calls").to_string_lossy()).unwrap();
    let phase = serde_json::to_string(&dir.join("worker.phase").to_string_lossy()).unwrap();
    std::fs::write(
        &script,
        format!(
            "import importlib.util,time\nfrom pathlib import Path\np={transport}\nready=Path({ready})\ncalls=Path({calls})\nphase=Path({phase})\ndef observe(label):\n    try:\n        phase.write_text(label)\n    except OSError:\n        pass\nobserve('wrapper_enter')\ns=importlib.util.spec_from_file_location('canonical_text',p)\nm=importlib.util.module_from_spec(s)\ns.loader.exec_module(m)\nobserve('module_loaded')\noriginal=m.execute\ndef controlled(request,*args,**kwargs):\n    observe('execute_slow' if request.get('job_id')=='slow' else 'execute_old')\n    calls.write_text(str(int(calls.read_text())+1) if calls.exists() else '1')\n    if request.get('job_id')=='slow':\n        ready.write_text('ready')\n        time.sleep(30)\n    result=original(request,*args,**kwargs)\n    observe('execute_returned')\n    return result\nm.execute=controlled\nraise SystemExit(m.main())\n"
        ),
    )
    .unwrap();
    script
}

// These diagnostics are allow-listed literals from this synthetic fixture. Never dump
// the API payload, paths, worker stderr, source text or arbitrary error messages.
fn diagnostic_phase(path: Option<&Path>) -> &'static str {
    match path
        .and_then(|p| std::fs::read_to_string(p).ok())
        .as_deref()
    {
        Some("wrapper_enter") => "wrapper_enter",
        Some("module_loaded") => "module_loaded",
        Some("execute_old") => "execute_old",
        Some("execute_slow") => "execute_slow",
        Some("execute_returned") => "execute_returned",
        _ => "not_observed",
    }
}

fn diagnostic_state(value: &Value) -> &'static str {
    match value.as_str() {
        Some("queued") => "queued",
        Some("running") => "running",
        Some("succeeded") => "succeeded",
        Some("failed") => "failed",
        Some("cancelled") => "cancelled",
        Some("rejected") => "rejected",
        _ => "unknown",
    }
}

fn diagnostic_attempts(value: &Value) -> Vec<&'static str> {
    value["attempts"]
        .as_array()
        .map(|rows| {
            rows.iter()
                .take(8)
                .map(|r| diagnostic_state(&r["state"]))
                .collect()
        })
        .unwrap_or_default()
}

async fn wait_ready(router: &Router, path: &Path) {
    let start = Instant::now();
    let outcome = tokio::time::timeout(Duration::from_secs(8), async {
        while !path.exists() {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await;
    if outcome.is_err() {
        // Observe the failed boundary before diagnostic reads: a late marker is not a pass.
        let elapsed_ms = start.elapsed().as_millis();
        let phase = diagnostic_phase(Some(&path.with_file_name("worker.phase")));
        let ready_at_diagnostic = path.exists();
        // The separate, bounded status query runs only after failure and cannot qualify it.
        let status = tokio::time::timeout(
            Duration::from_millis(500),
            call(router, "GET", "/api/v1/jobs/slow/execution-status", "", ""),
        )
        .await;
        if let Ok((code, value)) = status {
            eprintln!(
                "withdrawal fixture ready timeout: elapsed_ms={elapsed_ms}, phase={phase}, ready_at_diagnostic={ready_at_diagnostic}, http={code}, state={}, attempts={:?}",
                diagnostic_state(&value["state"]),
                diagnostic_attempts(&value)
            );
        } else {
            eprintln!(
                "withdrawal fixture ready timeout: elapsed_ms={elapsed_ms}, phase={phase}, ready_at_diagnostic={ready_at_diagnostic}, status=not_observed"
            );
        }
    }
    outcome.expect("the slow worker did not start");
}

async fn wait_terminal(router: &Router, job: &str, request: &str, phase: Option<&Path>) -> Value {
    let start = Instant::now();
    let mut polls = 0u64;
    let mut last = Value::Null;
    let outcome = tokio::time::timeout(Duration::from_secs(8), async {
        loop {
            let (code, value) = call(
                router,
                "GET",
                &format!("/api/v1/jobs/{job}/execution-status"),
                "",
                "",
            )
            .await;
            assert_eq!(code, 200, "{value}");
            assert_eq!(value["job_id"], job);
            assert_eq!(value["request_id"], request);
            polls += 1;
            last = value.clone();
            if ["succeeded", "failed", "cancelled", "rejected"]
                .contains(&value["state"].as_str().unwrap_or(""))
            {
                return value;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await;
    if outcome.is_err() {
        eprintln!(
            "withdrawal fixture terminal timeout: job={job}, elapsed_ms={}, polls={polls}, phase={}, state={}, attempts={:?}",
            start.elapsed().as_millis(),
            diagnostic_phase(phase),
            diagnostic_state(&last["state"]),
            diagnostic_attempts(&last)
        );
    }
    outcome.expect("job did not reach a terminal state")
}

fn count(conn: &rusqlite::Connection, sql: &str) -> i64 {
    conn.query_row(sql, [], |r| r.get(0)).unwrap()
}

#[tokio::test]
async fn disable_cancels_running_job_before_return_and_keeps_history_readable() {
    let dir = tempfile::tempdir().unwrap();
    let worker = slow_wrapper(dir.path());
    let executor = open(dir.path(), &worker).await;
    enqueue(&executor, &["old", "slow"]).await;
    let router = archeaxis_api::runtime::router(executor.clone());

    // One completed job establishes history that revocation must not erase.
    let (status, accepted) = call(
        &router,
        "POST",
        "/api/v1/jobs/old/executions",
        "old-run",
        r#"{"deadline_ms":60000}"#,
    )
    .await;
    assert_eq!(status, 202, "{accepted}");
    let old_done = wait_terminal(
        &router,
        "old",
        "old-run",
        Some(&dir.path().join("worker.phase")),
    )
    .await;
    assert_eq!(old_done["state"], "succeeded", "{old_done}");
    let (code, old_output) = call(&router, "GET", "/api/v1/jobs/old/outputs/text", "", "").await;
    assert_eq!(code, 200, "{old_output}");
    let old_text = old_output["content"].clone();
    assert_eq!(old_text, "owned checkpoint synthetic input");

    let (status, accepted) = call(
        &router,
        "POST",
        "/api/v1/jobs/slow/executions",
        "slow-run",
        r#"{"deadline_ms":300000}"#,
    )
    .await;
    assert_eq!(status, 202, "{accepted}");
    wait_ready(&router, &dir.path().join("worker.ready")).await;

    // Human disable must cancel the running job and only return once the terminal state is read.
    let (status, decision) = call(
        &router,
        "PUT",
        "/api/v1/capabilities/text.extract/enabled",
        "",
        r#"{"enabled":false}"#,
    )
    .await;
    assert_eq!(status, 200, "{decision}");
    assert_eq!(decision["capability"]["enabled"], false, "{decision}");

    let (code, cancelled) =
        call(&router, "GET", "/api/v1/jobs/slow/execution-status", "", "").await;
    assert_eq!(code, 200, "{cancelled}");
    assert_eq!(
        cancelled["state"], "cancelled",
        "disable must leave the running job terminal before the PUT returns: {cancelled}"
    );
    assert_eq!(
        cancelled["attempts"][0]["state"], "cancelled",
        "{cancelled}"
    );
    let attempt_error = cancelled["attempts"][0]["error"].as_str().unwrap_or("");
    assert!(
        attempt_error.contains("cancelled"),
        "the terminal reason must be readable: {cancelled}"
    );
    let (code, missing) = call(&router, "GET", "/api/v1/jobs/slow/outputs/text", "", "").await;
    assert_eq!(code, 404, "a cancelled job must have no output: {missing}");

    let conn = rusqlite::Connection::open(dir.path().join("db.sqlite")).unwrap();
    assert_eq!(
        count(
            &conn,
            "SELECT count(*) FROM job_outputs WHERE job_id='slow'"
        ),
        0
    );
    assert_eq!(
        count(
            &conn,
            "SELECT count(*) FROM job_attempts WHERE job_id='slow' AND state='cancelled'"
        ),
        1
    );
    assert_eq!(
        count(
            &conn,
            "SELECT count(*) FROM job_attempts WHERE job_id='old' AND state='succeeded'"
        ),
        1
    );
    assert_eq!(
        count(&conn, "SELECT count(*) FROM transforms"),
        1,
        "only the completed job may have published a transform"
    );
    assert_eq!(
        std::fs::read_dir(dir.path().join("staging"))
            .unwrap()
            .count(),
        0,
        "the cancelled worker's staging directory must be gone"
    );

    // History stays readable after revocation.
    let (code, old_again) = call(&router, "GET", "/api/v1/jobs/old/outputs/text", "", "").await;
    assert_eq!(code, 200, "{old_again}");
    assert_eq!(old_again["content"], old_text);
    let (code, old_status) = call(&router, "GET", "/api/v1/jobs/old", "", "").await;
    assert_eq!(code, 200, "{old_status}");
    assert_eq!(old_status["state"], "succeeded", "{old_status}");

    // Re-enable must not revive the withdrawn execution or rerun the cancelled request.
    let (status, decision) = call(
        &router,
        "PUT",
        "/api/v1/capabilities/text.extract/enabled",
        "",
        r#"{"enabled":true}"#,
    )
    .await;
    assert_eq!(status, 200, "{decision}");
    let (status, replay) = call(
        &router,
        "POST",
        "/api/v1/jobs/slow/executions",
        "slow-run",
        r#"{"deadline_ms":300000}"#,
    )
    .await;
    assert_eq!(status, 202, "{replay}");
    assert_eq!(replay["replayed"], true, "{replay}");
    assert_eq!(replay["state"], "cancelled", "{replay}");
    assert_eq!(
        std::fs::read_to_string(dir.path().join("worker.calls")).unwrap(),
        "2",
        "the cancelled job must never be invoked again"
    );
    assert_eq!(
        count(
            &conn,
            "SELECT count(*) FROM job_attempts WHERE job_id='slow'"
        ),
        1
    );
}

#[tokio::test]
async fn unreadable_capability_settings_returns_503_at_claim_with_zero_attempt_and_staging() {
    let dir = tempfile::tempdir().unwrap();
    let executor = open(dir.path(), &canonical_transport()).await;
    enqueue(&executor, &["job"]).await;
    let router = archeaxis_api::runtime::router(executor.clone());

    // The capability record cannot be read at claim time. This must be an explicit 503
    // settings-unavailable refusal, not a 409 job-state conflict, and it must leave nothing behind.
    executor
        .store()
        .submit_wait(|conn| {
            conn.execute(
                "ALTER TABLE capability_settings RENAME TO capability_settings_unavailable",
                [],
            )
        })
        .await
        .unwrap()
        .unwrap();

    let (status, refusal) = call(
        &router,
        "POST",
        "/api/v1/jobs/job/executions",
        "race-key",
        r#"{"deadline_ms":60000}"#,
    )
    .await;
    assert_eq!(status, 503, "{refusal}");
    assert_eq!(
        refusal["schema"], "archeaxis.capability-refusal/v1",
        "{refusal}"
    );
    assert_eq!(refusal["code"], "AAK-CAP-002", "{refusal}");
    assert_eq!(refusal["capability"], "text.extract", "{refusal}");
    assert_eq!(refusal["capability_state"], "UNKNOWN", "{refusal}");
    assert_eq!(refusal["retryable"], true, "{refusal}");
    let conn = rusqlite::Connection::open(dir.path().join("db.sqlite")).unwrap();
    assert_eq!(
        count(
            &conn,
            "SELECT count(*) FROM job_attempts WHERE job_id='job'"
        ),
        0,
        "no attempt may be created when capability settings cannot be read"
    );
    assert_eq!(
        std::fs::read_dir(dir.path().join("staging"))
            .unwrap()
            .count(),
        0,
        "no staging entry may exist after the refusal"
    );
    let state: String = conn
        .query_row("SELECT state FROM jobs WHERE job_id='job'", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(state, "queued", "the job must remain unstarted");

    // Once the record is readable again the same request identity can be claimed normally.
    executor
        .store()
        .submit_wait(|conn| {
            conn.execute(
                "ALTER TABLE capability_settings_unavailable RENAME TO capability_settings",
                [],
            )
        })
        .await
        .unwrap()
        .unwrap();
    let (status, accepted) = call(
        &router,
        "POST",
        "/api/v1/jobs/job/executions",
        "race-key",
        r#"{"deadline_ms":60000}"#,
    )
    .await;
    assert_eq!(status, 202, "{accepted}");
    let done = wait_terminal(&router, "job", "race-key", None).await;
    assert_eq!(done["state"], "succeeded", "{done}");
    assert_eq!(
        count(
            &conn,
            "SELECT count(*) FROM job_attempts WHERE job_id='job'"
        ),
        1
    );
}

#[tokio::test]
async fn disabling_one_capability_does_not_cancel_a_job_of_another_capability() {
    let dir = tempfile::tempdir().unwrap();
    let worker = slow_wrapper(dir.path());
    let executor = open_with_pdf_route(dir.path(), &worker).await;
    enqueue(&executor, &["slow"]).await;
    let router = archeaxis_api::runtime::router(executor.clone());

    let (status, accepted) = call(
        &router,
        "POST",
        "/api/v1/jobs/slow/executions",
        "slow-run",
        r#"{"deadline_ms":300000}"#,
    )
    .await;
    assert_eq!(status, 202, "{accepted}");
    wait_ready(&router, &dir.path().join("worker.ready")).await;

    // pdf.extract is a different capability; disabling it must not touch the running text job.
    let (status, other) = call(
        &router,
        "PUT",
        "/api/v1/capabilities/pdf.extract/enabled",
        "",
        r#"{"enabled":false}"#,
    )
    .await;
    assert_eq!(status, 200, "{other}");
    let (code, still_running) =
        call(&router, "GET", "/api/v1/jobs/slow/execution-status", "", "").await;
    assert_eq!(code, 200, "{still_running}");
    assert_eq!(
        still_running["state"], "running",
        "another capability's disable must not cancel this job: {still_running}"
    );

    // Clean up by disabling the job's own capability; the PUT waits for terminal state.
    let (status, own) = call(
        &router,
        "PUT",
        "/api/v1/capabilities/text.extract/enabled",
        "",
        r#"{"enabled":false}"#,
    )
    .await;
    assert_eq!(status, 200, "{own}");
    let (_, cancelled) = call(&router, "GET", "/api/v1/jobs/slow/execution-status", "", "").await;
    assert_eq!(cancelled["state"], "cancelled", "{cancelled}");
}

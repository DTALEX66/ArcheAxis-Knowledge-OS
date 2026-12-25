//! B04 HTTP projection for frozen unseen-task benchmark cases and trials.
//!
//! This projection only freezes and reads records. It never invokes a worker or
//! model and deliberately exposes no outcome-writing route: the real model call
//! and the late-result writer stay NOT_INVOKED / NOT_IMPLEMENTED until the owned
//! Core model worker path exists. A machine actor may read; only a trusted human
//! actor may create a case or plan a trial. No request here can author a grant,
//! change a grant or adopt an asset; those remain separate human document actions
//! and the benchmark admission only consumes their current state.
use super::Runtime;
use archeaxis_domain::benchmark::{self, BenchmarkCase, BenchmarkError, TrialPlanRequest};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use serde_json::json;

const PAGE_LIMIT: usize = 50;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct CasePage {
    cursor: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct TrialPage {
    case_id: Option<String>,
    cursor: Option<String>,
}

fn now_seconds() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(u64::MAX)
}

fn human(headers: &HeaderMap) -> bool {
    crate::request_actor(headers) == Ok("human")
}

fn forbidden(message: &'static str) -> Response {
    (
        StatusCode::FORBIDDEN,
        Json(json!({"code":"AAK-BENCH-004","message":message,"written":false})),
    )
        .into_response()
}

fn unavailable() -> Response {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(json!({
            "code":"AAK-BENCH-006",
            "message":"single-writer store unavailable; no benchmark write was made",
            "written":false
        })),
    )
        .into_response()
}

fn failure(error: BenchmarkError) -> Response {
    match error {
        BenchmarkError::Invalid(message) => (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({"code":"AAK-BENCH-001","message":message,"written":false})),
        )
            .into_response(),
        BenchmarkError::NotFound => (
            StatusCode::NOT_FOUND,
            Json(json!({
                "code":"AAK-BENCH-002",
                "message":"benchmark case or trial not found",
                "written":false
            })),
        )
            .into_response(),
        BenchmarkError::Conflict(message) => (
            StatusCode::CONFLICT,
            Json(json!({"code":"AAK-BENCH-003","message":message,"written":false})),
        )
            .into_response(),
        BenchmarkError::Forbidden(message) => forbidden(message),
        BenchmarkError::Sql(error) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"code":"AAK-BENCH-005","message":error.to_string(),"written":false})),
        )
            .into_response(),
        // Grant admission and pinned references surface their refusals through the
        // document domain (`Document(Invalid)` for a stale/revoked/expired/fenced
        // binding, `NotFound` for a missing grant or pin). Map them onto the same
        // benchmark vocabulary so a binding refusal is a 422/404, not a generic
        // document 400 or a 500.
        BenchmarkError::Document(archeaxis_domain::document::Error::Invalid(message)) => (
            StatusCode::UNPROCESSABLE_ENTITY,
            Json(json!({"code":"AAK-BENCH-001","message":message,"written":false})),
        )
            .into_response(),
        BenchmarkError::Document(archeaxis_domain::document::Error::NotFound) => (
            StatusCode::NOT_FOUND,
            Json(json!({
                "code":"AAK-BENCH-002",
                "message":"benchmark case, trial, grant or pinned reference not found",
                "written":false
            })),
        )
            .into_response(),
        BenchmarkError::Document(archeaxis_domain::document::Error::Conflict(_)) => (
            StatusCode::CONFLICT,
            Json(json!({
                "code":"AAK-BENCH-003",
                "message":"referenced document version changed; no benchmark write was made",
                "written":false
            })),
        )
            .into_response(),
        BenchmarkError::Document(archeaxis_domain::document::Error::Sql(error)) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({"code":"AAK-BENCH-005","message":error.to_string(),"written":false})),
        )
            .into_response(),
    }
}

/// `POST /api/v1/machine/benchmark-cases` — freeze one unseen benchmark case.
/// Replaying the identical body is idempotent (`duplicate: true`); conflicts and
/// invalid pins/references/seen prompts are refused before any write.
pub(super) async fn create_case(
    State(runtime): State<Runtime>,
    headers: HeaderMap,
    Json(body): Json<BenchmarkCase>,
) -> Response {
    if !human(&headers) {
        return forbidden("benchmark case creation requires a trusted human actor");
    }
    let result = runtime
        .executor
        .store()
        .submit(move |conn| benchmark::create_case(conn, "human", &body))
        .await;
    match result {
        Ok(Ok(value)) => (StatusCode::CREATED, Json(value)).into_response(),
        Ok(Err(error)) => failure(error),
        Err(_) => unavailable(),
    }
}

pub(super) async fn list_cases(
    State(runtime): State<Runtime>,
    Query(query): Query<CasePage>,
) -> Response {
    let result = runtime
        .executor
        .store()
        .submit(move |conn| benchmark::list_cases(conn, query.cursor.as_deref(), PAGE_LIMIT))
        .await;
    match result {
        Ok(Ok(value)) => Json(value).into_response(),
        Ok(Err(error)) => failure(error),
        Err(_) => unavailable(),
    }
}

pub(super) async fn read_case(
    State(runtime): State<Runtime>,
    Path(case_id): Path<String>,
) -> Response {
    let result = runtime
        .executor
        .store()
        .submit(move |conn| benchmark::read_case(conn, &case_id))
        .await;
    match result {
        Ok(Ok(value)) => Json(value).into_response(),
        Ok(Err(error)) => failure(error),
        Err(_) => unavailable(),
    }
}

/// `POST /api/v1/machine/benchmark-trials` — freeze one cold-start trial plan.
/// No model is called: the new trial is `planned` + `NOT_INVOKED`. Approved /
/// updated bindings must pass the existing asset grant admission right now;
/// withdrawn bindings must be currently revoked and unable to produce a packet.
pub(super) async fn plan_trial(
    State(runtime): State<Runtime>,
    headers: HeaderMap,
    Json(body): Json<TrialPlanRequest>,
) -> Response {
    if !human(&headers) {
        return forbidden("benchmark trial planning requires a trusted human actor");
    }
    let now = now_seconds();
    let result = runtime
        .executor
        .store()
        .submit(move |conn| benchmark::plan_trial(conn, "human", &body, now))
        .await;
    match result {
        Ok(Ok(value)) => (StatusCode::CREATED, Json(value)).into_response(),
        Ok(Err(error)) => failure(error),
        Err(_) => unavailable(),
    }
}

pub(super) async fn list_trials(
    State(runtime): State<Runtime>,
    Query(query): Query<TrialPage>,
) -> Response {
    let result = runtime
        .executor
        .store()
        .submit(move |conn| {
            benchmark::list_trials(
                conn,
                query.case_id.as_deref(),
                query.cursor.as_deref(),
                PAGE_LIMIT,
            )
        })
        .await;
    match result {
        Ok(Ok(value)) => Json(value).into_response(),
        Ok(Err(error)) => failure(error),
        Err(_) => unavailable(),
    }
}

pub(super) async fn read_trial(
    State(runtime): State<Runtime>,
    Path(trial_id): Path<String>,
) -> Response {
    let result = runtime
        .executor
        .store()
        .submit(move |conn| benchmark::read_trial(conn, &trial_id))
        .await;
    match result {
        Ok(Ok(value)) => Json(value).into_response(),
        Ok(Err(error)) => failure(error),
        Err(_) => unavailable(),
    }
}

//! HTTP projection for F09 harmless reproducible experiment records.
//!
//! Four projection-only routes mounted on the workspace router; no worker, model,
//! network or external solver is started. Every route requires a trusted human
//! actor (`x-archeaxis-actor: human`, which the launch middleware sets for a human
//! session); machine/Observer requests are refused before touching the store.
//!
//! * `POST /api/v1/research/experiments` freezes one experiment definition.
//! * `POST /api/v1/research/experiments/run` recomputes it and appends one result version.
//! * `POST /api/v1/research/experiments/read` returns the evidence pack.
//! * `POST /api/v1/research/experiments/list` lists current-scope experiments.
//!
//! A body that is missing a required field is reported as `missing_input` with
//! the field name; unknown fields and malformed values are `invalid_request`.
//! Scope/revision conflicts are `409`, a missing experiment is `404`, a store
//! failure is `503`, and every refusal states `written: false` (the domain writes
//! inside a single transaction, so a refused or failed write is rolled back).
use crate::{AppState, request_actor, with_store};
use archeaxis_domain::experiment::{
    self, ExperimentError, ExperimentRequest, ListRequest, ReadRequest, RunRequest,
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};

fn human(headers: &HeaderMap) -> bool {
    request_actor(headers) == Ok("human")
}

fn forbidden() -> Response {
    (
        StatusCode::FORBIDDEN,
        Json(json!({
            "code": "AAK-EXP-004",
            "error": "human_authorization_required",
            "message": "reproducible experiment records require a trusted human actor",
            "written": false,
        })),
    )
        .into_response()
}

fn invalid_body(code: &'static str, field: Option<&str>, message: String) -> Response {
    let mut body = json!({
        "code": "AAK-EXP-001",
        "error": code,
        "message": message,
        "written": false,
    });
    if let Some(field) = field {
        body["field"] = json!(field);
    }
    (StatusCode::UNPROCESSABLE_ENTITY, Json(body)).into_response()
}

/// Decode a JSON body into the strict request struct. Missing required fields
/// become an explicit `missing_input` refusal naming the field instead of a bare
/// extractor error; unknown fields and wrong types are `invalid_request`.
fn decode<T: DeserializeOwned>(value: Value) -> Result<T, Response> {
    serde_json::from_value::<T>(value).map_err(|error| {
        let message = error.to_string();
        let field = message
            .strip_prefix("missing field `")
            .and_then(|rest| rest.split('`').next())
            .map(str::to_owned);
        let code = if field.is_some() {
            "missing_input"
        } else {
            "invalid_request"
        };
        invalid_body(code, field.as_deref(), message)
    })
}

fn refusal(error: ExperimentError) -> Response {
    let status = match &error {
        ExperimentError::Invalid { .. } => StatusCode::UNPROCESSABLE_ENTITY,
        ExperimentError::NotFound => StatusCode::NOT_FOUND,
        ExperimentError::Conflict(_) => StatusCode::CONFLICT,
        ExperimentError::Storage => StatusCode::SERVICE_UNAVAILABLE,
    };
    let message = match &error {
        ExperimentError::Invalid { .. } => "invalid experiment request; nothing was written",
        ExperimentError::NotFound => "experiment not found",
        ExperimentError::Conflict(_) => {
            "experiment state, scope or hash conflict; nothing was written"
        }
        ExperimentError::Storage => {
            "single-writer store unavailable or unreadable; request not completed"
        }
    };
    let mut body = json!({
        "code": error.aak_code(),
        "error": error.reason(),
        "message": message,
        "written": false,
    });
    if let Some(field) = error.field() {
        body["field"] = json!(field);
    }
    (status, Json(body)).into_response()
}

/// Freeze one experiment definition. Identical replay returns `duplicate: true`.
pub(crate) async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    if !human(&headers) {
        return forbidden();
    }
    let request: ExperimentRequest = match decode(body) {
        Ok(request) => request,
        Err(response) => return response,
    };
    with_store(state, move |conn| {
        match experiment::create(conn, &request) {
            Ok(value) => (StatusCode::CREATED, Json(value)).into_response(),
            Err(error) => refusal(error),
        }
    })
    .await
}

/// Recompute the frozen definition and append one immutable result version.
pub(crate) async fn run(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    if !human(&headers) {
        return forbidden();
    }
    let request: RunRequest = match decode(body) {
        Ok(request) => request,
        Err(response) => return response,
    };
    with_store(state, move |conn| match experiment::run(conn, &request) {
        Ok(value) => (StatusCode::CREATED, Json(value)).into_response(),
        Err(error) => refusal(error),
    })
    .await
}

/// Read the evidence pack: frozen definition, all result versions and the
/// recomputation/hash verification. Old records stay readable after an epoch
/// change and report `scope_current: false`.
pub(crate) async fn read(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    if !human(&headers) {
        return forbidden();
    }
    let request: ReadRequest = match decode(body) {
        Ok(request) => request,
        Err(response) => return response,
    };
    with_store(state, move |conn| {
        match experiment::read_pack(conn, &request.experiment_id) {
            Ok(value) => Json(value).into_response(),
            Err(error) => refusal(error),
        }
    })
    .await
}

/// List experiments frozen under the current workspace and restore epoch.
pub(crate) async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    if !human(&headers) {
        return forbidden();
    }
    let request: ListRequest = match decode(body) {
        Ok(request) => request,
        Err(response) => return response,
    };
    with_store(state, move |conn| match experiment::list(conn, &request) {
        Ok(value) => Json(value).into_response(),
        Err(error) => refusal(error),
    })
    .await
}

//! Actor comes from the same launch middleware as the working-state endpoints.
use crate::{AppState, request_actor, with_store};
use archeaxis_domain::personal_resources::{self as domain, Error, Organize, Preview, Query};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};

async fn dispatch<T: Send + 'static>(
    state: AppState,
    headers: HeaderMap,
    request: T,
    run: fn(&mut rusqlite::Connection, T) -> Result<Value, Error>,
) -> Response {
    if request_actor(&headers) != Ok("human") {
        return StatusCode::FORBIDDEN.into_response();
    }
    with_store(state, move |conn| {
        let (status, code) = match run(conn, request) {
            Ok(body) => return Json(body).into_response(),
            Err(Error::Invalid(_)) => (StatusCode::UNPROCESSABLE_ENTITY, "RESOURCE_INPUT_INVALID"),
            Err(Error::Missing) => (StatusCode::NOT_FOUND, "RESOURCE_UNAVAILABLE"),
            Err(Error::Conflict) => (StatusCode::CONFLICT, "RESOURCE_REFRESH_REQUIRED"),
            Err(Error::Store(_)) => (
                StatusCode::SERVICE_UNAVAILABLE,
                "RESOURCE_STORE_UNAVAILABLE",
            ),
        };
        (status, Json(json!({"error":code}))).into_response()
    })
    .await
}

pub(crate) async fn query(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<Query>,
) -> Response {
    dispatch(state, headers, request, domain::query).await
}

pub(crate) async fn preview(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<Preview>,
) -> Response {
    dispatch(state, headers, request, domain::preview).await
}

pub(crate) async fn organize(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<Organize>,
) -> Response {
    dispatch(state, headers, request, domain::organize).await
}

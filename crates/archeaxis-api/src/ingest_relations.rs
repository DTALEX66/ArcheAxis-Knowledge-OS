//! A finite original-CAS adapter, through the same Store and Document writer.
use crate::AppState;
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, Method, StatusCode},
    response::{IntoResponse, Response},
};
pub(crate) async fn apply(
    State(state): State<AppState>,
    Path((batch, ordinal)): Path<(String, i64)>,
    method: Method,
    headers: HeaderMap,
    Json(body): Json<archeaxis_domain::ingest_relations::Apply>,
) -> Response {
    if crate::request_actor(&headers) != Ok("human") {
        return StatusCode::FORBIDDEN.into_response();
    }
    if (method == Method::PUT) != body.vault_pull.is_some() {
        return StatusCode::UNPROCESSABLE_ENTITY.into_response();
    }
    crate::with_store(state, move |conn| {
        response(archeaxis_domain::ingest_relations::apply(
            conn, &batch, ordinal, body,
        ))
    })
    .await
}

pub(crate) async fn apply_late(
    State(state): State<AppState>,
    Path((batch, document)): Path<(String, String)>,
    headers: HeaderMap,
    Json(body): Json<archeaxis_domain::ingest_relations::Apply>,
) -> Response {
    if crate::request_actor(&headers) != Ok("human") {
        return StatusCode::FORBIDDEN.into_response();
    }
    if body.vault_pull.is_none() {
        return StatusCode::UNPROCESSABLE_ENTITY.into_response();
    }
    crate::with_store(state, move |conn| {
        response(archeaxis_domain::ingest_relations::apply_late(
            conn, &batch, &document, body,
        ))
    })
    .await
}

fn response(
    result: Result<serde_json::Value, archeaxis_domain::ingest_relations::Error>,
) -> Response {
    match result {
        Ok(value) => Json(value).into_response(),
        Err(error) => {
            use archeaxis_domain::{document::Error as DocError, ingest_relations::Error};
            match error {
                    Error::ScopeConflict => (StatusCode::CONFLICT, Json(serde_json::json!({"code":"AAK-INGEST-RELATION-001","message":"workspace/restore identity or complete manifest changed"}))).into_response(),
                    Error::Invalid(m) => crate::documents::failure(DocError::Invalid(m)),
                    Error::NotFound => crate::documents::failure(DocError::NotFound),
                    Error::Conflict(v) => crate::documents::failure(DocError::Conflict(v)),
                    Error::Sql(e) => crate::documents::failure(DocError::Sql(e)),
                }
        }
    }
}

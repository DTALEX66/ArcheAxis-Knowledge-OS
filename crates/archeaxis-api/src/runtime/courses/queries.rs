//! Read persisted courses and their projections. Rendering can run a read-only
//! worker, but catalog and package queries must never need a provider.
use super::{SCHEMA, error, worker};
use crate::runtime::{HeaderMap, IntoResponse, Json, Path, Response, Runtime, State, StatusCode};
use archeaxis_domain::course;
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::runtime) struct RenderBody {
    artifact_id: String,
}

async fn load(runtime: &Runtime, id: String) -> Result<Value, Response> {
    match runtime
        .executor
        .store()
        .submit_wait(move |conn| course::read_candidate(conn, &id))
        .await
    {
        Ok(Ok(Some(value))) => Ok(value),
        Ok(Ok(None)) => Err(error(StatusCode::NOT_FOUND, "course candidate not found")),
        _ => Err(error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "course candidate read failed",
        )),
    }
}
pub(in crate::runtime) async fn read(
    State(runtime): State<Runtime>,
    Path(id): Path<String>,
) -> Response {
    match load(&runtime, id).await {
        Ok(value) => Json(value).into_response(),
        Err(response) => response,
    }
}
pub(in crate::runtime) async fn render(
    State(runtime): State<Runtime>,
    Path(id): Path<String>,
    Json(body): Json<RenderBody>,
) -> Response {
    let course = match load(&runtime, id.clone()).await {
        Ok(value) => value,
        Err(response) => return response,
    };
    if course["stale"] != false {
        return error(StatusCode::CONFLICT, "course canonical bindings are stale");
    }
    let artifact = course["manifest"]["artifacts"]
        .as_array()
        .and_then(|items| {
            items
                .iter()
                .find(|item| item["artifact_id"] == body.artifact_id)
        })
        .cloned();
    let Some(artifact) = artifact else {
        return error(StatusCode::NOT_FOUND, "stored course artifact not found");
    };
    let derived=match worker(&runtime,json!({"schema":SCHEMA,"operation":"render","manifest":course["manifest"],"artifact":artifact}),"DERIVED").await {
        Ok(value)=>value,Err(response)=>return response
    };
    if derived["manifest"] != course["manifest"] || derived["artifact"] != artifact {
        return error(
            StatusCode::BAD_GATEWAY,
            "renderer changed stored course identity",
        );
    }
    // A source may change while the read-only worker is running. Recheck before returning a current projection.
    let latest = match load(&runtime, id).await {
        Ok(value) => value,
        Err(response) => return response,
    };
    if latest["stale"] != false || latest["manifest"] != course["manifest"] {
        return error(StatusCode::CONFLICT, "course changed during rendering");
    }
    Json(json!({"course":latest,"render":derived,"derived_only":true,"canonical_bindings_verified":true,"human_review_required":true})).into_response()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::runtime) struct ListQuery {
    cursor: Option<String>,
}

pub(in crate::runtime) async fn list(
    State(runtime): State<Runtime>,
    axum::extract::Query(query): axum::extract::Query<ListQuery>,
) -> Response {
    if query.cursor.as_ref().is_some_and(|id| {
        id.is_empty()
            || id.len() > 256
            || !id
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
    }) {
        return error(StatusCode::UNPROCESSABLE_ENTITY, "invalid course cursor");
    }
    match runtime
        .executor
        .store()
        .submit_wait(move |conn| course::list_candidates(conn, query.cursor.as_deref()))
        .await
    {
        Ok(Ok(value)) => (StatusCode::OK, Json(value)).into_response(),
        _ => error(StatusCode::INTERNAL_SERVER_ERROR, "course list read failed"),
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(in crate::runtime) struct PackageProjectionBody {
    document_ids: Vec<String>,
}

/// Read-only OpenMAIC course-package projection over persisted scene candidates.
///
/// It reports scene count, type distribution and recorded playability; it parses
/// no course payload, runs no renderer, validates no course and writes nothing.
pub(in crate::runtime) async fn openmaic_package_projection(
    State(runtime): State<Runtime>,
    headers: HeaderMap,
    Json(body): Json<PackageProjectionBody>,
) -> Response {
    // Scene candidates can carry answer keys and material, so this stays human
    // only exactly like the scene creation and read paths.
    if crate::request_actor(&headers) != Ok("human") {
        return error(
            StatusCode::FORBIDDEN,
            "OpenMAIC package projection requires a human actor",
        );
    }
    let document_ids = body.document_ids;
    let projected = runtime
        .executor
        .store()
        .submit_wait(move |conn| course::openmaic_package_projection(conn, &document_ids))
        .await;
    match projected {
        Ok(Ok(value)) => Json(value).into_response(),
        Ok(Err(archeaxis_domain::document::Error::Invalid(_))) => error(
            StatusCode::UNPROCESSABLE_ENTITY,
            "package projection needs 1 to 64 unique bounded document IDs",
        ),
        Ok(Err(archeaxis_domain::document::Error::NotFound)) => error(
            StatusCode::NOT_FOUND,
            "package projection document is unavailable",
        ),
        _ => error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "package projection failed",
        ),
    }
}

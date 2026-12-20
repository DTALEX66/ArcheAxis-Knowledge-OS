//! Explicit, human-only capture and independent read. No client lesson payload.
use super::{SCHEMA, error, worker};
use crate::runtime::{HeaderMap, IntoResponse, Json, Path, Response, Runtime, State, StatusCode};
use archeaxis_domain::course::lesson_snapshot::{self, Error, Pin, Prepared};
use serde_json::json;

fn failure(e: Error) -> Response {
    let (code, reason) = match e {
        Error::Forbidden => (StatusCode::FORBIDDEN, "course snapshot not permitted"),
        Error::Missing => (StatusCode::NOT_FOUND, "course not found"),
        Error::Conflict => (StatusCode::CONFLICT, "course snapshot or binding mismatch"),
        Error::InvalidProjection => (StatusCode::BAD_GATEWAY, "invalid course projection"),
        Error::Storage => (
            StatusCode::SERVICE_UNAVAILABLE,
            "course snapshot unavailable",
        ),
    };
    error(code, reason)
}

pub(in crate::runtime) async fn read_lesson(
    State(runtime): State<Runtime>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(pin): Json<Pin>,
) -> Response {
    handle(runtime, headers, id, pin, false).await
}

pub(in crate::runtime) async fn save_lesson(
    State(runtime): State<Runtime>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(pin): Json<Pin>,
) -> Response {
    handle(runtime, headers, id, pin, true).await
}

async fn handle(
    runtime: Runtime,
    headers: HeaderMap,
    id: String,
    pin: Pin,
    save: bool,
) -> Response {
    if crate::request_actor(&headers) != Ok("human") {
        return failure(Error::Forbidden);
    }
    // Keep preparation, the asynchronous render and publication in one
    // per-course critical section. Reads still see the last committed state.
    let _capture = if save {
        Some(runtime.executor.lock_lesson_capture(&id).await)
    } else {
        None
    };
    let lookup = id.clone();
    let expected = pin.clone();
    let prepared = match runtime
        .executor
        .store()
        .submit_wait(move |conn| lesson_snapshot::prepare(conn, &lookup, &expected, save))
        .await
    {
        Ok(Ok(Prepared::Receipt(value))) => return Json(value).into_response(),
        Ok(Ok(Prepared::Render(value))) if save => value,
        Ok(Err(e)) => return failure(e),
        _ => return failure(Error::Storage),
    };
    let request = json!({"schema":SCHEMA,"operation":"render","manifest":prepared["manifest"],
        "artifact":prepared["manifest"]["artifacts"][0]});
    let derived = match worker(&runtime, request, "DERIVED").await {
        Ok(value) => value,
        Err(response) => return response,
    };
    match runtime
        .executor
        .store()
        .submit_wait(move |conn| lesson_snapshot::commit(conn, &id, &pin, &prepared, &derived))
        .await
    {
        Ok(Ok(value)) => Json(value).into_response(),
        Ok(Err(e)) => failure(e),
        Err(_) => failure(Error::Storage),
    }
}

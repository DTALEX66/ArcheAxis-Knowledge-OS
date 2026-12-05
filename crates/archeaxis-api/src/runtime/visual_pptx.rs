//! Human-selected visual PPTX import. The worker only returns candidates.
use super::*;
use archeaxis_domain::{document, openmaic_pptx as pptx};
use std::time::Duration;

fn error(status: StatusCode, message: &str) -> Response {
    super::error(status.as_u16(), "AAK-PPTX-VISUAL-001", message)
}

fn document_error(failure: document::Error) -> Response {
    match failure {
        document::Error::NotFound => error(
            StatusCode::NOT_FOUND,
            "PPTX source or projection is unavailable",
        ),
        document::Error::Conflict(_) => error(
            StatusCode::CONFLICT,
            "PPTX request, source, or workspace changed",
        ),
        document::Error::Invalid(reason) => error(StatusCode::UNPROCESSABLE_ENTITY, reason),
        document::Error::Sql(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            "PPTX persistence unavailable",
        ),
    }
}

pub(super) async fn import(
    State(runtime): State<Runtime>,
    headers: HeaderMap,
    Json(body): Json<pptx::Request>,
) -> Response {
    if crate::request_actor(&headers) != Ok("human") {
        return error(
            StatusCode::FORBIDDEN,
            "PPTX visual import requires a human actor",
        );
    }
    let prepared = match runtime
        .executor
        .store()
        .submit_wait(move |conn| pptx::prepare(conn, body))
        .await
    {
        Ok(Ok(value)) => value,
        Ok(Err(failure)) => return document_error(failure),
        Err(_) => {
            return error(
                StatusCode::SERVICE_UNAVAILABLE,
                "PPTX persistence unavailable",
            );
        }
    };
    let mut pending = match prepared {
        pptx::Preparation::Existing(receipt) => return Json(receipt).into_response(),
        pptx::Preparation::Pending(pending) => pending,
    };
    let Ok(generation) = runtime.executor.openmaic_admission_generation().await else {
        return error(
            StatusCode::SERVICE_UNAVAILABLE,
            "OpenMAIC PPTX importer unavailable or disabled",
        );
    };
    let (request, bytes) = pending.take_input();
    let result = match runtime
        .executor
        .openmaic_pptx_with_generation(generation, request, bytes, Duration::from_secs(90))
        .await
    {
        Ok(value) => value,
        Err(_) => {
            return error(
                StatusCode::SERVICE_UNAVAILABLE,
                "OpenMAIC PPTX importer unavailable",
            );
        }
    };
    match result["status"].as_str() {
        Some("CANDIDATE") => {}
        Some("REFUSED") => {
            return error(
                StatusCode::UNPROCESSABLE_ENTITY,
                "PPTX visual projection was refused; original retained",
            );
        }
        _ => {
            return error(
                StatusCode::SERVICE_UNAVAILABLE,
                "OpenMAIC PPTX importer unavailable",
            );
        }
    }
    match runtime
        .executor
        .commit_openmaic_if_current(generation, move |conn| pptx::commit(conn, pending, result))
        .await
    {
        Ok(Ok(receipt)) => Json(receipt).into_response(),
        Ok(Err(failure)) => document_error(failure),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            "OpenMAIC PPTX importer unavailable or withdrawn",
        ),
    }
}

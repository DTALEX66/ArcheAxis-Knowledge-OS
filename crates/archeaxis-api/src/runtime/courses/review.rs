//! Review admission is separate from provider selection. Unreviewed direct
//! requests keep their old shape. A reviewed outline pins all later chapters.
use super::{
    IntoResponse, Json, Response, Runtime, Snapshot, StatusCode, Value, json, openmaic_slide,
};
use archeaxis_application::executor::CourseReviewCheck;
use archeaxis_domain::document::Error;
use rusqlite::Connection;

pub(super) fn refused(before_worker: bool) -> Response {
    (
        StatusCode::CONFLICT,
        Json(json!({
            "code":"MATERIAL_REVIEW_REQUIRED", "stage":"material_selection",
            "worker_invoked":!before_worker, "model_invoked":false, "retryable":false,
        })),
    )
        .into_response()
}

pub(super) fn after_model() -> Response {
    super::openmaic_claimed_failure(
        StatusCode::UNPROCESSABLE_ENTITY,
        "local_model",
        "material review changed during generation, no candidate saved",
        json!({"status":"MATERIAL_REVIEW_CHANGED"}),
    )
}

fn current(conn: &mut Connection, source: &Value, pin: &Value) -> bool {
    let (Some(issue), Some(revision)) = (pin["issue_id"].as_str(), pin["revision"].as_i64()) else {
        return false;
    };
    crate::material_reviews::confirmed(conn, source, issue, revision)
}

pub(super) async fn admit(
    runtime: &Runtime,
    request: &Value,
    required: bool,
    outline: Option<&Snapshot>,
) -> Result<(), Response> {
    let review = request.get("confirmed_review");
    if required && review.is_none() {
        return Err(refused(true));
    }
    if review.is_none() && request.get("outline_document_id").is_none() {
        return Ok(());
    }
    let frame = request.clone();
    let outline = outline.cloned();
    let allowed = runtime
        .executor
        .store()
        .submit_wait(move |conn| {
            if let Some(id) = frame["outline_document_id"].as_str() {
                if !openmaic_slide::matches_outline_review(conn, id, outline.as_ref(), &frame)
                    .unwrap_or(false)
                {
                    return false;
                }
            }
            recheck(conn, &frame).is_ok()
        })
        .await;
    if matches!(allowed, Ok(true)) {
        Ok(())
    } else {
        Err(refused(true))
    }
}

pub(super) fn before_model(frame: &Value) -> Option<CourseReviewCheck> {
    let pin = frame.get("confirmed_review")?.clone();
    let source = frame["source"].clone();
    Some(Box::new(move |conn| current(conn, &source, &pin)))
}

/// Re-evaluate on the single writer before persisting. A model may have
/// answered already, so a late refusal must never claim no worker was called.
pub(super) fn recheck(conn: &mut Connection, frame: &Value) -> Result<(), Error> {
    if let Some(pin) = frame.get("confirmed_review") {
        if !current(conn, &frame["source"], pin) {
            return Err(Error::Invalid("MATERIAL_REVIEW_CHANGED"));
        }
    }
    Ok(())
}

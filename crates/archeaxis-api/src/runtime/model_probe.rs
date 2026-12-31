//! Explicit, single-use diagnostics. A successful directory request never implies inference.
use super::*;
use archeaxis_application::executor::{MachineFailure, provider_error_code};
use archeaxis_domain::model_configuration::{ModelProbe, ProbeRequest};

pub(super) fn key(id: &str) -> String {
    format!("model_probe_{}", withheld::digest(id))
}

fn error(status: StatusCode, code: &str) -> Response {
    (status, Json(json!({"error": code}))).into_response()
}

fn worker_error(failure: &MachineFailure) -> &'static str {
    match failure.message() {
        "machine worker cancelled" => "PROVIDER_CANCELLED",
        "machine worker timed out" => "PROVIDER_TIMEOUT",
        "machine worker output exceeds bound" => "PROVIDER_RESPONSE_LIMIT",
        "machine worker returned invalid JSON" => "PROVIDER_INVALID_RESPONSE",
        "MODEL_CONFIGURATION_CHANGED" => "MODEL_CONFIGURATION_CHANGED",
        code => provider_error_code(code).unwrap_or("PROVIDER_UNAVAILABLE"),
    }
}

pub(super) async fn run(
    State(runtime): State<Runtime>,
    headers: HeaderMap,
    body: Result<Json<ProbeRequest>, axum::extract::rejection::JsonRejection>,
) -> Response {
    if crate::request_actor(&headers) != Ok("human") {
        return error(StatusCode::FORBIDDEN, "human_authorization_required");
    }
    let Ok(Json(body)) = body else {
        return error(StatusCode::UNPROCESSABLE_ENTITY, "PROVIDER_INVALID_REQUEST");
    };
    let claim = key(&body.request_id);
    let claim_id = claim.clone();
    let admission = runtime
        .executor
        .store()
        .submit_wait(move |conn| {
            let pinned = ModelProbe::pin(conn, body)?;
            if !archeaxis_store_sqlite::capability_settings::is_enabled(conn, "machine.answer")? {
                return Err(rusqlite::Error::InvalidParameterName(
                    "machine_answer_disabled".into(),
                ));
            }
            // Never put an address or credential reference in a claim. A lost response
            // cannot repeat a potentially billable inference under the same request ID.
            execution_claim::admit(conn, &claim_id, &json!(pinned.request)).map_err(|error| {
                match error {
                    rusqlite::Error::InvalidParameterName(_) => {
                        rusqlite::Error::InvalidParameterName("MODEL_PROBE_REQUEST_CONFLICT".into())
                    }
                    other => other,
                }
            })?;
            Ok(pinned)
        })
        .await;
    let probe = match admission {
        Ok(Ok(probe)) => probe,
        Ok(Err(rusqlite::Error::InvalidParameterName(code))) => {
            let status = match code.as_str() {
                "MODEL_CONFIGURATION_CHANGED" | "MODEL_PROBE_REQUEST_CONFLICT" => {
                    StatusCode::CONFLICT
                }
                "machine_answer_disabled" | "PROVIDER_CONSENT_REQUIRED" => StatusCode::FORBIDDEN,
                _ => StatusCode::UNPROCESSABLE_ENTITY,
            };
            return error(status, &code);
        }
        _ => return error(StatusCode::SERVICE_UNAVAILABLE, "PROVIDER_UNAVAILABLE"),
    };
    let lease = match colearning::machine_lease(&runtime, &claim, &claim).await {
        Ok(lease) => lease,
        Err(_) => return error(StatusCode::SERVICE_UNAVAILABLE, "PROVIDER_UNAVAILABLE"),
    };
    let result = runtime
        .executor
        .model_probe(&probe, lease.cancel.clone())
        .await;
    let _publication = runtime.admission.lock().await;
    let cancelled = lease.close().unwrap_or(true);
    let code = if cancelled {
        Some("PROVIDER_CANCELLED")
    } else {
        result.as_ref().err().map(worker_error)
    };
    let receipt = match (&result, code) {
        (Ok(value), None) => json!({"status":value["status"],"usage":value["usage"]}),
        _ => json!({"error":code,"provider_stop_state":"UNKNOWN"}),
    };
    let saved = runtime
        .executor
        .store()
        .submit_wait(move |conn| {
            probe.assert_current(conn)?;
            if !archeaxis_store_sqlite::capability_settings::is_enabled(conn, "machine.answer")? {
                return Err(rusqlite::Error::InvalidParameterName(
                    "machine_answer_disabled".into(),
                ));
            }
            execution_claim::finish_probe(conn, &claim, &receipt)
        })
        .await;
    match saved {
        Ok(Ok(())) => (),
        Ok(Err(rusqlite::Error::InvalidParameterName(reason))) => {
            return error(StatusCode::CONFLICT, &reason);
        }
        _ => return error(StatusCode::SERVICE_UNAVAILABLE, "PROVIDER_UNAVAILABLE"),
    }
    if let Some(code) = code {
        let status = match code {
            "PROVIDER_BUSY" | "PROVIDER_CANCELLED" | "MODEL_CONFIGURATION_CHANGED" => {
                StatusCode::CONFLICT
            }
            "PROVIDER_TIMEOUT" => StatusCode::GATEWAY_TIMEOUT,
            "PROVIDER_RATE_LIMITED" => StatusCode::TOO_MANY_REQUESTS,
            _ => StatusCode::BAD_GATEWAY,
        };
        return error(status, code);
    }
    match result {
        Ok(value) => Json(value).into_response(),
        Err(_) => error(StatusCode::BAD_GATEWAY, "PROVIDER_UNAVAILABLE"),
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Cancel {
    request_id: String,
}

pub(super) async fn cancel(
    State(runtime): State<Runtime>,
    headers: HeaderMap,
    Json(body): Json<Cancel>,
) -> Response {
    if crate::request_actor(&headers) != Ok("human") {
        return error(StatusCode::FORBIDDEN, "human_authorization_required");
    }
    let id = body.request_id;
    if id.is_empty()
        || id.len() > 128
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
    {
        return error(StatusCode::UNPROCESSABLE_ENTITY, "PROVIDER_INVALID_REQUEST");
    }
    let requested = runtime
        .machine_active
        .lock()
        .ok()
        .and_then(|entries| entries.get(&key(&id)).map(MachineActive::request_cancel))
        .unwrap_or(false);
    Json(json!({"request_id":id, "cancel_requested":requested,
        "execution_state":"UNKNOWN","provider_stop_state":"UNKNOWN"}))
    .into_response()
}

//! R3 read-only provider registry and unified purpose resolver HTTP surface.
//!
//! Neither handler persists anything, enables a model, authorizes egress or invokes a worker.
//! The only persisted state read is the existing v1 `model-configuration` embedding binding,
//! so the resolver can refuse a silent embedding identity change with `NEEDS_INDEX_REBUILD`.
use super::*;
use archeaxis_domain::model_configuration::{self as config, Purpose as ConfigPurpose};
use archeaxis_domain::model_provider::{self, Registry, ResolveRequest};

fn rejection(error: model_provider::Rejection, status: u16) -> Response {
    (
        StatusCode::from_u16(status).unwrap_or(StatusCode::SERVICE_UNAVAILABLE),
        Json(json!({"error": error.error, "message": error.message})),
    )
        .into_response()
}

/// `GET /api/v1/model-providers`: the validated, read-only snapshot. No state, no secrets.
pub async fn registry() -> Response {
    match Registry::load() {
        Ok(registry) => Json(registry).into_response(),
        Err(error) => rejection(error, 503),
    }
}

/// `POST /api/v1/model-providers/resolve`: resolve a purpose/lane to a candidate plan.
/// Unknown models/providers, capability mismatches, implicit or cyclic fallback, and an
/// embedding change over an existing binding are refused. Nothing is executed.
pub async fn resolve(
    State(runtime): State<Runtime>,
    Json(body): Json<ResolveRequest>,
) -> Response {
    let read = runtime
        .executor
        .store()
        .submit_wait(|conn| config::read(conn))
        .await;
    let existing_embedding_models: Vec<String> = match read {
        Ok(Ok(configuration)) => configuration
            .bindings
            .iter()
            .filter(|binding| binding.purpose == ConfigPurpose::Embedding)
            .filter_map(|binding| configuration.profiles.get(&binding.profile_id))
            .map(|profile| profile.model.clone())
            .collect(),
        Ok(Err(_)) | Err(_) => {
            return rejection(
                model_provider::Rejection::new(
                    "MODEL_CONFIGURATION_UNAVAILABLE",
                    "existing model configuration could not be read; embedding identity is unconfirmed",
                ),
                503,
            );
        }
    };
    let registry = match Registry::load() {
        Ok(registry) => registry,
        Err(error) => return rejection(error, 503),
    };
    if existing_embedding_models.is_empty() {
        return match registry.resolve(&body, None) {
            Ok(route) => Json(route).into_response(),
            Err(error) => {
                let status = error.status();
                rejection(error, status)
            }
        };
    }
    let mut resolved = None;
    for existing in &existing_embedding_models {
        match registry.resolve(&body, Some(existing.as_str())) {
            Ok(route) => resolved = Some(route),
            Err(error) => {
                // A different embedding identity over an existing binding is 409 NEEDS_INDEX_REBUILD.
                let status = error.status();
                return rejection(error, status);
            }
        }
    }
    match resolved {
        Some(route) => Json(route).into_response(),
        None => rejection(
            model_provider::Rejection::new(
                "MODEL_CONFIGURATION_UNAVAILABLE",
                "existing embedding binding could not be resolved",
            ),
            503,
        ),
    }
}

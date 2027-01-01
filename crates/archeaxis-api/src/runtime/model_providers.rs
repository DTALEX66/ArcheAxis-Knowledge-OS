//! R3/R4 read-only provider registry and unified purpose resolver HTTP surface.
//!
//! Neither handler persists anything, enables a model, authorizes egress or invokes a worker.
//! The only persisted state read is the existing v1 `model-configuration` (bindings, safe
//! binding summary and the known `machine.answer` / `search.semantic` capability gates), so the
//! resolver can refuse an embedding identity change with `NEEDS_INDEX_REBUILD`, report an honest
//! `preserved: false` when no v1 embedding binding exists, and expose a safe step-one
//! unification block (`legacy_configuration`) without adding a second configuration store.
use super::*;
use archeaxis_domain::model_configuration::{self as config, Purpose as ConfigPurpose};
use archeaxis_domain::model_provider::{
    self, ExistingEmbeddingBinding, Lane as ProviderLane, LegacyBinding, LegacyGate, LegacyPurpose,
    LegacySnapshot, Registry, ResolutionContext, ResolveRequest,
};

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

/// Why the existing v1 configuration / permission could not be read. Both fail closed (503)
/// with a generic code and message: no row content, SQL wording or identifier is echoed.
enum LegacyReadFailure {
    Configuration,
    Permission,
}

fn legacy_purpose_matches(binding: &ConfigPurpose, purpose: LegacyPurpose) -> bool {
    matches!(
        (binding, purpose),
        (ConfigPurpose::Answer, LegacyPurpose::Answer)
            | (ConfigPurpose::Retest, LegacyPurpose::Retest)
            | (ConfigPurpose::Material, LegacyPurpose::Material)
            | (ConfigPurpose::DocumentCheck, LegacyPurpose::DocumentCheck)
            | (ConfigPurpose::Embedding, LegacyPurpose::Embedding)
            | (ConfigPurpose::Companion, LegacyPurpose::Companion)
    )
}

fn legacy_lane_matches(binding: &config::Lane, lane: ProviderLane) -> bool {
    matches!(
        (binding, lane),
        (config::Lane::Fast, ProviderLane::Fast) | (config::Lane::Deep, ProviderLane::Deep)
    )
}

/// `POST /api/v1/model-providers/resolve`: resolve a purpose/lane to a candidate plan.
///
/// Unknown models/providers, capability mismatches, implicit or cyclic fallback, cross-identity
/// embedding models (primary or fallback) and an embedding change over a conflicting v1 binding
/// are refused. Nothing is executed; `execution`/`authorization` semantics are unchanged and a
/// separate `readiness` block names the four states explicitly.
pub async fn resolve(
    State(runtime): State<Runtime>,
    body: Result<Json<ResolveRequest>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let Json(body) = match body {
        Ok(json) => json,
        // Match the documented `{error, message}` envelope with a 422 (not the framework's raw
        // deserializer text or a 400). Serde already enforces the schema's shape/types/enums and
        // refuses unknown fields.
        Err(_) => {
            return rejection(
                model_provider::Rejection::new(
                    "MODEL_RESOLVE_REQUEST_INVALID",
                    "the resolve request body is not a strict ResolveRequest",
                ),
                422,
            );
        }
    };
    // Boundary validation matching ResolveRequest in the JSON Schema and generated TS validator:
    // bounded ModelId syntax/length and at most eight fallback items. Runs before any state read.
    if let Err(error) = model_provider::validate_request(&body) {
        let status = error.status();
        return rejection(error, status);
    }

    // The writer closure is `'static`: capture only the owned purpose, not the request body.
    let purpose = body.purpose.clone();
    let read = runtime
        .executor
        .store()
        .submit_wait(move |conn| {
            // R4.1 P19: read the existing v1 configuration through the real read-only path.
            // `config::read` lazily initializes the workspace identity on a fresh DB; the
            // resolver must never do that. An uninitialized workspace fails closed (503) with
            // zero writes; the old v1 `GET/PUT /model-configuration` routes keep their
            // existing initialization behavior unchanged.
            let configuration =
                config::read_only(conn).map_err(|_| LegacyReadFailure::Configuration)?;
            // Only two known gates exist and both are read through the canonical settings table.
            // Other purposes stay NO_KNOWN_GATE rather than claiming a permission they do not have.
            let gate = match purpose {
                model_provider::Purpose::Answer => Some((
                    "machine.answer",
                    archeaxis_store_sqlite::capability_settings::is_enabled(conn, "machine.answer")
                        .map_err(|_| LegacyReadFailure::Permission)?,
                )),
                model_provider::Purpose::Embedding => Some((
                    "search.semantic",
                    archeaxis_store_sqlite::capability_settings::is_enabled(
                        conn,
                        "search.semantic",
                    )
                    .map_err(|_| LegacyReadFailure::Permission)?,
                )),
                _ => None,
            };
            Ok::<_, LegacyReadFailure>((configuration, gate))
        })
        .await;
    let (configuration, gate) = match read {
        Ok(Ok(value)) => value,
        Ok(Err(LegacyReadFailure::Configuration)) | Err(_) => {
            return rejection(
                model_provider::Rejection::new(
                    "MODEL_CONFIGURATION_UNAVAILABLE",
                    "existing model configuration could not be read; binding and embedding identity are unconfirmed",
                ),
                503,
            );
        }
        Ok(Err(LegacyReadFailure::Permission)) => {
            return rejection(
                model_provider::Rejection::new(
                    "MODEL_CAPABILITY_GATE_UNAVAILABLE",
                    "existing capability permission could not be read; permission state is unconfirmed",
                ),
                503,
            );
        }
    };

    // Every existing embedding binding (all lanes) participates in the fixed-identity guard with
    // its complete binding identity. Endpoint and credential presence stay inside Core/domain
    // comparison only: only a boolean and the already-safe profile facts cross the HTTP boundary.
    let existing_embedding_bindings: Vec<ExistingEmbeddingBinding> = match configuration
        .bindings
        .iter()
        .filter(|binding| binding.purpose == ConfigPurpose::Embedding)
        .map(|binding| {
            let profile = configuration
                .profiles
                .get(&binding.profile_id)
                .ok_or_else(|| {
                    rejection(
                        model_provider::Rejection::new(
                            "MODEL_CONFIGURATION_UNAVAILABLE",
                            "existing model configuration could not be read; binding and embedding identity are unconfirmed",
                        ),
                        503,
                    )
                })?;
            Ok(ExistingEmbeddingBinding {
                profile_id: binding.profile_id.clone(),
                lane: match binding.lane {
                    config::Lane::Fast => ProviderLane::Fast,
                    config::Lane::Deep => ProviderLane::Deep,
                },
                model: profile.model.clone(),
                protocol: profile.protocol.clone(),
                endpoint: profile.endpoint.clone(),
                credential_bound: profile.credential_ref.is_some(),
            })
        })
        .collect::<Result<Vec<_>, Response>>()
    {
        Ok(bindings) => bindings,
        Err(response) => return response,
    };

    let v1_purpose = body.purpose.legacy_purpose();
    let binding = if v1_purpose == LegacyPurpose::None {
        None
    } else {
        configuration
            .bindings
            .iter()
            .find(|binding| {
                legacy_purpose_matches(&binding.purpose, v1_purpose)
                    && legacy_lane_matches(&binding.lane, body.lane)
            })
            .and_then(|binding| {
                configuration
                    .profiles
                    .get(&binding.profile_id)
                    .map(|profile| LegacyBinding {
                        profile_id: binding.profile_id.clone(),
                        // Only a boolean crosses the boundary: never credential_ref, endpoint or key.
                        credential_bound: profile.credential_ref.is_some(),
                        protocol: profile.protocol.clone(),
                        model: profile.model.clone(),
                    })
            })
    };
    let legacy = LegacySnapshot {
        revision: configuration.revision,
        v1_purpose,
        binding,
        permission_gate: gate.map(|(id, enabled)| LegacyGate { id, enabled }),
    };
    let context = ResolutionContext {
        existing_embedding_bindings: &existing_embedding_bindings,
        legacy: Some(&legacy),
    };

    let registry = match Registry::load() {
        Ok(registry) => registry,
        Err(error) => return rejection(error, 503),
    };
    match registry.resolve(&body, &context) {
        Ok(route) => Json(route).into_response(),
        Err(error) => {
            let status = error.status();
            rejection(error, status)
        }
    }
}

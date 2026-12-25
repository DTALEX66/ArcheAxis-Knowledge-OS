//! R7/G1: the capability surface the UI reads to tell a capability apart from a promise.
//!
//! Section 42 of the master taskpack asks the first version for a registry, enable/disable, health,
//! default and fallback, and section 33 names `AAOS_CAPABILITY_REGISTRY_V1`. This module is that
//! surface, and it is deliberately narrow about what it claims.
//!
//! The honesty rules it follows, because a capability surface is exactly where a project starts
//! lying to itself:
//!
//! * It reports the routes the Core actually registered, not the routes a checkout happens to
//!   contain. The launch declares routes, so the launch is the source of truth.
//! * `health` observes a live protocol hello without submitting a task. It does
//!   not claim engine availability or correct output, which require a real job.
//! * `enabled` comes from the workspace's own capability record, not from a guess. When that record
//!   cannot be read, the state is unknown: the field is `false` with `enabled_known: false` and an
//!   `enabled_basis` that says so, rather than reporting a decision nobody made. Execution is
//!   refused in that state, because a record that cannot be read is not permission to run.
//! * A disabled capability is refused by the execute path, so the field is not decoration: turning a
//!   capability off actually stops it running.

use std::collections::HashSet;
use std::path::Path;

use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use serde_json::json;

use archeaxis_application::executor::Executor;
use archeaxis_domain::provider_question_turn::WORKER_CAPABILITY as DEEPTUTOR_QUESTION_TURN;
use archeaxis_store_sqlite::capability_settings;

const OPENMAIC_SCENE_BUILD: &str = "course.openmaic.scene-build";

/// File presence supports route selection; the live hello observation supplies health separately.
fn file_exists(path: &Path) -> bool {
    std::fs::metadata(path)
        .map(|meta| meta.is_file())
        .unwrap_or(false)
}

/// The capabilities this workspace has explicitly disabled, and whether that record could be read.
///
/// A store failure yields an empty set plus `false`, and every record then says its enabled state
/// is unknown (`enabled: false`, `enabled_known: false`). The refusal path treats the same failure
/// as a refusal: the alternative - defaulting silently to "enabled" - would turn a database problem
/// into permission to execute.
pub async fn disabled_and_readable(executor: &Executor) -> (HashSet<String>, bool) {
    let read = executor
        .store()
        .submit_wait(|conn: &mut rusqlite::Connection| {
            capability_settings::disabled_capabilities(conn)
        })
        .await;
    match read {
        Ok(Ok(list)) => (list.into_iter().collect(), true),
        _ => (HashSet::new(), false),
    }
}

pub fn capability_record(
    capability: &str,
    worker: &Path,
    site_packages: bool,
    python: &Path,
    disabled: &HashSet<String>,
    record_readable: bool,
    default_worker: &Path,
    fallback: Option<&Path>,
) -> serde_json::Value {
    let worker_present = file_exists(worker);
    let python_present = file_exists(python);
    let health = if !worker_present {
        // A declared capability whose worker is absent is not "unhealthy"; it is unusable, and the
        // difference matters to whoever has to fix it.
        "worker_missing"
    } else if !python_present {
        "interpreter_missing"
    } else {
        "declared"
    };
    json!({
        "capability": capability,
        "provider": {
            // The provider is the worker script. Naming it is what lets a UI say which process
            // would answer, instead of implying a capability is built into the Core.
            "kind": "python-worker",
            "worker": worker.to_string_lossy(),
            "worker_present": worker_present,
            "interpreter": python.to_string_lossy(),
            "interpreter_present": python_present,
            "uses_site_packages": site_packages,
        },
        // Unknown is not enabled. A record that could not be read yields `false`, and
        // `enabled_known` keeps that distinguishable from a recorded decision to disable.
        "enabled": record_readable && !disabled.contains(capability),
        "enabled_known": record_readable,
        "enabled_basis": if record_readable {
            "the workspace's capability record; an absent record means enabled"
        } else {
            "UNKNOWN: the capability record could not be read, so whether this capability is \
             enabled is unknown; execution is refused until the record is readable"
        },
        "registered": true,
        "health": health,
        "health_basis": "file existence only - a job has to run before anything may be called \
                         working",
        // `is_default` is true only for the route the Core would actually choose, which is the first
        // registered one whose files exist. Reporting it true for every registered route - as this
        // did before - described a registry that cannot say which provider answers.
        "is_default": worker == default_worker,
        "default_provider": default_worker.to_string_lossy(),
        "fallback": match fallback {
            Some(path) => serde_json::Value::String(path.to_string_lossy().to_string()),
            None => serde_json::Value::Null,
        },
        "fallback_note": if fallback.is_some() {
            "a second registered route exists; file-missing selection only; execution failures \
             never trigger automatic switching; replacement requires configuration and restart"
        } else {
            "no second provider is registered for this capability"
        },
    })
}

async fn observed_record(executor: Executor, mut record: serde_json::Value) -> serde_json::Value {
    let worker = std::path::PathBuf::from(record["provider"]["worker"].as_str().unwrap());
    let capability = record["capability"].as_str().unwrap().to_string();
    let allow_site = record["provider"]["uses_site_packages"].as_bool().unwrap();
    let observation = executor
        .provider_health(&capability, &worker, allow_site)
        .await;
    record["health"] = observation["status"].clone();
    record["health_basis"] = observation["basis"].clone();
    record["health_details"] = observation;
    record["automatic_failure_fallback"] = false.into();
    record
}

/// The provider the Core would actually choose for a capability: the first registered route whose
/// worker and interpreter both exist, or the first registered route if none is usable.
fn chosen_provider<'a>(
    executor: &'a Executor,
    capability: &str,
    python: &Path,
) -> Option<&'a Path> {
    let providers = executor.providers_for(capability);
    providers
        .iter()
        .find(|(_, usable)| *usable && file_exists(python))
        .or_else(|| providers.first())
        .map(|(path, _)| *path)
}

/// Whether two provider paths name the same file.
///
/// Compared as lossy strings rather than as `Path` values: the route table yields one path type and
/// the chosen default another, and reconciling their borrow shapes is not worth the noise in a
/// comparison whose whole job is "is this the route that answers".
fn same_provider(a: &Path, b: &Path) -> bool {
    a.to_string_lossy() == b.to_string_lossy()
}

/// List and detail use the same provider selection without starting a worker.
fn registered_record(
    executor: &Executor,
    capability: &str,
    worker: &Path,
    site_packages: bool,
    disabled: &HashSet<String>,
    readable: bool,
) -> serde_json::Value {
    let python = executor.python_path();
    let default_owned = chosen_provider(executor, capability, python)
        .map(Path::to_path_buf)
        .unwrap_or_else(|| worker.to_path_buf());
    // A fallback belongs only to the default's row, preserving declaration order.
    let fallback = if same_provider(worker, &default_owned) {
        executor
            .providers_for(capability)
            .into_iter()
            .map(|(path, _)| path)
            .find(|path| !same_provider(path, &default_owned))
    } else {
        None
    };
    capability_record(
        capability,
        worker,
        site_packages,
        python,
        disabled,
        readable,
        &default_owned,
        fallback,
    )
}

/// The optional Node provider is a distinct launch profile, never a Python route.
fn openmaic_record(
    executor: &Executor,
    disabled: &HashSet<String>,
    readable: bool,
) -> Option<serde_json::Value> {
    let (node, worker, executable_sha256) = executor.openmaic_node_paths()?;
    let mut record = capability_record(
        OPENMAIC_SCENE_BUILD,
        worker,
        false,
        node,
        disabled,
        readable,
        worker,
        None,
    );
    record["provider"]["kind"] = "node-worker".into();
    record["provider"]["executable_sha256"] = executable_sha256.into();
    record["provider"]["version_qualification"] = "not_established".into();
    // What the provider's persisted candidates actually declare, so a consumer can
    // tell a supported scene from a promise. Nothing here says a job was executed.
    record["provider"]["scene_contract"] = json!({
        "request_schema": "archeaxis.openmaic-scene-build/v1",
        "candidate_contract_versions": [
            "archeaxis.openmaic-scene-document/v1",
            "archeaxis.openmaic-scene-document/v2",
        ],
        "scene_types": ["slide", "quiz"],
        "scene_content_versions": [1],
        "projection_report": "derived_by_core_for_v2_candidates",
        "render_contract": "declared_only",
        "execution_verified": false,
    });
    Some(record)
}

/// The private one-shot worker has no generic NDJSON health handshake.
fn deeptutor_question_turn_record(
    executor: &Executor,
    disabled: &HashSet<String>,
    readable: bool,
) -> Option<serde_json::Value> {
    let worker = executor.declared_deeptutor_question_turn_worker()?;
    let mut record = capability_record(
        DEEPTUTOR_QUESTION_TURN,
        &worker,
        true,
        executor.python_path(),
        disabled,
        readable,
        &worker,
        None,
    );
    record["provider"]["execution_protocol"] = "private-one-shot".into();
    record["health_basis"] =
        "launch declaration and file presence; no private worker started".into();
    Some(record)
}

/// The whole registry.
pub async fn list(executor: &Executor) -> Response {
    let (disabled, readable) = disabled_and_readable(executor).await;
    let routes = executor.registered_routes();
    let mut records: Vec<serde_json::Value> = routes
        .iter()
        .map(|(capability, worker, site_packages)| {
            registered_record(
                executor,
                capability,
                worker,
                *site_packages,
                &disabled,
                readable,
            )
        })
        .collect();
    if let Some(record) = openmaic_record(executor, &disabled, readable) {
        records.push(record);
    }
    // Preserve declaration order while the executor limits live probes to four.
    let probes: Vec<_> = records
        .into_iter()
        .map(|record| tokio::spawn(observed_record(executor.clone(), record)))
        .collect();
    let mut capabilities = Vec::with_capacity(probes.len());
    for probe in probes {
        match probe.await {
            Ok(record) => capabilities.push(record),
            Err(_) => {
                return (
                    StatusCode::SERVICE_UNAVAILABLE,
                    "capability health observation failed",
                )
                    .into_response();
            }
        }
    }
    if let Some(record) = deeptutor_question_turn_record(executor, &disabled, readable) {
        capabilities.push(record);
    }
    // First-party data is projected through this same center, without a worker
    // handshake or qualification claims about any third-party package.
    let builtin = executor
        .store()
        .submit_wait(|conn| archeaxis_domain::template_definition::record(conn))
        .await;
    match builtin {
        Ok(Ok(record)) => capabilities.push(record),
        _ => {
            return (
                StatusCode::SERVICE_UNAVAILABLE,
                "template capability state unavailable",
            )
                .into_response();
        }
    }
    let unhealthy = capabilities
        .iter()
        .filter(|record| {
            record["health"] != "handshake_ready"
                && record["health"] != "bundled_data"
                && !(record["capability"] == DEEPTUTOR_QUESTION_TURN
                    && record["health"] == "declared")
        })
        .count();
    // Only a known record may be counted as a decision to disable; unknown state (`enabled_known:
    // false`) is not a decision. Records from other first-party sources (the bundled template
    // projection) keep their original shape and have no `enabled_known` field; they are recorded
    // decisions, so a missing field counts as known rather than dropping out of the total.
    let disabled_count = capabilities
        .iter()
        .filter(|record| record["enabled_known"] != false && record["enabled"] == false)
        .count();
    Json(json!({
        "schema": "archeaxis.capabilities/v1",
        "source": "capability routes declared at launch and registered by the Core",
        "count": capabilities.len(),
        "disabled": disabled_count,
        "enabled_known": readable,
        "unhealthy": unhealthy,
        "declared_only": false,
        "execution_verified": false,
        "declared_only_note": "live worker handshake observed; no task submitted and engine/output correctness is unverified",
        "capabilities": capabilities,
    }))
    .into_response()
}

/// One capability by its exact dot-separated name. A near miss is a 404 rather than the nearest
/// match, because a registry that guesses is worse than one that says it does not know.
pub async fn read(executor: &Executor, capability: &str) -> Response {
    read_record(executor, capability, true).await
}

async fn read_record(executor: &Executor, capability: &str, observe_health: bool) -> Response {
    if capability == archeaxis_domain::template_definition::CAPABILITY {
        return template_result(
            executor
                .store()
                .submit_wait(|conn| archeaxis_domain::template_definition::record(conn))
                .await,
        );
    }
    if capability == OPENMAIC_SCENE_BUILD {
        let (disabled, readable) = disabled_and_readable(executor).await;
        let Some(record) = openmaic_record(executor, &disabled, readable) else {
            return (
                StatusCode::NOT_FOUND,
                format!("no capability is registered as {capability}"),
            )
                .into_response();
        };
        let record = if observe_health {
            observed_record(executor.clone(), record).await
        } else {
            record
        };
        return Json(json!({
            "schema": "archeaxis.capability/v1",
            "capability": record,
        }))
        .into_response();
    }
    if capability == DEEPTUTOR_QUESTION_TURN {
        let (disabled, readable) = disabled_and_readable(executor).await;
        return match deeptutor_question_turn_record(executor, &disabled, readable) {
            Some(record) => Json(json!({
                "schema": "archeaxis.capability/v1",
                "capability": record,
            }))
            .into_response(),
            None => (
                StatusCode::NOT_FOUND,
                format!("no capability is registered as {capability}"),
            )
                .into_response(),
        };
    }
    // Registration is checked first: a capability that does not exist cannot be enabled, disabled or
    // reported, and saying "not found" is more useful than answering about its settings.
    let registered = executor
        .registered_routes()
        .iter()
        .map(|(name, worker, site_packages)| {
            (name.to_string(), worker.to_path_buf(), *site_packages)
        })
        .find(|(name, _, _)| name == capability);
    let Some((name, worker, site_packages)) = registered else {
        return (
            StatusCode::NOT_FOUND,
            format!("no capability is registered as {capability}"),
        )
            .into_response();
    };
    let (disabled, readable) = disabled_and_readable(executor).await;
    let record = registered_record(executor, &name, &worker, site_packages, &disabled, readable);
    let record = if observe_health {
        observed_record(executor.clone(), record).await
    } else {
        record
    };
    Json(json!({
        "schema": "archeaxis.capability/v1",
        "capability": record,
    }))
    .into_response()
}

/// Turn a capability on or off, and answer with the record as it now stands.
///
/// The write goes through the Core's own store, like every other canonical change, and the response
/// is re-read from the record rather than echoed from the request: a reply that repeated the request
/// would not prove the write landed.
pub async fn set_enabled(executor: &Executor, capability: &str, enabled: bool) -> Response {
    if capability == archeaxis_domain::template_definition::CAPABILITY {
        return template_result(
            executor
                .store()
                .submit_wait(move |conn| {
                    archeaxis_domain::template_definition::set_enabled(conn, enabled)
                })
                .await,
        );
    }
    let registered = (capability == OPENMAIC_SCENE_BUILD
        && executor.openmaic_node_paths().is_some())
        || (capability == DEEPTUTOR_QUESTION_TURN
            && executor.declared_deeptutor_question_turn_worker().is_some())
        || executor
            .registered_routes()
            .iter()
            .any(|(name, _, _)| *name == capability);
    if !registered {
        // Refusing an unknown capability keeps this table from accumulating rows for capabilities
        // that do not exist, which would later read as decisions about nothing.
        return (
            StatusCode::NOT_FOUND,
            format!("no capability is registered as {capability}"),
        )
            .into_response();
    }
    if capability == OPENMAIC_SCENE_BUILD {
        return match executor.set_openmaic_enabled(enabled).await {
            Ok(()) => read_record(executor, capability, false).await,
            Err(_) => (
                StatusCode::SERVICE_UNAVAILABLE,
                "the capability record could not be written",
            )
                .into_response(),
        };
    }
    let owned = capability.to_string();
    let written = executor
        .store()
        .submit_wait(move |conn| capability_settings::set_enabled(conn, &owned, enabled))
        .await;
    match written {
        // Permission changes must never start a worker for their readback.
        Ok(Ok(())) => read_record(executor, capability, false).await,
        _ => (
            StatusCode::SERVICE_UNAVAILABLE,
            "the capability record could not be written",
        )
            .into_response(),
    }
}

/// The refusal receipt for a capability whose enablement cannot be established.
///
/// `503` separates "permission unknown" from the recorded `409` conflict below and from an ordinary
/// local degradation, which is decided elsewhere and records its own outcome. The body is fixed to
/// bounded fields: it names the capability and never echoes the store error text.
pub(crate) fn settings_unavailable(capability: &str) -> Response {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(json!({
            "schema": "archeaxis.capability-refusal/v1",
            "code": "AAK-CAP-002",
            "message": format!(
                "capability {capability} cannot run: the workspace capability settings could not \
                 be read, so its permission state is unknown; execution is refused until the \
                 record is readable"
            ),
            "capability": capability,
            "capability_state": "UNKNOWN",
            "retryable": true,
        })),
    )
        .into_response()
}

/// Whether the execute path should refuse this capability.
///
/// A recorded disable is a `409` conflict with the workspace's own decision. A record that cannot
/// be read is refused with `503` and an explicit receipt: the permission state is unknown, so
/// starting a new execution would be a guess. This is only the capability switch; external
/// network, model and data use still require their own current grants, which `enabled` never
/// substitutes for.
pub async fn refusal(executor: &Executor, capability: &str) -> Option<Response> {
    let (disabled, readable) = disabled_and_readable(executor).await;
    if !readable {
        return Some(settings_unavailable(capability));
    }
    if disabled.contains(capability) {
        return Some(
            (
                StatusCode::CONFLICT,
                format!("capability {capability} is disabled in this workspace"),
            )
                .into_response(),
        );
    }
    None
}

fn template_result(
    result: Result<
        Result<serde_json::Value, archeaxis_domain::document::Error>,
        impl std::fmt::Debug,
    >,
) -> Response {
    match result {
        Ok(Ok(record)) => {
            Json(json!({"schema":"archeaxis.capability/v1","capability":record})).into_response()
        }
        Ok(Err(archeaxis_domain::document::Error::Conflict(epoch))) => (
            StatusCode::CONFLICT,
            Json(json!({"code":"TEMPLATE_STATE_CHANGED","current_epoch":epoch})),
        )
            .into_response(),
        Ok(Err(archeaxis_domain::document::Error::Invalid(message))) => (
            StatusCode::BAD_REQUEST,
            Json(json!({"code":"TEMPLATE_CHANGE_INVALID","message":message})),
        )
            .into_response(),
        _ => (
            StatusCode::SERVICE_UNAVAILABLE,
            "template capability state unavailable",
        )
            .into_response(),
    }
}

pub async fn change_template(
    executor: &Executor,
    request: archeaxis_domain::template_definition::Change,
) -> Response {
    template_result(
        executor
            .store()
            .submit_wait(move |conn| archeaxis_domain::template_definition::change(conn, &request))
            .await,
    )
}

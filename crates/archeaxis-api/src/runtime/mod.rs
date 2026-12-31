//! Owned text execution HTTP projection; never accepts executable paths over HTTP.
use archeaxis_application::executor::{Cancellation, Executor, StartError};
use axum::{
    Json, Router,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post, put},
};
use rusqlite::OptionalExtension;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::HashMap, sync::Arc};
use tokio::sync::Mutex;

mod benchmark_api;
mod character_memory;
mod colearning;
mod configuration_plans;
mod context_refusal;
mod conversation;
mod courses;
mod deeptutor_import;
mod deeptutor_question_accept;
mod deeptutor_question_turn;
mod deeptutor_teaching_feedback;
mod execution_claim;
mod execution_status_projection;
mod job_journal;
mod machine_journal;
mod material_questions;
mod model_configuration;
mod model_probe;
#[cfg(target_os = "macos")]
mod native_probe;
mod model_providers;
mod public_research;
pub mod readiness;
mod semantic;
mod semantic_classifier;
mod visual_pptx;
mod withheld;
use colearning::{machine_answer, record_correction, run_retest};

struct Active {
    request_id: String,
    /// The capability this attempt was durably admitted under; withdrawal matches on it.
    capability: String,
    cancel: Cancellation,
    faulted: bool,
}
struct MachineActive {
    attempt: u64,
    restore_epoch: String,
    cancel: Cancellation,
    accepting: bool,
}
impl MachineActive {
    /// Called while holding the registry lock shared with publication close.
    fn request_cancel(&self) -> bool {
        if !self.accepting {
            return false;
        }
        self.cancel.cancel();
        true
    }
}
struct MachineLease {
    registry: Arc<std::sync::Mutex<HashMap<String, MachineActive>>>,
    key: String,
    attempt: u64,
    cancel: Cancellation,
}
impl MachineLease {
    fn close(&self) -> Result<bool, String> {
        let mut entries = self
            .registry
            .lock()
            .map_err(|_| "machine registry unconfirmed")?;
        let entry = entries
            .get_mut(&self.key)
            .filter(|entry| entry.attempt == self.attempt)
            .ok_or("machine registry identity changed")?;
        entry.accepting = false;
        Ok(entry.cancel.is_cancelled())
    }
}
impl Drop for MachineLease {
    fn drop(&mut self) {
        // A dropped HTTP request only stops our owned worker, never a shared provider.
        self.cancel.cancel();
        if let Ok(mut entries) = self.registry.lock() {
            if entries
                .get(&self.key)
                .is_some_and(|entry| entry.attempt == self.attempt)
            {
                entries.remove(&self.key);
            }
        }
        // The durable unfinished claim remains UNKNOWN when no receipt was persisted.
    }
}

#[cfg(test)]
mod machine_cancel_registry_tests {
    use super::*;
    async fn fixture() -> (tempfile::TempDir, Runtime) {
        let dir = tempfile::tempdir().unwrap();
        let worker = dir.path().join("unused-worker");
        // Registered routes only: these tests do not launch a worker or provider.
        let executor = Executor::open_routes(
            &dir.path().join("db"),
            &dir.path().join("staging"),
            std::path::Path::new("unused-python"),
            &worker,
            &[
                ("machine.answer", worker.clone()),
                ("research.public", worker.clone()),
            ],
        )
        .await
        .unwrap();
        let runtime = Runtime {
            executor,
            active: Arc::new(Mutex::new(HashMap::new())),
            admission: Arc::new(Mutex::new(())),
            colearning_admission: Arc::new(Mutex::new(())),
            machine_active: Arc::new(std::sync::Mutex::new(HashMap::new())),
            #[cfg(target_os = "macos")]
            native_probe_slots: Default::default(),
            question_turn_active: Default::default(),
            semantic_classifier: None,
            semantic_classifier_slot: Default::default(),
        };
        (dir, runtime)
    }
    async fn enabled(runtime: Runtime, value: bool) -> Response {
        let mut headers = HeaderMap::new();
        headers.insert("x-archeaxis-actor", "human".parse().unwrap());
        set_capability_enabled(
            State(runtime),
            Path("machine.answer".into()),
            headers,
            Json(CapabilityEnabledBody { enabled: value }),
        )
        .await
    }
    fn insert(runtime: &Runtime, key: &str) -> Cancellation {
        let cancel = Cancellation::new();
        runtime.machine_active.lock().unwrap().insert(
            key.into(),
            MachineActive {
                attempt: 1,
                restore_epoch: "initial".into(),
                cancel: cancel.clone(),
                accepting: true,
            },
        );
        cancel
    }
    #[tokio::test]
    async fn machine_withdrawal_is_monotonic_scoped_and_independent_of_inference_capacity() {
        let (_dir, runtime) = fixture().await;
        let _capacity = runtime.colearning_admission.lock().await;
        let material = insert(&runtime, "material_answer_synthetic");
        let answer = insert(&runtime, "synthetic_fingerprint");
        let research = insert(&runtime, "public_research_synthetic");
        let response = tokio::time::timeout(
            std::time::Duration::from_millis(500),
            enabled(runtime.clone(), false),
        )
        .await
        .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert!(material.is_cancelled() && answer.is_cancelled());
        assert!(!research.is_cancelled());
        assert_eq!(
            enabled(runtime.clone(), true).await.status(),
            StatusCode::OK
        );
        assert!(material.is_cancelled() && answer.is_cancelled());
        assert!(!research.is_cancelled());
    }
    #[tokio::test]
    async fn machine_registration_and_publication_share_the_short_withdrawal_boundary() {
        let (_dir, runtime) = fixture().await;
        runtime
            .executor
            .store()
            .submit_wait(|conn| execution_claim::admit(conn, "claim", &json!({})))
            .await
            .unwrap()
            .unwrap();
        let guard = runtime.admission.lock().await;
        let lease = colearning::machine_lease(&runtime, "claim", "claim");
        tokio::pin!(lease);
        assert!(
            tokio::time::timeout(std::time::Duration::from_millis(30), &mut lease)
                .await
                .is_err()
        );
        // Model the settings write inside the winning withdrawal boundary.
        runtime
            .executor
            .store()
            .submit_wait(|conn| {
                archeaxis_store_sqlite::capability_settings::set_enabled(
                    conn,
                    "machine.answer",
                    false,
                )
            })
            .await
            .unwrap()
            .unwrap();
        drop(guard);
        let response = match lease.await {
            Err(response) => response,
            Ok(_) => panic!("withdrawn capability registered an old lease"),
        };
        assert_eq!(response.status(), StatusCode::CONFLICT);
        assert!(runtime.machine_active.lock().unwrap().is_empty());
        assert_eq!(
            enabled(runtime.clone(), true).await.status(),
            StatusCode::OK
        );
        let live = colearning::machine_lease(&runtime, "claim", "claim")
            .await
            .ok()
            .unwrap();
        assert!(!live.cancel.is_cancelled());
        let publication = runtime.admission.lock().await;
        assert!(!live.close().unwrap());
        let withdrawal = enabled(runtime.clone(), false);
        tokio::pin!(withdrawal);
        assert!(
            tokio::time::timeout(std::time::Duration::from_millis(30), &mut withdrawal)
                .await
                .is_err()
        );
        assert!(!live.cancel.is_cancelled());
        // The publication owner drops its lease only after its durable write.
        drop(live);
        drop(publication);
        assert_eq!(withdrawal.await.status(), StatusCode::OK);
    }
    #[tokio::test]
    async fn machine_withdrawal_store_failure_is_not_success_and_does_not_revive_tokens() {
        let (_dir, runtime) = fixture().await;
        let token = insert(&runtime, "material_answer_synthetic");
        runtime.executor.store().submit_wait(|conn| conn.execute_batch(
            "CREATE TEMP TRIGGER synthetic_settings_failure BEFORE INSERT ON capability_settings BEGIN SELECT RAISE(FAIL,'synthetic settings failure'); END"
        )).await.unwrap().unwrap();
        assert_eq!(
            enabled(runtime.clone(), false).await.status(),
            StatusCode::SERVICE_UNAVAILABLE
        );
        assert!(token.is_cancelled());
        assert_eq!(
            enabled(runtime, true).await.status(),
            StatusCode::SERVICE_UNAVAILABLE
        );
        assert!(token.is_cancelled());
    }
    #[test]
    fn closing_publish_admission_and_cancellation_are_mutually_exclusive() {
        for _ in 0..32 {
            let registry = Arc::new(std::sync::Mutex::new(HashMap::new()));
            let cancel = Cancellation::new();
            registry.lock().unwrap().insert(
                "request".to_owned(),
                MachineActive {
                    attempt: 1,
                    restore_epoch: "initial".into(),
                    cancel: cancel.clone(),
                    accepting: true,
                },
            );
            let lease = MachineLease {
                registry: registry.clone(),
                key: "request".into(),
                attempt: 1,
                cancel,
            };
            let barrier = Arc::new(std::sync::Barrier::new(2));
            let thread_barrier = barrier.clone();
            let task = std::thread::spawn(move || {
                thread_barrier.wait();
                let entries = registry.lock().unwrap();
                entries
                    .get("request")
                    .is_some_and(MachineActive::request_cancel)
            });
            barrier.wait();
            let cancelled = lease.close().unwrap();
            let accepted = task.join().unwrap();
            assert_eq!(
                cancelled, accepted,
                "accepted cancellation must prevent publication; closed publication must refuse late cancellation"
            );
        }
    }

    #[test]
    fn cancellation_is_repeatable_until_publication_closes() {
        let mut entry = MachineActive {
            attempt: 1,
            restore_epoch: "initial".into(),
            cancel: Cancellation::new(),
            accepting: false,
        };
        assert!(!entry.request_cancel());
        assert!(!entry.cancel.is_cancelled());
        entry.accepting = true;
        assert!(entry.request_cancel());
        assert!(entry.request_cancel());
        assert!(entry.cancel.is_cancelled());
        entry.accepting = false;
        assert!(!entry.request_cancel());
        assert!(entry.cancel.is_cancelled());
    }
}
async fn machine_configuration(State(runtime): State<Runtime>) -> Json<Value> {
    Json(runtime.executor.machine_configuration())
}
async fn machine_inventory(State(runtime): State<Runtime>, Json(payload): Json<Value>) -> Response {
    if !payload.as_object().is_some_and(|v| v.is_empty()) {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"error":"EMPTY_PAYLOAD_REQUIRED"})),
        )
            .into_response();
    }
    let Ok(_permit) = tokio::time::timeout(
        std::time::Duration::from_secs(2),
        runtime.colearning_admission.lock(),
    )
    .await
    else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({"error":"MODEL_PROBE_BUSY"})),
        )
            .into_response();
    };
    Json(runtime.executor.machine_inventory().await).into_response()
}
#[derive(Clone)]
struct Runtime {
    executor: Executor,
    active: Arc<Mutex<HashMap<String, Active>>>,
    admission: Arc<Mutex<()>>,
    colearning_admission: Arc<Mutex<()>>,
    machine_active: Arc<std::sync::Mutex<HashMap<String, MachineActive>>>,
    #[cfg(target_os = "macos")]
    native_probe_slots: native_probe::Registry,
    question_turn_active: deeptutor_question_turn::Registry,
    semantic_classifier: Option<crate::launch::SemanticClassifierProfile>,
    semantic_classifier_slot: Arc<Mutex<()>>,
}
pub fn router(executor: Executor) -> Router {
    router_with_semantic_classifier(executor, None)
}

pub fn router_with_semantic_classifier(
    executor: Executor,
    semantic_classifier: Option<crate::launch::SemanticClassifierProfile>,
) -> Router {
    let projections = crate::projections_base(executor.store().clone(), false);
    let router = Router::new();
    #[cfg(target_os = "macos")]
    let router = native_probe::mount(router);
    router
        .route(
            "/api/v1/research/public/search",
            post(public_research::search),
        )
        .route(
            "/api/v1/research/public/egress-grants",
            post(public_research::create_egress_grant),
        )
        .route(
            "/api/v1/research/public/egress-grants/revoke",
            post(public_research::revoke_egress_grant),
        )
        .route("/api/v1/research/public/read", post(public_research::read))
        .route("/api/v1/research/public/list", post(public_research::list))
        .route(
            "/api/v1/research/public/cancel",
            post(public_research::cancel),
        )
        .route(
            "/api/v1/research/public/materialize",
            post(public_research::materialize),
        )
        .route("/api/v1/conversation/sessions", post(conversation::create))
        .route("/api/v1/conversation/history", post(conversation::history))
        .route("/api/v1/conversation/requests", post(conversation::request))
        .route("/api/v1/conversation/cancel", post(conversation::cancel))
        .route("/api/v1/conversation/status", post(conversation::status))
        .route(
            "/api/v1/workspace/ui-state/clear-machine",
            post(machine_journal::clear),
        )
        .route(
            "/api/v1/workspace/ui-state/machine-status",
            post(machine_journal::status),
        )
        .route(
            "/api/v1/workspace/ui-state/cancel-machine",
            post(machine_journal::cancel),
        )
        .route(
            "/api/v1/workspace/ui-state/clear-job",
            post(job_journal::clear),
        )
        .route(
            "/api/v1/documents/:document_id/checks/execute",
            post(execute_document_check),
        )
        .route("/api/v1/jobs/:job_id", get(status))
        .route(
            "/api/v1/jobs/:job_id/execution-status",
            get(execution_status),
        )
        .route("/api/v1/jobs/:job_id/executions", post(execute))
        .route(
            "/api/v1/jobs/:job_id/executions/:request_id/cancel",
            post(cancel),
        )
        .route("/api/v1/jobs/:job_id/outputs/:kind", get(output))
        // R7/G1 capability surface. It lives here rather than with the projections because it reads
        // the executor's registered routes, and the executor is this router's state.
        .route("/api/v1/operation-readiness", post(readiness::read))
        .route("/api/v1/capabilities", get(capabilities))
        .route("/api/v1/capabilities/:capability", get(capability))
        .route(
            "/api/v1/capabilities/template.T3/definition",
            put(change_template_definition),
        )
        .route(
            "/api/v1/capabilities/:capability/enabled",
            put(set_capability_enabled),
        )
        // B08: typed, read-only worker-extension manifests derived at read time from the
        // routes this launch registered and the actual worker files; nothing is stored or started.
        .route("/api/v1/extensions", get(extensions))
        .route("/api/v1/extensions/:extension_id", get(extension))
        // G4: a machine answer over accepted material. It lives with the runtime router because it
        // needs the executor, and the executor is this router's state; the projection builder holds
        // only the store and cannot reach a worker.
        .route("/api/v1/machine/answers", post(machine_answer))
        .route(
            "/api/v1/material/questions",
            post(material_questions::question),
        )
        .route(
            "/api/v1/material/questions/submissions",
            post(material_questions::submit),
        )
        .route(
            "/api/v1/material/context",
            post(material_questions::context),
        )
        .route(
            "/api/v1/material/questions/cancel",
            post(material_questions::cancel),
        )
        .route(
            "/api/v1/material/questions/status",
            post(material_questions::status),
        )
        .route("/api/v1/configuration-plans", get(configuration_plans::get))
        .route(
            "/api/v1/model-configuration",
            get(model_configuration::get).put(model_configuration::put),
        )
        .route(
            "/api/v1/model-configuration/resolve",
            post(model_configuration::resolve),
        )
        .route("/api/v1/model-configuration/probe", post(model_probe::run))
        .route(
            "/api/v1/model-configuration/probe/cancel",
            post(model_probe::cancel),
        )
        // R3: read-only licensed provider registry and unified purpose resolver.
        // Neither route persists, authorizes egress or invokes a model/worker.
        .route("/api/v1/model-providers", get(model_providers::registry))
        .route(
            "/api/v1/model-providers/resolve",
            post(model_providers::resolve),
        )
        .route(
            "/api/v1/character-memory",
            get(character_memory::get).post(character_memory::apply),
        )
        .route(
            "/api/v1/character-memory/context",
            get(character_memory::context),
        )
        .route(
            "/api/v1/character-memory/export",
            get(character_memory::export),
        )
        .route("/api/v1/machine/configuration", get(machine_configuration))
        .route("/api/v1/machine/inventory", post(machine_inventory))
        // G2: Ask with citations. It needs the store and the domain search matcher, both reachable
        // from the executor, and it answers over the same material the search route answers over.
        .route("/api/v1/ask", post(ask))
        .route("/api/v1/search/semantic", post(semantic::search))
        // G4: the human half of the co-learning loop. A person marks a real error in a machine answer
        // and gives the correction; both are stored, and the correction is a candidate that only
        // human review can promote.
        .route("/api/v1/machine/corrections", post(record_correction))
        // G4: run the task again and record it against the one it retests, which is what closes the
        // loop rather than leaving the correction as an unreferenced note.
        .route("/api/v1/machine/retests", post(run_retest))
        // B04 unseen-task blind benchmark: frozen cases and cold-start trial plans.
        // Read/create only; no route invokes a model or writes a result, and the
        // legacy retest route above is untouched.
        .route(
            "/api/v1/machine/benchmark-cases",
            get(benchmark_api::list_cases).post(benchmark_api::create_case),
        )
        .route(
            "/api/v1/machine/benchmark-cases/:case_id",
            get(benchmark_api::read_case),
        )
        .route(
            "/api/v1/machine/benchmark-trials",
            get(benchmark_api::list_trials).post(benchmark_api::plan_trial),
        )
        .route(
            "/api/v1/machine/benchmark-trials/:trial_id",
            get(benchmark_api::read_trial),
        )
        .route("/api/v1/courses", get(courses::list).post(courses::create))
        .route(
            "/api/v1/learning/deeptutor/practice-import",
            post(deeptutor_import::import_practice)
                .layer(axum::extract::DefaultBodyLimit::max(65_536)),
        )
        // DeepTutor's single-question step: capture the pinned donor prompt,
        // call the declared local model, replay through the same worker and
        // persist one inert candidate Document for human review.
        .route(
            "/api/v1/learning/deeptutor/question-turn",
            post(deeptutor_question_turn::question_turn)
                .layer(axum::extract::DefaultBodyLimit::max(65_536)),
        )
        .route(
            "/api/v1/learning/deeptutor/question-turn/status",
            post(deeptutor_question_turn::status)
                .layer(axum::extract::DefaultBodyLimit::max(65_536)),
        )
        .route(
            "/api/v1/learning/deeptutor/question-turn/cancel",
            post(deeptutor_question_turn::cancel)
                .layer(axum::extract::DefaultBodyLimit::max(65_536)),
        )
        // DeepTutor's teaching-feedback step: run the pinned donor rules once
        // over a caller-declared profile snapshot and persist one inert
        // candidate Document. No model, activity, review or mastery is written.
        .route(
            "/api/v1/learning/deeptutor/teaching-feedback",
            post(deeptutor_teaching_feedback::teaching_feedback)
                .layer(axum::extract::DefaultBodyLimit::max(131_072)),
        )
        // A generated question becomes a graded question only through this
        // explicit human acceptance: the caller supplies the answer key, and
        // Core does not reuse the model's own answer as the key.
        .route(
            "/api/v1/learning/deeptutor/question-candidates/accept",
            post(deeptutor_question_accept::accept_candidate)
                .layer(axum::extract::DefaultBodyLimit::max(65_536)),
        )
        // Formal DeepTutor grading admission. Core reserves the exact client event and attempt
        // together, then runs the fixed private grader through the owned worker path, so a caller
        // cannot submit its own correctness verdict as if it had been observed by the provider.
        .route(
            "/api/v1/learning/deeptutor/practice-grade",
            post(deeptutor_import::grade_practice)
                .layer(axum::extract::DefaultBodyLimit::max(32_768)),
        )
        // Explicit operator trigger for the same terminal-only sweep the Core runs
        // periodically: it finalizes dead dispatches but never relaunches a worker.
        .route(
            "/api/v1/learning/deeptutor/practice-grade/reconcile",
            post(deeptutor_import::reconcile_grade_dispatches),
        )
        .route(
            "/api/v1/courses/openmaic/scenes",
            post(courses::create_openmaic_scene)
                .layer(axum::extract::DefaultBodyLimit::max(262_144)),
        )
        // Outline-driven scene generation: read one persisted outline and dispatch
        // by its type. A `slide` outline runs the donor slide prompt/reply/normalize
        // adapters, a `quiz` outline runs the donor quiz capture/replay adapter, and
        // both finish on the declared local model and the existing v2 scene writer.
        .route(
            "/api/v1/courses/openmaic/scenes/generate",
            post(courses::generate_openmaic_scene_from_outline)
                .layer(axum::extract::DefaultBodyLimit::max(262_144)),
        )
        // Offline outline replay: Core persists the caller-declared model reply as
        // an inert candidate Document and never invokes a model or the network.
        .route(
            "/api/v1/courses/openmaic/outlines",
            post(courses::create_openmaic_outline)
                .layer(axum::extract::DefaultBodyLimit::max(262_144)),
        )
        // Local-model generation: capture the donor prompts, call the declared
        // local model, replay the reply through the same outline worker. Only a
        // replayed CANDIDATE is persisted; no failure writes a partial candidate.
        .route(
            "/api/v1/courses/openmaic/outlines/generate",
            post(courses::generate_openmaic_outline)
                .layer(axum::extract::DefaultBodyLimit::max(262_144)),
        )
        // Interactive-mode outline generation: the donor interactive-outlines
        // prompt, the declared local model and the same bounded replay adapter.
        .route(
            "/api/v1/courses/openmaic/outlines/generate-interactive",
            post(courses::generate_openmaic_interactive_outline)
                .layer(axum::extract::DefaultBodyLimit::max(262_144)),
        )
        // Read-only package projection over already persisted scene candidates.
        // It reports recorded playability and refuses or parses nothing.
        .route(
            "/api/v1/courses/openmaic/package-projection",
            post(courses::openmaic_package_projection)
                .layer(axum::extract::DefaultBodyLimit::max(65_536)),
        )
        .route(
            "/api/v1/courses/openmaic/pptx-visual-import",
            post(visual_pptx::import).layer(axum::extract::DefaultBodyLimit::max(8192)),
        )
        .route(
            "/api/v1/courses/from-knowledge",
            post(courses::from_knowledge),
        )
        .route("/api/v1/courses/:id", get(courses::read))
        .route("/api/v1/courses/:id/render", post(courses::render))
        .route(
            "/api/v1/courses/:id/lesson-snapshot",
            post(courses::save_lesson),
        )
        .route(
            "/api/v1/courses/:id/lesson-snapshot/read",
            post(courses::read_lesson),
        )
        // G2: the vault link graph of one note. It takes the note's text rather than a path, because
        // the Core does not walk a directory and this must not be the place that starts to.
        .route("/api/v1/vault/links", post(vault_links))
        // G2: store the link graph of one note. Separated from the parse so a caller can inspect what
        // a note declares before deciding to keep it.
        .route("/api/v1/vault/links/record", post(vault_links_record))
        // R14 `POST /api/v1/vault/members` is a pure name classifier with no state or worker
        // dependency, so it is mounted by `projections_base` (see lib.rs) and both launch shapes
        // serve it. It is deliberately absent here: a second registration would be a duplicate
        // route, and the worker-less Vault exchange CLI calls this path first.
        .with_state(Runtime {
            executor,
            active: Arc::new(Mutex::new(HashMap::new())),
            admission: Arc::new(Mutex::new(())),
            colearning_admission: Arc::new(Mutex::new(())),
            machine_active: Arc::new(std::sync::Mutex::new(HashMap::new())),
            #[cfg(target_os = "macos")]
            native_probe_slots: Default::default(),
            question_turn_active: Default::default(),
            semantic_classifier,
            semantic_classifier_slot: Default::default(),
        })
        .merge(projections)
}

async fn capabilities(State(runtime): State<Runtime>) -> Response {
    crate::capabilities::list(&runtime.executor).await
}

async fn capability(State(runtime): State<Runtime>, Path(name): Path<String>) -> Response {
    crate::capabilities::read(&runtime.executor, &name).await
}

async fn extensions(State(runtime): State<Runtime>) -> Response {
    crate::extensions::list(&runtime.executor)
}

async fn extension(State(runtime): State<Runtime>, Path(extension_id): Path<String>) -> Response {
    crate::extensions::read(&runtime.executor, &extension_id)
}

async fn change_template_definition(
    State(runtime): State<Runtime>,
    headers: HeaderMap,
    Json(body): Json<archeaxis_domain::template_definition::Change>,
) -> Response {
    if crate::request_actor(&headers) != Ok("human") {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({"code":"CAPABILITY_SETTINGS_HUMAN_REQUIRED"})),
        )
            .into_response();
    }
    crate::capabilities::change_template(&runtime.executor, body).await
}

async fn set_capability_enabled(
    State(runtime): State<Runtime>,
    Path(name): Path<String>,
    headers: HeaderMap,
    Json(body): Json<CapabilityEnabledBody>,
) -> Response {
    // Capability policy belongs to the human host. Launch middleware derives
    // this actor from the bootstrap credential, overriding self-reported headers.
    if crate::request_actor(&headers) != Ok("human") {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({"code":"CAPABILITY_SETTINGS_HUMAN_REQUIRED"})),
        )
            .into_response();
    }
    // Machine/public admission, job admission and withdrawal share one short boundary: a request
    // cannot register an old lease or claim a job between withdrawal and the persisted disable,
    // and the disable handler can see every active job of the capability it is turning off.
    // Never acquire colearning_admission here: it can be held throughout inference.
    let _admission = runtime.admission.lock().await;
    if matches!(name.as_str(), "research.public" | "machine.answer") && !body.enabled {
        let Ok(entries) = runtime.machine_active.lock() else {
            return (
                StatusCode::SERVICE_UNAVAILABLE,
                Json(json!({"code":if name == "research.public" {"PUBLIC_RESEARCH_WITHDRAWAL_UNKNOWN"} else {"MACHINE_WITHDRAWAL_UNKNOWN"}})),
            )
                .into_response();
        };
        for (key, entry) in entries.iter() {
            // Only research leases use this reserved prefix; every other entry
            // is registered by colearning::machine_lease for machine.answer.
            let public = key.starts_with("public_research_");
            if public == (name == "research.public") && entry.accepting {
                entry.cancel.cancel();
            }
        }
        // Tokens are monotonic, including if persisting/readback fails. A
        // later enable authorizes new requests, never these withdrawn leases.
    }
    let response = crate::capabilities::set_enabled(&runtime.executor, &name, body.enabled).await;
    // Only a persisted disable withdraws running jobs. A failed settings write leaves them alone;
    // the finish fence still refuses any commit after a concurrent successful disable.
    if !body.enabled && response.status().is_success() {
        withdraw_active_jobs(&runtime, &name).await;
    }
    response
}

/// Cancel every ordinary job currently registered under `capability` and wait (bounded) for its
/// terminal state. The registry entry is removed by the job's cleanup task only after the terminal
/// write was attempted; a faulted entry stops waiting because it already records that persistence
/// failed. Callers hold the runtime admission lock, so no new job can register during the scan.
async fn withdraw_active_jobs(runtime: &Runtime, capability: &str) {
    let mut cancelled: Vec<(String, String)> = Vec::new();
    {
        let active = runtime.active.lock().await;
        for (job, entry) in active.iter() {
            if entry.capability == capability {
                entry.cancel.cancel();
                cancelled.push((job.clone(), entry.request_id.clone()));
            }
        }
    }
    if cancelled.is_empty() {
        return;
    }
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    loop {
        let pending = {
            let active = runtime.active.lock().await;
            active.iter().any(|(job, entry)| {
                !entry.faulted
                    && cancelled.iter().any(|(candidate, request)| {
                        candidate == job && request == &entry.request_id
                    })
            })
        };
        if !pending || std::time::Instant::now() >= deadline {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
}

/// G2: answer a question from accepted material, with the citations that make it checkable.
async fn ask(State(runtime): State<Runtime>, Json(body): Json<AskBody>) -> Response {
    if body.question.trim().is_empty() {
        return (
            StatusCode::UNPROCESSABLE_ENTITY,
            "a question is required; an answer to nothing is not an answer",
        )
            .into_response();
    }
    // Bounded so a projection cannot be turned into a full-table read by a caller, and floored at 1
    // so `limit: 0` asks for something rather than silently answering with nothing.
    let limit = body.limit.unwrap_or(20).clamp(1, 100);
    let question = body.question.clone();
    let asked = runtime
        .executor
        .store()
        .submit_wait(move |conn: &mut rusqlite::Connection| crate::ask::ask(conn, &question, limit))
        .await;
    match asked {
        Ok(Ok(document)) => Json(document).into_response(),
        Ok(Err(e)) => (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
    }
}

/// G2: classify a vault's members without reading any of them.
///
/// The gap this closes: nothing in the repository distinguished a person's notes from the vault's own
/// `.obsidian/` directory, so a directory walk had no way to tell that `workspace.json` - which
/// records a person's open panes, with **absolute paths on their disk** - is application state rather
/// than a claim about the world.
///
/// It is a pure function over names: it reads no file, touches no store, and cannot leak the contents
/// of what it classifies. An unsafe path is reported with the reason and is **not classified**, since
/// deciding what an out-of-tree path *is* would suggest it might be read.
pub(crate) async fn vault_members(Json(body): Json<VaultMembersBody>) -> Response {
    if body.members.is_empty() {
        return (
            StatusCode::UNPROCESSABLE_ENTITY,
            "members is required; classifying nothing answers nothing",
        )
            .into_response();
    }
    Json(archeaxis_domain::vault_members::classify_members(
        &body.members,
    ))
    .into_response()
}

/// G2: store one note's link graph.
///
/// This is the half `obsidian_vault_roundtrip.rs` said was missing: "no table stores a link or embed
/// relationship". The graph is now stored, **and the two things it still does not do are stated**:
/// the Core does not resolve a target by itself (the caller supplies the mapping) and it does not
/// walk a directory (it is handed one note's text at a time).
///
/// Dangling links are stored rather than dropped, because a link to a note that is not here is how a
/// reader learns the vault is incomplete.
async fn vault_links_record(
    State(runtime): State<Runtime>,
    Json(body): Json<VaultRecordBody>,
) -> Response {
    let knowledge_id = body.knowledge_id.clone();
    let markdown = body.markdown.clone();
    let resolutions = body.resolutions.clone();

    let written = runtime
        .executor
        .store()
        // One error layer, as `String`: a driver failure and "no such note" are both reasons to
        // hand back, and keeping them in one layer is what stops the call site having to unpack
        // three. The driver error is converted where it arises rather than by `?`.
        .submit_wait(
            move |conn: &mut rusqlite::Connection| -> Result<serde_json::Value, String> {
                // The declaring note has to exist, or its links would reference nothing.
                if !archeaxis_domain::vault::knowledge_exists(conn, &knowledge_id)
                    .map_err(|e| e.to_string())?
                {
                    // `Ok(Err(..))`: the outer error is the store driver's, so a missing note is a
                    // reason inside a successful transaction rather than a database failure.
                    return Err(format!("no knowledge item {knowledge_id}"));
                }
                let text = match &markdown {
                    Some(text) => text.clone(),
                    None => conn
                        .query_row(
                            "SELECT body FROM knowledge WHERE knowledge_id=?1",
                            [&knowledge_id],
                            |row| row.get::<_, String>(0),
                        )
                        .map_err(|e| e.to_string())?,
                };
                // A resolution the caller supplied is only honoured when the target really exists, so a
                // typo cannot manufacture a link to nothing.
                let mut checked: std::collections::HashMap<String, String> =
                    std::collections::HashMap::new();
                for (target, resolved) in &resolutions {
                    if archeaxis_domain::vault::knowledge_exists(conn, resolved).unwrap_or(false) {
                        checked.insert(target.clone(), resolved.clone());
                    }
                }
                let count =
                    archeaxis_domain::vault::record_links(conn, &knowledge_id, &text, |target| {
                        checked.get(target).cloned()
                    })
                    .map_err(|e| e.to_string())?;
                let stored = archeaxis_domain::vault::stored_links(conn, &knowledge_id)
                    .map_err(|e| e.to_string())?;
                let _ = count;
                Ok(stored)
            },
        )
        .await;

    // Three kinds of outcome, kept apart: the graph, a reason the note was not found, and a driver
    // failure. Flattening them was a mistake this route made twice while being written.
    let mut document: serde_json::Value = match written {
        Ok(Ok(document)) => document,
        Ok(Err(reason)) => return (StatusCode::NOT_FOUND, reason).into_response(),
        Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response(),
    };
    document["not_done_here"] = serde_json::json!([
        "resolving a target by itself: the caller supplies the name-to-item mapping, because only whoever walked the vault knows which note a link names",
        "walking a directory: the Core is handed one note's text at a time and reads no vault",
        "block reference definitions: a `^id` line is not recorded as a target",
    ]);
    Json(document).into_response()
}

/// G2: the Obsidian-style link graph of one note, as a projection.
///
/// `crates/archeaxis-archive/tests/obsidian_vault_roundtrip.rs` states that importing a vault writes
/// no anchors and that no table stores a link or embed relationship. This route reports what a note
/// declares; **persisting it is not done here**, and the response says so rather than leaving a
/// reader to assume the graph is now stored.
///
/// Text in, structure out: it reads no file, which is what keeps it inside the Core's stated
/// ingestion boundary.
async fn vault_links(State(runtime): State<Runtime>, Json(body): Json<VaultLinksBody>) -> Response {
    // Cloned because the id is used by the read closure and named again in the response.
    let requested = body.knowledge_id.clone();
    let markdown = match (body.markdown, requested.clone()) {
        (Some(text), _) => text,
        (None, Some(knowledge_id)) => {
            let wanted = knowledge_id.clone();
            let read = runtime
                .executor
                .store()
                .submit_wait(move |conn: &mut rusqlite::Connection| {
                    conn.query_row(
                        "SELECT body FROM knowledge WHERE knowledge_id=?1",
                        [&wanted],
                        |row| row.get::<_, String>(0),
                    )
                    .optional()
                })
                .await;
            match read {
                Ok(Ok(Some(text))) => text,
                Ok(Ok(None)) => {
                    return (
                        StatusCode::NOT_FOUND,
                        format!("no knowledge item {knowledge_id}"),
                    )
                        .into_response();
                }
                Ok(Err(e)) => {
                    return (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response();
                }
                Err(e) => {
                    return (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()).into_response();
                }
            }
        }
        (None, None) => {
            return (
                StatusCode::UNPROCESSABLE_ENTITY,
                "either markdown or knowledge_id is required; an empty graph answers nothing",
            )
                .into_response();
        }
    };
    let mut document = archeaxis_domain::vault::note_links(&markdown);
    document["knowledge_id"] = serde_json::json!(requested);
    Json(document).into_response()
}

fn error(status: u16, code: &str, message: &str) -> Response {
    (
        StatusCode::from_u16(status).unwrap(),
        Json(json!({"code":code,"message":message,"retryable":status==503})),
    )
        .into_response()
}
fn unavailable() -> Response {
    error(503, "AAK-WORKER-001", "execution is unavailable")
}
fn conflict() -> Response {
    error(409, "AAK-CON-002", "execution identity or payload conflict")
}
fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 200
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ExecuteBody {
    deadline_ms: u64,
    /// Ask for the recording to be split into bounded windows instead of decoded in one pass.
    ///
    /// `false` and an absent field mean the same thing — transcribe the input whole — so there is
    /// no third state to guess at. The window plan itself is not accepted from the caller: it is
    /// derived from the file's real duration inside the worker, so a request cannot describe a plan
    /// that drops audio while looking well-formed.
    #[serde(default)]
    split: bool,
    /// Ask for word-level timings as well as segment cues (R15/F10).
    ///
    /// Absent and `false` mean the same thing: the granularity every transcription already
    /// produces. Word alignment costs an extra pass, so it is asked for rather than assumed.
    #[serde(default)]
    words: bool,
}

/// `enabled` is a required boolean and unknown fields are refused.
///
/// `Option<bool>` would let `{}` mean "disable it", silently turning an empty body into the most
/// destructive of the two actions. Requiring the field means a caller has to say which it wants, and
/// `deny_unknown_fields` means a misspelled key is a `422` rather than a silent no-op.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CapabilityEnabledBody {
    enabled: bool,
}

/// The body of a machine answer request.
///
/// `knowledge_id` is required and there is no free-text context field: an answer grounded in a string
/// the caller supplied would be unverifiable, and grounding is the whole point of this route.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MachineAnswerBody {
    #[serde(default)]
    model_configuration: Option<archeaxis_domain::model_configuration::Resolved>,
    #[serde(default)]
    model: Option<String>,
    #[serde(default)]
    client_request_id: Option<String>,
    knowledge_id: String,
    question: String,
    #[serde(default)]
    response_format: Option<serde_json::Value>,
    relation_proposal: Option<archeaxis_domain::relation_proposal::RelationProposalRequest>,
    #[serde(default)]
    context_grant: Option<archeaxis_domain::context_grant::Consumption>,
    #[serde(default)]
    asset_context_grant: Option<archeaxis_domain::asset_context_grant::PacketRequest>,
    #[serde(default)]
    max_tokens: Option<u64>,
    #[serde(default)]
    timeout_s: Option<u64>,
}

/// The body of an Ask request. `limit` is optional; the query is not.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AskBody {
    question: String,
    #[serde(default)]
    limit: Option<i64>,
}

/// The body of a correction candidate.
///
/// Every field is required, including the answer the model gave and the specific error the human
/// found. A correction that omits what was wrong is not reviewable: a reviewer reading it later
/// would have to guess which part of the answer was the problem, and guessing is what review exists
/// to avoid.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CorrectionBody {
    /// Optional for legacy clients; their tuple must still match a persisted answer.
    #[serde(default)]
    answer_id: Option<String>,
    /// The knowledge item the machine was answering from.
    knowledge_id: String,
    question: String,
    /// What the model answered, carried so the pair is reviewable as a pair.
    machine_answer: String,
    /// What the human says is correct instead.
    corrected_answer: String,
    /// What specifically was wrong. Required, because "it was wrong" is not a reviewable finding.
    error_note: String,
    /// Who found it. Review is a human act, so the default is the human principal.
    #[serde(default)]
    reviewer: Option<String>,
}

/// The body of a vault member classification.
///
/// The members are relative paths the caller enumerated. The Core does not walk the directory, which
/// is why this takes a list of names rather than a root.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct VaultMembersBody {
    members: Vec<String>,
}

/// The body of a vault link record.
///
/// `resolutions` is supplied by the caller because only whoever walked the vault knows which note a
/// link name refers to. The Core does not guess it and does not read a directory: handing over a
/// mapping is what keeps the walk outside the Core while still letting it store the graph. A name
/// absent from the map is stored as an unresolved link, which is a fact about the vault.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct VaultRecordBody {
    /// The knowledge item whose body declares the links.
    knowledge_id: String,
    /// Optional parser input; the item's own body is used when this is absent.
    #[serde(default)]
    markdown: Option<String>,
    /// target-as-written -> knowledge item, for the targets the caller could resolve.
    #[serde(default)]
    resolutions: std::collections::HashMap<String, String>,
}

/// The body of a vault link parse.
///
/// Either `markdown` or `knowledge_id` is required, and giving neither is refused rather than
/// answered with an empty graph. The Core does not read a directory: a vault is walked outside it and
/// each note's text is handed over, which is why this takes text rather than a path.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct VaultLinksBody {
    #[serde(default)]
    markdown: Option<String>,
    #[serde(default)]
    knowledge_id: Option<String>,
}

/// The body of a retest: run the machine task again and record it against the one it retests.
///
/// `retest_of` is required. A retest that does not name what it retests is just another task, and
/// "did the correction help" would have no answer.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RetestBody {
    #[serde(default)]
    model_configuration: Option<archeaxis_domain::model_configuration::Resolved>,
    #[serde(default)]
    model: Option<String>,
    /// The machine task being retested.
    retest_of: String,
    /// The knowledge the retest answers from - usually the corrected item, which is why it is named
    /// separately from whatever the original task ran against.
    knowledge_id: String,
    /// The question to put again.
    question: String,
    #[serde(default)]
    response_format: Option<serde_json::Value>,
    #[serde(default)]
    context_grant: Option<archeaxis_domain::context_grant::Consumption>,
    #[serde(default)]
    asset_context_grant: Option<archeaxis_domain::asset_context_grant::PacketRequest>,
    #[serde(default)]
    max_tokens: Option<u64>,
    #[serde(default)]
    timeout_s: Option<u64>,
}

async fn execute(
    State(runtime): State<Runtime>,
    Path(job): Path<String>,
    headers: HeaderMap,
    body: Result<Json<ExecuteBody>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let body = match body {
        Ok(Json(body)) => body,
        Err(rejection) => {
            return match rejection.status().as_u16() {
                413 => error(413, "AAK-VAL-003", "request exceeds limit"),
                415 => error(415, "AAK-VAL-002", "JSON content type required"),
                _ => error(422, "AAK-VAL-001", "invalid execution request"),
            };
        }
    };
    let mut values = headers.get_all("idempotency-key").iter();
    let id = values
        .next()
        .and_then(|h| h.to_str().ok())
        .unwrap_or_default()
        .to_owned();
    if values.next().is_some()
        || !valid_id(&id)
        || !valid_id(&job)
        || body.deadline_ms == 0
        || body.deadline_ms > 300_000
    {
        return error(
            422,
            "AAK-VAL-001",
            "bounded execution identity and deadline required",
        );
    }
    let split = body.split;
    let words = body.words;
    // The accepted HTTP operation outlives a disconnected waiter, including
    // the interval between durable claim, registration and worker completion.
    tokio::spawn(async move { start(runtime, job, id, body.deadline_ms, split, words).await })
        .await
        .unwrap_or_else(|_| unavailable())
}
async fn start(
    runtime: Runtime,
    job: String,
    id: String,
    deadline: u64,
    split: bool,
    words: bool,
) -> Response {
    let _admission = runtime.admission.lock().await;
    if runtime
        .active
        .lock()
        .await
        .get(&job)
        .is_some_and(|entry| entry.faulted)
    {
        return unavailable();
    }
    let query_id = id.clone();
    let previous = runtime
        .executor
        .store()
        .submit(move |conn| {
            conn.query_row(
                "SELECT job_id,request_json,state FROM job_attempts WHERE request_id=?1",
                [query_id],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                    ))
                },
            )
            .optional()
        })
        .await;
    match previous {
        Ok(Ok(Some((old_job, request, state)))) => {
            let request: Value = match serde_json::from_str(&request) {
                Ok(r) => r,
                Err(_) => return unavailable(),
            };
            // Whether the job was split is part of the request identity: the same key must not
            // replay a whole-file receipt for a split request, or the reverse.
            let same_split = request
                .pointer("/parameters/split")
                .and_then(Value::as_bool)
                .unwrap_or(false)
                == split;
            // Word timings change what the receipt can honestly answer, so they are part of the
            // identity as well: a segment-only receipt is not an answer to a word request.
            let same_words = request
                .pointer("/parameters/words")
                .and_then(Value::as_bool)
                .unwrap_or(false)
                == words;
            return if old_job == job
                && request["deadline_ms"] == deadline
                && same_split
                && same_words
            {
                (
                    StatusCode::ACCEPTED,
                    Json(json!({"job_id":job,"request_id":id,"state":state,"replayed":true})),
                )
                    .into_response()
            } else {
                conflict()
            };
        }
        Ok(Ok(None)) => (),
        _ => return unavailable(),
    }
    let abandoned_id = id.clone();
    match runtime
        .executor
        .store()
        .submit_wait(move |conn| archeaxis_domain::ui_state::job_abandoned(conn, &abandoned_id))
        .await
    {
        Ok(Ok(false)) => (),
        Ok(Ok(true)) => {
            return (
                StatusCode::GONE,
                "request explicitly abandoned; do not replay it",
            )
                .into_response();
        }
        _ => return unavailable(),
    }
    {
        let active = runtime.active.lock().await;
        if active.contains_key(&job) {
            return conflict();
        }
        if active.len() >= 2 {
            return unavailable();
        }
    }
    let cancel = Cancellation::new();
    // The claim transaction is the single authority on capability state; there is no separate
    // pre-check whose snapshot could disagree with the claim. A recorded disable, an unreadable
    // record and any other claim failure keep their own HTTP meaning below.
    let admitted = match runtime
        .executor
        .start_splitting_admitted(&job, &id, deadline, &cancel, split, words)
        .await
    {
        Ok(admitted) => admitted,
        Err(StartError::CapabilityDisabled { capability, .. }) => {
            return job_capability_disabled_refusal(
                &runtime,
                &job,
                &id,
                &capability,
                deadline,
                split,
                words,
            )
            .await;
        }
        Err(StartError::CapabilitySettingsUnavailable { capability, .. }) => {
            return crate::capabilities::settings_unavailable(&capability);
        }
        Err(StartError::Other(_)) => {
            return error(409, "AAK-CON-003", "job cannot start in its current state");
        }
    };
    let task = admitted.task;
    runtime.active.lock().await.insert(
        job.clone(),
        Active {
            request_id: id.clone(),
            capability: admitted.capability,
            cancel,
            faulted: false,
        },
    );
    let registry = runtime.active.clone();
    let key = job.clone();
    let request = id.clone();
    let store = runtime.executor.store().clone();
    tokio::spawn(async move {
        let _outcome = task.await; // Database terminal evidence, not a returned string, owns status.
        let query = request.clone();
        let terminal = store
            .submit_wait(move |conn| -> Result<(), String> {
                let (state, wire): (String, String) = conn
                    .query_row(
                        "SELECT state,request_json FROM job_attempts WHERE request_id=?1",
                        [query],
                        |r| Ok((r.get(0)?, r.get(1)?)),
                    )
                    .map_err(|e| e.to_string())?;
                if state == "running" {
                    let request = serde_json::from_str(&wire).map_err(|e| e.to_string())?;
                    archeaxis_application::attempts::terminate(
                        conn,
                        &request,
                        "failed",
                        "Core execution ended without a terminal receipt",
                    )
                    .map_err(|e| e.to_string())?;
                }
                Ok(())
            })
            .await;
        let mut active = registry.lock().await;
        if active
            .get(&key)
            .is_some_and(|entry| entry.request_id == request)
        {
            if matches!(terminal, Ok(Ok(()))) {
                active.remove(&key);
            } else if let Some(entry) = active.get_mut(&key) {
                entry.faulted = true;
            }
        }
    });
    (
        StatusCode::ACCEPTED,
        Json(json!({"job_id":job,"request_id":id,"state":"running","replayed":false})),
    )
        .into_response()
}

/// Build the existing `AAK-CAP-001` refusal after the claim transaction reported a recorded
/// disable. Only an exact negative lookup plus no occupied durable execution may claim
/// `request_consumed: false`; otherwise the refusal says admission was not proven.
async fn job_capability_disabled_refusal(
    runtime: &Runtime,
    job: &str,
    id: &str,
    capability: &str,
    deadline: u64,
    split: bool,
    words: bool,
) -> Response {
    let capability = capability.to_owned();
    let query_capability = capability.clone();
    let query_job = job.to_owned();
    let query_id = id.to_owned();
    let refusal = runtime
        .executor
        .store()
        .submit_wait(move |conn| -> rusqlite::Result<Option<Value>> {
            let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            let row: Option<(String, String, String)> = tx
                .query_row(
                    "SELECT state,kind,input_ref FROM jobs WHERE job_id=?1",
                    [&query_job],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?;
            let Some((state, kind, source)) = row else {
                return Ok(None);
            };
            let occupied: bool = tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM job_attempts WHERE request_id=?1 OR (job_id=?2 AND state='running'))",
                rusqlite::params![query_id, query_job],
                |r| r.get(0),
            )?;
            if occupied || !matches!(state.as_str(), "queued" | "failed" | "cancelled") {
                return Ok(Some(json!({"code":"AAK-CAP-001","message":"capability disabled; admission not proven","retryable":false})));
            }
            Ok(Some(json!({"schema":"archeaxis.job-admission-refusal/v1","code":"AAK-CAP-001",
                "job_id":query_job,"request_id":query_id,"input_ref":source,"kind":kind,
                "budget":{"deadline_ms":deadline,"split":split,"words":words},
                "admission_state":"NOT_ADMITTED","request_consumed":false,"active_execution":false,
                "capability":query_capability,"enabled":false,"same_request_retry_allowed":true,
                "message":"capability disabled; exact request not admitted"})))
        })
        .await;
    match refusal {
        Ok(Ok(Some(body))) => (StatusCode::CONFLICT, Json(body)).into_response(),
        Ok(Ok(None)) => error(409, "AAK-CON-003", "job cannot start in its current state"),
        _ => unavailable(),
    }
}

async fn execution_status(State(runtime): State<Runtime>, Path(job): Path<String>) -> Response {
    if runtime
        .active
        .lock()
        .await
        .get(&job)
        .is_some_and(|entry| entry.faulted)
    {
        return unavailable();
    }
    let value = runtime
        .executor
        .store()
        .submit(move |conn| execution_status_projection::project(conn, &job))
        .await;
    match value {
        Ok(Ok(Some(value))) => Json(value).into_response(),
        Ok(Ok(None)) => error(404, "AAK-VAL-004", "job not found"),
        _ => unavailable(),
    }
}
async fn status(State(runtime): State<Runtime>, Path(job): Path<String>) -> Response {
    if runtime
        .active
        .lock()
        .await
        .get(&job)
        .is_some_and(|entry| entry.faulted)
    {
        return unavailable();
    }
    let value=runtime.executor.store().submit(move|conn|conn.query_row(
        "SELECT j.state,a.attempt,a.request_id,a.error,j.input_ref FROM jobs j LEFT JOIN job_attempts a ON a.job_id=j.job_id AND a.attempt=(SELECT MAX(attempt) FROM job_attempts WHERE job_id=j.job_id) WHERE j.job_id=?1",
        [&job],|r|Ok(json!({"job_id":job,"state":r.get::<_,String>(0)? ,"attempt":r.get::<_,Option<i64>>(1)? ,"request_id":r.get::<_,Option<String>>(2)? ,"error":r.get::<_,Option<String>>(3)? ,"input_ref":r.get::<_,String>(4)?}))).optional()).await;
    match value {
        Ok(Ok(Some(value))) => Json(value).into_response(),
        Ok(Ok(None)) => error(404, "AAK-VAL-004", "job not found"),
        _ => unavailable(),
    }
}
async fn cancel(
    State(runtime): State<Runtime>,
    Path((job, id)): Path<(String, String)>,
) -> Response {
    let active = runtime.active.lock().await;
    if let Some(entry) = active.get(&job) {
        if entry.faulted {
            return unavailable();
        }
        if entry.request_id != id {
            return conflict();
        }
    }
    let query_job = job.clone();
    let query_id = id.clone();
    let previous = runtime.executor.store().submit(move |conn| {
        conn.query_row(
            "SELECT state FROM job_attempts WHERE job_id=?1 AND request_id=?2",
            [query_job, query_id],
            |r| r.get::<_, String>(0),
        )
        .optional()
    });
    let request_cancel = |entry: &Active| {
        entry.cancel.cancel();
        (
            StatusCode::ACCEPTED,
            Json(json!({"job_id":job,"request_id":id,"cancel_requested":true})),
        )
            .into_response()
    };
    // 已登记的取消不能等待繁忙的数据库队列；超时仅确认收到取消请求，
    // 不把未知状态当作已结束。空闲时仍优先回读已持久化的终态。
    let previous = if let Some(entry) = active.get(&job) {
        match tokio::time::timeout(std::time::Duration::from_millis(25), previous).await {
            Ok(previous) => previous,
            Err(_) => return request_cancel(entry),
        }
    } else {
        previous.await
    };
    match previous {
        Ok(Ok(Some(state))) if state != "running" => {
            Json(json!({"job_id":job,"request_id":id,"state":state,"cancel_requested":false}))
                .into_response()
        }
        Ok(Ok(Some(_))) => match active.get(&job) {
            Some(entry) => request_cancel(entry),
            None => unavailable(),
        },
        Ok(Ok(None)) => error(404, "AAK-VAL-004", "execution not found"),
        _ => unavailable(),
    }
}
async fn output(
    State(runtime): State<Runtime>,
    Path((job, kind)): Path<(String, String)>,
) -> Response {
    let value=runtime.executor.store().submit(move|conn|conn.query_row(
        "SELECT metadata_json,content FROM job_outputs WHERE job_id=?1 AND kind=?2 AND attempt=(SELECT MAX(attempt) FROM job_attempts WHERE job_id=?1)",
        [job,kind],|r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?))).optional()).await;
    match value {
        Ok(Ok(Some((metadata, content)))) => match serde_json::from_str::<Value>(&metadata) {
            Ok(metadata) => Json(json!({"metadata":metadata,"content":content})).into_response(),
            Err(_) => unavailable(),
        },
        Ok(Ok(None)) => error(404, "AAK-VAL-004", "output not found"),
        _ => unavailable(),
    }
}

async fn execute_document_check(
    State(runtime): State<Runtime>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(body): Json<crate::documents::CheckExecuteBody>,
) -> Response {
    crate::documents::execute_runtime_check(runtime.executor, id, headers, body).await
}

#[cfg(test)]
mod cancel_terminal_tests {
    use super::*;
    use archeaxis_application::{attempts, jobs};
    use archeaxis_domain::source::{self, ImportOutcome};

    async fn fixture(faulted: bool) -> (tempfile::TempDir, Runtime, Cancellation) {
        let dir = tempfile::tempdir().unwrap();
        // No worker is launched: the regression exercises only the durable/active boundary.
        let executor = Executor::open(
            &dir.path().join("db.sqlite"),
            &dir.path().join("staging"),
            std::path::Path::new("unused-python"),
            std::path::Path::new("unused-worker"),
        )
        .await
        .unwrap();
        executor
            .store()
            .submit(|conn| {
                let source =
                    match source::import_source(conn, b"cancel fixture", "fixture.txt", None)
                        .unwrap()
                    {
                        ImportOutcome::Imported { source_id, .. } => source_id,
                        _ => unreachable!(),
                    };
                jobs::enqueue(conn, "job", "text", &source).unwrap();
                let request = attempts::claim(conn, "job", "request", 5000).unwrap();
                attempts::terminate(conn, &request, "cancelled", "owned cancellation").unwrap();
            })
            .await
            .unwrap();
        let token = Cancellation::new();
        let runtime = Runtime {
            executor,
            active: Arc::new(Mutex::new(HashMap::from([(
                "job".into(),
                Active {
                    request_id: "request".into(),
                    capability: "text.extract".into(),
                    cancel: token.clone(),
                    faulted,
                },
            )]))),
            admission: Arc::new(Mutex::new(())),
            colearning_admission: Arc::new(Mutex::new(())),
            machine_active: Arc::new(std::sync::Mutex::new(HashMap::new())),
            #[cfg(target_os = "macos")]
            native_probe_slots: Default::default(),
            question_turn_active: Default::default(),
            semantic_classifier: None,
            semantic_classifier_slot: Default::default(),
        };
        (dir, runtime, token)
    }

    #[tokio::test]
    async fn terminal_receipt_wins_over_lingering_active_registration() {
        let (_dir, runtime, token) = fixture(false).await;
        let response = cancel(State(runtime), Path(("job".into(), "request".into()))).await;
        assert_eq!(response.status(), StatusCode::OK);
        let body = axum::body::to_bytes(response.into_body(), 65536)
            .await
            .unwrap();
        let body: Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(body["state"], "cancelled");
        assert_eq!(body["cancel_requested"], false);
        assert!(
            !token.is_cancelled(),
            "Terminal execution must not receive a new cancellation"
        );
    }

    #[tokio::test]
    async fn active_identity_and_fault_guards_remain_closed() {
        for (faulted, request, expected) in [
            (false, "other", StatusCode::CONFLICT),
            (true, "request", StatusCode::SERVICE_UNAVAILABLE),
        ] {
            let (_dir, runtime, token) = fixture(faulted).await;
            let response = cancel(State(runtime), Path(("job".into(), request.into()))).await;
            assert_eq!(response.status(), expected);
            assert!(!token.is_cancelled());
        }
    }
}

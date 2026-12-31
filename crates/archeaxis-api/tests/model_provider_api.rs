//! R3/R4 real-Core HTTP + SQLite tests for the licensed provider registry and purpose resolver.
//! Synthetic data only: no real model, SDK request, network or credential is used.
use archeaxis_application::executor::Executor;
use archeaxis_store_sqlite::writer::Store;
use axum::{body::Body, http::Request};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use tower::ServiceExt;

const RESOLVE_CASES: &str =
    include_str!("../../../config/model-providers/test-fixtures/resolve-boundary-cases.json");
const INDEX_EMBEDDING: &str = "text-embedding-qwen3-embedding-0.6b";

/// Real Core responses captured once from this same test setup; the API test asserts live
/// responses equal them and the Python/Node contract test validates them with the generated
/// TypeScript DTO validator.
fn captured(name: &str) -> Value {
    let text = match name {
        "registry" => {
            include_str!("../../../config/model-providers/test-fixtures/captured/registry.json")
        }
        "resolve-answer-deep" => include_str!(
            "../../../config/model-providers/test-fixtures/captured/resolve-answer-deep.json"
        ),
        "resolve-speech-fast" => include_str!(
            "../../../config/model-providers/test-fixtures/captured/resolve-speech-fast.json"
        ),
        "resolve-document-check-deep" => include_str!(
            "../../../config/model-providers/test-fixtures/captured/resolve-document-check-deep.json"
        ),
        "resolve-embedding-no-binding" => include_str!(
            "../../../config/model-providers/test-fixtures/captured/resolve-embedding-no-binding.json"
        ),
        "resolve-answer-deep-v1-bound" => include_str!(
            "../../../config/model-providers/test-fixtures/captured/resolve-answer-deep-v1-bound.json"
        ),
        "resolve-embedding-preserved" => include_str!(
            "../../../config/model-providers/test-fixtures/captured/resolve-embedding-preserved.json"
        ),
        "rejection-request-invalid" => include_str!(
            "../../../config/model-providers/test-fixtures/captured/rejection-request-invalid.json"
        ),
        "rejection-cross-identity" => include_str!(
            "../../../config/model-providers/test-fixtures/captured/rejection-cross-identity.json"
        ),
        "rejection-embedding-legacy-conflict" => include_str!(
            "../../../config/model-providers/test-fixtures/captured/rejection-embedding-legacy-conflict.json"
        ),
        other => panic!("unknown captured fixture {other}"),
    };
    serde_json::from_str(text).expect("captured fixture is JSON")
}

async fn call(
    app: &axum::Router,
    method: &str,
    path: &str,
    actor: &str,
    body: Value,
) -> (u16, Value) {
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .method(method)
                .uri(path)
                .header("content-type", "application/json")
                .header("x-archeaxis-actor", actor)
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status().as_u16();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

fn python() -> PathBuf {
    PathBuf::from(std::env::var_os("ARCHEAXIS_PYTHON").expect("declared Python"))
}
fn worker() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../services/python-workers/transport/text_ndjson.py")
}
async fn core(db: &Path, staging: &Path) -> axum::Router {
    let executor = Executor::open(db, staging, &python(), &worker())
        .await
        .unwrap();
    archeaxis_api::runtime::router(executor)
}

fn configuration(identity: &Value, embedding_model: &str) -> Value {
    json!({
        "schema": "archeaxis.model-configuration/v1",
        "revision": 0,
        "workspace_id": identity["workspace_id"],
        "restore_epoch": identity["restore_epoch"],
        "profiles": {
            "local-text": {
                "endpoint": "http://127.0.0.1:1234/v1", "protocol": "openai",
                "model": "synthetic-answer-model", "credential_ref": null,
                "max_tokens": 2048, "timeout_s": 30
            },
            "local-embed": {
                "endpoint": "http://127.0.0.1:1234/v1", "protocol": "openai",
                "model": embedding_model, "credential_ref": null,
                "max_tokens": 2048, "timeout_s": 30
            }
        },
        "bindings": [
            {"purpose": "answer", "lane": "deep", "profile_id": "local-text"},
            {"purpose": "embedding", "lane": "deep", "profile_id": "local-embed"}
        ]
    })
}

/// Direct SQLite access used only to simulate an unreadable stored row / a failed permission read.
/// The Core remains the only writer in the product; this is test fault injection on its DB file.
fn inject(db: &Path, sql: &str) {
    let conn = rusqlite::Connection::open(db).unwrap();
    conn.busy_timeout(std::time::Duration::from_secs(5))
        .unwrap();
    conn.execute_batch(sql).unwrap();
}

/// Read-only structural snapshot taken through the Core's own serialized writer connection.
/// `total_changes()` is per connection, so it must be read through that same Core connection to
/// observe any write the HTTP handler performed. `capability_settings` is `-1` while its table is
/// temporarily renamed by the gate-failure fault injection.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct CoreCounts {
    changes: i64,
    identity: i64,
    workspace_meta: i64,
    capability_settings: i64,
    jobs: i64,
    job_attempts: i64,
    review_events: i64,
    knowledge: i64,
}
async fn core_counts(store: &Store) -> CoreCounts {
    store
        .submit_wait(|conn| {
            let changes: i64 = conn.query_row("SELECT total_changes()", [], |r| r.get(0))?;
            let identity: i64 = conn.query_row(
                "SELECT count(*) FROM workspace_meta WHERE key='ui_workspace_identity_v1'",
                [],
                |r| r.get(0),
            )?;
            let workspace_meta: i64 =
                conn.query_row("SELECT count(*) FROM workspace_meta", [], |r| r.get(0))?;
            let capability_settings: i64 = conn
                .query_row("SELECT count(*) FROM capability_settings", [], |r| r.get(0))
                .unwrap_or(-1);
            let jobs: i64 = conn.query_row("SELECT count(*) FROM jobs", [], |r| r.get(0))?;
            let job_attempts: i64 =
                conn.query_row("SELECT count(*) FROM job_attempts", [], |r| r.get(0))?;
            let review_events: i64 =
                conn.query_row("SELECT count(*) FROM review_events", [], |r| r.get(0))?;
            let knowledge: i64 =
                conn.query_row("SELECT count(*) FROM knowledge", [], |r| r.get(0))?;
            Ok::<_, rusqlite::Error>(CoreCounts {
                changes,
                identity,
                workspace_meta,
                capability_settings,
                jobs,
                job_attempts,
                review_events,
                knowledge,
            })
        })
        .await
        .unwrap()
        .unwrap()
}
/// Fields that must not move even when a fault injection has temporarily hidden a table.
fn read_only_fields(counts: &CoreCounts) -> (i64, i64, i64, i64, i64, i64, i64) {
    (
        counts.changes,
        counts.identity,
        counts.workspace_meta,
        counts.jobs,
        counts.job_attempts,
        counts.review_events,
        counts.knowledge,
    )
}

#[tokio::test]
async fn fresh_db_p19_reads_fail_closed_with_zero_sql_writes_and_initialized_reads_stay_read_only()
{
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("db");
    let staging = dir.path().join("staging");
    let executor = Executor::open(&db, &staging, &python(), &worker())
        .await
        .unwrap();
    let store = executor.store().clone();
    let app = archeaxis_api::runtime::router(executor);

    let fresh = core_counts(&store).await;
    assert_eq!(
        fresh.identity, 0,
        "a fresh DB has no ui_workspace_identity_v1 row"
    );

    // ---- fresh DB: registry reads zero DB state; resolve fails closed 503 and writes nothing ----
    let (status, registry) =
        call(&app, "GET", "/api/v1/model-providers", "machine", json!({})).await;
    assert_eq!(status, 200);
    assert_eq!(registry, captured("registry"));
    assert_eq!(
        core_counts(&store).await,
        fresh,
        "GET model-providers must not touch SQLite"
    );

    let fresh_resolve_bodies = [
        json!({"purpose": "answer", "lane": "deep"}),
        json!({"purpose": "answer", "lane": "fast"}),
        json!({"purpose": "embedding", "lane": "deep"}),
        json!({"purpose": "embedding", "lane": "fast"}),
        json!({"purpose": "speech", "lane": "fast"}),
        json!({"purpose": "embedding", "lane": "deep", "model": "lmstudio/not-a-registered-model"}),
        json!({"purpose": "answer", "lane": "deep", "model": "mystery/unknown-provider"}),
        json!({"purpose": "embedding", "lane": "deep", "fallback_mode": "explicit",
               "fallback": ["openai/text-embedding-3-small"]}),
    ];
    for body in fresh_resolve_bodies {
        let (status, err) = call(
            &app,
            "POST",
            "/api/v1/model-providers/resolve",
            "human",
            body.clone(),
        )
        .await;
        assert_eq!(status, 503, "fresh DB body {body} answered {err}");
        assert_eq!(err["error"], "MODEL_CONFIGURATION_UNAVAILABLE");
        assert!(!err.to_string().contains("ui_workspace_identity_v1"));
        assert_eq!(
            core_counts(&store).await,
            fresh,
            "fresh DB resolve must not write identity/config/jobs/audit rows: {body}"
        );
    }
    // Invalid requests are refused at the boundary (422) before any state read and write nothing.
    for body in [
        json!({"purpose": "answer"}),
        json!({"purpose": "answer", "lane": "deep", "fallback_mode": "explicit",
               "fallback": ["openai/m0", "openai/m1", "openai/m2", "openai/m3", "openai/m4",
                            "openai/m5", "openai/m6", "openai/m7", "openai/m8"]}),
        json!({"purpose": "answer", "lane": "deep", "allow_fallback": true}),
    ] {
        let (status, err) = call(
            &app,
            "POST",
            "/api/v1/model-providers/resolve",
            "human",
            body.clone(),
        )
        .await;
        assert_eq!(status, 422, "body {body} answered {err}");
        assert_eq!(err["error"], "MODEL_RESOLVE_REQUEST_INVALID");
        assert_eq!(
            core_counts(&store).await,
            fresh,
            "invalid resolve wrote state: {body}"
        );
    }

    // ---- existing v1 GET actively initializes the workspace (unchanged old behavior) ----
    let (status, initial) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(initial["revision"], 0);
    let initialized = core_counts(&store).await;
    assert_eq!(
        initialized.identity, 1,
        "the v1 GET initialized the workspace identity once"
    );
    assert_eq!(
        initialized.changes,
        fresh.changes + 1,
        "exactly one identity INSERT"
    );
    assert!(initialized.workspace_meta > fresh.workspace_meta);

    // Initialized but no config row, no embedding binding: every P19 read is zero-write.
    let unconfigured = [
        json!({"purpose": "answer", "lane": "deep"}),
        json!({"purpose": "embedding", "lane": "deep"}),
        json!({"purpose": "speech", "lane": "fast"}),
        json!({"purpose": "answer", "lane": "deep", "model": "lmstudio/not-a-registered-model"}),
        json!({"purpose": "answer", "lane": "deep", "allow_fallback": true}),
    ];
    for body in unconfigured {
        let (status, response) = call(
            &app,
            "POST",
            "/api/v1/model-providers/resolve",
            "human",
            body.clone(),
        )
        .await;
        assert!(
            status == 200 || status == 422,
            "body {body} answered {status} {response}"
        );
        assert_eq!(
            core_counts(&store).await,
            initialized,
            "unbound resolve wrote state: {body}"
        );
    }
    assert_eq!(
        call(&app, "GET", "/api/v1/model-providers", "human", json!({}))
            .await
            .0,
        200
    );
    assert_eq!(
        call(
            &app,
            "GET",
            "/api/v1/model-configuration",
            "human",
            json!({})
        )
        .await,
        (200, initial.clone())
    );
    assert_eq!(
        core_counts(&store).await,
        initialized,
        "initialized GET model-configuration wrote state"
    );

    // ---- configured with the complete fixed embedding binding: reads succeed and stay zero-write ----
    let logical = configuration(&initial, INDEX_EMBEDDING);
    let save = json!({"expected_revision": 0, "configuration": logical});
    let (status, saved) = call(
        &app,
        "PUT",
        "/api/v1/model-configuration",
        "human",
        save.clone(),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(saved["revision"], 1);
    let bound = core_counts(&store).await;
    assert_eq!(
        bound.changes,
        initialized.changes + 1,
        "the explicit PUT is the only write"
    );
    assert_eq!(bound.identity, 1);

    let (status, config_after) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(config_after["revision"], 1);
    assert_eq!(
        core_counts(&store).await,
        bound,
        "v1 GET after configuration wrote state"
    );

    let read_bodies = [
        json!({"purpose": "answer", "lane": "deep"}),
        json!({"purpose": "embedding", "lane": "deep"}),
        json!({"purpose": "embedding", "lane": "fast"}),
        json!({"purpose": "document_check", "lane": "deep"}),
        json!({"purpose": "embedding", "lane": "deep", "model": "lmstudio/not-a-registered-model"}),
        json!({"purpose": "embedding", "lane": "deep", "fallback_mode": "explicit",
               "fallback": ["openai/text-embedding-3-small"]}),
        json!({"purpose": "embedding", "lane": "deep", "fallback_mode": "explicit",
               "fallback": ["lmstudio/text-embedding-qwen3-embedding-0.6b"]}),
    ];
    for body in read_bodies {
        let (status, response) = call(
            &app,
            "POST",
            "/api/v1/model-providers/resolve",
            "human",
            body.clone(),
        )
        .await;
        assert!(
            matches!(status, 200 | 409 | 422),
            "body {body} answered {status} {response}"
        );
        assert_eq!(
            core_counts(&store).await,
            bound,
            "configured resolve wrote state: {body}"
        );
    }
    let (status, preserved) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose": "embedding", "lane": "deep"}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(preserved["embedding_identity"]["preserved"], true);
    assert_eq!(preserved["embedding_identity"]["index_persisted"], false);
    assert_eq!(
        core_counts(&store).await,
        bound,
        "successful preserved embedding resolve wrote state"
    );
    let (status, _) = call(&app, "GET", "/api/v1/model-providers", "machine", json!({})).await;
    assert_eq!(status, 200);
    assert_eq!(
        core_counts(&store).await,
        bound,
        "configured GET model-providers wrote state"
    );

    // A refused human-only PUT (machine actor) must not write or create any row.
    let mut stale = logical.clone();
    stale["revision"] = json!(1);
    let (status, _) = call(
        &app,
        "PUT",
        "/api/v1/model-configuration",
        "machine",
        json!({"expected_revision": 1, "configuration": stale}),
    )
    .await;
    assert_eq!(status, 403);
    assert_eq!(
        core_counts(&store).await,
        bound,
        "unauthorized PUT wrote state"
    );

    // ---- capability gate read: zero write on both success and fail-closed refusal ----
    let before_gate = core_counts(&store).await;
    inject(
        &db,
        "ALTER TABLE capability_settings RENAME TO capability_settings_r41_unavailable",
    );
    for (body, gate) in [
        (
            json!({"purpose": "answer", "lane": "deep"}),
            "machine.answer",
        ),
        (
            json!({"purpose": "embedding", "lane": "deep"}),
            "search.semantic",
        ),
    ] {
        let (status, err) = call(
            &app,
            "POST",
            "/api/v1/model-providers/resolve",
            "human",
            body.clone(),
        )
        .await;
        assert_eq!(status, 503, "body {body} answered {err}");
        assert_eq!(err["error"], "MODEL_CAPABILITY_GATE_UNAVAILABLE");
        assert!(!err.to_string().contains(gate));
        let during = core_counts(&store).await;
        assert_eq!(
            read_only_fields(&during),
            read_only_fields(&before_gate),
            "failed gate read wrote state for {body}"
        );
        assert_eq!(
            during.capability_settings, -1,
            "table is hidden during the fault injection"
        );
    }
    inject(
        &db,
        "ALTER TABLE capability_settings_r41_unavailable RENAME TO capability_settings",
    );
    let after_gate = core_counts(&store).await;
    assert_eq!(
        after_gate, before_gate,
        "gate fail-closed must leave all state unchanged"
    );
    let (status, preserved_again) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose": "embedding", "lane": "deep"}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(preserved_again, preserved);
    assert_eq!(
        core_counts(&store).await,
        before_gate,
        "gate read on success wrote state"
    );
}

#[tokio::test]
async fn registry_resolver_v1_configuration_and_sqlite_restart_stay_consistent_without_real_calls()
{
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("db");
    let staging = dir.path().join("staging");
    let app = core(&db, &staging).await;

    // ---- registry: read-only, licensed, honest about installation and 8 upstream + 1 local duplicate ----
    let (status, registry) = call(&app, "GET", "/api/v1/model-providers", "human", json!({})).await;
    assert_eq!(status, 200);
    assert_eq!(
        registry,
        captured("registry"),
        "live registry equals the captured real-Core response"
    );
    assert_eq!(registry["schema"], "archeaxis.model-provider-registry/v1");
    assert_eq!(
        registry["catalog"]["commit"],
        "6db105e3e575aae1e969d04e8d0c827e26f1f48a"
    );
    assert_eq!(registry["catalog"]["license"], "MIT");
    assert_eq!(
        registry["catalog"]["source_files"]
            .as_array()
            .unwrap()
            .len(),
        8
    );
    assert_eq!(
        registry["catalog"]["local_duplicates"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    let duplicate = &registry["catalog"]["local_duplicates"][0];
    assert_eq!(duplicate["path"], "providers.json");
    assert_eq!(duplicate["local_duplicate_of"], "data/providers.json");
    assert_eq!(duplicate["vendored_as"], "upstream/providers.json");
    let data_providers = registry["catalog"]["source_files"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["path"] == "data/providers.json")
        .unwrap();
    assert_eq!(duplicate["blob"], data_providers["blob"]);
    assert_eq!(duplicate["sha256"], data_providers["sha256"]);
    assert!(
        !registry["catalog"]["source_files"]
            .as_array()
            .unwrap()
            .iter()
            .any(|f| f["path"] == "providers.json")
    );
    assert_eq!(registry["providers"].as_array().unwrap().len(), 6);
    assert_eq!(registry["purposes"].as_array().unwrap().len(), 7);
    assert_eq!(registry["policy"]["read_only"], true);
    assert_eq!(registry["policy"]["auto_enable"], false);
    assert_eq!(registry["policy"]["real_calls"], false);
    assert_eq!(registry["sdk_pins"]["openai"]["installed"], false);
    assert_eq!(registry["sdk_pins"]["openai"]["version"], "3.76.1");
    assert_eq!(registry["sdk_pins"]["lmstudio"]["installed"], false);
    assert_eq!(registry["sdk_pins"]["lmstudio"]["version"], "2.0.0");
    assert_eq!(registry["sdk_pins"]["local-kokoro"], Value::Null);
    let serialized = registry.to_string();
    for forbidden in ["pricing", "perMillionTokens", "apiKey", "baseUrl"] {
        assert!(
            !serialized.contains(forbidden),
            "registry response leaked {forbidden}"
        );
    }
    // Historical research prices are not real-time prices; links are provenance, not credentials.
    let notes = registry["policy"]["notes"].to_string().to_lowercase();
    assert!(notes.contains("not a real-time price"));
    assert!(notes.contains("not api keys or credentials"));
    // Read-only metadata needs no human-only guard; a machine actor reads the same snapshot.
    let (status, machine_registry) =
        call(&app, "GET", "/api/v1/model-providers", "machine", json!({})).await;
    assert_eq!(status, 200);
    assert_eq!(machine_registry, registry);

    // R4.1: the resolver no longer initializes a fresh DB (see the dedicated zero-write test).
    // The existing v1 GET keeps its old active-initialization behavior; use it as the explicit
    // test setup so the resolver reads the revision-0 configuration.
    let (status, initial_config) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(initial_config["revision"], 0);

    // ---- resolver: positive routes across purposes, all NOT_WIRED, with honest readiness ----
    let (status, answer) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose": "answer", "lane": "deep"}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(
        answer,
        captured("resolve-answer-deep"),
        "live answer route equals the captured real-Core response"
    );
    assert_eq!(answer["schema"], "archeaxis.model-provider-resolution/v1");
    assert_eq!(answer["model"]["id"], "openai/gpt-5");
    assert_eq!(answer["provider"]["id"], "openai");
    assert_eq!(answer["required_capability"], "text");
    assert_eq!(answer["execution"]["state"], "NOT_WIRED");
    assert_eq!(answer["execution"]["invoked"], false);
    assert_eq!(answer["execution"]["real_calls"], 0);
    assert_eq!(answer["execution"]["sdk_installed"], false);
    assert_eq!(answer["sdk"]["version"], "3.76.1");
    assert_eq!(answer["sdk"]["license"], "Apache-2.0");
    assert_eq!(answer["authorization"], "NOT_GRANTED");
    assert_eq!(answer["fallback"]["mode"], "none");
    assert_eq!(answer["fallback"]["candidates"], json!([]));
    assert_eq!(answer["fallback"]["attempted"], json!([]));
    assert_eq!(answer["embedding_identity"], Value::Null);
    // Four states are separately visible: registered, SDK not installed, not wired, not granted.
    assert_eq!(answer["readiness"]["registered"], true);
    assert_eq!(answer["readiness"]["sdk_pin_required"], true);
    assert_eq!(answer["readiness"]["sdk_installed"], false);
    assert_eq!(answer["readiness"]["execution"], "NOT_WIRED");
    assert_eq!(answer["readiness"]["wired"], false);
    assert_eq!(answer["readiness"]["authorization"], "NOT_GRANTED");
    assert_eq!(answer["readiness"]["invoked"], false);
    assert_eq!(answer["readiness"]["real_calls"], 0);
    assert_eq!(
        answer["readiness"]["classification"],
        json!([
            "REGISTERED",
            "SDK_NOT_INSTALLED",
            "NOT_WIRED",
            "NOT_GRANTED"
        ])
    );
    // Legacy unification step one: no v1 binding yet, the known answer gate is read as ENABLED,
    // and no endpoint/credential is exposed.
    assert_eq!(
        answer["legacy_configuration"]["source"],
        "v1_model_configuration"
    );
    assert_eq!(answer["legacy_configuration"]["read"], true);
    assert_eq!(answer["legacy_configuration"]["revision"], 0);
    assert_eq!(answer["legacy_configuration"]["v1_purpose"], "answer");
    assert_eq!(answer["legacy_configuration"]["binding_present"], false);
    assert_eq!(answer["legacy_configuration"]["profile_id"], Value::Null);
    assert_eq!(answer["legacy_configuration"]["credential_bound"], false);
    assert_eq!(
        answer["legacy_configuration"]["protocol_match"],
        Value::Null
    );
    assert_eq!(answer["legacy_configuration"]["model_match"], Value::Null);
    assert_eq!(
        answer["legacy_configuration"]["permission_gate"],
        "machine.answer"
    );
    assert_eq!(
        answer["legacy_configuration"]["permission_gate_state"],
        "ENABLED"
    );
    assert_eq!(answer["legacy_configuration"]["execution"], "NOT_WIRED");
    assert!(!answer.to_string().contains("127.0.0.1"));
    assert!(!answer.to_string().contains("aak_cred_"));

    let (status, speech) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose": "speech", "lane": "fast"}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(speech, captured("resolve-speech-fast"));
    assert_eq!(speech["provider"]["id"], "local-kokoro");
    assert_eq!(speech["provider"]["adapter"], "existing-local-kokoro");
    assert_eq!(speech["required_capability"], "speech");
    assert_eq!(speech["sdk"], Value::Null);
    assert_eq!(speech["execution"]["state"], "EXISTING_CHANNEL_NOT_WIRED");
    assert_eq!(speech["execution"]["invoked"], false);
    // No SDK at all is distinguished from a registered-but-uninstalled SDK.
    assert_eq!(speech["readiness"]["sdk_pin_required"], false);
    assert_eq!(speech["readiness"]["sdk_installed"], false);
    assert_eq!(
        speech["readiness"]["classification"],
        json!([
            "REGISTERED",
            "SDK_NOT_APPLICABLE",
            "EXISTING_CHANNEL_NOT_WIRED",
            "NOT_GRANTED"
        ])
    );
    assert_eq!(speech["legacy_configuration"]["v1_purpose"], "none");
    assert_eq!(speech["legacy_configuration"]["binding_present"], false);
    assert_eq!(
        speech["legacy_configuration"]["permission_gate"],
        Value::Null
    );
    assert_eq!(
        speech["legacy_configuration"]["permission_gate_state"],
        "NO_KNOWN_GATE"
    );
    assert_eq!(
        speech["legacy_configuration"]["execution"],
        "EXISTING_CHANNEL_NOT_WIRED"
    );

    let (status, check) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose": "document_check", "lane": "deep"}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(check, captured("resolve-document-check-deep"));
    assert_eq!(check["provider"]["id"], "gemini");
    assert_eq!(check["execution"]["state"], "NOT_WIRED");
    assert_eq!(check["execution"]["real_calls"], 0);
    assert_eq!(
        check["legacy_configuration"]["v1_purpose"],
        "document_check"
    );
    assert_eq!(check["legacy_configuration"]["binding_present"], false);
    assert_eq!(
        check["legacy_configuration"]["permission_gate"],
        Value::Null
    );
    assert_eq!(
        check["legacy_configuration"]["permission_gate_state"],
        "NO_KNOWN_GATE"
    );
    assert!(!check["readiness"]["wired"].as_bool().unwrap());

    // Embedding without any v1 binding: fixed actual identity resolves, but preserved=false and
    // no migration is claimed (R4 correction).
    let (status, embedding) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose": "embedding", "lane": "deep"}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(embedding, captured("resolve-embedding-no-binding"));
    assert_eq!(embedding["model"]["model_id"], INDEX_EMBEDDING);
    assert_eq!(
        embedding["execution"]["state"],
        "EXISTING_CHANNEL_NOT_WIRED"
    );
    assert_eq!(embedding["embedding_identity"]["preserved"], false);
    assert_eq!(
        embedding["embedding_identity"]["existing_model_id"],
        Value::Null
    );
    assert_eq!(
        embedding["embedding_identity"]["index_model_id"],
        INDEX_EMBEDDING
    );
    assert_eq!(
        embedding["embedding_identity"]["state"],
        "NO_EXISTING_BINDING"
    );
    assert_eq!(
        embedding["embedding_identity"]["migration"],
        "NOT_PERFORMED"
    );
    assert_eq!(embedding["embedding_identity"]["index_persisted"], false);
    assert_eq!(embedding["embedding_identity"]["dimension"], "UNKNOWN");
    assert_eq!(
        embedding["embedding_identity"]["model_version"],
        "UNVERIFIED"
    );
    assert_eq!(
        embedding["embedding_identity"]["identity_basis"],
        "NO_V1_BINDING"
    );
    assert_eq!(embedding["legacy_configuration"]["v1_purpose"], "embedding");
    assert_eq!(embedding["legacy_configuration"]["binding_present"], false);
    assert_eq!(
        embedding["legacy_configuration"]["permission_gate"],
        "search.semantic"
    );
    assert_eq!(
        embedding["legacy_configuration"]["permission_gate_state"],
        "ENABLED"
    );
    assert_eq!(
        embedding["readiness"]["classification"],
        json!([
            "REGISTERED",
            "SDK_NOT_INSTALLED",
            "EXISTING_CHANNEL_NOT_WIRED",
            "NOT_GRANTED"
        ])
    );

    // Explicit, same-capability fallback is audited but never attempted.
    let (status, fallback) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose": "answer", "lane": "deep", "fallback_mode": "explicit",
               "fallback": ["anthropic/claude-sonnet-4-5"]}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(fallback["fallback"]["mode"], "explicit");
    assert_eq!(
        fallback["fallback"]["candidates"][0]["model_id"],
        "anthropic/claude-sonnet-4-5"
    );
    assert_eq!(fallback["fallback"]["candidates"][0]["capability"], "text");
    assert_eq!(fallback["fallback"]["attempted"], json!([]));
    assert_eq!(fallback["execution"]["real_calls"], 0);

    // ---- shared boundary fixtures: same requests as the Rust domain/Python/TS checks ----
    let document: Value = serde_json::from_str(RESOLVE_CASES).unwrap();
    assert_eq!(
        document["schema"],
        "archeaxis.model-provider-resolve-cases/v1"
    );
    let mut positives = 0;
    let mut refused = 0;
    for case in document["cases"].as_array().unwrap() {
        let name = case["name"].as_str().unwrap();
        let (status, response) = call(
            &app,
            "POST",
            "/api/v1/model-providers/resolve",
            "human",
            case["request"].clone(),
        )
        .await;
        match case["rejection"].as_str() {
            None => {
                positives += 1;
                assert_eq!(status, 200, "{name}: {response}");
                assert_eq!(
                    response["schema"], "archeaxis.model-provider-resolution/v1",
                    "{name}"
                );
                assert_eq!(response["execution"]["invoked"], false, "{name}");
                assert_eq!(response["execution"]["real_calls"], 0, "{name}");
                assert_eq!(response["authorization"], "NOT_GRANTED", "{name}");
                assert_eq!(response["readiness"]["registered"], true, "{name}");
                assert_eq!(response["readiness"]["wired"], false, "{name}");
                assert!(
                    response["legacy_configuration"]["read"].as_bool().unwrap(),
                    "{name}"
                );
            }
            Some(code) => {
                refused += 1;
                assert_eq!(
                    status,
                    case["status"].as_u64().unwrap() as u16,
                    "{name}: {response}"
                );
                assert_eq!(response["error"], code, "{name}: {response}");
                if name == "embedding cross-identity primary" {
                    assert_eq!(
                        response,
                        captured("rejection-cross-identity"),
                        "live refusal equals capture"
                    );
                }
                if name == "fallback 9 well-formed ids" {
                    assert_eq!(
                        response,
                        captured("rejection-request-invalid"),
                        "live refusal equals capture"
                    );
                }
                assert!(
                    response["message"].as_str().is_some_and(|m| !m.is_empty()),
                    "{name}"
                );
                assert!(
                    response.get("schema").is_none(),
                    "{name}: a refusal must not look like a route"
                );
                assert!(
                    !response.to_string().contains("127.0.0.1"),
                    "{name}: refusal leaked a transport URL"
                );
            }
        }
    }
    assert!(
        positives >= 8,
        "expected positive fixtures, got {positives}"
    );
    assert!(refused >= 30, "expected refusal fixtures, got {refused}");

    // ---- resolver refusals (explicit, including the R4 boundary and embedding identity rules) ----
    let cases: Vec<(Value, u16, Option<&str>)> = vec![
        (
            json!({"purpose": "answer", "lane": "deep", "model": "openai/not-a-model"}),
            422,
            Some("MODEL_UNKNOWN"),
        ),
        (
            json!({"purpose": "answer", "lane": "deep", "model": "mystery/model"}),
            422,
            Some("MODEL_PROVIDER_UNKNOWN"),
        ),
        (
            json!({"purpose": "answer", "lane": "deep", "model": "openai/text-embedding-3-small"}),
            422,
            Some("MODEL_CAPABILITY_MISMATCH"),
        ),
        (
            json!({"purpose": "answer", "lane": "deep", "fallback": ["anthropic/claude-sonnet-4-5"]}),
            422,
            Some("IMPLICIT_FALLBACK_REFUSED"),
        ),
        (
            json!({"purpose": "answer", "lane": "deep", "fallback_mode": "explicit", "fallback": ["openai/gpt-5"]}),
            422,
            Some("FALLBACK_CYCLE"),
        ),
        (
            json!({"purpose": "answer", "lane": "deep", "fallback_mode": "explicit",
                "fallback": ["anthropic/claude-sonnet-4-5", "anthropic/claude-sonnet-4-5"]}),
            422,
            Some("FALLBACK_DUPLICATE"),
        ),
        (
            json!({"purpose": "answer", "lane": "deep", "fallback_mode": "explicit",
                "fallback": ["openai/text-embedding-3-small"]}),
            422,
            Some("FALLBACK_CAPABILITY_MISMATCH"),
        ),
        (
            json!({"purpose": "answer", "lane": "deep", "fallback_mode": "explicit"}),
            422,
            Some("FALLBACK_CANDIDATES_REQUIRED"),
        ),
        // R4 request boundary: raw serde/JSON failures are mapped to the same 422 envelope.
        (
            json!({"purpose": "answer", "lane": "deep", "fallback_mode": "auto"}),
            422,
            Some("MODEL_RESOLVE_REQUEST_INVALID"),
        ),
        (
            json!({"purpose": "answer", "lane": "deep", "allow_fallback": true}),
            422,
            Some("MODEL_RESOLVE_REQUEST_INVALID"),
        ),
        (
            json!({"purpose": "transcribe", "lane": "fast"}),
            422,
            Some("MODEL_RESOLVE_REQUEST_INVALID"),
        ),
        (
            json!({"purpose": "answer", "lane": "deep", "fallback_mode": "explicit",
                "fallback": ["openai/m0", "openai/m1", "openai/m2", "openai/m3", "openai/m4", "openai/m5", "openai/m6", "openai/m7", "openai/m8"]}),
            422,
            Some("MODEL_RESOLVE_REQUEST_INVALID"),
        ),
        (
            json!({"purpose": "answer", "lane": "deep", "fallback_mode": "explicit", "fallback": null}),
            422,
            Some("MODEL_RESOLVE_REQUEST_INVALID"),
        ),
        (
            json!({"purpose": "answer", "lane": "deep", "fallback_mode": "explicit", "fallback": [{"model_id": "openai/gpt-5"}]}),
            422,
            Some("MODEL_RESOLVE_REQUEST_INVALID"),
        ),
        (
            json!({"purpose": "answer", "lane": "deep", "model": "openai/".to_owned() + &"a".repeat(154)}),
            422,
            Some("MODEL_RESOLVE_REQUEST_INVALID"),
        ),
        // R4 embedding actual-index-identity constraint (no v1 binding is required to refuse).
        (
            json!({"purpose": "embedding", "lane": "deep", "model": "openai/text-embedding-3-small"}),
            409,
            Some("NEEDS_INDEX_REBUILD"),
        ),
        (
            json!({"purpose": "embedding", "lane": "deep", "fallback_mode": "explicit",
                "fallback": ["openai/text-embedding-3-small"]}),
            409,
            Some("NEEDS_INDEX_REBUILD"),
        ),
        (
            json!({"purpose": "embedding", "lane": "deep", "model": "openai/gpt-5"}),
            422,
            Some("MODEL_CAPABILITY_MISMATCH"),
        ),
    ];
    for (body, expected_status, expected_code) in cases {
        let (status, error) = call(
            &app,
            "POST",
            "/api/v1/model-providers/resolve",
            "human",
            body.clone(),
        )
        .await;
        assert_eq!(status, expected_status, "body {body} answered {error}");
        if let Some(code) = expected_code {
            assert_eq!(error["error"], code, "body {body} answered {error}");
            assert!(error["message"].as_str().is_some_and(|m| !m.is_empty()));
        }
    }

    // ---- existing v1 model-configuration: read, write, CAS, old epoch, embedding guard ----
    let (status, initial) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(initial["revision"], 0);
    let logical = configuration(&initial, INDEX_EMBEDDING);
    let save = json!({"expected_revision": 0, "configuration": logical});
    assert_eq!(
        call(
            &app,
            "PUT",
            "/api/v1/model-configuration",
            "machine",
            save.clone()
        )
        .await
        .0,
        403
    );
    let (status, saved) = call(
        &app,
        "PUT",
        "/api/v1/model-configuration",
        "human",
        save.clone(),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(saved["revision"], 1);

    // stale revision is refused and leaves the stored revision untouched
    let mut stale = logical.clone();
    stale["revision"] = json!(1);
    let stale_body = json!({"expected_revision": 0, "configuration": stale});
    let (status, conflict) = call(
        &app,
        "PUT",
        "/api/v1/model-configuration",
        "human",
        stale_body.clone(),
    )
    .await;
    assert_eq!(status, 409);
    assert_eq!(conflict["error"], "MODEL_CONFIGURATION_CONFLICT");

    // a write claiming another restore epoch is refused (old-epoch write guard)
    let mut old_epoch = logical.clone();
    old_epoch["revision"] = json!(1);
    old_epoch["restore_epoch"] = json!("a".repeat(32));
    let old_epoch_body = json!({"expected_revision": 1, "configuration": old_epoch});
    let (status, conflict) = call(
        &app,
        "PUT",
        "/api/v1/model-configuration",
        "human",
        old_epoch_body.clone(),
    )
    .await;
    assert_eq!(status, 409);
    assert_eq!(conflict["error"], "MODEL_CONFIGURATION_CONFLICT");

    // changing the embedding binding in v1 is refused with NEEDS_INDEX_REBUILD
    let mut changed_embedding = logical.clone();
    changed_embedding["revision"] = json!(1);
    changed_embedding["profiles"]["local-embed"]["model"] = json!("different-embedding-model");
    let (status, guard) = call(
        &app,
        "PUT",
        "/api/v1/model-configuration",
        "human",
        json!({"expected_revision": 1, "configuration": changed_embedding}),
    )
    .await;
    assert_eq!(status, 422);
    assert_eq!(guard["error"], "NEEDS_INDEX_REBUILD");

    let (status, stored) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(stored["revision"], 1);
    assert_eq!(stored["profiles"]["local-embed"]["model"], INDEX_EMBEDDING);

    // the resolver now sees a matching v1 binding: preserved=true, nothing to migrate, and the
    // safe legacy block reports binding/model/protocol/gate/credential-boolean facts.
    let (status, bound_embedding) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose": "embedding", "lane": "deep"}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(bound_embedding, captured("resolve-embedding-preserved"));
    assert_eq!(
        bound_embedding["embedding_identity"]["existing_model_id"],
        INDEX_EMBEDDING
    );
    assert_eq!(
        bound_embedding["embedding_identity"]["index_model_id"],
        INDEX_EMBEDDING
    );
    assert_eq!(bound_embedding["embedding_identity"]["preserved"], true);
    assert_eq!(bound_embedding["embedding_identity"]["state"], "PRESERVED");
    assert_eq!(
        bound_embedding["embedding_identity"]["migration"],
        "NOT_REQUIRED"
    );
    assert_eq!(
        bound_embedding["embedding_identity"]["index_persisted"],
        false
    );
    assert_eq!(
        bound_embedding["embedding_identity"]["dimension"],
        "UNKNOWN"
    );
    assert_eq!(
        bound_embedding["embedding_identity"]["model_version"],
        "UNVERIFIED"
    );
    assert_eq!(
        bound_embedding["embedding_identity"]["identity_basis"],
        "FULL_V1_IDENTITY_MATCH"
    );
    assert_eq!(bound_embedding["execution"]["invoked"], false);
    let legacy = &bound_embedding["legacy_configuration"];
    assert_eq!(legacy["revision"], 1);
    assert_eq!(legacy["v1_purpose"], "embedding");
    assert_eq!(legacy["binding_present"], true);
    assert_eq!(legacy["profile_id"], "local-embed");
    assert_eq!(legacy["credential_bound"], false);
    assert_eq!(legacy["protocol_match"], true);
    assert_eq!(legacy["model_match"], true);
    assert_eq!(legacy["permission_gate"], "search.semantic");
    assert_eq!(legacy["permission_gate_state"], "ENABLED");
    assert_eq!(legacy["execution"], "EXISTING_CHANNEL_NOT_WIRED");
    // No endpoint / credential_ref / key material is echoed in the safe block or elsewhere.
    let text = bound_embedding.to_string();
    for secret in ["127.0.0.1", "aak_cred_", "credential_ref", "endpoint"] {
        assert!(!text.contains(secret), "resolve response leaked {secret}");
    }
    // Cross-identity embedding models stay refused over a matching binding too.
    for body in [
        json!({"purpose": "embedding", "lane": "deep", "model": "openai/text-embedding-3-small"}),
        json!({"purpose": "embedding", "lane": "fast", "fallback_mode": "explicit",
               "fallback": ["openai/text-embedding-3-small"]}),
    ] {
        let (status, refusal) = call(
            &app,
            "POST",
            "/api/v1/model-providers/resolve",
            "human",
            body.clone(),
        )
        .await;
        assert_eq!(status, 409, "body {body} answered {refusal}");
        assert_eq!(refusal["error"], "NEEDS_INDEX_REBUILD");
        if body == json!({"purpose": "embedding", "lane": "deep"}) {
            assert_eq!(
                refusal,
                captured("rejection-embedding-legacy-conflict"),
                "legacy-conflict refusal equals the captured real-Core response"
            );
        }
    }
    // other purposes still resolve while an embedding binding exists; the safe answer binding
    // summary reports the existing v1 profile without exposing its transport/credential.
    let (status, answer_bound) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose": "answer", "lane": "deep"}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(answer_bound, captured("resolve-answer-deep-v1-bound"));
    assert_eq!(answer_bound["embedding_identity"], Value::Null);
    let legacy = &answer_bound["legacy_configuration"];
    assert_eq!(legacy["v1_purpose"], "answer");
    assert_eq!(legacy["binding_present"], true);
    assert_eq!(legacy["profile_id"], "local-text");
    assert_eq!(legacy["credential_bound"], false);
    assert_eq!(legacy["protocol_match"], false);
    assert_eq!(legacy["model_match"], false);
    assert_eq!(legacy["permission_gate"], "machine.answer");
    assert_eq!(legacy["permission_gate_state"], "ENABLED");
    assert_eq!(legacy["execution"], "NOT_WIRED");
    assert!(!answer_bound.to_string().contains("synthetic-answer-model"));
    assert!(!answer_bound.to_string().contains("127.0.0.1"));

    // ---- restart the real Core over the same SQLite database ----
    drop(app);
    let app = core(&db, &staging).await;
    let (status, registry_after) =
        call(&app, "GET", "/api/v1/model-providers", "human", json!({})).await;
    assert_eq!(status, 200);
    assert_eq!(
        registry_after, registry,
        "registry is stable across restart"
    );
    let (status, stored_after) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(stored_after["revision"], 1);
    assert_eq!(
        stored_after["profiles"]["local-embed"]["model"],
        INDEX_EMBEDDING
    );
    assert_eq!(stored_after["bindings"], stored["bindings"]);
    let (status, embedding_after) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose": "embedding", "lane": "deep"}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(
        embedding_after, bound_embedding,
        "resolver output is identical after restart"
    );
    let (status, answer_after) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose": "answer", "lane": "deep"}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(
        answer_after, answer_bound,
        "answer resolution is identical after restart"
    );
    // old-epoch and wrong-revision writes remain refused after restart
    let (status, conflict) = call(
        &app,
        "PUT",
        "/api/v1/model-configuration",
        "human",
        old_epoch_body,
    )
    .await;
    assert_eq!(status, 409);
    assert_eq!(conflict["error"], "MODEL_CONFIGURATION_CONFLICT");
    let (status, conflict) = call(
        &app,
        "PUT",
        "/api/v1/model-configuration",
        "human",
        stale_body,
    )
    .await;
    assert_eq!(status, 409);
    assert_eq!(conflict["error"], "MODEL_CONFIGURATION_CONFLICT");
}

/// Save one valid v1 configuration mutated from the canonical fixture on its own fresh Core DB,
/// issue the given resolve requests, and verify the v1 configuration readback is unchanged.
async fn resolve_with_v1_embedding_binding(
    mutate: impl FnOnce(&mut Value),
    requests: Vec<Value>,
) -> Vec<(u16, Value)> {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("db");
    let staging = dir.path().join("staging");
    let app = core(&db, &staging).await;
    let (status, initial) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    let mut logical = configuration(&initial, INDEX_EMBEDDING);
    mutate(&mut logical);
    let (status, saved) = call(
        &app,
        "PUT",
        "/api/v1/model-configuration",
        "human",
        json!({"expected_revision": 0, "configuration": logical}),
    )
    .await;
    assert_eq!(
        status, 200,
        "scenario v1 configuration must be valid: {saved}"
    );
    assert_eq!(saved["revision"], 1);
    let mut out = Vec::new();
    for body in requests {
        out.push(
            call(
                &app,
                "POST",
                "/api/v1/model-providers/resolve",
                "human",
                body,
            )
            .await,
        );
    }
    let (status, stored) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(
        stored, saved,
        "a refused embedding resolve must not rewrite the old v1 binding"
    );
    out
}

#[tokio::test]
async fn embedding_identity_requires_full_v1_binding_identity_not_just_the_same_model_id() {
    let deep = json!({"purpose": "embedding", "lane": "deep"});
    let fast = json!({"purpose": "embedding", "lane": "fast"});
    // Each scenario starts from a valid v1 configuration (fresh DB) with the same fixed model id
    // but one identity dimension that is not the proven local index binding. Every one must be
    // refused with 409 NEEDS_INDEX_REBUILD and must leave the old binding exactly as stored.
    let scenarios: Vec<(&str, &str, fn(&mut Value))> = vec![
        ("same qwen, protocol ollama", "protocol", |c| {
            c["profiles"]["local-embed"]["protocol"] = json!("ollama");
        }),
        ("same qwen, other loopback port", "endpoint", |c| {
            c["profiles"]["local-embed"]["endpoint"] = json!("http://127.0.0.1:1235/v1");
        }),
        ("same qwen, loopback path without /v1", "endpoint", |c| {
            c["profiles"]["local-embed"]["endpoint"] = json!("http://127.0.0.1:1234");
        }),
        (
            "same qwen, IPv6 loopback not used by the worker",
            "endpoint",
            |c| {
                c["profiles"]["local-embed"]["endpoint"] = json!("http://[::1]:1234/v1");
            },
        ),
        ("same qwen, bound credential", "credential_binding", |c| {
            c["profiles"]["local-embed"]["credential_ref"] =
                json!(format!("aak_cred_{}", "a".repeat(32)));
        }),
    ];
    for (name, dimension, mutate) in scenarios {
        let mut replies = resolve_with_v1_embedding_binding(mutate, vec![deep.clone()]).await;
        let (status, refusal) = replies.pop().unwrap();
        assert_eq!(status, 409, "{name}: {refusal}");
        assert_eq!(refusal["error"], "NEEDS_INDEX_REBUILD", "{name}");
        let message = refusal["message"].as_str().unwrap();
        assert!(
            message.contains(dimension),
            "{name}: message {message} must name {dimension}"
        );
        let text = refusal.to_string();
        for secret in ["127.0.0.1", "1235", "api.openai.com", "aak_cred_"] {
            assert!(!text.contains(secret), "{name}: refusal leaked {secret}");
        }
    }

    // Both lanes participate: a good deep binding plus a bad fast binding is unconfirmed for
    // fast and deep; a bad deep binding plus a good fast binding is unconfirmed for both too.
    let fast_profile = |protocol: &str| {
        json!({
            "endpoint": "http://127.0.0.1:1234/v1", "protocol": protocol,
            "model": INDEX_EMBEDDING, "credential_ref": null,
            "max_tokens": 2048, "timeout_s": 30
        })
    };
    let replies = resolve_with_v1_embedding_binding(
        |c| {
            c["profiles"]["fast-embed"] = fast_profile("ollama");
            c["bindings"]
                .as_array_mut()
                .unwrap()
                .push(json!({"purpose": "embedding", "lane": "fast", "profile_id": "fast-embed"}));
        },
        vec![deep.clone(), fast.clone()],
    )
    .await;
    for (status, refusal) in replies {
        assert_eq!(status, 409, "{refusal}");
        assert_eq!(refusal["error"], "NEEDS_INDEX_REBUILD");
    }
    let replies = resolve_with_v1_embedding_binding(
        |c| {
            c["profiles"]["local-embed"]["protocol"] = json!("ollama");
            c["bindings"]
                .as_array_mut()
                .unwrap()
                .push(json!({"purpose": "embedding", "lane": "fast", "profile_id": "local-embed"}));
        },
        vec![deep.clone(), fast.clone()],
    )
    .await;
    for (status, refusal) in replies {
        assert_eq!(status, 409, "{refusal}");
        assert_eq!(refusal["error"], "NEEDS_INDEX_REBUILD");
    }

    // Both lanes carry the complete fixed identity: both resolve preserved with no migration.
    let replies = resolve_with_v1_embedding_binding(
        |c| {
            c["profiles"]["fast-embed"] = fast_profile("openai");
            c["bindings"]
                .as_array_mut()
                .unwrap()
                .push(json!({"purpose": "embedding", "lane": "fast", "profile_id": "fast-embed"}));
        },
        vec![deep.clone(), fast.clone()],
    )
    .await;
    for (status, route) in replies {
        assert_eq!(status, 200, "{route}");
        let identity = &route["embedding_identity"];
        assert_eq!(identity["preserved"], true);
        assert_eq!(identity["state"], "PRESERVED");
        assert_eq!(identity["migration"], "NOT_REQUIRED");
        assert_eq!(identity["existing_model_id"], INDEX_EMBEDDING);
        assert_eq!(identity["index_persisted"], false);
        assert_eq!(identity["dimension"], "UNKNOWN");
        assert_eq!(identity["model_version"], "UNVERIFIED");
        assert_eq!(identity["identity_basis"], "FULL_V1_IDENTITY_MATCH");
    }

    // A cloud https OpenAI endpoint cannot even be stored as an embedding binding through the
    // valid v1 configuration: `openai-buffered` profiles are restricted to `material`. This is
    // defense in depth; the domain full-identity rule separately rejects any https endpoint.
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("db");
    let staging = dir.path().join("staging");
    let app = core(&db, &staging).await;
    let (status, initial) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    let mut cloud = configuration(&initial, INDEX_EMBEDDING);
    cloud["profiles"]["cloud-embed"] = json!({
        "endpoint": "https://api.openai.com/v1", "protocol": "openai-buffered",
        "model": INDEX_EMBEDDING, "credential_ref": format!("aak_cred_{}", "a".repeat(32)),
        "max_tokens": 2048, "timeout_s": 30
    });
    cloud["bindings"] =
        json!([{"purpose": "embedding", "lane": "deep", "profile_id": "cloud-embed"}]);
    let (status, refused) = call(
        &app,
        "PUT",
        "/api/v1/model-configuration",
        "human",
        json!({"expected_revision": 0, "configuration": cloud}),
    )
    .await;
    assert_eq!(status, 422, "{refused}");
    assert_eq!(refused["error"], "MODEL_CONFIGURATION_INVALID");
    let (status, stored) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(stored["revision"], 0);
    assert_eq!(stored["bindings"], json!([]));
    let (status, embedding) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        deep,
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(embedding["embedding_identity"]["preserved"], false);
    assert_eq!(
        embedding["embedding_identity"]["state"],
        "NO_EXISTING_BINDING"
    );
}

#[tokio::test]
async fn resolver_refuses_a_silent_embedding_change_over_a_legacy_binding_and_keeps_old_data() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("db");
    let staging = dir.path().join("staging");
    let app = core(&db, &staging).await;
    let (status, initial) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    let legacy = configuration(&initial, "legacy-qwen-embedding-v0");
    let (status, saved) = call(
        &app,
        "PUT",
        "/api/v1/model-configuration",
        "human",
        json!({"expected_revision": 0, "configuration": legacy}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(saved["revision"], 1);
    assert_eq!(
        saved["profiles"]["local-embed"]["model"],
        "legacy-qwen-embedding-v0"
    );

    // Registry default and explicit override would both conflict with the fixed actual index
    // identity / the legacy binding, so each is refused with 409 NEEDS_INDEX_REBUILD.
    for body in [
        json!({"purpose": "embedding", "lane": "deep"}),
        json!({"purpose": "embedding", "lane": "deep", "model": "openai/text-embedding-3-small"}),
        json!({"purpose": "embedding", "lane": "fast", "model": "lmstudio/text-embedding-qwen3-embedding-0.6b"}),
        json!({"purpose": "embedding", "lane": "deep", "fallback_mode": "explicit",
               "fallback": ["openai/text-embedding-3-small"]}),
    ] {
        let (status, refusal) = call(
            &app,
            "POST",
            "/api/v1/model-providers/resolve",
            "human",
            body.clone(),
        )
        .await;
        assert_eq!(status, 409, "body {body} answered {refusal}");
        assert_eq!(refusal["error"], "NEEDS_INDEX_REBUILD");
    }
    // The old workspace configuration is untouched and still readable; other purposes resolve.
    let (status, stored) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(stored["revision"], 1);
    assert_eq!(
        stored["profiles"]["local-embed"]["model"],
        "legacy-qwen-embedding-v0"
    );
    assert_eq!(stored["bindings"], saved["bindings"]);
    let (status, answer) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose": "answer", "lane": "deep"}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(answer["model"]["id"], "openai/gpt-5");
    assert_eq!(answer["legacy_configuration"]["revision"], 1);
    assert_eq!(answer["legacy_configuration"]["binding_present"], true);
    assert_eq!(answer["legacy_configuration"]["profile_id"], "local-text");
    assert_eq!(answer["legacy_configuration"]["model_match"], false);

    // Refusal persists across a restart and never rewrites the binding.
    drop(app);
    let app = core(&db, &staging).await;
    let (status, refusal) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose": "embedding", "lane": "deep"}),
    )
    .await;
    assert_eq!(status, 409);
    assert_eq!(refusal["error"], "NEEDS_INDEX_REBUILD");
    let (status, stored_after) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(stored_after["revision"], 1);
    assert_eq!(
        stored_after["profiles"]["local-embed"]["model"],
        "legacy-qwen-embedding-v0"
    );
}

#[tokio::test]
async fn resolver_fails_closed_when_the_existing_configuration_is_unreadable() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("db");
    let staging = dir.path().join("staging");
    let app = core(&db, &staging).await;
    let (status, initial) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    let logical = configuration(&initial, INDEX_EMBEDDING);
    let (status, saved) = call(
        &app,
        "PUT",
        "/api/v1/model-configuration",
        "human",
        json!({"expected_revision": 0, "configuration": logical}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(saved["revision"], 1);
    // Read the exact stored row, then corrupt it so the existing v1 configuration cannot be read.
    let raw: String = rusqlite::Connection::open(&db)
        .unwrap()
        .query_row(
            "SELECT value FROM workspace_meta WHERE key='product_model_configuration_v1'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    inject(
        &db,
        "UPDATE workspace_meta SET value='{not-json' WHERE key='product_model_configuration_v1'",
    );
    for body in [
        json!({"purpose": "answer", "lane": "deep"}),
        json!({"purpose": "embedding", "lane": "deep"}),
        json!({"purpose": "speech", "lane": "fast"}),
    ] {
        let (status, err) = call(
            &app,
            "POST",
            "/api/v1/model-providers/resolve",
            "human",
            body.clone(),
        )
        .await;
        assert_eq!(status, 503, "body {body} answered {err}");
        assert_eq!(err["error"], "MODEL_CONFIGURATION_UNAVAILABLE");
        let message = err["message"].as_str().unwrap();
        assert!(!message.is_empty());
        assert!(
            !err.to_string().contains("not-json"),
            "refusal must not echo stored content"
        );
        assert!(
            !message.contains("workspace_meta"),
            "refusal must not echo SQL/table names"
        );
    }
    // No state was rewritten by the fail-closed refusals: restoring the exact old row keeps the
    // old v1 configuration readable and the resolver preserved.
    let conn = rusqlite::Connection::open(&db).unwrap();
    conn.execute(
        "UPDATE workspace_meta SET value=?1 WHERE key='product_model_configuration_v1'",
        [&raw],
    )
    .unwrap();
    drop(conn);
    let (status, stored) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(stored["revision"], 1);
    assert_eq!(stored["profiles"]["local-embed"]["model"], INDEX_EMBEDDING);
    let (status, embedding) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose": "embedding", "lane": "deep"}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(embedding["embedding_identity"]["preserved"], true);
}

#[tokio::test]
async fn resolver_fails_closed_when_a_known_permission_gate_cannot_be_read() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("db");
    let staging = dir.path().join("staging");
    let app = core(&db, &staging).await;
    // R4.1: resolve no longer initializes a fresh DB, so use the existing v1 GET (which keeps
    // its active-initialization behavior) as setup before testing the known-gate reads.
    let (status, initial) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(initial["revision"], 0);
    // Sanity: the known gates read ENABLED by default (absent row means enabled).
    for (body, gate) in [
        (
            json!({"purpose": "answer", "lane": "deep"}),
            "machine.answer",
        ),
        (
            json!({"purpose": "embedding", "lane": "deep"}),
            "search.semantic",
        ),
    ] {
        let (status, ok) = call(
            &app,
            "POST",
            "/api/v1/model-providers/resolve",
            "human",
            body,
        )
        .await;
        assert_eq!(status, 200);
        assert_eq!(ok["legacy_configuration"]["permission_gate"], gate);
        assert_eq!(
            ok["legacy_configuration"]["permission_gate_state"],
            "ENABLED"
        );
    }
    // Hide the canonical settings table to simulate an unreadable permission gate.
    inject(
        &db,
        "ALTER TABLE capability_settings RENAME TO capability_settings_r4_unavailable",
    );
    for (body, gate) in [
        (
            json!({"purpose": "answer", "lane": "deep"}),
            "machine.answer",
        ),
        (
            json!({"purpose": "embedding", "lane": "deep"}),
            "search.semantic",
        ),
    ] {
        let (status, err) = call(
            &app,
            "POST",
            "/api/v1/model-providers/resolve",
            "human",
            body.clone(),
        )
        .await;
        assert_eq!(status, 503, "body {body} answered {err}");
        assert_eq!(err["error"], "MODEL_CAPABILITY_GATE_UNAVAILABLE");
        let message = err["message"].as_str().unwrap();
        assert!(!message.is_empty());
        assert!(
            !err.to_string().contains("capability_settings"),
            "refusal must not echo SQL/table names"
        );
        assert!(
            !err.to_string().contains(gate),
            "refusal must not claim gate state"
        );
    }
    // Purposes with NO known gate never read that table and still resolve with NO_KNOWN_GATE.
    for body in [
        json!({"purpose": "document_check", "lane": "deep"}),
        json!({"purpose": "speech", "lane": "fast"}),
        json!({"purpose": "material", "lane": "fast"}),
    ] {
        let (status, ok) = call(
            &app,
            "POST",
            "/api/v1/model-providers/resolve",
            "human",
            body.clone(),
        )
        .await;
        assert_eq!(status, 200, "body {body} answered {ok}");
        assert_eq!(ok["legacy_configuration"]["permission_gate"], Value::Null);
        assert_eq!(
            ok["legacy_configuration"]["permission_gate_state"],
            "NO_KNOWN_GATE"
        );
    }
}

/// Fixture regeneration helper (ignored by default; run with
/// `cargo test -p archeaxis-api --test model_provider_api capture_r4_contract_fixtures_once -- --ignored --exact`).
/// It captures real Core HTTP responses for the generated-DTO validation fixtures under
/// `config/model-providers/test-fixtures/captured/`. The ordinary tests only read those files.
#[tokio::test]
#[ignore = "fixture regeneration; writes captured real-Core responses under config/model-providers/test-fixtures/captured"]
async fn capture_r4_contract_fixtures_once() {
    let out = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../config/model-providers/test-fixtures/captured");
    std::fs::create_dir_all(&out).unwrap();
    let write = |name: &str, value: &Value| {
        std::fs::write(
            out.join(format!("{name}.json")),
            serde_json::to_string_pretty(value).unwrap() + "\n",
        )
        .unwrap();
    };
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("db");
    let staging = dir.path().join("staging");
    let app = core(&db, &staging).await;
    let (_, registry) = call(&app, "GET", "/api/v1/model-providers", "human", json!({})).await;
    write("registry", &registry);
    // R4.1: resolve is read-only and fails closed on a fresh DB; initialize exactly as a real
    // client does through the existing v1 GET, which keeps its old initialization behavior.
    let (s, _) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(s, 200);
    let (_, answer) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose":"answer","lane":"deep"}),
    )
    .await;
    write("resolve-answer-deep", &answer);
    let (_, speech) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose":"speech","lane":"fast"}),
    )
    .await;
    write("resolve-speech-fast", &speech);
    let (_, check) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose":"document_check","lane":"deep"}),
    )
    .await;
    write("resolve-document-check-deep", &check);
    let (_, embedding) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose":"embedding","lane":"deep"}),
    )
    .await;
    write("resolve-embedding-no-binding", &embedding);
    let (_, invalid) = call(&app, "POST", "/api/v1/model-providers/resolve", "human", json!({"purpose":"answer","lane":"deep","fallback_mode":"explicit","fallback":["openai/m0","openai/m1","openai/m2","openai/m3","openai/m4","openai/m5","openai/m6","openai/m7","openai/m8"]})).await;
    write("rejection-request-invalid", &invalid);
    let (_, cross) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose":"embedding","lane":"deep","model":"openai/text-embedding-3-small"}),
    )
    .await;
    write("rejection-cross-identity", &cross);
    let (_, initial) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    let logical = configuration(&initial, INDEX_EMBEDDING);
    let (s, _) = call(
        &app,
        "PUT",
        "/api/v1/model-configuration",
        "human",
        json!({"expected_revision":0,"configuration":logical}),
    )
    .await;
    assert_eq!(s, 200);
    let (_, answer_bound) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose":"answer","lane":"deep"}),
    )
    .await;
    write("resolve-answer-deep-v1-bound", &answer_bound);
    let (_, embedding_preserved) = call(
        &app,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose":"embedding","lane":"deep"}),
    )
    .await;
    write("resolve-embedding-preserved", &embedding_preserved);

    let dir2 = tempfile::tempdir().unwrap();
    let db2 = dir2.path().join("db");
    let staging2 = dir2.path().join("staging");
    let app2 = core(&db2, &staging2).await;
    let (_, initial2) = call(
        &app2,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    let legacy = configuration(&initial2, "legacy-qwen-embedding-v0");
    let (s, _) = call(
        &app2,
        "PUT",
        "/api/v1/model-configuration",
        "human",
        json!({"expected_revision":0,"configuration":legacy}),
    )
    .await;
    assert_eq!(s, 200);
    let (status, refusal) = call(
        &app2,
        "POST",
        "/api/v1/model-providers/resolve",
        "human",
        json!({"purpose":"embedding","lane":"deep"}),
    )
    .await;
    assert_eq!(status, 409);
    write("rejection-embedding-legacy-conflict", &refusal);
    println!("captured r4 fixtures to {}", out.display());
}

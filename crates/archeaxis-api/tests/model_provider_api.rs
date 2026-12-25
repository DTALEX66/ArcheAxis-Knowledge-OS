//! R3 real-Core HTTP + SQLite tests for the licensed provider registry and purpose resolver.
//! Synthetic data only: no real model, SDK request, network or credential is used.
use archeaxis_application::executor::Executor;
use axum::{body::Body, http::Request};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use tower::ServiceExt;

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
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../services/python-workers/transport/text_ndjson.py")
}
async fn core(db: &Path, staging: &Path) -> axum::Router {
    let executor = Executor::open(db, staging, &python(), &worker()).await.unwrap();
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

#[tokio::test]
async fn registry_resolver_v1_configuration_and_sqlite_restart_stay_consistent_without_real_calls() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("db");
    let staging = dir.path().join("staging");
    let app = core(&db, &staging).await;

    // ---- registry: read-only, licensed, honest about installation ----
    let (status, registry) = call(&app, "GET", "/api/v1/model-providers", "human", json!({})).await;
    assert_eq!(status, 200);
    assert_eq!(registry["schema"], "archeaxis.model-provider-registry/v1");
    assert_eq!(registry["catalog"]["commit"], "6db105e3e575aae1e969d04e8d0c827e26f1f48a");
    assert_eq!(registry["catalog"]["license"], "MIT");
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
        assert!(!serialized.contains(forbidden), "registry response leaked {forbidden}");
    }
    // Read-only metadata needs no human-only guard; a machine actor reads the same snapshot.
    let (status, machine_registry) = call(&app, "GET", "/api/v1/model-providers", "machine", json!({})).await;
    assert_eq!(status, 200);
    assert_eq!(machine_registry, registry);

    // ---- resolver: positive routes across purposes, all NOT_WIRED ----
    let (status, answer) = call(
        &app, "POST", "/api/v1/model-providers/resolve", "human",
        json!({"purpose": "answer", "lane": "deep"}),
    ).await;
    assert_eq!(status, 200);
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

    let (status, speech) = call(
        &app, "POST", "/api/v1/model-providers/resolve", "human",
        json!({"purpose": "speech", "lane": "fast"}),
    ).await;
    assert_eq!(status, 200);
    assert_eq!(speech["provider"]["id"], "local-kokoro");
    assert_eq!(speech["provider"]["adapter"], "existing-local-kokoro");
    assert_eq!(speech["required_capability"], "speech");
    assert_eq!(speech["sdk"], Value::Null);
    assert_eq!(speech["execution"]["state"], "EXISTING_CHANNEL_NOT_WIRED");
    assert_eq!(speech["execution"]["invoked"], false);

    let (status, check) = call(
        &app, "POST", "/api/v1/model-providers/resolve", "human",
        json!({"purpose": "document_check", "lane": "deep"}),
    ).await;
    assert_eq!(status, 200);
    assert_eq!(check["provider"]["id"], "gemini");
    assert_eq!(check["execution"]["state"], "NOT_WIRED");
    assert_eq!(check["execution"]["real_calls"], 0);

    let (status, embedding) = call(
        &app, "POST", "/api/v1/model-providers/resolve", "human",
        json!({"purpose": "embedding", "lane": "deep"}),
    ).await;
    assert_eq!(status, 200);
    assert_eq!(embedding["model"]["model_id"], "text-embedding-qwen3-embedding-0.6b");
    assert_eq!(embedding["execution"]["state"], "EXISTING_CHANNEL_NOT_WIRED");
    assert_eq!(embedding["embedding_identity"]["preserved"], true);
    assert_eq!(embedding["embedding_identity"]["existing_model_id"], Value::Null);

    // Explicit, same-capability fallback is audited but never attempted.
    let (status, fallback) = call(
        &app, "POST", "/api/v1/model-providers/resolve", "human",
        json!({"purpose": "answer", "lane": "deep", "fallback_mode": "explicit",
               "fallback": ["anthropic/claude-sonnet-4-5"]}),
    ).await;
    assert_eq!(status, 200);
    assert_eq!(fallback["fallback"]["mode"], "explicit");
    assert_eq!(fallback["fallback"]["candidates"][0]["model_id"], "anthropic/claude-sonnet-4-5");
    assert_eq!(fallback["fallback"]["candidates"][0]["capability"], "text");
    assert_eq!(fallback["fallback"]["attempted"], json!([]));
    assert_eq!(fallback["execution"]["real_calls"], 0);

    // ---- resolver refusals ----
    let cases: Vec<(Value, u16, Option<&str>)> = vec![
        (json!({"purpose": "answer", "lane": "deep", "model": "openai/not-a-model"}), 422, Some("MODEL_UNKNOWN")),
        (json!({"purpose": "answer", "lane": "deep", "model": "mystery/model"}), 422, Some("MODEL_PROVIDER_UNKNOWN")),
        (json!({"purpose": "answer", "lane": "deep", "model": "openai/text-embedding-3-small"}), 422, Some("MODEL_CAPABILITY_MISMATCH")),
        (json!({"purpose": "answer", "lane": "deep", "fallback": ["anthropic/claude-sonnet-4-5"]}), 422, Some("IMPLICIT_FALLBACK_REFUSED")),
        (json!({"purpose": "answer", "lane": "deep", "fallback_mode": "explicit", "fallback": ["openai/gpt-5"]}), 422, Some("FALLBACK_CYCLE")),
        (json!({"purpose": "answer", "lane": "deep", "fallback_mode": "explicit",
                "fallback": ["anthropic/claude-sonnet-4-5", "anthropic/claude-sonnet-4-5"]}), 422, Some("FALLBACK_DUPLICATE")),
        (json!({"purpose": "answer", "lane": "deep", "fallback_mode": "explicit",
                "fallback": ["openai/text-embedding-3-small"]}), 422, Some("FALLBACK_CAPABILITY_MISMATCH")),
        (json!({"purpose": "answer", "lane": "deep", "fallback_mode": "explicit"}), 422, Some("FALLBACK_CANDIDATES_REQUIRED")),
        (json!({"purpose": "answer", "lane": "deep", "fallback_mode": "auto"}), 422, None),
        (json!({"purpose": "answer", "lane": "deep", "allow_fallback": true}), 422, None),
        (json!({"purpose": "transcribe", "lane": "fast"}), 422, None),
    ];
    for (body, expected_status, expected_code) in cases {
        let (status, error) = call(&app, "POST", "/api/v1/model-providers/resolve", "human", body.clone()).await;
        assert_eq!(status, expected_status, "body {body} answered {error}");
        if let Some(code) = expected_code {
            assert_eq!(error["error"], code, "body {body} answered {error}");
            assert!(error["message"].as_str().is_some_and(|m| !m.is_empty()));
        }
    }

    // ---- existing v1 model-configuration: read, write, CAS, old epoch, embedding guard ----
    let (status, initial) = call(&app, "GET", "/api/v1/model-configuration", "human", json!({})).await;
    assert_eq!(status, 200);
    assert_eq!(initial["revision"], 0);
    let logical = configuration(&initial, "text-embedding-qwen3-embedding-0.6b");
    let save = json!({"expected_revision": 0, "configuration": logical});
    assert_eq!(call(&app, "PUT", "/api/v1/model-configuration", "machine", save.clone()).await.0, 403);
    let (status, saved) = call(&app, "PUT", "/api/v1/model-configuration", "human", save.clone()).await;
    assert_eq!(status, 200);
    assert_eq!(saved["revision"], 1);

    // stale revision is refused and leaves the stored revision untouched
    let mut stale = logical.clone();
    stale["revision"] = json!(1);
    let stale_body = json!({"expected_revision": 0, "configuration": stale});
    let (status, conflict) = call(&app, "PUT", "/api/v1/model-configuration", "human", stale_body.clone()).await;
    assert_eq!(status, 409);
    assert_eq!(conflict["error"], "MODEL_CONFIGURATION_CONFLICT");

    // a write claiming another restore epoch is refused (old-epoch write guard)
    let mut old_epoch = logical.clone();
    old_epoch["revision"] = json!(1);
    old_epoch["restore_epoch"] = json!("a".repeat(32));
    let old_epoch_body = json!({"expected_revision": 1, "configuration": old_epoch});
    let (status, conflict) = call(&app, "PUT", "/api/v1/model-configuration", "human", old_epoch_body.clone()).await;
    assert_eq!(status, 409);
    assert_eq!(conflict["error"], "MODEL_CONFIGURATION_CONFLICT");

    // changing the embedding binding in v1 is refused with NEEDS_INDEX_REBUILD
    let mut changed_embedding = logical.clone();
    changed_embedding["revision"] = json!(1);
    changed_embedding["profiles"]["local-embed"]["model"] = json!("different-embedding-model");
    let (status, guard) = call(
        &app, "PUT", "/api/v1/model-configuration", "human",
        json!({"expected_revision": 1, "configuration": changed_embedding}),
    ).await;
    assert_eq!(status, 422);
    assert_eq!(guard["error"], "NEEDS_INDEX_REBUILD");

    let (status, stored) = call(&app, "GET", "/api/v1/model-configuration", "human", json!({})).await;
    assert_eq!(status, 200);
    assert_eq!(stored["revision"], 1);
    assert_eq!(stored["profiles"]["local-embed"]["model"], "text-embedding-qwen3-embedding-0.6b");

    // the resolver now sees the existing binding and preserves its identity
    let (status, bound_embedding) = call(
        &app, "POST", "/api/v1/model-providers/resolve", "human",
        json!({"purpose": "embedding", "lane": "deep"}),
    ).await;
    assert_eq!(status, 200);
    assert_eq!(bound_embedding["embedding_identity"]["existing_model_id"], "text-embedding-qwen3-embedding-0.6b");
    assert_eq!(bound_embedding["embedding_identity"]["preserved"], true);
    assert_eq!(bound_embedding["execution"]["invoked"], false);
    // other purposes still resolve while an embedding binding exists
    let (status, answer_bound) = call(
        &app, "POST", "/api/v1/model-providers/resolve", "human",
        json!({"purpose": "answer", "lane": "deep"}),
    ).await;
    assert_eq!(status, 200);
    assert_eq!(answer_bound["embedding_identity"], Value::Null);

    // ---- restart the real Core over the same SQLite database ----
    drop(app);
    let app = core(&db, &staging).await;
    let (status, registry_after) = call(&app, "GET", "/api/v1/model-providers", "human", json!({})).await;
    assert_eq!(status, 200);
    assert_eq!(registry_after, registry, "registry is stable across restart");
    let (status, stored_after) = call(&app, "GET", "/api/v1/model-configuration", "human", json!({})).await;
    assert_eq!(status, 200);
    assert_eq!(stored_after["revision"], 1);
    assert_eq!(stored_after["profiles"]["local-embed"]["model"], "text-embedding-qwen3-embedding-0.6b");
    assert_eq!(stored_after["bindings"], stored["bindings"]);
    let (status, embedding_after) = call(
        &app, "POST", "/api/v1/model-providers/resolve", "human",
        json!({"purpose": "embedding", "lane": "deep"}),
    ).await;
    assert_eq!(status, 200);
    assert_eq!(embedding_after, bound_embedding, "resolver output is identical after restart");
    let (status, answer_after) = call(
        &app, "POST", "/api/v1/model-providers/resolve", "human",
        json!({"purpose": "answer", "lane": "deep"}),
    ).await;
    assert_eq!(status, 200);
    assert_eq!(answer_after, answer_bound, "answer resolution is identical after restart");
    // old-epoch and wrong-revision writes remain refused after restart
    let (status, conflict) = call(&app, "PUT", "/api/v1/model-configuration", "human", old_epoch_body).await;
    assert_eq!(status, 409);
    assert_eq!(conflict["error"], "MODEL_CONFIGURATION_CONFLICT");
    let (status, conflict) = call(&app, "PUT", "/api/v1/model-configuration", "human", stale_body).await;
    assert_eq!(status, 409);
    assert_eq!(conflict["error"], "MODEL_CONFIGURATION_CONFLICT");
}

#[tokio::test]
async fn resolver_refuses_a_silent_embedding_change_over_a_legacy_binding_and_keeps_old_data() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("db");
    let staging = dir.path().join("staging");
    let app = core(&db, &staging).await;
    let (status, initial) = call(&app, "GET", "/api/v1/model-configuration", "human", json!({})).await;
    assert_eq!(status, 200);
    let legacy = configuration(&initial, "legacy-qwen-embedding-v0");
    let (status, saved) = call(
        &app, "PUT", "/api/v1/model-configuration", "human",
        json!({"expected_revision": 0, "configuration": legacy}),
    ).await;
    assert_eq!(status, 200);
    assert_eq!(saved["revision"], 1);
    assert_eq!(saved["profiles"]["local-embed"]["model"], "legacy-qwen-embedding-v0");

    // Registry default and explicit override would both change the embedding identity.
    for body in [
        json!({"purpose": "embedding", "lane": "deep"}),
        json!({"purpose": "embedding", "lane": "deep", "model": "openai/text-embedding-3-small"}),
        json!({"purpose": "embedding", "lane": "fast", "model": "lmstudio/text-embedding-qwen3-embedding-0.6b"}),
    ] {
        let (status, refusal) = call(&app, "POST", "/api/v1/model-providers/resolve", "human", body.clone()).await;
        assert_eq!(status, 409, "body {body} answered {refusal}");
        assert_eq!(refusal["error"], "NEEDS_INDEX_REBUILD");
    }
    // The old workspace configuration is untouched and still readable; other purposes resolve.
    let (status, stored) = call(&app, "GET", "/api/v1/model-configuration", "human", json!({})).await;
    assert_eq!(status, 200);
    assert_eq!(stored["revision"], 1);
    assert_eq!(stored["profiles"]["local-embed"]["model"], "legacy-qwen-embedding-v0");
    assert_eq!(stored["bindings"], saved["bindings"]);
    let (status, answer) = call(
        &app, "POST", "/api/v1/model-providers/resolve", "human",
        json!({"purpose": "answer", "lane": "deep"}),
    ).await;
    assert_eq!(status, 200);
    assert_eq!(answer["model"]["id"], "openai/gpt-5");

    // Refusal persists across a restart and never rewrites the binding.
    drop(app);
    let app = core(&db, &staging).await;
    let (status, refusal) = call(
        &app, "POST", "/api/v1/model-providers/resolve", "human",
        json!({"purpose": "embedding", "lane": "deep"}),
    ).await;
    assert_eq!(status, 409);
    assert_eq!(refusal["error"], "NEEDS_INDEX_REBUILD");
    let (status, stored_after) = call(&app, "GET", "/api/v1/model-configuration", "human", json!({})).await;
    assert_eq!(status, 200);
    assert_eq!(stored_after["revision"], 1);
    assert_eq!(stored_after["profiles"]["local-embed"]["model"], "legacy-qwen-embedding-v0");
}

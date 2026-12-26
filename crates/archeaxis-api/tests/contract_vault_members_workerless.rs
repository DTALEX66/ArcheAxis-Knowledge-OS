//! R14 on the launch shape the Vault exchange CLI can actually meet: a worker-less Core.
//!
//! `scripts/ingest/obsidian_vault.py` (`import`, `sync`) calls `POST /api/v1/vault/members`
//! before it reads or writes anything. The classifier is a pure function over file names: it
//! reads no file and needs no text worker. It used to be mounted only on the runtime router, so
//! a Core launched without a `text_worker` answered 404 on the first call and every Vault
//! import/sync stopped there. The route now lives in `projections_base`, which both launch
//! shapes share; these tests pin the worker-less mount and keep the runtime-only routes absent.

use archeaxis_store_sqlite::writer::Store;
use axum::{Router, body::Body, http::Request};
use http_body_util::BodyExt;
use tower::ServiceExt;

fn workerless_router(dir: &std::path::Path) -> Router {
    let store = Store::open(&dir.join("workerless.sqlite")).unwrap();
    archeaxis_api::projections(store, false)
}

async fn status_of(router: &Router, method: &str, path: &str) -> u16 {
    router
        .clone()
        .oneshot(
            Request::builder()
                .method(method)
                .uri(path)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap()
        .status()
        .as_u16()
}

async fn post(router: &Router, body: &str) -> (u16, serde_json::Value) {
    let response = router
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/vault/members")
                .header("content-type", "application/json")
                .body(Body::from(body.to_owned()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status().as_u16();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let value = serde_json::from_slice(&bytes).unwrap_or(serde_json::Value::Null);
    (status, value)
}

#[tokio::test]
async fn worker_less_launch_serves_vault_member_classification() {
    let dir = tempfile::tempdir().unwrap();
    let router = workerless_router(dir.path());
    let body = serde_json::json!({
        "members": [
            "研究/中文数学.md",
            "附件/图1.png",
            ".obsidian/types.json",
            "../escape.md"
        ]
    })
    .to_string();
    let (status, value) = post(&router, &body).await;
    assert_eq!(status, 200, "{value}");
    assert_eq!(value["schema"], "archeaxis.vault-members/v1", "{value}");
    assert_eq!(value["importable"], 2, "one note + one attachment: {value}");
    assert_eq!(value["excluded_as_application_state"], 1, "{value}");
    assert_eq!(value["unsafe"].as_array().unwrap().len(), 1, "{value}");

    let members = value["members"].as_array().unwrap();
    let note = members
        .iter()
        .find(|m| m["member"] == "研究/中文数学.md")
        .unwrap();
    assert_eq!(note["role"], "note", "{note}");
    assert_eq!(note["disposition"], "import_as_knowledge", "{note}");
    let attachment = members
        .iter()
        .find(|m| m["member"] == "附件/图1.png")
        .unwrap();
    assert_eq!(attachment["role"], "attachment", "{attachment}");
    assert_eq!(
        attachment["disposition"], "import_as_source",
        "{attachment}"
    );
    let config = members
        .iter()
        .find(|m| m["member"] == ".obsidian/types.json")
        .unwrap();
    assert_eq!(config["role"], "app_config", "{config}");
    assert_eq!(
        config["disposition"], "exclude_application_state",
        "{config}"
    );
    let escape = members
        .iter()
        .find(|m| m["member"] == "../escape.md")
        .unwrap();
    assert_eq!(escape["disposition"], "refuse", "{escape}");

    // 405 on the wrong method is what proves the path is mounted; a 404 would mean it is absent.
    assert_eq!(
        status_of(&router, "GET", "/api/v1/vault/members").await,
        405
    );
}

#[tokio::test]
async fn worker_less_launch_keeps_the_refusals_of_the_runtime_router() {
    let dir = tempfile::tempdir().unwrap();
    let router = workerless_router(dir.path());
    let (status, _) = post(&router, r#"{"members":[]}"#).await;
    assert_eq!(
        status, 422,
        "an empty member list must still be refused without a worker"
    );
    let (status, _) = post(&router, r#"{"members":["a.md"],"vault_root":"/somewhere"}"#).await;
    assert_eq!(
        status, 422,
        "an unknown field is still refused without a worker"
    );

    // Mounting R14 on the projection router must not pull in any runtime-only route.
    for (method, path) in [
        ("GET", "/api/v1/jobs/absent"),
        ("POST", "/api/v1/jobs/absent/executions"),
        ("GET", "/api/v1/jobs/absent/outputs/text"),
        ("POST", "/api/v1/jobs/absent/executions/absent/cancel"),
    ] {
        assert_eq!(
            status_of(&router, method, path).await,
            404,
            "{method} {path}"
        );
    }
}

//! Real Axum routes with the production launch middleware and a private SQLite Store.
//! Both roles are synthetic. No model, network listener or production workspace is used.
use archeaxis_api::{launch, projections};
use archeaxis_store_sqlite::{authorization_fence, writer::Store};
use axum::{Router, body::Body, http::Request};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tower::ServiceExt;

const QUERY: &str = "/api/v1/personal-resources/query";
const PREVIEW: &str = "/api/v1/personal-resources/preview";
const ORGANIZE: &str = "/api/v1/personal-resources/organize";
const STATE: &str = "/api/v1/workspace/ui-state";
const DOCS: &str = "/api/v1/documents";

#[derive(Clone, Copy)]
enum Actor {
    Human,
    Machine,
    Missing,
}

async fn setup() -> (tempfile::TempDir, Store, Router) {
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(&dir.path().join("resources.sqlite")).unwrap();
    let launch: launch::Launch = serde_json::from_value(json!({
        "protocol":"archeaxis.desktop-launch/v2","actor":"human",
        "session_id":"c".repeat(32),"launch_token":"a".repeat(64),"machine_token":"b".repeat(64)
    }))
    .unwrap();
    let app = launch::protect(projections(store.clone(), false), &store, launch)
        .await
        .unwrap();
    (dir, store, app)
}

async fn raw(app: &Router, who: Actor, method: &str, path: &str, wire: String, code: u16) -> Value {
    let mut req = Request::builder()
        .method(method)
        .uri(path)
        .header("content-type", "application/json");
    if !matches!(who, Actor::Missing) {
        let token = if matches!(who, Actor::Human) {
            "a"
        } else {
            "b"
        };
        req = req.header("x-archeaxis-launch-token", token.repeat(64));
    }
    let result = app
        .clone()
        .oneshot(req.body(Body::from(wire)).unwrap())
        .await
        .unwrap();
    assert_eq!(result.status().as_u16(), code, "{method} {path}");
    let bytes = result.into_body().collect().await.unwrap().to_bytes();
    if code >= 400 {
        let message = String::from_utf8_lossy(&bytes);
        for private in [
            "PRIVATE_SAMPLE",
            "workspace_db",
            "editor_json",
            "raw_path",
            "search_text",
        ] {
            assert!(!message.contains(private));
        }
        return Value::Null;
    }
    let value: Value = serde_json::from_slice(&bytes).unwrap();
    if matches!(path, QUERY | PREVIEW | ORGANIZE) {
        assert_eq!(value["schema"], "archeaxis.personal-resources/v1");
        assert!(value["workspace_id"].is_string() && value["restore_epoch"].is_string());
        assert!(value["revision"].is_u64());
        let public = value.to_string();
        for private in [
            "search_text",
            "editor_json",
            "workspace_db",
            "raw_path",
            "launch_token",
            "authorization_basis",
        ] {
            assert!(!public.contains(private));
        }
    }
    value
}

async fn scope(app: &Router) -> Value {
    let r = raw(app, Actor::Human, "GET", STATE, String::new(), 200).await;
    json!({"workspace_id":r["workspace_id"],"restore_epoch":r["restore_epoch"]})
}

fn scoped(scope: &Value, mut body: Value) -> Value {
    body["workspace_id"] = scope["workspace_id"].clone();
    body["restore_epoch"] = scope["restore_epoch"].clone();
    body
}

async fn human(app: &Router, path: &str, body: Value, code: u16) -> Value {
    raw(app, Actor::Human, "POST", path, body.to_string(), code).await
}

fn editor(text: &str) -> Value {
    json!({"type":"doc","content":[{"type":"paragraph","attrs":{"block_id":"p"},
        "content":[{"type":"text","text":text}]}]})
}

async fn seed(app: &Router) -> (Value, Value, Value) {
    let owner = scope(app).await;
    let doc = human(
        app,
        DOCS,
        json!({"title":"PRIVATE_SAMPLE","editor_json":editor("version-one")}),
        201,
    )
    .await;
    let page = human(app, QUERY, owner.clone(), 200).await;
    assert_eq!(page["total"], 1);
    assert_eq!(page["revision"], 0);
    let row = &page["items"][0];
    assert_eq!(row["permissions"], json!({"read":true,"organize":true}));
    assert!(row["detail"].is_null() && row["viewed_at"].is_null());
    assert_eq!(row["pin"]["id"], doc["document_id"]);
    assert_eq!(row["pin"]["kind"], "document");
    assert_eq!(
        row["pin"]["revision"],
        format!("1:{}", doc["content_sha256"].as_str().unwrap())
    );
    (owner, doc, row["pin"].clone())
}

#[tokio::test]
async fn launch_roles_and_payload_limit_apply_to_each_resource_route() {
    let (_dir, store, app) = setup().await;
    let (owner, _, pin) = seed(&app).await;
    let mark = scoped(
        &owner,
        json!({"action":"viewed","expected_revision":0,"pin":pin}),
    );
    let preview = scoped(&owner, json!({"pin":pin}));
    for (path, body) in [
        (QUERY, owner.clone()),
        (PREVIEW, preview.clone()),
        (ORGANIZE, mark.clone()),
    ] {
        for (actor, code) in [(Actor::Missing, 401), (Actor::Machine, 403)] {
            raw(&app, actor, "POST", path, body.to_string(), code).await;
        }
        raw(&app, Actor::Human, "GET", path, String::new(), 405).await;
        let wire = body.to_string();
        let over = format!("{}{}", wire, " ".repeat(65537 - wire.len()));
        raw(&app, Actor::Human, "POST", path, over, 413).await;
        let mut invalid = body.clone();
        invalid["unexpected"] = json!(true);
        human(&app, path, invalid, 422).await;
        let mut stale = body;
        stale["restore_epoch"] = json!("0".repeat(32));
        human(&app, path, stale, 409).await;
    }
    let viewed = scoped(&owner, json!({"view":"viewed"}));
    assert_eq!(human(&app, QUERY, viewed.clone(), 200).await["total"], 0);
    let item = human(&app, PREVIEW, preview, 200).await;
    assert_eq!(item["item"]["detail"], "version-one");
    assert_eq!(item["revision"], 0);
    assert_eq!(human(&app, QUERY, viewed.clone(), 200).await["total"], 0);
    let saved = human(&app, ORGANIZE, mark.clone(), 200).await;
    assert_eq!(saved["revision"], 1);
    human(&app, ORGANIZE, mark, 409).await;
    let after = human(&app, QUERY, viewed, 200).await;
    assert_eq!(after["total"], 1);
    assert!(after["items"][0]["viewed_at"].is_string());
    drop(app);
    store.close().await.unwrap();
}

#[tokio::test]
async fn exact_version_and_epoch_are_rechecked_in_the_authenticated_router() {
    let (_dir, store, app) = setup().await;
    let (owner, doc, pin) = seed(&app).await;
    let save = scoped(
        &owner,
        json!({"action":"favorite_add","expected_revision":0,"pin":pin}),
    );
    human(&app, ORGANIZE, save, 200).await;
    let path = format!("{DOCS}/{}/draft", doc["document_id"].as_str().unwrap());
    let updated = raw(
        &app,
        Actor::Human,
        "PUT",
        &path,
        json!({"expected_version":1,"editor_json":editor("version-two")}).to_string(),
        200,
    )
    .await;
    assert_eq!(updated["version"], 2);
    let current = human(&app, QUERY, owner.clone(), 200).await;
    assert_eq!(current["items"][0]["version"], 2);
    assert_eq!(current["items"][0]["favorite"], false);
    let mut wrong = pin.clone();
    wrong["revision"] = json!(format!("1:{}", updated["content_sha256"].as_str().unwrap()));
    human(&app, PREVIEW, scoped(&owner, json!({"pin":wrong})), 404).await;
    let historical = scoped(&owner, json!({"pin":pin}));
    let old = human(&app, PREVIEW, historical.clone(), 200).await;
    assert_eq!(old["item"]["detail"], "version-one");
    assert_eq!(old["item"]["current"], false);
    // Exercise the official post-restore fence, not a claim of a physical restore.
    store
        .submit(|conn| -> rusqlite::Result<()> {
            let tx = conn.transaction()?;
            authorization_fence::install_after_restore(&tx)?;
            tx.commit()
        })
        .await
        .unwrap()
        .unwrap();
    human(&app, QUERY, owner.clone(), 409).await;
    human(&app, PREVIEW, historical, 409).await;
    let remove = json!({"action":"favorite_remove","expected_revision":1,"pin":pin});
    human(&app, ORGANIZE, scoped(&owner, remove.clone()), 409).await;
    let restored = scope(&app).await;
    assert_ne!(owner["restore_epoch"], restored["restore_epoch"]);
    let favs = scoped(&restored, json!({"view":"favorites"}));
    let saved = human(&app, QUERY, favs.clone(), 200).await;
    assert_eq!(saved["total"], 1);
    assert_eq!(saved["items"][0]["pin"], pin);
    human(&app, ORGANIZE, scoped(&restored, remove), 200).await;
    assert_eq!(human(&app, QUERY, favs, 200).await["total"], 0);
    drop(app);
    store.close().await.unwrap();
}

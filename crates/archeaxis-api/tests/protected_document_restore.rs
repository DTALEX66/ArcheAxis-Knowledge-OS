//! Generic document-version restore must not replay dedicated record state.
//! Independent, synthetic-only API tests; no actual grants, models or user data.
use axum::{Router, body::Body, http::Request};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tower::ServiceExt;

async fn call(router: &Router, method: &str, path: &str, actor: &str, body: Value) -> (u16, Value) {
    let response = router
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
fn route(document: &Value) -> String {
    format!(
        "/api/v1/documents/{}",
        document["document_id"].as_str().unwrap()
    )
}
fn snapshot(document: &Value) -> Value {
    json!({"document_id":document["document_id"],"version":document["version"],"content_sha256":document["content_sha256"]})
}
fn envelope(key: &str, value: Value) -> Value {
    json!({"type":"doc","attrs":{(key):value},"content":[]})
}
async fn create(router: &Router, name: &str, editor: Value) -> Value {
    let (status, result) = call(
        router,
        "POST",
        "/api/v1/documents",
        "human",
        json!({"create_request_id":name,"title":name,"editor_json":editor}),
    )
    .await;
    assert_eq!(status, 201, "{result}");
    result
}
async fn save(router: &Router, prior: &Value, editor: Value) -> Value {
    let (status, result) = call(
        router,
        "PUT",
        &format!("{}/draft", route(prior)),
        "human",
        json!({"expected_version":prior["version"],"editor_json":editor}),
    )
    .await;
    assert_eq!(status, 200, "{result}");
    assert_eq!(
        result["version"].as_i64(),
        Some(prior["version"].as_i64().unwrap() + 1)
    );
    result
}
async fn refuse(router: &Router, first: &Value, current: &Value) {
    let path = route(current);
    let (status, reply) = call(
        router,
        "POST",
        &format!("{path}/restore"),
        "human",
        json!({"expected_version":current["version"],"restore_version":first["version"]}),
    )
    .await;
    assert_eq!(status, 400, "{reply}");
    assert_eq!(reply["code"], "AAK-DOC-001");
    assert_eq!(
        call(router, "GET", &path, "human", Value::Null).await,
        (200, current.clone())
    );
    assert_eq!(
        call(
            router,
            "GET",
            &format!("{path}/versions/{}", first["version"]),
            "human",
            Value::Null
        )
        .await,
        (200, first.clone())
    );
    assert_eq!(
        call(
            router,
            "GET",
            &format!(
                "{path}/versions/{}",
                current["version"].as_i64().unwrap() + 1
            ),
            "human",
            Value::Null
        )
        .await
        .0,
        404
    );
}

#[tokio::test]
async fn reserved_candidates_and_rubric_restore_refused_but_dedicated_draft_survives() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("reserved.sqlite");
    let router = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    let asset_v1=create(&router,"only-synthetic-asset",
        envelope("archeaxis_ai_asset",json!({"schema":"archeaxis.ai-asset/v1","kind":"memory","content":"fixture","purpose":"old candidate",
            "scope":[],"provenance":[],"expires_at":null,"state":"candidate","members":[],"conflicts":[],"revises":null,"review":null,"source_payload":null}))).await;
    let mut asset_editor = asset_v1["editor_json"].clone();
    asset_editor["attrs"]["archeaxis_ai_asset"]["purpose"] = json!("new candidate");
    let asset_v2 = save(&router, &asset_v1, asset_editor).await;
    refuse(&router, &asset_v1, &asset_v2).await;
    let grant_v1=create(&router,"only-ungranted-candidate",envelope("archeaxis_asset_context_grant",json!({
        "schema":"archeaxis.asset-context-grant/v1","asset":snapshot(&asset_v2),"purpose":"old candidate purpose",
        "consumer":"manual-context-packet","operations":["read_packet"],"authorization_basis":"test candidate only",
        "expires_at":null,"state":"candidate"}))).await;
    let mut grant_editor = grant_v1["editor_json"].clone();
    grant_editor["attrs"]["archeaxis_asset_context_grant"]["purpose"] =
        json!("new candidate purpose");
    let grant_v2 = save(&router, &grant_v1, grant_editor).await;
    refuse(&router, &grant_v1, &grant_v2).await;
    assert_eq!(
        grant_v2["editor_json"]["attrs"]["archeaxis_asset_context_grant"]["state"],
        "candidate"
    );
    let (status,rubric_v1)=call(&router,"POST","/api/v1/machine/rubrics","human",json!({
        "schema":"archeaxis.machine-rubric/v1","request_id":"only-synthetic-rubric","title":"fixture rubric",
        "purpose":"old rubric","criteria":[{"criterion_id":"one","label":"one","expectation":"fixed"}],"sources":[]})).await;
    assert_eq!(status, 201, "{rubric_v1}");
    let mut rubric_editor = rubric_v1["editor_json"].clone();
    rubric_editor["attrs"]["archeaxis_machine_rubric"]["purpose"] = json!("new rubric");
    let rubric_v2 = save(&router, &rubric_v1, rubric_editor).await;
    refuse(&router, &rubric_v1, &rubric_v2).await;
    // Browser owner create/draft operations are unchanged. No activation performed.
    assert_eq!(
        asset_v2["editor_json"]["attrs"]["archeaxis_ai_asset"]["state"],
        "candidate"
    );
    drop(router);
    let reopened = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    for candidate in [&asset_v2, &grant_v2, &rubric_v2] {
        assert_eq!(
            call(&reopened, "GET", &route(candidate), "human", Value::Null).await,
            (200, candidate.clone())
        );
    }
}

#[tokio::test]
async fn exact_keys_current_or_historical_and_unknown_schema_are_protected() {
    let dir = tempfile::tempdir().unwrap();
    let router = archeaxis_api::app(dir.path().join("positions.sqlite").to_str().unwrap()).unwrap();
    let doc = create(&router, "material", json!({"type":"doc","content":[]})).await;
    // These are synthetic position-envelope fixtures for exact namespace classification,
    // not assertions that the placeholder material is an installed classroom.
    for (key, schema, index, binding) in [
        (
            "archeaxis_scene_position",
            "archeaxis.scene-position/v1",
            "step",
            "scene",
        ),
        (
            "archeaxis_imported_course_position",
            "archeaxis.imported-course-position/v1",
            "scene_order",
            "course",
        ),
    ] {
        let value = json!({"schema":schema,"workspace_id":"fixture_workspace",(binding):snapshot(&doc),(index):1,"learning_evidence":"NONE"});
        let first = create(&router, &format!("{key}-v1"), envelope(key, value.clone())).await;
        let mut updated = value;
        updated[index] = json!(2);
        let current = save(&router, &first, envelope(key, updated)).await;
        refuse(&router, &first, &current).await;
        // Legacy drafts may have removed a namespace, or added an internal namespace
        // to an ordinary document. This patch must protect BOTH directions.
        let plain = json!({"type":"doc","content":[]});
        let now_plain = save(&router, &current, plain.clone()).await;
        refuse(&router, &first, &now_plain).await;
        let prior_plain = create(&router, &format!("{key}-old-plain"), plain).await;
        let unknown = save(
            &router,
            &prior_plain,
            envelope(key, json!({"schema":"unknown/v999"})),
        )
        .await;
        refuse(&router, &prior_plain, &unknown).await;
    }
}

#[tokio::test]
async fn ordinary_restore_keeps_exact_history_and_actor_conflict_contract() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("ordinary.sqlite");
    let router = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    let ordinary = |text| json!({"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":text}]}]});
    let v1 = create(
        &router,
        "archeaxis_ai_asset-ordinary-title-only",
        ordinary("first"),
    )
    .await;
    let v2 = save(&router, &v1, ordinary("second")).await;
    let path = route(&v2);
    let restore = format!("{path}/restore");
    assert_eq!(
        call(
            &router,
            "POST",
            &restore,
            "machine",
            json!({"expected_version":2,"restore_version":1})
        )
        .await
        .0,
        403
    );
    assert_eq!(
        call(
            &router,
            "POST",
            &restore,
            "human",
            json!({"expected_version":1,"restore_version":1})
        )
        .await
        .0,
        409
    );
    assert_eq!(
        call(
            &router,
            "POST",
            &restore,
            "human",
            json!({"expected_version":2,"restore_version":99})
        )
        .await
        .0,
        404
    );
    assert_eq!(
        call(&router, "GET", &path, "human", Value::Null).await,
        (200, v2.clone())
    );
    let (status, v3) = call(
        &router,
        "POST",
        &restore,
        "human",
        json!({"expected_version":2,"restore_version":1}),
    )
    .await;
    assert_eq!(status, 200, "{v3}");
    assert_eq!(v3["version"], 3);
    assert_eq!(v3["editor_json"], v1["editor_json"]);
    assert_eq!(v3["content_sha256"], v1["content_sha256"]);
    assert_eq!(
        call(
            &router,
            "GET",
            &format!("{path}/versions/2"),
            "human",
            Value::Null
        )
        .await,
        (200, v2)
    );
    drop(router);
    let reopened = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    assert_eq!(
        call(&reopened, "GET", &path, "human", Value::Null).await,
        (200, v3)
    );
}

#[tokio::test]
async fn tampered_historical_digest_fails_before_write() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("tamper.sqlite");
    let router = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    let first = create(
        &router,
        "synthetic-tamper",
        json!({"type":"doc","content":[]}),
    )
    .await;
    let second=save(&router,&first,json!({"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"synthetic current"}]}]})).await;
    let id = first["document_id"].as_str().unwrap().to_owned();
    drop(router);
    // A deliberate direct mutation is confined to this brand-new synthetic database.
    let conn = rusqlite::Connection::open(&db).unwrap();
    conn.execute(
        "UPDATE document_versions SET content_sha256=?1 WHERE document_id=?2 AND version=1",
        rusqlite::params!["0".repeat(64), id],
    )
    .unwrap();
    drop(conn);
    let router = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    let path = route(&second);
    assert_eq!(
        call(
            &router,
            "POST",
            &format!("{path}/restore"),
            "human",
            json!({"expected_version":2,"restore_version":1})
        )
        .await
        .0,
        400
    );
    assert_eq!(
        call(&router, "GET", &path, "human", Value::Null).await,
        (200, second)
    );
    assert_eq!(
        call(
            &router,
            "GET",
            &format!("{path}/versions/3"),
            "human",
            Value::Null
        )
        .await
        .0,
        404
    );
}

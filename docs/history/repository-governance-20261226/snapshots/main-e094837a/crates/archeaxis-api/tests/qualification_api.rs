//! C06: knowledge qualification endpoint - consumers check active status
//! before reusing a unit as current context.

use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use http_body_util::BodyExt;
use serde_json::Value;
use tower::ServiceExt;

use archeaxis_api::app;

async fn get_qual(router: &axum::Router, id: &str) -> (StatusCode, Value) {
    let resp = router
        .clone()
        .oneshot(
            Request::get(format!("/api/v1/knowledge-items/{id}/qualification"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let status = resp.status();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn post_knowledge(router: &axum::Router, body_text: &str, status: &str) -> String {
    let body = format!(
        r#"{{"knowledge_type":"FACTUAL_CLAIM","body":"{body_text}","status":"{status}","created_by":"owner"}}"#
    );
    let resp = router
        .clone()
        .oneshot(
            Request::post("/api/v1/knowledge-items")
                .header("content-type", "application/json")
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    let s = resp.status();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let text = String::from_utf8_lossy(&bytes).to_string();
    assert!(s == StatusCode::CREATED, "create failed {s}: {text}");
    serde_json::from_str::<Value>(&text).unwrap()["knowledge_id"]
        .as_str()
        .unwrap_or_else(|| panic!("no id in {text}"))
        .to_string()
}

async fn review(router: &axum::Router, id: &str, action: &str) {
    let body = format!(r#"{{"action":"{action}","reviewer":"owner"}}"#);
    let _ = router
        .clone()
        .oneshot(
            Request::post(format!("/api/v1/knowledge-items/{id}/review-decisions"))
                .header("content-type", "application/json")
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
}

async fn review_body(router: &axum::Router, id: &str, body: &str) -> Value {
    let resp = router
        .clone()
        .oneshot(
            Request::post(format!("/api/v1/knowledge-items/{id}/review-decisions"))
                .header("content-type", "application/json")
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    serde_json::from_slice(&bytes).unwrap_or(Value::Null)
}

#[tokio::test]
async fn qualification_reports_currentness_beside_the_immutable_identity() {
    let dir = tempfile::tempdir().unwrap();
    let router = app(dir.path().join("api.sqlite").to_str().unwrap()).unwrap();

    // accepted row -> current and active
    let id = post_knowledge(&router, "qual currentness alpha", "candidate").await;
    review(&router, &id, "accepted").await;
    let (s, v) = get_qual(&router, &id).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(v["exists"], true);
    assert_eq!(v["active"], true);
    assert_eq!(v["status"], "accepted");
    assert_eq!(v["currentness"], "current");
    assert_eq!(v["superseded_by"], Value::Null);
    assert_eq!(v["successor_count"], 0);

    // deprecated row -> readable but not current
    let id2 = post_knowledge(&router, "qual currentness beta", "candidate").await;
    review(&router, &id2, "deprecated").await;
    let (_, v2) = get_qual(&router, &id2).await;
    assert_eq!(v2["active"], false);
    assert_eq!(v2["status"], "deprecated");
    assert_eq!(v2["currentness"], "not_current");

    // modified review keeps the old identity addressable while reporting the
    // successor; the successor itself is current.
    let id3 = post_knowledge(&router, "qual currentness gamma", "candidate").await;
    let reviewed = review_body(
        &router,
        &id3,
        r#"{"action":"modified","reviewer":"owner","note":"fix","new_body":"gamma v2"}"#,
    )
    .await;
    let successor = reviewed["knowledge_id"]
        .as_str()
        .expect("successor id")
        .to_string();
    assert_ne!(successor, id3);
    let (_, old) = get_qual(&router, &id3).await;
    assert_eq!(old["currentness"], "superseded");
    assert_eq!(old["superseded_by"], Value::String(successor.clone()));
    assert_eq!(old["successor_count"], 1);
    assert_eq!(old["exists"], true);
    let (_, newest) = get_qual(&router, &successor).await;
    assert_eq!(newest["currentness"], "current");
    assert_eq!(newest["successor_count"], 0);

    // missing -> 404
    let (s3, _) = get_qual(&router, "k_missing").await;
    assert_eq!(s3, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn qualification_reflects_status_and_active_gate() {
    let dir = tempfile::tempdir().unwrap();
    let router = app(dir.path().join("api.sqlite").to_str().unwrap()).unwrap();

    // accepted row -> active true
    let id = post_knowledge(&router, "qual claim alpha", "candidate").await;
    review(&router, &id, "accepted").await;
    let (s, v) = get_qual(&router, &id).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(v["active"], true);
    assert_eq!(v["exists"], true);

    // deprecated row -> active false even though status is persisted
    let id2 = post_knowledge(&router, "qual claim beta", "candidate").await;
    review(&router, &id2, "deprecated").await;
    let (_, v2) = get_qual(&router, &id2).await;
    assert_eq!(v2["active"], false);

    // missing -> 404
    let (s3, _) = get_qual(&router, "k_missing").await;
    assert_eq!(s3, StatusCode::NOT_FOUND);
}

async fn get_search(router: &axum::Router, q: &str) -> Value {
    let resp = router
        .clone()
        .oneshot(
            Request::get(format!("/api/v1/search?q={q}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    serde_json::from_slice(&bytes).unwrap_or(Value::Null)
}

#[tokio::test]
async fn global_search_returns_chinese_extraction_with_its_original_source() {
    use archeaxis_domain::source::{self, ImportOutcome};
    use archeaxis_store_sqlite::init_workspace;

    let dir = tempfile::tempdir().unwrap();
    let database = dir.path().join("api.sqlite");
    let path = database.to_str().unwrap();
    let mut conn = init_workspace(path).unwrap();
    let source_id =
        match source::import_source(&mut conn, b"%PDF-1.4 scanned fixture", "scan.pdf", None)
            .unwrap()
        {
            ImportOutcome::Imported { source_id, .. } => source_id,
            _ => unreachable!(),
        };
    let engine = "tesseract";
    let head = "重复扫描页独立识别";
    let transform_id = source::record_transform(&mut conn, &source_id, engine, head, None).unwrap();
    drop(conn);

    let router = app(path).unwrap();
    let result = get_search(&router, "%E6%89%AB%E6%8F%8F%E9%A1%B5").await;
    assert_eq!(result["count"], 0);
    assert_eq!(result["transform_count"], 1);
    assert_eq!(
        result["transforms"],
        serde_json::json!([{
            "transform_id": transform_id, "source_id": source_id, "engine": engine, "head": head
        }])
    );
}

#[tokio::test]
async fn search_results_carry_active_qualification() {
    let dir = tempfile::tempdir().unwrap();
    let router = app(dir.path().join("api.sqlite").to_str().unwrap()).unwrap();
    let a = post_knowledge(&router, "alpha active marker zxq1", "candidate").await;
    review(&router, &a, "accepted").await;
    let b = post_knowledge(&router, "beta deprecated marker zxq1", "candidate").await;
    review(&router, &b, "deprecated").await;
    let v = get_search(&router, "zxq1").await;
    let items = v["items"].as_array().unwrap();
    assert_eq!(items.len(), 2, "both rows returned with status");
    let active = items.iter().filter(|it| it["active"] == true).count();
    let inactive = items.iter().filter(|it| it["active"] == false).count();
    assert_eq!(active, 1);
    assert_eq!(inactive, 1);
    // A search hit is not automatically a current basis: the separated view is
    // reported per item instead of only the boolean.
    let current = items
        .iter()
        .find(|it| it["knowledge_id"] == a.as_str())
        .expect("accepted item");
    assert_eq!(current["currentness"], "current");
    assert_eq!(current["status"], "accepted");
    assert_eq!(current["superseded_by"], Value::Null);
    let historical = items
        .iter()
        .find(|it| it["knowledge_id"] == b.as_str())
        .expect("deprecated item");
    assert_eq!(historical["currentness"], "not_current");
    assert_eq!(historical["status"], "deprecated");
    assert_eq!(historical["active"], false);

    // A superseded row stays in the results and names the successor rather than
    // being silently dropped or rewritten.
    let c = post_knowledge(&router, "gamma superseded marker zxq1", "candidate").await;
    let reviewed = review_body(
        &router,
        &c,
        r#"{"action":"modified","reviewer":"owner","note":"fix","new_body":"gamma v2"}"#,
    )
    .await;
    let successor = reviewed["knowledge_id"]
        .as_str()
        .expect("successor")
        .to_string();
    let v = get_search(&router, "zxq1").await;
    let superseded = v["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|it| it["knowledge_id"] == c.as_str())
        .expect("superseded item stays searchable")
        .clone();
    assert_eq!(superseded["currentness"], "superseded");
    assert_eq!(superseded["superseded_by"], Value::String(successor));
    assert_eq!(superseded["active"], false);
}

#[tokio::test]
async fn search_active_only_filters_out_inactive() {
    let dir = tempfile::tempdir().unwrap();
    let router = app(dir.path().join("api.sqlite").to_str().unwrap()).unwrap();
    let a = post_knowledge(&router, "only alpha live zq", "candidate").await;
    review(&router, &a, "accepted").await;
    let b = post_knowledge(&router, "only beta dead zq", "candidate").await;
    review(&router, &b, "deprecated").await;
    let resp = router
        .clone()
        .oneshot(
            Request::get("/api/v1/search?q=zq&active_only=true")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let v: Value = serde_json::from_slice(&bytes).unwrap();
    let items = v["items"].as_array().unwrap();
    assert_eq!(items.len(), 1);
    assert_eq!(items[0]["active"], true);
}

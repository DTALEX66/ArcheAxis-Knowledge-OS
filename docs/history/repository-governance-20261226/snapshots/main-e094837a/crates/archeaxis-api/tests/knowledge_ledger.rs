use std::path::Path;

use axum::{Router, body::Body, http::Request};
use http_body_util::BodyExt;
use rusqlite::params;
use serde_json::Value;
use tower::ServiceExt;

const LEDGER: &str = "/api/v1/knowledge-items";

fn insert_batch(database: &Path, range: std::ops::Range<usize>) {
    let mut conn = archeaxis_store_sqlite::init_workspace(database.to_str().unwrap()).unwrap();
    let tx = conn.transaction().unwrap();
    for index in range {
        tx.execute(
            "INSERT INTO knowledge(knowledge_id,knowledge_type,body,status,created_by,receipt_hash)
             VALUES(?1,'PERSONAL_DEFINITION',?2,'candidate','owner',?3)",
            params![
                format!("entry-{index}"),
                format!("记录 {index}"),
                format!("fixture-{index}")
            ],
        )
        .unwrap();
    }
    tx.commit().unwrap();
}

async fn get(router: &Router, path: &str, actor: &str) -> (u16, Value) {
    let response = router
        .clone()
        .oneshot(
            Request::builder()
                .uri(path)
                .header("x-archeaxis-actor", actor)
                .body(Body::empty())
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

#[tokio::test]
async fn knowledge_ledger_stably_pages_the_saved_versions() {
    let dir = tempfile::tempdir().unwrap();
    let database = dir.path().join("workspace.sqlite");
    insert_batch(&database, 0..53);
    let router = archeaxis_api::app(database.to_str().unwrap()).unwrap();

    let (status, first) = get(&router, LEDGER, "human").await;
    assert_eq!(status, 200);
    assert_eq!(first["snapshot_count"], 53);
    let items = first["items"].as_array().unwrap();
    assert_eq!(items.len(), 50);
    assert_eq!(items[0]["knowledge_id"], "entry-52");
    assert_eq!(items[0]["head"], "记录 52");
    assert_eq!(items[49]["knowledge_id"], "entry-3");
    let continuation = format!("{LEDGER}?cursor={}", first["next_cursor"].as_str().unwrap());

    drop(router);
    insert_batch(&database, 53..54);
    let router = archeaxis_api::app(database.to_str().unwrap()).unwrap();
    let (status, second) = get(&router, &continuation, "human").await;
    assert_eq!(status, 200);
    assert_eq!(second["snapshot_count"], 53);
    assert_eq!(second["next_cursor"], Value::Null);
    assert_eq!(
        second["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry["knowledge_id"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["entry-2", "entry-1", "entry-0"]
    );
    assert_eq!(get(&router, LEDGER, "human").await.1["snapshot_count"], 54);
    assert_eq!(get(&router, LEDGER, "machine").await.0, 403);
    assert_eq!(
        get(&router, &format!("{LEDGER}?cursor=bad"), "human")
            .await
            .0,
        400
    );

    let other = dir.path().join("other.sqlite");
    let other = archeaxis_api::app(other.to_str().unwrap()).unwrap();
    assert_eq!(get(&other, LEDGER, "human").await.1["snapshot_count"], 0);
    assert_eq!(get(&other, &continuation, "human").await.0, 409);
}

//! Imported-course identity, first write and retake through the public router.
use archeaxis_domain::{
    document,
    source::{self, ImportOutcome},
};
use axum::{body::Body, http::Request};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tower::ServiceExt;

const BASE: &str = "/api/v1/learning/provider-activities";

async fn request(app: &axum::Router, path: &str, body: Value, expected: u16) -> Value {
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(path)
                .method(if body.is_null() { "GET" } else { "POST" })
                .header("content-type", "application/json")
                .header("x-archeaxis-actor", "human")
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status().as_u16();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(
        status,
        expected,
        "{}: {}",
        path,
        String::from_utf8_lossy(&bytes)
    );
    serde_json::from_slice(&bytes).unwrap()
}

fn pin(doc: &Value) -> Value {
    json!({"document_id":doc["document_id"],"version":doc["version"],"content_sha256":doc["content_sha256"]})
}

fn submission(event: &str, choices: &[&str]) -> Value {
    let answer = json!({"schema":"archeaxis.openmaic-response/v1","question_type":"single","values":choices});
    json!({"client_event_id":event,"answer":answer.to_string(),"provider_correct":null,"self_report":false,"rating":null})
}

#[tokio::test]
async fn fixed_course_retake_preserves_the_first_answer_and_rejects_cross_version_creation() {
    let temp = tempfile::tempdir().unwrap();
    let path = temp.path().join("retake.sqlite");
    let db = path.to_str().unwrap();
    let mut conn = archeaxis_store_sqlite::init_workspace(db).unwrap();
    let ImportOutcome::Imported { source_id, sha256 } =
        source::import_source(&mut conn, b"Review is pending.", "review.md", None).unwrap()
    else {
        panic!("fresh library")
    };
    let editor = |text: &str| json!({"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":text}]}]});
    let v1 = document::create_optional(
        &mut conn,
        Some(&source_id),
        Some(&sha256),
        "Review",
        editor("Review is pending."),
    )
    .unwrap();
    let id = v1["document_id"].as_str().unwrap();
    let v2 = document::save(&mut conn, id, 1, editor("Different revision.")).unwrap();
    drop(conn);
    // The frontend's JSON.stringify wire order is independent of serde_json::Value map order.
    let qid = format!("q_{}", "1".repeat(64));
    let qv = "2".repeat(64);
    let wire = format!(
        r#"["openmaic-activity/v1",{{"document_id":"{}","version":1,"content_sha256":"{}"}},"{}","{}"]"#,
        id,
        v1["content_sha256"].as_str().unwrap(),
        qid,
        qv
    );
    let key = format!("openmaic_{:x}", Sha256::digest(wire.as_bytes()));
    let activity = json!({"activity_id":key,"material":pin(&v1),"grant":null,
        "provider":{"id":"openmaic","version":"1.3.0"},
        "question":{"question_id":qid,"question_version":qv}});
    let app = archeaxis_api::app(db).unwrap();
    let history = format!("{BASE}/{key}");
    let mut wrong = activity.clone();
    wrong["material"] = pin(&v2);
    request(&app, BASE, wrong, 422).await;
    let mut wrong = activity.clone();
    wrong["question"]["question_version"] = json!("3".repeat(64));
    request(&app, BASE, wrong, 422).await;
    request(&app, &history, Value::Null, 404).await;
    let created = request(&app, BASE, activity.clone(), 201).await;
    assert_eq!(created["material_status"], "historical");
    let attempts = format!("{history}/attempts");
    let first = submission("event1", &["B"]);
    let second = submission("event2", &["A"]);
    for (attempt, answer) in [("try1", &first), ("try2", &second)] {
        request(&app, &attempts, json!({"attempt_id":attempt}), 201).await;
        let submit = format!("{attempts}/{attempt}/submit");
        if attempt == "try1" {
            let mut blank = first.clone();
            blank["answer"] = json!("   ");
            request(&app, &submit, blank, 422).await;
            for values in [&[][..], &[" "][..], &["A", "B"][..]] {
                request(&app, &submit, submission("event1", values), 422).await;
            }
        } else {
            request(&app, &submit, first.clone(), 409).await;
        }
        request(&app, &submit, answer.clone(), 201).await;
        let replay = request(&app, &submit, answer.clone(), 200).await;
        assert_eq!(replay["duplicate"], true);
        request(&app, &submit, submission("late", &["C"]), 409).await;
    }
    let saved = request(&app, &history, Value::Null, 200).await;
    assert_eq!(saved["activity"], activity);
    assert_eq!(saved["attempts"].as_array().unwrap().len(), 2);
    assert_eq!(saved["attempts"][0]["result"], first);
    assert_eq!(saved["attempts"][1]["result"], second);
    let reader =
        rusqlite::Connection::open_with_flags(db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .unwrap();
    let fixed = document::read(&reader, id, Some(1)).unwrap();
    assert_eq!(pin(&fixed), pin(&v1));
    assert_eq!(fixed["source_id"], source_id);
    assert_eq!(fixed["source_revision"], sha256);
    let rows: i64 = reader
        .query_row(
            "SELECT count(*) FROM learning_provider_attempts
             WHERE state='submitted' AND activity_id=?1",
            [key],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(rows, 2);
}

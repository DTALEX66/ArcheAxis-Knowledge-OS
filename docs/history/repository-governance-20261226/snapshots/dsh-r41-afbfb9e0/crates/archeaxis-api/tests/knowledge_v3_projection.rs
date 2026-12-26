//! A04: the Rust/SQLite knowledge writer exposes an explicit V3 projection.

use axum::body::Body;
use axum::http::Request;
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tower::ServiceExt;

use archeaxis_api::app;
use archeaxis_domain::source::{self, ImportOutcome};
use archeaxis_store_sqlite::init_workspace;

async fn json(router: &axum::Router, method: &str, path: &str, body: &str) -> (u16, Value) {
    let request = if matches!(method, "POST" | "PUT") {
        Request::builder()
            .method(method)
            .uri(path)
            .header("content-type", "application/json")
            .body(Body::from(body.to_owned()))
            .unwrap()
    } else {
        Request::get(path).body(Body::empty()).unwrap()
    };
    let response = router.clone().oneshot(request).await.unwrap();
    let status = response.status().as_u16();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let value = serde_json::from_slice(&bytes)
        .unwrap_or_else(|_| json!({"raw": String::from_utf8_lossy(&bytes)}));
    (status, value)
}

#[tokio::test]
async fn research_candidate_pins_the_chosen_snapshot_and_retries_without_resetting_review() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("research-candidate.sqlite");
    let db = db.to_str().unwrap();
    let transform = |job: &str, name: &str| {
        let mut conn = init_workspace(db).unwrap();
        let (source_id, sha256) =
            match source::import_source(&mut conn, name.as_bytes(), name, None).unwrap() {
                ImportOutcome::Imported { source_id, sha256 }
                | ImportOutcome::Duplicate { source_id, sha256 } => (source_id, sha256),
            };
        let id = source::record_transform(
            &mut conn,
            &source_id,
            "text",
            "A😀B supports the observation.",
            None,
        )
        .unwrap();
        conn.execute(
            "INSERT INTO jobs(job_id,kind,state,input_ref,engine,transform_id) VALUES(?1,'text','succeeded',?2,'fixture',?3)",
            rusqlite::params![job, source_id, id],
        ).unwrap();
        let reference = json!({"kind":"source","source_id":source_id,"sha256":sha256});
        let selected = json!({"knowledge_type":"FACTUAL_CLAIM","body":"A research knowledge candidate.",
            "source_id":source_id,"job_id":job,"transform_id":id,
            "selection_start_utf16":3,"selection_end_utf16":4,"quote":"B"});
        (reference, selected)
    };
    let (cited, selection) = transform("cited-job", "cited.txt");
    let (unrelated, unrelated_selection) = transform("unrelated-job", "unrelated.txt");
    let counts = || {
        init_workspace(db)
            .unwrap()
            .query_row(
                "SELECT (SELECT count(*) FROM knowledge), (SELECT count(*) FROM anchors),
                    (SELECT count(*) FROM review_events), (SELECT count(*) FROM workspace_meta)",
                [],
                |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, i64>(2)?,
                        row.get::<_, i64>(3)?,
                    ))
                },
            )
            .unwrap()
    };

    let router = app(db).unwrap();
    let mut editor = json!({"type":"doc","content":[],"attrs":{"archeaxis_research":{
        "schema":"archeaxis.research/v1","question":"What supports the observation?",
        "materials":[{"id":"cited","note":"Used in the conclusion","reference":cited},
                     {"id":"unrelated","note":"Only in the material collection","reference":unrelated}],
        "hypotheses":[],"methods":[],"experiments":[],"counterevidence":[],"unresolved":[],
        "conclusions":[{"id":"conclusion","text":"Original observation","sources":[cited],"basis":[]}]
    }}});
    let (status, v1) = json(
        &router,
        "POST",
        "/api/v1/documents",
        &json!({"title":"Pinned research fixture","editor_json":editor}).to_string(),
    )
    .await;
    assert_eq!(status, 201, "{v1}");
    let document_id = v1["document_id"].as_str().unwrap();
    let origin = |doc: &Value| {
        json!({"document_id":document_id,"version":doc["version"],
        "content_sha256":doc["content_sha256"],"conclusion_id":"conclusion"})
    };

    editor["attrs"]["archeaxis_research"]["conclusions"][0]["text"] = json!("Refined observation");
    editor["content"] =
        json!([{"type":"paragraph","content":[{"type":"text","text":"Later research revision"}]}]);
    let (status, v2) = json(
        &router,
        "PUT",
        &format!("/api/v1/documents/{document_id}/draft"),
        &json!({"expected_version":1,"editor_json":editor}).to_string(),
    )
    .await;
    assert_eq!(status, 200, "{v2}");
    assert_eq!(v2["version"], 2);
    assert_ne!(v1["content_sha256"], v2["content_sha256"]);

    let route = "/api/v1/knowledge-items/from-research-transform";
    let mut fixed = selection.clone();
    fixed["research_origin"] = origin(&v1);
    let mut wrong_hash = fixed.clone();
    wrong_hash["research_origin"]["content_sha256"] = v2["content_sha256"].clone();
    let mut wrong_source = unrelated_selection;
    wrong_source["research_origin"] = origin(&v1);
    let mut wrong_conclusion = fixed.clone();
    wrong_conclusion["research_origin"]["conclusion_id"] = json!("missing-conclusion");
    let before = counts();
    for request in [wrong_hash, wrong_source, wrong_conclusion] {
        let (status, failure) = json(&router, "POST", route, &request.to_string()).await;
        assert_eq!(status, 400, "{failure}");
        assert_eq!(
            counts(),
            before,
            "rejected research binding left durable rows"
        );
    }

    let (status, first) = json(&router, "POST", route, &fixed.to_string()).await;
    assert_eq!(status, 201, "{first}");
    assert_eq!(first["status"], "candidate");
    assert_eq!(first["research_origin"], origin(&v1));
    let first_id = first["knowledge_id"].as_str().unwrap();
    let detail_path = format!("/api/v1/knowledge-items/{first_id}/v3");
    let (status, detail) = json(&router, "GET", &detail_path, "").await;
    assert_eq!(status, 200, "{detail}");
    assert_eq!(detail["research_origin"], origin(&v1));
    assert_eq!(detail["requires_human_review"], true);
    assert_eq!(detail["source_id"], cited["source_id"]);
    assert_eq!(detail["anchor_id"], first["anchor_id"]);

    let (status, reviewed) = json(
        &router,
        "POST",
        &format!("/api/v1/knowledge-items/{first_id}/review-decisions"),
        r#"{"action":"accepted","reviewer":"owner","note":"Checked the chosen research revision"}"#,
    )
    .await;
    assert_eq!(status, 200, "{reviewed}");
    let reviewed_counts = counts();
    drop(router);
    let router = app(db).unwrap();
    let (status, retry) = json(&router, "POST", route, &fixed.to_string()).await;
    assert_eq!(status, 201, "{retry}");
    assert_eq!(retry["knowledge_id"], first_id);
    assert_eq!(retry["anchor_id"], first["anchor_id"]);
    assert_eq!(retry["status"], "accepted");
    assert_eq!(retry["research_origin"], origin(&v1));
    assert_eq!(counts(), reviewed_counts);
    let (status, after_review) = json(&router, "GET", &detail_path, "").await;
    assert_eq!(status, 200, "{after_review}");
    assert_eq!(after_review["status"], "accepted");
    assert_eq!(after_review["research_origin"], origin(&v1));

    let mut later = fixed;
    later["research_origin"] = origin(&v2);
    let (status, newest) = json(&router, "POST", route, &later.to_string()).await;
    assert_eq!(status, 201, "{newest}");
    assert_ne!(newest["knowledge_id"], first_id);
    let detail = |id: &Value| format!("/api/v1/knowledge-items/{}/v3", id.as_str().unwrap());
    let (status, later_detail) = json(&router, "GET", &detail(&newest["knowledge_id"]), "").await;
    assert_eq!(status, 200, "{later_detail}");
    assert_eq!(later_detail["research_origin"], origin(&v2));
    assert_eq!(later_detail["status"], "candidate");
    assert_eq!(json(&router, "GET", &detail_path, "").await.1, after_review);

    let mut legacy = selection;
    legacy["body"] = json!("An existing source-only candidate.");
    let (status, unbound) = json(
        &router,
        "POST",
        "/api/v1/knowledge-items/from-transform",
        &legacy.to_string(),
    )
    .await;
    assert_eq!(status, 201, "{unbound}");
    let (status, unbound_detail) =
        json(&router, "GET", &detail(&unbound["knowledge_id"]), "").await;
    assert_eq!(status, 200, "{unbound_detail}");
    assert!(unbound_detail.get("research_origin").is_none());
    assert_eq!(unbound_detail["source_id"], cited["source_id"]);
    assert_eq!(unbound_detail["status"], "candidate");
}

#[tokio::test]
async fn v3_projection_preserves_personal_source_without_external_admission_gate() {
    let dir = tempfile::tempdir().unwrap();
    let router = app(dir.path().join("knowledge.sqlite").to_str().unwrap()).unwrap();
    let (status, created) = json(
        &router,
        "POST",
        "/api/v1/knowledge-items",
        r#"{"knowledge_type":"PERSONAL_DEFINITION","body":"my local definition","status":"accepted","created_by":"owner"}"#,
    )
    .await;
    assert_eq!(status, 201);
    let created_id = created["knowledge_id"].as_str().unwrap();

    let (status, projected) = json(
        &router,
        "GET",
        &format!("/api/v1/knowledge-items/{created_id}/v3"),
        "",
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(projected["schema_version"], "3.0.0");
    assert_eq!(projected["source_type"], "personal_definition");
    assert_eq!(projected["owner"], "human");
    assert_eq!(projected["status"], "accepted");
    assert_eq!(projected["support_level"], "none");
    assert_eq!(projected["confidence"], serde_json::Value::Null);
    assert_eq!(projected["external_evidence"], serde_json::json!([]));
    assert_eq!(projected["requires_human_review"], false);
}

#[tokio::test]
async fn v3_projection_keeps_machine_candidates_and_revision_links_explicit() {
    let dir = tempfile::tempdir().unwrap();
    let router = app(dir.path().join("knowledge.sqlite").to_str().unwrap()).unwrap();
    let (_, first) = json(
        &router,
        "POST",
        "/api/v1/knowledge-items",
        r#"{"knowledge_type":"FACTUAL_CLAIM","body":"machine v1","status":"candidate","created_by":"python-worker"}"#,
    )
    .await;
    let first_id = first["knowledge_id"].as_str().unwrap();
    let (_, revised) = json(
        &router,
        "POST",
        &format!("/api/v1/knowledge-items/{first_id}/review-decisions"),
        r#"{"action":"modified","reviewer":"owner","new_body":"machine v2"}"#,
    )
    .await;
    let revised_id = revised["knowledge_id"].as_str().unwrap();

    let (status, projected) = json(
        &router,
        "GET",
        &format!("/api/v1/knowledge-items/{revised_id}/v3"),
        "",
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(projected["source_type"], "machine_candidate");
    assert_eq!(projected["owner"], "machine");
    assert_eq!(projected["status"], "candidate");
    assert_eq!(projected["requires_human_review"], true);
    assert_eq!(projected["supersedes"], serde_json::json!([first_id]));

    let (status, old_projected) = json(
        &router,
        "GET",
        &format!("/api/v1/knowledge-items/{first_id}/v3"),
        "",
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(
        old_projected["superseded_by"],
        serde_json::json!([revised_id])
    );
}

#[tokio::test]
async fn v3_projection_returns_not_found_without_touching_the_writer() {
    let dir = tempfile::tempdir().unwrap();
    let router = app(dir.path().join("knowledge.sqlite").to_str().unwrap()).unwrap();
    let (status, payload) = json(&router, "GET", "/api/v1/knowledge-items/missing/v3", "").await;
    assert_eq!(status, 404);
    assert!(payload.is_object());
}

#[tokio::test]
async fn v3_write_persists_governance_metadata_and_carries_it_across_revision() {
    let dir = tempfile::tempdir().unwrap();
    let router = app(dir.path().join("knowledge.sqlite").to_str().unwrap()).unwrap();
    let (status, created) = json(
        &router,
        "POST",
        "/api/v1/knowledge-items",
        r#"{"knowledge_type":"PERSONAL_DEFINITION","body":"temporal personal fact","status":"candidate","created_by":"owner","v3":{"source_type":"personal_experience","owner":"human","support_level":"moderate","confidence":0.75,"risk_level":"medium","valid_from":"2026-09-01T00:00:00+00:00","valid_to":"2026-09-30T00:00:00+00:00","external_evidence":["synthetic-reference:aaos-a04-1"],"requires_human_review":true}}"#,
    )
    .await;
    assert_eq!(status, 201);
    let id = created["knowledge_id"].as_str().unwrap();

    // A04: the entry form's governed fields must survive a full Core app
    // restart, not only an in-process projection read.
    drop(router);
    let router = app(dir.path().join("knowledge.sqlite").to_str().unwrap()).unwrap();

    let (status, projected) = json(
        &router,
        "GET",
        &format!("/api/v1/knowledge-items/{id}/v3"),
        "",
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(projected["support_level"], "moderate");
    assert_eq!(projected["confidence"], 0.75);
    assert_eq!(projected["risk_level"], "medium");
    assert_eq!(projected["source_type"], "personal_experience");
    assert_eq!(projected["owner"], "human");
    assert_eq!(projected["status"], "candidate");
    assert_eq!(
        projected["external_evidence"],
        serde_json::json!(["synthetic-reference:aaos-a04-1"])
    );
    assert_eq!(projected["requires_human_review"], true);
    assert_eq!(projected["valid_from"], "2026-09-01T00:00:00+00:00");
    assert_eq!(projected["valid_to"], "2026-09-30T00:00:00+00:00");

    let (status, revised) = json(
        &router,
        "POST",
        &format!("/api/v1/knowledge-items/{id}/review-decisions"),
        r#"{"action":"modified","reviewer":"owner","new_body":"corrected temporal personal fact"}"#,
    )
    .await;
    assert_eq!(status, 200);
    let revised_id = revised["knowledge_id"].as_str().unwrap();
    let (status, revised_projection) = json(
        &router,
        "GET",
        &format!("/api/v1/knowledge-items/{revised_id}/v3"),
        "",
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(revised_projection["confidence"], 0.75);
    assert_eq!(revised_projection["risk_level"], "medium");
    assert_eq!(revised_projection["supersedes"], serde_json::json!([id]));
}

#[tokio::test]
async fn v3_write_rejects_invalid_temporal_and_machine_governance() {
    let dir = tempfile::tempdir().unwrap();
    let router = app(dir.path().join("knowledge.sqlite").to_str().unwrap()).unwrap();
    let (status, _) = json(
        &router,
        "POST",
        "/api/v1/knowledge-items",
        r#"{"knowledge_type":"PERSONAL_DEFINITION","body":"bad dates","status":"accepted","created_by":"owner","v3":{"source_type":"personal_definition","owner":"human","valid_from":"2026-09-30T00:00:00+00:00","valid_to":"2026-09-01T00:00:00+00:00"}}"#,
    )
    .await;
    assert_eq!(status, 400);

    let (status, _) = json(
        &router,
        "POST",
        "/api/v1/knowledge-items",
        r#"{"knowledge_type":"FACTUAL_CLAIM","body":"machine accepted","status":"accepted","created_by":"python-worker","v3":{"source_type":"machine_candidate","owner":"machine"}}"#,
    )
    .await;
    assert_eq!(status, 400);
}

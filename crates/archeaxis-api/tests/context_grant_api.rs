//! INTEGRATED Core/SQLite with a SYNTHETIC isolated Python answer worker.
use archeaxis_application::executor::Executor;
use archeaxis_domain::knowledge;
use axum::{Router, body::Body, http::Request};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use std::path::PathBuf;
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
const FAST_WORKER: &str = "import json\nfrom pathlib import Path\np=Path(__file__).with_suffix('.count')\np.write_text(str(int(p.read_text())+1) if p.exists() else '1')\nprint(json.dumps({'answer':'SYNTHETIC answer','model':'synthetic/local'}))\n";
const SLOW_WORKER: &str = "import json,time\nfrom pathlib import Path\np=Path(__file__).with_suffix('.count')\np.write_text(str(int(p.read_text())+1) if p.exists() else '1')\ntime.sleep(12)\nprint(json.dumps({'answer':'SYNTHETIC answer','model':'synthetic/local'}))\n";
async fn fixture(dir: &std::path::Path) -> (Router, String) {
    fixture_worker(dir, FAST_WORKER).await
}
async fn fixture_worker(dir: &std::path::Path, source: &str) -> (Router, String) {
    let python = PathBuf::from(std::env::var_os("ARCHEAXIS_PYTHON").unwrap());
    let worker = dir.join("answer.py");
    std::fs::write(&worker, source).unwrap();
    let executor = Executor::open_routes(
        &dir.join("db.sqlite"),
        &dir.join("staging"),
        &python,
        &PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../services/python-workers/transport/text_ndjson.py"),
        &[("machine.answer", worker)],
    )
    .await
    .unwrap();
    let id = executor
        .store()
        .submit(|conn| {
            use rusqlite::OptionalExtension;
            let existing: Option<String> = conn
                .query_row(
                    "SELECT knowledge_id FROM knowledge WHERE body=?1",
                    ["SYNTHETIC authorized context"],
                    |r| r.get(0),
                )
                .optional()?;
            match existing {
                Some(id) => Ok(id),
                None => knowledge::create_knowledge(
                    conn,
                    "NOTE",
                    "SYNTHETIC authorized context",
                    "accepted",
                    None,
                    None,
                    "owner",
                ),
            }
        })
        .await
        .unwrap()
        .unwrap();
    (archeaxis_api::runtime::router(executor), id)
}
fn editor(id: &str, state: &str) -> Value {
    json!({"type":"doc","attrs":{"archeaxis_context_grant":{
    "schema":"archeaxis.context-grant/v1","purpose":"answer this project question","consumer":"local-machine",
    "operations":["answer"],"knowledge_id":id,"provenance":[],"authorization_basis":"explicit fixture owner grant",
    "expires_at":null,"state":state}},"content":[]})
}
fn consumption(doc: &Value) -> Value {
    json!({"document_id":doc["document_id"],"version":doc["version"],
    "content_sha256":doc["content_sha256"],"purpose":"answer this project question"})
}

#[tokio::test]
async fn relation_proposal_binds_actual_worker_input_and_needs_explicit_human_adoption() {
    use archeaxis_domain::relation_proposal;
    use sha2::{Digest, Sha256};
    let dir = tempfile::tempdir().unwrap();
    let worker = r#"import hashlib,json,sys
from pathlib import Path
p=Path(__file__).with_suffix('.count')
p.write_text(str(int(p.read_text())+1) if p.exists() else '1')
inputs=json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
assert inputs['source_document']['text']=='SYNTHETIC exact fixed document'
assert inputs['target_knowledge']['text']=='SYNTHETIC authorized context'
assert set(inputs)=={'source_document','target_knowledge'}
f=json.loads(Path(sys.argv[sys.argv.index('--response-format-file')+1]).read_text())
h=hashlib.sha256(json.dumps(f,sort_keys=True,separators=(',',':')).encode()).hexdigest()
print(json.dumps({'answer':'{"kind":"supports","label":"Same explicit basis"}','model':'synthetic/local',
 'response_format':f,'response_format_sha256':h,'format_validation':'VALID','answer_source':'content',
 'finish_reason':'stop','truncated':False,'loss_receipt':{'params':{'authority':'candidate'}}}))
"#;
    let (router, target) = fixture_worker(dir.path(), worker).await;
    let (status, source) = call(&router, "POST", "/api/v1/documents", "human", json!({
        "title":"Proposal source","editor_json":{"type":"doc","content":[
            {"type":"paragraph","content":[{"type":"text","text":"SYNTHETIC exact fixed document"}]}
        ]}
    })).await;
    assert_eq!(status, 201, "{source}");
    let (status, grant) = call(
        &router,
        "POST",
        "/api/v1/documents",
        "human",
        json!({"title":"Grant","editor_json":editor(&target,"granted")}),
    )
    .await;
    assert_eq!(status, 201, "{grant}");
    let request = json!({
        "client_request_id":"fixed-relation-proposal","knowledge_id":target,
        "question":relation_proposal::QUESTION,"context_grant":consumption(&grant),
        "relation_proposal":{"source":{"document_id":source["document_id"],"version":source["version"],
            "content_sha256":source["content_sha256"]},
            "source_text_sha256":format!("{:x}",Sha256::digest(source["text_projection"].as_str().unwrap().as_bytes()))}
    });
    let mut mismatch = request.clone();
    mismatch["relation_proposal"]["source_text_sha256"] = json!("0".repeat(64));
    assert_eq!(
        call(
            &router,
            "POST",
            "/api/v1/machine/answers",
            "human",
            mismatch
        )
        .await
        .0,
        409
    );
    assert_eq!(
        call(
            &router,
            "POST",
            "/api/v1/machine/answers",
            "machine",
            request.clone()
        )
        .await
        .0,
        403
    );
    assert!(!dir.path().join("answer.count").exists());
    let (status, candidate) = call(
        &router,
        "POST",
        "/api/v1/machine/answers",
        "human",
        request.clone(),
    )
    .await;
    assert_eq!(status, 200, "{candidate}");
    let proposal = &candidate["relation_proposal"];
    assert_eq!(proposal["schema"], "archeaxis.relation-proposal/v1");
    assert_eq!(proposal["source"], request["relation_proposal"]["source"]);
    assert_eq!(
        proposal["suggestion"],
        json!({"kind":"supports","label":"Same explicit basis"})
    );
    assert_eq!(proposal["model"], "synthetic/local");
    let (status, replay) = call(&router, "POST", "/api/v1/machine/answers", "human", request).await;
    assert_eq!((status, replay), (200, candidate.clone()));
    assert_eq!(
        std::fs::read_to_string(dir.path().join("answer.count")).unwrap(),
        "1"
    );

    let route = format!(
        "/api/v1/documents/{}",
        source["document_id"].as_str().unwrap()
    );
    let graph_route = format!("{route}/relations?provenance=true");
    let (_, before) = call(&router, "GET", &graph_route, "human", Value::Null).await;
    assert_eq!(before["edges"], json!([]));
    let mut edited = source["editor_json"].clone();
    edited["attrs"] = json!({"archeaxis_relations":{"schema":"archeaxis.relations/v1","relations":[
        {"id":"chosen_relation","kind":proposal["suggestion"]["kind"],
         "label":proposal["suggestion"]["label"],"target":proposal["target"]}
    ]}});
    let draft = json!({"expected_version":1,"editor_json":edited,"relation_intent":{
        "request_id":"human-adopts","declare":[],"adopt":[{"relation_id":"chosen_relation","answer_id":proposal["answer_id"]}]
    }});
    let mut forged = draft.clone();
    forged["relation_intent"]["adopt"][0]["answer_id"] = json!("ordinary-answer");
    assert_eq!(
        call(&router, "PUT", &format!("{route}/draft"), "human", forged)
            .await
            .0,
        400
    );
    let mut changed = draft.clone();
    changed["editor_json"]["attrs"]["archeaxis_relations"]["relations"][0]["label"] =
        json!("Different label");
    assert_eq!(
        call(&router, "PUT", &format!("{route}/draft"), "human", changed)
            .await
            .0,
        400
    );
    let (status, saved) = call(
        &router,
        "PUT",
        &format!("{route}/draft"),
        "human",
        draft.clone(),
    )
    .await;
    assert_eq!(status, 200, "{saved}");
    let (status, replay) = call(&router, "PUT", &format!("{route}/draft"), "human", draft).await;
    assert_eq!((status, replay), (200, saved));
    let (_, after) = call(&router, "GET", &graph_route, "human", Value::Null).await;
    assert_eq!(
        after["edges"][0]["provenance"],
        json!({
            "kind":"ai_inferred","answer_id":proposal["answer_id"],"model":"synthetic/local",
            "output_sha256":proposal["output_sha256"],"adoption":{"requested_by":"human","request_id":"human-adopts"}
        })
    );
    assert_eq!(
        std::fs::read_to_string(dir.path().join("answer.count")).unwrap(),
        "1"
    );
}

#[tokio::test]
async fn context_grant_access_follows_restore_without_rewriting_the_document() {
    let dir = tempfile::tempdir().unwrap();
    let (router, id) = fixture(dir.path()).await;
    let create = json!({"title":"SYNTHETIC grant","editor_json":editor(&id,"granted")});
    let (status, doc) = call(
        &router,
        "POST",
        "/api/v1/documents",
        "human",
        create.clone(),
    )
    .await;
    assert_eq!(status, 201);
    let route = format!("/api/v1/documents/{}", doc["document_id"].as_str().unwrap());
    let (status, before) = call(&router, "GET", &route, "human", Value::Null).await;
    assert_eq!(status, 200);
    assert_eq!(before["context_grant_access"]["restore_epoch"], "initial");
    assert_eq!(before["context_grant_access"]["fenced"], false);
    drop(router);
    let mut conn =
        archeaxis_store_sqlite::init_workspace(dir.path().join("db.sqlite").to_str().unwrap())
            .unwrap();
    let tx = conn.transaction().unwrap();
    archeaxis_store_sqlite::authorization_fence::install_after_restore(&tx).unwrap();
    tx.commit().unwrap();
    let epoch = archeaxis_store_sqlite::authorization_fence::authorization_epoch(&conn)
        .unwrap()
        .unwrap();
    drop(conn);
    let (router, _) = fixture(dir.path()).await;
    let (status, old) = call(&router, "GET", &route, "human", Value::Null).await;
    assert_eq!(status, 200);
    for key in ["editor_json", "content_sha256", "document_id", "version"] {
        assert_eq!(old[key], doc[key]);
    }
    assert_eq!(old["context_grant_access"]["restore_epoch"], epoch);
    assert_eq!(old["context_grant_access"]["fenced"], true);
    let (status, new) = call(&router, "POST", "/api/v1/documents", "human", create).await;
    assert_eq!(status, 201, "{new}");
    let new_route = format!("/api/v1/documents/{}", new["document_id"].as_str().unwrap());
    assert_ne!(route, new_route);
    let (status, fresh) = call(&router, "GET", &new_route, "human", Value::Null).await;
    assert_eq!(status, 200);
    assert_eq!(fresh["context_grant_access"]["restore_epoch"], epoch);
    assert_eq!(fresh["context_grant_access"]["fenced"], false);
    assert!(!dir.path().join("answer.count").exists());
}

#[tokio::test]
async fn restored_grant_receipt_binds_request_but_never_claims_prior_execution_did_not_happen() {
    use sha2::{Digest, Sha256};
    let dir = tempfile::tempdir().unwrap();
    let (router, id) = fixture(dir.path()).await;
    let (status, doc) = call(
        &router,
        "POST",
        "/api/v1/documents",
        "human",
        json!({"title":"restore test grant","editor_json":editor(&id,"granted")}),
    )
    .await;
    assert_eq!(status, 201);
    let request = json!({"client_request_id":"restore_receipt_original","knowledge_id":id,
        "question":"SYNTHETIC secret question","context_grant":consumption(&doc)});
    assert_eq!(
        call(
            &router,
            "POST",
            "/api/v1/machine/answers",
            "human",
            request.clone()
        )
        .await
        .0,
        200
    );
    drop(router);
    let mut conn =
        archeaxis_store_sqlite::init_workspace(dir.path().join("db.sqlite").to_str().unwrap())
            .unwrap();
    let tx = conn.transaction().unwrap();
    archeaxis_store_sqlite::authorization_fence::install_after_restore(&tx).unwrap();
    tx.commit().unwrap();
    drop(conn);
    let (router, _) = fixture(dir.path()).await;
    let (status, receipt) = call(
        &router,
        "POST",
        "/api/v1/machine/answers",
        "human",
        request.clone(),
    )
    .await;
    assert_eq!(status, 403);
    assert_eq!(receipt["reason_code"], "RESTORED_GRANT_FENCED");
    assert_eq!(receipt["execution_state"], "NOT_EXECUTED");
    assert_eq!(receipt["execution_scope"], "CURRENT_INVOCATION");
    assert_eq!(receipt["prior_request_execution"], "UNVERIFIED");
    assert_eq!(receipt["answer_published"], false);
    assert_eq!(
        receipt["grant"],
        json!({"document_id":doc["document_id"],"version":doc["version"],"content_sha256":doc["content_sha256"]})
    );
    let normalized = json!({"operation":"answer","request":{
        "knowledge_id":id,"question":request["question"],"max_tokens":2048,"timeout_s":120,
        "context_grant":request["context_grant"],"asset_context_grant":null,
        "client_request_id":request["client_request_id"],"retest_of":null}});
    assert_eq!(
        receipt["request_sha256"],
        format!("{:x}", Sha256::digest(normalized.to_string().as_bytes()))
    );
    assert!(!receipt.to_string().contains("SYNTHETIC secret question"));
    assert!(!receipt.to_string().contains("answer this project question"));
    assert_eq!(
        std::fs::read_to_string(dir.path().join("answer.count")).unwrap(),
        "1"
    );
    // An ordinary invalid snapshot on a new post-restore grant must remain generic.
    let (status, new_grant) = call(
        &router,
        "POST",
        "/api/v1/documents",
        "human",
        json!({"title":"new grant","editor_json":editor(&id,"granted")}),
    )
    .await;
    assert_eq!(status, 201);
    let mut fresh = request.clone();
    fresh["client_request_id"] = json!("restore_receipt_fresh");
    fresh["context_grant"] = consumption(&new_grant);
    let mut invalid = fresh.clone();
    invalid["context_grant"]["content_sha256"] = json!("0".repeat(64));
    let (status, generic) =
        call(&router, "POST", "/api/v1/machine/answers", "human", invalid).await;
    assert_eq!(status, 403);
    assert_ne!(generic["reason_code"], "RESTORED_GRANT_FENCED");
    assert_eq!(
        call(&router, "POST", "/api/v1/machine/answers", "human", fresh)
            .await
            .0,
        200
    );
    assert_eq!(
        std::fs::read_to_string(dir.path().join("answer.count")).unwrap(),
        "2"
    );
    // Corrupt fence is enforcement denial, not proof of membership in a valid restore fence.
    drop(router);
    let conn =
        archeaxis_store_sqlite::init_workspace(dir.path().join("db.sqlite").to_str().unwrap())
            .unwrap();
    conn.execute(
        "UPDATE workspace_meta SET value='broken' WHERE key='authorization_restore_fence'",
        [],
    )
    .unwrap();
    drop(conn);
    let (router, _) = fixture(dir.path()).await;
    let (status, generic) =
        call(&router, "POST", "/api/v1/machine/answers", "human", request).await;
    assert_eq!(status, 403);
    assert_ne!(generic["reason_code"], "RESTORED_GRANT_FENCED");
    assert_eq!(
        std::fs::read_to_string(dir.path().join("answer.count")).unwrap(),
        "2"
    );
}

#[tokio::test]
async fn frozen_answer_identity_serializes_concurrent_retries_survives_restart_and_refuses_conflict()
 {
    let dir = tempfile::tempdir().unwrap();
    let (router, id) = fixture(dir.path()).await;
    let (status, doc) = call(
        &router,
        "POST",
        "/api/v1/documents",
        "human",
        json!({"title":"retry grant","editor_json":editor(&id,"granted")}),
    )
    .await;
    assert_eq!(status, 201);
    let request = json!({"client_request_id":"answer_retry_fixture","knowledge_id":id,"question":"SYNTHETIC original question","context_grant":consumption(&doc)});
    let (first, second) = tokio::join!(
        call(
            &router,
            "POST",
            "/api/v1/machine/answers",
            "human",
            request.clone()
        ),
        call(
            &router,
            "POST",
            "/api/v1/machine/answers",
            "human",
            request.clone()
        )
    );
    assert_eq!(first.0, 200, "{}", first.1);
    assert_eq!(second.0, 200, "{}", second.1);
    assert_eq!(first.1, second.1);
    assert_eq!(
        std::fs::read_to_string(dir.path().join("answer.count")).unwrap(),
        "1"
    );
    let mut conflict = request.clone();
    conflict["question"] = json!("different question with same identity");
    assert_eq!(
        call(
            &router,
            "POST",
            "/api/v1/machine/answers",
            "human",
            conflict
        )
        .await
        .0,
        409
    );
    drop(router);
    let (restarted, _) = fixture(dir.path()).await;
    let replay = call(
        &restarted,
        "POST",
        "/api/v1/machine/answers",
        "human",
        request.clone(),
    )
    .await;
    assert_eq!(replay.0, 200, "{}", replay.1);
    assert_eq!(replay.1, first.1);
    assert_eq!(
        std::fs::read_to_string(dir.path().join("answer.count")).unwrap(),
        "1"
    );
    let draft = format!(
        "/api/v1/documents/{}/draft",
        doc["document_id"].as_str().unwrap()
    );
    assert_eq!(
        call(
            &restarted,
            "PUT",
            &draft,
            "human",
            json!({"expected_version":1,"editor_json":editor(&id,"revoked")})
        )
        .await
        .0,
        200
    );
    assert_eq!(
        call(
            &restarted,
            "POST",
            "/api/v1/machine/answers",
            "human",
            request
        )
        .await
        .0,
        403
    );
    assert_eq!(
        std::fs::read_to_string(dir.path().join("answer.count")).unwrap(),
        "1"
    );
    let (_, receipt) = call(
        &restarted,
        "GET",
        &format!(
            "/api/v1/machine/tasks/{}",
            first.1["answer_id"].as_str().unwrap()
        ),
        "human",
        Value::Null,
    )
    .await;
    assert_eq!(
        serde_json::from_str::<Value>(receipt["conditions"].as_str().unwrap()).unwrap(),
        first.1
    );
}

#[tokio::test]
async fn frozen_answer_duplicate_waits_past_the_old_admission_window_and_replays_once() {
    let dir = tempfile::tempdir().unwrap();
    let (router, id) = fixture_worker(dir.path(), SLOW_WORKER).await;
    let (status, doc) = call(
        &router,
        "POST",
        "/api/v1/documents",
        "human",
        json!({"title":"slow retry grant","editor_json":editor(&id,"granted")}),
    )
    .await;
    assert_eq!(status, 201);
    let request = json!({"client_request_id":"answer_slow_retry_fixture","knowledge_id":id,"question":"SYNTHETIC slow original question","context_grant":consumption(&doc)});
    let (first, second) = tokio::join!(
        call(
            &router,
            "POST",
            "/api/v1/machine/answers",
            "human",
            request.clone()
        ),
        call(
            &router,
            "POST",
            "/api/v1/machine/answers",
            "human",
            request.clone()
        )
    );
    assert_eq!(first.0, 200, "{}", first.1);
    assert_eq!(
        second.0, 200,
        "a frozen duplicate must wait for the running execution instead of a fixed busy window: {}",
        second.1
    );
    assert_eq!(first.1, second.1);
    assert_eq!(
        std::fs::read_to_string(dir.path().join("answer.count")).unwrap(),
        "1",
        "the duplicate must replay the frozen answer instead of running the worker again"
    );
    drop(router);
    let (restarted, _) = fixture(dir.path()).await;
    let replay = call(
        &restarted,
        "POST",
        "/api/v1/machine/answers",
        "human",
        request,
    )
    .await;
    assert_eq!(replay.0, 200, "{}", replay.1);
    assert_eq!(replay.1, first.1);
    assert_eq!(
        std::fs::read_to_string(dir.path().join("answer.count")).unwrap(),
        "1"
    );
}

#[tokio::test]
async fn human_context_grant_is_pinned_consumed_and_revoked_without_rewriting_answers() {
    let dir = tempfile::tempdir().unwrap();
    let (router, id) = fixture(dir.path()).await;
    let create = json!({"title":"context","create_request_id":"context-api-fixture","editor_json":editor(&id,"granted")});
    assert_eq!(
        call(
            &router,
            "POST",
            "/api/v1/documents",
            "machine",
            create.clone()
        )
        .await
        .0,
        403
    );
    let (status, doc) = call(&router, "POST", "/api/v1/documents", "human", create).await;
    assert_eq!(status, 201, "{doc}");
    let request = json!({"knowledge_id":id,"question":"SYNTHETIC question","context_grant":consumption(&doc)});
    let (status, answer) = call(
        &router,
        "POST",
        "/api/v1/machine/answers",
        "human",
        request.clone(),
    )
    .await;
    assert_eq!(status, 200, "{answer}");
    assert_eq!(
        answer["context_authorization"]["current_permission_valid"],
        true
    );
    assert_eq!(
        answer["context_authorization"]["content_sha256"],
        doc["content_sha256"]
    );
    assert_eq!(
        std::fs::read_to_string(dir.path().join("answer.count")).unwrap(),
        "1"
    );
    let draft = format!(
        "/api/v1/documents/{}/draft",
        doc["document_id"].as_str().unwrap()
    );
    let (status, revoked) = call(
        &router,
        "PUT",
        &draft,
        "human",
        json!({"expected_version":1,"editor_json":editor(&id,"revoked")}),
    )
    .await;
    assert_eq!(status, 200, "{revoked}");
    assert_eq!(
        call(&router, "POST", "/api/v1/machine/answers", "human", request)
            .await
            .0,
        403
    );
    assert_eq!(
        call(
            &router,
            "POST",
            "/api/v1/machine/answers",
            "human",
            json!({"knowledge_id":id,"question":"omitted grant bypass attempt"})
        )
        .await
        .0,
        403
    );
    assert_eq!(call(&router,"POST","/api/v1/machine/answers","human",json!({"knowledge_id":id,"question":"new SYNTHETIC question","context_grant":consumption(&revoked)})).await.0,403);
    assert_eq!(
        std::fs::read_to_string(dir.path().join("answer.count")).unwrap(),
        "1"
    );
    let (_, receipt) = call(
        &router,
        "GET",
        &format!(
            "/api/v1/machine/tasks/{}",
            answer["answer_id"].as_str().unwrap()
        ),
        "human",
        Value::Null,
    )
    .await;
    let stored: Value = serde_json::from_str(receipt["conditions"].as_str().unwrap()).unwrap();
    assert_eq!(stored, answer);
    assert_eq!(receipt["outcome"], "unmeasured");
}

#[tokio::test]
async fn wrong_purpose_or_hash_and_candidate_context_are_refused_before_worker() {
    let dir = tempfile::tempdir().unwrap();
    let (router, id) = fixture(dir.path()).await;
    let (_, doc) = call(
        &router,
        "POST",
        "/api/v1/documents",
        "human",
        json!({"title":"context draft","editor_json":editor(&id,"candidate")}),
    )
    .await;
    let mut grant = consumption(&doc);
    for variant in 0..3 {
        if variant == 1 {
            grant["purpose"] = json!("unapproved scope");
        }
        if variant == 2 {
            grant["content_sha256"] = json!("0".repeat(64));
        }
        assert_eq!(
            call(
                &router,
                "POST",
                "/api/v1/machine/answers",
                "human",
                json!({"knowledge_id":id,"question":"SYNTHETIC question","context_grant":grant})
            )
            .await
            .0,
            403
        );
    }
    assert!(!dir.path().join("answer.count").exists());
}

#[tokio::test]
async fn human_fixed_rubric_evaluation_never_rewrites_runtime_receipt_or_credits_mastery() {
    let dir = tempfile::tempdir().unwrap();
    let (router, id) = fixture(dir.path()).await;
    let mut question = json!({"knowledge_id":id,"question":"SYNTHETIC question"});
    assert_eq!(
        call(
            &router,
            "POST",
            "/api/v1/machine/answers",
            "human",
            question.clone()
        )
        .await
        .0,
        403
    );
    assert!(!dir.path().join("answer.count").exists());
    let (created, grant) = call(
        &router,
        "POST",
        "/api/v1/documents",
        "human",
        json!({"title":"rubric evaluation","editor_json":editor(&id,"granted")}),
    )
    .await;
    assert_eq!(created, 201);
    question["context_grant"] = consumption(&grant);
    let (status, answer) = call(
        &router,
        "POST",
        "/api/v1/machine/answers",
        "human",
        question,
    )
    .await;
    assert_eq!(status, 200);
    let rubric = json!({"schema":"archeaxis.machine-rubric/v1","request_id":"rubric_api_1","title":"SYNTHETIC standard","purpose":"fixture evaluation",
        "criteria":[{"criterion_id":"grounding","label":"Grounding","expectation":"Expected canonical context"}],"sources":[]});
    assert_eq!(
        call(
            &router,
            "POST",
            "/api/v1/machine/rubrics",
            "machine",
            rubric.clone()
        )
        .await
        .0,
        403
    );
    let (status, rubric_doc) = call(
        &router,
        "POST",
        "/api/v1/machine/rubrics",
        "human",
        rubric.clone(),
    )
    .await;
    assert_eq!(status, 201, "{rubric_doc}");
    assert_eq!(
        call(&router, "POST", "/api/v1/machine/rubrics", "human", rubric)
            .await
            .1,
        rubric_doc
    );
    let task = answer["answer_id"].as_str().unwrap();
    let (status, snapshot) = call(
        &router,
        "GET",
        &format!("/api/v1/machine/answers/{task}/snapshot"),
        "human",
        Value::Null,
    )
    .await;
    assert_eq!(status, 200, "{snapshot}");
    assert_eq!(snapshot["original_answer"], "SYNTHETIC answer");
    assert_eq!(snapshot["grants_human_mastery"], false);
    let request = json!({"request_id":"evaluation_api_1","task_id":task,"rubric":{
        "document_id":rubric_doc["document_id"],"version":1,"content_sha256":rubric_doc["content_sha256"]},
        "reviewer":"fixture-human","basis":"SYNTHETIC observation only","judgments":[{"criterion_id":"grounding","outcome":"failed","basis":"Expected context not shown"}],"outcome":"failed"});
    assert_eq!(
        call(
            &router,
            "POST",
            "/api/v1/machine/evaluations",
            "machine",
            request.clone()
        )
        .await
        .0,
        403
    );
    let (status, evaluation) = call(
        &router,
        "POST",
        "/api/v1/machine/evaluations",
        "human",
        request.clone(),
    )
    .await;
    assert_eq!(status, 201, "{evaluation}");
    assert_eq!(
        evaluation["editor_json"]["attrs"]["archeaxis_machine_evaluation"]["original_answer_sha256"],
        snapshot["original_answer_sha256"]
    );
    assert_eq!(
        call(
            &router,
            "POST",
            "/api/v1/machine/evaluations",
            "human",
            request.clone()
        )
        .await
        .1,
        evaluation
    );
    let mut changed = request.clone();
    changed["basis"] = json!("rewrite");
    assert_eq!(
        call(
            &router,
            "POST",
            "/api/v1/machine/evaluations",
            "human",
            changed
        )
        .await
        .0,
        409
    );
    let mut forged = request;
    forged["request_id"] = json!("evaluation_forged");
    forged["outcome"] = json!("passed");
    assert_eq!(
        call(
            &router,
            "POST",
            "/api/v1/machine/evaluations",
            "human",
            forged
        )
        .await
        .0,
        400
    );
    let draft = format!(
        "/api/v1/documents/{}/draft",
        evaluation["document_id"].as_str().unwrap()
    );
    assert_eq!(
        call(
            &router,
            "PUT",
            &draft,
            "human",
            json!({"expected_version":1,"editor_json":{"type":"doc","content":[]}})
        )
        .await
        .0,
        400
    );
    let (_, listed) = call(
        &router,
        "GET",
        "/api/v1/machine/evaluations",
        "human",
        Value::Null,
    )
    .await;
    assert_eq!(listed["items"][0]["document_id"], evaluation["document_id"]);
    assert!(listed["next_cursor"].is_null());
    let (_, receipt) = call(
        &router,
        "GET",
        &format!("/api/v1/machine/tasks/{task}"),
        "human",
        Value::Null,
    )
    .await;
    assert_eq!(receipt["outcome"], "unmeasured");
    assert_eq!(
        serde_json::from_str::<Value>(receipt["conditions"].as_str().unwrap()).unwrap(),
        answer
    );
}

#[tokio::test]
async fn restored_workspace_without_historical_grants_cannot_bypass_permission_by_omission() {
    let dir = tempfile::tempdir().unwrap();
    let (router, id) = fixture(dir.path()).await;
    drop(router);
    let mut conn =
        archeaxis_store_sqlite::init_workspace(dir.path().join("db.sqlite").to_str().unwrap())
            .unwrap();
    let tx = conn.transaction().unwrap();
    archeaxis_store_sqlite::authorization_fence::install_after_restore(&tx).unwrap();
    tx.commit().unwrap();
    drop(conn);
    let (router, _) = fixture(dir.path()).await;
    let request = json!({"knowledge_id":id,"question":"SYNTHETIC restored context"});
    assert_eq!(
        call(
            &router,
            "POST",
            "/api/v1/machine/answers",
            "human",
            request.clone()
        )
        .await
        .0,
        403
    );
    assert!(
        !dir.path().join("answer.count").exists(),
        "no inference before explicit new authorization"
    );
    let (status, grant) = call(
        &router,
        "POST",
        "/api/v1/documents",
        "human",
        json!({"title":"new post-restore human authorization","editor_json":editor(&id,"granted")}),
    )
    .await;
    assert_eq!(status, 201);
    let mut authorized = request.clone();
    authorized["context_grant"] = consumption(&grant);
    assert_eq!(
        call(
            &router,
            "POST",
            "/api/v1/machine/answers",
            "human",
            authorized
        )
        .await
        .0,
        200
    );
    assert_eq!(
        std::fs::read_to_string(dir.path().join("answer.count")).unwrap(),
        "1"
    );
    assert_eq!(
        call(&router, "POST", "/api/v1/machine/answers", "human", request)
            .await
            .0,
        403
    );
}

#[tokio::test]
async fn ordinary_retest_exposes_actual_context_without_changing_cache_or_historical_receipts() {
    use sha2::{Digest, Sha256};
    let dir = tempfile::tempdir().unwrap();
    let (router, id) = fixture(dir.path()).await;
    let mut grant_editor = editor(&id, "granted");
    grant_editor["attrs"]["archeaxis_context_grant"]["operations"] = json!(["answer", "retest"]);
    let (status, grant) = call(
        &router,
        "POST",
        "/api/v1/documents",
        "human",
        json!({"title":"SYNTHETIC answer/retest authorization","editor_json":grant_editor}),
    )
    .await;
    assert_eq!(status, 201, "{grant}");
    let question = "SYNTHETIC unchanged question";
    let (status, answer) = call(
        &router,
        "POST",
        "/api/v1/machine/answers",
        "human",
        json!({"knowledge_id":id,"question":question,"context_grant":consumption(&grant)}),
    )
    .await;
    assert_eq!(status, 200, "{answer}");
    let (status, correction) = call(
        &router,
        "POST",
        "/api/v1/machine/corrections",
        "human",
        json!({"answer_id":answer["answer_id"],"knowledge_id":id,"question":question,
        "machine_answer":answer["answer"]["answer"],"corrected_answer":"SYNTHETIC correction",
        "error_note":"SYNTHETIC fixture intervention only","reviewer":"fixture-human"}),
    )
    .await;
    assert_eq!(status, 200, "{correction}");
    let request = json!({"retest_of":correction["failed_task_id"],"knowledge_id":id,
        "question":question,"context_grant":consumption(&grant)});
    let (status, first) = call(
        &router,
        "POST",
        "/api/v1/machine/retests",
        "human",
        request.clone(),
    )
    .await;
    assert_eq!(status, 200, "{first}");
    assert_eq!(
        first["execution_request"]["schema"],
        "archeaxis.machine-retest-execution/v1"
    );
    assert_eq!(
        first["execution_request"]["context_sha256"],
        format!("{:x}", Sha256::digest(b"SYNTHETIC authorized context"))
    );
    assert_eq!(first["execution_request"]["request"], first["request"]);
    assert!(
        first["request"].get("context_sha256").is_none(),
        "positive cache request unchanged"
    );
    assert!(first["execution_request"].get("asset_context").is_none());
    assert_eq!(
        std::fs::read_to_string(dir.path().join("answer.count")).unwrap(),
        "2"
    );
    let (status, second) = call(
        &router,
        "POST",
        "/api/v1/machine/retests",
        "human",
        request.clone(),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(second, first);
    assert_eq!(
        std::fs::read_to_string(dir.path().join("answer.count")).unwrap(),
        "2"
    );
    drop(router);
    // Explicit SYNTHETIC historical database fixture: older receipt lacks the new field.
    let mut historical = first.clone();
    historical
        .as_object_mut()
        .unwrap()
        .remove("execution_request");
    let conn =
        archeaxis_store_sqlite::init_workspace(dir.path().join("db.sqlite").to_str().unwrap())
            .unwrap();
    assert_eq!(
        conn.execute(
            "UPDATE machine_tasks SET conditions=?1 WHERE task_id=?2",
            rusqlite::params![
                historical.to_string(),
                first["retest_task_id"].as_str().unwrap()
            ]
        )
        .unwrap(),
        1
    );
    drop(conn);
    let (restarted, _) = fixture(dir.path()).await;
    let (status, replay) = call(
        &restarted,
        "POST",
        "/api/v1/machine/retests",
        "human",
        request.clone(),
    )
    .await;
    assert_eq!(
        status, 409,
        "unknown historical execution budget must not qualify a new request: {replay}"
    );
    let (status, stored) = call(
        &restarted,
        "GET",
        &format!(
            "/api/v1/machine/tasks/{}",
            first["retest_task_id"].as_str().unwrap()
        ),
        "human",
        serde_json::Value::Null,
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(stored["conditions"].as_str().unwrap()).unwrap(),
        historical,
        "historical receipt remains readable and unchanged"
    );
    // A legacy envelope object with no budget is equally UNKNOWN, not a cache miss.
    let conn =
        archeaxis_store_sqlite::init_workspace(dir.path().join("db.sqlite").to_str().unwrap())
            .unwrap();
    let mut missing_budget = historical.clone();
    missing_budget["execution_request"] =
        serde_json::json!({"schema":"archeaxis.machine-retest-execution/v1"});
    conn.execute(
        "UPDATE machine_tasks SET conditions=?1 WHERE task_id=?2",
        rusqlite::params![
            missing_budget.to_string(),
            first["retest_task_id"].as_str().unwrap()
        ],
    )
    .unwrap();
    drop(conn);
    let (status, _) = call(
        &restarted,
        "POST",
        "/api/v1/machine/retests",
        "human",
        request,
    )
    .await;
    assert_eq!(status, 409);
    assert_eq!(
        std::fs::read_to_string(dir.path().join("answer.count")).unwrap(),
        "2"
    );
}

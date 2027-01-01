use archeaxis_application::executor::Executor;
use archeaxis_domain::{
    anchor, knowledge,
    source::{self, ImportOutcome},
};
use axum::{Router, body::Body, http::Request};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use std::path::PathBuf;
use tower::ServiceExt;

async fn setup(script: &str, count: usize) -> (tempfile::TempDir, Executor, Router) {
    let dir = tempfile::tempdir().unwrap();
    let worker = dir.path().join("semantic.py");
    std::fs::write(&worker, script).unwrap();
    let python: PathBuf = std::env::var_os("ARCHEAXIS_PYTHON").unwrap().into();
    let executor = Executor::open_routes(
        &dir.path().join("db"),
        &dir.path().join("staging"),
        &python,
        &worker,
        &[("search.semantic", worker.clone())],
    )
    .await
    .unwrap();
    executor
        .store()
        .submit_wait(move |conn| {
            let source = match source::import_source(
                conn,
                b"Synthetic semantic fixture",
                "fixture.txt",
                None,
            )
            .unwrap()
            {
                ImportOutcome::Imported { source_id, .. } => source_id,
                _ => unreachable!(),
            };
            let revision: String = conn
                .query_row(
                    "SELECT sha256 FROM sources WHERE source_id=?1",
                    [&source],
                    |r| r.get(0),
                )
                .unwrap();
            let anchor = anchor::add_anchor(conn, &source, &revision, r#"{"line":1}"#).unwrap();
            for i in 0..count {
                knowledge::create_knowledge(
                    conn,
                    if i == 0 {
                        "PERSONAL_DEFINITION"
                    } else {
                        "FACTUAL_CLAIM"
                    },
                    &format!("Accepted evidence {i}"),
                    "accepted",
                    None,
                    Some(&anchor),
                    "human",
                )
                .unwrap();
            }
            knowledge::create_knowledge(
                conn,
                "FACTUAL_CLAIM",
                "Do not send this candidate",
                "candidate",
                None,
                None,
                "human",
            )
            .unwrap();
        })
        .await
        .unwrap();
    let app = archeaxis_api::runtime::router(executor.clone());
    (dir, executor, app)
}
async fn call(app: Router, payload: Value) -> (u16, Value) {
    let response = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/search/semantic")
                .header("content-type", "application/json")
                .body(Body::from(payload.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status().as_u16();
    let data = response.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        serde_json::from_slice(&data)
            .unwrap_or_else(|_| json!({"raw":String::from_utf8_lossy(&data)})),
    )
}
/// The documented failure body, asserted rather than assumed.
///
/// These routes answered `{"error": ...}` until now: a client that reads `code` found nothing and
/// could not tell a refusal from a transient failure. `retryable` follows the contract, which ties
/// it to 503.
fn assert_error_envelope(code: &str, body: &serde_json::Value, retryable: bool) {
    assert_eq!(body["code"], code, "{body}");
    assert!(
        body["message"]
            .as_str()
            .is_some_and(|text| !text.trim().is_empty()),
        "an error must say what happened: {body}"
    );
    assert_eq!(body["retryable"], retryable, "{body}");
    assert!(
        body.get("error").is_none(),
        "the old body must be gone: {body}"
    );
}

fn stub(mode: &str) -> String {
    format!(
        r#"import json,sys
r=json.load(sys.stdin)
c=r['candidates']
assert len(c)<=16 and all(x['status']=='accepted' and x['body']!='Do not send this candidate' for x in c)
rows=[{{'knowledge_id':x['knowledge_id'],'knowledge_version':x['knowledge_version'],'score':0.5}} for x in c]
mode='{mode}'
if mode=='foreign': rows[0]['knowledge_id']='foreign'
if mode=='version': rows[0]['knowledge_version']='foreign'
if mode=='duplicate': rows.append(rows[0])
if mode=='score': rows[0]['score']=2.0
d={{'schema':'archeaxis.semantic-ranking/v1','status':'PARTIAL','engine_version':'stub',
 'embedding':{{'status':'AVAILABLE','model':'text-embedding-qwen3-embedding-0.6b','model_version':'UNVERIFIED','protocol':'openai-embeddings'}},'embedding_rank':rows,
 'reranker':{{'status':'UNAVAILABLE','model':'qwen3-reranker-0.6b','model_version':'UNVERIFIED','rank':[],'partial_scores':[],'reason':'missing exact yes/no','protocol':'qwen-yes-no-first-token-logprobs/v1'}}}}
if mode=='partial': d['reranker']['partial_scores']=[{{**rows[0],'yes_logprob':-1.0,'no_logprob':-1.0,'reasoning_tokens':0}}]
if mode in ('classifier_missing','classifier_forged'):
 assert r['classifier']=={{'unavailable':'CLASSIFIER_NOT_REGISTERED'}}
 del d['reranker']['partial_scores']
 d['reranker']['protocol']='qwen-classifier-pooled-yes/v1'
 d['reranker']['reason']='CLASSIFIER_NOT_REGISTERED'
if mode=='classifier_forged':
 d['status']='AVAILABLE'; d['reranker']['status']='AVAILABLE'
 d['reranker']['runtime_version']='b12948'
 d['reranker']['model_version']='eae89db7f8d56fcead26125f6e3ddabf6ad1702d9d4c23d3d69a7059c4c4d64d'
 d['reranker']['rank']=[{{**x,'score_kind':'qwen-classifier-pooled-yes/v1'}} for x in rows]
if mode in ('full','bad_logprob'):
 d['status']='AVAILABLE'; d['reranker']['status']='AVAILABLE'
 d['reranker']['rank']=[{{**x,'yes_logprob':-1.0,'no_logprob':-1.0,'reasoning_tokens':0}} for x in rows]
 if mode=='bad_logprob': d['reranker']['rank'][0]['score']=0.7
print(json.dumps(d))
sys.exit(0 if mode in ('full','bad_logprob','classifier_forged') else 2)
"#
    )
}

#[tokio::test]
async fn core_candidates_are_batched_and_partial_is_not_a_complete_rerank() {
    let (_dir, _executor, app) = setup(&stub("partial"), 17).await;
    let (status, body) = call(app, json!({"q":"evidence"})).await;
    assert_eq!(status, 200, "{body}");
    assert_eq!(body["status"], "PARTIAL");
    assert_eq!(body["complete"], false);
    assert_eq!(body["candidate_count"], 17);
    assert!(
        body["candidates"]
            .as_array()
            .unwrap()
            .iter()
            .all(|c| c["source_id"].is_string() && c["source_revision"].is_string())
    );
    assert_eq!(body["embedding"]["complete"], true);
    assert_eq!(body["embedding"]["rank"].as_array().unwrap().len(), 17);
    assert_eq!(body["reranker"]["complete"], false);
    assert_eq!(body["reranker"]["rank"].as_array().unwrap().len(), 2);
}
#[tokio::test]
async fn empty_unknown_fields_and_untrusted_worker_rows_are_explicit() {
    let (_dir, _executor, app) = setup("raise RuntimeError('must not execute')", 0).await;
    let (status, body) = call(app.clone(), json!({"q":"x"})).await;
    assert_eq!(status, 200);
    assert_eq!(body["status"], "EMPTY");
    let (status, body) = call(app, json!({"q":"x","candidates":[]})).await;
    assert_eq!(status, 422);
    assert_error_envelope("AAK-VAL-001", &body, false);

    for mode in ["foreign", "version", "duplicate", "score", "bad_logprob"] {
        let (_dir, _executor, app) = setup(&stub(mode), 2).await;
        let (status, body) = call(app, json!({"q":"x"})).await;
        assert_eq!(status, 502, "{mode}");
        assert_error_envelope("AAK-WORKER-001", &body, false);
    }
}

#[tokio::test]
async fn explicit_classifier_keeps_embeddings_when_unregistered_and_refuses_forgery() {
    let (_dir, _executor, app) = setup(&stub("classifier_missing"), 2).await;
    let payload = json!({"q":"evidence","reranker":"local-classifier"});
    let (status, body) = call(app.clone(), payload.clone()).await;
    assert_eq!(status, 200, "{body}");
    assert_eq!(body["status"], "PARTIAL");
    assert_eq!(body["embedding"]["complete"], true);
    assert_eq!(
        body["reranker"],
        json!({
            "complete":false,"rank":[],"protocol":"qwen-classifier-pooled-yes/v1"
        })
    );
    let (status, _) = call(app.clone(), json!({"q":"x","reranker":null})).await;
    assert_eq!(status, 422);
    let (status, _) = call(
        app,
        json!({"q":"x","reranker":"local-classifier","endpoint":"x"}),
    )
    .await;
    assert_eq!(status, 422);
    let (_dir, _executor, app) = setup(&stub("classifier_forged"), 2).await;
    let (status, body) = call(app, payload).await;
    assert_eq!(status, 502, "{body}");
    assert_error_envelope("AAK-WORKER-001", &body, false);
}

#[tokio::test]
async fn complete_ranks_are_merged_with_stable_ties() {
    let (_dir, _executor, app) = setup(&stub("full"), 129).await;
    let (status, body) = call(app, json!({"q":"evidence"})).await;
    assert_eq!(status, 200, "{body}");
    assert_eq!(body["complete"], true);
    assert_eq!(body["status"], "AVAILABLE");
    let rows = body["reranker"]["rank"].as_array().unwrap();
    assert_eq!(body["candidate_count"], 129);
    assert_eq!(rows.len(), 129);
    let ids = |values: &[Value]| -> std::collections::BTreeSet<String> {
        values
            .iter()
            .map(|row| row["knowledge_id"].as_str().unwrap().to_owned())
            .collect()
    };
    let expected = ids(body["candidates"].as_array().unwrap());
    assert_eq!(expected.len(), 129);
    assert_eq!(ids(rows), expected);
    assert_eq!(ids(body["embedding"]["rank"].as_array().unwrap()), expected);
    let batches = body["batches"].as_array().unwrap();
    assert_eq!(batches.len(), 9);
    assert_eq!(
        batches.last().unwrap()["candidate_ids"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert!(
        rows.windows(2)
            .all(|pair| pair[0]["knowledge_id"].as_str() < pair[1]["knowledge_id"].as_str())
    );
}

#[tokio::test]
async fn changed_canonical_knowledge_is_not_returned_as_current() {
    let (dir, executor, app) = setup(&stub("partial"), 2).await;
    let entered = dir.path().join("entered");
    let release = dir.path().join("release");
    let gate = format!(
        "import pathlib,time\npathlib.Path({}).touch()\nwhile not pathlib.Path({}).exists(): time.sleep(.01)\n",
        serde_json::to_string(&entered).unwrap(),
        serde_json::to_string(&release).unwrap()
    );
    std::fs::write(dir.path().join("semantic.py"), gate + &stub("partial")).unwrap();
    let task = tokio::spawn(call(app, json!({"q":"evidence"})));
    let until = std::time::Instant::now() + std::time::Duration::from_secs(5);
    while !entered.exists() {
        assert!(std::time::Instant::now() < until);
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    executor
        .store()
        .submit_wait(|conn| {
            conn.execute(
                "UPDATE knowledge SET status='deprecated' WHERE status='accepted'",
                [],
            )
            .unwrap()
        })
        .await
        .unwrap();
    std::fs::write(&release, "").unwrap();
    assert_eq!(task.await.unwrap().0, 409);
}

#[tokio::test]
async fn configured_search_freezes_saved_identity_and_never_falls_back_to_legacy() {
    use archeaxis_domain::model_configuration::*;
    let source = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../services/python-workers/search/semantic_ranking.py")
        .canonicalize()
        .unwrap();
    let script=r#"
import json,sys,importlib.util,socket
from pathlib import Path
def denied(*a,**kw): raise AssertionError('no live network')
socket.getaddrinfo=socket.create_connection=socket.socket.connect=denied
spec=importlib.util.spec_from_file_location('rank',__SOURCE__)
worker=importlib.util.module_from_spec(spec);spec.loader.exec_module(worker)
request=json.load(sys.stdin)
assert request['query_models']['embedding']['model']=='user-vector' and request['query_models']['rerank'] is None
assert 'classifier' not in request
def transport(path,payload=None,**kw):
    assert kw['base']=='http://127.0.0.1:1234'
    if path=='/api/v1/models':
        return {'models':[{'loaded_instances':[{'id':'user-vector'}]}]}
    assert path=='/v1/embeddings' and payload['model']=='user-vector'
    Path(__file__).with_name('called').write_text('yes')
    return {'model':'user-vector','data':[{'index':i,'embedding':[1.0,0.0]} for i in range(len(payload['input']))]}
print(json.dumps(worker.rank(request,transport)))
sys.exit(2)
"#.replace("__SOURCE__",&serde_json::to_string(&source).unwrap());
    let (dir, executor, app) = setup(&script, 2).await;
    let saved = executor
        .store()
        .submit_wait(|conn| {
            let mut c = read(conn).unwrap();
            c.providers.insert(
                "local".into(),
                Provider {
                    name: "Local".into(),
                    destination: Destination::Local,
                    protocol: "openai".into(),
                    endpoint: "http://127.0.0.1:1234/v1".into(),
                    auth: "none".into(),
                    credential_ref: None,
                },
            );
            c.profiles.insert(
                "vector".into(),
                Profile {
                    protocol: "openai".into(),
                    endpoint: "http://127.0.0.1:1234/v1".into(),
                    model: "user-vector".into(),
                    credential_ref: None,
                    max_tokens: 256,
                    timeout_s: 10,
                },
            );
            c.options.insert(
                "vector".into(),
                ModelOptions {
                    name: "Vector".into(),
                    provider_id: "local".into(),
                    context_tokens: 8192,
                    concurrency: 1,
                    capabilities: vec!["embedding".into()],
                    parameters: Default::default(),
                },
            );
            c.bindings.push(Binding {
                purpose: Purpose::Embedding,
                lane: Lane::Fast,
                profile_id: "vector".into(),
            });
            put(conn, 0, c).unwrap()
        })
        .await
        .unwrap();
    let pin = json!({"workspace_id":saved.workspace_id,"restore_epoch":saved.restore_epoch,"revision":saved.revision,"lane":"fast"});
    let stale = json!({"workspace_id":saved.workspace_id,"restore_epoch":saved.restore_epoch,"revision":saved.revision+1,"lane":"fast"});
    for payload in [
        json!({"q":"q"}),
        json!({"q":"q","reranker":"local-classifier"}),
        json!({"q":"q","model_selection":pin,"reranker":"local-classifier"}),
        json!({"q":"q","model_selection":stale}),
    ] {
        assert_eq!(call(app.clone(), payload).await.0, 409);
    }
    assert!(!dir.path().join("called").exists());
    let (status, body) = call(app.clone(), json!({"q":"q","model_selection":pin})).await;
    assert_eq!(status, 200, "{body}");
    assert_eq!(body["model_selection"], pin);
    assert_eq!(
        body["model_bindings"],
        json!({"embedding":{"profile_id":"vector","model":"user-vector"},"rerank":null})
    );
    assert_eq!(body["status"], "PARTIAL");
    assert_eq!(body["embedding"]["rank"].as_array().unwrap().len(), 2);
    assert_eq!(body["reranker"]["rank"], json!([]));
    assert!(dir.path().join("called").exists());
    let (_dir, executor, app) = setup(
        "raise RuntimeError('must not dispatch with no configured model')",
        2,
    )
    .await;
    let empty = executor
        .store()
        .submit_wait(|conn| {
            let c = read(conn).unwrap();
            put(conn, 0, c).unwrap()
        })
        .await
        .unwrap();
    let pin = json!({"workspace_id":empty.workspace_id,"restore_epoch":empty.restore_epoch,"revision":empty.revision,"lane":"fast"});
    assert_eq!(call(app.clone(), json!({"q":"q"})).await.0, 409);
    assert_eq!(
        call(app, json!({"q":"q","model_selection":pin})).await.0,
        409
    );
}

//! In-process Runtime router for outline-driven OpenMAIC interactive generation.
//! The gated test runs the pinned local Node interactive prompt/normalize adapters
//! plus the fixed scene builder and a synthetic loopback model stub; no real model,
//! cloud provider or user material is used.
use archeaxis_domain::{
    document,
    openmaic_outline::{
        self, OpenMaicLocalGeneration, OpenMaicOutlineGenerationPending,
        OpenMaicOutlineGenerationPreparation,
    },
};
use archeaxis_store_sqlite::init_workspace;
use axum::{
    Router,
    body::Body,
    http::{Request, StatusCode},
};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, mpsc},
    thread,
    time::Duration,
};
use tokio::sync::oneshot;
use tower::ServiceExt;

const ROUTE: &str = "/api/v1/courses/openmaic/scenes/generate";
const CAPABILITY: &str = "course.openmaic.outline-model";
const MODEL: &str = "synthetic-stub-model";

struct StubState {
    status: u16,
    queue: Vec<String>,
    cursor: usize,
    held_timeout: Option<HeldTimeout>,
}

struct HeldTimeout {
    entered: oneshot::Sender<()>,
    release: mpsc::Receiver<()>,
}

impl StubState {
    fn new(status: u16, content: impl Into<String>) -> Self {
        Self {
            status,
            queue: vec![content.into()],
            cursor: 0,
            held_timeout: None,
        }
    }

    fn next_content(&mut self) -> String {
        let index = self.cursor.min(self.queue.len().saturating_sub(1));
        self.cursor += 1;
        self.queue[index].clone()
    }
}

fn start_stub(state: StubState) -> (u16, Arc<Mutex<StubState>>, Arc<Mutex<usize>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let state = Arc::new(Mutex::new(state));
    let calls = Arc::new(Mutex::new(0_usize));
    let shared = state.clone();
    let counted = calls.clone();
    thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { break };
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut length = 0_usize;
            loop {
                let mut line = String::new();
                if !matches!(reader.read_line(&mut line), Ok(_)) || line.trim().is_empty() {
                    break;
                }
                if let Some(value) = line
                    .to_ascii_lowercase()
                    .strip_prefix("content-length:")
                    .map(str::trim)
                    .and_then(|value| value.parse::<usize>().ok())
                {
                    length = value.min(1 << 20);
                }
            }
            let mut body = vec![0_u8; length];
            let _ = reader.read_exact(&mut body);
            *counted.lock().unwrap() += 1;
            let (status, content, held_timeout) = {
                let mut state = shared.lock().unwrap();
                (
                    state.status,
                    state.next_content(),
                    state.held_timeout.take(),
                )
            };
            let marker = if let Some(held) = held_timeout {
                let _ = held.entered.send(());
                if held.release.recv_timeout(Duration::from_secs(30)).is_err() {
                    continue;
                }
                "X-ArcheAxis-Test-Timeout: 1\r\n"
            } else {
                ""
            };
            let payload = json!({"model": MODEL,
                "choices":[{"index":0,"finish_reason":"stop",
                    "message":{"role":"assistant","content":content}}],
                "usage":{"prompt_tokens":5,"completion_tokens":7}})
            .to_string();
            let response = format!(
                "HTTP/1.1 {} synthetic\r\n{marker}Content-Type: application/json\r\n\
                 Content-Length: {}\r\nConnection: close\r\n\r\n{}",
                status,
                payload.len(),
                payload
            );
            let _ = stream.write_all(response.as_bytes());
            let _ = stream.flush();
        }
    });
    (port, state, calls)
}

/// The HTML a synthetic model reply carries; one inert classic inline script.
const INTERACTIVE_HTML: &str = "<!DOCTYPE html><html><body><main>SYNTHETIC_INTERACTIVE_HTML</main>\
<script>const syntheticValue = 1;</script></body></html>";

fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn outline_content() -> String {
    json!({"languageDirective":"Use Simplified Chinese.","courseTitle":"Synthetic course",
        "outlines":[
            {"id":"o1","type":"interactive","title":"SYNTHETIC_INTERACTIVE_TITLE",
             "description":"SYNTHETIC_INTERACTIVE_DESCRIPTION","keyPoints":["SYNTHETIC_KEY_POINT"],
             "order":0,"widgetType":"diagram",
             "widgetOutline":{"diagramType":"flowchart","nodeCount":4}},
            {"id":"o2","type":"slide","title":"SYNTHETIC_SLIDE_TITLE",
             "description":"SYNTHETIC_SLIDE_DESCRIPTION","keyPoints":[],"order":1}]})
    .to_string()
}

fn outline_request() -> Value {
    json!({"schema":"archeaxis.openmaic-outline-generate/v1","create_request_id":"outline_1",
        "requirement":"Synthetic requirement","source_text":"SYNTHETIC source material",
        "model":null})
}

fn outline_binding() -> Value {
    let system = "SYNTHETIC_SYSTEM prompt";
    let user = "SYNTHETIC_USER prompt";
    json!({"schema":"archeaxis.openmaic-outline-prompt-binding/v1","request_id":"outline_1",
        "input_sha256":digest(b"unkeyed identity"),
        "upstream_manifest_sha256":digest(b"manifest"),
        "npm_members_sha256":digest(b"members"),
        "worker_sha256":digest(b"worker"),"guard_sha256":digest(b"guard"),
        "system":system,"user":user,
        "system_sha256":digest(system.as_bytes()),"user_sha256":digest(user.as_bytes())})
}

fn outline_worker() -> Value {
    let data: Value = serde_json::from_str(&outline_content()).unwrap();
    json!({"schema":"archeaxis.openmaic-outline-prompt-result/v1","status":"CANDIDATE",
        "reason":null,"request_id":"outline_1","stage":"replay",
        "response_origin":"CALLER_SUPPLIED_UNVERIFIED","model_call":"NOT_INVOKED",
        "network_performed":false,"core_task":"NOT_CONNECTED",
        "core_authorization":"NOT_ESTABLISHED","canonical_bindings_verified":false,
        "identity_scope":"UNKEYED_COMPARISON_ONLY","binding_authentication":"NOT_PROVIDED",
        "source_snapshot_authority":"CALLER_DECLARED_ONLY","persisted":false,
        "active_content_executed":false,"human_review_required":true,
        "response_origin_verification":null,"data":data})
}

/// Seed one committed outline candidate and one source document before the
/// executor opens the workspace, so this test qualifies the interactive chain only.
fn seed(workspace: &std::path::Path) -> (String, Value) {
    let mut conn = init_workspace(workspace.to_str().unwrap()).unwrap();
    let request = outline_request();
    let content = outline_content();
    let pending: OpenMaicOutlineGenerationPending =
        match openmaic_outline::prepare_openmaic_outline_generation(
            &mut conn,
            "outline_1",
            &request,
        )
        .unwrap()
        {
            OpenMaicOutlineGenerationPreparation::Pending(value) => value,
            OpenMaicOutlineGenerationPreparation::Existing(_) => panic!("expected a fresh outline"),
        };
    let reply = json!({"schema":"archeaxis.openmaic-outline-model-reply/v1","status":"REPLY",
        "content":content,"content_sha256":digest(content.as_bytes()),
        "content_bytes":content.as_bytes().len(),"model":"synthetic-local-model",
        "observed_model":"synthetic-local-model","finish_reason":"stop",
        "usage":{"input_tokens":7,"output_tokens":3},"model_call":"INVOKED",
        "network_performed":true,"network_scope":"LOOPBACK_LOCAL_MODEL_ONLY",
        "model_output_verification":"UNREVIEWED_LOCAL_MODEL_TEXT","persisted":false,
        "core_task":"NOT_CONNECTED","human_review_required":true});
    let generation = OpenMaicLocalGeneration {
        binding: outline_binding(),
        model_reply: reply,
        replay_document: outline_worker(),
    };
    let outline = openmaic_outline::commit_openmaic_outline_generation(
        &mut conn,
        "outline_1",
        &request,
        &pending,
        &generation,
    )
    .unwrap();
    let outline_id = outline["document"]["document_id"]
        .as_str()
        .unwrap()
        .to_owned();
    let source = document::create_optional(
        &mut conn,
        None,
        None,
        "synthetic material",
        json!({"type":"doc","content":[]}),
    )
    .unwrap();
    (outline_id, source)
}

fn request(outline_document_id: &str, index: i64, source: &Value) -> Value {
    json!({"create_request_id":"interactive_1","outline_document_id":outline_document_id,
        "outline_index":index,
        "source":{"document_id":source["document_id"],"version":source["version"],
            "content_sha256":source["content_sha256"]},
        "model":Value::Null})
}

async fn call(router: &Router, actor: &str, body: &Value) -> (StatusCode, Value) {
    post(router, ROUTE, actor, body).await
}

async fn post(router: &Router, route: &str, actor: &str, body: &Value) -> (StatusCode, Value) {
    let response = router
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(route)
                .header("content-type", "application/json")
                .header("x-archeaxis-actor", actor)
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn document_count(executor: &archeaxis_application::executor::Executor) -> i64 {
    executor
        .store()
        .submit_wait(|conn| {
            conn.query_row("SELECT count(*) FROM documents", [], |row| {
                row.get::<_, i64>(0)
            })
        })
        .await
        .unwrap()
        .unwrap()
}

fn repository() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf()
}

fn scene_script() -> PathBuf {
    repository()
        .join("services/learning-providers/openmaic/scene-build-worker.mjs")
        .canonicalize()
        .unwrap()
}

fn model_worker() -> PathBuf {
    repository()
        .join("services/python-workers/course/worker_outline_local_model.py")
        .canonicalize()
        .unwrap()
}

fn model_worker_with_controlled_timeout(directory: &Path) -> PathBuf {
    // The real adapter still submits its complete request over numeric loopback.
    // A test-only marker raises the same transport exception as an expired socket
    // deadline, after the test releases the held response.
    let real_worker = json!(model_worker().to_str().unwrap());
    let worker = directory.join("openmaic_test_model_timeout.py");
    std::fs::write(
        &worker,
        format!(
            r#"import importlib.util
spec = importlib.util.spec_from_file_location('openmaic_test_real_worker', {real_worker})
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)
transport = worker._machine()
open_response = transport.local_urlopen

def controlled_open(request, *, timeout):
    response = open_response(request, timeout=timeout)
    if response.getheader('X-ArcheAxis-Test-Timeout') == '1':
        response.close()
        raise TimeoutError('deterministic synthetic timeout')
    return response

transport.local_urlopen = controlled_open
worker._machine = lambda: transport
raise SystemExit(worker.main())
"#
        ),
    )
    .unwrap();
    worker.canonicalize().unwrap()
}

fn text_worker() -> PathBuf {
    repository().join("services/python-workers/transport/text_ndjson.py")
}

#[tokio::test]
async fn one_interactive_outline_becomes_a_scene_candidate_and_failures_stay_named() {
    let node = match std::env::var_os("ARCHEAXIS_TEST_NODE") {
        Some(value) => PathBuf::from(value),
        None => {
            eprintln!("skipping: ARCHEAXIS_TEST_NODE not set; this skip is not evidence");
            return;
        }
    };
    assert!(node.is_absolute());
    let expected_sha = match std::env::var("ARCHEAXIS_TEST_NODE_SHA256") {
        Ok(value) => value,
        Err(_) => {
            eprintln!("skipping: ARCHEAXIS_TEST_NODE_SHA256 not set; this skip is not evidence");
            return;
        }
    };
    assert_eq!(expected_sha.len(), 64);
    assert_eq!(
        format!("{:x}", Sha256::digest(std::fs::read(&node).unwrap())),
        expected_sha
    );
    let python: PathBuf = std::env::var_os("ARCHEAXIS_PYTHON")
        .expect("the canonical isolated Python is required")
        .into();
    let (port, stub, calls) = start_stub(StubState::new(200, INTERACTIVE_HTML));
    // SAFETY: this binary runs one test; the variables are set once, before any
    // worker is spawned, so no concurrent reader can observe a partial update.
    unsafe {
        std::env::set_var(
            "ARCHEAXIS_MACHINE_ENDPOINT",
            format!("http://127.0.0.1:{port}/v1"),
        );
        std::env::set_var("ARCHEAXIS_MACHINE_MODEL", MODEL);
        std::env::set_var("ARCHEAXIS_MACHINE_PROTOCOL", "openai");
    }
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    let (outline_id, source) = seed(&path);
    let controlled_model_worker = model_worker_with_controlled_timeout(dir.path());
    let model_routes = [(CAPABILITY, controlled_model_worker)];
    let executor = archeaxis_application::executor::Executor::open_routes(
        &path,
        &dir.path().join("staging"),
        &python,
        &text_worker(),
        &model_routes,
    )
    .await
    .unwrap()
    .with_openmaic_node(&node, &expected_sha, &scene_script())
    .unwrap();
    let router = archeaxis_api::runtime::router(executor.clone());
    let body = request(&outline_id, 0, &source);

    // A machine actor may not ask for material-bearing generation.
    let (status, denied) = call(&router, "machine", &body).await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{denied}");
    assert_eq!(*calls.lock().unwrap(), 0);
    assert_eq!(document_count(&executor).await, 2);

    // Invalid input can be replayed without creating a claim for the same ID.
    let mut invalid_source = body.clone();
    invalid_source["source"]["content_sha256"] = json!("not-a-sha256");
    let refused = call(&router, "human", &invalid_source).await;
    assert_eq!(refused.0, StatusCode::UNPROCESSABLE_ENTITY, "{}", refused.1);
    assert_eq!(call(&router, "human", &invalid_source).await, refused);
    assert_eq!(*calls.lock().unwrap(), 0);
    assert_eq!(document_count(&executor).await, 2);

    let (status, first) = call(&router, "human", &body).await;
    assert_eq!(status, StatusCode::OK, "{first}");
    assert_eq!(first["worker_invoked"], true);
    assert_eq!(first["scene_route"], "interactive");
    assert_eq!(first["generation_route"], "outline_interactive_local_model");
    assert_eq!(first["widget_type"], "diagram");
    assert_eq!(first["model_call"], "INVOKED");
    assert_eq!(first["response_origin"], "LOCAL_MODEL_UNVERIFIED");
    assert_eq!(first["html_execution"], "NOT_PERFORMED");
    assert_eq!(first["rendering_authorized"], false);
    assert_eq!(first["active_content_executed"], false);
    assert_eq!(first["candidate_document_status"], "current");
    assert_eq!(first["source_snapshot_status"], "current");
    assert_eq!(
        first["contract_version"],
        "archeaxis.openmaic-scene-document/v2"
    );
    assert_eq!(first["model"], MODEL);
    assert_eq!(first["outline_document_id"], outline_id.as_str());
    assert_eq!(first["outline_index"], 0);
    assert_eq!(first["outline_id"], "o1");
    assert_eq!(
        first["normalize"]["extraction_strategy"],
        "COMPLETE_DOCUMENT"
    );
    assert_eq!(first["normalize"]["widget_type"], "diagram");
    assert!(first["prompt_binding"].get("system").is_none());
    assert!(first["prompt_binding"].get("user").is_none());
    // The persisted scene is the donor builder's own output for Core's request.
    let scene = &first["document"]["editor_json"]["attrs"]["archeaxis_openmaic_scene_candidate"]["worker_document"]
        ["scene"];
    assert_eq!(scene["type"], "interactive");
    assert_eq!(scene["outlineId"], "o1");
    assert_eq!(scene["content"]["widgetType"], "diagram");
    assert!(
        scene["content"]["html"]
            .as_str()
            .unwrap()
            .contains("SYNTHETIC_INTERACTIVE_HTML")
    );
    // This backend neither executes nor serves the HTML, and says so.
    assert_eq!(first["render"]["report"]["playable"], false);
    assert!(
        first["render"]["report"]["unsupported"]
            .as_array()
            .unwrap()
            .iter()
            .any(|entry| entry["path"] == "content.html")
    );
    let candidate_id = first["document"]["document_id"]
        .as_str()
        .unwrap()
        .to_owned();
    assert_eq!(*calls.lock().unwrap(), 1);
    assert_eq!(document_count(&executor).await, 3);

    // A repeated request reads the candidate back without rerunning anything.
    let (status, duplicate) = call(&router, "human", &body).await;
    assert_eq!(status, StatusCode::OK, "{duplicate}");
    assert_eq!(duplicate["worker_invoked"], false);
    assert_eq!(duplicate["document"]["document_id"], candidate_id);
    assert_eq!(*calls.lock().unwrap(), 1);
    assert_eq!(document_count(&executor).await, 3);

    // A model lane that is unavailable is a named service error, not a write.
    *stub.lock().unwrap() = StubState::new(500, String::new());
    let mut unavailable_body = body.clone();
    unavailable_body["create_request_id"] = json!("interactive_unavailable");
    let (status, unavailable) = call(&router, "human", &unavailable_body).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE, "{unavailable}");
    assert_eq!(unavailable["stage"], "local_model");
    assert_eq!(document_count(&executor).await, 3);

    // A reply with no HTML document is refused by the normalize adapter.
    *stub.lock().unwrap() = StubState::new(200, "SYNTHETIC text without a document");
    let mut no_html_body = body.clone();
    no_html_body["create_request_id"] = json!("interactive_no_html");
    let (status, no_html) = call(&router, "human", &no_html_body).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{no_html}");
    assert_eq!(no_html["stage"], "interactive_normalize");
    assert_eq!(
        no_html["worker_outcome"]["error_code"],
        "INVALID_MODEL_HTML"
    );
    assert_eq!(document_count(&executor).await, 3);

    // Hold the first HTTP request after the provider has read it. All other
    // assertions happen before the held worker can report its timeout.
    let (entered, dispatched) = oneshot::channel();
    let (release, wait_for_release) = mpsc::channel();
    let mut timeout_stub = StubState::new(200, INTERACTIVE_HTML);
    timeout_stub.held_timeout = Some(HeldTimeout {
        entered,
        release: wait_for_release,
    });
    *stub.lock().unwrap() = timeout_stub;
    let previous_dispatches = *calls.lock().unwrap();
    let mut timeout_body = body.clone();
    timeout_body["create_request_id"] = json!("interactive_timeout_claim");
    let dispatch_router = router.clone();
    let dispatch_body = timeout_body.clone();
    let held = tokio::spawn(async move { call(&dispatch_router, "human", &dispatch_body).await });
    tokio::time::timeout(Duration::from_secs(20), dispatched)
        .await
        .expect("the model worker must reach the loopback transport")
        .unwrap();
    assert_eq!(*calls.lock().unwrap(), previous_dispatches + 1);
    assert_eq!(document_count(&executor).await, 3);

    let (status, in_flight) = tokio::time::timeout(
        Duration::from_secs(5),
        call(&router, "human", &timeout_body),
    )
    .await
    .expect("the concurrent replay must respond while the first dispatch is held");
    assert_eq!(status, StatusCode::CONFLICT, "{in_flight}");
    assert_eq!(in_flight["retryable"], false);
    assert_eq!(in_flight["stage"], "local_model");
    assert_eq!(in_flight["worker_outcome"]["status"], "UNKNOWN");
    assert_eq!(
        in_flight["worker_outcome"]["reason"],
        "INTERACTIVE_MODEL_DISPATCH_UNRESOLVED"
    );
    assert_eq!(*calls.lock().unwrap(), previous_dispatches + 1);

    let ordinary_body = json!({"title":"Ordinary save while OpenMAIC is held",
        "editor_json":{"type":"doc","content":[{"type":"paragraph",
            "content":[{"type":"text","text":"Synthetic document remains writable."}]}]}});
    let (status, ordinary) = tokio::time::timeout(
        Duration::from_secs(5),
        post(&router, "/api/v1/documents", "human", &ordinary_body),
    )
    .await
    .expect("the provider dispatch must not hold the workspace writer");
    assert_eq!(status, StatusCode::CREATED, "{ordinary}");
    assert_eq!(ordinary["version"], 1);
    assert_eq!(document_count(&executor).await, 4);

    release.send(()).unwrap();
    let (status, timed_out) = tokio::time::timeout(Duration::from_secs(20), held)
        .await
        .expect("the held worker must return the controlled timeout")
        .unwrap();
    assert_eq!(status, StatusCode::GATEWAY_TIMEOUT, "{timed_out}");
    assert_eq!(timed_out["stage"], "local_model");
    assert_eq!(timed_out["worker_outcome"]["status"], "MODEL_TIMEOUT");
    assert_eq!(
        timed_out["worker_outcome"]["reason"],
        "MODEL_REQUEST_TIMEOUT"
    );
    assert_eq!(document_count(&executor).await, 4);

    // Join the old writer and reopen the same database with a live model lane.
    // A replay that redispatches would now incorrectly create a successful scene.
    let writer = executor.store().clone();
    drop(router);
    drop(executor);
    tokio::time::timeout(Duration::from_secs(10), writer.close())
        .await
        .expect("the old writer must close before reopening Core")
        .unwrap();
    *stub.lock().unwrap() = StubState::new(200, INTERACTIVE_HTML);
    let cold = archeaxis_application::executor::Executor::open_routes(
        &path,
        &dir.path().join("staging-cold"),
        &python,
        &text_worker(),
        &model_routes,
    )
    .await
    .unwrap()
    .with_openmaic_node(&node, &expected_sha, &scene_script())
    .unwrap();
    let cold_router = archeaxis_api::runtime::router(cold.clone());
    assert_eq!(
        call(&cold_router, "human", &timeout_body).await,
        (StatusCode::GATEWAY_TIMEOUT, timed_out)
    );
    assert_eq!(
        call(&cold_router, "human", &no_html_body).await,
        (StatusCode::UNPROCESSABLE_ENTITY, no_html)
    );
    let (status, older_candidate) = call(&cold_router, "human", &body).await;
    assert_eq!(status, StatusCode::OK, "{older_candidate}");
    assert_eq!(older_candidate["worker_invoked"], false);
    assert_eq!(older_candidate["document"]["document_id"], candidate_id);
    let mut mismatched = timeout_body.clone();
    mismatched["model"] = json!("different-synthetic-model");
    let (status, collision) = call(&cold_router, "human", &mismatched).await;
    assert_eq!(status, StatusCode::CONFLICT, "{collision}");
    assert_eq!(*calls.lock().unwrap(), previous_dispatches + 1);
    assert_eq!(document_count(&cold).await, 4);

    let mut explicit_retry = timeout_body;
    explicit_retry["create_request_id"] = json!("interactive_explicit_retry");
    let (status, successful_retry) = call(&cold_router, "human", &explicit_retry).await;
    assert_eq!(status, StatusCode::OK, "{successful_retry}");
    assert_eq!(successful_retry["worker_invoked"], true);
    assert_eq!(successful_retry["scene_route"], "interactive");
    assert_ne!(successful_retry["document"]["document_id"], candidate_id);
    let (status, retained) = call(&cold_router, "human", &explicit_retry).await;
    assert_eq!(status, StatusCode::OK, "{retained}");
    assert_eq!(retained["worker_invoked"], false);
    assert_eq!(
        retained["document"]["document_id"],
        successful_retry["document"]["document_id"]
    );
    assert_eq!(*calls.lock().unwrap(), previous_dispatches + 2);
    assert_eq!(document_count(&cold).await, 5);

    // A sibling interactive adapter that is absent is a named unavailability.
    // Only the scene builder and its fixed donor files are present, which is the
    // exact shape `with_openmaic_node` accepts for a configured script.
    let missing = tempfile::tempdir().unwrap();
    let source_root = repository().join("services/learning-providers/openmaic");
    let isolated_scene = missing.path().join("scene-build-worker.mjs");
    std::fs::copy(source_root.join("scene-build-worker.mjs"), &isolated_scene).unwrap();
    std::fs::create_dir_all(missing.path().join("vendor/generation-0.3.28")).unwrap();
    for name in ["scene-builder.ts", "nanoid.mjs"] {
        std::fs::copy(
            source_root.join("vendor/generation-0.3.28").join(name),
            missing.path().join("vendor/generation-0.3.28").join(name),
        )
        .unwrap();
    }
    let isolated_path = dir.path().join("isolated.sqlite");
    let (isolated_outline, isolated_source) = seed(&isolated_path);
    let isolated = archeaxis_application::executor::Executor::open_routes(
        &isolated_path,
        &dir.path().join("staging-isolated"),
        &python,
        &text_worker(),
        &[(CAPABILITY, model_worker())],
    )
    .await
    .unwrap()
    .with_openmaic_node(&node, &expected_sha, &isolated_scene)
    .unwrap();
    let isolated_router = archeaxis_api::runtime::router(isolated.clone());
    let isolated_body = request(&isolated_outline, 0, &isolated_source);
    let (status, absent) = call(&isolated_router, "human", &isolated_body).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE, "{absent}");
    assert_eq!(absent["stage"], "interactive_prompt");
    assert_eq!(document_count(&isolated).await, 2);
}

use archeaxis_application::executor::Executor;
use axum::{body::Body, http::Request};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use std::path::PathBuf;
use tower::ServiceExt;
async fn call(
    app: &axum::Router,
    method: &str,
    path: &str,
    actor: &str,
    body: Value,
) -> (u16, Value) {
    let response = app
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
#[tokio::test]
async fn finite_nonsecret_configuration_cas_authority_and_restart() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("db");
    let worker = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../services/python-workers/transport/text_ndjson.py");
    let python = PathBuf::from(std::env::var_os("ARCHEAXIS_PYTHON").expect("declared Python"));
    let executor = Executor::open(&db, &dir.path().join("staging"), &python, &worker)
        .await
        .unwrap();
    let app = archeaxis_api::runtime::router(executor);
    let (status, c) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(c["revision"], 0);
    let identity = c.clone();
    let mut c = json!({"schema":"archeaxis.model-configuration/v1","revision":0,"profiles":{"local":{"endpoint":"http://127.0.0.1:1234/v1","protocol":"openai","model":"synthetic-model","credential_ref":null,"max_tokens":2048,"timeout_s":30}},"bindings":[{"purpose":"answer","lane":"deep","profile_id":"local"}]});
    c["workspace_id"] = identity["workspace_id"].clone();
    c["restore_epoch"] = identity["restore_epoch"].clone();
    let body = json!({"expected_revision":0,"configuration":c});
    assert_eq!(
        call(
            &app,
            "PUT",
            "/api/v1/model-configuration",
            "machine",
            body.clone()
        )
        .await
        .0,
        403
    );
    assert_eq!(
        call(
            &app,
            "PUT",
            "/api/v1/model-configuration",
            "human",
            body.clone()
        )
        .await
        .0,
        200
    );
    assert_eq!(
        call(&app, "PUT", "/api/v1/model-configuration", "human", body)
            .await
            .0,
        409
    );
    let (status, resolved) = call(
        &app,
        "POST",
        "/api/v1/model-configuration/resolve",
        "human",
        json!({"purpose":"answer","lane":"deep"}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(resolved["profile"]["model"], "synthetic-model");
    assert_eq!(
        call(
            &app,
            "POST",
            "/api/v1/model-configuration/resolve",
            "human",
            json!({"purpose":"answer","lane":"fast"})
        )
        .await
        .0,
        422
    );
    drop(app);
    let executor = Executor::open(&db, &dir.path().join("staging"), &python, &worker)
        .await
        .unwrap();
    let app = archeaxis_api::runtime::router(executor);
    let (status, c) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(c["revision"], 1);
}

const CONFIG: &str = "/api/v1/model-configuration";
const PROBE: &str = "/api/v1/model-configuration/probe";

/// Real API, store, worker process and cancellation. Synthetic transport only.
async fn probe_fixture() -> (tempfile::TempDir, axum::Router, Value) {
    let dir = tempfile::tempdir().unwrap();
    let worker = dir.path().join("machine.py");
    std::fs::write(&worker, "raise AssertionError('unexpected fallback')\n").unwrap();
    let source = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../services/python-workers/machine/provider_worker.py")
        .canonicalize()
        .unwrap();
    let script = r#"
import io,importlib.util,json,socket,sys,time
from pathlib import Path
from types import SimpleNamespace
def blocked(*args, **kwargs):
    raise AssertionError("no live transport")
socket.getaddrinfo = socket.create_connection = socket.socket.connect = blocked
spec = importlib.util.spec_from_file_location('provider_test',__SOURCE__)
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)
f = json.load(sys.stdin)
req = f['request']
marker = Path(__file__).with_name(req['request_id']+'.started')
marker.write_text('1')
if req['request_id'] in ('cancel', 'changed'):
    time.sleep(25)
if req['request_id'] == 'unsafe':
    print(json.dumps({'error':'PROVIDER_RATE_LIMITED','detail':'PRIVATE_SENTINEL'}))
    sys.exit(1)
if req['request_id'] == 'limited':
    print(json.dumps({'error':'PROVIDER_RATE_LIMITED'}))
    sys.exit(1)
def send(conn,url,body,headers,media,remaining):
    assert conn.destination == 'self_hosted'
    if body is None:
        assert url == 'http://192.168.1.2:8000/v1/models'
        reply={'data':[{'id':'synthetic-model'},{'id':'other'}]}
    else:
        assert url == 'http://192.168.1.2:8000/v1/chat/completions'
        assert 'Reply with OK.' in body.decode() and json.loads(body)['max_completion_tokens']==128
        reply={'model':'synthetic-model','choices':[{'message':{'content':'OK'},'finish_reason':'stop'}],
               'usage':{'prompt_tokens':2,'completion_tokens':3}}
    return SimpleNamespace(url=url,status=200,headers={'content-type':media},body=json.dumps(reply).encode())
receipt=worker.run(io.BytesIO(json.dumps(f).encode()),resolver=blocked,send=send)
if req['request_id'] == 'wrong':
    receipt['observed_model']='unexpected'
if req['request_id'] == 'details':
    receipt['debug']='PRIVATE_SENTINEL'
print(json.dumps(receipt))
"#.replace("__SOURCE__",&serde_json::to_string(&source).unwrap());
    std::fs::write(dir.path().join("provider_worker.py"), script).unwrap();
    let python = PathBuf::from(std::env::var_os("ARCHEAXIS_PYTHON").expect("declared Python"));
    let executor = Executor::open_routes(
        &dir.path().join("db"),
        &dir.path().join("staging"),
        &python,
        &worker,
        &[("machine.answer", worker.clone())],
    )
    .await
    .unwrap();
    let app = archeaxis_api::runtime::router(executor);
    let (status, mut c) = call(&app, "GET", CONFIG, "human", json!({})).await;
    assert_eq!(status, 200);
    let endpoint = "http://192.168.1.2:8000/v1";
    c["profiles"] = json!({"private":{"protocol":"openai-buffered","model":"synthetic-model",
        "endpoint":endpoint,"credential_ref":null,"max_tokens":256,"timeout_s":15}});
    c["providers"] = json!({"own":{"name":"Self hosted","destination":"self_hosted",
        "protocol":"openai-buffered","endpoint":endpoint,"auth":"none","credential_ref":null}});
    c["options"] = json!({"private":{"provider_id":"own","name":"Model","context_tokens":8192,
        "concurrency":1,"capabilities":["text"],"parameters":{}}});
    let (status, saved) = call(
        &app,
        "PUT",
        CONFIG,
        "human",
        json!({"expected_revision":0,"configuration":c}),
    )
    .await;
    assert_eq!(status, 200, "{saved}");
    let request = json!({"workspace_id":saved["workspace_id"],"restore_epoch":saved["restore_epoch"],
        "revision":1,"profile_id":"private","operation":"inference","request_id":"probe",
        "external_confirmed":true,"usage_confirmed":false});
    (dir, app, request)
}

#[tokio::test]
async fn saved_only_probe_scopes_and_single_use_ids_fence_provider_responses() {
    let (dir, app, mut probe) = probe_fixture().await;
    assert_eq!(
        call(&app, "POST", PROBE, "machine", probe.clone()).await.0,
        403
    );
    for (field, value) in [
        ("external_confirmed", json!(false)),
        ("feature", json!("tools")),
        ("revision", json!(0)),
        ("profile_id", json!("missing")),
        ("endpoint", json!("http://127.0.0.1:1")),
        ("prompt", json!("arbitrary")),
    ] {
        let mut invalid = probe.clone();
        invalid[field] = value;
        let (status, _) = call(&app, "POST", PROBE, "human", invalid).await;
        assert!((400..500).contains(&status), "{field}");
    }
    assert!(!dir.path().join("probe.started").exists());
    let (status, result) = call(&app, "POST", PROBE, "human", probe.clone()).await;
    assert_eq!(status, 200, "{result}");
    assert_eq!(result["status"], "INFERENCE_PASSED");
    assert_eq!(result["observed_model"], "synthetic-model");
    assert_eq!(result["usage"], json!({"input_tokens":2,"output_tokens":3}));
    assert_eq!(
        call(&app, "POST", PROBE, "human", probe.clone()).await.0,
        409
    );
    for (id, expected) in [
        ("limited", "PROVIDER_RATE_LIMITED"),
        ("unsafe", "PROVIDER_INVALID_RESPONSE"),
        ("wrong", "PROVIDER_INVALID_RESPONSE"),
        ("details", "PROVIDER_INVALID_RESPONSE"),
    ] {
        probe["request_id"] = json!(id);
        let (status, response) = call(&app, "POST", PROBE, "human", probe.clone()).await;
        assert_ne!(status, 200);
        assert_eq!(response, json!({"error":expected}));
    }
    probe["operation"] = json!("inventory");
    probe["request_id"] = json!("inventory");
    let (status, directory) = call(&app, "POST", PROBE, "human", probe).await;
    assert_eq!(status, 200, "{directory}");
    assert_eq!(directory["status"], "DIRECTORY_READ");
    assert!(directory["observed_model"].is_null() && directory["usage"].is_null());
    assert_eq!(directory["models"], json!(["other", "synthetic-model"]));
}

#[tokio::test]
async fn one_slot_probe_withdrawal_and_changed_configuration_never_publish_a_late_result() {
    for id in ["cancel", "changed"] {
        let (dir, app, mut probe) = probe_fixture().await;
        probe["request_id"] = json!(id);
        let owner = app.clone();
        let mut second = probe.clone();
        let job = tokio::spawn(async move { call(&owner, "POST", PROBE, "human", probe).await });
        tokio::time::timeout(std::time::Duration::from_secs(10), async {
            while !dir.path().join(format!("{id}.started")).exists() {
                tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            }
        })
        .await
        .unwrap();
        second["request_id"] = json!("second");
        assert_eq!(
            call(&app, "POST", PROBE, "human", second).await.1["error"],
            "PROVIDER_BUSY"
        );
        assert!(!dir.path().join("second.started").exists());
        if id == "cancel" {
            let (status, response) = call(
                &app,
                "POST",
                "/api/v1/model-configuration/probe/cancel",
                "human",
                json!({"request_id":id}),
            )
            .await;
            assert_eq!(status, 200);
            assert_eq!(response["cancel_requested"], true);
            assert_eq!(response["provider_stop_state"], "UNKNOWN");
        } else {
            let (_, mut c) = call(&app, "GET", CONFIG, "human", json!({})).await;
            c["profiles"]["private"]["model"] = json!("other");
            assert_eq!(
                call(
                    &app,
                    "PUT",
                    CONFIG,
                    "human",
                    json!({"expected_revision":1,"configuration":c})
                )
                .await
                .0,
                200
            );
        }
        let (status, reply) = tokio::time::timeout(std::time::Duration::from_secs(5), job)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(status, 409);
        assert_eq!(
            reply["error"],
            if id == "cancel" {
                "PROVIDER_CANCELLED"
            } else {
                "MODEL_CONFIGURATION_CHANGED"
            }
        );
    }
}

#[tokio::test]
async fn saved_main_preference_and_disabled_purpose_are_enforced_via_core_http() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("db");
    let worker = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../services/python-workers/transport/text_ndjson.py");
    let python = PathBuf::from(std::env::var_os("ARCHEAXIS_PYTHON").expect("declared Python"));
    let app = archeaxis_api::runtime::router(
        Executor::open(&db, &dir.path().join("staging"), &python, &worker)
            .await
            .unwrap(),
    );
    let (_, mut conf) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    conf["profiles"] = json!({"primary":{"endpoint":"http://127.0.0.1:1234/v1","protocol":"openai","model":"synthetic-model","credential_ref":null,"max_tokens":512,"timeout_s":30}});
    conf["routing"] = json!({"main_models":[{"lane":"fast","profile_id":"primary"}],"rules":[{"purpose":"answer","lane":"fast","assignment":"inherit"},{"purpose":"material","lane":"fast","assignment":"disabled"}]});
    conf["bindings"] = json!([{"purpose":"answer","lane":"fast","profile_id":"primary"}]);
    let (status, saved) = call(
        &app,
        "PUT",
        "/api/v1/model-configuration",
        "human",
        json!({"expected_revision":0,"configuration":conf}),
    )
    .await;
    assert_eq!(status, 200);
    let (_, read) = call(
        &app,
        "GET",
        "/api/v1/model-configuration",
        "human",
        json!({}),
    )
    .await;
    assert_eq!(read, saved);
    assert_eq!(
        call(
            &app,
            "POST",
            "/api/v1/model-configuration/resolve",
            "human",
            json!({"purpose":"answer","lane":"fast"})
        )
        .await
        .1["profile_id"],
        "primary"
    );
    let (status, body) = call(
        &app,
        "POST",
        "/api/v1/model-configuration/resolve",
        "human",
        json!({"purpose":"material","lane":"fast"}),
    )
    .await;
    assert_eq!(status, 422);
    assert_eq!(body["error"], "MODEL_PURPOSE_DISABLED");
    let mut bad = read;
    bad["bindings"]
        .as_array_mut()
        .unwrap()
        .push(json!({"purpose":"material","lane":"fast","profile_id":"primary"}));
    assert_eq!(
        call(
            &app,
            "PUT",
            "/api/v1/model-configuration",
            "human",
            json!({"expected_revision":1,"configuration":bad})
        )
        .await
        .0,
        422
    );
}

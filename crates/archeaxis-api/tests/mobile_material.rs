//! Full HTTP projection of P0 material transfers, real Store, private temporary files.
use archeaxis_domain::backup;
use archeaxis_store_sqlite::{mobile_material, writer::Store};
use axum::{Router, body::Body, http::Request};
use base64::{Engine, engine::general_purpose::STANDARD};
use http_body_util::BodyExt;
use rusqlite::Connection;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::path::Path;
use tower::ServiceExt;

fn hash(b: &[u8]) -> String {
    format!("{:x}", Sha256::digest(b))
}
fn status() -> Value {
    json!({"action":"status"})
}
fn item(name: &str, text: &str) -> Value {
    json!({"name":name,"kind":"note","content_base64":STANDARD.encode(text),"size":text.len(),"sha256":hash(text.as_bytes())})
}
fn packet(t: &Value, op: u64) -> Value {
    json!({"format":"aaoshandoff/1","target":t,"operation_id":format!("{op:032x}"),
        "items":[item("笔记.txt","同文 26.500 秒 🌊 e\u{301}\r\n"),item("补充.txt","另一份原件")],"progress":null})
}
fn send(s: &Value, p: &Value) -> Value {
    json!({"action":"receive","scope":s,"wire_base64":STANDARD.encode(p.to_string())})
}
fn action(s: &Value, row: &Value, what: &str) -> Value {
    json!({"action":what,"scope":s,"operation_id":row["operation_id"],"request_sha256":row["request_sha256"]})
}
async fn request(app: &Router, body: Value, actor: Option<&str>, expected: u16) -> Value {
    let mut req = Request::builder()
        .method("POST")
        .uri("/api/v1/mobile/materials")
        .header("content-type", "application/json");
    if let Some(actor) = actor {
        req = req.header("x-archeaxis-actor", actor);
    }
    let result = app
        .clone()
        .oneshot(req.body(Body::from(body.to_string())).unwrap())
        .await
        .unwrap();
    assert_eq!(result.status().as_u16(), expected);
    let bytes = result.into_body().collect().await.unwrap().to_bytes();
    let v: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    if expected != 200 {
        assert!(!v.to_string().contains("ticket") && !v.to_string().contains("base64"));
    } else {
        assert!(!v["snapshot"].to_string().contains("ticket"));
    }
    v
}
async fn call(app: &Router, body: Value, expected: u16) -> Value {
    request(app, body, Some("human"), expected).await
}
async fn start(app: &Router) -> (Value, Value) {
    let before = call(app, status(), 200).await;
    let target = call(
        app,
        json!({"action":"issue","scope":before["snapshot"]["scope"]}),
        200,
    )
    .await;
    assert_eq!(target["file"]["format"], "aaos.target/1");
    assert_eq!(target["snapshot"]["active"], true);
    (
        target["snapshot"]["scope"].clone(),
        target["file"]["target"].clone(),
    )
}
fn count(db: &Path) -> i64 {
    Connection::open(db)
        .unwrap()
        .query_row("SELECT COUNT(*) FROM sources", [], |r| r.get(0))
        .unwrap()
}
fn open(db: &Path) -> (Store, Router) {
    let store = Store::open(db).unwrap();
    let app = archeaxis_api::router(store.clone());
    (store, app)
}

#[tokio::test]
async fn explicit_actor_quarantine_replay_and_approved_readback() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("test.sqlite");
    let (store, app) = open(&db);
    for actor in [None, Some("machine"), Some("other")] {
        request(&app, status(), actor, 403).await;
    }
    let before = call(&app, status(), 200).await;
    assert_eq!(before["snapshot"]["active"], false);
    assert_eq!(before["snapshot"]["entries"], json!([]));
    assert!(!mobile_material::installed(&Connection::open(&db).unwrap()).unwrap());
    let (scope, t) = start(&app).await;
    let p = packet(&t, 21);
    let body = send(&scope, &p);
    request(&app, body.clone(), Some("machine"), 403).await;
    let r = call(&app, body.clone(), 200).await;
    assert_eq!(r["file"]["format"], "aaos.receipt/1");
    assert_eq!(r["file"]["request_sha256"], hash(p.to_string().as_bytes()));
    assert_eq!(r["file"]["target"], t);
    assert_eq!(r["snapshot"]["entries"][0]["admitted"], false);
    assert_eq!(count(&db), 0);
    let mut reflow = body.clone();
    reflow["wire_base64"] = json!(STANDARD.encode(serde_json::to_vec_pretty(&p).unwrap()));
    assert_eq!(call(&app, reflow, 200).await, r);
    let mut different = p.clone();
    different["items"][0] = item("变更.txt", "替换");
    call(&app, send(&scope, &different), 409).await;
    let row = &r["snapshot"]["entries"][0];
    let approve = action(&scope, row, "admit");
    let mut bad = approve.clone();
    bad["request_sha256"] = json!("0".repeat(64));
    call(&app, bad, 409).await;
    request(&app, approve.clone(), Some("machine"), 403).await;
    assert_eq!(count(&db), 0);
    drop(app);
    store.close().await.unwrap();
    let (store, app) = open(&db);
    assert_eq!(
        call(&app, action(&scope, row, "receipt"), 200).await["file"],
        r["file"]
    );
    let (a, b) = tokio::join!(call(&app, approve.clone(), 200), call(&app, approve, 200));
    assert_eq!(a, b);
    assert_eq!(a["file"]["format"], "aaos.admitted/1");
    assert_eq!(a["file"]["receipt"], r["file"]);
    assert_eq!(a["snapshot"]["entries"][0]["admitted"], true);
    assert_eq!(count(&db), 2);
    for k in 0..2 {
        assert_eq!(
            a["file"]["sources"][k]["source_revision"],
            p["items"][k]["sha256"]
        );
    }
    assert_eq!(call(&app, body, 200).await["file"], r["file"]);
    drop(app);
    store.close().await.unwrap();
}

#[tokio::test]
async fn malformed_nested_packets_and_unrelated_scopes_do_not_write() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("test.sqlite");
    let (store, app) = open(&db);
    let (s, t) = start(&app).await;
    let p = packet(&t, 5);
    for (k, v) in [
        ("sha256", json!("0".repeat(64))),
        ("size", json!(0)),
        ("name", json!("../x.txt")),
        ("unknown", json!(true)),
    ] {
        let mut bad = p.clone();
        bad["items"][0][k] = v;
        call(&app, send(&s, &bad), 422).await;
    }
    let mut dup = p.clone();
    dup["items"][1] = dup["items"][0].clone();
    call(&app, send(&s, &dup), 422).await;
    let mut progress = p.clone();
    progress["items"] = json!([]);
    progress["progress"] = json!({"pin":{},"note":"not a capture"});
    assert_eq!(
        call(&app, send(&s, &progress), 422).await["error"],
        "progress"
    );
    for field in ["ticket", "restore_epoch", "workspace_id"] {
        let mut foreign = p.clone();
        foreign["target"][field] = json!("0".repeat(32));
        call(&app, send(&s, &foreign), 409).await;
    }
    let mut extra = send(&s, &p);
    extra["bypass"] = json!(true);
    call(&app, extra, 422).await;
    call(&app, json!({"action":"status","before":0}), 422).await;
    assert_eq!(
        call(&app, status(), 200).await["snapshot"]["entries"],
        json!([])
    );
    assert_eq!(count(&db), 0);
    drop(app);
    store.close().await.unwrap();
}

#[tokio::test]
async fn revoked_and_restored_tickets_cannot_write_or_replay() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("source.sqlite");
    let snapshot = dir.path().join("backup.sqlite");
    let restored = dir.path().join("restored.sqlite");
    let (store, app) = open(&db);
    let (s, t) = start(&app).await;
    let p = packet(&t, 9);
    let ack = call(&app, send(&s, &p), 200).await;
    let conn = Connection::open(&db).unwrap();
    backup::backup(&conn, snapshot.to_str().unwrap()).unwrap();
    let revoked = call(&app, json!({"action":"revoke","scope":s}), 200).await;
    assert_eq!(revoked["file"]["target"], t);
    assert_eq!(revoked["snapshot"]["entries"][0]["active"], false);
    assert_eq!(
        revoked["file"],
        call(
            &app,
            json!({"action":"revoke","scope":revoked["snapshot"]["scope"]}),
            200
        )
        .await["file"]
    );
    call(&app, send(&s, &p), 409).await;
    call(&app, action(&s, &ack["file"], "admit"), 409).await;
    let (new_scope, t2) = start(&app).await;
    assert_ne!(t, t2);
    call(&app, action(&new_scope, &ack["file"], "receipt"), 409).await;
    call(&app, json!({"action":"revoke","scope":s}), 409).await;
    assert_eq!(count(&db), 0);
    drop(app);
    store.close().await.unwrap();
    drop(conn);
    let dst = restored.to_str().unwrap();
    let mut target = archeaxis_store_sqlite::init_workspace(dst).unwrap();
    assert!(backup::restore_authorized(snapshot.to_str().unwrap(), &mut target).unwrap());
    drop(target);
    let (store, app) = open(&restored);
    let seen = call(&app, status(), 200).await;
    assert_eq!(seen["snapshot"]["active"], false);
    assert_eq!(seen["snapshot"]["entries"][0]["active"], false);
    let (updated, t3) = start(&app).await;
    assert_ne!(updated["restore_epoch"], s["restore_epoch"]);
    call(&app, send(&updated, &p), 409).await;
    call(&app, action(&updated, &ack["file"], "admit"), 409).await;
    let mut query = json!({"format":"aaos.reconcile-request/1","original_workspace_id":s["workspace_id"],
        "operation_id":p["operation_id"],"request_sha256":ack["file"]["request_sha256"]});
    let reconcile = |q: &Value| json!({"action":"reconcile","scope":updated,"wire_base64":STANDARD.encode(q.to_string())});
    let old = call(&app, reconcile(&query), 200).await;
    assert_eq!(old["file"]["receipt"], ack["file"]);
    assert_eq!(old["file"]["target"], t3);
    assert_eq!(old["file"]["state"], "present");
    query["request_sha256"] = json!("a".repeat(64));
    call(&app, reconcile(&query), 409).await;
    query["operation_id"] = json!("b".repeat(32));
    let missing = call(&app, reconcile(&query), 200).await;
    assert_eq!(missing["file"]["state"], "absent");
    assert!(missing["file"]["receipt"].is_null());
    assert_eq!(count(&restored), 0);
    drop(app);
    store.close().await.unwrap();
}

#[tokio::test]
async fn no_implicit_acceptance_or_open_archive_of_private_files() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("test.sqlite");
    let (store, app) = open(&db);
    let (scope, t) = start(&app).await;
    for n in 1..=7 {
        call(&app, send(&scope, &packet(&t, n)), 200).await;
    }
    let first = call(&app, status(), 200).await;
    assert_eq!(first["snapshot"]["entries"].as_array().unwrap().len(), 6);
    let last = call(
        &app,
        json!({"action":"status","before":first["snapshot"]["next_before"]}),
        200,
    )
    .await;
    assert_eq!(last["snapshot"]["entries"].as_array().unwrap().len(), 1);
    assert_eq!(
        last["snapshot"]["entries"][0]["operation_id"],
        format!("{:032x}", 1)
    );
    drop(app);
    store.close().await.unwrap();
    let export = dir.path().join("archive");
    let manifest =
        archeaxis_archive::export_workspace(db.to_str().unwrap(), export.to_str().unwrap())
            .unwrap();
    assert!(
        manifest
            .tables
            .keys()
            .all(|k| !k.starts_with("p0_material"))
    );
    for f in std::fs::read_dir(export).unwrap() {
        let path = f.unwrap().path();
        if path.is_dir() {
            assert_eq!(path.file_name().unwrap(), "objects");
            assert_eq!(std::fs::read_dir(path).unwrap().count(), 0);
            continue;
        }
        let data = std::fs::read_to_string(path).unwrap();
        assert!(!data.contains(t["ticket"].as_str().unwrap()) && !data.contains("笔记.txt"));
    }
    let conn = Connection::open(&db).unwrap();
    conn.execute("DROP TABLE p0_material_channel_v1", [])
        .unwrap();
    assert!(mobile_material::installed(&conn).is_err());
    assert!(backup::backup(&conn, dir.path().join("broken.sqlite").to_str().unwrap()).is_err());
}

#[tokio::test]
async fn failed_second_original_does_not_commit_the_first_or_an_admission() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("test.sqlite");
    let (store, app) = open(&db);
    let (s, t) = start(&app).await;
    let p = packet(&t, 7);
    let received = call(&app, send(&s, &p), 200).await;
    let root = archeaxis_store_sqlite::raw_objects::root(&Connection::open(&db).unwrap()).unwrap();
    let unavailable = root.join(p["items"][1]["sha256"].as_str().unwrap());
    std::fs::create_dir_all(&unavailable).unwrap();
    call(&app, action(&s, &received["file"], "admit"), 503).await;
    assert_eq!(count(&db), 0);
    assert_eq!(
        call(&app, status(), 200).await["snapshot"]["entries"][0]["admitted"],
        false
    );
    std::fs::remove_dir(&unavailable).unwrap();
    call(&app, action(&s, &received["file"], "admit"), 200).await;
    assert_eq!(count(&db), 2);
    drop(app);
    store.close().await.unwrap();
}

#[tokio::test]
async fn damaged_item_holds_admission_but_never_blocks_revocation() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("test.sqlite");
    let (store, app) = open(&db);
    let (s, t) = start(&app).await;
    let r = call(&app, send(&s, &packet(&t, 1)), 200).await;
    let receipt = &r["file"];
    let conn = Connection::open(&db).unwrap();
    conn.execute("UPDATE p0_material_inbox_v1 SET wire=X'00'", [])
        .unwrap();
    drop(conn);
    let st = call(&app, status(), 200).await;
    assert_eq!(st["snapshot"]["unreadable"], 1);
    assert_eq!(st["snapshot"]["entries"], json!([]));
    assert_eq!(
        call(&app, action(&s, receipt, "admit"), 409).await["error"],
        "damaged"
    );
    let revoked = call(&app, json!({"action":"revoke","scope":s}), 200).await;
    assert_eq!(revoked["snapshot"]["active"], false);
    assert_eq!(count(&db), 0);
    drop(app);
    store.close().await.unwrap();
}

#[tokio::test]
async fn p0_limit_accepts_eight_mib_after_transport_encoding() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("test.sqlite");
    let (store, app) = open(&db);
    let (s, t) = start(&app).await;
    let mut p = packet(&t, 18);
    let mut bytes = b"%PDF-".to_vec();
    bytes.resize(8 * 1024 * 1024, 0);
    let make_item = |raw: &[u8]| json!({"kind":"pdf","name":"large.pdf","size":raw.len(),"sha256":hash(raw),"content_base64":STANDARD.encode(raw)});
    p["items"] = json!([make_item(&bytes)]);
    assert!(send(&s, &p).to_string().len() > 8 * 1024 * 1024);
    call(&app, send(&s, &p), 200).await;
    bytes.push(1);
    p["items"] = json!([make_item(&bytes)]);
    call(&app, send(&s, &p), 422).await;
    assert_eq!(count(&db), 0);
    drop(app);
    store.close().await.unwrap();
}

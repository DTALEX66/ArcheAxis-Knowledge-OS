//! B01 R6: public research requires an explicit, persisted, per-query egress authorization.
//!
//! Synthetic owned worker only: no real public network is contacted. The worker records every
//! invocation in `public.calls`; an authorization refusal must leave that counter untouched.
//! Old receipts stay readable, and a terminal request replay performs no new network I/O.

use archeaxis_application::executor::Executor;
use axum::{Router, body::Body, http::Request};
use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
use tower::ServiceExt;

const GRANTS: &str = "/api/v1/research/public/egress-grants";
const SEARCH: &str = "/api/v1/research/public/search";
const REVOKE: &str = "/api/v1/research/public/egress-grants/revoke";
const PURPOSE: &str = "synthetic public egress test";

async fn call(router: &Router, path: &str, body: Value, actor: &str) -> (u16, Value) {
    let response = router
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(path)
                .header("content-type", "application/json")
                .header("x-archeaxis-actor", actor)
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status().as_u16();
    let bytes = axum::body::to_bytes(response.into_body(), 1_100_000)
        .await
        .unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn open(root: &Path, script: &str) -> Executor {
    let worker = root.join("public.py");
    std::fs::write(&worker, script).unwrap();
    let python = PathBuf::from(std::env::var_os("ARCHEAXIS_PYTHON").unwrap());
    Executor::open_routes(
        &root.join("workspace.sqlite"),
        &root.join("staging"),
        &python,
        &worker,
        &[("research.public", worker.clone())],
    )
    .await
    .unwrap()
}

async fn scope(ex: &Executor) -> Value {
    let state = ex
        .store()
        .submit_wait(|conn| archeaxis_domain::ui_state::read(conn))
        .await
        .unwrap()
        .unwrap();
    json!({"workspace_id": state["workspace_id"], "restore_epoch": state["restore_epoch"]})
}

/// The worker script copied from the existing public research fixture: every invocation increments
/// `public.calls`, validates that only the explicit query plan reached the worker, and either
/// answers immediately or stalls until `public.release` exists.
fn script(wait: bool) -> String {
    format!(
        r#"import json,sys,time,base64
from pathlib import Path
p=Path(__file__)
count=p.with_suffix('.calls')
count.write_text(str(int(count.read_text())+1) if count.exists() else '1')
r=json.load(sys.stdin)
assert set(r)=={{'schema','query','families','limit'}}
assert r['query']=='spaced repetition'
p.with_suffix('.ready').touch()
{}
when='2026-10-21T00:00:00Z'
hit={{'id':'stackexchange:academia:question:69100','family':'community','provider':'stackexchange','title':'Synthetic question','url':'https://academia.stackexchange.com/questions/69100','retrieved_at':when,'content':'full_text','excerpt':'Synthetic public text','locator':'question_id=69100;body','license':'CC BY-SA 3.0','free_access':'free','upstream_revision':None,'representation':'html_text','truncated':False}}
channel={{'family':'community','provider':'stackexchange','status':'complete','retrieved_at':when,'request_url':'https://api.stackexchange.com/2.3/search/advanced?site=academia&q=spaced+repetition&pagesize=1&sort=relevance&filter=withbody','retry_after_seconds':None,'error_code':None,'raw_response_base64':base64.b64encode(b'{{"items":[]}}').decode(),'hits':[hit]}}
print(json.dumps({{'schema':r['schema'],'query':r['query'],'families':r['families'],'channels':[channel]}}))
"#,
        if wait {
            "while not p.with_suffix('.release').exists(): time.sleep(.01)"
        } else {
            ""
        }
    )
}

async fn wait_for(path: &Path) {
    tokio::time::timeout(Duration::from_secs(6), async {
        while !path.exists() {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap_or_else(|_| panic!("worker did not start: {}", path.display()));
}

fn calls(dir: &Path) -> Option<String> {
    std::fs::read_to_string(dir.join("public.calls")).ok()
}

async fn grant(
    router: &Router,
    ex: &Executor,
    query: &str,
    families: &[&str],
    limit: u64,
    site: Option<&str>,
    purpose: &str,
    ttl: u64,
) -> Value {
    let mut body = json!({
        "workspace_id": scope(ex).await["workspace_id"],
        "restore_epoch": scope(ex).await["restore_epoch"],
        "query": query,
        "families": families,
        "limit": limit,
        "purpose": purpose,
        "destination": "public_research",
        "ttl_seconds": ttl,
    });
    if let Some(site) = site {
        body["community_site"] = json!(site);
    }
    let (status, response) = call(router, GRANTS, body, "human").await;
    assert_eq!(status, 201, "grant issuance failed: {response}");
    response
}

fn search_body(
    scope: &Value,
    id: &str,
    query: &str,
    families: &[&str],
    limit: u64,
    purpose: &str,
    grant_id: &str,
) -> Value {
    json!({
        "request_id": id,
        "workspace_id": scope["workspace_id"],
        "restore_epoch": scope["restore_epoch"],
        "query": query,
        "families": families,
        "limit": limit,
        "purpose": purpose,
        "egress_grant": grant_id,
    })
}

async fn count(ex: &Executor, sql: &'static str) -> i64 {
    ex.store()
        .submit_wait(move |conn| conn.query_row(sql, [], |r| r.get::<_, i64>(0)))
        .await
        .unwrap()
        .unwrap()
}

async fn read(_ex: &Executor, router: &Router, scope: &Value, id: &str) -> (u16, Value) {
    call(
        router,
        "/api/v1/research/public/read",
        json!({"workspace_id": scope["workspace_id"], "restore_epoch": scope["restore_epoch"], "request_id": id}),
        "human",
    )
    .await
}

#[tokio::test]
async fn missing_purpose_or_grant_is_refused_before_any_worker_call() {
    let dir = tempfile::tempdir().unwrap();
    let ex = open(dir.path(), &script(false)).await;
    let router = archeaxis_api::runtime::router(ex.clone());
    let s = scope(&ex).await;

    let legacy = json!({
        "request_id": "legacy_shape",
        "workspace_id": s["workspace_id"],
        "restore_epoch": s["restore_epoch"],
        "query": "spaced repetition",
        "families": ["community"],
        "limit": 1,
    });
    let (status, refusal) = call(&router, SEARCH, legacy.clone(), "human").await;
    assert_eq!(status, 403, "{refusal}");
    assert_eq!(
        refusal["reason_code"], "public_query_egress_required",
        "{refusal}"
    );
    assert_eq!(refusal["knowledge_admission"], "not_executed", "{refusal}");

    let mut only_purpose = legacy.clone();
    only_purpose["request_id"] = json!("purpose_only");
    only_purpose["purpose"] = json!(PURPOSE);
    let (status, refusal) = call(&router, SEARCH, only_purpose, "human").await;
    assert_eq!(status, 403, "{refusal}");
    assert_eq!(
        refusal["reason_code"], "public_query_egress_required",
        "{refusal}"
    );

    assert_eq!(
        calls(dir.path()),
        None,
        "no worker may start without egress authorization"
    );
    assert_eq!(
        count(&ex, "SELECT count(*) FROM public_research_runs").await,
        0,
        "a refused authorization must not create a run row"
    );
}

#[tokio::test]
async fn grant_is_bound_to_exact_query_plan_and_scope() {
    let dir = tempfile::tempdir().unwrap();
    let ex = open(dir.path(), &script(false)).await;
    let router = archeaxis_api::runtime::router(ex.clone());
    let s = scope(&ex).await;
    let issued = grant(
        &router,
        &ex,
        "spaced repetition",
        &["community"],
        1,
        None,
        PURPOSE,
        300,
    )
    .await;
    let id = issued["grant_id"].as_str().unwrap().to_string();
    assert_eq!(issued["state"], "granted", "{issued}");
    assert_eq!(issued["destination"], "public_research", "{issued}");
    assert_eq!(issued["purpose"], PURPOSE, "{issued}");
    assert_eq!(issued["workspace_id"], s["workspace_id"], "{issued}");
    assert_eq!(issued["restore_epoch"], s["restore_epoch"], "{issued}");
    assert!(issued["expires_at"].as_u64().unwrap() > 0, "{issued}");

    // Wrong query, wrong families, wrong limit, wrong forum site and wrong purpose are all
    // refused, each naming the binding mismatch, before the worker starts.
    for (label, body) in [
        (
            "query",
            search_body(
                &s,
                "wrong_query",
                "different query",
                &["community"],
                1,
                PURPOSE,
                &id,
            ),
        ),
        (
            "families",
            search_body(
                &s,
                "wrong_families",
                "spaced repetition",
                &["research"],
                1,
                PURPOSE,
                &id,
            ),
        ),
        (
            "limit",
            search_body(
                &s,
                "wrong_limit",
                "spaced repetition",
                &["community"],
                2,
                PURPOSE,
                &id,
            ),
        ),
        (
            "purpose",
            search_body(
                &s,
                "wrong_purpose",
                "spaced repetition",
                &["community"],
                1,
                "other purpose",
                &id,
            ),
        ),
    ] {
        let (status, refusal) = call(&router, SEARCH, body, "human").await;
        assert_eq!(status, 403, "{label}: {refusal}");
        assert_eq!(
            refusal["reason_code"], "public_query_egress_binding_mismatch",
            "{label}: {refusal}"
        );
    }
    let mut wrong_site = search_body(
        &s,
        "wrong_site",
        "spaced repetition",
        &["community"],
        1,
        PURPOSE,
        &id,
    );
    wrong_site["community_site"] = json!("stats");
    let (status, refusal) = call(&router, SEARCH, wrong_site, "human").await;
    assert_eq!(status, 403, "{refusal}");
    assert_eq!(
        refusal["reason_code"], "public_query_egress_binding_mismatch",
        "{refusal}"
    );

    let (status, refusal) = call(
        &router,
        SEARCH,
        search_body(
            &s,
            "unknown_grant",
            "spaced repetition",
            &["community"],
            1,
            PURPOSE,
            &format!("eg_{}", "0".repeat(32)),
        ),
        "human",
    )
    .await;
    assert_eq!(status, 403, "{refusal}");
    assert_eq!(
        refusal["reason_code"], "public_query_egress_unknown",
        "{refusal}"
    );
    assert_eq!(
        calls(dir.path()),
        None,
        "no refused binding may start the worker"
    );
    assert_eq!(
        count(&ex, "SELECT count(*) FROM public_research_runs").await,
        0
    );

    // The exact bound plan still works and consumes the one-time grant.
    let (status, receipt) = call(
        &router,
        SEARCH,
        search_body(
            &s,
            "exact_plan",
            "spaced repetition",
            &["community"],
            1,
            PURPOSE,
            &id,
        ),
        "human",
    )
    .await;
    assert_eq!(status, 200, "{receipt}");
    assert_eq!(receipt["state"], "complete", "{receipt}");
    assert_eq!(calls(dir.path()).as_deref(), Some("1"));
}

#[tokio::test]
async fn grant_issuance_requires_human_and_bounded_destination_ttl_and_plan() {
    let dir = tempfile::tempdir().unwrap();
    let ex = open(dir.path(), &script(false)).await;
    let router = archeaxis_api::runtime::router(ex.clone());
    let s = scope(&ex).await;
    let base = json!({
        "workspace_id": s["workspace_id"], "restore_epoch": s["restore_epoch"],
        "query": "spaced repetition", "families": ["community"], "limit": 1,
        "purpose": PURPOSE, "destination": "public_research", "ttl_seconds": 60,
    });
    assert_eq!(call(&router, GRANTS, base.clone(), "machine").await.0, 403);
    for (key, value, label) in [
        ("destination", json!("arbitrary_public_host"), "destination"),
        ("ttl_seconds", json!(0), "ttl zero"),
        ("ttl_seconds", json!(3601), "ttl too long"),
        ("purpose", json!("   "), "blank purpose"),
        ("families", json!([]), "empty families"),
        ("limit", json!(9), "limit out of range"),
        ("query", json!(""), "blank query"),
    ] {
        let mut body = base.clone();
        body[key] = value;
        let (status, refusal) = call(&router, GRANTS, body, "human").await;
        assert_eq!(status, 422, "{label}: {refusal}");
        assert!(refusal["reason_code"].is_string(), "{label}: {refusal}");
    }
    let mut wrong_scope = base.clone();
    wrong_scope["workspace_id"] = json!("0".repeat(32));
    assert_eq!(call(&router, GRANTS, wrong_scope, "human").await.0, 409);
    assert_eq!(
        count(
            &ex,
            "SELECT count(*) FROM workspace_meta WHERE key LIKE 'public_research_egress_%'"
        )
        .await,
        0,
        "refused issuance must not persist a grant"
    );
}

#[tokio::test]
async fn expired_grant_is_refused_before_worker() {
    let dir = tempfile::tempdir().unwrap();
    let ex = open(dir.path(), &script(false)).await;
    let router = archeaxis_api::runtime::router(ex.clone());
    let s = scope(&ex).await;
    let issued = grant(
        &router,
        &ex,
        "spaced repetition",
        &["community"],
        1,
        None,
        PURPOSE,
        300,
    )
    .await;
    let id = issued["grant_id"].as_str().unwrap().to_string();
    // Move the persisted deadline into the past instead of sleeping.
    let key = format!("public_research_egress_{id}");
    ex.store()
        .submit_wait(move |conn| {
            conn.execute(
                "UPDATE workspace_meta SET value=json_set(value,'$.expires_at',1) WHERE key=?1",
                [&key],
            )
        })
        .await
        .unwrap()
        .unwrap();
    let (status, refusal) = call(
        &router,
        SEARCH,
        search_body(
            &s,
            "expired_query",
            "spaced repetition",
            &["community"],
            1,
            PURPOSE,
            &id,
        ),
        "human",
    )
    .await;
    assert_eq!(status, 403, "{refusal}");
    assert_eq!(
        refusal["reason_code"], "public_query_egress_expired",
        "{refusal}"
    );
    assert_eq!(calls(dir.path()), None);
    assert_eq!(
        count(&ex, "SELECT count(*) FROM public_research_runs").await,
        0
    );
}

#[tokio::test]
async fn revoked_grant_is_refused_before_worker_and_cached_replay_stays_read_only() {
    let dir = tempfile::tempdir().unwrap();
    let ex = open(dir.path(), &script(false)).await;
    let router = archeaxis_api::runtime::router(ex.clone());
    let s = scope(&ex).await;

    // One completed query establishes an old receipt under grant 1.
    let first = grant(
        &router,
        &ex,
        "spaced repetition",
        &["community"],
        1,
        None,
        PURPOSE,
        300,
    )
    .await;
    let first_id = first["grant_id"].as_str().unwrap().to_string();
    let first_body = search_body(
        &s,
        "old_complete",
        "spaced repetition",
        &["community"],
        1,
        PURPOSE,
        &first_id,
    );
    let (status, old_receipt) = call(&router, SEARCH, first_body.clone(), "human").await;
    assert_eq!(status, 200, "{old_receipt}");
    assert_eq!(old_receipt["state"], "complete", "{old_receipt}");
    assert_eq!(calls(dir.path()).as_deref(), Some("1"));

    // Grant 2 is revoked through the real endpoint; a new query must be refused with no worker.
    let second = grant(
        &router,
        &ex,
        "spaced repetition",
        &["community"],
        1,
        None,
        PURPOSE,
        300,
    )
    .await;
    let second_id = second["grant_id"].as_str().unwrap().to_string();
    let (status, revoked) = call(&router, REVOKE, json!({"grant_id": second_id}), "human").await;
    assert_eq!(status, 200, "{revoked}");
    assert_eq!(revoked["state"], "revoked", "{revoked}");
    let (status, refusal) = call(
        &router,
        SEARCH,
        search_body(
            &s,
            "after_revoke",
            "spaced repetition",
            &["community"],
            1,
            PURPOSE,
            &second_id,
        ),
        "human",
    )
    .await;
    assert_eq!(status, 403, "{refusal}");
    assert_eq!(
        refusal["reason_code"], "public_query_egress_revoked",
        "{refusal}"
    );
    assert_eq!(
        calls(dir.path()).as_deref(),
        Some("1"),
        "a revoked grant must not start a worker"
    );

    // The consumed one-time grant cannot authorize a different request identity.
    let (status, refusal) = call(
        &router,
        SEARCH,
        search_body(
            &s,
            "second_request",
            "spaced repetition",
            &["community"],
            1,
            PURPOSE,
            &first_id,
        ),
        "human",
    )
    .await;
    assert_eq!(status, 403, "{refusal}");
    assert_eq!(
        refusal["reason_code"], "public_query_egress_consumed",
        "{refusal}"
    );
    assert_eq!(calls(dir.path()).as_deref(), Some("1"));

    // Old receipt remains readable, and an exact terminal replay returns it without new I/O.
    assert_eq!(
        read(&ex, &router, &s, "old_complete").await,
        (200, old_receipt.clone())
    );
    let (status, replayed) = call(&router, SEARCH, first_body, "human").await;
    assert_eq!(status, 200, "{replayed}");
    assert_eq!(replayed, old_receipt);
    assert_eq!(
        calls(dir.path()).as_deref(),
        Some("1"),
        "replaying a terminal receipt must not contact the worker again"
    );
}

#[tokio::test]
async fn old_epoch_grant_is_refused_after_restore() {
    let dir = tempfile::tempdir().unwrap();
    let ex = open(dir.path(), &script(false)).await;
    let router = archeaxis_api::runtime::router(ex.clone());
    let s = scope(&ex).await;
    let issued = grant(
        &router,
        &ex,
        "spaced repetition",
        &["community"],
        1,
        None,
        PURPOSE,
        300,
    )
    .await;
    let id = issued["grant_id"].as_str().unwrap().to_string();

    ex.store()
        .submit_wait(|conn| {
            let tx = conn.transaction()?;
            archeaxis_store_sqlite::authorization_fence::install_after_restore(&tx)?;
            tx.commit()
        })
        .await
        .unwrap()
        .unwrap();
    let after = scope(&ex).await;
    assert_ne!(after["restore_epoch"], s["restore_epoch"]);

    // Even a request written for the new current epoch cannot reuse the old-epoch grant.
    let (status, refusal) = call(
        &router,
        SEARCH,
        search_body(
            &after,
            "new_epoch",
            "spaced repetition",
            &["community"],
            1,
            PURPOSE,
            &id,
        ),
        "human",
    )
    .await;
    assert_eq!(status, 403, "{refusal}");
    assert_eq!(
        refusal["reason_code"], "public_query_egress_scope_changed",
        "{refusal}"
    );
    assert_eq!(calls(dir.path()), None);

    // The pre-restore request identity is refused by the existing epoch fence as well.
    let old = search_body(
        &s,
        "old_epoch",
        "spaced repetition",
        &["community"],
        1,
        PURPOSE,
        &id,
    );
    let (status, refusal) = call(&router, SEARCH, old, "human").await;
    assert!(
        status == 409 || status == 403,
        "old-epoch request must be refused: {status} {refusal}"
    );
    assert_eq!(calls(dir.path()), None);
}

#[tokio::test]
async fn revoke_endpoint_withdraws_running_research_and_keeps_old_receipt() {
    let dir = tempfile::tempdir().unwrap();
    let ex = open(dir.path(), &script(false)).await;
    let router = archeaxis_api::runtime::router(ex.clone());
    let s = scope(&ex).await;
    let old = grant(
        &router,
        &ex,
        "spaced repetition",
        &["community"],
        1,
        None,
        PURPOSE,
        300,
    )
    .await;
    let old_body = search_body(
        &s,
        "before_revoke",
        "spaced repetition",
        &["community"],
        1,
        PURPOSE,
        old["grant_id"].as_str().unwrap(),
    );
    let (status, old_receipt) = call(&router, SEARCH, old_body, "human").await;
    assert_eq!(status, 200, "{old_receipt}");
    assert_eq!(old_receipt["state"], "complete");

    // A second, slow run is revoked through the endpoint while the worker is blocked.
    std::fs::write(dir.path().join("public.py"), script(true)).unwrap();
    std::fs::remove_file(dir.path().join("public.ready")).unwrap();
    let sources_before = count(&ex, "SELECT count(*) FROM sources").await;
    let grant2 = grant(
        &router,
        &ex,
        "spaced repetition",
        &["community"],
        1,
        None,
        PURPOSE,
        300,
    )
    .await;
    let grant2_id = grant2["grant_id"].as_str().unwrap().to_string();
    let body = search_body(
        &s,
        "running_revoked",
        "spaced repetition",
        &["community"],
        1,
        PURPOSE,
        &grant2_id,
    );
    let copy = router.clone();
    let run = tokio::spawn(async move { call(&copy, SEARCH, body, "human").await });
    wait_for(&dir.path().join("public.ready")).await;
    let (status, revoked) = call(&router, REVOKE, json!({"grant_id": grant2_id}), "human").await;
    assert_eq!(status, 200, "{revoked}");
    assert_eq!(revoked["state"], "revoked", "{revoked}");
    assert_eq!(revoked["request_id"], "running_revoked", "{revoked}");
    let (status, receipt) = tokio::time::timeout(Duration::from_secs(4), run)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(status, 200, "{receipt}");
    assert_eq!(receipt["state"], "cancelled", "{receipt}");
    assert!(receipt["channels"].is_null(), "{receipt}");
    assert_eq!(
        count(&ex, "SELECT count(*) FROM sources").await,
        sources_before,
        "a revoked run must not publish any raw or derived source"
    );
    assert_eq!(
        read(&ex, &router, &s, "before_revoke").await,
        (200, old_receipt)
    );
}

async fn mark_grant(ex: &Executor, grant_id: &str, field: &str, value: i64) {
    let key = format!("public_research_egress_{grant_id}");
    let statement =
        format!("UPDATE workspace_meta SET value=json_set(value,'$.{field}',?2) WHERE key=?1");
    ex.store()
        .submit_wait(move |conn| conn.execute(&statement, rusqlite::params![key, value]))
        .await
        .unwrap()
        .unwrap();
}

/// A revocation that reaches storage after the worker started but before publication must be
/// refused inside the publication transaction, leaving a failed receipt and zero published sources.
#[tokio::test]
async fn late_return_after_storage_revocation_is_not_published() {
    let dir = tempfile::tempdir().unwrap();
    let ex = open(dir.path(), &script(true)).await;
    let router = archeaxis_api::runtime::router(ex.clone());
    let s = scope(&ex).await;
    let issued = grant(
        &router,
        &ex,
        "spaced repetition",
        &["community"],
        1,
        None,
        PURPOSE,
        300,
    )
    .await;
    let id = issued["grant_id"].as_str().unwrap().to_string();
    let body = search_body(
        &s,
        "late_revoke",
        "spaced repetition",
        &["community"],
        1,
        PURPOSE,
        &id,
    );
    let copy = router.clone();
    let run = tokio::spawn(async move { call(&copy, SEARCH, body, "human").await });
    wait_for(&dir.path().join("public.ready")).await;
    // Simulate a revocation committed to storage without the runtime lease-cancel path; the
    // publication transaction is the fence that must still refuse the result.
    let key = format!("public_research_egress_{id}");
    ex.store()
        .submit_wait(move |conn| {
            conn.execute(
                "UPDATE workspace_meta SET value=json_set(value,'$.state','revoked') WHERE key=?1",
                [&key],
            )
        })
        .await
        .unwrap()
        .unwrap();
    std::fs::write(dir.path().join("public.release"), "").unwrap();
    let (status, receipt) = tokio::time::timeout(Duration::from_secs(5), run)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(status, 200, "{receipt}");
    assert_eq!(receipt["state"], "failed", "{receipt}");
    assert_eq!(
        receipt["reason_code"], "public_query_egress_revoked",
        "{receipt}"
    );
    assert!(receipt["channels"].is_null(), "{receipt}");
    assert_eq!(count(&ex, "SELECT count(*) FROM sources").await, 0);
    assert_eq!(
        read(&ex, &router, &s, "late_revoke").await.1["state"],
        "failed"
    );
}

/// The same publication fence refuses a result whose grant expired while the worker was running.
#[tokio::test]
async fn late_return_after_expiry_is_not_published() {
    let dir = tempfile::tempdir().unwrap();
    let ex = open(dir.path(), &script(true)).await;
    let router = archeaxis_api::runtime::router(ex.clone());
    let s = scope(&ex).await;
    let issued = grant(
        &router,
        &ex,
        "spaced repetition",
        &["community"],
        1,
        None,
        PURPOSE,
        300,
    )
    .await;
    let id = issued["grant_id"].as_str().unwrap().to_string();
    let body = search_body(
        &s,
        "late_expired",
        "spaced repetition",
        &["community"],
        1,
        PURPOSE,
        &id,
    );
    let copy = router.clone();
    let run = tokio::spawn(async move { call(&copy, SEARCH, body, "human").await });
    wait_for(&dir.path().join("public.ready")).await;
    mark_grant(&ex, &id, "expires_at", 1).await;
    std::fs::write(dir.path().join("public.release"), "").unwrap();
    let (status, receipt) = tokio::time::timeout(Duration::from_secs(5), run)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(status, 200, "{receipt}");
    assert_eq!(receipt["state"], "failed", "{receipt}");
    assert_eq!(
        receipt["reason_code"], "public_query_egress_expired",
        "{receipt}"
    );
    assert!(receipt["channels"].is_null(), "{receipt}");
    assert_eq!(count(&ex, "SELECT count(*) FROM sources").await, 0);
}

/// Unreadable capability settings are unavailable authority: the grant is still admitted into a
/// pending run, but the executor refuses before spawning its worker and the handler keeps the
/// outcome UNKNOWN. The retained identity must not silently restart, and no source is published.
#[tokio::test]
async fn unreadable_capability_settings_refuses_before_worker_and_retains_unknown_run() {
    let dir = tempfile::tempdir().unwrap();
    let ex = open(dir.path(), &script(false)).await;
    let router = archeaxis_api::runtime::router(ex.clone());
    let s = scope(&ex).await;
    let issued = grant(
        &router,
        &ex,
        "spaced repetition",
        &["community"],
        1,
        None,
        PURPOSE,
        300,
    )
    .await;
    let id = issued["grant_id"].as_str().unwrap().to_string();
    ex.store()
        .submit_wait(|conn| {
            conn.execute(
                "ALTER TABLE capability_settings RENAME TO capability_settings_unavailable",
                [],
            )
        })
        .await
        .unwrap()
        .unwrap();
    let body = search_body(
        &s,
        "settings_unreadable",
        "spaced repetition",
        &["community"],
        1,
        PURPOSE,
        &id,
    );
    let (status, refusal) = call(&router, SEARCH, body.clone(), "human").await;
    assert_eq!(status, 503, "{refusal}");
    assert_eq!(
        refusal["reason_code"], "public_query_result_unknown_retain_request",
        "{refusal}"
    );
    assert_eq!(refusal["knowledge_admission"], "not_executed", "{refusal}");
    assert_eq!(
        calls(dir.path()),
        None,
        "unreadable capability settings must not start the public worker"
    );
    assert_eq!(
        count(
            &ex,
            "SELECT count(*) FROM public_research_runs WHERE request_id='settings_unreadable' AND state='pending'"
        )
        .await,
        1,
        "the admitted run must remain pending/unknown, not fabricated terminal"
    );
    assert_eq!(
        count(&ex, "SELECT count(*) FROM sources").await,
        0,
        "unreadable settings must publish nothing"
    );
    let (status, receipt) = read(&ex, &router, &s, "settings_unreadable").await;
    assert_eq!(status, 200, "{receipt}");
    assert_eq!(receipt["state"], "unknown", "{receipt}");
    assert!(receipt["channels"].is_null(), "{receipt}");
    assert_eq!(receipt["knowledge_admission"], "not_executed", "{receipt}");

    ex.store()
        .submit_wait(|conn| {
            conn.execute(
                "ALTER TABLE capability_settings_unavailable RENAME TO capability_settings",
                [],
            )
        })
        .await
        .unwrap()
        .unwrap();
    // Once settings are readable again, the retained UNKNOWN identity still cannot silently rerun.
    let (status, refusal) = call(&router, SEARCH, body, "human").await;
    assert_eq!(status, 409, "{refusal}");
    assert_eq!(
        refusal["reason_code"], "public_query_prior_execution_unknown",
        "{refusal}"
    );
    assert_eq!(calls(dir.path()), None);
}

/// Wrong workspace scope is refused before any worker: the current-identity fence rejects a
/// request naming another workspace, and a persisted grant bound to another workspace is refused
/// by the binding check. Revocation keeps its strict body/id shape and never touches receipts.
#[tokio::test]
async fn wrong_workspace_scope_and_revoke_shape_never_start_a_worker() {
    let dir = tempfile::tempdir().unwrap();
    let ex = open(dir.path(), &script(false)).await;
    let router = archeaxis_api::runtime::router(ex.clone());
    let s = scope(&ex).await;
    let issued = grant(
        &router,
        &ex,
        "spaced repetition",
        &["community"],
        1,
        None,
        PURPOSE,
        300,
    )
    .await;
    let id = issued["grant_id"].as_str().unwrap().to_string();
    let other_workspace = "0".repeat(32);

    let mut wrong_request = search_body(
        &s,
        "wrong_workspace",
        "spaced repetition",
        &["community"],
        1,
        PURPOSE,
        &id,
    );
    wrong_request["workspace_id"] = json!(other_workspace);
    let (status, refusal) = call(&router, SEARCH, wrong_request, "human").await;
    assert_eq!(status, 409, "{refusal}");
    assert_eq!(
        refusal["reason_code"], "workspace_identity_or_restore_changed",
        "{refusal}"
    );
    assert_eq!(refusal["knowledge_admission"], "not_executed", "{refusal}");
    assert_eq!(calls(dir.path()), None);
    assert_eq!(
        count(&ex, "SELECT count(*) FROM public_research_runs").await,
        0
    );

    // A grant record that names a different workspace than the current request is a scope
    // mismatch, refused before the worker. (Synthetic tamper probe of the binding guard.)
    let key = format!("public_research_egress_{id}");
    let injected = other_workspace.clone();
    ex.store()
        .submit_wait(move |conn| {
            conn.execute(
                "UPDATE workspace_meta SET value=json_set(value,'$.workspace_id',?2) WHERE key=?1",
                rusqlite::params![key, injected],
            )
        })
        .await
        .unwrap()
        .unwrap();
    let (status, refusal) = call(
        &router,
        SEARCH,
        search_body(
            &s,
            "other_workspace_grant",
            "spaced repetition",
            &["community"],
            1,
            PURPOSE,
            &id,
        ),
        "human",
    )
    .await;
    assert_eq!(status, 403, "{refusal}");
    assert_eq!(
        refusal["reason_code"], "public_query_egress_scope_changed",
        "{refusal}"
    );
    assert_eq!(calls(dir.path()), None);
    assert_eq!(
        count(&ex, "SELECT count(*) FROM public_research_runs").await,
        0
    );

    // Unknown/malformed grant ids on revoke are 404; an extra field is a strict 422 body refusal.
    for unknown in [format!("eg_{}", "0".repeat(32)), "not-a-grant".to_owned()] {
        let (status, refusal) = call(&router, REVOKE, json!({"grant_id": unknown}), "human").await;
        assert_eq!(status, 404, "{unknown}: {refusal}");
        assert_eq!(
            refusal["reason_code"], "public_query_egress_unknown",
            "{unknown}: {refusal}"
        );
    }
    let (status, refusal) = call(
        &router,
        REVOKE,
        json!({"grant_id": id, "extra": true}),
        "human",
    )
    .await;
    assert_eq!(status, 422, "{refusal}");
    assert_eq!(
        refusal["reason_code"], "public_egress_revoke_body_invalid",
        "{refusal}"
    );
    assert_eq!(calls(dir.path()), None);
    assert_eq!(
        count(&ex, "SELECT count(*) FROM public_research_runs").await,
        0
    );
}

/// Historical receipts and citations remain usable after the consumed grant is revoked: read,
/// list and materialize work without a fresh grant, an exact terminal replay performs no new
/// network I/O, and a new identity still cannot reuse the revoked grant.
#[tokio::test]
async fn revoked_consumed_grant_keeps_old_receipt_list_materialize_and_cached_replay() {
    let dir = tempfile::tempdir().unwrap();
    let ex = open(dir.path(), &script(false)).await;
    let router = archeaxis_api::runtime::router(ex.clone());
    let s = scope(&ex).await;
    let issued = grant(
        &router,
        &ex,
        "spaced repetition",
        &["community"],
        1,
        None,
        PURPOSE,
        300,
    )
    .await;
    let id = issued["grant_id"].as_str().unwrap().to_string();
    let body = search_body(
        &s,
        "old_complete",
        "spaced repetition",
        &["community"],
        1,
        PURPOSE,
        &id,
    );
    let (status, receipt) = call(&router, SEARCH, body.clone(), "human").await;
    assert_eq!(status, 200, "{receipt}");
    assert_eq!(receipt["state"], "complete", "{receipt}");
    assert_eq!(calls(dir.path()).as_deref(), Some("1"));

    // Revoke the consumed grant. The historical receipt and citation must stay available.
    let (status, revoked) = call(&router, REVOKE, json!({"grant_id": id}), "human").await;
    assert_eq!(status, 200, "{revoked}");
    assert_eq!(revoked["state"], "revoked", "{revoked}");
    assert_eq!(revoked["request_id"], "old_complete", "{revoked}");
    assert!(
        revoked["consumed_at"].as_u64().is_some(),
        "a consumed grant records consumed_at: {revoked}"
    );

    let (status, read_back) = read(&ex, &router, &s, "old_complete").await;
    assert_eq!((status, read_back), (200, receipt.clone()));

    let (status, journal) = call(
        &router,
        "/api/v1/research/public/list",
        json!({"workspace_id": s["workspace_id"], "restore_epoch": s["restore_epoch"]}),
        "human",
    )
    .await;
    assert_eq!(status, 200, "{journal}");
    assert_eq!(journal["schema"], "archeaxis.public-research-journal/v1");
    assert_eq!(journal["scope"], "latest_requests_only");
    assert!(
        journal["receipts"]
            .as_array()
            .unwrap()
            .contains(&receipt),
        "the revoked grant must not remove the old receipt from list: {journal}"
    );

    let (status, selection) = call(
        &router,
        "/api/v1/research/public/materialize",
        json!({
            "workspace_id": s["workspace_id"],
            "restore_epoch": s["restore_epoch"],
            "request_id": "old_complete",
            "family": "community",
            "hit_id": "stackexchange:academia:question:69100"
        }),
        "human",
    )
    .await;
    assert_eq!(status, 200, "{selection}");
    assert_eq!(
        selection["schema"], "archeaxis.public-research-selection/v1",
        "{selection}"
    );
    assert_eq!(selection["request_id"], "old_complete", "{selection}");
    assert_eq!(selection["family"], "community", "{selection}");
    assert_eq!(selection["knowledge_admission"], "not_executed", "{selection}");
    assert_ne!(selection["reference"], selection["raw_reference"]);
    assert_eq!(
        calls(dir.path()).as_deref(),
        Some("1"),
        "read/list/materialize must not call the public worker"
    );
    assert_eq!(
        count(&ex, "SELECT count(*) FROM knowledge").await,
        0,
        "materializing a citation never admits it as knowledge"
    );

    // Exact terminal replay is a historical read: it succeeds with no grant and no new I/O.
    let (status, replayed) = call(&router, SEARCH, body, "human").await;
    assert_eq!(status, 200, "{replayed}");
    assert_eq!(replayed, receipt);
    assert_eq!(calls(dir.path()).as_deref(), Some("1"));

    // A new identity still cannot reuse the revoked grant.
    let (status, refusal) = call(
        &router,
        SEARCH,
        search_body(
            &s,
            "after_revoke_new",
            "spaced repetition",
            &["community"],
            1,
            PURPOSE,
            &id,
        ),
        "human",
    )
    .await;
    assert_eq!(status, 403, "{refusal}");
    assert_eq!(
        refusal["reason_code"], "public_query_egress_revoked",
        "{refusal}"
    );
    assert_eq!(calls(dir.path()).as_deref(), Some("1"));
}

/// P05 complete-contract capture (R4, task-20): drives the seven real Core routes over HTTP with
/// an owned synthetic worker (no public network or model), then rewrites the completed row into a
/// true pre-R6 legacy row (stored request_json without purpose/egress_grant) and proves old
/// history stays readable, listable, materializable and exactly replayable without a grant or a
/// new worker call. With `ARCHEAXIS_P05_CAPTURE=<dir>` the real response bodies are written as
/// `<label>.json`; `tests/contract/test_public_research_p05_contract.py` validates that captured
/// fixture against the P05 schema and generated TS validator. Without the variable it only asserts.
#[tokio::test]
async fn complete_p05_contract_capture_and_true_legacy_history_stay_readable() {
    let dir = tempfile::tempdir().unwrap();
    let capture_dir = std::env::var_os("ARCHEAXIS_P05_CAPTURE").map(PathBuf::from);
    let capture = |label: &str, body: &Value| {
        if let Some(directory) = &capture_dir {
            std::fs::create_dir_all(directory).unwrap();
            std::fs::write(
                directory.join(format!("{label}.json")),
                format!("{}\n", serde_json::to_string_pretty(body).unwrap()),
            )
            .unwrap();
        }
    };
    let ex = open(dir.path(), &script(false)).await;
    let router = archeaxis_api::runtime::router(ex.clone());
    let s = scope(&ex).await;
    let target = |id: &str| {
        json!({
            "workspace_id": s["workspace_id"],
            "restore_epoch": s["restore_epoch"],
            "request_id": id,
        })
    };

    // 1. Grant create (201) -> search (200) -> read -> list -> materialize -> cancel -> revoke.
    let issued = grant(
        &router,
        &ex,
        "spaced repetition",
        &["community"],
        1,
        None,
        PURPOSE,
        300,
    )
    .await;
    let grant_one = issued["grant_id"].as_str().unwrap().to_string();
    assert_eq!(issued["schema"], "archeaxis.public-research-egress-grant/v1");
    assert_eq!(issued["state"], "granted", "{issued}");
    assert_eq!(issued["purpose"], PURPOSE, "{issued}");
    assert!(issued["request_id"].is_null(), "{issued}");
    capture("grant_issued", &issued);

    let body = search_body(
        &s,
        "p05_capture",
        "spaced repetition",
        &["community"],
        1,
        PURPOSE,
        &grant_one,
    );
    let (status, receipt) = call(&router, SEARCH, body, "human").await;
    assert_eq!(status, 200, "{receipt}");
    assert_eq!(receipt["state"], "complete", "{receipt}");
    assert_eq!(receipt["knowledge_admission"], "not_executed", "{receipt}");
    assert_eq!(calls(dir.path()).as_deref(), Some("1"));
    let channel = receipt["channels"][0].clone();
    assert_eq!(channel["family"], "community", "{channel}");
    assert_eq!(
        channel["raw_representation"], "http_entity_body_bytes",
        "{channel}"
    );
    assert!(channel["raw_source"]["sha256"].is_string(), "{channel}");
    let hit_id = channel["hits"][0]["id"].as_str().unwrap().to_string();
    let raw = channel["raw_source"].clone();
    capture("search_complete", &receipt);

    let (status, read_back) = read(&ex, &router, &s, "p05_capture").await;
    assert_eq!((status, read_back), (200, receipt.clone()));
    capture("read_complete", &receipt);

    let journal_body = json!({
        "workspace_id": s["workspace_id"],
        "restore_epoch": s["restore_epoch"],
    });
    let (status, journal) = call(
        &router,
        "/api/v1/research/public/list",
        journal_body.clone(),
        "human",
    )
    .await;
    assert_eq!(status, 200, "{journal}");
    assert_eq!(
        journal["receipts"].as_array().unwrap().last(),
        Some(&receipt),
        "{journal}"
    );
    capture("list_after_search", &journal);

    let (status, selection) = call(
        &router,
        "/api/v1/research/public/materialize",
        json!({
            "workspace_id": s["workspace_id"],
            "restore_epoch": s["restore_epoch"],
            "request_id": "p05_capture",
            "family": "community",
            "hit_id": hit_id.clone(),
        }),
        "human",
    )
    .await;
    assert_eq!(status, 200, "{selection}");
    assert_eq!(
        selection["schema"], "archeaxis.public-research-selection/v1",
        "{selection}"
    );
    assert_eq!(selection["raw_reference"], raw, "{selection}");
    assert_eq!(selection["knowledge_admission"], "not_executed");
    capture("materialize_complete", &selection);

    let (status, cancelled) = call(
        &router,
        "/api/v1/research/public/cancel",
        target("p05_capture"),
        "human",
    )
    .await;
    assert_eq!(status, 200, "{cancelled}");
    assert_eq!(cancelled["cancel_requested"], false, "{cancelled}");
    assert_eq!(cancelled["execution_state"], "unknown", "{cancelled}");
    assert_eq!(cancelled["provider_stop_state"], "unknown", "{cancelled}");
    capture("cancel_terminal", &cancelled);

    let (status, revoked) = call(&router, REVOKE, json!({"grant_id": grant_one}), "human").await;
    assert_eq!(status, 200, "{revoked}");
    assert_eq!(revoked["state"], "revoked", "{revoked}");
    assert_eq!(revoked["request_id"], "p05_capture", "{revoked}");
    assert!(
        revoked["consumed_at"].as_u64().is_some(),
        "consumed grant records consumed_at: {revoked}"
    );
    capture("grant_revoked", &revoked);

    // 2. Real HTTP refusals: revoked grant (403), missing egress (403), invalid purpose (422),
    //    unknown revoke id (404). Every refusal is {reason_code, knowledge_admission} and starts
    //    no worker.
    let (status, refusal) = call(
        &router,
        SEARCH,
        search_body(
            &s,
            "p05_after_revoke",
            "spaced repetition",
            &["community"],
            1,
            PURPOSE,
            &grant_one,
        ),
        "human",
    )
    .await;
    assert_eq!(status, 403, "{refusal}");
    assert_eq!(refusal["reason_code"], "public_query_egress_revoked");
    assert_eq!(refusal["knowledge_admission"], "not_executed");
    capture("refusal_revoked", &refusal);

    let legacy_new = json!({
        "request_id": "p05_legacy_new",
        "workspace_id": s["workspace_id"],
        "restore_epoch": s["restore_epoch"],
        "query": "spaced repetition",
        "families": ["community"],
        "limit": 1,
    });
    let (status, refusal) = call(&router, SEARCH, legacy_new, "human").await;
    assert_eq!(status, 403, "{refusal}");
    assert_eq!(refusal["reason_code"], "public_query_egress_required");
    assert_eq!(refusal["knowledge_admission"], "not_executed");
    capture("refusal_egress_required", &refusal);

    let (status, refusal) = call(
        &router,
        GRANTS,
        json!({
            "workspace_id": s["workspace_id"],
            "restore_epoch": s["restore_epoch"],
            "query": "spaced repetition",
            "families": ["community"],
            "limit": 1,
            "purpose": " bad",
            "destination": "public_research",
            "ttl_seconds": 300,
        }),
        "human",
    )
    .await;
    assert_eq!(status, 422, "{refusal}");
    assert_eq!(refusal["reason_code"], "public_egress_purpose_invalid");
    assert_eq!(refusal["knowledge_admission"], "not_executed");
    capture("refusal_grant_invalid_purpose", &refusal);

    let (status, refusal) = call(
        &router,
        REVOKE,
        json!({"grant_id": format!("eg_{}", "0".repeat(32))}),
        "human",
    )
    .await;
    assert_eq!(status, 404, "{refusal}");
    assert_eq!(refusal["reason_code"], "public_query_egress_unknown");
    assert_eq!(refusal["knowledge_admission"], "not_executed");
    capture("refusal_revoke_unknown", &refusal);

    // 3. Rewrite the completed row into a true pre-R6 legacy row: the stored request_json has no
    //    purpose/egress_grant at all, while the receipt keeps the unchanged v1 receipt shape.
    let legacy_request = archeaxis_domain::public_research::Request {
        request_id: "legacy_complete".into(),
        workspace_id: s["workspace_id"].as_str().unwrap().into(),
        restore_epoch: s["restore_epoch"].as_str().unwrap().into(),
        query: "spaced repetition".into(),
        families: vec!["community".into()],
        limit: 1,
        community_site: None,
        purpose: None,
        egress_grant: None,
    };
    let legacy_json = serde_json::to_string(&legacy_request).unwrap();
    assert!(!legacy_json.contains("purpose"), "{legacy_json}");
    assert!(!legacy_json.contains("egress_grant"), "{legacy_json}");
    ex.store()
        .submit_wait(move |conn| {
            conn.execute(
                "UPDATE public_research_runs SET request_id='legacy_complete', request_json=?1, \
                 receipt_json=json_set(receipt_json,'$.request_id','legacy_complete') \
                 WHERE request_id='p05_capture'",
                rusqlite::params![legacy_json],
            )
            .map(|_| ())
        })
        .await
        .unwrap()
        .unwrap();

    let (status, legacy_read) = read(&ex, &router, &s, "legacy_complete").await;
    assert_eq!(status, 200, "{legacy_read}");
    assert_eq!(legacy_read["request_id"], "legacy_complete");
    assert_eq!(legacy_read["state"], "complete", "{legacy_read}");
    assert_eq!(
        legacy_read["channels"], receipt["channels"],
        "legacy receipt keeps the frozen channels: {legacy_read}"
    );
    capture("legacy_read", &legacy_read);

    let (status, legacy_journal) = call(
        &router,
        "/api/v1/research/public/list",
        journal_body.clone(),
        "human",
    )
    .await;
    assert_eq!(status, 200, "{legacy_journal}");
    assert!(
        legacy_journal["receipts"]
            .as_array()
            .unwrap()
            .contains(&legacy_read),
        "a legacy request_json without egress fields stays listed: {legacy_journal}"
    );
    capture("legacy_list", &legacy_journal);

    let (status, legacy_selection) = call(
        &router,
        "/api/v1/research/public/materialize",
        json!({
            "workspace_id": s["workspace_id"],
            "restore_epoch": s["restore_epoch"],
            "request_id": "legacy_complete",
            "family": "community",
            "hit_id": hit_id.clone(),
        }),
        "human",
    )
    .await;
    assert_eq!(status, 200, "{legacy_selection}");
    assert_eq!(
        legacy_selection["schema"], "archeaxis.public-research-selection/v1",
        "{legacy_selection}"
    );
    assert_eq!(legacy_selection["request_id"], "legacy_complete");
    assert_eq!(legacy_selection["raw_reference"], raw);
    capture("legacy_materialize", &legacy_selection);

    // Exact legacy-shape replay is a historical read: 200 stored receipt, no grant, no worker,
    // no new network. (The Tauri bridge refuses this same body in preflight; see core_bridge tests.)
    let legacy_replay = json!({
        "request_id": "legacy_complete",
        "workspace_id": s["workspace_id"],
        "restore_epoch": s["restore_epoch"],
        "query": "spaced repetition",
        "families": ["community"],
        "limit": 1,
    });
    let (status, replayed) = call(&router, SEARCH, legacy_replay, "human").await;
    assert_eq!(status, 200, "{replayed}");
    assert_eq!(replayed, legacy_read);
    assert_eq!(calls(dir.path()).as_deref(), Some("1"));
    capture("legacy_replay", &replayed);

    // 4. Unreadable capability settings: a NEW authorized search is 503 and never starts a worker,
    //    while the old receipt stays readable/listable/materializable (old history does not depend
    //    on the capability settings table).
    let issued_two = grant(
        &router,
        &ex,
        "spaced repetition",
        &["community"],
        1,
        None,
        PURPOSE,
        300,
    )
    .await;
    let grant_two = issued_two["grant_id"].as_str().unwrap().to_string();
    ex.store()
        .submit_wait(|conn| {
            conn.execute(
                "ALTER TABLE capability_settings RENAME TO capability_settings_unavailable",
                [],
            )
        })
        .await
        .unwrap()
        .unwrap();

    let (status, read_again) = read(&ex, &router, &s, "legacy_complete").await;
    assert_eq!(
        (status, &read_again),
        (200, &legacy_read),
        "old read must not depend on capability settings"
    );
    let (status, list_again) = call(
        &router,
        "/api/v1/research/public/list",
        journal_body.clone(),
        "human",
    )
    .await;
    assert_eq!(status, 200, "{list_again}");
    assert!(list_again["receipts"]
        .as_array()
        .unwrap()
        .contains(&legacy_read));
    let (status, materialize_again) = call(
        &router,
        "/api/v1/research/public/materialize",
        json!({
            "workspace_id": s["workspace_id"],
            "restore_epoch": s["restore_epoch"],
            "request_id": "legacy_complete",
            "family": "community",
            "hit_id": hit_id,
        }),
        "human",
    )
    .await;
    assert_eq!(status, 200, "{materialize_again}");
    assert_eq!(materialize_again["schema"], "archeaxis.public-research-selection/v1");

    let (status, refusal) = call(
        &router,
        SEARCH,
        search_body(
            &s,
            "p05_settings_probe",
            "spaced repetition",
            &["community"],
            1,
            PURPOSE,
            &grant_two,
        ),
        "human",
    )
    .await;
    assert_eq!(status, 503, "{refusal}");
    assert_eq!(
        refusal["reason_code"], "public_query_result_unknown_retain_request",
        "{refusal}"
    );
    assert_eq!(refusal["knowledge_admission"], "not_executed");
    assert_eq!(
        calls(dir.path()).as_deref(),
        Some("1"),
        "an unreadable capability setting must not start the public worker"
    );
    assert_eq!(
        count(
            &ex,
            "SELECT count(*) FROM public_research_runs WHERE request_id='p05_settings_probe' AND state='pending'"
        )
        .await,
        1,
        "the admitted run must be retained pending/unknown, not fabricated terminal"
    );
    capture("refusal_settings_503", &refusal);

    ex.store()
        .submit_wait(|conn| {
            conn.execute(
                "ALTER TABLE capability_settings_unavailable RENAME TO capability_settings",
                [],
            )
        })
        .await
        .unwrap()
        .unwrap();
    assert_eq!(
        count(&ex, "SELECT count(*) FROM knowledge").await,
        0,
        "old history and materialized citations never admit knowledge"
    );
}

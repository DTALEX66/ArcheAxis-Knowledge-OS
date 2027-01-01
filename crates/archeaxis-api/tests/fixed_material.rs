//! Public router, temporary SQLite/CAS, no model or external network.
use archeaxis_domain::{
    document,
    source::{self, ImportOutcome},
};
use axum::{Router, body::Body, http::Request};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tower::ServiceExt;

async fn call(app: &Router, verb: &str, path: &str, body: Value, expected: u16) -> Value {
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .method(verb)
                .uri(format!("/api/v1/{path}"))
                .header("content-type", "application/json")
                .header("x-archeaxis-actor", "human")
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status().as_u16();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(status, expected, "{}", String::from_utf8_lossy(&bytes));
    serde_json::from_slice(&bytes).unwrap_or(Value::Null)
}

fn import(conn: &mut rusqlite::Connection, domain: &str, quote: &str) -> Value {
    let raw = format!("https://{domain}/source\n{quote}");
    let ImportOutcome::Imported { source_id, sha256 } =
        source::import_source(conn, raw.as_bytes(), &format!("{domain}.md"), None).unwrap()
    else {
        panic!("duplicate")
    };
    json!({"source_id":source_id,"source_revision":sha256,"origin":domain,"quote":quote})
}

async fn locate(app: &Router, mut pin: Value, code: u16) -> Value {
    let start = format!("https://{}/source\n", pin["origin"].as_str().unwrap()).len();
    let text = pin["quote"].as_str().unwrap();
    let path = format!("sources/{}/anchors", pin["source_id"].as_str().unwrap());
    let input = json!({"revision":pin["source_revision"],"checksum":format!("{:x}",Sha256::digest(text.as_bytes())),
        "position":json!({"type":"text","start":start,"end":start+text.len(),"page":999}).to_string()});
    let result = call(app, "POST", &path, input, code).await;
    pin["anchor_id"] = result["anchor_id"].clone();
    pin
}

#[tokio::test]
async fn review_unit_boundaries_allow_numbers_and_chinese_prose() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("units.sqlite");
    let db = path.to_str().unwrap();
    let mut conn = archeaxis_store_sqlite::init_workspace(db).unwrap();
    let cases = [
        ("毛重", "克", "毛重 41 千克", 422),
        ("毛重", "克", "毛重 41 毫克", 422),
        ("毛重", "克", "毛重 41 克每升", 422),
        ("毛重", "克", "毛重 41 克 每升", 422),
        ("面积", "m", "面积 10 m2", 422),
        ("面积", "米", "面积 10 平方米", 422),
        ("毛重", "克", "毛重 41 克", 200),
        ("毛重", "克", "毛重 1000克", 200),
        ("毛重", "克", "毛重单位为克", 200),
        ("长度", "m", "长度 10 m measured", 200),
        ("长度", "米", "长度约10米左右", 200),
        ("面积", "m2", "面积 10 m2 复测", 200),
        ("毛重", "千克", "毛重 41 千克复测", 200),
    ];
    let mut pins = Vec::new();
    for (_, _, quote, _) in cases {
        let source = import(&mut conn, "survey.example", quote);
        let doc = document::create_optional(
            &mut conn,
            source["source_id"].as_str(),
            source["source_revision"].as_str(),
            "Survey",
            json!({"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":quote}]}]}),
        ).unwrap();
        pins.push((source, doc));
    }
    drop(conn);
    let app = archeaxis_api::app(db).unwrap();
    let owner = call(&app, "GET", "reading-place", Value::Null, 200).await;
    for ((source, doc), (subject, unit, _, expected)) in pins.into_iter().zip(cases) {
        let target = locate(&app, source, 201).await;
        let input = json!({"workspace_id":owner["workspace_id"],"restore_epoch":owner["restore_epoch"],
            "expected_revision":0,"document_id":doc["document_id"],"version":1,
            "content_sha256":doc["content_sha256"],"issue_id":"survey","subject":subject,
            "unit":unit,"target":target,"evidence":[],"action":"pending"});
        let reply = call(&app, "POST", "material-reviews/record", input, expected).await;
        if expected == 422 {
            assert_eq!(reply["error"], "unrelated_evidence");
        } else {
            assert_eq!(reply["status"], "pending");
        }
    }
}

#[tokio::test]
async fn fixed_review_requires_located_independent_sources_and_explicit_transitions() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("fixed.sqlite");
    let db = path.to_str().unwrap();
    let mut conn = archeaxis_store_sqlite::init_workspace(db).unwrap();
    let source = import(&mut conn, "plant.example", "Pump pressure 10 kPa.");
    let a = import(
        &mut conn,
        "lab.example",
        "Pump pressure measured at 10 kPa.",
    );
    let b = import(&mut conn, "gauge.example", "Pump pressure nominal 10 kPa.");
    let mirror = import(
        &mut conn,
        "mirror.lab.example",
        "Pump pressure about 10 kPa.",
    );
    let rate = import(&mut conn, "rate.example", "Pump pressure change 10 kPa/s.");
    let spaced_rate = import(
        &mut conn,
        "spaced.example",
        "Pump pressure change 10 kPa / s.",
    );
    let inverse = import(&mut conn, "inverse.example", "Pump pressure inverse kPa⁻¹.");
    let ratio = import(&mut conn, "ratio.example", "Pump pressure ratio Pa ／ kPa.");
    let power = import(&mut conn, "power.example", "Pump pressure variance kPa^2.");
    let blank = import(&mut conn, "blank.example", "\u{200b}\u{2060}");
    let doc=document::create_optional(&mut conn,source["source_id"].as_str(),source["source_revision"].as_str(),
        "Pump",json!({"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":source["quote"]}]}]})).unwrap();
    drop(conn);
    let app = archeaxis_api::app(db).unwrap();
    locate(&app, blank, 400).await;
    let target = locate(&app, source, 201).await;
    let a = locate(&app, a, 201).await;
    let b = locate(&app, b, 201).await;
    let mirror = locate(&app, mirror, 201).await;
    let rate = locate(&app, rate, 201).await;
    let spaced_rate = locate(&app, spaced_rate, 201).await;
    let inverse = locate(&app, inverse, 201).await;
    let ratio = locate(&app, ratio, 201).await;
    let power = locate(&app, power, 201).await;
    let before = call(&app, "GET", "reading-place", Value::Null, 200).await;
    assert_eq!(before["status"], "no_place");
    let save = json!({"workspace_id":before["workspace_id"],"restore_epoch":before["restore_epoch"],
        "expected_revision":0,"place":{"kind":"source","source_id":target["source_id"],
        "source_revision":target["source_revision"],"anchor_id":target["anchor_id"]}});
    let saved = call(&app, "PUT", "reading-place", save.clone(), 200).await;
    assert_eq!(saved["status"], "resumable");
    assert!(saved["locator"].get("page").is_none());
    call(&app, "PUT", "reading-place", save, 409).await;
    let key = json!({"document_id":doc["document_id"],"version":1,"issue_id":"pressure"});
    let read = "material-reviews/read";
    let write = "material-reviews/record";
    let initial = call(&app, "POST", read, key.clone(), 200).await;
    assert_eq!(initial["status"], "unreviewed");
    let input = |rev: u64, action: &str, items: Value| {
        json!({"workspace_id":initial["workspace_id"],
        "restore_epoch":initial["restore_epoch"],"expected_revision":rev,"document_id":doc["document_id"],
        "version":1,"content_sha256":doc["content_sha256"],"issue_id":"pressure","subject":"Pump pressure",
        "unit":"kPa","target":target,"evidence":items,"action":action})
    };
    let pending = call(&app, "POST", write, input(0, "pending", json!([])), 200).await;
    for invalid in [&target, &a, &mirror, &rate] {
        call(
            &app,
            "POST",
            write,
            input(1, "checked", json!([a, invalid])),
            422,
        )
        .await;
    }
    for invalid in [&spaced_rate, &inverse, &ratio, &power] {
        let error = call(
            &app,
            "POST",
            write,
            input(1, "checked", json!([a, invalid])),
            422,
        )
        .await;
        assert_eq!(error["error"], "unrelated_evidence");
    }
    let pair = json!([a, b]);
    call(
        &app,
        "POST",
        write,
        input(1, "confirmed", pair.clone()),
        422,
    )
    .await;
    assert_eq!(call(&app, "POST", read, key.clone(), 200).await, pending);
    let checked = call(&app, "POST", write, input(1, "checked", pair.clone()), 200).await;
    assert_eq!(checked["confirmed_for_course"], false);
    let confirmed = call(&app, "POST", write, input(2, "confirmed", pair), 200).await;
    assert_eq!(confirmed["confirmed_for_course"], true);
    assert!(confirmed["locations"][0]["position"].get("page").is_none());
    assert_eq!(call(&app, "POST", read, key.clone(), 200).await, confirmed);
    assert_eq!(
        call(&app, "GET", "reading-place", Value::Null, 200).await,
        saved
    );
    drop(app);

    // Every route below must stop before a provider. An absent local profile
    // distinguishes "passed material admission" from "called a model".
    let executor = archeaxis_application::executor::Executor::open_routes(
        &path,
        &dir.path().join("staging"),
        &dir.path().join("unused-python"),
        &dir.path().join("unused-worker"),
        &[],
    )
    .await
    .unwrap();
    let app = archeaxis_api::runtime::router(executor.clone());
    let material = json!({"document_id":doc["document_id"],"version":1,
        "content_sha256":doc["content_sha256"]});
    let profile = json!({"workspace_id":initial["workspace_id"],"restore_epoch":initial["restore_epoch"],
        "revision":0,"profile_id":"none"});
    let pin = json!({"issue_id":"pressure","revision":3});
    let routes = [
        "courses/openmaic/outlines/generate",
        "courses/openmaic/outlines/generate-interactive",
        "courses/openmaic/scenes/generate",
    ];
    let draft = |index: usize| {
        let mut body = json!({"create_request_id":"material_test","source":material,
            "local_profile":profile,"model":null});
        if index == 2 {
            body["outline_document_id"] = json!("doc_ghost");
            body["outline_index"] = json!(0);
        } else {
            body["source_text"] = doc["text_projection"].clone();
            body["requirement"] = json!("Explain pressure");
        }
        body
    };
    for (i, route) in routes.iter().enumerate() {
        let mut body = draft(i);
        // Explicitly unreviewed legacy request still reaches model selection.
        assert_eq!(
            call(&app, "POST", route, body.clone(), 422).await["stage"],
            "model_selection"
        );
        body["require_confirmed_review"] = json!(true);
        reject_generation(&app, route, &body).await;
        for bad in [
            Value::Null,
            json!({"issue_id":"pressure","revision":2}),
            json!({"issue_id":"other","revision":3}),
        ] {
            body["confirmed_review"] = bad;
            reject_generation(&app, route, &body).await;
        }
        body["confirmed_review"] = pin.clone();
        assert_eq!(
            call(&app, "POST", route, body.clone(), 422).await["stage"],
            "model_selection"
        );
        body["source"]["content_sha256"] = json!("0".repeat(64));
        reject_generation(&app, route, &body).await;
    }
    // An explicitly saved but unbound course configuration cannot use the legacy default.
    executor
        .store()
        .submit_wait(|conn| {
            let initial = archeaxis_domain::model_configuration::read(conn).unwrap();
            archeaxis_domain::model_configuration::put(conn, initial.revision, initial).unwrap();
        })
        .await
        .unwrap();
    let mut unbound = draft(0);
    unbound.as_object_mut().unwrap().remove("local_profile");
    let refused = call(&app, "POST", routes[0], unbound, 422).await;
    assert_eq!(refused["stage"], "model_selection");

    let mut revoked = confirmed["record"]["decision"].clone();
    revoked["action"] = json!("pending");
    revoked["expected_revision"] = json!(3);
    let pending = call(&app, "POST", write, revoked, 200).await;
    for (i, route) in routes.iter().enumerate() {
        let mut body = draft(i);
        // Older clients that send a credential without a marker must still
        // have that credential verified. A false marker cannot suppress it.
        body["confirmed_review"] = pin.clone();
        reject_generation(&app, route, &body).await;
        body["require_confirmed_review"] = json!(false);
        reject_generation(&app, route, &body).await;
        body["require_confirmed_review"] = json!(true);
        reject_generation(&app, route, &body).await;
    }
    assert_eq!(call(&app, "POST", read, key, 200).await, pending);
    let count: i64 = executor
        .store()
        .submit_wait(|conn| {
            conn.query_row("SELECT count(*) FROM documents", [], |row| row.get(0))
                .unwrap()
        })
        .await
        .unwrap();
    assert_eq!(count, 1);
}

async fn reject_generation(app: &Router, route: &str, body: &Value) {
    let refused = call(app, "POST", route, body.clone(), 409).await;
    assert_eq!(refused["code"], "MATERIAL_REVIEW_REQUIRED");
    assert_eq!(refused["stage"], "material_selection");
    assert_eq!(refused["worker_invoked"], false);
    assert_eq!(refused["model_invoked"], false);
    assert_eq!(refused["retryable"], false);
}

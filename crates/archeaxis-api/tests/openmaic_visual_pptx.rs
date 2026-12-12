//! Domain and real HTTP boundaries. The worker-result fixture in this suite is synthetic.
use archeaxis_application::executor::Executor;
use archeaxis_domain::{document, openmaic_pptx as pptx, portable_document, source};
use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use base64::Engine;
use http_body_util::BodyExt;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::path::Path;
use tower::ServiceExt;

const ROUTE: &str = "/api/v1/courses/openmaic/pptx-visual-import";
const ORIGINAL: &[u8] = b"PK\x03\x04fixed visual fixture bytes";
const IMAGE_PROFILE: &str = "embedded-images/v1";
const CHART_PROFILE: &str = "embedded-images-and-charts/v1";
const MEDIA_PROFILE: &str = "embedded-media-and-charts/v1";
const PNG: &str =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5rkAAAAASUVORK5CYII=";

fn source(conn: &mut rusqlite::Connection, name: &str, data: &[u8]) -> pptx::SourcePin {
    use source::ImportOutcome;
    match source::import_source(conn, data, name, None).unwrap() {
        ImportOutcome::Imported { source_id, sha256 }
        | ImportOutcome::Duplicate { source_id, sha256 } => pptx::SourcePin { source_id, sha256 },
    }
}

fn work() -> (tempfile::TempDir, rusqlite::Connection) {
    let dir = tempfile::tempdir().unwrap();
    let conn = archeaxis_store_sqlite::init_workspace(
        dir.path().join("workspace.sqlite").to_str().unwrap(),
    )
    .unwrap();
    (dir, conn)
}

async fn router(dir: &tempfile::TempDir) -> axum::Router {
    let executor = Executor::open_routes(
        &dir.path().join("workspace.sqlite"),
        &dir.path().join("staging"),
        Path::new("unused-python"),
        &dir.path().join("unused-worker"),
        &[],
    )
    .await
    .unwrap();
    archeaxis_api::runtime::router(executor)
}

async fn call(
    app: &axum::Router,
    method: &str,
    path: &str,
    actor: &str,
    body: Value,
) -> (StatusCode, Value) {
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .method(method)
                .uri(path)
                .header("x-archeaxis-actor", actor)
                .header("content-type", "application/json")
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

fn visual_result(pin: &pptx::SourcePin) -> Value {
    json!({"schema":pptx::PROJECTION_SCHEMA,"status":"CANDIDATE","request_id":"visual_pptx_test",
      "source_sha256":pin.sha256,"importer_version":pptx::IMPORTER_VERSION,"importer_sha256":pptx::IMPORTER_SHA256,
      "slides":[{"order":1,"viewport_width":960,"viewport_height":720,"elements":[
        {"kind":"text","id":"slide_1_text_1","x":48,"y":28.83,"width":864,"height":120,"rotate":0,"text":"课程正文"}]},
        {"order":2,"viewport_width":960,"viewport_height":720,"elements":[
        {"kind":"table","id":"slide_2_table_1","x":96,"y":96,"width":384,"height":144,"rotate":0,
          "rows":[["A","B"],["1","2"]]}]}],"losses":[{"code":"table_formatting_omitted","slide_order":2,"kind":"table"}]})
}

fn body(pin: &pptx::SourcePin) -> Value {
    json!({"create_request_id":"visual_pptx_test","source":pin})
}

#[tokio::test]
async fn validates_the_projection_before_atomic_persistence_and_replays_exact_cas_after_restart() {
    let (dir, mut conn) = work();
    let pin = source(&mut conn, "固定课程.pptx", ORIGINAL);
    let mut malformed = visual_result(&pin);
    malformed["slides"][1]["elements"][0]["rows"][1] = json!(["1"]);
    let prepare = |conn: &rusqlite::Connection| match pptx::prepare(
        conn,
        serde_json::from_value(body(&pin)).unwrap(),
    )
    .unwrap()
    {
        pptx::Preparation::Pending(pending) => pending,
        pptx::Preparation::Existing(_) => panic!("fixture commit should be first"),
    };
    let pending = prepare(&conn);
    assert!(pptx::commit(&mut conn, pending, malformed).is_err());
    let without_projection: i64 = conn
        .query_row("SELECT COUNT(*) FROM sources", [], |row| row.get(0))
        .unwrap();
    assert_eq!(without_projection, 1);
    let mut pending = prepare(&conn);
    let (worker_request, exact_input) = pending.take_input();
    assert_eq!(
        worker_request,
        json!({"schema":pptx::INPUT_SCHEMA,"request_id":"visual_pptx_test","source_sha256":pin.sha256})
    );
    assert_eq!(exact_input, ORIGINAL);
    let written = pptx::commit(&mut conn, pending, visual_result(&pin)).unwrap();
    assert_eq!(written["document"]["title"], "视觉 PPTX 课堂 · 固定课程");
    assert_eq!(written["document"]["source_id"], pin.source_id);
    assert_eq!(written["document"]["source_revision"], pin.sha256);
    assert_eq!(written["worker_invoked"], true);
    let projection = &written["projection"];
    assert_ne!(projection["source_id"], pin.source_id);
    assert!(
        written["document"]["text_projection"]
            .as_str()
            .unwrap()
            .contains("A\tB\n1\t2")
    );
    let other = source(&mut conn, "另一个.pptx", b"PK\x03\x04other");
    drop(conn);

    let app = router(&dir).await;
    let (status, reopened) = call(&app, "POST", ROUTE, "human", body(&pin)).await;
    assert_eq!(status, StatusCode::OK, "{reopened}");
    assert_eq!(reopened["worker_invoked"], false);
    assert_eq!(reopened["document"], written["document"]);
    assert_eq!(reopened["projection"], *projection);
    assert_eq!(
        call(&app, "POST", ROUTE, "human", body(&other)).await.0,
        StatusCode::CONFLICT
    );
    for (selected, mime) in [
        (
            json!(pin),
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        ),
        (projection.clone(), "application/json"),
    ] {
        let path = format!(
            "/api/v1/sources/{}/original",
            selected["source_id"].as_str().unwrap()
        );
        let (status, original) = call(&app, "GET", &path, "human", Value::Null).await;
        assert_eq!(status, StatusCode::OK, "{original}");
        assert_eq!(original["sha256"], selected["sha256"]);
        assert_eq!(original["media_type"], mime);
        let raw = base64::engine::general_purpose::STANDARD
            .decode(original["content_base64"].as_str().unwrap())
            .unwrap();
        if mime == "application/json" {
            let decoded: Value = serde_json::from_slice(&raw).unwrap();
            assert_eq!(
                decoded["slides"][1]["elements"][0]["rows"],
                json!([["A", "B"], ["1", "2"]])
            );
            assert_eq!(decoded["slides"][1]["elements"][0]["x"], 96.0);
        } else {
            assert_eq!(raw, ORIGINAL);
        }
    }
}

#[tokio::test]
async fn refuses_machine_call_untrusted_input_and_disabled_worker() {
    let (dir, mut conn) = work();
    let pin = source(&mut conn, "fixed.pptx", ORIGINAL);
    let bad = source(&mut conn, "broken.pptx", b"not a package");
    drop(conn);
    let app = router(&dir).await;
    assert_eq!(
        call(&app, "POST", ROUTE, "machine", body(&pin)).await.0,
        StatusCode::FORBIDDEN
    );
    let mut injected = body(&pin);
    injected["path"] = json!("example.pptx");
    assert_eq!(
        call(&app, "POST", ROUTE, "human", injected).await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        call(&app, "POST", ROUTE, "human", body(&bad)).await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        call(&app, "POST", ROUTE, "human", body(&pin)).await.0,
        StatusCode::SERVICE_UNAVAILABLE
    );
}

fn create_visual(conn: &mut rusqlite::Connection, original: &[u8]) -> Value {
    let pin = source(conn, "portable.pptx", original);
    let identity = json!(["archeaxis.visual-pptx-course/v1", pin.source_id, pin.sha256]);
    let request_id = format!(
        "visual_pptx_course_{:x}",
        Sha256::digest(identity.to_string())
    );
    let request = json!({"create_request_id":request_id,"source":pin});
    let pptx::Preparation::Pending(pending) =
        pptx::prepare(conn, serde_json::from_value(request).unwrap()).unwrap()
    else {
        panic!("first visual import was already present");
    };
    let mut projection = visual_result(&pin);
    projection["request_id"] = json!(request_id);
    projection["slides"][0]["elements"][0]["id"] = json!("s1-e1");
    projection["slides"][1]["elements"][0]["id"] = json!("s2-e1");
    projection["losses"][0]["code"] = json!("formatting_and_notes_not_projected");
    pptx::commit(conn, pending, projection).unwrap()["document"].clone()
}

fn with_image(pin: &pptx::SourcePin, image: &[u8]) -> (Value, Value) {
    let identity = json!([
        "archeaxis.visual-pptx-course/v1",
        IMAGE_PROFILE,
        pin.source_id,
        pin.sha256
    ]);
    let request_id = format!(
        "visual_pptx_course_{:x}",
        Sha256::digest(identity.to_string())
    );
    let digest = format!("{:x}", Sha256::digest(image));
    let source = json!({"create_request_id":request_id,"source":pin,"profile":IMAGE_PROFILE});
    let mut frame = visual_result(pin);
    frame["request_id"] = json!(request_id);
    frame["profile"] = json!(IMAGE_PROFILE);
    frame["images"] = json!([{"sha256":digest,"media_type":"image/png","content_base64":base64::engine::general_purpose::STANDARD.encode(image)}]);
    frame["slides"][0]["elements"].as_array_mut().unwrap().push(json!({
        "kind":"image","id":"s1-e2","x":50,"y":90,"width":400,"height":300,"rotate":5,
        "sha256":digest,"flip_h":true,"flip_v":false,"crop":{"left":25,"top":0,"right":90,"bottom":100}
    }));
    (source, frame)
}

#[test]
fn image_profile_projects_immutable_assets_and_rebinds_a_portable_copy() {
    const ATTR: &str = "archeaxis_visual_pptx_course";
    let png = base64::engine::general_purpose::STANDARD
        .decode(PNG)
        .unwrap();
    let (_a_dir, mut a) = work();
    let (_b_dir, mut b) = work();
    let legacy = create_visual(&mut a, ORIGINAL);
    let pin = source(&mut a, "portable.pptx", ORIGINAL);
    let (body, frame) = with_image(&pin, &png);
    let prepare = |conn: &rusqlite::Connection| {
        pptx::prepare(conn, serde_json::from_value(body.clone()).unwrap()).unwrap()
    };
    let pptx::Preparation::Pending(mut pending) = prepare(&a) else {
        panic!("new profile overlaps legacy identity");
    };
    assert_eq!(pending.take_input().0["profile"], IMAGE_PROFILE);
    let stored = pptx::commit(&mut a, pending, frame).unwrap();
    let doc = &stored["document"];
    let id = doc["document_id"].as_str().unwrap();
    assert_ne!(doc["document_id"], legacy["document_id"]);
    assert!(legacy["editor_json"]["attrs"][ATTR].get("images").is_none());
    let pptx::Preparation::Existing(replay) = prepare(&a) else {
        panic!("same image profile was queued again");
    };
    assert_eq!(replay["worker_invoked"], false);
    assert_eq!(replay["document"], *doc);
    let archive = portable_document::export(&a, id).unwrap();
    let image = &doc["editor_json"]["attrs"][ATTR]["images"][0];
    let projection_id = stored["projection"]["source_id"].as_str().unwrap();
    let projected = archive
        .objects
        .iter()
        .find(|object| object.source_id == projection_id)
        .unwrap();
    let decoded: Value = serde_json::from_slice(&projected.bytes).unwrap();
    assert_eq!(decoded["profile"], IMAGE_PROFILE);
    assert!(decoded.get("images").is_none());
    assert_eq!(
        decoded["slides"][0]["elements"][1]["sha256"],
        image["sha256"]
    );
    assert_eq!(decoded["slides"][0]["elements"][1]["crop"]["left"], 25.0);
    assert_eq!(archive.objects.len(), 3);

    let mut incomplete: portable_document::Package =
        serde_json::from_value(serde_json::to_value(&archive).unwrap()).unwrap();
    incomplete
        .objects
        .retain(|object| object.sha256 != image["sha256"]);
    assert!(portable_document::import(&mut b, incomplete, "image_missing").is_err());
    let preexisting = source(&mut b, "existing-local.png", &png);
    b.execute(
        "UPDATE sources SET source_id='src_local_png' WHERE source_id=?1",
        [&preexisting.source_id],
    )
    .unwrap();
    let byte_exact_projection = projected.bytes.clone();
    let restored = portable_document::import(&mut b, archive, "image_portable").unwrap();
    let restored_doc = &restored["document"];
    let new_image = &restored_doc["editor_json"]["attrs"][ATTR]["images"][0];
    assert_eq!(new_image["source_id"], "src_local_png");
    assert_eq!(new_image["media_type"], "image/png");
    assert_eq!(new_image["sha256"], image["sha256"]);
    let onward =
        portable_document::export(&b, restored_doc["document_id"].as_str().unwrap()).unwrap();
    assert_eq!(
        onward
            .objects
            .iter()
            .find(|object| object.source_id == "src_local_png")
            .unwrap()
            .bytes,
        png
    );
    assert_eq!(
        onward
            .objects
            .iter()
            .find(|object| object.source_id == projection_id)
            .unwrap()
            .bytes,
        byte_exact_projection
    );
}

#[test]
fn image_profile_rejects_invalid_transport_geometry_and_assets_before_writing() {
    let (_dir, mut conn) = work();
    let pin = source(&mut conn, "portable.pptx", ORIGINAL);
    let png = base64::engine::general_purpose::STANDARD
        .decode(PNG)
        .unwrap();
    let (body, frame) = with_image(&pin, &png);
    let prepare = |conn: &rusqlite::Connection| match pptx::prepare(
        conn,
        serde_json::from_value(body.clone()).unwrap(),
    )
    .unwrap()
    {
        pptx::Preparation::Pending(pending) => pending,
        pptx::Preparation::Existing(_) => panic!("bad worker results produced a document"),
    };
    let mut missing = frame.clone();
    missing["images"] = json!([]);
    let mut invalid_crop = frame.clone();
    invalid_crop["slides"][0]["elements"][1]["crop"]["right"] = json!(10);
    let mut duplicate = frame.clone();
    duplicate["images"] = json!([frame["images"][0], frame["images"][0]]);
    let mut mislabeled = frame.clone();
    mislabeled["images"][0]["media_type"] = json!("image/jpeg");
    let mut too_wide = png;
    too_wide[16..20].copy_from_slice(&4097u32.to_be_bytes());
    let (_, too_wide_frame) = with_image(&pin, &too_wide);
    for invalid in [missing, invalid_crop, duplicate, mislabeled, too_wide_frame] {
        let pending = prepare(&conn);
        assert!(pptx::commit(&mut conn, pending, invalid).is_err());
    }
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM sources", [], |row| row.get(0))
        .unwrap();
    assert_eq!(count, 1);
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM documents", [], |row| row.get(0))
        .unwrap();
    assert_eq!(count, 0);
}

#[test]
fn visual_package_rebinds_both_sources_and_preserves_first_producer_through_two_hops() {
    const ATTR: &str = "archeaxis_visual_pptx_course";
    let (_a_dir, mut a) = work();
    let (b_dir, mut b) = work();
    let (_c_dir, mut c) = work();
    let original = create_visual(&mut a, ORIGINAL);
    let original_id = original["document_id"].as_str().unwrap();
    let archive = portable_document::export(&a, original_id).unwrap();
    let encoded = serde_json::to_vec(&archive).unwrap();
    let attrs = &original["editor_json"]["attrs"][ATTR];
    assert_eq!(archive.objects.len(), 2);
    let x = |field: &str| attrs[field]["source_id"].as_str().unwrap();
    let projection = archive
        .objects
        .iter()
        .find(|object| object.source_id == x("projection"))
        .unwrap();
    let producer = json!({"source_id":x("source"),"document_id":original_id});

    let mut missing: portable_document::Package = serde_json::from_slice(&encoded).unwrap();
    missing
        .objects
        .retain(|object| object.source_id != x("projection"));
    assert!(portable_document::import(&mut c, missing, "missing_projection").is_err());
    let mut tampered: portable_document::Package = serde_json::from_slice(&encoded).unwrap();
    let object = tampered
        .objects
        .iter_mut()
        .find(|object| object.source_id == x("projection"))
        .unwrap();
    let mut frame: Value = serde_json::from_slice(&object.bytes).unwrap();
    frame["request_id"] = json!("another_visual_course");
    object.bytes = serde_json::to_vec(&frame).unwrap();
    object.sha256 = format!("{:x}", Sha256::digest(&object.bytes));
    let editor = &mut tampered.document["editor_json"];
    editor["attrs"][ATTR]["projection"]["sha256"] = json!(object.sha256);
    tampered.document["content_sha256"] =
        json!(format!("{:x}", Sha256::digest(editor.to_string())));
    assert!(portable_document::import(&mut c, tampered, "wrong_producer").is_err());
    for table in ["documents", "sources"] {
        let count: i64 = c
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(count, 0);
    }

    // Each target pre-existing digest may have a different legacy local source ID.
    source(&mut b, "portable-existing.pptx", ORIGINAL);
    source(&mut b, "portable-existing.json", &projection.bytes);
    for (field, id) in [
        ("source", "src_b_original"),
        ("projection", "src_b_projection"),
    ] {
        b.execute(
            "UPDATE sources SET source_id=?1 WHERE source_id=?2",
            [id, x(field)],
        )
        .unwrap();
    }
    let imported = portable_document::import(&mut b, archive, "visual_a_to_b").unwrap();
    let b_doc = &imported["document"];
    let b_id = b_doc["document_id"].as_str().unwrap();
    assert_ne!(b_id, original_id);
    assert_eq!(b_doc["source_id"], "src_b_original");
    let b_attr = &b_doc["editor_json"]["attrs"][ATTR];
    assert_eq!(b_attr["producer"], producer);
    assert_eq!(b_attr["source"]["source_id"], "src_b_original");
    assert_eq!(b_attr["projection"]["source_id"], "src_b_projection");
    drop(b);
    let mut b = archeaxis_store_sqlite::init_workspace(
        b_dir.path().join("workspace.sqlite").to_str().unwrap(),
    )
    .unwrap();
    assert_eq!(document::read(&b, b_id, Some(1)).unwrap(), *b_doc);
    assert_eq!(
        portable_document::import(
            &mut b,
            serde_json::from_slice(&encoded).unwrap(),
            "visual_a_to_b"
        )
        .unwrap(),
        imported
    );

    let onward = portable_document::export(&b, b_id).unwrap();
    let renewed: portable_document::Package = serde_json::from_slice(&encoded).unwrap();
    for object in renewed.objects {
        assert_eq!(
            onward
                .objects
                .iter()
                .find(|forward| forward.sha256 == object.sha256)
                .unwrap()
                .bytes,
            object.bytes
        );
    }
    let third = portable_document::import(&mut c, onward, "visual_b_to_c").unwrap();
    let c_doc = &third["document"];
    let c_id = c_doc["document_id"].as_str().unwrap();
    assert_ne!(c_id, b_id);
    assert_ne!(c_id, original_id);
    let c_attr = &c_doc["editor_json"]["attrs"][ATTR];
    assert_eq!(c_attr["producer"], producer);
    assert_eq!(c_attr["source"], attrs["source"]);
    assert_eq!(c_attr["projection"], attrs["projection"]);
    assert_eq!(c_doc["text_projection"], original["text_projection"]);
}

#[test]
fn maximum_visual_original_can_travel_with_its_projection_using_ordinary_package_route() {
    let mut bytes = vec![255; pptx::MAX_INPUT_BYTES];
    bytes[..4].copy_from_slice(b"PK\x03\x04");
    let (_a_dir, mut a) = work();
    let (_b_dir, mut b) = work();
    let document = create_visual(&mut a, &bytes);
    let archive = portable_document::export(&a, document["document_id"].as_str().unwrap()).unwrap();
    assert!(
        archive
            .objects
            .iter()
            .map(|object| object.bytes.len())
            .sum::<usize>()
            > portable_document::MAX_BYTES
    );
    let saved = portable_document::import(&mut b, archive, "max_visual_original").unwrap();
    assert_eq!(
        saved["document"]["source_revision"],
        document["source_revision"]
    );
}

fn chart_request(pin: &pptx::SourcePin, profile: &str) -> (Value, Value) {
    let identity = json!([
        "archeaxis.visual-pptx-course/v1",
        profile,
        pin.source_id,
        pin.sha256
    ]);
    let request_id = format!(
        "visual_pptx_course_{:x}",
        Sha256::digest(identity.to_string())
    );
    let source = json!({"create_request_id":request_id,"source":pin,"profile":profile});
    let mut frame = visual_result(pin);
    frame["request_id"] = json!(request_id);
    frame["profile"] = json!(profile);
    frame["images"] = json!([]);
    (source, frame)
}

fn chart_element() -> Value {
    json!({"kind":"chart","id":"s1-e2","x":48,"y":92,"width":600,"height":380,"rotate":0,
    "chart_type":"column","categories":["春季","夏季"],"series":[
        {"name":"系列甲","values":[1.5,-23]}, {"name":"系列乙","values":[1e12,0]}
    ]})
}

fn append_chart(frame: &mut Value, chart: Value) {
    frame["slides"][0]["elements"]
        .as_array_mut()
        .unwrap()
        .push(chart);
}

#[test]
fn chart_data_is_searchable_and_its_projection_survives_portable_and_cold_read() {
    const ATTR: &str = "archeaxis_visual_pptx_course";
    let (a_dir, mut a) = work();
    let (b_dir, mut b) = work();
    let pin = source(&mut a, "portable.pptx", ORIGINAL);
    let (body, mut frame) = chart_request(&pin, CHART_PROFILE);
    let png = base64::engine::general_purpose::STANDARD
        .decode(PNG)
        .unwrap();
    let (_, image_frame) = with_image(&pin, &png);
    frame["images"] = image_frame["images"].clone();
    let mut image = image_frame["slides"][0]["elements"][1].clone();
    image["id"] = json!("s2-e2");
    frame["slides"][1]["elements"]
        .as_array_mut()
        .unwrap()
        .push(image);
    append_chart(&mut frame, chart_element());
    let mut horizontal = chart_element();
    horizontal["id"] = json!("s1-e3");
    horizontal["chart_type"] = json!("bar");
    horizontal["categories"][0] = json!("𠮷".repeat(240));
    horizontal["series"][0]["values"][0] = json!(1.0e-100);
    append_chart(&mut frame, horizontal);
    let prepare = |conn: &rusqlite::Connection| {
        pptx::prepare(conn, serde_json::from_value(body.clone()).unwrap()).unwrap()
    };
    let pptx::Preparation::Pending(mut pending) = prepare(&a) else {
        panic!("first chart import already present");
    };
    assert_eq!(pending.take_input().0["profile"], CHART_PROFILE);
    let stored = pptx::commit(&mut a, pending, frame).unwrap();
    let doc = &stored["document"];
    let local = doc["document_id"].as_str().unwrap();
    let projected = doc["text_projection"].as_str().unwrap();
    assert!(projected.contains("类别\t系列甲\t系列乙"));
    assert!(projected.contains("春季\t1.5\t1000000000000"));
    assert!(projected.contains("夏季\t-23\t0"));
    let image_sha = doc["editor_json"]["attrs"][ATTR]["images"][0]["sha256"]
        .as_str()
        .unwrap();
    assert_eq!(image_sha, format!("{:x}", Sha256::digest(&png)));
    let projection_sha = stored["projection"]["sha256"].as_str().unwrap();
    let projection = archeaxis_store_sqlite::raw_objects::read(&a, projection_sha).unwrap();
    let projection_json: Value = serde_json::from_slice(&projection).unwrap();
    assert_eq!(
        projection_json["slides"][0]["elements"][1]["series"][0]["values"],
        json!([1.5, -23.0])
    );
    assert_eq!(
        projection_json["slides"][0]["elements"][2]["chart_type"],
        "bar"
    );
    drop(a);
    let a = archeaxis_store_sqlite::init_workspace(
        a_dir.path().join("workspace.sqlite").to_str().unwrap(),
    )
    .unwrap();
    for query in ["夏季", "系列乙", "1000000000000", "1e-100"] {
        assert_eq!(
            document::search(&a, query).unwrap()[0]["document_id"],
            local
        );
    }
    let pptx::Preparation::Existing(cold) = prepare(&a) else {
        panic!("cold reopen scheduled a worker");
    };
    assert_eq!(cold["worker_invoked"], false);
    assert_eq!(cold["document"], *doc);
    let package = portable_document::export(&a, local).unwrap();
    let imported = portable_document::import(&mut b, package, "chart_portable").unwrap();
    let copied = &imported["document"];
    let b_id = copied["document_id"].as_str().unwrap();
    assert_ne!(b_id, local);
    assert_eq!(
        copied["editor_json"]["attrs"][ATTR]["producer"]["document_id"],
        local
    );
    assert_eq!(copied["text_projection"], doc["text_projection"]);
    drop(b);
    let b = archeaxis_store_sqlite::init_workspace(
        b_dir.path().join("workspace.sqlite").to_str().unwrap(),
    )
    .unwrap();
    assert_eq!(document::read(&b, b_id, Some(1)).unwrap(), *copied);
    assert_eq!(
        archeaxis_store_sqlite::raw_objects::read(&b, projection_sha).unwrap(),
        projection
    );
    assert_eq!(
        archeaxis_store_sqlite::raw_objects::read(&b, image_sha).unwrap(),
        png
    );
    assert!(portable_document::export(&b, b_id).is_ok());
}

#[test]
fn chart_projection_rejects_unsafe_or_inconsistent_data_without_writing() {
    let (_dir, mut conn) = work();
    let pin = source(&mut conn, "portable.pptx", ORIGINAL);
    for (profile, field, value) in [
        (IMAGE_PROFILE, "chart_type", json!("column")),
        (CHART_PROFILE, "chart_type", json!("pie")),
        (CHART_PROFILE, "categories", json!([])),
        (CHART_PROFILE, "categories", json!(vec!["many"; 51])),
        (CHART_PROFILE, "categories", json!(["x\0y", "new"])),
        (
            CHART_PROFILE,
            "categories",
            json!(["𠮷".repeat(241), "new".to_owned()]),
        ),
        (
            CHART_PROFILE,
            "series",
            json!([{"name":"missing row","values":[2]}]),
        ),
        (
            CHART_PROFILE,
            "series",
            json!([{"name":"above bound","values":[2,-1_000_000_000_001.0]}]),
        ),
        (
            CHART_PROFILE,
            "series",
            json!([{"name":"invalid numeric","values":[2,"NaN"]}]),
        ),
        (
            CHART_PROFILE,
            "series",
            json!(vec![json!({"name":"too many series","values":[1,2]}); 9]),
        ),
        (
            CHART_PROFILE,
            "series",
            json!([{"name":"unexpected formula","values":[1,2],"formula":"X"}]),
        ),
    ] {
        let (body, mut frame) = chart_request(&pin, profile);
        let mut chart = chart_element();
        chart[field] = value;
        append_chart(&mut frame, chart);
        let pptx::Preparation::Pending(pending) =
            pptx::prepare(&conn, serde_json::from_value(body).unwrap()).unwrap()
        else {
            panic!("bad worker results produced a document");
        };
        assert!(
            pptx::commit(&mut conn, pending, frame).is_err(),
            "unexpectedly accepted {profile} {field}"
        );
    }
    assert_eq!(
        conn.query_row("SELECT COUNT(*) FROM sources", [], |row| row
            .get::<_, i64>(0))
            .unwrap(),
        1
    );
    assert_eq!(
        conn.query_row("SELECT COUNT(*) FROM documents", [], |row| row
            .get::<_, i64>(0))
            .unwrap(),
        0
    );
}

const MP4: &[u8] = include_bytes!("../../../tests/fixtures/golden/golden-video-anchor.mp4");
// Synthetic one-pixel JPEG frame for testing the byte/header admission path.
const POSTER: &[u8] = b"\xff\xd8\xff\xc0\0\x0b\x08\0\x01\0\x01\x01\x01\x11\0\xff\xda\0\x08\x01\x01\0\0\x3f\0\x01\xff\xd9";

fn wav(samples: usize) -> Vec<u8> {
    let mut bytes = b"RIFF\0\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x80\x3e\0\0\x02\0\x10\0data\0\0\0\0".to_vec();
    bytes[4..8].copy_from_slice(&((36 + samples) as u32).to_le_bytes());
    bytes[40..44].copy_from_slice(&(samples as u32).to_le_bytes());
    bytes.resize(44 + samples, 0);
    bytes
}

fn transport_asset(media_type: &str, bytes: &[u8]) -> Value {
    json!({"sha256":format!("{:x}",Sha256::digest(bytes)),"media_type":media_type,
        "content_base64":base64::engine::general_purpose::STANDARD.encode(bytes)})
}

fn av_frame(
    pin: &pptx::SourcePin,
    video_bytes: &[u8],
    audio_mime: &str,
    audio_bytes: &[u8],
    poster_bytes: &[u8],
    poster_mime: &str,
) -> (Value, Value) {
    let (request, mut frame) = chart_request(pin, MEDIA_PROFILE);
    let video = transport_asset("video/mp4", video_bytes);
    let audio = transport_asset(audio_mime, audio_bytes);
    let poster = transport_asset(poster_mime, poster_bytes);
    let elements = frame["slides"][0]["elements"].as_array_mut().unwrap();
    elements.push(
        json!({"kind":"video","id":"s1-e2","x":0,"y":20,"width":400,"height":300,"rotate":5,
        "sha256":video["sha256"],"poster_sha256":poster["sha256"]}),
    );
    elements.push(json!({"kind":"audio","id":"s1-e3","x":10,"y":400,"width":30,"height":30,"rotate":0,"sha256":audio["sha256"]}));
    elements.push(
        json!({"kind":"image","id":"s1-e4","x":420,"y":20,"width":400,"height":300,"rotate":0,
        "sha256":poster["sha256"],"flip_h":false,"flip_v":false}),
    );
    frame["media"] = json!([video, audio]);
    frame["images"] = json!([poster]);
    (request, frame)
}

#[test]
fn audiovisual_profile_keeps_original_bytes_and_rebinds_pins_with_fixed_projection() {
    const ATTR: &str = "archeaxis_visual_pptx_course";
    let (a_dir, mut a) = work();
    let (_b_dir, mut b) = work();
    let (_c_dir, mut c) = work();
    let pin = source(&mut a, "portable.pptx", ORIGINAL);
    let audio = wav(16);
    let (request, frame) = av_frame(&pin, MP4, "audio/wav", &audio, POSTER, "image/jpeg");
    let prepare = |conn: &rusqlite::Connection| {
        pptx::prepare(conn, serde_json::from_value(request.clone()).unwrap()).unwrap()
    };
    let pptx::Preparation::Pending(mut pending) = prepare(&a) else {
        panic!("first import unexpectedly exists");
    };
    assert_eq!(pending.take_input().0["profile"], MEDIA_PROFILE);
    let receipt = pptx::commit(&mut a, pending, frame).unwrap();
    let doc = &receipt["document"];
    let id = doc["document_id"].as_str().unwrap();
    let record = &doc["editor_json"]["attrs"][ATTR];
    assert_eq!(record["images"].as_array().unwrap().len(), 1);
    assert_eq!(record["media"].as_array().unwrap().len(), 2);
    let artifacts = [
        (&record["media"][0], MP4),
        (&record["media"][1], audio.as_slice()),
        (&record["images"][0], POSTER),
    ];
    drop(a);
    let a = archeaxis_store_sqlite::init_workspace(
        a_dir.path().join("workspace.sqlite").to_str().unwrap(),
    )
    .unwrap();
    let pptx::Preparation::Existing(cold) = prepare(&a) else {
        panic!("replay dispatched another worker");
    };
    assert_eq!(cold["worker_invoked"], false);
    assert_eq!(cold["document"], *doc);
    let package = portable_document::export(&a, id).unwrap();
    assert_eq!(package.objects.len(), 5);
    let projection_sha = record["projection"]["sha256"].as_str().unwrap();
    let projection = archeaxis_store_sqlite::raw_objects::read(&a, projection_sha).unwrap();
    let scene: Value = serde_json::from_slice(&projection).unwrap();
    assert!(scene.get("media").is_none() && scene.get("images").is_none());
    assert_eq!(
        scene["slides"][0]["elements"][1]["poster_sha256"],
        record["images"][0]["sha256"]
    );
    for (index, (pin, bytes)) in artifacts.iter().enumerate() {
        let name = ["legacy.mp4", "legacy.wav", "legacy.jpg"][index];
        let local = source(&mut b, name, bytes);
        assert_eq!(local.sha256, pin["sha256"]);
        b.execute(
            "UPDATE sources SET source_id=?1 WHERE source_id=?2",
            [&format!("src_av_{index}"), &local.source_id],
        )
        .unwrap();
    }
    let copy = portable_document::import(&mut b, package, "portable_av").unwrap();
    let stored = &copy["document"]["editor_json"]["attrs"][ATTR];
    assert_eq!(stored["media"][0]["source_id"], "src_av_0");
    assert_eq!(stored["media"][1]["source_id"], "src_av_1");
    assert_eq!(stored["images"][0]["source_id"], "src_av_2");
    let re_exported =
        portable_document::export(&b, copy["document"]["document_id"].as_str().unwrap()).unwrap();
    let onward = portable_document::import(&mut c, re_exported, "portable_av_again").unwrap();
    assert_eq!(
        onward["document"]["editor_json"]["attrs"][ATTR]["producer"]["document_id"],
        id
    );
    for conn in [&b, &c] {
        assert_eq!(
            archeaxis_store_sqlite::raw_objects::read(conn, projection_sha).unwrap(),
            projection
        );
        for (pin, expected) in artifacts {
            assert_eq!(
                archeaxis_store_sqlite::raw_objects::read(conn, pin["sha256"].as_str().unwrap())
                    .unwrap(),
                expected
            );
        }
    }
}

#[test]
fn audiovisual_profile_rejects_malformed_or_mismatched_assets_before_writing() {
    let (_dir, mut conn) = work();
    let pin = source(&mut conn, "portable.pptx", ORIGINAL);
    let wav_audio = wav(16);
    let (request, valid) = av_frame(&pin, MP4, "audio/wav", &wav_audio, POSTER, "image/jpeg");
    let png = base64::engine::general_purpose::STANDARD
        .decode(PNG)
        .unwrap();
    let wrong_poster = av_frame(&pin, MP4, "audio/wav", &wav_audio, &png, "image/png").1;
    let header_only = av_frame(
        &pin,
        &MP4[..28],
        "audio/wav",
        &wav_audio,
        POSTER,
        "image/jpeg",
    )
    .1;
    let mp3_header_only = av_frame(
        &pin,
        MP4,
        "audio/mpeg",
        b"\xff\xfb\x90\xc4",
        POSTER,
        "image/jpeg",
    )
    .1;
    let too_large = av_frame(
        &pin,
        MP4,
        "audio/wav",
        &wav((1024 * 1024) - 44),
        POSTER,
        "image/jpeg",
    )
    .1;
    let mut audio_poster = valid.clone();
    audio_poster["slides"][0]["elements"][2]["poster_sha256"] =
        valid["images"][0]["sha256"].clone();
    let mut missing_media = valid.clone();
    missing_media["media"].as_array_mut().unwrap().pop();
    let mut wrong_type = valid;
    wrong_type["media"][1]["media_type"] = json!("video/mp4");
    for invalid in [
        wrong_poster,
        header_only,
        mp3_header_only,
        too_large,
        audio_poster,
        missing_media,
        wrong_type,
    ] {
        let pptx::Preparation::Pending(pending) =
            pptx::prepare(&conn, serde_json::from_value(request.clone()).unwrap()).unwrap()
        else {
            panic!("bad assets produced a document");
        };
        assert!(pptx::commit(&mut conn, pending, invalid).is_err());
    }
    assert_eq!(
        conn.query_row("SELECT COUNT(*) FROM sources", [], |row| row
            .get::<_, i64>(0))
            .unwrap(),
        1
    );
    assert_eq!(
        conn.query_row("SELECT COUNT(*) FROM documents", [], |row| row
            .get::<_, i64>(0))
            .unwrap(),
        0
    );
}

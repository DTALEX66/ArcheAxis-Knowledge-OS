//! Authored Canvas editing/export through Core APIs; no UI or external file access.
use axum::{Router, body::Body, http::Request};
use base64::Engine;
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tower::ServiceExt;

async fn call(app: &Router, method: &str, path: &str, body: Value) -> (u16, Value) {
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .method(method)
                .uri(path)
                .header("content-type", "application/json")
                .header("x-archeaxis-actor", "human")
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status().as_u16();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        serde_json::from_slice(&bytes)
            .unwrap_or_else(|_| json!({"raw":String::from_utf8_lossy(&bytes)})),
    )
}

fn canvas() -> Value {
    json!({"plugin:root":{"opaque":[true,"中文"]},"nodes":[
    {"id":"first","type":"text","x":-10,"y":15,"width":200,"height":100,"text":"原第一段🙂","plugin:node":{"preserve":true}},
    {"id":"group","type":"group","x":0,"y":0,"width":800,"height":600,"label":"组","background":"private/unused.png","backgroundStyle":"cover"},
    {"id":"second","type":"text","x":300,"y":0,"width":200,"height":100,"text":"原第二段"},
    {"id":"file","type":"file","x":0,"y":200,"width":200,"height":100,"file":"../未读取.pdf","subpath":"#^block"},
    {"id":"link","type":"link","x":0,"y":350,"width":200,"height":100,"url":"plugin://unopened","plugin:unknown":"kept"}],
    "edges":[{"id":"edge","fromNode":"first","toNode":"file","fromSide":"right","toSide":"left","toEnd":"arrow","label":"证据","plugin:edge":[1,2]}]})
}

fn editor(first: &str, second: &str) -> Value {
    json!({"type":"doc","content":[
    {"type":"paragraph","attrs":{"canvas_node_id":"first"},"content":[{"type":"text","text":first}]},
    {"type":"paragraph","attrs":{"canvas_node_id":"second"},"content":[{"type":"text","text":second}]}]})
}

fn exported_canvas(value: &Value) -> Value {
    assert_eq!(value["format"], "canvas");
    assert_eq!(value["files"][0]["path"], "document.canvas");
    serde_json::from_str(value["files"][0]["content"].as_str().unwrap()).unwrap()
}

#[tokio::test]
async fn canvas_node_sizes_compose_with_saved_positions_and_can_be_reset_independently() {
    const SIZES: &str = "archeaxis_canvas_node_sizes";
    const POSITIONS: &str = "archeaxis_canvas_positions";
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("node-sizes.sqlite");
    let app = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    let original = canvas();
    let raw = serde_json::to_vec(&original).unwrap();
    let (status, source) = call(&app, "POST", "/api/v1/imports", json!({
        "name":"node-sizes.canvas","content_base64":base64::engine::general_purpose::STANDARD.encode(&raw)
    })).await;
    assert_eq!(status, 202, "{source}");
    let (status, first) = call(&app, "POST", "/api/v1/documents", json!({
        "title":"Canvas size edits","source_id":source["source_id"],"source_revision":source["sha256"],
        "editor_json":editor("原第一段🙂", "原第二段")
    })).await;
    assert_eq!(status, 201, "{first}");
    let route = format!(
        "/api/v1/documents/{}",
        first["document_id"].as_str().unwrap()
    );
    let draft = format!("{route}/draft");
    let export = format!("{route}/export?format=canvas");
    let mut changed = first["editor_json"].clone();
    changed["attrs"][POSITIONS] = json!({"schema":"archeaxis.canvas-positions/v1",
        "source_id":source["source_id"],"source_revision":source["sha256"],"positions":[{"node_id":"first","x":-40,"y":15}]});
    changed["attrs"][SIZES] = json!({"schema":"archeaxis.canvas-node-sizes/v1",
        "source_id":source["source_id"],"source_revision":source["sha256"],"sizes":[{"node_id":"first","width":320,"height":100}]});
    for (field, invalid_value) in [
        ("source_revision", json!("f".repeat(64))),
        ("schema", json!("archeaxis.canvas-node-sizes/v2")),
        ("sizes", json!([])),
        ("sizes", json!([{"node_id":"first","width":0,"height":100}])),
        (
            "sizes",
            json!([{"node_id":"first","width":2.5,"height":100}]),
        ),
        ("sizes", json!([{"node_id":"first","width":300}])),
        (
            "sizes",
            json!([{"node_id":"first","width":300,"height":9007199254740991_u64}]),
        ),
        (
            "sizes",
            json!([{"node_id":"foreign","width":300,"height":100}]),
        ),
        (
            "sizes",
            json!([{"node_id":"first","width":300,"height":100},{"node_id":"first","width":100,"height":150}]),
        ),
    ] {
        let mut input = changed.clone();
        input["attrs"][SIZES][field] = invalid_value;
        let (status, response) = call(
            &app,
            "PUT",
            &draft,
            json!({"expected_version":1,"editor_json":input}),
        )
        .await;
        assert_eq!(status, 400, "{field}: {response}");
    }
    assert_eq!(call(&app, "GET", &route, Value::Null).await.1, first);
    let (status, second) = call(
        &app,
        "PUT",
        &draft,
        json!({"expected_version":1,"editor_json":changed}),
    )
    .await;
    assert_eq!(status, 200, "{second}");
    assert_eq!(second["version"], 2);
    assert_eq!(
        call(
            &app,
            "PUT",
            &draft,
            json!({"expected_version":1,"editor_json":changed})
        )
        .await
        .0,
        409
    );
    drop(app);

    let app = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    let (status, exported) = call(&app, "GET", &export, Value::Null).await;
    assert_eq!(status, 200, "{exported}");
    let mut expected = original.clone();
    expected["nodes"][0]["x"] = json!(-40);
    expected["nodes"][0]["width"] = json!(320);
    assert_eq!(exported_canvas(&exported), expected);
    let manifest: Value =
        serde_json::from_str(exported["files"][1]["content"].as_str().unwrap()).unwrap();
    assert_eq!(
        manifest["reconstruction_scope"],
        "TEXT_NODE_PLAIN_TEXT_AND_POSITIONS_AND_NODE_SIZES"
    );
    assert!(
        manifest["loss"]
            .as_array()
            .unwrap()
            .iter()
            .any(|entry| entry["code"] == "node_sizes_projected")
    );
    assert_eq!(
        call(&app, "GET", &format!("{route}/versions/1"), Value::Null)
            .await
            .1,
        first
    );
    assert_eq!(
        call(&app, "GET", &format!("{route}/versions/2"), Value::Null)
            .await
            .1,
        second
    );

    let mut reset = second["editor_json"].clone();
    reset["attrs"].as_object_mut().unwrap().remove(SIZES);
    assert_eq!(
        call(
            &app,
            "PUT",
            &draft,
            json!({"expected_version":2,"editor_json":reset})
        )
        .await
        .0,
        200
    );
    expected["nodes"][0]["width"] = json!(200);
    assert_eq!(
        exported_canvas(&call(&app, "GET", &export, Value::Null).await.1),
        expected
    );

    let mut paired = changed;
    paired["attrs"][POSITIONS]["positions"][0]["x"] = json!(9007199254740991_i64 - 40);
    paired["attrs"][SIZES]["sizes"][0]["width"] = json!(30);
    // The new origin only fits using the same version's narrower width.
    assert_eq!(
        call(
            &app,
            "PUT",
            &draft,
            json!({"expected_version":3,"editor_json":paired})
        )
        .await
        .0,
        200
    );
    expected["nodes"][0]["x"] = json!(9007199254740991_i64 - 40);
    expected["nodes"][0]["width"] = json!(30);
    assert_eq!(
        exported_canvas(&call(&app, "GET", &export, Value::Null).await.1),
        expected
    );
}

#[tokio::test]
async fn canvas_node_order_is_a_complete_source_bound_permutation_saved_across_restart() {
    const ORDER: &str = "archeaxis_canvas_node_order";
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("node-order.sqlite");
    let app = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    let original = canvas();
    let raw = serde_json::to_vec(&original).unwrap();
    let (status, source) = call(&app, "POST", "/api/v1/imports", json!({
        "name":"node-order.canvas","content_base64":base64::engine::general_purpose::STANDARD.encode(&raw)
    })).await;
    assert_eq!(status, 202, "{source}");
    let (status, first) = call(&app, "POST", "/api/v1/documents", json!({
        "title":"Canvas layer edits","source_id":source["source_id"],"source_revision":source["sha256"],
        "editor_json":editor("原第一段🙂", "原第二段")
    })).await;
    assert_eq!(status, 201, "{first}");
    let id = first["document_id"].as_str().unwrap();
    let route = format!("/api/v1/documents/{id}");
    let draft = format!("{route}/draft");
    let export = format!("{route}/export?format=canvas");
    let mut changed = first["editor_json"].clone();
    changed["attrs"][ORDER] = json!({"schema":"archeaxis.canvas-node-order/v1","source_id":source["source_id"],
        "source_revision":source["sha256"],"node_ids":["group","first","second","link","file"]});
    for (field, bad) in [
        ("node_ids", json!(["group", "first", "second", "link"])),
        (
            "node_ids",
            json!(["group", "first", "second", "link", "link"]),
        ),
        (
            "node_ids",
            json!(["group", "first", "second", "link", "foreign"]),
        ),
        ("node_ids", json!(["group", "first", "second", "link", 4])),
        (
            "node_ids",
            json!(["first", "group", "second", "file", "link"]),
        ),
        ("schema", json!("archeaxis.canvas-node-order/v2")),
        ("source_id", json!("src_foreign")),
        ("source_revision", json!("f".repeat(64))),
    ] {
        let mut invalid = changed.clone();
        invalid["attrs"][ORDER][field] = bad;
        let (status, response) = call(
            &app,
            "PUT",
            &draft,
            json!({"expected_version":1,"editor_json":invalid}),
        )
        .await;
        assert_eq!(status, 400, "{field}: {response}");
    }
    assert_eq!(call(&app, "GET", &route, Value::Null).await.1, first);
    let (status, second) = call(
        &app,
        "PUT",
        &draft,
        json!({"expected_version":1,"editor_json":changed}),
    )
    .await;
    assert_eq!(status, 200, "{second}");
    assert_eq!(second["version"], 2);
    drop(app);
    let app = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    assert_eq!(call(&app, "GET", &route, Value::Null).await.1, second);
    let mut expected = original.clone();
    expected["nodes"] = json!([
        original["nodes"][1],
        original["nodes"][0],
        original["nodes"][2],
        original["nodes"][4],
        original["nodes"][3]
    ]);
    let (status, exported) = call(&app, "GET", &export, Value::Null).await;
    assert_eq!(status, 200, "{exported}");
    assert_eq!(exported_canvas(&exported), expected);
    let manifest: Value =
        serde_json::from_str(exported["files"][1]["content"].as_str().unwrap()).unwrap();
    assert_eq!(
        manifest["reconstruction_scope"],
        "TEXT_NODE_PLAIN_TEXT_AND_NODE_ORDER"
    );
    assert!(
        manifest["loss"]
            .as_array()
            .unwrap()
            .iter()
            .any(|loss| loss["code"] == "node_order_projected")
    );

    let mut combined = second["editor_json"].clone();
    combined["attrs"]["archeaxis_canvas_positions"] = json!({"schema":"archeaxis.canvas-positions/v1",
        "source_id":source["source_id"],"source_revision":source["sha256"],"positions":[{"node_id":"file","x":42,"y":0}]});
    combined["attrs"]["archeaxis_canvas_edge_endpoints"] = json!({"schema":"archeaxis.canvas-edge-endpoints/v1",
        "source_id":source["source_id"],"source_revision":source["sha256"],"edges":[{"edge_id":"edge","from_node_id":"link","to_node_id":"file"}]});
    let (status, third) = call(
        &app,
        "PUT",
        &draft,
        json!({"expected_version":2,"editor_json":combined}),
    )
    .await;
    assert_eq!(status, 200, "{third}");
    expected["nodes"][4]["x"] = json!(42);
    expected["nodes"][4]["y"] = json!(0);
    expected["edges"][0]["fromNode"] = json!("link");
    let (status, exported) = call(&app, "GET", &export, Value::Null).await;
    assert_eq!(status, 200, "{exported}");
    assert_eq!(exported_canvas(&exported), expected);
    let manifest: Value =
        serde_json::from_str(exported["files"][1]["content"].as_str().unwrap()).unwrap();
    assert_eq!(
        manifest["reconstruction_scope"],
        "TEXT_NODE_PLAIN_TEXT_POSITIONS_AND_EDGE_ENDPOINTS_AND_NODE_ORDER"
    );

    let mut reset = third["editor_json"].clone();
    reset["attrs"].as_object_mut().unwrap().remove(ORDER);
    assert_eq!(
        call(
            &app,
            "PUT",
            &draft,
            json!({"expected_version":3,"editor_json":reset})
        )
        .await
        .0,
        200
    );
    expected["nodes"].as_array_mut().unwrap().swap(0, 1);
    expected["nodes"].as_array_mut().unwrap().swap(3, 4);
    let output = call(&app, "GET", &export, Value::Null).await.1;
    assert_eq!(exported_canvas(&output), expected);
    assert_eq!(
        call(&app, "GET", &format!("{route}/versions/1"), Value::Null)
            .await
            .1,
        first
    );
    assert_eq!(
        call(&app, "GET", &format!("{route}/versions/2"), Value::Null)
            .await
            .1,
        second
    );
    let immutable = call(
        &app,
        "GET",
        &format!(
            "/api/v1/sources/{}/original",
            source["source_id"].as_str().unwrap()
        ),
        Value::Null,
    )
    .await
    .1;
    assert_eq!(
        base64::engine::general_purpose::STANDARD
            .decode(immutable["content_base64"].as_str().unwrap())
            .unwrap(),
        raw
    );
}

#[tokio::test]
async fn signed_canvas_positions_save_on_fixed_source_and_round_trip_after_restart() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("position.sqlite");
    let app = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    let original = canvas();
    let raw = serde_json::to_vec(&original).unwrap();
    let (status, source) = call(&app, "POST", "/api/v1/imports", json!({
        "name":"positions.canvas","content_base64":base64::engine::general_purpose::STANDARD.encode(&raw)
    })).await;
    assert_eq!(status, 202, "{source}");
    let editor = editor("原第一段🙂", "原第二段");
    let (status, first) = call(&app, "POST", "/api/v1/documents", json!({
        "title":"Position edits","source_id":source["source_id"],"source_revision":source["sha256"],"editor_json":editor
    })).await;
    assert_eq!(status, 201, "{first}");
    let route = format!(
        "/api/v1/documents/{}",
        first["document_id"].as_str().unwrap()
    );
    let draft = format!("{route}/draft");
    let mut edited = first["editor_json"].clone();
    edited["attrs"]["archeaxis_canvas_positions"] = json!({
        "schema":"archeaxis.canvas-positions/v1","source_id":source["source_id"],"source_revision":source["sha256"],
        "positions":[{"node_id":"first","x":-80,"y":-24},{"node_id":"group","x":-20,"y":40},
                     {"node_id":"file","x":24,"y":-90},{"node_id":"link","x":-1,"y":150}]
    });
    for positions in [
        json!([{"node_id":"missing","x":0,"y":0}]),
        json!([{"node_id":"group","x":0,"y":0},{"node_id":"group","x":1,"y":1}]),
        json!([{"node_id":"group","x":9007199254740991_i64,"y":0}]),
        json!([{"node_id":"group","x":0.1,"y":0}]),
    ] {
        let mut invalid = edited.clone();
        invalid["attrs"]["archeaxis_canvas_positions"]["positions"] = positions;
        let (status, value) = call(
            &app,
            "PUT",
            &draft,
            json!({"expected_version":1,"editor_json":invalid}),
        )
        .await;
        assert_eq!(status, 400, "{value}");
    }
    let mut wrong_source = edited.clone();
    wrong_source["attrs"]["archeaxis_canvas_positions"]["source_id"] = json!("src_unrelated");
    assert_eq!(
        call(
            &app,
            "PUT",
            &draft,
            json!({"expected_version":1,"editor_json":wrong_source})
        )
        .await
        .0,
        400
    );
    assert_eq!(call(&app, "GET", &route, Value::Null).await.1, first);
    let (status, current) = call(
        &app,
        "PUT",
        &draft,
        json!({"expected_version":1,"editor_json":edited}),
    )
    .await;
    assert_eq!(status, 200, "{current}");
    assert_eq!(current["version"], 2);
    assert_eq!(
        current["editor_json"]["attrs"]["archeaxis_canvas_positions"],
        edited["attrs"]["archeaxis_canvas_positions"]
    );
    drop(app);

    let app = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    assert_eq!(call(&app, "GET", &route, Value::Null).await.1, current);
    let export = format!("{route}/export?format=canvas");
    let historical = {
        let reader = rusqlite::Connection::open(&db).unwrap();
        let id = first["document_id"].as_str().unwrap();
        let pinned = archeaxis_domain::document::read(&reader, id, Some(1)).unwrap();
        assert_eq!(pinned, first);
        // The public document export route selects the current version. Check
        // historical projection through the same exporter on the pinned DTO.
        archeaxis_domain::canvas_export::export(&reader, &pinned).unwrap()
    };
    assert_eq!(historical["version"], 1);
    assert_eq!(exported_canvas(&historical), original);
    let old_manifest: Value =
        serde_json::from_str(historical["files"][1]["content"].as_str().unwrap()).unwrap();
    assert_eq!(
        old_manifest["reconstruction_scope"],
        "TEXT_NODE_PLAIN_TEXT_ONLY"
    );
    let (status, exported) = call(&app, "GET", &export, Value::Null).await;
    assert_eq!(status, 200, "{exported}");
    let mut expected = original;
    for (index, x, y) in [(0, -80, -24), (1, -20, 40), (3, 24, -90), (4, -1, 150)] {
        expected["nodes"][index]["x"] = json!(x);
        expected["nodes"][index]["y"] = json!(y);
    }
    assert_eq!(exported_canvas(&exported), expected);
    let manifest: Value =
        serde_json::from_str(exported["files"][1]["content"].as_str().unwrap()).unwrap();
    assert_eq!(
        manifest["reconstruction_scope"],
        "TEXT_NODE_PLAIN_TEXT_AND_POSITIONS"
    );
    assert!(
        manifest["loss"]
            .as_array()
            .unwrap()
            .iter()
            .any(|entry| entry["code"] == "node_positions_projected")
    );
    let route = format!(
        "/api/v1/sources/{}/original",
        source["source_id"].as_str().unwrap()
    );
    let immutable = call(&app, "GET", &route, Value::Null).await.1;
    assert_eq!(
        base64::engine::general_purpose::STANDARD
            .decode(immutable["content_base64"].as_str().unwrap())
            .unwrap(),
        raw
    );
}

#[tokio::test]
async fn edited_canvas_preserves_structure_source_and_current_text_across_restart_and_package_restore()
 {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("canvas.sqlite");
    let app = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    let original = canvas();
    let raw = serde_json::to_vec(&original).unwrap();
    let (status,source)=call(&app,"POST","/api/v1/imports",json!({"name":"authored.canvas","content_base64":base64::engine::general_purpose::STANDARD.encode(&raw)})).await;
    assert_eq!(status, 202, "{source}");
    let (status,created)=call(&app,"POST","/api/v1/documents",json!({"title":"Canvas","source_id":source["source_id"],"source_revision":source["sha256"],"editor_json":editor("原第一段🙂","原第二段")})).await;
    assert_eq!(status, 201, "{created}");
    let route = format!(
        "/api/v1/documents/{}",
        created["document_id"].as_str().unwrap()
    );
    let mut edited = editor("已编辑中文🙂\n新行", "第二段也已编辑");
    edited["content"][0]["content"][0]["marks"] = json!([
        {"type":"link","attrs":{"href":"https://example.invalid/not-followed"}},
        {"type":"bold"}]);
    edited["content"][1]["type"] = json!("codeBlock");
    edited["content"][1]["attrs"]["language"] = json!("rust");
    let (status, saved) = call(
        &app,
        "PUT",
        &format!("{route}/draft"),
        json!({"expected_version":1,"editor_json":edited}),
    )
    .await;
    assert_eq!(status, 200, "{saved}");
    assert_eq!(saved["version"], 2);
    let export_path = format!("{route}/export?format=canvas");
    let (status, export) = call(&app, "GET", &export_path, Value::Null).await;
    assert_eq!(status, 200, "{export}");
    let mut expected = original.clone();
    expected["nodes"][0]["text"] = json!("已编辑中文🙂\n新行");
    expected["nodes"][2]["text"] = json!("第二段也已编辑");
    assert_eq!(exported_canvas(&export), expected);
    let manifest: Value =
        serde_json::from_str(export["files"][1]["content"].as_str().unwrap()).unwrap();
    assert_eq!(manifest["document"], saved);
    assert_eq!(
        manifest["reconstruction_scope"],
        "TEXT_NODE_PLAIN_TEXT_ONLY"
    );
    assert_eq!(
        manifest["document"]["editor_json"]["content"][0]["content"][0]["marks"],
        edited["content"][0]["content"][0]["marks"]
    );
    assert_eq!(
        manifest["document"]["editor_json"]["content"][1]["attrs"]["language"],
        "rust"
    );
    let text_loss = manifest["loss"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["code"] == "text_node_plain_projection")
        .unwrap()["message"]
        .as_str()
        .unwrap();
    assert!(text_loss.contains("link hrefs") && text_loss.contains("code-block language"));
    assert!(
        manifest["loss"]
            .as_array()
            .unwrap()
            .iter()
            .any(|v| v["code"] == "references_only")
    );
    let (status, with_files) = call(
        &app,
        "GET",
        &format!("{export_path}&include_bound_files=true"),
        Value::Null,
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(with_files["files"][0], export["files"][0]);
    assert_eq!(with_files["resources"], json!([]));
    let with_files_manifest: Value =
        serde_json::from_str(with_files["files"][1]["content"].as_str().unwrap()).unwrap();
    assert_eq!(with_files_manifest["bound_dependencies"], json!([]));
    let omissions = with_files_manifest["dependency_omissions"]
        .as_array()
        .unwrap();
    assert_eq!(omissions.len(), 2);
    assert!(
        omissions
            .iter()
            .any(|loss| loss["reason"] == "group_background_not_bound")
    );
    assert!(
        omissions
            .iter()
            .any(|loss| loss["reason"] == "unsafe_or_conflicting_path")
    );
    let original_path = format!(
        "/api/v1/sources/{}/original",
        source["source_id"].as_str().unwrap()
    );
    let (status, original_read) = call(&app, "GET", &original_path, Value::Null).await;
    assert_eq!(status, 200);
    assert_eq!(
        base64::engine::general_purpose::STANDARD
            .decode(original_read["content_base64"].as_str().unwrap())
            .unwrap(),
        raw
    );
    assert_eq!(
        call(
            &app,
            "PUT",
            &format!("{route}/draft"),
            json!({"expected_version":1,"editor_json":editor("stale","stale")})
        )
        .await
        .0,
        409
    );
    let (status, package) = call(&app, "GET", &format!("{route}/package"), Value::Null).await;
    assert_eq!(status, 200, "{package}");
    drop(app);
    let reopened = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    assert_eq!(
        call(&reopened, "GET", &export_path, Value::Null).await,
        (200, export)
    );
    let target = dir.path().join("independent.sqlite");
    let restored = archeaxis_api::app(target.to_str().unwrap()).unwrap();
    let (status, imported) = call(
        &restored,
        "POST",
        "/api/v1/document-packages/import",
        json!({"request_id":"canvas-independent-restore","package":package}),
    )
    .await;
    assert_eq!(status, 201, "{imported}");
    let restored_path = format!(
        "/api/v1/documents/{}/export?format=canvas",
        imported["document"]["document_id"].as_str().unwrap()
    );
    let (status, reexport) = call(&restored, "GET", &restored_path, Value::Null).await;
    assert_eq!(status, 200, "{reexport}");
    assert_eq!(exported_canvas(&reexport), expected);
}

#[tokio::test]
async fn canvas_export_refuses_ambiguous_editor_without_blocking_ordinary_save_or_markdown() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("bad-mapping.sqlite");
    let app = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    let (_,source)=call(&app,"POST","/api/v1/imports",json!({"name":"authored.canvas","content_base64":base64::engine::general_purpose::STANDARD.encode(canvas().to_string())})).await;
    let (_,created)=call(&app,"POST","/api/v1/documents",json!({"title":"Ordinary document","source_id":source["source_id"],"source_revision":source["sha256"],"editor_json":{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"未映射仍可普通保存"}]}]}})).await;
    let route = format!(
        "/api/v1/documents/{}",
        created["document_id"].as_str().unwrap()
    );
    assert_eq!(
        call(
            &app,
            "GET",
            &format!("{route}/export?format=canvas"),
            Value::Null
        )
        .await
        .0,
        400
    );
    for format in ["markdown", "obsidian"] {
        assert_eq!(
            call(
                &app,
                "GET",
                &format!("{route}/export?format={format}"),
                Value::Null
            )
            .await
            .0,
            200
        );
    }
    assert_eq!(call(&app, "GET", &route, Value::Null).await, (200, created));
    let (_, manual) = call(
        &app,
        "POST",
        "/api/v1/documents",
        json!({"title":"No source","editor_json":editor("a","b")}),
    )
    .await;
    assert_eq!(
        call(
            &app,
            "GET",
            &format!(
                "/api/v1/documents/{}/export?format=canvas",
                manual["document_id"].as_str().unwrap()
            ),
            Value::Null
        )
        .await
        .0,
        400
    );
}

#[tokio::test]
async fn pinned_group_background_and_file_node_share_one_exact_canvas_export() {
    use sha2::{Digest, Sha256};
    let directory = tempfile::tempdir().unwrap();
    let db = directory.path().join("group-background.sqlite");
    let app = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    let (_, scope) = call(&app, "GET", "/api/v1/ingest-batches", Value::Null).await;
    let mut original = canvas();
    original["nodes"][1]["background"] = json!("assets/pixel.png");
    original["nodes"][3]["file"] = json!("assets/pixel.png");
    original["nodes"][3]
        .as_object_mut()
        .unwrap()
        .remove("subpath");
    original["nodes"].as_array_mut().unwrap().push(json!({
        "id":"missing","type":"group","x":0,"y":610,"width":100,"height":100,
        "background":"assets/missing.png","backgroundStyle":"repeat"
    }));
    original["edges"].as_array_mut().unwrap().push(json!({
        "id":"untouched","fromNode":"second","toNode":"link","fromEnd":"arrow"
    }));
    let raw = serde_json::to_vec(&original).unwrap();
    let png = base64::engine::general_purpose::STANDARD
        .decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMioAAAAASUVORK5CYII=")
        .unwrap();
    let inputs = [("book.canvas", raw), ("assets/pixel.png", png)];
    let members: Vec<_> = inputs.iter().enumerate().map(|(i,(path,bytes))|
        json!({"ordinal":i,"relative_path":path,"byte_length":bytes.len(),"disposition":"pending"})).collect();
    let batch = "/api/v1/ingest-batches/canvas-background";
    let (status, _) = call(&app,"POST","/api/v1/ingest-batches",json!({
        "workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],
        "batch_id":"canvas-background","folder_label":"Canvas group test","expected_members":2,"members":members
    })).await;
    assert_eq!(status, 200);
    let mut sources = Vec::new();
    for (i, (_, bytes)) in inputs.iter().enumerate() {
        let (status,source) = call(&app,"POST",&format!("{batch}/imports"),json!({
            "workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],"ordinal":i,
            "expected_sha256":format!("{:x}",Sha256::digest(bytes)),
            "content_base64":base64::engine::general_purpose::STANDARD.encode(bytes)
        })).await;
        assert_eq!(status, 202, "{source}");
        sources.push(source);
    }
    let (status, doc) = call(
        &app,
        "POST",
        "/api/v1/documents",
        json!({
            "source_id":sources[0]["source_id"],"source_revision":sources[0]["sha256"],
            "title":"Canvas background","editor_json":editor("原第一段🙂","原第二段")
        }),
    )
    .await;
    assert_eq!(status, 201, "{doc}");
    let route = format!("/api/v1/documents/{}", doc["document_id"].as_str().unwrap());
    let (status,bound) = call(&app,"POST",&format!("{batch}/members/0/relations"),json!({
        "workspace_id":scope["workspace_id"],"restore_epoch":scope["restore_epoch"],
        "source_id":sources[0]["source_id"],"source_revision":sources[0]["sha256"],
        "document_id":doc["document_id"],"expected_version":1,"content_sha256":doc["content_sha256"],
        "targets":[{"ordinal":1,"source_id":sources[1]["source_id"],"source_revision":sources[1]["sha256"]}]
    })).await;
    assert_eq!(status, 200, "{bound}");
    assert_eq!(bound["added_relations"], 2);
    assert_eq!(bound["links"][0]["canvas_node_id"], "file");
    assert_eq!(bound["links"][1]["canvas_node_id"], "group");
    assert!(
        bound["links"][1]["relation_id"]
            .as_str()
            .unwrap()
            .starts_with("canvas_background_")
    );
    assert_eq!(bound["links"][2]["reason"], "missing_target");
    drop(app);

    let app = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    let path = format!("{route}/export?format=canvas&include_bound_files=true");
    let (status, output) = call(&app, "GET", &path, Value::Null).await;
    assert_eq!(status, 200, "{output}");
    assert_eq!(output["version"], 2);
    assert_eq!(exported_canvas(&output), original);
    assert_eq!(
        output["resources"],
        json!([{"path":"assets/pixel.png",
        "content_base64":base64::engine::general_purpose::STANDARD.encode(&inputs[1].1)}])
    );
    let manifest: Value =
        serde_json::from_str(output["files"][1]["content"].as_str().unwrap()).unwrap();
    assert_eq!(manifest["bound_dependencies"].as_array().unwrap().len(), 1);
    assert_eq!(
        manifest["bound_dependencies"][0]["sha256"],
        sources[1]["sha256"]
    );
    assert_eq!(
        manifest["dependency_omissions"],
        json!([{"node_id":"missing","path":"assets/missing.png","reason":"group_background_not_bound"}])
    );

    let positioned = {
        let mut editor = call(&app, "GET", &route, Value::Null).await.1["editor_json"].clone();
        editor["attrs"]["archeaxis_canvas_positions"] = json!({
            "schema":"archeaxis.canvas-positions/v1","source_id":sources[0]["source_id"],
            "source_revision":sources[0]["sha256"],"positions":[{"node_id":"group","x":-80,"y":15}]
        });
        let (status, value) = call(
            &app,
            "PUT",
            &format!("{route}/draft"),
            json!({"expected_version":2,"editor_json":editor}),
        )
        .await;
        assert_eq!(status, 200, "{value}");
        assert_eq!(value["version"], 3);
        value
    };
    let endpoint_attr = "archeaxis_canvas_edge_endpoints";
    let mut edited = positioned["editor_json"].clone();
    edited["attrs"][endpoint_attr] = json!({
        "schema":"archeaxis.canvas-edge-endpoints/v1","source_id":sources[0]["source_id"],
        "source_revision":sources[0]["sha256"],
        "edges":[{"edge_id":"edge","from_node_id":"group","to_node_id":"second"}]
    });
    for (field, invalid_id) in [
        ("edge_id", "unknown-edge"),
        ("from_node_id", "unknown-source-node"),
        ("to_node_id", "unknown-target-node"),
    ] {
        let mut invalid = edited.clone();
        invalid["attrs"][endpoint_attr]["edges"][0][field] = json!(invalid_id);
        let (status, value) = call(
            &app,
            "PUT",
            &format!("{route}/draft"),
            json!({"expected_version":3,"editor_json":invalid}),
        )
        .await;
        assert_eq!(status, 400, "{value}");
    }
    assert_eq!(call(&app, "GET", &route, Value::Null).await.1, positioned);
    let (status, retargeted) = call(
        &app,
        "PUT",
        &format!("{route}/draft"),
        json!({"expected_version":3,"editor_json":edited}),
    )
    .await;
    assert_eq!(status, 200, "{retargeted}");
    assert_eq!(retargeted["version"], 4);
    drop(app);

    let app = archeaxis_api::app(db.to_str().unwrap()).unwrap();
    assert_eq!(call(&app, "GET", &route, Value::Null).await.1, retargeted);
    let (status, combined) = call(&app, "GET", &path, Value::Null).await;
    assert_eq!(status, 200, "{combined}");
    let mut original_positioned = original.clone();
    original_positioned["nodes"][1]["x"] = json!(-80);
    original_positioned["nodes"][1]["y"] = json!(15);
    let mut expected = original_positioned.clone();
    expected["edges"][0]["fromNode"] = json!("group");
    expected["edges"][0]["toNode"] = json!("second");
    assert_eq!(exported_canvas(&combined), expected);
    assert_eq!(combined["resources"], output["resources"]);
    let projected: Value =
        serde_json::from_str(combined["files"][1]["content"].as_str().unwrap()).unwrap();
    assert_eq!(
        projected["bound_dependencies"],
        manifest["bound_dependencies"]
    );
    assert_eq!(
        projected["dependency_omissions"],
        manifest["dependency_omissions"]
    );
    assert_eq!(
        projected["reconstruction_scope"],
        "TEXT_NODE_PLAIN_TEXT_POSITIONS_AND_EDGE_ENDPOINTS"
    );
    for code in ["node_positions_projected", "edge_endpoints_projected"] {
        assert!(
            projected["loss"]
                .as_array()
                .unwrap()
                .iter()
                .any(|loss| loss["code"] == code)
        );
    }

    let reader = rusqlite::Connection::open(&db).unwrap();
    let id = retargeted["document_id"].as_str().unwrap();
    for (version, expected) in [(1, &original), (2, &original), (3, &original_positioned)] {
        let pinned = archeaxis_domain::document::read(&reader, id, Some(version)).unwrap();
        let exported = archeaxis_domain::canvas_export::export(&reader, &pinned).unwrap();
        assert_eq!(&exported_canvas(&exported), expected);
    }
    let mut edge_only = retargeted;
    edge_only["editor_json"]["attrs"]
        .as_object_mut()
        .unwrap()
        .remove("archeaxis_canvas_positions");
    let edge_only = archeaxis_domain::canvas_export::export(&reader, &edge_only).unwrap();
    expected["nodes"] = original["nodes"].clone();
    assert_eq!(exported_canvas(&edge_only), expected);
    let edge_only_manifest: Value =
        serde_json::from_str(edge_only["files"][1]["content"].as_str().unwrap()).unwrap();
    assert_eq!(
        edge_only_manifest["reconstruction_scope"],
        "TEXT_NODE_PLAIN_TEXT_AND_EDGE_ENDPOINTS"
    );
}

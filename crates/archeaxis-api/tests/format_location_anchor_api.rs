//! R15/F01/F13: a location reported in `params.format.locations` becomes an addressable anchor.
//!
//! Those families - JSON and XML paths, mail parts and headers, ODF headings, cells and pages, RTF
//! paragraphs, Python symbols - describe positions with a value rather than a span, so the check is
//! on the value: the receipt must name it once, and it must be text this attempt really projected.
//! Several entries legitimately share one path (every import in a source is `/symbols/import`), so
//! the locator may narrow the match with the fields the receipt already reported - and if it does
//! not, the ambiguity is refused instead of resolved by picking one.

use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tower::ServiceExt;

use archeaxis_api::app;
use archeaxis_domain::source::{self, ImportOutcome};
use archeaxis_store_sqlite::init_workspace;

const TEXT: &str = "结论\n半径 6371 千米\ndef load():\n    import os\n    import json\nA1=6371 | B1=km\nname,radius,note\nEarth,6371,round\n";

fn digest(value: &str) -> String {
    format!("{:x}", Sha256::digest(value.as_bytes()))
}

fn locations() -> Vec<Value> {
    vec![
        json!({"kind": "odf_heading", "path": "/text:h/1", "level": 1, "value": "结论"}),
        json!({"kind": "odf_paragraph", "path": "/text:p/1", "value": "半径 6371 千米"}),
        json!({"kind": "python_symbol", "symbol_kind": "function", "name": "load", "line": 3,
               "path": "/symbols/load", "value": "def load():"}),
        json!({"kind": "python_symbol", "symbol_kind": "import", "name": "os", "line": 4,
               "path": "/symbols/import", "value": "import os"}),
        json!({"kind": "python_symbol", "symbol_kind": "import", "name": "json", "line": 5,
               "path": "/symbols/import", "value": "import json"}),
        // F09: two cells of one workbook row. The projected line carries both, so a row-level
        // anchor would claim more than one cell of evidence; each must be nameable alone.
        json!({"kind": "cell", "sheet": "半径", "coordinate": "A1", "row": 1, "column": 1,
               "path": "半径!A1", "value": "A1=6371"}),
        json!({"kind": "cell", "sheet": "半径", "coordinate": "B1", "row": 1, "column": 2,
               "path": "半径!B1", "value": "B1=km"}),
        // F01: one delimited row carries three cells, so a row-level anchor named more than the
        // evidence a single value supports. Each cell is reported by its own coordinate.
        json!({"kind": "table_cell", "path": "csv!B2", "value": "6371", "coordinate": "B2",
               "row": 2, "column": 2, "column_name": "radius", "in_projection": true}),
        json!({"kind": "table_cell", "path": "csv!C2", "value": "round", "coordinate": "C2",
               "row": 2, "column": 3, "column_name": "note", "in_projection": true}),
        json!({"kind":"odf_table_cell","path":"东区/r1c1","value":"6371"}),
        json!({"kind":"odf_table_cell","path":"西区/r1c1","value":"6371"}),
        // a location whose value is not in the projection at all: the receipt drifted
        json!({"kind": "xml_path", "path": "/root/radius", "value": "6371 km, unprojected"}),
    ]
}

fn seed(db: &str) -> (String, String) {
    seed_odf(db, "note.odt", "application/vnd.oasis.opendocument.text")
}

fn seed_odf(db: &str, name: &str, media: &str) -> (String, String) {
    let mut conn = init_workspace(db).unwrap();
    let bytes = b"PK\x03\x04 simulated odt package";
    let source_id = match source::import_source(&mut conn, bytes, name, None).unwrap() {
        ImportOutcome::Imported { source_id, .. } | ImportOutcome::Duplicate { source_id, .. } => {
            source_id
        }
    };
    let revision = format!("{:x}", Sha256::digest(bytes));
    archeaxis_application::jobs::enqueue(&mut conn, "text-job", "text", &source_id).unwrap();
    let loss = json!({
        "engine": "python-worker-text",
        "params": {"format": {"format": "odf", "parsed": true, "locations": locations()}},
        "losses": ["locations are capped by the worker"],
    })
    .to_string();
    let request = json!({
        "job_id": "text-job", "attempt": 1, "capability": "text.extract",
        "inputs": [{"sha256": revision, "media_type": media}],
    })
    .to_string();
    conn.execute(
        "INSERT INTO job_attempts(job_id,attempt,request_id,request_json,state) VALUES('text-job',1,'text-request',?1,'succeeded')",
        [&request],
    )
    .unwrap();
    conn.execute(
        "UPDATE jobs SET state='succeeded' WHERE job_id='text-job'",
        [],
    )
    .unwrap();
    for (kind, content) in [("loss_report", loss.clone()), ("text", TEXT.to_string())] {
        let metadata =
            json!({"kind": kind, "sha256": digest(&content), "byte_length": content.len()})
                .to_string();
        conn.execute(
            "INSERT INTO job_outputs(job_id,attempt,kind,metadata_json,content) VALUES('text-job',1,?1,?2,?3)",
            rusqlite::params![kind, metadata, content],
        )
        .unwrap();
    }
    (source_id, revision)
}

async fn post(db: &str, source_id: &str, body: Value) -> (StatusCode, Value) {
    request(
        db,
        Request::post(format!("/api/v1/sources/{source_id}/anchors")),
        body,
    )
    .await
}

async fn request(
    db: &str,
    builder: axum::http::request::Builder,
    body: Value,
) -> (StatusCode, Value) {
    let response = app(db)
        .unwrap()
        .oneshot(
            builder
                .header("x-archeaxis-actor", "human")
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

fn body(revision: &str, position: Value, checksum: &str) -> Value {
    json!({"revision": revision, "position": position.to_string(), "checksum": checksum})
}

#[tokio::test]
async fn a_heading_or_paragraph_named_by_the_receipt_is_addressable() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir
        .path()
        .join("locations.sqlite")
        .to_str()
        .unwrap()
        .to_string();
    let (source_id, revision) = seed(&db);

    for (kind, path, value) in [
        ("odf_heading", "/text:h/1", "结论"),
        ("odf_paragraph", "/text:p/1", "半径 6371 千米"),
        ("python_symbol", "/symbols/load", "def load():"),
        ("cell", "半径!A1", "A1=6371"),
        ("cell", "半径!B1", "B1=km"),
        ("table_cell", "csv!B2", "6371"),
        ("table_cell", "csv!C2", "round"),
    ] {
        let (status, payload) = post(
            &db,
            &source_id,
            body(
                &revision,
                json!({"type": "format_location", "job_id": "text-job", "attempt": 1,
                       "kind": kind, "path": path}),
                &digest(value),
            ),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED, "{kind} {path}: {payload}");
        assert_eq!(payload["location_status"], "located", "{payload}");
    }
}

#[tokio::test]
async fn a_delimited_cell_can_be_narrowed_by_the_column_the_header_named() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir
        .path()
        .join("columns.sqlite")
        .to_str()
        .unwrap()
        .to_string();
    let (source_id, revision) = seed(&db);

    let (status, payload) = post(
        &db,
        &source_id,
        body(
            &revision,
            json!({"type": "format_location", "job_id": "text-job", "attempt": 1,
                   "kind": "table_cell", "path": "csv!B2",
                   "where": {"column_name": "radius"}}),
            &digest("6371"),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{payload}");

    // the same coordinate under a column name the receipt does not carry is refused, even though
    // the digest itself would fit - narrowing must select, not invent
    let (status, _payload) = post(
        &db,
        &source_id,
        body(
            &revision,
            json!({"type": "format_location", "job_id": "text-job", "attempt": 1,
                   "kind": "table_cell", "path": "csv!B2",
                   "where": {"column_name": "note"}}),
            &digest("6371"),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn an_ambiguous_path_is_refused_until_the_reported_fields_narrow_it() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir
        .path()
        .join("ambiguous.sqlite")
        .to_str()
        .unwrap()
        .to_string();
    let (source_id, revision) = seed(&db);

    // both imports share one path, so the path alone names nothing
    let (status, payload) = post(
        &db,
        &source_id,
        body(
            &revision,
            json!({"type": "format_location", "job_id": "text-job", "attempt": 1,
                   "kind": "python_symbol", "path": "/symbols/import"}),
            &digest("import json"),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{payload}");

    // narrowing with fields the receipt already reported resolves it, and to the right one
    let (status, payload) = post(
        &db,
        &source_id,
        body(
            &revision,
            json!({"type": "format_location", "job_id": "text-job", "attempt": 1,
                   "kind": "python_symbol", "path": "/symbols/import",
                   "where": {"name": "json"}}),
            &digest("import json"),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{payload}");

    // a name the receipt does not carry stays refused, including when the digest would fit
    let (status, _payload) = post(
        &db,
        &source_id,
        body(
            &revision,
            json!({"type": "format_location", "job_id": "text-job", "attempt": 1,
                   "kind": "python_symbol", "path": "/symbols/import",
                   "where": {"name": "sys"}}),
            &digest("import os"),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn a_location_whose_value_the_projection_does_not_contain_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir
        .path()
        .join("drift.sqlite")
        .to_str()
        .unwrap()
        .to_string();
    let (source_id, revision) = seed(&db);
    let value = "6371 km, unprojected";
    let (status, payload) = post(
        &db,
        &source_id,
        body(
            &revision,
            json!({"type": "format_location", "job_id": "text-job", "attempt": 1,
                   "kind": "xml_path", "path": "/root/radius"}),
            &digest(value),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{payload}");
}

#[tokio::test]
async fn typed_jsonl_anchors_require_the_original_scalar_in_the_selected_record() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("typed-jsonl.sqlite");
    let db = path.to_str().unwrap();
    let (source_id, revision) = seed(db);
    let text = concat!(
        "{\"rate\":1.20e-2,\"reviewed\":false,\"wide\":18446744073709551616}\n\n",
        "{\"rate\":0.0120,\"reviewed\":null,\"decoy\":\"1.20e-2\",\"other\":11.20e-2}\n",
    );
    let mut loss = json!({"params": {"format": {"format": "jsonl", "locations": [
        {"kind": "object_path", "path": "/rate", "record": 1, "value": 0.012, "source_lexeme": "1.20e-2"},
        {"kind": "object_path", "path": "/rate", "record": 2, "value": 0.012, "source_lexeme": "0.0120"},
        {"kind": "object_path", "path": "/reviewed", "record": 1, "value": false, "source_lexeme": "false"},
        {"kind": "object_path", "path": "/reviewed", "record": 2, "value": null, "source_lexeme": "null"},
        {"kind": "object_path", "path": "/wide", "record": 1, "value": serde_json::from_str::<serde_json::Value>("18446744073709551616").unwrap(), "source_lexeme": "18446744073709551616"}
    ]}}});
    let replace_output = |kind: &str, content: &str| {
        let conn = init_workspace(db).unwrap();
        let metadata =
            json!({"kind": kind, "sha256": digest(content), "byte_length": content.len()});
        assert_eq!(
            conn.execute(
                "UPDATE job_outputs SET content=?1,metadata_json=?2 WHERE job_id='text-job' AND attempt=1 AND kind=?3",
                rusqlite::params![content, metadata.to_string(), kind],
            )
            .unwrap(),
            1,
        );
    };
    replace_output("text", text);
    replace_output("loss_report", &loss.to_string());
    let locator = |path: &str, record: Option<u64>| {
        let mut value = json!({"type": "format_location", "job_id": "text-job", "attempt": 1,
                              "kind": "object_path", "path": path});
        if let Some(record) = record {
            value["where"] = json!({"record": record});
        }
        value
    };
    let anchor = |path, record, lexeme| body(&revision, locator(path, record), &digest(lexeme));
    for (path, record, lexeme) in [
        ("/rate", 1, "1.20e-2"),
        ("/rate", 2, "0.0120"),
        ("/reviewed", 1, "false"),
        ("/reviewed", 2, "null"),
        ("/wide", 1, "18446744073709551616"),
    ] {
        let (status, response) = post(db, &source_id, anchor(path, Some(record), lexeme)).await;
        assert_eq!(status, StatusCode::CREATED, "{response}");
        assert_eq!(response["location_status"], "located");
    }
    for (record, lexeme) in [(None, "1.20e-2"), (Some(2), "1.20e-2"), (Some(1), "0.012")] {
        let (status, response) = post(db, &source_id, anchor("/rate", record, lexeme)).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{response}");
    }

    // A stale receipt cannot borrow a literal from a different record, a quoted string, or
    // a longer token. A plausible token with the wrong receipt value also fails verification.
    loss["params"]["format"]["locations"][1]["source_lexeme"] = json!("1.20e-2");
    loss["params"]["format"]["locations"][0]["value"] = json!(false);
    replace_output("loss_report", &loss.to_string());
    for record in [1, 2] {
        let (status, response) =
            post(db, &source_id, anchor("/rate", Some(record), "1.20e-2")).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{response}");
    }
    loss["params"]["format"]["locations"][0]["value"] = json!(0.013);
    replace_output("loss_report", &loss.to_string());
    let (status, response) = post(db, &source_id, anchor("/rate", Some(1), "1.20e-2")).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{response}");

    // This same typed location also works with ordinary JSON, but does not open a typed path
    // for YAML or TOML even if a receipt repeats the JSON kind, spelling and checksum.
    loss["params"]["format"]["locations"] = json!([
        {"kind": "object_path", "path": "/rate", "value": 0.012, "source_lexeme": "1.20e-2"}
    ]);
    replace_output("text", "{\"rate\":1.20e-2}");
    for (format, expected) in [
        ("json", StatusCode::CREATED),
        ("yaml", StatusCode::BAD_REQUEST),
        ("toml", StatusCode::BAD_REQUEST),
    ] {
        loss["params"]["format"]["format"] = json!(format);
        replace_output("loss_report", &loss.to_string());
        let (status, response) = post(db, &source_id, anchor("/rate", None, "1.20e-2")).await;
        assert_eq!(status, expected, "{format}: {response}");
    }
}

#[tokio::test]
async fn a_wrong_digest_or_a_superseded_attempt_stops_the_locator() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir
        .path()
        .join("staleloc.sqlite")
        .to_str()
        .unwrap()
        .to_string();
    let (source_id, revision) = seed(&db);
    let position = json!({"type": "format_location", "job_id": "text-job", "attempt": 1,
                          "kind": "odf_heading", "path": "/text:h/1"});

    let (status, _payload) = post(
        &db,
        &source_id,
        body(
            &revision,
            position.clone(),
            &digest("a heading from somewhere else"),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, payload) = post(
        &db,
        &source_id,
        body(&revision, position.clone(), &digest("结论")),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{payload}");

    let conn = init_workspace(&db).unwrap();
    conn.execute(
        "INSERT INTO job_attempts(job_id,attempt,request_id,request_json,state) VALUES('text-job',2,'newer','{}','succeeded')",
        [],
    )
    .unwrap();
    let (status, _payload) =
        post(&db, &source_id, body(&revision, position, &digest("结论"))).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "a newer attempt wins");
}

#[tokio::test]
async fn research_preserves_the_exact_ods_cell_and_refuses_odt_or_a_swapped_position() {
    for ods in [true, false] {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("research.sqlite");
        let db = db.to_str().unwrap();
        let (id, sha) = if ods {
            seed_odf(
                db,
                "measurement.ods",
                "application/vnd.oasis.opendocument.spreadsheet",
            )
        } else {
            seed(db)
        };
        let checksum = digest("6371");
        let mut anchors = vec![];
        for path in ["东区/r1c1", "西区/r1c1"] {
            let locator = json!({"type":"format_location","job_id":"text-job","attempt":1,
                "kind":"odf_table_cell","path":path});
            let (code, anchor) = post(db, &id, body(&sha, locator, &checksum)).await;
            assert_eq!(code, StatusCode::CREATED, "{anchor}");
            anchors.push(anchor);
        }
        let position = anchors[1]["position"].as_str().unwrap();
        let citation = json!({"schema":"archeaxis.research-citation/v1","anchor_id":anchors[1]["anchor_id"],
            "source_sha256":sha,"read_snapshot_sha256":sha,"quote":"6371","quote_sha256":checksum,
            "anchor_position_sha256":digest(position)});
        let material = json!({"id":"cell","note":"测量","reference":{"kind":"source","source_id":id,"sha256":sha},
            "citation":citation});
        let mut note = json!({"title":"测量","editor_json":{"type":"doc","content":[],"attrs":{"archeaxis_research":{
            "schema":"archeaxis.research/v1","question":"测量值？","hypotheses":[],"methods":[],
            "experiments":[],"counterevidence":[],"conclusions":[],"unresolved":[],"materials":[material]}}}});
        let (code, doc) = request(db, Request::post("/api/v1/documents"), note.clone()).await;
        if !ods {
            assert!(code.is_client_error(), "{doc}");
            continue;
        }
        assert_eq!(code, StatusCode::CREATED, "{doc}");
        let path = format!(
            "/api/v1/documents/{}/package",
            doc["document_id"].as_str().unwrap()
        );
        let (code, package) = request(db, Request::get(path), Value::Null).await;
        assert_eq!(code, StatusCode::OK, "{package}");
        assert!(
            package["historical_anchors"]
                .as_array()
                .unwrap()
                .iter()
                .any(|item| item["ods_cell_position"] == position && item["citation"] == citation)
        );
        note["editor_json"]["attrs"]["archeaxis_research"]["materials"][0]["citation"]["anchor_id"] =
            anchors[0]["anchor_id"].clone();
        let (code, result) = request(db, Request::post("/api/v1/documents"), note).await;
        assert!(code.is_client_error(), "{result}");
    }
}

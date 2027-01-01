//! Synthetic contract rows test native PDF locator validation, not parser fidelity.
use archeaxis_api::app;
use archeaxis_domain::source::{self, ImportOutcome};
use archeaxis_store_sqlite::init_workspace;
use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tower::ServiceExt;

const TEXT: &str = "第一页中文\n第二页中文\n";

fn digest(raw: &str) -> String {
    format!("{:x}", Sha256::digest(raw.as_bytes()))
}

fn seed(db: &str) -> (String, Value) {
    let mut conn = init_workspace(db).unwrap();
    let raw = b"%PDF synthetic contract original";
    let source_id = match source::import_source(&mut conn, raw, "fixture.pdf", None).unwrap() {
        ImportOutcome::Imported { source_id, .. } | ImportOutcome::Duplicate { source_id, .. } => {
            source_id
        }
    };
    let revision = format!("{:x}", Sha256::digest(raw));
    archeaxis_application::jobs::enqueue(&mut conn, "pdf-job", "pdf", &source_id).unwrap();
    let structure = json!([
        {"kind":"line","path":["page-1","line-1"],"char_start":0,"char_end":6},
        {"kind":"line","path":["page-2","line-2"],"char_start":6,"char_end":12},
    ])
    .to_string();
    let wire = json!({"job_id":"pdf-job","attempt":1,"capability":"pdf.extract",
                      "inputs":[{"sha256":revision,"media_type":"application/pdf"}]})
    .to_string();
    conn.execute("INSERT INTO job_attempts(job_id,attempt,request_id,request_json,state) VALUES('pdf-job',1,'pdf-request',?1,'succeeded')", [&wire]).unwrap();
    conn.execute(
        "UPDATE jobs SET state='succeeded' WHERE job_id='pdf-job'",
        [],
    )
    .unwrap();
    for (kind, content) in [("text", TEXT), ("document_structure", structure.as_str())] {
        let metadata =
            json!({"kind":kind,"sha256":digest(content),"byte_length":content.len()}).to_string();
        conn.execute("INSERT INTO job_outputs(job_id,attempt,kind,metadata_json,content) VALUES('pdf-job',1,?1,?2,?3)", rusqlite::params![kind,metadata,content]).unwrap();
    }
    let body = json!({"revision":revision,"checksum":digest("第二页中文\n"),
                      "position":json!({"type":"pdf_line","kind":"line","job_id":"pdf-job","attempt":1,
                                        "path":["page-2","line-2"],"char_start":6,"char_end":12,
                                        "result_sha256":digest(&structure)}).to_string()});
    (source_id, body)
}

async fn call(db: &str, method: &str, path: &str, payload: Value) -> (StatusCode, Value) {
    let response = app(db)
        .unwrap()
        .oneshot(
            Request::builder()
                .method(method)
                .uri(path)
                .header("x-archeaxis-actor", "human")
                .header("content-type", "application/json")
                .body(if method == "GET" {
                    Body::empty()
                } else {
                    Body::from(payload.to_string())
                })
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

#[tokio::test]
async fn native_pdf_page_line_revalidates_after_reopen_and_never_rewrites_history() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("pdf.sqlite").to_str().unwrap().to_owned();
    let (source, body) = seed(&db);
    let route = format!("/api/v1/sources/{source}/anchors");
    let (status, anchor) = call(&db, "POST", &route, body).await;
    assert_eq!(status, StatusCode::CREATED, "{anchor}");
    let before = call(&db, "GET", &route, Value::Null).await.1;
    let resolve = format!("{route}/{}/resolve", anchor["anchor_id"].as_str().unwrap());
    for _ in 0..2 {
        let (status, result) = call(&db, "GET", &resolve, Value::Null).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(result["status"], "CURRENT");
        assert_eq!(result["scope"], "locator_provenance_only");
        assert_eq!(call(&db, "GET", &route, Value::Null).await.1, before);
    }
    let conn = init_workspace(&db).unwrap();
    conn.execute("INSERT INTO job_attempts(job_id,attempt,request_id,request_json,state) VALUES('pdf-job',2,'later','{}','running')",[]).unwrap();
    assert_eq!(
        call(&db, "GET", &resolve, Value::Null).await.1["status"],
        "STALE"
    );
    assert_eq!(call(&db, "GET", &route, Value::Null).await.1, before);
}

#[tokio::test]
async fn claimed_page_line_span_result_or_checksum_cannot_substitute_for_native_output() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("pdf.sqlite").to_str().unwrap().to_owned();
    let (source, body) = seed(&db);
    let route = format!("/api/v1/sources/{source}/anchors");
    for (field, value) in [
        ("path", json!(["page-1", "line-2"])),
        ("char_start", json!(7)),
        ("char_end", json!(11)),
        ("result_sha256", json!("0".repeat(64))),
        ("kind", json!("bbox")),
        ("attempt", json!(2)),
    ] {
        let mut candidate = body.clone();
        let mut position: Value =
            serde_json::from_str(candidate["position"].as_str().unwrap()).unwrap();
        position[field] = value;
        candidate["position"] = json!(position.to_string());
        assert_eq!(
            call(&db, "POST", &route, candidate).await.0,
            StatusCode::BAD_REQUEST,
            "{field}"
        );
    }
    let mut wrong = body;
    wrong["checksum"] = json!("0".repeat(64));
    assert_eq!(
        call(&db, "POST", &route, wrong).await.0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        call(&db, "GET", &route, Value::Null).await.1["anchors"],
        json!([])
    );
}

#[tokio::test]
async fn tampered_output_metadata_or_foreign_capability_is_refused() {
    for tamper in ["text", "document_structure", "request"] {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("pdf.sqlite").to_str().unwrap().to_owned();
        let (source, body) = seed(&db);
        let route = format!("/api/v1/sources/{source}/anchors");
        let (status, anchor) = call(&db, "POST", &route, body.clone()).await;
        assert_eq!(status, StatusCode::CREATED, "{anchor}");
        let historical = call(&db, "GET", &route, Value::Null).await.1;
        let conn = init_workspace(&db).unwrap();
        if tamper == "request" {
            let wire: String = conn
                .query_row(
                    "SELECT request_json FROM job_attempts WHERE job_id='pdf-job'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            let mut request: Value = serde_json::from_str(&wire).unwrap();
            request["capability"] = json!("text.extract");
            conn.execute(
                "UPDATE job_attempts SET request_json=?1 WHERE job_id='pdf-job'",
                [request.to_string()],
            )
            .unwrap();
        } else {
            conn.execute(
                "UPDATE job_outputs SET metadata_json='{}' WHERE kind=?1",
                [tamper],
            )
            .unwrap();
        }
        assert_eq!(
            call(&db, "POST", &route, body).await.0,
            StatusCode::BAD_REQUEST,
            "{tamper}"
        );
        let resolve = format!("{route}/{}/resolve", anchor["anchor_id"].as_str().unwrap());
        assert_eq!(
            call(&db, "GET", &resolve, Value::Null).await.1["status"],
            "STALE"
        );
        assert_eq!(call(&db, "GET", &route, Value::Null).await.1, historical);
    }
}


// These rows exercise the actual Core store/HTTP contract. They are synthetic
// qualified receipt facts, not a new parser or native PDFium acceptance.
fn add_page_receipt(db: &str, revision: &str) {
    // Exact value from archeaxis_sidecar_protocol::worker::PDFIUM_COORDINATE_SCHEMA.
    let coordinate = "aaos-pdf-crop-top-left-unrotated-v1";
    let engine = "pdfium-pdfplumber-geometry-v2";
    let version = "5.12.1+152.0.7947.0+0.11.10+20260107+geometry.1";
    let pages: Vec<Value> = (1..=2).map(|page| json!({"page":page,"chars":5,"page_geometry":{
        "schema":coordinate,"unit":"pdf-point-user-unit-1","origin":"unrotated effective CropBox top-left",
        "media_box":[0,0,192,240],"declared_crop_box":[0,0,192,240],
        "effective_crop_box":[0,0,192,240],"rotation_clockwise_degrees":0,
        "unrotated_size_pt":[192,240],"display_size_pt":[192,240]
    }})).collect();
    let loss = json!({"engine":engine,"engine_version":version,"params":{
        "runtime_dependency":{"name":"pypdfium2+pdfplumber+pdfminer-six","status":"AVAILABLE","version":version},
        "runtime_components":{"pypdfium2":"5.12.1","pdfplumber":"0.11.10","pdfminer-six":"20260107","native_pdfium":"152.0.7947.0"},
        "source_sha256":revision,"coordinate_schema":coordinate,"pages":2,"pages_without_text":[],
        "structure":{"page_facts":pages,"embedded_annotations":{"coordinate_schema":coordinate,"items":[]},
            "ocr_candidates":[],"ocr_candidate_count":0,"ocr_render":{"dpi":150}}
    }}).to_string();
    let metadata = json!({"kind":"loss_report","sha256":digest(&loss),"byte_length":loss.len()}).to_string();
    let conn=init_workspace(db).unwrap();
    conn.execute("INSERT INTO job_outputs(job_id,attempt,kind,metadata_json,content)
        VALUES('pdf-job',1,'loss_report',?1,?2)",rusqlite::params![metadata,loss]).unwrap();
}

#[tokio::test]
async fn fixed_pdf_page_bookmark_requires_full_receipt_and_reopens_without_overwrite() {
    let dir=tempfile::tempdir().unwrap();
    let db=dir.path().join("pdf-page.sqlite").to_str().unwrap().to_owned();
    let (source,old)=seed(&db);
    let revision=old["revision"].as_str().unwrap();
    add_page_receipt(&db,revision);
    let route="/api/v1/reading-place";
    let query=format!("{route}?source_id={source}&source_revision={revision}");
    let (_, empty)=call(&db,"GET",route,Value::Null).await;
    assert_eq!(empty["status"],"no_place");
    assert_eq!(call(&db,"GET",&query,Value::Null).await,(StatusCode::OK,
        json!({"source_id":source,"source_revision":revision,"page_count":2})));
    assert_eq!(call(&db,"GET",route,Value::Null).await.1,empty);
    let write=json!({"workspace_id":empty["workspace_id"],"restore_epoch":empty["restore_epoch"],
        "expected_revision":0,"place":{"kind":"pdf_page","source_id":source,"source_revision":revision,"page":2}});
    let (status,saved)=call(&db,"PUT",route,write.clone()).await;
    assert_eq!(status,StatusCode::OK,"{saved}");
    assert_eq!(saved["status"],"resumable");
    assert_eq!(saved["locator"],json!({"type":"pdf_page","source_revision":revision,"page":2,"page_count":2}));
    for _ in 0..2 {
        assert_eq!(call(&db,"GET",route,Value::Null).await.1,saved);
    }
    for (field,bad) in [("page",json!(0)),("page",json!(3)),("source_revision",json!("0".repeat(64)))] {
        let mut invalid=write.clone(); invalid["expected_revision"]=json!(1); invalid["place"][field]=bad;
        assert_eq!(call(&db,"PUT",route,invalid).await.0,StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(call(&db,"GET",route,Value::Null).await.1,saved);
    }
    let conn=init_workspace(&db).unwrap();
    conn.execute("UPDATE job_outputs SET metadata_json='{}' WHERE kind='loss_report'",[]).unwrap();
    assert_eq!(call(&db,"GET",&query,Value::Null).await.0,StatusCode::UNPROCESSABLE_ENTITY);
    let invalid=call(&db,"GET",route,Value::Null).await.1;
    assert_eq!(invalid["status"],"locator_invalid");
    assert_eq!(invalid["place"],saved["place"]);
    assert_eq!(invalid["saved_at"],saved["saved_at"]);
    assert_eq!(invalid["revision"],saved["revision"]);
}

#[tokio::test]
async fn absent_page_inventory_preserves_existing_line_anchor_bookmark() {
    let dir=tempfile::tempdir().unwrap();
    let db=dir.path().join("pdf-line-only.sqlite").to_str().unwrap().to_owned();
    let (source,old)=seed(&db);
    let revision=old["revision"].as_str().unwrap().to_owned();
    let route="/api/v1/reading-place";
    let anchor_route=format!("/api/v1/sources/{source}/anchors");
    let (status,anchor)=call(&db,"POST",&anchor_route,old).await;
    assert_eq!(status,StatusCode::CREATED);
    let (_,empty)=call(&db,"GET",route,Value::Null).await;
    let mut write=json!({"workspace_id":empty["workspace_id"],"restore_epoch":empty["restore_epoch"],
        "expected_revision":0,"place":{"kind":"source","source_id":source,"source_revision":revision,"anchor_id":anchor["anchor_id"]}});
    let (status,line)=call(&db,"PUT",route,write.clone()).await;
    assert_eq!(status,StatusCode::OK,"{line}");
    assert_eq!(line["locator"]["type"],"pdf_line");
    assert_eq!(call(&db,"GET",&format!("{route}?source_id={source}&source_revision={revision}"),Value::Null).await.0,StatusCode::UNPROCESSABLE_ENTITY);
    write["expected_revision"]=json!(1);
    write["place"]=json!({"kind":"pdf_page","source_id":source,"source_revision":revision,"page":2});
    assert_eq!(call(&db,"PUT",route,write).await.0,StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(call(&db,"GET",route,Value::Null).await.1,line);
}


#[tokio::test]
async fn incomplete_newer_succeeded_pdf_job_does_not_fall_back_to_older_receipt() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("pdf-newer-no-proof.sqlite").to_str().unwrap().to_owned();
    let (source, old) = seed(&db);
    let revision = old["revision"].as_str().unwrap();
    add_page_receipt(&db, revision);
    let route = "/api/v1/reading-place";
    let query = format!("{route}?source_id={source}&source_revision={revision}");
    let (_, empty) = call(&db, "GET", route, Value::Null).await;
    let write = json!({"workspace_id":empty["workspace_id"],"restore_epoch":empty["restore_epoch"],
        "expected_revision":0,"place":{"kind":"pdf_page","source_id":source,"source_revision":revision,"page":2}});
    let (status, saved) = call(&db, "PUT", route, write.clone()).await;
    assert_eq!(status, StatusCode::OK);
    let mut conn = init_workspace(&db).unwrap();
    archeaxis_application::jobs::enqueue(&mut conn, "pdf-job-later", "pdf", &source).unwrap();
    // A merely queued job does not invalidate the prior succeeded receipt.
    assert_eq!(call(&db, "GET", &query, Value::Null).await.0, StatusCode::OK);
    // The legacy completion path can succeed without a managed attempt/output.
    archeaxis_application::jobs::complete(&mut conn, "pdf-job-later", "legacy", TEXT, None).unwrap();
    assert_eq!(call(&db, "GET", &query, Value::Null).await.0,
        StatusCode::UNPROCESSABLE_ENTITY);
    let invalid = call(&db, "GET", route, Value::Null).await.1;
    assert_eq!(invalid["status"], "locator_invalid");
    assert_eq!(invalid["place"], saved["place"]);
    assert_eq!(invalid["revision"], saved["revision"]);
    assert_eq!(invalid["saved_at"], saved["saved_at"]);
    // A newer declared succeeded attempt with only its loss output missing must
    // likewise not fall through the JOIN to the older valid job.
    conn.execute("INSERT INTO job_attempts(job_id,attempt,request_id,request_json,state)
        VALUES('pdf-job-later',1,'pdf-later-request','{}','succeeded')", []).unwrap();
    assert_eq!(call(&db, "GET", &query, Value::Null).await.0,
        StatusCode::UNPROCESSABLE_ENTITY);
    let mut retry = write;
    retry["expected_revision"] = json!(1);
    assert_eq!(call(&db, "PUT", route, retry).await.0, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(call(&db, "GET", route, Value::Null).await.1, invalid);
}

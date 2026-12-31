use archeaxis_sidecar_protocol::worker::{Request, decode_hello, decode_response};
use serde_json::{Value, json};

fn request() -> Request {
    Request::text("request-1", "job-1", 2, &"a".repeat(64), "text/plain", 5000).unwrap()
}
fn hello() -> Value {
    json!({"schema":"archeaxis.worker-hello/v1","type":"hello",
        "protocol":{"major":1,"min_minor":0,"max_minor":0},
        "worker":{"name":"python-worker-text","version":"0.1.0"},
        "capabilities":["text.extract"],
        "schemas":["archeaxis.text/v1","archeaxis.document-structure/v1","archeaxis.loss-receipt/v1"]})
}
fn response() -> Value {
    let outputs: Vec<Value> = [ ("text", "archeaxis.text/v1", "text/plain; charset=utf-8"),
        ("document_structure", "archeaxis.document-structure/v1", "application/json"),
        ("loss_report", "archeaxis.loss-receipt/v1", "application/json") ].into_iter().map(|(kind,schema,media)|
        json!({"kind":kind,"uri":format!("job://output/{}", "b".repeat(64)),"sha256":"b".repeat(64),
            "media_type":media,"byte_length":12,"schema":schema,"authority_effect":"candidate_or_measurement_only"})
    ).collect();
    json!({"schema":"archeaxis.worker-response/v1","type":"job_result","request_id":"request-1",
        "job_id":"job-1","attempt":2,"protocol_minor":0,"status":"succeeded", "outputs":outputs,
        "measurements":{},"warnings":[],"error":null})
}

#[test]
fn handshake_requires_supported_versions_and_actual_text_capability() {
    assert!(decode_hello(&hello().to_string()).is_ok());
    for pointer in ["/protocol/major", "/protocol/min_minor"] {
        let mut frame = hello();
        *frame.pointer_mut(pointer).unwrap() = json!(9);
        assert!(decode_hello(&frame.to_string()).is_err(), "{pointer}");
    }
    for field in ["capabilities", "schemas"] {
        let mut frame = hello();
        frame[field] = json!([]);
        assert!(decode_hello(&frame.to_string()).is_err(), "{field}");
    }
    let mut frame = hello();
    frame["protocol"]["unknown"] = json!(true);
    assert!(decode_hello(&frame.to_string()).is_err());
}

#[test]
fn result_identity_and_full_output_set_cannot_be_forged_or_dropped() {
    let req = request();
    let decoded = decode_response(&response().to_string(), &req).unwrap();
    assert_eq!(decoded.outputs.len(), 3);
    for (pointer, value) in [
        ("/attempt", json!(1)),
        ("/request_id", json!("other")),
        ("/job_id", json!("other")),
        ("/protocol_minor", json!(1)),
        ("/outputs/0/uri", json!("job://output/../../outside")),
        ("/outputs/0/sha256", json!("a".repeat(64))),
        ("/outputs/0/authority_effect", json!("accepted")),
        ("/outputs/0/schema", json!("archeaxis.text/v2")),
        ("/outputs/0/byte_length", json!(-1)),
        (
            "/error",
            json!({"code":"X","message":"bad","retryable":false}),
        ),
    ] {
        let mut frame = response();
        *frame.pointer_mut(pointer).unwrap() = value;
        assert!(
            decode_response(&frame.to_string(), &req).is_err(),
            "{pointer}"
        );
    }
    let mut frame = response();
    frame["outputs"].as_array_mut().unwrap().pop();
    assert!(decode_response(&frame.to_string(), &req).is_err());
    frame = response();
    frame["outputs"][1] = frame["outputs"][0].clone();
    assert!(decode_response(&frame.to_string(), &req).is_err());
    frame = response();
    frame.as_object_mut().unwrap().remove("error");
    assert!(decode_response(&frame.to_string(), &req).is_err());
}

#[test]
fn errors_are_explicit_and_unknown_duplicate_or_oversized_frames_fail() {
    let req = request();
    let mut frame = response();
    frame["status"] = json!("rejected");
    frame["outputs"] = json!([]);
    frame["error"] = json!({"code":"AAK-VAL-001","message":"bad request","retryable":false});
    assert!(decode_response(&frame.to_string(), &req).is_ok());
    frame["error"]["retryable"] = json!(true);
    assert!(decode_response(&frame.to_string(), &req).is_err());
    frame = response();
    frame["unknown"] = json!(0);
    assert!(decode_response(&frame.to_string(), &req).is_err());
    let text = response().to_string().replacen("{", "{\"attempt\":2,", 1);
    assert!(decode_response(&text, &req).is_err());
    assert!(decode_response(&" ".repeat(1024 * 1024 + 1), &req).is_err());
    assert!(Request::text("r", "j", 0, &"a".repeat(64), "text/plain", 1).is_err());
    assert!(Request::text("r", "j", 1, "../path", "text/plain", 1).is_err());
}

#[test]
fn schema_integer_spellings_and_failed_terminal_shape_are_checked() {
    let hello = hello()
        .to_string()
        .replace("\"major\":1", "\"major\":1.0")
        .replace("\"min_minor\":0", "\"min_minor\":0e0");
    assert!(decode_hello(&hello).is_ok());
    let req = request();
    let wire = response()
        .to_string()
        .replace("\"attempt\":2", "\"attempt\":2.0")
        .replace("\"byte_length\":12", "\"byte_length\":12e0");
    assert!(decode_response(&wire, &req).is_ok());
    for value in [json!(1.5), json!(null), json!(9_007_199_254_740_992_u64)] {
        let mut frame = response();
        frame["outputs"][0]["byte_length"] = value;
        assert!(decode_response(&frame.to_string(), &req).is_err());
    }
    let mut frame = response();
    frame["status"] = json!("failed");
    assert!(decode_response(&frame.to_string(), &req).is_err());
    frame["error"] = json!({"code":"AAK-WORKER-003","message":"parser failed","retryable":true});
    assert!(decode_response(&frame.to_string(), &req).is_err());
    frame["outputs"] = json!([]);
    assert!(decode_response(&frame.to_string(), &req).is_ok());
}

#[test]
fn splitting_is_the_only_parameter_a_request_may_carry() {
    use archeaxis_sidecar_protocol::worker::Request;
    // Only the transcribing capability has a bounded unit of work, so only it may carry this.
    // Every other route keeps the empty-parameters invariant the protocol was built on.
    let text = Request::text("r", "j", 1, &"a".repeat(64), "text/plain", 5000).unwrap();
    assert!(text.splitting("staging").is_err());

    let media = || {
        Request::job(
            "r",
            "j",
            1,
            "media.transcribe",
            &"a".repeat(64),
            "audio/mpeg",
            5000,
        )
        .unwrap()
    };
    assert!(media().parameters.is_empty());
    let split = media().splitting(r"C:\staging\windows\job-1").unwrap();
    assert_eq!(split.parameters["split"], json!(true));
    assert_eq!(
        split.parameters["staging"],
        json!(r"C:\staging\windows\job-1")
    );
    // Neither an ffmpeg path nor a window list rides the request: the transport resolves the
    // declared engine, and the worker derives the plan from the file's own duration, so a request
    // can neither name an arbitrary executable nor describe a plan that drops audio.
    assert!(!split.parameters.contains_key("ffmpeg"));
    assert!(!split.parameters.contains_key("window"));
    assert!(media().splitting("  ").is_err());
}

#[test]
fn pdf_runtime_dependency_is_bounded_and_required_only_for_pdf_admission() {
    let legacy = decode_hello(&hello().to_string()).unwrap();
    assert!(legacy.require_runtime_dependency("text.extract").is_ok());
    assert_eq!(
        legacy.require_runtime_dependency("pdf.extract"),
        Err("PDF_DEPENDENCY_UNOBSERVED")
    );
    for (status, version, reason) in [
        ("MISSING", Value::Null, Some("PDF_DEPENDENCY_MISSING")),
        (
            "VERSION_UNKNOWN",
            Value::Null,
            Some("PDF_DEPENDENCY_VERSION_UNKNOWN"),
        ),
        (
            "IMPORT_FAILED",
            Value::Null,
            Some("PDF_DEPENDENCY_IMPORT_FAILED"),
        ),
        ("AVAILABLE", json!("1.28.2"), None),
    ] {
        let mut value = hello();
        value["runtime_dependency"] = json!({"name":"pymupdf","status":status,"version":version});
        let decoded = decode_hello(&value.to_string()).unwrap();
        assert_eq!(
            decoded.require_runtime_dependency("pdf.extract").err(),
            reason
        );
    }
    for dependency in [
        Value::Null,
        json!({"name":"pymupdf","status":"AVAILABLE","version":null}),
        json!({"name":"pymupdf","status":"AVAILABLE","version":"pymupdf"}),
        json!({"name":"pymupdf","status":"AVAILABLE","version":"1.0\n"}),
        json!({"name":"pymupdf","status":"AVAILABLE","version":format!("{}\n", "1".repeat(64))}),
        json!({"name":"pymupdf","status":"MISSING","version":"1.0"}),
        json!({"name":"other","status":"AVAILABLE","version":"1.0"}),
        json!({"name":"pymupdf","status":"MISSING"}),
        json!({"name":"pymupdf","status":"MISSING","version":null,"extra":true}),
    ] {
        let mut value = hello();
        value["runtime_dependency"] = dependency;
        assert!(decode_hello(&value.to_string()).is_err(), "{value}");
    }
}

#[test]
fn pdfium_hello_requires_the_exact_new_worker_dependency_and_version() {
    use archeaxis_sidecar_protocol::worker::{
        PDFIUM_DEPENDENCY_NAME, PDFIUM_ENGINE, PDFIUM_ENGINE_VERSION, PDFIUM_WORKER_IDENTITY,
    };
    let mut value = hello();
    value["worker"]["name"] = json!(PDFIUM_WORKER_IDENTITY);
    value["worker"]["version"] = json!("1");
    value["capabilities"] = json!(["pdf.extract"]);
    value["runtime_dependency"] =
        json!({"name":PDFIUM_DEPENDENCY_NAME,"status":"AVAILABLE","version":PDFIUM_ENGINE_VERSION});
    let decoded = decode_hello(&value.to_string()).unwrap();
    assert!(decoded.require_runtime_dependency("pdf.extract").is_ok());
    assert_eq!(
        decoded.runtime_dependency.unwrap().pdf_engine(),
        Some(PDFIUM_ENGINE)
    );
    for (name, version) in [("pymupdf", "1.28.2"), (PDFIUM_DEPENDENCY_NAME, "5.12.1")] {
        let mut changed = value.clone();
        changed["runtime_dependency"]["name"] = json!(name);
        changed["runtime_dependency"]["version"] = json!(version);
        assert!(decode_hello(&changed.to_string()).is_err());
    }
    let mut altered = value.clone();
    altered["worker"]["name"] = json!("python-worker-pdf-ndjson");
    assert!(decode_hello(&altered.to_string()).is_err());
    altered = value.clone();
    altered["capabilities"] = json!(["pdf.extract", "text.extract"]);
    assert!(decode_hello(&altered.to_string()).is_err());
    value["runtime_dependency"]["status"] = json!("VERSION_UNKNOWN");
    value["runtime_dependency"]["version"] = Value::Null;
    let decoded = decode_hello(&value.to_string()).unwrap();
    assert_eq!(
        decoded.require_runtime_dependency("pdf.extract"),
        Err("PDF_DEPENDENCY_VERSION_UNKNOWN")
    );
}

#[test]
fn pdfium_requires_protocol_worker_v1_even_for_a_health_check() {
    use archeaxis_sidecar_protocol::worker::{
        PDFIUM_DEPENDENCY_NAME, PDFIUM_ENGINE_VERSION, PDFIUM_WORKER_IDENTITY,
    };
    let mut value = hello();
    value["worker"] = json!({"name":PDFIUM_WORKER_IDENTITY,"version":"2"});
    value["capabilities"] = json!(["pdf.extract"]);
    value["runtime_dependency"] =
        json!({"name":PDFIUM_DEPENDENCY_NAME,"status":"AVAILABLE","version":PDFIUM_ENGINE_VERSION});
    assert!(decode_hello(&value.to_string()).is_err());
}

#[test]
fn a_composite_pdfium_version_cannot_qualify_a_legacy_hello() {
    use archeaxis_sidecar_protocol::worker::PDFIUM_ENGINE_VERSION;
    let mut value = hello();
    value["worker"] = json!({"name":"python-worker-pdf-ndjson","version":"1"});
    value["capabilities"] = json!(["pdf.extract"]);
    value["runtime_dependency"] =
        json!({"name":"pymupdf","status":"AVAILABLE","version":PDFIUM_ENGINE_VERSION});
    assert!(decode_hello(&value.to_string()).is_err());
}

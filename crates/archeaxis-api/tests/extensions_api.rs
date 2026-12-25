//! B08: real Core HTTP reads for the typed worker-extension manifest registry.
//!
//! These tests build the real router over a real SQLite workspace (`Executor::open_routes`) and
//! read `/api/v1/extensions` back. The evidence they assert is about *registration*:
//!
//! * manifests come from the routes this executor registered, not from every worker a checkout
//!   contains;
//! * the declared identity matches the actual worker file bytes, the real route manifest, the real
//!   capability map, the real worker-protocol contract and the real dependency lock;
//! * a duplicate registration, a missing worker file, an undeclared capability and a worker that
//!   belongs to another capability are rejected with bounded codes and shown in `rejected[]`;
//! * reading the registry starts nothing: no worker is spawned and no job is run.
//!
//! They do NOT claim any worker executed, that health was observed, or that a license was reviewed.

use archeaxis_application::executor::Executor;
use axum::{Router, body::Body, http::Request};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use tower::ServiceExt;

fn repo() -> PathBuf {
    let resolved = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .unwrap();
    let text = resolved.to_string_lossy();
    match text.strip_prefix(r"\\?\") {
        Some(stripped) => PathBuf::from(stripped),
        None => resolved,
    }
}

fn workers(relative: &str) -> PathBuf {
    repo()
        .join("services")
        .join("python-workers")
        .join(relative)
}

fn sha256_file(path: &Path) -> (String, u64) {
    let bytes = std::fs::read(path).unwrap_or_else(|_| panic!("read {}", path.display()));
    let digest = Sha256::digest(&bytes);
    let mut hex = String::with_capacity(64);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(hex, "{byte:02x}");
    }
    (hex, bytes.len() as u64)
}

async fn core(dir: &Path, extras: &[(&str, PathBuf)]) -> Router {
    let python = std::env::var_os("ARCHEAXIS_PYTHON").expect("canonical runner");
    let text_worker = workers("transport/text_ndjson.py");
    let executor = Executor::open_routes(
        &dir.join("db.sqlite"),
        &dir.join("staging"),
        Path::new(&python),
        &text_worker,
        extras,
    )
    .await
    .unwrap();
    archeaxis_api::runtime::router(executor)
}

async fn get(router: &Router, path: &str) -> (u16, Value) {
    let response = router
        .clone()
        .oneshot(Request::builder().uri(path).body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = response.status().as_u16();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn get_text(router: &Router, path: &str) -> (u16, String) {
    let response = router
        .clone()
        .oneshot(Request::builder().uri(path).body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = response.status().as_u16();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    (status, String::from_utf8_lossy(&bytes).to_string())
}

fn schema() -> Value {
    serde_json::from_str(include_str!(
        "../../../packages/contracts/v1/extension-manifest.schema.json"
    ))
    .unwrap()
}

fn sorted_keys(value: &Value) -> Vec<String> {
    let mut keys: Vec<String> = value.as_object().expect("object").keys().cloned().collect();
    keys.sort();
    keys
}

fn schema_keys(schema: &Value, definition: &str) -> Vec<String> {
    let mut keys: Vec<String> = schema["$defs"][definition]["properties"]
        .as_object()
        .unwrap_or_else(|| panic!("{definition} properties"))
        .keys()
        .cloned()
        .collect();
    keys.sort();
    keys
}

fn extension<'a>(body: &'a Value, id: &str) -> &'a Value {
    body["extensions"]
        .as_array()
        .expect("extensions array")
        .iter()
        .find(|manifest| manifest["extension_id"] == id)
        .unwrap_or_else(|| panic!("no admitted manifest {id} in {body}"))
}

#[tokio::test]
async fn registered_routes_are_projected_as_typed_manifests_bound_to_real_files() {
    let dir = tempfile::tempdir().unwrap();
    let pdf = workers("document/worker_pdf.py");
    let caption = workers("vision/worker_caption.py");
    let router = core(
        dir.path(),
        &[
            ("pdf.extract", pdf.clone()),
            ("image.caption", caption.clone()),
        ],
    )
    .await;

    let (status, body) = get(&router, "/api/v1/extensions").await;
    assert_eq!(status, 200, "{body}");
    assert_eq!(body["schema"], "archeaxis.extensions/v1");
    assert_eq!(body["manifest_schema"], "archeaxis.extension-manifest/v1");
    assert_eq!(body["read_only"], true);
    assert_eq!(body["execution_verified"], false);
    // The built-in text route plus the two routes this executor registered; not every route a
    // checkout happens to contain.
    assert_eq!(body["count"], 3, "{body}");
    assert_eq!(body["rejected_count"], 0, "{body}");
    let ids: Vec<&str> = body["extensions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|manifest| manifest["extension_id"].as_str().unwrap())
        .collect();
    assert_eq!(
        ids,
        vec![
            "worker.text.extract",
            "worker.pdf.extract",
            "worker.image.caption"
        ]
    );
    assert_eq!(sorted_keys(&body), schema_keys(&schema(), "ListResponse"));

    // Every admitted manifest is bound to the exact bytes of the worker it names.
    for (id, relative) in [
        ("worker.pdf.extract", "document/worker_pdf.py"),
        ("worker.image.caption", "vision/worker_caption.py"),
        ("worker.text.extract", "transport/text_ndjson.py"),
    ] {
        let manifest = extension(&body, id);
        let path = workers(relative);
        let (sha, bytes) = sha256_file(&path);
        assert_eq!(manifest["schema"], "archeaxis.extension-manifest/v1");
        assert_eq!(manifest["manifest_version"], 1);
        assert_eq!(manifest["kind"], "worker");
        assert_eq!(manifest["publisher"], "archeaxis-first-party");
        assert_eq!(manifest["source"]["sha256"], sha, "{id}");
        assert_eq!(manifest["source"]["bytes"], bytes, "{id}");
        assert_eq!(
            manifest["source"]["path"],
            format!("services/python-workers/{relative}"),
            "{id}"
        );
        assert_eq!(manifest["source"]["path_basis"], "repository-relative");
        assert_eq!(
            manifest["version"],
            format!("0.0.0+sha256.{}", &sha[..12]),
            "{id}"
        );
        assert_eq!(manifest["route"]["registered_by"], "launch");
        assert_eq!(
            manifest["route"]["declaration_path"],
            "services/python-workers/routes.json"
        );
        assert_eq!(manifest["permissions"]["grants_execution"], false);
        assert_eq!(
            manifest["permissions"]["grants_knowledge_acceptance"],
            false
        );
        assert_eq!(
            manifest["permissions"]["canonical_writer"],
            "rust_core_only"
        );
        assert_eq!(manifest["permissions"]["network"], "NOT_DECLARED_PER_ROUTE");
        assert_eq!(manifest["evidence"]["execution_verified"], false);
        assert_eq!(manifest["evidence"]["health_observed"], false);
        assert_eq!(
            manifest["license"],
            json!({"expression": null, "review": "UNVERIFIED"})
        );
        assert_eq!(manifest["allowed_actions"], json!(["health.observe"]));
        assert_eq!(
            manifest["fallback"],
            json!({"mode": "unavailable", "automatic": false})
        );
        assert_eq!(manifest["migration"]["canonical_data_migration"], false);
        assert_eq!(manifest["lifecycle"]["cancel"], "host_propagated");
        assert_eq!(
            manifest["lifecycle"]["unknown_result"],
            "preserve_unknown_no_auto_retry"
        );
        // The host really is the running build; the range is anchored on its API version.
        let host = &manifest["host"];
        assert_eq!(host["host_id"], "archeaxis-core");
        assert_eq!(host["api_version"], env!("CARGO_PKG_VERSION"));
        assert_eq!(
            host["platform"],
            format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH)
        );
        assert_eq!(
            manifest["compatibility"]["platforms"],
            json!([host["platform"]])
        );
        assert_eq!(
            manifest["compatibility"]["api_range"]["minimum"],
            env!("CARGO_PKG_VERSION")
        );
        assert_eq!(
            manifest["compatibility"]["api_range"]["maximum_exclusive"],
            "1.0.0"
        );
        assert_eq!(sorted_keys(manifest), schema_keys(&schema(), "Manifest"));
    }

    // The pdf manifest joins the existing CAP reference, the route manifest, the capability map,
    // the worker-protocol contract and the dependency lock — each by a real file hash.
    let pdf_manifest = extension(&body, "worker.pdf.extract");
    let (routes_sha, _) = sha256_file(&workers("routes.json"));
    let (map_sha, _) = sha256_file(&repo().join("config/capability-map.v1.json"));
    let (contract_sha, _) =
        sha256_file(&repo().join("packages/contracts/v1/worker-protocol.schema.json"));
    let (lock_sha, _) = sha256_file(&repo().join("uv.lock"));
    let (pdf_sha, _) = sha256_file(&pdf);
    assert_eq!(pdf_manifest["route"]["capability"], "pdf.extract");
    assert_eq!(pdf_manifest["route"]["default_route"], false);
    assert_eq!(pdf_manifest["route"]["declared_in_route_manifest"], true);
    assert_eq!(
        pdf_manifest["route"]["declared_worker"],
        "document/worker_pdf.py"
    );
    assert_eq!(pdf_manifest["route"]["declaration_sha256"], routes_sha);
    assert_eq!(pdf_manifest["route"]["site_packages"], true);
    assert_eq!(pdf_manifest["refs"]["capability_ids"], json!(["CAP-0020"]));
    assert_eq!(pdf_manifest["refs"]["future_ids"], json!([]));
    assert_eq!(
        pdf_manifest["refs"]["capability_map"],
        json!({"path": "config/capability-map.v1.json", "sha256": map_sha})
    );
    assert_eq!(
        pdf_manifest["io"]["contract"],
        json!({"path": "packages/contracts/v1/worker-protocol.schema.json", "sha256": contract_sha})
    );
    let mut dependencies: Vec<(String, String, Option<String>)> = pdf_manifest["dependencies"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| {
            (
                row["kind"].as_str().unwrap().to_string(),
                row["id"].as_str().unwrap().to_string(),
                row["sha256"].as_str().map(str::to_string),
            )
        })
        .collect();
    dependencies.sort_by(|a, b| a.0.cmp(&b.0));
    let expected = vec![
        (
            "capability_map".to_string(),
            "config/capability-map.v1.json".to_string(),
            Some(map_sha.clone()),
        ),
        (
            "dependency_lock".to_string(),
            "uv.lock".to_string(),
            Some(lock_sha.clone()),
        ),
        ("python_interpreter".to_string(), "python".to_string(), None),
        (
            "route_manifest".to_string(),
            "services/python-workers/routes.json".to_string(),
            Some(routes_sha.clone()),
        ),
        (
            "worker_protocol".to_string(),
            "packages/contracts/v1/worker-protocol.schema.json".to_string(),
            Some(contract_sha.clone()),
        ),
        (
            "worker_source".to_string(),
            "services/python-workers/document/worker_pdf.py".to_string(),
            Some(pdf_sha.clone()),
        ),
    ];
    let mut expected = expected;
    expected.sort_by(|a, b| a.0.cmp(&b.0));
    assert_eq!(dependencies, expected, "{pdf_manifest}");

    // The default text route is Core-declared, not listed in routes.json, and has no CAP row.
    let text_manifest = extension(&body, "worker.text.extract");
    assert_eq!(text_manifest["route"]["capability"], "text.extract");
    assert_eq!(text_manifest["route"]["default_route"], true);
    assert_eq!(text_manifest["route"]["declared_in_route_manifest"], false);
    assert_eq!(text_manifest["route"]["declared_worker"], Value::Null);
    assert_eq!(text_manifest["refs"]["capability_ids"], json!([]));
    assert_eq!(text_manifest["route"]["declaration_sha256"], routes_sha);

    // Single detail read returns the same manifest the list returned.
    let (status, detail) = get(&router, "/api/v1/extensions/worker.pdf.extract").await;
    assert_eq!(status, 200, "{detail}");
    assert_eq!(detail["schema"], "archeaxis.extension/v1");
    assert_eq!(detail["read_only"], true);
    assert_eq!(detail["execution_verified"], false);
    assert_eq!(&detail["extension"], pdf_manifest);
    assert_eq!(
        sorted_keys(&detail),
        schema_keys(&schema(), "DetailResponse")
    );

    // A near miss is a 404, not the nearest manifest.
    let (status, text) = get_text(&router, "/api/v1/extensions/worker.pdf").await;
    assert_eq!(status, 404, "{text}");
    assert!(
        text.contains("no extension is registered as worker.pdf"),
        "{text}"
    );
}

#[tokio::test]
async fn rejections_are_reported_with_bounded_codes_instead_of_being_dropped() {
    let dir = tempfile::tempdir().unwrap();
    let pdf = workers("document/worker_pdf.py");
    let missing = dir.path().join("does-not-exist-worker.py");
    let extras = vec![
        // Same capability registered twice: the second must not replace or duplicate the first.
        ("pdf.extract", pdf.clone()),
        ("pdf.extract", pdf.clone()),
        // A route whose worker file does not exist.
        ("media.transcribe", missing),
        // A capability the route manifest does not declare at all.
        ("custom.thing", pdf.clone()),
        // A declared capability pointed at another capability's worker.
        ("image.caption", pdf.clone()),
    ];
    let router = core(dir.path(), &extras).await;

    let (status, body) = get(&router, "/api/v1/extensions").await;
    assert_eq!(status, 200, "{body}");
    assert_eq!(body["read_only"], true);
    assert_eq!(body["execution_verified"], false);
    // The default text route and the first pdf registration survive; nothing invalid is dropped
    // silently — every refused registration is listed with a bounded code.
    assert_eq!(body["count"], 2, "{body}");
    assert_eq!(body["rejected_count"], 4, "{body}");
    assert!(extension(&body, "worker.text.extract")["source"]["sha256"].is_string());
    assert!(extension(&body, "worker.pdf.extract")["source"]["sha256"].is_string());
    let rejected: Vec<(String, String)> = body["rejected"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| {
            (
                row["capability"].as_str().unwrap().to_string(),
                row["code"].as_str().unwrap().to_string(),
            )
        })
        .collect();
    for (capability, code) in [
        ("pdf.extract", "EXT_DUPLICATE"),
        ("media.transcribe", "EXT_WORKER_MISSING"),
        ("custom.thing", "EXT_ROUTE_UNDECLARED"),
        ("image.caption", "EXT_ROUTE_DECLARATION_MISMATCH"),
    ] {
        assert!(
            rejected
                .iter()
                .any(|(name, actual)| name == capability && actual == code),
            "expected {capability} -> {code}, got {rejected:?}"
        );
    }
    for row in body["rejected"].as_array().unwrap() {
        assert_eq!(sorted_keys(row), schema_keys(&schema(), "Rejected"));
    }

    // A rejected registration is not readable as an admitted manifest; the detail answer names the
    // admission code instead of pretending the extension is 404-unknown or healthy.
    let (status, detail) = get(&router, "/api/v1/extensions/worker.media.transcribe").await;
    assert_eq!(status, 409, "{detail}");
    assert_eq!(detail["schema"], "archeaxis.extension-refusal/v1");
    assert_eq!(detail["code"], "EXTENSION_NOT_ADMITTED");
    assert_eq!(detail["admission_code"], "EXT_WORKER_MISSING");
    assert_eq!(sorted_keys(&detail), schema_keys(&schema(), "Refusal"));

    let (status, detail) = get(&router, "/api/v1/extensions/worker.custom.thing").await;
    assert_eq!(status, 409, "{detail}");
    assert_eq!(detail["admission_code"], "EXT_ROUTE_UNDECLARED");

    let (status, detail) = get(&router, "/api/v1/extensions/worker.image.caption").await;
    assert_eq!(status, 409, "{detail}");
    assert_eq!(detail["admission_code"], "EXT_ROUTE_DECLARATION_MISMATCH");

    // The admitted duplicate winner is still readable and still has one manifest.
    let (status, detail) = get(&router, "/api/v1/extensions/worker.pdf.extract").await;
    assert_eq!(status, 200, "{detail}");
    let manifest = &detail["extension"];
    assert_eq!(
        manifest["route"]["declared_worker"],
        "document/worker_pdf.py"
    );
    let (pdf_sha, _) = sha256_file(&pdf);
    assert_eq!(manifest["source"]["sha256"], pdf_sha);
}

#[tokio::test]
async fn the_registry_reports_only_what_was_registered_not_every_route_in_the_checkout() {
    let dir = tempfile::tempdir().unwrap();
    // No extra routes: only the built-in text.extract is registered even though routes.json
    // declares eighteen worker capabilities.
    let router = core(dir.path(), &[]).await;
    let (status, body) = get(&router, "/api/v1/extensions").await;
    assert_eq!(status, 200, "{body}");
    assert_eq!(body["count"], 1, "{body}");
    assert_eq!(body["rejected_count"], 0, "{body}");
    let ids: Vec<&str> = body["extensions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|manifest| manifest["extension_id"].as_str().unwrap())
        .collect();
    assert_eq!(ids, vec!["worker.text.extract"]);
    // A declared capability that was never registered is not invented into the manifest list.
    let (status, _) = get_text(&router, "/api/v1/extensions/worker.image.caption").await;
    assert_eq!(status, 404);
}

//! B08: typed, read-only worker-extension manifests derived from what the Core registered.
//!
//! This module is a deliberately small registration/read slice, not a plugin installer. It answers
//! exactly one question: *which worker-backed extensions did this launch register, and can each one
//! be tied to real files on disk?* It never starts a worker, never executes a job, never writes to
//! the database and never accepts an executable path from a request.
//!
//! The honesty rules it follows:
//!
//! * **Derived, not stored.** Every manifest is built at read time from the launch-registered routes
//!   (`Executor::registered_routes`), the actual worker bytes (full SHA-256), the route manifest
//!   (`routes.json` beside the workers), the capability map (`config/capability-map.v1.json`), the
//!   worker-protocol contract and the dependency lock (`uv.lock`). Nothing is hardcoded as a fake
//!   manifest and nothing is cached.
//! * **Registration is an admission gate.** A candidate manifest is admitted only when its declared
//!   identity agrees with the observed facts: no duplicate `extension_id`, the declared source hash
//!   and byte count equal the file on disk, the kind is a known one, the host compatibility range
//!   admits this running Core, every required dependency resolved, and the existing CAP references
//!   match the capability map. A route that is not declared in the route manifest, whose file is
//!   missing, or whose interpreter is missing is rejected with a bounded code and listed in
//!   `rejected` rather than silently dropped.
//! * **A manifest is not execution authority.** `grants_execution` and
//!   `grants_knowledge_acceptance` are always false; capability settings, job admission and
//!   per-purpose grants remain the only authority. Reading this surface observes nothing about
//!   whether any worker runs or produces correct output, and the response says so.
//! * **Finite vocabulary.** `kind` is `worker` only. Plugin/Skill/Provider/Tool manifests are not
//!   implemented and are refused as unknown kinds instead of being guessed at. There is no HTTP
//!   registration endpoint; the only registration input is the trusted launch declaration.
//!
//! The first slice covers the generic NDJSON worker routes the launch registers. The optional
//! OpenMAIC Node provider, the private one-shot DeepTutor workers and the bundled `template.T3`
//! data-only capability are still reported by `/api/v1/capabilities`; they are not projected as
//! typed extension manifests here.

use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};

use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use archeaxis_application::executor::Executor;

/// Schema id of one extension manifest.
pub const MANIFEST_SCHEMA: &str = "archeaxis.extension-manifest/v1";
/// Schema id of the list envelope.
pub const LIST_SCHEMA: &str = "archeaxis.extensions/v1";
/// Schema id of the detail envelope.
pub const DETAIL_SCHEMA: &str = "archeaxis.extension/v1";
/// Schema id of a detail refusal for a registration that was rejected by the gate.
pub const REFUSAL_SCHEMA: &str = "archeaxis.extension-refusal/v1";
/// Version of the manifest structure itself.
pub const MANIFEST_VERSION: u64 = 1;

/// Schema id of `services/python-workers/routes.json` (also shipped as `workers/routes.json`).
const ROUTE_MANIFEST_SCHEMA: &str = "archeaxis.worker-routes/v1";
/// Hello schema of the worker NDJSON protocol in `packages/contracts/v1/worker-protocol.schema.json`.
const WORKER_HELLO_SCHEMA: &str = "archeaxis.worker-hello/v1";
const WORKER_REQUEST_SCHEMA: &str = "archeaxis.worker-request/v1";
const WORKER_RESPONSE_SCHEMA: &str = "archeaxis.worker-response/v1";
const CAPABILITY_MAP_PATH: &str = "config/capability-map.v1.json";
const WORKER_PROTOCOL_PATH: &str = "packages/contracts/v1/worker-protocol.schema.json";
const DEPENDENCY_LOCK_PATH: &str = "uv.lock";
const CAPABILITY_MAP_LIMIT: u64 = 4 * 1024 * 1024;
const DEPENDENCY_LOCK_LIMIT: u64 = 32 * 1024 * 1024;
const ROUTE_MANIFEST_LIMIT: u64 = 1024 * 1024;
const CONTRACT_LIMIT: u64 = 4 * 1024 * 1024;
/// A worker script is Python source; anything larger than this is not a script this build ships.
const WORKER_LIMIT: u64 = 8 * 1024 * 1024;

/// The capability the default route always serves; it is declared by the Core itself and is not
/// listed in `routes.json`.
const DEFAULT_ROUTE_CAPABILITY: &str = "text.extract";

/// Values a manifest may carry in `kind`. Only worker manifests exist in this slice.
const ALLOWED_KINDS: &[&str] = &["worker"];

/// Bounded refusal codes. They name *why* a registration was rejected without echoing file system
/// errors or untrusted content.
const REJECTION_CODES: &[&str] = &[
    "EXT_CAPABILITY_INVALID",
    "EXT_WORKER_MISSING",
    "EXT_WORKER_TOO_LARGE",
    "EXT_READ_FAILED",
    "EXT_ROUTE_REGISTRY_MISSING",
    "EXT_ROUTE_REGISTRY_INVALID",
    "EXT_ROUTE_UNDECLARED",
    "EXT_ROUTE_DECLARATION_MISMATCH",
    "EXT_DEPENDENCY_MISSING",
    "EXT_DEPENDENCY_HASH_MISMATCH",
    "EXT_HASH_MISMATCH",
    "EXT_VERSION_MISMATCH",
    "EXT_UNKNOWN_SCHEMA",
    "EXT_UNKNOWN_KIND",
    "EXT_UNKNOWN_EXTENSION",
    "EXT_UNEXPECTED_FIELD",
    "EXT_HOST_MISMATCH",
    "EXT_CAPABILITY_REF_MISMATCH",
    "EXT_AUTHORITY_CLAIM",
    "EXT_DUPLICATE",
];

/// Fixed top-level fields of a manifest. Kept in step with the schema's `Manifest` definition by a
/// unit test, so a field cannot be added on only one side.
const MANIFEST_FIELDS: &[&str] = &[
    "schema",
    "manifest_version",
    "extension_id",
    "kind",
    "publisher",
    "version",
    "version_basis",
    "source",
    "route",
    "host",
    "compatibility",
    "refs",
    "dependencies",
    "allowed_actions",
    "io",
    "permissions",
    "resource_budget",
    "lifecycle",
    "fallback",
    "migration",
    "license",
    "evidence",
];

const ALLOWED_ACTIONS: &[&str] = &["health.observe"];
const PERMISSIONS_BASIS: &str = "no per-route permission declaration exists; capability enablement, job admission and per-purpose grants remain the only authority";
const BUDGET_BASIS: &str = "enforced by the Core owned-worker path, not declared by this manifest";

/// The Core that is answering now. Platform and API version are observed from the running build,
/// never supplied by a caller.
#[derive(Clone)]
struct Host {
    os: &'static str,
    arch: &'static str,
    platform: String,
    api_version: &'static str,
    api_minimum: &'static str,
    api_maximum_exclusive: String,
}

impl Host {
    fn current() -> Self {
        let os = std::env::consts::OS;
        let arch = std::env::consts::ARCH;
        let api_version = env!("CARGO_PKG_VERSION");
        let major = parse_semver(api_version).map(|value| value.0).unwrap_or(0);
        Self {
            os,
            arch,
            platform: format!("{os}-{arch}"),
            api_version,
            api_minimum: api_version,
            api_maximum_exclusive: format!("{}.0.0", major.saturating_add(1)),
        }
    }
}

/// One observed worker route: the actual facts a candidate manifest must agree with.
#[derive(Clone)]
struct Observed {
    capability: String,
    extension_id: String,
    version: String,
    worker_source: String,
    worker_source_basis: &'static str,
    worker_sha256: String,
    worker_bytes: u64,
    default_route: bool,
    declared_worker: Option<String>,
    declaration_path: String,
    declaration_sha256: String,
    site_packages: bool,
    capability_ids: Vec<String>,
    capability_map_sha256: Option<String>,
    contract_sha256: Option<String>,
    dependencies: Vec<Value>,
}

impl Observed {
    fn dependency_index(&self) -> BTreeMap<(String, String), Option<String>> {
        let mut map = BTreeMap::new();
        for dependency in &self.dependencies {
            let kind = dependency["kind"].as_str().unwrap_or("").to_string();
            let id = dependency["id"].as_str().unwrap_or("").to_string();
            let sha = dependency["sha256"].as_str().map(str::to_string);
            map.insert((kind, id), sha);
        }
        map
    }
}

/// One registered route plus, when the route manifest was found, its declaration.
struct RouteManifest {
    root: PathBuf,
    sha256: String,
    declared: BTreeMap<String, Vec<String>>,
}

/// The outcome of one read: manifests that passed the admission gate and registrations refused by
/// it. Both are returned so a rejection is visible rather than silently missing.
struct Registry {
    admitted: Vec<Value>,
    rejected: Vec<Value>,
}

fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut text = String::with_capacity(digest.len() * 2);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(text, "{byte:02x}");
    }
    text
}

fn slashed(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

fn parse_semver(text: &str) -> Option<(u64, u64, u64)> {
    let core = text.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    let patch = parts.next()?.parse().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

fn capability_is_valid(capability: &str) -> bool {
    if capability.is_empty() || capability.len() > 96 {
        return false;
    }
    let mut characters = capability.chars();
    let Some(first) = characters.next() else {
        return false;
    };
    if !first.is_ascii_lowercase() && !first.is_ascii_digit() {
        return false;
    }
    if capability.contains("..") || capability.ends_with('.') {
        return false;
    }
    characters
        .all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || matches!(ch, '.' | '_' | '-'))
}

fn extension_id_for(capability: &str) -> String {
    format!("worker.{capability}")
}

/// Read a file with an explicit byte ceiling, returning a bounded code on any failure.
fn read_bounded(path: &Path, limit: u64, too_large: &'static str) -> Result<Vec<u8>, &'static str> {
    let metadata = std::fs::metadata(path).map_err(|_| "EXT_READ_FAILED")?;
    if !metadata.is_file() {
        return Err("EXT_READ_FAILED");
    }
    if metadata.len() > limit {
        return Err(too_large);
    }
    std::fs::read(path).map_err(|_| "EXT_READ_FAILED")
}

/// Walk up from a worker script to the directory whose `routes.json` declares worker routes.
fn find_route_manifest(worker: &Path) -> Result<Option<RouteManifest>, &'static str> {
    let mut cursor = worker.parent();
    while let Some(directory) = cursor {
        let candidate = directory.join("routes.json");
        if candidate.is_file() {
            let bytes = read_bounded(
                &candidate,
                ROUTE_MANIFEST_LIMIT,
                "EXT_ROUTE_REGISTRY_INVALID",
            )?;
            let sha256 = sha256_hex(&bytes);
            let parsed: Value =
                serde_json::from_slice(&bytes).map_err(|_| "EXT_ROUTE_REGISTRY_INVALID")?;
            if parsed["schema"].as_str() != Some(ROUTE_MANIFEST_SCHEMA) {
                return Err("EXT_ROUTE_REGISTRY_INVALID");
            }
            let Some(routes) = parsed["routes"].as_object() else {
                return Err("EXT_ROUTE_REGISTRY_INVALID");
            };
            let mut declared = BTreeMap::new();
            for (capability, scripts) in routes {
                let Some(scripts) = scripts.as_array() else {
                    return Err("EXT_ROUTE_REGISTRY_INVALID");
                };
                let mut entries = Vec::with_capacity(scripts.len());
                for script in scripts {
                    let Some(script) = script.as_str() else {
                        return Err("EXT_ROUTE_REGISTRY_INVALID");
                    };
                    entries.push(script.replace('\\', "/"));
                }
                declared.insert(capability.clone(), entries);
            }
            return Ok(Some(RouteManifest {
                root: directory.to_path_buf(),
                sha256,
                declared,
            }));
        }
        cursor = directory.parent();
    }
    Ok(None)
}

/// Find the checkout/install root above a worker root, when the layout carries one.
///
/// In a source checkout this is the repository root (it holds `config/`, `packages/` and `uv.lock`).
/// An installed runtime ships only `workers/` beside the Core, so none of those markers exist and
/// the repository-relative evidence is honestly absent instead of invented.
fn find_repo_root(worker_root: &Path) -> Option<PathBuf> {
    // Only the source layout `services/python-workers` beside `config/`, `packages/` and
    // `uv.lock` carries repository evidence. A worker root anywhere else (an installed `workers/`
    // directory, or a fixture that happens to live under the checkout) must not inherit an
    // ancestor repository's hashes as its own contract evidence.
    let mut cursor = worker_root.parent();
    while let Some(directory) = cursor {
        if directory.join("services").join("python-workers") == worker_root
            && directory.join(CAPABILITY_MAP_PATH).is_file()
        {
            return Some(directory.to_path_buf());
        }
        cursor = directory.parent();
    }
    None
}

fn display_from(root: &Path, path: &Path) -> Option<String> {
    path.strip_prefix(root).ok().map(slashed)
}

/// The capability ids the existing capability map binds to one runtime capability.
fn capability_refs(map: &Value, capability: &str) -> Vec<String> {
    let mut ids = Vec::new();
    let Some(rows) = map["capabilities"].as_array() else {
        return ids;
    };
    for row in rows {
        let Some(listed) = row["runtime_capabilities"].as_array() else {
            continue;
        };
        if listed.iter().any(|item| item.as_str() == Some(capability)) {
            if let Some(id) = row["capability_id"].as_str() {
                ids.push(id.to_string());
            }
        }
    }
    ids.sort();
    ids
}

fn dependency_row(kind: &str, id: &str, sha256: Option<&str>) -> Value {
    json!({"kind": kind, "id": id, "sha256": sha256, "present": true})
}

/// Turn one actually registered route into observed facts, or a bounded refusal code.
fn observe_route(
    capability: &str,
    worker: &Path,
    site_packages: bool,
    python_present: bool,
) -> Result<Observed, &'static str> {
    if !capability_is_valid(capability) {
        return Err("EXT_CAPABILITY_INVALID");
    }
    if !worker.is_file() {
        return Err("EXT_WORKER_MISSING");
    }
    let worker_bytes_raw = read_bounded(worker, WORKER_LIMIT, "EXT_WORKER_TOO_LARGE")?;
    let worker_sha256 = sha256_hex(&worker_bytes_raw);
    let worker_bytes = worker_bytes_raw.len() as u64;
    if !python_present {
        return Err("EXT_DEPENDENCY_MISSING");
    }
    let Some(manifest) = find_route_manifest(worker)? else {
        return Err("EXT_ROUTE_REGISTRY_MISSING");
    };
    let worker_root = manifest.root.clone();
    let worker_relative =
        display_from(&worker_root, worker).ok_or("EXT_ROUTE_DECLARATION_MISMATCH")?;
    let default_route = capability == DEFAULT_ROUTE_CAPABILITY;
    let declared_worker = match manifest.declared.get(capability) {
        Some(entries) if !entries.is_empty() => {
            if !entries.iter().any(|entry| entry == &worker_relative) {
                return Err("EXT_ROUTE_DECLARATION_MISMATCH");
            }
            Some(entries[0].clone())
        }
        _ if default_route => None,
        _ => return Err("EXT_ROUTE_UNDECLARED"),
    };
    let repo_root = find_repo_root(&worker_root);
    let (worker_source, worker_source_basis) = match &repo_root {
        Some(root) => match display_from(root, worker) {
            Some(path) => (path, "repository-relative"),
            None => (worker_relative.clone(), "worker-root-relative"),
        },
        None => match worker_root
            .parent()
            .and_then(|parent| display_from(parent, worker))
        {
            Some(path) => (path, "install-root-relative"),
            None => (worker_relative.clone(), "worker-root-relative"),
        },
    };
    let declaration_path = match &repo_root {
        Some(root) => display_from(root, &worker_root.join("routes.json"))
            .unwrap_or_else(|| "routes.json".to_string()),
        None => worker_root
            .parent()
            .and_then(|parent| display_from(parent, &worker_root.join("routes.json")))
            .unwrap_or_else(|| "routes.json".to_string()),
    };
    let mut dependencies = vec![
        dependency_row("worker_source", &worker_source, Some(&worker_sha256)),
        dependency_row("python_interpreter", "python", None),
        dependency_row("route_manifest", &declaration_path, Some(&manifest.sha256)),
    ];
    let mut capability_ids = Vec::new();
    let mut capability_map_sha256 = None;
    let mut contract_sha256 = None;
    if let Some(root) = &repo_root {
        let map_path = root.join(CAPABILITY_MAP_PATH);
        let map_bytes = read_bounded(&map_path, CAPABILITY_MAP_LIMIT, "EXT_DEPENDENCY_MISSING")?;
        let map_sha = sha256_hex(&map_bytes);
        let map: Value =
            serde_json::from_slice(&map_bytes).map_err(|_| "EXT_DEPENDENCY_MISSING")?;
        capability_ids = capability_refs(&map, capability);
        capability_map_sha256 = Some(map_sha.clone());
        dependencies.push(dependency_row(
            "capability_map",
            CAPABILITY_MAP_PATH,
            Some(&map_sha),
        ));

        let contract_path = root.join(WORKER_PROTOCOL_PATH);
        let contract_bytes =
            read_bounded(&contract_path, CONTRACT_LIMIT, "EXT_DEPENDENCY_MISSING")?;
        let contract_sha = sha256_hex(&contract_bytes);
        contract_sha256 = Some(contract_sha.clone());
        dependencies.push(dependency_row(
            "worker_protocol",
            WORKER_PROTOCOL_PATH,
            Some(&contract_sha),
        ));

        let lock_path = root.join(DEPENDENCY_LOCK_PATH);
        let lock_bytes = read_bounded(&lock_path, DEPENDENCY_LOCK_LIMIT, "EXT_DEPENDENCY_MISSING")?;
        let lock_sha = sha256_hex(&lock_bytes);
        dependencies.push(dependency_row(
            "dependency_lock",
            DEPENDENCY_LOCK_PATH,
            Some(&lock_sha),
        ));
    }
    let version = format!("0.0.0+sha256.{}", &worker_sha256[..12]);
    Ok(Observed {
        capability: capability.to_string(),
        extension_id: extension_id_for(capability),
        version,
        worker_source,
        worker_source_basis,
        worker_sha256,
        worker_bytes,
        default_route,
        declared_worker,
        declaration_path,
        declaration_sha256: manifest.sha256,
        site_packages,
        capability_ids,
        capability_map_sha256,
        contract_sha256,
        dependencies,
    })
}

/// Build the candidate manifest for one observed route. Pure: it only formats the facts it is given.
fn candidate_for(observed: &Observed, host: &Host) -> Value {
    let capability_map = match &observed.capability_map_sha256 {
        Some(sha256) => json!({"path": CAPABILITY_MAP_PATH, "sha256": sha256}),
        None => Value::Null,
    };
    let contract = match &observed.contract_sha256 {
        Some(sha256) => json!({"path": WORKER_PROTOCOL_PATH, "sha256": sha256}),
        None => Value::Null,
    };
    json!({
        "schema": MANIFEST_SCHEMA,
        "manifest_version": MANIFEST_VERSION,
        "extension_id": observed.extension_id,
        "kind": "worker",
        "publisher": "archeaxis-first-party",
        "version": observed.version,
        "version_basis": "content-addressed from the worker source sha256; the route manifest declares no independent semver",
        "source": {
            "path": observed.worker_source,
            "path_basis": observed.worker_source_basis,
            "sha256": observed.worker_sha256,
            "bytes": observed.worker_bytes,
        },
        "route": {
            "capability": observed.capability,
            "registered_by": "launch",
            "default_route": observed.default_route,
            "declared_in_route_manifest": observed.declared_worker.is_some(),
            "declared_worker": observed.declared_worker,
            "declaration_path": observed.declaration_path,
            "declaration_sha256": observed.declaration_sha256,
            "site_packages": observed.site_packages,
        },
        "host": {
            "host_id": "archeaxis-core",
            "api_version": host.api_version,
            "os": host.os,
            "arch": host.arch,
            "platform": host.platform,
            "worker_protocol": WORKER_HELLO_SCHEMA,
        },
        "compatibility": {
            "api_range": {
                "minimum": host.api_minimum,
                "maximum_exclusive": host.api_maximum_exclusive,
            },
            "platforms": [host.platform],
            "worker_protocol_major": 1,
        },
        "refs": {
            "capability_ids": observed.capability_ids,
            "future_ids": [],
            "capability_map": capability_map,
            "future_refs_basis": "no machine-readable mapping from worker routes to future F-ids exists in this slice; none is invented",
        },
        "dependencies": observed.dependencies,
        "allowed_actions": ALLOWED_ACTIONS,
        "io": {
            "request_schema": WORKER_REQUEST_SCHEMA,
            "response_schema": WORKER_RESPONSE_SCHEMA,
            "hello_schema": WORKER_HELLO_SCHEMA,
            "contract": contract,
        },
        "permissions": {
            "grants_execution": false,
            "grants_knowledge_acceptance": false,
            "canonical_writer": "rust_core_only",
            "network": "NOT_DECLARED_PER_ROUTE",
            "destinations": "NOT_DECLARED_PER_ROUTE",
            "cost": "NOT_DECLARED_PER_ROUTE",
            "basis": PERMISSIONS_BASIS,
        },
        "resource_budget": {
            "declared": false,
            "input_max_bytes": null,
            "timeout_ms": null,
            "basis": BUDGET_BASIS,
        },
        "lifecycle": {
            "cancel": "host_propagated",
            "unknown_result": "preserve_unknown_no_auto_retry",
            "disable": "capability_setting_refuses_new_execution",
            "rollback": "preserve_previous_identity_and_originals",
        },
        "fallback": {"mode": "unavailable", "automatic": false},
        "migration": {
            "canonical_data_migration": false,
            "rollback": "preserve_previous_identity_and_originals",
        },
        "license": {"expression": null, "review": "UNVERIFIED"},
        "evidence": {
            "execution_verified": false,
            "health_observed": false,
            "scope": "READ_ONLY_REGISTRATION; no worker was started and no job was executed by this read",
        },
    })
}

/// The admission gate. A candidate manifest is admitted only when every identity, compatibility,
/// capability-reference and dependency claim agrees with the observed facts.
fn admit(
    candidate: &Value,
    observed: &Observed,
    host: &Host,
    seen: &mut HashSet<String>,
) -> Result<(), &'static str> {
    let object = candidate.as_object().ok_or("EXT_UNKNOWN_SCHEMA")?;
    if object.len() != MANIFEST_FIELDS.len()
        || object
            .keys()
            .any(|key| !MANIFEST_FIELDS.contains(&key.as_str()))
    {
        return Err("EXT_UNEXPECTED_FIELD");
    }
    if object.get("schema").and_then(Value::as_str) != Some(MANIFEST_SCHEMA)
        || object.get("manifest_version").and_then(Value::as_u64) != Some(MANIFEST_VERSION)
    {
        return Err("EXT_UNKNOWN_SCHEMA");
    }
    let kind = object.get("kind").and_then(Value::as_str).unwrap_or("");
    if !ALLOWED_KINDS.contains(&kind) {
        return Err("EXT_UNKNOWN_KIND");
    }
    if object.get("extension_id").and_then(Value::as_str) != Some(observed.extension_id.as_str()) {
        return Err("EXT_UNKNOWN_EXTENSION");
    }
    if object.get("version").and_then(Value::as_str) != Some(observed.version.as_str()) {
        return Err("EXT_VERSION_MISMATCH");
    }
    let source = object
        .get("source")
        .and_then(Value::as_object)
        .ok_or("EXT_UNKNOWN_SCHEMA")?;
    if source.get("sha256").and_then(Value::as_str) != Some(observed.worker_sha256.as_str())
        || source.get("bytes").and_then(Value::as_u64) != Some(observed.worker_bytes)
        || source.get("path").and_then(Value::as_str) != Some(observed.worker_source.as_str())
        || source.get("path_basis").and_then(Value::as_str) != Some(observed.worker_source_basis)
    {
        return Err("EXT_HASH_MISMATCH");
    }
    let route = object
        .get("route")
        .and_then(Value::as_object)
        .ok_or("EXT_ROUTE_DECLARATION_MISMATCH")?;
    let declared_worker_matches = match (route.get("declared_worker"), &observed.declared_worker) {
        (Some(Value::Null), None) => true,
        (Some(Value::String(declared)), Some(expected)) => declared == expected,
        _ => false,
    };
    if route.get("capability").and_then(Value::as_str) != Some(observed.capability.as_str())
        || route.get("declaration_sha256").and_then(Value::as_str)
            != Some(observed.declaration_sha256.as_str())
        || route.get("default_route").and_then(Value::as_bool) != Some(observed.default_route)
        || route.get("site_packages").and_then(Value::as_bool) != Some(observed.site_packages)
        || !declared_worker_matches
    {
        return Err("EXT_ROUTE_DECLARATION_MISMATCH");
    }
    // A manifest is never execution authority or a health/qualification claim. A candidate that
    // says otherwise is refused rather than trusted because it rendered valid JSON.
    let permissions = object
        .get("permissions")
        .and_then(Value::as_object)
        .ok_or("EXT_AUTHORITY_CLAIM")?;
    let evidence = object
        .get("evidence")
        .and_then(Value::as_object)
        .ok_or("EXT_AUTHORITY_CLAIM")?;
    let authority_ok = permissions.get("grants_execution").and_then(Value::as_bool) == Some(false)
        && permissions
            .get("grants_knowledge_acceptance")
            .and_then(Value::as_bool)
            == Some(false)
        && permissions.get("canonical_writer").and_then(Value::as_str) == Some("rust_core_only")
        && evidence.get("execution_verified").and_then(Value::as_bool) == Some(false)
        && evidence.get("health_observed").and_then(Value::as_bool) == Some(false)
        && object
            .get("fallback")
            .and_then(Value::as_object)
            .and_then(|fallback| fallback.get("automatic"))
            .and_then(Value::as_bool)
            == Some(false)
        && object
            .get("migration")
            .and_then(Value::as_object)
            .and_then(|migration| migration.get("canonical_data_migration"))
            .and_then(Value::as_bool)
            == Some(false)
        && object
            .get("license")
            .and_then(Value::as_object)
            .and_then(|license| license.get("review"))
            .and_then(Value::as_str)
            == Some("UNVERIFIED")
        && object
            .get("allowed_actions")
            .and_then(Value::as_array)
            .is_some_and(|actions| {
                actions.len() == ALLOWED_ACTIONS.len()
                    && actions
                        .iter()
                        .zip(ALLOWED_ACTIONS)
                        .all(|(action, allowed)| action.as_str() == Some(*allowed))
            });
    if !authority_ok {
        return Err("EXT_AUTHORITY_CLAIM");
    }
    let compatibility = object
        .get("compatibility")
        .and_then(Value::as_object)
        .ok_or("EXT_HOST_MISMATCH")?;
    let platforms = compatibility
        .get("platforms")
        .and_then(Value::as_array)
        .ok_or("EXT_HOST_MISMATCH")?;
    if !platforms
        .iter()
        .any(|platform| platform.as_str() == Some(host.platform.as_str()))
    {
        return Err("EXT_HOST_MISMATCH");
    }
    let range = compatibility
        .get("api_range")
        .and_then(Value::as_object)
        .ok_or("EXT_HOST_MISMATCH")?;
    let minimum = range
        .get("minimum")
        .and_then(Value::as_str)
        .and_then(parse_semver)
        .ok_or("EXT_HOST_MISMATCH")?;
    let maximum = range
        .get("maximum_exclusive")
        .and_then(Value::as_str)
        .and_then(parse_semver)
        .ok_or("EXT_HOST_MISMATCH")?;
    let current = parse_semver(host.api_version).ok_or("EXT_HOST_MISMATCH")?;
    if current < minimum || current >= maximum {
        return Err("EXT_HOST_MISMATCH");
    }
    let refs = object
        .get("refs")
        .and_then(Value::as_object)
        .ok_or("EXT_CAPABILITY_REF_MISMATCH")?;
    let declared_ids: Vec<&str> = refs
        .get("capability_ids")
        .and_then(Value::as_array)
        .ok_or("EXT_CAPABILITY_REF_MISMATCH")?
        .iter()
        .map(|item| item.as_str().ok_or("EXT_CAPABILITY_REF_MISMATCH"))
        .collect::<Result<Vec<_>, _>>()?;
    let expected_ids: Vec<&str> = observed.capability_ids.iter().map(String::as_str).collect();
    if declared_ids != expected_ids {
        return Err("EXT_CAPABILITY_REF_MISMATCH");
    }
    if refs
        .get("future_ids")
        .and_then(Value::as_array)
        .map(Vec::len)
        != Some(0)
    {
        return Err("EXT_CAPABILITY_REF_MISMATCH");
    }
    let capability_map_matches = match observed.capability_map_sha256.as_deref() {
        Some(expected) => {
            refs.get("capability_map")
                .and_then(|map| map.get("sha256"))
                .and_then(Value::as_str)
                == Some(expected)
        }
        None => refs.get("capability_map") == Some(&Value::Null),
    };
    if !capability_map_matches {
        return Err("EXT_CAPABILITY_REF_MISMATCH");
    }
    let contract_matches = match observed.contract_sha256.as_deref() {
        Some(expected) => {
            object
                .get("io")
                .and_then(|io| io.get("contract"))
                .and_then(|contract| contract.get("sha256"))
                .and_then(Value::as_str)
                == Some(expected)
        }
        None => object.get("io").and_then(|io| io.get("contract")) == Some(&Value::Null),
    };
    if !contract_matches {
        return Err("EXT_DEPENDENCY_HASH_MISMATCH");
    }
    let actual = observed.dependency_index();
    let dependencies = object
        .get("dependencies")
        .and_then(Value::as_array)
        .ok_or("EXT_DEPENDENCY_MISSING")?;
    if dependencies.is_empty() {
        return Err("EXT_DEPENDENCY_MISSING");
    }
    let mut provided = HashSet::new();
    for dependency in dependencies {
        let dependency = dependency.as_object().ok_or("EXT_DEPENDENCY_MISSING")?;
        if dependency.get("present").and_then(Value::as_bool) != Some(true) {
            return Err("EXT_DEPENDENCY_MISSING");
        }
        let Some(kind) = dependency.get("kind").and_then(Value::as_str) else {
            return Err("EXT_DEPENDENCY_MISSING");
        };
        let Some(id) = dependency.get("id").and_then(Value::as_str) else {
            return Err("EXT_DEPENDENCY_MISSING");
        };
        let Some(expected_sha) = actual.get(&(kind.to_string(), id.to_string())) else {
            return Err("EXT_DEPENDENCY_MISSING");
        };
        let declared_sha = dependency.get("sha256").and_then(Value::as_str);
        let sha_matches = match (declared_sha, expected_sha.as_deref()) {
            (None, None) => true,
            (Some(declared), Some(expected)) => declared == expected,
            _ => false,
        };
        if !sha_matches {
            return Err("EXT_DEPENDENCY_HASH_MISMATCH");
        }
        provided.insert((kind.to_string(), id.to_string()));
    }
    if actual.keys().any(|key| !provided.contains(key)) {
        return Err("EXT_DEPENDENCY_MISSING");
    }
    if !seen.insert(observed.extension_id.clone()) {
        return Err("EXT_DUPLICATE");
    }
    Ok(())
}

fn rejection(capability: &str, code: &'static str) -> Value {
    debug_assert!(
        REJECTION_CODES.contains(&code),
        "every rejection code must be part of the bounded vocabulary"
    );
    let bounded: String = capability.chars().take(120).collect();
    json!({
        "extension_id": extension_id_for(&bounded),
        "capability": bounded,
        "code": code,
    })
}

/// Derive and admit the registry for this request. No worker is started and nothing is written.
fn build_registry(executor: &Executor) -> Registry {
    let host = Host::current();
    let python_present = executor.python_path().is_file();
    let mut seen = HashSet::new();
    let mut admitted = Vec::new();
    let mut rejected = Vec::new();
    for (capability, worker, site_packages) in executor.registered_routes() {
        match observe_route(capability, worker, site_packages, python_present) {
            Ok(observed) => {
                let candidate = candidate_for(&observed, &host);
                match admit(&candidate, &observed, &host, &mut seen) {
                    Ok(()) => admitted.push(candidate),
                    Err(code) => rejected.push(rejection(capability, code)),
                }
            }
            Err(code) => rejected.push(rejection(capability, code)),
        }
    }
    Registry { admitted, rejected }
}

fn list_body(registry: &Registry) -> Value {
    json!({
        "schema": LIST_SCHEMA,
        "source": "worker routes registered by the Core at launch, joined at read time with the actual worker files, the route manifest, the capability map, the worker protocol contract and the dependency lock; nothing is cached or stored",
        "manifest_schema": MANIFEST_SCHEMA,
        "read_only": true,
        "execution_verified": false,
        "count": registry.admitted.len(),
        "rejected_count": registry.rejected.len(),
        "extensions": &registry.admitted,
        "rejected": &registry.rejected,
    })
}

/// `GET /api/v1/extensions`: every admitted typed worker extension manifest, plus bounded rejections.
pub fn list(executor: &Executor) -> Response {
    Json(list_body(&build_registry(executor))).into_response()
}

/// `GET /api/v1/extensions/{extension_id}`: one admitted manifest, or a named refusal.
pub fn read(executor: &Executor, extension_id: &str) -> Response {
    let registry = build_registry(executor);
    if let Some(manifest) = registry
        .admitted
        .iter()
        .find(|manifest| manifest["extension_id"].as_str() == Some(extension_id))
    {
        return Json(json!({
            "schema": DETAIL_SCHEMA,
            "read_only": true,
            "execution_verified": false,
            "extension": manifest,
        }))
        .into_response();
    }
    let bounded: String = extension_id.chars().take(160).collect();
    if let Some(rejected) = registry
        .rejected
        .iter()
        .find(|rejected| rejected["extension_id"].as_str() == Some(extension_id))
    {
        let admission_code = rejected["code"].as_str().unwrap_or("EXT_UNKNOWN_SCHEMA");
        return (
            StatusCode::CONFLICT,
            Json(json!({
                "schema": REFUSAL_SCHEMA,
                "code": "EXTENSION_NOT_ADMITTED",
                "extension_id": bounded,
                "admission_code": admission_code,
                "message": "the route is registered, but the extension manifest did not pass the admission gate; list /api/v1/extensions reports every rejected registration",
            })),
        )
            .into_response();
    }
    (
        StatusCode::NOT_FOUND,
        format!("no extension is registered as {bounded}"),
    )
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> (Host, Observed) {
        let host = Host::current();
        let worker_source = "services/python-workers/example/worker_sample.py".to_string();
        let worker_sha256 = "a".repeat(64);
        let observed = Observed {
            capability: "example.worker".to_string(),
            extension_id: "worker.example.worker".to_string(),
            version: format!("0.0.0+sha256.{}", &worker_sha256[..12]),
            worker_source: worker_source.clone(),
            worker_source_basis: "repository-relative",
            worker_sha256: worker_sha256.clone(),
            worker_bytes: 4096,
            default_route: false,
            declared_worker: Some("example/worker_sample.py".to_string()),
            declaration_path: "services/python-workers/routes.json".to_string(),
            declaration_sha256: "b".repeat(64),
            site_packages: true,
            capability_ids: vec!["CAP-0020".to_string()],
            capability_map_sha256: Some("c".repeat(64)),
            contract_sha256: Some("d".repeat(64)),
            dependencies: vec![
                dependency_row("worker_source", &worker_source, Some(&worker_sha256)),
                dependency_row("python_interpreter", "python", None),
                dependency_row(
                    "route_manifest",
                    "services/python-workers/routes.json",
                    Some(&"b".repeat(64)),
                ),
                dependency_row("capability_map", CAPABILITY_MAP_PATH, Some(&"c".repeat(64))),
                dependency_row(
                    "worker_protocol",
                    WORKER_PROTOCOL_PATH,
                    Some(&"d".repeat(64)),
                ),
                dependency_row(
                    "dependency_lock",
                    DEPENDENCY_LOCK_PATH,
                    Some(&"e".repeat(64)),
                ),
            ],
        };
        (host, observed)
    }

    fn admit_fresh(
        candidate: &Value,
        observed: &Observed,
        host: &Host,
    ) -> Result<(), &'static str> {
        let mut seen = HashSet::new();
        admit(candidate, observed, host, &mut seen)
    }

    #[test]
    fn the_derived_candidate_is_admitted_and_states_no_execution_authority() {
        let (host, observed) = sample();
        let candidate = candidate_for(&observed, &host);
        assert_eq!(admit_fresh(&candidate, &observed, &host), Ok(()));
        assert_eq!(candidate["schema"], MANIFEST_SCHEMA);
        assert_eq!(candidate["kind"], "worker");
        assert_eq!(candidate["source"]["sha256"], "a".repeat(64));
        assert_eq!(
            candidate["version"],
            format!("0.0.0+sha256.{}", "a".repeat(12))
        );
        assert_eq!(candidate["permissions"]["grants_execution"], false);
        assert_eq!(
            candidate["permissions"]["grants_knowledge_acceptance"],
            false
        );
        assert_eq!(candidate["evidence"]["execution_verified"], false);
        assert_eq!(candidate["fallback"]["automatic"], false);
        assert_eq!(candidate["migration"]["canonical_data_migration"], false);
        assert_eq!(candidate["license"]["review"], "UNVERIFIED");
        assert_eq!(candidate["refs"]["capability_ids"], json!(["CAP-0020"]));
        assert_eq!(candidate["allowed_actions"], json!(["health.observe"]));
    }

    #[test]
    fn a_bad_hash_or_byte_count_is_rejected() {
        let (host, observed) = sample();
        let mut candidate = candidate_for(&observed, &host);
        candidate["source"]["sha256"] = json!("0".repeat(64));
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_HASH_MISMATCH")
        );
        let mut candidate = candidate_for(&observed, &host);
        candidate["source"]["bytes"] = json!(4097);
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_HASH_MISMATCH")
        );
        let mut candidate = candidate_for(&observed, &host);
        candidate["version"] = json!("1.0.0");
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_VERSION_MISMATCH")
        );
    }

    #[test]
    fn an_unknown_kind_or_schema_is_rejected() {
        let (host, observed) = sample();
        for kind in ["plugin", "skill", "provider", "tool", "WORKER", ""] {
            let mut candidate = candidate_for(&observed, &host);
            candidate["kind"] = json!(kind);
            assert_eq!(
                admit_fresh(&candidate, &observed, &host),
                Err("EXT_UNKNOWN_KIND"),
                "kind {kind:?}"
            );
        }
        let mut candidate = candidate_for(&observed, &host);
        candidate["schema"] = json!("archeaxis.extension-manifest/v2");
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_UNKNOWN_SCHEMA")
        );
        let mut candidate = candidate_for(&observed, &host);
        candidate["manifest_version"] = json!(2);
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_UNKNOWN_SCHEMA")
        );
    }

    #[test]
    fn a_wrong_host_platform_or_api_range_is_rejected() {
        let (host, observed) = sample();
        let other_platform = if host.platform == "linux-x86_64" {
            "windows-x86_64"
        } else {
            "linux-x86_64"
        };
        let mut candidate = candidate_for(&observed, &host);
        candidate["compatibility"]["platforms"] = json!([other_platform]);
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_HOST_MISMATCH")
        );
        let mut candidate = candidate_for(&observed, &host);
        candidate["compatibility"]["api_range"]["minimum"] = json!("99.0.0");
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_HOST_MISMATCH")
        );
        let mut candidate = candidate_for(&observed, &host);
        candidate["compatibility"]["api_range"]["maximum_exclusive"] = json!("0.0.1");
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_HOST_MISMATCH")
        );
    }

    #[test]
    fn a_missing_or_mismatched_dependency_is_rejected() {
        let (host, observed) = sample();
        // Removing the required dependency lock row is a missing dependency, not optional evidence.
        let mut candidate = candidate_for(&observed, &host);
        let dependencies = candidate["dependencies"].as_array().unwrap().clone();
        candidate["dependencies"] = json!(
            dependencies
                .iter()
                .filter(|item| item["kind"] != "dependency_lock")
                .cloned()
                .collect::<Vec<_>>()
        );
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_DEPENDENCY_MISSING")
        );
        // Declaring a dependency the observation never resolved is also missing.
        let mut candidate = candidate_for(&observed, &host);
        candidate["dependencies"]
            .as_array_mut()
            .unwrap()
            .push(dependency_row(
                "worker_source",
                "services/python-workers/ghost.py",
                Some(&"f".repeat(64)),
            ));
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_DEPENDENCY_MISSING")
        );
        // A present=false marker is not admission.
        let mut candidate = candidate_for(&observed, &host);
        candidate["dependencies"][0]["present"] = json!(false);
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_DEPENDENCY_MISSING")
        );
        // A dependency whose actual sha differs is a hash mismatch.
        let mut candidate = candidate_for(&observed, &host);
        candidate["dependencies"][3]["sha256"] = json!("0".repeat(64));
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_DEPENDENCY_HASH_MISMATCH")
        );
        // Omitting the interpreter row is missing too.
        let mut candidate = candidate_for(&observed, &host);
        let dependencies = candidate["dependencies"].as_array().unwrap().clone();
        candidate["dependencies"] = json!(
            dependencies
                .iter()
                .filter(|item| item["kind"] != "python_interpreter")
                .cloned()
                .collect::<Vec<_>>()
        );
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_DEPENDENCY_MISSING")
        );
    }

    #[test]
    fn a_duplicate_extension_id_is_rejected_by_the_gate() {
        let (host, observed) = sample();
        let candidate = candidate_for(&observed, &host);
        let mut seen = HashSet::new();
        assert_eq!(admit(&candidate, &observed, &host, &mut seen), Ok(()));
        assert_eq!(
            admit(&candidate, &observed, &host, &mut seen),
            Err("EXT_DUPLICATE")
        );
        // A second, different content hash still cannot reuse a registered extension id.
        let mut other = observed.clone();
        other.worker_sha256 = "9".repeat(64);
        other.version = format!("0.0.0+sha256.{}", &other.worker_sha256[..12]);
        other.dependencies[0]["sha256"] = json!(other.worker_sha256);
        let other_candidate = candidate_for(&other, &host);
        assert_eq!(
            admit(&other_candidate, &other, &host, &mut seen),
            Err("EXT_DUPLICATE")
        );
    }

    #[test]
    fn capability_references_must_match_the_existing_capability_map() {
        let (host, observed) = sample();
        let mut candidate = candidate_for(&observed, &host);
        candidate["refs"]["capability_ids"] = json!(["CAP-9999"]);
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_CAPABILITY_REF_MISMATCH")
        );
        let mut candidate = candidate_for(&observed, &host);
        candidate["refs"]["capability_ids"] = json!([]);
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_CAPABILITY_REF_MISMATCH")
        );
        let mut candidate = candidate_for(&observed, &host);
        candidate["refs"]["future_ids"] = json!(["F15"]);
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_CAPABILITY_REF_MISMATCH")
        );
    }

    #[test]
    fn extra_fields_are_refused_by_the_finite_manifest_vocabulary() {
        let (host, observed) = sample();
        let mut candidate = candidate_for(&observed, &host);
        candidate["installed"] = json!(true);
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_UNEXPECTED_FIELD")
        );
        let mut candidate = candidate_for(&observed, &host);
        candidate.as_object_mut().unwrap().remove("license");
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_UNEXPECTED_FIELD")
        );
    }

    #[test]
    fn an_unknown_extension_id_is_not_admitted() {
        let (host, observed) = sample();
        let mut candidate = candidate_for(&observed, &host);
        candidate["extension_id"] = json!("worker.other.capability");
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_UNKNOWN_EXTENSION")
        );
    }

    #[test]
    fn a_manifest_cannot_claim_execution_authority_health_or_a_reviewed_license() {
        let (host, observed) = sample();
        let mutations: Vec<(&str, fn(&mut Value))> = vec![
            ("grants_execution", |candidate| {
                candidate["permissions"]["grants_execution"] = json!(true)
            }),
            ("grants_knowledge_acceptance", |candidate| {
                candidate["permissions"]["grants_knowledge_acceptance"] = json!(true)
            }),
            ("execution_verified", |candidate| {
                candidate["evidence"]["execution_verified"] = json!(true)
            }),
            ("health_observed", |candidate| {
                candidate["evidence"]["health_observed"] = json!(true)
            }),
            ("automatic_fallback", |candidate| {
                candidate["fallback"]["automatic"] = json!(true)
            }),
            ("canonical_data_migration", |candidate| {
                candidate["migration"]["canonical_data_migration"] = json!(true)
            }),
            ("license_reviewed", |candidate| {
                candidate["license"]["review"] = json!("VERIFIED")
            }),
            ("job_execute_action", |candidate| {
                candidate["allowed_actions"] = json!(["health.observe", "job.execute"])
            }),
            ("canonical_writer", |candidate| {
                candidate["permissions"]["canonical_writer"] = json!("worker")
            }),
        ];
        for (name, mutate) in mutations {
            let mut candidate = candidate_for(&observed, &host);
            mutate(&mut candidate);
            assert_eq!(
                admit_fresh(&candidate, &observed, &host),
                Err("EXT_AUTHORITY_CLAIM"),
                "{name}"
            );
        }
    }

    #[test]
    fn route_declaration_and_source_contract_refs_cannot_drift_from_observation() {
        let (host, observed) = sample();
        let mut candidate = candidate_for(&observed, &host);
        candidate["route"]["capability"] = json!("image.caption");
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_ROUTE_DECLARATION_MISMATCH")
        );
        let mut candidate = candidate_for(&observed, &host);
        candidate["route"]["declaration_sha256"] = json!("0".repeat(64));
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_ROUTE_DECLARATION_MISMATCH")
        );
        let mut candidate = candidate_for(&observed, &host);
        candidate["route"]["declared_worker"] = json!("example/other_worker.py");
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_ROUTE_DECLARATION_MISMATCH")
        );
        let mut candidate = candidate_for(&observed, &host);
        candidate["io"]["contract"]["sha256"] = json!("0".repeat(64));
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_DEPENDENCY_HASH_MISMATCH")
        );
        let mut candidate = candidate_for(&observed, &host);
        candidate["refs"]["capability_map"]["sha256"] = json!("0".repeat(64));
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_CAPABILITY_REF_MISMATCH")
        );
        let mut candidate = candidate_for(&observed, &host);
        candidate["source"]["path_basis"] = json!("worker-root-relative");
        assert_eq!(
            admit_fresh(&candidate, &observed, &host),
            Err("EXT_HASH_MISMATCH")
        );
    }

    #[test]
    fn capability_names_are_bounded_and_traversal_is_not_an_extension() {
        for good in [
            "pdf.extract",
            "course.openmaic.outline-model",
            "media.transcribe",
        ] {
            assert!(capability_is_valid(good), "{good}");
        }
        for bad in [
            "",
            "..",
            "pdf/../../x",
            "PDF.Extract",
            "pdf extract",
            ".pdf",
            "pdf.",
            "-pdf",
            "a b",
            "pdf..x",
        ] {
            assert!(!capability_is_valid(bad), "{bad:?}");
        }
    }

    #[test]
    fn semver_ordering_is_numeric_not_lexical() {
        assert_eq!(parse_semver("0.1.0"), Some((0, 1, 0)));
        assert_eq!(parse_semver("0.10.0+sha256.abcdefabcdef"), Some((0, 10, 0)));
        assert!(parse_semver("0.10.0") > parse_semver("0.9.9"));
        assert_eq!(parse_semver("1"), None);
        assert_eq!(parse_semver("1.2.3.4"), None);
        assert_eq!(parse_semver("x.y.z"), None);
    }

    #[test]
    fn the_manifest_schema_covers_every_manifest_field() {
        let schema: Value = serde_json::from_str(include_str!(
            "../../../packages/contracts/v1/extension-manifest.schema.json"
        ))
        .expect("extension-manifest schema is valid JSON");
        let manifest = &schema["$defs"]["Manifest"];
        let mut schema_fields: Vec<&str> = manifest["properties"]
            .as_object()
            .expect("Manifest properties")
            .keys()
            .map(String::as_str)
            .collect();
        schema_fields.sort_unstable();
        let mut rust_fields = MANIFEST_FIELDS.to_vec();
        rust_fields.sort_unstable();
        assert_eq!(schema_fields, rust_fields);
        let mut required: Vec<&str> = manifest["required"]
            .as_array()
            .expect("Manifest required")
            .iter()
            .map(|item| item.as_str().unwrap())
            .collect();
        required.sort_unstable();
        assert_eq!(required, rust_fields, "every manifest field is required");
        assert_eq!(manifest["additionalProperties"], false);
        // The closed vocabulary in the schema matches the Rust constants.
        assert_eq!(schema["$defs"]["Kind"]["enum"], json!(ALLOWED_KINDS));
        assert_eq!(
            schema["$defs"]["Rejected"]["properties"]["code"]["enum"],
            json!(REJECTION_CODES)
        );
        assert_eq!(
            schema["$defs"]["Dependency"]["properties"]["kind"]["enum"],
            json!([
                "worker_source",
                "python_interpreter",
                "route_manifest",
                "capability_map",
                "worker_protocol",
                "dependency_lock"
            ])
        );
    }

    #[test]
    fn rejection_codes_are_unique_and_bounded() {
        let unique: HashSet<&&str> = REJECTION_CODES.iter().collect();
        assert_eq!(unique.len(), REJECTION_CODES.len());
        for code in REJECTION_CODES {
            assert!(code.starts_with("EXT_"), "{code}");
            assert!(code.len() <= 48, "{code}");
        }
        let rejected = rejection("pdf.extract", "EXT_WORKER_MISSING");
        assert_eq!(rejected["extension_id"], "worker.pdf.extract");
        assert_eq!(rejected["capability"], "pdf.extract");
        assert_eq!(rejected["code"], "EXT_WORKER_MISSING");
        // Untrusted length is bounded before it reaches the response.
        let long = "x".repeat(500);
        let rejected = rejection(&long, "EXT_CAPABILITY_INVALID");
        assert_eq!(rejected["capability"].as_str().unwrap().len(), 120);
    }

    fn write_file(path: &Path, content: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, content).unwrap();
    }

    #[test]
    fn an_installed_layout_without_repository_evidence_is_derivable_and_honest() {
        // The installed runtime ships `workers/` beside the Core and carries none of `config/`,
        // `packages/` or `uv.lock`. The manifest still derives, and the absent evidence is null
        // instead of invented.
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let workers = root.join("workers");
        write_file(
            &workers.join("routes.json"),
            r#"{"schema":"archeaxis.worker-routes/v1","routes":{"pdf.extract":["document/worker_demo.py"]}}"#,
        );
        let worker = workers.join("document/worker_demo.py");
        write_file(&worker, "print('demo')\n");
        let observed = observe_route("pdf.extract", &worker, true, true).unwrap();
        assert_eq!(observed.worker_source, "workers/document/worker_demo.py");
        assert_eq!(observed.worker_source_basis, "install-root-relative");
        assert_eq!(observed.declaration_path, "workers/routes.json");
        assert!(observed.capability_ids.is_empty());
        assert!(observed.capability_map_sha256.is_none());
        assert!(observed.contract_sha256.is_none());
        let kinds: Vec<&str> = observed
            .dependencies
            .iter()
            .map(|dependency| dependency["kind"].as_str().unwrap())
            .collect();
        assert_eq!(
            kinds,
            vec!["worker_source", "python_interpreter", "route_manifest"]
        );
        let host = Host::current();
        let candidate = candidate_for(&observed, &host);
        assert_eq!(admit_fresh(&candidate, &observed, &host), Ok(()));
        assert_eq!(candidate["source"]["path_basis"], "install-root-relative");
        assert_eq!(candidate["refs"]["capability_map"], Value::Null);
        assert_eq!(candidate["io"]["contract"], Value::Null);
    }

    #[test]
    fn worker_layer_failures_are_named_before_the_gate() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        // A loose worker with no route manifest beside it is not a registered extension.
        let loose = root.join("loose/worker_demo.py");
        write_file(&loose, "print('x')\n");
        assert_eq!(
            observe_route("pdf.extract", &loose, true, true).err(),
            Some("EXT_ROUTE_REGISTRY_MISSING")
        );
        assert_eq!(
            observe_route("pdf.extract", &root.join("missing.py"), true, true).err(),
            Some("EXT_WORKER_MISSING")
        );
        // Installed layout: the declared worker and the declared capability are both enforced.
        let workers = root.join("workers");
        write_file(
            &workers.join("routes.json"),
            r#"{"schema":"archeaxis.worker-routes/v1","routes":{"pdf.extract":["document/worker_demo.py"]}}"#,
        );
        let worker = workers.join("document/worker_demo.py");
        write_file(&worker, "print('demo')\n");
        assert_eq!(
            observe_route("pdf.extract", &worker, true, false).err(),
            Some("EXT_DEPENDENCY_MISSING")
        );
        assert_eq!(
            observe_route("image.caption", &worker, true, true).err(),
            Some("EXT_ROUTE_UNDECLARED")
        );
        let other = workers.join("document/other.py");
        write_file(&other, "print('other')\n");
        assert_eq!(
            observe_route("pdf.extract", &other, true, true).err(),
            Some("EXT_ROUTE_DECLARATION_MISMATCH")
        );
        // The built-in text route is declared by the Core itself and is allowed without a
        // routes.json row.
        assert_eq!(
            observe_route("text.extract", &worker, true, true)
                .map(|observed| observed.default_route),
            Ok(true)
        );
    }
}

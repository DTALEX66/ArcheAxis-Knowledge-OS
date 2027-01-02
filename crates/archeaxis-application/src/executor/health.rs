//! Bounded, input-free observation of the existing worker hello contract.
use super::*;
use std::io::{BufRead, BufReader};

/// Node's fixed derived hello; no model, user content, or business task is sent.
pub(super) fn probe_node(
    staging: &Path,
    node: &Path,
    node_sha: &str,
    worker: &Path,
) -> serde_json::Value {
    let checked_at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or_default();
    let (status, checked) = if !file_usable(worker) {
        (
            "worker_missing",
            Err("worker file does not exist".to_string()),
        )
    } else if !file_usable(node) {
        (
            "interpreter_missing",
            Err("Node executable does not exist".to_string()),
        )
    } else if !derived::executable_matches(node, node_sha)
        || !derived::openmaic_worker_matches(worker)
    {
        (
            "handshake_failed",
            Err("Node or provider identity mismatch".to_string()),
        )
    } else {
        let checked =
            derived::node_hello(staging, node, worker, Duration::from_secs(2)).and_then(|value| {
                let doc = &value["document"];
                if value["exit_code"] != 0
                    || doc["schema"] != "archeaxis.derived-worker-hello/v1"
                    || doc["capability"] != "course.openmaic.scene-build"
                    || doc["version"] != 1
                    || doc["upstream_generation"] != "0.3.28"
                    || doc["core_transport"] != "NOT_CONNECTED"
                {
                    return Err("incompatible OpenMAIC Node hello".into());
                }
                Ok(())
            });
        (
            if checked.is_ok() {
                "handshake_ready"
            } else {
                "handshake_failed"
            },
            checked,
        )
    };
    serde_json::json!({"status":status,
        "checked_at_unix_ms":checked_at, "worker_identity":if checked.is_ok() {Some("course.openmaic.scene-build")} else {None},
        "runtime_dependency":null, "reason":checked.err(), "task_executed":false,
        "timeout_ms":null, "hello_timeout_ms":2000,
        "protocol":"archeaxis.derived-worker-hello/v1",
        "basis":"Pinned Node and worker bytes plus an input-free hello; the hello has a 2-second timeout, identity hashing is outside it; no task, model, persistent job or installed-runtime qualification"})
}

pub(super) fn probe(
    staging: &Path,
    python: &Path,
    worker: &Path,
    capability: &str,
    allow_site: bool,
) -> serde_json::Value {
    let checked_at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or_default();
    let derived_protocol = derived::supported(capability);
    let public_research_protocol = capability == "research.public";
    let observation = if !file_usable(worker) {
        (
            "worker_missing",
            Err("worker file does not exist".to_string()),
        )
    } else if !file_usable(python) {
        (
            "interpreter_missing",
            Err("interpreter file does not exist".to_string()),
        )
    } else {
        let checked = if public_research_protocol {
            public_research::health(staging, python, worker, allow_site)
        } else if derived_protocol {
            derived::run(
                staging,
                python,
                worker,
                allow_site,
                None,
                Duration::from_secs(2),
            )
            .and_then(|value| {
                let doc = &value["document"];
                if value["exit_code"] != 0
                    || doc["schema"] != "archeaxis.derived-worker-hello/v1"
                    || doc["capability"] != capability
                    || doc["version"] != 1
                {
                    return Err("incompatible derived worker hello".into());
                }
                Ok(serde_json::json!({"worker_identity":capability,"runtime_dependency":null}))
            })
        } else {
            handshake(staging, python, worker, capability, allow_site)
        };
        match checked {
            Ok(identity) => ("handshake_ready", Ok(identity)),
            Err(reason) => (
                match reason.as_str() {
                    "PDF_DEPENDENCY_MISSING" => "dependency_missing",
                    "PDF_DEPENDENCY_VERSION_UNKNOWN" => "dependency_version_unknown",
                    "PDF_DEPENDENCY_IMPORT_FAILED" => "dependency_import_failed",
                    "PDF_DEPENDENCY_UNOBSERVED" => "dependency_unobserved",
                    _ => "handshake_failed",
                },
                Err(reason),
            ),
        }
    };
    serde_json::json!({
        "status":observation.0, "checked_at_unix_ms":checked_at,
        "worker_identity":observation.1.as_ref().ok().map(|v| &v["worker_identity"]),
        "runtime_dependency":observation.1.as_ref().ok().map(|v| &v["runtime_dependency"]),
        "reason":observation.1.as_ref().err(),
        "task_executed":false, "timeout_ms":2000,
        "protocol":if public_research_protocol {public_research::HELLO_SCHEMA} else if derived_protocol { "archeaxis.derived-worker-hello/v1" } else { "NDJSON" },
        "basis":if public_research_protocol {"live --public-research-hello: fixed module/dependency imports, protocol, identity and capability only; no query, network or model call; provider reachability NOT_CHECKED"} else if derived_protocol { "live --hello: protocol and declared capability; a job has to run to verify dependencies, engines and output" } else { "live NDJSON hello: protocol, worker identity and advertised capability; PDF additionally imports its required engine and observes its version; no document executed or output qualified" },
    })
}

fn handshake(
    staging: &Path,
    python: &Path,
    worker: &Path,
    capability: &str,
    allow_site: bool,
) -> Result<serde_json::Value, String> {
    let dir = tempfile::tempdir_in(staging).map_err(|e| e.to_string())?;
    let mut command = Command::new(python);
    command.arg("-B");
    if !allow_site {
        command.arg("-S");
    }
    command.arg(worker).arg("--staging-root").arg(dir.path());
    // Match the real job's declared launch contract, including video's required
    // artifact root. A health probe owns only this temporary directory: no job
    // request or durable workspace artifact location is handed to the worker.
    if crate::attempts::ARTIFACT_ROOT_CAPABILITIES.contains(&capability) {
        let artifacts = dir.path().join("artifacts");
        std::fs::create_dir(&artifacts).map_err(|e| e.to_string())?;
        command.arg("--artifact-root").arg(&artifacts);
    }
    command
        .current_dir(dir.path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = OwnedChild(
        command
            .spawn()
            .map_err(|e| format!("worker health spawn: {e}"))?,
    );
    let stdout = child
        .0
        .stdout
        .take()
        .ok_or("worker health stdout unavailable")?;
    #[cfg(windows)]
    let cancel_handle = {
        use std::os::windows::io::AsHandle;
        stdout
            .as_handle()
            .try_clone_to_owned()
            .map_err(|e| format!("worker health cancellation handle unavailable: {e}"))?
    };
    let (send, receive) = mpsc::channel();
    let (drain_send, drain_receive) = mpsc::channel();
    let reader = thread::spawn(move || {
        let mut stdout = BufReader::new(stdout);
        let mut line = Vec::new();
        let result = (&mut stdout)
            .take((MAX_FRAME_BYTES + 1) as u64)
            .read_until(b'\n', &mut line)
            .map_err(|e| e.to_string())
            .and_then(|_| {
                if line.len() > MAX_FRAME_BYTES || !line.ends_with(b"\n") {
                    Err("missing, unterminated or oversized worker hello".into())
                } else {
                    String::from_utf8(line).map_err(|_| "worker hello is not UTF-8".into())
                }
            });
        let _ = send.send(result);
        // The existing input-free close emits one small rejected frame, not a job
        // result from an actual request. Retain only a bounded trailing receipt;
        // less than the limit proves EOF, and an excess frame fails qualification.
        let mut trailing = Vec::new();
        let drained = (&mut stdout).take(4097).read_to_end(&mut trailing).map(|_| trailing);
        let _ = drain_send.send(drained);
    });
    // Keep stdin open while awaiting hello. No request bytes or user content are sent.
    let result = receive
        .recv_timeout(Duration::from_secs(2))
        .map_err(|_| "worker hello timed out or closed".to_string())
        .and_then(|line| line)
        .and_then(|line| {
            let hello = decode_hello(&line).map_err(str::to_string)?;
            if !KNOWN_WORKER_IDENTITIES.contains(&hello.worker.name.as_str())
                || hello.worker.version != "1"
            {
                return Err("unexpected worker identity".into());
            }
            if !hello.capabilities.iter().any(|c| c == capability) {
                return Err(format!(
                    "worker does not advertise requested capability {capability}"
                ));
            }
            hello.require_runtime_dependency(capability).map_err(str::to_string)?;
            Ok(serde_json::json!({"worker_identity":hello.worker.name,"runtime_dependency":hello.runtime_dependency}))
        });
    // Windows venv launchers may own a second Python process. Close the
    // input-free handshake normally before killing the launcher: EOF lets the
    // actual worker exit and release its staging directory too.
    drop(child.0.stdin.take());
    let exit_deadline = Instant::now() + Duration::from_millis(500);
    let exit = loop {
        match child.0.try_wait() {
            Ok(Some(status)) => break status.code().ok_or_else(|| "worker health exit unverified".to_owned()),
            Err(error) => break Err(format!("worker health exit unverified: {error}")),
            Ok(None) if Instant::now() < exit_deadline => {
                thread::sleep(Duration::from_millis(10));
            }
            Ok(None) => break Err("worker health exit unverified before timeout".into()),
        }
    };
    drop(child);
    let drained = finish_worker_pipe_tasks(
        [reader],
        Duration::from_secs(1),
        #[cfg(windows)]
        &[cancel_handle],
    );
    let trailing = if drained {
        drain_receive.try_recv()
            .map_err(|_| "worker health pipe cleanup incomplete".to_owned())
            .and_then(|receipt| receipt.map_err(|error| format!("worker health pipe read failed: {error}")))
    } else {
        Err("worker health pipe cleanup incomplete".into())
    };
    let closure = match (exit, trailing) {
        (Ok(code), Ok(bytes)) if health_close_valid(code, &bytes) => Ok(()),
        (Ok(_), Ok(_)) => Err("worker health exit or empty-request receipt unexpected".into()),
        (Err(exit), Err(pipe)) => Err(format!("{exit}; {pipe}")),
        (Err(reason), _) | (_, Err(reason)) => Err(reason),
    };
    let result = require_health_cleanup(result, closure);
    require_health_cleanup(
        result,
        dir.close().map_err(|error| format!("worker health staging cleanup unverified: {error}")),
    )
}

// The declared NDJSON health probe never sends a job. Its exact current
// single-shot transport rejects EOF as an empty request and normally exits 1.
// Require that exact receipt, not arbitrary exit 1; zero with no trailing frame
// is the normal hello-only close. The 4097-byte read cap means an accepted
// receipt of at most 4096 bytes was read to EOF.
fn health_close_valid(code: i32, trailing: &[u8]) -> bool {
    if code == 0 {
        return trailing.is_empty();
    }
    if code != 1 || trailing.len() > 4096 || trailing.last() != Some(&b'\n') {
        return false;
    }
    serde_json::from_slice::<serde_json::Value>(trailing).is_ok_and(|receipt| {
        receipt == serde_json::json!({
            "schema": "archeaxis.worker-response/v1", "type": "job_result",
            "request_id": "", "job_id": "", "attempt": 1, "protocol_minor": 0,
            "status": "rejected", "outputs": [], "measurements": {}, "warnings": [],
            "error": {"code": "AAK-VAL-001", "message": "request line is empty", "retryable": false}
        })
    })
}

fn require_health_cleanup<T>(result: Result<T, String>, cleanup: Result<(), String>) -> Result<T, String> {
    match cleanup {
        Ok(()) => result,
        Err(cleanup) => Err(match result {
            Ok(_) => cleanup,
            Err(reason) => format!("{reason}; {cleanup}"),
        }),
    }
}

#[cfg(test)]
mod cleanup_tests {
    use super::{health_close_valid, require_health_cleanup};

    #[test]
    fn exact_input_free_ndjson_rejection_is_a_normal_close_not_a_business_success() {
        let mut expected = serde_json::json!({
            "schema": "archeaxis.worker-response/v1", "type": "job_result",
            "request_id": "", "job_id": "", "attempt": 1, "protocol_minor": 0,
            "status": "rejected", "outputs": [], "measurements": {}, "warnings": [],
            "error": {"code": "AAK-VAL-001", "message": "request line is empty", "retryable": false}
        });
        let encode = |value: &serde_json::Value| {
            let mut bytes = serde_json::to_vec(value).unwrap();
            bytes.push(b'\n');
            bytes
        };
        let valid = encode(&expected);
        assert!(health_close_valid(0, b""));
        assert!(health_close_valid(1, &valid));
        assert!(!health_close_valid(0, &valid));
        assert!(!health_close_valid(1, b""));
        assert!(!health_close_valid(2, &valid));
        assert!(!health_close_valid(1, &valid[..valid.len() - 1]));
        assert!(!health_close_valid(1, &[valid.as_slice(), valid.as_slice()].concat()));
        assert!(!health_close_valid(1, &vec![b'x'; 4097]));
        expected["error"]["message"] = serde_json::json!("different failure");
        assert!(!health_close_valid(1, &encode(&expected)));
    }

    #[test]
    fn hello_only_qualifies_after_normal_verified_cleanup() {
        assert_eq!(require_health_cleanup(Ok("identity"), Ok(())), Ok("identity"));
        assert_eq!(
            require_health_cleanup(Ok("identity"), Err("worker health exit unverified before timeout".into())),
            Err("worker health exit unverified before timeout".into())
        );
        assert_eq!(
            require_health_cleanup(Ok("identity"), Err("worker health pipe cleanup incomplete".into())),
            Err("worker health pipe cleanup incomplete".into())
        );
    }

    #[test]
    fn cleanup_does_not_hide_the_original_hello_failure() {
        assert_eq!(
            require_health_cleanup::<()>(Err("worker hello timed out".into()), Err("worker health pipe cleanup incomplete".into())),
            Err("worker hello timed out; worker health pipe cleanup incomplete".into())
        );
        assert_eq!(
            require_health_cleanup::<()>(Err("PDF_DEPENDENCY_MISSING".into()), Ok(())),
            Err("PDF_DEPENDENCY_MISSING".into())
        );
    }
}

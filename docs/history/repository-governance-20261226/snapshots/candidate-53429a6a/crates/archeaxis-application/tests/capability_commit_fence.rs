//! B01 R2: capability withdrawal is enforced at the job commit boundary.
//!
//! These tests exercise the real SQLite writer: a job claimed while enabled must not be able to
//! publish `jobs::complete_tx`, `job_outputs`, transforms or artifacts after the capability has
//! been disabled, and a settings read failure inside the claim transaction must be distinguishable
//! from a recorded disable. No worker or network is involved.

use archeaxis_application::{attempts, bootstrap, jobs};
use archeaxis_domain::source::{self, ImportOutcome};
use archeaxis_sidecar_protocol::worker::{Output, Request, Response};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::time::Duration;

fn setup() -> (tempfile::TempDir, rusqlite::Connection) {
    let dir = tempfile::tempdir().unwrap();
    let (mut conn, _) = bootstrap(dir.path().join("attempt.sqlite").to_str().unwrap()).unwrap();
    let sid = match source::import_source(&mut conn, "中😀\r\n".as_bytes(), "test.txt", None)
        .unwrap()
    {
        ImportOutcome::Imported { source_id, .. } => source_id,
        _ => unreachable!(),
    };
    jobs::enqueue(&mut conn, "j", "text", &sid).unwrap();
    (dir, conn)
}

fn output(req: &Request) -> (Response, Vec<Vec<u8>>) {
    let payloads = vec![
        "中😀\r\n".as_bytes().to_vec(),
        serde_json::to_vec(&json!([
        {"kind":"line","path":["line-1"],"char_start":0,"char_end":4}]))
        .unwrap(),
        serde_json::to_vec(
            &json!({"engine":"python-worker-text","engine_version":"0.1.0","params":{},
            "loss_note":null,"losses":[],"covered":1,"total":1,"coverage":1.0}),
        )
        .unwrap(),
    ];
    let meta = [
        ("text", "archeaxis.text/v1", "text/plain; charset=utf-8"),
        (
            "document_structure",
            "archeaxis.document-structure/v1",
            "application/json",
        ),
        (
            "loss_report",
            "archeaxis.loss-receipt/v1",
            "application/json",
        ),
    ];
    let outputs = meta
        .into_iter()
        .zip(&payloads)
        .map(|((kind, schema, media), bytes)| {
            let sha = hex::encode(Sha256::digest(bytes));
            Output {
                kind: kind.into(),
                schema: schema.into(),
                media_type: media.into(),
                byte_length: bytes.len() as u64,
                uri: format!("job://output/{sha}"),
                sha256: sha,
                authority_effect: "candidate_or_measurement_only".into(),
            }
        })
        .collect();
    (
        Response {
            schema: "archeaxis.worker-response/v1".into(),
            message_type: "job_result".into(),
            request_id: req.request_id.clone(),
            job_id: req.job_id.clone(),
            attempt: req.attempt,
            protocol_minor: 0,
            status: "succeeded".into(),
            outputs,
            measurements: Default::default(),
            warnings: vec![],
            error: None,
        },
        payloads,
    )
}

fn output_count(conn: &rusqlite::Connection) -> i64 {
    conn.query_row("SELECT count(*) FROM job_outputs", [], |r| r.get(0))
        .unwrap()
}

fn attempt_state(conn: &rusqlite::Connection) -> String {
    conn.query_row("SELECT state FROM job_attempts WHERE job_id='j'", [], |r| {
        r.get(0)
    })
    .unwrap()
}

#[test]
fn disabled_capability_refuses_finish_and_leaves_zero_outputs() {
    let (_dir, mut conn) = setup();
    let req = attempts::claim(&mut conn, "j", "r", 5000).unwrap();
    let (response, bytes) = output(&req);
    archeaxis_store_sqlite::capability_settings::set_enabled(&conn, "text.extract", false).unwrap();

    let error = attempts::finish(&mut conn, &req, &response, &bytes)
        .expect_err("a disabled capability must not commit a successful job");
    let text = error.to_string();
    assert!(
        text.contains("text.extract") && text.contains("disabled"),
        "the refusal must name the capability and the reason: {text}"
    );
    assert_eq!(
        attempt_state(&conn),
        "running",
        "the attempt is not a success"
    );
    assert_eq!(
        jobs::job_state(&conn, "j").unwrap().as_deref(),
        Some("running"),
        "jobs.complete_tx must not have run"
    );
    assert_eq!(output_count(&conn), 0, "no job_outputs may be published");
    assert_eq!(
        conn.query_row("SELECT count(*) FROM transforms", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        0
    );

    // The executor's terminal write records the readable reason and never publishes output.
    attempts::terminate(&mut conn, &req, "cancelled", &text).unwrap();
    assert_eq!(attempt_state(&conn), "cancelled");
    assert_eq!(
        jobs::job_state(&conn, "j").unwrap().as_deref(),
        Some("cancelled")
    );
    assert_eq!(output_count(&conn), 0);
    let stored: String = conn
        .query_row(
            "SELECT error FROM job_attempts WHERE job_id='j' AND attempt=1",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(stored, text);
}

#[test]
fn unreadable_settings_refuses_finish_and_leaves_zero_outputs() {
    let (_dir, mut conn) = setup();
    let req = attempts::claim(&mut conn, "j", "r", 5000).unwrap();
    let (response, bytes) = output(&req);
    conn.execute("DROP TABLE capability_settings", []).unwrap();

    let error = attempts::finish(&mut conn, &req, &response, &bytes)
        .expect_err("unknown permission must not commit a successful job");
    let text = error.to_string();
    assert!(
        text.contains("settings") && text.contains("unavailable"),
        "the refusal must say the capability settings were unavailable: {text}"
    );
    assert_eq!(attempt_state(&conn), "running");
    assert_eq!(
        jobs::job_state(&conn, "j").unwrap().as_deref(),
        Some("running")
    );
    assert_eq!(output_count(&conn), 0);
    assert_eq!(
        conn.query_row("SELECT count(*) FROM transforms", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        0
    );

    // Failed (not cancelled) is the executor's terminal outcome for unknown settings.
    attempts::terminate(&mut conn, &req, "failed", &text).unwrap();
    assert_eq!(attempt_state(&conn), "failed");
    assert_eq!(output_count(&conn), 0);
}

/// Replays the shared commit path with a real second SQLite connection: whichever of
/// `disable` and `finish` reaches the writer first wins, and a refused finish never leaves a
/// successful job or any output behind.
#[test]
fn concurrent_disable_and_finish_never_both_succeed() {
    let mut finish_ok = 0;
    let mut disable_won = 0;
    for round in 0..12 {
        // Fresh workspace for each round so the two orders are both reachable.
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("racer.sqlite");
        let mut conn = bootstrap(db.to_str().unwrap()).unwrap().0;
        let sid = match source::import_source(&mut conn, b"racing job", "race.txt", None).unwrap() {
            ImportOutcome::Imported { source_id, .. } => source_id,
            _ => unreachable!(),
        };
        jobs::enqueue(&mut conn, "j", "text", &sid).unwrap();
        let req = attempts::claim(&mut conn, "j", "r", 5000).unwrap();
        let (response, bytes) = output(&req);
        drop(conn);

        let barrier = std::sync::Arc::new(std::sync::Barrier::new(2));
        let db_disable = db.clone();
        let b1 = barrier.clone();
        let disable = std::thread::spawn(move || {
            let conn = rusqlite::Connection::open(&db_disable).unwrap();
            conn.busy_timeout(Duration::from_secs(5)).unwrap();
            b1.wait();
            // Retry only on busy: a lost busy race is not a capability decision.
            for _ in 0..50 {
                match archeaxis_store_sqlite::capability_settings::set_enabled(
                    &conn,
                    "text.extract",
                    false,
                ) {
                    Ok(()) => return true,
                    Err(_) => std::thread::sleep(Duration::from_millis(2)),
                }
            }
            false
        });
        let db_finish = db.clone();
        let b2 = barrier.clone();
        let finish = std::thread::spawn(move || {
            let mut conn = rusqlite::Connection::open(&db_finish).unwrap();
            conn.busy_timeout(Duration::from_secs(5)).unwrap();
            b2.wait();
            attempts::finish(&mut conn, &req, &response, &bytes).is_ok()
        });
        assert!(
            disable.join().unwrap(),
            "round {round}: disable write failed"
        );
        let finish_ok_round = finish.join().unwrap();
        let check = rusqlite::Connection::open(&db).unwrap();
        let state: String = check
            .query_row("SELECT state FROM jobs WHERE job_id='j'", [], |r| r.get(0))
            .unwrap();
        let outputs: i64 = check
            .query_row("SELECT count(*) FROM job_outputs", [], |r| r.get(0))
            .unwrap();
        let enabled: bool =
            archeaxis_store_sqlite::capability_settings::is_enabled(&check, "text.extract")
                .unwrap();
        assert!(!enabled, "round {round}: disable must be persisted");
        if finish_ok_round {
            finish_ok += 1;
            assert_eq!(
                state, "succeeded",
                "round {round}: finish Ok must be the commit"
            );
            assert_eq!(outputs, 3, "round {round}: committed job has its outputs");
        } else {
            disable_won += 1;
            assert_ne!(
                state, "succeeded",
                "round {round}: refused finish must not leave a successful job"
            );
            assert_eq!(
                outputs, 0,
                "round {round}: refused finish must leave zero outputs"
            );
        }
    }
    assert!(
        finish_ok + disable_won == 12,
        "every round must resolve to exactly one side"
    );
    assert!(
        finish_ok > 0 || disable_won > 0,
        "the race must actually have run"
    );
}

fn media_setup() -> (
    tempfile::TempDir,
    rusqlite::Connection,
    Request,
    std::path::PathBuf,
    std::path::PathBuf,
) {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("workspace.sqlite");
    let (mut conn, _) = bootstrap(db.to_str().unwrap()).unwrap();
    let id = match source::import_source(&mut conn, b"immutable original video", "lesson.mp4", None)
        .unwrap()
    {
        ImportOutcome::Imported { source_id, .. } => source_id,
        _ => unreachable!(),
    };
    jobs::enqueue(&mut conn, "video-job", "video", &id).unwrap();
    let req = attempts::claim(&mut conn, "video-job", "video-request", 300000).unwrap();
    let root = dir.path().join("staging");
    std::fs::create_dir(&root).unwrap();
    let image = root.join("frame.jpg");
    std::fs::write(&image, b"actual controlled decoded bytes").unwrap();
    (dir, conn, req, root, image)
}

fn media_receipt(req: &Request, path: &std::path::Path) -> (Response, Vec<Vec<u8>>) {
    let frame = b"actual controlled decoded bytes";
    let sha = hex::encode(Sha256::digest(frame));
    let body = json!({"engine":"python-worker-video","engine_version":"0.1.0","params":{"worker_output":{"source_sha256":req.inputs[0].sha256,"duration_ms":1000,"frames":[{"path":path.to_str().unwrap(),"sha256":sha,"sampling_seek_requested_ms":0}],"audio_wav":null,"visual_results":[]}},"loss_note":"sampled only, actual PTS unavailable","losses":[],"covered":1,"total":1,"coverage":1.0});
    let bytes = vec![
        b"known".to_vec(),
        serde_json::to_vec(&json!([{"kind":"line","path":["line-1"],"char_start":0,"char_end":5}]))
            .unwrap(),
        serde_json::to_vec(&body).unwrap(),
    ];
    let outputs = [
        ("text", "archeaxis.text/v1", "text/plain; charset=utf-8"),
        (
            "document_structure",
            "archeaxis.document-structure/v1",
            "application/json",
        ),
        (
            "loss_report",
            "archeaxis.loss-receipt/v1",
            "application/json",
        ),
    ]
    .into_iter()
    .zip(&bytes)
    .map(|((kind, schema, media), data)| {
        let sha = hex::encode(Sha256::digest(data));
        Output {
            kind: kind.into(),
            schema: schema.into(),
            media_type: media.into(),
            byte_length: data.len() as u64,
            uri: format!("job://output/{sha}"),
            sha256: sha,
            authority_effect: "candidate_or_measurement_only".into(),
        }
    })
    .collect();
    (
        Response {
            schema: "archeaxis.worker-response/v1".into(),
            message_type: "job_result".into(),
            request_id: req.request_id.clone(),
            job_id: req.job_id.clone(),
            attempt: req.attempt,
            protocol_minor: 0,
            status: "succeeded".into(),
            outputs,
            measurements: Default::default(),
            warnings: vec![],
            error: None,
        },
        bytes,
    )
}

#[test]
fn finish_with_artifacts_video_path_is_also_fenced() {
    let (_dir, mut conn, req, root, image) = media_setup();
    let (response, payloads) = media_receipt(&req, &image);
    let frame_sha = hex::encode(Sha256::digest(b"actual controlled decoded bytes"));
    archeaxis_store_sqlite::capability_settings::set_enabled(&conn, "media.video", false).unwrap();
    let error = attempts::finish_with_artifacts(&mut conn, &req, &response, &payloads, &root)
        .expect_err("the media.video artifact path must obey the same commit fence");
    let text = error.to_string();
    assert!(
        text.contains("media.video") && text.contains("disabled"),
        "{text}"
    );
    let state: String = conn
        .query_row(
            "SELECT state FROM job_attempts WHERE job_id='video-job'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(state, "running");
    let job: String = conn
        .query_row("SELECT state FROM jobs WHERE job_id='video-job'", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(job, "running");
    assert_eq!(output_count(&conn), 0);
    assert!(
        conn.query_row(
            "SELECT loss_receipt FROM jobs WHERE job_id='video-job'",
            [],
            |r| { r.get::<_, Option<String>>(0) }
        )
        .unwrap()
        .is_none(),
        "no loss receipt with artifact adoption may be written"
    );
    assert!(
        archeaxis_store_sqlite::raw_objects::read(&conn, &frame_sha).is_err(),
        "the video frame must not be adopted into CAS"
    );
    attempts::terminate(&mut conn, &req, "cancelled", &text).unwrap();
    assert_eq!(output_count(&conn), 0);
}

#[test]
fn media_video_finish_with_enabled_capability_still_commits() {
    // The positive control keeps the fence from being a blanket refusal of media.video.
    let (_dir, mut conn, req, root, image) = media_setup();
    let (response, payloads) = media_receipt(&req, &image);
    attempts::finish_with_artifacts(&mut conn, &req, &response, &payloads, &root).unwrap();
    assert_eq!(
        jobs::job_state(&conn, "video-job").unwrap().as_deref(),
        Some("succeeded")
    );
    assert_eq!(output_count(&conn), 3);
}

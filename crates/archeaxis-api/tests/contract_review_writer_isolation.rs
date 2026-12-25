//! Regression evidence that FSRS scheduling is outside the single writer.
//!
//! `docs/architecture/CURRENT_ARCHITECTURE.md` used to claim the review route waited for the FSRS
//! worker inside the `with_store` callback. `record_stateful_review` is now three-phase:
//!
//! 1. a short writer read (`submit_wait`) snapshots the prior FSRS card and effective instant;
//! 2. the scheduler subprocess runs entirely outside the writer (bounded at 20 s);
//! 3. a short writer transaction re-checks access, compares the snapshotted card with the current
//!    `latest_fsrs_state_json` (basis guard), validates the worker answer and commits.
//!
//! These tests launch the real `archeaxis-api` binary and drive it over loopback HTTP. The FSRS
//! worker is a synthetic script selected through `ARCHEAXIS_SCHEDULER_WORKER`; its delay and gate
//! are owned by the test, so the `fsrs` result is deterministic and does not depend on the donor
//! interpreter importing `fsrs`.
//!
//! Three behaviours are pinned:
//! - a slow scheduler does not hold the writer: real HTTP writes finish while the worker sleeps;
//! - two reviews computed from the same prior state never both commit: one is 201, the stale one
//!   is 409 `schedule basis conflict`, and the stored event matches only the winner;
//! - replaying one `client_event_id` returns the original receipt without a second event, and the
//!   same key with a changed payload is 409 `event_key conflict`.
//!
//! A Store-level negative control at the bottom calibrates the timing detector: while one writer
//! callback is occupied, a write queued behind it really does wait. That is the shape the old
//! in-writer FSRS wait had; the control proves the detector can see it without rebuilding the
//! old route.
//!
//! `contract_review_cost.rs` measures what a review still costs (the subprocess round trip); this
//! file pins what that cost does *not* hold.

use std::{
    io::{BufRead, BufReader, Read, Write},
    net::TcpStream,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};

const TOKEN: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const MACHINE: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const SESSION: &str = "cccccccccccccccccccccccccccccccc";

/// The test-side stand-in for `services/python-workers/learning/worker_schedule.py`.
///
/// It speaks the same one-request/one-response JSON protocol as the real worker. `DELAY_MS` sleeps
/// after announcing itself; `GATE_DIR` additionally holds the answer until the test creates a
/// `release` file, which makes the two-review race deterministic (both snapshots are taken before
/// either schedule is returned). `MARKER_DIR` receives `started-<pid>-<ns>.flag` files the test
/// polls to prove the scheduler is actually running.
const WORKER_SCRIPT: &str = r##"
import json
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path


def main():
    request = json.loads(sys.stdin.read())
    marker_dir = os.environ.get("ARCHEAXIS_TEST_FSRS_MARKER_DIR", "")
    if marker_dir:
        directory = Path(marker_dir)
        directory.mkdir(parents=True, exist_ok=True)
        marker = directory / ("started-%d-%d.flag" % (os.getpid(), time.time_ns()))
        marker.write_text("started", encoding="utf-8")
    delay = float(os.environ.get("ARCHEAXIS_TEST_FSRS_DELAY_MS", "0")) / 1000.0
    if delay > 0:
        time.sleep(delay)
    gate = os.environ.get("ARCHEAXIS_TEST_FSRS_GATE_DIR", "")
    if gate:
        release = Path(gate) / "release"
        timeout = float(os.environ.get("ARCHEAXIS_TEST_FSRS_GATE_TIMEOUT_MS", "15000")) / 1000.0
        deadline = time.monotonic() + timeout
        while not release.exists() and time.monotonic() < deadline:
            time.sleep(0.01)
    now = request.get("now") or "2026-09-02T00:00:00+00:00"
    moment = datetime.fromisoformat(str(now).replace("Z", "+00:00"))
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    due = (moment + timedelta(minutes=10)).isoformat()
    print(json.dumps({
        "item_key": request.get("item_key"),
        "authority": "fsrs",
        "next_review_days": 0,
        "scheduled_days": 0,
        "due": due,
        "state": "learning",
        "stability": 2.3065,
        "difficulty": 5.0,
        "step": 1,
        "last_review": moment.isoformat(),
    }))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"error": "%s: %s" % (type(exc).__name__, exc), "authority": "fsrs"}))
        raise SystemExit(1)
"##;

fn write_synthetic_worker(dir: &Path) -> PathBuf {
    let path = dir.join("synthetic_fsrs_worker.py");
    std::fs::write(&path, WORKER_SCRIPT).unwrap();
    path
}

fn python() -> String {
    std::env::var("ARCHEAXIS_PYTHON").expect(
        "contract_review_writer_isolation requires ARCHEAXIS_PYTHON; run through scripts/runtime/dev.py",
    )
}

struct Owned(Child);
impl Drop for Owned {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

struct Session {
    _child: Owned,
    port: u16,
}

fn launch(dir: &Path, python: &str, worker: &Path, extra_env: &[(&str, &str)]) -> Session {
    let mut command = Command::new(env!("CARGO_BIN_EXE_archeaxis-api"));
    command
        .arg(dir.join("ws.sqlite"))
        .arg("0")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .current_dir(dir)
        .env("ARCHEAXIS_PYTHON", python)
        .env("ARCHEAXIS_SCHEDULER_WORKER", worker);
    for (key, value) in extra_env {
        command.env(key, value);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = Owned(command.spawn().unwrap());
    writeln!(
        child.0.stdin.take().unwrap(),
        "{}",
        serde_json::json!({
            "launch_token": TOKEN, "machine_token": MACHINE, "session_id": SESSION,
            "actor": "human", "protocol": "archeaxis.desktop-launch/v2"
        })
    )
    .unwrap();
    let stdout = child.0.stdout.take().unwrap();
    let (send, receive) = mpsc::channel();
    thread::spawn(move || {
        for line in BufReader::new(stdout).lines() {
            if send.send(line.unwrap()).is_err() {
                break;
            }
        }
    });
    let line = receive
        .recv_timeout(Duration::from_secs(15))
        .expect("bounded readiness");
    let port = line
        .rsplit(':')
        .next()
        .and_then(|p| p.trim().parse().ok())
        .unwrap();
    Session {
        _child: child,
        port,
    }
}

struct HttpResponse {
    status: u16,
    raw: String,
    json: serde_json::Value,
}

impl HttpResponse {
    fn body(&self) -> String {
        format!("status {} body {}", self.status, self.raw)
    }
}

fn request(port: u16, method: &str, path: &str, body: Option<&str>) -> HttpResponse {
    let mut socket = TcpStream::connect(("127.0.0.1", port)).unwrap();
    socket
        .set_read_timeout(Some(Duration::from_secs(40)))
        .unwrap();
    let payload = body.unwrap_or("");
    write!(
        socket,
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\
         x-archeaxis-launch-token: {TOKEN}\r\nContent-Type: application/json\r\n\
         idempotency-key: isolation-key\r\nContent-Length: {}\r\n\r\n{payload}",
        payload.len()
    )
    .unwrap();
    let mut response = String::new();
    socket.read_to_string(&mut response).unwrap();
    let status = response
        .split_whitespace()
        .nth(1)
        .unwrap_or("0")
        .parse()
        .unwrap_or(0);
    let raw = response.split("\r\n\r\n").nth(1).unwrap_or("").to_owned();
    let json = serde_json::from_str(&raw).unwrap_or(serde_json::Value::Null);
    HttpResponse { status, raw, json }
}

struct Seed {
    assessment_id: String,
    knowledge_version: String,
}

fn seed(port: u16) -> Seed {
    let imported = request(
        port,
        "POST",
        "/api/v1/imports",
        Some(r#"{"name":"a.txt","content_base64":"YWxwaGE="}"#),
    );
    assert!(
        imported.status == 201 || imported.status == 202,
        "seed import: {}",
        imported.body()
    );
    let knowledge = request(
        port,
        "POST",
        "/api/v1/knowledge-items",
        Some(
            r#"{"knowledge_type":"NOTE","body":"a note","status":"accepted","created_by":"human"}"#,
        ),
    );
    assert_eq!(
        knowledge.status,
        201,
        "seed knowledge: {}",
        knowledge.body()
    );
    let knowledge_id = knowledge.json["knowledge_id"].as_str().unwrap().to_owned();
    let reference = request(
        port,
        "POST",
        "/api/v1/learning/items/card-1/references",
        Some(&serde_json::json!({"knowledge_id": knowledge_id}).to_string()),
    );
    assert_eq!(
        reference.status,
        201,
        "seed reference: {}",
        reference.body()
    );
    let assessment = request(
        port,
        "POST",
        "/api/v1/learning/items/card-1/assessment",
        Some(&serde_json::json!({"knowledge_id": knowledge_id}).to_string()),
    );
    assert_eq!(
        assessment.status,
        201,
        "seed assessment: {}",
        assessment.body()
    );
    Seed {
        assessment_id: assessment.json["assessment_id"]
            .as_str()
            .unwrap()
            .to_owned(),
        knowledge_version: assessment.json["knowledge_version"]
            .as_str()
            .unwrap()
            .to_owned(),
    }
}

/// The full answer-bound stateful review body: the same shape the M0 path sends.
fn review_body(client_event_id: &str, now: &str, seed: &Seed) -> String {
    serde_json::json!({
        "item_key": "card-1",
        "client_event_id": client_event_id,
        "correct": true,
        "rating": 3,
        "now": now,
        "answer": "alpha",
        "assessment_id": seed.assessment_id,
        "knowledge_version": seed.knowledge_version,
    })
    .to_string()
}

fn history(port: u16) -> HttpResponse {
    request(port, "GET", "/api/v1/learning/events/card-1", None)
}

fn wait_for_markers(dir: &Path, expected: usize, timeout: Duration) -> Vec<PathBuf> {
    let deadline = Instant::now() + timeout;
    loop {
        let mut markers: Vec<PathBuf> = std::fs::read_dir(dir)
            .map(|entries| {
                entries
                    .filter_map(|entry| entry.ok())
                    .map(|entry| entry.path())
                    .filter(|path| {
                        path.file_name()
                            .and_then(|name| name.to_str())
                            .is_some_and(|name| name.starts_with("started-"))
                    })
                    .collect()
            })
            .unwrap_or_default();
        markers.sort();
        if markers.len() >= expected {
            return markers;
        }
        assert!(
            Instant::now() < deadline,
            "expected {expected} scheduler start markers in {}, found {}",
            dir.display(),
            markers.len()
        );
        thread::sleep(Duration::from_millis(10));
    }
}

/// A real independent HTTP write while the FSRS worker is known to be running.
///
/// The synthetic worker announces itself and then sleeps 3 s. While it sleeps the test creates a
/// knowledge item and imports a new source. Both are canonical writes through the same single
/// writer queue the review uses. They must finish in a small fraction of the worker delay and
/// strictly before the review returns; the review must still settle as `fsrs`.
#[test]
fn a_slow_scheduler_does_not_hold_the_writer_for_independent_http_writes() {
    let dir = tempfile::tempdir().unwrap();
    let worker = write_synthetic_worker(dir.path());
    let python = python();
    let delay_ms = 3000u64;
    let delay_text = delay_ms.to_string();
    let marker_dir = dir.path().to_string_lossy().into_owned();
    let session = launch(
        dir.path(),
        &python,
        &worker,
        &[
            ("ARCHEAXIS_TEST_FSRS_DELAY_MS", delay_text.as_str()),
            ("ARCHEAXIS_TEST_FSRS_MARKER_DIR", marker_dir.as_str()),
        ],
    );
    let port = session.port;
    let seed = seed(port);
    let body = review_body("isolated-review-1", "2026-09-02T00:00:00+00:00", &seed);

    let (send, receive) = mpsc::channel();
    let review_thread = thread::spawn(move || {
        let started = Instant::now();
        let response = request(port, "POST", "/api/v1/learning/reviews", Some(&body));
        let finished = Instant::now();
        let _ = send.send((response, started, finished));
    });

    // Only proceed once the synthetic worker has started: the review has already snapshotted the
    // FSRS card and released the writer, and is now waiting on the subprocess.
    wait_for_markers(dir.path(), 1, Duration::from_secs(20));

    // Real canonical write #1: a knowledge item.
    let writes_started = Instant::now();
    let knowledge = request(
        port,
        "POST",
        "/api/v1/knowledge-items",
        Some(
            r#"{"knowledge_type":"NOTE","body":"independent write while the scheduler is paused","status":"accepted","created_by":"human"}"#,
        ),
    );
    let knowledge_elapsed = writes_started.elapsed();
    assert_eq!(
        knowledge.status,
        201,
        "knowledge write during scheduling: {}",
        knowledge.body()
    );
    assert!(
        knowledge.json["knowledge_id"].is_string(),
        "knowledge write receipt: {}",
        knowledge.body()
    );

    // Real canonical write #2: a fresh source import (not a duplicate).
    let import_started = Instant::now();
    let imported = request(
        port,
        "POST",
        "/api/v1/imports",
        Some(r#"{"name":"independent.txt","content_base64":"YmVoYXZpb3I="}"#),
    );
    let import_elapsed = import_started.elapsed();
    assert_eq!(
        imported.status,
        202,
        "import write during scheduling: {}",
        imported.body()
    );
    assert_eq!(
        imported.json["duplicate"],
        false,
        "the import must be a real new write: {}",
        imported.body()
    );
    let writes_finished = Instant::now();
    let writes_elapsed = writes_started.elapsed();

    let (review, review_started, review_finished) = receive
        .recv_timeout(Duration::from_secs(30))
        .expect("the review must answer once the worker delay elapses");
    review_thread.join().unwrap();
    let review_elapsed = review_finished.duration_since(review_started);

    assert_eq!(review.status, 201, "review: {}", review.body());
    let receipt = &review.json;
    assert_eq!(receipt["duplicate"], false, "{receipt}");
    assert_eq!(
        receipt["schedule_authority"], "fsrs",
        "a worker that answers in protocol must still produce a real fsrs schedule: {receipt}"
    );
    assert_eq!(receipt["next_review"], "2026-09-02T00:10:00+00:00");
    assert_eq!(receipt["next_review_days"], 0);
    assert_eq!(receipt["schedule_state"]["state"], "learning");

    // The worker delay really happened; the review is not passing because it failed fast.
    assert!(
        review_elapsed >= Duration::from_millis(delay_ms - 250),
        "review returned in {review_elapsed:?}, before the synthetic worker's {delay_ms} ms delay"
    );
    assert!(
        review_elapsed < Duration::from_secs(20),
        "review exceeded the bounded scheduler horizon: {review_elapsed:?}"
    );

    // Writer-isolation assertion: both independent writes finish well inside the worker delay.
    assert!(
        writes_elapsed < Duration::from_millis(1500),
        "two independent HTTP writes took {writes_elapsed:?} while the FSRS worker was sleeping for \
         {delay_ms} ms (knowledge {knowledge_elapsed:?}, import {import_elapsed:?}); the writer \
         appears to be held by the scheduler"
    );
    let early_margin = review_finished.saturating_duration_since(writes_finished);
    assert!(
        early_margin >= Duration::from_millis(1000),
        "the independent writes finished only {early_margin:?} before the review returned \
         (review {review_elapsed:?}); they did not clearly overlap the scheduler wait"
    );
    eprintln!(
        "writer-isolation reading: worker_delay={delay_ms}ms review={review_elapsed:?} \
         knowledge_write={knowledge_elapsed:?} import_write={import_elapsed:?} \
         writes_total={writes_elapsed:?} early_margin_before_review={early_margin:?}"
    );

    // The successful schedule is the one persisted; the review was not silently downgraded.
    let history = history(port);
    assert_eq!(history.status, 200, "history: {}", history.body());
    assert_eq!(history.json["count"], 1, "history: {}", history.body());
    assert_eq!(history.json["events"][0]["event_id"], receipt["event_id"]);
    let outcome: serde_json::Value =
        serde_json::from_str(history.json["events"][0]["outcome"].as_str().unwrap()).unwrap();
    assert_eq!(outcome["outcome"], "correct");
    assert_eq!(outcome["schedule"]["authority"], "fsrs");
    assert_eq!(outcome["schedule"]["state"], receipt["schedule_state"]);
    assert_eq!(outcome["answer"], "alpha");
}

/// Two reviews computed from the same prior FSRS state race to commit.
///
/// Both workers are held at a gate until the test has seen both `started` markers. Because a
/// worker only starts after its review's phase-1 snapshot, the gate proves both requests read the
/// same (empty) prior state before either schedule could be written. Their synthetic schedules
/// differ by `now`, so the stored event can only match one of them.
#[test]
fn concurrent_reviews_from_one_prior_state_commit_once_and_conflict_the_other() {
    let dir = tempfile::tempdir().unwrap();
    let worker = write_synthetic_worker(dir.path());
    let python = python();
    let gate = dir.path().join("gate");
    std::fs::create_dir_all(&gate).unwrap();
    let gate_text = gate.to_string_lossy().into_owned();
    let session = launch(
        dir.path(),
        &python,
        &worker,
        &[
            ("ARCHEAXIS_TEST_FSRS_DELAY_MS", "0"),
            ("ARCHEAXIS_TEST_FSRS_GATE_DIR", gate_text.as_str()),
            ("ARCHEAXIS_TEST_FSRS_MARKER_DIR", gate_text.as_str()),
            ("ARCHEAXIS_TEST_FSRS_GATE_TIMEOUT_MS", "15000"),
        ],
    );
    let port = session.port;
    let seed = seed(port);
    let body_a = review_body("race-a", "2026-09-02T00:00:00+00:00", &seed);
    let body_b = review_body("race-b", "2026-09-02T00:00:01+00:00", &seed);

    let (send, receive) = mpsc::channel();
    let mut threads = Vec::new();
    for (label, body) in [("a", body_a), ("b", body_b)] {
        let send = send.clone();
        threads.push(thread::spawn(move || {
            let response = request(port, "POST", "/api/v1/learning/reviews", Some(&body));
            let _ = send.send((label, response));
        }));
    }
    drop(send);

    // Wait until both workers are running: both phase-1 snapshots have happened and neither
    // transaction can have committed a schedule yet.
    wait_for_markers(&gate, 2, Duration::from_secs(20));
    std::fs::write(gate.join("release"), b"go").unwrap();

    let mut responses = Vec::new();
    for _ in 0..2 {
        responses.push(
            receive
                .recv_timeout(Duration::from_secs(30))
                .expect("both racing reviews must answer"),
        );
    }
    for thread in threads {
        thread.join().unwrap();
    }
    assert_eq!(responses.len(), 2);

    let mut winners = Vec::new();
    let mut conflicts = Vec::new();
    for (label, response) in responses {
        match response.status {
            201 => winners.push((label, response)),
            409 => conflicts.push((label, response)),
            other => panic!("unexpected status {other}: {}", response.body()),
        }
    }
    assert_eq!(
        winners.len(),
        1,
        "exactly one review computed from the same prior state may commit; got winners {:?} \
         conflicts {:?}",
        winners.iter().map(|(l, _)| *l).collect::<Vec<_>>(),
        conflicts.iter().map(|(l, _)| *l).collect::<Vec<_>>()
    );
    assert_eq!(
        conflicts.len(),
        1,
        "the stale review must be an explicit 409, not a silent success or a 5xx"
    );
    assert!(
        conflicts[0]
            .1
            .raw
            .contains("schedule basis conflict: review state moved during scheduling"),
        "the conflict must name the moved schedule basis: {}",
        conflicts[0].1.body()
    );

    let (winner_label, winner) = &winners[0];
    let expected_due = match *winner_label {
        "a" => "2026-09-02T00:10:00+00:00",
        "b" => "2026-09-02T00:10:01+00:00",
        other => panic!("unknown review label {other}"),
    };
    assert_eq!(winner.json["duplicate"], false, "{}", winner.body());
    assert_eq!(
        winner.json["schedule_authority"],
        "fsrs",
        "{}",
        winner.body()
    );
    assert_eq!(winner.json["next_review"], expected_due);
    assert_eq!(winner.json["streak_after"], 1);
    assert_eq!(
        winner.json["schedule_state"]["state"],
        "learning",
        "{}",
        winner.body()
    );

    // Only the winner's event exists, and the persisted schedule is the winner's, not the loser's.
    let history = history(port);
    assert_eq!(history.status, 200, "history: {}", history.body());
    assert_eq!(
        history.json["count"],
        1,
        "the 409 must not append an event and must not drop the winner: {}",
        history.body()
    );
    let events = history.json["events"].as_array().unwrap();
    assert_eq!(events.len(), 1);
    assert_eq!(events[0]["event_id"], winner.json["event_id"]);
    let outcome: serde_json::Value =
        serde_json::from_str(events[0]["outcome"].as_str().unwrap()).unwrap();
    assert_eq!(outcome["outcome"], "correct");
    assert_eq!(outcome["schedule"]["authority"], "fsrs");
    assert_eq!(outcome["schedule"]["state"], winner.json["schedule_state"]);
    assert_eq!(outcome["schedule"]["state"]["due"], expected_due);
    assert_eq!(
        outcome["schedule"]["state"]["last_review"],
        if *winner_label == "a" {
            "2026-09-02T00:00:00+00:00"
        } else {
            "2026-09-02T00:00:01+00:00"
        }
    );
    eprintln!(
        "concurrent-review reading: winner={winner_label} conflict=\"{}\" winner_next_review={} \
         history_count={}",
        conflicts[0].1.raw.trim(),
        winner.json["next_review"],
        history.json["count"]
    );
}

/// A keyed review replay returns the persisted receipt and never counts twice.
#[test]
fn replaying_a_client_event_returns_the_original_receipt_without_adding_an_event() {
    let dir = tempfile::tempdir().unwrap();
    let worker = write_synthetic_worker(dir.path());
    let python = python();
    let session = launch(
        dir.path(),
        &python,
        &worker,
        &[("ARCHEAXIS_TEST_FSRS_DELAY_MS", "0")],
    );
    let port = session.port;
    let seed = seed(port);
    let body = review_body("replay-1", "2026-09-02T00:00:00+00:00", &seed);

    let first = request(port, "POST", "/api/v1/learning/reviews", Some(&body));
    assert_eq!(first.status, 201, "first review: {}", first.body());
    assert_eq!(first.json["duplicate"], false, "{}", first.body());
    assert_eq!(first.json["schedule_authority"], "fsrs");
    assert_eq!(first.json["next_review"], "2026-09-02T00:10:00+00:00");

    let replay = request(port, "POST", "/api/v1/learning/reviews", Some(&body));
    assert_eq!(replay.status, 200, "replay: {}", replay.body());
    assert_eq!(replay.json["duplicate"], true, "{}", replay.body());
    for field in [
        "event_id",
        "streak_after",
        "next_review",
        "next_review_days",
        "schedule_authority",
        "schedule_state",
    ] {
        assert_eq!(
            replay.json[field],
            first.json[field],
            "a replay must return the original receipt field {field}: {}",
            replay.body()
        );
    }

    let after_replay = history(port);
    assert_eq!(after_replay.status, 200, "{}", after_replay.body());
    assert_eq!(
        after_replay.json["count"],
        1,
        "the replay must not append a second event: {}",
        after_replay.body()
    );
    assert_eq!(
        after_replay.json["events"][0]["event_id"],
        first.json["event_id"]
    );

    // The same key is bound to the canonical payload: a changed answer is a conflict, not a new
    // schedule and not a silent overwrite.
    let mut changed: serde_json::Value = serde_json::from_str(&body).unwrap();
    changed["answer"] = serde_json::json!("beta");
    let conflict = request(
        port,
        "POST",
        "/api/v1/learning/reviews",
        Some(&changed.to_string()),
    );
    assert_eq!(conflict.status, 409, "changed payload: {}", conflict.body());
    assert!(
        conflict.raw.contains("event_key conflict"),
        "changed payload must report the event_key conflict: {}",
        conflict.body()
    );
    let after_conflict = history(port);
    assert_eq!(after_conflict.json["count"], 1, "{}", after_conflict.body());
    assert_eq!(
        after_conflict.json["events"][0]["event_id"],
        first.json["event_id"]
    );
}

/// Negative control for the writer-isolation timing assertion.
///
/// If a writer callback is occupied, a canonical write queued behind it cannot complete. The old
/// review route held the writer for the whole FSRS subprocess wait (about 3 s in the test above),
/// which is this shape; the isolation test's assertions (writes under 1.5 s and finishing at
/// least 1 s before the review) would then fail. This control presses the delay half of the
/// detector directly against the shared `Store`, without temporarily regressing the production
/// route in this shared worktree.
#[tokio::test]
async fn negative_control_an_occupied_writer_delays_a_queued_write() {
    use archeaxis_store_sqlite::writer::Store;

    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(&dir.path().join("negative.sqlite")).unwrap();
    let (entered, entered_rx) = tokio::sync::oneshot::channel::<()>();
    let holder_store = store.clone();
    let holder = tokio::spawn(async move {
        holder_store
            .submit(move |_conn| {
                let _ = entered.send(());
                std::thread::sleep(Duration::from_millis(900));
            })
            .await
            .unwrap();
    });
    tokio::time::timeout(Duration::from_secs(10), entered_rx)
        .await
        .expect("the occupying writer callback must start")
        .expect("the occupying writer callback signalled");

    let queued_at = Instant::now();
    store.submit(|_conn| ()).await.unwrap();
    let waited = queued_at.elapsed();
    holder.await.unwrap();

    assert!(
        waited >= Duration::from_millis(700),
        "a write queued behind an occupied writer must wait for it: {waited:?}"
    );
    eprintln!(
        "negative-control reading: queued_write_waited={waited:?} behind a 900ms occupied writer"
    );
}

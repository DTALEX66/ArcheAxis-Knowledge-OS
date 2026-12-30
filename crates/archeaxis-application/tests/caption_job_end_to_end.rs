//! R15/F04: a figure description is a labelled candidate, never extracted text.
//!
//! The caption worker existed since an earlier slice with no route pointing at it. This
//! suite covers the wiring and, more importantly, the honesty of a model route: the
//! description is model output and the receipt says so; a missing model is a named
//! failure; and the job never reports success with an empty description. The test does
//! not assert what the description says, because a model's wording is not a fact this
//! repository can pin.

use archeaxis_application::{
    attempts,
    executor::{Cancellation, Executor},
    jobs,
};
use archeaxis_domain::source::{self, ImportOutcome};
use std::path::PathBuf;

fn python() -> PathBuf {
    std::env::var_os("ARCHEAXIS_PYTHON")
        .expect("run cargo via the project wrapper")
        .into()
}

fn repo() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .canonicalize()
        .unwrap()
}

/// A real PNG, so the worker's own image validation is exercised.
fn png_bytes() -> Vec<u8> {
    let script = "import io,sys\n\
                  from PIL import Image, ImageDraw\n\
                  buf=io.BytesIO()\n\
                  img=Image.new('RGB',(320,120),'white')\n\
                  ImageDraw.Draw(img).text((20,40),'measured 6371 km',fill='black')\n\
                  img.save(buf,'PNG')\n\
                  sys.stdout.buffer.write(buf.getvalue())\n";
    match std::process::Command::new(python())
        .arg("-c")
        .arg(script)
        .output()
    {
        Ok(out) if out.status.success() => out.stdout,
        _ => Vec::new(),
    }
}

async fn open_executor(dir: &std::path::Path) -> Executor {
    Executor::open_routes(
        &dir.join("db.sqlite"),
        &dir.join("staging"),
        &python(),
        &repo().join("services/python-workers/transport/text_ndjson.py"),
        &[(
            "image.caption",
            repo().join("services/python-workers/vision/worker_caption.py"),
        )],
    )
    .await
    .unwrap()
}

#[test]
fn a_caption_name_selects_the_caption_route_and_not_the_ocr_route() {
    // the kind selects the route, so the same .png name means OCR or captions depending
    // on what the caller asked for
    assert_eq!(
        attempts::route_for_kind("caption").map(|route| route.0),
        Some("image.caption")
    );
    assert_eq!(
        attempts::route_for_kind("image").map(|route| route.0),
        Some("image.ocr")
    );
    assert_eq!(
        attempts::resolve_media_type("caption", "figure.png").unwrap(),
        "image/png"
    );
    // and the caption route will not take something that is not an image
    let error = attempts::resolve_media_type("caption", "notes.md")
        .unwrap_err()
        .to_string();
    assert!(error.contains("image/png"), "{error}");
}

#[tokio::test]
async fn a_caption_job_is_either_a_labelled_candidate_or_a_named_failure() {
    let png = png_bytes();
    if png.is_empty() {
        eprintln!("skipping: PIL unavailable for building a sample");
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let executor = open_executor(dir.path()).await;
    let payload = png.clone();
    executor
        .store()
        .submit(move |conn| {
            let source_id = match source::import_source(conn, &payload, "figure.png", None).unwrap()
            {
                ImportOutcome::Imported { source_id, .. } => source_id,
                ImportOutcome::Duplicate { source_id, .. } => source_id,
            };
            jobs::enqueue(conn, "job-caption", "caption", &source_id).unwrap();
        })
        .await
        .unwrap();

    let outcome = executor
        .execute("job-caption", "run-caption", 300_000, &Cancellation::new())
        .await;
    let (state, text, receipt) = executor
        .store()
        .submit(|conn| {
            let state = jobs::job_state(conn, "job-caption").unwrap().unwrap_or_default();
            let text: String = conn
                .query_row(
                    "SELECT text FROM transforms WHERE source_id=(
                       SELECT input_ref FROM jobs WHERE job_id='job-caption') ORDER BY transform_id DESC LIMIT 1",
                    [],
                    |row| row.get(0),
                )
                .unwrap_or_default();
            let receipt: String = conn
                .query_row(
                    "SELECT content FROM job_outputs WHERE job_id='job-caption' AND kind='loss_report'",
                    [],
                    |row| row.get(0),
                )
                .unwrap_or_default();
            (state, text, receipt)
        })
        .await
        .unwrap();

    match outcome {
        Ok(()) => {
            // a success must carry a real description, and the receipt must say what it is
            assert_eq!(state, "succeeded");
            assert!(
                !text.trim().is_empty(),
                "a successful caption must not be empty"
            );
            assert!(receipt.contains("python-worker-caption"), "{receipt}");
            assert!(
                receipt.contains("qwen2.5vl"),
                "the model must be recorded: {receipt}"
            );
            assert!(receipt.contains("model output"), "{receipt}");
            assert!(receipt.contains("candidate"), "{receipt}");
            assert!(receipt.contains("prompt_version"), "{receipt}");
        }
        Err(_) => {
            // no model here: the job fails by name and leaves no text artifact behind
            assert_eq!(state, "failed");
            let text_outputs: i64 = executor
                .store()
                .submit(|conn| {
                    conn.query_row(
                        "SELECT count(*) FROM job_outputs WHERE job_id='job-caption' AND kind='text'",
                        [],
                        |row| row.get(0),
                    )
                    .unwrap()
                })
                .await
                .unwrap();
            assert_eq!(
                text_outputs, 0,
                "a failed caption must leave no text artifact"
            );
        }
    }
}

/// Actual Core + caption worker + bounded loopback service. No user image,
/// credential, external model, or ambient operator configuration is used.
#[tokio::test]
async fn saved_vision_binding_runs_exact_model_and_disabled_binding_never_dispatches() {
    use archeaxis_domain::model_configuration as cfg;
    use base64::Engine;
    use std::{
        collections::BTreeMap,
        io::{Read, Write},
        net::TcpListener,
        sync::{
            Arc,
            atomic::{AtomicBool, AtomicUsize, Ordering},
        },
        time::{Duration, Instant},
    };
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let endpoint = format!("http://{}/v1", listener.local_addr().unwrap());
    let sent = Arc::new(AtomicUsize::new(0));
    let sent_server = sent.clone();
    let done = Arc::new(AtomicBool::new(false));
    let done_server = done.clone();
    let pause_response = Arc::new(AtomicBool::new(false));
    let pause_server = pause_response.clone();
    let worker = std::thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(30);
        while !done_server.load(Ordering::Relaxed) && Instant::now() < deadline {
            let Ok((mut stream, _)) = listener.accept() else {
                std::thread::sleep(Duration::from_millis(10));
                continue;
            };
            // Windows accepted sockets may inherit the nonblocking listener.
            // This fixture uses bounded blocking reads, like the other Core
            // loopback fixtures; otherwise the first header read can race the
            // Python worker and fail immediately with WSAEWOULDBLOCK.
            stream.set_nonblocking(false).unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            stream
                .set_write_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            let mut buffer = Vec::new();
            let mut chunk = [0u8; 4096];
            let header_end = loop {
                let n = stream.read(&mut chunk).unwrap();
                assert!(n > 0);
                buffer.extend_from_slice(&chunk[..n]);
                if let Some(i) = buffer.windows(4).position(|w| w == b"\r\n\r\n") {
                    break i + 4;
                }
            };
            let header = String::from_utf8(buffer[..header_end].to_vec()).unwrap();
            let value = if header.starts_with("GET /v1/models ") {
                serde_json::json!({"data":[{"id":"vision-fixed"}]})
            } else {
                assert!(header.starts_with("POST /v1/chat/completions "), "{header}");
                let length = header
                    .lines()
                    .find_map(|line| {
                        line.to_ascii_lowercase()
                            .strip_prefix("content-length:")
                            .and_then(|v| v.trim().parse::<usize>().ok())
                    })
                    .unwrap();
                while buffer.len() < header_end + length {
                    let n = stream.read(&mut chunk).unwrap();
                    assert!(n > 0);
                    buffer.extend_from_slice(&chunk[..n]);
                }
                let body: serde_json::Value =
                    serde_json::from_slice(&buffer[header_end..header_end + length]).unwrap();
                assert_eq!(body["model"], "vision-fixed");
                assert_eq!(body["max_tokens"], 128);
                assert!(
                    body["messages"][0]["content"][1]["image_url"]["url"]
                        .as_str()
                        .unwrap()
                        .starts_with("data:image/png;base64,")
                );
                sent_server.fetch_add(1, Ordering::SeqCst);
                while pause_server.load(Ordering::SeqCst) && Instant::now() < deadline {
                    std::thread::sleep(Duration::from_millis(5));
                }

                serde_json::json!({"model":"vision-fixed","choices":[{"message":{"content":"synthetic description"},"finish_reason":"stop"}]})
            };
            let body = value.to_string();
            write!(stream,"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",body.len(),body).unwrap();
        }
    });
    let dir = tempfile::tempdir().unwrap();
    let executor = open_executor(dir.path()).await;
    let png=base64::engine::general_purpose::STANDARD.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jw5sAAAAASUVORK5CYII=").unwrap();
    let source_id = executor
        .store()
        .submit_wait(move |conn| {
            let id = match source::import_source(conn, &png, "synthetic.png", None).unwrap() {
                ImportOutcome::Imported { source_id, .. }
                | ImportOutcome::Duplicate { source_id, .. } => source_id,
            };
            let mut c = cfg::read(conn).unwrap();
            c.profiles.insert(
                "vision".into(),
                cfg::Profile {
                    endpoint: endpoint.clone(),
                    protocol: "openai".into(),
                    model: "vision-fixed".into(),
                    credential_ref: None,
                    max_tokens: 128,
                    timeout_s: 10,
                },
            );
            c.providers.insert(
                "vision-provider".into(),
                cfg::Provider {
                    name: "Synthetic loopback".into(),
                    destination: cfg::Destination::Local,
                    protocol: "openai".into(),
                    endpoint,
                    auth: "none".into(),
                    credential_ref: None,
                },
            );
            c.options.insert(
                "vision".into(),
                cfg::ModelOptions {
                    provider_id: "vision-provider".into(),
                    name: "Synthetic".into(),
                    context_tokens: 8192,
                    concurrency: 1,
                    capabilities: vec!["vision".into()],
                    parameters: BTreeMap::new(),
                },
            );
            c.bindings.push(cfg::Binding {
                purpose: cfg::Purpose::Vision,
                lane: cfg::Lane::Fast,
                profile_id: "vision".into(),
            });
            cfg::put(conn, 0, c).unwrap();
            jobs::enqueue(conn, "fixed-caption", "caption", &id).unwrap();
            id
        })
        .await
        .unwrap();
    let result = executor
        .execute("fixed-caption", "fixed-run", 20000, &Cancellation::new())
        .await;
    assert!(result.is_ok(), "{result:?}");
    assert_eq!(sent.load(Ordering::SeqCst), 1);
    let busy_source = source_id.clone();
    executor
        .store()
        .submit_wait(move |conn| {
            jobs::enqueue(conn, "busy-caption", "caption", &busy_source).unwrap()
        })
        .await
        .unwrap();
    let hold = executor.model_permit("vision", None).unwrap();
    let busy = executor
        .execute("busy-caption", "busy-run", 20000, &Cancellation::new())
        .await;
    assert!(busy.unwrap_err().contains("PROVIDER_BUSY"));
    assert_eq!(sent.load(Ordering::SeqCst), 1);
    drop(hold);
    let stale_source = source_id.clone();
    executor
        .store()
        .submit_wait(move |conn| {
            jobs::enqueue(conn, "stale-caption", "caption", &stale_source).unwrap()
        })
        .await
        .unwrap();
    pause_response.store(true, Ordering::SeqCst);
    let stale = executor
        .start("stale-caption", "stale-run", 20000, &Cancellation::new())
        .await
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(8);
    while sent.load(Ordering::SeqCst) < 2 && Instant::now() < deadline {
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert_eq!(sent.load(Ordering::SeqCst), 2);
    executor.store().submit_wait(move|conn|{
        let receipt:String=conn.query_row("SELECT content FROM job_outputs WHERE job_id='fixed-caption' AND kind='loss_report'",[],|r|r.get(0)).unwrap();
        assert!(receipt.contains("vision-fixed")&&receipt.contains("actual_model"),"{receipt}");
        let mut c=cfg::read(conn).unwrap();
        c.bindings.clear();
        c.routing=Some(cfg::RoutingPreferences{main_models:vec![],rules:vec![cfg::PurposeRule{purpose:cfg::Purpose::Vision,lane:cfg::Lane::Fast,assignment:cfg::Assignment::Disabled}]});
        cfg::put(conn,1,c).unwrap();
        jobs::enqueue(conn,"disabled-caption","caption",&source_id).unwrap();
    }).await.unwrap();
    pause_response.store(false, Ordering::SeqCst);
    assert!(
        stale
            .await
            .unwrap()
            .unwrap_err()
            .to_string()
            .contains("MODEL_CONFIGURATION_CHANGED")
    );
    executor
        .store()
        .submit_wait(|conn| {
            let count: i64 = conn
                .query_row(
                    "SELECT count(*) FROM job_outputs WHERE job_id='stale-caption'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(count, 0);
        })
        .await
        .unwrap();
    let refused = executor
        .execute(
            "disabled-caption",
            "disabled-run",
            20000,
            &Cancellation::new(),
        )
        .await;
    assert!(refused.unwrap_err().contains("MODEL_PURPOSE_DISABLED"));
    assert_eq!(sent.load(Ordering::SeqCst), 2);
    done.store(true, Ordering::Relaxed);
    worker.join().unwrap();
}

//! One ephemeral, local-only speech channel shared by the classroom and companion.
//! No path, provider, voice, credentials or output location is accepted from the webview.
use std::{
    io::{Read, Write},
    path::PathBuf,
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};

const UNAVAILABLE: &str = "xiaoqi_model_unavailable";
const FAILED: &str = "xiaoqi_synthesis_failed";
const INVALID: &str = "xiaoqi_invalid_request";
const CANCELLED: &str = "xiaoqi_cancelled";
const MAX_AUDIO: usize = 24_000 * 2 * 120;
const WORKER: &str = include_str!("../../services/python-workers/speech/xiaoqi_tts.py");

struct Run {
    id: String,
    cancelled: AtomicBool,
}
static ACTIVE: Mutex<Option<Arc<Run>>> = Mutex::new(None);

fn validate(id: &str, text: &str) -> Result<(), &'static str> {
    if id.len() != 36
        || !id.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-')
        || text.trim().is_empty()
        || text.chars().count() > 400
        || text.contains('\0')
    {
        return Err(INVALID);
    }
    Ok(())
}

#[tauri::command]
pub fn stop_xiaoqi_voice(window: tauri::Window, id: String) -> Result<(), &'static str> {
    if window.label() != "main" {
        return Err(INVALID);
    }
    if let Some(run) = ACTIVE.lock().map_err(|_| FAILED)?.as_ref() {
        if run.id == id {
            run.cancelled.store(true, Ordering::Release);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn xiaoqi_voice(
    window: tauri::Window,
    state: tauri::State<'_, crate::DesktopBackend>,
    id: String,
    text: String,
) -> Result<tauri::ipc::Response, &'static str> {
    if window.label() != "main" {
        return Err(INVALID);
    }
    validate(&id, &text)?;
    let run = Arc::new(Run {
        id,
        cancelled: AtomicBool::new(false),
    });
    {
        let mut active = ACTIVE.lock().map_err(|_| FAILED)?;
        if active.is_some() {
            return Err("xiaoqi_busy");
        }
        *active = Some(run.clone());
    }
    // Reserve before the first await so a stop while the configuration is read
    // cancels this request too, rather than accidentally starting it later.
    let outcome = async {
        let read = || crate::core_bridge::Request {
            operation: crate::core_bridge::Operation::ModelConfigurationGet,
            payload: serde_json::json!({}),
        };
        let before = crate::core_command(state.clone(), read())
            .await
            .map_err(|_| "xiaoqi_configuration_unavailable")?;
        let pin = crate::speech_policy::speech_pin(before.status, &before.body)?;
        if run.cancelled.load(Ordering::Acquire) {
            return Err(CANCELLED);
        }
        let worker = run.clone();
        let bytes = tauri::async_runtime::spawn_blocking(move || synthesize(&worker, &text))
            .await
            .map_err(|_| FAILED)??;
        if run.cancelled.load(Ordering::Acquire) {
            return Err(CANCELLED);
        }
        let after = crate::core_command(state, read())
            .await
            .map_err(|_| "xiaoqi_configuration_unavailable")?;
        if crate::speech_policy::speech_pin(after.status, &after.body)? != pin {
            return Err("xiaoqi_configuration_changed");
        }
        Ok(bytes)
    }
    .await;
    ACTIVE.lock().map_err(|_| FAILED)?.take();
    if run.cancelled.load(Ordering::Acquire) {
        return Err(CANCELLED);
    }
    outcome.map(tauri::ipc::Response::new)
}

fn voice_dir() -> Result<PathBuf, &'static str> {
    #[cfg(debug_assertions)]
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .ok_or(UNAVAILABLE)?
        .join(".project-local");
    #[cfg(not(debug_assertions))]
    let root = std::env::current_exe()
        .map_err(|_| UNAVAILABLE)?
        .parent()
        .ok_or(UNAVAILABLE)?
        .to_owned();
    Ok(root.join("runtime/xiaoqi-voice"))
}

// Only the worker's canonical PCM16 mono 24 kHz WAVE can reach the audio element.
fn valid_wav(b: &[u8]) -> bool {
    b.len() > 44
        && b.len() <= MAX_AUDIO + 44
        && b.len() % 2 == 0
        && &b[..4] == b"RIFF"
        && b[4..8] == ((b.len() - 8) as u32).to_le_bytes()
        && &b[8..20] == b"WAVEfmt \x10\0\0\0"
        && b[20..24] == [1, 0, 1, 0]
        && b[24..28] == 24_000u32.to_le_bytes()
        && b[28..32] == 48_000u32.to_le_bytes()
        && b[32..36] == [2, 0, 16, 0]
        && &b[36..40] == b"data"
        && b[40..44] == ((b.len() - 44) as u32).to_le_bytes()
}

fn synthesize(run: &Run, text: &str) -> Result<Vec<u8>, &'static str> {
    let dir = voice_dir()?;
    let python = dir.join("python/python.exe");
    let model = dir.join("model");
    if !python.is_file()
        || !["config.json", "kokoro-v1_1-zh.pth", "voices/zf_001.pt"]
            .iter()
            .all(|p| model.join(p).is_file())
    {
        return Err(UNAVAILABLE);
    }
    if run.cancelled.load(Ordering::Acquire) {
        return Err(CANCELLED);
    }
    execute(run, text, dir, python, WORKER)
}

fn execute(
    run: &Run,
    text: &str,
    dir: PathBuf,
    python: PathBuf,
    script: &str,
) -> Result<Vec<u8>, &'static str> {
    use std::os::windows::process::CommandExt;
    let model = dir.join("model");
    let mut cmd = Command::new(python);
    cmd.env_clear();
    for name in ["SystemRoot", "WINDIR", "TEMP", "TMP"] {
        if let Some(v) = std::env::var_os(name) {
            cmd.env(name, v);
        }
    }
    let mut child = cmd
        .current_dir(&dir)
        .creation_flags(0x0800_0000)
        .args(["-I", "-B", "-X", "utf8", "-c", script, "--model-dir"])
        .arg(model)
        .env("HF_HUB_OFFLINE", "1")
        .env("TRANSFORMERS_OFFLINE", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| UNAVAILABLE)?;
    let result = (|| {
        let input = serde_json::to_vec(&serde_json::json!({"text": text})).map_err(|_| FAILED)?;
        child
            .stdin
            .take()
            .ok_or(FAILED)?
            .write_all(&input)
            .map_err(|_| FAILED)?;
        let out = child.stdout.take().ok_or(FAILED)?;
        let err = child.stderr.take().ok_or(FAILED)?;
        let audio = thread::spawn(move || {
            let mut bytes = Vec::new();
            out.take((MAX_AUDIO + 45) as u64)
                .read_to_end(&mut bytes)
                .map(|_| bytes)
        });
        let error = thread::spawn(move || {
            let mut bytes = Vec::new();
            err.take(512).read_to_end(&mut bytes).map(|_| bytes)
        });
        let start = Instant::now();
        let status = loop {
            if run.cancelled.load(Ordering::Acquire) {
                return Err(CANCELLED);
            }
            if start.elapsed() > Duration::from_secs(120) {
                return Err("xiaoqi_timeout");
            }
            if let Some(s) = child.try_wait().map_err(|_| FAILED)? {
                break s;
            }
            thread::sleep(Duration::from_millis(40));
        };
        let data = audio.join().map_err(|_| FAILED)?.map_err(|_| FAILED)?;
        let error = error.join().map_err(|_| FAILED)?.map_err(|_| FAILED)?;
        if !status.success() {
            let code = String::from_utf8_lossy(&error);
            return Err([
                UNAVAILABLE,
                INVALID,
                "xiaoqi_dependencies_unavailable",
                "xiaoqi_unsupported_text",
                "xiaoqi_audio_too_long",
            ]
            .into_iter()
            .find(|v| *v == code.trim())
            .unwrap_or(FAILED));
        }
        if !valid_wav(&data) {
            return Err(FAILED);
        }
        Ok(data)
    })();
    if result.is_err() {
        let _ = child.kill();
        let _ = child.wait();
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bounded_text_and_fixed_worker() {
        let id = "a".repeat(36);
        assert!(validate(&id, &"潮".repeat(400)).is_ok());
        for text in [" ".to_string(), "a\0b".into(), "潮".repeat(401)] {
            assert_eq!(validate(&id, &text), Err(INVALID));
        }
        assert_eq!(validate("bad", "潮"), Err(INVALID));
        assert!(WORKER.encode_utf16().count() < 24000);
    }

    #[test]
    fn synthetic_worker_pipe() {
        // Same process isolation, embedded code, stdin and WAV checks as the app.
        // Only the neural generator is replaced. Do not read any model.
        let Some(python) = std::env::var_os("ARCHEAXIS_PYTHON") else {
            return;
        };
        let run = Run {
            id: "a".repeat(36),
            cancelled: AtomicBool::new(false),
        };
        let script = WORKER.replace("if __name__ == \"__main__\":",
            "def _generate(root, text):\n    assert text == '潮位 🌊'\n    yield [0.25, -0.25]\nif __name__ == \"__main__\":");
        assert_ne!(script, WORKER);
        let b = execute(
            &run,
            "潮位 🌊",
            std::env::current_dir().unwrap(),
            python.into(),
            &script,
        )
        .unwrap();
        assert!(valid_wav(&b));
        assert_eq!(b.len(), 48);
    }

    #[test]
    fn rejects_bad_header_and_extra_bytes() {
        let mut b = b"RIFF\x26\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\xc0\x5d\0\0\x80\xbb\0\0\x02\0\x10\0data\x02\0\0\0\0\0".to_vec();
        assert!(valid_wav(&b));
        for i in 0..44 {
            b[i] ^= 1;
            assert!(!valid_wav(&b));
            b[i] ^= 1;
        }
        b.push(0);
        assert!(!valid_wav(&b));
    }
}

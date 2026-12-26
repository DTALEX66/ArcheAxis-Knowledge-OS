//! One explicitly requested, Core-owned llama.cpp classifier process.
use crate::launch::{SemanticClassifierProfile, TextWorker};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::{self, BufRead, BufReader, Read},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::mpsc,
    time::{Duration, Instant},
};

pub(super) const PROTOCOL: &str = "qwen-classifier-pooled-yes/v1";
pub(super) const RELEASE: &str = "b12948";
pub(super) const MODEL_SHA256: &str =
    "eae89db7f8d56fcead26125f6e3ddabf6ad1702d9d4c23d3d69a7059c4c4d64d";
const LOCK: &str =
    include_str!("../../../../config/model-profiles/semantic-classifier-win-x64.lock.json");
const STARTUP_LIMIT: Duration = Duration::from_secs(15);
const SERVER: &str = "llama-server.exe";
const ADDRESS: &str = "listening on http://127.0.0.1:";

#[derive(Deserialize)]
struct Identity {
    bytes: u64,
    sha256: String,
}

#[derive(Deserialize)]
struct Lock {
    release: String,
    model: Identity,
    license: Identity,
    files: BTreeMap<String, Identity>,
}

fn verified(path: &Path, identity: &Identity) -> Result<(), &'static str> {
    TextWorker::validate_path(path).map_err(|_| "CLASSIFIER_RESOURCE_INVALID")?;
    let file = File::open(path).map_err(|_| "CLASSIFIER_RESOURCE_MISSING")?;
    let metadata = file.metadata().map_err(|_| "CLASSIFIER_RESOURCE_INVALID")?;
    if !metadata.is_file() || metadata.len() != identity.bytes {
        return Err("CLASSIFIER_RESOURCE_MISMATCH");
    }
    let mut hash = Sha256::new();
    io::copy(&mut file.take(identity.bytes + 1), &mut hash)
        .map_err(|_| "CLASSIFIER_RESOURCE_INVALID")?;
    if format!("{:x}", hash.finalize()) != identity.sha256 {
        return Err("CLASSIFIER_RESOURCE_MISMATCH");
    }
    Ok(())
}

fn verify(profile: &SemanticClassifierProfile) -> Result<PathBuf, &'static str> {
    if !cfg!(all(windows, target_arch = "x86_64")) {
        return Err("CLASSIFIER_PLATFORM_UNAVAILABLE");
    }
    let lock: Lock = serde_json::from_str(LOCK).map_err(|_| "CLASSIFIER_LOCK_INVALID")?;
    if lock.release != RELEASE || lock.model.sha256 != MODEL_SHA256 {
        return Err("CLASSIFIER_LOCK_INVALID");
    }
    let directory = &profile.runtime_directory;
    TextWorker::validate_path(directory).map_err(|_| "CLASSIFIER_RESOURCE_INVALID")?;
    for member in fs::read_dir(directory).map_err(|_| "CLASSIFIER_RESOURCE_MISSING")? {
        let name = member
            .map_err(|_| "CLASSIFIER_RESOURCE_INVALID")?
            .file_name();
        if name
            .to_string_lossy()
            .to_ascii_lowercase()
            .ends_with(".dll")
            && !lock.files.contains_key(name.to_string_lossy().as_ref())
        {
            return Err("CLASSIFIER_RESOURCE_MISMATCH");
        }
    }
    for (name, identity) in lock.files {
        verified(&directory.join(name), &identity)?;
    }
    verified(&directory.join("LICENSE-llama.cpp"), &lock.license)?;
    verified(&profile.model, &lock.model)?;
    Ok(directory.join(SERVER))
}

pub(super) struct Session {
    child: Child,
    pub(super) port: u16,
    pub(super) token: String,
}

impl Drop for Session {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

// b12948 prints the actual address after binding to port 0. Consume process-owned
// output and drain both pipes, publishing only its finite startup port.
fn observe(pipe: impl Read + Send + 'static, observed: mpsc::Sender<u16>) {
    std::thread::spawn(move || {
        let mut reader = BufReader::new(pipe);
        let mut line = Vec::new();
        loop {
            line.clear();
            match reader.by_ref().take(4096).read_until(b'\n', &mut line) {
                Ok(0) | Err(_) => break,
                Ok(_) if !line.ends_with(b"\n") => break,
                Ok(_) => {}
            }
            let Some(port) = std::str::from_utf8(&line)
                .ok()
                .and_then(|text| text.trim_end().split_once(ADDRESS))
                .and_then(|(_, port)| port.parse::<u16>().ok())
                .filter(|port| *port != 0)
            else {
                continue;
            };
            let _ = observed.send(port);
            break;
        }
        let _ = io::copy(&mut reader, &mut io::sink());
    });
}

pub(super) async fn start(
    profile: SemanticClassifierProfile,
    deadline: Instant,
) -> Result<Session, &'static str> {
    let deadline = deadline.min(Instant::now() + STARTUP_LIMIT);
    let inspection = profile.clone();
    let program = tokio::time::timeout(
        deadline.saturating_duration_since(Instant::now()),
        tokio::task::spawn_blocking(move || verify(&inspection)),
    )
    .await
    .map_err(|_| "CLASSIFIER_STARTUP_TIMEOUT")?
    .map_err(|_| "CLASSIFIER_RESOURCE_INVALID")??;
    let mut secret = [0_u8; 24];
    getrandom::fill(&mut secret).map_err(|_| "CLASSIFIER_SESSION_UNAVAILABLE")?;
    let token = secret
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    let mut command = Command::new(program);
    command
        .env_clear()
        .env("LLAMA_API_KEY", &token)
        .current_dir(profile.runtime_directory)
        .arg("-m")
        .arg(profile.model)
        .args([
            "--host",
            "127.0.0.1",
            "--port",
            "0",
            "--reranking",
            "--offline",
            "--no-webui",
            "--alias",
            "qwen3-reranker-0.6b",
            "-ngl",
            "0",
            "-c",
            "8192",
            "-np",
            "1",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    for name in ["SystemRoot", "WINDIR", "SYSTEMDRIVE"] {
        if let Some(value) = std::env::var_os(name) {
            command.env(name, value);
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    if Instant::now() >= deadline {
        return Err("CLASSIFIER_STARTUP_TIMEOUT");
    }
    let mut session = Session {
        child: command.spawn().map_err(|_| "CLASSIFIER_START_FAILED")?,
        port: 0,
        token,
    };
    let (tx, rx) = mpsc::channel();
    if let Some(pipe) = session.child.stdout.take() {
        observe(pipe, tx.clone());
    }
    if let Some(pipe) = session.child.stderr.take() {
        observe(pipe, tx.clone());
    }
    drop(tx);
    loop {
        match session.child.try_wait() {
            Ok(None) => {}
            _ => return Err("CLASSIFIER_START_FAILED"),
        }
        match rx.try_recv() {
            Ok(port) => {
                session.port = port;
                return Ok(session);
            }
            Err(mpsc::TryRecvError::Disconnected) => return Err("CLASSIFIER_START_FAILED"),
            Err(mpsc::TryRecvError::Empty) => {}
        }
        if Instant::now() >= deadline {
            return Err("CLASSIFIER_STARTUP_TIMEOUT");
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
}

//! File-only companion adapter for an isolated Core workspace. No listener or new API route.
mod inbox;
mod reading;

use archeaxis_application::executor::Executor;
use archeaxis_store_sqlite::{raw_objects, writer::Store};
use axum::{body::Body, http::Request};
use rusqlite::Connection;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    io::Read,
    path::{Path, PathBuf},
};
use tower::ServiceExt;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn string<'a>(v: &'a Value, k: &str) -> Result<&'a str> {
    v[k].as_str().ok_or_else(|| "missing_field".into())
}
fn id() -> Result<String> {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).map_err(|_| "entropy_unavailable")?;
    Ok(format!("{:032x}", u128::from_be_bytes(bytes)))
}
fn check(ok: bool, reason: &'static str) -> Result<()> {
    if ok { Ok(()) } else { Err(reason.into()) }
}

struct Core {
    executor: Executor,
}
impl Core {
    async fn open(dir: &Path) -> Result<Self> {
        raw_objects::reject_links(dir)?;
        let repo = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .and_then(Path::parent)
            .ok_or("invalid_repo")?;
        let workers = repo.join("services/python-workers");
        let python = match std::env::var_os("AAOS_MOBILE_PYTHON")
            .or_else(|| std::env::var_os("ARCHEAXIS_PYTHON"))
        {
            Some(value) => {
                let path = PathBuf::from(value);
                check(
                    path.is_absolute() && path.is_file(),
                    "invalid_mobile_python",
                )?;
                path
            }
            None => repo.join(if cfg!(windows) {
                ".project-local/py/Scripts/python.exe"
            } else {
                ".project-local/py/bin/python"
            }),
        };
        let executor = Executor::open_routes(
            &dir.join("mobile.sqlite"),
            &dir.join("stage"),
            &python,
            &workers.join("transport/text_ndjson.py"),
            &[
                ("pdf.extract", workers.join("document/worker_pdf.py")),
                (
                    "subtitles.structure",
                    workers.join("document/worker_subtitles.py"),
                ),
            ],
        )
        .await?;
        let core = Self { executor };
        core.db(inbox::init).await?;
        Ok(core)
    }
    fn store(&self) -> &Store {
        self.executor.store()
    }
    async fn db<T: Send + 'static>(
        &self,
        f: impl FnOnce(&mut Connection) -> Result<T> + Send + 'static,
    ) -> Result<T> {
        self.store().submit(f).await?
    }
    // These requests stay in process, over the same Store as the executor.
    async fn request(&self, method: &str, uri: &str, body: Value) -> Result<Value> {
        let request = Request::builder()
            .method(method)
            .uri(uri)
            .header("content-type", "application/json")
            .header("x-archeaxis-actor", "human")
            .body(if method == "GET" {
                Body::empty()
            } else {
                Body::from(body.to_string())
            })?;
        let response = archeaxis_api::router(self.store().clone())
            .oneshot(request)
            .await?;
        let status = response.status();
        let data = axum::body::to_bytes(response.into_body(), 65536).await?;
        let value: Value = serde_json::from_slice(&data).unwrap_or(Value::Null);
        if !status.is_success() {
            return Err(value["error"]
                .as_str()
                .unwrap_or("locator_invalid")
                .to_owned()
                .into());
        }
        Ok(value)
    }
    async fn current(&self) -> Result<Value> {
        self.request("GET", "/api/v1/reading-place", Value::Null)
            .await
    }
    async fn receive(&self, raw: Vec<u8>) -> Result<Value> {
        let packet = inbox::decode(&raw)?;
        let scope = packet.target.clone();
        let key = packet.operation_id.clone();
        let digest = inbox::fingerprint(&packet)?;
        // Receipt survives a lost reply, even if a referenced projection later disappears.
        // Scope validation and receipt retrieval share one SQLite read transaction.
        if let Some(receipt) = self
            .db(move |c| inbox::retry(c, &scope, &key, &digest))
            .await?
        {
            return Ok(receipt);
        }
        let mut prior = Value::Null;
        if let Some(progress) = &packet.progress {
            self.verify(&progress.pin).await?;
            prior = self.current().await?;
            if !prior.is_null()
                && prior["place"] != progress.pin["place"]
                && !prior["place"].is_null()
            {
                // Only share a previous selection already exported under this ticket.
                let anchor = string(&prior["place"], "anchor_id")
                    .unwrap_or("")
                    .to_owned();
                let ticket = packet.target.ticket.clone();
                let visible=self.db(move |c|Ok(c.query_row("SELECT EXISTS(SELECT 1 FROM mobile_pins WHERE anchor=?1 AND ticket=?2)",[anchor,ticket],|r|r.get::<_,bool>(0))?)).await?;
                if !visible {
                    prior = json!({"revision":prior["revision"],"status":"desktop_only"})
                }
            }
        }
        self.db(move |c| inbox::receive(c, packet, raw, prior))
            .await
    }
    async fn run(&self, args: &[String]) -> Result<Value> {
        let arg = |i: usize| args.get(i).cloned().ok_or("missing_argument");
        match arg(0)?.as_str(){
            "target"=> self.db(|c|inbox::target(c,false)).await,
            "revoke"=> self.db(|c|inbox::target(c,true)).await,
            "receive"=>{
                let mut bytes=Vec::new();
                std::io::stdin().take(inbox::MAX_WIRE as u64+1).read_to_end(&mut bytes)?;
                self.receive(bytes).await
            }
            "receipt"=>{let op=arg(1)?;self.db(move |c|inbox::receipt(c,&op)).await}
            "reconcile"=>{
                let (op, workspace, digest) = (arg(1)?, arg(2)?, arg(3)?);
                self.db(move |c| inbox::reconcile(c, &op, &workspace, &digest)).await
            }
            "list"=>self.db(inbox::list).await,
            "admit"=>{let op=arg(1)?;self.db(move |c|inbox::admit(c,&op)).await}
            "parse"=>self.parse(arg(1)?,arg(2)?.parse()?).await,
            "copy"=>self.copy(arg(1)?,arg(2)?.parse()?,arg(3)?.parse()?).await,
            "copy-window"=>self.copy_window(arg(1)?,arg(2)?.parse()?,arg(3)?.parse()?,arg(4)?.parse()?,arg(5)?).await,
            "current"=>self.current().await,
            "choose"=>self.choose(arg(1)?,arg(2)?.parse()?).await,
            _=>Err("target | receive < file | receipt OP | reconcile OP ORIGINAL_WORKSPACE_ID INITIAL_REQUEST_SHA256 | list | admit OP | parse OP ITEM | copy OP ITEM VERSION | copy-window OP ITEM VERSION START_ORDINAL RESULT_SHA256 | current | choose ANCHOR EXPECTED_REV | revoke".into())
        }
    }
}
#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<()> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let name = args.first().ok_or("provide a lab name")?;
    check(
        (1..=32).contains(&name.len())
            && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'),
        "invalid_lab",
    )?;
    let repo = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(Path::parent)
        .ok_or("invalid_repo")?;
    let local = repo.join(".project-local");
    let lab = format!("lab-{name}");
    // Keep existing manual labs readable. New isolated examples live with test data.
    let legacy = local.join("mobile-labs").join(&lab);
    let dir = if legacy.try_exists()? {
        legacy
    } else {
        local.join("task-runtime/mobile/labs").join(lab)
    };
    let core = Core::open(&dir).await?;
    let result = core.run(&args[1..]).await;
    let store = core.store().clone();
    drop(core);
    store.close().await?;
    println!("{}", result?);
    Ok(())
}

#[cfg(test)]
mod tests;

//! Immutable, human-only snapshot of a saved single-source native lesson.
//! Store bounded payloads by content hash inside SQLite: archive and restore
//! copy this store atomically, while the file CAS only transports source IDs.
//! No renderer, scheduler or workspace identity creation on the read path.
use super::read_candidate;
use crate::ui_state;
use archeaxis_store_sqlite::{capability_settings, raw_objects};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

const SCHEMA: &str = "archeaxis.course-lesson-snapshot/v1";
const LIMIT: usize = 1024 * 1024;

#[derive(Deserialize, Serialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct Pin {
    workspace_id: String,
    restore_epoch: String,
    artifact_id: String,
    knowledge_id: String,
    source_id: String,
    source_revision: String,
}

#[derive(Debug)]
pub enum Error {
    Forbidden,
    Missing,
    Conflict,
    InvalidProjection,
    Storage,
}
impl From<rusqlite::Error> for Error {
    fn from(_: rusqlite::Error) -> Self {
        Self::Storage
    }
}
type Result<T> = std::result::Result<T, Error>;

fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

struct State {
    identity: Value,
    manifest: Value,
    stale: bool,
    key: String,
}

fn resolve(conn: &Connection, id: &str, pin: &Pin) -> Result<State> {
    if ui_state::existing_workspace_id(conn)
        .map_err(|_| Error::Storage)?
        .as_deref()
        != Some(pin.workspace_id.as_str())
        || ui_state::machine_execution_epoch(conn).map_err(|_| Error::Storage)? != pin.restore_epoch
    {
        return Err(Error::Conflict);
    }
    let course = read_candidate(conn, id)?.ok_or(Error::Missing)?;
    let manifest = &course["manifest"];
    let [binding] = course["bindings"]
        .as_array()
        .ok_or(Error::Conflict)?
        .as_slice()
    else {
        return Err(Error::Conflict);
    };
    let [artifact] = manifest["artifacts"]
        .as_array()
        .ok_or(Error::Conflict)?
        .as_slice()
    else {
        return Err(Error::Conflict);
    };
    if manifest["manifest_id"] != id
        || manifest["status"] != "candidate"
        || binding["knowledge_id"] != pin.knowledge_id
        || binding["knowledge_version"] != pin.knowledge_id
        || binding["source_id"] != pin.source_id
        || binding["source_revision"] != pin.source_revision
        || artifact["artifact_id"] != pin.artifact_id
        || artifact["renderer"] != "native-lesson"
        || artifact["artifact_type"] != "lesson"
        || artifact["interactive"] != false
        || artifact["knowledge_ids"] != json!([binding["component_id"]])
        || artifact["source_ids"] != json!([pin.source_id])
        || artifact["renderer_version"]
            .as_str()
            .is_none_or(str::is_empty)
    {
        return Err(Error::Conflict);
    }
    let stale = course["stale"].as_bool().ok_or(Error::Conflict)?;
    // Supersession is archival, not loss of access. A later rejection,
    // explicit retirement, expiry or a changed anchor is never supersession.
    if stale && binding["knowledge_state"]["currentness"] != "superseded" {
        return Err(Error::Forbidden);
    }
    let original: Option<(String, String)> = conn
        .query_row(
            "SELECT k.body, a.anchor_id FROM knowledge k
         JOIN anchors a ON a.anchor_id=k.anchor_id
         JOIN sources s ON s.source_id=a.source_id AND s.sha256=a.source_revision
         LEFT JOIN knowledge_v3_metadata v ON v.knowledge_id=k.knowledge_id
         WHERE k.knowledge_id=?1 AND k.status='accepted' AND s.source_id=?2 AND s.sha256=?3
           AND (v.valid_from IS NULL OR julianday(v.valid_from)<=julianday('now'))
           AND (v.valid_to IS NULL OR julianday(v.valid_to)>julianday('now'))",
            params![pin.knowledge_id, pin.source_id, pin.source_revision],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let (body, anchor_id) = original.ok_or(Error::Forbidden)?;
    raw_objects::read_bounded(conn, &pin.source_revision, 64 * 1024 * 1024)
        .map_err(|_| Error::Conflict)?;
    let mut identity = json!(pin);
    identity["schema"] = json!(SCHEMA);
    identity["course_id"] = json!(id);
    identity["renderer"] = artifact["renderer"].clone();
    identity["renderer_version"] = artifact["renderer_version"].clone();
    identity["manifest_sha256"] = json!(digest(manifest.to_string().as_bytes()));
    identity["knowledge_sha256"] = json!(digest(body.as_bytes()));
    identity["anchor_id"] = json!(anchor_id);
    let key = format!(
        "native_lesson_v1:{}",
        digest(json!([id, pin.artifact_id]).to_string().as_bytes())
    );
    Ok(State {
        identity,
        manifest: manifest.clone(),
        stale,
        key,
    })
}

impl State {
    fn artifact(&self) -> &Value {
        &self.manifest["artifacts"][0]
    }
    fn verify_lesson(&self, lesson: &Value) -> Result<()> {
        let front = &lesson["frontmatter"];
        if front["manifest_id"] != self.manifest["manifest_id"]
            || [
                "artifact_id",
                "source_ids",
                "knowledge_ids",
                "renderer",
                "renderer_version",
                "artifact_type",
                "domain_pack_id",
            ]
            .iter()
            .any(|&key| front[key] != self.artifact()[key])
            || lesson["content"]
                .as_str()
                .is_none_or(|s| s.trim().is_empty() || s.len() > LIMIT)
        {
            return Err(Error::InvalidProjection);
        }
        Ok(())
    }
    fn reply(&self, lesson: Value, sha: Option<String>, invoked: bool) -> Value {
        let mut view = self.identity.clone();
        view["status"] = json!(if sha.is_some() {
            "saved"
        } else {
            "summary_only"
        });
        view["lesson"] = lesson;
        view["snapshot_sha256"] = json!(sha);
        view["worker_invoked"] = json!(invoked);
        view["stale"] = json!(self.stale);
        view["derived_only"] = json!(true);
        view["human_review_required"] = json!(true);
        view
    }
    fn read(&self, conn: &Connection) -> Result<Option<Value>> {
        let sha: Option<String> = conn
            .query_row(
                "SELECT value FROM workspace_meta WHERE key=?1",
                [&self.key],
                |r| r.get(0),
            )
            .optional()?;
        let Some(sha) = sha else { return Ok(None) };
        let raw: Option<String> = conn
            .query_row(
                "SELECT value FROM workspace_meta WHERE key=?1 AND length(CAST(value AS BLOB))<=?2",
                params![format!("native_lesson_payload_v1:{sha}"), LIMIT as i64],
                |r| r.get(0),
            )
            .optional()?;
        let raw = raw.ok_or(Error::Conflict)?;
        if digest(raw.as_bytes()) != sha {
            return Err(Error::Conflict);
        }
        let mut payload: Value = serde_json::from_str(&raw).map_err(|_| Error::Conflict)?;
        // resolve() already checked the request against the current workspace
        // and fence. The hash-verified body records the epoch at save time.
        // Compare all other bindings exactly, without rewriting stored bytes.
        if self.identity["restore_epoch"] != "initial"
            && payload["identity"]["restore_epoch"]
                .as_str()
                .is_some_and(ui_state::valid_origin_epoch)
        {
            payload["identity"]["restore_epoch"] = self.identity["restore_epoch"].clone();
        }
        if payload["identity"] != self.identity {
            return Err(Error::Conflict);
        }
        self.verify_lesson(&payload["lesson"])
            .map_err(|_| Error::Conflict)?;
        Ok(Some(self.reply(
            payload["lesson"].clone(),
            Some(sha),
            false,
        )))
    }
    fn writable(&self, conn: &Connection) -> Result<()> {
        if self.stale {
            return Err(Error::Conflict);
        }
        if !capability_settings::is_enabled(conn, "course.general")? {
            return Err(Error::Forbidden);
        }
        Ok(())
    }
}

pub enum Prepared {
    Receipt(Value),
    Render(Value),
}

pub fn prepare(conn: &mut Connection, id: &str, pin: &Pin, save: bool) -> Result<Prepared> {
    let tx = conn.transaction()?;
    let state = resolve(&tx, id, pin)?;
    if save {
        state.writable(&tx)?;
    }
    let prepared = match state.read(&tx)? {
        Some(view) => Prepared::Receipt(view),
        None if !save => Prepared::Receipt(state.reply(Value::Null, None, false)),
        None => Prepared::Render(json!({"identity":state.identity,"manifest":state.manifest})),
    };
    tx.commit()?;
    Ok(prepared)
}

pub fn commit(
    conn: &mut Connection,
    id: &str,
    pin: &Pin,
    prepared: &Value,
    render: &Value,
) -> Result<Value> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let state = resolve(&tx, id, pin)?;
    state.writable(&tx)?;
    if prepared["identity"] != state.identity || prepared["manifest"] != state.manifest {
        return Err(Error::Conflict);
    }
    if render["manifest"] != state.manifest
        || &render["artifact"] != state.artifact()
        || render["renderer"] != state.artifact()["renderer"]
        || render["renderer_version"] != state.artifact()["renderer_version"]
    {
        return Err(Error::InvalidProjection);
    }
    state.verify_lesson(&render["lesson"])?;
    let raw = json!({"identity":state.identity,"lesson":render["lesson"]}).to_string();
    if raw.len() > LIMIT {
        return Err(Error::InvalidProjection);
    }
    let sha = digest(raw.as_bytes());
    if let Some(existing) = state.read(&tx)? {
        if existing["snapshot_sha256"] != sha {
            return Err(Error::Conflict);
        }
    } else {
        tx.execute(
            "INSERT INTO workspace_meta(key,value) VALUES(?1,?2),(?3,?4)",
            params![
                format!("native_lesson_payload_v1:{sha}"),
                raw,
                state.key,
                sha
            ],
        )?;
    }
    tx.commit()?;
    Ok(state.reply(render["lesson"].clone(), Some(sha), true))
}

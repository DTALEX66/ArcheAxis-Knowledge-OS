//! Shared durable scene dispatch barrier, independent of worker liveness.
use super::{Error, Snapshot, digest, document, invalid};
use archeaxis_store_sqlite::{authorization_fence, capability_settings};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;

const MAX_BYTES: usize = 8192;
// Preserve the original interactive claims and their cross-scene request key.
const SCHEMA: &str = "archeaxis.openmaic-interactive-dispatch/v1";

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DispatchFailure {
    pub status: u16,
    pub stage: String,
    pub message: String,
    pub worker_outcome: Value,
}

#[derive(Clone)]
pub enum DispatchDisposition {
    Unknown,
    Failed(DispatchFailure),
}

pub enum DispatchAdmission {
    Reserved(DispatchClaim),
    Existing(DispatchDisposition),
    Completed(Value),
    Unavailable,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DispatchClaim {
    schema: String,
    request_id: String,
    request_sha256: String,
    workspace_id: String,
    restore_epoch: Option<String>,
    prompt_sha256: String,
    owner: String,
    failure: Option<DispatchFailure>,
}

#[derive(Clone)]
pub(crate) struct SceneDispatchPending {
    pub(crate) restore_epoch: Option<String>,
    pub(crate) workspace_id: String,
    pub(crate) request_sha256: String,
    pub(crate) create_request_id: String,
    pub(crate) selection: Value,
    pub(crate) material: Snapshot,
}

impl SceneDispatchPending {
    pub(crate) fn capture(
        conn: &Connection,
        request_id: &str,
        request_sha256: String,
        selection: &Value,
        material: Snapshot,
    ) -> Result<Self, Error> {
        Ok(Self {
            restore_epoch: authorization_fence::authorization_epoch(conn)?,
            workspace_id: crate::ui_state::workspace_id(conn).map_err(|_| unresolved())?,
            request_sha256,
            create_request_id: request_id.to_owned(),
            selection: selection.clone(),
            material,
        })
    }

    pub(crate) fn current_documents(&self, conn: &Connection) -> Result<(Value, Value), Error> {
        let outline = self.selection["document_id"]
            .as_str()
            .ok_or(invalid("OUTLINE_DOCUMENT_ID_INVALID"))?;
        let current = document::read_verified(conn, outline, None)?;
        if current["version"] != self.selection["version"]
            || current["content_sha256"] != self.selection["content_sha256"]
        {
            return Err(invalid("OUTLINE_DOCUMENT_CHANGED"));
        }
        let source = document::read_verified(conn, &self.material.document_id, None)?;
        if source["version"].as_i64() != Some(self.material.version)
            || source["content_sha256"].as_str() != Some(self.material.content_sha256.as_str())
        {
            return Err(invalid("SOURCE_SNAPSHOT_NOT_CURRENT"));
        }
        Ok((current, source))
    }
}

fn key(id: &str) -> String {
    format!("openmaic_interactive_dispatch_{}", digest(id.as_bytes()))
}

fn unresolved() -> Error {
    invalid("INTERACTIVE_MODEL_DISPATCH_UNRESOLVED")
}

fn read(conn: &Connection, id: &str) -> Result<Option<(DispatchClaim, String)>, Error> {
    let raw: Option<Option<String>> = conn.query_row(
        "SELECT CASE WHEN length(CAST(value AS BLOB)) <= ?2 THEN value END FROM workspace_meta WHERE key = ?1",
        params![key(id), MAX_BYTES as i64], |row| row.get(0),
    ).optional()?;
    let Some(raw) = raw else { return Ok(None) };
    let raw = raw.ok_or_else(unresolved)?;
    let claim: DispatchClaim = serde_json::from_str(&raw).map_err(|_| unresolved())?;
    if claim.schema != SCHEMA
        || claim.request_id != id
        || claim.failure.as_ref().is_some_and(|failure| {
            !matches!(failure.status, 422 | 502 | 503 | 504)
                || !matches!(
                    failure.stage.as_str(),
                    "local_model"
                        | "interactive_normalize"
                        | "scene_build"
                        | "slide_reply"
                        | "slide_normalize"
                        | "slide_actions"
                        | "quiz_replay"
                        | "quiz_actions"
                )
        })
    {
        return Err(unresolved());
    }
    Ok(Some((claim, raw)))
}

pub fn exists(conn: &Connection, id: &str) -> Result<bool, Error> {
    Ok(read(conn, id)?.is_some())
}

fn matches_context(conn: &Connection, pending: &SceneDispatchPending) -> Result<bool, Error> {
    let workspace = crate::ui_state::existing_workspace_id(conn).map_err(|_| unresolved())?;
    Ok(
        authorization_fence::authorization_epoch(conn)? == pending.restore_epoch
            && workspace.as_deref() == Some(pending.workspace_id.as_str()),
    )
}

pub(crate) fn disposition(
    conn: &Connection,
    pending: &SceneDispatchPending,
) -> Result<Option<DispatchDisposition>, Error> {
    let Some((claim, _)) = read(conn, &pending.create_request_id)? else {
        return Ok(None);
    };
    if claim.request_sha256 != pending.request_sha256 {
        return Err(Error::Conflict(1));
    }
    Ok(Some(match claim.failure {
        Some(failure)
            if claim.restore_epoch == pending.restore_epoch
                && claim.workspace_id == pending.workspace_id =>
        {
            DispatchDisposition::Failed(failure)
        }
        _ => DispatchDisposition::Unknown,
    }))
}

pub(crate) fn reserve(
    conn: &mut Connection,
    pending: &SceneDispatchPending,
    system_sha: &str,
    user_sha: &str,
    read_existing: impl FnOnce(&Connection) -> Result<Option<Value>, Error>,
) -> Result<DispatchAdmission, Error> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    // Another caller may have published the scene while this caller built its prompt.
    if let Some(receipt) = read_existing(&tx)? {
        return Ok(DispatchAdmission::Completed(receipt));
    }
    if let Some(existing) = disposition(&tx, pending)? {
        return Ok(DispatchAdmission::Existing(existing));
    }
    if !capability_settings::is_enabled(
        &tx,
        crate::openmaic_outline::OPENMAIC_OUTLINE_MODEL_CAPABILITY,
    )? {
        return Ok(DispatchAdmission::Unavailable);
    }
    if !matches_context(&tx, pending)? {
        return Err(invalid("INTERACTIVE_WORKSPACE_CHANGED"));
    }
    pending.current_documents(&tx)?;
    let claim = DispatchClaim {
        schema: SCHEMA.into(),
        request_id: pending.create_request_id.clone(),
        request_sha256: pending.request_sha256.clone(),
        workspace_id: pending.workspace_id.clone(),
        restore_epoch: pending.restore_epoch.clone(),
        prompt_sha256: digest(format!("{system_sha}\n{user_sha}").as_bytes()),
        owner: tx.query_row("SELECT lower(hex(randomblob(16)))", [], |row| row.get(0))?,
        failure: None,
    };
    tx.execute(
        "INSERT INTO workspace_meta(key,value) VALUES(?1,?2)",
        params![key(&claim.request_id), encode(&claim)?],
    )?;
    tx.commit()?;
    Ok(DispatchAdmission::Reserved(claim))
}

fn encode(claim: &DispatchClaim) -> Result<String, Error> {
    let raw = serde_json::to_string(claim).map_err(|_| unresolved())?;
    if raw.len() > MAX_BYTES {
        return Err(unresolved());
    }
    Ok(raw)
}

fn owned_raw(conn: &Connection, claim: &DispatchClaim) -> Result<String, Error> {
    let Some((found, raw)) = read(conn, &claim.request_id)? else {
        return Err(unresolved());
    };
    if found.owner != claim.owner
        || found.request_sha256 != claim.request_sha256
        || found.prompt_sha256 != claim.prompt_sha256
        || found.restore_epoch != claim.restore_epoch
        || found.workspace_id != claim.workspace_id
        || found.failure.is_some()
    {
        return Err(unresolved());
    }
    Ok(raw)
}

pub(crate) fn assert_owned(
    conn: &Connection,
    claim: &DispatchClaim,
    pending: &SceneDispatchPending,
) -> Result<(), Error> {
    if claim.request_id != pending.create_request_id
        || claim.request_sha256 != pending.request_sha256
        || !matches_context(conn, pending)?
    {
        return Err(unresolved());
    }
    owned_raw(conn, claim)?;
    Ok(())
}

pub(crate) fn finish(
    conn: &mut Connection,
    pending: &SceneDispatchPending,
    claim: &DispatchClaim,
    failure: DispatchFailure,
) -> Result<(), Error> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    assert_owned(&tx, claim, pending)?;
    let mut settled = claim.clone();
    settled.failure = Some(failure);
    tx.execute(
        "UPDATE workspace_meta SET value=?1 WHERE key=?2",
        params![encode(&settled)?, key(&claim.request_id)],
    )?;
    tx.commit()?;
    Ok(())
}

/// A fixed executor result definitively says the process was never spawned.
pub(crate) fn abandon_before_spawn(
    conn: &mut Connection,
    pending: &SceneDispatchPending,
    claim: &DispatchClaim,
) -> Result<(), Error> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    assert_owned(&tx, claim, pending)?;
    tx.execute(
        "DELETE FROM workspace_meta WHERE key=?1",
        [key(&claim.request_id)],
    )?;
    tx.commit()?;
    Ok(())
}

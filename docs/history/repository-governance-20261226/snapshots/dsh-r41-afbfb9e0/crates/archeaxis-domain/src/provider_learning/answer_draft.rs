//! Recoverable human input for one OpenMAIC pending attempt. No result writes.
use super::{Error, Result, activity, authorize, digest, epoch, token};
use crate::{provider_material_grant::Snapshot, ui_state};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashSet;

const SCHEMA: &str = "archeaxis.openmaic-answer-draft/v1";
const MAX_VALUES_BYTES: usize = 20_000;
const MAX_REVISION: i64 = 9_007_199_254_740_991;

#[derive(Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct AnswerDraftBinding {
    pub workspace_id: String,
    pub origin_restore_epoch: String,
    pub activity_id: String,
    pub attempt_id: String,
    pub material: Snapshot,
    pub question_id: String,
    pub question_version: String,
}

#[derive(Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct AnswerDraftWrite {
    pub binding: AnswerDraftBinding,
    pub expected_revision: i64,
    pub request_id: String,
    pub values: Vec<String>,
}

fn key(activity_id: &str, attempt_id: &str) -> String {
    // The slash delimiter is excluded by the normal provider identity contract.
    format!(
        "openmaic_answer_draft/v1/{}",
        digest(&format!("{activity_id}/{attempt_id}"))
    )
}

fn check_shape(request: &AnswerDraftWrite) -> Result<()> {
    let mut seen = HashSet::new();
    if !token(&request.request_id, 128)
        || !(0..MAX_REVISION).contains(&request.expected_revision)
        || request.values.len() > 32
        || request
            .values
            .iter()
            .any(|value| value.contains('\0') || !seen.insert(value))
        || serde_json::to_vec(&request.values)
            .map_err(|_| Error::Invalid("invalid answer draft"))?
            .len()
            > MAX_VALUES_BYTES
    {
        return Err(Error::Invalid("invalid answer draft"));
    }
    Ok(())
}

fn pending_binding(
    conn: &Connection,
    activity_id: &str,
    attempt_id: &str,
) -> Result<AnswerDraftBinding> {
    if !token(activity_id, 128) || !token(attempt_id, 128) {
        return Err(Error::Invalid("invalid attempt identity"));
    }
    // Compare the live restore marker before opening or accepting any draft state.
    let current_epoch = epoch(conn)?;
    let a = activity(conn, activity_id)?;
    if a.provider.id != "openmaic" {
        return Err(Error::Invalid("answer drafts require OpenMAIC"));
    }
    let (state, origin): (String, String) = conn.query_row(
        "SELECT state,origin_restore_epoch FROM learning_provider_attempts WHERE activity_id=?1 AND attempt_id=?2",
        params![activity_id, attempt_id], |r| Ok((r.get(0)?, r.get(1)?)),
    ).optional()?.ok_or(Error::NotFound)?;
    if state != "pending" {
        return Err(Error::Conflict("attempt already terminal"));
    }
    if origin != current_epoch {
        return Err(Error::Conflict("restored attempt requires a new attempt"));
    }
    authorize(conn, &a)?;
    let workspace_id = ui_state::existing_workspace_id(conn)
        .map_err(|_| Error::Invalid("workspace identity unavailable"))?
        .ok_or(Error::Conflict("workspace identity not initialized"))?;
    Ok(AnswerDraftBinding {
        workspace_id,
        origin_restore_epoch: origin,
        activity_id: activity_id.into(),
        attempt_id: attempt_id.into(),
        material: a.material,
        question_id: a.question.question_id,
        question_version: a.question.question_version,
    })
}

fn stored(
    conn: &Connection,
    key: &str,
    binding: &AnswerDraftBinding,
) -> Result<Option<AnswerDraftWrite>> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value FROM workspace_meta WHERE key=?1",
            [key],
            |r| r.get(0),
        )
        .optional()?;
    raw.map(|raw| {
        if raw.len() > 24_576 {
            return Err(Error::Invalid("stored answer draft exceeds limit"));
        }
        let record: AnswerDraftWrite = serde_json::from_str(&raw)
            .map_err(|_| Error::Invalid("stored answer draft invalid"))?;
        check_shape(&record)?;
        if &record.binding != binding {
            return Err(Error::Invalid("stored answer draft identity mismatch"));
        }
        Ok(record)
    })
    .transpose()
}

fn receipt(
    activity_id: &str,
    attempt_id: &str,
    binding: &AnswerDraftBinding,
    draft: Option<&AnswerDraftWrite>,
) -> Value {
    json!({
        "schema": SCHEMA,
        "activity_id": activity_id,
        "attempt_id": attempt_id,
        "binding": binding,
        "revision": draft.map_or(0, |record| record.expected_revision + 1),
        "request_id": draft.map(|record| &record.request_id),
        "values": draft.map(|record| &record.values),
    })
}

pub fn read_answer_draft(
    conn: &mut Connection,
    activity_id: &str,
    attempt_id: &str,
) -> Result<Value> {
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let binding = pending_binding(&tx, activity_id, attempt_id)?;
    let draft = stored(&tx, &key(activity_id, attempt_id), &binding)?;
    let result = receipt(activity_id, attempt_id, &binding, draft.as_ref());
    tx.commit()?;
    Ok(result)
}

pub fn write_answer_draft(
    conn: &mut Connection,
    activity_id: &str,
    attempt_id: &str,
    request: &AnswerDraftWrite,
) -> Result<Value> {
    check_shape(request)?;
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let binding = pending_binding(&tx, activity_id, attempt_id)?;
    if request.binding != binding {
        return Err(Error::Conflict("answer draft binding changed"));
    }
    let key = key(activity_id, attempt_id);
    let prior = stored(&tx, &key, &binding)?;
    if let Some(prior) = &prior {
        if prior.request_id == request.request_id {
            if prior != request {
                return Err(Error::Conflict("answer draft request ID reused"));
            }
            return Ok(receipt(activity_id, attempt_id, &binding, Some(prior)));
        }
    }
    if request.expected_revision
        != prior
            .as_ref()
            .map_or(0, |record| record.expected_revision + 1)
    {
        return Err(Error::Conflict("answer draft revision changed"));
    }
    let raw = serde_json::to_string(request).map_err(|_| Error::Invalid("invalid answer draft"))?;
    tx.execute(
        "INSERT INTO workspace_meta(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        params![&key, raw],
    )?;
    tx.commit()?;
    Ok(receipt(activity_id, attempt_id, &binding, Some(request)))
}

pub(super) fn clear(conn: &Connection, activity_id: &str, attempt_id: &str) -> Result<()> {
    conn.execute(
        "DELETE FROM workspace_meta WHERE key=?1",
        [key(activity_id, attempt_id)],
    )?;
    Ok(())
}

use super::*;
pub use archeaxis_api::mobile_packet::{MAX_WIRE, Packet, Target, bytes, decode, fingerprint};
use archeaxis_domain::{
    source::{self, ImportOutcome},
    ui_state,
};
use rusqlite::{OptionalExtension, params};

pub fn init(c: &mut Connection) -> Result<()> {
    c.execute_batch("
    CREATE TABLE IF NOT EXISTS mobile_target(singleton INTEGER PRIMARY KEY CHECK(singleton=1), ticket TEXT NOT NULL, epoch TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS mobile_inbox(op TEXT PRIMARY KEY, digest TEXT NOT NULL, wire BLOB NOT NULL, receipt TEXT NOT NULL, admitted TEXT);
    CREATE TABLE IF NOT EXISTS mobile_jobs(op TEXT NOT NULL, item INTEGER NOT NULL, version INTEGER NOT NULL, job TEXT UNIQUE NOT NULL, PRIMARY KEY(op,item,version));
    CREATE TABLE IF NOT EXISTS mobile_pins(anchor TEXT PRIMARY KEY, ticket TEXT NOT NULL, job TEXT NOT NULL, ordinal INTEGER NOT NULL, data TEXT NOT NULL, UNIQUE(job,ordinal));
    ")?;
    Ok(())
}
fn identity(c: &Connection) -> Result<(String, String)> {
    Ok((
        ui_state::workspace_id(c).map_err(|_| "invalid_workspace")?,
        ui_state::machine_execution_epoch(c).map_err(|_| "invalid_epoch")?,
    ))
}
pub fn target(c: &mut Connection, revoke: bool) -> Result<Value> {
    let (workspace_id, restore_epoch) = identity(c)?;
    if revoke {
        let ticket: String = c
            .query_row(
                "DELETE FROM mobile_target WHERE epoch=?1 RETURNING ticket",
                [&restore_epoch],
                |r| r.get(0),
            )
            .optional()?
            .ok_or("no_active_ticket")?;
        return Ok(
            json!({"format":"aaos.revoked/1","target":Target{workspace_id,restore_epoch,ticket}}),
        );
    }
    let ticket:String=c.query_row("INSERT INTO mobile_target VALUES(1,?1,?2) ON CONFLICT(singleton) DO UPDATE SET ticket=CASE WHEN epoch=excluded.epoch THEN ticket ELSE excluded.ticket END,epoch=excluded.epoch RETURNING ticket",params![id()?,restore_epoch],|r|r.get(0))?;
    Ok(json!({"format":"aaos.target/1","target":Target{workspace_id,restore_epoch,ticket}}))
}
pub fn guard(c: &Connection, t: &Target) -> Result<()> {
    let (workspace, epoch) = identity(c)?;
    check(t.workspace_id == workspace, "workspace_mismatch")?;
    check(t.restore_epoch == epoch, "restore_epoch_expired")?;
    check(
        c.query_row(
            "SELECT EXISTS(SELECT 1 FROM mobile_target WHERE ticket=?1 AND epoch=?2)",
            params![t.ticket, epoch],
            |r| r.get(0),
        )?,
        "ticket_revoked",
    )
}
fn existing(c: &Connection, key: &str, digest: &str) -> Result<Option<Value>> {
    let prior: Option<(String, String)> = c
        .query_row(
            "SELECT digest,receipt FROM mobile_inbox WHERE op=?1",
            [key],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    if let Some((old, data)) = prior {
        check(digest == old, "operation_conflict")?;
        Ok(Some(serde_json::from_str(&data)?))
    } else {
        Ok(None)
    }
}
/// Scope and cached result are read from the same SQLite view. A revoke or
/// restore must not happen between checking scope and looking up a receipt.
pub fn retry(c: &mut Connection, t: &Target, op: &str, digest: &str) -> Result<Option<Value>> {
    let tx = c.transaction()?;
    guard(&tx, t)?;
    existing(&tx, op, digest)
}
pub fn receive(c: &mut Connection, p: Packet, raw: Vec<u8>, prior: Value) -> Result<Value> {
    // Quarantine bytes are in the workspace snapshot too. Unapproved objects are
    // not registered sources, so backing up the sources CAS alone would lose them.
    let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    guard(&tx, &p.target)?;
    let digest = fingerprint(&p)?;
    if let Some(old) = existing(&tx, &p.operation_id, &digest)? {
        return Ok(old);
    }
    for i in &p.items {
        check(
            raw_objects::persist(&tx, &bytes(i)?)? == i.sha256,
            "persist_failed",
        )?
    }
    let ack = json!({"format":"aaos.receipt/1","operation_id":p.operation_id,"target":p.target,"receipt_id":id()?,
        "request_sha256":hash(&raw),"state":if p.progress.is_some(){"candidate"}else{"inbox"},"desktop":prior,
        "received_at":tx.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')",[],|r|r.get::<_,String>(0))?});
    tx.execute(
        "INSERT INTO mobile_inbox(op,digest,wire,receipt) VALUES(?1,?2,?3,?4)",
        params![p.operation_id, digest, raw, ack.to_string()],
    )?;
    tx.commit()?;
    Ok(ack)
}
pub fn packet(c: &Connection, op: &str) -> Result<Packet> {
    let (wire, digest): (Vec<u8>, String) = c.query_row(
        "SELECT wire,digest FROM mobile_inbox WHERE op=?1",
        [op],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let p = decode(&wire)?;
    check(fingerprint(&p)? == digest, "inbox_damaged")?;
    guard(c, &p.target)?;
    Ok(p)
}
fn read_receipt(c: &Connection, op: &str) -> Result<Value> {
    packet(c, op)?;
    let raw: String = c.query_row("SELECT receipt FROM mobile_inbox WHERE op=?1", [op], |r| {
        r.get(0)
    })?;
    Ok(serde_json::from_str(&raw)?)
}
pub fn receipt(c: &mut Connection, op: &str) -> Result<Value> {
    let tx = c.transaction()?;
    read_receipt(&tx, op)
}
/// Read current material delivery without granting a target or re-playing a write.
pub fn reconcile(
    c: &mut Connection,
    op: &str,
    original_workspace: &str,
    request_sha256: &str,
) -> Result<Value> {
    let hex = |s: &str, len: usize| {
        s.len() == len
            && s.bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    };
    check(hex(op, 32) && hex(request_sha256, 64), "invalid_envelope")?;
    let tx = c.transaction()?;
    let (workspace_id, restore_epoch) = identity(&tx)?;
    check(original_workspace == workspace_id, "workspace_mismatch")?;
    let ticket: String = tx
        .query_row(
            "SELECT ticket FROM mobile_target WHERE singleton=1 AND epoch=?1",
            [&restore_epoch],
            |r| r.get(0),
        )
        .optional()?
        .ok_or("no_active_ticket")?;
    let current = Target {
        workspace_id,
        restore_epoch,
        ticket,
    };
    let record: Option<(Vec<u8>, String, String)> = tx
        .query_row(
            "SELECT wire,digest,receipt FROM mobile_inbox WHERE op=?1",
            [op],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let mut receipt = Value::Null;
    if let Some((wire, digest, text)) = record {
        let packet = decode(&wire).map_err(|_| "inbox_damaged")?;
        check(
            packet.operation_id == op && fingerprint(&packet)? == digest,
            "inbox_damaged",
        )?;
        check(
            packet.target.workspace_id == current.workspace_id,
            "workspace_mismatch",
        )?;
        check(
            !packet.items.is_empty() && packet.progress.is_none(),
            "not_material",
        )?;
        let wire_hash = hash(&wire);
        check(wire_hash == request_sha256, "operation_conflict")?;
        receipt = serde_json::from_str(&text).map_err(|_| "inbox_damaged")?;
        check(
            receipt["format"] == "aaos.receipt/1"
                && receipt["operation_id"] == op
                && receipt["target"] == serde_json::to_value(&packet.target)?
                && receipt["request_sha256"] == wire_hash
                && receipt["state"] == "inbox"
                && receipt["receipt_id"].as_str().is_some_and(|s| hex(s, 32)),
            "inbox_damaged",
        )?;
    }
    Ok(
        json!({"format":"aaos.reconciliation/1","target":current,"operation_id":op,
        "request_sha256":request_sha256,"state":if receipt.is_null() {"absent"} else {"present"},
        "receipt":receipt}),
    )
}
pub fn list(c: &mut Connection) -> Result<Value> {
    let mut q=c.prepare("SELECT op,admitted IS NOT NULL,json_extract(receipt,'$.state'),cast(wire AS TEXT) FROM mobile_inbox ORDER BY rowid DESC LIMIT 50")?;
    let mut rows = q.query([])?;
    let mut out = vec![];
    while let Some(row) = rows.next()? {
        let p: Packet = serde_json::from_str(&row.get::<_, String>(3)?)?;
        out.push(json!({"operation_id":row.get::<_,String>(0)?,"admitted":row.get::<_,bool>(1)?,"state":row.get::<_,String>(2)?,
            "items":p.items.iter().map(|i|json!({"name":i.name,"sha256":i.sha256,"size":i.size})).collect::<Vec<_>>(),
            "progress":p.progress,"active":guard(c,&p.target).is_ok()}))
    }
    Ok(Value::Array(out))
}
pub fn admission(c: &Connection, op: &str) -> Result<Option<Value>> {
    let raw: Option<String> =
        c.query_row("SELECT admitted FROM mobile_inbox WHERE op=?1", [op], |r| {
            r.get(0)
        })?;
    Ok(raw.map(|s| serde_json::from_str(&s)).transpose()?)
}
pub fn admit(c: &mut Connection, op: &str) -> Result<Value> {
    let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let p = packet(&tx, op)?;
    if let Some(old) = admission(&tx, op)? {
        return Ok(old);
    }
    check(!p.items.is_empty(), "not_material")?;
    let mut sources = vec![];
    for item in &p.items {
        let origin = source::OriginInfo {
            kind: "import",
            origin_ref: op,
            original_name: Some(&item.name),
            received_at: None,
        };
        let (sid, sha) =
            match source::import_source_tx(&tx, &bytes(item)?, &item.name, Some(origin))? {
                ImportOutcome::Imported { source_id, sha256 }
                | ImportOutcome::Duplicate { source_id, sha256 } => (source_id, sha256),
            };
        sources.push(json!({"source_id":sid,"source_revision":sha,"kind":item.kind}))
    }
    let result =
        json!({"format":"aaos.admitted/1","receipt":read_receipt(&tx,op)?,"sources":sources});
    tx.execute(
        "UPDATE mobile_inbox SET admitted=?1 WHERE op=?2",
        params![result.to_string(), op],
    )?;
    tx.commit()?;
    Ok(result)
}

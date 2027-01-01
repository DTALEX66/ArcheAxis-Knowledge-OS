//! Explicit human-only transfer of offline materials. This endpoint does not
//! pair devices, accept reading positions, execute links, or grant AI access.
use crate::{AppState, mobile_packet as packet, with_store};
use archeaxis_domain::{
    source::{self, ImportOutcome},
    ui_state,
};
use archeaxis_store_sqlite::mobile_material as journal;
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use rusqlite::{Connection, OptionalExtension, Row, Transaction, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub(crate) const MAX_BODY: usize = packet::MAX_WIRE / 3 * 4 + 4096;
const PAGE: usize = 6;
const INBOX_LIMIT: i64 = 64 * 1024 * 1024;

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub(crate) struct Scope {
    workspace_id: String,
    restore_epoch: String,
    generation: Option<String>,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum Request {
    Status {
        before: Option<i64>,
    },
    Issue {
        scope: Scope,
    },
    Revoke {
        scope: Scope,
    },
    Receive {
        scope: Scope,
        wire_base64: String,
    },
    Receipt {
        scope: Scope,
        operation_id: String,
        request_sha256: String,
    },
    Admit {
        scope: Scope,
        operation_id: String,
        request_sha256: String,
    },
    Reconcile {
        scope: Scope,
        wire_base64: String,
    },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Reconciliation {
    format: String,
    operation_id: String,
    original_workspace_id: String,
    request_sha256: String,
}

struct Error(StatusCode, &'static str);
type Result<T> = std::result::Result<T, Error>;
const UNAVAILABLE: Error = Error(StatusCode::SERVICE_UNAVAILABLE, "storage");
const EXPIRED: Error = Error(StatusCode::CONFLICT, "expired");
const INVALID: Error = Error(StatusCode::UNPROCESSABLE_ENTITY, "package");
const DAMAGED: Error = Error(StatusCode::CONFLICT, "damaged");
const CONFLICT: Error = Error(StatusCode::CONFLICT, "identity");

impl From<rusqlite::Error> for Error {
    fn from(_: rusqlite::Error) -> Self {
        UNAVAILABLE
    }
}
fn random_id() -> Result<String> {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).map_err(|_| UNAVAILABLE)?;
    Ok(format!("{:032x}", u128::from_be_bytes(bytes)))
}
fn hex(value: &str, len: usize) -> bool {
    value.len() == len
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
fn read_wire(text: &str, limit: usize) -> Result<Vec<u8>> {
    if text.len() > limit.div_ceil(3) * 4 {
        return Err(INVALID);
    }
    let bytes = STANDARD.decode(text).map_err(|_| INVALID)?;
    if bytes.len() > limit {
        return Err(INVALID);
    }
    Ok(bytes)
}

struct Channel {
    scope: Scope,
    ticket: Option<String>,
    retired: Option<String>,
    installed: bool,
}
impl Channel {
    fn read(c: &Connection) -> Result<Self> {
        let workspace_id = ui_state::workspace_id(c).map_err(|_| UNAVAILABLE)?;
        let restore_epoch = ui_state::machine_execution_epoch(c).map_err(|_| UNAVAILABLE)?;
        let installed = journal::installed(c)?;
        let mut channel = Self {
            scope: Scope {
                workspace_id,
                restore_epoch,
                generation: None,
            },
            ticket: None,
            retired: None,
            installed,
        };
        if installed {
            let (epoch,generation,ticket,retired):(String,String,Option<String>,Option<String>)=c.query_row(
                "SELECT epoch,generation,ticket,retired FROM p0_material_channel_v1 WHERE singleton=1",
                [], |r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?))
            )?;
            if epoch == channel.scope.restore_epoch {
                if !hex(&generation, 32)
                    || !ticket
                        .as_ref()
                        .or(retired.as_ref())
                        .is_some_and(|v| hex(v, 32))
                {
                    return Err(DAMAGED);
                }
                channel.scope.generation = Some(generation);
                channel.ticket = ticket;
                channel.retired = retired;
            }
        }
        Ok(channel)
    }

    fn target(&self, ticket: &str) -> packet::Target {
        packet::Target {
            workspace_id: self.scope.workspace_id.clone(),
            restore_epoch: self.scope.restore_epoch.clone(),
            ticket: ticket.into(),
        }
    }
    fn active(&self) -> Result<packet::Target> {
        Ok(self.target(self.ticket.as_deref().ok_or(EXPIRED)?))
    }
    fn matches(&self, scope: &Scope) -> Result<()> {
        if self.scope == *scope {
            Ok(())
        } else {
            Err(EXPIRED)
        }
    }
    fn issue(&self, tx: &Transaction) -> Result<Value> {
        if let Some(ticket) = &self.ticket {
            return Ok(json!({"format":"aaos.target/1","target":self.target(ticket)}));
        }
        journal::enable(tx)?;
        let ticket = random_id()?;
        tx.execute("INSERT INTO p0_material_channel_v1(singleton,generation,epoch,ticket,retired)
            VALUES(1,?1,?2,?3,NULL) ON CONFLICT(singleton) DO UPDATE SET
            generation=excluded.generation,epoch=excluded.epoch,ticket=excluded.ticket,retired=NULL",
            params![random_id()?,self.scope.restore_epoch,ticket])?;
        Ok(json!({"format":"aaos.target/1","target":self.target(&ticket)}))
    }
    fn revoke(&self, tx: &Transaction) -> Result<Value> {
        let ticket = self
            .ticket
            .as_ref()
            .or(self.retired.as_ref())
            .ok_or(EXPIRED)?;
        if self.ticket.is_some() && tx.execute("UPDATE p0_material_channel_v1 SET generation=?1,retired=ticket,ticket=NULL WHERE singleton=1 AND ticket=?2 AND epoch=?3",
            params![random_id()?,ticket,self.scope.restore_epoch])?!=1 {return Err(EXPIRED);}
        // A failed download may be retried, without reactivating that target.
        Ok(json!({"format":"aaos.revoked/1","target":self.target(ticket)}))
    }
}

const RECORD: &str = "SELECT seq,op,generation,receipt,received_at,digest,wire_sha,wire,admitted FROM p0_material_inbox_v1";
struct Record {
    op: String,
    generation: String,
    receipt: String,
    stamp: String,
    digest: String,
    wire_sha: String,
    wire: Vec<u8>,
    admitted: Option<String>,
}
impl Record {
    fn row(r: &Row) -> rusqlite::Result<Self> {
        Ok(Self {
            op: r.get(1)?,
            generation: r.get(2)?,
            receipt: r.get(3)?,
            stamp: r.get(4)?,
            digest: r.get(5)?,
            wire_sha: r.get(6)?,
            wire: r.get(7)?,
            admitted: r.get(8)?,
        })
    }
    fn find(c: &Connection, op: &str) -> Result<Option<Self>> {
        if !hex(op, 32) {
            return Err(INVALID);
        }
        Ok(
            c.query_row(&format!("{RECORD} WHERE op=?1"), [op], Self::row)
                .optional()?,
        )
    }
    fn packet(&self) -> Result<packet::Packet> {
        if packet::hash(&self.wire) != self.wire_sha || !hex(&self.receipt, 32) {
            return Err(DAMAGED);
        }
        let p = packet::decode(&self.wire).map_err(|_| DAMAGED)?;
        if p.operation_id != self.op
            || p.progress.is_some()
            || packet::fingerprint(&p).map_err(|_| DAMAGED)? != self.digest
        {
            return Err(DAMAGED);
        }
        Ok(p)
    }
    fn current(&self, channel: &Channel, p: &packet::Packet) -> bool {
        channel.scope.generation.as_ref() == Some(&self.generation)
            && channel.active().is_ok_and(|t| t == p.target)
    }
    fn receipt(&self, p: &packet::Packet) -> Value {
        json!({"format":"aaos.receipt/1","operation_id":self.op,"target":p.target,"receipt_id":self.receipt,
            "request_sha256":self.wire_sha,"state":"inbox","desktop":null,"received_at":self.stamp})
    }
    fn approve(&self, tx: &Transaction, p: &packet::Packet) -> Result<Value> {
        let sources = if let Some(saved) = &self.admitted {
            let existing: Vec<Value> = serde_json::from_str(saved).map_err(|_| DAMAGED)?;
            if existing.len() != p.items.len() {
                return Err(DAMAGED);
            }
            for (i, s) in p.items.iter().zip(&existing) {
                let id = s["source_id"].as_str().ok_or(DAMAGED)?;
                let exists: bool = tx.query_row(
                    "SELECT EXISTS(SELECT 1 FROM sources WHERE source_id=?1 AND sha256=?2)",
                    params![id, i.sha256],
                    |r| r.get(0),
                )?;
                if !exists
                    || *s != json!({"source_id":id,"source_revision":i.sha256,"kind":i.kind})
                    || archeaxis_store_sqlite::raw_objects::read_bounded(tx, &i.sha256, i.size)
                        .map_err(|_| DAMAGED)?
                        != packet::bytes(i).map_err(|_| DAMAGED)?
                {
                    return Err(DAMAGED);
                }
            }
            existing
        } else {
            let mut list = vec![];
            for item in &p.items {
                let origin = source::OriginInfo {
                    kind: "import",
                    origin_ref: &self.op,
                    original_name: Some(&item.name),
                    received_at: None,
                };
                let bytes = packet::bytes(item).map_err(|_| DAMAGED)?;
                let (id, revision) =
                    match source::import_source_tx(tx, &bytes, &item.name, Some(origin))? {
                        ImportOutcome::Imported { source_id, sha256 }
                        | ImportOutcome::Duplicate { source_id, sha256 } => (source_id, sha256),
                    };
                if revision != item.sha256 {
                    return Err(DAMAGED);
                }
                list.push(json!({"source_id":id,"source_revision":revision,"kind":item.kind}));
            }
            if tx.execute(
                "UPDATE p0_material_inbox_v1 SET admitted=?1 WHERE op=?2 AND admitted IS NULL",
                params![
                    serde_json::to_string(&list).map_err(|_| UNAVAILABLE)?,
                    self.op
                ],
            )? != 1
            {
                return Err(CONFLICT);
            }
            list
        };
        Ok(json!({"format":"aaos.admitted/1","receipt":self.receipt(p),"sources":sources}))
    }
}

fn receive(tx: &Transaction, channel: &Channel, encoded: &str) -> Result<Value> {
    let active = channel.active()?;
    let raw = read_wire(encoded, packet::MAX_WIRE)?;
    let p = packet::decode(&raw).map_err(|_| INVALID)?;
    if p.target != active {
        return Err(EXPIRED);
    }
    if p.progress.is_some() {
        return Err(Error(StatusCode::UNPROCESSABLE_ENTITY, "progress"));
    }
    let digest = packet::fingerprint(&p).map_err(|_| INVALID)?;
    if let Some(previous) = Record::find(tx, &p.operation_id)? {
        let old = previous.packet()?;
        if !previous.current(channel, &old) || digest != previous.digest {
            return Err(CONFLICT);
        }
        // A retry returns the first byte-exact receipt even after a lost reply.
        return Ok(previous.receipt(&old));
    }
    let (count,used):(i64,i64)=tx.query_row(
        "SELECT COUNT(*),COALESCE(SUM(length(wire)),0) FROM p0_material_inbox_v1 WHERE generation=?1 AND admitted IS NULL",
        [&channel.scope.generation],|r|Ok((r.get(0)?,r.get(1)?)))?;
    if count >= 256 || used + raw.len() as i64 > INBOX_LIMIT {
        return Err(Error(StatusCode::INSUFFICIENT_STORAGE, "capacity"));
    }
    // The original envelope stays in this private local journal, not in the
    // searchable source store or a transferable JSONL archive.
    tx.execute(
        "INSERT INTO p0_material_inbox_v1(op,generation,receipt,received_at,digest,wire_sha,wire)
        VALUES(?1,?2,?3,strftime('%Y-%m-%dT%H:%M:%fZ','now'),?4,?5,?6)",
        params![
            p.operation_id,
            channel.scope.generation,
            random_id()?,
            digest,
            packet::hash(&raw),
            raw
        ],
    )?;
    let record = Record::find(tx, &p.operation_id)?.ok_or(DAMAGED)?;
    Ok(record.receipt(&record.packet()?))
}

fn reconcile(tx: &Transaction, channel: &Channel, encoded: &str) -> Result<Value> {
    let target = channel.active()?;
    let input: Reconciliation =
        serde_json::from_slice(&read_wire(encoded, 4096)?).map_err(|_| INVALID)?;
    if input.format != "aaos.reconcile-request/1" || !hex(&input.request_sha256, 64) {
        return Err(INVALID);
    }
    if input.original_workspace_id != target.workspace_id {
        return Err(EXPIRED);
    }
    let receipt = if let Some(record) = Record::find(tx, &input.operation_id)? {
        let p = record.packet()?;
        if p.target.workspace_id != target.workspace_id
            || p.target == target
            || record.wire_sha != input.request_sha256
        {
            return Err(CONFLICT);
        }
        record.receipt(&p)
    } else {
        Value::Null
    };
    Ok(
        json!({"format":"aaos.reconciliation/1","target":target,"operation_id":input.operation_id,
        "request_sha256":input.request_sha256,"state":if receipt.is_null(){"absent"}else{"present"},"receipt":receipt}),
    )
}

fn status(c: &Connection, channel: &Channel, before: Option<i64>) -> Result<Value> {
    if before.is_some_and(|i| !(1..=9_007_199_254_740_991).contains(&i)) {
        return Err(INVALID);
    }
    let mut entries = Vec::new();
    let mut unreadable = 0usize;
    let mut next = None;
    if channel.installed {
        let mut stmt = c.prepare(&format!("{RECORD} WHERE seq<?1 ORDER BY seq DESC LIMIT ?2"))?;
        let mut rows = stmt.query(params![before.unwrap_or(i64::MAX), (PAGE + 1) as i64])?;
        let mut last = None;
        while let Some(row) = rows.next()? {
            if entries.len() + unreadable == PAGE {
                next = last;
                break;
            }
            last = Some(row.get::<_, i64>(0)?);
            // Damage to one envelope must not prevent revocation or conceal
            // other pages. Never offer an approval button for an unverified row.
            let Ok(r) = Record::row(row) else {
                unreadable += 1;
                continue;
            };
            let Ok(p) = r.packet() else {
                unreadable += 1;
                continue;
            };
            if p.target.workspace_id != channel.scope.workspace_id {
                unreadable += 1;
                continue;
            }
            let items = p
                .items
                .iter()
                .map(|i| json!({"name":i.name,"size":i.size,"sha256":i.sha256,"kind":i.kind}))
                .collect::<Vec<_>>();
            entries.push(
                json!({"operation_id":r.op,"request_sha256":r.wire_sha,"received_at":r.stamp,
                 "active":r.current(channel,&p),"admitted":r.admitted.is_some(),"items":items}),
            );
        }
    }
    Ok(
        json!({"scope":channel.scope,"active":channel.ticket.is_some(),"revoked":channel.retired.is_some(),
        "entries":entries,"next_before":next,"unreadable":unreadable}),
    )
}

fn dispatch(c: &mut Connection, request: Request) -> Result<Value> {
    // One Store writer and one transaction for every scope check and mutation.
    // Launch actor, source admission, restore epoch and target are independent.
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let channel = Channel::read(&tx)?;
    let approving = matches!(&request, Request::Admit { .. });
    let (file, before) = match request {
        Request::Status { before } => (Value::Null, before),
        Request::Issue { scope } => {
            channel.matches(&scope)?;
            (channel.issue(&tx)?, None)
        }
        Request::Revoke { scope } => {
            channel.matches(&scope)?;
            (channel.revoke(&tx)?, None)
        }
        Request::Receive { scope, wire_base64 } => {
            channel.matches(&scope)?;
            (receive(&tx, &channel, &wire_base64)?, None)
        }
        Request::Reconcile { scope, wire_base64 } => {
            channel.matches(&scope)?;
            (reconcile(&tx, &channel, &wire_base64)?, None)
        }
        Request::Receipt {
            scope,
            operation_id,
            request_sha256,
        }
        | Request::Admit {
            scope,
            operation_id,
            request_sha256,
        } => {
            channel.matches(&scope)?;
            channel.active()?;
            let r = Record::find(&tx, &operation_id)?.ok_or(CONFLICT)?;
            if r.wire_sha != request_sha256 {
                return Err(CONFLICT);
            }
            let p = r.packet()?;
            if !r.current(&channel, &p) {
                return Err(EXPIRED);
            }
            let file = if approving {
                r.approve(&tx, &p)?
            } else {
                r.receipt(&p)
            };
            (file, None)
        }
    };
    let snapshot = status(&tx, &Channel::read(&tx)?, before)?;
    tx.commit()?;
    Ok(json!({"snapshot":snapshot,"file":file}))
}

pub(crate) async fn handle(
    State(state): State<AppState>,
    headers: HeaderMap,
    input: std::result::Result<Json<Request>, JsonRejection>,
) -> Response {
    // Production launch sets this claim. Do not use the legacy missing-actor default.
    let mut actor = headers.get_all("x-archeaxis-actor").iter();
    if actor.next().is_none_or(|v| v != "human") || actor.next().is_some() {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Json(request) = match input {
        Ok(value) => value,
        Err(rejection) => {
            return (rejection.status(), Json(json!({"error":"request"}))).into_response();
        }
    };
    with_store(state, move |conn| match dispatch(conn, request) {
        Ok(reply) => Json(reply).into_response(),
        Err(Error(status, code)) => (status, Json(json!({"error":code}))).into_response(),
    })
    .await
}

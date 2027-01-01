//! Human decisions scoped to one issue and one fixed document. Keep the immutable
//! journal in the existing workspace store. No action here rewrites source bytes.
use crate::{AppState, request_actor, verify_anchor_location, with_store};
use archeaxis_domain::{document, ui_state};
use archeaxis_store_sqlite::raw_objects;
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::HashSet;

#[derive(Serialize, Deserialize, Clone, PartialEq)]
#[serde(deny_unknown_fields)]
pub(crate) struct Key {
    document_id: String,
    version: i64,
    issue_id: String,
}
#[derive(Serialize, Deserialize, Clone, PartialEq)]
#[serde(deny_unknown_fields)]
struct Pin {
    source_id: String,
    source_revision: String,
    anchor_id: String,
    quote: String,
    origin: String,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Decision {
    workspace_id: String,
    restore_epoch: String,
    expected_revision: i64,
    document_id: String,
    version: i64,
    issue_id: String,
    content_sha256: String,
    subject: String,
    unit: String,
    target: Pin,
    evidence: Vec<Pin>,
    action: String,
    #[serde(default)]
    note: String,
}
impl Decision {
    fn key(&self) -> Key {
        Key {
            document_id: self.document_id.clone(),
            version: self.version,
            issue_id: self.issue_id.clone(),
        }
    }
}
#[derive(Serialize, Deserialize)]
struct Entry {
    revision: i64,
    recorded_at: String,
    decision: Decision,
}
type ResultOf<T> = Result<T, &'static str>;
const STORAGE: &str = "review_storage_unavailable";
fn scope(conn: &Connection) -> ResultOf<(String, String)> {
    Ok((
        ui_state::workspace_id(conn).map_err(|_| STORAGE)?,
        ui_state::machine_execution_epoch(conn).map_err(|_| STORAGE)?,
    ))
}
fn prefix(key: &Key) -> ResultOf<String> {
    if key.version < 1
        || [&key.document_id, &key.issue_id].iter().any(|s| {
            s.is_empty()
                || s.len() > 160
                || !s
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"_-.".contains(&c))
        })
    {
        return Err("invalid_review_key");
    }
    let digest = Sha256::digest(serde_json::to_vec(key).map_err(|_| STORAGE)?);
    Ok(format!("material_review_v1:{digest:x}:"))
}
fn latest(conn: &Connection, key: &Key) -> ResultOf<Option<Entry>> {
    let p = prefix(key)?;
    let row: Option<String> = conn
        .query_row(
            "SELECT value FROM workspace_meta WHERE key>=?1 AND key<?2 ORDER BY key DESC LIMIT 1",
            params![p, format!("{p}~")],
            |r| r.get(0),
        )
        .optional()
        .map_err(|_| STORAGE)?;
    let entry: Option<Entry> = row
        .map(|r| serde_json::from_str(&r))
        .transpose()
        .map_err(|_| STORAGE)?;
    if entry
        .as_ref()
        .is_some_and(|e| e.decision.key() != *key || e.revision <= 0)
    {
        return Err(STORAGE);
    }
    Ok(entry)
}
fn locate(conn: &Connection, pin: &Pin) -> ResultOf<Value> {
    if pin.quote.trim().is_empty() || pin.quote.len() > 8192 {
        return Err("empty_or_long_quote");
    }
    let stored:Option<String>=conn.query_row("SELECT a.position FROM anchors a JOIN sources s ON a.source_id=s.source_id AND a.source_revision=s.sha256 WHERE a.anchor_id=?1 AND a.source_id=?2 AND a.source_revision=?3",params![pin.anchor_id,pin.source_id,pin.source_revision],|r|r.get(0)).optional().map_err(|_|STORAGE)?;
    let pos: Value =
        serde_json::from_str(&stored.ok_or("anchor_not_bound")?).map_err(|_| "invalid_locator")?;
    let digest = format!("{:x}", Sha256::digest(pin.quote.as_bytes()));
    if pos["location_status"] != "located"
        || pos["checksum"] != digest
        || verify_anchor_location(conn, &pin.source_id, &pin.source_revision, &pos, &digest)
            != Some(true)
    {
        return Err("quote_not_located");
    }
    let position = crate::reading_place::locator(&pos).ok_or("invalid_locator")?;
    Ok(
        json!({"source_id":pin.source_id,"source_revision":pin.source_revision,
        "anchor_id":pin.anchor_id,"position":position,"quote":pin.quote}),
    )
}
fn normalized(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}
// A declared publication domain is an attestation, not an inferred web fact.
// Reject duplicate sites, mirrored excerpts and evidence with no fixed provenance.
fn site(pin: &Pin) -> ResultOf<String> {
    let name = pin.origin.to_ascii_lowercase();
    let labels: Vec<_> = name.split('.').collect();
    if labels.len() < 2
        || name.len() > 253
        || labels.iter().any(|x| {
            x.is_empty()
                || x.len() > 63
                || x.starts_with('-')
                || x.ends_with('-')
                || !x.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
    {
        return Err("invalid_origin");
    }
    let count = if labels.len() >= 3
        && labels.last().unwrap().len() == 2
        && matches!(
            labels[labels.len() - 2],
            "ac" | "gov" | "org" | "edu" | "co" | "com" | "net"
        ) {
        3
    } else {
        2
    };
    Ok(labels[labels.len() - count..].join("."))
}
// Allow ordinary Chinese prose around a unit ("单位为克", "10米长").
// Reject common attached metric prefixes, not all adjacent Han characters.
fn prefixed_unit(left: &str, unit: &str) -> bool {
    let prefix = left.trim_end();
    prefix.ends_with("平方")
        || prefix.ends_with("立方")
        || (unit.starts_with([
            '克', '米', '升', '秒', '帕', '瓦', '伏', '安', '牛', '焦', '赫', '欧',
        ]) && left.ends_with(['公', '千', '百', '分', '厘', '毫', '微', '纳', '皮', '兆']))
}

// Numeric quantities can precede units (1000克). A trailing digit can
// be an exponent (m2), and must not match the unqualified unit.
fn contains_unit(quote: &str, unit: &str) -> bool {
    let unit = unit.trim();
    // Whitespace can separate the terms of a compound unit (cm / s).
    // Do not trim around prefixes: "10 cm measured" has two word boundaries.
    let prefix_or_suffix = |c: char| c.is_ascii_alphabetic() || matches!(c, 'µ' | 'μ');
    let compound = |c: char| "/／∕⁄·⋅×*^⁻⁺每⁰¹²³⁴⁵⁶⁷⁸⁹".contains(c);
    unit.is_empty()
        || quote.match_indices(unit).any(|(i, _)| {
            let left = &quote[..i];
            let right = &quote[i + unit.len()..];
            !left.ends_with(prefix_or_suffix)
                && !prefixed_unit(left, unit)
                && !right.starts_with(prefix_or_suffix)
                && !right.starts_with(|c: char| c.is_ascii_digit() || ('０'..='９').contains(&c))
                && !left.trim_end().ends_with(compound)
                && !right.trim_start().starts_with(compound)
        })
}

fn verify(conn: &Connection, d: &Decision) -> ResultOf<Vec<Value>> {
    let doc = document::read_verified(conn, &d.document_id, Some(d.version))
        .map_err(|_| "document_unavailable")?;
    if doc["content_sha256"] != d.content_sha256
        || doc["source_id"] != d.target.source_id
        || doc["source_revision"] != d.target.source_revision
    {
        return Err("target_not_bound");
    }
    if d.subject.trim().chars().count() < 2
        || d.subject.len() > 256
        || d.unit.len() > 64
        || d.note.len() > 4096
        || d.evidence.len() > 8
        || normalized(&d.subject).is_empty()
    {
        return Err("invalid_issue");
    }
    let mut sites = HashSet::new();
    let mut hashes = HashSet::new();
    let mut excerpts = HashSet::new();
    let mut positions = Vec::new();
    for (i, p) in std::iter::once(&d.target).chain(&d.evidence).enumerate() {
        let pos = locate(conn, p)?;
        if !sites.insert(site(p)?)
            || !hashes.insert(&p.source_revision)
            || !excerpts.insert(normalized(&p.quote))
        {
            return Err("duplicate_origin_or_excerpt");
        }
        if !p.quote.contains(d.subject.trim()) || !contains_unit(&p.quote, &d.unit) {
            return Err("unrelated_evidence");
        }
        if i > 0 {
            let bytes = raw_objects::read_bounded(conn, &p.source_revision, 4 * 1024 * 1024)
                .map_err(|_| "origin_unavailable")?;
            let text = std::str::from_utf8(&bytes).map_err(|_| "origin_unavailable")?;
            let prefix = format!("https://{}/", p.origin.to_ascii_lowercase());
            if !text
                .split_whitespace()
                .any(|word| word.to_ascii_lowercase().starts_with(&prefix))
            {
                return Err("origin_not_in_snapshot");
            }
        }
        positions.push(pos);
    }
    Ok(positions)
}
fn projection(conn: &Connection, entry: &Entry, scope: &(String, String)) -> ResultOf<Value> {
    let d = &entry.decision;
    let current = d.workspace_id == scope.0 && d.restore_epoch == scope.1;
    let verified = verify(conn, d);
    let valid = current && verified.is_ok();
    let checked = valid && matches!(d.action.as_str(), "checked" | "confirmed" | "revised");
    let confirmed = checked && d.action == "confirmed" && d.evidence.len() >= 2;
    let reason = if !current {
        Some("restore_epoch_changed")
    } else {
        verified.as_ref().err().copied()
    };
    Ok(
        json!({"record":entry,"workspace_id":scope.0,"restore_epoch":scope.1,"revision":entry.revision,
 "status":if valid{d.action.as_str()}else{"needs_review"},"reason":reason,
 "locations":verified.unwrap_or_default(),"human_checked":checked,"confirmed_for_course":confirmed}),
    )
}
fn apply(conn: &mut Connection, key: Key, write: Option<Decision>) -> ResultOf<Value> {
    let tx = conn.transaction().map_err(|_| STORAGE)?;
    let owner = scope(&tx)?;
    let old = latest(&tx, &key)?;
    let rev = old.as_ref().map_or(0, |e| e.revision);
    let value = if let Some(d) = write {
        if d.workspace_id != owner.0 || d.restore_epoch != owner.1 || d.expected_revision != rev {
            return Err("review_conflict");
        }
        if let Some(prev) = &old {
            let prior = &prev.decision;
            if prior.target != d.target
                || prior.subject != d.subject
                || prior.unit != d.unit
                || prior.content_sha256 != d.content_sha256
            {
                return Err("issue_identity_changed");
            }
        }
        match d.action.as_str() {
            "pending" => {}
            "checked" if rev > 0 && !d.evidence.is_empty() => {}
            "confirmed" | "revised" => {
                if d.evidence.len() < 2 {
                    return Err("insufficient_evidence");
                }
                let prev = &old.as_ref().ok_or("human_check_required")?.decision;
                if prev.action != "checked"
                    || prev.restore_epoch != owner.1
                    || prev.workspace_id != owner.0
                    || prev.evidence != d.evidence
                {
                    return Err("human_check_required");
                }
                if d.action == "revised" && d.note.trim().is_empty() {
                    return Err("revision_note_required");
                }
            }
            _ => return Err("invalid_review_transition"),
        }
        verify(&tx, &d)?;
        let next = rev.checked_add(1).ok_or(STORAGE)?;
        let entry = Entry {
            revision: next,
            recorded_at: tx
                .query_row("SELECT datetime('now')", [], |r| r.get(0))
                .map_err(|_| STORAGE)?,
            decision: d,
        };
        tx.execute(
            "INSERT INTO workspace_meta(key,value) VALUES(?1,?2)",
            params![
                format!("{}{:020}", prefix(&key)?, next),
                serde_json::to_string(&entry).map_err(|_| STORAGE)?
            ],
        )
        .map_err(|_| STORAGE)?;
        projection(&tx, &entry, &owner)?
    } else if let Some(entry) = old {
        projection(&tx, &entry, &owner)?
    } else {
        json!({"workspace_id":owner.0,"restore_epoch":owner.1,"record":null,"revision":0,"status":"unreviewed","locations":[],"human_checked":false,"confirmed_for_course":false})
    };
    tx.commit().map_err(|_| STORAGE)?;
    Ok(value)
}
pub(crate) fn confirmed(conn: &mut Connection, source: &Value, id: &str, revision: i64) -> bool {
    let key = Key {
        document_id: source["document_id"].as_str().unwrap_or_default().into(),
        version: source["version"].as_i64().unwrap_or_default(),
        issue_id: id.into(),
    };
    apply(conn, key, None).is_ok_and(|v| {
        v["confirmed_for_course"] == true
            && v["revision"] == revision
            && v["record"]["decision"]["content_sha256"] == source["content_sha256"]
    })
}
async fn handle(state: AppState, h: HeaderMap, key: Key, write: Option<Decision>) -> Response {
    if request_actor(&h) != Ok("human") {
        return StatusCode::FORBIDDEN.into_response();
    }
    with_store(state, move |conn| match apply(conn, key, write) {
        Ok(v) => Json(v).into_response(),
        Err(e) => (
            match e {
                STORAGE => StatusCode::SERVICE_UNAVAILABLE,
                "review_conflict" => StatusCode::CONFLICT,
                _ => StatusCode::UNPROCESSABLE_ENTITY,
            },
            Json(json!({"error":e})),
        )
            .into_response(),
    })
    .await
}
pub(crate) async fn read(
    State(state): State<AppState>,
    h: HeaderMap,
    Json(key): Json<Key>,
) -> Response {
    handle(state, h, key, None).await
}
pub(crate) async fn record(
    State(state): State<AppState>,
    h: HeaderMap,
    Json(d): Json<Decision>,
) -> Response {
    handle(state, h, d.key(), Some(d)).await
}

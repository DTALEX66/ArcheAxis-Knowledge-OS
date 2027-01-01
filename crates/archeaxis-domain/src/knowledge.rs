//! Knowledge state machine: candidate -> accepted|rejected|deprecated
//! with immutable receipts. Candidates never auto-promote to verified.
use archeaxis_contracts::KNOWLEDGE_TYPES;
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// Governance metadata owned by the canonical Rust writer.  The legacy
/// knowledge row remains the identity/status record; this sidecar stores the
/// V3 fields that cannot be inferred safely from that row.
#[derive(Clone, Debug)]
pub struct KnowledgeV3Metadata {
    pub source_type: String,
    pub owner: String,
    pub support_level: String,
    pub confidence: Option<f64>,
    pub risk_level: String,
    pub valid_from: Option<String>,
    pub valid_to: Option<String>,
    pub external_evidence: Vec<String>,
    pub requires_human_review: bool,
}

const V3_SOURCE_TYPES: &[&str] = &[
    "personal_experience",
    "personal_note",
    "personal_definition",
    "project_observation",
    "external_document",
    "authoritative_reference",
    "derived_inference",
    "machine_candidate",
    "imported_legacy",
    "research_result",
];
const V3_OWNERS: &[&str] = &["human", "machine", "system"];
const V3_SUPPORT_LEVELS: &[&str] = &["none", "weak", "moderate", "strong", "authoritative"];
const V3_RISK_LEVELS: &[&str] = &["low", "medium", "high", "critical"];

fn v3_error(message: impl Into<String>) -> rusqlite::Error {
    rusqlite::Error::InvalidParameterName(message.into())
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct KnowledgeResearchOrigin {
    pub document_id: String,
    pub version: i64,
    pub content_sha256: String,
    pub conclusion_id: String,
}

fn research_origin_key(knowledge_id: &str) -> String {
    format!("knowledge_research_origin_v1/{knowledge_id}")
}

fn research_origin(
    conn: &Connection,
    knowledge_id: &str,
) -> rusqlite::Result<Option<KnowledgeResearchOrigin>> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value FROM workspace_meta WHERE key=?1",
            [research_origin_key(knowledge_id)],
            |row| row.get(0),
        )
        .optional()?;
    raw.map(|value| {
        serde_json::from_str(&value).map_err(|_| v3_error("invalid stored research origin"))
    })
    .transpose()
}

pub fn read_verified_research_origin(
    conn: &Connection,
    knowledge_id: &str,
    anchor_id: Option<&str>,
) -> rusqlite::Result<Option<KnowledgeResearchOrigin>> {
    let Some(origin) = research_origin(conn, knowledge_id)? else {
        return Ok(None);
    };
    let id = anchor_id.ok_or_else(|| v3_error("research candidate anchor is missing"))?;
    let (source_id, raw_sha256, _) = crate::anchor::get_anchor(conn, id)?
        .ok_or_else(|| v3_error("research candidate anchor is unavailable"))?;
    // Historical links must still resolve even if an old record was only a question.
    verify_research_origin(conn, &origin, &source_id, &raw_sha256, None)?;
    Ok(Some(origin))
}

// This is a structural check only. It cannot establish the truth of a claim.
fn research_statement(text: &str, question: &str) -> bool {
    fn words(text: &str) -> String {
        text.chars()
            .filter(|c| !c.is_whitespace() && !matches!(*c, '\u{200b}' | '\u{feff}'))
            .collect::<String>()
            .trim_end_matches(['?', '？', '。', '.', '!', '！'])
            .to_lowercase()
    }
    let candidate = words(text);
    candidate.chars().any(char::is_alphanumeric)
        && candidate != words(question)
        && (!text.trim_end().ends_with(['?', '？'])
            || text.contains(['。', '!', '！'])
            || text.contains(". "))
}

#[cfg(test)]
mod research_claim_tests {
    use super::research_statement;

    #[test]
    fn drafts_and_title_echoes_are_not_claims() {
        for value in ["", " \u{200b}", "?", "压力如何", "压力 如何？", "多少？"] {
            assert!(!research_statement(value, "压力如何？"));
        }
        assert!(research_statement("压力为 10 kPa。", "压力如何？"));
        assert!(research_statement("值为 10。原因呢？", "压力如何？"));
    }
}

fn verify_research_origin(
    conn: &Connection,
    origin: &KnowledgeResearchOrigin,
    source_id: &str,
    raw_sha256: &str,
    proposed_body: Option<&str>,
) -> rusqlite::Result<()> {
    let snapshot = crate::document::read_verified(conn, &origin.document_id, Some(origin.version))
        .map_err(|error| v3_error(format!("fixed research snapshot unavailable: {error:?}")))?;
    if snapshot["content_sha256"].as_str() != Some(&origin.content_sha256) {
        return Err(v3_error("fixed research snapshot digest does not match"));
    }
    let research: crate::research::Research =
        serde_json::from_value(snapshot["editor_json"]["attrs"]["archeaxis_research"].clone())
            .map_err(|_| v3_error("fixed document does not contain structured research"))?;
    if research.schema != crate::research::SCHEMA {
        return Err(v3_error("fixed research schema is unsupported"));
    }
    let mut matched = research
        .conclusions
        .iter()
        .filter(|item| item.id == origin.conclusion_id);
    let conclusion = matched
        .next()
        .filter(|_| matched.next().is_none())
        .ok_or_else(|| v3_error("fixed research conclusion is unavailable"))?;
    if let Some(body) = proposed_body {
        if !research_statement(&conclusion.text, &research.question)
            || !research_statement(body, &research.question)
        {
            return Err(v3_error(
                "research extraction needs a substantive conclusion and candidate, not the question",
            ));
        }
    }
    let selected = crate::object_reference::Reference::Source {
        source_id: source_id.to_owned(),
        sha256: raw_sha256.to_owned(),
    };
    if !conclusion
        .sources
        .iter()
        .chain(&conclusion.basis)
        .any(|reference| reference == &selected)
        || !research
            .materials
            .iter()
            .any(|material| material.reference == selected)
    {
        return Err(v3_error(
            "selected source is not a fixed material for this research conclusion",
        ));
    }
    Ok(())
}

/// Re-check a historical research candidate before accepting, revising or consuming it.
/// Ordinary notes and legacy knowledge with no research binding are unaffected.
pub fn check_research_claim(
    conn: &Connection,
    knowledge_id: &str,
    body: &str,
    anchor_id: Option<&str>,
) -> rusqlite::Result<()> {
    let Some(origin) = research_origin(conn, knowledge_id)? else {
        let research: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM knowledge_v3_metadata
             WHERE knowledge_id=?1 AND source_type='research_result')",
            [knowledge_id],
            |r| r.get(0),
        )?;
        return if research {
            Err(v3_error("research result requires a fixed conclusion"))
        } else {
            Ok(())
        };
    };
    let id = anchor_id.ok_or_else(|| v3_error("research candidate anchor is missing"))?;
    let (source, sha, _) = crate::anchor::get_anchor(conn, id)?
        .ok_or_else(|| v3_error("research candidate anchor is unavailable"))?;
    verify_research_origin(conn, &origin, &source, &sha, Some(body))
}

fn validate_v3(status: &str, metadata: &KnowledgeV3Metadata) -> rusqlite::Result<()> {
    if !V3_SOURCE_TYPES.contains(&metadata.source_type.as_str()) {
        return Err(v3_error(format!(
            "unknown V3 source_type: {}",
            metadata.source_type
        )));
    }
    if !V3_OWNERS.contains(&metadata.owner.as_str()) {
        return Err(v3_error(format!("unknown V3 owner: {}", metadata.owner)));
    }
    if !V3_SUPPORT_LEVELS.contains(&metadata.support_level.as_str()) {
        return Err(v3_error(format!(
            "unknown V3 support_level: {}",
            metadata.support_level
        )));
    }
    if !V3_RISK_LEVELS.contains(&metadata.risk_level.as_str()) {
        return Err(v3_error(format!(
            "unknown V3 risk_level: {}",
            metadata.risk_level
        )));
    }
    if let Some(confidence) = metadata.confidence {
        if !(0.0..=1.0).contains(&confidence) {
            return Err(v3_error("V3 confidence must be between 0 and 1"));
        }
    }
    if let (Some(valid_from), Some(valid_to)) = (&metadata.valid_from, &metadata.valid_to) {
        if valid_to < valid_from {
            return Err(v3_error("V3 valid_to must not precede valid_from"));
        }
    }
    if metadata.owner == "machine" && metadata.source_type != "machine_candidate" {
        return Err(v3_error(
            "machine V3 owner must use source_type=machine_candidate",
        ));
    }
    if metadata.source_type == "machine_candidate"
        && !matches!(status, "candidate" | "rejected" | "deprecated")
    {
        return Err(v3_error(
            "machine_candidate cannot be accepted or verified automatically",
        ));
    }
    if status == "verified" && (metadata.support_level == "none" || metadata.requires_human_review)
    {
        return Err(v3_error(
            "verified V3 knowledge requires support and completed human review",
        ));
    }
    Ok(())
}

fn receipt_hash(kind: &str, body: &str, status: &str, anchor_id: Option<&str>) -> String {
    let mut h = Sha256::new();
    let seed = format!("{kind}|{body}|{status}|{}", anchor_id.unwrap_or(""));
    h.update(seed.as_bytes());
    hex::encode(h.finalize())
}

/// Insert a knowledge row. `status` must be a valid transition start;
/// machine/AI content defaults to "candidate" (never verified automatically).
pub fn create_knowledge(
    conn: &mut Connection,
    knowledge_type: &str,
    body: &str,
    status: &str,
    evidence_status: Option<&str>,
    anchor_id: Option<&str>,
    created_by: &str,
) -> rusqlite::Result<String> {
    create_knowledge_v3(
        conn,
        knowledge_type,
        body,
        status,
        evidence_status,
        anchor_id,
        created_by,
        None,
    )
}

/// Insert a knowledge row and, when supplied, its V3 governance metadata in a
/// single transaction.  This keeps the legacy route compatible while giving
/// new callers one canonical write path for temporal/support/risk fields.
pub fn create_knowledge_v3(
    conn: &mut Connection,
    knowledge_type: &str,
    body: &str,
    status: &str,
    evidence_status: Option<&str>,
    anchor_id: Option<&str>,
    created_by: &str,
    metadata: Option<&KnowledgeV3Metadata>,
) -> rusqlite::Result<String> {
    create_knowledge_v3_scoped(
        conn,
        knowledge_type,
        body,
        status,
        evidence_status,
        anchor_id,
        created_by,
        metadata,
        None,
    )
}

/// Independent human correction candidates may have identical text. Bind their
/// identity to the original Core answer without changing the human author.
pub fn create_machine_correction_candidate(
    conn: &mut Connection,
    body: &str,
    answer_id: &str,
) -> rusqlite::Result<String> {
    if answer_id.trim().is_empty() {
        return Err(v3_error(
            "a correction candidate requires an answer identity",
        ));
    }
    create_knowledge_v3_scoped(
        conn,
        "OBSERVATION",
        body,
        "candidate",
        Some("UNSOURCED"),
        None,
        "human",
        None,
        Some(answer_id),
    )
}

#[allow(clippy::too_many_arguments)]
fn create_knowledge_v3_scoped(
    conn: &mut Connection,
    knowledge_type: &str,
    body: &str,
    status: &str,
    evidence_status: Option<&str>,
    anchor_id: Option<&str>,
    created_by: &str,
    metadata: Option<&KnowledgeV3Metadata>,
    correction_answer_id: Option<&str>,
) -> rusqlite::Result<String> {
    if !KNOWLEDGE_TYPES.contains(&knowledge_type) {
        return Err(v3_error(format!(
            "unknown knowledge_type: {knowledge_type}"
        )));
    }
    if let Some(metadata) = metadata {
        validate_v3(status, metadata)?;
        if metadata.source_type == "research_result" {
            return Err(v3_error(
                "use a fixed research conclusion for research results",
            ));
        }
    }
    let mut h = Sha256::new();
    h.update(format!("{knowledge_type}|{body}|{created_by}").as_bytes());
    if let Some(answer_id) = correction_answer_id {
        h.update(b"\0machine-correction\0");
        h.update(answer_id.as_bytes());
    }
    let knowledge_id = format!("k_{}", &hex::encode(h.finalize())[..24]);
    let r = receipt_hash(knowledge_type, body, status, anchor_id);
    // A savepoint also composes with a caller's atomic correction/receipt write.
    let tx = conn.savepoint()?;
    tx.execute(
        "INSERT INTO knowledge(knowledge_id, knowledge_type, body, status, evidence_status, anchor_id, created_by, receipt_hash)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
        rusqlite::params![knowledge_id, knowledge_type, body, status, evidence_status, anchor_id, created_by, r],
    )?;
    if let Some(metadata) = metadata {
        let evidence = serde_json::to_string(&metadata.external_evidence)
            .map_err(|error| v3_error(format!("invalid V3 external_evidence: {error}")))?;
        tx.execute(
            "INSERT INTO knowledge_v3_metadata(
                knowledge_id, source_type, owner, support_level, confidence, risk_level,
                valid_from, valid_to, external_evidence, requires_human_review
             ) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
            rusqlite::params![
                knowledge_id,
                &metadata.source_type,
                &metadata.owner,
                &metadata.support_level,
                metadata.confidence,
                &metadata.risk_level,
                metadata.valid_from.as_deref(),
                metadata.valid_to.as_deref(),
                &evidence,
                metadata.requires_human_review,
            ],
        )?;
    }
    tx.commit()?;
    Ok(knowledge_id)
}

/// Create a human-reviewed Candidate and a transform-text anchor atomically.
/// The job, source and transform identities are checked in the same write
/// transaction that persists the anchor and Knowledge row.
#[allow(clippy::too_many_arguments)]
pub fn create_knowledge_v3_from_transform(
    conn: &mut Connection,
    knowledge_type: &str,
    body: &str,
    created_by: &str,
    source_id: &str,
    job_id: &str,
    transform_id: i64,
    selection_start_utf16: usize,
    selection_end_utf16: usize,
    quote: &str,
    metadata: &KnowledgeV3Metadata,
) -> rusqlite::Result<(String, String, String)> {
    let (knowledge_id, anchor_id, raw_sha256, _) = create_transform_candidate(
        conn,
        knowledge_type,
        body,
        created_by,
        source_id,
        job_id,
        transform_id,
        selection_start_utf16,
        selection_end_utf16,
        quote,
        metadata,
        None,
    )?;
    Ok((knowledge_id, anchor_id, raw_sha256))
}

#[allow(clippy::too_many_arguments)]
pub fn create_transform_candidate(
    conn: &mut Connection,
    knowledge_type: &str,
    body: &str,
    created_by: &str,
    source_id: &str,
    job_id: &str,
    transform_id: i64,
    selection_start_utf16: usize,
    selection_end_utf16: usize,
    quote: &str,
    metadata: &KnowledgeV3Metadata,
    origin: Option<&KnowledgeResearchOrigin>,
) -> rusqlite::Result<(String, String, String, String)> {
    if !KNOWLEDGE_TYPES.contains(&knowledge_type) {
        return Err(v3_error(format!(
            "unknown knowledge_type: {knowledge_type}"
        )));
    }
    validate_v3("candidate", metadata)?;
    if (metadata.source_type == "research_result") != origin.is_some() {
        return Err(v3_error(
            "research candidate and origin must be supplied together",
        ));
    }
    if metadata.owner != "human" || !metadata.requires_human_review {
        return Err(v3_error(
            "source-bound Candidates must remain human-owned and require human review",
        ));
    }
    if selection_start_utf16 >= selection_end_utf16 || quote.is_empty() {
        return Err(v3_error(
            "selection must contain a non-empty quote and increasing UTF-16 offsets",
        ));
    }

    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let source: Option<(String, String)> = tx
        .query_row(
            "SELECT s.sha256, t.text
         FROM jobs j JOIN sources s ON s.source_id=j.input_ref
         JOIN transforms t ON t.transform_id=j.transform_id AND t.source_id=s.source_id
         WHERE j.job_id=?1 AND j.input_ref=?2 AND j.transform_id=?3 AND j.state='succeeded'",
            rusqlite::params![job_id, source_id, transform_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let (raw_sha256, transform_text) = source.ok_or_else(|| {
        v3_error("source/job/transform identity is not a succeeded Core text transform")
    })?;
    let start_byte = utf16_offset_to_byte(&transform_text, selection_start_utf16)
        .ok_or_else(|| v3_error("selection start is not a valid UTF-16 boundary"))?;
    let end_byte = utf16_offset_to_byte(&transform_text, selection_end_utf16)
        .ok_or_else(|| v3_error("selection end is not a valid UTF-16 boundary"))?;
    if transform_text.get(start_byte..end_byte) != Some(quote) {
        return Err(v3_error(
            "selected quote does not match the persisted transform at the supplied offsets",
        ));
    }

    let position = serde_json::json!({
        "schema": "archeaxis.transform-text-selection/v1",
        "job_id": job_id,
        "transform_id": transform_id,
        "selection_start_utf16": selection_start_utf16,
        "selection_end_utf16": selection_end_utf16,
        "quote": quote,
    })
    .to_string();
    let mut h = Sha256::new();
    if let Some(origin) = origin {
        verify_research_origin(&tx, origin, source_id, &raw_sha256, Some(body))?;
        h.update(b"archeaxis.research-transform-candidate/v1\0");
        h.update(
            serde_json::to_vec(&(
                knowledge_type,
                body,
                created_by,
                source_id,
                &raw_sha256,
                &position,
                origin,
            ))
            .map_err(|_| v3_error("invalid research candidate identity"))?,
        );
    } else {
        h.update(format!("{knowledge_type}|{body}|{created_by}").as_bytes());
    }
    let knowledge_id = format!("k_{}", &hex::encode(h.finalize())[..24]);
    if let Some(origin) = origin {
        let existing: Option<(String, String)> = tx.query_row(
            "SELECT anchor_id, CASE WHEN status='deprecated' AND EXISTS (
                 SELECT 1 FROM knowledge_supersedes WHERE old_knowledge_id=knowledge.knowledge_id
             ) THEN 'superseded' ELSE status END
             FROM knowledge WHERE knowledge_id=?1 AND knowledge_type=?2 AND body=?3 AND created_by=?4",
            rusqlite::params![knowledge_id, knowledge_type, body, created_by],
            |row| Ok((row.get(0)?, row.get(1)?)),
        ).optional()?;
        if let Some((anchor_id, status)) = existing {
            let expected = (source_id.to_owned(), raw_sha256.clone(), position.clone());
            if research_origin(&tx, &knowledge_id)?.as_ref() != Some(origin)
                || crate::anchor::get_anchor(&tx, &anchor_id)?.as_ref() != Some(&expected)
            {
                return Err(v3_error(
                    "stored research candidate binding differs from the original request",
                ));
            }
            return Ok((knowledge_id, anchor_id, raw_sha256, status));
        }
    }
    let anchor_id = crate::anchor::insert_anchor(&tx, source_id, &raw_sha256, &position)?;
    let receipt = receipt_hash(knowledge_type, body, "candidate", Some(&anchor_id));
    tx.execute(
        "INSERT INTO knowledge(knowledge_id, knowledge_type, body, status, evidence_status, anchor_id, created_by, receipt_hash)
         VALUES(?1,?2,?3,'candidate',NULL,?4,?5,?6)",
        rusqlite::params![knowledge_id, knowledge_type, body, anchor_id, created_by, receipt],
    )?;
    let evidence = serde_json::to_string(&metadata.external_evidence)
        .map_err(|error| v3_error(format!("invalid V3 external_evidence: {error}")))?;
    tx.execute(
        "INSERT INTO knowledge_v3_metadata(
            knowledge_id, source_type, owner, support_level, confidence, risk_level,
            valid_from, valid_to, external_evidence, requires_human_review
         ) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
        rusqlite::params![
            knowledge_id,
            &metadata.source_type,
            &metadata.owner,
            &metadata.support_level,
            metadata.confidence,
            &metadata.risk_level,
            metadata.valid_from.as_deref(),
            metadata.valid_to.as_deref(),
            evidence,
            metadata.requires_human_review,
        ],
    )?;
    if let Some(origin) = origin {
        let raw = serde_json::to_string(origin).map_err(|_| v3_error("invalid research origin"))?;
        tx.execute(
            "INSERT INTO workspace_meta(key,value) VALUES(?1,?2)",
            rusqlite::params![research_origin_key(&knowledge_id), raw],
        )?;
    }
    tx.commit()?;
    Ok((knowledge_id, anchor_id, raw_sha256, "candidate".to_owned()))
}

fn utf16_offset_to_byte(text: &str, offset: usize) -> Option<usize> {
    let mut utf16 = 0;
    for (byte, ch) in text.char_indices() {
        if utf16 == offset {
            return Some(byte);
        }
        utf16 += ch.len_utf16();
        if utf16 > offset {
            return None;
        }
    }
    (utf16 == offset).then_some(text.len())
}

/// Review action produces an immutable event and (for accept/reject/modify)
/// updates the knowledge status. `action` must be one of accepted|rejected|modified|deprecated.
/// C03: the status change and the review event are committed in ONE write
/// transaction - a failure rolls back both (no accepted-without-event).
pub fn review_version(conn: &Connection, knowledge_id: &str) -> rusqlite::Result<String> {
    let row: (String,String,String,i64,i64) = conn.query_row("SELECT body,status,receipt_hash,(SELECT COUNT(*) FROM review_events WHERE knowledge_id=k.knowledge_id),(SELECT COUNT(*) FROM knowledge_supersedes WHERE old_knowledge_id=k.knowledge_id OR new_knowledge_id=k.knowledge_id) FROM knowledge k WHERE knowledge_id=?1",[knowledge_id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?)))?;
    Ok(hex::encode(Sha256::digest(
        serde_json::to_vec(&row).unwrap(),
    )))
}

pub fn review(
    conn: &mut Connection,
    knowledge_id: &str,
    action: &str,
    reviewer: &str,
    note: Option<&str>,
    new_body: Option<&str>,
) -> rusqlite::Result<String> {
    review_checked(conn, knowledge_id, action, reviewer, note, new_body, None)
}

pub fn review_checked(
    conn: &mut Connection,
    knowledge_id: &str,
    action: &str,
    reviewer: &str,
    note: Option<&str>,
    new_body: Option<&str>,
    expected_version: Option<&str>,
) -> rusqlite::Result<String> {
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    if let Some(expected) = expected_version {
        let actual = review_version(&tx, knowledge_id)?;
        if expected != actual {
            return Err(rusqlite::Error::InvalidParameterName(format!(
                "review_version_conflict:{actual}"
            )));
        }
    }
    let row: Option<(String, String, String, Option<String>, String)> = tx
        .query_row(
            "SELECT knowledge_type, body, status, anchor_id, created_by FROM knowledge WHERE knowledge_id=?1",
            [knowledge_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )
        .optional()?;
    let (kind, old_body, _status, anchor_id, old_created_by) = match row {
        Some(x) => x,
        None => {
            return Err(rusqlite::Error::InvalidParameterName(
                "knowledge not found".into(),
            ));
        }
    };
    // REVISION-01: accepting, rejecting or deprecating never rewrites the
    // reviewed body; a corrected body must go through "modified", which
    // creates a new revision and a supersede relation instead.
    if action != "modified" && new_body.is_some() {
        return Err(rusqlite::Error::InvalidParameterName(
            "new_body requires the modified action; accept/reject/deprecate never overwrite the reviewed body".into(),
        ));
    }
    if matches!(action, "modified" | "accepted") {
        check_research_claim(
            &tx,
            knowledge_id,
            new_body.unwrap_or(&old_body),
            anchor_id.as_deref(),
        )?;
    }
    if action == "modified" {
        // A modification creates a NEW candidate row carrying the corrected
        // body inside the same transaction and records the event on the old
        // row; nothing is committed unless both succeed.
        let revised_body = new_body.unwrap_or(&old_body).to_string();
        let mut h = Sha256::new();
        if research_origin(&tx, knowledge_id)?.is_some() {
            h.update(b"archeaxis.research-candidate-revision/v1\0");
            h.update(
                serde_json::to_vec(&(knowledge_id, &revised_body, reviewer))
                    .map_err(|_| v3_error("invalid research candidate revision identity"))?,
            );
        } else {
            h.update(format!("{kind}|{revised_body}|{reviewer}").as_bytes());
        }
        let kid = format!("k_{}", &hex::encode(h.finalize())[..24]);
        tx.execute(
            "INSERT INTO knowledge(knowledge_id, knowledge_type, body, status, evidence_status, anchor_id, created_by, receipt_hash)
             VALUES(?1,?2,?3,'candidate',NULL,?4,?5,?6)",
            rusqlite::params![
                kid,
                kind,
                revised_body,
                anchor_id,
                old_created_by,
                receipt_hash(&kind, &revised_body, "candidate", anchor_id.as_deref()),
            ],
        )?;
        tx.execute(
            "INSERT INTO review_events(knowledge_id, action, reviewer, note) VALUES(?1,?2,?3,?4)",
            rusqlite::params![
                knowledge_id,
                "modified",
                reviewer,
                note.map(|n| format!("{n} (new candidate {kid})"))
            ],
        )?;
        tx.execute(
            "INSERT INTO knowledge_supersedes(old_knowledge_id, new_knowledge_id) VALUES(?1,?2)",
            rusqlite::params![knowledge_id, kid],
        )?;
        // Carry V3 governance forward with a corrected candidate. The
        // supersession relation still records the revision boundary; callers
        // may replace metadata only through a future explicit review contract.
        tx.execute(
            "INSERT INTO knowledge_v3_metadata(
                knowledge_id, source_type, owner, support_level, confidence, risk_level,
                valid_from, valid_to, external_evidence, requires_human_review
             )
             SELECT ?1, source_type, owner, support_level, confidence, risk_level,
                    valid_from, valid_to, external_evidence, requires_human_review
             FROM knowledge_v3_metadata WHERE knowledge_id=?2",
            rusqlite::params![kid, knowledge_id],
        )?;
        tx.execute(
            "INSERT INTO workspace_meta(key,value) SELECT ?1,value FROM workspace_meta WHERE key=?2",
            rusqlite::params![research_origin_key(&kid), research_origin_key(knowledge_id)],
        )?;
        tx.commit()?;
        return Ok(kid);
    }
    let new_status = match action {
        "accepted" => "accepted",
        "rejected" => "rejected",
        "deprecated" => "deprecated",
        _ => {
            return Err(rusqlite::Error::InvalidParameterName(
                "unknown action".into(),
            ));
        }
    };
    let r = receipt_hash(&kind, &old_body, new_status, anchor_id.as_deref());
    // REVISION-01: status changes touch only status and receipt; the reviewed
    // body bytes stay exactly as first stored.
    tx.execute(
        "UPDATE knowledge SET status=?1, receipt_hash=?2 WHERE knowledge_id=?3",
        rusqlite::params![new_status, r, knowledge_id],
    )?;
    tx.execute(
        "INSERT INTO review_events(knowledge_id, action, reviewer, note) VALUES(?1,?2,?3,?4)",
        rusqlite::params![knowledge_id, action, reviewer, note],
    )?;
    tx.commit()?;
    Ok(knowledge_id.to_string())
}

/// Count knowledge rows by status.
pub fn status_counts(conn: &Connection) -> rusqlite::Result<String> {
    let (c, a, r, d): (i64, i64, i64, i64) = conn.query_row(
        "SELECT
           (SELECT count(*) FROM knowledge WHERE status='candidate'),
           (SELECT count(*) FROM knowledge WHERE status='accepted'),
           (SELECT count(*) FROM knowledge WHERE status='rejected'),
           (SELECT count(*) FROM knowledge WHERE status='deprecated')",
        [],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )?;
    let mut s = String::from("{");
    let mut add = |key: &str, val: i64, last: bool| {
        s.push('"');
        s.push_str(key);
        s.push('"');
        s.push(':');
        s.push_str(&val.to_string());
        if !last {
            s.push(',');
        }
    };
    add("candidate", c, false);
    add("accepted", a, false);
    add("rejected", r, false);
    add("deprecated", d, true);
    s.push('}');
    Ok(s)
}

/// Separated qualification view for one knowledge identity.
///
/// The identity is immutable, so "the row exists" and "the row is still a current
/// basis" are different claims. Consumers must be able to report both without
/// substituting the successor or hiding the historical row.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Currentness {
    pub status: String,
    pub active: bool,
    /// `current`, `superseded` (a successor revision exists) or `not_current`
    /// (deprecated/rejected). Unknown ids yield `None` from [`currentness`].
    pub currentness: &'static str,
    pub superseded_by: Option<String>,
    pub successor_count: usize,
    pub valid_to: Option<String>,
}

/// Read the currentness view for a knowledge identity. `None` means the identity
/// does not exist; that is different from a row that exists but is not current.
pub fn currentness(conn: &Connection, knowledge_id: &str) -> rusqlite::Result<Option<Currentness>> {
    let Some(status) = knowledge_status(conn, knowledge_id)? else {
        return Ok(None);
    };
    let active = is_knowledge_active(conn, knowledge_id)?;
    let successors = knowledge_successors(conn, knowledge_id)?;
    let valid_to: Option<String> = conn
        .query_row(
            "SELECT valid_to FROM knowledge_v3_metadata WHERE knowledge_id=?1",
            [knowledge_id],
            |r| r.get::<_, Option<String>>(0),
        )
        .optional()?
        .flatten();
    let currentness = if !successors.is_empty() {
        "superseded"
    } else if active {
        "current"
    } else {
        "not_current"
    };
    Ok(Some(Currentness {
        status,
        active,
        currentness,
        superseded_by: successors.first().cloned(),
        successor_count: successors.len(),
        valid_to,
    }))
}

pub(crate) const ACTIVE_KNOWLEDGE_SQL: &str = "k.status IN ('candidate','accepted') AND NOT EXISTS
     (SELECT 1 FROM knowledge_supersedes s WHERE s.old_knowledge_id=k.knowledge_id)";

/// Qualification check used before a machine (or any consumer) reuses a
/// knowledge unit as current context (X09). A knowledge row is active only
/// while its latest status is candidate or accepted; deprecated/rejected rows
/// must not be served as current valid facts. Unknown ids report false.
pub fn is_knowledge_active(conn: &Connection, knowledge_id: &str) -> rusqlite::Result<bool> {
    conn.query_row(
        &format!(
            "SELECT EXISTS(SELECT 1 FROM knowledge k
                  WHERE k.knowledge_id=?1 AND {ACTIVE_KNOWLEDGE_SQL})"
        ),
        [knowledge_id],
        |row| row.get(0),
    )
}

/// Reverse lookup: knowledge rows bound to a source anchor (bidirectional
/// navigation from an original-source position back to derived content).
pub fn knowledge_ids_for_anchor(
    conn: &Connection,
    anchor_id: &str,
) -> rusqlite::Result<Vec<String>> {
    let mut stmt = conn
        .prepare("SELECT knowledge_id FROM knowledge WHERE anchor_id=?1 ORDER BY knowledge_id")?;
    let rows = stmt.query_map([anchor_id], |r| r.get(0))?;
    rows.collect()
}

/// Read the persisted status of a knowledge row (None when missing) so a
/// consumer can check qualification before reuse.
pub fn knowledge_status(conn: &Connection, knowledge_id: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT status FROM knowledge WHERE knowledge_id=?1",
        [knowledge_id],
        |r| r.get(0),
    )
    .optional()
}

/// Successor ids produced by modified reviews (revision chain forward).
pub fn knowledge_successors(
    conn: &Connection,
    knowledge_id: &str,
) -> rusqlite::Result<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT new_knowledge_id FROM knowledge_supersedes
         WHERE old_knowledge_id=?1 ORDER BY created_at, rowid",
    )?;
    let rows = stmt.query_map([knowledge_id], |r| r.get(0))?;
    rows.collect()
}

//! Native PDF page/global-line locators address canonical document_structure.
//! No worker_structure, pixel region, OCR result or rendering claim is invented.
use rusqlite::Connection;
use serde_json::Value;
use sha2::{Digest, Sha256};

fn verified_output(metadata: &str, content: &str, kind: &str) -> Option<bool> {
    let metadata: Value = serde_json::from_str(metadata).ok()?;
    Some(
        metadata["kind"] == kind
            && metadata["sha256"] == format!("{:x}", Sha256::digest(content.as_bytes()))
            && metadata["byte_length"].as_u64()? == content.len() as u64,
    )
}

pub(super) fn verify(
    conn: &Connection,
    source: &str,
    revision: &str,
    position: &Value,
    checksum: &str,
) -> Option<bool> {
    let job = position["job_id"].as_str()?;
    let attempt = i64::try_from(position["attempt"].as_u64()?).ok()?;
    let expected = position["result_sha256"].as_str()?;
    let path = position["path"].as_array()?;
    if path.len() != 2 || position["kind"] != "line" {
        return Some(false);
    }
    for (segment, prefix) in path.iter().zip(["page-", "line-"]) {
        let number = segment
            .as_str()?
            .strip_prefix(prefix)?
            .parse::<u64>()
            .ok()?;
        if number == 0 {
            return Some(false);
        }
    }
    let start = usize::try_from(position["char_start"].as_u64()?).ok()?;
    let end = usize::try_from(position["char_end"].as_u64()?).ok()?;
    if end <= start {
        return Some(false);
    }
    let (input, source_sha, kind, state, attempt_state, wire, latest, text_meta, text, structure_meta, structure):
        (String, String, String, String, String, String, i64, String, String, String, String) = conn.query_row(
        "SELECT j.input_ref,s.sha256,j.kind,j.state,a.state,a.request_json,
                (SELECT MAX(attempt) FROM job_attempts WHERE job_id=j.job_id),
                t.metadata_json,t.content,d.metadata_json,d.content
         FROM jobs j JOIN sources s ON s.source_id=j.input_ref
         JOIN job_attempts a ON a.job_id=j.job_id
         JOIN job_outputs t ON t.job_id=a.job_id AND t.attempt=a.attempt AND t.kind='text'
         JOIN job_outputs d ON d.job_id=a.job_id AND d.attempt=a.attempt AND d.kind='document_structure'
         WHERE j.job_id=?1 AND a.attempt=?2",
        rusqlite::params![job, attempt],
        |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?,r.get(5)?,
                r.get(6)?,r.get(7)?,r.get(8)?,r.get(9)?,r.get(10)?)),
    ).ok()?;
    if input != source
        || source_sha != revision
        || kind != "pdf"
        || state != "succeeded"
        || attempt_state != "succeeded"
        || latest != attempt
    {
        return Some(false);
    }
    let request: Value = serde_json::from_str(&wire).ok()?;
    let inputs = request["inputs"].as_array()?;
    if request["job_id"] != job
        || request["attempt"] != attempt
        || request["capability"] != "pdf.extract"
        || inputs.len() != 1
        || inputs[0]["sha256"] != revision
        || inputs[0]["media_type"] != "application/pdf"
        || verified_output(&text_meta, &text, "text") != Some(true)
        || verified_output(&structure_meta, &structure, "document_structure") != Some(true)
        || expected != format!("{:x}", Sha256::digest(structure.as_bytes()))
    {
        return Some(false);
    }
    let entries: Value = serde_json::from_str(&structure).ok()?;
    let matches: Vec<&Value> = entries
        .as_array()?
        .iter()
        .filter(|entry| entry["kind"] == "line" && entry["path"] == position["path"])
        .collect();
    if matches.len() != 1
        || matches[0]["char_start"] != position["char_start"]
        || matches[0]["char_end"] != position["char_end"]
    {
        return Some(false);
    }
    let excerpt: String = text.chars().skip(start).take(end - start).collect();
    Some(
        excerpt.chars().count() == end - start
            && crate::has_anchor_text(&excerpt)
            && format!("{:x}", Sha256::digest(excerpt.as_bytes())) == checksum,
    )
}

/// Full page inventory from the latest succeeded native PDFium projection
/// for this immutable original. No source_pages/OCR-child count, client claim
/// or historical engine is accepted. A newer incompatible receipt fails closed.
pub(super) fn page_count(conn: &Connection, source: &str, revision: &str) -> Option<u32> {
    let (job, attempt, wire, metadata, loss): (String, i64, String, String, String) =
        conn.query_row(
            "SELECT j.job_id,a.attempt,a.request_json,o.metadata_json,o.content
             FROM jobs j
             JOIN job_attempts a ON a.job_id=j.job_id
             JOIN job_outputs o ON o.job_id=a.job_id AND o.attempt=a.attempt AND o.kind='loss_report'
             WHERE j.job_id=(SELECT newest.job_id FROM jobs newest
                   WHERE newest.input_ref=?1 AND newest.kind='pdf' AND newest.state='succeeded'
                   ORDER BY newest.rowid DESC LIMIT 1)
               AND a.state='succeeded' AND a.attempt=(SELECT MAX(latest.attempt)
                   FROM job_attempts latest WHERE latest.job_id=j.job_id)",
            [source],
            |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?)),
        ).ok()?;
    let request: Value = serde_json::from_str(&wire).ok()?;
    let inputs = request["inputs"].as_array()?;
    if attempt < 1 || request["job_id"] != job || request["attempt"] != attempt
        || request["capability"] != "pdf.extract" || inputs.len() != 1
        || inputs[0]["sha256"] != revision || inputs[0]["media_type"] != "application/pdf"
        || verified_output(&metadata, &loss, "loss_report") != Some(true)
    {
        return None;
    }
    let receipt: Value = serde_json::from_str(&loss).ok()?;
    let params = &receipt["params"];
    if !archeaxis_application::attempts::pdfium_receipt_identity(
        receipt["engine"].as_str()?, receipt["engine_version"].as_str()?, params, Some(revision),
    ) {
        return None;
    }
    u32::try_from(params["pages"].as_u64()?).ok().filter(|n| *n > 0)
}

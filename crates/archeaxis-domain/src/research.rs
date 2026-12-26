//! Authored research structure and relations on immutable Document snapshots.
//! These fields record claims and provenance; they never assert truth or run search.
use crate::{
    document::Error,
    object_reference::{self, Reference},
};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;

pub const SCHEMA: &str = "archeaxis.research/v1";
pub const RELATION_SCHEMA: &str = "archeaxis.relations/v1";
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Research {
    pub schema: String,
    pub question: String,
    pub materials: Vec<Material>,
    pub hypotheses: Vec<Entry>,
    pub methods: Vec<Entry>,
    pub experiments: Vec<Entry>,
    pub counterevidence: Vec<Entry>,
    pub conclusions: Vec<Conclusion>,
    pub unresolved: Vec<Entry>,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Material {
    pub id: String,
    pub note: String,
    pub reference: Reference,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub citation: Option<Citation>,
}
/// A UTF-8 quote from the pinned original, a verified PDF line or an ODS cell value.
/// Saving an authored note does not rerun current location or read source bytes.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Citation {
    pub schema: String,
    pub anchor_id: String,
    pub source_sha256: String,
    pub anchor_position_sha256: String,
    pub quote: String,
    pub quote_sha256: String,
    pub read_snapshot_sha256: String,
}
fn digest(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}
fn citation(conn: &Connection, material: &Material, captured: &Citation) -> Result<(), Error> {
    let Reference::Source { source_id, sha256 } = &material.reference else {
        return Err(invalid(
            "research citation requires a pinned source reference",
        ));
    };
    if captured.schema != "archeaxis.research-citation/v1"
        || captured.quote.is_empty()
        || captured.quote.len() > 16_384
        || captured.source_sha256 != *sha256
        || captured.read_snapshot_sha256 != *sha256
        || captured.quote_sha256 != digest(captured.quote.as_bytes())
    {
        return Err(invalid("research citation snapshot identity mismatch"));
    }
    let (stored_source, revision, position) = crate::anchor::get_anchor(conn, &captured.anchor_id)?
        .ok_or(invalid("research citation anchor is missing"))?;
    let locator: Value = serde_json::from_str(&position)
        .map_err(|_| invalid("research citation anchor is invalid"))?;
    let selection_matches = match locator["type"].as_str() {
        Some("text") => quote_span(&locator, "start", "end", captured.quote.len()),
        Some("pdf_line") => quote_span(
            &locator,
            "char_start",
            "char_end",
            captured.quote.chars().count(),
        ),
        Some("format_location") if ods_cell_position(&locator) => {
            // ODT and ODP can also report odf_table_cell. Check the immutable
            // attempt that produced this anchor, never a newer conversion job.
            let request: Option<String> = conn
                .query_row(
                    "SELECT a.request_json FROM job_attempts a JOIN jobs j ON j.job_id=a.job_id
                     WHERE j.input_ref=?1 AND a.job_id=?2 AND a.attempt=?3 AND a.state='succeeded'",
                    rusqlite::params![
                        source_id,
                        locator["job_id"].as_str(),
                        locator["attempt"].as_i64()
                    ],
                    |row| row.get(0),
                )
                .optional()?;
            request
                .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
                .is_some_and(|wire| {
                    wire["capability"] == "text.extract"
                        && wire["inputs"][0]["media_type"]
                            == "application/vnd.oasis.opendocument.spreadsheet"
                        && wire["inputs"][0]["sha256"] == *sha256
                        && wire["job_id"] == locator["job_id"]
                        && wire["attempt"] == locator["attempt"]
                })
        }
        _ => false,
    };
    if stored_source != *source_id
        || revision != *sha256
        || captured.anchor_position_sha256 != digest(position.as_bytes())
        || locator["location_status"] != "located"
        || locator["checksum"] != captured.quote_sha256
        || !selection_matches
    {
        return Err(invalid(
            "research citation does not match captured Core anchor",
        ));
    }
    Ok(())
}

// A located format anchor binds the entire projected value by checksum.
// It has no byte offset in the original ZIP. The API verifies the unique
// native path and projected text before it marks the anchor located.
pub(crate) fn ods_cell_position(locator: &Value) -> bool {
    locator["type"] == "format_location"
        && locator["kind"] == "odf_table_cell"
        && locator["location_status"] == "located"
        && locator["job_id"].as_str().is_some_and(|id| !id.is_empty())
        && locator["attempt"].as_i64().is_some_and(|n| n > 0)
        && locator["path"]
            .as_str()
            .is_some_and(|path| !path.is_empty())
}

fn quote_span(locator: &Value, start: &str, end: &str, length: usize) -> bool {
    locator[end]
        .as_u64()
        .zip(locator[start].as_u64())
        .and_then(|(end, start)| end.checked_sub(start))
        == Some(length as u64)
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Entry {
    pub id: String,
    pub text: String,
    pub references: Vec<Reference>,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Conclusion {
    pub id: String,
    pub text: String,
    pub sources: Vec<Reference>,
    pub basis: Vec<Reference>,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Relations {
    pub schema: String,
    pub relations: Vec<Relation>,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Relation {
    pub id: String,
    pub kind: RelationKind,
    pub label: String,
    pub target: Reference,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "deserialize_relation_presentation"
    )]
    pub presentation: Option<RelationPresentation>,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RelationPresentation {
    Embed,
}
fn deserialize_relation_presentation<'de, D>(
    deserializer: D,
) -> Result<Option<RelationPresentation>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    // Missing is legacy ordinary-link metadata; explicit null is not an enum.
    RelationPresentation::deserialize(deserializer).map(Some)
}
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RelationKind {
    Related,
    Supports,
    Contradicts,
    DependsOn,
}
fn invalid(message: &'static str) -> Error {
    Error::Invalid(message)
}
fn id(s: &str, seen: &mut BTreeSet<String>) -> Result<(), Error> {
    if s.is_empty()
        || s.len() > 128
        || !s
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
        || !seen.insert(s.to_owned())
    {
        return Err(invalid(
            "research item IDs must be unique bounded ASCII tokens",
        ));
    }
    Ok(())
}
fn text(s: &str) -> Result<(), Error> {
    if s.len() > 16_384 {
        Err(invalid("research text exceeds UTF-8 byte limit"))
    } else {
        Ok(())
    }
}
fn references(conn: &Connection, refs: &[Reference], count: &mut usize) -> Result<(), Error> {
    *count += refs.len();
    if *count > 256 {
        return Err(invalid("research reference count exceeds limit"));
    }
    for reference in refs {
        object_reference::validate(conn, reference)?;
    }
    Ok(())
}
/// Share relation rules while keeping live writes distinct from historical
/// projections. Validate each target in order so the first error stays stable.
pub(crate) fn validate_relations_with(
    relations: &Relations,
    mut validate_target: impl FnMut(&Reference) -> Result<(), Error>,
) -> Result<(), Error> {
    if relations.schema != RELATION_SCHEMA || relations.relations.len() > 256 {
        return Err(invalid("relation schema or count is unsupported"));
    }
    let mut seen = BTreeSet::new();
    for relation in &relations.relations {
        id(&relation.id, &mut seen)?;
        if relation.label.len() > 1024 {
            return Err(invalid("relation label exceeds UTF-8 byte limit"));
        }
        validate_target(&relation.target)?;
    }
    Ok(())
}
pub fn validate_editor(conn: &Connection, editor: &Value) -> Result<(), Error> {
    if let Some(raw) = editor["attrs"].get("archeaxis_research") {
        let r: Research = serde_json::from_value(raw.clone())
            .map_err(|_| invalid("research metadata shape is invalid or unsupported"))?;
        if r.schema != SCHEMA {
            return Err(invalid("research schema is unsupported for new writes"));
        }
        text(&r.question)?;
        let count = r.materials.len()
            + r.hypotheses.len()
            + r.methods.len()
            + r.experiments.len()
            + r.counterevidence.len()
            + r.conclusions.len()
            + r.unresolved.len();
        if count > 256 {
            return Err(invalid("research item count exceeds limit"));
        }
        let mut seen = BTreeSet::new();
        let mut refs = 0;
        for m in &r.materials {
            id(&m.id, &mut seen)?;
            text(&m.note)?;
            references(conn, std::slice::from_ref(&m.reference), &mut refs)?;
            if let Some(captured) = &m.citation {
                citation(conn, m, captured)?;
            }
        }
        for entry in r
            .hypotheses
            .iter()
            .chain(&r.methods)
            .chain(&r.experiments)
            .chain(&r.counterevidence)
            .chain(&r.unresolved)
        {
            id(&entry.id, &mut seen)?;
            text(&entry.text)?;
            references(conn, &entry.references, &mut refs)?;
        }
        for c in &r.conclusions {
            id(&c.id, &mut seen)?;
            text(&c.text)?;
            references(conn, &c.sources, &mut refs)?;
            references(conn, &c.basis, &mut refs)?;
        }
    }
    if let Some(raw) = editor["attrs"].get("archeaxis_relations") {
        let r: Relations = serde_json::from_value(raw.clone())
            .map_err(|_| invalid("relation metadata shape is invalid or unsupported"))?;
        validate_relations_with(&r, |reference| object_reference::validate(conn, reference))?;
        let sections = crate::ingest_relations::heading_sections(&editor["attrs"])?;
        for relation in &r.relations {
            // A deleted or retargeted relation leaves at most dormant provenance.
            // An older editor can round-trip that metadata without keeping it live.
            if matches!(
                relation.presentation.as_ref(),
                Some(RelationPresentation::Embed)
            ) && sections.get(&relation.id) == Some(&relation.target)
                && !crate::ingest_relations::verified_heading_section(conn, &relation.target)?
            {
                return Err(invalid(
                    "heading section does not match the fixed source projection",
                ));
            }
        }
    }
    Ok(())
}

/// Discovery only. Do not expose materials, notes or conclusions through document lists.
pub(crate) fn summary(editor: &Value) -> Option<Value> {
    let raw = editor["attrs"].get("archeaxis_research")?;
    let research = Research::deserialize(raw).ok()?;
    if research.schema != SCHEMA || text(&research.question).is_err() {
        return None;
    }
    let mut chars = research.question.trim().chars().map(|ch| {
        if ch.is_control() || ch.is_whitespace() {
            ' '
        } else {
            ch
        }
    });
    let mut preview: String = chars.by_ref().take(120).collect();
    if chars.next().is_some() {
        preview.pop();
        preview.push('…');
    }
    Some(serde_json::json!({"schema": SCHEMA, "question_preview": preview}))
}

pub fn text_projection(editor: &Value) -> Option<String> {
    let raw = editor["attrs"].get("archeaxis_research")?;
    let r: Research = serde_json::from_value(raw.clone()).ok()?;
    if r.schema != SCHEMA {
        return None;
    }
    let mut parts = vec![r.question];
    parts.extend(r.materials.into_iter().map(|m| m.note));
    parts.extend(
        r.hypotheses
            .into_iter()
            .chain(r.methods)
            .chain(r.experiments)
            .chain(r.counterevidence)
            .chain(r.unresolved)
            .map(|e| e.text),
    );
    parts.extend(r.conclusions.into_iter().map(|c| c.text));
    Some(
        parts
            .into_iter()
            .filter(|s| !s.trim().is_empty())
            .collect::<Vec<_>>()
            .join("\n"),
    )
}

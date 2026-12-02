//! Fixed OpenMAIC visual PPTX import, with original and projection in Core CAS.
use crate::{document, ingest_batches, object_reference, source};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::HashSet;

pub const INPUT_SCHEMA: &str = "archeaxis.openmaic-pptx-import/v1";
pub const PROJECTION_SCHEMA: &str = "archeaxis.openmaic-pptx-import-result/v1";
pub const IMPORTER_VERSION: &str = "0.3.1";
pub const IMPORTER_SHA256: &str = "6a15b9cde267a1bead50772fc789e50204094007399ee23c5d1e9b5503b77405";
pub const MAX_INPUT_BYTES: usize = 8 * 1024 * 1024;
const MAX_PROJECTION_BYTES: usize = 1_000_000;
const METADATA_SCHEMA: &str = "archeaxis.visual-pptx-course/v1";
const ATTR: &str = "archeaxis_visual_pptx_course";

#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SourcePin {
    pub source_id: String,
    pub sha256: String,
}

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub create_request_id: String,
    pub source: SourcePin,
}

pub struct Pending {
    request: Request,
    title: String,
    workspace: (String, String),
    original: Vec<u8>,
}

impl Pending {
    pub fn take_input(&mut self) -> (Value, Vec<u8>) {
        (json!({"schema": INPUT_SCHEMA, "request_id": self.request.create_request_id,
             "source_sha256": self.request.source.sha256}), std::mem::take(&mut self.original))
    }
}

pub enum Preparation {
    Existing(Value),
    Pending(Pending),
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Geometry {
    id: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    rotate: f64,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum Element {
    Text {
        #[serde(flatten)]
        geometry: Geometry,
        text: String,
    },
    Table {
        #[serde(flatten)]
        geometry: Geometry,
        rows: Vec<Vec<String>>,
    },
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Slide {
    order: usize,
    viewport_width: f64,
    viewport_height: f64,
    elements: Vec<Element>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Loss {
    code: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    slide_order: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    kind: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Projection {
    schema: String,
    status: String,
    request_id: String,
    source_sha256: String,
    importer_version: String,
    importer_sha256: String,
    slides: Vec<Slide>,
    losses: Vec<Loss>,
}

fn token(value: &str, maximum: usize) -> bool {
    !value.is_empty()
        && value.len() <= maximum
        && value.bytes().all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
}

fn source_ref(pin: &SourcePin) -> object_reference::Reference {
    object_reference::Reference::Source { source_id: pin.source_id.clone(), sha256: pin.sha256.clone() }
}

fn original_title(conn: &Connection, pin: &SourcePin) -> Result<String, document::Error> {
    object_reference::validate(conn, &source_ref(pin))?;
    let name: Option<String> = conn.query_row(
        "SELECT original_name FROM sources WHERE source_id=?1 AND sha256=?2",
        [&pin.source_id, &pin.sha256], |row| row.get(0),
    ).optional()?;
    let name = name.ok_or(document::Error::NotFound)?;
    let stem = name.rsplit_once('.').filter(|(_, suffix)| suffix.eq_ignore_ascii_case("pptx")).map(|(stem, _)| stem);
    let Some(stem) = stem.filter(|stem| !stem.trim().is_empty() && stem.len() <= 960 && !stem.contains(['\\', '/'])) else {
        return Err(document::Error::Invalid("visual import requires a named PPTX source"));
    };
    Ok(stem.to_owned())
}

fn document_id(request: &Request) -> String {
    format!("doc_req_{}", hex::encode(Sha256::digest(request.create_request_id.as_bytes())))
}

fn bounded(value: f64, min: f64, max: f64) -> bool {
    value.is_finite() && (min..=max).contains(&value)
}

fn projection(result: Value, request: &Request) -> Result<Projection, document::Error> {
    let invalid = || document::Error::Invalid("invalid visual PPTX worker projection");
    let result = serde_json::from_value::<Projection>(result).map_err(|_| invalid())?;
    if result.schema != PROJECTION_SCHEMA || result.status != "CANDIDATE"
        || result.request_id != request.create_request_id || result.source_sha256 != request.source.sha256
        || result.importer_version != IMPORTER_VERSION || result.importer_sha256 != IMPORTER_SHA256
        || result.slides.is_empty() || result.slides.len() > 80 || result.losses.len() > 1000
        || result.losses.iter().any(|loss| !token(&loss.code, 128)
            || loss.slide_order.is_some_and(|order| order < 1 || order > result.slides.len())
            || loss.kind.as_deref().is_some_and(|kind| !token(kind, 64)))
    { return Err(invalid()); }
    for (index, slide) in result.slides.iter().enumerate() {
        if slide.order != index + 1 || !bounded(slide.viewport_width, 1.0, 100_000.0)
            || !bounded(slide.viewport_height, 1.0, 100_000.0) || slide.elements.len() > 200
        { return Err(invalid()); }
        let mut ids = HashSet::new();
        for element in &slide.elements {
            let geometry = match element {
                Element::Text { geometry, text } if text.len() <= 32_768 => geometry,
                Element::Table { geometry, rows } if !rows.is_empty() && rows.len() <= 100
                    && !rows[0].is_empty() && rows[0].len() <= 40 && rows.iter().all(|row|
                        row.len() == rows[0].len() && row.iter().all(|cell| cell.len() <= 8192)) => geometry,
                _ => return Err(invalid()),
            };
            if !token(&geometry.id, 128) || !ids.insert(&geometry.id)
                || !bounded(geometry.x, -100_000.0, 100_000.0) || !bounded(geometry.y, -100_000.0, 100_000.0)
                || !bounded(geometry.width, 0.01, 100_000.0) || !bounded(geometry.height, 0.01, 100_000.0)
                || !bounded(geometry.rotate, -3600.0, 3600.0)
            { return Err(invalid()); }
        }
    }
    Ok(result)
}

fn metadata(request: &Request, pin: &SourcePin, slide_count: usize) -> Value {
    json!({"schema": METADATA_SCHEMA, "source": request.source, "projection": pin,
        "importer": {"version": IMPORTER_VERSION, "sha256": IMPORTER_SHA256}, "slide_count": slide_count})
}

fn response(document: Value, pin: &SourcePin, worker_invoked: bool) -> Value {
    json!({"schema":"archeaxis.visual-pptx-course-persistence/v1", "status":"CANDIDATE",
        "document":document,"projection":pin,"worker_invoked":worker_invoked})
}

fn existing(conn: &Connection, request: &Request, title: &str) -> Result<Option<Value>, document::Error> {
    let id = document_id(request);
    let doc = match document::read(conn, &id, Some(1)) {
        Ok(doc) => doc,
        Err(document::Error::NotFound) => return Ok(None),
        Err(error) => return Err(error),
    };
    let attrs = &doc["editor_json"]["attrs"][ATTR];
    let conflict = || document::Error::Conflict(1);
    let pin: SourcePin = serde_json::from_value(attrs["projection"].clone()).map_err(|_| conflict())?;
    if doc["source_id"] != request.source.source_id || doc["source_revision"] != request.source.sha256
        || doc["title"] != format!("视觉 PPTX 课堂 · {title}") { return Err(conflict()); }
    object_reference::validate(conn, &source_ref(&pin))?;
    let original = archeaxis_store_sqlite::raw_objects::read_bounded(conn, &pin.sha256, MAX_PROJECTION_BYTES)?;
    let value = serde_json::from_slice::<Value>(&original).map_err(|_| conflict())?;
    let saved = projection(value, request).map_err(|_| conflict())?;
    if attrs != &metadata(request, &pin, saved.slides.len()) { return Err(conflict()); }
    Ok(Some(response(doc, &pin, false)))
}

pub fn prepare(conn: &Connection, request: Request) -> Result<Preparation, document::Error> {
    if !token(&request.create_request_id, 128) || !token(&request.source.source_id, 128) {
        return Err(document::Error::Invalid("invalid visual PPTX request identity"));
    }
    let title = original_title(conn, &request.source)?;
    if let Some(doc) = existing(conn, &request, &title)? { return Ok(Preparation::Existing(doc)); }
    let original = archeaxis_store_sqlite::raw_objects::read_bounded(conn, &request.source.sha256, MAX_INPUT_BYTES)
        .map_err(|_| document::Error::Invalid("PPTX original is unavailable or exceeds 8 MiB"))?;
    if !original.starts_with(b"PK\x03\x04") { return Err(document::Error::Invalid("PPTX requires an Open XML package")); }
    Ok(Preparation::Pending(Pending { request, title, workspace: ingest_batches::identity(conn)?, original }))
}

pub fn commit(conn: &mut Connection, pending: Pending, value: Value) -> Result<Value, document::Error> {
    let normalized = projection(value, &pending.request)?;
    let bytes = serde_json::to_vec(&normalized).map_err(|_| document::Error::Invalid("visual PPTX projection encoding failed"))?;
    if bytes.len() > MAX_PROJECTION_BYTES { return Err(document::Error::Invalid("visual PPTX projection exceeds byte budget")); }
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if ingest_batches::identity(&tx)? != pending.workspace || original_title(&tx, &pending.request.source)? != pending.title {
        return Err(document::Error::Conflict(0));
    }
    if let Some(receipt) = existing(&tx, &pending.request, &pending.title)? { return Ok(receipt); }
    let origin = format!("openmaic-pptx-visual:{}:{}:{}", pending.request.source.source_id,
        pending.request.source.sha256, pending.request.create_request_id);
    let outcome = source::import_source_tx(&tx, &bytes, "openmaic-pptx-visual.json", Some(source::OriginInfo {
        kind:"import", origin_ref:&origin, original_name:Some("openmaic-pptx-visual.json"), received_at:None,
    }))?;
    let (source_id, sha256) = match outcome {
        source::ImportOutcome::Imported { source_id, sha256 } | source::ImportOutcome::Duplicate { source_id, sha256 } => (source_id, sha256),
    };
    let pin = SourcePin { source_id, sha256 };
    let editor = json!({"type":"doc", "attrs":{(ATTR):metadata(&pending.request, &pin, normalized.slides.len())},
        "content":[{"type":"paragraph","attrs":{"block_id":"pptx_visual_title"},
                    "content":[{"type":"text","text":pending.title}]}]});
    let doc = document::create_optional_tx(&tx, Some(&pending.request.source.source_id), Some(&pending.request.source.sha256),
        &format!("视觉 PPTX 课堂 · {}", pending.title), editor, Some(&pending.request.create_request_id))?;
    tx.commit()?;
    Ok(response(doc, &pin, true))
}

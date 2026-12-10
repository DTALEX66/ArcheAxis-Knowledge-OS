//! Fixed OpenMAIC visual PPTX import, with original and projection in Core CAS.
use crate::{document, ingest_batches, object_reference, source};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet, HashSet};

mod assets;
pub(crate) use assets::MAX_ASSET_BYTES;
use assets::{Asset, AssetPin, MAX_ASSETS, Usage};

pub const INPUT_SCHEMA: &str = "archeaxis.openmaic-pptx-import/v1";
pub const PROJECTION_SCHEMA: &str = "archeaxis.openmaic-pptx-import-result/v1";
pub const IMPORTER_VERSION: &str = "0.3.1";
pub const IMPORTER_SHA256: &str =
    "6a15b9cde267a1bead50772fc789e50204094007399ee23c5d1e9b5503b77405";
pub const MAX_INPUT_BYTES: usize = 8 * 1024 * 1024;
pub(crate) const MAX_PROJECTION_BYTES: usize = 512 * 1024;
const METADATA_SCHEMA: &str = "archeaxis.visual-pptx-course/v1";
const ATTR: &str = "archeaxis_visual_pptx_course";
const TITLE_PREFIX: &str = "视觉 PPTX 课堂 · ";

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
    #[serde(default, deserialize_with = "read_profile")]
    pub profile: Option<Profile>,
}

#[derive(Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
pub enum Profile {
    #[serde(rename = "embedded-images/v1")]
    EmbeddedImages,
    #[serde(rename = "embedded-images-and-charts/v1")]
    EmbeddedImagesAndCharts,
    #[serde(rename = "embedded-media-and-charts/v1")]
    EmbeddedMediaAndCharts,
}

fn read_profile<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Option<Profile>, D::Error> {
    Profile::deserialize(input).map(Some)
}

pub struct Pending {
    request: Request,
    title: String,
    workspace: (String, String),
    original: Vec<u8>,
}

impl Pending {
    pub fn take_input(&mut self) -> (Value, Vec<u8>) {
        let mut wire = json!({"schema": INPUT_SCHEMA, "request_id": self.request.create_request_id,
            "source_sha256": self.request.source.sha256});
        if let Some(profile) = self.request.profile {
            wire["profile"] = json!(profile);
        }
        (wire, std::mem::take(&mut self.original))
    }
}

pub enum Preparation {
    Existing(Value),
    Pending(Pending),
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Element {
    kind: ElementKind,
    id: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    rotate: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    rows: Option<Vec<Vec<String>>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sha256: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    poster_sha256: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    flip_h: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    flip_v: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    crop: Option<Crop>,
    #[serde(skip_serializing_if = "Option::is_none")]
    chart_type: Option<ChartType>,
    #[serde(skip_serializing_if = "Option::is_none")]
    categories: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    series: Option<Vec<ChartSeries>>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Crop {
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum ChartType {
    Column,
    Bar,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct ChartSeries {
    name: String,
    values: Vec<f64>,
}

fn valid_chart(categories: &[String], series: &[ChartSeries]) -> bool {
    let valid_label = |value: &str| !value.contains('\0') && value.chars().count() <= 240;
    (1..=50).contains(&categories.len())
        && (1..=8).contains(&series.len())
        && categories.iter().all(|category| valid_label(category))
        && series.iter().all(|item| {
            valid_label(&item.name)
                && item.values.len() == categories.len()
                && item
                    .values
                    .iter()
                    .all(|value| bounded(*value, -1.0e12, 1.0e12))
        })
}

fn append_chart_text(lines: &mut Vec<String>, categories: &[String], series: &[ChartSeries]) {
    let header = std::iter::once("类别")
        .chain(series.iter().map(|item| item.name.as_str()))
        .collect::<Vec<_>>();
    lines.push(header.join("\t"));
    for (index, category) in categories.iter().enumerate() {
        let mut row = vec![category.clone()];
        row.extend(series.iter().map(|item| {
            let value = item.values[index];
            if value != 0.0 && value.abs() < 1.0e-6 {
                format!("{value:e}")
            } else {
                value.to_string()
            }
        }));
        lines.push(row.join("\t"));
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum ElementKind {
    Text,
    Table,
    Image,
    Chart,
    Video,
    Audio,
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
    #[serde(
        default,
        deserialize_with = "read_profile",
        skip_serializing_if = "Option::is_none"
    )]
    profile: Option<Profile>,
}

#[derive(Default)]
struct AssetNeeds<'a> {
    images: BTreeMap<&'a str, Usage>,
    media: BTreeMap<&'a str, Usage>,
}

impl AssetNeeds<'_> {
    fn matches(&self, pins: &AssetPins) -> bool {
        let matches = |required: &BTreeMap<&str, Usage>, actual: &[AssetPin]| {
            required.len() == actual.len()
                && actual.iter().all(|pin| {
                    required
                        .get(pin.sha256.as_str())
                        .is_some_and(|usage| usage.matches(pin.media_type))
                })
        };
        matches(&self.images, &pins.images) && matches(&self.media, &pins.media)
    }
}

impl Projection {
    fn assets(&self) -> Result<AssetNeeds<'_>, document::Error> {
        let mut needs = AssetNeeds::default();
        for element in self.slides.iter().flat_map(|slide| &slide.elements) {
            let Some(digest) = element.sha256.as_deref() else {
                continue;
            };
            let usage = match element.kind {
                ElementKind::Image => {
                    needs.images.entry(digest).or_insert(Usage::Image);
                    continue;
                }
                ElementKind::Audio => Usage::Audio,
                ElementKind::Video => Usage::Video,
                _ => return Err(bad_portable()),
            };
            if needs
                .media
                .insert(digest, usage)
                .is_some_and(|old| old != usage)
            {
                return Err(bad_portable());
            }
            if let Some(poster) = element.poster_sha256.as_deref() {
                needs.images.insert(poster, Usage::Poster);
            }
        }
        if needs.images.len() + needs.media.len() > MAX_ASSETS
            || needs
                .images
                .keys()
                .any(|digest| needs.media.contains_key(digest))
        {
            return Err(bad_portable());
        }
        Ok(needs)
    }
}

fn token(value: &str, maximum: usize) -> bool {
    !value.is_empty()
        && value.len() <= maximum
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
}

fn source_ref(pin: &SourcePin) -> object_reference::Reference {
    object_reference::Reference::Source {
        source_id: pin.source_id.clone(),
        sha256: pin.sha256.clone(),
    }
}

fn workspace(conn: &Connection) -> Result<(String, String), document::Error> {
    ingest_batches::identity(conn).map_err(|error| match error {
        ingest_batches::Error::Invalid(reason) => document::Error::Invalid(reason),
        ingest_batches::Error::Conflict => document::Error::Conflict(0),
        ingest_batches::Error::NotFound => document::Error::NotFound,
        ingest_batches::Error::Sql(error) => document::Error::Sql(error),
    })
}

fn original_title(conn: &Connection, pin: &SourcePin) -> Result<String, document::Error> {
    pptx_stem(&source_name(conn, pin)?).map(str::to_owned)
}

fn source_name(conn: &Connection, pin: &SourcePin) -> Result<String, document::Error> {
    object_reference::validate(conn, &source_ref(pin))?;
    let name: Option<String> = conn
        .query_row(
            "SELECT original_name FROM sources WHERE source_id=?1 AND sha256=?2",
            [&pin.source_id, &pin.sha256],
            |row| row.get(0),
        )
        .optional()?;
    name.ok_or(document::Error::NotFound)
}

fn pptx_stem(name: &str) -> Result<&str, document::Error> {
    let stem = name
        .rsplit_once('.')
        .filter(|(_, suffix)| suffix.eq_ignore_ascii_case("pptx"))
        .map(|(stem, _)| stem);
    let Some(stem) = stem
        .filter(|stem| !stem.trim().is_empty() && stem.len() <= 960 && !stem.contains(['\\', '/']))
    else {
        return Err(document::Error::Invalid(
            "visual import requires a named PPTX source",
        ));
    };
    Ok(stem)
}

fn document_id(request: &Request) -> String {
    format!(
        "doc_req_{}",
        hex::encode(Sha256::digest(request.create_request_id.as_bytes()))
    )
}

fn canonical_request_id(source_id: &str, sha256: &str, profile: Option<Profile>) -> String {
    let identity = match profile {
        Some(profile) => json!([METADATA_SCHEMA, profile, source_id, sha256]),
        None => json!([METADATA_SCHEMA, source_id, sha256]),
    };
    format!(
        "visual_pptx_course_{}",
        hex::encode(Sha256::digest(identity.to_string()))
    )
}

fn bounded(value: f64, min: f64, max: f64) -> bool {
    value.is_finite() && (min..=max).contains(&value)
}

fn bounded_text(text: &str) -> bool {
    !text.contains('\0') && text.encode_utf16().count() <= 16_000
}

fn projection(result: Value, request: &Request) -> Result<Projection, document::Error> {
    let invalid = || document::Error::Invalid("invalid visual PPTX worker projection");
    let result = serde_json::from_value::<Projection>(result).map_err(|_| invalid())?;
    if result.schema != PROJECTION_SCHEMA
        || result.status != "CANDIDATE"
        || result.request_id != request.create_request_id
        || result.source_sha256 != request.source.sha256
        || result.importer_version != IMPORTER_VERSION
        || result.importer_sha256 != IMPORTER_SHA256
        || result.profile != request.profile
        || result.slides.is_empty()
        || result.slides.len() > 64
        || result.losses.len() > 1000
        || result.losses.iter().any(|loss| {
            !token(&loss.code, 128)
                || loss
                    .slide_order
                    .is_some_and(|order| order < 1 || order > result.slides.len())
                || loss.kind.as_deref().is_some_and(|kind| !token(kind, 64))
        })
    {
        return Err(invalid());
    }
    for (index, slide) in result.slides.iter().enumerate() {
        if slide.order != index + 1
            || !bounded(slide.viewport_width, 1.0, 10_000.0)
            || !bounded(slide.viewport_height, 1.0, 10_000.0)
            || slide.elements.len() > 200
        {
            return Err(invalid());
        }
        let mut ids = HashSet::new();
        for element in &slide.elements {
            let image_fields =
                element.flip_h.is_some() || element.flip_v.is_some() || element.crop.is_some();
            let asset_fields =
                image_fields || element.sha256.is_some() || element.poster_sha256.is_some();
            let chart_fields = element.chart_type.is_some()
                || element.categories.is_some()
                || element.series.is_some();
            match (&element.kind, &element.text, &element.rows) {
                (ElementKind::Text, Some(text), None)
                    if !asset_fields && !chart_fields && bounded_text(text) => {}
                (ElementKind::Table, None, Some(rows))
                    if !asset_fields
                        && !chart_fields
                        && !rows.is_empty()
                        && rows.len() <= 64
                        && !rows[0].is_empty()
                        && rows[0].len() <= 64
                        && rows.len() * rows[0].len() <= 1024
                        && rows.iter().all(|row| {
                            row.len() == rows[0].len() && row.iter().all(|cell| bounded_text(cell))
                        }) => {}
                (ElementKind::Image, None, None)
                    if request.profile.is_some()
                        && !chart_fields
                        && element.poster_sha256.is_none()
                        && element.sha256.as_deref().is_some_and(valid_digest)
                        && element.flip_h.is_some()
                        && element.flip_v.is_some()
                        && element.crop.as_ref().is_none_or(|crop| {
                            bounded(crop.left, 0.0, 100.0)
                                && bounded(crop.right, 0.0, 100.0)
                                && bounded(crop.top, 0.0, 100.0)
                                && bounded(crop.bottom, 0.0, 100.0)
                                && crop.left < crop.right
                                && crop.top < crop.bottom
                        }) => {}
                (ElementKind::Chart, None, None)
                    if matches!(
                        request.profile,
                        Some(Profile::EmbeddedImagesAndCharts | Profile::EmbeddedMediaAndCharts)
                    ) && !asset_fields
                        && element.chart_type.is_some()
                        && element
                            .categories
                            .as_deref()
                            .zip(element.series.as_deref())
                            .is_some_and(|(categories, series)| {
                                valid_chart(categories, series)
                            }) => {}
                (ElementKind::Audio | ElementKind::Video, None, None)
                    if request.profile == Some(Profile::EmbeddedMediaAndCharts)
                        && !image_fields
                        && !chart_fields
                        && element.sha256.as_deref().is_some_and(valid_digest)
                        && element.poster_sha256.as_deref().is_none_or(|poster| {
                            matches!(element.kind, ElementKind::Video) && valid_digest(poster)
                        }) => {}
                _ => return Err(invalid()),
            }
            if !token(&element.id, 128)
                || !ids.insert(&element.id)
                || !bounded(element.x, -10_000.0, 10_000.0)
                || !bounded(element.y, -10_000.0, 10_000.0)
                || !bounded(element.width, 0.01, 10_000.0)
                || !bounded(element.height, 0.01, 10_000.0)
                || !bounded(element.rotate, -3600.0, 3600.0)
            {
                return Err(invalid());
            }
        }
    }
    Ok(result)
}

#[derive(Clone, Default)]
struct AssetPins {
    images: Vec<AssetPin>,
    media: Vec<AssetPin>,
}

impl AssetPins {
    fn iter(&self) -> impl Iterator<Item = &AssetPin> {
        self.images.iter().chain(&self.media)
    }

    fn write(&self, record: &mut Value, profile: Option<Profile>) {
        if let Some(profile) = profile {
            record["profile"] = json!(profile);
            record["images"] = json!(self.images);
            if profile == Profile::EmbeddedMediaAndCharts {
                record["media"] = json!(self.media);
            }
        }
    }
}

fn metadata(request: &Request, pin: &SourcePin, slide_count: usize, assets: &AssetPins) -> Value {
    let mut record = json!({"schema": METADATA_SCHEMA, "source": request.source, "projection": pin,
        "importer": {"version": IMPORTER_VERSION, "sha256": IMPORTER_SHA256}, "slide_count": slide_count});
    assets.write(&mut record, request.profile);
    record
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Producer {
    source_id: String,
    document_id: String,
}

pub(crate) struct PortableBinding {
    pub source: SourcePin,
    pub projection: SourcePin,
    assets: AssetPins,
    producer: Producer,
    request: Request,
    slide_count: usize,
}

fn bad_portable() -> document::Error {
    document::Error::Invalid("visual PPTX package source, projection, or producer differs")
}

fn valid_pin(pin: &SourcePin) -> bool {
    token(&pin.source_id, 128) && valid_digest(&pin.sha256)
}

fn valid_digest(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn asset_pins(
    record: &Value,
    profile: Option<Profile>,
    source: &SourcePin,
    projection: &SourcePin,
) -> Result<AssetPins, document::Error> {
    let vector = |name: &str, expected: bool| match (expected, record.get(name)) {
        (false, None) => Ok(Vec::new()),
        (true, Some(value)) => serde_json::from_value(value.clone()).map_err(|_| bad_portable()),
        _ => Err(bad_portable()),
    };
    let pins = AssetPins {
        images: vector("images", profile.is_some())?,
        media: vector("media", profile == Some(Profile::EmbeddedMediaAndCharts))?,
    };
    let mut ids = BTreeSet::from([source.source_id.as_str(), projection.source_id.as_str()]);
    let mut digests = BTreeSet::from([source.sha256.as_str(), projection.sha256.as_str()]);
    if pins.images.len() + pins.media.len() > MAX_ASSETS
        || pins.iter().any(|asset| {
            !valid_pin(&asset.source())
                || !ids.insert(&asset.source_id)
                || !digests.insert(&asset.sha256)
        })
    {
        return Err(bad_portable());
    }
    Ok(pins)
}

fn json_source_name(name: &str) -> bool {
    !name.contains(['\\', '/'])
        && name.rsplit_once('.').is_some_and(|(stem, suffix)| {
            !stem.trim().is_empty() && suffix.eq_ignore_ascii_case("json")
        })
}

impl PortableBinding {
    pub fn assets(&self) -> impl Iterator<Item = &AssetPin> {
        self.assets.iter()
    }

    pub fn read(document: &Value) -> Result<Option<Self>, document::Error> {
        let Some(record) = document["editor_json"]["attrs"].get(ATTR) else {
            return Ok(None);
        };
        let source: SourcePin =
            serde_json::from_value(record["source"].clone()).map_err(|_| bad_portable())?;
        let projection: SourcePin =
            serde_json::from_value(record["projection"].clone()).map_err(|_| bad_portable())?;
        let profile = record
            .get("profile")
            .cloned()
            .map(serde_json::from_value)
            .transpose()
            .map_err(|_| bad_portable())?;
        let assets = asset_pins(record, profile, &source, &projection)?;
        let slide_count = record["slide_count"]
            .as_u64()
            .filter(|count| (1..=64).contains(count))
            .ok_or_else(bad_portable)? as usize;
        let producer = match record.get("producer") {
            Some(value) => serde_json::from_value(value.clone()).map_err(|_| bad_portable())?,
            None => Producer {
                source_id: source.source_id.clone(),
                document_id: document["document_id"]
                    .as_str()
                    .ok_or_else(bad_portable)?
                    .to_owned(),
            },
        };
        if !valid_pin(&source)
            || !valid_pin(&projection)
            || source.source_id == projection.source_id
            || source.sha256 == projection.sha256
            || document["source_id"] != source.source_id
            || document["source_revision"] != source.sha256
            || !token(&producer.source_id, 128)
            || !document["title"]
                .as_str()
                .is_some_and(|value| value.starts_with(TITLE_PREFIX))
        {
            return Err(bad_portable());
        }
        let request = Request {
            create_request_id: canonical_request_id(&producer.source_id, &source.sha256, profile),
            source: source.clone(),
            profile,
        };
        let mut expected = metadata(&request, &projection, slide_count, &assets);
        if record.get("producer").is_some() {
            expected["producer"] = json!(producer);
        }
        if *record != expected || producer.document_id != document_id(&request) {
            return Err(bad_portable());
        }
        Ok(Some(Self {
            source,
            projection,
            assets,
            producer,
            request,
            slide_count,
        }))
    }

    pub fn validate_objects(
        &self,
        original_name: &str,
        original: &[u8],
        projection_name: &str,
        projection_bytes: &[u8],
    ) -> Result<(), document::Error> {
        pptx_stem(original_name)?;
        if !original.starts_with(b"PK\x03\x04")
            || original.len() > MAX_INPUT_BYTES
            || !json_source_name(projection_name)
            || projection_bytes.len() > MAX_PROJECTION_BYTES
        {
            return Err(bad_portable());
        }
        let value = serde_json::from_slice(projection_bytes).map_err(|_| bad_portable())?;
        let result = projection(value, &self.request)?;
        if result.slides.len() != self.slide_count || !result.assets()?.matches(&self.assets) {
            return Err(bad_portable());
        }
        Ok(())
    }

    pub fn rebind(
        &self,
        conn: &Connection,
        editor: &mut Value,
        mapping: &BTreeMap<String, String>,
    ) -> Result<(), document::Error> {
        let remap = |pin: &SourcePin| -> Result<SourcePin, document::Error> {
            let source_id = mapping
                .get(&pin.source_id)
                .ok_or_else(bad_portable)?
                .clone();
            Ok(SourcePin {
                source_id,
                sha256: pin.sha256.clone(),
            })
        };
        let source = remap(&self.source)?;
        let projection = remap(&self.projection)?;
        if !valid_pin(&source) || !valid_pin(&projection) {
            return Err(bad_portable());
        }
        pptx_stem(&source_name(conn, &source)?)?;
        if !json_source_name(&source_name(conn, &projection)?) {
            return Err(bad_portable());
        }
        let record = &mut editor["attrs"][ATTR];
        record["source"] = json!(source);
        record["projection"] = json!(projection);
        record["producer"] = json!(self.producer);
        let mut assets = self.assets.clone();
        for asset in assets.images.iter_mut().chain(&mut assets.media) {
            asset.source_id = remap(&asset.source())?.source_id;
            let pin = asset.source();
            if !valid_pin(&pin) || !asset.matches_name(&source_name(conn, &pin)?) {
                return Err(bad_portable());
            }
        }
        assets.write(record, self.request.profile);
        Ok(())
    }
}

fn response(document: Value, pin: &SourcePin, worker_invoked: bool) -> Value {
    json!({"schema":"archeaxis.visual-pptx-course-persistence/v1", "status":"CANDIDATE",
        "document":document,"projection":pin,"worker_invoked":worker_invoked})
}

fn existing(
    conn: &Connection,
    request: &Request,
    title: &str,
) -> Result<Option<Value>, document::Error> {
    let id = document_id(request);
    let doc = match document::read(conn, &id, Some(1)) {
        Ok(doc) => doc,
        Err(document::Error::NotFound) => return Ok(None),
        Err(error) => return Err(error),
    };
    let attrs = &doc["editor_json"]["attrs"][ATTR];
    let conflict = || document::Error::Conflict(1);
    let pin: SourcePin =
        serde_json::from_value(attrs["projection"].clone()).map_err(|_| conflict())?;
    if doc["source_id"] != request.source.source_id
        || doc["source_revision"] != request.source.sha256
        || doc["title"] != format!("{TITLE_PREFIX}{title}")
    {
        return Err(conflict());
    }
    object_reference::validate(conn, &source_ref(&pin))?;
    let original =
        archeaxis_store_sqlite::raw_objects::read_bounded(conn, &pin.sha256, MAX_PROJECTION_BYTES)?;
    let value = serde_json::from_slice::<Value>(&original).map_err(|_| conflict())?;
    let saved = projection(value, request).map_err(|_| conflict())?;
    let assets =
        asset_pins(attrs, request.profile, &request.source, &pin).map_err(|_| conflict())?;
    if attrs != &metadata(request, &pin, saved.slides.len(), &assets)
        || !saved.assets().map_err(|_| conflict())?.matches(&assets)
    {
        return Err(conflict());
    }
    let mut remaining = MAX_ASSET_BYTES;
    for asset in assets.iter() {
        let name = source_name(conn, &asset.source())?;
        let bytes =
            archeaxis_store_sqlite::raw_objects::read_bounded(conn, &asset.sha256, remaining)?;
        if !asset.validates(&name, &bytes) {
            return Err(conflict());
        }
        remaining -= bytes.len();
    }
    Ok(Some(response(doc, &pin, false)))
}

pub fn prepare(conn: &Connection, request: Request) -> Result<Preparation, document::Error> {
    if !token(&request.create_request_id, 128)
        || !valid_pin(&request.source)
        || request.profile.is_some()
            && request.create_request_id
                != canonical_request_id(
                    &request.source.source_id,
                    &request.source.sha256,
                    request.profile,
                )
    {
        return Err(document::Error::Invalid(
            "invalid visual PPTX request identity",
        ));
    }
    let title = original_title(conn, &request.source)?;
    if let Some(doc) = existing(conn, &request, &title)? {
        return Ok(Preparation::Existing(doc));
    }
    let original = archeaxis_store_sqlite::raw_objects::read_bounded(
        conn,
        &request.source.sha256,
        MAX_INPUT_BYTES,
    )
    .map_err(|_| document::Error::Invalid("PPTX original is unavailable or exceeds 8 MiB"))?;
    if !original.starts_with(b"PK\x03\x04") {
        return Err(document::Error::Invalid(
            "PPTX requires an Open XML package",
        ));
    }
    Ok(Preparation::Pending(Pending {
        request,
        title,
        workspace: workspace(conn)?,
        original,
    }))
}

pub fn commit(
    conn: &mut Connection,
    pending: Pending,
    mut value: Value,
) -> Result<Value, document::Error> {
    let mut transport = |name: &str, expected: bool| match (
        expected,
        value.as_object_mut().and_then(|frame| frame.remove(name)),
    ) {
        (false, None) => Ok(None),
        (true, Some(attachments)) => Ok(Some(attachments)),
        _ => Err(bad_portable()),
    };
    let images = transport("images", pending.request.profile.is_some())?;
    let media = transport(
        "media",
        pending.request.profile == Some(Profile::EmbeddedMediaAndCharts),
    )?;
    let normalized = projection(value, &pending.request)?;
    let needs = normalized.assets()?;
    let mut remaining = MAX_ASSET_BYTES;
    let mut decode = |raw: Option<Value>, needs: &BTreeMap<&str, Usage>| {
        raw.map(|raw| assets::decode(raw, needs, &mut remaining))
            .transpose()
            .map(|items| items.unwrap_or_default())
    };
    let images = decode(images, &needs.images)?;
    let media = decode(media, &needs.media)?;
    let bytes = serde_json::to_vec(&normalized)
        .map_err(|_| document::Error::Invalid("visual PPTX projection encoding failed"))?;
    if bytes.len() > MAX_PROJECTION_BYTES {
        return Err(document::Error::Invalid(
            "visual PPTX projection exceeds byte budget",
        ));
    }
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    if workspace(&tx)? != pending.workspace
        || original_title(&tx, &pending.request.source)? != pending.title
    {
        return Err(document::Error::Conflict(0));
    }
    if let Some(mut receipt) = existing(&tx, &pending.request, &pending.title)? {
        receipt["worker_invoked"] = json!(true);
        return Ok(receipt);
    }
    let origin = format!(
        "openmaic-pptx-visual:{}:{}:{}",
        pending.request.source.source_id,
        pending.request.source.sha256,
        pending.request.create_request_id
    );
    let pin = import_projection_asset(&tx, &bytes, "openmaic-pptx-visual.json", &origin)?;
    if !json_source_name(&source_name(&tx, &pin)?) {
        return Err(bad_portable());
    }
    let assets = AssetPins {
        images: import_assets(&tx, images, &origin)?,
        media: import_assets(&tx, media, &origin)?,
    };
    let paragraph = |id: String, text: &str| {
        json!({"type":"paragraph","attrs":{"block_id":id},
        "content":[{"type":"text","text":text}]})
    };
    let mut content = vec![paragraph("pptx_visual_title".into(), &pending.title)];
    for slide in &normalized.slides {
        let mut lines = vec![format!("第 {} 页", slide.order)];
        for element in &slide.elements {
            lines.extend(element.text.iter().cloned());
            if let Some(rows) = &element.rows {
                lines.extend(rows.iter().map(|row| row.join("\t")));
            }
            if let (Some(categories), Some(series)) = (&element.categories, &element.series) {
                append_chart_text(&mut lines, categories, series);
            }
        }
        content.push(paragraph(
            format!("pptx_visual_page_{}", slide.order),
            &lines.join("\n"),
        ));
    }
    let editor = json!({"type":"doc", "attrs":{(ATTR):metadata(&pending.request, &pin, normalized.slides.len(), &assets)}, "content":content});
    let doc = document::create_optional_tx(
        &tx,
        Some(&pending.request.source.source_id),
        Some(&pending.request.source.sha256),
        &format!("{TITLE_PREFIX}{}", pending.title),
        editor,
        Some(&pending.request.create_request_id),
    )?;
    tx.commit()?;
    Ok(response(doc, &pin, true))
}

fn import_assets(
    tx: &rusqlite::Transaction<'_>,
    assets: Vec<Asset>,
    origin: &str,
) -> Result<Vec<AssetPin>, document::Error> {
    assets
        .into_iter()
        .map(|asset| {
            let pin = import_projection_asset(tx, &asset.bytes, asset.media_type.name(), origin)?;
            if !valid_pin(&pin) || !asset.media_type.matches_name(&source_name(tx, &pin)?) {
                return Err(bad_portable());
            }
            Ok(AssetPin::new(pin, asset.media_type))
        })
        .collect()
}

fn import_projection_asset(
    tx: &rusqlite::Transaction<'_>,
    bytes: &[u8],
    name: &str,
    origin: &str,
) -> Result<SourcePin, document::Error> {
    let outcome = source::import_source_tx(
        tx,
        bytes,
        name,
        Some(source::OriginInfo {
            kind: "import",
            origin_ref: origin,
            original_name: Some(name),
            received_at: None,
        }),
    )?;
    match outcome {
        source::ImportOutcome::Imported { source_id, sha256 }
        | source::ImportOutcome::Duplicate { source_id, sha256 } => {
            Ok(SourcePin { source_id, sha256 })
        }
    }
}

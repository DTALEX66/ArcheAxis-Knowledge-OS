//! Bounded text-worker transport adapter for worker-protocol.schema.json.
//! This validates wire metadata, not output file contents, process exit or DB authority.
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

pub const MAX_FRAME_BYTES: usize = 1024 * 1024;
pub const PDFIUM_DEPENDENCY_NAME: &str = "pypdfium2+pdfplumber+pdfminer-six";
pub const PDFIUM_ENGINE: &str = "pdfium-pdfplumber-geometry-v2";
pub const PDFIUM_ENGINE_VERSION: &str = "5.12.1+152.0.7947.0+0.11.10+20260107+geometry.1";
pub const PDFIUM_WORKER_IDENTITY: &str = "python-worker-pdfium-ndjson";
pub const PDFIUM_COORDINATE_SCHEMA: &str = "aaos-pdf-crop-top-left-unrotated-v1";
pub const TEXT_SCHEMAS: [&str; 3] = [
    "archeaxis.text/v1",
    "archeaxis.document-structure/v1",
    "archeaxis.loss-receipt/v1",
];
type Result<T> = std::result::Result<T, &'static str>;

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Protocol {
    #[serde(deserialize_with = "integer")]
    pub major: u64,
    #[serde(deserialize_with = "integer")]
    pub min_minor: u64,
    #[serde(deserialize_with = "integer")]
    pub max_minor: u64,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Worker {
    pub name: String,
    pub version: String,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RuntimeDependency {
    pub name: String,
    pub status: String,
    #[serde(deserialize_with = "required_version")]
    pub version: Option<String>,
}
/// Historical package versions retain the original syntax. The v2 composite
/// identifies a different runtime and must never pass as a PyMuPDF version.
pub fn legacy_pdf_version(version: &str) -> bool {
    version != PDFIUM_ENGINE_VERSION
        && !version.is_empty()
        && version.len() <= 64
        && version.as_bytes()[0].is_ascii_digit()
        && version
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".+_-".contains(&b))
}
impl RuntimeDependency {
    fn valid(&self) -> bool {
        match (self.name.as_str(), self.status.as_str()) {
            (PDFIUM_DEPENDENCY_NAME, "AVAILABLE") => {
                self.version.as_deref() == Some(PDFIUM_ENGINE_VERSION)
            }
            ("pymupdf", "AVAILABLE") => self.version.as_deref().is_some_and(legacy_pdf_version),
            (
                "pymupdf" | PDFIUM_DEPENDENCY_NAME,
                "MISSING" | "VERSION_UNKNOWN" | "IMPORT_FAILED",
            ) => self.version.is_none(),
            _ => false,
        }
    }

    /// Select only the actual admitted PDF engine, never a substitute alias.
    pub fn pdf_engine(&self) -> Option<&'static str> {
        if self.status != "AVAILABLE" || !self.valid() {
            return None;
        }
        match self.name.as_str() {
            "pymupdf" => Some("pymupdf-native-pdf"),
            PDFIUM_DEPENDENCY_NAME => Some(PDFIUM_ENGINE),
            _ => None,
        }
    }
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Hello {
    pub schema: String,
    #[serde(rename = "type")]
    pub message_type: String,
    pub protocol: Protocol,
    pub worker: Worker,
    pub capabilities: Vec<String>,
    pub schemas: Vec<String>,
    #[serde(
        default,
        deserialize_with = "runtime_dependency",
        skip_serializing_if = "Option::is_none"
    )]
    pub runtime_dependency: Option<RuntimeDependency>,
}
impl Hello {
    /// PDF requires a fresh observation before any request contents are sent.
    /// Other legacy routes keep their existing hello contract.
    pub fn require_runtime_dependency(&self, capability: &str) -> Result<()> {
        if capability != "pdf.extract" {
            return Ok(());
        }
        match self.runtime_dependency.as_ref().map(|d| d.status.as_str()) {
            Some("AVAILABLE") => Ok(()),
            Some("MISSING") => Err("PDF_DEPENDENCY_MISSING"),
            Some("VERSION_UNKNOWN") => Err("PDF_DEPENDENCY_VERSION_UNKNOWN"),
            Some("IMPORT_FAILED") => Err("PDF_DEPENDENCY_IMPORT_FAILED"),
            _ => Err("PDF_DEPENDENCY_UNOBSERVED"),
        }
    }
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Asset {
    pub uri: String,
    pub sha256: String,
    pub media_type: String,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub schema: String,
    #[serde(rename = "type")]
    pub message_type: String,
    pub request_id: String,
    pub job_id: String,
    pub attempt: u64,
    pub protocol_minor: u32,
    pub capability: String,
    pub capability_version: String,
    pub deadline_ms: u64,
    pub inputs: Vec<Asset>,
    pub parameters: Map<String, Value>,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Output {
    pub kind: String,
    pub uri: String,
    pub sha256: String,
    pub media_type: String,
    #[serde(deserialize_with = "integer")]
    pub byte_length: u64,
    pub schema: String,
    pub authority_effect: String,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WorkerError {
    pub code: String,
    pub message: String,
    pub retryable: bool,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Response {
    pub schema: String,
    #[serde(rename = "type")]
    pub message_type: String,
    pub request_id: String,
    pub job_id: String,
    #[serde(deserialize_with = "integer")]
    pub attempt: u64,
    #[serde(deserialize_with = "integer")]
    pub protocol_minor: u64,
    pub status: String,
    pub outputs: Vec<Output>,
    pub measurements: Map<String, Value>,
    pub warnings: Vec<String>,
    #[serde(deserialize_with = "required_error")]
    pub error: Option<WorkerError>,
}
fn required_error<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<Option<WorkerError>, D::Error> {
    Option::<WorkerError>::deserialize(d)
}
fn integer<'de, D: serde::Deserializer<'de>>(d: D) -> std::result::Result<u64, D::Error> {
    let n = Value::deserialize(d)?
        .as_f64()
        .filter(|n| {
            n.is_finite() && n.fract() == 0.0 && (0.0..=9_007_199_254_740_991.0).contains(n)
        })
        .ok_or_else(|| serde::de::Error::custom("expected exact nonnegative JSON integer"))?;
    Ok(n as u64)
}
fn hash(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}
fn unique(values: &[String]) -> bool {
    values
        .iter()
        .enumerate()
        .all(|(i, value)| !values[..i].contains(value))
}
fn parse<T: serde::de::DeserializeOwned>(line: &str) -> Result<T> {
    if line.len() > MAX_FRAME_BYTES {
        return Err("worker frame exceeds byte limit");
    }
    // Struct deserialization rejects duplicate/unknown protocol fields.
    serde_json::from_str(line).map_err(|_| "malformed worker frame")
}
impl Request {
    /// R08: build a job request for any extraction route. The capability is the
    /// route's own (`text.extract`, `pdf.extract`, `image.ocr`), so one job
    /// envelope serves every worker instead of one capability being hardcoded.
    pub fn job(
        request_id: &str,
        job_id: &str,
        attempt: u64,
        capability: &str,
        sha256: &str,
        media_type: &str,
        deadline_ms: u64,
    ) -> Result<Self> {
        if request_id.trim().is_empty()
            || job_id.trim().is_empty()
            || attempt == 0
            || attempt > 9_007_199_254_740_991
            || deadline_ms == 0
            || deadline_ms > 9_007_199_254_740_991
            || !hash(sha256)
            || capability.trim().is_empty()
            || capability.len() > 64
            || !capability
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-')
        {
            return Err("invalid task identity, capability or budget");
        }
        Ok(Self {
            schema: "archeaxis.worker-request/v1".into(),
            message_type: "job_request".into(),
            request_id: request_id.into(),
            job_id: job_id.into(),
            attempt,
            protocol_minor: 0,
            capability: capability.into(),
            capability_version: "1".into(),
            deadline_ms,
            inputs: vec![Asset {
                uri: format!("job://input/{sha256}"),
                sha256: sha256.into(),
                media_type: media_type.into(),
            }],
            parameters: Map::new(),
        })
    }

    pub fn text(
        request_id: &str,
        job_id: &str,
        attempt: u64,
        sha256: &str,
        media_type: &str,
        deadline_ms: u64,
    ) -> Result<Self> {
        Self::job(
            request_id,
            job_id,
            attempt,
            "text.extract",
            sha256,
            media_type,
            deadline_ms,
        )
        .map_err(|_| "invalid text task identity or budget")
    }

    /// Declare that this job transcribes a recording too long for one pass, by splitting it.
    ///
    /// The Core refuses a job deadline above 300 s, so a long recording cannot be transcribed in
    /// one pass on CPU. That choice rides `parameters`, which every other route still requires to
    /// be empty: it is not a general-purpose parameter channel, it is the single capability that
    /// has a bounded unit of work to describe, and this refuses to widen any other.
    ///
    /// Only the *choice* travels. The window plan is derived from the recording's real duration
    /// inside the worker, because a plan sent over the wire could leave a gap between two windows,
    /// look well-formed, and silently drop the audio between them.
    ///
    /// `staging` is the Core-owned directory that holds finished windows. It is stable across
    /// attempts on purpose: a window that already succeeded is reused instead of repeated, so a
    /// long recording advances rather than restarting.
    pub fn splitting(mut self, staging: &str) -> Result<Self> {
        if self.capability != "media.transcribe" {
            return Err("only media.transcribe can be split");
        }
        if staging.trim().is_empty() {
            return Err("a split transcription needs a staging directory");
        }
        self.parameters.insert("split".into(), Value::Bool(true));
        self.parameters
            .insert("staging".into(), Value::String(staging.into()));
        Ok(self)
    }

    /// Ask for word-level timings alongside the segment cues (R15/F10).
    ///
    /// Segment timing is what every transcription already returns; word timing costs an extra
    /// alignment pass inside the model, so it is a choice rather than a default - asking for it
    /// unconditionally would shorten the wall clock a bounded window can finish in.
    ///
    /// Like `splitting`, this widens nothing else: only `media.transcribe` may carry it, and the
    /// worker decides *how* to honour it. A request that claims word timings and receives none
    /// fails at the receipt, because the worker states which granularity it actually produced.
    pub fn word_timings(mut self) -> Result<Self> {
        if self.capability != "media.transcribe" {
            return Err("only media.transcribe can ask for word timings");
        }
        self.parameters.insert("words".into(), Value::Bool(true));
        Ok(self)
    }
}
pub fn decode_hello(line: &str) -> Result<Hello> {
    let hello: Hello = parse(line)?;
    // R08: the handshake is capability-agnostic. It validates the protocol shape,
    // the worker identity and a unique, non-empty capability/schema set; whether
    // the worker advertises the capability a *particular job* needs is checked
    // where that request is known (the executor), never by pinning one capability
    // here.
    if hello.schema != "archeaxis.worker-hello/v1"
        || hello.message_type != "hello"
        || hello.protocol.major != 1
        || hello.protocol.min_minor != 0
        || hello.protocol.max_minor < hello.protocol.min_minor
        || hello.worker.name.trim().is_empty()
        || hello.worker.version.trim().is_empty()
        || hello.capabilities.is_empty()
        || !TEXT_SCHEMAS
            .iter()
            .all(|schema| hello.schemas.iter().any(|s| s == schema))
        || !unique(&hello.capabilities)
        || !unique(&hello.schemas)
        || hello
            .runtime_dependency
            .as_ref()
            .is_some_and(|d| !d.valid())
    {
        return Err("incompatible worker hello");
    }
    // The new profile cannot be advertised by another worker or mixed with
    // unrelated routes, and cannot substitute the legacy runtime identity.
    let new_pdfium = hello
        .runtime_dependency
        .as_ref()
        .is_some_and(|dependency| dependency.name == PDFIUM_DEPENDENCY_NAME);
    if new_pdfium != (hello.worker.name == PDFIUM_WORKER_IDENTITY)
        || (new_pdfium && (hello.worker.version != "1" || hello.capabilities != ["pdf.extract"]))
        || (hello.capabilities.iter().any(|c| c == "pdf.extract")
            && hello
                .runtime_dependency
                .as_ref()
                .is_some_and(|d| d.name == "pymupdf")
            && (hello.worker.name != "python-worker-pdf-ndjson" || hello.worker.version != "1"))
    {
        return Err("incompatible worker hello");
    }
    Ok(hello)
}
pub fn decode_response(line: &str, request: &Request) -> Result<Response> {
    let result: Response = parse(line)?;
    if result.schema != "archeaxis.worker-response/v1"
        || result.message_type != "job_result"
        || result.request_id != request.request_id
        || result.job_id != request.job_id
        || result.attempt != request.attempt
        || result.attempt == 0
        || result.protocol_minor != u64::from(request.protocol_minor)
    {
        return Err("worker result identity mismatch");
    }
    match result.status.as_str() {
        "succeeded" => {
            if result.error.is_some() || result.outputs.len() != 3 {
                return Err("incomplete successful worker result");
            }
            let kinds: Vec<String> = result.outputs.iter().map(|o| o.kind.clone()).collect();
            if !unique(&kinds) {
                return Err("duplicate worker output kind");
            }
            for output in &result.outputs {
                let (schema, media) = match output.kind.as_str() {
                    "text" => (TEXT_SCHEMAS[0], "text/plain; charset=utf-8"),
                    "document_structure" => (TEXT_SCHEMAS[1], "application/json"),
                    "loss_report" => (TEXT_SCHEMAS[2], "application/json"),
                    _ => return Err("unsupported text worker output kind"),
                };
                if output.schema != schema
                    || output.media_type != media
                    || !hash(&output.sha256)
                    || output.uri != format!("job://output/{}", output.sha256)
                    || output.authority_effect != "candidate_or_measurement_only"
                {
                    return Err("invalid worker output metadata");
                }
            }
        }
        "failed" | "rejected" => {
            let error = result.error.as_ref().ok_or("missing worker error")?;
            if !result.outputs.is_empty()
                || error.code.trim().is_empty()
                || error.message.trim().is_empty()
                || (result.status == "rejected" && error.retryable)
            {
                return Err("invalid failed worker result");
            }
        }
        _ => return Err("unsupported worker status"),
    }
    Ok(result)
}

fn required_version<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<Option<String>, D::Error> {
    Option::<String>::deserialize(d)
}

fn runtime_dependency<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> std::result::Result<Option<RuntimeDependency>, D::Error> {
    RuntimeDependency::deserialize(d).map(Some)
}

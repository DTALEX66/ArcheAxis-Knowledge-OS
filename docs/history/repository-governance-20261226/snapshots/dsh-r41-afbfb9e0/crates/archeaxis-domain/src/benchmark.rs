//! B04 unseen-task blind benchmark contracts: frozen `BenchmarkCase` and
//! `BenchmarkTrial` records.
//!
//! The existing `run_retest` path stays untouched: it repeats one failed task
//! under its original format/question/model rules. This module is a separate
//! record and admission contract for *unseen* tasks with four arms
//! (`none`, `approved`, `withdrawn`, `updated`). A case freezes the task prompt,
//! its pinned sources, a pinned real machine rubric, the exact model/version/
//! engine, the token+time budget and the round count. A trial freezes one
//! cold-start session and the authorization/asset snapshot for one arm/round
//! *before* any execution exists.
//!
//! Honest boundary: this slice never invokes a worker, a model or the network.
//! Nothing here can produce a real-model result. A planned trial is
//! `NOT_INVOKED`; only a synthetic fixture outcome (`SYNTHETIC_FIXTURE`) or a
//! `NOT_INVOKED`/`BLOCKED` non-measurement can be written in this slice, and
//! the readback always carries `real_model_evaluation: false`. A real model
//! call needs an owned Core model worker path (not implemented here) that would
//! re-check the same authorization and record a `CALLED` outcome. Synthetic
//! fixture records exercise persistence, authorization, refusal and late-write
//! logic only; they are not a model quality measurement.
//!
//! Authorization rules enforced here:
//! * `approved`/`updated` bind the current `archeaxis_asset_context_grant`
//!   snapshot and the adopted `archeaxis_ai_asset` snapshot it names; admission
//!   reuses `asset_context_grant::admit` (current version, purpose, consumer,
//!   operation, expiry, adopted asset, no unresolved conflict, restore fence).
//! * `withdrawn` binds a *currently revoked* grant (and the asset snapshot it
//!   names) and refuses to admit a packet.
//! * `updated` must bind a new adopted asset that explicitly `revises` the
//!   asset snapshot of an existing `approved` trial for the same case.
//! * `none` must not carry any grant/asset binding.
//! * each trial has a fresh cold-start session id that is unique across trials
//!   and is not an existing conversation session.
//! * a result is written only after re-checking the frozen grant/asset, the
//!   case digest and the workspace authorization epoch. A revoked/superseded/
//!   expired grant, a changed object/version, a restored grant or a changed
//!   restore epoch rejects the late write and leaves the frozen record intact.
//! * terminal trials, cases and human reviews are read-only at the SQLite
//!   trigger level as well as in the domain checks.
//!
//! Storage: the three `benchmark_*` tables and their triggers are created on
//! first write (the same on-demand approach the original `machine_tasks`
//! receipt table used), so no store schema version bump or archive-layout change
//! is involved. Consequence: workspace archive export/restore does not yet carry
//! these tables; that is an explicit remaining item, not a claimed capability.

use crate::{
    ai_asset::{self, Snapshot},
    asset_context_grant::{
        self, AssetContextGrant, Consumer, Operation as GrantOperation, PacketRequest,
        State as GrantState,
    },
    document::{self, Error as DocumentError},
    machine_evaluation::{RUBRIC_NAMESPACE, RUBRIC_SCHEMA, Rubric},
    object_reference::{self, Reference},
};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;

pub const CASE_SCHEMA: &str = "archeaxis.benchmark-case/v1";
pub const TRIAL_SCHEMA: &str = "archeaxis.benchmark-trial/v1";
/// The unseen check is a local, honest claim: the prompt does not appear in this
/// workspace's runtime answer/retest history. It cannot prove the model never
/// saw the task during training.
pub const UNSEEN_BASIS: &str = "LOCAL_RUNTIME_ANSWER_AND_RETEST_HISTORY_HAS_NO_MATCHING_QUESTION";
pub const UNSEEN_SCOPE: &str = "local_workspace_runtime_history_only";
pub const MAX_ROUNDS: u32 = 16;
pub const MAX_CASE_PROMPT: usize = 16_384;
pub const MAX_PACKET_ITEMS: usize = 128;

/// Domain-level refusals. The API projection maps these to HTTP status codes.
#[derive(Debug)]
pub enum BenchmarkError {
    Invalid(&'static str),
    NotFound,
    Conflict(&'static str),
    Forbidden(&'static str),
    Sql(rusqlite::Error),
    Document(DocumentError),
}
impl From<rusqlite::Error> for BenchmarkError {
    fn from(value: rusqlite::Error) -> Self {
        Self::Sql(value)
    }
}
impl From<DocumentError> for BenchmarkError {
    fn from(value: DocumentError) -> Self {
        Self::Document(value)
    }
}
fn invalid(message: &'static str) -> BenchmarkError {
    BenchmarkError::Invalid(message)
}
fn conflict(message: &'static str) -> BenchmarkError {
    BenchmarkError::Conflict(message)
}
fn token(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 128
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.'))
}
fn nonblank(s: &str, limit: usize) -> bool {
    !s.trim().is_empty() && s.len() <= limit
}
fn digest(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
fn hash_str(s: &str) -> String {
    hex::encode(Sha256::digest(s.as_bytes()))
}
fn table_exists(conn: &Connection, table: &str) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1)",
        [table],
        |r| r.get(0),
    )
}

// ---------------------------------------------------------------------------
// Frozen case definition
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Arm {
    None,
    Approved,
    Withdrawn,
    Updated,
}
impl Arm {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Approved => "approved",
            Self::Withdrawn => "withdrawn",
            Self::Updated => "updated",
        }
    }
}

/// Pinned real machine-rubric document snapshot. The benchmark scoring rubric is
/// independent from a model's own answer and from any asset-adoption review.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RubricPin {
    pub document_id: String,
    pub version: i64,
    pub content_sha256: String,
}

/// Exact model capability, version/quantization and runner identity. The same
/// frozen values apply to every trial of the case; trials cannot override them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ModelFreeze {
    pub model: String,
    pub version: String,
    pub engine: String,
}

/// Per-trial budget frozen at case level so all four arms see the same limits.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Budget {
    pub max_tokens: u32,
    pub timeout_s: u32,
}

/// One frozen unseen task. Created once by a trusted human actor and immutable
/// afterwards (domain check plus SQLite triggers).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BenchmarkCase {
    pub schema: String,
    pub case_id: String,
    pub title: String,
    pub task_prompt: String,
    /// Pinned real references (Document version + SHA, Source id + SHA, or a real
    /// Knowledge id). These are the expected sources the blind rubric checks
    /// citations against; at least one is required.
    pub sources: Vec<Reference>,
    pub rubric: RubricPin,
    pub model: ModelFreeze,
    pub budget: Budget,
    /// Number of independent cold-start rounds per arm (1..=16).
    pub rounds: u32,
    /// Must be exactly [none, approved, withdrawn, updated].
    pub arms: Vec<Arm>,
}

// ---------------------------------------------------------------------------
// Trial plan (the frozen pre-execution record)
// ---------------------------------------------------------------------------

/// Pinned asset-context grant and the AI asset snapshot it must name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AssetBinding {
    pub grant: Snapshot,
    pub asset: Snapshot,
}

/// A cold-start session identity. Reusing any prior benchmark or conversation
/// session id is refused so arms cannot share context or leak across trials.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SessionBinding {
    pub session_id: String,
    pub cold_start: bool,
}

/// Request to freeze one trial. `binding` is `None` only for the `none` arm.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TrialPlanRequest {
    pub trial_id: String,
    pub case_id: String,
    pub case_sha256: String,
    pub round: u32,
    pub arm: Arm,
    pub session: SessionBinding,
    pub binding: Option<AssetBinding>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AuthorizationAtStart {
    NotApplicable,
    Granted,
    Revoked,
}
impl AuthorizationAtStart {
    fn as_str(self) -> &'static str {
        match self {
            Self::NotApplicable => "not_applicable",
            Self::Granted => "granted",
            Self::Revoked => "revoked",
        }
    }
}

/// `authorized_not_sent` records that admission produced an authorized packet;
/// it never means the material reached a model, because no model is invoked here.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PacketDelivery {
    NotDelivered,
    AuthorizedNotSent,
    Withheld,
}
impl PacketDelivery {
    fn as_str(self) -> &'static str {
        match self {
            Self::NotDelivered => "not_delivered",
            Self::AuthorizedNotSent => "authorized_not_sent",
            Self::Withheld => "withheld",
        }
    }
}

/// Digest and item count of the packet admission produced at plan time. The
/// packet body itself is not stored; `authorized_not_sent` is a refusal boundary,
/// not evidence of delivery.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MaterialPacket {
    pub packet_sha256: String,
    pub item_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TrialPlan {
    pub schema: String,
    pub trial_id: String,
    pub case_id: String,
    pub case_sha256: String,
    pub round: u32,
    pub arm: Arm,
    pub session: SessionBinding,
    pub binding: Option<AssetBinding>,
    pub authorization_at_start: AuthorizationAtStart,
    pub packet_delivery: PacketDelivery,
    pub material_packet: Option<MaterialPacket>,
    /// Workspace authorization epoch frozen at plan time.
    pub epoch: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrialStatus {
    Planned,
    Completed,
    Failed,
    Blocked,
}
impl TrialStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Planned => "planned",
            Self::Completed => "completed",
            Self::Failed => "failed",
            Self::Blocked => "blocked",
        }
    }
    fn parse(value: &str) -> Option<Self> {
        match value {
            "planned" => Some(Self::Planned),
            "completed" => Some(Self::Completed),
            "failed" => Some(Self::Failed),
            "blocked" => Some(Self::Blocked),
            _ => None,
        }
    }
}

/// Evidence class of a written trial. This slice can only write `NOT_INVOKED`
/// and `SYNTHETIC_FIXTURE`; a real `CALLED` value needs the owned model worker
/// path that is not implemented here (see the module docs).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ModelExecution {
    NotInvoked,
    SyntheticFixture,
}
impl ModelExecution {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::NotInvoked => "NOT_INVOKED",
            Self::SyntheticFixture => "SYNTHETIC_FIXTURE",
        }
    }
    fn parse(value: &str) -> Option<Self> {
        match value {
            "NOT_INVOKED" => Some(Self::NotInvoked),
            "SYNTHETIC_FIXTURE" => Some(Self::SyntheticFixture),
            _ => None,
        }
    }
}

// ---------------------------------------------------------------------------
// Outcome records
// ---------------------------------------------------------------------------

/// Citation outcomes against the frozen sources/rubric. These are recorded
/// observations, not an automatic citation checker.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Citations {
    pub correct: u32,
    pub incorrect: u32,
    pub missing: u32,
}

/// Usage, latency and cost as reported by the execution that produced the
/// outcome. In a synthetic fixture these values are fixture values, never billed
/// model usage.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Usage {
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cost_micros: Option<u64>,
    pub latency_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TrialMetrics {
    pub task_success: bool,
    pub citations: Citations,
    /// Observed hallucinated claims. A fixture value, not an automatic verdict.
    pub hallucination: bool,
    /// Whether material leaked outside the arm's authorization (for the
    /// `withdrawn` arm: any use of the revoked material).
    pub leakage: bool,
}

/// Synthetic fixture outcome. Only `completed`/`failed` are accepted, and the
/// record is always labelled `SYNTHETIC_FIXTURE`. It proves record and late-write
/// behaviour, never real-model quality.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FixtureOutcome {
    pub status: TrialStatus,
    pub metrics: Option<TrialMetrics>,
    pub usage: Option<Usage>,
    pub failure: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReviewVerdict {
    Passed,
    Failed,
    Unmeasured,
}

/// Difference observed before/after applying the human-identified correction.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CorrectionDelta {
    pub before_task_success: bool,
    pub after_task_success: bool,
    pub correction_basis: String,
}

/// Immutable human evaluation of a measured trial. `reviewer` is an annotation;
/// the trusted actor must be a human principal.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HumanReview {
    pub review_id: String,
    pub trial_id: String,
    pub reviewer: String,
    pub basis: String,
    pub verdict: ReviewVerdict,
    pub correction_delta: Option<CorrectionDelta>,
}

// ---------------------------------------------------------------------------
// On-demand tables and triggers
// ---------------------------------------------------------------------------

/// Create the benchmark tables and immutability triggers if they are absent.
/// Only write paths call this; read paths keep working (and return empty/absent)
/// on a workspace that never used the benchmark contract.
pub fn ensure_schema(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS benchmark_cases(
             case_id TEXT PRIMARY KEY,
             content_sha256 TEXT NOT NULL,
             body_json TEXT NOT NULL,
             recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
         );
         CREATE TRIGGER IF NOT EXISTS benchmark_cases_immutable_update
           BEFORE UPDATE ON benchmark_cases
           BEGIN SELECT RAISE(ABORT,'benchmark cases are immutable'); END;
         CREATE TRIGGER IF NOT EXISTS benchmark_cases_immutable_delete
           BEFORE DELETE ON benchmark_cases
           BEGIN SELECT RAISE(ABORT,'benchmark cases are immutable'); END;

         CREATE TABLE IF NOT EXISTS benchmark_trials(
             trial_id TEXT PRIMARY KEY,
             case_id TEXT NOT NULL,
             case_sha256 TEXT NOT NULL,
             round INTEGER NOT NULL CHECK(round >= 1),
             arm TEXT NOT NULL CHECK(arm IN ('none','approved','withdrawn','updated')),
             session_id TEXT NOT NULL UNIQUE,
             cold_start INTEGER NOT NULL CHECK(cold_start = 1),
             epoch TEXT NOT NULL,
             grant_document_id TEXT,
             grant_version INTEGER,
             grant_sha256 TEXT,
             asset_document_id TEXT,
             asset_version INTEGER,
             asset_sha256 TEXT,
             status TEXT NOT NULL CHECK(status IN ('planned','completed','failed','blocked')),
             authorization_at_start TEXT NOT NULL CHECK(authorization_at_start IN ('not_applicable','granted','revoked')),
             packet_delivery TEXT NOT NULL CHECK(packet_delivery IN ('not_delivered','authorized_not_sent','withheld')),
             plan_json TEXT NOT NULL,
             plan_sha256 TEXT NOT NULL,
             outcome_json TEXT,
             failure TEXT,
             model_execution TEXT NOT NULL CHECK(model_execution IN ('NOT_INVOKED','SYNTHETIC_FIXTURE')),
             recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
             updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
             UNIQUE(case_id, arm, round)
         );
         CREATE TRIGGER IF NOT EXISTS benchmark_trials_plan_immutable
           BEFORE UPDATE OF trial_id,case_id,case_sha256,round,arm,session_id,cold_start,epoch,
             grant_document_id,grant_version,grant_sha256,asset_document_id,asset_version,asset_sha256,
             plan_json,plan_sha256,recorded_at ON benchmark_trials
           BEGIN SELECT RAISE(ABORT,'benchmark trial plan is immutable'); END;
         CREATE TRIGGER IF NOT EXISTS benchmark_trials_terminal_readonly
           BEFORE UPDATE ON benchmark_trials
           WHEN OLD.status <> 'planned'
             AND (NEW.status IS NOT OLD.status OR NEW.outcome_json IS NOT OLD.outcome_json
                  OR NEW.failure IS NOT OLD.failure OR NEW.model_execution IS NOT OLD.model_execution
                  OR NEW.updated_at IS NOT OLD.updated_at)
           BEGIN SELECT RAISE(ABORT,'terminal benchmark trial is read-only'); END;
         CREATE TRIGGER IF NOT EXISTS benchmark_trials_no_delete
           BEFORE DELETE ON benchmark_trials
           BEGIN SELECT RAISE(ABORT,'benchmark trials are append-only'); END;

         CREATE TABLE IF NOT EXISTS benchmark_human_reviews(
             review_id TEXT PRIMARY KEY,
             trial_id TEXT NOT NULL,
             case_id TEXT NOT NULL,
             body_json TEXT NOT NULL,
             content_sha256 TEXT NOT NULL,
             recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
         );
         CREATE TRIGGER IF NOT EXISTS benchmark_human_reviews_no_update
           BEFORE UPDATE ON benchmark_human_reviews
           BEGIN SELECT RAISE(ABORT,'benchmark human reviews are immutable'); END;
         CREATE TRIGGER IF NOT EXISTS benchmark_human_reviews_no_delete
           BEFORE DELETE ON benchmark_human_reviews
           BEGIN SELECT RAISE(ABORT,'benchmark human reviews are immutable'); END;",
    )
}

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

fn validate_rubric_pin(conn: &Connection, pin: &RubricPin) -> Result<(), BenchmarkError> {
    if !token(&pin.document_id) || pin.version < 1 || !digest(&pin.content_sha256) {
        return Err(invalid(
            "benchmark rubric pin needs a real document id, positive version and lowercase SHA-256",
        ));
    }
    let snapshot = document::read(conn, &pin.document_id, Some(pin.version))?;
    if snapshot["content_sha256"].as_str() != Some(pin.content_sha256.as_str()) {
        return Err(invalid(
            "benchmark rubric pin hash differs from the stored immutable document version",
        ));
    }
    let raw = snapshot["editor_json"]["attrs"]
        .get(RUBRIC_NAMESPACE)
        .ok_or(invalid(
            "pinned benchmark rubric document is not a real machine rubric",
        ))?;
    let rubric: Rubric = serde_json::from_value(raw.clone())
        .map_err(|_| invalid("pinned benchmark rubric shape is unsupported"))?;
    if rubric.schema != RUBRIC_SCHEMA || rubric.criteria.is_empty() || rubric.criteria.len() > 64 {
        return Err(invalid(
            "pinned benchmark rubric must be a bounded fixed machine rubric",
        ));
    }
    Ok(())
}

fn validate_case(conn: &Connection, case: &BenchmarkCase) -> Result<(), BenchmarkError> {
    if case.schema != CASE_SCHEMA {
        return Err(invalid("unsupported benchmark case schema"));
    }
    if !token(&case.case_id)
        || !nonblank(&case.title, 512)
        || !nonblank(&case.task_prompt, MAX_CASE_PROMPT)
    {
        return Err(invalid(
            "benchmark case needs a bounded id, title and task prompt",
        ));
    }
    if !nonblank(&case.model.model, 256)
        || !nonblank(&case.model.version, 256)
        || !nonblank(&case.model.engine, 256)
    {
        return Err(invalid(
            "benchmark case must freeze the model, its version and the base engine",
        ));
    }
    if !(1..=32_768).contains(&case.budget.max_tokens)
        || !(1..=600).contains(&case.budget.timeout_s)
    {
        return Err(invalid("benchmark budget is outside the bounded limits"));
    }
    if !(1..=MAX_ROUNDS).contains(&case.rounds) {
        return Err(invalid(
            "benchmark rounds must be between 1 and 16 cold-start rounds per arm",
        ));
    }
    let required = [Arm::None, Arm::Approved, Arm::Withdrawn, Arm::Updated];
    if case.arms.as_slice() != required.as_slice() {
        return Err(invalid(
            "benchmark case must freeze exactly the four arms: none, approved, withdrawn, updated",
        ));
    }
    if case.sources.is_empty() || case.sources.len() > 32 {
        return Err(invalid(
            "benchmark case must freeze between 1 and 32 pinned source references",
        ));
    }
    let mut seen_sources = BTreeSet::new();
    for source in &case.sources {
        object_reference::validate(conn, source)?;
        let canonical = serde_json::to_string(source)
            .map_err(|_| invalid("benchmark source reference serialization failed"))?;
        if !seen_sources.insert(canonical) {
            return Err(invalid("benchmark case repeats a source reference"));
        }
    }
    validate_rubric_pin(conn, &case.rubric)?;
    Ok(())
}

/// True when this workspace already recorded a machine answer/retest with the
/// same question text. This is the honest, local part of "unseen"; it does not
/// claim anything about what a model saw during training.
fn prompt_seen_in_runtime(conn: &Connection, prompt: &str) -> rusqlite::Result<bool> {
    if !table_exists(conn, "machine_tasks")? {
        return Ok(false);
    }
    let mut statement = conn.prepare(
        "SELECT conditions FROM machine_tasks WHERE scope IN ('runtime.answer','runtime.retest')",
    )?;
    let mut rows = statement.query([])?;
    while let Some(row) = rows.next()? {
        let raw: String = row.get(0)?;
        if let Ok(doc) = serde_json::from_str::<Value>(&raw) {
            if doc["question"].as_str() == Some(prompt) {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

fn case_json(case: &BenchmarkCase, sha: &str, recorded_at: &str) -> Value {
    json!({
        "schema": CASE_SCHEMA,
        "case": case,
        "case_sha256": sha,
        "task_sha256": hash_str(&case.task_prompt),
        "unseen_basis": UNSEEN_BASIS,
        "unseen_scope": UNSEEN_SCOPE,
        "recorded_at": recorded_at,
        "immutable": true,
        "authority": "benchmark_definition_only",
        "real_model_evaluation": false
    })
}

struct CaseRow {
    case: BenchmarkCase,
    sha: String,
    recorded_at: String,
}

fn load_case(conn: &Connection, case_id: &str) -> Result<Option<CaseRow>, BenchmarkError> {
    if !table_exists(conn, "benchmark_cases")? {
        return Ok(None);
    }
    let row: Option<(String, String, String)> = conn
        .query_row(
            "SELECT content_sha256, body_json, recorded_at FROM benchmark_cases WHERE case_id=?1",
            [case_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let Some((sha, body, recorded_at)) = row else {
        return Ok(None);
    };
    if hash_str(&body) != sha {
        return Err(invalid(
            "stored benchmark case content no longer matches its digest; preserve original",
        ));
    }
    let case: BenchmarkCase = serde_json::from_str(&body)
        .map_err(|_| invalid("stored benchmark case body is unsupported; preserve original"))?;
    Ok(Some(CaseRow {
        case,
        sha,
        recorded_at,
    }))
}

fn current_epoch(conn: &Connection) -> Result<String, BenchmarkError> {
    // Absent fence means the ordinary "initial" epoch; a corrupt fence errors and
    // therefore denies every benchmark write rather than becoming a legacy null.
    Ok(
        archeaxis_store_sqlite::authorization_fence::authorization_epoch(conn)?
            .unwrap_or_else(|| "initial".to_string()),
    )
}

fn conversation_session_exists(conn: &Connection, session_id: &str) -> rusqlite::Result<bool> {
    // Conversation journals are stored in workspace_meta under this hashed key by
    // the runtime conversation projection. The same session identity must not seed
    // a cold-start benchmark arm.
    let key = format!("conversation_session_{}", hash_str(session_id));
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM workspace_meta WHERE key=?1)",
        [key],
        |r| r.get(0),
    )
}

// ---------------------------------------------------------------------------
// Asset grant admission helpers
// ---------------------------------------------------------------------------

/// Read a pinned asset-context grant document and validate its metadata with the
/// existing domain validator (which itself is fail-closed for revoked state).
fn pinned_grant(
    conn: &Connection,
    snapshot: &Snapshot,
) -> Result<(AssetContextGrant, Value), BenchmarkError> {
    let doc = ai_asset::read_snapshot(conn, snapshot, false)?;
    let raw = doc["editor_json"]["attrs"]
        .get(asset_context_grant::NAMESPACE)
        .ok_or(invalid(
            "asset grant snapshot is not an asset context grant document",
        ))?;
    let grant: AssetContextGrant = serde_json::from_value(raw.clone())
        .map_err(|_| invalid("asset grant metadata shape is unsupported"))?;
    asset_context_grant::validate_editor(conn, &snapshot.document_id, &doc["editor_json"])?;
    Ok((grant, doc))
}

fn packet_request(binding: &AssetBinding, trial_id: &str, purpose: &str) -> PacketRequest {
    PacketRequest {
        request_id: format!("benchmark_trial_{trial_id}"),
        grant: binding.grant.clone(),
        asset: binding.asset.clone(),
        purpose: purpose.to_string(),
        consumer: Consumer::LocalMachine,
        operation: GrantOperation::Answer,
    }
}

fn material_packet(packet: &Value) -> MaterialPacket {
    MaterialPacket {
        packet_sha256: hash_str(&packet.to_string()),
        item_count: packet["items"].as_array().map(Vec::len).unwrap_or(0),
    }
}

/// Admit a current granted binding via the existing asset grant admission. This
/// checks the current grant version/SHA, state, purpose, consumer, operation,
/// expiry, the exact asset snapshot, adopted/current asset state, unresolved
/// conflicts, packet bounds and the restore fence.
fn admit_binding(
    conn: &Connection,
    binding: &AssetBinding,
    trial_id: &str,
    now: u64,
) -> Result<(Value, AssetContextGrant), BenchmarkError> {
    let (grant, _doc) = pinned_grant(conn, &binding.grant)?;
    if grant.asset != binding.asset {
        return Err(invalid(
            "asset grant binds a different asset object or version than the trial",
        ));
    }
    let request = packet_request(binding, trial_id, &grant.purpose);
    let packet = asset_context_grant::admit(conn, &request, Consumer::LocalMachine, now)?;
    if packet["items"].as_array().map(Vec::len).unwrap_or(0) > MAX_PACKET_ITEMS {
        return Err(invalid(
            "authorized benchmark packet exceeds the bounded item limit",
        ));
    }
    Ok((packet, grant))
}

fn validate_withdrawn_binding(
    conn: &Connection,
    binding: &AssetBinding,
    trial_id: &str,
    now: u64,
) -> Result<(), BenchmarkError> {
    let (grant, _doc) = pinned_grant(conn, &binding.grant)?;
    if grant.asset != binding.asset {
        return Err(invalid(
            "asset grant binds a different asset object or version than the trial",
        ));
    }
    let asset_doc = ai_asset::read_snapshot(conn, &binding.asset, false)?;
    ai_asset::validate_editor(conn, &binding.asset.document_id, &asset_doc["editor_json"])?;
    if grant.state != GrantState::Revoked {
        return Err(invalid(
            "withdrawn arm requires a revoked asset grant; revoke the grant before planning it",
        ));
    }
    // The frozen grant must be the current revocation version, not an old
    // pre-revocation snapshot or an old withdrawn version.
    let current = document::read(conn, &binding.grant.document_id, None)?;
    if current["version"].as_i64() != Some(binding.grant.version)
        || current["content_sha256"].as_str() != Some(binding.grant.content_sha256.as_str())
    {
        return Err(invalid(
            "withdrawn arm must bind the current revoked grant version",
        ));
    }
    let request = packet_request(binding, trial_id, &grant.purpose);
    if asset_context_grant::admit(conn, &request, Consumer::LocalMachine, now).is_ok() {
        return Err(invalid(
            "withdrawn arm binding still authorizes a packet; the grant must not deliver material",
        ));
    }
    Ok(())
}

fn validate_updated_binding(
    conn: &Connection,
    case_id: &str,
    binding: &AssetBinding,
) -> Result<(), BenchmarkError> {
    let mut statement = conn.prepare(
        "SELECT plan_json FROM benchmark_trials WHERE case_id=?1 AND arm='approved' ORDER BY trial_id",
    )?;
    let plans = statement
        .query_map([case_id], |r| r.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut approved_assets: Vec<Snapshot> = Vec::new();
    for raw in plans {
        let plan: TrialPlan = serde_json::from_str(&raw)
            .map_err(|_| invalid("stored approved benchmark trial plan is unreadable"))?;
        if let Some(binding) = plan.binding {
            approved_assets.push(binding.asset);
        }
    }
    if approved_assets.is_empty() {
        return Err(invalid(
            "updated arm requires an existing approved-arm trial for the same case",
        ));
    }
    let asset_doc = ai_asset::read_snapshot(conn, &binding.asset, false)?;
    let asset = ai_asset::metadata(&asset_doc["editor_json"])?
        .ok_or(invalid("updated arm must bind a real AI asset"))?;
    let revises = asset.revises.ok_or(invalid(
        "updated arm asset must declare revises = the approved asset snapshot",
    ))?;
    if approved_assets.contains(&binding.asset) {
        return Err(invalid(
            "updated arm must bind a new asset version, not the approved asset",
        ));
    }
    if !approved_assets.contains(&revises) {
        return Err(invalid(
            "updated arm asset must revise an approved asset snapshot for this case",
        ));
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Case create / read / list
// ---------------------------------------------------------------------------

/// Freeze a new unseen-task benchmark case. Only a trusted human actor may
/// create one. Replaying the identical body for the same `case_id` is idempotent
/// (`duplicate: true`); the same id with different content is a conflict.
pub fn create_case(
    conn: &mut Connection,
    trusted_actor: &str,
    case: &BenchmarkCase,
) -> Result<Value, BenchmarkError> {
    if trusted_actor != "human" {
        return Err(BenchmarkError::Forbidden(
            "benchmark case creation requires a trusted human actor",
        ));
    }
    ensure_schema(conn)?;
    let tx = conn.savepoint()?;
    validate_case(&tx, case)?;
    let body_json =
        serde_json::to_string(case).map_err(|_| invalid("benchmark case serialization failed"))?;
    let sha = hash_str(&body_json);
    if let Some(existing) = load_case(&tx, &case.case_id)? {
        if existing.sha == sha {
            let mut value = case_json(&existing.case, &existing.sha, &existing.recorded_at);
            value["duplicate"] = json!(true);
            tx.commit()?;
            return Ok(value);
        }
        return Err(conflict(
            "benchmark case id is already frozen with different content",
        ));
    }
    if prompt_seen_in_runtime(&tx, &case.task_prompt)? {
        return Err(invalid(
            "task prompt already appears in local runtime answer/retest history; a benchmark case must be unseen",
        ));
    }
    let task_sha = hash_str(&case.task_prompt);
    if table_exists(&tx, "benchmark_cases")? {
        let mut statement = tx.prepare("SELECT body_json FROM benchmark_cases")?;
        let bodies = statement
            .query_map([], |r| r.get::<_, String>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        for body in bodies {
            if let Ok(other) = serde_json::from_str::<BenchmarkCase>(&body) {
                if hash_str(&other.task_prompt) == task_sha {
                    return Err(conflict(
                        "another benchmark case already freezes the same task prompt",
                    ));
                }
            }
        }
    }
    tx.execute(
        "INSERT INTO benchmark_cases(case_id, content_sha256, body_json) VALUES(?1,?2,?3)",
        rusqlite::params![case.case_id, sha, body_json],
    )?;
    let recorded_at: String = tx.query_row(
        "SELECT recorded_at FROM benchmark_cases WHERE case_id=?1",
        [&case.case_id],
        |r| r.get(0),
    )?;
    let mut value = case_json(case, &sha, &recorded_at);
    value["duplicate"] = json!(false);
    tx.commit()?;
    Ok(value)
}

pub fn read_case(conn: &Connection, case_id: &str) -> Result<Value, BenchmarkError> {
    if !token(case_id) {
        return Err(invalid("benchmark case id must be a bounded ASCII token"));
    }
    let row = load_case(conn, case_id)?.ok_or(BenchmarkError::NotFound)?;
    Ok(case_json(&row.case, &row.sha, &row.recorded_at))
}

pub fn list_cases(
    conn: &Connection,
    cursor: Option<&str>,
    limit: usize,
) -> Result<Value, BenchmarkError> {
    if !(1..=100).contains(&limit) || cursor.is_some_and(|c| !token(c)) {
        return Err(invalid("invalid benchmark case page bounds"));
    }
    if !table_exists(conn, "benchmark_cases")? {
        return Ok(json!({"items": [], "next_cursor": null}));
    }
    let mut statement = conn.prepare(
        "SELECT case_id, content_sha256, body_json, recorded_at FROM benchmark_cases
         WHERE (?1 IS NULL OR case_id>?1) ORDER BY case_id LIMIT ?2",
    )?;
    let rows = statement
        .query_map(rusqlite::params![cursor, (limit + 1) as i64], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
            ))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let more = rows.len() > limit;
    let mut items = Vec::new();
    for (_id, sha, body, recorded_at) in rows.into_iter().take(limit) {
        if hash_str(&body) != sha {
            return Err(invalid(
                "stored benchmark case content no longer matches its digest; preserve original",
            ));
        }
        let case: BenchmarkCase = serde_json::from_str(&body)
            .map_err(|_| invalid("stored benchmark case body is unsupported; preserve original"))?;
        items.push(case_json(&case, &sha, &recorded_at));
    }
    let next = if more {
        items.last().map(|i| i["case"]["case_id"].clone())
    } else {
        None
    };
    Ok(json!({"items": items, "next_cursor": next}))
}

// ---------------------------------------------------------------------------
// Trial plan / read / list
// ---------------------------------------------------------------------------

struct TrialRow {
    plan: TrialPlan,
    plan_sha256: String,
    status: TrialStatus,
    model_execution: ModelExecution,
    outcome: Option<Value>,
    failure: Option<String>,
    recorded_at: String,
    updated_at: String,
}

fn load_trial_row(conn: &Connection, trial_id: &str) -> Result<Option<TrialRow>, BenchmarkError> {
    let row: Option<(String, String, String, String, Option<String>, Option<String>, String, String)> =
        conn.query_row(
            "SELECT plan_json, plan_sha256, status, model_execution, outcome_json, failure, recorded_at, updated_at
             FROM benchmark_trials WHERE trial_id=?1",
            [trial_id],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                    r.get(7)?,
                ))
            },
        )
        .optional()?;
    let Some((
        plan_json,
        plan_sha256,
        status_raw,
        execution_raw,
        outcome_raw,
        failure,
        recorded_at,
        updated_at,
    )) = row
    else {
        return Ok(None);
    };
    if hash_str(&plan_json) != plan_sha256 {
        return Err(invalid(
            "stored benchmark trial plan no longer matches its digest; preserve original",
        ));
    }
    let plan: TrialPlan = serde_json::from_str(&plan_json)
        .map_err(|_| invalid("stored benchmark trial plan is unsupported; preserve original"))?;
    if plan.schema != TRIAL_SCHEMA {
        return Err(invalid(
            "stored benchmark trial plan has an unsupported schema; preserve original",
        ));
    }
    let status = TrialStatus::parse(&status_raw)
        .ok_or(invalid("stored benchmark trial status is unsupported"))?;
    let model_execution = ModelExecution::parse(&execution_raw).ok_or(invalid(
        "stored benchmark trial execution class is unsupported",
    ))?;
    let outcome = outcome_raw
        .map(|raw| {
            serde_json::from_str::<Value>(&raw)
                .map_err(|_| invalid("stored benchmark trial outcome is unreadable"))
        })
        .transpose()?;
    Ok(Some(TrialRow {
        plan,
        plan_sha256,
        status,
        model_execution,
        outcome,
        failure,
        recorded_at,
        updated_at,
    }))
}

fn review_json(review: &HumanReview, sha: &str, recorded_at: &str) -> Value {
    json!({
        "review_id": review.review_id,
        "trial_id": review.trial_id,
        "reviewer": review.reviewer,
        "basis": review.basis,
        "verdict": review.verdict,
        "correction_delta": review.correction_delta,
        "content_sha256": sha,
        "recorded_at": recorded_at
    })
}

fn list_reviews_for_trial(conn: &Connection, trial_id: &str) -> Result<Vec<Value>, BenchmarkError> {
    if !table_exists(conn, "benchmark_human_reviews")? {
        return Ok(Vec::new());
    }
    let mut statement = conn.prepare(
        "SELECT body_json, content_sha256, recorded_at FROM benchmark_human_reviews
         WHERE trial_id=?1 ORDER BY recorded_at, review_id LIMIT 33",
    )?;
    let rows = statement
        .query_map([trial_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut reviews = Vec::new();
    for (body, sha, recorded_at) in rows.into_iter().take(32) {
        if hash_str(&body) != sha {
            return Err(invalid(
                "stored benchmark human review no longer matches its digest; preserve original",
            ));
        }
        let review: HumanReview = serde_json::from_str(&body)
            .map_err(|_| invalid("stored benchmark human review is unreadable"))?;
        reviews.push(review_json(&review, &sha, &recorded_at));
    }
    Ok(reviews)
}

fn trial_json(conn: &Connection, row: &TrialRow) -> Result<Value, BenchmarkError> {
    let reviews = list_reviews_for_trial(conn, &row.plan.trial_id)?;
    let outcome = row.outcome.clone().unwrap_or(Value::Null);
    Ok(json!({
        "schema": TRIAL_SCHEMA,
        "plan": row.plan,
        "plan_sha256": row.plan_sha256,
        "status": row.status,
        "model_execution": row.model_execution,
        "failure": row.failure,
        "metrics": outcome.get("metrics").cloned().unwrap_or(Value::Null),
        "usage": outcome.get("usage").cloned().unwrap_or(Value::Null),
        "human_reviews": reviews,
        "recorded_at": row.recorded_at,
        "updated_at": row.updated_at,
        "authority": "benchmark_record_only",
        "real_model_evaluation": false,
        "grants_machine_qualification": false,
        "grants_human_mastery": false,
        "grants_professional_truth": false
    }))
}

fn validate_plan_request_shape(request: &TrialPlanRequest) -> Result<(), BenchmarkError> {
    if !token(&request.trial_id) || !token(&request.case_id) || !digest(&request.case_sha256) {
        return Err(invalid(
            "benchmark trial needs bounded trial/case ids and the frozen case SHA-256",
        ));
    }
    if !token(&request.session.session_id) {
        return Err(invalid(
            "benchmark trial needs a bounded cold-start session id",
        ));
    }
    if !request.session.cold_start {
        return Err(invalid(
            "benchmark trials require a fresh cold-start session (cold_start=true)",
        ));
    }
    Ok(())
}

fn require_binding<'a>(request: &'a TrialPlanRequest) -> Result<&'a AssetBinding, BenchmarkError> {
    request.binding.as_ref().ok_or(invalid(
        "this arm requires a frozen asset grant and asset snapshot binding",
    ))
}

fn binding_columns(
    binding: &Option<AssetBinding>,
) -> (
    Option<String>,
    Option<i64>,
    Option<String>,
    Option<String>,
    Option<i64>,
    Option<String>,
) {
    match binding {
        None => (None, None, None, None, None, None),
        Some(binding) => (
            Some(binding.grant.document_id.clone()),
            Some(binding.grant.version),
            Some(binding.grant.content_sha256.clone()),
            Some(binding.asset.document_id.clone()),
            Some(binding.asset.version),
            Some(binding.asset.content_sha256.clone()),
        ),
    }
}

/// Freeze one trial plan for a case/arm/round. A trusted human actor plans it;
/// no model is invoked, so the new record is `planned` + `NOT_INVOKED`.
///
/// Replaying the identical frozen plan for the same `trial_id` returns the stored
/// record read-only (`duplicate: true`), even if authorization/epoch changed
/// since; any different payload under that trial id is a conflict.
pub fn plan_trial(
    conn: &mut Connection,
    trusted_actor: &str,
    request: &TrialPlanRequest,
    now: u64,
) -> Result<Value, BenchmarkError> {
    if trusted_actor != "human" {
        return Err(BenchmarkError::Forbidden(
            "benchmark trial planning requires a trusted human actor",
        ));
    }
    validate_plan_request_shape(request)?;
    ensure_schema(conn)?;
    let tx = conn.savepoint()?;

    // Idempotent replay of a frozen trial identity is read-only: it must not
    // re-admit a grant or rewrite anything.
    if let Some(existing) = load_trial_row(&tx, &request.trial_id)? {
        if existing.plan.case_id == request.case_id
            && existing.plan.case_sha256 == request.case_sha256
            && existing.plan.round == request.round
            && existing.plan.arm == request.arm
            && existing.plan.session == request.session
            && existing.plan.binding == request.binding
        {
            let mut value = trial_json(&tx, &existing)?;
            value["duplicate"] = json!(true);
            tx.commit()?;
            return Ok(value);
        }
        return Err(conflict(
            "benchmark trial id is already frozen with a different plan",
        ));
    }

    let case_row = load_case(&tx, &request.case_id)?.ok_or(BenchmarkError::NotFound)?;
    if case_row.sha != request.case_sha256 {
        return Err(invalid(
            "case_sha256 differs from the frozen benchmark case; the trial cannot switch cases",
        ));
    }
    let case = &case_row.case;
    if request.round < 1 || request.round > case.rounds {
        return Err(invalid(
            "trial round is outside the frozen benchmark case rounds",
        ));
    }
    let duplicate_round: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM benchmark_trials WHERE case_id=?1 AND arm=?2 AND round=?3)",
        rusqlite::params![request.case_id, request.arm.as_str(), request.round],
        |r| r.get(0),
    )?;
    if duplicate_round {
        return Err(conflict(
            "this benchmark case, arm and round already has a frozen trial",
        ));
    }
    let reused_session: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM benchmark_trials WHERE session_id=?1)",
        [&request.session.session_id],
        |r| r.get(0),
    )?;
    if reused_session || conversation_session_exists(&tx, &request.session.session_id)? {
        return Err(conflict(
            "cold-start session id is already bound to another trial or conversation session",
        ));
    }
    let epoch = current_epoch(&tx)?;

    let (authorization_at_start, packet_delivery, packet) = match request.arm {
        Arm::None => {
            if request.binding.is_some() {
                return Err(invalid(
                    "none arm must not bind any grant or asset; shared material is a leak",
                ));
            }
            (
                AuthorizationAtStart::NotApplicable,
                PacketDelivery::NotDelivered,
                None,
            )
        }
        Arm::Approved => {
            let binding = require_binding(request)?;
            let (packet, _grant) = admit_binding(&tx, binding, &request.trial_id, now)?;
            let material = material_packet(&packet);
            (
                AuthorizationAtStart::Granted,
                PacketDelivery::AuthorizedNotSent,
                Some(material),
            )
        }
        Arm::Withdrawn => {
            let binding = require_binding(request)?;
            validate_withdrawn_binding(&tx, binding, &request.trial_id, now)?;
            (
                AuthorizationAtStart::Revoked,
                PacketDelivery::Withheld,
                None,
            )
        }
        Arm::Updated => {
            let binding = require_binding(request)?;
            let (packet, _grant) = admit_binding(&tx, binding, &request.trial_id, now)?;
            validate_updated_binding(&tx, &request.case_id, binding)?;
            let material = material_packet(&packet);
            (
                AuthorizationAtStart::Granted,
                PacketDelivery::AuthorizedNotSent,
                Some(material),
            )
        }
    };

    let plan = TrialPlan {
        schema: TRIAL_SCHEMA.to_string(),
        trial_id: request.trial_id.clone(),
        case_id: request.case_id.clone(),
        case_sha256: case_row.sha.clone(),
        round: request.round,
        arm: request.arm,
        session: request.session.clone(),
        binding: request.binding.clone(),
        authorization_at_start,
        packet_delivery,
        material_packet: packet,
        epoch,
    };
    let plan_json = serde_json::to_string(&plan)
        .map_err(|_| invalid("benchmark trial plan serialization failed"))?;
    let plan_sha256 = hash_str(&plan_json);
    let (grant_id, grant_version, grant_sha, asset_id, asset_version, asset_sha) =
        binding_columns(&plan.binding);
    tx.execute(
        "INSERT INTO benchmark_trials(trial_id, case_id, case_sha256, round, arm, session_id, cold_start,
             epoch, grant_document_id, grant_version, grant_sha256, asset_document_id, asset_version,
             asset_sha256, status, authorization_at_start, packet_delivery, plan_json, plan_sha256,
             model_execution)
         VALUES(?1,?2,?3,?4,?5,?6,1,?7,?8,?9,?10,?11,?12,?13,'planned',?14,?15,?16,?17,'NOT_INVOKED')",
        rusqlite::params![
            plan.trial_id,
            plan.case_id,
            plan.case_sha256,
            plan.round,
            plan.arm.as_str(),
            plan.session.session_id,
            plan.epoch,
            grant_id,
            grant_version,
            grant_sha,
            asset_id,
            asset_version,
            asset_sha,
            authorization_at_start.as_str(),
            packet_delivery.as_str(),
            plan_json,
            plan_sha256
        ],
    )?;
    let stored = load_trial_row(&tx, &request.trial_id)?
        .ok_or(BenchmarkError::Sql(rusqlite::Error::QueryReturnedNoRows))?;
    let mut value = trial_json(&tx, &stored)?;
    value["duplicate"] = json!(false);
    tx.commit()?;
    Ok(value)
}

pub fn read_trial(conn: &Connection, trial_id: &str) -> Result<Value, BenchmarkError> {
    if !token(trial_id) {
        return Err(invalid("benchmark trial id must be a bounded ASCII token"));
    }
    if !table_exists(conn, "benchmark_trials")? {
        return Err(BenchmarkError::NotFound);
    }
    let row = load_trial_row(conn, trial_id)?.ok_or(BenchmarkError::NotFound)?;
    trial_json(conn, &row)
}

pub fn list_trials(
    conn: &Connection,
    case_id: Option<&str>,
    cursor: Option<&str>,
    limit: usize,
) -> Result<Value, BenchmarkError> {
    if !(1..=100).contains(&limit)
        || cursor.is_some_and(|c| !token(c))
        || case_id.is_some_and(|c| !token(c))
    {
        return Err(invalid("invalid benchmark trial page bounds"));
    }
    if !table_exists(conn, "benchmark_trials")? {
        return Ok(json!({"items": [], "next_cursor": null}));
    }
    let mut statement = conn.prepare(
        "SELECT trial_id FROM benchmark_trials
         WHERE (?1 IS NULL OR case_id=?1) AND (?2 IS NULL OR trial_id>?2)
         ORDER BY trial_id LIMIT ?3",
    )?;
    let ids = statement
        .query_map(
            rusqlite::params![case_id, cursor, (limit + 1) as i64],
            |r| r.get::<_, String>(0),
        )?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let more = ids.len() > limit;
    let mut items = Vec::new();
    let mut last = None;
    for id in ids.into_iter().take(limit) {
        let row = load_trial_row(conn, &id)?.ok_or(invalid(
            "benchmark trial disappeared during a consistent read",
        ))?;
        last = Some(id);
        items.push(trial_json(conn, &row)?);
    }
    Ok(json!({
        "items": items,
        "next_cursor": if more { last } else { None }
    }))
}

// ---------------------------------------------------------------------------
// Authorization re-check before any outcome write
// ---------------------------------------------------------------------------

fn recheck_authorization(
    conn: &Connection,
    plan: &TrialPlan,
    now: u64,
) -> Result<(), BenchmarkError> {
    let epoch = current_epoch(conn)?;
    if epoch != plan.epoch {
        return Err(invalid(
            "workspace authorization epoch changed; a late result cannot be written to a trial planned under an earlier epoch",
        ));
    }
    let case_row = load_case(conn, &plan.case_id)?.ok_or(invalid(
        "benchmark case for this trial is no longer readable",
    ))?;
    if case_row.sha != plan.case_sha256 {
        return Err(invalid(
            "benchmark case digest changed after the trial was frozen",
        ));
    }
    match plan.arm {
        Arm::None => Ok(()),
        Arm::Approved | Arm::Updated => {
            let binding = plan
                .binding
                .as_ref()
                .ok_or(invalid("granted arm lost its frozen asset grant binding"))?;
            let (packet, _grant) = admit_binding(conn, binding, &plan.trial_id, now)?;
            if plan.material_packet.as_ref() != Some(&material_packet(&packet)) {
                return Err(invalid(
                    "material packet differs from the frozen plan; refuse the late result",
                ));
            }
            Ok(())
        }
        Arm::Withdrawn => {
            let binding = plan
                .binding
                .as_ref()
                .ok_or(invalid("withdrawn arm lost its frozen asset grant binding"))?;
            let (grant, _doc) = pinned_grant(conn, &binding.grant)?;
            if grant.state != GrantState::Revoked {
                return Err(invalid(
                    "withdrawn arm grant is no longer revoked; refuse to treat it as withdrawn",
                ));
            }
            let asset_doc = ai_asset::read_snapshot(conn, &binding.asset, false)?;
            ai_asset::validate_editor(conn, &binding.asset.document_id, &asset_doc["editor_json"])?;
            if admit_binding(conn, binding, &plan.trial_id, now).is_ok() {
                return Err(invalid(
                    "withdrawn arm binding now authorizes a packet; refuse to treat it as withheld",
                ));
            }
            Ok(())
        }
    }
}

fn validate_metrics(metrics: &TrialMetrics) -> Result<(), BenchmarkError> {
    let counts = [
        metrics.citations.correct,
        metrics.citations.incorrect,
        metrics.citations.missing,
    ];
    if counts.iter().any(|c| *c > 100_000) {
        return Err(invalid(
            "benchmark citation counts exceed the bounded limit",
        ));
    }
    Ok(())
}

fn validate_usage(usage: &Usage) -> Result<(), BenchmarkError> {
    if usage.input_tokens > 1_000_000_000
        || usage.output_tokens > 1_000_000_000
        || usage.cost_micros.is_some_and(|c| c > 1_000_000_000_000)
        || usage.latency_ms > 86_400_000
    {
        return Err(invalid(
            "benchmark usage/cost/latency exceeds the bounded limits",
        ));
    }
    Ok(())
}

fn validate_fixture_outcome(outcome: &FixtureOutcome) -> Result<(), BenchmarkError> {
    match outcome.status {
        TrialStatus::Completed => {
            if outcome.metrics.is_none() || outcome.usage.is_none() {
                return Err(invalid(
                    "a completed fixture outcome needs metrics and usage/latency",
                ));
            }
            if outcome.failure.is_some() {
                return Err(invalid(
                    "a completed fixture outcome cannot carry a failure note",
                ));
            }
        }
        TrialStatus::Failed => {
            if !outcome
                .failure
                .as_deref()
                .is_some_and(|f| nonblank(f, 4096))
            {
                return Err(invalid(
                    "a failed fixture outcome must record a bounded failure reason",
                ));
            }
            if outcome.metrics.is_some() {
                return Err(invalid(
                    "a failed fixture outcome cannot also claim measured metrics",
                ));
            }
        }
        TrialStatus::Planned | TrialStatus::Blocked => {
            return Err(invalid(
                "fixture outcomes may only be completed or failed; blocked is recorded as NOT_INVOKED",
            ));
        }
    }
    if let Some(metrics) = &outcome.metrics {
        validate_metrics(metrics)?;
    }
    if let Some(usage) = &outcome.usage {
        validate_usage(usage)?;
    }
    Ok(())
}

/// Record a synthetic-fixture outcome for a planned trial. This exercises the
/// same authorization re-check as a real late result; it is NOT model evidence,
/// so the stored `model_execution` is always `SYNTHETIC_FIXTURE`.
///
/// Refusals: an already-terminal trial is read-only; a changed restore epoch; a
/// revoked, expired, fenced or superseded grant; a changed object/version; or a
/// packet digest that differs from the frozen plan. On refusal nothing is
/// written and the original plan stays readable.
pub fn record_synthetic_fixture(
    conn: &mut Connection,
    trial_id: &str,
    outcome: &FixtureOutcome,
    now: u64,
) -> Result<Value, BenchmarkError> {
    if !token(trial_id) {
        return Err(invalid("benchmark trial id must be a bounded ASCII token"));
    }
    validate_fixture_outcome(outcome)?;
    ensure_schema(conn)?;
    let tx = conn.savepoint()?;
    let row = load_trial_row(&tx, trial_id)?.ok_or(BenchmarkError::NotFound)?;
    if row.status != TrialStatus::Planned {
        return Err(conflict(
            "benchmark trial is already terminal and read-only",
        ));
    }
    recheck_authorization(&tx, &row.plan, now)?;
    let outcome_json = json!({
        "model_execution": ModelExecution::SyntheticFixture,
        "metrics": outcome.metrics,
        "usage": outcome.usage
    })
    .to_string();
    let changed = tx.execute(
        "UPDATE benchmark_trials SET status=?1, model_execution='SYNTHETIC_FIXTURE', outcome_json=?2,
             failure=?3, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE trial_id=?4 AND status='planned'",
        rusqlite::params![outcome.status.as_str(), outcome_json, outcome.failure, trial_id],
    )?;
    if changed != 1 {
        return Err(conflict(
            "benchmark trial changed concurrently and can no longer accept an outcome",
        ));
    }
    let stored = load_trial_row(&tx, trial_id)?.ok_or(BenchmarkError::NotFound)?;
    let mut value = trial_json(&tx, &stored)?;
    value["duplicate"] = json!(false);
    tx.commit()?;
    Ok(value)
}

/// Close a planned trial as `blocked` with `model_execution: NOT_INVOKED`. This
/// records that no measurement exists (e.g. the owned model route is not
/// configured or authorization was withdrawn before any call). It writes no
/// metrics and remains valid after a grant is revoked, provided the workspace
/// authorization epoch has not changed.
pub fn record_not_invoked_outcome(
    conn: &mut Connection,
    trusted_actor: &str,
    trial_id: &str,
    failure: &str,
    // Kept for signature symmetry with the expiry-aware writers. Closing a trial
    // as NOT_INVOKED writes no measurement and needs no expiry check; only the
    // workspace authorization epoch must still match the frozen plan.
    _now: u64,
) -> Result<Value, BenchmarkError> {
    if trusted_actor != "human" {
        return Err(BenchmarkError::Forbidden(
            "recording a NOT_INVOKED trial outcome requires a trusted human actor",
        ));
    }
    if !token(trial_id) {
        return Err(invalid("benchmark trial id must be a bounded ASCII token"));
    }
    if !nonblank(failure, 4096) {
        return Err(invalid(
            "a NOT_INVOKED outcome requires a bounded failure/blocked reason",
        ));
    }
    ensure_schema(conn)?;
    let tx = conn.savepoint()?;
    let row = load_trial_row(&tx, trial_id)?.ok_or(BenchmarkError::NotFound)?;
    if row.status != TrialStatus::Planned {
        return Err(conflict(
            "benchmark trial is already terminal and read-only",
        ));
    }
    if current_epoch(&tx)? != row.plan.epoch {
        return Err(invalid(
            "workspace authorization epoch changed; a late NOT_INVOKED record cannot be written to an earlier-epoch trial",
        ));
    }
    let outcome_json = json!({
        "model_execution": ModelExecution::NotInvoked,
        "metrics": null,
        "usage": null
    })
    .to_string();
    let changed = tx.execute(
        "UPDATE benchmark_trials SET status='blocked', model_execution='NOT_INVOKED', outcome_json=?1,
             failure=?2, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE trial_id=?3 AND status='planned'",
        rusqlite::params![outcome_json, failure, trial_id],
    )?;
    if changed != 1 {
        return Err(conflict(
            "benchmark trial changed concurrently and can no longer accept an outcome",
        ));
    }
    let stored = load_trial_row(&tx, trial_id)?.ok_or(BenchmarkError::NotFound)?;
    let mut value = trial_json(&tx, &stored)?;
    value["duplicate"] = json!(false);
    tx.commit()?;
    Ok(value)
}

// ---------------------------------------------------------------------------
// Human evaluation + correction delta
// ---------------------------------------------------------------------------

fn validate_human_review(review: &HumanReview) -> Result<(), BenchmarkError> {
    if !token(&review.review_id)
        || !token(&review.trial_id)
        || !nonblank(&review.reviewer, 128)
        || !nonblank(&review.basis, 16_384)
    {
        return Err(invalid(
            "human review needs bounded review/trial ids, a reviewer annotation and a concrete basis",
        ));
    }
    if let Some(delta) = &review.correction_delta {
        if !nonblank(&delta.correction_basis, 4096) {
            return Err(invalid(
                "correction delta needs an explicit bounded correction basis",
            ));
        }
    }
    Ok(())
}

/// Record an immutable human evaluation of a measured trial, optionally with the
/// before/after difference after a human correction. Not allowed for planned or
/// `NOT_INVOKED` trials; only a trusted human actor may write it.
pub fn record_human_review(
    conn: &mut Connection,
    trusted_actor: &str,
    review: &HumanReview,
) -> Result<Value, BenchmarkError> {
    if trusted_actor != "human" {
        return Err(BenchmarkError::Forbidden(
            "human review requires a trusted human actor; reviewer is annotation only",
        ));
    }
    validate_human_review(review)?;
    ensure_schema(conn)?;
    let tx = conn.savepoint()?;
    let row = load_trial_row(&tx, &review.trial_id)?.ok_or(BenchmarkError::NotFound)?;
    let measured = matches!(row.status, TrialStatus::Completed | TrialStatus::Failed)
        && row.model_execution == ModelExecution::SyntheticFixture;
    if !measured {
        return Err(invalid(
            "human review requires a measured trial outcome; a planned or NOT_INVOKED trial is not a measurement",
        ));
    }
    let body_json =
        serde_json::to_string(review).map_err(|_| invalid("human review serialization failed"))?;
    let sha = hash_str(&body_json);
    let existing: Option<(String, String, String)> = tx
        .query_row(
            "SELECT body_json, content_sha256, recorded_at FROM benchmark_human_reviews WHERE review_id=?1",
            [&review.review_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    if let Some((old_body, old_sha, old_recorded_at)) = existing {
        if old_sha == sha && old_body == body_json {
            let mut value = review_json(review, &sha, &old_recorded_at);
            value["duplicate"] = json!(true);
            tx.commit()?;
            return Ok(value);
        }
        return Err(conflict(
            "review id is already recorded with different content",
        ));
    }
    tx.execute(
        "INSERT INTO benchmark_human_reviews(review_id, trial_id, case_id, body_json, content_sha256)
         VALUES(?1,?2,?3,?4,?5)",
        rusqlite::params![review.review_id, review.trial_id, row.plan.case_id, body_json, sha],
    )?;
    let recorded_at: String = tx.query_row(
        "SELECT recorded_at FROM benchmark_human_reviews WHERE review_id=?1",
        [&review.review_id],
        |r| r.get(0),
    )?;
    let mut value = review_json(review, &sha, &recorded_at);
    value["duplicate"] = json!(false);
    tx.commit()?;
    Ok(value)
}

pub fn list_human_reviews(conn: &Connection, trial_id: &str) -> Result<Value, BenchmarkError> {
    if !token(trial_id) {
        return Err(invalid("benchmark trial id must be a bounded ASCII token"));
    }
    if table_exists(conn, "benchmark_trials")? && load_trial_row(conn, trial_id)?.is_none() {
        return Err(BenchmarkError::NotFound);
    }
    Ok(json!({"items": list_reviews_for_trial(conn, trial_id)?}))
}

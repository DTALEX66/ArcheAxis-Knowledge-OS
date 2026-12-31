//! F09 harmless reproducible experiment records: a frozen definition, explicit
//! units, pinned algorithm version, deterministic local recomputation and
//! append-only result versions in the existing Core workspace.
//!
//! This slice is deliberately small and safe. The only algorithm implemented is
//! a classical fourth-order Runge-Kutta integration of the undamped, nonlinear
//! simple pendulum
//!
//! ```text
//! theta''(t) = -(g / L) * sin(theta(t))
//! ```
//!
//! with explicit SI-normalised inputs (length, gravity, initial angle, initial
//! angular velocity, duration, step), initial conditions, an algorithm identity
//! and version, and a canonical output containing:
//!
//! * the SHA-256 of the complete trajectory (`trajectory_sha256`),
//! * bounded checkpoints at 0 %, 25 %, 50 %, 75 % and 100 % of the steps,
//! * a numeric summary (final state, maximum |theta|, specific energy drift,
//!   small-angle reference period and a period estimated from downward
//!   zero crossings), and
//! * the hashes of the definition (input) and of the output.
//!
//! No network, model, paid service, external solver or professional software is
//! invoked. This is a synthetic public teaching example, not a truth claim about
//! any real-world pendulum.
//!
//! Storage: the two `research_experiment*` tables and their append-only triggers
//! are created on first write (the same on-demand approach the original
//! `machine_tasks` receipt table and the B04 benchmark records use), so no store
//! schema version bump or archive-layout change is involved. Consequence: the
//! JSONL archive export (`archeaxis-archive::EXPORT_TABLES`) does not yet name
//! these tables; the online whole-database workspace backup does copy them. That
//! is an explicit remaining item, not a claimed capability.
//!
//! Verification: every read recomputes the model from the frozen definition and
//! compares the canonical bytes/hashes with what was stored. Tampering or code
//! drift is reported in `verification.issues` and turns `verified` false; it is
//! never hidden by returning only the stored bytes.

use crate::ui_state;
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

pub const EXPERIMENT_SCHEMA: &str = "archeaxis.experiment/v1";
pub const OUTPUT_SCHEMA: &str = "archeaxis.experiment-output/v1";
pub const RESULT_SCHEMA: &str = "archeaxis.experiment-result/v1";
pub const CREATE_SCHEMA: &str = "archeaxis.experiment-create/v1";
pub const RUN_SCHEMA: &str = "archeaxis.experiment-run/v1";
pub const PACK_SCHEMA: &str = "archeaxis.experiment-evidence-pack/v1";
pub const LIST_SCHEMA: &str = "archeaxis.experiment-list/v1";

/// The one model and algorithm version this slice can execute.
pub const MODEL_KIND: &str = "simple_pendulum_nonlinear";
pub const ALGORITHM_ID: &str = "pendulum.rk4";
pub const ALGORITHM_VERSION: u32 = 1;
pub const CANONICAL_UNITS: &str = "SI";
/// Byte layout hashed into `trajectory_sha256`; language-independent on purpose.
pub const TRAJECTORY_ENCODING: &str =
    "u32_be_step_index_then_f64_be_ieee754_bits_t_s_theta_rad_omega_rad_s_per_sample";
pub const MAX_STEPS: u32 = 10_000;
pub const MAX_RESULT_VERSIONS: u32 = 64;
pub const MAX_TITLE_CHARS: usize = 200;
pub const MAX_NOTE_BYTES: usize = 4096;
pub const MAX_LIST_ITEMS: usize = 100;

const LENGTH_UNITS: &[(&str, f64)] = &[("m", 1.0), ("cm", 0.01), ("mm", 0.001), ("km", 1000.0)];
const GRAVITY_UNITS: &[(&str, f64)] = &[("m/s^2", 1.0), ("m/s2", 1.0)];
const ANGLE_UNITS: &[(&str, f64)] = &[("rad", 1.0), ("deg", 0.017453292519943295)];
const ANGULAR_VELOCITY_UNITS: &[(&str, f64)] = &[("rad/s", 1.0), ("deg/s", 0.017453292519943295)];
const DURATION_UNITS: &[(&str, f64)] = &[("s", 1.0), ("ms", 0.001), ("min", 60.0)];
const STEP_UNITS: &[(&str, f64)] = &[("s", 1.0), ("ms", 0.001)];

const MAX_LENGTH_M: f64 = 1.0e6;
const MAX_GRAVITY_M_S2: f64 = 1.0e6;
const MAX_ABS_ANGLE_RAD: f64 = 1.0e4;
const MAX_ABS_ANGULAR_VELOCITY_RAD_S: f64 = 1.0e4;
const MAX_DURATION_S: f64 = 1.0e5;

/// Domain-level refusals. The API projection maps these to HTTP status codes.
#[derive(Debug)]
pub enum ExperimentError {
    /// `code` is the stable machine-readable reason; `field` names the input.
    Invalid {
        code: &'static str,
        field: Option<&'static str>,
    },
    Conflict(&'static str),
    NotFound,
    Storage,
}

impl ExperimentError {
    /// Catalog-style status code used by the HTTP projection.
    pub fn aak_code(&self) -> &'static str {
        match self {
            Self::Invalid { .. } => "AAK-EXP-001",
            Self::NotFound => "AAK-EXP-002",
            Self::Conflict(_) => "AAK-EXP-003",
            Self::Storage => "AAK-EXP-006",
        }
    }
    /// Stable machine-readable reason.
    pub fn reason(&self) -> &'static str {
        match self {
            Self::Invalid { code, .. } => code,
            Self::NotFound => "experiment_not_found",
            Self::Conflict(reason) => reason,
            Self::Storage => "experiment_storage_unavailable",
        }
    }
    pub fn field(&self) -> Option<&'static str> {
        match self {
            Self::Invalid { field, .. } => *field,
            _ => None,
        }
    }
}

fn invalid(code: &'static str, field: Option<&'static str>) -> ExperimentError {
    ExperimentError::Invalid { code, field }
}

// ---------------------------------------------------------------------------
// Wire request shapes
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Quantity {
    pub value: f64,
    pub unit: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PendulumInputs {
    pub length: Quantity,
    pub gravity: Quantity,
    pub initial_angle: Quantity,
    pub initial_angular_velocity: Quantity,
    pub duration: Quantity,
    pub step: Quantity,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Algorithm {
    pub id: String,
    pub version: u32,
}

/// Request to freeze one experiment definition.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ExperimentRequest {
    pub schema: String,
    pub experiment_id: String,
    pub workspace_id: String,
    pub restore_epoch: String,
    pub title: String,
    #[serde(default)]
    pub note: String,
    pub algorithm: Algorithm,
    pub inputs: PendulumInputs,
}

/// Request to recompute and append one result version from the frozen definition.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RunRequest {
    pub experiment_id: String,
    pub run_id: String,
    pub workspace_id: String,
    pub restore_epoch: String,
    pub definition_sha256: String,
}

/// Request to read one evidence pack (experiment + all result versions + checks).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ReadRequest {
    pub experiment_id: String,
}

/// Request to list experiments frozen under the current workspace and epoch.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ListRequest {
    pub workspace_id: String,
    pub restore_epoch: String,
}

// ---------------------------------------------------------------------------
// Frozen definition (canonical normalised form)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SiQuantity {
    /// Exactly what the caller submitted; kept for provenance.
    pub submitted_value: f64,
    pub submitted_unit: String,
    /// The validated value normalised to the canonical SI unit.
    pub si_value: f64,
    pub si_unit: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DefinitionInputs {
    pub length: SiQuantity,
    pub gravity: SiQuantity,
    pub initial_angle: SiQuantity,
    pub initial_angular_velocity: SiQuantity,
    pub duration: SiQuantity,
    pub step: SiQuantity,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Definition {
    pub schema: String,
    pub experiment_id: String,
    pub title: String,
    pub note: String,
    pub model: String,
    pub algorithm: Algorithm,
    pub canonical_units: String,
    pub inputs: DefinitionInputs,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Sample {
    pub step_index: u32,
    pub t_s: f64,
    pub theta_rad: f64,
    pub omega_rad_s: f64,
}

// ---------------------------------------------------------------------------
// Validation, unit normalisation and recomputation
// ---------------------------------------------------------------------------

fn token(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 128
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.'))
}

fn hex64(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn hash_hex(text: &str) -> String {
    hex::encode(Sha256::digest(text.as_bytes()))
}

/// Compact canonical JSON: UTF-8, no insignificant whitespace, object keys
/// sorted lexicographically (serde_json's `Map` is a `BTreeMap`), numbers in
/// the shortest round-trip form emitted by `serde_json`.
fn canonical_json(value: &Value) -> Result<String, ExperimentError> {
    serde_json::to_string(value).map_err(|_| ExperimentError::Storage)
}

fn convert(
    field: &'static str,
    quantity: &Quantity,
    canonical_unit: &'static str,
    table: &[(&'static str, f64)],
) -> Result<SiQuantity, ExperimentError> {
    if quantity.unit.trim().is_empty() {
        return Err(invalid("missing_unit", Some(field)));
    }
    if quantity.unit != quantity.unit.trim() {
        return Err(invalid("unit_mismatch", Some(field)));
    }
    if !quantity.value.is_finite() {
        return Err(invalid("non_finite_value", Some(field)));
    }
    let Some((_, factor)) = table.iter().find(|(unit, _)| *unit == quantity.unit) else {
        return Err(invalid("unit_mismatch", Some(field)));
    };
    let converted = quantity.value * factor;
    if !converted.is_finite() {
        return Err(invalid("non_finite_value", Some(field)));
    }
    // Normalise negative zero so the canonical definition hash is unambiguous.
    let submitted_value = if quantity.value == 0.0 {
        0.0
    } else {
        quantity.value
    };
    let si_value = if converted == 0.0 { 0.0 } else { converted };
    Ok(SiQuantity {
        submitted_value,
        submitted_unit: quantity.unit.clone(),
        si_value,
        si_unit: canonical_unit.to_string(),
    })
}

fn require_positive(
    field: &'static str,
    quantity: &SiQuantity,
    max: f64,
) -> Result<f64, ExperimentError> {
    if !quantity.si_value.is_finite() || quantity.si_value <= 0.0 || quantity.si_value > max {
        return Err(invalid("input_out_of_range", Some(field)));
    }
    Ok(quantity.si_value)
}

fn require_abs(
    field: &'static str,
    quantity: &SiQuantity,
    max: f64,
) -> Result<f64, ExperimentError> {
    if !quantity.si_value.is_finite() || quantity.si_value.abs() > max {
        return Err(invalid("input_out_of_range", Some(field)));
    }
    Ok(quantity.si_value)
}

/// Convert `duration_s` / `step_s` into a bounded integer step count. The step
/// must divide the duration to floating-point tolerance; silently stretching the
/// last step would change the experiment.
pub fn step_count(duration_s: f64, step_s: f64) -> Result<u32, ExperimentError> {
    if !duration_s.is_finite() || duration_s <= 0.0 || duration_s > MAX_DURATION_S {
        return Err(invalid("input_out_of_range", Some("duration")));
    }
    if !step_s.is_finite() || step_s <= 0.0 || step_s > duration_s {
        return Err(invalid("input_out_of_range", Some("step")));
    }
    let ratio = duration_s / step_s;
    let rounded = ratio.round();
    if !ratio.is_finite() || (ratio - rounded).abs() > 1.0e-6 * ratio.max(1.0) {
        return Err(invalid("step_does_not_divide_duration", Some("step")));
    }
    if !(1.0..=MAX_STEPS as f64).contains(&rounded) {
        return Err(invalid("step_count_out_of_range", Some("step")));
    }
    Ok(rounded as u32)
}

/// Validate a request and build the canonical frozen definition (normalised to
/// SI). Pure; no database access.
pub fn validate(request: &ExperimentRequest) -> Result<Definition, ExperimentError> {
    if request.schema != EXPERIMENT_SCHEMA {
        return Err(invalid("unsupported_schema", Some("schema")));
    }
    if !token(&request.experiment_id) {
        return Err(invalid("invalid_experiment_id", Some("experiment_id")));
    }
    if !token(&request.workspace_id) {
        return Err(invalid("invalid_workspace_id", Some("workspace_id")));
    }
    if !token(&request.restore_epoch) {
        return Err(invalid("invalid_restore_epoch", Some("restore_epoch")));
    }
    let title = request.title.trim();
    if title.is_empty()
        || title.chars().count() > MAX_TITLE_CHARS
        || title.chars().any(char::is_control)
    {
        return Err(invalid("invalid_title", Some("title")));
    }
    if request.note.len() > MAX_NOTE_BYTES {
        return Err(invalid("note_too_long", Some("note")));
    }
    if request.algorithm.id != ALGORITHM_ID {
        return Err(invalid("unsupported_algorithm", Some("algorithm.id")));
    }
    if request.algorithm.version != ALGORITHM_VERSION {
        return Err(invalid(
            "unsupported_algorithm_version",
            Some("algorithm.version"),
        ));
    }
    let inputs = &request.inputs;
    let length = convert("length", &inputs.length, "m", LENGTH_UNITS)?;
    let gravity = convert("gravity", &inputs.gravity, "m/s^2", GRAVITY_UNITS)?;
    let initial_angle = convert("initial_angle", &inputs.initial_angle, "rad", ANGLE_UNITS)?;
    let initial_angular_velocity = convert(
        "initial_angular_velocity",
        &inputs.initial_angular_velocity,
        "rad/s",
        ANGULAR_VELOCITY_UNITS,
    )?;
    let duration = convert("duration", &inputs.duration, "s", DURATION_UNITS)?;
    let step = convert("step", &inputs.step, "s", STEP_UNITS)?;
    require_positive("length", &length, MAX_LENGTH_M)?;
    require_positive("gravity", &gravity, MAX_GRAVITY_M_S2)?;
    require_abs("initial_angle", &initial_angle, MAX_ABS_ANGLE_RAD)?;
    require_abs(
        "initial_angular_velocity",
        &initial_angular_velocity,
        MAX_ABS_ANGULAR_VELOCITY_RAD_S,
    )?;
    let duration_s = require_positive("duration", &duration, MAX_DURATION_S)?;
    let step_s = require_positive("step", &step, MAX_DURATION_S)?;
    step_count(duration_s, step_s)?;
    Ok(Definition {
        schema: EXPERIMENT_SCHEMA.to_string(),
        experiment_id: request.experiment_id.clone(),
        title: title.to_string(),
        note: request.note.clone(),
        model: MODEL_KIND.to_string(),
        algorithm: request.algorithm.clone(),
        canonical_units: CANONICAL_UNITS.to_string(),
        inputs: DefinitionInputs {
            length,
            gravity,
            initial_angle,
            initial_angular_velocity,
            duration,
            step,
        },
    })
}

/// Recompute the trajectory and the canonical output from a frozen definition.
/// Returns the output object and its canonical JSON bytes. Pure, deterministic,
/// local and bounded (`MAX_STEPS`).
pub fn compute(definition: &Definition) -> Result<(Value, String), ExperimentError> {
    if definition.schema != EXPERIMENT_SCHEMA
        || definition.model != MODEL_KIND
        || definition.algorithm.id != ALGORITHM_ID
        || definition.algorithm.version != ALGORITHM_VERSION
        || definition.canonical_units != CANONICAL_UNITS
    {
        return Err(invalid("unsupported_algorithm", Some("algorithm")));
    }
    let inputs = &definition.inputs;
    let length = require_positive("length", &inputs.length, MAX_LENGTH_M)?;
    let gravity = require_positive("gravity", &inputs.gravity, MAX_GRAVITY_M_S2)?;
    let theta0 = require_abs("initial_angle", &inputs.initial_angle, MAX_ABS_ANGLE_RAD)?;
    let omega0 = require_abs(
        "initial_angular_velocity",
        &inputs.initial_angular_velocity,
        MAX_ABS_ANGULAR_VELOCITY_RAD_S,
    )?;
    let duration_s = require_positive("duration", &inputs.duration, MAX_DURATION_S)?;
    let step_s = require_positive("step", &inputs.step, MAX_DURATION_S)?;
    let steps = step_count(duration_s, step_s)?;

    // theta'' = -(g / L) * sin(theta); classical RK4 with step h.
    let k = gravity / length;
    let h = step_s;
    let mut theta = theta0;
    let mut omega = omega0;
    let mut trajectory: Vec<Sample> = Vec::with_capacity(steps as usize + 1);
    trajectory.push(Sample {
        step_index: 0,
        t_s: 0.0,
        theta_rad: theta,
        omega_rad_s: omega,
    });
    let mut max_abs_theta = theta.abs();
    for index in 1..=steps {
        let k1t = omega;
        let k1w = -k * theta.sin();
        let k2t = omega + 0.5 * h * k1w;
        let k2w = -k * (theta + 0.5 * h * k1t).sin();
        let k3t = omega + 0.5 * h * k2w;
        let k3w = -k * (theta + 0.5 * h * k2t).sin();
        let k4t = omega + h * k3w;
        let k4w = -k * (theta + h * k3t).sin();
        theta += h / 6.0 * (k1t + 2.0 * k2t + 2.0 * k3t + k4t);
        omega += h / 6.0 * (k1w + 2.0 * k2w + 2.0 * k3w + k4w);
        if !theta.is_finite() || !omega.is_finite() {
            return Err(invalid("numeric_overflow", Some("step")));
        }
        max_abs_theta = max_abs_theta.max(theta.abs());
        trajectory.push(Sample {
            step_index: index,
            t_s: index as f64 * h,
            theta_rad: theta,
            omega_rad_s: omega,
        });
    }

    // Specific mechanical energy per unit mass: 0.5*L^2*omega^2 + g*L*(1-cos(theta)).
    // 1 - cos(theta) is evaluated as 2*sin(theta/2)^2 to avoid cancellation.
    let potential = |angle: f64| gravity * length * 2.0 * (0.5 * angle).sin().powi(2);
    let energy_initial = 0.5 * length * length * omega0 * omega0 + potential(theta0);
    let energy_final = 0.5 * length * length * omega * omega + potential(theta);
    let energy_drift = energy_final - energy_initial;
    let energy_relative_drift = if energy_initial.abs() > 1.0e-15 {
        energy_drift.abs() / energy_initial.abs()
    } else {
        energy_drift.abs()
    };

    // Downward zero crossings (theta >= 0 then theta < 0), linearly interpolated.
    // A period is the mean spacing between consecutive downward crossings.
    let mut crossings: Vec<f64> = Vec::new();
    for pair in trajectory.windows(2) {
        let (a, b) = (&pair[0], &pair[1]);
        if a.theta_rad >= 0.0 && b.theta_rad < 0.0 {
            let span = a.theta_rad - b.theta_rad;
            let fraction = if span > 0.0 { a.theta_rad / span } else { 0.0 };
            crossings.push(a.t_s + fraction * (b.t_s - a.t_s));
        }
    }
    let small_angle_period = 2.0 * std::f64::consts::PI * (length / gravity).sqrt();
    let period_estimate = if crossings.len() >= 2 {
        let diffs: Vec<f64> = crossings.windows(2).map(|w| w[1] - w[0]).collect();
        let mean = diffs.iter().sum::<f64>() / diffs.len() as f64;
        (mean.is_finite() && mean > 0.0).then_some(mean)
    } else {
        None
    };
    let period_relative_difference =
        period_estimate.map(|estimate| (estimate - small_angle_period) / small_angle_period);

    // Trajectory digest over fixed-width IEEE-754 bit patterns rather than JSON
    // text, so an independent implementation in another language can reproduce
    // it without matching this crate's float-to-text formatting. For each sample
    // in step order: step_index as big-endian u32, then t_s, theta_rad and
    // omega_rad_s as big-endian f64 bit patterns (28 bytes per sample).
    let mut trajectory_hasher = Sha256::new();
    for sample in &trajectory {
        trajectory_hasher.update(sample.step_index.to_be_bytes());
        trajectory_hasher.update(sample.t_s.to_bits().to_be_bytes());
        trajectory_hasher.update(sample.theta_rad.to_bits().to_be_bytes());
        trajectory_hasher.update(sample.omega_rad_s.to_bits().to_be_bytes());
    }
    let trajectory_sha256 = hex::encode(trajectory_hasher.finalize());

    // Bounded checkpoints at 0%, 25%, 50%, 75% and 100% of the steps.
    let mut indices = vec![0u32];
    for numerator in 1..4u32 {
        indices.push(steps * numerator / 4);
    }
    indices.push(steps);
    indices.sort_unstable();
    indices.dedup();
    let checkpoints: Vec<Value> = indices
        .iter()
        .map(|index| {
            let sample = &trajectory[*index as usize];
            json!({
                "step_index": sample.step_index,
                "t_s": sample.t_s,
                "theta_rad": sample.theta_rad,
                "omega_rad_s": sample.omega_rad_s,
            })
        })
        .collect();

    let output = json!({
        "schema": OUTPUT_SCHEMA,
        "model": MODEL_KIND,
        "algorithm": definition.algorithm,
        "canonical_units": CANONICAL_UNITS,
        "step_count": steps,
        "duration_s": duration_s,
        "step_s": step_s,
        "trajectory_sha256": trajectory_sha256,
        "trajectory_encoding": TRAJECTORY_ENCODING,
        "checkpoints": checkpoints,
        "summary": {
            "step_count": steps,
            "final_theta_rad": theta,
            "final_omega_rad_s": omega,
            "max_abs_theta_rad": max_abs_theta,
            "specific_energy_initial_j_per_kg": energy_initial,
            "specific_energy_final_j_per_kg": energy_final,
            "specific_energy_drift_j_per_kg": energy_drift,
            "specific_energy_relative_drift": energy_relative_drift,
            "small_angle_period_s": small_angle_period,
            "period_estimate_s": period_estimate,
            "period_estimate_method": "downward_zero_crossing_linear_interpolation_mean_spacing",
            "period_relative_difference_from_small_angle": period_relative_difference,
            "zero_crossing_count": crossings.len(),
        },
    });
    let output_json = canonical_json(&output)?;
    Ok((output, output_json))
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

const SCHEMA_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS research_experiments (
    experiment_id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    restore_epoch TEXT NOT NULL,
    definition_json TEXT NOT NULL,
    definition_sha256 TEXT NOT NULL,
    algorithm_id TEXT NOT NULL,
    algorithm_version INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS research_experiment_results (
    experiment_id TEXT NOT NULL REFERENCES research_experiments(experiment_id),
    version INTEGER NOT NULL CHECK(version > 0),
    run_id TEXT NOT NULL UNIQUE,
    definition_sha256 TEXT NOT NULL,
    output_json TEXT NOT NULL,
    output_sha256 TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY(experiment_id, version)
);
CREATE INDEX IF NOT EXISTS research_experiment_results_experiment
    ON research_experiment_results(experiment_id, version);
CREATE TRIGGER IF NOT EXISTS research_experiments_no_update
    BEFORE UPDATE ON research_experiments BEGIN
        SELECT RAISE(ABORT, 'experiment definitions are append-only');
    END;
CREATE TRIGGER IF NOT EXISTS research_experiments_no_delete
    BEFORE DELETE ON research_experiments BEGIN
        SELECT RAISE(ABORT, 'experiment definitions are append-only');
    END;
CREATE TRIGGER IF NOT EXISTS research_experiment_results_no_update
    BEFORE UPDATE ON research_experiment_results BEGIN
        SELECT RAISE(ABORT, 'experiment results are append-only');
    END;
CREATE TRIGGER IF NOT EXISTS research_experiment_results_no_delete
    BEFORE DELETE ON research_experiment_results BEGIN
        SELECT RAISE(ABORT, 'experiment results are append-only');
    END;
"#;

fn table_exists(conn: &Connection, table: &str) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1)",
        [table],
        |row| row.get(0),
    )
}

fn ensure_schema(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(SCHEMA_SQL)
}

fn is_constraint(error: &rusqlite::Error) -> bool {
    matches!(
        error,
        rusqlite::Error::SqliteFailure(code, _)
            if code.code == rusqlite::ErrorCode::ConstraintViolation
    )
}

fn boundary() -> Value {
    json!({
        "network": "not_used",
        "paid_model": "not_invoked",
        "external_solver": "not_invoked",
        "professional_software": "not_invoked",
        "execution": "local_deterministic_rust_f64_rk4",
        "domain": "harmless_synthetic_pendulum_teaching_example",
    })
}

#[derive(Debug, Clone)]
struct StoredExperiment {
    experiment_id: String,
    workspace_id: String,
    restore_epoch: String,
    definition_json: String,
    definition_sha256: String,
    algorithm_id: String,
    algorithm_version: u32,
    created_at: String,
}

struct StoredResult {
    experiment_id: String,
    version: u32,
    run_id: String,
    definition_sha256: String,
    output_json: String,
    output_sha256: String,
    created_at: String,
}

fn load_experiment(
    conn: &Connection,
    experiment_id: &str,
) -> Result<Option<StoredExperiment>, ExperimentError> {
    conn.query_row(
        "SELECT experiment_id, workspace_id, restore_epoch, definition_json,
                definition_sha256, algorithm_id, algorithm_version, created_at
           FROM research_experiments WHERE experiment_id = ?1",
        [experiment_id],
        |row| {
            Ok(StoredExperiment {
                experiment_id: row.get(0)?,
                workspace_id: row.get(1)?,
                restore_epoch: row.get(2)?,
                definition_json: row.get(3)?,
                definition_sha256: row.get(4)?,
                algorithm_id: row.get(5)?,
                algorithm_version: row.get(6)?,
                created_at: row.get(7)?,
            })
        },
    )
    .optional()
    .map_err(|_| ExperimentError::Storage)
}

fn load_results(
    conn: &Connection,
    experiment_id: &str,
) -> Result<Vec<StoredResult>, ExperimentError> {
    if !table_exists(conn, "research_experiment_results").map_err(|_| ExperimentError::Storage)? {
        return Ok(Vec::new());
    }
    let mut statement = conn
        .prepare(
            "SELECT experiment_id, version, run_id, definition_sha256, output_json,
                    output_sha256, created_at
               FROM research_experiment_results
              WHERE experiment_id = ?1 ORDER BY version ASC",
        )
        .map_err(|_| ExperimentError::Storage)?;
    let rows = statement
        .query_map([experiment_id], |row| {
            Ok(StoredResult {
                experiment_id: row.get(0)?,
                version: row.get(1)?,
                run_id: row.get(2)?,
                definition_sha256: row.get(3)?,
                output_json: row.get(4)?,
                output_sha256: row.get(5)?,
                created_at: row.get(6)?,
            })
        })
        .map_err(|_| ExperimentError::Storage)?;
    let mut results = Vec::new();
    for row in rows {
        results.push(row.map_err(|_| ExperimentError::Storage)?);
    }
    Ok(results)
}

fn current_scope(conn: &Connection) -> Result<(String, String), ExperimentError> {
    let workspace = ui_state::workspace_id(conn).map_err(|_| ExperimentError::Storage)?;
    let epoch = ui_state::machine_execution_epoch(conn).map_err(|_| ExperimentError::Storage)?;
    Ok((workspace, epoch))
}

fn experiment_record(row: &StoredExperiment, scope_current: bool) -> Value {
    let definition: Value = serde_json::from_str(&row.definition_json).unwrap_or(Value::Null);
    json!({
        "schema": EXPERIMENT_SCHEMA,
        "experiment_id": row.experiment_id,
        "workspace_id": row.workspace_id,
        "restore_epoch": row.restore_epoch,
        "title": definition.get("title").cloned().unwrap_or(Value::Null),
        "definition": definition,
        "definition_canonical_json": row.definition_json,
        "definition_sha256": row.definition_sha256,
        "algorithm": {"id": row.algorithm_id, "version": row.algorithm_version},
        "canonical_units": CANONICAL_UNITS,
        "scope_current": scope_current,
        "created_at": row.created_at,
    })
}

/// Build the evidence pack: frozen experiment, every result version and an
/// independent recomputation check. Read-only: never creates tables or rows.
fn build_pack(conn: &Connection, experiment_id: &str) -> Result<Value, ExperimentError> {
    let Some(experiment) = load_experiment(conn, experiment_id)? else {
        return Err(ExperimentError::NotFound);
    };
    let results = load_results(conn, experiment_id)?;
    let (owner_workspace, owner_epoch) = current_scope(conn)?;
    let scope_current =
        experiment.workspace_id == owner_workspace && experiment.restore_epoch == owner_epoch;

    let mut issues: Vec<Value> = Vec::new();
    let definition_hash_valid =
        hash_hex(&experiment.definition_json) == experiment.definition_sha256;
    if !definition_hash_valid {
        issues.push(json!({"version": null, "issue": "definition_hash_mismatch"}));
    }
    let parsed_definition: Option<Definition> =
        serde_json::from_str(&experiment.definition_json).ok();
    let definition_canonical = match serde_json::from_str::<Value>(&experiment.definition_json) {
        Ok(value) => {
            canonical_json(&value).ok().as_deref() == Some(experiment.definition_json.as_str())
        }
        Err(_) => false,
    };
    if !definition_canonical {
        issues.push(json!({"version": null, "issue": "definition_json_not_canonical"}));
    }
    let identity_ok = parsed_definition
        .as_ref()
        .is_some_and(|value| value.experiment_id == experiment.experiment_id);
    if parsed_definition.is_none() {
        issues.push(json!({"version": null, "issue": "definition_not_parseable"}));
    } else if !identity_ok {
        issues.push(json!({"version": null, "issue": "definition_identity_mismatch"}));
    }
    // Recomputation is attempted even when the stored hash is wrong, so the pack
    // shows the difference instead of only refusing to answer.
    let recomputed: Option<(Value, String)> = parsed_definition
        .as_ref()
        .and_then(|value| compute(value).ok());
    if recomputed.is_none() {
        issues.push(json!({"version": null, "issue": "recomputation_rejected"}));
    }
    let recomputed_output_sha256 = recomputed.as_ref().map(|(_, json)| hash_hex(json));
    let recomputed_trajectory_sha256 = recomputed
        .as_ref()
        .and_then(|(output, _)| output["trajectory_sha256"].as_str().map(str::to_string));
    let definition_ok = definition_hash_valid
        && definition_canonical
        && identity_ok
        && parsed_definition.is_some()
        && recomputed.is_some();

    let mut result_items: Vec<Value> = Vec::with_capacity(results.len());
    let mut all_hash_valid = true;
    let mut all_recompute = true;
    let mut all_verified = true;
    let mut hashes: Vec<String> = Vec::new();
    let mut versions: Vec<u32> = Vec::new();
    for result in &results {
        let version = result.version;
        versions.push(version);
        hashes.push(result.output_sha256.clone());
        let mut ok = true;
        let output_hash_valid = hash_hex(&result.output_json) == result.output_sha256;
        if !output_hash_valid {
            ok = false;
            all_hash_valid = false;
            issues.push(json!({"version": version, "issue": "stored_output_hash_mismatch"}));
        }
        let definition_column_valid = result.definition_sha256 == experiment.definition_sha256;
        if !definition_column_valid {
            ok = false;
            issues.push(json!({"version": version, "issue": "result_definition_sha256_mismatch"}));
        }
        let parsed_output: Option<Value> = serde_json::from_str(&result.output_json).ok();
        let output_canonical = match &parsed_output {
            Some(value) => {
                canonical_json(value).ok().as_deref() == Some(result.output_json.as_str())
            }
            None => false,
        };
        if parsed_output.is_none() {
            ok = false;
            issues.push(json!({"version": version, "issue": "stored_output_not_json"}));
        } else if !output_canonical {
            ok = false;
            issues.push(json!({"version": version, "issue": "output_json_not_canonical"}));
        }
        let recompute_matches = recomputed
            .as_ref()
            .is_some_and(|(_, json)| json.as_str() == result.output_json.as_str());
        if !recompute_matches {
            ok = false;
            all_recompute = false;
            issues.push(json!({"version": version, "issue": "recomputation_mismatch"}));
        }
        let stored_trajectory = parsed_output
            .as_ref()
            .and_then(|output| output["trajectory_sha256"].as_str());
        let trajectory_matches = match (stored_trajectory, recomputed_trajectory_sha256.as_deref())
        {
            (Some(stored), Some(expected)) => stored == expected,
            _ => false,
        };
        if stored_trajectory.is_none() {
            ok = false;
            issues.push(json!({"version": version, "issue": "trajectory_sha256_missing"}));
        } else if !trajectory_matches {
            ok = false;
            issues.push(json!({"version": version, "issue": "trajectory_sha256_mismatch"}));
        }
        let row_ok = ok && output_hash_valid && definition_column_valid;
        all_verified &= row_ok;
        result_items.push(json!({
            "schema": RESULT_SCHEMA,
            "experiment_id": result.experiment_id,
            "version": version,
            "run_id": result.run_id,
            "definition_sha256": result.definition_sha256,
            "output_sha256": result.output_sha256,
            "trajectory_sha256": stored_trajectory,
            "created_at": result.created_at,
            "output": parsed_output.unwrap_or(Value::Null),
            "output_canonical_json": result.output_json,
            "verified": row_ok,
        }));
    }
    let distinct: std::collections::BTreeSet<&str> = hashes.iter().map(String::as_str).collect();
    let distinct_count = distinct.len();
    let same_condition_identical = if versions.len() >= 2 {
        Some(distinct_count == 1 && all_hash_valid && all_recompute)
    } else {
        None
    };
    let verified = definition_ok && all_verified;
    let verification = json!({
        "verified": verified,
        "definition_hash_valid": definition_hash_valid,
        "definition_canonical": definition_canonical,
        "definition_identity_valid": identity_ok,
        "recomputed_output_sha256": recomputed_output_sha256,
        "all_stored_outputs_match_hash": all_hash_valid,
        "all_results_recompute_identically": all_recompute,
        "same_condition_identical": same_condition_identical,
        "distinct_output_sha256_count": distinct_count,
        "result_versions": versions,
        "issues": issues,
        "algorithm": {"id": ALGORITHM_ID, "version": ALGORITHM_VERSION},
        "verification_mode": "core_recompute_canonical_bytes_and_hashes",
    });
    Ok(json!({
        "schema": PACK_SCHEMA,
        "experiment": experiment_record(&experiment, scope_current),
        "results": result_items,
        "verification": verification,
        "scope_current": scope_current,
        "runnable": scope_current,
        "boundary": boundary(),
    }))
}

fn run_envelope(pack: &Value, run_id: &str, duplicate: bool) -> Value {
    let result = pack["results"]
        .as_array()
        .and_then(|items| {
            items
                .iter()
                .find(|item| item["run_id"].as_str() == Some(run_id))
        })
        .cloned()
        .unwrap_or(Value::Null);
    json!({
        "schema": RUN_SCHEMA,
        "experiment_id": pack["experiment"]["experiment_id"],
        "result": result,
        "duplicate": duplicate,
        "scope_current": pack["scope_current"],
        "verification": pack["verification"],
        "boundary": pack["boundary"],
    })
}

// ---------------------------------------------------------------------------
// Public operations
// ---------------------------------------------------------------------------

/// Freeze one experiment definition. Identical replay of the same
/// `experiment_id` returns `duplicate: true`; a different definition under the
/// same id is refused and no row is written.
pub fn create(
    conn: &mut Connection,
    request: &ExperimentRequest,
) -> Result<Value, ExperimentError> {
    let definition = validate(request)?;
    let definition_value =
        serde_json::to_value(&definition).map_err(|_| ExperimentError::Storage)?;
    let definition_json = canonical_json(&definition_value)?;
    let definition_sha256 = hash_hex(&definition_json);
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|_| ExperimentError::Storage)?;
    ensure_schema(&tx).map_err(|_| ExperimentError::Storage)?;
    let (owner_workspace, owner_epoch) = current_scope(&tx)?;
    if request.workspace_id != owner_workspace || request.restore_epoch != owner_epoch {
        return Err(ExperimentError::Conflict("workspace_scope_mismatch"));
    }
    let existing = load_experiment(&tx, &request.experiment_id)?;
    let duplicate = if let Some(row) = existing {
        if row.definition_json != definition_json || row.definition_sha256 != definition_sha256 {
            return Err(ExperimentError::Conflict("experiment_definition_conflict"));
        }
        if row.workspace_id != owner_workspace || row.restore_epoch != owner_epoch {
            return Err(ExperimentError::Conflict("experiment_scope_conflict"));
        }
        true
    } else {
        tx.execute(
            "INSERT INTO research_experiments(experiment_id, workspace_id, restore_epoch,
                    definition_json, definition_sha256, algorithm_id, algorithm_version)
             VALUES(?1,?2,?3,?4,?5,?6,?7)",
            params![
                request.experiment_id,
                owner_workspace,
                owner_epoch,
                definition_json,
                definition_sha256,
                definition.algorithm.id,
                definition.algorithm.version
            ],
        )
        .map_err(|error| {
            if is_constraint(&error) {
                ExperimentError::Conflict("experiment_conflict")
            } else {
                ExperimentError::Storage
            }
        })?;
        false
    };
    let pack = build_pack(&tx, &request.experiment_id)?;
    tx.commit().map_err(|_| ExperimentError::Storage)?;
    Ok(json!({
        "schema": CREATE_SCHEMA,
        "experiment": pack["experiment"],
        "duplicate": duplicate,
        "scope_current": pack["scope_current"],
        "result_versions": pack["verification"]["result_versions"],
        "result_count": pack["results"].as_array().map_or(0, Vec::len),
        "boundary": pack["boundary"],
    }))
}

/// Recompute the frozen definition and append one immutable result version.
/// `run_id` is idempotent: replaying the same `run_id` for the same experiment
/// and definition returns the existing result without adding a version. A run
/// under a stale workspace/epoch, with a mismatched definition hash, or after a
/// restore epoch change is refused and writes nothing.
pub fn run(conn: &mut Connection, request: &RunRequest) -> Result<Value, ExperimentError> {
    if !token(&request.experiment_id) {
        return Err(invalid("invalid_experiment_id", Some("experiment_id")));
    }
    if !token(&request.run_id) {
        return Err(invalid("invalid_run_id", Some("run_id")));
    }
    if !token(&request.workspace_id) {
        return Err(invalid("invalid_workspace_id", Some("workspace_id")));
    }
    if !token(&request.restore_epoch) {
        return Err(invalid("invalid_restore_epoch", Some("restore_epoch")));
    }
    if !hex64(&request.definition_sha256) {
        return Err(invalid(
            "invalid_definition_sha256",
            Some("definition_sha256"),
        ));
    }
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|_| ExperimentError::Storage)?;
    ensure_schema(&tx).map_err(|_| ExperimentError::Storage)?;
    let (owner_workspace, owner_epoch) = current_scope(&tx)?;
    if request.workspace_id != owner_workspace || request.restore_epoch != owner_epoch {
        return Err(ExperimentError::Conflict("workspace_scope_mismatch"));
    }
    let experiment =
        load_experiment(&tx, &request.experiment_id)?.ok_or(ExperimentError::NotFound)?;
    if experiment.workspace_id != owner_workspace || experiment.restore_epoch != owner_epoch {
        return Err(ExperimentError::Conflict("restore_epoch_changed"));
    }
    if request.definition_sha256 != experiment.definition_sha256 {
        return Err(ExperimentError::Conflict("definition_hash_mismatch"));
    }
    if hash_hex(&experiment.definition_json) != experiment.definition_sha256 {
        return Err(ExperimentError::Conflict(
            "stored_definition_integrity_failed",
        ));
    }
    // Idempotent replay of an already recorded run.
    let existing_run: Option<(String, String)> = tx
        .query_row(
            "SELECT experiment_id, definition_sha256 FROM research_experiment_results WHERE run_id=?1",
            [&request.run_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|_| ExperimentError::Storage)?;
    if let Some((existing_experiment, existing_definition)) = existing_run {
        if existing_experiment != request.experiment_id
            || existing_definition != experiment.definition_sha256
        {
            return Err(ExperimentError::Conflict("run_id_conflict"));
        }
        let pack = build_pack(&tx, &request.experiment_id)?;
        return Ok(run_envelope(&pack, &request.run_id, true));
    }
    let definition: Definition = serde_json::from_str(&experiment.definition_json)
        .map_err(|_| ExperimentError::Conflict("stored_definition_corrupt"))?;
    let definition_value: Value = serde_json::from_str(&experiment.definition_json)
        .map_err(|_| ExperimentError::Conflict("stored_definition_corrupt"))?;
    if canonical_json(&definition_value).map_err(|_| ExperimentError::Storage)?
        != experiment.definition_json
    {
        return Err(ExperimentError::Conflict("stored_definition_corrupt"));
    }
    let (_output, output_json) =
        compute(&definition).map_err(|_| ExperimentError::Conflict("recomputation_rejected"))?;
    let output_sha256 = hash_hex(&output_json);
    let next_version: i64 = tx
        .query_row(
            "SELECT COALESCE(MAX(version), 0) + 1 FROM research_experiment_results WHERE experiment_id=?1",
            [&request.experiment_id],
            |row| row.get(0),
        )
        .map_err(|_| ExperimentError::Storage)?;
    if next_version < 1 || next_version > MAX_RESULT_VERSIONS as i64 {
        return Err(ExperimentError::Conflict("result_version_limit_reached"));
    }
    tx.execute(
        "INSERT INTO research_experiment_results(experiment_id, version, run_id,
                definition_sha256, output_json, output_sha256)
         VALUES(?1,?2,?3,?4,?5,?6)",
        params![
            request.experiment_id,
            next_version,
            request.run_id,
            experiment.definition_sha256,
            output_json,
            output_sha256
        ],
    )
    .map_err(|error| {
        if is_constraint(&error) {
            ExperimentError::Conflict("result_version_conflict")
        } else {
            ExperimentError::Storage
        }
    })?;
    let pack = build_pack(&tx, &request.experiment_id)?;
    tx.commit().map_err(|_| ExperimentError::Storage)?;
    Ok(run_envelope(&pack, &request.run_id, false))
}

/// Read the evidence pack for one experiment. Old records remain readable after
/// a restore-epoch change (`scope_current: false`, `runnable: false`); the
/// verification section still reports whether stored bytes match today's
/// recomputation.
pub fn read_pack(conn: &Connection, experiment_id: &str) -> Result<Value, ExperimentError> {
    if !token(experiment_id) {
        return Err(invalid("invalid_experiment_id", Some("experiment_id")));
    }
    if !table_exists(conn, "research_experiments").map_err(|_| ExperimentError::Storage)? {
        return Err(ExperimentError::NotFound);
    }
    build_pack(conn, experiment_id)
}

/// List experiments frozen under the current workspace and restore epoch. A
/// workspace that never wrote an experiment returns an empty list and is not
/// modified by the read.
pub fn list(conn: &Connection, request: &ListRequest) -> Result<Value, ExperimentError> {
    if !token(&request.workspace_id) {
        return Err(invalid("invalid_workspace_id", Some("workspace_id")));
    }
    if !token(&request.restore_epoch) {
        return Err(invalid("invalid_restore_epoch", Some("restore_epoch")));
    }
    let (owner_workspace, owner_epoch) = current_scope(conn)?;
    if request.workspace_id != owner_workspace || request.restore_epoch != owner_epoch {
        return Err(ExperimentError::Conflict("workspace_scope_mismatch"));
    }
    if !table_exists(conn, "research_experiments").map_err(|_| ExperimentError::Storage)? {
        return Ok(json!({
            "schema": LIST_SCHEMA,
            "workspace_id": owner_workspace,
            "restore_epoch": owner_epoch,
            "experiments": [],
            "count": 0,
            "boundary": boundary(),
        }));
    }
    let mut statement = conn
        .prepare(
            "SELECT experiment_id, workspace_id, restore_epoch, definition_json,
                    definition_sha256, algorithm_id, algorithm_version, created_at
               FROM research_experiments
              WHERE workspace_id=?1 AND restore_epoch=?2
              ORDER BY created_at ASC, experiment_id ASC LIMIT ?3",
        )
        .map_err(|_| ExperimentError::Storage)?;
    let rows = statement
        .query_map(
            params![owner_workspace, owner_epoch, MAX_LIST_ITEMS as i64],
            |row| {
                Ok(StoredExperiment {
                    experiment_id: row.get(0)?,
                    workspace_id: row.get(1)?,
                    restore_epoch: row.get(2)?,
                    definition_json: row.get(3)?,
                    definition_sha256: row.get(4)?,
                    algorithm_id: row.get(5)?,
                    algorithm_version: row.get(6)?,
                    created_at: row.get(7)?,
                })
            },
        )
        .map_err(|_| ExperimentError::Storage)?;
    let mut rows = rows;
    let mut experiments: Vec<Value> = Vec::new();
    while let Some(row) = rows.next() {
        let row = row.map_err(|_| ExperimentError::Storage)?;
        let versions: Vec<i64> = if table_exists(conn, "research_experiment_results")
            .map_err(|_| ExperimentError::Storage)?
        {
            let mut version_statement = conn
                .prepare(
                    "SELECT version FROM research_experiment_results WHERE experiment_id=?1 ORDER BY version ASC",
                )
                .map_err(|_| ExperimentError::Storage)?;
            let version_rows = version_statement
                .query_map([&row.experiment_id], |version_row| version_row.get(0))
                .map_err(|_| ExperimentError::Storage)?;
            let mut collected = Vec::new();
            for version in version_rows {
                collected.push(version.map_err(|_| ExperimentError::Storage)?);
            }
            collected
        } else {
            Vec::new()
        };
        let latest_version = versions.last().copied();
        let latest_output: Option<String> = if table_exists(conn, "research_experiment_results")
            .map_err(|_| ExperimentError::Storage)?
            && latest_version.is_some()
        {
            conn.query_row(
                "SELECT output_sha256 FROM research_experiment_results WHERE experiment_id=?1 AND version=?2",
                params![row.experiment_id, latest_version],
                |result_row| result_row.get(0),
            )
            .optional()
            .map_err(|_| ExperimentError::Storage)?
        } else {
            None
        };
        let definition: Value = serde_json::from_str(&row.definition_json).unwrap_or(Value::Null);
        experiments.push(json!({
            "experiment_id": row.experiment_id,
            "title": definition.get("title").cloned().unwrap_or(Value::Null),
            "definition_sha256": row.definition_sha256,
            "algorithm": {"id": row.algorithm_id, "version": row.algorithm_version},
            "result_versions": versions,
            "latest_version": latest_version,
            "latest_output_sha256": latest_output,
            "created_at": row.created_at,
            "scope_current": true,
        }));
    }
    let count = experiments.len();
    Ok(json!({
        "schema": LIST_SCHEMA,
        "workspace_id": owner_workspace,
        "restore_epoch": owner_epoch,
        "experiments": experiments,
        "count": count,
        "truncated": count == MAX_LIST_ITEMS,
        "boundary": boundary(),
    }))
}

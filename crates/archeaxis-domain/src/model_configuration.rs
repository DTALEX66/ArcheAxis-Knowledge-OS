//! Product configuration only. No secret, agent routing, or network side effects.
mod connections;
mod probe;
pub use connections::{Destination, ModelOptions, Provider};
pub use probe::{ModelProbe, ProbeRequest};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
pub const MAX_REVISION: u64 = 9_007_199_254_740_991;
const MAX_BYTES: usize = 512 * 1024;
const KEY: &str = "product_model_configuration_v1";
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Purpose {
    Answer,
    Retest,
    Material,
    Companion,
    DocumentCheck,
    Embedding,
    Rerank,
    SpeechInput,
    SpeechOutput,
    Vision,
    Ocr,
    Course,
    Research,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Lane {
    Fast,
    Deep,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Profile {
    pub endpoint: String,
    pub protocol: String,
    pub model: String,
    pub credential_ref: Option<String>,
    pub max_tokens: u64,
    pub timeout_s: u64,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Binding {
    pub purpose: Purpose,
    pub lane: Lane,
    pub profile_id: String,
}
/// Installed local speech components are separate from language-model credentials.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SpeechSelection {
    pub asr: String,
    pub tts: String,
}
impl SpeechSelection {
    fn valid(&self) -> bool {
        token(&self.asr)
            && self.asr.len() <= 96
            && self.asr.as_bytes()[0].is_ascii_alphanumeric()
            && matches!(
                self.tts.as_str(),
                "installed" | "disabled" | "kokoro-v1_1-zh:zf_001"
            )
    }
}
/// Save-time assignment metadata. The materialized bindings remain the only runtime routing authority.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub struct RoutingPreferences {
    pub main_models: Vec<MainModel>,
    pub rules: Vec<PurposeRule>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MainModel {
    pub lane: Lane,
    pub profile_id: String,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Assignment {
    Inherit,
    Disabled,
    /// Intentionally unbound. A future main-model edit must not repopulate this lane.
    ManualEmpty,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PurposeRule {
    pub purpose: Purpose,
    pub lane: Lane,
    pub assignment: Assignment,
}
pub fn main_purpose(purpose: &Purpose) -> bool {
    matches!(
        purpose,
        Purpose::Answer
            | Purpose::Retest
            | Purpose::Material
            | Purpose::Companion
            | Purpose::Course
            | Purpose::Research
            | Purpose::Vision
            | Purpose::DocumentCheck
    )
}
impl RoutingPreferences {
    fn validate(&self, c: &Configuration) -> rusqlite::Result<()> {
        if self.main_models.len() > 64 || self.rules.len() > 26 {
            return Err(invalid());
        }
        for (i, entry) in self.main_models.iter().enumerate() {
            if !c.profiles.contains_key(&entry.profile_id)
                || self.main_models[..i].contains(entry)
                || ![
                    Purpose::Answer,
                    Purpose::Retest,
                    Purpose::Material,
                    Purpose::Companion,
                    Purpose::Course,
                    Purpose::Research,
                    Purpose::Vision,
                    Purpose::DocumentCheck,
                ]
                .iter()
                .any(|p| c.supports(&entry.profile_id, p))
            {
                return Err(invalid());
            }
        }
        for (i, rule) in self.rules.iter().enumerate() {
            if self.rules[..i]
                .iter()
                .any(|r| r.purpose == rule.purpose && r.lane == rule.lane)
            {
                return Err(invalid());
            }
            let expected = match rule.assignment {
                // Speech uses its own selector. OCR and fast document checks are reserved.
                Assignment::ManualEmpty
                    if matches!(
                        rule.purpose,
                        Purpose::SpeechInput | Purpose::SpeechOutput | Purpose::Ocr
                    ) || (rule.purpose == Purpose::DocumentCheck && rule.lane != Lane::Deep) =>
                {
                    return Err(invalid());
                }
                // Only Disabled changes the error returned by resolve. ManualEmpty
                // has no materialized binding and therefore remains unbound.
                Assignment::Disabled | Assignment::ManualEmpty => None,
                Assignment::Inherit
                    if main_purpose(&rule.purpose)
                        && (rule.purpose != Purpose::DocumentCheck || rule.lane == Lane::Deep) =>
                {
                    self.main_models
                        .iter()
                        .find(|m| {
                            m.lane == rule.lane
                                && c.supports(&m.profile_id, &rule.purpose)
                                && (rule.purpose != Purpose::DocumentCheck
                                    || c.options.contains_key(&m.profile_id))
                        })
                        .map(|m| m.profile_id.as_str())
                }
                Assignment::Inherit => return Err(invalid()),
            };
            let actual = c
                .bindings
                .iter()
                .find(|b| b.purpose == rule.purpose && b.lane == rule.lane)
                .map(|b| b.profile_id.as_str());
            if actual != expected {
                return Err(invalid());
            }
        }
        Ok(())
    }
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Configuration {
    pub workspace_id: String,
    pub restore_epoch: String,
    pub schema: String,
    pub revision: u64,
    pub profiles: BTreeMap<String, Profile>,
    pub bindings: Vec<Binding>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub providers: BTreeMap<String, Provider>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub options: BTreeMap<String, ModelOptions>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speech: Option<SpeechSelection>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub routing: Option<RoutingPreferences>,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Resolved {
    pub workspace_id: String,
    pub restore_epoch: String,
    pub schema: String,
    pub configuration_revision: u64,
    pub configuration_sha256: String,
    pub purpose: Purpose,
    pub lane: Lane,
    pub profile_id: String,
    pub profile: Profile,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provider: Option<Provider>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub options: Option<ModelOptions>,
}
/// Public identity only. Never let a course request provide a transport URL or credential.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CourseProfile {
    pub workspace_id: String,
    pub restore_epoch: String,
    pub revision: u64,
    pub profile_id: String,
}
impl CourseProfile {
    pub fn resolve(&self, conn: &Connection, model: &str) -> rusqlite::Result<Profile> {
        self.resolve_with_options(conn, model)
            .map(|(profile, _)| profile)
    }

    pub fn resolve_with_options(
        &self,
        conn: &Connection,
        model: &str,
    ) -> rusqlite::Result<(Profile, Option<ModelOptions>)> {
        let config = read(conn)?;
        if config.workspace_id != self.workspace_id
            || config.restore_epoch != self.restore_epoch
            || config.revision != self.revision
            || !config.bindings.iter().any(|b| {
                b.purpose == Purpose::Course
                    && b.lane == Lane::Deep
                    && b.profile_id == self.profile_id
            })
        {
            return Err(invalid());
        }
        config
            .profiles
            .get(&self.profile_id)
            .filter(|p| p.model == model && config.is_local_lane(&self.profile_id))
            .map(|p| (p.clone(), config.options.get(&self.profile_id).cloned()))
            .ok_or_else(invalid)
    }
}

fn invalid() -> rusqlite::Error {
    rusqlite::Error::InvalidParameterName("MODEL_CONFIGURATION_INVALID".into())
}
fn token(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 128
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}
/// Configuration syntax only; the execution adapter must additionally reject non-public DNS results.
fn public_https_endpoint(endpoint: &str) -> bool {
    let Some(rest) = endpoint.strip_prefix("https://") else {
        return false;
    };
    if !rest.is_ascii()
        || rest.bytes().any(|b| {
            b.is_ascii_control()
                || b.is_ascii_whitespace()
                || matches!(b, b'@' | b'?' | b'#' | b'\\' | b'%')
        })
    {
        return false;
    }
    let (authority, path) = rest.split_once('/').unwrap_or((rest, ""));
    let (host, port) = authority
        .split_once(':')
        .map_or((authority, None), |(h, p)| (h, Some(p)));
    if port.is_some_and(|p| p != "443") {
        return false;
    }
    let host = host.to_ascii_lowercase();
    let labels: Vec<_> = host.split('.').collect();
    if labels.len() < 2
        || host.len() > 253
        || labels.iter().any(|s| {
            s.is_empty()
                || s.len() > 63
                || s.starts_with('-')
                || s.ends_with('-')
                || !s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
    {
        return false;
    }
    let suffix = labels[labels.len() - 1];
    if suffix.len() < 2
        || !suffix.bytes().all(|b| b.is_ascii_alphabetic())
        || matches!(
            suffix,
            "localhost"
                | "local"
                | "internal"
                | "lan"
                | "home"
                | "arpa"
                | "test"
                | "invalid"
                | "example"
                | "onion"
        )
        || matches!(host.as_str(), "example.com" | "example.net" | "example.org")
    {
        return false;
    }
    path.is_empty()
        || path.split('/').all(|segment| {
            !segment.is_empty()
                && segment
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
        })
}
pub fn validate(c: &Configuration) -> rusqlite::Result<()> {
    if c.schema != "archeaxis.model-configuration/v1"
        || c.workspace_id.len() != 32
        || !c
            .workspace_id
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        || !(c.restore_epoch == "initial"
            || (c.restore_epoch.len() == 32
                && c.restore_epoch
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))))
        || c.revision > MAX_REVISION
        || c.profiles.len() > 256
        || c.bindings.len() > 26
        || c.speech.as_ref().is_some_and(|s| !s.valid())
    {
        return Err(invalid());
    }
    c.validate_connections()?;
    if let Some(routing) = &c.routing {
        routing.validate(c)?;
    }
    for (i, b) in c.bindings.iter().enumerate() {
        if !c.supports(&b.profile_id, &b.purpose)
            || c.bindings[..i]
                .iter()
                .any(|v| v.purpose == b.purpose && v.lane == b.lane)
        {
            return Err(invalid());
        }
    }
    Ok(())
}
/// A legacy workspace without configuration must not acquire an identity on a read-only query.
pub fn has_saved_configuration(conn: &Connection) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM workspace_meta WHERE key=?1)",
        [KEY],
        |r| r.get(0),
    )
}

/// Read on the serialized Store connection without lazily creating workspace identity.
pub fn read_only(conn: &Connection) -> rusqlite::Result<Configuration> {
    crate::ui_state::existing_workspace_id(conn)
        .map_err(|_| invalid())?
        .ok_or_else(invalid)?;
    read(conn)
}
pub fn read(conn: &Connection) -> rusqlite::Result<Configuration> {
    let size: Option<i64> = conn
        .query_row(
            "SELECT length(CAST(value AS BLOB)) FROM workspace_meta WHERE key=?1",
            [KEY],
            |r| r.get(0),
        )
        .optional()?;
    if size.is_some_and(|n| n > MAX_BYTES as i64) {
        return Err(invalid());
    }
    let raw: Option<String> = conn
        .query_row(
            "SELECT value FROM workspace_meta WHERE key=?1",
            [KEY],
            |r| r.get(0),
        )
        .optional()?;
    let mut c = match raw {
        Some(raw) => {
            if raw.len() > MAX_BYTES {
                return Err(invalid());
            }
            serde_json::from_str(&raw).map_err(|_| invalid())?
        }
        None => Configuration {
            workspace_id: crate::ui_state::workspace_id(conn).map_err(|_| invalid())?,
            restore_epoch: crate::ui_state::machine_execution_epoch(conn).map_err(|_| invalid())?,
            schema: "archeaxis.model-configuration/v1".into(),
            revision: 0,
            profiles: BTreeMap::new(),
            providers: BTreeMap::new(),
            options: BTreeMap::new(),
            speech: None,
            routing: None,
            bindings: vec![],
        },
    };
    validate(&c)?;
    c.check_credentials(conn, false)?;
    c.workspace_id = crate::ui_state::workspace_id(conn).map_err(|_| invalid())?;
    c.restore_epoch = crate::ui_state::machine_execution_epoch(conn).map_err(|_| invalid())?;
    Ok(c)
}
pub fn put(
    conn: &mut Connection,
    expected: u64,
    mut next: Configuration,
) -> rusqlite::Result<Configuration> {
    validate(&next)?;
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let old = read(&tx)?;
    if old.revision != expected
        || next.revision != expected
        || next.workspace_id != old.workspace_id
        || next.restore_epoch != old.restore_epoch
    {
        return Err(rusqlite::Error::InvalidParameterName(
            "MODEL_CONFIGURATION_CONFLICT".into(),
        ));
    }
    // Embedding identities cannot change without a separately accepted index migration.
    for b in old
        .bindings
        .iter()
        .filter(|b| b.purpose == Purpose::Embedding)
    {
        if !next.bindings.contains(b)
            || old.profiles.get(&b.profile_id) != next.profiles.get(&b.profile_id)
            || old.options.get(&b.profile_id) != next.options.get(&b.profile_id)
        {
            return Err(rusqlite::Error::InvalidParameterName(
                "NEEDS_INDEX_REBUILD".into(),
            ));
        }
    }
    if expected >= MAX_REVISION {
        return Err(invalid());
    }
    old.check_credentials(&tx, true)?;
    next.check_credentials(&tx, true)?;
    next.revision = expected + 1;
    let raw = serde_json::to_string(&next).map_err(|_| invalid())?;
    if raw.len() > MAX_BYTES {
        return Err(invalid());
    }
    tx.execute("INSERT INTO workspace_meta(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",rusqlite::params![KEY,raw])?;
    tx.commit()?;
    Ok(next)
}
pub fn resolve(conn: &Connection, purpose: Purpose, lane: Lane) -> rusqlite::Result<Resolved> {
    let c = read(conn)?;
    if c.routing.as_ref().is_some_and(|routing| {
        routing
            .rules
            .iter()
            .any(|r| r.purpose == purpose && r.lane == lane && r.assignment == Assignment::Disabled)
    }) {
        return Err(rusqlite::Error::InvalidParameterName(
            "MODEL_PURPOSE_DISABLED".into(),
        ));
    }
    let b = c
        .bindings
        .iter()
        .find(|b| b.purpose == purpose && b.lane == lane)
        .ok_or_else(|| rusqlite::Error::InvalidParameterName("MODEL_PURPOSE_UNBOUND".into()))?;
    Ok(Resolved {
        workspace_id: c.workspace_id.clone(),
        restore_epoch: c.restore_epoch.clone(),
        schema: "archeaxis.resolved-model/v1".into(),
        configuration_revision: c.revision,
        configuration_sha256: hex::encode(Sha256::digest(
            serde_json::to_vec(&c).map_err(|_| invalid())?,
        )),
        purpose,
        lane,
        profile_id: b.profile_id.clone(),
        profile: c.profiles[&b.profile_id].clone(),
        provider: c.provider(&b.profile_id).cloned(),
        options: c.options.get(&b.profile_id).cloned(),
    })
}
pub fn assert_current(conn: &Connection, r: &Resolved) -> rusqlite::Result<()> {
    if resolve(conn, r.purpose.clone(), r.lane.clone())? != *r {
        return Err(rusqlite::Error::InvalidParameterName(
            "MODEL_CONFIGURATION_CHANGED".into(),
        ));
    }
    Ok(())
}

/// A saved model configuration is authoritative for the existing professional
/// document checker. Only a never-configured workspace may use the historic
/// launch-owned checker; callers may not manufacture a selection pin.
pub fn selected_document_check(conn: &Connection) -> rusqlite::Result<Option<Resolved>> {
    if !has_saved_configuration(conn)? {
        return Ok(None);
    }
    let selected = resolve(conn, Purpose::DocumentCheck, Lane::Deep)?;
    if selected.document_check_configuration().is_none() {
        return Err(rusqlite::Error::InvalidParameterName(
            "MODEL_DOCUMENT_CHECK_UNSUPPORTED".into(),
        ));
    }
    Ok(Some(selected))
}
pub fn assert_document_check_current(
    conn: &Connection,
    configuration: &serde_json::Value,
) -> rusqlite::Result<()> {
    match selected_document_check(conn)? {
        None if configuration.get("model_selection").is_none() => Ok(()),
        Some(selected)
            if selected.document_check_configuration().as_ref() == Some(configuration) =>
        {
            Ok(())
        }
        _ => Err(rusqlite::Error::InvalidParameterName(
            "MODEL_CONFIGURATION_CHANGED".into(),
        )),
    }
}

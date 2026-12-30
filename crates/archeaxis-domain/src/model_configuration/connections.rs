//! Saved connection ownership and opt-in routes. Validation never opens a socket.
use super::{Configuration, Profile, Purpose, Resolved, invalid, public_https_endpoint, token};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Destination {
    Local,
    SelfHosted,
    Cloud,
}

impl Destination {
    pub fn plan_name(self) -> &'static str {
        match self {
            Self::Local => "LOCAL_LOOPBACK_ONLY",
            Self::SelfHosted => "PRIVATE_NETWORK",
            Self::Cloud => "PUBLIC_HTTPS",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Provider {
    pub name: String,
    pub destination: Destination,
    pub protocol: String,
    pub endpoint: String,
    pub auth: String,
    pub credential_ref: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ModelOptions {
    pub provider_id: String,
    pub name: String,
    pub context_tokens: u64,
    pub concurrency: u64,
    pub capabilities: Vec<String>,
    pub parameters: BTreeMap<String, serde_json::Number>,
}

pub(super) fn valid_text(s: &str, limit: usize) -> bool {
    !s.is_empty() && s.len() <= limit && s.trim() == s && !s.chars().any(char::is_control)
}

fn valid_ref(value: &str) -> bool {
    value.strip_prefix("aak_cred_").is_some_and(|s| {
        s.len() == 32
            && s.bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    })
}

/// Only explicit IP literals. No DNS, redirects, credentials in URLs, zones or public LAN aliases.
fn numeric_endpoint(endpoint: &str, local: bool) -> bool {
    let Some((scheme, rest)) = endpoint.split_once("://") else {
        return false;
    };
    if !(scheme == "http" || !local && scheme == "https") || rest.contains('%') {
        return false;
    }
    let (authority, path) = rest.split_once('/').unwrap_or((rest, ""));
    let Ok(socket) = authority.parse::<SocketAddr>() else {
        return false;
    };
    if socket.port() == 0
        || !authority.ends_with(&format!(":{}", socket.port()))
        || !path.is_empty() && !path.split('/').all(token)
    {
        return false;
    }
    match (local, socket.ip()) {
        (true, IpAddr::V4(ip)) => ip == Ipv4Addr::LOCALHOST,
        (true, IpAddr::V6(ip)) => ip == Ipv6Addr::LOCALHOST && authority.starts_with("[::1]:"),
        (false, IpAddr::V4(ip)) => ip.is_private(),
        (false, IpAddr::V6(ip)) => ip.is_unique_local(),
    }
}

impl Provider {
    fn valid(&self) -> bool {
        if !valid_text(&self.name, 128)
            || self.endpoint.len() > 256
            || self.endpoint.ends_with('/')
            || self
                .credential_ref
                .as_deref()
                .is_some_and(|v| !valid_ref(v))
            || (self.auth == "none") != self.credential_ref.is_none()
        {
            return false;
        }
        let protocol = self.protocol.as_str();
        let expected_auth = match protocol {
            "openai" | "ollama" => "none",
            "openai-buffered" | "openai-responses" => "bearer",
            "anthropic" => "x-api-key",
            "gemini" => "x-goog-api-key",
            _ => return false,
        };
        match self.destination {
            Destination::Local => {
                matches!(protocol, "openai" | "ollama" | "openai-responses")
                    && self.auth == "none"
                    && numeric_endpoint(&self.endpoint, true)
            }
            Destination::SelfHosted => {
                protocol != "openai"
                    && numeric_endpoint(&self.endpoint, false)
                    && (self.auth == "none"
                        || self.endpoint.starts_with("https://") && self.auth == expected_auth)
            }
            Destination::Cloud => {
                public_https_endpoint(&self.endpoint)
                    && expected_auth != "none"
                    && self.auth == expected_auth
            }
        }
    }
}

impl ModelOptions {
    pub fn has(&self, capability: &str) -> bool {
        self.capabilities.iter().any(|c| c == capability)
    }

    fn valid_for(&self, provider: &Provider, profile: &Profile) -> bool {
        let mut seen = BTreeSet::new();
        valid_text(&self.name, 128)
            && (512..=2_097_152).contains(&self.context_tokens)
            && self.context_tokens > profile.max_tokens
            && (1..=8).contains(&self.concurrency)
            && !self.capabilities.is_empty()
            && self.capabilities.iter().all(|v| {
                seen.insert(v)
                    && matches!(
                        v.as_str(),
                        "text"
                            | "reasoning"
                            | "vision"
                            | "ocr"
                            | "embedding"
                            | "rerank"
                            | "structured"
                            | "tools"
                            | "stream"
                            | "speech_input"
                            | "speech_output"
                    )
            })
            && self.parameters.len() <= 1
            && self.parameters.iter().all(|(name, value)| {
                let maximum = match name.as_str() {
                    "temperature" if provider.protocol != "anthropic" => 2.0,
                    "temperature" | "top_p" => 1.0,
                    _ => return false,
                };
                value.as_f64().is_some_and(|v| (0.0..=maximum).contains(&v))
            })
            && provider.endpoint == profile.endpoint
            && provider.protocol == profile.protocol
            && provider.credential_ref == profile.credential_ref
            && (provider.protocol != "gemini"
                || profile
                    .model
                    .bytes()
                    .all(|v| v.is_ascii_alphanumeric() || matches!(v, b'.' | b'_' | b'-')))
    }
}

impl Profile {
    pub fn destination(&self, provider: Option<&Provider>) -> Destination {
        provider.map_or_else(
            || {
                if self.protocol == "openai-buffered" {
                    Destination::Cloud
                } else {
                    Destination::Local
                }
            },
            |p| p.destination,
        )
    }

    fn local_path(&self) -> bool {
        self.endpoint
            .strip_prefix("http://")
            .is_some_and(|endpoint| {
                let (authority, path) = endpoint.split_once('/').unwrap_or((endpoint, ""));
                let port = authority
                    .strip_prefix("127.0.0.1:")
                    .or_else(|| authority.strip_prefix("[::1]:"));
                port.is_some_and(|p| p.parse::<u16>().ok().is_some_and(|v| v > 0))
                    && matches!(path, "" | "v1")
                    && matches!(self.protocol.as_str(), "ollama" | "openai")
            })
    }

    fn supports_semantic(&self, options: &ModelOptions, purpose: &Purpose) -> bool {
        self.local_path()
            && self.credential_ref.is_none()
            && options.parameters.is_empty()
            && match purpose {
                Purpose::Embedding => {
                    options.has("embedding")
                        && (self.protocol == "openai" || !self.endpoint.ends_with("/v1"))
                }
                Purpose::Rerank => options.has("rerank") && self.protocol == "openai",
                _ => false,
            }
    }

    fn supports_vision(&self, options: &ModelOptions) -> bool {
        self.local_path()
            && self.credential_ref.is_none()
            && options.parameters.is_empty()
            && options.has("vision")
            && match self.protocol.as_str() {
                "openai" => self.endpoint.ends_with("/v1"),
                "ollama" => !self.endpoint.ends_with("/v1"),
                _ => false,
            }
    }

    fn valid(&self, provider: Option<&Provider>) -> bool {
        let cloud = self.destination(provider) == Destination::Cloud;
        self.endpoint.len() <= 256
            && !self.endpoint.ends_with('/')
            && (provider.is_some()
                || if cloud {
                    public_https_endpoint(&self.endpoint) && self.credential_ref.is_some()
                } else {
                    self.local_path()
                })
            && valid_text(&self.model, 256)
            && (128..=4096).contains(&self.max_tokens)
            && (1..=if cloud { 60 } else { 120 }).contains(&self.timeout_s)
            && self.credential_ref.as_deref().is_none_or(valid_ref)
    }
}

impl Resolved {
    pub fn destination(&self) -> Destination {
        self.profile.destination(self.provider.as_ref())
    }

    pub fn supports_semantic_local(&self) -> bool {
        self.destination() == Destination::Local
            && self
                .options
                .as_ref()
                .is_some_and(|o| self.profile.supports_semantic(o, &self.purpose))
    }

    /// The existing professional checker executes an explicitly authorized
    /// OpenAI-compatible HTTPS chat completion via LiteLLM. Do not infer other
    /// SDK protocols from a connection preset.
    pub fn document_check_configuration(&self) -> Option<serde_json::Value> {
        let options = self.options.as_ref()?;
        let provider = self.provider.as_ref()?;
        if self.purpose != Purpose::DocumentCheck
            || self.lane != super::Lane::Deep
            || provider.destination != Destination::Cloud
            || provider.protocol != "openai-buffered"
            || provider.auth != "bearer"
            || !options.has("text")
            || !options.parameters.is_empty()
            || self.profile.model.len() > 249
            || self.profile.model.starts_with("openai/")
        {
            return None;
        }
        Some(serde_json::json!({
            "provider":"openai","model":format!("openai/{}",self.profile.model),
            "credential_ref":self.profile.credential_ref.as_ref()?,
            "endpoint":self.profile.endpoint,"max_tokens":self.profile.max_tokens,
            "timeout_seconds":self.profile.timeout_s,"search_limit":3,
            "model_selection":{
                "workspace_id":self.workspace_id,"restore_epoch":self.restore_epoch,
                "revision":self.configuration_revision,"configuration_sha256":self.configuration_sha256,
                "profile_id":self.profile_id,"purpose":"document_check","lane":"deep",
                "model":self.profile.model,"vision":options.has("vision")
            }
        }))
    }

    pub fn supports_vision_local(&self) -> bool {
        self.purpose == Purpose::Vision
            && self.destination() == Destination::Local
            && self
                .options
                .as_ref()
                .is_some_and(|o| self.profile.supports_vision(o))
    }

    pub fn supports_generic_local(&self) -> bool {
        matches!(
            self.purpose,
            Purpose::Answer | Purpose::Retest | Purpose::Companion | Purpose::Material
        ) && self.destination() == Destination::Local
            && self.profile.local_path()
            && self.profile.credential_ref.is_none()
            && self
                .options
                .as_ref()
                .is_none_or(|o| o.has("text") && o.parameters.is_empty())
    }

    pub fn supports_external_conversation(&self) -> bool {
        matches!(self.purpose, Purpose::Companion | Purpose::Material)
            && self.destination() != Destination::Local
            && self.options.as_ref().is_some_and(|o| o.has("text"))
    }

    pub fn requires_authorized_bridge(&self) -> bool {
        self.purpose == Purpose::Research
            || self.purpose == Purpose::Material
                && (self.options.is_some() || self.destination() != Destination::Local)
    }
}

impl Configuration {
    pub fn provider(&self, profile_id: &str) -> Option<&Provider> {
        self.options
            .get(profile_id)
            .and_then(|o| self.providers.get(&o.provider_id))
    }

    pub fn is_local_lane(&self, id: &str) -> bool {
        self.profiles
            .get(id)
            .is_some_and(|p| p.local_path() && p.credential_ref.is_none())
            && self.options.get(id).is_none_or(|o| {
                self.provider(id)
                    .is_some_and(|p| p.destination == Destination::Local)
                    && o.has("text")
                    && o.parameters.is_empty()
            })
    }

    pub fn supports(&self, id: &str, purpose: &Purpose) -> bool {
        let Some(profile) = self.profiles.get(id) else {
            return false;
        };
        if let Some(options) = self.options.get(id) {
            return match purpose {
                Purpose::Material | Purpose::Research => options.has("text"),
                Purpose::DocumentCheck => self.provider(id).is_some_and(|p| {
                    p.destination == Destination::Cloud
                        && p.protocol == "openai-buffered"
                        && p.auth == "bearer"
                        && profile.credential_ref.is_some()
                        && options.has("text")
                        && options.parameters.is_empty()
                        && profile.model.len() <= 249
                        && !profile.model.starts_with("openai/")
                }),
                Purpose::Vision => {
                    self.provider(id)
                        .is_some_and(|p| p.destination == Destination::Local)
                        && profile.supports_vision(options)
                }
                Purpose::Embedding | Purpose::Rerank => {
                    self.provider(id)
                        .is_some_and(|p| p.destination == Destination::Local)
                        && profile.supports_semantic(options, purpose)
                }
                Purpose::Companion => {
                    self.is_local_lane(id)
                        || self.provider(id).is_some_and(|p| {
                            p.destination != Destination::Local && options.has("text")
                        })
                }
                Purpose::Answer | Purpose::Retest | Purpose::Course => self.is_local_lane(id),
                _ => false,
            };
        }
        // Existing six-purpose configurations remain readable. Unsupported credentials
        // are still rejected at dispatch and cannot enable a new local route.
        if profile.protocol == "openai-buffered" {
            return purpose == &Purpose::Material;
        }
        match purpose {
            Purpose::Research | Purpose::Course => self.is_local_lane(id),
            Purpose::Material
            | Purpose::Answer
            | Purpose::Retest
            | Purpose::Companion
            | Purpose::DocumentCheck
            | Purpose::Embedding => true,
            _ => false,
        }
    }

    pub(super) fn validate_connections(&self) -> rusqlite::Result<()> {
        if self.providers.len() > 128
            || self.options.len() > self.profiles.len()
            || self
                .providers
                .iter()
                .any(|(id, p)| !token(id) || !p.valid())
            || self.options.iter().any(|(id, o)| {
                !self
                    .profiles
                    .get(id)
                    .zip(self.provider(id))
                    .is_some_and(|(p, s)| o.valid_for(s, p))
            })
            || self
                .profiles
                .iter()
                .any(|(id, p)| !token(id) || !p.valid(self.provider(id)))
        {
            return Err(invalid());
        }
        self.credential_bindings().map(|_| ())
    }

    fn credential_bindings(&self) -> rusqlite::Result<BTreeMap<String, String>> {
        let mut entries = BTreeMap::new();
        let mut bind = |reference: &str,
                        id: Option<&str>,
                        destination: Destination,
                        endpoint: &str,
                        protocol: &str,
                        auth: &str|
         -> rusqlite::Result<()> {
            let identity = serde_json::to_vec(&(id, destination, endpoint, protocol, auth))
                .map_err(|_| invalid())?;
            let key = format!(
                "product_model_credential_{:x}",
                Sha256::digest(reference.as_bytes())
            );
            let digest = hex::encode(Sha256::digest(identity));
            if entries
                .insert(key, digest.clone())
                .is_some_and(|old| old != digest)
            {
                return Err(rebind());
            }
            Ok(())
        };
        for (id, p) in &self.providers {
            if let Some(reference) = &p.credential_ref {
                bind(
                    reference,
                    Some(id),
                    p.destination,
                    &p.endpoint,
                    &p.protocol,
                    &p.auth,
                )?;
            }
        }
        for (id, p) in &self.profiles {
            if !self.options.contains_key(id)
                && let Some(reference) = &p.credential_ref
            {
                bind(
                    reference,
                    None,
                    p.destination(None),
                    &p.endpoint,
                    &p.protocol,
                    "bearer",
                )?;
            }
        }
        Ok(entries)
    }

    // A deleted provider must not free its old reference for a different destination.
    // The workspace keeps only hashes and never reads or stores the key itself.
    pub(super) fn check_credentials(
        &self,
        conn: &Connection,
        register: bool,
    ) -> rusqlite::Result<()> {
        for (key, digest) in self.credential_bindings()? {
            if register {
                conn.execute(
                    "INSERT OR IGNORE INTO workspace_meta(key,value) VALUES(?1,?2)",
                    params![key, digest],
                )?;
            }
            let old: Option<String> = conn
                .query_row(
                    "SELECT value FROM workspace_meta WHERE key=?1",
                    [&key],
                    |r| r.get(0),
                )
                .optional()?;
            if old.as_ref().is_some_and(|old| old != &digest) {
                return Err(rebind());
            }
        }
        Ok(())
    }
}

fn rebind() -> rusqlite::Error {
    rusqlite::Error::InvalidParameterName("MODEL_CREDENTIAL_REBIND_REQUIRED".into())
}

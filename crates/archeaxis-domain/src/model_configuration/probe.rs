//! Diagnostic probes take a saved identity, never a URL, prompt, credential or model override.
use super::{Destination, ModelOptions, Profile, Provider, read, token};
use rusqlite::{Connection, Error, Result};
use serde::{Deserialize, Serialize};

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProbeRequest {
    pub workspace_id: String,
    pub restore_epoch: String,
    pub revision: u64,
    pub profile_id: String,
    pub operation: String,
    pub request_id: String,
    pub external_confirmed: bool,
    pub usage_confirmed: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub feature: Option<String>,
}

#[derive(Clone, PartialEq, Eq, Serialize)]
pub struct ModelProbe {
    schema: &'static str,
    pub request: ProbeRequest,
    pub profile: Profile,
    pub provider: Option<Provider>,
    pub options: Option<ModelOptions>,
}

fn deny(code: &str) -> Error {
    Error::InvalidParameterName(code.to_owned())
}

impl ModelProbe {
    pub fn pin(conn: &Connection, request: ProbeRequest) -> Result<Self> {
        if !token(&request.profile_id)
            || !token(&request.request_id)
            || !matches!(request.operation.as_str(), "inventory" | "inference")
            || request.operation == "inventory" && request.feature.is_some()
        {
            return Err(deny("PROVIDER_INVALID_REQUEST"));
        }
        let stored = read(conn)?;
        if stored.workspace_id != request.workspace_id
            || stored.restore_epoch != request.restore_epoch
            || stored.revision != request.revision
            || request.revision == 0
        {
            return Err(deny("MODEL_CONFIGURATION_CHANGED"));
        }
        let profile = stored
            .profiles
            .get(&request.profile_id)
            .ok_or_else(|| deny("MODEL_PROFILE_UNAVAILABLE"))?;
        let provider = stored.provider(&request.profile_id);
        let options = stored.options.get(&request.profile_id);
        let dest = profile.destination(provider);
        if dest != Destination::Local && !request.external_confirmed
            || dest == Destination::Cloud
                && request.operation == "inference"
                && !request.usage_confirmed
        {
            return Err(deny("PROVIDER_CONSENT_REQUIRED"));
        }
        if dest == Destination::Local && profile.credential_ref.is_some() {
            return Err(deny("LOCAL_CREDENTIAL_NOT_SUPPORTED"));
        }
        if request.operation == "inference" {
            let feature = request.feature.as_deref().unwrap_or("text");
            if !matches!(feature, "text" | "stream" | "structured" | "tools")
                || !options.map_or(feature == "text", |o| o.has(feature))
            {
                return Err(deny("PROVIDER_UNSUPPORTED"));
            }
        }
        Ok(Self {
            schema: "archeaxis.model-probe/v1",
            request,
            profile: profile.clone(),
            provider: provider.cloned(),
            options: options.cloned(),
        })
    }

    pub fn assert_current(&self, conn: &Connection) -> Result<()> {
        if Self::pin(conn, self.request.clone())? != *self {
            return Err(deny("MODEL_CONFIGURATION_CHANGED"));
        }
        Ok(())
    }
}

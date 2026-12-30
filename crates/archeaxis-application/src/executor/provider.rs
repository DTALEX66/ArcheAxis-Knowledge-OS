//! Shared limits and validation for the isolated provider adapter. Only allowlisted
//! error codes and bounded, request-correlated result fields may cross into Core.
use super::{Executor, MachineFailure};
use archeaxis_domain::model_configuration::{MAX_REVISION, ModelOptions, ModelProbe, Resolved};
use serde_json::Value;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

pub(super) type ModelSlots = Arc<Mutex<BTreeMap<String, u64>>>;

pub struct ModelPermit {
    slots: ModelSlots,
    key: String,
}

impl Drop for ModelPermit {
    fn drop(&mut self) {
        if let Ok(mut slots) = self.slots.lock()
            && let Some(count) = slots.get_mut(&self.key)
        {
            *count -= 1;
            if *count == 0 {
                slots.remove(&self.key);
            }
        }
    }
}

impl Executor {
    // No waiting queue. Keep the permit in the worker task until its process is reaped.
    pub fn model_permit(
        &self,
        profile_id: &str,
        options: Option<&ModelOptions>,
    ) -> Result<ModelPermit, &'static str> {
        let mut active = self
            .model_slots
            .lock()
            .map_err(|_| "PROVIDER_UNAVAILABLE")?;
        if active.values().sum::<u64>() >= 8
            || active.get(profile_id).copied().unwrap_or_default()
                >= options.map_or(1, |o| o.concurrency)
        {
            return Err("PROVIDER_BUSY");
        }
        *active.entry(profile_id.to_owned()).or_default() += 1;
        Ok(ModelPermit {
            slots: self.model_slots.clone(),
            key: profile_id.to_owned(),
        })
    }
}

pub fn provider_error_code(message: &str) -> Option<&'static str> {
    const SAFE: &[&str] = &[
        "PROVIDER_INVALID_REQUEST",
        "PROVIDER_INVALID_DESTINATION",
        "PROVIDER_CONSENT_REQUIRED",
        "PROVIDER_CREDENTIAL_UNAVAILABLE",
        "PROVIDER_UNSUPPORTED",
        "PROVIDER_PROTOCOL_ERROR",
        "PROVIDER_AUTH_FAILED",
        "PROVIDER_PAYMENT_REQUIRED",
        "PROVIDER_FORBIDDEN",
        "PROVIDER_NOT_FOUND",
        "PROVIDER_RATE_LIMITED",
        "PROVIDER_TIMEOUT",
        "PROVIDER_NETWORK_FAILURE",
        "PROVIDER_UNAVAILABLE",
        "PROVIDER_MODEL_MISMATCH",
        "PROVIDER_INVALID_RESPONSE",
        "PROVIDER_INCOMPLETE",
        "PROVIDER_RESPONSE_LIMIT",
        "PROVIDER_CANCELLED",
        "PROVIDER_CONTEXT_LIMIT",
        "PROVIDER_BUSY",
    ];
    SAFE.iter().copied().find(|code| *code == message)
}

pub(super) fn worker_failure(bytes: &[u8]) -> MachineFailure {
    let parsed = serde_json::from_slice::<Value>(bytes).ok();
    parsed
        .as_ref()
        .filter(|v| exact(v, &["error"]))
        .and_then(|v| v["error"].as_str())
        .and_then(provider_error_code)
        .unwrap_or("PROVIDER_INVALID_RESPONSE")
        .into()
}

fn exact(value: &Value, keys: &[&str]) -> bool {
    value
        .as_object()
        .is_some_and(|obj| obj.len() == keys.len() && keys.iter().all(|key| obj.contains_key(*key)))
}

fn usage(value: &Value, output: u64, options: Option<&ModelOptions>) -> bool {
    if value.is_null() {
        return true;
    }
    let Some(fields) = value.as_object() else {
        return false;
    };
    if fields.is_empty()
        || !fields.iter().all(|(key, v)| {
            matches!(
                key.as_str(),
                "input_tokens" | "output_tokens" | "total_tokens"
            ) && v.as_u64().is_some_and(|n| n <= MAX_REVISION)
        })
    {
        return false;
    }
    let tokens = |key: &str| value[key].as_u64().unwrap_or_default();
    let used = tokens("total_tokens").max(tokens("input_tokens") + tokens("output_tokens"));
    tokens("output_tokens") <= output && options.is_none_or(|o| used <= o.context_tokens)
}

pub(super) fn probe_receipt(probe: &ModelProbe, result: &Value) -> Result<(), MachineFailure> {
    let req = &probe.request;
    let Some(models) = result["models"].as_array() else {
        return Err("PROVIDER_INVALID_RESPONSE".into());
    };
    if !exact(
        result,
        &[
            "operation",
            "profile_id",
            "revision",
            "status",
            "models",
            "observed_model",
            "usage",
        ],
    ) || result["operation"] != req.operation
        || result["profile_id"] != req.profile_id
        || result["revision"] != req.revision
    {
        return Err("PROVIDER_INVALID_RESPONSE".into());
    }
    if req.operation == "inventory" {
        if result["status"] != "DIRECTORY_READ"
            || !result["observed_model"].is_null()
            || !result["usage"].is_null()
            || models.len() > 4096
            || models.iter().any(|m| {
                !m.as_str().is_some_and(|s| {
                    !s.is_empty()
                        && s.len() <= 256
                        && s.trim() == s
                        && !s.chars().any(char::is_control)
                        && (probe.profile.protocol != "gemini"
                            || s.bytes().all(|b| {
                                b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-')
                            }))
                })
            })
            || models
                .windows(2)
                .any(|pair| pair[0].as_str() >= pair[1].as_str())
        {
            return Err("PROVIDER_INVALID_RESPONSE".into());
        }
    } else if result["status"] != "INFERENCE_PASSED"
        || !models.is_empty()
        || result["observed_model"] != probe.profile.model
        || !usage(&result["usage"], 128, probe.options.as_ref())
    {
        return Err("PROVIDER_INVALID_RESPONSE".into());
    }
    Ok(())
}

pub(super) fn answer_receipt(
    config: &Resolved,
    max_tokens: u64,
    result: &Value,
) -> Result<(), MachineFailure> {
    if !exact(result, &[
        "activation", "evidence_scope", "plan_sha256", "answer", "authority",
        "grants_knowledge_acceptance", "requested_model", "observed_model", "model", "endpoint",
        "protocol", "finish_reason", "truncated", "usage", "usage_status", "cost", "cost_status",
        "provider_stop_state",
    ])
        || result["activation"] != "REQUEST_AUTHORIZED"
        || result["evidence_scope"] != "PROVIDER_RESPONSE"
        || result["authority"] != "candidate"
        || result["grants_knowledge_acceptance"] != false
        || result["observed_model"] != config.profile.model
        || result["protocol"] != config.profile.protocol
        || result["endpoint"] != config.profile.endpoint
        || !matches!(result["finish_reason"].as_str(), Some("stop" | "length"))
        || result["truncated"] != (result["finish_reason"] == "length")
        || !usage(&result["usage"], max_tokens, config.options.as_ref())
        || result["usage_status"] != if result["usage"].is_null() { "UNKNOWN" } else { "REPORTED" }
        || !result["cost"].is_null()
        || result["cost_status"] != "UNKNOWN"
        || result["provider_stop_state"] != "UNKNOWN"
        // Worker JSON may use different decimal spellings. Authorization is bound to
        // the Core journal and exact plan above, never to this independent worker digest.
        || !result["plan_sha256"].as_str().is_some_and(|s| {
            s.len() == 64 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        })
    {
        return Err("PROVIDER_INVALID_RESPONSE".into());
    }
    Ok(())
}

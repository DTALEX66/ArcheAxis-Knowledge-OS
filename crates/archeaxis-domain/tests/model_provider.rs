//! R3 domain tests: licence/source-verified registry loading and deterministic resolution.
//! Synthetic JSON only: no provider SDK is imported, installed or called.
use archeaxis_domain::model_provider::*;
use serde_json::{Value, json};

fn snapshot() -> Value {
    serde_json::from_str(REGISTRY_JSON).expect("embedded snapshot is JSON")
}
fn from_value(value: Value) -> Result<Registry, Rejection> {
    Registry::from_json(&serde_json::to_string(&value).unwrap())
}
fn refused_after(mutate: impl FnOnce(&mut Value)) -> Rejection {
    let mut value = snapshot();
    mutate(&mut value);
    from_value(value).expect_err("mutated registry must be refused")
}
fn request(purpose: Purpose, lane: Lane) -> ResolveRequest {
    ResolveRequest { purpose, lane, model: None, fallback_mode: FallbackMode::None, fallback: vec![] }
}

#[test]
fn embedded_registry_is_valid_and_never_claims_install_price_or_call() {
    let registry = Registry::load().expect("tracked snapshot must validate");
    assert_eq!(registry.schema, REGISTRY_SCHEMA);
    assert_eq!(registry.catalog.commit, "6db105e3e575aae1e969d04e8d0c827e26f1f48a");
    assert_eq!(registry.catalog.license, "MIT");
    assert_eq!(registry.catalog.source_files.len(), 9);
    assert!(registry.registry_id.contains("cherry-6db105e3"));
    for provider in ["openai", "anthropic", "gemini", "ollama", "lmstudio", "local-kokoro"] {
        assert!(registry.provider(provider).is_some(), "missing provider {provider}");
    }
    assert_eq!(registry.purposes.len(), 7);
    assert_eq!(registry.models.len(), 10);
    // No pinned SDK package is confirmed installed in this checkout; all pins are honest false.
    for id in ["openai", "anthropic", "gemini", "ollama"] {
        let pin = registry.sdk_pin(id).expect("python pin");
        assert!(!pin.installed, "{id} pin must not claim installation");
        assert!(pin.installation_evidence.is_none());
    }
    let node = registry.sdk_pin("lmstudio").unwrap();
    assert!(!node.installed, "the existing worker pin must not claim a current package install");
    assert!(node.installation_evidence.is_none());
    assert_eq!(node.version, "2.0.0");
    assert_eq!(node.name, "@lmstudio/sdk");
    assert!(registry.sdk_pin("local-kokoro").is_none());
    // Policy constants and absence of price/credential/endpoint leakage.
    assert!(registry.policy.read_only);
    assert!(!registry.policy.auto_enable);
    assert!(!registry.policy.auto_authorize);
    assert!(!registry.policy.credentials_included);
    assert!(!registry.policy.real_prices);
    assert!(!registry.policy.real_calls);
    assert!(!registry.policy.implicit_fallback);
    for forbidden in ["pricing", "perMillionTokens", "apiKey", "baseUrl", "api_key"] {
        assert!(!REGISTRY_JSON.contains(forbidden), "snapshot leaked {forbidden}");
    }
}

#[test]
fn loader_refuses_missing_or_incompatible_licence_evidence() {
    let missing = refused_after(|v| v["catalog"]["license_sha256"] = json!("0".repeat(64)));
    assert_eq!(missing.error, "REGISTRY_LICENSE_MISSING", "{}", missing.message);
    let removed = refused_after(|v| {
        v["catalog"].as_object_mut().unwrap().remove("license_file");
    });
    assert_eq!(removed.error, "REGISTRY_MALFORMED", "{}", removed.message);
    let allowed = refused_after(|v| v["allowed_licenses"] = json!(["MIT"]));
    assert_eq!(allowed.error, "REGISTRY_LICENSE_UNSUPPORTED");
    let provider = refused_after(|v| v["providers"][0]["license"] = json!("AGPL-3.0"));
    assert_eq!(provider.error, "REGISTRY_LICENSE_UNSUPPORTED", "{}", provider.message);
    let sdk = refused_after(|v| v["sdk_pins"]["openai"]["license"] = json!("AGPL-3.0"));
    assert_eq!(sdk.error, "REGISTRY_SDK_PIN_INVALID", "{}", sdk.message);
    let evidence = refused_after(|v| v["sdk_pins"]["anthropic"]["license_evidence"] = json!(""));
    assert_eq!(evidence.error, "REGISTRY_SDK_PIN_INVALID", "{}", evidence.message);
}

#[test]
fn loader_refuses_unknown_providers_models_and_extra_pins() {
    let unknown_provider = refused_after(|v| {
        let mut model = v["models"][0].clone();
        model["id"] = json!("mystery/model");
        model["provider_id"] = json!("mystery");
        v["models"].as_array_mut().unwrap().push(model);
    });
    assert_eq!(unknown_provider.error, "REGISTRY_UNKNOWN_PROVIDER", "{}", unknown_provider.message);
    let unknown_model = refused_after(|v| {
        v["purposes"][0]["routes"]["deep"] = json!("openai/not-a-model");
    });
    assert_eq!(unknown_model.error, "REGISTRY_UNKNOWN_MODEL", "{}", unknown_model.message);
    let extra_pin = refused_after(|v| {
        let pin = v["sdk_pins"]["openai"].clone();
        v["sdk_pins"]["mystery"] = pin;
    });
    assert_eq!(extra_pin.error, "REGISTRY_UNKNOWN_PROVIDER", "{}", extra_pin.message);
    let capability = refused_after(|v| {
        // answer needs text, but the route points at an embedding-only model
        v["purposes"][0]["routes"]["deep"] = json!("openai/text-embedding-3-small");
    });
    assert_eq!(capability.error, "REGISTRY_ROUTE_CAPABILITY_MISMATCH", "{}", capability.message);
}

#[test]
fn loader_refuses_wrong_sdk_versions_install_claims_and_duplicate_ids() {
    let version = refused_after(|v| v["sdk_pins"]["openai"]["version"] = json!("9.9.9"));
    assert_eq!(version.error, "REGISTRY_SDK_PIN_INVALID", "{}", version.message);
    let installed = refused_after(|v| v["sdk_pins"]["anthropic"]["installed"] = json!(true));
    assert_eq!(installed.error, "REGISTRY_SDK_PIN_INVALID", "{}", installed.message);
    let local_sdk = refused_after(|v| {
        v["sdk_pins"]["local-kokoro"] = v["sdk_pins"]["openai"].clone();
    });
    assert_eq!(local_sdk.error, "REGISTRY_SDK_PIN_INVALID", "{}", local_sdk.message);
    let duplicate_provider = refused_after(|v| {
        let provider = v["providers"][0].clone();
        v["providers"].as_array_mut().unwrap().push(provider);
    });
    assert_eq!(duplicate_provider.error, "REGISTRY_DUPLICATE_ID");
    let duplicate_model = refused_after(|v| {
        let model = v["models"][0].clone();
        v["models"].as_array_mut().unwrap().push(model);
    });
    assert_eq!(duplicate_model.error, "REGISTRY_DUPLICATE_ID");
    let duplicate_purpose = refused_after(|v| {
        let route = v["purposes"][0].clone();
        v["purposes"].as_array_mut().unwrap().push(route);
    });
    assert_eq!(duplicate_purpose.error, "REGISTRY_DUPLICATE_ID");
    let policy = refused_after(|v| v["policy"]["auto_enable"] = json!(true));
    assert_eq!(policy.error, "REGISTRY_POLICY_INVALID");
}

#[test]
fn resolver_covers_all_seven_purposes_and_reports_not_wired_execution() {
    let registry = Registry::load().unwrap();
    for purpose in Purpose::ALL {
        for lane in [Lane::Fast, Lane::Deep] {
            let resolved = registry
                .resolve(&request(purpose.clone(), lane), None)
                .unwrap_or_else(|e| panic!("{purpose:?}/{lane:?} refused: {} {}", e.error, e.message));
            assert_eq!(resolved.schema, RESOLUTION_SCHEMA);
            assert_eq!(resolved.purpose, purpose);
            assert_eq!(resolved.lane, lane);
            assert_eq!(resolved.required_capability, purpose.required_capability());
            assert!(resolved.model.capabilities.contains(&resolved.required_capability));
            assert_eq!(resolved.provider.id, resolved.model.provider_id);
            assert!(!resolved.execution.invoked, "resolver must never invoke a model");
            assert_eq!(resolved.execution.real_calls, 0);
            assert_eq!(resolved.authorization, "NOT_GRANTED");
            assert_eq!(resolved.execution.state, resolved.provider.execution);
            assert_eq!(resolved.fallback.mode, FallbackMode::None);
            assert!(resolved.fallback.candidates.is_empty());
            assert!(resolved.fallback.attempted.is_empty());
        }
    }
    // speech maps to the existing local Kokoro channel with no external SDK.
    let speech = registry.resolve(&request(Purpose::Speech, Lane::Fast), None).unwrap();
    assert_eq!(speech.provider.id, "local-kokoro");
    assert_eq!(speech.provider.adapter, "existing-local-kokoro");
    assert_eq!(speech.required_capability, Capability::Speech);
    assert!(speech.sdk.is_none());
    assert!(!speech.execution.sdk_installed);
    assert_eq!(speech.execution.state, ExecutionState::ExistingChannelNotWired);
    assert!(speech.embedding_identity.is_none());
    // local LM Studio answer keeps the existing node SDK pin but is not installed/called here.
    let local = registry.resolve(&request(Purpose::Answer, Lane::Fast), None).unwrap();
    assert_eq!(local.provider.id, "lmstudio");
    assert_eq!(local.execution.state, ExecutionState::ExistingChannelNotWired);
    assert!(!local.execution.sdk_installed);
    assert_eq!(local.sdk.as_ref().unwrap().version, "2.0.0");
    // hosted candidates carry uninstalled Python SDK pins and NOT_WIRED.
    let hosted = registry.resolve(&request(Purpose::Answer, Lane::Deep), None).unwrap();
    assert_eq!(hosted.provider.id, "openai");
    assert_eq!(hosted.execution.state, ExecutionState::NotWired);
    assert!(!hosted.execution.sdk_installed);
    assert_eq!(hosted.sdk.as_ref().unwrap().version, "3.76.1");
    // document_check names Gemini candidates but declares the worker is not wired.
    let check = registry.resolve(&request(Purpose::DocumentCheck, Lane::Deep), None).unwrap();
    assert_eq!(check.provider.id, "gemini");
    assert_eq!(check.execution.state, ExecutionState::NotWired);
    assert_eq!(check.execution.real_calls, 0);
}

#[test]
fn resolver_refuses_unknown_models_and_cross_capability_selection() {
    let registry = Registry::load().unwrap();
    let mut bad = request(Purpose::Answer, Lane::Deep);
    bad.model = Some("openai/not-a-model".into());
    assert_eq!(registry.resolve(&bad, None).unwrap_err().error, "MODEL_UNKNOWN");
    let mut mystery = request(Purpose::Answer, Lane::Deep);
    mystery.model = Some("mystery/model".into());
    assert_eq!(registry.resolve(&mystery, None).unwrap_err().error, "MODEL_PROVIDER_UNKNOWN");
    // selecting the embedding model for a text purpose is refused
    let mut cross = request(Purpose::Answer, Lane::Deep);
    cross.model = Some("openai/text-embedding-3-small".into());
    let err = registry.resolve(&cross, None).unwrap_err();
    assert_eq!(err.error, "MODEL_CAPABILITY_MISMATCH");
    // selecting a text model for embedding is refused
    let mut reverse = request(Purpose::Embedding, Lane::Deep);
    reverse.model = Some("openai/gpt-5".into());
    assert_eq!(registry.resolve(&reverse, None).unwrap_err().error, "MODEL_CAPABILITY_MISMATCH");
}

#[test]
fn fallback_is_explicit_bounded_acyclic_and_never_attempted() {
    let registry = Registry::load().unwrap();
    let primary = registry.resolve(&request(Purpose::Answer, Lane::Deep), None).unwrap();
    assert_eq!(primary.model.id, "openai/gpt-5");

    let mut explicit = request(Purpose::Answer, Lane::Deep);
    explicit.fallback_mode = FallbackMode::Explicit;
    explicit.fallback = vec!["anthropic/claude-sonnet-4-5".into(), "lmstudio/qwen3.5-4b".into()];
    let resolved = registry.resolve(&explicit, None).unwrap();
    assert_eq!(resolved.fallback.mode, FallbackMode::Explicit);
    assert_eq!(resolved.fallback.candidates.len(), 2);
    assert_eq!(resolved.fallback.candidates[0].model_id, "anthropic/claude-sonnet-4-5");
    assert_eq!(resolved.fallback.candidates[0].capability, Capability::Text);
    assert_eq!(resolved.fallback.candidates[0].execution, ExecutionState::NotWired);
    assert_eq!(resolved.fallback.candidates[1].execution, ExecutionState::ExistingChannelNotWired);
    assert!(resolved.fallback.attempted.is_empty(), "fallback is audited, never attempted");
    assert_eq!(resolved.execution.real_calls, 0);

    let mut implicit = request(Purpose::Answer, Lane::Deep);
    implicit.fallback = vec!["anthropic/claude-sonnet-4-5".into()];
    assert_eq!(registry.resolve(&implicit, None).unwrap_err().error, "IMPLICIT_FALLBACK_REFUSED");

    let mut empty = request(Purpose::Answer, Lane::Deep);
    empty.fallback_mode = FallbackMode::Explicit;
    assert_eq!(registry.resolve(&empty, None).unwrap_err().error, "FALLBACK_CANDIDATES_REQUIRED");

    let mut cycle = request(Purpose::Answer, Lane::Deep);
    cycle.fallback_mode = FallbackMode::Explicit;
    cycle.fallback = vec!["openai/gpt-5".into()];
    assert_eq!(registry.resolve(&cycle, None).unwrap_err().error, "FALLBACK_CYCLE");

    let mut duplicate = request(Purpose::Answer, Lane::Deep);
    duplicate.fallback_mode = FallbackMode::Explicit;
    duplicate.fallback = vec!["anthropic/claude-sonnet-4-5".into(), "anthropic/claude-sonnet-4-5".into()];
    assert_eq!(registry.resolve(&duplicate, None).unwrap_err().error, "FALLBACK_DUPLICATE");

    let mut cross = request(Purpose::Answer, Lane::Deep);
    cross.fallback_mode = FallbackMode::Explicit;
    cross.fallback = vec!["openai/text-embedding-3-small".into()];
    assert_eq!(registry.resolve(&cross, None).unwrap_err().error, "FALLBACK_CAPABILITY_MISMATCH");

    let mut unknown = request(Purpose::Answer, Lane::Deep);
    unknown.fallback_mode = FallbackMode::Explicit;
    unknown.fallback = vec!["openai/not-a-model".into()];
    assert_eq!(registry.resolve(&unknown, None).unwrap_err().error, "FALLBACK_UNKNOWN_MODEL");

    let mut speech = request(Purpose::Speech, Lane::Fast);
    speech.fallback_mode = FallbackMode::Explicit;
    speech.fallback = vec!["openai/gpt-5".into()];
    assert_eq!(registry.resolve(&speech, None).unwrap_err().error, "FALLBACK_CAPABILITY_MISMATCH");
}

#[test]
fn embedding_identity_cannot_change_silently_without_index_rebuild() {
    let registry = Registry::load().unwrap();
    let plain = registry.resolve(&request(Purpose::Embedding, Lane::Deep), None).unwrap();
    assert_eq!(plain.model.id, "lmstudio/text-embedding-qwen3-embedding-0.6b");
    assert_eq!(plain.model.model_id, "text-embedding-qwen3-embedding-0.6b");
    assert_eq!(plain.required_capability, Capability::Embedding);
    assert_eq!(plain.execution.state, ExecutionState::ExistingChannelNotWired);
    let identity = plain.embedding_identity.as_ref().unwrap();
    assert!(identity.preserved);
    assert!(identity.existing_model_id.is_none());

    let same = registry
        .resolve(&request(Purpose::Embedding, Lane::Fast), Some("text-embedding-qwen3-embedding-0.6b"))
        .unwrap();
    assert_eq!(
        same.embedding_identity.as_ref().unwrap().existing_model_id.as_deref(),
        Some("text-embedding-qwen3-embedding-0.6b")
    );
    let changed = registry
        .resolve(&request(Purpose::Embedding, Lane::Deep), Some("some-other-embedding"))
        .unwrap_err();
    assert_eq!(changed.error, "NEEDS_INDEX_REBUILD");
    assert_eq!(changed.status(), 409);
    // an explicit override to another embedding model is also blocked while a binding exists
    let mut override_request = request(Purpose::Embedding, Lane::Deep);
    override_request.model = Some("openai/text-embedding-3-small".into());
    assert_eq!(
        registry.resolve(&override_request, Some("text-embedding-qwen3-embedding-0.6b")).unwrap_err().error,
        "NEEDS_INDEX_REBUILD"
    );
    // non-embedding purposes never carry embedding identity state
    assert!(registry.resolve(&request(Purpose::Answer, Lane::Deep), Some("x")).unwrap().embedding_identity.is_none());
}

#[test]
fn resolve_request_wire_shape_is_strict() {
    let parsed: ResolveRequest = serde_json::from_value(json!({
        "purpose": "speech", "lane": "fast"
    }))
    .unwrap();
    assert_eq!(parsed.fallback_mode, FallbackMode::None);
    assert!(parsed.fallback.is_empty());
    let unknown = serde_json::from_value::<ResolveRequest>(json!({
        "purpose": "answer", "lane": "deep", "allow_fallback": true
    }));
    assert!(unknown.is_err(), "unknown fields must be refused, so implicit fallback flags cannot be passed");
    let bad_purpose = serde_json::from_value::<ResolveRequest>(json!({"purpose": "transcribe", "lane": "fast"}));
    assert!(bad_purpose.is_err());
    let bad_mode = serde_json::from_value::<ResolveRequest>(json!({
        "purpose": "answer", "lane": "deep", "fallback_mode": "auto"
    }));
    assert!(bad_mode.is_err());
}

//! R3/R4 domain tests: licence/source-verified registry loading and deterministic resolution.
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
    ResolveRequest {
        purpose,
        lane,
        model: None,
        fallback_mode: FallbackMode::None,
        fallback: vec![],
    }
}
fn resolve_plain(
    registry: &Registry,
    request: &ResolveRequest,
) -> Result<ResolvedRoute, Rejection> {
    registry.resolve(request, &ResolutionContext::default())
}
fn index_binding(profile_id: &str, lane: Lane) -> ExistingEmbeddingBinding {
    ExistingEmbeddingBinding {
        profile_id: profile_id.to_owned(),
        lane,
        model: INDEX_EMBEDDING_MODEL_ID.to_owned(),
        protocol: INDEX_EMBEDDING_PROTOCOL.to_owned(),
        endpoint: INDEX_EMBEDDING_ENDPOINT.to_owned(),
        credential_bound: false,
    }
}

const RESOLVE_CASES: &str =
    include_str!("../../../config/model-providers/test-fixtures/resolve-boundary-cases.json");

#[test]
fn embedded_registry_is_valid_and_never_claims_install_price_or_call() {
    let registry = Registry::load().expect("tracked snapshot must validate");
    assert_eq!(registry.schema, REGISTRY_SCHEMA);
    assert_eq!(
        registry.catalog.commit,
        "6db105e3e575aae1e969d04e8d0c827e26f1f48a"
    );
    assert_eq!(registry.catalog.license, "MIT");
    assert_eq!(
        registry.catalog.source_files.len(),
        8,
        "eight real upstream source paths"
    );
    assert_eq!(
        registry.catalog.local_duplicates.len(),
        1,
        "root providers.json is the ninth local duplicate component"
    );
    assert!(registry.registry_id.contains("cherry-6db105e3"));
    for provider in [
        "openai",
        "anthropic",
        "gemini",
        "ollama",
        "lmstudio",
        "local-kokoro",
    ] {
        assert!(
            registry.provider(provider).is_some(),
            "missing provider {provider}"
        );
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
    assert!(
        !node.installed,
        "the existing worker pin must not claim a current package install"
    );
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
    let notes = registry.policy.notes.join("\n").to_lowercase();
    assert!(
        notes.contains("not a real-time price"),
        "NOTICE-equivalent policy note about historical prices"
    );
    assert!(
        notes.contains("not api keys or credentials"),
        "policy note: links are provenance only"
    );
    for forbidden in [
        "pricing",
        "perMillionTokens",
        "apiKey",
        "baseUrl",
        "api_key",
    ] {
        assert!(
            !REGISTRY_JSON.contains(forbidden),
            "snapshot leaked {forbidden}"
        );
    }
}

#[test]
fn loader_pins_eight_upstream_paths_and_one_local_duplicate() {
    let registry = Registry::load().unwrap();
    assert_eq!(registry.catalog.source_files.len(), 8);
    assert_eq!(registry.catalog.local_duplicates.len(), 1);
    let duplicate = &registry.catalog.local_duplicates[0];
    assert_eq!(duplicate.path, "providers.json");
    assert_eq!(duplicate.local_duplicate_of, "data/providers.json");
    assert_eq!(duplicate.vendored_as, "upstream/providers.json");
    let upstream = registry
        .catalog
        .source_files
        .iter()
        .find(|f| f.path == "data/providers.json")
        .unwrap();
    assert_eq!(duplicate.blob, upstream.blob);
    assert_eq!(duplicate.sha256, upstream.sha256);
    assert!(
        !registry
            .catalog
            .source_files
            .iter()
            .any(|f| f.path == "providers.json")
    );
    assert!(
        !registry
            .catalog
            .source_files
            .iter()
            .any(|f| f.vendored_as == "upstream/providers.json")
    );
    let expected: Vec<&str> = vec![
        "package.json",
        "data/providers.json",
        "data/models.json",
        "data/provider-models.json",
        "src/registry.ts",
        "src/registry-loader.ts",
        "src/schemas/provider.ts",
        "src/schemas/model.ts",
    ];
    let mut actual: Vec<&str> = registry
        .catalog
        .source_files
        .iter()
        .map(|f| f.path.as_str())
        .collect();
    actual.sort_unstable();
    let mut expected_sorted = expected.clone();
    expected_sorted.sort_unstable();
    assert_eq!(actual, expected_sorted);

    // Missing upstream path is refused.
    let missing = refused_after(|v| {
        v["catalog"]["source_files"]
            .as_array_mut()
            .unwrap()
            .retain(|f| f["path"] != "src/registry.ts");
    });
    assert_eq!(
        missing.error, "REGISTRY_SOURCE_INVALID",
        "{}",
        missing.message
    );
    // An extra ("ninth upstream") source pin is refused.
    let extra = refused_after(|v| {
        let mut dup = v["catalog"]["source_files"]
            .as_array()
            .unwrap()
            .iter()
            .find(|f| f["path"] == "data/providers.json")
            .unwrap()
            .clone();
        dup["path"] = json!("providers.json");
        dup["vendored_as"] = json!("upstream/root-providers.json");
        v["catalog"]["source_files"]
            .as_array_mut()
            .unwrap()
            .push(dup);
    });
    assert_eq!(extra.error, "REGISTRY_SOURCE_INVALID", "{}", extra.message);
    // Wrong blob on a pinned path is refused.
    let blob = refused_after(|v| v["catalog"]["source_files"][0]["blob"] = json!("0".repeat(40)));
    assert_eq!(blob.error, "REGISTRY_SOURCE_INVALID", "{}", blob.message);
    // The local duplicate must carry the exact referenced blob/sha256, never a forged new blob.
    let forged =
        refused_after(|v| v["catalog"]["local_duplicates"][0]["blob"] = json!("1".repeat(40)));
    assert_eq!(
        forged.error, "REGISTRY_SOURCE_INVALID",
        "{}",
        forged.message
    );
    let forged_sha =
        refused_after(|v| v["catalog"]["local_duplicates"][0]["sha256"] = json!("2".repeat(64)));
    assert_eq!(
        forged_sha.error, "REGISTRY_SOURCE_INVALID",
        "{}",
        forged_sha.message
    );
    // The duplicate cannot point at itself or a non-source path.
    let self_ref = refused_after(|v| {
        v["catalog"]["local_duplicates"][0]["local_duplicate_of"] = json!("providers.json")
    });
    assert_eq!(
        self_ref.error, "REGISTRY_SOURCE_INVALID",
        "{}",
        self_ref.message
    );
    // The duplicate cannot be moved into source_files or counted there.
    let counted = refused_after(|v| {
        let dup = v["catalog"]["local_duplicates"][0].clone();
        v["catalog"]["source_files"]
            .as_array_mut()
            .unwrap()
            .push(json!({
                "path": dup["local_duplicate_of"], "blob": dup["blob"], "sha256": dup["sha256"],
                "vendored_as": "upstream/extra-copy.json"
            }));
    });
    assert_eq!(
        counted.error, "REGISTRY_SOURCE_INVALID",
        "{}",
        counted.message
    );
    let emptied = refused_after(|v| v["catalog"]["local_duplicates"] = json!([]));
    assert_eq!(
        emptied.error, "REGISTRY_SOURCE_INVALID",
        "{}",
        emptied.message
    );
    // price / credential fields are refused by the typed (deny_unknown_fields) schema boundary.
    let price = refused_after(|v| v["models"][0]["pricing"] = json!({"input": 1}));
    assert_eq!(price.error, "REGISTRY_MALFORMED", "{}", price.message);
    let credential =
        refused_after(|v| v["catalog"]["source_files"][0]["credential_ref"] = json!("x"));
    assert_eq!(
        credential.error, "REGISTRY_MALFORMED",
        "{}",
        credential.message
    );
}

#[test]
fn loader_refuses_missing_or_incompatible_licence_evidence() {
    let missing = refused_after(|v| v["catalog"]["license_sha256"] = json!("0".repeat(64)));
    assert_eq!(
        missing.error, "REGISTRY_LICENSE_MISSING",
        "{}",
        missing.message
    );
    let removed = refused_after(|v| {
        v["catalog"].as_object_mut().unwrap().remove("license_file");
    });
    assert_eq!(removed.error, "REGISTRY_MALFORMED", "{}", removed.message);
    let allowed = refused_after(|v| v["allowed_licenses"] = json!(["MIT"]));
    assert_eq!(allowed.error, "REGISTRY_LICENSE_UNSUPPORTED");
    let provider = refused_after(|v| v["providers"][0]["license"] = json!("AGPL-3.0"));
    assert_eq!(
        provider.error, "REGISTRY_LICENSE_UNSUPPORTED",
        "{}",
        provider.message
    );
    let sdk = refused_after(|v| v["sdk_pins"]["openai"]["license"] = json!("AGPL-3.0"));
    assert_eq!(sdk.error, "REGISTRY_SDK_PIN_INVALID", "{}", sdk.message);
    let evidence = refused_after(|v| v["sdk_pins"]["anthropic"]["license_evidence"] = json!(""));
    assert_eq!(
        evidence.error, "REGISTRY_SDK_PIN_INVALID",
        "{}",
        evidence.message
    );
}

#[test]
fn loader_refuses_unknown_providers_models_and_extra_pins() {
    let unknown_provider = refused_after(|v| {
        let mut model = v["models"][0].clone();
        model["id"] = json!("mystery/model");
        model["provider_id"] = json!("mystery");
        v["models"].as_array_mut().unwrap().push(model);
    });
    assert_eq!(
        unknown_provider.error, "REGISTRY_UNKNOWN_PROVIDER",
        "{}",
        unknown_provider.message
    );
    let unknown_model = refused_after(|v| {
        v["purposes"][0]["routes"]["deep"] = json!("openai/not-a-model");
    });
    assert_eq!(
        unknown_model.error, "REGISTRY_UNKNOWN_MODEL",
        "{}",
        unknown_model.message
    );
    let extra_pin = refused_after(|v| {
        let pin = v["sdk_pins"]["openai"].clone();
        v["sdk_pins"]["mystery"] = pin;
    });
    assert_eq!(
        extra_pin.error, "REGISTRY_UNKNOWN_PROVIDER",
        "{}",
        extra_pin.message
    );
    let capability = refused_after(|v| {
        // answer needs text, but the route points at an embedding-only model
        v["purposes"][0]["routes"]["deep"] = json!("openai/text-embedding-3-small");
    });
    assert_eq!(
        capability.error, "REGISTRY_ROUTE_CAPABILITY_MISMATCH",
        "{}",
        capability.message
    );
}

#[test]
fn loader_refuses_wrong_sdk_versions_install_claims_and_duplicate_ids() {
    let version = refused_after(|v| v["sdk_pins"]["openai"]["version"] = json!("9.9.9"));
    assert_eq!(
        version.error, "REGISTRY_SDK_PIN_INVALID",
        "{}",
        version.message
    );
    let installed = refused_after(|v| v["sdk_pins"]["anthropic"]["installed"] = json!(true));
    assert_eq!(
        installed.error, "REGISTRY_SDK_PIN_INVALID",
        "{}",
        installed.message
    );
    let local_sdk = refused_after(|v| {
        v["sdk_pins"]["local-kokoro"] = v["sdk_pins"]["openai"].clone();
    });
    assert_eq!(
        local_sdk.error, "REGISTRY_SDK_PIN_INVALID",
        "{}",
        local_sdk.message
    );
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
fn resolver_covers_all_seven_purposes_and_reports_four_state_readiness() {
    let registry = Registry::load().unwrap();
    for purpose in Purpose::ALL {
        for lane in [Lane::Fast, Lane::Deep] {
            let resolved = resolve_plain(&registry, &request(purpose.clone(), lane))
                .unwrap_or_else(|e| {
                    panic!("{purpose:?}/{lane:?} refused: {} {}", e.error, e.message)
                });
            assert_eq!(resolved.schema, RESOLUTION_SCHEMA);
            assert_eq!(resolved.purpose, purpose);
            assert_eq!(resolved.lane, lane);
            assert_eq!(resolved.required_capability, purpose.required_capability());
            assert!(
                resolved
                    .model
                    .capabilities
                    .contains(&resolved.required_capability)
            );
            assert_eq!(resolved.provider.id, resolved.model.provider_id);
            assert!(
                !resolved.execution.invoked,
                "resolver must never invoke a model"
            );
            assert_eq!(resolved.execution.real_calls, 0);
            assert_eq!(resolved.authorization, "NOT_GRANTED");
            assert_eq!(resolved.execution.state, resolved.provider.execution);
            assert_eq!(resolved.fallback.mode, FallbackMode::None);
            assert!(resolved.fallback.candidates.is_empty());
            assert!(resolved.fallback.attempted.is_empty());
            // Four-state readiness block: registered, SDK state, wired state, authorization.
            let readiness = &resolved.readiness;
            assert!(readiness.registered);
            assert!(!readiness.wired);
            assert_eq!(readiness.authorization, "NOT_GRANTED");
            assert!(!readiness.invoked);
            assert_eq!(readiness.real_calls, 0);
            assert_eq!(readiness.execution, resolved.execution.state);
            assert_eq!(readiness.sdk_installed, resolved.execution.sdk_installed);
            assert_eq!(readiness.sdk_pin_required, resolved.sdk.is_some());
            assert_eq!(readiness.classification[0], ReadinessClass::Registered);
            assert_eq!(
                readiness.classification.last(),
                Some(&ReadinessClass::NotGranted)
            );
            assert!(
                readiness
                    .classification
                    .contains(&match resolved.execution.state {
                        ExecutionState::NotWired => ReadinessClass::NotWired,
                        ExecutionState::ExistingChannelNotWired =>
                            ReadinessClass::ExistingChannelNotWired,
                    })
            );
            if resolved.sdk.is_some() {
                assert!(
                    readiness
                        .classification
                        .contains(&ReadinessClass::SdkNotInstalled)
                );
            } else {
                assert!(
                    readiness
                        .classification
                        .contains(&ReadinessClass::SdkNotApplicable)
                );
            }
        }
    }
    // speech maps to the existing local Kokoro channel with no external SDK: NOT_INSTALLED
    // is deliberately not claimed; the classification says SDK_NOT_APPLICABLE.
    let speech = resolve_plain(&registry, &request(Purpose::Speech, Lane::Fast)).unwrap();
    assert_eq!(speech.provider.id, "local-kokoro");
    assert_eq!(speech.provider.adapter, "existing-local-kokoro");
    assert_eq!(speech.required_capability, Capability::Speech);
    assert!(speech.sdk.is_none());
    assert!(!speech.execution.sdk_installed);
    assert_eq!(
        speech.execution.state,
        ExecutionState::ExistingChannelNotWired
    );
    assert!(speech.embedding_identity.is_none());
    assert_eq!(
        speech.readiness.classification,
        vec![
            ReadinessClass::Registered,
            ReadinessClass::SdkNotApplicable,
            ReadinessClass::ExistingChannelNotWired,
            ReadinessClass::NotGranted,
        ]
    );
    // local LM Studio answer keeps the existing node SDK pin but is not installed/called here.
    let local = resolve_plain(&registry, &request(Purpose::Answer, Lane::Fast)).unwrap();
    assert_eq!(local.provider.id, "lmstudio");
    assert_eq!(
        local.execution.state,
        ExecutionState::ExistingChannelNotWired
    );
    assert!(!local.execution.sdk_installed);
    assert_eq!(local.sdk.as_ref().unwrap().version, "2.0.0");
    assert_eq!(
        local.readiness.classification,
        vec![
            ReadinessClass::Registered,
            ReadinessClass::SdkNotInstalled,
            ReadinessClass::ExistingChannelNotWired,
            ReadinessClass::NotGranted,
        ]
    );
    // hosted candidates carry uninstalled Python SDK pins and NOT_WIRED.
    let hosted = resolve_plain(&registry, &request(Purpose::Answer, Lane::Deep)).unwrap();
    assert_eq!(hosted.provider.id, "openai");
    assert_eq!(hosted.execution.state, ExecutionState::NotWired);
    assert!(!hosted.execution.sdk_installed);
    assert_eq!(hosted.sdk.as_ref().unwrap().version, "3.76.1");
    assert_eq!(
        hosted.readiness.classification,
        vec![
            ReadinessClass::Registered,
            ReadinessClass::SdkNotInstalled,
            ReadinessClass::NotWired,
            ReadinessClass::NotGranted,
        ]
    );
    // document_check names Gemini candidates but declares the worker is not wired.
    let check = resolve_plain(&registry, &request(Purpose::DocumentCheck, Lane::Deep)).unwrap();
    assert_eq!(check.provider.id, "gemini");
    assert_eq!(check.execution.state, ExecutionState::NotWired);
    assert_eq!(check.execution.real_calls, 0);
}

#[test]
fn legacy_configuration_block_is_safe_read_only_and_never_invents_gates() {
    let registry = Registry::load().unwrap();
    // No v1 context: nothing is claimed.
    let plain = resolve_plain(&registry, &request(Purpose::Answer, Lane::Deep)).unwrap();
    let legacy = &plain.legacy_configuration;
    assert_eq!(legacy.source, "v1_model_configuration");
    assert!(legacy.read);
    assert_eq!(legacy.revision, 0);
    assert_eq!(
        legacy.v1_purpose,
        LegacyPurpose::None,
        "no v1 snapshot was supplied; nothing is invented"
    );
    assert!(!legacy.binding_present);
    assert!(legacy.profile_id.is_none());
    assert!(!legacy.credential_bound);
    assert!(legacy.protocol_match.is_none());
    assert!(legacy.model_match.is_none());
    assert!(legacy.permission_gate.is_none());
    assert_eq!(
        legacy.permission_gate_state,
        PermissionGateState::NoKnownGate
    );
    assert_eq!(legacy.execution, plain.execution.state);

    // answer binding on the openai cloud candidate: model differs and the v1 protocol is not
    // the cloud "openai-buffered" protocol, so both are honest false; the known gate is read.
    let snapshot = LegacySnapshot {
        revision: 3,
        v1_purpose: LegacyPurpose::Answer,
        binding: Some(LegacyBinding {
            profile_id: "local-text".into(),
            credential_bound: true,
            protocol: "openai".into(),
            model: "synthetic-answer-model".into(),
        }),
        permission_gate: Some(LegacyGate {
            id: "machine.answer",
            enabled: false,
        }),
    };
    let context = ResolutionContext {
        legacy: Some(&snapshot),
        ..Default::default()
    };
    let answer = registry
        .resolve(&request(Purpose::Answer, Lane::Deep), &context)
        .unwrap();
    let legacy = &answer.legacy_configuration;
    assert_eq!(legacy.revision, 3);
    assert!(legacy.binding_present);
    assert_eq!(legacy.profile_id.as_deref(), Some("local-text"));
    assert!(legacy.credential_bound);
    assert_eq!(legacy.protocol_match, Some(false));
    assert_eq!(legacy.model_match, Some(false));
    assert_eq!(legacy.permission_gate.as_deref(), Some("machine.answer"));
    assert_eq!(legacy.permission_gate_state, PermissionGateState::Disabled);
    assert_eq!(legacy.execution, ExecutionState::NotWired);
    // No endpoint or credential ref string is present in the serialized block.
    let text = serde_json::to_string(&answer).unwrap();
    for secret in ["127.0.0.1", "aak_cred_", "synthetic-answer-model"] {
        assert!(!text.contains(secret), "resolved route leaked {secret}");
    }
    // Actually synthetic-answer-model only appears in model_match computation, not in output.

    // lmstudio fast: the existing v1 loopback openai profile matches the provider affinity and
    // the model, and the gate is enabled.
    let snapshot = LegacySnapshot {
        revision: 7,
        v1_purpose: LegacyPurpose::Answer,
        binding: Some(LegacyBinding {
            profile_id: "local-fast".into(),
            credential_bound: false,
            protocol: "openai".into(),
            model: "qwen3.5-4b".into(),
        }),
        permission_gate: Some(LegacyGate {
            id: "machine.answer",
            enabled: true,
        }),
    };
    let context = ResolutionContext {
        legacy: Some(&snapshot),
        ..Default::default()
    };
    let local = registry
        .resolve(&request(Purpose::Answer, Lane::Fast), &context)
        .unwrap();
    let legacy = &local.legacy_configuration;
    assert_eq!(legacy.protocol_match, Some(true));
    assert_eq!(legacy.model_match, Some(true));
    assert!(!legacy.credential_bound);
    assert_eq!(legacy.permission_gate_state, PermissionGateState::Enabled);

    // material: the v1 cloud protocol mapping exists for openai only; the anthropic default
    // provider has no known v1 protocol affinity, so protocol_match stays null instead of
    // being invented as false.
    let snapshot = LegacySnapshot {
        revision: 2,
        v1_purpose: LegacyPurpose::Material,
        binding: Some(LegacyBinding {
            profile_id: "cloud-material".into(),
            credential_bound: true,
            protocol: "openai-buffered".into(),
            model: "gpt-5".into(),
        }),
        permission_gate: None,
    };
    let context = ResolutionContext {
        legacy: Some(&snapshot),
        ..Default::default()
    };
    let material = registry
        .resolve(&request(Purpose::Material, Lane::Deep), &context)
        .unwrap();
    assert_eq!(material.provider.id, "anthropic");
    assert!(material.legacy_configuration.protocol_match.is_none());
    assert_eq!(material.legacy_configuration.model_match, Some(false));
    assert!(material.legacy_configuration.permission_gate.is_none());
    assert_eq!(
        material.legacy_configuration.permission_gate_state,
        PermissionGateState::NoKnownGate
    );
    // speech has no v1 purpose, so binding lookup is none even with a snapshot present.
    let speech_snapshot = LegacySnapshot {
        revision: 2,
        v1_purpose: LegacyPurpose::None,
        binding: None,
        permission_gate: None,
    };
    let context = ResolutionContext {
        legacy: Some(&speech_snapshot),
        ..Default::default()
    };
    let speech = registry
        .resolve(&request(Purpose::Speech, Lane::Fast), &context)
        .unwrap();
    assert_eq!(speech.legacy_configuration.v1_purpose, LegacyPurpose::None);
    assert!(!speech.legacy_configuration.binding_present);
    assert_eq!(
        speech.legacy_configuration.permission_gate_state,
        PermissionGateState::NoKnownGate
    );
}

#[test]
fn resolver_refuses_unknown_models_and_cross_capability_selection() {
    let registry = Registry::load().unwrap();
    let mut bad = request(Purpose::Answer, Lane::Deep);
    bad.model = Some("openai/not-a-model".into());
    assert_eq!(
        resolve_plain(&registry, &bad).unwrap_err().error,
        "MODEL_UNKNOWN"
    );
    let mut mystery = request(Purpose::Answer, Lane::Deep);
    mystery.model = Some("mystery/model".into());
    assert_eq!(
        resolve_plain(&registry, &mystery).unwrap_err().error,
        "MODEL_PROVIDER_UNKNOWN"
    );
    // selecting the embedding model for a text purpose is refused
    let mut cross = request(Purpose::Answer, Lane::Deep);
    cross.model = Some("openai/text-embedding-3-small".into());
    let err = resolve_plain(&registry, &cross).unwrap_err();
    assert_eq!(err.error, "MODEL_CAPABILITY_MISMATCH");
    // selecting a text model for embedding is refused
    let mut reverse = request(Purpose::Embedding, Lane::Deep);
    reverse.model = Some("openai/gpt-5".into());
    assert_eq!(
        resolve_plain(&registry, &reverse).unwrap_err().error,
        "MODEL_CAPABILITY_MISMATCH"
    );
}

#[test]
fn fallback_is_explicit_bounded_acyclic_and_never_attempted() {
    let registry = Registry::load().unwrap();
    let primary = resolve_plain(&registry, &request(Purpose::Answer, Lane::Deep)).unwrap();
    assert_eq!(primary.model.id, "openai/gpt-5");

    let mut explicit = request(Purpose::Answer, Lane::Deep);
    explicit.fallback_mode = FallbackMode::Explicit;
    explicit.fallback = vec![
        "anthropic/claude-sonnet-4-5".into(),
        "lmstudio/qwen3.5-4b".into(),
    ];
    let resolved = resolve_plain(&registry, &explicit).unwrap();
    assert_eq!(resolved.fallback.mode, FallbackMode::Explicit);
    assert_eq!(resolved.fallback.candidates.len(), 2);
    assert_eq!(
        resolved.fallback.candidates[0].model_id,
        "anthropic/claude-sonnet-4-5"
    );
    assert_eq!(resolved.fallback.candidates[0].capability, Capability::Text);
    assert_eq!(
        resolved.fallback.candidates[0].execution,
        ExecutionState::NotWired
    );
    assert_eq!(
        resolved.fallback.candidates[1].execution,
        ExecutionState::ExistingChannelNotWired
    );
    assert!(
        resolved.fallback.attempted.is_empty(),
        "fallback is audited, never attempted"
    );
    assert_eq!(resolved.execution.real_calls, 0);

    let mut implicit = request(Purpose::Answer, Lane::Deep);
    implicit.fallback = vec!["anthropic/claude-sonnet-4-5".into()];
    assert_eq!(
        resolve_plain(&registry, &implicit).unwrap_err().error,
        "IMPLICIT_FALLBACK_REFUSED"
    );

    let mut empty = request(Purpose::Answer, Lane::Deep);
    empty.fallback_mode = FallbackMode::Explicit;
    assert_eq!(
        resolve_plain(&registry, &empty).unwrap_err().error,
        "FALLBACK_CANDIDATES_REQUIRED"
    );

    let mut cycle = request(Purpose::Answer, Lane::Deep);
    cycle.fallback_mode = FallbackMode::Explicit;
    cycle.fallback = vec!["openai/gpt-5".into()];
    assert_eq!(
        resolve_plain(&registry, &cycle).unwrap_err().error,
        "FALLBACK_CYCLE"
    );

    let mut duplicate = request(Purpose::Answer, Lane::Deep);
    duplicate.fallback_mode = FallbackMode::Explicit;
    duplicate.fallback = vec![
        "anthropic/claude-sonnet-4-5".into(),
        "anthropic/claude-sonnet-4-5".into(),
    ];
    assert_eq!(
        resolve_plain(&registry, &duplicate).unwrap_err().error,
        "FALLBACK_DUPLICATE"
    );

    let mut cross = request(Purpose::Answer, Lane::Deep);
    cross.fallback_mode = FallbackMode::Explicit;
    cross.fallback = vec!["openai/text-embedding-3-small".into()];
    assert_eq!(
        resolve_plain(&registry, &cross).unwrap_err().error,
        "FALLBACK_CAPABILITY_MISMATCH"
    );

    let mut unknown = request(Purpose::Answer, Lane::Deep);
    unknown.fallback_mode = FallbackMode::Explicit;
    unknown.fallback = vec!["openai/not-a-model".into()];
    assert_eq!(
        resolve_plain(&registry, &unknown).unwrap_err().error,
        "FALLBACK_UNKNOWN_MODEL"
    );

    let mut speech = request(Purpose::Speech, Lane::Fast);
    speech.fallback_mode = FallbackMode::Explicit;
    speech.fallback = vec!["openai/gpt-5".into()];
    assert_eq!(
        resolve_plain(&registry, &speech).unwrap_err().error,
        "FALLBACK_CAPABILITY_MISMATCH"
    );
}

#[test]
fn embedding_identity_is_constrained_to_the_fixed_index_identity() {
    let registry = Registry::load().unwrap();
    // No v1 binding: the fixed actual identity resolves, but nothing is claimed as preserved or
    // migrated: preserved=false, NO_EXISTING_BINDING, NOT_PERFORMED, no persistent index.
    let plain = resolve_plain(&registry, &request(Purpose::Embedding, Lane::Deep)).unwrap();
    assert_eq!(
        plain.model.id,
        "lmstudio/text-embedding-qwen3-embedding-0.6b"
    );
    assert_eq!(plain.model.model_id, INDEX_EMBEDDING_MODEL_ID);
    assert_eq!(plain.required_capability, Capability::Embedding);
    assert_eq!(
        plain.execution.state,
        ExecutionState::ExistingChannelNotWired
    );
    let identity = plain.embedding_identity.as_ref().unwrap();
    assert!(
        !identity.preserved,
        "no v1 binding must not claim the existing index is preserved"
    );
    assert!(identity.existing_model_id.is_none());
    assert_eq!(identity.index_model_id, INDEX_EMBEDDING_MODEL_ID);
    assert_eq!(identity.state, EmbeddingIdentityState::NoExistingBinding);
    assert_eq!(identity.migration, EmbeddingMigration::NotPerformed);
    assert!(
        !identity.index_persisted,
        "ranking is query-time; no persistent vector index exists"
    );
    assert_eq!(identity.dimension, "UNKNOWN");
    assert_eq!(identity.model_version, "UNVERIFIED");
    assert_eq!(identity.identity_basis, EmbeddingIdentityBasis::NoV1Binding);
    // With no v1 snapshot the domain call carries no gate; the API layer supplies the known
    // search.semantic gate read and reports ENABLED/DISABLED (never guessed in the domain).
    assert!(plain.legacy_configuration.permission_gate.is_none());
    assert_eq!(
        plain.legacy_configuration.permission_gate_state,
        PermissionGateState::NoKnownGate
    );

    // Matching *complete* v1 binding identity on every existing lane: preserved=true, nothing to
    // migrate; the response still says there is no persistent vector index and no verified
    // dimension/model version.
    let existing = vec![
        index_binding("local-embed-fast", Lane::Fast),
        index_binding("local-embed-deep", Lane::Deep),
    ];
    let context = ResolutionContext {
        existing_embedding_bindings: &existing,
        legacy: None,
    };
    let same = registry
        .resolve(&request(Purpose::Embedding, Lane::Fast), &context)
        .unwrap();
    let identity = same.embedding_identity.as_ref().unwrap();
    assert!(identity.preserved);
    assert_eq!(
        identity.existing_model_id.as_deref(),
        Some(INDEX_EMBEDDING_MODEL_ID)
    );
    assert_eq!(identity.index_model_id, INDEX_EMBEDDING_MODEL_ID);
    assert_eq!(identity.state, EmbeddingIdentityState::Preserved);
    assert_eq!(identity.migration, EmbeddingMigration::NotRequired);
    assert!(!identity.index_persisted);
    assert_eq!(identity.dimension, "UNKNOWN");
    assert_eq!(identity.model_version, "UNVERIFIED");
    assert_eq!(
        identity.identity_basis,
        EmbeddingIdentityBasis::FullV1IdentityMatch
    );

    // Legacy v1 binding with a different model conflicts with the fixed actual identity.
    let mut legacy_binding = index_binding("local-embed", Lane::Deep);
    legacy_binding.model = "some-other-embedding".to_owned();
    let legacy = vec![legacy_binding];
    let context = ResolutionContext {
        existing_embedding_bindings: &legacy,
        legacy: None,
    };
    let changed = registry
        .resolve(&request(Purpose::Embedding, Lane::Deep), &context)
        .unwrap_err();
    assert_eq!(changed.error, "NEEDS_INDEX_REBUILD");
    assert_eq!(changed.status(), 409);
    // Even an explicitly requested model that matches the fixed identity is refused while a
    // conflicting legacy binding exists: the index would still be split.
    let mut fixed_request = request(Purpose::Embedding, Lane::Fast);
    fixed_request.model = Some("lmstudio/text-embedding-qwen3-embedding-0.6b".into());
    assert_eq!(
        registry
            .resolve(&fixed_request, &context)
            .unwrap_err()
            .error,
        "NEEDS_INDEX_REBUILD"
    );

    // Cross-identity primary is refused even with NO v1 binding at all.
    let mut cross_primary = request(Purpose::Embedding, Lane::Deep);
    cross_primary.model = Some("openai/text-embedding-3-small".into());
    let err = resolve_plain(&registry, &cross_primary).unwrap_err();
    assert_eq!(err.error, "NEEDS_INDEX_REBUILD");
    assert_eq!(err.status(), 409);
    // Every fallback candidate is also constrained to the same actual index identity.
    let mut cross_fallback = request(Purpose::Embedding, Lane::Deep);
    cross_fallback.fallback_mode = FallbackMode::Explicit;
    cross_fallback.fallback = vec!["openai/text-embedding-3-small".into()];
    let err = resolve_plain(&registry, &cross_fallback).unwrap_err();
    assert_eq!(err.error, "NEEDS_INDEX_REBUILD");
    assert_eq!(err.status(), 409);
    // Cross-identity fallback is refused even over a matching existing v1 binding.
    let context = ResolutionContext {
        existing_embedding_bindings: &existing,
        legacy: None,
    };
    assert_eq!(
        registry
            .resolve(&cross_fallback, &context)
            .unwrap_err()
            .error,
        "NEEDS_INDEX_REBUILD"
    );
    // Same-identity fallback is accepted only if it is the same model; that repeats the primary.
    let same_identity = registry
        .resolve(&request(Purpose::Embedding, Lane::Deep), &context)
        .unwrap();
    assert_eq!(same_identity.model.model_id, INDEX_EMBEDDING_MODEL_ID);
    // non-embedding purposes never carry embedding identity state
    assert!(
        resolve_plain(&registry, &request(Purpose::Answer, Lane::Deep))
            .unwrap()
            .embedding_identity
            .is_none()
    );
    let context = ResolutionContext {
        existing_embedding_bindings: &legacy,
        legacy: None,
    };
    let answer = registry
        .resolve(&request(Purpose::Answer, Lane::Deep), &context)
        .unwrap();
    assert!(
        answer.embedding_identity.is_none(),
        "a legacy embedding binding does not block text purposes"
    );
}

#[test]
fn embedding_identity_requires_the_complete_fixed_binding_identity_not_just_model_id() {
    let registry = Registry::load().unwrap();
    let binding = |mutate: &dyn Fn(&mut ExistingEmbeddingBinding)| {
        let mut b = index_binding("local-embed", Lane::Deep);
        mutate(&mut b);
        vec![b]
    };
    let refused = |bindings: Vec<ExistingEmbeddingBinding>, lane: Lane| {
        let context = ResolutionContext {
            existing_embedding_bindings: &bindings,
            legacy: None,
        };
        let error = registry
            .resolve(&request(Purpose::Embedding, lane), &context)
            .expect_err("incomplete binding identity must be refused");
        assert_eq!(error.error, "NEEDS_INDEX_REBUILD");
        assert_eq!(error.status(), 409);
    };
    // Same model id, incompatible v1 protocol: not the fixed index binding.
    refused(binding(&|b| b.protocol = "ollama".into()), Lane::Deep);
    // Same model id, cloud HTTPS endpoint: not the local worker endpoint.
    refused(
        binding(&|b| b.endpoint = "https://api.openai.com/v1".into()),
        Lane::Deep,
    );
    // Other loopback ports / paths / IPv6 are not the exact endpoint used by semantic_ranking.py.
    refused(
        binding(&|b| b.endpoint = "http://127.0.0.1:1235/v1".into()),
        Lane::Deep,
    );
    refused(
        binding(&|b| b.endpoint = "http://127.0.0.1:1234".into()),
        Lane::Deep,
    );
    refused(
        binding(&|b| b.endpoint = "http://localhost:1234/v1".into()),
        Lane::Deep,
    );
    refused(
        binding(&|b| b.endpoint = "http://[::1]:1234/v1".into()),
        Lane::Deep,
    );
    // A bound credential is not the proven unauthenticated local embedding binding.
    refused(binding(&|b| b.credential_bound = true), Lane::Deep);
    // Even an explicit request naming the fixed model is refused over an unconfirmed binding.
    let mut explicit = request(Purpose::Embedding, Lane::Deep);
    explicit.model = Some("lmstudio/text-embedding-qwen3-embedding-0.6b".into());
    let unconfirmed = binding(&|b| b.protocol = "ollama".into());
    let context = ResolutionContext {
        existing_embedding_bindings: &unconfirmed,
        legacy: None,
    };
    assert_eq!(
        registry.resolve(&explicit, &context).unwrap_err().error,
        "NEEDS_INDEX_REBUILD"
    );

    // Both lanes participate: one good lane and one bad lane is still unconfirmed for every lane.
    for fast_bad in [false, true] {
        let mut fast = index_binding("local-embed-fast", Lane::Fast);
        let mut deep = index_binding("local-embed-deep", Lane::Deep);
        if fast_bad {
            fast.protocol = "ollama".into();
        } else {
            deep.protocol = "ollama".into();
        }
        let both = vec![fast, deep];
        for lane in [Lane::Fast, Lane::Deep] {
            let context = ResolutionContext {
                existing_embedding_bindings: &both,
                legacy: None,
            };
            let error = registry
                .resolve(&request(Purpose::Embedding, lane), &context)
                .unwrap_err();
            assert_eq!(error.error, "NEEDS_INDEX_REBUILD");
            assert_eq!(error.status(), 409);
        }
    }

    // Model-id equality alone is also insufficient on the candidate side: a same-named Qwen
    // embedding model registered under another provider/protocol (e.g. ollama) is not the fixed
    // local LM Studio index identity, as primary or as an explicit fallback.
    let mut value = snapshot();
    value["models"].as_array_mut().unwrap().push(json!({
        "id": "ollama/text-embedding-qwen3-embedding-0.6b",
        "provider_id": "ollama",
        "model_id": INDEX_EMBEDDING_MODEL_ID,
        "display_name": "same-named qwen embedding on ollama (synthetic test)",
        "source": "synthetic test",
        "capabilities": ["embedding"],
        "context_window": null,
        "max_output_tokens": null,
        "qualification": "NOT_QUALIFIED"
    }));
    let mutated =
        from_value(value).expect("synthetic same-named ollama embedding is structurally valid");
    let mut same_name_primary = request(Purpose::Embedding, Lane::Deep);
    same_name_primary.model = Some("ollama/text-embedding-qwen3-embedding-0.6b".into());
    let error = resolve_plain(&mutated, &same_name_primary).unwrap_err();
    assert_eq!(error.error, "NEEDS_INDEX_REBUILD");
    assert_eq!(error.status(), 409);
    let mut same_name_fallback = request(Purpose::Embedding, Lane::Deep);
    same_name_fallback.fallback_mode = FallbackMode::Explicit;
    same_name_fallback.fallback = vec!["ollama/text-embedding-qwen3-embedding-0.6b".into()];
    let error = resolve_plain(&mutated, &same_name_fallback).unwrap_err();
    assert_eq!(error.error, "NEEDS_INDEX_REBUILD");
    assert_eq!(error.status(), 409);
}

#[test]
fn shared_boundary_fixtures_agree_between_serde_shape_validation_and_resolver() {
    let registry = Registry::load().unwrap();
    let document: Value = serde_json::from_str(RESOLVE_CASES).unwrap();
    assert_eq!(
        document["schema"],
        "archeaxis.model-provider-resolve-cases/v1"
    );
    let cases = document["cases"].as_array().unwrap();
    assert!(cases.len() >= 40, "shared fixture set is too small");
    let mut schema_invalid = 0;
    let mut semantic_refusals = 0;
    let mut accepted = 0;
    for case in cases {
        let name = case["name"].as_str().unwrap();
        let schema_valid = case["request_schema_valid"].as_bool().unwrap();
        let expected_rejection = case["rejection"].as_str();
        let expected_status = case["status"].as_u64().map(|value| value as u16);
        let parsed = serde_json::from_value::<ResolveRequest>(case["request"].clone());
        let shape_valid = parsed
            .as_ref()
            .ok()
            .and_then(|request| validate_request(request).ok())
            .is_some();
        assert_eq!(
            shape_valid, schema_valid,
            "{name}: Rust serde+validate_request must agree with the JSON Schema"
        );
        match parsed {
            Err(_) => {
                schema_invalid += 1;
                assert_eq!(
                    expected_rejection,
                    Some("MODEL_RESOLVE_REQUEST_INVALID"),
                    "{name}"
                );
                assert_eq!(expected_status, Some(422), "{name}");
            }
            Ok(request) => match validate_request(&request) {
                Err(error) => {
                    schema_invalid += 1;
                    assert_eq!(error.error, "MODEL_RESOLVE_REQUEST_INVALID", "{name}");
                    assert_eq!(error.status(), 422, "{name}");
                    assert_eq!(
                        expected_rejection,
                        Some("MODEL_RESOLVE_REQUEST_INVALID"),
                        "{name}"
                    );
                }
                Ok(()) => match registry.resolve(&request, &ResolutionContext::default()) {
                    Ok(_) => {
                        accepted += 1;
                        assert!(
                            expected_rejection.is_none(),
                            "{name}: expected refusal {expected_rejection:?}"
                        );
                        assert!(
                            expected_status.is_none(),
                            "{name}: expected status {expected_status:?}"
                        );
                    }
                    Err(error) => {
                        semantic_refusals += 1;
                        assert_eq!(Some(error.error.as_str()), expected_rejection, "{name}");
                        assert_eq!(Some(error.status()), expected_status, "{name}");
                    }
                },
            },
        }
    }
    assert!(
        schema_invalid >= 20,
        "expected many schema-level negatives, got {schema_invalid}"
    );
    assert!(
        semantic_refusals >= 10,
        "expected many resolver-level refusals, got {semantic_refusals}"
    );
    assert!(accepted >= 5, "expected accepted requests, got {accepted}");
    // Every `request_schema_valid` claim must also hold under the schema's exact ModelId rules.
    for case in cases {
        let name = case["name"].as_str().unwrap();
        let request = &case["request"];
        let schema_valid = case["request_schema_valid"].as_bool().unwrap();
        if let Some(model) = request.get("model").and_then(Value::as_str) {
            let valid = model_id_is_valid(model);
            assert!(
                valid || !schema_valid,
                "{name}: model should be schema-invalid"
            );
        }
        if let Some(fallback) = request.get("fallback").and_then(Value::as_array) {
            let over = fallback.len() > 8;
            if over {
                assert!(
                    !schema_valid,
                    "{name}: more than 8 fallbacks must be schema-invalid"
                );
            }
            for item in fallback {
                if let Some(id) = item.as_str() {
                    if !model_id_is_valid(id) {
                        assert!(
                            !schema_valid,
                            "{name}: invalid fallback id {id:?} must be schema-invalid"
                        );
                    }
                }
            }
        }
    }
}

#[test]
fn resolve_request_wire_shape_is_strict() {
    let parsed: ResolveRequest = serde_json::from_value(json!({
        "purpose": "speech", "lane": "fast"
    }))
    .unwrap();
    assert_eq!(parsed.fallback_mode, FallbackMode::None);
    assert!(parsed.fallback.is_empty());
    assert!(validate_request(&parsed).is_ok());
    let unknown = serde_json::from_value::<ResolveRequest>(json!({
        "purpose": "answer", "lane": "deep", "allow_fallback": true
    }));
    assert!(
        unknown.is_err(),
        "unknown fields must be refused, so implicit fallback flags cannot be passed"
    );
    let bad_purpose =
        serde_json::from_value::<ResolveRequest>(json!({"purpose": "transcribe", "lane": "fast"}));
    assert!(bad_purpose.is_err());
    let bad_mode = serde_json::from_value::<ResolveRequest>(json!({
        "purpose": "answer", "lane": "deep", "fallback_mode": "auto"
    }));
    assert!(bad_mode.is_err());
    // Serde accepts these strings as strings; validate_request applies the schema's ModelId
    // pattern / maxLength and fallback maxItems rules.
    let long = "openai/".to_owned() + &"a".repeat(154);
    assert_eq!(long.len(), 161);
    let ok = ResolveRequest {
        purpose: Purpose::Answer,
        lane: Lane::Deep,
        model: Some("openai/gpt-5".into()),
        fallback_mode: FallbackMode::None,
        fallback: vec![],
    };
    assert!(validate_request(&ok).is_ok());
    for bad in [
        "",
        "gpt-5",
        "OpenAI/gpt-5",
        "openai/",
        "/gpt-5",
        "openai/gpt 5",
        "openai/gpt-5/extra",
        long.as_str(),
    ] {
        let mut request = ok.clone();
        request.model = Some(bad.to_owned());
        let error = validate_request(&request).unwrap_err();
        assert_eq!(
            error.error, "MODEL_RESOLVE_REQUEST_INVALID",
            "model {bad:?}"
        );
        assert_eq!(error.status(), 422);
    }
    let mut too_many = ok.clone();
    too_many.fallback_mode = FallbackMode::Explicit;
    too_many.fallback = (0..9).map(|i| format!("openai/m{i}")).collect();
    assert_eq!(
        validate_request(&too_many).unwrap_err().error,
        "MODEL_RESOLVE_REQUEST_INVALID"
    );
    let mut eight = ok.clone();
    eight.fallback_mode = FallbackMode::Explicit;
    eight.fallback = (0..8).map(|i| format!("openai/m{i}")).collect();
    assert!(
        validate_request(&eight).is_ok(),
        "exactly eight fallback candidates are schema-valid"
    );
    let mut bad_candidate = ok.clone();
    bad_candidate.fallback_mode = FallbackMode::Explicit;
    bad_candidate.fallback = vec!["mystery/model".into(), "bad id".into()];
    assert_eq!(
        validate_request(&bad_candidate).unwrap_err().error,
        "MODEL_RESOLVE_REQUEST_INVALID"
    );
    // ModelId boundary: 160 chars is accepted by shape validation (registration is separate).
    let mut at_limit = ok.clone();
    at_limit.model = Some("openai/".to_owned() + &"a".repeat(153));
    assert_eq!(at_limit.model.as_ref().unwrap().len(), 160);
    assert!(validate_request(&at_limit).is_ok());
}

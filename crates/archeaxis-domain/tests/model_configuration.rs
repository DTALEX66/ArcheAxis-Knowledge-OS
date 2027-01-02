use archeaxis_domain::model_configuration::*;
use archeaxis_store_sqlite::init_workspace;
use std::collections::BTreeMap;
fn configuration() -> Configuration {
    Configuration {
        workspace_id: "a".repeat(32),
        restore_epoch: "initial".into(),
        schema: "archeaxis.model-configuration/v1".into(),
        revision: 0,
        providers: Default::default(),
        options: Default::default(),
        speech: None,
        routing: None,
        profiles: BTreeMap::from([(
            "local".into(),
            Profile {
                endpoint: "http://127.0.0.1:1234/v1".into(),
                protocol: "openai".into(),
                model: "synthetic-model".into(),
                credential_ref: None,
                max_tokens: 4096,
                timeout_s: 120,
            },
        )]),
        bindings: vec![
            Binding {
                purpose: Purpose::Answer,
                lane: Lane::Fast,
                profile_id: "local".into(),
            },
            Binding {
                purpose: Purpose::Retest,
                lane: Lane::Deep,
                profile_id: "local".into(),
            },
        ],
    }
}
#[test]
fn purpose_lane_destination_changes_the_frozen_journal_identity() {
    let base = serde_json::json!({"knowledge_id":"knowledge","question":"same question","max_tokens":512,"timeout_s":20,"client_request_id":"same-id"});
    let mut fast = base.clone();
    fast["model_configuration"] = serde_json::json!({"lane":"fast","configuration_revision":1,"profile":{"model":"m","endpoint":"http://127.0.0.1:1/v1"}});
    let mut deep = fast.clone();
    deep["model_configuration"]["lane"] = "deep".into();
    let fingerprint = archeaxis_domain::ui_state::machine_request_fingerprint;
    assert_ne!(fingerprint("answer", &fast), fingerprint("answer", &deep));
    deep = fast.clone();
    deep["model_configuration"]["configuration_revision"] = 2.into();
    assert_ne!(fingerprint("answer", &fast), fingerprint("answer", &deep));
    deep = fast.clone();
    deep["model_configuration"]["profile"]["endpoint"] = "http://127.0.0.1:2/v1".into();
    assert_ne!(fingerprint("answer", &fast), fingerprint("answer", &deep));
    assert_ne!(fingerprint("answer", &base), fingerprint("answer", &fast));
}
#[test]
fn cas_restart_frozen_purpose_and_plain_secret_rejection() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite");
    let mut conn = init_workspace(path.to_str().unwrap()).unwrap();
    assert!(!has_saved_configuration(&conn).unwrap());
    assert_eq!(read(&conn).unwrap().revision, 0);
    let mut initial = configuration();
    let identity = read(&conn).unwrap();
    initial.workspace_id = identity.workspace_id;
    initial.restore_epoch = identity.restore_epoch;
    let first = put(&mut conn, 0, initial).unwrap();
    assert_eq!(first.revision, 1);
    assert!(has_saved_configuration(&conn).unwrap());
    assert!(put(&mut conn, 0, configuration()).is_err());
    let r = resolve(&conn, Purpose::Answer, Lane::Fast).unwrap();
    assert_current(&conn, &r).unwrap();
    assert!(resolve(&conn, Purpose::Answer, Lane::Deep).is_err());
    drop(conn);
    let mut conn = init_workspace(path.to_str().unwrap()).unwrap();
    assert_eq!(read(&conn).unwrap(), first);
    let mut next = first.clone();
    next.profiles.get_mut("local").unwrap().model = "another-model".into();
    put(&mut conn, 1, next).unwrap();
    assert!(assert_current(&conn, &r).is_err());
    let mut raw = serde_json::to_value(configuration()).unwrap();
    raw["profiles"]["local"]["api_key"] = "synthetic-not-a-real-secret".into();
    assert!(serde_json::from_value::<Configuration>(raw).is_err());
    let mut invalid = configuration();
    invalid.profiles.get_mut("local").unwrap().endpoint = "https://external.invalid/v1".into();
    assert!(validate(&invalid).is_err());
    assert_eq!(
        conn.query_row("SELECT COUNT(*) FROM knowledge", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        0
    );
}
#[test]
fn embedding_change_requires_index_plan() {
    let dir = tempfile::tempdir().unwrap();
    let mut conn = init_workspace(dir.path().join("db").to_str().unwrap()).unwrap();
    let mut c = configuration();
    let identity = read(&conn).unwrap();
    c.workspace_id = identity.workspace_id;
    c.restore_epoch = identity.restore_epoch;
    c.bindings.push(Binding {
        purpose: Purpose::Embedding,
        lane: Lane::Fast,
        profile_id: "local".into(),
    });
    let mut c = put(&mut conn, 0, c).unwrap();
    c.profiles.get_mut("local").unwrap().model = "new-embedding".into();
    assert!(
        put(&mut conn, 1, c)
            .unwrap_err()
            .to_string()
            .contains("NEEDS_INDEX_REBUILD")
    );
}

#[test]
fn identity_restore_safe_integer_and_oversized_raw_never_write() {
    let dir = tempfile::tempdir().unwrap();
    let mut a = init_workspace(dir.path().join("a").to_str().unwrap()).unwrap();
    let mut b = init_workspace(dir.path().join("b").to_str().unwrap()).unwrap();
    let mut next = configuration();
    let identity = read(&a).unwrap();
    next.workspace_id = identity.workspace_id;
    next.restore_epoch = identity.restore_epoch;
    assert!(put(&mut b, 0, next.clone()).is_err());
    assert_eq!(read(&b).unwrap().revision, 0);
    let first = put(&mut a, 0, next).unwrap();
    let resolved = resolve(&a, Purpose::Answer, Lane::Fast).unwrap();
    let tx = a.transaction().unwrap();
    archeaxis_store_sqlite::authorization_fence::install_after_restore(&tx).unwrap();
    tx.commit().unwrap();
    assert!(put(&mut a, 1, first.clone()).is_err());
    assert!(assert_current(&a, &resolved).is_err());
    assert_eq!(read(&a).unwrap().revision, 1);
    let mut maximum = read(&a).unwrap();
    maximum.revision = MAX_REVISION;
    let raw = serde_json::to_string(&maximum).unwrap();
    a.execute(
        "UPDATE workspace_meta SET value=?1 WHERE key='product_model_configuration_v1'",
        [&raw],
    )
    .unwrap();
    assert!(put(&mut a, MAX_REVISION, maximum).is_err());
    assert_eq!(read(&a).unwrap().revision, MAX_REVISION);
    let raw = format!("{raw}{}", " ".repeat(512 * 1024));
    a.execute(
        "UPDATE workspace_meta SET value=?1 WHERE key='product_model_configuration_v1'",
        [&raw],
    )
    .unwrap();
    assert!(read(&a).is_err());
    assert!(put(&mut a, 0, first).is_err());
    let unchanged: String = a
        .query_row(
            "SELECT value FROM workspace_meta WHERE key='product_model_configuration_v1'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(unchanged, raw);
}

#[test]
fn companion_and_material_bindings_are_independent_and_frozen() {
    let dir = tempfile::tempdir().unwrap();
    let mut conn = init_workspace(dir.path().join("companion.sqlite").to_str().unwrap()).unwrap();
    let identity = read(&conn).unwrap();
    let mut next = configuration();
    next.workspace_id = identity.workspace_id;
    next.restore_epoch = identity.restore_epoch;
    next.bindings.push(Binding {
        purpose: Purpose::Companion,
        lane: Lane::Fast,
        profile_id: "local".into(),
    });
    put(&mut conn, 0, next).unwrap();
    let frozen = resolve(&conn, Purpose::Companion, Lane::Fast).unwrap();
    assert_eq!(frozen.purpose, Purpose::Companion);
    assert!(resolve(&conn, Purpose::Material, Lane::Fast).is_err());
    assert_current(&conn, &frozen).unwrap();
    let mut changed = read(&conn).unwrap();
    changed.profiles.get_mut("local").unwrap().endpoint = "http://127.0.0.1:1235/v1".into();
    put(&mut conn, 1, changed).unwrap();
    assert!(assert_current(&conn, &frozen).is_err());
}

#[test]
fn buffered_cloud_is_material_only_and_requires_opaque_credential() {
    let mut c = configuration();
    c.bindings = vec![Binding {
        purpose: Purpose::Material,
        lane: Lane::Fast,
        profile_id: "local".into(),
    }];
    let p = c.profiles.get_mut("local").unwrap();
    p.endpoint = "https://api.openai.com/v1".into();
    p.protocol = "openai-buffered".into();
    p.timeout_s = 60;
    p.credential_ref = Some(format!("aak_cred_{}", "a".repeat(32)));
    validate(&c).unwrap();
    for purpose in [
        Purpose::Answer,
        Purpose::Retest,
        Purpose::Companion,
        Purpose::Embedding,
        Purpose::DocumentCheck,
    ] {
        c.bindings[0].purpose = purpose;
        assert!(validate(&c).is_err());
    }
    c.bindings[0].purpose = Purpose::Material;
    c.bindings[0].lane = Lane::Deep;
    validate(&c).unwrap();
    for credential in [
        None,
        Some("secret".into()),
        Some(format!("aak_cred_{}", "A".repeat(32))),
    ] {
        c.profiles.get_mut("local").unwrap().credential_ref = credential;
        assert!(validate(&c).is_err());
    }
}
#[test]
fn cloud_endpoint_rejects_private_and_ambiguous_authorities_without_loosening_local() {
    let mut c = configuration();
    c.bindings.clear();
    let p = c.profiles.get_mut("local").unwrap();
    p.protocol = "openai-buffered".into();
    p.timeout_s = 60;
    p.credential_ref = Some(format!("aak_cred_{}", "1".repeat(32)));
    for endpoint in [
        "http://api.openai.com/v1",
        "https://127.0.0.1/v1",
        "https://10.0.0.1/v1",
        "https://[::1]/v1",
        "https://localhost/v1",
        "https://host.local/v1",
        "https://host.internal/v1",
        "https://host.home.arpa/v1",
        "https://user@api.openai.com/v1",
        "https://api.openai.com/v1?q=a",
        "https://api.openai.com/v1#fragment",
        "https://api.openai.com./v1",
        "https://api.openai.com:0/v1",
        "https://api.openai.com:8443/v1",
        "https://api.openai.com/v1.0",
        "https://api.openai.com/a//b",
        "https://api.openai.com/%2e",
        "https://api.openai.com\\@localhost/v1",
    ] {
        c.profiles.get_mut("local").unwrap().endpoint = endpoint.into();
        assert!(validate(&c).is_err(), "{endpoint}");
    }
    for protocol in ["openai", "ollama"] {
        let p = c.profiles.get_mut("local").unwrap();
        p.endpoint = "https://api.openai.com/v1".into();
        p.protocol = protocol.into();
        assert!(validate(&c).is_err());
    }
}

fn provider_setup(destination: Destination) -> Configuration {
    let mut c = configuration();
    c.bindings = vec![Binding {
        purpose: Purpose::Research,
        lane: Lane::Deep,
        profile_id: "local".into(),
    }];
    let (protocol, endpoint, auth) = match destination {
        Destination::Local => ("openai", "http://127.0.0.1:1234/v1", "none"),
        Destination::SelfHosted => ("ollama", "http://10.1.2.3:11434", "none"),
        Destination::Cloud => ("anthropic", "https://api.anthropic.com", "x-api-key"),
    };
    let p = c.profiles.get_mut("local").unwrap();
    p.endpoint = endpoint.into();
    p.protocol = protocol.into();
    p.timeout_s = 60;
    p.credential_ref = (auth != "none").then(|| format!("aak_cred_{}", "d".repeat(32)));
    c.providers.insert(
        "provider".into(),
        Provider {
            name: "Independent provider".into(),
            destination,
            protocol: p.protocol.clone(),
            endpoint: p.endpoint.clone(),
            auth: auth.into(),
            credential_ref: p.credential_ref.clone(),
        },
    );
    c.options.insert(
        "local".into(),
        ModelOptions {
            provider_id: "provider".into(),
            name: "Model".into(),
            context_tokens: 8192,
            concurrency: 2,
            capabilities: vec!["text".into(), "structured".into()],
            parameters: Default::default(),
        },
    );
    c
}

fn address(c: &mut Configuration, endpoint: &str) {
    c.providers.get_mut("provider").unwrap().endpoint = endpoint.into();
    c.profiles.get_mut("local").unwrap().endpoint = endpoint.into();
}

#[test]
fn provider_profiles_preserve_legacy_identity_and_are_bounded_independently_of_presets() {
    let legacy = configuration();
    let json = serde_json::to_value(&legacy).unwrap();
    assert!(
        json.get("options").is_none()
            && json.get("providers").is_none()
            && json.get("speech").is_none()
    );
    assert_eq!(
        serde_json::from_value::<Configuration>(json).unwrap(),
        legacy
    );
    let mut c = provider_setup(Destination::Local);
    for i in 1..256 {
        c.profiles
            .insert(format!("p{i}"), c.profiles["local"].clone());
        c.options
            .insert(format!("p{i}"), c.options["local"].clone());
    }
    validate(&c).unwrap();
    c.profiles
        .insert("extra".into(), c.profiles["local"].clone());
    assert!(validate(&c).is_err());
    c.profiles.remove("extra");
    for i in 1..128 {
        c.providers
            .insert(format!("s{i}"), c.providers["provider"].clone());
    }
    validate(&c).unwrap();
    c.providers
        .insert("extra".into(), c.providers["provider"].clone());
    assert!(validate(&c).is_err());
}

#[test]
fn explicit_provider_protocol_destination_credential_and_budget_must_all_match() {
    for (destination, valid, invalid) in [
        (
            Destination::Local,
            "http://[::1]:1234/v1",
            vec![
                "http://127.0.0.2:1234",
                "http://localhost:1234",
                "http://10.1.2.3:1234",
                "https://127.0.0.1:1234",
                "http://[::1]:1234?secret=ignored",
            ],
        ),
        (
            Destination::SelfHosted,
            "https://[fd00::2]:11434/api",
            vec![
                "http://127.0.0.1:11434",
                "http://169.254.1.1:11434",
                "https://10.1.2.3",
                "http://[::ffff:10.1.2.3]:1234",
                "http://10.0.0.1:0123",
                "http://10.0.0.1:1234/../x",
                "http://name.lan:1234",
                "https://api.anthropic.com:443",
            ],
        ),
        (
            Destination::Cloud,
            "https://api.anthropic.com:443/v1",
            vec![
                "http://api.anthropic.com",
                "https://api.anthropic.com:8443",
                "https://[fd00::2]:443",
                "https://10.2.3.4",
                "https://example.org",
                "https://api.anthropic.com/v1#token",
            ],
        ),
    ] {
        let mut c = provider_setup(destination);
        validate(&c).unwrap();
        address(&mut c, valid);
        validate(&c).unwrap();
        for bad in invalid {
            address(&mut c, bad);
            assert!(validate(&c).is_err(), "{bad}");
        }
    }
    let mut c = provider_setup(Destination::Cloud);
    c.providers.get_mut("provider").unwrap().destination = Destination::SelfHosted;
    address(&mut c, "https://172.16.2.3:443");
    validate(&c).unwrap();
    address(&mut c, "http://172.16.2.3:443");
    assert!(validate(&c).is_err());
    for (field, value) in [
        ("context_tokens", serde_json::json!(4096)),
        ("concurrency", serde_json::json!(9)),
        ("provider_id", serde_json::json!("unknown")),
        ("capabilities", serde_json::json!(["text", "text"])),
        ("parameters", serde_json::json!({"temperature":1.01})),
        (
            "parameters",
            serde_json::json!({"top_p":0.5,"temperature":0}),
        ),
        ("parameters", serde_json::json!({"unsupported_param":0})),
    ] {
        let mut json = serde_json::to_value(provider_setup(Destination::Cloud)).unwrap();
        json["options"]["local"][field] = value;
        let changed = serde_json::from_value(json).unwrap();
        assert!(validate(&changed).is_err(), "{field}");
    }
    let mut c = provider_setup(Destination::Cloud);
    c.profiles.get_mut("local").unwrap().endpoint = "https://other.vendor.net".into();
    assert!(validate(&c).is_err());
}

#[test]
fn credential_destination_cannot_be_reassigned_even_after_removal_and_restart() {
    for legacy in [false, true] {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("model.db");
        let mut conn = init_workspace(path.to_str().unwrap()).unwrap();
        let mut c = provider_setup(Destination::Cloud);
        c.workspace_id = read(&conn).unwrap().workspace_id;
        if legacy {
            c.providers.clear();
            c.options.clear();
            c.profiles.get_mut("local").unwrap().protocol = "openai-buffered".into();
            c.bindings[0].purpose = Purpose::Material;
        } else {
            let mut duplicated = c.clone();
            duplicated
                .providers
                .insert("other".into(), c.providers["provider"].clone());
            assert!(validate(&duplicated).is_err());
        }
        let mut saved = put(&mut conn, 0, c).unwrap();
        let pin = resolve(&conn, saved.bindings[0].purpose.clone(), Lane::Deep).unwrap();
        assert_current(&conn, &pin).unwrap();
        let mut cleared = saved.clone();
        cleared.options.clear();
        cleared.profiles.clear();
        cleared.providers.clear();
        cleared.bindings.clear();
        put(&mut conn, 1, cleared).unwrap();
        drop(conn);
        let mut conn = init_workspace(path.to_str().unwrap()).unwrap();
        saved.revision = 2;
        if legacy {
            saved.profiles.get_mut("local").unwrap().endpoint = "https://api.vendor.net".into();
        } else {
            address(&mut saved, "https://api.vendor.net");
        }
        let changed = put(&mut conn, 2, saved.clone()).unwrap_err();
        assert!(
            changed
                .to_string()
                .contains("MODEL_CREDENTIAL_REBIND_REQUIRED")
        );
        assert_eq!(read(&conn).unwrap().revision, 2);
        let fresh = Some(format!("aak_cred_{}", "e".repeat(32)));
        if let Some(p) = saved.providers.get_mut("provider") {
            p.credential_ref = fresh.clone();
        }
        saved.profiles.get_mut("local").unwrap().credential_ref = fresh;
        put(&mut conn, 2, saved).unwrap();
        assert!(assert_current(&conn, &pin).is_err());
    }
}

#[test]
fn saved_profile_probes_require_matching_fences_declared_features_and_per_action_consent() {
    let dir = tempfile::tempdir().unwrap();
    let mut conn = init_workspace(dir.path().join("model.db").to_str().unwrap()).unwrap();
    let mut c = provider_setup(Destination::Cloud);
    c.workspace_id = read(&conn).unwrap().workspace_id;
    let mut saved = put(&mut conn, 0, c).unwrap();
    let mut request = ProbeRequest {
        workspace_id: saved.workspace_id.clone(),
        restore_epoch: saved.restore_epoch.clone(),
        revision: 1,
        operation: "inventory".into(),
        profile_id: "local".into(),
        request_id: "probe".into(),
        external_confirmed: false,
        usage_confirmed: false,
        feature: None,
    };
    assert!(ModelProbe::pin(&conn, request.clone()).is_err());
    request.external_confirmed = true;
    let pin = ModelProbe::pin(&conn, request.clone()).unwrap();
    request.operation = "inference".into();
    assert!(ModelProbe::pin(&conn, request.clone()).is_err());
    request.usage_confirmed = true;
    request.feature = Some("tools".into());
    assert!(ModelProbe::pin(&conn, request.clone()).is_err());
    request.feature = Some("structured".into());
    ModelProbe::pin(&conn, request.clone()).unwrap();
    saved.options.get_mut("local").unwrap().name = "Other name".into();
    put(&mut conn, 1, saved).unwrap();
    assert!(pin.assert_current(&conn).is_err());
    assert!(ModelProbe::pin(&conn, request).is_err());
}

#[test]
fn explicit_semantic_course_and_text_lanes_stay_local_and_match_declared_protocols() {
    let mut c = provider_setup(Destination::Local);
    assert!(c.supports("local", &Purpose::Course));
    assert!(!c.supports("local", &Purpose::Rerank));
    c.options.get_mut("local").unwrap().capabilities = vec!["embedding".into(), "rerank".into()];
    assert!(!c.supports("local", &Purpose::Course));
    assert!(!c.supports("local", &Purpose::Research));
    for purpose in [Purpose::Embedding, Purpose::Rerank] {
        c.bindings[0].purpose = purpose;
        validate(&c).unwrap();
    }
    c.providers.get_mut("provider").unwrap().protocol = "ollama".into();
    c.profiles.get_mut("local").unwrap().protocol = "ollama".into();
    assert!(!c.supports("local", &Purpose::Embedding));
    address(&mut c, "http://127.0.0.1:11434");
    assert!(c.supports("local", &Purpose::Embedding));
    assert!(!c.supports("local", &Purpose::Rerank));
    let mut private = provider_setup(Destination::SelfHosted);
    private
        .options
        .get_mut("local")
        .unwrap()
        .capabilities
        .push("embedding".into());
    assert!(!private.supports("local", &Purpose::Embedding));
    assert!(!private.is_local_lane("local"));
    assert!(private.supports("local", &Purpose::Research));
    let mut local = provider_setup(Destination::Local);
    local
        .options
        .get_mut("local")
        .unwrap()
        .parameters
        .insert("top_p".into(), 1.into());
    assert!(!local.supports("local", &Purpose::Answer));
    assert!(!local.supports("local", &Purpose::Course));
    assert!(local.supports("local", &Purpose::Material));
}

#[test]
fn speech_selection_is_optional_local_only_and_never_a_text_model_override() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("speech.db");
    let mut conn = init_workspace(db.to_str().unwrap()).unwrap();
    let mut c = configuration();
    c.workspace_id = read(&conn).unwrap().workspace_id;
    for (asr, tts) in [
        ("installed", "disabled"),
        ("disabled", "installed"),
        ("whisper_small-v3", "kokoro-v1_1-zh:zf_001"),
    ] {
        c.speech = Some(SpeechSelection {
            asr: asr.into(),
            tts: tts.into(),
        });
        validate(&c).unwrap();
    }
    let mut saved = put(&mut conn, 0, c).unwrap();
    drop(conn);
    let conn = init_workspace(db.to_str().unwrap()).unwrap();
    assert_eq!(read(&conn).unwrap(), saved);
    let r = resolve(&conn, Purpose::Answer, Lane::Fast).unwrap();
    assert!(serde_json::to_value(r).unwrap().get("speech").is_none());
    for asr in [
        "",
        "_private",
        "name.with.dot",
        "../outside",
        "C:\\folder",
        "remote:asr",
        &"a".repeat(97),
    ] {
        saved.speech.as_mut().unwrap().asr = asr.into();
        assert!(validate(&saved).is_err());
    }
    saved.speech = Some(SpeechSelection {
        asr: "installed".into(),
        tts: "arbitrary-provider".into(),
    });
    assert!(validate(&saved).is_err());
}

#[test]
fn course_bound_deep_profile_cannot_be_replaced_with_other_local_profile() {
    let dir = tempfile::tempdir().unwrap();
    let mut conn = init_workspace(dir.path().join("db").to_str().unwrap()).unwrap();
    let initial = read(&conn).unwrap();
    let mut cfg = configuration();
    cfg.workspace_id = initial.workspace_id.clone();
    cfg.restore_epoch = initial.restore_epoch.clone();
    let other = cfg.profiles["local"].clone();
    cfg.profiles.insert("other".into(), other);
    cfg.bindings.push(Binding {
        purpose: Purpose::Course,
        lane: Lane::Deep,
        profile_id: "local".into(),
    });
    let saved = put(&mut conn, 0, cfg).unwrap();
    let pin = CourseProfile {
        workspace_id: saved.workspace_id.clone(),
        restore_epoch: saved.restore_epoch.clone(),
        revision: saved.revision,
        profile_id: "local".into(),
    };
    assert!(pin.resolve(&conn, "synthetic-model").is_ok());
    let other_pin = CourseProfile {
        profile_id: "other".into(),
        ..pin.clone()
    };
    assert!(other_pin.resolve(&conn, "synthetic-model").is_err());
    let mut cleared = saved.clone();
    cleared.bindings.retain(|b| b.purpose != Purpose::Course);
    let next = put(&mut conn, saved.revision, cleared).unwrap();
    assert!(pin.resolve(&conn, "synthetic-model").is_err());
    let new_pin = CourseProfile {
        revision: next.revision,
        ..pin
    };
    assert!(new_pin.resolve(&conn, "synthetic-model").is_err());
}

#[test]
fn main_preferences_persist_and_validate_materialized_assignments_without_runtime_fallback() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("routing.sqlite");
    let mut conn = init_workspace(path.to_str().unwrap()).unwrap();
    let identity = read(&conn).unwrap();
    let mut next = configuration();
    next.workspace_id = identity.workspace_id;
    next.restore_epoch = identity.restore_epoch;
    let second = Profile {
        model: "secondary".into(),
        ..next.profiles["local"].clone()
    };
    next.profiles.insert("secondary".into(), second);
    next.routing = Some(RoutingPreferences {
        main_models: vec![
            MainModel {
                lane: Lane::Fast,
                profile_id: "local".into(),
            },
            MainModel {
                lane: Lane::Fast,
                profile_id: "secondary".into(),
            },
        ],
        rules: vec![
            PurposeRule {
                purpose: Purpose::Answer,
                lane: Lane::Fast,
                assignment: Assignment::Inherit,
            },
            PurposeRule {
                purpose: Purpose::Material,
                lane: Lane::Fast,
                assignment: Assignment::Disabled,
            },
        ],
    });
    let saved = put(&mut conn, 0, next).unwrap();
    assert_eq!(
        resolve(&conn, Purpose::Answer, Lane::Fast)
            .unwrap()
            .profile_id,
        "local"
    );
    assert!(
        matches!(resolve(&conn, Purpose::Material, Lane::Fast), Err(rusqlite::Error::InvalidParameterName(reason)) if reason == "MODEL_PURPOSE_DISABLED")
    );
    drop(conn);
    let mut conn = init_workspace(path.to_str().unwrap()).unwrap();
    assert_eq!(read(&conn).unwrap(), saved);
    let mut forged = saved.clone();
    forged.bindings[0].profile_id = "secondary".into();
    assert!(put(&mut conn, saved.revision, forged).is_err());
    let mut forged = saved.clone();
    forged.bindings.push(Binding {
        purpose: Purpose::Material,
        lane: Lane::Fast,
        profile_id: "local".into(),
    });
    assert!(put(&mut conn, saved.revision, forged).is_err());
    let mut reordered = saved.clone();
    reordered.routing.as_mut().unwrap().main_models.swap(0, 1);
    assert!(put(&mut conn, saved.revision, reordered.clone()).is_err());
    reordered.bindings[0].profile_id = "secondary".into();
    let updated = put(&mut conn, saved.revision, reordered).unwrap();
    assert_eq!(
        resolve(&conn, Purpose::Answer, Lane::Fast)
            .unwrap()
            .profile_id,
        "secondary"
    );
    assert_eq!(
        resolve(&conn, Purpose::Retest, Lane::Deep)
            .unwrap()
            .profile_id,
        "local"
    );
    assert!(
        matches!(resolve(&conn, Purpose::Material, Lane::Fast), Err(rusqlite::Error::InvalidParameterName(reason)) if reason == "MODEL_PURPOSE_DISABLED")
    );
    assert_eq!(read(&conn).unwrap(), updated);
}

#[test]
fn vision_requires_explicit_local_capability_and_exact_protocol() {
    let mut local = provider_setup(Destination::Local);
    local.bindings[0].purpose = Purpose::Vision;
    assert!(validate(&local).is_err());
    local
        .options
        .get_mut("local")
        .unwrap()
        .capabilities
        .push("vision".into());
    validate(&local).unwrap();
    assert!(local.supports("local", &Purpose::Vision));
    address(&mut local, "http://127.0.0.1:1234");
    assert!(validate(&local).is_err());
    let mut cloud = provider_setup(Destination::Cloud);
    cloud.bindings[0].purpose = Purpose::Vision;
    cloud
        .options
        .get_mut("local")
        .unwrap()
        .capabilities
        .push("vision".into());
    assert!(validate(&cloud).is_err());
    let legacy = configuration();
    assert!(!legacy.supports("local", &Purpose::Vision));
}

#[test]
fn saved_document_check_rejects_missing_disabled_and_legacy_local_model_without_fallback() {
    let dir = tempfile::tempdir().unwrap();
    let mut conn = init_workspace(dir.path().join("db").to_str().unwrap()).unwrap();
    assert!(selected_document_check(&conn).unwrap().is_none());
    let mut c = read(&conn).unwrap();
    c.routing = Some(RoutingPreferences {
        main_models: vec![],
        rules: vec![PurposeRule {
            purpose: Purpose::DocumentCheck,
            lane: Lane::Deep,
            assignment: Assignment::Disabled,
        }],
    });
    let mut c = put(&mut conn, 0, c).unwrap();
    assert!(
        matches!(selected_document_check(&conn),Err(rusqlite::Error::InvalidParameterName(code)) if code=="MODEL_PURPOSE_DISABLED")
    );
    assert!(
        assert_document_check_current(&conn, &serde_json::json!({"provider":"legacy"})).is_err()
    );
    c.routing = None;
    let mut c = put(&mut conn, 1, c).unwrap();
    assert!(
        matches!(selected_document_check(&conn),Err(rusqlite::Error::InvalidParameterName(code)) if code=="MODEL_PURPOSE_UNBOUND")
    );
    c.profiles.insert(
        "legacy".into(),
        configuration().profiles.remove("local").unwrap(),
    );
    c.bindings.push(Binding {
        purpose: Purpose::DocumentCheck,
        lane: Lane::Deep,
        profile_id: "legacy".into(),
    });
    put(&mut conn, 2, c).unwrap();
    assert!(
        matches!(selected_document_check(&conn),Err(rusqlite::Error::InvalidParameterName(code)) if code=="MODEL_DOCUMENT_CHECK_UNSUPPORTED")
    );
}

fn manual_empty_rule(purpose: Purpose, lane: Lane) -> PurposeRule {
    serde_json::from_value(serde_json::json!({
        "purpose": purpose, "lane": lane, "assignment": "manual_empty"
    }))
    .unwrap()
}

#[test]
fn manual_empty_restart_is_unbound_and_rejects_old_pins() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("manual-empty.sqlite");
    let mut conn = init_workspace(path.to_str().unwrap()).unwrap();
    let mut cfg = read(&conn).unwrap();
    assert_eq!(cfg.revision, 0);
    assert!(cfg.routing.is_none() && !has_saved_configuration(&conn).unwrap());
    cfg.profiles = configuration().profiles;
    for lane in [Lane::Fast, Lane::Deep] {
        cfg.bindings.push(Binding {
            purpose: Purpose::Companion,
            lane,
            profile_id: "local".into(),
        });
    }
    let legacy = put(&mut conn, 0, cfg).unwrap();
    let pin = resolve(&conn, Purpose::Companion, Lane::Fast).unwrap();
    assert_eq!(read_only(&conn).unwrap(), legacy);
    let mut next = legacy.clone();
    next.bindings.remove(0);
    next.routing = Some(RoutingPreferences {
        main_models: vec![MainModel {
            lane: Lane::Fast,
            profile_id: "local".into(),
        }],
        rules: vec![
            manual_empty_rule(Purpose::Companion, Lane::Fast),
            manual_empty_rule(Purpose::DocumentCheck, Lane::Deep),
            PurposeRule {
                purpose: Purpose::Answer,
                lane: Lane::Fast,
                assignment: Assignment::Disabled,
            },
        ],
    });
    let saved = put(&mut conn, 1, next).unwrap();
    drop(conn);
    let mut conn = init_workspace(path.to_str().unwrap()).unwrap();
    assert_eq!(read_only(&conn).unwrap(), saved);
    assert_eq!(saved.revision, 2);
    assert_eq!(saved.workspace_id, pin.workspace_id);
    assert_eq!(saved.restore_epoch, pin.restore_epoch);
    assert_eq!(saved.profiles, legacy.profiles);
    let deep = resolve(&conn, Purpose::Companion, Lane::Deep).unwrap();
    assert_eq!(deep.profile_id, "local");
    assert_ne!(deep.configuration_sha256, pin.configuration_sha256);
    assert!(matches!(
        assert_current(&conn, &pin),
        Err(rusqlite::Error::InvalidParameterName(s)) if s == "MODEL_PURPOSE_UNBOUND"
    ));
    assert!(matches!(
        selected_document_check(&conn),
        Err(rusqlite::Error::InvalidParameterName(s)) if s == "MODEL_PURPOSE_UNBOUND"
    ));
    assert!(matches!(
        resolve(&conn, Purpose::Answer, Lane::Fast),
        Err(rusqlite::Error::InvalidParameterName(s)) if s == "MODEL_PURPOSE_DISABLED"
    ));
    let mut stale_epoch = saved.clone();
    stale_epoch.restore_epoch = "f".repeat(32);
    for stale in [legacy, stale_epoch] {
        assert!(matches!(
            put(&mut conn, stale.revision, stale),
            Err(rusqlite::Error::InvalidParameterName(s)) if s == "MODEL_CONFIGURATION_CONFLICT"
        ));
        assert_eq!(read(&conn).unwrap(), saved);
    }
    let mut reset = saved;
    reset.routing.as_mut().unwrap().rules.remove(0);
    let mut unassigned = put(&mut conn, 2, reset).unwrap();
    assert_eq!(unassigned.revision, 3);
    assert!(resolve(&conn, Purpose::Companion, Lane::Fast).is_err());
    unassigned
        .routing
        .as_mut()
        .unwrap()
        .rules
        .push(PurposeRule {
            purpose: Purpose::Companion,
            lane: Lane::Fast,
            assignment: Assignment::Inherit,
        });
    assert!(validate(&unassigned).is_err());
    unassigned.bindings.push(Binding {
        purpose: Purpose::Companion,
        lane: Lane::Fast,
        profile_id: "local".into(),
    });
    put(&mut conn, 3, unassigned).unwrap();
    let fresh = resolve(&conn, Purpose::Companion, Lane::Fast).unwrap();
    assert_eq!(fresh.configuration_revision, 4);
    assert_eq!(fresh.profile_id, pin.profile_id);
    assert!(assert_current(&conn, &pin).is_err());
}

#[test]
fn manual_empty_conflicts_wrong_scope_and_index_lock_are_rejected() {
    let mut cfg = configuration();
    let empty = manual_empty_rule(Purpose::Answer, Lane::Fast);
    cfg.routing = Some(RoutingPreferences {
        rules: vec![empty.clone()],
        ..Default::default()
    });
    assert!(validate(&cfg).is_err()); // conflicting materialized binding
    cfg.bindings.clear();
    validate(&cfg).unwrap();
    cfg.routing.as_mut().unwrap().rules.push(empty);
    assert!(validate(&cfg).is_err());
    for (purpose, lane) in [
        (Purpose::DocumentCheck, Lane::Fast),
        (Purpose::SpeechInput, Lane::Fast),
        (Purpose::SpeechOutput, Lane::Deep),
        (Purpose::Ocr, Lane::Fast),
    ] {
        cfg.routing.as_mut().unwrap().rules = vec![manual_empty_rule(purpose, lane)];
        assert!(validate(&cfg).is_err());
    }
    let mut wire = serde_json::to_value(&cfg).unwrap();
    wire["routing"]["rules"][0]["assignment"] = "unknown".into();
    assert!(serde_json::from_value::<Configuration>(wire).is_err());

    let dir = tempfile::tempdir().unwrap();
    let mut conn = init_workspace(dir.path().join("db").to_str().unwrap()).unwrap();
    let mut initial = read(&conn).unwrap();
    initial.profiles = cfg.profiles;
    initial.bindings.push(Binding {
        purpose: Purpose::Embedding,
        lane: Lane::Fast,
        profile_id: "local".into(),
    });
    let saved = put(&mut conn, 0, initial).unwrap();
    let mut changed = saved.clone();
    changed.bindings.clear();
    changed.routing = Some(RoutingPreferences {
        rules: vec![manual_empty_rule(Purpose::Embedding, Lane::Fast)],
        ..Default::default()
    });
    assert!(matches!(
        put(&mut conn, 1, changed),
        Err(rusqlite::Error::InvalidParameterName(s)) if s == "NEEDS_INDEX_REBUILD"
    ));
    assert_eq!(read(&conn).unwrap(), saved);
}

#[test]
fn manual_empty_wire_read_never_silently_downgrades() {
    // Inject an independently encoded next-version wire image in an isolated
    // store. A reader that cannot decode it must not reset it or select a model.
    let dir = tempfile::tempdir().unwrap();
    let mut conn = init_workspace(dir.path().join("db").to_str().unwrap()).unwrap();
    let cfg = read(&conn).unwrap();
    let old = put(&mut conn, 0, cfg).unwrap();
    let mut wire = serde_json::to_value(&old).unwrap();
    wire["revision"] = 2.into();
    wire["routing"] = serde_json::json!({
        "main_models": [],
        "rules": [{"purpose":"companion","lane":"fast","assignment":"manual_empty"}]
    });
    let raw = wire.to_string();
    let key = "product_model_configuration_v1";
    conn.execute(
        "UPDATE workspace_meta SET value=?1 WHERE key=?2",
        rusqlite::params![raw, key],
    )
    .unwrap();
    let result = read(&conn);
    let denied = resolve(&conn, Purpose::Companion, Lane::Fast).unwrap_err();
    let stale = put(&mut conn, old.revision, old).unwrap_err();
    let after: String = conn
        .query_row(
            "SELECT value FROM workspace_meta WHERE key=?1",
            [key],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(after, raw);
    eprintln!("manual_empty wire unchanged, resolve={denied:?}, stale={stale:?}");
    assert_eq!(serde_json::to_value(result.unwrap()).unwrap(), wire);
    assert!(
        matches!(denied, rusqlite::Error::InvalidParameterName(s) if s == "MODEL_PURPOSE_UNBOUND")
    );
    assert!(
        matches!(stale, rusqlite::Error::InvalidParameterName(s) if s == "MODEL_CONFIGURATION_CONFLICT")
    );
}

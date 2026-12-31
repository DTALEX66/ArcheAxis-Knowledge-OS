use super::*;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD as B64, Engine};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{cell::RefCell, collections::VecDeque};
use transport::{Call, Response};
use windows::Win32::Security::Cryptography::*;

#[test]
fn strict_ipc_accepts_no_urls_bearers_or_prompts() {
    for value in [
        json!({"operation":"status","url":"https://example.invalid"}),
        json!({"operation":"sign_out","profile":"p","token":"synthetic"}),
        json!({"operation":"catalog","profile":"p","prompt":"unavailable"}),
        json!({"operation":"sign_in","attempt":"a","consent":false,"client_id":"untrusted"}),
        json!({"operation":"infer"}),
    ] {
        assert!(serde_json::from_value::<Request>(value).is_err());
    }
}

#[derive(Default)]
struct Fixture {
    requests: RefCell<Vec<&'static str>>,
    replies: RefCell<VecDeque<Response>>,
}

impl Client for Fixture {
    fn send(&self, call: Call<'_>) -> Result<Response> {
        self.requests.borrow_mut().push(match call {
            Call::Discovery => "discovery",
            Call::Token(form) => {
                let params = url::form_urlencoded::parse(form.as_bytes())
                    .collect::<std::collections::BTreeMap<_, _>>();
                assert_eq!(params["client_id"], "issued");
                assert_eq!(params["resource"], RESOURCE);
                assert!(!params.contains_key("scope"));
                if params["grant_type"] == "authorization_code" {
                    assert_eq!(
                        params["redirect_uri"],
                        "http://127.0.0.1:12345/auth/callback"
                    );
                    assert!(params.contains_key("code_verifier"));
                    "token"
                } else {
                    assert_eq!(params["grant_type"], "refresh_token");
                    assert!(params.contains_key("refresh_token"));
                    "refresh"
                }
            }
            Call::Keys => "keys",
            Call::Catalog(access) => {
                assert!(access.starts_with("test-access"));
                "catalog"
            }
            Call::Revoke(form) => {
                let params = url::form_urlencoded::parse(form.as_bytes())
                    .collect::<std::collections::BTreeMap<_, _>>();
                assert_eq!(params["client_id"], "issued");
                assert_eq!(params["token_type_hint"], "refresh_token");
                assert!(params["token"].starts_with("test-refresh"));
                "revoke"
            }
        });
        self.replies
            .borrow_mut()
            .pop_front()
            .ok_or(transport::NETWORK)
    }
}

impl Fixture {
    fn push(&self, status: u32, body: serde_json::Value) {
        self.replies.borrow_mut().push_back(Response {
            status,
            data: serde_json::to_vec(&body).unwrap(),
        });
    }
    fn discovery(&self) {
        self.push(200, json!({"issuer":ISSUER,"authorization_endpoint":AUTHORIZE,"token_endpoint":TOKEN,
            "revocation_endpoint":REVOKE,"jwks_uri":JWKS,"id_token_signing_alg_values_supported":["RS256"]}));
    }
}

// A new in-memory CNG pair per test. No private key material is exported,
// persisted or read from a host account.
struct SyntheticKey(BCRYPT_KEY_HANDLE);
impl SyntheticKey {
    fn new() -> Self {
        let mut key = BCRYPT_KEY_HANDLE::default();
        unsafe {
            BCryptGenerateKeyPair(BCRYPT_RSA_ALG_HANDLE, &mut key, 2048, 0)
                .ok()
                .unwrap();
            BCryptFinalizeKeyPair(key, 0).ok().unwrap();
        }
        Self(key)
    }

    fn keys(&self) -> serde_json::Value {
        let mut n = 0;
        let mut blob = [0u8; 512];
        unsafe {
            BCryptExportKey(
                self.0,
                None,
                BCRYPT_RSAPUBLIC_BLOB,
                Some(&mut blob),
                &mut n,
                0,
            )
            .ok()
            .unwrap();
        }
        let split = 24 + u32::from_le_bytes(blob[8..12].try_into().unwrap()) as usize;
        json!({"keys":[{"kid":"fixture","kty":"RSA","use":"sig","alg":"RS256",
            "e":B64.encode(&blob[24..split]),"n":B64.encode(&blob[split..n as usize])}]})
    }

    fn sign(&self, claims: &serde_json::Value) -> String {
        let header = json!({"kid":"fixture","alg":"RS256"});
        let input = format!(
            "{}.{}",
            B64.encode(header.to_string()),
            B64.encode(claims.to_string())
        );
        let digest = Sha256::digest(input.as_bytes());
        let padding = BCRYPT_PKCS1_PADDING_INFO {
            pszAlgId: BCRYPT_SHA256_ALGORITHM,
        };
        let mut signature = [0u8; 256];
        let mut n = 0;
        unsafe {
            BCryptSignHash(
                self.0,
                Some(std::ptr::addr_of!(padding).cast()),
                &digest,
                Some(&mut signature),
                &mut n,
                BCRYPT_PAD_PKCS1,
            )
            .ok()
            .unwrap();
        }
        format!("{input}.{}", B64.encode(&signature[..n as usize]))
    }
}

impl Drop for SyntheticKey {
    fn drop(&mut self) {
        let _ = unsafe { BCryptDestroyKey(self.0) };
    }
}

fn claims() -> serde_json::Value {
    let t = now().unwrap();
    json!({"iss":ISSUER,"aud":"issued","sub":"test-owner","nonce":"nonce","iat":t-1,"exp":t+3600})
}

fn grant() -> browser::Grant {
    browser::Grant {
        client_id: "issued".into(),
        code: "synthetic-code".into(),
        verifier: "test-verifier".into(),
        redirect: "http://127.0.0.1:12345/auth/callback".into(),
        nonce: "nonce".into(),
    }
}

fn test_account() -> Accounts {
    Accounts {
        host: browser::host_id().unwrap(),
        ..Accounts::default()
    }
}

fn login_fixture(fixture: &Fixture, key: &SyntheticKey, scope: &str, claims: serde_json::Value) {
    fixture.discovery();
    fixture.push(200,json!({"id_token":key.sign(&claims),"access_token":"test-access-original",
        "refresh_token":"test-refresh-original","token_type":"Bearer","expires_in":3600,"scope":scope}));
    fixture.push(200, key.keys());
}

#[test]
fn status_is_passive_and_cannot_sign_in_or_create_a_store() {
    let root = tempfile::tempdir().unwrap();
    let fixture = Fixture::default();
    let result = dispatch(root.path(), Request::Status {}, &fixture).unwrap();
    assert!(result.profiles.is_empty());
    assert_eq!(result.inference, "NOT_EXECUTED");
    assert_eq!(root.path().read_dir().unwrap().count(), 0);
    assert!(fixture.requests.borrow().is_empty());
}

#[test]
fn verifies_real_cng_signatures_and_oidc_claims_only_for_the_selected_identity() {
    let key = SyntheticKey::new();
    let f = Fixture::default();
    let expected = claims();
    let time = now().unwrap();
    f.push(200, key.keys());
    let token = key.sign(&expected);
    assert!(identity::subject(&f, &token, "issued", Some("nonce"), time).is_ok());
    for (name, value) in [
        ("iss", json!("https://example.invalid")),
        ("aud", json!("other")),
        ("azp", json!("other")),
        ("aud", json!(["issued", "other"])),
        ("nonce", json!("wrong")),
        ("exp", json!(time)),
        ("nbf", json!(time + 900)),
        ("sub", json!("")),
    ] {
        let mut bad = expected.clone();
        bad[name] = value;
        f.push(200, key.keys());
        assert!(identity::subject(&f, &key.sign(&bad), "issued", Some("nonce"), time).is_err());
    }
    f.push(200, SyntheticKey::new().keys());
    assert!(identity::subject(&f, &token, "issued", Some("nonce"), time).is_err());
    let keys = key.keys();
    f.push(200, json!({"keys":[keys["keys"][0],keys["keys"][0]]}));
    assert!(identity::subject(&f, &token, "issued", Some("nonce"), time).is_err());
}

#[test]
fn profile_round_trip_is_encrypted_exclusive_scoped_and_revocable() {
    let root = tempfile::tempdir().unwrap();
    let f = Fixture::default();
    let key = SyntheticKey::new();
    let mut accounts = test_account();
    let host = accounts.host.clone();
    let vault = Vault::lock(root.path()).unwrap();
    assert!(Vault::lock(root.path()).is_err());
    login_fixture(&f, &key, SCOPE, claims());
    let signed = complete_login(&vault, &mut accounts, None, &grant(), &f).unwrap();
    assert!(signed.first_grant && signed.profiles[0].plan);
    assert_eq!(signed.profiles[0].state, "CONNECTED");
    let id = signed.selected.unwrap();
    drop(vault);
    let read = vault::read(root.path()).unwrap();
    assert!(read.host == host && read.profiles[0].client_id == "issued");
    let protected = std::fs::read(root.path().join("chatgpt-accounts.dpapi")).unwrap();
    let projected = serde_json::to_string(&reply(&read).unwrap()).unwrap();
    for value in [
        &host[..],
        "issued",
        "test-owner",
        "test-refresh-original",
        "test-access-original",
        "nonce",
    ] {
        assert!(!String::from_utf8_lossy(&protected).contains(value));
        assert!(!projected.contains(value));
    }
    f.push(
        200,
        json!({"models":[
            {"visibility":"list","display_name":"Second","slug":"second"},
            {"visibility":"hide","display_name":"Hidden","slug":"skip"},
            {"visibility":"list","display_name":"First","slug":"first"}
        ]}),
    );
    let catalog = dispatch(
        root.path(),
        Request::Catalog {
            profile: id.clone(),
        },
        &f,
    )
    .unwrap();
    assert_eq!(catalog.inference, "NOT_EXECUTED");
    assert_eq!(
        catalog
            .models
            .unwrap()
            .iter()
            .map(|m| m.slug.as_str())
            .collect::<Vec<_>>(),
        vec!["second", "first"]
    );
    f.discovery();
    f.replies.borrow_mut().push_back(Response {
        status: 200,
        data: vec![],
    });
    let logout = dispatch(
        root.path(),
        Request::SignOut {
            profile: id.clone(),
        },
        &f,
    )
    .unwrap();
    assert_eq!(logout.revocation, Some("CONFIRMED"));
    let read = vault::read(root.path()).unwrap();
    assert!(
        read.host == host
            && read.profiles[0].client_id == "issued"
            && read.profiles[0].session.is_none()
    );
    assert!(dispatch(root.path(), Request::Catalog { profile: id }, &f).is_err());
    assert_eq!(
        &*f.requests.borrow(),
        &[
            "discovery",
            "token",
            "keys",
            "catalog",
            "discovery",
            "revoke"
        ]
    );
}

#[test]
fn missing_plan_and_mismatched_reauthorization_never_replace_a_valid_account() {
    let root = tempfile::tempdir().unwrap();
    let f = Fixture::default();
    let key = SyntheticKey::new();
    let vault = Vault::lock(root.path()).unwrap();
    let mut accounts = test_account();
    login_fixture(&f, &key, "openid email profile", claims());
    let signed = complete_login(&vault, &mut accounts, None, &grant(), &f).unwrap();
    assert!(!signed.first_grant && !signed.profiles[0].plan);
    assert!(matches!(
        session::catalog(&vault, &mut accounts, 0, &f),
        Err("ACCOUNT_SCOPE_REQUIRED")
    ));
    let mut other = claims();
    other["sub"] = json!("a-different-account");
    login_fixture(&f, &key, SCOPE, other);
    assert!(matches!(
        complete_login(&vault, &mut accounts, Some(0), &grant(), &f),
        Err("ACCOUNT_MISMATCH")
    ));
    let read = vault.load().unwrap();
    assert!(read.profiles[0].subject.as_deref() == Some("test-owner"));
    assert!(!reply(&read).unwrap().profiles[0].plan);
    login_fixture(&f, &key, SCOPE, claims());
    assert!(
        complete_login(&vault, &mut accounts, Some(0), &grant(), &f)
            .unwrap()
            .first_grant
    );
    login_fixture(&f, &key, SCOPE, claims());
    assert!(
        !complete_login(&vault, &mut accounts, Some(0), &grant(), &f)
            .unwrap()
            .first_grant
    );
    assert!(!f.requests.borrow().contains(&"catalog"));
}

#[test]
fn failed_exchange_keeps_only_the_registration_and_retry_reuses_it() {
    let root = tempfile::tempdir().unwrap();
    let f = Fixture::default();
    let vault = Vault::lock(root.path()).unwrap();
    let mut accounts = test_account();
    f.discovery();
    f.push(400, json!({"error":"invalid_grant"}));
    assert!(complete_login(&vault, &mut accounts, None, &grant(), &f).is_err());
    let mut saved = vault.load().unwrap();
    assert_eq!(
        reply(&saved).unwrap().profiles[0].state,
        "REGISTRATION_PENDING"
    );
    assert!(saved.selected.is_none());
    login_fixture(&f, &SyntheticKey::new(), SCOPE, claims());
    let connected = complete_login(&vault, &mut saved, Some(0), &grant(), &f).unwrap();
    assert_eq!(connected.profiles.len(), 1);
    assert_eq!(connected.profiles[0].state, "CONNECTED");
}

#[test]
fn rotation_checks_granted_scopes_before_catalog_and_a_terminal_failure_clears_only_this_session() {
    let root = tempfile::tempdir().unwrap();
    let f = Fixture::default();
    let key = SyntheticKey::new();
    let vault = Vault::lock(root.path()).unwrap();
    let mut accounts = test_account();
    login_fixture(&f, &key, SCOPE, claims());
    complete_login(&vault, &mut accounts, None, &grant(), &f).unwrap();
    accounts.profiles[0].session.as_mut().unwrap().expires_at = 0;
    f.discovery();
    f.push(
        200,
        json!({"token_type":"Bearer","expires_in":3600,"access_token":"test-access-2",
        "refresh_token":"test-refresh-2","scope":"openid"}),
    );
    assert!(matches!(
        session::catalog(&vault, &mut accounts, 0, &f),
        Err("ACCOUNT_SCOPE_REQUIRED")
    ));
    let loaded = vault.load().unwrap();
    let renewed = loaded.profiles[0].session.as_ref().unwrap();
    assert!(renewed.refresh_token.as_deref() == Some("test-refresh-2"));
    assert!(!renewed.granted());
    login_fixture(&f, &key, SCOPE, claims());
    complete_login(&vault, &mut accounts, Some(0), &grant(), &f).unwrap();
    accounts
        .profiles
        .push(Connection::pending("other-client".to_string()).unwrap());
    accounts.profiles[0].session.as_mut().unwrap().expires_at = 0;
    f.discovery();
    f.push(503, json!({"detail":"transient"}));
    assert!(session::catalog(&vault, &mut accounts, 0, &f).is_err());
    assert!(accounts.profiles[0].session.is_some());
    f.discovery();
    f.push(400, json!({"error":"refresh_token_expired"}));
    assert!(matches!(
        session::catalog(&vault, &mut accounts, 0, &f),
        Err("ACCOUNT_SIGN_IN_REQUIRED")
    ));
    let loaded = vault.load().unwrap();
    assert!(loaded.profiles[0].session.is_none());
    assert_eq!(loaded.profiles.len(), 2);
    assert!(!f.requests.borrow().contains(&"catalog"));
}

#[test]
fn remote_error_is_not_revocation_success_and_never_prevents_local_disconnect() {
    let root = tempfile::tempdir().unwrap();
    let f = Fixture::default();
    let vault = Vault::lock(root.path()).unwrap();
    let mut accounts = test_account();
    login_fixture(&f, &SyntheticKey::new(), SCOPE, claims());
    let connected = complete_login(&vault, &mut accounts, None, &grant(), &f).unwrap();
    drop(vault);
    f.discovery();
    f.push(403, json!({"detail":"not authorized"}));
    let result = dispatch(
        root.path(),
        Request::SignOut {
            profile: connected.selected.unwrap(),
        },
        &f,
    )
    .unwrap();
    assert_eq!(result.revocation, Some("UNCONFIRMED"));
    assert!(vault::read(root.path()).unwrap().profiles[0]
        .session
        .is_none());
}

#[test]
fn discovery_rejects_changed_destinations_and_storage_refuses_damaged_records() {
    let f = Fixture::default();
    f.push(
        200,
        json!({"issuer":ISSUER,"authorization_endpoint":AUTHORIZE,"token_endpoint":TOKEN,
        "revocation_endpoint":"https://example.invalid","jwks_uri":JWKS,
        "id_token_signing_alg_values_supported":["RS256"]}),
    );
    assert!(identity::discover(&f).is_err());
    let root = tempfile::tempdir().unwrap();
    std::fs::write(
        root.path().join("chatgpt-accounts.dpapi"),
        b"fixture that is not a vault",
    )
    .unwrap();
    assert!(matches!(
        dispatch(root.path(), Request::Status {}, &f),
        Err(UNAVAILABLE)
    ));
}

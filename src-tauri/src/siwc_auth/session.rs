//! Registration, refresh and sign-out. A catalog request is the only operation
//! that may use a saved access token. There is no timer or implicit billing path.
use super::{
    browser::{random, Grant},
    identity, now, opaque,
    transport::{Call, Client, Response, NETWORK},
    valid_text, Model, Result, Vault, DYNAMIC, RESOURCE, UNAVAILABLE,
};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

pub(super) const MAX_PROFILES: usize = 32;
const SIGN_IN: &str = "ACCOUNT_SIGN_IN_REQUIRED";
const SCOPE_REQUIRED: &str = "ACCOUNT_SCOPE_REQUIRED";
const INVALID: &str = "ACCOUNT_REPLY_INVALID";

#[derive(Default, Serialize, Deserialize)]
pub(super) struct Accounts {
    pub host: String,
    pub profiles: Vec<Connection>,
    pub selected: Option<String>,
    pub grant_shown: bool,
}

impl Accounts {
    pub fn index(&self, id: &str) -> Result<usize> {
        self.profiles
            .iter()
            .position(|p| p.id == id)
            .ok_or("ACCOUNT_INVALID")
    }

    pub fn validate(&self) -> Result<()> {
        if !self.host.starts_with("urn:uuid:")
            || self.host.len() != 45
            || self.profiles.len() > MAX_PROFILES
            || self
                .selected
                .as_deref()
                .is_some_and(|id| self.index(id).is_err())
        {
            return Err(UNAVAILABLE);
        }
        let mut ids = HashSet::new();
        let mut clients = HashSet::new();
        for p in &self.profiles {
            if p.id.len() != 43
                || !opaque(&p.id, 43)
                || !ids.insert(&p.id)
                || !opaque(&p.client_id, 256)
                || p.client_id == DYNAMIC
                || !clients.insert(&p.client_id)
                || (p.session.is_some() && p.subject.is_none())
            {
                return Err(UNAVAILABLE);
            }
        }
        Ok(())
    }
}

#[derive(Serialize, Deserialize)]
pub(super) struct Connection {
    pub id: String,
    pub client_id: String,
    pub subject: Option<String>,
    pub session: Option<Credentials>,
}

impl Connection {
    pub fn pending(client_id: String) -> Result<Self> {
        Ok(Self {
            id: random()?,
            client_id,
            subject: None,
            session: None,
        })
    }
}

#[derive(Serialize, Deserialize)]
pub(super) struct Credentials {
    pub expires_at: u64,
    pub refresh_token: Option<String>,
    access_token: String,
    id_token: String,
    scope: String,
}

impl Credentials {
    pub fn granted(&self) -> bool {
        ["resource.invoke", "chatgpt.tokens.use.direct"]
            .iter()
            .all(|permission| {
                self.scope
                    .split_ascii_whitespace()
                    .any(|s| s == *permission)
            })
    }
}

#[derive(Deserialize)]
struct Tokens {
    access_token: String,
    refresh_token: Option<String>,
    id_token: Option<String>,
    expires_in: u64,
    token_type: String,
    scope: Option<String>,
}

fn form(values: &[(&str, &str)]) -> String {
    url::form_urlencoded::Serializer::new(String::new())
        .extend_pairs(values)
        .finish()
}

fn token_response(response: Response) -> Result<Tokens> {
    if matches!(response.status, 400 | 401) {
        let data = serde_json::from_slice::<serde_json::Value>(&response.data).unwrap_or_default();
        let code = data["error"]
            .as_str()
            .or_else(|| data["error"]["code"].as_str());
        if matches!(
            code,
            Some(
                "invalid_grant"
                    | "invalid_refresh_token"
                    | "token_expired"
                    | "refresh_token_expired"
                    | "refresh_token_invalidated"
                    | "refresh_token_reused"
            )
        ) {
            return Err(SIGN_IN);
        }
        return Err("ACCOUNT_AUTHORIZATION_FAILED");
    }
    let tokens: Tokens = serde_json::from_slice(&response.success()?).map_err(|_| INVALID)?;
    if !tokens.token_type.eq_ignore_ascii_case("bearer")
        || !opaque(&tokens.access_token, 32_768)
        || !(1..=86_400).contains(&tokens.expires_in)
        || tokens
            .refresh_token
            .as_deref()
            .is_some_and(|v| !opaque(v, 32_768))
        || tokens.scope.as_deref().is_some_and(|v| {
            v.len() > 4096 || !v.bytes().all(|b| b == b' ' || b.is_ascii_graphic())
        })
    {
        return Err(INVALID);
    }
    Ok(tokens)
}

pub(super) fn exchange(
    profile: &mut Connection,
    grant: &Grant,
    client: &impl Client,
) -> Result<()> {
    identity::discover(client)?;
    let body = form(&[
        ("grant_type", "authorization_code"),
        ("client_id", &profile.client_id),
        ("code", &grant.code),
        ("code_verifier", &grant.verifier),
        ("redirect_uri", &grant.redirect),
        ("resource", RESOURCE),
    ]);
    let time = now()?;
    let tokens = token_response(client.send(Call::Token(&body))?)?;
    let id_token = tokens.id_token.ok_or("ACCOUNT_INVALID_IDENTITY")?;
    let subject = identity::subject(
        client,
        &id_token,
        &profile.client_id,
        Some(&grant.nonce),
        now()?,
    )?;
    if profile
        .subject
        .as_ref()
        .is_some_and(|saved| saved != &subject)
    {
        return Err("ACCOUNT_MISMATCH");
    }
    profile.subject = Some(subject);
    profile.session = Some(Credentials {
        expires_at: time.saturating_add(tokens.expires_in),
        refresh_token: tokens.refresh_token,
        access_token: tokens.access_token,
        id_token,
        scope: tokens.scope.unwrap_or_default(),
    });
    Ok(())
}

fn refresh(profile: &mut Connection, client: &impl Client) -> Result<()> {
    let saved = profile.session.as_ref().ok_or(SIGN_IN)?;
    let token = saved.refresh_token.as_deref().ok_or(SIGN_IN)?;
    identity::discover(client)?;
    let body = form(&[
        ("grant_type", "refresh_token"),
        ("client_id", &profile.client_id),
        ("refresh_token", token),
        ("resource", RESOURCE),
    ]);
    let time = now()?;
    let tokens = token_response(client.send(Call::Token(&body))?)?;
    let replacement = tokens
        .refresh_token
        .filter(|new| new != token)
        .ok_or(SIGN_IN)?;
    let id_token = if let Some(id) = tokens.id_token {
        let subject = identity::subject(client, &id, &profile.client_id, None, now()?)?;
        if profile.subject.as_ref() != Some(&subject) {
            return Err("ACCOUNT_MISMATCH");
        }
        id
    } else {
        saved.id_token.clone()
    };
    profile.session = Some(Credentials {
        expires_at: time.saturating_add(tokens.expires_in),
        refresh_token: Some(replacement),
        access_token: tokens.access_token,
        id_token,
        scope: tokens.scope.unwrap_or_else(|| saved.scope.clone()),
    });
    Ok(())
}

pub(super) fn catalog(
    vault: &Vault,
    accounts: &mut Accounts,
    i: usize,
    client: &impl Client,
) -> Result<Vec<Model>> {
    let saved = accounts.profiles[i].session.as_ref().ok_or(SIGN_IN)?;
    if !saved.granted() {
        return Err(SCOPE_REQUIRED);
    }
    if saved.expires_at <= now()?.saturating_add(30) {
        let result = refresh(&mut accounts.profiles[i], client);
        if matches!(
            result,
            Err(SIGN_IN | "ACCOUNT_MISMATCH" | "ACCOUNT_INVALID_IDENTITY")
        ) {
            accounts.profiles[i].session = None;
            vault.save(accounts)?;
        }
        result?;
        // Persist the replacement together before the first use. An attenuated
        // grant is a real result and may no longer allow model discovery.
        vault.save(accounts)?;
    }
    let saved = accounts.profiles[i].session.as_ref().ok_or(SIGN_IN)?;
    if !saved.granted() {
        return Err(SCOPE_REQUIRED);
    }
    if saved.expires_at <= now()? {
        return Err(SIGN_IN);
    }
    let response = client.send(Call::Catalog(&saved.access_token))?;
    if response.status == 401 {
        // A rejected access token cannot leave the UI showing an active one.
        // Keep the renewable grant for explicit recovery or revocation.
        accounts.profiles[i]
            .session
            .as_mut()
            .ok_or(SIGN_IN)?
            .expires_at = 0;
        vault.save(accounts)?;
        return Err(SIGN_IN);
    }
    let data: serde_json::Value =
        serde_json::from_slice(&response.success()?).map_err(|_| INVALID)?;
    let rows = data["models"]
        .as_array()
        .filter(|a| a.len() <= 256)
        .ok_or(INVALID)?;
    let mut visible = Vec::new();
    let mut seen = HashSet::new();
    for row in rows {
        if row["visibility"].as_str().ok_or(INVALID)? != "list" {
            continue;
        }
        let name = row["display_name"]
            .as_str()
            .filter(|s| valid_text(s, 256))
            .ok_or(INVALID)?;
        let slug = row["slug"]
            .as_str()
            .filter(|s| opaque(s, 256))
            .ok_or(INVALID)?;
        if !seen.insert(slug) {
            return Err(INVALID);
        }
        visible.push(Model {
            display_name: name.into(),
            slug: slug.into(),
        });
    }
    Ok(visible)
}

pub(super) fn end(profile: &mut Connection, client: &impl Client) -> &'static str {
    let Some(refresh) = profile.session.take().and_then(|s| s.refresh_token) else {
        return "NO_REFRESH";
    };
    let body = form(&[
        ("client_id", &profile.client_id),
        ("token_type_hint", "refresh_token"),
        ("token", &refresh),
    ]);
    for n in 0..2 {
        let response = identity::discover(client).and_then(|_| client.send(Call::Revoke(&body)));
        match response {
            Ok(reply) if reply.status == 200 && reply.data.is_empty() => return "CONFIRMED",
            Ok(reply) if (500..600).contains(&reply.status) => (),
            Err(NETWORK) => (),
            _ => break,
        }
        if n == 0 {
            std::thread::sleep(std::time::Duration::from_millis(400));
        }
    }
    "UNCONFIRMED"
}

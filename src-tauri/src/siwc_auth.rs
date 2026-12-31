//! Sign in with ChatGPT for the local OSS desktop. Only account operations
//! cross this bridge. There is deliberately no provider, prompt or inference
//! operation while plan usage cannot enforce the product's hard output limit.
//! https://developers.openai.com/siwc/token-sharing-open-source/sign-in
mod browser;
mod identity;
mod session;
mod transport;
mod vault;

use super::{owned_storage_root, DesktopBackend};
use serde::{Deserialize, Serialize};
use session::{Accounts, Connection, Credentials};
use std::path::Path;
use tauri::State;
use transport::{Client, Official};
use vault::Vault;

type Result<T> = std::result::Result<T, &'static str>;
const ISSUER: &str = "https://auth.openai.com";
const AUTHORIZE: &str = "https://auth.openai.com/api/accounts/authorize";
const TOKEN: &str = "https://auth.openai.com/api/accounts/oauth/token";
const REVOKE: &str = "https://auth.openai.com/api/accounts/oauth/revoke";
const JWKS: &str = "https://auth.openai.com/.well-known/jwks.json";
const RESOURCE: &str = "https://api.openai.com/v1";
const SCOPE: &str = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const DYNAMIC: &str = "dynamic_agent_client";
const UNAVAILABLE: &str = "ACCOUNT_STORAGE_UNAVAILABLE";

#[derive(Deserialize)]
#[serde(tag = "operation", rename_all = "snake_case", deny_unknown_fields)]
pub(super) enum Request {
    Status {},
    SignIn {
        attempt: String,
        profile: Option<String>,
        consent: bool,
    },
    Cancel {
        attempt: String,
    },
    Catalog {
        profile: String,
    },
    SignOut {
        profile: String,
    },
    ManageUsage {},
}

#[derive(Serialize)]
pub(super) struct Reply {
    schema: &'static str,
    inference: &'static str,
    profiles: Vec<Profile>,
    selected: Option<String>,
    models: Option<Vec<Model>>,
    revocation: Option<&'static str>,
    first_grant: bool,
}

#[derive(Serialize)]
struct Profile {
    id: String,
    state: &'static str,
    plan: bool,
}

#[derive(Serialize, Deserialize)]
struct Model {
    display_name: String,
    slug: String,
}

fn now() -> Result<u64> {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|time| time.as_secs())
        .map_err(|_| "CLOCK_UNAVAILABLE")
}

fn valid_text(value: &str, max: usize) -> bool {
    !value.is_empty()
        && value.len() <= max
        && value.trim() == value
        && !value.chars().any(|c| {
            c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        })
}

fn opaque(value: &str, max: usize) -> bool {
    !value.is_empty() && value.len() <= max && value.bytes().all(|b| b.is_ascii_graphic())
}

fn reply(accounts: &Accounts) -> Result<Reply> {
    let time = now()?;
    Ok(Reply {
        schema: "archeaxis.chatgpt-registration/v1",
        inference: "NOT_EXECUTED",
        profiles: accounts
            .profiles
            .iter()
            .map(|p| Profile {
                id: p.id.clone(),
                state: match p.session.as_ref() {
                    Some(t) if t.expires_at > time => "CONNECTED",
                    Some(t) if t.refresh_token.is_some() => "RENEWAL_REQUIRED",
                    Some(_) => "EXPIRED",
                    None if p.subject.is_none() => "REGISTRATION_PENDING",
                    None => "SIGNED_OUT",
                },
                plan: p.session.as_ref().is_some_and(Credentials::granted),
            })
            .collect(),
        selected: accounts.selected.clone(),
        models: None,
        revocation: None,
        first_grant: false,
    })
}

// An installed, owned main window is required. No host path, credential or
// destination is accepted over IPC. Browser-only and development shells fail closed.
#[tauri::command]
pub(super) async fn chatgpt_account(
    window: tauri::WebviewWindow,
    state: State<'_, DesktopBackend>,
    request: Request,
) -> Result<Reply> {
    if window.label() != "main" || !cfg!(feature = "custom-protocol") {
        return Err("ACCOUNT_DESKTOP_REQUIRED");
    }
    if let Request::Cancel { attempt } = request {
        browser::cancel(&attempt)?;
        return reply(&Accounts::default());
    }
    // Reserve before any blocking operation so leaving P19 during storage
    // checks cannot launch a browser after the user cancelled the attempt.
    let pending = match &request {
        Request::SignIn { attempt, .. } => Some(browser::Attempt::begin(attempt)?),
        _ => None,
    };
    let backend = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _pending = pending;
        let root = owned_storage_root(&backend).map_err(|_| UNAVAILABLE)?;
        dispatch(&root, request, &Official)
    })
    .await
    .map_err(|_| "ACCOUNT_OPERATION_FAILED")?
}

fn dispatch(root: &Path, request: Request, client: &impl Client) -> Result<Reply> {
    if matches!(request, Request::ManageUsage {}) {
        browser::manage_usage()?;
        return reply(&Accounts::default());
    }
    // No network, host id creation or token refresh on a status read.
    if matches!(request, Request::Status {}) {
        return reply(&vault::read(root)?);
    }
    let vault = Vault::lock(root)?;
    let mut accounts = vault.load()?;
    match request {
        Request::SignIn {
            attempt,
            profile,
            consent,
        } => {
            browser::waiting(&attempt)?;
            let registration = profile
                .as_deref()
                .map(|id| accounts.index(id))
                .transpose()?;
            if consent && registration.is_none() {
                return Err("ACCOUNT_INVALID");
            }
            if registration.is_none() && accounts.profiles.len() >= session::MAX_PROFILES {
                return Err("ACCOUNT_LIMIT");
            }
            if accounts.host.is_empty() {
                accounts.host = browser::host_id()?;
                vault.save(&accounts)?;
            }
            let pending = browser::authorize(
                &attempt,
                &accounts.host,
                registration.map(|i| accounts.profiles[i].client_id.as_str()),
                consent,
            )?;
            complete_login(&vault, &mut accounts, registration, &pending, client)
        }
        Request::Catalog { profile } => {
            let i = accounts.index(&profile)?;
            let models = session::catalog(&vault, &mut accounts, i, client)?;
            let mut response = reply(&accounts)?;
            response.selected = Some(profile);
            response.models = Some(models);
            Ok(response)
        }
        Request::SignOut { profile } => {
            let i = accounts.index(&profile)?;
            let remote = session::end(&mut accounts.profiles[i], client);
            // If the network is unavailable, local disconnection still succeeds.
            vault.save(&accounts)?;
            let mut response = reply(&accounts)?;
            response.selected = Some(profile);
            response.revocation = Some(remote);
            Ok(response)
        }
        _ => Err("ACCOUNT_INVALID"),
    }
}

fn complete_login(
    vault: &Vault,
    accounts: &mut Accounts,
    selected: Option<usize>,
    pending: &browser::Grant,
    client: &impl Client,
) -> Result<Reply> {
    let i = if let Some(i) = selected {
        if accounts.profiles[i].client_id != pending.client_id {
            return Err("ACCOUNT_MISMATCH");
        }
        i
    } else {
        if accounts
            .profiles
            .iter()
            .any(|p| p.client_id == pending.client_id)
        {
            return Err("ACCOUNT_ALREADY_REGISTERED");
        }
        // A code can expire after registration. Keep the issued client mapping
        // so recovery can reauthorize that registration without creating another.
        accounts
            .profiles
            .push(Connection::pending(pending.client_id.clone())?);
        vault.save(accounts)?;
        accounts.profiles.len() - 1
    };
    session::exchange(&mut accounts.profiles[i], pending, client)?;
    accounts.selected = Some(accounts.profiles[i].id.clone());
    let first = !accounts.grant_shown
        && accounts.profiles[i]
            .session
            .as_ref()
            .is_some_and(Credentials::granted);
    accounts.grant_shown |= first;
    vault.save(accounts)?;
    let mut response = reply(accounts)?;
    response.first_grant = first;
    Ok(response)
}

#[cfg(test)]
mod tests;

//! Loopback-only authorization code flow. The URL is built here, never by JS.
use super::{opaque, Result, AUTHORIZE, DYNAMIC, ISSUER, RESOURCE, SCOPE};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD as B64, Engine};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeMap,
    io::{Read, Write},
    net::{Ipv4Addr, TcpListener, TcpStream},
    sync::Mutex,
    time::{Duration, Instant},
};
use url::Url;
use windows::{
    core::{w, HSTRING, PCWSTR},
    Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
};

const CALLBACK: &str = "/auth/callback";
const INVALID: &str = "ACCOUNT_CALLBACK_INVALID";
const CANCELLED: &str = "ACCOUNT_CANCELLED";
const BUSY: &str = "ACCOUNT_BUSY";
static PENDING: Mutex<Option<String>> = Mutex::new(None);

pub(super) fn random() -> Result<String> {
    let mut bytes = [0; 32];
    getrandom::fill(&mut bytes).map_err(|_| "ACCOUNT_RANDOM_UNAVAILABLE")?;
    Ok(B64.encode(bytes))
}

pub(super) fn host_id() -> Result<String> {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).map_err(|_| "ACCOUNT_RANDOM_UNAVAILABLE")?;
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let id = format!("{:032x}", u128::from_be_bytes(bytes));
    Ok(format!(
        "urn:uuid:{}-{}-{}-{}-{}",
        &id[..8],
        &id[8..12],
        &id[12..16],
        &id[16..20],
        &id[20..]
    ))
}

fn launch(url: &str) -> Result<()> {
    // Both callers pass a fixed destination. The browser never receives stored
    // tokens (including optional login hints that could land in process logs).
    let target = HSTRING::from(url);
    let launched = unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            &target,
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    if launched.0 as isize <= 32 {
        return Err("ACCOUNT_BROWSER_UNAVAILABLE");
    }
    Ok(())
}

pub(super) fn manage_usage() -> Result<()> {
    launch("https://chatgpt.com/settings/usage")
}

pub(super) struct Attempt(String);

impl Attempt {
    pub(super) fn begin(id: &str) -> Result<Self> {
        if !(16..=64).contains(&id.len())
            || !id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
        {
            return Err(INVALID);
        }
        let mut pending = PENDING.lock().map_err(|_| BUSY)?;
        if pending.is_some() {
            return Err(BUSY);
        }
        *pending = Some(id.to_owned());
        Ok(Self(id.to_owned()))
    }
}

pub(super) fn waiting(id: &str) -> Result<()> {
    if PENDING.lock().map_err(|_| BUSY)?.as_deref() != Some(id) {
        return Err(CANCELLED);
    }
    Ok(())
}

impl Drop for Attempt {
    fn drop(&mut self) {
        let _ = cancel(&self.0);
    }
}

pub(super) fn cancel(attempt: &str) -> Result<()> {
    let mut pending = PENDING.lock().map_err(|_| BUSY)?;
    if pending.as_deref() != Some(attempt) {
        return Err("ACCOUNT_NOT_WAITING");
    }
    *pending = None;
    Ok(())
}

pub(super) struct Grant {
    pub client_id: String,
    pub code: String,
    pub verifier: String,
    pub redirect: String,
    pub nonce: String,
}

struct Challenge {
    state: String,
    nonce: String,
    verifier: String,
    redirect: String,
}

impl Challenge {
    fn new(address: &str) -> Result<Self> {
        Ok(Self {
            state: random()?,
            nonce: random()?,
            verifier: random()?,
            redirect: format!("http://{address}{CALLBACK}"),
        })
    }

    fn url(&self, host: &str, client: Option<&str>, consent: bool) -> Result<Url> {
        let mut url = Url::parse(AUTHORIZE).map_err(|_| INVALID)?;
        let digest = B64.encode(Sha256::digest(self.verifier.as_bytes()));
        let mut params = url.query_pairs_mut();
        params
            .append_pair("client_id", client.unwrap_or(DYNAMIC))
            .append_pair("ext_agent_host_id", host)
            .append_pair("response_type", "code")
            .append_pair("redirect_uri", &self.redirect)
            .append_pair("scope", SCOPE)
            .append_pair("resource", RESOURCE)
            .append_pair("state", &self.state)
            .append_pair("nonce", &self.nonce)
            .append_pair("code_challenge_method", "S256")
            .append_pair("code_challenge", &digest);
        if client.is_none() {
            params.append_pair("agent_name_hint", "ArcheAxis Knowledge");
        }
        if consent {
            params.append_pair("prompt", "consent");
        }
        drop(params);
        Ok(url)
    }

    fn parse(&self, request: &str, address: &str, saved: Option<&str>) -> Result<Grant> {
        let mut lines = request.split("\r\n");
        let target = lines
            .next()
            .and_then(|s| s.strip_prefix("GET "))
            .and_then(|s| s.strip_suffix(" HTTP/1.1"))
            .ok_or(INVALID)?;
        let (path, query) = target.split_once('?').ok_or(INVALID)?;
        let mut hosts = lines
            .filter_map(|line| line.split_once(':'))
            .filter(|(key, _)| key.eq_ignore_ascii_case("host"))
            .map(|(_, v)| v.trim());
        if path != CALLBACK
            || query.contains('#')
            || hosts.next() != Some(address)
            || hosts.next().is_some()
        {
            return Err(INVALID);
        }
        let mut values = BTreeMap::new();
        for (key, value) in url::form_urlencoded::parse(query.as_bytes()) {
            if values.insert(key, value).is_some() {
                return Err(INVALID);
            }
        }
        let get = |k: &str| values.get(k).map(|v| v.as_ref());
        if get("state") != Some(&self.state) || get("iss").is_some_and(|iss| iss != ISSUER) {
            return Err(INVALID);
        }
        if let Some(reason) = get("error") {
            return Err(if reason == "access_denied" {
                "ACCOUNT_DECLINED"
            } else {
                "ACCOUNT_AUTHORIZATION_FAILED"
            });
        }
        let supplied = get("client_id");
        if let (Some(saved), Some(supplied)) = (saved, supplied) {
            if supplied != saved {
                return Err("ACCOUNT_MISMATCH");
            }
        }
        let client_id = saved
            .or(supplied)
            .filter(|id| {
                *id != DYNAMIC
                    && opaque(id, 256)
                    && id
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || b"_-.".contains(&c))
            })
            .ok_or("ACCOUNT_REGISTRATION_INCOMPLETE")?;
        let code = get("code")
            .filter(|s| opaque(s, 8192))
            .ok_or("ACCOUNT_REGISTRATION_INCOMPLETE")?;
        Ok(Grant {
            client_id: client_id.into(),
            code: code.into(),
            nonce: self.nonce.clone(),
            verifier: self.verifier.clone(),
            redirect: self.redirect.clone(),
        })
    }
}

fn read_request(stream: &mut TcpStream) -> Result<String> {
    let limit = Instant::now() + Duration::from_secs(2);
    let mut bytes = Vec::with_capacity(2048);
    let mut block = [0; 1024];
    while bytes.len() < 16 * 1024 && Instant::now() < limit {
        let n = stream.read(&mut block).map_err(|_| INVALID)?;
        if n == 0 {
            break;
        }
        bytes.extend_from_slice(&block[..n]);
        if let Some(i) = bytes.windows(4).position(|p| p == b"\r\n\r\n") {
            return std::str::from_utf8(&bytes[..i])
                .map(str::to_owned)
                .map_err(|_| INVALID);
        }
    }
    Err(INVALID)
}

fn respond(stream: &mut TcpStream, valid: bool) {
    let (status, msg) = if valid {
        ("200 OK", "请返回星环知识系统查看授权结果。可以关闭本页。")
    } else {
        ("400 Bad Request", "未接受此回调。请返回星环知识系统。")
    };
    let _ = write!(stream, "HTTP/1.1 {status}\r\nCache-Control: no-store\r\nContent-Security-Policy: default-src 'none'; frame-ancestors 'none'\r\nReferrer-Policy: no-referrer\r\nContent-Type: text/plain; charset=utf-8\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{msg}",msg.len());
}

pub(super) fn authorize(
    attempt: &str,
    host: &str,
    saved: Option<&str>,
    consent: bool,
) -> Result<Grant> {
    let socket =
        TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(|_| "ACCOUNT_CALLBACK_UNAVAILABLE")?;
    socket.set_nonblocking(true).map_err(|_| INVALID)?;
    let address = socket.local_addr().map_err(|_| INVALID)?.to_string();
    let challenge = Challenge::new(&address)?;
    waiting(attempt)?;
    launch(challenge.url(host, saved, consent)?.as_str())?;
    receive(socket, attempt, saved, challenge, Duration::from_secs(180))
}

fn receive(
    socket: TcpListener,
    attempt: &str,
    saved: Option<&str>,
    challenge: Challenge,
    timeout: Duration,
) -> Result<Grant> {
    let address = socket.local_addr().map_err(|_| INVALID)?.to_string();
    let until = Instant::now() + timeout;
    while Instant::now() < until {
        waiting(attempt)?;
        match socket.accept() {
            Ok((mut stream, peer)) if peer.ip().is_loopback() => {
                let timeout = Some(Duration::from_millis(700));
                stream.set_nonblocking(false).map_err(|_| INVALID)?;
                stream.set_read_timeout(timeout).map_err(|_| INVALID)?;
                stream.set_write_timeout(timeout).map_err(|_| INVALID)?;
                let result =
                    read_request(&mut stream).and_then(|r| challenge.parse(&r, &address, saved));
                if matches!(&result,Err(e) if *e==INVALID) {
                    respond(&mut stream, false);
                    continue;
                }
                // Atomically close the cancellation window before exchanging.
                cancel(attempt).map_err(|_| CANCELLED)?;
                respond(&mut stream, true);
                return result;
            }
            Ok(_) => continue,
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(60))
            }
            Err(_) => return Err("ACCOUNT_CALLBACK_UNAVAILABLE"),
        }
    }
    Err("ACCOUNT_TIMEOUT")
}

#[cfg(test)]
mod tests {
    use super::*;
    static SERIAL: Mutex<()> = Mutex::new(());

    #[test]
    fn dynamic_registration_has_fresh_pkce_and_no_token_hints() {
        let host = host_id().unwrap();
        assert!(host.starts_with("urn:uuid:"));
        assert_eq!(&host[23..24], "4");
        let challenge = Challenge::new("127.0.0.1:54321").unwrap();
        let next = Challenge::new("127.0.0.1:54321").unwrap();
        assert_ne!(challenge.state, next.state);
        assert_ne!(challenge.nonce, next.nonce);
        assert_ne!(challenge.verifier, next.verifier);
        let url = challenge.url(&host, None, false).unwrap();
        let q = url.query_pairs().collect::<BTreeMap<_, _>>();
        assert_eq!(q["client_id"], DYNAMIC);
        assert_eq!(q["agent_name_hint"], "ArcheAxis Knowledge");
        assert_eq!(q["redirect_uri"], "http://127.0.0.1:54321/auth/callback");
        assert_eq!(q["code_challenge_method"], "S256");
        assert_eq!(
            q["code_challenge"],
            B64.encode(Sha256::digest(challenge.verifier.as_bytes()))
        );
        assert!(!url.as_str().contains(&challenge.verifier));
        let again = next.url(&host, Some("issued"), false).unwrap();
        assert!(!again.as_str().contains("agent_name_hint"));
        assert!(!again.as_str().contains("token_hint"));
        assert!(!again.as_str().contains("prompt="));
        assert!(next
            .url(&host, Some("issued"), true)
            .unwrap()
            .as_str()
            .contains("prompt=consent"));
    }

    #[test]
    fn callbacks_bind_exact_host_path_state_issuer_and_registration() {
        let address = "127.0.0.1:54321";
        let c = Challenge::new(address).unwrap();
        let raw = format!(
            "GET /auth/callback?state={}&code=c HTTP/1.1\r\nHost: {address}",
            c.state
        );
        assert_eq!(
            c.parse(&raw, address, Some("issued")).unwrap().client_id,
            "issued"
        );
        assert_eq!(
            c.parse(&raw, address, None).err(),
            Some("ACCOUNT_REGISTRATION_INCOMPLETE")
        );
        let first = raw.replace("code=c", "code=c&client_id=issued");
        assert_eq!(c.parse(&first, address, None).unwrap().client_id, "issued");
        assert_eq!(
            c.parse(&first, address, Some("other")).err(),
            Some("ACCOUNT_MISMATCH")
        );
        let denied = raw.replace("code=c", "error=access_denied");
        assert_eq!(
            c.parse(&denied, address, None).err(),
            Some("ACCOUNT_DECLINED")
        );
        for bad in [
            denied.replace(&c.state, "wrong"),
            first.replace("callback", "wrong"),
            first.replace(address, "localhost:54321"),
            first.replace("code=c", "code=c&code=b"),
            first.replace("code=c", "iss=other&code=c"),
            first.replace("issued", DYNAMIC),
            first.replace("code=c", "code=c&state=other"),
        ] {
            assert!(c.parse(&bad, address, None).is_err());
        }
    }

    #[test]
    fn cancellation_is_correlated_and_one_shot() {
        let _serial = SERIAL.lock().unwrap();
        let id = "synthetic-login-one";
        let _first = Attempt::begin(id).unwrap();
        assert!(Attempt::begin("synthetic-login-two").is_err());
        assert!(cancel("wrong").is_err());
        waiting(id).unwrap();
        cancel(id).unwrap();
        assert_eq!(waiting(id), Err(CANCELLED));
        assert!(cancel(id).is_err());
    }

    #[test]
    fn actual_loopback_handler_ignores_stray_requests_and_closes_after_one_callback() {
        let _serial = SERIAL.lock().unwrap();
        let id = "synthetic-loopback-test";
        let _attempt = Attempt::begin(id).unwrap();
        let socket = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        socket.set_nonblocking(true).unwrap();
        let address = socket.local_addr().unwrap();
        assert_eq!(address.ip(), Ipv4Addr::LOCALHOST);
        let challenge = Challenge::new(&address.to_string()).unwrap();
        let state = challenge.state.clone();
        let sender = std::thread::spawn(move || {
            for (value, status) in [("unrelated", "400"), (state.as_str(), "200")] {
                let mut stream =
                    TcpStream::connect_timeout(&address, Duration::from_secs(2)).unwrap();
                stream
                    .set_read_timeout(Some(Duration::from_secs(2)))
                    .unwrap();
                write!(stream,"GET /auth/callback?state={value}&code=test-code&client_id=issued HTTP/1.1\r\nHost: {address}\r\n\r\n").unwrap();
                let mut response = String::new();
                stream.read_to_string(&mut response).unwrap();
                assert!(response.starts_with(&format!("HTTP/1.1 {status}")));
                assert!(response.contains("Cache-Control: no-store"));
                assert!(!response.contains("test-code") && !response.contains(value));
            }
        });
        let result = receive(socket, id, None, challenge, Duration::from_secs(4)).unwrap();
        sender.join().unwrap();
        assert_eq!(result.client_id, "issued");
        assert_eq!(result.redirect, format!("http://{address}/auth/callback"));
        assert!(waiting(id).is_err());
    }
}

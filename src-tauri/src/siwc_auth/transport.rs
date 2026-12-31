//! Fixed, bounded HTTPS transport. No system credentials, proxy, redirects,
//! cookies, debug logging, user-supplied destinations or inference endpoint.
use super::{opaque, Result};
use std::{
    ffi::c_void,
    ptr,
    time::{Duration, Instant},
};
use windows::{
    core::{w, PCWSTR},
    Win32::Networking::WinHttp::*,
};

pub(super) const NETWORK: &str = "ACCOUNT_SERVICE_UNAVAILABLE";

pub(super) enum Call<'a> {
    Discovery,
    Keys,
    Token(&'a str),
    Revoke(&'a str),
    Catalog(&'a str),
}

pub(super) struct Response {
    pub status: u32,
    pub data: Vec<u8>,
}

impl Response {
    pub fn success(self) -> Result<Vec<u8>> {
        match self.status {
            200 => Ok(self.data),
            401 => Err("ACCOUNT_SIGN_IN_REQUIRED"),
            403 => Err("ACCOUNT_RESTRICTED"),
            429 => Err("ACCOUNT_USAGE_LIMIT"),
            500..=599 => Err(NETWORK),
            _ => Err("ACCOUNT_REPLY_INVALID"),
        }
    }
}

pub(super) trait Client {
    fn send(&self, call: Call<'_>) -> Result<Response>;
}
pub(super) struct Official;

struct Handle(*mut c_void);

impl Handle {
    fn new(raw: *mut c_void) -> Result<Self> {
        if raw.is_null() {
            return Err(NETWORK);
        }
        Ok(Self(raw))
    }

    fn option(&self, name: u32, value: u32) -> Result<()> {
        // WinHTTP copies each DWORD immediately for a synchronous handle.
        unsafe { WinHttpSetOption(Some(self.0), name, Some(&value.to_ne_bytes())) }
            .map_err(|_| NETWORK)
    }
}

impl Drop for Handle {
    fn drop(&mut self) {
        // Each successful Open/Connect/OpenRequest is owned exactly once.
        let _ = unsafe { WinHttpCloseHandle(self.0) };
    }
}

impl Client for Official {
    fn send(&self, call: Call<'_>) -> Result<Response> {
        let mut headers = String::from("Accept: application/json\r\n");
        let mut body = "";
        let host = match &call {
            Call::Catalog(bearer) => {
                if !opaque(bearer, 32_768) {
                    return Err("ACCOUNT_SIGN_IN_REQUIRED");
                }
                headers.push_str("Authorization: Bearer ");
                headers.push_str(bearer);
                headers.push_str("\r\n");
                w!("api.openai.com")
            }
            _ => w!("auth.openai.com"),
        };
        let path = match call {
            Call::Discovery => w!("/.well-known/openid-configuration"),
            Call::Keys => w!("/.well-known/jwks.json"),
            Call::Catalog(_) => w!("/v1/models"),
            Call::Token(form) => {
                body = form;
                w!("/api/accounts/oauth/token")
            }
            Call::Revoke(form) => {
                body = form;
                w!("/api/accounts/oauth/revoke")
            }
        };
        let verb = if body.is_empty() {
            w!("GET")
        } else {
            headers.push_str("Content-Type: application/x-www-form-urlencoded\r\n");
            w!("POST")
        };
        let n = u32::try_from(body.len()).map_err(|_| NETWORK)?;
        let mut wide: Vec<u16> = headers.encode_utf16().collect();
        let empty = PCWSTR::null();
        let deadline = Instant::now() + Duration::from_secs(30);
        // Safety: URLs and handle lifetimes are local; all pointers reference
        // initialized buffers live until the synchronous calls complete. Retain
        // the POST body through WinHttpReceiveResponse as required by WinHTTP.
        unsafe {
            let session = Handle::new(WinHttpOpen(
                w!("ArcheAxis Knowledge"),
                WINHTTP_ACCESS_TYPE_NO_PROXY,
                empty,
                empty,
                0,
            ))?;
            WinHttpSetTimeouts(session.0, 5000, 5000, 8000, 10000).map_err(|_| NETWORK)?;
            session.option(
                WINHTTP_OPTION_SECURE_PROTOCOLS,
                WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2 | WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_3,
            )?;
            session.option(WINHTTP_OPTION_CONNECT_RETRIES, 1)?;
            let connection = Handle::new(WinHttpConnect(session.0, host, 443, 0))?;
            let request = Handle::new(WinHttpOpenRequest(
                connection.0,
                verb,
                path,
                empty,
                empty,
                ptr::null(),
                WINHTTP_FLAG_SECURE | WINHTTP_FLAG_REFRESH,
            ))?;
            request.option(
                WINHTTP_OPTION_DISABLE_FEATURE,
                WINHTTP_DISABLE_REDIRECTS
                    | WINHTTP_DISABLE_AUTHENTICATION
                    | WINHTTP_DISABLE_COOKIES,
            )?;
            request.option(WINHTTP_OPTION_ENABLE_FEATURE, WINHTTP_ENABLE_SSL_REVOCATION)?;
            let sent = WinHttpSendRequest(
                request.0,
                Some(&wide),
                (n > 0).then_some(body.as_ptr().cast()),
                n,
                n,
                0,
            );
            wide.fill(0);
            sent.map_err(|_| NETWORK)?;
            WinHttpReceiveResponse(request.0, ptr::null_mut()).map_err(|_| NETWORK)?;
            let mut status = 0u32;
            let mut size = std::mem::size_of::<u32>() as u32;
            WinHttpQueryHeaders(
                request.0,
                WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                empty,
                Some(ptr::addr_of_mut!(status).cast()),
                &mut size,
                ptr::null_mut(),
            )
            .map_err(|_| NETWORK)?;
            let mut data = Vec::new();
            let mut block = [0u8; 8192];
            while Instant::now() < deadline {
                let mut count = 0u32;
                WinHttpReadData(
                    request.0,
                    block.as_mut_ptr().cast(),
                    block.len() as u32,
                    &mut count,
                )
                .map_err(|_| NETWORK)?;
                if count == 0 {
                    return Ok(Response { status, data });
                }
                if data.len() + count as usize > 1_048_576 {
                    return Err("ACCOUNT_REPLY_INVALID");
                }
                data.extend_from_slice(&block[..count as usize]);
            }
        }
        Err(NETWORK)
    }
}

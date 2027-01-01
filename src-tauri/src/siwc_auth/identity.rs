//! The dated OpenAI discovery profile advertises RS256 only. Pin the issuer,
//! endpoints and signing algorithm and use Windows CNG for verification.
//! No token-supplied key, URL or algorithm can select another verifier.
use super::{
    opaque,
    transport::{Call, Client},
    Result, AUTHORIZE, ISSUER, JWKS, REVOKE, TOKEN,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD as B64, Engine};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use windows::Win32::Security::Cryptography::{
    BCryptDestroyKey, BCryptImportKeyPair, BCryptVerifySignature, BCRYPT_KEY_HANDLE,
    BCRYPT_PAD_PKCS1, BCRYPT_PKCS1_PADDING_INFO, BCRYPT_RSAPUBLIC_BLOB, BCRYPT_RSAPUBLIC_MAGIC,
    BCRYPT_RSA_ALG_HANDLE, BCRYPT_SHA256_ALGORITHM,
};

const INVALID: &str = "ACCOUNT_INVALID_IDENTITY";

#[derive(Deserialize)]
struct Discovery {
    issuer: String,
    authorization_endpoint: String,
    token_endpoint: String,
    revocation_endpoint: String,
    jwks_uri: String,
    id_token_signing_alg_values_supported: Vec<String>,
}

pub(super) fn discover(client: &impl Client) -> Result<()> {
    let bytes = client.send(Call::Discovery)?.success()?;
    let doc: Discovery = serde_json::from_slice(&bytes).map_err(|_| INVALID)?;
    if doc.issuer != ISSUER
        || doc.authorization_endpoint != AUTHORIZE
        || doc.token_endpoint != TOKEN
        || doc.revocation_endpoint != REVOKE
        || doc.jwks_uri != JWKS
        || !doc
            .id_token_signing_alg_values_supported
            .iter()
            .any(|s| s == "RS256")
    {
        return Err(INVALID);
    }
    Ok(())
}

#[derive(Deserialize)]
struct Header {
    alg: String,
    kid: String,
    crit: Option<Vec<String>>,
}

#[derive(Deserialize)]
struct Keys {
    keys: Vec<Key>,
}

#[derive(Deserialize)]
struct Key {
    kid: String,
    kty: String,
    alg: Option<String>,
    #[serde(rename = "use")]
    usage: Option<String>,
    key_ops: Option<Vec<String>>,
    n: Option<String>,
    e: Option<String>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Audience {
    One(String),
    Many(Vec<String>),
}

#[derive(Deserialize)]
struct Claims {
    iss: String,
    sub: String,
    aud: Audience,
    azp: Option<String>,
    exp: u64,
    iat: u64,
    nbf: Option<u64>,
    nonce: Option<String>,
}

fn decode(raw: &str) -> Result<Vec<u8>> {
    B64.decode(raw).map_err(|_| INVALID)
}

fn verify(key: &Key, signed: &[u8], signature: &[u8]) -> Result<()> {
    if key.kty != "RSA"
        || key.alg.as_deref().is_some_and(|a| a != "RS256")
        || key.usage.as_deref().is_some_and(|u| u != "sig")
        || key
            .key_ops
            .as_ref()
            .is_some_and(|ops| !ops.iter().any(|op| op == "verify"))
    {
        return Err(INVALID);
    }
    let modulus = decode(key.n.as_deref().ok_or(INVALID)?)?;
    let exponent = decode(key.e.as_deref().ok_or(INVALID)?)?;
    if !(256..=1024).contains(&modulus.len())
        || modulus[0] < 128
        || signature.len() != modulus.len()
        || !(1..=8).contains(&exponent.len())
        || exponent[0] == 0
    {
        return Err(INVALID);
    }
    // BCRYPT_RSAPUBLIC_BLOB = six native DWORDs then the two big-endian
    // public components (Microsoft BCRYPT_RSAKEY_BLOB contract).
    let mut blob: Vec<u8> = [
        BCRYPT_RSAPUBLIC_MAGIC.0,
        modulus.len() as u32 * 8,
        exponent.len() as u32,
        modulus.len() as u32,
        0,
        0,
    ]
    .into_iter()
    .flat_map(u32::to_ne_bytes)
    .collect();
    blob.extend(exponent);
    blob.extend(modulus);
    let digest = Sha256::digest(signed);
    let padding = BCRYPT_PKCS1_PADDING_INFO {
        pszAlgId: BCRYPT_SHA256_ALGORITHM,
    };
    let mut handle = BCRYPT_KEY_HANDLE::default();
    // Safety: buffers remain live for the synchronous call; only a successful
    // public import is verified, then destroyed irrespective of the outcome.
    unsafe {
        BCryptImportKeyPair(
            BCRYPT_RSA_ALG_HANDLE,
            None,
            BCRYPT_RSAPUBLIC_BLOB,
            &mut handle,
            &blob,
            0,
        )
        .ok()
        .map_err(|_| INVALID)?;
        let result = BCryptVerifySignature(
            handle,
            Some(std::ptr::addr_of!(padding).cast()),
            &digest,
            signature,
            BCRYPT_PAD_PKCS1,
        );
        let _ = BCryptDestroyKey(handle);
        result.ok().map_err(|_| INVALID)
    }
}

pub(super) fn subject(
    client: &impl Client,
    token: &str,
    client_id: &str,
    nonce: Option<&str>,
    now: u64,
) -> Result<String> {
    if !opaque(token, 65_536) {
        return Err(INVALID);
    }
    let (signed, sig) = token.rsplit_once('.').ok_or(INVALID)?;
    let (raw_header, raw_claims) = signed.split_once('.').ok_or(INVALID)?;
    let header: Header = serde_json::from_slice(&decode(raw_header)?).map_err(|_| INVALID)?;
    if header.alg != "RS256" || !opaque(&header.kid, 256) || header.crit.is_some() {
        return Err(INVALID);
    }
    let bytes = client.send(Call::Keys)?.success()?;
    let keys: Keys = serde_json::from_slice(&bytes).map_err(|_| INVALID)?;
    let mut matches = keys.keys.iter().filter(|k| k.kid == header.kid);
    let key = matches.next().ok_or(INVALID)?;
    if matches.next().is_some() {
        return Err(INVALID);
    }
    verify(key, signed.as_bytes(), &decode(sig)?)?;
    let claims: Claims = serde_json::from_slice(&decode(raw_claims)?).map_err(|_| INVALID)?;
    let audience_ok = match claims.aud {
        Audience::One(id) => id == client_id,
        Audience::Many(ids) => {
            ids.iter().any(|s| s == client_id)
                && (ids.len() == 1 || claims.azp.as_deref() == Some(client_id))
        }
    };
    if claims.iss != ISSUER
        || !audience_ok
        || !opaque(&claims.sub, 512)
        || claims.azp.as_deref().is_some_and(|id| id != client_id)
        || claims.exp <= now
        || claims.iat > now.saturating_add(60)
        || claims.iat >= claims.exp
        || claims.nbf.is_some_and(|nbf| nbf > now)
        || nonce.is_some_and(|expected| claims.nonce.as_deref() != Some(expected))
    {
        return Err(INVALID);
    }
    Ok(claims.sub)
}

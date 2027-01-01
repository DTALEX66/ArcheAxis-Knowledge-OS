//! One AAOS P0 wire decoder for the offline companion and the production Core.
//! Only protocol and file validation live here. A packet never establishes authority.
use axum::http::Uri;
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

pub(crate) fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn check(ok: bool, reason: &'static str) -> Result<()> {
    if ok { Ok(()) } else { Err(reason.into()) }
}

pub const MAX_WIRE: usize = 12 * 1024 * 1024;
const MAX_DATA: usize = 8 * 1024 * 1024;
#[derive(Deserialize, Serialize, Clone, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Target {
    pub workspace_id: String,
    pub restore_epoch: String,
    pub ticket: String,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Item {
    pub name: String,
    pub kind: String,
    pub sha256: String,
    pub size: usize,
    content_base64: String,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Progress {
    pub pin: Value,
    note: String,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Packet {
    format: String,
    pub operation_id: String,
    pub target: Target,
    pub items: Vec<Item>,
    pub progress: Option<Progress>,
}

pub fn bytes(item: &Item) -> Result<Vec<u8>> {
    check(
        !item.name.is_empty()
            && item.name.len() <= 240
            && !item.name.starts_with('.')
            && item.name.trim() == item.name
            && !item
                .name
                .contains(['/', '\\', ':', '<', '>', '"', '|', '?', '*'])
            && !item.name.chars().any(|c| {
                c.is_control() || matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
            }),
        "invalid_name",
    )?;
    let b = STANDARD.decode(&item.content_base64)?;
    check(
        b.len() == item.size && !b.is_empty() && b.len() <= MAX_DATA && hash(&b) == item.sha256,
        "digest_mismatch",
    )?;
    let name = item.name.to_lowercase();
    let text = std::str::from_utf8(&b)
        .ok()
        .filter(|s| !s.contains('\0') && !s.trim().is_empty());
    check(
        match item.kind.as_str() {
            "pdf" => name.ends_with(".pdf") && b.starts_with(b"%PDF-"),
            "srt" => name.ends_with(".srt") && text.is_some_and(|s| s.contains("-->")),
            "link" => {
                name.ends_with(".txt")
                    && b.len() <= 4096
                    && text.is_some_and(|s| {
                        s.parse::<Uri>().is_ok_and(|u| {
                            matches!(u.scheme_str(), Some("http" | "https"))
                                && u.host().is_some_and(|h| !h.is_empty())
                                && !s.contains('@')
                        })
                    })
            }
            "note" => name.ends_with(".txt") && b.len() <= 65536 && text.is_some(),
            _ => false,
        },
        "unsupported_content",
    )?;
    Ok(b)
}
pub fn decode(raw: &[u8]) -> Result<Packet> {
    check(raw.len() <= MAX_WIRE, "package_too_large")?;
    let p: Packet = serde_json::from_slice(raw)?;
    check(
        p.format == "aaoshandoff/1"
            && p.operation_id.len() == 32
            && p.operation_id
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()),
        "invalid_envelope",
    )?;
    check(
        p.items.len() <= 8 && p.items.is_empty() == p.progress.is_some(),
        "invalid_selection",
    )?;
    if let Some(progress) = &p.progress {
        check(
            raw.len() <= 32768 && progress.note.len() <= 4096 && progress.pin.is_object(),
            "invalid_progress",
        )?;
    }
    let mut total = 0;
    let mut seen = std::collections::HashSet::new();
    for item in &p.items {
        total += bytes(item)?.len();
        check(
            total <= MAX_DATA && seen.insert(&item.sha256),
            "duplicate_or_oversize",
        )?;
    }
    Ok(p)
}
// Reformatting JSON must not change the operation identity. Keep the original wire hash in the receipt.
pub fn fingerprint(p: &Packet) -> Result<String> {
    Ok(hash(&serde_json::to_vec(p)?))
}

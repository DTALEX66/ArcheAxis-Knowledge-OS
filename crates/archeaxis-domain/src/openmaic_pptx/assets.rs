use super::{SourcePin, valid_digest};
use crate::document::Error;
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

pub(super) const MAX_ASSETS: usize = 32;
pub(crate) const MAX_ASSET_BYTES: usize = 1024 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
pub(super) enum MediaType {
    #[serde(rename = "image/png")]
    Png,
    #[serde(rename = "image/jpeg")]
    Jpeg,
    #[serde(rename = "video/mp4")]
    Mp4,
    #[serde(rename = "audio/mpeg")]
    Mp3,
    #[serde(rename = "audio/wav")]
    Wav,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Usage {
    Image,
    Poster,
    Audio,
    Video,
}

impl Usage {
    pub(super) fn matches(self, media_type: MediaType) -> bool {
        match self {
            Self::Image => matches!(media_type, MediaType::Png | MediaType::Jpeg),
            Self::Poster => media_type == MediaType::Jpeg,
            Self::Audio => matches!(media_type, MediaType::Mp3 | MediaType::Wav),
            Self::Video => media_type == MediaType::Mp4,
        }
    }
}

impl MediaType {
    pub(super) fn name(self) -> &'static str {
        match self {
            Self::Png => "openmaic-pptx-visual.png",
            Self::Jpeg => "openmaic-pptx-visual.jpg",
            Self::Mp4 => "openmaic-pptx-visual.mp4",
            Self::Mp3 => "openmaic-pptx-visual.mp3",
            Self::Wav => "openmaic-pptx-visual.wav",
        }
    }

    pub(super) fn matches_name(self, name: &str) -> bool {
        if name.contains(['/', '\\']) {
            return false;
        }
        let Some((stem, suffix)) = name.rsplit_once('.') else {
            return false;
        };
        if stem.trim().is_empty() {
            return false;
        }
        match self {
            Self::Png => suffix.eq_ignore_ascii_case("png"),
            Self::Jpeg => ["jpg", "jpeg", "jpe"]
                .iter()
                .any(|ext| suffix.eq_ignore_ascii_case(ext)),
            Self::Mp4 => ["mp4", "m4v"].iter().any(|ext| suffix.eq_ignore_ascii_case(ext)),
            Self::Mp3 => suffix.eq_ignore_ascii_case("mp3"),
            Self::Wav => suffix.eq_ignore_ascii_case("wav"),
        }
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct AssetPin {
    pub source_id: String,
    pub sha256: String,
    pub(super) media_type: MediaType,
}

impl AssetPin {
    pub(super) fn new(pin: SourcePin, media_type: MediaType) -> Self {
        Self {
            source_id: pin.source_id,
            sha256: pin.sha256,
            media_type,
        }
    }

    pub(super) fn source(&self) -> SourcePin {
        SourcePin {
            source_id: self.source_id.clone(),
            sha256: self.sha256.clone(),
        }
    }

    pub(super) fn matches_name(&self, name: &str) -> bool {
        self.media_type.matches_name(name)
    }

    pub(crate) fn validates(&self, name: &str, bytes: &[u8]) -> bool {
        self.matches_name(name) && valid_asset(self.media_type, bytes)
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Attachment {
    sha256: String,
    media_type: MediaType,
    content_base64: String,
}

pub(super) struct Asset {
    pub media_type: MediaType,
    pub bytes: Vec<u8>,
}

fn invalid_asset() -> Error {
    Error::Invalid("visual PPTX attachment bytes, reference, or format differs")
}

pub(super) fn decode(
    value: serde_json::Value,
    wanted: &BTreeMap<&str, Usage>,
    remaining: &mut usize,
) -> Result<Vec<Asset>, Error> {
    let attachments: Vec<Attachment> =
        serde_json::from_value(value).map_err(|_| invalid_asset())?;
    if attachments.len() != wanted.len() || attachments.len() > MAX_ASSETS {
        return Err(invalid_asset());
    }
    let mut seen = BTreeSet::new();
    let mut assets = Vec::new();
    for entry in attachments {
        if !valid_digest(&entry.sha256)
            || !wanted.get(entry.sha256.as_str()).is_some_and(|usage| usage.matches(entry.media_type))
            || !seen.insert(entry.sha256.clone())
            || entry.content_base64.len() > remaining.div_ceil(3) * 4
        {
            return Err(invalid_asset());
        }
        let bytes = STANDARD
            .decode(entry.content_base64)
            .map_err(|_| invalid_asset())?;
        if bytes.len() > *remaining
            || hex::encode(Sha256::digest(&bytes)) != entry.sha256
            || !valid_asset(entry.media_type, &bytes)
        {
            return Err(invalid_asset());
        }
        *remaining -= bytes.len();
        assets.push(Asset {
            media_type: entry.media_type,
            bytes,
        });
    }
    Ok(assets)
}

fn valid_asset(kind: MediaType, bytes: &[u8]) -> bool {
    let size = match kind {
        MediaType::Png => png_size(bytes),
        MediaType::Jpeg => jpeg_size(bytes),
        MediaType::Mp4 => return valid_mp4(bytes),
        MediaType::Mp3 => return valid_mp3(bytes),
        MediaType::Wav => return valid_wav(bytes),
    };
    size.is_some_and(|(width, height)| (1..=4096).contains(&width) && (1..=4096).contains(&height))
}

fn valid_mp4(bytes: &[u8]) -> bool {
    let Some(header) = bytes.get(..16) else { return false; };
    let size = u32::from_be_bytes(header[..4].try_into().unwrap()) as usize;
    if &header[4..8] != b"ftyp" || !(16..=1024).contains(&size) || size % 4 != 0 || size > bytes.len() {
        return false;
    }
    // Major and compatible brands occupy four bytes. Minor version is numeric.
    let is_mp4 = |brand: &[u8]| matches!(brand, b"isom" | b"iso2" | b"iso3" | b"iso4" | b"iso5" | b"iso6" | b"mp41" | b"mp42" | b"avc1" | b"M4V ");
    is_mp4(&header[8..12]) || bytes[16..size].chunks_exact(4).any(is_mp4)
}

fn valid_mp3(bytes: &[u8]) -> bool {
    fn first_frame(bytes: &[u8]) -> Option<&[u8]> {
        if !bytes.starts_with(b"ID3") {
            return Some(bytes);
        }
        let tag = bytes.get(..10)?;
        if !(2..=4).contains(&tag[3]) || tag[4] == 0xff || tag[6..10].iter().any(|byte| *byte >= 128) {
            return None;
        }
        let size = tag[6..10].iter().fold(0usize, |size, byte| (size << 7) | *byte as usize);
        let footer = if tag[3] == 4 && tag[5] & 0x10 != 0 { 10 } else { 0 };
        bytes.get(10 + size + footer..)
    }
    let Some(frame) = first_frame(bytes) else { return false; };
    let &[0xff, flags, bitrate_rate, _, ..] = frame else { return false; };
    let version = (flags >> 3) & 3;
    let layer = (flags >> 1) & 3;
    let bitrate = (bitrate_rate >> 4) as usize;
    let rate = ((bitrate_rate >> 2) & 3) as usize;
    if flags & 0xe0 != 0xe0 || version == 1 || layer != 1 || !(1..=14).contains(&bitrate) || rate == 3 {
        return false;
    }
    let padding = ((bitrate_rate >> 1) & 1) as usize;
    let sample_rate = [44_100, 48_000, 32_000][rate];
    let frame_len = if version == 3 {
        let kbps = [0,32,40,48,56,64,80,96,112,128,160,192,224,256,320][bitrate];
        144_000 * kbps / sample_rate
    } else {
        let kbps = [0,8,16,24,32,40,48,56,64,80,96,112,128,144,160][bitrate];
        let sample_rate = if version == 2 { sample_rate / 2 } else { sample_rate / 4 };
        72_000 * kbps / sample_rate
    };
    frame.len() >= frame_len + padding
}

fn valid_wav(bytes: &[u8]) -> bool {
    let Some(header) = bytes.get(..12) else { return false; };
    let size = u32::from_le_bytes(header[4..8].try_into().unwrap()) as usize;
    if &header[..4] != b"RIFF" || &header[8..12] != b"WAVE" || size.checked_add(8) != Some(bytes.len()) {
        return false;
    }
    let mut chunks = &bytes[12..];
    let mut format = false;
    let mut samples = false;
    while let Some(header) = chunks.get(..8) {
        let size = u32::from_le_bytes(header[4..8].try_into().unwrap()) as usize;
        let Some(end) = 8usize.checked_add(size) else { return false; };
        let Some(data) = chunks.get(8..end) else { return false; };
        let Some(next) = end.checked_add(size % 2).and_then(|offset| chunks.get(offset..)) else { return false; };
        match &header[..4] {
            b"fmt " if data.len() >= 16 => {
                let code = u16::from_le_bytes(data[..2].try_into().unwrap());
                let channels = u16::from_le_bytes(data[2..4].try_into().unwrap());
                let rate = u32::from_le_bytes(data[4..8].try_into().unwrap());
                format = code != 0 && channels != 0 && rate != 0 && data[12..14] != [0, 0];
            }
            b"data" => samples |= !data.is_empty(),
            _ => (),
        }
        chunks = next;
    }
    chunks.is_empty() && format && samples
}

// Inspect the encoded container, including framing and dimensions, before its
// immutable bytes can be used by a renderer. Core does not decode image pixels.
fn png_size(bytes: &[u8]) -> Option<(u32, u32)> {
    let mut chunks = bytes.strip_prefix(b"\x89PNG\r\n\x1a\n")?;
    if !chunks.starts_with(b"\0\0\0\rIHDR")
        || chunks.len() < 25
        || chunks[18..20] != [0, 0]
        || chunks[20] > 1
    {
        return None;
    }
    let size = (
        u32::from_be_bytes(chunks[8..12].try_into().ok()?),
        u32::from_be_bytes(chunks[12..16].try_into().ok()?),
    );
    chunks = &chunks[25..];
    let mut data = false;
    while let Some(header) = chunks.get(..8) {
        let length = u32::from_be_bytes(header[..4].try_into().ok()?) as usize;
        let next = chunks.get(length.checked_add(12)?..)?;
        match &header[4..8] {
            b"IDAT" => data |= length > 0,
            b"IEND" => {
                return (length == 0
                    && data
                    && next.is_empty()
                    && chunks == b"\0\0\0\0IEND\xae\x42\x60\x82")
                    .then_some(size);
            }
            _ => {}
        }
        chunks = next;
    }
    None
}

fn jpeg_size(bytes: &[u8]) -> Option<(u32, u32)> {
    let mut segments = bytes.strip_prefix(b"\xff\xd8")?;
    if !segments.ends_with(b"\xff\xd9") {
        return None;
    }
    let mut size = None;
    while let Some(mut frame) = segments.strip_prefix(b"\xff") {
        while let Some(rest) = frame.strip_prefix(b"\xff") {
            frame = rest;
        }
        let (&marker, payload) = frame.split_first()?;
        if matches!(marker, 0x00 | 0xd0..=0xd9) {
            return None;
        }
        let length = u16::from_be_bytes(payload.get(..2)?.try_into().ok()?) as usize;
        let segment = payload.get(2..length)?;
        segments = &payload[length..];
        if matches!(marker, 0xc0..=0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf) {
            let height = u16::from_be_bytes(segment.get(1..3)?.try_into().ok()?) as u32;
            let width = u16::from_be_bytes(segment.get(3..5)?.try_into().ok()?) as u32;
            let components = *segment.get(5)? as usize;
            if !(1..=4).contains(&components)
                || length != 8 + 3 * components
                || size.replace((width, height)).is_some()
            {
                return None;
            }
        } else if marker == 0xda {
            return (segments.len() > 2).then_some(size).flatten();
        }
    }
    None
}

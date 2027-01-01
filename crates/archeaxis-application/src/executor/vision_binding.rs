//! Only a Core-resolved saved visual identity can configure a media worker.
//! No client-provided executable path, URL, credentials or fallback.
use archeaxis_domain::model_configuration::{self as config, Lane, Purpose, Resolved};
use rusqlite::Connection;
use std::process::Command;

#[derive(Clone, Debug)]
pub(super) enum VisionPolicy {
    Unrelated,
    Legacy,
    Unavailable(&'static str),
    Bound(Box<Resolved>),
}

impl VisionPolicy {
    pub(super) fn capture(conn: &Connection, capability: &str) -> Self {
        let lane = match capability {
            "image.caption" => Lane::Fast,
            "media.video" => Lane::Deep,
            _ => return Self::Unrelated,
        };
        match config::has_saved_configuration(conn) {
            Ok(false) => return Self::Legacy,
            Ok(true) => {}
            Err(_) => return Self::Unavailable("MODEL_CONFIGURATION_UNAVAILABLE"),
        }
        match config::resolve(conn, Purpose::Vision, lane) {
            Ok(resolved) if resolved.supports_vision_local() => Self::Bound(Box::new(resolved)),
            Ok(_) => Self::Unavailable("MODEL_VISION_UNSUPPORTED"),
            Err(rusqlite::Error::InvalidParameterName(reason))
                if reason == "MODEL_PURPOSE_DISABLED" =>
            {
                Self::Unavailable("MODEL_PURPOSE_DISABLED")
            }
            Err(rusqlite::Error::InvalidParameterName(reason))
                if reason == "MODEL_PURPOSE_UNBOUND" =>
            {
                Self::Unavailable("MODEL_PURPOSE_UNBOUND")
            }
            Err(_) => Self::Unavailable("MODEL_CONFIGURATION_UNAVAILABLE"),
        }
    }

    pub(super) fn current(&self, conn: &Connection) -> Result<(), &'static str> {
        match self {
            Self::Bound(resolved) => {
                config::assert_current(conn, resolved).map_err(|_| "MODEL_CONFIGURATION_CHANGED")
            }
            Self::Legacy => match config::has_saved_configuration(conn) {
                Ok(false) => Ok(()),
                _ => Err("MODEL_CONFIGURATION_CHANGED"),
            },
            // No vision request is sent by an unavailable or unrelated route.
            _ => Ok(()),
        }
    }

    pub(super) fn caption_block(&self, capability: &str) -> Option<&'static str> {
        if capability == "image.caption" {
            if let Self::Unavailable(reason) = self {
                return Some(reason);
            }
        }
        None
    }

    pub(super) fn configure(&self, cmd: &mut Command) {
        // Never treat an inherited operator marker as a Core-frozen selection.
        for key in [
            "ARCHEAXIS_CAPTION_FIXED",
            "ARCHEAXIS_CAPTION_BLOCKED",
            "ARCHEAXIS_CAPTION_TIMEOUT",
            "ARCHEAXIS_CAPTION_MAX_TOKENS",
        ] {
            cmd.env_remove(key);
        }
        match self {
            Self::Bound(resolved) => {
                let profile = &resolved.profile;
                cmd.env("ARCHEAXIS_CAPTION_FIXED", "1")
                    .env("ARCHEAXIS_CAPTION_ENDPOINT", &profile.endpoint)
                    .env("ARCHEAXIS_CAPTION_PROTOCOL", &profile.protocol)
                    .env("ARCHEAXIS_CAPTION_MODEL", &profile.model)
                    .env("ARCHEAXIS_CAPTION_TIMEOUT", profile.timeout_s.to_string())
                    .env(
                        "ARCHEAXIS_CAPTION_MAX_TOKENS",
                        profile.max_tokens.min(400).to_string(),
                    );
            }
            Self::Unavailable(reason) => {
                cmd.env_remove("ARCHEAXIS_CAPTION_ENDPOINT")
                    .env_remove("ARCHEAXIS_CAPTION_PROTOCOL")
                    .env_remove("ARCHEAXIS_CAPTION_MODEL")
                    .env("ARCHEAXIS_CAPTION_BLOCKED", reason);
            }
            _ => {}
        }
    }
}

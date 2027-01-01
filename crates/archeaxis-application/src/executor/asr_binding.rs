//! User-selected speech recognition is an independent local component.
//! Only a saved resource key (not an arbitrary URL or path) crosses to a worker.
use archeaxis_domain::model_configuration::{self as config, Assignment, Lane, Purpose};
use rusqlite::Connection;
use sha2::{Digest, Sha256};
use std::process::Command;

#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) enum AsrPolicy {
    Unrelated,
    Legacy,
    Unavailable(&'static str),
    Bound {
        selection: String,
        workspace: String,
        epoch: String,
        revision: u64,
        lane: Lane,
    },
}

impl AsrPolicy {
    pub(super) fn capture(conn: &Connection, capability: &str) -> Self {
        let lane = match capability {
            "media.transcribe" => Lane::Fast,
            "media.video" => Lane::Deep,
            _ => return Self::Unrelated,
        };
        match config::has_saved_configuration(conn) {
            Ok(false) => return Self::Legacy,
            Ok(true) => {}
            Err(_) => return Self::Unavailable("MODEL_CONFIGURATION_UNAVAILABLE"),
        }
        let Ok(saved) = config::read_only(conn) else {
            return Self::Unavailable("MODEL_CONFIGURATION_UNAVAILABLE");
        };
        if saved.routing.as_ref().is_some_and(|routing| {
            routing.rules.iter().any(|r| {
                r.purpose == Purpose::SpeechInput
                    && r.lane == lane
                    && r.assignment == Assignment::Disabled
            })
        }) {
            return Self::Unavailable("MODEL_PURPOSE_DISABLED");
        }
        let Some(speech) = saved.speech else {
            return Self::Unavailable("MODEL_PURPOSE_UNBOUND");
        };
        if speech.asr == "disabled" {
            return Self::Unavailable("MODEL_PURPOSE_DISABLED");
        }
        Self::Bound {
            selection: speech.asr,
            workspace: saved.workspace_id,
            epoch: saved.restore_epoch,
            revision: saved.revision,
            lane,
        }
    }
    pub(super) fn current(&self, conn: &Connection, capability: &str) -> Result<(), &'static str> {
        match self {
            Self::Bound { .. } | Self::Legacy if &Self::capture(conn, capability) != self => {
                Err("MODEL_CONFIGURATION_CHANGED")
            }
            _ => Ok(()),
        }
    }
    pub(super) fn transcribe_block(&self, capability: &str) -> Option<&'static str> {
        match (capability, self) {
            ("media.transcribe", Self::Unavailable(reason)) => Some(reason),
            _ => None,
        }
    }
    pub(super) fn configure(&self, cmd: &mut Command) {
        if matches!(self, Self::Unrelated) {
            return;
        }
        for key in [
            "ARCHEAXIS_ASR_SELECTION",
            "ARCHEAXIS_ASR_CONFIG_PIN",
            "ARCHEAXIS_ASR_BLOCKED",
        ] {
            cmd.env_remove(key);
        }
        match self {
            Self::Bound {
                selection,
                workspace,
                epoch,
                revision,
                ..
            } => {
                let pin = hex::encode(Sha256::digest(
                    format!("{workspace}\0{epoch}\0{revision}\0{selection}").as_bytes(),
                ));
                cmd.env_remove("ARCHEAXIS_ASR_MODEL_DIR")
                    .env("ARCHEAXIS_ASR_SELECTION", selection)
                    .env("ARCHEAXIS_ASR_CONFIG_PIN", pin);
            }
            Self::Unavailable(reason) => {
                cmd.env_remove("ARCHEAXIS_ASR_MODEL_DIR")
                    .env("ARCHEAXIS_ASR_BLOCKED", reason);
            }
            _ => {}
        }
    }
}

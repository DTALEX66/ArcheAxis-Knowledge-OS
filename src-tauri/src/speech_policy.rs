//! Interpret only the existing Core model-configuration reply. No paths or
//! credentials are accepted, and unknown/disabled settings do not speak.
use serde_json::Value;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SpeechPin {
    workspace: String,
    epoch: String,
    revision: u64,
    selection: String,
}

fn hex_id(value: &str) -> bool {
    value.len() == 32
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub(crate) fn speech_pin(status: u16, body: &Value) -> Result<SpeechPin, &'static str> {
    const UNKNOWN: &str = "xiaoqi_configuration_unavailable";
    if status != 200 || body["schema"] != "archeaxis.model-configuration/v1" {
        return Err(UNKNOWN);
    }
    let workspace = body["workspace_id"]
        .as_str()
        .filter(|v| hex_id(v))
        .ok_or(UNKNOWN)?;
    let epoch = body["restore_epoch"]
        .as_str()
        .filter(|v| *v == "initial" || hex_id(v))
        .ok_or(UNKNOWN)?;
    let revision = body["revision"]
        .as_u64()
        .filter(|v| *v <= 9_007_199_254_740_991)
        .ok_or(UNKNOWN)?;
    if let Some(routing) = body.get("routing") {
        let rules = routing["rules"].as_array().ok_or(UNKNOWN)?;
        if rules
            .iter()
            .any(|r| r["purpose"] == "speech_output" && r["assignment"] == "disabled")
        {
            return Err("xiaoqi_voice_disabled");
        }
    }
    let selection = match body.get("speech") {
        None if revision == 0 => "installed",
        None => return Err("xiaoqi_voice_unbound"),
        Some(speech) => speech["tts"].as_str().ok_or(UNKNOWN)?,
    };
    match selection {
        "disabled" => return Err("xiaoqi_voice_disabled"),
        "installed" | "kokoro-v1_1-zh:zf_001" => {}
        _ => return Err(UNKNOWN),
    }
    Ok(SpeechPin {
        workspace: workspace.into(),
        epoch: epoch.into(),
        revision,
        selection: selection.into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn body(revision: u64) -> Value {
        json!({"schema":"archeaxis.model-configuration/v1","workspace_id":"a".repeat(32),"restore_epoch":"initial","revision":revision})
    }
    #[test]
    fn only_current_explicit_audio_selection_or_legacy_unconfigured_can_speak() {
        assert!(speech_pin(200, &body(0)).is_ok());
        assert_eq!(speech_pin(200, &body(1)), Err("xiaoqi_voice_unbound"));
        let mut current = body(1);
        current["speech"] = json!({"asr":"installed","tts":"installed"});
        let first = speech_pin(200, &current).unwrap();
        current["revision"] = 2.into();
        assert_ne!(speech_pin(200, &current).unwrap(), first);
        current["speech"]["tts"] = "disabled".into();
        assert_eq!(speech_pin(200, &current), Err("xiaoqi_voice_disabled"));
        current["speech"]["tts"] = "https://other.invalid".into();
        assert_eq!(
            speech_pin(200, &current),
            Err("xiaoqi_configuration_unavailable")
        );
        current["speech"]["tts"] = "installed".into();
        current["routing"] =
            json!({"rules":[{"purpose":"speech_output","lane":"deep","assignment":"disabled"}]});
        assert_eq!(speech_pin(200, &current), Err("xiaoqi_voice_disabled"));
    }
}

//! Fixed human-session POST commands. A provider endpoint also marks the
//! response as private, so malformed worker data never becomes a UI message.
use super::{Operation, Request};
use serde_json::Value;
use std::time::Duration;

pub(super) struct Endpoint {
    path: &'static str,
    pub(super) request_bytes: usize,
    pub(super) timeout: Duration,
}

fn post(path: &'static str, request_bytes: usize, seconds: u64) -> Endpoint {
    Endpoint {
        path,
        request_bytes,
        timeout: Duration::from_secs(seconds),
    }
}

pub(super) fn endpoint(operation: &Operation) -> Option<Endpoint> {
    use Operation::*;
    Some(match operation {
        CourseOpenmaicSceneCreate => post("/api/v1/courses/openmaic/scenes", 262_144, 60),
        CourseOpenmaicOutlineGenerate => {
            post("/api/v1/courses/openmaic/outlines/generate", 262_144, 210)
        }
        CourseOpenmaicInteractiveOutlineGenerate => post(
            "/api/v1/courses/openmaic/outlines/generate-interactive",
            262_144,
            210,
        ),
        // Six bounded 30 s stages and two 120 s model calls can precede persistence.
        CourseOpenmaicSceneGenerate => {
            post("/api/v1/courses/openmaic/scenes/generate", 262_144, 450)
        }
        CourseOpenmaicPackageProjection => {
            post("/api/v1/courses/openmaic/package-projection", 65_536, 30)
        }
        CourseOpenmaicPptxVisualImport => {
            post("/api/v1/courses/openmaic/pptx-visual-import", 1_024, 110)
        }
        LearningDeeptutorPracticeImport => {
            post("/api/v1/learning/deeptutor/practice-import", 65_536, 95)
        }
        LearningDeeptutorPracticeGrade => {
            post("/api/v1/learning/deeptutor/practice-grade", 32_768, 95)
        }
        LearningDeeptutorQuestionView => {
            post("/api/v1/learning/deeptutor/question-view", 65_536, 30)
        }
        // Capture, local response and replay are bounded at 60 + 120 + 60 s.
        LearningDeeptutorQuestionTurn => {
            post("/api/v1/learning/deeptutor/question-turn", 65_536, 300)
        }
        LearningDeeptutorQuestionTurnStatus => post(
            "/api/v1/learning/deeptutor/question-turn/status",
            65_536,
            30,
        ),
        LearningDeeptutorQuestionTurnCancel => post(
            "/api/v1/learning/deeptutor/question-turn/cancel",
            65_536,
            30,
        ),
        LearningDeeptutorQuestionAccept => post(
            "/api/v1/learning/deeptutor/question-candidates/accept",
            65_536,
            30,
        ),
        LearningDeeptutorTeachingFeedback => {
            post("/api/v1/learning/deeptutor/teaching-feedback", 131_072, 95)
        }
        _ => return None,
    })
}

pub(super) fn route(request: &Request) -> Result<(&'static str, String, Option<Value>), String> {
    let provider = endpoint(&request.operation).ok_or("CORE_COMMAND_INVALID")?;
    let body = request
        .payload
        .as_object()
        .filter(|fields| fields.len() == 1)
        .and_then(|fields| fields.get("body"))
        .filter(|value| value.is_object())
        .ok_or("CORE_COMMAND_PROVIDER_PAYLOAD_INVALID")?;
    Ok(("POST", provider.path.into(), Some(body.clone())))
}

#[cfg(test)]
mod tests {
    use super::super::{
        execute, request_byte_limit, response_byte_limit, route as host_route, transport_timeout,
    };
    use super::*;
    use serde_json::json;

    // Independent wire expectations, including reads and cancellation. The
    // common 30-second timeout must not inherit a generation timeout.
    const EXPECTED: [(&str, &str, usize, u64); 14] = [
        (
            "course_openmaic_scene_create",
            "courses/openmaic/scenes",
            256,
            60,
        ),
        (
            "course_openmaic_outline_generate",
            "courses/openmaic/outlines/generate",
            256,
            210,
        ),
        (
            "course_openmaic_interactive_outline_generate",
            "courses/openmaic/outlines/generate-interactive",
            256,
            210,
        ),
        (
            "course_openmaic_scene_generate",
            "courses/openmaic/scenes/generate",
            256,
            450,
        ),
        (
            "course_openmaic_package_projection",
            "courses/openmaic/package-projection",
            64,
            30,
        ),
        (
            "course_openmaic_pptx_visual_import",
            "courses/openmaic/pptx-visual-import",
            1,
            110,
        ),
        (
            "learning_deeptutor_practice_import",
            "learning/deeptutor/practice-import",
            64,
            95,
        ),
        (
            "learning_deeptutor_practice_grade",
            "learning/deeptutor/practice-grade",
            32,
            95,
        ),
        (
            "learning_deeptutor_question_view",
            "learning/deeptutor/question-view",
            64,
            30,
        ),
        (
            "learning_deeptutor_question_turn",
            "learning/deeptutor/question-turn",
            64,
            300,
        ),
        (
            "learning_deeptutor_question_turn_status",
            "learning/deeptutor/question-turn/status",
            64,
            30,
        ),
        (
            "learning_deeptutor_question_turn_cancel",
            "learning/deeptutor/question-turn/cancel",
            64,
            30,
        ),
        (
            "learning_deeptutor_question_accept",
            "learning/deeptutor/question-candidates/accept",
            64,
            30,
        ),
        (
            "learning_deeptutor_teaching_feedback",
            "learning/deeptutor/teaching-feedback",
            128,
            95,
        ),
    ];

    fn command(name: &str, payload: Value) -> Request {
        serde_json::from_value(json!({"operation":name,"payload":payload})).unwrap()
    }

    #[test]
    fn provider_commands_retain_their_paths_and_budgets() {
        for (name, path, kib, seconds) in EXPECTED {
            let body = json!({"example":["课件", 1]});
            let request = command(name, json!({"body":body}));
            assert_eq!(
                host_route(&request).unwrap(),
                ("POST", format!("/api/v1/{path}"), Some(body)),
                "{name}"
            );
            assert_eq!(request_byte_limit(&request.operation), kib * 1024, "{name}");
            assert_eq!(
                response_byte_limit(&request.operation),
                24 * 1024 * 1024,
                "{name}"
            );
            assert_eq!(
                transport_timeout(&request.operation),
                Duration::from_secs(seconds),
                "{name}"
            );
        }
        assert!(endpoint(&Operation::CourseRender).is_none());
        assert!(endpoint(&Operation::LearningProviderAnswerDraftWrite).is_none());
    }

    #[test]
    fn provider_commands_reject_invalid_and_oversized_payloads_before_transport() {
        for (name, _, kib, _) in EXPECTED {
            for payload in [
                json!({}),
                json!({"body":null}),
                json!({"body":[]}),
                json!({"body":{},"path":"/other"}),
            ] {
                assert_eq!(
                    host_route(&command(name, payload)).unwrap_err(),
                    "CORE_COMMAND_PROVIDER_PAYLOAD_INVALID",
                    "{name}"
                );
            }
            let size = kib * 1024 + 1;
            let padding = size - serde_json::to_vec(&json!({"v":""})).unwrap().len();
            let body = json!({"v":"x".repeat(padding)});
            assert_eq!(serde_json::to_vec(&body).unwrap().len(), size);
            let request = command(name, json!({"body":body}));
            assert!(
                matches!(execute(0, "unused", request), Err(e) if e == "CORE_COMMAND_BODY_TOO_LARGE"),
                "{name}"
            );
        }
    }
}

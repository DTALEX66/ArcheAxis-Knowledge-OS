//! Finite UI commands. Launch credentials and transport addresses stay in the host.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::Read;

// The integration test also includes this bridge by path.
#[path = "core_bridge/providers.rs"]
mod providers;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub operation: Operation,
    #[serde(default = "empty_payload", deserialize_with = "object_payload")]
    pub payload: Value,
}

fn empty_payload() -> Value {
    serde_json::json!({})
}

fn object_payload<'de, D>(deserializer: D) -> Result<Value, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = Value::deserialize(deserializer)?;
    if value.is_object() {
        Ok(value)
    } else {
        Err(serde::de::Error::custom(
            "CORE_COMMAND_PAYLOAD_OBJECT_REQUIRED",
        ))
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Operation {
    SystemVersion,
    ProjectHandoffPreview,
    ProjectHandoffSnapshot,
    MobileMaterials,
    SourceImport,
    IngestBatchRegister,
    IngestBatchesList,
    IngestBatchGet,
    IngestMemberImport,
    IngestMemberEnqueue,
    IngestMemberRelationsApply,
    SourcesList,
    SourceGet,
    SourceJobs,
    SourceJobFormatQualification,
    SourceMembers,
    SourcePages,
    SourceOriginal,
    DocumentsList,
    DocumentCreate,
    DocumentGet,
    DocumentGraph,
    CollectionQuery,
    DocumentDraft,
    DocumentVersion,
    DocumentRestore,
    DocumentChecks,
    DocumentCheckRecord,
    DocumentCheckExecute,
    JobsGet,
    JobQuality,
    AnchorsList,
    AnchorCreate,
    AnchorResolve,
    DocumentExport,
    DocumentPackageExport,
    DocumentPackageImport,
    DocumentExportSave,
    Search,
    SemanticSearch,
    KnowledgeLedgerList,
    KnowledgeGet,
    KnowledgeQualification,
    KnowledgeReview,
    CourseFromKnowledge,
    CourseGet,
    CourseList,
    CourseOpenmaicSceneCreate,
    CourseOpenmaicOutlineGenerate,
    CourseOpenmaicInteractiveOutlineGenerate,
    CourseOpenmaicSceneGenerate,
    CourseOpenmaicPackageProjection,
    CourseOpenmaicPptxVisualImport,
    TeachingList,
    TeachingGet,
    TeachingCreate,
    TeachingWithdraw,
    TeachingExport,
    TeachingImportPreview,
    TeachingImport,
    CourseRender,
    CourseLessonSnapshotSave,
    CourseLessonSnapshotRead,
    LearningItems,
    LearningState,
    LearningHistory,
    LearningReview,
    LearningDeeptutorPracticeImport,
    LearningDeeptutorPracticeGrade,
    LearningDeeptutorQuestionView,
    LearningDeeptutorQuestionTurn,
    LearningDeeptutorQuestionTurnStatus,
    LearningDeeptutorQuestionTurnCancel,
    LearningDeeptutorQuestionAccept,
    LearningDeeptutorTeachingFeedback,
    LearningProviderActivityCreate,
    LearningProviderActivityGet,
    LearningProviderAttemptStart,
    LearningProviderAttemptSubmit,
    LearningProviderAttemptCancel,
    LearningProviderAnswerDraftRead,
    LearningProviderAnswerDraftWrite,
    CapabilitiesList,
    CapabilitySetEnabled,
    CapabilityTemplateChange,
    CapabilityTemplateRead,
    JobEnqueue,
    JobExecute,
    JobExecutionStatus,
    JobExecutionCancel,
    JobOutput,
    AssessmentCreate,
    AssessmentGet,
    LearningReference,
    MachineAnswer,
    MaterialQuestion,
    MaterialQuestionSubmit,
    MaterialContextPrepare,
    MaterialQuestionCancel,
    MaterialQuestionStatus,
    PublicResearchSearch,
    PublicResearchRead,
    PublicResearchList,
    PublicResearchCancel,
    PublicResearchMaterialize,
    // B01 R3: the only two egress grant commands the desktop host may issue; both map
    // to the existing human-only Core routes and accept only their strict body fields.
    PublicResearchEgressGrant,
    PublicResearchEgressRevoke,
    // R4 P19: two fixed same-origin read-only model-provider commands. The list command is a
    // GET with an empty payload; the resolve command accepts only the strict ResolveRequest
    // body whitelist (purpose/lane/model/fallback_mode/fallback) checked in `route` before any
    // HTTP client exists. Neither command invokes a model, SDK or worker.
    ModelProvidersList,
    ModelProviderResolve,
    OperationReadiness,
    CharacterMemoryGet,
    CharacterMemoryApply,
    CharacterMemoryContext,
    CharacterMemoryExport,
    ConfigurationPlansRead,
    ModelConfigurationGet,
    ModelConfigurationPut,
    ModelConfigurationResolve,
    ModelConfigurationProbe,
    ModelConfigurationProbeCancel,
    ConversationSessionCreate,
    ConversationHistory,
    ConversationRequest,
    ConversationCancel,
    ConversationStatus,
    MachineConfiguration,
    MachineInventory,
    MachineCorrection,
    MachineRetest,
    MachineTaskGet,
    MachineTasksList,
    MachineContextsList,
    AiAssetsList,
    AiAssetPacket,
    MachineRubricsList,
    MachineRubricCreate,
    MachineEvaluationsList,
    MachineEvaluationCreate,
    MachineAnswerSnapshot,
    // B04 unseen-task blind benchmark: finite read-only records plus human-only
    // case freeze and trial planning. No result-writing command exists in this slice.
    BenchmarkCasesList,
    BenchmarkCaseGet,
    BenchmarkCaseCreate,
    BenchmarkTrialsList,
    BenchmarkTrialGet,
    BenchmarkTrialPlan,
    SourceJobTransform,
    KnowledgeFromTransform,
    KnowledgeFromResearchTransform,
    WorkspaceBackup,
    WorkspaceBackups,
    LayoutRead,
    LayoutWrite,
    LayoutRecover,
    PersonalResourcesQuery,
    PersonalResourcesPreview,
    PersonalResourcesOrganize,
    UiStateRead,
    ReadingPlaceRead,
    ReadingPlaceWrite,
    MaterialReviewRead,
    MaterialReviewRecord,
    OperationFailureLogRead,
    OperationFailureLogAppend,
    OperationFailureLogClear,
    UiStateWrite,
    UiStateClearSaved,
    UiStateClearJob,
    UiStateClearMachine,
    UiStateMachineStatus,
    UiStateCancelMachine,
    UiStateRecover,
    // Constructed only by version 2 host commands; strict v1 JSON cannot select it.
    #[serde(skip)]
    WorkspaceRestorePreview,
}

#[derive(Serialize)]
pub struct Reply {
    pub status: u16,
    pub body: Value,
}

fn id(payload: &Value, key: &str) -> Result<String, String> {
    let value = payload
        .get(key)
        .and_then(Value::as_str)
        .ok_or("CORE_COMMAND_ID_REQUIRED")?;
    // Core-generated archive jobs contain a file suffix and may be longer than
    // source IDs. Match Core's bounded ASCII job vocabulary only for job_id.
    let job_id = key == "job_id";
    if value.is_empty()
        || value.len() > if job_id { 200 } else { 128 }
        || matches!(value, "." | "..")
        || !value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_' || (job_id && c == b'.'))
    {
        return Err("CORE_COMMAND_ID_INVALID".into());
    }
    Ok(value.to_owned())
}

fn execution_request_id(payload: &Value) -> Result<String, String> {
    if payload.get("request_id").is_some() {
        id(payload, "request_id")
    } else {
        id(payload, "job_id")
    }
}

fn teaching_id(payload: &Value, key: &str) -> Result<String, String> {
    let value = payload
        .get(key)
        .and_then(Value::as_str)
        .ok_or("CORE_COMMAND_ID_REQUIRED")?;
    if value.is_empty()
        || value.len() > 128
        || matches!(value, "." | "..")
        || !value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.'))
    {
        return Err("CORE_COMMAND_ID_INVALID".into());
    }
    Ok(value.to_owned())
}

// Document references and graph cursors use the Core reference vocabulary.
// This does not relax unrelated legacy route identifiers.
fn reference_id(payload: &Value, key: &str) -> Result<String, String> {
    let value = payload
        .get(key)
        .and_then(Value::as_str)
        .ok_or("CORE_COMMAND_ID_REQUIRED")?;
    if value.is_empty()
        || value.len() > 256
        || matches!(value, "." | "..")
        || !value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.'))
    {
        return Err("CORE_COMMAND_ID_INVALID".into());
    }
    Ok(value.to_owned())
}

// B04 benchmark identifiers use Core's frozen snapshot token vocabulary:
// ASCII alphanumeric plus '_', '-', '.', up to 128 characters.
fn benchmark_id(payload: &Value, key: &str) -> Result<String, String> {
    let value = payload
        .get(key)
        .and_then(Value::as_str)
        .ok_or("CORE_COMMAND_ID_REQUIRED")?;
    if value.is_empty()
        || value.len() > 128
        || matches!(value, "." | "..")
        || !value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_' | b'.'))
    {
        return Err("CORE_COMMAND_ID_INVALID".into());
    }
    Ok(value.to_owned())
}

fn learning_item_key(payload: &Value) -> Result<String, String> {
    let value = payload
        .get("item_key")
        .and_then(Value::as_str)
        .ok_or("CORE_COMMAND_ID_REQUIRED")?;
    // Only Core's exact course/artifact vocabulary needs colons and 159 bytes.
    // Other identifiers keep the original bounded path-segment contract.
    if let Some(rest) = value.strip_prefix("course:course-") {
        if let Some((course, lesson)) = rest.split_once(":artifact:lesson-") {
            let digest = |part: &str| {
                part.len() == 64
                    && part
                        .bytes()
                        .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
            };
            if digest(course) && digest(lesson) {
                return Ok(value.to_owned());
            }
        }
        return Err("CORE_COMMAND_ID_INVALID".into());
    }
    id(payload, "item_key")
}

const PUBLIC_RESEARCH_EGRESS_DESTINATION: &str = "public_research";
const PUBLIC_RESEARCH_EGRESS_TTL_MAX_SECONDS: u64 = 3600;
const PUBLIC_RESEARCH_PAYLOAD_INVALID: &str = "CORE_COMMAND_PUBLIC_RESEARCH_PAYLOAD_INVALID";
const PUBLIC_RESEARCH_EGRESS_INVALID: &str = "CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_INVALID";
const PUBLIC_RESEARCH_EGRESS_REQUIRED: &str = "CORE_COMMAND_PUBLIC_RESEARCH_EGRESS_REQUIRED";

fn public_research_hex32(value: &str) -> bool {
    value.len() == 32
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn public_research_purpose(value: &str) -> bool {
    // Mirrors valid_purpose in crates/archeaxis-domain/src/public_research.rs. There is no
    // enumerated purpose list in Core; the bound is nonblank/trimmed/128 bytes/no controls.
    !value.trim().is_empty()
        && value.len() <= 128
        && value == value.trim()
        && !value.chars().any(char::is_control)
}

fn public_research_egress_id(value: &str) -> bool {
    value
        .strip_prefix("eg_")
        .is_some_and(|hex| hex.len() == 32 && public_research_hex32(hex))
}

fn public_research_query(value: &str) -> bool {
    !value.trim().is_empty()
        && value.len() <= 4000
        && value.chars().count() <= 1000
        && !value.chars().any(char::is_control)
}

fn public_research_families(value: &Value) -> bool {
    let Some(items) = value.as_array() else {
        return false;
    };
    if items.is_empty() || items.len() > 3 {
        return false;
    }
    let mut seen: Vec<&str> = Vec::new();
    items.iter().all(|item| {
        let Some(family) = item.as_str() else {
            return false;
        };
        let allowed = matches!(family, "encyclopedia" | "community" | "research");
        let fresh = !seen.contains(&family);
        seen.push(family);
        allowed && fresh
    })
}

/// Public research commands carry exactly one strict `body` object. Any outer url/endpoint/
/// headers/extra key is a transport override and is refused before an HTTP request exists.
fn public_research_body(payload: &Value) -> Result<&serde_json::Map<String, Value>, String> {
    let fields = payload.as_object().ok_or(PUBLIC_RESEARCH_PAYLOAD_INVALID)?;
    if fields.len() != 1 || !fields.contains_key("body") {
        return Err(PUBLIC_RESEARCH_PAYLOAD_INVALID.into());
    }
    fields["body"]
        .as_object()
        .ok_or_else(|| PUBLIC_RESEARCH_PAYLOAD_INVALID.to_owned())
}

/// The plan fields shared by grant creation and search, bounded exactly like Core's Request.
/// `allow` is the full field whitelist; `required` is the subset that must be present.
fn validate_public_research_plan(
    body: &serde_json::Map<String, Value>,
    allow: &[&str],
    required: &[&str],
) -> Result<(), String> {
    if body.keys().any(|key| !allow.contains(&key.as_str()))
        || required.iter().any(|key| !body.contains_key(*key))
        || !body
            .get("workspace_id")
            .and_then(Value::as_str)
            .is_some_and(public_research_hex32)
        || !body
            .get("restore_epoch")
            .and_then(Value::as_str)
            .is_some_and(|value| value == "initial" || public_research_hex32(value))
        || !body
            .get("query")
            .and_then(Value::as_str)
            .is_some_and(public_research_query)
        || !body.get("families").is_some_and(public_research_families)
        || !body
            .get("limit")
            .and_then(Value::as_u64)
            .is_some_and(|value| (1..=3).contains(&value))
        || body
            .get("community_site")
            .is_some_and(|value| !matches!(value.as_str(), Some("academia" | "stats")))
    {
        return Err(PUBLIC_RESEARCH_PAYLOAD_INVALID.into());
    }
    Ok(())
}

fn public_research_egress_grant_body(payload: &Value) -> Result<Value, String> {
    let body = public_research_body(payload)?;
    validate_public_research_plan(
        body,
        &[
            "workspace_id",
            "restore_epoch",
            "query",
            "families",
            "limit",
            "community_site",
            "purpose",
            "destination",
            "ttl_seconds",
        ],
        &[
            "workspace_id",
            "restore_epoch",
            "query",
            "families",
            "limit",
            "purpose",
            "destination",
            "ttl_seconds",
        ],
    )?;
    let purpose = body
        .get("purpose")
        .and_then(Value::as_str)
        .ok_or(PUBLIC_RESEARCH_PAYLOAD_INVALID)?;
    if !public_research_purpose(purpose)
        || body.get("destination").and_then(Value::as_str)
            != Some(PUBLIC_RESEARCH_EGRESS_DESTINATION)
        || !body
            .get("ttl_seconds")
            .and_then(Value::as_u64)
            .is_some_and(|value| (1..=PUBLIC_RESEARCH_EGRESS_TTL_MAX_SECONDS).contains(&value))
    {
        return Err(PUBLIC_RESEARCH_PAYLOAD_INVALID.into());
    }
    Ok(Value::Object(body.clone()))
}

fn public_research_egress_revoke_body(payload: &Value) -> Result<Value, String> {
    let body = public_research_body(payload)?;
    if body.len() != 1
        || !body
            .get("grant_id")
            .and_then(Value::as_str)
            .is_some_and(public_research_egress_id)
    {
        return Err(PUBLIC_RESEARCH_PAYLOAD_INVALID.into());
    }
    Ok(Value::Object(body.clone()))
}

/// Search preflight: a new public query must name both its purpose and a well-formed one-time
/// egress grant. Missing values are `..._EGRESS_REQUIRED`; malformed values are
/// `..._EGRESS_INVALID`; any of them is refused in `route`, before execute builds a client.
fn public_research_search_body(payload: &Value) -> Result<Value, String> {
    let body = public_research_body(payload)?;
    let purpose = body.get("purpose").filter(|value| !value.is_null());
    let grant = body.get("egress_grant").filter(|value| !value.is_null());
    let (Some(purpose), Some(grant)) = (purpose, grant) else {
        return Err(PUBLIC_RESEARCH_EGRESS_REQUIRED.into());
    };
    let purpose = purpose.as_str().ok_or(PUBLIC_RESEARCH_EGRESS_INVALID)?;
    let grant = grant.as_str().ok_or(PUBLIC_RESEARCH_EGRESS_INVALID)?;
    if purpose.trim().is_empty() || grant.is_empty() {
        return Err(PUBLIC_RESEARCH_EGRESS_REQUIRED.into());
    }
    if !public_research_purpose(purpose) || !public_research_egress_id(grant) {
        return Err(PUBLIC_RESEARCH_EGRESS_INVALID.into());
    }
    validate_public_research_plan(
        body,
        &[
            "request_id",
            "workspace_id",
            "restore_epoch",
            "query",
            "families",
            "limit",
            "community_site",
            "purpose",
            "egress_grant",
        ],
        &[
            "request_id",
            "workspace_id",
            "restore_epoch",
            "query",
            "families",
            "limit",
            "purpose",
            "egress_grant",
        ],
    )?;
    let request_id = body
        .get("request_id")
        .and_then(Value::as_str)
        .ok_or(PUBLIC_RESEARCH_PAYLOAD_INVALID)?;
    if request_id.is_empty()
        || request_id.len() > 128
        || !request_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
    {
        return Err(PUBLIC_RESEARCH_PAYLOAD_INVALID.into());
    }
    Ok(Value::Object(body.clone()))
}

const MODEL_PROVIDER_PAYLOAD_INVALID: &str = "CORE_COMMAND_MODEL_PROVIDER_PAYLOAD_INVALID";

/// Mirrors `ModelId` in `packages/contracts/v1/model-provider.schema.json` and
/// `model_provider::model_id_is_valid` in the domain: provider token, slash, model token,
/// at most 160 characters. Kept local so the bridge does not depend on the domain crate.
fn model_provider_model_id(value: &str) -> bool {
    if value.chars().count() > 160 || !value.is_ascii() {
        return false;
    }
    let Some((provider, model)) = value.split_once('/') else {
        return false;
    };
    let provider = provider.as_bytes();
    let model = model.as_bytes();
    if provider.is_empty() || model.is_empty() {
        return false;
    }
    (provider[0].is_ascii_lowercase() || provider[0].is_ascii_digit())
        && provider[1..]
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
        && model[0].is_ascii_alphanumeric()
        && model[1..]
            .iter()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

/// R4 P19 strict whitelist for `model_provider_resolve`. Exactly one outer `body` object; any
/// outer url/endpoint/headers/extra key is refused. The inner keys are only
/// purpose/lane/model/fallback_mode/fallback with the same types, enums, ModelId pattern/length
/// and fallback maxItems=8 as the HTTP `ResolveRequest` schema. Runs in `route`, before execute
/// builds any HTTP client or opens a socket.
fn model_provider_resolve_body(payload: &Value) -> Result<Value, String> {
    let fields = payload.as_object().ok_or(MODEL_PROVIDER_PAYLOAD_INVALID)?;
    if fields.len() != 1 || !fields.contains_key("body") {
        return Err(MODEL_PROVIDER_PAYLOAD_INVALID.into());
    }
    let body = fields["body"]
        .as_object()
        .ok_or(MODEL_PROVIDER_PAYLOAD_INVALID)?;
    if body.keys().any(|key| {
        !matches!(
            key.as_str(),
            "purpose" | "lane" | "model" | "fallback_mode" | "fallback"
        )
    }) {
        return Err(MODEL_PROVIDER_PAYLOAD_INVALID.into());
    }
    let purpose = body
        .get("purpose")
        .and_then(Value::as_str)
        .ok_or(MODEL_PROVIDER_PAYLOAD_INVALID)?;
    let lane = body
        .get("lane")
        .and_then(Value::as_str)
        .ok_or(MODEL_PROVIDER_PAYLOAD_INVALID)?;
    if !matches!(
        purpose,
        "answer" | "retest" | "material" | "document_check" | "embedding" | "companion" | "speech"
    ) || !matches!(lane, "fast" | "deep")
    {
        return Err(MODEL_PROVIDER_PAYLOAD_INVALID.into());
    }
    if let Some(model) = body.get("model") {
        if !model.is_null() && !model.as_str().is_some_and(model_provider_model_id) {
            return Err(MODEL_PROVIDER_PAYLOAD_INVALID.into());
        }
    }
    if let Some(mode) = body.get("fallback_mode") {
        if !matches!(mode.as_str(), Some("none" | "explicit")) {
            return Err(MODEL_PROVIDER_PAYLOAD_INVALID.into());
        }
    }
    if let Some(fallback) = body.get("fallback") {
        let items = fallback.as_array().ok_or(MODEL_PROVIDER_PAYLOAD_INVALID)?;
        if items.len() > 8
            || !items
                .iter()
                .all(|item| item.as_str().is_some_and(model_provider_model_id))
        {
            return Err(MODEL_PROVIDER_PAYLOAD_INVALID.into());
        }
    }
    Ok(Value::Object(body.clone()))
}

// P0 is file transport only. No device addresses, paths or actor overrides.
fn mobile_material_request(body: &Value) -> bool {
    let Some(input) = body.as_object() else {
        return false;
    };
    let Some(action) = body["action"].as_str() else {
        return false;
    };
    if action == "status" {
        return input.len() == 1
            || (input.len() == 2
                && body["before"]
                    .as_u64()
                    .is_some_and(|n| (1..=9_007_199_254_740_991).contains(&n)));
    }
    let hex = |v: &Value, n| {
        v.as_str().is_some_and(|s| {
            s.len() == n
                && s.bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        })
    };
    let scope = &body["scope"];
    if !scope
        .as_object()
        .is_some_and(|s| s.len() == 3 && s.contains_key("generation"))
        || !hex(&scope["workspace_id"], 32)
        || !(scope["restore_epoch"] == "initial" || hex(&scope["restore_epoch"], 32))
        || !(scope["generation"].is_null() || hex(&scope["generation"], 32))
    {
        return false;
    }
    match action {
        "issue" | "revoke" => input.len() == 2,
        "receive" | "reconcile" => {
            input.len() == 3
                && body["wire_base64"].as_str().is_some_and(|s| {
                    let max = if action == "reconcile" {
                        5464
                    } else {
                        16 * 1024 * 1024
                    };
                    !s.is_empty()
                        && s.len() <= max
                        && s.len() % 4 == 0
                        && s.bytes()
                            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))
                })
        }
        "receipt" | "admit" => {
            input.len() == 4 && hex(&body["operation_id"], 32) && hex(&body["request_sha256"], 64)
        }
        _ => false,
    }
}

fn route(request: &Request) -> Result<(&'static str, String, Option<Value>), String> {
    use Operation::*;
    let p = &request.payload;
    let body = || {
        p.get("body")
            .cloned()
            .ok_or_else(|| "CORE_COMMAND_BODY_REQUIRED".to_owned())
    };
    Ok(match request.operation {
        SystemVersion => ("GET", "/api/v1/system/version".into(), None),
        MobileMaterials => {
            if !p.as_object().is_some_and(|v| v.len() == 1) || !mobile_material_request(&p["body"])
            {
                return Err("CORE_COMMAND_MOBILE_REQUEST_INVALID".into());
            }
            ("POST", "/api/v1/mobile/materials".into(), Some(body()?))
        }
        SemanticSearch => {
            let fields = p
                .as_object()
                .ok_or("CORE_COMMAND_SEMANTIC_PAYLOAD_INVALID")?;
            let body = fields
                .get("body")
                .and_then(Value::as_object)
                .ok_or("CORE_COMMAND_SEMANTIC_PAYLOAD_INVALID")?;
            let q = body
                .get("q")
                .and_then(Value::as_str)
                .ok_or("CORE_COMMAND_SEMANTIC_PAYLOAD_INVALID")?;
            let valid_selection = |value: &Value| {
                let Some(obj) = value.as_object() else {
                    return false;
                };
                let hex32 = |v: &Value| v.as_str().is_some_and(public_research_hex32);
                obj.len() == 4
                    && obj.get("workspace_id").is_some_and(hex32)
                    && obj
                        .get("restore_epoch")
                        .is_some_and(|v| v == "initial" || hex32(v))
                    && obj
                        .get("revision")
                        .and_then(Value::as_u64)
                        .is_some_and(|n| (1..=9007199254740991).contains(&n))
                    && obj
                        .get("lane")
                        .and_then(Value::as_str)
                        .is_some_and(|v| matches!(v, "fast" | "deep"))
            };
            if fields.len() != 1
                || body.len()
                    != 1 + usize::from(body.contains_key("reranker"))
                        + usize::from(body.contains_key("model_selection"))
                || body.contains_key("reranker") && body.contains_key("model_selection")
                || body
                    .get("model_selection")
                    .is_some_and(|value| !valid_selection(value))
                || body
                    .get("reranker")
                    .is_some_and(|value| value != "local-classifier")
                || q.trim().is_empty()
                || q.chars().count() > 2048
            {
                return Err("CORE_COMMAND_SEMANTIC_PAYLOAD_INVALID".into());
            }
            (
                "POST",
                "/api/v1/search/semantic".into(),
                Some(Value::Object(body.clone())),
            )
        }
        ProjectHandoffPreview | ProjectHandoffSnapshot => {
            // 仅已有human会话的本地metadata预览；无URL、凭据或任意命令入口。
            if p.as_object().is_none_or(|fields| fields.len() != 1)
                || !p.get("body").is_some_and(Value::is_object)
            {
                return Err("CORE_COMMAND_PREVIEW_PAYLOAD_INVALID".into());
            }
            (
                "POST",
                if matches!(request.operation, ProjectHandoffSnapshot) {
                    "/api/v1/project-handoff/snapshot".into()
                } else {
                    "/api/v1/project-handoff/preview".into()
                },
                Some(body()?),
            )
        }
        WorkspaceRestorePreview => (
            "POST",
            "/api/v2/workspace/restore/preview".into(),
            Some(body()?),
        ),
        SourceImport => ("POST", "/api/v1/imports".into(), Some(body()?)),
        IngestMemberRelationsApply => {
            if p.as_object().is_none_or(|fields| {
                fields
                    .keys()
                    .any(|key| !["batch_id", "ordinal", "body"].contains(&key.as_str()))
            }) || !p.get("body").is_some_and(Value::is_object)
            {
                return Err("CORE_COMMAND_RELATION_PAYLOAD_INVALID".into());
            }
            let ordinal = p
                .get("ordinal")
                .and_then(Value::as_u64)
                .filter(|v| *v < 10000)
                .ok_or("CORE_COMMAND_MEMBER_ORDINAL_INVALID")?;
            (
                "POST",
                format!(
                    "/api/v1/ingest-batches/{}/members/{ordinal}/relations",
                    id(p, "batch_id")?
                ),
                Some(body()?),
            )
        }
        IngestBatchRegister | IngestMemberImport | IngestMemberEnqueue => {
            let register = matches!(request.operation, IngestBatchRegister);
            let keys = if register {
                vec!["body"]
            } else {
                vec!["batch_id", "body"]
            };
            if p.as_object()
                .is_none_or(|fields| fields.keys().any(|key| !keys.contains(&key.as_str())))
                || !p.get("body").is_some_and(Value::is_object)
            {
                return Err("CORE_COMMAND_BATCH_PAYLOAD_INVALID".into());
            }
            let path = if register {
                "/api/v1/ingest-batches".into()
            } else {
                format!(
                    "/api/v1/ingest-batches/{}/{}",
                    id(p, "batch_id")?,
                    if matches!(request.operation, IngestMemberImport) {
                        "imports"
                    } else {
                        "jobs"
                    }
                )
            };
            ("POST", path, Some(body()?))
        }
        IngestBatchesList | IngestBatchGet => {
            let listing = matches!(request.operation, IngestBatchesList);
            let keys = if listing {
                vec!["cursor", "limit"]
            } else {
                vec!["batch_id", "after_ordinal", "limit"]
            };
            if p.as_object()
                .is_none_or(|fields| fields.keys().any(|key| !keys.contains(&key.as_str())))
            {
                return Err("CORE_COMMAND_BATCH_PAYLOAD_INVALID".into());
            }
            let limit = p
                .get("limit")
                .map(|v| {
                    v.as_u64()
                        .filter(|n| (1..=200).contains(n))
                        .ok_or_else(|| "CORE_COMMAND_BATCH_LIMIT_INVALID".to_owned())
                })
                .transpose()?
                .unwrap_or(200);
            let mut path = if listing {
                "/api/v1/ingest-batches".into()
            } else {
                format!("/api/v1/ingest-batches/{}", id(p, "batch_id")?)
            };
            path.push_str(&format!("?limit={limit}"));
            if listing && p.get("cursor").is_some() {
                path.push_str(&format!("&cursor={}", id(p, "cursor")?));
            }
            if !listing {
                if let Some(value) = p.get("after_ordinal") {
                    let after = value
                        .as_u64()
                        .filter(|n| *n < 10000)
                        .ok_or("CORE_COMMAND_BATCH_CURSOR_INVALID")?;
                    path.push_str(&format!("&after_ordinal={after}"));
                }
            }
            ("GET", path, None)
        }
        SourcesList => ("GET", "/api/v1/sources".into(), None),
        SourceGet => (
            "GET",
            format!("/api/v1/sources/{}", id(p, "source_id")?),
            None,
        ),
        SourceJobs => (
            "GET",
            format!("/api/v1/sources/{}/jobs", id(p, "source_id")?),
            None,
        ),
        SourceJobFormatQualification => (
            "GET",
            format!(
                "/api/v1/sources/{}/jobs/{}/format-qualification",
                id(p, "source_id")?,
                id(p, "job_id")?
            ),
            None,
        ),
        SourceMembers => (
            "GET",
            format!("/api/v1/sources/{}/members", id(p, "source_id")?),
            None,
        ),
        SourcePages => (
            "GET",
            format!("/api/v1/sources/{}/pages", id(p, "source_id")?),
            None,
        ),
        SourceOriginal => (
            "GET",
            format!("/api/v1/sources/{}/original", id(p, "source_id")?),
            None,
        ),
        DocumentsList | KnowledgeLedgerList => {
            let ledger = matches!(request.operation, KnowledgeLedgerList);
            if ledger
                && p.as_object()
                    .is_some_and(|fields| fields.keys().any(|key| key != "cursor"))
            {
                return Err("CORE_COMMAND_LEDGER_PAYLOAD_INVALID".into());
            }
            let base = if ledger {
                "/api/v1/knowledge-items"
            } else {
                "/api/v1/documents"
            };
            let mut path = if let Some(cursor) = p.get("cursor") {
                let cursor = cursor.as_str().ok_or("cursor must be a string")?;
                if cursor.is_empty()
                    || cursor.len() > 1024
                    || !cursor
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
                {
                    return Err(if ledger {
                        "invalid knowledge cursor".into()
                    } else {
                        "invalid document cursor".into()
                    });
                }
                format!("{base}?cursor={cursor}")
            } else {
                base.into()
            };
            if let Some(value) = p.get("include_research") {
                if value
                    .as_bool()
                    .ok_or("CORE_COMMAND_RESEARCH_FLAG_INVALID")?
                {
                    path.push(if p.get("cursor").is_some() { '&' } else { '?' });
                    path.push_str("include_research=true");
                }
            }
            ("GET", path, None)
        }
        DocumentCreate => ("POST", "/api/v1/documents".into(), Some(body()?)),
        DocumentChecks => {
            let base = format!("/api/v1/documents/{}/checks", id(p, "document_id")?);
            let mut query = Vec::new();
            if let Some(value) = p.get("version") {
                let version = value
                    .as_u64()
                    .filter(|v| *v > 0)
                    .ok_or("CORE_COMMAND_VERSION_INVALID")?;
                query.push(format!("version={version}"));
            }
            if let Some(value) = p.get("offset") {
                let offset = value
                    .as_u64()
                    .filter(|v| *v <= i64::MAX as u64)
                    .ok_or("CORE_COMMAND_OFFSET_INVALID")?;
                query.push(format!("offset={offset}"));
            }
            let path = if query.is_empty() {
                base
            } else {
                format!("{base}?{}", query.join("&"))
            };
            ("GET", path, None)
        }
        DocumentCheckRecord => (
            "POST",
            format!("/api/v1/documents/{}/checks", id(p, "document_id")?),
            Some(body()?),
        ),
        DocumentCheckExecute => (
            "POST",
            format!("/api/v1/documents/{}/checks/execute", id(p, "document_id")?),
            Some(body()?),
        ),
        DocumentGet => (
            "GET",
            format!("/api/v1/documents/{}", id(p, "document_id")?),
            None,
        ),
        DocumentGraph => {
            let mut query = Vec::new();
            if let Some(value) = p.get("version") {
                let version = value
                    .as_u64()
                    .filter(|v| *v > 0 && *v <= i64::MAX as u64)
                    .ok_or("CORE_COMMAND_VERSION_INVALID")?;
                query.push(format!("version={version}"));
            }
            if p.get("cursor").is_some() {
                query.push(format!("cursor={}", reference_id(p, "cursor")?));
            }
            if let Some(value) = p.get("provenance") {
                let provenance = value.as_bool().ok_or("CORE_COMMAND_PROVENANCE_INVALID")?;
                if provenance {
                    query.push("provenance=true".into());
                }
            }
            (
                "GET",
                format!(
                    "/api/v1/documents/{}/relations{}",
                    reference_id(p, "document_id")?,
                    if query.is_empty() {
                        String::new()
                    } else {
                        format!("?{}", query.join("&"))
                    }
                ),
                None,
            )
        }
        CollectionQuery => {
            let mut query = vec![format!("view_id={}", teaching_id(p, "view_id")?)];
            if let Some(value) = p.get("version") {
                let version = value
                    .as_u64()
                    .filter(|v| *v > 0 && *v <= i64::MAX as u64)
                    .ok_or("CORE_COMMAND_VERSION_INVALID")?;
                query.push(format!("version={version}"));
            }
            for (key, min, max) in [("offset", 0, 500), ("limit", 1, 100)] {
                if let Some(value) = p.get(key) {
                    let value = value
                        .as_u64()
                        .filter(|v| *v >= min && *v <= max)
                        .ok_or("CORE_COLLECTION_PAGE_INVALID")?;
                    query.push(format!("{key}={value}"));
                }
            }
            (
                "GET",
                format!(
                    "/api/v1/documents/{}/collection?{}",
                    reference_id(p, "document_id")?,
                    query.join("&")
                ),
                None,
            )
        }
        DocumentDraft => (
            "PUT",
            format!("/api/v1/documents/{}/draft", id(p, "document_id")?),
            Some(body()?),
        ),
        DocumentRestore => (
            "POST",
            format!("/api/v1/documents/{}/restore", id(p, "document_id")?),
            Some(body()?),
        ),
        DocumentVersion => {
            let version = p
                .get("version")
                .and_then(Value::as_u64)
                .filter(|v| *v > 0)
                .ok_or("CORE_COMMAND_VERSION_INVALID")?;
            (
                "GET",
                format!(
                    "/api/v1/documents/{}/versions/{version}",
                    id(p, "document_id")?
                ),
                None,
            )
        }
        DocumentPackageExport => {
            let mut path = format!("/api/v1/documents/{}/package", id(p, "document_id")?);
            if let Some(value) = p.get("version") {
                let version = value
                    .as_i64()
                    .filter(|version| *version > 0)
                    .ok_or("CORE_COMMAND_VERSION_INVALID")?;
                path.push_str(&format!("?version={version}"));
            }
            ("GET", path, None)
        }
        DocumentPackageImport => (
            "POST",
            "/api/v1/document-packages/import".into(),
            Some(p.clone()),
        ),
        DocumentExport | DocumentExportSave => {
            if matches!(request.operation, DocumentExportSave) {
                validate_export_binding(p)?;
            }
            let format = p
                .get("format")
                .and_then(Value::as_str)
                .filter(|v| matches!(*v, "markdown" | "obsidian" | "canvas"))
                .ok_or("CORE_EXPORT_FORMAT_INVALID")?;
            let bound_files = if matches!(format, "canvas" | "markdown")
                && matches!(request.operation, DocumentExportSave)
            {
                "&include_bound_files=true"
            } else {
                ""
            };
            (
                "GET",
                format!(
                    "/api/v1/documents/{}/export?format={format}{bound_files}",
                    id(p, "document_id")?
                ),
                None,
            )
        }
        JobsGet => ("GET", format!("/api/v1/jobs/{}", id(p, "job_id")?), None),
        JobQuality => (
            "GET",
            format!("/api/v1/jobs/{}/quality", id(p, "job_id")?),
            None,
        ),
        AnchorsList => (
            "GET",
            format!("/api/v1/sources/{}/anchors", id(p, "source_id")?),
            None,
        ),
        AnchorCreate => (
            "POST",
            format!("/api/v1/sources/{}/anchors", id(p, "source_id")?),
            Some(body()?),
        ),
        AnchorResolve => (
            "GET",
            format!(
                "/api/v1/sources/{}/anchors/{}/resolve",
                id(p, "source_id")?,
                id(p, "anchor_id")?
            ),
            None,
        ),
        Search => {
            let q = p
                .get("q")
                .and_then(Value::as_str)
                .filter(|q| !q.trim().is_empty() && q.len() <= 1024)
                .ok_or("CORE_SEARCH_INVALID")?;
            let query = url::form_urlencoded::Serializer::new(String::new())
                .append_pair("q", q)
                .append_pair(
                    "active_only",
                    if p.get("active_only")
                        .and_then(Value::as_bool)
                        .unwrap_or(false)
                    {
                        "true"
                    } else {
                        "false"
                    },
                )
                .finish();
            ("GET", format!("/api/v1/search?{query}"), None)
        }
        KnowledgeGet => (
            "GET",
            format!("/api/v1/knowledge-items/{}/v3", id(p, "id")?),
            None,
        ),
        KnowledgeQualification => (
            "GET",
            format!("/api/v1/knowledge-items/{}/qualification", id(p, "id")?),
            None,
        ),
        KnowledgeReview => (
            "POST",
            format!("/api/v1/knowledge/{}/review/versioned", id(p, "id")?),
            Some(body()?),
        ),
        CourseFromKnowledge => (
            "POST",
            "/api/v1/courses/from-knowledge".into(),
            Some(body()?),
        ),
        CourseList => {
            let suffix = if p.get("cursor").is_some() {
                format!("?cursor={}", id(p, "cursor")?)
            } else {
                String::new()
            };
            ("GET", format!("/api/v1/courses{suffix}"), None)
        }
        TeachingList => {
            let suffix = if p.get("cursor").is_some() {
                format!("?cursor={}", teaching_id(p, "cursor")?)
            } else {
                String::new()
            };
            ("GET", format!("/api/v2/teaching/records{suffix}"), None)
        }
        TeachingGet => (
            "GET",
            format!("/api/v2/teaching/records/{}", teaching_id(p, "record_id")?),
            None,
        ),
        TeachingExport => (
            "GET",
            format!(
                "/api/v2/teaching/records/{}/export",
                teaching_id(p, "record_id")?
            ),
            None,
        ),
        TeachingCreate => ("POST", "/api/v2/teaching/records".into(), Some(body()?)),
        TeachingWithdraw => ("POST", "/api/v2/teaching/withdrawals".into(), Some(body()?)),
        TeachingImportPreview => (
            "POST",
            "/api/v2/teaching/imports/preview".into(),
            Some(body()?),
        ),
        TeachingImport => ("POST", "/api/v2/teaching/imports".into(), Some(body()?)),
        CourseGet => (
            "GET",
            format!("/api/v1/courses/{}", id(p, "course_id")?),
            None,
        ),
        CourseLessonSnapshotSave | CourseLessonSnapshotRead => {
            if !p.as_object().is_some_and(|v| {
                v.len() == 2 && v.contains_key("course_id") && v.contains_key("body")
            }) {
                return Err("CORE_COURSE_SNAPSHOT_INVALID".into());
            }
            let suffix = if matches!(request.operation, CourseLessonSnapshotRead) {
                "/read"
            } else {
                ""
            };
            (
                "POST",
                format!(
                    "/api/v1/courses/{}/lesson-snapshot{}",
                    id(p, "course_id")?,
                    suffix
                ),
                Some(body()?),
            )
        }
        CourseRender => (
            "POST",
            format!("/api/v1/courses/{}/render", id(p, "course_id")?),
            Some(body()?),
        ),
        CourseOpenmaicSceneCreate
        | CourseOpenmaicOutlineGenerate
        | CourseOpenmaicInteractiveOutlineGenerate
        | CourseOpenmaicSceneGenerate
        | CourseOpenmaicPackageProjection
        | CourseOpenmaicPptxVisualImport
        | LearningDeeptutorPracticeImport
        | LearningDeeptutorPracticeGrade
        | LearningDeeptutorQuestionView
        | LearningDeeptutorQuestionTurn
        | LearningDeeptutorQuestionTurnStatus
        | LearningDeeptutorQuestionTurnCancel
        | LearningDeeptutorQuestionAccept
        | LearningDeeptutorTeachingFeedback => providers::route(request)?,
        LearningItems => ("GET", "/api/v1/learning/items".into(), None),
        LearningState => (
            "GET",
            format!("/api/v1/learning/items/{}/state", learning_item_key(p)?),
            None,
        ),
        LearningHistory => (
            "GET",
            format!("/api/v1/learning/events/{}", learning_item_key(p)?),
            None,
        ),
        LearningReview => ("POST", "/api/v1/learning/reviews".into(), Some(body()?)),
        LearningProviderActivityCreate => (
            "POST",
            "/api/v1/learning/provider-activities".into(),
            Some(body()?),
        ),
        LearningProviderActivityGet => {
            let mut path = format!(
                "/api/v1/learning/provider-activities/{}",
                id(p, "activity_id")?
            );
            if p.get("after_attempt_id").is_some() {
                path.push_str(&format!("?after_attempt_id={}", id(p, "after_attempt_id")?));
            }
            ("GET", path, None)
        }
        LearningProviderAttemptStart => (
            "POST",
            format!(
                "/api/v1/learning/provider-activities/{}/attempts",
                id(p, "activity_id")?
            ),
            Some(body()?),
        ),
        LearningProviderAttemptSubmit | LearningProviderAttemptCancel => (
            "POST",
            format!(
                "/api/v1/learning/provider-activities/{}/attempts/{}/{}",
                id(p, "activity_id")?,
                id(p, "attempt_id")?,
                if matches!(request.operation, LearningProviderAttemptSubmit) {
                    "submit"
                } else {
                    "cancel"
                }
            ),
            Some(body()?),
        ),
        LearningProviderAnswerDraftRead | LearningProviderAnswerDraftWrite => {
            let path = format!(
                "/api/v1/learning/provider-activities/{}/attempts/{}/answer-draft",
                id(p, "activity_id")?,
                id(p, "attempt_id")?
            );
            if matches!(request.operation, LearningProviderAnswerDraftRead) {
                ("GET", path, None)
            } else {
                ("PUT", path, Some(body()?))
            }
        }
        ConversationSessionCreate => (
            "POST",
            "/api/v1/conversation/sessions".into(),
            Some(body()?),
        ),
        ConversationHistory => ("POST", "/api/v1/conversation/history".into(), Some(body()?)),
        ConversationRequest => (
            "POST",
            "/api/v1/conversation/requests".into(),
            Some(body()?),
        ),
        ConversationCancel => ("POST", "/api/v1/conversation/cancel".into(), Some(body()?)),
        ConversationStatus => ("POST", "/api/v1/conversation/status".into(), Some(body()?)),
        MachineAnswer => ("POST", "/api/v1/machine/answers".into(), Some(body()?)),
        MaterialQuestion => ("POST", "/api/v1/material/questions".into(), Some(body()?)),
        MaterialQuestionSubmit => (
            "POST",
            "/api/v1/material/questions/submissions".into(),
            Some(body()?),
        ),
        PublicResearchSearch => (
            "POST",
            "/api/v1/research/public/search".into(),
            Some(public_research_search_body(p)?),
        ),
        PublicResearchRead => ("POST", "/api/v1/research/public/read".into(), Some(body()?)),
        PublicResearchList => ("POST", "/api/v1/research/public/list".into(), Some(body()?)),
        PublicResearchCancel => (
            "POST",
            "/api/v1/research/public/cancel".into(),
            Some(body()?),
        ),
        PublicResearchMaterialize => (
            "POST",
            "/api/v1/research/public/materialize".into(),
            Some(body()?),
        ),
        PublicResearchEgressGrant => (
            "POST",
            "/api/v1/research/public/egress-grants".into(),
            Some(public_research_egress_grant_body(p)?),
        ),
        PublicResearchEgressRevoke => (
            "POST",
            "/api/v1/research/public/egress-grants/revoke".into(),
            Some(public_research_egress_revoke_body(p)?),
        ),
        // R4 P19: fixed same-origin, read-only model-provider commands. Neither accepts any
        // transport override; the resolve body is whitelisted before a client is created.
        ModelProvidersList => {
            if !p.as_object().is_some_and(|v| v.is_empty()) {
                return Err("CORE_COMMAND_PAYLOAD_EMPTY_REQUIRED".into());
            }
            ("GET", "/api/v1/model-providers".into(), None)
        }
        ModelProviderResolve => (
            "POST",
            "/api/v1/model-providers/resolve".into(),
            Some(model_provider_resolve_body(p)?),
        ),
        MaterialContextPrepare => ("POST", "/api/v1/material/context".into(), Some(body()?)),
        MaterialQuestionCancel => (
            "POST",
            "/api/v1/material/questions/cancel".into(),
            Some(body()?),
        ),
        MaterialQuestionStatus => (
            "POST",
            "/api/v1/material/questions/status".into(),
            Some(body()?),
        ),
        OperationReadiness => ("POST", "/api/v1/operation-readiness".into(), Some(body()?)),
        CharacterMemoryGet | CharacterMemoryContext | CharacterMemoryExport => {
            if !p.as_object().is_some_and(|v| v.is_empty()) {
                return Err("CORE_COMMAND_FIELDS_INVALID".into());
            }
            (
                "GET",
                match request.operation {
                    CharacterMemoryContext => "/api/v1/character-memory/context",
                    CharacterMemoryExport => "/api/v1/character-memory/export",
                    _ => "/api/v1/character-memory",
                }
                .into(),
                None,
            )
        }
        CharacterMemoryApply => ("POST", "/api/v1/character-memory".into(), Some(body()?)),
        ConfigurationPlansRead => {
            if !p.as_object().is_some_and(|v| v.is_empty()) {
                return Err("CORE_COMMAND_PAYLOAD_EMPTY_REQUIRED".into());
            }
            ("GET", "/api/v1/configuration-plans".into(), None)
        }
        ModelConfigurationGet => {
            if !p.as_object().is_some_and(|v| v.is_empty()) {
                return Err("CORE_COMMAND_PAYLOAD_EMPTY_REQUIRED".into());
            }
            ("GET", "/api/v1/model-configuration".into(), None)
        }
        ModelConfigurationPut => ("PUT", "/api/v1/model-configuration".into(), Some(body()?)),
        ModelConfigurationResolve => (
            "POST",
            "/api/v1/model-configuration/resolve".into(),
            Some(body()?),
        ),
        ModelConfigurationProbe | ModelConfigurationProbeCancel => {
            let input = p
                .as_object()
                .filter(|v| v.len() == 1)
                .and_then(|v| v.get("body"))
                .and_then(Value::as_object)
                .ok_or("CORE_COMMAND_MODEL_PROBE_PAYLOAD_INVALID")?;
            let token = |key: &str| {
                input.get(key).and_then(Value::as_str).is_some_and(|v| {
                    !v.is_empty()
                        && v.len() <= 128
                        && v.bytes()
                            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
                })
            };
            let hex32 = |v: &str| {
                v.len() == 32
                    && v.bytes()
                        .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
            };
            let valid = if matches!(request.operation, ModelConfigurationProbeCancel) {
                input.len() == 1 && token("request_id")
            } else {
                let kind = input.get("operation").and_then(Value::as_str);
                let feature = input.get("feature");
                let fields = [
                    "workspace_id",
                    "restore_epoch",
                    "revision",
                    "profile_id",
                    "operation",
                    "request_id",
                    "external_confirmed",
                    "usage_confirmed",
                ];
                fields.iter().all(|k| input.contains_key(*k))
                    && input
                        .keys()
                        .all(|k| fields.contains(&k.as_str()) || k == "feature")
                    && input["workspace_id"].as_str().is_some_and(hex32)
                    && input["restore_epoch"]
                        .as_str()
                        .is_some_and(|v| v == "initial" || hex32(v))
                    && input["revision"]
                        .as_u64()
                        .is_some_and(|v| (1..=9_007_199_254_740_991).contains(&v))
                    && token("request_id")
                    && token("profile_id")
                    && input["external_confirmed"].is_boolean()
                    && input["usage_confirmed"].is_boolean()
                    && match kind {
                        Some("inventory") => feature.is_none(),
                        Some("inference") => feature.is_none_or(|v| {
                            matches!(v.as_str(), Some("text" | "stream" | "structured" | "tools"))
                        }),
                        _ => false,
                    }
            };
            if !valid {
                return Err("CORE_COMMAND_MODEL_PROBE_PAYLOAD_INVALID".into());
            }
            (
                "POST",
                if matches!(request.operation, ModelConfigurationProbeCancel) {
                    "/api/v1/model-configuration/probe/cancel"
                } else {
                    "/api/v1/model-configuration/probe"
                }
                .into(),
                Some(body()?),
            )
        }
        MachineConfiguration => {
            if !request
                .payload
                .as_object()
                .is_some_and(|value| value.is_empty())
            {
                return Err("CORE_COMMAND_PAYLOAD_EMPTY_REQUIRED".into());
            }
            ("GET", "/api/v1/machine/configuration".into(), None)
        }
        MachineInventory => {
            if !request
                .payload
                .as_object()
                .is_some_and(|value| value.is_empty())
            {
                return Err("CORE_COMMAND_PAYLOAD_EMPTY_REQUIRED".into());
            }
            (
                "POST",
                "/api/v1/machine/inventory".into(),
                Some(serde_json::json!({})),
            )
        }
        MachineRubricCreate => ("POST", "/api/v1/machine/rubrics".into(), Some(body()?)),
        MachineEvaluationCreate => ("POST", "/api/v1/machine/evaluations".into(), Some(body()?)),
        MachineAnswerSnapshot => (
            "GET",
            format!("/api/v1/machine/answers/{}/snapshot", id(p, "task_id")?),
            None,
        ),
        // B04 benchmark: fixed paths, bounded identifiers, no arbitrary URL/SQL.
        // Read commands accept only their declared filters; POST commands forward
        // exactly one object body (Core still enforces the strict DTO and human actor).
        BenchmarkCasesList | BenchmarkTrialsList => {
            let listing = matches!(request.operation, BenchmarkCasesList);
            let allowed: &[&str] = if listing {
                &["cursor"]
            } else {
                &["case_id", "cursor"]
            };
            if p.as_object()
                .is_none_or(|fields| fields.keys().any(|key| !allowed.contains(&key.as_str())))
            {
                return Err("CORE_COMMAND_BENCHMARK_PAYLOAD_INVALID".into());
            }
            let mut query = Vec::new();
            if !listing && p.get("case_id").is_some_and(|value| !value.is_null()) {
                query.push(format!("case_id={}", benchmark_id(p, "case_id")?));
            }
            if p.get("cursor").is_some_and(|value| !value.is_null()) {
                query.push(format!("cursor={}", benchmark_id(p, "cursor")?));
            }
            let base = if listing {
                "/api/v1/machine/benchmark-cases"
            } else {
                "/api/v1/machine/benchmark-trials"
            };
            let path = if query.is_empty() {
                base.to_owned()
            } else {
                format!("{base}?{}", query.join("&"))
            };
            ("GET", path, None)
        }
        BenchmarkCaseGet => {
            if p.as_object()
                .is_none_or(|fields| fields.len() != 1 || !fields.contains_key("case_id"))
            {
                return Err("CORE_COMMAND_BENCHMARK_PAYLOAD_INVALID".into());
            }
            (
                "GET",
                format!(
                    "/api/v1/machine/benchmark-cases/{}",
                    benchmark_id(p, "case_id")?
                ),
                None,
            )
        }
        BenchmarkTrialGet => {
            if p.as_object()
                .is_none_or(|fields| fields.len() != 1 || !fields.contains_key("trial_id"))
            {
                return Err("CORE_COMMAND_BENCHMARK_PAYLOAD_INVALID".into());
            }
            (
                "GET",
                format!(
                    "/api/v1/machine/benchmark-trials/{}",
                    benchmark_id(p, "trial_id")?
                ),
                None,
            )
        }
        BenchmarkCaseCreate | BenchmarkTrialPlan => {
            if p.as_object()
                .is_none_or(|fields| fields.len() != 1 || !fields.contains_key("body"))
                || !p.get("body").is_some_and(Value::is_object)
            {
                return Err("CORE_COMMAND_BENCHMARK_PAYLOAD_INVALID".into());
            }
            let path = if matches!(request.operation, BenchmarkCaseCreate) {
                "/api/v1/machine/benchmark-cases"
            } else {
                "/api/v1/machine/benchmark-trials"
            };
            ("POST", path.into(), Some(body()?))
        }
        AiAssetsList => {
            let mut path = "/api/v1/ai/assets".to_owned();
            if p.get("cursor").is_some_and(|v| !v.is_null()) {
                path.push_str(&format!("?cursor={}", reference_id(p, "cursor")?));
            }
            ("GET", path, None)
        }
        AiAssetPacket => ("POST", "/api/v1/ai/context-packets".into(), Some(body()?)),
        MachineContextsList | MachineRubricsList | MachineEvaluationsList => {
            let path = match request.operation {
                MachineContextsList => "contexts",
                MachineRubricsList => "rubrics",
                _ => "evaluations",
            };
            let suffix = if p.get("cursor").is_some() {
                format!("?cursor={}", reference_id(p, "cursor")?)
            } else {
                String::new()
            };
            ("GET", format!("/api/v1/machine/{path}{suffix}"), None)
        }
        MachineCorrection => ("POST", "/api/v1/machine/corrections".into(), Some(body()?)),
        MachineRetest => ("POST", "/api/v1/machine/retests".into(), Some(body()?)),
        MachineTasksList => {
            let mut query = Vec::new();
            if p.get("cursor").is_some() {
                query.push(format!("cursor={}", reference_id(p, "cursor")?));
            }
            if let Some(value) = p.get("limit") {
                let limit = value
                    .as_u64()
                    .filter(|n| (1..=100).contains(n))
                    .ok_or("invalid receipt page limit")?;
                query.push(format!("limit={limit}"));
            }
            (
                "GET",
                format!(
                    "/api/v1/machine/tasks{}",
                    if query.is_empty() {
                        String::new()
                    } else {
                        format!("?{}", query.join("&"))
                    }
                ),
                None,
            )
        }
        MachineTaskGet => (
            "GET",
            format!("/api/v1/machine/tasks/{}", id(p, "task_id")?),
            None,
        ),
        SourceJobTransform => (
            "GET",
            format!(
                "/api/v1/sources/{}/jobs/{}/transform",
                id(p, "source_id")?,
                id(p, "job_id")?
            ),
            None,
        ),
        KnowledgeFromTransform => (
            "POST",
            "/api/v1/knowledge-items/from-transform".into(),
            Some(body()?),
        ),
        KnowledgeFromResearchTransform => (
            "POST",
            "/api/v1/knowledge-items/from-research-transform".into(),
            Some(body()?),
        ),
        WorkspaceBackup => (
            "POST",
            "/api/v1/workspace/backups".into(),
            Some(serde_json::json!({})),
        ),
        WorkspaceBackups => ("GET", "/api/v1/workspace/backups".into(), None),
        LayoutRead => {
            if !p
                .as_object()
                .is_some_and(|object| object.len() == 1 && object.contains_key("device_id"))
            {
                return Err("CORE_LAYOUT_PAYLOAD_INVALID".into());
            }
            let device = p["device_id"]
                .as_str()
                .ok_or("CORE_LAYOUT_DEVICE_INVALID")?;
            if device.is_empty()
                || device.len() > 64
                || !device
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
            {
                return Err("CORE_LAYOUT_DEVICE_INVALID".into());
            }
            (
                "GET",
                format!("/api/v1/workspace/layout?device_id={device}"),
                None,
            )
        }
        LayoutWrite | LayoutRecover => {
            if !p
                .as_object()
                .is_some_and(|object| object.len() == 1 && object.contains_key("body"))
            {
                return Err("CORE_LAYOUT_PAYLOAD_INVALID".into());
            }
            let value = body()?;
            if !value.is_object() {
                return Err("CORE_LAYOUT_PAYLOAD_INVALID".into());
            }
            if matches!(request.operation, LayoutWrite) {
                ("PUT", "/api/v1/workspace/layout".into(), Some(value))
            } else {
                (
                    "POST",
                    "/api/v1/workspace/layout/recover".into(),
                    Some(value),
                )
            }
        }
        OperationFailureLogRead | OperationFailureLogAppend | OperationFailureLogClear => {
            if !p
                .as_object()
                .is_some_and(|object| object.len() == 1 && object.contains_key("body"))
            {
                return Err("CORE_FAILURE_LOG_PAYLOAD_INVALID".into());
            }
            let value = body()?;
            if !value.is_object() {
                return Err("CORE_FAILURE_LOG_PAYLOAD_INVALID".into());
            }
            let action = match request.operation {
                OperationFailureLogRead => "read",
                OperationFailureLogAppend => "append",
                _ => "clear",
            };
            (
                "POST",
                format!("/api/v1/workspace/operation-failures/{action}"),
                Some(value),
            )
        }
        ReadingPlaceRead => {
            match p.as_object().map(|v| v.len()) {
                Some(0) => ("GET", "/api/v1/reading-place".into(), None),
                Some(2) => {
                    let source = id(p, "source_id")?;
                    let revision = p.get("source_revision").and_then(Value::as_str)
                        .filter(|value| value.len()==64 && value.bytes().all(|byte|
                            byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)))
                        .ok_or("CORE_READING_PAYLOAD_INVALID")?;
                    ("GET", format!("/api/v1/reading-place?source_id={source}&source_revision={revision}"), None)
                }
                _ => return Err("CORE_READING_PAYLOAD_INVALID".into()),
            }
        }
        ReadingPlaceWrite | MaterialReviewRead | MaterialReviewRecord => {
            if !p
                .as_object()
                .is_some_and(|v| v.len() == 1 && v.get("body").is_some_and(|b| b.is_object()))
            {
                return Err("CORE_MATERIAL_PAYLOAD_INVALID".into());
            }
            let (method, path) = match request.operation {
                ReadingPlaceWrite => ("PUT", "/api/v1/reading-place"),
                MaterialReviewRead => ("POST", "/api/v1/material-reviews/read"),
                MaterialReviewRecord => ("POST", "/api/v1/material-reviews/record"),
                _ => unreachable!(),
            };
            (method, path.into(), Some(body()?))
        }
        PersonalResourcesQuery | PersonalResourcesPreview | PersonalResourcesOrganize => {
            if !p.as_object().is_some_and(|value| {
                value.len() == 1 && value.get("body").is_some_and(Value::is_object)
            }) {
                return Err("CORE_RESOURCE_PAYLOAD_INVALID".into());
            }
            let path = match request.operation {
                PersonalResourcesQuery => "/api/v1/personal-resources/query",
                PersonalResourcesPreview => "/api/v1/personal-resources/preview",
                PersonalResourcesOrganize => "/api/v1/personal-resources/organize",
                _ => unreachable!(),
            };
            ("POST", path.into(), Some(body()?))
        }
        UiStateRead => {
            if !p.as_object().is_some_and(|object| object.is_empty()) {
                return Err("CORE_UI_STATE_PAYLOAD_INVALID".into());
            }
            ("GET", "/api/v1/workspace/ui-state".into(), None)
        }
        UiStateWrite | UiStateClearSaved | UiStateClearJob | UiStateClearMachine
        | UiStateMachineStatus | UiStateCancelMachine | UiStateRecover => {
            if !p
                .as_object()
                .is_some_and(|object| object.len() == 1 && object.contains_key("body"))
            {
                return Err("CORE_UI_STATE_PAYLOAD_INVALID".into());
            }
            let value = body()?;
            if !value.is_object() {
                return Err("CORE_UI_STATE_PAYLOAD_INVALID".into());
            }
            let (method, path) = match request.operation {
                UiStateWrite => ("PUT", "/api/v1/workspace/ui-state"),
                UiStateClearMachine => ("POST", "/api/v1/workspace/ui-state/clear-machine"),
                UiStateMachineStatus => ("POST", "/api/v1/workspace/ui-state/machine-status"),
                UiStateCancelMachine => ("POST", "/api/v1/workspace/ui-state/cancel-machine"),
                UiStateClearJob => ("POST", "/api/v1/workspace/ui-state/clear-job"),
                UiStateClearSaved => ("POST", "/api/v1/workspace/ui-state/clear-saved"),
                UiStateRecover => ("POST", "/api/v1/workspace/ui-state/recover"),
                _ => unreachable!(),
            };
            (method, path.into(), Some(value))
        }
        AssessmentCreate => (
            "POST",
            format!(
                "/api/v1/learning/items/{}/assessment",
                learning_item_key(p)?
            ),
            Some(body()?),
        ),
        AssessmentGet => (
            "GET",
            format!(
                "/api/v1/learning/items/{}/assessment",
                learning_item_key(p)?
            ),
            None,
        ),
        LearningReference => (
            "POST",
            format!(
                "/api/v1/learning/items/{}/references",
                learning_item_key(p)?
            ),
            Some(body()?),
        ),
        CapabilitiesList => ("GET", "/api/v1/capabilities".into(), None),
        CapabilityTemplateRead => {
            if request
                .payload
                .as_object()
                .is_none_or(|object| !object.is_empty())
            {
                return Err("CORE_COMMAND_TEMPLATE_READ_EMPTY_PAYLOAD_REQUIRED".into());
            }
            ("GET", "/api/v1/capabilities/template.T3".into(), None)
        }
        CapabilityTemplateChange => {
            let object = request
                .payload
                .as_object()
                .ok_or("CORE_COMMAND_PAYLOAD_OBJECT_REQUIRED")?;
            if object.len() != 4
                || !["expected_epoch", "action", "version", "sha256"]
                    .iter()
                    .all(|key| object.contains_key(*key))
                || !object["expected_epoch"].as_i64().is_some_and(|v| v >= 0)
                || !object["version"].as_i64().is_some_and(|v| v > 0)
                || !object["action"].as_str().is_some_and(|v| {
                    matches!(
                        v,
                        "enable" | "disable" | "update" | "rollback" | "install" | "uninstall"
                    )
                })
                || !object["sha256"].as_str().is_some_and(|v| {
                    v.len() == 64
                        && v.bytes()
                            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
                })
            {
                return Err("CORE_COMMAND_TEMPLATE_CHANGE_INVALID".into());
            }
            (
                "PUT",
                "/api/v1/capabilities/template.T3/definition".into(),
                Some(request.payload.clone()),
            )
        }
        CapabilitySetEnabled => {
            let object = request
                .payload
                .as_object()
                .ok_or("CORE_COMMAND_PAYLOAD_OBJECT_REQUIRED")?;
            if object.len() != 2 {
                return Err("CORE_COMMAND_CAPABILITY_PAYLOAD_INVALID".into());
            }
            let capability = object
                .get("capability")
                .and_then(Value::as_str)
                .ok_or("CORE_COMMAND_CAPABILITY_REQUIRED")?;
            if capability.is_empty()
                || capability.len() > 128
                || capability.split('.').any(|part| part.is_empty())
                || !capability
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_' || c == b'.')
            {
                return Err("CORE_COMMAND_CAPABILITY_INVALID".into());
            }
            let enabled = object
                .get("enabled")
                .and_then(Value::as_bool)
                .ok_or("CORE_COMMAND_ENABLED_BOOLEAN_REQUIRED")?;
            (
                "PUT",
                format!("/api/v1/capabilities/{capability}/enabled"),
                Some(serde_json::json!({"enabled": enabled})),
            )
        }
        JobEnqueue => ("POST", "/api/v1/jobs".into(), Some(body()?)),
        JobExecutionStatus => (
            "GET",
            format!("/api/v1/jobs/{}/execution-status", id(p, "job_id")?),
            None,
        ),
        JobExecutionCancel => (
            "POST",
            format!(
                "/api/v1/jobs/{}/executions/{}/cancel",
                id(p, "job_id")?,
                id(p, "request_id")?
            ),
            None,
        ),
        JobExecute => (
            "POST",
            format!("/api/v1/jobs/{}/executions", id(p, "job_id")?),
            Some(body()?),
        ),
        JobOutput => {
            let kind = p
                .get("kind")
                .and_then(Value::as_str)
                .filter(|v| matches!(*v, "text" | "document_structure" | "loss_report"))
                .ok_or("CORE_OUTPUT_KIND_INVALID")?;
            (
                "GET",
                format!("/api/v1/jobs/{}/outputs/{kind}", id(p, "job_id")?),
                None,
            )
        }
    })
}

#[cfg(test)]
mod provider_host_transport_tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::time::{Duration, Instant};

    // An owned synthetic loopback fixture. It is not an actual Core or worker.
    fn serve_once(
        expected_path: &'static str,
        status: u16,
        response: &'static str,
    ) -> (u16, std::thread::JoinHandle<()>) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let deadline = Instant::now() + Duration::from_secs(5);
            let mut socket = loop {
                match listener.accept() {
                    Ok((socket, _)) => break socket,
                    Err(error)
                        if error.kind() == std::io::ErrorKind::WouldBlock
                            && Instant::now() < deadline =>
                    {
                        std::thread::sleep(Duration::from_millis(5))
                    }
                    Err(error) => panic!("synthetic provider fixture accept: {error}"),
                }
            };
            socket.set_nonblocking(false).unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut wire = Vec::new();
            let mut chunk = [0_u8; 1024];
            loop {
                let count = socket.read(&mut chunk).unwrap();
                assert!(count > 0);
                wire.extend_from_slice(&chunk[..count]);
                assert!(wire.len() < 16_384);
                if let Some(end) = wire.windows(4).position(|bytes| bytes == b"\r\n\r\n") {
                    let headers = String::from_utf8(wire[..end].to_vec()).unwrap();
                    let lower = headers.to_ascii_lowercase();
                    let length = lower
                        .lines()
                        .find_map(|line| {
                            line.strip_prefix("content-length:")
                                .map(|value| value.trim().parse::<usize>().unwrap())
                        })
                        .unwrap();
                    if wire.len() < end + 4 + length {
                        continue;
                    }
                    assert!(headers.starts_with(&format!("POST {expected_path} HTTP/1.1")));
                    assert!(lower
                        .lines()
                        .any(|line| line == "x-archeaxis-launch-token: synthetic-host-token"));
                    let body: Value =
                        serde_json::from_slice(&wire[end + 4..end + 4 + length]).unwrap();
                    assert_eq!(body, serde_json::json!({"request_id":"synthetic"}));
                    break;
                }
            }
            write!(socket, "HTTP/1.1 {status} Synthetic\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                response.len(), response).unwrap();
        });
        (port, server)
    }

    #[test]
    fn provider_commands_use_the_owned_loopback_and_return_json() {
        for (operation, path) in [
            (
                "learning_deeptutor_practice_import",
                "/api/v1/learning/deeptutor/practice-import",
            ),
            (
                "learning_deeptutor_practice_grade",
                "/api/v1/learning/deeptutor/practice-grade",
            ),
            (
                "learning_deeptutor_question_view",
                "/api/v1/learning/deeptutor/question-view",
            ),
            (
                "course_openmaic_scene_create",
                "/api/v1/courses/openmaic/scenes",
            ),
            (
                "course_openmaic_outline_generate",
                "/api/v1/courses/openmaic/outlines/generate",
            ),
            (
                "course_openmaic_interactive_outline_generate",
                "/api/v1/courses/openmaic/outlines/generate-interactive",
            ),
            (
                "course_openmaic_scene_generate",
                "/api/v1/courses/openmaic/scenes/generate",
            ),
        ] {
            let (port, server) = serve_once(path, 200, r#"{"state":"synthetic"}"#);
            let request: Request = serde_json::from_value(serde_json::json!({
                "operation":operation, "payload":{"body":{"request_id":"synthetic"}}
            }))
            .unwrap();
            let reply = execute(port, "synthetic-host-token", request).unwrap();
            assert_eq!(reply.status, 200);
            assert_eq!(reply.body["state"], "synthetic");
            server.join().unwrap();
        }
    }

    #[test]
    fn provider_transport_does_not_echo_a_malformed_private_response() {
        for (operation, path) in [
            (
                "learning_deeptutor_practice_import",
                "/api/v1/learning/deeptutor/practice-import",
            ),
            (
                "learning_deeptutor_practice_grade",
                "/api/v1/learning/deeptutor/practice-grade",
            ),
        ] {
            for response in [
                "SYNTHETIC_PRIVATE_INVALID",
                r#""SYNTHETIC_PRIVATE_INVALID""#,
                "null",
            ] {
                let (port, server) = serve_once(path, 200, response);
                let request: Request = serde_json::from_value(serde_json::json!({
                    "operation":operation,
                    "payload":{"body":{"request_id":"synthetic"}}
                }))
                .unwrap();
                let error = execute(port, "synthetic-host-token", request)
                    .err()
                    .unwrap();
                assert_eq!(error, "CORE_PROVIDER_RESPONSE_INVALID");
                assert!(!error.contains("SYNTHETIC_PRIVATE_INVALID"));
                server.join().unwrap();
            }
        }
    }

    #[test]
    fn provider_transport_keeps_http_error_status_without_echoing_the_body() {
        let (port, server) = serve_once(
            "/api/v1/learning/deeptutor/question-view",
            422,
            "SYNTHETIC_PRIVATE_INVALID",
        );
        let request: Request = serde_json::from_value(serde_json::json!({
            "operation":"learning_deeptutor_question_view",
            "payload":{"body":{"request_id":"synthetic"}}
        }))
        .unwrap();
        let reply = execute(port, "synthetic-host-token", request).unwrap();
        assert_eq!(reply.status, 422);
        assert_eq!(
            reply.body,
            serde_json::json!({"code":"CORE_PROVIDER_RESPONSE_INVALID"})
        );
        assert!(!reply.body.to_string().contains("SYNTHETIC_PRIVATE_INVALID"));
        server.join().unwrap();
    }
}

#[cfg(test)]
mod ingest_batch_routes {
    use super::*;
    use serde_json::json;
    fn request(operation: &str, payload: Value) -> Request {
        serde_json::from_value(json!({"operation":operation,"payload":payload})).unwrap()
    }
    #[test]
    fn original_relation_route_is_fixed_and_member_bounded() {
        let good = json!({"batch_id":"selected-batch","ordinal":1,"body":{"expected_version":2}});
        let routed = route(&request("ingest_member_relations_apply", good)).unwrap();
        assert_eq!(routed.0, "POST");
        assert_eq!(
            routed.1,
            "/api/v1/ingest-batches/selected-batch/members/1/relations"
        );
        for bad in [
            json!({"batch_id":"../other","ordinal":1,"body":{}}),
            json!({"batch_id":"ok","ordinal":10000,"body":{}}),
            json!({"batch_id":"ok","ordinal":-1,"body":{}}),
            json!({"batch_id":"ok","ordinal":1,"body":{},"url":"http://invalid"}),
        ] {
            assert!(route(&request("ingest_member_relations_apply", bad)).is_err());
        }
    }
    #[test]
    fn batch_routes_bind_members_and_reject_extra_or_unbounded_transport_inputs() {
        assert_eq!(
            route(&request(
                "ingest_batch_get",
                json!({"batch_id":"batch","after_ordinal":199,"limit":200})
            ))
            .unwrap(),
            (
                "GET",
                "/api/v1/ingest-batches/batch?limit=200&after_ordinal=199".into(),
                None
            )
        );
        for operation in ["ingest_member_import", "ingest_member_enqueue"] {
            let (_, path, body) = route(&request(
                operation,
                json!({"batch_id":"batch","body":{"ordinal":1}}),
            ))
            .unwrap();
            assert!(path.starts_with("/api/v1/ingest-batches/batch/"));
            assert_eq!(body.unwrap()["ordinal"], 1);
            for payload in [
                json!({"batch_id":"../other","body":{}}),
                json!({"batch_id":"batch","body":{},"url":"https://invalid"}),
            ] {
                assert!(route(&request(operation, payload)).is_err());
            }
        }
        for payload in [
            json!({"limit":201}),
            json!({"cursor":"a&limit=2"}),
            json!({"url":"http://invalid"}),
        ] {
            assert!(route(&request("ingest_batches_list", payload)).is_err());
        }
        assert_eq!(
            request_byte_limit(&Operation::IngestMemberImport),
            90 * 1024 * 1024
        );
    }
}

#[cfg(test)]
mod benchmark_routes {
    use super::*;
    use serde_json::json;
    fn request(operation: &str, payload: Value) -> Request {
        serde_json::from_value(json!({"operation":operation,"payload":payload})).unwrap()
    }
    #[test]
    fn benchmark_read_commands_map_to_finite_paths_and_reject_transport_overrides() {
        for (operation, payload, expected) in [
            (
                "benchmark_cases_list",
                json!({}),
                "/api/v1/machine/benchmark-cases",
            ),
            (
                "benchmark_cases_list",
                json!({"cursor":"case.1"}),
                "/api/v1/machine/benchmark-cases?cursor=case.1",
            ),
            (
                "benchmark_case_get",
                json!({"case_id":"case.1"}),
                "/api/v1/machine/benchmark-cases/case.1",
            ),
            (
                "benchmark_trials_list",
                json!({}),
                "/api/v1/machine/benchmark-trials",
            ),
            (
                "benchmark_trials_list",
                json!({"case_id":"case.1"}),
                "/api/v1/machine/benchmark-trials?case_id=case.1",
            ),
            (
                "benchmark_trials_list",
                json!({"case_id":"case.1","cursor":"trial_1"}),
                "/api/v1/machine/benchmark-trials?case_id=case.1&cursor=trial_1",
            ),
            (
                "benchmark_trial_get",
                json!({"trial_id":"trial_1"}),
                "/api/v1/machine/benchmark-trials/trial_1",
            ),
        ] {
            let (method, path, body) = route(&request(operation, payload)).unwrap();
            assert_eq!((method, path.as_str()), ("GET", expected), "{operation}");
            assert!(body.is_none());
        }
        // A null optional list filter is ignored, matching the read routes; an
        // unknown field, query injection or non-token id is refused.
        assert_eq!(
            route(&request(
                "benchmark_trials_list",
                json!({"case_id":null,"cursor":null})
            ))
            .unwrap()
            .1,
            "/api/v1/machine/benchmark-trials"
        );
        for (operation, payload) in [
            (
                "benchmark_cases_list",
                json!({"url":"http://127.0.0.1/private"}),
            ),
            (
                "benchmark_cases_list",
                json!({"sql":"SELECT * FROM benchmark_cases"}),
            ),
            ("benchmark_cases_list", json!({"limit":10})),
            ("benchmark_cases_list", json!({"cursor":"../other"})),
            ("benchmark_cases_list", json!({"cursor":"a&limit=100"})),
            ("benchmark_cases_list", json!({"cursor":"a".repeat(129)})),
            ("benchmark_case_get", json!({"case_id":"../other"})),
            ("benchmark_case_get", json!({"case_id":"case.1","body":{}})),
            ("benchmark_case_get", json!({"trial_id":"trial_1"})),
            ("benchmark_case_get", json!({})),
            (
                "benchmark_trials_list",
                json!({"url":"http://127.0.0.1/private"}),
            ),
            ("benchmark_trials_list", json!({"case_id":"../other"})),
            ("benchmark_trials_list", json!({"limit":100})),
            ("benchmark_trial_get", json!({"trial_id":"."})),
            (
                "benchmark_trial_get",
                json!({"trial_id":"trial_1","body":{}}),
            ),
            ("benchmark_trial_get", json!({"case_id":"case_1"})),
            ("benchmark_trial_get", json!({})),
        ] {
            assert!(route(&request(operation, payload)).is_err(), "{operation}");
        }
    }
    #[test]
    fn benchmark_create_and_plan_forward_one_object_body_only() {
        for (operation, expected) in [
            ("benchmark_case_create", "/api/v1/machine/benchmark-cases"),
            ("benchmark_trial_plan", "/api/v1/machine/benchmark-trials"),
        ] {
            let (method, path, body) = route(&request(
                operation,
                json!({"body":{"case_id":"case.1","round":1}}),
            ))
            .unwrap();
            assert_eq!((method, path.as_str()), ("POST", expected));
            assert_eq!(body.unwrap()["case_id"], "case.1");
            for payload in [
                json!({}),
                json!({"body":[]}),
                json!({"body":null}),
                json!({"body":{},"url":"http://127.0.0.1/private"}),
                json!({"body":{},"sql":"DELETE FROM benchmark_cases"}),
                json!({"body":{},"operation":"benchmark_case_create"}),
                json!({"body":{},"expected_sha256":"a".repeat(64)}),
            ] {
                assert_eq!(
                    route(&request(operation, payload)).unwrap_err(),
                    "CORE_COMMAND_BENCHMARK_PAYLOAD_INVALID",
                    "{operation}"
                );
            }
        }
        // Unknown operation and a non-object payload are rejected by the request extractor.
        assert!(serde_json::from_value::<Request>(json!({
            "operation":"benchmark_result_write","payload":{}
        }))
        .is_err());
        assert!(serde_json::from_value::<Request>(json!({
            "operation":"benchmark_case_create","payload":[]
        }))
        .is_err());
        let parsed: Request = serde_json::from_value(json!({
            "operation":"benchmark_trial_plan","payload":{"body":{}}
        }))
        .unwrap();
        assert!(matches!(parsed.operation, Operation::BenchmarkTrialPlan));
        assert_eq!(
            request_byte_limit(&Operation::BenchmarkCaseCreate),
            8 * 1024 * 1024
        );
        assert_eq!(
            transport_timeout(&Operation::BenchmarkTrialPlan).as_secs(),
            30
        );
    }
}

#[cfg(test)]
mod public_research_egress_routes {
    use super::*;
    use serde_json::json;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::time::{Duration, Instant};

    const WORKSPACE: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const EPOCH: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const GRANT: &str = "eg_cccccccccccccccccccccccccccccccc";

    fn request(operation: &str, payload: Value) -> Request {
        serde_json::from_value(json!({"operation":operation,"payload":payload})).unwrap()
    }

    fn with(body: &Value, key: &str, value: Value) -> Value {
        let mut next = body.clone();
        next[key] = value;
        next
    }

    fn without(body: &Value, key: &str) -> Value {
        let mut next = body.clone();
        next.as_object_mut().unwrap().remove(key);
        next
    }

    fn grant_body() -> Value {
        json!({
            "workspace_id": WORKSPACE,
            "restore_epoch": EPOCH,
            "query": "spaced repetition",
            "families": ["community"],
            "limit": 1,
            "purpose": "synthetic public egress test",
            "destination": "public_research",
            "ttl_seconds": 300
        })
    }

    fn search_body() -> Value {
        json!({
            "request_id": "search_one",
            "workspace_id": WORKSPACE,
            "restore_epoch": EPOCH,
            "query": "spaced repetition",
            "families": ["community"],
            "limit": 1,
            "purpose": "synthetic public egress test",
            "egress_grant": GRANT
        })
    }

    /// An owned synthetic loopback fixture (not a real Core): captures one POST request and
    /// returns a fixed JSON reply. Used only to check finite routing/forwarding and the
    /// absence of a connection when preflight refuses a payload.
    fn serve_once(
        status: u16,
        response: &'static str,
    ) -> (u16, std::thread::JoinHandle<(String, Value)>) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let deadline = Instant::now() + Duration::from_secs(5);
            let mut socket = loop {
                match listener.accept() {
                    Ok((socket, _)) => break socket,
                    Err(error)
                        if error.kind() == std::io::ErrorKind::WouldBlock
                            && Instant::now() < deadline =>
                    {
                        std::thread::sleep(Duration::from_millis(5))
                    }
                    Err(error) => panic!("synthetic loopback fixture accept: {error}"),
                }
            };
            socket.set_nonblocking(false).unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut wire = Vec::new();
            let mut chunk = [0_u8; 1024];
            let (headers, body) = loop {
                let count = socket.read(&mut chunk).unwrap();
                assert!(count > 0);
                wire.extend_from_slice(&chunk[..count]);
                assert!(wire.len() < 16_384);
                if let Some(end) = wire.windows(4).position(|bytes| bytes == b"\r\n\r\n") {
                    let headers = String::from_utf8(wire[..end].to_vec()).unwrap();
                    let lower = headers.to_ascii_lowercase();
                    let length = lower
                        .lines()
                        .find_map(|line| {
                            line.strip_prefix("content-length:")
                                .map(|value| value.trim().parse::<usize>().unwrap())
                        })
                        .unwrap();
                    if wire.len() >= end + 4 + length {
                        let body: Value =
                            serde_json::from_slice(&wire[end + 4..end + 4 + length]).unwrap();
                        break (headers, body);
                    }
                }
            };
            let first = headers.lines().next().unwrap();
            assert!(first.starts_with("POST "), "{first}");
            let path = first.split_whitespace().nth(1).unwrap().to_owned();
            assert!(headers
                .to_ascii_lowercase()
                .lines()
                .any(|line| line == "x-archeaxis-launch-token: synthetic-host-token"));
            write!(
                socket,
                "HTTP/1.1 {status} Synthetic\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                response.len(),
                response
            )
            .unwrap();
            (path, body)
        });
        (port, server)
    }

    #[test]
    fn search_without_valid_purpose_and_grant_is_refused_before_http() {
        let valid = search_body();
        // The exact complete bound plan is forwarded unchanged.
        let (method, path, body) = route(&request(
            "public_research_search",
            json!({"body": valid.clone()}),
        ))
        .unwrap();
        assert_eq!(method, "POST");
        assert_eq!(path, "/api/v1/research/public/search");
        assert_eq!(body.unwrap(), valid);
        // A bounded free-form purpose (Core has no enum) is accepted at its 128-byte limit.
        assert!(route(&request(
            "public_research_search",
            json!({"body": with(&valid, "purpose", json!("p".repeat(128)))})
        ))
        .is_ok());
        assert!(route(&request(
            "public_research_search",
            json!({"body": with(&valid, "purpose", json!(format!("a{}", "用".repeat(42))))})
        ))
        .is_ok());

        let required = PUBLIC_RESEARCH_EGRESS_REQUIRED;
        let invalid = PUBLIC_RESEARCH_EGRESS_INVALID;
        let payload_invalid = PUBLIC_RESEARCH_PAYLOAD_INVALID;
        let legacy = json!({
            "request_id": "legacy_shape", "workspace_id": WORKSPACE, "restore_epoch": EPOCH,
            "query": "spaced repetition", "families": ["community"], "limit": 1
        });
        let mut cases: Vec<(&str, Value, &str)> = vec![
            (
                "legacy body without egress",
                json!({"body": legacy}),
                required,
            ),
            (
                "missing purpose",
                json!({"body": without(&valid, "purpose")}),
                required,
            ),
            (
                "null purpose",
                json!({"body": with(&valid, "purpose", Value::Null)}),
                required,
            ),
            (
                "empty purpose",
                json!({"body": with(&valid, "purpose", json!(""))}),
                required,
            ),
            (
                "blank purpose",
                json!({"body": with(&valid, "purpose", json!("   "))}),
                required,
            ),
            (
                "missing grant",
                json!({"body": without(&valid, "egress_grant")}),
                required,
            ),
            (
                "null grant",
                json!({"body": with(&valid, "egress_grant", Value::Null)}),
                required,
            ),
            (
                "empty grant",
                json!({"body": with(&valid, "egress_grant", json!(""))}),
                required,
            ),
            (
                "numeric purpose",
                json!({"body": with(&valid, "purpose", json!(7))}),
                invalid,
            ),
            (
                "numeric grant",
                json!({"body": with(&valid, "egress_grant", json!(7))}),
                invalid,
            ),
            (
                "padded purpose",
                json!({"body": with(&valid, "purpose", json!(" public"))}),
                invalid,
            ),
            (
                "trailing purpose",
                json!({"body": with(&valid, "purpose", json!("public "))}),
                invalid,
            ),
            (
                "control purpose",
                json!({"body": with(&valid, "purpose", json!("public\nquery"))}),
                invalid,
            ),
            (
                "long purpose",
                json!({"body": with(&valid, "purpose", json!("p".repeat(129)))}),
                invalid,
            ),
            (
                "multibyte long purpose",
                json!({"body": with(&valid, "purpose", json!("用".repeat(43)))}),
                invalid,
            ),
            (
                "short grant",
                json!({"body": with(&valid, "egress_grant", json!("eg_cccccccccccccccccccccccccccccc"))}),
                invalid,
            ),
            (
                "uppercase grant",
                json!({"body": with(&valid, "egress_grant", json!("eg_CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC"))}),
                invalid,
            ),
            (
                "nonhex grant",
                json!({"body": with(&valid, "egress_grant", json!("eg_gggggggggggggggggggggggggggggggg"))}),
                invalid,
            ),
            (
                "search grant without prefix",
                json!({"body": with(&valid, "egress_grant", json!("cc".repeat(16)))}),
                invalid,
            ),
            (
                "body url",
                json!({"body": with(&valid, "url", json!("http://127.0.0.1/private"))}),
                payload_invalid,
            ),
            (
                "body endpoint",
                json!({"body": with(&valid, "endpoint", json!("http://127.0.0.1/private"))}),
                payload_invalid,
            ),
            (
                "body headers",
                json!({"body": with(&valid, "headers", json!({"x":"y"}))}),
                payload_invalid,
            ),
            (
                "body sql",
                json!({"body": with(&valid, "sql", json!("SELECT 1"))}),
                payload_invalid,
            ),
            (
                "outer url",
                json!({"body": valid, "url": "http://127.0.0.1/private"}),
                payload_invalid,
            ),
            (
                "outer endpoint",
                json!({"body": valid, "endpoint": "http://127.0.0.1/private"}),
                payload_invalid,
            ),
            (
                "outer headers",
                json!({"body": valid, "headers": {"x": "y"}}),
                payload_invalid,
            ),
            (
                "request_id dot",
                json!({"body": with(&valid, "request_id", json!("bad.id"))}),
                payload_invalid,
            ),
            (
                "limit out of range",
                json!({"body": with(&valid, "limit", json!(4))}),
                payload_invalid,
            ),
            (
                "empty families",
                json!({"body": with(&valid, "families", json!([]))}),
                payload_invalid,
            ),
            (
                "duplicate families",
                json!({"body": with(&valid, "families", json!(["community", "community"]))}),
                payload_invalid,
            ),
            (
                "blank query",
                json!({"body": with(&valid, "query", json!("   "))}),
                payload_invalid,
            ),
            (
                "unknown site",
                json!({"body": with(&valid, "community_site", json!("stackoverflow"))}),
                payload_invalid,
            ),
        ];
        // Refused grant/revoke payloads are also included: none may open a TCP connection.
        cases.extend([
            (
                "grant outer url",
                json!({"body": grant_body(), "url": "http://127.0.0.1/private"}),
                payload_invalid,
            ),
            (
                "grant ttl zero",
                json!({"body": with(&grant_body(), "ttl_seconds", json!(0))}),
                payload_invalid,
            ),
            ("grant missing body", json!({}), payload_invalid),
            (
                "revoke bad id",
                json!({"body": {"grant_id": "not-a-grant"}}),
                payload_invalid,
            ),
        ]);

        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        for (label, payload, expected) in cases {
            let operation = if label.starts_with("grant") {
                "public_research_egress_grant"
            } else if label.starts_with("revoke") {
                "public_research_egress_revoke"
            } else {
                "public_research_search"
            };
            let error = execute(port, "synthetic-host-token", request(operation, payload))
                .err()
                .unwrap_or_else(|| panic!("{label}: expected a preflight refusal"));
            assert_eq!(error, expected, "{label}");
        }
        let deadline = Instant::now() + Duration::from_millis(150);
        let mut accepted = false;
        while Instant::now() < deadline {
            match listener.accept() {
                Ok(_) => {
                    accepted = true;
                    break;
                }
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(5))
                }
                Err(error) => panic!("synthetic listener: {error}"),
            }
        }
        assert!(
            !accepted,
            "a refused public research command opened a TCP connection"
        );
    }

    #[test]
    fn egress_grant_and_revoke_are_the_only_new_commands_with_strict_bodies() {
        let parsed: Request = serde_json::from_value(
            json!({"operation":"public_research_egress_grant","payload":{"body":grant_body()}}),
        )
        .unwrap();
        assert!(matches!(
            parsed.operation,
            Operation::PublicResearchEgressGrant
        ));
        let parsed: Request =
            serde_json::from_value(json!({"operation":"public_research_egress_revoke","payload":{"body":{"grant_id":GRANT}}})).unwrap();
        assert!(matches!(
            parsed.operation,
            Operation::PublicResearchEgressRevoke
        ));
        for unknown in [
            "public_research_egress_delete",
            "public_research_egress_list",
            "public_research_egress_issue_arbitrary",
            "public_research_egress_grant_any",
            "http_request",
        ] {
            assert!(
                serde_json::from_value::<Request>(json!({"operation":unknown,"payload":{}}))
                    .is_err(),
                "{unknown}"
            );
        }
        assert!(serde_json::from_value::<Request>(json!({
            "operation":"public_research_egress_grant","payload":[]
        }))
        .is_err());

        let (method, path, body) = route(&request(
            "public_research_egress_grant",
            json!({"body": grant_body()}),
        ))
        .unwrap();
        assert_eq!(
            (method, path.as_str()),
            ("POST", "/api/v1/research/public/egress-grants")
        );
        assert_eq!(body.unwrap(), grant_body());
        assert_eq!(
            route(&request(
                "public_research_egress_grant",
                json!({"body": with(&grant_body(), "community_site", json!("stats"))})
            ))
            .unwrap()
            .1,
            "/api/v1/research/public/egress-grants"
        );
        let revoke = json!({"grant_id": GRANT});
        let (method, path, body) = route(&request(
            "public_research_egress_revoke",
            json!({"body": revoke.clone()}),
        ))
        .unwrap();
        assert_eq!(
            (method, path.as_str()),
            ("POST", "/api/v1/research/public/egress-grants/revoke")
        );
        assert_eq!(body.unwrap(), revoke);

        let payload_invalid = PUBLIC_RESEARCH_PAYLOAD_INVALID;
        for payload in [
            json!({}),
            json!({"body": []}),
            json!({"body": null}),
            json!({"workspace_id": WORKSPACE, "restore_epoch": EPOCH}),
            json!({"body": grant_body(), "url": "http://127.0.0.1/private"}),
            json!({"body": grant_body(), "endpoint": "http://127.0.0.1/private"}),
            json!({"body": grant_body(), "headers": {"x": "y"}}),
            json!({"body": grant_body(), "operation": "public_research_egress_grant"}),
        ] {
            assert_eq!(
                route(&request("public_research_egress_grant", payload)).unwrap_err(),
                payload_invalid
            );
        }
        let base = grant_body();
        for body in [
            with(&base, "url", json!("http://127.0.0.1/private")),
            with(&base, "endpoint", json!("http://127.0.0.1/private")),
            with(&base, "headers", json!({"x": "y"})),
            with(&base, "extra", json!("x")),
            with(&base, "destination", json!("arbitrary_public_host")),
            with(&base, "ttl_seconds", json!(0)),
            with(&base, "ttl_seconds", json!(3601)),
            with(&base, "ttl_seconds", json!("300")),
            with(&base, "purpose", json!("")),
            with(&base, "purpose", json!(" public")),
            with(&base, "purpose", json!("public ")),
            with(&base, "purpose", json!("public\nquery")),
            with(&base, "purpose", json!("p".repeat(129))),
            with(&base, "families", json!([])),
            with(&base, "families", json!(["community", "community"])),
            with(&base, "families", json!(["arbitrary"])),
            with(&base, "limit", json!(0)),
            with(&base, "limit", json!(4)),
            with(&base, "query", json!("   ")),
            with(&base, "query", json!("spaced\nrepetition")),
            with(&base, "query", json!("q".repeat(1001))),
            with(&base, "community_site", json!("stackoverflow")),
            with(&base, "workspace_id", json!("workspace")),
            with(&base, "restore_epoch", json!("restored")),
            without(&base, "workspace_id"),
            without(&base, "restore_epoch"),
            without(&base, "query"),
            without(&base, "families"),
            without(&base, "limit"),
            without(&base, "purpose"),
            without(&base, "destination"),
            without(&base, "ttl_seconds"),
        ] {
            assert_eq!(
                route(&request(
                    "public_research_egress_grant",
                    json!({"body": body})
                ))
                .unwrap_err(),
                payload_invalid,
                "{body}"
            );
        }
        let uppercase_grant = format!("eg_{}", "C".repeat(32));
        for payload in [
            json!({}),
            json!({"body": {}}),
            json!({"body": {"grant_id": "not-a-grant"}}),
            json!({"body": {"grant_id": uppercase_grant}}),
            json!({"body": {"grant_id": 7}}),
            json!({"body": {"grant_id": null}}),
            json!({"body": {"grant_id": GRANT, "extra": "x"}}),
            json!({"body": {"grant_id": GRANT}, "workspace_id": WORKSPACE}),
            json!({"body": {"grant_id": GRANT}, "url": "http://127.0.0.1/private"}),
            json!({"body": {"grant_id": GRANT}, "headers": {"x": "y"}}),
        ] {
            assert_eq!(
                route(&request("public_research_egress_revoke", payload)).unwrap_err(),
                payload_invalid
            );
        }

        assert_eq!(
            request_byte_limit(&Operation::PublicResearchEgressGrant),
            8_192
        );
        assert_eq!(
            request_byte_limit(&Operation::PublicResearchEgressRevoke),
            2_048
        );
        assert_eq!(
            request_byte_limit(&Operation::PublicResearchSearch),
            8 * 1024 * 1024
        );
        assert_eq!(
            transport_timeout(&Operation::PublicResearchEgressGrant).as_secs(),
            30
        );
        assert_eq!(
            transport_timeout(&Operation::PublicResearchEgressRevoke).as_secs(),
            30
        );
        assert_eq!(
            transport_timeout(&Operation::PublicResearchSearch).as_secs(),
            135
        );
    }

    #[test]
    fn egress_commands_forward_exact_paths_and_bodies_and_old_receipt_reads_stay_unchanged() {
        let grant = grant_body();
        let (port, server) = serve_once(
            201,
            r#"{"schema":"archeaxis.public-research-egress-grant/v1","state":"granted"}"#,
        );
        let reply = execute(
            port,
            "synthetic-host-token",
            request(
                "public_research_egress_grant",
                json!({"body": grant.clone()}),
            ),
        )
        .unwrap();
        assert_eq!(reply.status, 201);
        assert_eq!(reply.body["state"], "granted");
        let (path, forwarded) = server.join().unwrap();
        assert_eq!(path, "/api/v1/research/public/egress-grants");
        assert_eq!(forwarded, grant);

        let revoke = json!({"grant_id": GRANT});
        let (port, server) = serve_once(200, r#"{"state":"revoked","request_id":null}"#);
        let reply = execute(
            port,
            "synthetic-host-token",
            request(
                "public_research_egress_revoke",
                json!({"body": revoke.clone()}),
            ),
        )
        .unwrap();
        assert_eq!(reply.status, 200);
        assert_eq!(reply.body["state"], "revoked");
        let (path, forwarded) = server.join().unwrap();
        assert_eq!(path, "/api/v1/research/public/egress-grants/revoke");
        assert_eq!(forwarded, revoke);

        let search = search_body();
        let (port, server) = serve_once(200, r#"{"state":"complete"}"#);
        let reply = execute(
            port,
            "synthetic-host-token",
            request("public_research_search", json!({"body": search.clone()})),
        )
        .unwrap();
        assert_eq!(reply.status, 200);
        assert_eq!(reply.body["state"], "complete");
        let (path, forwarded) = server.join().unwrap();
        assert_eq!(path, "/api/v1/research/public/search");
        assert_eq!(forwarded, search);
        assert_eq!(forwarded["purpose"], "synthetic public egress test");
        assert_eq!(forwarded["egress_grant"], GRANT);

        // The historical receipt commands keep their old body pass-through and fixed paths.
        let scope = json!({"workspace_id": WORKSPACE, "restore_epoch": EPOCH});
        let target = json!({"workspace_id": WORKSPACE, "restore_epoch": EPOCH, "request_id": "old_complete"});
        for (operation, body, expected) in [
            (
                "public_research_read",
                target.clone(),
                "/api/v1/research/public/read",
            ),
            (
                "public_research_list",
                scope.clone(),
                "/api/v1/research/public/list",
            ),
            (
                "public_research_cancel",
                target.clone(),
                "/api/v1/research/public/cancel",
            ),
            (
                "public_research_materialize",
                json!({"workspace_id": WORKSPACE, "restore_epoch": EPOCH, "request_id": "old_complete", "family": "community", "hit_id": "stackexchange:academia:question:69100"}),
                "/api/v1/research/public/materialize",
            ),
        ] {
            let (method, path, forwarded) =
                route(&request(operation, json!({"body": body.clone()}))).unwrap();
            assert_eq!((method, path.as_str()), ("POST", expected), "{operation}");
            assert_eq!(forwarded.unwrap(), body, "{operation}");
        }
    }

    /// R4.1: the P05 preflight mirrors Rust's valid_purpose / Request::validate exactly for
    /// control characters, lone surrogates (rejected when the command JSON is parsed, before
    /// route), Unicode White_Space trim and UTF-8 byte bounds. Every refusal happens in `route`
    /// before any HTTP request exists; legal boundary payloads forward unchanged.
    #[test]
    fn public_research_unicode_and_utf8_bounds_match_core() {
        // Singleton and valid Unicode boundaries: one-char strings, astral emoji, combining marks,
        // interior NBSP and literal U+FEFF (Rust str::trim does not remove it) are accepted.
        assert!(public_research_query("a"));
        assert!(public_research_query("😀"));
        assert!(public_research_query("e\u{0301}"));
        assert!(public_research_query("a\u{00a0}b"));
        assert!(public_research_query("\u{feff}"));
        assert!(public_research_query("  spaced repetition  "));
        assert!(public_research_query(&"a".repeat(1000)));
        assert!(public_research_query(&"😀".repeat(1000)));
        assert!(public_research_query("\u{00a0}ab"));
        // C0/C1 controls (char::is_control) anywhere: leading, middle and trailing.
        for control in [
            "\u{0000}", "\u{0001}", "\u{001f}", "\u{007f}", "\u{0085}", "\u{009f}",
        ] {
            for value in [
                format!("{control}ab"),
                format!("a{control}b"),
                format!("ab{control}"),
            ] {
                assert!(!public_research_query(&value), "query {value:?}");
            }
            for value in [
                format!("{control}why"),
                format!("wh{control}y"),
                format!("why{control}"),
            ] {
                assert!(!public_research_purpose(&value), "purpose {value:?}");
            }
        }
        // Whitespace-only / trim rules and byte-vs-code-point boundaries.
        for value in [
            "", "   ", "\u{00a0}", "\u{2003}", "\u{3000}", "\t", "\n", "\r\n",
        ] {
            assert!(!public_research_query(value), "query {value:?}");
            assert!(!public_research_purpose(value), "purpose {value:?}");
        }
        for value in [
            " why",
            "why ",
            "\u{00a0}why",
            "why\u{00a0}",
            "\u{3000}why",
            "why\u{3000}",
            "why\n",
            "why\t",
        ] {
            assert!(!public_research_purpose(value), "purpose {value:?}");
        }
        assert!(!public_research_query(&"a".repeat(1001)));
        assert!(
            !public_research_query(&"a".repeat(4000)),
            "4000 code points exceed 1000"
        );
        assert!(
            !public_research_query(&format!("{}a", "😀".repeat(1000))),
            "4001 UTF-8 bytes"
        );
        assert!(!public_research_query(&"检".repeat(1001)));
        assert!(public_research_purpose(&"p".repeat(128)));
        assert!(!public_research_purpose(&"p".repeat(129)));
        // 42 three-byte CJK + 2 ASCII = 128 bytes accepted; 43 three-byte CJK = 129 bytes refused
        // (43 code points < 128, so this is the UTF-8 byte bound, not the code-point maxLength).
        assert!(public_research_purpose(&format!("{}ab", "检".repeat(42))));
        assert!(!public_research_purpose(&"检".repeat(43)));
        assert!(public_research_purpose("why\u{00a0}now"));
        assert!(public_research_purpose("\u{feff}why"));
        assert!(public_research_purpose("why\u{feff}"));
        assert!(public_research_purpose("\u{feff}"));
        assert!(public_research_purpose("a"));
        assert!(public_research_purpose("用"));

        // Lone UTF-16 surrogates cannot exist in a Rust &str; they are refused when the command
        // JSON is parsed, before route/preflight, so no Value or HTTP request exists for them.
        for raw in [
            r#"{"operation":"public_research_search","payload":{"body":{"request_id":"r","workspace_id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","restore_epoch":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","query":"a\ud800b","families":["community"],"limit":1,"purpose":"synthetic public egress test","egress_grant":"eg_cccccccccccccccccccccccccccccccc"}}}"#,
            r#"{"operation":"public_research_search","payload":{"body":{"request_id":"r","workspace_id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","restore_epoch":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","query":"a\udc00b","families":["community"],"limit":1,"purpose":"synthetic public egress test","egress_grant":"eg_cccccccccccccccccccccccccccccccc"}}}"#,
            r#"{"operation":"public_research_egress_grant","payload":{"body":{"workspace_id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","restore_epoch":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","query":"spaced repetition","families":["community"],"limit":1,"purpose":"wh\ud800y","destination":"public_research","ttl_seconds":300}}}"#,
        ] {
            assert!(
                serde_json::from_str::<Request>(raw).is_err(),
                "a lone surrogate must fail JSON deserialization: {raw}"
            );
        }
        // A valid surrogate pair (astral emoji) parses to one scalar and forwards unchanged.
        let astral = serde_json::from_str::<Request>(r#"{"operation":"public_research_search","payload":{"body":{"request_id":"r","workspace_id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","restore_epoch":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","query":"\ud83d\ude00","families":["community"],"limit":1,"purpose":"synthetic public egress test","egress_grant":"eg_cccccccccccccccccccccccccccccccc"}}}"#).unwrap();
        let (_, path, body) = route(&astral).unwrap();
        assert_eq!(path, "/api/v1/research/public/search");
        assert_eq!(body.unwrap()["query"], "😀");

        // Route-level: NUL/C0/C1 controls anywhere and over-bound lengths are refused by
        // preflight, before any HTTP client exists; legal whitespace/Unicode forward exactly.
        let payload_invalid = PUBLIC_RESEARCH_PAYLOAD_INVALID;
        let invalid = PUBLIC_RESEARCH_EGRESS_INVALID;
        let valid_search = search_body();
        for control in [
            "\u{0000}", "\u{0001}", "\u{001f}", "\u{007f}", "\u{0085}", "\u{009f}",
        ] {
            for query in [
                format!("{control}ab"),
                format!("a{control}b"),
                format!("ab{control}"),
            ] {
                let payload = json!({"body": with(&valid_search, "query", json!(query))});
                assert_eq!(
                    route(&request("public_research_search", payload)).unwrap_err(),
                    payload_invalid,
                    "search query {query:?}"
                );
                let payload = json!({"body": with(&grant_body(), "query", json!(query))});
                assert_eq!(
                    route(&request("public_research_egress_grant", payload)).unwrap_err(),
                    payload_invalid,
                    "grant query {query:?}"
                );
            }
            for purpose in [
                format!("{control}why"),
                format!("wh{control}y"),
                format!("why{control}"),
            ] {
                let payload = json!({"body": with(&valid_search, "purpose", json!(purpose))});
                assert_eq!(
                    route(&request("public_research_search", payload)).unwrap_err(),
                    invalid,
                    "search purpose {purpose:?}"
                );
                let payload = json!({"body": with(&grant_body(), "purpose", json!(purpose))});
                assert_eq!(
                    route(&request("public_research_egress_grant", payload)).unwrap_err(),
                    payload_invalid,
                    "grant purpose {purpose:?}"
                );
            }
        }
        let over_bound: Vec<(&str, Value)> = vec![
            ("query", json!("a".repeat(1001))),
            ("query", json!("a".repeat(4000))),
            ("query", json!(format!("{}a", "😀".repeat(1000)))),
            ("query", json!("\u{00a0}")),
            ("query", json!("\u{2003}")),
            ("purpose", json!("p".repeat(129))),
            ("purpose", json!("检".repeat(43))),
            ("purpose", json!(" why")),
            ("purpose", json!("why ")),
            ("purpose", json!("why\u{00a0}")),
            ("purpose", json!("why\n")),
        ];
        for (field, value) in over_bound {
            let payload = json!({"body": with(&valid_search, field, value.clone())});
            let expected = if field == "purpose" {
                invalid
            } else {
                payload_invalid
            };
            assert_eq!(
                route(&request("public_research_search", payload)).unwrap_err(),
                expected,
                "{field} {value:?}"
            );
            let payload = json!({"body": with(&grant_body(), field, value.clone())});
            assert_eq!(
                route(&request("public_research_egress_grant", payload)).unwrap_err(),
                payload_invalid,
                "{field} {value:?}"
            );
        }

        // Legal boundary payloads forward unchanged (no whitespace normalization or rewrite).
        let spaced = json!("  spaced repetition  ");
        for (operation, base) in [
            ("public_research_search", &valid_search),
            ("public_research_egress_grant", &grant_body()),
        ] {
            let payload = json!({"body": with(base, "query", spaced.clone())});
            let (method, path, body) = route(&request(operation, payload)).unwrap();
            assert_eq!(method, "POST");
            assert!(path.starts_with("/api/v1/research/public/"));
            assert_eq!(body.unwrap()["query"], spaced);
        }
        let cjk_purpose = json!(format!("{}ab", "检".repeat(42)));
        let payload = json!({"body": with(&grant_body(), "purpose", cjk_purpose.clone())});
        let (_, _, body) = route(&request("public_research_egress_grant", payload)).unwrap();
        assert_eq!(body.unwrap()["purpose"], cjk_purpose);
        let feff_purpose = json!("\u{feff}why");
        let payload = json!({"body": with(&valid_search, "purpose", feff_purpose.clone())});
        let (_, _, body) = route(&request("public_research_search", payload)).unwrap();
        assert_eq!(body.unwrap()["purpose"], feff_purpose);
        let nbsp_purpose = json!("why\u{00a0}now");
        let payload = json!({"body": with(&valid_search, "purpose", nbsp_purpose.clone())});
        let (_, _, body) = route(&request("public_research_search", payload)).unwrap();
        assert_eq!(body.unwrap()["purpose"], nbsp_purpose);
    }
}

/// R4 P19: the two fixed same-origin read-only model-provider commands. Every refusal here is
/// decided in `route`, before `execute` can build an HTTP client or open a socket; the only
/// loopback fixture is an owned synthetic capture server, not a real Core or model.
mod model_provider_routes {
    use super::*;
    use serde_json::json;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::time::Duration;

    fn request(operation: &str, payload: Value) -> Request {
        serde_json::from_value(json!({"operation": operation, "payload": payload})).unwrap()
    }

    fn resolve_request() -> Value {
        json!({"purpose": "answer", "lane": "deep"})
    }

    /// Owned synthetic loopback capture for the exact success path. Serves one response per
    /// accepted connection and returns `(method, path, forwarded body)` tuples.
    fn serve_responses(
        responses: Vec<&'static str>,
    ) -> (
        u16,
        std::thread::JoinHandle<Vec<(String, String, Option<Value>)>>,
    ) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let mut captured = Vec::new();
            for response in responses {
                let (mut socket, _) = listener.accept().unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(10)))
                    .unwrap();
                let mut wire = Vec::new();
                let mut chunk = [0_u8; 1024];
                let (headers, body) = loop {
                    let count = socket.read(&mut chunk).unwrap();
                    assert!(count > 0, "connection closed before a complete request");
                    wire.extend_from_slice(&chunk[..count]);
                    assert!(wire.len() < 16_384);
                    if let Some(end) = wire.windows(4).position(|bytes| bytes == b"\r\n\r\n") {
                        let headers = String::from_utf8(wire[..end].to_vec()).unwrap();
                        let lower = headers.to_ascii_lowercase();
                        let length = lower
                            .lines()
                            .find_map(|line| {
                                line.strip_prefix("content-length:")
                                    .map(|value| value.trim().parse::<usize>().unwrap())
                            })
                            .unwrap_or(0);
                        if wire.len() >= end + 4 + length {
                            let body = if length == 0 {
                                None
                            } else {
                                Some(
                                    serde_json::from_slice(&wire[end + 4..end + 4 + length])
                                        .unwrap(),
                                )
                            };
                            break (headers, body);
                        }
                    }
                };
                let first = headers.lines().next().unwrap();
                let mut parts = first.split_whitespace();
                let method = parts.next().unwrap().to_owned();
                let path = parts.next().unwrap().to_owned();
                assert!(headers
                    .to_ascii_lowercase()
                    .lines()
                    .any(|line| line == "x-archeaxis-launch-token: synthetic-host-token"));
                write!(
                    socket,
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    response.len(),
                    response
                )
                .unwrap();
                captured.push((method, path, body));
            }
            captured
        });
        (port, server)
    }

    #[test]
    fn model_provider_routes_are_fixed_and_forward_exact_paths_and_bodies() {
        // Enum parsing is additive and the names are snake_case.
        let list: Request =
            serde_json::from_value(json!({"operation": "model_providers_list"})).unwrap();
        assert!(matches!(list.operation, Operation::ModelProvidersList));
        let resolve: Request =
            serde_json::from_value(json!({"operation": "model_provider_resolve"})).unwrap();
        assert!(matches!(resolve.operation, Operation::ModelProviderResolve));

        // GET list takes no payload fields at all.
        let (method, path, body) = route(&request("model_providers_list", json!({}))).unwrap();
        assert_eq!((method, path.as_str()), ("GET", "/api/v1/model-providers"));
        assert!(body.is_none());

        // The whole strict resolve body is forwarded unchanged (defaults are NOT added here).
        let full = json!({
            "purpose": "answer", "lane": "deep", "model": "openai/gpt-5",
            "fallback_mode": "explicit", "fallback": ["anthropic/claude-sonnet-4-5"]
        });
        let (method, path, body) = route(&request(
            "model_provider_resolve",
            json!({"body": full.clone()}),
        ))
        .unwrap();
        assert_eq!(
            (method, path.as_str()),
            ("POST", "/api/v1/model-providers/resolve")
        );
        assert_eq!(body.unwrap(), full);
        // Minimal body (purpose+lane) is accepted and forwarded as-is.
        let minimal = resolve_request();
        let (_, _, body) = route(&request(
            "model_provider_resolve",
            json!({"body": minimal.clone()}),
        ))
        .unwrap();
        assert_eq!(body.unwrap(), minimal);
        // Boundary positives: model null, exactly 160-char ModelId, exactly eight fallbacks.
        let at_limit = "openai/".to_owned() + &"a".repeat(153);
        assert_eq!(at_limit.len(), 160);
        for body in [
            json!({"purpose": "answer", "lane": "deep", "model": null}),
            json!({"purpose": "answer", "lane": "deep", "model": at_limit}),
            json!({"purpose": "answer", "lane": "deep", "fallback_mode": "explicit", "fallback": []}),
            json!({"purpose": "answer", "lane": "deep", "fallback_mode": "explicit",
                   "fallback": ["openai/m0", "openai/m1", "openai/m2", "openai/m3", "openai/m4", "openai/m5", "openai/m6", "openai/m7"]}),
            json!({"purpose": "embedding", "lane": "fast", "model": "lmstudio/text-embedding-qwen3-embedding-0.6b"}),
        ] {
            assert!(
                route(&request(
                    "model_provider_resolve",
                    json!({"body": body.clone()})
                ))
                .is_ok(),
                "boundary body {body} must pass route validation"
            );
        }

        // Success path through a synthetic capture server: exact paths/bodies, no rewriting.
        let (port, server) = serve_responses(vec![
            r#"{"schema":"synthetic-capture/list"}"#,
            r#"{"schema":"synthetic-capture/resolve"}"#,
        ]);
        let reply = execute(
            port,
            "synthetic-host-token",
            request("model_providers_list", json!({})),
        )
        .unwrap();
        assert_eq!(reply.status, 200);
        assert_eq!(reply.body["schema"], "synthetic-capture/list");
        let forwarded_body = json!({
            "purpose": "answer", "lane": "deep", "model": "openai/gpt-5",
            "fallback_mode": "explicit", "fallback": ["anthropic/claude-sonnet-4-5"]
        });
        let reply = execute(
            port,
            "synthetic-host-token",
            request(
                "model_provider_resolve",
                json!({"body": forwarded_body.clone()}),
            ),
        )
        .unwrap();
        assert_eq!(reply.status, 200);
        assert_eq!(reply.body["schema"], "synthetic-capture/resolve");
        let captured = server.join().unwrap();
        assert_eq!(captured.len(), 2);
        assert_eq!(captured[0].0, "GET");
        assert_eq!(captured[0].1, "/api/v1/model-providers");
        assert!(captured[0].2.is_none());
        assert_eq!(captured[1].0, "POST");
        assert_eq!(captured[1].1, "/api/v1/model-providers/resolve");
        assert_eq!(captured[1].2.as_ref().unwrap(), &forwarded_body);
    }

    #[test]
    fn model_provider_payloads_reject_non_whitelisted_fields_types_and_bounds_before_http() {
        let valid = resolve_request();
        let with = |key: &str, value: Value| {
            let mut body = valid.clone();
            body[key] = value;
            body
        };
        let without = |key: &str| {
            let mut body = valid.clone();
            body.as_object_mut().unwrap().remove(key);
            body
        };
        let invalid = MODEL_PROVIDER_PAYLOAD_INVALID;
        let long = "openai/".to_owned() + &"a".repeat(154);
        assert_eq!(long.len(), 161);
        let nine: Vec<String> = (0..9).map(|i| format!("openai/m{i}")).collect();
        let mut too_many = valid.clone();
        too_many["fallback_mode"] = json!("explicit");
        too_many["fallback"] = json!(nine);
        let mut fallback_null = valid.clone();
        fallback_null["fallback_mode"] = json!("explicit");
        fallback_null["fallback"] = Value::Null;
        let mut fallback_string = valid.clone();
        fallback_string["fallback_mode"] = json!("explicit");
        fallback_string["fallback"] = json!("anthropic/claude-sonnet-4-5");
        let mut fallback_object = valid.clone();
        fallback_object["fallback_mode"] = json!("explicit");
        fallback_object["fallback"] = json!([{"model_id": "anthropic/claude-sonnet-4-5"}]);
        let mut fallback_number = valid.clone();
        fallback_number["fallback_mode"] = json!("explicit");
        fallback_number["fallback"] = json!([7]);
        let mut fallback_bad_item = valid.clone();
        fallback_bad_item["fallback_mode"] = json!("explicit");
        fallback_bad_item["fallback"] = json!(["anthropic/claude-sonnet-4-5", "bad-id"]);
        let mut fallback_long = valid.clone();
        fallback_long["fallback_mode"] = json!("explicit");
        fallback_long["fallback"] = json!([long.clone()]);
        let mut model_long = valid.clone();
        model_long["model"] = json!(long.clone());

        let cases: Vec<(&str, Value)> = vec![
            // outer envelope: only `body` allowed; no url/endpoint/headers/extra keys.
            (
                "outer url",
                json!({"body": valid.clone(), "url": "http://127.0.0.1/private"}),
            ),
            (
                "outer endpoint",
                json!({"body": valid.clone(), "endpoint": "http://127.0.0.1/private"}),
            ),
            (
                "outer headers",
                json!({"body": valid.clone(), "headers": {"x": "y"}}),
            ),
            (
                "outer extra key",
                json!({"body": valid.clone(), "route": "/api/v1/model-providers"}),
            ),
            ("missing body", json!({})),
            ("body array", json!({"body": []})),
            ("body null", json!({"body": null})),
            ("body string", json!({"body": "answer"})),
            // inner body whitelist and enums
            (
                "body allow_fallback",
                json!({"body": with("allow_fallback", json!(true))}),
            ),
            (
                "body url",
                json!({"body": with("url", json!("http://127.0.0.1/private"))}),
            ),
            (
                "body endpoint",
                json!({"body": with("endpoint", json!("http://127.0.0.1/private"))}),
            ),
            (
                "body headers",
                json!({"body": with("headers", json!({"x": "y"}))}),
            ),
            ("body sql", json!({"body": with("sql", json!("SELECT 1"))})),
            ("body extra", json!({"body": with("extra", json!(1))})),
            ("missing purpose", json!({"body": without("purpose")})),
            ("missing lane", json!({"body": without("lane")})),
            (
                "unknown purpose",
                json!({"body": with("purpose", json!("transcribe"))}),
            ),
            (
                "null purpose",
                json!({"body": with("purpose", Value::Null)}),
            ),
            (
                "numeric purpose",
                json!({"body": with("purpose", json!(7))}),
            ),
            (
                "unknown lane",
                json!({"body": with("lane", json!("turbo"))}),
            ),
            ("null lane", json!({"body": with("lane", Value::Null)})),
            ("numeric lane", json!({"body": with("lane", json!(1))})),
            // model: null allowed, everything else must be a bounded ModelId string
            ("model number", json!({"body": with("model", json!(7))})),
            ("model empty", json!({"body": with("model", json!(""))})),
            (
                "model no slash",
                json!({"body": with("model", json!("gpt-5"))}),
            ),
            (
                "model uppercase provider",
                json!({"body": with("model", json!("OpenAI/gpt-5"))}),
            ),
            (
                "model space",
                json!({"body": with("model", json!("openai/gpt 5"))}),
            ),
            (
                "model trailing slash",
                json!({"body": with("model", json!("openai/"))}),
            ),
            ("model 161 chars", json!({"body": model_long})),
            // fallback_mode: none/explicit only; null and other strings refused
            (
                "fallback_mode auto",
                json!({"body": with("fallback_mode", json!("auto"))}),
            ),
            (
                "fallback_mode null",
                json!({"body": with("fallback_mode", Value::Null)}),
            ),
            (
                "fallback_mode number",
                json!({"body": with("fallback_mode", json!(7))}),
            ),
            (
                "fallback_mode empty",
                json!({"body": with("fallback_mode", json!(""))}),
            ),
            // fallback: array of <=8 bounded ModelId strings; null/other types refused
            ("fallback null", json!({"body": fallback_null})),
            ("fallback string", json!({"body": fallback_string})),
            ("fallback object item", json!({"body": fallback_object})),
            ("fallback number item", json!({"body": fallback_number})),
            (
                "fallback null item",
                json!({"body": {"purpose": "answer", "lane": "deep", "fallback_mode": "explicit", "fallback": [null]}}),
            ),
            ("fallback bad item", json!({"body": fallback_bad_item})),
            ("fallback long item", json!({"body": fallback_long})),
            ("fallback nine items", json!({"body": too_many})),
        ];

        // A bound-but-never-accepted loopback listener proves no connection is opened for a
        // refused payload: all refusals must come from `route` before execute builds a client.
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        // A non-object payload never even becomes a `Request`: the envelope boundary refuses it.
        for operation in ["model_provider_resolve", "model_providers_list"] {
            assert!(
                serde_json::from_value::<Request>(json!({"operation": operation, "payload": []}))
                    .is_err(),
                "{operation}: non-object payload must be refused at the envelope boundary"
            );
        }
        for (label, payload) in cases {
            // The domain serializer can only observe the whitelisted body; assert the route-level
            // message and the absence of any connection for every negative case.
            let error = execute(
                port,
                "synthetic-host-token",
                request("model_provider_resolve", payload.clone()),
            )
            .err()
            .unwrap_or_else(|| panic!("{label}: expected a preflight refusal"));
            assert_eq!(error, invalid, "{label}");
        }
        // `model_providers_list` accepts an empty payload object only.
        for (label, payload) in [
            ("list url", json!({"url": "http://127.0.0.1/private"})),
            (
                "list endpoint",
                json!({"endpoint": "http://127.0.0.1/private"}),
            ),
            ("list headers", json!({"headers": {"x": "y"}})),
            ("list body", json!({"body": {}})),
            (
                "list query",
                json!({"query": {"purpose": "answer", "lane": "deep"}}),
            ),
        ] {
            let error = execute(
                port,
                "synthetic-host-token",
                request("model_providers_list", payload),
            )
            .err()
            .unwrap_or_else(|| panic!("{label}: expected a preflight refusal"));
            assert_eq!(error, "CORE_COMMAND_PAYLOAD_EMPTY_REQUIRED", "{label}");
        }
        assert!(
            listener.accept().is_err(),
            "no refused model-provider payload may open a TCP connection"
        );

        // The resolve envelope is also bounded: an oversized (but whitelisted) body stops before HTTP.
        let mut oversized = valid.clone();
        oversized["fallback_mode"] = json!("explicit");
        let mut huge = Vec::new();
        for _ in 0..9 {
            huge.push("openai/".to_owned() + &"a".repeat(153));
        }
        // 9 items is refused by the maxItems rule; build a <=8 item body near the 16 KiB limit
        // by using 8 maximal ModelIds (8 * 165 bytes) — still below the limit, so a real giant
        // body is assembled via `request_byte_limit` directly.
        let _ = huge;
        assert_eq!(request_byte_limit(&Operation::ModelProviderResolve), 16_384);
        assert_eq!(
            transport_timeout(&Operation::ModelProviderResolve).as_secs(),
            30
        );
        let mut eight = Vec::new();
        for _ in 0..8 {
            eight.push("openai/".to_owned() + &"a".repeat(153));
        }
        oversized["fallback"] = json!(eight);
        assert!(route(&request(
            "model_provider_resolve",
            json!({"body": oversized})
        ))
        .is_ok());
        // A syntactically valid but oversized payload cannot fit the whitelist anyway: the largest
        // possible route-accepted body is far below 16 KiB, so no body-size refusal is reachable
        // through the whitelist; the limit is a defensive transport ceiling.
    }
}

fn validate_export_binding(payload: &Value) -> Result<(), String> {
    let values = payload.as_object().ok_or("CORE_EXPORT_BINDING_INVALID")?;
    if values.keys().any(|key| {
        !matches!(
            key.as_str(),
            "document_id" | "format" | "expected_version" | "expected_content_sha256"
        )
    }) {
        return Err("CORE_EXPORT_BINDING_INVALID".into());
    }
    id(payload, "document_id")?;
    let version = payload["expected_version"]
        .as_u64()
        .filter(|v| *v > 0 && *v <= 9_007_199_254_740_991);
    let sha = payload["expected_content_sha256"].as_str().filter(|s| {
        s.len() == 64
            && s.bytes()
                .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
    });
    if version.is_none()
        || sha.is_none()
        || !matches!(
            payload["format"].as_str(),
            Some("markdown" | "obsidian" | "canvas")
        )
    {
        return Err("CORE_EXPORT_BINDING_INVALID".into());
    }
    Ok(())
}

/// The second Core read must still match the user's selected snapshot before any disk write.
pub fn save_export_for_request(
    root: &std::path::Path,
    reply: &Reply,
    payload: &Value,
) -> Result<Value, String> {
    validate_export_binding(payload)?;
    if reply.status != 200 {
        return Err("CORE_EXPORT_UNAVAILABLE".into());
    }
    let files = reply.body["files"]
        .as_array()
        .ok_or("CORE_EXPORT_INVALID")?;
    let manifests: Vec<_> = files
        .iter()
        .filter(|f| f["path"] == "manifest.json")
        .collect();
    if manifests.len() != 1 {
        return Err("CORE_EXPORT_INVALID".into());
    }
    let manifest: Value = serde_json::from_str(
        manifests[0]["content"]
            .as_str()
            .ok_or("CORE_EXPORT_INVALID")?,
    )
    .map_err(|_| "CORE_EXPORT_INVALID")?;
    let selected = &manifest["document"];
    let schema = if payload["format"] == "canvas" {
        "archeaxis-canvas-export/v1"
    } else {
        "archeaxis-document-export-1"
    };
    if manifest["schema"] != schema
        || !selected.is_object()
        || reply.body["document_id"] != payload["document_id"]
        || selected["document_id"] != payload["document_id"]
        || reply.body["version"] != payload["expected_version"]
        || selected["version"] != payload["expected_version"]
        || selected["content_sha256"] != payload["expected_content_sha256"]
        || reply.body["format"] != payload["format"]
        || reply.body["source_revision"] != selected["source_revision"]
    {
        return Err("CORE_EXPORT_SNAPSHOT_CHANGED".into());
    }
    // The projection digest describes the original text projection, not the
    // complete Markdown/Obsidian export (which also contains provenance).
    use sha2::{Digest, Sha256};
    let (content_path, digest_field) = if payload["format"] == "canvas" {
        ("document.canvas", "canvas_sha256")
    } else {
        ("document.md", "markdown_sha256")
    };
    let content: Vec<_> = files
        .iter()
        .filter(|file| file["path"] == content_path)
        .collect();
    if content.len() != 1 {
        return Err("CORE_EXPORT_INVALID".into());
    }
    let bytes = content[0]["content"]
        .as_str()
        .ok_or("CORE_EXPORT_INVALID")?
        .as_bytes();
    // An older Core without the full Markdown digest cannot be trusted for
    // this native save. Existing exports are not read or rewritten here.
    if digest_field == "markdown_sha256" && manifest[digest_field].as_str().is_none() {
        return Err("CORE_EXPORT_CONTENT_HASH_REQUIRED".into());
    }
    if manifest[digest_field] != format!("{:x}", Sha256::digest(bytes)) {
        return Err("CORE_EXPORT_CONTENT_CHANGED".into());
    }
    save_export(root, reply, &manifest)
}

fn verified_export_resources(
    body: &Value,
    manifest: &Value,
    canvas: Option<&str>,
) -> Result<Vec<(String, Vec<u8>)>, String> {
    use archeaxis_contracts::canvas_export::{
        conflicting_paths, valid_resource_path, MAX_RESOURCES, MAX_RESOURCE_BYTES,
    };
    use base64::{engine::general_purpose::STANDARD, Engine};
    use sha2::{Digest, Sha256};
    use std::collections::BTreeSet;
    let invalid = "CORE_EXPORT_BOUND_FILES_INVALID";
    let Some(resources) = body.get("resources") else {
        if manifest.get("bound_dependencies").is_some()
            || manifest.get("dependency_omissions").is_some()
        {
            return Err(invalid.into());
        }
        return Ok(Vec::new());
    };
    let resources = resources
        .as_array()
        .filter(|r| r.len() <= MAX_RESOURCES)
        .ok_or(invalid)?;
    let metadata = manifest["bound_dependencies"]
        .as_array()
        .filter(|m| m.len() == resources.len())
        .ok_or(invalid)?;
    if !manifest["dependency_omissions"].is_array() {
        return Err(invalid.into());
    }
    let canvas = canvas
        .map(serde_json::from_str::<Value>)
        .transpose()
        .map_err(|_| invalid)?;
    let declared: BTreeSet<_> = canvas
        .as_ref()
        .and_then(|value| value["nodes"].as_array())
        .into_iter()
        .flatten()
        .filter_map(|node| {
            let path = match node["type"].as_str()? {
                "file" => node["file"].as_str()?,
                "group" => node["background"]
                    .as_str()
                    .filter(|path| path.to_ascii_lowercase().ends_with(".png"))?,
                _ => return None,
            };
            valid_resource_path(path).then_some(path)
        })
        .collect();
    let collisions = if canvas.is_some() {
        conflicting_paths(declared.iter().copied())
    } else {
        conflicting_paths(
            resources
                .iter()
                .filter_map(|entry| entry["path"].as_str())
                .chain(["document.md"]),
        )
    };
    let mut seen = BTreeSet::new();
    let mut verified = Vec::new();
    let mut remaining = MAX_RESOURCE_BYTES;
    for (resource, member) in resources.iter().zip(metadata) {
        let path = resource["path"]
            .as_str()
            .filter(|path| {
                valid_resource_path(path)
                    && (canvas.is_none() || declared.contains(path))
                    && (canvas.is_some() || *path != "document.md")
                    && !collisions.contains(path)
                    && seen.insert(*path)
            })
            .ok_or(invalid)?;
        let len = member["byte_length"]
            .as_u64()
            .filter(|len| *len <= remaining as u64)
            .ok_or(invalid)? as usize;
        let encoded = resource["content_base64"]
            .as_str()
            .filter(|data| data.len() == len.div_ceil(3) * 4)
            .ok_or(invalid)?;
        let bytes = STANDARD.decode(encoded).map_err(|_| invalid)?;
        if member["path"] != path
            || bytes.len() != len
            || member["sha256"] != format!("{:x}", Sha256::digest(&bytes))
        {
            return Err(invalid.into());
        }
        remaining -= len;
        verified.push((path.to_owned(), bytes));
    }
    Ok(verified)
}

fn save_export(root: &std::path::Path, reply: &Reply, manifest: &Value) -> Result<Value, String> {
    if reply.status != 200 {
        return Err("CORE_EXPORT_UNAVAILABLE".into());
    }
    let document = id(&reply.body, "document_id")?;
    let format = reply.body["format"]
        .as_str()
        .filter(|v| matches!(*v, "markdown" | "obsidian" | "canvas"))
        .ok_or("CORE_EXPORT_INVALID")?;
    let version = reply.body["version"]
        .as_u64()
        .filter(|v| *v > 0)
        .ok_or("CORE_EXPORT_INVALID")?;
    let files = reply.body["files"]
        .as_array()
        .filter(|v| v.len() == 2)
        .ok_or("CORE_EXPORT_INVALID")?;
    let content_name = if format == "canvas" {
        "document.canvas"
    } else {
        "document.md"
    };
    for name in [content_name, "manifest.json"] {
        if files.iter().filter(|file| file["path"] == name).count() != 1 {
            return Err("CORE_EXPORT_INVALID".into());
        }
    }
    for file in files {
        let media = if file["path"] == "document.md" {
            "text/markdown"
        } else {
            "application/json"
        };
        if file["media_type"] != media {
            return Err("CORE_EXPORT_INVALID".into());
        }
        if file["content"]
            .as_str()
            .is_none_or(|v| v.len() > 24 * 1024 * 1024)
        {
            return Err("CORE_EXPORT_INVALID".into());
        }
    }
    let resources = if format == "canvas" {
        let canvas = files
            .iter()
            .find(|file| file["path"] == content_name)
            .unwrap();
        verified_export_resources(&reply.body, manifest, canvas["content"].as_str())?
    } else if format == "markdown" {
        verified_export_resources(&reply.body, manifest, None)?
    } else {
        if reply.body.get("resources").is_some() {
            return Err("CORE_EXPORT_BOUND_FILES_INVALID".into());
        }
        Vec::new()
    };
    let mut random = [0u8; 8];
    getrandom::fill(&mut random).map_err(|_| "CORE_EXPORT_UNAVAILABLE")?;
    let suffix: String = random.iter().map(|value| format!("{value:02x}")).collect();
    let parent = format!("exports/{document}/{format}");
    let relative = format!("{parent}/v{version}-{suffix}");
    let mut directory = root.to_path_buf();
    reject_link(&directory)?;
    for part in parent.split('/') {
        directory.push(part);
        if !directory.exists() {
            match std::fs::create_dir(&directory) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
                Err(_) => return Err("CORE_EXPORT_DIRECTORY_FAILED".into()),
            }
        }
        reject_link(&directory)?;
    }
    let pending = tempfile::Builder::new()
        .prefix(".pending-")
        .tempdir_in(&directory)
        .map_err(|_| "CORE_EXPORT_DIRECTORY_FAILED")?;
    reject_link(pending.path())?;
    let all_files = files
        .iter()
        .map(|file| {
            (
                file["path"].as_str().unwrap(),
                file["content"].as_str().unwrap().as_bytes(),
            )
        })
        .chain(
            resources
                .iter()
                .map(|(path, bytes)| (path.as_str(), bytes.as_slice())),
        );
    let mut names = Vec::new();
    for (path, bytes) in all_files {
        write_export_file(pending.path(), path, bytes)?;
        names.push(path);
    }
    let target = directory.join(format!("v{version}-{suffix}"));
    if std::fs::symlink_metadata(&target).is_ok() {
        return Err("CORE_EXPORT_DIRECTORY_FAILED".into());
    }
    std::fs::rename(pending.path(), target).map_err(|_| "CORE_EXPORT_DIRECTORY_FAILED")?;
    let mut receipt = serde_json::json!({"directory":relative,"files":names,"document_id":document,"version":version,"format":format});
    if manifest["bound_dependencies"].is_array() {
        let report_key = if format == "canvas" {
            "canvas_dependency_report"
        } else {
            "markdown_dependency_report"
        };
        receipt[report_key] = serde_json::json!({
            "bound_dependencies":manifest["bound_dependencies"],
            "dependency_omissions":manifest["dependency_omissions"],
            "loss":manifest["loss"],
        });
    }
    Ok(receipt)
}

fn write_export_file(root: &std::path::Path, path: &str, bytes: &[u8]) -> Result<(), String> {
    let mut directory = root.to_path_buf();
    let (parents, name) = path.rsplit_once('/').unwrap_or(("", path));
    for component in parents.split('/').filter(|value| !value.is_empty()) {
        directory.push(component);
        if !directory.exists() {
            std::fs::create_dir(&directory).map_err(|_| "CORE_EXPORT_DIRECTORY_FAILED")?;
        }
        reject_link(&directory)?;
    }
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(directory.join(name))
        .map_err(|_| "CORE_EXPORT_WRITE_FAILED")?;
    use std::io::Write;
    file.write_all(bytes)
        .and_then(|_| file.sync_all())
        .map_err(|_| "CORE_EXPORT_WRITE_FAILED".into())
}

fn reject_link(path: &std::path::Path) -> Result<(), String> {
    let meta = std::fs::symlink_metadata(path).map_err(|_| "CORE_EXPORT_DIRECTORY_FAILED")?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return Err("CORE_EXPORT_LINK_REJECTED".into());
        }
    }
    if !meta.is_dir() || meta.file_type().is_symlink() {
        return Err("CORE_EXPORT_LINK_REJECTED".into());
    }
    Ok(())
}

/// How long the host waits for the Core before aborting the request.
///
/// A client timeout shorter than the operation's own bound aborts the transport while the Core is
/// still working, so the durable result arrives after the UI has already reported failure.
fn transport_timeout(operation: &Operation) -> std::time::Duration {
    if let Some(provider) = providers::endpoint(operation) {
        return provider.timeout;
    }
    std::time::Duration::from_secs(match operation {
        // The owned worker permits 120 seconds plus 20 seconds for bounded
        // transport cleanup; keep a finite margin for durable readback.
        Operation::DocumentCheckExecute | Operation::ModelConfigurationProbe => 160,
        Operation::MachineAnswer
        | Operation::MaterialQuestion
        | Operation::ConversationRequest
        | Operation::PublicResearchSearch => 135,
        Operation::MachineRetest => 135,
        // Core semantic ranking has a 90 second overall bound; retain transport margin.
        Operation::SemanticSearch => 135,
        Operation::WorkspaceBackup => 120,
        Operation::ProjectHandoffPreview | Operation::ProjectHandoffSnapshot => 3,
        // The Core caps a job deadline at 300 seconds and the reader polls for 310; real media
        // jobs run past both, so the transport must outlive them.
        Operation::JobExecute => 320,
        Operation::CourseFromKnowledge
        | Operation::CourseRender
        | Operation::CourseLessonSnapshotSave => 60,
        _ => 30,
    })
}

fn request_byte_limit(operation: &Operation) -> usize {
    if let Some(provider) = providers::endpoint(operation) {
        provider.request_bytes
    } else if matches!(operation, Operation::LearningProviderAnswerDraftWrite) {
        24_576
    } else if matches!(operation, Operation::MobileMaterials) {
        // The 12 MiB wire must survive its own base64 transport byte-for-byte.
        16 * 1024 * 1024 + 4096
    } else if matches!(
        operation,
        Operation::ProjectHandoffPreview
            | Operation::ProjectHandoffSnapshot
            | Operation::PersonalResourcesQuery
            | Operation::PersonalResourcesPreview
            | Operation::PersonalResourcesOrganize
    ) {
        65_536
    } else if matches!(operation, Operation::DocumentPackageImport) {
        // 8 MiB originals can occupy 32 MiB as JSON byte arrays, plus bounded
        // package metadata and the import request envelope.
        40 * 1024 * 1024 + 65_536
    } else if matches!(
        operation,
        Operation::SourceImport | Operation::IngestMemberImport
    ) {
        90 * 1024 * 1024
    } else if matches!(operation, Operation::PublicResearchEgressGrant) {
        8_192
    } else if matches!(operation, Operation::PublicResearchEgressRevoke) {
        2_048
    } else if matches!(
        operation,
        Operation::ModelConfigurationProbe | Operation::ModelConfigurationProbeCancel
    ) {
        2048
    } else if matches!(operation, Operation::ModelProviderResolve) {
        // purpose/lane + model + at most eight bounded ModelIds: a strict 16 KiB envelope.
        16_384
    } else if matches!(
        operation,
        Operation::LayoutWrite
            | Operation::LayoutRecover
            | Operation::UiStateWrite
            | Operation::UiStateClearSaved
            | Operation::UiStateClearMachine
            | Operation::UiStateMachineStatus
            | Operation::UiStateCancelMachine
            | Operation::UiStateClearJob
            | Operation::UiStateRecover
    ) {
        1_100_000
    } else {
        8 * 1024 * 1024
    }
}
fn response_byte_limit(operation: &Operation) -> usize {
    if matches!(operation, Operation::ModelConfigurationProbe) {
        8 * 1024 * 1024
    } else if matches!(operation, Operation::ModelConfigurationProbeCancel) {
        4096
    } else if matches!(operation, Operation::ProjectHandoffPreview) {
        65_536
    } else if matches!(operation, Operation::SourceOriginal) {
        90 * 1024 * 1024
    } else if matches!(
        operation,
        Operation::DocumentPackageExport | Operation::DocumentExportSave
    ) {
        40 * 1024 * 1024
    } else {
        24 * 1024 * 1024
    }
}

#[test]
fn personal_resource_routes_are_finite_and_scoped() {
    for action in ["query", "preview", "organize"] {
        let name = format!("personal_resources_{action}");
        let request: Request = serde_json::from_value(serde_json::json!({
            "operation":name,"payload":{"body":{"workspace_id":"test"}}
        }))
        .unwrap();
        let (method, path, _) = route(&request).unwrap();
        assert_eq!(method, "POST");
        assert_eq!(path, format!("/api/v1/personal-resources/{action}"));
        assert_eq!(request_byte_limit(&request.operation), 65536);
        for payload in [
            serde_json::json!({}),
            serde_json::json!({"body":null}),
            serde_json::json!({"body":{},"other":1}),
        ] {
            let request: Request = serde_json::from_value(serde_json::json!({
                "operation":name,"payload":payload
            }))
            .unwrap();
            assert!(route(&request).is_err());
        }
    }
}

#[test]
fn course_deadlines_are_independent_of_model_identity() {
    assert_eq!(
        transport_timeout(&Operation::CourseOpenmaicSceneGenerate).as_secs(),
        830
    );
    assert_eq!(
        transport_timeout(&Operation::CourseOpenmaicOutlineGenerate).as_secs(),
        210
    );
}

pub fn execute(port: u16, token: &str, request: Request) -> Result<Reply, String> {
    let (method, path, body) = route(&request)?;
    if let Some(ref body) = body {
        if serde_json::to_vec(body)
            .map_err(|_| "CORE_COMMAND_BODY_INVALID")?
            .len()
            > request_byte_limit(&request.operation)
        {
            return Err("CORE_COMMAND_BODY_TOO_LARGE".into());
        }
    }
    let client = reqwest::blocking::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(transport_timeout(&request.operation))
        .build()
        .map_err(|_| "CORE_TRANSPORT_UNAVAILABLE")?;
    let mut builder = client
        .request(
            method.parse().map_err(|_| "CORE_COMMAND_INVALID")?,
            format!("http://127.0.0.1:{port}{path}"),
        )
        .header("X-ArcheAxis-Launch-Token", token);
    if matches!(request.operation, Operation::JobExecute) {
        builder = builder.header("idempotency-key", execution_request_id(&request.payload)?);
    }
    if let Some(body) = body {
        builder = builder.json(&body);
    }
    let response = builder.send().map_err(|_| "CORE_TRANSPORT_FAILED")?;
    let status = response.status().as_u16();
    let response_limit = response_byte_limit(&request.operation);
    let mut bytes = Vec::new();
    response
        .take(response_limit as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "CORE_RESPONSE_FAILED")?;
    if bytes.len() > response_limit {
        return Err("CORE_RESPONSE_TOO_LARGE".into());
    }
    let private_provider_response = providers::endpoint(&request.operation).is_some();
    let body = if bytes.is_empty() && !private_provider_response {
        Value::Null
    } else if private_provider_response {
        // Worker/source text may be sensitive. Never echo a malformed Core
        // response as a fallback message for these provider operations. Keep
        // the HTTP status for an error so callers can distinguish a 4xx/5xx.
        match serde_json::from_slice::<Value>(&bytes) {
            Ok(value) if value.is_object() => value,
            _ if status >= 400 => serde_json::json!({"code":"CORE_PROVIDER_RESPONSE_INVALID"}),
            _ => return Err("CORE_PROVIDER_RESPONSE_INVALID".into()),
        }
    } else {
        serde_json::from_slice(&bytes)
            .unwrap_or_else(|_| serde_json::json!({"message":String::from_utf8_lossy(&bytes)}))
    };
    Ok(Reply { status, body })
}

#[cfg(test)]
mod mobile_material_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn no_unscoped_admission_or_caller_transport_choices() {
        let req = |payload| Request {
            operation: Operation::MobileMaterials,
            payload,
        };
        let scope = json!({"workspace_id":"a".repeat(32),"restore_epoch":"initial","generation":"b".repeat(32)});
        let issue = json!({"action":"issue","scope":scope});
        for body in [
            json!({"action":"status"}),
            json!({"action":"status","before":12}),
            issue.clone(),
            json!({"action":"receive","scope":scope,"wire_base64":"e30="}),
            json!({"action":"admit","scope":scope,"operation_id":"f".repeat(32),"request_sha256":"0".repeat(64)}),
        ] {
            assert_eq!(
                route(&req(json!({"body":body}))).unwrap(),
                ("POST", "/api/v1/mobile/materials".into(), Some(body))
            );
        }
        for value in [
            json!({}),
            json!({"body":issue,"port":1}),
            json!({"body":{"action":"status","before":0}}),
            json!({"body":{"action":"issue","scope":null}}),
            json!({"body":{"action":"admit","scope":scope}}),
            json!({"body":{"action":"revoke","scope":scope,"actor":"human"}}),
            json!({"body":{"action":"receive","scope":scope,"wire_base64":"file:///x"}}),
            json!({"body":{"action":"execute","scope":scope}}),
        ] {
            assert!(route(&req(value)).is_err());
        }
        assert_eq!(
            request_byte_limit(&Operation::MobileMaterials),
            16 * 1024 * 1024 + 4096
        );
        assert_eq!(
            request_byte_limit(&Operation::ReadingPlaceWrite),
            8 * 1024 * 1024
        );
    }
}

#[cfg(test)]
mod v3_cancel_and_canvas_native {
    use super::*;
    use serde_json::json;

    fn binding(format: &str) -> Value {
        json!({"document_id":"doc_canvas_native","format":format,"expected_version":2,"expected_content_sha256":"a".repeat(64)})
    }
    fn export(format: &str) -> Reply {
        let canvas = format == "canvas";
        let document = json!({"document_id":"doc_canvas_native","version":2,"content_sha256":"a".repeat(64),"source_revision":"b".repeat(64)});
        use sha2::{Digest, Sha256};
        let mut manifest = json!({"schema":if canvas {"archeaxis-canvas-export/v1"} else {"archeaxis-document-export-1"},"document":document,
            "canvas_sha256":format!("{:x}",Sha256::digest(b"{\"nodes\":[],\"edges\":[]}"))});
        if !canvas {
            manifest["projection_sha256"] = json!(format!("{:x}", Sha256::digest(b"synthetic projection")));
            manifest["markdown_sha256"] = json!(format!("{:x}", Sha256::digest(b"synthetic export")));
        }
        Reply {
            status: 200,
            body: json!({"document_id":"doc_canvas_native","version":2,"format":format,"source_revision":"b".repeat(64),
            "files":[{"path":if canvas {"document.canvas"} else {"document.md"},"media_type":if canvas {"application/json"} else {"text/markdown"},"content":if canvas {"{\"nodes\":[],\"edges\":[]}"} else {"synthetic export"}},
            {"path":"manifest.json","media_type":"application/json","content":manifest.to_string()}]}),
        }
    }
    #[test]
    fn explicit_cancel_has_its_own_bounded_fixed_route_and_never_accepts_transport_overrides() {
        let request = |payload| Request {
            operation: Operation::LearningDeeptutorQuestionTurnCancel,
            payload,
        };
        let body = json!({"create_request_id":"original_request"});
        let command = request(json!({"body":body}));
        assert_eq!(
            route(&command).unwrap(),
            (
                "POST",
                "/api/v1/learning/deeptutor/question-turn/cancel".to_owned(),
                Some(body)
            )
        );
        assert_eq!(transport_timeout(&command.operation).as_secs(), 30);
        assert_eq!(request_byte_limit(&command.operation), 65_536);
        for invalid in [
            json!({}),
            json!({"body":null}),
            json!({"body":{},"url":"https://example.invalid"}),
            json!({"body":{},"actor":"machine"}),
        ] {
            assert!(route(&request(invalid)).is_err());
        }
        assert!(
            matches!(execute(0,"unused-synthetic",request(json!({"body":{"padding":"x".repeat(65_536)}}))),Err(reason) if reason=="CORE_COMMAND_BODY_TOO_LARGE")
        );
    }
    #[test]
    fn export_snapshot_mismatch_refuses_before_any_disk_output_for_all_formats() {
        for format in ["markdown", "obsidian", "canvas"] {
            for field in [
                "document_id",
                "expected_version",
                "expected_content_sha256",
                "format",
            ] {
                let root = tempfile::tempdir().unwrap();
                let mut selected = binding(format);
                selected[field] = match field {
                    "expected_version" => json!(1),
                    "expected_content_sha256" => json!("c".repeat(64)),
                    "format" => json!(if format == "canvas" {
                        "markdown"
                    } else {
                        "canvas"
                    }),
                    _ => json!("doc_other"),
                };
                assert_eq!(
                    save_export_for_request(root.path(), &export(format), &selected).unwrap_err(),
                    "CORE_EXPORT_SNAPSHOT_CHANGED"
                );
                assert!(!root.path().join("exports").exists());
            }
            let command = Request {
                operation: Operation::DocumentExportSave,
                payload: binding(format),
            };
            assert!(route(&command).unwrap().1.ends_with(
                &if matches!(format, "canvas" | "markdown") {
                    format!("?format={format}&include_bound_files=true")
                } else {
                    format!("?format={format}")
                }
            ));
            assert!(route(&Request {
                operation: Operation::DocumentExport,
                payload: json!({"document_id":"doc_canvas_native","format":format})
            })
            .unwrap()
            .1
            .ends_with(&format!("?format={format}")));
            assert!(route(&Request {
                operation: Operation::DocumentExportSave,
                payload: json!({"document_id":"doc_canvas_native","format":format})
            })
            .is_err());
        }
    }
    #[test]
    fn markdown_and_obsidian_native_save_requires_complete_content_digest() {
        for format in ["markdown", "obsidian"] {
            let root = tempfile::tempdir().unwrap();
            let saved = save_export_for_request(root.path(), &export(format), &binding(format)).unwrap();
            let directory = root.path().join(saved["directory"].as_str().unwrap());
            assert_eq!(std::fs::read(directory.join("document.md")).unwrap().as_slice(), b"synthetic export");
            let manifest: Value = serde_json::from_slice(
                &std::fs::read(directory.join("manifest.json")).unwrap(),
            ).unwrap();
            assert_ne!(manifest["markdown_sha256"], manifest["projection_sha256"]);

            let root = tempfile::tempdir().unwrap();
            let mut reply = export(format);
            reply.body["files"][0]["content"] = json!("changed export body");
            assert_eq!(
                save_export_for_request(root.path(), &reply, &binding(format)).unwrap_err(),
                "CORE_EXPORT_CONTENT_CHANGED"
            );
            assert!(!root.path().join("exports").exists());

            for missing in [true, false] {
                let root = tempfile::tempdir().unwrap();
                let mut reply = export(format);
                let mut manifest: Value = serde_json::from_str(
                    reply.body["files"][1]["content"].as_str().unwrap(),
                ).unwrap();
                if missing {
                    manifest.as_object_mut().unwrap().remove("markdown_sha256");
                } else {
                    manifest["markdown_sha256"] = json!("0".repeat(64));
                }
                reply.body["files"][1]["content"] = json!(manifest.to_string());
                assert_eq!(
                    save_export_for_request(root.path(), &reply, &binding(format)).unwrap_err(),
                    if missing {"CORE_EXPORT_CONTENT_HASH_REQUIRED"} else {"CORE_EXPORT_CONTENT_CHANGED"}
                );
                assert!(!root.path().join("exports").exists());
            }
        }
    }
    #[test]
    fn canvas_export_writes_only_its_two_files_and_rejects_mixed_paths_or_media_before_writing() {
        let root = tempfile::tempdir().unwrap();
        let receipt =
            save_export_for_request(root.path(), &export("canvas"), &binding("canvas")).unwrap();
        assert_eq!(
            receipt["files"],
            json!(["document.canvas", "manifest.json"])
        );
        let directory = root.path().join(receipt["directory"].as_str().unwrap());
        assert_eq!(
            std::fs::read_to_string(directory.join("document.canvas")).unwrap(),
            "{\"nodes\":[],\"edges\":[]}"
        );
        assert_eq!(std::fs::read_dir(&directory).unwrap().count(), 2);
        for (field, value) in [
            ("path", "../outside"),
            ("path", "document.md"),
            ("path", "manifest.json"),
            ("media_type", "text/html"),
        ] {
            let root = tempfile::tempdir().unwrap();
            let mut reply = export("canvas");
            reply.body["files"][0][field] = json!(value);
            assert!(save_export_for_request(root.path(), &reply, &binding("canvas")).is_err());
            assert!(!root.path().join("exports").exists());
        }
    }

    #[test]
    fn canvas_export_saves_verified_bound_files_below_the_new_folder() {
        use base64::{engine::general_purpose::STANDARD, Engine};
        use sha2::{Digest, Sha256};
        let contents = [0x00, 0xba, 0xff];
        let bundle = |path: &str, group: bool| {
            let mut reply = export("canvas");
            let node = if group {
                json!({"id":"group","type":"group","background":path})
            } else {
                json!({"id":"file","type":"file","file":path})
            };
            let canvas = json!({"nodes":[node]}).to_string();
            let mut manifest: Value =
                serde_json::from_str(reply.body["files"][1]["content"].as_str().unwrap()).unwrap();
            manifest["canvas_sha256"] = json!(format!("{:x}", Sha256::digest(canvas.as_bytes())));
            manifest["bound_dependencies"] = json!([{"path":path,"byte_length":contents.len(),
                "sha256":format!("{:x}", Sha256::digest(contents))}]);
            manifest["dependency_omissions"] = json!([]);
            manifest["loss"] = json!([]);
            reply.body["files"][0]["content"] = json!(canvas);
            reply.body["files"][1]["content"] = json!(manifest.to_string());
            reply.body["resources"] =
                json!([{"path":path,"content_base64":STANDARD.encode(contents)}]);
            reply
        };
        let root = tempfile::tempdir().unwrap();
        let path = "assets/中文.png";
        let reply = bundle(path, false);
        let saved = save_export_for_request(root.path(), &reply, &binding("canvas")).unwrap();
        assert_eq!(
            saved["files"],
            json!(["document.canvas", "manifest.json", path])
        );
        assert_eq!(
            saved["canvas_dependency_report"]["bound_dependencies"][0]["path"],
            path
        );
        let output = root.path().join(saved["directory"].as_str().unwrap());
        assert_eq!(std::fs::read(output.join(path)).unwrap(), contents);
        assert!(output.join("manifest.json").is_file());
        let root = tempfile::tempdir().unwrap();
        let saved =
            save_export_for_request(root.path(), &bundle(path, true), &binding("canvas")).unwrap();
        let output = root.path().join(saved["directory"].as_str().unwrap());
        assert_eq!(std::fs::read(output.join(path)).unwrap(), contents);
        for path in [
            "../outside",
            "MANIFEST.JSON/asset.png",
            "AUX/note.md",
            "assets/x.png:record",
            "a//b",
        ] {
            let root = tempfile::tempdir().unwrap();
            assert_eq!(
                save_export_for_request(root.path(), &bundle(path, false), &binding("canvas"))
                    .unwrap_err(),
                "CORE_EXPORT_BOUND_FILES_INVALID"
            );
            assert!(!root.path().join("exports").exists());
        }
        let root = tempfile::tempdir().unwrap();
        assert_eq!(
            save_export_for_request(
                root.path(),
                &bundle("assets/cover.html", true),
                &binding("canvas")
            )
            .unwrap_err(),
            "CORE_EXPORT_BOUND_FILES_INVALID"
        );
        assert!(!root.path().join("exports").exists());
        let root = tempfile::tempdir().unwrap();
        let mut tampered = reply;
        tampered.body["resources"][0]["content_base64"] = json!(STANDARD.encode([1, 2, 3]));
        assert_eq!(
            save_export_for_request(root.path(), &tampered, &binding("canvas")).unwrap_err(),
            "CORE_EXPORT_BOUND_FILES_INVALID"
        );
        assert!(!root.path().join("exports").exists());
    }

    #[test]
    fn a_changed_second_canvas_response_is_rejected_before_disk_even_with_the_selected_version() {
        let root = tempfile::tempdir().unwrap();
        let mut reply = export("canvas");
        reply.body["files"][0]["content"] = json!("{\"nodes\":[],\"changed\":true}");
        assert_eq!(
            save_export_for_request(root.path(), &reply, &binding("canvas")).unwrap_err(),
            "CORE_EXPORT_CONTENT_CHANGED"
        );
        assert!(!root.path().join("exports").exists());
    }
}

#[cfg(test)]
mod deeptutor_generation_native_contract {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::time::{Duration, Instant};

    const OPERATIONS: [(&str, &str, usize, u64); 3] = [
        (
            "learning_deeptutor_question_turn",
            "/api/v1/learning/deeptutor/question-turn",
            65_536,
            300,
        ),
        (
            "learning_deeptutor_question_accept",
            "/api/v1/learning/deeptutor/question-candidates/accept",
            65_536,
            30,
        ),
        (
            "learning_deeptutor_teaching_feedback",
            "/api/v1/learning/deeptutor/teaching-feedback",
            131_072,
            95,
        ),
    ];

    fn request(operation: &str, payload: Value) -> Request {
        serde_json::from_value(serde_json::json!({"operation":operation,"payload":payload}))
            .unwrap()
    }

    #[test]
    fn deeptutor_generation_routes_require_a_single_body_and_match_core_budgets() {
        let body = serde_json::json!({"create_request_id":"synthetic-generation-request"});
        for (operation, expected_path, limit, timeout_s) in OPERATIONS {
            let command = request(operation, serde_json::json!({"body":body}));
            let (method, path, forwarded) = route(&command).unwrap();
            assert_eq!(method, "POST");
            assert_eq!(path, expected_path);
            assert_eq!(forwarded, Some(body.clone()));
            assert_eq!(request_byte_limit(&command.operation), limit);
            assert_eq!(
                transport_timeout(&command.operation),
                Duration::from_secs(timeout_s)
            );
            for invalid in [
                serde_json::json!({}),
                serde_json::json!({"body":null}),
                serde_json::json!({"body":[]}),
                serde_json::json!({"body":{},"url":"https://invalid.example/override"}),
                serde_json::json!({"body":{},"actor":"agent"}),
                serde_json::json!({"body":{},"token":"synthetic-override"}),
            ] {
                assert_eq!(
                    route(&request(operation, invalid)).unwrap_err(),
                    "CORE_COMMAND_PROVIDER_PAYLOAD_INVALID"
                );
            }
        }
    }

    #[test]
    fn deeptutor_generation_oversized_body_is_rejected_before_transport() {
        for (operation, _, limit, _) in OPERATIONS {
            let command = request(
                operation,
                serde_json::json!({"body":{"padding":"x".repeat(limit)}}),
            );
            assert!(matches!(
                execute(0, "synthetic-unused-token", command),
                Err(error) if error == "CORE_COMMAND_BODY_TOO_LARGE"
            ));
        }
    }

    // SYNTHETIC owned loopback transport only: no Core, worker, model or real credentials.
    fn exchange(operation: &str, path: &str, status: u16, response: &str) -> Result<Reply, String> {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        let path = path.to_owned();
        let response = response.to_owned();
        let body = serde_json::json!({"create_request_id":"synthetic-generation-request"});
        let expected_body = body.clone();
        let server = std::thread::spawn(move || {
            let until = Instant::now() + Duration::from_secs(5);
            let mut socket = loop {
                match listener.accept() {
                    Ok((socket, _)) => break socket,
                    Err(error)
                        if error.kind() == std::io::ErrorKind::WouldBlock
                            && Instant::now() < until =>
                    {
                        std::thread::sleep(Duration::from_millis(5));
                    }
                    Err(error) => panic!("owned generation fixture accept: {error}"),
                }
            };
            // Accepted Windows sockets can inherit the listener's nonblocking mode.
            socket.set_nonblocking(false).unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut bytes = Vec::new();
            let mut buffer = [0; 1024];
            loop {
                let count = socket.read(&mut buffer).unwrap();
                assert!(count > 0);
                bytes.extend_from_slice(&buffer[..count]);
                assert!(bytes.len() < 16_384);
                let Some(header_end) = bytes.windows(4).position(|part| part == b"\r\n\r\n") else {
                    continue;
                };
                let headers = String::from_utf8(bytes[..header_end].to_vec()).unwrap();
                let lower = headers.to_ascii_lowercase();
                let length = lower
                    .lines()
                    .find_map(|line| {
                        line.strip_prefix("content-length:")
                            .map(|value| value.trim().parse::<usize>().unwrap())
                    })
                    .unwrap();
                if bytes.len() < header_end + 4 + length {
                    continue;
                }
                assert!(headers.starts_with(&format!("POST {path} HTTP/1.1\r\n")));
                assert!(lower
                    .lines()
                    .any(|line| line == "x-archeaxis-launch-token: synthetic-owned-generation"));
                let received: Value =
                    serde_json::from_slice(&bytes[header_end + 4..header_end + 4 + length])
                        .unwrap();
                assert_eq!(received, expected_body);
                break;
            }
            let response = format!(
                "HTTP/1.1 {status} Fixture\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{response}",
                response.len()
            );
            socket.write_all(response.as_bytes()).unwrap();
        });
        let result = execute(
            port,
            "synthetic-owned-generation",
            request(operation, serde_json::json!({"body":body})),
        );
        server.join().unwrap();
        result
    }

    #[test]
    fn deeptutor_generation_native_transport_preserves_status_and_redacts_malformed_responses() {
        for (operation, path, _, _) in OPERATIONS {
            let reply = exchange(operation, path, 409, r#"{"code":"SYNTHETIC_CONFLICT"}"#).unwrap();
            assert_eq!(reply.status, 409);
            assert_eq!(reply.body, serde_json::json!({"code":"SYNTHETIC_CONFLICT"}));
            let reply = exchange(operation, path, 422, "synthetic private worker text").unwrap();
            assert_eq!(reply.status, 422);
            assert_eq!(
                reply.body,
                serde_json::json!({"code":"CORE_PROVIDER_RESPONSE_INVALID"})
            );
            assert!(matches!(
                exchange(operation, path, 201, "synthetic private worker text"),
                Err(error) if error == "CORE_PROVIDER_RESPONSE_INVALID"
            ));
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn model_probe_routes_are_saved_identity_only_and_cancel_independently() {
        let probe = serde_json::json!({"workspace_id":"a".repeat(32),"restore_epoch":"initial","revision":1,"profile_id":"synthetic","operation":"inference","request_id":"req","external_confirmed":true,"usage_confirmed":true,"feature":"text"});
        let parse = |op: &str, body: Value| {
            serde_json::from_value::<Request>(
                serde_json::json!({"operation":op,"payload":{"body":body}}),
            )
            .unwrap()
        };
        let request = parse("model_configuration_probe", probe.clone());
        let result = route(&request).unwrap();
        assert_eq!(
            result,
            (
                "POST",
                "/api/v1/model-configuration/probe".into(),
                Some(probe.clone())
            )
        );
        assert_eq!(transport_timeout(&request.operation).as_secs(), 160);
        for key in ["endpoint", "credential_ref", "prompt", "model"] {
            let mut invalid = probe.clone();
            invalid[key] = serde_json::json!("not allowed");
            assert!(route(&parse("model_configuration_probe", invalid)).is_err());
        }
        let mut inventory = probe;
        inventory["operation"] = serde_json::json!("inventory");
        assert!(route(&parse("model_configuration_probe", inventory)).is_err());
        let cancel = serde_json::json!({"request_id":"req"});
        assert_eq!(
            route(&parse("model_configuration_probe_cancel", cancel.clone())).unwrap(),
            (
                "POST",
                "/api/v1/model-configuration/probe/cancel".into(),
                Some(cancel)
            )
        );
        assert!(route(&parse(
            "model_configuration_probe_cancel",
            serde_json::json!({"request_id":"req","endpoint":"http://1.2.3.4"})
        ))
        .is_err());
    }

    use super::*;
    #[test]
    fn provider_host_routes_are_fixed_and_require_one_object_body() {
        for (operation, expected) in [
            (
                "learning_deeptutor_practice_import",
                "/api/v1/learning/deeptutor/practice-import",
            ),
            (
                "learning_deeptutor_practice_grade",
                "/api/v1/learning/deeptutor/practice-grade",
            ),
            (
                "learning_deeptutor_question_view",
                "/api/v1/learning/deeptutor/question-view",
            ),
            (
                "course_openmaic_scene_create",
                "/api/v1/courses/openmaic/scenes",
            ),
        ] {
            let request: Request = serde_json::from_value(serde_json::json!({
                "operation":operation, "payload":{"body":{"request_id":"synthetic"}}
            }))
            .unwrap();
            let (method, path, body) = route(&request).unwrap();
            assert_eq!((method, path.as_str()), ("POST", expected));
            assert_eq!(body.unwrap()["request_id"], "synthetic");
            for payload in [
                serde_json::json!({}),
                serde_json::json!({"body":null}),
                serde_json::json!({"body":[]}),
                serde_json::json!({"body":{}, "url":"http://127.0.0.1/private"}),
            ] {
                let request: Request = serde_json::from_value(serde_json::json!({
                    "operation":operation, "payload":payload
                }))
                .unwrap();
                assert_eq!(
                    route(&request).unwrap_err(),
                    "CORE_COMMAND_PROVIDER_PAYLOAD_INVALID"
                );
            }
        }
        assert_eq!(
            request_byte_limit(&Operation::LearningDeeptutorPracticeImport),
            65_536
        );
        assert_eq!(
            request_byte_limit(&Operation::LearningDeeptutorPracticeGrade),
            32_768
        );
        assert_eq!(
            request_byte_limit(&Operation::LearningDeeptutorQuestionView),
            65_536
        );
        assert_eq!(
            request_byte_limit(&Operation::CourseOpenmaicSceneCreate),
            262_144
        );
        assert!(
            transport_timeout(&Operation::LearningDeeptutorPracticeImport)
                > std::time::Duration::from_secs(60)
        );
        assert!(
            transport_timeout(&Operation::LearningDeeptutorPracticeGrade)
                > std::time::Duration::from_secs(60)
        );
        assert!(
            transport_timeout(&Operation::CourseOpenmaicSceneCreate)
                > std::time::Duration::from_secs(30)
        );
    }
    #[test]
    fn provider_learning_routes_are_finite_and_history_cursor_is_bounded() {
        for (operation, path) in [
            (
                "learning_provider_activity_create",
                "/api/v1/learning/provider-activities",
            ),
            (
                "learning_provider_attempt_start",
                "/api/v1/learning/provider-activities/a/attempts",
            ),
            (
                "learning_provider_attempt_submit",
                "/api/v1/learning/provider-activities/a/attempts/b/submit",
            ),
            (
                "learning_provider_attempt_cancel",
                "/api/v1/learning/provider-activities/a/attempts/b/cancel",
            ),
        ] {
            let request: Request=serde_json::from_value(serde_json::json!({"operation":operation,"payload":{"activity_id":"a","attempt_id":"b","body":{}}})).unwrap();
            let (method, actual, body) = route(&request).unwrap();
            assert_eq!((method, actual.as_str()), ("POST", path));
            assert!(body.is_some());
        }
        let request: Request=serde_json::from_value(serde_json::json!({"operation":"learning_provider_activity_get","payload":{"activity_id":"a","after_attempt_id":"b"}})).unwrap();
        let (method, path, body) = route(&request).unwrap();
        assert_eq!(
            (method, path.as_str()),
            (
                "GET",
                "/api/v1/learning/provider-activities/a?after_attempt_id=b"
            )
        );
        assert!(body.is_none());
        for invalid in ["../private", "bad?x=1", "bad/other"] {
            let request: Request=serde_json::from_value(serde_json::json!({"operation":"learning_provider_activity_get","payload":{"activity_id":"a","after_attempt_id":invalid}})).unwrap();
            assert!(route(&request).is_err());
        }
    }
    #[test]
    fn course_commands_and_long_learning_keys_remain_finite() {
        let course = format!("course-{}", "a".repeat(64));
        let key = format!("course:{course}:artifact:lesson-{}", "b".repeat(64));
        for operation in [
            "learning_state",
            "learning_history",
            "assessment_create",
            "assessment_get",
            "learning_reference",
        ] {
            let request = serde_json::from_value::<Request>(
                serde_json::json!({"operation":operation,"payload":{"item_key":key,"body":{}}}),
            )
            .unwrap();
            assert!(route(&request).unwrap().1.contains(&key));
            for invalid in [
                format!("{key}/private"),
                key.replace("artifact:", "artifact%3A"),
                key.replace(&"a".repeat(64), &"g".repeat(64)),
                "a".repeat(159),
                "arbitrary:colon".into(),
            ] {
                let request = serde_json::from_value::<Request>(serde_json::json!({"operation":operation,"payload":{"item_key":invalid,"body":{}}})).unwrap();
                assert!(route(&request).is_err());
            }
        }
        for (operation, method, path) in [
            (
                "course_from_knowledge",
                "POST",
                "/api/v1/courses/from-knowledge".to_owned(),
            ),
            ("course_get", "GET", format!("/api/v1/courses/{course}")),
            (
                "course_render",
                "POST",
                format!("/api/v1/courses/{course}/render"),
            ),
        ] {
            let request = serde_json::from_value::<Request>(serde_json::json!({"operation":operation,"payload":{"course_id":course,"body":{"knowledge_id":"knowledge-safe"}}})).unwrap();
            let actual = route(&request).unwrap();
            assert_eq!(actual.0, method);
            assert_eq!(actual.1, path);
        }
        assert!(id(&serde_json::json!({"source_id":key}), "source_id").is_err());
        let request = serde_json::from_value::<Request>(
            serde_json::json!({"operation":"course_get","payload":{"course_id":"../private"}}),
        )
        .unwrap();
        assert!(route(&request).is_err());
    }
    #[test]
    fn job_execute_transport_outlives_the_core_job_deadline() {
        // The Core caps a job deadline at 300 seconds and the reader polls to 310; a shorter client
        // timeout aborts the request while the job is still going to succeed durably.
        assert!(transport_timeout(&Operation::JobExecute) >= std::time::Duration::from_secs(310));
        assert!(
            transport_timeout(&Operation::CourseFromKnowledge) > std::time::Duration::from_secs(30)
        );
        assert!(transport_timeout(&Operation::CourseRender) > std::time::Duration::from_secs(30));
        assert_eq!(
            transport_timeout(&Operation::SourceImport),
            std::time::Duration::from_secs(30)
        );
    }
    #[test]
    fn capability_enable_is_a_finite_boolean_write() {
        for enabled in [false, true] {
            let request: Request = serde_json::from_value(serde_json::json!({
                "operation": "capability_set_enabled",
                "payload": {"capability": "text.extract", "enabled": enabled}
            }))
            .unwrap();
            let actual = route(&request).unwrap();
            assert_eq!(actual.0, "PUT");
            assert_eq!(actual.1, "/api/v1/capabilities/text.extract/enabled");
            assert_eq!(actual.2, Some(serde_json::json!({"enabled": enabled})));
        }
        for payload in [
            serde_json::json!({"capability":"../text.extract","enabled":false}),
            serde_json::json!({"capability":"text.extract?x=1","enabled":false}),
            serde_json::json!({"capability":"text..extract","enabled":false}),
            serde_json::json!({"capability":"text.extract","enabled":"false"}),
            serde_json::json!({"capability":"text.extract"}),
            serde_json::json!({"capability":"text.extract","enabled":true,"url":"https://example.com"}),
        ] {
            let request: Request = serde_json::from_value(serde_json::json!({
                "operation":"capability_set_enabled", "payload":payload
            }))
            .unwrap();
            assert!(route(&request).is_err());
        }
    }
    #[test]
    fn template_lifecycle_is_fixed_data_only_route_with_state_guard() {
        let body = serde_json::json!({"expected_epoch":3,"action":"rollback","version":1,"sha256":"a".repeat(64)});
        let request: Request = serde_json::from_value(
            serde_json::json!({"operation":"capability_template_change","payload":body}),
        )
        .unwrap();
        let mapped = route(&request).unwrap();
        assert_eq!(
            mapped,
            (
                "PUT",
                "/api/v1/capabilities/template.T3/definition".into(),
                Some(body.clone())
            )
        );
        for (key, value) in [
            ("expected_epoch", serde_json::json!(-1)),
            ("version", serde_json::json!(1.5)),
            ("action", serde_json::json!("execute")),
            ("sha256", serde_json::json!("unknown")),
            ("url", serde_json::json!("https://example.invalid")),
        ] {
            let mut altered = body.clone();
            altered[key] = value;
            let request: Request = serde_json::from_value(
                serde_json::json!({"operation":"capability_template_change","payload":altered}),
            )
            .unwrap();
            assert!(route(&request).is_err());
        }
        let request: Request =
            serde_json::from_value(serde_json::json!({"operation":"capability_template_read"}))
                .unwrap();
        assert_eq!(
            route(&request).unwrap(),
            ("GET", "/api/v1/capabilities/template.T3".into(), None)
        );
        let request: Request = serde_json::from_value(
            serde_json::json!({"operation":"capability_template_read","payload":{"url":"x"}}),
        )
        .unwrap();
        assert!(route(&request).is_err());
    }
    #[test]
    fn finite_execution_status_cancel_and_explicit_retry_identity() {
        let status: Request = serde_json::from_value(
            serde_json::json!({"operation":"job_execution_status","payload":{"job_id":"job-safe"}}),
        )
        .unwrap();
        assert_eq!(
            route(&status).unwrap().1,
            "/api/v1/jobs/job-safe/execution-status"
        );
        let cancel: Request = serde_json::from_value(serde_json::json!({"operation":"job_execution_cancel","payload":{"job_id":"job-safe","request_id":"retry-safe"}})).unwrap();
        let actual = route(&cancel).unwrap();
        assert_eq!(actual.0, "POST");
        assert_eq!(
            actual.1,
            "/api/v1/jobs/job-safe/executions/retry-safe/cancel"
        );
        assert!(actual.2.is_none());
        assert_eq!(
            execution_request_id(&serde_json::json!({"job_id":"job-safe"})).unwrap(),
            "job-safe"
        );
        assert_eq!(
            execution_request_id(
                &serde_json::json!({"job_id":"job-safe","request_id":"retry-safe"})
            )
            .unwrap(),
            "retry-safe"
        );
        for invalid in ["", "../private", "a/b", "a%2fb"] {
            assert!(execution_request_id(
                &serde_json::json!({"job_id":"job-safe","request_id":invalid})
            )
            .is_err());
            let request: Request=serde_json::from_value(serde_json::json!({"operation":"job_execution_cancel","payload":{"job_id":"job-safe","request_id":invalid}})).unwrap();
            assert!(route(&request).is_err());
        }
    }
    #[test]
    fn asset_context_commands_are_finite_and_cursor_cannot_change_route() {
        let list: Request = serde_json::from_value(
            serde_json::json!({"operation":"ai_assets_list","payload":{"cursor":"doc-safe"}}),
        )
        .unwrap();
        let actual = route(&list).unwrap();
        assert_eq!(actual.0, "GET");
        assert_eq!(actual.1, "/api/v1/ai/assets?cursor=doc-safe");
        assert!(actual.2.is_none());
        for cursor in ["../private", "a&scope=all", "a%26scope", "a/b"] {
            let bad: Request = serde_json::from_value(
                serde_json::json!({"operation":"ai_assets_list","payload":{"cursor":cursor}}),
            )
            .unwrap();
            assert!(route(&bad).is_err());
        }
        let packet:Request=serde_json::from_value(serde_json::json!({"operation":"ai_asset_packet","payload":{"body":{"request_id":"packet-safe"}}})).unwrap();
        let actual = route(&packet).unwrap();
        assert_eq!(actual.0, "POST");
        assert_eq!(actual.1, "/api/v1/ai/context-packets");
        assert_eq!(actual.2.unwrap()["request_id"], "packet-safe");
    }
    #[test]
    fn exports_reject_traversal_before_creating_any_output() {
        let root = tempfile::tempdir().unwrap();
        let reply = Reply {
            status: 200,
            body: serde_json::json!({"document_id":"doc-safe","format":"markdown","version":1,"files":[{"path":"../private","content":"x"},{"path":"manifest.json","content":"{}"}]}),
        };
        assert!(save_export(root.path(), &reply, &Value::Null).is_err());
        assert!(!root.path().join("exports").exists());
    }
    #[test]
    fn v1_client_cannot_select_internal_v2_recovery_transport() {
        assert!(serde_json::from_value::<Request>(serde_json::json!({"operation":"workspace_restore_preview","payload":{"body":{"backup_id":"a".repeat(32),"expected_sha256":"b".repeat(64)}}})).is_err());
    }
    #[test]
    fn semantic_search_is_exact_query_only_post_with_finite_budget() {
        let request: Request = serde_json::from_value(serde_json::json!({
            "operation":"semantic_search","payload":{"body":{"q":"SYNTHETIC query"}}
        }))
        .unwrap();
        assert_eq!(
            route(&request).unwrap(),
            (
                "POST",
                "/api/v1/search/semantic".into(),
                Some(serde_json::json!({"q":"SYNTHETIC query"}))
            )
        );
        assert_eq!(
            transport_timeout(&request.operation),
            std::time::Duration::from_secs(135)
        );
        let unicode: Request = serde_json::from_value(serde_json::json!({"operation":"semantic_search","payload":{"body":{"q":"🛰".repeat(2048)}}})).unwrap();
        assert!(route(&unicode).is_ok());
    }

    #[test]
    fn semantic_search_accepts_only_frozen_config_reference() {
        let pin = serde_json::json!({"workspace_id":"a".repeat(32),"restore_epoch":"initial","revision":1,"lane":"fast"});
        let request:Request=serde_json::from_value(serde_json::json!({"operation":"semantic_search","payload":{"body":{"q":"q","model_selection":pin}}})).unwrap();
        assert!(route(&request).is_ok());
        for body in [
            serde_json::json!({"q":"q","model_selection":pin,"reranker":"local-classifier"}),
            serde_json::json!({"q":"q","model_selection":null}),
            serde_json::json!({"q":"q","model_selection":{"workspace_id":"x","restore_epoch":"initial","revision":1,"lane":"fast"}}),
            serde_json::json!({"q":"q","model_selection":{"workspace_id":"a".repeat(32),"restore_epoch":"initial","revision":1,"lane":"fast","endpoint":"x"}}),
        ] {
            let request: Request = serde_json::from_value(
                serde_json::json!({"operation":"semantic_search","payload":{"body":body}}),
            )
            .unwrap();
            assert!(route(&request).is_err());
        }
    }

    #[test]
    fn semantic_search_refuses_extra_authority_and_invalid_queries() {
        for payload in [
            serde_json::json!({}),
            serde_json::json!({"body":null}),
            serde_json::json!({"body":[]}),
            serde_json::json!({"body":{"q":true}}),
            serde_json::json!({"body":{"q":" "}}),
            serde_json::json!({"body":{"q":"x".repeat(2049)}}),
            serde_json::json!({"body":{"q":"q","model":"other"}}),
            serde_json::json!({"body":{"q":"q","candidates":[]}}),
            serde_json::json!({"body":{"q":"q"},"endpoint":"https://example.invalid"}),
            serde_json::json!({"body":{"q":"q"},"token":"SYNTHETIC"}),
            serde_json::json!({"body":{"q":"q"},"method":"DELETE"}),
        ] {
            let request: Request = serde_json::from_value(
                serde_json::json!({"operation":"semantic_search","payload":payload}),
            )
            .unwrap();
            assert!(route(&request).is_err());
        }
        for operation in ["vault_links", "vault_members", "vault_links_record"] {
            assert!(
                serde_json::from_value::<Request>(serde_json::json!({"operation":operation}))
                    .is_err()
            );
        }
    }

    #[test]
    fn every_schema_command_is_accepted_by_the_host_contract() {
        let schema: Value = serde_json::from_str(include_str!(
            "../../packages/contracts/v1/core-command.schema.json"
        ))
        .unwrap();
        for operation in schema["properties"]["operation"]["enum"]
            .as_array()
            .unwrap()
        {
            serde_json::from_value::<Request>(
                serde_json::json!({"operation":operation,"payload":{}}),
            )
            .expect("schema and host command contract must agree");
        }
    }
    #[test]
    fn pinned_research_candidate_uses_its_required_origin_route() {
        let payload = serde_json::json!({
            "source_id":"src-test",
            "research_origin": {
                "document_id":"doc-test", "version":2, "content_sha256": "a".repeat(64),
                "conclusion_id":"conclusion-test",
            },
        });
        let request: Request = serde_json::from_value(serde_json::json!({
            "operation":"knowledge_from_research_transform", "payload":{"body": payload},
        }))
        .unwrap();
        let (method, path, body) = route(&request).unwrap();
        assert_eq!(method, "POST");
        assert_eq!(path, "/api/v1/knowledge-items/from-research-transform");
        assert_eq!(body, Some(payload));
    }
    #[test]
    fn format_qualification_is_a_bounded_read_with_both_validated_ids() {
        let request = serde_json::from_value::<Request>(serde_json::json!({
            "operation":"source_job_format_qualification", "payload":{"source_id":"src-safe","job_id":"job-safe.txt"}
        })).unwrap();
        let (method, path, body) = route(&request).unwrap();
        assert_eq!(method, "GET");
        assert_eq!(
            path,
            "/api/v1/sources/src-safe/jobs/job-safe.txt/format-qualification"
        );
        assert!(body.is_none());
        for payload in [
            serde_json::json!({"source_id":"src-safe"}),
            serde_json::json!({"source_id":"../other","job_id":"job-safe"}),
            serde_json::json!({"source_id":"src-safe","job_id":"../other"}),
        ] {
            let request = serde_json::from_value::<Request>(serde_json::json!({"operation":"source_job_format_qualification","payload":payload})).unwrap();
            assert!(route(&request).is_err());
        }
    }
    #[test]
    fn bridge_rejects_arbitrary_transport_and_traversal() {
        assert!(serde_json::from_str::<Request>(
            r#"{"operation":"fetch","payload":{"url":"https://example.com"}}"#
        )
        .is_err());
        assert!(serde_json::from_str::<Request>(
            r#"{"operation":"sources_list","token":"secret"}"#
        )
        .is_err());
        let request = serde_json::from_str::<Request>(
            r#"{"operation":"source_original","payload":{"source_id":"../private"}}"#,
        )
        .unwrap();
        assert!(route(&request).is_err());
        let request = serde_json::from_value::<Request>(
            serde_json::json!({"operation":"source_jobs","payload":{"source_id":"src-safe"}}),
        )
        .unwrap();
        let (method, path, body) = route(&request).unwrap();
        assert_eq!(method, "GET");
        assert_eq!(path, "/api/v1/sources/src-safe/jobs");
        assert!(body.is_none());
        let request = serde_json::from_value::<Request>(
            serde_json::json!({"operation":"source_jobs","payload":{"source_id":"../private"}}),
        )
        .unwrap();
        assert!(route(&request).is_err());
    }

    #[test]
    fn source_members_is_a_finite_read_with_validated_source_id() {
        let request = serde_json::from_value::<Request>(
            serde_json::json!({"operation":"source_members","payload":{"source_id":"src-safe"}}),
        )
        .unwrap();
        let (method, path, body) = route(&request).unwrap();
        assert_eq!(method, "GET");
        assert_eq!(path, "/api/v1/sources/src-safe/members");
        assert!(body.is_none());
        for source_id in ["../private", "src-safe?token=x", "src-safe/members"] {
            let request = serde_json::from_value::<Request>(
                serde_json::json!({"operation":"source_members","payload":{"source_id":source_id}}),
            )
            .unwrap();
            assert!(route(&request).is_err());
        }
    }

    #[test]
    fn source_pages_is_a_finite_read_with_validated_source_id() {
        let request = serde_json::from_value::<Request>(
            serde_json::json!({"operation":"source_pages","payload":{"source_id":"src-safe"}}),
        )
        .unwrap();
        let (method, path, body) = route(&request).unwrap();
        assert_eq!(method, "GET");
        assert_eq!(path, "/api/v1/sources/src-safe/pages");
        assert!(body.is_none());
        for source_id in ["../private", "src-safe?token=x", "src-safe/pages"] {
            let request = serde_json::from_value::<Request>(
                serde_json::json!({"operation":"source_pages","payload":{"source_id":source_id}}),
            )
            .unwrap();
            assert!(route(&request).is_err());
        }
    }

    #[test]
    fn pdf_page_reading_probe_is_opt_in_and_strictly_bounded() {
        use serde_json::json;
        let make = |payload: Value| serde_json::from_value::<Request>(
            serde_json::json!({"operation":"reading_place_read","payload":payload})).unwrap();
        assert_eq!(route(&make(json!({}))).unwrap().1, "/api/v1/reading-place");
        let revision = "a".repeat(64);
        let (method,path,body)=route(&make(json!({"source_id":"src-safe","source_revision":revision}))).unwrap();
        assert_eq!(method,"GET");
        assert_eq!(path,format!("/api/v1/reading-place?source_id=src-safe&source_revision={revision}"));
        assert!(body.is_none());
        for bad in [
            json!({"source_id":"src-safe"}),
            json!({"source_id":"src-safe?extra=x","source_revision":revision}),
            json!({"source_id":"src-safe","source_revision":"bad"}),
            json!({"source_id":"src-safe","source_revision":revision,"page":2}),
        ] {
            assert!(route(&make(bad)).is_err());
        }
    }

    #[test]
    fn archive_job_ids_match_core_without_relaxing_other_path_ids() {
        for job_id in ["archive-member-0001-known.csv".to_owned(), "a".repeat(200)] {
            let request = serde_json::from_value::<Request>(serde_json::json!({
                "operation":"job_execute", "payload":{"job_id":job_id,"body":{"deadline_ms":30000}}
            }))
            .unwrap();
            assert_eq!(
                route(&request).unwrap().1,
                format!("/api/v1/jobs/{job_id}/executions")
            );
        }
        for job_id in [
            ".".to_owned(),
            "..".to_owned(),
            "../private".to_owned(),
            "id?x=1".to_owned(),
            "id%2fprivate".to_owned(),
            "a".repeat(201),
        ] {
            let request = serde_json::from_value::<Request>(serde_json::json!({
                "operation":"jobs_get", "payload":{"job_id":job_id}
            }))
            .unwrap();
            assert!(route(&request).is_err());
        }
        let request = serde_json::from_value::<Request>(serde_json::json!({
            "operation":"source_original", "payload":{"source_id":"source.with.dot"}
        }))
        .unwrap();
        assert!(route(&request).is_err());
    }

    #[test]
    fn envelope_payload_matches_the_schema_object_boundary() {
        let inventory = serde_json::from_value::<Request>(
            serde_json::json!({"operation":"machine_inventory","payload":{}}),
        )
        .unwrap();
        assert_eq!(
            route(&inventory).unwrap(),
            (
                "POST",
                "/api/v1/machine/inventory".into(),
                Some(serde_json::json!({}))
            )
        );
        for payload in [
            serde_json::json!({"endpoint":"http://example.invalid"}),
            serde_json::json!({"context":"SYNTHETIC_PRIVATE"}),
        ] {
            let inventory = serde_json::from_value::<Request>(
                serde_json::json!({"operation":"machine_inventory","payload":payload}),
            )
            .unwrap();
            assert!(route(&inventory).is_err());
        }
        let config = serde_json::from_value::<Request>(
            serde_json::json!({"operation":"machine_configuration","payload":{}}),
        )
        .unwrap();
        assert_eq!(
            route(&config).unwrap(),
            ("GET", "/api/v1/machine/configuration".into(), None)
        );
        let config = serde_json::from_value::<Request>(serde_json::json!({"operation":"machine_configuration","payload":{"endpoint":"http://example.invalid"}})).unwrap();
        assert!(route(&config).is_err());
        for payload in [
            Value::Null,
            serde_json::json!([]),
            serde_json::json!(42),
            serde_json::json!("body"),
        ] {
            assert!(serde_json::from_value::<Request>(
                serde_json::json!({"operation":"system_version","payload":payload})
            )
            .is_err());
        }
        let default =
            serde_json::from_value::<Request>(serde_json::json!({"operation":"system_version"}))
                .unwrap();
        assert!(default.payload.is_object());
        assert!(route(&default).is_ok());
    }
    #[test]
    fn document_check_execute_is_finite_and_keeps_retry_body() {
        let body = serde_json::json!({"check_id":"check-safe","expected_content_sha256":"a".repeat(64),"retry_of_task_id":"doccheck_old"});
        let request=serde_json::from_value::<Request>(serde_json::json!({"operation":"document_check_execute","payload":{"document_id":"doc-safe","body":body}})).unwrap();
        let (method, path, value) = route(&request).unwrap();
        assert_eq!(method, "POST");
        assert_eq!(path, "/api/v1/documents/doc-safe/checks/execute");
        assert_eq!(value, Some(body));
        for unsafe_id in ["../secret", "doc/a", "https://example.test", "doc?url=bad"] {
            let request=serde_json::from_value::<Request>(serde_json::json!({"operation":"document_check_execute","payload":{"document_id":unsafe_id,"body":{}}})).unwrap();
            assert!(route(&request).is_err());
        }
    }
    #[test]
    fn check_history_queries_are_finite_and_numeric() {
        let request = serde_json::from_value::<Request>(serde_json::json!({
            "operation":"document_checks","payload":{"document_id":"doc-safe","version":2,"offset":1000}
        })).unwrap();
        let (method, path, body) = route(&request).unwrap();
        assert_eq!(method, "GET");
        assert_eq!(
            path,
            "/api/v1/documents/doc-safe/checks?version=2&offset=1000"
        );
        assert!(body.is_none());
        for payload in [
            serde_json::json!({"document_id":"doc-safe","version":0}),
            serde_json::json!({"document_id":"doc-safe","offset":-1}),
            serde_json::json!({"document_id":"doc-safe","offset":"0&actor=human"}),
            serde_json::json!({"document_id":"../private"}),
        ] {
            let request = serde_json::from_value::<Request>(
                serde_json::json!({"operation":"document_checks","payload":payload}),
            )
            .unwrap();
            assert!(route(&request).is_err());
        }
    }

    #[test]
    fn machine_retest_is_a_fixed_core_route_with_bounded_transport_time() {
        let body = serde_json::json!({
            "retest_of":"evaluation_answer123",
            "knowledge_id":"correction123",
            "question":"same question",
            "max_tokens":2048,
            "timeout_s":120
        });
        let request = serde_json::from_value::<Request>(serde_json::json!({
            "operation": "machine_retest",
            "payload": {"body": body}
        }))
        .unwrap();
        let (method, path, actual_body) = route(&request).unwrap();
        assert_eq!(method, "POST");
        assert_eq!(path, "/api/v1/machine/retests");
        assert_eq!(actual_body, Some(body));
        assert_eq!(
            transport_timeout(&request.operation),
            std::time::Duration::from_secs(135)
        );
    }
}

#[cfg(test)]
mod media_bridge_budget_tests {
    #[test]
    fn knowledge_ledger_selects_only_a_bounded_read_route() {
        use super::*;
        for (payload, expected) in [
            (serde_json::json!({}), "/api/v1/knowledge-items"),
            (
                serde_json::json!({"cursor":"abc_DEF-123"}),
                "/api/v1/knowledge-items?cursor=abc_DEF-123",
            ),
        ] {
            let request = serde_json::from_value(
                serde_json::json!({"operation":"knowledge_ledger_list","payload":payload}),
            )
            .unwrap();
            assert_eq!(route(&request).unwrap(), ("GET", expected.into(), None));
        }
        for payload in [
            serde_json::json!({"cursor":"value&actor=machine"}),
            serde_json::json!({"cursor":"x".repeat(1025)}),
            serde_json::json!({"body":{"method":"POST"}}),
        ] {
            let request = serde_json::from_value(
                serde_json::json!({"operation":"knowledge_ledger_list","payload":payload}),
            )
            .unwrap();
            assert!(route(&request).is_err());
        }
    }

    #[test]
    fn research_previews_require_explicit_document_list_opt_in() {
        use super::*;
        let request = |operation, payload| {
            serde_json::from_value::<Request>(
                serde_json::json!({"operation":operation,"payload":payload}),
            )
            .unwrap()
        };
        for (payload, expected) in [
            (
                serde_json::json!({"include_research":false}),
                "/api/v1/documents",
            ),
            (
                serde_json::json!({"include_research":true}),
                "/api/v1/documents?include_research=true",
            ),
            (
                serde_json::json!({"cursor":"abc","include_research":true}),
                "/api/v1/documents?cursor=abc&include_research=true",
            ),
        ] {
            assert_eq!(
                route(&request("documents_list", payload)).unwrap().1,
                expected
            );
        }
        assert!(route(&request(
            "documents_list",
            serde_json::json!({"include_research":"true"})
        ))
        .is_err());
        assert!(route(&request(
            "knowledge_ledger_list",
            serde_json::json!({"include_research":true})
        ))
        .is_err());
    }

    #[test]
    fn document_cursor_cannot_change_the_route_or_query() {
        use super::*;
        let request: Request = serde_json::from_value(
            serde_json::json!({"operation":"documents_list","payload":{"cursor":"abc_DEF-123"}}),
        )
        .unwrap();
        assert_eq!(
            route(&request).unwrap().1,
            "/api/v1/documents?cursor=abc_DEF-123"
        );
        for cursor in [
            serde_json::json!("../private"),
            serde_json::json!("x&actor=human"),
            serde_json::json!(""),
            serde_json::json!(12),
            serde_json::json!("x".repeat(1025)),
        ] {
            let request: Request = serde_json::from_value(
                serde_json::json!({"operation":"documents_list","payload":{"cursor":cursor}}),
            )
            .unwrap();
            assert!(route(&request).is_err());
        }
    }
    #[test]
    fn enlarged_budgets_are_bound_to_original_transfer_operations() {
        use super::*;
        assert_eq!(
            request_byte_limit(&Operation::DocumentPackageImport),
            40 * 1024 * 1024 + 65_536
        );
        assert_eq!(
            response_byte_limit(&Operation::DocumentPackageExport),
            40 * 1024 * 1024
        );
        assert_eq!(
            request_byte_limit(&Operation::DocumentPackageExport),
            8 * 1024 * 1024
        );
        assert_eq!(
            response_byte_limit(&Operation::DocumentPackageImport),
            24 * 1024 * 1024
        );
        assert_eq!(
            request_byte_limit(&Operation::SourceImport),
            90 * 1024 * 1024
        );
        assert_eq!(
            response_byte_limit(&Operation::SourceOriginal),
            90 * 1024 * 1024
        );
        assert_eq!(
            request_byte_limit(&Operation::DocumentDraft),
            8 * 1024 * 1024
        );
        assert_eq!(response_byte_limit(&Operation::JobOutput), 24 * 1024 * 1024);
        assert_eq!(
            request_byte_limit(&Operation::SourceOriginal),
            8 * 1024 * 1024
        );
        assert_eq!(
            response_byte_limit(&Operation::SourceImport),
            24 * 1024 * 1024
        );
    }
    #[test]
    fn course_catalog_is_read_only_and_rejects_cursor_escape() {
        use super::*;
        let request: Request =
            serde_json::from_value(serde_json::json!({"operation":"course_list"})).unwrap();
        let (method, path, body) = route(&request).unwrap();
        assert_eq!(method, "GET");
        assert_eq!(path, "/api/v1/courses");
        assert!(body.is_none());
        let request: Request = serde_json::from_value(
            serde_json::json!({"operation":"course_list","payload":{"cursor":"../private"}}),
        )
        .unwrap();
        assert!(route(&request).is_err());
    }
}

#[cfg(test)]
mod teaching_bridge_tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn teaching_routes_remain_finite_and_reject_path_escape() {
        for (operation, path) in [
            (Operation::TeachingGet, "/api/v2/teaching/records/record.v2"),
            (
                Operation::TeachingExport,
                "/api/v2/teaching/records/record.v2/export",
            ),
        ] {
            let routed = route(&Request {
                operation,
                payload: json!({"record_id":"record.v2"}),
            })
            .unwrap();
            assert_eq!(routed.0, "GET");
            assert_eq!(routed.1, path);
            assert!(routed.2.is_none());
        }
        for id in ["../other", "E:\\private", "x?actor=human", "x/y", ".."] {
            assert!(route(&Request {
                operation: Operation::TeachingGet,
                payload: json!({"record_id":id})
            })
            .is_err());
        }
        let preview = route(&Request {
            operation: Operation::TeachingImportPreview,
            payload: json!({"body":{"schema":"archeaxis.teaching-exchange/v2"}}),
        })
        .unwrap();
        assert_eq!(preview.0, "POST");
        assert_eq!(preview.1, "/api/v2/teaching/imports/preview");
        assert_eq!(
            request_byte_limit(&Operation::TeachingImport),
            8 * 1024 * 1024
        );
    }
    #[test]
    fn research_queries_pin_versions_and_bound_scan_arguments() {
        let graph=route(&Request{operation:Operation::DocumentGraph,payload:serde_json::json!({"document_id":"doc.real","version":3,"cursor":"doc.cursor"})}).unwrap();
        assert_eq!(graph.0, "GET");
        assert_eq!(
            graph.1,
            "/api/v1/documents/doc.real/relations?version=3&cursor=doc.cursor"
        );
        assert!(graph.2.is_none());
        let graph_with_provenance = route(&Request {
            operation: Operation::DocumentGraph,
            payload: json!({"document_id":"doc.real","version":3,"cursor":"doc.cursor","provenance":true}),
        }).unwrap();
        assert_eq!(
            graph_with_provenance.1,
            "/api/v1/documents/doc.real/relations?version=3&cursor=doc.cursor&provenance=true"
        );
        assert!(route(&Request {
            operation: Operation::DocumentGraph,
            payload: json!({"document_id":"doc","provenance":"true"}),
        })
        .is_err());
        let collection=route(&Request{operation:Operation::CollectionQuery,payload:serde_json::json!({"document_id":"doc.real","version":2,"view_id":"view.real","offset":20,"limit":10})}).unwrap();
        assert_eq!(collection.0, "GET");
        assert_eq!(
            collection.1,
            "/api/v1/documents/doc.real/collection?view_id=view.real&version=2&offset=20&limit=10"
        );
        assert!(collection.2.is_none());
        for payload in [
            serde_json::json!({"document_id":"../escape"}),
            serde_json::json!({"document_id":"doc","version":0}),
            serde_json::json!({"document_id":"doc","version":18446744073709551615_u64}),
            serde_json::json!({"document_id":"doc","cursor":"x?actor=human"}),
        ] {
            assert!(route(&Request {
                operation: Operation::DocumentGraph,
                payload
            })
            .is_err());
        }
        for payload in [
            serde_json::json!({"document_id":"doc","view_id":"view","limit":0}),
            serde_json::json!({"document_id":"doc","view_id":"view","limit":101}),
            serde_json::json!({"document_id":"doc","view_id":"view","offset":501}),
            serde_json::json!({"document_id":"doc","view_id":"view/escape"}),
        ] {
            assert!(route(&Request {
                operation: Operation::CollectionQuery,
                payload
            })
            .is_err());
        }
    }
}

#[cfg(test)]
mod folder_native_contract_regression {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::time::{Duration, Instant};

    #[test]
    fn folder_explicit_execute_body_and_request_identity_survive_native_http_transport() {
        // SYNTHETIC owned loopback fixture; no Core/worker or credentials.
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            for replayed in [false, true] {
                let until = Instant::now() + Duration::from_secs(5);
                let mut socket = loop {
                    match listener.accept() {
                        Ok((socket, _)) => break socket,
                        Err(error)
                            if error.kind() == std::io::ErrorKind::WouldBlock
                                && Instant::now() < until =>
                        {
                            std::thread::sleep(Duration::from_millis(5))
                        }
                        Err(error) => panic!("owned native fixture accept: {error}"),
                    }
                };
                // Windows accepted sockets can inherit the nonblocking listener mode.
                // The owned fixture uses bounded blocking reads below, like the client.
                socket.set_nonblocking(false).unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(5)))
                    .unwrap();
                let mut bytes = Vec::new();
                let mut buffer = [0; 1024];
                loop {
                    let count = socket.read(&mut buffer).unwrap();
                    assert!(count > 0);
                    bytes.extend_from_slice(&buffer[..count]);
                    assert!(bytes.len() < 16384);
                    if let Some(header_end) = bytes.windows(4).position(|part| part == b"\r\n\r\n")
                    {
                        let headers = String::from_utf8(bytes[..header_end].to_vec()).unwrap();
                        let lower = headers.to_ascii_lowercase();
                        let length = lower
                            .lines()
                            .find_map(|line| {
                                line.strip_prefix("content-length:")
                                    .map(|value| value.trim().parse::<usize>().unwrap())
                            })
                            .unwrap();
                        if bytes.len() < header_end + 4 + length {
                            continue;
                        }
                        assert!(headers
                            .starts_with("POST /api/v1/jobs/folder-text-safe/executions HTTP/1.1"));
                        assert!(lower
                            .lines()
                            .any(|line| line == "idempotency-key: folder-explicit-request"));
                        assert!(lower.lines().any(|line| line
                            == "x-archeaxis-launch-token: synthetic-owned-native-contract"));
                        let body: Value =
                            serde_json::from_slice(&bytes[header_end + 4..header_end + 4 + length])
                                .unwrap();
                        assert_eq!(
                            body,
                            serde_json::json!({"deadline_ms":5000,"split":false,"words":false})
                        );
                        assert!(body.get("job_id").is_none());
                        assert!(body.get("request_id").is_none());
                        break;
                    }
                }
                let body=serde_json::json!({"job_id":"folder-text-safe","request_id":"folder-explicit-request","state":"running","replayed":replayed}).to_string();
                let response = format!(
                    "HTTP/1.1 202 Accepted\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                socket.write_all(response.as_bytes()).unwrap();
            }
        });
        for expected in [false, true] {
            let request:Request=serde_json::from_value(serde_json::json!({"operation":"job_execute","payload":{"job_id":"folder-text-safe","request_id":"folder-explicit-request","body":{"deadline_ms":5000,"split":false,"words":false}}})).unwrap();
            let reply = execute(port, "synthetic-owned-native-contract", request).unwrap();
            assert_eq!(reply.status, 202);
            assert_eq!(
                reply.body,
                serde_json::json!({"job_id":"folder-text-safe","request_id":"folder-explicit-request","state":"running","replayed":expected})
            );
        }
        server.join().unwrap();
    }

    #[test]
    fn folder_bodyless_execute_is_refused_and_cancel_binds_exact_attempt() {
        let missing:Request=serde_json::from_value(serde_json::json!({"operation":"job_execute","payload":{"job_id":"folder-text-safe","request_id":"folder-explicit-request"}})).unwrap();
        assert_eq!(route(&missing).unwrap_err(), "CORE_COMMAND_BODY_REQUIRED");
        let cancel:Request=serde_json::from_value(serde_json::json!({"operation":"job_execution_cancel","payload":{"job_id":"folder-text-safe","request_id":"folder-explicit-request"}})).unwrap();
        let (method, path, body) = route(&cancel).unwrap();
        assert_eq!(method, "POST");
        assert_eq!(
            path,
            "/api/v1/jobs/folder-text-safe/executions/folder-explicit-request/cancel"
        );
        assert!(body.is_none());
    }

    #[test]
    fn anchor_resolution_is_a_finite_read_with_two_bound_ids() {
        let request:Request=serde_json::from_value(serde_json::json!({"operation":"anchor_resolve","payload":{"source_id":"src-1","anchor_id":"anchor-1"}})).unwrap();
        let (method, path, body) = route(&request).unwrap();
        assert_eq!(method, "GET");
        assert_eq!(path, "/api/v1/sources/src-1/anchors/anchor-1/resolve");
        assert!(body.is_none());
        for key in ["source_id", "anchor_id"] {
            for invalid in ["../other", "x/y", "x?role=human", ""] {
                let mut payload = serde_json::json!({"source_id":"src-1","anchor_id":"anchor-1"});
                payload[key] = serde_json::json!(invalid);
                assert!(route(&Request {
                    operation: Operation::AnchorResolve,
                    payload
                })
                .is_err());
            }
        }
    }

    #[test]
    fn ui_working_state_uses_only_fixed_routes_and_bounded_bodies() {
        let read: Request =
            serde_json::from_value(serde_json::json!({"operation":"ui_state_read","payload":{}}))
                .unwrap();
        let (method, path, body) = route(&read).unwrap();
        assert_eq!(method, "GET");
        assert_eq!(path, "/api/v1/workspace/ui-state");
        assert!(body.is_none());
        for (operation, method, path) in [
            ("ui_state_write", "PUT", "/api/v1/workspace/ui-state"),
            (
                "ui_state_clear_machine",
                "POST",
                "/api/v1/workspace/ui-state/clear-machine",
            ),
            (
                "ui_state_machine_status",
                "POST",
                "/api/v1/workspace/ui-state/machine-status",
            ),
            (
                "ui_state_clear_job",
                "POST",
                "/api/v1/workspace/ui-state/clear-job",
            ),
            (
                "ui_state_clear_saved",
                "POST",
                "/api/v1/workspace/ui-state/clear-saved",
            ),
            (
                "ui_state_recover",
                "POST",
                "/api/v1/workspace/ui-state/recover",
            ),
        ] {
            let request: Request = serde_json::from_value(
                serde_json::json!({"operation":operation,"payload":{"body":{"state_revision":7}}}),
            )
            .unwrap();
            let routed = route(&request).unwrap();
            assert_eq!((routed.0, routed.1.as_str()), (method, path));
            assert_eq!(routed.2, Some(serde_json::json!({"state_revision":7})));
            assert_eq!(request_byte_limit(&request.operation), 1_100_000);
            for payload in [
                serde_json::json!({}),
                serde_json::json!({"body":[]}),
                serde_json::json!({"body":{},"url":"https://example.com"}),
            ] {
                let invalid: Request = serde_json::from_value(
                    serde_json::json!({"operation":operation,"payload":payload}),
                )
                .unwrap();
                assert!(route(&invalid).is_err());
            }
        }
        assert!(route(&Request {
            operation: Operation::UiStateRead,
            payload: serde_json::json!({"body":{}})
        })
        .is_err());
    }
    #[test]
    fn layout_routes_are_finite_and_device_query_cannot_inject_transport() {
        let request: Request = serde_json::from_value(
            serde_json::json!({"operation":"layout_read","payload":{"device_id":"desktop_01"}}),
        )
        .unwrap();
        let (method, path, body) = route(&request).unwrap();
        assert_eq!(method, "GET");
        assert_eq!(path, "/api/v1/workspace/layout?device_id=desktop_01");
        assert!(body.is_none());
        for payload in [
            serde_json::json!({"device_id":"../other"}),
            serde_json::json!({"device_id":"a&actor=machine"}),
            serde_json::json!({"device_id":"desktop","url":"http://example.invalid"}),
        ] {
            let request: Request = serde_json::from_value(
                serde_json::json!({"operation":"layout_read","payload":payload}),
            )
            .unwrap();
            assert!(route(&request).is_err());
        }
        for (operation, method, path) in [
            ("layout_write", "PUT", "/api/v1/workspace/layout"),
            ("layout_recover", "POST", "/api/v1/workspace/layout/recover"),
        ] {
            let request: Request = serde_json::from_value(
                serde_json::json!({"operation":operation,"payload":{"body":{}}}),
            )
            .unwrap();
            let (actual, url, _) = route(&request).unwrap();
            assert_eq!(actual, method);
            assert_eq!(url, path);
            let request: Request=serde_json::from_value(serde_json::json!({"operation":operation,"payload":{"body":{},"token":"synthetic"}})).unwrap();
            assert!(route(&request).is_err());
        }
    }
    #[test]
    fn configuration_plans_are_input_free_gets_with_no_install_route() {
        let request: Request = serde_json::from_value(
            serde_json::json!({"operation":"configuration_plans_read","payload":{}}),
        )
        .unwrap();
        let actual = route(&request).unwrap();
        assert_eq!(actual, ("GET", "/api/v1/configuration-plans".into(), None));
        for payload in [
            serde_json::json!({"url":"https://external.invalid"}),
            serde_json::json!({"grant":"synthetic"}),
            serde_json::json!({"install":true}),
        ] {
            let invalid: Request = serde_json::from_value(
                serde_json::json!({"operation":"configuration_plans_read","payload":payload}),
            )
            .unwrap();
            assert!(route(&invalid).is_err());
        }
    }
}

#[cfg(test)]
mod material_async_bridge_tests {
    use super::*;
    #[test]
    fn material_async_submission_uses_a_fixed_route_without_extending_sync_budget() {
        let body = serde_json::json!({"execution_mode":"async","timeout_s":120});
        let request: Request = serde_json::from_value(
            serde_json::json!({"operation":"material_question_submit","payload":{"body":body}}),
        )
        .unwrap();
        let (method, path, actual) = route(&request).unwrap();
        assert_eq!(method, "POST");
        assert_eq!(path, "/api/v1/material/questions/submissions");
        assert_eq!(actual, Some(body));
        assert_eq!(
            transport_timeout(&Operation::MaterialQuestion),
            std::time::Duration::from_secs(135)
        );
        assert_eq!(
            transport_timeout(&Operation::MaterialQuestionSubmit),
            std::time::Duration::from_secs(30)
        );
    }
}

#[cfg(test)]
mod single_source_identity_route {
    use super::*;
    #[test]
    fn source_identity_route_is_fixed_and_rejects_traversal() {
        let request: Request = serde_json::from_value(
            serde_json::json!({"operation":"source_get","payload":{"source_id":"src_exact"}}),
        )
        .unwrap();
        let (method, path, body) = route(&request).unwrap();
        assert_eq!(method, "GET");
        assert_eq!(path, "/api/v1/sources/src_exact");
        assert_eq!(body, None);
        for value in ["../secret", "src/other", "https://example.invalid", ""] {
            let request: Request = serde_json::from_value(
                serde_json::json!({"operation":"source_get","payload":{"source_id":value}}),
            )
            .unwrap();
            assert!(route(&request).is_err());
        }
    }
}

#[cfg(test)]
mod deeptutor_status_bridge {
    use super::*;
    #[test]
    fn status_is_a_bounded_fixed_read_route_without_generation_timeout() {
        let payload = serde_json::json!({"body":{"create_request_id":"query_only"}});
        let request: Request = serde_json::from_value(serde_json::json!({
            "operation":"learning_deeptutor_question_turn_status", "payload":payload
        }))
        .unwrap();
        let routed = route(&request).unwrap();
        assert_eq!(routed.0, "POST");
        assert_eq!(routed.1, "/api/v1/learning/deeptutor/question-turn/status");
        assert_eq!(routed.2, Some(payload["body"].clone()));
        assert_eq!(request_byte_limit(&request.operation), 65_536);
        assert_eq!(
            transport_timeout(&request.operation),
            std::time::Duration::from_secs(30)
        );
        let projection: Request = serde_json::from_value(serde_json::json!({
            "operation":"course_openmaic_package_projection", "payload":{"body":{"document_ids":["scene_1"]}}
        })).unwrap();
        let projection_route = super::route(&projection).unwrap();
        assert_eq!(projection_route.0, "POST");
        assert_eq!(
            projection_route.1,
            "/api/v1/courses/openmaic/package-projection"
        );
        assert_eq!(request_byte_limit(&projection.operation), 65_536);
        assert_eq!(
            transport_timeout(&projection.operation),
            std::time::Duration::from_secs(30)
        );
        for invalid in [
            serde_json::json!({}),
            serde_json::json!({"body":[]}),
            serde_json::json!({"body":{},"actor":"machine"}),
            serde_json::json!({"body":{},"url":"https://external.invalid"}),
        ] {
            let request: Request = serde_json::from_value(serde_json::json!({
                "operation":"learning_deeptutor_question_turn_status", "payload":invalid
            }))
            .unwrap();
            assert!(route(&request).is_err());
        }
    }

    #[test]
    fn openmaic_visual_pptx_only_uses_the_bounded_fixed_route() {
        let body = serde_json::json!({
            "create_request_id": "visual_pptx_course_1",
            "source": {"source_id": "source_1", "sha256": "a".repeat(64)}
        });
        let request: Request = serde_json::from_value(serde_json::json!({
            "operation": "course_openmaic_pptx_visual_import", "payload": {"body": body}
        }))
        .unwrap();
        assert_eq!(
            route(&request).unwrap(),
            (
                "POST",
                "/api/v1/courses/openmaic/pptx-visual-import".into(),
                Some(body.clone())
            )
        );
        assert_eq!(request_byte_limit(&request.operation), 1_024);
        assert_eq!(
            transport_timeout(&request.operation),
            std::time::Duration::from_secs(110)
        );
        let redirected: Request = serde_json::from_value(serde_json::json!({
            "operation": "course_openmaic_pptx_visual_import",
            "payload": {"body": body, "url": "https://external.invalid"}
        }))
        .unwrap();
        assert!(route(&redirected).is_err());
    }
}

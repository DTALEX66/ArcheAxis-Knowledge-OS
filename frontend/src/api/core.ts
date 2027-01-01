import {providerRefusal} from "./providerRefusal";
import {assertReadingWrite} from "../presentation/coreReadingPlace";
// Native finite business commands only. No URL, method or credential reaches UI.
import { assertModelConfigurationDto } from "./generated/model-configuration-contract";
import { assertMaterialQuestionDto } from "./generated/material-question";
import { ApiError } from "./client";
import { readMachineFailureDiagnostics } from "./machineFailure";
import { jobAdmissionRefusal } from "./jobAdmission";
import { readMachineAdmissionRefusal } from "./machineAdmission";
import { assertCoreDto, type CoreOperation, type DocumentDto, type KnowledgeLedgerDto, type RelationEdgeDto, type RelationProjectionDto, type SemanticSearchDto, type SemanticSearchInput } from "./generated/core-contract";
import { assertAiAssetDto } from "./generated/ai-asset-contract";
import { assertTeachingDto } from "./generated/teaching-contract";
import { assertCollectionDto } from "./generated/collection-contract";
import { assertUiWorkingState } from "./generated/ui-working-state-contract";
import { assertLayoutDto } from "./generated/layout-contract";
import { assertHandoffDto } from "./generated/project-handoff";
import { beginDiagnosticObservation, recordDiagnosticFailure } from "../presentation/diagnostics";
export type { CoreOperation } from "./generated/core-contract";
export type { KnowledgeLedgerDto, KnowledgeLedgerItemDto } from "./generated/core-contract";
export type RelationProvenanceKind = "unknown" | "human_declared" | "imported" | "ai_inferred";
export type ProvenanceRelationProjection = Omit<RelationProjectionDto, "edges"> & {
  edges: (RelationEdgeDto & {provenance?: {kind: RelationProvenanceKind}})[];
};

function checkRelationProvenance(value: unknown): void {
  const projection = value as ProvenanceRelationProjection;
  const legacyEdges = projection.edges.map(({provenance, ...edge}) => {
    if (provenance !== undefined && !["unknown", "human_declared", "imported", "ai_inferred"].includes(provenance?.kind)) {
      throw new Error("CORE_RELATION_PROVENANCE_INVALID");
    }
    return edge;
  });
  assertCoreDto("RelationProjectionDto", {...projection, edges: legacyEdges});
}

const teachingResponses: Partial<Record<CoreOperation,string>> = {
  teaching_list:"RecordPage",teaching_get:"RecordView",teaching_create:"WriteReceipt",
  teaching_withdraw:"WithdrawalReceipt",teaching_export:"ExchangeBundle",
  teaching_import_preview:"ImportPreview",teaching_import:"ImportReceipt",
};
const responseSchemas: Partial<Record<CoreOperation, string>> = {
  personal_resources_query: "PersonalResourcePage",
  personal_resources_preview: "PersonalResourceDetail",
  personal_resources_organize: "PersonalResourceReceipt",
  mobile_materials: "MobileMaterialResponse",
  learning_deeptutor_question_turn: "DeepTutorQuestionTurnReceiptDto",
  learning_deeptutor_question_turn_status: "DeepTutorQuestionTurnStatusDto",
  learning_deeptutor_question_turn_cancel: "DeepTutorQuestionTurnCancelDto",
  learning_deeptutor_question_accept: "DeepTutorQuestionAcceptReceiptDto",
  learning_deeptutor_teaching_feedback: "DeepTutorTeachingFeedbackReceiptDto",
  workspace_backups: "BackupsListDto",
  operation_failure_log_read:"FailureLogSnapshot",operation_failure_log_append:"FailureLogSnapshot",operation_failure_log_clear:"FailureLogSnapshot",
  ingest_batch_register:"IngestBatchDto",ingest_batch_get:"IngestBatchDto",ingest_batches_list:"IngestBatchesDto",
  ingest_member_import:"IngestMemberImportDto",ingest_member_enqueue:"IngestMemberJobDto",
  ingest_member_relations_apply:"IngestRelationsDto",
  public_research_search:"PublicResearchReceiptDto", public_research_read:"PublicResearchReceiptDto",
  public_research_list:"PublicResearchJournalDto", public_research_cancel:"PublicResearchCancelDto",
  public_research_materialize:"PublicResearchSelectionDto",
  source_job_format_qualification: "FileFormatQualificationDto",
  configuration_plans_read: "ConfigurationPlanCatalog",
  character_memory_get:"CharacterProfile", character_memory_context:"CharacterContext",
  character_memory_apply:"CharacterMemoryReceipt", character_memory_export:"CharacterMemoryExport",
  model_configuration_get:"ModelConfiguration", model_configuration_put:"ModelConfiguration", model_configuration_resolve:"ResolvedModel",
  machine_configuration: "MachineConfigurationDto",
  machine_inventory: "MachineInventoryDto",
  ui_state_machine_status: "MachineJournalStatusDto",
  ui_state_cancel_machine: "MachineCancelDto",
  document_graph: "RelationProjectionDto",
  sources_list: "SourcesListDto", source_get: "SourceDto", source_jobs: "SourceJobsDto", source_members: "SourceMembersDto", source_pages: "SourcePagesDto", source_original: "OriginalDto", documents_list: "DocumentsListDto",
  document_create: "DocumentDto", document_get: "DocumentDto", document_draft: "DocumentDto",
  document_checks: "DocumentChecksDto", document_check_record: "DocumentCheckDto", document_check_execute: "DocumentCheckDto",
  document_version: "DocumentDto", document_restore: "DocumentDto", anchors_list: "AnchorsListDto", anchor_create: "AnchorDto", anchor_resolve: "AnchorResolutionDto",
  semantic_search: "SemanticSearchDto",
  knowledge_ledger_list: "KnowledgeLedgerDto",
  search: "SearchDto", knowledge_get: "KnowledgeDto", learning_items: "LearningItemsDto",
  learning_state: "LearningStateDto", document_export: "DocumentExportDto", document_package_export: "DocumentPackageDto", document_package_import: "DocumentPackageImportDto",
  machine_retest: "MachineRetestDto",
  job_execution_status: "JobExecutionStatusDto", job_execution_cancel: "JobExecutionCancelDto",
  machine_tasks_list: "MachineTasksPageDto",
  machine_contexts_list: "MachineDocumentsPageDto", machine_rubrics_list: "MachineDocumentsPageDto",
  machine_evaluations_list: "MachineDocumentsPageDto", machine_rubric_create: "DocumentDto",
  machine_evaluation_create: "DocumentDto", machine_answer_snapshot: "MachineAnswerSnapshotDto",
};

// This is a transport readback boundary, not a new ranking implementation.
function checkSemanticReadback(value: unknown, request: SemanticSearchInput): void {
  const result = assertCoreDto<SemanticSearchDto>("SemanticSearchDto", value);
  const fail = () => { throw new Error("CORE_SEMANTIC_BINDING_INVALID"); };
  if (result.q !== request.q || result.candidate_count !== result.candidates.length) fail();
  const pin = request.model_selection;
  const actual = result.model_selection;
  if (pin ? (!actual || pin.workspace_id!==actual.workspace_id || pin.restore_epoch!==actual.restore_epoch
      || pin.revision!==actual.revision || pin.lane!==actual.lane || !result.model_bindings
      || (!result.model_bindings.embedding && !result.model_bindings.rerank)
      || (!result.model_bindings.embedding && (result.embedding.complete || result.embedding.rank.length>0))
      || (!result.model_bindings.rerank && (result.reranker.complete || result.reranker.rank.length>0)))
    : (actual!==undefined || result.model_bindings!==undefined)) fail();
  const classifier = request.reranker === "local-classifier";
  if (classifier !== (result.reranker.protocol === "qwen-classifier-pooled-yes/v1")
    || result.reranker.rank.some(row => ("score_kind" in row) !== classifier)) fail();
  const candidates = new Map(result.candidates.map(row => [row.knowledge_id, row]));
  if (candidates.size !== result.candidates.length || result.candidates.some(row =>
    row.knowledge_version !== row.knowledge_id || (row.anchor_id !== null && row.source_revision !== row.current_source_revision))) fail();
  for (const leg of [result.embedding, result.reranker]) {
    const seen = new Set<string>();
    for (const row of leg.rank) {
      const candidate = candidates.get(row.knowledge_id);
      if (!candidate || seen.has(row.knowledge_id) || row.knowledge_version !== candidate.knowledge_version
        || row.anchor_id !== candidate.anchor_id || row.source_id !== candidate.source_id || row.source_revision !== candidate.source_revision) fail();
      seen.add(row.knowledge_id);
    }
    if (leg.complete && leg.rank.length !== result.candidate_count) fail();
  }
  const complete = result.embedding.complete && result.reranker.complete;
  const hasRank = result.embedding.rank.length > 0 || result.reranker.rank.length > 0;
  if (result.status === "EMPTY") {
    if (result.candidate_count !== 0 || result.complete || complete || result.embedding.complete || result.reranker.complete || hasRank || result.batches?.length) fail();
  } else {
    if (!result.candidate_count || result.complete !== complete
      || result.status !== (complete ? "AVAILABLE" : hasRank ? "PARTIAL" : "UNAVAILABLE")
      || !result.batches?.length || typeof result.ranking_basis !== "string") fail();
    const ids = result.batches!.flatMap(batch => batch.candidate_ids);
    if (ids.length !== candidates.size || new Set(ids).size !== ids.length || ids.some(id => !candidates.has(id))) fail();
  }
}

class MissingDocument extends ApiError {}
class MissingCourseActivity extends ApiError {}

// Only the exact Core activity-not-found receipt means there is no prior attempt.
// Unknown/missing routes or an unreadable store remain failures.
export async function readInitialCourseActivity<T>(activityId: string): Promise<{ kind: "missing" } | { kind: "found"; value: T }> {
  const observation = beginDiagnosticObservation();
  try { return { kind: "found", value: await executeCoreCommand<T>("learning_provider_activity_get", { activity_id: activityId }) }; }
  catch (error) {
    if (error instanceof MissingCourseActivity) return { kind: "missing" };
    recordDiagnosticFailure("learning_provider_activity_get", error, observation);
    throw error;
  }
}

// The first read may precede the first save. A missing route, an unreadable
// document, and a failed readback of an existing position are still failures.
export async function readInitialScenePosition(documentId: string): Promise<DocumentDto | null> {
  const observation = beginDiagnosticObservation();
  try { return await executeCoreCommand<DocumentDto>("document_get", { document_id: documentId }); }
  catch (error) {
    if (error instanceof MissingDocument) return null;
    recordDiagnosticFailure("document_get", error, observation);
    throw error;
  }
}

export async function coreCommand<T>(operation: CoreOperation, payload: Record<string, unknown> = {}): Promise<T> {
  const observation = beginDiagnosticObservation();
  try { return await executeCoreCommand<T>(operation, payload); }
  catch (error) {
    if (!["operation_failure_log_read","operation_failure_log_append","operation_failure_log_clear"].includes(operation)) recordDiagnosticFailure(operation, error, observation);
    throw error;
  }
}

async function executeCoreCommand<T>(operation: CoreOperation, payload: Record<string, unknown>): Promise<T> {
  if (operation === "personal_resources_query" || operation === "personal_resources_preview" || operation === "personal_resources_organize") {
    try {
      if(Object.keys(payload).length!==1 || !("body" in payload))throw new Error("invalid wrapper");
      assertCoreDto(operation==="personal_resources_query"?"PersonalResourceQuery":
        operation==="personal_resources_preview"?"PersonalResourcePreview":"PersonalResourceOrganize",payload.body);
    } catch { throw new ApiError(422,"请检查资源范围、固定版本和筛选条件。","incompatible"); }
  }
  if (operation === "mobile_materials") {
    try {
      if (Object.keys(payload).length !== 1 || !("body" in payload)) throw new Error("invalid wrapper");
      assertCoreDto("MobileMaterialRequest", payload.body);
    } catch {
      throw new ApiError(422, "交接请求不完整，已保留手机文件。", "incompatible");
    }
  }
  const teachingInput: Partial<Record<CoreOperation,string>> = {
    learning_deeptutor_question_turn:"DeepTutorQuestionTurnRequestDto",
    learning_deeptutor_question_turn_status:"DeepTutorQuestionTurnRequestDto",
      learning_deeptutor_question_turn_cancel:"DeepTutorQuestionTurnRequestDto",
    learning_deeptutor_question_accept:"DeepTutorQuestionAcceptRequestDto",
    learning_deeptutor_teaching_feedback:"DeepTutorTeachingFeedbackRequestDto",
  };
  if(teachingInput[operation]) {
    try { if(Object.keys(payload).length!==1||!("body" in payload))throw new Error("invalid wrapper");assertCoreDto(teachingInput[operation]!,payload.body); }
    catch { throw new ApiError(422,"教学请求格式无效；没有发送生成、接纳或反馈操作。","incompatible"); }
  }
  if(operation==="reading_place_read"||operation==="reading_place_write"){
    try {
      if(operation==="reading_place_read"){
        const keys=Object.keys(payload);
        if(keys.length!==0&&(keys.length!==2||typeof payload.source_id!=="string"||
          !/^[A-Za-z0-9_-]{1,128}$/.test(payload.source_id)||typeof payload.source_revision!=="string"||
          !/^[a-f0-9]{64}$/.test(payload.source_revision)))throw Error("invalid wrapper");
      }
      else {if(Object.keys(payload).length!==1||!("body" in payload))throw Error("invalid wrapper");assertReadingWrite(payload.body);}
    } catch {throw new ApiError(422,"阅读位置请求格式无效；未发送保存。","incompatible");}
  }
  if(operation==="model_configuration_probe"||operation==="model_configuration_probe_cancel"){
    try{
      if(Object.keys(payload).length!==1||!("body" in payload))throw Error("invalid wrapper");
      const request=assertModelConfigurationDto<{operation?:string;feature?:string}>(operation==="model_configuration_probe"?"ModelProbeRequest":"ModelProbeCancel",payload.body);
      if(request.operation==="inventory"&&request.feature!==undefined)throw Error("invalid feature");
    }catch{throw new ApiError(422,"连接检测请求无效，未发送。","incompatible");}
  }
  if (operation === "semantic_search") {
    try {
      if (Object.keys(payload).length !== 1 || !("body" in payload)) throw new Error("invalid payload");
      const query = assertCoreDto<SemanticSearchInput>("SemanticSearchInput", payload.body);
      if(query.model_selection && query.reranker) throw Error("mixed semantic selection");
    } catch { throw new ApiError(422, "语义查询输入无效；未发送请求。", "incompatible"); }
  }
  const invoke = window.__TAURI__?.core?.invoke;
  if (!invoke) throw new ApiError(0, "请在本地桌面应用打开此内容。", "offline");
  let result: unknown;
  try { result = await invoke("core_command", { request: { operation, payload } }); }
  catch (cause) {
    if((operation==="model_provider_resolve"||operation==="model_providers_list") &&
       (cause==="CORE_COMMAND_MODEL_PROVIDER_PAYLOAD_INVALID"||cause==="CORE_COMMAND_PAYLOAD_EMPTY_REQUIRED"))
      throw new ApiError(422,"模型预览请求未通过本机校验。","incompatible");
    if(operation.startsWith("public_research_") && typeof cause==="string" && /^CORE_COMMAND_PUBLIC_RESEARCH_/.test(cause))
      throw new ApiError(422,"公开检索请求未通过本机校验。","incompatible");
    throw new ApiError(502, "本地核心暂时无法响应，请保留草稿后重试。", "unavailable");
  }
  if (!result || typeof result !== "object") throw new ApiError(502, "本地核心返回格式无效。", "incompatible");
  const response = result as { status?: unknown; body?: unknown };
  if (typeof response.status !== "number" || !Number.isInteger(response.status)) throw new ApiError(502, "本地核心状态无效。", "incompatible");
  if (response.status < 200 || response.status >= 300) {
    if (operation === "mobile_materials") {
      const code = (response.body as {error?: unknown} | null)?.error;
      const hints = new Map([
        ["expired", "交接目标已变更或不属于这个资料库。请刷新，再从这里导出交接目标。"],
        ["identity", "资料包和已有收件记录不一致。请找回第一次导出的原包再核对。"],
        ["damaged", "这条记录没有通过完整性核对。请保留原包，先检查本地备份。"],
        ["progress", "这里只接收资料。手机上的阅读进度会保留，桌面读位未改变。"],
        ["capacity", "待处理的收件过多，请先核对已有资料。"],
        ["package", "资料包未通过核对。请使用手机导出的完整文件，最多 8 个附件，合计不超过 8 MiB。"],
      ]);
      const hint = typeof code === "string" && hints.get(code);
      throw new ApiError(response.status, hint || (response.status === 403 ? "手机收件需要由你在本机操作。" :
        response.status === 413 ? "交接文件过大，请在手机上分批导出。" :
        "本次交接结果尚未确认。请保留文件，刷新收件箱后再试。"));
    }
    if (operation === "model_provider_resolve" || operation === "model_providers_list") throw providerRefusal(response.status, response.body);
    if(operation==="document_check_execute"){
      const code=(response.body as {error?:unknown}|null)?.error;
      const messages:Record<string,string>={
        MODEL_PURPOSE_DISABLED:"文档核验模型已禁用，请在设置 → 模型与连接中调整。",
        MODEL_PURPOSE_UNBOUND:"文档核验深度模型未绑定，请在设置 → 模型与连接中配置。",
        MODEL_DOCUMENT_CHECK_UNSUPPORTED:"所选模型尚未接入专业核验；请在设置中选择支持的云端 OpenAI 兼容模型。",
        MODEL_CONFIGURATION_UNAVAILABLE:"模型配置无法读取；没有开始核验。"
      };
      if(typeof code==="string"&&Object.hasOwn(messages,code))throw new ApiError(response.status,messages[code]);
    }
    if(operation==="model_configuration_probe"||operation==="model_configuration_probe_cancel"){
      const code=(response.body as {error?:unknown}|null)?.error;
      const messages:Record<string,string>={
        PROVIDER_CONSENT_REQUIRED:"未获得本次连接或用量授权。请核对后重新确认。",
        PROVIDER_CREDENTIAL_UNAVAILABLE:"已保存凭证不可用，请检查安全存储。",
        PROVIDER_AUTH_FAILED:"服务拒绝凭证，请检查授权。",
        PROVIDER_PAYMENT_REQUIRED:"服务要求付费，本次未自动购买或充值。",
        PROVIDER_FORBIDDEN:"服务未授权此操作。",
        PROVIDER_NOT_FOUND:"服务地址或模型不存在，请核对配置。",
        PROVIDER_RATE_LIMITED:"供应商限制了请求速率或额度，不会自动重试。",
        PROVIDER_TIMEOUT:"检测超时，实际执行结果未知。",
        PROVIDER_CANCELLED:"检测已取消，供应商实际停止状态未知。",
        PROVIDER_MODEL_MISMATCH:"响应模型身份与保存配置不一致。",
        PROVIDER_INVALID_RESPONSE:"检测回执不能确认。",
        PROVIDER_UNSUPPORTED:"该协议或模型能力未接入此检测。",
        PROVIDER_BUSY:"模型正在处理其他请求，未自动排队。",
        MODEL_CONFIGURATION_CHANGED:"模型配置已变化，请重新读取后确认。",
        MODEL_PROBE_REQUEST_CONFLICT:"此检测已受理或结果未知，不会再次发送同一请求。",
      };
      throw new ApiError(response.status,typeof code==="string"&&Object.hasOwn(messages,code)?messages[code]:"检测未通过或结果未知。不会自动重试。");
    }
    if (operation.startsWith("public_research_")) {
      const reason=(response.body as {reason_code?:unknown}|null)?.reason_code;
      throw Object.assign(new ApiError(response.status,"公开检索请求未完成。"),{
        publicReason: typeof reason==="string" && /^[a-z_]{1,90}$/.test(reason)?reason:undefined,
      });
    }
    if (operation === "knowledge_ledger_list" && response.status === 405) {
      throw new ApiError(405, "当前后端版本不支持知识账本分页，可继续使用搜索。", "incompatible");
    }
    if (operation === "knowledge_ledger_list" && response.status === 409) {
      throw new ApiError(409, "工作区或恢复版本已变化，请重新打开知识账本。", "unavailable");
    }
    if (operation === "project_handoff_preview" || operation === "project_handoff_snapshot") {
      const code = (response.body as {code?:unknown} | null)?.code;
      const messages: Record<string,string> = {
        IDENTITY_MISMATCH: "工作区身份或恢复版本已变化；请重新取得引用，原页面仍保留。",
        NOT_FOUND: "此工作区没有指定的固定版本；未读取其他文档。",
        REFERENCE_MISMATCH: "固定版本指纹不一致；未替换为其他版本。",
        CONTENT_INVALID: "固定正文完整性核对失败；原文档未改变，请查看本地数据状态。",
        EXPIRED: "上下文引用已到期；请重新取得引用。",
        TOO_LARGE: "固定正文超过当前阅读限额；未截断或替换正文。",
        HUMAN_REQUIRED: "请在本机桌面的人类会话中读取此引用。",
        INVALID_INPUT: "上下文引用格式或有效期不符；请重新取得引用。",
      };
      const prefix = operation === "project_handoff_preview" ? "HANDOFF_PREVIEW_" : "HANDOFF_SNAPSHOT_";
      const message = typeof code === "string" && code.startsWith(prefix) ? messages[code.slice(prefix.length)] : undefined;
      throw new ApiError(response.status, message ?? "固定引用核对未完成；保留原页面后重试。", response.status === 401 || response.status === 403 ? "unauthorized" : "unavailable");
    }
    if (operation === "job_execute" && response.status === 409) {
      const p = payload as { job_id: string; request_id: string; body: { deadline_ms: number; split: boolean; words: boolean } };
      const admission = p.body && jobAdmissionRefusal(response.body, p);
      if (admission) throw new ApiError(409, "能力已禁用，原请求未受理；启用后可显式同请求重试。", "unavailable", undefined, admission);
    }
    const refusal = response.body as Record<string,unknown> | null;
    if (["course_openmaic_outline_generate","course_openmaic_interactive_outline_generate","course_openmaic_scene_generate"].includes(operation)
        && response.status===409 && refusal?.code==="MATERIAL_REVIEW_REQUIRED"
        && (refusal.worker_invoked===false || refusal.model_invoked===false)) {
      const error=new ApiError(409,"材料核对结果已变化，请重新核对固定版本。未发送给模型。");
      error.openMaicReason="MATERIAL_REVIEW_REQUIRED";
      throw error;
    }
    if (["course_openmaic_outline_generate","course_openmaic_interactive_outline_generate","course_openmaic_scene_generate"].includes(operation)
        && response.status===422 && refusal?.code==="AAK-VAL-001" && refusal.stage==="local_model"
        && refusal.retryable===false && (refusal.worker_outcome as {status?: unknown}|null)?.status==="MATERIAL_REVIEW_CHANGED") {
      const error=new ApiError(422,"模型已运行，校对决定已变化，生成结果未保存。");
      error.openMaicReason="MATERIAL_REVIEW_CHANGED";
      throw error;
    }
    if (["course_openmaic_outline_generate","course_openmaic_interactive_outline_generate","course_openmaic_scene_generate"].includes(operation)
        && refusal?.retryable === false && (
          (response.status === 422 && refusal.code === "AAK-VAL-001" && refusal.stage === "model_selection")
          || (response.status === 503 && refusal.stage === "local_model"
              && (refusal.worker_outcome as {reason?:unknown}|null)?.reason === "MODEL_SELECTION_REQUIRED"))) {
      const error = new ApiError(response.status,"请先选择已配置的本地模型。");
      error.openMaicReason = "MODEL_SELECTION";
      throw error;
    }
    if (operation === "course_openmaic_scene_generate" && response.status === 422
        && refusal?.code === "AAK-VAL-001" && refusal.stage === "slide_reply" && refusal.retryable === false
        && (refusal.worker_outcome as {status?: unknown} | null)?.status === "QUARANTINED") {
      const error = new ApiError(422, "课件格式未通过检查，未保存本章。");
      error.openMaicReason = "INVALID_SLIDE";
      throw error;
    }
    if (operation === "course_openmaic_outline_generate" && response.status === 422
        && refusal?.code === "AAK-VAL-001" && refusal.stage === "replay" && refusal.retryable === false) {
      const outcome = refusal.worker_outcome as {status?:unknown; differences?:unknown} | null;
      if (outcome?.status === "UPSTREAM_RESULT_NOT_ADMITTED" && Array.isArray(outcome.differences)
          && outcome.differences.some(d => d?.kind === "OUTLINE_COUNT_OR_SHAPE_UNSUPPORTED")) {
        const error = new ApiError(422, "大纲数量或结构不符合要求，未保存。");
        error.openMaicReason = "INVALID_OUTLINE";
        throw error;
      }
    }
    if ((operation === "course_openmaic_outline_generate" || operation === "course_openmaic_interactive_outline_generate"
        || operation === "course_openmaic_scene_generate") && refusal?.stage === "local_model" && refusal.retryable === false) {
      const outcome = refusal.worker_outcome as Record<string, unknown> | null;
      const reason = outcome?.status;
      if ((response.status === 504 && refusal.code === "AAK-WORKER-001" && (reason === "NO_FINAL_ANSWER" || reason === "MODEL_TIMEOUT"))
          || (response.status === 422 && refusal.code === "AAK-VAL-001"
            && (reason === "MODEL_REJECTED" || (reason === "INVALID_MODEL_OUTPUT" && outcome?.reason === "MODEL_NONSTOP")))) {
        const error = new ApiError(response.status, "本地模型未完成课件生成。");
        if (reason !== "INVALID_MODEL_OUTPUT") error.openMaicReason = reason;
        // Use only bounded measurements. The worker envelope may include private source or model text.
        const measurements = readMachineFailureDiagnostics({
          finish_reason: outcome?.finish_reason, max_tokens: outcome?.max_tokens,
          timeout_s: outcome?.timeout_s, usage: outcome?.usage,
        });
        if (measurements) error.openMaicMeasurements = measurements;
        throw error;
      }
    }
    if (operation==="learning_deeptutor_practice_import" && refusal?.code==="DEEPTUTOR_PRACTICE_IMPORT") {
      const rejected =
        response.status===503 && ["practice_worker_input_invalid","practice_worker_rejected"].includes(String(refusal.reason))
          ? "题库格式或题目位置未通过校验。请核对原件并另选题目。"
          : response.status===503 && ["practice_worker_unavailable","practice_worker_identity_mismatch"].includes(String(refusal.reason))
          ? "本地题库工具暂不可用。请检查应用运行状态后再试。"
          : response.status===404 && refusal.reason==="source_or_material_unavailable"
          || response.status===409 && refusal.reason==="invalid_or_changed_source_or_material"
          ? "题库或材料版本已变化或不可用。请重新读取后再选择。"
          : null;
      if (rejected) {
        const error=new ApiError(response.status,rejected);
        error.deeptutorImportRejected=true;
        throw error;
      }
    }
    if (operation === "learning_deeptutor_question_turn" && response.status === 409
      && refusal?.code === "DEEPTUTOR_QUESTION_TURN" && refusal.reason === "question_turn_capability_disabled"
      && refusal.retryable === false && refusal.prior_execution === "NOT_ADMITTED"
      && typeof refusal.request_id === "string"
      && refusal.request_id === (payload.body as {create_request_id?: string}).create_request_id) {
      const invocation = refusal.current_invocation as Record<string, unknown> | undefined;
      if (invocation?.worker_invoked === false && invocation.model_invoked === false) {
        const error = new ApiError(409, "练习出题已停用。本次未启动，可在资源管理启用后再生成。");
        error.deeptutorReason = "question_turn_capability_disabled";
        throw error;
      }
    }
    if (["learning_deeptutor_question_turn", "learning_deeptutor_question_turn_status", "learning_deeptutor_question_turn_cancel"].includes(operation)
      && response.status === 409 && refusal?.code === "DEEPTUTOR_QUESTION_TURN" && refusal.retryable === false
      && refusal.prior_execution === "UNVERIFIED") {
      const invocation = refusal.current_invocation as Record<string, unknown> | undefined;
      const reason = refusal.reason;
      if (invocation?.worker_invoked === false && invocation.model_invoked === false
        && (reason === "question_turn_execution_outcome_unresolved" || reason === "question_turn_request_id_conflict")) {
        const error = new ApiError(409, reason === "question_turn_request_id_conflict"
          ? "此请求编号与已保存请求不一致；请保留原记录，未重新生成。"
          : "原请求的结果尚未确认；请查询并保留恢复记录，未重新生成。");
        error.deeptutorReason = reason;
        throw error;
      }
    }
    if (["machine_answer","machine_retest"].includes(operation) && response.status === 503
      && refusal?.schema === "archeaxis.machine-call-failure/v1"
      && refusal.operation === (operation === "machine_answer" ? "answer" : "retest")
      && refusal.execution_state === "UNVERIFIED" && refusal.answer_published === false) {
      const reasons:Record<string,string> = {
        PROVIDER_INVALID_DESTINATION:"模型推理目的地无法核对", MODEL_CALL_FAILED:"模型服务调用失败", MODEL_CALL_TIMEOUT:"模型服务调用超时", NO_FINAL_ANSWER:"模型未返回最终答案",
        EMPTY_ANSWER:"模型答案为空", WORKER_TIMEOUT:"模型执行超时", OUTPUT_LIMIT:"模型输出超过限额",
        INVALID_OUTPUT:"模型输出格式无效", PIPE_DRAIN_FAILED:"模型进程输出收尾未确认", WORKER_FAILED:"模型执行失败",
      };
      if(typeof refusal.reason_code === "string" && Object.prototype.hasOwnProperty.call(reasons,refusal.reason_code)) {
        const diagnostics=readMachineFailureDiagnostics(refusal.diagnostics);
        throw new ApiError(503,`${reasons[refusal.reason_code]}；执行状态未确认，保留原请求。`,"unavailable",undefined,undefined,undefined,
          {reason_code:refusal.reason_code,execution_state:"UNVERIFIED",answer_published:false,...(diagnostics?{diagnostics}:{})});
      }
    }
    if (["machine_answer","machine_retest"].includes(operation) && refusal?.schema === "archeaxis.context-admission-refusal/v1") {
      const body=payload.body;
      const admission=response.status===403&&body&&typeof body==="object"&&!Array.isArray(body)
        ?await readMachineAdmissionRefusal(refusal,operation==="machine_answer"?"answer":"retest",body as Record<string,unknown>):undefined;
      if(!admission)throw new ApiError(502,"授权拒绝回执未绑定当前请求；保留冻结身份并核对历史。","incompatible");
      throw new ApiError(403,"恢复后的旧授权已隔离；本次调用未执行，历史请求执行仍未验证。","unauthorized",undefined,undefined,admission);
    }
    if (["machine_answer","machine_retest"].includes(operation) && refusal?.schema === "archeaxis.machine-execution-refusal/v1"
      && refusal.execution_state === "EXECUTED_BUT_WITHHELD" && refusal.answer_published === false
      && ((response.status === 403 && refusal.audit_status === "RECORDED" && typeof refusal.audit_task_id === "string" && /^withheld_[a-f0-9]{64}$/.test(refusal.audit_task_id))
        || (response.status === 500 && refusal.audit_status === "FAILED" && refusal.audit_task_id === null))) {
      throw new ApiError(response.status,"推理已经执行，答案未发布。", "unavailable", {
        execution_state:"EXECUTED_BUT_WITHHELD",answer_published:false,
        audit_status:refusal.audit_status as "RECORDED"|"FAILED",audit_task_id:refusal.audit_task_id as string|null,
      });
    }
    // One sentence for every failure sends someone looking in the wrong place: a missing object,
    // a refused argument and a core-side fault need different next actions.
    const reason = response.status === 409 ? "版本已变化，请保留当前草稿并重新读取。"
      : response.status === 401 || response.status === 403 ? "你暂时不能进行这项操作，请检查是否已获得授权。"
      : response.status === 404 ? "暂时找不到这项内容，请刷新列表后重试。"
      : response.status === 429 ? "正在处理其他任务，请稍后重试。"
      : response.status >= 500 ? "这项操作暂时未能完成，请查看问题记录后重试。"
      : "这项操作未获允许，请检查填写的内容后重试。";
    if (operation === "learning_provider_activity_get" && response.status === 404 && refusal?.reason === "practice_object_not_found")
      throw new MissingCourseActivity(404, reason);
    if (operation === "document_get" && response.status === 404 && refusal?.code === "AAK-DOC-002")
      throw new MissingDocument(404, reason);
    throw new ApiError(response.status, reason, response.status === 401 || response.status === 403 ? "unauthorized" : "unavailable");
  }
  if (["layout_read", "layout_write", "layout_recover"].includes(operation)) {
    try { return assertLayoutDto<T>("Snapshot", response.body); }
    catch { throw new ApiError(502, "布局回读格式无效，请保留当前布局。", "incompatible"); }
  }
  if (operation === "project_handoff_preview" || operation === "project_handoff_snapshot") {
    try { return assertHandoffDto<T>(operation === "project_handoff_preview" ? "Preview" : "Snapshot", response.body); }
    catch { throw new ApiError(502, "上下文引用回读格式不兼容，未打开正文。", "incompatible"); }
  }
  if (operation === "material_question_submit" && response.status === 202) {
    try { return assertMaterialQuestionDto<T>("MaterialQuestionAdmissionDto", response.body); }
    catch { throw new ApiError(502, "材料异步受理回执结构不兼容；保留原请求并查询。", "incompatible"); }
  }
  if (operation === "semantic_search") {
    try { checkSemanticReadback(response.body, payload.body as SemanticSearchInput); }
    catch { throw new ApiError(502, "语义查询回读不完整或身份不一致。", "incompatible"); }
  }
  if (operation === "document_graph" && payload.provenance === true) {
    try { checkRelationProvenance(response.body); return response.body as T; }
    catch { throw new ApiError(502, "关系来源回读格式不兼容。", "incompatible"); }
  }
  if(operation==="model_configuration_probe"||operation==="model_configuration_probe_cancel"){
    try{return assertModelConfigurationDto<T>(operation==="model_configuration_probe"?"ModelProbeReceipt":"ModelProbeCancelReceipt",response.body);}
    catch{throw new ApiError(502,"检测回执格式不兼容，实际结果未知。","incompatible");}
  }
  const schema = responseSchemas[operation];
  if (["ui_state_read", "ui_state_write", "ui_state_clear_saved", "ui_state_clear_job", "ui_state_clear_machine", "ui_state_recover"].includes(operation)) {
    try { return assertUiWorkingState<T>("Read", response.body); }
    catch { throw new ApiError(502, "工作草稿保全回读格式无效，当前编辑内容仍保留。", "incompatible"); }
  }
  try { return operation === "ai_assets_list" || operation === "ai_asset_packet" ? assertAiAssetDto<T>(operation === "ai_assets_list" ? "AiAssetsPage" : "AssetPacketResponse",response.body) : operation === "collection_query" ? assertCollectionDto<T>("CollectionQueryDto",response.body) : teachingResponses[operation] ? assertTeachingDto<T>(teachingResponses[operation]!,response.body) : (operation === "model_configuration_get" || operation === "model_configuration_put" || operation === "model_configuration_resolve") && schema ? assertModelConfigurationDto<T>(schema, response.body) : schema ? assertCoreDto<T>(schema, response.body) : response.body as T; }
  catch { throw new ApiError(502, "本地核心内容结构不兼容。", "incompatible"); }
}

export function listKnowledgeLedger(cursor?: string): Promise<KnowledgeLedgerDto> {
  return coreCommand("knowledge_ledger_list", cursor === undefined ? {} : {cursor});
}

export async function verifyCanonicalCore(): Promise<void> {
  const version = await coreCommand<unknown>("system_version");
  if (!version || typeof version !== "object") throw new ApiError(502, "Core identity missing", "incompatible");
  const identity = version as Record<string, unknown>;
  if (identity.runtime !== "archeaxis-api" || identity.contract !== "0.1.0-outline"
    || !Number.isInteger(identity.schema_version) || (identity.schema_version as number) < 1) {
    throw new ApiError(502, "Core identity incompatible", "incompatible");
  }
  const parts=typeof identity.sqlite_version === "string" ? identity.sqlite_version.split(".").map(Number) : [];
  const [major,minor,patch]=parts;
  const fixed=parts.length===3&&parts.every(Number.isInteger)&&(major>3||(major===3&&(minor>51||(minor===51&&patch>=3)||(minor===50&&patch>=7)||(minor===44&&patch>=6))));
  if(!fixed)throw new ApiError(502,"本地核心需更新。","incompatible");
}

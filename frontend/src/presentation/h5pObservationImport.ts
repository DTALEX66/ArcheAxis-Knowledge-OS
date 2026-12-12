import { ApiError } from "../api/client";
import { coreCommand } from "../api/core";
import type { AnchorResolutionDto, KnowledgeDto } from "../api/generated/core-contract";
import type { RecordPage, RecordView, TeachingRecord, WriteReceipt } from "../api/generated/teaching-contract";
import { object, sameValue, sha256 } from "./exchangeProof";
import { isH5pObservation, projectH5pCapture, retainedH5pSource, type H5pMaterial } from "./h5pContinuation";
import { H5P_PACKAGE_MAX_BYTES, h5pQuestionParameters } from "./h5pQuestionPackage";
import { confirmedImport } from "./importReceipt";

const SHA = /^[a-f0-9]{64}$/;
const ID = /^[a-zA-Z0-9_.:-]{1,128}$/;
const MAX_CAPTURE_BYTES = 1_500_000;
const PURPOSE = "external H5P.MultiChoice activity observation";
type Workspace = { workspaceId: string; epoch: string };
type Binding = { source: string; anchor: string; reviewVersion: string };

async function workspace(): Promise<Workspace> {
  const state = await coreCommand<{ workspace_id: string; restore_epoch: string; recovery_requires_confirmation: boolean }>("ui_state_read");
  if (!state.workspace_id || !state.restore_epoch || state.recovery_requires_confirmation)
    throw new Error("请先恢复当前工作区。");
  return { workspaceId: state.workspace_id, epoch: state.restore_epoch };
}

function captureJson(bytes: Uint8Array) {
  try {
    return object(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  } catch {
    throw new Error("请选择有效的 H5P 外部捕获 JSON。");
  }
}

async function fixedKnowledge(material: H5pMaterial): Promise<Binding> {
  const item = await coreCommand<KnowledgeDto>("knowledge_get", { id: material.knowledge_id });
  if (item.knowledge_id !== material.knowledge_id || !item.version
    || !["candidate", "accepted"].includes(item.status) || !item.anchor_id || !item.source_id) throw new Error("所选固定知识版本缺少可核对的参数锚点。");
  const result = await coreCommand<AnchorResolutionDto>("anchor_resolve", { source_id: item.source_id, anchor_id: item.anchor_id });
  if (result.status !== "CURRENT" || result.anchor_id !== item.anchor_id || result.source_id !== item.source_id
    || result.source_revision !== material.params_sha256 || result.current_source_revision !== material.params_sha256)
    throw new Error("知识的参数锚点已失效或与所选 H5P 原件不符。");
  return { source: item.source_id, anchor: item.anchor_id, reviewVersion: item.version };
}

export async function previewH5pObservation(knowledgeId: string, original: File, selectedCapture: File) {
  if (!original.name.toLowerCase().endsWith(".h5p") || original.size < 22 || original.size > H5P_PACKAGE_MAX_BYTES)
    throw new Error("请选择不超过 8 MiB 的原始 .h5p 课件。");
  if (!selectedCapture.name.toLowerCase().endsWith(".json") || !selectedCapture.size || selectedCapture.size > MAX_CAPTURE_BYTES)
    throw new Error("请选择不超过 1.5 MB 的 H5P 外部捕获 JSON。");
  const scope = await workspace();
  const [originalRaw, captureRaw] = await Promise.all([original.arrayBuffer(), selectedCapture.arrayBuffer()]);
  const originalBytes = new Uint8Array(originalRaw);
  const captureBytes = new Uint8Array(captureRaw);
  if (originalBytes.length !== original.size || captureBytes.length !== selectedCapture.size)
    throw new Error("所选文件未完整读取，请重新选择。");
  const capture = captureJson(captureBytes);
  const [packageSha, captureSha] = await Promise.all([sha256(originalBytes), sha256(captureBytes)]);
  if (capture.official_source_archive_sha256 !== packageSha
    || typeof capture.fixed_extracted_params_sha256 !== "string" || !SHA.test(capture.fixed_extracted_params_sha256)
    || typeof capture.original_subcontent_id !== "string" || !ID.test(capture.original_subcontent_id))
    throw new Error("外部捕获与所选原件摘要、固定参数或子题身份不符。");
  const material = { knowledge_id: knowledgeId, package_sha256: packageSha,
    params_sha256: capture.fixed_extracted_params_sha256, subcontent_id: capture.original_subcontent_id };
  const packageParams = await h5pQuestionParameters(originalBytes, material.subcontent_id);
  const binding = await fixedKnowledge(material);
  const params = await retainedH5pSource(binding.source, material.params_sha256);
  if (!sameValue(params, packageParams)) throw new Error("原件中的选定题目与固定知识的参数原件不同。");
  const projection = projectH5pCapture(capture, params, material);
  const attempt = "desktop-" + captureSha;
  const recordId = "h5p-" + await sha256(new TextEncoder().encode(JSON.stringify([material, attempt])));
  return { scope, binding, material, projection, recordId, captureSha, captureBytes,
    capture: selectedCapture.name, original: original.name };
}

export type H5pObservationPreview = Awaited<ReturnType<typeof previewH5pObservation>>;

function observationRecord(prepared: H5pObservationPreview, source: string, record_id = prepared.recordId): TeachingRecord {
  return {
    schema: "archeaxis.teaching-record/v2", record_id, kind: "observation",
    knowledge_id: prepared.material.knowledge_id, knowledge_version: prepared.material.knowledge_id,
    course_id: null, parent_id: null, purpose: PURPOSE, scope: "personal", privacy: "local_only",
    content: JSON.stringify({
      schema: "archeaxis.h5p-external-multichoice/v1", material: prepared.material,
      params_source: prepared.binding.source, capture_source: source, capture_sha256: prepared.captureSha,
      ...prepared.projection,
    }),
    feedback_class: null, assessment_id: null, rubric_version: null, assisted: true, producer_kind: "external_material",
  };
}

async function findRecord(record_id: string): Promise<RecordView | null> {
  try {
    const row = await coreCommand<RecordView>("teaching_get", { record_id });
    if (row.record.record_id !== record_id) throw new Error("教学观察身份不符。");
    return row;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

// Older CLI attempts did not store their unhashed attempt ID. Bind the exact
// material and original capture bytes before treating them as the same observation.
async function findExisting(prepared: H5pObservationPreview, active: () => boolean): Promise<RecordView | null> {
  const sameId = await findRecord(prepared.recordId);
  if (sameId) return sameId;
  let cursor: string | null = null;
  const seen = new Set<string>();
  do {
    if (!active()) throw new Error("预览已关闭。");
    const page: RecordPage = await coreCommand("teaching_list", cursor ? { cursor } : {});
    const legacy = page.items.find(row => {
      if (!isH5pObservation(row)) return false;
      const content = object(JSON.parse(row.record.content));
      return sameValue(content.material, prepared.material) && content.capture_sha256 === prepared.captureSha;
    });
    if (legacy) {
      const current = await findRecord(legacy.record.record_id);
      if (!current) throw new Error("已存在的观察未获确认。");
      return current;
    }
    cursor = page.next_cursor;
    if (cursor && seen.has(cursor)) throw new Error("教学历史分页未获确认。");
    if (cursor) seen.add(cursor);
  } while (cursor);
  return null;
}

function expectedRecord(prepared: H5pObservationPreview, row: RecordView, source?: string) {
  if (row.withdrawn) throw new Error("这条固定观察已撤回，原记录保持历史状态。");
  const { content, ...identity } = row.record;
  const received = object(JSON.parse(content));
  if (typeof received.capture_source !== "string" || !received.capture_source || row.scoring_status !== "not_scored"
    || (source !== undefined && received.capture_source !== source))
    throw new Error("同一观察 ID 已登记其他内容。");
  const { content: expected, ...expectedIdentity } = observationRecord(prepared, received.capture_source, row.record.record_id);
  if (!sameValue(identity, expectedIdentity) || !sameValue(received, JSON.parse(expected)))
    throw new Error("同一观察 ID 已登记其他内容。");
  return received.capture_source;
}

function captureBody(prepared: H5pObservationPreview) {
  let binary = "";
  for (let offset = 0; offset < prepared.captureBytes.length; offset += 8192)
    binary += String.fromCharCode(...prepared.captureBytes.subarray(offset, offset + 8192));
  return { name: prepared.capture.replace(/[\\/\u0000-\u001f]/g, "_"), content_base64: btoa(binary) };
}

export class H5pCaptureRetained extends Error {
  constructor(public sourceId: string, public originalSha256: string, cause: unknown) {
    super("捕获原件已保留，教学观察尚未确认。可用同一份文件重试。", { cause });
  }
}

export async function saveH5pObservation(prepared: H5pObservationPreview, active: () => boolean) {
  async function recheck() {
    if (!active() || !sameValue(await workspace(), prepared.scope) || !active())
      throw new Error("工作区已变化，请在当前工作区重新预览。");
  }
  await recheck();
  if (!sameValue(await fixedKnowledge(prepared.material), prepared.binding))
    throw new Error("所选知识的固定参数锚点已变化，请重新预览。");
  const existing = await findExisting(prepared, active);
  if (existing) {
    const source = expectedRecord(prepared, existing);
    await retainedH5pSource(source, prepared.captureSha);
    await recheck();
    const current = await findRecord(existing.record.record_id);
    if (!current) throw new Error("已保存观察的读回未确认。");
    expectedRecord(prepared, current, source);
    return { item: current, duplicate: true };
  }
  if (await sha256(prepared.captureBytes) !== prepared.captureSha)
    throw new Error("预览后的捕获原件已变化，请重新预览。");
  await recheck();
  const receipt = confirmedImport(await coreCommand("source_import", { body: captureBody(prepared) }), prepared.captureSha);
  try {
    await retainedH5pSource(receipt.source_id, prepared.captureSha);
    if (!sameValue(await fixedKnowledge(prepared.material), prepared.binding))
      throw new Error("所选知识的固定锚点已变化。");
    await recheck();
    const concurrent = await findExisting(prepared, active);
    if (concurrent) {
      expectedRecord(prepared, concurrent, receipt.source_id);
      return { item: concurrent, duplicate: true };
    }
    if (!active()) throw new Error("预览已关闭。");
    const body = observationRecord(prepared, receipt.source_id);
    const result = await coreCommand<WriteReceipt>("teaching_create", { body });
    expectedRecord(prepared, result.item, receipt.source_id);
    const current = await findRecord(prepared.recordId);
    if (!active() || !current || result.item.content_sha256 !== current.content_sha256)
      throw new Error("已保存观察的读回未确认。");
    expectedRecord(prepared, current, receipt.source_id);
    return { item: current, duplicate: result.duplicate };
  } catch (error) {
    throw new H5pCaptureRetained(receipt.source_id, prepared.captureSha, error);
  }
}

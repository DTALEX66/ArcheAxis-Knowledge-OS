import { coreCommand } from "../api/core";
import type { KnowledgeDto, OriginalDto } from "../api/generated/core-contract";
import type { RecordView } from "../api/generated/teaching-contract";
import { object, sameValue, sha256, verifiedOriginal } from "./exchangeProof";
import { H5P_PACKAGE_MAX_BYTES, h5pQuestionParameters } from "./h5pQuestionPackage";

const SCHEMA = "archeaxis.h5p-external-multichoice/v1";
const ANSWERED = "http://adlnet.gov/expapi/verbs/answered";
const SHA = /^[a-f0-9]{64}$/;
const ID = /^[a-zA-Z0-9_.:-]{1,128}$/;
const KNOWLEDGE_ID = /^[a-zA-Z0-9_.:-]{1,256}$/;
const LOCAL_JSON_BASE64_MAX = 2_000_000;

export type H5pMaterial = { knowledge_id: string; package_sha256: string; params_sha256: string; subcontent_id: string };
type Observation = { material: H5pMaterial; paramsSource: string; captureSource: string; captureSha256: string; payload: Record<string, unknown> };

function observation(row: RecordView): Observation {
  const record = row.record;
  if (!/^h5p-[a-f0-9]{64}$/.test(record.record_id) || record.kind !== "observation"
    || record.privacy !== "local_only" || record.scope !== "personal" || record.producer_kind !== "external_material"
    || row.scoring_status !== "not_scored") throw new Error("所选记录不是受支持的 H5P 外部观察。");
  const payload = object(JSON.parse(record.content));
  const { knowledge_id, package_sha256, params_sha256, subcontent_id } = object(payload.material);
  if (payload.schema !== SCHEMA || knowledge_id !== record.knowledge_id || knowledge_id !== record.knowledge_version
    || typeof knowledge_id !== "string" || !KNOWLEDGE_ID.test(knowledge_id)
    || typeof package_sha256 !== "string" || !SHA.test(package_sha256)
    || typeof params_sha256 !== "string" || !SHA.test(params_sha256)
    || typeof subcontent_id !== "string" || !ID.test(subcontent_id)
    || typeof payload.params_source !== "string" || !payload.params_source
    || typeof payload.capture_source !== "string" || !payload.capture_source
    || typeof payload.capture_sha256 !== "string" || !SHA.test(payload.capture_sha256)) {
    throw new Error("H5P 观察的固定知识、原件或捕获身份无法核对。");
  }
  return { material: { knowledge_id, package_sha256, params_sha256, subcontent_id },
    paramsSource: payload.params_source, captureSource: payload.capture_source, captureSha256: payload.capture_sha256, payload };
}

export function isH5pObservation(row: RecordView): boolean {
  try {
    observation(row);
    return true;
  } catch {
    return false;
  }
}

export async function retainedH5pSource(source_id: string, sha256: string) {
  const original = await coreCommand<OriginalDto>("source_original", { source_id });
  if (typeof original.content_base64 !== "string" || original.content_base64.length > LOCAL_JSON_BASE64_MAX)
    throw new Error("保全的 H5P 参数或捕获超出核验范围。");
  const bytes = await verifiedOriginal({ source_id, sha256 }, original);
  return object(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
}

function projectAnswered(event: Record<string, unknown>, optionCount: number) {
  const result = object(event.result);
  const response = result.response;
  if (event.interaction_type !== "choice" || typeof response !== "string"
    || !/^[0-9]{1,3}(?:\[,\][0-9]{1,3})*$/.test(response)) throw new Error("外部答题事件无效。");
  const choices = response.split("[,]").map(Number);
  if (new Set(choices).size !== choices.length || choices.some(choice => choice >= optionCount))
    throw new Error("外部答题事件引用了无效选项。");
  const fields: Record<string, unknown> = { response };
  for (const key of ["completion", "success"] as const) {
    if (!Object.hasOwn(result, key)) continue;
    if (typeof result[key] !== "boolean") throw new Error("外部答题事件状态无效。");
    fields[key] = result[key];
  }
  if (Object.hasOwn(result, "score")) {
    const score = object(result.score);
    if (Object.entries(score).some(([key, value]) => !["min", "max", "raw", "scaled"].includes(key)
      || typeof value !== "number" || !Number.isFinite(value))) throw new Error("外部分数格式无效。");
    fields.score = score;
  }
  if (Object.hasOwn(result, "duration")) {
    if (typeof result.duration !== "string" || !/^P[0-9YMDTHS.W]{1,60}$/.test(result.duration))
      throw new Error("外部答题事件时长无效。");
    fields.duration = result.duration;
  }
  return { verb: ANSWERED, interaction_type: "choice", result: fields };
}

export function projectH5pCapture(capture: Record<string, unknown>, params: Record<string, unknown>, material: H5pMaterial) {
  if (capture.official_source_archive_sha256 !== material.package_sha256
    || capture.fixed_extracted_params_sha256 !== material.params_sha256
    || capture.original_subcontent_id !== material.subcontent_id) throw new Error("外部捕获不属于所选固定课件。");
  const options = params.answers;
  if (!Array.isArray(options) || options.length < 2 || options.length > 256 || typeof params.question !== "string"
    || !options.every(option => typeof object(option).text === "string")) throw new Error("原件题目不符合 MultiChoice 格式。");
  const choices = object(capture.external_draft_state).answers;
  if (!Array.isArray(choices) || new Set(choices).size !== choices.length
    || choices.some(choice => !Number.isInteger(choice) || choice < 0 || choice >= options.length))
    throw new Error("保留的 H5P 选择无效。");
  if (!Array.isArray(capture.events) || capture.events.length > 512) throw new Error("外部事件序列超出核验范围。");
  const events = capture.events.map(object);
  const id = events[0]?.object_id;
  if (events.length && (typeof id !== "string" || !id || events.some(event => event.object_id !== id)))
    throw new Error("外部事件跨越了不同题目。");
  const answered = events.filter(event => event.verb === ANSWERED);
  if (answered.length > 1) throw new Error("同一捕获包含多次提交。");
  const draft = { answers: choices as number[] };
  return { external_draft_state: draft,
    external_answered: answered.length ? projectAnswered(answered[0], options.length) : null };
}

function checkProjection(capture: Record<string, unknown>, params: Record<string, unknown>, selected: Observation) {
  const projection = projectH5pCapture(capture, params, selected.material);
  const projected = { schema: SCHEMA, material: selected.material, params_source: selected.paramsSource,
    capture_source: selected.captureSource, capture_sha256: selected.captureSha256, ...projection };
  if (!sameValue(projected, selected.payload)) throw new Error("观察正文与保全的原始捕获不一致。");
  return projection.external_draft_state;
}

function assertCurrent(row: RecordView, current: RecordView) {
  if (current.withdrawn) throw new Error("此观察已撤回，不能继续外部作答。");
  if (row.record.record_id !== current.record.record_id || row.content_sha256 !== current.content_sha256
    || !sameValue(row.record, current.record)) throw new Error("观察已变化，请重新读取 H5P 历史。");
}

export async function prepareH5pContinuation(row: RecordView, bytes: Uint8Array) {
  if (bytes.length < 22 || bytes.length > H5P_PACKAGE_MAX_BYTES)
    throw new Error("请选择不超过 8 MiB 的原始 .h5p 课件。");
  const id = row.record.record_id;
  const first = await coreCommand<RecordView>("teaching_get", { record_id: id });
  assertCurrent(row, first);
  const selected = observation(first);
  if (await sha256(bytes) !== selected.material.package_sha256)
    throw new Error("所选 H5P 原件与观察记录的原件摘要不一致。");
  const packageParams = await h5pQuestionParameters(bytes, selected.material.subcontent_id);
  const knowledge = await coreCommand<KnowledgeDto>("knowledge_get", { id: selected.material.knowledge_id });
  if (knowledge.knowledge_id !== selected.material.knowledge_id || knowledge.source_id !== selected.paramsSource
    || typeof knowledge.anchor_id !== "string" || !knowledge.anchor_id) throw new Error("固定知识版本的来源锚点无法核对。");
  const [params, capture] = await Promise.all([
    retainedH5pSource(selected.paramsSource, selected.material.params_sha256),
    retainedH5pSource(selected.captureSource, selected.captureSha256),
  ]);
  if (!sameValue(packageParams, params)) throw new Error("H5P 原件中的选定题目与已保全参数不一致。");
  const draft = checkProjection(capture, params, selected);

  // The capture may have been withdrawn while file and source verification was in flight.
  assertCurrent(first, await coreCommand<RecordView>("teaching_get", { record_id: id }));
  return {
    record_id: id, material: selected.material, scoring_status: "not_scored",
    player: { name: "h5p-standalone", version: "3.8.2",
      options: { saveFreq: 100, contentUserData: [{ state: JSON.stringify(draft) }] } },
  };
}

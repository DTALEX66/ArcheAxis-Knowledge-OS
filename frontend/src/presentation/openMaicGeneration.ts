import { coreCommand, type CoreOperation } from "../api/core";
import type { DocumentDto } from "../api/generated/core-contract";
import { documentRequestIdentity } from "./documentRequestIdentity";
import { object, pinnedDocument, sameValue, sha256 } from "./exchangeProof";
import type { PendingOpenMaic } from "./coreWorkingState";

export type DocumentPin = Pick<DocumentDto, "document_id" | "version" | "content_sha256">;
export type OutlineMode = "lesson" | "interactive";
export type OutlineChoice = { id: string; title: string; kind: string; index: number };
export type CourseReviewPin = { issue_id: string; revision: number };
type GenerationReview =
  | { require_confirmed_review: true; confirmed_review: CourseReviewPin }
  | { require_confirmed_review: false; confirmed_review?: never };

const outlines = {
  lesson: {
    operation: "course_openmaic_outline_generate",
    prefix: "openmaic_outline_generate_",
    field: "archeaxis_openmaic_outline_generate_candidate",
    savedSchema: "archeaxis.openmaic-outline-generate-document/v1",
    receiptSchema: "archeaxis.openmaic-outline-generate-persistence/v1",
  },
  interactive: {
    operation: "course_openmaic_interactive_outline_generate",
    prefix: "openmaic_interactive_outline_generate_",
    field: "archeaxis_openmaic_interactive_outline_generate_candidate",
    savedSchema: "archeaxis.openmaic-interactive-outline-generate-document/v1",
    receiptSchema: "archeaxis.openmaic-interactive-outline-generate-persistence/v1",
  },
} as const;

export type OutlineRequest = { stage: "outline"; id: string; expectedDocument: string; mode: OutlineMode;
  material: DocumentPin; sourceText: string; requirement: string };
export type SceneRequest = { stage: "scene"; id: string; expectedDocument: string;
  material: DocumentPin; outline: DocumentPin; choice: OutlineChoice;
  quizBasis?: "outline" | "source" | null;
  sourceContext?: {document: DocumentPin; excerpt_bytes: number; excerpt_sha256: string} };
export type GenerationRequest = OutlineRequest | SceneRequest;
type OutlineIdentity = Omit<OutlineRequest, "sourceText">;
type SceneIdentity = Omit<SceneRequest, "choice"> & { choice: Pick<OutlineChoice, "id" | "index"> };

export function documentPin(document: DocumentPin): DocumentPin {
  const { document_id, version, content_sha256 } = document;
  return { document_id, version, content_sha256 };
}

export async function readSelectedMaterial(pick: DocumentPin): Promise<DocumentDto> {
  const doc = pinnedDocument(await coreCommand<DocumentDto>("document_version", {
    document_id: pick.document_id, version: pick.version,
  }), pick.document_id);
  if (!sameValue(documentPin(doc), documentPin(pick))) throw new Error("所选资料的固定版本无法核对。");
  if (!doc.text_projection.trim()) throw new Error("所选版本没有可用于生成的正文，请选择其他资料。");
  return doc;
}

export async function resultIdentity(id: string, prefix: string) {
  const first = await documentRequestIdentity(id);
  return documentRequestIdentity(prefix + first.slice("doc_req_".length));
}

async function newIdentity(prefix: string, tag = "") {
  const id = tag + crypto.randomUUID();
  return { id, expectedDocument: await resultIdentity(id, prefix) };
}

export async function prepareOutline(material: DocumentDto, requirement: string, mode: OutlineMode): Promise<OutlineRequest> {
  const identity = await newIdentity(outlines[mode].prefix);
  return { stage: "outline", ...identity, mode, material: documentPin(material),
    sourceText: material.text_projection, requirement };
}

// PendingOpenMaic has no source-context field. This permitted opaque request token marks
// only the stricter cold-read proof. A token is never consent to transfer source text.
const groundedQuizToken = "source_quiz_";
const strictQuizReceipt = new RegExp("^" + groundedQuizToken + "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$");

export function quizExcerpt(material: DocumentDto, doc: DocumentDto) {
  const invalid = "无法核对出题原文，请重新选择资料。";
  try {
    const { frame } = outlineEnvelope(doc);
    const text = frame.source_text;
    if (!sameValue(frame.source, documentPin(material)) || typeof text !== "string" || !text.trim()
      || text.includes("\0") || !material.text_projection.includes(text)) return { error: invalid } as const;
    const bytes = new TextEncoder().encode(text).length;
    if (bytes > 8192) return { error: "出题原文超过 8,192 字节，未截断。请选择更短的资料。" } as const;
    return { text, bytes } as const;
  } catch { return { error: invalid } as const; }
}

async function quizSourceContext(material: DocumentDto, doc: DocumentDto) {
  const source = quizExcerpt(material, doc);
  if ("error" in source) throw new Error(source.error);
  return { document: documentPin(material), excerpt_bytes: source.bytes,
    excerpt_sha256: await sha256(new TextEncoder().encode(source.text)) };
}

export async function prepareScene(material: DocumentDto, doc: DocumentDto, choice: OutlineChoice, quizBasis: "outline" | "source" | null): Promise<SceneRequest> {
  if (choice.kind === "quiz" && !quizBasis) throw new Error("请先确认本次出题依据。");
  let sourceContext: SceneRequest["sourceContext"];
  if (choice.kind === "quiz") {
    if (quizBasis === "source") sourceContext = await quizSourceContext(material, doc);
    const current = pinnedDocument(await coreCommand<DocumentDto>("document_get", {
      document_id: material.document_id,
    }), material.document_id);
    if (!sameValue(documentPin(current), documentPin(material)) || current.text_projection !== material.text_projection) {
      throw new Error("资料版本已变化，已保留原版本，未发送出题请求。");
    }
  }
  return { stage: "scene", ...await newIdentity("openmaic_scene_", sourceContext ? groundedQuizToken : ""),
    material: documentPin(material), outline: documentPin(doc), choice, quizBasis, sourceContext };
}

export function outlineChoices(document: DocumentDto, request: OutlineIdentity): OutlineChoice[] {
  const saved = object(object(object(document.editor_json).attrs)[outlines[request.mode].field]);
  const frame = object(saved.request_frame);
  if (saved.schema !== outlines[request.mode].savedSchema || saved.create_request_id !== request.id
    || !sameValue(frame.source, request.material) || frame.requirement !== request.requirement
    || saved.human_review_required !== true || saved.response_origin !== "LOCAL_MODEL_UNVERIFIED"
    || !Array.isArray(saved.outlines) || !saved.outlines.length) throw new Error("大纲回读与固定生成请求不符。");
  reviewFromFrame(frame);
  const ids = new Set<string>();
  return saved.outlines.map((value, index) => {
    const row = object(value);
    const { id, type, title } = row;
    if (typeof id !== "string" || !id || typeof title !== "string" || !title.trim()
      || typeof type !== "string" || ids.has(id)) throw new Error("大纲章节无法核对。");
    ids.add(id);
    return { id, title, kind: type, index };
  });
}

const sceneReceiptSchema: Record<string, string> = {
  slide: "archeaxis.openmaic-slide-persistence/v1",
  quiz: "archeaxis.openmaic-quiz-persistence/v1",
  interactive: "archeaxis.openmaic-interactive-persistence/v1",
};

export const canGenerateScene = (row: OutlineChoice) => Object.hasOwn(sceneReceiptSchema, row.kind);

async function fixedResult(expectedDocument: string) {
  const doc = pinnedDocument(await coreCommand<DocumentDto>("document_version", {
    document_id: expectedDocument, version: 1,
  }), expectedDocument);
  if (doc.version !== 1) throw new Error("固定生成结果的版本无法核对。");
  return doc;
}

// Only the two generated namespaces can continue an existing local outline.
// A similar title, a replay document or an imported lesson is not proof of generation.
export function isStoredOutline(doc: DocumentDto) {
  try {
    const attrs = object(object(doc.editor_json).attrs);
    return Object.values(outlines).some(({ field }) => Object.hasOwn(attrs, field));
  } catch { return false; }
}

function outlineEnvelope(doc: DocumentDto) {
  const attrs = object(object(doc.editor_json).attrs);
  const modes = (["lesson", "interactive"] as const).filter(mode => Object.hasOwn(attrs, outlines[mode].field));
  if (modes.length !== 1 || Object.hasOwn(attrs, "archeaxis_openmaic_outline_candidate")) {
    throw new Error("无法确认大纲类型。");
  }
  const mode = modes[0];
  const saved = object(attrs[outlines[mode].field]);
  const frame = object(saved.request_frame);
  return { mode, saved, frame };
}

function reviewFromFrame(frame: Record<string, unknown>): CourseReviewPin | undefined {
  if (!Object.hasOwn(frame, "confirmed_review")) return undefined;
  const pin = object(frame.confirmed_review);
  if (Object.keys(pin).length !== 2 || typeof pin.issue_id !== "string" || !/^[A-Za-z0-9_.-]{1,160}$/.test(pin.issue_id)
    || typeof pin.revision !== "number" || !Number.isSafeInteger(pin.revision) || pin.revision < 1) {
    throw new Error("无法核对原大纲的资料校对记录。");
  }
  return { issue_id: pin.issue_id, revision: pin.revision };
}

export function outlineReview(doc: DocumentDto) {
  return reviewFromFrame(outlineEnvelope(doc).frame);
}

async function verifiedOutline(doc: DocumentDto, material: DocumentDto) {
  const mismatch = "原资料、大纲或章节与生成请求不符。";
  const { mode, saved, frame } = outlineEnvelope(doc);
  const { requirement } = frame, id = saved.create_request_id;
  if (typeof id !== "string" || !id || frame.create_request_id !== id
    || typeof requirement !== "string" || !requirement.trim() || frame.source_text !== material.text_projection
    || await resultIdentity(id, outlines[mode].prefix) !== doc.document_id) throw new Error(mismatch);
  const choices = outlineChoices(doc, { stage: "outline", id, expectedDocument: doc.document_id,
    mode, material: documentPin(material), requirement });
  return { material, mode, requirement, outline: { doc, choices } };
}

async function fixedOutlineDocument(pick: DocumentPin) {
  const mismatch = "无法核对已存大纲或原资料版本。";
  if (pick.version !== 1) throw new Error(mismatch);
  const doc = await fixedResult(pick.document_id);
  if (!sameValue(documentPin(doc), documentPin(pick))) throw new Error(mismatch);
  return doc;
}

// Read-only continuation of a completed result. Never create a pending request to recover it.
export async function readStoredOutline(pick: DocumentPin) {
  return readGeneratedOutline(pick, await fixedOutlineDocument(pick));
}

async function readGeneratedOutline(pick: DocumentPin, doc: DocumentDto) {
  const mismatch = "无法核对已存大纲或原资料版本。";
  const { mode, saved, frame } = outlineEnvelope(doc);
  const source = object(frame.source);
  const { document_id, version, content_sha256 } = source;
  if (typeof document_id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(document_id)
    || document_id === pick.document_id || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1
    || typeof content_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(content_sha256)) throw new Error(mismatch);
  // Core hashes the sorted serde_json request frame, including its exact source snapshot.
  const canonical = JSON.stringify(frame, (_key, value: unknown) => value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : value);
  const worker = object(saved.worker_document);
  if (saved.generation_request_sha256 !== await sha256(new TextEncoder().encode(canonical))
    || frame.schema !== (mode === "lesson" ? "archeaxis.openmaic-outline-generate/v1" : "archeaxis.openmaic-interactive-outline-generate/v1")
    || saved.generation_route !== (mode === "lesson" ? "local_model" : "local_model_interactive_outline")
    || saved.model_call !== "INVOKED" || saved.active_content_executed !== false || saved.rendering_authorized !== false
    || worker.status !== "CANDIDATE" || worker.request_id !== saved.create_request_id) throw new Error(mismatch);
  const material = await readSelectedMaterial({ document_id, version, content_sha256 });
  const restored = await verifiedOutline(doc, material);
  // Core selects the worker row at the exact zero-based index, not the displayed title.
  const rows = object(worker.data).outlines;
  if (!Array.isArray(rows) || rows.length > 30 || rows.length !== restored.outline.choices.length) throw new Error(mismatch);
  for (const choice of restored.outline.choices) {
    const row = object(rows[choice.index]);
    if (choice.id !== row.id || choice.kind !== row.type || choice.title !== row.title
      || typeof row.description !== "string" || !Array.isArray(row.keyPoints)) throw new Error(mismatch);
  }
  // The scene endpoint requires a current outline. Never substitute the head for the selected version.
  await assertCurrentOutline(pick);
  return restored;
}

async function assertCurrentOutline(pick: DocumentPin) {
  const head = pinnedDocument(await coreCommand<DocumentDto>("document_get", {document_id: pick.document_id}), pick.document_id);
  if (!sameValue(documentPin(head), documentPin(pick))) throw new Error("大纲版本已变化，请重新核对。");
}

// A replay has caller-supplied text, no verified source pin and no rendering grant.
// Its chapter titles may be read in P07, but never passed to the lesson builder.
export async function readOutlineSummary(pick: DocumentPin) {
  const doc = await fixedOutlineDocument(pick);
  const attrs = object(object(doc.editor_json).attrs);
  if (!Object.hasOwn(attrs, "archeaxis_openmaic_outline_candidate")) {
    const {mode, material, outline} = await readGeneratedOutline(pick, doc);
    return {mode, material, chapters: outline.choices.map(entry => entry.title)};
  }
  const saved = object(attrs.archeaxis_openmaic_outline_candidate);
  const worker = object(saved.worker_document);
  const declared = "CALLER_DECLARED_UNVERIFIED";
  const mismatch = "无法核对离线回放的提纲。";
  const {create_request_id: id, request_frame: frame, outlines: summary} = saved;
  if (isStoredOutline(doc) || saved.schema !== "archeaxis.openmaic-outline-document/v1"
    || typeof id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(id) || await resultIdentity(id, "openmaic_outline_") !== pick.document_id
    || saved.response_origin !== declared || saved.rendering_authorized !== false || saved.model_call !== "NOT_INVOKED"
    || saved.active_content_executed !== false || saved.human_review_required !== true
    || worker.schema !== "archeaxis.openmaic-outline-replay-result/v1" || worker.status !== "CANDIDATE"
    || worker.response_origin_verification !== declared || worker.canonical_bindings_verified !== false
    || worker.model_call !== "NOT_INVOKED" || worker.network_performed !== false || worker.human_review_required !== true
    || worker.active_content_executed !== false || worker.core_task !== "NOT_CONNECTED"
    || typeof frame !== "string" || frame.length > 256000 || !frame.endsWith("\n")
    || worker.input_sha256 !== saved.input_sha256 || await sha256(new TextEncoder().encode(frame)) !== saved.input_sha256
    || !Array.isArray(summary) || !summary.length || summary.length > 30) throw new Error(mismatch);
  const request = object(JSON.parse(frame));
  const rows = object(worker.data).outlines;
  if (request.schema !== "archeaxis.openmaic-outline-replay/v1" || !sameValue(request, worker.input)
    || !Array.isArray(rows) || rows.length !== summary.length) throw new Error(mismatch);
  const chapters = summary.map((value, i) => {
    const entry = object(value), original = object(rows[i]);
    if (typeof entry.id !== "string" || entry.id !== original.id || entry.type !== original.type
      || typeof entry.title !== "string" || !entry.title.trim() || entry.title !== original.title
      || [...entry.title].length > 240) throw new Error(mismatch);
    return entry.title;
  });
  await assertCurrentOutline(pick);
  return {mode: "replay" as const, chapters};
}

// A timed-out scene can have an accepted outline. Resolve only the exact
// recorded versions, without consulting the latest list or sending a job.
export async function recoverSceneInput(pending: PendingOpenMaic) {
  const { target } = pending;
  const mismatch = "原资料、大纲或章节与生成请求不符。";
  if (target.kind !== "scene" || !pending.observed_failure || target.outline.version !== 1) throw new Error(mismatch);
  const material = await readSelectedMaterial(pending.material);
  const doc = await fixedResult(target.outline.document_id);
  if (!sameValue(documentPin(doc), target.outline)) throw new Error(mismatch);
  const restored = await verifiedOutline(doc, material);
  const choice = restored.outline.choices[target.section_index];
  if (!choice || choice.id !== target.section_id || !canGenerateScene(choice)) throw new Error(mismatch);
  return { ...restored, choice };
}

export class UnexpectedQuizSource extends Error {
  constructor() { super("测验回执含未选用的原文，已保留原请求。"); }
}

function verifyGenerated(doc: DocumentDto, request: OutlineIdentity | SceneIdentity) {
  if (request.stage === "outline") {
    outlineChoices(doc, request);
  } else {
    const saved = object(object(object(doc.editor_json).attrs).archeaxis_openmaic_scene_candidate);
    const metadata = object(saved.derived_metadata);
    const frame = object(JSON.parse(typeof saved.request_frame === "string" ? saved.request_frame : "null"));
    // A saved binding must not broaden an outline-only request after consent was withdrawn.
    if (!request.sourceContext && Object.hasOwn(metadata, "source_context")) throw new UnexpectedQuizSource();
    if (request.sourceContext && (metadata.outline_type !== "quiz" || !sameValue(metadata.source_context, request.sourceContext))) {
      throw new Error("测验依据的原文与本次确认不符。");
    }
    if (metadata.create_request_id !== request.id || metadata.outline_document_id !== request.outline.document_id
      || metadata.outline_document_version !== request.outline.version
      || metadata.outline_document_content_sha256 !== request.outline.content_sha256
      || metadata.outline_index !== request.choice.index || metadata.outline_id !== request.choice.id
      || !sameValue(frame.source, request.material) || saved.human_review_required !== true) {
      throw new Error("课件回读与所选资料、固定大纲或章节不符。");
    }
  }
  return doc;
}

export async function describeGeneration(request: GenerationRequest, origin_restore_epoch: string): Promise<PendingOpenMaic> {
  const target: PendingOpenMaic["target"] = request.stage === "outline"
    ? { kind: request.mode === "lesson" ? "lesson_outline" : "interactive_outline",
        goal_sha256: await sha256(new TextEncoder().encode(request.requirement)) }
    : { kind: "scene", outline: request.outline, section_id: request.choice.id, section_index: request.choice.index };
  return { request_id: request.id, material: request.material, target, origin_restore_epoch, observed_failure: null };
}

export async function checkGeneration(pending: PendingOpenMaic) {
  const { target, material, request_id: id } = pending;
  if (target.kind === "scene") {
    const expectedDocument = await resultIdentity(id, "openmaic_scene_");
    // Read the scene first. Only a missing scene may propagate 404 to the old failure flow.
    const scene = await fixedResult(expectedDocument);
    let sourceContext: SceneRequest["sourceContext"];
    if (strictQuizReceipt.test(id)) {
      try {
        const source = await readSelectedMaterial(material);
        const outline = await fixedResult(target.outline.document_id);
        if (!sameValue(documentPin(outline), target.outline)) throw new Error();
        const selected = (await verifiedOutline(outline, source)).outline.choices[target.section_index];
        if (!selected || selected.kind !== "quiz" || selected.id !== target.section_id) throw new Error();
        sourceContext = await quizSourceContext(source, outline);
      } catch { throw new Error("测验已存在，但原文或大纲无法核对。已保留原请求。"); }
    }
    const doc = verifyGenerated(scene, { stage: "scene", id, expectedDocument, sourceContext,
      material, outline: target.outline, choice: { id: target.section_id, index: target.section_index } });
    return { stage: "scene" as const, doc };
  }
  const mode: OutlineMode = target.kind === "lesson_outline" ? "lesson" : "interactive";
  const expectedDocument = await resultIdentity(id, outlines[mode].prefix);
  const doc = await fixedResult(expectedDocument);
  const saved = object(object(object(doc.editor_json).attrs)[outlines[mode].field]);
  const requirement = object(saved.request_frame).requirement;
  if (typeof requirement !== "string" || await sha256(new TextEncoder().encode(requirement)) !== target.goal_sha256) {
    throw new Error("大纲回读与固定生成目标不符。");
  }
  const choices = outlineChoices(doc, { stage: "outline", id, expectedDocument, mode, material, requirement });
  return { stage: "outline" as const, doc, choices, mode, requirement };
}

export type LocalLessonModel = {
  model: string;
  local_profile: { workspace_id: string; restore_epoch: string; revision: number; profile_id: string };
};
export async function generateOpenMaic(request: GenerationRequest, selection: LocalLessonModel | null,
  review: GenerationReview): Promise<DocumentDto> {
  if (review.require_confirmed_review && !review.confirmed_review) {
    throw new Error("请先读取本版校对结果。未发送生成请求。");
  }
  const selected = {...(selection ?? {model:null}), ...(review.require_confirmed_review ? review : {})};
  if (request.stage === "scene" && ((request.choice.kind === "quiz") !== !!request.quizBasis
    || (request.quizBasis === "source") !== !!request.sourceContext
    || (request.sourceContext && !sameValue(request.sourceContext.document, request.material)))) {
    throw new Error("无法确认本次测验使用的资料，未调用模型。");
  }
  const outline = request.stage === "outline" ? outlines[request.mode] : null;
  const operation: CoreOperation = outline?.operation ?? "course_openmaic_scene_generate";
  const body = request.stage === "outline" ? {
    create_request_id: request.id, requirement: request.requirement, source: request.material,
    source_text: request.sourceText, ...selected,
  } : {
    create_request_id: request.id, source: request.material, ...selected,
    outline_document_id: request.outline.document_id, outline: request.outline, outline_index: request.choice.index,
    ...(request.sourceContext ? { ground_in_source: true } : {}),
  };
  const result = object(await coreCommand(operation, { body }));
  const expectedSchema = request.stage === "outline" ? outline?.receiptSchema : sceneReceiptSchema[request.choice.kind];
  if (!expectedSchema || result.schema !== expectedSchema || result.human_review_required !== true) {
    throw new Error("生成回执无法核对，请检查已保存的固定结果。");
  }
  const received = pinnedDocument(result.document as DocumentDto, request.expectedDocument);
  if (request.stage === "scene" && request.choice.kind === "quiz") verifyGenerated(received, request);
  const saved = verifyGenerated(await fixedResult(request.expectedDocument), request);
  if (!sameValue(documentPin(saved), documentPin(received))) throw new Error("保存的固定版本和生成回执不一致。");
  if (request.stage === "outline" && !sameValue(outlineReview(saved) ?? null, review.confirmed_review ?? null)) {
    throw new Error("大纲与本次校对决定不一致。请核对原生成结果。");
  }
  return saved;
}

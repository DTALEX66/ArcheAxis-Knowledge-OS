import { coreCommand, readInitialScenePosition } from "../api/core";
import type { DocumentDto } from "../api/generated/core-contract";
import { object, pinnedDocument, sameValue, sha256 } from "./exchangeProof";
import { documentPin, readSelectedMaterial, resultIdentity, type DocumentPin } from "./openMaicGeneration";
import { lecturePage } from "./offlineLectureText";
import { readSceneCandidate } from "./openMaicSceneReader";

export type LectureText = { title: string; text: string; speech: string };
const bytes = (value:string) => new TextEncoder().encode(value);
const candidate = "archeaxis.openmaic-scene-document/v2";
const unverified = "client_declared_unverified";
const conflict = "课件身份或内容无法核对，请保留原稿并核对已存课件。";

export async function prepareOfflineLecture(source: DocumentPin, input: LectureText) {
  const title = input.title.trim(), text = input.text.trim();
  const lines = input.speech.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!title || !text || title.length > 240 || (title + text + input.speech).includes("\0"))
    throw new Error("请填写讲解标题和页面正文，标题最多 240 个字符。");
  // The slide format carries rich text. Only emit one encoded, literal text run.
  const content = text.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  if (bytes(content).length > 16000 || lines.length > 100 || lines.some(line => bytes(line).length > 16000))
    throw new Error("一页正文及每步讲解分别限 16,000 字节，最多 100 步。请拆分后再预览。");
  const id = crypto.randomUUID();
  const frame = {
    schema:"archeaxis.openmaic-scene-build/v1", request_id:"request_" + id, attempt:1,
    source:documentPin(source), stage_id:"stage_" + id, scene_id:"slide_" + id,
    outline:{ id:"outline_" + id, type:"slide", title, description:"", keyPoints:[], order:0 },
    content:lecturePage(content),
    actions:lines.map((line,i) => ({ id:"speech_" + (i+1), type:"speech", text:line })),
  };
  if (bytes(JSON.stringify(frame)).length + 1 > 256000) throw new Error("本页内容过多，请拆分后再预览。");
  return { id, frame, text, expected:await resultIdentity(id,"openmaic_scene_") };
}
export type OfflineLecture = Awaited<ReturnType<typeof prepareOfflineLecture>>;

export async function checkOfflineSource(pin:DocumentPin) {
  const fixed = await readSelectedMaterial(pin);
  const current = pinnedDocument(await coreCommand<DocumentDto>("document_get",{document_id:pin.document_id}),pin.document_id);
  if (!sameValue(documentPin(current),documentPin(pin)) || current.text_projection !== fixed.text_projection)
    throw new Error("材料版本已变化，请重新打开当前材料再创建讲解。");
  return fixed.title;
}

// Reconcile by deterministic identity after a missing acknowledgement. Only a
// Core-declared absent document permits offering a retry of the unchanged frame.
export async function readOfflineLecture(draft:OfflineLecture, receipt?:DocumentPin) {
  const current = await readInitialScenePosition(draft.expected);
  if (!current && !receipt) return null;
  if (!current) throw new Error(conflict);
  const pin = documentPin(pinnedDocument(current,draft.expected));
  if (pin.version !== 1 || (receipt && !sameValue(receipt,pin))) throw new Error(conflict);
  const view = await readSceneCandidate(draft.expected,pin,draft.frame.source);
  const doc = view.document;
  const saved = object(object(object(doc.editor_json).attrs).archeaxis_openmaic_scene_candidate);
  const worker = object(saved.worker_document), scene = object(worker.scene);
  if (!sameValue(documentPin(doc),pin) || saved.schema !== candidate || saved.create_request_id !== draft.id
    || saved.source_derivation !== unverified || saved.source_snapshot_status_at_commit !== "current"
    || saved.derived_metadata !== undefined || typeof saved.request_frame !== "string"
    || !sameValue(JSON.parse(saved.request_frame),draft.frame)
    || await sha256(bytes(saved.request_frame)) !== saved.input_sha256 || worker.input_sha256 !== saved.input_sha256
    || worker.schema !== "archeaxis.openmaic-scene-build-result/v1" || worker.source_binding !== unverified
    || worker.request_id !== draft.frame.request_id || worker.attempt !== draft.frame.attempt || worker.model_call !== "NOT_INVOKED"
    || worker.canonical_bindings_verified !== false || worker.authority_effect !== "candidate_only"
    || scene.id !== draft.frame.scene_id || scene.stageId !== draft.frame.stage_id || scene.outlineId !== draft.frame.outline.id
    || !sameValue(worker.source,draft.frame.source) || !sameValue(scene.actions,draft.frame.actions)
    || !sameValue(view.source,draft.frame.source) || view.title !== draft.frame.outline.title
    || !sameValue(view.slide?.elements,draft.frame.content.elements) || view.steps.length !== draft.frame.actions.length)
    throw new Error(conflict);
  return doc;
}

export async function saveOfflineLecture(draft:OfflineLecture, dispatch:()=>void, acknowledge:()=>void) {
  await checkOfflineSource(draft.frame.source);
  dispatch();
  const response = await coreCommand("course_openmaic_scene_create", {
    body:{create_request_id:draft.id,request:draft.frame},
  });
  acknowledge();
  const result = object(response);
  if (result.schema !== "archeaxis.openmaic-scene-persistence/v1" || result.contract_version !== candidate
    || result.human_review_required !== true || result.rendering_authorized !== false
    || result.answer_secrecy !== "not_established" || result.source_derivation !== unverified
    || result.candidate_document_status !== "current" || typeof result.worker_invoked !== "boolean")
    throw new Error(conflict);
  const pin = documentPin(pinnedDocument(result.document as DocumentDto,draft.expected));
  const verified = await readOfflineLecture(draft,pin);
  if (!verified) throw new Error(conflict);
  return verified;
}

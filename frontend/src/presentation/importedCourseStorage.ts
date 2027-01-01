import { coreCommand, readInitialScenePosition } from "../api/core";
import { ApiError } from "../api/client";
import type { DocumentDto, OriginalDto } from "../api/generated/core-contract";
import { parseOpenMaicCourse, OPENMAIC_COMMIT, COURSE_IMPORT_MAX_BYTES } from "../adapters/openmaicCourse";
import { openMaicManifestVersion, OPENMAIC_13_ADAPTER, OPENMAIC_13_VERSION, parseOpenMaicCourseV2,
  OPENMAIC_17_ADAPTER, OPENMAIC_17_VERSION, OPENMAIC_17_COMMIT, parseOpenMaic17CourseManifest } from "../adapters/openmaicCourseV2";
import { documentRequestIdentity } from "./documentRequestIdentity";
import { confirmedImport } from "./importReceipt";
import { object, pinnedDocument, sameValue, sha256 } from "./exchangeProof";
import { slideText, type AnyImportedCourse, type ArchiveNarration, type ArchiveSlider, type CourseImportDraft, type ImportedCourse, type ImportedCourseV2 } from "./importedCourse";
import type { FixedSlideSource } from "./fixedSlideMedia";
import { COURSE_ARCHIVE_MAX_BYTES, isOpenMaicArchive, OPENMAIC_ARCHIVE_ADAPTER, OPENMAIC_MEDIA_ARCHIVE_ADAPTER,
  OPENMAIC_MULTI_NARRATION_ARCHIVE_ADAPTER, OPENMAIC_NARRATION_ARCHIVE_ADAPTER, OPENMAIC_POSTER_ARCHIVE_ADAPTER, OPENMAIC_SLIDER_ARCHIVE_ADAPTER, preserveCourseSource, readCourseArchive, readCourseMediaArchive,
  type CourseArchiveOriginal, type CourseArchivePick, type OpenMaicArchiveAdapter } from "./importedCourseArchive";
import { OPENMAIC_PPTX_TEXT_ADAPTER, PPTX_COURSE_MAX_BYTES, isCoursePptx, prepareCoursePptx, readCoursePptx } from "./importedCoursePptx";
import { validSliderProgress, type SliderProgress } from "./sliderActivity";
import { VISUAL_PPTX_ATTRIBUTE } from "./visualPptxBinding";

export type PreparedCourseImport = { bytes: Uint8Array; fileName: string; sha256: string;
  adapter: "openmaic-manifest/v1" | typeof OPENMAIC_13_ADAPTER | typeof OPENMAIC_17_ADAPTER;
  draft: CourseImportDraft; requestId: string; documentId: string };
export type CourseDocumentPin = Pick<DocumentDto, "document_id" | "version" | "content_sha256">;
export type StoredCourseImport = { document: DocumentDto; course: AnyImportedCourse };
export class CourseImportFailure extends Error {
  constructor(message: string, public originalConfirmed: boolean, public sourceId?: string, cause?:unknown) { super(message,{cause}); }
}
export async function prepareCourseImport(selected: Uint8Array, fileName: string): Promise<PreparedCourseImport> {
  if (!fileName.trim() || fileName.length > 240 || /[\u0000-\u001f/\\]/.test(fileName)) throw new Error("文件名无效。");
  const bytes = selected.slice(), version = openMaicManifestVersion(bytes);
  const adapter = version === OPENMAIC_17_VERSION ? OPENMAIC_17_ADAPTER : version === "1.2.1" ? "openmaic-manifest/v1" : OPENMAIC_13_ADAPTER;
  const draft = adapter === OPENMAIC_17_ADAPTER ? parseOpenMaic17CourseManifest(bytes)
    : adapter === OPENMAIC_13_ADAPTER ? parseOpenMaicCourseV2(bytes) : parseOpenMaicCourse(bytes);
  const hash = await sha256(bytes);
  // Stable across reselect/restart; never reuse a request identity for changed input or adapter version.
  const requestId = "course_import_" + await sha256(new TextEncoder().encode(JSON.stringify([adapter, hash, fileName])));
  return { bytes, fileName, sha256: hash, adapter, draft, requestId, documentId: await documentRequestIdentity(requestId) };
}
function candidate(draft: CourseImportDraft, provenance: ImportedCourse["provenance"] | ImportedCourseV2["provenance"]): AnyImportedCourse {
  const common = { ...draft, status: "candidate" as const, grounding: "external_unverified" as const, human_review_required: true as const };
  return provenance.adapter === "openmaic-manifest/v1"
    ? { ...common, schema: "archeaxis.imported-course/v1", provenance }
    : { ...common, schema: "archeaxis.imported-course/v2", provenance };
}
export function importedCourseEditor(course: AnyImportedCourse) {
  const lines = [course.title, "外部课程候选 · 参考答案未核验 · 不记录掌握", ...course.report];
  for (const scene of [...course.scenes].sort((a, b) => a.order - b.order)) {
    lines.push(scene.title);
    if (course.provenance.adapter === OPENMAIC_NARRATION_ARCHIVE_ADAPTER
      && course.provenance.archive.narration.order === scene.order) lines.push(course.provenance.archive.narration.text);
    if (course.provenance.adapter === OPENMAIC_MULTI_NARRATION_ARCHIVE_ADAPTER) {
      for (const narration of course.provenance.archive.narrations) {
        if (narration.order === scene.order) lines.push(narration.text);
      }
    }
    if (scene.slide) for (const element of scene.slide.elements) lines.push(slideText(element.content) || "（空文本）");
    for (const q of scene.questions) {
      lines.push(q.question);
      if (q.options?.length) lines.push(q.options.map(o => o.label).join("\n"));
      if (q.answer?.length) lines.push(`课件提供的参考答案：${q.answer.join("；")}`);
      if (q.analysis) lines.push(`课件解析：${q.analysis}`);
    }
  }
  const editor = { type: "doc", attrs: { archeaxis_imported_course: course },
    content: lines.map((text, i) => ({ type: "paragraph", attrs: { block_id: `course_${i}` }, content: [{ type: "text", text }] })) };
  if (lines.length > 5000 || new TextEncoder().encode(JSON.stringify(editor)).length > 1024 * 1024)
    throw new Error("课程文档超过 Core 5000 块或 1 MiB 限额；未写入或截断。");
  return editor;
}
async function originalBytes(id: string, hash: string, length: number): Promise<Uint8Array> {
  const original = await coreCommand<OriginalDto>("source_original", { source_id: id });
  if (original.source_id !== id || original.sha256 !== hash || typeof original.content_base64 !== "string"
    || original.content_base64.length > Math.ceil(COURSE_IMPORT_MAX_BYTES / 3) * 4) throw new Error("原件身份或长度无法核对。");
  const bytes = Uint8Array.from(atob(original.content_base64), c => c.charCodeAt(0));
  if (bytes.length !== length || await sha256(bytes) !== hash) throw new Error("原件实际字节与 SHA 不符。");
  return bytes;
}
function sourceOrigin(p: Record<string, unknown>, maximum: number): CourseArchiveOriginal {
  if (typeof p.file_name !== "string" || !p.file_name.trim() || p.file_name.length > 240
    || /[\u0000-\u001f/\\]/.test(p.file_name) || typeof p.source_id !== "string" || !p.source_id.trim()
    || typeof p.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(p.sha256)
    || !Number.isSafeInteger(p.byte_length) || (p.byte_length as number) < 1 || (p.byte_length as number) > maximum)
    throw new Error("候选原件身份无效。");
  return { file_name: p.file_name, source_id: p.source_id, sha256: p.sha256, byte_length: p.byte_length as number };
}
function provenance(p: Record<string, unknown>) {
  if (!((p.adapter === "openmaic-manifest/v1" && p.upstream_commit === OPENMAIC_COMMIT)
      || (p.adapter === OPENMAIC_13_ADAPTER && p.adapter_upstream_version === OPENMAIC_13_VERSION)
      || (p.adapter === OPENMAIC_17_ADAPTER && p.adapter_upstream_version === OPENMAIC_17_VERSION && p.upstream_commit === OPENMAIC_17_COMMIT)))
    throw new Error("候选原件身份无效。");
  const common = sourceOrigin(p, COURSE_IMPORT_MAX_BYTES);
  return p.adapter === "openmaic-manifest/v1"
    ? { ...common, adapter: "openmaic-manifest/v1", upstream_commit: OPENMAIC_COMMIT } as const
    : p.adapter === OPENMAIC_17_ADAPTER
      ? { ...common, adapter: OPENMAIC_17_ADAPTER, adapter_upstream_version: OPENMAIC_17_VERSION, upstream_commit: OPENMAIC_17_COMMIT } as const
      : { ...common, adapter: OPENMAIC_13_ADAPTER, adapter_upstream_version: OPENMAIC_13_VERSION } as const;
}
/** Explicitly preserve an unsupported manifest as a source, without creating a course. */
export async function preserveCourseOriginal(selected: Uint8Array, fileName: string): Promise<{ sourceId: string; sha256: string }> {
  if (!fileName.trim() || fileName.length > 240 || /[\u0000-\u001f/\\]/.test(fileName)) throw new Error("文件名无效。");
  if (!selected.length || selected.length > COURSE_IMPORT_MAX_BYTES) throw new Error("原件超过 256 KiB 或为空；未截断或保存。");
  const bytes = selected.slice(), hash = await sha256(bytes);
  const receipt = confirmedImport(await coreCommand("source_import", { body: { name: fileName,
    content_base64: btoa(Array.from(bytes, b => String.fromCharCode(b)).join("")) } }), hash);
  const readback = await originalBytes(receipt.source_id, hash, bytes.length);
  if (!readback.every((byte, index) => byte === bytes[index])) throw new Error("原件读回与选择的字节不一致；保全结果待核对。");
  return { sourceId: receipt.source_id, sha256: hash };
}
export async function saveCourseImport(prepared: PreparedCourseImport,
  checkpoint?: (phase: "original_confirmed" | "document_submitted") => void): Promise<StoredCourseImport> {
  // Validate the frozen payload before even the custody write, including a caller-mutated preview.
  if (await sha256(prepared.bytes) !== prepared.sha256) throw new Error("冻结的导入请求已变化；请重新选择文件。");
  const checked = await prepareCourseImport(prepared.bytes, prepared.fileName);
  if (!sameValue(checked, prepared)) throw new Error("冻结的导入请求已变化；请重新选择文件。");
  let sourceId: string | undefined, originalConfirmed = false, submitted = false;
  try {
    const receipt = confirmedImport(await coreCommand("source_import", { body: { name: prepared.fileName,
      content_base64: btoa(Array.from(prepared.bytes, b => String.fromCharCode(b)).join("")) } }), prepared.sha256);
    sourceId = receipt.source_id;
    const raw = await originalBytes(sourceId, prepared.sha256, prepared.bytes.length);
    if (!raw.every((b, i) => b === prepared.bytes[i])) throw new Error("原件与冻结字节不同。");
    originalConfirmed = true; checkpoint?.("original_confirmed");
    const shared = { file_name: prepared.fileName, source_id: sourceId, sha256: prepared.sha256, byte_length: prepared.bytes.length };
    const course = candidate(prepared.draft, prepared.adapter === "openmaic-manifest/v1"
      ? { ...shared, adapter: "openmaic-manifest/v1", upstream_commit: OPENMAIC_COMMIT }
      : prepared.adapter === OPENMAIC_17_ADAPTER
        ? { ...shared, adapter: OPENMAIC_17_ADAPTER, adapter_upstream_version: OPENMAIC_17_VERSION, upstream_commit: OPENMAIC_17_COMMIT }
        : { ...shared, adapter: OPENMAIC_13_ADAPTER, adapter_upstream_version: OPENMAIC_13_VERSION });
    return await writeCourseCandidate(course, prepared.requestId, prepared.documentId, () => {
      submitted = true; checkpoint?.("document_submitted");
    });
  } catch (error) {
    throw new CourseImportFailure(submitted ? "原件已保全；课程保存结果待核对。请保留原请求，重新核对或同请求重试。"
      : originalConfirmed ? "原件已保全；课程尚未保存。请保留原请求。"
      : "原件保全结果尚未确认；未提交课程文档。请保留文件并重新核对。", originalConfirmed, sourceId, error);
  }
}

async function writeCourseCandidate(course: AnyImportedCourse, requestId: string, documentId: string, submitting?: () => void): Promise<StoredCourseImport> {
  const { source_id, sha256: source_revision } = course.provenance;
  const editor_json = importedCourseEditor(course);
  const title = `外部课程候选 · ${course.title}`;
  submitting?.();
  const created = pinnedDocument(await coreCommand<DocumentDto>("document_create", { body: {
    create_request_id: requestId, source_id, source_revision, title, editor_json,
  } }), documentId);
  if (created.version !== 1 || created.source_id !== source_id || created.source_revision !== source_revision
    || created.title !== title || !sameValue(created.editor_json, editor_json)) throw new Error("创建回执不一致。");
  const saved = pinnedDocument(await coreCommand<DocumentDto>("document_get", { document_id: created.document_id }), created.document_id);
  if (!sameValue(created, saved)) throw new Error("创建与读回不一致。");
  return { document: saved, course };
}

async function archiveCandidate(origin: CourseArchiveOriginal, execute: boolean, adapter?: OpenMaicArchiveAdapter) {
  const identity = { ...origin, adapter_upstream_version: OPENMAIC_13_VERSION };
  if (adapter === OPENMAIC_ARCHIVE_ADAPTER) {
    const { draft, jobId, manifest, media, image } = await readCourseArchive(origin, execute);
    return candidate(draft, { ...identity, adapter, archive: { job_id: jobId, manifest, media, image } });
  }
  const result = await readCourseMediaArchive(origin, execute, adapter);
  if (result.kind === "multi-narration") {
    const { draft, jobId, manifest, media, scenes, narrations } = result;
    return candidate(draft, { ...identity, adapter: OPENMAIC_MULTI_NARRATION_ARCHIVE_ADAPTER,
      archive: { job_id: jobId, manifest, media, scenes, narrations } });
  }
  if (result.kind === "narration") {
    const { draft, jobId, manifest, media, scenes, audio, narration } = result;
    return candidate(draft, { ...identity, adapter: OPENMAIC_NARRATION_ARCHIVE_ADAPTER,
      archive: { job_id: jobId, manifest, media, scenes, audio, narration } });
  }
  const { draft, jobId, manifest, media, scenes, sliders, withPoster } = result;
  const archive = { job_id: jobId, manifest, media, scenes };
  if (sliders)
    return candidate(draft, { ...identity, adapter: OPENMAIC_SLIDER_ARCHIVE_ADAPTER, archive: { ...archive, sliders } });
  return candidate(draft, { ...identity,
    adapter: withPoster ? OPENMAIC_POSTER_ARCHIVE_ADAPTER : OPENMAIC_MEDIA_ARCHIVE_ADAPTER, archive });
}

export async function saveCourseArchive(pick: CourseArchivePick): Promise<StoredCourseImport> {
  const requestFor = async (adapter: string) => "course_import_" + await sha256(new TextEncoder().encode(JSON.stringify([
    adapter, pick.sha256, pick.fileName,
  ])));
  const previousId = await documentRequestIdentity(await requestFor(OPENMAIC_ARCHIVE_ADAPTER));
  let previous: DocumentDto | undefined;
  try {
    previous = await coreCommand<DocumentDto>("document_get", { document_id: previousId });
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
  }
  if (previous) {
    if (await sha256(pick.bytes) !== pick.sha256) throw new Error("所选课包字节已变化，请重新选择。");
    return reopenStoredCourse(pinnedDocument(previous, previousId));
  }
  const origin = await preserveCourseSource(pick);
  const course = await archiveCandidate(origin, true);
  const requestId = await requestFor(course.provenance.adapter);
  return writeCourseCandidate(course, requestId, await documentRequestIdentity(requestId));
}

export async function reopenCourseImport(id: string): Promise<StoredCourseImport> {
  return reopenStoredCourse(pinnedDocument(await coreCommand<DocumentDto>("document_get", { document_id: id }), id));
}

async function pptxCandidate(origin: CourseArchiveOriginal, execute: boolean) {
  const { draft, jobId } = await readCoursePptx(origin, execute);
  return candidate(draft, { ...origin, adapter: OPENMAIC_PPTX_TEXT_ADAPTER, job_id: jobId });
}

export async function saveCoursePptx(pick: CourseArchivePick,
  checkpoint?: (phase: "original_confirmed" | "document_submitted") => void): Promise<StoredCourseImport> {
  const checked = await prepareCoursePptx(pick.bytes, pick.fileName);
  if (checked.sha256 !== pick.sha256) throw new Error("所选 PPTX 字节已变化，请重新选择。");
  const origin = await preserveCourseSource(checked);
  checkpoint?.("original_confirmed");
  let submitted = false;
  try {
    const course = await pptxCandidate(origin, true);
    const requestId = "course_import_" + await sha256(new TextEncoder().encode(JSON.stringify([
      OPENMAIC_PPTX_TEXT_ADAPTER, origin.sha256, origin.file_name,
    ])));
    return await writeCourseCandidate(course, requestId, await documentRequestIdentity(requestId), () => {
      submitted = true; checkpoint?.("document_submitted");
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "请查看诊断。";
    throw new CourseImportFailure((submitted ? "PPTX 原件已保全；课程保存结果待核对。" : "PPTX 原件已保全；课程尚未保存。")
      + reason, true, origin.source_id, error);
  }
}

async function reopenStoredCourse(document: DocumentDto): Promise<StoredCourseImport> {
  const editor = object(document.editor_json), attrs = object(editor.attrs), stored = object(attrs.archeaxis_imported_course);
  const rawOrigin = object(stored.provenance);
  const adapter = rawOrigin.adapter;
  const pptx = adapter === OPENMAIC_PPTX_TEXT_ADAPTER;
  const archive = adapter === OPENMAIC_ARCHIVE_ADAPTER || adapter === OPENMAIC_MEDIA_ARCHIVE_ADAPTER
    || adapter === OPENMAIC_SLIDER_ARCHIVE_ADAPTER || adapter === OPENMAIC_POSTER_ARCHIVE_ADAPTER
    || adapter === OPENMAIC_NARRATION_ARCHIVE_ADAPTER || adapter === OPENMAIC_MULTI_NARRATION_ARCHIVE_ADAPTER;
  const manifest = archive || pptx ? null : provenance(rawOrigin);
  const origin = manifest ?? sourceOrigin(rawOrigin, pptx ? PPTX_COURSE_MAX_BYTES : COURSE_ARCHIVE_MAX_BYTES);
  if (document.source_id !== origin.source_id || document.source_revision !== origin.sha256) throw new Error("文档来源与课程原件不匹配。");
  let course: AnyImportedCourse;
  if (manifest) {
    const raw = await originalBytes(manifest.source_id, manifest.sha256, manifest.byte_length);
    // Reopen by saved adapter identity, not by today's new-import version classifier.
    course = candidate(manifest.adapter === "openmaic-manifest/v1" ? parseOpenMaicCourse(raw)
      : manifest.adapter === OPENMAIC_17_ADAPTER ? parseOpenMaic17CourseManifest(raw) : parseOpenMaicCourseV2(raw), manifest);
  } else if (pptx) {
    if (!isCoursePptx(origin.file_name)) throw new Error("原件不是可核对的 PowerPoint 文件。");
    course = await pptxCandidate(origin, false);
  } else if (archive) {
    if (!isOpenMaicArchive(origin.file_name)) throw new Error("无法核对原课包，请检查 .maic.zip 文件。");
    course = await archiveCandidate(origin, false, adapter);
  } else throw new Error("找不到课包适配器。");
  if (!sameValue(stored, course) || !sameValue(editor, importedCourseEditor(course))
    || document.title !== `外部课程候选 · ${course.title}`) throw new Error("课程候选与原件不一致，未展示或替换内容。原件仍保全。");
  return { document, course };
}

export type ImportedSliderPosition = SliderProgress & { scene_order: number; html_sha256: string };
export type ImportedNarrationPosition = {
  scene_order: number;
  action_id: string;
  audio_sha256: string;
  offset_ms: number;
};
type CourseNarration = ArchiveNarration & { audio: FixedSlideSource };

export function courseNarrations(course: AnyImportedCourse): CourseNarration[] {
  const origin = course.provenance;
  if (origin.adapter === OPENMAIC_MULTI_NARRATION_ARCHIVE_ADAPTER) return origin.archive.narrations;
  if (origin.adapter === OPENMAIC_NARRATION_ARCHIVE_ADAPTER) return [{ ...origin.archive.narration, audio: origin.archive.audio }];
  return [];
}

/** A list label only suggests a candidate. Verify the original, immutable
 * course, position identity, workspace, scene and actual record before resume. */
export async function readSavedCoursePosition(pin: CourseDocumentPin, workspaceId: string, listed?: DocumentDto) {
  const raw = pinnedDocument(listed ?? await coreCommand<DocumentDto>("document_get", { document_id: pin.document_id }), pin.document_id);
  const record = object(object(object(raw.editor_json).attrs).archeaxis_imported_course_position);
  const binding = object(record.course);
  if (raw.version !== pin.version || raw.content_sha256 !== pin.content_sha256 || record.workspace_id !== workspaceId ||
      typeof binding.document_id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(binding.document_id))
    throw new Error("课程位置已变化，请重新核对。");
  // Visual decks use the same position record, but their source and projection
  // have a different verifier. Dispatch only after checking the bound course.
  const document = pinnedDocument(await coreCommand<DocumentDto>("document_get", { document_id: binding.document_id }), binding.document_id);
  if (document.version !== binding.version || document.content_sha256 !== binding.content_sha256)
    throw new Error("课程版本已变化，请重新核对。");
  const attrs = object(object(document.editor_json).attrs);
  if (Object.hasOwn(attrs, VISUAL_PPTX_ATTRIBUTE)) {
    if (Object.hasOwn(attrs, "archeaxis_imported_course")) throw new Error("课程类型无法核对。");
    const { readVisualPptxCourse } = await import("./visualPptxCourse");
    const visual = await readVisualPptxCourse(document, binding.document_id);
    const position = await ImportedCoursePosition.forScenes(document, workspaceId, visual.slides, document.title);
    const order = await position.read(pin);
    return { kind: "visual" as const, visual, pin, order };
  }
  const stored = await reopenStoredCourse(document);
  const position = await ImportedCoursePosition.open(stored, workspaceId);
  const order = await position.read(pin);
  const scenes = [...stored.course.scenes].sort((a,b) => a.order - b.order);
  const offset = scenes.findIndex(scene => scene.order === order);
  if (offset < 0) throw new Error("原课时无法定位。");
  return { kind: "imported" as const, stored, pin, order, offset, label: scenes[offset].title };
}

/** Position is a separate Core document; course contents and attempts keep their own identities. */
export class ImportedCoursePosition {
  private version:number|null=null;
  // Once a position is expected or observed, a later 404 must never reset it.
  private positionRequired = false;
  private pending:{editor:ReturnType<ImportedCoursePosition["editor"]>;version:number;sha256?:string}|null=null;
  private savedSliders: ImportedSliderPosition[] = [];
  private savedNarration: ImportedNarrationPosition | null = null;

  private constructor(private binding:Pick<DocumentDto,"document_id"|"version"|"content_sha256">,
    private workspaceId:string,private orders:number[],private title:string,private requestId:string,private documentId:string,
    private sliders: ArchiveSlider[], private narrations: CourseNarration[]) {}

  static async open({document,course}:StoredCourseImport,workspaceId:string) {
    if (course.schema !== "archeaxis.imported-course/v2") throw new Error("课程位置身份无效。");
    const sliders = course.provenance.adapter === OPENMAIC_SLIDER_ARCHIVE_ADAPTER ? course.provenance.archive.sliders : [];
    return this.forScenes(document, workspaceId, course.scenes, course.title, sliders, courseNarrations(course));
  }

  static async forScenes(document: DocumentDto, workspaceId: string, scenes: { order: number }[], title: string,
    sliders: ArchiveSlider[] = [], narrations: CourseNarration[] = []) {
    pinnedDocument(document,document.document_id);
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(workspaceId)) throw new Error("课程或工作区位置身份无效。");
    const binding={document_id:document.document_id,version:document.version,content_sha256:document.content_sha256};
    const orders=scenes.map(scene=>scene.order).sort((a,b)=>a-b);
    if (!orders.length || orders.some(order=>!Number.isSafeInteger(order)||order<0) || new Set(orders).size!==orders.length) throw new Error("课程场景顺序无法核对。");
    const requestId=`imported_course_position_${await sha256(new TextEncoder().encode(JSON.stringify([workspaceId,binding])))}`;
    return new ImportedCoursePosition(binding,workspaceId,orders,`课程阅读位置 · ${title}`,requestId,
      await documentRequestIdentity(requestId), sliders, narrations);
  }

  private editor(order:number, sliderProgress: readonly ImportedSliderPosition[], narration: ImportedNarrationPosition | null) {
    if (!this.orders.includes(order)) throw new Error("已保存位置不属于此课程版本。");
    const used = new Set<number>();
    const sliders = sliderProgress.map(progress => {
      const slider = this.sliders.find(item => item.order === progress.scene_order);
      if (!slider || used.has(slider.order) || progress.html_sha256 !== slider.htmlSha256 || !validSliderProgress(slider, progress))
        throw new Error("实验进度与固定场景不符。");
      used.add(slider.order);
      const { value, drawn, paused } = progress;
      return { scene_order: slider.order, html_sha256: slider.htmlSha256, value, drawn, paused };
    }).sort((left, right) => left.scene_order - right.scene_order);
    if (narration) {
      const segment = this.narrations.find(item => item.order === order && item.actionId === narration.action_id);
      if (!segment || narration.scene_order !== order || narration.audio_sha256 !== segment.audio.sha256
        || !Number.isSafeInteger(narration.offset_ms) || narration.offset_ms < 0
        || narration.offset_ms > Math.floor(segment.durationSeconds * 1000)) throw new Error("讲解进度与固定片段不符。");
    }
    return {type:"doc",content:[],attrs:{archeaxis_imported_course_position:{
      schema:narration ? "archeaxis.imported-course-position/v3"
        : this.sliders.length ? "archeaxis.imported-course-position/v2" : "archeaxis.imported-course-position/v1",
      workspace_id:this.workspaceId,course:this.binding,scene_order:order,learning_evidence:"NONE",
      ...(this.sliders.length ? { sliders } : {}),
      ...(narration ? { narration } : {}),
    }}};
  }

  get unresolved(){return this.pending!==null;}
  get hasSavedPosition(){return this.version!==null && this.version>0;}
  get sliderProgress(): readonly ImportedSliderPosition[] { return this.savedSliders; }
  get narrationProgress(): ImportedNarrationPosition | null { return this.savedNarration; }

  async read(expected?: CourseDocumentPin):Promise<number> {
    if (expected && expected.document_id !== this.documentId) throw new Error("课程位置与工作区不匹配。");
    if (expected) this.positionRequired = true;
    const raw = this.positionRequired || this.pending
      ? await coreCommand<DocumentDto>("document_get", { document_id: this.documentId })
      : await readInitialScenePosition(this.documentId);
    if (raw === null) {
      if (this.positionRequired || this.pending) throw new Error("请重新核对已保存的课程位置。");
      this.version=0; this.savedSliders=[]; this.savedNarration=null;
      return this.orders[0];
    }
    this.positionRequired = true;
    const document = pinnedDocument(raw, this.documentId);
    if (expected && (document.version !== expected.version || document.content_sha256 !== expected.content_sha256)) {
      throw new Error("课程位置已变化，请重新核对。");
    }
    const editor=object(document.editor_json), record=object(object(editor.attrs).archeaxis_imported_course_position);
    const order=record.scene_order;
    const sliders = this.sliders.length && Array.isArray(record.sliders) ? record.sliders.map(item => {
      const { scene_order, html_sha256, value, drawn, paused } = object(item);
      if (typeof scene_order !== "number" || typeof html_sha256 !== "string" || typeof value !== "number"
        || typeof drawn !== "number" || typeof paused !== "boolean") throw new Error("已保存实验进度无法核对。");
      return { scene_order, html_sha256, value, drawn, paused };
    }) : [];
    let narration: ImportedNarrationPosition | null = null;
    if (record.narration !== undefined) {
      const { scene_order, action_id, audio_sha256, offset_ms } = object(record.narration);
      if (typeof scene_order !== "number" || typeof action_id !== "string"
        || typeof audio_sha256 !== "string" || typeof offset_ms !== "number") throw new Error("已保存讲解进度无法核对。");
      narration = { scene_order, action_id, audio_sha256, offset_ms };
    }
    if (typeof order!=="number" || document.title!==this.title || !sameValue(editor,this.editor(order, sliders, narration))) throw new Error("已保存位置与固定课程或工作区不符。");
    if (this.pending && (document.version!==this.pending.version+1 || !sameValue(editor,this.pending.editor)
      || this.pending.sha256!==undefined && document.content_sha256!==this.pending.sha256)) throw new Error("课程位置保存尚未确认，请核对原记录。");
    this.version=document.version;
    this.pending=null;
    this.savedSliders=sliders;
    this.savedNarration=narration;
    return order;
  }

  async save(order:number, sliders: readonly ImportedSliderPosition[] = this.savedSliders,
    narration: ImportedNarrationPosition | null = null):Promise<number> {
    if (this.pending) throw new Error("上次课程位置保存尚未确认，请先重新读取。");
    if(this.version===null)throw new Error("请先读取课程的已保存位置。");
    const editor=this.editor(order, sliders, narration),version=this.version;
    const pending:NonNullable<ImportedCoursePosition["pending"]>={editor,version};
    this.pending=pending;
    let receipt:DocumentDto;
    try {
      receipt=await coreCommand<DocumentDto>(version?"document_draft":"document_create",version
        ? {document_id:this.documentId,body:{expected_version:version,editor_json:editor}}
        : {body:{create_request_id:this.requestId,title:this.title,editor_json:editor}});
    } catch(error) {
      // Core rejected an existing-document CAS before writing. The next save still requires re-reading.
      if(version && error instanceof ApiError && error.status===409){this.pending=null;this.version=null;}
      throw error;
    }
    const written=pinnedDocument(receipt,this.documentId);
    if (written.version!==version+1 || written.title!==this.title || !sameValue(written.editor_json,editor)) throw new Error("课程位置保存回执无法核对。");
    pending.sha256=written.content_sha256;
    return this.read();
  }
}

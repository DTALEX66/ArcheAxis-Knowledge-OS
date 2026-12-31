import { ApiError } from "../api/client";
import { coreCommand } from "../api/core";
import type { DocumentDto, OriginalDto } from "../api/generated/core-contract";
import { documentRequestIdentity } from "./documentRequestIdentity";
import { object, pinnedDocument, sameValue, sha256, verifiedOriginal } from "./exchangeProof";
import { slideText, type ImportedTextElement, type ImportedTextSlide } from "./importedCourse";
import { OPENMAIC_PPTX_TEXT_ADAPTER, PPTX_COURSE_MAX_BYTES, isCoursePptx, readCoursePptx } from "./importedCoursePptx";
import { importedCourseEditor, type StoredCourseImport } from "./importedCourseStorage";

export const EDITABLE_PPTX_COURSE_TITLE_PREFIX = "可编辑 PPTX 课堂 · ";
const SCHEMA = "archeaxis.editable-pptx-course/v1";
const ATTRIBUTE = "archeaxis_editable_pptx_course";
const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const MAX_DOCUMENT_BYTES = 1024 * 1024;
const token = /^[A-Za-z0-9_-]{1,128}$/;
const digest = /^[a-f0-9]{64}$/;
const hexColor = /^#(?:[a-f0-9]{3}|[a-f0-9]{6}|[a-f0-9]{8})$/i;
const textEncoder = new TextEncoder();

export type EditablePptxPage = { order: number; title: string; slide: ImportedTextSlide };
type Parent = Pick<DocumentDto, "document_id" | "version" | "content_sha256">;
type Source = { file_name: string; source_id: string; sha256: string; byte_length: number; job_id: string };
type Editable = { schema: typeof SCHEMA; parent: Parent; source: Source; title: string; pages: EditablePptxPage[] };
export type StoredEditablePptxCourse = { document: DocumentDto; title: string; pages: EditablePptxPage[]; parent: Parent };

function parentPin(document: DocumentDto): Parent {
  return { document_id: document.document_id, version: document.version, content_sha256: document.content_sha256 };
}

function sourcePin(value: unknown): Source {
  const { file_name, source_id, sha256, byte_length, job_id } = object(value);
  if (typeof file_name !== "string" || !isCoursePptx(file_name) || !file_name.slice(0, -5).trim()
    || file_name.length > 240 || /[\u0000-\u001f/\\]/.test(file_name)
    || typeof source_id !== "string" || !token.test(source_id) || typeof sha256 !== "string" || !digest.test(sha256)
    || typeof byte_length !== "number" || !Number.isSafeInteger(byte_length) || byte_length < 4 || byte_length > PPTX_COURSE_MAX_BYTES
    || typeof job_id !== "string" || !token.test(job_id)) throw new Error("PPTX 原件或转换身份无法核对。");
  return { file_name, source_id, sha256, byte_length, job_id };
}

function bounded(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum;
}

function editablePages(values: unknown): EditablePptxPage[] {
  if (!Array.isArray(values) || !values.length || values.length > 80) throw new Error("PPTX 课堂页数无效。");
  const pages = values.map((value, index) => {
    const { order, title, slide: canvas } = object(value);
    const { id, viewportSize, viewportRatio, theme, elements } = object(canvas);
    const color = object(theme).backgroundColor;
    if (order !== index + 1 || typeof title !== "string" || !title.trim() || Array.from(title).length > 240
      || typeof id !== "string" || !token.test(id) || !bounded(viewportSize, 1, 10_000)
      || !bounded(viewportRatio, 0.1, 10) || typeof color !== "string" || !hexColor.test(color)
      || !Array.isArray(elements) || elements.length > 200) throw new Error("PPTX 课堂页面格式无效。");
    const heightLimit = viewportSize * viewportRatio;
    const parsed: ImportedTextElement[] = elements.map(value => {
      const { type, id, left, top, width, height, rotate, content, defaultFontName, defaultColor } = object(value);
      if (type !== "text" || typeof id !== "string" || !token.test(id)
        || !bounded(left, 0, viewportSize) || !bounded(top, 0, heightLimit)
        || !bounded(width, 0.01, viewportSize) || !bounded(height, 0.01, heightLimit)
        || left + width > viewportSize + 0.00001 || top + height > heightLimit + 0.00001
        || !bounded(rotate, -360, 360) || typeof content !== "string" || /[<>]/.test(content)
        || typeof defaultFontName !== "string" || !defaultFontName.trim() || defaultFontName.length > 240
        || /[\u0000-\u001f;]/.test(defaultFontName) || typeof defaultColor !== "string" || !hexColor.test(defaultColor))
        throw new Error("PPTX 课堂文本内容或坐标无效。");
      return { type, id, left, top, width, height, rotate, content, defaultFontName, defaultColor };
    });
    if (new Set(parsed.map(item => item.id)).size !== parsed.length) throw new Error("PPTX 课堂文本元素身份重复。");
    return { order: index + 1, title, slide: { id, viewportSize, viewportRatio, theme: { backgroundColor: color }, elements: parsed } };
  });
  if (new Set(pages.map(page => page.slide.id)).size !== pages.length) throw new Error("PPTX 课堂页面身份重复。");
  if (!sameValue(pages, values)) throw new Error("PPTX 课堂包含不支持的页面元数据。");
  return pages;
}

function originalPages(course: StoredCourseImport["course"]) {
  if (course.provenance.adapter !== OPENMAIC_PPTX_TEXT_ADAPTER || course.schema !== "archeaxis.imported-course/v2"
    || course.status !== "candidate" || course.grounding !== "external_unverified" || course.human_review_required !== true
    || !Array.isArray(course.scenes) || !course.scenes.every(scene => scene.kind === "slide" && !scene.questions.length))
    throw new Error("请从已保存的 PPTX 文本课堂创建可编辑副本。");
  return editablePages(course.scenes.map(({ order, title, slide }) => ({ order, title, slide })));
}

function editableEditor(record: Editable) {
  const content = [record.title, ...record.pages.flatMap(({ title, slide }) => [title, ...slide.elements.map(el => slideText(el.content))])]
    .map((text, index) => ({ type: "paragraph", attrs: { block_id: `editable_pptx_${index}` },
      content: text ? [{ type: "text", text }] : [] }));
  const editor = { type: "doc", attrs: { [ATTRIBUTE]: record }, content };
  if (content.length > 5000 || textEncoder.encode(JSON.stringify(editor)).length > MAX_DOCUMENT_BYTES)
    throw new Error("PPTX 课堂超过 Core 编辑预算，未保存或截断。");
  return editor;
}

async function editableIdentity(parent: Parent, source: Source) {
  const hash = await sha256(textEncoder.encode(JSON.stringify([SCHEMA, parent.document_id, parent.version,
    parent.content_sha256, source.source_id, source.sha256])));
  const requestId = `editable_pptx_course_${hash}`;
  return { requestId, id: await documentRequestIdentity(requestId) };
}

function decodeRecord(document: DocumentDto): Editable {
  const raw = object(object(object(document.editor_json).attrs)[ATTRIBUTE]);
  const { document_id, version, content_sha256 } = object(raw.parent);
  const title = raw.title;
  if (raw.schema !== SCHEMA || typeof document_id !== "string" || !token.test(document_id)
    || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1
    || typeof content_sha256 !== "string" || !digest.test(content_sha256)
    || typeof title !== "string" || !title.trim() || textEncoder.encode(EDITABLE_PPTX_COURSE_TITLE_PREFIX + title).length > 1024)
    throw new Error("可编辑 PPTX 课堂的固定来源记录无效。");
  const source = sourcePin(raw.source);
  const record: Editable = { schema: SCHEMA, parent: { document_id, version, content_sha256 }, source, title,
    pages: editablePages(raw.pages) };
  if (document.title !== EDITABLE_PPTX_COURSE_TITLE_PREFIX + title || document.source_id !== source.source_id
    || document.source_revision !== source.sha256 || !sameValue(document.editor_json, editableEditor(record)))
    throw new Error("已保存的 PPTX 课堂内容或来源不一致。");
  return record;
}

function stored(document: DocumentDto, record: Editable): StoredEditablePptxCourse {
  return { document, title: record.title, pages: record.pages, parent: record.parent };
}

async function readParent(pin: Parent) {
  const doc = pinnedDocument(await coreCommand<DocumentDto>("document_version", {
    document_id: pin.document_id, version: pin.version,
  }), pin.document_id);
  if (!sameValue(pin, parentPin(doc))) throw new Error("原始 PPTX 课堂的固定版本无法核对。");
  return doc;
}

function fixedParent(document: DocumentDto, record: Editable) {
  const raw = object(object(object(document.editor_json).attrs).archeaxis_imported_course);
  const origin = object(raw.provenance);
  const course = raw as unknown as StoredCourseImport["course"];
  const original = originalPages(course);
  if (document.source_id !== record.source.source_id || document.source_revision !== record.source.sha256
    || document.title !== `外部课程候选 · ${record.title}` || record.title !== raw.title
    || !sameValue(sourcePin(origin), record.source) || !sameValue(document.editor_json, importedCourseEditor(course))
    || record.pages.length !== original.length || record.pages.some((page, index) => page.slide.id !== original[index].slide.id))
    throw new Error("可编辑课堂与原始 PPTX 课堂的来源或页序不符。");
  return course;
}

async function inspectEditable(document: DocumentDto, id: string) {
  pinnedDocument(document, id);
  const record = decodeRecord(document);
  if ((await editableIdentity(record.parent, record.source)).id !== id || record.parent.document_id === id)
    throw new Error("可编辑 PPTX 课堂的独立文档身份不符。");
  return record;
}

async function checkOriginal(source: Source) {
  const original = await coreCommand<OriginalDto>("source_original", { source_id: source.source_id });
  if (original.media_type !== PPTX_MIME || typeof original.content_base64 !== "string"
    || original.content_base64.length > Math.ceil(PPTX_COURSE_MAX_BYTES / 3) * 4) throw new Error("PPTX 原件类型或大小不符。");
  const bytes = await verifiedOriginal(source, original);
  if (bytes.length !== source.byte_length || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 3 || bytes[3] !== 4)
    throw new Error("PPTX 原件读回无法核对。");
}

async function readStored(document: DocumentDto, id: string): Promise<StoredEditablePptxCourse> {
  const record = await inspectEditable(document, id);
  const [parent] = await Promise.all([readParent(record.parent), checkOriginal(record.source)]);
  fixedParent(parent, record);
  return stored(document, record);
}

export { ATTRIBUTE as EDITABLE_PPTX_ATTRIBUTE, readStored as readEditablePptxCourse };

export async function reopenEditablePptxCourse(id: string): Promise<StoredEditablePptxCourse> {
  return readStored(await coreCommand<DocumentDto>("document_get", { document_id: id }), id);
}

export async function createEditablePptxCourse(parent: StoredCourseImport): Promise<StoredEditablePptxCourse> {
  const source = sourcePin(parent.course.provenance);
  const record: Editable = { schema: SCHEMA, parent: parentPin(pinnedDocument(parent.document, parent.document.document_id)),
    source, title: parent.course.title, pages: originalPages(parent.course) };
  const { id, requestId } = await editableIdentity(record.parent, source);
  const parentVersion = await readParent(record.parent);
  const course = fixedParent(parentVersion, record);
  if (!sameValue(course, parent.course)) throw new Error("所选原始课堂与固定版本不符。");
  let existing: DocumentDto | undefined;
  try {
    existing = await coreCommand<DocumentDto>("document_get", { document_id: id });
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
  }
  if (existing) return readStored(existing, id);
  const verified = await readCoursePptx(source, false);
  if (verified.jobId !== source.job_id || !sameValue(verified.draft,
    { title: course.title, scenes: course.scenes, report: course.report })) throw new Error("PPTX 已保存转换结果无法核对。");
  const editor = editableEditor(record);
  const created = pinnedDocument(await coreCommand<DocumentDto>("document_create", { body: {
    create_request_id: requestId, title: EDITABLE_PPTX_COURSE_TITLE_PREFIX + record.title,
    source_id: source.source_id, source_revision: source.sha256, editor_json: editor,
  } }), id);
  if (created.version !== 1 || !sameValue(created.editor_json, editor)) throw new Error("可编辑 PPTX 课堂创建回执不一致。");
  const saved = await reopenEditablePptxCourse(id);
  if (!sameValue(saved.document, created)) throw new Error("可编辑 PPTX 课堂创建后读回不一致。");
  return saved;
}

export async function saveEditablePptxCourse(current: StoredEditablePptxCourse, pages: readonly EditablePptxPage[]): Promise<StoredEditablePptxCourse> {
  const id = current.document.document_id;
  const previous = await inspectEditable(current.document, id);
  const record: Editable = { ...previous, pages: editablePages(pages) };
  if (!sameValue(stored(current.document, previous), current)) throw new Error("可编辑课堂状态与已保存基线不符。");
  const latest = await reopenEditablePptxCourse(id);
  const editor = editableEditor(record), expected = current.document.version;
  const basis = { reference_version: expected, rationale: "保存可编辑 PPTX 课堂", position: { original_course: record.parent } };
  const isThisSave = (doc: DocumentDto) => doc.version === expected + 1
    && sameValue(doc.editor_json, editor) && sameValue(doc.revision_basis, basis);
  if (!sameValue(latest.document, current.document)) {
    if (isThisSave(latest.document)) return latest;
    throw new ApiError(409, "可编辑课堂已在别处更新，当前编辑仍可保留。");
  }
  if (sameValue(latest.pages, record.pages)) return latest;
  const pinnedParent = await readParent(record.parent);
  fixedParent(pinnedParent, record);
  const written = pinnedDocument(await coreCommand<DocumentDto>("document_draft", { document_id: id, body: {
    expected_version: expected, editor_json: editor, revision_basis: basis,
  } }), id);
  if (!isThisSave(written)) throw new Error("PPTX 课堂保存回执不一致。");
  const saved = await reopenEditablePptxCourse(id);
  if (!sameValue(written, saved.document)) throw new Error("PPTX 课堂保存后读回不一致。");
  return saved;
}

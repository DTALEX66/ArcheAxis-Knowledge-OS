import { ApiError } from "../api/client";
import { coreCommand } from "../api/core";
import { PPTX_VISUAL_MAX_SLIDES } from "./pptxLimits";
import { assertCoreDto, type DocumentDto, type OriginalDto } from "../api/generated/core-contract";
import { documentRequestIdentity } from "./documentRequestIdentity";
import { downloadBytes, object, pinnedDocument, sameValue, sha256, verifiedOriginal } from "./exchangeProof";
import { preserveCourseSource, type CourseArchivePick } from "./importedCourseArchive";
import { isCoursePptx, PPTX_COURSE_MAX_BYTES } from "./importedCoursePptx";
import { verifiedSlideRaster, fixedWavDuration } from "./fixedSlideMedia";
import { MAX_PPTX_ATTACHMENT_BYTES, MAX_PPTX_ATTACHMENTS, MAX_PPTX_PROJECTION_BYTES, PPTX_EMBEDDED_IMAGES_PROFILE,
  PPTX_IMAGES_CHARTS_PROFILE, PPTX_MEDIA_CHARTS_PROFILE, VISUAL_PPTX_ATTRIBUTE, VISUAL_PPTX_SCHEMA } from "./visualPptxBinding";

export const VISUAL_PPTX_COURSE_TITLE_PREFIX = "视觉 PPTX 课堂 · ";
const RESULT_SCHEMA = "archeaxis.openmaic-pptx-import-result/v1";
const SAVE_SCHEMA = "archeaxis.visual-pptx-course-persistence/v1";
const IMPORTER = { version: "0.3.1", sha256: "6a15b9cde267a1bead50772fc789e50204094007399ee23c5d1e9b5503b77405" };
const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const lossCodes = ["formatting_and_notes_not_projected", "importer_reported_loss", "embedded_markup_omitted",
  "table_merges_not_projected", "unsupported_element"] as const;
type LossCode = typeof lossCodes[number];
type Loss = { code: LossCode; slide_order?: number; kind?: string };
type Pin = { source_id: string; sha256: string };
type Profile = typeof PPTX_EMBEDDED_IMAGES_PROFILE | typeof PPTX_IMAGES_CHARTS_PROFILE | typeof PPTX_MEDIA_CHARTS_PROFILE;
type Bounds = { id: string; x: number; y: number; width: number; height: number; rotate: number };
export type VisualPptxCrop = { left: number; top: number; right: number; bottom: number };
export type VisualPptxImage = { kind: "image"; sha256: string; flip_h: boolean; flip_v: boolean; crop?: VisualPptxCrop };
export type VisualPptxChart = { kind: "chart"; chart_type: "column" | "bar"; categories: string[];
  series: { name: string; values: number[] }[] };
export type VisualPptxPlayback = { sha256: string } & (
  { kind: "audio"; poster_sha256?: never } | { kind: "video"; poster_sha256?: string }
);
type Element = Bounds & ({ kind: "text"; text: string } | { kind: "table"; rows: string[][] }
  | VisualPptxImage | VisualPptxChart | VisualPptxPlayback);
export type VisualPptxPage = { order: number; viewport_width: number; viewport_height: number; elements: Element[] };
export type StoredVisualPptxCourse = { document: DocumentDto; slides: VisualPptxPage[]; losses: Loss[];
  images: ReadonlyMap<string, Blob>; media: ReadonlyMap<string, Blob>; downloadOriginal: () => void };

function invalid(): never {
  throw new Error("视觉 PPTX 课堂的来源、版本或投影无法核对。");
}

function isDigest(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function pin(value: unknown): Pin {
  const { source_id, sha256: digest } = object(value);
  if (typeof source_id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(source_id)
    || !isDigest(digest)) invalid();
  return { source_id, sha256: digest };
}

function bounded(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function plainText(value: unknown): value is string {
  return typeof value === "string" && value.length <= 16_000 && !value.includes("\0");
}

function chartLabel(value: unknown): value is string {
  return typeof value === "string" && [...value].length <= 240 && !value.includes("\0");
}

function chart(raw: Record<string, unknown>): VisualPptxChart {
  const { chart_type, categories, series } = raw;
  if ((chart_type !== "column" && chart_type !== "bar")
    || !Array.isArray(categories) || !categories.length || categories.length > 50 || !categories.every(chartLabel)
    || !Array.isArray(series) || !series.length || series.length > 8) invalid();
  return { kind: "chart", chart_type, categories, series: series.map(value => {
    const { name, values } = object(value);
    if (!chartLabel(name) || !Array.isArray(values) || values.length !== categories.length
      || !values.every(point => bounded(point, -1e12, 1e12))) invalid();
    return { name, values };
  }) };
}

function element(value: unknown, order: number, ids: Set<string>, profile?: Profile): Element {
  const raw = object(value);
  const { kind, id, x, y, width, height, rotate, text, rows, sha256: digest, flip_h, flip_v, crop, poster_sha256 } = raw;
  if (typeof id !== "string" || !id.startsWith(`s${order}-e`) || !/^s\d+-e[1-9]\d{0,2}$/.test(id) || ids.has(id)
    || !bounded(x, -10_000, 10_000) || !bounded(y, -10_000, 10_000)
    || !bounded(width, 0.01, 10_000) || !bounded(height, 0.01, 10_000) || !bounded(rotate, -3600, 3600)) invalid();
  ids.add(id);
  const bounds = { id, x, y, width, height, rotate };
  if (kind === "text" && plainText(text)) return { kind, ...bounds, text };
  if (kind === "chart" && (profile === PPTX_IMAGES_CHARTS_PROFILE || profile === PPTX_MEDIA_CHARTS_PROFILE))
    return { ...bounds, ...chart(raw) };
  if (profile === PPTX_MEDIA_CHARTS_PROFILE && (kind === "video" || kind === "audio") && isDigest(digest)) {
    if (poster_sha256 === undefined) return { ...bounds, kind, sha256: digest };
    if (kind === "video" && isDigest(poster_sha256)) return { ...bounds, kind, sha256: digest, poster_sha256 };
    invalid();
  }
  if (kind === "table" && Array.isArray(rows) && rows.length > 0 && rows.length <= 64) {
    const columns = Array.isArray(rows[0]) ? rows[0].length : 0;
    if (columns > 0 && columns <= 64 && rows.length * columns <= 1024
      && rows.every(row => Array.isArray(row) && row.length === columns && row.every(plainText)))
      return { kind, ...bounds, rows };
  }
  if (profile && kind === "image" && isDigest(digest)
    && typeof flip_h === "boolean" && typeof flip_v === "boolean") {
    const image = { ...bounds, kind, sha256: digest, flip_h, flip_v } as const;
    if (crop === undefined) return image;
    const { left, top, right, bottom } = object(crop);
    if (bounded(left, 0, 100) && bounded(top, 0, 100) && bounded(right, 0, 100) && bounded(bottom, 0, 100)
      && right > left && bottom > top) return { ...image, crop: { left, top, right, bottom } };
  }
  return invalid();
}

function decode(value: unknown, source: Pin, requestId: string, count: unknown, profile?: Profile) {
  const frame = object(value);
  if (frame.schema !== RESULT_SCHEMA || frame.status !== "CANDIDATE" || frame.request_id !== requestId
    || frame.profile !== profile || frame.images !== undefined || frame.media !== undefined
    || frame.source_sha256 !== source.sha256 || frame.importer_version !== IMPORTER.version || frame.importer_sha256 !== IMPORTER.sha256
    || !Array.isArray(frame.slides) || frame.slides.length !== count || !frame.slides.length || frame.slides.length > PPTX_VISUAL_MAX_SLIDES
    || !Array.isArray(frame.losses) || frame.losses.length > 1000) invalid();
  const slides = frame.slides.map((value, index): VisualPptxPage => {
    const { order, viewport_width, viewport_height, elements } = object(value);
    if (order !== index + 1 || !bounded(viewport_width, 1, 10_000) || !bounded(viewport_height, 1, 10_000)
      || !Array.isArray(elements) || elements.length > 200) invalid();
    const ids = new Set<string>();
    return { order, viewport_width, viewport_height, elements: elements.map(value => element(value, order, ids, profile)) };
  });
  const losses = frame.losses.map((value): Loss => {
    const { code, slide_order, kind } = object(value);
    const type = lossCodes.find(item => item === code);
    if (!type || (slide_order !== undefined && (!bounded(slide_order, 1, slides.length) || !Number.isInteger(slide_order)))
      || (kind !== undefined && (typeof kind !== "string" || !/^[a-z0-9_-]{1,24}$/.test(kind)))) invalid();
    return { code: type, slide_order, kind };
  });
  return { slides, losses };
}

async function requestIdentity(source: Pin, profile?: Profile) {
  const identity = profile ? [VISUAL_PPTX_SCHEMA, profile, source.source_id, source.sha256]
    : [VISUAL_PPTX_SCHEMA, source.source_id, source.sha256];
  const digest = await sha256(new TextEncoder().encode(JSON.stringify(identity)));
  const requestId = `visual_pptx_course_${digest}`;
  return { requestId, documentId: await documentRequestIdentity(requestId) };
}

async function readOriginal(source: Pin, mime: string | undefined, maxBytes: number) {
  const dto = await coreCommand<OriginalDto>("source_original", { source_id: source.source_id });
  if ((mime && dto.media_type !== mime) || dto.content_base64.length > Math.ceil(maxBytes / 3) * 4) invalid();
  const bytes = await verifiedOriginal(source, dto);
  if (bytes.length > maxBytes) invalid();
  return { name: dto.name, bytes };
}

async function readAssets(record: Record<string, unknown>, slides: VisualPptxPage[], profile?: Profile) {
  const images = new Map<string, Blob>();
  const media = new Map<string, Blob>();
  const imagePins = profile ? record.images : [];
  const mediaPins = profile === PPTX_MEDIA_CHARTS_PROFILE ? record.media : [];
  if ((!profile && record.images !== undefined)
    || (profile !== PPTX_MEDIA_CHARTS_PROFILE && record.media !== undefined)
    || !Array.isArray(imagePins) || !Array.isArray(mediaPins)
    || imagePins.length + mediaPins.length > MAX_PPTX_ATTACHMENTS) invalid();
  const neededImages = new Set<string>();
  const posters = new Set<string>();
  const neededMedia = new Map<string, VisualPptxPlayback["kind"]>();
  for (const slide of slides) for (const item of slide.elements) {
    if (item.kind === "image") neededImages.add(item.sha256);
    if (item.kind === "video" || item.kind === "audio") {
      const prior = neededMedia.get(item.sha256);
      if (prior && prior !== item.kind) invalid();
      neededMedia.set(item.sha256, item.kind);
      if (item.poster_sha256) {
        posters.add(item.poster_sha256);
        neededImages.add(item.poster_sha256);
      }
    }
  }
  if (neededImages.size !== imagePins.length || neededMedia.size !== mediaPins.length) invalid();
  let remaining = MAX_PPTX_ATTACHMENT_BYTES;
  for (const value of imagePins) {
    const source = pin(value), { media_type: mime } = object(value);
    if ((mime !== "image/png" && mime !== "image/jpeg") || !neededImages.delete(source.sha256)
      || (posters.has(source.sha256) && mime !== "image/jpeg")) invalid();
    // The CAS can reuse a source whose earlier name had a different extension.
    // The verified raster bytes determine the Blob's type.
    const { bytes } = await readOriginal(source, undefined, remaining);
    images.set(source.sha256, verifiedSlideRaster(bytes, mime));
    remaining -= bytes.length;
  }
  for (const value of mediaPins) {
    const source = pin(value), { media_type: mime } = object(value);
    const kind = neededMedia.get(source.sha256);
    if ((mime === "video/mp4" && kind !== "video")
      || ((mime === "audio/mpeg" || mime === "audio/wav") && kind !== "audio")
      || (mime !== "video/mp4" && mime !== "audio/mpeg" && mime !== "audio/wav")
      || images.has(source.sha256) || !neededMedia.delete(source.sha256)) invalid();
    // Core verifies format and identity at admission and portable import. Reopen checks the pinned bytes again.
    const { bytes } = await readOriginal(source, undefined, remaining);
    if (!bytes.length) invalid();
    if (mime === "audio/wav") fixedWavDuration(bytes);
    media.set(source.sha256, new Blob([new Uint8Array(bytes).buffer], { type: mime }));
    remaining -= bytes.length;
  }
  return { images, media };
}

async function readCourse(document: DocumentDto, documentId: string, expectedProjection?: Pin): Promise<StoredVisualPptxCourse> {
  pinnedDocument(document, documentId);
  const attrs = object(object(document.editor_json).attrs);
  const record = object(attrs[VISUAL_PPTX_ATTRIBUTE]);
  const source = pin(record.source), projection = pin(record.projection);
  const profile = record.profile;
  if (profile !== undefined && profile !== PPTX_EMBEDDED_IMAGES_PROFILE && profile !== PPTX_IMAGES_CHARTS_PROFILE
    && profile !== PPTX_MEDIA_CHARTS_PROFILE) invalid();
  const producer = record.producer === undefined ? undefined : object(record.producer);
  const producerSource = producer ? pin({ source_id: producer.source_id, sha256: source.sha256 }) : source;
  const { requestId, documentId: expectedId } = await requestIdentity(producerSource, profile);
  if (record.schema !== VISUAL_PPTX_SCHEMA || !sameValue(record.importer, IMPORTER)
    || (producer ? !sameValue(producer, { source_id: producerSource.source_id, document_id: expectedId }) : expectedId !== documentId)
    || document.source_id !== source.source_id || document.source_revision !== source.sha256
    || (expectedProjection && !sameValue(expectedProjection, projection))) invalid();
  const [original, derived] = await Promise.all([
    readOriginal(source, PPTX_MIME, PPTX_COURSE_MAX_BYTES),
    readOriginal(projection, "application/json", MAX_PPTX_PROJECTION_BYTES),
  ]);
  if (!isCoursePptx(original.name) || !document.title.startsWith(VISUAL_PPTX_COURSE_TITLE_PREFIX)
    || original.bytes[0] !== 0x50 || original.bytes[1] !== 0x4b || original.bytes[2] !== 3 || original.bytes[3] !== 4) invalid();
  const data: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(derived.bytes));
  const result = decode(data, source, requestId, record.slide_count, profile);
  const assets = await readAssets(record, result.slides, profile);
  return { document, ...result, ...assets,
    downloadOriginal: () => downloadBytes(original.bytes, original.name, PPTX_MIME) };
}

export { readCourse as readVisualPptxCourse };

export async function reopenVisualPptxCourse(documentId: string) {
  return readCourse(await coreCommand<DocumentDto>("document_get", { document_id: documentId }), documentId);
}

export const visualImportUnavailable = "PPTX 原件已保全。视觉课件导入暂不可用，请先查看已保存候选，再用当前文件重试。";
export const visualImportRefused = "PPTX 原件已保全。视觉课件未通过导入校验，可改用文本课件。";

export async function saveVisualPptxCourse(pick: CourseArchivePick) {
  let source: Pin;
  try {
    source = pin(await preserveCourseSource(pick));
  } catch (cause) {
    throw new Error("原件保全结果尚未确认，视觉课堂未提交。", { cause });
  }
  const profile = PPTX_MEDIA_CHARTS_PROFILE;
  // Only a checked source receipt establishes preservation. A lost import or
  // read-back response does not establish whether a candidate was written.
  let submitted = false;
  let acknowledged = false;
  try {
    const { requestId, documentId } = await requestIdentity(source, profile);
    submitted = true;
    const result = await coreCommand("course_openmaic_pptx_visual_import", {
      body: { create_request_id: requestId, source, profile },
    });
    acknowledged = true;
    const receipt = object(result);
    if (receipt.schema !== SAVE_SCHEMA || receipt.status !== "CANDIDATE" || typeof receipt.worker_invoked !== "boolean") invalid();
    const written = assertCoreDto<DocumentDto>("DocumentDto", receipt.document);
    const saved = await coreCommand<DocumentDto>("document_get", { document_id: documentId });
    if (written.document_id !== documentId || written.version !== saved.version || written.content_sha256 !== saved.content_sha256) invalid();
    return await readCourse(saved, documentId, pin(receipt.projection));
  } catch (cause) {
    if (!submitted) throw new Error("PPTX 原件已保全；课程尚未保存。", { cause });
    if (!acknowledged && cause instanceof ApiError) {
      if (cause.status === 503) throw new Error(visualImportUnavailable, { cause });
      if (cause.status === 422) throw new Error(visualImportRefused, { cause });
    }
    throw new Error("PPTX 原件已保全；课程保存结果待核对。", { cause });
  }
}

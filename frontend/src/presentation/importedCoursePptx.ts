import { ApiError } from "../api/client";
import { coreCommand } from "../api/core";
import type { OriginalDto } from "../api/generated/core-contract";
import { object, sha256, verifiedOriginal } from "./exchangeProof";
import { folderExecutionAck, folderJobStatus, freshAttemptEligible, terminalJobState } from "./folderIngestExecution";
import type { CourseImportDraft, ImportedTextSlide } from "./importedCourse";
import type { CourseArchiveOriginal, CourseArchivePick } from "./importedCourseArchive";
import { pinnedSuccess, verifiedJobOutput } from "./jobContentExecution";
import { PPTX_COURSE_MAX_BYTES, PPTX_TEXT_MAX_SLIDES, pptxCoursePageNotice } from "./pptxLimits";

export { PPTX_COURSE_MAX_BYTES };
export const OPENMAIC_PPTX_TEXT_ADAPTER = "office-pptx-course/v1" as const;
const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const JOB_DEADLINE_MS = 30_000;

export function isCoursePptx(fileName: string) {
  return fileName.toLowerCase().endsWith(".pptx");
}

function validFileName(fileName: string) {
  return isCoursePptx(fileName) && !!fileName.slice(0, -5).trim() && fileName.length <= 240
    && !/[\u0000-\u001f/\\]/.test(fileName);
}

function validZip(bytes: Uint8Array) {
  return bytes.length >= 4 && bytes.length <= PPTX_COURSE_MAX_BYTES
    && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4;
}

export async function prepareCoursePptx(bytes: Uint8Array, fileName: string): Promise<CourseArchivePick> {
  if (!validFileName(fileName)) throw new Error("请选择有效的 .pptx 文件。");
  if (!validZip(bytes)) throw new Error("PPTX 需要有效的 ZIP 文件头，最多 8 MiB。");
  const copy = bytes.slice();
  return { bytes: copy, fileName, sha256: await sha256(copy) };
}

type OutputKind = "text" | "document_structure" | "loss_report";
const outputKinds = ["text", "document_structure", "loss_report"] as const;

export class CoursePptxJobFailure extends Error {
  constructor(public readonly jobId: string, public readonly state: string) {
    super("PPTX 转换未成功。");
  }
}

async function coursePptxJob(original: CourseArchiveOriginal, execute: boolean) {
  const hash = await sha256(new TextEncoder().encode(JSON.stringify([
    OPENMAIC_PPTX_TEXT_ADAPTER, original.source_id, original.sha256,
  ])));
  const jobId = `course_pptx_${hash}`;
  const requestFor = (attempt: number) => `${jobId}_${attempt}`;
  async function status() {
    const current = folderJobStatus(await coreCommand("job_execution_status", { job_id: jobId }), jobId, original.source_id);
    if (current.kind !== "office" || (current.attempt !== null && current.request_id !== requestFor(current.attempt)))
      throw new Error("PPTX 转换的任务或尝试身份不符。");
    return current;
  }
  let current: Awaited<ReturnType<typeof status>>;
  try {
    current = await status();
  } catch (error) {
    if (!execute || !(error instanceof ApiError) || error.status !== 404) throw error;
    await coreCommand("job_enqueue", { body: { job_id: jobId, kind: "office", input_ref: original.source_id } });
    current = await status();
  }
  if (execute) {
    const next = current.state === "queued" && current.attempt === null && current.request_id === null ? 1
      : current.attempt !== null && freshAttemptEligible(current) ? current.attempt + 1 : null;
    if (next !== null) {
      const attempt = { job_id: jobId, request_id: requestFor(next), body: { deadline_ms: JOB_DEADLINE_MS, split: false, words: false } };
      folderExecutionAck(await coreCommand("job_execute", attempt), attempt);
      current = await status();
    }
    const deadline = Date.now() + JOB_DEADLINE_MS + 3_000;
    while (!terminalJobState(current.state) && Date.now() < deadline) {
      await new Promise<void>(resolve => setTimeout(resolve, 250));
      current = await status();
    }
  }
  if (current.state !== "succeeded") throw new CoursePptxJobFailure(jobId, current.state);
  pinnedSuccess(current, jobId, original.source_id);

  function outputPins(state: typeof current) {
    if (!Array.isArray(state.attempts)) throw new Error("PPTX 转换缺少固定的尝试记录。");
    const matches = state.attempts.map(object).filter(item => item.attempt === state.attempt);
    const saved = matches[0];
    if (matches.length !== 1 || saved.request_id !== state.request_id || saved.state !== "succeeded"
      || object(saved.budget).capability !== "office.structure") throw new Error("PPTX 转换采用了其他处理路径。");
    const checkpoint = object(saved.checkpoint);
    if (checkpoint.status !== "CORE_COMMITTED" || checkpoint.outputs_capped !== false || !Array.isArray(checkpoint.outputs))
      throw new Error("PPTX 转换缺少 Core 已提交的完整产物记录。");
    return checkpoint.outputs.map(object);
  }
  const pins = outputPins(current);
  const readOutput = async (kind: OutputKind) => {
    const matches = pins.filter(item => item.kind === kind);
    if (matches.length !== 1) throw new Error("PPTX 转换产物的固定记录不唯一。");
    const output = await verifiedJobOutput(await coreCommand("job_output", { job_id: jobId, kind }), kind);
    const pin = matches[0];
    if (output.metadata.sha256 !== pin.sha256 || output.metadata.byte_length !== pin.byte_length)
      throw new Error("PPTX 转换产物与固定尝试不符。");
    return output.content;
  };
  const outputs = await Promise.all(outputKinds.map(readOutput));
  const after = await status();
  if (after.state !== "succeeded" || after.attempt !== current.attempt || after.request_id !== current.request_id)
    throw new Error("读取期间 PPTX 转换尝试发生变化。");
  return { jobId, outputs };
}

function slideCanvas(order: number, text: string[]): ImportedTextSlide {
  const id = `pptx-slide-${order}`;
  // The existing renderer extracts text from encoded content and inserts it as
  // a React text node. Encoding preserves source strings such as "<script>".
  const content = text.join("\n\n").replace(/\u000b/g, "\n").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return { id, viewportSize: 1000, viewportRatio: 0.5625, theme: { backgroundColor: "#ffffff" },
    elements: content ? [{ type: "text", id: `${id}-text`, left: 42, top: 36, width: 916, height: 490, rotate: 0,
      content, defaultFontName: "system-ui", defaultColor: "#1f2937" }] : [] };
}

function courseDraft(fileName: string, text: string, structure: string, loss: string): CourseImportDraft {
  const receipt = object(JSON.parse(loss)), params = object(receipt.params);
  const slideCount = params.slides;
  const lineStructure: unknown = JSON.parse(structure);
  if (receipt.engine !== "python-worker-office" || params.engine !== "python-pptx"
    || object(params.worker_output).format !== "pptx" || typeof slideCount !== "number" || !Number.isSafeInteger(slideCount)
    || slideCount < 1 || !Array.isArray(params.worker_structure) || !Array.isArray(lineStructure))
    throw new Error("PPTX 转换回执无效。");
  if (slideCount > PPTX_TEXT_MAX_SLIDES) throw new Error(pptxCoursePageNotice);
  const chars = Array.from(text), pages: string[][] = Array.from({ length: slideCount }, () => []);
  const seenShapes = new Set<string>();
  let cursor = 0, priorPage = 0, omitted = 0;
  for (const [index, value] of params.worker_structure.entries()) {
    const row = object(value);
    const path = row.path, start = row.char_start, end = row.char_end;
    const page = Array.isArray(path) && typeof path[0] === "string" ? Number(/^slide-([1-9]\d*)$/.exec(path[0])?.[1]) : NaN;
    const terminal = index === params.worker_structure.length - 1;
    if (!Number.isSafeInteger(page) || page < Math.max(1, priorPage) || page > slideCount
      || !Array.isArray(path) || typeof row.kind !== "string" || path.at(-1) !== row.kind || start !== cursor
      || typeof end !== "number" || !Number.isSafeInteger(end) || end <= cursor || end > chars.length
      || (terminal ? end !== chars.length : chars[end] !== "\n")) throw new Error("PPTX 幻灯片顺序或文字位置无法核对。");
    if (row.kind === "slide") {
      if (!Number.isSafeInteger(row.shape_id) || Number(row.shape_id) < 1 || path.length !== 3
        || path[1] !== `shape-${row.shape_id}`) throw new Error("PPTX 文本形状位置无效。");
      const key = `${page}:${row.shape_id}`;
      if (seenShapes.has(key)) throw new Error("PPTX 文本形状位置重复。");
      seenShapes.add(key);
      pages[page - 1].push(chars.slice(cursor, end).join(""));
    } else {
      omitted++;
    }
    cursor = terminal ? end : end + 1;
    priorPage = page;
  }
  if (cursor !== chars.length || !chars.length) throw new Error("PPTX 文字投影未完整覆盖固定产物。");
  const empty = pages.filter(page => !page.length).length;
  return { title: fileName.slice(0, -5).trim(), scenes: pages.map((page, index) => {
    const order = index + 1;
    const heading = page[0]?.split(/[\r\n\u000b]/, 1)[0].trim();
    const title = heading ? Array.from(heading).slice(0, 80).join("") : `第 ${order} 页（无可导入文本）`;
    return { title, order, kind: "slide", slide: slideCanvas(order, page), questions: [] };
  }), report: [
    `由已安装的 Office 转换器读取 ${slideCount} 页 PPTX。文字按页重新排版，${empty} 页无可导入文本。`,
    `原始布局、讲者备注、图表、图片及其他媒体保留在 PPTX 原件中。本课堂省略转换器识别的 ${omitted} 个非正文片段。`,
  ] };
}

export async function readCoursePptx(original: CourseArchiveOriginal, execute: boolean): Promise<{ draft: CourseImportDraft; jobId: string }> {
  if (!validFileName(original.file_name) || !Number.isSafeInteger(original.byte_length)
    || original.byte_length < 4 || original.byte_length > PPTX_COURSE_MAX_BYTES) throw new Error("PPTX 原件身份无效。");
  const dto = await coreCommand<OriginalDto>("source_original", { source_id: original.source_id });
  if (dto.media_type !== PPTX_MIME || typeof dto.content_base64 !== "string"
    || dto.content_base64.length > Math.ceil(PPTX_COURSE_MAX_BYTES / 3) * 4) throw new Error("PPTX 原件媒体类型或长度不符。");
  const bytes = await verifiedOriginal(original, dto);
  if (bytes.length !== original.byte_length || !validZip(bytes)) throw new Error("PPTX 原件字节不符。");
  const { jobId, outputs: [text, structure, loss] } = await coursePptxJob(original, execute);
  return { draft: courseDraft(original.file_name, text, structure, loss), jobId };
}

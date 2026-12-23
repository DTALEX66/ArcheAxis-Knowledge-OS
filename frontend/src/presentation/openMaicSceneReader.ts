import { coreCommand, readInitialScenePosition } from "../api/core";
import type { DocumentDto, DocumentSummaryDto } from "../api/generated/core-contract";
import { parseOpenMaicQuestion } from "../adapters/openmaicCourse";
import { MissingOpenMaicTextStyle, parseOpenMaicTextCanvas } from "../adapters/openmaicCourseV2";
import { slideText, type ImportedQuestion, type ImportedTextElement, type ImportedTextSlide } from "./importedCourse";
import { lectureText } from "./offlineLectureText";
import { documentRequestIdentity } from "./documentRequestIdentity";
import { practiceDraft, practicePreparationEditor } from "./externalPractice";
import { PBL_PREPARATION_ATTR } from "./pblPracticeHandoff";
import { assertTeachingDto } from "../api/generated/teaching-contract";
import { object, pinnedDocument, sameValue, sha256 } from "./exchangeProof";
import { diagramConfig, diagramConfigFromHtml, diagramPlaybackLength, diagramSteps, type DiagramStep, type SavedDiagram } from "./openMaicDiagram";
import { parseWhiteboardChartData, type WhiteboardChartData } from "./openMaicWhiteboardChart";
import type { SavedSlideMedia } from "./fixedSlideMedia";
import { initialSliderProgress, validSliderProgress, type SavedSlider, type SliderProgress } from "./sliderActivity";

type Snapshot = { document_id: string; version: number; content_sha256: string };
type PracticeTask = { id: string; title: string; description?: string; order: number };
export type ProjectMilestone = PracticeTask & { microtasks: PracticeTask[] };
type SavedProject = { title: string; description: string; objective?: string; milestones: ProjectMilestone[] };
export const WHITEBOARD_WIDTH = 1000;
export const WHITEBOARD_HEIGHT = WHITEBOARD_WIDTH * 9 / 16;
type WhiteboardNote = { kind: "text"; text: string; left: number; top: number; width: number; height: number };
type WhiteboardTable = { kind: "table"; rows: string[][]; left: number; top: number; width: number; height: number };
type WhiteboardLatex = { kind: "latex"; latex: string; left: number; top: number; width: number; height: number; color?: string };
type WhiteboardChart = { kind: "chart"; chart: WhiteboardChartData; left: number; top: number; width: number; height: number };
type CodeLine = { id: string; content: string };
type WhiteboardCode = { kind: "code"; lines: CodeLine[]; language: string; fileName?: string; left: number; top: number; width: number; height: number };
type CodeEdit = { kind: "code_edit"; elementId: string; operation: "insert_after" | "insert_before" | "delete_lines" | "replace_lines";
  targets: string[]; lines: CodeLine[] };
type WhiteboardShape = { kind: "shape"; shape: "rectangle" | "circle" | "triangle"; x: number; y: number; width: number; height: number; color?: string };
type WhiteboardLine = { kind: "line"; startX: number; startY: number; endX: number; endY: number; width: number;
  dashed: boolean; arrowStart: boolean; arrowEnd: boolean; color?: string };
type WhiteboardDrawing = (WhiteboardNote | WhiteboardTable | WhiteboardLatex | WhiteboardChart | WhiteboardCode | WhiteboardShape | WhiteboardLine) & { elementId?: string };
type WhiteboardAction = { kind: "open" | "close" | "clear" } | { kind: "draw"; drawing: WhiteboardDrawing } | { kind: "delete"; elementId: string } | CodeEdit;
export type SceneStep = { id: string; kind: "speech" | "spotlight" | "laser" | "video" | "whiteboard" | "unsupported"; text: string;
  elementId?: string; whiteboard?: WhiteboardAction };
export type SavedStaticSlide = { canvas: ImportedTextSlide; elements: (ImportedTextElement | SavedSlideMedia)[] };
export type SavedScene = { document: DocumentDto; title: string; order: number; source: Snapshot; sourceStatus: "current" | "historical" | "unavailable";
  slide?: ImportedTextSlide; questions: ImportedQuestion[]; steps: SceneStep[]; limitations: string[]; fallback?: string;
  quizReadFailure?: true; quizWarning?: string; narrationWarning?: string; outlineSlide?: true; lectureText?: string;
  staticSlide?: SavedStaticSlide; slider?: SavedSlider; reviewedSliderHtml?: string; diagram?: SavedDiagram; diagramSteps?: DiagramStep[]; project?: SavedProject };
const snapshot = (d: Snapshot): Snapshot => ({ document_id: d.document_id, version: d.version, content_sha256: d.content_sha256 });
const bounded = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const token = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
function validSnapshot(v: unknown): v is Snapshot {
  if (!v || typeof v !== "object") return false;
  const s = v as Snapshot;
  return token(s.document_id) && Number.isSafeInteger(s.version) && s.version > 0 && /^[a-f0-9]{64}$/.test(s.content_sha256);
}
function mismatch(): never { throw new Error("场景投影与固定文档版本不一致；未呈现替代内容。"); }

function staticSlide(value: unknown): SavedStaticSlide {
  const input = object(value);
  if (!Array.isArray(input.elements) || input.elements.length > 200) mismatch();
  const rows = input.elements.map(object);
  const isMedia = (row: Record<string, unknown>) => row.type === "image" || row.type === "video";
  const mediaIndex = rows.findIndex(isMedia);
  if (mediaIndex < 0 || rows.slice(mediaIndex + 1).some(isMedia)) mismatch();
  const { id, type, left, top, width, height, rotate, fixedRatio, autoplay, ext, source_reference } = rows[mediaIndex];
  const source = object(source_reference);
  const inRange = (value: unknown, low: number, high: number): value is number =>
    typeof value === "number" && value >= low && value <= high;
  if ((type !== "image" && type !== "video") || !bounded(id, 128) || !id.trim()
    || rows.some((row, index) => index !== mediaIndex && row.id === id)
    || !inRange(left, -10000, 10000) || !inRange(top, -10000, 10000)
    || !inRange(width, 0.01, 10000) || !inRange(height, 0.01, 10000) || !inRange(rotate, -3600, 3600)
    || (fixedRatio !== undefined && typeof fixedRatio !== "boolean")
    || (type === "video" && (autoplay !== false || (ext !== undefined && ext !== "mp4")))
    || Object.keys(source).length !== 3 || source.kind !== "source" || !token(source.source_id)
    || typeof source.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(source.sha256)) mismatch();
  const canvas = parseOpenMaicTextCanvas({ ...input, elements: rows.filter((_, index) => index !== mediaIndex) });
  const media: SavedSlideMedia = { type, id, left, top, width, height, rotate,
    source: { source_id: source.source_id, sha256: source.sha256 } };
  const elements = [...canvas.elements.slice(0, mediaIndex), media, ...canvas.elements.slice(mediaIndex)];
  return { canvas, elements };
}

// Read the design fields used in OpenMAIC 1.3.0 packages/@openmaic/dsl/src/pbl.ts.
// Runtime state and role instructions are absent from this projection.
function projectTasks<T extends PracticeTask>(value: unknown, read: (row: Record<string, unknown>, task: PracticeTask) => T): T[] {
  if (!Array.isArray(value) || value.length > 64) mismatch();
  const result = value.map(item => {
    const row = object(item), { id, title, description, order } = row;
    if (!token(id) || !bounded(title, 960) || (description !== undefined && (typeof description !== "string" || description.length > 4096))
      || typeof order !== "number" || !Number.isSafeInteger(order) || order < 0) mismatch();
    return read(row, { id, title, description, order });
  });
  if (new Set(result.map(task => task.id)).size !== result.length) mismatch();
  return result.sort((left, right) => left.order - right.order);
}

function projectDesign(value: unknown): SavedProject {
  const { title, description, learningObjective, milestones } = object(value);
  if (!bounded(title, 960) || !bounded(description, 16384)
    || (learningObjective !== undefined && (typeof learningObjective !== "string" || learningObjective.length > 4096))) mismatch();
  const ordered = projectTasks(milestones, (row, task) => ({ ...task, microtasks: projectTasks(row.microtasks, (_, child) => child) }));
  if (!ordered.length) mismatch();
  return { title, description, objective: learningObjective, milestones: ordered };
}

function whiteboardNote(action: Record<string, unknown>): WhiteboardDrawing | null {
  const { x, y, content, elementId } = action;
  const width = action.width ?? 400, height = action.height ?? 100;
  if (typeof x !== "number" || !(x >= 0 && x < WHITEBOARD_WIDTH)
    || typeof y !== "number" || !(y >= 0 && y < WHITEBOARD_HEIGHT)
    || typeof width !== "number" || !Number.isFinite(width) || width <= 0
    || typeof height !== "number" || !Number.isFinite(height) || height <= 0
    || !bounded(content, 16000) || (elementId !== undefined && elementId !== "" && !bounded(elementId, 128))) return null;
  const text = /<\/?[a-z][a-z0-9-]*(?:\s|\/?>)/i.test(content) ? slideText(content) : content;
  if (!text.trim()) return null;
  return { kind: "text", text, left: x / WHITEBOARD_WIDTH * 100, top: y / WHITEBOARD_HEIGHT * 100,
    width: Math.min(width, WHITEBOARD_WIDTH - x) / WHITEBOARD_WIDTH * 100,
    height: Math.min(height, WHITEBOARD_HEIGHT - y) / WHITEBOARD_HEIGHT * 100,
    elementId: typeof elementId === "string" && elementId ? elementId : undefined };
}

const coordinate = (value: unknown, limit: number): value is number => typeof value === "number" && value >= 0 && value <= limit;
const positive = (value: unknown, limit: number): value is number => coordinate(value, limit) && value > 0;

function whiteboardLatex(action: Record<string, unknown>): WhiteboardDrawing | null {
  const { x, y, latex, color, elementId } = action;
  // Defaults from OpenMAIC 1.3.0's action engine.
  const width = action.width ?? 400, height = action.height ?? 80;
  if (!coordinate(x, WHITEBOARD_WIDTH) || x === WHITEBOARD_WIDTH || !coordinate(y, WHITEBOARD_HEIGHT) || y === WHITEBOARD_HEIGHT
    || !positive(width, WHITEBOARD_WIDTH) || !positive(height, WHITEBOARD_HEIGHT)
    || !bounded(latex, 4096) || !latex.trim()
    || (elementId !== undefined && elementId !== "" && !bounded(elementId, 128))) return null;
  return { kind: "latex", latex, left: x / WHITEBOARD_WIDTH * 100, top: y / WHITEBOARD_HEIGHT * 100,
    width: Math.min(width, WHITEBOARD_WIDTH - x) / WHITEBOARD_WIDTH * 100,
    height: Math.min(height, WHITEBOARD_HEIGHT - y) / WHITEBOARD_HEIGHT * 100,
    color: bounded(color, 128) ? color : undefined, elementId: elementId || undefined };
}

function whiteboardChart(action: Record<string, unknown>): WhiteboardDrawing | null {
  const { x, y, width, height, elementId } = action;
  if (!coordinate(x, WHITEBOARD_WIDTH) || x === WHITEBOARD_WIDTH || !coordinate(y, WHITEBOARD_HEIGHT) || y === WHITEBOARD_HEIGHT
    || !positive(width, WHITEBOARD_WIDTH) || !positive(height, WHITEBOARD_HEIGHT)
    || (elementId !== undefined && elementId !== "" && !bounded(elementId, 128))) return null;
  const chart = parseWhiteboardChartData(action);
  if (!chart) return null;
  return { kind: "chart", chart, elementId: elementId || undefined,
    left: x / WHITEBOARD_WIDTH * 100, top: y / WHITEBOARD_HEIGHT * 100,
    width: Math.min(width, WHITEBOARD_WIDTH - x) / WHITEBOARD_WIDTH * 100,
    height: Math.min(height, WHITEBOARD_HEIGHT - y) / WHITEBOARD_HEIGHT * 100 };
}

function whiteboardTable(action: Record<string, unknown>): WhiteboardDrawing | null {
  const { x, y, width, height, data, elementId } = action;
  if (!coordinate(x, WHITEBOARD_WIDTH) || x === WHITEBOARD_WIDTH
    || !coordinate(y, WHITEBOARD_HEIGHT) || y === WHITEBOARD_HEIGHT
    || !positive(width, WHITEBOARD_WIDTH) || !positive(height, WHITEBOARD_HEIGHT)
    || (elementId !== undefined && elementId !== "" && !bounded(elementId, 128))
    || !Array.isArray(data) || data.length < 1 || data.length > 32 || !Array.isArray(data[0])) return null;
  const columns = data[0].length;
  if (columns < 1 || columns > 12 || !data.every(row =>
    Array.isArray(row) && row.length === columns && row.every(cell => typeof cell === "string" && cell.length <= 2048))) return null;
  if (data.flat().reduce((sum, cell: string) => sum + cell.length, 0) > 16000) return null;
  return { kind: "table", rows: data, left: x / WHITEBOARD_WIDTH * 100, top: y / WHITEBOARD_HEIGHT * 100,
    width: Math.min(width, WHITEBOARD_WIDTH - x) / WHITEBOARD_WIDTH * 100,
    height: Math.min(height, WHITEBOARD_HEIGHT - y) / WHITEBOARD_HEIGHT * 100, elementId: elementId || undefined };
}

function whiteboardGeometry(action: Record<string, unknown>): WhiteboardDrawing | null {
  const elementId = action.elementId;
  if (elementId !== undefined && elementId !== "" && !bounded(elementId, 128)) return null;
  const identity = elementId || undefined;
  if (action.type === "wb_draw_shape") {
    const { shape, x, y, width, height, fillColor } = action;
    // Match the legacy classroom action in the donor. Native SVG shape extensions use a separate format.
    if (shape !== "rectangle" && shape !== "circle" && shape !== "triangle") return null;
    if (["rotate", "path", "viewBox", "stroke", "expectedLastSeq"].some(key => Object.hasOwn(action, key))
      || !coordinate(x, WHITEBOARD_WIDTH) || !coordinate(y, WHITEBOARD_HEIGHT)
      || !positive(width, WHITEBOARD_WIDTH) || !positive(height, WHITEBOARD_HEIGHT)) return null;
    return { kind: "shape", shape, x, y, width, height, color: bounded(fillColor, 128) ? fillColor : undefined, elementId: identity };
  }
  const { startX, startY, endX, endY, color, style, points } = action;
  const width = action.width ?? 2;
  if (!coordinate(startX, WHITEBOARD_WIDTH) || !coordinate(endX, WHITEBOARD_WIDTH)
    || !coordinate(startY, WHITEBOARD_HEIGHT) || !coordinate(endY, WHITEBOARD_HEIGHT)
    || !positive(width, WHITEBOARD_WIDTH) || (style !== undefined && style !== "solid" && style !== "dashed")
    || (points !== undefined && (!Array.isArray(points) || points.length !== 2 || points.some(p => p !== "" && p !== "arrow")))) return null;
  return { kind: "line", startX, startY, endX, endY, width, dashed: style === "dashed",
    arrowStart: points?.[0] === "arrow", arrowEnd: points?.[1] === "arrow",
    color: bounded(color, 128) ? color : undefined, elementId: identity };
}

// OpenMAIC 1.3.0 lib/action/engine.ts uses L1, L2, ... for initial lines. Saved IDs override those defaults.
function codeLines(text: string, ids: unknown, makeId: (index: number) => string): CodeLine[] | null {
  const values = text.split("\n");
  if (ids !== undefined && (!Array.isArray(ids) || ids.length !== values.length
    || !ids.every(id => bounded(id, 128)) || new Set(ids).size !== ids.length)) return null;
  return values.map((content, index) => ({ content, id: Array.isArray(ids) ? ids[index] : makeId(index) }));
}

function whiteboardCode(action: Record<string, unknown>): WhiteboardDrawing | null {
  const { x, y, code, language, fileName, elementId } = action;
  const width = action.width ?? 500, height = action.height ?? 300;
  if (!coordinate(x, WHITEBOARD_WIDTH) || x === WHITEBOARD_WIDTH || !coordinate(y, WHITEBOARD_HEIGHT) || y === WHITEBOARD_HEIGHT
    || !positive(width, WHITEBOARD_WIDTH) || !positive(height, WHITEBOARD_HEIGHT)
    || typeof code !== "string" || code.length > 16000 || !bounded(language, 64)
    || (fileName !== undefined && typeof fileName !== "string")
    || (typeof fileName === "string" && fileName.length > 256)
    || (elementId !== undefined && elementId !== "" && !bounded(elementId, 128))) return null;
  const lines = codeLines(code, action.lineIds, index => `L${index + 1}`);
  if (!lines) return null;
  return { kind: "code", language, fileName, lines, elementId: elementId || undefined,
    left: x / WHITEBOARD_WIDTH * 100, top: y / WHITEBOARD_HEIGHT * 100,
    width: Math.min(width, WHITEBOARD_WIDTH - x) / WHITEBOARD_WIDTH * 100,
    height: Math.min(height, WHITEBOARD_HEIGHT - y) / WHITEBOARD_HEIGHT * 100 };
}

function codeEdit(action: Record<string, unknown>, stepId: string): CodeEdit | null {
  const { elementId, operation, content } = action;
  if (!bounded(elementId, 128) || (content !== undefined && (typeof content !== "string" || content.length > 16000))) return null;
  const inserts = operation === "insert_after" || operation === "insert_before";
  if (!inserts && operation !== "delete_lines" && operation !== "replace_lines") return null;
  const targets = inserts ? [action.lineId] : action.lineIds;
  if (!Array.isArray(targets) || targets.length === 0 || !targets.every(id => bounded(id, 128))
    || new Set(targets).size !== targets.length) return null;
  // The donor generates timestamped fallback IDs. Stable internal IDs keep replay deterministic when no IDs were saved.
  const lines = content ? codeLines(content, action.newLineIds, index => `\u0000${stepId}:${index}`) : [];
  return lines ? { kind: "code_edit", elementId, operation, targets, lines } : null;
}

function applyCodeEdit(lines: CodeLine[], edit: CodeEdit): CodeLine[] {
  const target = new Set(edit.targets);
  if (edit.operation === "delete_lines") return lines.filter(line => !target.has(line.id));
  const index = lines.findIndex(line => target.has(line.id));
  if (index < 0) return lines;
  const replacement = edit.operation === "replace_lines";
  const rest = replacement ? lines.filter(line => !target.has(line.id)) : lines;
  const insertAt = index + (edit.operation === "insert_after" ? 1 : 0);
  const incoming = replacement ? edit.lines.map((line, offset) => ({ ...line, id: edit.targets[offset] ?? line.id })) : edit.lines;
  const next = [...rest.slice(0, insertAt), ...incoming, ...rest.slice(insertAt)];
  return new Set(next.map(line => line.id)).size === next.length ? next : lines;
}

/** Derive the board from the selected step so moving backward and reopening a saved step agree. */
export function whiteboardAt(steps: readonly SceneStep[], step: number) {
  let open = false;
  let drawings: (WhiteboardDrawing & { id: string })[] = [];
  for (const { id, whiteboard } of steps.slice(0, step + 1)) {
    if (!whiteboard) continue;
    if (whiteboard.kind === "code_edit") {
      drawings = drawings.map(drawing => drawing.kind === "code" && drawing.elementId === whiteboard.elementId
        ? { ...drawing, lines: applyCodeEdit(drawing.lines, whiteboard) } : drawing);
      continue;
    }
    open = whiteboard.kind !== "close";
    if (whiteboard.kind === "draw") drawings.push({ id, ...whiteboard.drawing });
    if (whiteboard.kind === "clear") drawings = [];
    if (whiteboard.kind === "delete") drawings = drawings.filter(drawing => drawing.elementId !== whiteboard.elementId);
  }
  return open ? drawings : null;
}

// OpenMAIC 1.3.0 / generation 0.3.28 keeps the original answer spelling beside its normalized values.
// Validate the duplicate against the final options, retaining the original object for courseActivity hashing.
function readQuizQuestion(input: unknown, path: string, generated: boolean): ImportedQuestion {
  const row = object(input);
  const aliases = ["correctAnswer", "correct_answer"].filter(key => Object.hasOwn(row, key));
  if (!generated || !aliases.length) return parseOpenMaicQuestion(row, path);
  if (aliases.length !== 1) mismatch();
  const { [aliases[0]]: original, ...canonical } = row;
  const question = parseOpenMaicQuestion(canonical, path);
  const originalValues = Array.isArray(original) ? original : [original];
  if (question.type === "short_answer" || question.hasAnswer !== true || !question.answer?.length
    || question.answer.length !== originalValues.length) mismatch();
  for (const [index, value] of originalValues.entries()) {
    if (!bounded(value, 4000)) mismatch();
    const choices = new Set(question.options?.filter(o => (o.value === value || o.label === value)).map(o => o.value));
    if (choices.size !== 1 || !choices.has(question.answer[index])) mismatch();
  }
  return input as ImportedQuestion;
}

/** Consumes saved scene Documents, never impersonates an imported upstream manifest.
 * Action fields follow the in-repo OpenMAIC 1.3.0 packages/@openmaic/dsl/src/action.ts.
 * Speech is a transcript; spotlight/laser are static focus, not upstream audio/effect execution.
 */
export function sceneView(document: DocumentDto, report: unknown): SavedScene {
  const r = object(report), attrs = object(object(document.editor_json).attrs), saved = object(attrs.archeaxis_openmaic_scene_candidate);
  if (r.document_id !== document.document_id || r.document_version !== document.version || r.document_content_sha256 !== document.content_sha256
    || r.status !== "recorded" || r.contract_version !== "archeaxis.openmaic-scene-document/v2"
    || saved.schema !== r.contract_version || saved.human_review_required !== true || saved.rendering_authorized !== false) mismatch();
  const worker = object(saved.worker_document), scene = object(worker.scene), render = object(saved.render);
  if (worker.status !== "CANDIDATE" || worker.active_content_executed !== false || worker.rendering_authorized !== false
    || worker.human_review_required !== true || !bounded(scene.title, 240) || !Number.isSafeInteger(scene.order) || (scene.order as number) < 0
    || render.schema !== "archeaxis.openmaic-scene-render/v1" || render.scene_type !== scene.type || r.scene_type !== scene.type
    || r.renderer !== render.renderer || r.playability !== (render.playable === true ? "playable" : "not_playable")) mismatch();
  if (!bounded(saved.request_frame, 256000)) mismatch();
  const frame = object(JSON.parse(saved.request_frame));
  if (!validSnapshot(frame.source)) mismatch();
  const result: SavedScene = { document, title: scene.title, order: scene.order as number, source: frame.source,
    sourceStatus: "unavailable", questions: [], steps: [], limitations: ["内容和参考答案仍是待复核候选；本页不将阅读、作答或保存位置视为掌握。"] };
  if (render.playable !== true) {
    const preserved = "原文档仍保留，可返回资料页读取或导出。";
    result.fallback = `此场景尚无受支持的呈现方式；${preserved}`;
    const projected = r.unsupported, recorded = render.unsupported;
    if (scene.type === "slide" && render.renderer === "openmaic-canvas-text" && r.unsupported_count === 1
      && Array.isArray(projected) && projected.length === 1 && Array.isArray(recorded) && recorded.length === 1) {
      const [issue] = projected, [savedIssue] = recorded;
      const element = bounded(issue?.path, 32) && /^content\.canvas\.elements\[(0|[1-9]\d{0,2})\]$/.exec(issue.path);
      if (element && issue.reason === "only text elements are rendered"
        && savedIssue?.path === issue.path && savedIssue.reason === issue.reason) {
        result.fallback = `第 ${Number(element[1]) + 1} 个画布元素不是文本，当前课堂只呈现文本元素。${preserved}`;
      }
    }
    return result;
  }
  try {
    const content = object(scene.content);
    const info = saved.derived_metadata && typeof saved.derived_metadata === "object"
      ? saved.derived_metadata as Record<string,unknown> : null;
    if (scene.type === "slide" && info?.schema === "archeaxis.openmaic-slide-candidate/v1"
        && info.provider === "openmaic") result.outlineSlide = true;
    if (scene.type === "slide" && render.renderer === "openmaic-canvas-text" && content.type === "slide") {
      if (content.schemaVersion !== undefined && content.schemaVersion !== 1) throw new Error("未知画布版本");
      result.slide = parseOpenMaicTextCanvas(content.canvas);
      if (saved.source_derivation === "client_declared_unverified" && !info && worker.model_call === "NOT_INVOKED"
        && Array.isArray(scene.actions) && scene.actions.every(a => a?.type === "speech") && sameValue(frame.actions,scene.actions)) {
        result.lectureText = lectureText(frame,result.slide,saved.create_request_id);
      }
      result.limitations.push(result.lectureText !== undefined ? "手写正文按可用宽度换行，内容与材料的关系待核对。" :
        result.outlineSlide ? "文字按分栏重排，仅显示文字和静态聚焦框。" :
        "文字按原画布位置呈现；富文本格式、媒体、动画与音频未播放。聚焦只显示静态边框。");
    } else if (scene.type === "slide" && render.renderer === "openmaic-canvas-static" && content.type === "slide") {
      if (content.schemaVersion !== undefined && content.schemaVersion !== 1) mismatch();
      result.staticSlide = staticSlide(content.canvas);
      result.limitations.push(result.staticSlide.elements.some(element => element.type === "video")
        ? "文字和视频沿用原画布位置。视频从本地原件核对读取，需要手动播放。"
        : "已绑定的 PNG 与文字按原画布位置呈现。图片从本地原件核对读取，聚焦只显示静态边框。");
    } else if (scene.type === "quiz" && render.renderer === "openmaic-quiz-objective" && content.type === "quiz") {
      if (!Array.isArray(content.questions) || !content.questions.length || content.questions.length > 200) throw new Error("题目数量无效");
      const generated = info?.schema === "archeaxis.openmaic-quiz-candidate/v1" && info.outline_type === "quiz"
        && info.provider === "openmaic" && info.provider_version === "1.3.0" && info.generation_version === "0.3.28";
      result.questions = content.questions.map((q, i) => readQuizQuestion(q, `questions[${i}]`, generated));
      const changes = generated ? (info.replay as {transformations?:unknown}|undefined)?.transformations : null;
      if (Array.isArray(changes) && changes.some(t => t === "QUESTION_COUNT_DIFFERS_FROM_REQUEST" || t === "QUESTION_TYPE_DIFFERS_FROM_REQUEST"))
        result.quizWarning = "题数或题型与大纲不符，请先核对。";
      if (new Set(result.questions.map(q => q.id)).size !== result.questions.length) throw new Error("题目身份重复");
      const narration = generated ? info.actions_stage as {schema?:unknown;status?:unknown;action_count?:unknown} | undefined : undefined;
      if (narration?.schema === "archeaxis.openmaic-quiz-actions-record/v1" && narration.action_count === 0
        && typeof narration.status === "string" && narration.status && narration.status !== "CANDIDATE") {
        const reason = narration.status === "NO_FINAL_ANSWER" ? "讲解模型未返回最终内容"
          : narration.status === "MODEL_TIMEOUT" ? "讲解生成超时"
          : narration.status === "MODEL_UNAVAILABLE" ? "讲解模型不可用"
          : "本次未能生成可用的讲解";
        result.narrationWarning = `测验已保存，${reason}。仍可作答。`;
      }
    } else throw new Error("未知呈现版本");
  } catch (error) {
    result.slide = undefined; result.questions = [];
    if (scene.type === "quiz") result.quizReadFailure = true;
    result.fallback = error instanceof MissingOpenMaicTextStyle && render.renderer === "openmaic-canvas-text"
      ? `第 ${error.elementIndex + 1} 个文本元素缺少默认${error.field === "font" ? "字体" : "文字颜色"}，无法播放此场景。原文档仍保留，可返回资料页读取或导出。`
      : "当前视图不能完整读取此画布或题目；原文档保留，未忽略不支持内容并宣称成功。";
    return result;
  }
  if (!Array.isArray(scene.actions) || scene.actions.length > 256) mismatch();
  const seen = new Set<string>();
  result.steps = scene.actions.map((input, index): SceneStep => {
    const a = object(input);
    if (!bounded(a.id, 128) || seen.has(a.id)) mismatch();
    seen.add(a.id);
    if (a.type === "speech" && bounded(a.text, 16000)) return { id: a.id, kind: "speech", text: a.text };
    if (a.type === "play_video" && Object.keys(a).length === 3 && typeof a.elementId === "string"
      && result.staticSlide?.elements.some(e => e.type === "video" && e.id === a.elementId))
      return { id: a.id, kind: "video", elementId: a.elementId, text: "播放绑定的本地视频" };
    if ((a.type === "spotlight" || a.type === "laser") && typeof a.elementId === "string"
      && (result.staticSlide?.elements ?? result.slide?.elements)?.some(e => e.id === a.elementId))
      return { id: a.id, kind: a.type, elementId: a.elementId, text: `聚焦课件元素 ${a.elementId}` };
    if (a.type === "wb_open") return { id: a.id, kind: "whiteboard", text: "打开讲解白板", whiteboard: { kind: "open" } };
    if (a.type === "wb_close") return { id: a.id, kind: "whiteboard", text: "关闭讲解白板", whiteboard: { kind: "close" } };
    if (a.type === "wb_clear") return { id: a.id, kind: "whiteboard", text: "清空讲解白板", whiteboard: { kind: "clear" } };
    if (a.type === "wb_delete" && bounded(a.elementId, 128))
      return { id: a.id, kind: "whiteboard", text: "移除白板元素", whiteboard: { kind: "delete", elementId: a.elementId } };
    if (a.type === "wb_draw_text") {
      const drawing = whiteboardNote(a);
      if (drawing) return { id: a.id, kind: "whiteboard", text: "在白板上显示文字", whiteboard: { kind: "draw", drawing } };
    }
    if (a.type === "wb_draw_table") {
      const drawing = whiteboardTable(a);
      if (drawing) return { id: a.id, kind: "whiteboard", text: "在白板上显示表格", whiteboard: { kind: "draw", drawing } };
    }
    if (a.type === "wb_draw_latex") {
      const drawing = whiteboardLatex(a);
      if (drawing) return { id: a.id, kind: "whiteboard", text: "在白板上显示公式", whiteboard: { kind: "draw", drawing } };
    }
    if (a.type === "wb_draw_chart") {
      const drawing = whiteboardChart(a);
      if (drawing) return { id: a.id, kind: "whiteboard", text: "在白板上显示数据图表", whiteboard: { kind: "draw", drawing } };
    }
    if (a.type === "wb_draw_code") {
      const drawing = whiteboardCode(a);
      if (drawing) return { id: a.id, kind: "whiteboard", text: "在白板上显示代码", whiteboard: { kind: "draw", drawing } };
    }
    if (a.type === "wb_edit_code") {
      const edit = codeEdit(a, a.id);
      if (edit) return { id: a.id, kind: "whiteboard", text: "回放白板代码编辑", whiteboard: edit };
    }
    if (a.type === "wb_draw_shape" || a.type === "wb_draw_line") {
      const drawing = whiteboardGeometry(a);
      if (drawing) return { id: a.id, kind: "whiteboard", text: a.type === "wb_draw_shape" ? "在白板上显示形状" : "在白板上显示连线",
        whiteboard: { kind: "draw", drawing } };
    }
    return { id: a.id, kind: "unsupported", text: `第 ${index + 1} 个讲解动作暂未支持，已保留原记录；未执行。` };
  });
  if (result.steps.some(step => step.kind === "whiteboard"))
    result.limitations.push("白板按固定步骤显示纯文本、基本形状、连线、表格、公式、数据图表及代码行。代码作为文本显示，其他样式、绘图动作及动画保留原记录。");
  return result;
}

// Core accepts at most 64 IDs. Page the summaries without loading every document body.
export const sceneBatchSize = 64;
async function sceneReports(ids: string[]) {
  if (!ids.length || ids.length > sceneBatchSize || !ids.every(token) || new Set(ids).size !== ids.length) mismatch();
  const pack = object(await coreCommand("course_openmaic_package_projection", { body: { document_ids: ids } }));
  if (pack.schema !== "archeaxis.openmaic-course-package-projection/v1" || pack.document_count !== ids.length
    || pack.renderer_executed !== false || pack.rendering_authorized !== false || pack.human_review_required !== true
    || !Array.isArray(pack.scenes) || pack.scenes.length !== ids.length) mismatch();
  return pack.scenes.map((value, i) => {
    const row = object(value);
    if (row.document_id !== ids[i]) mismatch();
    return row;
  });
}

function verifyListedScene(row: Record<string, unknown>, expected: Snapshot) {
  if (!validSnapshot(expected) || row.document_id !== expected.document_id
    || row.document_version !== expected.version || row.document_content_sha256 !== expected.content_sha256)
    throw new Error("场景版本已变化。请重新浏览课件，核对版本后再打开。");
}

export type ListedScene = DocumentSummaryDto & { sourcePin?: Snapshot; resume?: boolean };
export type InteractiveSceneTarget = { scene: Snapshot; source: Snapshot; title: string };

// This directory indexes Core reports; it does not decide renderer admission.
export async function listInteractiveSceneCandidates(batch: DocumentSummaryDto[]) {
  const reports = batch.length ? await sceneReports(batch.map(doc => doc.document_id)) : [];
  const scenes: InteractiveSceneTarget[] = [];
  let unverified = 0;
  for (const [i, doc] of batch.entries()) {
    const row = reports[i];
    if (row.status === "not_a_scene_candidate" || (row.status === "recorded" && row.scene_type !== "interactive")) continue;
    if (row.status !== "recorded" || !validSnapshot(row.source_snapshot)) { unverified++; continue; }
    try { verifyListedScene(row, doc); }
    catch { unverified++; continue; }
    scenes.push({ scene: snapshot(doc), source: snapshot(row.source_snapshot), title: doc.title });
  }
  return { scenes, unverified };
}
export async function listSceneCandidates(batch: DocumentSummaryDto[], reader?: {
  material: Snapshot; workspace: string; knownIds: ReadonlySet<string>;
}) {
  const rows = batch.length ? await sceneReports(batch.map(doc => doc.document_id)) : [];
  let unverified = 0;
  const scenes: ListedScene[] = [];
  for (const [i, doc] of batch.entries()) {
    const row = rows[i];
    if (row.status === "not_a_scene_candidate") continue;
    if (row.status !== "recorded") { unverified++; continue; }
    if (!reader) { verifyListedScene(row, doc); scenes.push(doc); continue; }
    const source = row.source_snapshot;
    if (!validSnapshot(source)) { unverified++; continue; }
    if (source.document_id !== reader.material.document_id) continue;
    if (source.version > reader.material.version || (source.version === reader.material.version
      && source.content_sha256 !== reader.material.content_sha256)) { unverified++; continue; }
    verifyListedScene(row, doc);
    // An exact position ID in the summaries is a hint only. Opening the
    // lesson rechecks the actual record, workspace and step before resuming.
    const { documentId } = await ScenePosition.identity(doc, reader.workspace);
    scenes.push({ ...doc, sourcePin: source, resume: reader.knownIds.has(documentId) });
  }
  return { scenes, unverified };
}

export async function readSceneCandidate(id: string, expected?: Snapshot, sourcePin?: Snapshot): Promise<SavedScene> {
  const [row] = await sceneReports([id]);
  if (row.document_id !== id || row.status !== "recorded" || !Number.isSafeInteger(row.document_version) || (row.document_version as number) < 1)
    throw new Error("此文档没有可核对的当前场景报告；原文档未改变，可在资料页继续读取。");
  if (expected) verifyListedScene(row, expected);
  if (sourcePin && !sameValue(row.source_snapshot, sourcePin)) mismatch();
  const doc = pinnedDocument(await coreCommand<DocumentDto>("document_version", { document_id: id, version: row.document_version }), id);
  const view = sceneView(doc, row);
  if (sourcePin && !sameValue(view.source, sourcePin)) mismatch();
  try {
    const source = pinnedDocument(await coreCommand<DocumentDto>("document_get", { document_id: view.source.document_id }), view.source.document_id);
    view.sourceStatus = sameValue(snapshot(source), view.source) ? "current"
      : source.version > view.source.version ? "historical" : "unavailable";
  } catch { view.sourceStatus = "unavailable"; }
  if (sourcePin && view.sourceStatus !== "current") {
    const fixed = pinnedDocument(await coreCommand<DocumentDto>("document_version", {
      document_id: sourcePin.document_id, version: sourcePin.version,
    }), sourcePin.document_id);
    if (!sameValue(snapshot(fixed), sourcePin)) mismatch();
  }
  if (row.scene_type === "pbl" && row.playability === "not_playable" && row.renderer === null && view.sourceStatus !== "unavailable") {
    try {
      const saved = object(object(object(doc.editor_json).attrs).archeaxis_openmaic_scene_candidate);
      const frame = object(JSON.parse(saved.request_frame as string)), worker = object(saved.worker_document);
      const scene = object(worker.scene), input = object(frame.content), content = object(scene.content);
      if (frame.schema !== "archeaxis.openmaic-scene-build/v1" || worker.provider !== "openmaic"
        || worker.provider_version !== "1.3.0" || !sameValue(worker.source, view.source)
        || scene.id !== frame.scene_id || scene.stageId !== frame.stage_id || content.type !== "pbl"
        || !sameValue(scene.actions, []) || !sameValue(frame.actions, []) || !sameValue(input.projectV2, content.projectV2)) return view;
      if (!sourcePin && view.sourceStatus === "historical") {
        const fixed = pinnedDocument(await coreCommand<DocumentDto>("document_version", {
          document_id: view.source.document_id, version: view.source.version,
        }), view.source.document_id);
        if (!sameValue(snapshot(fixed), view.source)) return view;
      }
      view.project = projectDesign(content.projectV2);
    } catch { return view; }
  }
  if (row.scene_type === "interactive" && row.playability === "not_playable" && row.renderer === null && view.sourceStatus !== "unavailable") {
    // Preserve the stored renderer report. Native preview separately admits exact reviewed HTML.
    const saved = object(object(object(doc.editor_json).attrs).archeaxis_openmaic_scene_candidate);
    try {
      const frame = object(JSON.parse(saved.request_frame as string)), worker = object(saved.worker_document);
      const scene = object(worker.scene), input = object(frame.content), content = object(scene.content);
      if (frame.schema !== "archeaxis.openmaic-scene-build/v1" || worker.provider !== "openmaic"
        || worker.provider_version !== "1.3.0" || !sameValue(worker.source, view.source)
        || scene.id !== frame.scene_id || scene.stageId !== frame.stage_id
        || !Array.isArray(scene.actions) || scene.actions.length > 256 || !sameValue(scene.actions, frame.actions)
        || content.type !== "interactive" || content.widgetType !== "diagram" || input.widgetType !== "diagram"
        || !sameValue(input.widgetConfig, content.widgetConfig)
        || typeof content.html !== "string" || input.html !== content.html) return view;

      // OpenMAIC 1.3.0 e2e/fixtures/interactive-state.ts, and the exact bytes
      // returned by this project's pinned diagram normalizer (removes doctype).
      const htmlSha256 = scene.actions.length === 0 && (content.html.length === 1251 || content.html.length === 1236)
        ? await sha256(new TextEncoder().encode(content.html)) : null;
      const slider = htmlSha256 === "ea1caf198bab5cf3aeed7432a8b72d00209a5f2b3ea016bbb84de4ea20826767"
        || htmlSha256 === "dc6931eb95b6a5b54be8cdea2c85b28c38bab99ac8747960bf148accfff222c8";
      const diagram = slider ? undefined : content.widgetConfig === undefined
        ? diagramConfigFromHtml(content.html) : diagramConfig(content.widgetConfig);
      if (!slider && !diagram) return view;
      if (!sourcePin && view.sourceStatus === "historical") {
        const fixed = pinnedDocument(await coreCommand<DocumentDto>("document_version", {
          document_id: view.source.document_id, version: view.source.version,
        }), view.source.document_id);
        if (!sameValue(snapshot(fixed), view.source)) return view;
      }
      if (slider) {
        view.slider = { htmlSha256, min: 0, max: 10, initial: 1 };
        view.reviewedSliderHtml = content.html;
      }
      if (diagram) {
        view.diagram = diagram;
        view.diagramSteps = diagramSteps(scene.actions, diagram);
      }
    } catch { return view; }
  }
  return view;
}

export async function readReviewedSliderPreview(scene: SavedScene): Promise<string> {
  if (!scene.reviewedSliderHtml || !scene.slider) mismatch();
  const checked = await readSceneCandidate(scene.document.document_id);
  const html = checked.reviewedSliderHtml;
  if (!sameValue(snapshot(checked.document), snapshot(scene.document))
    || !sameValue(checked.source, scene.source) || !html || html !== scene.reviewedSliderHtml) mismatch();
  return html;
}

/** Prepare an editable local document. The ordinary teaching form owns practice records. */
export async function saveProjectPreparation(scene: SavedScene, milestoneId: string, workspaceId: string): Promise<DocumentDto> {
  const project = scene.project, milestone = project?.milestones.find(item => item.id === milestoneId);
  if (!project || !milestone || !bounded(workspaceId, 128) || scene.sourceStatus === "unavailable") mismatch();
  const scenePin = snapshot(scene.document);
  const key = await sha256(new TextEncoder().encode(JSON.stringify([workspaceId, scenePin, milestoneId])));
  const requestId = `openmaic_practice_bound_${key}`, id = await documentRequestIdentity(requestId);
  const title = `外部实践准备 · ${Array.from(milestone.title.trim()).slice(0, 120).join("")}`;
  const text = [project.title, milestone.title, "", practiceDraft("requirement").content].join("\n");
  const origin = assertTeachingDto("PblPracticePreparation", {
    schema: "archeaxis.pbl-practice-preparation/v1", scene: scenePin, material: scene.source, milestone_id: milestone.id,
  });
  const editor = { ...practicePreparationEditor(text, index => `${requestId}_${index}`),
    attrs: { [PBL_PREPARATION_ATTR]: origin } };
  function verify(value: DocumentDto) {
    const doc = pinnedDocument(value, id);
    if (doc.version !== 1 || doc.title !== title || doc.source_id !== null || !sameValue(doc.editor_json, editor)) mismatch();
    return doc;
  }
  const written = verify(await coreCommand<DocumentDto>("document_create", {
    body: { create_request_id: requestId, title, editor_json: editor },
  }));
  const read = verify(await coreCommand<DocumentDto>("document_version", { document_id: id, version: 1 }));
  if (read.content_sha256 !== written.content_sha256) mismatch();
  return read;
}

export type SceneResume = { kind:"scene"; scene:Snapshot; pin:Snapshot; step:number; title:string };

export async function readSceneResume(doc:DocumentDto, workspaceId:string):Promise<SceneResume> {
  const position = object(object(object(doc.editor_json).attrs).archeaxis_scene_position);
  const { scene, step } = position;
  if (!validSnapshot(scene) || typeof step !== "number" || !Number.isSafeInteger(step) || step < 0
    || !sameValue(doc.editor_json, scenePositionEditor(scene, workspaceId, step))
    || (await ScenePosition.identity(scene, workspaceId)).documentId !== doc.document_id) mismatch();
  return {kind:"scene", scene, step, pin:snapshot(doc), title:doc.title};
}

function scenePositionEditor(scene: Snapshot, workspace_id: string, step: number) {
  return { type:"doc", content:[], attrs:{ archeaxis_scene_position:{
    schema:"archeaxis.scene-position/v1", workspace_id, scene:snapshot(scene), step, learning_evidence:"NONE",
  } } };
}

/** Ordinary Core Document holding a reading position, with CAS and exact readback.
 * No grades, mastery, provider authorization or automatic generation live here. */
export class ScenePosition {
  private document: DocumentDto | null = null;
  private pending: { editor: Record<string, unknown>; version: number } | null = null;
  private constructor(readonly scene: SavedScene, readonly workspaceId: string, readonly requestId: string, readonly documentId: string) {}
  static async identity(document: Snapshot, workspaceId: string) {
    if (!bounded(workspaceId, 128)) mismatch();
    const hash = await sha256(new TextEncoder().encode(JSON.stringify([workspaceId, snapshot(document)])));
    const request = `scene_position_${hash}`;
    return { request, documentId: await documentRequestIdentity(request) };
  }
  static async open(scene: SavedScene, workspaceId: string): Promise<ScenePosition> {
    const { request, documentId } = await ScenePosition.identity(scene.document, workspaceId);
    return new ScenePosition(scene, workspaceId, request, documentId);
  }
  private editor(step: number) {
    const lastStep = Math.max(this.scene.steps.length - 1, diagramPlaybackLength(this.scene.diagramSteps));
    if (!Number.isSafeInteger(step) || step < 0 || step > lastStep) mismatch();
    return scenePositionEditor(this.scene.document, this.workspaceId, step);
  }
  private sliderEditor(value: SliderProgress) {
    const slider = this.scene.slider;
    if (!slider || !validSliderProgress(slider, value)) mismatch();
    return { type: "doc", content: [], attrs: { archeaxis_scene_slider: { schema: "archeaxis.scene-slider/v1",
      workspace_id: this.workspaceId, scene: snapshot(this.scene.document), html_sha256: slider.htmlSha256,
      value: value.value, drawn: value.drawn, paused: value.paused, learning_evidence: "NONE" } } };
  }
  private async readRecord<T>(initial: T, read: (editor: DocumentDto["editor_json"]) => T): Promise<T> {
    const first = !this.pending && !this.document;
    const record = first ? await readInitialScenePosition(this.documentId)
      : await coreCommand<DocumentDto>("document_get", { document_id: this.documentId });
    if (record === null) {
      if (!first) mismatch();
      return initial;
    }
    const d = pinnedDocument(record, this.documentId);
    const value = read(d.editor_json);
    if (this.pending && (d.version !== this.pending.version + 1 || !sameValue(d.editor_json, this.pending.editor)))
      throw new Error("位置保存仍未确认；保留当前步骤，不覆盖其他版本。");
    this.document = d; this.pending = null; return value;
  }
  async read(resume?: SceneResume): Promise<number> {
    const result = await this.readRecord(0, editor => {
      const step = object(object(object(editor).attrs).archeaxis_scene_position).step;
      if (typeof step !== "number" || !sameValue(editor, this.editor(step))) mismatch();
      return step;
    });
    if (resume && (!this.document || !sameValue(snapshot(this.document), resume.pin)
      || result !== resume.step || this.document.title !== resume.title)) mismatch();
    return result;
  }
  async readSlider(): Promise<SliderProgress> {
    if (!this.scene.slider) mismatch();
    return this.readRecord(initialSliderProgress(this.scene.slider), editor => {
      const { value, drawn, paused } = object(object(object(editor).attrs).archeaxis_scene_slider);
      if (typeof value !== "number" || typeof drawn !== "number" || typeof paused !== "boolean") mismatch();
      const progress = { value, drawn, paused };
      if (!sameValue(editor, this.sliderEditor(progress))) mismatch();
      return progress;
    });
  }
  get hasRecord() { return this.document !== null; }
  get unresolved() { return this.pending !== null; }
  async save(step: number): Promise<void> {
    await this.saveRecord(this.editor(step), `课程阅读位置 · ${this.scene.title}`);
    await this.read();
  }
  async saveSlider(progress: SliderProgress): Promise<void> {
    await this.saveRecord(this.sliderEditor(progress), `课堂实验进度 · ${this.scene.title}`);
    await this.readSlider();
  }
  private async saveRecord(editor: Record<string, unknown>, title: string): Promise<void> {
    if (this.pending) throw new Error("上次位置保存尚未确认；请先读取已保存位置。");
    const version = this.document?.version ?? 0;
    this.pending = { editor, version };
    const d = await coreCommand<DocumentDto>(version ? "document_draft" : "document_create", version
      ? { document_id: this.documentId, body: { expected_version: version, editor_json: editor } }
      : { body: { create_request_id: this.requestId, title, editor_json: editor } });
    if (d.document_id !== this.documentId || d.version !== version + 1 || !sameValue(d.editor_json, editor)) mismatch();
  }
}

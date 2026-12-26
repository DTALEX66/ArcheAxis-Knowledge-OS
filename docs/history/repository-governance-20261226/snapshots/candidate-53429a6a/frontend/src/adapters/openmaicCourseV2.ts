import { COURSE_IMPORT_MAX_BYTES, parseOpenMaicCourse } from "./openmaicCourse";
import { sha256 } from "../presentation/exchangeProof";
import type { CourseImportDraft, ImportedTextElement, ImportedTextSlide } from "../presentation/importedCourse";

// OpenMAIC 1.3.0 classroom-zip-types.ts: the upstream manifest is formatVersion 1.
// AAOS v2 below is a separate, narrower adapter contract, not an upstream version claim.
export const OPENMAIC_13_ADAPTER = "openmaic-1.3.0-manifest/v2" as const;
export const OPENMAIC_13_VERSION = "1.3.0" as const;
// Fixed latest JSON adapter. Format 1 is not the same as runtime app version.
// Official OpenMAIC v1.7.1 packages/@openmaic/exporter/src/classroom-zip-types.ts
// (blob 6e38dfc339cba81cb89bcac62e52aaf0b54f4e66) adds requiredCapabilities / pblProjects.
export const OPENMAIC_17_ADAPTER = "openmaic-1.7.1-manifest/v3" as const;
export const OPENMAIC_17_VERSION = "1.7.1" as const;
export const OPENMAIC_17_COMMIT = "5452b1bd5e4ad4c6488da237aaccaca23882ab82" as const;

function fail(path: string, reason: string): never { throw new Error(`${path}：${reason}`); }
function record(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(path, "需要对象");
  return value as Record<string, unknown>;
}
function text(value: unknown, path: string, max: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > max) fail(path, `需要非空文本，最多 ${max} 字符`);
  return value;
}
function number(value: unknown, path: string, minimum: number, maximum: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > maximum)
    fail(path, `需要 ${minimum}–${maximum} 的有限数值`);
  return value;
}
function list(value: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) fail(path, `需要数组，最多 ${max} 项`);
  return value;
}
function color(value: unknown, path: string): string {
  const result = text(value, path, 64);
  // Canvas colors are deliberately limited to local, non-URL CSS colors.
  if (!/^#(?:[a-f\d]{3}|[a-f\d]{4}|[a-f\d]{6}|[a-f\d]{8})$/i.test(result) && !/^[a-z]{1,24}$/i.test(result))
    fail(path, "仅支持十六进制或命名颜色");
  return result;
}
function raw(bytes: Uint8Array): Record<string, unknown> {
  if (!bytes.length || bytes.length > COURSE_IMPORT_MAX_BYTES) fail("$", "文件必须为 1 字节至 256 KiB；不会截断");
  try { return record(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)), "$"); }
  catch (error) { if (error instanceof Error && error.message.startsWith("$：")) throw error; return fail("$", "需要有效 UTF-8 JSON manifest 文件"); }
}
/** New input only. Upstream export falls back to 0.0.0 when npm_package_version is absent. */
export function isOpenMaic13Manifest(bytes: Uint8Array): boolean {
  return [OPENMAIC_13_VERSION, "0.0.0"].includes(raw(bytes).appVersion as string);
}
/** Strictly classify new imports. Do not use this gate to reopen a previously stored legacy adapter. */
export function openMaicManifestVersion(bytes: Uint8Array): "1.2.1" | "1.3.0" | "0.0.0" | "1.7.1" {
  const version = raw(bytes).appVersion;
  if (version === "1.2.1" || version === OPENMAIC_13_VERSION || version === "0.0.0" || version === OPENMAIC_17_VERSION) return version;
  fail("$.appVersion", "未核对的上游版本；可单独保全原件，不按旧适配器冒充兼容");
}

function encoded(value: unknown): Uint8Array { return new TextEncoder().encode(JSON.stringify(value)); }

export class MissingOpenMaicTextStyle extends Error {
  constructor(path: string, readonly elementIndex: number, readonly field: "font" | "color") {
    super(`${path}：需要非空文本，最多 ${field === "font" ? 240 : 64} 字符`);
  }
}

export function parseOpenMaicTextCanvas(value: unknown, path = "canvas"): ImportedTextSlide {
  const canvas = record(value, path);
  const allowed = ["id", "viewportSize", "viewportRatio", "theme", "elements", "background", "animations", "turningMode", "sectionTag", "type", "script"];
  for (const key of Object.keys(canvas)) if (!allowed.includes(key)) fail(`${path}.${key}`, "未知画布字段；可单独保全原件");
  text(canvas.id, `${path}.id`, 128);
  number(canvas.viewportSize, `${path}.viewportSize`, 1, 10000);
  number(canvas.viewportRatio, `${path}.viewportRatio`, 0.1, 10);
  const theme = record(canvas.theme, `${path}.theme`);
  color(theme.backgroundColor, `${path}.theme.backgroundColor`);
  color(theme.fontColor, `${path}.theme.fontColor`);
  text(theme.fontName, `${path}.theme.fontName`, 240);
  list(theme.themeColors, `${path}.theme.themeColors`, 32).forEach((item, i) => color(item, `${path}.theme.themeColors[${i}]`));
  if (canvas.background !== undefined) {
    const bg = record(canvas.background, `${path}.background`);
    if (bg.type !== "solid") fail(`${path}.background.type`, "仅支持纯色背景；图片与渐变未接入");
    if (bg.color !== undefined) color(bg.color, `${path}.background.color`);
    if (Object.keys(bg).some(key => key !== "type" && key !== "color")) fail(`${path}.background`, "未知背景字段；可单独保全原件");
  }
  if (canvas.animations !== undefined && list(canvas.animations, `${path}.animations`, 100).length)
    fail(`${path}.animations`, "不执行动画；可单独保全原件");
  const elements = list(canvas.elements, `${path}.elements`, 200).map((input, i) => {
    const p = `${path}.elements[${i}]`, element = record(input, p);
    if (element.type !== "text") fail(`${p}.type`, "仅支持文本元素；媒体、图形与未知渲染器未接入");
    text(element.id, `${p}.id`, 128);
    const content = text(element.content, `${p}.content`, 16000);
    if (/<\s*(?:img|video|audio|iframe|object|embed|svg|canvas|script|style|link|base|form)\b/i.test(content))
      fail(`${p}.content`, "文本中含媒体或活动内容；可单独保全原件");
    if (element.defaultFontName === undefined) throw new MissingOpenMaicTextStyle(`${p}.defaultFontName`, i, "font");
    text(element.defaultFontName, `${p}.defaultFontName`, 240);
    if (element.defaultColor === undefined) throw new MissingOpenMaicTextStyle(`${p}.defaultColor`, i, "color");
    color(element.defaultColor, `${p}.defaultColor`);
    for (const key of ["left", "top"]) number(element[key], `${p}.${key}`, -10000, 10000);
    for (const key of ["width", "height"]) number(element[key], `${p}.${key}`, 0.01, 10000);
    number(element.rotate, `${p}.rotate`, -3600, 3600);
    return element as ImportedTextElement;
  });
  if (new Set(elements.map(element => element.id)).size !== elements.length) fail(`${path}.elements`, "元素 ID 重复");
  // Keep every canvas field in the candidate; the view only consumes the validated subset.
  return canvas as ImportedTextSlide;
}

export function parseOpenMaicCourseV2(bytes: Uint8Array): CourseImportDraft {
  return parseTextManifest(raw(bytes));
}

/** Read the v1.7.1 format-1 plaintext/quiz subset through the established strict reader.
 * Optional capability/project arrays can be absent or empty only. Nonempty
 * requirements are not safe to discard; unsupported originals remain preservable. */
export function parseOpenMaic17CourseManifest(bytes: Uint8Array): CourseImportDraft {
  const root = raw(bytes);
  if (root.appVersion !== OPENMAIC_17_VERSION) fail("$.appVersion", "本入口仅接受 1.7.1 声明");
  for (const key of ["requiredCapabilities", "pblProjects"]) {
    if (Object.hasOwn(root, key) && (!Array.isArray(root[key]) || (root[key] as unknown[]).length > 0))
      fail(`$.${key}`, "本机未接入这项课件要求或项目运行；可仅保全原件，不打开替代课堂");
  }
  const compatible = { ...root };
  // These are explicitly empty, validated optional metadata only; CAS keeps the original bytes unchanged.
  delete compatible.requiredCapabilities;
  delete compatible.pblProjects;
  const draft = parseTextManifest(compatible, "latest");
  return { ...draft, report: [
    "已采用 OpenMAIC 1.7.1 格式 1 文本幻灯片及测验的受控 JSON 子集；不是完整课包、PBL 或多角色课堂。",
    ...draft.report,
  ] };
}

function parseTextManifest(root: Record<string, unknown>, route: "legacy" | "latest" = "legacy"): CourseImportDraft {
  if (root.formatVersion !== 1) fail("$.formatVersion", "上游仅支持格式 1；未知格式未转换");
  if (route === "latest" ? root.appVersion !== OPENMAIC_17_VERSION : root.appVersion !== OPENMAIC_13_VERSION && root.appVersion !== "0.0.0")
    fail("$.appVersion", route === "latest" ? "本入口仅接受 1.7.1 声明" : "仅接受 1.3.0 或上游导出器的 0.0.0 回退声明");
  const scenes = list(root.scenes, "$.scenes", 64);
  if (!scenes.length) fail("$.scenes", "至少需要一个场景");
  const sceneRows = scenes.map((item, i) => {
    const path = `$.scenes[${i}]`, row = record(item, path);
    if (row.type !== "quiz" && row.type !== "slide") fail(`${path}.type`, "仅支持 quiz 和文本 slide；可单独保全原件");
    return row;
  });
  const quizzes = sceneRows.filter(row => row.type === "quiz");
  // Reuse the existing strict v1 validation for the manifest envelope, quiz fields,
  // aggregate question budget, empty media, action and multi-agent boundaries.
  const dummyQuiz = { type: "quiz", title: "validation", order: 0,
    content: { type: "quiz", questions: [{ id: "validation", type: "short_answer", question: "validation" }] } };
  const base = parseOpenMaicCourse(encoded({ ...root, scenes: quizzes.length ? quizzes : [dummyQuiz] }));
  const quizByOrder = new Map(base.scenes.map(scene => [scene.order, scene]));
  const converted = sceneRows.map((row, i) => {
    const path = `$.scenes[${i}]`;
    if (row.type === "quiz") {
      const result = quizByOrder.get(row.order as number);
      if (!result) fail(`${path}.order`, "无法核对题目场景");
      return { ...result, kind: "quiz" as const };
    }
    const content = record(row.content, `${path}.content`);
    for (const key of Object.keys(content)) if (!["type", "schemaVersion", "canvas"].includes(key))
      fail(`${path}.content.${key}`, "未知内容字段；可单独保全原件");
    if (content.type !== "slide") fail(`${path}.content.type`, "场景与内容类型不匹配");
    if (content.schemaVersion !== undefined && content.schemaVersion !== 1)
      fail(`${path}.content.schemaVersion`, "未知幻灯片版本；可单独保全原件");
    const checked = parseOpenMaicCourse(encoded({ ...root, scenes: [{ ...row, type: "quiz", content: dummyQuiz.content }] }));
    return { title: checked.scenes[0].title, order: checked.scenes[0].order, kind: "slide" as const,
      questions: [], slide: parseOpenMaicTextCanvas(content.canvas, `${path}.content.canvas`) };
  });
  if (new Set(converted.map(scene => scene.order)).size !== converted.length) fail("$.scenes.order", "场景顺序重复");
  return { title: base.title, scenes: converted, report: [
    "参考答案由外部课件提供，尚未核验；作答记录不代表掌握或复习成绩。",
    "文本幻灯片仅按画布位置呈现纯文本；字体、富文本格式、链接、转场及讲稿不执行，原始画布保存在原件和候选中。",
    "媒体、图形、互动、动画、讲解动作及非纯色背景尚未接入；遇到时可单独保全原件。",
    "课件所填 appVersion 是输入声明；适配器版本不证明课件来源或内容真实性。",
  ] };
}


/** The format-1 stock ZIP stores speech audio by archive path, independent of the portable sourceRef. */
export function parseOpenMaicNarrationArchive(bytes: Uint8Array) {
  const root = raw(bytes);
  const index = record(root.mediaIndex, "$.mediaIndex");
  const entries = Object.entries(index).filter(([path]) => path.startsWith("audio/"));
  if (!entries.length || entries.length > 64)
    fail("$.mediaIndex", "需要课包内的 audio/audio-N.wav 或 audio/audio-N.mp3 讲解原件");
  const audioMembers = new Map(entries.map(([memberPath, item]) => {
    const path = `$.mediaIndex[${JSON.stringify(memberPath)}]`;
    const extension = /^audio\/audio-[1-9]\d{0,3}\.(wav|mp3)$/.exec(memberPath)?.[1];
    if (!extension) fail(path, "讲解成员路径无效");
    const media = record(item, path);
    const mediaType = extension === "wav" ? "audio/wav" : "audio/mpeg";
    if (media.type !== "audio" || media.format !== extension || media.mimeType !== mediaType
      || Object.keys(media).some(key => !["type", "sourceRef", "format", "mimeType", "duration", "voice"].includes(key)))
      fail(path, "讲解语音需要与本地成员一致的 WAV 或 MP3 索引");
    text(media.sourceRef, path + ".sourceRef", 128);
    if (media.voice !== undefined) text(media.voice, path + ".voice", 256);
    return [memberPath, media.duration === undefined ? undefined : number(media.duration, path + ".duration", 0.001, 600)] as const;
  }));
  const narrations: { order: number; actionId: string; text: string; memberPath: string }[] = [];
  const scenes = list(root.scenes, "$.scenes", 64).map((item, index) => {
    const path = `$.scenes[${index}]`, scene = record(item, path);
    const actions = list(scene.actions ?? [], path + ".actions", 256).map((action, index) =>
      record(action, path + ".actions[" + index + "]"));
    const speechIds = new Set<string>();
    for (const [position, action] of actions.entries()) {
      if (action.type !== "speech") continue;
      const actionPath = `${path}.actions[${position}]`;
      if (scene.type !== "slide" || typeof action.audioRef !== "string" || !audioMembers.has(action.audioRef)
        || Object.keys(action).some(key => !["id", "type", "text", "audioRef"].includes(key)))
        fail(actionPath, "讲解动作需要绑定幻灯片内的本地语音原件");
      const actionId = text(action.id, actionPath + ".id", 128);
      if (speechIds.has(actionId)) fail(actionPath + ".id", "同页讲解动作编号重复");
      if (narrations.length === 64) fail(actionPath, "课包讲解片段超过 64 段");
      speechIds.add(actionId);
      narrations.push({ order: number(scene.order, path + ".order", 0, Number.MAX_SAFE_INTEGER),
        actionId, text: text(action.text, actionPath + ".text", 16000), memberPath: action.audioRef });
    }
    if (!speechIds.size) return scene;
    return { ...scene, actions: actions.filter(action => action.type !== "speech") };
  });
  const used = new Set(narrations.map(row => row.memberPath));
  if (used.size !== audioMembers.size) fail("$.scenes", "讲解原件未绑定到课堂动作");
  const visualIndex = Object.fromEntries(Object.entries(index).filter(([path]) => !audioMembers.has(path)));
  const result = parseMediaManifest({ ...root, mediaIndex: visualIndex, scenes });
  result.draft.report.push("匹配的本地讲解语音可手动播放。播放讲解不记录作答或掌握。");
  return { ...result, narrations, audioMembers };
}

/** One bounded local PNG in a stock OpenMAIC classroom archive manifest. */
export type OpenMaicPngArchive = {
  draft: CourseImportDraft;
  memberPath: string;
  declaredBytes: number;
  image: { id: string; index: number; left: number; top: number; width: number; height: number; rotate: number };
};

export function parseOpenMaicPngArchive(manifestBytes: Uint8Array): OpenMaicPngArchive {
  const root = raw(manifestBytes);
  const scenes = list(root.scenes, "$.scenes", 1);
  if (scenes.length !== 1) fail("$.scenes", "课包需要一张文字和 PNG 幻灯片");
  const scene = record(scenes[0], "$.scenes[0]");
  if (scene.type !== "slide") fail("$.scenes[0].type", "只呈现文字和 PNG 幻灯片");
  const content = record(scene.content, "$.scenes[0].content"), canvas = record(content.canvas, "$.scenes[0].content.canvas");
  const path = "$.scenes[0].content.canvas.elements";
  const elements = list(canvas.elements, path, 200).map((item, index) => record(item, `${path}[${index}]`));
  const index = elements.findIndex(element => element.type === "image");
  if (elements.length < 2 || index < 0 || elements.some((element, position) => position !== index && element.type !== "text"))
    fail(path, "需要一个 PNG 元素及至少一个文字元素");

  const imagePath = `${path}[${index}]`, row = elements[index];
  const allowed = ["id", "type", "src", "left", "top", "width", "height", "rotate", "fixedRatio"];
  if (Object.keys(row).some(key => !allowed.includes(key))) fail(imagePath, "图片包含暂未支持的样式或属性");
  if (row.fixedRatio !== undefined && typeof row.fixedRatio !== "boolean") fail(`${imagePath}.fixedRatio`, "需要布尔值");
  const id = text(row.id, `${imagePath}.id`, 128);
  if (elements.some((element, position) => position !== index && element.id === id)) fail(path, "元素 ID 重复");
  const sourceRef = text(row.src, `${imagePath}.src`, COURSE_IMPORT_MAX_BYTES);
  const image = { id, index, left: number(row.left, `${imagePath}.left`, -10000, 10000),
    top: number(row.top, `${imagePath}.top`, -10000, 10000),
    width: number(row.width, `${imagePath}.width`, 0.01, 10000),
    height: number(row.height, `${imagePath}.height`, 0.01, 10000),
    rotate: number(row.rotate, `${imagePath}.rotate`, -3600, 3600) };

  const media = Object.entries(record(root.mediaIndex, "$.mediaIndex"));
  // OpenMAIC 1.3.0 archive paths use media/asset-N.<extension>. The
  // portable sourceRef may look like a URL but is only an opaque match key.
  if (media.length !== 1 || !/^media\/asset-[1-9]\d{0,3}\.png$/.test(media[0][0]))
    fail("$.mediaIndex", "需要唯一的 media/asset-N.png 成员");
  const [memberPath, item] = media[0], metadata = record(item, "$.mediaIndex PNG");
  if (Object.keys(metadata).some(key => !["type", "sourceRef", "mimeType", "size", "prompt", "missing"].includes(key))
    || (metadata.type !== "generated" && metadata.type !== "image") || metadata.sourceRef !== sourceRef
    || metadata.mimeType !== "image/png" || (metadata.missing !== undefined && metadata.missing !== false)
    || (metadata.prompt !== undefined && typeof metadata.prompt !== "string"))
    fail("$.mediaIndex", "图片索引、来源引用或格式不一致");
  const declaredBytes = number(metadata.size, "$.mediaIndex PNG.size", 1, 8 * 1024 * 1024);
  if (!Number.isSafeInteger(declaredBytes)) fail("$.mediaIndex PNG.size", "需要整数字节数");

  const draft = parseTextManifest({ ...root, mediaIndex: {}, scenes: [
    { ...scene, content: { ...content, canvas: { ...canvas, elements: elements.filter((_, position) => position !== index) } } },
  ] });
  draft.report = [
    "文字与课包内绑定的 PNG 按原画布位置与顺序呈现。",
    "富文本格式、链接、动画和讲解动作不执行；课包原件和清单原件保留。",
  ];
  return { draft, memberPath, image, declaredBytes };
}

type ArchiveMediaMember = { memberPath: string; mimeType: "image/png" | "image/jpeg" | "video/mp4"; declaredBytes: number };
type ArchiveMediaPlacement = OpenMaicPngArchive["image"] & {
  type: "image" | "video"; memberPath: string; posterMemberPath?: string;
};
export type OpenMaicMediaArchive = {
  draft: CourseImportDraft;
  members: ArchiveMediaMember[];
  scenes: { order: number; placements: ArchiveMediaPlacement[]; videoActions: string[] }[];
};

/** Bounded static slides, local media and existing quiz scenes from a stock format-1 manifest. */
export function parseOpenMaicArchiveV2(manifestBytes: Uint8Array): OpenMaicMediaArchive {
  return parseMediaManifest(raw(manifestBytes));
}

function parseMediaManifest(root: Record<string, unknown>, posters = false): OpenMaicMediaArchive {
  const mediaByRef = new Map<string, ArchiveMediaMember>();
  for (const [memberPath, item] of Object.entries(record(root.mediaIndex, "$.mediaIndex"))) {
    const path = `$.mediaIndex[${JSON.stringify(memberPath)}]`;
    const match = /^media\/asset-[1-9]\d*\.(png|mp4|jpg)$/.exec(memberPath);
    if (!match || (match[1] === "jpg" && !posters)) fail(path, "课包成员路径或扩展名不受支持");
    const mimeType = match[1] === "png" ? "image/png" : match[1] === "jpg" ? "image/jpeg" : "video/mp4";
    const metadata = record(item, path);
    const sourceRef = text(metadata.sourceRef, `${path}.sourceRef`, COURSE_IMPORT_MAX_BYTES);
    if (Object.keys(metadata).some(key => !["type", "sourceRef", "mimeType", "size", "prompt", "missing"].includes(key))
      || (metadata.type !== "generated" && metadata.type !== "image") || metadata.mimeType !== mimeType
      || (metadata.missing !== undefined && metadata.missing !== false)
      || (metadata.prompt !== undefined && typeof metadata.prompt !== "string") || mediaByRef.has(sourceRef))
      fail(path, "课包媒体类型或来源引用不明确");
    const declaredBytes = number(metadata.size, `${path}.size`, 1, 8 * 1024 * 1024);
    if (!Number.isSafeInteger(declaredBytes)) fail(`${path}.size`, "需要整数字节数");
    mediaByRef.set(sourceRef, { memberPath, mimeType, declaredBytes });
  }

  const used = new Set<string>();
  const projected = list(root.scenes, "$.scenes", 64).map((item, sceneIndex) => {
    const path = `$.scenes[${sceneIndex}]`, row = record(item, path);
    const placements: ArchiveMediaPlacement[] = [], videoActions: string[] = [];
    if (row.type !== "slide") return { row, placements, videoActions };
    const content = record(row.content, `${path}.content`), canvas = record(content.canvas, `${path}.content.canvas`);
    const elementPath = `${path}.content.canvas.elements`;
    const ids = new Set<string>(), videos = new Set<string>();
    const elements = list(canvas.elements, elementPath, 200).filter((item, index) => {
      const element = `${elementPath}[${index}]`, value = record(item, element);
      const id = text(value.id, `${element}.id`, 128), type = value.type;
      if (ids.has(id)) fail(element, "元素 ID 重复");
      ids.add(id);
      if (type !== "image" && type !== "video") return true;
      const common = ["id", "type", "src", "left", "top", "width", "height", "rotate"];
      const allowed = type === "image" ? [...common, "fixedRatio"] : [...common, "mediaRef", "autoplay", "ext"];
      if (posters && type === "video") allowed.push("poster");
      if (Object.keys(value).some(key => !allowed.includes(key))) fail(element, "媒体元素包含暂未支持的样式或属性");
      if (type === "image" && value.fixedRatio !== undefined && typeof value.fixedRatio !== "boolean")
        fail(`${element}.fixedRatio`, "需要布尔值");
      if (type === "video" && (typeof value.autoplay !== "boolean" || (value.ext !== undefined && value.ext !== "mp4")))
        fail(element, "视频需要明确的播放设置及 MP4 格式");
      const sourceRef = text(value.mediaRef ?? value.src, `${element}.src`, COURSE_IMPORT_MAX_BYTES);
      // Donor references are opaque local-index keys. The view receives only verified member paths and geometry.
      if ((value.src !== undefined && value.src !== sourceRef) || (value.mediaRef !== undefined && value.mediaRef !== sourceRef))
        fail(element, "视频有不一致的来源引用");
      const media = mediaByRef.get(sourceRef);
      if (!media || media.mimeType !== (type === "image" ? "image/png" : "video/mp4"))
        fail(element, "媒体元素缺少匹配的课包成员");
      used.add(sourceRef);
      let posterMemberPath: string | undefined;
      if (posters && type === "video" && value.poster !== undefined) {
        const posterRef = text(value.poster, element + ".poster", COURSE_IMPORT_MAX_BYTES);
        const poster = mediaByRef.get(posterRef);
        if (!poster || poster.mimeType !== "image/jpeg") fail(element + ".poster", "缺少匹配的 JPEG 海报成员");
        used.add(posterRef);
        posterMemberPath = poster.memberPath;
      }
      placements.push({ id, type, index, memberPath: media.memberPath,
        ...(posterMemberPath ? { posterMemberPath } : {}),
        left: number(value.left, `${element}.left`, -10000, 10000), top: number(value.top, `${element}.top`, -10000, 10000),
        width: number(value.width, `${element}.width`, 0.01, 10000), height: number(value.height, `${element}.height`, 0.01, 10000),
        rotate: number(value.rotate, `${element}.rotate`, -3600, 3600) });
      if (type === "video") videos.add(id);
      return false;
    });
    const actionIds = new Set<string>();
    for (const [index, item] of list(row.actions === undefined ? [] : row.actions, `${path}.actions`, 256).entries()) {
      const actionPath = `${path}.actions[${index}]`, action = record(item, actionPath);
      const id = text(action.id, `${actionPath}.id`, 128);
      if (Object.keys(action).length !== 3 || action.type !== "play_video" || typeof action.elementId !== "string"
        || !videos.has(action.elementId) || actionIds.has(id)) fail(actionPath, "只支持指向本场景 MP4 的具名播放动作");
      actionIds.add(id);
      videoActions.push(action.elementId);
    }
    return { row: { ...row, actions: [], content: { ...content, canvas: { ...canvas, elements } } }, placements, videoActions };
  });
  if (used.size !== mediaByRef.size) fail("$.mediaIndex", "课包含没有对应场景元素的媒体成员");
  const draft = parseTextManifest({ ...root, mediaIndex: {}, scenes: projected.map(value => value.row) });
  draft.report = [
    "文字与课包内绑定的媒体按原画布位置与顺序呈现，视频可手动播放。",
    "可核对原始课包、清单和媒体成员，课件参考答案仍待复核。",
  ];
  return { draft, members: [...mediaByRef.values()], scenes: projected.map(({ placements, videoActions }, index) =>
    ({ order: draft.scenes[index].order, placements, videoActions })) };
}

const STOCK_SLIDER_HTML_SHA256 = "ea1caf198bab5cf3aeed7432a8b72d00209a5f2b3ea016bbb84de4ea20826767";

export function hasOpenMaicInteractiveScene(manifestBytes: Uint8Array): boolean {
  return list(raw(manifestBytes).scenes, "$.scenes", 64).some((row, index) => record(row, "$.scenes[" + index + "]").type === "interactive");
}

export type OpenMaicSliderArchive = OpenMaicMediaArchive & {
  sliders: { order: number; htmlSha256: string; min: 0; max: 10; initial: 1 }[];
};

/** Project the verified slider as native controls. Its HTML stays in the original archive. */
export async function parseOpenMaicSliderArchive(manifestBytes: Uint8Array): Promise<OpenMaicSliderArchive> {
  const root = raw(manifestBytes);
  const scenes = await Promise.all(list(root.scenes, "$.scenes", 64).map(async (item, index) => {
    const path = "$.scenes[" + index + "]", row = record(item, path);
    if (row.type !== "interactive") return { row };
    const content = record(row.content, path + ".content");
    if (Object.keys(content).length !== 3 || content.type !== "interactive" || content.url !== "" || typeof content.html !== "string")
      fail(path + ".content", "交互内容与支持的原版滑块实验格式不符");
    const html = new TextEncoder().encode(content.html);
    if (html.length !== 1251 || await sha256(html) !== STOCK_SLIDER_HTML_SHA256)
      fail(path + ".content.html", "此交互场景只可保全原件");
    // Check the same manifest metadata, ordered scene envelope, and empty action and
    // whiteboard fields through the ordinary parser. The validation item is never stored.
    return { htmlSha256: STOCK_SLIDER_HTML_SHA256, row: { ...row, type: "slide",
      content: { type: "slide", canvas: { id: "validation", viewportSize: 1000, viewportRatio: 1,
        theme: { backgroundColor: "#fff", fontColor: "#000", fontName: "sans-serif", themeColors: [] }, elements: [] } } } };
  }));
  if (!scenes.some(scene => scene.htmlSha256)) fail("$.scenes", "未找到支持的原版滑块实验");
  const result = parseMediaManifest({ ...root, scenes: scenes.map(scene => scene.row) });
  const sliders: OpenMaicSliderArchive["sliders"] = [];
  result.draft.scenes = result.draft.scenes.map((scene, index) => {
    const htmlSha256 = scenes[index].htmlSha256;
    if (!htmlSha256) return scene;
    sliders.push({ order: scene.order, htmlSha256, min: 0, max: 10, initial: 1 });
    return { title: scene.title, order: scene.order, kind: "interactive", questions: [] };
  });
  result.draft.report.push("已核对的原版滑块实验可用本地控件操作并保存进度。");
  return { ...result, sliders };
}

export type OpenMaicPosterArchive = OpenMaicMediaArchive & {
  posterSiblings: { videoMemberPath: string; memberPath: string }[];
};

/** A stock generated-video poster is either indexed explicitly or kept beside the MP4. */
export function parseOpenMaicPosterArchive(manifestBytes: Uint8Array): OpenMaicPosterArchive {
  const root = raw(manifestBytes), stage = record(root.stage, "$.stage");
  if (stage.videoManifest !== undefined) {
    const recipes = Object.entries(record(stage.videoManifest, "$.stage.videoManifest"));
    for (const [ref, item] of recipes) {
      const path = "$.stage.videoManifest[" + JSON.stringify(ref) + "]", recipe = record(item, path);
      text(ref, path, COURSE_IMPORT_MAX_BYTES);
      if (recipe.type !== "video" || Object.keys(recipe).some(key => !["type", "prompt", "aspectRatio"].includes(key)))
        fail(path, "生成视频的原始配方格式不符");
      text(recipe.prompt, path + ".prompt", COURSE_IMPORT_MAX_BYTES);
      if (recipe.aspectRatio !== undefined) text(recipe.aspectRatio, path + ".aspectRatio", COURSE_IMPORT_MAX_BYTES);
    }
  }
  // A completed generation can replace the original recipe key with a new opaque
  // media reference. Keep the unused recipe in the untouched manifest only.
  const parsed = parseMediaManifest({ ...root, stage: { ...stage, videoManifest: {} } }, true);
  const posterSiblings = parsed.members.filter(member => member.mimeType === "video/mp4")
    .map(({ memberPath }) => ({ videoMemberPath: memberPath, memberPath: memberPath.replace(/\.mp4$/, ".poster.jpg") }));
  if (!posterSiblings.length) fail("$.mediaIndex", "课包需要可核对的 MP4 原件");
  return { ...parsed, posterSiblings };
}

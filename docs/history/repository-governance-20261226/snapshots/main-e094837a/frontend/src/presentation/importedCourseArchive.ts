import { ApiError } from "../api/client";
import { coreCommand } from "../api/core";
import type { JobExecutionStatusDto, OriginalDto, SourceMemberDto, SourceMembersDto } from "../api/generated/core-contract";
import { COURSE_IMPORT_MAX_BYTES } from "../adapters/openmaicCourse";
import { hasOpenMaicInteractiveScene, parseOpenMaicArchiveV2, parseOpenMaicPngArchive,
  parseOpenMaicPosterArchive, parseOpenMaicSliderArchive, parseOpenMaicNarrationArchive } from "../adapters/openmaicCourseV2";
import { object, sha256, verifiedOriginal } from "./exchangeProof";
import { fixedWavDuration, measuredMp3Duration } from "./fixedSlideMedia";
import { confirmedImport } from "./importReceipt";
import { terminalJobState } from "./folderIngestExecution";
import { pinnedSuccess, verifiedJobOutput } from "./jobContentExecution";

export const OPENMAIC_ARCHIVE_ADAPTER = "openmaic-1.3.0-archive/v1" as const;
export const OPENMAIC_MEDIA_ARCHIVE_ADAPTER = "openmaic-1.3.0-archive/v2" as const;
export const OPENMAIC_SLIDER_ARCHIVE_ADAPTER = "openmaic-1.3.0-archive/v3" as const;
export const OPENMAIC_POSTER_ARCHIVE_ADAPTER = "openmaic-1.3.0-archive/v4" as const;
export const OPENMAIC_NARRATION_ARCHIVE_ADAPTER = "openmaic-1.3.0-archive/v5" as const;
export const OPENMAIC_MULTI_NARRATION_ARCHIVE_ADAPTER = "openmaic-1.3.0-archive/v6" as const;
export type OpenMaicArchiveAdapter = typeof OPENMAIC_ARCHIVE_ADAPTER | typeof OPENMAIC_MEDIA_ARCHIVE_ADAPTER
  | typeof OPENMAIC_SLIDER_ARCHIVE_ADAPTER | typeof OPENMAIC_POSTER_ARCHIVE_ADAPTER | typeof OPENMAIC_NARRATION_ARCHIVE_ADAPTER
  | typeof OPENMAIC_MULTI_NARRATION_ARCHIVE_ADAPTER;
export const COURSE_ARCHIVE_MAX_BYTES = 8 * 1024 * 1024;
const PROGRAM_DEADLINE_MS = 30_000;

export type CourseArchiveOriginal = { file_name: string; source_id: string; sha256: string; byte_length: number };
export type CourseArchivePick = { bytes: Uint8Array; fileName: string; sha256: string };
type MemberProof = Pick<SourceMemberDto, "source_id" | "sha256" | "member">;

export function isOpenMaicArchive(fileName: string) {
  return fileName.toLowerCase().endsWith(".maic.zip");
}

function archiveMember(list: SourceMembersDto, container: string, member: string): MemberProof {
  const rows = list.members.filter(item => item.member === member);
  const row = rows[0];
  if (list.container_source_id !== container || rows.length !== 1 || row.origin_ref !== container + "#" + member)
    throw new Error("课包成员与原包不符。");
  return { source_id: row.source_id, sha256: row.sha256, member };
}

async function checkedOriginal(expected: Pick<CourseArchiveOriginal, "source_id" | "sha256">,
  type: string, maximum: number): Promise<Uint8Array> {
  const dto = await coreCommand<OriginalDto>("source_original", { source_id: expected.source_id });
  if (dto.media_type !== type || dto.content_base64.length > Math.ceil(maximum / 3) * 4)
    throw new Error("课包原件的媒体类型或长度不符。");
  const bytes = await verifiedOriginal(expected, dto);
  if (!bytes.length || bytes.length > maximum) throw new Error("课包原件长度不符。");
  return bytes;
}

function jobIdFor(original: CourseArchiveOriginal) {
  return "openmaic_archive_" + original.source_id + "_" + original.sha256.slice(0, 16);
}

async function archiveJob(original: CourseArchiveOriginal, execute: boolean): Promise<string> {
  const job_id = jobIdFor(original);
  async function status() {
    const value = await coreCommand<JobExecutionStatusDto>("job_execution_status", { job_id });
    if (value.job_id !== job_id || value.input_ref !== original.source_id) throw new Error("课包处理身份无法核对。");
    return value;
  }
  let current: JobExecutionStatusDto;
  try {
    current = await status();
  } catch (error) {
    if (!execute || !(error instanceof ApiError) || error.status !== 404) throw error;
    await coreCommand("job_enqueue", { body: { job_id, kind: "archive", input_ref: original.source_id } });
    current = await status();
  }
  if (execute && current.state === "queued" && !current.request_id) {
    await coreCommand("job_execute", { job_id, request_id: job_id, body: { deadline_ms: PROGRAM_DEADLINE_MS } });
  }
  if (execute) {
    const deadline = Date.now() + PROGRAM_DEADLINE_MS + 3_000;
    while (!terminalJobState(current.state) && Date.now() < deadline) {
      await new Promise<void>(resolve => setTimeout(resolve, 250));
      current = await status();
    }
  }
  pinnedSuccess(current, job_id, original.source_id);
  return job_id;
}

export async function prepareCourseArchive(bytes: Uint8Array, fileName: string): Promise<CourseArchivePick> {
  if (!isOpenMaicArchive(fileName) || fileName.length > 240 || /[\u0000-\u001f/\\]/.test(fileName))
    throw new Error("请选择 OpenMAIC 导出的 .maic.zip 课包。");
  if (bytes.length > COURSE_ARCHIVE_MAX_BYTES || bytes.length < 4
    || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 3 || bytes[3] !== 4)
    throw new Error("课包需要有效 ZIP 文件，最多 8 MiB。");
  const original = bytes.slice();
  return { bytes: original, fileName, sha256: await sha256(original) };
}

function base64(bytes: Uint8Array) {
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 4096) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 4096)));
  return btoa(chunks.join(""));
}

export async function preserveCourseSource(pick: CourseArchivePick): Promise<CourseArchiveOriginal> {
  if (await sha256(pick.bytes) !== pick.sha256) throw new Error("所选课程原件字节已变化，请重新选择。");
  const receipt = confirmedImport(await coreCommand("source_import", {
    body: { name: pick.fileName, content_base64: base64(pick.bytes) },
  }), pick.sha256);
  return { file_name: pick.fileName, source_id: receipt.source_id, sha256: receipt.sha256, byte_length: pick.bytes.length };
}

async function readArchiveInputs(original: CourseArchiveOriginal, execute: boolean) {
  const zip = await checkedOriginal(original, "application/zip", COURSE_ARCHIVE_MAX_BYTES);
  if (zip.length !== original.byte_length) throw new Error("课包字节长度与所选原件不符。");
  const jobId = await archiveJob(original, execute);
  const [info, loss] = await Promise.all([
    coreCommand<SourceMembersDto>("source_members", { source_id: original.source_id }),
    coreCommand("job_output", { job_id: jobId, kind: "loss_report" }).then(value => verifiedJobOutput(value, "loss_report")),
  ]);
  const manifest = archiveMember(info, original.source_id, "manifest.json");
  const manifestBytes = await checkedOriginal(manifest, "application/json", COURSE_IMPORT_MAX_BYTES);
  const structure = object(object(object(JSON.parse(loss.content)).params).structure);
  return { jobId, info, manifest, manifestBytes, structure };
}

function verifyInventory(info: SourceMembersDto, structure: Record<string, unknown>, members: string[], folders = ["media/"]) {
  const expected = new Set([...members, ...folders]);
  if (info.members.length !== members.length || expected.size !== members.length + folders.length)
    throw new Error("课包成员清单无法核对。");
  if (structure.members_capped !== false || !Array.isArray(structure.members)
    || structure.members.some(row => !expected.delete(String(object(row).name)))
    || members.some(member => expected.has(member)))
    throw new Error("课包归档清单含未支持、重复或缺失的成员。原包仍已保全。");
}

export async function readCourseArchive(original: CourseArchiveOriginal, execute: boolean) {
  const { jobId, info, manifest, manifestBytes, structure } = await readArchiveInputs(original, execute);
  const parsed = parseOpenMaicPngArchive(manifestBytes);
  const media = archiveMember(info, original.source_id, parsed.memberPath);
  verifyInventory(info, structure, [manifest.member, media.member]);
  const png = await checkedOriginal(media, "image/png", parsed.declaredBytes);
  if (png.length !== parsed.declaredBytes) throw new Error("课包图片与清单长度不符。");
  return { draft: parsed.draft, jobId, manifest, media, image: parsed.image };
}

async function verifyVisualMembers(info: SourceMembersDto, sourceId: string,
  members: ReturnType<typeof parseOpenMaicArchiveV2>["members"]) {
  const media: MemberProof[] = [];
  for (const { memberPath, mimeType, declaredBytes } of members) {
    const source = archiveMember(info, sourceId, memberPath);
    const bytes = await checkedOriginal(source, mimeType, declaredBytes);
    if (bytes.length !== declaredBytes) throw new Error("课包素材与清单长度不符。");
    media.push(source);
  }
  return media;
}

export async function readCourseMediaArchive(original: CourseArchiveOriginal, execute: boolean,
  adapter?: Exclude<OpenMaicArchiveAdapter, typeof OPENMAIC_ARCHIVE_ADAPTER>) {
  const { jobId, info, manifest, manifestBytes, structure } = await readArchiveInputs(original, execute);
  if (adapter === OPENMAIC_NARRATION_ARCHIVE_ADAPTER || adapter === OPENMAIC_MULTI_NARRATION_ARCHIVE_ADAPTER
    || (adapter === undefined && info.members.some(item => item.member.startsWith("audio/")))) {
    const { draft, members, scenes, narrations, audioMembers } = parseOpenMaicNarrationArchive(manifestBytes);
    const multiple = narrations.length > 1;
    if ((adapter === OPENMAIC_NARRATION_ARCHIVE_ADAPTER && multiple)
      || (adapter === OPENMAIC_MULTI_NARRATION_ARCHIVE_ADAPTER && !multiple))
      throw new Error("课包讲解数量与固定适配器不符。");
    verifyInventory(info, structure, [manifest.member, ...audioMembers.keys(), ...members.map(member => member.memberPath)], ["audio/", "media/"]);
    const media = await verifyVisualMembers(info, original.source_id, members);
    const checkedAudio = new Map<string, {audio: MemberProof; durationSeconds: number}>();
    for (const [path, declaredDuration] of audioMembers) {
      const audio = archiveMember(info, original.source_id, path);
      const mp3 = path.endsWith(".mp3");
      const bytes = await checkedOriginal(audio, mp3 ? "audio/mpeg" : "audio/wav", COURSE_ARCHIVE_MAX_BYTES);
      const measured = mp3 ? await measuredMp3Duration(bytes) : fixedWavDuration(bytes);
      const durationSeconds = mp3 ? (declaredDuration ?? Math.round(measured * 1_000) / 1_000) : measured;
      if (declaredDuration !== undefined && Math.abs(declaredDuration - measured) > 0.05)
        throw new Error("讲解语音长度与清单不符。");
      checkedAudio.set(path, {audio, durationSeconds});
    }
    const bound = narrations.map(row => {
      const audio = checkedAudio.get(row.memberPath);
      if (!audio) throw new Error("课包的固定讲解来源缺失。");
      return {...row, ...audio};
    });
    if (multiple) return { kind: "multi-narration" as const, draft, jobId, manifest, media, scenes, narrations: bound };
    const [{audio, ...narration}] = bound;
    return { kind: "narration" as const, draft, jobId, manifest, media, scenes, audio, narration };
  }
  const interactive = adapter === OPENMAIC_SLIDER_ARCHIVE_ADAPTER
    || (adapter === undefined && hasOpenMaicInteractiveScene(manifestBytes));
  const sliderArchive = interactive ? await parseOpenMaicSliderArchive(manifestBytes) : undefined;
  const withPoster = adapter === OPENMAIC_POSTER_ARCHIVE_ADAPTER
    || (adapter === undefined && !interactive && info.members.some(row => /^media\/asset-[1-9]\d*(?:\.poster)?\.jpg$/.test(row.member)));
  const posterArchive = withPoster ? parseOpenMaicPosterArchive(manifestBytes) : undefined;
  const { draft, members, scenes } = sliderArchive ?? posterArchive ?? parseOpenMaicArchiveV2(manifestBytes);
  const archivedPaths = new Set(info.members.map(row => row.member));
  const siblings = new Map(posterArchive?.posterSiblings
    .filter(({ memberPath }) => archivedPaths.has(memberPath))
    .map(({ videoMemberPath, memberPath }) => [videoMemberPath, memberPath]));
  verifyInventory(info, structure, [manifest.member, ...members.map(member => member.memberPath), ...siblings.values()]);
  const media = await verifyVisualMembers(info, original.source_id, members);
  for (const memberPath of siblings.values()) {
    const source = archiveMember(info, original.source_id, memberPath);
    await checkedOriginal(source, "image/jpeg", COURSE_ARCHIVE_MAX_BYTES);
    media.push(source);
  }
  const verifiedScenes = posterArchive ? scenes.map(scene => ({ ...scene,
    placements: scene.placements.map(placement => {
      const posterMemberPath = placement.posterMemberPath ?? (placement.type === "video" ? siblings.get(placement.memberPath) : undefined);
      return posterMemberPath ? { ...placement, posterMemberPath } : placement;
    }),
  })) : scenes;
  if (posterArchive && !verifiedScenes.some(scene => scene.placements.some(placement => placement.posterMemberPath)))
    throw new Error("课包缺少可核对的本地视频海报。");
  return { kind: "media" as const, draft, jobId, manifest, media, scenes: verifiedScenes, withPoster, sliders: sliderArchive?.sliders };
}

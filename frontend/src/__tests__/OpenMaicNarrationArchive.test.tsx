import { OPENMAIC_NARRATION_ARCHIVE_ADAPTER, readCourseMediaArchive } from "../presentation/importedCourseArchive";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { parseOpenMaicNarrationArchive } from "../adapters/openmaicCourseV2";
import { ApiError } from "../api/client";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { prepareCourseArchive } from "../presentation/importedCourseArchive";
import { ImportedCoursePosition, saveCourseArchive, reopenCourseImport } from "../presentation/importedCourseStorage";
import { ImportedCoursePanel } from "../components/ImportedCoursePanel";
import { FixedNarrationPlayer } from "../components/FixedSlideMedia";
import { sha256 } from "../presentation/exchangeProof";
import { fixedWavDuration, readFixedNarration } from "../presentation/fixedSlideMedia";
import { openMaic13Fixture } from "../test/fixtures/openmaicV2";

const bridge = vi.hoisted(() => ({ call: vi.fn() }));
const working = vi.hoisted(() => ({ enabled: false, server: { workspace_id: "workspace_1", restore_epoch: "initial", recovery_requires_confirmation: false } }));
vi.mock("../api/core", () => ({
  coreCommand: bridge.call,
  async readInitialScenePosition(document_id: string) {
    try { return await bridge.call("document_get", { document_id }); }
    catch (error) {
      if (error instanceof ApiError && error.status === 404 && error.message === "missing") return null;
      throw error;
    }
  },
}));
vi.mock("../presentation/useCoreWorkingState", () => ({
  useOptionalCoreWorkingState: () => working.enabled ? { status: "ready", server: working.server } : null,
}));

const path = "audio/audio-1.wav";
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
function model() {
  const root = openMaic13Fixture();
  return { ...root, scenes: [root.scenes[0], { ...root.scenes[0], order: 2,
    actions: [{ id: "speech-1", type: "speech", text: "fixed narration", audioRef: path }] }],
  mediaIndex: { [path]: { type: "audio", sourceRef: "stored_audio", format: "wav",
    mimeType: "audio/wav", duration: 1, voice: "real-voice-label" } } };
}

function wav() {
  const bytes = new Uint8Array(44 + 16_000), view = new DataView(bytes.buffer);
  view.setUint32(0, 0x52494646); view.setUint32(4, bytes.length - 8, true);
  view.setUint32(8, 0x57415645); view.setUint32(12, 0x666d7420); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, 8000, true);
  view.setUint32(28, 16000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  view.setUint32(36, 0x64617461); view.setUint32(40, 16000, true);
  return bytes;
}

afterEach(() => {
  bridge.call.mockReset();
  working.enabled = false;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("maps one stock narration action to exact path, scene order and text", () => {
  const raw = encode(model()), parsed = parseOpenMaicNarrationArchive(raw);
  expect(parsed.draft.scenes.map(scene => scene.order)).toEqual([model().scenes[0].order, 2]);
  expect(parsed.narrations).toEqual([{ order: 2, actionId: "speech-1", memberPath: path, text: "fixed narration" }]);
  expect(parsed.audioMembers.get(path)).toBe(1);
  expect(raw).toEqual(encode(model()));
});

it("admits stock MP3 paths only with matching MPEG format and a fixed local source", async () => {
  const mp3 = "audio/audio-1.mp3";
  const root = model(), [intro, speech] = root.scenes;
  const index = { ...root.mediaIndex[path], format: "mp3", mimeType: "audio/mpeg" };
  const manifest = { ...root, scenes: [intro, { ...speech, actions: [{ ...speech.actions![0], audioRef: mp3 }] }],
    mediaIndex: { [mp3]: index } };
  expect(parseOpenMaicNarrationArchive(encode(manifest)).audioMembers.get(mp3)).toBe(1);
  expect(() => parseOpenMaicNarrationArchive(encode({ ...manifest, mediaIndex: { [mp3]: { ...index, mimeType: "audio/wav" } } }))).toThrow();
  const bytes = new Uint8Array(32).fill(7);
  const source = { source_id: "mp3-original", sha256: await sha256(bytes) };
  bridge.call.mockResolvedValue({ ...source, name: "narration.mp3", media_type: "audio/mpeg",
    content_base64: btoa(String.fromCharCode(...bytes)) });
  const signal = new AbortController().signal;
  expect((await readFixedNarration(source, signal, "audio/mpeg")).type).toBe("audio/mpeg");
  await expect(readFixedNarration(source, signal, "audio/wav")).rejects.toThrow();
});

it("rejects missing, nonunique or external narration bindings", () => {
  const root = model(), [intro, speech] = root.scenes, actions = speech.actions!;
  expect(() => parseOpenMaicNarrationArchive(encode({ ...root, scenes: [intro, { ...speech,
    actions: [{ ...actions[0], audioRef: "../unsafe.wav" }] }] }))).toThrow();
  expect(() => parseOpenMaicNarrationArchive(encode({ ...root, scenes: [intro, { ...speech,
    actions: [{ ...actions[0], audioUrl: "https://example.invalid/audio.wav" }] }] }))).toThrow();
  expect(() => parseOpenMaicNarrationArchive(encode({ ...root, scenes: [intro, {...speech, actions: [...actions, ...actions]}] }))).toThrow();
  expect(() => parseOpenMaicNarrationArchive(encode({ ...root, scenes: [intro] }))).toThrow();
});

it("validates PCM headers and byte size before admitting a Blob", async () => {
  const bytes = wav();
  expect(fixedWavDuration(bytes)).toBe(1);
  expect(() => fixedWavDuration(bytes.slice(0, -2))).toThrow();
  const stereo = bytes.slice(); stereo[22] = 2;
  expect(() => fixedWavDuration(stereo)).toThrow();
  const source = { source_id: "wav-original", sha256: await sha256(bytes) };
  const dto = { ...source, name: "narration.wav", media_type: "audio/wav", content_base64: btoa(String.fromCharCode(...bytes)) };
  bridge.call.mockResolvedValueOnce(dto).mockResolvedValueOnce({ ...dto, sha256: "0".repeat(64) });
  expect((await readFixedNarration(source, new AbortController().signal)).size).toBe(bytes.length);
  await expect(readFixedNarration(source, new AbortController().signal)).rejects.toThrow();
});

it("uses native audio controls without autoplay and keeps the transcript on a failed decode", async () => {
  const bytes = wav(), source = { source_id: "wav-original", sha256: await sha256(bytes) };
  bridge.call.mockResolvedValue({ ...source, name: "narration.wav", media_type: "audio/wav", content_base64: btoa(String.fromCharCode(...bytes)) });
  const revokeObjectURL = vi.fn();
  vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: () => "blob:fixed-wav", revokeObjectURL }));
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  render(<FixedNarrationPlayer source={source} text="fixed narration" />);
  const audio = await screen.findByLabelText<HTMLAudioElement>("课件中的本地讲解语音");
  expect(audio).toHaveAttribute("src", "blob:fixed-wav");
  expect(audio.controls && audio.paused).toBe(true);
  expect(play).not.toHaveBeenCalled();
  Object.defineProperty(audio, "ended", { value: true });
  fireEvent.ended(audio);
  expect(screen.getByRole("status")).toHaveTextContent("本地讲解语音已播放完毕。");
  fireEvent.error(audio);
  expect(await screen.findByRole("status")).toHaveTextContent("本地讲解语音不可用");
  expect(screen.getByText("fixed narration")).toBeVisible();
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:fixed-wav");
});

function illustratedModel() {
  const original = model(), [intro, narration] = original.scenes;
  const content = narration.content;
  if (!("canvas" in content) || !content.canvas) throw new Error("expected a slide");
  return { ...original, mediaIndex: { ...original.mediaIndex,
    "media/asset-1.png": { type: "generated", sourceRef: "fixed_png", mimeType: "image/png", size: 77 } },
    scenes: [intro, { ...narration, content: { ...content, canvas: { ...content.canvas,
      elements: [...content.canvas.elements,
        { id: "fixed_image", type: "image", left: 12, top: 12, width: 150, height: 150, rotate: 0, src: "fixed_png" }] } } }] };
}

it("keeps the existing illustrated slide and binds narration to the same slide", () => {
  const parsed = parseOpenMaicNarrationArchive(encode(illustratedModel()));
  expect(parsed.members.map(member => member.memberPath)).toEqual(["media/asset-1.png"]);
  expect(parsed.scenes[1].placements[0]).toMatchObject({ type: "image", memberPath: "media/asset-1.png" });
  expect(parsed.narrations[0].memberPath).toBe(path);
});

it("reads the two fixed archive members and rejects an extra child during cold lookup", async () => {
  const zip = new Uint8Array([80,75,3,4]), manifest = encode(illustratedModel());
  const files = await Promise.all([
    ["src_zip", "Mixed.maic.zip", "application/zip", zip],
    ["src_manifest", "manifest.json", "application/json", manifest],
    ["src_png", "media/asset-1.png", "image/png", new Uint8Array(77)],
    ["src_audio", path, "audio/wav", wav()],
  ].map(async ([source_id, name, media_type, data]) => {
    const bytes = data as Uint8Array;
    return { source_id, name, media_type, sha256: await sha256(bytes),
      content_base64: btoa(String.fromCharCode(...bytes)) };
  }));
  const members = files.slice(1).map(({ source_id, name, sha256 }) =>
    ({ source_id, member: name, sha256, origin_ref: "src_zip#" + name }));
  const loss = JSON.stringify({ params: { structure: { members_capped: false,
    members: ["manifest.json", "audio/", path, "media/", "media/asset-1.png"].map(name => ({ name })) } } });
  const actualLossSha = await sha256(new TextEncoder().encode(loss));
  bridge.call.mockImplementation(async (operation, params) => {
    if (operation === "source_original") return files.find(file => file.source_id === params.source_id);
    if (operation === "source_members") return { container_source_id: "src_zip", members };
    if (operation === "job_output") return { content: loss, metadata: { kind: "loss_report", sha256: actualLossSha, byte_length: loss.length } };
    if (operation === "job_execution_status") return { job_id: params.job_id, input_ref: "src_zip", state: "succeeded", attempt: 1, request_id: "archive-request" };
    throw new Error("unexpected operation: " + operation);
  });
  const original = { source_id: "src_zip", file_name: "Mixed.maic.zip", sha256: files[0].sha256, byte_length: zip.length };
  const saved = await readCourseMediaArchive(original, false, OPENMAIC_NARRATION_ARCHIVE_ADAPTER);
  expect(saved).toMatchObject({ kind: "narration", audio: { source_id: "src_audio" },
    media: [{ source_id: "src_png" }], narration: { order: 2, durationSeconds: 1 } });
  members.push({ source_id: "src_other", member: "other", sha256: files[1].sha256, origin_ref: "src_zip#other" });
  await expect(readCourseMediaArchive(original, false, OPENMAIC_NARRATION_ARCHIVE_ADAPTER)).rejects.toThrow("清单");
});


it.each(["different scenes", "same scene"])("saves and cold-reopens %s narrations and mounts only the active verified audio", async placement => {
  const second = "audio/audio-2.wav", root = illustratedModel(), [intro, later] = root.scenes;
  const firstText = "first page narration", nextText = "second page narration";
  const firstSpeech = { id: "speech-1", type: "speech", text: firstText, audioRef: path };
  const secondSpeech = { id: "speech-2", type: "speech", text: nextText, audioRef: second };
  const sameScene = placement === "same scene";
  const manifest = encode({ ...root,
    mediaIndex: { ...root.mediaIndex, [second]: { ...root.mediaIndex[path], sourceRef: "second_audio" } },
    scenes: [
      { ...intro, actions: sameScene ? [] : [firstSpeech] },
      { ...later, actions: sameScene ? [firstSpeech, secondSpeech] : [secondSpeech] },
    ] });
  const zip = new Uint8Array([80,75,3,4]), alternateWav = wav();
  alternateWav[44] = 1;
  const files = await Promise.all([
    ["src_zip", "Mixed.maic.zip", "application/zip", zip],
    ["src_manifest", "manifest.json", "application/json", manifest],
    ["src_png", "media/asset-1.png", "image/png", new Uint8Array(77)],
    ["src_audio", path, "audio/wav", wav()],
    ["src_audio2", second, "audio/wav", alternateWav],
  ].map(async ([source_id, name, media_type, data]) => {
    const bytes = data as Uint8Array;
    return { source_id, name, media_type, sha256: await sha256(bytes),
      content_base64: btoa(String.fromCharCode(...bytes)) };
  }));
  const rows = files.slice(1).map(({ source_id, name, sha256 }) =>
    ({ source_id, member: name, sha256, origin_ref: "src_zip#" + name }));
  const loss = JSON.stringify({ params: { structure: { members_capped: false,
    members: ["manifest.json", "audio/", path, second, "media/", "media/asset-1.png"].map(name => ({ name })) } } });
  const lossSha = await sha256(new TextEncoder().encode(loss));
  let document: Record<string, unknown> | undefined;
  let positionDocument: { document_id: string; title: string; editor_json: unknown; version: number; content_sha256: string; text_projection: string; blocks: unknown[] } | undefined;
  bridge.call.mockImplementation(async (op, request) => {
    if (op === "source_import") return { source_id: "src_zip", sha256: files[0].sha256, duplicate: false };
    if (op === "source_original") return files.find(file => file.source_id === request.source_id);
    if (op === "source_members") return { container_source_id: "src_zip", members: rows };
    if (op === "job_output") return { content: loss, metadata: { kind: "loss_report", sha256: lossSha, byte_length: loss.length } };
    if (op === "job_execution_status") return { job_id: request.job_id, input_ref: "src_zip", state: "succeeded", attempt: 1, request_id: "archive-request" };
    if (op === "document_create") {
      document = { ...request.body, document_id: await documentRequestIdentity(request.body.create_request_id),
        version: 1, content_sha256: "a".repeat(64), text_projection: "slides", blocks: [] };
      return structuredClone(document);
    }
    if (op === "document_draft" && positionDocument && positionDocument.document_id === request.document_id) {
      expect(request.body.expected_version).toBe(positionDocument.version);
      positionDocument = { ...positionDocument, version: positionDocument.version + 1,
        content_sha256: "c".repeat(64), editor_json: request.body.editor_json };
      return structuredClone(positionDocument);
    }
    if (op === "document_get") {
      if (document?.document_id === request.document_id) return structuredClone(document);
      if (positionDocument?.document_id === request.document_id) return structuredClone(positionDocument);
      throw new ApiError(404, "missing");
    }
    if (op === "documents_list") return { documents: [document], next_cursor: null };
    throw new Error("unexpected operation: " + op);
  });
  const saved = await saveCourseArchive(await prepareCourseArchive(zip, "Mixed.maic.zip"));
  if (sameScene) {
    const { document_id, version, content_sha256 } = saved.document;
    const binding = { document_id, version, content_sha256 };
    const requestId = `imported_course_position_${await sha256(encode([working.server.workspace_id, binding]))}`;
    positionDocument = {
      document_id: await documentRequestIdentity(requestId), version: 1, content_sha256: "b".repeat(64),
      title: `课程阅读位置 · ${saved.course.title}`, text_projection: "", blocks: [],
      editor_json: { type: "doc", content: [], attrs: { archeaxis_imported_course_position: {
        schema: "archeaxis.imported-course-position/v1", workspace_id: working.server.workspace_id, course: binding,
        scene_order: 2, learning_evidence: "NONE",
      } } },
    };
    working.enabled = true;
  }
  expect(saved.course.provenance).toMatchObject({ adapter: "openmaic-1.3.0-archive/v6", archive:{narrations:[
    {order: sameScene ? later.order : intro.order, actionId:"speech-1", memberPath:path, audio:{source_id:"src_audio",sha256:files[3].sha256}},
    {order: 2, actionId:"speech-2", memberPath:second, audio:{source_id:"src_audio2",sha256:files[4].sha256}},
  ]}});
  const editor = JSON.stringify(saved.document.editor_json);
  expect(editor).toContain(firstText);
  expect(editor).toContain(nextText);
  expect((await reopenCourseImport(saved.document.document_id)).course).toEqual(saved.course);
  const revokeObjectURL = vi.fn(), createObjectURL = vi.fn().mockReturnValueOnce("blob:first").mockReturnValue("blob:second");
  vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }));
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  const player = render(<ImportedCoursePanel />);
  fireEvent.click(screen.getByRole("button",{name:"浏览已保存文档"}));
  fireEvent.click(await screen.findByRole("button",{name:/打开 外部课程候选/}));
  if (sameScene) {
    await waitFor(() => expect(screen.getByRole("button", { name: "保存课程位置" })).toBeEnabled());
    expect(screen.getByLabelText("讲解片段")).toHaveValue("0");
  }
  const first = await screen.findByLabelText<HTMLAudioElement>("课件中的本地讲解语音");
  expect(first).toHaveAttribute("src","blob:first");
  expect(first.controls && first.paused).toBe(true);
  function metadata(audio:HTMLAudioElement) {
    Object.defineProperties(audio, { readyState: { value: HTMLMediaElement.HAVE_METADATA }, duration: { value: 1 } });
    fireEvent.loadedMetadata(audio);
  }
  metadata(first);
  first.currentTime=.275;
  expect(screen.getByText(firstText)).toBeVisible();
  expect(screen.queryByText(nextText)).toBeNull();
  if (sameScene) fireEvent.change(screen.getByLabelText("讲解片段"), { target: { value: "1" } });
  else fireEvent.click(screen.getByRole("button",{name:"下一节"}));
  let other = await screen.findByLabelText<HTMLAudioElement>("课件中的本地讲解语音");
  expect(other).toHaveAttribute("src","blob:second");
  expect(other.controls && other.paused).toBe(true);
  expect(screen.getAllByLabelText("课件中的本地讲解语音")).toHaveLength(1);
  expect(screen.getByText(nextText)).toBeVisible();
  expect(screen.queryByText(firstText)).toBeNull();
  expect(revokeObjectURL).toHaveBeenCalledWith("blob:first");
  expect(play).not.toHaveBeenCalled();
  expect(bridge.call.mock.calls.filter(([op])=>op==="document_create")).toHaveLength(1);
  metadata(other);
  expect(other.currentTime).toBe(0);
  other.currentTime=.625;
  if (sameScene) fireEvent.change(screen.getByLabelText("讲解片段"), { target: { value: "0" } });
  else fireEvent.click(screen.getByRole("button",{name:"上一节"}));
  const returned = await screen.findByLabelText<HTMLAudioElement>("课件中的本地讲解语音");
  metadata(returned);
  expect(returned.currentTime).toBe(.275);
  expect(screen.getByText(firstText)).toBeVisible();
  if (sameScene) fireEvent.change(screen.getByLabelText("讲解片段"), { target: { value: "1" } });
  else {
    fireEvent.click(screen.getByText("课时目录"));
    // The fixture deliberately repeats the scene title. Order, not title, identifies a scene.
    fireEvent.click(screen.getAllByRole("button",{name:later.title})[1]);
  }
  other = await screen.findByLabelText<HTMLAudioElement>("课件中的本地讲解语音");
  metadata(other);
  expect(other.currentTime).toBe(.625);
  expect(other.paused).toBe(true);
  expect(screen.getByText(nextText)).toBeVisible();
  expect(play).not.toHaveBeenCalled();
  expect(bridge.call.mock.calls.filter(([op])=>op==="document_draft")).toHaveLength(0);
  if (sameScene) {
    fireEvent.click(screen.getByRole("button", { name: "保存课程位置" }));
    expect(await screen.findByText("课程位置已保存并读回。")).toBeVisible();
    const recorded = { scene_order: 2, action_id: "speech-2", audio_sha256: files[4].sha256, offset_ms: 625 };
    expect(positionDocument?.editor_json).toMatchObject({ attrs: { archeaxis_imported_course_position: {
      schema: "archeaxis.imported-course-position/v3", learning_evidence: "NONE", narration: recorded,
    } } });
    other.currentTime=.875;
    fireEvent.click(screen.getByRole("button",{name:"上一节"}));
    fireEvent.click(screen.getByRole("button",{name:"下一节"}));
    const unsaved = await screen.findByLabelText<HTMLAudioElement>("课件中的本地讲解语音");
    metadata(unsaved);
    expect(unsaved.currentTime).toBe(.875);
    expect(screen.getByLabelText("讲解片段")).toHaveValue("1");
    fireEvent.click(screen.getByText("转换与呈现说明"));
    fireEvent.click(screen.getByRole("button",{name:"重新读取课程位置"}));
    await screen.findByText("已读取保存的课程位置。");
    const reread = await screen.findByLabelText<HTMLAudioElement>("课件中的本地讲解语音");
    metadata(reread);
    expect(reread.currentTime).toBe(.625);
    fireEvent.change(screen.getByLabelText("讲解片段"), { target: { value: "0" } });
    const cleared = await screen.findByLabelText<HTMLAudioElement>("课件中的本地讲解语音");
    metadata(cleared);
    expect(cleared.currentTime).toBe(0);
    const original = working.server.workspace_id;
    try {
      working.server.workspace_id = "workspace_other";
      player.rerender(<ImportedCoursePanel />);
      await waitFor(() => expect(screen.getByRole("button",{name:"下一节"})).toBeEnabled());
      fireEvent.click(screen.getByRole("button",{name:"下一节"}));
      fireEvent.change(screen.getByLabelText("讲解片段"), { target: { value: "1" } });
      const isolated = await screen.findByLabelText<HTMLAudioElement>("课件中的本地讲解语音");
      metadata(isolated);
      expect(isolated.currentTime).toBe(0);
    } finally {
      working.server.workspace_id=original;
    }
    player.unmount();
    const reopened = render(<ImportedCoursePanel />);
    fireEvent.click(screen.getByRole("button", { name: "浏览已保存文档" }));
    fireEvent.click(await screen.findByRole("button", { name: /打开 外部课程候选/ }));
    const cold = await screen.findByLabelText<HTMLAudioElement>("课件中的本地讲解语音");
    expect(screen.getByText(nextText)).toBeVisible();
    expect(screen.getByLabelText("讲解片段")).toHaveValue("1");
    expect(cold.currentTime).toBe(0);
    Object.defineProperty(cold, "duration", { value: 1 });
    fireEvent.loadedMetadata(cold);
    expect(cold.currentTime).toBe(.625);
    expect(cold.paused).toBe(true);
    expect(play).not.toHaveBeenCalled();
    expect(bridge.call.mock.calls.filter(([op]) => op === "document_draft")).toHaveLength(1);
    reopened.unmount();
    const position = await ImportedCoursePosition.open(saved, working.server.workspace_id);
    expect(await position.read()).toBe(2);
    expect(position.narrationProgress).toEqual(recorded);
    await expect(position.save(2, [], { ...recorded, audio_sha256: "e".repeat(64) })).rejects.toThrow("固定片段");
    await expect(position.save(2, [], { ...recorded, offset_ms: 1001 })).rejects.toThrow("固定片段");
    expect(bridge.call.mock.calls.filter(([op]) => op === "document_draft")).toHaveLength(1);
    return;
  }
  player.unmount();
});

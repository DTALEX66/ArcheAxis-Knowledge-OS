// @vitest-environment node
import {afterEach, describe, expect, it, vi} from "vitest";
import {
  VoiceCaptureSession, VOICE_CAPTURE_LIMITS,
  type LocalVoiceDraftPorts, type TemporaryVoiceAudio, type VoiceRecording,
} from "../companion/VoiceCaptureSession";

import {encodeCanonicalVoiceWav} from "../companion/CanonicalVoiceWav";

const scope = "synthetic-workspace:epoch1:sessionA";
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((r, j) => {resolve = r; reject = j;});
  return {promise, resolve, reject};
}
function syntheticWavBytes(): Uint8Array<ArrayBuffer> {
  // Independent fixture: 200 ms of silent PCM16/16000 Hz/mono.
  const bytes = new Uint8Array(44 + 6400);
  const view = new DataView(bytes.buffer);
  const tag = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at+i, c.charCodeAt(0)));
  tag(0, "RIFF"); view.setUint32(4, 6436, true); tag(8, "WAVE");
  tag(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, 16000, true); view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  tag(36, "data"); view.setUint32(40, 6400, true);
  return bytes;
}
function clip(overrides: Partial<TemporaryVoiceAudio> = {}): TemporaryVoiceAudio {
  return {blob: new Blob([syntheticWavBytes()], {type: "audio/wav"}), durationMs: 200, ...overrides};
}
function wrongHeader(offset: number) {
  const bytes = syntheticWavBytes();
  bytes[offset] ^= 1;
  return new Blob([bytes], {type: "audio/wav"});
}
function delayedHeader() {
  const started = deferred<void>();
  const read = deferred<ArrayBuffer>();
  const audio = clip();
  vi.spyOn(audio.blob, "slice").mockImplementationOnce(() => {
    started.resolve();
    return {arrayBuffer: () => read.promise} as Blob;
  });
  return {audio, started, read};
}
function setup() {
  const recording = {stop: vi.fn(async () => clip()), release: vi.fn()};
  const openMicrophone = vi.fn(async (_signal: AbortSignal, _limits: typeof VOICE_CAPTURE_LIMITS): Promise<VoiceRecording> => recording);
  const transcribeEphemeralLocal = vi.fn(async (_audio: TemporaryVoiceAudio, _signal: AbortSignal): ReturnType<LocalVoiceDraftPorts["transcribeEphemeralLocal"]> => ({text: "测试语音", completeness: "complete"}));
  const ports: LocalVoiceDraftPorts = {openMicrophone, transcribeEphemeralLocal};
  const session = new VoiceCaptureSession(ports);
  session.setScope(scope);
  return {session, recording, openMicrophone, transcribeEphemeralLocal};
}
const sessions: VoiceCaptureSession[] = [];
function fixture() {const f = setup(); sessions.push(f.session); return f;}
afterEach(() => { for (const s of sessions.splice(0)) s.close(); vi.useRealTimers(); });

describe("optional voice draft contract (synthetic ports; no real audio access)", () => {
  it("does not advertise unavailable transport as enabled", async () => {
    const session = new VoiceCaptureSession();
    session.setScope(scope);
    expect(session.enable()).toBe(false);
    await session.press();
    expect(session.getSnapshot()).toEqual({stage: "unavailable", enabled: false, draft: null, failure: null});
    session.close();
  });

  it("defaults off, explicit enable is not permission, only press opens device", async () => {
    const f = fixture();
    await f.session.press();
    expect(f.openMicrophone).not.toHaveBeenCalled();
    expect(f.session.getSnapshot().stage).toBe("off");
    expect(f.session.enable()).toBe(true);
    expect(f.openMicrophone).not.toHaveBeenCalled();
    await f.session.press();
    expect(f.openMicrophone).toHaveBeenCalledTimes(1);
    expect(f.openMicrophone).toHaveBeenCalledWith(expect.any(AbortSignal), VOICE_CAPTURE_LIMITS);
    expect(f.session.getSnapshot().stage).toBe("recording");
    expect(f.transcribeEphemeralLocal).not.toHaveBeenCalled();
  });

  it("retains no audio in snapshot, stops/releases before local transcribe, reviews and only explicitly takes edited text", async () => {
    const f = fixture();
    f.session.enable();
    await f.session.press();
    const stop = deferred<TemporaryVoiceAudio>();
    f.recording.stop.mockReturnValueOnce(stop.promise);
    const transcribe = deferred<{text: string; completeness: "complete"}>();
    f.transcribeEphemeralLocal.mockReturnValueOnce(transcribe.promise);
    const release = f.session.releasePress();
    expect(f.session.getSnapshot().stage).toBe("stopping");
    expect(f.session.takeReviewedDraft(scope)).toBeNull();
    const audio = clip();
    stop.resolve(audio);
    await vi.waitFor(() => expect(f.transcribeEphemeralLocal).toHaveBeenCalledTimes(1));
    expect(f.recording.release).toHaveBeenCalledTimes(1);
    expect(f.transcribeEphemeralLocal).toHaveBeenCalledWith(audio, expect.any(AbortSignal));
    expect(f.session.getSnapshot()).toEqual({stage: "transcribing", enabled: true, draft: null, failure: null});
    transcribe.resolve({text: "测试语音", completeness: "complete"});
    await release;
    expect(f.session.getSnapshot().draft).toEqual({text: "测试语音", completeness: "complete"});
    expect(f.session.takeReviewedDraft("other")).toBeNull();
    expect(f.session.editDraft("修正的语音")).toBe(true);
    expect(f.session.takeReviewedDraft(scope)).toEqual({text: "修正的语音", completeness: "complete"});
    expect(f.session.takeReviewedDraft(scope)).toBeNull();
    expect(f.session.getSnapshot().stage).toBe("ready");
    expect(f.session.getSnapshot().draft).toBeNull();
    expect(f.recording.release).toHaveBeenCalledTimes(1);
    expect(f.transcribeEphemeralLocal).toHaveBeenCalledTimes(1);
  });

  it("a duplicate press/release is not a duplicate capture/transcription", async () => {
    const f = fixture();
    f.session.enable();
    await Promise.all([f.session.press(), f.session.press()]);
    await Promise.all([f.session.releasePress(), f.session.releasePress()]);
    expect(f.openMicrophone).toHaveBeenCalledTimes(1);
    expect(f.recording.stop).toHaveBeenCalledTimes(1);
    expect(f.transcribeEphemeralLocal).toHaveBeenCalledTimes(1);
  });

  it("releases the late recording and never transcribes after release during permission", async () => {
    const f = fixture();
    f.session.enable();
    const permission = deferred<VoiceRecording>();
    f.openMicrophone.mockReturnValueOnce(permission.promise);
    const press = f.session.press();
    const signal = f.openMicrophone.mock.calls[0][0];
    await f.session.releasePress();
    expect(signal.aborted).toBe(true);
    expect(f.session.getSnapshot().stage).toBe("ready");
    permission.resolve(f.recording);
    await press;
    expect(f.recording.release).toHaveBeenCalledTimes(1);
    expect(f.recording.stop).not.toHaveBeenCalled();
    expect(f.transcribeEphemeralLocal).not.toHaveBeenCalled();
  });

  it("does not let a stale permission overwrite an explicit new attempt", async () => {
    const f = fixture();
    f.session.enable();
    const oldPermission = deferred<VoiceRecording>();
    const oldRecording = {stop: vi.fn(async () => clip()), release: vi.fn()};
    f.openMicrophone.mockReturnValueOnce(oldPermission.promise);
    const old = f.session.press();
    f.session.cancel();
    await f.session.press();
    oldPermission.resolve(oldRecording);
    await old;
    expect(oldRecording.release).toHaveBeenCalledTimes(1);
    expect(f.recording.release).not.toHaveBeenCalled();
    expect(f.session.getSnapshot().stage).toBe("recording");
  });

  it("permission denial never auto-retries and reports bounded failure without raw error text", async () => {
    const f = fixture();
    f.session.enable();
    f.openMicrophone.mockRejectedValueOnce(Error("internal synthetic information"));
    await f.session.press();
    expect(f.session.getSnapshot()).toEqual({stage: "error", enabled: true, draft: null, failure: "permission-or-device-unavailable"});
    expect(f.openMicrophone).toHaveBeenCalledTimes(1);
    expect(f.transcribeEphemeralLocal).not.toHaveBeenCalled();
  });

  it("permission timeout aborts; a late result cannot record", async () => {
    vi.useFakeTimers();
    const f = fixture();
    f.session.enable();
    const permission = deferred<VoiceRecording>();
    f.openMicrophone.mockReturnValueOnce(permission.promise);
    const press = f.session.press();
    const signal = f.openMicrophone.mock.calls[0][0];
    await vi.advanceTimersByTimeAsync(VOICE_CAPTURE_LIMITS.permissionMs);
    expect(signal.aborted).toBe(true);
    expect(f.session.getSnapshot().failure).toBe("permission-timeout");
    permission.resolve(f.recording);
    await press;
    expect(f.recording.release).toHaveBeenCalledTimes(1);
    expect(f.transcribeEphemeralLocal).not.toHaveBeenCalled();
  });

  it("auto-stops exactly once at recording limit, never auto-submits", async () => {
    vi.useFakeTimers();
    const f = fixture();
    f.session.enable();
    await f.session.press();
    await vi.advanceTimersByTimeAsync(VOICE_CAPTURE_LIMITS.durationMs);
    await vi.waitFor(() => expect(f.session.getSnapshot().stage).toBe("review"));
    expect(f.recording.stop).toHaveBeenCalledTimes(1);
    expect(f.recording.release).toHaveBeenCalledTimes(1);
    expect(f.transcribeEphemeralLocal).toHaveBeenCalledTimes(1);
    expect(f.session.getSnapshot().stage).toBe("review");
    await f.session.releasePress();
    expect(f.recording.stop).toHaveBeenCalledTimes(1);
  });

  it("cancel while recording stops tracks and neither flushes nor transcribes", async () => {
    const f = fixture();
    f.session.enable();
    await f.session.press();
    const signal = f.openMicrophone.mock.calls[0][0];
    f.session.cancel();
    expect(signal.aborted).toBe(true);
    expect(f.recording.release).toHaveBeenCalledTimes(1);
    expect(f.recording.stop).not.toHaveBeenCalled();
    expect(f.transcribeEphemeralLocal).not.toHaveBeenCalled();
    expect(f.session.getSnapshot().stage).toBe("ready");
  });

  it("cancel during stop drops eventual audio, releasing only once", async () => {
    const f = fixture();
    f.session.enable();
    await f.session.press();
    const stopped = deferred<TemporaryVoiceAudio>();
    f.recording.stop.mockReturnValueOnce(stopped.promise);
    const release = f.session.releasePress();
    f.session.cancel();
    stopped.resolve(clip());
    await release;
    expect(f.recording.release).toHaveBeenCalledTimes(1);
    expect(f.transcribeEphemeralLocal).not.toHaveBeenCalled();
  });

  it("stopping timeout releases device and discards late audio", async () => {
    vi.useFakeTimers();
    const f = fixture();
    f.session.enable();
    await f.session.press();
    const stopped = deferred<TemporaryVoiceAudio>();
    f.recording.stop.mockReturnValueOnce(stopped.promise);
    const release = f.session.releasePress();
    await vi.advanceTimersByTimeAsync(VOICE_CAPTURE_LIMITS.flushMs);
    expect(f.session.getSnapshot().failure).toBe("recording-timeout");
    expect(f.recording.release).toHaveBeenCalledTimes(1);
    stopped.resolve(clip());
    await release;
    expect(f.transcribeEphemeralLocal).not.toHaveBeenCalled();
  });

  it("stop rejection reports capture failure and releases", async () => {
    const f = fixture();
    f.session.enable();
    await f.session.press();
    f.recording.stop.mockRejectedValueOnce(Error("synthetic stop failure"));
    await f.session.releasePress();
    expect(f.recording.release).toHaveBeenCalledTimes(1);
    expect(f.session.getSnapshot().failure).toBe("capture-failed");
    expect(f.transcribeEphemeralLocal).not.toHaveBeenCalled();
  });

  it.each([
    ["empty", clip({blob: new Blob([], {type: "audio/webm"})})],
    ["unsupported MIME", clip({blob: new Blob(["synthetic"], {type: "text/plain"})})],
    ["oversized", clip({blob: new Blob([new Uint8Array(VOICE_CAPTURE_LIMITS.audioBytes + 1)], {type: "audio/webm"})})],
    ["WebM with audio MIME", clip({blob: new Blob(["synthetic"], {type: "audio/webm"})})],
    ["fake WAV MIME", clip({blob: new Blob([new Uint8Array(6444)], {type: "audio/wav"})})],
    ["wrong sample rate", clip({blob: wrongHeader(24)})],
    ["wrong channel count", clip({blob: wrongHeader(22)})],
    ["wrong RIFF size", clip({blob: wrongHeader(4)})],
    ["wrong data length", clip({blob: wrongHeader(40)})],
    ["mismatched claimed duration", clip({durationMs: 199})],
    ["negative duration", clip({durationMs: -1})],
    ["nonfinite duration", clip({durationMs: NaN})],
    ["over duration", clip({durationMs: VOICE_CAPTURE_LIMITS.durationMs + 1})],
  ])("rejects %s before local transcription", async (_, invalid) => {
    const f = fixture();
    f.session.enable();
    await f.session.press();
    f.recording.stop.mockResolvedValueOnce(invalid);
    await f.session.releasePress();
    expect(f.recording.release).toHaveBeenCalledTimes(1);
    expect(f.transcribeEphemeralLocal).not.toHaveBeenCalled();
    expect(f.session.getSnapshot().failure).toBe("invalid-clip");
  });

  it("failed release blocks further microphone use and local transcription", async () => {
    const f = fixture();
    f.session.enable();
    await f.session.press();
    f.recording.release.mockImplementationOnce(() => {throw Error("release unconfirmed");});
    await f.session.releasePress();
    expect(f.session.getSnapshot()).toEqual({stage: "error", enabled: false, draft: null, failure: "capture-release-unconfirmed"});
    expect(f.session.enable()).toBe(false);
    await f.session.press();
    expect(f.openMicrophone).toHaveBeenCalledTimes(1);
    expect(f.transcribeEphemeralLocal).not.toHaveBeenCalled();
  });

  it("local transcription rejection does not retry or reveal raw diagnostics", async () => {
    const f = fixture();
    f.session.enable();
    await f.session.press();
    f.transcribeEphemeralLocal.mockRejectedValueOnce(Error("synthetic internal paths and credentials"));
    await f.session.releasePress();
    expect(f.session.getSnapshot().failure).toBe("local-transcription-failed");
    expect(f.transcribeEphemeralLocal).toHaveBeenCalledTimes(1);
    expect(f.session.getSnapshot().draft).toBeNull();
  });

  it("transcription timeout aborts and ignores late result", async () => {
    vi.useFakeTimers();
    const f = fixture();
    f.session.enable();
    await f.session.press();
    const result = deferred<{text: string; completeness: "complete"}>();
    f.transcribeEphemeralLocal.mockReturnValueOnce(result.promise);
    const release = f.session.releasePress();
    await vi.waitFor(() => expect(f.transcribeEphemeralLocal).toHaveBeenCalledTimes(1));
    const signal = f.transcribeEphemeralLocal.mock.calls[0][1];
    await vi.advanceTimersByTimeAsync(VOICE_CAPTURE_LIMITS.transcriptionMs);
    expect(signal.aborted).toBe(true);
    expect(f.session.getSnapshot().failure).toBe("local-transcription-timeout");
    result.resolve({text: "late", completeness: "complete"});
    await release;
    expect(f.session.getSnapshot().draft).toBeNull();
  });

  it("the exact PCM encoder output crosses the local contract after release", async () => {
    const f = fixture();
    f.session.enable();
    await f.session.press();
    const audio = await encodeCanonicalVoiceWav({sampleRate: 48_000, channels: [new Float32Array(9_600)]}, new AbortController().signal);
    f.recording.stop.mockResolvedValueOnce(audio);
    await f.session.releasePress();
    expect(f.recording.release).toHaveBeenCalledTimes(1);
    expect(f.transcribeEphemeralLocal).toHaveBeenCalledWith(audio, expect.any(AbortSignal));
    expect(f.session.getSnapshot().stage).toBe("review");
  });

  it.each(["cancel", "close"] as const)("ignores a late header after %s, releasing capture once", async action => {
    const f = fixture();
    f.session.enable();
    await f.session.press();
    const {audio, started, read} = delayedHeader();
    f.recording.stop.mockResolvedValueOnce(audio);
    const release = f.session.releasePress();
    await started.promise;
    expect(f.recording.release).toHaveBeenCalledTimes(1);
    f.session[action]();
    read.resolve(syntheticWavBytes().slice(0, 44).buffer);
    await release;
    expect(f.transcribeEphemeralLocal).not.toHaveBeenCalled();
    expect(f.recording.release).toHaveBeenCalledTimes(1);
  });

  it("shares the original flush deadline for the header read", async () => {
    vi.useFakeTimers();
    const f = fixture();
    f.session.enable();
    await f.session.press();
    const stop = deferred<TemporaryVoiceAudio>();
    const {audio, started, read} = delayedHeader();
    f.recording.stop.mockReturnValueOnce(stop.promise);
    const release = f.session.releasePress();
    await vi.advanceTimersByTimeAsync(VOICE_CAPTURE_LIMITS.flushMs - 1);
    stop.resolve(audio);
    await started.promise;
    await vi.advanceTimersByTimeAsync(1);
    expect(f.session.getSnapshot().failure).toBe("recording-timeout");
    read.resolve(syntheticWavBytes().slice(0, 44).buffer);
    await release;
    expect(f.transcribeEphemeralLocal).not.toHaveBeenCalled();
    expect(f.recording.release).toHaveBeenCalledTimes(1);
  });

  it("silence has no reviewable text", async () => {
    const f = fixture();
    f.session.enable();
    await f.session.press();
    f.transcribeEphemeralLocal.mockResolvedValueOnce({text: " \n ", completeness: "complete"});
    await f.session.releasePress();
    expect(f.session.getSnapshot().failure).toBe("no-speech");
    expect(f.session.takeReviewedDraft(scope)).toBeNull();
  });

  it("invalid oversized transcript is rejected instead of truncated", async () => {
    const f = fixture();
    f.session.enable();
    await f.session.press();
    f.transcribeEphemeralLocal.mockResolvedValueOnce({text: "x".repeat(VOICE_CAPTURE_LIMITS.transcriptChars + 1), completeness: "complete"});
    await f.session.releasePress();
    expect(f.session.getSnapshot().failure).toBe("invalid-transcript");
    expect(f.session.takeReviewedDraft(scope)).toBeNull();
  });

  it("partial ASR remains explicitly partial even after editing", async () => {
    const f = fixture();
    f.session.enable();
    await f.session.press();
    f.transcribeEphemeralLocal.mockResolvedValueOnce({text: "片段", completeness: "partial"});
    await f.session.releasePress();
    expect(f.session.getSnapshot().draft?.completeness).toBe("partial");
    f.session.editDraft("人工校对片段");
    expect(f.session.takeReviewedDraft(scope)).toEqual({text: "人工校对片段", completeness: "partial"});
  });

  it("scope change during local ASR aborts and discards stale transcript, opts out", async () => {
    const f = fixture();
    f.session.enable();
    await f.session.press();
    const result = deferred<{text: string; completeness: "complete"}>();
    f.transcribeEphemeralLocal.mockReturnValueOnce(result.promise);
    const release = f.session.releasePress();
    await vi.waitFor(() => expect(f.transcribeEphemeralLocal).toHaveBeenCalledTimes(1));
    const signal = f.transcribeEphemeralLocal.mock.calls[0][1];
    f.session.setScope("new session");
    expect(signal.aborted).toBe(true);
    expect(f.session.getSnapshot().stage).toBe("off");
    result.resolve({text: "old conversation", completeness: "complete"});
    await release;
    expect(f.session.getSnapshot().draft).toBeNull();
    expect(f.session.takeReviewedDraft("new session")).toBeNull();
    await f.session.press();
    expect(f.openMicrophone).toHaveBeenCalledTimes(1);
  });

  it("same scope preserves opt-in, new scope discards pending review", async () => {
    const f = fixture();
    f.session.enable();
    f.session.setScope(scope);
    expect(f.session.getSnapshot().stage).toBe("ready");
    await f.session.press();
    await f.session.releasePress();
    f.session.setScope("new context");
    expect(f.session.getSnapshot()).toEqual({stage:"off", enabled:false, draft:null, failure:null});
  });

  it("close while permission pending releases late device and cannot reopen", async () => {
    const f = fixture();
    f.session.enable();
    const permission = deferred<VoiceRecording>();
    f.openMicrophone.mockReturnValueOnce(permission.promise);
    const press = f.session.press();
    f.session.close();
    permission.resolve(f.recording);
    await press;
    expect(f.recording.release).toHaveBeenCalledTimes(1);
    expect(f.session.getSnapshot().stage).toBe("closed");
    expect(f.session.enable()).toBe(false);
    expect(f.transcribeEphemeralLocal).not.toHaveBeenCalled();
  });

  it("close during capture releases all through driver and clears state", async () => {
    const f = fixture();
    f.session.enable();
    await f.session.press();
    f.session.close();
    expect(f.recording.release).toHaveBeenCalledTimes(1);
    expect(f.session.getSnapshot()).toEqual({stage:"closed", enabled:false, draft:null, failure:null});
    expect(f.session.enable()).toBe(false);
    expect(f.transcribeEphemeralLocal).not.toHaveBeenCalled();
  });

  it("close during local ASR aborts and suppresses stale completion", async () => {
    const f = fixture();
    f.session.enable();
    await f.session.press();
    const result = deferred<{text: string; completeness: "complete"}>();
    f.transcribeEphemeralLocal.mockReturnValueOnce(result.promise);
    const release = f.session.releasePress();
    await vi.waitFor(() => expect(f.transcribeEphemeralLocal).toHaveBeenCalledTimes(1));
    const signal = f.transcribeEphemeralLocal.mock.calls[0][1];
    f.session.close();
    expect(signal.aborted).toBe(true);
    result.resolve({text: "late transcript", completeness: "complete"});
    await release;
    expect(f.session.getSnapshot().stage).toBe("closed");
    expect(f.session.getSnapshot().draft).toBeNull();
  });

  it("explicit disable while recording releases the device and clears opt-in", async () => {
    const f = fixture();
    f.session.enable();
    await f.session.press();
    f.session.disable();
    expect(f.recording.release).toHaveBeenCalledTimes(1);
    expect(f.transcribeEphemeralLocal).not.toHaveBeenCalled();
    expect(f.session.getSnapshot().stage).toBe("off");
    await f.session.press();
    expect(f.openMicrophone).toHaveBeenCalledTimes(1);
  });

  it("an empty edited draft cannot be inserted", async () => {
    const f = fixture();
    f.session.enable();
    await f.session.press();
    await f.session.releasePress();
    expect(f.session.editDraft("   ")).toBe(true);
    expect(f.session.takeReviewedDraft(scope)).toBeNull();
    expect(f.session.getSnapshot().stage).toBe("review");
  });

  it("close at review discards the unsubmitted transcript", async () => {
    const f = fixture();
    f.session.enable();
    await f.session.press();
    await f.session.releasePress();
    f.session.close();
    expect(f.session.takeReviewedDraft(scope)).toBeNull();
    expect(f.session.getSnapshot().draft).toBeNull();
  });
});

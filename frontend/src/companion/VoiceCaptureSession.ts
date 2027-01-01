import {isCanonicalVoiceWav} from "./CanonicalVoiceWav";

/**
 * Optional voice-draft lifecycle. Deliberately not connected to a device or
 * Core yet: file-import ASR would persist the recording as a knowledge source.
 * A future Host adapter must supply BOTH ephemeral, local-only ports.
 */
export const VOICE_CAPTURE_LIMITS = Object.freeze({
  durationMs: 15_000,
  audioBytes: 4 * 1024 * 1024,
  permissionMs: 30_000,
  flushMs: 5_000,
  transcriptionMs: 90_000,
  transcriptChars: 12_000,
});

export interface TemporaryVoiceAudio {
  readonly blob: Blob;
  readonly durationMs: number;
}

export interface VoiceRecording {
  /**
   * Called once on release or the recording limit. Stops recording immediately
   * and returns the bounded buffered clip after flushing.
   */
  stop(): Promise<TemporaryVoiceAudio>;
  /**
   * Stops every track, timer and recorder and drops buffered audio. Idempotent,
   * synchronous. Must be safe after stop, abort, and late permission completion.
   */
  release(): void;
}

export interface LocalVoiceDraftPorts {
  /**
   * Called only after a deliberate press and current opt-in. Honor OS device
   * permission; never request persistently or from a mount/availability check.
   * Do not write audio to disk, import it, or exceed the supplied bounds.
   */
  openMicrophone(signal: AbortSignal, limits: typeof VOICE_CAPTURE_LIMITS): Promise<VoiceRecording>;
  /**
   * Not the existing durable media.transcribe job API. The future Host adapter
   * must remain offline, use the selected local speech model, clean temporary
   * audio before returning, and cancel (including worker cleanup) on abort.
   * No path, provider URL, model fallback, knowledge ID or conversation API.
   */
  transcribeEphemeralLocal(audio: TemporaryVoiceAudio, signal: AbortSignal): Promise<{
    readonly text: string;
    readonly completeness: "complete" | "partial";
  }>;
}

export type VoiceDraft = Readonly<{text: string; completeness: "complete" | "partial"}>;
export type VoiceStage = "unavailable" | "off" | "ready" | "requesting" | "recording"
  | "stopping" | "transcribing" | "review" | "error" | "closed";
export type VoiceFailure = "permission-or-device-unavailable" | "permission-timeout"
  | "capture-failed" | "recording-timeout" | "invalid-clip" | "capture-release-unconfirmed"
  | "local-transcription-failed" | "local-transcription-timeout" | "no-speech"
  | "invalid-transcript";
export type VoiceCaptureSnapshot = Readonly<{
  enabled: boolean;
  stage: VoiceStage;
  draft: VoiceDraft | null;
  failure: VoiceFailure | null;
}>;

type Attempt = {
  scope: string;
  abort: AbortController;
  recording: VoiceRecording | null;
  timer: ReturnType<typeof setTimeout> | null;
};

/** UI-independent state. Stores no audio in its snapshot and has no submit method. */
export class VoiceCaptureSession {
  private value: VoiceCaptureSnapshot;
  private listeners = new Set<() => void>();
  private scope: string | null = null;
  private active: Attempt | null = null;
  private releaseUnconfirmed = false;

  constructor(private readonly ports?: LocalVoiceDraftPorts) {
    this.value = Object.freeze({enabled: false, stage: ports ? "off" : "unavailable", draft: null, failure: null});
  }

  getSnapshot = () => this.value;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(stage: VoiceStage, enabled: boolean, draft: VoiceDraft | null = null, failure: VoiceFailure | null = null) {
    this.value = Object.freeze({stage, enabled, draft: draft === null ? null : Object.freeze({...draft}), failure});
    for (const listener of this.listeners) listener();
  }

  private clearTimer(attempt: Attempt) {
    if (attempt.timer !== null) clearTimeout(attempt.timer);
    attempt.timer = null;
  }

  private current(attempt: Attempt) {
    return this.active === attempt && this.scope === attempt.scope && !attempt.abort.signal.aborted;
  }

  private arm(attempt: Attempt, ms: number, notify: () => void) {
    this.clearTimer(attempt);
    attempt.timer = setTimeout(() => {
      attempt.timer = null;
      if (this.current(attempt)) notify();
    }, ms);
  }

  private release(recording: VoiceRecording | null) {
    if (recording === null) return true;
    try { recording.release(); return true; }
    catch { this.releaseUnconfirmed = true; return false; }
  }

  private retire(attempt: Attempt) {
    if (this.active === attempt) this.active = null;
    this.clearTimer(attempt);
    const recording = attempt.recording;
    attempt.recording = null;
    attempt.abort.abort();
    return this.release(recording);
  }

  private releaseFault() {
    this.releaseUnconfirmed = true;
    if (this.active !== null) this.retire(this.active);
    this.publish(this.value.stage === "closed" ? "closed" : "error", false, null, "capture-release-unconfirmed");
  }

  private fail(attempt: Attempt, failure: VoiceFailure) {
    if (!this.current(attempt)) return;
    if (!this.retire(attempt)) { this.releaseFault(); return; }
    this.publish("error", true, null, failure);
  }

  /** Call on session/workspace/context changes. Opt-in does not follow a new scope. */
  setScope(scope: string | null) {
    if (this.value.stage === "closed" || scope === this.scope) return;
    this.disable();
    this.scope = scope?.trim() ? scope : null;
  }

  /** Explicit per-scope opt-in; it never asks device permission. */
  enable(): boolean {
    if (!this.ports || !this.scope || this.releaseUnconfirmed || this.value.stage === "closed") return false;
    if (!this.value.enabled) this.publish("ready", true);
    return true;
  }

  disable() {
    if (this.value.stage === "closed") return;
    if (this.active && !this.retire(this.active)) { this.releaseFault(); return; }
    if (this.releaseUnconfirmed) { this.releaseFault(); return; }
    this.publish(this.ports ? "off" : "unavailable", false);
  }

  /** Must be from an explicit press. No automatic start/restart after permission. */
  async press(): Promise<void> {
    if (!this.ports || !this.scope || !this.value.enabled || this.active ||
        !["ready", "error"].includes(this.value.stage) || this.releaseUnconfirmed) return;
    const attempt: Attempt = {scope: this.scope, abort: new AbortController(), recording: null, timer: null};
    this.active = attempt;
    this.publish("requesting", true);
    if (!this.current(attempt)) return;
    this.arm(attempt, VOICE_CAPTURE_LIMITS.permissionMs, () => this.fail(attempt, "permission-timeout"));
    try {
      const recording = await this.ports.openMicrophone(attempt.abort.signal, VOICE_CAPTURE_LIMITS);
      if (!this.current(attempt)) {
        // Permission promises may settle even after a release/cancel. A late
        // recording is never admitted into this or a subsequent attempt.
        if (!this.release(recording)) this.releaseFault();
        return;
      }
      attempt.recording = recording;
      this.publish("recording", true);
      if (this.current(attempt) && this.value.stage === "recording")
        this.arm(attempt, VOICE_CAPTURE_LIMITS.durationMs, () => { void this.releasePress(); });
    } catch {
      this.fail(attempt, "permission-or-device-unavailable");
    }
  }

  /** Releasing while permission is pending cancels rather than recording later. */
  async releasePress(): Promise<void> {
    const attempt = this.active;
    if (!attempt || !this.current(attempt)) return;
    if (this.value.stage === "requesting") { this.cancel(); return; }
    if (this.value.stage !== "recording" || !attempt.recording || !this.ports) return;
    const recording = attempt.recording;
    this.clearTimer(attempt);
    this.publish("stopping", true);
    if (!this.current(attempt)) return;
    this.arm(attempt, VOICE_CAPTURE_LIMITS.flushMs, () => this.fail(attempt, "recording-timeout"));
    let audio: TemporaryVoiceAudio | null;
    try { audio = await recording.stop(); }
    catch { this.fail(attempt, "capture-failed"); return; }
    if (!this.current(attempt)) return;
    attempt.recording = null;
    if (!this.release(recording)) { this.releaseFault(); return; }
    // Header validation shares the original stop/flush deadline. A late read
    // after cancel, close, scope change or timeout cannot start transcription.
    if (!this.current(attempt)) return;
    const canonical = await isCanonicalVoiceWav(audio);
    if (!this.current(attempt)) return;
    this.clearTimer(attempt);
    if (!canonical) { this.fail(attempt, "invalid-clip"); return; }
    this.publish("transcribing", true);
    if (!this.current(attempt)) return;
    this.arm(attempt, VOICE_CAPTURE_LIMITS.transcriptionMs, () => this.fail(attempt, "local-transcription-timeout"));
    try {
      const pending = this.ports.transcribeEphemeralLocal(audio, attempt.abort.signal);
      // Drop the session’s reference immediately. The local adapter owns any
      // temporary buffer until its Promise settles or its signal is aborted.
      audio = null;
      const result = await pending;
      if (!this.current(attempt)) return;
      if (!result || typeof result.text !== "string" || result.text.length > VOICE_CAPTURE_LIMITS.transcriptChars ||
          (result.completeness !== "complete" && result.completeness !== "partial")) {
        this.fail(attempt, "invalid-transcript"); return;
      }
      if (!result.text.trim()) { this.fail(attempt, "no-speech"); return; }
      this.retire(attempt);
      this.publish("review", true, {text: result.text, completeness: result.completeness});
    } catch {
      this.fail(attempt, "local-transcription-failed");
    }
  }

  /** User can edit the temporary transcript; no model or conversation request. */
  editDraft(text: string): boolean {
    const draft = this.value.draft;
    if (this.value.stage !== "review" || !draft || text.length > VOICE_CAPTURE_LIMITS.transcriptChars) return false;
    this.publish("review", true, {...draft, text});
    return true;
  }

  /** One-shot, explicit insertion into the current text editor only by the caller. */
  takeReviewedDraft(scope: string): VoiceDraft | null {
    const draft = this.value.draft;
    if (this.value.stage !== "review" || !draft?.text.trim() || scope !== this.scope) return null;
    this.publish("ready", true);
    return {...draft};
  }

  cancel() {
    if (this.value.stage === "closed") return;
    if (this.active && !this.retire(this.active)) { this.releaseFault(); return; }
    if (this.releaseUnconfirmed) { this.releaseFault(); return; }
    this.publish(this.value.enabled ? "ready" : (this.ports ? "off" : "unavailable"), this.value.enabled);
  }

  /** Call on panel close/unmount; construct a fresh off session when reopened. */
  close() {
    if (this.value.stage === "closed") return;
    if (this.active) this.retire(this.active);
    this.scope = null;
    this.publish("closed", false, null, this.releaseUnconfirmed ? "capture-release-unconfirmed" : null);
    this.listeners.clear();
  }
}

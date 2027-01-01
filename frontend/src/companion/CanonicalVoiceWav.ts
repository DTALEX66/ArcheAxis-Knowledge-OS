import type {TemporaryVoiceAudio} from "./VoiceCaptureSession";

/**
 * Conversion only, not capture or transport. The future opt-in device adapter
 * supplies bounded, already-captured PCM and owns device release. The future
 * Host must independently validate the WAV and own ASR process cancellation.
 *
 * Matches worker_voice_draft.py: exact 44-byte RIFF/WAVE, 16 kHz mono PCM16 LE,
 * 15 seconds / 240000 frames / 480044 bytes maximum. Never relabel MediaRecorder
 * WebM/MP4/Ogg as WAV. No Web Audio or permission/recording API is invoked here.
 */
export const CANONICAL_VOICE_WAV = Object.freeze({
  sampleRate: 16_000,
  maxDurationMs: 15_000,
  maxFrames: 240_000,
  headerBytes: 44,
  maxBytes: 480_044,
  inputMaxSampleRate: 48_000,
  inputMaxChannels: 2,
});

export type CapturedVoicePcm = Readonly<{
  /** Actual capture rate, not the requested/assumed device rate. */
  sampleRate: number;
  /** One or two equal-length normalized float32 PCM channel planes. */
  channels: readonly Float32Array[];
}>;
export type VoicePcmFailure = "invalid-rate" | "invalid-channels" | "invalid-frames"
  | "duration-limit" | "invalid-samples" | "cancelled";

export class VoicePcmError extends Error {
  constructor(readonly reason: VoicePcmFailure) {
    super(reason);
    this.name = "VoicePcmError";
  }
}

const BLOCK = 32_768;
const FILTER_BLOCK = 4_096;
// Voice-band low-pass before 16 kHz decimation. This finite Blackman-windowed
// sinc uses 129 taps and a bounded fractional-phase cache; no encoder/decoder
// or third-party runtime is introduced.
const FILTER_RADIUS = 64;
const FILTER_PHASES = 512;
const VOICE_CUTOFF_HZ = 7_000;
function checkCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw new VoicePcmError("cancelled");
}
async function yieldTurn(signal: AbortSignal): Promise<void> {
  // Yield to an actual event-loop turn (not only a Promise microtask), so a
  // UI cancel/close can be delivered while converting a maximum-length clip.
  checkCancelled(signal);
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  checkCancelled(signal);
}

function asPcm16(sample: number): number {
  return Math.max(-32768, Math.min(32767, Math.round(sample * 32768)));
}

/**
 * Bandlimited interpolation at each target-frame center. Fractional phase is
 * rounded onto a bounded polyphase table; the kernel is normalized to preserve
 * DC. Edge extension supplies filter context without emitting padding frames.
 */
function bandlimited(mono: Float32Array, sourceRate: number, targetRate: number): (frame: number) => number {
  const phaseCache = new Array<Float64Array | undefined>(FILTER_PHASES);
  const radius = FILTER_RADIUS;
  const taps = 2 * radius + 1;
  const cutoff = 2 * VOICE_CUTOFF_HZ / sourceRate;
  function kernel(phase: number): Float64Array {
    const cached = phaseCache[phase];
    if (cached) return cached;
    const values = new Float64Array(taps);
    const fraction = phase / FILTER_PHASES;
    let total = 0;
    for (let tap = 0; tap < taps; tap++) {
      const distance = tap - radius - fraction;
      if (Math.abs(distance) >= radius) continue;
      const x = Math.PI * cutoff * distance;
      const sinc = x === 0 ? 1 : Math.sin(x) / x;
      const angle = Math.PI * distance / radius;
      const window = .42 + .5 * Math.cos(angle) + .08 * Math.cos(2 * angle);
      values[tap] = cutoff * sinc * window;
      total += values[tap];
    }
    for (let tap = 0; tap < taps; tap++) values[tap] /= total;
    phaseCache[phase] = values;
    return values;
  }
  const denominator = 2 * targetRate;
  return (frame: number) => {
    // Integer rate units preserve the frame-center mapping without accumulated
    // floating-point phase drift. Round only the fractional kernel phase.
    const position = (2 * frame + 1) * sourceRate - targetRate;
    let center = Math.floor(position / denominator);
    let phase = Math.round((position - center * denominator) * FILTER_PHASES / denominator);
    if (phase === FILTER_PHASES) { center++; phase = 0; }
    const coefficients = kernel(phase);
    const first = center - radius;
    let value = 0;
    if (first >= 0 && first + taps <= mono.length) {
      for (let tap = 0; tap < taps; tap++) value += mono[first + tap] * coefficients[tap];
    } else {
      for (let tap = 0; tap < taps; tap++)
        value += mono[Math.max(0, Math.min(mono.length - 1, first + tap))] * coefficients[tap];
    }
    return value;
  };
}

function header(view: DataView, frames: number): void {
  const ascii = (offset: number, tag: string) => {
    for (let i = 0; i < tag.length; i++) view.setUint8(offset + i, tag.charCodeAt(i));
  };
  const audioBytes = frames * 2;
  ascii(0, "RIFF");
  view.setUint32(4, 36 + audioBytes, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, CANONICAL_VOICE_WAV.sampleRate, true);
  view.setUint32(28, CANONICAL_VOICE_WAV.sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, audioBytes, true);
}

/**
 * Check the actual canonical header before passing temporary audio to the
 * local adapter. Read only the fixed header and derive duration from frames;
 * MIME metadata and a caller's duration alone are not evidence of WAV format.
 */
export async function isCanonicalVoiceWav(audio: TemporaryVoiceAudio): Promise<boolean> {
  if (!audio || !(audio.blob instanceof Blob) || audio.blob.type !== "audio/wav") return false;
  const {headerBytes, maxBytes, maxFrames, sampleRate} = CANONICAL_VOICE_WAV;
  const frames = (audio.blob.size - headerBytes) / 2;
  if (!Number.isInteger(frames) || frames < 1 || frames > maxFrames ||
      audio.blob.size > maxBytes || audio.durationMs !== Math.ceil(frames * 1000 / sampleRate))
    return false;
  try {
    const expected = new Uint8Array(headerBytes);
    header(new DataView(expected.buffer), frames);
    const actual = new Uint8Array(await audio.blob.slice(0, headerBytes).arrayBuffer());
    return actual.length === headerBytes && expected.every((byte, i) => actual[i] === byte);
  } catch {
    return false;
  }
}

/**
 * Convert a short captured waveform in memory to the exact worker format.
 * First-stage input accepts integer 16–48 kHz and one/two channels. Downmix is
 * arithmetic mean and finite overshoot is saturated. 16 kHz is passed through;
 * higher rates use bounded Blackman-windowed sinc low-pass interpolation before
 * decimation, with 7 kHz cutoff and normalized fractional phases.
 * This is not a promise of device support or ASR quality; no upsampling or
 * other encodings are guessed. Only complete target frames are emitted.
 */
export async function encodeCanonicalVoiceWav(
  pcm: CapturedVoicePcm,
  signal: AbortSignal,
): Promise<TemporaryVoiceAudio> {
  checkCancelled(signal);
  const {sampleRate, channels} = pcm;
  const {sampleRate: target, maxDurationMs, inputMaxSampleRate, inputMaxChannels, maxFrames, headerBytes, maxBytes} = CANONICAL_VOICE_WAV;
  if (!Number.isInteger(sampleRate) || sampleRate < target || sampleRate > inputMaxSampleRate)
    throw new VoicePcmError("invalid-rate");
  if (!Array.isArray(channels) || channels.length < 1 || channels.length > inputMaxChannels ||
      Array.from(channels).some(channel => !(channel instanceof Float32Array) || !(channel.buffer instanceof ArrayBuffer)))
    throw new VoicePcmError("invalid-channels");
  const length = channels[0].length;
  if (length === 0 || channels.some(channel => channel.length !== length))
    throw new VoicePcmError("invalid-frames");
  if (length > sampleRate * maxDurationMs / 1000)
    throw new VoicePcmError("duration-limit");
  const frames = Math.floor(length * target / sampleRate);
  if (frames < 1) throw new VoicePcmError("invalid-frames");
  const bytes = headerBytes + frames * 2;
  if (frames > maxFrames || bytes > maxBytes) throw new VoicePcmError("duration-limit");

  // The bounded source planes are snapshotted before the first yield; later
  // UI cancellation or caller mutation never substitutes another waveform.
  // Maximum two planes of 720000 floats = 5760000 bytes of private scratch.
  const owned: Float32Array[] = [];
  let output: Uint8Array<ArrayBuffer> | null = null;
  try {
    for (const channel of channels) owned.push(new Float32Array(channel));
    const mono = owned[0];
    for (let start = 0; start < length; start += BLOCK) {
      checkCancelled(signal);
      const end = Math.min(length, start + BLOCK);
      for (let i = start; i < end; i++) {
        let sum = 0;
        for (const channel of owned) {
          const sample = channel[i];
          if (!Number.isFinite(sample)) throw new VoicePcmError("invalid-samples");
          sum += sample;
        }
        mono[i] = Math.max(-1, Math.min(1, sum / owned.length));
      }
      if (end < length) await yieldTurn(signal);
    }

    output = new Uint8Array(new ArrayBuffer(bytes));
    const view = new DataView(output.buffer);
    header(view, frames);
    const resample = sampleRate === target ? null : bandlimited(mono, sampleRate, target);
    // FIR work is substantially heavier than direct PCM16 encoding. Yield
    // smaller blocks so cancel/close is still cooperative during filtering.
    const outputBlock = resample ? FILTER_BLOCK : BLOCK;
    for (let start = 0; start < frames; start += outputBlock) {
      checkCancelled(signal);
      const end = Math.min(frames, start + outputBlock);
      for (let i = start; i < end; i++) {
        const sample = resample ? resample(i) : mono[i];
        view.setInt16(headerBytes + i * 2, asPcm16(sample), true);
      }
      if (end < frames) await yieldTurn(signal);
    }
    checkCancelled(signal);
    // Blob takes its own byte snapshot; only this clip is returned. The
    // worker rechecks format/duration and actual byte count independently.
    return {blob: new Blob([output], {type: "audio/wav"}), durationMs: Math.ceil(frames * 1000 / target)};
  } finally {
    // Clear our owned views, not the caller's. Not a secure-delete guarantee
    // for engine/browser copies, GC or OS memory; no disk or upload occurs.
    for (const channel of owned) channel.fill(0);
    output?.fill(0);
  }
}

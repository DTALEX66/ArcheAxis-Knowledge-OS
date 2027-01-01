import {describe, expect, it} from "vitest";
import {CANONICAL_VOICE_WAV, encodeCanonicalVoiceWav, type CapturedVoicePcm} from "../companion/CanonicalVoiceWav";
import type {TemporaryVoiceAudio} from "../companion/VoiceCaptureSession";

function pcm(sampleRate: number, ...planes: number[][]): CapturedVoicePcm {
  return {sampleRate, channels: planes.map(values => new Float32Array(values))};
}
function encode(input: CapturedVoicePcm) {
  return encodeCanonicalVoiceWav(input, new AbortController().signal);
}
async function decode(clip: TemporaryVoiceAudio) {
  const bytes = new Uint8Array(await clip.blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const tag = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  return {bytes, view, tag, samples: Array.from({length: (bytes.length - 44) / 2},
    (_, i) => view.getInt16(44 + i * 2, true))};
}

describe("canonical voice PCM conversion (synthetic local samples, not a device or ASR)", () => {
  it("emits exact worker RIFF header, byte lengths, mono PCM16 LE and clip timing", async () => {
    const input = pcm(16_000, [-1, -.5, 0, .5, 1]);
    const clip = await encode(input);
    const {view, bytes, tag, samples} = await decode(clip);
    expect(clip.blob.type).toBe("audio/wav");
    expect(clip.durationMs).toBe(1); // worker ceil(milliseconds) matches decoded frames
    expect(bytes.length).toBe(54);
    expect([tag(0), tag(8), tag(12), tag(36)]).toEqual(["RIFF","WAVE","fmt ","data"]);
    expect(view.getUint32(4, true)).toBe(46);
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint32(28, true)).toBe(32000);
    expect(view.getUint16(32, true)).toBe(2);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(10);
    expect(samples).toEqual([-32768,-16384,0,16384,32767]);
    // A clip is only an input artifact, not an accepted Host receipt or draft.
    expect(Object.keys(clip).sort()).toEqual(["blob","durationMs"]);
    expect(Array.from(input.channels[0])).toEqual([-1,-.5,0,.5,1]);
  });

  it("downmixes equal stereo planes to mono and saturates finite overshoot", async () => {
    const clip = await encode(pcm(16000,[1,.75,-.25,2,-2],[-1,.25,-.75,2,-2]));
    expect((await decode(clip)).samples).toEqual([0,16384,-16384,32767,-32768]);
  });

  it.each([48_000,44_100])("bandlimits before decimation at source rate %s", async rate => {
    function tone(hz: number) {
      return Float32Array.from({length:rate}, (_, i)=>.5*Math.sin(2*Math.PI*hz*i/rate));
    }
    async function amplitude(inputHz: number, outputHz: number) {
      const {samples} = await decode(await encode({sampleRate:rate,channels:[tone(inputHz)]}));
      expect(samples).toHaveLength(16000);
      let re=0, im=0;
      for (let i=0;i<samples.length;i++) {
        const value=samples[i]/32768;
        const phase=2*Math.PI*outputHz*i/16000;
        re += value*Math.cos(phase); im += value*Math.sin(phase);
      }
      return 2*Math.hypot(re,im)/samples.length;
    }
    // Low-frequency passband remains close to input amplitude 0.5.
    const low=await amplitude(1000,1000);
    expect(low).toBeGreaterThan(.49);
    expect(low).toBeLessThan(.51);
    // 9 and 12 kHz are above output Nyquist. Their folded tones must be
    // suppressed by ≥40 dB relative to the original synthetic sine.
    expect(await amplitude(9000,7000)).toBeLessThanOrEqual(.005);
    expect(await amplitude(12000,4000)).toBeLessThanOrEqual(.005);
    const silence=await decode(await encode({sampleRate:rate,channels:[new Float32Array(rate)]}));
    expect(silence.samples.every(value=>value===0)).toBe(true);
  });

  it("fractional 24 kHz filter preserves short DC frames and exact duration", async () => {
    const clip=await encode(pcm(24_000,[.25,.25,.25]));
    expect((await decode(clip)).samples).toEqual([8192,8192]);
    expect(clip.durationMs).toBe(1);
  });

  it("44.1 kHz produces exact ten-millisecond target frame count and DC level", async () => {
    const source = new Float32Array(441).fill(.25);
    const clip = await encode({sampleRate:44100,channels:[source]});
    const {samples} = await decode(clip);
    expect(clip.durationMs).toBe(10);
    expect(samples).toHaveLength(160);
    expect(samples.every(value => value === 8192)).toBe(true);
  });

  it("only full target frames are emitted; filter edge context never adds a frame", async () => {
    const clip = await encode(pcm(48_000, [1,1,1,-1]));
    expect((await decode(clip)).samples).toHaveLength(1);
    expect(clip.durationMs).toBe(1);
  });

  it("exact 15-second stereo 48 kHz ceiling meets real worker byte bound", async () => {
    const planes=[new Float32Array(720000).fill(.125),new Float32Array(720000).fill(.375)];
    const clip = await encode({sampleRate:48000,channels:planes});
    expect(clip.durationMs).toBe(CANONICAL_VOICE_WAV.maxDurationMs);
    expect(clip.blob.size).toBe(CANONICAL_VOICE_WAV.maxBytes);
    const {view, samples} = await decode(clip);
    expect(view.getUint32(40,true)).toBe(480000);
    expect(samples).toHaveLength(240000);
    expect(samples.every(value => value === 8192)).toBe(true);
    expect(planes[0][0]).toBe(.125);
  });

  it.each([8000,15999,48001,96000,44100.5,Infinity,NaN])("rejects unsupported source rate %s", async rate => {
    await expect(encode(pcm(rate,[0,1]))).rejects.toMatchObject({reason:"invalid-rate"});
  });

  it("rejects missing/mismatched/excessive channel planes", async () => {
    await expect(encode({sampleRate:16000,channels:[]})).rejects.toMatchObject({reason:"invalid-channels"});
    await expect(encode(pcm(16000,[1],[1],[1]))).rejects.toMatchObject({reason:"invalid-channels"});
    await expect(encode(pcm(16000,[0,1],[0]))).rejects.toMatchObject({reason:"invalid-frames"});
    await expect(encode({sampleRate:16000,channels:[,new Float32Array([1])] as Float32Array[]}))
      .rejects.toMatchObject({reason:"invalid-channels"});
    await expect(encode({sampleRate:16000,channels:[new Float32Array(new SharedArrayBuffer(8))]}))
      .rejects.toMatchObject({reason:"invalid-channels"});
  });

  it("rejects an empty or sub-frame input instead of fabricating a WAV sample", async () => {
    await expect(encode(pcm(16000,[]))).rejects.toMatchObject({reason:"invalid-frames"});
    await expect(encode(pcm(48000,[1]))).rejects.toMatchObject({reason:"invalid-frames"});
    await expect(encode(pcm(48000,[1,1]))).rejects.toMatchObject({reason:"invalid-frames"});
  });

  it("rejects a clip even one source frame over the actual 15-second limit", async () => {
    await expect(encode({sampleRate:16000,channels:[new Float32Array(240001)]}))
      .rejects.toMatchObject({reason:"duration-limit"});
    await expect(encode({sampleRate:44100,channels:[new Float32Array(661501)]}))
      .rejects.toMatchObject({reason:"duration-limit"});
  });

  it.each([NaN,Infinity,-Infinity])("rejects non-finite sample %s including otherwise-discarded tail", async bad => {
    await expect(encode(pcm(48000,[0,0,0,bad]))).rejects.toMatchObject({reason:"invalid-samples"});
    await expect(encode(pcm(16000,[0],[bad]))).rejects.toMatchObject({reason:"invalid-samples"});
  });

  it("pre-aborted requests do not read PCM, and do not expose the raw abort reason", async () => {
    const abort = new AbortController();
    abort.abort(new Error("synthetic private reason"));
    const unread = {get sampleRate(): number {throw Error("PCM must not be read");},channels: []};
    await expect(encodeCanonicalVoiceWav(unread,abort.signal)).rejects.toMatchObject({name:"VoicePcmError",reason:"cancelled",message:"cancelled"});
  });

  it("real event-loop cancellation during conversion rejects and returns no clip", async () => {
    const c=new AbortController();
    const source=new Float32Array(720000).fill(.25);
    const timer=setTimeout(()=>c.abort("synthetic close"),0);
    let returned: TemporaryVoiceAudio | null = null;
    try {
      const work=encodeCanonicalVoiceWav({sampleRate:48000,channels:[source]},c.signal)
        .then(clip=>{returned=clip;return clip;});
      await expect(work).rejects.toMatchObject({reason:"cancelled"});
      expect(returned).toBeNull();
      expect(source[100]).toBe(.25);
    } finally {clearTimeout(timer);}
  });

  it("cancel during the heavier FIR stage rejects without returning a clip", async () => {
    // Source fits one normalization block; first yield is inside FIR rendering.
    const controller=new AbortController();
    const source=new Float32Array(32768).fill(.25);
    const pending=encodeCanonicalVoiceWav({sampleRate:48000,channels:[source]},controller.signal);
    controller.abort("synthetic filter close");
    await expect(pending).rejects.toMatchObject({reason:"cancelled"});
    expect(source[100]).toBe(.25);
  });

  it("snapshot belongs to the original capture even if caller changes its buffer while yielded", async () => {
    const source = new Float32Array(40000).fill(.5);
    const task=encode({sampleRate:16000,channels:[source]});
    source.fill(-.5);
    const {samples}=await decode(await task);
    expect(samples).toHaveLength(40000);
    expect(samples.every(sample=>sample===16384)).toBe(true);
    expect(source[0]).toBe(-.5);
  });
});

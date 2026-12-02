import { coreCommand } from "../api/core";
import type { OriginalDto } from "../api/generated/core-contract";
import { verifiedOriginal } from "./exchangeProof";

export type FixedSlideSource = { source_id: string; sha256: string };
export type SlideRasterMime = "image/png" | "image/jpeg";
export type NarrationMime = "audio/wav" | "audio/mpeg";
export type SavedSlideMedia = { type: "image" | "video"; id: string; left: number; top: number; width: number; height: number;
  rotate: number; source: FixedSlideSource; poster?: FixedSlideSource };

function invalidMedia(): never { throw new Error("课件固定媒体与来源原件不一致。"); }

const mediaLimit = 8 * 1024 * 1024;
const pngHeader = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82];

async function readFixedSource(source: FixedSlideSource, mime: "image/png" | "image/jpeg" | "video/mp4" | NarrationMime, signal: AbortSignal) {
  signal.throwIfAborted();
  const original = await coreCommand<OriginalDto>("source_original", { source_id: source.source_id });
  signal.throwIfAborted();
  if (original.media_type !== mime || typeof original.content_base64 !== "string"
    || original.content_base64.length > Math.ceil(mediaLimit / 3) * 4) invalidMedia();
  const bytes = await verifiedOriginal(source, original);
  signal.throwIfAborted();
  if (bytes.length < 16 || bytes.length > mediaLimit) invalidMedia();
  return bytes;
}

const jpegFrameMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

export async function readFixedSlidePoster(source: FixedSlideSource, signal: AbortSignal): Promise<Blob> {
  const bytes = await readFixedSource(source, "image/jpeg", signal);
  return verifiedSlideRaster(bytes, "image/jpeg");
}

export function verifiedSlideRaster(bytes: Uint8Array, mime: SlideRasterMime): Blob {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const boundedDimensions = (width: number, height: number) => [width, height].every(size => size >= 1 && size <= 4096);
  if (mime === "image/png") {
    if (bytes.length < 33 || pngHeader.some((byte, index) => bytes[index] !== byte)
      || !boundedDimensions(view.getUint32(16), view.getUint32(20))) invalidMedia();
    return new Blob([new Uint8Array(bytes).buffer], { type: mime });
  }
  if (bytes.length < 16 || view.getUint16(0) !== 0xffd8 || view.getUint16(bytes.length - 2) !== 0xffd9) invalidMedia();
  let offset = 2;
  while (offset + 3 < bytes.length) {
    if (bytes[offset++] !== 0xff) invalidMedia();
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) invalidMedia();
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > bytes.length - 2) invalidMedia();
    if (jpegFrameMarkers.has(marker)) {
      if (length < 8 || length !== 8 + 3 * bytes[offset + 7]) invalidMedia();
      const height = view.getUint16(offset + 3), width = view.getUint16(offset + 5);
      if (!boundedDimensions(width, height)) invalidMedia();
      return new Blob([new Uint8Array(bytes).buffer], { type: mime });
    }
    offset += length;
  }
  return invalidMedia();
}

export async function readFixedSlideMedia(media: SavedSlideMedia, signal: AbortSignal): Promise<Blob> {
  const { type, source } = media;
  const mime = type === "image" ? "image/png" : "video/mp4";
  const bytes = await readFixedSource(source, mime, signal);
  if (type === "image") return verifiedSlideRaster(bytes, "image/png");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ftypSize = view.getUint32(0);
  if (view.getUint32(4) !== 0x66747970 || ftypSize < 16 || ftypSize > Math.min(1024, bytes.length) || ftypSize % 4 !== 0) invalidMedia();
  return new Blob([new Uint8Array(bytes).buffer], { type: mime });
}

/** Only the canonical two-chunk 16-bit mono PCM form used by this archive adapter. */
export function fixedWavDuration(bytes: Uint8Array): number {
  if (bytes.length <= 44 || bytes.length > mediaLimit) return invalidMedia();
  const wav = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rate = wav.getUint32(24, true), dataSize = wav.getUint32(40, true);
  if (wav.getUint32(0) !== 0x52494646 || wav.getUint32(4, true) !== bytes.length - 8
    || wav.getUint32(8) !== 0x57415645 || wav.getUint32(12) !== 0x666d7420
    || wav.getUint32(16, true) !== 16 || wav.getUint16(20, true) !== 1 || wav.getUint16(22, true) !== 1
    || rate < 8000 || rate > 48000 || wav.getUint32(28, true) !== rate * 2
    || wav.getUint16(32, true) !== 2 || wav.getUint16(34, true) !== 16
    || wav.getUint32(36) !== 0x64617461 || dataSize !== bytes.length - 44 || dataSize % 2)
    return invalidMedia();
  return dataSize / (rate * 2);
}

/** Measure the same local MP3 through the browser decoder used for playback. */
export function measuredMp3Duration(bytes: Uint8Array): Promise<number> {
  const audio = document.createElement("audio");
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer], { type: "audio/mpeg" }));
  return new Promise((resolve, reject) => {
    function complete(duration?: number) {
      window.clearTimeout(deadline);
      audio.onloadedmetadata = null;
      audio.onerror = null;
      audio.removeAttribute("src");
      audio.load();
      URL.revokeObjectURL(url);
      if (duration !== undefined && Number.isFinite(duration) && duration > 0 && duration <= 600) resolve(duration);
      else reject(new Error("无法核对课包 MP3 语音长度。"));
    }
    const deadline = window.setTimeout(() => complete(), 8_000);
    audio.preload = "metadata";
    audio.onloadedmetadata = () => complete(audio.duration);
    audio.onerror = () => complete();
    audio.src = url;
  });
}

export async function readFixedNarration(source: FixedSlideSource, signal: AbortSignal, mime: NarrationMime = "audio/wav"): Promise<Blob> {
  const bytes = await readFixedSource(source, mime, signal);
  if (mime === "audio/wav") fixedWavDuration(bytes);
  return new Blob([new Uint8Array(bytes).buffer], { type: mime });
}

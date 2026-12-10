import { object } from "./exchangeProof";

export const H5P_PACKAGE_MAX_BYTES = 8 * 1024 * 1024;
const JSON_MAX_BYTES = 2 * 1024 * 1024;
const CONTENT_MEMBER = "content/content.json";
const decoder = new TextDecoder("utf-8", { fatal: true });

function invalidPackage(): never {
  throw new Error("原件不是受支持的 H5P Course Presentation，或题目结构无法核对。");
}

function contentMember(bytes: Uint8Array): { compressed: Uint8Array; size: number; method: number } {
  if (bytes.length < 22 || bytes.length > H5P_PACKAGE_MAX_BYTES) invalidPackage();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  const target = new TextEncoder().encode(CONTENT_MEMBER);
  const matchesName = (offset: number, length: number) =>
    length === target.length && target.every((byte, i) => bytes[offset + i] === byte);

  let end = bytes.length - 22;
  const searchLimit = Math.max(0, end - 65535);
  while (end >= searchLimit && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--;
  if (end < searchLimit || u16(end + 4) !== 0 || u16(end + 6) !== 0) invalidPackage();
  const entries = u16(end + 10);
  const directory = u32(end + 16);
  if (entries < 1 || entries > 4096 || entries !== u16(end + 8)
    || directory + u32(end + 12) !== end) invalidPackage();

  let selected: ReturnType<typeof contentMember> | undefined;
  let central = directory;
  for (let i = 0; i < entries; i++) {
    if (central + 46 > end || u32(central) !== 0x02014b50) invalidPackage();
    const nameLength = u16(central + 28);
    const next = central + 46 + nameLength + u16(central + 30) + u16(central + 32);
    if (next > end) invalidPackage();
    if (matchesName(central + 46, nameLength)) {
      const method = u16(central + 10);
      const flags = u16(central + 8);
      const size = u32(central + 24);
      const compressedSize = u32(central + 20);
      const local = u32(central + 42);
      if (selected || (method !== 0 && method !== 8) || (flags & 0x2041) !== 0
        || size < 1 || size > JSON_MAX_BYTES || u16(central + 34) !== 0
        || local + 30 > directory || u32(local) !== 0x04034b50
        || u16(local + 6) !== flags || u16(local + 8) !== method
        || !matchesName(local + 30, u16(local + 26))) invalidPackage();
      const start = local + 30 + u16(local + 26) + u16(local + 28);
      if (compressedSize < 1 || start + compressedSize > directory) invalidPackage();
      selected = { compressed: bytes.slice(start, start + compressedSize), size, method };
    }
    central = next;
  }
  if (!selected || central !== end) invalidPackage();
  return selected;
}

async function readContent(bytes: Uint8Array): Promise<unknown> {
  const { compressed, size, method } = contentMember(bytes);
  if (method === 0) {
    if (compressed.length !== size) invalidPackage();
    return JSON.parse(decoder.decode(compressed));
  }
  const owned = new Uint8Array(compressed);
  const reader = new Blob([owned.buffer]).stream()
    .pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const output = new Uint8Array(size);
  let offset = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      if (offset + next.value.length > size) invalidPackage();
      output.set(next.value, offset);
      offset += next.value.length;
    }
  } finally {
    await reader.cancel();
  }
  if (offset !== size) invalidPackage();
  return JSON.parse(decoder.decode(output));
}

export async function h5pQuestionParameters(bytes: Uint8Array, subcontentId: string): Promise<Record<string, unknown>> {
  const presentation = object(object(await readContent(bytes)).presentation);
  if (!Array.isArray(presentation.slides)) invalidPackage();
  let match: Record<string, unknown> | undefined;
  for (const slide of presentation.slides) {
    const elements = object(slide).elements;
    if (elements === undefined) continue;
    if (!Array.isArray(elements)) invalidPackage();
    for (const element of elements) {
      const action = object(element).action;
      if (!action || typeof action !== "object" || Array.isArray(action)) continue;
      const content = object(action);
      if (content.subContentId !== subcontentId) continue;
      if (match || content.library !== "H5P.MultiChoice 1.9") invalidPackage();
      match = object(content.params);
    }
  }
  if (!match) invalidPackage();
  return match;
}

import type { Ref } from "react";

// The Core serves SubRip as application/x-subrip. Show the complete verified
// original as inert text. Conversion and time anchors remain separate actions.
export function readSubRip(bytes: Uint8Array): {text:string} | {error:string} {
  if (bytes.byteLength > 1024 * 1024) return {error:"字幕超过 1 MiB，无法直接预览。原件已保留。"};
  let text: string;
  try {
    text = new TextDecoder("utf-8", {fatal: true}).decode(bytes);
  } catch {
    return {error:"无法按 UTF-8 读取字幕。原件已保留，请将副本另存为 UTF-8 后导入。"};
  }
  for (const char of text) {
    const code = char.charCodeAt(0);
    if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127) {
      return {error:"字幕中包含二进制控制字符，无法直接预览。原件已保留。"};
    }
  }
  return {text};
}

export function subRipPreview(bytes: Uint8Array, ref: Ref<HTMLPreElement> | undefined, alongside: boolean) {
  const decoded = readSubRip(bytes);
  if ("error" in decoded) return <p>{decoded.error}</p>;
  return <pre ref={ref} tabIndex={alongside ? 0 : -1} aria-label={alongside ? "并排原件正文" : "原件正文"}>{decoded.text}</pre>;
}

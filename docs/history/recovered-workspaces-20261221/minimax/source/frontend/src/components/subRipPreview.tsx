import type { Ref } from "react";

// The Core serves SubRip as application/x-subrip. Show the complete verified
// original as inert text. Conversion and time anchors remain separate actions.
export function subRipPreview(bytes: Uint8Array, ref: Ref<HTMLPreElement> | undefined, alongside: boolean) {
  if (bytes.byteLength > 1024 * 1024) return <p>字幕超过 1 MiB，无法直接预览。原件已保留。</p>;
  let text: string;
  try {
    text = new TextDecoder("utf-8", {fatal: true}).decode(bytes);
  } catch {
    return <p>无法按 UTF-8 读取字幕。原件已保留，请将副本另存为 UTF-8 后导入。</p>;
  }
  for (const char of text) {
    const code = char.charCodeAt(0);
    if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127) {
      return <p>字幕中包含二进制控制字符，无法直接预览。原件已保留。</p>;
    }
  }
  return <pre ref={ref} tabIndex={alongside ? 0 : -1} aria-label={alongside ? "并排原件正文" : "原件正文"}>{text}</pre>;
}

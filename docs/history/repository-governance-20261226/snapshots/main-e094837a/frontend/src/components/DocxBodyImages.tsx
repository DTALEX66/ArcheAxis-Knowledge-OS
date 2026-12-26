import { useEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { OriginalDto, SourceMembersDto } from "../api/generated/core-contract";
import { verifiedOriginal } from "../presentation/exchangeProof";

const rasterTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
type Picture = { location: string; part: string; digest: string; label: string; mediaType?: string };

export function DocxBodyImages({ sourceId, structure, text, unresolved }: {
  sourceId: string; structure: unknown; text: string; unresolved: unknown;
}) {
  const [preview, setPreview] = useState<{ picture: Picture; src: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const epoch = useRef(0);
  useEffect(() => () => { epoch.current++; }, []);
  const characters = Array.from(text);
  const pictures: Picture[] = [];
  for (const item of Array.isArray(structure) ? structure : []) {
    if (!item || item.kind !== "embedded_image" || !Array.isArray(item.path)
      || item.path.length !== 3 || !item.path.every((step: unknown) => typeof step === "string")
      || typeof item.member_path !== "string" || !item.member_path
      || typeof item.member_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(item.member_sha256)) continue;
    const label = Number.isSafeInteger(item.char_start) && Number.isSafeInteger(item.char_end)
      && item.char_start >= 0 && item.char_end <= characters.length && item.char_start < item.char_end
      ? characters.slice(item.char_start, item.char_end).join("").replace(/^Image: /, "")
      : item.member_path;
    pictures.push({ location: item.path.join(" / "), part: item.member_path, digest: item.member_sha256,
      label, mediaType: rasterTypes.has(item.member_media_type) ? item.member_media_type : undefined });
  }
  const unresolvedCount = typeof unresolved === "number" && Number.isSafeInteger(unresolved) && unresolved > 0 ? unresolved : 0;
  if (!pictures.length && !unresolvedCount) return null;

  async function open(picture: Picture) {
    const request = ++epoch.current;
    setBusy(true); setPreview(null); setMessage("");
    try {
      const result = await coreCommand<SourceMembersDto>("source_members", { source_id: sourceId });
      if (request !== epoch.current) return;
      if (result?.container_source_id !== sourceId || !Array.isArray(result.members)) throw new Error("member source mismatch");
      const matching = result.members.filter(member => member?.member === picture.part
        && member.origin_ref === `${sourceId}#${picture.part}` && member.sha256 === picture.digest);
      if (matching.length !== 1 || !matching[0].source_id) throw new Error("picture member missing or ambiguous");
      const original = await coreCommand<OriginalDto>("source_original", { source_id: matching[0].source_id });
      if (request !== epoch.current) return;
      await verifiedOriginal(matching[0], original);
      if (request === epoch.current) {
        setPreview({ picture, src: `data:${picture.mediaType};base64,${original.content_base64}` });
      }
    } catch {
      if (request === epoch.current) setMessage("未能核对该图片的包内成员；原 DOCX 和位置记录仍保留。");
    } finally {
      if (request === epoch.current) setBusy(false);
    }
  }

  return <section aria-label="DOCX 正文图片">
    <h4>正文图片</h4>
    {unresolvedCount > 0 ? <p>{unresolvedCount} 处图片关系未解析，未加载外部图片。</p> : null}
    <ul>{pictures.map((picture, index) => <li key={`${picture.location}:${index}`}>
      {picture.mediaType
        ? <button type="button" disabled={busy} onClick={() => void open(picture)}>预览图片 {index + 1} · {picture.label}</button>
        : <span>图片 {index + 1} · {picture.label}（此处理记录没有可预览的图像成员）</span>}
      <small> {picture.location}</small>
    </li>)}</ul>
    {pictures.some(picture => !picture.mediaType) ? <p>旧处理记录可重新转换以提取受支持的图片，其余图片仍随原 DOCX 保留。</p> : null}
    {busy || message ? <p role="status">{busy ? "正在核对包内图片…" : message}</p> : null}
    {preview ? <figure>
      <img className="original-derived-image" src={preview.src} alt={preview.picture.label}
        onError={() => { setPreview(null); setMessage("无法解码此包内图片；原 DOCX 和位置记录仍保留。"); }} />
      <figcaption>{preview.picture.location} · {preview.picture.part}</figcaption>
    </figure> : null}
  </section>;
}

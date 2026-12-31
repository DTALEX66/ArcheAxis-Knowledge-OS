import { Files, FileText } from "lucide-react";

/** The real reader and its isolated example share the same pair of controls. */
export function ReaderContentModes({ body, original, linked, onBody, onOriginal }: {
  body?: boolean; original: boolean; linked: boolean; onBody: () => void; onOriginal: () => void;
}) {
  return <>
    <button type="button" aria-pressed={body} onClick={onBody}><FileText size={16} aria-hidden/>正文</button>
    <button type="button" aria-pressed={original} disabled={!linked} title={!linked ? "此笔记没有关联原件" : undefined}
      data-guide="reader-source" onClick={onOriginal}><Files size={16} aria-hidden/>原件</button>
  </>;
}

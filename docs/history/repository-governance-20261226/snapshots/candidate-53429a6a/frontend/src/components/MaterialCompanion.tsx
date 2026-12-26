import { useState } from "react";
import { normalizeSelectedText } from "../presentation/deepTutorSelection";
import { truncateAtCodePointBoundary } from "../presentation/deepTutorCodepoints";

type Props = {
  quote: string;
  start: number;
  end: number;
  source: string;
  allowDraft: boolean;
  onConceal: () => void;
  onReveal: () => void;
  onDraft: (value: string) => void;
};

// Inspired by DeepTutor's ReadingActionCards. The parent mounts one card for
// an exact, locally verified Core selection. No copy is written to storage.
export function MaterialCompanion({quote, start, end, source, allowDraft, onConceal, onReveal, onDraft}: Props) {
  const [recall, setRecall] = useState("");
  const [mode, setMode] = useState<"read"|"recall"|"compare">("read");
  const condensed = normalizeSelectedText(quote);
  const heading = truncateAtCodePointBoundary(condensed, 72);
  return <section aria-label="片段伴读" className="material-companion" onKeyDown={e=>{
    if(mode==="recall" && e.key==="Escape" && !e.nativeEvent.isComposing && e.keyCode!==229){
      e.preventDefault();e.stopPropagation();onReveal();setMode("compare");
    }
  }}>
    <small>{source} · 第 {start}–{end} 行</small>
    {mode !== "recall" && <pre tabIndex={0} aria-label="本次材料正文">{quote}</pre>}
    {mode === "recall" && <small role="status">本次伴读内的原文已遮挡，独立材料阅读器不受影响。按 Esc 可对照原文。</small>}
    {mode !== "read" && <>
      <label>用自己的话回忆<textarea aria-label="用自己的话回忆" value={recall} maxLength={800}
        placeholder="这段话说明了什么？哪些条件容易遗漏？"
        onChange={e => setRecall(e.target.value)} /></label>
      <small>只在本次选段保留，切换选段或收起后清除。不会自动发送或计入掌握度。</small>
    </>}
    <div className="material-controls">
      {mode === "recall" ?
        <button type="button" onClick={() => { onReveal();setMode("compare"); }}>对照原文</button> :
        <button type="button" onClick={() => { onConceal(); setMode("recall"); }}>{mode === "read" ? "遮住原文，试着回忆" : "再次遮住原文"}</button>}
      <button type="button" disabled={!allowDraft} onClick={() =>
        onDraft("请解释所选片段的关键概念，区分原文与推断，并指出可回查的依据。")}>解释片段</button>
      <button type="button" disabled={!allowDraft || !recall.trim()} onClick={() =>
        onDraft("请对照所选片段，指出我遗漏的条件和需要修正之处。我的回忆：" + recall.trim())}>把回忆填入追问</button>
    </div>
    {mode === "compare" && <p role="status">请对照「{heading}{heading.length < condensed.length ? "…" : ""}」检查遗漏。</p>}
    <small>{allowDraft ? "追问只填入问题框，仍需预览并确认发送。" : "请先处理已有提问，再填入追问。"}</small>
  </section>;
}

import type { JSONContent } from "@tiptap/core";
import { useEffect, useId, useState } from "react";
import type { DocumentDto, ObjectReferenceDto, OriginalDto, SourceDto } from "../api/generated/core-contract";
import { canvasFileTargets, mappedCanvasTexts, readCanvasBackground, verifiedCanvas, type CanvasSource } from "../presentation/canvasDocument";

/** Saved-source projection. Bound references open through the same fixed-version reader. */
export function CanvasDocumentPanel({ source, original, bytes, document, onOpenReference }: { source: SourceDto; original: OriginalDto; bytes: Uint8Array; document?: DocumentDto; onOpenReference?: (target: ObjectReferenceDto) => void }) {
  const identity = JSON.stringify([source.source_id, source.source_revision, document?.document_id, document?.version, document?.content_sha256]);
  const [state, setState] = useState<{ identity: string; canvas?: CanvasSource; texts?: Map<string, string>; targets?: Awaited<ReturnType<typeof canvasFileTargets>>; error?: string }>({ identity });
  const patternId = useId();
  const [selection, setSelection] = useState<{identity: string; nodeId: string; target: Extract<ObjectReferenceDto, {kind:"source"}>}>();
  const [background, setBackground] = useState<{selection: typeof selection; url?: string; width?: number; height?: number; error?: string}>();
  useEffect(() => {
    if (!selection || selection.identity !== identity) return;
    const controller = new AbortController();
    let url: string | undefined;
    void readCanvasBackground(selection.target, controller.signal).then(({blob,width,height}) => {
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setBackground({selection,url,width,height});
    }).catch(() => {
      if (!controller.signal.aborted) setBackground({selection,error:"无法读取固定分组背景。"});
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [identity, selection]);
  useEffect(() => {
    let alive = true;
    setState({ identity });
    void verifiedCanvas(source, original, bytes).then(async canvas => {
      const texts = document ? mappedCanvasTexts(canvas, source, document) : new Map(canvas.nodes.filter(n => n.type === "text").map(n => [n.id, n.text as string]));
      const metadata = (document?.editor_json as JSONContent | undefined)?.attrs?.archeaxis_relations;
      const targets = document && metadata ? await canvasFileTargets(canvas, document) : undefined;
      if (alive) setState({ identity, canvas, texts, targets });
    }).catch(error => { if (alive) setState({ identity, error: error instanceof Error ? error.message : "画布读取未确认；原件仍保留。" }); });
    return () => { alive = false; };
  }, [identity, source, original, bytes, document]);
  const shown: typeof state = state.identity === identity ? state : { identity };
  const canvas = shown.canvas;
  const active = selection?.identity === identity && background?.selection === selection ? background : undefined;
  if (!canvas) return <section aria-label="只读画布"><p role={shown.error ? "alert" : "status"}>{shown.error ?? "正在核对固定画布原件…"}</p></section>;
  const minX = Math.min(0, ...canvas.nodes.map(n => n.x)), minY = Math.min(0, ...canvas.nodes.map(n => n.y));
  const width = Math.max(1, ...canvas.nodes.map(n => n.x + n.width - minX)), height = Math.max(1, ...canvas.nodes.map(n => n.y + n.height - minY));
  const nodes = new Map(canvas.nodes.map(n => [n.id, n]));
  return <section aria-label="只读画布">
    <h4>{document ? `已保存版画布 · v${document.version}` : "固定原件画布"}</h4>
    <p>只读位置与连线示意；完整文字和引用声明列在下方。已绑定的文件节点可阅读对应的笔记、引用块或附件原件。</p>
    {document ? <p>可编辑文本节点的文字，导出使用纯文本。通过「属性与引用」导出已保存版，可随附已绑定且可读取的笔记和附件。</p> : null}
    <svg role="img" aria-label="画布位置与连线示意" viewBox={`${minX} ${minY} ${width} ${height}`} style={{ width: "100%", height: 280, border: "1px solid var(--ax-border)" }}>
      {canvas.edges.map(edge => { const from = nodes.get(edge.fromNode)!, to = nodes.get(edge.toNode)!; return <line key={edge.id} x1={from.x + from.width / 2} y1={from.y + from.height / 2} x2={to.x + to.width / 2} y2={to.y + to.height / 2} stroke="currentColor"><title>{edge.id}{typeof edge.label === "string" ? ` · ${edge.label}` : ""}</title></line>; })}
      {canvas.nodes.map(node => {
        const image = active?.selection?.nodeId === node.id ? active : undefined;
        const loaded = image?.url && !image.error;
        const repeat = loaded && node.backgroundStyle === "repeat";
        const fail = () => setBackground(previous => previous && previous === image ? {...previous, error:"无法显示固定分组背景。"} : previous);
        return <g key={node.id}>
          {repeat ? <defs><pattern id={patternId} x={node.x} y={node.y} width={image?.width} height={image?.height} patternUnits="userSpaceOnUse">
            <image href={image?.url} width={image?.width} height={image?.height} onError={fail} />
          </pattern></defs> : null}
          <rect x={node.x} y={node.y} width={node.width} height={node.height} fill={repeat ? `url(#${patternId})` : "var(--ax-bg-inset, transparent)"} stroke="currentColor" />
          {loaded && !repeat ? <svg x={node.x} y={node.y} width={node.width} height={node.height} overflow="hidden">
            <image href={image?.url} width={node.width} height={node.height}
              preserveAspectRatio={node.backgroundStyle === "ratio" ? "xMidYMid meet" : "xMidYMid slice"} onError={fail} />
          </svg> : null}
          <text x={node.x + 4} y={node.y + 16} fill="currentColor" fontSize={14}>{node.id}</text>
        </g>;
      })}
    </svg>
    <p>{canvas.nodes.length} 个节点 · {canvas.edges.length} 条连线；颜色和边端样式未在示意图复现。</p>
    <ol>{canvas.nodes.map(node => {
      const target = shown.targets?.get(node.id);
      const openLabel = target?.kind === "document" ? `打开笔记 v${target.version}${target.block_id ? " 的引用块" : ""}` : "打开附件原件";
      return <li key={node.id}><strong>{node.id} · {node.type}</strong>
      {node.type === "text" ? <pre style={{ whiteSpace: "pre-wrap" }}>{shown.texts?.get(node.id)}</pre> : node.type === "file" ? <p>文件声明：{String(node.file)}{typeof node.subpath === "string" ? node.subpath : ""}{target && onOpenReference ? <button type="button" onClick={() => onOpenReference(target)}>{openLabel}</button> : "（未打开）"}</p> : node.type === "link" ? <p>链接声明：{String(node.url)}（未打开）</p> : <p>分组：{typeof node.label === "string" ? node.label : "未命名"}{typeof node.background === "string" ? `；背景声明：${node.background}` : ""}
        {node.type === "group" && typeof node.background === "string" ? target?.kind === "source" ?
          <button type="button" onClick={() => setSelection({identity,nodeId:node.id,target})}>显示固定分组背景</button> : "（背景未绑定）" : null}
        {node.type === "group" && selection?.identity === identity && selection.nodeId === node.id ?
          active?.error ? <span role="alert">{active.error}</span> : <span role="status">{active?.url ? "已读取固定分组背景。" : "正在读取固定分组背景…"}</span> : null}
      </p>}
    </li>; })}</ol>
    {canvas.edges.length ? <details><summary>连线声明</summary><ul>{canvas.edges.map(edge => <li key={edge.id}>{edge.id}：{edge.fromNode} → {edge.toNode}{typeof edge.label === "string" ? ` · ${edge.label}` : ""}</li>)}</ul></details> : null}
  </section>;
}

import type { JSONContent } from "@tiptap/core";
import { useEffect, useId, useRef, useState } from "react";
import type { DocumentDto, ObjectReferenceDto, OriginalDto, SourceDto } from "../api/generated/core-contract";
import {
  canvasFileTargets, mappedCanvasEdgeEndpoints, mappedCanvasGeometry, mappedCanvasNodeOrder, mappedCanvasTexts, readCanvasBackground,
  verifiedCanvas, type CanvasEdgeEndpoints, type CanvasGeometryEdit, type CanvasSource,
} from "../presentation/canvasDocument";

function webLink(value: string): URL | undefined {
  const authority = /^https?:\/\/([^/?#]+)/i.exec(value)?.[1];
  if (!authority || authority.includes("@") || /[\u0000-\u0020\u007f\\]/.test(value)) return;
  try {
    return new URL(value);
  } catch {
    return undefined;
  }
}

function CanvasWebLink({ address }: { address: string }) {
  const url = webLink(address);
  const [failed, setFailed] = useState(false);
  const invoke = window.__TAURI__?.core?.invoke;
  return <p>链接声明：{address} {url ? invoke
    ? <button type="button" onClick={() => {
      setFailed(false);
      void invoke("open_canvas_web_link", { address: url.href }).catch(() => setFailed(true));
    }}>打开网页</button>
    : <a href={url.href} target="_blank" rel="noopener noreferrer">打开网页</a>
    : "（此地址无法打开）"}
    {failed && <span role="alert">无法打开网页。可复制上方地址。</span>}
  </p>;
}

function canvasInteger(value: string) {
  const text = value.trim();
  const number = Number(text);
  return /^[+-]?\d+$/.test(text) && Number.isSafeInteger(number) ? number : undefined;
}

function CanvasGeometryEditor({ nodes, blocked, save, moveToFront }: {
  nodes: CanvasSource["nodes"];
  blocked?: string;
  save: (nodeId: string, edit: CanvasGeometryEdit) => Promise<void>;
  moveToFront?: (nodeId: string) => Promise<void>;
}) {
  const [nodeId, setNodeId] = useState("");
  const [draft, setDraft] = useState({ x: "", y: "", width: "", height: "" });
  const [status, setStatus] = useState<{ kind: "error" | "saved"; text: string }>();
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const node = nodes.find(item => item.id === nodeId);
  const x = canvasInteger(draft.x), y = canvasInteger(draft.y);
  const width = canvasInteger(draft.width), height = canvasInteger(draft.height);
  const positionChanged = node && (x !== node.x || y !== node.y);
  const sizeChanged = node && (width !== node.width || height !== node.height);
  const changed = positionChanged || sizeChanged;
  const saveLabel = sizeChanged ? (positionChanged ? "保存位置与尺寸" : "保存节点尺寸") : "保存节点位置";

  function select(id: string) {
    const selection = nodes.find(item => item.id === id);
    setNodeId(id);
    setDraft(selection
      ? { x: String(selection.x), y: String(selection.y), width: String(selection.width), height: String(selection.height) }
      : { x: "", y: "", width: "", height: "" });
    setStatus(undefined);
  }

  function edit(field: keyof typeof draft, value: string) {
    setDraft(previous => ({ ...previous, [field]: value }));
    setStatus(undefined);
  }

  async function submit(operation: () => Promise<void>, success: string, failure: string) {
    if (blocked || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setStatus(undefined);
    try {
      await operation();
      setStatus({ kind: "saved", text: success });
    } catch (error) {
      setStatus({ kind: "error", text: error instanceof Error ? error.message : failure });
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  function apply() {
    if (!node || !changed) return;
    if (x === undefined || y === undefined || width === undefined || height === undefined || width < 1 || height < 1
      || !Number.isSafeInteger(x + width) || !Number.isSafeInteger(y + height)) {
      setStatus({ kind: "error", text: sizeChanged ? "请输入有效的整数坐标和正整数尺寸。" : "请输入可准确保存的整数坐标，位置与节点尺寸须在有效范围内。" });
      return;
    }
    const edit = { position: positionChanged ? { x, y } : undefined, size: sizeChanged ? { width, height } : undefined };
    const success = sizeChanged ? (positionChanged ? "节点位置与尺寸已保存。" : "节点尺寸已保存。") : "节点位置已保存。";
    void submit(() => save(node.id, edit), success, "节点修改保存未确认，已保留输入。");
  }

  return <fieldset className="canvas-document-edit" disabled={saving || Boolean(blocked)}>
    <legend>移动画布节点</legend>
    <label>要移动的节点<select value={nodeId} onChange={event => select(event.target.value)}>
      <option value="">请选择节点</option>
      {nodes.map(item => <option key={item.id} value={item.id}>{item.id} · {item.type}</option>)}
    </select></label>
    {node ? <>
      <label>X 坐标<input type="text" value={draft.x} onChange={event => edit("x", event.target.value)} /></label>
      <label>Y 坐标<input type="text" value={draft.y} onChange={event => edit("y", event.target.value)} /></label>
      <label>节点宽度<input type="text" inputMode="numeric" value={draft.width} onChange={event => edit("width", event.target.value)} /></label>
      <label>节点高度<input type="text" inputMode="numeric" value={draft.height} onChange={event => edit("height", event.target.value)} /></label>
      <button type="button" disabled={!changed} onClick={apply}>{saveLabel}</button>
      {moveToFront && nodes.length > 1 ? <button type="button" disabled={changed || node.id === nodes.at(-1)?.id}
        onClick={() => void submit(() => moveToFront(node.id), "节点叠放顺序已保存。", "节点叠放顺序保存未确认。")}>移到顶层</button> : null}
    </> : null}
    {saving ? <p role="status">正在保存画布修改…</p> : null}
    {blocked ? <p role="status">{blocked}</p> : null}
    {status ? <p role={status.kind === "error" ? "alert" : "status"}>{status.text}</p> : null}
  </fieldset>;
}

function CanvasEdgeEditor({ edges, nodes, blocked, save }: {
  edges: CanvasSource["edges"];
  nodes: CanvasSource["nodes"];
  blocked?: string;
  save: (edgeId: string, endpoints: CanvasEdgeEndpoints) => Promise<void>;
}) {
  const [draft, setDraft] = useState<{ edgeId: string; endpoints: CanvasEdgeEndpoints }>();
  const [status, setStatus] = useState<{ kind: "error" | "saved"; text: string }>();
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const edge = edges.find(item => item.id === draft?.edgeId);
  const unchanged = edge?.fromNode === draft?.endpoints.fromNode && edge?.toNode === draft?.endpoints.toNode;

  function select(edgeId: string) {
    const selection = edges.find(item => item.id === edgeId);
    setDraft(selection ? { edgeId, endpoints: { fromNode: selection.fromNode, toNode: selection.toNode } } : undefined);
    setStatus(undefined);
  }

  function edit(endpoint: keyof CanvasEdgeEndpoints, nodeId: string) {
    setDraft(previous => previous && { ...previous, endpoints: { ...previous.endpoints, [endpoint]: nodeId } });
    setStatus(undefined);
  }

  async function apply() {
    if (!draft || !edge || blocked || unchanged || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setStatus(undefined);
    try {
      await save(edge.id, draft.endpoints);
      setStatus({ kind: "saved", text: "连线端点已保存。" });
    } catch (error) {
      setStatus({ kind: "error", text: error instanceof Error ? error.message : "连线端点保存未确认，已保留选择。" });
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const nodeOptions = nodes.map(node => <option key={node.id} value={node.id}>{node.id} · {node.type}</option>);
  return <fieldset className="canvas-document-edit" disabled={saving || Boolean(blocked)}>
    <legend>调整画布连线</legend>
    <label>要调整的连线<select value={draft?.edgeId ?? ""} onChange={event => select(event.target.value)}>
      <option value="">请选择连线</option>
      {edges.map(item => <option key={item.id} value={item.id}>{item.id} · {item.fromNode} → {item.toNode}</option>)}
    </select></label>
    {draft && edge ? <>
      <label>起点节点<select value={draft.endpoints.fromNode} onChange={event => edit("fromNode", event.target.value)}>{nodeOptions}</select></label>
      <label>终点节点<select value={draft.endpoints.toNode} onChange={event => edit("toNode", event.target.value)}>{nodeOptions}</select></label>
      <button type="button" disabled={unchanged} onClick={() => void apply()}>{saving ? "正在保存连线…" : "保存连线端点"}</button>
    </> : null}
    {blocked ? <p role="status">{blocked}</p> : null}
    {status ? <p role={status.kind === "error" ? "alert" : "status"}>{status.text}</p> : null}
  </fieldset>;
}

/** Saved-source projection. Bound references open through the same fixed-version reader. */
export function CanvasDocumentPanel({ source, original, bytes, document, onOpenReference, onSaveGeometry, onSaveEdgeEndpoints, onMoveNodeToFront, positionBlocked }: {
  source: SourceDto;
  original: OriginalDto;
  bytes: Uint8Array;
  document?: DocumentDto;
  onOpenReference?: (target: ObjectReferenceDto) => void;
  onSaveGeometry?: (canvas: CanvasSource, nodeId: string, edit: CanvasGeometryEdit) => Promise<void>;
  onSaveEdgeEndpoints?: (canvas: CanvasSource, edgeId: string, endpoints: CanvasEdgeEndpoints) => Promise<void>;
  onMoveNodeToFront?: (canvas: CanvasSource, nodeId: string) => Promise<void>;
  positionBlocked?: string;
}) {
  const identity = JSON.stringify([source.source_id, source.source_revision, document?.document_id, document?.version, document?.content_sha256]);
  const [state, setState] = useState<{
    identity: string;
    canvas?: CanvasSource;
    texts?: Map<string, string>;
    geometry?: ReturnType<typeof mappedCanvasGeometry>;
    orderedNodes?: CanvasSource["nodes"];
    edgeEndpoints?: Map<string, CanvasEdgeEndpoints>;
    targets?: Awaited<ReturnType<typeof canvasFileTargets>>;
    error?: string;
  }>({ identity });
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
      const geometry = document ? mappedCanvasGeometry(canvas, source, document) : undefined;
      const orderedNodes = document ? mappedCanvasNodeOrder(canvas, source, document) : undefined;
      const edgeEndpoints = document ? mappedCanvasEdgeEndpoints(canvas, source, document) : undefined;
      const metadata = (document?.editor_json as JSONContent | undefined)?.attrs?.archeaxis_relations;
      const targets = document && metadata ? await canvasFileTargets(canvas, document) : undefined;
      if (alive) setState({ identity, canvas, texts, geometry, orderedNodes, edgeEndpoints, targets });
    }).catch(error => { if (alive) setState({ identity, error: error instanceof Error ? error.message : "画布读取未确认；原件仍保留。" }); });
    return () => { alive = false; };
  }, [identity, source, original, bytes, document]);
  const shown: typeof state = state.identity === identity ? state : { identity };
  const canvas = shown.canvas;
  const active = selection?.identity === identity && background?.selection === selection ? background : undefined;
  if (!canvas) return <section className="canvas-document-preview" aria-label="只读画布"><p role={shown.error ? "alert" : "status"}>{shown.error ?? "正在核对固定画布原件…"}</p></section>;
  const positionedNodes: CanvasSource["nodes"] = (shown.orderedNodes ?? canvas.nodes).map(node => ({
    ...node, ...shown.geometry?.positions.get(node.id), ...shown.geometry?.sizes.get(node.id),
  }));
  const projectedEdges = canvas.edges.map(edge => {
    const endpoints = shown.edgeEndpoints?.get(edge.id);
    return endpoints ? { ...edge, ...endpoints } : edge;
  });
  const minX = Math.min(0, ...positionedNodes.map(n => n.x)), minY = Math.min(0, ...positionedNodes.map(n => n.y));
  const width = Math.max(1, ...positionedNodes.map(n => n.x + n.width - minX)), height = Math.max(1, ...positionedNodes.map(n => n.y + n.height - minY));
  const nodes = new Map(positionedNodes.map(n => [n.id, n]));
  return <>
    {document && onSaveGeometry && positionedNodes.length ? <CanvasGeometryEditor key={identity} nodes={positionedNodes}
      blocked={positionBlocked} save={(nodeId, edit) => onSaveGeometry(canvas, nodeId, edit)}
      moveToFront={onMoveNodeToFront && (nodeId => onMoveNodeToFront(canvas, nodeId))} /> : null}
    {document && onSaveEdgeEndpoints && projectedEdges.length ? <CanvasEdgeEditor key={`${identity}:edges`} edges={projectedEdges} nodes={positionedNodes}
      blocked={positionBlocked} save={(edgeId, endpoints) => onSaveEdgeEndpoints(canvas, edgeId, endpoints)} /> : null}
    <section className="canvas-document-preview" aria-label="只读画布">
    <h4>{document ? `已保存版画布 · v${document.version}` : "固定原件画布"}</h4>
    <p>只读位置与连线示意；完整文字和引用声明列在下方。已绑定的文件节点可阅读对应的笔记、引用块或附件原件。</p>
    {document ? <p>可编辑文本节点的文字，导出使用纯文本。通过「属性与引用」导出已保存版，可随附已绑定且可读取的笔记和附件。</p> : null}
    <svg role="img" aria-label="画布位置与连线示意" viewBox={`${minX} ${minY} ${width} ${height}`} style={{ width: "100%", height: 280, border: "1px solid var(--ax-border)" }}>
      {projectedEdges.map(edge => { const from = nodes.get(edge.fromNode)!, to = nodes.get(edge.toNode)!; return <line key={edge.id} x1={from.x + from.width / 2} y1={from.y + from.height / 2} x2={to.x + to.width / 2} y2={to.y + to.height / 2} stroke="currentColor"><title>{edge.id}{typeof edge.label === "string" ? ` · ${edge.label}` : ""}</title></line>; })}
      {positionedNodes.map(node => {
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
    <ol>{positionedNodes.map(node => {
      const target = shown.targets?.get(node.id);
      const openLabel = target?.kind === "document" ? `打开笔记 v${target.version}${target.block_id ? " 的引用块" : ""}` : "打开附件原件";
      return <li key={node.id}><strong>{node.id} · {node.type}</strong>
      {node.type === "text" ? <pre style={{ whiteSpace: "pre-wrap" }}>{shown.texts?.get(node.id)}</pre> : node.type === "file" ? <p>文件声明：{String(node.file)}{typeof node.subpath === "string" ? node.subpath : ""}{target && onOpenReference ? <button type="button" onClick={() => onOpenReference(target)}>{openLabel}</button> : "（未打开）"}</p> : node.type === "link" ? <CanvasWebLink key={String(node.url)} address={String(node.url)} /> : <p>分组：{typeof node.label === "string" ? node.label : "未命名"}{typeof node.background === "string" ? `；背景声明：${node.background}` : ""}
        {node.type === "group" && typeof node.background === "string" ? target?.kind === "source" ?
          <button type="button" onClick={() => setSelection({identity,nodeId:node.id,target})}>显示固定分组背景</button> : "（背景未绑定）" : null}
        {node.type === "group" && selection?.identity === identity && selection.nodeId === node.id ?
          active?.error ? <span role="alert">{active.error}</span> : <span role="status">{active?.url ? "已读取固定分组背景。" : "正在读取固定分组背景…"}</span> : null}
      </p>}
    </li>; })}</ol>
    {projectedEdges.length ? <details><summary>连线声明</summary><ul>{projectedEdges.map(edge => <li key={edge.id}>{edge.id}：{edge.fromNode} → {edge.toNode}{typeof edge.label === "string" ? ` · ${edge.label}` : ""}</li>)}</ul></details> : null}
    </section>
  </>;
}

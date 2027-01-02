import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type KeyboardEvent, type PointerEvent } from "react";
import { EXPRESSION_LIMITS, expressionTextBytes, validExpressionMedia, type ExpressionDocument, type ExpressionMedia, type ExpressionNode } from "../presentation/expression";
import { useDraftOwner } from "../workspace/draftProtection";
import { useDraftRecoverySource } from "../workspace/draftRecovery";
import { AaosButton } from "../design-system/AaosPrimitives";
import { GripVertical, Trash2 } from "lucide-react";
import "./expression-board.css";

type DragPreview = { id: string; x: number; y: number };
type DragSession = {
  id: string; pointerId: number; x: number; y: number; clientX: number; clientY: number; scale: number; scrollLeft: number; scrollTop: number;
  base: ExpressionDocument; documentKey: string; handle: HTMLButtonElement; preview: DragPreview | null;
};
type DeletedFocusIntent = { kind: "node" | "edge"; removed: string; next?: string; active: Element; documentKey: string };
const NODE_WIDTH = 260, NODE_HEIGHT = 180, NODE_GAP = 24;
type LabelRect = { left: number; top: number; right: number; bottom: number };
type EdgeLabelPlacement = { x: number; y: number; width: number; rect: LabelRect; anchorX: number; anchorY: number; displaced: boolean };
const LABEL_HEIGHT = 36, LABEL_GAP = 6;
const NORMAL_MIN_SCALE = .5, MAX_SCALE = 2;
/** Preserve normal quarter increments, but make a tiny fitted canvas navigable
 * rather than jumping from a few percent directly to 50%. All values are view-only. */
export function stepExpressionScale(scale: number, direction: -1 | 1, floor: number) {
  const step = scale < NORMAL_MIN_SCALE || (direction < 0 && scale <= NORMAL_MIN_SCALE)
    ? (direction > 0 ? Math.min(NORMAL_MIN_SCALE, scale * Math.SQRT2) : scale / Math.SQRT2)
    : scale + direction * .25;
  return Math.max(floor, Math.min(MAX_SCALE, step));
}
/** Pure presentation layout. A label never writes or normalizes expression coordinates. */
export function layoutExpressionEdgeLabels(nodes: readonly ExpressionNode[], edges: ReadonlyArray<ExpressionDocument["edges"][number]>, originX: number, originY: number, width: number, height: number) {
  const rects = new Map(nodes.map(n => [n.id, { left: n.x - originX, top: n.y - originY, right: n.x + n.width - originX, bottom: n.y + n.height - originY }]));
  const result = new Map<string, EdgeLabelPlacement>();
  const separated = (a: LabelRect, b: LabelRect) => a.right + LABEL_GAP <= b.left || b.right + LABEL_GAP <= a.left || a.bottom + LABEL_GAP <= b.top || b.bottom + LABEL_GAP <= a.top;
  // Bounded local collision lookup avoids scanning every node/label on each drag preview.
  const cells = new Map<number, LabelRect[]>(), large: LabelRect[] = [], cellSize = 256, rowStride = Math.ceil(height / cellSize) + 3;
  const range = (r: LabelRect, margin = 0) => [Math.floor((r.left - margin) / cellSize), Math.floor((r.right + margin) / cellSize), Math.floor((r.top - margin) / cellSize), Math.floor((r.bottom + margin) / cellSize)] as const;
  function reserve(r: LabelRect) {
    const [l, d, t, b] = range(r);
    if ((d-l+1)*(b-t+1) > 16) { large.push(r); return; }
    for (let x=l; x<=d; x++) for (let y=t; y<=b; y++) {
      const key=x*rowStride+y, list=cells.get(key);
      if(list)list.push(r);else cells.set(key,[r]);
    }
  }
  function available(r: LabelRect) {
    if (!large.every(other => separated(r,other))) return false;
    const [l,d,t,b]=range(r,LABEL_GAP);
    for(let x=l;x<=d;x++)for(let y=t;y<=b;y++){const list=cells.get(x*rowStride+y);if(list)for(const other of list)if(!separated(r,other))return false;}
    return true;
  }
  rects.forEach(reserve);
  for (const edge of edges) {
    const a = rects.get(edge.fromNode), b = rects.get(edge.toNode);
    if (!edge.label || !a || !b) continue;
    const anchorX = (a.left + a.right + b.left + b.right) / 4, anchorY = (a.top + a.bottom + b.top + b.bottom) / 4;
    // Existing labels are single-line and limited to 240px; reserve a conservative width, including padding.
    const labelWidth = Math.min(240, Math.max(48, Array.from(edge.label).length * 24 + 12));
    const left = Math.min(a.left, b.left), right = Math.max(a.right, b.right), top = Math.min(a.top, b.top), bottom = Math.max(a.bottom, b.bottom);
    const alternatives = [[anchorX, anchorY - LABEL_GAP], [anchorX, top - LABEL_GAP], [anchorX, bottom + LABEL_GAP + LABEL_HEIGHT],
      [left - LABEL_GAP - labelWidth / 2, anchorY + LABEL_HEIGHT / 2], [right + LABEL_GAP + labelWidth / 2, anchorY + LABEL_HEIGHT / 2],
      [anchorX - labelWidth / 2, top - LABEL_GAP], [anchorX + labelWidth / 2, top - LABEL_GAP],
      [anchorX - labelWidth / 2, bottom + LABEL_GAP + LABEL_HEIGHT], [anchorX + labelWidth / 2, bottom + LABEL_GAP + LABEL_HEIGHT]];
    for (const [x0, y0] of alternatives) {
      // Clamp the label box to the existing plane, not the persisted nodes or edge endpoints.
      if (width < labelWidth + 4 || height < LABEL_HEIGHT + 4) break;
      const x = Math.max(labelWidth / 2 + 2, Math.min(width - labelWidth / 2 - 2, x0));
      const y = Math.max(LABEL_HEIGHT + 2, Math.min(height - 2, y0));
      const rect = { left: x - labelWidth / 2, right: x + labelWidth / 2, top: y - LABEL_HEIGHT, bottom: y };
      if (!available(rect)) continue;
      result.set(edge.id, { x, y, width: labelWidth, rect, anchorX, anchorY, displaced: x !== anchorX || y !== anchorY - LABEL_GAP });
      reserve(rect); break;
    }
  }
  return result;
}

function newNodePosition(nodes: readonly ExpressionNode[]) {
  const free = (x: number, y: number) =>
    Math.abs(x) <= EXPRESSION_LIMITS.coordinate && Math.abs(y) <= EXPRESSION_LIMITS.coordinate &&
    nodes.every(n => x + NODE_WIDTH + NODE_GAP <= n.x || n.x + n.width + NODE_GAP <= x ||
      y + NODE_HEIGHT + NODE_GAP <= n.y || n.y + n.height + NODE_GAP <= y);
  // Bounded row-major placement, preserving all already saved positions.
  for (let y = 24; y <= EXPRESSION_LIMITS.coordinate; y += NODE_HEIGHT + NODE_GAP) {
    for (let col = 0; col < 4; col++) {
      const x = 24 + col * (NODE_WIDTH + NODE_GAP);
      if (free(x, y)) return { x, y };
    }
  }
  // A crowded imported layout can occupy the normal placement strip.
  const right = Math.ceil(Math.max(24, ...nodes.map(n => n.x + n.width + NODE_GAP)));
  const left = Math.floor(Math.min(24, ...nodes.map(n => n.x - NODE_WIDTH - NODE_GAP)));
  if (free(right, 24)) return { x: right, y: 24 };
  if (free(left, 24)) return { x: left, y: 24 };
  return null;
}

export interface CanonicalExpressionBoardProps {
  value: ExpressionDocument;
  onChange: (next: ExpressionDocument) => void;
  onAddMedia?: () => Promise<ExpressionMedia | null>;
  /** Host resolves actual Core CAS bytes. No arbitrary URL/HTML is accepted by the board. */
  renderMedia?: (media: ExpressionMedia, node: ExpressionNode) => ReactNode;
  readOnly?: boolean;
  disabled?: boolean;
  documentKey?: string;
  onPendingEditChange?: (pending: boolean) => void;
  /** Display only. The outer workspace can give the same mounted board more room. */
  focused?: boolean;
  onFocusViewChange?: (focused: boolean) => void;
}
function GeometryInput({ label, value, onDraft, onCommit, onCancel, pending }: { label: string; value: string; onDraft: (raw: string) => void; onCommit: () => void; onCancel: () => void; pending: boolean }) {
  return <span className="expression-geometry-input"><input aria-label={label} type="text" inputMode="decimal" value={value} onChange={event => onDraft(event.target.value)} onBlur={onCommit} onKeyDown={event => { if (event.key === "Enter" && !(event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) { event.preventDefault(); onCommit(); } if (event.key === "Escape" && !(event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) { event.preventDefault(); onCancel(); } }} />{pending ? <button type="button" aria-label={`取消${label}修改`} onMouseDown={event => event.preventDefault()} onClick={onCancel}>取消</button> : null}</span>;
}
export function CanonicalExpressionBoard({ value, onChange, onAddMedia, renderMedia, readOnly = false, disabled = false, documentKey = "default", onPendingEditChange, focused=false, onFocusViewChange }: CanonicalExpressionBoardProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null); const [addingMedia, setAddingMedia] = useState(false);
  const drag = useRef<DragSession | null>(null);
  const [dragPreview, setDragPreview] = useState<DragPreview | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const viewportElement=useRef<HTMLDivElement>(null);
  const [manualScale,setManualScale]=useState(1),[fitView,setFitView]=useState(false);
  const [viewSize,setViewSize]=useState({width:0,height:0});
  const pendingViewCenter=useRef<{x:number;y:number}|null>(null);
  const readViewSize=()=>{
    const viewport=viewportElement.current;
    if(viewport) setViewSize(previous=>previous.width===viewport.clientWidth&&previous.height===viewport.clientHeight?previous:{width:viewport.clientWidth,height:viewport.clientHeight});
  };
  useLayoutEffect(()=>{
    readViewSize();
    const viewport=viewportElement.current;
    if(!viewport||typeof ResizeObserver==="undefined")return;
    const observer=new ResizeObserver(readViewSize);observer.observe(viewport);return()=>observer.disconnect();
  },[]);
  useEffect(()=>{setManualScale(1);setFitView(false);pendingViewCenter.current=null;},[documentKey]);
  const nodeElements=useRef(new Map<string,HTMLElement>());
  const addTextElement=useRef<HTMLButtonElement>(null);
  const addEdgeElement=useRef<HTMLButtonElement>(null);
  const deletedFocus=useRef<DeletedFocusIntent|null>(null);
  const edgeListElement=useRef<HTMLUListElement>(null);
  const edgeInputs=useRef(new Map<string,HTMLTextAreaElement>());
  const pendingEdgeFocus=useRef<{id?:string}|null>(null);
  const locked = readOnly || disabled;
  const [geometryDrafts, setGeometryDrafts] = useState<Record<string, string>>({});
  const requestSerial = useRef(0);
  const pendingCallback = useRef(onPendingEditChange); pendingCallback.current = onPendingEditChange;
  const pending = !locked && (Object.keys(geometryDrafts).length > 0 || !!from || !!to || !!label || addingMedia || dragActive);
  const recoveryOwner = useDraftOwner("expression-input");
  useDraftRecoverySource(recoveryOwner, "表达未提交输入", () => pending ? [{ label: `表达未提交输入 · ${documentKey}`, text: JSON.stringify({ geometry: geometryDrafts, connection: { from, to, label }, ...(dragPreview ? { uncommitted_drag: dragPreview } : {}) }, null, 2) }] : []);
  useEffect(() => { onPendingEditChange?.(pending); }, [pending, onPendingEditChange]);
  useEffect(() => {
    requestSerial.current++; pendingEdgeFocus.current=null; deletedFocus.current=null; setGeometryDrafts({}); setFrom(""); setTo(""); setLabel(""); setAddingMedia(false); setError(null); setSelectedId(null); cancelDrag();
  }, [documentKey, locked]);
  useEffect(() => () => { requestSerial.current++; pendingCallback.current?.(false); }, []);
  function clearGeometry(key: string) { setGeometryDrafts(drafts => { const next = { ...drafts }; delete next[key]; return next; }); }
  function draftGeometry(key: string, raw: string, stored: number) {
    if (raw === String(stored)) clearGeometry(key); else setGeometryDrafts(drafts => ({ ...drafts, [key]: raw }));
  }
  function cancelConnection() { setFrom(""); setTo(""); setLabel(""); setError(null); }
  function cancelMedia() { requestSerial.current++; setAddingMedia(false); setError(null); }

  const current = useRef({ value, locked, documentKey }); current.current = { value, locked, documentKey };
  useEffect(() => {
    const state = drag.current;
    if (state && (state.base !== value || state.documentKey !== documentKey || locked)) {
      const changed = state.base !== value && state.documentKey === documentKey && !locked && !!state.preview;
      cancelDrag();
      if (changed) setError("画布已更新，当前拖动未提交；请重新拖动。");
    }
  }, [value, documentKey, locked]);
  const selectedIndex = value.nodes.findIndex(node => node.id === selectedId);
  const selected = value.nodes[selectedIndex];
  const visualNodes = dragPreview && drag.current?.base === value && !locked
    ? value.nodes.map(node => node.id === dragPreview.id ? { ...node, x: dragPreview.x, y: dragPreview.y } : node)
    : value.nodes;
  const originX = Math.min(0, ...visualNodes.map(n => n.x)) - 24;
  const originY = Math.min(0, ...visualNodes.map(n => n.y)) - 24;
  const width = Math.max(600, ...visualNodes.map(n => n.x + n.width - originX + 24));
  const height = Math.max(400, ...visualNodes.map(n => n.y + n.height - originY + 24));
  // Only the rendered plane scales; the persisted coordinates, edges and
  // dimensions never change. Fit is based on the *actual* scrolling viewport.
  const fitted=viewSize.width>2&&viewSize.height>2?Math.min(1,(viewSize.width-2)/width,(viewSize.height-2)/height):1;
  const minimumScale=Math.min(NORMAL_MIN_SCALE,fitted,manualScale);
  const scale=drag.current?.scale??(fitView?fitted:manualScale);
  const percent=scale<.01?"<1%":`${Math.round(scale*100)}%`;
  function changeScale(next:number){
    if(pending||drag.current)return;
    const viewport=viewportElement.current;
    if(viewport)pendingViewCenter.current={x:(viewport.scrollLeft+viewport.clientWidth/2)/scale,y:(viewport.scrollTop+viewport.clientHeight/2)/scale};
    setFitView(false);setManualScale(Math.max(minimumScale,Math.min(MAX_SCALE,next)));
  }
  function fitAll(){
    if(pending||drag.current)return;
    pendingViewCenter.current=null;readViewSize();setFitView(true);
    if(viewportElement.current){viewportElement.current.scrollLeft=0;viewportElement.current.scrollTop=0;}
  }
  useLayoutEffect(()=>{
    const viewport=viewportElement.current;if(!viewport||drag.current)return;
    if(fitView){viewport.scrollLeft=0;viewport.scrollTop=0;}
    else if(pendingViewCenter.current){
      const center=pendingViewCenter.current;pendingViewCenter.current=null;
      viewport.scrollLeft=Math.max(0,center.x*scale-viewport.clientWidth/2);
      viewport.scrollTop=Math.max(0,center.y*scale-viewport.clientHeight/2);
    }
  },[scale,fitView]);
  const nodeMap = new Map(visualNodes.map(n => [n.id, n]));
  const labelPlacements = useMemo(()=>layoutExpressionEdgeLabels(visualNodes, value.edges, originX, originY, width, height), [visualNodes, value.edges, originX, originY, width, height]);
  const crowdedLabels = value.edges.filter(edge => edge.label && !labelPlacements.has(edge.id)).length;
  const noNodes = nodeMap.size === 0;
  useLayoutEffect(()=>{
    const viewport=viewportElement.current;if(drag.current||!selected||!viewport||!viewport.clientWidth||!viewport.clientHeight)return;
    const left=(selected.x-originX)*scale,top=(selected.y-originY)*scale;
    const right=left+Math.min(selected.width*scale,viewport.clientWidth),bottom=top+Math.min(selected.height*scale,viewport.clientHeight);
    if(left<viewport.scrollLeft)viewport.scrollLeft=left;
    else if(right>viewport.scrollLeft+viewport.clientWidth)viewport.scrollLeft=right-viewport.clientWidth;
    if(top<viewport.scrollTop)viewport.scrollTop=top;
    else if(bottom>viewport.scrollTop+viewport.clientHeight)viewport.scrollTop=bottom-viewport.clientHeight;
  // Explicit zoom is centered by pendingViewCenter above. Only a changed
  // selection/geometry should reveal a node, not every display-scale change.
  },[selected?.id,selected?.x,selected?.y,selected?.width,selected?.height,originX,originY,dragPreview]);
  function focusEdgeList(id?:string) {
    const target=id ? edgeInputs.current.get(id) : edgeListElement.current;
    target?.focus();
    target?.scrollIntoView?.({block:"nearest",inline:"nearest"});
  }
  function openEdgeList(id?:string) {
    if(focused) {
      if(pending||!onFocusViewChange)return;
      pendingEdgeFocus.current={id};onFocusViewChange(false);
    } else focusEdgeList(id);
  }
  useLayoutEffect(()=>{
    if(!focused&&pendingEdgeFocus.current){
      const intent=pendingEdgeFocus.current;pendingEdgeFocus.current=null;focusEdgeList(intent.id);
    }
  },[focused]);
  // Only a user-initiated deletion that actually removes the focused DOM can
  // relocate focus. A later document/scope change or user focus movement wins.
  useLayoutEffect(()=>{
    const intent=deletedFocus.current;if(!intent)return;
    if(locked||documentKey!==intent.documentKey){deletedFocus.current=null;return;}
    const remaining=intent.kind==="node"?value.nodes:value.edges;
    if(remaining.some(item=>item.id===intent.removed)){
      if(document.activeElement!==intent.active)deletedFocus.current=null;
      return;
    }
    deletedFocus.current=null;
    const active=document.activeElement;
    if(intent.active.isConnected||(active&&active!==document.body&&active!==document.documentElement))return;
    const neighbor=intent.next?(intent.kind==="node"?nodeElements.current.get(intent.next):edgeInputs.current.get(intent.next)):undefined;
    const target=neighbor??(intent.kind==="node"?addTextElement.current??viewportElement.current:addEdgeElement.current??edgeListElement.current);
    target?.focus({preventScroll:true});
    // Selected surviving nodes are revealed by the existing viewport owner.
    // The inspector/empty-state fallback also needs to be brought into view.
    if(intent.kind==="edge"||!neighbor)target?.scrollIntoView?.({block:"nearest",inline:"nearest"});
  },[value,selectedId,documentKey,locked]);
  function rememberDeletion(kind:DeletedFocusIntent["kind"],removed:string,activeContainer:HTMLElement|undefined){
    const active=document.activeElement;
    if(!active||!activeContainer?.contains(active))return;
    const list=kind==="node"?value.nodes:value.edges;
    const i=list.findIndex(item=>item.id===removed);
    if(i<0)return;
    deletedFocus.current={kind,removed,next:list[i+1]?.id??list[i-1]?.id,active,documentKey};
  }
  function emit(next: ExpressionDocument) { if (!locked) { setError(null); onChange(next); } }
  function updateNode(id: string, patch: Partial<ExpressionNode>) {
    emit({ ...value, nodes: value.nodes.map(n => n.id === id ? { ...n, ...patch } : n) });
  }
  function addNode(type: "text" | "media", media?: ExpressionMedia) {
    if (locked) return;
    if (value.nodes.length >= EXPRESSION_LIMITS.nodes) { setError("节点已达 500 个上限。"); return; }
    const position = newNodePosition(value.nodes);
    if (!position) { setError("默认放置区域没有可用空间；请移动现有节点后重试。"); return; }
    const id = crypto.randomUUID();
    const node: ExpressionNode = { id, type, ...position, width: NODE_WIDTH, height: NODE_HEIGHT, text: "", ...(media ? { media } : {}) };
    emit({ ...value, nodes: [...value.nodes, node] }); setSelectedId(id);
  }
  async function addMedia() {
    if (locked || !onAddMedia || addingMedia) return;
    const serial = ++requestSerial.current;
    setAddingMedia(true);setError(null);
    try { const media = await onAddMedia(); if (serial !== requestSerial.current || current.current.documentKey !== documentKey) return; if (current.current.locked || current.current.value !== value) { setError("画布已变更；请重新选择媒体，避免覆盖当前内容。"); return; } if (media) { if (!validExpressionMedia(media)) { setError("媒体来源、指纹或类型无效；未添加节点。"); } else { addNode("media", media); } } }
    catch { if (serial === requestSerial.current) setError("媒体来源读取失败；未添加节点。"); }
    finally { if (serial === requestSerial.current) setAddingMedia(false); }
  }
  function removeNode(id: string) {
    if(locked)return;
    rememberDeletion("node",id,nodeElements.current.get(id));
    emit({ ...value, nodes: value.nodes.filter(n => n.id !== id), edges: value.edges.filter(e => e.fromNode !== id && e.toNode !== id) });
    setGeometryDrafts(drafts => Object.fromEntries(Object.entries(drafts).filter(([key]) => !key.startsWith(`${id}:`))));
    if (selectedId === id) setSelectedId(null);
  }
  function removeEdge(id:string){
    if(locked)return;
    rememberDeletion("edge",id,edgeInputs.current.get(id)?.closest("li")??undefined);
    emit({...value,edges:value.edges.filter(item=>item.id!==id)});
  }
  function changeNumber(node: ExpressionNode, key: "x" | "y" | "width" | "height", raw: string) {
    const number = Number(raw); const dimension = key === "width" || key === "height";
    if (!raw.trim() || !Number.isFinite(number) || (dimension ? number < 1 || number > EXPRESSION_LIMITS.dimension : Math.abs(number) > EXPRESSION_LIMITS.coordinate)) {
      setError(dimension ? "尺寸需在 1 至 10000 之间。" : "坐标需在 -100000 至 100000 之间。"); return false;
    }
    updateNode(node.id, { [key]: number }); return true;
  }
  function changeText(node: ExpressionNode, text: string) {
    if (expressionTextBytes(text) > EXPRESSION_LIMITS.textBytes) { setError("节点文字超出 16384 字节上限；内容未截断。"); return; }
    updateNode(node.id, { text });
  }
  function move(node: ExpressionNode, x: number, y: number) {
    if (Math.abs(x) > EXPRESSION_LIMITS.coordinate || Math.abs(y) > EXPRESSION_LIMITS.coordinate) { setError("移动超出坐标边界。"); return; }
    updateNode(node.id, { x, y });
  }
  function keyboard(event: KeyboardEvent<HTMLElement>, node: ExpressionNode) {
    if (locked || drag.current || event.isDefaultPrevented() || (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) || (event.target as HTMLElement).closest("input, textarea, select, button")) return;
    const deltas: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const delta = deltas[event.key]; if (!delta) return;
    event.preventDefault(); const step = event.shiftKey ? 10 : 1; move(node, node.x + delta[0] * step, node.y + delta[1] * step);
  }
  function cancelDrag() {
    const state = drag.current;
    drag.current = null; setDragPreview(null); setDragActive(false);
    if (state && Number.isFinite(state.pointerId)) {
      try { if (state.handle.hasPointerCapture?.(state.pointerId)) state.handle.releasePointerCapture(state.pointerId); } catch { /* capture may already be lost */ }
    }
  }
  function pointerDown(event: PointerEvent<HTMLButtonElement>, node: ExpressionNode) {
    if (locked || drag.current || event.button !== 0 || event.isPrimary === false) return;
    if (Object.keys(geometryDrafts).some(key => key.startsWith(`${node.id}:`))) {
      setError("请先完成或取消该节点的位置与尺寸输入。"); return;
    }
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { return; }
    setSelectedId(node.id); event.currentTarget.focus({ preventScroll: true }); setError(null);
    drag.current = { id: node.id, pointerId: event.pointerId, x: node.x, y: node.y,
      clientX: event.clientX, clientY: event.clientY, scale,
      scrollLeft:viewportElement.current?.scrollLeft??0,scrollTop:viewportElement.current?.scrollTop??0,
      base: value, documentKey, handle: event.currentTarget, preview: null };
    setDragActive(true);
  }
  function sameDrag(event: PointerEvent<HTMLButtonElement>) {
    const state = drag.current;
    return state && state.pointerId === event.pointerId && state.handle === event.currentTarget ? state : null;
  }
  function dragStillCurrent(state: DragSession) {
    return !current.current.locked && current.current.documentKey === state.documentKey && current.current.value === state.base;
  }
  function pointerMove(event: PointerEvent<HTMLButtonElement>) {
    const state = sameDrag(event); if (!state) return;
    if (!dragStillCurrent(state)) {
      const changed = state.base !== current.current.value && state.documentKey === current.current.documentKey && !current.current.locked && !!state.preview;
      cancelDrag(); if (changed) setError("画布已更新，当前拖动未提交；请重新拖动。"); return;
    }
    // Convert physical pointer + any viewport scroll delta through the exact
    // scale frozen at pointer-down, never the currently requested zoom.
    const scrollX=(viewportElement.current?.scrollLeft??0)-state.scrollLeft,scrollY=(viewportElement.current?.scrollTop??0)-state.scrollTop;
    const x=state.x+Math.round((event.clientX-state.clientX+scrollX)/state.scale),y=state.y+Math.round((event.clientY-state.clientY+scrollY)/state.scale);
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > EXPRESSION_LIMITS.coordinate || Math.abs(y) > EXPRESSION_LIMITS.coordinate) {
      // An invalid final position must not commit the previous intermediate point.
      state.preview = null; setDragPreview(null); setError("移动超出坐标边界。"); return;
    }
    if (x === state.x && y === state.y) {
      state.preview = null; setDragPreview(null); setError(null); return;
    }
    state.preview = { id: state.id, x, y }; setDragPreview(state.preview); setError(null);
  }
  function pointerUp(event: PointerEvent<HTMLButtonElement>) {
    const state = sameDrag(event); if (!state) return;
    const valid = dragStillCurrent(state);
    // Real PointerEvents report the final release point. Legacy synthetic mouse
    // probes have no pointerId and retain the last observed move instead.
    if (valid && Number.isFinite(event.pointerId)) pointerMove(event);
    const preview = state.preview;
    cancelDrag();
    if (!valid || !preview || (preview.x === state.x && preview.y === state.y)) return;
    const node = value.nodes.find(n => n.id === state.id);
    if (node) move(node, preview.x, preview.y);
  }
  function pointerCancel(event: PointerEvent<HTMLButtonElement>) {
    if (sameDrag(event)) cancelDrag();
  }
  function dragKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "Escape" || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || !drag.current) return;
    event.preventDefault(); event.stopPropagation(); cancelDrag(); setError(null);
  }
  function addEdge() {
    if (locked) return;
    if (!nodeMap.has(from) || !nodeMap.has(to)) { setError("请选择真实起点与终点节点。"); return; }
    if (value.edges.length >= EXPRESSION_LIMITS.edges || expressionTextBytes(label) > EXPRESSION_LIMITS.labelBytes) { setError("连线数量或文字超出上限。"); return; }
    emit({ ...value, edges: [...value.edges, { id: crypto.randomUUID(), fromNode: from, toNode: to, label }] });cancelConnection();
  }
  return <section className="expression-board" aria-label="表达画布" data-focused={focused||undefined}
    onKeyDown={event=>{
      if(!focused||pending||event.key!=="Escape"||event.defaultPrevented||event.nativeEvent.isComposing||event.nativeEvent.keyCode===229||
        (event.target as HTMLElement).closest("input,textarea,select,[contenteditable]"))return;
      event.stopPropagation();event.preventDefault();onFocusViewChange?.(false);
    }}>
    <div className="expression-toolbar" role="group" aria-label="画布工具栏">
      <div className="expression-action-group" role="group" aria-label="节点与连线操作">
        <AaosButton ref={addTextElement} disabled={locked} onClick={() => addNode("text")}>添加文本节点</AaosButton>
        <AaosButton disabled={locked || !onAddMedia || addingMedia} onClick={() => void addMedia()}>{addingMedia ? "读取媒体来源…" : "添加媒体节点"}</AaosButton>
        {addingMedia ? <AaosButton onClick={cancelMedia}>取消媒体添加</AaosButton> : null}
        {crowdedLabels > 0 ? <AaosButton disabled={focused&&(pending||!onFocusViewChange)} onClick={()=>openEdgeList()}>查看 {crowdedLabels} 条重叠标签（连线列表）</AaosButton> : null}
      </div>
      <div className="expression-view-controls" role="group" aria-label="画布视图">
        <AaosButton aria-label="缩小画布" disabled={pending||scale<=minimumScale} onClick={()=>changeScale(stepExpressionScale(scale,-1,minimumScale))}>−</AaosButton>
        <output aria-label="画布缩放比例">{percent}</output>
        <AaosButton aria-label="放大画布" disabled={pending||scale>=MAX_SCALE} onClick={()=>changeScale(stepExpressionScale(scale,1,minimumScale))}>＋</AaosButton>
        <AaosButton disabled={pending} onClick={fitAll} aria-pressed={fitView}>适应全部</AaosButton>
        {/* The live readout above already shows the current percentage; this is the reset action, not a second "100%". */}
        <AaosButton disabled={pending || (!fitView && Math.abs(scale-1)<.001)} title="恢复为 100%" onClick={()=>changeScale(1)}>重置缩放</AaosButton>
        {onFocusViewChange?<AaosButton disabled={pending} aria-pressed={focused} onClick={()=>onFocusViewChange(!focused)}>{focused?"返回工具":"专注画布"}</AaosButton>:null}
      </div>
      <span className="expression-toolbar-summary" role="status" aria-label="当前画布状态" aria-live="polite" aria-atomic="true">节点 {value.nodes.length} · 连线 {value.edges.length}{selected?` · 已选节点 ${selectedIndex+1}${focused?` · ${selected.type==="text"?"文字":"媒体"} · ${selected.width} × ${selected.height}`:""}`:focused?" · 未选中节点":""}</span>
    </div>
    <details aria-label="画布操作"><summary>查看说明</summary><p className="muted">选中节点后用方向键移动，按住 Shift 每次移动 10 个单位。拖动时先预览，松开才更新草稿；Esc 可取消拖动。负坐标原样保留，媒体来自已校验的来源。缩放与专注仅改变视图，不保存任何对象位置；小比例总览可逐级放大后编辑。选中画布上的连线标签可在属性栏阅读全文；拥挤时从连线列表查看。</p></details>
    {error ? <p role="alert">{error}</p> : null}
    <div className="expression-workspace"><div className="expression-canvas-column">
    <div ref={viewportElement} className="expression-viewport" role="region" aria-label="画布滚动区域" tabIndex={0}>
      {noNodes && !locked && <div className="expression-empty-hint">
        <strong>从第一个节点开始</strong>
        <span>添加文字或媒体，再用连线标明它们的关系。</span>
      </div>}
      <div className="expression-extent" style={{width:width*scale,height:height*scale}}>
      <div className="expression-plane" style={{ width, height,transform:`scale(${scale})`,transformOrigin:"top left" }}>
        <svg className="expression-edges" width={width} height={height} aria-hidden="true">{value.edges.map(edge => {
          const a = nodeMap.get(edge.fromNode); const b = nodeMap.get(edge.toNode); if (!a || !b) return null;
          const x1 = a.x + a.width / 2 - originX; const y1 = a.y + a.height / 2 - originY; const x2 = b.x + b.width / 2 - originX; const y2 = b.y + b.height / 2 - originY;
          const label = labelPlacements.get(edge.id);
          return <g key={edge.id} data-connected={!!selected && (selected.id===edge.fromNode || selected.id===edge.toNode)}><line x1={x1} y1={y1} x2={x2} y2={y2} />{label?.displaced ? <path d={`M ${label.anchorX} ${label.anchorY} L ${label.x} ${label.y - 4}`} stroke="var(--ax-accent-bright)" strokeOpacity={0.72} strokeWidth={1} strokeDasharray="3 3" fill="none" className="expression-edge-leader" /> : null}</g>;
        })}</svg>
        {value.edges.map((edge, i) => {
          const label = labelPlacements.get(edge.id);
          if (!label) return null;
          return <button type="button" key={edge.id} className="expression-edge-label" data-context-surface="expression" data-context-identity={JSON.stringify([documentKey,edge.id])} data-context-command="details" data-context-label="查看连线文字" data-connected={!!selected && (selected.id===edge.fromNode || selected.id===edge.toNode)} title={edge.label} aria-label={`连线 ${i + 1}: ${edge.label}`} disabled={focused&&(pending||!onFocusViewChange)} onClick={()=>openEdgeList(edge.id)} style={{ left: label.x, top: label.y, width: label.width, boxSizing: "border-box" }}>{edge.label}</button>;
        })}
        {visualNodes.map((node, i) => <article key={node.id} ref={element=>{if(element)nodeElements.current.set(node.id,element);else nodeElements.current.delete(node.id);}} className="expression-node" data-node-type={node.type} data-selected={selectedId===node.id} aria-current={selectedId===node.id?"true":undefined} data-drag-preview={dragPreview?.id===node.id && drag.current?.base===value && !locked || undefined} aria-label={`节点 ${i + 1}`} tabIndex={0} onFocus={() => setSelectedId(node.id)} onKeyDown={event => keyboard(event, node)} style={{ left: node.x - originX, top: node.y - originY, width: node.width, height: node.height, zIndex: selectedId===node.id?5:4 }}>
          <header><button type="button" aria-label={`拖动节点 ${i + 1}`} disabled={locked} onPointerDown={event => pointerDown(event, node)} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerCancel} onLostPointerCapture={pointerCancel} onKeyDown={dragKey} title="拖动以移动节点"><GripVertical size={15} aria-hidden="true"/>节点 {i + 1}</button><button type="button" aria-label={`删除节点 ${i + 1}`} disabled={locked} onClick={() => removeNode(node.id)} title="删除节点及其连线"><Trash2 size={15} aria-hidden="true"/></button></header>
          {node.type === "media" ? <div className="expression-media" data-media-kind={node.media?.media_type.split("/")[0]}>{node.media && validExpressionMedia(node.media) && renderMedia ? renderMedia(node.media, node) : <p>媒体预览未接通或来源无效。</p>}</div> : null}
          <textarea aria-label={`${node.type === "media" ? "媒体说明" : "节点文字"} ${i + 1}`} value={node.text} readOnly={locked} onChange={event => changeText(node, event.target.value)} />
        </article>)}
      </div></div>
    </div>
    </div><aside hidden={focused} tabIndex={0} className="expression-inspector" aria-label="当前节点属性与连线">
    <label className="expression-picker">当前节点<select aria-label="当前节点" disabled={noNodes} value={selected?.id ?? ""} onChange={e => setSelectedId(e.target.value || null)}><option value="">选择节点</option>{value.nodes.map((n, i) => <option key={n.id} value={n.id}>节点 {i + 1} · {n.type === "text" ? "文字" : "媒体"}</option>)}</select></label>
    {selected ? <fieldset className="expression-properties" disabled={locked}><legend>节点位置与尺寸</legend>{(["x", "y", "width", "height"] as const).map((key, i) => <label key={key}>{["X 坐标", "Y 坐标", "宽度", "高度"][i]}<GeometryInput key={`${documentKey}-${selected.id}-${key}`} label={["X 坐标", "Y 坐标", "宽度", "高度"][i]} value={geometryDrafts[`${selected.id}:${key}`] ?? String(selected[key])} pending={geometryDrafts[`${selected.id}:${key}`] !== undefined} onDraft={raw => draftGeometry(`${selected.id}:${key}`, raw, selected[key])} onCommit={() => { const raw = geometryDrafts[`${selected.id}:${key}`]; if (raw !== undefined && changeNumber(selected, key, raw)) clearGeometry(`${selected.id}:${key}`); }} onCancel={() => { clearGeometry(`${selected.id}:${key}`); setError(null); }} /></label>)}</fieldset> : <p className="muted">{noNodes ? (locked ? "当前画布为空。" : "先添加节点，再选择连线起点和终点。") : "选中节点后可调整位置和尺寸。"}</p>}
    <fieldset className="expression-connect" disabled={locked}><legend>添加连线</legend><label>起点<select aria-label="连线起点" disabled={noNodes} value={from} onChange={e => setFrom(e.target.value)}><option value="">选择起点</option>{value.nodes.map((n, i) => <option key={n.id} value={n.id}>节点 {i + 1}</option>)}</select></label><label>终点<select aria-label="连线终点" disabled={noNodes} value={to} onChange={e => setTo(e.target.value)}><option value="">选择终点</option>{value.nodes.map((n, i) => <option key={n.id} value={n.id}>节点 {i + 1}</option>)}</select></label><label>文字<textarea aria-label="新连线文字" value={label} onChange={e => setLabel(e.target.value)} /></label><button ref={addEdgeElement} type="button" disabled={noNodes} onClick={addEdge}>添加连线</button><button type="button" onClick={cancelConnection} disabled={!from && !to && !label} title={!from && !to && !label?"当前没有未提交的连线":undefined}>取消未提交连线</button></fieldset>
    <ul ref={edgeListElement} tabIndex={-1} className="expression-edge-list" aria-label="连线列表">{value.edges.map((edge, i) => <li key={edge.id}><label>连线 {i + 1}<textarea ref={element=>{if(element)edgeInputs.current.set(edge.id,element);else edgeInputs.current.delete(edge.id);}} aria-label={`连线文字 ${i + 1}`} value={edge.label} readOnly={locked} onChange={e => { if (expressionTextBytes(e.target.value) > EXPRESSION_LIMITS.labelBytes) { setError("连线文字超出 1024 字节上限。"); return; } emit({ ...value, edges: value.edges.map(item => item.id === edge.id ? { ...item, label: e.target.value } : item) }); }} /></label><button type="button" disabled={locked} aria-label={`删除连线 ${i + 1}`} onClick={() => removeEdge(edge.id)}>删除连线</button></li>)}</ul>
    </aside></div>
  </section>;
}

import type { JSONContent } from "@tiptap/core";
import { coreCommand } from "../api/core";
import { ApiError } from "../api/client";
import { assertCoreDto, type DocumentDto, type DocumentRelationsDto, type ObjectReferenceDto, type OriginalDto, type SourceDto } from "../api/generated/core-contract";
import type { PendingOriginal, WorkingState } from "./coreWorkingState";
import { documentRequestIdentity } from "./documentRequestIdentity";
import { object, sameValue, sha256, verifiedOriginal } from "./exchangeProof";
import { OriginalNoteRefused, type OriginalNoteAttempt } from "./originalNoteWrite";

export const CANVAS_ORIGINAL_LIMIT = 8 * 1024 * 1024;
export const CANVAS_EDITOR_LIMIT = 262_144;
const namespace = "archeaxis.canvas-document/v1";
const positionNamespace = "archeaxis.canvas-positions/v1";
const sizeNamespace = "archeaxis.canvas-node-sizes/v1";
const edgeNamespace = "archeaxis.canvas-edge-endpoints/v1";
const orderNamespace = "archeaxis.canvas-node-order/v1";
const textScope = "TEXT_NODE_PLAIN_TEXT_ONLY";
const positionScope = "TEXT_NODE_PLAIN_TEXT_AND_POSITIONS";
const edgeScope = "TEXT_NODE_PLAIN_TEXT_AND_EDGE_ENDPOINTS";
const combinedScope = "TEXT_NODE_PLAIN_TEXT_POSITIONS_AND_EDGE_ENDPOINTS";
const positionAttribute = "archeaxis_canvas_positions";
const sizeAttribute = "archeaxis_canvas_node_sizes";
const edgeAttribute = "archeaxis_canvas_edge_endpoints";
const orderAttribute = "archeaxis_canvas_node_order";
const encodedSize = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
function refuse(message: string): never { throw new Error(message); }
export type CanvasNode = Record<string, unknown> & { id: string; type: "text"|"file"|"link"|"group"; x: number; y: number; width: number; height: number };
export type CanvasEdge = Record<string, unknown> & { id: string; fromNode: string; toNode: string };
export type CanvasSource = { raw: Record<string, unknown>; nodes: CanvasNode[]; edges: CanvasEdge[] };
export type CanvasPosition = { x: number; y: number };
export type CanvasNodeSize = { width: number; height: number };
export type CanvasGeometryEdit = { position?: CanvasPosition; size?: CanvasNodeSize };
export type CanvasEdgeEndpoints = Pick<CanvasEdge, "fromNode" | "toNode">;
export function isCanvasSource(source: SourceDto | null) { return Boolean(source && /\.canvas$/i.test(source.original_name)); }
/** Guard before base64 allocation in shared source readers; other formats retain their limits. */
export function assertCanvasOriginalSize(source: SourceDto, original: OriginalDto, decoded?: Uint8Array): void {
  if (!isCanvasSource(source)) return;
  if (typeof original.content_base64 !== "string" || original.content_base64.length > 4 * Math.ceil(CANVAS_ORIGINAL_LIMIT / 3) || (decoded && decoded.length > CANVAS_ORIGINAL_LIMIT)) refuse("画布原件超过 8 MiB；原件保留，未呈现超限内容。");
}
export function isCanvasEditor(editor: unknown): boolean {
  if (!editor || typeof editor !== "object") return false;
  const attrs = (editor as JSONContent).attrs;
  return Boolean(attrs && Object.hasOwn(attrs, "archeaxis_canvas_document"));
}
function string(value: unknown, label: string): string {
  if (typeof value !== "string") refuse(`${label}不是文字；原件仍保留。`);
  return value as string;
}
function choice(row: Record<string, unknown>, key: string, values: string[]) {
  if (Object.hasOwn(row, key) && !values.includes(row[key] as string)) refuse(`画布 ${key} 声明不受支持。`);
}
function color(row: Record<string, unknown>) {
  if (Object.hasOwn(row, "color") && (typeof row.color !== "string" || !/^([1-6]|#[a-fA-F0-9]{6})$/.test(row.color))) refuse("画布颜色声明无效。");
}
/** Validate the supported Core export shape; unknown fields stay in immutable source bytes. */
export function parseCanvas(bytes: Uint8Array): CanvasSource {
  if (bytes.length > CANVAS_ORIGINAL_LIMIT) refuse("画布原件超过 8 MiB；原件保留，暂不建立编辑映射。");
  const raw = object(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  const nodes = raw.nodes === undefined ? [] : raw.nodes, edges = raw.edges === undefined ? [] : raw.edges;
  if (!Array.isArray(nodes) || !Array.isArray(edges) || nodes.length > 5000 || edges.length > 10000) refuse("画布节点或连线数量／格式超出范围。");
  const ids = new Set<string>();
  for (const value of nodes as unknown[]) {
    const node = object(value), id = string(node.id, "节点编号");
    if (!id || ids.has(id)) refuse("画布节点编号为空或重复。"); ids.add(id);
    for (const key of ["x", "y", "width", "height"]) {
      if (!Number.isSafeInteger(node[key]) || (["width", "height"].includes(key) && (node[key] as number) < 1)) refuse("画布几何无法准确呈现；未改写原值。");
    }
    if (!Number.isSafeInteger((node.x as number) + (node.width as number)) || !Number.isSafeInteger((node.y as number) + (node.height as number))) refuse("画布范围超过可准确呈现的数值范围。");
    color(node);
    if (node.type === "text") string(node.text, "节点文字");
    else if (node.type === "file") { string(node.file, "文件声明"); if (node.subpath !== undefined && !string(node.subpath, "文件位置").startsWith("#")) refuse("文件位置声明无效。"); }
    else if (node.type === "link") string(node.url, "链接声明");
    else if (node.type === "group") { for (const key of ["label", "background"]) if (node[key] !== undefined) string(node[key], "分组声明"); choice(node, "backgroundStyle", ["cover", "ratio", "repeat"]); }
    else refuse("画布包含未知节点类型；未跳过内容并宣称成功。");
  }
  const edgeIds = new Set<string>();
  for (const value of edges as unknown[]) {
    const edge = object(value), id = string(edge.id, "连线编号");
    if (!id || edgeIds.has(id) || !ids.has(string(edge.fromNode, "起点")) || !ids.has(string(edge.toNode, "终点"))) refuse("画布连线编号或端点无法核对。");
    edgeIds.add(id); color(edge);
    for (const key of ["fromSide", "toSide"]) choice(edge, key, ["top", "right", "bottom", "left"]);
    for (const key of ["fromEnd", "toEnd"]) choice(edge, key, ["none", "arrow"]);
    if (edge.label !== undefined) string(edge.label, "连线说明");
  }
  return { raw, nodes: nodes as CanvasNode[], edges: edges as CanvasEdge[] };
}
export async function verifiedCanvas(source: SourceDto, original: OriginalDto, provided?: Uint8Array): Promise<CanvasSource> {
  if (!isCanvasSource(source) || source.source_revision !== source.sha256 || original.source_id !== source.source_id || original.sha256 !== source.sha256 || original.name !== source.original_name || !/^[a-f0-9]{64}$/.test(source.sha256)) refuse("画布原件身份与所选来源不一致。");
  assertCanvasOriginalSize(source, original);
  const bytes = provided ?? Uint8Array.from(atob(original.content_base64), char => char.charCodeAt(0));
  assertCanvasOriginalSize(source, original, bytes);
  if (bytes.length > CANVAS_ORIGINAL_LIMIT || await sha256(bytes) !== source.sha256) refuse("画布原件字节或大小无法核对。");
  return parseCanvas(bytes);
}
export function assertCanvasBudget(editor: unknown, state?: WorkingState, pending?: PendingOriginal, draft?: { id: string; baseVersion: number }) {
  if (encodedSize(editor) > CANVAS_EDITOR_LIMIT) refuse("画布编辑内容超过 256 KiB 工作草稿上限；原件保留，未截断内容或发送保存。");
  if (state) {
    const next = structuredClone(state);
    if (pending) next.pending_original = pending;
    if (draft) next.drafts[draft.id] = { base_version: draft.baseVersion, editor_json: editor as PendingOriginal["editor_json"] };
    if (encodedSize(next) > 1_048_576) refuse("工作草稿总量超过 1 MiB；请先处理已有草稿，原件与本次内容仍保留。");
  }
}
function marker(source: Pick<SourceDto, "source_id"|"source_revision">) {
  return { schema: namespace, source_id: source.source_id, source_revision: source.source_revision, scope: textScope };
}

type CanvasIdentity = Pick<SourceDto, "source_id" | "source_revision">;
type CanvasSnapshot = Pick<DocumentDto, "editor_json" | "source_id" | "source_revision">;

function canvasAttribute(document: CanvasSnapshot, attribute: string) {
  return (document.editor_json as JSONContent | null)?.attrs?.[attribute];
}

function editRows(document: CanvasSnapshot, source: CanvasIdentity, attribute: string, schema: string, field: string, maxRows: number): unknown[] {
  const input = canvasAttribute(document, attribute);
  if (input === undefined) return [];
  if (document.source_id !== source.source_id || document.source_revision !== source.source_revision) refuse("画布修改未绑定此固定原件。");
  const envelope = object(input), rows = envelope[field];
  if (envelope.schema !== schema || envelope.source_id !== source.source_id || envelope.source_revision !== source.source_revision
    || Object.keys(envelope).length !== 4 || !Array.isArray(rows) || !rows.length || rows.length > maxRows) refuse("画布修改声明无法核对。");
  return rows;
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function validGeometry(position: CanvasPosition, size: CanvasNodeSize): boolean {
  return isInteger(position.x) && isInteger(position.y) && isInteger(size.width) && isInteger(size.height)
    && size.width > 0 && size.height > 0
    && Number.isSafeInteger(position.x + size.width) && Number.isSafeInteger(position.y + size.height);
}

export function mappedCanvasGeometry(canvas: CanvasSource, source: CanvasIdentity, document: CanvasSnapshot) {
  const positions = new Map<string, CanvasPosition>();
  const sizes = new Map<string, CanvasNodeSize>();
  const positionRows = editRows(document, source, positionAttribute, positionNamespace, "positions", canvas.nodes.length);
  const sizeRows = editRows(document, source, sizeAttribute, sizeNamespace, "sizes", canvas.nodes.length);
  if (!positionRows.length && !sizeRows.length) return {positions, sizes};
  const nodes = new Map(canvas.nodes.map(node => [node.id, node]));
  for (const entry of positionRows) {
    const row = object(entry);
    const id = string(row.node_id, "画布节点编号");
    if (!nodes.has(id) || positions.has(id) || Object.keys(row).length !== 3 || !isInteger(row.x) || !isInteger(row.y)) refuse("画布节点或坐标无法核对。");
    positions.set(id, {x: row.x, y: row.y});
  }
  for (const entry of sizeRows) {
    const row = object(entry);
    const id = string(row.node_id, "画布节点编号");
    if (!nodes.has(id) || sizes.has(id) || Object.keys(row).length !== 3 || !isInteger(row.width) || !isInteger(row.height)) refuse("画布节点或尺寸无法核对。");
    sizes.set(id, {width: row.width, height: row.height});
  }
  for (const id of new Set([...positions.keys(), ...sizes.keys()])) {
    const node = nodes.get(id)!;
    if (!validGeometry(positions.get(id) ?? node, sizes.get(id) ?? node)) refuse("画布位置或尺寸超出有效范围。");
  }
  return {positions, sizes};
}

export function withCanvasNodeGeometry(canvas: CanvasSource, source: CanvasIdentity, document: CanvasSnapshot, nodeId: string, edit: CanvasGeometryEdit): JSONContent {
  mappedCanvasTexts(canvas, source, document);
  const {positions, sizes} = mappedCanvasGeometry(canvas, source, document);
  const node = canvas.nodes.find(item => item.id === nodeId);
  if (!node) refuse("请选择画布中已有的节点。");
  const previousPosition = positions.get(nodeId) ?? node;
  const previousSize = sizes.get(nodeId) ?? node;
  const position = edit.position ?? previousPosition;
  const size = edit.size ?? previousSize;
  if (!validGeometry(position, size)) refuse("请输入有效的整数坐标和正整数尺寸。");
  const positionChanged = position.x !== previousPosition.x || position.y !== previousPosition.y;
  const sizeChanged = size.width !== previousSize.width || size.height !== previousSize.height;
  const editor = document.editor_json as JSONContent;
  if (!positionChanged && !sizeChanged) return editor;
  const attrs = {...editor.attrs};
  if (positionChanged) {
    if (position.x === node.x && position.y === node.y) positions.delete(nodeId);
    else positions.set(nodeId, {x: position.x, y: position.y});
    if (positions.size) attrs[positionAttribute] = {
      schema: positionNamespace, source_id: source.source_id, source_revision: source.source_revision,
      positions: canvas.nodes.filter(item => positions.has(item.id)).map(item => ({node_id: item.id, ...positions.get(item.id)!})),
    };
    else delete attrs[positionAttribute];
  }
  if (sizeChanged) {
    if (size.width === node.width && size.height === node.height) sizes.delete(nodeId);
    else sizes.set(nodeId, {width: size.width, height: size.height});
    if (sizes.size) attrs[sizeAttribute] = {
      schema: sizeNamespace, source_id: source.source_id, source_revision: source.source_revision,
      sizes: canvas.nodes.flatMap(item => {
        const edit = sizes.get(item.id);
        return edit ? [{node_id: item.id, ...edit}] : [];
      }),
    };
    else delete attrs[sizeAttribute];
  }
  return {...editor, attrs};
}

export function mappedCanvasEdgeEndpoints(canvas: CanvasSource, source: CanvasIdentity, document: CanvasSnapshot): Map<string, CanvasEdgeEndpoints> {
  const endpoints = new Map<string, CanvasEdgeEndpoints>();
  const rows = editRows(document, source, edgeAttribute, edgeNamespace, "edges", canvas.edges.length);
  if (!rows.length) return endpoints;
  const edges = new Set(canvas.edges.map(edge => edge.id));
  const nodes = new Set(canvas.nodes.map(node => node.id));
  for (const value of rows) {
    const row = object(value);
    const id = string(row.edge_id, "连线编号");
    const fromNode = string(row.from_node_id, "连线起点"), toNode = string(row.to_node_id, "连线终点");
    if (Object.keys(row).length !== 3 || !edges.has(id) || endpoints.has(id) || !nodes.has(fromNode) || !nodes.has(toNode)) refuse("画布连线或端点无法核对。");
    endpoints.set(id, {fromNode, toNode});
  }
  return endpoints;
}

export function withCanvasEdgeEndpoints(canvas: CanvasSource, source: CanvasIdentity, document: CanvasSnapshot, edgeId: string, endpoints: CanvasEdgeEndpoints): JSONContent {
  mappedCanvasTexts(canvas, source, document);
  const edits = mappedCanvasEdgeEndpoints(canvas, source, document);
  const edge = canvas.edges.find(item => item.id === edgeId);
  if (!edge || !canvas.nodes.some(node => node.id === endpoints.fromNode) || !canvas.nodes.some(node => node.id === endpoints.toNode)) refuse("请选择画布中已有的连线和端点。");
  const editor = document.editor_json as JSONContent;
  const previous = edits.get(edgeId) ?? edge;
  if (endpoints.fromNode === previous.fromNode && endpoints.toNode === previous.toNode) return editor;
  if (endpoints.fromNode === edge.fromNode && endpoints.toNode === edge.toNode) edits.delete(edgeId);
  else edits.set(edgeId, endpoints);
  const attrs = {...editor.attrs};
  if (edits.size) {
    attrs[edgeAttribute] = {
      schema: edgeNamespace, source_id: source.source_id, source_revision: source.source_revision,
      edges: canvas.edges.flatMap(item => {
        const edit = edits.get(item.id);
        return edit ? [{edge_id: item.id, from_node_id: edit.fromNode, to_node_id: edit.toNode}] : [];
      }),
    };
  } else delete attrs[edgeAttribute];
  return {...editor, attrs};
}
export function mappedCanvasNodeOrder(canvas: CanvasSource, source: CanvasIdentity, document: CanvasSnapshot): CanvasNode[] {
  if (canvasAttribute(document, orderAttribute) === undefined) return canvas.nodes;
  const rows = editRows(document, source, orderAttribute, orderNamespace, "node_ids", canvas.nodes.length);
  const nodes = new Map(canvas.nodes.map(node => [node.id, node]));
  if (rows.length !== nodes.size) refuse("画布叠放顺序缺少固定节点。");
  const ordered = rows.map(value => {
    const id = string(value, "画布节点编号");
    const node = nodes.get(id);
    if (!node) refuse("画布叠放顺序包含重复或未知节点。");
    nodes.delete(id);
    return node;
  });
  if (ordered.every((node, index) => node === canvas.nodes[index])) refuse("画布叠放顺序没有实际变更。");
  return ordered;
}

export function withCanvasNodeInFront(canvas: CanvasSource, source: CanvasIdentity, document: CanvasSnapshot, nodeId: string): JSONContent {
  mappedCanvasTexts(canvas, source, document);
  const order = mappedCanvasNodeOrder(canvas, source, document).map(node => node.id);
  if (!order.includes(nodeId)) refuse("请选择画布中已有的节点。");
  const editor = document.editor_json as JSONContent;
  if (order.at(-1) === nodeId) return editor;
  const nodeIds = [...order.filter(id => id !== nodeId), nodeId];
  const attrs = { ...editor.attrs };
  if (canvas.nodes.every((node, index) => node.id === nodeIds[index])) delete attrs[orderAttribute];
  else attrs[orderAttribute] = {
    schema: orderNamespace, source_id: source.source_id, source_revision: source.source_revision, node_ids: nodeIds,
  };
  return { ...editor, attrs };
}

function blockText(node: JSONContent): string {
  if (!["paragraph", "codeBlock"].includes(node.type ?? "") || (node.content !== undefined && !Array.isArray(node.content))) refuse("画布文本映射已改变；普通文档仍可保存，暂不能重建画布。");
  return (node.content ?? []).map(child => child.type === "hardBreak" ? "\n" : child.type === "text" ? string(child.text, "映射文字") : refuse("映射包含非文字内容；未回填原文。")).join("");
}
export function mappedCanvasTexts(canvas: CanvasSource, source: Pick<SourceDto, "source_id"|"source_revision">, document: Pick<DocumentDto, "editor_json"|"source_id"|"source_revision">): Map<string, string> {
  if (document.source_id !== source.source_id || document.source_revision !== source.source_revision) refuse("文档未绑定此固定画布原件。");
  const editor = object(document.editor_json);
  if (editor.type !== "doc" || !Array.isArray(editor.content)) refuse("画布文档正文无法核对。");
  if (isCanvasEditor(editor) && !sameValue(object(editor.attrs).archeaxis_canvas_document, marker(source))) refuse("画布映射版本或来源声明无法核对。");
  const expected = new Set(canvas.nodes.filter(n => n.type === "text").map(n => n.id)), texts = new Map<string, string>(), blocks = new Set<string>();
  for (const input of editor.content) {
    const node = object(input) as JSONContent, attrs = object(node.attrs);
    const id = string(attrs.canvas_node_id, "画布映射编号"), block = string(attrs.block_id, "正文块编号");
    if (!expected.has(id) || texts.has(id) || !block || new TextEncoder().encode(block).length > 128 || blocks.has(block)) refuse("画布文本映射缺失、重复或指向其他节点；普通文档保存不受此限制。");
    blocks.add(block); texts.set(id, blockText(node));
  }
  if (texts.size !== expected.size) refuse("画布原文本节点没有完整映射；未使用旧文本补齐。");
  return texts;
}
/** File nodes and group background paths come from the already verified original Canvas. */
export async function canvasFileTargets(canvas: CanvasSource, document: DocumentDto) {
  const result = new Map<string, ObjectReferenceDto>();
  const revision = document.source_revision;
  const metadata = (document.editor_json as JSONContent | null)?.attrs?.archeaxis_relations;
  if (!revision || !metadata) return result;
  let envelope: DocumentRelationsDto;
  try {
    envelope = assertCoreDto<DocumentRelationsDto>("DocumentRelationsDto", metadata);
  } catch {
    return result;
  }
  const relations = new Map(envelope.relations.map(relation => [relation.id, relation]));
  if (relations.size !== envelope.relations.length || relations.size > 256) return result;
  const labels = new Set(envelope.relations.map(relation => relation.label));
  await Promise.all(canvas.nodes.map(async node => {
    const background = node.type === "group";
    const path = background ? node.background : node.type === "file" ? node.file : undefined;
    if (typeof path !== "string" || (background && !/\.png$/i.test(path))) return;
    if (/[\\:\0?%]/.test(path) || path.split("/").some(part => !part || part === "." || part === "..")) return;
    const isNote = /\.(md|markdown)$/i.test(path);
    const subpath = background ? undefined : node.subpath;
    if (subpath !== undefined && (!isNote || typeof subpath !== "string" || !subpath.startsWith("#") || !subpath.replace(/^#\^?/u, "").trim())) return;
    const fragmentLabel = subpath === undefined ? "" : `${subpath} (human-selected block)`;
    const field = background ? "background" : "file";
    const label = `Original CAS ${revision} · Canvas ${field}: ${path}${fragmentLabel}`;
    if (!labels.has(label)) return;
    const encoded = new TextEncoder().encode(JSON.stringify([revision, node.id]));
    const relation = relations.get(`canvas_${field}_${await sha256(encoded)}`);
    if (relation?.kind !== "related" || relation.label !== label || relation.presentation !== undefined) return;
    const target = relation.target;
    if (isNote && target.kind === "document" && Number.isSafeInteger(target.version) && Boolean(target.block_id) === (subpath !== undefined)) result.set(node.id, target);
    if (!isNote && target.kind === "source") result.set(node.id, target);
  }));
  return result;
}

const BACKGROUND_LIMIT = 8 * 1024 * 1024;
const PNG_HEADER = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82];

export async function readCanvasBackground(target: Extract<ObjectReferenceDto, {kind:"source"}>, signal: AbortSignal) {
  signal.throwIfAborted();
  const original = await coreCommand<OriginalDto>("source_original", { source_id: target.source_id });
  signal.throwIfAborted();
  if (original.media_type !== "image/png" || typeof original.content_base64 !== "string"
    || original.content_base64.length > Math.ceil(BACKGROUND_LIMIT / 3) * 4) {
    throw new Error("分组背景无法以固定 PNG 读取。");
  }
  const bytes = await verifiedOriginal(target, original);
  signal.throwIfAborted();
  if (bytes.length < 33 || bytes.length > BACKGROUND_LIMIT || PNG_HEADER.some((byte,i) => bytes[i] !== byte)) {
    throw new Error("分组背景无法以固定 PNG 读取。");
  }
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = header.getUint32(16), height = header.getUint32(20);
  if (width < 1 || width > 4096 || height < 1 || height > 4096) {
    throw new Error("分组背景 PNG 尺寸不受支持。");
  }
  return {blob:new Blob([new Uint8Array(bytes).buffer], {type:"image/png"}), width, height};
}


export async function prepareCanvasDocument(source: SourceDto, original: OriginalDto, bytes: Uint8Array): Promise<OriginalNoteAttempt> {
  const canvas = await verifiedCanvas(source, original, bytes), request = `canvas_${crypto.randomUUID()}`;
  const editor: PendingOriginal["editor_json"] = { type: "doc", attrs: { archeaxis_canvas_document: marker(source) }, content: canvas.nodes.filter(n => n.type === "text").map(node => ({ type: "paragraph", attrs: { block_id: crypto.randomUUID(), canvas_node_id: node.id }, content: node.text ? [{ type: "text", text: node.text as string }] : [] })) };
  assertCanvasBudget(editor);
  if (new TextEncoder().encode(source.original_name).length > 1024) refuse("画布标题超过保存范围；原件仍保留。");
  return { id: await documentRequestIdentity(request), body: { create_request_id: request, title: source.original_name, source_id: source.source_id, source_revision: source.source_revision, editor_json: editor } };
}
export async function confirmCanvasDocument(attempt: OriginalNoteAttempt, readOnly: boolean, onDispatch?: () => void): Promise<DocumentDto> {
  if (await documentRequestIdentity(attempt.body.create_request_id) !== attempt.id || !attempt.body.source_id || !attempt.body.source_revision || !isCanvasEditor(attempt.body.editor_json)) refuse("冻结画布创建请求身份不完整。");
  assertCanvasBudget(attempt.body.editor_json);
  const source = await coreCommand<SourceDto>("source_get", { source_id: attempt.body.source_id });
  if (source.source_id !== attempt.body.source_id || source.source_revision !== attempt.body.source_revision || source.original_name !== attempt.body.title) refuse("恢复的画布请求与原件身份不一致。");
  const canvas = await verifiedCanvas(source, await coreCommand<OriginalDto>("source_original", { source_id: source.source_id }));
  const texts = mappedCanvasTexts(canvas, source, { ...attempt.body, source_id: source.source_id, source_revision: source.source_revision });
  if (canvas.nodes.some(n => n.type === "text" && texts.get(n.id) !== n.text)) refuse("冻结创建请求不再对应原画布文字；未重新创建。");
  const validate = (saved: DocumentDto) => {
    const content = attempt.body.editor_json.content!;
    if (saved.document_id !== attempt.id || saved.version !== 1 || saved.title !== attempt.body.title || saved.source_id !== source.source_id || saved.source_revision !== source.source_revision || !/^[a-f0-9]{64}$/.test(saved.content_sha256) || !sameValue(saved.editor_json, attempt.body.editor_json) || saved.blocks?.length !== content.length || saved.text_projection !== content.map(blockText).filter(Boolean).join("\n")) refuse("画布保存身份或完整正文读回不一致；冻结请求仍保留。");
    content.forEach((node, i) => { const block = saved.blocks[i]; if (block.block_id !== node.attrs!.block_id || block.ordinal !== i || block.kind !== node.type || block.text_projection !== blockText(node) || !sameValue(block.node_json, node)) refuse("画布正文块身份读回不一致；冻结请求仍保留。"); });
  };
  let ack: DocumentDto | undefined;
  if (!readOnly) {
    try { onDispatch?.(); ack = await coreCommand<DocumentDto>("document_create", { body: structuredClone(attempt.body) }); }
    catch (error) { if (error instanceof ApiError && [400, 401, 403, 422].includes(error.status)) throw new OriginalNoteRefused("画布创建被明确拒绝。"); throw error; }
    validate(ack);
  }
  const saved = await coreCommand<DocumentDto>("document_version", { document_id: attempt.id, version: 1 });
  validate(saved);
  if (ack && ack.content_sha256 !== saved.content_sha256) refuse("画布创建回执与读回指纹不同；请求仍保留。");
  return saved;
}
export async function verifyCanvasExport(saved: DocumentDto, input: unknown, original?: CanvasSource): Promise<void> {
  const proof = object(input);
  if (proof.document_id !== saved.document_id || proof.version !== saved.version || proof.format !== "canvas" || proof.source_revision !== saved.source_revision || !saved.source_revision || !Array.isArray(proof.files) || proof.files.length !== 2) refuse("画布导出不是所选已保存版本。");
  const files = proof.files.map(object);
  if (files.filter(f => f.path === "document.canvas").length !== 1 || files.filter(f => f.path === "manifest.json").length !== 1 || files.some(f => f.media_type !== "application/json" || typeof f.content !== "string" || new TextEncoder().encode(f.content).length > 24 * 1024 * 1024)) refuse("画布导出文件或格式无法核对。");
  const canvas = files.find(f => f.path === "document.canvas")!, manifest = object(JSON.parse(files.find(f => f.path === "manifest.json")!.content as string));
  const hasPositions = canvasAttribute(saved, positionAttribute) !== undefined;
  const hasEndpoints = canvasAttribute(saved, edgeAttribute) !== undefined;
  const hasOrder = canvasAttribute(saved, orderAttribute) !== undefined;
  const hasSizes = canvasAttribute(saved, sizeAttribute) !== undefined;
  const baseScope = hasEndpoints ? (hasPositions ? combinedScope : edgeScope) : (hasPositions ? positionScope : textScope);
  const orderSuffix = hasOrder ? "_AND_NODE_ORDER" : "";
  const sizeSuffix = hasSizes ? "_AND_NODE_SIZES" : "";
  const scope = `${baseScope === textScope && (hasOrder || hasSizes) ? "TEXT_NODE_PLAIN_TEXT" : baseScope}${orderSuffix}${sizeSuffix}`;
  const lossCodes = ["json_serialization", "text_node_plain_projection", "references_only"];
  if (hasPositions) lossCodes.push("node_positions_projected");
  if (hasEndpoints) lossCodes.push("edge_endpoints_projected");
  if (hasOrder) lossCodes.push("node_order_projected");
  if (hasSizes) lossCodes.push("node_sizes_projected");
  if (manifest.schema !== "archeaxis-canvas-export/v1" || manifest.reconstruction_scope !== scope || !sameValue(manifest.document, saved) || !Array.isArray(manifest.loss) || !lossCodes.every(code => (manifest.loss as unknown[]).some(v => { const loss = object(v); return loss.code === code && typeof loss.message === "string" && loss.message.length > 0; }))) refuse("画布导出快照或内容损失说明不完整。");
  if (await sha256(new TextEncoder().encode(canvas.content as string)) !== manifest.canvas_sha256) refuse("画布导出内容指纹不符。");
  if (original && saved.source_id) {
    const source = {source_id: saved.source_id, source_revision: saved.source_revision};
    const texts = mappedCanvasTexts(original, source, saved);
    const {positions, sizes} = mappedCanvasGeometry(original, source, saved);
    const endpoints = mappedCanvasEdgeEndpoints(original, source, saved);
    const expected = {...original.raw};
    if (Object.hasOwn(original.raw, "nodes")) expected.nodes = mappedCanvasNodeOrder(original, source, saved).map(node => ({
      ...node, ...positions.get(node.id), ...sizes.get(node.id), ...(texts.has(node.id) ? {text: texts.get(node.id)} : {}),
    }));
    if (Object.hasOwn(original.raw, "edges")) expected.edges = original.edges.map(edge => ({...edge, ...endpoints.get(edge.id)}));
    if (!sameValue(JSON.parse(canvas.content as string), expected)) refuse("导出画布与固定原件及当前保存的映射不一致。");
  }
}

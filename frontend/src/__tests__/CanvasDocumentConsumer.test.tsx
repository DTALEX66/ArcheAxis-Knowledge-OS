import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHash, webcrypto } from "node:crypto";
import type { Editor, JSONContent } from "@tiptap/core";
import type { DocumentDto, OriginalDto, SourceDto } from "../api/generated/core-contract";
import { readRepositoryFixture } from "../test/repositoryFixture";
import { CanvasDocumentPanel } from "../components/CanvasDocumentPanel";
import { CanonicalLibrarySpace } from "../spaces/CanonicalLibrarySpace";
import { decodeEditorContent } from "../components/DocumentEditor";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";
import { CoreWorkingStateSession, type WorkingRead, type WorkingState, type WorkingTransport } from "../presentation/coreWorkingState";
import { assertCanvasBudget, assertCanvasOriginalSize, CANVAS_ORIGINAL_LIMIT, confirmCanvasDocument, mappedCanvasEdgeEndpoints, mappedCanvasGeometry, mappedCanvasNodeOrder, mappedCanvasTexts, parseCanvas, prepareCanvasDocument, verifiedCanvas, verifyCanvasExport } from "../presentation/canvasDocument";
import type { OriginalNoteAttempt } from "../presentation/originalNoteWrite";

const vaultCanvas = readRepositoryFixture("obsidianCanvas");

const bridge = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));
vi.mock("../components/CheckPanel", () => ({ CheckPanel: () => null }));
vi.mock("../components/BackupPanel", () => ({ BackupPanel: () => null }));
vi.mock("../components/JobContent", () => ({ JobContent: () => null }));
vi.mock("../components/DocumentBacklinks", () => ({ DocumentBacklinks: () => null }));
vi.mock("../templates/TemplateWorkspace", () => ({ TemplateLauncher: () => null }));
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
function fixture(url = "javascript:window.SHOULD_NOT_RUN=true") {
  const raw = { "plugin:root": { keep: [true, "扩展"] }, nodes: [
    { id: "t1", type: "text", x: -10, y: 0, width: 200, height: 100, text: "中文🙂\n第二行", "plugin:node": { opaque: 3 } },
    { id: "g", type: "group", x: 0, y: 0, width: 500, height: 400, label: "分组", background: "file:///private/image.png" },
    { id: "empty", type: "text", x: 220, y: 0, width: 200, height: 100, text: "" },
    { id: "f", type: "file", x: 0, y: 150, width: 100, height: 40, file: "../../private.pdf", subpath: "#^block" },
    { id: "l", type: "link", x: 150, y: 150, width: 100, height: 40, url },
  ], edges: [{ id: "e", fromNode: "t1", toNode: "f", toEnd: "arrow", label: "引用", "plugin:edge": [1, 2] }] };
  const bytes = new TextEncoder().encode(JSON.stringify(raw)), hash = createHash("sha256").update(bytes).digest("hex");
  const source: SourceDto = { source_id: "src_canvas", source_revision: hash, sha256: hash, original_name: "固定.canvas", imported_at: "2026-11-12" };
  const original: OriginalDto = { source_id: source.source_id, name: source.original_name, sha256: hash, media_type: "application/octet-stream", content_base64: Buffer.from(bytes).toString("base64") };
  return { raw, bytes, source, original };
}
function ack(attempt: OriginalNoteAttempt, version = 1): DocumentDto {
  const editor = structuredClone(attempt.body.editor_json), nodes = editor.content!;
  const text = (node: JSONContent) => (node.content ?? []).map(n => n.type === "hardBreak" ? "\n" : n.text ?? "").join("");
  return { document_id: attempt.id, version, title: attempt.body.title, source_id: attempt.body.source_id!, source_revision: attempt.body.source_revision!, editor_json: editor, content_sha256: digest(editor), text_projection: nodes.map(text).filter(Boolean).join("\n"), blocks: nodes.map((node, ordinal) => ({ block_id: node.attrs!.block_id, kind: node.type!, ordinal, node_json: node, text_projection: text(node), codec_status: "known" })) };
}
function exportProof(saved: DocumentDto, raw: ReturnType<typeof fixture>["raw"]) {
  const original = parseCanvas(new TextEncoder().encode(JSON.stringify(raw)));
  const source = { source_id: saved.source_id!, source_revision: saved.source_revision! };
  const mapped = mappedCanvasTexts(original, source, saved), {positions, sizes} = mappedCanvasGeometry(original, source, saved);
  const endpoints = mappedCanvasEdgeEndpoints(original, source, saved);
  const order = mappedCanvasNodeOrder(original, source, saved).map(node => node.id);
  const rebuilt = structuredClone(raw);
  rebuilt.nodes.forEach(node => {
    if (node.type === "text") node.text = mapped.get(node.id)!;
    const position = positions.get(node.id);
    if (position) Object.assign(node, position);
    const size = sizes.get(node.id);
    if (size) Object.assign(node, size);
  });
  rebuilt.edges.forEach(edge => {
    const next = endpoints.get(edge.id);
    if (next) Object.assign(edge, next);
  });
  const loss = ["json_serialization", "text_node_plain_projection", "references_only"];
  if (positions.size) loss.push("node_positions_projected");
  if (endpoints.size) loss.push("edge_endpoints_projected");
  const baseScope = endpoints.size
    ? (positions.size ? "TEXT_NODE_PLAIN_TEXT_POSITIONS_AND_EDGE_ENDPOINTS" : "TEXT_NODE_PLAIN_TEXT_AND_EDGE_ENDPOINTS")
    : (positions.size ? "TEXT_NODE_PLAIN_TEXT_AND_POSITIONS" : "TEXT_NODE_PLAIN_TEXT_ONLY");
  const hasOrder = order.some((id, index) => id !== original.nodes[index].id);
  const projectedScope = hasOrder || sizes.size ? baseScope.replace(/_ONLY$/, "") : baseScope;
  const scope = `${projectedScope}${hasOrder ? "_AND_NODE_ORDER" : ""}${sizes.size ? "_AND_NODE_SIZES" : ""}`;
  if (sizes.size) loss.push("node_sizes_projected");
  if (hasOrder) {
    loss.push("node_order_projected");
    const nodes = new Map(rebuilt.nodes.map(node => [node.id, node]));
    rebuilt.nodes = order.map(id => nodes.get(id)!);
  }
  const content = JSON.stringify(rebuilt), manifest = { schema: "archeaxis-canvas-export/v1", document: saved, canvas_sha256: createHash("sha256").update(content).digest("hex"), reconstruction_scope: scope, loss: loss.map(code => ({ code, message: code })) };
  return { document_id: saved.document_id, version: saved.version, format: "canvas", source_revision: saved.source_revision, files: [{ path: "document.canvas", media_type: "application/json", content }, { path: "manifest.json", media_type: "application/json", content: JSON.stringify(manifest) }] };
}
let previousScroll: typeof HTMLElement.prototype.scrollIntoView;
beforeEach(() => { bridge.call.mockReset(); vi.stubGlobal("crypto", webcrypto); vi.stubGlobal("__TAURI__", { core: { invoke: vi.fn() } }); previousScroll=HTMLElement.prototype.scrollIntoView;HTMLElement.prototype.scrollIntoView=vi.fn(); });
afterEach(() => { vi.restoreAllMocks();vi.unstubAllGlobals();HTMLElement.prototype.scrollIntoView=previousScroll; });

it("maps every text node including empty text without copying or mutating opaque original fields", async () => {
  const f = fixture(), original = structuredClone(f.raw), attempt = await prepareCanvasDocument(f.source, f.original, f.bytes);
  expect(attempt.body.editor_json.content!.map(n => n.attrs?.canvas_node_id)).toEqual(["t1", "empty"]);
  expect(new Set(attempt.body.editor_json.content!.map(n => n.attrs?.block_id)).size).toBe(2);
  expect(mappedCanvasTexts(parseCanvas(f.bytes), f.source, ack(attempt))).toEqual(new Map([["t1", "中文🙂\n第二行"], ["empty", ""]]));
  expect(f.raw).toEqual(original); expect(attempt.body.editor_json).not.toHaveProperty("nodes");
  expect(bridge.call).not.toHaveBeenCalled();
});
it("refuses source substitution and the independent original, editor and whole-journal budgets before writes", async () => {
  const f = fixture();
  await expect(verifiedCanvas({ ...f.source, source_revision: "f".repeat(64) }, f.original)).rejects.toThrow("身份");
  await expect(verifiedCanvas(f.source, { ...f.original, content_base64: "A".repeat(4 * Math.ceil(CANVAS_ORIGINAL_LIMIT / 3) + 4) })).rejects.toThrow("8 MiB");
  expect(() => parseCanvas(new Uint8Array(CANVAS_ORIGINAL_LIMIT + 1))).toThrow("8 MiB");
  expect(() => assertCanvasOriginalSize(f.source,f.original,new Uint8Array(CANVAS_ORIGINAL_LIMIT+1))).toThrow("8 MiB");
  expect(() => assertCanvasOriginalSize({...f.source,original_name:"large.txt"},f.original,new Uint8Array(CANVAS_ORIGINAL_LIMIT+1))).not.toThrow();
  expect(() => assertCanvasBudget({ content: "中".repeat(100000) })).toThrow("256 KiB");
  const state: WorkingState = { drafts: {}, opened_documents: [], active_document: null, page_id: "03", pending_original: null };
  for (let i = 0; i < 5; i++) state.drafts[`doc${i}`] = { base_version: 1, editor_json: { type: "doc", content: [{ type: "text", text: "x".repeat(220000) }] } };
  expect(() => assertCanvasBudget({ type: "doc", content: [] }, state)).toThrow("1 MiB");
  expect(bridge.call).not.toHaveBeenCalled();
});
it.each(["duplicate-node", "unknown-type", "missing-endpoint", "duplicate-edge", "unsafe-geometry"])("refuses %s without dropping source declarations", kind => {
  const f = fixture();
  if (kind === "duplicate-node") f.raw.nodes[1].id = "t1";
  if (kind === "unknown-type") f.raw.nodes[1].type = "interactive";
  if (kind === "missing-endpoint") f.raw.edges[0].toNode = "absent";
  if (kind === "duplicate-edge") f.raw.edges.push(structuredClone(f.raw.edges[0]));
  if (kind === "unsafe-geometry") f.raw.nodes[0].x = Number.MAX_SAFE_INTEGER + 1;
  expect(() => parseCanvas(new TextEncoder().encode(JSON.stringify(f.raw)))).toThrow();
});
it("renders references and markup as inert text with no external fetch or editing controls", async () => {
  const f = fixture(), fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
  render(<CanvasDocumentPanel source={f.source} original={f.original} bytes={f.bytes}/>);
  await screen.findByText(/javascript:window.SHOULD_NOT_RUN/);
  expect(screen.getByText(/\.\.\/\.\.\/private.pdf/)).toBeInTheDocument();
  expect(document.querySelector("iframe,img,a,script[src],textarea,input")).toBeNull();
  expect(screen.queryByRole("button")).not.toBeInTheDocument(); expect(fetch).not.toHaveBeenCalled(); expect(bridge.call).not.toHaveBeenCalled();
});
it("opens the fixed Canvas web URL only on activation without changing the declaration", async () => {
  const address = "https://EXAMPLE.org/path?q=a%2Bb#heading";
  const f = fixture(address), invoke = vi.fn().mockRejectedValueOnce("CANVAS_LINK_OPEN_FAILED").mockResolvedValueOnce(undefined);
  vi.stubGlobal("__TAURI__", { core: { invoke } });
  render(<CanvasDocumentPanel source={f.source} original={f.original} bytes={f.bytes} />);
  const open = await screen.findByRole("button", { name: "打开网页" });
  expect(invoke).not.toHaveBeenCalled();
  open.focus();
  await userEvent.keyboard("{Enter}");
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(invoke).toHaveBeenCalledWith("open_canvas_web_link", { address: "https://example.org/path?q=a%2Bb#heading" });
  expect(await screen.findByRole("alert")).toHaveTextContent("无法打开网页");
  await userEvent.click(open);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByText("链接声明：" + address)).toBeInTheDocument();
  expect(bridge.call).not.toHaveBeenCalled();
});
it("keeps both canvas edit groups separate from the read-only projection", async () => {
  const f = fixture(), document = ack(await prepareCanvasDocument(f.source, f.original, f.bytes));
  const saved = { source: f.source, original: f.original, bytes: f.bytes, document };
  const geometry = vi.fn(), endpoints = vi.fn();
  const editors = { onSaveGeometry: geometry, onSaveEdgeEndpoints: endpoints };
  const view = render(<CanvasDocumentPanel {...saved} {...editors} />);
  const movement = await screen.findByRole("group", { name: "移动画布节点" });
  const connections = screen.getByRole("group", { name: "调整画布连线" });
  const position = within(movement).getByRole("combobox", { name: "要移动的节点" });
  const link = within(connections).getByRole("combobox", { name: "要调整的连线" });
  expect(movement).toHaveClass("canvas-document-edit");
  expect(connections).toHaveClass("canvas-document-edit");
  const projection = screen.getByRole("region", { name: "只读画布" });
  expect(projection).toHaveClass("canvas-document-preview");
  expect(within(projection).queryByRole("combobox")).toBeNull();
  await userEvent.selectOptions(position, "l");
  expect(link).toHaveValue("");
  view.rerender(<CanvasDocumentPanel {...saved} {...editors} positionBlocked="正在核对资料" />);
  expect(position).toBeDisabled();
  expect(link).toBeDisabled();
  expect(geometry).not.toHaveBeenCalled();
  expect(endpoints).not.toHaveBeenCalled();
  view.rerender(<CanvasDocumentPanel {...saved} />);
  expect(screen.queryByRole("group", { name: "移动画布节点" })).toBeNull();
  expect(screen.queryByRole("group", { name: "调整画布连线" })).toBeNull();
  expect(screen.getByRole("img", { name: "画布位置与连线示意" })).toBeVisible();
});
it("accepts signed integer positions for every node kind and retains rejected input", async () => {
  const f = fixture(), document = ack(await prepareCanvasDocument(f.source, f.original, f.bytes));
  const save = vi.fn().mockRejectedValueOnce(new Error("保存需要重新核对当前版本。"));
  const view = render(<CanvasDocumentPanel source={f.source} original={f.original} bytes={f.bytes} document={document} onSaveGeometry={save} />);
  const controls = within(await screen.findByRole("group", { name: "移动画布节点" }));
  const picker = controls.getByRole("combobox", { name: "要移动的节点" });
  expect(picker).toHaveValue("");
  expect(controls.queryByRole("button", { name: "保存节点位置" })).not.toBeInTheDocument();
  expect(controls.getAllByRole("option").slice(1).map(option => (option as HTMLOptionElement).value)).toEqual(["t1", "g", "empty", "f", "l"]);
  fireEvent.change(picker, { target: { value: "l" } });
  const x = controls.getByRole("textbox", { name: "X 坐标" }), y = controls.getByRole("textbox", { name: "Y 坐标" });
  const apply = controls.getByRole("button", { name: "保存节点位置" });
  expect(x).toHaveValue("150"); expect(y).toHaveValue("150"); expect(apply).toBeDisabled();
  fireEvent.change(x, { target: { value: "1e2" } });
  fireEvent.click(apply);
  expect(controls.getByRole("alert")).toHaveTextContent("请输入可准确保存的整数坐标");
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(x, { target: { value: "-70" } });
  fireEvent.change(y, { target: { value: "+35" } });
  fireEvent.click(apply);
  expect(await controls.findByRole("alert")).toHaveTextContent("保存需要重新核对当前版本。");
  expect(save).toHaveBeenCalledWith(parseCanvas(f.bytes), "l", { position: { x: -70, y: 35 }, size: undefined });
  expect(x).toHaveValue("-70"); expect(y).toHaveValue("+35");
  view.rerender(<CanvasDocumentPanel source={f.source} original={f.original} bytes={f.bytes} document={document} />);
  expect(screen.queryByRole("group", { name: "移动画布节点" })).not.toBeInTheDocument();
  expect(screen.getByRole("img", { name: "画布位置与连线示意" })).toBeInTheDocument();
});
it("provides keyboard-reachable, existing-node endpoint controls and retains a rejected selection", async () => {
  const user = userEvent.setup();
  const f = fixture(), document = ack(await prepareCanvasDocument(f.source, f.original, f.bytes));
  const save = vi.fn().mockRejectedValueOnce(new Error("请重新核对固定连线版本。"));
  const props = { source: f.source, original: f.original, bytes: f.bytes, document };
  const view = render(<CanvasDocumentPanel {...props} onSaveEdgeEndpoints={save} />);
  const controls = within(await screen.findByRole("group", { name: "调整画布连线" }));
  const picker = controls.getByRole("combobox", { name: "要调整的连线" });
  expect(picker).toHaveValue("");
  expect(controls.queryByRole("button", { name: "保存连线端点" })).not.toBeInTheDocument();
  await user.tab();
  expect(picker).toHaveFocus();
  await user.selectOptions(picker, "e");
  const from = controls.getByRole("combobox", { name: "起点节点" });
  const to = controls.getByRole("combobox", { name: "终点节点" });
  const apply = controls.getByRole("button", { name: "保存连线端点" });
  expect(from).toHaveValue("t1"); expect(to).toHaveValue("f"); expect(apply).toBeDisabled();
  expect(within(from).getAllByRole("option").map(option => (option as HTMLOptionElement).value)).toEqual(["t1", "g", "empty", "f", "l"]);
  await user.tab(); expect(from).toHaveFocus();
  await user.selectOptions(from, "g");
  await user.tab(); expect(to).toHaveFocus();
  await user.selectOptions(to, "l");
  await user.tab(); expect(apply).toHaveFocus();
  expect(save).not.toHaveBeenCalled();
  await user.keyboard("{Enter}");
  expect(await controls.findByRole("alert")).toHaveTextContent("请重新核对固定连线版本。");
  expect(save).toHaveBeenCalledWith(parseCanvas(f.bytes), "e", { fromNode: "g", toNode: "l" });
  expect(from).toHaveValue("g"); expect(to).toHaveValue("l");
  const line = screen.getByRole("img", { name: "画布位置与连线示意" }).querySelector("line");
  expect(line).toHaveAttribute("x1", "90"); expect(line).toHaveAttribute("x2", "50");
  view.rerender(<CanvasDocumentPanel {...props} />);
  expect(screen.queryByRole("group", { name: "调整画布连线" })).not.toBeInTheDocument();
});
it("opens only the exact pinned group background and releases the preview on close", async () => {
  const { raw, source: seed, original: seedOriginal } = fixture();
  raw.nodes[1].background = "assets/pixel.png";
  const bytes = new TextEncoder().encode(JSON.stringify(raw));
  const revision = createHash("sha256").update(bytes).digest("hex");
  const source = { ...seed, source_revision: revision, sha256: revision };
  const original = { ...seedOriginal, sha256: revision, content_base64: Buffer.from(bytes).toString("base64") };
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMioAAAAASUVORK5CYII=";
  const sha256 = createHash("sha256").update(Buffer.from(png, "base64")).digest("hex");
  const target = { kind: "source", source_id: "src_background", sha256 };
  const attempt = await prepareCanvasDocument(source, original, bytes);
  attempt.body.editor_json.attrs!.archeaxis_relations = { schema: "archeaxis.relations/v1", relations: [{
    id: `canvas_background_${digest([revision, "g"])}`, kind: "related", target,
    label: `Original CAS ${revision} · Canvas background: assets/pixel.png`,
  }] };
  bridge.call.mockResolvedValue({ ...target, media_type: "image/png", name: "pixel.png", content_base64: "AAAA" });
  const create = vi.fn(() => "blob:pinned-canvas-background"), revoke = vi.fn();
  vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: create, revokeObjectURL: revoke }));
  const view = render(<CanvasDocumentPanel source={source} original={original} bytes={bytes} document={ack(attempt)}/>);
  const show = await screen.findByRole("button", { name: "显示固定分组背景" });
  expect(bridge.call).not.toHaveBeenCalled();
  fireEvent.click(show);
  await screen.findByText("无法读取固定分组背景。");
  expect(create).not.toHaveBeenCalled();
  bridge.call.mockResolvedValue({ ...target, media_type: "image/png", name: "pixel.png", content_base64: png });
  fireEvent.click(show);
  await screen.findByText("已读取固定分组背景。");
  expect(bridge.call).toHaveBeenLastCalledWith("source_original", { source_id: target.source_id });
  expect(view.container.querySelector("image")).toHaveAttribute("href", "blob:pinned-canvas-background");
  view.unmount();
  expect(revoke).toHaveBeenCalledWith("blob:pinned-canvas-background");
});
it("opens only the saved Markdown version bound to the verified Vault file node", async () => {
  const bytes = new TextEncoder().encode(vaultCanvas);
  const revision = createHash("sha256").update(bytes).digest("hex");
  const originalName = "vault.canvas";
  const source = { ...fixture().source, original_name: originalName, source_revision: revision, sha256: revision };
  const original = { ...fixture().original, name: originalName, sha256: revision, content_base64: Buffer.from(bytes).toString("base64") };
  const attempt = await prepareCanvasDocument(source, original, bytes);
  const id = (node: string) => `canvas_file_${digest([revision, node])}`;
  const target = { kind: "document", document_id: "doc_atomic", version: 1 };
  attempt.body.editor_json.attrs!.archeaxis_relations = {
    schema: "archeaxis.relations/v1", relations: [
      { id: id("n-atomic"), kind: "related", label: `Original CAS ${revision} · Canvas file: notes/atomic.md`, target },
      { id: id("n-index"), kind: "related", label: `Original CAS ${revision} · Canvas file: notes/index.md`, target: { ...target, block_id: "some-block" } },
    ],
  };
  const open = vi.fn();
  const props = { source, original, bytes, onOpenReference: open };
  const view = render(<CanvasDocumentPanel {...props} document={ack(attempt, 3)}/>);
  fireEvent.click(await screen.findByRole("button", { name: "打开笔记 v1" }));
  expect(open).toHaveBeenCalledWith(target);
  expect(screen.getAllByRole("button")).toHaveLength(1);
  expect(document.querySelector("a, iframe")).toBeNull();
  view.rerender(<CanvasDocumentPanel {...props}/>);
  await screen.findByText("固定原件画布");
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(bridge.call).not.toHaveBeenCalled();
});
it("opens the fixed attachment and selected block bound to distinct Canvas file nodes", async () => {
  const canvas = JSON.parse(vaultCanvas) as { nodes: Array<{ id: string; subpath?: string }> };
  canvas.nodes.find(node => node.id === "n-index")!.subpath = "#Heading";
  const bytes = new TextEncoder().encode(JSON.stringify(canvas));
  const revision = createHash("sha256").update(bytes).digest("hex");
  const originalName = "vault.canvas";
  const source = { ...fixture().source, original_name: originalName, source_revision: revision, sha256: revision };
  const original = { ...fixture().original, name: originalName, sha256: revision, content_base64: Buffer.from(bytes).toString("base64") };
  const attempt = await prepareCanvasDocument(source, original, bytes);
  const attachment = { kind: "source", source_id: "src_diagram", sha256: "d".repeat(64) };
  const block = { kind: "document", document_id: "doc_index", version: 1, block_id: "heading" };
  attempt.body.editor_json.attrs!.archeaxis_relations = {
    schema: "archeaxis.relations/v1", relations: [
      { id: `canvas_file_${digest([revision, "n-diagram"])}`, kind: "related", label: `Original CAS ${revision} · Canvas file: attachments/diagram.png`, target: attachment },
      { id: `canvas_file_${digest([revision, "n-index"])}`, kind: "related", label: `Original CAS ${revision} · Canvas file: notes/index.md#Heading (human-selected block)`, target: block },
    ],
  };
  const open = vi.fn();
  render(<CanvasDocumentPanel source={source} original={original} bytes={bytes} document={ack(attempt, 3)} onOpenReference={open}/>);
  fireEvent.click(await screen.findByRole("button", { name: "打开附件原件" }));
  fireEvent.click(screen.getByRole("button", { name: "打开笔记 v1 的引用块" }));
  expect(open.mock.calls).toEqual([[attachment], [block]]);
});
it("leaves empty Canvas without invented text nodes and refuses edited mappings without reverting old text", async () => {
  const f = fixture(), attempt = await prepareCanvasDocument(f.source, f.original, f.bytes), saved = ack(attempt);
  (saved.editor_json as JSONContent).content!.pop();
  expect(() => mappedCanvasTexts(parseCanvas(f.bytes), f.source, saved)).toThrow("完整映射");
  expect(parseCanvas(new TextEncoder().encode("{}"))).toEqual({ raw: {}, nodes: [], edges: [] });
  expect(f.raw.nodes[0].text).toBe("中文🙂\n第二行");
});
it("recovers a lost create ACK by fixed V1 readback and rejects a mismatched block identity", async () => {
  const f = fixture(), attempt = await prepareCanvasDocument(f.source, f.original, f.bytes); let saved = ack(attempt);
  bridge.call.mockImplementation(async op => { if (op === "source_get") return f.source; if (op === "source_original") return f.original; if (op === "document_create") throw new Error("ACK lost"); if (op === "document_version") return structuredClone(saved); throw new Error(op); });
  await expect(confirmCanvasDocument(attempt, false)).rejects.toThrow("ACK lost");
  expect(await confirmCanvasDocument(structuredClone(attempt), true)).toEqual(saved);
  expect(bridge.call.mock.calls.filter(([op]) => op === "document_create")).toHaveLength(1);
  saved = structuredClone(saved); saved.blocks[0].block_id = "other";
  await expect(confirmCanvasDocument(attempt, true)).rejects.toThrow("块身份");
  expect(bridge.call).toHaveBeenLastCalledWith("document_version", { document_id: attempt.id, version: 1 });
});
it("verifies fixed export files, actual string hash, selected snapshot and loss scope", async () => {
  const f = fixture(), saved = ack(await prepareCanvasDocument(f.source, f.original, f.bytes)), proof = exportProof(saved, f.raw);
  await expect(verifyCanvasExport(saved, proof)).resolves.toBeUndefined();
  for (const mutate of [
    (p: typeof proof) => { p.files[0].path = "../escape.canvas"; },
    (p: typeof proof) => { p.files[0].content += " "; },
    (p: typeof proof) => { p.version++; },
    (p: typeof proof) => { const m = JSON.parse(p.files[1].content); m.document.content_sha256 = "0".repeat(64); p.files[1].content = JSON.stringify(m); },
    (p: typeof proof) => { const m = JSON.parse(p.files[1].content); m.loss = []; p.files[1].content = JSON.stringify(m); },
  ]) { const changed = structuredClone(proof); mutate(changed); await expect(verifyCanvasExport(saved, changed)).rejects.toThrow(); }
});

// Real Library, editor and working-state session with a mock Core transport.
// This does not claim installed-host, real CAS or external application acceptance.
function productFixture() {
  const f = fixture(), records = new Map<string, DocumentDto>(), versions = new Map<string, DocumentDto>();
  let lostAck = false;
  let delayed:{entered:()=>void;wait:Promise<void>}|null=null;
  let server: WorkingRead = { schema: "archeaxis.ui-working-state/v1", workspace_id: "a".repeat(32), restore_epoch: "initial", state_revision: 0, state: { drafts: {}, opened_documents: [], active_document: null, page_id: null, pending_original: null }, draft_digests: {}, pending_document_id: null, recovery_candidates: null, recovery_requires_confirmation: false };
  const publish = (state: WorkingState) => { server = { ...server, state: structuredClone(state), state_revision: server.state_revision + 1, draft_digests: Object.fromEntries(Object.entries(state.drafts).map(([id, draft]) => [id, digest(draft.editor_json)])) }; return structuredClone(server); };
  const transport: WorkingTransport = {
    read: async () => structuredClone(server), write: async request => {const pause=delayed;delayed=null;if(pause){pause.entered();await pause.wait;}return publish(request.state);},
    clearSaved: async request => { const pending = server.state.drafts[request.document_id], saved = records.get(request.document_id)!; expect(pending.base_version + 1).toBe(request.saved_version); expect(saved.editor_json).toEqual(pending.editor_json); const state = structuredClone(server.state); delete state.drafts[request.document_id]; return publish(state); },
    recover: async () => { throw new Error("No restore candidate"); },
  };
  bridge.call.mockImplementation(async (op: string, p: Record<string, any> = {}) => {
    if (op === "sources_list") return { sources: [f.source] };
    if (op === "source_get") return f.source;
    if (op === "source_original") return f.original;
    if (op === "anchors_list") return { anchors: [] };
    if (op === "documents_list") return { documents: [...records.values()], next_cursor: null, snapshot_count: records.size };
    if (op === "document_get") return structuredClone(records.get(p.document_id));
    if (op === "document_version") return structuredClone(versions.get(`${p.document_id}:${p.version}`));
    if (op === "document_create") {
      expect(server.state.pending_original).toEqual(p.body);
      const id = `doc_req_${createHash("sha256").update(p.body.create_request_id).digest("hex")}`;
      const saved = ack({ id, body: p.body }); records.set(id, saved); versions.set(`${id}:1`, saved);
      if (lostAck) { lostAck = false; throw new Error("ACK lost"); } return structuredClone(saved);
    }
    if (op === "document_draft") {
      const before = records.get(p.document_id)!; expect(p.body.expected_version).toBe(before.version); expect(server.state.drafts[p.document_id].editor_json).toEqual(p.body.editor_json);
      const saved = ack({ id: before.document_id, body: { create_request_id: "unused", title: before.title, source_id: before.source_id!, source_revision: before.source_revision!, editor_json: p.body.editor_json } }, before.version + 1);
      records.set(saved.document_id, saved); versions.set(`${saved.document_id}:${saved.version}`, saved); return structuredClone(saved);
    }
    if (op === "document_export") return exportProof(records.get(p.document_id)!, f.raw);
    if (op === "document_export_save") { const saved = records.get(p.document_id)!; expect(p.expected_version).toBe(saved.version); expect(p.expected_content_sha256).toBe(saved.content_sha256); return { document_id: saved.document_id, version: saved.version, directory: "exports/canvas", format: "canvas", files: ["document.canvas", "manifest.json"] }; }
    if (op === "capabilities_list") return {};
    throw new Error(`Unexpected ${op}`);
  });
  return { ...f, records, session: () => new CoreWorkingStateSession(transport), loseAck: () => { lostAck = true; },
    delayNextJournal:()=>{let entered!:()=>void,release!:()=>void;const began=new Promise<void>(resolve=>{entered=resolve;});const wait=new Promise<void>(resolve=>{release=resolve;});delayed={entered,wait};return {entered:began,release};},
    otherSession:()=>{const other={...structuredClone(server),workspace_id:"b".repeat(32),restore_epoch:"c".repeat(32)};return new CoreWorkingStateSession({...transport,read:async()=>structuredClone(other)});},
  };
}
function mount(session: CoreWorkingStateSession) { return render(<CoreWorkingStateProvider session={session}><CanonicalLibrarySpace purpose="reader" initialSourceTarget={{ source_id: "src_canvas", source_revision: fixture().source.sha256, sha256: fixture().source.sha256 }}/></CoreWorkingStateProvider>); }
it("SIMULATED: Canvas draft action waits for working-state navigation to finish", async () => {
  const f = productFixture(), session = f.session();
  await session.load();
  mount(session);
  const create = await screen.findByRole("button", { name: "创建可编辑草稿" });
  act(() => session.change(state => { state.page_id = "03"; }));
  expect(create).toBeDisabled();
  expect(create).toHaveAttribute("title", "工作区就绪后可创建画布草稿");
  expect(bridge.call.mock.calls.filter(([op]) => op === "document_create")).toHaveLength(0);
  await act(async () => { await session.flush(); });
  expect(create).toBeEnabled();
  fireEvent.click(create);
  await screen.findByRole("textbox", { name: "文档草稿" });
  expect(bridge.call.mock.calls.filter(([op]) => op === "document_create")).toHaveLength(1);
});
it("SIMULATED: the formal reader creates, edits, exports and reopens a mapped Canvas with exact snapshot fences", async () => {
  const f = productFixture(), session = f.session(); await session.load(); const view = mount(session);
  fireEvent.click(await screen.findByRole("button", { name: "创建可编辑草稿" }));
  await waitFor(() => expect(f.records.size).toBe(1));
  const saved = [...f.records.values()][0], edited = structuredClone(saved.editor_json) as JSONContent;
  edited.content![0].content = [{ type: "text", text: "编辑后中文🙂" }];
  await waitFor(() => {
    const box = screen.getByRole("textbox", { name: "文档草稿" }) as HTMLElement & { editor?: Editor };
    expect(box.editor?.isDestroyed).toBe(false);
    act(() => { box.editor!.commands.setContent(decodeEditorContent(edited), { emitUpdate: true }); });
  });
  fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
  await waitFor(() => expect(f.records.get(saved.document_id)?.version).toBe(2));
  await waitFor(() => expect(session.getSnapshot().state.drafts[saved.document_id]).toBeUndefined());
  fireEvent.click(screen.getByRole("button", { name: "属性与引用" }));
  fireEvent.click(screen.getByText("导出已保存文档", { selector: "summary" }));
  fireEvent.click(screen.getByRole("button", { name: "Canvas 已保存版导出到产品资料目录" }));
  await waitFor(() => expect(bridge.call).toHaveBeenCalledWith("document_export_save", { document_id: saved.document_id, format: "canvas", expected_version: 2, expected_content_sha256: f.records.get(saved.document_id)!.content_sha256 }));
  view.unmount(); const next = f.session(); await next.load(); mount(next);
  expect(await screen.findByRole("textbox", { name: "文档草稿" })).toHaveTextContent("编辑后中文🙂");
  expect(f.raw.nodes[0].text).toBe("中文🙂\n第二行");
});
it("SIMULATED: delayed pinned Canvas bytes verify after editing without replacing the draft or exporting it as saved", async () => {
  const f = productFixture(), session = f.session();
  await session.load();
  const saved = ack(await prepareCanvasDocument(f.source, f.original, f.bytes));
  f.records.set(saved.document_id, saved);
  const original = bridge.call.getMockImplementation()!;
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  bridge.call.mockImplementation(async (op: string, ...args: unknown[]) => {
    if (op === "source_original") await held;
    return original(op, ...args);
  });
  render(<CoreWorkingStateProvider session={session}><CanonicalLibrarySpace purpose="reader" initialDocumentId={saved.document_id}/></CoreWorkingStateProvider>);
  const box = await screen.findByRole("textbox", {name:"文档草稿"}) as HTMLElement & {editor?:Editor};
  await waitFor(() => expect(box.editor?.isDestroyed).toBe(false));
  const changed = structuredClone(saved.editor_json) as JSONContent;
  changed.content![0].content = [{ type:"text", text:"等待原件期间输入" }];
  act(() => { box.editor!.commands.setContent(decodeEditorContent(changed), {emitUpdate:true}); });
  fireEvent.click(screen.getByRole("button", {name:"属性与引用"}));
  expect(screen.getByText("已绑定；原件读取尚未核对")).toBeInTheDocument();
  await act(async () => release());
  await screen.findByText("原件身份、版本与字节已核对");
  expect(screen.getByRole("textbox", {name:"文档草稿"})).toHaveTextContent("等待原件期间输入");
  fireEvent.click(screen.getByText("导出已保存文档", {selector:"summary"}));
  fireEvent.click(screen.getByRole("button", {name:"Canvas 已保存版导出到产品资料目录"}));
  await waitFor(() => expect(bridge.call).toHaveBeenCalledWith("document_export_save", {
    document_id:saved.document_id, format:"canvas", expected_version:saved.version, expected_content_sha256:saved.content_sha256,
  }));
  expect(f.records.get(saved.document_id)).toEqual(saved);
});
it("SIMULATED: a node move saves a new document version, survives text editing, and reopens and exports", async () => {
  const f = productFixture(), session = f.session();
  const original = structuredClone(f.raw);
  await session.load();
  const view = mount(session);
  fireEvent.click(await screen.findByRole("button", { name: "创建可编辑草稿" }));
  const controls = within(await screen.findByRole("group", { name: "移动画布节点" }));
  const picker = controls.getByRole("combobox", { name: "要移动的节点" });
  await waitFor(() => expect(picker).toBeEnabled());
  const before = [...f.records.values()][0];
  fireEvent.change(picker, { target: { value: "t1" } });
  fireEvent.change(controls.getByRole("textbox", { name: "X 坐标" }), { target: { value: "-90" } });
  fireEvent.change(controls.getByRole("textbox", { name: "Y 坐标" }), { target: { value: "30" } });
  expect(bridge.call.mock.calls.some(([op]) => op === "document_draft")).toBe(false);
  fireEvent.click(controls.getByRole("button", { name: "保存节点位置" }));
  const version = await screen.findByRole("heading", { name: "已保存版画布 · v2" });
  const projected = within(version.closest("section")!).getByRole("img", { name: "画布位置与连线示意" });
  const rect = within(projected).getByText("t1").parentElement!.querySelector("rect");
  expect(rect).toHaveAttribute("x", "-90"); expect(rect).toHaveAttribute("y", "30");
  expect(rect).toHaveAttribute("width", "200"); expect(rect).toHaveAttribute("height", "100");
  expect(projected.querySelector("line")).toHaveAttribute("x1", "10");
  expect(projected.querySelector("line")).toHaveAttribute("y1", "80");
  expect(bridge.call.mock.calls.filter(([op]) => op === "document_draft")).toHaveLength(1);
  const saved = f.records.get(before.document_id)!;
  expect(saved.version).toBe(2);
  expect(bridge.call).toHaveBeenCalledWith("document_draft", { document_id: saved.document_id, body: { expected_version: 1, editor_json: saved.editor_json } });
  expect(bridge.call).toHaveBeenCalledWith("document_version", { document_id: saved.document_id, version: 2 });
  expect((saved.editor_json as JSONContent).content).toEqual((before.editor_json as JSONContent).content);
  expect(f.raw).toEqual(original);
  await waitFor(() => expect(session.getSnapshot().state.drafts[before.document_id]).toBeUndefined());

  const beforeText = (saved.editor_json as JSONContent).attrs?.archeaxis_canvas_positions;
  const editor = await waitFor(() => {
    const box = screen.getByRole("textbox", { name: "文档草稿" }) as HTMLElement & { editor?: Editor };
    expect(box.editor?.isDestroyed).toBe(false);
    expect(box.editor?.getJSON().attrs?.originalAttrs?.archeaxis_canvas_positions).toEqual(beforeText);
    return box.editor!;
  });
  act(() => { editor.chain().setTextSelection(1).insertContent({ type: "text", text: "位置已保存。" }).run(); });
  fireEvent.click(screen.getByRole("button", { name: "保存草稿" }));
  await screen.findByRole("heading", { name: "已保存版画布 · v3" });
  const edited = f.records.get(before.document_id)!;
  expect(edited.version).toBe(3);
  expect(edited.text_projection).toContain("位置已保存。中文🙂");
  expect((edited.editor_json as JSONContent).attrs?.archeaxis_canvas_positions).toEqual(beforeText);
  expect(bridge.call).toHaveBeenCalledWith("document_version", { document_id: saved.document_id, version: 3 });
  await waitFor(() => expect(session.getSnapshot().state.drafts[before.document_id]).toBeUndefined());
  fireEvent.click(screen.getByRole("button", { name: "版本" }));
  fireEvent.click(screen.getByRole("button", { name: "只读查看第 1 版" }));
  const history = within(await screen.findByRole("region", { name: "历史版本详情" }));
  await history.findByRole("heading", { name: "已保存版画布 · v1" });
  expect(history.queryByRole("group", { name: "移动画布节点" })).not.toBeInTheDocument();
  const historical = history.getByRole("img", { name: "画布位置与连线示意" });
  const oldShape = within(historical).getByText("t1").parentElement!.querySelector("rect");
  expect(oldShape).toHaveAttribute("x", "-10"); expect(oldShape).toHaveAttribute("y", "0");
  fireEvent.click(screen.getByText("导出已保存文档", { selector: "summary" }));
  fireEvent.click(screen.getByRole("button", { name: "Canvas 已保存版导出到产品资料目录" }));
  await waitFor(() => expect(bridge.call).toHaveBeenCalledWith("document_export_save", { document_id: edited.document_id, format: "canvas", expected_version: 3, expected_content_sha256: edited.content_sha256 }));

  view.unmount();
  const cold = f.session(); await cold.load(); mount(cold);
  const reopened = await screen.findByRole("heading", { name: "已保存版画布 · v3" });
  const reopenedShape = within(reopened.closest("section")!).getByText("t1").parentElement!.querySelector("rect");
  expect(reopenedShape).toHaveAttribute("x", "-90"); expect(reopenedShape).toHaveAttribute("y", "30");
  expect(await screen.findByRole("textbox", { name: "文档草稿" })).toHaveTextContent("位置已保存。中文🙂");
});
it("SIMULATED: saves and reopens node position and size together, then resets only the size", async () => {
  const f = productFixture(), session = f.session();
  await session.load();
  const view = mount(session);
  fireEvent.click(await screen.findByRole("button", { name: "创建可编辑草稿" }));
  const controls = within(await screen.findByRole("group", { name: "移动画布节点" }));
  const picker = controls.getByRole("combobox", { name: "要移动的节点" });
  await waitFor(() => expect(picker).toBeEnabled());
  const v1 = [...f.records.values()][0];
  fireEvent.change(picker, { target: { value: "t1" } });
  const x = controls.getByRole("textbox", { name: "X 坐标" });
  const width = controls.getByRole("textbox", { name: "节点宽度" });
  expect(width).toHaveValue("200");
  fireEvent.change(width, { target: { value: "0" } });
  fireEvent.click(controls.getByRole("button", { name: "保存节点尺寸" }));
  expect(controls.getByRole("alert")).toHaveTextContent("正整数尺寸");
  expect(bridge.call.mock.calls.some(([op]) => op === "document_draft")).toBe(false);
  fireEvent.change(x, { target: { value: "-41" } });
  fireEvent.change(width, { target: { value: "280" } });
  fireEvent.click(controls.getByRole("button", { name: "保存位置与尺寸" }));
  const saved = await screen.findByRole("heading", { name: "已保存版画布 · v2" });
  const shape = (heading: HTMLElement) => within(heading.closest("section")!).getByText("t1").parentElement!.querySelector("rect");
  expect(shape(saved)).toHaveAttribute("x", "-41");
  expect(shape(saved)).toHaveAttribute("width", "280");
  expect(shape(saved)).toHaveAttribute("height", "100");
  const v2 = f.records.get(v1.document_id)!;
  const v2Editor = v2.editor_json as JSONContent;
  expect(v2Editor.attrs?.archeaxis_canvas_node_sizes).toMatchObject({
    schema: "archeaxis.canvas-node-sizes/v1", source_id: f.source.source_id, source_revision: f.source.source_revision,
    sizes: [{node_id: "t1", width: 280, height: 100}],
  });
  expect((v2Editor.attrs?.archeaxis_canvas_positions as {positions: unknown[]}).positions).toEqual([{node_id: "t1", x: -41, y: 0}]);
  expect(bridge.call.mock.calls.filter(([op]) => op === "document_draft")).toHaveLength(1);
  const original = parseCanvas(f.bytes);
  await expect(verifyCanvasExport(v2, exportProof(v2, f.raw), original)).resolves.toBeUndefined();
  await waitFor(() => expect(session.getSnapshot().state.drafts[v1.document_id]).toBeUndefined());
  view.unmount();

  const cold = f.session(); await cold.load(); mount(cold);
  const reopened = await screen.findByRole("heading", { name: "已保存版画布 · v2" });
  expect(shape(reopened)).toHaveAttribute("width", "280");
  const reopenedControls = within(screen.getByRole("group", { name: "移动画布节点" }));
  const reopenedPicker = reopenedControls.getByRole("combobox", { name: "要移动的节点" });
  await waitFor(() => expect(reopenedPicker).toBeEnabled());
  fireEvent.change(reopenedPicker, { target: { value: "t1" } });
  expect(reopenedControls.getByRole("textbox", { name: "节点宽度" })).toHaveValue("280");
  fireEvent.change(reopenedControls.getByRole("textbox", { name: "节点宽度" }), { target: { value: "200" } });
  fireEvent.click(reopenedControls.getByRole("button", { name: "保存节点尺寸" }));
  const reset = await screen.findByRole("heading", { name: "已保存版画布 · v3" });
  expect(shape(reset)).toHaveAttribute("x", "-41");
  expect(shape(reset)).toHaveAttribute("width", "200");
  const v3 = f.records.get(v1.document_id)!;
  expect((v3.editor_json as JSONContent).attrs?.archeaxis_canvas_node_sizes).toBeUndefined();
  expect((v3.editor_json as JSONContent).attrs?.archeaxis_canvas_positions).toEqual(v2Editor.attrs?.archeaxis_canvas_positions);
  await expect(verifyCanvasExport(v3, exportProof(v3, f.raw), original)).resolves.toBeUndefined();
});

it("SIMULATED: saves a node at the top of the Canvas stack and reads it back after reopening", async () => {
  const f = productFixture(), session = f.session();
  await session.load();
  const view = mount(session);
  fireEvent.click(await screen.findByRole("button", { name: "创建可编辑草稿" }));
  const before = await screen.findByRole("heading", { name: "已保存版画布 · v1" });
  const plotLabels = (heading: HTMLElement) =>
    Array.from(within(heading.closest("section")!).getByRole("img").querySelectorAll(":scope > g > text"), label => label.textContent);
  expect(plotLabels(before)).toEqual(["t1", "g", "empty", "f", "l"]);
  const v1 = [...f.records.values()][0];
  const controls = within(screen.getByRole("group", { name: "移动画布节点" }));
  const picker = controls.getByRole("combobox", { name: "要移动的节点" });
  await waitFor(() => expect(picker).toBeEnabled());
  const user = userEvent.setup();
  await user.selectOptions(picker, "l");
  expect(controls.getByRole("button", { name: "移到顶层" })).toBeDisabled();
  await user.selectOptions(picker, "t1");
  const topButton = controls.getByRole("button", { name: "移到顶层" });
  topButton.focus();
  await user.keyboard("{Enter}");
  const v2Heading = await screen.findByRole("heading", { name: "已保存版画布 · v2" });
  const v2 = f.records.get(v1.document_id)!;
  const editor = v2.editor_json as JSONContent;
  const expected = ["g", "empty", "f", "l", "t1"];
  expect(plotLabels(v2Heading)).toEqual(expected);
  expect(editor.attrs?.archeaxis_canvas_node_order).toEqual({
    schema: "archeaxis.canvas-node-order/v1", source_id: f.source.source_id,
    source_revision: f.source.source_revision, node_ids: expected,
  });
  expect(editor.content).toEqual((v1.editor_json as JSONContent).content);
  expect(bridge.call).toHaveBeenCalledWith("document_draft", { document_id: v1.document_id, body: { expected_version: 1, editor_json: editor } });
  expect(bridge.call).toHaveBeenCalledWith("document_version", { document_id: v1.document_id, version: 2 });
  const original = parseCanvas(f.bytes);
  await expect(verifyCanvasExport(v2, exportProof(v2, f.raw), original)).resolves.toBeUndefined();
  expect(original.nodes.map(node => node.id)).toEqual(["t1", "g", "empty", "f", "l"]);
  await waitFor(() => expect(session.getSnapshot().state.drafts[v1.document_id]).toBeUndefined());
  view.unmount();
  const cold = f.session(); await cold.load(); mount(cold);
  expect(plotLabels(await screen.findByRole("heading", { name: "已保存版画布 · v2" }))).toEqual(expected);
});
it("SIMULATED: retargets both saved endpoints, preserves history and node geometry, then exports with a later move", async () => {
  const f = productFixture(), session = f.session();
  const original = structuredClone(f.raw);
  await session.load();
  const view = mount(session);
  fireEvent.click(await screen.findByRole("button", { name: "创建可编辑草稿" }));
  const edges = within(await screen.findByRole("group", { name: "调整画布连线" }));
  const picker = edges.getByRole("combobox", { name: "要调整的连线" });
  await waitFor(() => expect(picker).toBeEnabled());
  const before = [...f.records.values()][0];
  fireEvent.change(picker, { target: { value: "e" } });
  fireEvent.change(edges.getByRole("combobox", { name: "起点节点" }), { target: { value: "g" } });
  fireEvent.change(edges.getByRole("combobox", { name: "终点节点" }), { target: { value: "l" } });
  expect(bridge.call.mock.calls.some(([op]) => op === "document_draft")).toBe(false);
  fireEvent.click(edges.getByRole("button", { name: "保存连线端点" }));
  const v2Heading = await screen.findByRole("heading", { name: "已保存版画布 · v2" });
  const v2 = f.records.get(before.document_id)!;
  const editor = v2.editor_json as JSONContent;
  expect(bridge.call).toHaveBeenCalledWith("document_draft", { document_id: v2.document_id, body: { expected_version: 1, editor_json: editor } });
  expect(bridge.call).toHaveBeenCalledWith("document_version", { document_id: v2.document_id, version: 2 });
  expect(editor.content).toEqual((before.editor_json as JSONContent).content);
  expect(editor.attrs?.archeaxis_canvas_positions).toBeUndefined();
  const edgeEnvelope = editor.attrs?.archeaxis_canvas_edge_endpoints;
  expect(edgeEnvelope).toEqual({ schema: "archeaxis.canvas-edge-endpoints/v1", source_id: f.source.source_id,
    source_revision: f.source.source_revision, edges: [{ edge_id: "e", from_node_id: "g", to_node_id: "l" }] });

  const v2Canvas = within(v2Heading.closest("section")!);
  const projected = v2Canvas.getByRole("img", { name: "画布位置与连线示意" });
  const line = projected.querySelector("line");
  expect(line).toHaveAttribute("x1", "250"); expect(line).toHaveAttribute("y1", "200");
  expect(line).toHaveAttribute("x2", "200"); expect(line).toHaveAttribute("y2", "170");
  expect(line?.querySelector("title")).toHaveTextContent("e · 引用");
  fireEvent.click(v2Canvas.getByText("连线声明", { selector: "summary" }));
  expect(v2Canvas.getByText("e：g → l · 引用")).toBeVisible();
  await expect(verifyCanvasExport(v2, exportProof(v2, f.raw), parseCanvas(f.bytes))).resolves.toBeUndefined();
  await waitFor(() => expect(session.getSnapshot().state.drafts[before.document_id]).toBeUndefined());

  const positions = within(screen.getByRole("group", { name: "移动画布节点" }));
  fireEvent.change(positions.getByRole("combobox", { name: "要移动的节点" }), { target: { value: "g" } });
  fireEvent.change(positions.getByRole("textbox", { name: "X 坐标" }), { target: { value: "50" } });
  fireEvent.change(positions.getByRole("textbox", { name: "Y 坐标" }), { target: { value: "-20" } });
  fireEvent.click(positions.getByRole("button", { name: "保存节点位置" }));
  await screen.findByRole("heading", { name: "已保存版画布 · v3" });
  const v3 = f.records.get(before.document_id)!;
  expect((v3.editor_json as JSONContent).attrs?.archeaxis_canvas_edge_endpoints).toEqual(edgeEnvelope);
  await waitFor(() => expect(session.getSnapshot().state.drafts[before.document_id]).toBeUndefined());
  fireEvent.click(screen.getByRole("button", { name: "版本" }));
  fireEvent.click(screen.getByRole("button", { name: "只读查看第 1 版" }));
  const history = within(await screen.findByRole("region", { name: "历史版本详情" }));
  await history.findByRole("heading", { name: "已保存版画布 · v1" });
  expect(history.queryByRole("group", { name: "调整画布连线" })).not.toBeInTheDocument();
  const oldLine = history.getByRole("img", { name: "画布位置与连线示意" }).querySelector("line");
  expect(oldLine).toHaveAttribute("x1", "90"); expect(oldLine).toHaveAttribute("x2", "50");
  fireEvent.click(screen.getByText("导出已保存文档", { selector: "summary" }));
  fireEvent.click(screen.getByRole("button", { name: "Canvas 已保存版导出到产品资料目录" }));
  await waitFor(() => expect(bridge.call).toHaveBeenCalledWith("document_export_save", { document_id: v3.document_id,
    format: "canvas", expected_version: 3, expected_content_sha256: v3.content_sha256 }));
  expect(f.raw).toEqual(original);

  view.unmount();
  const cold = f.session(); await cold.load(); mount(cold);
  const reopened = await screen.findByRole("heading", { name: "已保存版画布 · v3" });
  const reopenedLine = within(reopened.closest("section")!).getByRole("img", { name: "画布位置与连线示意" }).querySelector("line");
  expect(reopenedLine).toHaveAttribute("x1", "300"); expect(reopenedLine).toHaveAttribute("y1", "180");
  expect(reopenedLine).toHaveAttribute("x2", "200"); expect(reopenedLine).toHaveAttribute("y2", "170");
});
it("SIMULATED: remount after a lost Canvas create ACK only reads the frozen request even when Retry is clicked", async () => {
  const f = productFixture(), session = f.session(); await session.load(); f.loseAck(); const view = mount(session);
  fireEvent.click(await screen.findByRole("button", { name: "创建可编辑草稿" }));
  await screen.findByText(/笔记是否创建成功尚未确认/); view.unmount();
  const restored = f.session(); await restored.load(); mount(restored);
  fireEvent.click(await screen.findByRole("button", { name: "重试同一次笔记创建" }));
  await waitFor(() => expect(restored.getSnapshot().state.pending_original).toBeNull());
  expect(bridge.call.mock.calls.filter(([op]) => op === "document_create")).toHaveLength(1);
});
it("SIMULATED: a frozen Canvas recovery action retains its DOM through a delayed linked-source read and only clears the confirmed journal", async () => {
  const f = productFixture(), session = f.session(); await session.load(); f.loseAck(); const view = mount(session);
  fireEvent.click(await screen.findByRole("button", { name: "创建可编辑草稿" }));
  await screen.findByText(/笔记是否创建成功尚未确认/);
  const frozen=session.getSnapshot().state.pending_original;
  expect(frozen).not.toBeNull(); view.unmount();
  const impl=bridge.call.getMockImplementation()!;
  // Restoration calculates the frozen request digest asynchronously. Hold only
  // that identity until the automatic pinned-source read has started, so even
  // a fast machine reproduces the chooser-to-linked-document DOM transition.
  let releaseIdentity!:()=>void;
  const identityGate=new Promise<void>(resolve=>{releaseIdentity=resolve;});
  const originalDigest=webcrypto.subtle.digest.bind(webcrypto.subtle);
  vi.spyOn(webcrypto.subtle,"digest").mockImplementation(async (algorithm,data)=>{
    if(ArrayBuffer.isView(data)&&Buffer.from(data.buffer,data.byteOffset,data.byteLength).toString("utf8")===frozen!.create_request_id)await identityGate;
    return originalDigest(algorithm,data);
  });
  let entered!:()=>void, release!:()=>void, held=false;
  const began=new Promise<void>(resolve=>{entered=resolve;});
  const gate=new Promise<void>(resolve=>{release=resolve;});
  bridge.call.mockImplementation(async (op:string,p:Record<string,any>={})=>{
    if(op==="source_original"&&!held){held=true;entered();await gate;}
    return impl(op,p);
  });
  const restored=f.session(); await restored.load(); const remount=mount(restored);
  try {
    await began;
    releaseIdentity();
    const retry=await screen.findByRole("button",{name:"重试同一次笔记创建"});
    expect(retry).toBeEnabled();
    expect(restored.getSnapshot().state.pending_original).toEqual(frozen);
    await act(async()=>{release();});
    await screen.findByText("原件与导入时一致。草稿与原件分开保存。");
    const fixedHeading=await screen.findByRole("heading",{name:"固定.canvas",level:2});
    expect(within(fixedHeading.closest("header")!).getByText("关联原件文档")).toBeVisible();
    expect(screen.getByRole("button",{name:"重试同一次笔记创建"})).toBe(retry);
    expect(retry.isConnected).toBe(true);
    expect(restored.getSnapshot().state.pending_original).toEqual(frozen);
    expect(bridge.call.mock.calls.filter(([op])=>op==="document_create")).toHaveLength(1);
    act(()=>restored.change(state=>{state.page_id="03";}));
    expect(retry).toBeDisabled();
    fireEvent.click(retry);
    expect(restored.getSnapshot().state.pending_original).toEqual(frozen);
    expect(bridge.call.mock.calls.filter(([op])=>op==="document_create")).toHaveLength(1);
    await act(async()=>{await restored.flush();});
    expect(retry).toBeEnabled();
    fireEvent.click(retry);
    await waitFor(()=>expect(restored.getSnapshot().state.pending_original).toBeNull());
    expect(bridge.call.mock.calls.filter(([op])=>op==="document_create")).toHaveLength(1);
    await waitFor(()=>expect(restored.getSnapshot().server?.state.pending_original).toBeNull());
    const cold=f.session(); await cold.load();
    expect(cold.getSnapshot().state.pending_original).toBeNull();
  } finally {releaseIdentity();release();remount.unmount();}
});
it.each(["source","document"])("SIMULATED: the %s reader rejects an oversized Canvas envelope before base64 allocation",async reader=>{
  const f=productFixture(),session=f.session();await session.load();
  const saved=ack(await prepareCanvasDocument(f.source,f.original,f.bytes));
  if(reader==="document")f.records.set(saved.document_id,saved);
  f.original.content_base64="A".repeat(4*Math.ceil(CANVAS_ORIGINAL_LIMIT/3)+4);
  const decode=vi.spyOn(globalThis,"atob");
  if(reader==="source")mount(session);
  else render(<CoreWorkingStateProvider session={session}><CanonicalLibrarySpace purpose="reader" initialDocumentId={saved.document_id}/></CoreWorkingStateProvider>);
  await screen.findByText(reader==="source"?/原件版本核对未完成/:/关联原件未完成核验/);
  expect(decode).not.toHaveBeenCalled();expect(bridge.call.mock.calls.some(([op])=>op==="document_create"||op==="document_draft"||op==="document_export_save")).toBe(false);
  expect(f.source.original_name).toBe("固定.canvas");
  if(reader==="document")expect(await screen.findByRole("textbox",{name:"文档草稿"})).toHaveTextContent("中文🙂");
});
it.each([["create","unmount"],["create","workspace"],["draft","unmount"],["draft","workspace"]])("SIMULATED: delayed %s journal followed by %s never dispatches the old document write",async(operation,change)=>{
  const f=productFixture(),session=f.session();await session.load();const view=mount(session);
  const create=await screen.findByRole("button",{name:"创建可编辑草稿"});
  let box:HTMLElement|undefined;
  if(operation==="draft"){
    fireEvent.click(create);
    // Creation opens the saved document and replaces the first editor mount.
    await screen.findByText("文档已读取；保存不要求来源引用或审核。");
    await act(async()=>{await session.flush();});
    await waitFor(()=>{
      const current=screen.getByRole("textbox",{name:"文档草稿"}) as HTMLElement&{editor?:Editor};
      expect(current.isConnected).toBe(true);expect(current.editor).toBeDefined();expect(current.editor?.isDestroyed).toBe(false);
      box=current;
    });
  }
  const previousWrites=bridge.call.mock.calls.filter(([op])=>op==="document_create"||op==="document_draft").length;
  const delayed=f.delayNextJournal();
  if(operation==="create")fireEvent.click(create);
  else {
    const edited=structuredClone([...f.records.values()][0].editor_json) as JSONContent;
    edited.content![0].content=[{type:"text",text:"保留待提交文字"}];
    act(()=>{(box as HTMLElement&{editor:Editor}).editor.commands.setContent(decodeEditorContent(edited),{emitUpdate:true});});
    fireEvent.click(screen.getByRole("button",{name:"保存草稿"}));
  }
  await act(async()=>{await delayed.entered;});
  if(change==="unmount")view.unmount();
  else {const other=f.otherSession();await other.load();view.rerender(<CoreWorkingStateProvider session={other}><CanonicalLibrarySpace purpose="reader" initialSourceTarget={{source_id:f.source.source_id,source_revision:f.source.sha256,sha256:f.source.sha256}}/></CoreWorkingStateProvider>);}
  await act(async()=>{delayed.release();await session.flush();});
  expect(bridge.call.mock.calls.filter(([op])=>op==="document_create"||op==="document_draft")).toHaveLength(previousWrites);
  if(operation==="create")expect(session.getSnapshot().state.pending_original).not.toBeNull();
  else expect(Object.values(session.getSnapshot().state.drafts)[0].editor_json.content[0].content?.[0].text).toBe("保留待提交文字");
});

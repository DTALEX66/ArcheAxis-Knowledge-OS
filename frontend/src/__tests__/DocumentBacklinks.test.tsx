import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DocumentBacklinks } from "../components/DocumentBacklinks";

const bridge = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));

const center = { document_id: "doc.center", version: 3, content_sha256: "a".repeat(64) };
const snapshot = (id: string, version: number) => ({ document_id: id, version, content_sha256: "b".repeat(64) });
const node = (document_id: string, version: number, status: "resolved" | "unavailable" = "resolved") => ({ key: `${document_id}@${version}`, reference: { kind: "document", document_id, version }, status, object: status === "resolved" ? { title: document_id } : null });
const edge = (id: string, document_id: string, version: number, direction: "backlink" | "outgoing") => ({ id, from: `${document_id}@${version}`, to: "doc.center@3", direction, relation: { id: `relation_${id}`, kind: "related", label: `说明 ${id}`, target: { kind: "document", document_id: "doc.center", version: 3 } }, source_snapshot: snapshot(document_id, version) });
const nodes = [node(center.document_id, center.version), node("doc.peer", 2), node("doc.out", 2), node("doc.gone", 2, "unavailable")];
const projection = (overrides: Record<string, unknown> = {}) => ({
  schema: "archeaxis.relation-projection/v1", snapshot_sha256: "c".repeat(64), center,
  nodes, edges: [edge("peer", "doc.peer", 2, "backlink"), edge("out", "doc.out", 2, "outgoing"), edge("gone", "doc.gone", 2, "backlink")],
  unsupported_sources: [], scan: { scanned: 3, next_cursor: null, complete: true }, derived_only: true, ...overrides,
});

beforeEach(() => bridge.call.mockReset());
afterEach(() => vi.clearAllMocks());

describe("DocumentBacklinks", () => {
  it("reads the pinned projection only on request and shows incoming references without outgoing ones", async () => {
    const user = userEvent.setup();
    const open = vi.fn();
    bridge.call.mockResolvedValue(projection());
    render(<DocumentBacklinks document={center} onOpenReference={open} />);

    expect(bridge.call).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "读取反向链接" }));

    expect(bridge.call).toHaveBeenCalledWith("document_graph", { document_id: "doc.center", version: 3 });
    expect(await screen.findByText("来源 1 · 名称待核对 · 第 2 版")).toBeInTheDocument();
    expect(screen.queryByText(/说明 out/)).not.toBeInTheDocument();
    expect(screen.queryByText(/doc.peer|bbbbbbbbbbbb/)).not.toBeInTheDocument();
    expect(screen.getByRole("button",{name:/反链来源 1 的原始身份/})).toBeInTheDocument();
    expect(screen.getByText("扫描当前来源版本 3 项；这一范围扫描完成；已显示 2 条反链。")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /打开来源固定版本 1 · 名称待核对 · 第 2 版/ }));
    expect(open).toHaveBeenCalledWith({ kind: "document", document_id: "doc.peer", version: 2 });
    expect(screen.getByText("来源对象不可用或身份不符；未替换为最新对象。")).toBeInTheDocument();
  });

  it("refuses a projection whose center is another version instead of showing it as this page", async () => {
    const user = userEvent.setup();
    bridge.call.mockResolvedValue(projection({ center: { ...center, version: 2 } }));
    render(<DocumentBacklinks document={center} />);

    await user.click(screen.getByRole("button", { name: "读取反向链接" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("反链读取失败；未显示为空或全库结论");
    expect(screen.queryByText("来源 1 · 名称待核对 · 第 2 版")).not.toBeInTheDocument();
    expect(screen.queryByText(/没有反链记录/)).not.toBeInTheDocument();
  });

  it("keeps an unfinished scan open and never turns it into an empty-library claim", async () => {
    const user = userEvent.setup();
    bridge.call
      .mockResolvedValueOnce(projection({ edges: [], scan: { scanned: 1, next_cursor: "cursor-1", complete: false } }))
      .mockResolvedValueOnce(projection({ edges: [edge("peer", "doc.peer", 2, "backlink")], scan: { scanned: 2, next_cursor: null, complete: false } }));
    render(<DocumentBacklinks document={center} />);

    await user.click(screen.getByRole("button", { name: "读取反向链接" }));
    expect(await screen.findByText("扫描当前来源版本 1 项；扫描尚未完成，不能断言全库无反链；已显示 0 条反链。")).toBeInTheDocument();
    expect(screen.getByText("此页没有反链记录；扫描未完成。")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "读取下一页反链" }));
    expect(bridge.call).toHaveBeenLastCalledWith("document_graph", { document_id: "doc.center", version: 3, cursor: "cursor-1" });
    expect(await screen.findByText("来源 1 · 名称待核对 · 第 2 版")).toBeInTheDocument();
    expect(screen.getByText("扫描当前来源版本 2 项；扫描尚未完成，不能断言全库无反链；已显示 1 条反链。")).toBeInTheDocument();
  });

  it("keeps fixed source versions clickable across pages and resets them on refresh", async () => {
    const user = userEvent.setup();
    const open = vi.fn();
    const first = projection({
      nodes: [node(center.document_id, center.version), node("doc.first", 2)],
      edges: [edge("first-a", "doc.first", 2, "backlink"), edge("first-b", "doc.first", 2, "backlink")],
      scan: { scanned: 20, next_cursor: "doc.cursor", complete: false },
    });
    const second = projection({
      nodes: [node(center.document_id, center.version), node("doc.second", 1)],
      edges: [edge("second", "doc.second", 1, "backlink")],
      scan: { scanned: 1, next_cursor: null, complete: true },
    });
    bridge.call.mockResolvedValueOnce(first).mockResolvedValueOnce(second).mockResolvedValueOnce(first);
    render(<DocumentBacklinks document={center} onOpenReference={open} />);

    await user.click(screen.getByRole("button", { name: "读取反向链接" }));
    await user.click(await screen.findByRole("button", { name: "读取下一页反链" }));
    await screen.findByRole("button", { name: "打开来源固定版本 3 · 名称待核对 · 第 1 版" });
    const buttons = screen.getAllByRole("button", { name: /打开来源固定版本/ });
    expect(buttons.map(button => button.textContent)).toEqual([
      "来源 1 · 名称待核对 · 第 2 版",
      "来源 2 · 名称待核对 · 第 2 版",
      "来源 3 · 名称待核对 · 第 1 版",
    ]);
    await user.click(buttons[1]);
    expect(open).toHaveBeenCalledWith({ kind: "document", document_id: "doc.first", version: 2 });

    await user.click(screen.getByRole("button", { name: "重新读取反向链接" }));
    expect(await screen.findByRole("button", { name: "读取下一页反链" })).toBeInTheDocument();
    expect(screen.queryByText("来源 3 · 名称待核对 · 第 1 版")).not.toBeInTheDocument();
  });

  it("retains partial coverage across pages and clears it only on a fresh scan", async () => {
    const user = userEvent.setup();
    const first = projection({
      nodes: Array.from({ length: 5 }, (_, i) => node(`doc.peer${i}`, 2)),
      edges: Array.from({ length: 1000 }, (_, i) => edge(String(i), `doc.peer${Math.floor(i / 201)}`, 2, "backlink")),
      projection_truncated: true, omitted_edges: 4,
      unsupported_sources: [{ document_id: "doc.gone", version: 2, status: "unsupported_relation_metadata" }],
      scan: { scanned: 20, next_cursor: "next", complete: false },
    });
    bridge.call.mockResolvedValueOnce(first)
      .mockResolvedValueOnce(projection({ edges: [edge("extra", "doc.out", 2, "backlink")] }))
      .mockResolvedValueOnce(projection({ edges: [] }));
    render(<DocumentBacklinks document={center} />);
    await user.click(screen.getByText("读取反向链接"));
    await user.click(await screen.findByText("读取下一页反链"));
    expect(await screen.findByText(/还有反链未列出/)).toBeInTheDocument();
    expect(screen.getByText(/已扫描到最后一页，结果不完整；已显示 1000 条/)).toBeInTheDocument();
    expect(screen.getByText(/关系超过单页上限/)).toBeInTheDocument();
    expect(screen.getByText(/暂不支持的关系或集合元数据/)).toBeInTheDocument();
    await user.click(screen.getByText("重新读取反向链接"));
    expect(await screen.findByText("这一范围扫描完成，没有反链记录。")).toBeInTheDocument();
    expect(screen.queryByText(/还有反链未列出|关系超过单页上限|暂不支持的关系或集合元数据/)).not.toBeInTheDocument();
  });

});

it.each([true, false])("only labels a backlink with a verified title (matches=%s)", async matches => {
  const user = userEvent.setup();
  const open = vi.fn();
  const object = { title: "火星观测", content_sha256: (matches ? "b" : "d").repeat(64) };
  bridge.call.mockResolvedValue(projection({ nodes: [nodes[0], { ...nodes[1], object }], edges: [edge("peer", "doc.peer", 2, "backlink")] }));
  render(<DocumentBacklinks document={center} onOpenReference={open} />);
  await user.click(screen.getByRole("button", { name: "读取反向链接" }));
  await user.click(await screen.findByRole("button", { name: matches ? /固定版本 1 · 火星观测 · 第 2 版/ : /固定版本 1 · 名称待核对 · 第 2 版/ }));
  expect(open).toHaveBeenCalledWith({ kind: "document", document_id: "doc.peer", version: 2 });
});

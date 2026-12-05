import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GlobalSearch } from "../components/GlobalSearch";

const bridge = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));

const sha = "a".repeat(64);
const found = {
  items: [{ knowledge_id: "kn-fixed", status: "candidate", active: false, head: "中文知识" }],
  count: 1,
  transforms: [{ transform_id: 7, source_id: "source-fixed", engine: "text", head: "中文提取" }],
  transform_count: 1,
  documents: [{ document_id: "document-fixed", title: "中文笔记", head: "内容", version: 3, content_sha256: sha }],
  document_count: 1,
};

beforeEach(() => { bridge.call.mockReset(); });

function openSearch() {
  const select = vi.fn();
  const view = render(<GlobalSearch isOpen onClose={vi.fn()} onSelect={select} />);
  return { ...view, select };
}

it("uses the real Core search instead of mock results", async () => {
  bridge.call.mockResolvedValue(found);
  const { select } = openSearch();
  const user = userEvent.setup();
  await user.type(screen.getByRole("textbox"), "中文");
  await act(async () => { await Promise.resolve(); });
  expect(bridge.call).toHaveBeenCalledWith("search", { q: "中文", active_only: false });
  await user.click(await screen.findByText("中文笔记"));
  expect(select).toHaveBeenCalledWith(expect.objectContaining({ id: "document:document-fixed", type: "document" }));
});

it("does not show fabricated titles when Core has no matching document", async () => {
  bridge.call.mockResolvedValue({ items: [], count: 0, transforms: [], transform_count: 0, documents: [], document_count: 0 });
  openSearch();
  const user = userEvent.setup();
  await user.type(screen.getByRole("textbox"), "不存在");
  await screen.findByText("没有找到匹配的内容");
  expect(screen.queryByText("品牌研究报告.pdf")).not.toBeInTheDocument();
  expect(screen.queryByText("ArcheAxis 产品规划")).not.toBeInTheDocument();
});

it("turns a failed or incompatible Core result into an error, not fabricated results", async () => {
  bridge.call.mockResolvedValue({ ...found, document_count: 2 });
  openSearch();
  const user = userEvent.setup();
  await user.type(screen.getByRole("textbox"), "中文");
  await screen.findByRole("alert");
  expect(screen.queryByText("中文笔记")).not.toBeInTheDocument();
});

it("does not fill stale results after the query changed", async () => {
  const resolvers: Array<(value: unknown) => void> = [];
  bridge.call.mockImplementation(() => new Promise(resolve => { resolvers.push(resolve); }));
  render(<GlobalSearch isOpen onClose={vi.fn()} onSelect={vi.fn()} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "旧" } });
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "新" } });
  expect(resolvers.length).toBe(2);
  const empty = { items: [], count: 0, transforms: [], transform_count: 0, documents: [], document_count: 0 };
  await act(async () => { resolvers[1](empty); });
  await act(async () => { resolvers[0](found); });
  expect(screen.queryByText("中文笔记")).not.toBeInTheDocument();
});

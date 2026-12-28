import { directoryFixture } from "../test/originalDirectoryFixture";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { CanonicalMachineReceiptsSpace } from "../spaces/CanonicalMachineReceiptsSpace";
import { CanonicalExchangeSpace } from "../spaces/CanonicalExchangeSpace";
import type { FolderBatchSelection } from "../presentation/ingestRelations";

const bridge = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));
const bound = { workspace_id: "workspace", restore_epoch: "initial" };
const summary = { batch_id: "batch-one", folder_label: "素材", expected_members: 1, registered_members: 1,
  complete: true, created_at: "2026-12-03T00:00:00Z" };
const member = { ordinal: 0, relative_path: "keep.md", byte_length: 12,
  disposition: "pending", source_id: null, source_revision: null, job_id: null, kind: null, job_state: null };

function Journey() {
  const [selected, setSelected] = useState<FolderBatchSelection>();
  return selected ? <CanonicalExchangeSpace requestedBatch={selected} />
    : <CanonicalMachineReceiptsSpace onOpenFolderBatch={setSelected} />;
}

function serve(restore_epoch = bound.restore_epoch) {
  bridge.call.mockImplementation(async (op: string, payload?: Record<string,unknown>) => {
    if (op === "machine_tasks_list") return { items: [], next_cursor: null };
    // P22 retains its mounted BoundedJobPanel; P16 uses the shared catalogue.
    if (op === "sources_list") return { sources: [] };
    if (op === "ui_state_read") return bound;
    if (op === "personal_resources_query") return directoryFixture([],payload);
    if (op === "documents_list") return { documents: [], next_cursor: null, snapshot_count: 0 };
    if (op === "teaching_list") return { items: [], next_cursor: null };
    if (op === "ingest_batches_list") return { ...bound, schema: "archeaxis.ingest-batches/v1", batches: [summary], next_cursor: null };
    if (op === "ingest_batch_get") return { ...bound, ...summary, restore_epoch, members: [member], next_ordinal: null };
    throw new Error(op);
  });
}
beforeEach(() => { bridge.call.mockReset(); });

async function openBatch() {
  fireEvent.click(screen.getByRole("button", { name: "文件夹导入批次" }));
  const button = await screen.findByRole("button", { name: "查看并继续批次 素材" });
  expect(screen.getByText(/清单登记完成/)).toBeInTheDocument();
  fireEvent.click(button);
  expect(bridge.call.mock.calls.some(([op]) => op === "ingest_batch_get")).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "读取从任务记录选定的批次" }));
}

it("opens the exact registered batch in the existing exchange workflow without dispatching", async () => {
  serve();
  render(<Journey />);
  expect(screen.getByRole("button", { name: "AI 任务记录" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "资料处理任务" })).toBeInTheDocument();
  await openBatch();
  expect(await screen.findByText("keep.md")).toBeInTheDocument();
  expect(screen.getByLabelText("重新选择此批次文件夹")).toBeInTheDocument();
  expect(bridge.call).toHaveBeenCalledWith("ingest_batch_get", { batch_id: summary.batch_id });
  expect(bridge.call.mock.calls.filter(([op]) => op === "sources_list")).toEqual([["sources_list", {}]]);
  expect(bridge.call).toHaveBeenCalledWith("personal_resources_query", expect.objectContaining({body:expect.objectContaining({...bound,filter:expect.objectContaining({kind:"source",library:"materials"})})}));
  expect(bridge.call.mock.calls.every(([op]) => ["machine_tasks_list", "sources_list", "ui_state_read", "personal_resources_query", "documents_list",
    "teaching_list", "ingest_batches_list", "ingest_batch_get"].includes(op))).toBe(true);
});

it("refuses a batch after its workspace restore identity changes", async () => {
  serve("changed");
  render(<Journey />);
  await openBatch();
  expect(await screen.findByText(/批次未完整读回/)).toBeInTheDocument();
  expect(screen.queryByText("keep.md")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("重新选择此批次文件夹")).not.toBeInTheDocument();
});

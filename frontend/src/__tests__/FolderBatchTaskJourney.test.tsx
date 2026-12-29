import { directoryFixture } from "../test/originalDirectoryFixture";
import { StrictMode, useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { CanonicalControlledAiSpace } from "../spaces/CanonicalControlledAiSpace";
import { CanonicalExchangeSpace } from "../spaces/CanonicalExchangeSpace";
import { FolderIngest } from "../components/FolderIngest";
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
    : <CanonicalControlledAiSpace pageId="22" onOpenFolderBatch={setSelected} />;
}

function serve(restore_epoch = bound.restore_epoch) {
  bridge.call.mockImplementation(async (op: string, payload?: Record<string,unknown>) => {
    if (op === "machine_tasks_list") return { items: [], next_cursor: null };
    // P22 retains its mounted BoundedJobPanel; P16 uses the shared catalogue.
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
  fireEvent.click(screen.getByRole("button",{name:"任务与记录"}));
  expect(screen.getByRole("button", { name: "AI 任务记录" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "资料处理任务" })).toBeInTheDocument();
  await openBatch();
  expect(await screen.findByText("keep.md")).toBeInTheDocument();
  expect(screen.getByLabelText("重新选择此批次文件夹")).toBeInTheDocument();
  expect(bridge.call).toHaveBeenCalledWith("ingest_batch_get", { batch_id: summary.batch_id });
  expect(bridge.call.mock.calls.some(([op]) => op === "sources_list")).toBe(false);
  expect(bridge.call).toHaveBeenCalledWith("personal_resources_query", expect.objectContaining({body:expect.objectContaining({...bound,filter:expect.objectContaining({kind:"source",library:"materials"})})}));
  expect(bridge.call.mock.calls.every(([op]) => ["machine_tasks_list", "ui_state_read", "personal_resources_query", "documents_list",
    "teaching_list", "ingest_batches_list", "ingest_batch_get"].includes(op))).toBe(true);
});

it("refuses a batch after its workspace restore identity changes", async () => {
  serve("changed");
  render(<Journey />);
  fireEvent.click(screen.getByRole("button",{name:"任务与记录"}));
  await openBatch();
  expect(await screen.findByText(/批次未完整读回/)).toBeInTheDocument();
  expect(screen.queryByText("keep.md")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("重新选择此批次文件夹")).not.toBeInTheDocument();
});

it("matches duplicate labels by registered batch and rejects cross-workspace continuation",async()=>{
  const batches=Array.from({length:9},(_,i)=>({...summary,batch_id:"batch-"+i,created_at:"2026-12-29 00:15:00"}));
  bridge.call.mockImplementation(async(op,payload)=>{
    if(op==="machine_tasks_list")return {items:[],next_cursor:null};
    if(op==="ingest_batches_list")return payload.cursor
      ? {...bound,restore_epoch:"other",batches:[{...summary,batch_id:"other"}],next_cursor:null}
      : {...bound,batches,next_cursor:"more"};
    throw new Error(op);
  });
  const open=vi.fn();
  render(<CanonicalControlledAiSpace pageId="22" onOpenFolderBatch={open}/>);
  fireEvent.click(screen.getByRole("button",{name:"任务与记录"}));
  fireEvent.click(screen.getByRole("button",{name:"文件夹导入批次"}));
  fireEvent.click(await screen.findByRole("button",{name:"下一页批次"}));
  const target=screen.getByRole("button",{name:"查看并继续批次 素材"});
  expect(target).toHaveAccessibleDescription(/batch-8/);
  expect(target).toHaveFocus();
  expect(screen.queryByText("时间待核对")).toBeNull();
  fireEvent.click(target);
  expect(open).toHaveBeenCalledWith({...bound,batch_id:"batch-8"});
  fireEvent.click(screen.getByRole("button",{name:"查看更多批次记录"}));
  await screen.findByRole("alert");
  expect(target).toBeDisabled();
  expect(bridge.call.mock.calls.some(([op])=>op==="ingest_batch_get")).toBe(false);
});

// The formal Vite browser smoke runs the application under React StrictMode.
// A discarded initial effect must not dispatch an extra native history read.
it("reads history once per explicit opening under StrictMode without sending writes",async()=>{
  serve();
  render(<StrictMode><FolderIngest onOpenSource={vi.fn()}/></StrictMode>);
  expect(bridge.call).not.toHaveBeenCalled();
  const toggle=screen.getByRole("button",{name:"读取历史批次"});
  fireEvent.click(toggle);
  await screen.findByRole("button",{name:"查看批次 素材"});
  expect(bridge.call.mock.calls).toEqual([["ingest_batches_list",{}]]);
  fireEvent.click(screen.getByRole("button",{name:"收起历史批次"}));
  expect(toggle).toHaveAttribute("aria-expanded","false");
  expect(toggle).toHaveFocus();
  fireEvent.click(toggle);
  await screen.findByRole("button",{name:"查看批次 素材"});
  expect(bridge.call.mock.calls).toEqual([["ingest_batches_list",{}],["ingest_batches_list",{}]]);
});

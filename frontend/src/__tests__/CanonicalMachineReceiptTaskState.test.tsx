import {directoryFixture, ORIGINAL_TEST_SCOPE} from "../test/originalDirectoryFixture";
import { DiagnosticConsole } from "../components/DiagnosticConsole";
import { resetDiagnostics } from "../presentation/diagnostics";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { CanonicalControlledAiSpace } from "../spaces/CanonicalControlledAiSpace";

const bridge = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));

beforeEach(() => { resetDiagnostics(); bridge.call.mockReset(); });
it("parent and receipt-list refresh preserve pending cancellation, frozen budget and committed checkpoint", async () => {
  let state = "queued", request: string | null = null;
  const source = { source_id: "s1", source_revision: "rev1", sha256: "a".repeat(64), original_name: "synthetic.txt", imported_at: "2026-10-10" };
  const job = { job_id: "j1", kind: "text", state: "queued", input_ref: "s1", created_at: "2026-10-10", completed_at: null, attempt: null, error: null };
  const status = () => ({ job_id: "j1", input_ref: "s1", state, request_id: request, attempt: request ? 1 : null, error: null,
    attempts: request ? [{ attempt: 1, request_id: request, budget: { deadline_ms: 45000 }, steps: { accepted: "RECORDED" }, checkpoint: { status: "CORE_COMMITTED", output_ids: ["committed-output"] }, continuation: { resume_status: "NOT_SUPPORTED" } }] : [] });
  bridge.call.mockImplementation(async (op, payload) => {
    if (op === "machine_tasks_list") return { items: [], next_cursor: null };
    if (op === "ui_state_read") return ORIGINAL_TEST_SCOPE;
    if (op === "personal_resources_query") return directoryFixture([source], payload);
    if (op === "source_jobs") return { source_id: "s1", jobs: [job], jobs_capped: false };
    if (op === "jobs_get" || op === "job_execution_status") return status();
    if (op === "job_execute") { state = "running"; request = payload.request_id; return { job_id: "j1", request_id: request, state, replayed: false }; }
    if (op === "job_execution_cancel") return { job_id: "j1", request_id: request, cancel_requested: true };
    throw new Error(op);
  });
  const view = render(<><CanonicalControlledAiSpace pageId="22" /><DiagnosticConsole /></>);
  fireEvent.click(screen.getByRole("button",{name:"任务与记录"}));
  fireEvent.click(screen.getByRole("button", {name:"资料处理任务"}));
  expect(await screen.findByRole("option", { name: "synthetic.txt" })).toHaveValue("s1");
  fireEvent.change(screen.getByRole("combobox", { name: /^已保存来源/ }), { target: { value: "s1" } });
  await waitFor(() => expect(screen.getByRole("option", { name: "文字解析 · 排队中" })).toHaveValue("j1"));
  fireEvent.change(screen.getByRole("combobox", { name: /^来源任务/ }), { target: { value: "j1" } });
  await screen.findByText("当前状态：待确认。");
  const budget = screen.getByLabelText("最长等待时间（毫秒）");
  fireEvent.click(screen.getByText("处理选项 · 默认等待 60 秒"));
  fireEvent.change(budget, { target: { value: "45000" } });
  fireEvent.click(screen.getByRole("button", { name: "执行已保存任务" }));
  await screen.findByText("当前状态：正在处理。");
  fireEvent.click(screen.getByRole("button", { name: "请求取消" }));
  await screen.findByText("取消待确认，正在查询状态。");
  const frozenRequest = request;
  view.rerender(<><CanonicalControlledAiSpace pageId="22" /><DiagnosticConsole /></>);
  fireEvent.click(screen.getByRole("button", {name:"AI 任务记录"}));
  fireEvent.click(screen.getByRole("button", { name: "刷新任务记录" }));
  await waitFor(() => expect(bridge.call.mock.calls.filter(([op]) => op === "machine_tasks_list")).toHaveLength(2));
  fireEvent.click(screen.getByRole("button", {name:"资料处理任务"}));
  expect(screen.getByRole("combobox", { name: /^来源任务/ })).toHaveValue("j1");
  expect(screen.getByLabelText("最长等待时间（毫秒）")).toBeDisabled();
  expect(screen.getByLabelText("最长等待时间（毫秒）")).toHaveValue(45000);
  fireEvent.click(screen.getByRole("button", { name: "查看诊断：任务步骤与继续条件详细信息" }));
  const payloads = screen.getByLabelText("诊断控制台").querySelectorAll("details[open] pre");
  expect(payloads).toHaveLength(1);
  expect(payloads[0]).toHaveTextContent("committed-output");
  expect(screen.getByText("取消待确认，正在查询状态。")).toBeInTheDocument();
  expect(request).toBe(frozenRequest);
  expect(bridge.call.mock.calls.filter(([op]) => op === "job_execute")).toHaveLength(1);
});

it("keeps an off-page source selection across task tabs and searches past the legacy 500 limit",async()=>{
  const rows=Array.from({length:1000},(_,i)=>({
    source_id:"s"+(i+1),sha256:(i+1).toString(16).padStart(64,"0"),original_name:"资料"+(i+1)+".txt",
  }));
  bridge.call.mockImplementation(async(op,payload)=>{
    if(op==="machine_tasks_list")return {items:[],next_cursor:null};
    if(op==="ui_state_read")return ORIGINAL_TEST_SCOPE;
    if(op==="personal_resources_query")return directoryFixture(rows,payload);
    if(op==="source_jobs")return {source_id:payload.source_id,jobs:[],jobs_capped:false};
    throw new Error(op);
  });
  render(<CanonicalControlledAiSpace pageId="22"/>);
  fireEvent.click(screen.getByRole("button",{name:"任务与记录"}));
  const tab=()=>screen.getByRole("button",{name:"资料处理任务"});
  fireEvent.click(tab());
  const picker=()=>screen.getByRole("combobox",{name:"已保存来源"});
  fireEvent.click(await screen.findByRole("button",{name:"下一页来源"}));
  await screen.findByRole("option",{name:"资料25.txt"});
  fireEvent.change(picker(),{target:{value:"s25"}});
  await screen.findByText(/还没有处理任务/);
  fireEvent.click(screen.getByRole("button",{name:"AI 任务记录"}));
  fireEvent.click(tab());
  expect(picker()).toHaveDisplayValue("资料25.txt");
  expect(screen.getByRole("option",{name:"资料25.txt"})).toBeEnabled();
  expect(screen.getByText(/2 \/ 42/)).toBeVisible();
  for (const n of [501,1000]) {
    fireEvent.change(screen.getByRole("searchbox",{name:"查找任务来源"}),{target:{value:"资料"+n+".txt"}});
    fireEvent.click(screen.getByRole("button",{name:"查找来源"}));
    await screen.findByRole("option",{name:"资料"+n+".txt"});
    expect(picker()).toHaveValue("");
    fireEvent.change(picker(),{target:{value:"s"+n}});
    await screen.findByText(/还没有处理任务/);
  }
  expect(bridge.call.mock.calls.filter(([op])=>op==="source_jobs").map(([,p])=>p.source_id)).toEqual(["s25","s501","s1000"]);
  expect(bridge.call.mock.calls.some(([op])=>["job_execute","sources_list"].includes(op))).toBe(false);
});

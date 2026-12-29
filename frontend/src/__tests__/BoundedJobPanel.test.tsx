import {directoryFixture, ORIGINAL_TEST_SCOPE} from "../test/originalDirectoryFixture";
vi.mock("../api/personalResources", async importOriginal => ({
  ...await importOriginal<typeof import("../api/personalResources")>(),
  readResourceScope: async () => ORIGINAL_TEST_SCOPE,
  queryResources: async (scope: object, query: object) => directoryFixture([source], {body:{...scope,...query}}),
}));
import { DiagnosticConsole } from "../components/DiagnosticConsole";
import { resetDiagnostics, useDiagnostics } from "../presentation/diagnostics";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BoundedJobPanel, type BoundedJobCommand } from "../components/BoundedJobPanel";
import { asrModelFailure } from "./fixtures/asrModelFailure";

const source = { source_id: "s1", source_revision: "rev1", sha256: "a".repeat(64), original_name: "synthetic.txt", imported_at: "2026-10-10" };
const job = { job_id: "j1", kind: "text", state: "queued", input_ref: "s1", created_at: "2026-10-10", completed_at: null, attempt: null, error: null };
function row(state = "queued", request: string | null = null, extra = {}) { return { job_id: "j1", input_ref: "s1", state, attempt: request ? 1 : null, request_id: request, error: null, ...extra }; }
let state: ReturnType<typeof row>, execute: (payload: Record<string, unknown>) => Promise<unknown>, status: () => Promise<unknown>, cancellation: (payload: Record<string, unknown>) => Promise<unknown>;
const command = vi.fn<BoundedJobCommand>();
beforeEach(() => {
  resetDiagnostics();
  command.mockReset();
  job.kind = "text";
  state = row();
  execute = async payload => { state = row("running", String(payload.request_id)); return { job_id: "j1", request_id: payload.request_id, state: "running", replayed: false }; };
  status = async () => state;
  cancellation = async payload => ({ job_id: "j1", request_id: payload.request_id, cancel_requested: true });
  command.mockImplementation(async (op, payload) => {
    switch (op) {
      case "source_jobs": return { source_id: payload.source_id, jobs: [job], jobs_capped: true };
      case "jobs_get": return state;
      case "job_execution_status": return status();
      case "job_execute": return execute(payload);
      case "job_execution_cancel": return cancellation(payload);
      default: throw new Error(`No finite fixture operation ${op}`);
    }
  });
});
async function select() {
  render(<><BoundedJobPanel command={command} pollMs={60000} /><DiagnosticConsole /></>);
  await screen.findByRole("option", { name: /synthetic.txt/ });
  fireEvent.change(screen.getByLabelText("已保存来源"), { target: { value: "s1" } });
  await waitFor(() => expect(screen.getByRole("option", { name: "文字解析 · 排队中" })).toHaveValue("j1"));
  fireEvent.change(screen.getByLabelText("来源任务"), { target: { value: "j1" } });
  await waitFor(() => expect(screen.getByRole("button", { name: "执行已保存任务" })).toBeEnabled());
}
describe("BoundedJobPanel isolated finite-port behavior", () => {
  it("keeps raw status failures behind explicit details without retrying the accepted request", async () => {
    const diagnostics = renderHook(useDiagnostics);
    await select(); fireEvent.click(screen.getByRole("button", { name: "执行已保存任务" }));
    await screen.findByText(/^当前状态：正在处理。/);
    const request = state.request_id;
    const raw = "SyntaxError /workspace/private-input HTTP 503";
    status = async () => { throw new Error(raw); };
    fireEvent.click(screen.getByRole("button", { name: "刷新实际状态" }));
    const message = await screen.findByText(/任务状态暂时无法确认/);
    expect(message).not.toHaveTextContent(raw);
    expect(message).not.toHaveTextContent(/SyntaxError|workspace|HTTP/);
    expect(message).toHaveTextContent("已有处理记录和进度保留");
    expect(diagnostics.result.current).toHaveLength(0);
    expect(state.request_id).toBe(request);
    expect(screen.getByRole("button", { name: "执行已保存任务" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "查看诊断：任务状态读取错误详细信息" }));
    expect(diagnostics.result.current).toHaveLength(1);
    expect(diagnostics.result.current[0].label).toBe("任务状态读取错误详细信息");
    expect(JSON.stringify(diagnostics.result.current[0].payload)).not.toContain("/workspace/private-input");
    expect(diagnostics.result.current[0].automatic).not.toBe(true);
    expect(command.mock.calls.filter(([op]) => op === "job_execute")).toHaveLength(1);
  });
  it("shows actual missing-model recovery without bypassing the Core retry condition",async()=>{
    await select();fireEvent.click(screen.getByRole("button",{name:"执行已保存任务"}));
    await screen.findByText(/^当前状态：正在处理。/);
    const request=state.request_id!;
    const error=JSON.stringify(asrModelFailure({job_id:"j1",request_id:request,attempt:1}));
    state=row("failed",request,{error,attempts:[{attempt:1,request_id:request,continuation:{new_attempt_eligible_state:false}}]});
    fireEvent.click(screen.getByRole("button",{name:"刷新实际状态"}));
    expect(await screen.findByRole("region",{name:"语音转写组件恢复指引"})).toHaveTextContent("缺少语音转写模型");
    expect(screen.getByRole("button",{name:"重新处理"})).toBeDisabled();
    fireEvent.click(screen.getByRole("button",{name:"查看诊断：语音转写模型缺失诊断"}));
    const details=screen.getByLabelText("诊断控制台").querySelector("details[open] pre")!;
    const displayed = JSON.parse(details.textContent!).error;
    expect(JSON.parse(displayed)).toMatchObject({job_id:"j1",request_id:request,attempt:1});
    expect(displayed).not.toContain("C:/");
    expect(displayed).toContain("[本地路径]");
    expect(command.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(1);
    expect(screen.getByRole("button",{name:"刷新实际状态"})).toBeEnabled();
  });
  it("allows a new bounded attempt only from actual current continuation condition", async () => {
    await select(); fireEvent.click(screen.getByText("执行已保存任务"));
    await screen.findByText(/^当前状态：正在处理。/);
    const priorRequest = state.request_id;
    state = row("failed", priorRequest, { attempts: [{ attempt: 1, request_id: priorRequest, budget: { deadline_ms: 60000 }, steps: { terminal_write: "RECORDED" }, checkpoint: { status: "NOT_OBSERVED" }, continuation: { new_attempt_eligible_state: false, resume_status: "NOT_SUPPORTED" } }] });
    fireEvent.click(screen.getByText("刷新实际状态")); await screen.findByText(/^当前状态：失败。/);
    expect(screen.getByText("重新处理")).toBeDisabled();
    state = row("failed", priorRequest, { attempts: [{ attempt: 1, request_id: priorRequest, budget: { deadline_ms: 60000 }, steps: { terminal_write: "RECORDED" }, checkpoint: { status: "NOT_OBSERVED" }, continuation: { new_attempt_eligible_state: true, resume_status: "NOT_SUPPORTED" } }] });
    fireEvent.click(screen.getByText("刷新实际状态"));
    await waitFor(() => expect(screen.getByText("重新处理")).toBeEnabled());
    fireEvent.click(screen.getByText("重新处理"));
    await waitFor(() => expect(command.mock.calls.filter(([op]) => op === "job_execute")).toHaveLength(2));
    const calls=command.mock.calls.filter(([op]) => op === "job_execute");
    expect(calls[1][1].request_id).not.toBe(calls[0][1].request_id);
    expect(calls[1][1].body).toEqual(calls[0][1].body);
  });
  it("video does not advertise transcribe-only split or word parameters", async () => {
    job.kind="video";
    render(<BoundedJobPanel command={command} pollMs={60000}/>);
    await screen.findByRole("option",{name:/synthetic.txt/});
    fireEvent.change(screen.getByLabelText("已保存来源"),{target:{value:"s1"}});
    await waitFor(() => expect(screen.getByRole("option", { name: "视频解析 · 排队中" })).toHaveValue("j1"));
    fireEvent.change(screen.getByLabelText("来源任务"),{target:{value:"j1"}});
    await waitFor(()=>expect(screen.getByText("执行已保存任务")).toBeEnabled());
    expect(screen.getByLabelText("分段处理媒体")).toBeDisabled();
    expect(screen.getByLabelText("词级时间")).toBeDisabled();
    fireEvent.click(screen.getByText("执行已保存任务"));
    await waitFor(()=>expect(command.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(1));
    expect(command.mock.calls.find(([op])=>op==="job_execute")![1].body).toEqual({deadline_ms:60000,split:false,words:false});
  });
  it("selects persisted source/jobs, reads jobs_get and reports inventory cap", async () => {
    await select(); expect(command).toHaveBeenCalledWith("jobs_get", { job_id: "j1" });
    expect(screen.getByText(/只列最近 50/)).toBeInTheDocument();
    expect(command.mock.calls.some(([op]) => op === "job_execute")).toBe(false);
  });
  it("refuses invalid budget before any execute call", async () => {
    await select(); fireEvent.change(screen.getByLabelText("最长等待时间（毫秒）"), { target: { value: "300001" } });
    fireEvent.click(screen.getByText("执行已保存任务"));
    expect(await screen.findByText(/预算必须/)).toBeInTheDocument();
    expect(command.mock.calls.some(([op]) => op === "job_execute")).toBe(false);
  });
  it("lost acknowledgement retains exact request and budget on retry", async () => {
    let count = 0;
    execute = async payload => { count++; if (count === 1) throw new Error("lost ack"); state = row("running", String(payload.request_id)); return { job_id: "j1", request_id: payload.request_id, state: "running" }; };
    await select(); fireEvent.change(screen.getByLabelText("最长等待时间（毫秒）"), { target: { value: "12000" } });
    fireEvent.click(screen.getByText("执行已保存任务"));
    await screen.findByText(/执行未确认/);
    expect(screen.getByLabelText("最长等待时间（毫秒）")).toBeDisabled();
    fireEvent.click(screen.getByText("同请求重试"));
    await waitFor(() => expect(count).toBe(2));
    const calls = command.mock.calls.filter(([op]) => op === "job_execute");
    expect(calls[0][1]).toEqual(calls[1][1]);
    expect(calls[0][1].body).toEqual({ deadline_ms: 12000, split: false, words: false });
    expect(String(calls[0][1].request_id)).toMatch(/^job_/);
  });
  it("cancel accepted is pending until actual cancelled state; checkpoint stays verbatim", async () => {
    await select(); fireEvent.click(screen.getByText("执行已保存任务"));
    await waitFor(() => expect(screen.getByRole("button", { name: "请求取消" })).toBeEnabled());
    fireEvent.click(screen.getByText("请求取消"));
    await screen.findByText(/取消待确认/);
    expect(screen.queryByText(/^当前状态：已取消。/)).not.toBeInTheDocument();
    state = row("cancelled", state.request_id, { error: "user cancellation", checkpoint: { opaque: { preserved: "fixture-receipt" }, windows_present: 2 } });
    fireEvent.click(screen.getByText("刷新实际状态"));
    await screen.findByText(/^当前状态：已取消。/);
    expect(screen.queryByText(/取消待确认/)).not.toBeInTheDocument();
    expect(jobStatusDetails()).toHaveTextContent("fixture-receipt");
    expect(screen.getByRole("button", { name: "执行已保存任务" })).toBeDisabled();
  });
  it("failed status refresh preserves previous complete checkpoint receipt", async () => {
    await select(); fireEvent.click(screen.getByText("执行已保存任务"));
    await waitFor(() => expect(screen.getByText(/^当前状态：正在处理。/)).toBeInTheDocument());
    state = row("running", state.request_id, { checkpoint: { external_future_field: "keep-this" } });
    await act(async () => { fireEvent.click(screen.getByText("刷新实际状态")); }); expect(jobStatusDetails()).toHaveTextContent("keep-this");
    status = async () => { throw new Error("offline"); };
    fireEvent.click(screen.getByText("刷新实际状态")); await screen.findByText(/任务状态暂时无法确认/);
    expect(jobStatusDetails()).toHaveTextContent("keep-this");
  });
  it("wrong execute request identity cannot unlock the frozen payload", async () => {
    execute = async () => ({ job_id: "j1", request_id: "wrong", state: "running" });
    await select(); fireEvent.click(screen.getByText("执行已保存任务"));
    await screen.findByText(/执行未确认/);
    expect(screen.getByRole("button", { name: "同请求重试" })).toBeEnabled();
    expect(screen.getByLabelText("来源任务")).toBeDisabled();
  });
  it("newer read wins over delayed earlier status and wrong-request readback is rejected", async () => {
    await select(); fireEvent.click(screen.getByText("执行已保存任务"));
    await screen.findByText(/^当前状态：正在处理。/);
    let resolve!: (value: unknown) => void;
    status = () => new Promise(done => { resolve = done; });
    fireEvent.click(screen.getByText("刷新实际状态"));
    status = async () => row("succeeded", state.request_id);
    fireEvent.click(screen.getByText("刷新实际状态")); await screen.findByText(/^当前状态：已完成。/);
    await act(async () => { resolve(row("running", state.request_id)); });
    expect(screen.getByText(/^当前状态：已完成。/)).toBeInTheDocument();
    status = async () => row("failed", "different-request");
    fireEvent.click(screen.getByText("刷新实际状态")); await screen.findByText(/任务状态暂时无法确认/);
    expect(screen.getByText(/^当前状态：已完成。/)).toBeInTheDocument();
  });
  it("multiple panels have distinct dirty owners and unmount only clears their own", async () => {
    const events: Array<{ owner: string; dirty: boolean }> = [];
    const listener = (event: Event) => events.push((event as CustomEvent).detail);
    window.addEventListener("archeaxis-draft-dirty", listener);
    const first = render(<BoundedJobPanel command={command} />), second = render(<BoundedJobPanel command={command} />);
    const owners = new Set(events.map(event => event.owner)); expect(owners.size).toBe(2);
    first.unmount(); second.unmount();
    expect(events.slice(-2).every(event => !event.dirty)).toBe(true);
    window.removeEventListener("archeaxis-draft-dirty", listener);
  });
  it("polls persisted terminal state without treating execute acknowledgement as success", async () => {
    render(<BoundedJobPanel command={command} pollMs={250} />);
    await screen.findByRole("option", { name: /synthetic.txt/ });
    fireEvent.change(screen.getByLabelText("已保存来源"), { target: { value: "s1" } });
    await waitFor(() => expect(screen.getByRole("option", { name: "文字解析 · 排队中" })).toHaveValue("j1"));
    fireEvent.change(screen.getByLabelText("来源任务"), { target: { value: "j1" } });
    await waitFor(() => expect(screen.getByText("执行已保存任务")).toBeEnabled());
    fireEvent.click(screen.getByText("执行已保存任务"));
    await screen.findByText(/^当前状态：正在处理。/);
    expect(screen.getByText(/有待确认的任务请求/)).toBeVisible();
    state = row("succeeded", state.request_id);
    await screen.findByText(/^当前状态：已完成。/);
    expect(screen.queryByText(/有待确认的任务请求/)).toBeNull();
    expect(screen.getByRole("button",{name:"查看诊断：历史处理请求"})).toBeEnabled();
    expect(command.mock.calls.filter(([op]) => op === "job_execution_status").length).toBeGreaterThanOrEqual(2);
  });
  it("cancellation of reopened running job pins request even without a local execution attempt", async () => {
    state = row("running", "saved-request");
    render(<BoundedJobPanel command={command} pollMs={60000} />);
    await screen.findByRole("option", { name: /synthetic.txt/ });
    fireEvent.change(screen.getByLabelText("已保存来源"), { target: { value: "s1" } });
    await waitFor(() => expect(screen.getByRole("option", { name: "文字解析 · 排队中" })).toHaveValue("j1"));
    fireEvent.change(screen.getByLabelText("来源任务"), { target: { value: "j1" } });
    await waitFor(() => expect(screen.getByText("请求取消")).toBeEnabled());
    fireEvent.click(screen.getByText("请求取消")); await screen.findByText(/取消待确认/);
    state = row("cancelled", "unrelated-new-request");
    fireEvent.click(screen.getByText("刷新实际状态")); await screen.findByText(/任务状态暂时无法确认/);
    expect(screen.getByText(/取消待确认/)).toBeInTheDocument();
    state = row("cancelled", "saved-request");
    fireEvent.click(screen.getByText("刷新实际状态")); await screen.findByText(/^当前状态：已取消。/);
    expect(screen.queryByText(/取消待确认/)).not.toBeInTheDocument();
    expect(command).toHaveBeenCalledWith("job_execution_cancel", { job_id: "j1", request_id: "saved-request" });
  });
});

function jobStatusDetails() {
  fireEvent.click(screen.getByRole("button", { name: "查看诊断：任务状态与保存进度详细信息" }));
  const payloads = screen.getByLabelText("诊断控制台").querySelectorAll("details[open] pre");
  expect(payloads).toHaveLength(1);
  return payloads[0];
}

it("distinguishes missing tasks from a failed list and retries only the read",async()=>{
  let reads=0;
  command.mockImplementation(async op=>{
    if(op==="source_jobs"){
      if(!reads++)throw new Error("offline");
      return {source_id:"s1",jobs:[],jobs_capped:false};
    }
    throw new Error("Unexpected action "+op);
  });
  render(<BoundedJobPanel command={command}/>);
  await screen.findByText("synthetic.txt");
  fireEvent.change(screen.getByLabelText("已保存来源"),{target:{value:"s1"}});
  fireEvent.click(await screen.findByRole("button",{name:"重新读取来源任务"}));
  expect(await screen.findByText("这份资料还没有处理任务，可切换到其他来源。")).toBeVisible();
  expect(screen.getByLabelText("来源任务")).toBeDisabled();
  expect(screen.queryByRole("button",{name:"执行已保存任务"})).toBeNull();
  expect(command.mock.calls.map(([name])=>name)).toEqual(["source_jobs","source_jobs"]);
});

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { CanonicalMachineReceiptsSpace } from "../spaces/CanonicalMachineReceiptsSpace";
import { CanonicalControlledAiSpace } from "../spaces/CanonicalControlledAiSpace";
import { DiagnosticConsole } from "../components/DiagnosticConsole";
import { resetDiagnostics } from "../presentation/diagnostics";
const bridge = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));
const row = (id = "answer_a") => ({ task_id: id, principal: "machine", conditions: JSON.stringify({ question: "SYNTHETIC question", answer: { answer: "SYNTHETIC answer" } }), model_version: "fixture/model", scope: "runtime.answer", outcome: "unmeasured", knowledge_version: "knowledge_a@v1", method_version: null, tool_version: null, failure: null, retest_of: null, recorded_at: "2026-10-10" });
beforeEach(() => { bridge.call.mockReset(); resetDiagnostics(); });

it("SIMULATED: refreshing an empty history keeps focus, suppresses duplicate reads and respects a focus change", async () => {
  const empty = { items: [], next_cursor: null };
  let finish!: () => void;
  const list = vi.fn().mockResolvedValueOnce(empty).mockImplementation(() => new Promise(resolve => {
    finish = () => resolve(empty);
  }));
  bridge.call.mockImplementation((op:string) => op === "machine_tasks_list" ? list() : Promise.resolve({sources:[]}));
  render(<CanonicalControlledAiSpace pageId="22" />);
  await screen.findByText("还没有 AI 任务记录");
  const refresh = screen.getByRole("button", { name: "刷新任务记录" });
  refresh.focus();
  fireEvent.click(refresh);
  expect(refresh).toHaveFocus();
  expect(refresh).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(refresh);
  expect(list).toHaveBeenCalledTimes(2);
  await act(async () => finish());
  expect(refresh).toHaveFocus();
  expect(refresh).toHaveAttribute("aria-disabled", "false");
  fireEvent.click(refresh);
  fireEvent.click(screen.getByRole("button",{name:"任务与记录"}));
  const history = screen.getByRole("button", { name: "AI 任务记录" });
  history.focus();
  await act(async () => finish());
  expect(history).toHaveFocus();
  expect(list).toHaveBeenCalledTimes(3);
});

it("SIMULATED: reads persisted conditions and keeps machine measurement separate", async () => {
  bridge.call.mockImplementation(async (op: string) => op === "machine_tasks_list" ? { items: [row()], next_cursor: null } : row());
  render(<CanonicalMachineReceiptsSpace />);
  fireEvent.click(await screen.findByRole("button", { name: "AI 回答 1 · 未测评" }));
  expect(await screen.findByText("SYNTHETIC answer")).toBeTruthy();
  expect(screen.getByText("SYNTHETIC question")).toBeTruthy();
  expect(bridge.call).toHaveBeenCalledWith("machine_task_get", { task_id: "answer_a" });
  expect(bridge.call.mock.calls.every(([op]) => !["machine_answer", "machine_correction", "machine_retest"].includes(op))).toBe(true);
});
it("SIMULATED: failed list cannot masquerade as empty or success, keeps recovery and diagnostic, omits only unused details", async () => {
  bridge.call.mockRejectedValue(new Error("read failed"));
  const {container}=render(<CanonicalControlledAiSpace pageId="22" />);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText("运行一次回答后可查看记录。")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"任务与记录"}));
  const toolbar=within(screen.getByRole("navigation",{name:"AI 工作流"})).getByRole("group",{name:"任务内容类型"});
  expect(within(toolbar).getByRole("button",{name:"AI 任务记录"})).toBeVisible();
  const recovery=screen.getByRole("group",{name:"读取与恢复任务记录"});
  expect(within(recovery).getByRole("alert")).toHaveTextContent("任务读取失败，请刷新记录。");
  expect(within(recovery).getByRole("button",{name:"刷新任务记录"})).toBeVisible();
  expect(screen.getAllByRole("button",{name:"刷新任务记录"})).toHaveLength(1);
  expect(within(recovery).getByRole("button",{name:"查看诊断：任务读取失败"})).toBeVisible();
  expect(container.querySelector(".machine-history-workspace")).toHaveAttribute("data-history-unavailable","true");
  expect(container.querySelector(".machine-history-workspace")).not.toHaveAttribute("data-history-empty");
  expect(container.querySelector(".machine-task-detail")).toHaveAttribute("hidden");
});

it("SIMULATED: a failed refresh retains the selected fixed receipt and does not collapse live detail", async()=>{
  let fail=false;bridge.call.mockImplementation(async(op:string)=>{if(op==="machine_tasks_list"){if(fail)throw new Error("refresh failed");return {items:[row()],next_cursor:null};}return row();});
  const{container}=render(<CanonicalMachineReceiptsSpace/>);
  fireEvent.click(await screen.findByRole("button",{name:"AI 回答 1 · 未测评"}));
  expect(await screen.findByText("SYNTHETIC answer")).toBeVisible();
  fail=true;fireEvent.click(screen.getByRole("button",{name:"刷新任务记录"}));
  expect(await screen.findByText("任务读取失败，请刷新记录。")).toBeVisible();
  expect(screen.getByLabelText("历史机器回答")).toHaveTextContent("SYNTHETIC answer");
  expect(container.querySelector(".machine-task-detail")).not.toHaveAttribute("hidden");
  expect(container.querySelector(".machine-history-workspace")).not.toHaveAttribute("data-history-unavailable");
  expect(screen.getByRole("button",{name:"关闭任务详情"})).toBeVisible();
  expect(bridge.call.mock.calls.some(([op])=>["machine_answer","machine_evaluate","machine_retest"].includes(op))).toBe(false);
});
it("shows a local readable task time while preserving the exact timestamp and task identity", async () => {
  const saved={...row("answer_exact"),recorded_at:"2026-10-27T06:35:12.000Z"};
  bridge.call.mockImplementation(async (op:string)=>op==="machine_tasks_list"?{items:[saved],next_cursor:null}:saved);
  const {container}=render(<CanonicalMachineReceiptsSpace/>);
  fireEvent.click(await screen.findByRole("button",{name:"AI 回答 1 · 未测评"}));
  await screen.findByText("SYNTHETIC answer");
  const time=container.querySelector("time")!;
  expect(time).toHaveAttribute("datetime",saved.recorded_at);
  expect(time).toHaveAttribute("title",saved.recorded_at);
  expect(time.textContent).not.toBe(saved.recorded_at);
  expect(bridge.call).toHaveBeenCalledWith("machine_task_get",{task_id:"answer_exact"});
});
it("SIMULATED: shows the actual failed-evaluation scope and preserves its raw failure in diagnostics", async () => {
  const evaluation = { ...row("evaluation_a"), scope: "runtime.evaluation.failed", outcome: "failed", failure: "SYNTHETIC_RAW_FAILURE" };
  bridge.call.mockImplementation(async (op: string) => op === "machine_tasks_list" ? { items: [evaluation], next_cursor: null } : evaluation);
  render(<><CanonicalMachineReceiptsSpace /><DiagnosticConsole /></>);
  fireEvent.click(await screen.findByRole("button", { name: "回答评测 1 · 失败" }));
  await screen.findByText("SYNTHETIC answer");
  expect(screen.getByText("任务失败，请查看诊断。")).toBeVisible();
  expect(screen.queryByText("SYNTHETIC_RAW_FAILURE")).toBeNull();
  expect(screen.queryByText("evaluation_a")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "查看诊断：完整任务详细信息" }));
  expect(screen.getByLabelText("诊断控制台")).toHaveTextContent("SYNTHETIC_RAW_FAILURE");
  expect(bridge.call).toHaveBeenCalledWith("machine_task_get", { task_id: "evaluation_a" });
  expect(bridge.call.mock.calls.some(([op]) => ["machine_answer", "machine_evaluate", "machine_retest"].includes(op))).toBe(false);
});
it("SIMULATED: detail identity or conditions mismatch is rejected", async () => {
  bridge.call.mockImplementation(async (op: string) => op === "machine_tasks_list" ? { items: [row()], next_cursor: null } : { ...row(), conditions: "different" });
  render(<CanonicalMachineReceiptsSpace />);
  fireEvent.click(await screen.findByRole("button", { name: "AI 回答 1 · 未测评" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText(/SYNTHETIC answer/)).toBeNull();
  expect(screen.getByText("记录身份尚未核对。")).toBeVisible();
});
it("SIMULATED: stable pagination adds unique receipts without running tasks", async () => {
  bridge.call.mockImplementation(async (_op: string, p: { cursor?: string }) => p.cursor ? { items: [row("answer_b")], next_cursor: null } : { items: [row()], next_cursor: "answer_a" });
  render(<CanonicalMachineReceiptsSpace />);
  fireEvent.click(await screen.findByRole("button", { name: "查看更多任务记录" }));
  expect(await screen.findByRole("button", { name: "AI 回答 2 · 未测评" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "AI 回答 1 · 未测评" })).toBeTruthy();
  expect(bridge.call).toHaveBeenCalledWith("machine_tasks_list", { cursor: "answer_a" });
});
it("SIMULATED: closed detail ignores a late readback", async () => {
  let finish!: (value: unknown) => void;
  bridge.call.mockImplementation((op: string) => op === "machine_tasks_list" ? Promise.resolve({ items: [row()], next_cursor: null }) : new Promise(resolve => { finish = resolve; }));
  render(<CanonicalMachineReceiptsSpace />);
  fireEvent.click(await screen.findByRole("button", { name: "AI 回答 1 · 未测评" }));
  fireEvent.click(screen.getByRole("button", { name: "关闭任务详情" }));
  await act(async () => finish(row()));
  expect(screen.queryByText("SYNTHETIC answer")).toBeNull();
  expect(screen.getByRole("heading", {name:"选择一条任务记录"})).toBeTruthy();
});

it("shows retirement of the exact saved answer knowledge without changing the answer", async () => {
  const original = row();
  const saved = {...original, conditions: JSON.stringify({...JSON.parse(original.conditions), answer_id: original.task_id, knowledge_id: "knowledge_a"})};
  bridge.call.mockImplementation(async (op: string) => {
    if (op === "sources_list") return {sources: []};
    if (op === "machine_tasks_list") return {items: [], next_cursor: null};
    if (op === "machine_task_get") return saved;
    if (op === "knowledge_qualification") return {
      knowledge_id: "knowledge_a", exists: true, status: "deprecated", currentness: "not_current",
      active: false, successor_count: 0, superseded_by: null, valid_to: "2026-12-03T06:15:00.000Z",
    };
    throw new Error(op);
  });
  render(<CanonicalMachineReceiptsSpace initialTaskId="answer_a"/>);
  expect(await screen.findByText(/知识引用已失效/)).toBeInTheDocument();
  expect(screen.getByLabelText("历史机器回答")).toHaveTextContent("SYNTHETIC answer");
  expect(bridge.call).toHaveBeenCalledWith("knowledge_qualification", {id: "knowledge_a"});
  expect(bridge.call.mock.calls.every(([op]) => ["sources_list", "machine_tasks_list", "machine_task_get", "knowledge_qualification"].includes(op))).toBe(true);
});

it("SIMULATED: unverified list metadata shows a marked question preview but not any answer", async () => {
  let finish!: (value: unknown) => void;
  const fullQuestion = "问题甲".repeat(30);
  const saved = {...row(), conditions: JSON.stringify({question: fullQuestion, answer: {answer: "UNVERIFIED_SECRET_ANSWER"}})};
  bridge.call.mockImplementation((op: string) => op === "machine_tasks_list" ? Promise.resolve({items:[saved], next_cursor:null}) : new Promise(resolve => {finish=resolve;}));
  render(<CanonicalMachineReceiptsSpace/>);
  const button = await screen.findByRole("button",{name:"AI 回答 1 · 未测评"});
  expect(screen.getByText("列表记录 · 未核对")).toBeVisible();
  expect(screen.getByText("问题预览（前 48 字）：" + Array.from(fullQuestion).slice(0,48).join(""))).toBeVisible();
  expect(screen.queryByText(/UNVERIFIED_SECRET_ANSWER/)).toBeNull();
  fireEvent.click(button);
  expect(screen.getByText("记录身份尚未核对。")).toBeVisible();
  expect(screen.queryByText(/UNVERIFIED_SECRET_ANSWER/)).toBeNull();
  await act(async()=>finish(saved));
  expect(await screen.findByText(fullQuestion)).toBeVisible();
  expect(screen.getByLabelText("历史机器回答")).toHaveTextContent("UNVERIFIED_SECRET_ANSWER");
  expect(screen.getByText("已确认的历史记录；当前授权未读取。")).toBeVisible();
});

it("SIMULATED: wrong fixed version in the detail never reveals either list or returned machine answer", async () => {
  const listed = {...row(), conditions: JSON.stringify({question:"问题",answer:{answer:"LIST_UNVERIFIED_ANSWER"}})};
  const proof = {...listed, knowledge_version:"knowledge_a@v2", conditions: JSON.stringify({question:"另一问题",answer:{answer:"WRONG_VERSION_ANSWER"}})};
  bridge.call.mockImplementation(async (op: string) => op === "machine_tasks_list" ? {items:[listed],next_cursor:null} : proof);
  render(<CanonicalMachineReceiptsSpace/>);
  fireEvent.click(await screen.findByRole("button",{name:"AI 回答 1 · 未测评"}));
  await screen.findByRole("alert");
  expect(screen.queryByText(/LIST_UNVERIFIED_ANSWER|WRONG_VERSION_ANSWER/)).toBeNull();
  expect(screen.queryByLabelText("历史机器回答")).toBeNull();
  expect(screen.queryByText("已确认的历史记录；当前授权未读取。")).toBeNull();
});

it("retries only the pinned historical task outside the list, rejecting a wrong identity and never executing it",async()=>{
  let reads=0;
  bridge.call.mockImplementation(async(op:string,p:{task_id?:string})=>{
    if(op==="machine_tasks_list")return {items:[],next_cursor:null};
    if(op!=="machine_task_get"||p.task_id!=="pinned_task")throw new Error("unexpected operation");
    if(++reads===1)throw new Error("failed read");
    return reads===2?{...row("another_task"),conditions:JSON.stringify({answer:{answer:"WRONG ID ANSWER"}})}:row("pinned_task");
  });
  render(<CanonicalMachineReceiptsSpace initialTaskId="pinned_task"/>);
  const retry=await screen.findByRole("button",{name:"重新读取该任务"});
  fireEvent.click(retry);
  expect(await screen.findByRole("button",{name:"重新读取该任务"})).toBeVisible();
  expect(screen.queryByText("WRONG ID ANSWER")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"重新读取该任务"}));
  expect(await screen.findByLabelText("历史机器回答")).toHaveTextContent("SYNTHETIC answer");
  expect(bridge.call.mock.calls.filter(([op])=>op==="machine_task_get")).toEqual(Array.from({length:3},()=>["machine_task_get",{task_id:"pinned_task"}]));
  expect(bridge.call.mock.calls.every(([op])=>["machine_tasks_list","machine_task_get","sources_list"].includes(op))).toBe(true);
  fireEvent.click(screen.getByRole("button",{name:"关闭任务详情"}));
  expect(screen.getByRole("button",{name:"刷新任务记录"})).toHaveFocus();
  expect(screen.queryByLabelText("历史机器回答")).toBeNull();
});

it("ignores a late pinned ACK after a new explicit target is opened",async()=>{
  let finish!:(value:unknown)=>void;
  const newer={...row("newer"),conditions:JSON.stringify({answer:{answer:"NEWER ANSWER"}})};
  bridge.call.mockImplementation((op:string,p:{task_id?:string})=>{
    if(op==="machine_tasks_list")return Promise.resolve({items:[],next_cursor:null});
    if(op==="machine_task_get"&&p.task_id==="older")return new Promise(resolve=>{finish=resolve;});
    if(op==="machine_task_get"&&p.task_id==="newer")return Promise.resolve(newer);
    return Promise.reject(Error(op));
  });
  const {rerender}=render(<CanonicalMachineReceiptsSpace initialTaskId="older"/>);
  rerender(<CanonicalMachineReceiptsSpace initialTaskId="newer"/>);
  expect(await screen.findByLabelText("历史机器回答")).toHaveTextContent("NEWER ANSWER");
  await act(async()=>finish(row("older")));
  expect(screen.getByLabelText("历史机器回答")).toHaveTextContent("NEWER ANSWER");
  expect(screen.queryByText("SYNTHETIC answer")).toBeNull();
});


it("reopens exactly the same pinned task only on a new explicit request, without executing it",async()=>{
  bridge.call.mockImplementation(async(op:string)=>op==="machine_tasks_list"?{items:[],next_cursor:null}:row("pinned"));
  const {rerender}=render(<CanonicalMachineReceiptsSpace initialTaskId="pinned" initialTaskRequest={1}/>);
  expect(await screen.findByLabelText("历史机器回答")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"关闭任务详情"}));
  expect(screen.queryByLabelText("历史机器回答")).toBeNull();
  rerender(<CanonicalMachineReceiptsSpace active={false} initialTaskId="pinned" initialTaskRequest={1}/>);
  rerender(<CanonicalMachineReceiptsSpace active initialTaskId="pinned" initialTaskRequest={1}/>);
  expect(bridge.call.mock.calls.filter(([op])=>op==="machine_task_get")).toHaveLength(1);
  rerender(<CanonicalMachineReceiptsSpace initialTaskId="pinned" initialTaskRequest={2}/>);
  expect(await screen.findByLabelText("历史机器回答")).toBeVisible();
  expect(bridge.call.mock.calls.filter(([op])=>op==="machine_task_get")).toEqual([["machine_task_get",{task_id:"pinned"}],["machine_task_get",{task_id:"pinned"}]]);
  expect(bridge.call.mock.calls.every(([op])=>["machine_tasks_list","machine_task_get","sources_list"].includes(op))).toBe(true);
});

it("restores the exact listed task trigger after refresh removes and pagination remounts that identity",async()=>{
  bridge.call.mockImplementation(async(op:string,p:{cursor?:string;task_id?:string}={})=>{
    if(op==="machine_tasks_list")return p.cursor?{items:[row("answer_b")],next_cursor:null}:{items:[row()],next_cursor:"answer_a"};
    if(op==="machine_task_get"&&p.task_id==="answer_b")return row("answer_b");
    throw new Error("unexpected operation");
  });
  render(<CanonicalMachineReceiptsSpace/>);
  fireEvent.click(await screen.findByRole("button",{name:"查看更多任务记录"}));
  const old=await screen.findByRole("button",{name:"AI 回答 2 · 未测评"});
  fireEvent.click(old);expect(await screen.findByLabelText("历史机器回答")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"刷新任务记录"}));
  const more=await screen.findByRole("button",{name:"查看更多任务记录"});
  expect(old.isConnected).toBe(false);
  expect(screen.getByLabelText("历史机器回答")).toBeVisible();
  fireEvent.click(more);
  const replacement=await screen.findByRole("button",{name:"AI 回答 2 · 未测评"});
  expect(replacement).not.toBe(old);
  fireEvent.click(screen.getByRole("button",{name:"关闭任务详情"}));
  expect(replacement).toHaveFocus();
  expect(screen.queryByLabelText("历史机器回答")).toBeNull();
  fireEvent.click(replacement);expect(await screen.findByLabelText("历史机器回答")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"刷新任务记录"}));
  await screen.findByRole("button",{name:"查看更多任务记录"});
  expect(replacement.isConnected).toBe(false);
  fireEvent.click(screen.getByRole("button",{name:"关闭任务详情"}));
  expect(screen.getByRole("button",{name:"刷新任务记录"})).toHaveFocus();
  expect(bridge.call.mock.calls.every(([op])=>["machine_tasks_list","machine_task_get","sources_list"].includes(op))).toBe(true);
});

it("SIMULATED: an embedded receipt surface keeps one page title and every real read/retry control", async () => {
  const saved=row("exact_task");
  bridge.call.mockImplementation(async(op:string)=>op==="machine_tasks_list"?{items:[saved],next_cursor:null}:saved);
  render(<CanonicalControlledAiSpace pageId="22" />);
  expect(screen.getAllByRole("heading",{name:/^调用与处理历史$/})).toHaveLength(1);
  expect(screen.queryByRole("heading",{name:/^任务与记录$/})).toBeNull();
  const region=screen.getByRole("region",{name:"资料处理与 AI 任务记录"});
  expect(within(region).queryByRole("group",{name:"任务内容类型"})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"任务与记录"}));
  const tabs=within(screen.getByRole("navigation",{name:"AI 工作流"})).getByRole("group",{name:"任务内容类型"});
  expect(within(tabs).getByRole("button",{name:"AI 任务记录"})).toHaveAttribute("aria-pressed","true");
  expect(within(tabs).getByRole("button",{name:"资料处理任务"})).toBeVisible();
  expect(within(region).getByRole("button",{name:"刷新任务记录"})).toBeVisible();
  const selected=await within(region).findByRole("button",{name:"AI 回答 1 · 未测评"});
  selected.focus(); fireEvent.click(selected);
  expect(await within(region).findByText("SYNTHETIC answer")).toBeVisible();
  expect(bridge.call).toHaveBeenCalledWith("machine_task_get",{task_id:"exact_task"});
  fireEvent.click(within(region).getByRole("button",{name:"关闭任务详情"}));
  expect(selected).toHaveFocus();
  expect(bridge.call.mock.calls.filter(([op])=>op==="machine_task_get")).toHaveLength(1);
  expect(bridge.call.mock.calls.every(([op])=>!["machine_answer","machine_correction","machine_retest"].includes(op))).toBe(true);
});

it("filters only already loaded previews, keeps numbering and never reads an answer for a search",async()=>{
  const rows=[row(),{...row("answer_b"),model_version:"alternate",outcome:"failed"}];
  bridge.call.mockImplementation(async(op:string)=>op==="machine_tasks_list"?{items:rows,next_cursor:null}:{sources:[]});
  render(<CanonicalMachineReceiptsSpace/>);
  const input=await screen.findByRole("searchbox",{name:"筛选已加载记录"});
  const calls=bridge.call.mock.calls.length;
  fireEvent.change(input,{target:{value:"alternate"}});
  expect(screen.getByText("匹配 1 条已加载记录。")).toBeVisible();
  expect(screen.getByRole("button",{name:/ 2 · /})).toBeVisible();
  fireEvent.change(screen.getByRole("combobox",{name:"运行结果"}),{target:{value:"unmeasured"}});
  expect(screen.getByText("已加载的记录中没有匹配项。")).toBeVisible();
  fireEvent.change(input,{target:{value:"SYNTHETIC answer"}});
  expect(screen.getByText("已加载的记录中没有匹配项。")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"清除筛选"}));
  expect(screen.getByRole("button",{name:/ 1 · /})).toBeVisible();
  expect(bridge.call.mock.calls).toHaveLength(calls);
});

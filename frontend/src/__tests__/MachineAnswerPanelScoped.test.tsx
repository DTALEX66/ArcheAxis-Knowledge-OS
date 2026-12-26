import { within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, webcrypto } from "node:crypto";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MachineAnswerPanel } from "../components/MachineAnswerPanel";
import * as modelBinding from "../runtime/modelBinding";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";
import type { CoreWorkingStateSession, PendingMachine } from "../presentation/coreWorkingState";
import { ApiError } from "../api/client";
import type { ContextConsumptionDto } from "../api/generated/core-contract";
import { machineAdmissionRequestSha } from "../api/machineAdmission";
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock("../api/core",()=>({coreCommand:(op:string,...args:unknown[])=>op==="model_configuration_get"?Promise.resolve({schema:"archeaxis.model-configuration/v1",revision:0,workspace_id:"a".repeat(32),restore_epoch:"initial",profiles:{},bindings:[]}):bridge.call(op,...args)}));
type J=Record<string,unknown>;
const grant:ContextConsumptionDto={document_id:"grant",version:2,content_sha256:"a".repeat(64),purpose:"固定原用途"};
const changed:ContextConsumptionDto={...grant,version:3,purpose:"不同用途"};
it("freezes unscoped launch-default answers across lost acknowledgments",async()=>{
  const requests:J[]=[];bridge.call.mockImplementation(async(op:string,p:J={})=>{
    if(op!=="machine_answer")throw new Error("unexpected "+op);
    requests.push(structuredClone(p.body as J));throw new ApiError(502,"SIMULATED lost acknowledgment");
  });
  render(<MachineAnswerPanel knowledgeId="k1"/>);const user=userEvent.setup();
  await user.type(screen.getByLabelText("实际问题"),"默认模型问题");await user.click(screen.getByRole("button",{name:"执行本地机器回答"}));
  await screen.findByText(/回答结果待核对/);
  await user.click(screen.getByRole("button",{name:"重试同一回答请求"}));
  expect(screen.getByRole("button",{name:"重试同一回答请求"})).toBeDisabled();
  expect(requests).toHaveLength(1);
  expect(requests[0].client_request_id).toMatch(/^machine_/);
  expect(requests[0]).not.toHaveProperty("model");expect(requests[0]).not.toHaveProperty("context_grant");
});
it.each([400,403,404,422])("retains frozen answer and blocks unknown retry before subsequent %s can be sent",async status=>{
  const requests:J[]=[];
  bridge.call.mockImplementation(async(op:string,p:J={})=>{
    if(op!=="machine_answer")throw new Error("unexpected "+op);
    requests.push(structuredClone(p.body as J));
    throw new ApiError(requests.length===1?502:status,"SIMULATED response loss or refusal");
  });
  const ui=render(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={grant}/>);const user=userEvent.setup();
  await user.type(screen.getByLabelText("实际问题"),"固定问题");await user.click(screen.getByRole("button",{name:"执行本地机器回答"}));
  await screen.findByText(/回答结果待核对/);
  ui.rerender(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={changed}/>);
  await user.click(screen.getByRole("button",{name:"重试同一回答请求"}));
  expect(requests).toHaveLength(1);expect(requests[0].context_grant).toEqual(grant);
  expect(screen.getByRole("button",{name:"重试同一回答请求"})).toBeDisabled();
  expect(screen.getByLabelText("实际问题")).toHaveValue("固定问题");
});
function answer(request:J){return {schema:"archeaxis.machine-answer/v1",answer_id:"answer_req_"+createHash("sha256").update(String(request.client_request_id)).digest("hex"),client_request_id:request.client_request_id,knowledge_id:request.knowledge_id,question:request.question,answer:{answer:"SIMULATED实际返回",model:"fixture-model"},authority:"candidate",request:{schema:"archeaxis.machine-answer-request/v1",knowledge_id:request.knowledge_id,question:request.question,max_tokens:request.max_tokens,timeout_s:request.timeout_s,context_grant:request.context_grant,context_sha256:"b".repeat(64)}};}
function task(doc:J,scope="runtime.answer"){return {task_id:doc.answer_id,conditions:JSON.stringify(doc),scope,knowledge_version:String(doc.knowledge_id)+"@v1",model_version:(doc.answer as J).model,outcome:"unmeasured",retest_of:scope==="runtime.retest"?doc.retest_of:null,principal:"machine",recorded_at:"SIMULATED",method_version:null,tool_version:null,failure:null};}
async function enterQuestion(){const user=userEvent.setup();await user.type(screen.getByLabelText("实际问题"),"固定问题");await user.click(screen.getByRole("button",{name:"执行本地机器回答"}));return user;}
describe("SIMULATED real scoped Panel lostACK contracts",()=>{
 it("keeps connection checks in system diagnostics and shows the local use boundary",()=>{
  render(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={grant}/>);
  expect(bridge.call).not.toHaveBeenCalled();
  expect(screen.queryByRole("button",{name:"读取模型配置状态"})).toBeNull();
  expect(screen.getByRole("button",{name:"探测本地模型清单"})).toBeEnabled();
  expect(screen.getByText(/仅向本机服务.*用量和费用未知/)).toBeVisible();
 });
 beforeEach(()=>{bridge.call.mockReset();vi.stubGlobal("crypto",webcrypto);});afterEach(()=>vi.unstubAllGlobals());
 it("keeps frozen answer after precise restore refusal, reports current invocation only and never substitutes a new grant",async()=>{
  const calls:J[]=[];
  bridge.call.mockImplementation(async(op:string,p:J={})=>{
   expect(op).toBe("machine_answer");const b=p.body as J;calls.push(structuredClone(b));
   throw new ApiError(403,"restored","unauthorized",undefined,undefined,{schema:"archeaxis.context-admission-refusal/v1",reason_code:"RESTORED_GRANT_FENCED",execution_state:"NOT_EXECUTED",execution_scope:"CURRENT_INVOCATION",prior_request_execution:"UNVERIFIED",answer_published:false,
    operation:"answer",knowledge_id:String(b.knowledge_id),client_request_id:String(b.client_request_id),retest_of:null,request_sha256:await machineAdmissionRequestSha("answer",b),grant:{document_id:grant.document_id,version:grant.version,content_sha256:grant.content_sha256}});
  });
  const ui=render(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={grant}/>);const user=await enterQuestion();
  expect(await screen.findByLabelText("恢复授权拒绝")).toHaveTextContent("历史执行尚未核实");
  const proof=JSON.parse(screen.getByLabelText("恢复授权拒绝").getAttribute("data-context-admission-refusal")!);
  expect(proof.execution_scope).toBe("CURRENT_INVOCATION");expect(JSON.stringify(proof)).not.toMatch(/固定问题|固定原用途/);
  ui.rerender(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={changed}/>);
  expect(calls).toHaveLength(1);expect(screen.queryByRole("button",{name:"执行本地机器回答"})).not.toBeInTheDocument();
  await user.click(screen.getByRole("button",{name:"重试同一回答请求"}));
  expect(screen.getByRole("button",{name:"重试同一回答请求"})).toBeDisabled();expect(calls).toHaveLength(1);
 });
 it("keeps UNKNOWN protection when a nominal typed receipt is bound to another frozen request",async()=>{
  bridge.call.mockRejectedValue(new ApiError(403,"wrong proof","unauthorized",undefined,undefined,{schema:"archeaxis.context-admission-refusal/v1",reason_code:"RESTORED_GRANT_FENCED",execution_state:"NOT_EXECUTED",execution_scope:"CURRENT_INVOCATION",prior_request_execution:"UNVERIFIED",answer_published:false,
   operation:"answer",knowledge_id:"other",client_request_id:"other",retest_of:null,request_sha256:"a".repeat(64),grant:{document_id:grant.document_id,version:grant.version,content_sha256:grant.content_sha256}}));
  render(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={grant}/>);await enterQuestion();
  await screen.findByText(/授权拒绝身份未确认，请核对历史/);
  expect(screen.queryByLabelText("恢复授权拒绝")).not.toBeInTheDocument();expect(screen.getByRole("button",{name:"重试同一回答请求"})).toBeDisabled();
  expect(bridge.call).toHaveBeenCalledTimes(1);
 });
 it("does not publish a late restored-grant receipt after switching knowledge",async()=>{
  let reject!:(error:unknown)=>void;let pending!:J;
  bridge.call.mockImplementation(async(_op:string,p:J)=>{pending=p.body as J;return new Promise((_resolve,fail)=>{reject=fail;});});
  const ui=render(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={grant}/>);await enterQuestion();
  ui.rerender(<MachineAnswerPanel knowledgeId="k2" scoped contextGrant={changed}/>);
  reject(new ApiError(403,"late","unauthorized",undefined,undefined,{schema:"archeaxis.context-admission-refusal/v1",reason_code:"RESTORED_GRANT_FENCED",execution_state:"NOT_EXECUTED",execution_scope:"CURRENT_INVOCATION",prior_request_execution:"UNVERIFIED",answer_published:false,
   operation:"answer",knowledge_id:"k1",client_request_id:String(pending.client_request_id),retest_of:null,request_sha256:await machineAdmissionRequestSha("answer",pending),grant:{document_id:grant.document_id,version:grant.version,content_sha256:grant.content_sha256}}));
  await waitFor(()=>expect(screen.getByRole("button",{name:"执行本地机器回答"})).toBeDisabled());
  expect(screen.queryByLabelText("恢复授权拒绝")).not.toBeInTheDocument();expect(screen.queryByRole("button",{name:"重试同一回答请求"})).not.toBeInTheDocument();
 });
 it.each(["RECORDED","FAILED"] as const)("executed withheld %s disables retry until a new explicit decision",async(audit_status)=>{
  bridge.call.mockRejectedValue(new ApiError(audit_status==="RECORDED"?403:500,"executed", "unavailable",{execution_state:"EXECUTED_BUT_WITHHELD",answer_published:false,audit_status,audit_task_id:audit_status==="RECORDED"?`withheld_${"a".repeat(64)}`:null}));
  render(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={grant}/>);await enterQuestion();await screen.findByRole("button",{name:"结束已执行但未发布的请求，保留草稿"});
  expect(screen.getByRole("button",{name:"执行本地机器回答"})).toBeDisabled();expect(screen.getByLabelText("实际问题")).toHaveValue("固定问题");expect(bridge.call).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button",{name:"重试同一回答请求"})).not.toBeInTheDocument();expect(screen.queryByLabelText("真实机器回答")).not.toBeInTheDocument();
 });
 it("keeps exact request identity and original context across an unknown acknowledgment",async()=>{
  const calls:J[]=[];let saved:J|null=null;
  bridge.call.mockImplementation(async(op:string,p:J={})=>{
   if(op==="machine_answer"){calls.push(structuredClone(p.body as J));saved=answer(p.body as J);if(calls.length===1)throw new ApiError(502,"lost ACK");return saved;}
   if(op==="machine_task_get")return task(saved!);throw new Error("unexpected "+op);
  });
  const ui=render(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={grant}/>);const user=await enterQuestion();await screen.findByText(/回答结果待核对，请读取历史/);
  ui.rerender(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={changed}/>);
  await user.clear(screen.getByLabelText("实际问题"));await user.type(screen.getByLabelText("实际问题"),"后续不同草稿");await user.click(screen.getByRole("button",{name:"重试同一回答请求"}));
  expect(screen.queryByLabelText("真实机器回答")).not.toBeInTheDocument();expect(calls).toHaveLength(1);expect((calls[0].context_grant as J).purpose).toBe("固定原用途");
  expect(screen.getByRole("button",{name:"重试同一回答请求"})).toBeDisabled();
  expect(screen.getByLabelText("实际问题")).toHaveValue("后续不同草稿");
 });
 it.each(["same", "different", "missing"])("plain answer context digest readback: %s", async mode => {
  let result: ReturnType<typeof answer>;
  bridge.call.mockImplementation(async (op:string, p:J) => {
   if (op === "machine_answer") { result = answer(p.body as J); return result; }
   if (op !== "machine_task_get") throw new Error(op);
   const digest = mode === "same" ? result.request.context_sha256 : mode === "different" ? "c".repeat(64) : undefined;
   return task({...result, request:{...result.request, context_sha256:digest}});
  });
  const onTask = vi.fn();
  render(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={grant} onTask={onTask}/>);
  await enterQuestion();
  if (mode === "same") {
   expect(await screen.findByLabelText("真实机器回答")).toHaveTextContent("SIMULATED实际返回");
   expect(onTask).toHaveBeenCalledTimes(1);
  } else {
   await screen.findByText(/回答结果待核对/);
   expect(screen.queryByLabelText("真实机器回答")).not.toBeInTheDocument();
   expect(screen.getByLabelText("实际问题")).toHaveValue("固定问题");
   expect(screen.getByRole("button",{name:"重试同一回答请求"})).toBeDisabled();
   expect(onTask).not.toHaveBeenCalled();
  }
  expect(bridge.call.mock.calls.map(([op]) => op)).toEqual(["machine_answer", "machine_task_get"]);
 });
 it.each(["same", "different", "missing", "malformed", "changedGrant", "lateGrant"])("plain retest context digest readback: %s", async mode => {
  const original = {schema:"archeaxis.machine-answer/v1", answer_id:"old", knowledge_id:"k1",
   question:"旧问题", answer:{answer:"旧回答", model:"fixture-model"}, authority:"candidate"};
  const evaluation = {...original, correction:{answer_id:"old", failed_task_id:"evaluation_old",
   correction_candidate_id:"correction1", corrects_knowledge_id:"k1", question:"旧问题", machine_answer:"旧回答",
   corrected_answer:"修正", error_note:"依据", reviewer:"human"}};
  const failed = {...task(evaluation), task_id:"evaluation_old", scope:"runtime.evaluation.failed", outcome:"failed"};
  let completeRetest!:()=>void;
  let result:J;
  bridge.call.mockImplementation(async (op:string, p:J={}) => {
   if (op === "machine_tasks_list") return {items:[failed], next_cursor:null};
   if (op === "knowledge_get") return {knowledge_id:"correction1", body:"修正", version:"review-v2", status:"accepted"};
   if (op === "machine_task_get") {
    if (p.task_id === "old") return task(original);
    if (p.task_id === "evaluation_old") return failed;
    const saved = structuredClone(result);
    if (mode === "lateGrant") await new Promise<void>(resolve=>{completeRetest=resolve;});
    if (mode === "different") (saved.execution_request as J).context_sha256 = "d".repeat(64);
    return task(saved, "runtime.retest");
   }
   if (op !== "machine_retest") throw new Error(op);
   const {timeout_s, ...request} = p.body as J;
   const digest = mode === "missing" ? undefined : mode === "malformed" ? "bad" : "c".repeat(64);
   result = {schema:"archeaxis.machine-retest/v1", retest_task_id:"retest1", answer_id:"retest1",
    retest_of:request.retest_of, knowledge_id:request.knowledge_id, question:request.question,
    answer:{answer:"复测回答", model:"fixture-model"}, authority:"candidate", prior:{conditions:evaluation}, request,
    execution_request:{schema:"archeaxis.machine-retest-execution/v1", request, timeout_s, context_sha256:digest}};
   return result;
  });
  const onTask = vi.fn();
  const ui=render(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={grant} retestContextGrant={grant} onTask={onTask}/>);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button",{name:"查看回答与复测历史"}));
  await user.click(await savedTaskButton("evaluation_old", "查看人工核对记录"));
  if(mode==="changedGrant"){
   let release!:()=>void;
   const binding=vi.spyOn(modelBinding,"resolveProductModel").mockImplementationOnce(()=>new Promise(resolve=>{release=()=>resolve(null);}));
   try {
    await user.click(await screen.findByRole("button",{name:"以已接受纠正知识运行独立复测"}));
    expect(binding).toHaveBeenCalledWith("retest","fast");
    ui.rerender(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={grant} retestContextGrant={changed} onTask={onTask}/>);
    release();
    await waitFor(()=>expect(screen.getByLabelText("实际问题")).toBeEnabled());
    expect(bridge.call.mock.calls.some(([op])=>op==="machine_retest")).toBe(false);
    expect(screen.getByRole("status")).toHaveTextContent("未发送复测");
   } finally {binding.mockRestore();}
   return;
  }
  await user.click(await screen.findByRole("button",{name:"以已接受纠正知识运行独立复测"}));
  if (mode === "lateGrant") {
   await waitFor(()=>expect(completeRetest).toBeTypeOf("function"));
   ui.rerender(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={grant} retestContextGrant={changed} onTask={onTask}/>);
   completeRetest();
   await screen.findByText(/授权已变化，未显示返回内容/);
   expect(screen.queryByLabelText("独立复测机器回答")).toBeNull();
   expect(screen.getByLabelText("真实机器回答")).toHaveTextContent("旧回答");
   expect(screen.getByRole("button",{name:"重试上次复测"})).toBeDisabled();
   expect(onTask).not.toHaveBeenCalledWith("retest1");
  } else if (mode === "same") {
   expect(await screen.findByLabelText("独立复测机器回答")).toHaveTextContent("复测回答");
   expect(onTask).toHaveBeenCalledWith("retest1");
  } else {
   await screen.findByText(/复测结果待核对/);
   expect(JSON.parse(screen.getByLabelText("知识到机器回答").dataset.retestFailure!).phase)
    .toBe(mode === "different" ? "task_readback" : "receipt_validation");
   expect(screen.queryByLabelText("独立复测机器回答")).not.toBeInTheDocument();
   expect(screen.getByLabelText("真实机器回答")).toHaveTextContent("旧回答");
   expect(screen.getByRole("button",{name:"重试上次复测"})).toBeDisabled();
   expect(onTask).not.toHaveBeenCalledWith("retest1");
  }
  expect(bridge.call.mock.calls.filter(([op]) => op === "machine_retest")).toHaveLength(1);
 });
 it("withholds publication when Core returns another deterministic request identity",async()=>{
  bridge.call.mockImplementation(async(op:string,p:J={})=>op==="machine_answer"?{...answer(p.body as J),answer_id:"wrong"}:Promise.reject(new Error("must not read false identity")));
  render(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={grant}/>);await enterQuestion();await screen.findByText(/回答结果待核对，请读取历史/);
  expect(screen.queryByLabelText("真实机器回答")).not.toBeInTheDocument();expect(bridge.call).toHaveBeenCalledTimes(1);
 });
 it.each(["configuration","journal"])("stops an answer when access changes during %s",async phase=>{
  let release!:()=>void;
  const pause=new Promise<void>(resolve=>{release=resolve;});
  const pending:Record<string,PendingMachine>={};
  const view={state:{pending_machine:pending},status:"ready",server:{restore_epoch:"initial"}};
  const stageMachine=vi.fn(async(entry:PendingMachine)=>{pending[entry.journal_id]=entry;await pause;});
  const session={subscribe:()=>()=>{},getSnapshot:()=>view,stageMachine,clearMachine:vi.fn()} as unknown as CoreWorkingStateSession;
  const binding=vi.spyOn(modelBinding,"resolveProductModel").mockImplementationOnce(async()=>{if(phase==="configuration")await pause;return null;});
  const panel=(hold:boolean)=><CoreWorkingStateProvider session={session}>
   <MachineAnswerPanel knowledgeId="k1" scoped answerHold={hold} contextGrant={hold?undefined:grant}/>
  </CoreWorkingStateProvider>;
  try {
   const ui=render(panel(false));await enterQuestion();
   expect(binding).toHaveBeenCalledWith("answer","fast");
   if(phase==="journal")expect(stageMachine).toHaveBeenCalledTimes(1);
   ui.rerender(panel(true));ui.rerender(panel(false));release();
   await waitFor(()=>expect(screen.getByLabelText("实际问题")).toBeEnabled());
   expect(bridge.call.mock.calls.some(([op])=>op==="machine_answer")).toBe(false);
   expect(screen.getByLabelText("实际问题")).toHaveValue("固定问题");
   expect(screen.getByRole("status")).toHaveTextContent("未发送问题");
   expect(Object.keys(pending)).toHaveLength(phase==="journal"?1:0);
   expect(session.clearMachine).not.toHaveBeenCalled();
  } finally {binding.mockRestore();release();}
 });
 it.each(["readback","clear"])("withholds a late answer if permission vanishes then returns during %s",async phase=>{
  let release!:()=>void,result:J;
  const pause=()=>new Promise<void>(resolve=>{release=resolve;});
  const pending:Record<string,PendingMachine>={};
  const view={state:{pending_machine:pending},status:"ready",server:{restore_epoch:"initial"}};
  const stageMachine=vi.fn(async(entry:PendingMachine)=>{pending[entry.journal_id]=entry;});
  const clearMachine=vi.fn(async(entry:PendingMachine)=>{
   if(phase==="clear")await pause();
   delete pending[entry.journal_id];
  });
  const session={subscribe:()=>()=>{},getSnapshot:()=>view,stageMachine,clearMachine} as unknown as CoreWorkingStateSession;
  const onTask=vi.fn();
  const panel=(hold:boolean)=><CoreWorkingStateProvider session={session}>
   <MachineAnswerPanel knowledgeId="k1" scoped answerHold={hold} contextGrant={hold?undefined:grant} onTask={onTask}/>
  </CoreWorkingStateProvider>;
  bridge.call.mockImplementation(async(op:string,p:J={})=>{
   if(op==="machine_answer")return result=answer(p.body as J);
   if(op!=="machine_task_get")throw new Error(op);
   if(phase==="readback")await pause();
   return task(result);
  });
  const ui=render(panel(false));await enterQuestion();
  await waitFor(()=>expect(release).toBeTypeOf("function"));
  ui.rerender(panel(true));ui.rerender(panel(false));release();
  await screen.findByText(/授权已变化，未显示返回内容/);
  expect(screen.queryByLabelText("真实机器回答")).toBeNull();
  expect(screen.getByLabelText("实际问题")).toHaveValue("固定问题");
  expect(screen.getByRole("button",{name:"查看回答与复测历史"})).toBeEnabled();
  expect(onTask).not.toHaveBeenCalled();
  expect(clearMachine).toHaveBeenCalledTimes(phase==="clear"?1:0);
  expect(Object.keys(pending)).toHaveLength(phase==="clear"?0:1);
  expect(bridge.call.mock.calls.filter(([op])=>op==="machine_answer")).toHaveLength(1);
 });
 it("does not call inference after current answer permission disappears",async()=>{
  const ui=render(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={grant}/>);const user=userEvent.setup();await user.type(screen.getByLabelText("实际问题"),"问题");
  ui.rerender(<MachineAnswerPanel knowledgeId="k1" scoped/>);expect(screen.getByRole("button",{name:"执行本地机器回答"})).toBeDisabled();expect(screen.getByRole("button",{name:"查看回答与复测历史"})).toBeEnabled();expect(bridge.call).not.toHaveBeenCalled();
 });
 it("executed-but-unconfirmed response remains UNKNOWN, never NOT_RUN or automatic retry",async()=>{
  bridge.call.mockRejectedValue(new ApiError(502,"executed response withheld, confirmation unavailable"));render(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={grant}/>);await enterQuestion();await screen.findByText(/回答结果待核对，请读取历史/);
  expect(bridge.call).toHaveBeenCalledTimes(1);expect(screen.queryByText(/NOT_RUN|未执行模型/)).not.toBeInTheDocument();expect(screen.queryByLabelText("真实机器回答")).not.toBeInTheDocument();
 });
 it("history restoration cannot replace an unfinished question",async()=>{
  const saved={schema:"archeaxis.machine-answer/v1",answer_id:"old",knowledge_id:"k1",question:"旧问题",answer:{answer:"旧回答",model:"fixture-model"},authority:"candidate"};const row=task(saved);
  bridge.call.mockImplementation(async(op:string)=>op==="machine_tasks_list"?{items:[row],next_cursor:null}:op==="machine_task_get"?row:Promise.reject(new Error("unexpected write")));
  render(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={grant}/>);const user=userEvent.setup();await user.click(screen.getByRole("button",{name:"查看回答与复测历史"}));await screen.findAllByRole("button",{name:"查看原回答"});expect(document.querySelector('li[data-task-id="old"] button')).not.toBeNull();
  await user.type(screen.getByLabelText("实际问题"),"未提交新问题");await user.click(document.querySelector<HTMLButtonElement>('li[data-task-id="old"] button')!);
  expect(screen.getByLabelText("实际问题")).toHaveValue("未提交新问题");expect(screen.queryByLabelText("真实机器回答")).not.toBeInTheDocument();
 });
 it.each(["lostACK","restored","forbidden"])("%s retest freezes the original purpose even when props change",async(mode)=>{
  const original={schema:"archeaxis.machine-answer/v1",answer_id:"old",knowledge_id:"k1",question:"旧问题",answer:{answer:"旧回答",model:"fixture-model"},authority:"candidate"};
  const correction={schema:"archeaxis.machine-correction/v1",answer_id:"old",failed_task_id:"evaluation_old",correction_candidate_id:"correction1",corrects_knowledge_id:"k1",question:"旧问题",machine_answer:"旧回答",corrected_answer:"修正",error_note:"实际依据",reviewer:"human",status:"candidate",authority:"candidate"};
  const evaluation={...original,correction};const failed={...task(evaluation),task_id:"evaluation_old",conditions:JSON.stringify(evaluation),scope:"runtime.evaluation.failed",outcome:"failed",failure:"实际依据"};
  const requests:J[]=[];let retest:J|null=null;
  bridge.call.mockImplementation(async(op:string,p:J={})=>{
   if(op==="machine_tasks_list")return {items:retest?[failed,task(retest,"runtime.retest")]:[failed],next_cursor:null};
   if(op==="knowledge_get")return {knowledge_id:"correction1",body:"修正",version:"hash-v2",status:"accepted"};
   if(op==="machine_retest"){const b=p.body as J;requests.push(structuredClone(b));retest={schema:"archeaxis.machine-retest/v1",retest_task_id:"retest1",answer_id:"retest1",retest_of:b.retest_of,knowledge_id:b.knowledge_id,question:b.question,answer:{answer:"复测回答",model:"fixture-model"},authority:"candidate",prior:{conditions:evaluation},execution_request:{timeout_s:b.timeout_s},request:{retest_of:b.retest_of,knowledge_id:b.knowledge_id,question:b.question,max_tokens:b.max_tokens,model:b.model,context_grant:b.context_grant}};if(requests.length===1){
    if(mode==="lostACK")throw new ApiError(502,"lostACK");
    if(mode==="forbidden")throw new ApiError(403,"current refusal","unauthorized");
    throw new ApiError(403,"restored","unauthorized",undefined,undefined,{schema:"archeaxis.context-admission-refusal/v1",reason_code:"RESTORED_GRANT_FENCED",execution_state:"NOT_EXECUTED",execution_scope:"CURRENT_INVOCATION",prior_request_execution:"UNVERIFIED",answer_published:false,
     operation:"retest",knowledge_id:String(b.knowledge_id),client_request_id:null,retest_of:String(b.retest_of),request_sha256:await machineAdmissionRequestSha("retest",b),grant:{document_id:grant.document_id,version:grant.version,content_sha256:grant.content_sha256}});
   }return retest;}
   if(op==="machine_task_get")return p.task_id==="old"?task(original):p.task_id==="evaluation_old"?failed:task(retest!,"runtime.retest");
   throw new Error("unexpected "+op);
  });
  const onTask=vi.fn();const ui=render(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={grant} retestContextGrant={grant} onTask={onTask}/>);const user=userEvent.setup();await user.click(screen.getByRole("button",{name:"查看回答与复测历史"}));await screen.findAllByRole("button",{name:"查看人工核对记录"});await user.click(document.querySelector<HTMLButtonElement>('li[data-task-id="evaluation_old"] button')!);
  await user.click(await screen.findByRole("button",{name:"以已接受纠正知识运行独立复测"}));await screen.findByText(mode==="lostACK"?/复测结果待核对/:/本次复测请求被拒绝/);
  expect(JSON.parse(screen.getByLabelText("知识到机器回答").dataset.retestFailure!)).toEqual({phase:"invoke",status:mode==="lostACK"?502:403,code:mode==="lostACK"?"unavailable":"unauthorized"});
  ui.rerender(<MachineAnswerPanel knowledgeId="k1" scoped contextGrant={grant} retestContextGrant={changed} onTask={onTask}/>);await user.click(screen.getByRole("button",{name:"重试上次复测"}));
  expect(screen.getByRole("button",{name:"重试上次复测"})).toBeDisabled();expect(requests).toHaveLength(1);
  if(mode==="lostACK")await user.type(screen.getByLabelText("实际问题")," · 新草稿");
  await user.click(screen.getByRole("button",{name:"查看回答与复测历史"}));
  await user.click(await savedTaskButton("retest1", "查看独立复测"));
  await waitFor(()=>expect(onTask).toHaveBeenLastCalledWith("retest1"));
  if(mode==="lostACK")expect(screen.getByLabelText("实际问题")).toHaveValue("旧问题 · 新草稿");
 });
});

async function savedTaskButton(taskId: string, expectedAction: string) {
  return waitFor(() => {
    const rows = [...document.querySelectorAll('[aria-label="已保存的回答与复测"] li[data-task-id]')]
      .filter(row => row.getAttribute("data-task-id") === taskId);
    expect(rows).toHaveLength(1);
    return within(rows[0] as HTMLElement).getByRole("button", { name: expectedAction });
  });
}

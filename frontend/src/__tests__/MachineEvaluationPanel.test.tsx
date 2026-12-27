import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { webcrypto } from "node:crypto";
import { MachineEvaluationPanel } from "../components/MachineEvaluationPanel";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { ApiError } from "../api/client";
import { DiagnosticConsole } from "../components/DiagnosticConsole";
import { resetDiagnostics } from "../presentation/diagnostics";
const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const hash="a".repeat(64),answerHash="b".repeat(64),receiptHash="c".repeat(64);
const rubric={schema:"archeaxis.machine-rubric/v1",request_id:"rubric-source",title:"既有量规",purpose:"逐项核对",criteria:[{criterion_id:"criterion1",label:"依据一致",expectation:"原答案应符合引用依据"}],sources:[]};
const snapshot={task_id:"task1",knowledge_id:"k1",question:"原问题",original_answer:"实际持久化原答案",model_version:"local-model",original_answer_sha256:answerHash,task_receipt_sha256:receiptHash,receipt:{task_id:"task1",scope:"runtime.answer"},evaluation_authority:"human_observation_only",grants_machine_qualification:false,grants_human_mastery:false,grants_professional_truth:false};
async function doc(body:Record<string,unknown>,key="archeaxis_machine_rubric",title=String(body.title??"人工机器评测")) {
 return {document_id:await documentRequestIdentity(String(body.request_id)),version:1,title,content_sha256:hash,source_id:null,source_revision:null,editor_json:{type:"doc",attrs:{[key]:body},content:[]},blocks:[],text_projection:""};
}
async function setupEvaluation() {
 const user=userEvent.setup();await user.click(screen.getByText("按编号选择历史回答"));await user.type(screen.getByLabelText("回答记录编号"),"task1");await user.click(screen.getByRole("button",{name:"读取所选回答"}));
 await screen.findByText("实际持久化原答案");await user.click(screen.getByRole("button",{name:"浏览评测准则"}));await user.click(await screen.findByRole("button",{name:"选择评测准则 既有量规"}));
 await screen.findByLabelText("人工依据 1");await user.type(screen.getByLabelText("评测者署名"),"使用者甲");await user.type(screen.getByLabelText("整体评测依据"),"已对照原答案及固定准则");await user.type(screen.getByLabelText("人工依据 1"),"此项需要继续核实");return user;
}
async function defaultBridge() {
 const source=await doc(rubric);const persisted=new Map<string,Awaited<ReturnType<typeof doc>>>();
 bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>={})=>{
  if(op==="machine_answer_snapshot")return snapshot;
  if(op==="machine_rubrics_list")return {items:[source],next_cursor:null};
  if(op==="machine_evaluations_list")return {items:[],next_cursor:null};
  if(op==="document_version") {if(payload.document_id===source.document_id)return {...source,version:payload.version};const d=persisted.get(String(payload.document_id));if(d && payload.version===d.version)return d;throw new ApiError(404,"missing","unavailable");}
  if(op==="machine_rubric_create") {const d=await doc(payload.body as Record<string,unknown>);persisted.set(d.document_id,d);return d;}
  if(op==="machine_evaluation_create") {const body=payload.body as Record<string,unknown>;const d=await doc({...body,schema:"archeaxis.machine-evaluation/v1",knowledge_id:"k1",original_answer_sha256:answerHash,task_receipt_sha256:receiptHash},"archeaxis_machine_evaluation");persisted.set(d.document_id,d);return d;}
  throw new Error(`unexpected ${op}`);
 });return {source,persisted};
}
describe("SIMULATED finite human machine evaluation UI",()=>{
 it("keeps first entry content-first, reveals only requested inputs, and preserves a collapsed rubric draft",async()=>{
  await defaultBridge();render(<MachineEvaluationPanel/>);const user=userEvent.setup();
  expect(screen.getByLabelText("准则标题")).not.toBeVisible();
  expect(screen.getByLabelText("评测者署名")).not.toBeVisible();
  expect(screen.getByRole("button",{name:"浏览评测准则"})).toBeVisible();
  expect(screen.getByRole("button",{name:"读取评测历史"})).toBeVisible();
  expect(bridge.call).not.toHaveBeenCalled();
  const disclosure=screen.getByText("新评测准则",{exact:false});
  await user.click(disclosure);await user.type(screen.getByLabelText("准则标题"),"待保存准则");
  await user.click(disclosure);expect(screen.getByLabelText("准则标题")).not.toBeVisible();
  expect(disclosure).toHaveTextContent("草稿");
  await user.click(disclosure);expect(screen.getByLabelText("准则标题")).toHaveValue("待保存准则");
  expect(bridge.call).not.toHaveBeenCalled();
 });
 it("requires an explicit saved criterion selection and retains the rubric protocol and exact chosen version",async()=>{
  const {source}=await defaultBridge();render(<MachineEvaluationPanel taskId="task1"/>);const user=userEvent.setup();
  await user.click(screen.getByRole("button",{name:"选择刚才的回答"}));await user.click(screen.getByRole("button",{name:"读取所选回答"}));await screen.findByText("实际持久化原答案");
  const submit=screen.getByRole("button",{name:"登记人工评测"});expect(submit).toBeDisabled();
  await user.click(screen.getByRole("button",{name:"浏览评测准则"}));expect(submit).toBeDisabled();
  expect(screen.getByRole("region",{name:"评测准则"})).toHaveTextContent("新评测准则");
  await user.click(screen.getByRole("button",{name:"选择评测准则 既有量规"}));await screen.findByLabelText("人工依据 1");
  expect(submit).toBeEnabled();expect(bridge.call).toHaveBeenCalledWith("document_version",{document_id:source.document_id,version:1});
  expect(bridge.call.mock.calls.filter(([operation])=>operation==="machine_rubric_create"||operation==="machine_evaluation_create")).toHaveLength(0);
 });

  it("selects the latest answer explicitly before reading and preserves its full identity in diagnostics",async()=>{
   resetDiagnostics();await defaultBridge();render(<><MachineEvaluationPanel taskId="task1"/><DiagnosticConsole/></>);const user=userEvent.setup();
   expect(screen.getByLabelText("回答记录编号")).not.toBeVisible();expect(bridge.call).not.toHaveBeenCalled();
   await user.click(screen.getByRole("button",{name:"选择刚才的回答"}));expect(bridge.call).not.toHaveBeenCalled();
   await user.click(screen.getByRole("button",{name:"读取所选回答"}));await screen.findByText("实际持久化原答案");
    expect(screen.getByRole("status")).toHaveTextContent("已读取原回答，未调用模型。");
   expect(bridge.call).toHaveBeenCalledWith("machine_answer_snapshot",{task_id:"task1"});
   expect(within(screen.getByLabelText("固定原答案")).queryByText(answerHash,{exact:false})).not.toBeInTheDocument();
   await user.click(screen.getByRole("button",{name:"查看诊断：机器答案快照"}));
   const detail=screen.getByRole("region",{name:"诊断控制台"});expect(detail).toHaveTextContent(answerHash);expect(detail).toHaveTextContent(receiptHash);expect(detail).toHaveTextContent('"task_id": "task1"');
  });
 beforeEach(()=>{cleanup();bridge.call.mockReset();vi.stubGlobal("crypto",webcrypto);});
 it("keeps selected evidence compact and allows the unchanged full original and rubric receipt to be opened during a draft",async()=>{
  await defaultBridge();render(<MachineEvaluationPanel/>);const user=await setupEvaluation();
  const evidence=screen.getByLabelText("固定原答案");
  const original=within(evidence).getByText("实际持久化原答案");
  expect(original).not.toBeVisible();
  await user.click(within(evidence).getByText("查看固定原答案 · local-model"));
  expect(original).toBeVisible();
  expect(within(evidence).getByRole("button",{name:"查看诊断：机器答案快照"})).toBeVisible();
  const rubricDisclosure=screen.getByText("已选评测准则：既有量规 · 第 1 版。");
  expect(rubricDisclosure.closest("details")).not.toHaveAttribute("open");
  await user.click(rubricDisclosure);
  expect(screen.getByRole("button",{name:"查看诊断：评测准则版本详细信息"})).toBeVisible();
  const current=screen.getByRole("group",{name:"当前评测的判断分布"});
  expect(current.querySelector('[data-outcome="unmeasured"] strong')?.textContent).toBe("1");
  const criterion=screen.getByRole("group",{name:"逐项人工判断"}).querySelector('select')!;
  await user.selectOptions(criterion,"failed");
  expect(current.querySelector('[data-outcome="failed"] strong')?.textContent).toBe("1");
  expect(current.querySelector('[data-outcome="unmeasured"] strong')?.textContent).toBe("0");
  expect(screen.getByLabelText("人工依据 1")).toHaveValue("此项需要继续核实");
  expect(bridge.call.mock.calls.filter(([op])=>op==="machine_answer"||op==="machine_evaluation_create")).toHaveLength(0);
 });
 it("binds the actual original answer and pinned rubric; never sends trusted actor from reviewer annotation",async()=>{
  const {source}=await defaultBridge();render(<MachineEvaluationPanel/>);const user=await setupEvaluation();await user.click(screen.getByRole("button",{name:"登记人工评测"}));
  await screen.findByText(/已登记并核对固定版本/);const [,payload]=bridge.call.mock.calls.find(([op])=>op==="machine_evaluation_create")!;
  expect(payload.body).toMatchObject({task_id:"task1",rubric:{document_id:source.document_id,version:1,content_sha256:hash},reviewer:"使用者甲",outcome:"unmeasured",judgments:[{criterion_id:"criterion1",outcome:"unmeasured",basis:"此项需要继续核实"}]});
  expect(payload.body).not.toHaveProperty("actor");expect(payload.body).not.toHaveProperty("original_answer");expect(bridge.call.mock.calls.some(([op])=>["machine_answer","knowledge_review","learning_review"].includes(op))).toBe(false);
 });
 it("retries the exact frozen evaluation request after lost ACK and verifies original snapshot hashes",async()=>{
  const {persisted}=await defaultBridge();const implementation=bridge.call.getMockImplementation()!;let first=true;
  bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>={})=>{const value=await implementation(op,payload);if(op==="machine_evaluation_create"&&first){first=false;throw new Error("response lost after Core saved");}return value;});
   render(<MachineEvaluationPanel/>);const user=await setupEvaluation();await user.click(screen.getByRole("button",{name:"登记人工评测"}));await screen.findByText(/保存待核对/);
   expect(screen.getByRole("alert")).toHaveTextContent("保存待核对，请检查原提交结果。");
   expect(screen.getByRole("button",{name:"重试同一次评测"})).toBeEnabled();
   expect(screen.getByRole("alert")).not.toHaveTextContent(/冻结|同 ID/);
  expect(screen.getByLabelText("整体评测依据")).toHaveValue("已对照原答案及固定准则");await user.click(screen.getByRole("button",{name:"重试同一次评测"}));await screen.findByText(/已登记并核对固定版本/);
  const attempts=bridge.call.mock.calls.filter(([op])=>op==="machine_evaluation_create");expect(attempts).toHaveLength(2);expect(attempts[0][1]).toEqual(attempts[1][1]);expect(persisted.size).toBe(1);
 });
 it("does not let a new task hint replace unsaved judgments and uses separate dirty owners",async()=>{
  await defaultBridge();const events: {owner:string;dirty:boolean}[]=[];const listener=(e:Event)=>events.push((e as CustomEvent).detail);window.addEventListener("archeaxis-draft-dirty",listener);
  const view=render(<MachineEvaluationPanel taskId="task1"/>);const user=await setupEvaluation();view.rerender(<MachineEvaluationPanel taskId="task2"/>);await user.click(screen.getByRole("button",{name:"选择刚才的回答"}));
  expect(screen.getByLabelText("回答记录编号")).toHaveValue("task1");expect(screen.getByLabelText("人工依据 1")).toHaveValue("此项需要继续核实");expect(screen.getByText(/请先保存当前评测/)).toBeInTheDocument();
  await user.click(screen.getByText("新评测准则",{exact:true}));await user.type(screen.getByLabelText("准则标题"),"未保存量规");expect(new Set(events.filter(e=>e.dirty).map(e=>e.owner)).size).toBe(2);view.unmount();expect(events.slice(-2).every(e=>e.dirty===false)).toBe(true);window.removeEventListener("archeaxis-draft-dirty",listener);
 });
 it("retains rubric request identity after lost ACK and can reconcile with GET without another POST",async()=>{
  await defaultBridge();const impl=bridge.call.getMockImplementation()!;bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{const result=await impl(op,p);if(op==="machine_rubric_create")throw new Error("ACK lost");return result;});
  render(<MachineEvaluationPanel/>);const user=userEvent.setup();await user.click(screen.getByText("新评测准则",{exact:true}));await user.type(screen.getByLabelText("准则标题"),"新量规");await user.type(screen.getByLabelText("准则用途"),"核对依据");await user.type(screen.getByLabelText("准则名称 1"),"引用");await user.type(screen.getByLabelText("准则预期 1"),"引用可核实");await user.click(screen.getByRole("button",{name:"保存评测准则"}));await screen.findByText(/保存待核对/);
  await user.click(screen.getByRole("button",{name:"检查待确认的准则保存"}));await screen.findByText(/已登记并核对固定版本/);expect(bridge.call.mock.calls.filter(([op])=>op==="machine_rubric_create")).toHaveLength(1);
 });
 it("does not report success when Core rejects machine identity or readback answer hashes differ",async()=>{
  await defaultBridge();const impl=bridge.call.getMockImplementation()!;bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{if(op==="machine_evaluation_create")throw new ApiError(403,"machine principal refused","unauthorized");return impl(op,p);});
  render(<MachineEvaluationPanel/>);const user=await setupEvaluation();await user.click(screen.getByRole("button",{name:"登记人工评测"}));await screen.findByText(/保存待核对/);expect(screen.queryByText(/已登记并核对固定版本/)).not.toBeInTheDocument();expect(screen.getByLabelText("评测者署名")).toHaveValue("使用者甲");
 });
 it("keeps an edited evaluation while reading a pinned historical evaluation document",async()=>{
  const {persisted}=await defaultBridge();const e={request_id:"historical-eval",task_id:"task1",rubric:{document_id:(await doc(rubric)).document_id,version:1,content_sha256:hash},reviewer:"历史署名",basis:"历史依据",judgments:[{criterion_id:"criterion1",outcome:"failed",basis:"历史差异"}],outcome:"failed",schema:"archeaxis.machine-evaluation/v1",knowledge_id:"k1",original_answer_sha256:answerHash,task_receipt_sha256:receiptHash};const d=await doc(e,"archeaxis_machine_evaluation");persisted.set(d.document_id,d);
  const impl=bridge.call.getMockImplementation()!;bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>op==="machine_evaluations_list"?{items:[d],next_cursor:null}:impl(op,p));
  render(<MachineEvaluationPanel/>);const user=await setupEvaluation();await user.click(screen.getByRole("button",{name:"读取评测历史"}));await user.click(await screen.findByRole("button",{name:"查看评测 人工机器评测"}));await screen.findByText("历史依据");const history=screen.getByRole("region",{name:"固定历史评测"});expect(history).toHaveTextContent("历史评阅 · 只读");expect(screen.getByRole("button",{name:"读取评测历史"}).compareDocumentPosition(history)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();const historyCounts=screen.getByRole("group",{name:"历史评测的判断分布"});expect(historyCounts.querySelector('[data-outcome="failed"] strong')?.textContent).toBe("1");expect(historyCounts.querySelector('[data-outcome="passed"] strong')?.textContent).toBe("0");expect(historyCounts.querySelector('[data-outcome="unmeasured"] strong')?.textContent).toBe("0");expect(screen.getByLabelText("人工依据 1")).toHaveValue("此项需要继续核实");expect(bridge.call).toHaveBeenCalledWith("document_version",{document_id:d.document_id,version:1});expect(bridge.call.mock.calls.map(c=>c[0])).not.toContain("document_get");
 });
 it("withholds success when the saved evaluation binds another original answer hash",async()=>{
  await defaultBridge();const impl=bridge.call.getMockImplementation()!;bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{const result=await impl(op,p);if(op==="machine_evaluation_create"){const broken=structuredClone(result);broken.editor_json.attrs.archeaxis_machine_evaluation.original_answer_sha256="d".repeat(64);return broken;}return result;});
  render(<MachineEvaluationPanel/>);const user=await setupEvaluation();await user.click(screen.getByRole("button",{name:"登记人工评测"}));await screen.findByText(/保存待核对/);expect(screen.queryByText(/已登记并核对固定版本/)).not.toBeInTheDocument();expect(screen.getByLabelText("人工依据 1")).toHaveValue("此项需要继续核实");
 });
});

it("disambiguates two unmeasured answers by excerpt and reads exactly the chosen ID without inference",async()=>{
 const rows=["回答甲","回答乙"].map((answer,i)=>({task_id:"task"+(i+1),scope:"runtime.answer",model_version:"local-model",outcome:"unmeasured",
   conditions:JSON.stringify({question:"同一个问题",answer:{answer}}),recorded_at:"2026-12-18 12:45:00"}));
 bridge.call.mockReset();
 bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{
   if(op==="machine_tasks_list")return {items:rows,next_cursor:null};
   if(op==="machine_answer_snapshot"&&p.task_id==="task2")return {...snapshot,task_id:"task2",receipt:rows[1],question:"同一个问题",original_answer:"回答乙"};
   throw new Error("unexpected call");
 });
 render(<MachineEvaluationPanel/>);
 const user=userEvent.setup();
 await user.click(screen.getByRole("button",{name:"按问题查找历史回答"}));
 await user.click(await screen.findByRole("button",{name:/同一个问题.*回答乙/}));
 expect(await screen.findByText("回答乙",{selector:"pre"})).toBeVisible();
 expect(bridge.call.mock.calls.map(c=>c[0])).toEqual(["machine_tasks_list","machine_answer_snapshot"]);
 expect(bridge.call.mock.calls[1][1]).toEqual({task_id:"task2"});
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "@testing-library/react";
import { assertCoreDto, type MachineAnswerSnapshotDto } from "../api/generated/core-contract";
import { render, screen, cleanup, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { webcrypto } from "node:crypto";
import { MachineEvaluationPanel } from "../components/MachineEvaluationPanel";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";
import { CoreWorkingStateSession, type WorkingRead, type WorkingTransport } from "../presentation/coreWorkingState";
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


async function historicalEvidenceFixtures(){
  const oldRubric={...rubric,request_id:"p14-old-rubric",title:"历史专用准则",purpose:"旧版用途原记录",criteria:[{criterion_id:"old-criterion",label:"原准则名称",expectation:"历史具体预期"}]};
  const oldDoc={...await doc(oldRubric),version:3,content_sha256:"d".repeat(64)};
  const oldAnswer:MachineAnswerSnapshotDto={...snapshot,evaluation_authority:"human_observation_only",grants_machine_qualification:false,grants_human_mastery:false,grants_professional_truth:false,task_id:"historical-answer",knowledge_id:"historical-knowledge",question:"历史固定原问题",original_answer:"历史固定原答案甲".repeat(80)+"原答案末尾",model_version:"historic-model",receipt:{task_id:"historical-answer",principal:"machine",scope:"runtime.answer",conditions:"{}",model_version:"historic-model",recorded_at:"2026-12-18 12:45:00",outcome:"unmeasured",knowledge_version:null,method_version:null,tool_version:null,failure:null,retest_of:null}};
  const metadata={schema:"archeaxis.machine-evaluation/v1",request_id:"p14-historical-eval-a",task_id:oldAnswer.task_id,knowledge_id:oldAnswer.knowledge_id,original_answer_sha256:oldAnswer.original_answer_sha256,task_receipt_sha256:oldAnswer.task_receipt_sha256,rubric:{document_id:oldDoc.document_id,version:3,content_sha256:oldDoc.content_sha256},reviewer:"历史观察者",basis:"旧评测依据",judgments:[{criterion_id:"old-criterion",outcome:"failed",basis:"原人工逐项依据"}],outcome:"failed"};
  const evaluation=await doc(metadata,"archeaxis_machine_evaluation","评测历史甲");
  const next=await doc({...metadata,request_id:"p14-historical-eval-b",basis:"另一个历史记录依据"},"archeaxis_machine_evaluation","评测历史乙");
  expect(assertCoreDto("MachineRubricDto",oldRubric)).toEqual(oldRubric);
  expect(assertCoreDto("MachineAnswerSnapshotDto",oldAnswer)).toEqual(oldAnswer);
  expect(assertCoreDto("MachineEvaluationDto",metadata)).toEqual(metadata);
  return {oldDoc,oldAnswer,evaluation,next};
}
it("shows exactly the explicitly read historical rubric labels and original answer while preserving a separate current draft",async()=>{
  await defaultBridge();const f=await historicalEvidenceFixtures(),base=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
    if(op==="machine_evaluations_list")return {items:[f.evaluation],next_cursor:null};
    if(op==="document_version"&&p.document_id===f.evaluation.document_id)return f.evaluation;
    if(op==="document_version"&&p.document_id===f.oldDoc.document_id&&p.version===3)return f.oldDoc;
    if(op==="machine_answer_snapshot"&&p.task_id===f.oldAnswer.task_id)return f.oldAnswer;
    return base(op,p);
  });
  render(<MachineEvaluationPanel/>);const user=await setupEvaluation();bridge.call.mockClear();
  await user.click(screen.getByRole("button",{name:"读取评测历史"}));await user.click(await screen.findByRole("button",{name:"查看评测 评测历史甲"}));
  const history=await screen.findByRole("region",{name:"固定历史评测"});
  expect(bridge.call.mock.calls).toEqual([["machine_evaluations_list",{}],["document_version",{document_id:f.evaluation.document_id,version:1}]]);
  expect(within(history).queryByText("原准则名称")).not.toBeInTheDocument();expect(within(history).queryByText("历史固定原问题")).not.toBeInTheDocument();
  const rubricTrigger=within(history).getByRole("button",{name:"读取历史固定准则"});await user.click(rubricTrigger);
  expect(await within(history).findByText("原准则名称")).toBeVisible();expect(within(history).getByText("固定准则预期：历史具体预期")).toBeVisible();expect(within(history).getByText("历史专用准则 · 第 3 版")).toBeVisible();
  expect(within(history).getByRole("button",{name:"收起历史固定准则"})).toBe(rubricTrigger);expect(rubricTrigger).toHaveFocus();
  const answerTrigger=within(history).getByRole("button",{name:"读取历史原回答"});await user.click(answerTrigger);
  expect(await within(history).findByText("历史固定原问题")).toBeVisible();expect(within(history).getByText(f.oldAnswer.original_answer,{selector:"pre"})).toBeVisible();
  expect(screen.getByLabelText("人工依据 1")).toHaveValue("此项需要继续核实");expect(screen.getByLabelText("评测者署名")).toHaveValue("使用者甲");
  expect(bridge.call.mock.calls.slice(2)).toEqual([["document_version",{document_id:f.oldDoc.document_id,version:3}],["machine_answer_snapshot",{task_id:f.oldAnswer.task_id}]]);
  expect(within(history).queryByRole("button",{name:/采用|授权|登记人工评测/})).not.toBeInTheDocument();
  expect(within(history).getByRole("button",{name:"收起历史原回答"})).toBe(answerTrigger);expect(answerTrigger).toHaveFocus();
  await user.click(answerTrigger);expect(within(history).queryByText("历史固定原问题")).not.toBeInTheDocument();expect(within(history).getByRole("button",{name:"读取历史原回答"})).toBe(answerTrigger);expect(answerTrigger).toHaveFocus();
  expect(bridge.call.mock.calls).toHaveLength(4);
});
it("refuses mismatched rubric and original hashes and discards a late reading after switching the historical record",async()=>{
  await defaultBridge();const f=await historicalEvidenceFixtures();let delayed=false;let finish!:(v:unknown)=>void;
  bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
    if(op==="machine_evaluations_list")return {items:[f.evaluation,f.next],next_cursor:null};
    if(op==="document_version"&&p.document_id===f.evaluation.document_id)return f.evaluation;
    if(op==="document_version"&&p.document_id===f.next.document_id)return f.next;
    if(op==="document_version"&&p.document_id===f.oldDoc.document_id&&p.version===3)return delayed?new Promise(resolve=>finish=resolve):{...f.oldDoc,content_sha256:"e".repeat(64)};
    if(op==="machine_answer_snapshot"&&p.task_id===f.oldAnswer.task_id)return {...f.oldAnswer,task_receipt_sha256:"f".repeat(64)};
    throw new Error("unexpected call");
  });
  render(<MachineEvaluationPanel/>);const user=userEvent.setup();await user.click(screen.getByRole("button",{name:"读取评测历史"}));await user.click(await screen.findByRole("button",{name:"查看评测 评测历史甲"}));
  const history=await screen.findByRole("region",{name:"固定历史评测"});await user.click(within(history).getByRole("button",{name:"读取历史固定准则"}));await within(history).findByText(/未能确认该历史准则/);
  await user.click(within(history).getByRole("button",{name:"读取历史原回答"}));await within(history).findByText(/未能确认该固定原回答/);
  expect(within(history).queryByText("原准则名称")).not.toBeInTheDocument();expect(within(history).queryByText("历史固定原问题")).not.toBeInTheDocument();expect(within(history).getByText("原人工逐项依据")).toBeVisible();
  delayed=true;await user.click(within(history).getByRole("button",{name:"重试历史固定准则"}));await within(history).findByText("正在读取历史固定准则…");
  await user.click(screen.getByRole("button",{name:"查看评测 评测历史乙"}));const other=await screen.findByRole("region",{name:"固定历史评测"});expect(await within(other).findByText("另一个历史记录依据")).toBeVisible();
  await act(async()=>finish(f.oldDoc));
  expect(within(other).queryByText("原准则名称")).not.toBeInTheDocument();expect(within(other).queryByText(/未能确认/)).not.toBeInTheDocument();expect(within(other).getByRole("button",{name:"读取历史固定准则"})).toBeVisible();
  expect(bridge.call.mock.calls.every(([op])=>["machine_evaluations_list","document_version","machine_answer_snapshot"].includes(op))).toBe(true);
});

it("reads a resource rubric separately while preserving the actual answer, judgment and unsaved rubric form",async()=>{
 bridge.call.mockReset();vi.stubGlobal("crypto",webcrypto);
 const {persisted}=await defaultBridge();
 const otherBody={...rubric,request_id:"resource-rubric-b",title:"资源固定准则 B",purpose:"同源之外的独立准则",criteria:[{criterion_id:"b",label:"固定条目 B",expectation:"必须保持旧版预期"}],sources:[{kind:"source",source_id:"src-reference-b",sha256:"d".repeat(64)}]};
 const other={...await doc(otherBody),version:3,content_sha256:"e".repeat(64)};persisted.set(other.document_id,other);
 const view=render(<MachineEvaluationPanel/>);
 const user=await setupEvaluation();
 await user.click(screen.getByText("新评测准则"));
 await user.type(screen.getByLabelText("准则标题"),"未保存的新准则");
 const landing={kind:"rubric" as const,page:"14" as const,pin:{document_id:other.document_id,version:3,content_sha256:other.content_sha256},updatedAt:null};
 const open=vi.fn(),before=bridge.call.mock.calls.length;
 view.rerender(<MachineEvaluationPanel resourceRubric={landing} onOpenReference={open}/>);
 const region=screen.getByRole("region",{name:"固定评测准则"});
 expect(await within(region).findByText("固定条目 B")).toBeVisible();
 expect(region).toHaveTextContent("第 3 版");expect(region).toHaveTextContent("日期未记录");
 expect(region).toHaveTextContent("必须保持旧版预期");
 expect(within(region).getByRole("button",{name:"使用此准则进行评测"})).toBeDisabled();
 expect(screen.getByLabelText("准则标题")).toHaveValue("未保存的新准则");
 expect(screen.getByLabelText("评测者署名")).toHaveValue("使用者甲");
 expect(screen.getByLabelText("人工依据 1")).toHaveValue("此项需要继续核实");
 expect(screen.getByText("实际持久化原答案")).toBeInTheDocument();
 expect(screen.getByText("已选评测准则：既有量规 · 第 1 版。")).toBeInTheDocument();
 expect(bridge.call.mock.calls.slice(before)).toEqual([["document_version",{document_id:other.document_id,version:3}]]);
 await user.click(within(region).getByRole("button",{name:"查看固定原件 1"}));
 expect(open).toHaveBeenCalledWith(otherBody.sources[0]);
 expect(bridge.call.mock.calls.some(([op])=>/^(machine_rubric_create|machine_evaluation_create|machine_answer|machine_retest)$/.test(op))).toBe(false);
});
it("does not show stale or mismatched resource rubric bytes and allows only an explicit clean selection",async()=>{
 bridge.call.mockReset();vi.stubGlobal("crypto",webcrypto);
 const {persisted}=await defaultBridge();
 const aBody={...rubric,request_id:"resource-rubric-late-a",title:"迟回准则 A",criteria:[{criterion_id:"a",label:"迟回条目 A",expectation:"迟回预期"}]};
 const bBody={...rubric,request_id:"resource-rubric-clean-b",title:"固定准则 B",criteria:[{criterion_id:"b",label:"固定条目 B",expectation:"读取成功"}]};
 const a=await doc(aBody),b={...await doc(bBody),version:2,content_sha256:"e".repeat(64)};
 persisted.set(a.document_id,a);persisted.set(b.document_id,b);
 const landing=(d:typeof a)=>({kind:"rubric" as const,page:"14" as const,pin:{document_id:d.document_id,version:d.version,content_sha256:d.content_sha256},updatedAt:"2026-12-28T00:00:00Z"});
 const original=bridge.call.getMockImplementation()!;
 let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});
 let mismatch=true;
 bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
   if(op==="document_version"&&p.document_id===a.document_id){await gate;return a;}
   if(op==="document_version"&&p.document_id===b.document_id)return mismatch?{...b,content_sha256:"f".repeat(64)}:b;
   return original(op,p);
 });
 const view=render(<MachineEvaluationPanel resourceRubric={landing(a)}/>);
 const target=landing(b);
 view.rerender(<MachineEvaluationPanel resourceRubric={target}/>);
 const region=screen.getByRole("region",{name:"固定评测准则"});
 expect(await within(region).findByRole("alert")).toHaveTextContent("未替换为其他版本");
 expect(within(region).queryByText("固定条目 B")).not.toBeInTheDocument();
 await act(async()=>{release();await gate;});
 expect(within(region).queryByText("迟回条目 A")).not.toBeInTheDocument();
 mismatch=false;
 const user=userEvent.setup();await user.click(within(region).getByRole("button",{name:"重试固定准则"}));
 expect(await within(region).findByText("固定条目 B")).toBeVisible();
 expect(region).toHaveTextContent("2026-12-28");
 expect(screen.queryByText(/已选评测准则：固定准则 B/)).not.toBeInTheDocument();
 await user.click(within(region).getByRole("button",{name:"使用此准则进行评测"}));
 expect(screen.getByText("已选评测准则：固定准则 B · 第 2 版。")).toBeInTheDocument();
 expect(screen.getByRole("button",{name:"登记人工评测"})).toBeDisabled();
 expect(bridge.call.mock.calls.every(([op])=>op==="document_version")).toBe(true);
});

function rubricWorkspace(){
 const scope={workspace_id:"a".repeat(32),restore_epoch:"initial"};
 let read:WorkingRead={schema:"archeaxis.ui-working-state/v1",...scope,state_revision:0,state:{drafts:{},opened_documents:[],active_document:null,page_id:null,pending_original:null},draft_digests:{},pending_document_id:null,recovery_candidates:null,recovery_requires_confirmation:false};
 let blocked=false;
 const transport:WorkingTransport={
   read:async()=>{if(blocked)throw new Error("workspace unavailable");return structuredClone(read);},
   write:async()=>{throw new Error("unexpected work write");},clearSaved:async()=>{throw new Error("unexpected clear");},recover:async()=>{throw new Error("unexpected recovery");}
 };
 return {scope,session:new CoreWorkingStateSession(transport),block:(v:boolean)=>{blocked=v;},
   change:(value:Partial<WorkingRead>)=>{read={...read,...value};},state:()=>structuredClone(read.state)};
}
it.each(["missing-server","blocked","recovery","no-provider"] as const)("refuses a scoped rubric with an unavailable or unverified real working state (%s)",async mode=>{
 bridge.call.mockReset();vi.stubGlobal("crypto",webcrypto);
 const saved=await doc(rubric),workspace=rubricWorkspace();
 const landing={kind:"rubric" as const,page:"14" as const,pin:{document_id:saved.document_id,version:saved.version,content_sha256:saved.content_sha256},updatedAt:null,basis:workspace.scope};
 if(mode==="blocked"){await workspace.session.load();workspace.block(true);await expect(workspace.session.load()).rejects.toThrow("workspace unavailable");expect(workspace.session.getSnapshot().status).toBe("blocked");}
 if(mode==="recovery"){workspace.change({recovery_requires_confirmation:true,recovery_candidates:workspace.state()});await workspace.session.load();expect(workspace.session.getSnapshot().status).toBe("recovery");}
 bridge.call.mockImplementation(async()=>saved);
 render(mode==="no-provider"?<MachineEvaluationPanel resourceRubric={landing}/>:<CoreWorkingStateProvider session={workspace.session}><MachineEvaluationPanel resourceRubric={landing}/></CoreWorkingStateProvider>);
 const region=screen.getByRole("region",{name:"固定评测准则"});
 expect(within(region).getByRole("alert")).toHaveTextContent("请返回我的资源重新核对固定准则");
 expect(within(region).queryByText(rubric.criteria[0].label)).not.toBeInTheDocument();
 if(mode!=="no-provider"){
   workspace.block(false);workspace.change({recovery_requires_confirmation:false,recovery_candidates:null});
   await act(async()=>{await workspace.session.load();});
   expect(workspace.session.getSnapshot().status).toBe("ready");
   expect(within(region).getByRole("alert")).toHaveTextContent("请返回我的资源重新核对固定准则");
 }
 expect(bridge.call).not.toHaveBeenCalled();
});
it("discards a delayed original-workspace rubric response and only a new scoped landing can read again",async()=>{
 bridge.call.mockReset();vi.stubGlobal("crypto",webcrypto);
 const saved=await doc(rubric),workspace=rubricWorkspace();await workspace.session.load();
 const first={kind:"rubric" as const,page:"14" as const,pin:{document_id:saved.document_id,version:saved.version,content_sha256:saved.content_sha256},updatedAt:null,basis:workspace.scope};
 let release!:()=>void;const wait=new Promise<void>(resolve=>{release=resolve;});let calls=0;
 bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{expect(op).toBe("document_version");expect(p).toEqual({document_id:saved.document_id,version:1});calls++;if(calls===1)await wait;return saved;});
 const view=render(<CoreWorkingStateProvider session={workspace.session}><MachineEvaluationPanel resourceRubric={first}/></CoreWorkingStateProvider>);
 const region=screen.getByRole("region",{name:"固定评测准则"});
 expect(await within(region).findByRole("status")).toHaveTextContent("正在读取");expect(calls).toBe(1);
 const nextScope={workspace_id:"b".repeat(32),restore_epoch:"c".repeat(32)};
 workspace.change(nextScope);await act(async()=>{await workspace.session.load();});
 expect(workspace.session.getSnapshot().status).toBe("blocked");
 expect(within(region).getByRole("alert")).toHaveTextContent("重新核对");
 await act(async()=>{release();await wait;});
 expect(within(region).queryByText(rubric.criteria[0].label)).not.toBeInTheDocument();expect(calls).toBe(1);
 await act(async()=>{await workspace.session.load();});
 expect(workspace.session.getSnapshot().status).toBe("ready");
 expect(within(region).getByRole("alert")).toBeVisible();expect(calls).toBe(1);
 const fresh={...first,basis:nextScope};
 view.rerender(<CoreWorkingStateProvider session={workspace.session}><MachineEvaluationPanel resourceRubric={fresh}/></CoreWorkingStateProvider>);
 expect(await within(region).findByText(rubric.criteria[0].label)).toBeVisible();expect(calls).toBe(2);
 expect(bridge.call.mock.calls.every(([op])=>op==="document_version")).toBe(true);
});
it("immediately hides a verified rubric when the same workspace requires recovery and never auto-reopens the old landing",async()=>{
 bridge.call.mockReset();vi.stubGlobal("crypto",webcrypto);
 const saved=await doc(rubric),workspace=rubricWorkspace();await workspace.session.load();
 const landing={kind:"rubric" as const,page:"14" as const,pin:{document_id:saved.document_id,version:1,content_sha256:saved.content_sha256},updatedAt:null,basis:workspace.scope};
 bridge.call.mockImplementation(async()=>saved);
 render(<CoreWorkingStateProvider session={workspace.session}><MachineEvaluationPanel resourceRubric={landing}/></CoreWorkingStateProvider>);
 const region=screen.getByRole("region",{name:"固定评测准则"});
 expect(await within(region).findByText(rubric.criteria[0].label)).toBeVisible();
 workspace.change({recovery_requires_confirmation:true,recovery_candidates:workspace.state()});
 await act(async()=>{await workspace.session.load();});
 expect(workspace.session.getSnapshot().status).toBe("recovery");
 expect(within(region).getByRole("alert")).toHaveTextContent("重新核对");
 expect(within(region).queryByText(rubric.criteria[0].label)).not.toBeInTheDocument();
 expect(within(region).queryByRole("button",{name:"使用此准则进行评测"})).not.toBeInTheDocument();
 workspace.change({recovery_requires_confirmation:false,recovery_candidates:null});await act(async()=>{await workspace.session.load();});
 expect(workspace.session.getSnapshot().status).toBe("ready");expect(within(region).getByRole("alert")).toBeVisible();
 expect(bridge.call.mock.calls).toHaveLength(1);
});

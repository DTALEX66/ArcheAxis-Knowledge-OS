import {useState} from "react";
import {createHash,webcrypto} from "node:crypto";
import {beforeEach,it,expect,vi} from "vitest";
import {act,render,screen,fireEvent,waitFor,within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {SpaceView} from "../spaces/SpaceView";
import {findUiPage} from "../presentation/uiPages";
import {documentRequestIdentity} from "../presentation/documentRequestIdentity";
import {CanonicalMachineReceiptsSpace} from "../spaces/CanonicalMachineReceiptsSpace";
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock("../api/core",()=>({coreCommand:bridge.call}));
// Peripheral asset/rubric surfaces have separate regressions; the actual context and machine panels remain mounted.
vi.mock("../spaces/CanonicalAiAssetsSpace",()=>({CanonicalAiAssetsSpace:()=>null}));
vi.mock("../components/MachineEvaluationPanel",()=>({MachineEvaluationPanel:()=>null}));
type J=Record<string,any>;
const docs=new Map<string,J>(),tasks=new Map<string,J>(),writes:J[]=[];
let correctionStatus="candidate";
const hash="a".repeat(64),originalId="knowledge-exact",candidateId="correction-exact";
function knowledge(id:string){return {knowledge_id:id,body:id===originalId?"同一原件的已接受正文":"使用者纠正正文",version:id+"-review-v1",status:id===originalId?"accepted":correctionStatus,source_id:id===originalId?"source-exact":null,anchor_id:id===originalId?"anchor-exact":null};}
function task(answer:J,scope="runtime.answer"){return {task_id:answer.answer_id,conditions:JSON.stringify(answer),scope,knowledge_version:answer.knowledge_id+"@v1",model_version:"SIMULATED-model",outcome:"unmeasured",method_version:null,tool_version:null,failure:null,retest_of:scope==="runtime.retest"?answer.retest_of:null};}
function setup(){bridge.call.mockImplementation(async(op:string,p:J={})=>{
 if(op==="model_configuration_get")return {schema:"archeaxis.model-configuration/v1",revision:0,profiles:{},bindings:[],workspace_id:"a".repeat(32),restore_epoch:"initial"};
    if(op==="machine_contexts_list")return {items:[...docs.values()].map(d=>({document_id:d.document_id,title:d.title,version:d.version,content_sha256:d.content_sha256})),next_cursor:null};
 if(op==="assessment_get")return {item_key:"assessment-exact",assessment_id:"assessment-id-exact",knowledge_id:originalId,knowledge_version:originalId,question:"原学习问题",content:"同一原件的已接受正文",source_id:"source-exact",anchor_id:"anchor-exact"};
 if(op==="knowledge_get")return knowledge(p.id);
 if(op==="document_get")return structuredClone(docs.get(p.document_id));
 if(op==="document_create"){const id=await documentRequestIdentity(p.body.create_request_id);const d={context_grant_access:{workspace_id:"workspace_one",restore_epoch:"initial",fenced:false},document_id:id,version:1,title:p.body.title,source_id:null,source_revision:null,content_sha256:hash,text_projection:"",blocks:[],editor_json:structuredClone(p.body.editor_json)};docs.set(id,d);writes.push({op,body:structuredClone(p.body)});return structuredClone(d);}
 if(op==="machine_answer"){writes.push({op,body:structuredClone(p.body)});const b=p.body,id="answer_req_"+createHash("sha256").update(b.client_request_id).digest("hex");const answer={schema:"archeaxis.machine-answer/v1",answer_id:id,client_request_id:b.client_request_id,knowledge_id:b.knowledge_id,question:b.question,answer:{answer:"SIMULATED 错误回答",model:"SIMULATED-model"},authority:"candidate",request:{schema:"archeaxis.machine-answer-request/v1",knowledge_id:b.knowledge_id,question:b.question,max_tokens:b.max_tokens,timeout_s:b.timeout_s,context_sha256:hash,context_grant:b.context_grant}};tasks.set(id,task(answer));return answer;}
 if(op==="machine_task_get")return structuredClone(tasks.get(p.task_id));
 if(op==="machine_tasks_list")return {items:[],next_cursor:null};
 if(op==="sources_list")return {sources:[]};
 if(op==="machine_correction"){
  writes.push({op,body:structuredClone(p.body)});
  const correction={answer_id:p.body.answer_id,failed_task_id:"evaluation_"+p.body.answer_id,correction_candidate_id:candidateId,status:"candidate",authority:"candidate",corrects_knowledge_id:p.body.knowledge_id,question:p.body.question,machine_answer:p.body.machine_answer,corrected_answer:p.body.corrected_answer,error_note:p.body.error_note,reviewer:p.body.reviewer};
  const original=tasks.get(p.body.answer_id)!;
  tasks.set(correction.failed_task_id,{...original,task_id:correction.failed_task_id,scope:"runtime.evaluation.failed",outcome:"failed",conditions:JSON.stringify({...JSON.parse(original.conditions),correction})});
  return correction;
 }
 if(op==="knowledge_review"){writes.push({op,body:structuredClone(p.body),id:p.id});correctionStatus=p.body.action;return {knowledge_id:p.id,version:p.id+"-review-v1"};}
 if(op==="machine_retest"){writes.push({op,body:structuredClone(p.body)});const b=p.body,answer={schema:"archeaxis.machine-retest/v1",answer_id:"retest-exact",retest_task_id:"retest-exact",retest_of:b.retest_of,knowledge_id:b.knowledge_id,question:b.question,answer:{answer:"SIMULATED 复测回答",model:"SIMULATED-model"},authority:"candidate",request:{retest_of:b.retest_of,knowledge_id:b.knowledge_id,question:b.question,max_tokens:b.max_tokens,context_grant:b.context_grant}};Object.assign(answer,{execution_request:{schema:"archeaxis.machine-retest-execution/v1",timeout_s:b.timeout_s,context_sha256:hash,request:answer.request}});tasks.set("retest-exact",task(answer,"runtime.retest"));return answer;}
 throw new Error(`unconfigured ${op}`);
});}
function Journey({active=true}:{active?:boolean}){const[page,setPage]=useState("13");const[receiptReturnPage,setReceiptReturnPage]=useState<"13"|"14">("13");function go(id:string,_keep?:boolean,accepted?:()=>void){if(id==="22"&&page!=="22")setReceiptReturnPage(page==="14"?"14":"13");setPage(id);accepted?.();return true;}return <SpaceView sourceVisitActive={active} spaceId={findUiPage(page)!.space} uiPageId={page} onOpenPage={go} receiptReturnPage={receiptReturnPage} initialLearningItemKey="assessment-exact" onInspect={()=>{}} onNavigate={()=>{throw new Error("legacy navigation forbidden");}}/>;}
beforeEach(()=>{vi.stubGlobal("crypto",webcrypto);docs.clear();tasks.clear();writes.length=0;correctionStatus="candidate";bridge.call.mockReset();setup();});
function showAuthorizedContext(){
 const rail=screen.getByRole("navigation",{name:"AI 工作流"});
 fireEvent.click(within(rail).getByRole("button",{name:"知识与记忆"}));
 fireEvent.click(within(rail).getByRole("button",{name:"授权上下文"}));
 fireEvent.click(within(rail).getByRole("button",{name:"返回上一级，知识与记忆"}));
}
async function grant(operation:"answer"|"retest",purpose:string){
 fireEvent.click(await screen.findByRole("button",{name:"读取指定知识并建立上下文候选"}));await screen.findByText(/已选知识，请填写用途和授权依据/);
 fireEvent.change(screen.getByLabelText("用途"),{target:{value:purpose}});fireEvent.change(screen.getByLabelText("授权依据"),{target:{value:"SYNTHETIC explicit human authorization"}});fireEvent.click(screen.getByLabelText(operation==="answer"?"允许本地回答":"允许本地复测"));
 expect(writes.filter(w=>w.op==="document_create")).toHaveLength(operation==="answer"?0:1);
 fireEvent.click(screen.getByRole("button",{name:"明确授权并保存"}));await screen.findByText("已保存并核对授权。");fireEvent.click(screen.getByRole("button",{name:"使用已保存上下文进入纠正与评测"}));
}
it.each(["confirmed","unknown","offline","changed"])("SIMULATED retained grant blocks stale answer after %s without discarding a question",async mode=>{
 const read=bridge.call.getMockImplementation()!;
 let failGet=false;
 bridge.call.mockImplementation(async(op:string,p:J={})=>{
  if(op==="document_draft"){
   const old=docs.get(p.document_id)!;
   expect(p.body.expected_version).toBe(old.version);
   const updated={...old,version:old.version+1,content_sha256:"b".repeat(64),editor_json:structuredClone(p.body.editor_json)};
   docs.set(old.document_id,updated);failGet=mode==="unknown";return structuredClone(updated);
  }
  if(op==="document_get"&&failGet)throw new Error("SIMULATED unavailable");
  return read(op,p);
 });
 render(<Journey/>);await grant("answer","授权返回检查");
 await screen.findByLabelText("原知识当前正文");
 fireEvent.change(screen.getByLabelText("实际问题"),{target:{value:"保留的问题"}});
 showAuthorizedContext();
 await waitFor(()=>expect(screen.getByRole("button",{name:"撤回上下文授权"})).toBeEnabled());
 if(mode==="offline")failGet=true;
 else if(mode==="changed"){
  const old=[...docs.values()][0];docs.set(old.document_id,{...old,version:2,content_sha256:"b".repeat(64)});
 }else{
  fireEvent.click(screen.getByRole("button",{name:"撤回上下文授权"}));
  await screen.findByText(mode==="unknown"?"状态：撤回结果待核对":"已撤回并核对授权。");
 }
 fireEvent.click(screen.getByRole("button",{name:"纠正、评测与复测"}));
 const panel=screen.getByRole("region",{name:"原知识授权快照"});
 await waitFor(()=>expect(panel).toHaveTextContent(mode==="confirmed"?"已撤回（当前 v2）":mode==="changed"?"授权版本或内容已变化":"授权待核对"));
 expect(panel).not.toHaveTextContent(/已授权|本机允许/);
 expect(screen.getByLabelText("实际问题")).toHaveValue("保留的问题");
 const run=screen.getByRole("button",{name:"执行本地机器回答"});
 expect(run).toBeDisabled();fireEvent.click(run);
 expect(screen.getByRole("button",{name:"查看回答与复测历史"})).toBeEnabled();
 expect(bridge.call.mock.calls.some(([op])=>op==="machine_answer"||op==="machine_retest")).toBe(false);
});
it("SIMULATED a sibling view revokes the grant while a dispatched answer is in flight",async()=>{
 const ask=within(render(<Journey/>).container);
 await grant("answer","同窗口跨视图");await ask.findByLabelText("原知识当前正文");
 const editor=within(render(<Journey/>).container);
 fireEvent.click(await editor.findByRole("button",{name:/同窗口跨视图 · v1/}));
 const revoke=await editor.findByRole("button",{name:"撤回上下文授权"});
 const read=bridge.call.getMockImplementation()!;
 let finish!:()=>void,commit!:()=>void;
 bridge.call.mockImplementation(async(op:string,p:J={})=>{
  if(op==="machine_answer"){
   const saved=await read(op,p);
   return new Promise(resolve=>{finish=()=>resolve(saved);});
  }
  if(op==="document_draft"){
   const old=docs.get(p.document_id)!;
   return new Promise(resolve=>{commit=()=>{
    const next={...old,version:old.version+1,content_sha256:"c".repeat(64),editor_json:structuredClone(p.body.editor_json)};
    docs.set(p.document_id,next);resolve(structuredClone(next));
   };});
  }
  return read(op,p);
 });
 fireEvent.change(ask.getByLabelText("实际问题"),{target:{value:"撤回时保留本题"}});
 fireEvent.click(ask.getByRole("button",{name:"执行本地机器回答"}));
 await waitFor(()=>expect(finish).toBeTypeOf("function"));
 fireEvent.click(revoke);
 const snapshot=ask.getByRole("region",{name:"原知识授权快照"});
 await waitFor(()=>expect(snapshot).toHaveTextContent("正在核对授权"));
 await act(async()=>commit());
 await waitFor(()=>expect(snapshot).toHaveTextContent("已撤回（当前 v2）"));
 await act(async()=>finish());
 await ask.findByText(/授权已变化，未显示返回内容/);
 expect(ask.getByLabelText("实际问题")).toHaveValue("撤回时保留本题");
 expect(ask.queryByLabelText("真实机器回答")).toBeNull();
 expect(ask.queryByText("查看本次运行详细记录")).toBeNull();
 expect(ask.getByRole("button",{name:"重试同一回答请求"})).toBeDisabled();
 expect(ask.getByRole("button",{name:"查看回答与复测历史"})).toBeEnabled();
 expect(tasks.size).toBe(1);
 expect(bridge.call.mock.calls.filter(([op])=>op==="machine_answer")).toHaveLength(1);
 expect(bridge.call.mock.calls.some(([op])=>op==="machine_task_get")).toBe(false);
});
it("SIMULATED leaving a retained machine view during configuration stops the pending answer",async()=>{
 render(<Journey/>);await grant("answer","后台切换");await screen.findByLabelText("原知识当前正文");
 const read=bridge.call.getMockImplementation()!;
 let finish!:()=>void;
 bridge.call.mockImplementation(async(op:string,p:J={})=>op==="model_configuration_get"
  ?new Promise(resolve=>{finish=()=>resolve(read(op,p));}):read(op,p));
 fireEvent.change(screen.getByLabelText("实际问题"),{target:{value:"切换时保留的问题"}});
 fireEvent.click(screen.getByRole("button",{name:"执行本地机器回答"}));
 expect(finish).toBeTypeOf("function");
 showAuthorizedContext();
 await screen.findByRole("button",{name:"撤回上下文授权"});
 await act(async()=>{finish();});
 expect(bridge.call.mock.calls.some(([op])=>op==="machine_answer")).toBe(false);
 expect(tasks.size).toBe(0);
 fireEvent.click(screen.getByRole("button",{name:"纠正、评测与复测"}));
 expect(screen.getByLabelText("实际问题")).toHaveValue("切换时保留的问题");
 await waitFor(()=>expect(screen.getByRole("button",{name:"执行本地机器回答"})).toBeEnabled());
});
it.each(["unchanged","revoked"] as const)("SIMULATED parked AI Dock invalidates a pending answer and rechecks the %s grant on return",async mode=>{
 const ui=render(<Journey/>);
 await grant("answer","跨库切换");await screen.findByLabelText("原知识当前正文");
 const read=bridge.call.getMockImplementation()!;
 const original=[...docs.values()][0];
 let finishConfig!:()=>void,finishGrant!:(value:J)=>void;
 bridge.call.mockImplementation(async(op:string,p:J={})=>{
  if(op==="model_configuration_get")return new Promise(resolve=>{finishConfig=()=>resolve(read(op,p));});
  if(op==="document_get"&&p.document_id===original.document_id)return new Promise(resolve=>{finishGrant=resolve;});
  return read(op,p);
 });
 const field=screen.getByLabelText("实际问题");
 const run=screen.getByRole("button",{name:"执行本地机器回答"});
 fireEvent.change(field,{target:{value:"跨库后仍保留的问题"}});
 await waitFor(()=>expect(run).toBeEnabled());
 fireEvent.click(run);
 expect(finishConfig).toBeTypeOf("function");
 // Dock keeps the same P14 instance and page ID when another library takes focus.
 ui.rerender(<Journey active={false}/>);
 if(mode==="revoked")await act(async()=>{finishConfig();});
 expect(run).toBeDisabled();
 expect(tasks.size).toBe(0);
 ui.rerender(<Journey active/>);
 await waitFor(()=>expect(finishGrant).toBeTypeOf("function"));
 expect(run).toBeDisabled();
 const checked=structuredClone(original);
 if(mode==="revoked"){
  checked.version++;checked.content_sha256="c".repeat(64);
  checked.editor_json.attrs.archeaxis_context_grant.state="revoked";
 }
 await act(async()=>{finishGrant(checked);});
 // Even a valid grant after reactivation cannot revive the earlier click.
 if(mode==="unchanged")await act(async()=>{finishConfig();});
 expect(screen.getByLabelText("实际问题")).toBe(field);
 expect(field).toHaveValue("跨库后仍保留的问题");
 if(mode==="revoked"){
  expect(screen.getByRole("region",{name:"原知识授权快照"})).toHaveTextContent("已撤回（当前 v2）");
  expect(run).toBeDisabled();
 }else await waitFor(()=>expect(run).toBeEnabled());
 expect(bridge.call.mock.calls.some(([op])=>op==="machine_answer"||op==="machine_retest")).toBe(false);
 expect(tasks.size).toBe(0);
});
it("SIMULATED refocus ignores late permission and Tab skips the blocked answer",async()=>{
 render(<Journey/>);await grant("answer","重新聚焦");await screen.findByLabelText("原知识当前正文");
 const input=screen.getByLabelText("实际问题"),user=userEvent.setup();
 fireEvent.change(input,{target:{value:"保留这份草稿"}});
 const old=[...docs.values()][0],revoked=structuredClone(old);
 revoked.editor_json.attrs.archeaxis_context_grant.state="revoked";
 const resolveReads:Array<(doc:J)=>void>=[];
 const read=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation(async(op:string,p:J={})=>op==="document_get"
  ?new Promise(resolve=>resolveReads.push(resolve)):read(op,p));
 const button=screen.getByRole("button",{name:"执行本地机器回答"});
 expect(button).toBeEnabled();
 fireEvent.focus(window);expect(button).toBeDisabled();
 fireEvent.focus(window);expect(resolveReads).toHaveLength(2);
 await act(async()=>{resolveReads[1]({...revoked,version:2,content_sha256:"c".repeat(64)});});
 await act(async()=>{resolveReads[0](old);});
 expect(screen.getByRole("region",{name:"原知识授权快照"})).toHaveTextContent("已撤回（当前 v2）");
 expect(button).toBeDisabled();input.focus();await user.tab();
 expect(input).not.toHaveFocus();expect(button).not.toHaveFocus();
 fireEvent.click(button);expect(input).toHaveValue("保留这份草稿");
 expect(bridge.call.mock.calls.some(([op])=>op==="machine_answer"||op==="machine_retest")).toBe(false);
 expect(tasks.size).toBe(0);
});
it("SIMULATED an external revoke blocks the old editor on return, even during readback",async()=>{
 render(<Journey/>);await grant("answer","跨视图编辑");
 await screen.findByLabelText("原知识当前正文");
 const old=[...docs.values()][0],newer=structuredClone(old);
 newer.editor_json.attrs.archeaxis_context_grant.state="revoked";
 let finish!:(doc:J)=>void;
 const read=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation(async(op:string,p:J={})=>op==="document_get"?new Promise(done=>{finish=done;}):read(op,p));
 showAuthorizedContext();
 const use=screen.getByRole("button",{name:"使用已保存上下文进入纠正与评测"});
 expect(use).toBeDisabled();
 await act(async()=>{finish({...newer,version:2,content_sha256:"b".repeat(64)});});
 expect(screen.getByText("状态：已撤回（当前 v2）")).toBeVisible();
 expect(use).toBeDisabled();expect(screen.queryByRole("button",{name:"撤回上下文授权"})).toBeNull();
});
it("SIMULATED reselecting the same P13 snapshot after a P14 list change sends only the explicitly reopened grant",async()=>{
 render(<Journey/>);await grant("answer","初始用途");
 const snapshot=await screen.findByRole("region",{name:"原知识授权快照"});
 await waitFor(()=>expect(snapshot).toHaveTextContent("已授权"));
 const first=[...docs.values()][0];
 const other=structuredClone(first);
 other.document_id=await documentRequestIdentity("context_"+webcrypto.randomUUID());
 other.title="其他用途";other.content_sha256="b".repeat(64);
 other.editor_json.attrs.archeaxis_context_grant.purpose=other.title;
 docs.set(other.document_id,other);
 fireEvent.click(screen.getByRole("button",{name:"刷新上下文列表"}));
 fireEvent.click(await screen.findByRole("button",{name:"选择原知识授权 其他用途"}));
 await waitFor(()=>expect(snapshot).toHaveTextContent("其他用途"));
 showAuthorizedContext();
 const reuse=screen.getByRole("button",{name:"使用已保存上下文进入纠正与评测"});
 await waitFor(()=>expect(reuse).toBeEnabled());
 fireEvent.click(reuse);
 await waitFor(()=>expect(snapshot).toHaveTextContent("初始用途"));
 expect(snapshot).not.toHaveTextContent("其他用途");
 expect(writes.filter(w=>w.op==="machine_answer")).toHaveLength(0);
 fireEvent.change(screen.getByLabelText("实际问题"),{target:{value:"原学习问题"}});
 const run=screen.getByRole("button",{name:"执行本地机器回答"});
 await waitFor(()=>expect(run).toBeEnabled());fireEvent.click(run);
 await screen.findByLabelText("真实机器回答");
 const answers=writes.filter(w=>w.op==="machine_answer");
 expect(answers).toHaveLength(1);
 expect(answers[0].body.context_grant).toEqual({document_id:first.document_id,version:first.version,content_sha256:first.content_sha256,purpose:"初始用途"});
});
it("SIMULATED actual mounted 13→14 correction/review→13 independent grant→14 retest→22 exact readback retains one source journey",async()=>{
 render(<Journey/>);await grant("answer","原知识回答用途");
 expect(await screen.findByLabelText("原知识当前正文")).toHaveTextContent("同一原件的已接受正文");
 fireEvent.change(screen.getByLabelText("实际问题"),{target:{value:"原学习问题"}});fireEvent.click(screen.getByRole("button",{name:"执行本地机器回答"}));await screen.findByLabelText("真实机器回答");
 fireEvent.change(screen.getByLabelText("正确答案"),{target:{value:"使用者纠正正文"}});fireEvent.change(screen.getByLabelText("具体错误依据"),{target:{value:"对照同一原件引文"}});fireEvent.change(screen.getByLabelText("纠正提交者"),{target:{value:"SYNTHETIC reviewer"}});fireEvent.click(screen.getByRole("button",{name:"记录使用者纠正候选"}));
 fireEvent.change(await screen.findByLabelText("审核依据"),{target:{value:"SYNTHETIC reviewed same source"}});fireEvent.click(screen.getByRole("button",{name:"接受纠正知识"}));await screen.findByRole("button",{name:"以已接受纠正知识运行独立复测"});
 expect(screen.getByRole("button",{name:"以已接受纠正知识运行独立复测"})).toBeDisabled();
 fireEvent.click(screen.getByRole("button",{name:"为此纠正知识建立独立复测授权"}));await grant("retest","纠正知识独立复测用途");
 await waitFor(()=>expect(screen.getByRole("button",{name:"以已接受纠正知识运行独立复测"})).toBeEnabled());fireEvent.click(screen.getByRole("button",{name:"以已接受纠正知识运行独立复测"}));await screen.findByLabelText("独立复测机器回答");
 const answer=writes.find(w=>w.op==="machine_answer")!.body,retest=writes.find(w=>w.op==="machine_retest")!.body;
 // A real correction is an UNSOURCED observation; lineage is carried by the
 // original persisted answer and failed evaluation, never invented source fields.
 expect(knowledge(candidateId)).toMatchObject({source_id:null,anchor_id:null});const correction=writes.find(w=>w.op==="machine_correction")!.body;expect(correction.knowledge_id).toBe(originalId);expect(correction.answer_id).toBe("answer_req_"+createHash("sha256").update(answer.client_request_id).digest("hex"));expect(correction.question).toBe(answer.question);expect(correction.machine_answer).toBe("SIMULATED 错误回答");
 expect(answer.knowledge_id).toBe(originalId);expect(retest.knowledge_id).toBe(candidateId);expect(retest.question).toBe(answer.question);expect(retest.retest_of).toBe("evaluation_"+"answer_req_"+createHash("sha256").update(answer.client_request_id).digest("hex"));expect(retest.context_grant.document_id).not.toBe(answer.context_grant.document_id);
 fireEvent.click(screen.getByRole("button",{name:"查看本次运行详细记录"}));expect(await screen.findByLabelText("历史机器回答")).toHaveTextContent("SIMULATED 复测回答");expect(bridge.call).toHaveBeenCalledWith("machine_task_get",{task_id:"retest-exact"});
 fireEvent.click(screen.getByRole("button",{name:"关闭任务详情"}));
 expect(screen.queryByLabelText("历史机器回答")).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"返回纠正与复测"}));expect(screen.getByLabelText("独立复测机器回答")).toHaveTextContent("SIMULATED 复测回答");
 const previousReads=bridge.call.mock.calls.filter(([op,p])=>op==="machine_task_get"&&p?.task_id==="retest-exact").length;
 fireEvent.click(screen.getByRole("button",{name:"查看本次运行详细记录"}));
 expect(await screen.findByLabelText("历史机器回答")).toHaveTextContent("SIMULATED 复测回答");
 expect(bridge.call.mock.calls.filter(([op,p])=>op==="machine_task_get"&&p?.task_id==="retest-exact")).toHaveLength(previousReads+1);
 fireEvent.click(screen.getByRole("button",{name:"返回纠正与复测"}));expect(screen.getByLabelText("独立复测机器回答")).toHaveTextContent("SIMULATED 复测回答");expect(writes.filter(w=>w.op==="machine_answer")).toHaveLength(1);expect(writes.filter(w=>w.op==="machine_retest")).toHaveLength(1);
});
it("SIMULATED binding learning knowledge only reads a candidate and never grants permissions or invokes a model",async()=>{
 render(<Journey/>);fireEvent.click(screen.getByRole("button",{name:"读取指定知识并建立上下文候选"}));await screen.findByText(/已选知识，请填写用途和授权依据/);expect(screen.getByTitle(originalId).closest("p")).toHaveTextContent(`固定知识：${originalId}`);expect(screen.getByRole("button",{name:"明确授权并保存"})).toBeDisabled();expect(writes).toEqual([]);
});
it("SIMULATED wrong current learning knowledge cannot prepare or authorize a context",async()=>{
 const previous=bridge.call.getMockImplementation()!;bridge.call.mockImplementation(async(op:string,p:J={})=>op==="knowledge_get"?{...knowledge(p.id),knowledge_id:"other"}:previous(op,p));
 render(<Journey/>);fireEvent.click(screen.getByRole("button",{name:"读取指定知识并建立上下文候选"}));await screen.findByRole("alert");expect(writes).toEqual([]);expect(screen.queryByRole("button",{name:"明确授权并保存"})).not.toBeInTheDocument();
});
it("SIMULATED an exact task outside the bounded directory is read directly and mismatched readback is rejected",async()=>{
 const previous=bridge.call.getMockImplementation()!;bridge.call.mockImplementation(async(op:string,p:J={})=>op==="machine_task_get"?{...task({answer_id:"other",knowledge_id:originalId,question:"wrong",answer:{answer:"wrong"}}),task_id:"other"}:previous(op,p));
 render(<CanonicalMachineReceiptsSpace initialTaskId="task-exact-outside-page"/>);await screen.findByRole("alert");expect(screen.queryByLabelText("历史机器回答")).toBeNull();expect(writes).toEqual([]);
});
it("SIMULATED late knowledge preparation does not replace edits made while its readback is pending",async()=>{
 let finish!:(value:unknown)=>void;const previous=bridge.call.getMockImplementation()!;bridge.call.mockImplementation(async(op:string,p:J={})=>op==="assessment_get"?new Promise(resolve=>{finish=resolve;}):previous(op,p));
 render(<Journey/>);fireEvent.click(screen.getByRole("button",{name:"读取指定知识并建立上下文候选"}));await waitFor(()=>expect(finish).toBeDefined());
 // The existing form fences editing while busy; no candidate or grant has yet been written.
 expect(screen.getByLabelText("用途")).toBeDisabled();fireEvent.change(screen.getByLabelText("用途"),{target:{value:"读取期间新增用途"}});expect(writes).toEqual([]);
 await act(async()=>finish({item_key:"assessment-exact",assessment_id:"assessment-id-exact",knowledge_id:originalId,knowledge_version:originalId,question:"原学习问题",content:"同一原件的已接受正文",source_id:"source-exact",anchor_id:"anchor-exact"}));
 await screen.findByText("已保留草稿，未切换知识。");expect(screen.getByLabelText("用途")).toHaveValue("读取期间新增用途");expect(writes).toEqual([]);
});

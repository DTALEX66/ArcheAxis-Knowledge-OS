import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CanonicalAiJourneySpace } from "../spaces/CanonicalAiJourneySpace";
import type { ContextConsumptionDto, ContextGrantDto, DocumentDto } from "../api/generated/core-contract";
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock("../api/core",()=>({coreCommand:bridge.call}));
vi.mock("../components/MachineEvaluationPanel",()=>({MachineEvaluationPanel:()=>null}));
vi.mock("../components/MachineAnswerPanel",()=>({MachineAnswerPanel:(props:{knowledgeId:string;answerHold?:boolean;retestHold?:boolean;assetScoped?:boolean;contextGrant?:ContextConsumptionDto;retestContextGrant?:ContextConsumptionDto;onTask?:(id:string)=>void;onCandidate?:(id:string)=>void})=><section aria-label="scoped panel" data-answer-hold={!!props.answerHold} data-retest-hold={!!props.retestHold} data-asset-scoped={!!props.assetScoped}><span>原知识 {props.knowledgeId}</span><span>回答授权 {props.contextGrant?.document_id??"无"}</span><span>复测授权 {props.retestContextGrant?.document_id??"无"}</span><button onClick={()=>props.onCandidate?.("correction1")}>模拟实际候选读回</button><button onClick={()=>props.onTask?.("task1")}>模拟实际任务读回</button><button>读取既有历史</button></section>}));
const hash="a".repeat(64);
function document(id:string,knowledge="k1",changes:Partial<ContextGrantDto>={}):DocumentDto{return {context_grant_access:{workspace_id:"workspace_one",restore_epoch:"initial",fenced:false},document_id:id,version:2,title:id,content_sha256:hash,source_id:null,source_revision:null,text_projection:"正文",blocks:[],editor_json:{type:"doc",content:[],attrs:{ownerUnknown:{retained:true},archeaxis_context_grant:{schema:"archeaxis.context-grant/v1",purpose:"项目问题",consumer:"local-machine",operations:["answer","retest"],knowledge_id:knowledge,provenance:[],authorization_basis:"真人明确允许",expires_at:null,state:"granted",...changes}}}};}
const snap=(id:string):ContextConsumptionDto=>({document_id:id,version:2,content_sha256:hash,purpose:"项目问题"});
function fixture(docs:DocumentDto[]){bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>={})=>{
 if(op==="machine_contexts_list")return {items:docs.map(d=>({document_id:d.document_id,version:d.version,title:d.title,content_sha256:d.content_sha256})),next_cursor:null};
 if(op==="knowledge_get")return {knowledge_id:payload.id,body:"SIMULATED stored body",version:"SIMULATED immutable revision",status:"accepted"};
 if(op==="document_get")return docs.find(d=>d.document_id===payload.document_id);
 throw new Error("Unexpected inference/write "+op);
});}
describe("SIMULATED canonical AI journey scoped grants",()=>{
beforeEach(()=>{bridge.call.mockReset();});
 it("keeps history and a retry available when grant discovery fails without granting access",async()=>{
  fixture([]);
  bridge.call.mockRejectedValueOnce(new Error("offline"));
  const user=userEvent.setup();
  render(<CanonicalAiJourneySpace/>);
  expect(await screen.findByRole("alert")).toHaveTextContent("授权列表读取失败");
  const recovery=screen.getByRole("group",{name:"读取与恢复授权列表"});
  expect(within(recovery).getByRole("alert")).toHaveTextContent("授权列表读取失败");
  expect(within(recovery).getByRole("button",{name:"查看诊断：授权列表读取失败"})).toHaveTextContent("查看诊断");
  expect(screen.getByText("找回历史回答与人工评测")).toBeVisible();
  expect(screen.getByRole("list",{name:"当前任务进度"}).querySelector('[aria-current="step"]')).toHaveTextContent("准备回答");
  await user.click(screen.getByRole("button",{name:"刷新上下文列表"}));
  expect(await screen.findByText("先在「授权上下文」选择知识，确认用途和使用范围。只保存草稿不会授权。")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["machine_contexts_list","machine_contexts_list"]);
 });
 it("does not call a changed-purpose revocation a verified revoke of the selected grant",async()=>{
  const docs=[document("one")];fixture(docs);
  render(<CanonicalAiJourneySpace initialConsumption={snap("one")}/>);
  await screen.findByText("回答授权 one");
  docs[0]={...document("one","k1",{state:"revoked",purpose:"另一个用途"}),version:3,content_sha256:"f".repeat(64)};
  await act(async()=>{window.dispatchEvent(new Event("focus"));});
  const panel=screen.getByRole("region",{name:"原知识授权快照"});
  expect(panel).toHaveTextContent("授权版本或内容已变化");
  expect(panel).not.toHaveTextContent(/已撤回|已授权|本机允许/);
  expect(screen.getByText("回答授权 无")).toBeVisible();
 });
 it.each(["original","corrected"] as const)("never arms a %s grant revoked while reading knowledge",async which=>{
  const corrected=which==="corrected";
  const docs=[document("first"),document("second","correction1")];
  fixture(docs);
  const user=userEvent.setup();
  const read=bridge.call.getMockImplementation()!;
  const index=corrected?1:0;
  const doc=docs[index];
  const target=corrected?"correction1":"k1";
  let release!:()=>void;
  bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
    const value=await read(op,p);
    if(op==="knowledge_get"&&p.id===target)await new Promise<void>(done=>{release=done;});
    return value;
  });
  render(<CanonicalAiJourneySpace/>);
  await user.click(await screen.findByRole("button",{name:"选择原知识授权 first"}));
  if(corrected){
   await user.click(await screen.findByRole("button",{name:"模拟实际候选读回"}));
   await user.click(screen.getByRole("button",{name:"选择纠正候选授权 second"}));
  }
  await waitFor(()=>expect(release).toBeTypeOf("function"));
  docs[index]={...document(doc.document_id,target,{state:"revoked"}),version:3,content_sha256:"b".repeat(64)};
  await act(async()=>release());
  expect(screen.queryByText(corrected?"复测授权 second":"回答授权 first")).not.toBeInTheDocument();
  expect(await screen.findByText("已撤回（当前 v3）")).toBeVisible();
  expect(screen.getByText(corrected?"复测授权 无":"回答授权 无")).toBeVisible();
  if(corrected)expect(screen.getByText("回答授权 first")).toBeVisible();
  expect(bridge.call.mock.calls.every(([op])=>["machine_contexts_list","document_get","knowledge_get"].includes(op))).toBe(true);
 });
 it.each(["missing","fenced","other-body","failed-read"] as const)("keeps history but withholds answer when access cannot be verified (%s)",async mode=>{
  const doc=document("one");
  if(mode==="missing")delete doc.context_grant_access;
  if(mode==="fenced")doc.context_grant_access!.fenced=true;
  fixture([doc]);
  const read=bridge.call.getMockImplementation()!;
  let calls=0;
  bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
    if(op==="document_get"&&++calls===2){
      if(mode==="other-body")return document("one","k1",{purpose:"不同目的"});
      if(mode==="failed-read")throw new Error("SYNTHETIC_READ_TIMEOUT");
    }
    return read(op,p);
  });
  await act(async()=>{render(<CanonicalAiJourneySpace initialConsumption={snap("one")}/>);});
  const panel=screen.getByRole("region",{name:"原知识授权快照"});
  expect(panel).not.toHaveTextContent(/已授权|本机允许/);
  expect(panel).toHaveTextContent(mode==="fenced"?"恢复前的授权已停用":mode==="other-body"?"授权版本或内容已变化":"授权待核对");
  expect(screen.getByText("回答授权 无")).toBeVisible();
  expect(screen.getByRole("button",{name:"读取既有历史"})).toBeEnabled();
  expect(bridge.call.mock.calls.every(([op])=>["machine_contexts_list","document_get","knowledge_get"].includes(op))).toBe(true);
 });
 it("keeps the next actions visible without placeholder grant snapshots",async()=>{
  fixture([]);const onOpenContext=vi.fn();render(<CanonicalAiJourneySpace onOpenContext={onOpenContext}/>);
  expect(await screen.findByText("先在「授权上下文」选择知识，确认用途和使用范围。只保存草稿不会授权。")).toBeVisible();
  expect(screen.queryByRole("region",{name:/授权快照/})).not.toBeInTheDocument();
  const optional=screen.getByText("附加 AI 资产授权（可选）");
  expect(optional.closest("details")).not.toHaveAttribute("open");
  expect(screen.getByText("找回历史回答与人工评测").closest("details")).not.toHaveAttribute("open");
  await userEvent.setup().click(optional);
  expect(screen.getByRole("button",{name:"选择实际回答资产授权"})).toBeEnabled();
  expect(screen.getByRole("button",{name:"选择实际复测资产授权"})).toBeEnabled();
  await userEvent.setup().click(screen.getByRole("button",{name:"管理本次知识授权"}));
  expect(onOpenContext).toHaveBeenCalledWith("original",undefined);
 });
 it("distinguishes equal names and equal compact IDs without duplicating the title in the button text",async()=>{
  const a="grant_id_"+"a".repeat(32)+"_12345",b="grant_id_"+"b".repeat(32)+"_12345";
  fixture([{...document(a),title:"同名授权"},{...document(b,"k2",{state:"revoked"}),title:"同名授权"}]);
  render(<CanonicalAiJourneySpace/>);
  const second=await screen.findByRole("button",{name:/^选择原知识授权 同名授权 · 第 2 项/});
  expect(second).toHaveTextContent(/^选择原知识授权$/);
  expect(screen.getAllByText(/同名授权/)).toHaveLength(2);
  await userEvent.setup().click(second);
  expect(bridge.call).toHaveBeenCalledWith("document_get",{document_id:b});
  expect(bridge.call).not.toHaveBeenCalledWith("document_get",{document_id:a});
  expect(await screen.findByText("回答授权 无")).toBeVisible();
  expect(screen.getByRole("region",{name:"原知识授权快照"})).toHaveTextContent("已撤回");
  expect(screen.getByRole("button",{name:"读取既有历史"})).toBeEnabled();
 });
 it("expires an open grant locally while keeping history and avoiding a second read or model call",async()=>{
  vi.useFakeTimers();
  try {
   vi.setSystemTime(1_900_000_000_000);
   fixture([document("window","k1",{expires_at:1_900_000_002})]);
   await act(async()=>{render(<CanonicalAiJourneySpace initialConsumption={snap("window")}/>);});
   const view=screen.getByRole("region",{name:"原知识授权快照"});
   expect(view).toHaveTextContent("已授权");
   expect(view).toHaveTextContent("本机允许回答 / 复测");
   expect(screen.getByText("回答授权 window")).toBeInTheDocument();
   const before=bridge.call.mock.calls.length;
   act(()=>{vi.advanceTimersByTime(2_000);});
   expect(view).toHaveTextContent("已到期");
   expect(view).toHaveTextContent("记录范围：回答 / 复测");
   expect(view).not.toHaveTextContent(/本机允许|已授权/);
   expect(screen.getByText("回答授权 无")).toBeInTheDocument();
   expect(screen.getByRole("button",{name:"读取既有历史"})).toBeEnabled();
   expect(bridge.call).toHaveBeenCalledTimes(before);
  } finally {vi.useRealTimers();}
 });
 it("uses an exact onUse snapshot and forwards real callback identities",async()=>{
  fixture([document("grant1")]);const onTask=vi.fn(),onCandidate=vi.fn();render(<CanonicalAiJourneySpace initialConsumption={snap("grant1")} onTask={onTask} onCandidate={onCandidate}/>);
  expect(await screen.findByText("回答授权 grant1")).toBeInTheDocument();const user=userEvent.setup();await user.click(screen.getByRole("button",{name:"模拟实际任务读回"}));await user.click(screen.getByRole("button",{name:"模拟实际候选读回"}));
  expect(onTask).toHaveBeenCalledWith("task1");expect(onCandidate).toHaveBeenCalledWith("correction1");expect(bridge.call.mock.calls.every(([op])=>["machine_contexts_list","document_get","knowledge_get"].includes(op))).toBe(true);
 });
 it("invalidates only the retained correction after an external revoke and ignores a late earlier read",async()=>{
  const docs=[document("original"),document("corrected","correction1")];
  fixture(docs);const ui=render(<CanonicalAiJourneySpace/>);const user=userEvent.setup();
  await user.click(await screen.findByRole("button",{name:"选择原知识授权 original"}));
  await user.click(await screen.findByRole("button",{name:"模拟实际候选读回"}));
  await user.click(screen.getByRole("button",{name:"选择纠正候选授权 corrected"}));
  await screen.findByText("复测授权 corrected");
  const read=bridge.call.getMockImplementation()!;
  const old=docs[1];let finish!:(doc:DocumentDto)=>void,delay=true;
  bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>op==="document_get"&&p.document_id==="corrected"&&delay
    ?new Promise(done=>{finish=done;}):read(op,p));
  ui.rerender(<CanonicalAiJourneySpace active={false}/>);ui.rerender(<CanonicalAiJourneySpace active/>);
  expect(screen.getByText("复测授权 无")).toBeInTheDocument();
  await waitFor(()=>expect(finish).toBeTypeOf("function"));
  ui.rerender(<CanonicalAiJourneySpace active={false}/>);
  docs[1]={...document("corrected","correction1",{state:"revoked"}),version:3,content_sha256:"b".repeat(64)};delay=false;
  ui.rerender(<CanonicalAiJourneySpace active/>);
  await waitFor(()=>expect(screen.getByRole("region",{name:"纠正候选授权快照"})).toHaveTextContent("已撤回（当前 v3）"));
  await act(async()=>{finish(old);});
  expect(screen.getByText("复测授权 无")).toBeInTheDocument();
  expect(screen.getByText("回答授权 original")).toBeInTheDocument();
  expect(bridge.call.mock.calls.every(([op])=>["machine_contexts_list","document_get","knowledge_get"].includes(op))).toBe(true);
 });
 it("keeps original and actual correction authorizations separate",async()=>{
  fixture([document("original"),document("corrected","correction1")]);render(<CanonicalAiJourneySpace/>);const user=userEvent.setup();
  await user.click(await screen.findByRole("button",{name:"选择原知识授权 original"}));expect(await screen.findByText("回答授权 original")).toBeInTheDocument();
  await user.click(screen.getByRole("button",{name:"模拟实际候选读回"}));await user.click(screen.getByRole("button",{name:"选择纠正候选授权 corrected"}));expect(await screen.findByText("复测授权 corrected")).toBeInTheDocument();expect(screen.getByText("回答授权 original")).toBeInTheDocument();
 });
 it("refreshes the retained selector after revocation and keeps the old answer in history",async()=>{
  const docs=[document("lighting")];
  fixture(docs);
  const app=render(<CanonicalAiJourneySpace active/>);
  const user=userEvent.setup();
  await user.click(await screen.findByRole("button",{name:"选择原知识授权 lighting"}));
  await screen.findByText("回答授权 lighting");
  app.rerender(<CanonicalAiJourneySpace active={false}/>);
  docs[0]={...document("lighting","k1",{state:"revoked"}),version:3,content_sha256:"c".repeat(64)};
  app.rerender(<CanonicalAiJourneySpace active/>);
  expect(await screen.findByText("已撤回（当前 v3）")).toBeVisible();
  expect(screen.getByText(/lighting · 第 3 版 · 与已选版本不同/)).toBeVisible();
  expect(screen.getByText("回答授权 无")).toBeVisible();
  expect(screen.getByRole("button",{name:"读取既有历史"})).toBeEnabled();
  await user.click(screen.getByRole("button",{name:"核对当前版本 lighting"}));
  expect(await screen.findByRole("button",{name:"查看撤回记录 lighting"})).toBeVisible();
  expect(screen.getByText("回答授权 无")).toBeVisible();
  expect(bridge.call.mock.calls.every(([op])=>["machine_contexts_list","document_get","knowledge_get"].includes(op))).toBe(true);
 });
 it.each(["version","digest"])("rejects a changed list pin (%s), including when both grants remain valid",async(field)=>{
  const docs=[{...document("listed"),version:1}];
  fixture(docs);render(<CanonicalAiJourneySpace/>);const user=userEvent.setup();
  const pick=await screen.findByRole("button",{name:"选择原知识授权 listed"});
  await user.click(pick);expect(await screen.findByText("回答授权 listed")).toBeInTheDocument();
  docs[0]={...docs[0],...(field==="version"?{version:2}:{content_sha256:"b".repeat(64)})};
  await user.click(pick);
  expect(await screen.findByRole("alert")).toHaveTextContent("授权版本或内容已变化");
  expect(screen.getByText("回答授权 无")).toBeInTheDocument();
  expect(screen.getByRole("button",{name:"读取既有历史"})).toBeEnabled();
  expect(bridge.call.mock.calls.filter(([op])=>op==="knowledge_get")).toHaveLength(1);
  await user.click(screen.getByRole("button",{name:"刷新上下文列表"}));
  await waitFor(()=>expect(screen.queryByText("正在读取授权…")).not.toBeInTheDocument());
  expect(screen.getByText("回答授权 无")).toBeInTheDocument();
  expect(screen.getByText(/与已选版本不同/)).toBeVisible();
  await user.click(screen.getByRole("button",{name:"核对当前版本 listed"}));
  expect(await screen.findByText("回答授权 listed")).toBeInTheDocument();
  expect(bridge.call.mock.calls.every(([op])=>["machine_contexts_list","document_get","knowledge_get"].includes(op))).toBe(true);
 });
 it("refuses a changed correction pin without borrowing the original permission",async()=>{
  const docs=[document("original"),document("corrected","correction1")];
  fixture(docs);render(<CanonicalAiJourneySpace initialConsumption={snap("original")}/>);const user=userEvent.setup();
  await screen.findByText("回答授权 original");await user.click(screen.getByRole("button",{name:"模拟实际候选读回"}));
  const pick=screen.getByRole("button",{name:"选择纠正候选授权 corrected"});
  await user.click(pick);await screen.findByText("复测授权 corrected");
  docs[1]={...docs[1],content_sha256:"b".repeat(64)};
  await user.click(pick);
  expect(await screen.findByRole("alert")).toHaveTextContent("授权版本或内容已变化");
  expect(screen.getByText("复测授权 无")).toBeInTheDocument();
  expect(screen.getByText("回答授权 original")).toBeInTheDocument();
 });
 it("keeps checking purpose on an incoming pin and stops before a paired retest after a mismatch",async()=>{
  fixture([document("original"),document("corrected","correction1")]);
  render(<CanonicalAiJourneySpace initialConsumption={{...snap("original"),purpose:"不同用途"}} initialRetestConsumption={snap("corrected")}/>);
  expect(await screen.findByRole("alert")).toHaveTextContent("授权版本或内容已变化");
  expect(bridge.call.mock.calls.filter(([op])=>op==="document_get")).toEqual([["document_get",{document_id:"original"}]]);
  expect(bridge.call.mock.calls.some(([op])=>op==="knowledge_get")).toBe(false);
 });
 it("rejects a stale consumption snapshot without guessing another version",async()=>{
  fixture([document("grant1")]);render(<CanonicalAiJourneySpace initialConsumption={{...snap("grant1"),version:1}}/>);
  expect(await screen.findByRole("alert")).toBeInTheDocument();expect(screen.queryByRole("region",{name:"scoped panel"})).not.toBeInTheDocument();
 });
 it("revoked grants leave history readable without new inference authorization",async()=>{
  fixture([document("revoked","k1",{state:"revoked"})]);render(<CanonicalAiJourneySpace initialConsumption={snap("revoked")}/>);
  const view=await screen.findByRole("region",{name:"原知识授权快照"});
  await waitFor(()=>expect(view).toHaveTextContent("已撤回"));
  expect(view).toHaveTextContent("记录范围：回答 / 复测");
  expect(view).not.toHaveTextContent(/本机允许|已授权/);
  expect(await screen.findByText("回答授权 无")).toBeInTheDocument();expect(screen.getByRole("button",{name:"读取既有历史"})).toBeEnabled();expect(bridge.call.mock.calls.some(([op])=>op==="machine_answer")).toBe(false);
 });
 it("expired grant is not a fresh consumption permission",async()=>{
  fixture([document("expired","k1",{expires_at:1})]);render(<CanonicalAiJourneySpace initialConsumption={snap("expired")}/>);
  const view=await screen.findByRole("region",{name:"原知识授权快照"});
  await waitFor(()=>expect(view).toHaveTextContent("已到期"));
  expect(view).not.toHaveTextContent(/本机允许|已授权/);
  expect(await screen.findByText("回答授权 无")).toBeInTheDocument();expect(screen.getByRole("button",{name:"读取既有历史"})).toBeEnabled();
 });
 it("wrong knowledge grant cannot authorize the correction retest",async()=>{
  fixture([document("original"),document("wrong","other")]);render(<CanonicalAiJourneySpace initialConsumption={snap("original")}/>);await screen.findByText("回答授权 original");const user=userEvent.setup();
  await user.click(screen.getByRole("button",{name:"模拟实际候选读回"}));await user.click(screen.getByRole("button",{name:"选择纠正候选授权 wrong"}));
  await waitFor(()=>expect(screen.getByRole("region",{name:"纠正候选授权快照"})).toHaveTextContent("wrong"));expect(screen.getByText("复测授权 无")).toBeInTheDocument();
 });
 it("preserves current selection when the scoped panel owns an unfinished draft",async()=>{
  fixture([document("first"),document("second","k2")]);render(<CanonicalAiJourneySpace initialConsumption={snap("first")}/>);await screen.findByText("回答授权 first");
  act(()=>window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:"panel",dirty:true}})));const user=userEvent.setup();await user.click(screen.getByRole("button",{name:"选择原知识授权 second"}));
  expect(screen.getByText("原知识 k1")).toBeInTheDocument();expect(bridge.call.mock.calls.some(([op,p])=>op==="document_get" && p.document_id==="second")).toBe(false);
 });
 it("late original read cannot overwrite the newer picked authorization",async()=>{
  let resolve!:(v:DocumentDto)=>void;fixture([document("first"),document("second","k2")]);const previous=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>={})=>op==="document_get"&&payload.document_id==="first"?new Promise(done=>{resolve=done;}):previous(op,payload));
  const ui=render(<CanonicalAiJourneySpace initialConsumption={snap("first")}/>);await waitFor(()=>expect(resolve).toBeTypeOf("function"));
  ui.rerender(<CanonicalAiJourneySpace initialConsumption={snap("second")}/>);expect(await screen.findByText("原知识 k2")).toBeInTheDocument();act(()=>resolve(document("first")));await waitFor(()=>expect(screen.getByText("原知识 k2")).toBeInTheDocument());
 });
 it("unknown metadata fails closed and does not strip the saved envelope",async()=>{
  const doc=document("future");(doc.editor_json as {attrs:{archeaxis_context_grant:Record<string,unknown>}}).attrs.archeaxis_context_grant.future=true;
  fixture([doc]);render(<CanonicalAiJourneySpace initialConsumption={snap("future")}/>);expect(await screen.findByRole("alert")).toBeInTheDocument();expect(screen.queryByRole("region",{name:"scoped panel"})).not.toBeInTheDocument();
 });
 it("withholds new inference when current knowledge is no longer accepted while leaving history available",async()=>{
  fixture([document("grant1")]);const previous=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>={})=>op==="knowledge_get"?{knowledge_id:payload.id,body:"stored body",version:"current review version",status:"deprecated"}:previous(op,payload));
  render(<CanonicalAiJourneySpace initialConsumption={snap("grant1")}/>);
  expect(await screen.findByText("回答授权 无")).toBeInTheDocument();expect(screen.getByRole("button",{name:"读取既有历史"})).toBeEnabled();expect(bridge.call.mock.calls.some(([op])=>op==="machine_answer")).toBe(false);
 });
 it("a changed expected grant on revisit invalidates the old UI permission without rerunning a model",async()=>{
  fixture([document("grant1")]);const ui=render(<CanonicalAiJourneySpace initialConsumption={snap("grant1")}/>);await screen.findByText("回答授权 grant1");
  ui.rerender(<CanonicalAiJourneySpace initialConsumption={{...snap("grant1"),version:1}}/>);
  await screen.findByRole("alert");expect(await screen.findByText("回答授权 无")).toBeInTheDocument();
  const view=screen.getByRole("region",{name:"原知识授权快照"});
  expect(view).toHaveTextContent("授权待核对");
  expect(view).not.toHaveTextContent(/本机允许|已授权/);
  expect(screen.getByRole("button",{name:"检查授权是否仍有效"})).toBeEnabled();
 });
  it("does not fall back to a knowledge-only answer on failed asset handoff without explicit cancellation",async()=>{
   fixture([document("first")]);
   const read=bridge.call.getMockImplementation()!;
   bridge.call.mockImplementation((op:string,p:Record<string,unknown>={})=>
     op==="document_get"&&p.document_id==="asset-grant"?Promise.reject(new Error("SIMULATED offline")):read(op,p));
   const user=userEvent.setup();
   const ui=render(<CanonicalAiJourneySpace initialConsumption={snap("first")}/>);
   await screen.findByText("回答授权 first");
   const panel=screen.getByRole("region",{name:"scoped panel"});
   const request={request_id:"asset-request",asset:{document_id:"asset",version:1,content_sha256:hash},
     grant:{document_id:"asset-grant",version:2,content_sha256:hash},purpose:"可选阅读",consumer:"local-machine",operation:"answer"} as const;
   ui.rerender(<CanonicalAiJourneySpace initialConsumption={snap("first")} initialAssetConsumption={request}/>);
   await screen.findByRole("button",{name:"重试回答资产授权"});
   expect(panel).toHaveAttribute("data-answer-hold","true");
   expect(panel).toHaveAttribute("data-retest-hold","false");
   expect(panel).toHaveAttribute("data-asset-scoped","true");
   expect(screen.getByText("附加 AI 资产授权 · 待核对")).toBeVisible();
   await user.click(screen.getByRole("button",{name:"取消回答资产选择"}));
   expect(panel).toHaveAttribute("data-answer-hold","false");
   expect(panel).toHaveAttribute("data-asset-scoped","false");
   expect(panel).toHaveTextContent("回答授权 first");
   expect(bridge.call.mock.calls.every(([op])=>["machine_contexts_list","document_get","knowledge_get"].includes(op))).toBe(true);
  });
  it("binds an explicit retest visit without reloading an earlier original over the user's current choice",async()=>{
   fixture([document("first"),document("second","k2"),document("retest","correction1")]);
   const user=userEvent.setup();
   const ui=render(<CanonicalAiJourneySpace contextSelection={{slot:"original",sequence:1,snapshot:snap("first")}}/>);
   await screen.findByText("回答授权 first");
   await user.click(screen.getByRole("button",{name:"选择原知识授权 second"}));
   await screen.findByText("回答授权 second");
   await user.click(screen.getByRole("button",{name:"模拟实际候选读回"}));
   bridge.call.mockClear();
   ui.rerender(<CanonicalAiJourneySpace contextSelection={{slot:"corrected",sequence:2,snapshot:snap("retest")}}/>);
   expect(await screen.findByText("复测授权 retest")).toBeVisible();
   expect(screen.getByText("回答授权 second")).toBeVisible();
   expect(screen.getByText("原知识 k2")).toBeVisible();
   expect(bridge.call).not.toHaveBeenCalledWith("document_get",{document_id:"first"});
   expect(bridge.call.mock.calls.every(([op])=>["machine_contexts_list","document_get","knowledge_get"].includes(op))).toBe(true);
  });
  it.each(["original","corrected"] as const)("disarms the previous %s grant during a direct read and after its failure",async slot=>{
   const corrected=slot==="corrected";
   fixture([document("first"),document("retest","correction1")]);
   const user=userEvent.setup();
   const ui=render(<CanonicalAiJourneySpace contextSelection={{slot:"original",sequence:1,snapshot:snap("first")}}/>);
   await screen.findByText("回答授权 first");
   if(corrected){
     await user.click(screen.getByRole("button",{name:"模拟实际候选读回"}));
     await user.click(screen.getByRole("button",{name:"选择纠正候选授权 retest"}));
     await screen.findByText("复测授权 retest");
   }
   const prior=bridge.call.getMockImplementation()!;
   let fail!:(error:Error)=>void;
   bridge.call.mockImplementation((op:string,p:Record<string,unknown>={})=>
     op==="document_get"&&p.document_id==="unavailable"?new Promise((_,reject)=>{fail=reject;}):prior(op,p));
   ui.rerender(<CanonicalAiJourneySpace contextSelection={{slot,sequence:2,snapshot:snap("unavailable")}}/>);
   await waitFor(()=>expect(fail).toBeTypeOf("function"));
   const inactive=corrected?"复测授权 无":"回答授权 无";
   expect(screen.getByText(inactive)).toBeVisible();
   await act(async()=>fail(new Error("SIMULATED offline")));
   expect(await screen.findByRole("alert")).toBeVisible();
   expect(screen.getByText(inactive)).toBeVisible();
   expect(screen.getByRole("button",{name:"读取既有历史"})).toBeEnabled();
   if(corrected)expect(screen.getByText("回答授权 first")).toBeVisible();
   expect(bridge.call.mock.calls.every(([op])=>["machine_contexts_list","document_get","knowledge_get"].includes(op))).toBe(true);
  });
  it("offers one active authorization slot per row and an explicit original replacement path",async()=>{
   const docs=[document("original"),document("corrected","correction1"),document("other","k2")];
   fixture(docs);render(<CanonicalAiJourneySpace/>);const user=userEvent.setup();
   await user.click(await screen.findByRole("button",{name:"选择原知识授权 original"}));
   await screen.findByText("回答授权 original");
   expect(screen.getAllByRole("button",{name:/^选择原知识授权 /})).toHaveLength(3);
   expect(screen.queryByRole("button",{name:/^选择纠正候选授权 /})).not.toBeInTheDocument();
   await user.click(screen.getByRole("button",{name:"模拟实际候选读回"}));
   expect(screen.getAllByRole("button",{name:/^选择纠正候选授权 /})).toHaveLength(3);
   expect(screen.queryByRole("button",{name:/^选择原知识授权 /})).not.toBeInTheDocument();
   await user.click(screen.getByRole("button",{name:"选择纠正候选授权 corrected"}));
   await screen.findByText("复测授权 corrected");
   const before=bridge.call.mock.calls.length;
   await user.click(screen.getByRole("button",{name:"更换原知识授权"}));
   expect(screen.getByText(/改选其他原知识会切换当前旅程/)).toBeVisible();
   await user.click(screen.getByRole("button",{name:"取消更换原知识授权"}));
   expect(screen.getByText("回答授权 original")).toBeVisible();
   expect(screen.getByText("复测授权 corrected")).toBeVisible();
   expect(bridge.call).toHaveBeenCalledTimes(before);
   await user.click(screen.getByRole("button",{name:"更换原知识授权"}));
   await user.click(screen.getByRole("button",{name:"选择原知识授权 other"}));
   expect(await screen.findByText("原知识 k2")).toBeVisible();
   expect(await screen.findByText("回答授权 other")).toBeVisible();
   expect(screen.getByText("复测授权 无")).toBeVisible();
   expect(screen.getByRole("button",{name:"读取既有历史"})).toBeEnabled();
   expect(bridge.call.mock.calls.every(([op])=>["machine_contexts_list","document_get","knowledge_get"].includes(op))).toBe(true);
  });
  it.each(["original","corrected"] as const)("preserves both prior slots when a new draft arrives during a %s knowledge read",async which=>{
   const docs=[document("original"),document("corrected","correction1"),document("replacement",which==="original"?"k2":"correction1")];
   fixture(docs);render(<CanonicalAiJourneySpace initialConsumption={snap("original")}/>);const user=userEvent.setup();
   await screen.findByText("回答授权 original");await user.click(screen.getByRole("button",{name:"模拟实际候选读回"}));
   await user.click(screen.getByRole("button",{name:"选择纠正候选授权 corrected"}));await screen.findByText("复测授权 corrected");
   if(which==="original")await user.click(screen.getByRole("button",{name:"更换原知识授权"}));
   const priorRead=bridge.call.getMockImplementation()!;let release!:()=>void;
   bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
    const result=await priorRead(op,p);
    if(op==="knowledge_get"&&p.id===(which==="original"?"k2":"correction1"))await new Promise<void>(done=>{release=done;});
    return result;
   });
   await user.click(screen.getByRole("button",{name:which==="original"?"选择原知识授权 replacement":"选择纠正候选授权 replacement"}));
   await waitFor(()=>expect(release).toBeTypeOf("function"));
   act(()=>window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:"late-draft",dirty:true}})));
   await act(async()=>release());
   expect(screen.getByText("切换授权前请先处理草稿。")).toBeVisible();
   expect(screen.getByText("回答授权 original")).toBeVisible();
   expect(screen.getByText("复测授权 corrected")).toBeVisible();
   expect(screen.getByRole("button",{name:"读取既有历史"})).toBeEnabled();
   expect(bridge.call.mock.calls.every(([op])=>["machine_contexts_list","document_get","knowledge_get"].includes(op))).toBe(true);
  });

  it("ignores a completed selection from an earlier hidden-view owner epoch",async()=>{
   const docs=[document("original"),document("other","k2")];fixture(docs);
   const ui=render(<CanonicalAiJourneySpace initialConsumption={snap("original")}/>);
   const user=userEvent.setup();await screen.findByText("回答授权 original");
   const read=bridge.call.getMockImplementation()!;let release!:()=>void;
   bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
    const value=await read(op,p);
    if(op==="knowledge_get"&&p.id==="k2")await new Promise<void>(done=>{release=done;});
    return value;
   });
   await user.click(await screen.findByRole("button",{name:"选择原知识授权 other"}));await waitFor(()=>expect(release).toBeTypeOf("function"));
   ui.rerender(<CanonicalAiJourneySpace active={false} initialConsumption={snap("original")}/>);
   ui.rerender(<CanonicalAiJourneySpace active initialConsumption={snap("original")}/>);
   await act(async()=>release());
   expect(await screen.findByText("回答授权 original")).toBeVisible();
   expect(screen.getByText("原知识 k1")).toBeVisible();
   expect(screen.queryByText("原知识 k2")).not.toBeInTheDocument();
   expect(bridge.call.mock.calls.every(([op])=>["machine_contexts_list","document_get","knowledge_get"].includes(op))).toBe(true);
  });

});

it("places the one optional asset authorization before answer controls, not after evaluation",async()=>{
 fixture([document("one")]);
 render(<CanonicalAiJourneySpace initialConsumption={snap("one")}/>);
 const answer=await screen.findByRole("region",{name:"scoped panel"});
 expect(answer).toHaveTextContent("回答授权 one");
 const options=screen.getByText("附加 AI 资产授权（可选）");
 expect(options.compareDocumentPosition(answer)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(screen.getAllByText("附加 AI 资产授权（可选）")).toHaveLength(1);
 expect(screen.getByText("找回历史回答与人工评测").closest("details")).not.toHaveAttribute("open");
});

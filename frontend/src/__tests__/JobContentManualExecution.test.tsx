import { webcrypto } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { JobContent } from "../components/JobContent";
import { DiagnosticConsole } from "../components/DiagnosticConsole";
import { resetDiagnostics } from "../presentation/diagnostics";
import { ApiError, type JobAdmissionRefusal } from "../api/client";
import { outputReceipt } from "./fixtures/jobContentCoreFixture";
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const revision="a".repeat(64);const content="真实夹具正文 😀";
function fixture(options:{lost?:boolean;wrongAck?:boolean;state?:string;kind?:string;windows?:unknown[];pipeline?:Record<string,unknown>}={}) {
 let id="",request="",body:Record<string,unknown>={},state=options.state??"succeeded",sends=0;const kind=options.kind??"office";
 const status=()=>({job_id:id,input_ref:"source",kind,state,attempt:1,request_id:request,error:null,attempts:[{attempt:1,request_id:request,state,budget:body,continuation:{new_attempt_eligible_state:["failed","cancelled"].includes(state)}}]});
 bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
  if(op==="capabilities_list")return {};
  if(op==="source_jobs")return {source_id:"source",jobs:id?[status()]:[],jobs_capped:false};
  if(op==="job_enqueue"){id=String((p.body as Record<string,unknown>).job_id);return {job_id:id,state:"queued"};}
  if(op==="job_execute"){request=String(p.request_id);body=p.body as Record<string,unknown>;sends++;if(options.lost&&sends===1)throw new Error("SIMULATED lost ACK");return {job_id:id,request_id:options.wrongAck?"other":request,state:"running",replayed:sends>1};}
  if(op==="job_execution_status"||op==="jobs_get")return status();
  if(op==="job_execution_cancel")return {job_id:id,request_id:request,cancel_requested:true};
  if(op==="job_output")return outputReceipt(p.kind,p.kind==="text"?content:p.kind==="document_structure"?"[]":JSON.stringify({engine:"SIMULATED",engine_version:"fixture",loss_note:"夹具未独立验证识别质量",params:{worker_output:{duration_ms:300000,cues:[],...options.pipeline,...(options.windows?{windows:options.windows[Math.min(sends-1,options.windows.length-1)]}:{})}}}));
  if(op==="job_quality")return {job_id:id,engine:"SIMULATED",engine_version:"fixture",loss_count:0};
  if(op==="source_job_transform")return {source_id:"source",job_id:id,raw_sha256:revision,transform_id:1,content};
  if(op==="knowledge_from_transform")throw new Error("SIMULATED lost candidate ACK");
  throw new Error(`Unexpected ${op}`);
 });
 return {setState:(value:string)=>{state=value;},status};
}
const view=(extra:Record<string,unknown>={})=><JobContent sourceId="source" sourceRevision={revision} name="report.xlsx" {...extra}/>;
describe("SIMULATED manual finite execution boundaries",()=>{
 beforeEach(()=>{resetDiagnostics();bridge.call.mockReset();vi.stubGlobal("crypto",webcrypto);});
 it("executes exactly the selected registered image job once and reopens it read-only",async()=>{
   const id="pdf-original-page-4", row={kind:"image",job_id:id,input_ref:"source",error:null,attempts_capped:false};
   const hooks={verify:vi.fn().mockResolvedValue(undefined),onVerifiedResult:vi.fn()};
   let request:string|undefined;
   const budget={deadline_ms:60000,split:false,words:false};
   const state=()=>request?{...row,state:"succeeded",attempt:1,request_id:request,
     attempts:[{state:"succeeded",attempt:1,request_id:request,budget}]}:
     {...row,state:"queued",attempt:null,request_id:null,attempts:[]};
   bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
     if(op==="capabilities_list")return {};
     if(op==="job_execution_status"||op==="jobs_get")return state();
     if(op==="job_execute"){
       request=String(p.request_id);
       return {job_id:id,request_id:request,state:"running",replayed:false};
     }
     if(op==="job_output")return outputReceipt(p.kind,p.kind==="text"?content:p.kind==="document_structure"?"[]":"{}");
     if(op==="source_job_transform")return {source_id:"source",job_id:id,raw_sha256:revision,transform_id:1,content};
     if(op==="job_quality")return {job_id:id,engine:"SIMULATED",engine_version:"fixture",loss_count:0};
     throw new Error("Unexpected "+op);
   });
   const ui=<JobContent sourceId="source" sourceRevision={revision} name="page.png" pinnedJobId={id} registeredPdfPage={hooks}/>;
   const first=render(ui);
   const button=screen.getByRole("button",{name:"执行此页已登记识别任务"});
   await waitFor(()=>expect(button).toBeEnabled());
   expect(request).toBeUndefined();
   expect(screen.queryByRole("button",{name:"执行真实内容转换"})).toBeNull();
   fireEvent.click(button);
   await waitFor(()=>expect(hooks.onVerifiedResult).toHaveBeenCalledTimes(1));
   expect(request).toMatch(/^read_run_/);
   expect(button).toBeDisabled();
   first.unmount();
   render(ui);
   await waitFor(()=>expect(hooks.onVerifiedResult).toHaveBeenCalledTimes(2));
   expect(screen.getByRole("button",{name:"执行此页已登记识别任务"})).toBeDisabled();
   expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute"||op==="job_enqueue")).toEqual([
     ["job_execute",{job_id:id,request_id:request,body:budget}]
   ]);
   expect(bridge.call.mock.calls.filter(([op])=>op==="job_execution_status").every(([,p])=>p.job_id===id)).toBe(true);
 });

 it("enables beside the frozen request, then explicitly resumes its exact identity",async()=>{
  fixture();const previous=bridge.call.getMockImplementation()!;let disabled=true;
  const row=()=>({capability:"office.structure",enabled:!disabled,enabled_basis:"the workspace's capability record; an absent record means enabled"});
  bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{
   if(op==="capabilities_list")return {capabilities:[row()]};
   if(op==="capability_set_enabled"){expect(p).toEqual({capability:"office.structure",enabled:true});disabled=false;return {capability:row()};}
   if(op==="job_execute"&&disabled){const receipt={schema:"archeaxis.job-admission-refusal/v1",code:"AAK-CAP-001",job_id:p.job_id,request_id:p.request_id,input_ref:"source",kind:"office",capability:"office.structure",budget:p.body,admission_state:"NOT_ADMITTED",request_consumed:false,active_execution:false,enabled:false,same_request_retry_allowed:true} as JobAdmissionRefusal;throw new ApiError(409,"disabled","unavailable",undefined,receipt);}
   return previous(op,p);
  });
  render(view());fireEvent.click(screen.getByRole("button",{name:"执行真实内容转换"}));await screen.findByText(/^已确认上次处理未受理/);
  const first=bridge.call.mock.calls.find(([op])=>op==="job_execute")![1];fireEvent.click(screen.getByRole("button",{name:"启用Office文档结构读取"}));
  await screen.findByText(/该能力已启用，并已重新核对工作区设置/);expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(1);
  expect(bridge.call.mock.calls.filter(([op])=>op==="capabilities_list").length).toBeGreaterThanOrEqual(3);
  fireEvent.click(screen.getByRole("button",{name:"重试上次处理"}));await screen.findByLabelText("Core 提取正文");
  const sends=bridge.call.mock.calls.filter(([op])=>op==="job_execute");expect(sends).toHaveLength(2);expect(sends[1][1]).toEqual(first);expect(bridge.call.mock.calls.filter(([op])=>op==="job_enqueue")).toHaveLength(1);
 });
 it("queued readback cannot unlock a generic permission refusal",async()=>{
  fixture();const previous=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{if(op==="job_execute")throw new ApiError(403,"denied");if(op==="job_execution_status")return {job_id:p.job_id,input_ref:"source",kind:"office",state:"queued",attempt:null,request_id:null,error:null,attempts:[]};return previous(op,p);});
  render(<>{view()}<DiagnosticConsole/></>);fireEvent.click(screen.getByRole("button",{name:"执行真实内容转换"}));await screen.findByText(/处理结果尚未确认/);expect(screen.getByRole("button",{name:"重试上次处理"})).toBeDisabled();expect(screen.queryByRole("button",{name:"启用Office文档结构读取"})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"检查上次处理结果"}));
  await waitFor(()=>expect(screen.getByRole("button",{name:"检查上次处理结果"})).toBeEnabled());
  expect(screen.getByRole("button",{name:"重试上次处理"})).toBeDisabled();
  expect(screen.getByRole("button",{name:"查看诊断：上次处理错误详细信息"})).toBeVisible();
  expect(document.body.textContent).not.toContain("尚未读回冻结执行身份");
  fireEvent.click(screen.getByRole("button",{name:"查看诊断：上次处理错误详细信息"}));
  expect(screen.getByRole("region",{name:"诊断控制台"})).toHaveTextContent("尚未读回冻结执行身份");
 });
 it("claims singleflight before React flush and sends the actual finite request identity",async()=>{
  fixture();render(view());const button=screen.getByRole("button",{name:"执行真实内容转换"});act(()=>{fireEvent.click(button);fireEvent.click(button);});
  await screen.findByLabelText("Core 提取正文");expect(bridge.call.mock.calls.filter(([op])=>op==="job_enqueue")).toHaveLength(1);
  const payload=bridge.call.mock.calls.find(([op])=>op==="job_execute")![1];expect(payload).toMatchObject({job_id:expect.stringMatching(/^read_/),request_id:expect.stringMatching(/^read_run_/),body:{deadline_ms:60000,split:false,words:false}});
  expect(await screen.findByText("转换已完成；请检查下方正文、结构和内容损失说明。")).toBeVisible();
  expect(screen.queryByText(/引擎回执均来自 Core/)).toBeNull();
 });
 it("lost execute ACK freezes all identity, same retry replays and does not enqueue a new job",async()=>{
  fixture({lost:true});render(<>{view()}<DiagnosticConsole/></>);fireEvent.click(screen.getByRole("button",{name:"执行真实内容转换"}));await screen.findByText(/处理结果尚未确认/);
  const original=bridge.call.mock.calls.find(([op])=>op==="job_execute")![1];
  expect(screen.getByText(/单次处理上限 约 1 分 0 秒/)).toBeVisible();
  expect(document.body.textContent).not.toContain(original.request_id);
  expect(document.body.textContent).not.toContain(original.job_id);
  fireEvent.click(screen.getByRole("button",{name:"查看诊断：上次处理错误详细信息"}));
  const selected=screen.getByLabelText("诊断控制台").querySelector('[data-diagnostic-selected] pre')!;
  const payload=JSON.parse(selected.textContent!);
  expect(payload.details??payload).toMatchObject({request_id:original.request_id,deadline_ms:60000,job_id:original.job_id});
  expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(1);
  expect(screen.getByRole("button",{name:"执行真实内容转换"})).toBeDisabled();fireEvent.click(screen.getByRole("button",{name:"重试上次处理"}));await screen.findByLabelText("Core 提取正文");
  const calls=bridge.call.mock.calls.filter(([op])=>op==="job_execute");expect(calls).toHaveLength(2);expect(calls[0][1]).toEqual(calls[1][1]);expect(bridge.call.mock.calls.filter(([op])=>op==="job_enqueue")).toHaveLength(1);
 });
 it("UNKNOWN reconciles without resending execution",async()=>{
  fixture({lost:true});render(view());fireEvent.click(screen.getByRole("button",{name:"执行真实内容转换"}));await screen.findByText(/处理结果尚未确认/);fireEvent.click(screen.getByRole("button",{name:"检查上次处理结果"}));await screen.findByLabelText("Core 提取正文");expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(1);
 });
 it.each([["speech.wav", true], ["speech.mp3", false]])("selects word alignment for a new %s transcription",async(name,words)=>{
  fixture({kind:"transcribe"});
  render(view({name,mediaDurationSeconds:12}));
  fireEvent.click(screen.getByRole("button",{name:"整体执行"}));
  await screen.findByLabelText("Core 提取正文");
  const request=bridge.call.mock.calls.find(([op])=>op==="job_execute")![1];
  expect(request.body).toEqual({deadline_ms:300000,split:false,words});
 });
 it("ASR partial: delivery succeeded but incomplete speech stays partial after reopening",async()=>{
  fixture({kind:"transcribe",pipeline:{processing_status:"partial",alignment_status:"complete",processing_error:{stage:"segment_iteration",error_type:"RuntimeError"}}});
  const props={name:"speech.wav",mediaDurationSeconds:12};
  const mounted=render(view(props));
  fireEvent.click(screen.getByRole("button",{name:"整体执行"}));
  await screen.findByLabelText("Core 提取正文");
  expect(screen.getByRole("status")).toHaveTextContent("转写仅部分完成");
  expect(screen.queryByText(/最近一次成功识别|转换已完成/)).toBeNull();
  mounted.unmount();
  render(view(props));
  await screen.findByLabelText("Core 提取正文");
  expect(screen.getByRole("status")).toHaveTextContent("已读回保存的结果。转写仅部分完成");
  expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(1);
 });
 it("ASR partial: a video pipeline can be incomplete even with a full speech transcript",async()=>{
  fixture({kind:"video",pipeline:{pipeline_state:"partial",processing_status:"complete"}});
  render(view({name:"sample.mp4",mediaDurationSeconds:12}));
  fireEvent.click(screen.getByRole("button",{name:"整体执行"}));
  await screen.findByLabelText("Core 提取正文");
  expect(screen.getByRole("status")).toHaveTextContent("视频处理仅部分完成");
 });
 it("ASR partial: zero complete windows keep yielded text and stop automatic rounds",async()=>{
  fixture({kind:"transcribe",pipeline:{processing_status:"partial"},windows:[
   {status:"partial",windows_expected:2,windows_present:0,windows_missing:[0,1],windows_resumed:[]},
  ]});
  render(view({name:"recording.wav",mediaDurationSeconds:280}));
  fireEvent.click(screen.getByRole("button",{name:/切分执行/}));
  await screen.findByLabelText("Core 提取正文");
  expect(screen.getByRole("status")).toHaveTextContent("尚无完整转写的分段");
  expect(screen.getAllByText(/正文可能包含未完成分段的文字/)[0]).toHaveTextContent("0 / 2");
  expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(1);
 });
 it("wrong ACK cannot settle a request or publish output",async()=>{
  fixture({wrongAck:true});render(view());fireEvent.click(screen.getByRole("button",{name:"执行真实内容转换"}));await screen.findByText(/处理结果尚未确认/);expect(screen.queryByLabelText("Core 提取正文")).toBeNull();expect(bridge.call.mock.calls.some(([op])=>op==="job_output")).toBe(false);
 });
 it.each(["source","request","kind","budget"])("wrong %s readback cannot settle the frozen request",async(field)=>{
  fixture();const previous=bridge.call.getMockImplementation()!;bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{const result=await previous(op,p);if(op!=="job_execution_status")return result;if(field==="budget")return {...result,attempts:[{...result.attempts[0],budget:{...result.attempts[0].budget,deadline_ms:1}}]};return {...result,...(field==="source"?{input_ref:"other"}:field==="request"?{request_id:"other"}:{kind:"text"})};});render(view());fireEvent.click(screen.getByRole("button",{name:"执行真实内容转换"}));await screen.findByText(/处理结果尚未确认/);expect(screen.queryByLabelText("Core 提取正文")).toBeNull();expect(bridge.call.mock.calls.some(([op])=>op==="job_output")).toBe(false);
 });
 it("cancel 202 is pending and actual success wins the cancellation race",async()=>{
  const f=fixture({state:"running"});render(view());fireEvent.click(screen.getByRole("button",{name:"执行真实内容转换"}));await waitFor(()=>expect(bridge.call.mock.calls.some(([op])=>op==="job_execution_status")).toBe(true));
  fireEvent.click(screen.getByRole("button",{name:"请求取消当前转换"}));await screen.findByText(/尚未确认取消/);expect(screen.queryByLabelText("Core 提取正文")).toBeNull();
  const execution=bridge.call.mock.calls.find(([op])=>op==="job_execute")![1];expect(bridge.call).toHaveBeenCalledWith("job_execution_cancel",{job_id:execution.job_id,request_id:execution.request_id});f.setState("succeeded");await screen.findByLabelText("Core 提取正文");
 });
 it("split success without a window record never creates the next job",async()=>{
  fixture({kind:"transcribe"});render(view({name:"recording.wav",mediaDurationSeconds:300}));fireEvent.click(screen.getByRole("button",{name:/切分执行/}));await screen.findByText(/分段记录未提供/);expect(bridge.call.mock.calls.filter(([op])=>op==="job_enqueue")).toHaveLength(1);expect(screen.getByRole("button",{name:/切分执行/})).toBeDisabled();
  expect(screen.getByText("检查完成的分段后，会按既有计划继续下一轮处理；已完成的分段会复用。")).toBeVisible();
 });
 it("split valid partial windows preserve WAV word alignment and reuse completion evidence",async()=>{
  fixture({kind:"transcribe",windows:[{status:"partial",windows_expected:2,windows_present:1,windows_missing:[1],windows_resumed:[]},{status:"complete",windows_expected:2,windows_present:2,windows_missing:[],windows_resumed:[0]}]});render(view({name:"recording.wav",mediaDurationSeconds:300}));fireEvent.click(screen.getByRole("button",{name:/切分执行/}));await screen.findByText(/分段转写已完成/);const calls=bridge.call.mock.calls.filter(([op])=>op==="job_execute");expect(calls).toHaveLength(2);expect(calls[0][1].request_id).not.toBe(calls[1][1].request_id);for(const [,request] of calls)expect(request.body).toEqual({deadline_ms:300000,split:true,words:true});expect(screen.getAllByText(/本次复用了 1 段/).length).toBeGreaterThan(0);
 });
 it("candidate text and UNKNOWN candidate write stay dirty and retain their input",async()=>{
  fixture();const dirty=vi.fn();render(view({onDirtyChange:dirty}));fireEvent.click(screen.getByRole("button",{name:"执行真实内容转换"}));await screen.findByLabelText("Core 提取正文");
  fireEvent.select(screen.getByLabelText("选择实际引文"),{target:{selectionStart:0,selectionEnd:2}});fireEvent.change(screen.getByLabelText("知识候选正文"),{target:{value:"独立人类草稿"}});expect(dirty).toHaveBeenLastCalledWith(true);
  fireEvent.click(screen.getByRole("button",{name:"创建知识候选"}));await screen.findByText(/知识候选创建未确认/);expect(screen.getByLabelText("知识候选正文")).toHaveValue("独立人类草稿");expect(dirty).toHaveBeenLastCalledWith(true);
 });
 it("old execute ACK cannot overwrite another source or publish after unmount",async()=>{
  fixture();const previous=bridge.call.getMockImplementation()!;let resolve!:(v:unknown)=>void;
  bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>op==="job_execute"?new Promise(r=>{resolve=r;}):previous(op,p));const rendered=render(view());fireEvent.click(screen.getByRole("button",{name:"执行真实内容转换"}));await waitFor(()=>expect(resolve).toBeDefined());rendered.unmount();await act(async()=>resolve({job_id:"wrong",request_id:"wrong",state:"succeeded",replayed:false}));expect(bridge.call.mock.calls.some(([op])=>op==="job_output")).toBe(false);
 });
});

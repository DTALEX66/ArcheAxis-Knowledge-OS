import {directoryFixture, ORIGINAL_TEST_SCOPE} from "../test/originalDirectoryFixture";
import { beforeEach,describe,expect,it,vi } from "vitest";
import { render,screen,waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CoreWorkingStateSession,type PendingJob,type WorkingRead,type WorkingTransport } from "../presentation/coreWorkingState";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";
import { JobContent } from "../components/JobContent";
import { FolderIngest } from "../components/FolderIngest";
import { DiagnosticConsole } from "../components/DiagnosticConsole";
import { resetDiagnostics } from "../presentation/diagnostics";
import { BoundedJobPanel } from "../components/BoundedJobPanel";
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const hash="a".repeat(64);
function fixture(surface:PendingJob["surface"]){
 const entry:PendingJob={source_id:"source",source_revision:hash,job_id:"original_job",request_id:"original_request",kind:"text",body:{deadline_ms:surface==="folder"?90000:60000,split:false,words:false},surface,mode:"single",origin_restore_epoch:"initial",relative:surface==="folder"?"owned.txt":null};
 let server:WorkingRead={schema:"archeaxis.ui-working-state/v1",workspace_id:"b".repeat(32),restore_epoch:"initial",state_revision:1,state:{drafts:{},opened_documents:[],active_document:null,page_id:"03",pending_original:null,pending_jobs:{original_request:entry}},draft_digests:{},pending_document_id:null,recovery_candidates:null,recovery_requires_confirmation:false};
 const transport:WorkingTransport={read:async()=>structuredClone(server),write:async req=>{server={...server,state:structuredClone(req.state),state_revision:server.state_revision+1};return structuredClone(server);},clearSaved:async()=>{throw new Error("unused");},clearJob:async()=>{throw new Error("no terminal proof");},recover:async()=>{throw new Error("unused");}};
 return {entry,transport,get:()=>structuredClone(server)};
}
describe("SIMULATED real components rehydrate exact Core journal without automatic work",()=>{
 beforeEach(()=>{resetDiagnostics();bridge.call.mockReset();bridge.call.mockImplementation(async(op:string,payload?: Record<string,unknown>)=>{
  if(op==="capabilities_list")return {};
  if(op==="ui_state_read")return ORIGINAL_TEST_SCOPE;
  if(op==="personal_resources_query")return directoryFixture([{source_id:"source",sha256:hash,original_name:"owned.txt"}],payload);
  if(op==="sources_list")return {sources:[{source_id:"source",source_revision:hash,sha256:hash,original_name:"owned.txt",imported_at:"SIMULATED"}]};
  if(op==="source_jobs")return {source_id:"source",jobs:[{job_id:"original_job",input_ref:"source",kind:"text",state:"queued"}],jobs_capped:false};
  if(op==="jobs_get"||op==="job_execution_status")return {job_id:"original_job",input_ref:"source",kind:"text",state:"queued",request_id:null,attempt:null,error:null,attempts:[],attempts_capped:false};
  if(op==="job_enqueue")return {job_id:"original_job",state:"queued"};
  if(op==="job_execute")throw new Error("SIMULATED lost execution ACK");
  throw new Error("unexpected "+op);
 });});
 it.each(["manual","folder","bounded"] as const)("%s remount and new App session recover same job/request/source/kind/budget before explicit retry",async(surface)=>{
  const f=fixture(surface);const user=userEvent.setup();
  const component=()=>surface==="manual"?<JobContent sourceId="source" sourceRevision={hash} name="owned.txt"/>:surface==="folder"?<FolderIngest/>:<BoundedJobPanel command={bridge.call} pollMs={60000}/>;
  async function mount(){const session=new CoreWorkingStateSession(f.transport);await session.load();return render(<CoreWorkingStateProvider session={session}>{component()}</CoreWorkingStateProvider>);}
  let view=await mount();await user.click(screen.getByRole("button",{name:"恢复处理任务 1"}));
  await screen.findByRole("button",{name:surface==="bounded"?"同请求重试":"重试上次处理"});
  expect(f.get().state.pending_jobs).toEqual({original_request:f.entry});
  expect(bridge.call.mock.calls.some(([op])=>["job_execute","job_enqueue","capability_set_enabled"].includes(op))).toBe(false);
  view.unmount();view=await mount();await user.click(screen.getByRole("button",{name:"恢复处理任务 1"}));
  const retry=surface==="bounded"?"同请求重试":"重试上次处理";
  await user.click(await screen.findByRole("button",{name:retry}));
  await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(1));
  const sent=bridge.call.mock.calls.find(([op])=>op==="job_execute")![1];
  expect(sent).toEqual({job_id:f.entry.job_id,request_id:f.entry.request_id,body:f.entry.body});
  expect(bridge.call.mock.calls.some(([op])=>op==="capability_set_enabled")).toBe(false);
  view.unmount();
 });

 it.each(["manual","folder","bounded"] as const)("bounded fresh selection protects the %s-owned job and explicitly restores its original request",async(surface)=>{
  const f=fixture(surface),session=new CoreWorkingStateSession(f.transport),user=userEvent.setup();
  const write=vi.spyOn(f.transport,"write");await session.load();
  const view=render(<><CoreWorkingStateProvider session={session}><BoundedJobPanel command={bridge.call} pollMs={60000}/></CoreWorkingStateProvider><DiagnosticConsole/></>);
  await user.selectOptions(await screen.findByLabelText("已保存来源"),"source");
  await waitFor(()=>expect(Array.from((screen.getByLabelText("来源任务") as HTMLSelectElement).options).map(option=>option.value)).toContain("original_job"));
  await user.selectOptions(screen.getByLabelText("来源任务"),"original_job");
  const fresh=await screen.findByRole("button",{name:"执行已保存任务"});
  await user.click(await screen.findByRole("button",{name:"查看诊断：任务状态与保存进度详细信息"}));
  expect(JSON.parse(screen.getByLabelText("诊断控制台").querySelector("details[open] pre")!.textContent!)).toMatchObject({state:"queued",job_id:"original_job",input_ref:"source"});
  await user.clear(screen.getByLabelText("最长等待时间（毫秒）"));await user.type(screen.getByLabelText("最长等待时间（毫秒）"),"1000");
  expect(fresh).toBeDisabled();await user.click(fresh);
  expect(write).not.toHaveBeenCalled();expect(session.getSnapshot().state.pending_jobs).toEqual({original_request:f.entry});
  expect(bridge.call.mock.calls.some(([op])=>op==="job_execute")).toBe(false);
  await user.click(screen.getByRole("button",{name:"恢复处理任务 1"}));
  expect(bridge.call.mock.calls.some(([op])=>op==="job_execute")).toBe(false);
  await user.click(await screen.findByRole("button",{name:"同请求重试"}));
  await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="job_execute")).toHaveLength(1));
  expect(bridge.call.mock.calls.find(([op])=>op==="job_execute")![1]).toEqual({job_id:f.entry.job_id,request_id:f.entry.request_id,body:f.entry.body});
  expect(session.getSnapshot().state.pending_jobs).toEqual({original_request:f.entry});
  expect(f.get().state.pending_jobs).toEqual({original_request:f.entry});
  view.unmount();
 });

 it("reads an already cleared terminal job repeatedly and still rejects a changed request",async()=>{
  const f=fixture("bounded");
  const clear=vi.spyOn(f.transport,"clearJob").mockImplementation(async req=>{
    expect(req.request_id).toBe(f.entry.request_id);
    const next=f.get(); delete next.state.pending_jobs; next.state_revision++;
    return next;
  });
  const original=bridge.call.getMockImplementation()!;
  let id=f.entry.request_id;
  bridge.call.mockImplementation(async(op,payload)=>{
    if(op==="jobs_get"||op==="job_execution_status") return {
      job_id:f.entry.job_id,input_ref:f.entry.source_id,kind:f.entry.kind,request_id:id,
      state:"succeeded",attempt:1,error:null,attempts_capped:false,
      attempts:[{attempt:1,state:"succeeded",request_id:id,budget:f.entry.body}],
    };
    return original(op,payload);
  });
  const session=new CoreWorkingStateSession(f.transport);
  await session.load();
  const user=userEvent.setup();
  render(<CoreWorkingStateProvider session={session}><BoundedJobPanel command={bridge.call} pollMs={60000}/></CoreWorkingStateProvider>);
  await user.click(await screen.findByRole("button",{name:"恢复处理任务 1"}));
  await waitFor(()=>expect(session.getSnapshot().state.pending_jobs).toBeUndefined());
  const refresh=screen.getByRole("button",{name:"刷新实际状态"});
  await user.click(refresh); await user.click(refresh);
  expect(screen.getByLabelText("来源任务")).toHaveDisplayValue("文字解析 · 已完成");
  expect(screen.queryByText(/任务状态暂时无法确认/)).not.toBeInTheDocument();
  id="other_request";
  await user.click(refresh);
  expect(await screen.findByText(/任务状态暂时无法确认/)).toBeVisible();
  expect(clear).toHaveBeenCalledTimes(1);
  expect(bridge.call.mock.calls.some(([op])=>op==="job_execute")).toBe(false);
 });
});

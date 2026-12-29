import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi, beforeEach, afterEach } from "vitest";
import { type ReactNode } from "react";
import userEvent from "@testing-library/user-event";
import { coreCommand } from "../api/core";
import { FUTURE_SLOTS } from "../api/generated/future-slot-projection";
import { CAPABILITY_ENABLED_BASIS } from "../api/capabilitySettings";
import { CoreWorkingStateSession, type WorkingRead } from "../presentation/coreWorkingState";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";
import * as contract from "../presentation/futureHostSlot";
import { FutureHostBoundary, resolveFutureHostBoundary, useFutureHostReadBasis, fixedDocumentObject, libraryDirectoryObject, receiptHostObject, settingsHostObject } from "../components/FutureHostBoundary";
import { CanonicalResourcesSpace } from "../spaces/CanonicalResourcesSpace";
import { CanonicalMachineReceiptsSpace } from "../spaces/CanonicalMachineReceiptsSpace";

vi.mock("../api/core",()=>({coreCommand:vi.fn()}));
const bridge={call:vi.mocked(coreCommand)};
const read:WorkingRead={schema:"archeaxis.ui-working-state/v1",workspace_id:"a".repeat(32),restore_epoch:"initial",state_revision:0,state:{drafts:{},opened_documents:[],active_document:null,page_id:null,pending_original:null},draft_digests:{},pending_document_id:null,recovery_candidates:null,recovery_requires_confirmation:false};
const scope={workspaceId:read.workspace_id,restoreEpoch:read.restore_epoch};
async function session(){
 const get=vi.fn(async()=>structuredClone(read));
 const state=new CoreWorkingStateSession({read:get,write:get,clearSaved:get,recover:get});await state.load();
 return {state,get};
}
const wrap=(state:CoreWorkingStateSession)=>({children}:{children:ReactNode})=><CoreWorkingStateProvider session={state}>{children}</CoreWorkingStateProvider>;
beforeEach(() => { bridge.call.mockReset(); });
afterEach(()=>vi.restoreAllMocks());
const fixed={document_id:"doc-a",version:2,content_sha256:"c".repeat(64)};
const row=(id:string)=>({task_id:id,principal:"machine",conditions:JSON.stringify({question:id}),model_version:"fixture/model",scope:"runtime.answer",outcome:"unmeasured",knowledge_version:"knowledge@v1",method_version:null,tool_version:null,failure:null,retest_of:null,recorded_at:"2026-10-10"});

it("narrows a shared research host to one matching reservation without accepting a foreign slot",()=>{
 const spy=vi.spyOn(contract,"reserveFutureHostSlot");
 const props={page:"P05",anchor:"research.notes",active:true,scope,object:fixedDocumentObject("research-topic",fixed),objectScope:scope} as const;
 expect(resolveFutureHostBoundary({...props,slot:"research.reviewProtocol"},1)).toEqual([]);
 expect(spy).not.toHaveBeenCalled();
 for(const slot of ["research.methodRecord","research.simulationAdapter"] as const){
   const result=resolveFutureHostBoundary({...props,slot},1);
   expect(result).toHaveLength(1);
   expect(result[0]).toMatchObject({authorized:false,renderSlot:false,uiActionAllowed:false});
 }
 expect(spy.mock.calls.map(([key])=>key)).toEqual(["research.methodRecord","research.simulationAdapter"]);
 expect(bridge.call).not.toHaveBeenCalled();
});

it("actual null React boundaries reach all 26 exact reservations once per active canonical anchor, never hidden/foreign anchors",()=>{
 const spy=vi.spyOn(contract,"reserveFutureHostSlot");
 const anchors=new Map(FUTURE_SLOTS.map(plan=>{const anchor=contract.futureHostContract(plan.slot)!.binding.anchor;return [plan.landing_page+":"+anchor,{page:plan.landing_page,anchor}];}));
 const {container,rerender}=render(<>{[...anchors.values()].map(p=><FutureHostBoundary key={p.anchor} {...p} active scope={scope} object={null} objectScope={null}/>)}</>);
 expect(container.childNodes).toHaveLength(0);
 expect(spy.mock.calls.map(([id])=>id).sort()).toEqual(FUTURE_SLOTS.map(x=>x.slot).sort());
 expect(spy.mock.results.every(x=>!x.value?.renderSlot&&!x.value?.authorized&&!x.value?.uiActionAllowed)).toBe(true);
 spy.mockClear();
 rerender(<>{[...anchors.values()].map(p=><FutureHostBoundary key={p.anchor} {...p} active={false} scope={scope} object={null} objectScope={null}/>)}</>);
 expect(spy).not.toHaveBeenCalled();expect(container.childNodes).toHaveLength(0);
 expect(resolveFutureHostBoundary({page:"P17",anchor:"research.tools",active:true,scope,object:null,objectScope:null},100)).toEqual([]);
});
it("preserves object read scope independently of current workspace and rejects stale late completions",async()=>{
 const {state,get}=await session();const {result}=renderHook(useFutureHostReadBasis,{wrapper:wrap(state)});
 const a={},b={},begin=result.current.capture();
 expect(begin.scope).toEqual(scope);
 result.current.remember(a,begin);expect(result.current.scopeOf(a)).toEqual(scope);
 act(()=>window.dispatchEvent(new Event("workspace-restore-start")));
 expect(result.current.scope).toBeNull();
 expect(result.current.scopeOf(a)).toBeNull();
 result.current.remember(b,begin);expect(result.current.scopeOf(b)).toBeNull();
 act(()=>window.dispatchEvent(new Event("workspace-restore-finish")));
 result.current.remember(b,begin);expect(result.current.scopeOf(b)).toBeNull();
 expect(result.current.scope).toEqual(scope);expect(get).toHaveBeenCalledTimes(1);
 const port={page:"P05",anchor:"research.publicLookup" as const,active:true,scope,object:fixedDocumentObject("research-topic",fixed),objectScope:{...scope,restoreEpoch:"earlier"}};
 expect(resolveFutureHostBoundary(port,100)[0]).toMatchObject({contextState:"scope-stale",authorized:false,renderSlot:false});
 expect(resolveFutureHostBoundary({...port,objectScope:null},100)[0]).toMatchObject({contextState:"scope-unbound",authorized:false});
 expect(resolveFutureHostBoundary({...port,objectScope:scope},100)[0]).toMatchObject({contextState:"fixed-object",permissionObservation:"not-read",authorized:false,renderSlot:false});
});
it("keeps directory-declared version, model revision, and historical receipt input versions distinct",()=>{
 const listed=libraryDirectoryObject({...fixed,title:"f",source_id:null,source_revision:null});
 expect(listed).toMatchObject({kind:"document",id:fixed.document_id,version:{state:"not-read"},readFacts:{declaredRevision:"2",declaredSha256:fixed.content_sha256}});
 expect(settingsHostObject(scope,0)).toEqual({kind:"workspace-settings",id:scope.workspaceId,version:{state:"fixed",revision:"0"}});
 expect(receiptHostObject({state:"unconfirmed",currentAuthorization:"not-read"})).toBeNull();
});
it("P15 actual selected source changes reservation targets, readback switch remains separate from grants, hidden tab and parked view do not call",async()=>{
 const {state,get}=await session();const spy=vi.spyOn(contract,"reserveFutureHostSlot"),user=userEvent.setup();
 bridge.call.mockImplementation(async(op)=> (op==="capabilities_list"?{capabilities:[{capability:"media.transcribe",enabled:true,enabled_basis:CAPABILITY_ENABLED_BASIS,health:"handshake_ready"}]}:op==="documents_list"?{documents:[],snapshot_count:0,next_cursor:null}:Promise.reject(new Error(op))) as never);
 const tree=(active:boolean)=><CoreWorkingStateProvider session={state}><CanonicalResourcesSpace futureHostActive={active}/></CoreWorkingStateProvider>;
 const view=render(tree(true));await screen.findByText(/已读取 1 项能力状态/);
 const list=screen.getByRole("list",{name:"来源列表"});
 const filter=screen.getByRole("textbox",{name:"查找资源"});
 fireEvent.change(filter,{target:{value:"faster-whisper"}});
 const first=within(list).getByRole("button",{name:/faster-whisper/i});
 spy.mockClear();fireEvent.click(first);
 expect(spy.mock.calls.slice(-6).map(([,c])=>c.object?.id)).toEqual(Array(6).fill("fasterwhisper"));
 expect(spy.mock.calls.slice(-6).every(([,c])=>c.scope?.workspaceId===scope.workspaceId&&c.objectScope?.restoreEpoch===scope.restoreEpoch&&c.object?.version.state==="not-read"&&c.workspaceSetting==="confirmed-enabled")).toBe(true);
 expect(spy.mock.results.slice(-6).every(r=>r.value?.permissionObservation==="not-read"&&r.value?.authorized===false&&r.value?.renderSlot===false)).toBe(true);
 fireEvent.change(filter,{target:{value:"FFmpeg"}});
 fireEvent.click(within(list).getByRole("button",{name:/FFmpeg/i}));
 expect(spy.mock.calls.slice(-6).every(([,c])=>c.object?.id==="ffmpeg")).toBe(true);
 const before=view.container.innerHTML;expect(bridge.call.mock.calls).toEqual([["capabilities_list"]]);spy.mockClear();view.rerender(tree(false));
 expect(spy).not.toHaveBeenCalled();expect(view.container.innerHTML).toBe(before);expect(bridge.call.mock.calls).toEqual([["capabilities_list"]]);
 view.rerender(tree(true));spy.mockClear();await user.click(screen.getByRole("tab",{name:"学科模板"}));
 expect(spy).not.toHaveBeenCalled();await waitFor(()=>expect(bridge.call.mock.calls).toEqual([["capabilities_list"],["documents_list",{}],["capabilities_list"]]));expect(get).toHaveBeenCalledTimes(1);
});
it("P22 actual receipt select/switch/close uses original read-only proof and adds no DOM, commands or current grants",async()=>{
 const {state,get}=await session();const spy=vi.spyOn(contract,"reserveFutureHostSlot");
 bridge.call.mockImplementation(async(op,p)=> (op==="machine_tasks_list"?{items:[row("a"),row("b")],next_cursor:null}:op==="machine_task_get"?row((p as {task_id:string}).task_id):Promise.reject(new Error(op))) as never);
 const tree=(active:boolean)=><CoreWorkingStateProvider session={state}><CanonicalMachineReceiptsSpace futureHostActive={active}/></CoreWorkingStateProvider>;
 const view=render(tree(true));const first=await screen.findByRole("button",{name:"AI 回答 1 · 未测评"});
 spy.mockClear();fireEvent.click(first);
 await waitFor(()=>expect(spy.mock.calls.some(([id,c])=>id==="job.receiptView"&&c.object?.id==="a")).toBe(true));
 const a=spy.mock.calls.at(-1)![1];expect(a).toMatchObject({scope,objectScope:scope,object:{kind:"task-receipt",id:"a",version:{state:"not-read"},readFacts:{kind:"historical-receipt",versions:{knowledge_version:"knowledge@v1",model_version:"fixture/model"}}},permission:{state:"not-read"}});
 expect(spy.mock.results.at(-1)!.value).toMatchObject({authorized:false,renderSlot:false});
 fireEvent.click(screen.getByRole("button",{name:"AI 回答 2 · 未测评"}));
 await waitFor(()=>expect(spy.mock.calls.at(-1)?.[1].object?.id).toBe("b"));
 const before=view.container.innerHTML;spy.mockClear();view.rerender(tree(false));
 expect(spy).not.toHaveBeenCalled();expect(view.container.innerHTML).toBe(before);
 view.rerender(tree(true));spy.mockClear();fireEvent.click(screen.getByRole("button",{name:"关闭任务详情"}));
 expect(spy).not.toHaveBeenCalled();
 // Reading AI receipts must not fetch the processing tab's source directory.
 expect(bridge.call.mock.calls).toEqual([
  ["machine_tasks_list",{}],
  ["machine_task_get",{task_id:"a"}],
  ["machine_task_get",{task_id:"b"}],
 ]);
 expect(get).toHaveBeenCalledTimes(1);
});

import { expectNoUnsavedDraftDialog, stayWithUnsavedDraft } from "../test/unsavedDraftDialog";
import {act,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {webcrypto} from "node:crypto";
import {getRecoveryStatus} from "../api/workspace";
import {verifyCanonicalCore} from "../api/core";
import {App} from "../app/App";
import type {WorkingRead,WorkingState} from "../presentation/coreWorkingState";
import {useState} from "react";
vi.mock("../spaces/CanonicalAiJourneySpace",()=>({CanonicalAiJourneySpace:({onOpenReceipts}:{onOpenReceipts:(id:string)=>void})=>{
  const [request,setRequest]=useState("frozen-request-exact");
  return <><input aria-label="SIMULATED retained machine request" value={request} onChange={event=>setRequest(event.target.value)}/><button onClick={()=>onOpenReceipts("task-exact")}>SIMULATED read journey receipt</button></>;
}}));
// A deterministic owner action isolates the real shell, the draft guard and
// the parked Dock DOM. No resource or authorization is claimed by this fixture.
vi.mock("../spaces/PersonalAssetsSpace",()=>({PersonalAssetsSpace:({onOpenPage}:{onOpenPage:(id:string)=>void})=>
  <section><h1>我的资源</h1><input aria-label="模拟资源筛选" defaultValue="课程"/>
    <button onClick={()=>onOpenPage("03")}>模拟进入资料阅读</button></section>}));
const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call,verifyCanonicalCore:vi.fn().mockResolvedValue({})}));
vi.mock("../api/workspace",async original=>({...await original<typeof import("../api/workspace")>(),getRecoveryStatus:vi.fn().mockResolvedValue({state:"ready",safe_mode:false,backend_available:true,message:"SIMULATED ready",backups:[],external_dev:false})}));
const empty=():WorkingState=>({drafts:{},opened_documents:[],active_document:null,page_id:null,pending_original:null});
let read:WorkingRead,release!:(value:WorkingRead)=>void;
beforeEach(()=>{vi.mocked(getRecoveryStatus).mockResolvedValue({state:"ready",safe_mode:false,backend_available:true,message:"SIMULATED ready",backups:[],external_dev:false});vi.mocked(verifyCanonicalCore).mockResolvedValue(undefined);vi.stubGlobal("crypto",webcrypto);window.__TAURI__={core:{invoke:vi.fn()}};window.location.hash="#page=03";bridge.call.mockReset();read={schema:"archeaxis.ui-working-state/v1",workspace_id:"a".repeat(32),restore_epoch:"initial",state_revision:0,state:empty(),draft_digests:{},pending_document_id:null,recovery_candidates:null,recovery_requires_confirmation:false};
bridge.call.mockImplementation(async(op:string,p:{body?:{state:WorkingState}}={})=>{if(op==="ui_state_read")return structuredClone(read);if(op==="ui_state_write")return new Promise<WorkingRead>(resolve=>{release=value=>resolve(value);read={...read,state_revision:read.state_revision+1,state:structuredClone(p.body!.state)};});if(op==="sources_list")return {sources:[]};if(op==="documents_list")return {documents:[],next_cursor:null,snapshot_count:0};return {};});});
afterEach(()=>{delete window.__TAURI__;vi.unstubAllGlobals();vi.restoreAllMocks();});
it("SIMULATED restore notice exposes separate machine and review candidates without dispatch",async()=>{
  read.recovery_requires_confirmation=true;read.recovery_candidates={...empty(),pending_machine:{machine:{journal_id:"machine",owner_knowledge_id:"k1",operation:"answer",origin_restore_epoch:"initial",body:{knowledge_id:"k1",question:"Synthetic retained request",max_tokens:2048,timeout_s:120,client_request_id:"machine"}}},pending_reviews:{event:{item_key:"item",client_event_id:"event",origin_restore_epoch:"initial",body:{item_key:"item",client_event_id:"event",answer:"Synthetic retained review",assessment_id:"assessment",knowledge_version:"v1",correct:true,rating:3}}}};
  render(<App/>);
  await screen.findByText(/1 个 AI 任务、1 个复习任务/);
  expect(screen.queryByText(/0 份|0 个|工作进度已保存/)).toBeNull();
  expect(screen.queryByText("预览待恢复草稿")).toBeNull();
  expect(screen.getByRole("button",{name:"保留恢复候选"})).toBeEnabled();
  expect(screen.getByRole("button",{name:"丢弃恢复候选"})).toBeDisabled();
  expect(bridge.call.mock.calls.every(([op])=>op!=="machine_answer"&&op!=="machine_retest"&&op!=="learning_review"&&op!=="ui_state_recover")).toBe(true);
});
it("SIMULATED App guards leaving when only a frozen review is pending",async()=>{
  read.state.pending_reviews={event:{item_key:"item",client_event_id:"event",origin_restore_epoch:"initial",body:{item_key:"item",client_event_id:"event",answer:"retained",assessment_id:"assessment",knowledge_version:"v1",correct:true,rating:3}}};
  const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);render(<App/>);
  await waitFor(()=>expect(bridge.call.mock.calls.some(([op])=>op==="ui_state_write")).toBe(true));
  confirm.mockClear();
  fireEvent.click(within(screen.getByRole("navigation",{name:"工作区入口"})).getByRole("button",{name:"资料库"}));
  stayWithUnsavedDraft();expect(confirm).not.toHaveBeenCalled();expect(window.location.hash).toBe("#page=03");
});
it("SIMULATED App guards an unsubmitted learning draft even outside the learning page",async()=>{
  read.state.learning_drafts={assessment:{item_key:"item",assessment_id:"assessment",knowledge_version:"v1",answer:"retained learning answer",checked_correct:null,rating:null,answer_revealed:false}};
  const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);render(<App/>);
  await waitFor(()=>expect(bridge.call.mock.calls.some(([op])=>op==="ui_state_write")).toBe(true));confirm.mockClear();
  fireEvent.click(within(screen.getByRole("navigation",{name:"工作区入口"})).getByRole("button",{name:"资料库"}));
  stayWithUnsavedDraft();expect(confirm).not.toHaveBeenCalled();expect(window.location.hash).toBe("#page=03");
});
it("SIMULATED restore notice lists learning drafts without applying or submitting them",async()=>{
  read.recovery_requires_confirmation=true;read.recovery_candidates={...empty(),learning_drafts:{assessment:{item_key:"retained-item",assessment_id:"assessment",knowledge_version:"v1",answer:"answer",checked_correct:null,rating:null,answer_revealed:false}}};
  render(<App/>);await screen.findByText("待恢复内容包括 1 份学习草稿。");fireEvent.click(screen.getByText("预览待恢复草稿"));expect(screen.getByText("学习草稿 1：answer")).toBeVisible();expect(screen.queryByText("retained-item · v1")).not.toBeInTheDocument();
  expect(bridge.call.mock.calls.some(([op])=>op==="learning_review"||op==="ui_state_recover")).toBe(false);
});
it("SIMULATED mounted App retains a dirty AI journey across receipt panels and still guards leaving",async()=>{
  window.location.hash="#page=14";read.state.page_id="14";
  const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
  render(<App/>);
  const request=await screen.findByLabelText("SIMULATED retained machine request");
  fireEvent.change(request,{target:{value:"uncertain-request-retained"}});
  act(()=>window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:"machine-answer",dirty:true}})));
  confirm.mockClear();
  fireEvent.click(screen.getByRole("button",{name:"SIMULATED read journey receipt"}));
  await waitFor(()=>expect(window.location.hash).toBe("#page=22"));
  expectNoUnsavedDraftDialog();expect(confirm).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"返回纠正与复测"}));
  await waitFor(()=>expect(window.location.hash).toBe("#page=14"));
  expect(screen.getByLabelText("SIMULATED retained machine request")).toBe(request);
  expect(request).toHaveValue("uncertain-request-retained");
  act(()=>{window.history.replaceState(null,"","/#page=22");window.dispatchEvent(new HashChangeEvent("hashchange"));});
  await screen.findByRole("button",{name:"返回纠正与复测"});
  expectNoUnsavedDraftDialog();expect(confirm).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"返回纠正与复测"}));
  expect(request).toHaveValue("uncertain-request-retained");
  fireEvent.click(within(screen.getByRole("navigation",{name:"工作区入口"})).getByRole("button",{name:"资料库"}));
  stayWithUnsavedDraft();expect(confirm).not.toHaveBeenCalled();
  expect(window.location.hash).toBe("#page=14");
});
it("keeps the page still during a scene-only save but reports real draft saves", async () => {
  render(<App/>);
  await waitFor(() => expect(bridge.call.mock.calls.some(([op]) => op === "ui_state_write")).toBe(true));
  expect(screen.queryByLabelText("工作草稿状态")).toBeNull();
  const dirty = (value: boolean) => act(() => {
    window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", {detail: {owner: "editor", dirty: value}}));
  });
  dirty(true);
  expect(await screen.findByLabelText("工作草稿状态")).toHaveTextContent("正在保存工作草稿");
  dirty(false);
  expect(screen.queryByLabelText("工作草稿状态")).toBeNull();
  await act(async () => release(structuredClone(read)));
});
it("SIMULATED mounted App with real CoreWorkingStateSession navigates while only scene CAS ACK is pending",async()=>{const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);render(<App/>);await waitFor(()=>expect(bridge.call.mock.calls.some(([op])=>op==="ui_state_write")).toBe(true));expect(read.state.drafts).toEqual({});expect(read.state.pending_original).toBeNull();fireEvent.click(within(screen.getByRole("navigation",{name:"工作区入口"})).getByRole("button",{name:"资料库"}));await waitFor(()=>expect(window.location.hash).toBe("#page=02"));expectNoUnsavedDraftDialog();expect(confirm).not.toHaveBeenCalled();await act(async()=>release(structuredClone(read)));});
it.each(["draft","pending original","editor event"])("SIMULATED mounted App still protects actual %s during navigation",async(kind)=>{window.location.hash="#page=19";read.state.page_id="19";if(kind==="draft"){read.state.drafts["doc-exact"]={base_version:1,editor_json:{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"保留"}]}]}};read.draft_digests["doc-exact"]="b".repeat(64);}if(kind==="pending original"){read.state.pending_original={create_request_id:"request-exact",title:"保留笔记",editor_json:{type:"doc",content:[]}};read.pending_document_id="doc_req_"+"b".repeat(64);}const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);render(<App/>);await screen.findByRole("heading",{name:"设置、权限与恢复"});if(kind==="editor event")act(()=>window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:"actual-editor",dirty:true}})));confirm.mockClear();fireEvent.click(within(screen.getByRole("navigation",{name:"工作区入口"})).getByRole("button",{name:"资料库"}));stayWithUnsavedDraft();expect(confirm).not.toHaveBeenCalled();expect(window.location.hash).toBe("#page=19");});

it("SIMULATED scene-only unknown ACK retains journal error without claiming a content draft",async()=>{const original=bridge.call.getMockImplementation()!;bridge.call.mockImplementation(async(op,p)=>{if(op==="ui_state_write")throw new Error("SIMULATED scene ACK lost");return original(op,p);});const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);render(<App/>);await screen.findByText("本地数据暂时不可用，请稍后重试。");fireEvent.click(within(screen.getByRole("navigation",{name:"工作区入口"})).getByRole("button",{name:"资料库"}));await waitFor(()=>expect(window.location.hash).toBe("#page=02"));expectNoUnsavedDraftDialog();expect(confirm).not.toHaveBeenCalled();expect(screen.getByText("本地数据暂时不可用，请稍后重试。")).toBeInTheDocument();});

it.each([false,true])("SIMULATED hydrated same-page click normalizes an empty URL with retained draft=%s",async(withDraft)=>{
  window.history.replaceState(null,"","/");
  read.state.page_id="19";
  if(withDraft){read.state.drafts["doc-exact"]={base_version:1,editor_json:{type:"doc",content:[]}};read.draft_digests["doc-exact"]="b".repeat(64);}
  const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
  render(<App/>);
  await screen.findByRole("heading",{name:"设置、权限与恢复"});
  expect(window.location.hash).toBe("");
  const writes=bridge.call.mock.calls.filter(([op])=>op==="ui_state_write").length;
  const retained=structuredClone(read.state.drafts);
  confirm.mockClear();
  if (!screen.getByTitle("更多").closest("details")!.open) fireEvent.click(screen.getByTitle("更多"));
  fireEvent.click(screen.getByRole("button",{name:"全部页面，打开产品导航"}));
  const drawer=screen.getByRole("dialog",{name:"产品导航"});
  const allPages=within(drawer).getByText("所有页面",{selector:".fusion-all-pages > summary"});
  fireEvent.click(allPages);
  fireEvent.click(allPages.parentElement!.querySelector<HTMLButtonElement>('[data-page-id="19"]')!);
  expect(window.location.hash).toBe("#page=19");
  expectNoUnsavedDraftDialog();expect(confirm).not.toHaveBeenCalled();
  expect(read.state.drafts).toEqual(retained);
  expect(bridge.call.mock.calls.filter(([op])=>op==="ui_state_write")).toHaveLength(writes);
});

// These shell/guard tests isolate onboarding; FirstUseGuideApp and FirstUseGuide test it directly.
vi.mock("../components/FirstUseGuide", async importOriginal => ({ ...await importOriginal<object>(), FirstUseGuide: () => null, requestFirstUseGuide: vi.fn() }));

it("SIMULATED a prompt-only restore identifies both inert texts and does not dispatch",async () => {
  const original = "  保留两行\n<未执行>  ";
  const candidate = "<button>只做预览</button>";
  read.recovery_requires_confirmation = true;
  read.recovery_candidates = {...empty(),page_id:"07",openmaic_prompt_draft:{
    original,candidate,mode:"lesson",material:{document_id:"doc-a",version:1,content_sha256:"a".repeat(64)},
  }};
  render(<App/>);
  expect(await screen.findByText(/1 份课件提示词草稿/)).toBeVisible();
  expect(screen.queryByText(/要恢复上次的浏览位置吗/)).toBeNull();
  fireEvent.click(screen.getByText("预览待恢复草稿"));
  const preview = within(screen.getByRole("region",{name:"待恢复草稿预览"}));
  expect(preview.getByText(/资料 v1/)).toBeVisible();
  expect(preview.getByText(/保留两行/).textContent).toBe(original);
  expect(preview.getByText(/只做预览/).textContent).toBe(candidate);
  expect(preview.queryByRole("button")).toBeNull();
  expect(screen.getByRole("button",{name:"保留恢复候选"})).toBeEnabled();
  expect(screen.getByRole("button",{name:"丢弃恢复候选"})).toBeEnabled();
  expect(bridge.call.mock.calls.some(([op]) => op==="ui_state_write" || op==="ui_state_recover"
    || String(op).includes("generate") || op==="document_create")).toBe(false);
});
it("SIMULATED a quarantined prompt is reported as retained with no preview",async () => {
  read.recovery_requires_confirmation = true;
  read.recovery_candidates = {...empty(),page_id:"07"};
  read.openmaic_prompt_unavailable = true;
  render(<App/>);
  expect(await screen.findByText(/课件提示词暂不可读/)).toBeVisible();
  expect(screen.queryByText(/要恢复上次的浏览位置吗|预览待恢复草稿/)).toBeNull();
  expect(bridge.call.mock.calls.some(([op])=>op==="ui_state_recover" || op==="ui_state_write")).toBe(false);
});
it("asks explicitly about a restored page without claiming that drafts exist", async () => {
  read.recovery_requires_confirmation = true;
  read.recovery_candidates = { ...empty(), page_id: "07" };
  render(<App />);
  expect(await screen.findByText(/要恢复上次的浏览位置吗/)).toHaveTextContent("课程与视觉教学");
  expect(screen.queryByText(/尚未确认草稿状态|待恢复内容包括|预览待恢复草稿/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", {name: "保留恢复候选"})).toBeEnabled();
  expect(screen.getByRole("button", {name: "丢弃恢复候选"})).toBeEnabled();
  expect(bridge.call.mock.calls.some(([op]) => op === "ui_state_recover")).toBe(false);
});

it("SIMULATED a lost preserve reply adopts the same page after readback with no recovery replay",async () => {
  read.recovery_requires_confirmation = true;
  read.recovery_candidates = {...empty(),page_id:"19"};
  const prior = bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async (op,p) => {
    if (op !== "ui_state_recover") return prior(op,p);
    read = {...read,state:structuredClone(read.recovery_candidates!),state_revision:read.state_revision+1,
      recovery_candidates:null,recovery_requires_confirmation:false};
    throw new Error("SIMULATED lost recovery ACK");
  });
  render(<App/>);
  fireEvent.click(await screen.findByRole("button",{name:"保留恢复候选"}));
  fireEvent.click(await screen.findByRole("button",{name:"核对工作状态"}));
  await screen.findByRole("heading",{name:"设置、权限与恢复"});
  await waitFor(() => expect(window.location.hash).toBe("#page=19"));
  expect(screen.queryByText("保留恢复候选")).toBeNull();
  expect(bridge.call.mock.calls.filter(([op])=>op==="ui_state_recover")).toHaveLength(1);
  expect(bridge.call.mock.calls.some(([op])=>op==="ui_state_write")).toBe(false);
});

it("SIMULATED only an accepted resource visit changes the return destination, and a draft can refuse return",async()=>{
  window.location.hash="#page=23";read.state.page_id="23";
  render(<App/>);
  const opener=await screen.findByRole("button",{name:"模拟进入资料阅读"});
  const filter=screen.getByLabelText("模拟资源筛选");
  fireEvent.change(filter,{target:{value:"固定章节"}});
  const dirty=(value:boolean)=>act(()=>{window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:"asset-check",dirty:value}}));});
  dirty(true);fireEvent.click(opener);stayWithUnsavedDraft();
  expect(window.location.hash).toBe("#page=23");
  expect(screen.queryByRole("button",{name:"返回我的资源"})).toBeNull();
  dirty(false);
  vi.spyOn(opener,"getClientRects").mockReturnValue([{width:20,height:20}] as unknown as DOMRectList);
  opener.focus();fireEvent.click(opener);
  const back=await screen.findByRole("button",{name:"返回我的资源"});
  expect(window.location.hash).toBe("#page=03");
  dirty(true);fireEvent.click(back);stayWithUnsavedDraft();
  expect(window.location.hash).toBe("#page=03");
  dirty(false);fireEvent.click(back);
  await waitFor(()=>expect(opener).toHaveFocus());
  expect(window.location.hash).toBe("#page=23");
  expect(screen.getByLabelText("模拟资源筛选")).toBe(filter);
  expect(filter).toHaveValue("固定章节");
  fireEvent.click(within(screen.getByRole("navigation",{name:"工作区入口"})).getByRole("button",{name:"资料库"}));
  await waitFor(()=>expect(window.location.hash).toBe("#page=02"));
  expect(screen.queryByRole("button",{name:"返回我的资源"})).toBeNull();
});
it("Orbit 27 real App uses a single guarded shell for six areas and seven settings sections", async () => {
  window.location.hash="#page=01"; read.state.page_id="01";
  const readback=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async(op,p)=>{
    if(op==="ai_assets_list" || op==="machine_contexts_list") return {items:[],next_cursor:null};
    return readback(op,p);
  });
  render(<App/>);
  const shell=await screen.findByRole("navigation",{name:"工作区入口"});
  const destinations=[["工作台","01"],["我的资源","23"],["资料库","02"],["学习库","06"],["研究库","05"],["AI 库","13"],["设置","19"]] as const;
  for(const [name,id] of destinations){
    const button=within(shell).getByRole("button",{name});
    fireEvent.click(button);
    await waitFor(()=>expect(window.location.hash).toBe("#page="+id));
    expect(screen.getByRole("navigation",{name:"工作区入口"})).toBe(shell);
    expect(button).toHaveAttribute("aria-current","page");
  }
  const settings=await screen.findByRole("tablist",{name:"设置分组"});
  expect(within(settings).getAllByRole("tab").map(x=>x.textContent)).toEqual([
    "通用与外观","模型与匹配","资料处理与连接","扩展与插件","数据与备份","隐私与权限","系统与诊断",
  ]);
});

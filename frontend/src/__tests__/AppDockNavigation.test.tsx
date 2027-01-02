import { expectUnsavedDraftDialog, expectNoUnsavedDraftDialog, stayWithUnsavedDraft } from "../test/unsavedDraftDialog";
import {act,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {useContext,useState} from "react";
import {StitchResearchOutlet} from "../components/StitchWorkspaceChrome";
import {webcrypto} from "node:crypto";
import {App} from "../app/App";
import {getRecoveryStatus} from "../api/workspace";
import {verifyCanonicalCore} from "../api/core";
import type {WorkingRead,WorkingState} from "../presentation/coreWorkingState";
import {layoutPresets} from "../workspace/WorkspaceController";

const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call,verifyCanonicalCore:vi.fn().mockResolvedValue(undefined)}));
vi.mock("../api/workspace",async original=>({...await original<typeof import("../api/workspace")>(),getRecoveryStatus:vi.fn().mockResolvedValue({state:"ready",safe_mode:false,backend_available:true,message:"SIMULATED ready",backups:[],external_dev:false})}));
vi.mock("../spaces/SpaceView",async original=>({...await original<typeof import("../spaces/SpaceView")>(),SpaceView:(props:{uiPageId?:string;receiptReturnPage?:"13"|"14";initialLearningItemKey?:string;onReviewItem?:(key:string)=>void;initialDocumentId?:string;onOpenDocument?:(id:string)=>void;onOpenPage?:(id:string)=>void;onInspect?:(target:{title:string;source:string;lifecycle:string},options?:{reveal?:boolean})=>void})=>{
 const [draft,setDraft]=useState("");
 const research=useContext(StitchResearchOutlet);
 return <section aria-label={`SIMULATED view ${props.uiPageId}`}>{props.uiPageId==="05"&&<button type="button" onClick={event=>research?.onPreview?.(event.currentTarget)}>模拟选择真实研究材料</button>}{props.uiPageId==="06"&&<><button onClick={()=>props.onReviewItem?.("same-draft")}>模拟打开草稿题目</button><output data-testid="review-key">{props.initialLearningItemKey}</output></>}<output data-testid="dock-document">{props.initialDocumentId}</output>{props.uiPageId==="22"&&<output aria-label="回执返回来源">{props.receiptReturnPage}</output>}<input aria-label={`draft-${props.uiPageId}`} value={draft} onChange={event=>setDraft(event.target.value)}/><button onClick={()=>props.onOpenDocument?.("doc_a")}>模拟打开A</button><button onClick={()=>props.onOpenDocument?.("doc_b")}>模拟打开B</button><button onClick={()=>props.onInspect?.({title:"合成条目",source:"已保存固定资料",lifecycle:"仅只读"},{reveal:true})}>模拟显式详情</button><button onClick={()=>props.onOpenPage?.("22")}>模拟查看回执</button><button onClick={()=>props.onOpenPage?.("14")}>SIMULATED goto 14</button></section>;
}}));
class ResizeObserverStub{observe(){}unobserve(){}disconnect(){}}
let read:WorkingRead;
let resolveLayout:(value:unknown)=>void;
const layoutReply=()=>({status:200,body:{workspace_id:read.workspace_id,restore_epoch:"initial",device_id:"device_1",revision:0,layout:layoutPresets.default,recovery_reason:null}});
beforeEach(()=>{
 localStorage.removeItem("aaos.navigation-appearance.v1");
 vi.mocked(getRecoveryStatus).mockResolvedValue({state:"ready",safe_mode:false,backend_available:true,message:"SIMULATED ready",backups:[],external_dev:false});vi.mocked(verifyCanonicalCore).mockResolvedValue(undefined);
 vi.stubGlobal("ResizeObserver",ResizeObserverStub);vi.stubGlobal("crypto",webcrypto);
 window.history.replaceState(null,"","#page=01");
 read={schema:"archeaxis.ui-working-state/v1",workspace_id:"a".repeat(32),restore_epoch:"initial",state_revision:0,state:{drafts:{},opened_documents:[],active_document:null,page_id:"01",pending_original:null},draft_digests:{},pending_document_id:null,recovery_candidates:null,recovery_requires_confirmation:false};
 bridge.call.mockReset();bridge.call.mockImplementation(async(op:string,p:{body?:{state:WorkingState}}={})=>{if(op==="ui_state_read")return structuredClone(read);if(op==="ui_state_write"){read={...read,state_revision:read.state_revision+1,state:structuredClone(p.body!.state)};return structuredClone(read);}return {};});
 const layout=new Promise(resolve=>{resolveLayout=resolve;});
 const coreExit=new Promise<never>(()=>{});
 window.__TAURI__={core:{invoke:async(command,args)=>{
   if(command==="wait_for_core_exit")return coreExit;
   const request=args?.request as {operation?:string}|undefined;
   if(command==="core_command"&&request?.operation==="layout_read")return layout;
   throw new Error(`Unexpected native command: ${command} (${request?.operation??""})`);
 }}};
});
afterEach(()=>{delete window.__TAURI__;vi.unstubAllGlobals();vi.restoreAllMocks();window.history.replaceState(null,"","#page=01");});
async function start(hydrate=true){const view=render(<App/>);await waitFor(()=>expect(screen.getByLabelText("draft-01")).toBeVisible());if(hydrate){await act(async()=>resolveLayout(layoutReply()));await waitFor(()=>expect(screen.getByLabelText("draft-01")).toBeVisible());}return view;}
function showTools() {
  const more = screen.getByTitle("更多");
  if (!more.closest("details")!.open) fireEvent.click(more);
}
async function page(id:string){
  const rail=screen.getByRole("navigation",{name:"工作区入口"});
  const daily=rail.querySelector<HTMLButtonElement>(`button[data-page-id="${id}"]`);
  if(daily) fireEvent.click(daily);
  else {
    showTools();
    fireEvent.click(within(rail).getByRole("button",{name:"全部页面，打开产品导航"}));
    const dialog=screen.getByRole("dialog",{name:"产品导航"});
    fireEvent.click(within(dialog).getByText("所有页面",{selector:"summary"}));
    fireEvent.click(dialog.querySelector<HTMLButtonElement>(`.fusion-all-pages button[data-page-id="${id}"]`)!);
  }
  await waitFor(()=>expect(document.querySelector(".app-shell")).toHaveAttribute("data-cabin-page",id));
}
function revealHomeTab() {
  showTools();
  const layout = screen.getByTitle("布局与面板");
  fireEvent.click(layout);
  fireEvent.click(screen.getByRole("button", { name: "显示标签栏" }));
  fireEvent.click(layout);
  expect(tab("今日工作台")).toHaveAttribute("aria-selected", "true");
}
function tab(name:string){return screen.getByRole("tab",{name});}
function select(name:string){tab(name).focus();fireEvent.keyDown(tab(name),{key:"Enter"});}
function dirty(value:boolean){act(()=>window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:"dock-regression",dirty:value}})));}

it("actual App/Dock sync native activation and close fallback without reopening the closed tab",async()=>{
 await start();revealHomeTab();await page("17");select("今日工作台");
 await waitFor(()=>expect(window.location.hash).toBe("#page=01"));expect(screen.getByLabelText("draft-01")).toBeVisible();
 select("全部能力与未来蓝图");await waitFor(()=>expect(window.location.hash).toBe("#page=17"));
 fireEvent.click(screen.getByRole("button",{name:"关闭视图 全部能力与未来蓝图"}));
 await waitFor(()=>expect(document.querySelector(".app-shell")).toHaveAttribute("data-cabin-page","01"));
 expect(screen.queryByRole("tab",{name:"全部能力与未来蓝图"})).not.toBeInTheDocument();expect(window.location.hash).toBe("#page=01");
});
it("same-page navigation reopens the final closed view with the exact retained draft",async()=>{
 await start();const draft=screen.getByLabelText("draft-01");fireEvent.change(draft,{target:{value:"retained final draft"}});
 revealHomeTab();
 fireEvent.click(screen.getByRole("button",{name:"关闭视图 今日工作台"}));expect(screen.queryByRole("tab",{name:"今日工作台"})).not.toBeInTheDocument();
 await page("01");await waitFor(()=>expect(draft).toBeVisible());expect(screen.getByLabelText("draft-01")).toBe(draft);expect(draft).toHaveValue("retained final draft");
});
it.each([["左右分栏","new"],["上下分栏","existing"],["并排打开当前文档","document"]] as const)(
 "asks before %s changes any group and applies the approved placement only once",async(label,kind)=>{
  const view=await start();
  if(kind==="existing"){await page("17");await page("01");}
  if(kind==="document")fireEvent.click(screen.getByRole("button",{name:"模拟打开A"}));
  const draft=await screen.findByLabelText<HTMLInputElement>(kind==="document"?"draft-03":"draft-01");
  fireEvent.change(draft,{target:{value:"分栏前保留的草稿"}});
  const layout=screen.getByTitle("布局与面板");
  const dock=screen.getByLabelText("自由布局工作区");
  const groups=()=>view.container.querySelectorAll(".dv-groupview");
  const before=Number(dock.getAttribute("data-panel-count")),hash=window.location.hash;
  expect(groups()).toHaveLength(1);
  dirty(true);
  function request(){
   showTools();
   if(!layout.closest("details")!.open)fireEvent.click(layout);
   const button=screen.getByRole("button",{name:label});
   button.focus();fireEvent.click(button);
   const dialog=expectUnsavedDraftDialog();
   expect(groups()).toHaveLength(1);
   expect(dock).toHaveAttribute("data-panel-count",String(before));
   expect(window.location.hash).toBe(hash);
   return dialog;
  }
  request();stayWithUnsavedDraft();
  await waitFor(()=>expect(layout).toHaveFocus());
  expect(groups()).toHaveLength(1);
  expect(dock).toHaveAttribute("data-panel-count",String(before));
  expect(window.location.hash).toBe(hash);expect(draft).toBeVisible();
  expect(draft).toHaveValue("分栏前保留的草稿");
  const dialog=request();
  fireEvent.click(within(dialog).getByRole("button",{name:"仍然离开"}));
  await waitFor(()=>expect(groups()).toHaveLength(2));
  expectNoUnsavedDraftDialog();
  expect(dock).toHaveAttribute("data-panel-count",String(before+(kind==="existing"?0:1)));
  expect(window.location.hash).toBe(kind==="document"?"#page=03":"#page=17");
  expect(tab(kind==="document"?"文档 · doc_a":"全部能力与未来蓝图")).toHaveAttribute("aria-selected","true");
  expect(draft).toBeVisible();expect(draft).toHaveValue("分栏前保留的草稿");
  dirty(false);
 });
it.each(["rail","hash"])("retains the exact selection, focus, scroll and draft when cancelling %s",async path=>{
 await start();
 await page("17");
 const draft=await screen.findByLabelText<HTMLInputElement>("draft-17");
 const region=draft.closest("section")!;
 const value="第一段\n第二段保留原稿";
 fireEvent.change(draft,{target:{value}});
 draft.focus();
 draft.setSelectionRange(2,6);
 region.scrollTop=73;
 dirty(true);
 const previous=[draft.selectionStart,draft.selectionEnd,region.scrollTop];
 const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
 if(path==="hash")act(()=>{
  window.history.replaceState(null,"","#page=05");
  window.dispatchEvent(new HashChangeEvent("hashchange"));
 });
 else fireEvent.click(within(screen.getByRole("navigation",{name:"工作区入口"})).getByRole("button",{name:"研究库"}));
 expect(confirm).not.toHaveBeenCalled();
 const dialog=expectUnsavedDraftDialog();
 expect(within(dialog).getByRole("button",{name:"留在本页"})).toHaveFocus();
 if(path==="hash")stayWithUnsavedDraft();
 else fireEvent.keyDown(document.activeElement!,{key:"Escape",code:"Escape"});
 await waitFor(()=>expect(draft).toHaveFocus());
 expect(screen.getByLabelText("draft-17")).toBe(draft);
 expect(draft).toBeVisible();
 expect(draft).toHaveValue(value.replace("\n",""));
 expect([draft.selectionStart,draft.selectionEnd,region.scrollTop]).toEqual(previous);
 expect(window.location.hash).toBe("#page=17");
 dirty(false);
});
it("activates only the confirmed tab after rolling back a protected change",async()=>{
 await start();revealHomeTab();
 await page("17");
 const draft=screen.getByLabelText("draft-17");
 fireEvent.change(draft,{target:{value:"逐字保留"}});
 dirty(true);
 select("今日工作台");
 const dialog=await screen.findByRole("alertdialog");
 await waitFor(()=>expect(draft).toBeVisible());
 expect(window.location.hash).toBe("#page=17");
 fireEvent.click(within(dialog).getByRole("button",{name:"仍然离开"}));
 await waitFor(()=>expect(window.location.hash).toBe("#page=01"));
 expect(tab("今日工作台")).toHaveAttribute("aria-selected","true");
 dirty(false);
 await page("17");
 expect(screen.getByLabelText("draft-17")).toBe(draft);
 expect(draft).toHaveValue("逐字保留");
});
it("refused, composing and restoring native tab changes retain the accepted view and draft",async()=>{
 await start();revealHomeTab();await page("17");const draft=screen.getByLabelText("draft-17");fireEvent.change(draft,{target:{value:"never discarded"}});
 const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);dirty(true);select("今日工作台");
 await waitFor(()=>expect(draft).toBeVisible());stayWithUnsavedDraft();expect(confirm).not.toHaveBeenCalled();expect(window.location.hash).toBe("#page=17");
 fireEvent.click(screen.getByRole("button",{name:"关闭视图 全部能力与未来蓝图"}));await screen.findByRole("alertdialog");stayWithUnsavedDraft();await waitFor(()=>expect(draft).toBeVisible());expect(tab("全部能力与未来蓝图")).toHaveAttribute("aria-selected","true");
 dirty(false);fireEvent.compositionStart(window);select("今日工作台");await waitFor(()=>expect(draft).toBeVisible());fireEvent.compositionEnd(window);
 act(()=>window.dispatchEvent(new Event("workspace-restore-start")));select("今日工作台");expect(draft).toBeVisible();act(()=>window.dispatchEvent(new Event("workspace-restore-finish")));
 expect(draft).toHaveValue("never discarded");expect(window.location.hash).toBe("#page=17");
  await screen.findByRole("tab",{name:"今日工作台"});select("今日工作台");await waitFor(()=>expect(window.location.hash).toBe("#page=01"));
});
it("late layout hydration cannot reopen a final view the user has already closed",async()=>{
 await start(false);const draft=screen.getByLabelText("draft-01");fireEvent.change(draft,{target:{value:"closed during read"}});
 revealHomeTab();
 fireEvent.click(screen.getByRole("button",{name:"关闭视图 今日工作台"}));
 await act(async()=>resolveLayout(layoutReply()));
 expect(screen.queryByRole("tab",{name:"今日工作台"})).not.toBeInTheDocument();expect(screen.getByText(/已读取已保存的布局；保留当前视图/)).toBeInTheDocument();
 await page("01");await waitFor(()=>expect(draft).toBeVisible());expect(draft).toHaveValue("closed during read");
});
it("late layout hydration keeps the accepted object presentation instead of replacing it with singleton 03",async()=>{
 await start(false);fireEvent.click(screen.getByRole("button",{name:"模拟打开A"}));await screen.findByLabelText("draft-03");
 showTools();fireEvent.click(screen.getByTitle("布局与面板"));fireEvent.click(screen.getByRole("button",{name:"并排打开当前文档"}));
 await waitFor(()=>expect(tab("文档 · doc_a")).toHaveAttribute("aria-selected","true"));
 await act(async()=>resolveLayout(layoutReply()));expect(tab("文档 · doc_a")).toHaveAttribute("aria-selected","true");expect(screen.getByText(/已读取已保存的布局；保留当前视图/)).toBeInTheDocument();
});
it("keeps a same-pane review selection local and still asks before leaving the review",async()=>{
 await start();revealHomeTab();await page("06");
 const draft=await screen.findByLabelText("draft-06");
 fireEvent.change(draft,{target:{value:"本题原答案"}});
 const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
 dirty(true);
 fireEvent.click(screen.getByRole("button",{name:"模拟打开草稿题目"}));
 await waitFor(()=>expect(screen.getByTestId("review-key")).toHaveTextContent("same-draft"));
 expectNoUnsavedDraftDialog();expect(confirm).not.toHaveBeenCalled();
 expect(screen.getByLabelText("draft-06")).toBe(draft);
 expect(draft).toHaveValue("本题原答案");
 select("今日工作台");
 await screen.findByRole("alertdialog");stayWithUnsavedDraft();expect(confirm).not.toHaveBeenCalled();
 expect(window.location.hash).toBe("#page=06");
 expect(draft).toBeVisible();
 expect(draft).toHaveValue("本题原答案");
 dirty(false);
});

it("native return to an AI family restores the last requested receipt page and retained session",async()=>{
 await start();revealHomeTab();await page("14");const draft=screen.getByLabelText("draft-14");fireEvent.change(draft,{target:{value:"frozen request"}});dirty(true);
 const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);fireEvent.click(screen.getByRole("button",{name:"模拟查看回执"}));
 await waitFor(()=>expect(window.location.hash).toBe("#page=22"));expectNoUnsavedDraftDialog();expect(confirm).not.toHaveBeenCalled();expect(screen.getByLabelText("draft-22")).toBe(draft);
 expect(screen.getByLabelText("回执返回来源")).toHaveTextContent("14");
 dirty(false);await page("17");select("任务与记录");
 await waitFor(()=>expect(window.location.hash).toBe("#page=22"));expect(screen.getByLabelText("draft-22")).toBe(draft);expect(draft).toHaveValue("frozen request");expect(screen.getByLabelText("回执返回来源")).toHaveTextContent("14");
});
it("distinguishes direct receipt navigation from the actual accepted AI source",async()=>{
 await start();await page("22");expect(screen.getByLabelText("回执返回来源")).toHaveTextContent("13");
 await page("14");fireEvent.click(screen.getByRole("button",{name:"模拟查看回执"}));
 await waitFor(()=>expect(screen.getByLabelText("回执返回来源")).toHaveTextContent("14"));
 await page("13");fireEvent.click(screen.getByRole("button",{name:"模拟查看回执"}));
 await waitFor(()=>expect(screen.getByLabelText("回执返回来源")).toHaveTextContent("13"));
 await page("14");await page("01");await page("22");
 expect(screen.getByLabelText("回执返回来源")).toHaveTextContent("13");
});
it("native object activation preserves full document identity and does not overwrite the singleton reader",async()=>{
 await start();fireEvent.click(screen.getByRole("button",{name:"模拟打开A"}));await screen.findByLabelText("draft-03");
 const main=screen.getByLabelText("draft-03");fireEvent.change(main,{target:{value:"singleton A"}});
 showTools();fireEvent.click(screen.getByTitle("布局与面板"));fireEvent.click(screen.getByRole("button",{name:"并排打开当前文档"}));
 await waitFor(()=>expect(screen.getAllByLabelText("draft-03")).toHaveLength(2));
 const object=screen.getAllByLabelText("draft-03").find(input=>input!==main)!;fireEvent.change(object,{target:{value:"object A"}});
 await page("17");select("文档 · doc_a");await waitFor(()=>expect(window.location.hash).toBe("#page=03"));
 expect(object).toBeVisible();expect(object).toHaveValue("object A");expect(tab("文档 · doc_a")).toHaveAttribute("aria-selected","true");
 select("阅读与编辑");await waitFor(()=>expect(main).toBeVisible());expect(main).toHaveValue("singleton A");expect(screen.getAllByTestId("dock-document").filter(node=>node.textContent==="doc_a").length).toBeGreaterThanOrEqual(2);
});

it("late automatic layout read cannot undo a user lock",async()=>{
 await start(false);showTools();fireEvent.click(screen.getByTitle("布局与面板"));const lock=screen.getByRole("button",{name:"锁定布局"});fireEvent.click(lock);expect(lock).toHaveAttribute("aria-pressed","true");
 await act(async()=>resolveLayout(layoutReply()));expect(lock).toHaveAttribute("aria-pressed","true");expect(screen.getByRole("button",{name:"左右分栏"})).toBeDisabled();expect(screen.getByText(/已读取已保存的布局；保留当前视图/)).toBeInTheDocument();
});
it("explicit working recovery adopts its scene without overwriting a retained document object host",async()=>{
 await start();const original=bridge.call.getMockImplementation()!;let rejectWrite:((error:Error)=>void)|undefined;let failedBase:WorkingRead|undefined;let recovery:WorkingRead|undefined;
 const candidate:WorkingState={drafts:{},opened_documents:["doc_b"],active_document:"doc_b",page_id:"17",pending_original:null};
 bridge.call.mockImplementation(async(op:string,p:any)=>{
  if(op==="ui_state_write"&&!failedBase){failedBase=structuredClone(read);return new Promise((_resolve,reject)=>{rejectWrite=reject;});}
  if(op==="ui_state_read"&&recovery)return structuredClone(recovery);
  if(op==="ui_state_recover"){read={...recovery!,state_revision:recovery!.state_revision+1,state:structuredClone(candidate),recovery_candidates:null,recovery_requires_confirmation:false};return structuredClone(read);}
  return original(op,p);
 });
 fireEvent.click(screen.getByRole("button",{name:"模拟打开A"}));await screen.findByLabelText("draft-03");const main=screen.getByLabelText("draft-03");
 showTools();fireEvent.click(screen.getByTitle("布局与面板"));fireEvent.click(screen.getByRole("button",{name:"并排打开当前文档"}));await waitFor(()=>expect(tab("文档 · doc_a")).toHaveAttribute("aria-selected","true"));
 const object=screen.getAllByLabelText("draft-03").find(input=>input!==main)!;fireEvent.change(object,{target:{value:"object A is not page17"}});
 await waitFor(()=>expect(rejectWrite).toBeTypeOf("function"));await act(async()=>rejectWrite!(new Error("SIMULATED scene write acknowledgement lost")));
 recovery={...structuredClone(failedBase!),recovery_candidates:candidate,recovery_requires_confirmation:true};
 showTools();fireEvent.click(await screen.findByRole("button",{name:"查看工作草稿"}));
 const working=await screen.findByRole("dialog",{name:"工作草稿与恢复"});
 fireEvent.click(await within(working).findByRole("button",{name:"核对工作状态"}));await screen.findByRole("button",{name:"保留恢复候选"});await act(async()=>{await Promise.resolve();});fireEvent.click(screen.getByRole("button",{name:"保留恢复候选"}));
 await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="ui_state_recover")).toHaveLength(1));
 await waitFor(()=>expect(tab("全部能力与未来蓝图")).toHaveAttribute("aria-selected","true"));expect(window.location.hash).toBe("#page=17");expect(object).toHaveAttribute("aria-label","draft-03");expect(object).toHaveValue("object A is not page17");
});

it("retains one desktop sidebar, one context toolbar and usable Dock controls across workspaces", async () => {
  await start();
  const location = screen.getByLabelText("当前工作位置");
  const header = within(location.closest("header")!);
  const sidebar=within(screen.getByRole("complementary",{name:"主侧栏"}));
  const rail=sidebar.getByRole("navigation",{name:"工作区入口"});
  const productNav=within(rail).getByRole("button",{name:"全部页面，打开产品导航"});
  const tools = header.getByRole("group", { name: "搜索与工作空间工具" });
  const more = within(tools).getByTitle("更多");
  const command = within(tools).getByRole("button", { name: "打开全局命令" });
  const views = header.getByTitle("已打开视图");
  const layout = header.getByTitle("布局与面板");
  const list = within(views.closest("details")!);
  const routes = [
    ["01", "工作台", "今日工作台"], ["23", "我的资源", "我的资源"], ["02", "资料库", "知识库"],
    ["05", "研究库", "研究空间"], ["06", "学习库", "学习路径"],
    ["07", "学习库", "课程与视觉教学"], ["13", "AI库", "项目记忆与上下文"],
    ["17", "设置", "全部能力与未来蓝图"],
  ];
  for (const [id, label, title] of routes) {
    if (id !== "01") await page(id);
    await waitFor(() => expect(screen.getByLabelText("draft-" + id)).toBeVisible());
    expect(screen.getByLabelText("当前工作位置")).toBe(location);
    expect(location).toHaveTextContent(label);
    expect(header.getByRole("group", { name: "搜索与工作空间工具" })).toBe(tools);
    expect(within(tools).getByTitle("更多")).toBe(more);
    expect(header.getByRole("button", { name: "打开全局命令" })).toBe(command);
    for (const entry of [more, command, header.getByRole("button", {name:"打开知知"})]) expect(entry).toBeVisible();
    expect(command).toHaveAttribute("aria-keyshortcuts", "Control+K");

    showTools();
    for (const entry of [views, layout]) expect(entry).toBeVisible();
    const menu = within(more.closest("details")!);
    expect(screen.getAllByRole("navigation",{name:"工作区入口"})).toEqual([rail]);
    expect(screen.getByRole("button",{name:"全部页面，打开产品导航"})).toBe(productNav);
    expect(productNav).toBeVisible();
    expect(productNav).toBeEnabled();
    expect(menu.queryByRole("button",{name:"全部页面，打开产品导航"})).toBeNull();
    const guide=sidebar.getByRole("button",{name:"使用引导 F1"});
    expect(screen.getAllByRole("button",{name:/^使用引导(?: F1)?$/})).toEqual([guide]);
    expect(guide).toBeVisible();
    expect(guide).toBeEnabled();
    expect(guide).toHaveAttribute("aria-keyshortcuts","F1");
    expect(menu.queryByRole("button",{name:/使用引导/})).toBeNull();
    for (const name of ["打开伴学", "导入", "系统与诊断", "界面与工具设置"]) {
      const action = menu.getByRole("button", { name });
      expect(action).toBeVisible();
      expect(action).toBeEnabled();
    }
    fireEvent.click(views);
    await waitFor(() => expect(list.getByRole("button", { name: title, current: "page" })).toBeVisible());
    fireEvent.click(views);
    fireEvent.click(layout);
    const bar = within(header.getByRole("toolbar", { name: "布局操作" }));
    expect(bar.getByRole("button", { name: "显示标签栏" })).toBeEnabled();
    fireEvent.click(layout);
    fireEvent.click(more);
    for (const entry of [views, layout]) expect(entry).not.toBeVisible();
  }

  fireEvent.click(command);
  const palette = within(await screen.findByRole("dialog", { name: "全局命令" }));
  fireEvent.change(palette.getByRole("searchbox", { name: "搜索空间或命令" }), { target: { value: "项目记忆与上下文" } });
  fireEvent.click(within(palette.getByRole("group", { name: "页面" })).getByRole("option", { name: /项目记忆与上下文/ }));
  await waitFor(() => expect(screen.getByLabelText("draft-13")).toBeVisible());
  expect(location).toHaveTextContent("AI库");
  showTools();
  fireEvent.click(views);
  fireEvent.click(list.getByRole("button", { name: "全部能力与未来蓝图" }));
  await waitFor(() => expect(screen.getByLabelText("draft-17")).toBeVisible());
  showTools();
  if (views.closest("details")!.open) fireEvent.click(views);
  fireEvent.click(layout);
  const bar = within(header.getByRole("toolbar", { name: "布局操作" }));
  const lock = bar.getByRole("button", { name: "锁定布局" });
  const split = bar.getByRole("button", { name: "左右分栏" });
  expect(split).toBeEnabled();
  fireEvent.click(lock);
  expect(split).toBeDisabled();
  fireEvent.click(lock);
  expect(split).toBeEnabled();
  fireEvent.click(bar.getByRole("button", { name: "显示标签栏" }));
  expect(tab("全部能力与未来蓝图")).toHaveAttribute("aria-selected", "true");
});

it("collapses the one desktop rail without remounting a draft or duplicating route controls",async()=>{
 await start();
 const main=screen.getByLabelText("draft-01");
 fireEvent.change(main,{target:{value:"retained in the current workspace"}});
 const toggle=screen.getByRole("button",{name:"折叠主侧栏"});
 const shell=toggle.closest("[data-knowledge-sidebar]")!;
 const sidebar=screen.getByRole("complementary",{name:"主侧栏"});
 expect(sidebar).toContainElement(toggle);
 expect(screen.queryByText("个人工作空间")).not.toBeInTheDocument();
 expect(screen.queryByText("个人空间")).not.toBeInTheDocument();
 fireEvent.click(toggle);
 expect(shell).toHaveAttribute("data-knowledge-rail-collapsed","true");
 expect(screen.getByRole("button",{name:"展开主侧栏"})).toBe(toggle);
 expect(sidebar.querySelector(".aaos-brand-mark")).toHaveAttribute("src",expect.stringMatching(/AAOS-Icon\.png$/));
 expect(screen.getByLabelText("draft-01")).toBe(main);
 expect(main).toHaveValue("retained in the current workspace");
 expect(screen.getAllByRole("navigation",{name:"工作区入口"})).toHaveLength(1);
 fireEvent.click(toggle);
 expect(shell).not.toHaveAttribute("data-knowledge-rail-collapsed");
 expect(sidebar.querySelector(".aaos-brand-mark")).toHaveAttribute("src",expect.stringMatching(/AAOS-Lockup\.png$/));
 expect(screen.getByLabelText("draft-01")).toBe(main);
});
it("uses the Fusion rail even when a retired sidebar preference is saved", async()=>{
 localStorage.setItem("aaos.navigation-appearance.v1","sidebar");await start();
 expect(screen.getByRole("navigation",{name:"工作区入口"})).toBeInTheDocument();
 expect(screen.queryByRole("navigation",{name:"应用菜单"})).not.toBeInTheDocument();
 expect(document.querySelector(".navigation-sidebar")).toBeNull();expect(document.querySelector(".app-shell")).not.toHaveAttribute("data-navigation-appearance");
 await page("17");expect(screen.getByLabelText("draft-17")).toBeVisible();
 localStorage.removeItem("aaos.navigation-appearance.v1");
});
it("the Fusion rail uses the existing draft refusal guard without replacing the active view", async()=>{
 await start();await page("17");const draft=screen.getByLabelText("draft-17");fireEvent.change(draft,{target:{value:"retained through rail navigation"}});dirty(true);
 const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
 fireEvent.click(within(screen.getByRole("navigation",{name:"工作区入口"})).getByRole("button",{name:"资料库"}));
 await screen.findByRole("alertdialog");stayWithUnsavedDraft();expect(confirm).not.toHaveBeenCalled();expect(window.location.hash).toBe("#page=17");expect(draft).toBeVisible();expect(draft).toHaveValue("retained through rail navigation");dirty(false);
});

// These shell/guard tests isolate onboarding; FirstUseGuideApp and FirstUseGuide test it directly.
vi.mock("../components/FirstUseGuide", async importOriginal => ({ ...await importOriginal<object>(), FirstUseGuide: () => null, requestFirstUseGuide: vi.fn() }));

it("returns the ordinary inspector to the real opener and does not steal an outside focus on Escape",async()=>{
 await start();
 const opener=screen.getByRole("button",{name:"模拟显式详情"});
 opener.focus();fireEvent.click(opener);
 const inspector=await screen.findByRole("complementary",{name:"相关资料"});
 const close=within(inspector).getByRole("button",{name:"关闭相关资料"});
 close.focus();fireEvent.click(close);
 await waitFor(()=>expect(screen.queryByRole("complementary",{name:"相关资料"})).toBeNull());
 expect(opener).toHaveFocus();
 opener.focus();fireEvent.click(opener);
 await screen.findByRole("complementary",{name:"相关资料"});
 const draft=screen.getByLabelText("draft-01");draft.focus();
 fireEvent.keyDown(window,{key:"Escape"});
 await waitFor(()=>expect(screen.queryByRole("complementary",{name:"相关资料"})).toBeNull());
 expect(draft).toHaveFocus();
});

// The real App outlet owns focus; only the material button is simulated.
it("returns the research comparison to the explicit material opener rather than an unrelated focused control",async()=>{
 await start();await page("05");
 const opener=screen.getByRole("button",{name:"模拟选择真实研究材料"});
 const unrelated=screen.getByLabelText("draft-05");
 unrelated.focus();fireEvent.click(opener);
 const panel=await screen.findByRole("region",{name:"研究原件预览"});
 const close=within(panel).getByRole("button",{name:"关闭相关资料"});
 close.focus();fireEvent.click(close);
 await waitFor(()=>expect(screen.queryByRole("region",{name:"研究原件预览"})).toBeNull());
 expect(opener).toHaveFocus();
});

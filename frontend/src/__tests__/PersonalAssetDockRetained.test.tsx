import {act,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import type {Editor} from "@tiptap/core";
import {webcrypto} from "node:crypto";
import {documentRequestIdentity} from "../presentation/documentRequestIdentity";
import {App} from "../app/App";
import {SpaceView} from "../spaces/SpaceView";
import {getRecoveryStatus} from "../api/workspace";
import {verifyCanonicalCore} from "../api/core";
import type {WorkingRead,WorkingState} from "../presentation/coreWorkingState";
import type {ResourceItem,ResourcePage} from "../api/personalResources";
import {layoutPresets} from "../workspace/WorkspaceController";

const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call,verifyCanonicalCore:vi.fn().mockResolvedValue(undefined)}));
vi.mock("../api/workspace",async original=>({...await original<typeof import("../api/workspace")>(),getRecoveryStatus:vi.fn().mockResolvedValue({state:"ready",safe_mode:false,backend_available:true,message:"SIMULATED ready",backups:[],external_dev:false})}));
vi.mock("../components/FirstUseGuide", async original=>({...await original<object>(),FirstUseGuide:()=>null,requestFirstUseGuide:vi.fn()}));

// Only Core transport is synthetic. Real P23, App, Dock, SpaceView, P03 reader
// and editor components participate in each click and retained activation.
const pinnedText="固定笔记原始正文";
const otherText="未授权自动阅读的新版独有正文";
function makeDocument(version:number,text:string){
 const digest=(version===1?"a":"b").repeat(64);
 return {document_id:"resource-dock-note",source_id:null,source_revision:null,title:version===1?"原资源固定笔记":"目录最新笔记",version,editor_json:{type:"doc",content:[{type:"paragraph",attrs:{block_id:"p1"},content:[{type:"text",text}]}]},text_projection:text,content_sha256:digest,blocks:[]};
}
const pinned=makeDocument(1,pinnedText),newer=makeDocument(2,otherText);
const another={...makeDocument(1,"另一份独立笔记正文"),document_id:"another-note",title:"另一份独立笔记"};
const scope={workspace_id:"a".repeat(32),restore_epoch:"initial"};
const row:ResourceItem={pin:{kind:"document",id:pinned.document_id,revision:"1:"+pinned.content_sha256},title:pinned.title,category:"note",library:"materials",version:1,page:"03",summary:"固定笔记摘要",format:"txt",tags:[],status:"saved",created_at:null,updated_at:null,source_id:null,source_revision:null,preview:"固定预览",ai_status:"not_granted",ai_scope:null,relations:[],detail:null,locator:null,current:true,permissions:{read:true,organize:true},favorite:false,collections:[],viewed_at:null};
const directory:ResourcePage={schema:"archeaxis.personal-resources/v1",...scope,revision:0,total:1,items:[row],next_cursor:null,collections:[],views:[],facets:{categories:["note"],formats:["txt"],tags:[],statuses:["saved"],ai_statuses:["not_granted"]}};
let read:WorkingRead,actual:typeof pinned,revision:number;
beforeEach(()=>{
  vi.mocked(getRecoveryStatus).mockResolvedValue({state:"ready",safe_mode:false,backend_available:true,message:"SIMULATED ready",backups:[],external_dev:false});
  vi.mocked(verifyCanonicalCore).mockResolvedValue(undefined);
  vi.stubGlobal("crypto",webcrypto);
  localStorage.removeItem("aaos.navigation-appearance.v1");
  // jsdom has no layout. Qualify focus only when the actual resource scroll
  // owner is attached to a visible Dock view (no geometry/pixel claim).
  const rects=HTMLElement.prototype.getClientRects;
  vi.spyOn(HTMLElement.prototype,"getClientRects").mockImplementation(function(this:HTMLElement){
    if(this.matches(".resource-scroll,.resource-open")&&!this.closest('[hidden],[inert],[aria-hidden="true"],[data-sideglass-active-view="false"]'))
      return [new DOMRect(10,10,100,40)] as unknown as DOMRectList;
    return rects.call(this);
  });
  window.history.replaceState(null,"","#page=23");
  read={schema:"archeaxis.ui-working-state/v1",...scope,state_revision:0,state:{drafts:{},opened_documents:[],active_document:null,page_id:"23",pending_original:null},draft_digests:{},pending_document_id:null,recovery_candidates:null,recovery_requires_confirmation:false};
  actual=pinned;revision=0;
  bridge.call.mockReset();bridge.call.mockImplementation(async(op:string,p:{body?:{state:WorkingState;pin?:unknown};document_id?:string}={})=>{
    if(op==="ui_state_read")return structuredClone(read);
    if(op==="ui_state_write"){read={...read,state_revision:read.state_revision+1,state:structuredClone(p.body!.state)};return structuredClone(read);}
    if(op==="sources_list")return {sources:[]};
    if(op==="documents_list"){const summary=({document_id,title,version,content_sha256,source_id,source_revision}:typeof pinned)=>({document_id,title,version,content_sha256,source_id,source_revision});return {documents:[summary(actual),summary(another)],next_cursor:null,snapshot_count:2};}
    if(op==="document_get"){expect([pinned.document_id,another.document_id]).toContain(p.document_id);return structuredClone(p.document_id===another.document_id?another:actual);}
    if(op==="personal_resources_query")return {...directory,revision};
    if(op==="personal_resources_preview"){expect(p.body?.pin).toEqual(row.pin);return {...scope,revision,item:{...row,detail:"固定预览内容"},related:[]};}
    if(op==="personal_resources_organize")return {...scope,revision:++revision};
    return {};
  });
  const coreExit=new Promise<never>(()=>{});
  window.__TAURI__={core:{invoke:async(command,args)=>{
    if(command==="wait_for_core_exit")return coreExit;
    const request=args?.request as {operation?:string}|undefined;
    if(command==="core_command"&&request?.operation==="layout_read")return {status:200,body:{...scope,device_id:"device_1",revision:0,layout:layoutPresets.default,recovery_reason:null}};
    throw new Error(`Unexpected native command: ${command} (${request?.operation??""})`);
  }}};
});
afterEach(()=>{delete window.__TAURI__;vi.unstubAllGlobals();vi.restoreAllMocks();window.history.replaceState(null,"","#page=01");});
const reads=()=>bridge.call.mock.calls.filter(([op])=>op==="document_get");
it.each([["01","version"],["02","hash"],["01","edit"],["02","edit"]] as const)(
  "SIMULATED displayed document pin reaches the editor from P%s (%s)",async(page,mode)=>{
    window.history.replaceState(null,"","#page="+page);
    read={...read,state:{...read.state,page_id:page}};
    render(<App/>);
    if(page==="01"){
      const recent=await screen.findByRole("region",{name:"最近资料列表"},{timeout:5000});
      fireEvent.click(await within(recent).findByText(/^已保存文档 · 2 篇$/));
    }
    const open=await screen.findByRole("button",{name:page==="01"?pinned.title+" 独立文档 第 1 版":"打开文档 "+pinned.title},{timeout:5000});
    // The directory remains at its original snapshot while Core returns the
    // same ID with a changed version OR a different digest for the same version.
    if(mode==="version")actual={...pinned,version:newer.version};
    if(mode==="hash")actual={...newer,version:pinned.version};
    const since=bridge.call.mock.calls.length;
    fireEvent.click(open);
    await waitFor(()=>expect(window.location.hash).toBe("#page=03"));
    if(mode==="edit"){
      await expectFixedDocumentRead(since);
      await expectEditableDocument(pinnedText);
    }else{
      expect(await screen.findByText(/所选文档固定版本已变化；未打开新版/,{},{timeout:5000})).toBeVisible();
      expect(reads().at(-1)?.[1]).toEqual({document_id:pinned.document_id});
      expect(screen.queryByRole("textbox",{name:"文档草稿"})).not.toBeInTheDocument();
      expect(screen.queryByText(otherText)).not.toBeInTheDocument();
      expect(read.state.drafts).toEqual({});
    }
  },15000);

it.each(["verified","missing digest"] as const)("SIMULATED ledger search document handoff (%s)",async(mode)=>{
  const serve=bridge.call.getMockImplementation()!,open=vi.fn();
  const pin={document_id:pinned.document_id,version:pinned.version,content_sha256:pinned.content_sha256};
  bridge.call.mockImplementation(async(op,p)=>op==="search"?{items:[],transforms:[],documents:[
    {...pin,title:pinned.title,head:pinnedText,content_sha256:mode==="verified"?pin.content_sha256:undefined},
  ]}:serve(op,p));
  render(<SpaceView spaceId="library" uiPageId="02" onOpenDocument={open} onOpenPage={vi.fn()} onInspect={vi.fn()} onNavigate={vi.fn()}/>);
  fireEvent.click(await screen.findByRole("button",{name:"浏览知识账本"}));
  const ledger=within(await screen.findByRole("region",{name:"知识账本"}));
  fireEvent.click(ledger.getByRole("button",{name:"搜索"}));
  const result=within(await ledger.findByRole("list",{name:"普通文档列表"}));
  fireEvent.click(await result.findByRole("button",{name:pinned.title+" · 版本 1"}));
  if(mode==="verified")expect(open).toHaveBeenCalledWith(pin.document_id,undefined,undefined,pin);
  else{
    expect(ledger.getByText(/无法核对搜索结果的文档版本和指纹/)).toBeVisible();
    expect(open).not.toHaveBeenCalled();
  }
});

it.each(["verified","changed"] as const)("SIMULATED export review document handoff (%s)",async(mode)=>{
  const open=vi.fn();
  render(<SpaceView spaceId="exchange" uiPageId="16" onOpenDocument={open} onOpenPage={vi.fn()} onInspect={vi.fn()} onNavigate={vi.fn()}/>);
  fireEvent.click(await screen.findByRole("button",{name:"文档导出"}));
  const item=await screen.findByRole("button",{name:/原资源固定笔记.*第 1 版/});
  if(mode==="changed")actual=newer;
  fireEvent.click(item);
  const review=within(screen.getByRole("region",{name:"导出范围审阅"}));
  if(mode==="verified"){
    fireEvent.click(await review.findByRole("button",{name:"打开文档继续编辑"}));
    expect(open).toHaveBeenCalledWith(pinned.document_id,undefined,undefined,
      {document_id:pinned.document_id,version:pinned.version,content_sha256:pinned.content_sha256});
  }else{
    expect(await review.findByRole("alert")).toHaveTextContent("所选文档版本已变化，未打开新版");
    expect(review.queryByRole("button",{name:"打开文档继续编辑"})).toBeNull();
    expect(review.queryByRole("button",{name:"检查导出内容"})).toBeNull();
    expect(open).not.toHaveBeenCalled();
  }
  expect(bridge.call.mock.calls.some(([op])=>op==="document_export")).toBe(false);
});

async function openResource(){
  // Separate cold App/Core initialization from the fixed-pin route assertion.
  // Require the actual directory query before interacting with its visible result.
  await waitFor(()=>expect(bridge.call.mock.calls.some(([op])=>op==="personal_resources_query")).toBe(true),{timeout:5000});
  fireEvent.click(await screen.findByRole("button",{name:"预览 "+row.title},{timeout:5000}));
  expect(await screen.findByText("固定预览内容")).toBeVisible();
  const before=bridge.call.mock.calls.length;
  fireEvent.click(screen.getByRole("button",{name:"打开编辑与导出"}));
  await waitFor(()=>expect(window.location.hash).toBe("#page=03"));
  return before;
}
async function expectFixedDocumentRead(since:number){
  // A page hash is navigation, not proof that Core's fixed object has been
  // read successfully. Wait for the real transport invocation and its result.
  let callIndex=-1;
  await waitFor(()=>{
    callIndex=bridge.call.mock.calls.findIndex(([op],index)=>index>=since&&op==="document_get");
    expect(callIndex).toBeGreaterThanOrEqual(since);
  },{timeout:5000});
  expect(bridge.call.mock.calls[callIndex]).toEqual(["document_get",{document_id:pinned.document_id}]);
  const result=bridge.call.mock.results[callIndex];
  expect(result.type).toBe("return");
  expect(await result.value).toEqual(pinned);
  // The real reader, not the mock alone, must accept and display the read.
  expect(await screen.findByText("文档已打开。",{},{timeout:5000})).toBeVisible();
}
async function expectEditableDocument(text:string){
  // DocumentEditor is React.lazy (real Tiptap, not mocked). A cold first read
  // may still have its Suspense placeholder after the transport has settled.
  // The startup bound is not a performance acceptance target.
  const editor=await screen.findByRole("textbox",{name:"文档草稿"},{timeout:5000});
  expect(editor).toBeVisible();
  expect(editor).toHaveAttribute("contenteditable","true");
  expect(editor).toHaveTextContent(text);
  return editor;
}
function revealTabs(){
  const more=screen.getByTitle("更多");
  if(!more.closest("details")!.open)fireEvent.click(more);
  const layout=screen.getByTitle("布局与面板");
  fireEvent.click(layout);fireEvent.click(screen.getByRole("button",{name:"显示标签栏"}));fireEvent.click(layout);
}
async function parkReader(){
  const back=await screen.findByRole("button",{name:"返回我的资源"});
  back.focus();fireEvent.click(back);
  await waitFor(()=>expect(window.location.hash).toBe("#page=23"));
  const restored=await screen.findByRole("button",{name:"预览 "+row.title});
  await waitFor(()=>expect(restored).toHaveFocus());
}

it("SIMULATED an empty P23 opens the actual reader to write a note without automatically creating a document",async()=>{
  const serve=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async(op,p)=>{
    if(op==="personal_resources_query")return {...directory,revision,total:0,items:[]};
    if(op==="documents_list")return {documents:[],snapshot_count:0,next_cursor:null};
    return serve(op,p);
  });
  render(<App/>);
  await waitFor(()=>expect(bridge.call.mock.calls.some(([op])=>op==="personal_resources_query")).toBe(true),{timeout:5000});
  expect(await screen.findByText("还没有可浏览的资源",{},{timeout:5000})).toBeVisible();
  expect(screen.getByRole("button",{name:"添加资料"})).toBeEnabled();
  fireEvent.click(await screen.findByRole("button",{name:"打开阅读与编辑写笔记"},{timeout:5000}));
  await waitFor(()=>expect(window.location.hash).toBe("#page=03"));
  expect(await screen.findByRole("button",{name:"新建原创笔记"})).toBeEnabled();
  expect(screen.getByRole("button",{name:"导入第一份资料"})).toBeEnabled();
  expect(bridge.call.mock.calls.some(([op])=>/^(documents?_(draft|patch|save|create|restore|export|export_save)|source_(import|job_transform)|anchor_create|reading_place_write|job_(enqueue|execute)|personal_resources_organize)$/.test(op))).toBe(false);
  expect(read.state.drafts).toEqual({});
  expect(read.state.pending_original).toBeNull();
  fireEvent.click(await screen.findByRole("button",{name:"返回我的资源"}));
  await waitFor(()=>expect(window.location.hash).toBe("#page=23"));
  expect(await screen.findByRole("button",{name:"打开阅读与编辑写笔记"})).toBeEnabled();
},15000);

it("SIMULATED P23 first fixed-document refusal remains closed through real Dock parking and native reactivation",async()=>{
  actual=newer;
  render(<App/>);
  await openResource();
  expect(await screen.findByText(/所选文档固定版本已变化；未打开新版/)).toBeVisible();
  expect(screen.queryByRole("textbox",{name:"文档草稿"})).not.toBeInTheDocument();
  revealTabs();
  const readerTab=screen.getByRole("tab",{name:"阅读与编辑"});
  expect(readerTab).toHaveAttribute("aria-selected","true");
  await parkReader();
  // Wait for retained effects; neither the parked reader nor reactivation may
  // load a version rejected on its first fixed-object visit.
  await act(async()=>{await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));});
  expect(readerTab).toBeInTheDocument();
  readerTab.focus();fireEvent.keyDown(readerTab,{key:"Enter"});
  await waitFor(()=>expect(window.location.hash).toBe("#page=03"));
  await act(async()=>{await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));});
  // Same pane identity even if a bug changed its title while hidden.
  expect(screen.queryByRole("textbox",{name:"文档草稿"})).not.toBeInTheDocument();
  expect(screen.queryByText(otherText)).not.toBeInTheDocument();
  expect(screen.getByText(/所选文档固定版本已变化；未打开新版/)).toBeVisible();
  expect(reads().length).toBeGreaterThan(0);
  expect(read.state.drafts).toEqual({});
  expect(read.state.pending_original).toBeNull();
  expect(bridge.call.mock.calls.some(([op])=>/^(documents?_(draft|patch|save|create|restore|export|export_save)|source_(import|job_transform)|anchor_create|reading_place_write|job_(enqueue|execute))$/.test(op))).toBe(false);
  expect(bridge.call.mock.calls.filter(([op])=>op==="personal_resources_organize").every(([,request])=>request.body.action==="viewed")).toBe(true);
},15000);

it("SIMULATED a successfully opened fixed resource survives real Dock reactivation and remains editable",async()=>{
  render(<App/>);
  const since=await openResource();
  await expectFixedDocumentRead(since);
  await expectEditableDocument(pinnedText);
  revealTabs();
  // A successful P23 read must not globally freeze ordinary editor operations.
  // A later explicit current-version click is handled by the normal reader's
  // document_get; simply park and return with the same version here.
  await parkReader();
  const target=await screen.findByRole("tab",{name:pinned.title});
  target.focus();fireEvent.keyDown(target,{key:"Enter"});
  await waitFor(()=>expect(window.location.hash).toBe("#page=03"));
  await expectEditableDocument(pinnedText);
  expect(screen.queryByText(/未打开新版/)).not.toBeInTheDocument();
  expect(reads().length).toBeGreaterThan(0);
  const returned=screen.getByRole("textbox",{name:"文档草稿"}) as HTMLElement & {editor:Editor};
  act(()=>{returned.editor.commands.setContent({type:"doc",content:[{type:"paragraph",attrs:{block_id:"p1"},content:[{type:"text",text:"用户正常编辑保留"}]}]},{emitUpdate:true});});
  expect(returned).toHaveTextContent("用户正常编辑保留");
  expect(screen.getByRole("button",{name:"保存草稿"})).toBeEnabled();
},15000);

it.each(["reader-current","library-current","library-other"] as const)("SIMULATED rejected fixed resource does not block an explicit new document selection (%s)",async(mode)=>{
  actual=newer;
  render(<App/>);await openResource();
  expect(await screen.findByText(/所选文档固定版本已变化；未打开新版/)).toBeVisible();
  expect(screen.queryByText(otherText)).not.toBeInTheDocument();
  let host:HTMLElement|undefined;
  if(mode!=="reader-current"){
    fireEvent.click(within(screen.getByRole("navigation",{name:"工作区入口"})).getByRole("button",{name:"资料库"}));
    await waitFor(()=>expect(window.location.hash).toBe("#page=02"));
    host=await screen.findByRole("region",{name:"资料库文档视图"});
  }
  const selected=mode==="library-other"?another:newer;
  const open=await (host?within(host):screen).findByRole("button",{name:"打开文档 "+selected.title});
  const before=reads().length;
  open.focus();fireEvent.click(open);
  await waitFor(()=>expect(window.location.hash).toBe("#page=03"));
  await expectEditableDocument(selected.text_projection);
  expect(reads().length).toBeGreaterThan(before);
  expect(reads().at(-1)?.[1]).toEqual({document_id:selected.document_id});
  expect(screen.queryByText(/所选文档固定版本已变化；未打开新版/)).not.toBeInTheDocument();
  expect(read.state.drafts).toEqual({});
  expect(read.state.pending_original).toBeNull();
  expect(bridge.call.mock.calls.some(([op])=>/^(documents?_(draft|patch|save|create|restore|export|export_save)|source_(import|job_transform)|anchor_create|reading_place_write|job_(enqueue|execute))$/.test(op))).toBe(false);
  expect(bridge.call.mock.calls.filter(([op])=>op==="personal_resources_organize").every(([,request])=>request.body.action==="viewed")).toBe(true);
},15000);

it.each(["verified","changed","missing"] as const)("SIMULATED P23 opens the real fixed rubric owner and returns to the retained resource (%s)",async mode=>{
 const rubric={schema:"archeaxis.machine-rubric/v1",request_id:"p23-dock-rubric",title:"资源库固定准则",purpose:"对照独立资料",criteria:[{criterion_id:"c1",label:"独立来源一致",expectation:"依据必须匹配固定原文"}],sources:[]};
 const rubricId=await documentRequestIdentity(rubric.request_id),rubricSha="d".repeat(64);
 const saved={document_id:rubricId,version:1,content_sha256:rubricSha,title:rubric.title,source_id:null,source_revision:null,editor_json:{type:"doc",attrs:{archeaxis_machine_rubric:rubric},content:[]},blocks:[],text_projection:""};
 const rubricRow:ResourceItem={...row,pin:{kind:"document",id:rubricId,revision:"1:"+rubricSha},title:rubric.title,page:"14",library:"ai",category:"rubric",summary:"评测标准",updated_at:null};
 const rubricDirectory:ResourcePage={...directory,items:[rubricRow],facets:{...directory.facets,categories:["rubric"]}};
 const original=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation(async(op:string,p:any={})=>{
   if(op==="personal_resources_query")return {...rubricDirectory,revision};
   if(op==="personal_resources_preview"){expect(p.body.pin).toEqual(rubricRow.pin);return {...scope,revision,item:{...rubricRow,detail:"评测准则资源摘要"},related:[]};}
   if(op==="document_version"&&p.document_id===rubricId){
     expect(p).toEqual({document_id:rubricId,version:1});
     if(mode==="missing")throw new Error("unavailable");
     return mode==="changed"?{...saved,content_sha256:"e".repeat(64)}:saved;
   }
   if(op==="machine_contexts_list")return {items:[],next_cursor:null};
   return original(op,p);
 });
 render(<App/>);
 const trigger=await screen.findByRole("button",{name:"预览 "+rubric.title},{timeout:5000});
 const list=screen.getByRole("region",{name:"资源浏览区"});
 list.scrollTop=640;fireEvent.scroll(list);fireEvent.click(trigger);
 expect(await screen.findByText("评测准则资源摘要")).toBeVisible();
 await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="personal_resources_organize")).toHaveLength(1));
 const open=screen.getByRole("button",{name:"打开固定评测准则"});open.focus();fireEvent.click(open);
 await waitFor(()=>expect(window.location.hash).toBe("#page=14"));
 const region=await screen.findByRole("region",{name:"固定评测准则"});
 expect(region).toBeVisible();
 if(mode==="verified"){
   expect(await within(region).findByText("独立来源一致")).toBeVisible();
   expect(region).toHaveTextContent("依据必须匹配固定原文");
   expect(region).toHaveTextContent("第 1 版");expect(region).toHaveTextContent("日期未记录");
   expect(screen.queryByText(/已选评测准则：资源库固定准则/)).not.toBeInTheDocument();
 }else{
   expect(await within(region).findByRole("alert")).toHaveTextContent("未替换为其他版本");
   expect(within(region).queryByText("独立来源一致")).not.toBeInTheDocument();
 }
 expect(bridge.call.mock.calls.filter(([op,p])=>op==="document_version"&&p.document_id===rubricId)).toEqual([["document_version",{document_id:rubricId,version:1}]]);
 const back=await screen.findByRole("button",{name:"返回我的资源"});back.focus();fireEvent.click(back);
 await waitFor(()=>expect(window.location.hash).toBe("#page=23"));
 const restored=await screen.findByRole("button",{name:"预览 "+rubric.title});
 await waitFor(()=>expect(restored).toHaveFocus());
 expect(restored).toHaveAttribute("aria-pressed","true");
 expect(await screen.findByText("评测准则资源摘要")).toBeVisible();
 expect(screen.getByRole("region",{name:"资源浏览区"}).scrollTop).toBe(640);
 expect(bridge.call.mock.calls.filter(([op])=>op==="personal_resources_organize")).toHaveLength(1);
 expect(bridge.call.mock.calls.some(([op])=>/^(machine_rubric_create|machine_evaluation_create|document_create|document_draft|machine_answer|machine_retest)$/.test(op))).toBe(false);
 expect(read.state.drafts).toEqual({});expect(read.state.pending_original).toBeNull();
},15000);

async function selectLibraryTool(label:string){
  // The refused guard can retain the already-open existing rail level.
  const retained=screen.queryByRole("button",{name:label});
  if(retained){fireEvent.click(retained);return;}
  const branch=await screen.findByRole("button",{name:"关系与来源"},{timeout:5000});
  if(branch.getAttribute("aria-expanded")==="false")fireEvent.click(branch);
  fireEvent.click(await screen.findByRole("button",{name:label},{timeout:5000}));
}
async function startExactLibrary(){
  window.history.replaceState(null,"","#page=02");
  read={...read,state:{...read.state,page_id:"02"}};
  render(<App/>);
  await screen.findByRole("button",{name:"打开文档 "+pinned.title},{timeout:5000});
}
async function acceptCurrentLeave(){
  const dialog=await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button",{name:"仍然离开"}));
}
it.each([["04","双链与图谱"],["21","画布与表达"]])("SIMULATED shared P%s returns the exact library selection and filter",async(page,label)=>{
  await startExactLibrary();
  const query=await screen.findByLabelText("筛选已加载文档标题与来源");
  fireEvent.change(query,{target:{value:"原资源固定"}});
  expect(screen.getByRole("button",{name:"打开文档 "+pinned.title})).toBeVisible();
  expect(screen.queryByRole("button",{name:"打开文档 "+another.title})).toBeNull();
  await selectLibraryTool(label);
  await waitFor(()=>expect(window.location.hash).toBe("#page="+page));
  expect(screen.getByRole("navigation",{name:"工作区入口"}).querySelector('[aria-current="page"]')).toHaveAttribute("data-page-id","02");
  fireEvent.click(screen.getByRole("button",{name:"返回资料库"}));
  await waitFor(()=>expect(window.location.hash).toBe("#page=02"));
  expect(screen.getByLabelText("筛选已加载文档标题与来源")).toBe(query);
  expect(query).toHaveValue("原资源固定");
  expect(screen.getByRole("button",{name:"打开文档 "+pinned.title})).toBeVisible();
  expect(screen.queryByRole("button",{name:"打开文档 "+another.title})).toBeNull();
  expect(bridge.call.mock.calls.some(([op])=>op==="document_draft"||op==="document_create")).toBe(false);
},20000);
it("SIMULATED only the accepted library visit owns the shared graph and canvas, then ordinary learning is independent",async()=>{
  await startExactLibrary();
  const query=await screen.findByLabelText("筛选已加载文档标题与来源");
  fireEvent.change(query,{target:{value:"原资源固定"}});
  await selectLibraryTool("双链与图谱");
  await waitFor(()=>expect(window.location.hash).toBe("#page=04"));
  expect(await screen.findByRole("button",{name:"返回资料库"})).toBeVisible();
  expect(screen.queryByRole("tablist",{name:"学习库功能"})).not.toBeInTheDocument();
  await selectLibraryTool("画布与表达");
  await waitFor(()=>expect(window.location.hash).toBe("#page=21"));
  expect(screen.getByRole("navigation",{name:"工作区入口"}).querySelector('[aria-current="page"]')).toHaveAttribute("data-page-id","02");
  fireEvent.click(screen.getByRole("button",{name:"返回资料库"}));
  await waitFor(()=>expect(window.location.hash).toBe("#page=02"));
  expect(screen.getByLabelText("筛选已加载文档标题与来源")).toBe(query);
  expect(query).toHaveValue("原资源固定");
  fireEvent.click(screen.getByRole("button",{name:"学习库"}));
  await waitFor(()=>expect(window.location.hash).toBe("#page=06"));
  fireEvent.click(await screen.findByRole("tab",{name:"双链与图谱"},{timeout:5000}));
  await waitFor(()=>expect(window.location.hash).toBe("#page=04"));
  expect(await screen.findByRole("button",{name:"返回学习库"})).toBeVisible();
  expect(screen.queryByRole("button",{name:"返回资料库"})).not.toBeInTheDocument();
  expect(bridge.call.mock.calls.some(([op])=>op==="document_draft"||op==="document_create")).toBe(false);
},20000);
it("SIMULATED shared graph returns the exact retained dirty document and fixed version after deliberate guard decisions",async()=>{
  await startExactLibrary();
  const since=bridge.call.mock.calls.length;
  fireEvent.click(await screen.findByRole("button",{name:"打开文档 "+pinned.title},{timeout:5000}));
  await expectFixedDocumentRead(since);
  const editor=await expectEditableDocument(pinnedText);
  // jsdom supplies no layout dimensions; exercise the actual sidebar transport.
  const width=Object.getOwnPropertyDescriptor(HTMLElement.prototype,"clientWidth")?.get;
  vi.spyOn(HTMLElement.prototype,"clientWidth","get").mockImplementation(function(this:HTMLElement){
    return this.matches(".app-center,.stitch-reader-page,.stitch-library-browser,.aaos-learning-library-tabs")?1000:width?.call(this)??0;
  });
  window.dispatchEvent(new Event("resize"));
  const text=" 保留关联草稿";
  act(()=>{(editor as HTMLElement&{editor:Editor}).editor.commands.insertContent(text);});
  await waitFor(()=>expect(editor).toHaveTextContent("保留关联草稿"));
  await selectLibraryTool("双链与图谱");
  let dialog=await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button",{name:"留在本页"}));
  expect(window.location.hash).toBe("#page=03");
  expect(editor).toHaveTextContent("保留关联草稿");
  await selectLibraryTool("双链与图谱");await acceptCurrentLeave();
  await waitFor(()=>expect(window.location.hash).toBe("#page=04"));
  actual=newer;
  fireEvent.click(screen.getByRole("button",{name:"返回资料库 · 阅读与编辑"}));
  await acceptCurrentLeave();
  await waitFor(()=>expect(window.location.hash).toBe("#page=03"));
  const resumed=await screen.findByRole("textbox",{name:"文档草稿"},{timeout:5000});
  expect(resumed).toBe(editor);
  expect(resumed).toHaveTextContent(pinnedText);
  expect(resumed).toHaveTextContent("保留关联草稿");
  expect(resumed).not.toHaveTextContent(otherText);
  expect(bridge.call.mock.calls.some(([op])=>op==="document_draft"||op==="document_create")).toBe(false);
},20000);
it.each(["04","21"])("SIMULATED ordinary direct P%s still belongs to learning without a library visit",async(page)=>{
  window.history.replaceState(null,"","#page="+page);
  read={...read,state:{...read.state,page_id:page}};
  render(<App/>);
  expect(await screen.findByRole("button",{name:"返回学习库"},{timeout:5000})).toBeVisible();
  expect(screen.getByRole("navigation",{name:"工作区入口"}).querySelector('[aria-current="page"]')).toHaveAttribute("data-page-id","06");
  expect(screen.queryByRole("button",{name:"返回资料库"})).toBeNull();
},15000);
it("SIMULATED actual App and retained Dock preserve the selected capability leaf and its directory opener",async()=>{
  window.history.replaceState(null,"","#page=17");
  read={...read,state:{...read.state,page_id:"17"}};
  render(<App/>);
  const search=await screen.findByRole("textbox",{name:"查找能力"},{timeout:5000});
  fireEvent.change(search,{target:{value:"CAP-0080#1"}});
  const row=document.querySelector<HTMLElement>('[data-task-id="CAP-0080#1"]')!;
  const opener=within(row).getByRole("button",{name:"查看所属能力"});
  fireEvent.click(opener);
  await waitFor(()=>expect(window.location.hash).toBe("#capability/CAP-0080/entry/CAP-0080%231"));
  expect(await screen.findByRole("region",{name:"已选能力细项"})).toHaveAttribute("data-selected-task-id","CAP-0080#1");
  fireEvent.click(screen.getByRole("button",{name:"返回能力目录"}));
  await waitFor(()=>expect(window.location.hash).toBe("#page=17"));
  expect(screen.getByRole("textbox",{name:"查找能力"})).toBe(search);
  expect(search).toHaveValue("CAP-0080#1");
  expect(within(row).getByRole("button",{name:"查看所属能力"})).toBe(opener);
},15000);

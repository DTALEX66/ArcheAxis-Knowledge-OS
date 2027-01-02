import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ResourceItem, ResourcePage } from "../api/personalResources";
import { ApiError } from "../api/client";
import { useLayoutEffect,type ReactNode } from "react";
import { CoreReadingPlaceProvider,useCoreReadingPlace } from "../presentation/useCoreReadingPlace";
import type { ReadingSnapshot } from "../presentation/coreReadingPlace";
import { OrbitReading } from "../spaces/OrbitReading";

const bridge = vi.hoisted(() => ({
  call: vi.fn(), server: {workspace_id: "pin-test", restore_epoch: "original"},
}));
vi.mock("../api/core", () => ({coreCommand: bridge.call}));
vi.mock("../presentation/useCoreWorkingState", () => ({useOptionalCoreWorkingState: () => bridge}));
const digest = "a".repeat(64);
const pin = {source_id: "src_first", source_revision: digest, sha256: digest};
const source = {...pin, original_name: "同名.txt", imported_at: "2026-01-01"};
const resume = {anchor_id:"a_old", position:JSON.stringify({type:"text", start:6, end:12, checksum:digest, location_status:"located"})};
const proof = {...pin, ...resume, scope:"locator_provenance_only", current_source_revision:digest, status:"CURRENT"};
const recent = Array.from({length:500}, (_, i) => ({
  ...source, source_id:"src_"+i, sha256:"b".repeat(64), source_revision:"b".repeat(64),
}));
const onRead = vi.fn(() => true);
const view = () => <OrbitReading documents={[]} onNavigate={vi.fn()} onRead={onRead}/>;
let authority:ReadingSnapshot;
const scope=()=>({workspace_id:bridge.server.workspace_id,restore_epoch:bridge.server.restore_epoch});
const absence=(status:"empty"|"no_place"):ReadingSnapshot=>({...scope(),revision:0,status,locator:null,place:null,saved_at:null});
const at="2026-12-19T10:00:00Z";
const viewedDoc:ResourceItem={
  pin:{kind:"document",id:"seen-doc",revision:"3:"+"d".repeat(64)},
  title:"打开过的笔记",category:"note",library:"materials",version:3,page:"03",
  summary:"查看记录",format:"txt",tags:[],status:"saved",created_at:at,updated_at:at,
  source_id:null,source_revision:null,preview:"text",ai_status:"not_granted",ai_scope:null,
  relations:[],detail:null,locator:null,current:true,permissions:{read:true,organize:false},
  favorite:false,collections:[],viewed_at:"2026-12-26T18:11:10Z",
};
const viewedSource:ResourceItem={
  ...viewedDoc,pin:{kind:"source",id:"seen-source",revision:"e".repeat(64)},
  title:"打开过的原件.txt",category:"source",version:null,source_id:"seen-source",
  source_revision:"e".repeat(64),viewed_at:"2026-12-25T10:09:08Z",
};
const viewedPage=(items:ResourceItem[]=[]):ResourcePage=>({
  schema:"archeaxis.personal-resources/v1",...scope(),revision:7,total:items.length,
  items,next_cursor:null,collections:[],views:[],
  facets:{categories:[...new Set(items.map(row=>row.category))],formats:items.length?["txt"]:[],
    tags:[],statuses:items.length?["saved"]:[],ai_statuses:items.length?["not_granted"]:[]},
});
const viewedRequest=()=>["personal_resources_query",{body:{...scope(),view:"viewed",sort:"viewed_desc",filter:{library:"materials"},limit:20}}];
const viewedCalls=()=>bridge.call.mock.calls.filter(([op])=>op==="personal_resources_query");
const noReadingWrite=()=>expect(bridge.call.mock.calls.filter(([op])=>op==="reading_place_write")).toEqual([]);
const useDocumentPin=(p:typeof documentPin)=> {
  const {paragraph,...place}=p;
  authority={...scope(),revision:1,status:"resumable",place,locator:{type:"paragraph",block_id:p.block_id,paragraph},saved_at:at};
};
function Scope({children}:{children:ReactNode}){
  const session=useCoreReadingPlace()?.session;
  const epoch=bridge.server.restore_epoch;
  useLayoutEffect(()=>{session?.setScope(scope());},[session,epoch]);
  return children;
}
function scoped(ui:ReactNode){return <CoreReadingPlaceProvider><Scope>{ui}</Scope></CoreReadingPlaceProvider>;}
function renderScoped(ui:ReactNode){const mounted=render(scoped(ui));return {...mounted,rerender:(next:ReactNode)=>mounted.rerender(scoped(next))};}
const button = (name:string) => screen.queryByRole("button",{name});
const read = async (op:string) => {
  if (op==="reading_place_read") return structuredClone(authority);
  if (op==="sources_list") return {sources:recent};
  if (op==="source_get") return source;
  if (op==="anchor_resolve") return proof;
  throw Error(op);
};
beforeEach(() => {
  bridge.server.restore_epoch = "original";
  bridge.call.mockImplementation(read);
  authority={...scope(),revision:1,status:"resumable",place:{kind:"source",source_id:pin.source_id,source_revision:digest,anchor_id:resume.anchor_id},locator:{type:"text",start:6,end:12,checksum:digest},saved_at:at};
});
afterEach(() => {
  cleanup();
  localStorage.removeItem('aaos.reading-place.v1.["pin-test","original"]');
  bridge.call.mockReset();
  onRead.mockClear();
});

it("keeps namesake recent rows distinct, with no implied review task or change to the saved pin",async()=>{
  renderScoped(view());
  const recentRows=within(screen.getByRole("region",{name:"最近资料列表"}));
  await screen.findByRole("button",{name:"继续阅读"});
  fireEvent.click(await recentRows.findByText(/最近导入 · 5 份/));
  expect(recentRows.queryByText("正在读取最近打开记录…")).toBeNull();
  expect(viewedCalls()).toEqual([]);
  const second=await recentRows.findByRole("button",{name:/同名\.txt.*固定原件 · 同名 2/});
  expect(recentRows.queryByText("待核对")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"卡片视图"}));
  expect(within(second).getByText("固定原件 · 同名 2 · 2026-01-01")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"列表视图"}));
  expect(within(second).getByText("2026-01-01")).toBeVisible();
  fireEvent.click(second);
  expect(onRead).toHaveBeenCalledWith({source_id:"src_1",source_revision:"b".repeat(64),sha256:"b".repeat(64)});
  fireEvent.click(screen.getByRole("button",{name:"继续阅读"}));
  expect(onRead).toHaveBeenLastCalledWith({...pin,resume});
});

it.each(["500 newer namesakes", "unavailable list"])("resumes by source and anchor identity with %s",async scenario => {
  if (scenario==="unavailable list") bridge.call.mockImplementation(async op => {
    if (op==="sources_list") throw Error("offline");
    return read(op);
  });
  renderScoped(view());
  const continueButton=await screen.findByRole("button",{name:"继续阅读"});
  const recent=within(screen.getByRole("region",{name:"最近资料"}));
  const card=within(screen.getByRole("region",{name:"接续阅读"}));
  expect(recent.queryByRole("button",{name:"继续阅读"})).toBeNull();
  expect(card.getByText("上次阅读位置")).toBeVisible();
  expect(card.getByRole("button",{name:"继续阅读"})).toBe(continueButton);
  expect(card.getByText("已固定此原件")).toBeInTheDocument();
  expect(card.queryByText(digest.slice(0,12),{exact:false})).toBeNull();
  fireEvent.click(continueButton);
  expect(bridge.call).toHaveBeenCalledWith("source_get", {source_id:pin.source_id});
  expect(bridge.call).toHaveBeenCalledWith("anchor_resolve", {source_id:pin.source_id,anchor_id:resume.anchor_id});
  expect(onRead).toHaveBeenCalledWith({...pin,resume});
  expect(button("导入资料")).toBeEnabled();
  expect(button("导入第一份资料")).toBeNull();
});

it.each([
  ["wrong original", "source_get", {...source, source_id:"src_other"}],
  ["different bytes", "source_get", {...source, sha256:"b".repeat(64)}],
  ["different revision", "source_get", {...source, source_revision:"b".repeat(64)}],
  ["wrong anchor", "anchor_resolve", {...proof,anchor_id:"another"}],
  ["shifted position", "anchor_resolve", {...proof,position:resume.position.replace("12","15")}],
  ["stale extraction", "anchor_resolve", {...proof,status:"STALE"}],
  ["different live revision", "anchor_resolve", {...proof,current_source_revision:"b".repeat(64)}],
] as const)("refuses %s without replacing the saved pin",async (_,operation,wrong) => {
  const stored = localStorage.getItem('aaos.reading-place.v1.["pin-test","original"]');
  bridge.call.mockImplementation(async op => op===operation ? wrong : read(op));
  renderScoped(view());
  expect(await screen.findByRole("alert")).toHaveTextContent(/版本|引文/);
  expect(button("继续阅读")).toBeNull();
  expect(onRead).not.toHaveBeenCalled();
  expect(localStorage.getItem('aaos.reading-place.v1.["pin-test","original"]')).toBe(stored);
});

it("opens only the fixed original when the saved locator is unavailable",async () => {
  const key='aaos.reading-place.v1.["pin-test","original"]';
  const stored=localStorage.getItem(key);
  bridge.call.mockImplementation(async op => {
    if(op==="anchor_resolve") throw new ApiError(404,"anchor unavailable");
    return read(op);
  });
  renderScoped(view());
  const next=within(screen.getByRole("region",{name:"接续阅读"}));
  expect(await next.findByRole("alert")).toHaveTextContent("找不到该版本的已保存引文");
  expect(next.queryByRole("button",{name:"继续阅读"})).toBeNull();
  fireEvent.click(next.getByRole("button",{name:"打开固定版本"}));
  expect(onRead.mock.calls).toEqual([[{...pin,originalOnly:true}]]);
  expect(localStorage.getItem(key)).toBe(stored);
});

it.each([404,503])("separates unavailable metadata from a missing original (%i)",async code => {
  bridge.call.mockImplementation(async op => {
    if (op==="source_get") throw new ApiError(code,"source unavailable");
    return read(op);
  });
  renderScoped(view());
  const message = await screen.findByRole("alert");
  expect(message).toHaveTextContent(code===404 ? /找不到已保存的原件/ : /暂时无法核对/);
  expect(button("继续阅读")).toBeNull();
  expect(button("导入资料")).toBeEnabled();
  expect(button("导入第一份资料")).toBeNull();
});

const documentPin={kind:"document" as const,document_id:"B",version:1,block_id:"段落:二",paragraph:2,content_sha256:digest};
const firstBlock={kind:"paragraph",block_id:"first",text_projection:"第一段"};
const targetBlock={kind:"paragraph",block_id:documentPin.block_id,text_projection:"第二段"};
const fixedDocument={document_id:"B",version:1,content_sha256:digest,title:"B 观测记录",blocks:[
  {kind:"heading",block_id:"heading",text_projection:"小节"},firstBlock,
  {kind:"paragraph",block_id:"blank",text_projection:"  "},targetBlock,
]};
const summary={document_id:"B",version:2,content_sha256:"c".repeat(64),title:"列表中的标题",source_id:null,source_revision:null};
const nextReading=()=>within(screen.getByRole("region",{name:"接续阅读"}));
const versionCalls=()=>bridge.call.mock.calls.filter(([op])=>op==="document_version");

it("opens the version shown on a document-only recent card without silently requesting the latest document",async()=>{
  authority=absence("empty");
  bridge.call.mockImplementation(async op=>op==="sources_list"?{sources:[]}:read(op));
  const open=vi.fn(),latest=vi.fn();
  renderScoped(<OrbitReading documents={[summary]} onNavigate={vi.fn()} onRead={onRead} onReference={open} onOpenDocument={latest}/>);
  fireEvent.click(await screen.findByText("已保存文档 · 1 篇"));
  expect(open).not.toHaveBeenCalled();
  const item=screen.getByRole("button",{name:/列表中的标题.*文档 V2/});
  expect(item).toBeVisible();
  fireEvent.click(item);
  expect(open).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith({kind:"document",document_id:"B",version:2},summary.content_sha256);
  expect(latest).not.toHaveBeenCalled();
  expect(onRead).not.toHaveBeenCalled();
});

it.each(["newer summary","absent from 500 summaries","conflicting cached title"])("binds the title to the checked document with %s",async scenario=>{
  const docs=scenario==="newer summary" ? [summary] : scenario==="conflicting cached title" ?
    [{...summary,version:1,content_sha256:digest}] : Array.from({length:500},(_,i)=>({...summary,document_id:"other"+i}));
  useDocumentPin(documentPin);
  bridge.call.mockImplementation(async op=>op==="document_version" ? fixedDocument : read(op));
  const open=vi.fn(), latest=vi.fn();
  renderScoped(<OrbitReading documents={docs} onNavigate={vi.fn()} onRead={onRead} onReference={open} onOpenDocument={latest}/>);
  const next=nextReading();
  expect(await next.findByText(fixedDocument.title)).toBeVisible();
  expect(next.getByText("固定文档 V1 · 第 2 段")).toBeVisible();
  expect(versionCalls()).toEqual([["document_version",{document_id:"B",version:1}]]);
  fireEvent.click(next.getByRole("button",{name:"继续阅读"}));
  expect(open).toHaveBeenCalledWith({kind:"document",document_id:"B",version:1,block_id:documentPin.block_id},digest);
  expect(latest).not.toHaveBeenCalled();
  expect(onRead).not.toHaveBeenCalled();
});

it.each([
  ["another ID",{document_id:"A"}], ["new revision",{version:2}], ["wrong bytes",{content_sha256:"b".repeat(64)}],
  ["missing block",{blocks:[firstBlock]}], ["shifted paragraph",{blocks:[targetBlock,firstBlock]}],
  ["heading instead of paragraph",{blocks:[firstBlock,{...targetBlock,kind:"heading"}]}],
  ["empty paragraph",{blocks:[firstBlock,{...targetBlock,text_projection:"  "}]}],
  ["ambiguous block",{blocks:[firstBlock,targetBlock,targetBlock]}],
] as const)("never pinpoints an unverified location for %s and does not replace the pin",async (_,change)=>{
  useDocumentPin(documentPin);
  const key='aaos.reading-place.v1.["pin-test","original"]', stored=localStorage.getItem(key);
  bridge.call.mockImplementation(async op=>op==="document_version" ? {...fixedDocument,...change} : read(op));
  const open=vi.fn(), latest=vi.fn();
  renderScoped(<OrbitReading documents={[summary]} onNavigate={vi.fn()} onRead={onRead} onReference={open} onOpenDocument={latest}/>);
  const next=nextReading();
  expect(await next.findByRole("alert")).toHaveTextContent(/版本不符|对应段落/);
  expect(next.queryByRole("button",{name:"继续阅读"})).toBeNull();
  expect(open).not.toHaveBeenCalled();
  const openFixed=next.queryByRole("button",{name:"打开固定版本"});
  if("blocks" in change){
    expect(next.getByText("已保存位置无法续读")).toBeVisible();
    expect(next.getByText(fixedDocument.title)).toBeVisible();
    expect(openFixed).not.toBeNull();
    fireEvent.click(openFixed!);
    expect(open).toHaveBeenCalledWith({kind:"document",document_id:"B",version:1},digest);
  }else{
    expect(next.queryByText(/观测记录|列表中的标题/)).toBeNull();
    expect(openFixed).toBeNull();
  }
  expect(bridge.call.mock.calls.map(([op])=>op).sort()).toEqual(["document_version","reading_place_read","sources_list"]);
  expect(localStorage.getItem(key)).toBe(stored);
  expect(latest).not.toHaveBeenCalled();
});

it.each([404,503])("does not borrow the latest title after a pinned document read fails (%i)",async code=>{
  useDocumentPin(documentPin);
  bridge.call.mockImplementation(async op=>{
    if(op!=="document_version")return read(op);
    if(versionCalls().length===1)throw new ApiError(code,"unavailable");
    return fixedDocument;
  });
  renderScoped(<OrbitReading documents={[summary]} onNavigate={vi.fn()} onRead={onRead}/>);
  const next=nextReading();
  expect(await next.findByRole("alert")).toHaveTextContent(code===404 ? /找不到已保存的文档版本/ : /暂时无法核对文档版本/);
  expect(next.queryByText(summary.title)).toBeNull();
  expect(button("继续阅读")).toBeNull();
  expect(versionCalls()).toHaveLength(1);
  if(code===404)expect(button("重新核对")).toBeNull();
  else {
    fireEvent.click(next.getByRole("button",{name:"重新核对"}));
    expect(await next.findByText(fixedDocument.title)).toBeVisible();
    expect(next.getByText("阅读位置待核对")).toBeVisible();
    expect(next.queryByRole("button",{name:"继续阅读"})).toBeNull();
    expect(versionCalls()).toHaveLength(2);
  }
});

it("reopens the exact fixed PDF page/count through the ordinary Continue action",async()=>{
  authority={...authority,place:{kind:"pdf_page",source_id:pin.source_id,source_revision:digest,page:2},
    locator:{type:"pdf_page",source_revision:digest,page:2,page_count:3}};
  bridge.call.mockImplementation(async (op:string,payload?:Record<string,unknown>)=>{
    if(op==="reading_place_read"&&payload?.source_id)return {source_id:pin.source_id,source_revision:digest,page_count:3};
    if(op==="source_get")return {...source,original_name:"固定.pdf"};
    return read(op);
  });
  renderScoped(view());
  fireEvent.click(await screen.findByRole("button",{name:"继续阅读"}));
  expect(onRead).toHaveBeenCalledWith({...pin,pdfPage:2,pdfPageCount:3});
  expect(bridge.call).toHaveBeenCalledWith("reading_place_read",{source_id:pin.source_id,source_revision:digest});
  expect(bridge.call.mock.calls.some(([op])=>op==="reading_place_write"||op==="anchor_resolve")).toBe(false);
});

it("a changed PDF count offers fixed-original-only fallback, never false Continue",async()=>{
  authority={...authority,place:{kind:"pdf_page",source_id:pin.source_id,source_revision:digest,page:2},
    locator:{type:"pdf_page",source_revision:digest,page:2,page_count:3}};
  bridge.call.mockImplementation(async (op:string,payload?:Record<string,unknown>)=>{
    if(op==="reading_place_read"&&payload?.source_id)return {source_id:pin.source_id,source_revision:digest,page_count:4};
    return read(op);
  });
  renderScoped(view());
  expect(await screen.findByRole("alert")).toHaveTextContent("固定 PDF 页数不符");
  expect(button("继续阅读")).toBeNull();
  fireEvent.click(await screen.findByRole("button",{name:"打开固定版本"}));
  expect(onRead).toHaveBeenCalledWith({...pin,originalOnly:true});
});

it("offers only the fixed original when the saved PDF line anchor cannot be reverified",async () => {
  authority={...authority,locator:{type:"pdf_line",job_id:"pdf",attempt:1,kind:"line",path:["page-2","line-8"],char_start:4,char_end:18,result_sha256:digest,checksum:digest}};
  renderScoped(view());
  fireEvent.click(await screen.findByRole("button",{name:"打开固定版本"}));
  expect(button("继续阅读")).toBeNull();
  expect(onRead).toHaveBeenCalledWith({...pin,originalOnly:true});
  expect(bridge.call).toHaveBeenCalledWith("anchor_resolve",{source_id:pin.source_id,anchor_id:resume.anchor_id});
  expect(bridge.call.mock.calls.some(([op,payload]) => op==="reading_place_read"&&payload?.source_id)).toBe(false);
});
it("offers a verified PDF page as an explicit recovery rather than exact PDF line resume",async () => {
  const locator={type:"pdf_line",job_id:"pdf",attempt:1,kind:"line",path:["page-2","line-8"],char_start:4,char_end:18,result_sha256:digest,checksum:digest};
  authority={...authority,locator};
  bridge.call.mockImplementation(async(op:string,payload?:Record<string,unknown>)=>{
    if(op==="source_get")return {...source,original_name:"固定.pdf"};
    if(op==="anchor_resolve")return {...proof,position:JSON.stringify({...locator,location_status:"located"})};
    if(op==="reading_place_read"&&payload?.source_id)return {source_id:pin.source_id,source_revision:digest,page_count:3};
    return read(op);
  });
  renderScoped(view());
  const card=nextReading();
  const action=await card.findByRole("button",{name:"打开固定 PDF 第 2 页"});
  expect(button("继续阅读")).toBeNull();
  expect(card.getByRole("alert")).toHaveTextContent("可打开上次保存的 PDF 页；原行位置仍保留。");
  const details=card.getByText("位置核对详情");
  const explanation=card.getByText(/已核对固定 PDF 第 2 页.*不能定位到所存 PDF 行.*原记录保留/);
  expect(explanation).not.toBeVisible();
  fireEvent.click(details);
  expect(explanation).toBeVisible();
  expect(onRead).not.toHaveBeenCalled();
  expect(bridge.call.mock.calls.filter(([op,payload])=>op==="reading_place_read"&&payload?.source_id))
    .toEqual([["reading_place_read",{source_id:pin.source_id,source_revision:digest}]]);
  fireEvent.click(action);
  expect(onRead).toHaveBeenCalledTimes(1);
  expect(onRead).toHaveBeenCalledWith({...pin,pdfPage:2,pdfPageCount:3});
  expect(bridge.call.mock.calls.some(([op])=>op==="reading_place_write")).toBe(false);
});

it("discards a late read across a restore and never suggests first import during validation",async () => {
  let finish!:(value:unknown)=>void;
  bridge.call.mockImplementation(async op => op==="source_get" ? new Promise(resolve=>{finish=resolve;}) : op==="reading_place_read"?structuredClone(authority):{sources:[]});
  const mounted=renderScoped(view());
  await waitFor(()=>expect(finish).toBeDefined());
  expect(button("导入资料")).toBeEnabled();
  expect(button("导入第一份资料")).toBeNull();
  expect(nextReading().queryByRole("button",{name:"打开资料库"})).toBeNull();
  expect(nextReading().queryByRole("button",{name:"继续阅读"})).toBeNull();
  expect(onRead).not.toHaveBeenCalled();
  bridge.server.restore_epoch = "restored";
  authority=absence("empty");
  mounted.rerender(view());
  expect(await screen.findByRole("button",{name:"导入第一份资料"})).toBeVisible();
  await act(async()=>finish(source));
  expect(button("继续阅读")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each(["documents_list","learning_items"])("does not block an exact saved anchor when %s fails in the parent", async failed => {
  const {CanonicalWorkspaceSpace}=await import("../spaces/CanonicalWorkspaceSpace");
  bridge.call.mockImplementation(async op => {
    if (op===failed) throw new ApiError(503,"offline","unavailable");
    if (op==="learning_items") return {items:[]};
    if (op==="documents_list") return {documents:[]};
    return read(op);
  });
  renderScoped(<CanonicalWorkspaceSpace onReadSource={onRead} onNavigate={vi.fn()}/>);
  fireEvent.click(await screen.findByRole("button",{name:"继续阅读"}));
  expect(onRead).toHaveBeenCalledWith({...pin,resume});
  expect(button("导入资料")).toBeEnabled();
  expect(button("导入第一份资料")).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("读取失败");
  expect(screen.getByRole("button",{name:/查看诊断/})).toBeEnabled();
});

it("does not advertise a first import while Core presence is unknown",async()=>{
  localStorage.removeItem('aaos.reading-place.v1.["pin-test","original"]');
  let finish!:(value:ReadingSnapshot)=>void;
  bridge.call.mockImplementation(async op=>op==="reading_place_read"?new Promise(resolve=>{finish=resolve;}):{sources:[]});
  const tree=(ready:boolean)=><OrbitReading documentsReady={ready} documents={[]} onRead={onRead} onNavigate={vi.fn()}/>;
  const ui=renderScoped(tree(false));
  await waitFor(()=>expect(finish).toBeDefined());
  await screen.findByText("正在核对阅读位置…");
  expect(button("导入资料")).toBeEnabled();
  expect(button("导入第一份资料")).toBeNull();
  ui.rerender(tree(true));
  await act(async()=>finish(absence("empty")));
  expect(await screen.findByRole("button",{name:"导入第一份资料"})).toBeVisible();
});

it("opens the same library from quick actions and recent materials without inventing a saved place",async()=>{
  localStorage.removeItem('aaos.reading-place.v1.["pin-test","original"]');
  const oldKey='aaos.reading-place.v1.["pin-test","original"]';
  localStorage.setItem(oldKey,JSON.stringify({...pin,resume}));
  authority=absence("no_place");
  bridge.call.mockImplementation(async op=>op==="reading_place_read"?structuredClone(authority):{sources:[source]});
  const onNavigate=vi.fn();
  renderScoped(<OrbitReading documents={[]} onRead={onRead} onNavigate={onNavigate}/>);
  fireEvent.click(await screen.findByText(/最近导入 · 1 份/));
  expect(screen.getByText(source.original_name)).toBeVisible();
  const next=within(screen.getByRole("region",{name:"最近资料"}));
  const open=next.getByRole("button",{name:"查看全部"});
  expect(next.queryByRole("button",{name:"继续阅读"})).toBeNull();
  expect(button("导入资料")).toBeEnabled();
  expect(button("导入第一份资料")).toBeNull();
  const primary=within(screen.getByRole("group",{name:"工作台快捷操作"})).getByRole("button",{name:"打开资料库"});
  expect(screen.queryByRole("region",{name:"接续阅读"})).toBeNull();
  fireEvent.click(open);
  fireEvent.click(primary);
  expect(onNavigate.mock.calls).toEqual([["library"],["library"]]);
  expect(onRead).not.toHaveBeenCalled();
  expect(JSON.parse(localStorage.getItem(oldKey)!)).toEqual({...pin,resume});
  expect(bridge.call.mock.calls.some(([op])=>op==="reading_place_write")).toBe(false);
});

it("distinguishes recent-materials loading and confirmed empty without claiming first-run",async()=>{
  authority=absence("no_place");
  let finish!:(value:{sources:unknown[]})=>void;
  bridge.call.mockImplementation(async op=>op==="sources_list"?new Promise(resolve=>{finish=resolve;}):read(op));
  const go=vi.fn();
  const ui=renderScoped(<OrbitReading documents={[]} documentsReady onRead={onRead} onNavigate={go}/>);
  const recent=within(screen.getByRole("region",{name:"最近资料"}));
  expect(recent.getByText("正在读取最近资料…")).toBeVisible();
  expect(recent.queryByText("暂无最近资料")).toBeNull();
  await waitFor(()=>expect(finish).toBeDefined());
  await act(async()=>finish({sources:[]}));
  expect(recent.getByText("暂无最近资料")).toBeVisible();
  expect(recent.queryByRole("button",{name:"导入文件"})).toBeNull();
  fireEvent.click(recent.getByRole("button",{name:"查看全部"}));
  expect(go).toHaveBeenCalledWith("library");
  expect(button("导入资料")).toBeEnabled();
  expect(button("导入第一份资料")).toBeNull();
  ui.unmount();
});

// An actual workspace-read failure with no scoped Core must not become
// perpetual checking or a fabricated empty recent list.
it("reports an unconfirmed workspace as unavailable and never invents an empty library",async()=>{
  const {CanonicalWorkspaceSpace}=await import("../spaces/CanonicalWorkspaceSpace");
  bridge.call.mockRejectedValue(new Error("unavailable"));
  render(<CoreReadingPlaceProvider><CanonicalWorkspaceSpace onReadSource={onRead} onNavigate={vi.fn()}/></CoreReadingPlaceProvider>);
  const reader=within(screen.getByRole("region",{name:"接续阅读"}));
  expect(await reader.findByRole("alert")).toHaveTextContent("当前工作区身份无法确认");
  expect(reader.queryByRole("button",{name:"继续阅读"})).toBeNull();
  expect(reader.queryByRole("button",{name:"导入资料"})).toBeNull();
  const recent=within(screen.getByRole("region",{name:"最近资料"}));
  expect(reader.getByRole("alert")).toHaveTextContent("最近资料无法读取。已保存的位置保留。");
  expect(recent.getByText("最近打开记录待核对。")).toBeVisible();
  expect(viewedCalls()).toHaveLength(0);
  expect(onRead).not.toHaveBeenCalled();
  noReadingWrite();
  expect(recent.queryByText("暂无最近资料")).toBeNull();
});

it("keeps viewed pins and dates separate from imported files and the saved reading target",async()=>{
  const open=vi.fn(),latest=vi.fn();
  const saved=structuredClone(authority);
  bridge.call.mockImplementation(async op=>{
    if(op==="personal_resources_query")return viewedPage([viewedDoc,viewedSource]);
    if(op==="sources_list")return {sources:[{...recent[0],original_name:"刚导入的资料.txt"}]};
    return read(op);
  });
  renderScoped(<OrbitReading homeLayout documentsReady documents={[summary]} onRead={onRead}
    onNavigate={vi.fn()} onReference={open} onOpenDocument={latest}/>);
  const rows=within(screen.getByRole("region",{name:"最近资料列表"}));
  const doc=await rows.findByRole("button",{name:/打开过的笔记.*V3.*2026-12-26/});
  const original=rows.getByRole("button",{name:/打开过的原件\.txt.*2026-12-25/});
  expect(doc).toBeVisible();
  expect(original).toBeVisible();
  expect(rows.getByText("刚导入的资料.txt")).not.toBeVisible();
  const resumeAction=await nextReading().findByRole("button",{name:"继续阅读"});
  expect(viewedCalls()).toEqual([viewedRequest()]);
  expect(open).not.toHaveBeenCalled();
  expect(onRead).not.toHaveBeenCalled();
  fireEvent.click(doc);
  expect(open.mock.calls).toEqual([[{kind:"document",document_id:"seen-doc",version:3},"d".repeat(64)]]);
  fireEvent.click(original);
  expect(onRead.mock.calls).toEqual([[{source_id:"seen-source",source_revision:"e".repeat(64),sha256:"e".repeat(64),originalOnly:true}]]);
  fireEvent.click(rows.getByText("最近导入 · 1 份"));
  fireEvent.click(rows.getByRole("button",{name:/刚导入的资料\.txt.*固定原件/}));
  expect(onRead).toHaveBeenNthCalledWith(2,{source_id:"src_0",source_revision:"b".repeat(64),sha256:"b".repeat(64)});
  fireEvent.click(resumeAction);
  expect(onRead).toHaveBeenNthCalledWith(3,{...pin,resume});
  expect(onRead).toHaveBeenCalledTimes(3);
  expect(latest).not.toHaveBeenCalled();
  expect(viewedCalls()).toEqual([viewedRequest()]);
  expect(authority).toEqual(saved);
  noReadingWrite();
});

it.each(["unreadable","different workspace","expired","not viewed"] as const)("does not open a %s viewed pin",async scenario=>{
  authority=absence("no_place");
  const row={...viewedDoc,...(scenario==="unreadable"?{permissions:{read:false,organize:false}}:
    scenario==="expired"?{status:"expired"}:scenario==="not viewed"?{viewed_at:null}:{})};
  const page=viewedPage([row]);
  if(scenario==="different workspace")page.workspace_id="other";
  bridge.call.mockImplementation(async op=>op==="personal_resources_query"?page:read(op));
  const open=vi.fn();
  renderScoped(<OrbitReading homeLayout documentsReady documents={[]} onRead={onRead} onReference={open} onNavigate={vi.fn()}/>);
  const rows=within(screen.getByRole("region",{name:"最近资料列表"}));
  const invalid=scenario==="unreadable"||scenario==="different workspace";
  expect(await rows.findByText(invalid?"最近打开记录暂不可读取。":"暂无可在此直接打开的近期资料")).toBeVisible();
  expect(rows.queryByText(viewedDoc.title)).toBeNull();
  expect(viewedCalls()).toEqual([viewedRequest()]);
  expect(open).not.toHaveBeenCalled();
  expect(onRead).not.toHaveBeenCalled();
  noReadingWrite();
});

it("keeps first import out of a failed inventory and retries against the same scope",async()=>{
  authority=absence("empty");
  let outage=true;
  bridge.call.mockImplementation(async op=>{
    if(op==="personal_resources_query")return viewedPage([viewedDoc]);
    if(op==="sources_list"){
      if(outage) throw new Error("synthetic inventory failure");
      return {sources:[source]};
    }
    return read(op);
  });
  renderScoped(<OrbitReading homeLayout documents={[]} documentsReady onRead={onRead} onNavigate={vi.fn()}/>);
  const retry=await screen.findByRole("button",{name:"重试"});
  expect(button("导入资料")).toBeEnabled();
  expect(button("导入第一份资料")).toBeNull();
  expect(screen.queryByText("开启你的知识空间")).toBeNull();
  expect(await screen.findByText(viewedDoc.title)).toBeVisible();
  expect(viewedCalls()).toEqual([viewedRequest()]);
  outage=false;
  fireEvent.click(retry);
  fireEvent.click(await screen.findByText(/最近导入 · 1 份/));
  expect(screen.getByText(source.original_name)).toBeVisible();
  expect(button("打开资料库")).toBeEnabled();
  expect(bridge.call.mock.calls.filter(([op])=>op==="sources_list")).toHaveLength(2);
  expect(viewedCalls()).toEqual([viewedRequest(),viewedRequest()]);
  expect(screen.getByText(viewedDoc.title)).toBeVisible();
  expect(button("导入资料")).toBeEnabled();
  expect(button("导入第一份资料")).toBeNull();
  expect(onRead).not.toHaveBeenCalled();
  expect(bridge.call.mock.calls.some(([op])=>op==="reading_place_write")).toBe(false);
});

it("waits for document evidence even after the reading endpoint reports empty",async()=>{
  authority=absence("empty");
  bridge.call.mockImplementation(async op=>op==="personal_resources_query"?viewedPage():op==="sources_list"?{sources:[]}:read(op));
  const view=(ready:boolean)=><OrbitReading homeLayout documentsReady={ready} documents={ready?[summary]:[]} onOpenDocument={vi.fn()} onRead={onRead} onNavigate={vi.fn()}/>;
  const ui=renderScoped(view(false));
  await waitFor(()=>expect(bridge.call).toHaveBeenCalledWith("sources_list"));
  expect(screen.getByText("正在核对阅读位置…")).toBeVisible();
  expect(await screen.findByText("还没有打开过资料")).toBeVisible();
  expect(viewedCalls()).toEqual([viewedRequest()]);
  expect(nextReading().queryByRole("button",{name:"打开资料库"})).toBeNull();
  expect(button("导入第一份资料")).toBeNull();
  expect(screen.queryByText("开启你的知识空间")).toBeNull();
  ui.rerender(view(true));
  fireEvent.click(await screen.findByText(/已保存文档 · 1 篇/));
  expect(screen.getByText(summary.title)).toBeVisible();
  expect(screen.getByText("还没有打开过资料")).toBeVisible();
  expect(viewedCalls()).toEqual([viewedRequest()]);
  noReadingWrite();
  expect(button("打开资料库")).toBeEnabled();
  expect(button("导入资料")).toBeEnabled();
  expect(button("导入第一份资料")).toBeNull();
  expect(onRead).not.toHaveBeenCalled();
});

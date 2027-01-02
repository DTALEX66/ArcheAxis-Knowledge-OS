// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { OrbitReading } from "../spaces/OrbitReading";
import type { SavedReading } from "../presentation/readingPlace";

const mock=vi.hoisted(()=>({
  saved: {} as SavedReading, snapshot: {} as Record<string,unknown>,
  sources: [] as Record<string,unknown>[], viewed: [] as Record<string,unknown>[],
  scope:{workspace_id:"workspace",restore_epoch:"epoch"}, request:vi.fn(),
}));
vi.mock("../api/core",()=>({coreCommand:async(op:string)=>op==="sources_list"?{sources:mock.sources}:undefined}));
vi.mock("../api/personalResources",()=>({pinKey:(p:{kind:string;id:string;revision:string})=>JSON.stringify([p.kind,p.id,p.revision]),
  queryResources:async(scope:unknown,query:unknown)=>{mock.request(scope,query);return {items:mock.viewed,total:mock.viewed.length}}}));
vi.mock("../presentation/useCoreWorkingState",()=>({useOptionalCoreWorkingState:()=>undefined}));
vi.mock("../presentation/useCoreReadingPlace",()=>({useCoreReadingPlace:()=>({phase:"ready",snapshot:mock.snapshot,session:{getScope:()=>mock.scope,refresh:vi.fn()}})}));
vi.mock("../presentation/readingPlace",()=>({
  projectCoreReading:async()=>mock.saved,fixedPageRecoveryLabel:()=>undefined,
  fixedSourceOpenTarget:(value:{target:unknown})=>({...value.target as object,originalOnly:true})
}));
vi.mock("../presentation/materialVisit",()=>({useMaterialVisit:()=>({status:()=>"pending"}),reviewLabels:{pending:"待核对"},sourceKey:(row:{source_id:string})=>row.source_id}));
vi.mock("../spaces/SavedCitationResume",()=>({SavedCitationResume:()=>null}));
vi.mock("../components/DiagnosticConsole",()=>({RawReceiptButton:()=>null}));
vi.mock("../design-system/GlassSurface",()=>({GlassSurface:({as:Tag="div",material:_,lens:__,...props}:any)=><Tag {...props}/>,GlassSegments:({children,...props}:any)=><div {...props}>{children}</div>}));
vi.mock("../design-system/OpticalLayer",()=>({OpticalLayer:()=>null}));
vi.mock("../components/AaosIcon",()=>({AaosIcon:()=>null}));

const sha="a".repeat(64);
const source={source_id:"source",source_revision:sha,sha256:sha,original_name:"fixture.pdf",imported_at:"2027-01-01T12:00:00Z"};
function start(saved:SavedReading, sources:Record<string,unknown>[]=[],viewed:Record<string,unknown>[]=[]){
  mock.saved=saved;mock.sources=sources;mock.viewed=viewed;mock.snapshot={};mock.request.mockClear();
  const onRead=vi.fn(()=>true),onNavigate=vi.fn(),onReference=vi.fn();
  const result=render(<OrbitReading homeLayout greeting={<span>问候</span>} agenda={<aside>真实待办</aside>}
    documents={[]} documentsReady onRead={onRead} onNavigate={onNavigate} onReference={onReference}/>);
  return {result,onRead,onNavigate,onReference};
}
afterEach(cleanup);
describe("workbench replica / real entry contracts",()=>{
  it("empty material inventory: separate search, first import and no fabricated reading card",async()=>{
    const {onNavigate}=start({presence:"empty"});
    const first=await screen.findByRole("button",{name:"导入第一份资料"});
    expect(screen.queryByRole("button",{name:"继续阅读"})).toBeNull();
    expect(within(screen.getByRole("search",{name:"本地文档搜索"})).queryByRole("button",{name:"导入资料"})).toBeNull();
    fireEvent.click(first);expect(onNavigate).toHaveBeenCalledWith("intake");
    expect(await screen.findByText("还没有打开过资料")).toBeTruthy();
  });
  it("no place: exploration, not a silent fallback to first imported material",async()=>{
    const {onRead,onNavigate}=start({presence:"no_place"},[source]);
    await screen.findByRole("button",{name:"打开资料库"});
    expect(screen.queryByRole("button",{name:"继续阅读"})).toBeNull();
    expect(await screen.findByText("还没有打开过资料")).toBeTruthy();
    expect(screen.getByText(/最近导入 · 1 份/)).toBeTruthy();
    expect(mock.request).toHaveBeenCalledWith(mock.scope,{view:"viewed",sort:"viewed_desc",filter:{library:"materials"},limit:20});
    expect(onRead).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"导入资料"}));
    expect(onNavigate).toHaveBeenCalledWith("intake");
  });
  it("saved exact PDF identity lives in separate resume card and opens only on click",async()=>{
    const target={source_id:source.source_id,source_revision:sha,sha256:sha,pdfPage:3,pdfPageCount:5};
    const {onRead}=start({source:source as any,target,label:"固定 PDF · 第 3 页 / 5"},[source]);
    const button=await screen.findByRole("button",{name:"继续阅读"});
    expect(within(screen.getByRole("region",{name:"接续阅读"})).getByText("固定 PDF · 第 3 页 / 5")).toBeTruthy();
    expect(within(screen.getByRole("region",{name:"最近资料"})).queryByRole("button",{name:"继续阅读"})).toBeNull();
    expect(onRead).not.toHaveBeenCalled();
    fireEvent.click(button);expect(onRead).toHaveBeenCalledWith(target);
  });
  it("invalid location retains fixed version without claiming precise resume",async()=>{
    const target={source_id:source.source_id,source_revision:sha,sha256:sha};
    const {onRead}=start({error:"已保存位置无法定位，原记录保留。",fixedReading:{kind:"source",target}},[source]);
    expect(await screen.findByText("已保存位置无法定位，原记录保留。")).toBeTruthy();
    expect(screen.queryByRole("button",{name:"继续阅读"})).toBeNull();
    expect(onRead).not.toHaveBeenCalled();fireEvent.click(screen.getByRole("button",{name:"打开固定版本"}));
    expect(onRead).toHaveBeenCalledWith({...target,originalOnly:true});
  });
  it("real viewed pin is distinct from import list and preloaded or unauthorized row",async()=>{
    const row={pin:{kind:"source",id:source.source_id,revision:sha},title:"实际查看",format:"PDF",version:null,
      source_id:source.source_id,source_revision:sha,permissions:{read:true},current:true,status:"saved",viewed_at:"2027-01-01T13:00:00Z"};
    const {onRead}=start({presence:"no_place"},[source],[row,{...row,title:"仅预取",viewed_at:null},{...row,title:"已撤回",status:"withdrawn"}]);
    const opened=await screen.findByRole("button",{name:/实际查看/});
    expect(screen.queryByText("仅预取")).toBeNull();expect(screen.queryByText("已撤回")).toBeNull();
    fireEvent.click(opened);expect(onRead).toHaveBeenCalledWith({source_id:source.source_id,source_revision:sha,sha256:sha,originalOnly:true});
  });
});

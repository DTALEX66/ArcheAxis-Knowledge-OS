import { stayWithUnsavedDraft } from "../test/unsavedDraftDialog";
import {useEffect,useRef,useState,type ComponentProps} from "react";
import {createHash,webcrypto} from "node:crypto";
import {fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {SpaceView} from "../spaces/SpaceView";
import {App} from "../app/App";
import type {DocumentDto,IngestBatchDto} from "../api/generated/core-contract";
import type {SourceJourneyTarget} from "../presentation/sourceJourney";
import type {FolderBatchSelection} from "../presentation/ingestRelations";

// The page router, exchange, reader, durable-history control and relation panel
// are real. Only Core transport and the unrelated rich text editor are simulated.
const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call,verifyCanonicalCore:vi.fn(async()=>{})}));
vi.mock("../components/DocumentEditor",()=>({DocumentEditor:()=> <p>SIMULATED editor</p>}));
vi.mock("../components/FirstUseGuide",async original=>({...await original<object>(),FirstUseGuide:()=>null,requestFirstUseGuide:vi.fn()}));
const raw="Original [[image.svg]]",a=createHash("sha256").update(raw).digest("hex"),b="b".repeat(64),c="c".repeat(64);
const selection={batch_id:"batch-exact",ordinal:0,workspace_id:"workspace",restore_epoch:"initial",source_id:"src_a",source_revision:a};
const source={source_id:"src_a",source_revision:a,sha256:a,original_name:"notes/note.md",imported_at:"now"};
const doc:DocumentDto={document_id:"doc_a",version:1,source_id:"src_a",source_revision:a,title:"Fixed note",content_sha256:c,text_projection:"saved body",blocks:[],editor_json:{type:"doc",content:[]}};
const batch:IngestBatchDto={schema:"archeaxis.ingest-batch/v1",workspace_id:"workspace",restore_epoch:"initial",batch_id:"batch-exact",folder_label:"Synthetic vault",expected_members:2,registered_members:2,complete:true,created_at:"now",next_ordinal:null,members:[
 {ordinal:0,relative_path:"notes/note.md",byte_length:raw.length,disposition:"pending",source_id:"src_a",source_revision:a,job_id:null,kind:null,job_state:null},
 {ordinal:1,relative_path:"image.svg",byte_length:10,disposition:"pending",source_id:"src_b",source_revision:b,job_id:null,kind:null,job_state:null},
]};
const changed=vi.fn(),guard=vi.fn();
function Journey({start="16",reject=false,inspect}:{start?:string;reject?:boolean;inspect?:ComponentProps<typeof SpaceView>["onInspect"]}) {
 const [page,setPage]=useState(start),[target,setTarget]=useState<SourceJourneyTarget>(),[requestedBatch,setRequestedBatch]=useState<FolderBatchSelection>();
 const owners=useRef(new Set<string>());
 useEffect(()=>{const listen=(event:Event)=>{const value=(event as CustomEvent<boolean|{owner?:string;dirty?:boolean}>).detail;
  const owner=typeof value==="object"?value.owner??"legacy":"legacy",dirty=typeof value==="object"?value.dirty:value;
  if(dirty)owners.current.add(owner);else owners.current.delete(owner);
 };window.addEventListener("archeaxis-draft-dirty",listen);return()=>window.removeEventListener("archeaxis-draft-dirty",listen);},[]);
 const open=(id:string)=>{guard(id);if(reject||owners.current.size)return false;setPage(id);return true;};
 return <><output aria-label="actual page">{page}</output><button onClick={()=>open("16")}>离开阅读</button><SpaceView spaceId="library" uiPageId={page} onInspect={inspect??(()=>{})} onNavigate={()=>{}} onOpenPage={open} requestedBatch={page==="16"?requestedBatch:undefined} onOpenFolderBatch={value=>{if(open("16"))setRequestedBatch(value);}} sourceJourney={{target,onChange:value=>{changed(value);setTarget(value);}}}/></>;
}
beforeEach(()=>{
 vi.stubGlobal("crypto",webcrypto);changed.mockReset();guard.mockReset();bridge.call.mockReset();
 bridge.call.mockImplementation(async(op:string)=>{
  if(op==="sources_list")return {sources:[source]};
  if(op==="documents_list")return {documents:[doc],next_cursor:null,snapshot_count:1};
  if(op==="source_original")return {source_id:"src_a",name:source.original_name,sha256:a,media_type:"text/markdown",content_base64:Buffer.from(raw).toString("base64")};
  if(op==="anchors_list")return {anchors:[]};
  if(op==="document_get"||op==="document_version")return structuredClone(doc);
  if(op==="document_backlinks")return {target:{document_id:doc.document_id,version:doc.version,content_sha256:doc.content_sha256},backlinks:[]};
  if(op==="document_graph")return {center:{document_id:doc.document_id,version:doc.version,content_sha256:doc.content_sha256},edges:[]};
  if(op==="ingest_batches_list")return {workspace_id:"workspace",restore_epoch:"initial",batches:[batch],next_cursor:null};
  if(op==="ingest_batch_get")return structuredClone(batch);
  if(op==="checks_list")return {checks:[]};
  throw new Error(`Unexpected synthetic Core operation ${op}`);
 });
});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();window.history.replaceState(null,"","/");});
async function restore() {
 fireEvent.click(screen.getByRole("button",{name:"读取历史批次"}));
 fireEvent.click(await screen.findByRole("button",{name:"查看批次 Synthetic vault"}));
 return screen.findByRole("button",{name:"映射此原件中的链接"});
}
it("SIMULATED actual page16 history hands the exact member to the actual page03 relation panel",async()=>{
 render(<Journey/>);fireEvent.click(await restore());
 expect(screen.getByLabelText("actual page")).toHaveTextContent("03");
 expect(changed).toHaveBeenLastCalledWith({source_id:"src_a",source_revision:a,sha256:a,folder_member:selection});
 // Exact P16 transfer may already have opened the saved note. Assert the
 // correct actual object host after the reader resolves, not an assumed
 // source-only fixture state or an intermediate loading chooser.
 await waitFor(()=>{
   const reader=screen.getByRole("region",{name:"阅读与编辑文档视图"});
   const panel=within(reader).getByRole("region",{name:"文件夹原件链接接入"});
   const docPane=within(reader).queryByRole("article",{name:"文档正文与编辑"});
   if(docPane){
     expect(panel.closest(".stitch-reader-details [data-business-scroll-owner=reader-inspector]")).not.toBeNull();
     expect(reader).toHaveAttribute("data-reader-layout","split");
     expect(docPane.closest('[data-business-scroll-owner="reader-body"]')).not.toBeNull();
     expect(docPane.closest('[data-business-glass-frame="peer"]')).not.toBeNull();
   }else expect(panel.closest(".p03-reader-aux")).not.toBeNull();
   expect(within(reader).queryByRole("region",{name:"目录批量导入",hidden:true})).toBeNull();
 });
 const panel=screen.getByRole("region",{name:"文件夹原件链接接入"});
 expect(screen.getByText("批次链接与附件").closest("details")).toHaveAttribute("open");
 expect(screen.getByText("批次链接与附件").closest("details")).toHaveClass("reader-batch-tools");
 expect(screen.getByText("批次链接与附件").closest("details")).not.toHaveClass("reader-source-tools");
 expect(screen.getAllByText("批次链接与附件")).toHaveLength(1);
 fireEvent.click(within(panel).getByRole("button",{name:"读取完整批次映射"}));
 await within(panel).findByLabelText("链接目标 image.svg");
 expect(bridge.call).toHaveBeenCalledWith("ingest_batch_get",{batch_id:"batch-exact"});
 expect(bridge.call.mock.calls.some(([op])=>op==="ingest_member_relations_apply"||op==="document_create")).toBe(false);
});
it("SIMULATED a linked document uses one compact title and its fixed metadata and detail action remain co-located",async()=>{
 const inspect=vi.fn();
 render(<Journey inspect={inspect}/>);fireEvent.click(await restore());
 const chooser=await screen.findByRole("region",{name:"文件夹原件链接接入"});
 expect(chooser.closest(".p03-reader-aux,.stitch-reader-details")).not.toBeNull();
 const explicitReads=bridge.call.mock.calls.filter(([op])=>op==="document_get").length;
 fireEvent.click(within(chooser).getByRole("button",{name:/Fixed note · 第 1 版/}));
 await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="document_get").length).toBeGreaterThan(explicitReads));
 const title=await screen.findByRole("heading",{name:"Fixed note",level:2});
 const reader=screen.getByRole("region",{name:"阅读与编辑文档视图"});
 const heading=title.closest("header")!;
 expect(title.parentElement).toBe(heading);
 expect(heading).toHaveClass("stitch-reader-heading");
 expect(within(heading).queryByText("阅读与编辑")).toBeNull();
 expect(within(reader).getAllByRole("heading",{name:"Fixed note",level:2})).toHaveLength(1);
 const identity=within(heading).getByText("关联原件文档");
 const meta=identity.closest(".tide-reader-meta");
 if(!(meta instanceof HTMLElement))throw new Error("Expected reader metadata HTMLElement");
 expect(meta).toHaveTextContent("关联原件文档 · V1");
 const detail=within(meta).getByRole("button",{name:"详情"});
 expect(meta.parentElement).toBe(heading);
 const context=within(reader).getByRole("region",{name:"阅读与编辑工具"});
 expect(context).toContainElement(heading);
 expect(context).toContainElement(within(reader).getByRole("group",{name:"阅读辅助视图"}));
 expect(context).toContainElement(within(reader).getByRole("heading",{name:"阅读与编辑",level:2}));
 expect(context.querySelector("[data-business-glass-frame],.optical-film")).toBeNull();
 inspect.mockClear();
 fireEvent.click(detail);
 expect(inspect).toHaveBeenCalledWith(expect.objectContaining({
   material:{documentId:"doc_a",version:1,digest:c,sourceId:"src_a",revision:a},
   title:"Fixed note",
 }),{reveal:true});
 expect(reader).toHaveAttribute("data-reader-layout","split");
 const panel=within(reader).getByRole("region",{name:"文件夹原件链接接入"});
 expect(panel.closest(".stitch-reader-details [data-business-scroll-owner=reader-inspector]")).not.toBeNull();
 const inspector=within(reader).getByRole("complementary",{name:"内容详情"});
 const owner=within(inspector).getByRole("region",{name:"内容详情滚动区域"});
 expect(within(inspector).getByRole("heading",{name:"内容详情"}).parentElement).toBe(inspector);
 expect(within(owner).queryByRole("heading",{name:"内容详情"})).toBeNull();
 const original=within(reader).getByRole("button",{name:"原件"});
 await waitFor(()=>{
   expect(original).toHaveAttribute("aria-pressed","false");
   expect(within(reader).queryByRole("region",{name:"关联原件阅读"})).toBeNull();
 });
 fireEvent.click(original);
 const preview=await within(reader).findByRole("article",{name:"原件预览"});
 expect(within(preview).getByRole("heading",{name:"原件预览"})).toBeInTheDocument();
 expect(await within(preview).findByText("来源：notes/note.md · 文档第 1 版")).toBeInTheDocument();
 expect(within(preview).getByRole("button",{name:"查看诊断：关联原件身份"})).toBeInTheDocument();
 expect(within(preview).getByLabelText("并排原件正文")).toHaveTextContent(raw);
 fireEvent.click(original);
 expect(within(reader).queryByRole("article",{name:"原件预览"})).toBeNull();
 expect(within(reader).getByRole("region",{name:"文件夹原件链接接入"})).toBe(panel);
 expect(changed).toHaveBeenLastCalledWith({source_id:"src_a",source_revision:a,sha256:a,folder_member:selection});
 expect(bridge.call.mock.calls.some(([op])=>["source_import","document_create","ingest_member_relations_apply"].includes(op))).toBe(false);
});
it("SIMULATED a refused page16 navigation cannot seed a later unrelated reader",async()=>{
 const view=render(<Journey reject/>);fireEvent.click(await restore());
 expect(guard).toHaveBeenLastCalledWith("03");expect(changed).not.toHaveBeenCalled();
 expect(screen.getByLabelText("actual page")).toHaveTextContent("16");
 view.unmount();render(<Journey start="03"/>);
 expect(screen.queryByRole("region",{name:"文件夹原件链接接入"})).toBeNull();
});
it("SIMULATED ordinary page03 has no global batch controls; P02 import routes to P16 history and returns the explicit fixed member without converting or uploading",async()=>{
 render(<Journey start="03"/>);
 const reader=screen.getByRole("region",{name:"阅读与编辑文档视图"});
 expect(within(reader).queryByText("批次链接与附件")).toBeNull();
 expect(within(reader).queryByRole("button",{name:"读取历史批次",hidden:true})).toBeNull();
 expect(within(reader).queryByRole("button",{name:"前往资料处理 · 本批次",hidden:true})).toBeNull();
 fireEvent.click(within(reader).getByRole("button",{name:/返回资料/}));
 expect(screen.getByLabelText("actual page")).toHaveTextContent("02");
 fireEvent.click(screen.getByRole("button",{name:"导入原件"}));
 expect(screen.getByLabelText("actual page")).toHaveTextContent("16");
 fireEvent.click(await restore());
 const panel=await screen.findByRole("region",{name:"文件夹原件链接接入"});
 expect(screen.getByLabelText("actual page")).toHaveTextContent("03");
 expect(changed).toHaveBeenLastCalledWith({source_id:"src_a",source_revision:a,sha256:a,folder_member:selection});
 expect(panel.closest(".p03-reader-aux,.stitch-reader-details")).not.toBeNull();
 fireEvent.click(within(panel).getByRole("button",{name:"读取完整批次映射"}));
 await within(panel).findByLabelText("链接目标 image.svg");
 expect(screen.getByRole("region",{name:"文件夹原件链接接入"})).toBe(panel);
 expect(bridge.call.mock.calls.some(([op])=>["source_import","ingest_member_import","ingest_member_enqueue","job_execute","ingest_member_relations_apply"].includes(op))).toBe(false);
 fireEvent.click(screen.getByRole("button",{name:"前往资料处理 · 本批次"}));
 expect(screen.getByLabelText("actual page")).toHaveTextContent("16");
 expect(screen.getByRole("button",{name:"读取当前原件所在批次"})).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"读取当前原件所在批次"}));
 fireEvent.click(await screen.findByRole("button",{name:"映射此原件中的链接"}));
 expect(await screen.findByRole("region",{name:"文件夹原件链接接入"})).toBeInTheDocument();
 expect(changed).toHaveBeenLastCalledWith({source_id:"src_a",source_revision:a,sha256:a,folder_member:selection});
 expect(bridge.call.mock.calls.some(([op])=>["source_import","ingest_member_import","ingest_member_enqueue","job_execute","ingest_member_relations_apply"].includes(op))).toBe(false);
});
it("SIMULATED a delayed fixed member never mounts a transient batch owner; its first read stays on the settled reader",async()=>{
 const original=bridge.call.getMockImplementation()!;
 let releaseOriginal=()=>{};
 const barrier=new Promise<void>(resolve=>{releaseOriginal=resolve;});
 bridge.call.mockImplementation(async(op:string,...args:unknown[])=>{
   if(op==="source_original")await barrier;
   return original(op,...args);
 });
 try{
   render(<Journey/>);fireEvent.click(await restore());
   await waitFor(()=>expect(bridge.call.mock.calls.some(([op])=>op==="source_original")).toBe(true));
   expect(screen.getByLabelText("actual page")).toHaveTextContent("03");
   expect(screen.queryByRole("region",{name:"文件夹原件链接接入"})).toBeNull();
   expect(changed).toHaveBeenLastCalledWith({source_id:"src_a",source_revision:a,sha256:a,folder_member:selection});
   releaseOriginal();
   const panel=await screen.findByRole("region",{name:"文件夹原件链接接入"});
   expect(panel.closest(".p03-reader-aux,.stitch-reader-details")).not.toBeNull();
   const reader=screen.getByRole("region",{name:"阅读与编辑文档视图"});
   const context=within(reader).getByRole("region",{name:"阅读与编辑工具"});
   expect(context).toContainElement(within(reader).getByRole("heading",{name:"阅读与编辑",level:2}));
   const reads=bridge.call.mock.calls.filter(([op])=>op==="ingest_batch_get").length;
   fireEvent.click(within(panel).getByRole("button",{name:"读取完整批次映射"}));
   await within(panel).findByLabelText("链接目标 image.svg");
   expect(screen.getByRole("region",{name:"文件夹原件链接接入"})).toBe(panel);
   expect(bridge.call.mock.calls.filter(([op])=>op==="ingest_batch_get")).toHaveLength(reads+1);
   expect(bridge.call.mock.calls.some(([op])=>["source_import","ingest_member_import","ingest_member_enqueue","job_execute","document_create","ingest_member_relations_apply"].includes(op))).toBe(false);
 }finally{releaseOriginal();}
});
it("SIMULATED lost relation ACK retains the actual reader and blocks replacing its member or leaving",async()=>{
 const original=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation(async(op:string,...args:unknown[])=>{if(op==="ingest_member_relations_apply")throw new Error("SIMULATED ACK lost");return original(op,...args);});
 render(<Journey/>);fireEvent.click(await restore());
 const chooser=await screen.findByRole("region",{name:"文件夹原件链接接入"});
 fireEvent.click(within(chooser).getByRole("button",{name:/Fixed note · 第 1 版/}));
 await screen.findByRole("heading",{name:"Fixed note"});
 const panel=await screen.findByRole("region",{name:"文件夹原件链接接入"});
 expect(panel.closest(".stitch-reader-details [data-business-scroll-owner=reader-inspector]")).not.toBeNull();
 const activeReader=screen.getByRole("region",{name:"阅读与编辑文档视图"});
 expect(activeReader).toHaveAttribute("data-reader-layout","split");
 const body=within(activeReader).getByRole("region",{name:"正文与原件滚动区"});
 expect(body).toHaveAttribute("data-business-scroll-owner","reader-body");
 expect(body.parentElement).toHaveAttribute("data-business-glass-frame","peer");
 expect(panel.closest("aside.stitch-reader-details")).toHaveAttribute("data-business-glass-frame","peer");
 expect(screen.getAllByText("批次链接与附件")).toHaveLength(1);
 fireEvent.click(within(panel).getByRole("button",{name:"读取完整批次映射"}));
 fireEvent.change(await within(panel).findByLabelText("链接目标 image.svg"),{target:{value:"source"}});
 const apply=within(panel).getByRole("button",{name:"确认映射并保存原件关系"});
 await waitFor(()=>expect(apply).toBeEnabled());fireEvent.click(apply);
 await within(panel).findByText(/处理结果待确认/);
 const properties=screen.getByRole("button",{name:"属性与引用"});
 expect(properties).toHaveAttribute("aria-expanded","true");
 fireEvent.click(properties);
 expect(screen.queryByRole("region",{name:"文件夹原件链接接入"})).toBeNull();
 expect(properties).toHaveTextContent("批次待核对");
 fireEvent.click(properties);
 expect(await screen.findByRole("region",{name:"文件夹原件链接接入"})).toBe(panel);
 expect(within(panel).getByText(/处理结果待确认/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"离开阅读"}));
 expect(screen.getByLabelText("actual page")).toHaveTextContent("03");
 fireEvent.click(screen.getByRole("button",{name:"前往资料处理 · 本批次"}));
 expect(screen.getByLabelText("actual page")).toHaveTextContent("03");
 expect(screen.getByText(/原关系请求、草稿或写入未确认/)).toBeInTheDocument();
 expect(screen.queryByRole("button",{name:"读取历史批次",hidden:true})).toBeNull();
 expect(screen.getByRole("region",{name:"文件夹原件链接接入"})).toBe(panel);
 fireEvent.click(within(panel).getByRole("button",{name:"只读核对原关系请求"}));
 await within(panel).findByText(/缺少本次操作的确认记录，处理结果仍待确认/);
 expect(bridge.call.mock.calls.filter(([op])=>op==="ingest_member_relations_apply")).toHaveLength(1);
 expect(apply).toBeDisabled();
});
it("SIMULATED actual App navigation guard protects an UNKNOWN request from the real page03 relation panel",async()=>{
 window.history.replaceState(null,"","/#page=16");
 const original=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation(async(op:string,...args:unknown[])=>{if(op==="ingest_member_relations_apply")throw new Error("SIMULATED ACK lost");return original(op,...args);});
 const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
 render(<App/>);fireEvent.click(await restore());
 await waitFor(()=>expect(window.location.hash).toBe("#page=03"));
 const chooser=await screen.findByRole("region",{name:"文件夹原件链接接入"});
 fireEvent.click(within(chooser).getByRole("button",{name:/Fixed note · 第 1 版/}));
 await screen.findByRole("heading",{name:"Fixed note"});
 const panel=await screen.findByRole("region",{name:"文件夹原件链接接入"});
 expect(panel.closest(".stitch-reader-details [data-business-scroll-owner=reader-inspector]")).not.toBeNull();
 const activeReader=screen.getByRole("region",{name:"阅读与编辑文档视图"});
 expect(activeReader).toHaveAttribute("data-reader-layout","split");
 const body=within(activeReader).getByRole("region",{name:"正文与原件滚动区"});
 expect(body).toHaveAttribute("data-business-scroll-owner","reader-body");
 expect(body.parentElement).toHaveAttribute("data-business-glass-frame","peer");
 expect(panel.closest("aside.stitch-reader-details")).toHaveAttribute("data-business-glass-frame","peer");
 expect(screen.getAllByText("批次链接与附件")).toHaveLength(1);
 fireEvent.click(within(panel).getByRole("button",{name:"读取完整批次映射"}));
 await within(panel).findByLabelText("链接目标 image.svg");
 fireEvent.click(within(panel).getByRole("button",{name:"确认映射并保存原件关系"}));
 await within(panel).findByText(/处理结果待确认/);confirm.mockClear();
 fireEvent.click(within(screen.getByRole("navigation",{name:"工作区入口"})).getByRole("button",{name:"资料库"}));
 stayWithUnsavedDraft();expect(confirm).not.toHaveBeenCalled();expect(window.location.hash).toBe("#page=03");
 expect(screen.getByRole("region",{name:"文件夹原件链接接入"})).toBe(panel);
 expect(bridge.call.mock.calls.filter(([op])=>op==="ingest_member_relations_apply")).toHaveLength(1);
});

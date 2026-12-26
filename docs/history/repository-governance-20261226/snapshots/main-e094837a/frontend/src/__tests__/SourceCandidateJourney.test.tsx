import {createHash,webcrypto} from "node:crypto";
import {existsSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {useState} from "react";
import userEvent from "@testing-library/user-event";
import {beforeEach,expect,it,vi} from "vitest";
import {act,fireEvent,render,renderHook,screen,waitFor,within} from "@testing-library/react";
import type {Editor} from "@tiptap/core";
import {SpaceView} from "../spaces/SpaceView";
import {CanonicalKnowledgeSpace} from "../spaces/CanonicalKnowledgeSpace";
import {DocumentEditor} from "../components/DocumentEditor";
import {DockWorkspace} from "../workspace/DockWorkspace";
import {outputReceipt} from "./fixtures/jobContentCoreFixture";
import {resetDiagnostics,useDiagnosticState} from "../presentation/diagnostics";
const bridge=vi.hoisted(()=>({call:vi.fn()}));
// Read the same canonical vocabulary that generates Rust KNOWLEDGE_TYPES.
// This remains a SIMULATED transport, but may not accept a type Core rejects.
const repoRoot=process.env.ARCHEAXIS_WORKTREE_ROOT??(existsSync(resolve(process.cwd(),"packages/contracts"))?process.cwd():resolve(process.cwd(),".."));
const vocabulary=JSON.parse(readFileSync(resolve(repoRoot,"packages/contracts/v1/assessment-vocabulary.schema.json"),"utf8")) as {$defs:{knowledge_type:{enum:string[]}}};
const allowedKnowledgeTypes=vocabulary.$defs.knowledge_type.enum;
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
vi.mock("../components/FolderIngest",()=>({FolderIngest:({onOpenSource}:{onOpenSource:(id:string,job:string)=>void})=><><button onClick={()=>onOpenSource("source-exact","job-exact")}>选择已完成批量原件</button><button onClick={()=>onOpenSource("source-other","job-other")}>选择另一个批量原件</button></>}));
vi.mock("../components/KnowledgeCoursePanel",()=>({KnowledgeCoursePanel:()=>null}));
const text="真实来源的引文正文",hash=createHash("sha256").update(text).digest("hex");
const source={source_id:"source-exact",source_revision:hash,sha256:hash,original_name:"source.txt",imported_at:"2026-10-11"};
const position=JSON.stringify({type:"text",start:0,end:6});
const anchor={anchor_id:"anchor-exact",source_id:source.source_id,source_revision:hash,position,location_status:"located"};
const candidateAnchor={...anchor,anchor_id:"candidate-anchor-exact",position:JSON.stringify({schema:"archeaxis.transform-text-selection/v1",job_id:"job-exact",transform_id:17,selection_start_utf16:0,selection_end_utf16:4,quote:text.slice(0,4)})};
const content={type:"doc",content:[{type:"paragraph",attrs:{block_id:"p"},content:[{type:"text",text:"已保存 "},{type:"evidenceReference",attrs:{...anchor,excerpt:"实际引文"}}]}]};
const doc={document_id:"doc-exact",source_id:source.source_id,source_revision:hash,title:"同源文档",version:1,editor_json:content,text_projection:"已保存",content_sha256:hash,blocks:[]};
function mockCore(mismatch=false,candidateStatus="CURRENT"){let accepted=false,knowledgeReads=0;bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
 const state={job_id:"job-exact",input_ref:source.source_id,kind:"text",state:"succeeded",attempt:1,request_id:"request-exact"};
 switch(op){
 case "sources_list":return {sources:[source]};case "documents_list":return {documents:[doc]};
 case "source_original":return {source_id:source.source_id,name:source.original_name,media_type:"text/plain",sha256:hash,content_base64:Buffer.from(text).toString("base64")};
 case "document_get":return doc;case "anchors_list":return {anchors:[anchor]};case "capabilities_list":return {};
 case "jobs_get":case "job_execution_status":return state;
 case "job_output":return outputReceipt(p.kind,p.kind==="text"?text:"[]");case "job_quality":return {job_id:"job-exact",engine:"fixture"};
 case "source_job_transform":return {source_id:source.source_id,job_id:"job-exact",raw_sha256:hash,transform_id:17,content:text};
 case "knowledge_from_transform":if(!allowedKnowledgeTypes.includes(String((p.body as Record<string,unknown>).knowledge_type)))throw new Error("400 unknown knowledge_type (canonical vocabulary)");return {knowledge_id:"knowledge-exact",anchor_id:candidateAnchor.anchor_id,status:"candidate",source_id:source.source_id,raw_sha256:hash,job_id:"job-exact",transform_id:17};
 case "knowledge_get":knowledgeReads++;return {knowledge_id:"knowledge-exact",anchor_id:candidateAnchor.anchor_id,source_id:mismatch&&knowledgeReads>1?"other-source":source.source_id,version:"knowledge-v1",title:"知识候选",body:"人工整理",status:accepted?"accepted":"candidate"};
 case "knowledge_qualification":return {knowledge_id:"knowledge-exact",requires_human_review:true};
 case "knowledge_review":accepted=true;return {knowledge_id:"knowledge-exact",version:"knowledge-v1"};
 case "anchor_resolve":{const selected=p.anchor_id===candidateAnchor.anchor_id?candidateAnchor:anchor;return {source_id:source.source_id,anchor_id:selected.anchor_id,source_revision:hash,current_source_revision:hash,status:selected===candidateAnchor?candidateStatus:"CURRENT",scope:"locator_provenance_only",position:selected.position};}
 default:throw new Error(`unconfigured ${op}`);
 }
});}
function expectSourceDiagnostic(region:HTMLElement, expectedId:string){
 expect(region).not.toHaveTextContent(expectedId);
 const diagnostics=renderHook(useDiagnosticState);
 fireEvent.click(within(region).getByRole("button",{name:"状态与诊断：原件编号与版本详细信息"}));
 expect(diagnostics.result.current.entries[0].payload).toEqual({source_id:expectedId,source_revision:hash});
 diagnostics.unmount();
}
function Journey(){const[page,setPage]=useState("16");return <SpaceView spaceId={page==="16"?"exchange":"library"} uiPageId={page} onInspect={()=>{}} onNavigate={()=>{throw new Error("legacy navigation forbidden");}} onOpenPage={setPage}/>;}
function DockJourney({initialPage="16",refuse=false,documentId}:{initialPage?:string;refuse?:boolean;documentId?:string}){const[page,setPage]=useState(initialPage);return <><nav><button onClick={()=>setPage("16")}>手动进入导入页</button><button onClick={()=>setPage("03")}>手动进入阅读页</button></nav><DockWorkspace spaceId={page==="16"?"exchange":"library"} uiPageId={page} initialDocumentId={documentId} onInspect={()=>{}} onNavigate={()=>{throw new Error("legacy navigation forbidden");}} onOpenPage={id=>{if(!refuse)setPage(id);}}/></>;}
class ResizeObserverStub{observe(){}unobserve(){}disconnect(){}}
beforeEach(()=>{resetDiagnostics();bridge.call.mockReset();vi.stubGlobal("crypto",webcrypto);vi.stubGlobal("ResizeObserver",ResizeObserverStub);});
it("SIMULATED actual native probe observes and opens the current Stitch reader disclosure before candidate editing",async()=>{
 mockCore();render(<DockJourney initialPage="03" documentId="doc-exact"/>);
 const reader=await screen.findByRole("region",{name:"阅读与编辑文档视图"});
 const summary=await within(reader).findByText("整理关联来源",{selector:"summary"});
 const details=summary.parentElement as HTMLDetailsElement;
 const source=readFileSync(resolve(repoRoot,"scripts/probes/aaos01_grouped_owner_loop.py"),"utf8");
 const script=source.match(/READER_SOURCE_TOOLS_OBSERVATION = r"""([\s\S]*?)"""/)![1];
 const observe=new Function("document",script);
 const rectangles=vi.spyOn(HTMLElement.prototype,"getClientRects").mockImplementation(function(this:HTMLElement){
   const rows=this.closest("[hidden]")?[]:[new DOMRect(0,0,100,30)];
   return Object.assign(rows,{item:(index:number)=>rows[index]??null});
 });
 try{
   expect(details.open).toBe(false);
   // The production observer used to query .ui-reader-page and returned [],
   // skipping this disclosure and trying to click its collapsed descendant.
   expect(observe(document)).toEqual([{open:false,summary:true}]);
   await userEvent.click(summary);
   expect(details.open).toBe(true);expect(observe(document)).toEqual([{open:true,summary:true}]);
   await userEvent.click(within(details).getByRole("button",{name:"整理此来源为知识候选"}));
   expect(await within(reader).findByRole("region",{name:"真实转换产物"})).toBeVisible();
 }finally{rectangles.mockRestore();}
});
it.each(["16","03"])("SIMULATED real Dockview transfers the exact source/job into a distinct reader host (initial page %s)",async initialPage=>{
 mockCore();render(<DockJourney initialPage={initialPage}/>);
 fireEvent.click(screen.getByRole("button",{name:"手动进入导入页"}));
 const exchange=await screen.findByRole("region",{name:"导入、导出与互通"});
 fireEvent.change(within(exchange).getByLabelText("筛选已读原件"),{target:{value:"保留批量页筛选"}});
 fireEvent.click(within(exchange).getByRole("button",{name:"选择已完成批量原件"}));
 fireEvent.click(await within(exchange).findByRole("button",{name:"阅读此原件与整理知识候选"}));
 const reader=await screen.findByRole("region",{name:"阅读与编辑文档视图"});
 const preparation=await within(reader).findByRole("region",{name:"同源知识整理"});
 expectSourceDiagnostic(preparation,source.source_id);expect(preparation).not.toHaveTextContent(hash);
 expect(bridge.call).toHaveBeenCalledWith("source_original",{source_id:source.source_id});
 fireEvent.click(within(preparation).getByRole("button",{name:"整理此来源为知识候选"}));
 expect(await within(reader).findByRole("textbox",{name:"选择实际引文"})).toHaveValue(text);
 expect(bridge.call).toHaveBeenCalledWith("source_job_transform",expect.objectContaining({source_id:source.source_id,job_id:"job-exact"}));
 fireEvent.click(screen.getByRole("button",{name:"手动进入导入页"}));
 expect(within(screen.getByRole("region",{name:"导入、导出与互通"})).getByLabelText("筛选已读原件")).toHaveValue("保留批量页筛选");
 expect(bridge.call.mock.calls.some(([op])=>["job_enqueue","job_execute","document_draft"].includes(op))).toBe(false);
});
it("SIMULATED refused Dock navigation leaves the retained reader unchanged and discards the pending source",async()=>{
 mockCore();const previous=bridge.call.getMockImplementation()!;
 const other={...source,source_id:"source-other",original_name:"other.txt"};
 bridge.call.mockImplementation((op:string,p:Record<string,unknown>={})=>op==="sources_list"?Promise.resolve({sources:[source,other]}):op==="source_original"&&p.source_id===other.source_id?Promise.resolve({source_id:other.source_id,name:other.original_name,media_type:"text/plain",sha256:hash,content_base64:Buffer.from(text).toString("base64")}):previous(op,p));
 const view=render(<DockJourney/>);
 fireEvent.click(await screen.findByRole("button",{name:"选择已完成批量原件"}));
 fireEvent.click(await screen.findByRole("button",{name:"阅读此原件与整理知识候选"}));
 const reader=await screen.findByRole("region",{name:"阅读与编辑文档视图"});
 expectSourceDiagnostic(await within(reader).findByRole("region",{name:"同源知识整理"}),source.source_id);
 fireEvent.click(screen.getByRole("button",{name:"手动进入导入页"}));view.rerender(<DockJourney refuse/>);
 fireEvent.click(screen.getByRole("button",{name:"选择另一个批量原件"}));
 const read=await screen.findByRole("button",{name:"阅读此原件与整理知识候选"});
 const before=bridge.call.mock.calls.filter(([op,p])=>op==="source_original"&&p.source_id===other.source_id).length;
 fireEvent.click(read);
 expect(screen.getByRole("region",{name:"导入、导出与互通"})).toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:"手动进入阅读页"}));
 expectSourceDiagnostic(within(screen.getByRole("region",{name:"阅读与编辑文档视图"})).getByRole("region",{name:"同源知识整理"}),source.source_id);
 expect(bridge.call.mock.calls.filter(([op,p])=>op==="source_original"&&p.source_id===other.source_id)).toHaveLength(before);
 fireEvent.click(screen.getByRole("button",{name:"手动进入导入页"}));view.rerender(<DockJourney/>);
 fireEvent.click(screen.getByRole("button",{name:"阅读此原件与整理知识候选"}));
 await waitFor(()=>expect(within(screen.getByRole("region",{name:"阅读与编辑文档视图"})).getByRole("region",{name:"同源知识整理"})).toHaveTextContent(other.original_name));
 expectSourceDiagnostic(within(screen.getByRole("region",{name:"阅读与编辑文档视图"})).getByRole("region",{name:"同源知识整理"}),other.source_id);
 expect(bridge.call.mock.calls.filter(([op,p])=>op==="source_original"&&p.source_id===other.source_id)).toHaveLength(before+1);
 view.rerender(<DockJourney documentId="doc-exact"/>);
 await waitFor(()=>expect(within(reader).getByRole("region",{name:"同源知识整理"}).closest("details")).toHaveClass("reader-source-tools"));
 expect(await within(reader).findByRole("textbox",{name:"文档草稿"})).toHaveTextContent("已保存");
});
it("SIMULATED transport follows canonical knowledge enum and rejects the old source_note type",async()=>{
  expect(allowedKnowledgeTypes).toContain("NOTE");expect(allowedKnowledgeTypes).not.toContain("source_note");
  mockCore();await expect(bridge.call("knowledge_from_transform",{body:{knowledge_type:"source_note"}})).rejects.toThrow("400 unknown knowledge_type");
});
async function createCandidate(){
 fireEvent.click(await screen.findByRole("button",{name:"选择已完成批量原件"}));
 fireEvent.click(await screen.findByRole("button",{name:"阅读此原件与整理知识候选"}));
 fireEvent.click(await screen.findByRole("button",{name:"整理此来源为知识候选"}));
 const quote=await screen.findByRole("textbox",{name:"选择实际引文"});(quote as HTMLTextAreaElement).setSelectionRange(0,4);fireEvent.select(quote);
 fireEvent.change(screen.getByRole("textbox",{name:"知识候选正文"}),{target:{value:"人工整理"}});
 fireEvent.click(screen.getByRole("button",{name:"创建知识候选"}));
 fireEvent.click(await screen.findByRole("button",{name:"前往知识库审核"}));
}

function researchSearch(head:(id:string)=>Promise<unknown>) {
 mockCore();
 const original=bridge.call.getMockImplementation()!;
 const origin=(id:string)=>({document_id:id,version:3,content_sha256:"c".repeat(64),conclusion_id:"origin"});
 const reference={kind:"source",source_id:source.source_id,sha256:hash};
 const research={schema:"archeaxis.research/v1",question:"证据范围",materials:[{id:"evidence",reference,note:"证据"}],
   hypotheses:[],methods:[],experiments:[],counterevidence:[],unresolved:[],
   conclusions:[{id:"origin",text:"固定引用结论",sources:[reference],basis:[reference]}]};
 bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
   if(op==="search")return {documents:[],transforms:[],items:["first","second"].map(id=>({knowledge_id:id,head:id,status:"candidate",active:true}))};
   if(op==="knowledge_get")return {...await original(op,p),knowledge_id:p.id,research_origin:origin(String(p.id))};
   if(op==="document_version")return {...doc,...origin(String(p.document_id)),title:String(p.document_id),
     editor_json:{type:"doc",content:[],attrs:{archeaxis_research:research}}};
   if(op==="document_checks")return head(String(p.document_id));
   return original(op,p);
 });
 render(<CanonicalKnowledgeSpace showMachine={false}/>);
 fireEvent.click(screen.getByRole("button",{name:"搜索"}));
}
it("preserves the pinned conclusion when currentness fails or the same version has changed bytes",async()=>{
 let mode="conflict";
 researchSearch(async id=>{
   if(mode==="offline")throw new Error("offline");
   return {document_id:id,version:3,content_sha256:"d".repeat(64),historical:false};
 });
 fireEvent.click(await screen.findByRole("button",{name:"first"}));
 expect(await screen.findByText(/同一版本的内容指纹不一致/)).toBeVisible();
 expect(screen.queryByRole("button",{name:/对照第/})).toBeNull();
 mode="offline";
 fireEvent.click(screen.getByRole("button",{name:"重新读取候选"}));
 expect(await screen.findByText(/未能核对当前研究版本/)).toBeVisible();
 expect(screen.getByText("固定引用结论")).toBeVisible();
 expect(screen.queryByRole("button",{name:/对照第/})).toBeNull();
 expect(bridge.call.mock.calls.some(([op])=>["document_get","knowledge_review","document_draft"].includes(op))).toBe(false);
});

it("does not apply a late head response to another knowledge selection",async()=>{
 let release!:(value:unknown)=>void;
 const delayed=new Promise(resolve=>{release=resolve;});
 researchSearch(async id=>id==="first"?delayed:{document_id:id,version:3,content_sha256:"c".repeat(64),historical:false});
 fireEvent.click(await screen.findByRole("button",{name:"first"}));
 expect(await screen.findByText("正在核对研究版本…")).toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:"second"}));
 expect(await screen.findByText("引用的研究版本与当前版本一致。")).toBeVisible();
 await act(async()=>{release({document_id:"first",version:4,content_sha256:"e".repeat(64),historical:false});await delayed;});
 expect(screen.getByText("second · 研究版本 3")).toBeVisible();
 expect(screen.getByText("引用的研究版本与当前版本一致。")).toBeVisible();
 expect(screen.queryByRole("button",{name:/对照第/})).toBeNull();
 expect(bridge.call.mock.calls.some(([op])=>["document_get","knowledge_review","document_draft"].includes(op))).toBe(false);
});

it("SIMULATED research-to-reader and cold review retain the exact conclusion and conflicting evidence",async()=>{
 mockCore();
 const original=bridge.call.getMockImplementation()!;
 const origin={document_id:"research-exact",version:2,content_sha256:"c".repeat(64),conclusion_id:"fixed-uncertain"};
 const reference={kind:"source",source_id:source.source_id,sha256:hash};
 const research={schema:"archeaxis.research/v1",question:"需要核对的研究问题",materials:[{id:"fixed-material",reference,note:"固定原件"}],
  hypotheses:[],methods:[],experiments:[],counterevidence:[{id:"different-scope",text:"原件之间的测量条件不同。",references:[reference]}],
  unresolved:[{id:"not-yet-proven",text:"能否迁移到长期记忆仍待验证。",references:[reference]}],
  conclusions:[{id:origin.conclusion_id,text:"现有出处无法确认长期效果。",sources:[reference],basis:[reference]}]};
 const fixed={...doc,title:"固定研究",...origin,editor_json:{type:"doc",content:[],attrs:{archeaxis_research:research,
  archeaxis_relations:{schema:"archeaxis.relations/v1",relations:[{id:"observed-contrast",kind:"contradicts",label:"样本范围冲突",target:reference}]}}}};
 let status="candidate", version=origin.version;
 let comparisonSha="e".repeat(64);
 bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
  if(op==="documents_list")return {documents:[fixed],next_cursor:null,snapshot_count:1};
  if(op==="document_get")return {...fixed,version};
  if(op==="document_checks")return {document_id:origin.document_id,version,historical:false,
    content_sha256:version===origin.version?origin.content_sha256:"e".repeat(64),checks:[],default_status:"unverified"};
  if(op==="document_version")return p.version===3?{...fixed,version:3,content_sha256:comparisonSha,text_projection:"更新后的研究记录"}:fixed;
  if(op==="search")return {documents:[],transforms:[],items:[{knowledge_id:"knowledge-exact",head:"固定研究条目",status,active:true}]};
  if(op==="source_jobs")return {source_id:source.source_id,jobs:[await original("jobs_get")]};
  if(op==="knowledge_from_research_transform")return {...await original("knowledge_from_transform",p),status,research_origin:origin};
  if(op==="knowledge_get")return {...await original(op,p),status,research_origin:origin};
  if(op==="knowledge_review")status="accepted";
  return original(op,p);
 });
 function ResearchJourney(){const [page,setPage]=useState("05");return <SpaceView spaceId={page==="05"?"evidence":"library"} uiPageId={page} onInspect={()=>{}} onNavigate={()=>{}} onOpenPage={setPage}/>;}
 const warm=render(<ResearchJourney/>);
 fireEvent.click(screen.getByText("研究文档与版本"));
 fireEvent.click(await screen.findByRole("button",{name:"固定研究 · 版本 2"}));
 await screen.findByText("固定研究 · 当前基准版本 2");
 fireEvent.click(screen.getByRole("button",{name:"结论 (1)"}));
 const organize=screen.getByRole("button",{name:"从已存结论 1整理候选"});
 expect(organize).toBeEnabled();fireEvent.click(organize);
 fireEvent.click(await screen.findByRole("button",{name:"整理此来源为知识候选"}));
 const quote=await screen.findByRole<HTMLTextAreaElement>("textbox",{name:"选择实际引文"});
 quote.setSelectionRange(0,4);fireEvent.select(quote);
 fireEvent.change(screen.getByRole("textbox",{name:"知识候选正文"}),{target:{value:"人工整理"}});
 const create=screen.getByRole("button",{name:"创建知识候选"});fireEvent.click(create);
 await screen.findByText("已保留绑定固定研究结论和引文的知识候选，尚未接受。");
 expect(bridge.call).toHaveBeenCalledWith("knowledge_from_research_transform",{body:{knowledge_type:"NOTE",body:"人工整理",source_id:source.source_id,job_id:"job-exact",transform_id:17,selection_start_utf16:0,selection_end_utf16:4,quote:text.slice(0,4),research_origin:origin}});
 expect(bridge.call.mock.calls.some(([op])=>["job_enqueue","job_execute","knowledge_from_transform","knowledge_review","public_research_search"].includes(op))).toBe(false);
 fireEvent.click(screen.getByRole("button",{name:"前往知识库审核"}));
 const pinned=await screen.findByRole("region",{name:"固定研究结论"});
 expect(within(pinned).getByText("现有出处无法确认长期效果。")).toBeVisible();
 expect(within(pinned).getByText("原件之间的测量条件不同。")).toBeVisible();
 expect(within(pinned).getByText("能否迁移到长期记忆仍待验证。")).toBeVisible();
 expect(within(pinned).getByText("相反 · 样本范围冲突")).toBeVisible();
 expect(await within(pinned).findByText("引用的研究版本与当前版本一致。")).toBeVisible();
 const accept=screen.getByRole("button",{name:"接受当前候选"});expect(accept).toBeDisabled();
 fireEvent.change(screen.getByRole("textbox",{name:"审核者"}),{target:{value:"测试审查人"}});fireEvent.click(accept);
 await screen.findByText("审核决定已由本地核心记录。");
 fireEvent.click(create);await screen.findByText("已读回绑定固定研究结论的知识条目，保留原有审核决定。");

 warm.unmount();version=3;bridge.call.mockClear();
 render(<CanonicalKnowledgeSpace showMachine={false}/>);fireEvent.click(screen.getByRole("button",{name:"搜索"}));
 fireEvent.click(await screen.findByRole("button",{name:"固定研究条目"}));
 const reopened=await screen.findByRole("region",{name:"固定研究结论"});
 expect(within(reopened).getByText("固定研究 · 研究版本 2")).toBeVisible();
 expect(bridge.call).toHaveBeenCalledWith("document_version",{document_id:origin.document_id,version:2});
 expect(bridge.call.mock.calls.some(([op])=>["document_get","knowledge_review","knowledge_from_research_transform"].includes(op))).toBe(false);

 expect(await within(reopened).findByText("研究已更新至第 3 版。此条目仍引用第 2 版。")).toBeVisible();
 expect(bridge.call).toHaveBeenCalledWith("document_checks",{document_id:origin.document_id});
 expect(bridge.call.mock.calls.filter(([op])=>op==="document_version")).toHaveLength(1);
 fireEvent.click(within(reopened).getByRole("button",{name:"对照第 3 版"}));
 expect(await within(reopened).findByText("更新后的研究记录")).toBeVisible();
 fireEvent.click(within(reopened).getByRole("button",{name:"查看固定研究版本"}));
 expect(await within(reopened).findByText("固定研究 · 第 2 版")).toBeVisible();
 expect(within(reopened).queryByText("更新后的研究记录")).toBeNull();
 expect(bridge.call.mock.calls.filter(([op])=>op==="document_version").map(([,p])=>p.version)).toEqual([2,3,2]);
 comparisonSha="f".repeat(64);
 fireEvent.click(within(reopened).getByRole("button",{name:"对照第 3 版"}));
 expect(await within(reopened).findByRole("alert")).toHaveTextContent(/固定版本指纹与搜索观察不一致/);
 expect(within(reopened).queryByText("更新后的研究记录")).toBeNull();
 expect(within(reopened).getByText("固定研究 · 研究版本 2")).toBeVisible();
 expect(within(reopened).getByText("现有出处无法确认长期效果。")).toBeVisible();
 expect(bridge.call.mock.calls.some(([op])=>["document_get","document_draft","knowledge_review","knowledge_from_research_transform"].includes(op))).toBe(false);

 const read=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation((op,p)=>op==="document_version"?Promise.resolve({...fixed,content_sha256:"d".repeat(64)}):read(op,p));
 fireEvent.click(screen.getByRole("button",{name:"重新读取候选"}));
 await screen.findByText("候选或来源绑定读取失败，审核按钮不可用。");
 expect(screen.queryByRole("region",{name:"固定研究结论"})).toBeNull();
 expect(screen.queryByRole("button",{name:"接受当前候选"})).toBeNull();
});
it("SIMULATED page03 CURRENT locator focuses and selects the exact immutable original text",async()=>{
 mockCore();render(<Journey/>);
 fireEvent.click(await screen.findByRole("button",{name:"选择已完成批量原件"}));
 fireEvent.click(await screen.findByRole("button",{name:"阅读此原件与整理知识候选"}));
 const original=await screen.findByLabelText("并排原件正文");
 fireEvent.click(await screen.findByRole("button",{name:"引用：实际引文"}));
 await waitFor(()=>expect(original).toHaveFocus());
 expect(window.getSelection()?.toString()).toBe(new TextDecoder().decode(new TextEncoder().encode(text).slice(0,6)));
 expect(bridge.call).toHaveBeenCalledWith("anchor_resolve",{source_id:source.source_id,anchor_id:anchor.anchor_id});
});
it("SIMULATED mounted grouped UI preserves exact source/job/transform/anchor/candidate and requires explicit human review",async()=>{
 mockCore();render(<Journey/>);await createCandidate();
 const accept=await screen.findByRole("button",{name:"接受当前候选"});expect(accept).toBeDisabled();
 expect(bridge.call).toHaveBeenCalledWith("anchor_resolve",{source_id:source.source_id,anchor_id:candidateAnchor.anchor_id});
 expect(bridge.call.mock.calls.filter(([op])=>["job_enqueue","job_execute","knowledge_review"].includes(op))).toEqual([]);
 const request=bridge.call.mock.calls.find(([op])=>op==="knowledge_from_transform")![1];expect(request.body).toMatchObject({knowledge_type:"NOTE",source_id:source.source_id,job_id:"job-exact",transform_id:17,quote:text.slice(0,4)});
 fireEvent.change(screen.getByRole("textbox",{name:"审核者"}),{target:{value:"SYNTHETIC reviewer"}});fireEvent.click(accept);
 await waitFor(()=>expect(bridge.call).toHaveBeenCalledWith("knowledge_review",{id:"knowledge-exact",body:{action:"accepted",reviewer:"SYNTHETIC reviewer",note:"",expected_version:"knowledge-v1"}}));
});
it("SIMULATED refuses candidate readback bound to a different source and never grants review",async()=>{
 mockCore(true);render(<Journey/>);await createCandidate();await screen.findByText("候选或来源绑定读取失败，审核按钮不可用。");expect(screen.queryByRole("button",{name:"接受当前候选"})).toBeNull();expect(bridge.call.mock.calls.some(([op])=>op==="knowledge_review")).toBe(false);
});
it.each(["STALE","UNSUPPORTED"])("SIMULATED refuses %s candidate locator even when the reading locator is CURRENT",async status=>{
 mockCore(false,status);render(<Journey/>);await createCandidate();await screen.findByText("候选或来源绑定读取失败，审核按钮不可用。");expect(screen.queryByRole("button",{name:"接受当前候选"})).toBeNull();expect(bridge.call.mock.calls.some(([op])=>op==="knowledge_review")).toBe(false);
});
it("SIMULATED actual Tiptap transaction serializes the exact locator and click passes its immutable identities",async()=>{
 const save=vi.fn().mockResolvedValue({content,version:2}),activate=vi.fn();render(<DocumentEditor content={content} version={1} onSave={save} onReferenceActivate={activate}/>);
 const textbox=await screen.findByRole("textbox",{name:"文档草稿"});const editor=(textbox as HTMLElement&{editor:Editor}).editor;
 act(()=>{editor.commands.insertContent("编辑 ");});fireEvent.click(screen.getByRole("button",{name:"保存草稿"}));await waitFor(()=>expect(save).toHaveBeenCalled());
 const json=save.mock.calls[0][0];expect(JSON.stringify(json)).toContain(position.replace(/"/g,'\\"'));
 fireEvent.click(screen.getByRole("button",{name:"引用：实际引文"}));expect(activate).toHaveBeenCalledWith(expect.objectContaining({anchor_id:anchor.anchor_id,source_id:source.source_id,source_revision:hash,position}));
 activate.mockClear();fireEvent.keyDown(screen.getByRole("button",{name:"引用：实际引文"}),{key:"Enter"});expect(activate).toHaveBeenCalledWith(expect.objectContaining({position}));
});

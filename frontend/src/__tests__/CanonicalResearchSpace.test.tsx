import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { simulateCitationLayout } from "../test/citationLayout";
import { useState } from "react";
import { StitchResearchOutlet } from "../components/StitchWorkspaceChrome";
import { webcrypto } from "node:crypto";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CanonicalResearchSpace, parseResearch, type ResearchValue } from "../spaces/CanonicalResearchSpace";
import type { DocumentDto } from "../api/generated/core-contract";
import { DiagnosticConsole } from "../components/DiagnosticConsole";
import { resetDiagnostics } from "../presentation/diagnostics";
import { DocumentBusinessProvider, DocumentBusinessSessions } from "../workspace/documentSessions";
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock("../api/core",()=>({coreCommand:bridge.call}));
vi.mock("../components/PdfReader",()=>({PdfReader:({bytes,page,onPageChange,onRendered}:{
 bytes:Uint8Array;page:number;onPageChange:(page:number)=>void;onRendered?:(bytes:Uint8Array,page:number)=>void;
})=><><output aria-label="PDF 阅读页">{page}</output>
 <button onClick={()=>onPageChange(page+1)}>模拟翻页</button>
 <button onClick={()=>onRendered?.(bytes,page)}>模拟绘制当前页</button>
 <button onClick={()=>onRendered?.(bytes,page-1)}>模拟错页回执</button></>}));

type J=Record<string,any>;

it("shows guidance in the reference panel while choosing a research topic without writing a draft",async()=>{
 function Harness(){
  const [host,setHost]=useState<HTMLDivElement|null>(null);
  return <StitchResearchOutlet.Provider value={{host,onLocate:vi.fn()}}>
   <div aria-label="资料出口" ref={setHost}/><CanonicalResearchSpace startAtTopics/>
  </StitchResearchOutlet.Provider>;
 }
 render(<Harness/>);
 const portal=within(screen.getByLabelText("资料出口"));
 expect(await portal.findByRole("status")).toHaveTextContent("先打开一个研究问题");
 expect(portal.queryByRole("complementary")).toBeNull();
 expect(requests).toHaveLength(0);
});

it("ports the live bound materials without replacing the editor, saving, or retaining closed contents",async()=>{
 const research=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 research.materials=[{id:"material_one",note:"原有材料",reference:{kind:"document",document_id:"doc_b",version:2}}];
 const before=structuredClone(research),located=vi.fn();
 function Harness(){const [host,setHost]=useState<HTMLDivElement|null>(null),[open,setOpen]=useState(true);return <StitchResearchOutlet.Provider value={{host:open?host:null,onLocate:located}}><button onClick={()=>setOpen(!open)}>切换资料窗</button><div aria-label="资料出口" ref={setHost}/><CanonicalResearchSpace/></StitchResearchOutlet.Provider>;}
 const view=render(<Harness/>);await openA();
 const editor=screen.getByRole("region",{name:"研究编辑区"}),question=screen.getByRole("textbox",{name:"研究问题"});
 const sidebar=screen.getByRole("complementary",{name:"相关资料"});
 expect(editor).not.toContainElement(sidebar);expect(sidebar.parentElement).toHaveAttribute("aria-label","资料出口");
 expect(sidebar).toHaveTextContent("版本 2");expect(screen.getAllByRole("complementary",{name:"相关资料"})).toHaveLength(1);
 fireEvent.click(within(sidebar).getByRole("button",{name:"定位相关材料 1"}));
 expect(document.activeElement).toHaveAttribute("data-research-material","material_one");expect(located).toHaveBeenCalledTimes(1);
 selectPane("overview");fireEvent.change(question,{target:{value:"仍在原编辑器中的草稿"}});
 selectPane("evidence");fireEvent.change(screen.getByRole("textbox",{name:"材料说明 1"}),{target:{value:"同步修改说明"}});
 expect(sidebar).toHaveTextContent("同步修改说明");expect(sidebar).toHaveTextContent("草稿有未保存修改");
 selectPane("overview");fireEvent.click(screen.getByRole("button",{name:"切换资料窗"}));expect(screen.queryByRole("complementary",{name:"相关资料"})).not.toBeInTheDocument();
 expect(question).toHaveValue("仍在原编辑器中的草稿");expect(screen.getByRole("region",{name:"研究编辑区"})).toBe(editor);
 fireEvent.click(screen.getByRole("button",{name:"切换资料窗"}));
 expect(screen.getByRole("textbox",{name:"研究问题"})).toBe(question);expect(screen.getByRole("complementary",{name:"相关资料"})).toHaveTextContent("同步修改说明");
 expect((docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research).toEqual(before);expect(requests).toHaveLength(0);
 view.unmount();expect(screen.queryByRole("complementary",{name:"相关资料"})).not.toBeInTheDocument();
});

it("late verified original preserves editing focus and input after the request was started",async()=>{
 const raw=new TextEncoder().encode("verified original");
 const sha=Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",raw))).map(n=>n.toString(16).padStart(2,"0")).join("");
 const research=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 research.materials=[{id:"material_focus",note:"原件",reference:{kind:"source",source_id:"source_actual",sha256:sha}}];
 let resolveOriginal!:(value:unknown)=>void;
 bridge.call.mockImplementation((op:string,p:J)=>op==="source_original"?new Promise(resolve=>{resolveOriginal=resolve;}):original(op,p));
 render(<CanonicalResearchSpace/>);await openA();
 selectPane("evidence");const button=screen.getByRole("button",{name:"读取校验原件"});button.focus();fireEvent.click(button);
 selectPane("overview");const question=screen.getByRole("textbox",{name:"研究问题"});question.focus();editQuestion("读取期间继续编辑");
 await act(async()=>resolveOriginal({source_id:"source_actual",name:"source.txt",media_type:"text/plain",sha256:sha,content_base64:btoa(String.fromCharCode(...raw))}));
 await screen.findByText("verified original");expect(question).toHaveFocus();expect(question).toHaveValue("读取期间继续编辑");expect(requests).toHaveLength(0);
});
const value=(question:string):ResearchValue=>({schema:"archeaxis.research/v1",question,materials:[],hypotheses:[],methods:[],experiments:[],counterevidence:[],conclusions:[],unresolved:[]});
function dto(id:string,question:string,version=1):DocumentDto{return {document_id:id,title:id,version,content_sha256:"a".repeat(64),source_id:null,source_revision:null,text_projection:question,blocks:[{block_id:`block_${id}`,kind:"paragraph",ordinal:0,node_json:{type:"paragraph"},text_projection:"body",codec_status:"known"}],editor_json:{type:"doc",attrs:{ownerUnknown:{raw:"未修改的外层载荷"},archeaxis_research:value(question)},content:[{type:"ownerUnknown",attrs:{block_id:`block_${id}`},payload:{raw:"未知块原文\r\n保留 "}}]}};}
let docs:Map<string,DocumentDto>,requests:J[],original:(op:string,p:J)=>Promise<unknown>,events:boolean[];
beforeEach(()=>{vi.stubGlobal("crypto",webcrypto);docs=new Map([["doc_a",dto("doc_a","A")],["doc_b",dto("doc_b","B")]]);requests=[];events=[];bridge.call.mockReset();original=async(op:string,p:J={})=>{
 if(op==="documents_list")return {documents:[...docs.values()],next_cursor:null,snapshot_count:docs.size};
 if(op==="sources_list")return {sources:[{source_id:"source_actual",source_revision:"b".repeat(64),sha256:"b".repeat(64),original_name:"真实来源.txt",imported_at:"fixture"}]};
 if(op==="document_get")return structuredClone(docs.get(p.document_id));
 if(op==="document_version")return dto(p.document_id,"历史原文",p.version);
 if(op==="search")return {items:[],transforms:[],count:0,transform_count:0,documents:[],document_count:0};
 if(op==="document_create"){requests.push(structuredClone(p));const id=await documentRequestIdentity(p.body.create_request_id);let d=docs.get(id);if(!d){d={...dto(id,""),title:p.body.title,editor_json:structuredClone(p.body.editor_json)};docs.set(d.document_id,d);}return structuredClone(d);}
 if(op==="document_draft"){requests.push(structuredClone(p));const old=docs.get(p.document_id)!;if(old.version!==p.body.expected_version)throw new Error("409");const d={...old,version:old.version+1,editor_json:structuredClone(p.body.editor_json)};docs.set(d.document_id,d);return structuredClone(d);}
 throw new Error(`unimplemented fixture operation ${op}`);
};bridge.call.mockImplementation(original);});
afterEach(()=>{resetDiagnostics();vi.restoreAllMocks();vi.unstubAllGlobals();});

it("offers one next step for a confirmed empty document list and never presents read failure as empty",async()=>{
 docs.clear();
 render(<CanonicalResearchSpace/>);
 expect(await screen.findByText("尚无文档，请先写下研究问题。")).toBeVisible();
 expect(screen.getByRole("textbox",{name:"研究问题"})).toBeEnabled();
 bridge.call.mockImplementation((op:string,p:J)=>op==="documents_list"?Promise.reject(new Error("offline")):original(op,p));
 fireEvent.click(screen.getByText("研究文档与版本",{selector:"summary"}));
 fireEvent.click(screen.getByRole("button",{name:"刷新文档列表"}));
 expect(await screen.findByRole("alert",{name:"研究操作状态"})).toHaveTextContent("文档列表读取失败，请在“研究文档与版本”中刷新。");
 expect(screen.queryByText("尚无文档，请先写下研究问题。")).toBeNull();
 expect(requests).toHaveLength(0);
});

it("shows the question and save first; reveals public search only on explicit keyboard intent", async()=>{
 const user=userEvent.setup();
 render(<CanonicalResearchSpace/>);
 await waitFor(()=>expect(bridge.call).toHaveBeenCalledWith("documents_list",{include_research:true}));
 const question=screen.getByRole("textbox",{name:"研究问题"});
 expect(question).toBeVisible();
 expect(screen.getByLabelText("研究标题")).not.toBeVisible();
 expect(screen.getByLabelText("公开检索关键词")).not.toBeVisible();
 expect(screen.queryByRole("button",{name:"形成结论"})).toBeNull();
 expect(screen.getByRole("button",{name:"保存研究草稿"})).toBeEnabled();
 const operationsBeforeTyping=bridge.call.mock.calls.length;
 await user.type(question,"这两份资料为何不同？");
 const trigger=screen.getByText("展开公开检索");
 // Native summary keyboard activation is verified in Chromium, not simulated by jsdom.
 fireEvent.click(trigger);
 expect(trigger.closest("details")).toHaveAttribute("open");
 const keyword=screen.getByRole("textbox",{name:"公开检索关键词"});
 expect(keyword).toHaveValue("");
 expect(screen.getByRole("button",{name:"授权并检索公开资料"})).toBeDisabled();
 await user.type(keyword,"公开资料");
 await user.keyboard("{Escape}");
 expect(trigger).toHaveFocus();
 expect(keyword).not.toBeVisible();
 expect(bridge.call.mock.calls.slice(operationsBeforeTyping).some(([operation])=>/public_research|document_(create|draft)/.test(operation))).toBe(false);
 expect(requests).toHaveLength(0);
 selectPane("notes");expect(question).not.toBeVisible();
 selectPane("overview");expect(screen.getByRole("textbox",{name:"研究问题"})).toBe(question);
 expect(question).toHaveValue("这两份资料为何不同？");
 fireEvent.click(trigger);
 expect(keyword).toBeVisible();
 expect(keyword).toHaveValue("公开资料");
});

it("keeps the research content landmark distinct from its Dockview host and explains the first saved artifact",async()=>{
 render(<div role="region" aria-label="研究空间"><CanonicalResearchSpace/></div>);
 await waitFor(()=>expect(bridge.call).toHaveBeenCalledWith("documents_list",{include_research:true}));
 expect(screen.getAllByRole("region",{name:"研究空间"})).toHaveLength(1);
 expect(screen.getByRole("region",{name:"研究专题内容"})).toBeInTheDocument();
 const guide=screen.getByLabelText("研究步骤");
 expect(guide).not.toHaveAttribute("open");
 expect(screen.getByText("保存后仍需人工核实结论。")).not.toBeVisible();
 fireEvent.click(within(guide).getByText("查看说明"));
 expect(within(guide).getByText("写下一个具体问题。")).toBeVisible();
 expect(screen.getByText("保存后仍需人工核实结论。")).toBeVisible();
 expect(screen.getByText("保存在本地研究文档")).toBeInTheDocument(); expect(requests).toHaveLength(0);
});

it("offers an explicit retry of the same pending save without creating a second research request",async()=>{
 let fail=true;
 bridge.call.mockImplementation(async(op:string,p:J)=>{if(op==="document_create"&&fail){requests.push(structuredClone(p));throw new Error("receipt lost");}return original(op,p);});
 render(<CanonicalResearchSpace/>);editQuestion("小白使用中的第一份研究");
 fireEvent.click(screen.getByRole("button",{name:"保存研究草稿"}));
 const retry=await screen.findByRole("button",{name:"重试原保存请求"});
 const first=structuredClone(requests[0]); expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("小白使用中的第一份研究");
 fail=false; fireEvent.click(retry);
 await waitFor(()=>expect(requests).toHaveLength(2)); expect(requests[1]).toEqual(first);
 await waitFor(()=>expect(screen.queryByRole("button",{name:"重试原保存请求"})).not.toBeInTheDocument());
});

it("keeps public search preparation local and saves only an explicit unresolved plan",async()=>{
 render(<CanonicalResearchSpace/>);await openA();
 fireEvent.click(screen.getByText("展开公开检索"));
 const panel=screen.getByRole("region",{name:"公开资料检索"});
 expect(within(panel).getByRole("textbox",{name:"公开检索关键词"})).toHaveValue("");
 expect(panel).toHaveTextContent("尚未检索公开资料");
 expect(within(panel).getByRole("button",{name:"授权并检索公开资料"})).toBeDisabled();
 fireEvent.change(within(panel).getByRole("textbox",{name:"公开检索关键词"}),{target:{value:"间隔复习 证据"}});
 fireEvent.click(within(panel).getByRole("button",{name:"把检索计划加入未决草稿"}));
 expect(requests).toHaveLength(0);
 selectPane("notes");expect((screen.getByRole("textbox",{name:"未决 1"}) as HTMLTextAreaElement).value).toContain("间隔复习 证据");
 fireEvent.click(screen.getByRole("button",{name:"保存研究草稿"}));
 await waitFor(()=>expect(requests).toHaveLength(1));
 const saved=requests[0].body.editor_json.attrs.archeaxis_research;
 expect(saved.unresolved[0].references).toEqual([]);
 expect(saved.unresolved[0].text).toContain("未执行外部检索");
 expect(bridge.call.mock.calls.some(([op])=>op==="search"||String(op).includes("external"))).toBe(false);
});

it("keeps the saved quote readable and its complete fixed identity in diagnostics without changing the stored research",async()=>{
 resetDiagnostics();
 const research=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 const reference={kind:"source" as const,source_id:"source_actual",sha256:"b".repeat(64)};
 const citation={schema:"archeaxis.research-citation/v1" as const,anchor_id:"anchor_private",source_sha256:"b".repeat(64),anchor_position_sha256:"c".repeat(64),quote:"原文甲😀\r\n乙仍保留",quote_sha256:"d".repeat(64),read_snapshot_sha256:"b".repeat(64)};
 research.materials=[{id:"material_private",note:"作者说明",reference,citation}];
 const stored=structuredClone(docs.get("doc_a"));
 const view=render(<><CanonicalResearchSpace/><DiagnosticConsole/></>);await openA();
 const region=screen.getByRole("region",{name:"研究编辑区"});
 expect(region.textContent).not.toMatch(/source_actual|anchor_private|b{64}|c{64}/);
 selectPane("evidence");const quote=within(region).getByRole("complementary",{name:"已保存版本的引文快照"});
 const shown=region.querySelector(".research-reference-name")!;
 expect(shown.textContent).toBe("固定原件（名称待核）");
 expect(shown.textContent).not.toContain(reference.sha256.slice(0,10));
 expect(quote.querySelector("blockquote")!.textContent).toBe(citation.quote);
 fireEvent.click(within(quote).getByRole("button",{name:"查看诊断：研究引文原始记录"}));
 expect(JSON.parse(view.container.querySelector(".diagnostic-console pre")!.textContent!)).toEqual({reference,citation});
 expect(docs.get("doc_a")).toEqual(stored);expect(requests).toHaveLength(0);
});

it("does not borrow a newer document title for an older fixed reference",async()=>{
 const latest=dto("doc_b","B",2);latest.title="只属于新版的标题";docs.set("doc_b",latest);
 const research=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 research.hypotheses=[{id:"h",text:"作者假设",references:[{kind:"document",document_id:"doc_b",version:1,block_id:"block_private"}]}];
 const open=vi.fn();render(<CanonicalResearchSpace onOpenDocument={open}/>);await openA();
 selectPane("notes");const section=screen.getByRole("region",{name:"假设"});
 expect(section).toHaveTextContent("文档名称尚未读取 · 版本 1");
 expect(section.textContent).not.toMatch(/只属于新版的标题|doc_b|block_private/);
 fireEvent.click(within(section).getByRole("button",{name:"打开固定版本"}));
 expect(open).toHaveBeenCalledWith("doc_b",1,"block_private");expect(requests).toHaveLength(0);
});

it("keeps original reference records accessible when another view owns the write lease",async()=>{
 resetDiagnostics();
 const sessions=new DocumentBusinessSessions("workspace","initial");sessions.acquire("doc_a","writer");
 const research=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 research.materials=[{id:"m",note:"只读材料",reference:{kind:"source",source_id:"source_actual",sha256:"b".repeat(64)}}];
 const view=render(<><DocumentBusinessProvider sessions={sessions} viewId="reader"><CanonicalResearchSpace/></DocumentBusinessProvider><DiagnosticConsole/></>);
 await openA();expect(screen.getByRole("button",{name:"保存研究草稿"})).toBeDisabled();
 const button=screen.getByRole("button",{name:"查看诊断：只读研究引用记录"});expect(button).toBeEnabled();fireEvent.click(button);
 expect(JSON.parse(view.container.querySelector(".diagnostic-console pre")!.textContent!)).toEqual({base_document:{document_id:"doc_a",version:1},draft:research,draft_dirty:false,save_pending:false});
 expect(sessions.session("doc_a").owner).toBe("writer");expect(requests).toHaveLength(0);
});

async function replayFixture(status:"CURRENT"|"STALE"="CURRENT") {
 const reference={kind:"source" as const,source_id:"source_actual",sha256:"b".repeat(64)};
 const position=JSON.stringify({type:"text",start:0,end:6});
 const digest=async(text:string)=>Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",new TextEncoder().encode(text)))).map(v=>v.toString(16).padStart(2,"0")).join("");
 const citation={schema:"archeaxis.research-citation/v1" as const,anchor_id:"anchor_replay",source_sha256:reference.sha256,anchor_position_sha256:await digest(position),quote:"原文",quote_sha256:await digest("原文"),read_snapshot_sha256:reference.sha256};
 const result={source_id:reference.source_id,anchor_id:citation.anchor_id,status,reason:status==="CURRENT"?"MATCH":"REVISION_CHANGED",source_revision:reference.sha256,current_source_revision:status==="CURRENT"?reference.sha256:"c".repeat(64),position,scope:"locator_provenance_only"};
 (docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research.materials=[{id:"m",note:"作者引文",reference,citation}];
 return {reference,citation,result};
}

it.each(["current","changed","stale","zero-width","obscured","multiline","srt"] as const)("opens the exact repeated quote from overview or reports a failed location (%s)", async mode=>{
 const {citation,reference,result}=await replayFixture(mode==="stale"?"STALE":"CURRENT");
 const encode=(s:string)=>new TextEncoder().encode(s);
 const digest=async(s:string)=>Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",encode(s)))).map(n=>n.toString(16).padStart(2,"0")).join("");
 const quote=mode==="zero-width"?"\u200b":mode==="multiline"?"中文e\u0301\n下一行":"原文";
 const before="原文😀\n正文 ",text=before+(mode==="changed"?"异文":quote)+"。";
 citation.quote=quote;citation.quote_sha256=await digest(quote);
 if(mode!=="changed"&&mode!=="stale")
   simulateCitationLayout(".research-original-view mark",quote,mode==="current"||mode==="srt"?"rendered":mode);
 const start=encode(before).length;
 reference.sha256=citation.read_snapshot_sha256=citation.source_sha256=result.source_revision=await digest(text);
 if(mode!=="stale")result.current_source_revision=reference.sha256;
 result.position=JSON.stringify({type:"text",start,end:start+encode(quote).length,checksum:citation.quote_sha256});
 citation.anchor_position_sha256=await digest(result.position);
 bridge.call.mockImplementation(async(op:string,p:J)=>op==="anchor_resolve"?result:op==="source_original"?
   {source_id:reference.source_id,name:mode==="srt"?"quote.srt":"article.txt",media_type:mode==="srt"?"application/x-subrip":"text/plain",sha256:reference.sha256,content_base64:btoa(String.fromCharCode(...encode(text)))}:original(op,p));
 render(<CanonicalResearchSpace/>);await openA();
 const trigger=screen.getByRole("button",{name:/固定原件 .*打开原文/});
 trigger.focus();fireEvent.click(trigger);
 if(mode==="zero-width"||mode==="obscured"){
   expect(await screen.findByText("原件已打开，但未能显示指定位置。")).toHaveAttribute("role","alert");
   const preview=screen.getByLabelText("已读取并核对指纹的原件");
   expect(preview.textContent).toContain(text);
   expect(preview.querySelector("mark")).toBeNull();
   expect(screen.queryByLabelText("已定位的原文引文")).toBeNull();
   expect(screen.getByRole("checkbox",{name:/已打开原文/})).not.toBeChecked();
   expect(screen.queryByText("人工已核对")).toBeNull();
   expect(bridge.call.mock.calls.filter(([op])=>op==="anchor_resolve")).toHaveLength(1);
   fireEvent.click(screen.getByLabelText("关闭原件预览"));
   expect(document.activeElement).toBe(trigger);
   selectPane("evidence");
   expect(await screen.findByText(/定位尚未确认，历史快照仍保留/)).toBeInTheDocument();
   expect(screen.queryByText(/引文定位仍有效/)).toBeNull();
 }else if(mode==="current"||mode==="srt"||mode==="multiline"){
   const mark=await screen.findByLabelText("已定位的原文引文");
   expect(mark.textContent).toBe(quote);expect(mark.previousSibling?.textContent).toBe(before);
   expect(document.activeElement).toBe(mark);
   expect(await screen.findByRole("checkbox",{name:/已打开原文/})).not.toBeChecked();
   fireEvent.keyDown(mark,{key:"Escape",isComposing:true});
   expect(screen.getByLabelText("关闭原件预览")).toBeVisible();
   fireEvent.keyDown(mark,{key:"Escape"});
   expect(screen.queryByLabelText("关闭原件预览")).toBeNull();
   expect(document.activeElement).toBe(trigger);
 }else{
   await screen.findByText(mode==="stale"?"引文定位已过期；历史快照仍保留，可核对当前原件。":"原件内容与引文位置不符，未跳转到其他位置。");
   expect(screen.queryByLabelText("已读取并核对指纹的原件")).toBeNull();
   expect(screen.queryByRole("checkbox",{name:/已打开原文/})).toBeNull();
 }
 expect(requests).toHaveLength(0);
});

it("offers editing after the evidence, then saves only an explicit revision and keeps doubts as drafts",async()=>{
 const record=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 record.materials=[{id:"m",note:"核对内容",reference:{kind:"source",source_id:"source_actual",sha256:"b".repeat(64)}}];
 render(<CanonicalResearchSpace/>);
 await openA();
 const decision=()=>within(screen.getByRole("group",{name:"研究记录操作"}));
 expect(screen.queryByRole("button",{name:"形成结论"})).toBeNull();
 expect(decision().queryByRole("button",{name:"确认修订"})).toBeNull();
 fireEvent.click(decision().getByRole("button",{name:"修订记录"}));
 expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveFocus();
 editQuestion("临时修改");
 fireEvent.click(decision().getByRole("button",{name:"撤销问题修改"}));
 expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue(record.question);
 editQuestion("A 的修订");
 expect(requests).toHaveLength(0);
 fireEvent.click(decision().getByRole("button",{name:"确认修订"}));
 await screen.findByText(/研究草稿已保存并读回/);
 const saved=requests[0].body.editor_json.attrs.archeaxis_research;
 expect(saved.question).toBe("A 的修订");
 fireEvent.click(decision().getByRole("button",{name:"撤销本次修订"}));
 expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue(record.question);
 expect(requests).toHaveLength(1);
 fireEvent.click(decision().getByRole("button",{name:"撤销问题修改"}));
 expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("A 的修订");
 expect(saved.materials).toEqual(record.materials);
 expect(requests).toHaveLength(1);
 fireEvent.click(decision().getByRole("button",{name:"保留疑点"}));
 const doubt=screen.getByRole("textbox",{name:"未决 1"});
 expect(doubt).toHaveFocus();
 fireEvent.change(doubt,{target:{value:"来源是否相互独立？"}});
 expect(requests).toHaveLength(1);
 await save();
 expect(requests[1].body.editor_json.attrs.archeaxis_research.unresolved[0].text).toBe("来源是否相互独立？");
 expect(bridge.call.mock.calls.some(([op])=>op==="knowledge_review")).toBe(false);
});

it("compares the same research field after reordering, including inserts and removals",async()=>{
 const {researchChange}=await import("../spaces/OrbitResearch");
 const draft=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 const row=(id:string,text:string)=>({id,text,sources:[],basis:[]});
 const before={...draft,conclusions:[row("a","原有结论"),row("b","乙区有三条")]};
 const reversed={...before,conclusions:[...before.conclusions].reverse()};
 expect(researchChange(before,reversed)).toBeNull();
 const more={...before,conclusions:[row("n","新结论"),...reversed.conclusions]};
 expect(researchChange(before,more)?.parts).toMatchObject([{missing:true},{missing:false,changed:"新结论"}]);
 expect(researchChange(more,before)?.parts).toMatchObject([{missing:false,changed:"新结论"},{missing:true}]);
 const revised={...more,conclusions:[row("n","新结论"),row("b","乙区有四条"),row("a","原有结论")]};
 expect(researchChange(before,revised)).toMatchObject({label:"结论",parts:[{prefix:"乙区有",changed:"三",tail:"条"},{changed:"四"}]});
});

it("does not compare material notes across a changed source hash, anchor or document version",async()=>{
 const {researchChange}=await import("../spaces/OrbitResearch");
 const draft=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 const source={kind:"source" as const,source_id:"same",sha256:"a".repeat(64)};
 const citation={schema:"archeaxis.research-citation/v1" as const,anchor_id:"first",source_sha256:source.sha256,
   anchor_position_sha256:"c".repeat(64),quote:"甲",quote_sha256:"d".repeat(64),read_snapshot_sha256:source.sha256};
 const a={id:"stable",note:"原注",reference:source,citation};
 const before={...draft,materials:[a]};
 const after=(material:typeof a)=>({...draft,materials:[{...material,note:"新注"}]});
 expect(researchChange(before,after(a))?.parts[0]).toMatchObject({changed:"原",missing:false});
 expect(researchChange(before,after({...a,reference:{...source,sha256:"e".repeat(64)}}))?.parts[0].missing).toBe(true);
 expect(researchChange(before,after({...a,citation:{...citation,anchor_id:"other"}}))?.parts[0].missing).toBe(true);
 const doc=(version:number)=>({...draft,materials:[{id:"stable",note:"相同",reference:{kind:"document" as const,document_id:"doc",version}}]});
 expect(researchChange(doc(1),doc(2))?.parts[0].missing).toBe(true);
});

it("keeps the Wikipedia lead separate from full replay, manual review and both saved history actions",async()=>{
 const {OrbitResearch}=await import("../spaces/OrbitResearch");
 const ref=(id:string)=>({kind:"source" as const,source_id:"source_"+id,sha256:id.repeat(64)});
 const sentence="原文中的 [[连续]] 一句。";
 const quote=["AAOS 派生内容快照（不是上游原始字节；未作专业核验）","来源：encyclopedia / wikipedia","标题：条目",
  "地址：https://en.wikipedia.org/w/index.php?oldid=81","表示：wikitext","内容范围：excerpt",
  "定位说明：pageid=7;revid=81;section=0","","内容：","{{Infobox|nested={{test}}}}",sentence+"<ref>附注</ref>后文。"].join("\n");
 const digest=async(text:string)=>Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",new TextEncoder().encode(text)))).map(v=>v.toString(16).padStart(2,"0")).join("");
 const reference={...ref("b"),sha256:await digest(quote)};
 const citation={schema:"archeaxis.research-citation/v1" as const,anchor_id:"unchanged",source_sha256:reference.sha256,
  read_snapshot_sha256:reference.sha256,quote,quote_sha256:reference.sha256,anchor_position_sha256:"d".repeat(64)};
 const external={reference,id:"cmp_material_"+"b".repeat(64),note:"条目说明",citation};
 const record:ResearchValue={...value("修订后"),materials:[{reference:ref("a"),id:"base",note:"原问题"},external,
   {reference:ref("c"),id:"other",note:"另一个来源"}]};
 const doc=dto("doc_a","修订后",2),open=vi.fn(),history=vi.fn(), decode=()=>({...record,question:"修订前"});
 const props={doc,value:record,open,history,decode};
 const rendered=render(<OrbitResearch {...props}/>);
 const pane=screen.getByLabelText("固定原件与来源对照"), area=within(pane);
 bridge.call.mockImplementation((op:string,p:J)=>op==="document_get"&&p.document_id===doc.document_id?Promise.resolve(doc):original(op,p));
 expect(area.queryByText("A · V1 研究记录")).toBeNull();
 fireEvent.click(area.getByRole("button",{name:"读取并比较版本"}));
 expect(await area.findByText("A · V1 研究记录")).toBeVisible();
 expect(area.getByText("B · V2 研究记录")).toBeVisible();
 const identities=area.getByRole("region",{name:"对照版本记录"});
 const delta=within(area.getByRole("region",{name:"研究版本对照"})).getByRole("status");
 expect(delta.compareDocumentPosition(identities)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 const fingerprint=within(identities).getByLabelText("A 版完整内容指纹");
 expect(fingerprint).toHaveTextContent("a".repeat(64));
 expect(fingerprint.closest("details")).not.toHaveAttribute("open");
 expect(fingerprint.closest("details")?.querySelector("summary")).toHaveTextContent("查看完整内容指纹");
 expect(fingerprint.closest("details")?.querySelector("summary")).not.toHaveTextContent("a".repeat(10));
 expect(pane.querySelector("[data-research-lead]")?.textContent).toBe(sentence);
 expect(pane).not.toHaveTextContent(/Infobox|附注|后文|待核对/);
 expect(area.getByText("来源独立性待人工确认")).toBeVisible();
 expect(area.getAllByText("已展示")).toHaveLength(3);
 const trigger=area.getByRole("button",{name:"打开来源 1 原文"});
 expect(trigger).toHaveTextContent("维基修订 81");
 expect(area.getByRole("button",{name:"打开来源 2 原文"})).toBeVisible();
 fireEvent.click(trigger);
 expect(open).toHaveBeenCalledWith(expect.objectContaining({reference,citation}),trigger);
 expect(area.queryByRole("checkbox")).toBeNull();
 rendered.rerender(<OrbitResearch {...props} opened={reference}/>);
 const box=await area.findByRole("checkbox",{name:/已打开原文/});
 expect(box).not.toBeChecked();fireEvent.click(box);
 expect(area.getByText("人工已核对")).toBeVisible();fireEvent.click(box);
 expect(box).not.toBeChecked();
 for(const button of area.getAllByRole("button",{name:/查看 [AB] 版记录/}))fireEvent.click(button);
 expect(history.mock.calls).toEqual([[1,"a".repeat(64)],[2,doc.content_sha256]]);
 expect(record.materials[1].citation?.quote).toBe(quote);
 expect(requests).toHaveLength(0);
});

it("groups public snapshots with their raw transport and different revisions of the same entry only in the overview",async()=>{
 const data=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 const ref=(id:string)=>({kind:"source" as const,source_id:"source_"+id,sha256:id.repeat(64)});
 const source=(id:string,title:string,page:number)=>{
   const reference=ref(id);
   const quote=["AAOS 派生内容快照（不是上游原始字节；未作专业核验）","来源：encyclopedia / wikipedia","标题："+title,
     "地址：https://en.wikipedia.org/w/index.php?oldid="+page+id.charCodeAt(0),"定位说明：pageid="+page+";revid=18;section=0","","内容：","引文 "+title].join("\n");
   const citation={schema:"archeaxis.research-citation/v1" as const,anchor_id:"anchor_"+id,source_sha256:reference.sha256,quote,read_snapshot_sha256:reference.sha256,
     quote_sha256:"d".repeat(64),anchor_position_sha256:"e".repeat(64)};
   return {id:"cmp_material_"+id.repeat(64),note:"公开资料派生快照（未核验，未知识采用）\n"+title,reference,citation};
 };
 const first=source("b","第一篇",31),later=source("c","同一词条的其他修订",31),second=source("d","另一篇",32);
 const raw={id:"cmp_raw_"+"b".repeat(64),reference:ref("e"),note:"原始 API 响应字节已保全（未核验；不是文章全文）\n请求 1 / encyclopedia / 1\n对应派生快照：source_b / "+"b".repeat(64)};
 data.materials=[{id:"base",note:"原始问题",reference:ref("a")},first,raw,later,second];
 const { sourceCaption }=await import("../spaces/OrbitResearch");
 const src={...ref("b"),original_name:"public-research-id-opaque.txt"};
 expect(sourceCaption(first,src)).toBe("第一篇 · 维基修订 18");
 expect(sourceCaption(first,{...src,source_id:"different"})).toBe(src.original_name);
 expect(sourceCaption(first,{...src,sha256:"z".repeat(64)})).toBe(src.original_name);
 expect(sourceCaption({...first,citation:{...first.citation,source_sha256:"z".repeat(64)}},src)).toBe(src.original_name);
 expect(sourceCaption({...first,citation:{...first.citation,read_snapshot_sha256:"z".repeat(64)}},src)).toBe(src.original_name);
 expect(sourceCaption({...first,id:"manually_imported"},src)).toBe(src.original_name);
 render(<CanonicalResearchSpace/>);await openA();
 const overview=within(screen.getByLabelText("固定原件与来源对照"));
 expect(overview.getByLabelText("打开来源 1 原文")).toHaveTextContent("第一篇");
 expect(overview.getByLabelText("打开来源 2 原文")).toHaveTextContent("另一篇");
 expect(overview.getByText("引文 第一篇")).toBeVisible();
 selectPane("evidence");
 expect(screen.getByLabelText("材料与原文")).toHaveTextContent("原始 API 响应字节已保全");
 expect(screen.getByLabelText("材料与原文")).toHaveTextContent("同一词条的其他修订");
 expect(requests).toHaveLength(0);
});

it("allows a second view to verify a citation but keeps all material writes with the owner",async()=>{
 const sessions=new DocumentBusinessSessions("workspace","initial");sessions.acquire("doc_a","writer");
 const fixture=await replayFixture();
 bridge.call.mockImplementation((op:string,p:J)=>op==="anchor_resolve"?Promise.resolve(structuredClone(fixture.result)):original(op,p));
 render(<DocumentBusinessProvider sessions={sessions} viewId="reader"><CanonicalResearchSpace/></DocumentBusinessProvider>);
 await openA();selectPane("evidence");
 for(const name of ["添加材料或待整理说明","摘录材料 1原文","删除材料 1","保存研究草稿"])
   expect(screen.getByRole("button",{name})).toBeDisabled();
 expect(screen.getByLabelText("材料说明 1")).toBeDisabled();
 const replay=screen.getByRole("button",{name:"重新核验引文定位"});
 expect(replay).toBeEnabled();fireEvent.click(replay);
 await screen.findByText("引文定位仍有效；仅核对定位，不表示内容已证实。");
 expect(sessions.session("doc_a").owner).toBe("writer");
 expect(requests).toHaveLength(0);
});

it.each(["CURRENT","STALE"] as const)("explains citation location %s in Chinese while preserving the complete resolution",async status=>{
 const fixture=await replayFixture(status);
 bridge.call.mockImplementation((op:string,p:J)=>op==="anchor_resolve"?Promise.resolve(structuredClone(fixture.result)):original(op,p));
 const view=render(<><CanonicalResearchSpace/><DiagnosticConsole/></>);await openA();
 selectPane("evidence");fireEvent.click(screen.getByRole("button",{name:"重新核验引文定位"}));
 await screen.findByText(status==="CURRENT"?"引文定位仍有效；仅核对定位，不表示内容已证实。":"引文定位已过期；历史快照仍保留，可核对当前原件。");
 const quote=screen.getByRole("complementary",{name:"已保存版本的引文快照"});
 expect(quote.textContent).not.toContain(status);
 fireEvent.click(within(quote).getByRole("button",{name:"查看诊断：引文定位核验记录"}));
 expect(JSON.parse(view.container.querySelector(".diagnostic-console pre")!.textContent!)).toEqual({...fixture,observed_at:expect.any(String),outcome:"read"});
 expect(requests).toHaveLength(0);
});

it("does not let an old citation replay overwrite a newer research save outcome",async()=>{
 const fixture=await replayFixture();let finish!:(value:unknown)=>void;
 bridge.call.mockImplementation((op:string,p:J)=>op==="anchor_resolve"?new Promise(resolve=>{finish=resolve;}):original(op,p));
 render(<CanonicalResearchSpace/>);await openA();selectPane("evidence");fireEvent.click(screen.getByRole("button",{name:"重新核验引文定位"}));
 editQuestion("核验期间的新研究输入");await save();await act(async()=>{finish(fixture.result);});
 expect(screen.getByRole("status",{name:"研究操作状态"})).toHaveTextContent("研究草稿已保存并读回；未变为核验或采用状态。");
 expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("核验期间的新研究输入");
 selectPane("evidence");expect(screen.queryByRole("button",{name:"查看诊断：引文定位核验记录"})).not.toBeInTheDocument();
 expect(requests).toHaveLength(1);
});

it.each(["CURRENT","STALE"] as const)("retire a previous material's late citation response even without opening a file (%s)",async status=>{
 const fixture=await replayFixture(status),research=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 research.materials.push({id:"m_two",note:"材料乙",reference:{kind:"document",document_id:"doc_b",version:1}});
 const saved=structuredClone(research);let finish!:(value:unknown)=>void;
 bridge.call.mockImplementation((op:string,p:J)=>op==="anchor_resolve"?new Promise(resolve=>{finish=resolve;}):original(op,p));
 render(<CanonicalResearchSpace/>);await openA();selectPane("evidence");
 const sidebar=screen.getByRole("complementary",{name:"相关资料"});
 expect(within(sidebar).getByRole("heading",{name:"固定原件"})).toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:"重新核验引文定位"}));
 expect(screen.getByRole("status",{name:"研究操作状态"})).toHaveTextContent("正在核验所选引文的位置");
 fireEvent.click(screen.getByRole("button",{name:"材料 2 · 选择对照"}));
 expect(within(sidebar).getByRole("heading",{name:"固定文档"})).toBeVisible();
 expect(screen.getByRole("button",{name:"材料 2 · 当前选中"})).toHaveAttribute("aria-pressed","true");
 await act(async()=>finish(fixture.result));
 expect(screen.getByRole("status",{name:"研究操作状态"})).toHaveTextContent("已选择新的材料，请按需重新核验引文。");
 expect(screen.queryByRole("alert",{name:"研究操作状态"})).toBeNull();
 expect(screen.queryByRole("button",{name:"查看诊断：引文定位核验记录"})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"材料 1 · 选择对照"}));
 expect(within(sidebar).getByRole("heading",{name:"固定原件"})).toBeVisible();
 const quote=screen.getByRole("complementary",{name:"已保存版本的引文快照"});
 expect(quote).toHaveTextContent(fixture.citation.quote);
 expect(quote).toHaveTextContent("当前定位有效性需重新核验");
 expect(within(quote).getByRole("button",{name:"重新核验引文定位"})).toBeEnabled();
 expect(within(quote).queryByRole("button",{name:"查看诊断：引文定位核验记录"})).not.toBeInTheDocument();
 expect(bridge.call.mock.calls.some(args=>args[0]==="source_original")).toBe(false);
 expect(research).toEqual(saved);expect(requests).toHaveLength(0);
});

it("keeps identically titled local knowledge results distinct without exposing their raw identifiers",async()=>{
 const items=[{knowledge_id:"knowledge_private_1",head:"同名材料",status:"candidate",active:false},{knowledge_id:"knowledge_private_2",head:"同名材料",status:"candidate",active:false}];
 bridge.call.mockImplementation((op:string,p:J)=>op==="search"?Promise.resolve({items,transforms:[],count:2,transform_count:0}):original(op,p));
 const view=render(<><CanonicalResearchSpace/><DiagnosticConsole/></>);await openA();selectPane("evidence");fireEvent.click(screen.getByRole("button",{name:"添加材料或待整理说明"}));
 const dialog=await screen.findByRole("dialog",{name:"选择研究引用"});fireEvent.click(within(dialog).getByRole("button",{name:"检索本地知识"}));
 const second=await within(dialog).findByRole("button",{name:"选择本地知识结果 2 · 同名材料"});
 expect(dialog.textContent).not.toMatch(/knowledge_private_[12]/);
 fireEvent.click(within(dialog).getByRole("button",{name:"查看诊断：本地知识结果 2"}));
 expect(JSON.parse(view.container.querySelector(".diagnostic-console pre")!.textContent!)).toEqual(items[1]);
 fireEvent.click(second);fireEvent.click(within(dialog).getByRole("button",{name:"添加所选引用"}));await save();
 expect(requests[0].body.editor_json.attrs.archeaxis_research.materials[0].reference).toEqual({kind:"knowledge",knowledge_id:"knowledge_private_2"});
});

it.each(["empty","failed"])("distinguishes a confirmed empty local search from %s",async mode=>{
 bridge.call.mockImplementation((op:string,p:J)=>op==="search"?(mode==="failed"?Promise.reject(new Error("unavailable")):Promise.resolve({items:[],transforms:[],count:0,transform_count:0})):original(op,p));
 render(<CanonicalResearchSpace/>);await openA();selectPane("evidence");fireEvent.click(screen.getByRole("button",{name:"添加材料或待整理说明"}));
 const dialog=await screen.findByRole("dialog",{name:"选择研究引用"});
 expect(within(dialog).queryByText("尚未检索本地知识。")).not.toBeInTheDocument();
 expect(within(dialog).getByRole("button",{name:"添加所选引用"})).toBeDisabled();
 fireEvent.click(within(dialog).getByRole("button",{name:"检索本地知识"}));
 await within(dialog).findByText(mode==="failed"?"本地检索失败，是否存在结果仍未知；可重新检索。":"本地检索完成：0 项结果。");
 if(mode==="failed")expect(within(dialog).queryByText("本地检索完成：0 项结果。")).not.toBeInTheDocument();
 expect(requests).toHaveLength(0);
});

it("does not present a delayed local search as results for a newly edited query",async()=>{
 const item={knowledge_id:"knowledge_old_query",head:"旧问题的材料",status:"candidate",active:false};let finish!:(value:unknown)=>void;
 bridge.call.mockImplementation((op:string,p:J)=>op==="search"?new Promise(resolve=>{finish=resolve;}):original(op,p));
 render(<CanonicalResearchSpace/>);await openA();selectPane("evidence");fireEvent.click(screen.getByRole("button",{name:"添加材料或待整理说明"}));
 const dialog=await screen.findByRole("dialog",{name:"选择研究引用"}),input=within(dialog).getByLabelText("研究本地知识检索");
 fireEvent.change(input,{target:{value:"旧问题"}});fireEvent.click(within(dialog).getByRole("button",{name:"检索本地知识"}));fireEvent.change(input,{target:{value:"新问题"}});
 await act(async()=>{finish({items:[item],transforms:[],count:1,transform_count:0});});
 expect(within(dialog).getByText("以下是上次关键词“旧问题”的结果；输入已变化，请重新检索。")).toBeInTheDocument();
 expect(within(dialog).getByRole("button",{name:"选择本地知识结果 1 · 旧问题的材料"})).toBeDisabled();
 expect(within(dialog).getByRole("button",{name:"添加所选引用"})).toBeDisabled();expect(requests).toHaveLength(0);
});

it("retains a missing locator response without reporting a valid citation location",async()=>{
 const fixture=await replayFixture(),missing={...fixture.result,status:"MISSING",reason:"ANCHOR_NOT_FOUND",position:null,source_revision:null};
 bridge.call.mockImplementation((op:string,p:J)=>op==="anchor_resolve"?Promise.resolve(missing):original(op,p));
 const view=render(<><CanonicalResearchSpace/><DiagnosticConsole/></>);await openA();selectPane("evidence");fireEvent.click(screen.getByRole("button",{name:"重新核验引文定位"}));
 await screen.findByText("引文当前定位未确认；历史快照仍保留。");expect(screen.queryByText("引文定位仍有效；仅核对定位，不表示内容已证实。")).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"查看诊断：引文定位核验记录"}));
 expect(JSON.parse(view.container.querySelector(".diagnostic-console pre")!.textContent!)).toEqual({reference:fixture.reference,citation:fixture.citation,result:missing,observed_at:expect.any(String),outcome:"failed"});
 expect(requests).toHaveLength(0);
});

it.each(["cancel","escape","add"])("returns the reference picker to its actual keyboard opener after %s",async action=>{
 render(<CanonicalResearchSpace/>);await openA();const user=userEvent.setup();
 selectPane("evidence");const opener=screen.getByRole("button",{name:"添加材料或待整理说明"});opener.focus();await user.keyboard("{Enter}");
 const dialog=await screen.findByRole("dialog",{name:"选择研究引用"});
 if(action==="escape")await user.keyboard("{Escape}");
 else if(action==="cancel")await user.click(within(dialog).getByRole("button",{name:"取消引用选择"}));
 else{await within(dialog).findByRole("option",{name:/真实来源/});await user.selectOptions(within(dialog).getByLabelText("引用原件"),"source_actual");await user.click(within(dialog).getByRole("button",{name:"添加所选引用"}));}
 await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
 expect(opener).toHaveFocus();expect(requests).toHaveLength(0);
 selectPane("overview");expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("A");
});
it.each(["cancel","escape","switch"])("restores keyboard focus and preserves dirty research through switch dialog %s",async action=>{
 render(<CanonicalResearchSpace/>);await openA();editQuestion("未保存研究");const user=userEvent.setup();
 const summary=screen.getByText("研究文档与版本",{selector:"summary"});
 await user.click(summary);
 expect(summary.closest("details")?.open).toBe(true);
 const opener=screen.getByRole("button",{name:"doc_b · 版本 1"});opener.focus();await user.keyboard("{Enter}");
 const dialog=await screen.findByRole("dialog",{name:"保留研究草稿并切换"});
 if(action==="escape")await user.keyboard("{Escape}");
 else await user.click(within(dialog).getByRole("button",{name:action==="cancel"?"取消切换":"保留草稿并切换"}));
 await waitFor(()=>expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
 await waitFor(()=>expect(action==="switch"?summary:opener).toHaveFocus());
 expect(summary.closest("details")?.open).toBe(action!=="switch");
 expect(requests).toHaveLength(0);
 await waitFor(()=>expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue(action==="switch"?"B":"未保存研究"));
});

it.each([[false,"text/plain"],[true,"text/plain"],[false,"application/x-subrip"],[true,"application/x-subrip"]] as const)(
 "captures exact original quote into version metadata; mismatched anchor=%s retains notes (%s)",async (mismatch,mediaType)=>{
 const raw=new TextEncoder().encode("甲😀\r\n乙");
 const hash=async(bytes:Uint8Array)=>Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",bytes.slice().buffer))).map(v=>v.toString(16).padStart(2,"0")).join("");
 const revision=await hash(raw),quote="甲😀\r\n";let position="";
 const r=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 r.materials=[{id:"material_quote",note:"作者材料说明",reference:{kind:"source",source_id:"source_actual",sha256:revision}}];
 bridge.call.mockImplementation(async(op:string,p:J)=>{
  if(op==="source_original")return {source_id:"source_actual",sha256:revision,name:mediaType==="text/plain"?"quote.txt":"quote.srt",media_type:mediaType,content_base64:btoa(String.fromCharCode(...raw))};
  if(op==="anchor_create"){position=JSON.stringify({...JSON.parse(p.body.position),checksum:p.body.checksum,location_status:"located"});return {anchor_id:"anchor_quote",source_id:mismatch?"other":"source_actual",source_revision:revision,position,location_status:"located"};}
  if(op==="anchor_resolve")return {anchor_id:"anchor_quote",source_id:"source_actual",source_revision:revision,current_source_revision:revision,status:"CURRENT",position,scope:"locator_provenance_only"};
  return original(op,p);
 });
 render(<CanonicalResearchSpace onOpenReference={vi.fn()}/>);await openA();
 selectPane("evidence");fireEvent.click(screen.getByRole("button",{name:"摘录材料 1原文"}));
 const area=await screen.findByRole("textbox",{name:"选择原件引用文字"}) as HTMLTextAreaElement;
 area.focus();area.setSelectionRange(0,4);fireEvent.keyUp(area,{key:"Shift"});
 fireEvent.click(screen.getByRole("button",{name:"引用所选原文"}));
 if(mismatch){await screen.findByText("原件范围引用未确认，请保留原件后重试。");}
 else{await screen.findByText("原件引文快照已放入草稿；保存后随研究版本保留，不代表内容已证实。");}
 await save();const stored=requests[0].body.editor_json.attrs.archeaxis_research.materials[0];
 expect(stored.note).toBe("作者材料说明");
 if(mismatch)expect(stored.citation).toBeUndefined();
 else{expect(stored.citation).toEqual({schema:"archeaxis.research-citation/v1",anchor_id:"anchor_quote",source_sha256:revision,anchor_position_sha256:await hash(new TextEncoder().encode(position)),quote,quote_sha256:await hash(new TextEncoder().encode(quote)),read_snapshot_sha256:revision});expect(screen.getByRole("complementary",{name:"已保存版本的引文快照"})).toHaveTextContent("甲😀");}
 expect(bridge.call.mock.calls.map(c=>c[0])).not.toContain("knowledge_review");
});

it("saves a verified PDF line quote and reopens the page named by its anchor",async()=>{
 const encode=(value:string)=>new TextEncoder().encode(value);
 const hash=async(value:string)=>Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",encode(value)))).map(n=>n.toString(16).padStart(2,"0")).join("");
 const pdf="%PDF-1.7",revision=await hash(pdf),quote="原文😀";
 const research=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 const sourceId="pinned_pdf",jobId="extract_pdf";
 research.materials=[{id:"pdf",note:"PDF 说明",reference:{kind:"source",source_id:sourceId,sha256:revision}}];
 const outputs={text:quote+"\n",document_structure:JSON.stringify([{kind:"line",path:["page-3","line-4"],char_start:0,char_end:3}]),loss_report:"{}"};
 let position="";
 bridge.call.mockImplementation(async(op:string,p:J)=>{
   if(op==="source_original")return {source_id:sourceId,sha256:revision,name:"article.pdf",media_type:"application/pdf",content_base64:btoa(pdf)};
   if(op==="source_jobs")return {source_id:sourceId,jobs:[{job_id:jobId,kind:"pdf",state:"succeeded",input_ref:sourceId}]};
   if(op==="jobs_get")return {job_id:jobId,input_ref:sourceId,state:"succeeded",attempt:1};
   if(op==="job_output"){
     const content=outputs[p.kind as keyof typeof outputs];
     return {content,metadata:{kind:p.kind,sha256:await hash(content),byte_length:encode(content).length}};
   }
   if(op==="anchor_create"){
     position=JSON.stringify({...JSON.parse(p.body.position),checksum:p.body.checksum,location_status:"located"});
     return {anchor_id:"anchor_pdf",source_id:sourceId,source_revision:revision,position,location_status:"located"};
   }
   if(op==="anchor_resolve")return {anchor_id:"anchor_pdf",source_id:sourceId,source_revision:revision,current_source_revision:revision,status:"CURRENT",position,scope:"locator_provenance_only"};
   return original(op,p);
 });
 render(<CanonicalResearchSpace/>);await openA();selectPane("evidence");
 fireEvent.click(screen.getByRole("button",{name:"摘录材料 1原文"}));
 fireEvent.click(await screen.findByRole("button",{name:"引用所选结构位置"}));
 await screen.findByText("原件引文快照已放入草稿；保存后随研究版本保留，不代表内容已证实。");
 await save();
 const saved=requests[0].body.editor_json.attrs.archeaxis_research.materials[0].citation;
 expect(saved).toMatchObject({anchor_id:"anchor_pdf",quote,quote_sha256:await hash(quote),anchor_position_sha256:await hash(position)});
 expect(JSON.parse(position)).toMatchObject({type:"pdf_line",path:["page-3","line-4"]});
 fireEvent.click(screen.getByRole("button",{name:"重新核验引文定位"}));
 fireEvent.click(await screen.findByRole("button",{name:"打开 PDF 第 3 页"}));
 await waitFor(()=>expect(screen.getByLabelText("PDF 阅读页")).toHaveTextContent("3"));
 fireEvent.click(screen.getByLabelText("关闭原件预览"));
 selectPane("overview");fireEvent.click(screen.getByRole("button",{name:/固定原件 .*打开原文/}));
 await waitFor(()=>expect(screen.getByLabelText("PDF 阅读页")).toHaveTextContent("3"));
 expect(screen.queryByRole("checkbox",{name:/已打开原文/})).toBeNull();
});

it("lists a PDF citation as opened only after the fixed page was drawn, without automatic human review",async()=>{
 const {citation,reference,result}=await replayFixture();
 const encode=(s:string)=>new TextEncoder().encode(s);
 const hash=async(s:string)=>Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",encode(s)))).map(n=>n.toString(16).padStart(2,"0")).join("");
 const pdf="%PDF research fixture";
 reference.sha256=citation.read_snapshot_sha256=citation.source_sha256=result.source_revision=result.current_source_revision=await hash(pdf);
 result.position=JSON.stringify({type:"pdf_line",path:["page-3","line-2"],checksum:citation.quote_sha256});
 citation.anchor_position_sha256=await hash(result.position);
 bridge.call.mockImplementation(async(op:string,p:J)=>op==="anchor_resolve"?result:op==="source_original"?
   {source_id:reference.source_id,name:"article.pdf",media_type:"application/pdf",sha256:reference.sha256,content_base64:btoa(pdf)}:original(op,p));
 render(<CanonicalResearchSpace/>);await openA();
 fireEvent.click(screen.getByRole("button",{name:/固定原件 .*打开原文/}));
 await screen.findByText("当前未显示固定引文第 3 页。");
 fireEvent.click(screen.getByRole("button",{name:"模拟错页回执"}));
 expect(screen.queryByRole("checkbox",{name:/已打开原文/})).toBeNull();
 expect(screen.queryByText("人工已核对")).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"模拟绘制当前页"}));
 await screen.findByText("已显示固定引文第 3 页；页面显示不等于人工核对文字。");
 expect(await screen.findByRole("checkbox",{name:/已打开原文/})).not.toBeChecked();
 fireEvent.click(screen.getByRole("button",{name:"模拟翻页"}));
 fireEvent.click(screen.getByRole("button",{name:"模拟绘制当前页"}));
 expect(screen.getByText("当前未显示固定引文第 3 页。")).toBeVisible();
 expect(screen.queryByText("已显示固定引文第 3 页；页面显示不等于人工核对文字。")).toBeNull();
 expect(screen.queryByText("人工已核对")).toBeNull();
 expect(requests).toHaveLength(0);
});
it("reopens the pinned ODS cell across equal values and refuses a changed projection",async()=>{
 const encode=(value:string)=>new TextEncoder().encode(value);
 const hash=async(value:string)=>Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",encode(value)))).map(n=>n.toString(16).padStart(2,"0")).join("");
 const ods="mock spreadsheet",revision=await hash(ods),quote="原文😀";
 const research=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 const sourceId="pinned_ods",jobId="extract_ods";
 research.materials=[{id:"ods",note:"ODS 说明",reference:{kind:"source",source_id:sourceId,sha256:revision}}];
 const locations=["东区","西区"].map(sheet=>({kind:"odf_table_cell",sheet,row:1,column:1,path:sheet+"/r1c1",value:quote}));
 const receipt=()=>JSON.stringify({params:{format:{format:"ods",locations}}});
 const outputs={text:quote+"\n"+quote,document_structure:"[]",loss_report:receipt()};
 let position="";
 bridge.call.mockImplementation(async(op:string,p:J)=>{
   if(op==="source_original")return {source_id:sourceId,sha256:revision,name:"article.ods",media_type:"application/vnd.oasis.opendocument.spreadsheet",content_base64:btoa(ods)};
   if(op==="source_jobs")return {source_id:sourceId,jobs:[{job_id:jobId,kind:"text",state:"succeeded",input_ref:sourceId}]};
   if(op==="jobs_get")return {job_id:jobId,input_ref:sourceId,state:"succeeded",attempt:1};
   if(op==="job_output"){
     const content=outputs[p.kind as keyof typeof outputs];
     return {content,metadata:{kind:p.kind,sha256:await hash(content),byte_length:encode(content).length}};
   }
   if(op==="anchor_create"){
     position=JSON.stringify({...JSON.parse(p.body.position),checksum:p.body.checksum,location_status:"located"});
     return {anchor_id:"anchor_ods",source_id:sourceId,source_revision:revision,position,location_status:"located"};
   }
   if(op==="anchor_resolve")return {anchor_id:"anchor_ods",source_id:sourceId,source_revision:revision,current_source_revision:revision,status:"CURRENT",position,scope:"locator_provenance_only"};
   return original(op,p);
 });
 render(<CanonicalResearchSpace/>);await openA();selectPane("evidence");
 fireEvent.click(screen.getByRole("button",{name:"摘录材料 1原文"}));
 const cite=await screen.findByRole("button",{name:"引用所选结构位置"});
 expect(cite).toBeDisabled();
 fireEvent.change(screen.getByLabelText("引用位置序号"),{target:{value:"2"}});
 fireEvent.click(screen.getByRole("button",{name:"预览所选引用"}));
 expect(await screen.findByLabelText("所选引用预览")).toHaveTextContent("西区/r1c1");
 fireEvent.click(cite);
 await screen.findByText("原件引文快照已放入草稿；保存后随研究版本保留，不代表内容已证实。");
 await save();
 const saved=requests[0].body.editor_json.attrs.archeaxis_research.materials[0].citation;
 expect(saved).toMatchObject({anchor_id:"anchor_ods",quote,quote_sha256:await hash(quote),anchor_position_sha256:await hash(position)});
 expect(JSON.parse(position)).toMatchObject({type:"format_location",kind:"odf_table_cell",path:"西区/r1c1",job_id:jobId,attempt:1});
 fireEvent.click(screen.getByRole("button",{name:"重新核验引文定位"}));
 const reopen=await screen.findByRole("button",{name:"打开原件单元格 西区 · A1"});
 fireEvent.click(reopen);
 const cell=await screen.findByLabelText("原件单元格");
 expect(within(cell).getByRole("heading",{name:"西区 · A1"})).toBeVisible();
 expect(cell).toHaveTextContent("西区/r1c1");
 expect(cell).toHaveTextContent(quote);
 fireEvent.click(screen.getByLabelText("关闭原件预览"));
 selectPane("overview");fireEvent.click(screen.getByRole("button",{name:/固定原件 .*打开原文/}));
 expect(await screen.findByLabelText("原件单元格")).toHaveTextContent("西区/r1c1");
 selectPane("evidence");
 locations[1].value="篡改";
 outputs.loss_report=receipt();
 fireEvent.click(await screen.findByRole("button",{name:"打开原件单元格 西区 · A1"}));
 await screen.findByText("原件读取或内容指纹核对失败，未显示未经核对的内容。");
 expect(screen.queryByLabelText("原件单元格")).toBeNull();
});

function selectPane(pane:"overview"|"evidence"|"notes"|"methods"|"experiments"|"conclusions"|"conversation"|"log"|"export"){
 const names={overview:/^证据对照$/,evidence:/^文献与批注/,notes:/^假设与论证$/,methods:/^方法与数据分析$/,experiments:/^实验与仿真$/,conclusions:/^记录判断/,conversation:/^研究对话$/,log:/^修订与成果$/,export:/^导出$/};
 const branches={overview:null,experiments:null,evidence:"文献与证据",conversation:"文献与证据",notes:"研究方案与方法",methods:"研究方案与方法",conclusions:"结论与成果",log:"结论与成果",export:"结论与成果"};
 const rail=within(screen.getByRole("navigation",{name:"研究内容导航"}));
 const branch=branches[pane];
 if(!rail.queryByRole("button",{name:names[pane]})){
   const back=rail.queryByRole("button",{name:/^返回上一级，/});
   if(back)fireEvent.click(back);
   if(branch)fireEvent.click(rail.getByRole("button",{name:branch}));
 }
 const button=rail.getByRole("button",{name:names[pane]});
 if(branch)expect(button.closest(".aaos-rail-subdrawer")).toBeVisible();
 if(button.getAttribute("aria-pressed")!=="true")fireEvent.click(button);
 expect(button).toHaveAttribute("aria-pressed","true");
}
function openResearchTools(){
 const summary=screen.getByText("研究文档与版本",{selector:"summary"});
 if(!summary.parentElement!.hasAttribute("open"))fireEvent.click(summary);
 expect(summary.parentElement).toHaveAttribute("open");
}

async function openA(){openResearchTools();fireEvent.click(await screen.findByRole("button",{name:"doc_a · 版本 1"}));await waitFor(()=>expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("A"));}
function editQuestion(text:string){selectPane("overview");fireEvent.change(screen.getByRole("textbox",{name:"研究问题"}),{target:{value:text}});}
async function save(){fireEvent.click(screen.getByRole("button",{name:"保存研究草稿"}));await screen.findByText("研究草稿已保存并读回；未变为核验或采用状态。");}
it("stores incomplete counterevidence and unresolved research without question, materials, course or adoption prerequisite",async()=>{
 render(<CanonicalResearchSpace/>);selectPane("notes");fireEvent.click(screen.getByRole("button",{name:"添加反证"}));fireEvent.change(screen.getByLabelText("反证 1"),{target:{value:"反例\n尚未查证"}});fireEvent.click(screen.getByRole("button",{name:"添加未决"}));fireEvent.change(screen.getByLabelText("未决 1"),{target:{value:"实验未做"}});await save();const stored=requests[0].body.editor_json.attrs.archeaxis_research;expect(stored.question).toBe("");expect(stored.materials).toEqual([]);expect(stored.counterevidence[0]).toMatchObject({text:"反例\n尚未查证",references:[]});expect(stored.unresolved[0].text).toBe("实验未做");expect(bridge.call.mock.calls.map(c=>c[0])).not.toContain("knowledge_review");selectPane("overview");
 const guide=screen.getByLabelText("研究步骤");fireEvent.click(within(guide).getByText("查看说明"));
 expect(within(guide).getByText("公开检索需手动填写关键词，暂不支持多步自动研究。")).toBeVisible();
});
it("retains Chinese composition and all envelope/body unknown data through research edits and save",async()=>{
 const view=render(<CanonicalResearchSpace/>);await openA();const area=screen.getByRole("textbox",{name:"研究问题"});fireEvent.compositionStart(area);editQuestion("中文输入\n第二行 ");fireEvent.keyDown(area,{key:"Enter",isComposing:true});fireEvent.compositionEnd(area);document.documentElement.dataset.aaosTheme="white";view.rerender(<CanonicalResearchSpace/>);expect(area).toHaveValue("中文输入\n第二行 ");await save();expect(requests[0].body.expected_version).toBe(1);expect(requests[0].body.editor_json.attrs.ownerUnknown).toEqual({raw:"未修改的外层载荷"});expect(requests[0].body.editor_json.content).toEqual((dto("doc_a","A").editor_json as J).content);
});
it("lost create acknowledgement retries exact frozen request while later content remains dirty",async()=>{
 let first=true;bridge.call.mockImplementation(async(op:string,p:J)=>{const result=await original(op,p);if(op==="document_create"&&first){first=false;throw new Error("lost ack");}return result;});render(<CanonicalResearchSpace/>);editQuestion("FIRST");fireEvent.click(screen.getByRole("button",{name:"保存研究草稿"}));await screen.findByRole("alert");editQuestion("LATER");fireEvent.click(screen.getByRole("button",{name:"重试本次保存"}));await screen.findByText("发送时的研究版本已读回；随后编辑仍未保存。");expect(requests).toHaveLength(2);expect(requests[0]).toEqual(requests[1]);expect(requests[0].body.create_request_id).toMatch(/^research_/);expect(docs.size).toBe(3);expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("LATER");await save();expect(requests[2].body.expected_version).toBe(1);expect(requests[2].body.editor_json.attrs.archeaxis_research.question).toBe("LATER");
});
it("late save receipt never replaces text edited after dispatch",async()=>{
 let resolve!:(value:unknown)=>void;bridge.call.mockImplementation(async(op:string,p:J)=>{const result=await original(op,p);if(op==="document_draft")await new Promise(r=>{resolve=r;});return result;});render(<CanonicalResearchSpace/>);await openA();editQuestion("SENT");fireEvent.click(screen.getByRole("button",{name:"保存研究草稿"}));await waitFor(()=>expect(requests).toHaveLength(1));editQuestion("LATER");await act(async()=>{resolve(null);});await screen.findByText("发送时的研究版本已读回；随后编辑仍未保存。");expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("LATER");
});
it("keeps dirty buffers through cancelled and confirmed object switching",async()=>{
 render(<CanonicalResearchSpace/>);await openA();editQuestion("UNSAVED A");fireEvent.click(screen.getByRole("button",{name:"doc_b · 版本 1"}));fireEvent.click(screen.getByRole("button",{name:"取消切换"}));expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("UNSAVED A");fireEvent.click(screen.getByRole("button",{name:"doc_b · 版本 1"}));fireEvent.click(screen.getByRole("button",{name:"保留草稿并切换"}));await waitFor(()=>expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("B"));fireEvent.click(screen.getByRole("button",{name:"doc_a · 版本 1"}));expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("UNSAVED A");
});
it("unknown research envelope remains complete readonly and cannot silently drop unknown fields in a rewrite",async()=>{
 const invalid=dto("doc_bad","original");(invalid.editor_json as J).attrs.archeaxis_research.future={source:"must survive"};docs.set("doc_bad",invalid);render(<CanonicalResearchSpace/>);openResearchTools();fireEvent.click(await screen.findByRole("button",{name:"doc_bad · 版本 1"}));await screen.findByText("不支持的研究属性保持完整原文，只读不转换。");expect(screen.queryByRole("button",{name:"保存研究草稿"})).toBeNull();expect(screen.getByRole("button",{name:"保存研究草稿",hidden:true})).toBeDisabled();expect(requests).toEqual([]);expect((docs.get("doc_bad")!.editor_json as J).attrs.archeaxis_research.future).toEqual({source:"must survive"});
});
it("pending material input guards save, history and switch; cancellation does not clear existing content dirty",async()=>{
 const listener=(event:Event)=>events.push((event as CustomEvent<{owner:string;dirty:boolean}>).detail.dirty);window.addEventListener("archeaxis-draft-dirty",listener);try{render(<CanonicalResearchSpace/>);await openA();editQuestion("CONTENT DIRTY");const saveButton=screen.getByRole("button",{name:"保存研究草稿"}),historyButton=screen.getByRole("button",{name:"读取研究历史"});selectPane("evidence");fireEvent.click(screen.getByRole("button",{name:"添加材料或待整理说明"}));const dialog=await screen.findByRole("dialog",{name:"选择研究引用"});fireEvent.change(within(dialog).getByLabelText("待整理材料说明"),{target:{value:"未选择出处"}});expect(events.at(-1)).toBe(true);fireEvent.click(saveButton);expect(requests).toHaveLength(0);fireEvent.click(historyButton);expect(bridge.call.mock.calls.map(c=>c[0])).not.toContain("document_version");fireEvent.click(within(dialog).getByRole("button",{name:"取消引用选择"}));expect(events.at(-1)).toBe(true);selectPane("overview");expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("CONTENT DIRTY");}finally{window.removeEventListener("archeaxis-draft-dirty",listener);}
});
it("an unbound material note can be preserved as unresolved draft without fabricating a reference",async()=>{
 render(<CanonicalResearchSpace/>);selectPane("evidence");fireEvent.click(screen.getByRole("button",{name:"添加材料或待整理说明"}));const dialog=await screen.findByRole("dialog",{name:"选择研究引用"});fireEvent.change(within(dialog).getByLabelText("待整理材料说明"),{target:{value:"材料只记了题目，出处待补"}});fireEvent.click(within(dialog).getByRole("button",{name:"无来源说明先保留为未决草稿"}));selectPane("notes");expect(screen.getByRole("textbox",{name:"未决 1"})).toHaveValue("材料只记了题目，出处待补");await save();expect(requests[0].body.editor_json.attrs.archeaxis_research.materials).toEqual([]);expect(requests[0].body.editor_json.attrs.archeaxis_research.unresolved[0].references).toEqual([]);
});
it("pins selected actual document version and block and opens it through exact callback",async()=>{
 const d=docs.get("doc_a")!;const r=(d.editor_json as J).attrs.archeaxis_research as ResearchValue;r.materials=[{id:"material_a",note:"绑定版本",reference:{kind:"document",document_id:"doc_b",version:1,block_id:"block_doc_b"}}];const open=vi.fn();render(<CanonicalResearchSpace onOpenDocument={open}/>);await openA();selectPane("evidence");fireEvent.click(screen.getByRole("button",{name:"打开固定版本"}));expect(open).toHaveBeenCalledWith("doc_b",1,"block_doc_b");expect(bridge.call.mock.calls.map(c=>c[0])).not.toContain("knowledge_review");
});
it("conclusion sources and basis remain separate in UI and frozen payload",async()=>{
 render(<CanonicalResearchSpace/>);selectPane("conclusions");fireEvent.click(screen.getByRole("button",{name:"添加结论"}));fireEvent.change(screen.getByLabelText("结论 1"),{target:{value:"仅为作者结论"}});fireEvent.click(screen.getByRole("button",{name:"为结论 1添加来源"}));let dialog=await screen.findByRole("dialog",{name:"选择研究引用"});await waitFor(()=>expect(within(dialog).getByRole("option",{name:/真实来源/})).toBeInTheDocument());fireEvent.change(within(dialog).getByLabelText("引用原件"),{target:{value:"source_actual"}});expect(within(dialog).queryByText(/^将绑定/)).not.toBeInTheDocument();expect(within(dialog).getByRole("button",{name:/所选研究引用身份/})).toBeInTheDocument();fireEvent.click(within(dialog).getByRole("button",{name:"添加所选引用"}));fireEvent.click(screen.getByRole("button",{name:"为结论 1添加依据"}));dialog=await screen.findByRole("dialog",{name:"选择研究引用"});fireEvent.change(within(dialog).getByLabelText("引用文档"),{target:{value:"doc_b"}});await within(dialog).findByText(/将绑定 doc_b · 版本 1/);fireEvent.click(within(dialog).getByRole("button",{name:"添加所选引用"}));await save();const c=requests[0].body.editor_json.attrs.archeaxis_research.conclusions[0];expect(c.sources).toEqual([{kind:"source",source_id:"source_actual",sha256:"b".repeat(64)}]);expect(c.basis).toEqual([{kind:"document",document_id:"doc_b",version:1,block_id:null}]);expect(screen.getByRole("region",{name:"结论 1来源"})).toBeInTheDocument();expect(screen.getByRole("region",{name:"结论 1依据"})).toBeInTheDocument();
});
it("409 and list failure remain explicit errors while preserving author content",async()=>{
 bridge.call.mockImplementation(async(op:string,p:J)=>{if(op==="document_draft")throw new Error("409");return original(op,p);});render(<CanonicalResearchSpace/>);await openA();editQuestion("未丢中文");fireEvent.click(screen.getByRole("button",{name:"保存研究草稿"}));await screen.findByRole("alert");expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("未丢中文");expect(screen.getByRole("button",{name:"重试本次保存"})).toBeInTheDocument();
});
it("strict research parser rejects unknown fields and bad refs but accepts empty incomplete sections",()=>{
 const v=value("");expect(parseResearch(v)).toBe(v);expect(parseResearch({...v,verified:true})).toBeNull();expect(parseResearch({...v,materials:[{id:"m",note:"note",reference:{kind:"source",source_id:"s",sha256:"bad"}}]})).toBeNull();expect(parseResearch({...v,hypotheses:[{id:"a",text:"candidate",references:[],score:100}]})).toBeNull();expect(parseResearch({...v,conclusions:[{id:"x",text:"draft",sources:[],basis:[]},{id:"x",text:"duplicate",sources:[],basis:[]}]})).toBeNull();
});

it("lost draft acknowledgement reconciles committed exact version without a second write or losing later edits",async()=>{
 let first=true;bridge.call.mockImplementation(async(op:string,p:J)=>{const result=await original(op,p);if(op==="document_draft"&&first){first=false;throw new Error("lost ack");}return result;});render(<CanonicalResearchSpace/>);await openA();editQuestion("SENT V2");fireEvent.click(screen.getByRole("button",{name:"保存研究草稿"}));await screen.findByRole("alert");editQuestion("LATER V3");fireEvent.click(screen.getByRole("button",{name:"核对最新保存版本"}));await screen.findByText("发送时的研究版本已读回；随后编辑仍未保存。");expect(requests).toHaveLength(1);expect(docs.get("doc_a")!.version).toBe(2);expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("LATER V3");await save();expect(requests[1].body.expected_version).toBe(2);
});
it("unified pinned reference callback receives source and immutable knowledge identities while preserving dirty research",async()=>{
 const r=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;r.materials=[{id:"m",note:"原件",reference:{kind:"source",source_id:"source_actual",sha256:"b".repeat(64)}}];r.hypotheses=[{id:"h",text:"待验证",references:[{kind:"knowledge",knowledge_id:"knowledge_version_1"}]}];const open=vi.fn();render(<CanonicalResearchSpace onOpenReference={open}/>);await openA();editQuestion("未保存草稿");selectPane("evidence");fireEvent.click(screen.getByRole("button",{name:"读取校验原件"}));selectPane("notes");fireEvent.click(screen.getByRole("button",{name:"打开不变知识版本"}));selectPane("overview");expect(open.mock.calls).toEqual([[{kind:"source",source_id:"source_actual",sha256:"b".repeat(64)}],[{kind:"knowledge",knowledge_id:"knowledge_version_1"}]]);expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("未保存草稿");expect(requests).toHaveLength(0);
});

async function openCitationPicker(){
 render(<CanonicalResearchSpace/>);await openA();selectPane("evidence");
 fireEvent.click(screen.getByRole("button",{name:"添加材料或待整理说明"}));
 const picker=within(await screen.findByRole("dialog",{name:"选择研究引用"}));
 await picker.findByRole("option",{name:"doc_b · 版本 1"});
 await waitFor(()=>expect(picker.getByLabelText("引用文档")).toBeEnabled());
 return picker;
}
it("pins the citation version displayed in the picker even when a newer document now exists",async()=>{
 const picker=await openCitationPicker();
 docs.set("doc_b",dto("doc_b","newer",2));
 fireEvent.change(picker.getByLabelText("引用文档"),{target:{value:"doc_b"}});
 await picker.findByText(/将绑定 doc_b · 版本 1/);
 expect(bridge.call).toHaveBeenCalledWith("document_version",{document_id:"doc_b",version:1});
 expect(bridge.call).not.toHaveBeenCalledWith("document_get",{document_id:"doc_b"});
 fireEvent.click(picker.getByRole("button",{name:"添加所选引用"}));await save();
 expect(requests[0].body.editor_json.attrs.archeaxis_research.materials[0].reference).toEqual({kind:"document",document_id:"doc_b",version:1,block_id:null});
});
it.each(["id","version","digest"])("blocks an unverified citation when the returned %s differs",async mismatch=>{
 const picker=await openCitationPicker();
 bridge.call.mockImplementation(async(op:string,p:J)=>op==="document_version"?{
   ...dto("doc_b","B"),...(mismatch==="id"?{document_id:"doc_a"}:mismatch==="version"?{version:2}:{content_sha256:"c".repeat(64)})
 }:original(op,p));
 fireEvent.change(picker.getByLabelText("引用文档"),{target:{value:"doc_b"}});
 expect(await picker.findByRole("alert")).toHaveTextContent("所选文档版本或内容指纹无法核对");
 expect(picker.getByRole("button",{name:"添加所选引用"})).toBeDisabled();
 expect(picker.queryByLabelText("引用块")).toBeNull();
 expect(requests).toHaveLength(0);
});
it.each(["version","digest"])("keeps a changed %s out of the research editor until the list is explicitly refreshed",async mismatch=>{
 render(<CanonicalResearchSpace/>);await openA();openResearchTools();
 const version=mismatch==="version"?2:1;
 const changed={...dto("doc_b","B revised",version),content_sha256:(mismatch==="version"?"a":"b").repeat(64)};
 docs.set("doc_b",changed);
 fireEvent.click(screen.getByRole("button",{name:"doc_b · 版本 1"}));
 expect(await screen.findByRole("alert",{name:"研究操作状态"})).toHaveTextContent("研究读取失败。所选文档的版本或内容已变化。未切换文档，请刷新列表后重新选择。");
 expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("A");
 fireEvent.click(screen.getByRole("button",{name:"刷新文档列表"}));
 await screen.findByText("文档列表已更新。");
 fireEvent.click(screen.getByRole("button",{name:"doc_b · 版本 "+version}));
 await waitFor(()=>expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("B revised"));
 // The old cached doc_a must not supersede the refreshed row.
 docs.set("doc_a",dto("doc_a","A revised",2));openResearchTools();
 fireEvent.click(screen.getByRole("button",{name:"刷新文档列表"}));
 fireEvent.click(await screen.findByRole("button",{name:"doc_a · 版本 2"}));
 await waitFor(()=>expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("A revised"));
 expect(requests).toHaveLength(0);
});

it("parallel local search cannot release document reference pending or add an earlier source selection",async()=>{
 let completeSearch!:(v:unknown)=>void,completeDocument!:(v:unknown)=>void;bridge.call.mockImplementation((op:string,p:J)=>op==="search"?new Promise(resolve=>{completeSearch=resolve;}):op==="document_version"&&p.document_id==="doc_b"&&p.version===1?new Promise(resolve=>{completeDocument=resolve;}):original(op,p));render(<CanonicalResearchSpace/>);await openA();selectPane("evidence");fireEvent.click(screen.getByRole("button",{name:"添加材料或待整理说明"}));const dialog=await screen.findByRole("dialog",{name:"选择研究引用"});await within(dialog).findByRole("option",{name:/真实来源/});fireEvent.change(within(dialog).getByLabelText("引用原件"),{target:{value:"source_actual"}});fireEvent.click(within(dialog).getByRole("button",{name:"检索本地知识"}));fireEvent.change(within(dialog).getByLabelText("引用文档"),{target:{value:"doc_b"}});await act(async()=>{completeSearch({items:[],transforms:[],count:0,transform_count:0});});expect(within(dialog).getByRole("button",{name:"添加所选引用"})).toBeDisabled();expect(within(dialog).queryByText(/将绑定 source_actual/)).not.toBeInTheDocument();await act(async()=>{completeDocument(dto("doc_b","B"));});await within(dialog).findByText(/将绑定 doc_b · 版本 1/);fireEvent.click(within(dialog).getByRole("button",{name:"添加所选引用"}));await save();expect(requests[0].body.editor_json.attrs.archeaxis_research.materials[0].reference).toEqual({kind:"document",document_id:"doc_b",version:1,block_id:null});
});
it("clears a prior preview only on a real historical switch, rejects a late old read, and can freshly reopen the pinned Beta/C14",async()=>{
 const enc=(text:string)=>new TextEncoder().encode(text);
 const hash=async(text:string)=>Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",enc(text)))).map(n=>n.toString(16).padStart(2,"0")).join("");
 const bytes="synthetic ODS bytes",quote="石英",sha=await hash(bytes),checksum=await hash(quote);
 const current=dto("doc_a","当前 V2",2),history=dto("doc_a","历史 V1");docs.set("doc_a",current);
 const reference={kind:"source" as const,source_id:"fixed_ods",sha256:sha};
 const position=JSON.stringify({type:"format_location",kind:"odf_table_cell",path:"Beta/r14c3",job_id:"old_job",attempt:2,checksum,location_status:"located"});
 const citation={schema:"archeaxis.research-citation/v1",anchor_id:"old_anchor",source_sha256:sha,read_snapshot_sha256:sha,
   quote,quote_sha256:checksum,anchor_position_sha256:await hash(position)};
 const material={id:"old_material",note:"合成旧表",reference,citation};
 for(const row of [current,history])((row.editor_json as J).attrs.archeaxis_research as ResearchValue).materials=[material as ResearchValue["materials"][number]];
 const originalFile={source_id:reference.source_id,name:"同名.ods",media_type:"application/vnd.oasis.opendocument.spreadsheet",sha256:sha,content_base64:btoa(bytes)};
 let hold=false, failHistory=false, release:((data:unknown)=>void)|undefined;
 const content=JSON.stringify({params:{format:{format:"ods",locations:["Alpha","Beta"].map(sheet=>({kind:"odf_table_cell",sheet,row:14,column:3,path:sheet+"/r14c3",value:quote}))}}});
 bridge.call.mockImplementation(async(op:string,p:J)=>{
   if(op==="document_version"){if(failHistory)throw new Error("offline");return history;}
   if(op==="source_original"){
     expect(p.source_id).toBe(reference.source_id);
     if(hold)return new Promise(resolve=>{release=resolve;});
     return originalFile;
   }
   if(op==="anchor_resolve")return {source_id:reference.source_id,anchor_id:citation.anchor_id,source_revision:sha,current_source_revision:sha,status:"CURRENT",scope:"locator_provenance_only",position};
   if(op==="jobs_get")return {job_id:"old_job",input_ref:reference.source_id,state:"succeeded",attempt:2};
   if(op==="job_output")return {content,metadata:{kind:"loss_report",sha256:await hash(content),byte_length:enc(content).length}};
   return original(op,p);
 });
 render(<CanonicalResearchSpace/>);
 openResearchTools();fireEvent.click(await screen.findByRole("button",{name:"doc_a · 版本 2"}));
 await waitFor(()=>expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("当前 V2"));
 selectPane("evidence");fireEvent.click(screen.getByRole("button",{name:"读取校验原件"}));
 const preview=()=>screen.queryByRole("region",{name:"已读取并核对指纹的原件"});
 await screen.findByRole("region",{name:"已读取并核对指纹的原件"});
 failHistory=true;
 fireEvent.click(screen.getByRole("button",{name:"读取研究历史"}));
 await screen.findByText("历史读取失败；当前草稿保留。");expect(preview()).toBeVisible();
 failHistory=false;
 fireEvent.click(screen.getByRole("button",{name:"读取研究历史"}));
 const old=await screen.findByRole("complementary",{name:"只读文档"});
 expect(preview()).not.toBeInTheDocument();
 const reload=()=>fireEvent.click(within(old).getByRole("button",{name:"重新核验引文定位"}));
 const openCell=()=>within(old).findByRole("button",{name:"打开原件单元格 Beta · C14"});
 reload();hold=true;fireEvent.click(await openCell());
 await waitFor(()=>expect(release).toBeTypeOf("function"));
 fireEvent.click(within(screen.getByRole("navigation",{name:"历史研究导航"})).getByRole("button",{name:"返回当前研究草稿"}));
 await act(async()=>release!(originalFile));
 expect(preview()).not.toBeInTheDocument();
 expect(screen.queryByLabelText("原件单元格")).not.toBeInTheDocument();
 expect(screen.queryByRole("complementary",{name:"只读文档"})).not.toBeInTheDocument();
 hold=false;
 fireEvent.click(screen.getByRole("button",{name:"读取研究历史"}));
 const fresh=await screen.findByRole("complementary",{name:"只读文档"});
 fireEvent.click(within(fresh).getByRole("button",{name:"重新核验引文定位"}));
 fireEvent.click(await within(fresh).findByRole("button",{name:"打开原件单元格 Beta · C14"}));
 const cell=await screen.findByLabelText("原件单元格");
 expect(cell).toHaveTextContent("Beta/r14c3");expect(cell).not.toHaveTextContent("Alpha");
 expect(screen.queryByText("当前研究草稿")).toBeNull();
 fireEvent.click(within(screen.getByRole("navigation",{name:"历史研究导航"})).getByRole("button",{name:"返回当前研究草稿"}));
 expect(document.querySelector(".aaos-page-title")).toHaveFocus();
 expect(preview()).not.toBeInTheDocument();expect(requests).toHaveLength(0);
});

it.each(["sheet","bytes","late"])("keeps a pinned ODS citation on a mismatched or late comparison (%s)",async problem=>{
 const bytes=(s:string)=>new TextEncoder().encode(s);
 const hash=async(s:string)=>Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",bytes(s)))).map(b=>b.toString(16).padStart(2,"0")).join("");
 async function sample(version:number,sheet:string,quote:string){
   const raw="synthetic fixed source "+version,sha256=await hash(raw),checksum=await hash(quote);
   const source_id="ods_"+version,job_id="job_"+version,anchor_id="cell_"+version,path=sheet+"/r14c3";
   const position=JSON.stringify({type:"format_location",kind:"odf_table_cell",path,job_id,attempt:1,checksum,location_status:"located"});
   const record=dto("doc_a","研究 V"+version,version);
   (record.editor_json as J).attrs.archeaxis_research.materials=[{
     id:"same_material",note:"合成表格",reference:{kind:"source",source_id,sha256},
     citation:{schema:"archeaxis.research-citation/v1",anchor_id,source_sha256:sha256,read_snapshot_sha256:sha256,
       quote,quote_sha256:checksum,anchor_position_sha256:await hash(position)},
   }];
   const content=JSON.stringify({params:{format:{format:"ods",locations:[
     {kind:"odf_table_cell",path,sheet,row:14,column:3,value:quote},
     {kind:"odf_table_cell",path:sheet+"/r14c2",sheet,row:14,column:2,value:"观测样本"},
     {kind:"odf_table_cell",path:"Other/r14c2",sheet:"Other",row:14,column:2,value:"错表样本"},
   ]}}});
   return {record,job:{job_id,input_ref:source_id,state:"succeeded",attempt:1},
     output:{content,metadata:{kind:"loss_report",sha256:await hash(content),byte_length:bytes(content).length}},
     anchor:{source_id,anchor_id,source_revision:sha256,current_source_revision:sha256,status:"CURRENT",scope:"locator_provenance_only",position},
     file:{source_id,name:"同名.ods",media_type:"application/vnd.oasis.opendocument.spreadsheet",sha256,content_base64:btoa(raw)}};
 }
 const first=await sample(1,"Beta","石英"),second=await sample(2,problem==="sheet"?"Alpha":"Beta","长石");
 docs.set("doc_a",second.record);
 let release:((v:unknown)=>void)|undefined;
 bridge.call.mockImplementation(async(op:string,p:J)=>{
   if(op==="document_version")return first.record;
   const item=p?.source_id==="ods_2"||p?.job_id==="job_2"?second:first;
   if(op==="anchor_resolve")return item.anchor;
   if(op==="source_original"){
     if(item===second&&problem==="late")return new Promise(r=>{release=r;});
     if(item===second&&problem==="bytes")return {...item.file,content_base64:first.file.content_base64};
     return item.file;
   }
   if(op==="jobs_get")return item.job;
   if(op==="job_output")return item.output;
   return original(op,p);
 });
 render(<CanonicalResearchSpace/>);openResearchTools();
 fireEvent.click(await screen.findByRole("button",{name:"doc_a · 版本 2"}));
 await waitFor(()=>expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("研究 V2"));
 fireEvent.click(screen.getByRole("button",{name:"读取研究历史"}));
 const history=within(await screen.findByRole("complementary",{name:"只读文档"}));
 fireEvent.click(history.getByRole("button",{name:"重新核验引文定位"}));
 fireEvent.click(await history.findByRole("button",{name:"打开原件单元格 Beta · C14"}));
 const cell=await screen.findByLabelText("原件单元格");
 expect(cell).toHaveTextContent("观测样本");expect(cell).not.toHaveTextContent("错表样本");
 const proof=screen.getByRole("region",{name:"已读取并核对指纹的原件"}).querySelector(".research-original-proof")!;
 expect(proof.querySelector("strong")).toHaveTextContent("同名.ods");
 expect(proof).toHaveTextContent("已打开原件，文件与固定版本一致。内容由你判断。");
 expect(within(proof as HTMLElement).getByRole("button",{name:"查看诊断：研究原件读取记录"})).toBeVisible();
 fireEvent.click(await screen.findByRole("button",{name:"对比研究 V2"}));
 if(problem==="late"){
   await waitFor(()=>expect(release).toBeTypeOf("function"));
   fireEvent.click(within(screen.getByRole("navigation",{name:"历史研究导航"})).getByRole("button",{name:"返回当前研究草稿"}));
   await act(async()=>release!(second.file));
   expect(screen.queryByLabelText("原件单元格")).toBeNull();
   expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("研究 V2");
 }else{
   await screen.findByText(/新版未能核对到同一工作表/);
   expect(screen.getByLabelText("原件单元格")).toHaveTextContent("石英");
   expect(screen.getByLabelText("原件单元格")).not.toHaveTextContent("长石");
   expect(bridge.call.mock.calls.some(([op,p])=>op==="source_original"&&p.source_id==="ods_2")).toBe(problem==="bytes");
 }
 expect(requests).toHaveLength(0);
});

it("out of order historical reads keep the most recently requested version readonly",async()=>{
 docs.set("doc_a",dto("doc_a","A",2));const replies=new Map<number,(v:unknown)=>void>();bridge.call.mockImplementation((op:string,p:J)=>op==="document_version"?new Promise(resolve=>{replies.set(p.version,resolve);}):original(op,p));render(<CanonicalResearchSpace/>);openResearchTools();fireEvent.click(await screen.findByRole("button",{name:"doc_a · 版本 2"}));await waitFor(()=>expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("A"));fireEvent.click(screen.getByRole("button",{name:"读取研究历史"}));fireEvent.change(screen.getByLabelText("研究历史版本"),{target:{value:"2"}});fireEvent.click(screen.getByRole("button",{name:"读取研究历史"}));await act(async()=>{replies.get(2)!(dto("doc_a","历史二",2));});await screen.findByRole("heading",{name:"doc_a · 版本 2 · 只读"});await act(async()=>{replies.get(1)!(dto("doc_a","历史一",1));});expect(screen.getByRole("heading",{name:"doc_a · 版本 2 · 只读"})).toBeInTheDocument();expect(screen.queryByRole("heading",{name:"doc_a · 版本 1 · 只读"})).not.toBeInTheDocument();expect(screen.queryByRole("textbox",{name:"研究问题"})).toBeNull();fireEvent.click(screen.getByRole("button",{name:"返回当前研究草稿"}));expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("A");
});
it("history response arriving after a new edit never changes the draft into a readonly history mode",async()=>{
 let complete!:(v:unknown)=>void;bridge.call.mockImplementation((op:string,p:J)=>op==="document_version"?new Promise(resolve=>{complete=resolve;}):original(op,p));render(<CanonicalResearchSpace/>);await openA();fireEvent.click(screen.getByRole("button",{name:"读取研究历史"}));editQuestion("读取之后的新输入");await act(async()=>{complete(dto("doc_a","迟到历史",1));});expect(screen.queryByRole("complementary",{name:"只读文档"})).not.toBeInTheDocument();expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("读取之后的新输入");expect(screen.getByRole("button",{name:"保存研究草稿"})).toBeEnabled();
});
it("late fallback original failures cannot overwrite a later reference picker state",async()=>{
 const r=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;r.materials=[{id:"m",note:"原件",reference:{kind:"source",source_id:"source_actual",sha256:"b".repeat(64)}}];let rejectOriginal!:(v:unknown)=>void;bridge.call.mockImplementation((op:string,p:J)=>op==="source_original"?new Promise((_,reject)=>{rejectOriginal=reject;}):original(op,p));render(<CanonicalResearchSpace/>);await openA();selectPane("evidence");fireEvent.click(screen.getByRole("button",{name:"读取校验原件"}));selectPane("evidence");fireEvent.click(screen.getByRole("button",{name:"添加材料或待整理说明"}));await screen.findByRole("dialog",{name:"选择研究引用"});await act(async()=>{rejectOriginal(new Error("late original failure"));});expect(screen.queryByText("原件读取或内容指纹核对失败，未显示未经核对的内容。")).not.toBeInTheDocument();
});

it.each(["document_id","title","source_id"])("rejects wrong create ACK %s even when its v1 research envelope exactly matches the frozen request",async(field)=>{
 bridge.call.mockImplementation(async(op:string,p:J)=>{const result=await original(op,p);if(op!=="document_create")return result;return {...result as J,[field]:field==="document_id"?"wrong_identical_document":field==="title"?"wrong title":"source_actual"};});render(<CanonicalResearchSpace/>);editQuestion("必须绑定发送身份");fireEvent.click(screen.getByRole("button",{name:"保存研究草稿"}));await screen.findByRole("alert");expect(screen.getByRole("button",{name:"重试本次保存"})).toBeInTheDocument();expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("必须绑定发送身份");expect(requests).toHaveLength(1);expect(bridge.call.mock.calls.filter(c=>c[0]==="document_get")).toHaveLength(0);expect(screen.queryByText("研究草稿已保存并读回；未变为核验或采用状态。")).not.toBeInTheDocument();
});

it("an earlier object open cannot change the active research while current document save is awaiting ACK",async()=>{
 let completeOpen!:(v:unknown)=>void,completeSave!:(v:unknown)=>void;bridge.call.mockImplementation(async(op:string,p:J)=>{if(op==="document_get"&&p.document_id==="doc_b")return new Promise(resolve=>{completeOpen=resolve;});const result=await original(op,p);if(op==="document_draft")await new Promise(resolve=>{completeSave=resolve;});return result;});render(<CanonicalResearchSpace/>);await openA();fireEvent.click(screen.getByRole("button",{name:"doc_b · 版本 1"}));fireEvent.click(screen.getByRole("button",{name:"保存研究草稿"}));await waitFor(()=>expect(requests).toHaveLength(1));await act(async()=>{completeOpen(dto("doc_b","B"));});expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("A");await act(async()=>{completeSave(null);});await screen.findByText("研究草稿已保存并读回；未变为核验或采用状态。");expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("A");expect(docs.get("doc_a")!.version).toBe(2);
});

it("history shows the immutable quote even after a newer research edit",async()=>{
 const historic=dto("doc_a","A",1);
 const research=(historic.editor_json as J).attrs.archeaxis_research as ResearchValue;
 research.materials=[{id:"historical_material",note:"旧材料",reference:{kind:"source",source_id:"source_actual",sha256:"b".repeat(64)},citation:{schema:"archeaxis.research-citation/v1",anchor_id:"anchor_history",source_sha256:"b".repeat(64),anchor_position_sha256:"c".repeat(64),quote:"旧版本原文\r\n仍保留",quote_sha256:"d".repeat(64),read_snapshot_sha256:"b".repeat(64)}}];
 docs.set("doc_a",structuredClone(historic));
 bridge.call.mockImplementation((op:string,p:J)=>op==="document_version"?Promise.resolve(structuredClone(historic)):original(op,p));
 const view=render(<><CanonicalResearchSpace/><DiagnosticConsole/></>);await openA();editQuestion("新版研究问题");await save();
 fireEvent.change(screen.getByLabelText("研究历史版本"),{target:{value:"1"}});
 fireEvent.click(screen.getByRole("button",{name:"读取研究历史"}));
 const history=await screen.findByRole("complementary",{name:"只读文档"});
 expect(within(history).getByRole("complementary",{name:"已保存版本的引文快照"})).toHaveTextContent("旧版本原文");
 expect(within(history).queryByText(/anchor_history/)).not.toBeInTheDocument();
 fireEvent.click(within(history).getByRole("button",{name:"查看诊断：研究引文原始记录"}));
 expect(JSON.parse(view.container.querySelector(".diagnostic-console pre")!.textContent!)).toEqual({reference:research.materials[0].reference,citation:research.materials[0].citation});
 expect(within(history).getByRole("button",{name:"重新核验引文定位"})).toBeEnabled();
 expect(screen.queryByRole("textbox",{name:"研究问题"})).toBeNull();fireEvent.click(screen.getByRole("button",{name:"返回当前研究草稿"}));expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("新版研究问题");
});


it("uses only bound materials in the Stitch sidebar and focuses evidence without changing or saving identities",async()=>{
 const research=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 research.materials=[
  {id:"material_one",note:"作者材料甲",reference:{kind:"document",document_id:"doc_b",version:1}},
  {id:"material_two",note:"作者材料乙",reference:{kind:"document",document_id:"doc_b",version:2}},
 ];
 const before=structuredClone(research);render(<CanonicalResearchSpace/>);await openA();
 const sidebar=screen.getByRole("complementary",{name:"相关资料"});
 expect(within(sidebar).getByRole("heading",{name:"相关资料 (2)"})).toBeInTheDocument();
 expect(sidebar).toHaveTextContent("版本 1");expect(sidebar).toHaveTextContent("版本 2");
 fireEvent.click(within(sidebar).getByRole("button",{name:"定位相关材料 2"}));
 expect(document.activeElement).toHaveAttribute("data-research-material","material_two");
 expect(within(sidebar).getByRole("button",{name:"定位相关材料 2"})).toHaveAttribute("aria-pressed","true");
 expect((docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research).toEqual(before);expect(requests).toHaveLength(0);
 selectPane("notes");
 expect(document.activeElement).toHaveAttribute("data-research-pane","notes");
 selectPane("overview");fireEvent.change(screen.getByRole("textbox",{name:"研究问题"}),{target:{value:"未保存的问题"}});
 expect(screen.getByRole("status",{name:"研究草稿状态"})).toHaveTextContent("草稿有未保存修改");
 expect(requests).toHaveLength(0);expect(sidebar).not.toHaveTextContent("94%");
});

it("opens literature lookup without sending the current question or granting a search",async()=>{
 render(<CanonicalResearchSpace/>);await openA();
 const rail=within(screen.getByRole("navigation",{name:"研究内容导航"}));
 expect(rail.queryByRole("button",{name:"公开检索"})).toBeNull();
 fireEvent.click(rail.getByRole("button",{name:"文献与证据"}));
 fireEvent.click(rail.getByRole("button",{name:"公开检索"}));
 expect(await screen.findByRole("textbox",{name:"公开检索关键词"})).toHaveValue("");
 expect(screen.getByText("展开公开检索")).toHaveFocus();
 expect(bridge.call.mock.calls.some(([op])=>String(op).includes("public_research"))).toBe(false);
 expect(requests).toHaveLength(0);
});

it("P05 direct notes keep their editor and add only the entries explicitly written",async()=>{
 render(<CanonicalResearchSpace/>);await openA();
 selectPane("methods");
 const method=screen.getByRole("textbox",{name:"方法 1"});
 expect(method).toHaveValue("");
 expect(screen.queryByRole("button",{name:"删除方法 1"})).toBeNull();
 selectPane("experiments");
 const experiment=screen.getByRole("textbox",{name:"实验 1"});
 expect(experiment).toHaveValue("");
 expect(screen.getByRole("status",{name:"研究草稿状态"})).toHaveTextContent("已读取保存版本");
 experiment.focus();
 fireEvent.change(experiment,{target:{value:"步长 10 ms"}});
 expect(screen.getByRole("textbox",{name:"实验 1"})).toBe(experiment);
 expect(experiment).toHaveFocus();
 expect(screen.getByRole("button",{name:"为实验 1添加引用"})).toBeEnabled();
 selectPane("methods");
 expect(screen.getByRole("textbox",{name:"方法 1"})).toBe(method);
 fireEvent.change(method,{target:{value:"按时间排序"}});
 expect(screen.getByRole("textbox",{name:"方法 1"})).toBe(method);
 selectPane("log");
 const results=within(screen.getByRole("region",{name:"专题成果"}));
 expect(results.getByText(/方法 1.*按时间排序/)).toBeVisible();
 expect(results.getByText(/实验 1.*步长 10 ms/)).toBeVisible();
 expect(results.getByText("含未保存的修改")).toBeVisible();
 expect(requests).toHaveLength(0);
 await save();
 const saved=requests[0].body.editor_json.attrs.archeaxis_research;
 expect(saved.methods).toEqual([{id:expect.any(String),text:"按时间排序",references:[]}]);
 expect(saved.experiments).toEqual([{id:expect.any(String),text:"步长 10 ms",references:[]}]);
 expect(saved.methods[0].id).not.toBe(saved.experiments[0].id);
});

it("P05 results distinguish a conclusion source from its basis and preserve each fixed version",async()=>{
 const research=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 const source={kind:"document" as const,document_id:"doc_b",version:1};
 const basis={kind:"document" as const,document_id:"doc_b",version:2};
 research.conclusions=[{id:"result_a",text:"按条件比较",sources:[source],basis:[basis]}];
 docs.set("doc_b",dto("doc_b","后续修订",3));
 const open=vi.fn();
 render(<CanonicalResearchSpace onOpenReference={open}/>);await openA();
 selectPane("log");
 const results=within(screen.getByRole("region",{name:"专题成果"}));
 expect(results.getByText(/判断 1.*按条件比较/)).toBeVisible();
 expect(results.getByText("来源")).toHaveTextContent("版本 1");
 expect(results.getByText("依据")).toHaveTextContent("版本 2");
 expect(open).not.toHaveBeenCalled();
 fireEvent.click(within(results.getByText("来源")).getByRole("button",{name:"打开固定版本"}));
 fireEvent.click(within(results.getByText("依据")).getByRole("button",{name:"打开固定版本"}));
 expect(open.mock.calls).toEqual([[source],[basis]]);
 expect(requests).toHaveLength(0);
});

it("persists manual methods and external experiment notes independently in the same versioned research document",async()=>{
 render(<CanonicalResearchSpace/>);await openA();
 selectPane("methods");
 fireEvent.click(screen.getByRole("button",{name:"添加方法"}));
 fireEvent.change(screen.getByRole("textbox",{name:"方法 1"}),{target:{value:"按日期分组，剔除缺失项"}});
 selectPane("experiments");
 fireEvent.click(screen.getByRole("button",{name:"添加实验"}));
 fireEvent.change(screen.getByRole("textbox",{name:"实验 1"}),{target:{value:"外部结果，步长 5 ms"}});
 selectPane("log");expect(screen.getByText(/实验 1.*步长 5 ms/)).toBeVisible();
 selectPane("export");expect(screen.getByRole("button",{name:"导出保存版本"})).toBeVisible();
 expect(requests).toHaveLength(0);
 await save();
 const saved=requests[0].body.editor_json.attrs.archeaxis_research;
 expect(saved.methods).toEqual([{id:expect.any(String),text:"按日期分组，剔除缺失项",references:[]}]);
 expect(saved.experiments).toEqual([{id:expect.any(String),text:"外部结果，步长 5 ms",references:[]}]);
 expect(saved.methods[0].id).not.toBe(saved.experiments[0].id);
});

it("shows exactly one authoring pane and preserves its DOM and unsaved inputs while navigating",async()=>{
 const view=render(<CanonicalResearchSpace/>);await openA();
 const region=screen.getByRole("region",{name:"研究编辑区"});
 const panes=Array.from(region.querySelectorAll<HTMLElement>("[data-research-pane]")).filter(p=>["overview","evidence","notes","methods","experiments","conclusions"].includes(p.dataset.researchPane!));
 expect(panes).toHaveLength(6);
 const onlyVisible=(name:string)=>{expect(panes.filter(p=>!p.hidden).map(p=>p.dataset.researchPane)).toEqual([name]);for(const p of panes)if(p.dataset.researchPane===name)expect(p).toBeVisible();else expect(p).not.toBeVisible();};
 onlyVisible("overview");const question=screen.getByRole("textbox",{name:"研究问题"});editQuestion("切换后仍保留的问题");
 selectPane("notes");onlyVisible("notes");expect(screen.queryByRole("textbox",{name:"研究问题"})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"添加假设"}));const note=screen.getByRole("textbox",{name:"假设 1"});fireEvent.change(note,{target:{value:"切换后仍保留的假设"}});
 selectPane("methods");onlyVisible("methods");fireEvent.click(screen.getByRole("button",{name:"添加方法"}));
 const method=screen.getByRole("textbox",{name:"方法 1"});fireEvent.change(method,{target:{value:"数据分析步骤"}});
 selectPane("experiments");onlyVisible("experiments");fireEvent.click(screen.getByRole("button",{name:"添加实验"}));
 const experiment=screen.getByRole("textbox",{name:"实验 1"});fireEvent.change(experiment,{target:{value:"参数与单位 12 mm"}});
 expect(screen.getByRole("button",{name:"为实验 1添加引用"})).toBeEnabled();
 expect(screen.queryByRole("button",{name:/运行仿真|执行仿真/})).toBeNull();
 selectPane("conclusions");onlyVisible("conclusions");fireEvent.click(screen.getByRole("button",{name:"添加结论"}));const conclusion=screen.getByRole("textbox",{name:"结论 1"});fireEvent.change(conclusion,{target:{value:"切换后仍保留的结论"}});
 selectPane("evidence");onlyVisible("evidence");expect(screen.queryByRole("textbox",{name:"假设 1"})).not.toBeInTheDocument();expect(screen.queryByRole("textbox",{name:"结论 1"})).not.toBeInTheDocument();
 for(const pane of panes){expect(view.container.contains(pane)).toBe(true);expect(region.querySelector('[data-research-pane="'+pane.dataset.researchPane+'"]')).toBe(pane);}
 selectPane("overview");onlyVisible("overview");expect(screen.getByRole("textbox",{name:"研究问题"})).toBe(question);expect(question).toHaveValue("切换后仍保留的问题");
 selectPane("notes");onlyVisible("notes");expect(screen.getByRole("textbox",{name:"假设 1"})).toBe(note);expect(note).toHaveValue("切换后仍保留的假设");
 selectPane("methods");onlyVisible("methods");expect(screen.getByRole("textbox",{name:"方法 1"})).toBe(method);expect(method).toHaveValue("数据分析步骤");
 selectPane("experiments");onlyVisible("experiments");expect(screen.getByRole("textbox",{name:"实验 1"})).toBe(experiment);expect(experiment).toHaveValue("参数与单位 12 mm");
 selectPane("conclusions");onlyVisible("conclusions");expect(screen.getByRole("textbox",{name:"结论 1"})).toBe(conclusion);expect(conclusion).toHaveValue("切换后仍保留的结论");
 expect(requests).toHaveLength(0);
});

it("keeps the real current question visible across research views and opens only the explicitly selected fixed material",async()=>{
 const raw=new TextEncoder().encode("Independent original evidence A");
 const revision=Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",raw))).map(n=>n.toString(16).padStart(2,"0")).join("");
 const fixedSource={kind:"source" as const,source_id:"source_actual",sha256:revision};
 const fixedDocument={kind:"document" as const,document_id:"doc_b",version:1};
 const research=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 research.materials=[{id:"m_one",note:"独立原件说明",reference:fixedSource},{id:"m_two",note:"独立文档说明",reference:fixedDocument}];
 docs.set("doc_b",dto("doc_b","新版不能冒充旧版",2));
 const persisted=structuredClone(research);
 bridge.call.mockImplementation((op:string,p:J)=>{
   if(op==="source_original"){
     expect(p).toEqual({source_id:fixedSource.source_id});
     return Promise.resolve({source_id:fixedSource.source_id,name:"独立原件.txt",sha256:revision,media_type:"text/plain",content_base64:btoa(String.fromCharCode(...raw))});
   }
   if(op==="sources_list")return Promise.resolve({sources:[{source_id:fixedSource.source_id,source_revision:revision,sha256:revision,original_name:"独立原件.txt",imported_at:"fixture"}]});
   return original(op,p);
 });
 render(<CanonicalResearchSpace/>);await openA();
 const question=screen.getByRole("textbox",{name:"研究问题"});
 selectPane("evidence");
 const fixedContext=screen.getByRole("region",{name:"当前研究问题"});
 expect(fixedContext).toHaveTextContent("固定版本 V1");
 expect(within(fixedContext).getByText("A")).toBeVisible();
 expect(question).not.toBeVisible();
 const long="比较两份独立证据为什么存在差异？\n"+"对照研究条件与完整原文。".repeat(20)+"尾部不可丢失🙂";
 editQuestion(long);
 for(const pane of ["evidence","notes","conclusions"] as const){
   selectPane(pane);
   const summary=screen.getByRole("region",{name:"当前研究问题"});
   expect(summary).toHaveTextContent("未保存问题草稿");
   expect(summary).toHaveTextContent("比较两份独立证据为什么存在差异？");
   expect(summary).not.toHaveTextContent("尾部不可丢失");
   expect(screen.getAllByRole("region",{name:"当前研究问题"})).toHaveLength(1);
 }
 fireEvent.click(screen.getByRole("button",{name:"查看完整问题"}));
 expect(screen.getByRole("textbox",{name:"研究问题"})).toBe(question);
 expect(question).toHaveValue(long);
 expect(screen.queryByRole("region",{name:"当前研究问题"})).not.toBeInTheDocument();
 selectPane("evidence");
 const editor=screen.getByRole("region",{name:"研究编辑区"});
 const first=screen.getByRole("textbox",{name:"材料说明 1"});
 const firstCard=first.closest("li[data-research-material]")!;
 expect(firstCard.querySelector(".research-evidence-preview")).toBeNull();
 expect(within(firstCard as HTMLElement).getByRole("button",{name:"读取校验原件"})).toBeVisible();
 expect(within(firstCard as HTMLElement).queryByRole("button",{name:"查看出处原文"})).toBeNull();
 const sidebar=screen.getByRole("complementary",{name:"相关资料"});
 const entry=within(sidebar).getByLabelText("固定资料入口");
 expect(entry).not.toHaveTextContent("独立原件说明");
 expect(sidebar.querySelector(".tide-fixed")).toBeNull();
 expect(within(sidebar).getByRole("button",{name:"定位相关材料 2"})).toHaveTextContent("版本 1");
 expect(bridge.call.mock.calls.filter(([op])=>op==="source_original")).toHaveLength(0);
 expect(editor).not.toHaveAttribute("data-fixed-preview-open");
 fireEvent.change(first,{target:{value:"原件未保存补充"}});
 const openOriginal=within(sidebar).getByRole("button",{name:"在此预览固定原件"});
 openOriginal.focus();fireEvent.click(openOriginal);
 expect(editor).toHaveAttribute("data-fixed-preview-open","true");
 const originalPanel=await screen.findByRole("complementary",{name:"固定版本嵌入阅读"});
 expect(await within(originalPanel).findByText("Independent original evidence A")).toBeVisible();
 expect(bridge.call.mock.calls.filter(([op])=>op==="source_original")).toEqual([["source_original",{source_id:"source_actual"}]]);
 const scrollPane=within(sidebar).getByRole("region",{name:"固定原件内容"});
 scrollPane.scrollTop=400;
 fireEvent.click(openOriginal);
 expect(scrollPane.scrollTop).toBe(0);
 expect(within(originalPanel).getByText("只读 · 这里显示引用时的原件。")).toBeVisible();
 expect(bridge.call.mock.calls.filter(([op])=>op==="source_original")).toHaveLength(1);
 fireEvent.click(within(originalPanel).getByRole("button",{name:"收起预览"}));
 expect(openOriginal).toHaveFocus();
 expect(editor).not.toHaveAttribute("data-fixed-preview-open");
 fireEvent.click(screen.getByRole("button",{name:"材料 2 · 选择对照"}));
 const second=screen.getByRole("textbox",{name:"材料说明 2"});
 fireEvent.change(second,{target:{value:"独立文档未保存补充"}});
 fireEvent.click(within(sidebar).getByRole("button",{name:"打开固定引用"}));
 const fixedPanel=await screen.findByRole("complementary",{name:"固定版本嵌入阅读"});
 expect(await within(fixedPanel).findByText("历史原文")).toBeVisible();
 expect(fixedPanel).toHaveTextContent("第 1 版");
 expect(fixedPanel).not.toHaveTextContent("新版不能冒充旧版");
 expect(bridge.call.mock.calls.filter(([op])=>op==="document_version").some(([,p])=>p.document_id==="doc_b"&&p.version===1)).toBe(true);
 fireEvent.keyDown(fixedPanel,{key:"Escape"});
 expect(screen.queryByRole("complementary",{name:"固定版本嵌入阅读"})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"材料 1 · 选择对照"}));
 expect(screen.getByRole("textbox",{name:"材料说明 1"})).toBe(first);
 expect(first).toHaveValue("原件未保存补充");
 fireEvent.click(screen.getByRole("button",{name:"材料 2 · 选择对照"}));
 expect(screen.getByRole("textbox",{name:"材料说明 2"})).toBe(second);
 expect(second).toHaveValue("独立文档未保存补充");
 selectPane("overview");expect(question).toHaveValue(long);
 expect(research).toEqual(persisted);expect(requests).toHaveLength(0);
 expect(bridge.call.mock.calls.some(([op])=>/^(public_research|model_|document_create|document_draft)/.test(op))).toBe(false);
});

it("expands only the selected material while keeping other evidence summaries and draft inputs",async()=>{
 const research=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 research.materials=[{id:"m_one",note:"第一项材料摘要",reference:{kind:"document",document_id:"doc_b",version:1}},{id:"m_two",note:"第二项材料摘要",reference:{kind:"document",document_id:"doc_b",version:2}}];
 const stored=structuredClone(research);render(<CanonicalResearchSpace/>);await openA();selectPane("evidence");
 const first=screen.getByRole("textbox",{name:"材料说明 1"});expect(first).toBeVisible();expect(screen.queryByRole("textbox",{name:"材料说明 2"})).not.toBeInTheDocument();
 const secondButton=screen.getByRole("button",{name:"材料 2 · 选择对照"});expect(secondButton).toBeVisible();expect(secondButton.closest("li")).toHaveTextContent("第二项材料摘要");
 fireEvent.change(first,{target:{value:"第一项未保存输入"}});fireEvent.click(secondButton);
 const second=screen.getByRole("textbox",{name:"材料说明 2"});expect(second).toBeVisible();expect(screen.queryByRole("textbox",{name:"材料说明 1"})).not.toBeInTheDocument();expect(first).toBeInTheDocument();expect(first).not.toBeVisible();
 fireEvent.change(second,{target:{value:"第二项未保存输入"}});fireEvent.click(screen.getByRole("button",{name:"材料 1 · 选择对照"}));
 expect(screen.getByRole("textbox",{name:"材料说明 1"})).toBe(first);expect(first).toHaveValue("第一项未保存输入");expect(second).toBeInTheDocument();expect(second).not.toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:"材料 2 · 选择对照"}));expect(screen.getByRole("textbox",{name:"材料说明 2"})).toBe(second);expect(second).toHaveValue("第二项未保存输入");
 expect(research).toEqual(stored);expect(requests).toHaveLength(0);
});

it("withdraws only the matching generated comparison relation when deleting its unresolved judgment",async()=>{
 const attrs=(docs.get("doc_a")!.editor_json as J).attrs;
 const source={kind:"source",source_id:"selected",sha256:"a".repeat(64)};
 const raw={kind:"source",source_id:"api",sha256:"b".repeat(64)};
 const id="c".repeat(64);
 const generated={id:"cmp_relation_supports_"+id,kind:"supports",target:source,label:"作者判断：支持；未核验；独立性UNKNOWN；对照ID："+id};
 const manual={...generated,id:"manual",label:"个人独立关系"};
 const changed={...generated,id:"cmp_relation_opposes_"+id,kind:"contradicts",label:"用户改写的标签"};
 const unresolved=["supports","opposes"].map(stance=>({id:`cmp_judgment_${stance}_${id}`,text:"公开来源比较",references:[source,raw]}));
 attrs.archeaxis_research.unresolved=unresolved;
 attrs.archeaxis_research.materials=[{id:"source_card",note:"保留材料",reference:source}];
 attrs.archeaxis_relations={schema:"archeaxis.relations/v1",relations:[generated,manual,changed]};
 render(<CanonicalResearchSpace/>);await openA();selectPane("notes");
 fireEvent.click(screen.getByRole("button",{name:"删除未决 1"}));
 fireEvent.click(screen.getByRole("button",{name:"删除未决 1"}));
 expect(requests).toHaveLength(0);
 await save();
 const saved=requests[0].body.editor_json.attrs;
 expect(saved.archeaxis_research.unresolved).toEqual([]);
 expect(saved.archeaxis_research.materials).toEqual(attrs.archeaxis_research.materials);
 expect(saved.archeaxis_relations.relations).toEqual([manual,changed]);
 expect(attrs.archeaxis_relations.relations).toEqual([generated,manual,changed]);
});

it.each([true,false])("switching comparison material retires old citation editors including delayed preview=%s",async delayed=>{
 const raw=new TextEncoder().encode("第一份材料");
 const revision=Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",raw))).map(v=>v.toString(16).padStart(2,"0")).join("");
 const r=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 r.materials=["one","two"].map(id=>({id:"m_"+id,note:id,reference:{kind:"source",source_id:"source_"+id,sha256:revision}}));
 let finish!:()=>void;
 const wait=new Promise<void>(resolve=>{finish=resolve;});
 bridge.call.mockImplementation(async(op:string,p:J)=>{
   if(op!=="source_original")return original(op,p);
   if(delayed)await wait;
   return {source_id:p.source_id,sha256:revision,name:"同名.txt",media_type:"text/plain",content_base64:btoa(String.fromCharCode(...raw))};
 });
 render(<CanonicalResearchSpace/>);await openA();selectPane("evidence");
 fireEvent.click(screen.getByRole("button",{name:"摘录材料 1原文"}));
 if(!delayed)await screen.findByRole("textbox",{name:"选择原件引用文字"});
 fireEvent.click(screen.getByRole("button",{name:"材料 2 · 选择对照"}));
 await act(async()=>{finish();await wait;await new Promise(resolve=>setTimeout(resolve,10));});
 expect(screen.queryByRole("button",{name:"引用所选原文"})).toBeNull();
 expect(bridge.call.mock.calls.some(c=>c[0]==="anchor_create")).toBe(false);
 expect(requests).toHaveLength(0);
});

it("keeps the selected source action before long evidence without changing the saved text",async()=>{
  const note = "西窗测量记录\n" + "上午背光，下午有直射光。\n".repeat(60);
  const value=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
  value.materials=[{id:"m_one",note,reference:{kind:"source",source_id:"source_actual",sha256:"a".repeat(64)}}];
  render(<CanonicalResearchSpace/>);await openA();selectPane("evidence");
  const action=screen.getByRole("button",{name:"摘录材料 1原文"});
  const card=action.closest("li")!;
  const details=card.querySelector<HTMLDetailsElement>("details.research-long-excerpt")!;
  expect(details.open).toBe(false);
  expect(action.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(details.querySelector("summary")!.textContent!.length).toBeLessThan(115);
  fireEvent.click(details.querySelector("summary")!);
  expect(details.open).toBe(true);
  expect(details.querySelector("p")!.textContent).toBe(note);
  expect(requests).toHaveLength(0);
});

it("reuses only resolved quotes and undoes an explicit replacement without creating anchors",async()=>{
  const text="abcdef",hash=async(value:string)=>Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",new TextEncoder().encode(value)))).map(n=>n.toString(16).padStart(2,"0")).join("");
  const revision=await hash(text);
  const r=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
  r.materials=[{id:"m_one",note:"窗",reference:{kind:"source",source_id:"source_actual",sha256:revision}}];
  const anchors=await Promise.all([0,3].map(async start=>({source_id:"source_actual",source_revision:revision,anchor_id:"anchor_"+start,location_status:"located",
    position:JSON.stringify({type:"text",start,end:start+3,checksum:await hash(text.slice(start,start+3))})})));
  bridge.call.mockImplementation(async(op:string,p:J)=>{
    if(op==="source_original")return {source_id:"source_actual",sha256:revision,name:"窗.txt",media_type:"text/plain",content_base64:btoa(text)};
    if(op==="anchors_list")return {anchors};
    if(op==="anchor_resolve")return {...anchors.find(a=>a.anchor_id===p.anchor_id),current_source_revision:revision,status:"CURRENT",scope:"locator_provenance_only"};
    return original(op,p);
  });
  render(<CanonicalResearchSpace/>);await openA();selectPane("evidence");
  fireEvent.click(screen.getByRole("button",{name:"摘录材料 1原文"}));
  fireEvent.click(await screen.findByText("从本版已保存引文选择"));
  fireEvent.click(await screen.findByText("使用摘录 · abc"));
  const replace=await screen.findByRole("button",{name:"替换材料 1 的摘录"});
  expect(screen.queryByText("引用所选原文")).toBeNull();
  fireEvent.click(replace);
  fireEvent.click(await screen.findByText("从本版已保存引文选择"));
  fireEvent.click(await screen.findByText("使用摘录 · def"));
  fireEvent.click(await screen.findByRole("button",{name:"撤销替换材料 1 的摘录"}));
  await save();
  expect(requests[0].body.editor_json.attrs.archeaxis_research.materials[0].citation.quote).toBe("abc");
  expect(bridge.call.mock.calls.map(c=>c[0])).not.toContain("anchor_create");
});

it("formal research compares arbitrary immutable A/B versions without a source and shows every semantic field difference",async()=>{
 const current=dto("doc_a","当前问题",5);
 docs.set("doc_a",current);
 function stored(v:number,question:string) {
   const record=dto("doc_a",question,v);
   record.content_sha256=String(v).repeat(64);
   const research=(record.editor_json as J).attrs.archeaxis_research as ResearchValue;
   research.conclusions=[{id:"same",text:"同一结论",sources:[],basis:[{kind:"document",document_id:"evidence",version:v}]}];
   research.methods=v===1?[{id:"old",text:"已移除方法",references:[]}]:[];
   research.unresolved=v===3?[{id:"new",text:"新疑点",references:[]}]:[];
   return record;
 }
 const first=stored(1,"旧问题"),third=stored(3,"新问题");
 bridge.call.mockImplementation((op:string,p:J)=>op==="document_version"?Promise.resolve(p.version===1?first:third):original(op,p));
 render(<CanonicalResearchSpace/>);
 openResearchTools();fireEvent.click(await screen.findByRole("button",{name:"doc_a · 版本 5"}));
 const panel=within(await screen.findByRole("region",{name:"研究版本对照"}));
 expect(bridge.call.mock.calls.filter(([op])=>op==="document_version")).toHaveLength(0);
 fireEvent.change(panel.getByLabelText("A 版"),{target:{value:"1"}});
 fireEvent.change(panel.getByLabelText("B 版"),{target:{value:"3"}});
 fireEvent.click(panel.getByRole("button",{name:"读取并比较版本"}));
 expect(await panel.findByText("已读回两个固定版本 · 4 项研究字段差异")).toBeVisible();
 for(const hash of ["1".repeat(64),"3".repeat(64)]) {
   const fingerprint=panel.getByText(hash);
   expect(fingerprint).not.toBeVisible();
   const disclosure=fingerprint.closest("details");
   expect(disclosure).not.toBeNull();
   disclosure!.open=true;
   expect(fingerprint).toBeVisible();
 }
 for(const label of ["研究问题","结论 · 依据","方法","未决"])expect(panel.getByRole("region",{name:label})).toBeVisible();
 expect(panel.queryByText("人工已核对")).toBeNull();
 expect(panel.queryByRole("button",{name:/采纳|回退/})).toBeNull();
 expect(requests).toHaveLength(0);

 // The full-history link must not silently open another snapshot carrying the same version.
 const wrong={...first,content_sha256:"f".repeat(64)};
 bridge.call.mockImplementation((op:string,p:J)=>op==="document_version"?Promise.resolve(p.version===1?wrong:third):original(op,p));
 fireEvent.click(panel.getByRole("button",{name:"查看 A 版记录"}));
 expect(await screen.findByRole("alert",{name:"研究操作状态"})).toHaveTextContent("历史读取失败");
 expect(screen.queryByLabelText("只读文档")).toBeNull();
 expect(requests).toHaveLength(0);
});

it("discards obsolete version responses and refuses changed or invalid fixed identities",async()=>{
 const {OrbitResearch}=await import("../spaces/OrbitResearch");
 const current=dto("doc_a","当前",4),before=dto("doc_a","原文",1);
 const decode=(d:DocumentDto)=>(d.editor_json as J).attrs.archeaxis_research as ResearchValue;
 let settle!:(d:DocumentDto)=>void;
 let hold=true;
 bridge.call.mockImplementation((op:string,p:J)=>{
   if(op==="document_version"&&p.version===1&&hold)return new Promise(resolve=>{settle=resolve;});
   if(op==="document_get")return Promise.resolve({...current,content_sha256:"e".repeat(64)});
   if(op==="document_version")return Promise.resolve({...before,version:p.version,content_sha256:"bad"});
   return original(op,p);
 });
 render(<OrbitResearch doc={current} value={decode(current)} decode={decode} open={vi.fn()} history={vi.fn()}/>);
 const panel=within(screen.getByRole("region",{name:"研究版本对照"}));
 const choose=(a:string,b:string)=>{fireEvent.change(panel.getByLabelText("A 版"),{target:{value:a}});fireEvent.change(panel.getByLabelText("B 版"),{target:{value:b}});fireEvent.click(panel.getByRole("button",{name:"读取并比较版本"}));};
 choose("1","4");await panel.findByRole("alert");expect(panel.queryByText("A · V1 研究记录")).toBeNull();
 choose("1","1");expect(panel.getByRole("alert")).toHaveTextContent("两个不同的已存版本");
 hold=false;
 choose("2","3");expect(await panel.findByRole("alert")).toHaveTextContent("版本身份核对失败");
 fireEvent.change(panel.getByLabelText("A 版"),{target:{value:"1"}});
 await act(async()=>settle(before));
 expect(panel.queryByText("A · V1 研究记录")).toBeNull();expect(panel.queryByRole("alert")).toBeNull();
});

it("shows a single visible task heading and the two real entry actions in a confirmed empty research library",async()=>{
 docs.clear();
 const view=render(<CanonicalResearchSpace startAtTopics/>);
 const entry=await screen.findByText(/当前列表还没有研究摘要。可从文档与版本中打开已保存的研究。/);
 const frame=view.container.querySelector(".sideglass-research-library")!;
 expect(frame).toHaveAttribute("data-empty-topics","true");
 expect(screen.getByRole("heading",{name:"专题研究"})).toBeVisible();
 expect(frame.querySelectorAll(":scope > .aaos-empty")).toHaveLength(1);
 expect(entry).toBeVisible();
 expect(screen.getByRole("button",{name:"新建研究问题"})).toBeEnabled();
 expect(screen.getByRole("button",{name:"打开研究文档与版本"})).toBeEnabled();
 fireEvent.click(screen.getByRole("button",{name:"新建研究问题"}));
 expect(screen.getByRole("textbox",{name:"研究问题"})).toBeEnabled();
 expect(requests).toHaveLength(0);
});

it("P05 starter keeps one protected question draft through entry, return and resume",async()=>{
 docs.clear();
 render(<CanonicalResearchSpace startAtTopics/>);
 const starter=await screen.findByRole("textbox",{name:"研究问题"});
 starter.focus();
 fireEvent.change(starter,{target:{value:"同一地点"}});
 expect(screen.getByRole("textbox",{name:"研究问题"})).toBe(starter);
 expect(starter).toHaveFocus();
 const question="同一地点的两份观测为何不同？";
 fireEvent.change(starter,{target:{value:question}});
 fireEvent.click(screen.getByRole("button",{name:"新建研究问题"}));
 expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue(question);
 expect(screen.getByRole("status",{name:"研究草稿状态"})).toHaveTextContent("草稿有未保存修改");
 expect(screen.getByRole("button",{name:"资料与证据"})).toBeEnabled();
 selectPane("evidence");
 expect(screen.getByRole("button",{name:"添加材料或待整理说明"})).toBeEnabled();
 expect(screen.queryByRole("button",{name:"资料与证据"})).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"返回"}));
 fireEvent.click(await screen.findByRole("button",{name:"继续研究草稿"}));
 expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue(question);
 expect(requests).toHaveLength(0);
 await save();
 expect(requests).toHaveLength(1);
 expect(requests[0].body.editor_json.attrs.archeaxis_research).toEqual(value(question));
});

it.each(["","比较同一天的记录"])("P05 starter opens the document chooser without reading a transient draft ID (%s)",async question=>{
 docs.clear();
 render(<CanonicalResearchSpace startAtTopics/>);
 const starter=await screen.findByRole("textbox",{name:"研究问题"});
 if(question)fireEvent.change(starter,{target:{value:question}});
 fireEvent.click(screen.getByRole("button",{name:"打开研究文档与版本"}));
 const summary=screen.getByText("研究文档与版本",{selector:"summary"});
 await waitFor(()=>expect(summary.parentElement).toHaveAttribute("open"));
 expect(screen.queryByRole("alert",{name:"研究操作状态"})).toBeNull();
 expect(screen.queryByRole("button",{name:"查看文档和历史版本"})).toBeNull();
 expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["documents_list"]);
 selectPane("overview");
 expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue(question);
 expect(requests).toHaveLength(0);
});

it.each([false,true])("opens Tide topics from summaries only and rejects a changed document version (%s)",async changed=>{
 const current=docs.get("doc_a")!;
 const row={document_id:current.document_id,title:"潮位观测",version:current.version,content_sha256:current.content_sha256,
  research_summary:{schema:"archeaxis.research/v1",question_preview:"同一时刻的潮位是多少？"}};
 bridge.call.mockImplementation(async(op:string,p:J)=>{
  if(op==="documents_list")return {documents:p.cursor?[row]:[docs.get("doc_b")!],next_cursor:p.cursor?null:"next",snapshot_count:2};
  if(op==="document_get"&&changed)return {...current,version:current.version+1};
  return original(op,p);
 });
 render(<CanonicalResearchSpace startAtTopics/>);
 fireEvent.click(await screen.findByRole("button",{name:"继续查找专题"}));
 const link=await screen.findByRole("button",{name:"同一时刻的潮位是多少？"});
 expect(bridge.call.mock.calls).toEqual([["documents_list",{include_research:true}],["documents_list",{include_research:true,cursor:"next"}]]);
 fireEvent.click(link);
 if(changed){
  expect(await screen.findByRole("alert",{name:"研究操作状态"})).toHaveTextContent("研究读取失败。所选文档的版本或内容已变化。未切换文档，请刷新列表后重新选择。");
  expect(screen.getByLabelText("研究问题")).toHaveValue("");
 }else{
  await waitFor(()=>expect(screen.getByLabelText("研究问题")).toHaveValue((current.editor_json as J).attrs.archeaxis_research.question));
  fireEvent.click(screen.getByRole("button",{name:"返回"}));
  expect(screen.getByRole("heading",{name:"专题研究"})).toHaveFocus();
 }
 expect(requests).toHaveLength(0);
});

it("historical research exposes an explicit top-level return to the current draft without saving",async()=>{
 const current=dto("doc_a","当前 V2",2), historical=dto("doc_a","旧 V1",1);
 docs.set("doc_a",current);
 bridge.call.mockImplementation((op:string,p:J)=>op==="document_version"?Promise.resolve(historical):original(op,p));
 render(<CanonicalResearchSpace/>);openResearchTools();fireEvent.click(await screen.findByRole("button",{name:"doc_a · 版本 2"}));
 await waitFor(()=>expect(screen.getByLabelText("研究问题")).toHaveValue("当前 V2"));
 editQuestion("保留尚未保存的问题");
 const stage=screen.getByRole("region",{name:"当前研究内容"});stage.scrollTop=240;
 const readHistory=screen.getByRole("button",{name:"读取研究历史"});readHistory.focus();fireEvent.click(readHistory);
 const heading=await screen.findByRole("heading",{name:"doc_a · 版本 1 · 只读"});
 expect(stage.scrollTop).toBe(0);expect(heading).toHaveFocus();
 expect(screen.getByRole("status",{name:"研究操作状态"})).toHaveTextContent("历史只读，当前草稿未替换。");
 const nav=screen.getByRole("navigation",{name:"历史研究导航"});
 const historicalPeer=screen.getByRole("complementary",{name:"只读文档"});
 expect(nav.parentElement).toBe(historicalPeer);
 expect(stage.parentElement).toBe(historicalPeer);
 expect(heading.parentElement).toBe(historicalPeer);
 expect(within(nav).getByRole("button",{name:"返回研究库"})).toBeVisible();
 expect(screen.getAllByRole("button",{name:"返回当前研究草稿"})).toHaveLength(1);
 expect(screen.queryByRole("button",{name:"回到当前研究草稿"})).not.toBeInTheDocument();
 fireEvent.click(within(nav).getByRole("button",{name:"返回当前研究草稿"}));
 expect(screen.getByLabelText("研究问题")).toHaveValue("保留尚未保存的问题");
 expect(screen.queryByRole("complementary",{name:"只读文档"})).not.toBeInTheDocument();
 expect(requests).toHaveLength(0);
});
it("drops a late topic and reloads a changed saved version instead of reusing the old clean buffer",async()=>{
 let release!: (value:DocumentDto)=>void;
 const summary=(doc:DocumentDto)=>({document_id:doc.document_id,version:doc.version,title:doc.title,content_sha256:doc.content_sha256,
  research_summary:{schema:"archeaxis.research/v1",question_preview:(doc.editor_json as J).attrs.archeaxis_research.question}});
 docs.set("doc_a",dto("doc_a","甲旧",1));
 docs.set("doc_b",dto("doc_b","乙",1));
 bridge.call.mockImplementation(async(op:string,p:J)=>{
  if(op==="documents_list")return {documents:[summary(docs.get("doc_a")!),summary(docs.get("doc_b")!)],next_cursor:null,snapshot_count:2};
  if(op==="document_get"&&p.document_id==="doc_b")return new Promise(resolve=>{release=resolve;});
  return original(op,p);
 });
 render(<CanonicalResearchSpace startAtTopics/>);
 fireEvent.click(await screen.findByRole("button",{name:"甲旧"}));
 await waitFor(()=>expect(screen.getByLabelText("研究问题")).toHaveValue("甲旧"));
 fireEvent.click(screen.getByRole("button",{name:"返回"}));
 const secondTopic=await screen.findByRole("button",{name:/^乙.*版本 1$/});
 expect(secondTopic.querySelector(".aaos-content-summary-copy")?.firstElementChild).toHaveTextContent("乙");
 fireEvent.click(secondTopic);
 fireEvent.click(screen.getByRole("button",{name:"返回"}));
 fireEvent.click(await screen.findByRole("button",{name:"甲旧"}));
 await act(async()=>release(docs.get("doc_b")!));
 expect(screen.getByLabelText("研究问题")).toHaveValue("甲旧");
 docs.set("doc_a",dto("doc_a","甲新",2));
 fireEvent.click(screen.getByRole("button",{name:"返回"}));
 fireEvent.click(await screen.findByRole("button",{name:"甲新"}));
 await waitFor(()=>expect(screen.getByLabelText("研究问题")).toHaveValue("甲新"));
 expect(requests).toHaveLength(0);
});

it("labels verified equal source names distinctly and keeps the selected full identity in diagnostics",async()=>{
 const records=[{source_id:"source_actual",source_revision:"b".repeat(64),sha256:"b".repeat(64),original_name:"同名.txt",imported_at:"fixture"},{source_id:"source_other",source_revision:"c".repeat(64),sha256:"c".repeat(64),original_name:"同名.txt",imported_at:"fixture"}];
 bridge.call.mockImplementation((op:string,p:J)=>op==="sources_list"?Promise.resolve({sources:records}):original(op,p));
 const view=render(<><CanonicalResearchSpace/><DiagnosticConsole/></>);await openA();selectPane("evidence");
 fireEvent.click(screen.getByRole("button",{name:"添加材料或待整理说明"}));
 const dialog=await screen.findByRole("dialog",{name:"选择研究引用"});
 const control=within(dialog).getByRole("combobox",{name:"引用原件"});
 const first=await within(control).findByRole("option",{name:"同名.txt · 同名原件 1"});
 const second=within(control).getByRole("option",{name:"同名.txt · 同名原件 2"});
 expect(first).toHaveValue("source_actual"); expect(second).toHaveValue("source_other");
 expect(control.textContent).not.toMatch(/b{10}|c{10}/);
 fireEvent.change(control,{target:{value:"source_other"}});
 fireEvent.click(within(dialog).getByRole("button",{name:"查看诊断：所选研究引用身份"}));
 expect(JSON.parse(view.container.querySelector(".diagnostic-console pre")!.textContent!)).toEqual({kind:"source",source_id:"source_other",sha256:"c".repeat(64),original_name:"同名.txt"});
 expect(requests).toHaveLength(0);
});


it("keeps same-name saved references distinct even before a source list is read, and opens only the fixed selected bytes",async()=>{
 const raw=new TextEncoder().encode("selected original");
 const sha=Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",raw))).map(n=>n.toString(16).padStart(2,"0")).join("");
 const research=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 research.materials=[{id:"a",note:"第一份",reference:{kind:"source",source_id:"original_a",sha256:"a".repeat(64)}},{id:"b",note:"第二份",reference:{kind:"source",source_id:"original_b",sha256:sha}}];
 const sources=[{source_id:"original_a",source_revision:"a".repeat(64),sha256:"a".repeat(64),original_name:"同名.txt",imported_at:"fixture"},{source_id:"original_b",source_revision:sha,sha256:sha,original_name:"同名.txt",imported_at:"fixture"}];
 let distinctNames=false;
 const currentSources=()=>distinctNames?[{...sources[0],original_name:"另一份原件.txt"},sources[1]]:sources;
 bridge.call.mockImplementation((op:string,p:J)=>op==="sources_list"?Promise.resolve({sources:currentSources()}):op==="source_original"?Promise.resolve({source_id:p.source_id,name:"同名.txt",media_type:"text/plain",sha256:sha,content_base64:btoa(String.fromCharCode(...raw))}):original(op,p));
 render(<CanonicalResearchSpace/>);await openA();selectPane("evidence");
 const sidebar=screen.getByRole("complementary",{name:"相关资料"});
 expect(within(sidebar).getByRole("button",{name:"定位相关材料 1"})).toHaveTextContent("名称待核 · 固定原件 1");
 expect(within(sidebar).getByRole("button",{name:"定位相关材料 2"})).toHaveTextContent("名称待核 · 固定原件 2");
 fireEvent.click(screen.getByRole("button",{name:"添加材料或待整理说明"}));
 const dialog=await screen.findByRole("dialog",{name:"选择研究引用"});
 await within(dialog).findByRole("option",{name:"同名.txt · 同名原件 2"});
 fireEvent.click(within(dialog).getByRole("button",{name:"取消引用选择"}));
 expect(within(sidebar).getByRole("button",{name:"定位相关材料 1"})).toHaveTextContent("同名.txt · 同名原件 1");
 expect(within(sidebar).getByRole("button",{name:"定位相关材料 2"})).toHaveTextContent("同名.txt · 同名原件 2");
 fireEvent.click(within(sidebar).getByRole("button",{name:"定位相关材料 2"}));
 fireEvent.click(screen.getByRole("button",{name:"读取校验原件"}));
 const preview=await screen.findByRole("region",{name:"已读取并核对指纹的原件"});
 expect(preview).toHaveTextContent("同名.txt · 同名原件 2");
 expect(preview).toHaveTextContent("selected original");
 fireEvent.click(screen.getByRole("button",{name:"关闭原件预览"}));
 distinctNames=true;
 fireEvent.click(screen.getByRole("button",{name:"添加材料或待整理说明"}));
 const refresh=await screen.findByRole("dialog",{name:"选择研究引用"});
 await within(refresh).findByRole("option",{name:"另一份原件.txt"});
 fireEvent.click(within(refresh).getByRole("button",{name:"取消引用选择"}));
 expect(within(sidebar).getByRole("button",{name:"定位相关材料 1"})).toHaveTextContent("另一份原件.txt");
 expect(within(sidebar).getByRole("button",{name:"定位相关材料 2"})).toHaveTextContent("同名.txt");
 expect(within(sidebar).getByRole("button",{name:"定位相关材料 2"})).not.toHaveTextContent(/固定原件 2|同名原件 2/);
 expect(bridge.call.mock.calls.filter(([op])=>op==="source_original")).toEqual([["source_original",{source_id:"original_b"}]]);
 expect(requests).toHaveLength(0);
});

it("refuses ambiguous same-id different-revision source choices and requires a fresh list before binding",async()=>{
 const a={source_id:"source_actual",source_revision:"b".repeat(64),sha256:"b".repeat(64),original_name:"同名.txt",imported_at:"fixture"};
 const stale={...a,source_revision:"c".repeat(64),sha256:"c".repeat(64)};
 let count=0;bridge.call.mockImplementation((op:string,p:J)=>op==="sources_list"?Promise.resolve({sources:++count===1?[a,stale]:[a]}):original(op,p));
 render(<CanonicalResearchSpace/>);await openA();selectPane("evidence");
 fireEvent.click(screen.getByRole("button",{name:"添加材料或待整理说明"}));
 const dialog=await screen.findByRole("dialog",{name:"选择研究引用"}),selection=within(dialog).getByRole("combobox",{name:"引用原件"});
 expect(await within(dialog).findByRole("alert")).toHaveTextContent("来源列表读取或身份核对失败");
 expect(selection).toBeDisabled();
 expect(within(selection).queryByRole("option",{name:/同名.txt/})).toBeNull();
 expect(within(dialog).getByRole("button",{name:"添加所选引用"})).toBeDisabled();
 fireEvent.click(within(dialog).getByRole("button",{name:"重新读取来源列表"}));
 await within(selection).findByRole("option",{name:"同名.txt"});
 fireEvent.change(selection,{target:{value:"source_actual"}});
 fireEvent.change(selection,{target:{value:""}});
 expect(within(dialog).getByRole("button",{name:"添加所选引用"})).toBeDisabled();
 fireEvent.change(selection,{target:{value:"source_actual"}});
 fireEvent.click(within(dialog).getByRole("button",{name:"添加所选引用"}));
 await save();
 expect(requests[0].body.editor_json.attrs.archeaxis_research.materials[0].reference).toEqual({kind:"source",source_id:a.source_id,sha256:a.sha256});
});

it("does not reuse a prior source list after a failed later picker read or an obsolete failure",async()=>{
 let count=0, rejectLate!:(reason:unknown)=>void;
 bridge.call.mockImplementation((op:string,p:J)=>op==="sources_list"?
  (++count===1?original(op,p):count===2?new Promise((_,reject)=>{rejectLate=reject;}):Promise.reject(Error("unavailable")))
  :original(op,p));
 render(<CanonicalResearchSpace/>);await openA();selectPane("evidence");
 const add=screen.getByRole("button",{name:"添加材料或待整理说明"});
 fireEvent.click(add);let dialog=await screen.findByRole("dialog",{name:"选择研究引用"});
 await within(dialog).findByRole("option",{name:"真实来源.txt"});
 fireEvent.click(within(dialog).getByRole("button",{name:"取消引用选择"}));
 fireEvent.click(add);dialog=await screen.findByRole("dialog",{name:"选择研究引用"});
 expect(within(dialog).getByRole("combobox",{name:"引用原件"})).toBeDisabled();
 expect(within(dialog).queryByRole("option",{name:"真实来源.txt"})).toBeNull();
 fireEvent.click(within(dialog).getByRole("button",{name:"取消引用选择"}));
 fireEvent.click(add);dialog=await screen.findByRole("dialog",{name:"选择研究引用"});
 await within(dialog).findByRole("alert");
 await act(async()=>rejectLate(Error("late failure")));
 expect(within(dialog).getByRole("combobox",{name:"引用原件"})).toBeDisabled();
 expect(within(dialog).queryByRole("option",{name:"真实来源.txt"})).toBeNull();
 expect(within(dialog).getByRole("button",{name:"添加所选引用"})).toBeDisabled();
 expect(requests).toHaveLength(0);
});


it("keeps a previously saved pinned source after a rejected list and never migrates it to a same-id newer hash",async()=>{
 const raw=new TextEncoder().encode("exact old original");
 const sha=Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",raw))).map(n=>n.toString(16).padStart(2,"0")).join("");
 const a={source_id:"source_actual",source_revision:sha,sha256:sha,original_name:"同名.txt",imported_at:"fixture"};
 const newer={...a,source_revision:"c".repeat(64),sha256:"c".repeat(64)};
 const research=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 research.materials=[{id:"old_material",note:"已保存的固定来源",reference:{kind:"source",source_id:a.source_id,sha256:sha}}];
 const saved=structuredClone(research);
 let latest=false;
 bridge.call.mockImplementation((op:string,p:J)=>op==="sources_list"?Promise.resolve({sources:[a,newer]}):
 op==="source_original"?Promise.resolve(latest?{source_id:a.source_id,name:a.original_name,media_type:"text/plain",sha256:newer.sha256,content_base64:btoa("different")}:{source_id:a.source_id,name:a.original_name,media_type:"text/plain",sha256:sha,content_base64:btoa(String.fromCharCode(...raw))}):original(op,p));
 render(<CanonicalResearchSpace/>);await openA();selectPane("evidence");
 fireEvent.click(screen.getByRole("button",{name:"添加材料或待整理说明"}));
 const dialog=await screen.findByRole("dialog",{name:"选择研究引用"});await within(dialog).findByRole("alert");
 fireEvent.click(within(dialog).getByRole("button",{name:"取消引用选择"}));
 fireEvent.click(screen.getByRole("button",{name:"读取校验原件"}));
 expect(await screen.findByText("exact old original")).toBeVisible();
 expect(requests).toHaveLength(0);
 fireEvent.click(screen.getByRole("button",{name:"关闭原件预览"}));latest=true;
 fireEvent.click(screen.getByRole("button",{name:"读取校验原件"}));
 expect(await screen.findByRole("alert",{name:"研究操作状态"})).toHaveTextContent("原件读取或内容指纹核对失败");
 expect(screen.queryByText("different")).toBeNull();
 expect((docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research).toEqual(saved);
 expect(requests).toHaveLength(0);
});


async function fixedEvidenceRetryFixture(){
 const hashes=async(text:string)=>Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",new TextEncoder().encode(text)))).map(v=>v.toString(16).padStart(2,"0")).join("");
 const refs=await Promise.all(["claim","a","b"].map(async(id)=>({id,source_id:"retry_"+id,name:id+".txt",text:"verified "+id,sha256:await hashes("verified "+id)})));
 const research=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 research.materials=refs.map(r=>({id:r.id,note:r.id,reference:{kind:"source",source_id:r.source_id,sha256:r.sha256}}));
 const envelope=(id:string)=>{const r=refs.find(r=>r.source_id===id)!;return {source_id:id,name:r.name,media_type:"text/plain",sha256:r.sha256,content_base64:btoa(r.text)};};
 const originalSource=original;
 const setup=(read:(id:string)=>Promise<unknown>)=>bridge.call.mockImplementation((op:string,p:J)=>op==="source_get"?Promise.resolve(envelope(p.source_id)):op==="source_original"?read(p.source_id):originalSource(op,p));
 return {envelope,setup,research};
}

it("localizes original failure to its fixed evidence, does not mark it read, and clears only its own recovered notice",async()=>{
 const {envelope,setup,research}=await fixedEvidenceRetryFixture();
 const saved=structuredClone(research);let fail=true;
 setup(async id=>{if(id==="retry_a"&&fail)throw Error("source temporarily unavailable");return envelope(id);});
 render(<CanonicalResearchSpace/>);await openA();
 const orbit=within(screen.getByRole("region",{name:"固定原件与来源对照"}));
 fireEvent.click(orbit.getByRole("button",{name:"打开来源 1 原文"}));
 await orbit.findByText("原件暂未打开");
 expect(orbit.queryByRole("checkbox")).toBeNull();
 expect(screen.queryByRole("region",{name:"已读取并核对指纹的原件"})).toBeNull();
 expect(screen.getByRole("alert",{name:"研究操作状态"})).toHaveTextContent("原件读取或内容指纹核对失败");
 fireEvent.click(orbit.getByRole("button",{name:"打开来源 2 原文"}));
 await screen.findByText("verified b");
 expect(orbit.getByText("原件暂未打开")).toBeVisible();
 expect(screen.getByRole("alert",{name:"研究操作状态"})).toHaveTextContent("原件读取或内容指纹核对失败");
 expect(orbit.getAllByRole("checkbox")).toHaveLength(1);
 expect(orbit.getByRole("checkbox")).not.toBeChecked();
 fail=false;fireEvent.click(orbit.getByRole("button",{name:"重试来源 1 原文"}));
 await screen.findByText("verified a");
 expect(orbit.queryByText("原件暂未打开")).toBeNull();
 expect(screen.queryByRole("alert",{name:"研究操作状态"})).toBeNull();
 expect(screen.getByRole("status",{name:"研究操作状态"})).toHaveTextContent("原件已重新读取并核对指纹；仍需人工核对内容。");
 expect(orbit.getAllByRole("checkbox")).toHaveLength(2);
 for(const check of orbit.getAllByRole("checkbox"))expect(check).not.toBeChecked();
 expect(research).toEqual(saved);expect(requests).toHaveLength(0);
});

it("a fixed-source retry cannot acknowledge an independent newer operation failure",async()=>{
 const {envelope,setup}=await fixedEvidenceRetryFixture();
 let fail=true,finish!:(v:unknown)=>void;
 setup(async id=>{if(id==="retry_a"){if(fail)throw Error("source temporarily unavailable");return new Promise(resolve=>{finish=resolve;});}return envelope(id);});
 render(<CanonicalResearchSpace/>);await openA();
 const orbit=within(screen.getByRole("region",{name:"固定原件与来源对照"}));
 fireEvent.click(orbit.getByRole("button",{name:"打开来源 1 原文"}));await orbit.findByText("原件暂未打开");
 fail=false;fireEvent.click(orbit.getByRole("button",{name:"重试来源 1 原文"}));
 openResearchTools();fireEvent.change(screen.getByLabelText("研究历史版本"),{target:{value:"0"}});
 fireEvent.click(screen.getByRole("button",{name:"读取研究历史"}));
 expect(screen.getByRole("alert",{name:"研究操作状态"})).toHaveTextContent("请输入已有的正整数历史版本");
 await act(async()=>finish(envelope("retry_a")));
 await screen.findByText("verified a");
 expect(orbit.queryByText("原件暂未打开")).toBeNull();
 expect(screen.getByRole("alert",{name:"研究操作状态"})).toHaveTextContent("请输入已有的正整数历史版本");
 expect(requests).toHaveLength(0);
});

it("late failure from an abandoned original never steals a newer verified preview or creates a retry marker",async()=>{
 const {envelope,setup}=await fixedEvidenceRetryFixture();
 let rejectLate!:(v:unknown)=>void;
 setup(async id=>id==="retry_b"?new Promise((_,reject)=>{rejectLate=reject;}):envelope(id));
 render(<CanonicalResearchSpace/>);await openA();
 const orbit=within(screen.getByRole("region",{name:"固定原件与来源对照"}));
 fireEvent.click(orbit.getByRole("button",{name:"打开来源 2 原文"}));
 fireEvent.click(orbit.getByRole("button",{name:"打开来源 1 原文"}));await screen.findByText("verified a");
 await act(async()=>rejectLate(Error("late original failure")));
 expect(screen.getByText("verified a")).toBeVisible();
 expect(orbit.queryByText("原件暂未打开")).toBeNull();
 expect(screen.queryByRole("alert",{name:"研究操作状态"})).toBeNull();
 expect(orbit.getAllByRole("checkbox")).toHaveLength(1);
 expect(orbit.getByRole("checkbox")).not.toBeChecked();
 expect(requests).toHaveLength(0);
});

import {futureHostFixture,HOST_FIXTURE_SCOPE} from "../test/futureHostFixture";
it("binds saved research slots to their specific tasks and never to an unsaved draft",async()=>{
 const h=await futureHostFixture();render(h.wrap(<CanonicalResearchSpace futureHostActive/>));await openA();
 const assert=(n:number,anchor:string)=>{
  const recent=h.spy.mock.calls.slice(-n);expect(recent).toHaveLength(n);expect(recent.every(([,c])=>c.anchor===anchor&&c.object?.id==="doc_a"&&c.object.version.state==="fixed"&&c.objectScope?.workspaceId===HOST_FIXTURE_SCOPE.workspaceId)).toBe(true);
  expect(h.spy.mock.results.slice(-n).every(r=>r.value?.authorized===false&&r.value?.renderSlot===false)).toBe(true);
 };
 selectPane("overview");assert(1,"research.publicLookup");
 h.spy.mockClear();selectPane("evidence");assert(2,"research.evidence");
 expect(screen.getByRole("region",{name:"材料与原文"})).toHaveAttribute("data-research-slot","literature-evidence");
 expect(h.spy.mock.calls.map(([slot])=>slot)).toContain("research.reviewProtocol");
 h.spy.mockClear();selectPane("notes");expect(h.spy).not.toHaveBeenCalled();
 h.spy.mockClear();selectPane("methods");assert(1,"research.notes");
 expect(screen.getByRole("region",{name:"方法与数据分析"})).toHaveAttribute("data-research-slot","analysis-methods");
 expect(h.spy.mock.calls.every(([slot])=>slot==="research.methodRecord")).toBe(true);
 h.spy.mockClear();selectPane("experiments");assert(1,"research.notes");
 expect(screen.getByRole("region",{name:"实验记录与仿真结果"})).toHaveAttribute("data-research-slot","experiment-results");
 expect(h.spy.mock.calls.every(([slot])=>slot==="research.simulationAdapter")).toBe(true);
 h.spy.mockClear();selectPane("conversation");assert(4,"research.tools");
 selectPane("overview");h.spy.mockClear();editQuestion("仅本地草稿");expect(h.spy).not.toHaveBeenCalled();expect(requests).toHaveLength(0);expect(h.call).toHaveBeenCalledTimes(1);
});


it("keeps the real draft and operation status in the independent research action bar across material focus, never in moving content",async()=>{
 const saved=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 saved.materials=[
   {id:"p05_first",note:"原材料说明",reference:{kind:"document",document_id:"doc_b",version:1}},
   {id:"p05_second",note:"第二材料说明",reference:{kind:"document",document_id:"doc_b",version:2}}
 ];
 render(<CanonicalResearchSpace/>);await openA();
 const stage=screen.getByRole("region",{name:"当前研究内容"});
 const current=screen.getByRole("status",{name:"研究草稿状态"}),notice=screen.getByRole("status",{name:"研究操作状态"});
 expect(stage).not.toContainElement(current);expect(stage).not.toContainElement(notice);
 const bar=screen.getByLabelText("研究状态与操作");
 expect(bar).toContainElement(current);expect(bar).toContainElement(notice);
 const saveButton=screen.getByRole("button",{name:"保存研究草稿"});
 expect(bar).toContainElement(saveButton);
 editQuestion("完整长问题"+"核对两份证据。".repeat(40)+"问题末尾");
 selectPane("evidence");
 expect(screen.getByRole("region",{name:"当前研究问题"})).toBeVisible();
 const second=screen.getByRole("button",{name:"材料 2 · 选择对照"});
 fireEvent.click(second);fireEvent.change(screen.getByRole("textbox",{name:"材料说明 2"}),{target:{value:"未保存第二材料"}});
 stage.scrollTop=300;
 expect(screen.getByRole("status",{name:"研究草稿状态"})).toBe(current);
 expect(current).toHaveTextContent("草稿有未保存修改");expect(bar).toBeVisible();
 expect(saveButton).toBeEnabled();expect(screen.getByRole("button",{name:"删除材料 2"})).toBeEnabled();
 selectPane("overview");expect(screen.getByRole("textbox",{name:"研究问题"})).toHaveValue("完整长问题"+"核对两份证据。".repeat(40)+"问题末尾");
 selectPane("evidence");expect(screen.getByRole("textbox",{name:"材料说明 2"})).toHaveValue("未保存第二材料");
 expect(requests).toHaveLength(0);
});


it("shows a literal complete question lead before repeated evidence, and explicitly labels a clipped very-long unpunctuated lead",async()=>{
 render(<CanonicalResearchSpace/>);await openA();
 const question=screen.getByRole("textbox",{name:"研究问题"});
 const long="两份独立原始证据的结论为什么不同？\n"+"完整证据需要人工核对。".repeat(36)+"不可丢失的结论尾部🙂";
 editQuestion(long);selectPane("evidence");
 let summary=screen.getByRole("region",{name:"当前研究问题"});
 expect(summary).not.toHaveTextContent("完整证据需要人工核对");
 expect(within(summary).getByText("原文开头")).toBeVisible();
 expect(within(summary).getByText("两份独立原始证据的结论为什么不同？",{exact:true})).toBeVisible();
 expect(summary).toHaveTextContent("未保存问题草稿");
 fireEvent.click(within(summary).getByRole("button",{name:"查看完整问题"}));
 expect(question).toHaveValue(long);
 const withoutPunctuation="长问题".repeat(50)+"独立尾部🙂";
 editQuestion(withoutPunctuation);selectPane("evidence");
 summary=screen.getByRole("region",{name:"当前研究问题"});
 expect(within(summary).getByText("原文开头")).toBeVisible();
 expect(summary.querySelector(".research-question-context-text")).toHaveTextContent("…");
 fireEvent.click(within(summary).getByRole("button",{name:"查看完整问题"}));expect(question).toHaveValue(withoutPunctuation);
 expect(requests).toHaveLength(0);
});

it("keeps pending fixed-source names explicit and distinct in the same related rows, resolving only from exact read name identities",async()=>{
 const research=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 research.materials=[
  {id:"pending_a",note:"第一材料",reference:{kind:"source",source_id:"source_pending_a",sha256:"a".repeat(64)}},
  {id:"pending_b",note:"第二材料",reference:{kind:"source",source_id:"source_pending_b",sha256:"b".repeat(64)}}
 ];
 const list=[
  {source_id:"source_pending_a",source_revision:"a".repeat(64),sha256:"a".repeat(64),original_name:"已读固定A.txt",imported_at:"fixture"},
  {source_id:"source_pending_b",source_revision:"c".repeat(64),sha256:"c".repeat(64),original_name:"不同版本不可借名.txt",imported_at:"fixture"}
 ];
 bridge.call.mockImplementation((op:string,p:J)=>op==="sources_list"?Promise.resolve({sources:list}):original(op,p));
 render(<CanonicalResearchSpace/>);await openA();selectPane("evidence");
 const sidebar=screen.getByRole("complementary",{name:"相关资料"}),entry=within(sidebar).getByLabelText("固定资料入口");
 const first=within(sidebar).getByRole("button",{name:"定位相关材料 1"}),second=within(sidebar).getByRole("button",{name:"定位相关材料 2"});
 const firstName=first.children[2],secondName=second.children[2];
 expect(firstName).toHaveAttribute("data-source-name-pending","true");expect(firstName).toHaveTextContent("名称待核 · 固定原件 1");
 expect(secondName).toHaveAttribute("data-source-name-pending","true");expect(secondName).toHaveTextContent("名称待核 · 固定原件 2");
 expect(entry.querySelector(".research-fixed-source-name")).toHaveAttribute("data-source-name-pending","true");
 for(const row of [first,second])expect(Array.from(row.children).map(node=>node.className)).toEqual(["research-related-label","research-related-note","research-related-source","research-related-location"]);
 expect(bridge.call.mock.calls.filter(([op])=>op==="source_original")).toHaveLength(0);
 fireEvent.click(screen.getByRole("button",{name:"添加材料或待整理说明"}));
 const dialog=await screen.findByRole("dialog",{name:"选择研究引用"});
 await within(dialog).findByRole("option",{name:"已读固定A.txt"});
 fireEvent.click(within(dialog).getByRole("button",{name:"取消引用选择"}));
 expect(firstName).not.toHaveAttribute("data-source-name-pending");expect(firstName).toHaveTextContent("已读固定A.txt");
 expect(secondName).toHaveAttribute("data-source-name-pending","true");expect(secondName).not.toHaveTextContent("不同版本不可借名.txt");
 expect(entry.querySelector(".research-fixed-source-name")).not.toHaveAttribute("data-source-name-pending");
 fireEvent.click(second);expect(second).toHaveAttribute("aria-pressed","true");
 expect(entry.querySelector(".research-fixed-source-name")).toHaveAttribute("data-source-name-pending","true");
 expect(entry).toHaveTextContent("名称待核 · 固定原件 2");
 expect(requests).toHaveLength(0);expect(bridge.call.mock.calls.filter(([op])=>op==="source_original")).toHaveLength(0);
});

it("puts the single editable research question before saved evidence without changing its ownership, focus or fixed reads",async()=>{
 const {envelope,setup,research}=await fixedEvidenceRetryFixture();
 const stored=structuredClone(research);
 setup(async id=>envelope(id));
 render(<CanonicalResearchSpace/>);await openA();
 const stage=screen.getByRole("region",{name:"当前研究内容"});
 const question=within(stage).getByRole("textbox",{name:"研究问题"});
 const fixed=within(stage).getByRole("region",{name:"固定原件与来源对照"});
 expect(within(stage).getAllByRole("textbox",{name:"研究问题"})).toHaveLength(1);
 expect(question).toBeVisible();expect(question).toHaveValue("A");
 expect(question.compareDocumentPosition(fixed)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(bridge.call.mock.calls.filter(([op])=>op==="source_original")).toHaveLength(0);
 fireEvent.click(within(fixed).getByRole("button",{name:"修订记录"}));
 expect(question).toHaveFocus();
 fireEvent.change(question,{target:{value:"核对两份固定证据的真实问题。"}});
 selectPane("evidence");expect(question).not.toBeVisible();
 const context=screen.getByRole("region",{name:"当前研究问题"});
 expect(context).toHaveTextContent("核对两份固定证据的真实问题。");
 fireEvent.click(within(context).getByRole("button",{name:"查看完整问题"}));
 expect(within(stage).getByRole("textbox",{name:"研究问题"})).toBe(question);
 expect(question).toHaveValue("核对两份固定证据的真实问题。");
 await waitFor(()=>expect(question.closest("[data-research-pane=overview]")).toHaveFocus());
 const fixedAgain=within(stage).getByRole("region",{name:"固定原件与来源对照"});
 expect(question.compareDocumentPosition(fixedAgain)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 fireEvent.click(within(fixedAgain).getByRole("button",{name:"打开来源 1 原文"}));
 await screen.findByText("verified a");
 expect(question).toHaveValue("核对两份固定证据的真实问题。");
 expect(bridge.call.mock.calls.filter(([op])=>op==="source_original")).toHaveLength(1);
 expect(research).toEqual(stored);expect(requests).toHaveLength(0);
});

it("offers optional research analysis of the exact fixed document block, without a model call on read",async()=>{
 const research=(docs.get("doc_a")!.editor_json as J).attrs.archeaxis_research as ResearchValue;
 research.materials=[{id:"fixed_evidence",note:"证据材料",reference:{kind:"document",document_id:"doc_b",version:2,block_id:"block_doc_b"}}];
 render(<CanonicalResearchSpace/>);await openA();selectPane("conversation");
 fireEvent.change(screen.getByLabelText("研究对话的固定文档"),{target:{value:"fixed_evidence"}});
 fireEvent.click(screen.getByText("读取固定版本以对话"));
 const disclosure=await screen.findByText("围绕此证据进行科研分析");fireEvent.click(disclosure);
 const panel=screen.getByLabelText("固定版本科研分析");
 expect(within(panel).getByLabelText("材料问答选区")).toHaveValue("body");
 expect(bridge.call.mock.calls.filter(c=>c[0]==="material_question"||c[0]==="model_configuration_resolve")).toHaveLength(0);
 expect(requests).toHaveLength(0);
});

it.each([["complete",2,null,true],["partial count",4,null,false],["paged",2,"next",false],["failure",2,null,false]] as const)("P05 compacts only confirmed complete unselected research directory: %s",async(name,count,cursor,compact)=>{
 const summaries=[...docs.values()].map(row=>({...row,research_summary:{schema:"archeaxis.research/v1",question_preview:"合成研究"}}));
 bridge.call.mockImplementation(async(op,p)=>op==="documents_list"?name==="failure"?Promise.reject(Error("offline")):{documents:summaries,snapshot_count:count,next_cursor:cursor}:original(op,p));
 const view=render(<CanonicalResearchSpace startAtTopics/>);const region=view.container.querySelector(".sideglass-research-library")!;
 if(name==="failure")await screen.findByText("文档列表读取失败。");else await screen.findByRole("heading",{name:"研究成果"});
 await waitFor(()=>expect(region.hasAttribute("data-compact-directory")).toBe(compact));
 if(cursor)expect(screen.getByRole("button",{name:"继续查找专题"})).toBeVisible();
});

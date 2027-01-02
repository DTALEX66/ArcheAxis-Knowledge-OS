import { surfaceCommands } from "../presentation/contextActions";
import {chooseRadix} from "../test/chooseRadix";
import { StrictMode } from "react";
import { webcrypto } from "node:crypto";
import { act,fireEvent,render,renderHook,screen,waitFor,cleanup,within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { CanonicalExchangeSpace } from "../spaces/CanonicalExchangeSpace";
import { coreCommand } from "../api/core";
import { downloadBytes } from "../presentation/exchangeProof";
import { resetDiagnostics, useDiagnostics } from "../presentation/diagnostics";
import { directoryFixture, ORIGINAL_TEST_SCOPE } from "../test/originalDirectoryFixture";
vi.mock("../api/core",()=>({coreCommand:vi.fn()}));
vi.mock("../presentation/exchangeProof",async importOriginal=>({...await importOriginal<typeof import("../presentation/exchangeProof")>(),downloadBytes:vi.fn()}));
vi.mock("../components/FolderIngest",()=>({FolderIngest:({onOpenSource}:{onOpenSource:(s:string,j?:string,revision?:string)=>void})=><button onClick={()=>onOpenSource("source-1","job-old-77",sha)}>定位批量结果</button>}));
vi.mock("../components/JobContent",()=>({JobContent:({sourceId,pinnedJobId}:{sourceId:string;pinnedJobId?:string})=><p>真实作业入口 {sourceId} / {pinnedJobId??"latest"}</p>}));
vi.mock("../spaces/CanonicalTeachingSpace",()=>({CanonicalTeachingSpace:()=> <label>保留交换会话<input aria-label="交换会话草稿"/></label>}));
const bytes=new TextEncoder().encode("原字节");let sha:string;
const source=()=>({source_id:"source-1",source_revision:sha,sha256:sha,original_name:"原件.txt",imported_at:"now"});
const doc=(id="doc-1")=>({document_id:id,version:1,title:"普通笔记",source_id:null,source_revision:null,content_sha256:"a".repeat(64),editor_json:{type:"doc",content:[]},text_projection:"正文",blocks:[]});
const empty={documents:[],next_cursor:null,snapshot_count:0};
let implementation:(op:string,payload?:Record<string,unknown>)=>Promise<unknown>;
let currentScope={...ORIGINAL_TEST_SCOPE};
let rejectScope=false;
beforeEach(async()=>{currentScope={...ORIGINAL_TEST_SCOPE};rejectScope=false;resetDiagnostics();vi.stubGlobal("crypto",webcrypto);sha=Buffer.from(await webcrypto.subtle.digest("SHA-256",bytes)).toString("hex");implementation=async(op)=>{if(op==="source_get")return source();if(op==="sources_list")return {sources:[source()]};if(op==="documents_list")return empty;if(op==="source_original")return {...source(),name:"原件.txt",media_type:"text/plain",content_base64:Buffer.from(bytes).toString("base64")};if(op==="document_get")return doc();throw new Error(op);};vi.mocked(coreCommand).mockImplementation(async(op,p)=>{
 if(op==="ui_state_read"){if(rejectScope)throw new Error("scope offline");return currentScope as never;}
 if(op==="personal_resources_query")return directoryFixture((await implementation("sources_list",p) as {sources:ReturnType<typeof source>[]}).sources,p) as never;
 return implementation(op,p) as never;
});});
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.clearAllMocks();});
// Native disclosure is the real UI entrance, not a synthetic shortcut to a hidden button.
function reveal(element:HTMLElement){
 const details=element.closest("details") as HTMLDetailsElement;
 expect(details).toBeInTheDocument();
 if(!details.open){expect(element).not.toBeVisible();fireEvent.click(details.querySelector("summary")!);}
 expect(details.open).toBe(true);expect(element).toBeVisible();
 return element;
}
describe("page16 distinct exchange workflow (SIMULATED Core)",()=>{
 it("collapses the unused source detail only after a verified empty catalog, then restores it when sources appear",async()=>{
   let catalog:ReturnType<typeof source>[]=[];const normal=implementation;
   implementation=async(op,p)=>op==="sources_list"?{sources:catalog}:normal(op,p);
   render(<CanonicalExchangeSpace/>);await screen.findByText("还没有原件，请先导入资料。");
   const detail=screen.getByLabelText("原件及转换详情");
   expect(detail).not.toBeVisible();
   expect(detail).not.toHaveAttribute("data-detail-state");
   expect(detail.parentElement).toHaveAttribute("data-catalog-empty","true");
   expect(screen.getByLabelText("导入原件",{exact:true})).toBeEnabled();
   catalog=[source()];fireEvent.click(screen.getByRole("button",{name:"刷新原件目录"}));
   await screen.findByRole("button",{name:/原件.txt/});
   expect(detail).toBeVisible();expect(detail.parentElement).not.toHaveAttribute("data-catalog-empty");
   expect(detail).toHaveAttribute("data-detail-state","waiting");
   expect(within(detail).getByRole("heading",{name:"选择一份原件"})).toBeVisible();
   expect(vi.mocked(coreCommand).mock.calls.some(([op])=>op==="source_get"||op==="source_original")).toBe(false);
   fireEvent.click(screen.getByRole("button",{name:/原件.txt/}));
   await screen.findByRole("heading",{name:"原件.txt"});expect(detail).toBeVisible();expect(detail).not.toHaveAttribute("data-detail-state");
 });
 it("preserves source identity lookup and a visible diagnostic state when an empty catalog lookup fails",async()=>{
   const normal=implementation;implementation=async(op,p)=>op==="sources_list"?{sources:[]}:op==="source_get"?Promise.reject(new Error("missing")):normal(op,p);
   render(<CanonicalExchangeSpace/>);await screen.findByText("还没有原件，请先导入资料。");
   const detail=screen.getByLabelText("原件及转换详情");expect(detail).not.toBeVisible();
   fireEvent.change(reveal(screen.getByLabelText("按原件编号定位")),{target:{value:"unknown-source"}});
   fireEvent.click(screen.getByRole("button",{name:"读取所选原件"}));
   await screen.findByRole("alert");expect(detail).toBeVisible();
   expect(detail).not.toHaveAttribute("data-detail-state");
   expect(detail.parentElement).not.toHaveAttribute("data-catalog-empty");
 });

 it("imports one ordinary file through page16 and continues with the exact verified source identity",async()=>{
  const read=vi.fn(),normal=implementation;implementation=async(op,p)=>op==="source_import"?{source_id:"source-1",sha256:sha,duplicate:false}:normal(op,p);
  render(<CanonicalExchangeSpace onReadSource={read}/>);
  const file=new File([bytes],"原件.txt",{type:"text/plain"});Object.defineProperty(file,"arrayBuffer",{value:async()=>bytes.slice().buffer});
  fireEvent.change(screen.getByLabelText("导入原件",{exact:true}),{target:{files:[file]}});
  fireEvent.click(await screen.findByRole("button",{name:"查看文件与解析结果"}));
  fireEvent.click(await screen.findByRole("button",{name:"阅读此原件与整理知识候选"}));
  expect(read).toHaveBeenCalledWith({source_id:"source-1",source_revision:sha,sha256:sha,job_id:undefined});
  expect(coreCommand).toHaveBeenCalledWith("source_get",{source_id:"source-1"});
  expect(vi.mocked(coreCommand).mock.calls.filter(([op])=>op==="source_import")).toEqual([["source_import",{body:{name:"原件.txt",content_base64:Buffer.from(bytes).toString("base64")}}]]);
  expect(vi.mocked(coreCommand).mock.calls.some(([op])=>op==="job_enqueue")).toBe(false);
  expect(screen.getByText("查看说明")).toBeInTheDocument();
 });
 it("SIMULATED: keeps both exact-ID disclosures optional, keyboard-reachable and refreshes only the selected catalog without losing its fixed selection or the other draft",async()=>{
   const user=userEvent.setup(), normal=implementation;
   implementation=async(op,p)=>op==="documents_list"?{documents:[doc()],next_cursor:null,snapshot_count:1}:op==="document_get"&&p?.document_id==="missing-doc"?Promise.reject(Object.assign(new Error("unknown"),{status:404})):normal(op,p);
   render(<CanonicalExchangeSpace/>);
   await screen.findByRole("button",{name:"原件.txt"});
   const sourceInput=screen.getByLabelText("按原件编号定位");
   expect(sourceInput).not.toBeVisible();
   const sourceSummary=screen.getByText("按编号定位原件（高级）",{selector:"summary"});
   await user.click(sourceSummary);sourceSummary.focus();expect(sourceSummary).toHaveFocus();
   await user.tab();expect(sourceInput).toHaveFocus();
   await user.type(sourceInput,"source-1");await user.keyboard("{Enter}");
   await screen.findByRole("heading",{name:"原件.txt"});
   expect(coreCommand).toHaveBeenCalledWith("source_get",{source_id:"source-1"});
   const calls=(operation:string)=>vi.mocked(coreCommand).mock.calls.filter(([op])=>op===operation).length;
   const docBefore=calls("documents_list"), sourceBefore=calls("personal_resources_query");
   await user.click(screen.getByRole("button",{name:"刷新原件目录"}));
   await waitFor(()=>expect(calls("personal_resources_query")).toBe(sourceBefore+1));
   expect(calls("documents_list")).toBe(docBefore);
   expect(screen.getByRole("heading",{name:"原件.txt"})).toBeVisible();
   await user.click(screen.getByRole("button",{name:"文档导出"}));
   const documentInput=screen.getByLabelText("按文档编号定位");
   expect(documentInput).not.toBeVisible();
   const documentSummary=screen.getByText("按编号定位文档（高级）",{selector:"summary"});
   await user.click(documentSummary);documentSummary.focus();expect(documentSummary).toHaveFocus();
   await user.tab();expect(documentInput).toHaveFocus();
   await user.type(documentInput,"doc-1");await user.keyboard("{Enter}");
   await screen.findByRole("heading",{name:"普通笔记"});
   expect(coreCommand).toHaveBeenCalledWith("document_get",{document_id:"doc-1"});
   const sourcesAfter=calls("personal_resources_query"), docsAfter=calls("documents_list");
   const docRefresh=screen.getByRole("button",{name:"刷新文档目录"});
   await user.click(docRefresh);await waitFor(()=>expect(docRefresh).toBeEnabled());
   expect(calls("documents_list")).toBe(docsAfter+1);expect(calls("personal_resources_query")).toBe(sourcesAfter);
   expect(screen.getByText(/已保存第 1 版/)).toBeVisible();
   expect(screen.queryByRole("button",{name:"下载完整 manifest.json"})).toBeNull();
   await user.click(screen.getByRole("button",{name:"原件与转换"}));
   expect(screen.getByLabelText("按原件编号定位")).toBe(sourceInput);expect(sourceInput).toHaveValue("source-1");
   expect(screen.getByRole("heading",{name:"原件.txt"})).toBeVisible();
   await user.click(screen.getByRole("button",{name:"文档导出"}));
   expect(screen.getByLabelText("按文档编号定位")).toBe(documentInput);expect(documentInput).toHaveValue("doc-1");
   await user.clear(documentInput);await user.type(documentInput,"missing-doc");await user.keyboard("{Enter}");
   expect(await screen.findByRole("alert")).toHaveTextContent("没找到这份文档，请核对编号。");
   expect(screen.queryByRole("button",{name:"检查导出内容"})).toBeNull();expect(screen.queryByRole("button",{name:"下载完整 manifest.json"})).toBeNull();
   expect(documentInput).toBeVisible();expect(documentInput).toHaveValue("missing-doc");
 });
 it.each(["source_get","document_get"] as const)("SIMULATED: keeps a %s permission refusal visible while technical detail stays optional",async(operation)=>{
   const normal=implementation;
   implementation=async(op,p)=>op===operation?Promise.reject(Object.assign(new Error("synthetic protected object"),{code:"unauthorized",status:403})):normal(op,p);
   render(<CanonicalExchangeSpace initialDocumentId={operation==="document_get"?"doc-1":undefined}/>);
   if(operation==="source_get"){
     fireEvent.click(await screen.findByRole("button",{name:"原件.txt"}));
   }
   expect(await screen.findByRole("alert")).toHaveTextContent("权限：你暂时不能执行此操作；内容未改动。");
   const label=operation==="source_get"?"原件读取错误详情":"文档读取与导出错误详情";
   const diagnostic=screen.getByLabelText(`查看诊断：${label}`);
   expect(diagnostic).not.toBeVisible();
   expect(screen.queryByRole("button",{name:"下载已核对的原文件"})).toBeNull();
   expect(screen.queryByRole("button",{name:"检查导出内容"})).toBeNull();
   const requests=vi.mocked(coreCommand).mock.calls.length;
   reveal(diagnostic);
   expect(vi.mocked(coreCommand).mock.calls).toHaveLength(requests);
 });
 it("preserves hidden manual exchange session across tabs",async()=>{render(<CanonicalExchangeSpace/>);fireEvent.click(screen.getByRole("button",{name:"人工教学交换"}));const input=screen.getByRole("textbox",{name:"交换会话草稿"});fireEvent.change(input,{target:{value:"未提交材料"}});fireEvent.click(screen.getByRole("button",{name:"原件与转换"}));fireEvent.click(screen.getByRole("button",{name:"人工教学交换"}));expect(screen.getByRole("textbox",{name:"交换会话草稿"})).toHaveValue("未提交材料");});
 it("opens exact batch job identity after original hash verification",async()=>{render(<CanonicalExchangeSpace/>);fireEvent.click(screen.getByRole("button",{name:"定位批量结果"}));await screen.findByText("真实作业入口 source-1 / job-old-77");expect(screen.getByRole("button",{name:"下载已核对的原文件"})).toBeEnabled();expect(coreCommand).toHaveBeenCalledWith("source_original",{source_id:"source-1"});});
 it("refuses byte drift without mounting derived content or download",async()=>{const normal=implementation;implementation=async(op,p)=>op==="source_original"?{...source(),name:"原件.txt",media_type:"text/plain",content_base64:Buffer.from("changed").toString("base64")}:normal(op,p);render(<CanonicalExchangeSpace/>);fireEvent.click(screen.getByRole("button",{name:"定位批量结果"}));expect(await screen.findByRole("alert")).toHaveTextContent("字节核验失败");expect(screen.queryByRole("button",{name:"下载已核对的原文件"})).toBeNull();expect(screen.queryByText(/真实作业入口/)).toBeNull();});
 it("cannot substitute same-name source when exact ID absent",async()=>{implementation=async(op)=>op==="documents_list"?empty:op==="source_get"?{...source(),source_id:"other"}:{sources:[{...source(),source_id:"other"}]};render(<CanonicalExchangeSpace/>);fireEvent.click(screen.getByRole("button",{name:"定位批量结果"}));expect(await screen.findByRole("alert")).toHaveTextContent("无法唯一确认所选原件；不会改用同名文件");expect(vi.mocked(coreCommand).mock.calls.some(([op])=>op==="source_original")).toBe(false);});
 it("queries the complete source directory beyond 500 and opens fixed bytes without guessing a namesake",async()=>{
   const read=vi.fn(),normal=implementation,digest="d".repeat(64);
   const recent=Array.from({length:500},(_,i)=>({...source(),source_id:"other-"+i,source_revision:digest,sha256:digest,original_name:"其他"+i+".pdf"}));
   implementation=async(op,p)=>op==="sources_list"?{sources:[...recent,source()]}:normal(op,p);
   render(<CanonicalExchangeSpace onReadSource={read}/>);
   await screen.findByText("第 1 / 21 页 · 501 份原件");
   expect(screen.getAllByRole("button",{name:/其他\d+\.pdf/})).toHaveLength(24);
   fireEvent.click(screen.getByRole("button",{name:"下一页"}));
   await screen.findByText("第 2 / 21 页 · 501 份原件");
   expect(within(screen.getByRole("list",{name:"原件目录列表"})).getAllByRole("button")[0]).toHaveFocus();
   expect(coreCommand).toHaveBeenCalledWith("personal_resources_query",expect.objectContaining({body:expect.objectContaining({cursor:"fixture:24",filter:{kind:"source",library:"materials",q:""}})}));
   fireEvent.change(screen.getByLabelText("搜索全部原件"),{target:{value:"原件.txt"}});
   fireEvent.click(screen.getByRole("button",{name:"搜索"}));
   await screen.findByText("第 1 / 1 页 · 1 份匹配原件");
   fireEvent.click(screen.getByRole("button",{name:"原件.txt"}));
   fireEvent.click(await screen.findByText("阅读此原件与整理知识候选"));
   expect(read).toHaveBeenCalledWith({source_id:"source-1",source_revision:sha,sha256:sha,job_id:undefined});
   expect(vi.mocked(coreCommand).mock.calls.some(([op])=>op==="sources_list")).toBe(false);
   expect(vi.mocked(coreCommand).mock.calls.filter(([op])=>op==="source_get"||op==="source_original"))
    .toEqual([["source_get",{source_id:"source-1"}],["source_original",{source_id:"source-1"}]]);
 });
 it("rejects a catalogue row after the workspace epoch changes, before reading original metadata",async()=>{
   render(<CanonicalExchangeSpace/>);
   const row=await screen.findByRole("button",{name:"原件.txt"});
   currentScope={...currentScope,restore_epoch:"other-epoch"};
   fireEvent.click(row);
   expect(await screen.findByRole("alert")).toHaveTextContent("工作区已变化");
   expect(vi.mocked(coreCommand).mock.calls.some(([op])=>op==="source_get"||op==="source_original")).toBe(false);
 });
 it("opens only the requested retained Exchange tab, focuses it, and does not replay it after a manual tab change",async()=>{
  const {rerender}=render(<CanonicalExchangeSpace navigation={{section:"export",sequence:1}} active={false}/>);
  const originals=screen.getByRole("region",{name:/^原件与转换$/});
  expect(originals).toBeVisible();
  rerender(<CanonicalExchangeSpace navigation={{section:"export",sequence:1}} active/>);
  const documents=await screen.findByRole("region",{name:/^文档导出$/});
  expect(documents).toBeVisible();expect(documents).toHaveFocus();
  fireEvent.click(screen.getByRole("button",{name:/^原件与转换$/}));
  expect(originals).toBeVisible();expect(documents).not.toBeVisible();
  rerender(<CanonicalExchangeSpace navigation={{section:"export",sequence:2}} active/>);
  expect(documents).toBeVisible();expect(documents).toHaveFocus();
  rerender(<CanonicalExchangeSpace navigation={{section:"sources",sequence:3}} active/>);
  expect(originals).toBeVisible();expect(originals).toHaveFocus();
  expect(vi.mocked(coreCommand).mock.calls.every(([op])=>["ui_state_read","personal_resources_query","documents_list"].includes(op))).toBe(true);
 });
 it("pins the selected namesake rather than the first row",async()=>{
  const read=vi.fn(),normal=implementation,digest="d".repeat(64);
  implementation=async(op,p)=>op==="sources_list"?{sources:[{...source(),source_id:"other",source_revision:digest,sha256:digest},source()]}:normal(op,p);
  render(<CanonicalExchangeSpace onReadSource={read}/>);
  const first=await screen.findByRole("button",{name:"原件.txt · 本页同名原件 1/2"});
  const second=screen.getByRole("button",{name:"原件.txt · 本页同名原件 2/2"});
  expect(first).not.toHaveTextContent(digest.slice(0,12));expect(second).not.toHaveTextContent(sha.slice(0,12));
  expect(first).not.toHaveAttribute("aria-description",digest);expect(second).not.toHaveAttribute("aria-description",sha);
  const diagnostics=renderHook(useDiagnostics);const requests=vi.mocked(coreCommand).mock.calls.length;
  fireEvent.click(reveal(screen.getByLabelText("核对同名原件身份：同名原件目录身份")));
  expect(diagnostics.result.current[0].payload).toMatchObject({scope:"当前已读取页面",rows:[
    {caption:"本页同名原件 1/2",source_id:"other",source_revision:digest,sha256:digest},
    {caption:"本页同名原件 2/2",source_id:"source-1",source_revision:sha,sha256:sha}]});
  expect(vi.mocked(coreCommand).mock.calls).toHaveLength(requests);
  fireEvent.click(second);
  fireEvent.click(await screen.findByRole("button",{name:"阅读此原件与整理知识候选"}));
  expect(read).toHaveBeenCalledWith({source_id:"source-1",source_revision:sha,sha256:sha,job_id:undefined});
  expect(second).toHaveAttribute("aria-pressed","true");expect(first).toHaveAttribute("aria-pressed","false");
 });
 it.each(["missing","wrong-revision","wrong-hash","new-version","batch-version","import-version"])("refuses %s before fetching bytes or mounting derived content",async variant=>{
  const normal=implementation,digest="d".repeat(64),read=vi.fn();
  implementation=async(op,p)=>{
   if(op==="source_import")return {source_id:"source-1",sha256:sha,duplicate:true};
   if(op==="sources_list"&&(variant==="batch-version"||variant==="import-version"))return {sources:[]};
   if(op!=="source_get")return normal(op,p);
   if(variant==="missing")throw Error("not found");
   if(variant==="wrong-revision")return {...source(),source_revision:digest};
   if(variant==="wrong-hash")return {...source(),sha256:digest};
   return {...source(),source_revision:digest,sha256:digest};
  };
  render(<CanonicalExchangeSpace onReadSource={read}/>);
  if(variant==="import-version"){
   const file=new File([bytes],"原件.txt");Object.defineProperty(file,"arrayBuffer",{value:async()=>bytes.slice().buffer});
   fireEvent.change(screen.getByLabelText("导入原件",{exact:true}),{target:{files:[file]}});
   fireEvent.click(await screen.findByRole("button",{name:"查看文件与解析结果"}));
  }else if(variant==="batch-version")fireEvent.click(screen.getByRole("button",{name:"定位批量结果"}));
  else fireEvent.click(await screen.findByRole("button",{name:"原件.txt"}));
  expect(await screen.findByRole("alert")).toHaveTextContent("原件未核验");
  expect(coreCommand).toHaveBeenCalledWith("source_get",{source_id:"source-1"});
  expect(vi.mocked(coreCommand).mock.calls.some(([op])=>op==="source_original")).toBe(false);
  expect(read).not.toHaveBeenCalled();expect(screen.queryByText(/真实作业入口/)).toBeNull();
  expect(screen.queryByRole("button",{name:"下载已核对的原文件"})).toBeNull();
 });
 it("does not present Core directory failure as empty success",async()=>{implementation=async(op)=>{if(op==="sources_list")throw new Error("offline");return empty;};render(<CanonicalExchangeSpace/>);expect(await screen.findByRole("alert")).toHaveTextContent("目录读取失败");expect(screen.queryByText("还没有原件，请先导入资料。")).toBeNull();});
 it.each([
  ["sources_list","原件目录读取错误详情"],
  ["documents_list","文档目录读取错误详情"],
  ["source_get","原件读取错误详情"],
  ["source_original","原件读取错误详情"],
  ["document_get","文档读取与导出错误详情"],
 ] as const)("keeps %s errors in diagnostics while showing plain-language feedback without extra calls",async(operation,label)=>{
  const raw=`SQLite worker failure ${operation} at D:/synthetic/input.py:71`;
  const failure=Object.assign(new Error(raw),operation==="document_get"?{status:409}:{}),normal=implementation;
  implementation=async(op,p)=>{if(op===operation)throw failure;return normal(op,p);};
  render(<CanonicalExchangeSpace initialDocumentId={operation==="document_get"?"doc-1":undefined}/>);
  if(operation==="documents_list")fireEvent.click(screen.getByRole("button",{name:"文档导出"}));
  if(operation==="source_original"||operation==="source_get")fireEvent.click(screen.getByRole("button",{name:"定位批量结果"}));
  const alert=await screen.findByRole("alert");
  expect(alert).toHaveTextContent(operation==="document_get"?"对象版本已变化":"本地数据暂时不可用");
  expect(alert).not.toHaveTextContent(raw);expect(alert).not.toHaveTextContent(/SQLite|worker|input\.py/);
  const diagnostics=renderHook(useDiagnostics);
  expect(diagnostics.result.current).toHaveLength(0);
  const before=vi.mocked(coreCommand).mock.calls.length;
  const diagnostic=reveal(screen.getByLabelText(`查看诊断：${label}`));
   fireEvent.click(diagnostic);
  expect(diagnostics.result.current[0].payload).toMatchObject({message:`SQLite worker failure ${operation} at [本地路径]`});
  expect(JSON.stringify(diagnostics.result.current)).not.toContain("input.py");
  expect(vi.mocked(coreCommand).mock.calls).toHaveLength(before);
  expect(vi.mocked(coreCommand).mock.calls.every(([op])=>["ui_state_read","personal_resources_query","documents_list","source_get","source_original","document_get"].includes(op))).toBe(true);
 });
 it("retains page and opaque cursor when later page fails",async()=>{implementation=async(op,p)=>{if(op==="sources_list")return {sources:[]};if(op==="documents_list"&&!p?.cursor)return {documents:[doc()],next_cursor:"opaque-next",snapshot_count:2};throw new Error("page unavailable");};render(<CanonicalExchangeSpace/>);fireEvent.click(screen.getByRole("button",{name:"文档导出"}));fireEvent.click(await screen.findByRole("button",{name:"加载更多文档"}));await screen.findByRole("alert");expect(screen.getByRole("button",{name:/普通笔记/})).toBeInTheDocument();expect(screen.getByRole("button",{name:"加载更多文档"})).toBeEnabled();expect(coreCommand).toHaveBeenCalledWith("documents_list",{cursor:"opaque-next"});});
 it.each(["duplicate","short-terminal","empty-nonterminal","over-budget"])("refuses corrupt pagination %s and retries the unchanged cursor",async kind=>{let nextCalls=0;implementation=async(op,p)=>{if(op==="sources_list")return {sources:[]};if(op==="documents_list"&&!p?.cursor)return {documents:[doc()],next_cursor:"opaque-original",snapshot_count:3};nextCalls++;if(nextCalls>1)return {documents:[doc("doc-2"),doc("doc-3")],next_cursor:null,snapshot_count:3};return {documents:kind==="duplicate"?[doc(),doc("doc-2")]:kind==="short-terminal"?[doc("doc-2")]:kind==="over-budget"?Array.from({length:501},(_,i)=>doc(`extra-${i}`)):[],next_cursor:kind==="empty-nonterminal"?"should-not-advance":null,snapshot_count:3};};render(<CanonicalExchangeSpace/>);fireEvent.click(screen.getByRole("button",{name:"文档导出"}));fireEvent.click(await screen.findByRole("button",{name:"加载更多文档"}));await screen.findByRole("alert");expect(screen.getAllByRole("button",{name:/普通笔记/})).toHaveLength(1);expect(screen.getByText("已读 1 / 3")).toBeInTheDocument();fireEvent.click(screen.getByRole("button",{name:"加载更多文档"}));await waitFor(()=>expect(screen.getAllByRole("button",{name:/普通笔记/})).toHaveLength(3));const calls=vi.mocked(coreCommand).mock.calls.filter(([op,p])=>op==="documents_list"&&p?.cursor);expect(calls.map(([,p])=>p)).toEqual([{cursor:"opaque-original"},{cursor:"opaque-original"}]);expect(screen.queryByRole("button",{name:"加载更多文档"})).toBeNull();});
 it("late original receipt cannot replace a newer selected source",async()=>{let release!:(x:unknown)=>void;const normal=implementation;implementation=async(op,p)=>{if(op==="sources_list")return {sources:[source(),{...source(),source_id:"source-2",original_name:"第二.txt"}]};if(op==="source_get"&&p?.source_id==="source-2")return {...source(),source_id:"source-2",original_name:"第二.txt"};if(op==="source_original"&&p?.source_id==="source-1")return new Promise(r=>release=r);if(op==="source_original")return {...source(),source_id:"source-2",name:"第二.txt",media_type:"text/plain",content_base64:Buffer.from(bytes).toString("base64")};return normal(op,p);};render(<CanonicalExchangeSpace/>);fireEvent.click(await screen.findByRole("button",{name:/原件.txt/}));await waitFor(()=>expect(release).toBeTypeOf("function"));fireEvent.click(screen.getByRole("button",{name:/第二.txt/}));await screen.findByRole("heading",{name:"第二.txt"});release({...source(),name:"原件.txt",media_type:"text/plain",content_base64:Buffer.from(bytes).toString("base64")});await waitFor(()=>expect(screen.getByRole("heading",{name:"第二.txt"})).toBeInTheDocument());expect(screen.queryByRole("heading",{name:"原件.txt"})).toBeNull();});
 it("changed saved version prevents export, not a success message",async()=>{let reads=0;const normal=implementation;implementation=async(op,p)=>op==="document_get"?{...doc(),version:++reads}:normal(op,p);render(<CanonicalExchangeSpace initialDocumentId="doc-1"/>);fireEvent.click(await screen.findByRole("button",{name:"检查导出内容"}));expect(await screen.findByRole("alert")).toHaveTextContent("版本变化");expect(vi.mocked(coreCommand).mock.calls.some(([op])=>op==="document_export")).toBe(false);expect(screen.queryByRole("button",{name:"下载完整 manifest.json"})).toBeNull();});
 it("exposes both exact Core files only after stable version/projection/manifest readback",async()=>{const normal=implementation;implementation=async(op,p)=>{if(op!=="document_export")return normal(op,p);const saved=doc();const hash=Buffer.from(await webcrypto.subtle.digest("SHA-256",new TextEncoder().encode(saved.text_projection))).toString("hex");return {document_id:saved.document_id,version:1,format:"markdown",source_revision:null,projection_sha256:hash,files:[{path:"document.md",media_type:"text/markdown",content:"正文\n\n## Source identity\n\n    {}"},{path:"manifest.json",media_type:"application/json",content:JSON.stringify({schema:"archeaxis-document-export-1",document:saved,anchors:[],loss:[{code:"media_reference_only",message:"未打包原件"}],projection_sha256:hash})}]};};render(<CanonicalExchangeSpace initialDocumentId="doc-1"/>);fireEvent.click(await screen.findByRole("button",{name:"检查导出内容"}));await screen.findByRole("button",{name:"下载完整 manifest.json"});expect(screen.getByRole("button",{name:"下载 document.md"})).toBeEnabled();expect(screen.getByText("未打包原件")).toBeInTheDocument();expect(screen.queryByText(/media_reference_only/)).toBeNull();
  expect(screen.getByLabelText("导出格式")).toHaveValue("markdown");
  const excerpt=screen.getByText("预览第 1 版正文").closest("details")!;
  expect(excerpt).not.toHaveAttribute("open");
  fireEvent.click(within(excerpt).getByText("预览第 1 版正文"));
  expect(excerpt).toHaveAttribute("open");
  expect(within(excerpt).getByRole("paragraph")).toHaveTextContent(doc("doc-1").text_projection);
  expect(screen.getByRole("option",{name:"Obsidian Markdown（包含来源信息）"})).toHaveValue("obsidian");
  expect(screen.getByText(/请保留同版本的两个文件/)).toHaveTextContent("媒体仅含引用");
  const diagnostics=renderHook(useDiagnostics);
  fireEvent.click(reveal(screen.getByLabelText("查看诊断：导出核对详细信息")));
  const retained=diagnostics.result.current[0].payload as {files:Array<{path:string;content:string}>};
  const exactManifest=retained.files.find(file=>file.path==="manifest.json")!.content;
  expect(JSON.parse(exactManifest).loss).toEqual([{code:"media_reference_only",message:"未打包原件"}]);
  fireEvent.click(screen.getByRole("button",{name:"下载 document.md"}));
  expect(downloadBytes).toHaveBeenLastCalledWith(retained.files.find(file=>file.path==="document.md")!.content,"doc-1-v1-document.md","text/markdown");
  expect(screen.getByText("已请求下载 document.md，请在下载文件夹确认是否完成。请保留同版本的两个文件。")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"下载完整 manifest.json"}));
  expect(downloadBytes).toHaveBeenLastCalledWith(exactManifest,"doc-1-v1-manifest.json","application/json");
  expect(screen.getByText("已请求下载 manifest.json，请在下载文件夹确认是否完成。请保留同版本的两个文件。")).toBeInTheDocument();expect(vi.mocked(coreCommand).mock.calls.filter(([op])=>op==="document_get")).toHaveLength(3);expect(vi.mocked(coreCommand).mock.calls.some(([op])=>op==="document_export_save")).toBe(false);});
 it("synchronous export double click cannot launch a second export",async()=>{let release!:(x:unknown)=>void;let reads=0;const normal=implementation;implementation=async(op,p)=>op==="document_get"&&++reads===2?new Promise(r=>release=r):normal(op,p);render(<CanonicalExchangeSpace initialDocumentId="doc-1"/>);const button=await screen.findByRole("button",{name:"检查导出内容"});fireEvent.click(button);fireEvent.click(button);await waitFor(()=>expect(reads).toBe(2));release({...doc(),version:2});await screen.findByRole("alert");expect(reads).toBe(2);});
 it("keeps all four qualification goals independent and honest",()=>{render(<CanonicalExchangeSpace/>);fireEvent.click(screen.getByRole("button",{name:"互通资格"}));for(const name of ["功能等价","数据兼容","双向往返","增量同步"])expect(screen.getByRole("heading",{name})).toBeInTheDocument();expect(screen.getByText("尚未执行")).toBeInTheDocument();expect(screen.getAllByText("部分完成")).toHaveLength(3);});
});

it("SIMULATED StrictMode replays document loading and a late first receipt cannot unlock or replace the current request",async()=>{
 const resolves:Array<(value:unknown)=>void>=[];const normal=implementation;
 implementation=async(op,p)=>op==="documents_list"?new Promise(resolve=>resolves.push(resolve)):normal(op,p);
 render(<StrictMode><CanonicalExchangeSpace/></StrictMode>);fireEvent.click(screen.getByRole("button",{name:"文档导出"}));
 await waitFor(()=>expect(resolves).toHaveLength(2));
  expect(screen.getByText("已读 0 / 总数待确认")).toBeInTheDocument();
  expect(screen.queryByText("当前列表没有文档。")).not.toBeInTheDocument();
 await act(async()=>{resolves[0]({documents:[{...doc("stale"),title:"过期目录"}],next_cursor:null,snapshot_count:1});});
 expect(screen.getByRole("button",{name:"刷新文档目录"})).toBeDisabled();expect(screen.queryByRole("button",{name:/过期目录/})).toBeNull();
 await act(async()=>{resolves[1]({documents:[{...doc("current"),title:"当前目录"}],next_cursor:null,snapshot_count:1});});
 expect(await screen.findByRole("button",{name:/当前目录/})).toBeInTheDocument();expect(screen.getByText("已读 1 / 1")).toBeInTheDocument();
 expect(screen.getByRole("button",{name:"刷新文档目录"})).toBeEnabled();expect(screen.queryByRole("button",{name:/过期目录/})).toBeNull();expect(resolves).toHaveLength(2);
});

describe("reading a single import from the exchange page", () => {
 async function importSrt(rows: ReturnType<typeof source>[]) {
  const read=vi.fn(),normal=implementation;
  implementation=async(op,p)=>op==="sources_list"?{sources:rows}:op==="source_import"
    ?{source_id:"source-1",sha256:sha,duplicate:true}:normal(op,p);
  render(<CanonicalExchangeSpace onReadSource={read}/>);
  const file=new File([bytes],"观测.srt");
  Object.defineProperty(file,"arrayBuffer",{value:async()=>bytes.slice().buffer});
  fireEvent.change(screen.getByLabelText("导入原件",{exact:true}),{target:{files:[file]}});
  await screen.findByText(/已确认原件/);
  return read;
 }
 it("reads the acknowledged revision, including duplicate bytes with two identical filenames",async()=>{
  const item={...source(),original_name:"观测.srt"};
  const read=await importSrt([{...item,source_id:"other",source_revision:"later"},item]);
  expect(read).not.toHaveBeenCalled();
  // The confirmed import fills the real detail pane with the exact source instead of
  // leaving an empty column or repeating the "直接阅读 / 查看" instructions.
  await screen.findByRole("heading",{name:"原件.txt"});
  expect(screen.getByText(/已按核对时的版本固定保存/)).toBeVisible();
  expect(screen.queryByText(/原件保存成功。点「直接阅读」/)).toBeNull();
  expect(vi.mocked(coreCommand).mock.calls.filter(([op])=>!["ui_state_read","personal_resources_query","documents_list"].includes(op)).map(([op])=>op)).toEqual(["source_import","source_get","source_original"]);
  expect(screen.getAllByRole("button",{name:"阅读此原件与整理知识候选"})).toHaveLength(1);
  fireEvent.click(await screen.findByRole("button",{name:"阅读此原件与整理知识候选"}));
  expect(read).toHaveBeenCalledWith({source_id:"source-1",source_revision:sha,sha256:sha,job_id:undefined});
 });
 it("binds the menu to the verified detail and drops stale actions without opening or downloading",async()=>{
  const item={...source(),original_name:"观测.srt"};
  const read=await importSrt([{...item,source_id:"other",source_revision:"later"},item]);
  const detail=screen.getByRole("region",{name:"原件及转换详情"});
  const label="阅读此原件与整理知识候选";
  await within(detail).findByRole("button",{name:label});
  expect(screen.queryByRole("button",{name:"直接阅读"})).toBeNull();
  expect(JSON.parse(detail.dataset.contextIdentity!)).toEqual(["source-1",sha,sha,null]);
  const actions=surfaceCommands(detail);
  const open=actions.find(action=>action.label===label)!;
  const download=actions.find(action=>action.label==="下载已核对的原文件")!;
  expect(download.confirm).toMatch(/固定原件/);
  expect(read).not.toHaveBeenCalled();
  expect(downloadBytes).not.toHaveBeenCalled();
  expect(open.current()).toBe(true);
  act(()=>{open.run();});
  expect(read).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledWith({source_id:"source-1",source_revision:sha,sha256:sha,job_id:undefined});
  cleanup();
  expect(open.current()).toBe(false);
  expect(download.current()).toBe(false);
  expect(downloadBytes).not.toHaveBeenCalled();
 });
 it("keeps the receipt but offers no shortcut for a mismatched version or digest",async()=>{
  await importSrt([{...source(),sha256:"9".repeat(64)}]);
  expect(screen.queryByRole("button",{name:"直接阅读"})).toBeNull();
  expect(screen.getByRole("button",{name:"查看文件与解析结果"})).toBeVisible();
 });
 it("takes Obsidian users to the existing folder import and leaves file selection to them",async()=>{
  render(<CanonicalExchangeSpace/>);
  fireEvent.click(screen.getByText(/其他知识库怎么迁入或带回/));
  fireEvent.change(screen.getByLabelText("选择来源软件或格式"),{target:{value:"obsidian"}});
  fireEvent.click(screen.getByRole("button",{name:"导入笔记文件夹"}));
  expect(screen.getByText("批量导入文件夹")).toHaveFocus();
  expect(screen.getByText("定位批量结果")).toBeVisible();
  expect(vi.mocked(coreCommand).mock.calls.every(([op])=>["ui_state_read","personal_resources_query","documents_list"].includes(op))).toBe(true);
 });
});

it("reopens file intake from either retained tab without losing the exchange draft or triggering a job",async()=>{
 const view=render(<CanonicalExchangeSpace initialDocumentId="doc-1" importRequest={1}/>);
 const tab=(name:string)=>screen.getByRole("button",{name});
 expect(tab("原件与转换")).toHaveAttribute("aria-pressed","true");
 fireEvent.click(tab("人工教学交换"));
 fireEvent.change(screen.getByLabelText("交换会话草稿"),{target:{value:"待核对"}});
 view.rerender(<CanonicalExchangeSpace initialDocumentId="doc-1" importRequest={2}/>);
 expect(screen.getByLabelText("导入原件",{exact:true})).toBeInTheDocument();
 expect(tab("原件与转换")).toHaveAttribute("aria-pressed","true");
 fireEvent.click(tab("人工教学交换"));
 expect(screen.getByLabelText("交换会话草稿")).toHaveValue("待核对");
 fireEvent.click(tab("文档导出"));
 view.rerender(<CanonicalExchangeSpace initialDocumentId="doc-1" importRequest={3} resultTarget={{source_id:"source-1",jobId:"job-old-77",sha256:sha}}/>);
 expect(await screen.findByText("真实作业入口 source-1 / job-old-77")).toBeVisible();
 expect(tab("原件与转换")).toHaveAttribute("aria-pressed","true");
 expect(vi.mocked(coreCommand).mock.calls.some(([op])=>op==="job_enqueue"||op==="source_import")).toBe(false);
});

it("finds all five source-defined platform directions in existing qualification tab and returns to the exact retained source without Core writes", async () => {
  render(<CanonicalExchangeSpace/>);
  fireEvent.click(await screen.findByRole("button",{name:/原件.txt/}));
  await screen.findByRole("heading",{name:"原件.txt"});
  const before=vi.mocked(coreCommand).mock.calls.length;
  fireEvent.click(screen.getByRole("button",{name:"互通资格"}));
  fireEvent.change(screen.getByLabelText("查找软件兼容方向"),{target:{value:"Obsidian"}});
  const region=screen.getByRole("region",{name:"平台兼容方向"});
  expect(region).toHaveTextContent("命中 5 / 185 条方向");
  expect(region.querySelectorAll('[data-direction-id^="obsidian/"]')).toHaveLength(5);
  expect(region.querySelectorAll('[data-direction-state="PARTIAL"]')).toHaveLength(5);
  expect(region).toHaveTextContent("只同步变化的部分");
  fireEvent.change(screen.getByLabelText("查找软件兼容方向"),{target:{value:"Notion"}});
  await chooseRadix(screen.getByRole("combobox",{name:"按兼容历史状态筛选"}),"历史未执行");
  expect(region.querySelectorAll("[data-direction-id]")).toHaveLength(1);
  expect(region.querySelector('[data-direction-id="notion/incremental_sync"]')).toHaveTextContent("历史未执行");
  fireEvent.click(screen.getByRole("button",{name:"返回原件与转换"}));
  expect(await screen.findByRole("heading",{name:"原件.txt"})).toBeVisible();
  await waitFor(()=>expect(screen.getByRole("button",{name:"原件与转换"})).toHaveFocus());
  expect(vi.mocked(coreCommand).mock.calls).toHaveLength(before);
  fireEvent.click(screen.getByRole("button",{name:"互通资格"}));
  expect(screen.getByLabelText("查找软件兼容方向")).toHaveValue("Notion");
  fireEvent.change(screen.getByLabelText("查找软件兼容方向"),{target:{value:"no-such-platform-123"}});
  expect(region).toHaveTextContent("没有匹配的兼容方向");
  expect(region.querySelectorAll("[data-direction-id]")).toHaveLength(0);
});

it("pages and filters the exact platform history and retains the previously open document across the qualification view", async () => {
  render(<CanonicalExchangeSpace initialDocumentId="doc-1"/>);
  await screen.findByRole("heading",{name:"普通笔记"});
  const before=vi.mocked(coreCommand).mock.calls.length;
  fireEvent.click(screen.getByRole("button",{name:"互通资格"}));
  const region=screen.getByRole("region",{name:"平台兼容方向"});
  expect(region).toHaveTextContent("37 个平台 · 185 条历史方向 · 部分验证 104 · 未执行 81");
  expect(region.querySelectorAll("[data-direction-id]")).toHaveLength(6);
  const first=region.querySelector("[data-direction-id]")?.getAttribute("data-direction-id");
  fireEvent.click(within(region).getByRole("button",{name:"下一页"}));
  expect(region).toHaveTextContent("2 / 31");
  expect(region.querySelector("[data-direction-id]")?.getAttribute("data-direction-id")).not.toBe(first);
  await chooseRadix(screen.getByRole("combobox",{name:"按兼容历史状态筛选"}),"历史未执行");
  expect(region).toHaveTextContent("命中 81 / 185 条方向");
  expect(region).toHaveTextContent("1 / 14");
  expect(region.querySelectorAll('[data-direction-state="NOT_EXECUTED"]')).toHaveLength(6);
  fireEvent.click(screen.getByRole("button",{name:"返回文档导出"}));
  expect(await screen.findByRole("heading",{name:"普通笔记"})).toBeVisible();
  await waitFor(()=>expect(screen.getByRole("button",{name:"文档导出"})).toHaveFocus());
  expect(vi.mocked(coreCommand).mock.calls).toHaveLength(before);
});

it("matches software plus natural incremental/roundtrip terms without adding direction state or Core calls in P16", async () => {
  render(<CanonicalExchangeSpace/>);
  await screen.findByRole("button",{name:/原件.txt/});
  const before=vi.mocked(coreCommand).mock.calls.length;
  fireEvent.click(screen.getByRole("button",{name:"互通资格"}));
  const directory=screen.getByRole("region",{name:"平台兼容方向"});
  const input=screen.getByLabelText("查找软件兼容方向");
  for(const [query,ids,state] of [
    ["Obsidian 增量同步",["obsidian/incremental_sync"],"PARTIAL"],
    ["Obsidian 往返",["obsidian/external_aaos_external","obsidian/aaos_external_aaos"],"PARTIAL"],
    ["Notion 增量同步",["notion/incremental_sync"],"NOT_EXECUTED"],
  ] as const) {
    fireEvent.change(input,{target:{value:query}});
    const matches=Array.from(directory.querySelectorAll<HTMLElement>("[data-direction-id]"));
    expect(matches.map(x=>x.dataset.directionId)).toEqual(ids);
    expect(matches.every(x=>x.dataset.directionState===state)).toBe(true);
    expect(directory).toHaveTextContent("命中 "+ids.length+" / 185 条方向");
  }
  expect(vi.mocked(coreCommand).mock.calls).toHaveLength(before);
});


it("P16 preserves a stale same-scope window, then re-queries a true search miss instead of filtering stale rows",async()=>{
  const normal=implementation;let reads=0;implementation=async(op,p)=>op==="sources_list"&&++reads===2?Promise.reject(new Error("offline")):normal(op,p);
  render(<CanonicalExchangeSpace/>);await screen.findByRole("button",{name:"原件.txt"});
  fireEvent.click(screen.getByRole("button",{name:"刷新原件目录"}));expect(await screen.findByRole("alert")).toHaveTextContent("保留上次已读取的目录");
  expect(screen.getByRole("button",{name:"原件.txt"})).toBeDisabled();expect(screen.queryByText("还没有原件，请先导入资料。")).toBeNull();
  fireEvent.change(screen.getByLabelText("搜索全部原件"),{target:{value:"不存在"}});
  fireEvent.click(screen.getByRole("button",{name:"搜索"}));expect(await screen.findByText("整个原件目录中没有匹配项。")).toBeVisible();
  const detail=screen.getByLabelText("原件及转换详情");
  expect(detail).not.toBeVisible();
  expect(screen.queryByText("还没有原件，请先导入资料。")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"清空筛选"}));expect(await screen.findByRole("button",{name:"原件.txt"})).toBeVisible();expect(reads).toBe(4);
  expect(detail).toBeVisible();
  expect(within(detail).getByRole("heading",{name:"选择一份原件"})).toBeVisible();
 });
 it.each([true,false])("P16 only retains a previously verified original on catalogue refresh failure when scope can be rechecked=%s",async canRecheck=>{
  const normal=implementation;let reads=0;
  implementation=async(op,p)=>{
    if(op==="sources_list"&&++reads===2){rejectScope=!canRecheck;throw new Error("catalogue offline");}
    return normal(op,p);
  };
  render(<CanonicalExchangeSpace onReadSource={vi.fn()}/>);
  fireEvent.click(await screen.findByRole("button",{name:"原件.txt"}));
  await screen.findByRole("heading",{name:"原件.txt"});
  expect(screen.getByRole("button",{name:"下载已核对的原文件"})).toBeEnabled();
  const before=vi.mocked(coreCommand).mock.calls.filter(([op])=>op==="source_get"||op==="source_original").length;
  fireEvent.click(screen.getByRole("button",{name:"刷新原件目录"}));
  await screen.findByText(/目录读取失败/);
  if(canRecheck){
    expect(screen.getByRole("heading",{name:"原件.txt"})).toBeVisible();
    expect(screen.getByRole("button",{name:"下载已核对的原文件"})).toBeEnabled();
    expect(screen.getByRole("button",{name:"原件.txt"})).toBeDisabled();
  }else{
    await waitFor(()=>expect(screen.queryByRole("heading",{name:"原件.txt"})).toBeNull());
    expect(screen.queryByRole("button",{name:"下载已核对的原文件"})).toBeNull();
    expect(screen.queryByRole("button",{name:"阅读此原件与整理知识候选"})).toBeNull();
    expect(screen.queryByText(/真实作业入口 source-1/)).toBeNull();
    expect(screen.getByText(/暂时无法核对工作区，原件未确认/)).toBeVisible();
    expect(screen.queryByRole("button",{name:"原件.txt"})).toBeNull();
  }
  expect(screen.queryByText("还没有原件，请先导入资料。")).toBeNull();
  expect(vi.mocked(coreCommand).mock.calls.filter(([op])=>op==="source_get"||op==="source_original").length).toBe(before);
});
it("P16 slow automatic detail retains the fixed receipt, does not read again on its shortcut, and retries only that original",async()=>{
 let release!:(value:unknown)=>void;let reads=0;const normal=implementation;
 implementation=async(op,p)=>{if(op==="source_import")return {source_id:"source-1",sha256:sha,duplicate:false};if(op==="source_original"&&++reads===1)return new Promise(resolve=>release=resolve);return normal(op,p);};
 render(<CanonicalExchangeSpace onReadSource={vi.fn()}/>);const file=new File([bytes],"原件.txt");Object.defineProperty(file,"arrayBuffer",{value:async()=>bytes.slice().buffer});
 fireEvent.change(screen.getByLabelText("导入原件",{exact:true}),{target:{files:[file]}});await screen.findByText(/正在读取原件字节/);
 fireEvent.click(screen.getByRole("button",{name:"查看文件与解析结果"}));expect(coreCommand).toHaveBeenCalledWith("source_get",{source_id:"source-1"});expect(reads).toBe(1);
 expect(screen.queryByRole("button",{name:"阅读此原件与整理知识候选"})).toBeNull();
 await act(async()=>release({...source(),name:"原件.txt",media_type:"text/plain",content_base64:Buffer.from("wrong").toString("base64")}));
 expect(await screen.findByRole("alert")).toHaveTextContent("字节核验失败");expect(screen.queryByRole("button",{name:"下载已核对的原文件"})).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"重试读取同一原件"}));await screen.findByRole("heading",{name:"原件.txt"});
 expect(reads).toBe(2);expect(vi.mocked(coreCommand).mock.calls.filter(([op])=>op==="source_import")).toHaveLength(1);expect(vi.mocked(coreCommand).mock.calls.filter(([op])=>op==="source_original")).toEqual([["source_original",{source_id:"source-1"}],["source_original",{source_id:"source-1"}]]);
 expect(screen.getAllByRole("button",{name:"阅读此原件与整理知识候选"})).toHaveLength(1);
});
it("P16 does not switch the user's working tab when a slow import confirmation arrives",async()=>{
 let release!:(value:unknown)=>void;const normal=implementation;
 implementation=async(op,p)=>op==="source_import"?new Promise(resolve=>release=resolve):normal(op,p);
 render(<CanonicalExchangeSpace/>);const file=new File([bytes],"原件.txt");Object.defineProperty(file,"arrayBuffer",{value:async()=>bytes.slice().buffer});fireEvent.change(screen.getByLabelText("导入原件",{exact:true}),{target:{files:[file]}});
 await waitFor(()=>expect(release).toBeTypeOf("function"));fireEvent.click(screen.getByRole("button",{name:"人工教学交换"}));
 await act(async()=>release({source_id:"source-1",sha256:sha,duplicate:false}));await waitFor(()=>expect(coreCommand).toHaveBeenCalledWith("source_original",{source_id:"source-1"}));
 expect(screen.getByRole("button",{name:"人工教学交换"})).toHaveAttribute("aria-pressed","true");fireEvent.click(screen.getByRole("button",{name:"原件与转换"}));await screen.findByRole("heading",{name:"原件.txt"});
});

it("restores focus to the active content after qualification when the drawer has closed",async()=>{
  render(<CanonicalExchangeSpace/>);
  await screen.findByRole("button",{name:/原件.txt/});
  const rail=screen.getByRole("navigation",{name:"导入导出区域"});
  fireEvent.click(within(rail).getByRole("button",{name:"文档导出"}));
  fireEvent.click(within(rail).getByRole("button",{name:"互通资格"}));
  rail.setAttribute("inert","");
  fireEvent.click(screen.getByRole("button",{name:"返回文档导出"}));
  await waitFor(()=>expect(screen.getByRole("heading",{name:"审阅导出范围",level:2})).toHaveFocus());
  expect(rail).toHaveAttribute("inert");
});

it("puts exactly one current context row and parent return inside the existing active business peer",async()=>{
 const back=vi.fn();render(<CanonicalExchangeSpace parentReturn={<button type="button" onClick={back}>返回资料库</button>}/>);
 await screen.findByRole("button",{name:/原件.txt/});
 const modes=[["原件与转换","导入资料"],["文档导出","审阅导出范围"],["人工教学交换","人工教学交换"],["互通资格","分别核验四类互通目标"]] as const;
 for(const [mode,title] of modes){
  fireEvent.click(screen.getByRole("button",{name:new RegExp(`^${mode}$`)}));
  const h=screen.getByRole("heading",{name:title,level:2});
  const row=h.closest(".exchange-context-heading")!;
  expect(row.closest('[data-business-glass-frame="peer"]')).toBeTruthy();
  expect(document.querySelectorAll(".exchange-context-heading")).toHaveLength(1);
  expect(within(row as HTMLElement).getByRole("button",{name:"返回资料库"})).toBeVisible();
 }
 fireEvent.click(screen.getByRole("button",{name:"返回人工教学交换"}));
 expect(screen.getByRole("heading",{name:"人工教学交换",level:2})).toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:"返回资料库"}));expect(back).toHaveBeenCalledOnce();
});

it("keeps current-page same-name ordinals stable with actual import dates and exact search",async()=>{
  const normal=implementation,digest="d".repeat(64);let reverse=false;
  const first={...source(),source_id:"other",source_revision:digest,sha256:digest,imported_at:"2026-12-15"};
  const second={...source(),imported_at:"not a date"};
  implementation=async(op,p)=>op==="sources_list"?{sources:reverse?[second,first]:[first,second]}:normal(op,p);
  render(<CanonicalExchangeSpace/>);
  const a=await screen.findByRole("button",{name:"原件.txt · 本页同名原件 1/2"});
  const b=screen.getByRole("button",{name:"原件.txt · 本页同名原件 2/2"});
  expect(a).toHaveTextContent(/导入 .*2026/);expect(b).not.toHaveTextContent(/导入|not a date/);
  fireEvent.change(screen.getByLabelText("搜索全部原件"),{target:{value:"原件.txt"}});
  fireEvent.click(screen.getByRole("button",{name:"搜索"}));
  await screen.findByText("第 1 / 1 页 · 2 份匹配原件");
  reverse=true;fireEvent.click(screen.getByRole("button",{name:"刷新原件目录"}));
  await waitFor(()=>expect(screen.getAllByRole("button",{name:/原件.txt · 本页同名原件/})[0]).toHaveAccessibleName("原件.txt · 本页同名原件 2/2"));
  expect(screen.getByRole("button",{name:"原件.txt · 本页同名原件 1/2"})).toBeVisible();
  expect(screen.getByRole("button",{name:"原件.txt · 本页同名原件 2/2"})).toBeVisible();
 });

import {futureHostFixture,HOST_FIXTURE_SCOPE} from "../test/futureHostFixture";
it("future exchange seam binds prior reviewed original identity at actual qualification tab, without inferring a direction result",async()=>{
 const h=await futureHostFixture();render(h.wrap(<CanonicalExchangeSpace/>));
 fireEvent.click(await screen.findByRole("button",{name:/原件.txt/}));await screen.findByRole("heading",{name:"原件.txt"});
 const before=vi.mocked(coreCommand).mock.calls.length;h.spy.mockClear();fireEvent.click(screen.getByRole("button",{name:"互通资格"}));await screen.findByText("尚未执行");
 const c=h.spy.mock.calls.at(-1)![1];expect(c).toMatchObject({page:"P16",anchor:"exchange.directionInspector",scope:HOST_FIXTURE_SCOPE,objectScope:HOST_FIXTURE_SCOPE,object:{kind:"exchange-source",id:"source-1",version:{state:"fixed",revision:sha,sha256:sha}}});
 expect(h.spy.mock.results.at(-1)!.value).toMatchObject({authorized:false,renderSlot:false});
 expect(vi.mocked(coreCommand).mock.calls.length).toBe(before);
 h.spy.mockClear();fireEvent.click(screen.getByRole("button",{name:"返回原件与转换"}));expect(h.spy).not.toHaveBeenCalled();expect(h.call).toHaveBeenCalledTimes(1);h.spy.mockRestore();
});

it("P16 resolves a direction visit once without triggering an import, replacing filters or replaying on ordinary navigation", async ()=>{
  const {rerender}=render(<CanonicalExchangeSpace/>);
  await screen.findByRole("button",{name:/原件.txt/});
  const before=vi.mocked(coreCommand).mock.calls.length;
  for(const [directionId,state] of [["obsidian/incremental_sync","PARTIAL"],["notion/incremental_sync","NOT_EXECUTED"]]){
    const request={directionId};
    rerender(<CanonicalExchangeSpace qualificationRequest={request}/>);
    const directory=screen.getByRole("region",{name:"平台兼容方向"});
    const input=within(directory).getByLabelText("查找软件兼容方向");
    expect(input).toHaveValue(directionId);
    const hits=directory.querySelectorAll("[data-direction-id]");
    expect(hits).toHaveLength(1);
    expect(hits[0]).toHaveAttribute("data-direction-id",directionId);
    expect(hits[0]).toHaveAttribute("data-direction-state",state);
    expect(hits[0].querySelector("details[open]")).toBeNull();
    fireEvent.change(input,{target:{value:"思源"}});
    rerender(<CanonicalExchangeSpace qualificationRequest={request}/>);
    expect(input).toHaveValue("思源");
  }
  expect(vi.mocked(coreCommand).mock.calls).toHaveLength(before);
  rerender(<CanonicalExchangeSpace importRequest={1}/>);
  expect(screen.queryByRole("region",{name:"平台兼容方向"})).toBeNull();
  expect(screen.getByRole("button",{name:/原件.txt/})).toBeVisible();
});

it("targets manual teaching exchange once and allows a later explicit material import",async()=>{
  const {rerender}=render(<CanonicalExchangeSpace navigation={{section:"teaching",sequence:7}}/>);
  expect(await screen.findByRole("region",{name:"教学交换内容"})).toBeVisible();
  expect(screen.getByRole("button",{name:"人工教学交换"})).toHaveAttribute("aria-pressed","true");
  fireEvent.click(screen.getByRole("button",{name:"文档导出"}));
  rerender(<CanonicalExchangeSpace navigation={{section:"teaching",sequence:7}}/>);
  expect(screen.getByRole("heading",{name:"审阅导出范围"})).toBeVisible();
  rerender(<CanonicalExchangeSpace navigation={{section:"",sequence:8}} importRequest={8}/>);
  expect(screen.getByRole("heading",{name:"导入资料"})).toBeVisible();
  expect(screen.queryByRole("region",{name:"教学交换内容"})).toBeNull();
});

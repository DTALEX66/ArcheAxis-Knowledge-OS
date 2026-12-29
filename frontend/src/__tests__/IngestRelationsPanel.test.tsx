import {beforeEach,describe,expect,it,vi} from "vitest";
import {act,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {IngestRelationsPanel} from "../components/IngestRelationsPanel";
import {freezeRelations,readRelationBatch,selectedFragments,verifiedSource,verifyRelationReceipt,type RelationRead} from "../presentation/ingestRelations";
import type {DocumentDto,IngestBatchDto,IngestRelationsDto} from "../api/generated/core-contract";
import {DiagnosticConsole} from "../components/DiagnosticConsole";
import {beginDiagnosticObservation,clearDiagnostics,recordDiagnosticFailure} from "../presentation/diagnostics";
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const a="a".repeat(64),b="b".repeat(64),c="c".repeat(64);
const selection={batch_id:"batch",ordinal:0,workspace_id:"workspace",restore_epoch:"initial",source_id:"src_a",source_revision:a};
const doc:DocumentDto={document_id:"doc_a",version:1,source_id:"src_a",source_revision:a,title:"Note",content_sha256:c,text_projection:"saved body",blocks:[],editor_json:{type:"doc",content:[]}};
const batch:IngestBatchDto={schema:"archeaxis.ingest-batch/v1",workspace_id:"workspace",restore_epoch:"initial",batch_id:"batch",folder_label:"folder",expected_members:2,registered_members:2,complete:true,created_at:"now",next_ordinal:null,members:[
 {ordinal:0,relative_path:"note.md",byte_length:20,disposition:"pending",source_id:"src_a",source_revision:a,job_id:null,kind:null,job_state:null},
 {ordinal:1,relative_path:"image.svg",byte_length:10,disposition:"pending",source_id:"src_b",source_revision:b,job_id:null,kind:null,job_state:null},
]};
const saved={...doc,version:2,content_sha256:b};
const receipt:IngestRelationsDto={schema:"archeaxis.ingest-relations/v1",...selection,input_kind:"immutable_original_markdown",relative_path:"note.md",document:saved,added_relations:1,links:[{ordinal:0,target:"image.svg",label:null,syntax:"wiki",embed:true,fragment:null,fragment_is_block:false,status:"resolved_reference",reason:"embed_rendering_not_supported",relation_id:"ingest_ref",target_ordinal:1}],loss:["original_source_links_not_current_document_body"]};
let onApplied=vi.fn(),pending=vi.fn();
function props(dirty=false){return {selection,document:doc,documents:[doc],dirty,canWrite:true,write:async<T,>(action:()=>Promise<T>)=>action(),onApplied,onPendingChange:pending,onOpenDocument:vi.fn(),onMore:vi.fn(),hasMore:false};}
beforeEach(()=>{onApplied=vi.fn();pending=vi.fn();clearDiagnostics();bridge.call.mockReset();bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>)=>{
 if(op==="ingest_batch_get")return structuredClone(batch);
 if(op==="ingest_member_relations_apply")return structuredClone(receipt);
 if(op==="document_version")return p.version===2?structuredClone(saved):structuredClone(doc);
 if(op==="document_get")return structuredClone(saved);
 if(op==="document_graph")return {center:{document_id:"doc_a",version:2,content_sha256:b},edges:[]};
 throw new Error(op);
});});
async function ready(){fireEvent.click(screen.getByRole("button",{name:"读取完整批次映射"}));await screen.findByLabelText("链接目标 image.svg");fireEvent.change(screen.getByLabelText("链接目标 image.svg"),{target:{value:"source"}});}
describe("SYNTHETIC explicit folder relation consumer",()=>{
 it("keeps the exact document version chosen before a list refresh", async () => {
   const peer = {...doc,document_id:"peer",title:"同批笔记",source_id:"src_b",source_revision:b};
   const bumped = {...peer,version:3,content_sha256:a};
   const notes={...batch,members:[batch.members[0],{...batch.members[1],relative_path:"peer.md"}]};
   bridge.call.mockImplementation(async(op,p)=>{
     if (op==="ingest_batch_get") return notes;
     if (op==="document_version") return p.document_id==="peer" ? peer : saved;
     if (op==="ingest_member_relations_apply") return receipt;
     if (op==="document_graph") return {center:{document_id:"doc_a",version:2,content_sha256:b},edges:[]};
     throw new Error(op);
   });
   const view=render(<IngestRelationsPanel {...props()} documents={[doc,peer]}/>);
   fireEvent.click(screen.getByRole("button",{name:"读取完整批次映射"}));
   fireEvent.change(await screen.findByLabelText("链接目标 peer.md"),{target:{value:"peer"}});
   view.rerender(<IngestRelationsPanel {...props()} documents={[doc,bumped]}/>);
   expect(screen.getByLabelText("链接目标 peer.md")).toHaveDisplayValue("保留已选的第 1 版");
   fireEvent.click(screen.getByRole("button",{name:"确认映射并保存原件关系"}));
   await waitFor(()=>expect(bridge.call.mock.calls.some(([op])=>op==="ingest_member_relations_apply")).toBe(true));
   const [,payload]=bridge.call.mock.calls.find(([op])=>op==="ingest_member_relations_apply")!;
   expect(payload.body.targets).toEqual([{ordinal:1,source_id:"src_b",source_revision:b,
     document:{document_id:"peer",version:1,content_sha256:c}}]);
   expect(bridge.call).not.toHaveBeenCalledWith("document_version",{document_id:"peer",version:3});
 });

 it("keeps selections beyond the filtered page and sends only the two explicitly chosen attachments", async () => {
   const more = [batch.members[0], ...Array.from({length:19},(_,i)=>({
     ...batch.members[1],ordinal:i+1,relative_path:"展册/图"+(i+1)+".svg",
   }))];
   const original=bridge.call.getMockImplementation()!;
   bridge.call.mockImplementation((op,p)=>op==="ingest_batch_get" ?
     {...batch,members:more,expected_members:20,registered_members:20} : original(op,p));
   render(<IngestRelationsPanel {...props()}/>);
   fireEvent.click(screen.getByRole("button",{name:"读取完整批次映射"}));
   const search=await screen.findByRole("searchbox",{name:"查找批次成员"});
   expect(screen.getAllByRole("combobox")).toHaveLength(8);
   fireEvent.click(screen.getByRole("button",{name:"下一页成员"}));
   expect(screen.getByLabelText("链接目标 展册/图8.svg")).toHaveFocus();
   fireEvent.change(screen.getByLabelText("链接目标 展册/图8.svg"),{target:{value:"source"}});
   fireEvent.change(search,{target:{value:"图19"}});
   fireEvent.change(screen.getByLabelText("链接目标 展册/图19.svg"),{target:{value:"source"}});
   fireEvent.change(search,{target:{value:"不存在"}});
   expect(screen.getByText("没有匹配的文件。")).toBeVisible();
   fireEvent.keyDown(search,{key:"Escape"});
   expect(search).toHaveValue("");
   fireEvent.click(screen.getByRole("button",{name:"只看已选"}));
   expect(screen.getAllByRole("combobox")).toHaveLength(2);
   fireEvent.click(screen.getByRole("button",{name:"确认映射并保存原件关系"}));
   await waitFor(()=>expect(bridge.call.mock.calls.some(([op])=>op==="ingest_member_relations_apply")).toBe(true));
   const [,payload]=bridge.call.mock.calls.find(([op])=>op==="ingest_member_relations_apply")!;
   expect(payload.body.targets).toEqual([8,19].map(ordinal=>({ordinal,source_id:"src_b",source_revision:b})));
 });

 it("sends selected source identity once, reads exact saved version and existing graph",async()=>{
   render(<><IngestRelationsPanel {...props()}/><DiagnosticConsole/></>);await ready();fireEvent.click(screen.getByRole("button",{name:"确认映射并保存原件关系"}));
  await waitFor(()=>expect(onApplied).toHaveBeenCalledWith(saved));
  expect(bridge.call).toHaveBeenCalledWith("ingest_member_relations_apply",{batch_id:"batch",ordinal:0,body:{workspace_id:"workspace",restore_epoch:"initial",source_id:"src_a",source_revision:a,document_id:"doc_a",expected_version:1,content_sha256:c,targets:[{ordinal:1,source_id:"src_b",source_revision:b}]}});
  expect(bridge.call).toHaveBeenCalledWith("document_version",{document_id:"doc_a",version:2});
  await waitFor(()=>expect(bridge.call).toHaveBeenCalledWith("document_graph",{document_id:"doc_a",version:2}));
  expect(pending.mock.calls.map(c=>c[0])).toEqual([true,false]);
   const results=screen.getByRole("list",{name:"链接处理结果"});
   expect(results).toHaveTextContent("已建立固定引用");
   expect(results).toHaveTextContent("当前不支持在正文中直接显示");
   expect(results).not.toHaveTextContent(/resolved_reference|embed_rendering_not_supported/);
   expect(screen.getByText(/已读取现有关系图/)).toHaveTextContent("不代表全库");
   fireEvent.click(screen.getByRole("button",{name:"查看诊断：原件链接接入回执"}));
   const raw=within(screen.getByRole("region",{name:"诊断控制台"})).getByText(/"resolved_reference"/,{selector:"pre"});
   expect(JSON.parse(raw.textContent!)).toEqual(receipt);
 });
 it("retains lost ACK request, reads UNKNOWN without resending or rebasing",async()=>{
  const normal=bridge.call.getMockImplementation()!;bridge.call.mockImplementation((op,p)=>op==="ingest_member_relations_apply"?Promise.reject(new Error("ACK lost")):normal(op,p));
  render(<IngestRelationsPanel {...props()}/>);await ready();fireEvent.click(screen.getByRole("button",{name:"确认映射并保存原件关系"}));await screen.findByRole("alert");
   expect(screen.getByRole("alert")).toHaveTextContent("处理结果待确认");
   expect(screen.getByRole("alert")).not.toHaveTextContent(/UNKNOWN|冻结/);
   fireEvent.click(screen.getByRole("button",{name:"只读核对原关系请求"}));await screen.findByText(/缺少本次操作的确认记录，处理结果仍待确认/);
  expect(bridge.call.mock.calls.filter(([op])=>op==="ingest_member_relations_apply")).toHaveLength(1);
  expect(onApplied).not.toHaveBeenCalled();expect(pending.mock.calls.map(c=>c[0])).toEqual([true]);
  expect(screen.getByRole("button",{name:"确认映射并保存原件关系"})).toBeDisabled();
 });
 it("blocks dirty and source-mismatched documents",async()=>{
  const view=render(<IngestRelationsPanel {...props(true)}/>);await ready();expect(screen.getByRole("button",{name:"确认映射并保存原件关系"})).toBeDisabled();
  view.rerender(<IngestRelationsPanel {...props()} document={{...doc,source_id:"foreign"}}/>);expect(screen.getByRole("button",{name:"确认映射并保存原件关系"})).toBeDisabled();expect(bridge.call.mock.calls.some(([op])=>op==="ingest_member_relations_apply")).toBe(false);
 });
 it("rechecks restore epoch immediately before applying and sends no write",async()=>{
  render(<IngestRelationsPanel {...props()}/>);await ready();const normal=bridge.call.getMockImplementation()!;bridge.call.mockImplementation((op,p)=>op==="ingest_batch_get"?Promise.resolve({...batch,restore_epoch:"restored"}):normal(op,p));
  fireEvent.click(screen.getByRole("button",{name:"确认映射并保存原件关系"}));await screen.findByText(/批次或恢复身份已变化/);expect(bridge.call.mock.calls.some(([op])=>op==="ingest_member_relations_apply")).toBe(false);
 });
 it("keeps the original batch failure selected without another read or a manual duplicate", async()=>{
   bridge.call.mockImplementationOnce(async(op:string)=>{
     const failure=Object.assign(new Error("PRIVATE_BATCH_ERROR"),{status:404,code:"unavailable"});
     recordDiagnosticFailure(op,failure,beginDiagnosticObservation());
     throw failure;
   });
   render(<><IngestRelationsPanel {...props()}/><DiagnosticConsole/></>);
   fireEvent.click(screen.getByRole("button",{name:"读取完整批次映射"}));
   const open=await screen.findByRole("button",{name:"查看诊断：原件链接处理错误详情"});
   act(()=>recordDiagnosticFailure("document_draft",{status:409},beginDiagnosticObservation()));
   fireEvent.click(open);
   const log=screen.getByRole("region",{name:"诊断控制台"});
   expect(within(log).getAllByRole("listitem")).toHaveLength(2);
   expect(log.querySelector('li[data-diagnostic-selected="true"] pre')).toHaveTextContent("404");
   expect(log).not.toHaveTextContent("PRIVATE_BATCH_ERROR");
   expect(bridge.call).toHaveBeenCalledTimes(1);
 });
 it("does not publish a response carrying a different source or version",async()=>{
  const normal=bridge.call.getMockImplementation()!;bridge.call.mockImplementation((op,p)=>op==="ingest_member_relations_apply"?Promise.resolve({...receipt,source_id:"foreign"}):normal(op,p));
   render(<><IngestRelationsPanel {...props()}/><DiagnosticConsole/></>);await ready();fireEvent.click(screen.getByRole("button",{name:"确认映射并保存原件关系"}));await screen.findByText("本地数据暂时不可用，请稍后重试。");expect(onApplied).not.toHaveBeenCalled();expect(screen.getByRole("alert")).toHaveTextContent("处理结果待确认");
   fireEvent.click(screen.getByRole("button",{name:"查看诊断：原件链接处理错误详情"}));
   expect(within(screen.getByRole("region",{name:"诊断控制台"})).getByText(/关系回执与固定版本读回不符/,{selector:"pre"})).toBeVisible();
 });
 it("does not submit when editing begins during the fresh batch read",async()=>{
  const view=render(<IngestRelationsPanel {...props()}/>);await ready();let release!:(v:IngestBatchDto)=>void;bridge.call.mockImplementation(()=>new Promise(resolve=>{release=resolve;}));
  fireEvent.click(screen.getByRole("button",{name:"确认映射并保存原件关系"}));view.rerender(<IngestRelationsPanel {...props(true)}/>);await act(async()=>release(batch));
  await screen.findByText(/准备期间文档或草稿改变/);expect(bridge.call.mock.calls.some(([op])=>op==="ingest_member_relations_apply")).toBe(false);
 });
  it.each([
   ["unsafe_or_unsupported_target","目标地址不安全或当前不支持"],
   ["ambiguous_target","有多个可能目标，未自动选择"],
   ["missing_target","未找到目标"],
  ] as const)("keeps unresolved %s visible with a safe next step and its original receipt",async(reason,explanation)=>{
   const unresolved:IngestRelationsDto={...receipt,document:doc,added_relations:0,links:[{...receipt.links[0],status:"unresolved",reason,relation_id:null}]};
   const normal=bridge.call.getMockImplementation()!;
   bridge.call.mockImplementation((op,p)=>op==="ingest_member_relations_apply"?Promise.resolve(unresolved):op==="document_graph"?Promise.resolve({center:{document_id:doc.document_id,version:doc.version,content_sha256:doc.content_sha256},edges:[]}):normal(op,p));
   render(<><IngestRelationsPanel {...props()}/><DiagnosticConsole/></>);await ready();fireEvent.click(screen.getByRole("button",{name:"确认映射并保存原件关系"}));
   await waitFor(()=>expect(onApplied).toHaveBeenCalledWith(doc));
   const results=screen.getByRole("list",{name:"链接处理结果"});
   expect(results).toHaveTextContent("尚未关联");expect(results).toHaveTextContent(explanation);
   expect(results).not.toHaveTextContent(reason);expect(results).not.toHaveTextContent("已建立固定引用");
   fireEvent.click(screen.getByRole("button",{name:"查看诊断：原件链接接入回执"}));
   const raw=within(screen.getByRole("region",{name:"诊断控制台"})).getByText(new RegExp(reason),{selector:"pre"});
   expect(JSON.parse(raw.textContent!)).toEqual(unresolved);
   expect(bridge.call.mock.calls.filter(([op])=>op==="ingest_member_relations_apply")).toHaveLength(1);
  });
});
describe("fixed identity guards",()=>{
 it("explicit fragments bind only the chosen pinned document block and retain the original link identity",()=>{
  const peer:DocumentDto={...doc,document_id:"peer",source_id:"src_b",source_revision:b,blocks:[{block_id:"selected",kind:"paragraph",ordinal:0,node_json:{},text_projection:"Target",codec_status:"known"}]};
  const targets=[{ordinal:1,source_id:"src_b",source_revision:b,document:{document_id:"peer",version:1,content_sha256:c}}];
  const r={...receipt,links:[{...receipt.links[0],fragment:"Heading",fragment_is_block:false,target_ordinal:1}]};
  expect(selectedFragments(r,{0:"selected"},targets,{1:peer})).toEqual([{link_ordinal:0,target_ordinal:1,fragment:"Heading",fragment_is_block:false,block_id:"selected"}]);
  expect(selectedFragments(r,{},targets,{1:peer})).toEqual([]);
  for(const snapshot of [{...peer,version:2},{...peer,content_sha256:a},{...peer,document_id:"wrong"},{...peer,blocks:[]}])expect(()=>selectedFragments(r,{0:"selected"},targets,{1:snapshot})).toThrow();
  expect(()=>selectedFragments(r,{99:"selected"},targets,{1:peer})).toThrow();
  expect(()=>selectedFragments(r,{0:"selected"},[],{1:peer})).toThrow();
 });
 it("refuses source substitution and stale or incomplete batch pagination",async()=>{
  expect(()=>verifiedSource({source_id:"other",source_revision:a,sha256:a,original_name:"same",imported_at:"now"},"src_a",a)).toThrow();
  for(const value of [{...batch,complete:false},{...batch,workspace_id:"other"},{...batch,members:[batch.members[0],batch.members[0]]},{...batch,members:[batch.members[0]],next_ordinal:null}])await expect(readRelationBatch((async()=>value) as RelationRead,selection)).rejects.toThrow();
 });
 it("requires same-batch targets, saved document binding and a clean draft",()=>{
  expect(()=>freezeRelations(selection,batch,doc,[],true)).toThrow();
  expect(()=>freezeRelations(selection,batch,doc,[{ordinal:1,source_id:"foreign",source_revision:b}],false)).toThrow();
  expect(()=>freezeRelations(selection,batch,doc,[{ordinal:0,source_id:"src_a",source_revision:a}],false)).toThrow();
  const f=freezeRelations(selection,batch,doc,[],false);expect(()=>verifyRelationReceipt(f,receipt,{...saved,version:3})).toThrow();
 });
});

it.each(["markdown", "canvas"] as const)("offers fixed blocks for %s receipts and sends the explicit selection",async(input)=>{
 const peer:DocumentDto={...doc,document_id:"peer",source_id:"src_b",source_revision:b,title:"Peer",blocks:[{block_id:"chosen",kind:"paragraph",ordinal:0,node_json:{},text_projection:"Chosen content",codec_status:"known"}]};
 const canvas=input==="canvas";
 const relative_path=canvas?"note.canvas":"note.md";
 const notes={...batch,members:[{...batch.members[0],relative_path},{...batch.members[1],relative_path:"peer.md"}]};
 const unresolved:IngestRelationsDto={...receipt,input_kind:canvas?"immutable_original_canvas":"immutable_original_markdown",relative_path,document:doc,added_relations:0,links:[{...receipt.links[0],...(canvas?{syntax:"canvas_file",canvas_node_id:"n-index"}:{}),target:canvas?"peer.md":"peer",embed:false,fragment:"Heading",fragment_is_block:false,status:"unresolved",reason:"fragment_resolution_not_supported",relation_id:null}]};
 let applies=0;
 bridge.call.mockImplementation(async(op,p)=>{
  if(op==="ingest_batch_get")return notes;
  if(op==="document_version")return p.document_id==="peer"?peer:p.version===2?saved:doc;
  if(op==="ingest_member_relations_apply")return ++applies===1?unresolved:{...unresolved,document:saved,added_relations:1};
  if(op==="document_graph")return {center:{document_id:"doc_a",version:p.version,content_sha256:p.version===1?c:b},edges:[]};
  throw new Error(op);
 });
 render(<IngestRelationsPanel {...props()} documents={[doc,peer]}/>);
 fireEvent.click(screen.getByRole("button",{name:"读取完整批次映射"}));await screen.findByLabelText("链接目标 peer.md");
 fireEvent.change(screen.getByLabelText("链接目标 peer.md"),{target:{value:"peer"}});
 fireEvent.click(screen.getByRole("button",{name:"确认映射并保存原件关系"}));await screen.findByLabelText("固定块映射 0");
 await waitFor(()=>expect(screen.getByLabelText("固定块映射 0")).toBeEnabled());
 fireEvent.change(screen.getByLabelText("固定块映射 0"),{target:{value:"chosen"}});
 fireEvent.click(screen.getByRole("button",{name:"确认映射并保存原件关系"}));await waitFor(()=>expect(applies).toBe(2));
 const calls=bridge.call.mock.calls.filter(([op])=>op==="ingest_member_relations_apply");
 expect(calls[0][1].body.fragment_bindings).toBeUndefined();
 expect(calls[1][1].body.fragment_bindings).toEqual([{link_ordinal:0,target_ordinal:1,fragment:"Heading",fragment_is_block:false,block_id:"chosen"}]);
 await waitFor(()=>expect(onApplied).toHaveBeenLastCalledWith(saved));
});

it("accepts an embed-only upgrade version increment and rejects an unadvanced version", async()=>{
 const attempt=freezeRelations(selection,batch,doc,[{ordinal:1,source_id:"src_b",source_revision:b}],false);
 const upgrade={...receipt,added_relations:0,updated_relations:1};
 expect(verifyRelationReceipt(attempt,upgrade,saved)).toEqual(saved);
 expect(()=>verifyRelationReceipt(attempt,{...upgrade,document:doc},doc)).toThrow("关系回执");
});

describe("folder relation readiness",()=>{
 it("names the queued source before save and lets the user reread its conversion",async()=>{
  const queued=structuredClone(batch);
  Object.assign(queued.members[0],{job_id:"queued-note",job_state:"queued"});
  bridge.call.mockResolvedValueOnce(queued);
  render(<IngestRelationsPanel {...props()}/>);await ready();
  const save=screen.getByRole("button",{name:"确认映射并保存原件关系"});
  expect(save).toBeDisabled();
  expect(screen.getByText(/note.md.*开始处理本批文件/)).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"读取完整批次映射"}));
  await waitFor(()=>expect(save).toBeEnabled());
  expect(screen.getByLabelText("链接目标 image.svg")).toHaveValue("source");
  expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["ingest_batch_get","ingest_batch_get"]);
 });
 it("blocks only a selected unfinished note target, not a fixed image with pending OCR",async()=>{
  const pendingBatch=structuredClone(batch);
  Object.assign(pendingBatch.members[1],{job_id:"image-job",job_state:"queued"});
  pendingBatch.members.push({...batch.members[0],ordinal:2,source_id:"src_c",relative_path:"速度.md",job_id:"target-job",job_state:"failed"});
  pendingBatch.expected_members=3;pendingBatch.registered_members=3;
  bridge.call.mockResolvedValueOnce(pendingBatch);
  render(<IngestRelationsPanel {...props()} documents={[doc,{...doc,source_id:"src_c",document_id:"doc_c"}]}/>);await ready();
  const save=screen.getByRole("button",{name:"确认映射并保存原件关系"});
  expect(save).toBeEnabled();
  const choice=screen.getByLabelText("链接目标 速度.md");
  fireEvent.change(choice,{target:{value:"doc_c"}});
  expect(save).toBeDisabled();
  expect(screen.getByText(/速度.md.*转换失败/)).toBeVisible();
  fireEvent.change(choice,{target:{value:""}});
  expect(save).toBeEnabled();
  expect(bridge.call).toHaveBeenCalledTimes(1);
 });
});

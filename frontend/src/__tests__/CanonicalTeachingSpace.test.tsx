import { useState } from "react";
import { PersonalAssetVisit } from "../presentation/personalAssetVisit";
import { beforeEach, expect, it, vi } from "vitest";
import { render as renderUi, renderHook, screen, waitFor, within, fireEvent } from "@testing-library/react";
import { useDiagnosticState } from "../presentation/diagnostics";
import userEvent from "@testing-library/user-event";
import { CanonicalTeachingSpace } from "../spaces/CanonicalTeachingSpace";
import { LearningDocumentDialog } from "../spaces/LearningDocumentDialog";
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";

const businessGlassMaterial=readFileSync(new NodeURL("../styles/business-glass.css",import.meta.url),"utf8");
const containedMaterialAuthority=readFileSync(new NodeURL("../styles/sideglass-authority.css",import.meta.url),"utf8");

// Legacy business-flow cases exercise the editing tools after the user explicitly opens them.
// The production overview remains closed by default; TeachingContentFirst tests that entry.
function render(...args: Parameters<typeof renderUi>) {
  const mounted = renderUi(...args);
  const edit = screen.queryByRole("button", {name:"新建记录或编辑草稿"});
  if (edit) fireEvent.click(edit);
  const disclosure = document.querySelector<HTMLDetailsElement>('details[aria-label="外部实践计划与文字记录"]');
  if (disclosure && !disclosure.open) fireEvent.click(disclosure.querySelector("summary")!);
  const preparationDirectory = document.querySelector<HTMLDetailsElement>(".stitch-teaching-preparations");
  if (preparationDirectory && !preparationDirectory.open) fireEvent.click(preparationDirectory.querySelector("summary")!);
  return mounted;
}
const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
vi.mock("../spaces/CanonicalLearningSpace",()=>({CanonicalLearningSpace:({initialItemKey}:{initialItemKey:string})=><div>真实练习入口 {initialItemKey}</div>}));
type Json=Record<string,any>;
let records:Json[], creates:Json[], withdrawn:Set<string>, preparations:Map<string,Json>;
function preparationSnapshot(body:Json,document_id:string,version=1) {
 const editor_json=structuredClone(body.editor_json);
 editor_json.content.forEach((node:Json,index:number)=>{node.attrs={...node.attrs,block_id:node.attrs?.block_id??`fixture_block_${index}`};});
 const blocks=editor_json.content.map((node:Json,ordinal:number)=>({block_id:node.attrs.block_id,kind:"paragraph",ordinal,node_json:structuredClone(node),text_projection:node.content?.map((n:Json)=>n.text).join("")??"",codec_status:"known"}));
 return {document_id,version,title:body.title,source_id:null,source_revision:null,editor_json,content_sha256:"a".repeat(64),text_projection:blocks.map((b:Json)=>b.text_projection).filter(Boolean).join("\n"),blocks,revision_basis:null};
}
async function preparationDocument(body:Json){return preparationSnapshot(body,await documentRequestIdentity(body.create_request_id));}
function view(record:Json){return {record,content_sha256:"a".repeat(64),withdrawn:withdrawn.has(record.record_id),scoring_status:"not_scored"};}
function record(id:string,kind="requirement",parent_id:string|null=null){return {schema:"archeaxis.teaching-record/v2",record_id:id,kind,knowledge_id:"knowledge_actual_v1",knowledge_version:"knowledge_actual_v1",course_id:null,parent_id,purpose:`目的 ${id}`,scope:"personal",privacy:"local_only",content:`正文 ${id}`,feedback_class:null,assessment_id:null,rubric_version:null,assisted:false,producer_kind:"human_authored"};}
function Harness({initial="08"}:{initial?:string}){const [page,setPage]=useState(initial);return <CanonicalTeachingSpace pageId={page} onOpenPage={setPage}/>;}
beforeEach(()=>{records=[];creates=[];withdrawn=new Set();preparations=new Map();bridge.call.mockReset();bridge.call.mockImplementation(async(op:string,p:Json={})=>{
 if(op==="teaching_list")return {items:records.map(view),next_cursor:null};
 if(op==="search")return {items:[{knowledge_id:"knowledge_actual_v1",head:"实际来源知识"}]};
 if(op==="knowledge_get")return {knowledge_id:"knowledge_actual_v1",status:"accepted"};
 if(op==="course_list")return {items:[],next_cursor:null};
 if(op==="teaching_create"){creates.push(p.body);const existing=records.find(row=>row.record_id===p.body.record_id);if(!existing)records.push(p.body);return {item:view(existing??p.body),duplicate:!!existing};}
 if(op==="teaching_get"){const found=records.find(row=>row.record_id===p.record_id);if(!found)throw new Error("not found");return view(found);}
 if(op==="teaching_withdraw"){withdrawn.add(p.body.record_id);return {withdrawal_id:p.body.withdrawal_id,record_id:p.body.record_id,duplicate:false,affected_record_ids:[p.body.record_id]};}
 if(op==="teaching_import_preview")return {valid:true,record_count:p.body.records.length,duplicate_count:0,package_sha256:p.body.package_sha256};
 if(op==="teaching_import"){records.push(...p.body.records);return {items:p.body.records.map(view),duplicate_count:0,package_sha256:p.body.package_sha256};}
 if(op==="document_create"){const doc=await preparationDocument(p.body);if(!preparations.has(doc.document_id))preparations.set(doc.document_id,doc);return preparations.get(doc.document_id);}
 if(op==="document_draft"){const previous=preparations.get(p.document_id);if(!previous||previous.version!==p.body.expected_version)throw new Error("CAS conflict");const doc=preparationSnapshot({...p.body,title:previous.title},p.document_id,previous.version+1);preparations.set(doc.document_id,doc);return doc;}
 if(op==="document_get"||op==="document_version"){const doc=preparations.get(p.document_id);if(!doc)throw new Error("preparation not found");return structuredClone(doc);}
 if(op==="documents_list")return {documents:[...preparations.values()].map(({document_id,source_id,source_revision,title,version,content_sha256})=>({document_id,source_id,source_revision,title,version,content_sha256})),next_cursor:null,snapshot_count:preparations.size};
 throw new Error(op);
});});

it.each(["identity","version","title","source","body","projection","block","digest"])("SIMULATED preparation rejects a consistent but wrong %s in save ACK and readback",async(field)=>{
 const original=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation(async(op:string,p:Json)=>{
  const value=await original(op,p);
  if(op!=="document_create"&&op!=="document_get"&&op!=="document_version")return value;
  const wrong=structuredClone(value);
  if(field==="identity")wrong.document_id="other_document";
  if(field==="version")wrong.version=8;
  if(field==="title")wrong.title="unrelated title";
  if(field==="source")wrong.source_id="unrequested_source";
  if(field==="body")wrong.editor_json.content[0].content[0].text="changed persisted text";
  if(field==="projection")wrong.text_projection="changed projection";
  if(field==="block")wrong.blocks[0].text_projection="changed block";
  if(field==="digest")wrong.content_sha256="not-a-sha256";
  if(field==="identity")preparations.set(wrong.document_id,wrong);
  return wrong;
 });
 const user=userEvent.setup();render(<Harness/>);await user.type(screen.getByRole("textbox",{name:"内容"}),"保留原文");await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));
 await screen.findByText(/操作未确认完成/);expect(screen.queryByText(/正文草稿已保存并核对/)).not.toBeInTheDocument();expect(screen.getByRole("textbox",{name:"内容"})).toHaveValue("保留原文");
});

it("SIMULATED practice needs a contribution beyond spacing changes to the outline", async () => {
 const user = userEvent.setup();
 render(<Harness/>);
 await user.click(screen.getByRole("button", {name:"准备实践文字草稿"}));
 const input = screen.getByRole<HTMLTextAreaElement>("textbox", {name:"内容"});
 await waitFor(() => expect(input.value).toContain("想练习什么"));
 await chooseSource(user);
 const submit = screen.getByRole("button", {name:"保存内容记录"});
 const spaced = input.value.replaceAll("\n", "\n　\u200b") + "  ";
 fireEvent.change(input, {target:{value:spaced}});
 await user.click(submit);
 expect(creates).toHaveLength(0);
 expect(input).toHaveFocus();
 fireEvent.change(input, {target:{value:spaced+"区分原件和预印本版本"}});
 await user.click(submit);
 await waitFor(() => expect(creates).toHaveLength(1));
 expect(creates[0].content).toBe(spaced+"区分原件和预印本版本");
});

it.each(["body","digest","version"])("SIMULATED valid save ACK followed by wrong %s readback remains unconfirmed",async(field)=>{
 const original=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation(async(op:string,p:Json)=>{const value=await original(op,p);if(op!=="document_get")return value;const wrong=structuredClone(value);if(field==="body")wrong.editor_json.content[0].content[0].text="晚到的其他正文";if(field==="digest")wrong.content_sha256="b".repeat(64);if(field==="version")wrong.version++;return wrong;});
 const user=userEvent.setup();render(<Harness/>);await user.type(screen.getByRole("textbox",{name:"内容"}),"仍未确认的正文");await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(/操作未确认完成/);expect(screen.queryByText(/正文草稿已保存并核对/)).not.toBeInTheDocument();expect(screen.getByRole("textbox",{name:"内容"})).toHaveValue("仍未确认的正文");
});

it("SIMULATED preparation keeps empty paragraphs and updates the same document with exact CAS revision",async()=>{
 const user=userEvent.setup();render(<Harness/>);const input=screen.getByRole("textbox",{name:"内容"});await user.type(input,"第一行\n\n第二行\n");await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(/正文草稿已保存并核对/);
 const [id,first]=[...preparations.entries()][0];expect(first.editor_json.content).toHaveLength(4);expect(first.text_projection).toBe("第一行\n第二行");
 const diagnostics=renderHook(useDiagnosticState);await user.click(screen.getByRole("button",{name:"查看诊断：准备草稿文档详细信息"}));
 expect(diagnostics.result.current.entries[0].payload).toEqual({document_id:id,version:1,title:first.title});expect(screen.queryByText(id)).not.toBeInTheDocument();
 await user.type(input,"第三行");await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(new RegExp("已保存文档第 2 版"));expect(preparations.size).toBe(1);expect(preparations.get(id)?.editor_json.content).toHaveLength(4);expect(bridge.call).toHaveBeenCalledWith("document_draft",expect.objectContaining({document_id:id,body:expect.objectContaining({expected_version:1})}));
});
async function chooseSource(user:ReturnType<typeof userEvent.setup>){await user.click(screen.getByRole("button",{name:"搜索来源知识"}));await user.click(await screen.findByRole("button",{name:"实际来源知识"}));await screen.findByText(/已核对来源知识的固定版本/);expect(bridge.call).toHaveBeenCalledWith("knowledge_get",{id:"knowledge_actual_v1"});}
it("SIMULATED remount reopens exact plain paragraphs and saves the latest document with CAS",async()=>{
 const user=userEvent.setup();const first=render(<Harness/>);await user.type(screen.getByRole("textbox",{name:"用途"}),"再次备课");await user.type(screen.getByRole("textbox",{name:"内容"}),"甲\n\n乙\n");await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(/正文草稿已保存并核对/);const id=[...preparations.keys()][0];first.unmount();render(<Harness/>);
 await user.click(screen.getByRole("button",{name:"读取准备文档列表"}));await user.click(await screen.findByRole("button",{name:"重开正文 · 再次备课"}));await screen.findByText(/准备正文已从本地文档重开/);expect(screen.getByRole("textbox",{name:"内容"})).toHaveValue("甲\n\n乙\n");expect(screen.getByRole("textbox",{name:"用途"})).toHaveValue("再次备课");await user.type(screen.getByRole("textbox",{name:"内容"}),"丙");await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(new RegExp("已保存文档第 2 版"));expect(preparations.size).toBe(1);expect(bridge.call).toHaveBeenCalledWith("document_draft",expect.objectContaining({document_id:id,body:expect.objectContaining({expected_version:1})}));expect(creates).toHaveLength(0);
});
it.each(["rich","metadata","source","identity","projection","block","bounds"])("SIMULATED preparation reopening refuses %s without reducing or overwriting original content",async(field)=>{
 const original=preparationSnapshot({title:"原件",editor_json:{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"原文"}]}]}},"original_plain",4);
 const bad:Json=structuredClone(original);if(field==="rich")bad.editor_json.content[0].content[0].marks=[{type:"bold"}];if(field==="metadata")bad.editor_json.attrs={retained_metadata:"必须保留"};if(field==="source")bad.source_id="source_actual";if(field==="projection")bad.text_projection="不一致";if(field==="block")bad.blocks[0].codec_status="opaque";if(field==="bounds")bad.title="字".repeat(513);preparations.set(original.document_id,bad);
 const base=bridge.call.getMockImplementation()!;bridge.call.mockImplementation(async(op:string,p:Json)=>{const value=await base(op,p);if(op==="document_get"&&field==="identity")value.document_id="different_identity";return value;});
 const user=userEvent.setup();render(<Harness/>);await user.click(screen.getByRole("button",{name:"读取准备文档列表"}));await user.click(await screen.findByRole("button",{name:`重开正文 · ${bad.title}`}));await screen.findByText(/操作未确认完成/);expect(screen.getByRole("textbox",{name:"内容"})).toHaveValue("");expect(preparations.get(original.document_id)).toEqual(bad);expect(bridge.call.mock.calls.some(([op])=>["document_create","document_draft","teaching_create"].includes(op))).toBe(false);
});
it("SIMULATED reopening preserves dirty text and never reads a replacement document",async()=>{
 preparations.set("existing",preparationSnapshot({title:"已存正文",editor_json:{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"已存"}]}]}},"existing"));const user=userEvent.setup();render(<Harness/>);await user.click(screen.getByRole("button",{name:"读取准备文档列表"}));await user.type(screen.getByRole("textbox",{name:"内容"}),"未存文字");await user.click(screen.getByRole("button",{name:"重开正文 · 已存正文"}));await screen.findByText(/当前准备正文尚未保存或保存未确认/);expect(screen.getByRole("textbox",{name:"内容"})).toHaveValue("未存文字");expect(bridge.call).not.toHaveBeenCalledWith("document_get",expect.anything());
});
it("SIMULATED failed document listing is unconfirmed and is never shown as empty",async()=>{
 const base=bridge.call.getMockImplementation()!;bridge.call.mockImplementation((op:string,p:Json)=>op==="documents_list"?Promise.reject(new Error("offline")):base(op,p));const user=userEvent.setup();render(<Harness/>);await user.click(screen.getByRole("button",{name:"读取准备文档列表"}));await screen.findByText(/操作未确认完成/);expect(screen.queryByText("本地文档列表为空。")).not.toBeInTheDocument();
});
it("SIMULATED preparation reopens the current head instead of saving with a stale list revision",async()=>{
 const doc=preparationSnapshot({title:"当前正文",editor_json:{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"版本一"}]}]}},"current_head");preparations.set(doc.document_id,doc);const user=userEvent.setup();render(<Harness/>);await user.click(screen.getByRole("button",{name:"读取准备文档列表"}));await screen.findByRole("button",{name:"重开正文 · 当前正文"});preparations.set(doc.document_id,preparationSnapshot({title:doc.title,editor_json:{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"版本四"}]}]}},doc.document_id,4));await user.click(screen.getByRole("button",{name:"重开正文 · 当前正文"}));await screen.findByText(/准备正文已从本地文档重开，当前为第 4 版/);expect(screen.getByText("列表第 1 版 · 打开最新版")).toBeVisible();expect(screen.getByRole("textbox",{name:"内容"})).toHaveValue("版本四");await user.type(screen.getByRole("textbox",{name:"内容"}),"编辑");await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(/已保存文档第 5 版/);expect(bridge.call).toHaveBeenCalledWith("document_draft",expect.objectContaining({document_id:doc.document_id,body:expect.objectContaining({expected_version:4})}));
});
it("SIMULATED preparation rejects duplicate listing identities without showing a false empty list",async()=>{
 const doc=preparationSnapshot({title:"重复",editor_json:{type:"doc",content:[{type:"paragraph"}]}},"duplicate_doc");preparations.set(doc.document_id,doc);const base=bridge.call.getMockImplementation()!;bridge.call.mockImplementation(async(op:string,p:Json)=>{const value=await base(op,p);if(op==="documents_list")value.documents.push(value.documents[0]);return value;});const user=userEvent.setup();render(<Harness/>);await user.click(screen.getByRole("button",{name:"读取准备文档列表"}));await screen.findByText(/操作未确认完成/);expect(screen.queryByRole("button",{name:"重开正文 · 重复"})).not.toBeInTheDocument();expect(screen.queryByText("本地文档列表为空。")).not.toBeInTheDocument();
});
it.each(["10","12"])("SIMULATED %s distinguishes a saved preparation from the next edit and an unsubmitted record",async initial=>{
 const user=userEvent.setup();render(<Harness initial={initial}/>);await screen.findByText(/本页尚无已保存记录/);
 await fill(user,"版本一");await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));
 await screen.findByText(/正文草稿已保存并核对/);
 expect(screen.getByText(initial==="10"?"独立正文已保存 · 正式关联未提交":"内容记录待保存")).toBeVisible();
 if(initial==="10"){expect(screen.queryByText("内容记录待保存")).toBeNull();expect(creates).toHaveLength(0);}
 const content=screen.getByLabelText("内容");await user.type(content,"，继续编辑");
 expect(screen.queryByText(/正文草稿已保存并核对/)).toBeNull();
 expect(screen.getByText("已核对文档第 1 版，当前改动未保存。")).toBeVisible();
 await user.clear(screen.getByLabelText("用途"));await user.clear(content);
 expect(screen.getByText("已核对文档第 1 版，当前改动未保存。")).toBeVisible();
 await user.click(screen.getByRole("button",{name:"读取准备文档列表"}));
 await user.click(await screen.findByRole("button",{name:"重开正文 · 版本一"}));
 await screen.findByText(/当前准备正文尚未保存/);expect(content).toHaveValue("");
 expect([...preparations.values()][0].text_projection).toBe("内容 版本一");
 expect(creates).toHaveLength(0);
});
it("SIMULATED body draft saving preserves unsaved purpose changes instead of marking a title rename saved",async()=>{
 const user=userEvent.setup();const dirty:unknown[]=[];const listener=(event:Event)=>dirty.push((event as CustomEvent<{owner:string;dirty:boolean}>).detail.dirty);window.addEventListener("archeaxis-draft-dirty",listener);
 try{render(<Harness/>);await user.type(screen.getByRole("textbox",{name:"用途"}),"原始用途");await user.type(screen.getByRole("textbox",{name:"内容"}),"原始正文");await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(/正文草稿已保存并核对/);const id=[...preparations.keys()][0];await user.clear(screen.getByRole("textbox",{name:"用途"}));await user.type(screen.getByRole("textbox",{name:"用途"}),"未存的新用途");await user.type(screen.getByRole("textbox",{name:"内容"}),"追加正文");await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(/用途改动仍留在当前表单/);expect(preparations.get(id)?.title).toBe("原始用途");expect(screen.getByRole("textbox",{name:"用途"})).toHaveValue("未存的新用途");expect(dirty.at(-1)).toBe(true);await user.click(screen.getByRole("button",{name:"读取准备文档列表"}));await user.click(await screen.findByRole("button",{name:"重开正文 · 原始用途"}));await screen.findByText(/当前准备正文尚未保存或保存未确认/);expect(screen.getByRole("textbox",{name:"用途"})).toHaveValue("未存的新用途");}finally{window.removeEventListener("archeaxis-draft-dirty",listener);}
});
it("SIMULATED draft rejects consistent wrong title ACK and readback against the frozen existing title",async()=>{
 const user=userEvent.setup();render(<Harness/>);await user.type(screen.getByRole("textbox",{name:"用途"}),"冻结标题");await user.type(screen.getByRole("textbox",{name:"内容"}),"正文");await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(/正文草稿已保存并核对/);const base=bridge.call.getMockImplementation()!;bridge.call.mockImplementation(async(op:string,p:Json)=>{const value=await base(op,p);if(op==="document_draft"||op==="document_get")value.title="另一个标题";return value;});await user.type(screen.getByRole("textbox",{name:"内容"}),"保留改动");await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(/操作未确认完成/);expect(screen.getByRole("textbox",{name:"内容"})).toHaveValue("正文保留改动");expect(screen.queryByText(/已保存文档第 2 版/)).not.toBeInTheDocument();
});
it("SIMULATED starting a new preparation preserves current text and creates another document without replacing the original",async()=>{
 const user=userEvent.setup();render(<Harness/>);await user.type(screen.getByRole("textbox",{name:"用途"}),"原始标题");await user.type(screen.getByRole("textbox",{name:"内容"}),"保留原件");await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(/正文草稿已保存并核对/);const original=structuredClone([...preparations.values()][0]);await user.clear(screen.getByRole("textbox",{name:"用途"}));await user.type(screen.getByRole("textbox",{name:"用途"}),"新标题");await user.click(screen.getByRole("button",{name:"作为新准备草稿"}));await screen.findByText(/当前用途与正文保留为新准备草稿/);expect(screen.getByRole("textbox",{name:"内容"})).toHaveValue("保留原件");expect(preparations.size).toBe(1);await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(/正文草稿已保存并核对/);expect(preparations.size).toBe(2);expect(preparations.get(original.document_id)).toEqual(original);expect([...preparations.values()].some(doc=>doc.document_id!==original.document_id&&doc.title==="新标题")).toBe(true);expect(bridge.call).not.toHaveBeenCalledWith("document_draft",expect.anything());
});
async function fill(user:ReturnType<typeof userEvent.setup>,purpose:string){await user.type(screen.getByRole("textbox",{name:"用途"}),purpose);await user.type(screen.getByRole("textbox",{name:"内容"}),`内容 ${purpose}`);}
async function save(user:ReturnType<typeof userEvent.setup>){await user.click(screen.getByRole("button",{name:"保存内容记录"}));await screen.findByText("内容记录已保存；仍为不计分的个人记录。");}
it.each(["09","10","11","12"])("SIMULATED %s opens parent details on keyboard submission without dispatch or loss of text",async initial=>{
 const user=userEvent.setup();render(<Harness initial={initial}/>);await screen.findByText(/本页尚无已保存记录/);
 await fill(user,"保留原文");
 const parent=screen.getByLabelText("父记录"), properties=parent.closest("details")!;
 expect(properties.open).toBe(false);
 screen.getByRole("button",{name:"保存内容记录"}).focus();await user.keyboard("{Enter}");
 const alert=await screen.findByRole("alert");
 expect(alert).toHaveTextContent(/内容记录未提交，.*父记录/);
 expect(properties.open).toBe(true);expect(parent).toHaveFocus();
 expect(parent).toHaveAttribute("aria-describedby",alert.id);expect(parent).toHaveAttribute("aria-required","true");
 expect(screen.getByLabelText("内容")).toHaveValue("内容 保留原文");
 expect(screen.queryByText(/操作未确认完成|上次写入尚未确认/)).not.toBeInTheDocument();
 expect(bridge.call.mock.calls.some(([op])=>op==="teaching_create")).toBe(false);
});
it.each([["08","requirement","需求"],["09","proposal","表达方案"],["10","delivery","交付"]])(
 "shows and focuses the record opened from the end of the %s history",async(page,kind,label)=>{
  records=Array.from({length:16},(_,i)=>record("history_"+(i+1),kind));
  const user=userEvent.setup();
  renderUi(<Harness initial={page}/>);
  const last=await screen.findByRole("button",{name:label+" · 目的 history_16"});
  last.focus();
  await user.keyboard("{Enter}");
  const article=await screen.findByRole("article",{name:"已保存内容记录"});
  expect(article).toHaveTextContent("正文 history_16");
  expect(within(article).getByRole("heading",{name:label+" · 目的 history_16"})).toHaveFocus();
  expect(bridge.call).toHaveBeenCalledWith("teaching_get",{record_id:"history_16"});
 }
);

it("keeps the user's new focus when a history read finishes late",async()=>{
 records=[record("slow")];
 renderUi(<><Harness/><button type="button">其他工作</button></>);
 const trigger=await screen.findByRole("button",{name:"需求 · 目的 slow"});
 let resolve!:(item:Json)=>void;
 const reply=new Promise<Json>(done=>{resolve=done;});
 bridge.call.mockReturnValueOnce(reply);
 trigger.focus();
 fireEvent.click(trigger);
 const other=screen.getByRole("button",{name:"其他工作"});
 other.focus();
 resolve(view(records[0]));
 expect(await screen.findByRole("article",{name:"已保存内容记录"})).toHaveTextContent("正文 slow");
 expect(other).toHaveFocus();
});

it("SIMULATED 08 focuses a missing source, purpose, body and byte overflow in turn and keeps the draft editable",async()=>{
 const user=userEvent.setup();render(<Harness/>);await screen.findByText(/本页尚无已保存记录/);
 const submit=screen.getByRole("button",{name:"保存内容记录"});
 await user.click(submit);expect(screen.getByLabelText("查找来源知识")).toHaveFocus();
 await chooseSource(user);await user.click(submit);
 const purpose=screen.getByLabelText("用途"), content=screen.getByLabelText("内容");
 expect(purpose).toHaveFocus();expect(screen.getByRole("alert")).toHaveTextContent("请填写用途");
 fireEvent.change(purpose,{target:{value:"测".repeat(171)}});await user.click(submit);
 expect(purpose).toHaveFocus();expect(screen.getByRole("alert")).toHaveTextContent("512 字节");
 fireEvent.change(purpose,{target:{value:"交流"}});await user.click(submit);
 expect(content).toHaveFocus();expect(screen.getByRole("alert")).toHaveTextContent("请填写内容");
 expect(screen.getByLabelText("父记录").closest("details")!.open).toBe(false);
 expect(creates).toHaveLength(0);await user.type(content,"原文");await save(user);
 expect(creates).toHaveLength(1);expect(creates[0]).toMatchObject({purpose:"交流",content:"原文",parent_id:null});
});
it("SIMULATED 12 points to the missing classification after keeping an explicit parent, then sends only one corrected request",async()=>{
 records=[record("original_observation","observation")];const user=userEvent.setup();render(<Harness initial="12"/>);
 await screen.findByText(/本页尚无已保存记录/);
 const parent=screen.getByLabelText("父记录"),summary=screen.getByText("记录属性与关联");
 await user.click(summary);await user.selectOptions(parent,"original_observation");await user.click(summary);
 await fill(user,"我的反馈");await user.click(screen.getByRole("button",{name:"保存内容记录"}));
 const field=screen.getByLabelText("反馈分类");expect(field).toHaveFocus();expect(field.closest("details")!.open).toBe(true);
 expect(field).toHaveAccessibleDescription("内容记录未提交，请选择反馈分类。");expect(parent).toHaveValue("original_observation");
 expect(creates).toHaveLength(0);await user.selectOptions(field,"expression_fit");
 expect(field).not.toHaveAttribute("aria-invalid");await save(user);expect(creates).toHaveLength(1);
 expect(creates[0]).toMatchObject({parent_id:"original_observation",kind:"feedback",feedback_class:"expression_fit",content:"内容 我的反馈"});
 await user.type(screen.getByLabelText("内容"),"下一条反馈");expect(screen.queryByText(/内容记录已保存/)).toBeNull();expect(screen.getByText("内容记录待保存")).toBeVisible();
});
it("SIMULATED 10 reports a failed knowledge preflight as unsent and allows editing",async()=>{
 records=[record("original_plan","proposal","req_1")];
 const previous=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation((op:string,p:Json)=>op==="knowledge_get"?Promise.reject(new Error("source unavailable")):previous(op,p));
 const user=userEvent.setup();render(<Harness initial="10"/>);await screen.findByText(/本页尚无已保存记录/);
 await user.click(screen.getByText("记录属性与关联"));await user.selectOptions(screen.getByLabelText("父记录"),"original_plan");await fill(user,"保留交付内容");
 await user.click(screen.getByRole("button",{name:"保存内容记录"}));
 expect(await screen.findByRole("alert")).toHaveTextContent(/内容记录未提交/);
 expect(screen.queryByText(/操作未确认完成|上次写入尚未确认/)).not.toBeInTheDocument();
 expect(screen.getByLabelText("内容")).toBeEnabled();expect(creates).toHaveLength(0);
});
it("SIMULATED complete requirement/proposal/delivery/teachback/feedback/revision/redelivery sends the actual parent IDs",async()=>{
 const user=userEvent.setup();render(<Harness/>);await chooseSource(user);await user.selectOptions(screen.getByLabelText("记录类型"),"requirement");await fill(user,"初始需求");await save(user);
 const requirement=creates[0];expect(requirement.parent_id).toBeNull();
 const stages=[{page:"讲解方案与预览",kind:"proposal",label:"方案"},{page:"学习内容与版本",kind:"delivery",label:"交付"},{page:"复述练习",kind:"teach_back",label:"独立复述"},{page:"反馈与修订",kind:"feedback",label:"反馈"},{page:"反馈与修订",kind:"revision",label:"修订"},{page:"学习内容与版本",kind:"delivery",label:"再次交付"}];
 let delivery:Json|undefined, feedback:Json|undefined, previous=requirement;
 for(const stage of stages){await user.click(screen.getByRole("button",{name:stage.page}));await user.selectOptions(screen.getByLabelText("记录类型"),stage.kind);const parent=stage.kind==="feedback"?delivery!:stage.kind==="revision"?feedback!:previous;await user.selectOptions(screen.getByLabelText("父记录"),parent.record_id);await fill(user,stage.label);if(stage.kind==="feedback"){await user.selectOptions(screen.getByLabelText("反馈分类"),screen.getByRole("option",{name:"表达是否合适"}));expect(screen.getByLabelText("反馈分类")).toHaveValue("expression_fit");}if(stage.kind==="teach_back")await user.click(screen.getByLabelText("使用了辅助（不自动判定行为者）"));await save(user);const saved=creates.at(-1)!;expect(saved.parent_id).toBe(parent.record_id);expect(saved.knowledge_id).toBe("knowledge_actual_v1");expect(saved.knowledge_version).toBe("knowledge_actual_v1");if(stage.kind==="delivery")delivery=saved;if(stage.kind==="feedback"){feedback=saved;expect(saved.feedback_class).toBe("expression_fit");}if(stage.kind==="teach_back"){expect(saved.assisted).toBe(true);expect(saved.assessment_id).toBeNull();}previous=saved;}
 expect(new Set(creates.map(row=>row.record_id)).size).toBe(7);expect(creates.every(row=>/^teaching_[A-Za-z0-9-]+$/.test(row.record_id))).toBe(true);const savedArticle=screen.getByRole("article",{name:"已保存内容记录"});expect(within(savedArticle).getByText(/记录有效，不计分/)).toBeInTheDocument();
  const diagnostics=renderHook(useDiagnosticState);await user.click(within(savedArticle).getByRole("button",{name:"查看诊断：教学记录与关联详细信息"}));
  expect(diagnostics.result.current.entries[0].payload).toMatchObject({record:{record_id:previous.record_id,knowledge_id:"knowledge_actual_v1"},scoring_status:"not_scored"});expect(bridge.call).not.toHaveBeenCalledWith("learning_review",expect.anything());
},15000);
it("persists incomplete preparation body without knowledge then keeps formal registration separate",async()=>{const user=userEvent.setup();render(<Harness/>);await user.type(screen.getByRole("textbox",{name:"内容"}),"只有不完整准备正文");await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(/正文草稿已保存并核对/);expect(bridge.call).toHaveBeenCalledWith("document_create",{body:{create_request_id:expect.stringMatching(/^preparation_[A-Za-z0-9_-]+$/),title:"教学准备草稿",editor_json:{type:"doc",content:[{type:"paragraph",attrs:{block_id:expect.stringMatching(/^[a-f0-9-]{36}$/)},content:[{type:"text",text:"只有不完整准备正文"}]}]}}});expect(bridge.call).toHaveBeenCalledWith("document_get",{document_id:[...preparations.keys()][0]});expect(creates).toHaveLength(0);await user.click(screen.getByRole("button",{name:"保存内容记录"}));await screen.findByText(/内容记录未提交，.*来源知识/);expect(screen.getByLabelText("查找来源知识")).toHaveFocus();expect(creates).toHaveLength(0);});
it("recovers an uncertain create by reading the original frozen record without a second write",async()=>{
 const original=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation(async(op:string,p:Json)=>{
   const result=await original(op,p);
   if(op==="teaching_create")throw new Error("reply lost after persistence");
   return result;
 });
 const user=userEvent.setup();render(<Harness/>);await chooseSource(user);
 await user.selectOptions(screen.getByLabelText("记录类型"),"requirement");await fill(user,"不确定保存");
 await user.click(screen.getByRole("button",{name:"保存内容记录"}));
 await screen.findByText(/上次写入尚未确认/);expect(screen.queryByText(/内容记录未提交/)).not.toBeInTheDocument();
 expect(screen.getByRole("textbox",{name:"内容"})).toBeDisabled();
 expect(creates).toHaveLength(1);
 const frozen=structuredClone(creates[0]);
 expect(frozen).toMatchObject({purpose:"不确定保存",content:"内容 不确定保存",knowledge_id:"knowledge_actual_v1"});
 const beforeRetry=bridge.call.mock.calls.length;
 await user.click(screen.getByRole("button",{name:"重试同一记录"}));
 await screen.findByText("已读回同一客户端记录，未重复创建。");
 expect(bridge.call.mock.calls.slice(beforeRetry)).toEqual([["teaching_get",{record_id:frozen.record_id}]]);
 expect(creates).toEqual([frozen]);expect(records).toEqual([frozen]);
});
it("cannot derive from a withdrawn parent or substitute arbitrary parent IDs",async()=>{records=[record("withdrawn_requirement")];withdrawn.add(records[0].record_id);const user=userEvent.setup();render(<Harness initial="09"/>);await screen.findByText(/本页尚无已保存记录/);expect(screen.queryByRole("option",{name:"需求 · 目的 withdrawn_requirement"})).not.toBeInTheDocument();await chooseSource(user);await fill(user,"无父方案");await user.click(screen.getByRole("button",{name:"保存内容记录"}));await screen.findByText(/内容记录未提交，.*父记录/);expect(screen.getByLabelText("父记录")).toHaveFocus();expect(creates).toHaveLength(0);});
it("failed list remains a failure and is never empty success",async()=>{bridge.call.mockRejectedValue(new Error("Core refused actor"));render(<Harness/>);await screen.findByText("内容记录读取失败，请刷新内容记录。");expect(screen.queryByText(/本页尚无已保存记录/)).not.toBeInTheDocument();});
it("refresh failure hides a previous empty-success statement instead of labeling the failed read empty",async()=>{const user=userEvent.setup();render(<Harness/>);await screen.findByText(/本页尚无已保存记录/);bridge.call.mockRejectedValue(new Error("Core unavailable on refresh"));await user.click(screen.getByRole("button",{name:"刷新内容记录"}));await screen.findByText("内容记录读取失败，请刷新内容记录。");expect(screen.queryByText(/本页尚无已保存记录/)).not.toBeInTheDocument();});
it("withdraw cancellation writes nothing; confirmation uses the actual selected ID and reads back withdrawn",async()=>{records=[record("req_live")];const user=userEvent.setup();render(<Harness/>);await user.click(await screen.findByRole("button",{name:"需求 · 目的 req_live"}));await user.click(screen.getByRole("button",{name:"审阅撤回记录"}));await user.click(screen.getByRole("button",{name:"取消撤回"}));expect(bridge.call).not.toHaveBeenCalledWith("teaching_withdraw",expect.anything());await user.click(screen.getByRole("button",{name:"审阅撤回记录"}));await user.type(screen.getByLabelText("撤回原因"),"人工审阅后撤回");await user.click(screen.getByRole("button",{name:"确认撤回"}));await screen.findByText(/撤回已读回/);const args=bridge.call.mock.calls.find(([op])=>op==="teaching_withdraw")![1];expect(args.body.record_id).toBe("req_live");expect(args.body.reason).toBe("人工审阅后撤回");expect(withdrawn.has("req_live")).toBe(true);});
it("file JSON requires Core preview and separate confirmation, imports exact selected bundle without running material",async()=>{const user=userEvent.setup();render(<Harness initial="16"/>);const bundle={schema:"archeaxis.teaching-exchange/v2",records:[{...record("external_record"),producer_kind:"external_material"}],package_sha256:"b".repeat(64)};const file=new File([JSON.stringify(bundle)],"manual.json",{type:"application/json"});Object.defineProperty(file,"text",{value:async()=>JSON.stringify(bundle)});const nativeChooser=screen.getByLabelText("选择人工交换 JSON");expect(nativeChooser).toHaveAttribute("type","file");expect(nativeChooser).toHaveAttribute("accept","application/json,.json");expect(nativeChooser.closest("label")).toHaveClass("exchange-choose-file");expect(screen.getByText("选择人工交换文件",{exact:true})).toBeVisible();await user.upload(nativeChooser,file);await screen.findByText(/已读取用户选择的JSON/);await user.click(screen.getByRole("button",{name:"检查交换文件"}));await screen.findByRole("alertdialog",{name:"确认人工交换导入"});expect(bridge.call).not.toHaveBeenCalledWith("teaching_import",expect.anything());await user.click(screen.getByRole("button",{name:"确认人工导入"}));await screen.findByText(/人工导入已读回 1 条/);expect(bridge.call).toHaveBeenCalledWith("teaching_import_preview",{body:bundle});expect(bridge.call).toHaveBeenCalledWith("teaching_import",{body:bundle});expect(bridge.call.mock.calls.some(([op])=>["job_execute","learning_review","assessment_create"].includes(op))).toBe(false);});
it("new file invalidates an old delayed preview and cannot import the wrong bundle",async()=>{let resolvePreview:(v:unknown)=>void=()=>{};const original=bridge.call.getMockImplementation()!;bridge.call.mockImplementation((op:string,p:Json)=>op==="teaching_import_preview"?new Promise(resolve=>{resolvePreview=resolve;}):original(op,p));const user=userEvent.setup();render(<Harness initial="16"/>);const bundle={schema:"archeaxis.teaching-exchange/v2",records:[record("external_record")],package_sha256:"c".repeat(64)};const file=new File([JSON.stringify(bundle)],"manual.json",{type:"application/json"});Object.defineProperty(file,"text",{value:async()=>JSON.stringify(bundle)});await user.upload(screen.getByLabelText("选择人工交换 JSON"),file);await user.click(screen.getByRole("button",{name:"检查交换文件"}));expect(screen.getByLabelText("选择人工交换 JSON")).toBeDisabled();resolvePreview({valid:true,record_count:1,duplicate_count:0,package_sha256:bundle.package_sha256});await screen.findByRole("alertdialog",{name:"确认人工交换导入"});const second={...bundle,package_sha256:"d".repeat(64),records:[record("second_external")]};const other=new File([JSON.stringify(second)],"second.json",{type:"application/json"});Object.defineProperty(other,"text",{value:async()=>JSON.stringify(second)});fireEvent.change(screen.getByLabelText("选择人工交换 JSON"),{target:{files:[other]}});await waitFor(()=>expect(screen.queryByRole("alertdialog",{name:"确认人工交换导入"})).not.toBeInTheDocument());expect(bridge.call).not.toHaveBeenCalledWith("teaching_import",expect.anything());});
it("corrupt JSON never reaches import or preview",async()=>{const user=userEvent.setup();render(<Harness initial="16"/>);const bad=new File(["{"],"bad.json",{type:"application/json"});Object.defineProperty(bad,"text",{value:async()=>"{"});await user.upload(screen.getByLabelText("选择人工交换 JSON"),bad);await screen.findByText("交换JSON读取失败；未导入。");expect(screen.getByRole("button",{name:"检查交换文件"})).toBeDisabled();expect(bridge.call).not.toHaveBeenCalledWith("teaching_import_preview",expect.anything());});
it("binds Teach-back to the real parent course/knowledge assessment without inventing a score",async()=>{records=[{...record("delivery_assessed","delivery","proposal_actual"),course_id:"course_actual"}];const original=bridge.call.getMockImplementation()!;bridge.call.mockImplementation((op:string,p:Json)=>{
 if(op==="course_get")return Promise.resolve({stale:false,manifest:{manifest_id:"course_actual",artifacts:[{artifact_id:"lesson_actual",artifact_type:"lesson",renderer:"native-lesson"}]},bindings:[{knowledge_id:"knowledge_actual_v1",knowledge_version:"knowledge_actual_v1"}]});
 if(op==="assessment_get")return Promise.resolve({assessment_id:"assessment_actual",knowledge_id:"knowledge_actual_v1",knowledge_version:"knowledge_actual_v1",item_key:"course:course_actual:artifact:lesson_actual"});return original(op,p);
 });const user=userEvent.setup();render(<Harness initial="11"/>);await waitFor(()=>expect(screen.getByRole("option",{name:"交付 · 目的 delivery_assessed"})).toBeInTheDocument());await user.selectOptions(screen.getByLabelText("父记录"),"delivery_assessed");await user.click(screen.getByRole("button",{name:"核对父课程并读取练习入口"}));await user.click(screen.getByRole("button",{name:"读取绑定的真实学习问题"}));await screen.findByText(/已核对关联题目，复述记录不计分/);await user.click(screen.getByRole("button",{name:"打开练习队列"}));expect(screen.getByText("真实练习入口 course:course_actual:artifact:lesson_actual")).toBeInTheDocument();await fill(user,"有真实问题的复述");await save(user);expect(creates[0]).toMatchObject({parent_id:"delivery_assessed",course_id:"course_actual",knowledge_id:"knowledge_actual_v1",assessment_id:"assessment_actual",assisted:false});expect(bridge.call).toHaveBeenCalledWith("assessment_get",{item_key:"course:course_actual:artifact:lesson_actual"});expect(bridge.call).not.toHaveBeenCalledWith("learning_review",expect.anything());
});
it("cannot attach an assessment whose immutable knowledge differs",async()=>{records=[{...record("delivery_assessed","delivery","proposal_actual"),course_id:"course_actual"}];const original=bridge.call.getMockImplementation()!;bridge.call.mockImplementation((op:string,p:Json)=>op==="course_get"?Promise.resolve({stale:false,manifest:{manifest_id:"course_actual",artifacts:[{artifact_id:"lesson_actual",artifact_type:"lesson",renderer:"native-lesson"}]},bindings:[{knowledge_id:"knowledge_actual_v1",knowledge_version:"knowledge_actual_v1"}]}):op==="assessment_get"?Promise.resolve({assessment_id:"wrong_assessment",knowledge_id:"other",knowledge_version:"other"}):original(op,p));const user=userEvent.setup();render(<Harness initial="11"/>);await waitFor(()=>expect(screen.getByRole("option",{name:"交付 · 目的 delivery_assessed"})).toBeInTheDocument());await user.selectOptions(screen.getByLabelText("父记录"),"delivery_assessed");await user.click(screen.getByRole("button",{name:"核对父课程并读取练习入口"}));await user.click(screen.getByRole("button",{name:"读取绑定的真实学习问题"}));await screen.findByText(/操作未确认完成/);expect(screen.queryByText(/wrong_assessment/)).not.toBeInTheDocument();});
it("late source response cannot replace state after an external semantic page change",async()=>{let resolve:(value:unknown)=>void=()=>{};const original=bridge.call.getMockImplementation()!;bridge.call.mockImplementation((op:string,p:Json)=>op==="search"?new Promise(done=>{resolve=done;}):original(op,p));const user=userEvent.setup();const host=render(<CanonicalTeachingSpace pageId="08"/>);await user.click(screen.getByRole("button",{name:"搜索来源知识"}));host.rerender(<CanonicalTeachingSpace pageId="09"/>);resolve({items:[{knowledge_id:"late_id",head:"过期来源响应"}]});await waitFor(()=>expect(screen.getByRole("button",{name:"搜索来源知识"})).toBeEnabled());expect(screen.queryByRole("button",{name:"过期来源响应"})).not.toBeInTheDocument();});
it("Core actor refusal keeps the exact uncertain record for retry and never shows persisted success",async()=>{const original=bridge.call.getMockImplementation()!;bridge.call.mockImplementation((op:string,p:Json)=>op==="teaching_create"?Promise.reject(new Error("human actor permission refused")):original(op,p));const user=userEvent.setup();render(<Harness/>);await chooseSource(user);await user.selectOptions(screen.getByLabelText("记录类型"),"requirement");await fill(user,"权限拒绝记录");await user.click(screen.getByRole("button",{name:"保存内容记录"}));await screen.findByText(/上次写入尚未确认/);expect(screen.queryByText("内容记录已保存；仍为不计分的个人记录。")).not.toBeInTheDocument();expect(records).toHaveLength(0);expect(screen.getByRole("button",{name:"重试同一记录"})).toBeEnabled();});
it("conflicting package refused by Core preview never enables confirmation",async()=>{const original=bridge.call.getMockImplementation()!;bridge.call.mockImplementation((op:string,p:Json)=>op==="teaching_import_preview"?Promise.reject(new Error("record identity conflict")):original(op,p));const user=userEvent.setup();render(<Harness initial="16"/>);const bundle={schema:"archeaxis.teaching-exchange/v2",records:[record("conflicting_id")],package_sha256:"e".repeat(64)};const file=new File([JSON.stringify(bundle)],"conflict.json",{type:"application/json"});Object.defineProperty(file,"text",{value:async()=>JSON.stringify(bundle)});await user.upload(screen.getByLabelText("选择人工交换 JSON"),file);await user.click(screen.getByRole("button",{name:"检查交换文件"}));await screen.findByText(/操作未确认完成/);expect(screen.queryByRole("button",{name:"确认人工导入"})).not.toBeInTheDocument();expect(bridge.call).not.toHaveBeenCalledWith("teaching_import",expect.anything());});
it("duplicate import displays Core's duplicate receipt rather than pretending a second new record",async()=>{const external=record("duplicate_external");records=[external];const original=bridge.call.getMockImplementation()!;bridge.call.mockImplementation((op:string,p:Json)=>op==="teaching_import_preview"?Promise.resolve({valid:true,record_count:1,duplicate_count:1,package_sha256:p.body.package_sha256}):op==="teaching_import"?Promise.resolve({items:[view(external)],duplicate_count:1,package_sha256:p.body.package_sha256}):original(op,p));const user=userEvent.setup();render(<Harness initial="16"/>);const bundle={schema:"archeaxis.teaching-exchange/v2",records:[external],package_sha256:"f".repeat(64)};const file=new File([JSON.stringify(bundle)],"duplicate.json",{type:"application/json"});Object.defineProperty(file,"text",{value:async()=>JSON.stringify(bundle)});await user.upload(screen.getByLabelText("选择人工交换 JSON"),file);await user.click(screen.getByRole("button",{name:"检查交换文件"}));await user.click(screen.getByRole("button",{name:"确认人工导入"}));await screen.findByText(/人工导入已读回 1 条，重复 1 条/);expect(records).toHaveLength(1);});

it("preparation lost create ack reads the original request identity without resending or losing later edits",async()=>{
 const original=bridge.call.getMockImplementation()!;let first=true;const attempts:Json[]=[];const persisted=new Map<string,Json>();
 bridge.call.mockImplementation(async(op:string,p:Json)=>{if(op==="document_create"){attempts.push(p.body);const key=p.body.create_request_id;if(!persisted.has(key)){const doc=await preparationDocument(p.body);persisted.set(key,doc);preparations.set(doc.document_id,doc);}if(first){first=false;throw new Error("lost ack after commit");}return persisted.get(key);}return original(op,p);});
 const user=userEvent.setup();render(<Harness/>);await user.type(screen.getByRole("textbox",{name:"内容"}),"保存原文");await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(/操作未确认完成/);
 await user.type(screen.getByRole("textbox",{name:"内容"})," 新编辑仍未保存");await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText("已核对文档第 1 版，当前改动未保存。");expect(screen.queryByText(/正文草稿已保存并核对/)).toBeNull();expect(attempts).toHaveLength(1);expect(bridge.call).toHaveBeenCalledWith("document_version",{document_id:await documentRequestIdentity(attempts[0].create_request_id),version:1});expect(persisted.size).toBe(1);expect(screen.getByRole("textbox",{name:"内容"})).toHaveValue("保存原文 新编辑仍未保存");
});
it("preparation lost readback reuses exact create identity",async()=>{
 const original=bridge.call.getMockImplementation()!;let first=true;const attempts:Json[]=[];bridge.call.mockImplementation(async(op:string,p:Json)=>{if(op==="document_create")attempts.push(p.body);if(op==="document_get"&&first){first=false;throw new Error("readback lost");}return original(op,p);});const user=userEvent.setup();render(<Harness/>);await user.type(screen.getByRole("textbox",{name:"内容"}),"保留正文");await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(/操作未确认完成/);await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(/正文草稿已保存并核对/);expect(attempts).toHaveLength(1);expect(bridge.call).toHaveBeenCalledWith("document_version",{document_id:await documentRequestIdentity(attempts[0].create_request_id),version:1});
});
it("keeps an unconfirmed withdrawal and its diagnostic inside the active dialog",async()=>{
 const original=bridge.call.getMockImplementation()!;
 records=[record("req_lost")];let sent=false;
 bridge.call.mockImplementation(async(op:string,p:Json)=>{
  if(op==="teaching_withdraw")sent=true;
  if(sent&&op==="teaching_get")throw new Error("withdraw readback failed");
  return original(op,p);
 });
 const user=userEvent.setup();render(<Harness/>);
 await user.click(await screen.findByRole("button",{name:"需求 · 目的 req_lost"}));
 await user.click(screen.getByRole("button",{name:"审阅撤回记录"}));
 const dialog=within(await screen.findByRole("alertdialog",{name:"确认撤回教学记录"}));
 await user.type(dialog.getByLabelText("撤回原因"),"需再核对");
 await user.click(dialog.getByRole("button",{name:"确认撤回"}));
 expect(await dialog.findByRole("alert")).toHaveTextContent(/操作未确认完成/);
 expect(dialog.getByLabelText("撤回原因")).toHaveValue("需再核对");
 expect(dialog.getByRole("button",{name:"查看诊断：教学操作失败"})).toBeEnabled();
 expect(screen.queryByText(/撤回已读回/)).not.toBeInTheDocument();
 expect(bridge.call.mock.calls.filter(([op])=>op==="teaching_withdraw")).toHaveLength(1);
});
it("withdrawal dialog traps Tab and Escape restores trigger without mutation",async()=>{
 records=[record("withdraw-me")];const user=userEvent.setup();render(<Harness/>);await user.click(await screen.findByRole("button",{name:"需求 · 目的 withdraw-me"}));const trigger=screen.getByRole("button",{name:"审阅撤回记录"});await user.click(trigger);const dialog=await screen.findByRole("alertdialog",{name:"确认撤回教学记录"});expect(dialog).toContainElement(document.activeElement as HTMLElement);await user.click(within(dialog).getByRole("button",{name:"取消撤回"}));await waitFor(()=>expect(trigger).toHaveFocus());await user.click(trigger);const cancel=screen.getByRole("button",{name:"取消撤回"});cancel.focus();await user.tab();expect(screen.getByRole("textbox",{name:"撤回原因"})).toHaveFocus();await user.keyboard("{Escape}");await waitFor(()=>expect(trigger).toHaveFocus());expect(bridge.call).not.toHaveBeenCalledWith("teaching_withdraw",expect.anything());
});
it("exchange dialog Escape and cancel return to preview trigger without import",async()=>{
 const user=userEvent.setup();render(<Harness initial="16"/>);const b={schema:"archeaxis.teaching-exchange/v2",records:[record("external")],package_sha256:"e".repeat(64)};const f=new File([JSON.stringify(b)],"manual.json",{type:"application/json"});Object.defineProperty(f,"text",{value:async()=>JSON.stringify(b)});await user.upload(screen.getByLabelText("选择人工交换 JSON"),f);const trigger=screen.getByRole("button",{name:"检查交换文件"});await user.click(trigger);const d=await screen.findByRole("alertdialog",{name:"确认人工交换导入"});expect(d).toContainElement(document.activeElement as HTMLElement);screen.getByRole("button",{name:"取消导入"}).focus();await user.tab();expect(screen.getByRole("button",{name:"查看诊断：交换文件核对详细信息"})).toHaveFocus();await user.tab();expect(screen.getByRole("button",{name:"确认人工导入"})).toHaveFocus();await user.keyboard("{Escape}");await waitFor(()=>expect(trigger).toHaveFocus());await user.click(trigger);await user.click(await screen.findByRole("button",{name:"取消导入"}));await waitFor(()=>expect(trigger).toHaveFocus());expect(bridge.call).not.toHaveBeenCalledWith("teaching_import",expect.anything());
});
it.each(["{bad JSON",JSON.stringify({schema:"future.exchange/v99",extra:{unknown:"完整😀"}})])("downloads exact original rejected File without canonical import: %s",async(raw)=>{
 const make=vi.fn(()=>"blob:raw-file"),revoke=vi.fn(),click=vi.spyOn(HTMLAnchorElement.prototype,"click").mockImplementation(()=>{});Object.defineProperty(URL,"createObjectURL",{configurable:true,value:make});Object.defineProperty(URL,"revokeObjectURL",{configurable:true,value:revoke});const user=userEvent.setup();render(<Harness initial="16"/>);const f=new File([raw],"unknown-original.json",{type:"application/json"});Object.defineProperty(f,"text",{value:async()=>raw});await user.upload(screen.getByLabelText("选择人工交换 JSON"),f);await screen.findByText("交换JSON读取失败；未导入。");await user.click(screen.getByRole("button",{name:"下载所选原始交换文件"}));expect(make).toHaveBeenCalledWith(f);expect(click).toHaveBeenCalledTimes(1);expect(revoke).toHaveBeenCalledWith("blob:raw-file");expect(bridge.call.mock.calls.some(([op])=>["teaching_import","teaching_import_preview","document_create","source_import"].includes(op))).toBe(false);click.mockRestore();
});


it("Stitch history disclosure preserves the current editor node and unsaved text",async()=>{
 const user=userEvent.setup();render(<Harness/>);
 const input=screen.getByRole("textbox",{name:"内容"});await user.type(input,"当前教学草稿");
 const disclosure=screen.getByText("内容历史与记录").closest("details")!;
 expect(disclosure).toHaveAttribute("open");await user.click(screen.getByText("内容历史与记录"));
 expect(disclosure).not.toHaveAttribute("open");expect(screen.getByRole("textbox",{name:"内容"})).toBe(input);expect(input).toHaveValue("当前教学草稿");
 await user.click(screen.getByText("内容历史与记录"));expect(disclosure).toHaveAttribute("open");expect(screen.getByRole("textbox",{name:"内容"})).toBe(input);
 expect(bridge.call.mock.calls.some(([op])=>["teaching_create","teaching_import","document_create","document_draft"].includes(op))).toBe(false);
});

function fixedPracticeDocuments(){
 const toPin=(doc:Json)=>({document_id:doc.document_id,version:doc.version,content_sha256:doc.content_sha256});
 const material=preparationSnapshot({title:"材料",editor_json:{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"固定材料"}]}]}},"material",2);
 const scene=preparationSnapshot({title:"课件",editor_json:{type:"doc",content:[{type:"paragraph"}],attrs:{
   archeaxis_openmaic_scene_candidate:{worker_document:{scene:{content:{projectV2:{milestones:[{id:"milestone_1",title:"装配仪器"}]}}}}}
 }}},"scene",1);
 const prep=preparationSnapshot({title:"装配准备",editor_json:{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"准备提纲"}]}],attrs:{
   archeaxis_pbl_practice_preparation:{schema:"archeaxis.pbl-practice-preparation/v1",scene:toPin(scene),material:toPin(material),milestone_id:"milestone_1"}
 }}},"preparation",3);
 for (const doc of [material,scene,prep]) preparations.set(doc.document_id,doc);
 return {material,scene,prep,toPin};
}
it("P23 retains the preparation draft and rechecks the milestone and fixed material on retry",async()=>{
 const {material,scene,prep}=fixedPracticeDocuments();
 const user=userEvent.setup();
 render(<Harness/>);
 const draft=screen.getByRole("textbox",{name:"内容"});
 await user.type(draft,"暂存的思路");
 bridge.call.mockClear().mockResolvedValueOnce(scene);
 const onReturn=vi.fn();
 const panel=renderUi(<LearningDocumentDialog request={{kind:"document",page:"06",category:"plan",row:prep}} onReturn={onReturn}/>);
 const dialog=within(await screen.findByRole("dialog",{name:"实践准备"}));
 expect(await dialog.findByRole("alert")).toHaveTextContent("无法核对");
 expect(dialog.queryByText("准备提纲")).toBeNull();
 await user.click(dialog.getByRole("button",{name:"重新核对"}));
 const detail=await dialog.findByRole("article",{name:"固定实践准备"});
 expect(detail).toHaveTextContent("装配仪器");
 expect(detail).toHaveTextContent("准备提纲");
 expect(detail).not.toHaveTextContent("固定材料");
 expect(bridge.call.mock.calls).toEqual([prep,prep,scene,material].map(({document_id,version})=>["document_version",{document_id,version}]));
 await user.keyboard("{Escape}");
 expect(onReturn).toHaveBeenCalledOnce();
 panel.unmount();
 expect(draft).toHaveValue("暂存的思路");
});
it("hands off the fixed PBL preparation and reopens the saved origin without editing it",async()=>{
 const {material,prep,toPin}=fixedPracticeDocuments();
 const onOpenReference=vi.fn(), user=userEvent.setup();
 const warm=render(<CanonicalTeachingSpace initialPracticePreparation={toPin(prep)} onOpenReference={onOpenReference}/>);
 await user.click(screen.getByRole("button",{name:"使用固定里程碑准备正文"}));
 await screen.findByText(/已读回固定里程碑准备正文/);
 expect(screen.getByRole("button",{name:"保存准备正文草稿"})).toBeDisabled();
 await chooseSource(user);
 await user.clear(screen.getByRole("textbox",{name:"内容"}));
 await user.type(screen.getByRole("textbox",{name:"内容"}),"登记校准方法");
 await save(user);
 expect(JSON.parse(creates[0].content)).toEqual({
   schema:"archeaxis.pbl-practice-requirement/v1",preparation:toPin(prep),text:"登记校准方法"
 });
 expect(bridge.call.mock.calls.some(([op])=>["document_create","document_draft","learning_review"].includes(op))).toBe(false);
 warm.unmount();
 render(<CanonicalTeachingSpace onOpenReference={onOpenReference}/>);
 await user.click(await screen.findByRole("button",{name:"需求 · 装配准备"}));
 const article=await screen.findByRole("article",{name:"已保存内容记录"});
 expect(within(article).getByText("登记校准方法")).toBeInTheDocument();
 await user.click(within(article).getByRole("button",{name:"核对固定实践来源"}));
 const origin=await within(article).findByRole("region",{name:"固定实践来源"});
 expect(within(origin).getByText("里程碑 · 装配仪器")).toBeInTheDocument();
 await user.click(within(origin).getByRole("button",{name:"打开固定材料"}));
 expect(onOpenReference).toHaveBeenCalledWith({kind:"document",document_id:"material",version:2,block_id:null},material.content_sha256);
});

it("reuses the shared pane only for teaching preparation, retaining the real record and stage navigation",async()=>{
 const user=userEvent.setup();render(<Harness/>);
 await chooseSource(user);await user.selectOptions(screen.getByLabelText("记录类型"),"requirement");await fill(user,"共享教学承载面");await save(user);
 const approvedRecord=creates[0];
 const existing=screen.getByRole("article",{name:"已保存内容记录"});
 expect(existing.closest(".sideglass-teaching-body")).toHaveAttribute("data-glass-surface","pane");
 expect(screen.getByRole("heading",{name:"学习目标与资料"}).closest(".aaos-page-header")).toHaveAttribute("data-sideglass-compact-header","toolbar");
 expect(screen.getByRole("navigation",{name:"学习内容工具"}).closest(".sideglass-teaching-body")).toBeNull();
 await user.click(screen.getByRole("button",{name:"讲解方案与预览"}));
 expect(screen.getByRole("heading",{name:"讲解方案与预览"}).closest(".sideglass-teaching-body")).not.toBeNull();
 expect(screen.getByRole("heading",{name:"讲解方案与预览"}).closest(".aaos-page-header")).toHaveAttribute("data-sideglass-compact-header","toolbar");
 await user.click(screen.getByRole("button",{name:"学习内容与版本"}));
 expect(screen.getByRole("heading",{name:"学习内容与版本"}).closest(".sideglass-teaching-body")).not.toBeNull();
 expect(screen.getByRole("heading",{name:"学习内容与版本"}).closest(".aaos-page-header")).toHaveAttribute("data-sideglass-compact-header","toolbar");
 await user.click(screen.getByRole("button",{name:"复述练习"}));
 expect(document.querySelector(".sideglass-teaching-body")).toBeNull();
 await user.click(screen.getByRole("button",{name:"反馈与修订"}));
 expect(document.querySelector(".sideglass-teaching-body")).toBeNull();
 await user.click(screen.getByRole("button",{name:"学习目标与资料"}));
 await user.click(await screen.findByRole("button",{name:`需求 · ${approvedRecord.purpose}`}));
 expect(await screen.findByRole("article",{name:"已保存内容记录"})).toHaveTextContent(approvedRecord.content);
 expect(creates).toHaveLength(1);
});

it("keeps historical teaching knowledge pins in diagnostics, not ordinary reading labels",async()=>{
 const oldPin="teach_"+"a".repeat(64),nextPin="teach_"+"b".repeat(64);
 const oldRecord={...record("historical-pin-a"),knowledge_id:oldPin,knowledge_version:oldPin};
 const nextRecord={...record("historical-pin-b"),knowledge_id:nextPin,knowledge_version:nextPin};
 records=[oldRecord,nextRecord];const user=userEvent.setup();render(<Harness/>);
 await chooseSource(user);const diagnostic=renderHook(useDiagnosticState);
 for(const item of [oldRecord,nextRecord]){
  await user.click(await screen.findByRole("button",{name:`需求 · 目的 ${item.record_id}`}));
  const article=await screen.findByRole("article",{name:"已保存内容记录"});
  expect(within(article).getByText(/关联知识：已保存固定版本，名称待核对/)).toBeInTheDocument();
  expect(article).toHaveTextContent(item.content);
  expect(article).not.toHaveTextContent(oldPin);expect(article).not.toHaveTextContent(nextPin);
  expect(article).not.toHaveTextContent("实际来源知识");
  await user.click(within(article).getByRole("button",{name:"查看诊断：教学记录与关联详细信息"}));
  expect(diagnostic.result.current.entries[0].payload).toMatchObject({record:{record_id:item.record_id,knowledge_id:item.knowledge_id,knowledge_version:item.knowledge_version},scoring_status:"not_scored"});
 }
 expect(bridge.call.mock.calls.filter(([op])=>op==="knowledge_get")).toHaveLength(1);
 expect(creates).toHaveLength(0);
});

it("compact teaching context preserves the heading, real return action and non-scoring notice",async()=>{
 const returned=vi.fn();const user=userEvent.setup();
 renderUi(<CanonicalTeachingSpace pageId="08" parentReturn={<button onClick={returned}>返回学习库</button>}/>);
 const heading=screen.getByRole("heading",{name:"学习目标与资料"});
 const bar=heading.closest(".aaos-page-header") as HTMLElement;
 expect(bar).toHaveAttribute("data-sideglass-compact-header","toolbar");
 expect(bar).not.toHaveAttribute("data-sideglass-redundant-navigation");
 expect(within(bar).getByText("手工记录 · 不计分")).toBeVisible();
 await user.click(within(bar).getByRole("button",{name:"返回学习库"}));
 expect(returned).toHaveBeenCalledTimes(1);
 expect(screen.getByRole("navigation",{name:"学习内容工具"})).toBeVisible();
 expect(creates).toHaveLength(0);
});

it("P08 incompatible list remains distinct from empty and retains previously verified rows",async()=>{
 records=[record("earlier")];const user=userEvent.setup();renderUi(<Harness/>);
 await screen.findByRole("button",{name:"需求 · 目的 earlier"});
 let finish:(value:unknown)=>void=()=>{};
 const original=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation((op:string,p:Json)=>op==="teaching_list"?new Promise(resolve=>{finish=resolve;}):original(op,p));
 await user.click(screen.getByRole("button",{name:"刷新内容记录"}));
 expect(screen.getByText("正在读取内容记录…")).toBeVisible();
 expect(screen.getByText(/以下为上次核对的记录/)).toBeVisible();
 expect(screen.queryByText(/本页尚无已保存记录/)).not.toBeInTheDocument();
 finish({items:[{record:{schema:"future/record"}}],next_cursor:null});
 await screen.findByText(/暂时无法读取内容记录；原记录保留/);
 expect(screen.getByRole("button",{name:"需求 · 目的 earlier"})).toBeVisible();
 expect(screen.getByRole("button",{name:"查看诊断：教学记录读取失败"})).toBeVisible();
 expect(screen.queryByText(/本页尚无已保存记录/)).not.toBeInTheDocument();
 expect(bridge.call.mock.calls.every(([op])=>op==="teaching_list")).toBe(true);
 bridge.call.mockImplementation(original);records=[];
 await user.click(screen.getByRole("button",{name:"刷新内容记录"}));
 await screen.findByText(/本页尚无已保存记录/);
 expect(screen.queryByText(/暂时无法读取内容记录；原记录保留/)).not.toBeInTheDocument();
});

it("P16 embedded workspace shows a single exchange surface and preserves authorization boundaries",async()=>{
 const authorized={...record("authorized"),scope:"manual_exchange",privacy:"authorized_export"};
 records=[record("private"),authorized];const user=userEvent.setup();
 const navigate=vi.fn();
 renderUi(<CanonicalTeachingSpace pageId="16" embeddedExchange onOpenPage={navigate}/>);
 expect(screen.queryByRole("navigation",{name:"学习内容工具"})).not.toBeInTheDocument();
 expect(screen.queryByRole("heading",{name:"人工交换"})).not.toBeInTheDocument();
 expect(screen.queryByRole("searchbox",{name:"查找来源知识"})).not.toBeInTheDocument();
 expect(screen.queryByLabelText("查找来源知识")).not.toBeInTheDocument();
 expect(screen.getByText("已有内容记录 · 导出")).toBeVisible();
 expect(screen.getByRole("button",{name:"检查交换文件"})).toBeDisabled();
 await user.click(await screen.findByRole("button",{name:"需求 · 目的 private"}));
 expect(screen.getByText("未获得人工导出授权；不能导出这条记录。")).toBeVisible();
 expect(screen.getByRole("button",{name:"导出人工交换 JSON"})).toBeDisabled();
 await user.click(screen.getByRole("button",{name:"需求 · 目的 authorized"}));
 expect(await screen.findByText("具备人工导出授权；导出到本机，不代表外发。")).toBeVisible();
 expect(screen.getByRole("button",{name:"导出人工交换 JSON"})).toBeEnabled();
 expect(navigate).not.toHaveBeenCalled();
 await user.click(screen.getByRole("button",{name:"打开学习内容与实践"}));
 expect(navigate).toHaveBeenCalledTimes(1);expect(navigate).toHaveBeenCalledWith("08");
 expect(bridge.call.mock.calls.every(([op])=>["teaching_list","teaching_get"].includes(op))).toBe(true);
});

it.each([
 ["08","明确我想学习的知识和问题",null],
 ["09","查看并编辑讲解内容","查看学习目标与资料"],
 ["10","保留这次学习内容与版本","查看讲解方案与预览"],
] as const)("the %s overview distinguishes the real next stage before the editor is opened",async(page,title,previous)=>{
 const route=vi.fn();renderUi(<CanonicalTeachingSpace pageId={page} onOpenPage={route}/>);
 const intro=screen.getByRole("region",{name:"本阶段任务"});
 expect(within(intro).getByRole("heading",{name:title})).toBeVisible();
 expect(within(intro).getByRole("button",{name:"新建记录或编辑草稿"})).toHaveAttribute("aria-expanded","false");
 expect(screen.queryByRole("textbox",{name:"内容"})).toBeNull();
 if(previous){fireEvent.click(within(intro).getByRole("button",{name:previous}));expect(route).toHaveBeenCalledWith(page==="09"?"08":"09");}
 fireEvent.click(within(intro).getByRole("button",{name:"新建记录或编辑草稿"}));
 expect(await screen.findByRole("textbox",{name:"内容"})).toBeVisible();
 expect(within(intro).queryByRole("heading",{name:title})).toBeNull();
 expect(creates).toHaveLength(0);
});

it.each(["08","09","10"])("P%s keeps one actual retry, alert and diagnostic with the busy teaching list",async(pageId)=>{
 const user=userEvent.setup();
 const original=bridge.call.getMockImplementation()!;
 let finish:(value:unknown)=>void=()=>{};
 bridge.call.mockImplementation(async(op:string,p:Json)=>{
  if(op==="teaching_list")throw Error("read unavailable");
  return original(op,p);
 });
 const {container}=renderUi(<CanonicalTeachingSpace pageId={pageId}/>);
 const recovery=await screen.findByRole("group",{name:"读取与恢复教学记录"});
 await within(recovery).findByRole("alert");
 const retry=within(recovery).getByRole("button",{name:"刷新内容记录"});
 expect(screen.getAllByRole("button",{name:"刷新内容记录"})).toHaveLength(1);
 expect(within(recovery).getByRole("button",{name:"查看诊断：教学记录读取失败"})).toBeVisible();
 const owner=recovery.closest("[aria-busy]")!;
 expect(owner).toHaveAttribute("aria-busy","false");
 expect(container.querySelector(".stitch-teaching-history [role=alert]")).toBe(within(recovery).getByRole("alert"));
 expect(screen.queryByText(/本页尚无已保存记录/)).not.toBeInTheDocument();
 bridge.call.mockImplementation((op:string,p:Json)=>op==="teaching_list"?new Promise(resolve=>{finish=resolve;}):original(op,p));
 await user.click(retry);
 expect(owner).toHaveAttribute("aria-busy","true");
 expect(retry).toBeDisabled();
 expect(within(recovery).getByRole("status")).toHaveTextContent("正在读取内容记录");
 finish({items:[],next_cursor:null});
 await screen.findByText(/本页尚无已保存记录/);
 expect(owner).toHaveAttribute("aria-busy","false");
 expect(within(recovery).getByRole("button",{name:"刷新内容记录"})).toBe(retry);
 expect(retry).toBeEnabled();
 expect(retry).toHaveFocus();
 expect(within(recovery).queryByRole("alert")).toBeNull();
 expect(within(recovery).queryByRole("button",{name:"查看诊断：教学记录读取失败"})).toBeNull();
 expect(bridge.call.mock.calls.every(([op])=>op==="teaching_list")).toBe(true);
});

it.each([["08","学习目标与资料"],["09","讲解方案与预览"],["10","学习内容与版本"]])("direct teaching page %s retains the visible active stage",async(page,label)=>{
 const navigate=vi.fn(),user=userEvent.setup();renderUi(<CanonicalTeachingSpace pageId={page} onOpenPage={navigate}/>);
 const group=screen.getByRole("navigation",{name:"学习内容工具"}),active=within(group).getByRole("button",{name:label});
 expect(active).toBeVisible();expect(active).toHaveAttribute("aria-pressed","true");expect(screen.getByRole("heading",{name:label})).toBeVisible();
 for(const [id,stage] of [["08","学习目标与资料"],["09","讲解方案与预览"],["10","学习内容与版本"]]){
  const entry=within(group).getByRole("button",{name:stage});expect(entry).toBeVisible();await user.click(entry);expect(navigate).toHaveBeenLastCalledWith(id);
 }
 expect(creates).toHaveLength(0);
});


// The locked Core bridge fixture persists ordinary source-free Documents, while
// teaching records remain distinct and require their original fixed identities.
it.each(["08","09","10"])("SIMULATED P%s free learning is a primary local preparation, with voluntary formal association",async(pageId)=>{
 const user=userEvent.setup();
 const parent=pageId==="09"?record("free_goal","requirement"):pageId==="10"?record("free_plan","proposal","previous_goal"):null;
 if(parent)records.push(parent);
 const title="个人学习主题 "+pageId,body="自己的问题\n\n暂存思路";
 const first=renderUi(<Harness initial={pageId}/>);
 expect(screen.getByRole("region",{name:"本阶段任务"})).toHaveTextContent("无需先选资料");
 await user.click(screen.getByRole("button",{name:"新建记录或编辑草稿"}));
 const prep=screen.getByRole("button",{name:"保存准备正文草稿"}),formal=screen.getByRole("button",{name:"保存内容记录"});
 expect(prep).toHaveAttribute("data-variant","primary");
 expect(prep).toHaveAttribute("type","submit");
 expect(formal).toHaveAttribute("data-variant","secondary");
 expect(formal).toHaveAttribute("type","button");
 expect(screen.getByText(/独立文档保存到本机资料库/)).toBeVisible();
 await user.type(screen.getByLabelText("内容"),body);
 // Pressing Enter in the title follows the visible primary action, not formal registration.
 await user.type(screen.getByLabelText("用途"),title+"{Enter}");
 await screen.findByText(/正文草稿已保存并核对/);
 expect(preparations.size).toBe(1);const [id,saved]=[...preparations.entries()][0];
 expect(saved).toMatchObject({document_id:id,version:1,title,source_id:null,source_revision:null});
 expect(saved.editor_json.content.map((n:Json)=>n.content?.[0]?.text??"")).toEqual(["自己的问题","","暂存思路"]);
 expect(bridge.call.mock.calls.filter(([op])=>op==="document_create")).toHaveLength(1);
 expect(bridge.call).toHaveBeenCalledWith("document_get",{document_id:id});
 expect(creates).toHaveLength(0);
 expect(bridge.call.mock.calls.some(([op])=>["search","knowledge_get","course_get","job_execute","learning_review","assessment_create"].includes(op))).toBe(false);
 first.unmount();
 renderUi(<Harness initial={pageId}/>);
 expect(screen.queryByRole("textbox",{name:"内容"})).toBeNull();
 await user.click(screen.getByRole("button",{name:"读取准备文档列表"}));
 await user.click(await screen.findByRole("button",{name:"重开正文 · "+title}));
 await screen.findByText(/准备正文已从本地文档重开/);
 expect(screen.getByLabelText("用途")).toHaveValue(title);
 expect(screen.getByLabelText("内容")).toHaveValue(body);
 // An explicitly attempted, unqualified formal record is still refused.
 await user.click(screen.getByRole("button",{name:"保存内容记录"}));
 await screen.findByText(pageId==="08"?/内容记录未提交，.*来源知识/:/内容记录未提交，.*父记录/);
 expect(creates).toHaveLength(0);expect(screen.getByLabelText("内容")).toHaveValue(body);
 expect(preparations.get(id)).toEqual(saved);
 await chooseSource(user);
 if(parent){const details=screen.getByLabelText("父记录").closest("details")!;if(!details.open)fireEvent.click(details.querySelector("summary")!);await user.selectOptions(screen.getByLabelText("父记录"),parent.record_id);}
 await user.click(screen.getByRole("button",{name:"保存内容记录"}));
 await screen.findByText("内容记录已保存；仍为不计分的个人记录。");
 expect(creates).toHaveLength(1);
 expect(creates[0]).toMatchObject({purpose:title,content:body,knowledge_id:"knowledge_actual_v1",knowledge_version:"knowledge_actual_v1",parent_id:parent?.record_id??null});
 expect(preparations.size).toBe(1);expect(preparations.get(id)).toEqual(saved);
 expect(bridge.call.mock.calls.some(([op])=>["job_execute","learning_review","assessment_create","document_draft"].includes(op))).toBe(false);
},15000);

it("SIMULATED P08 free learning saves a topic without a source or body, and reopens its exact title",async()=>{
 const user=userEvent.setup();const first=renderUi(<Harness initial="08"/>);
 await user.click(screen.getByRole("button",{name:"新建记录或编辑草稿"}));
 await user.type(screen.getByLabelText("用途"),"只记一个学习主题");
 await user.click(screen.getByRole("button",{name:"保存准备正文草稿"}));
 await screen.findByText(/正文草稿已保存并核对/);
 const [id,doc]=[...preparations.entries()][0];expect(doc).toMatchObject({document_id:id,version:1,title:"只记一个学习主题",source_id:null,text_projection:""});
 expect(creates).toHaveLength(0);first.unmount();
 renderUi(<Harness initial="08"/>);
 await user.click(screen.getByRole("button",{name:"读取准备文档列表"}));
 await user.click(await screen.findByRole("button",{name:"重开正文 · 只记一个学习主题"}));
 expect(await screen.findByRole("textbox",{name:"用途"})).toHaveValue("只记一个学习主题");
 expect(screen.getByRole("textbox",{name:"内容"})).toHaveValue("");
 expect(bridge.call.mock.calls.filter(([op])=>op==="document_create")).toHaveLength(1);
 expect(creates).toHaveLength(0);
});

// A selected real record is a contained business card, not reading paper.
// Its presentation role must not depend on localized accessible copy.
it.each([
 ["08","material-goal","需求"],["09","material-plan","表达方案"],["10","material-delivery","交付"],
])("SIMULATED P%s selected content retains the stable business material selector",async(pageId,id,kindLabel)=>{
 records=[record("material-goal"),record("material-plan","proposal","material-goal"),record("material-delivery","delivery","material-plan")];
 const user=userEvent.setup();
 renderUi(<Harness initial={pageId}/>);
 await user.click(await screen.findByRole("button",{name:`${kindLabel} · 目的 ${id}`}));
 const article=await screen.findByRole("article",{name:"已保存内容记录"});
 expect(article).toHaveTextContent(`正文 ${id}`);
 expect(article.closest(".sideglass-teaching-body")).toHaveAttribute("data-glass-surface","pane");
 const materialSelector=businessGlassMaterial.match(/\.sideglass-teaching-body \.stitch-teaching-selected > article[^,\r\n]*/)?.[0];
 expect(materialSelector).toBeDefined();
 expect(article.matches(materialSelector!)).toBe(true);
 article.setAttribute("aria-label","Saved content record");
 expect(article.matches(materialSelector!)).toBe(true);
 article.setAttribute("aria-label","已保存内容记录");
 expect(article.querySelector("p")?.matches(materialSelector!)).toBe(false);
 // The selected record shares the actual history card's contained-material
 // declarations in both appearances, not the legacy 16px base blur.
 const containedRule=containedMaterialAuthority.match(/:is\(\.stitch-teaching-history,\.stitch-teaching-preparations,\.stitch-practice-disclosure\),\s*& [^\r\n]+ (\.sideglass-teaching-body \.stitch-teaching-selected > article)\s*\{([^{}]+)\}/);
 expect(containedRule).toBeDefined();
 expect(article.matches(containedRule![1])).toBe(true);
 expect(containedRule![2]).toContain("background:var(--sideglass-contained-panel,var(--commercial-panel))");
 expect(containedRule![2]).toContain("box-shadow:none");
 expect(containedRule![2]).toContain("backdrop-filter:none");
 expect(article.querySelector("p")?.matches(containedRule![1])).toBe(false);
 expect(bridge.call).toHaveBeenCalledWith("teaching_get",{record_id:id});
 expect(bridge.call.mock.calls.some(([operation])=>["teaching_create","teaching_withdraw","teaching_import","document_create","document_draft"].includes(operation))).toBe(false);
});

it("moves the cursor to the first outline prompt without taking focus back after input",async()=>{
 const user=userEvent.setup();
 renderUi(<CanonicalTeachingSpace pageId="08" onOpenPage={vi.fn()}/>);
 await user.click(screen.getByRole("button",{name:"新建记录或编辑草稿"}));
 expect(screen.getByRole("textbox",{name:"用途"})).toHaveFocus();
 await user.click(screen.getByRole("button",{name:"插入学习目标简报提纲"}));
 const body=screen.getByRole<HTMLTextAreaElement>("textbox",{name:"内容"});
 expect(body).toHaveFocus();
 expect(body.selectionStart).toBe(body.value.indexOf("\n"));
 await user.keyboard("光照");
 expect(body.value.split("\n")[0]).toBe("想学习的主题：光照");
 expect(screen.queryByRole("button",{name:"插入学习目标简报提纲"})).toBeNull();
 expect(screen.getByRole("button",{name:"保存准备正文草稿"})).toBeEnabled();
});

function resourceVisit(page:string, recordId:string, hash="a".repeat(64)) {
  return <PersonalAssetVisit.Provider value={{record:vi.fn(),visit:{
    destination:page, trigger:null, landing:{kind:"teaching",page,recordId,hash}
  }}}>
    <CanonicalTeachingSpace pageId={page} libraryTabs />
  </PersonalAssetVisit.Provider>;
}

it.each([["11","teach_back"],["12","feedback"]])("shows the verified record from My Resources in P%s without starting an exercise",async(page,kind)=>{
  const saved=record("pinned_content",kind,"delivery_reference");
  records.push(kind==="feedback" ? {...saved,feedback_class:"expression_fit"} : saved);
  const result=renderUi(resourceVisit(page,saved.record_id));
  const article=await screen.findByRole("article",{name:"已保存内容记录"});
  expect(article).toBeVisible();
  expect(article).toHaveTextContent("正文 pinned_content");
  expect(screen.queryByRole("navigation",{name:"学习内容工具"})).toBeNull();
  expect(screen.getByRole("button",{name:"返回练习"})).toBeVisible();
  const summary=screen.getByText("记录与授权说明");
  expect(summary).toBeVisible();
  await userEvent.setup().click(summary);
  expect(screen.getByRole("group",{name:"记录规则与资格"})).toHaveAttribute("open");
  expect(screen.getByText(/手工记录不计分/)).toBeVisible();
  expect(creates).toHaveLength(0);
  result.rerender(resourceVisit(page,saved.record_id,"b".repeat(64)));
  expect(await screen.findByText("未能核对指定的教学记录，请返回我的资源刷新。")).toBeVisible();
  expect(screen.queryByRole("article",{name:"已保存内容记录"})).toBeNull();
  expect(creates).toHaveLength(0);
});

it("opens the manual exchange section from the learning drawer instead of starting a file import",async()=>{
  const exchange=vi.fn(),navigate=vi.fn();
  renderUi(<CanonicalTeachingSpace pageId="08" onOpenPage={navigate} onOpenTeachingExchange={exchange}/>);
  await userEvent.setup().click(screen.getByRole("button",{name:"人工交换"}));
  expect(exchange).toHaveBeenCalledOnce();
  expect(navigate).not.toHaveBeenCalled();
  expect(creates).toHaveLength(0);
});
it.each(["08","09","10","11","12"])("P%s keeps the preparation directory opt-in while real history remains immediately accessible",async(pageId)=>{
 const user=userEvent.setup();renderUi(<CanonicalTeachingSpace pageId={pageId}/>);
 const history=screen.getByText("内容历史与记录").closest("details")!;
 const summary=screen.getByText("本地准备文档"), preparationsDisclosure=summary.closest("details")!;
 expect(history).toHaveAttribute("open");
 expect(summary).toBeVisible();expect(preparationsDisclosure).not.toHaveAttribute("open");
 expect(within(preparationsDisclosure).getByText("仅可编辑普通段落，其他格式和已绑定来源的文档保留原件。")).not.toBeVisible();
 expect(bridge.call.mock.calls.some(([op])=>op==="documents_list")).toBe(false);
 await user.click(summary);expect(preparationsDisclosure).toHaveAttribute("open");
 const refresh=within(preparationsDisclosure).getByRole("button",{name:"读取准备文档列表"});
 await user.click(refresh);
 expect(await within(preparationsDisclosure).findByText("本地文档列表为空。")).toBeVisible();
 expect(bridge.call.mock.calls.filter(([op])=>op==="documents_list")).toHaveLength(1);
 await user.click(summary);expect(preparationsDisclosure).not.toHaveAttribute("open");
 await user.click(summary);expect(within(preparationsDisclosure).getByText("本地文档列表为空。")).toBeVisible();
 expect(bridge.call.mock.calls.filter(([op])=>op==="documents_list")).toHaveLength(1);
 expect(creates).toHaveLength(0);
});

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { CanonicalTeachingSpace } from "../spaces/CanonicalTeachingSpace";
import { CoreWorkingStateSession, teachingDraftNeedsProtection, type TeachingDraft, type WorkingRead, type WorkingTransport } from "../presentation/coreWorkingState";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";

const call=vi.hoisted(()=>vi.fn());
vi.mock("../api/core",()=>({coreCommand:call}));
vi.mock("../spaces/CanonicalLearningSpace",()=>({CanonicalLearningSpace:()=>null}));
beforeEach(()=>{call.mockReset();call.mockImplementation(async(op:string)=>{
  if(op==="teaching_list")return {items:[],next_cursor:null};
  throw new Error(`Unexpected ${op}`);
});});
function fixture(){
  let server:WorkingRead={schema:"archeaxis.ui-working-state/v1",workspace_id:"a".repeat(32),restore_epoch:"initial",state_revision:0,state:{drafts:{},opened_documents:[],active_document:null,page_id:"11",pending_original:null},draft_digests:{},pending_document_id:null,recovery_candidates:null,recovery_requires_confirmation:false};
  const transport:WorkingTransport={read:async()=>structuredClone(server),write:vi.fn(async request=>{server={...server,state:structuredClone(request.state),state_revision:server.state_revision+1};return structuredClone(server);}),clearSaved:vi.fn(),recover:vi.fn()};
  return {transport,session:new CoreWorkingStateSession(transport),server:()=>server};
}
function component(session:CoreWorkingStateSession,pageId="11",initialItemKey?:string){return <CoreWorkingStateProvider session={session}><CanonicalTeachingSpace pageId={pageId} initialItemKey={initialItemKey}/></CoreWorkingStateProvider>;}
it("reopens unsubmitted teach-back and feedback independently after a new Core session",async()=>{
  const f=fixture();await f.session.load();const first=render(component(f.session));
  fireEvent.change(screen.getByLabelText("用途"),{target:{value:"未提交复述"}});fireEvent.change(screen.getByLabelText("内容"),{target:{value:"  我的理解\n第二行  "}});
  await act(async()=>{await f.session.flush();});first.rerender(component(f.session,"12"));
  await waitFor(()=>expect(screen.getByLabelText("内容")).toHaveValue(""));fireEvent.change(screen.getByLabelText("内容"),{target:{value:"未提交反馈总结"}});
  fireEvent.change(screen.getByLabelText("反馈分类"),{target:{value:"expression_fit"}});await act(async()=>{await f.session.flush();});first.unmount();
  const reopened=new CoreWorkingStateSession(f.transport);await reopened.load();const next=render(component(reopened));
  await waitFor(()=>expect(screen.getByLabelText("内容")).toHaveValue("  我的理解\n第二行  "));expect(screen.getByLabelText("用途")).toHaveValue("未提交复述");
  next.rerender(component(reopened,"12"));await waitFor(()=>expect(screen.getByLabelText("内容")).toHaveValue("未提交反馈总结"));expect(screen.getByLabelText("反馈分类")).toHaveValue("expression_fit");
  expect(call.mock.calls.some(([op])=>["teaching_create","document_create","learning_review"].includes(op))).toBe(false);
});
function draft(page:"08"|"11"|"12"="11",context:string|null=null):TeachingDraft{return {page_id:page,context_item_key:context,form:{kind:page==="08"?"requirement":page==="11"?"teach_back":"feedback",purpose:"未提交用途",content:"  原始正文\n总结  ",scope:"personal",privacy:"local_only",assisted:false,feedback_class:page==="12"?"mastery":null,rubric_version:"",producer_kind:"human_authored"},knowledge_id:null,course_id:null,item_key:null,assessment_id:null,parent:null,preparation:null,saved_preparation:"",pending_record:null};}
function preparationEntry():TeachingDraft {
  const entry=draft("12");entry.form.content="frozen body";
  entry.preparation_attempt={operation:"document_create",payload:{body:{create_request_id:"fixed_preparation",title:entry.form.purpose,editor_json:{type:"doc",content:[{type:"paragraph",attrs:{block_id:"fixed"},content:[{type:"text",text:entry.form.content}]}]}}},snapshot:JSON.stringify({purpose:entry.form.purpose,content:entry.form.content}),persistedPurpose:entry.form.purpose,expectedTitle:entry.form.purpose};return entry;
}
it("treats a reopened saved preparation as clean and protects edits or an outstanding save", () => {
  const entry = draft("08");
  const { purpose, content } = entry.form;
  const reopened = { ...entry, preparation: { document_id: "doc_saved", version: 1, title: purpose },
    saved_preparation: JSON.stringify({ purpose, content }) };
  expect(teachingDraftNeedsProtection(reopened)).toBe(false);
  expect(teachingDraftNeedsProtection({ ...reopened, form: { ...entry.form, purpose: "", content: "" } })).toBe(true);
  expect(teachingDraftNeedsProtection({ ...reopened, preparation_attempt: preparationEntry().preparation_attempt })).toBe(true);
  expect(teachingDraftNeedsProtection(entry)).toBe(true);
});
it("clears a frozen preparation through unknown ACK readback while preserving typing made during clearance",async()=>{
  const f=fixture(),entry=preparationEntry();f.server().state.teaching_drafts={"12:":entry};await f.session.load();
  const write=f.transport.write;f.transport.write=async request=>{await write(request);f.session.rememberTeachingDraft("12:",{...entry,form:{...entry.form,content:"later typing"}});throw new Error("clear ACK lost");};
  await expect(f.session.finishTeachingPreparation("12:",entry.preparation_attempt!,{document_id:"doc_fixed",version:1,title:entry.form.purpose},entry.preparation_attempt!.snapshot)).rejects.toThrow("clear ACK lost");
  expect(f.session.getSnapshot().state.teaching_drafts?.["12:"].preparation_attempt).toEqual(entry.preparation_attempt);
  await f.session.load();const retained=f.session.getSnapshot().state.teaching_drafts?.["12:"];expect(retained?.form.content).toBe("later typing");expect(retained?.preparation_attempt).toBeUndefined();expect(retained?.preparation?.document_id).toBe("doc_fixed");
  expect(f.session.getSnapshot().status).toBe("unsaved");f.transport.write=write;await f.session.flush();expect(f.server().state.teaching_drafts?.["12:"].form.content).toBe("later typing");
});
it("reconciles a cold-reopened draft whose Document save completed before the ACK was lost without appending again",async()=>{
  const f=fixture(),entry=preparationEntry(),create=entry.preparation_attempt!;if(create.operation!=="document_create")throw new Error("fixture");
  entry.preparation={document_id:"doc_existing",version:4,title:entry.form.purpose};entry.preparation_attempt={...create,operation:"document_draft",payload:{document_id:"doc_existing",body:{expected_version:4,editor_json:create.payload.body.editor_json}}};f.server().state.teaching_drafts={"12:":entry};await f.session.load();
  const editor_json=create.payload.body.editor_json,nodes=editor_json.content;
  const doc={document_id:"doc_existing",version:5,title:entry.form.purpose,source_id:null,source_revision:null,revision_basis:null,content_sha256:"b".repeat(64),editor_json,text_projection:entry.form.content,blocks:nodes.map((node,ordinal)=>({block_id:node.attrs.block_id,kind:"paragraph",ordinal,node_json:node,codec_status:"known",text_projection:entry.form.content}))};
  call.mockImplementation(async(op:string)=>{if(op==="teaching_list")return {items:[],next_cursor:null};if(op==="document_get")return doc;throw new Error(`Unexpected ${op}`);});
  render(component(f.session,"12"));fireEvent.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(/正文草稿已保存并核对/);
  expect(call.mock.calls.some(([op])=>op==="document_draft"||op==="document_create")).toBe(false);expect(f.server().state.teaching_drafts?.["12:"].preparation?.version).toBe(5);expect(f.server().state.teaching_drafts?.["12:"].preparation_attempt).toBeUndefined();
});
function freeze(entry:TeachingDraft){
  entry.knowledge_id="knowledge_v1";
  entry.pending_record={schema:"archeaxis.teaching-record/v2",record_id:"teaching_stable",kind:entry.form.kind,knowledge_id:"knowledge_v1",knowledge_version:"knowledge_v1",course_id:null,parent_id:null,purpose:entry.form.purpose,scope:entry.form.scope,privacy:entry.form.privacy,content:entry.form.content,feedback_class:null,assessment_id:null,rubric_version:null,assisted:false,producer_kind:"human_authored"};
  return entry;
}
function view(record:NonNullable<TeachingDraft["pending_record"]>){return {record:structuredClone(record),content_sha256:"a".repeat(64),withdrawn:false,scoring_status:"not_scored"};}
it("keeps a pre-dispatch journal failure distinct from an uncertain create and never resends",async()=>{
  const f=fixture(),entry=draft("08");entry.knowledge_id="knowledge_v1";f.server().state.teaching_drafts={"08:":entry};
  await f.session.load();render(component(f.session,"08"));await screen.findByText(/本页尚无已保存记录/);
  const flush=vi.spyOn(f.session,"flush").mockRejectedValueOnce(new Error("teaching journal unavailable"));
  fireEvent.click(screen.getByRole("button",{name:"保存内容记录"}));
  await screen.findByText(/内容记录未提交，草稿保存未确认/);
  expect(flush).toHaveBeenCalled();flush.mockRestore();
  expect(screen.queryByText(/上次写入尚未确认|操作未确认完成|写入待确认/)).not.toBeInTheDocument();
  expect(screen.getByLabelText("内容")).toHaveValue(entry.form.content);
  expect(call.mock.calls.some(([op])=>op==="teaching_create")).toBe(false);
  expect(screen.getByRole("button",{name:"检查结果并恢复编辑"})).toBeEnabled();
});
it("keeps locally invalid rubric text editable when no teaching request was dispatched",async()=>{
  const f=fixture(),entry=draft("08");entry.knowledge_id="knowledge_v1";f.server().state.teaching_drafts={"08:":entry};await f.session.load();render(component(f.session,"08"));
  fireEvent.change(screen.getByLabelText("评测准则版本"),{target:{value:"v 1"}});fireEvent.click(screen.getByRole("button",{name:"保存内容记录"}));await screen.findByText(/内容记录未提交，.*评测准则版本/);expect(screen.getByLabelText("评测准则版本")).toHaveFocus();expect(screen.getByLabelText("评测准则版本").closest("details")!.open).toBe(true);
  expect(screen.getByLabelText("内容")).toBeEnabled();expect(screen.getByLabelText("评测准则版本")).toHaveValue("v 1");expect(call.mock.calls.some(([op])=>op==="teaching_create")).toBe(false);expect(f.session.getSnapshot().state.teaching_drafts?.["08:"].pending_record).toBeNull();
});
it("explicitly releases a definitely refused teaching identity into the unchanged editable draft",async()=>{
  const f=fixture(),entry=freeze(draft("08"));f.server().state.teaching_drafts={"08:":entry};await f.session.load();
  call.mockImplementation(async(op:string)=>{if(op==="teaching_list")return {items:[],next_cursor:null};if(op==="teaching_create")throw new Error("parent withdrawn before insert");throw new Error(`Unexpected ${op}`);});
  render(component(f.session,"08"));fireEvent.click(screen.getByRole("button",{name:"重试同一记录"}));await screen.findByText(/操作未确认完成/);expect(screen.getByLabelText("内容")).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"检查结果并恢复编辑"}));await screen.findByText(/已解除冻结/);expect(screen.getByLabelText("内容")).toBeEnabled();expect(screen.getByLabelText("内容")).toHaveValue(entry.form.content);
  expect(f.transport.write).toHaveBeenCalledWith(expect.objectContaining({release_teaching:{draft_key:"08:",record_id:entry.pending_record!.record_id}}));expect(f.server().state.teaching_drafts?.["08:"].pending_record).toBeNull();
});
it.each([false,true])("retains the frozen record across an unknown release ACK until exact readback, admitted=%s",async admitted=>{
  const f=fixture(),entry=freeze(draft("08"));f.server().state.teaching_drafts={"08:":entry};await f.session.load();
  const write=f.transport.write;f.transport.write=async request=>{if(admitted)await write(request);throw new Error("unknown release ACK");};
  await expect(f.session.releaseTeachingDraft("08:",entry)).rejects.toThrow("unknown release ACK");expect(f.session.getSnapshot().state.teaching_drafts?.["08:"]).toEqual(entry);
  await f.session.load();expect(f.session.getSnapshot().state.teaching_drafts?.["08:"].pending_record).toEqual(admitted?null:entry.pending_record);expect(f.session.getSnapshot().state.teaching_drafts?.["08:"].form).toEqual(entry.form);
});
it("isolates the same teaching page by the original learning item without copying another object's text",async()=>{
  const f=fixture();await f.session.load();const first=render(component(f.session,"11","course:a"));
  fireEvent.change(screen.getByLabelText("内容"),{target:{value:"belongs to A"}});first.rerender(component(f.session,"11","course:b"));expect(screen.getByLabelText("内容")).toHaveValue("");
  fireEvent.change(screen.getByLabelText("内容"),{target:{value:"belongs to B"}});first.rerender(component(f.session,"11","course:a"));expect(screen.getByLabelText("内容")).toHaveValue("belongs to A");
  expect(Object.keys(f.session.getSnapshot().state.teaching_drafts??{})).toEqual(["11:course:a","11:course:b"]);
});
it("reads a cold-reopened frozen teaching identity without redispatch and clears only its exact draft",async()=>{
  const f=fixture(),entry=freeze(draft("08")),other=draft("12");f.server().state.teaching_drafts={"08:":entry,"12:":other};await f.session.load();
  let reads=0;call.mockImplementation(async(op:string)=>{
    if(op==="teaching_list")return {items:[],next_cursor:null};
    if(op==="teaching_get"){if(++reads===1)throw new Error("lookup unavailable");return view(entry.pending_record!);}throw new Error(`Unexpected ${op}`);
  });
  const first=render(component(f.session,"08"));expect(screen.getByLabelText("内容")).toBeDisabled();fireEvent.click(screen.getByRole("button",{name:"重试同一记录"}));await screen.findByText(/操作未确认完成/);first.unmount();
  const reopened=new CoreWorkingStateSession(f.transport);await reopened.load();render(component(reopened,"08"));fireEvent.click(screen.getByRole("button",{name:"重试同一记录"}));await screen.findByText("已读回同一客户端记录，未重复创建。");
  expect(call.mock.calls.some(([op])=>op==="teaching_create")).toBe(false);
  const read=call.mock.calls.filter(([op])=>op==="teaching_get");expect(read).toHaveLength(2);expect(read[0][1]).toEqual({record_id:entry.pending_record!.record_id});expect(read[1][1]).toEqual(read[0][1]);
  expect(reopened.getSnapshot().state.teaching_drafts).toEqual({"12:":other});expect(f.server().state.teaching_drafts).toEqual({"12:":other});
});
it.each(["ack","readback"])("retains a frozen draft when %s has the same ID but changed body",async target=>{
  const f=fixture(),entry=freeze(draft("08"));f.server().state.teaching_drafts={"08:":entry};await f.session.load();
  call.mockImplementation(async(op:string,payload:any)=>{
    if(op==="teaching_list")return {items:[],next_cursor:null};
    const wrong={...entry.pending_record!,content:"wrong persisted text"};
    if(op==="teaching_create")return {item:view(target==="ack"?wrong:payload.body),duplicate:false};if(op==="teaching_get")return view(wrong);throw new Error(`Unexpected ${op}`);
  });
  render(component(f.session,"08"));fireEvent.click(screen.getByRole("button",{name:"重试同一记录"}));await screen.findByText(/操作未确认完成/);
  expect(f.session.getSnapshot().state.teaching_drafts?.["08:"]).toEqual(entry);expect(f.server().state.teaching_drafts?.["08:"]).toEqual(entry);expect(screen.getByLabelText("内容")).toHaveValue(entry.form.content);
});
it("retains a draft on an unknown clearance ACK and removes it only after exact Core readback",async()=>{
  const f=fixture(),entry=draft();f.server().state.teaching_drafts={"11:":entry};await f.session.load();
  const write=f.transport.write;f.transport.write=async request=>{await write(request);throw new Error("clearance ACK lost");};
  await expect(f.session.finishTeachingDraft("11:",entry)).rejects.toThrow("clearance ACK lost");expect(f.session.getSnapshot().state.teaching_drafts?.["11:"]).toEqual(entry);
  await f.session.load();expect(f.session.getSnapshot().state.teaching_drafts).toBeUndefined();expect(f.session.getSnapshot().status).toBe("ready");
});
it("does not clear a newer draft and refuses to replay retained text into a changed workspace epoch",async()=>{
  const f=fixture(),entry=draft();f.server().state.teaching_drafts={"11:":entry};await f.session.load();
  const newer={...entry,form:{...entry.form,content:"newer input"}};f.session.rememberTeachingDraft("11:",newer);
  expect(await f.session.finishTeachingDraft("11:",entry)).toBe(false);expect(f.session.getSnapshot().state.teaching_drafts?.["11:"]).toEqual(newer);
  f.server().restore_epoch="b".repeat(32);await f.session.load();render(component(f.session));expect(screen.queryByLabelText("内容")).not.toBeInTheDocument();expect(screen.getByLabelText("保留的教学正文 11:")).toHaveValue("newer input");
  expect(call.mock.calls.some(([op])=>op==="teaching_create")).toBe(false);expect(f.session.getSnapshot().status).toBe("blocked");
});
it("does not apply a recovery candidate until explicit preservation",async()=>{
  const f=fixture(),entry=draft("12");Object.assign(f.server(),{restore_epoch:"b".repeat(32),recovery_requires_confirmation:true,recovery_candidates:{...f.server().state,teaching_drafts:{"12:":entry}}});
  f.transport.recover=async()=>{Object.assign(f.server(),{state:f.server().recovery_candidates,state_revision:1,recovery_candidates:null,recovery_requires_confirmation:false});return structuredClone(f.server());};
  await f.session.load();render(component(f.session,"12"));expect(screen.queryByLabelText("内容")).not.toBeInTheDocument();await act(async()=>f.session.recover("preserve"));expect(screen.getByLabelText("内容")).toHaveValue(entry.form.content);
});
it.each([false,true])("clears only ordinary body input after exact Document readback, retains unsaved teaching metadata: %s",async metadata=>{
  const f=fixture();await f.session.load();let saved:any;
  call.mockImplementation(async(op:string,payload:any)=>{
    if(op==="teaching_list")return {items:[],next_cursor:null};
    if(op==="document_create"){
      const body=payload.body,editor_json=structuredClone(body.editor_json),blocks=editor_json.content.map((node:any,ordinal:number)=>({block_id:node.attrs.block_id,kind:"paragraph",ordinal,node_json:node,text_projection:node.content?.map((child:any)=>child.text).join("")??"",codec_status:"known"}));
      saved={document_id:await documentRequestIdentity(body.create_request_id),version:1,title:body.title,source_id:null,source_revision:null,revision_basis:null,editor_json,blocks,text_projection:blocks.map((b:any)=>b.text_projection).filter(Boolean).join("\n"),content_sha256:"b".repeat(64)};return saved;
    }
    if(op==="document_get")return saved;throw new Error(`Unexpected ${op}`);
  });
  const first=render(component(f.session,"12"));fireEvent.change(screen.getByLabelText("用途"),{target:{value:"普通正文"}});fireEvent.change(screen.getByLabelText("内容"),{target:{value:"未提交反馈总结\n第二行"}});
  if(metadata)fireEvent.change(screen.getByLabelText("反馈分类"),{target:{value:"mastery"}});
  fireEvent.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(/正文草稿已保存并核对/);
  expect(saved.text_projection).toBe("未提交反馈总结\n第二行");expect(call.mock.calls.some(([op])=>op==="teaching_create")).toBe(false);
  if(metadata){await act(async()=>{await f.session.flush();});first.unmount();const reopened=new CoreWorkingStateSession(f.transport);await reopened.load();render(component(reopened,"12"));expect(screen.getByLabelText("反馈分类")).toHaveValue("mastery");expect(screen.getByLabelText("内容")).toHaveValue("未提交反馈总结\n第二行");expect(reopened.getSnapshot().state.teaching_drafts?.["12:"].preparation?.version).toBe(1);}
  else expect(f.session.getSnapshot().state.teaching_drafts).toBeUndefined();
});
it("reuses an already persisted preparation create after lost ACK and cold session reopen instead of duplicating documents",async()=>{
  const f=fixture();await f.session.load();const documents=new Map<string,any>();let lost=true;
  call.mockImplementation(async(op:string,payload:any)=>{
    if(op==="teaching_list")return {items:[],next_cursor:null};
    if(op==="document_create"){
      const body=payload.body,id=await documentRequestIdentity(body.create_request_id),editor_json=structuredClone(body.editor_json),blocks=editor_json.content.map((node:any,ordinal:number)=>({block_id:node.attrs.block_id,kind:"paragraph",ordinal,node_json:node,text_projection:node.content?.map((child:any)=>child.text).join("")??"",codec_status:"known"}));
      if(!documents.has(id))documents.set(id,{document_id:id,version:1,title:body.title,source_id:null,source_revision:null,revision_basis:null,editor_json,blocks,text_projection:blocks.map((b:any)=>b.text_projection).filter(Boolean).join("\n"),content_sha256:"c".repeat(64)});
      if(lost){lost=false;throw new Error("lost ACK after Core persistence");}return documents.get(id);
    }
    if(op==="document_get"||op==="document_version"&&payload.version===1)return documents.get(payload.document_id);throw new Error(`Unexpected ${op}`);
  });
  const first=render(component(f.session,"12"));fireEvent.change(screen.getByLabelText("用途"),{target:{value:"准备总结"}});fireEvent.change(screen.getByLabelText("内容"),{target:{value:"只应生成一份文档"}});
  fireEvent.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(/操作未确认完成/);expect(documents.size).toBe(1);first.unmount();
  const reopened=new CoreWorkingStateSession(f.transport);await reopened.load();render(component(reopened,"12"));fireEvent.click(screen.getByRole("button",{name:"保存准备正文草稿"}));await screen.findByText(/正文草稿已保存并核对/);
  const creates=call.mock.calls.filter(([op])=>op==="document_create");expect(creates).toHaveLength(1);expect(call).toHaveBeenCalledWith("document_version",{document_id:[...documents.keys()][0],version:1});expect(documents.size).toBe(1);
});

it("clearing a new teaching outline releases only that empty draft, including after a reload",async()=>{
  const f=fixture();await f.session.load();
  const view=render(component(f.session));
  const content=screen.getByLabelText("内容");
  fireEvent.change(content,{target:{value:"一条讲解提纲"}});
  await act(async()=>{await f.session.flush();});
  expect(Object.values(f.server().state.teaching_drafts??{}).some(teachingDraftNeedsProtection)).toBe(true);
  fireEvent.change(content,{target:{value:""}});
  await act(async()=>{await f.session.flush();});
  expect(Object.keys(f.server().state.teaching_drafts??{})).toHaveLength(0);
  view.unmount();
  const restored=new CoreWorkingStateSession(f.transport);await restored.load();render(component(restored));
  expect(screen.getByLabelText("内容")).toHaveValue("");
  const original=draft();original.form.content="";original.form.purpose="";
  expect(teachingDraftNeedsProtection(original)).toBe(false);
  original.form.privacy="local_only";original.form.assisted=true;
  expect(teachingDraftNeedsProtection(original)).toBe(true);
});

it("T1 retains metadata-only feedback and exchange settings across a real CoreWorkingStateSession cold reopen; ordinary empty creates no journal",async()=>{
 const f=fixture();await f.session.load();const original=render(component(f.session,"12"));
 await waitFor(()=>expect(screen.getByText(/本页尚无已保存记录/)).toBeInTheDocument());
 expect(f.session.getSnapshot().state.teaching_drafts).toBeUndefined();
 const events:CustomEvent[]=[];const watcher=(event:Event)=>events.push(event as CustomEvent);
 window.addEventListener("archeaxis-draft-dirty",watcher);
 try{
  fireEvent.click(screen.getByText("记录属性与关联"));
  fireEvent.change(screen.getByLabelText("反馈分类"),{target:{value:"expression_fit"}});
  fireEvent.change(screen.getByLabelText("范围"),{target:{value:"manual_exchange"}});
  fireEvent.change(screen.getByLabelText("隐私"),{target:{value:"authorized_export"}});
  expect(screen.getByLabelText("用途")).toHaveValue("");expect(screen.getByLabelText("内容")).toHaveValue("");
  await act(async()=>{await f.session.flush();});
  expect(f.server().state.teaching_drafts?.["12:"].form).toMatchObject({purpose:"",content:"",feedback_class:"expression_fit",scope:"manual_exchange",privacy:"authorized_export"});
  expect(events.some(e=>e.detail.dirty===true)).toBe(true);
  original.unmount();const reopened=new CoreWorkingStateSession(f.transport);await reopened.load();render(component(reopened,"12"));
  expect(screen.getByLabelText("反馈分类")).toHaveValue("expression_fit");expect(screen.getByLabelText("范围")).toHaveValue("manual_exchange");expect(screen.getByLabelText("隐私")).toHaveValue("authorized_export");
  expect(call.mock.calls.some(([op])=>["teaching_create","document_create","learning_review"].includes(op))).toBe(false);
 }finally{window.removeEventListener("archeaxis-draft-dirty",watcher);}
});
it("T1 parent-only proposal metadata is retained and reopened before any body was entered",async()=>{
 const f=fixture();await f.session.load();
 const parent=freeze(draft("08")).pending_record!,record={...parent,kind:"requirement" as const,purpose:"实际需求",record_id:"teaching_parent"};
 const row=view(record);
 call.mockImplementation(async(op)=>{if(op==="teaching_list")return {items:[row],next_cursor:null};throw Error("unexpected "+op);});
 const original=render(component(f.session,"09"));fireEvent.click(screen.getByRole("button",{name:"新建记录或编辑草稿"}));
 fireEvent.click(screen.getByText("记录属性与关联"));await screen.findByRole("option",{name:"需求 · 实际需求"});
 fireEvent.change(screen.getByLabelText("父记录"),{target:{value:record.record_id}});
 expect(screen.getByLabelText("内容")).toHaveValue("");
 await act(async()=>{await f.session.flush();});expect(f.server().state.teaching_drafts?.["09:"]).toMatchObject({parent:row,knowledge_id:record.knowledge_id,form:{purpose:"",content:""}});
 original.unmount();const reopened=new CoreWorkingStateSession(f.transport);await reopened.load();render(component(reopened,"09"));
 await screen.findByRole("option",{name:"需求 · 实际需求"});expect(screen.getByLabelText("父记录")).toHaveValue(record.record_id);
 expect(screen.getByLabelText("内容")).toHaveValue("");expect(call.mock.calls.some(([op])=>op==="teaching_create")).toBe(false);
});
function boundTeachingDraft():TeachingDraft{
 const entry=draft("11");entry.knowledge_id="knowledge_fixed";entry.course_id="course_fixed";entry.item_key="course:course_fixed:artifact:lesson_fixed";entry.assessment_id="assessment_fixed";return entry;
}
function courseFixture(id:string,knowledge:string,lesson:string){return {stale:false,manifest:{manifest_id:id,artifacts:[{artifact_id:lesson,artifact_type:"lesson",renderer:"native-lesson"}]},bindings:[{knowledge_id:knowledge,knowledge_version:knowledge}]};}
it("T1 failed course and wrong same-knowledge assessment never clear the old fixed binding; same course preserves it and a valid new course commits explicitly",async()=>{
 const f=fixture(),entry=boundTeachingDraft();f.server().state.teaching_drafts={"11:":entry};await f.session.load();
 let assessmentRead:{assessment_id:string;knowledge_id:string;knowledge_version:string;item_key:string;restricted?:boolean}={assessment_id:"wrong_assessment",knowledge_id:"knowledge_fixed",knowledge_version:"knowledge_fixed",item_key:"course:other:artifact:wrong"};
 call.mockImplementation(async(op,p)=>{
  if(op==="teaching_list")return {items:[],next_cursor:null};
  if(op==="course_list")return {items:[{manifest_id:"course_fixed",title:"固定课",stale:false},{manifest_id:"course_bad",title:"错误课",stale:false},{manifest_id:"course_new",title:"新课",stale:false}],next_cursor:null};
  if(op==="course_get")return p.course_id==="course_bad"?courseFixture("course_bad","other_knowledge","lesson_wrong"):p.course_id==="course_fixed"?courseFixture("course_fixed","knowledge_fixed","lesson_fixed"):courseFixture("course_new","knowledge_fixed","lesson_new");
  if(op==="assessment_get")return assessmentRead;
  throw Error("unexpected "+op);
 });
 render(component(f.session,"11"));fireEvent.click(screen.getByRole("button",{name:"读取可选课程"}));await screen.findByRole("option",{name:"错误课"});
 const original=()=>f.session.getSnapshot().state.teaching_drafts?.["11:"];
 fireEvent.change(screen.getByLabelText("绑定实际课程"),{target:{value:"course_bad"}});
 await screen.findByText(/操作未确认完成/);
 expect(original()).toMatchObject({course_id:"course_fixed",item_key:entry.item_key,assessment_id:"assessment_fixed",form:entry.form});
 fireEvent.click(screen.getByRole("button",{name:"读取绑定的真实学习问题"}));await screen.findByText(/操作未确认完成/);
 expect(original()?.assessment_id).toBe("assessment_fixed");
 assessmentRead={...assessmentRead,item_key:entry.item_key!,restricted:true};fireEvent.click(screen.getByRole("button",{name:"读取绑定的真实学习问题"}));await screen.findByText(/操作未确认完成/);expect(original()?.assessment_id).toBe("assessment_fixed");
 // Explicit reread of the same choice should not erase an already verified assessment.
 fireEvent.change(screen.getByLabelText("绑定实际课程"),{target:{value:"course_fixed"}});
 await screen.findByText(/课程与知识版本已核对/);expect(original()?.assessment_id).toBe("assessment_fixed");
 fireEvent.change(screen.getByLabelText("绑定实际课程"),{target:{value:"course_new"}});
 await waitFor(()=>expect(original()).toMatchObject({course_id:"course_new",item_key:"course:course_new:artifact:lesson_new",assessment_id:null,form:entry.form}));
 assessmentRead={assessment_id:"new_assessment",knowledge_id:"knowledge_fixed",knowledge_version:"knowledge_fixed",item_key:"course:course_new:artifact:lesson_new"};fireEvent.click(screen.getByRole("button",{name:"读取绑定的真实学习问题"}));await screen.findByText(/已核对关联题目/);expect(original()?.assessment_id).toBe("new_assessment");
 expect(call.mock.calls.some(([op])=>op==="teaching_create"||op==="learning_review")).toBe(false);
});
it.each(["unavailable","repeated-cursor","duplicate"] as const)("T1 paginates the optional course directory, preserves old binding after %s, then selects course 21",async mode=>{
 const f=fixture(),entry=boundTeachingDraft();f.server().state.teaching_drafts={"11:":entry};await f.session.load();
 const first=Array.from({length:20},(_,index)=>({manifest_id:"course_"+(index+1),title:"课程 "+(index+1),stale:false}));
 let tailReads=0;
 call.mockImplementation(async(op,p)=>{
  if(op==="teaching_list")return {items:[],next_cursor:null};
  if(op==="course_list"){
   if(!p?.cursor)return {items:first,next_cursor:"course-page-2"};
   expect(p.cursor).toBe("course-page-2");
   if(++tailReads===1){
    if(mode==="unavailable")throw Error("directory temporarily unavailable");
    if(mode==="repeated-cursor")return {items:[{manifest_id:"course_21",title:"课程 21",stale:false}],next_cursor:"course-page-2"};
    return {items:[first[19]],next_cursor:null};
   }
   return {items:[{manifest_id:"course_21",title:"课程 21",stale:false}],next_cursor:null};
  }
  if(op==="course_get"&&p.course_id==="course_21")return courseFixture("course_21","knowledge_fixed","lesson_21");
  throw Error("unexpected "+op);
 });
 render(component(f.session,"11"));
 const selection=screen.getByLabelText("绑定实际课程");
 expect(selection).toHaveValue("course_fixed");
 expect(screen.getByRole("option",{name:"保留的课程关联 · 未列入当前批次"})).toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:"读取可选课程"}));
 await screen.findByRole("option",{name:"课程 20"});
 expect(screen.getByText(/已读取 20 门课程，尚有更多/)).toBeVisible();
 expect(screen.queryByRole("option",{name:"课程 21"})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"读取更多课程"}));
 expect(await screen.findByText(/更多课程读取失败；已读取课程、原绑定和草稿保留/)).toHaveAttribute("role","alert");
 expect(selection).toHaveValue("course_fixed");
 expect(screen.getByLabelText("内容")).toHaveValue(entry.form.content);
 expect(screen.getByRole("option",{name:"课程 20"})).toBeInTheDocument();
 expect(screen.queryByRole("option",{name:"课程 21"})).not.toBeInTheDocument();
 expect(f.session.getSnapshot().state.teaching_drafts?.["11:"]).toMatchObject({course_id:entry.course_id,item_key:entry.item_key,assessment_id:entry.assessment_id,form:entry.form});
 fireEvent.click(screen.getByRole("button",{name:"读取更多课程"}));
 await screen.findByRole("option",{name:"课程 21"});
 expect(screen.getByText(/已读取 21 门课程；/)).toBeVisible();
 expect(screen.queryByRole("button",{name:"读取更多课程"})).not.toBeInTheDocument();
 expect(selection).toHaveValue("course_fixed");
 fireEvent.change(selection,{target:{value:"course_21"}});
 await screen.findByText(/课程与知识版本已核对/);
 expect(call.mock.calls.filter(([op])=>op==="course_list").map(([,p])=>p)).toEqual([{}, {cursor:"course-page-2"}, {cursor:"course-page-2"}]);
 expect(call.mock.calls.some(([op])=>op==="teaching_create"||op==="learning_review")).toBe(false);
 expect(f.session.getSnapshot().state.teaching_drafts?.["11:"]).toMatchObject({course_id:"course_21",item_key:"course:course_21:artifact:lesson_21",assessment_id:null,form:entry.form});
});
it("T1 rejected knowledge and same fixed knowledge read preserve course assessment; only a new verified source clears old binding",async()=>{
 const f=fixture(),entry=boundTeachingDraft();f.server().state.teaching_drafts={"11:":entry};await f.session.load();
 call.mockImplementation(async(op,p)=>{
  if(op==="teaching_list")return {items:[],next_cursor:null};
  if(op==="search")return {items:[{knowledge_id:"knowledge_bad",head:"错误知识"},{knowledge_id:"knowledge_fixed",head:"原固定知识"},{knowledge_id:"knowledge_new",head:"新知识"}]};
  if(op==="knowledge_get")return p.id==="knowledge_bad"?{knowledge_id:"not_the_requested_id",status:"candidate"}:{knowledge_id:p.id,status:"accepted"};
  throw Error("unexpected "+op);
 });
 render(component(f.session,"11"));fireEvent.change(screen.getByLabelText("查找来源知识"),{target:{value:"已存在知识"}});
 fireEvent.click(screen.getByRole("button",{name:"搜索来源知识"}));await screen.findByRole("button",{name:"错误知识"});
 const current=()=>f.session.getSnapshot().state.teaching_drafts?.["11:"];
 fireEvent.click(screen.getByRole("button",{name:"错误知识"}));await screen.findByText(/操作未确认完成/);
 expect(current()).toMatchObject({knowledge_id:"knowledge_fixed",course_id:"course_fixed",item_key:entry.item_key,assessment_id:"assessment_fixed",form:entry.form});
 fireEvent.click(screen.getByRole("button",{name:"原固定知识"}));await screen.findByText(/原课程和题目关联保留/);
 expect(current()).toMatchObject({knowledge_id:"knowledge_fixed",course_id:"course_fixed",item_key:entry.item_key,assessment_id:"assessment_fixed"});
 fireEvent.click(screen.getByRole("button",{name:"新知识"}));await waitFor(()=>expect(current()).toMatchObject({knowledge_id:"knowledge_new",course_id:null,item_key:null,assessment_id:null,form:entry.form}));
 expect(call.mock.calls.some(([op])=>op==="teaching_create"||op==="learning_review")).toBe(false);
});

it("T1 reset of all metadata-only inputs safely removes only that journal, returns dirty false and reopens truly blank",async()=>{
 const f=fixture(),other=draft("08");f.server().state.teaching_drafts={"08:":other};await f.session.load();
 const events:CustomEvent[]=[];const watcher=(event:Event)=>events.push(event as CustomEvent);
 window.addEventListener("archeaxis-draft-dirty",watcher);
 try{
  const original=render(component(f.session,"12"));
  expect(events.at(-1)?.detail.dirty).toBe(false);
  fireEvent.click(screen.getByText("记录属性与关联"));
  fireEvent.change(screen.getByLabelText("反馈分类"),{target:{value:"mastery"}});
  fireEvent.change(screen.getByLabelText("范围"),{target:{value:"manual_exchange"}});
  fireEvent.change(screen.getByLabelText("隐私"),{target:{value:"authorized_export"}});
  fireEvent.change(screen.getByLabelText("评测准则版本"),{target:{value:"v1"}});
  await act(async()=>{await f.session.flush();});expect(f.server().state.teaching_drafts?.["12:"]?.form).toMatchObject({feedback_class:"mastery",scope:"manual_exchange",privacy:"authorized_export",rubric_version:"v1"});
  expect(events.at(-1)?.detail.dirty).toBe(true);
  fireEvent.change(screen.getByLabelText("反馈分类"),{target:{value:""}});
  fireEvent.change(screen.getByLabelText("范围"),{target:{value:"personal"}});
  fireEvent.change(screen.getByLabelText("隐私"),{target:{value:"local_only"}});
  fireEvent.change(screen.getByLabelText("评测准则版本"),{target:{value:""}});
  await act(async()=>{await f.session.flush();});expect(f.server().state.teaching_drafts).toEqual({"08:":other});
  expect(events.at(-1)?.detail.dirty).toBe(false);
  original.unmount();const reopened=new CoreWorkingStateSession(f.transport);await reopened.load();render(component(reopened,"12"));
  expect(screen.getByLabelText("用途")).toHaveValue("");expect(screen.getByLabelText("内容")).toHaveValue("");expect(screen.getByLabelText("反馈分类")).toHaveValue("");expect(screen.getByLabelText("范围")).toHaveValue("personal");
  expect(call.mock.calls.some(([op])=>["teaching_create","document_create","learning_review"].includes(op))).toBe(false);
 }finally{window.removeEventListener("archeaxis-draft-dirty",watcher);}
});

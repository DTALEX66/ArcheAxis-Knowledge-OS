import { createHash, webcrypto } from "node:crypto";
import { ApiError } from "../api/client";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { PersonalAssetVisit, type AssetVisit } from "../presentation/personalAssetVisit";
import { VISUAL_PPTX_ATTRIBUTE, VISUAL_PPTX_SCHEMA } from "../presentation/visualPptxBinding";
import officialCourse from "../test/fixtures/openmaicV17.json?raw";
import { beforeEach, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CanonicalLearningJourneySpace } from "../spaces/CanonicalLearningJourneySpace";
const bridge = vi.hoisted(() => ({ call: vi.fn() }));
const journal = vi.hoisted(() => ({ value: null as null | {state:{pending_reviews:Record<string,{item_key:string}>};server?:{workspace_id:string;restore_epoch:string;recovery_requires_confirmation:boolean};status?:"ready"} }));
vi.mock("../presentation/useCoreWorkingState", () => ({useOptionalCoreWorkingState:()=>journal.value}));
vi.mock("../api/core", () => ({
  coreCommand: bridge.call,
  async readInitialScenePosition(document_id:string) {
    try { return await bridge.call("document_get",{document_id}); }
    catch(error) {
      if(error instanceof ApiError && error.status===404 && error.message==="missing fixed position")return null;
      throw error;
    }
  },
}));
vi.mock("../spaces/CanonicalLearningSpace", () => ({ CanonicalLearningSpace: ({ initialItemKey, overview }: { initialItemKey?: string; overview?:{startLabel:string;onStart:()=>void} }) => <div>真实练习入口 {initialItemKey}{overview&&<button onClick={overview.onStart}>{overview.startLabel}</button>}</div> }));
vi.mock("../components/KnowledgeCoursePanel", () => ({ KnowledgeCoursePanel: ({ courseId, knowledgeId, onLearning }: { courseId?: string; knowledgeId?: string; onLearning: (key: string) => void }) => <div>课程读回 {courseId ?? knowledgeId}<button onClick={() => onLearning("real-course-item")}>练习当前课时</button></div> }));
const row = (id: string, stale = false) => ({ manifest_id: id, title: `课程${id}`, stale, status: "candidate", human_review_required: true });
beforeEach(() => {
  journal.value = null;
  bridge.call.mockReset(); bridge.call.mockImplementation(async (operation: string) => {
    if (operation === "course_list") return { items: [row("c1")], next_cursor: null };
    if (operation === "search") return { items: [{ knowledge_id: "k1", head: "真实知识" }] };
    if (operation === "knowledge_get") return { knowledge_id: "k1", status: "accepted", source_id: "s1", anchor_id: "a1" };
    if (operation === "knowledge_qualification") return {knowledge_id:"k1",exists:true,status:"accepted",currentness:"current",active:true,superseded_by:null,successor_count:0,valid_to:null};
    throw new Error(operation);
  });
});
it("offers an actionable first step without disabled practice controls before an item is selected",async()=>{
 const onOpenPage=vi.fn();render(<CanonicalLearningJourneySpace pageId="06" onOpenPage={onOpenPage}/>);
 await waitFor(()=>expect(screen.getByRole("button",{name:"选择已有课程"})).toBeEnabled());
 expect(screen.queryByRole("button",{name:"记录我的讲解"})).toBeNull();
 expect(screen.queryByRole("button",{name:"记录复习反馈"})).toBeNull();
 await userEvent.click(screen.getByRole("button",{name:"选择已有课程"}));
 expect(screen.getByRole("button",{name:"课程c1"})).toBeVisible();
});
it("routes an empty library to real source selection instead of inventing a course or mastery",async()=>{
 bridge.call.mockResolvedValue({items:[],next_cursor:null});
 render(<CanonicalLearningJourneySpace pageId="06"/>);
 await userEvent.click(screen.getByRole("button",{name:"从已有知识开始"}));
 expect(screen.getByRole("region",{name:"课程来源选择"})).toBeVisible();
 expect(bridge.call.mock.calls.some(([op])=>op==="course_from_knowledge"||op==="learning_review")).toBe(false);
});
it("recovers the persisted pending review on the restored feedback scene without submitting", async () => {
  journal.value={state:{pending_reviews:{e1:{item_key:"persisted-item"}}}};
  render(<CanonicalLearningJourneySpace pageId="12" />);
  expect(await screen.findByText(/真实练习入口 persisted-item/)).toBeInTheDocument();
  expect(bridge.call.mock.calls.some(([op])=>op==="learning_review")).toBe(false);
});
it("does not choose between multiple pending learning identities", async () => {
  journal.value={state:{pending_reviews:{e1:{item_key:"first"},e2:{item_key:"second"}}}};
  render(<CanonicalLearningJourneySpace pageId="12" />);
  await userEvent.click(within(screen.getByRole("navigation",{name:"学习内容导航"})).getByRole("button",{name:"课程与课时"}));
  await screen.findByRole("button",{name:"课程c1"});
  expect(screen.queryByText(/真实练习入口/)).not.toBeInTheDocument();
});
it("opens a persisted course without regenerating it and sends the actual assessment key to review", async () => {
  const onOpenPage = vi.fn(); render(<CanonicalLearningJourneySpace pageId="07" onOpenPage={onOpenPage} />);
  await userEvent.click(await screen.findByRole("button", { name: "课程c1" }));
  expect(screen.getByText(/课程读回 c1/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "练习当前课时" }));
  expect(screen.getByText(/真实练习入口 real-course-item/)).toBeInTheDocument();
  expect(onOpenPage).toHaveBeenLastCalledWith("06");
  expect(bridge.call).not.toHaveBeenCalledWith("course_from_knowledge", expect.anything());
});
it("keeps stale historical courses discoverable without fabricated progress", async () => {
  bridge.call.mockResolvedValue({ items: [row("old", true)], next_cursor: null });
  render(<CanonicalLearningJourneySpace pageId="07" />);
  expect(await screen.findByText(/来源已变化 · 历史只读/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "课程old" }));
  expect(screen.getByText(/课程读回 old/)).toBeInTheDocument();
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
});
it("uses Core's cursor for more courses and keeps the existing selection", async () => {
  bridge.call.mockImplementation(async (_operation: string, payload: { cursor?: string }) => payload.cursor
    ? { items: [row("c2")], next_cursor: null } : { items: [row("c1")], next_cursor: "c1" });
  render(<CanonicalLearningJourneySpace pageId="07" />);
  await userEvent.click(await screen.findByRole("button", { name: "课程c1" }));
  await userEvent.click(screen.getByRole("button", { name: "读取更多课程" }));
  expect(await screen.findByRole("button", { name: "课程c2" })).toBeInTheDocument();
  expect(screen.getByText(/课程读回 c1/)).toBeInTheDocument();
  expect(bridge.call).toHaveBeenCalledWith("course_list", { cursor: "c1" });
});
it("offers one source action and never labels a failed refresh as an empty course list", async () => {
  bridge.call.mockResolvedValueOnce({items:[],next_cursor:null}).mockRejectedValueOnce(new Error("SQLite fixture path /private/failed"));
  render(<CanonicalLearningJourneySpace pageId="07"/>);
  expect(await screen.findByText("尚无已保存课程。")).toBeVisible();
  expect(screen.queryByText(/请选择课程或来源知识|打开一份课程/)).toBeNull();
  expect(screen.getByRole("button",{name:"选择课程来源"})).toBeEnabled();
  await userEvent.click(screen.getByRole("button",{name:"刷新课程"}));
  expect(await screen.findByRole("alert")).toHaveTextContent("课程列表读取失败");
  expect(screen.queryByText(/尚无已保存课程|SQLite fixture/)).toBeNull();
  expect(screen.getByRole("button",{name:"查看诊断：课程列表读取失败"})).toBeEnabled();
  await userEvent.click(screen.getByRole("button",{name:"选择课程来源"}));
  expect(screen.getByRole("region",{name:"课程来源选择"})).toBeVisible();
  expect(screen.queryByRole("button",{name:"查看诊断：课程列表读取失败"})).toBeNull();
  await userEvent.click(screen.getByRole("button",{name:"课程与课时"}));
  expect(screen.getByRole("button",{name:"查看诊断：课程列表读取失败"})).toBeEnabled();
  expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["course_list","course_list"]);
});
it("shows an unavailable Core as a read failure instead of empty or demo courses", async () => {
  bridge.call.mockRejectedValue(new Error("no Core")); render(<CanonicalLearningJourneySpace pageId="07" />);
  expect(await screen.findByText(/课程列表读取失败/)).toBeInTheDocument();
  expect(screen.queryByText(/尚无已保存课程/)).not.toBeInTheDocument();
  expect(screen.queryByText(/课程读回/)).not.toBeInTheDocument();
});
it("rechecks source knowledge before offering candidate creation", async () => {
  render(<CanonicalLearningJourneySpace pageId="06" />);
  await userEvent.click(screen.getByRole("button",{name:"课程来源"}));
  await userEvent.click(screen.getByRole("button", { name: "搜索知识" }));
  await userEvent.click(await screen.findByRole("button", { name: "真实知识" }));
  await waitFor(() => expect(bridge.call).toHaveBeenCalledWith("knowledge_get", { id: "k1" }));
  expect(screen.getByText(/课程读回 k1/)).toBeInTheDocument();
});
it("keeps an unlocated source in search without dispatching generation", async () => {
  const saved = bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation((op: string, p: unknown) => op === "knowledge_get"
    ? Promise.resolve({knowledge_id:"k1",status:"accepted",source_id:null,anchor_id:null}) : saved(op,p));
  render(<CanonicalLearningJourneySpace pageId="07" libraryTabs/>);
  const user=userEvent.setup();
  await user.click(await screen.findByText("课程工具"));
  await user.click(screen.getByRole("button",{name:"课程来源"}));
  const field=screen.getByRole("textbox",{name:"查找课程来源知识"});
  await user.type(field,"真实{Enter}");
  const hit=await screen.findByRole("button",{name:"真实知识"});
  hit.focus();
  await user.keyboard("{Enter}");
  expect(await screen.findByText(/未关联来源位置/)).toBeVisible();
  expect(field).toHaveValue("真实");
  expect(hit).toHaveFocus();
  expect(screen.queryByText(/课程读回 k1/)).toBeNull();
  expect(bridge.call.mock.calls.map(([op])=>op)).not.toContain("course_from_knowledge");
  await user.type(field,"记录");
  expect(screen.queryByText(/未关联来源位置/)).toBeNull();
  expect(screen.queryByRole("button",{name:"真实知识"})).toBeNull();
});
it("retains an eligible search result and ignores a late check from the previous query",async()=>{
  const saved=bridge.call.getMockImplementation()!;
  let release!:(v:unknown)=>void;
  const pending=new Promise(resolve=>{release=resolve;});
  bridge.call.mockImplementation((op:string,p:unknown)=>op==="knowledge_qualification"?pending:saved(op,p));
  render(<CanonicalLearningJourneySpace pageId="07" libraryTabs/>);
  const user=userEvent.setup();
  await user.click(await screen.findByText("课程工具"));
  await user.click(screen.getByRole("button",{name:"课程来源"}));
  const field=screen.getByRole("textbox",{name:"查找课程来源知识"});
  await user.type(field,"真实{Enter}");
  await user.click(await screen.findByRole("button",{name:"真实知识"}));
  await waitFor(()=>expect(bridge.call).toHaveBeenCalledWith("knowledge_qualification",{id:"k1"}));
  await user.type(field,"记录");
  release(await saved("knowledge_qualification"));
  await user.keyboard("{Enter}");
  const hit=await screen.findByRole("button",{name:"真实知识"});
  expect(screen.queryByText(/课程读回 k1/)).toBeNull();
  await user.click(hit);
  expect(await screen.findByText(/课程读回 k1/)).toBeVisible();
  expect(hit).toHaveAttribute("aria-expanded","true");
  expect(field).toHaveValue("真实记录");
  await user.click(hit);
  expect(screen.queryByText(/课程读回 k1/)).toBeNull();
});
it("does not treat rejected knowledge as a usable course source", async () => {
  const original = bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation((op: string, payload: unknown) => op === "knowledge_get" ? Promise.resolve({ knowledge_id: "k1", status: "rejected" }) : original(op, payload));
  render(<CanonicalLearningJourneySpace />);
  await userEvent.click(screen.getByRole("button",{name:"课程来源"}));
  await userEvent.click(screen.getByRole("button", { name: "搜索知识" }));
  await userEvent.click(await screen.findByRole("button", { name: "真实知识" }));
  expect(await screen.findByText(/此知识暂不能用于生成课程/)).toBeInTheDocument();
  expect(screen.getByRole("button",{name:"查看诊断：课程来源核对失败"})).toBeEnabled();
  expect(screen.queryByText(/课程读回 k1/)).not.toBeInTheDocument();
});

it("keeps one Stitch learning content slot visible and retains the actual course and practice nodes",async()=>{
 render(<CanonicalLearningJourneySpace pageId="07"/>);const nav=screen.getByRole("navigation",{name:"学习内容导航"});
 await userEvent.click(await screen.findByRole("button",{name:"课程c1"}));const course=screen.getByText(/课程读回 c1/);const courseSlot=screen.getByRole("region",{name:"课程内容槽"});
 await userEvent.click(screen.getByRole("button",{name:"练习当前课时"}));const practice=screen.getByText(/真实练习入口 real-course-item/);
 expect(practice).toBeVisible();expect(screen.getByRole("region",{name:"练习内容槽"})).toHaveFocus();expect(course).toBeInTheDocument();expect(course).not.toBeVisible();expect(screen.queryByRole("region",{name:"课程内容槽"})).not.toBeInTheDocument();
 await userEvent.click(within(nav).getByRole("button",{name:"课程与课时"}));expect(screen.getByRole("region",{name:"课程内容槽"})).toBe(courseSlot);expect(course).toBeVisible();expect(practice).not.toBeVisible();
 await userEvent.click(within(nav).getByRole("button",{name:"学习路径"}));expect(screen.getByText(/真实练习入口 real-course-item/)).toBe(practice);expect(practice).toBeVisible();
 expect(bridge.call.mock.calls.some(([op])=>op==="learning_review"||op==="course_from_knowledge")).toBe(false);
});
it("keeps source search input across content navigation and never invents a course selection",async()=>{
 render(<CanonicalLearningJourneySpace pageId="06"/>);const nav=screen.getByRole("navigation",{name:"学习内容导航"});
 await userEvent.click(within(nav).getByRole("button",{name:"课程来源"}));expect(within(nav).getByRole("button",{name:"课程来源"})).toHaveFocus();const input=screen.getByRole("textbox",{name:"查找课程来源知识"});await userEvent.type(input,"真实来源问题");
 await userEvent.click(within(nav).getByRole("button",{name:"课程与课时"}));expect(input).toBeInTheDocument();expect(input).not.toBeVisible();
 await userEvent.click(within(nav).getByRole("button",{name:"课程来源"}));expect(screen.getByRole("textbox",{name:"查找课程来源知识"})).toBe(input);expect(input).toHaveValue("真实来源问题");expect(screen.queryByText(/课程读回/)).not.toBeInTheDocument();
});

function readyCourseScope(){
 journal.value={state:{pending_reviews:{}},server:{workspace_id:"a".repeat(32),restore_epoch:"initial",recovery_requires_confirmation:false},status:"ready"};
}
// Synthetic local transport only. Use the actual visual projection verifier,
// position identity and player for the three independent resume entrances.
it.each(["06","07","23","changed course","changed position"] as const)(
 "resumes a visual PPTX position through %s without substituting a page",async mode=>{
  readyCourseScope();vi.stubGlobal("crypto",webcrypto);
  try{
   await import("../components/VisualPptxCourse");
   const digest=(value:string|Uint8Array)=>createHash("sha256").update(value).digest("hex");
   const original=new Uint8Array([0x50,0x4b,3,4,5]);
   const source={source_id:"visual_source",sha256:digest(original)};
   const importer={version:"0.3.1",sha256:"6a15b9cde267a1bead50772fc789e50204094007399ee23c5d1e9b5503b77405"};
   const request="visual_pptx_course_"+digest(JSON.stringify([VISUAL_PPTX_SCHEMA,source.source_id,source.sha256]));
   const frame=JSON.stringify({schema:"archeaxis.openmaic-pptx-import-result/v1",status:"CANDIDATE",request_id:request,
    source_sha256:source.sha256,importer_version:importer.version,importer_sha256:importer.sha256,losses:[],
    slides:[1,2].map(order=>({order,viewport_width:960,viewport_height:720,elements:[]}))});
   const projection={source_id:"visual_projection",sha256:digest(frame)};
   const editor={type:"doc",content:[],attrs:{[VISUAL_PPTX_ATTRIBUTE]:{schema:VISUAL_PPTX_SCHEMA,source,projection,importer,slide_count:2}}};
   const course={document_id:await documentRequestIdentity(request),version:1,content_sha256:digest(JSON.stringify(editor))};
   const deck={...course,source_id:source.source_id,source_revision:source.sha256,title:"视觉 PPTX 课堂 · 例题",text_projection:"",editor_json:editor};
   const workspace_id=journal.value!.server!.workspace_id;
   const id=await documentRequestIdentity("imported_course_position_"+digest(JSON.stringify([workspace_id,course])));
   const progress={type:"doc",content:[],attrs:{archeaxis_imported_course_position:{
    schema:"archeaxis.imported-course-position/v1",workspace_id,course,scene_order:2,learning_evidence:"NONE"}}};
   const pin={document_id:id,version:3,content_sha256:digest(JSON.stringify(progress)),title:"课程阅读位置 · "+deck.title,
    source_id:null,source_revision:null};
   const fromAssets=mode!=="06"&&mode!=="07";
   const visit:AssetVisit|undefined=fromAssets?{destination:"06",trigger:null,
    landing:{kind:"document",page:"06",category:"progress",row:pin}}:undefined;
   let positionReads=0;
   bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>={})=>{
    if(op==="course_list")return {items:[],next_cursor:null};
    if(op==="documents_list")return {documents:fromAssets?[]:[pin],next_cursor:null};
    if(op==="document_get"&&payload.document_id===id){
     ++positionReads;
     const changed=mode==="changed position"&&positionReads>=3;
     return {...pin,version:changed?pin.version+1:pin.version,text_projection:"",editor_json:progress};
    }
    if(op==="document_get"&&payload.document_id===deck.document_id)
     return mode==="changed course"?{...deck,content_sha256:"c".repeat(64)}:deck;
    if(op==="source_original"&&payload.source_id===source.source_id)return {...source,name:"例题.pptx",
     media_type:"application/vnd.openxmlformats-officedocument.presentationml.presentation",content_base64:Buffer.from(original).toString("base64")};
    if(op==="source_original"&&payload.source_id===projection.source_id)return {...projection,name:"visual.json",
     media_type:"application/json",content_base64:Buffer.from(frame).toString("base64")};
    throw Error(op);
   });
   const user=userEvent.setup();
   render(<PersonalAssetVisit.Provider value={{visit,record:vi.fn()}}>
    <CanonicalLearningJourneySpace pageId={mode==="07"?"07":"06"} libraryTabs onOpenPage={vi.fn()}/>
   </PersonalAssetVisit.Provider>);
   if(!fromAssets)await user.click(await screen.findByRole("button",{name:"继续听课"}));
   if(mode==="changed course"){
    expect(await screen.findByRole("button",{name:"重新核对"})).toBeVisible();
    expect(positionReads).toBe(1);
    expect(bridge.call).toHaveBeenCalledWith("document_get",{document_id:deck.document_id});
    expect(bridge.call.mock.calls.some(([op])=>op==="source_original")).toBe(false);
    expect(screen.queryByRole("article",{name:"视觉 PowerPoint 课堂"})).toBeNull();
   }else if(mode==="changed position"){
    expect(await screen.findByRole("alert")).toHaveTextContent("无法核对这次保存的课件位置");
    await user.click(screen.getByRole("button",{name:"重新核对"}));
    await waitFor(()=>expect(positionReads).toBe(4));
    expect(await screen.findByRole("alert")).toHaveTextContent("无法核对这次保存的课件位置");
    expect(screen.queryByRole("article",{name:"视觉 PowerPoint 课堂"})).toBeNull();
   }else{
    expect(await screen.findByText("第 2 / 2 页")).toBeVisible();
    expect(screen.getByRole("button",{name:"保存课程位置"})).toBeEnabled();
    expect(screen.queryByText("第 1 / 2 页")).toBeNull();
   }
   expect(bridge.call.mock.calls.every(([op])=>["course_list","documents_list","document_get","source_original"].includes(op))).toBe(true);
  }finally{vi.unstubAllGlobals();}
 });
it.each(["native","external","scene"] as const)("T2 a unique stored %s with zero saved positions is an open action, not pretend resume",async kind=>{
 readyCourseScope();
 const doc={document_id:"course-doc",title:kind==="external"?"外部课程候选 · 课一":"OpenMAIC candidate · 图示课",version:1,content_sha256:"a".repeat(64)};
 bridge.call.mockImplementation(async(op:string)=>{
  if(op==="course_list")return {items:kind==="native"?[row("c1")]:[],next_cursor:null};
  if(op==="documents_list")return {documents:kind==="native"?[]:[doc],next_cursor:null};
  throw Error(op);
 });
 render(<CanonicalLearningJourneySpace pageId="07" libraryTabs />);
 const expected=kind==="native"?"打开课程":"打开课件";
 const open=await screen.findByRole("button",{name:expected});
 expect(screen.queryByRole("button",{name:"继续听课"})).not.toBeInTheDocument();
 expect(bridge.call.mock.calls.some(([op])=>op==="document_get"||op==="learning_review")).toBe(false);
 if(kind==="native"){await userEvent.click(open);expect(await screen.findByText("课程读回 c1")).toBeInTheDocument();}
});
it("T2 only an actual single saved position can offer continue; exact read failure cannot switch to a different course",async()=>{
 readyCourseScope();
 const pin={document_id:"position-exact",title:"课程阅读位置 · 已保存课时",version:4,content_sha256:"b".repeat(64)};
 bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>{
  if(op==="course_list")return {items:[row("c1")],next_cursor:null};
  if(op==="documents_list")return {documents:[pin],next_cursor:null};
  if(op==="document_get"){expect(payload).toEqual({document_id:pin.document_id});throw Error("unavailable fixed position");}
  throw Error(op);
 });
 render(<CanonicalLearningJourneySpace pageId="07" libraryTabs />);
 const resume=await screen.findByRole("button",{name:"继续听课"});
 expect(screen.getByText("上次学到")).toBeInTheDocument();
 expect(screen.queryByRole("button",{name:"打开课程"})).not.toBeInTheDocument();
 expect(bridge.call.mock.calls.some(([op])=>op==="document_get")).toBe(false);
 await userEvent.click(resume);
 await screen.findByText(/原课或课时位置已变化，请重新核对/);
 expect(bridge.call.mock.calls.filter(([op])=>op==="document_get")).toEqual([["document_get",{document_id:"position-exact"}]]);
 expect(screen.queryByText("课程读回 c1")).not.toBeInTheDocument();
 expect(bridge.call.mock.calls.some(([op])=>op==="learning_review"||op==="document_create")).toBe(false);
});


// The real v1.7.1 fixture and real ImportedCoursePanel save path are used:
// a document listed only after the confirmed write must replace the stale
// directory on the first guarded return. No real Core/model is invoked.
it("refreshes the originally empty classroom directory after saving and returning from the actual external importer",async()=>{
 readyCourseScope();vi.stubGlobal("crypto",webcrypto);
 // Compile the real lazy importer before timing the business assertions.
 // The production browser gate still exercises the actual lazy entry.
 await import("../components/ImportedCoursePanel");
 const bytes=new TextEncoder().encode(officialCourse);
 const sha=createHash("sha256").update(bytes).digest("hex");
 expect(sha).toBe("4b2509d8c908bcd477c570d0f6d6817e279f71c5a95568138878bc959d6f1673");
 let saved:Record<string,unknown>|undefined;
 let finishPositionRead!:()=>void;
 const positionRead=new Promise<void>(resolve=>{finishPositionRead=resolve;});
 const original={source_id:"source_fixed_external",sha256:sha,content_base64:Buffer.from(bytes).toString("base64")};
 bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>={})=>{
  if(op==="course_list")return {items:[],next_cursor:null};
  if(op==="documents_list")return {documents:saved?[saved]:[],next_cursor:null};
  if(op==="source_import"){
   const body=payload.body as {content_base64:string};
   expect(body.content_base64).toBe(original.content_base64);
   return {source_id:original.source_id,sha256:sha,duplicate:false};
  }
  if(op==="source_original")return structuredClone(original);
  if(op==="document_create"){
   const body=payload.body as {create_request_id:string;editor_json:object;title:string;source_id:string;source_revision:string};
   expect(body.source_id).toBe(original.source_id);expect(body.source_revision).toBe(sha);
   saved={...body,document_id:await documentRequestIdentity(body.create_request_id),version:1,
     content_sha256:createHash("sha256").update(JSON.stringify(body.editor_json)).digest("hex"),text_projection:"材料核对",blocks:[]};
   return structuredClone(saved);
  }
  if(op==="document_get"){
   if(saved&&payload.document_id===saved.document_id)return structuredClone(saved);
   await positionRead;
   throw new ApiError(404,"missing fixed position");
  }
  throw Error(op);
 });
 const user=userEvent.setup();render(<CanonicalLearningJourneySpace pageId="07" libraryTabs/>);
 await screen.findByText("尚无已保存课程。");
 expect(screen.getByText("课程工具").closest("details")).not.toHaveAttribute("open");
 expect(screen.getByRole("button",{name:"导入或打开外部课程"})).toBeVisible();
 expect(screen.getByRole("button",{name:"浏览已存课件"})).toBeVisible();
 await user.click(screen.getByText("课程工具"));
 await user.click(screen.getByRole("button",{name:"导入或打开外部课程"}));
 const importer=await screen.findByRole("region",{name:"外部课程候选"});
 const file=new File([bytes],"manifest.json",{type:"application/json"});
 Object.defineProperty(file,"arrayBuffer",{value:async()=>bytes.slice().buffer});
 await user.upload(within(importer).getByLabelText("选择课程文件",{selector:"input"}),file);
 await user.click(await within(importer).findByRole("button",{name:"保全原件并保存课程候选"}));
 await within(importer).findByText(/候选已保存并读回核对/);
 const listReads=bridge.call.mock.calls.filter(([op])=>op==="documents_list").length;
 // The saved-course receipt may appear while the independent position read is pending.
 const navigation=within(importer).getByRole("navigation",{name:"课程场景"});
 const next=within(navigation).getByRole("button",{name:"下一节"});
 await waitFor(()=>expect(next).toBeDisabled());
 await user.click(next);
 expect(navigation).toHaveTextContent("第 1 / 2 节");
 expect(within(importer).queryByRole("group",{name:"哪个是原件？"})).toBeNull();
 finishPositionRead();
 await waitFor(()=>expect(next).toBeEnabled());
 await user.click(next);
 expect(navigation).toHaveTextContent("第 2 / 2 节");
 const question=await within(importer).findByRole("group",{name:"哪个是原件？"});
 expect(question).toBeVisible();
 await user.click(within(question).getByRole("radio",{name:"原件"}));
 const back=screen.getByRole("button",{name:"返回课程目录"});
 await waitFor(()=>expect(back).toBeDisabled());
 expect(bridge.call.mock.calls.filter(([op])=>op==="documents_list")).toHaveLength(listReads);
 await user.click(within(question).getByRole("button",{name:"清空本次输入"}));
 await waitFor(()=>expect(back).toBeEnabled());
 await user.click(back);
 const directory=screen.getByRole("region",{name:"已保存课程"});
 expect(within(directory).queryByText("尚无已保存课程。")).toBeNull();
 expect(await within(directory).findByRole("button",{name:"材料核对"})).toBeVisible();
 expect(within(directory).getByRole("button",{name:"打开课件"})).toBeVisible();
 expect(within(directory).queryByRole("button",{name:"继续听课"})).toBeNull();
 expect(bridge.call.mock.calls.filter(([op])=>op==="documents_list")).toHaveLength(listReads+1);
 expect(bridge.call.mock.calls.filter(([op])=>op==="document_create")).toHaveLength(1);
 expect(bridge.call.mock.calls.some(([op])=>op.startsWith("learning_provider_")||op==="learning_review")).toBe(false);
});

it("does not refresh the external directory against an unconfirmed restored workspace",async()=>{
 readyCourseScope();
 bridge.call.mockImplementation(async(op:string)=>{
  if(op==="course_list")return {items:[],next_cursor:null};
  if(op==="documents_list")return {documents:[],next_cursor:null};
  throw Error(op);
 });
 const user=userEvent.setup();const page=<CanonicalLearningJourneySpace pageId="07" libraryTabs/>;
 const view=render(page);await screen.findByText("尚无已保存课程。");
 await user.click(screen.getByText("课程工具"));
 await user.click(screen.getByRole("button",{name:"导入或打开外部课程"}));
 await screen.findByRole("region",{name:"外部课程候选"});
 const reads=bridge.call.mock.calls.filter(([op])=>op==="documents_list").length;
 journal.value={...journal.value!,server:{workspace_id:"b".repeat(32),restore_epoch:"new",recovery_requires_confirmation:true}};
 view.rerender(<CanonicalLearningJourneySpace pageId="07" libraryTabs/>);
 await user.click(screen.getByRole("button",{name:"返回课程目录"}));
 expect(bridge.call.mock.calls.filter(([op])=>op==="documents_list")).toHaveLength(reads);
 expect(bridge.call.mock.calls.some(([op])=>op==="document_create"||op==="document_draft")).toBe(false);
});

it("ordinary course source back navigation does not re-read the existing directory",async()=>{
 readyCourseScope();
 bridge.call.mockImplementation(async(op:string)=>{
  if(op==="course_list")return {items:[],next_cursor:null};
  if(op==="documents_list")return {documents:[],next_cursor:null};
  throw Error(op);
 });
 const user=userEvent.setup();render(<CanonicalLearningJourneySpace pageId="07" libraryTabs/>);
 await screen.findByText("尚无已保存课程。");
 const reads=bridge.call.mock.calls.filter(([op])=>op==="documents_list").length;
 await user.click(screen.getByText("课程工具"));
 await user.click(screen.getByRole("button",{name:"课程来源"}));
 expect(screen.getByRole("region",{name:"课程来源选择"})).toBeVisible();
 await user.click(screen.getByRole("button",{name:"返回课程目录"}));
 expect(bridge.call.mock.calls.filter(([op])=>op==="documents_list")).toHaveLength(reads);
});

it("offers exactly one visible P07 catalog retry beside its diagnostic, retaining history and reporting a genuine read",async()=>{
 readyCourseScope();
 let reads=0, resolveRetry!:(value:unknown)=>void;
 let retry=new Promise(resolve=>{resolveRetry=resolve;});
 bridge.call.mockImplementation(async(op:string)=>{
  if(op==="documents_list")return {documents:[],next_cursor:null};
  if(op==="course_list"){
   if(++reads===1)throw Error("synthetic catalog failure");
   return retry;
  }
  throw Error(op);
 });
 render(<CanonicalLearningJourneySpace pageId="07" libraryTabs/>);
 const panel=await screen.findByRole("group",{name:"读取与恢复课程列表"});
 expect(within(panel).getByRole("alert")).toHaveTextContent("课程列表读取失败，请重试。");
 expect(screen.queryByText("尚无已保存课程。")).toBeNull();
 const button=within(panel).getByRole("button",{name:"重试读取课程"});
 expect(button).toBeVisible();
 expect(within(panel).getByRole("button",{name:"查看诊断：课程列表读取失败"})).toBeVisible();
 expect(screen.getAllByRole("button",{name:"重试读取课程",hidden:true})).toHaveLength(1);
 expect(screen.queryByRole("button",{name:"刷新课程",hidden:true})).toBeNull();
 await userEvent.click(button);
 expect(screen.getByRole("heading",{name:"已保存课程"})).toHaveFocus();
 expect(screen.getByText("正在读取课程…")).toBeVisible();
 expect(screen.queryByRole("button",{name:"查看诊断：课程列表读取失败"})).toBeNull();
 expect(screen.queryByText("尚无已保存课程。")).toBeNull();
 resolveRetry({items:[row("recovered")],next_cursor:null});
 expect(await screen.findByRole("button",{name:"课程recovered"})).toBeVisible();
 expect(screen.queryByRole("group",{name:"读取与恢复课程列表"})).toBeNull();
 expect(screen.queryByRole("alert")).toBeNull();
 expect(screen.queryByText("尚无已保存课程。")).toBeNull();
 expect(reads).toBe(2);
 expect(bridge.call.mock.calls.every(([op])=>["course_list","documents_list"].includes(op))).toBe(true);
});

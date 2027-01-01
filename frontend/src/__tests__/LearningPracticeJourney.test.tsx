import {storedReview} from "./fixtures/storedReview";
import {useDiagnostics} from "../presentation/diagnostics";
import {findLearningItemButton} from "../test/learningQueue";
import {useState} from "react";
import {createHash,webcrypto} from "node:crypto";
import {simulateCitationLayout} from "../test/citationLayout";
import {beforeEach,it,expect,onTestFinished,vi} from "vitest";
import {act,render,screen,fireEvent,waitFor,within} from "@testing-library/react";
import {SpaceView} from "../spaces/SpaceView";
import {CanonicalLearningSpace} from "../spaces/CanonicalLearningSpace";
import {LearningContentVisible} from "../spaces/LearningLibraryTabs";
import {CanonicalTeachingSpace} from "../spaces/CanonicalTeachingSpace";
import {resolveLearningJourney} from "../presentation/learningJourney";
let observedDiagnostics:ReturnType<typeof useDiagnostics>=[];
function ObserveDiagnostics(){observedDiagnostics=useDiagnostics();return null;}
function getDiagnosticEntries(){return observedDiagnostics;}
const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const key="course:course-exact:artifact:lesson-exact",knowledgeId="knowledge-exact";
const snapshotScope={workspace_id:"e".repeat(32),restore_epoch:"initial"};
const lessonPin=(revision="source-revision-exact")=>({...snapshotScope,artifact_id:"lesson-exact",knowledge_id:knowledgeId,
  source_id:"source-exact",source_revision:revision});
const snapshotCall=(revision?:string)=>["course_lesson_snapshot_read",{course_id:"course-exact",body:lessonPin(revision)}];
function archivedLesson(revision="source-revision-exact",save=false){
 return {...lessonPin(revision),schema:"archeaxis.course-lesson-snapshot/v1",course_id:"course-exact",status:"saved",stale:false,
   snapshot_sha256:"a".repeat(64),manifest_sha256:"b".repeat(64),knowledge_sha256:"c".repeat(64),anchor_id:"anchor-exact",
   worker_invoked:save,derived_only:true,human_review_required:true,renderer:"native-lesson",renderer_version:"1.0.0",
   lesson:{content:"原版课时正文：来源引文",frontmatter:{manifest_id:"course-exact",artifact_id:"lesson-exact",
     renderer:"native-lesson",renderer_version:"1.0.0",source_ids:["source-exact"],knowledge_ids:["component-exact"],
     artifact_type:"lesson",domain_pack_id:"general"}}};
}
function course(sourceRevision="source-revision-exact"){return {status:"candidate",human_review_required:true,stale:false,manifest:{schema:"archeaxis.course-manifest/v1",manifest_id:"course-exact",title:"同源课程",status:"candidate",knowledge_components:[{component_id:"component-exact",title:"要点",statement:"来源引文"}],learning_objectives:[{statement:"解释原件",knowledge_component_ids:["component-exact"]}],artifacts:[{artifact_id:"lesson-exact",artifact_type:"lesson",renderer:"native-lesson",renderer_version:"1.0.0",source_ids:["source-exact"],knowledge_ids:["component-exact"],status:"candidate",derived_only:true,human_review_required:true}]},bindings:[{knowledge_id:knowledgeId,knowledge_version:knowledgeId,component_id:"component-exact",source_id:"source-exact",source_revision:sourceRevision,stale:false}]};}
function assessment(){return {item_key:key,assessment_id:"assessment-exact",knowledge_id:knowledgeId,knowledge_version:knowledgeId,question:"解释同一来源的证据",content:"同一来源核对正文",source_id:"source-exact",anchor_id:"anchor-exact"};}
const events:unknown[]=[];
function setup(failure?:"course"|"assessment"|"state"){bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
 switch(op){
 case "course_list":return {items:[],next_cursor:null};case "teaching_list":return {items:[],next_cursor:null};
 case "search":return {items:[{knowledge_id:knowledgeId,head:"已接受的同源知识"}]};
 case "knowledge_get":return {knowledge_id:knowledgeId,status:"accepted",source_id:"source-exact",anchor_id:"anchor-exact"};
 case "course_from_knowledge":return {course:course(),human_review_required:true,suggested_learning_item:{item_key:key,course_id:"course-exact",artifact_id:"lesson-exact",knowledge_id:knowledgeId,knowledge_version:knowledgeId,source_id:"source-exact",source_revision:"source-revision-exact"}};
 case "knowledge_qualification":return {knowledge_id:knowledgeId,exists:true,status:"accepted",currentness:"current",active:true,superseded_by:null,successor_count:0,valid_to:null};
 case "course_get":return failure==="course"?{...course(),bindings:[{...course().bindings[0],knowledge_id:"other",knowledge_version:"other"}]}:course();
 case "reading_place_read":return snapshotScope;
 case "course_lesson_snapshot_save":return archivedLesson(undefined,true);
 case "course_lesson_snapshot_read":return archivedLesson();
 case "learning_reference":return {item_key:key};case "assessment_create":return assessment();case "assessment_get":return failure==="assessment"?{...assessment(),item_key:"different-item"}:{...assessment(),knowledge_state:{knowledge_id:knowledgeId,status:"accepted",active:true,currentness:"current"}};
 case "learning_items":return {items:events.length?[{item_key:key,next_review:"2026-10-12T08:00:00Z"}]:[]};
 case "learning_state":return {item_key:p.item_key,learner:{assessment:failure==="state"?{...assessment(),knowledge_version:"other"}:assessment(),references:[{knowledge_id:knowledgeId,active:true}]},machine:{status:"not_recorded"}};
 case "learning_history":return {item_key:p.item_key,events:events.map((body,index)=>storedReview(body as Record<string,unknown>,"2026-10-12T08:00:00Z",index+1).history.events[0])};
 case "learning_review":events.push(p.body);return storedReview(p.body as Record<string,unknown>,"2026-10-12T08:00:00Z",events.length).receipt;
 default:throw new Error(`unconfigured ${op}`);
 }
});}
function Journey({initial="07",holdReturn}:{initial?:string;holdReturn?:(complete:()=>void)=>void}){
 const[page,setPage]=useState(initial),[item,setItem]=useState<string>();
 return <SpaceView spaceId="learning" uiPageId={page} initialLearningItemKey={item} onInspect={()=>{}}
   onNavigate={()=>{throw new Error("legacy fallback forbidden");}} onOpenPage={(id,_focus,accepted,current)=>{
     const complete=()=>{if(current&&!current())return;setPage(id);accepted?.();};
     if(id==="07"&&page==="03"&&holdReturn){holdReturn(complete);return "pending";}
     complete();return true;
   }} onReviewItem={key=>{setItem(key);setPage("06");}}/>;
}
beforeEach(()=>{bridge.call.mockReset();events.length=0;vi.stubGlobal("crypto",webcrypto);});
it("offers independent preparation and course entry before a first practice",async()=>{
 setup();render(<Journey initial="06"/>);
 const options=within(await screen.findByRole("region",{name:"选择学习方式"}));
 expect(options.getAllByRole("button")).toHaveLength(3);
 expect(options.getByRole("button",{name:"查看课程"})).toBeEnabled();
 fireEvent.click(options.getByRole("button",{name:"写下学习目标"}));
 expect(await screen.findByRole("button",{name:"新建记录或编辑草稿"})).toBeEnabled();
 expect(bridge.call.mock.calls.some(([op])=>["course_from_knowledge","assessment_create","learning_review","teaching_create"].includes(op))).toBe(false);
});
it.each(["11","12"])("empty P%s permits independent knowledge learning without assuming a course",async page=>{
 setup();render(<Journey initial={page}/>);
 const empty=await screen.findByText(page==="11"?"还没有练习":"暂无学习项目可复盘");
 const region=within(empty.closest("section")!);
 expect(region.getByText(page==="11"?"可从学习库「知识」选择有效知识直接练习，也可按需打开课程。":"完成一次实际作答后，可在这里查看反馈与修订。")).toBeVisible();
 expect(region.getByRole("button",{name:"查看课程"})).toBeEnabled();
 const entry=region.getByRole("button",{name:"从知识中选择"});
 entry.focus();
 fireEvent.click(entry);
 await waitFor(()=>expect(screen.getByRole("tab",{name:"知识"})).toHaveAttribute("aria-selected","true"));
 const back=screen.getByRole("button",{name:page==="11"?"返回练习与复盘":"返回反馈与修订"});
 expect(back).toHaveFocus();
 if(page==="11")fireEvent.click(back);
 else fireEvent.keyDown(back,{key:"Escape"});
 expect(screen.getByRole("tab",{name:"练习与复盘"})).toHaveAttribute("aria-selected","true");
 expect(entry).toHaveFocus();
 expect(bridge.call.mock.calls.some(([op])=>["course_from_knowledge","assessment_create","learning_review","teaching_create"].includes(op))).toBe(false);
});
it("SIMULATED mounted accepted knowledge→actual course/assessment→page11 practice→page12 review keeps one immutable object",async()=>{
 setup();render(<Journey/>);
 fireEvent.click(screen.getByText("课程工具"));
 fireEvent.click(screen.getByRole("button",{name:"课程来源"}));fireEvent.click(screen.getByRole("button",{name:"搜索知识"}));fireEvent.click(await screen.findByRole("button",{name:"已接受的同源知识"}));
 fireEvent.click(await screen.findByRole("button",{name:"从当前知识生成课程与课时"}));fireEvent.click(await screen.findByRole("button",{name:"由课程课时建立学习问题"}));
 fireEvent.click(await screen.findByRole("button",{name:"继续练习"}));
 await waitFor(()=>expect(within(screen.getByLabelText("同对象练习与复习")).getByText("同源课程")).toBeInTheDocument());
 const answer=await screen.findByRole("textbox",{name:"本次答案"});fireEvent.change(answer,{target:{value:"独立作答同一来源"}});
 fireEvent.click(screen.getByText("练习方式与草稿"));
 fireEvent.click(screen.getByRole("button",{name:"反馈与修订"}));
 await waitFor(()=>expect(screen.getByRole("textbox",{name:"本次答案"})).toHaveValue("独立作答同一来源"));
 fireEvent.click(screen.getByRole("button",{name:"查看答案与核对内容"}));fireEvent.click(screen.getByLabelText("回答正确"));fireEvent.change(screen.getByLabelText("学习者自评"),{target:{value:"3"}});fireEvent.click(screen.getByRole("button",{name:"保存复习结果"}));
 await screen.findByText(/复习记录已保存/);
 expect(events).toHaveLength(1);expect(events[0]).toMatchObject({item_key:key,assessment_id:"assessment-exact",knowledge_version:knowledgeId,answer:"独立作答同一来源",correct:true,rating:3});
 expect(bridge.call.mock.calls.some(([op])=>["knowledge_review","machine_answer","teaching_create"].includes(op))).toBe(false);
 expect(bridge.call.mock.calls.filter(([op])=>op==="assessment_create")).toHaveLength(1);
 expect(bridge.call).toHaveBeenCalledWith("course_get",{course_id:"course-exact"});
});
it("removes a stale continue action when a retained overview is shown after revocation",async()=>{
  setup();
  const original=bridge.call.getMockImplementation()!;
  let revoked=false;
  bridge.call.mockImplementation(async(op,payload)=>{
    if(revoked && op==="learning_state")return {item_key:key,learner:{assessment:{restricted:true,item_key:key}},machine:{}};
    return original(op,payload);
  });
  const practice=vi.fn(),review=vi.fn();
  const view=(active:boolean)=><LearningContentVisible.Provider value={active}>
    <CanonicalLearningSpace initialItemKey={key} overview={{startLabel:"查看课程",onStart:vi.fn(),onPractice:practice,onReview:review}}/>
  </LearningContentVisible.Provider>;
  const app=render(view(true));
  expect(await screen.findByRole("button",{name:"继续练习"})).toBeVisible();
  app.rerender(view(false));revoked=true;app.rerender(view(true));
  expect(screen.queryByRole("button",{name:"继续练习"})).toBeNull();
  expect(await screen.findByRole("button",{name:"重新核对学习项目"})).toBeVisible();
  expect(screen.queryByRole("button",{name:"查看复习"})).toBeNull();
  expect(screen.queryByRole("button",{name:"返回原课程与绑定版本"})).toBeNull();
  expect(practice).not.toHaveBeenCalled();expect(review).not.toHaveBeenCalled();
  expect(events).toHaveLength(0);
});

it("rechecks a live revealed exercise on return without losing a valid draft or showing a revoked answer",async()=>{
  setup();
  render(<CanonicalTeachingSpace pageId="11" initialItemKey={key}/>);
  const answer=await screen.findByRole("textbox",{name:"本次答案"});
  fireEvent.change(answer,{target:{value:"正在作答的原文"}});
  fireEvent.click(screen.getByRole("button",{name:"查看答案与核对内容"}));
  expect(screen.getByText(assessment().content)).toBeVisible();
  const original=bridge.call.getMockImplementation()!;
  let revoked=false;
  bridge.call.mockImplementation(async(op,payload)=>{
    if(op==="assessment_get"&&revoked)return {item_key:key,restricted:true};
    return original(op,payload);
  });
  fireEvent(window,new Event("focus"));
  await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="assessment_get").length).toBeGreaterThan(1));
  await waitFor(()=>expect(screen.getByRole("textbox",{name:"本次答案"})).toHaveValue("正在作答的原文"));
  revoked=true;
  fireEvent(window,new Event("focus"));
  expect(screen.queryByRole("button",{name:"保存复习结果"})).toBeNull();
  expect(await screen.findByRole("button",{name:"重新核对学习记录"})).toBeVisible();
  expect(screen.queryByText(assessment().content)).toBeNull();
  expect(screen.queryByDisplayValue("正在作答的原文")).toBeNull();
  expect(screen.queryByRole("button",{name:"返回原课程与绑定版本"})).toBeNull();
  expect(events).toHaveLength(0);
});

it.each(["current","stale","guard pending","guard invalidated"] as const)("SIMULATED course source and guarded return stay bound to one lesson (%s)",async status=>{
 setup();
 const served=bridge.call.getMockImplementation()!;
 const md="前缀\n\n重复证据\n\n中间\n\n重复证据\n\n结束";
 const phrase="重复证据";
 const second=md.lastIndexOf(phrase),start=Buffer.byteLength(md.slice(0,second));
 const sourceRevision=createHash("sha256").update(md).digest("hex");
 const source={source_id:"source-exact",source_revision:sourceRevision,sha256:sourceRevision,original_name:"课时证据.md"};
 const position=JSON.stringify({type:"text",start,end:start+Buffer.byteLength(phrase),location_status:"located",
   checksum:createHash("sha256").update(phrase).digest("hex")});
 bridge.call.mockImplementation(async(op,p)=>{
   if(op==="course_list")return {items:[{manifest_id:"course-exact",title:"同源课程",stale:false,
     status:"candidate",human_review_required:true}],next_cursor:null};
   if(op==="course_get")return course(sourceRevision);
   if(op==="course_lesson_snapshot_read")return archivedLesson(sourceRevision);
   if(op==="source_get")return source;
   if(op==="anchor_resolve")return {source_id:source.source_id,anchor_id:"anchor-exact",status:status==="stale"?"STALE":"CURRENT",
     scope:"locator_provenance_only",source_revision:sourceRevision,current_source_revision:sourceRevision,position};
   if(op==="sources_list")return {sources:[]};
   if(op==="documents_list")return {documents:[],next_cursor:null,snapshot_count:0};
   if(op==="anchors_list")return {anchors:[]};
   if(op==="source_original")return {source_id:source.source_id,sha256:sourceRevision,name:source.original_name,
     media_type:"text/markdown",content_base64:Buffer.from(md).toString("base64")};
   return served(op,p);
 });
 const checkedRanges:Array<[number,number]>=[];
 simulateCitationLayout('pre[aria-label="并排原件正文"]',phrase,"rendered",range=>{checkedRanges.push([range.startOffset,range.endOffset]);});
 let finishReturn:(()=>void)|undefined;
 render(<Journey holdReturn={status.startsWith("guard")?complete=>{finishReturn=complete;}:undefined}/>);
 fireEvent.click(await screen.findByRole("button",{name:"同源课程"}));
 fireEvent.click(await screen.findByRole("button",{name:"定位课时原文"}));
 if(status==="stale"){
   expect(await screen.findByRole("alert")).toHaveTextContent("固定课时来源位置未能核对");
   expect(screen.getByRole("region",{name:"课程与视觉教学内容"})).toBeVisible();
   expect(bridge.call.mock.calls.some(([op])=>op==="source_original")).toBe(false);
 }else{
   expect(await screen.findByText("已定位原文。")).toBeVisible();
   const uniqueCheckedRanges=[...new Set(checkedRanges.map(range=>JSON.stringify(range)))];
   expect(uniqueCheckedRanges).toEqual([JSON.stringify([second,second+phrase.length])]);
   expect(bridge.call).toHaveBeenCalledWith("source_original",{source_id:source.source_id});
   const beforeReturn=bridge.call.mock.calls.length;
   const scroll=vi.fn(),prior=HTMLButtonElement.prototype.scrollIntoView;
   HTMLButtonElement.prototype.scrollIntoView=scroll;
   onTestFinished(()=>{HTMLButtonElement.prototype.scrollIntoView=prior;});
   fireEvent.click(screen.getByRole("button",{name:"返回同一课时"}));
   if(status.startsWith("guard")) {
     expect(screen.getByRole("region",{name:"阅读与编辑文档视图"})).toBeVisible();
     expect(screen.queryByRole("button",{name:"定位课时原文"})).toBeNull();
     expect(finishReturn).toBeDefined();
     if(status==="guard invalidated") {
       fireEvent(window,new Event("workspace-invalidated"));
       finishReturn?.();
       expect(screen.queryByRole("button",{name:"返回同一课时"})).toBeNull();
       expect(screen.queryByRole("button",{name:"定位课时原文"})).toBeNull();
       return;
     }
     fireEvent.click(screen.getByRole("button",{name:"返回同一课时"}));
     await act(async()=>finishReturn?.());
   }
   const sourceTrigger=await screen.findByRole("button",{name:"定位课时原文"});
   await waitFor(()=>expect(sourceTrigger).toHaveFocus());
   expect(scroll).toHaveBeenCalledWith(expect.objectContaining({block:"center"}));
   expect(scroll.mock.contexts).toContain(sourceTrigger);
   expect(bridge.call.mock.calls.slice(beforeReturn)).toContainEqual(snapshotCall(sourceRevision));
   expect(screen.queryByRole("button",{name:"返回同一课时"})).toBeNull();
 }
 expect(bridge.call.mock.calls.some(([op])=>["course_from_knowledge","learning_reference","assessment_create","learning_review"].includes(op))).toBe(false);
});
it.each(["exact","changed attempt","changed transform"] as const)("SIMULATED fixed extraction reader never substitutes raw or latest (%s)",async fault=>{
 setup();
 const served=bridge.call.getMockImplementation()!;
 const file="原件并没有这个句子";
 const revision=createHash("sha256").update(file).digest("hex");
 const source={source_id:"source-exact",source_revision:revision,sha256:revision,original_name:"已归档原件.md"};
 const quote="第二处😀";
 const extracted="提取结果\r\n"+quote+"\r\n内容\r\n"+quote+"\r\n结尾";
 const start=extracted.lastIndexOf(quote),jobId="fixed-extraction-job";
 const position=JSON.stringify({schema:"archeaxis.transform-text-selection/v1",job_id:jobId,transform_id:17,
   selection_start_utf16:start,selection_end_utf16:start+quote.length,quote});
 const calls:string[]=[];
 let jobReads=0;
 bridge.call.mockImplementation(async(op,p)=>{
   calls.push(op);
   if(op==="course_list")return {items:[{manifest_id:"course-exact",title:"同源课程",stale:false,
     status:"candidate",human_review_required:true}],next_cursor:null};
   if(op==="course_get")return course(revision);
   if(op==="course_lesson_snapshot_read")return archivedLesson(revision);
   if(op==="source_get")return source;
   if(op==="anchor_resolve")return {source_id:source.source_id,anchor_id:"anchor-exact",status:"CURRENT",
     scope:"locator_provenance_only",source_revision:revision,current_source_revision:revision,position};
   if(op==="jobs_get")return {job_id:jobId,input_ref:source.source_id,state:"succeeded",request_id:"submitted",
     attempt:fault==="changed attempt"?++jobReads:1};
   if(op==="source_job_transform")return {source_id:source.source_id,raw_sha256:revision,job_id:jobId,
     transform_id:fault==="changed transform"?18:17,content:extracted};
   if(op==="job_output")return {content:extracted,metadata:{kind:"text",byte_length:Buffer.byteLength(extracted),
     sha256:createHash("sha256").update(extracted).digest("hex")}};
   return served(op,p);
 });
 render(<Journey/>);
 fireEvent.click(await screen.findByRole("button",{name:"同源课程"}));
 fireEvent.click(await screen.findByRole("button",{name:"定位课时原文"}));
 const frame=await screen.findByRole("region",{name:"固定提取正文"});
 const reader=within(frame);
 expect(reader.getByText("引文来自已保存的提取正文。标记位置仅对应这一版正文。")).toBeVisible();
 if(fault==="exact") {
   const marker=await reader.findByLabelText("固定引文");
   expect(marker).toHaveTextContent(quote);
   expect(marker.previousSibling?.textContent).toBe(extracted.slice(0,start));
   expect(marker.nextSibling?.textContent).toBe(extracted.slice(start+quote.length));
   const before=calls.length;
   const rail=reader.getByRole("navigation",{name:"资料导航"});
   expect(rail.parentElement).toBe(frame);
   const branch=within(rail).getByRole("button",{name:"阅读与校对"});
   fireEvent.click(branch);
   expect(within(rail).getByRole("button",{name:"阅读与编辑"})).toHaveAttribute("aria-current","page");
   fireEvent.click(within(rail).getByRole("button",{name:"返回上一级，阅读与校对"}));
   expect(branch).toHaveFocus();
   expect(reader.getByLabelText("固定引文")).toBe(marker);
   fireEvent.click(reader.getByRole("button",{name:"回到引文"}));
   expect(calls).toHaveLength(before);
   expect(reader.getByText("版本详情").parentElement).not.toHaveAttribute("open");
 } else {
   expect(await reader.findByRole("alert")).toHaveTextContent("不会改读原文件或最新产物");
   expect(reader.queryByLabelText("固定引文")).toBeNull();
   expect(reader.queryByRole("button",{name:"回到引文"})).toBeNull();
   fireEvent.click(reader.getByRole("button",{name:"重试此版本"}));
   await reader.findByRole("alert");
   expect(calls.filter(op=>op==="source_job_transform")).toHaveLength(2);
   expect(reader.queryByLabelText("固定引文")).toBeNull();
 }
 expect(calls).not.toContain("source_original");
 expect(calls).not.toContain("source_jobs");
 expect(calls).not.toContain("job_enqueue");
 expect(calls).not.toContain("learning_review");
 expect(bridge.call).toHaveBeenCalledWith("source_job_transform",{source_id:source.source_id,job_id:jobId});
 expect(screen.queryByRole("button",{name:"保存阅读位置"})).toBeNull();
 fireEvent.click(reader.getByRole("button",{name:"返回同一课时"}));
 const sourceTrigger=await screen.findByRole("button",{name:"定位课时原文"});
 await waitFor(()=>expect(sourceTrigger).toHaveFocus());
});
it("keeps the selected learning path compact while opening the same bound task through focusable controls",async()=>{
 setup();events.push({prior:true});
 render(<Journey initial="06"/>);
 const overview=await screen.findByRole("region",{name:"学习路径总览"});
 const selected=await findLearningItemButton(key);
 selected.focus();
 fireEvent.click(selected);
 const practice=await within(overview).findByRole("button",{name:"继续练习"});
 expect(practice).toHaveFocus();
 expect(overview.querySelectorAll(".learning-path-primary")).toHaveLength(1);
 expect(within(overview).getByRole("region",{name:"今日与其它学习项目"})).toBeVisible();
 expect(within(overview).getByRole("list",{name:"学习流程"})).not.toBeVisible();
 expect(within(overview).queryByRole("textbox",{name:"本次答案"})).toBeNull();
 expect(within(overview).getByRole("textbox",{name:"学习项目键"})).not.toBeVisible();
 const tools=within(overview).getByText("学习工具");
 expect(tools.closest("details")).not.toHaveAttribute("open");
 expect(within(overview).queryByText("技术信息与诊断")).toBeNull();
 fireEvent.click(tools);
 expect(within(overview).getByText("以下方式均可按需使用，无需按顺序完成课程或练习。")).toBeVisible();
 expect(within(overview).getByRole("list",{name:"学习流程"})).toBeVisible();
 expect(within(overview).getByRole("textbox",{name:"学习项目键"})).toBeVisible();
 expect(within(overview).getByRole("button",{name:"查看复习"})).toBeVisible();
 fireEvent.click(practice);
 expect(await screen.findByRole("textbox",{name:"本次答案"})).toBeVisible();
 expect(screen.getByRole("button",{name:"返回原课程与绑定版本"})).toBeEnabled();
 expect(bridge.call.mock.calls.some(([op])=>["learning_review","assessment_create","course_from_knowledge"].includes(op))).toBe(false);
});
it("keeps P06 business tools separate from queue failure diagnostics and permits read-only retry",async()=>{
 setup();
 const served=bridge.call.getMockImplementation()!;
 let retries=0;
 bridge.call.mockImplementation(async(op,payload)=>{
   if(op==="learning_items"&&++retries===1)throw new Error("synthetic queue unavailable");
   return served(op,payload);
 });
 const start=vi.fn(),practice=vi.fn(),review=vi.fn();
 render(<CanonicalLearningSpace overview={{startLabel:"选择资料",onStart:start,onPractice:practice,onReview:review}}/>);
 const overview=within(await screen.findByRole("region",{name:"学习路径总览"}));
 expect(await overview.findByText("学习列表未能读取")).toBeVisible();
 expect(overview.getByText("原记录和未提交的内容已保留。")).toBeVisible();
 const business=overview.getByText("学习工具").closest("details")!;
 const technical=overview.getByText("技术信息与诊断").closest("details")!;
 expect(business).not.toHaveAttribute("open");
 expect(technical).not.toHaveAttribute("open");
 fireEvent.click(within(business).getByText("学习工具"));
 expect(within(business).getByRole("textbox",{name:"学习项目键"})).toBeVisible();
 expect(technical).not.toHaveAttribute("open");
 expect(business.querySelector("[data-diagnostic-label=\"学习队列读取失败\"]")).toBeNull();
 fireEvent.click(within(technical).getByText("技术信息与诊断"));
 expect(technical.querySelector("[data-diagnostic-label=\"学习队列读取失败\"]")).toBeVisible();
 expect(within(technical).queryByRole("button",{name:"读取项目"})).toBeNull();
 fireEvent.click(overview.getByRole("button",{name:"重新核对"}));
 await waitFor(()=>expect(overview.queryByText("技术信息与诊断")).toBeNull());
 expect(retries).toBe(2);
 expect(start).not.toHaveBeenCalled();
 expect(practice).not.toHaveBeenCalled();
 expect(review).not.toHaveBeenCalled();
 expect(bridge.call.mock.calls.some(([op])=>["learning_review","assessment_create","course_from_knowledge","teaching_create"].includes(op))).toBe(false);
});
it("moves focus back to the already open exercise without replacing either draft or requesting another item",async()=>{
 setup();render(<CanonicalTeachingSpace pageId="11" initialItemKey={key}/>);
 const answer=await screen.findByRole("textbox",{name:"本次答案"});
 fireEvent.change(answer,{target:{value:"保留独立答案"}});
 const section=screen.getByLabelText("同对象练习与复习");
 const heading=within(section).getByRole("heading",{name:"同源课程"});
 expect(screen.queryByRole("textbox",{name:"内容"})).toBeNull();
 fireEvent.click(screen.getByText("练习方式与草稿"));
 fireEvent.click(screen.getByRole("button",{name:"记录我的讲解"}));
 expect(answer).not.toBeVisible();
 const teaching=screen.getByRole("textbox",{name:"内容"});
 fireEvent.change(teaching,{target:{value:"保留讲解原稿"}});
 const locate=screen.getByRole("button",{name:"定位当前练习"});
 expect(screen.queryByRole("button",{name:"打开练习队列"})).toBeNull();
 const before=bridge.call.mock.calls.length;
 locate.focus();fireEvent.click(locate);
 expect(heading).toHaveFocus();
 expect(screen.getByRole("textbox",{name:"本次答案"})).toBe(answer);
 expect(answer).toHaveValue("保留独立答案");
 expect(teaching).toHaveValue("保留讲解原稿");
 expect(bridge.call.mock.calls.slice(before)).toEqual([]);
});
it.each(["course","assessment"] as const)("SIMULATED page11 refuses %s identity substitution without creating another object",async failure=>{
 setup(failure);render(<CanonicalTeachingSpace pageId="11" initialItemKey={key}/>);await screen.findByRole("alert");expect(screen.queryByRole("textbox",{name:"本次答案"})).toBeNull();expect(bridge.call.mock.calls.some(([op])=>["assessment_create","learning_review","course_from_knowledge"].includes(op))).toBe(false);
 expect(screen.getByRole("button",{name:"重新核对学习记录"})).toBeEnabled();
 const more=screen.getByText("更多练习方式").closest("details")!;
 const technical=screen.getByText("技术信息与诊断").closest("details")!;
 expect(more).not.toHaveAttribute("open");expect(technical).not.toHaveAttribute("open");
 fireEvent.click(within(more).getByText("更多练习方式"));
 expect(within(more).getByRole("button",{name:"记录我的讲解"})).toBeVisible();
 expect(more.querySelector(".raw-receipt")).toBeNull();
 expect(technical).not.toHaveAttribute("open");
 fireEvent.click(within(more).getByRole("button",{name:"记录我的讲解"}));
 expect(screen.getByRole("button",{name:"定位当前练习"})).toBeDisabled();
});
it("SIMULATED page12 rejects learning_state bound to a different immutable knowledge version",async()=>{
 setup("state");render(<CanonicalTeachingSpace pageId="12" initialItemKey={key}/>);await screen.findByText("学习记录读取失败，暂时不能提交结果。");expect(screen.queryByRole("button",{name:"保存复习结果"})).toBeNull();expect(events).toHaveLength(0);
});
it("SIMULATED explicitly selected persisted review item can continue into page11 without recreating its assessment",async()=>{
 setup();events.push({prior:true});render(<Journey initial="06"/>);
 fireEvent.click(await findLearningItemButton(key));
 await waitFor(()=>expect(screen.getByRole("button",{name:"继续练习"})).toBeEnabled());
 fireEvent.click(screen.getByRole("button",{name:"继续练习"}));
 await screen.findByRole("textbox",{name:"本次答案"});
 expect(bridge.call.mock.calls.some(([op])=>["assessment_create","learning_reference","course_from_knowledge"].includes(op))).toBe(false);
});


it.each(["11","12"])("SIMULATED page%s reads the exact original course without leaving or losing teaching/answer drafts",async page=>{
 setup();render(<CanonicalTeachingSpace pageId={page} initialItemKey={key}/>);
 fireEvent.change(screen.getByLabelText("内容"),{target:{value:"  保留教学正文\n第二行  "}});
 fireEvent.change(await screen.findByLabelText("本次答案"),{target:{value:"  保留独立答案  "}});
 const before=bridge.call.mock.calls.length;
 fireEvent.click(screen.getByRole("button",{name:"返回原课程与绑定版本"}));
 const article=await screen.findByLabelText("课程候选课时");
 expect(article).toHaveTextContent("原版课时正文：来源引文");expect(article).toHaveTextContent("source-revision-exact");expect(article).toHaveTextContent(knowledgeId);
 const original=screen.getByLabelText("原课程与绑定版本");
 expect(original).toHaveTextContent("原课 · 固定版本");
 expect(original).toHaveTextContent("固定版本 · 课程待复核");
 const versions=within(original).getByText("查看绑定版本");
 expect(versions.closest("details")).not.toHaveAttribute("open");
 fireEvent.click(versions);
 expect(versions.closest("details")).toHaveAttribute("open");
 expect(versions.closest("details")).toHaveTextContent(`绑定知识版本：${knowledgeId} · 来源修订：source-revision-exact`);
 expect(bridge.call.mock.calls.slice(before)).toEqual([["course_get",{course_id:"course-exact"}],["reading_place_read",{}],snapshotCall(),["knowledge_qualification",{id:knowledgeId}]]);
 expect(screen.queryByRole("button",{name:"由课程课时建立学习问题"})).not.toBeInTheDocument();
 expect(screen.queryByRole("button",{name:"从当前知识生成课程与课时"})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"关闭课程并继续编辑"}));
 expect(screen.queryByLabelText("原课程与绑定版本")).not.toBeInTheDocument();
 expect(screen.getByLabelText("内容")).toHaveValue("  保留教学正文\n第二行  ");expect(screen.getByLabelText("本次答案")).toHaveValue("  保留独立答案  ");
 expect(events).toHaveLength(0);
});
it.each(["11","12"])("SIMULATED page%s rejects same course/artifact rebound to another knowledge revision and preserves drafts",async page=>{
 setup();const original=bridge.call.getMockImplementation()!;let returning=false;
 bridge.call.mockImplementation((op:string,p:Record<string,unknown>)=>{if(returning&&op==="course_get"){const value=course();value.bindings[0].knowledge_id="changed-knowledge";value.bindings[0].knowledge_version="changed-knowledge";return Promise.resolve(value);}return original(op,p);});
 render(<CanonicalTeachingSpace pageId={page} initialItemKey={key}/>);
 fireEvent.change(screen.getByLabelText("内容"),{target:{value:"保留教学正文"}});fireEvent.change(await screen.findByLabelText("本次答案"),{target:{value:"保留答案"}});
 returning=true;const before=bridge.call.mock.calls.length;
 fireEvent.click(screen.getByRole("button",{name:"返回原课程与绑定版本"}));await screen.findByText(/课程未能读取/);
 expect(screen.queryByLabelText("课程候选课时")).not.toBeInTheDocument();expect(bridge.call.mock.calls.slice(before)).toEqual([["course_get",{course_id:"course-exact"}]]);
 fireEvent.click(screen.getByRole("button",{name:"关闭课程并继续编辑"}));
 expect(screen.getByLabelText("内容")).toHaveValue("保留教学正文");expect(screen.getByLabelText("本次答案")).toHaveValue("保留答案");expect(events).toHaveLength(0);
});
it.each(["missing","stale","artifact","source"])("SIMULATED course return refuses %s readback without writes or draft loss",async failure=>{
 setup();const original=bridge.call.getMockImplementation()!;let returning=false;
 bridge.call.mockImplementation((op:string,p:Record<string,unknown>)=>{
  if(returning&&op==="course_get"){
   if(failure==="missing")return Promise.reject(new Error("course unavailable"));
   const value=course();
   if(failure==="stale"){value.stale=true;value.bindings[0].stale=true;}
   if(failure==="artifact")value.manifest.artifacts[0].artifact_id="changed-lesson";
   if(failure==="source")value.bindings[0].source_revision="changed-source-revision";
   return Promise.resolve(value);
  }
  return original(op,p);
 });
 render(<CanonicalTeachingSpace pageId="12" initialItemKey={key}/>);
 fireEvent.change(screen.getByLabelText("内容"),{target:{value:"不覆盖反馈草稿"}});fireEvent.change(await screen.findByLabelText("本次答案"),{target:{value:"不覆盖答案"}});
 returning=true;const before=bridge.call.mock.calls.length;fireEvent.click(screen.getByRole("button",{name:"返回原课程与绑定版本"}));await screen.findByText(/课程未能读取/);
 expect(screen.queryByLabelText("课程候选课时")).not.toBeInTheDocument();
 // A stale manifest paired with a current receipt cannot be trusted.
 expect(bridge.call.mock.calls.slice(before)).toEqual(failure==="stale"
   ? [["course_get",{course_id:"course-exact"}],["reading_place_read",{}],snapshotCall()]
   : [["course_get",{course_id:"course-exact"}]]);
 expect(screen.getByLabelText("内容")).toHaveValue("不覆盖反馈草稿");expect(screen.getByLabelText("本次答案")).toHaveValue("不覆盖答案");
 expect(bridge.call.mock.calls.some(([op])=>["course_from_knowledge","assessment_create","learning_reference","learning_review","teaching_create"].includes(op))).toBe(false);
});


it("SIMULATED non-course journey never uses the fixed answer as a title and makes no extra Core read",async()=>{
 setup();const original=bridge.call.getMockImplementation()!;const item_key="legacy-assessment-card";
 bridge.call.mockImplementation((operation:string,payload:Record<string,unknown>)=>operation==="assessment_get"
  ?Promise.resolve({...assessment(),item_key,content:"\n 固定\t题面标题\n第二行保持在快照中"})
  :original(operation,payload));
 const target=await resolveLearningJourney(item_key);
 expect(target).toMatchObject({item_key,display_title:"独立练习",knowledge_id:knowledgeId,assessment_id:"assessment-exact"});
 expect(target.display_title).not.toContain("固定");
 expect(bridge.call.mock.calls.map(([operation])=>operation)).toEqual(["assessment_get","knowledge_get"]);
 expect(events).toHaveLength(0);
});

it.each(["11","12"])("SIMULATED fixed standalone answer stays concealed in page%s until the explicit reveal",async page=>{
 setup();const original=bridge.call.getMockImplementation()!;
 const item_key="standalone-assessment-card", answer="核对正文：蒸发吸热、冷凝放热。",question="解释能量交换的方向";
 const fixed={...assessment(),item_key,question,content:answer};
 bridge.call.mockImplementation((operation:string,payload:Record<string,unknown>={})=>{
  if(operation==="assessment_get")return Promise.resolve(fixed);
  if(operation==="learning_state")return Promise.resolve({item_key,learner:{assessment:fixed,references:[{knowledge_id:knowledgeId,active:true}]},machine:{status:"not_recorded"}});
  if(operation==="learning_history")return Promise.resolve({item_key,events:[]});
  return original(operation,payload);
 });
 render(<CanonicalTeachingSpace pageId={page} initialItemKey={item_key}/>);
 const draft=await screen.findByRole("textbox",{name:"本次答案"});
 const editor=screen.getByLabelText("同对象练习与复习");
 expect(within(editor).getByRole("heading",{name:"独立练习"})).toBeVisible();
 expect(within(editor).getByText(question,{exact:true})).toBeVisible();
 expect(within(editor).queryByText(answer,{exact:true})).toBeNull();
 fireEvent.change(draft,{target:{value:"我的独立作答"}});
 expect(within(editor).queryByText(answer,{exact:true})).toBeNull();
 fireEvent.click(within(editor).getByRole("button",{name:"查看答案与核对内容"}));
 expect(within(editor).getByText(answer,{exact:true})).toBeVisible();
 expect(events).toHaveLength(0);
 expect(bridge.call.mock.calls.some(([op])=>["assessment_create","learning_reference","learning_review","knowledge_review","machine_answer","course_from_knowledge"].includes(op))).toBe(false);
});

it.each(["11","12"])("SYNTHETIC page%s presents the verified course title and publishes all binding identities only on request",async page=>{
 setup();render(<><ObserveDiagnostics/><CanonicalTeachingSpace pageId={page} initialItemKey={key}/></>);
 await screen.findByLabelText("本次答案");const section=screen.getByLabelText("同对象练习与复习");
 expect(within(section).getByRole("heading",{name:"同源课程"})).toBeInTheDocument();
 expect(section.textContent).not.toContain("知识 knowledge-exact · 问题 assessment-exact");
 fireEvent.click(within(section).getByText("技术信息与诊断"));
 const identity=within(section).getByRole("button",{name:"查看诊断：同对象学习身份"});
 fireEvent.click(identity);
 expect(getDiagnosticEntries().at(0)?.payload).toMatchObject({item_key:key,knowledge_id:knowledgeId,knowledge_version:knowledgeId,assessment_id:"assessment-exact",source_id:"source-exact",anchor_id:"anchor-exact",course:{id:"course-exact",artifactId:"lesson-exact"}});
 expect(within(section).getByLabelText("学习项目键").closest("details")).not.toHaveAttribute("open");
 expect(events).toHaveLength(0);
});
it("SYNTHETIC unresolved learning object explicitly withholds its title and still exposes identity failure",async()=>{
 setup("course");render(<><ObserveDiagnostics/><CanonicalTeachingSpace pageId="12" initialItemKey={key}/></>);
 const section=screen.getByLabelText("同对象练习与复习");
 expect(within(section).getByRole("heading",{name:"学习项目（标题尚未核对）"})).toBeInTheDocument();
 await within(section).findByRole("alert");
 expect(within(section).queryByLabelText("本次答案")).not.toBeInTheDocument();
 expect(events).toHaveLength(0);
});

function superseded(fault=""){
 setup();
 const original=bridge.call.getMockImplementation()!;
 const proof={item_key:key,knowledge_version:knowledgeId,assessment_id:"assessment-exact",answer:"旧答卷 12 kPa",correct:false,rating:1};
 const event=(data:Record<string,unknown>,id:number)=>storedReview(data,null,id).history.events[0];
 bridge.call.mockImplementation(async(op,payload)=>{
   if(op==="course_get"){
     const saved=course();
     return {...saved,stale:true,bindings:[{...saved.bindings[0],stale:true}]};
   }
   if(op==="assessment_get")return {...assessment(),knowledge_state:{status:"accepted",active:false,
     currentness:fault==="expired"?"expired":"superseded",knowledge_id:knowledgeId}};
   if(op==="learning_history")return {item_key:fault==="item"?"other":key,count:4,events:[
     event(proof,1),event({...proof,assessment_id:"other",answer:"别的题目"},2),
     event({...proof,knowledge_version:"other",answer:"别的知识"},3),
     event({...proof,question_version:"other",answer:"另版作答"},4)]};
   if(op==="course_lesson_snapshot_read"){
     if(fault==="denied")throw new Error("not permitted");
     return {...archivedLesson(),stale:true,anchor_id:fault==="anchor"?"elsewhere":"anchor-exact",
       restore_epoch:fault==="epoch"?"changed":"initial",source_revision:fault==="revision"?"different":"source-revision-exact"};
   }
   return original(op,payload);
 });
}
it.each(["11","12"])("SIMULATED superseded course on page %s shows only its prior answer without live practice",async pageId=>{
 superseded();
 await expect(resolveLearningJourney(key)).rejects.toThrow("stale");
 render(<CanonicalTeachingSpace pageId={pageId} initialItemKey={key}/>);
 const archived=within(await screen.findByRole("region",{name:"历史答卷"}));
 expect(archived.getByText("旧答卷 12 kPa")).toBeVisible();
 expect(archived.getByText(assessment().question)).toBeVisible();
 expect(archived.getByText(assessment().content)).toBeVisible();
 expect(archived.getByText("自评答错")).toBeVisible();
 expect(screen.queryByText(/别的题目|别的知识|另版作答/)).toBeNull();
 expect(screen.queryByRole("button",{name:"保存复习结果"})).toBeNull();
 expect(bridge.call.mock.calls).toContainEqual(snapshotCall());
 fireEvent.click(screen.getByRole("button",{name:"返回原课程与绑定版本"}));
 expect(await screen.findByText("原版课时正文：来源引文")).toBeVisible();
 fireEvent(window,new Event("workspace-invalidated"));
 expect(screen.queryByText("旧答卷 12 kPa")).toBeNull();
 expect(screen.queryByText("原版课时正文：来源引文")).toBeNull();
 expect(bridge.call.mock.calls.some(([op])=>["course_render","course_from_knowledge","course_lesson_snapshot_save","learning_review","assessment_create","learning_reference"].includes(op))).toBe(false);
});
it.each(["anchor","epoch","revision","item","denied","expired"])("SIMULATED historical assessment rejects %s before disclosing the prior answer",async fault=>{
 superseded(fault);
 render(<CanonicalTeachingSpace pageId="12" initialItemKey={key}/>);
 expect(await screen.findByText(/暂时无法打开这份学习记录/)).toBeVisible();
 expect(screen.queryByText("旧答卷 12 kPa")).toBeNull();
 expect(screen.queryByRole("region",{name:"历史答卷"})).toBeNull();
 expect(screen.queryByRole("button",{name:"保存复习结果"})).toBeNull();
});

it.each([
 ["11","重新读取保存的课程"],["12","重新读取保存的课程"],
 ["11","重新核对当前性"],["12","重新核对当前性"]
])("conceals the archived answer when page %s rechecks access via %s",async (pageId,action)=>{
 superseded();
 render(<CanonicalTeachingSpace pageId={pageId} initialItemKey={key}/>);
 fireEvent.click(await screen.findByRole("button",{name:"返回原课程与绑定版本"}));
 expect(await screen.findByText("原版课时正文：来源引文")).toBeVisible();
 const good=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation(async(op,payload)=>{
   if(op==="course_lesson_snapshot_read")throw new Error("course snapshot not permitted");
   return good(op,payload);
 });
 fireEvent.click(screen.getByText("查看绑定版本"));
 fireEvent.click(screen.getByRole("button",{name:action}));
 expect(screen.queryByText("旧答卷 12 kPa")).toBeNull();
 await waitFor(()=>expect(screen.queryByRole("region",{name:"历史答卷"})).toBeNull());
 expect(screen.queryByText(assessment().content)).toBeNull();
 expect(screen.queryByText("旧答卷 12 kPa")).toBeNull();
 expect(screen.queryByText("原版课时正文：来源引文")).toBeNull();
 expect(screen.queryByRole("button",{name:"返回原课程与绑定版本"})).toBeNull();
 expect(await screen.findByText(/暂时无法打开这份学习记录/)).toBeVisible();
 bridge.call.mockImplementation(good);
 fireEvent.click(screen.getByRole("button",{name:"重新核对学习记录"}));
 expect(await screen.findByText("旧答卷 12 kPa")).toBeVisible();
 expect(screen.queryByText("原版课时正文：来源引文")).toBeNull();
 expect(bridge.call.mock.calls.some(([op])=>["course_render","course_from_knowledge","course_lesson_snapshot_save","learning_review","assessment_create","learning_reference"].includes(op))).toBe(false);
});
it("masks archived content on focus recheck and ignores an earlier success after invalidation",async()=>{
 superseded();
 render(<CanonicalTeachingSpace pageId="12" initialItemKey={key}/>);
 expect(await screen.findByText("旧答卷 12 kPa")).toBeVisible();
 const good=bridge.call.getMockImplementation()!;
 let finish: (()=>void)|undefined;
 bridge.call.mockImplementation(async(op,payload)=>{
   if(op==="course_lesson_snapshot_read")await new Promise<void>(resolve=>{finish=resolve;});
   return good(op,payload);
 });
 fireEvent(window,new Event("focus"));
 expect(screen.queryByText("旧答卷 12 kPa")).toBeNull();
 await waitFor(()=>expect(finish).toBeDefined());
 fireEvent(window,new Event("workspace-invalidated"));
 await act(async()=>finish?.());
 expect(screen.queryByText("旧答卷 12 kPa")).toBeNull();
 expect(screen.queryByText(assessment().content)).toBeNull();
 expect(screen.queryByRole("button",{name:"保存复习结果"})).toBeNull();
});

it.each(["accepted","deprecated","rejected","unavailable","restricted"])("offers only appropriate actions for inactive %s learning evidence",async status=>{
 setup();events.push({prior:true});
 const good=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation(async(op,payload)=>{
   const result=await good(op,payload);
   if(op==="learning_state"){
     result.learner.assessment.knowledge_state={knowledge_id:knowledgeId,status:status==="restricted"?"accepted":status,active:false,currentness:"superseded"};
     if(status==="restricted")result.learner.assessment.restricted=true;
   }
   return result;
 });
 render(<Journey initial="06"/>);
 const overview=await screen.findByRole("region",{name:"学习路径总览"});
 fireEvent.click(await findLearningItemButton(key));
 if(status==="accepted"){
   expect(await within(overview).findByRole("button",{name:"查看复习"})).toBeVisible();
   expect(within(overview).getByText(/知识已有修订/)).toBeVisible();
 }else{
   expect(await within(overview).findByRole("button",{name:"重新核对学习项目"})).toBeVisible();
   expect(within(overview).queryByRole("button",{name:"查看复习"})).toBeNull();
   expect(within(overview).queryByRole("button",{name:"返回原课程与绑定版本"})).toBeNull();
 }
 expect(within(overview).queryByRole("button",{name:"继续练习"})).toBeNull();
 expect(overview.querySelectorAll(".learning-path-primary")).toHaveLength(1);
});

it("keeps keyboard focus during a restricted recheck and prevents duplicate reads",async()=>{
 setup();events.push({prior:true});
 const good=bridge.call.getMockImplementation()!;
 let reads=0;
 let finish: (()=>void)|undefined;
 bridge.call.mockImplementation(async(op,payload)=>{
   const result=await good(op,payload);
   if(op==="learning_state"){
     reads++;
     if(reads===2)await new Promise<void>(resolve=>{finish=resolve;});
     result.learner.assessment.restricted=true;
   }
   return result;
 });
 render(<Journey initial="06"/>);
 const overview=within(await screen.findByRole("region",{name:"学习路径总览"}));
 fireEvent.click(await findLearningItemButton(key));
 const retry=await overview.findByRole("button",{name:"重新核对学习项目"});
 retry.focus();
 fireEvent.click(retry);
 await waitFor(()=>expect(finish).toBeDefined());
 expect(retry).toHaveFocus();
 expect(retry).toHaveAttribute("aria-disabled","true");
 fireEvent.click(retry);
 await act(async()=>finish?.());
 expect(await overview.findByRole("button",{name:"重新核对学习项目"})).toHaveFocus();
 expect(reads).toBe(2);
 expect(overview.queryByRole("button",{name:"查看复习"})).toBeNull();
});

it("shows one recheck for the only restricted item and never counts it as due",async()=>{
  setup();events.push({prior:true});
  const current=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async(op,payload)=>{
    if(op==="assessment_get")return {item_key:key,restricted:true};
    if(op==="learning_state")return {item_key:key,learner:{assessment:{item_key:key,restricted:true}},machine:{}};
    return current(op,payload);
  });
  render(<Journey initial="06"/>);
  const action=await screen.findByRole("button",{name:"重新核对学习项目"});
  expect(action).toHaveTextContent("重新核对");
  expect(document.querySelector("[data-learning-item-key]")).toBeNull();
  expect(screen.queryByRole("list",{name:"今日复习"})).toBeNull();
  fireEvent.click(action);
  await waitFor(()=>expect(action).toHaveAttribute("aria-busy","false"));
  expect(document.querySelector("[data-learning-item-key]")).toBeNull();
  expect(bridge.call.mock.calls.some(([op])=>op==="learning_review")).toBe(false);
});

it.each([false,true])("restores a replaced review action without stealing focus after a lost reply (moved=%s)",async moved=>{
  setup();
  const original=bridge.call.getMockImplementation()!;
  let lose!:()=>void;
  bridge.call.mockImplementation((op,payload)=>op==="learning_review"
    ? new Promise((_,reject)=>{lose=()=>reject(new Error("reply lost"));}) : original(op,payload));
  render(<><button>其他操作</button><CanonicalTeachingSpace pageId="11" initialItemKey={key}/></>);
  const field=await screen.findByRole("textbox",{name:"本次答案"});
  fireEvent.change(field,{target:{value:"尚未确认的回答"}});
  fireEvent.click(screen.getByRole("button",{name:"查看答案与核对内容"}));
  fireEvent.click(screen.getByLabelText("回答不正确"));
  const save=screen.getByRole("button",{name:"保存复习结果"});
  const other=screen.getByRole("button",{name:"其他操作"});
  save.focus();fireEvent.click(save);
  // jsdom does not blur a newly disabled button as the browser does.
  if(moved)other.focus();else save.blur();
  await act(async()=>lose());
  const retry=await screen.findByRole("button",{name:"重新核对"});
  expect(moved?other:retry).toHaveFocus();
  expect(bridge.call.mock.calls.filter(([op])=>op==="learning_review")).toHaveLength(1);
  expect(screen.queryByText(/复习记录已保存/)).toBeNull();
});

it("keeps grading, history, diagnostics and teaching out of the initial answer surface",async()=>{
  setup();render(<CanonicalTeachingSpace pageId="11" initialItemKey={key}/>);
  const answer=await screen.findByRole("textbox",{name:"本次答案"});
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByText("历史与回执")).toBeNull();
  expect(screen.getByText("练习方式与草稿").closest("details")).not.toHaveAttribute("open");
  expect(screen.getByText("技术信息与诊断").closest("details")).not.toHaveAttribute("open");
  expect(screen.queryByRole("button",{name:"记录我的讲解"})).toBeNull();
  expect(screen.queryByRole("button",{name:"查看诊断：同对象学习身份"})).toBeNull();
  const reveal=screen.getByRole("button",{name:"查看答案与核对内容"});
  expect(reveal).toBeDisabled();
  fireEvent.change(answer,{target:{value:"先写自己的判断"}});
  fireEvent.click(reveal);
  expect(screen.getByRole("heading",{name:"答案与核对内容"})).toHaveFocus();
  expect(screen.getByText("历史与回执").closest("details")).not.toHaveAttribute("open");
  expect(screen.getByRole("button",{name:"保存复习结果"})).toBeDisabled();
  fireEvent.click(screen.getByLabelText("回答不正确"));
  expect(screen.getByLabelText("学习者自评")).toHaveValue("1");
  expect(screen.getByRole("button",{name:"保存复习结果"})).toBeEnabled();
  expect(events).toHaveLength(0);
});


it.each(["11","12"])("SYNTHETIC P%s keeps ordinary practice actions separate from technical diagnosis and preserves initial answer focus",async page=>{
   setup();render(<CanonicalTeachingSpace pageId={page} initialItemKey={key}/>);
   const answer=await screen.findByLabelText("本次答案");
   const mode=screen.getByText("练习方式与草稿").closest("details")!;
   const technical=screen.getByText("技术信息与诊断").closest("details")!;
   const manual=page==="11"?"记录我的讲解":"编写反馈或修订";
   expect(mode).not.toHaveAttribute("open");expect(technical).not.toHaveAttribute("open");
   expect(mode.querySelector(".raw-receipt")).toBeNull();
   expect(technical.querySelector(".learning-note-action")).toBeNull();
   expect(screen.queryByRole("button",{name:manual})).toBeNull();
   expect(screen.queryByRole("radio")).toBeNull();
   const modeSummary=within(mode).getByText("练习方式与草稿");
   fireEvent.click(modeSummary);
   expect(mode).toHaveAttribute("open");
   expect(within(mode).getByRole("button",{name:manual})).toBeVisible();
   fireEvent.click(modeSummary);
   expect(mode).not.toHaveAttribute("open");
   expect(screen.queryByRole("button",{name:manual})).toBeNull();
   expect(screen.getByLabelText("本次答案")).toBe(answer);
   fireEvent.change(answer,{target:{value:"本次本人作答"}});
   fireEvent.click(screen.getByRole("button",{name:"查看答案与核对内容"}));
   expect(screen.getByRole("heading",{name:"答案与核对内容"})).toHaveFocus();
   expect(mode).toHaveAttribute("open");
   expect(within(mode).getByRole("button",{name:manual})).toBeVisible();
   expect(within(mode).getByRole("button",{name:"进入聚焦模式"})).toBeVisible();
   expect(technical).not.toHaveAttribute("open");
   expect(screen.queryByRole("button",{name:"查看诊断：同对象学习身份"})).toBeNull();
   fireEvent.click(within(technical).getByText("技术信息与诊断"));
   expect(within(technical).getByRole("button",{name:"查看诊断：同对象学习身份"})).toBeVisible();
   fireEvent.click(within(technical).getByText("技术信息与诊断"));
   expect(technical).not.toHaveAttribute("open");
   expect(screen.queryByRole("button",{name:"查看诊断：同对象学习身份"})).toBeNull();
   fireEvent.click(modeSummary);
   expect(mode).not.toHaveAttribute("open");
   expect(screen.queryByRole("button",{name:manual})).toBeNull();
   fireEvent.click(modeSummary);
   expect(within(mode).getByRole("button",{name:manual})).toBeVisible();
   expect(screen.getByLabelText("本次答案")).toBe(answer);
   expect(answer).toHaveValue("本次本人作答");
   expect(events).toHaveLength(0);
   expect(bridge.call.mock.calls.some(([op])=>["learning_review","teaching_create","machine_answer","assessment_create"].includes(op))).toBe(false);
});

it("returning to a now historical version from P11 honors the same-item P12 destination",async()=>{
  setup();let historical=false;
  const original=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async(op,payload)=>{
    if(op==="learning_items")return {items:[{item_key:key,display_title:"固定练习",next_review:null}]};
    if(op==="assessment_get"&&historical)return {...assessment(),knowledge_state:{knowledge_id:knowledgeId,status:"accepted",active:false,currentness:"superseded"}};
    return original(op,payload);
  });
  const route=vi.fn();
  render(<CanonicalTeachingSpace pageId="11" initialItemKey={key} onPracticeItem={route}/>);
  expect(await screen.findByRole("textbox",{name:"本次答案"})).toBeVisible();
  historical=true;
  fireEvent.click(screen.getByRole("button",{name:"返回练习列表"}));
  const button=await screen.findByRole("button",{name:/固定练习 历史答卷 · 只读/});
  fireEvent.click(button);
  expect(route).toHaveBeenCalledTimes(1);expect(route).toHaveBeenCalledWith(key,"12");
  expect(events).toHaveLength(0);
});

import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readCourseReview } from "../presentation/openMaicCourseReview";
import { courseActivity, freezeCourseAnswer, newCourseAttempt } from "../presentation/importedCourseAttempts";
import { readInitialCourseActivity } from "../api/core";
import type { CourseImportDraft, ImportedQuestion } from "../presentation/importedCourse";
import type { DocumentDto } from "../api/generated/core-contract";
import { OpenMaicCourseReview } from "../components/OpenMaicCourseReview";
import { CoursePreview } from "../components/ImportedCoursePanel";
import { CoreWorkingStateSession, type WorkingRead } from "../presentation/coreWorkingState";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";
import { importedCourseEditor } from "../presentation/importedCourseStorage";
import type { ImportedCourseV2 } from "../presentation/importedCourse";

const document: DocumentDto = {document_id:"course_test", version:2, content_sha256:"a".repeat(64), title:"测试课程",
  source_id:"source_fixed", source_revision:"b".repeat(64), editor_json:{type:"doc",content:[]}, text_projection:"测试课程", blocks:[]};
const q = (id: string): ImportedQuestion => ({ id, type: "single", question: id,
  options: [{label:"已核对原件",value:"a"},{label:"仅看摘要",value:"b"}], answer:["a"] });
const one = (question: ImportedQuestion = q("q1")): CourseImportDraft => ({title:"测试课程", report:[], scenes:[
  {order:0,title:"第一节",kind:"slide",questions:[]}, {order:5,title:"练习",kind:"quiz",questions:[question]},
]});
function fixedDoc(course: CourseImportDraft = one()): DocumentDto {
  return {...document,editor_json:{type:"doc",attrs:{archeaxis_imported_course:{...course,
    schema:"archeaxis.imported-course/v2",status:"candidate",grounding:"external_unverified",human_review_required:true}},content:[]}};
}
const stamp = "2026-12-25T11:30:00.000Z";
const date2 = "2026-12-25T12:30:00.000Z";
function history(activity: Awaited<ReturnType<typeof courseActivity>>, attempts: unknown[], next_cursor:string|null=null, material_status="current") {
  return {schema:"archeaxis.provider-learning-history/v1",activity,question_binding:"client_declared_unverified",
    provider_identity:"adapter_declared_unverified",provider_result_verification:"unverified_client_report",
    independent_mastery:"not_established",material_status,next_cursor,attempts};
}
function row(id: string, kind: "submitted"|"pending"|"cancelled", activity: Awaited<ReturnType<typeof courseActivity>>,
  question: ImportedQuestion, selection = ["a"], completedAt = stamp) {
  const frozen=freezeCourseAnswer(newCourseAttempt(activity),question,selection);
  return {attempt_id:id,state:kind,origin_restore_epoch:"epoch_1",created_at:stamp,
    completed_at:kind==="pending"?null:completedAt,client_event_id:kind==="submitted"?frozen.eventId:null,
    result:kind==="submitted"?frozen.submission:null};
}
const ok = (body: unknown) => ({status:200,body});
const missing = {status:404,body:{reason:"practice_object_not_found"}};
function bridge(read: (id:string,cursor?:string)=>unknown|Promise<unknown>, fixed: unknown=fixedDoc()) {
  const invoke=vi.fn(async(name,args)=>{
    expect(name).toBe("core_command");
    const {operation,payload}=args.request;
    if(operation==="document_version") {
      expect(payload).toEqual({document_id:document.document_id,version:2});return ok(fixed);
    }
    if(operation==="document_get") {
      expect(payload.document_id).not.toBe(document.document_id);
      return {status:404,body:{code:"AAK-DOC-002",message:"document or version not found"}};
    }
    if(operation==="learning_provider_activity_get") return await read(payload.activity_id,payload.after_attempt_id);
    throw new Error(`unexpected Core operation: ${operation}`);
  });
  window.__TAURI__={core:{invoke}};
  return invoke;
}
beforeEach(()=>vi.stubGlobal("crypto",webcrypto));
afterEach(()=>{cleanup();delete window.__TAURI__;vi.unstubAllGlobals();});

describe("OpenMAIC 1.7.1 review policy on saved AAOS course evidence",()=>{
  it("prioritizes unsubmitted practice and differing answers, not draft/cancelled/unknown or short answer grades",async()=>{
    const qs=[q("missing"),q("pending"),q("differs"),q("matches"),{id:"short",type:"short_answer",question:"解释"} as ImportedQuestion,q("failed")];
    const course={title:"测试课程",report:[],scenes:[{order:0,title:"开始",kind:"slide" as const,questions:[]},
      ...qs.map((question,index)=>({order:index+2,title:question.id,kind:"quiz" as const,questions:[question]}))]};
    const activities=await Promise.all(qs.map((question,index)=>courseActivity(document,index+2,question)));
    const indexById=new Map(activities.map((a,index)=>[a.activity_id,index]));
    const invoke=bridge(id=>{
      const index=indexById.get(id)!;const activity=activities[index],question=qs[index];
      if(index===0)return missing;
      if(index===1)return ok(history(activity,[row("attempt_a","pending",activity,question),row("attempt_b","cancelled",activity,question)]));
      if(index===2)return ok(history(activity,[row("attempt_a","submitted",activity,question,["b"])]));
      if(index===3)return ok(history(activity,[row("attempt_a","submitted",activity,question,["a"])]));
      if(index===4)return ok(history(activity,[row("attempt_a","submitted",activity,question,["原因"])]));
      return {status:503,body:{reason:"practice_storage_unavailable"}};
    },fixedDoc(course));
    const result=await readCourseReview(fixedDoc(course),course,()=>true);
    expect(result.counts).toEqual({unattempted:2,differs:1,matches:1,"needs-review":1,unknown:1});
    expect(result.actions).toEqual([{kind:"doQuiz",order:2},{kind:"reviewWrong",order:4}]);
    expect(invoke.mock.calls.map(([,args])=>args.request.operation)).toEqual([
      "document_version",...Array(6).fill("learning_provider_activity_get"),"document_version",
    ]);
  });
  it("selects newest saved submission by strict completion time, not UUID order; old wrong does not survive a newer correction",async()=>{
    const question=q("q1"),a=await courseActivity(document,5,question);
    bridge(()=>ok(history(a,[row("attempt_a","submitted",a,question,["a"],date2),row("attempt_b","submitted",a,question,["b"],stamp)])));
    const r=await readCourseReview(fixedDoc(one(question)),one(question),()=>true);
    expect(r.counts).toMatchObject({matches:1,differs:0,unknown:0});expect(r.actions).toEqual([{kind:"restart",order:0}]);
    // A tied time with disagreeing answers is unknown, not selected by attempt UUID.
    bridge(()=>ok(history(a,[row("attempt_a","submitted",a,question,["a"],stamp),row("attempt_b","submitted",a,question,["b"],stamp)])));
    expect((await readCourseReview(fixedDoc(one(question)),one(question),()=>true)).counts).toMatchObject({matches:0,differs:0,unknown:1});
  });
  it("honors pagination and rejects incomplete or material-unavailable history",async()=>{
    const question=q("q1"),a=await courseActivity(document,5,question);
    const old=Array.from({length:100},(_,index)=>row(`attempt_${String(index).padStart(3,"0")}`,"pending",a,question));
    const invoke=bridge((_id,cursor)=>cursor?ok(history(a,[row("attempt_new","submitted",a,question,["b"],date2)])):
      ok(history(a,old,"attempt_099")));
    expect((await readCourseReview(fixedDoc(one(question)),one(question),()=>true)).counts.differs).toBe(1);
    expect(invoke.mock.calls[2][1].request.payload.after_attempt_id).toBe("attempt_099");
    bridge(()=>ok(history(a,old,"attempt_099","unavailable")));
    expect((await readCourseReview(fixedDoc(one(question)),one(question),()=>true)).counts).toMatchObject({unknown:1,unattempted:0});
  });
  it("never assigns a score to a partial history beyond its read budget, and retains explicit historical version evidence",async()=>{
    const question=q("q1"),a=await courseActivity(document,5,question);
    let page=0;
    const capped=bridge(()=>{
      const rows=Array.from({length:100},(_,i)=>row(`attempt_${String(page*100+i).padStart(4,"0")}`,"pending",a,question));
      page++;return ok(history(a,rows,rows.at(-1)!.attempt_id));
    });
    expect((await readCourseReview(fixedDoc(),one(),()=>true)).counts).toMatchObject({unknown:1,unattempted:0});
    expect(capped).toHaveBeenCalledTimes(10); // first + last pin checks, eight pages; no ninth read
    bridge(()=>ok(history(a,[row("attempt_a","submitted",a,question,["b"])],null,"historical")));
    expect((await readCourseReview(fixedDoc(),one(),()=>true)).counts).toMatchObject({differs:1,unknown:0});
  });
  it("distinguishes typed missing activity from generic 404, invalid success, forged activity and newer version",async()=>{
    const question=q("q1"), a=await courseActivity(document,5,question);
    bridge(()=>missing);expect(await readInitialCourseActivity(a.activity_id)).toEqual({kind:"missing"});
    bridge(()=>({status:404,body:{}}));expect((await readCourseReview(fixedDoc(),one(),()=>true)).counts.unknown).toBe(1);
    bridge(()=>ok(null));expect((await readCourseReview(fixedDoc(),one(),()=>true)).counts.unknown).toBe(1);
    bridge(()=>ok(history({...a,material:{...a.material,version:3}},[])));expect((await readCourseReview(fixedDoc(),one(),()=>true)).counts.unknown).toBe(1);
    const bad=bridge(()=>missing,{...document,version:3});await expect(readCourseReview(fixedDoc(),one(),()=>true)).rejects.toThrow("固定课程版本");
    expect(bad).toHaveBeenCalledTimes(1);
  });
  it("does not accept unverified self-report or invalid completion evidence as correctness",async()=>{
    const question=q("q1"),a=await courseActivity(document,5,question);
    const r=row("attempt_a","submitted",a,question,["a"]);
    const cases=[{...r,result:{...r.result,self_report:true}}, {...r,completed_at:"invalid"}, {...r,result:{...r.result,answer:'{"schema":"other"}'}}];
    for (const value of cases) {
      bridge(()=>ok(history(a,[value])));
      expect((await readCourseReview(fixedDoc(),one(),()=>true)).counts).toMatchObject({unknown:1,matches:0,differs:0,unattempted:0});
    }
  });
  it("drops late readback after workspace/source change, without scheduling another batch or final proof",async()=>{
    let ready=true;
    const invoke=bridge(()=>{ready=false;return missing;});
    await expect(readCourseReview(fixedDoc(),one(),()=>ready)).rejects.toThrow("工作区已变化");
    expect(invoke).toHaveBeenCalledTimes(2);
  });
  it("opens explicitly, focuses review controls, uses real readback's scene action and never submits",async()=>{
    const jump=vi.fn(),invoke=bridge(()=>missing);
    render(<OpenMaicCourseReview document={fixedDoc()} course={one()} disabled={false} current={()=>true} onJump={jump}/>);
    expect(invoke).not.toHaveBeenCalled();
    const trigger=screen.getByRole("button",{name:"回顾本课"});
    fireEvent.click(trigger);
    const continueButton=await screen.findByRole("button",{name:"继续未提交练习"});
    expect(screen.getByRole("heading",{name:"本课复盘 · 固定版本 V2"})).toHaveFocus();
    // Plain lesson language on the review surface; no readback/ledger jargon.
    expect(screen.getByText(/仅统计本课最近一次已提交的作答/)).toBeVisible();
    expect(screen.getByText(/不标记课程完成、成绩或掌握/)).toBeVisible();
    expect(screen.queryByText(/逐题读回/)).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:"关闭本课复盘"}));
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole("button",{name:"继续未提交练习"})).toBeNull();
    fireEvent.click(trigger);await screen.findByRole("button",{name:"继续未提交练习"});
    expect(continueButton.isConnected).toBe(false);
    fireEvent.click(screen.getByRole("button",{name:"继续未提交练习"}));
    expect(jump).toHaveBeenCalledWith(5);
    expect(invoke.mock.calls.every(([,arg])=>["document_version","learning_provider_activity_get"].includes(arg.request.operation))).toBe(true);
  });
  it("the existing saved CoursePlayer reaches the final lesson, reviews actual fixed-version response and jumps back into the original lesson, also after cold mount",async()=>{
    const wrong=q("需要复核"),pending=q("未提交题");
    const course:ImportedCourseV2={title:"测试课程",report:[],scenes:[
      {order:0,title:"第一节",kind:"quiz",questions:[wrong]},
      {order:5,title:"第二节",kind:"quiz",questions:[pending]},
      {order:9,title:"最后一节",kind:"slide",questions:[]},
    ],schema:"archeaxis.imported-course/v2",status:"candidate",grounding:"external_unverified",human_review_required:true,
      provenance:{adapter:"openmaic-1.3.0-manifest/v2",adapter_upstream_version:"1.3.0",file_name:"test.json",source_id:"source_fixed",sha256:"b".repeat(64),byte_length:12}};
    const saved={document:{...document,editor_json:importedCourseEditor(course)},course};
    const wrongActivity=await courseActivity(saved.document,0,wrong);
    const pendingActivity=await courseActivity(saved.document,5,pending);
    const invoke=bridge(id=>{
      if(id===wrongActivity.activity_id)return ok(history(wrongActivity,[row("attempt_a","submitted",wrongActivity,wrong,["b"])]));
      expect(id).toBe(pendingActivity.activity_id);return missing;
    },saved.document);
    const profile:WorkingRead={schema:"archeaxis.ui-working-state/v1",workspace_id:"b".repeat(32),restore_epoch:"c".repeat(32),state_revision:0,
      state:{drafts:{},opened_documents:[],active_document:null,page_id:null,pending_original:null},draft_digests:{},pending_document_id:null,
      recovery_candidates:null,recovery_requires_confirmation:false};
    async function mount(action:"doQuiz"|"reviewWrong",workbench=false) {
      const session=new CoreWorkingStateSession({read:async()=>profile,write:vi.fn(),clearSaved:vi.fn(),recover:vi.fn()});
      await session.load();
      const view=render(<CoreWorkingStateProvider session={session}><CoursePreview course={course} identity={document.document_id} stored={saved} onDirtyChange={()=>{}} workbench={workbench}/></CoreWorkingStateProvider>);
      await waitFor(()=>expect(screen.getByRole("button",{name:"保存课程位置"})).toBeEnabled());
      if (workbench) {
        const main=screen.getByRole("region",{name:"当前课时内容"});
        const side=screen.getByRole("complementary",{name:"课时目录与复盘"});
        const nav=screen.getByRole("navigation",{name:"课程场景"});
        expect(main.contains(nav)).toBe(false);expect(side.contains(nav)).toBe(false);
        expect(nav).toContainElement(screen.getByRole("button",{name:"保存课程位置"}));
      }
      fireEvent.click(screen.getByRole("button",{name:"下一节"}));fireEvent.click(screen.getByRole("button",{name:"下一节"}));
      expect(screen.getByText("第 3 / 3 节")).toBeVisible();
      fireEvent.click(screen.getByRole("button",{name:"回顾本课"}));
      const next=await screen.findByRole("button",{name:"继续未提交练习"});
      if(workbench){expect(screen.getByRole("complementary",{name:"课时目录与复盘"})).toContainElement(next);
        // The lower conversion notes stay in the same independently scrolling side owner.
        expect(screen.getByRole("complementary",{name:"课时目录与复盘"})).toContainElement(screen.getByText("转换与呈现说明"));}
      expect(screen.getByRole("button",{name:"复核首处与参考答案不同的练习"})).toBeVisible();
      fireEvent.click(action === "doQuiz" ? next : screen.getByRole("button",{name:"复核首处与参考答案不同的练习"}));
      expect(screen.getByText(action === "doQuiz" ? "第 2 / 3 节" : "第 1 / 3 节")).toBeVisible();
      expect(screen.getByRole("heading",{name:action === "doQuiz" ? "第二节" : "第一节"})).toHaveFocus();
      expect(screen.getByRole("group",{name:action === "doQuiz" ? "未提交题" : "需要复核"})).toBeVisible();
      return {view,session};
    }
    (await mount("doQuiz",true)).view.unmount();(await mount("reviewWrong")).view.unmount();
    const operations=invoke.mock.calls.map(([,args])=>args.request.operation);
    expect(operations).toEqual(["document_get","document_version","learning_provider_activity_get","learning_provider_activity_get","document_version",
      "document_get","document_version","learning_provider_activity_get","learning_provider_activity_get","document_version"]);
  });
  it("closing an inflight review prevents stale summary from reappearing",async()=>{
    let resolve: (value: unknown)=>void = ()=>{};
    const invoke=bridge(()=>new Promise(r=>{resolve=r;}));
    render(<OpenMaicCourseReview document={fixedDoc()} course={one()} disabled={false} current={()=>true} onJump={vi.fn()}/>);
    fireEvent.click(screen.getByRole("button",{name:"回顾本课"}));
    await waitFor(()=>expect(invoke).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("button",{name:"关闭本课复盘"}));resolve(missing);
    await waitFor(()=>expect(screen.queryByRole("button",{name:"继续未提交练习"})).toBeNull());
    expect(invoke).toHaveBeenCalledTimes(2);
  });
  it("groups truly checked questions by status, reveals long results locally and jumps to the exact question without another read or write",async()=>{
    const qs=Array.from({length:11},(_,index)=>q(`练习 ${index+1}`));
    const course:CourseImportDraft={title:"多题课程",report:[],scenes:[
      {order:0,title:"原文课时",kind:"slide",questions:[]},
      {order:5,title:"多题练习",kind:"quiz",questions:qs},
    ]};
    const activities=await Promise.all(qs.map(question=>courseActivity(document,5,question)));
    const byId=new Map(activities.map((activity,index)=>[activity.activity_id,index]));
    const fixed= fixedDoc(course);
    const invoke=bridge(id=>{
      const i=byId.get(id)!;
      if(i===0)return ok(history(activities[i],[row("attempt_a","submitted",activities[i],qs[i])]));
      if(i===10)return {status:503,body:{reason:"practice_storage_unavailable"}};
      return missing;
    },fixed);
    const jump=vi.fn();
    // The fixed document's title remains the existing document title; the
    // separately pinned imported-course body carries the course title.
    render(<OpenMaicCourseReview document={fixed} course={course} disabled={false} current={()=>true} onJump={jump}/>);
    fireEvent.click(screen.getByRole("button",{name:"回顾本课"}));
    await screen.findByRole("button",{name:"继续未提交练习"});
    expect(invoke).toHaveBeenCalledTimes(13);
    fireEvent.click(screen.getByText("逐题复盘 · 11 题"));
    const rows=screen.getByRole("list",{name:"所选状态的题目"});
    expect(within(rows).getAllByRole("listitem")).toHaveLength(8);
    fireEvent.click(screen.getByRole("button",{name:"显示更多题目"}));
    expect(within(rows).getAllByRole("listitem")).toHaveLength(11);
    fireEvent.change(screen.getByLabelText("按作答状态筛选"),{target:{value:"unknown"}});
    expect(within(rows).getAllByRole("listitem")).toHaveLength(1);
    expect(within(rows).getByText("练习 11")).toBeVisible();
    expect(within(rows).getByText("未核对")).toBeVisible();
    fireEvent.click(within(rows).getByRole("button",{name:"返回第 2 节第 11 题"}));
    expect(jump).toHaveBeenLastCalledWith(5,qs[10].id);
    expect(invoke).toHaveBeenCalledTimes(13);
    fireEvent.click(screen.getByRole("button",{name:"回顾本课"}));
    fireEvent.click(await screen.findByRole("button",{name:"继续未提交练习"}));
    // Question 1 has a verified submission. The recommended unsubmitted
    // action must focus question 2, not merely the first question in this scene.
    expect(jump).toHaveBeenLastCalledWith(5,qs[1].id);
    expect(invoke.mock.calls.every(([,arg])=>["document_version","learning_provider_activity_get"].includes(arg.request.operation))).toBe(true);
  });
  it("keeps long course browsing and individual question shortcuts in the same player without losing another answer",()=>{
    const qs=[{id:"a",type:"short_answer",question:"第一道独立问题"} as ImportedQuestion,
      {id:"b",type:"short_answer",question:"第二道独立问题"} as ImportedQuestion];
    const course:CourseImportDraft={title:"长课程",report:[],scenes:[
      ...Array.from({length:13},(_,index)=>({order:index*3,title:`课时 ${index+1}`,kind:"slide" as const,questions:[]})),
      {order:43,title:"真实多题课时",kind:"quiz",questions:qs},
    ]};
    const invoke=bridge(()=>missing);
    render(<CoursePreview course={course} identity="long_course" onDirtyChange={()=>{}} workbench/>);
    fireEvent.click(screen.getByText("课时目录"));
    expect(screen.getByText("显示第 1–12 节，共 14 节")).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"下一组课时"}));
    expect(screen.getByText("显示第 13–14 节，共 14 节")).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"定位当前课时"}));
    expect(screen.getByRole("button",{name:"课时 1"})).toHaveAttribute("aria-current","step");
    fireEvent.click(screen.getByRole("button",{name:"下一组课时"}));
    fireEvent.click(screen.getByRole("button",{name:"真实多题课时"}));
    const first=screen.getByRole("group",{name:qs[0].question}),second=screen.getByRole("group",{name:qs[1].question});
    expect(screen.getByRole("heading",{name:"真实多题课时"})).toHaveFocus();
    fireEvent.change(within(first).getByRole("textbox",{name:"你的回答"}),{target:{value:"保留我的第一道答案"}});
    fireEvent.change(screen.getByLabelText("本节题目 · 2 题"),{target:{value:"1"}});
    expect(second).toHaveFocus();
    expect(within(first).getByRole("textbox",{name:"你的回答"})).toHaveValue("保留我的第一道答案");
    fireEvent.click(screen.getByRole("button",{name:"上一节"}));
    fireEvent.click(screen.getByRole("button",{name:"下一节"}));
    expect(within(first).getByRole("textbox",{name:"你的回答"})).toHaveValue("保留我的第一道答案");
    expect(invoke).not.toHaveBeenCalled();
  });
  it("the saved multi-question player focuses the exact recommended unsubmitted question and leaves the earlier answer draft intact",async()=>{
    const previous=q("已核对练习"), next=q("未提交练习");
    const course:ImportedCourseV2={title:"测试课程",report:[],scenes:[
      {order:5,title:"同一课时",kind:"quiz",questions:[previous,next]},
      {order:9,title:"最后一节",kind:"slide",questions:[]},
    ],schema:"archeaxis.imported-course/v2",status:"candidate",grounding:"external_unverified",human_review_required:true,
      provenance:{adapter:"openmaic-1.3.0-manifest/v2",adapter_upstream_version:"1.3.0",file_name:"test.json",source_id:"source_fixed",sha256:"b".repeat(64),byte_length:12}};
    const saved={document:{...document,editor_json:importedCourseEditor(course)},course};
    const firstActivity=await courseActivity(saved.document,5,previous),secondActivity=await courseActivity(saved.document,5,next);
    const invoke=bridge(id=>{
      if(id===firstActivity.activity_id)return ok(history(firstActivity,[row("attempt_a","submitted",firstActivity,previous)]));
      expect(id).toBe(secondActivity.activity_id);return missing;
    },saved.document);
    const profile:WorkingRead={schema:"archeaxis.ui-working-state/v1",workspace_id:"b".repeat(32),restore_epoch:"c".repeat(32),state_revision:0,
      state:{drafts:{},opened_documents:[],active_document:null,page_id:null,pending_original:null},draft_digests:{},pending_document_id:null,
      recovery_candidates:null,recovery_requires_confirmation:false};
    const session=new CoreWorkingStateSession({read:async()=>profile,write:vi.fn(),clearSaved:vi.fn(),recover:vi.fn()});
    await session.load();
    render(<CoreWorkingStateProvider session={session}><CoursePreview course={course} identity={saved.document.document_id} stored={saved} onDirtyChange={()=>{}} workbench/></CoreWorkingStateProvider>);
    await waitFor(()=>expect(screen.getByRole("button",{name:"保存课程位置"})).toBeEnabled());
    const first=screen.getByRole("group",{name:previous.question});
    fireEvent.click(within(first).getByRole("radio",{name:"仅看摘要"}));
    fireEvent.click(screen.getByRole("button",{name:"下一节"}));
    fireEvent.click(screen.getByRole("button",{name:"回顾本课"}));
    fireEvent.click(await screen.findByRole("button",{name:"继续未提交练习"}));
    expect(screen.getByRole("group",{name:next.question})).toHaveFocus();
    expect(within(first).getByRole("radio",{name:"仅看摘要"})).toBeChecked();
    expect(invoke.mock.calls.map(([,arg])=>arg.request.operation)).toEqual([
      "document_get","document_version","learning_provider_activity_get","learning_provider_activity_get","document_version",
    ]);
  });
});

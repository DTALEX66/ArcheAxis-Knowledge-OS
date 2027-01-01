import {beginDiagnosticObservation, recordDiagnosticFailure, useDiagnosticState, useDiagnostics, resetDiagnostics} from "../presentation/diagnostics";
import {renderHook} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { SpaceView } from "../spaces/SpaceView";
import { KnowledgeCoursePanel } from "../components/KnowledgeCoursePanel";
import { ArchivedKnowledgeSpace as CanonicalKnowledgeSpace } from "./archive/ArchivedKnowledgeSpace";
const bridge = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call, listKnowledgeLedger: async () => ({items:[],snapshot_count:0,next_cursor:null}) }));
const courseId = `course-${"a".repeat(64)}`, artifactId = `lesson-${"b".repeat(64)}`;
const key = `course:${courseId}:artifact:${artifactId}`;
function course() { return { status: "candidate", human_review_required: true, stale: false,
  manifest: { schema: "archeaxis.course-manifest/v1", manifest_id: courseId, title: "证据课时", status: "candidate",
    knowledge_components: [{ component_id: "kc1", title: "证据要点", statement: "正文 <script>never execute</script>" }],
    learning_objectives: [{ objective_id: "obj1", statement: "解释证据并指出来源", knowledge_component_ids: ["kc1"] }],
    artifacts: [{ artifact_id: artifactId, artifact_type: "lesson", renderer: "native-lesson", renderer_version: "1.0.0", source_ids: ["s1"], knowledge_ids: ["kc1"], status: "candidate", derived_only: true, human_review_required: true }] },
  bindings: [{ knowledge_id: "k1", knowledge_version: "k1", component_id: "kc1", source_id: "s1", source_revision: "sha-source", stale: false }] }; }
function created() { return { course: course(), human_review_required: true, suggested_learning_item: {
  item_key: key, course_id: courseId, artifact_id: artifactId, knowledge_id: "k1", knowledge_version: "k1", source_id: "s1", source_revision: "sha-source" } }; }
const scope = { workspace_id: "e".repeat(32), restore_epoch: "initial" };
const snapshotPin = { ...scope, artifact_id: artifactId, knowledge_id: "k1", source_id: "s1", source_revision: "sha-source" };
const readCall = ["course_lesson_snapshot_read", { course_id: courseId, body: snapshotPin }];
const saveCall = ["course_lesson_snapshot_save", { course_id: courseId, body: snapshotPin }];
function snapshot(save = false, stale = false, id = courseId) {
  return { ...snapshotPin, schema: "archeaxis.course-lesson-snapshot/v1", course_id: id, status: "saved",
    stale, worker_invoked: save, derived_only: true, human_review_required: true, snapshot_sha256: "a".repeat(64),
    manifest_sha256: "b".repeat(64), knowledge_sha256: "c".repeat(64), anchor_id: "anchor-source",
    renderer: "native-lesson", renderer_version: "1.0.0", lesson: { path: "RAW_PROJECTION_METADATA",
      content: "旧版课时正文 <script>never execute</script>\n证据要点：正文 <script>never execute</script>\n解释证据并指出来源",
      frontmatter: { manifest_id: id, artifact_id: artifactId, renderer: "native-lesson", renderer_version: "1.0.0",
        knowledge_ids: ["kc1"], source_ids: ["s1"], artifact_type: "lesson", domain_pack_id: "general" } } };
}
function setup() {
  bridge.call.mockImplementation(async (op: string) => {
    if (op === "course_from_knowledge") return created();
    if (op === "course_get") return course();
    if (op === "reading_place_read") return scope;
    if (op === "course_lesson_snapshot_save") return snapshot(true);
    if (op === "course_lesson_snapshot_read") return snapshot();
    if (op === "knowledge_qualification") return {knowledge_id:"k1",exists:true,status:"accepted",currentness:"current",active:true,superseded_by:null,successor_count:0,valid_to:null};
    if (op === "assessment_create") return { item_key: key, knowledge_id: "k1", knowledge_version: "k1", assessment_id: "assessment-1", question: "说明证据" };
    if (op === "learning_reference") return { item_key: key };
    throw new Error(op);
  });
}
beforeEach(resetDiagnostics);
describe("knowledge → course → lesson → existing learning queue", () => {
  beforeEach(() => { bridge.call.mockReset(); setup(); });
  it.each([[409,"课程来源或版本未能核对"],[503,"课程服务暂时不可用"]] as const)("keeps source selection retryable on %i without claiming a changed version",async (status,copy)=>{
    const user=userEvent.setup();
    const read=bridge.call.getMockImplementation()!;
    let blocked=true;
    bridge.call.mockImplementation(async (op,payload)=>{
      if(blocked && op==="course_from_knowledge")throw Object.assign(new Error("private worker detail"),{status});
      return read(op,payload);
    });
    const created=vi.fn();
    render(<KnowledgeCoursePanel compact knowledgeId="k1" onCourseCreated={created}/>);
    const generate=screen.getByRole("button",{name:"从当前知识生成课程与课时"});
    await user.click(generate);
    expect(await screen.findByRole("alert")).toHaveTextContent(copy);
    expect(screen.getByRole("alert")).not.toHaveTextContent(/对象版本已变化|private worker detail/);
    expect(created).not.toHaveBeenCalled();
    expect(generate).toBeEnabled();
    blocked=false;
    await user.click(generate);
    await waitFor(()=>expect(created).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(copy,{exact:false})).toBeNull();
  });
  it("rechecks a stored lesson after reading knowledge and clears the body on refusal", async () => {
    const user=userEvent.setup();
    const read=bridge.call.getMockImplementation()!;
    let denied=false;
    bridge.call.mockImplementation(async (op,payload)=>{
      if(op==="documents_list")return {documents:[],snapshot_count:0,next_cursor:null};
      if(op==="course_list")return {items:[{manifest_id:courseId,title:"原课程",stale:false,status:"candidate",human_review_required:true}],next_cursor:null};
      if(op==="course_lesson_snapshot_read" && denied)throw new Error("withdrawn");
      return read(op,payload);
    });
    render(<SpaceView spaceId="learning" uiPageId="07" onOpenPage={vi.fn()} onInspect={vi.fn()} onNavigate={vi.fn()}/>);
    await user.click(await screen.findByRole("button",{name:"原课程"}));
    expect(await screen.findByLabelText("课程候选课时")).toHaveTextContent("旧版课时正文");
    await user.click(screen.getByRole("tab",{name:"知识"}));
    denied=true;
    await user.click(screen.getByRole("tab",{name:"课程"}));
    expect(screen.queryByText(/旧版课时正文/)).toBeNull();
    expect(await screen.findByRole("alert")).toHaveTextContent("课程未能读取");
    expect(bridge.call.mock.calls.filter(([op])=>op==="course_lesson_snapshot_read")).toEqual([readCall,readCall]);
  });
  it("reads the Core course and text projection before binding the exact long learning key", async () => {
    const onLearning = vi.fn(); render(<KnowledgeCoursePanel knowledgeId="k1" onLearning={onLearning} />);
    const user = userEvent.setup(); await user.click(screen.getByRole("button", { name: "从当前知识生成课程与课时" }));
    expect(await screen.findByLabelText("课程候选课时")).toHaveTextContent("<script>never execute</script>");
    expect(document.querySelector("script")).toBeNull();
    expect(bridge.call.mock.calls.slice(0, 5)).toEqual([
      ["course_from_knowledge", {body: {knowledge_id: "k1"}}], ["course_get", {course_id: courseId}],
      ["reading_place_read", {}], saveCall, readCall,
    ]);
    await user.click(screen.getByRole("button", { name: "由课程课时建立学习问题" }));
    await waitFor(() => expect(onLearning).toHaveBeenCalledOnce());
    expect(bridge.call).toHaveBeenCalledWith("assessment_create", { item_key: key, body: { knowledge_id: "k1" } });
    expect(bridge.call).toHaveBeenCalledWith("learning_reference", { item_key: key, body: { knowledge_id: "k1" } });
    const writes = bridge.call.mock.calls.filter(([op]) => ["learning_reference", "assessment_create"].includes(op)).map(([op]) => op);
    expect(writes).toEqual(["learning_reference", "assessment_create"]);
    expect(bridge.call.mock.calls.some(([op]) => ["knowledge_review", "learning_review"].includes(op))).toBe(false);
  });
  it.each(["stale", "wrong_knowledge", "review_boundary", "wrong_item_key"])("withholds course for %s creation reply", async failure => {
    const result = created();
    if (failure === "stale") result.course.stale = true;
    if (failure === "wrong_knowledge") result.course.bindings[0].knowledge_id = "k2";
    if (failure === "review_boundary") result.human_review_required = false;
    if (failure === "wrong_item_key") result.suggested_learning_item.item_key = "arbitrary:colon";
    bridge.call.mockResolvedValue(result);
    render(<KnowledgeCoursePanel knowledgeId="k1" />);
    await userEvent.setup().click(screen.getByRole("button", { name: "从当前知识生成课程与课时" }));
    await screen.findByText(/课程未能读取/);
    expect(screen.queryByLabelText("课程候选课时")).not.toBeInTheDocument();
    expect(bridge.call).toHaveBeenCalledTimes(1);
  });
  it("rejects a mismatched rendered artifact and never offers a learning write", async () => {
    const wrong = snapshot(); wrong.lesson.frontmatter.artifact_id = "lesson-other";
    const normal = bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async (op: string, payload: unknown) => op === "course_lesson_snapshot_read" ? wrong : normal(op, payload));
    render(<KnowledgeCoursePanel knowledgeId="k1" />);
    await userEvent.setup().click(screen.getByRole("button", { name: "从当前知识生成课程与课时" }));
    await screen.findByText(/课程未能读取/);
    expect(screen.queryByRole("button", { name: "由课程课时建立学习问题" })).not.toBeInTheDocument();
  });
  it("keeps projection metadata in the diagnostic receipt while presenting teaching content", async () => {
    const debug = vi.spyOn(console, "debug").mockImplementation(() => {}); const diagnostics = renderHook(useDiagnostics);
    try {
      render(<KnowledgeCoursePanel knowledgeId="k1" />); const user = userEvent.setup();
      await user.click(screen.getByRole("button", { name: "从当前知识生成课程与课时" }));
      const article = await screen.findByLabelText("课程候选课时");
      expect(article).toHaveTextContent("旧版课时正文 <script>never execute</script>");
      expect(article).toHaveTextContent("证据要点");
      expect(article).toHaveTextContent("解释证据并指出来源");
      expect(article).toHaveTextContent("课程候选 · 需人工复核 · 来源版本已由本地服务核对");
      expect(article).not.toHaveTextContent("Core");
      expect(article).not.toHaveTextContent("RAW_PROJECTION_METADATA");
      expect(article).not.toHaveTextContent(courseId);
      await user.click(screen.getByRole("button", { name: "查看诊断：课程课时渲染回执" }));
      expect(diagnostics.result.current.map(entry => [null, entry.label, entry.payload]).some(args => args.some(arg => arg && typeof arg === "object" && JSON.stringify(arg).includes("RAW_PROJECTION_METADATA")))).toBe(true);
    } finally { expect(debug).not.toHaveBeenCalled(); debug.mockRestore(); }
  });
  it.each(["changed body", "different digest"])("rejects %s between explicit save and independent read", async fault => {
    const changed = snapshot();
    if (fault === "changed body") changed.lesson.content = "替换正文";
    else changed.snapshot_sha256 = "d".repeat(64);
    const normal = bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async (op: string, payload: unknown) => op === "course_lesson_snapshot_read" ? changed : normal(op, payload));
    const onCreated = vi.fn();
    render(<KnowledgeCoursePanel knowledgeId="k1" onCourseCreated={onCreated} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "从当前知识生成课程与课时" }));
    await screen.findByText(/课程未能读取/);
    expect(screen.queryByLabelText("课程候选课时")).not.toBeInTheDocument();
    expect(bridge.call.mock.calls.slice(3)).toEqual([saveCall, readCall]);
    expect(onCreated).not.toHaveBeenCalled();
  });
  it("uses the assessment error for diagnostics without regenerating the lesson", async () => {
    const original=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,payload:unknown)=>{
      if(op!=="assessment_create") return original(op,payload);
      const failure=Object.assign(new Error("assessment interrupted"),{status:503});
      recordDiagnosticFailure(op,failure,beginDiagnosticObservation());
      throw failure;
    });
    const user=userEvent.setup();const onLearning=vi.fn();
    render(<KnowledgeCoursePanel knowledgeId="k1" onLearning={onLearning}/>);
    await user.click(screen.getByRole("button",{name:"从当前知识生成课程与课时"}));
    await user.click(await screen.findByRole("button",{name:"由课程课时建立学习问题"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("学习问题未确认");
    expect(onLearning).not.toHaveBeenCalled();
    const diagnostics=renderHook(useDiagnosticState);
    const failure=diagnostics.result.current.entries.find(entry=>entry.automatic);
    expect(failure).toBeDefined();
    await user.click(screen.getByRole("button",{name:"查看诊断：课程与课时操作失败"}));
    expect(diagnostics.result.current.selected).toBe(failure!.sequence);
    expect(bridge.call.mock.calls.filter(([op])=>op==="assessment_create")).toHaveLength(1);
    expect(bridge.call.mock.calls.filter(([op])=>op==="course_from_knowledge")).toHaveLength(1);
  });
  it("rechecks staleness before assessment and preserves a refusal as no review result", async () => {
    render(<KnowledgeCoursePanel knowledgeId="k1" />); const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "从当前知识生成课程与课时" }));
    await screen.findByLabelText("课程候选课时");
    const stale = course(); stale.stale = true; stale.bindings[0].stale = true; bridge.call.mockResolvedValue(stale);
    await user.click(screen.getByRole("button", { name: "由课程课时建立学习问题" }));
    await screen.findByText(/未记录复习成绩/);
    expect(bridge.call.mock.calls.some(([op]) => op === "assessment_create")).toBe(false);
    expect(screen.getByLabelText("课程候选课时")).toHaveTextContent("历史课程");
    expect(screen.queryByRole("button", {name: "由课程课时建立学习问题"})).not.toBeInTheDocument();
  });
  it("mounts the course entry for accepted knowledge while retaining the original knowledge review hash", async () => {
    bridge.call.mockImplementation(async (op: string) => {
      if (op === "search") return { items: [{ knowledge_id: "k1", head: "知识", status: "accepted" }], transforms: [] };
      if (op === "knowledge_get") return { knowledge_id: "k1", body: "知识正文", version: "review-receipt-hash", status: "accepted", title: "知识" };
      if (op === "knowledge_qualification") return {};
      if (op === "course_from_knowledge") return created();
      if (op === "course_get") return course();
      if (op === "reading_place_read") return scope;
      if (op === "course_lesson_snapshot_save") return snapshot(true);
      if (op === "course_lesson_snapshot_read") return snapshot();
      throw new Error(op);
    });
    render(<CanonicalKnowledgeSpace />); const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "搜索" })); await user.click(await screen.findByRole("button", { name: "知识" }));
    await user.click(await screen.findByRole("button", { name: "从当前知识生成课程与课时" }));
    await screen.findByLabelText("课程候选课时"); expect(screen.getByText(/版本 review-receipt-hash/)).toBeInTheDocument();
  });
  it("establishes the knowledge reference required by Core before the original study entry creates an assessment", async () => {
    let referenced = false;
    const onLearning = vi.fn();
    bridge.call.mockImplementation(async (op: string, payload: Record<string, unknown>) => {
      if (op === "search") return { items: [{ knowledge_id: "k1", head: "知识" }], transforms: [] };
      if (op === "knowledge_get") return { knowledge_id: "k1", body: "正文", version: "review-hash", status: "accepted", title: "知识" };
      if (op === "knowledge_qualification") return {};
      if (op === "learning_reference") { referenced = true; return {}; }
      if (op === "assessment_create") {
        if (!referenced) throw new Error("assessment knowledge must be referenced by the learning item");
        return { item_key: payload.item_key, assessment_id: "a1", question: "说明正文", knowledge_id:"k1", knowledge_version:"k1", source_id:null, anchor_id:null };
      }
      throw new Error(op);
    });
    render(<CanonicalKnowledgeSpace onLearning={onLearning} />); const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "搜索" })); await user.click(await screen.findByRole("button", { name: "知识" }));
    await user.click(await screen.findByRole("button", { name: "由当前知识建立学习问题" }));
    await waitFor(() => expect(onLearning).toHaveBeenCalledOnce());
  });
});


describe("persisted course selection and immutable history", () => {
  beforeEach(() => { bridge.call.mockReset(); setup(); });
  it("opens a saved course without regeneration and delivers the exact existing learning key", async () => {
    const onLearning=vi.fn(), onCreated=vi.fn();
    render(<KnowledgeCoursePanel courseId={courseId} onLearning={onLearning} onCourseCreated={onCreated}/>);
    await screen.findByLabelText("课程候选课时");
    expect(bridge.call.mock.calls.slice(0,3)).toEqual([["course_get",{course_id:courseId}],["reading_place_read",{}],readCall]);
    await userEvent.setup().click(screen.getByRole("button", {name:"由课程课时建立学习问题"}));
    await waitFor(()=>expect(onLearning).toHaveBeenCalledWith(key));
    expect(onCreated).not.toHaveBeenCalled();
    expect(bridge.call.mock.calls.some(([op])=>op==="course_from_knowledge")).toBe(false);
  });
  it("keeps stale source/body/objectives readable without render or learning writes", async () => {
    const saved=course();saved.stale=true;saved.bindings[0].stale=true;
    bridge.call.mockResolvedValueOnce(saved).mockResolvedValueOnce(scope).mockResolvedValueOnce(snapshot(false,true));
    render(<KnowledgeCoursePanel courseId={courseId}/>);
    const article=await screen.findByLabelText("课程候选课时");
    expect(article).toHaveTextContent("历史课程");
    expect(article).toHaveTextContent("正文 <script>never execute</script>");
    expect(article).toHaveTextContent("解释证据并指出来源");
    expect(article).toHaveTextContent("sha-source");
    expect(screen.queryByRole("button",{name:"由课程课时建立学习问题"})).not.toBeInTheDocument();
    expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["course_get","reading_place_read","course_lesson_snapshot_read","knowledge_qualification"]);
    expect(bridge.call).toHaveBeenCalledWith("knowledge_qualification",{id:"k1"});
    expect(document.querySelector("script")).toBeNull();
  });
  it("reads the old native lesson as text, with its complete raw projection available on demand",async()=>{
    const stored=snapshot(false,true), saved=course();
    saved.stale=true;saved.bindings[0].stale=true;
    stored.lesson.content=["---","manifest_id: "+courseId,"artifact_id: "+artifactId,"domain_pack_id: general","---",
      "# 证据课时","","## Source References","","- `s1`","","## Knowledge Components","",
      "- `kc1` (concept): 证据要点 — 正文 <script>never execute</script>","","## Learning Objectives","",
      "- `obj1`: 目标 — 解释证据并指出来源",""].join("\n");
    bridge.call.mockResolvedValueOnce(saved).mockResolvedValueOnce(scope).mockResolvedValueOnce(stored);
    render(<KnowledgeCoursePanel courseId={courseId} readOnly/>);
    const body=await screen.findByLabelText("已保存课时正文");
    expect(body).toHaveTextContent("正文 <script>never execute</script>");
    expect(body).not.toHaveTextContent("manifest_id");
    const expand=screen.getByText("查看课时原始记录");
    expect(expand.closest("details")).not.toHaveAttribute("open");
    await userEvent.click(expand);
    expect(expand.parentElement!.querySelector("div")!.textContent).toBe(stored.lesson.content);
    expect(document.querySelector("script")).toBeNull();
    expect(bridge.call.mock.calls.filter(([op])=>op==="course_lesson_snapshot_read")).toHaveLength(1);
  });
  it("keeps legacy metadata summary-only without generating, saving, or studying", async () => {
    bridge.call.mockResolvedValueOnce(course()).mockResolvedValueOnce(scope)
      .mockResolvedValueOnce({...snapshot(), status:"summary_only", snapshot_sha256:null, lesson:null});
    render(<KnowledgeCoursePanel courseId={courseId} readOnly/>);
    await screen.findByText(/仅摘要/);
    expect(screen.queryByText(/旧版课时正文/)).toBeNull();
    expect(screen.queryByRole("button",{name:"由课程课时建立学习问题"})).toBeNull();
    expect(bridge.call.mock.calls.some(([op])=>["course_render","course_lesson_snapshot_save","assessment_create"].includes(op))).toBe(false);
  });
  it.each(["source_revision","workspace_id","restore_epoch","knowledge_id","artifact_id","course_id","denied"])("rejects %s in the archived receipt without retrying", async field => {
    const normal=bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async(op:string,payload:unknown)=>{
      if(op!=="course_lesson_snapshot_read") return normal(op,payload);
      if(field==="denied") throw Object.assign(new Error("forbidden"),{status:403});
      return {...snapshot(),[field]:"wrong"};
    });
    render(<KnowledgeCoursePanel courseId={courseId} readOnly/>);
    await screen.findByText(/课程未能读取/);
    expect(screen.queryByText(/旧版课时正文/)).toBeNull();
    expect(bridge.call.mock.calls).toEqual([["course_get",{course_id:courseId}],["reading_place_read",{}],readCall]);
  });
  it("refuses a different stored course rather than showing another object's content", async () => {
    render(<KnowledgeCoursePanel courseId="course-other"/>);
    await screen.findByText(/课程未能读取/);
    expect(screen.queryByLabelText("课程候选课时")).not.toBeInTheDocument();
    expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["course_get"]);
  });
  it("ignores late course reads after the catalog selection changes", async () => {
    let resolveOld!:(value:unknown)=>void;
    const old=new Promise(resolve=>{resolveOld=resolve;});
    const secondId=`course-${"c".repeat(64)}`, second=course();second.manifest.manifest_id=secondId;second.manifest.title="第二课程";
    const projected=snapshot(false,false,secondId);
    bridge.call.mockImplementation(async (op:string,payload:{course_id?:string})=>{
      if(op==="course_get")return payload.course_id===courseId?old:second;
      if(op==="reading_place_read")return scope;
      if(op==="course_lesson_snapshot_read")return projected;
      throw new Error(op);
    });
    const view=render(<KnowledgeCoursePanel courseId={courseId}/>);
    view.rerender(<KnowledgeCoursePanel courseId={secondId}/>);
    expect(await screen.findByLabelText("课程候选课时")).toHaveTextContent("第二课程");
    resolveOld(course());
    await waitFor(()=>expect(screen.getByLabelText("课程候选课时")).toHaveTextContent("第二课程"));
    expect(bridge.call.mock.calls.filter(([op])=>op==="course_lesson_snapshot_read")).toHaveLength(1);
  });
  it("ignores late generation from a replaced knowledge selection", async () => {
    let finish!:(value:unknown)=>void;
    bridge.call.mockImplementation(async(op:string)=>op==="course_from_knowledge"?new Promise(resolve=>{finish=resolve;}):course());
    const onCreated=vi.fn(), view=render(<KnowledgeCoursePanel knowledgeId="k1" onCourseCreated={onCreated}/>);
    await userEvent.setup().click(screen.getByRole("button",{name:"从当前知识生成课程与课时"}));
    view.rerender(<KnowledgeCoursePanel knowledgeId="k2" onCourseCreated={onCreated}/>);
    finish(created());
    await waitFor(()=>expect(screen.getByRole("button",{name:"从当前知识生成课程与课时"})).toBeEnabled());
    expect(onCreated).not.toHaveBeenCalled();
    expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["course_from_knowledge"]);
    expect(screen.queryByLabelText("课程候选课时")).not.toBeInTheDocument();
  });
  it("returns the Core-created course ID only after identity-checked read and render", async()=>{
    const onCreated=vi.fn();render(<KnowledgeCoursePanel knowledgeId="k1" onCourseCreated={onCreated}/>);
    await userEvent.setup().click(screen.getByRole("button",{name:"从当前知识生成课程与课时"}));
    await waitFor(()=>expect(onCreated).toHaveBeenCalledWith(courseId));
    expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["course_from_knowledge","course_get","reading_place_read","course_lesson_snapshot_save","course_lesson_snapshot_read","knowledge_qualification"]);
    expect(bridge.call).toHaveBeenCalledWith("knowledge_qualification",{id:"k1"});
  });
});


describe("course return through the real learning components (simulated Core)", () => {
  beforeEach(() => { bridge.call.mockReset(); });
  it.each(["generated", "saved", "stale-on-return", "changed-knowledge-on-return"])("returns %s course through focused practice without regenerating or losing drafts", async mode => {
    let stale = false, changedKnowledge = false;
    const assessment = {
      item_key: key, assessment_id: "assessment-1", question: "说明证据", content: "原修订内容",
      knowledge_id: "k1", knowledge_version: "k1", source_id: "s1", anchor_id: "anchor-source"
    };
    setup();
    const original = bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async (op: string, payload: unknown) => {
      if (op === "course_list") return { items: [{ manifest_id: courseId, title: "原课程", stale: false, status: "candidate", human_review_required: true }], next_cursor: null };
      if (op === "teaching_list") return { items: [], next_cursor: null };
      if (op === "search") return { items: [{ knowledge_id: "k1", head: "来源知识" }] };
      if (op === "knowledge_get") return { knowledge_id: "k1", status: "accepted", source_id: "s1", anchor_id: "anchor-source" };
      if (op === "learning_items") return { items: [{ item_key: key }] };
      if (op === "assessment_create" || op === "assessment_get") return assessment;
      if (op === "learning_state") return {
        item_key: key, learner: { assessment, references: [{ knowledge_id: "k1", active: true }] },
        machine: { status: "not_recorded" }
      };
      if (op === "learning_history") return { item_key: key, events: [] };
      if (op === "course_get" && changedKnowledge) { const value = course(); value.bindings[0].knowledge_id = "k2"; value.bindings[0].knowledge_version = "k2"; return value; }
      if (op === "course_lesson_snapshot_read" && stale) return snapshot(false, true);
      if (op === "course_get" && stale) { const value = course(); value.stale = true; value.bindings[0].stale = true; return value; }
      return original(op, payload);
    });
    function Host() {
      const [page, setPage] = useState("07");
      const [item, setItem] = useState<string>();
      return <SpaceView spaceId="learning" uiPageId={page} initialLearningItemKey={item}
        onInspect={() => {}} onNavigate={() => { throw new Error("legacy fallback forbidden"); }}
        onOpenPage={(id, _focus, accepted, current) => {
          if (current && !current()) return false;
          setPage(id); accepted?.(); return true;
        }} onReviewItem={itemKey => { setItem(itemKey); setPage("06"); }} />;
    }
    render(<Host />); const user = userEvent.setup();
    if (mode === "generated") {
      await user.click(screen.getByText("课程工具"));
      await user.click(screen.getByRole("button", { name: "课程来源" }));
      await user.click(screen.getByRole("button", { name: "搜索知识" }));
      await user.click(await screen.findByRole("button", { name: "来源知识" }));
      await user.click(screen.getByRole("button", { name: "从当前知识生成课程与课时" }));
    } else await user.click(await screen.findByRole("button", { name: "原课程" }));
    await screen.findByLabelText("课程候选课时");
    await user.click(screen.getByRole("button", { name: "由课程课时建立学习问题" }));

    const overview = await screen.findByRole("region", { name: "学习路径总览" });
    expect(within(overview).queryByRole("textbox", { name: "本次答案" })).not.toBeInTheDocument();
    await user.click(await within(overview).findByRole("button", { name: "继续练习" }));
    const answer = await screen.findByRole("textbox", { name: "本次答案" });
    await user.type(answer, "独立答案");
    await user.click(screen.getByText("练习方式与草稿"));
    await user.click(screen.getByRole("button", { name: "记录我的讲解" }));
    const handDraft = screen.getByRole("textbox", { name: "内容" });
    await user.type(handDraft, "独立教学草稿");
    await user.click(screen.getByRole("button", { name: "返回练习" }));
    expect(handDraft).not.toBeVisible();
    const beforeReturn = bridge.call.mock.calls.length;
    stale = mode === "stale-on-return"; changedKnowledge = mode === "changed-knowledge-on-return";
    await user.click(screen.getByRole("button", { name: "返回原课程与绑定版本" }));

    if (changedKnowledge) {
      await screen.findByText(/课程未能读取/);
      expect(screen.queryByLabelText("课程候选课时")).not.toBeInTheDocument();
      expect(bridge.call.mock.calls.slice(beforeReturn)).toEqual([["course_get", { course_id: courseId }]]);
    } else {
      const article = await screen.findByLabelText("课程候选课时");
      expect(article).toHaveTextContent("旧版课时正文");
      if (stale) expect(article).toHaveTextContent("历史课程");
      const versions = within(article).getByText("查看绑定版本");
      expect(versions.closest("details")).not.toHaveAttribute("open");
      await user.click(versions);
      expect(versions.closest("details")).toHaveAttribute("open");
      expect(article).toHaveTextContent("sha-source");
      expect(article).toHaveTextContent("绑定知识版本：k1");
      expect(bridge.call.mock.calls.slice(beforeReturn)).toEqual([
        ["course_get", { course_id: courseId }],
        ["reading_place_read", {}], readCall,
        ["knowledge_qualification", { id: "k1" }]
      ]);
    }
    await user.click(screen.getByRole("button", { name: "关闭课程并继续编辑" }));
    expect(screen.queryByLabelText("原课程与绑定版本")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "本次答案" })).toBe(answer);
    expect(answer).toHaveValue("独立答案");
    expect(handDraft).toHaveValue("独立教学草稿");
    expect(bridge.call.mock.calls.filter(([op]) => op === "course_from_knowledge")).toHaveLength(mode === "generated" ? 1 : 0);
    expect(bridge.call.mock.calls.filter(([op]) => op === "assessment_create")).toHaveLength(1);
    expect(bridge.call.mock.calls.slice(beforeReturn).some(([op]) => ["course_from_knowledge", "assessment_create", "learning_reference", "learning_review", "teaching_create"].includes(op))).toBe(false);
    expect(bridge.call.mock.calls.some(([op]) => op === "learning_review")).toBe(false);
  });
  it("refuses a returned course whose lesson differs from the learning item pin", async () => {
    setup(); render(<KnowledgeCoursePanel courseId={courseId} expectedItemKey={`course:${courseId}:artifact:other`} />);
    await screen.findByText(/课程未能读取/);
    expect(bridge.call.mock.calls.map(([op]) => op)).toEqual(["course_get"]);
    expect(screen.queryByLabelText("课程候选课时")).not.toBeInTheDocument();
  });
});

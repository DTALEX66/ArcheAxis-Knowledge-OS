import { fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { useDiagnosticState } from "../presentation/diagnostics";
import { courseActivity } from "../presentation/importedCourseAttempts";
import { beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import type { DocumentDto } from "../api/generated/core-contract";
import { sceneView, readSceneCandidate, ScenePosition, whiteboardAt } from "../presentation/openMaicSceneReader";
import { OpenMaicScenePanel } from "../components/OpenMaicScenePanel";
import { CanonicalLearningJourneySpace } from "../spaces/CanonicalLearningJourneySpace";
import { PersonalAssetVisit, type ResourceLanding } from "../presentation/personalAssetVisit";
import { CanonicalLibrarySpace } from "../spaces/CanonicalLibrarySpace";
// Preload the real lazy editor in collection; this test measures the classroom journey, not Vite cold transforms.
import "../components/DocumentEditor";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { sha256 } from "../presentation/exchangeProof";
import { openMaic13Fixture } from "../test/fixtures/openmaicV2";
import { readRepositoryFixture } from "../test/repositoryFixture";

const officialInteractiveSource = readRepositoryFixture("openMaicInteractive");

const bridge = vi.hoisted(() => ({ call: vi.fn() }));
const working = vi.hoisted(() => ({ pendingMaterial: null as null | {document_id:string;version:number;content_sha256:string}, status: "ready", server: { workspace_id: "workspace_1", restore_epoch: "epoch_1", recovery_requires_confirmation: false } }));
vi.mock("../api/core", () => ({
  coreCommand: bridge.call,
  async readInitialScenePosition(document_id: string) {
    try { return await bridge.call("document_get", { document_id }); }
    catch (e) { if (e instanceof ApiError && e.status === 404 && e.message === "missing") return null; throw e; }
  },
}));
vi.mock("../presentation/useCoreWorkingState", async importOriginal => ({
  ...await importOriginal<typeof import("../presentation/useCoreWorkingState")>(),
  useOptionalCoreWorkingState: () => ({ status: working.status, server: working.server, state: working.pendingMaterial ? {pending_openmaic:{material:working.pendingMaterial}} : {} }),
}));
const source = { document_id: "material_1", version: 1, content_sha256: "c".repeat(64) };
const makeDoc = (id: string, version: number, editor: unknown): DocumentDto => ({ document_id: id, version, content_sha256: String(version).repeat(64),
  title: "候选课件", editor_json: editor, text_projection: "候选课件", blocks: [], source_id: null, source_revision: null });
function fixture() {
  const scene = { ...openMaic13Fixture().scenes[0], actions: [
    { id: "a1", type: "speech", text: "先区分来源和证据" }, { id: "a2", type: "spotlight", elementId: "text1" },
    { id: "a3", type: "laser", elementId: "text1" }, { id: "a4", type: "wb_open" },
  ] };
  const renderReport = { schema: "archeaxis.openmaic-scene-render/v1", scene_type: "slide", renderer: "openmaic-canvas-text", playable: true };
  const saved = { schema: "archeaxis.openmaic-scene-document/v2", human_review_required: true, rendering_authorized: false,
    request_frame: JSON.stringify({ source }), render: renderReport,
    worker_document: { status: "CANDIDATE", human_review_required: true, active_content_executed: false, rendering_authorized: false, scene } };
  const doc = makeDoc("scene_1", 1, { type: "doc", attrs: { archeaxis_openmaic_scene_candidate: saved }, content: [] });
  const row = { document_id: doc.document_id, document_version: doc.version, document_content_sha256: doc.content_sha256,
    status: "recorded", contract_version: saved.schema, scene_type: "slide", renderer: renderReport.renderer, playability: "playable" };
  const pack = { schema: "archeaxis.openmaic-course-package-projection/v1", document_count: 1, renderer_executed: false,
    rendering_authorized: false, human_review_required: true, scenes: [row] };
  return { doc, row, saved, scene, pack };
}
function sliderFixture(format: "original" | "normalized" | "changed" = "normalized") {
  const original = officialInteractiveSource.replaceAll("\r\n", "\n").split("const INTERACTIVE_HTML = `")[1].split("`;")[0];
  const normalized = original.replace(/^<!doctype html>/, "");
  const html = format === "original" ? original : format === "normalized" ? normalized : normalized.replace("value=\"1\"", "value=\"2\"");
  const f = fixture(), content = { widgetType: "diagram", html }, stageId = "slider_stage", sceneId = "slider_scene";
  Object.assign(f.scene, { id: sceneId, stageId, type: "interactive", content: { ...content, type: "interactive" }, actions: [] });
  Object.assign(f.saved.render, { scene_type: "interactive", playable: false, renderer: null });
  Object.assign(f.row, { scene_type: "interactive", playability: "not_playable", renderer: null });
  const worker = Object.assign(f.saved.worker_document, { source, provider: "openmaic", provider_version: "1.3.0" });
  f.saved.request_frame = JSON.stringify({
    schema: "archeaxis.openmaic-scene-build/v1", source, scene_id: sceneId, stage_id: stageId, content, actions: [],
  });
  return { ...f, worker };
}

function serveSlider(f: Pick<ReturnType<typeof fixture>, "doc" | "pack">, material: "current" | "historical" | "missing" = "current") {
  const pinnedMaterial = { ...makeDoc(source.document_id, 1, {}), content_sha256: source.content_sha256 };
  bridge.call.mockImplementation(async (op, p) => {
    if (op === "documents_list") return { documents: [f.doc], next_cursor: null };
    if (op === "course_openmaic_package_projection") return f.pack;
    if (op === "document_version" && p.document_id === f.doc.document_id) return f.doc;
    if (op === "document_version" && p.document_id === source.document_id && p.version === source.version && material !== "missing") return pinnedMaterial;
    if (op === "document_get" && p.document_id === source.document_id) return material === "current" ? pinnedMaterial : makeDoc(source.document_id, 2, {});
    throw new ApiError(404, "missing");
  });
}


it("makes the exact source available even when a generated slide still points to the current version", async () => {
  const f=fixture();
  Object.assign(f.saved,{derived_metadata:{schema:"archeaxis.openmaic-slide-candidate/v1",provider:"openmaic"}});
  serveSlider(f);
  render(<OpenMaicScenePanel />);
  fireEvent.click(screen.getByRole("button",{name:"浏览课件"}));
  fireEvent.click(await screen.findByRole("button",{name:"打开场景 候选课件"}));
  const page = await screen.findByRole("article",{name:"固定版本课件"});
  expect(page).toHaveTextContent("绑定材料仍为当前版本");
  expect(page).toHaveTextContent("本页按大纲生成");
  bridge.call.mockClear();
  fireEvent.click(within(page).getByRole("button",{name:"查看固定材料"}));
  expect(await within(page).findByRole("region",{name:"课件固定材料"})).toHaveTextContent("材料版本 1");
  expect(bridge.call.mock.calls).toEqual([["document_version",{document_id:source.document_id,version:source.version}]]);
});

function generatedQuizProbe(caseName: string, actionsStage?:unknown) {
  const f = fixture();
  const question: Record<string,unknown> = { id:"quiz", type:"single", question:"选一项",
    options:[{value:"A",label:"甲"},{value:"B",label:"乙"}], answer:["A"],hasAnswer:true };
  if (caseName === "oneOption") question.options = [{value:"A", label:"甲"}];
  if (caseName === "zero") question.points = 0;
  if (caseName === "alias") question.correct_answer = ["A"];
  if (caseName === "label") question.correctAnswer = "甲";
  if (caseName === "conflict") question.correctAnswer = "B";
  if (caseName === "ambiguous") {
    question.correctAnswer = "A";
    question.options = [{value:"A",label:"甲"},{value:"B",label:"A"}];
  }
  if (caseName === "both") Object.assign(question,{correctAnswer:"A",correct_answer:["A"]});
  if (caseName === "other") question.correctAnswer = "A";
  const questions = caseName === "extra" ? [question,{...question,id:"quiz_2"}] : [question];
  const render = {...f.saved.render,renderer:"openmaic-quiz-objective",scene_type:"quiz"};
  const saved = {...f.saved,render,
    derived_metadata:{schema:"archeaxis.openmaic-quiz-candidate/v1",outline_type:"quiz",provider:"openmaic",
      provider_version:caseName === "other" ? "unknown" : "1.3.0",generation_version:"0.3.28",
      ...(actionsStage===undefined?{}:{actions_stage:actionsStage}),
      replay:{status:"CANDIDATE",question_count:questions.length,
        transformations:caseName === "extra" ? ["QUESTION_COUNT_DIFFERS_FROM_REQUEST"] : []}},
    worker_document:{...f.saved.worker_document,scene:{type:"quiz",title:"合成测验",order:2,actions:[],content:{type:"quiz",questions}}}};
  const doc = {...makeDoc("scene_quiz",1,{type:"doc",attrs:{archeaxis_openmaic_scene_candidate:saved},content:[]}),title:"合成测验"};
  const row = {...f.row,document_id:doc.document_id,renderer:render.renderer,scene_type:"quiz"};
  return {doc,row,question};
}

it.each(["alias","label"])("SYNTHETIC fixed quiz reconciles %s without changing the attempt identity",async name=>{
  const {doc,row,question}=generatedQuizProbe(name);
  const before=structuredClone(question);
  const view=sceneView(doc,row);
  expect(view.fallback).toBeUndefined();
  expect(view.questions[0]).toBe(question);
  expect(view.questions[0]).toEqual(before);
  expect((await courseActivity(doc,2,view.questions[0])).question.question_version)
    .toBe(await sha256(new TextEncoder().encode(JSON.stringify(["openmaic-question-content/v1",before]))));
});

it.each(["conflict","ambiguous","both","other","oneOption","zero"])("SYNTHETIC fixed quiz still rejects %s",name=>{
  const {doc,row}=generatedQuizProbe(name);
  const view=sceneView(doc,row);
  expect(view.fallback).toContain("不能完整读取");
  expect(view.questions).toEqual([]);
});

it.each(["NO_FINAL_ANSWER","MODEL_TIMEOUT","MODEL_UNAVAILABLE","NOT_ADMITTED","CANDIDATE","legacy"])(
 "SYNTHETIC quiz narration result stays separate from saved questions: %s",status=>{
  const stage={schema:"archeaxis.openmaic-quiz-actions-record/v1",status,reason:"private text",action_count:0};
  const {doc,row}=generatedQuizProbe("single",status==="legacy"?undefined:stage);
  const view=sceneView(doc,row);
  expect(view.questions).toHaveLength(1);
  if(status==="legacy"||status==="CANDIDATE")expect(view.narrationWarning).toBeUndefined();
  else {
    expect(view.narrationWarning).toContain("测验已保存");
    expect(view.narrationWarning).not.toContain("private text");
    if(status==="MODEL_TIMEOUT")expect(view.narrationWarning).toContain("超时");
    if(status==="NO_FINAL_ANSWER")expect(view.narrationWarning).toContain("未返回最终内容");
  }
 });

it("keeps pinned reading position actions before potentially long quiz content",async()=>{
 const {doc,row}=generatedQuizProbe("extra");
 serveSlider({doc,pack:{...fixture().pack,scenes:[row]}});
 render(<OpenMaicScenePanel/>);
 fireEvent.click(screen.getByRole("button",{name:"浏览课件"}));
 fireEvent.click(await screen.findByRole("button",{name:"打开场景 合成测验"}));
 const form=await screen.findByRole("group",{name:"课件作答"});
 const save=screen.getByRole("button",{name:"保存阅读位置"});
 expect(save.compareDocumentPosition(form)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(screen.getByRole("button",{name:"读取已保存位置"}).compareDocumentPosition(form)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(screen.getByRole("button",{name:"打开伴学"}).compareDocumentPosition(form)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
it("SYNTHETIC fixed quiz preserves both questions and reports an explicit question-count warning",async()=>{
  const {doc,row}=generatedQuizProbe("extra",{schema:"archeaxis.openmaic-quiz-actions-record/v1",status:"NO_FINAL_ANSWER",reason:"REASONING_ONLY",action_count:0});
  const view=sceneView(doc,row);
  expect(view.questions).toHaveLength(2);
  const pack={...fixture().pack,scenes:[row]};
  serveSlider({doc,pack});
  render(<OpenMaicScenePanel/>);
  fireEvent.click(screen.getByRole("button",{name:"浏览课件"}));
  fireEvent.click(await screen.findByRole("button",{name:"打开场景 合成测验"}));
  expect(await screen.findByText("题数或题型与大纲不符，请先核对。")).toBeVisible();
  expect(screen.getByText(/测验已保存.*未返回最终内容/)).toBeVisible();
  expect(screen.queryByText("此场景没有讲解步骤。")).toBeNull();
});

it.each(["oneOption","zero","transport"])("SYNTHETIC fixed quiz failed switch should not discard the previous fixed lesson (%s)",async name=>{
 const old=fixture(), next=generatedQuizProbe(name==="transport"?"single":name);
 serveSlider(old);
 const serve=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation(async(op,p={})=>{
  if(op==="documents_list")return {documents:[old.doc,next.doc],next_cursor:null};
  if(op==="course_openmaic_package_projection")return {...old.pack,document_count:p.body.document_ids.length,
   scenes:p.body.document_ids.map((id:string)=>id===next.doc.document_id?next.row:old.row)};
  if(op==="document_version"&&p.document_id===next.doc.document_id){
   if(name==="transport")throw new ApiError(503,"synthetic lost");
   return next.doc;
  }
  return serve(op,p);
 });
 render(<OpenMaicScenePanel/>);
 fireEvent.click(screen.getByRole("button",{name:"浏览课件"}));
 fireEvent.click(await screen.findByRole("button",{name:"打开场景 候选课件"}));
 const current=await screen.findByRole("article",{name:"固定版本课件"});
 expect(current).toHaveTextContent(old.scene.title);
 const button=screen.getByRole("button",{name:"打开场景 合成测验"});
 await waitFor(()=>expect(button).toBeEnabled());
 fireEvent.click(button);
 await waitFor(()=>expect(bridge.call).toHaveBeenCalledWith("document_version",{document_id:next.doc.document_id,version:1}));
 await waitFor(()=>expect(button).toBeEnabled());
 if(name!=="transport")expect(screen.getByText("新测验无法完整读取，已保留当前课件。")).toBeVisible();
 expect(screen.getByRole("article",{name:"固定版本课件"})).toHaveTextContent(old.scene.title);
 expect(screen.getByRole("button",{name:"打开场景 候选课件"})).toHaveAttribute("aria-current","page");
});

it("keeps the scene primary and opens the companion only on request, with Escape returning focus", async () => {
  const f = fixture();
  serveSlider(f, "historical");
  render(<OpenMaicScenePanel />);
  expect(screen.getByText("点击“浏览课件”查看已保存的课程。")).toBeVisible();
  expect(screen.queryByText("点击“浏览课件”查找课件。")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
  expect(await screen.findByRole("article", { name: "固定版本课件" })).toHaveTextContent("绑定历史材料，未自动改用新版");
  expect(screen.queryByText("点击“浏览课件”查看已保存的课程。")).not.toBeInTheDocument();
  const toggle = screen.getByRole("button", { name: "打开伴学" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("complementary", { name: "伴学助手" })).toBeNull();
  fireEvent.click(toggle);
  const panel = screen.getByRole("complementary", { name: "伴学助手" });
  expect(toggle).toHaveAttribute("aria-controls", panel.id);
  const material = within(panel).getByRole("button", { name: "打开固定材料与练习" });
  material.focus();
  fireEvent.keyDown(material, { key: "Escape" });
  expect(toggle).toHaveFocus();
  expect(panel).not.toBeVisible();
  expect(bridge.call.mock.calls.some(([op]) => /^(learning_|document_draft|document_create)/.test(op))).toBe(false);
});

it.each(["verified", "mismatched"] as const)("keeps slide text usable with a %s fixed PNG", async result => {
  const f = fixture();
  const content_base64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7X8AAAAASUVORK5CYII=";
  const sha = await sha256(Uint8Array.from(atob(content_base64), char => char.charCodeAt(0)));
  const source_id = "src_fixed_picture";
  const src = "https://unused.example.org/donor.png";
  const image = { type: "image", id: "local-image", left: 25, top: 50, width: 320, height: 180, rotate: 15,
    src, fixedRatio: true, source_reference: { kind: "source", source_id, sha256: sha } };
  const { content } = f.scene;
  if (!("canvas" in content)) throw new Error("expected slide test fixture");
  Object.assign(content.canvas, { elements: [...content.canvas.elements, image] });
  f.saved.render.renderer = f.row.renderer = "openmaic-canvas-static";
  serveSlider(f);
  const read = bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async (op, payload) => op === "source_original"
    ? { source_id, sha256: result === "verified" ? sha : "0".repeat(64), name: "fixed.png", media_type: "image/png", content_base64 }
    : read(op, payload));
  const createObjectURL = vi.fn(() => "blob:fixed-png"), revokeObjectURL = vi.fn();
  vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }));
  try {
    const { unmount, container } = render(<OpenMaicScenePanel />);
    fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
    fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
    expect(await screen.findByText("核对原件 & 来源")).toBeVisible();
    if (result === "verified") {
      const rendered = await screen.findByRole("img", { name: "课件中的本地图片" });
      expect(rendered).toHaveAttribute("src", "blob:fixed-png");
      expect(rendered.parentElement).toHaveStyle({ left: "2.5%", width: "32%", transform: "rotate(15deg)" });
      expect(createObjectURL).toHaveBeenCalledOnce();
      expect(createObjectURL).toHaveBeenCalledWith(expect.objectContaining({ type: "image/png" }));
      unmount();
      expect(revokeObjectURL).toHaveBeenCalledOnce();
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:fixed-png");
    } else {
      expect(await screen.findByText("本地图片不可用")).toBeVisible();
      expect(createObjectURL).not.toHaveBeenCalled();
      expect(screen.queryByRole("img")).toBeNull();
    }
    expect(container.querySelector(`[src="${src}"]`)).toBeNull();
    expect(bridge.call.mock.calls).toContainEqual(["source_original", { source_id }]);
  } finally { vi.unstubAllGlobals(); }
});

it.each(["ended", "exit", "failed"] as const)("handles %s of user-started fixed video playback", async outcome => {
  const f = fixture(), { content } = f.scene;
  if (!("canvas" in content)) throw new Error("expected slide fixture");
  // Only the ftyp header is needed here. Decoder readiness and playback events are driven explicitly.
  const bytes = Uint8Array.of(0, 0, 0, 16, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0);
  const sha = await sha256(bytes), source_id = "src_fixed_video";
  const src = "https://unused.example.org/donor.mp4";
  const videoElement = { type: "video", id: "fixed-video", left: 25, top: 50, width: 320, height: 180, rotate: 0,
    src, autoplay: false, ext: "mp4", source_reference: { kind: "source", source_id, sha256: sha } };
  const actions = [
    { id: "video-step", type: "play_video", elementId: "fixed-video" },
    { id: "speech-step", type: "speech", text: "视频观察已结束。" },
    { id: "unknown-target", type: "play_video", elementId: "text1" },
  ];
  Object.assign(content.canvas, { elements: [...content.canvas.elements, videoElement] });
  Object.assign(f.scene, { actions });
  f.saved.render.renderer = f.row.renderer = "openmaic-canvas-static";
  expect(sceneView(f.doc, f.row).steps.map(step => step.kind)).toEqual(["video", "speech", "unsupported"]);
  serveSlider(f);
  const read = bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async (op, payload) => op === "source_original"
    ? { source_id, sha256: sha, name: "fixed.mp4", media_type: "video/mp4", content_base64: btoa(String.fromCharCode(...bytes)) }
    : read(op, payload));
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async () => {
    if (outcome === "failed") throw new Error("decode error");
  });
  const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const createObjectURL = vi.fn(() => "blob:fixed-mp4"), revokeObjectURL = vi.fn();
  vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }));
  try {
    const { unmount, container } = render(<OpenMaicScenePanel />);
    fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
    fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
    const video = await screen.findByLabelText<HTMLVideoElement>("课件中的本地视频");
    const start = screen.getByRole("button", { name: "播放本地视频" });
    const next = screen.getByRole("button", { name: "下一步讲解" });
    expect(start).toBeDisabled();
    expect(next).toBeDisabled();
    expect(play).not.toHaveBeenCalled();
    expect(video).toHaveAttribute("src", "blob:fixed-mp4");
    expect(video.hasAttribute("autoplay")).toBe(false);
    expect(container.querySelector(`[src="${src}"]`)).toBeNull();
    expect(createObjectURL).toHaveBeenCalledWith(expect.objectContaining({ type: "video/mp4" }));
    expect(bridge.call.mock.calls).toContainEqual(["source_original", { source_id }]);
    let ended = false;
    Object.defineProperties(video, {
      readyState: { value: HTMLMediaElement.HAVE_FUTURE_DATA },
      paused: { get: () => !play.mock.calls.length || ended },
      ended: { get: () => ended },
    });
    fireEvent.canPlay(video);
    fireEvent.ended(video);
    expect(next).toBeDisabled();
    expect(start).toBeEnabled();
    fireEvent.click(start);
    expect(play).toHaveBeenCalledOnce();
    if (outcome === "ended") {
      ended = true;
      fireEvent.ended(video);
      expect(await screen.findByText("本地视频已播放完毕。")).toBeVisible();
    } else {
      if (outcome === "failed") {
        expect(await screen.findByText("本地视频不可用")).toBeVisible();
        expect(next).toBeDisabled();
      }
      fireEvent.click(screen.getByRole("button", { name: outcome === "exit" ? "退出本次视频播放" : "跳过本次视频" }));
      fireEvent.ended(video);
      expect(await screen.findByText("本次视频未完成播放。")).toBeVisible();
      expect(screen.queryByText("本地视频已播放完毕。")).toBeNull();
      expect(pause).toHaveBeenCalledOnce();
    }
    expect(screen.getByText("核对原件 & 来源")).toBeVisible();
    expect(next).toBeEnabled();
    fireEvent.click(next);
    expect(await screen.findByText("视频观察已结束。")).toBeVisible();
    unmount();
    expect(revokeObjectURL).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:fixed-mp4");
  } finally {
    play.mockRestore();
    pause.mockRestore();
    vi.unstubAllGlobals();
  }
});

const graph = { type: "diagram", diagramType: "hierarchy", nodes: [
  { id: "root", label: "System", position: { x: 140, y: 40 } },
  { id: "branch", label: "Branch", position: { x: 140, y: 160 }, details: "One subsystem." },
], edges: [{ id: "contains", from: "root", to: "branch", label: "Contains" }], revealOrder: ["root", "branch"] };
const graphScript = (value: unknown) => `<script type="application/json" id="widget-config">${JSON.stringify(value)}</script>`;
function diagramFixture(html: string, actions: unknown[] = []) {
  const f = sliderFixture();
  const frame = JSON.parse(f.saved.request_frame);
  frame.content.html = html;
  frame.actions = actions;
  f.saved.request_frame = JSON.stringify(frame);
  Object.assign(f.scene, { content: { ...frame.content, type: "interactive" }, actions });
  return f;
}

it("opens the fixed PBL project and prepares a local L0 document without submitting a teaching record", async () => {
  const f = sliderFixture();
  const frame = JSON.parse(f.saved.request_frame);
  const projectV2 = { title: "项目练习", description: "先核对固定材料", learningObjective: "自己说明来源差异",
    roles: [{ systemPrompt: "不应投影的角色指令" }], milestones: [
      { id: "report", title: "写下发现", order: 1, microtasks: [] },
      { id: "compare", title: "比较资料", order: 0, microtasks: [{ id: "read", title: "记录关键差异", order: 0 }] },
    ] };
  f.saved.request_frame = JSON.stringify({ ...frame, content: { projectV2 } });
  Object.assign(f.scene, { type: "pbl", content: { type: "pbl", projectV2 } });
  Object.assign(f.saved.render, { scene_type: "pbl" });
  Object.assign(f.row, { scene_type: "pbl" });
  serveSlider(f, "historical");
  const read = bridge.call.getMockImplementation()!;
  let prepared: DocumentDto | undefined;
  bridge.call.mockImplementation(async (op, p) => {
    if (op === "document_create") {
      const id = await documentRequestIdentity(p.body.create_request_id);
      prepared = { ...makeDoc(id, 1, p.body.editor_json), title: p.body.title };
      return prepared;
    }
    if (op === "document_version" && prepared && p.document_id === prepared.document_id && p.version === 1) return prepared;
    return read(op, p);
  });
  const onOpenPractice = vi.fn();
  render(<OpenMaicScenePanel onOpenPractice={onOpenPractice} />);
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
  const project = await screen.findByRole("region", { name: "项目实践" });
  expect(within(project).getByRole("heading", {level:4})).toBeVisible();
  expect(project).toHaveTextContent(/比较资料.*记录关键差异.*写下发现/);
  expect(project).not.toHaveTextContent("不应投影的角色指令");
  expect(bridge.call.mock.calls).toContainEqual(["document_version", { document_id: source.document_id, version: 1 }]);
  fireEvent.click(within(project).getByRole("button", { name: "为「比较资料」保存实践准备正文" }));
  fireEvent.click(await within(project).findByRole("button", { name: "前往学习目标与资料" }));
  expect(onOpenPractice).toHaveBeenCalledTimes(1);
  expect(onOpenPractice).toHaveBeenCalledWith({
    document_id: prepared?.document_id, version: 1, content_sha256: prepared?.content_sha256,
  });
  expect(prepared?.title).toBe("外部实践准备 · 比较资料");
  expect(prepared?.editor_json).toMatchObject({ attrs: { archeaxis_pbl_practice_preparation: {
    schema: "archeaxis.pbl-practice-preparation/v1", milestone_id: "compare", material: source,
    scene: { document_id: f.doc.document_id, version: f.doc.version, content_sha256: f.doc.content_sha256 },
  } } });
  expect(bridge.call.mock.calls.some(([op]) => op === "teaching_create")).toBe(false);
});

it("replays saved diagram actions with node IDs, safe annotations and rewind", async () => {
  serveSlider(diagramFixture(graphScript(graph), [
    { id: "reveal", type: "widget_reveal", target: "#branch" },
    { id: "focus", type: "widget_highlight", target: "branch" },
    { id: "annotate", type: "widget_annotation", target: "branch", content: "<b>check</b>" },
    { id: "unknown", type: "widget_highlight", target: "#branch > p" },
  ]));
  render(<OpenMaicScenePanel />);
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开本地交互预览" }));
  const next = () => fireEvent.click(screen.getByRole("button", { name: "下一个图表动作" }));
  const back = () => fireEvent.click(screen.getByRole("button", { name: "上一个图表动作" }));
  expect(screen.queryByRole("button", { name: "Branch" })).toBeNull();
  next();
  expect(screen.getByText("System → Branch（Contains）")).toBeVisible();
  next();
  expect(screen.getByRole("button", { name: "Branch" })).toHaveAttribute("aria-description", "讲解已高亮");
  next();
  expect(screen.getByRole("list", { name: "已显示节点" })).toHaveTextContent("<b>check</b>");
  expect(screen.getByRole("region", { name: "结构化图表" }).querySelector("b")).toBeNull();
  next();
  expect(screen.getByText("此动作没有可用于图表的目标或内容。")).toBeVisible();
  back(); back();
  expect(screen.getByRole("list", { name: "已显示节点" })).not.toHaveTextContent("<b>check</b>");
  back(); back();
  expect(screen.queryByRole("button", { name: "Branch" })).toBeNull();
});

it("applies saved diagram node state without revealing nodes and restores state when rewinding", async () => {
  serveSlider(diagramFixture(graphScript(graph), [
    { id: "first", type: "widget_setState", state: { root: false, branch: true } },
    { id: "reveal", type: "widget_reveal", target: "branch" },
    { id: "second", type: "widget_setState", state: { root: true }, content: "回到主节点" },
    { id: "unknown", type: "widget_setState", state: { root: false, missing: true } },
    { id: "invalid", type: "widget_setState", state: { root: "false" } },
  ]));
  render(<OpenMaicScenePanel />);
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开本地交互预览" }));
  const next = () => fireEvent.click(screen.getByRole("button", { name: "下一个图表动作" }));
  const back = () => fireEvent.click(screen.getByRole("button", { name: "上一个图表动作" }));
  const node = (label: string) => within(screen.getByRole("img", { name: "图表节点与连线" })).getByText(label).parentElement;
  next();
  expect(node("System")).toHaveAttribute("opacity", "0.35");
  expect(screen.queryByRole("button", { name: "Branch" })).toBeNull();
  next();
  expect(node("Branch")).toHaveAttribute("data-active", "true");
  expect(screen.getByRole("button", { name: "Branch" })).toHaveAttribute("aria-description", "节点已激活");
  fireEvent.click(screen.getByRole("button", { name: "Branch" }));
  expect(screen.getByText("One subsystem.")).toBeVisible();
  next();
  expect(node("System")).toHaveAttribute("opacity", "1");
  expect(screen.getByText("回到主节点")).toBeVisible();
  next(); next();
  expect(screen.getByText("此动作没有可用于图表的目标或内容。")).toBeVisible();
  expect(node("System")).toHaveAttribute("data-active", "true");
  back(); back(); back();
  expect(node("System")).toHaveAttribute("data-active", "false");
  expect(node("Branch")).toHaveAttribute("opacity", "1");
  back(); back();
  expect(node("System")).not.toHaveAttribute("opacity");
  expect(screen.queryByRole("button", { name: "Branch" })).toBeNull();
});

const donorGraph = { nodes: [{ id: "root", label: "System" },
  { id: "branch", label: "Branch", details: "One subsystem." }],
  edges: [{ from: "root", to: "branch", label: "Contains" }],
  revealOrder: graph.revealOrder };
const compactGraph = { ...donorGraph, nodes: [{ ...donorGraph.nodes[0], details: "" }, donorGraph.nodes[1]] };

it.each([[
  "strict HTML configuration", graphScript(graph), "contains", "System → Branch（Contains）",
], [
  "frozen SVG donor configuration", `<svg>${graphScript(donorGraph)}</svg>`, "donor-edge-1", "System → Branch（Contains）",
], [
  "compact configuration directly after SVG", `<svg></svg>${graphScript(compactGraph)}`, "donor-edge-1", "System → Branch（Contains）",
], [
  "generated SVG configuration with an empty optional edge label",
  `<html><body><svg></svg>${graphScript({ ...compactGraph, edges: [{ ...compactGraph.edges[0], label: "" }] })}</body></html>`,
  "donor-edge-1", "System → Branch",
]])("renders %s with step and detail controls, leaving HTML inert", async (_name, config, edgeId, edgeText) => {
  const f = diagramFixture(`<img src="https://example.invalid/image">${config}<script>throw 'must stay inert'</script>`);
  serveSlider(f);
  expect((await readSceneCandidate(f.doc.document_id)).diagram?.edges.map(edge => edge.id)).toEqual([edgeId]);
  render(<OpenMaicScenePanel />);
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
  expect(screen.queryByRole("img", { name: "图表节点与连线" })).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "打开本地交互预览" }));
  expect(screen.getByRole("img", { name: "图表节点与连线" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Branch" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "显示下一个节点" }));
  fireEvent.click(screen.getByRole("button", { name: "Branch" }));
  expect(screen.getByText("One subsystem.")).toBeVisible();
  expect(screen.getByText(edgeText)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "收起上一个节点" }));
  expect(screen.queryByText("One subsystem.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "显示下一个节点" }));
  fireEvent.click(screen.getByRole("button", { name: "关闭本地交互预览" }));
  fireEvent.click(screen.getByRole("button", { name: "打开本地交互预览" }));
  expect(screen.queryByRole("button", { name: "Branch" })).toBeNull();
  expect(document.querySelector("img[src], iframe, script")).toBeNull();
});

it("restores the saved diagram action after reopening the pinned scene", async () => {
  const f = diagramFixture(graphScript(graph), [
    { id: "reveal", type: "widget_reveal", target: "branch" },
    { id: "focus", type: "widget_highlight", target: "branch" },
  ]);
  serveSlider(f);
  const record = await ScenePosition.open(await readSceneCandidate(f.doc.document_id), "workspace_1");
  const read = bridge.call.getMockImplementation()!;
  let stored: DocumentDto | undefined;
  bridge.call.mockImplementation(async (op, p) => {
    if (op === "document_create") {
      expect(p.body.create_request_id).toBe(record.requestId);
      stored = makeDoc(record.documentId, 1, p.body.editor_json);
      return structuredClone(stored);
    }
    if (op === "document_get" && p.document_id === record.documentId && stored) return structuredClone(stored);
    return read(op, p);
  });
  async function open() {
    const view = render(<OpenMaicScenePanel />);
    fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
    fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
    await screen.findByText(stored ? "已打开固定场景版本与保存的阅读位置。" : "已打开固定版本课件，尚未保存阅读位置。");
    fireEvent.click(screen.getByRole("button", { name: "打开本地交互预览" }));
    return view;
  }
  const initial = await open();
  fireEvent.click(screen.getByRole("button", { name: "下一个图表动作" }));
  fireEvent.click(screen.getByRole("button", { name: "下一个图表动作" }));
  expect(screen.getByRole("button", { name: "打开场景 候选课件" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "保存阅读位置" }));
  await screen.findByText("阅读位置已保存并读回；未记录成绩或掌握。");
  expect(stored?.editor_json).toMatchObject({ attrs: { archeaxis_scene_position: { step: 2, learning_evidence: "NONE" } } });
  initial.unmount();

  await open();
  expect(screen.getByRole("button", { name: "Branch" })).toHaveAttribute("aria-description", "讲解已高亮");
  fireEvent.click(screen.getByRole("button", { name: "上一个图表动作" }));
  expect(screen.getByRole("button", { name: "Branch" })).not.toHaveAttribute("aria-description");
  expect(bridge.call.mock.calls.filter(([op]) => op === "document_create" || op === "document_draft")).toHaveLength(1);
});

it("keeps a saved diagram inert with duplicate JSON, unresolved edges, or a missing pinned source", async () => {
  for (const [html, material] of [
    [graphScript(graph).repeat(2), "current"],
    [graphScript({ ...graph, edges: [{ id: "missing", from: "root", to: "unknown" }] }), "current"],
    [graphScript(donorGraph), "current"],
    [`<svg></svg><p></p>${graphScript(compactGraph)}`, "current"],
    [`<div><svg></svg>${graphScript(compactGraph)}</div>`, "current"],
    [`<svg></svg>${graphScript({ ...compactGraph, diagramType: "unsupported" })}`, "current"],
    [`<svg></svg>${graphScript({ ...compactGraph, edges: [graph.edges[0], ...compactGraph.edges] })}`, "current"],
    [`<svg></svg>${graphScript(compactGraph).replace("<script ", '<script src="ignored" ')}`, "current"],
    [`<svg>${graphScript({ ...donorGraph, diagramType: "unsupported" })}</svg>`, "current"],
    [`<svg>${graphScript({ ...donorGraph, edges: [graph.edges[0], ...donorGraph.edges] })}</svg>`, "current"],
    [`<svg><g>${graphScript(donorGraph)}</g></svg>`, "current"],
    [`<svg>${graphScript(donorGraph).replace("<script ", '<script xlink:href="ignored" ')}</svg>`, "current"],
    [graphScript(graph), "missing"],
  ] as const) {
    const f = diagramFixture(html);
    serveSlider(f, material);
    const view = await readSceneCandidate(f.doc.document_id);
    expect(view.diagram).toBeUndefined();
    expect(view.fallback).toContain("尚无受支持");
  }
});

beforeEach(() => {
  bridge.call.mockReset();
  working.status = "ready";
  working.pendingMaterial = null;
  working.server.recovery_requires_confirmation = false;
  working.server.restore_epoch = "epoch_1";
});

it("replays the donor whiteboard code line operations and restores the earlier text on rewind", () => {
  const f = fixture();
  Object.assign(f.scene, { actions: [
    { id: "draw", type: "wb_draw_code", elementId: "example", language: "text", code: "alpha\nbeta\ngamma", x: 70, y: 50 },
    { id: "add", type: "wb_edit_code", elementId: "example", operation: "insert_after", lineId: "L1", content: "added", newLineIds: ["added"] },
    { id: "before", type: "wb_edit_code", elementId: "example", operation: "insert_before", lineId: "L3", content: "<b>literal</b>", newLineIds: ["literal"] },
    { id: "replace", type: "wb_edit_code", elementId: "example", operation: "replace_lines", lineIds: ["added", "L2"], content: "changed" },
    { id: "remove", type: "wb_edit_code", elementId: "example", operation: "delete_lines", lineIds: ["literal", "L3"] },
    { id: "missing", type: "wb_edit_code", elementId: "example", operation: "insert_after", lineId: "unavailable", content: "ignored" },
  ] });
  const view = sceneView(f.doc, f.row);
  const contents = (step: number) => {
    const block = whiteboardAt(view.steps, step)?.[0];
    return block?.kind === "code" ? block.lines.map(line => line.content) : undefined;
  };
  expect(contents(5)).toEqual(["alpha", "changed"]);
  expect(contents(2)).toEqual(["alpha", "added", "beta", "<b>literal</b>", "gamma"]);
  expect(contents(0)).toEqual(["alpha", "beta", "gamma"]);
});

it("renders code marked up as text in the whiteboard reader", async () => {
  const f = fixture();
  const literal = "<img src='https://example.invalid/unused'>";
  Object.assign(f.scene, { actions: [
    { id: "draw", type: "wb_draw_code", elementId: "example", language: "text", code: "start", x: 70, y: 50 },
    { id: "edit", type: "wb_edit_code", elementId: "example", operation: "insert_after", lineId: "L1", content: literal },
  ] });
  serveSlider(f);
  render(<OpenMaicScenePanel />);
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
  const board = await screen.findByRole("region", { name: "白板代码" });
  fireEvent.click(screen.getByRole("button", { name: "下一步讲解" }));
  expect(board.querySelector("code")?.textContent).toBe(`start\n${literal}`);
  expect(board.querySelector("img")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "上一步讲解" }));
  expect(board.querySelector("code")?.textContent).toBe("start");
});

it("reads generated scene DSL directly and recognizes the whiteboard open step", () => {
  const f = fixture(), view = sceneView(f.doc, f.row);
  expect(view.slide?.elements).toHaveLength(1);
  expect(view.steps.map(s => s.kind)).toEqual(["speech", "spotlight", "laser", "whiteboard"]);
  expect(view.steps[1].elementId).toBe("text1");
  expect(view.questions).toEqual([]);
});

it("renders saved whiteboard formulas as MathML and replays removal and rewind", async () => {
  const f = fixture();
  Object.assign(f.scene, { actions: [
    { id: "draw", type: "wb_draw_latex", elementId: "formula", latex: String.raw`\frac{1}{2}+x^2`, x: 70, y: 50 },
    { id: "remove", type: "wb_delete", elementId: "formula" },
    { id: "invalid", type: "wb_draw_latex", latex: String.raw`\includegraphics{https://example.invalid/unused}`, x: 70, y: 50 },
  ] });
  serveSlider(f);
  render(<OpenMaicScenePanel />);
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
  const formula = () => screen.getByRole("region", { name: "白板公式" });
  const next = () => fireEvent.click(screen.getByRole("button", { name: "下一步讲解" }));
  await screen.findByRole("region", { name: "白板公式" });
  expect(formula().querySelector("mfrac")?.namespaceURI).toBe("http://www.w3.org/1998/Math/MathML");
  expect(formula().querySelector("msup")?.textContent).toBe("x2");
  next();
  expect(screen.queryByRole("region", { name: "白板公式" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "上一步讲解" }));
  expect(formula().querySelector("mfrac")?.textContent).toBe("12");
  next();
  next();
  expect(formula()).toHaveTextContent("includegraphics");
  expect(formula().querySelector("img, mglyph, [href], [src]")).toBeNull();
});

it("keeps malformed and unimplemented whiteboard steps visible without projecting them", () => {
  const f = fixture();
  Object.assign(f.scene, { actions: [
    { id: "shape", type: "wb_draw_shape" },
    { id: "native-shape", type: "wb_draw_shape", shape: "rectangle", x: 20, y: 50, width: 50, height: 50, path: "M 0 0" },
    { id: "bad-line", type: "wb_draw_line", startX: 0, startY: 50, endX: 300, endY: 900 },
    { id: "off-board", type: "wb_draw_text", content: "原始文字", x: -10, y: 50 },
    { id: "image-only", type: "wb_draw_text", content: "<img src='https://example.invalid/asset'>", x: 20, y: 50 },
    { id: "bad-width", type: "wb_draw_text", content: "原始文字", x: 20, y: 50, width: Infinity },
    { id: "bad-latex", type: "wb_draw_latex", latex: "  ", x: 20, y: 50 },
  ] });
  const view = sceneView(f.doc, f.row);
  expect(view.steps.map(s => s.kind)).toEqual(Array(7).fill("unsupported"));
  expect(view.steps.every(s => s.text.includes("已保留原记录"))).toBe(true);
  expect(view.steps.some(s => s.whiteboard)).toBe(false);
});
it("refuses a projection bound to another scene version or fingerprint", () => {
  const f = fixture();
  for (const delta of [{ document_id: "other" }, { document_version: 2 }, { document_content_sha256: "f".repeat(64) }, { contract_version: "future" }]) {
    expect(() => sceneView(f.doc, { ...f.row, ...delta })).toThrow();
  }
});
it("does not execute interactive HTML or pretend an unsupported canvas rendered", () => {
  const f = fixture();
  Object.assign(f.scene, { type: "interactive", content: { type: "interactive", html: "<script>window.SHOULD_NOT_RUN = true</script><iframe src='https://example.invalid'></iframe>" } });
  Object.assign(f.saved.render, { playable: false, renderer: null, scene_type: "interactive" });
  const view = sceneView(f.doc, { ...f.row, playability: "not_playable", renderer: null, scene_type: "interactive" });
  expect(view.fallback).toContain("尚无受支持"); expect(view.slide).toBeUndefined();
  expect(view).not.toHaveProperty("html"); expect(document.querySelector("iframe")).toBeNull();
  const unsupported = fixture();
  (unsupported.scene.content as { canvas: { elements: unknown[] } }).canvas.elements = [{ type: "image", src: "https://example.invalid/private" }];
  expect(sceneView(unsupported.doc, unsupported.row).fallback).toContain("不能完整读取");
});

it("admits the declarative slider only for exact reviewed bytes and a matching pinned source", async () => {
  for (const format of ["original", "normalized"] as const) {
    const f = sliderFixture(format);
    serveSlider(f, "historical");
    expect((await readSceneCandidate(f.doc.document_id)).slider).toMatchObject({ min: 0, max: 10, initial: 1 });
    expect(bridge.call).toHaveBeenCalledWith("document_version", { document_id: source.document_id, version: 1 });
  }
  const changed = sliderFixture("changed");
  serveSlider(changed);
  expect((await readSceneCandidate(changed.doc.document_id)).slider).toBeUndefined();
  const otherSource = sliderFixture();
  otherSource.worker.source = { ...source, content_sha256: "a".repeat(64) };
  serveSlider(otherSource);
  expect((await readSceneCandidate(otherSource.doc.document_id)).slider).toBeUndefined();
  const missing = sliderFixture();
  serveSlider(missing, "missing");
  expect((await readSceneCandidate(missing.doc.document_id)).slider).toBeUndefined();
});

it("launches only the reviewed, still-pinned HTML via the native preview command", async () => {
  const fixture = sliderFixture("original");
  serveSlider(fixture);
  const invoke = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("__TAURI__", { core: { invoke } });
  try {
    render(<OpenMaicScenePanel />);
    fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
    fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
    fireEvent.click(await screen.findByRole("button", { name: "打开本地交互预览" }));
    const launch = await screen.findByRole("button", { name: "打开原始互动预览" });
    expect(invoke).not.toHaveBeenCalled();
    expect(document.querySelector("iframe")).toBeNull();
    fireEvent.click(launch);
    await screen.findByText(/已打开独立互动预览/);
    const original = JSON.parse(fixture.saved.request_frame).content.html;
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("open_openmaic_html_preview", { html: original });
    expect(document.querySelector("iframe")).toBeNull();

    serveSlider(sliderFixture("changed"));
    fireEvent.click(launch);
    await screen.findByText(/场景投影与固定文档版本不一致/);
    expect(invoke).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("runs the declarative slider on explicit launch and resets after close or workspace restore", async () => {
  serveSlider(sliderFixture());
  const { rerender } = render(<OpenMaicScenePanel />);
  const browse = async () => {
    fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
    fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
    return screen.findByRole("button", { name: "打开本地交互预览" });
  };
  const slider = () => screen.getByRole("slider", { name: "当前数值" });
  const drawn = () => screen.getByRole("status", { name: "上次绘制的数值" });
  const launch = await browse();
  expect(screen.queryByRole("slider")).toBeNull();
  fireEvent.click(launch);
  expect(slider()).toHaveValue("1");
  expect(drawn()).toHaveTextContent("1");
  fireEvent.change(slider(), { target: { value: "3" } });
  expect(drawn()).toHaveTextContent("3");
  fireEvent.click(screen.getByRole("checkbox", { name: "暂停自动绘制" }));
  fireEvent.change(slider(), { target: { value: "7" } });
  expect(slider()).toHaveValue("7");
  expect(drawn()).toHaveTextContent("3");
  fireEvent.click(screen.getByRole("button", { name: "绘制当前数值" }));
  expect(drawn()).toHaveTextContent("7");
  fireEvent.click(screen.getByRole("button", { name: "关闭本地交互预览" }));
  expect(screen.queryByRole("slider")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "打开本地交互预览" }));
  expect(slider()).toHaveValue("1");
  expect(screen.getByRole("checkbox", { name: "暂停自动绘制" })).not.toBeChecked();
  fireEvent.change(slider(), { target: { value: "9" } });
  working.server.restore_epoch = "epoch_2";
  rerender(<OpenMaicScenePanel />);
  expect(screen.queryByRole("slider")).toBeNull();
  const restored = await browse();
  expect(screen.queryByRole("slider")).toBeNull();
  fireEvent.click(restored);
  expect(drawn()).toHaveTextContent("1");
  expect(document.querySelector("iframe, script")).toBeNull();
  expect(bridge.call.mock.calls.every(([op]) => ["documents_list", "course_openmaic_package_projection", "document_version", "document_get"].includes(op))).toBe(true);
});

it("resumes the paused slider and its last drawn value after recovering one lost save response", async () => {
  const f = sliderFixture();
  serveSlider(f);
  const position = await ScenePosition.open(await readSceneCandidate(f.doc.document_id), "workspace_1");
  const normal = bridge.call.getMockImplementation()!;
  let persisted: DocumentDto | undefined;
  bridge.call.mockImplementation(async (op, params) => {
    if (op === "document_get" && params.document_id === position.documentId && persisted) return persisted;
    if (op === "document_create") {
      expect(params.body.create_request_id).toBe(position.requestId);
      persisted = makeDoc(position.documentId, 1, params.body.editor_json);
      throw new Error("保存回执中断");
    }
    return normal(op, params);
  });
  const open = async () => {
    fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
    fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
    fireEvent.click(await screen.findByRole("button", { name: "打开本地交互预览" }));
  };
  const slider = () => screen.getByRole("slider", { name: "当前数值" });
  const drawn = () => screen.getByRole("status", { name: "上次绘制的数值" });
  const first = render(<OpenMaicScenePanel />);
  await open();
  fireEvent.change(slider(), { target: { value: "4" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "暂停自动绘制" }));
  fireEvent.change(slider(), { target: { value: "7" } });
  fireEvent.click(screen.getByRole("button", { name: "保存实验进度" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("保存结果未确认");
  expect(screen.queryByText("保存回执中断")).not.toBeInTheDocument();
  const diagnostics = renderHook(useDiagnosticState);
  fireEvent.click(screen.getByRole("button", { name: "查看诊断：课件场景操作失败" }));
  expect(diagnostics.result.current.entries[0].payload).toMatchObject({message: "保存回执中断"});
  expect(screen.getByRole("button", { name: "保存实验进度" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "读取已保存实验进度" }));
  await screen.findByText("已读取固定场景版本的实验进度。");
  expect(screen.queryByRole("button", { name: "查看诊断：课件场景操作失败" })).not.toBeInTheDocument();
  expect(persisted?.editor_json).toMatchObject({ attrs: { archeaxis_scene_slider: {
    value: 7, drawn: 4, paused: true, learning_evidence: "NONE",
  } } });
  first.unmount();
  render(<OpenMaicScenePanel />);
  await open();
  expect(slider()).toHaveValue("7");
  expect(drawn()).toHaveTextContent("4");
  expect(screen.getByRole("checkbox", { name: "暂停自动绘制" })).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "绘制当前数值" }));
  expect(drawn()).toHaveTextContent("7");
  expect(bridge.call.mock.calls.filter(([op]) => op === "document_create")).toHaveLength(1);
});
it("shows a version-bound non-text element reason in the existing classroom fallback", async () => {
  const f = fixture();
  const issue = { path: "content.canvas.elements[2]", reason: "only text elements are rendered" };
  Object.assign(f.saved.render, { playable: false, unsupported: [issue] });
  const row = { ...f.row, playability: "not_playable", unsupported_count: 1, unsupported: [{ ...issue }] };
  const generic = "此场景尚无受支持的呈现方式；原文档仍保留，可返回资料页读取或导出。";
  expect(sceneView(f.doc, { ...row, unsupported: undefined }).fallback).toBe(generic);
  expect(sceneView(f.doc, { ...row, unsupported_count: 2 }).fallback).toBe(generic);
  expect(sceneView(f.doc, { ...row, unsupported: [{ ...issue, path: "content.canvas.elements[0]" }] }).fallback).toBe(generic);
  const unknown = { ...issue, reason: "unknown reason" };
  Object.assign(f.saved.render, { unsupported: [unknown] });
  expect(sceneView(f.doc, { ...row, unsupported: [unknown] }).fallback).toBe(generic);
  Object.assign(f.saved.render, { unsupported: [issue] });
  bridge.call.mockImplementation(async (op, p) => {
    if (op === "documents_list") return { documents: [f.doc], next_cursor: null };
    if (op === "course_openmaic_package_projection") return { ...f.pack, scenes: [row] };
    if (op === "document_version") return f.doc;
    if (p.document_id === source.document_id) return { ...makeDoc(source.document_id, 1, {}), content_sha256: source.content_sha256 };
    throw new ApiError(404, "missing");
  });
  render(<OpenMaicScenePanel />);
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
  expect(await screen.findByText("第 3 个画布元素不是文本，当前课堂只呈现文本元素。原文档仍保留，可返回资料页读取或导出。")).toBeVisible();
  expect(screen.queryByLabelText("文本幻灯片")).toBeNull();
});

it.each([["defaultFontName", "字体"], ["defaultColor", "文字颜色"]] as const)(
  "refuses the playable projection when a text element is missing %s and explains why", async (field, label) => {
    const f = fixture();
    const [element] = (f.scene.content as { canvas: { elements: Record<string, unknown>[] } }).canvas.elements;
    delete element[field];
    serveSlider(f);
    const message = `第 1 个文本元素缺少默认${label}，无法播放此场景。原文档仍保留，可返回资料页读取或导出。`;
    expect(sceneView(f.doc, f.row)).toMatchObject({ fallback: message, steps: [] });
    render(<OpenMaicScenePanel />);
    fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
    fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.queryByLabelText("文本幻灯片")).toBeNull();
    expect(screen.queryByText("已打开固定版本课件。")).toBeNull();
    expect(bridge.call.mock.calls.some(([op]) => op === "document_create")).toBe(false);
  },
);

it("reads the exact projected version and reports newer material without rebinding", async () => {
  const f = fixture();
  bridge.call.mockImplementation(async op => op === "course_openmaic_package_projection" ? f.pack
    : op === "document_version" ? f.doc : { ...makeDoc(source.document_id, 2, {}), content_sha256: "d".repeat(64) });
  const view = await readSceneCandidate("scene_1");
  expect(view.source).toEqual(source); expect(view.sourceStatus).toBe("historical");
  expect(bridge.call).toHaveBeenCalledWith("document_version", { document_id: "scene_1", version: 1 });
  expect(bridge.call.mock.calls.every(([op]) => ["course_openmaic_package_projection", "document_version", "document_get"].includes(op))).toBe(true);
});
it.each([1, 2])("does not call an inconsistent material head v%i historical for pinned v2", async version => {
  const f = fixture();
  f.saved.request_frame = JSON.stringify({ source: { ...source, version: 2 } });
  bridge.call.mockImplementation(async op => op === "course_openmaic_package_projection" ? f.pack
    : op === "document_version" ? f.doc : makeDoc(source.document_id, version, {}));
  expect((await readSceneCandidate("scene_1")).sourceStatus).toBe("unavailable");
});
it("keeps the pinned text but offers no new grant or generation when the head is unknown", async () => {
  const f = fixture();
  serveSlider(f);
  const read = bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async (op, p) => {
    if (op === "document_get" && p.document_id === source.document_id) throw new Error("offline");
    return read(op, p);
  });
  render(<OpenMaicScenePanel />);
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开伴学" }));
  fireEvent.click(screen.getByRole("button", { name: "打开固定材料与练习" }));
  const pane = screen.getByRole("complementary", { name: "伴学助手" });
  await within(pane).findByLabelText("本次学习目标");
  expect(within(pane).queryByText("保存材料授权")).toBeNull();
  expect(within(pane).queryByText("生成一道题目候选")).toBeNull();
  expect(pane).not.toHaveTextContent("已保存本版材料的练习授权");
  expect(pane).not.toHaveTextContent("这是历史材料");
  fireEvent.click(screen.getByRole("button", { name: "查看固定材料" }));
  expect(await screen.findByRole("region", { name: "课件固定材料" })).toHaveTextContent("材料版本 1");
});
it("keeps source availability unknown and refuses forged package authority", async () => {
  const f = fixture();
  bridge.call.mockImplementation(async op => { if (op === "course_openmaic_package_projection") return f.pack;
    if (op === "document_version") return f.doc; throw new Error("offline"); });
  expect((await readSceneCandidate("scene_1")).sourceStatus).toBe("unavailable");
  bridge.call.mockResolvedValueOnce({ ...f.pack, renderer_executed: true });
  await expect(readSceneCandidate("scene_1")).rejects.toThrow();
});
it("saves create then expected-version draft and resumes without writing on open", async () => {
  const f = fixture(), scene = sceneView(f.doc, f.row); let persisted: DocumentDto | undefined;
  bridge.call.mockImplementation(async (op, p) => {
    if (op === "document_get") { if (!persisted) throw new ApiError(404, "missing"); return structuredClone(persisted); }
    if (op === "document_create") persisted = makeDoc((await ScenePosition.open(scene, "workspace_1")).documentId, 1, p.body.editor_json);
    if (op === "document_draft") { expect(p.body.expected_version).toBe(1); expect(p.body.base_version).toBeUndefined(); persisted = makeDoc(p.document_id, 2, p.body.editor_json); }
    return structuredClone(persisted);
  });
  const position = await ScenePosition.open(scene, "workspace_1"); expect(await position.read()).toBe(0);
  await position.save(1); await position.save(2);
  const writes = bridge.call.mock.calls.filter(([op]) => op === "document_create" || op === "document_draft").length;
  const reopened = await ScenePosition.open(scene, "workspace_1"); expect(await reopened.read()).toBe(2);
  expect(bridge.call.mock.calls.filter(([op]) => op === "document_create" || op === "document_draft")).toHaveLength(writes);
});
it("preserves unknown position writes and only clears them on exact readback", async () => {
  const f = fixture(), scene = sceneView(f.doc, f.row); const position = await ScenePosition.open(scene, "workspace_1");
  let saved: DocumentDto | undefined;
  bridge.call.mockImplementation(async (op, p) => {
    if (op === "document_create") { saved = makeDoc(position.documentId, 1, p.body.editor_json); throw new Error("lost ack"); }
    return structuredClone(saved);
  });
  await expect(position.save(1)).rejects.toThrow("lost ack"); expect(position.unresolved).toBe(true);
  await expect(position.save(2)).rejects.toThrow("尚未确认");
  const exact = structuredClone(saved!); saved!.version = 2;
  await expect(position.read()).rejects.toThrow("未确认"); expect(position.unresolved).toBe(true);
  saved = exact; expect(await position.read()).toBe(1); expect(position.unresolved).toBe(false);
  expect(bridge.call.mock.calls.filter(([op]) => op === "document_create")).toHaveLength(1);
});
it("the product panel opens real documents-list shape and navigates from the default step", async () => {
  const f = fixture();
  bridge.call.mockImplementation(async (op, p) => {
    if (op === "documents_list") return { documents: [f.doc], next_cursor: null, snapshot_count: 1 };
    if (op === "course_openmaic_package_projection") return f.pack;
    if (op === "document_version") return f.doc;
    if (op === "document_get" && p.document_id === source.document_id) return { ...makeDoc(source.document_id, 1, {}), content_sha256: source.content_sha256 };
    throw new ApiError(404, "missing");
  });
  render(<OpenMaicScenePanel />);
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
  expect(await screen.findByText("先区分来源和证据")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "下一步讲解" }));
  expect(screen.getByText("聚焦课件元素 text1")).toBeVisible();
  expect(document.querySelector('[data-focused="true"]')).not.toBeNull();
  expect(bridge.call.mock.calls.some(([op]) => /generate|scene_create/.test(op))).toBe(false);
});

it("renders whiteboard table headers and literal cells, then replays deletion and backward navigation", async () => {
  const f = fixture(), markup = "<img src='https://example.invalid/asset'>";
  Object.assign(f.scene, { actions: [
    { id: "open", type: "wb_open" },
    { id: "compare", type: "wb_draw_table", elementId: "comparison", x: 100, y: 90, width: 600, height: 225,
      data: [["依据", "观察"], ["资料 A", "保留原件"], ["资料 B", markup]] },
    { id: "remove", type: "wb_delete", elementId: "comparison" },
  ] });
  bridge.call.mockImplementation(async (op, p) => {
    if (op === "documents_list") return { documents: [f.doc], next_cursor: null };
    if (op === "course_openmaic_package_projection") return f.pack;
    if (op === "document_version" && p.document_id === f.doc.document_id) return f.doc;
    if (op === "document_get" && p.document_id === source.document_id) return { ...makeDoc(source.document_id, 1, {}), content_sha256: source.content_sha256 };
    throw new ApiError(404, "missing");
  });
  render(<OpenMaicScenePanel />);
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
  const next = () => fireEvent.click(screen.getByRole("button", { name: "下一步讲解" }));
  const table = () => screen.getByRole("table", { name: "白板表格" });
  await screen.findByRole("region", { name: "讲解白板" });
  expect(screen.queryByRole("table")).toBeNull();
  next();
  expect(screen.getByRole("region", { name: "白板表格区域" })).toHaveStyle({ left: "10%", top: "16%", width: "60%", height: "40%" });
  expect(within(table()).getByRole("columnheader", { name: "依据" })).toHaveAttribute("scope", "col");
  expect(within(table()).getByRole("cell", { name: "保留原件" })).toBeVisible();
  expect(within(table()).getByRole("cell", { name: markup })).toBeVisible();
  expect(table().querySelector("img")).toBeNull();
  next();
  expect(screen.queryByRole("table")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "上一步讲解" }));
  expect(within(table()).getByRole("cell", { name: "保留原件" })).toBeVisible();
});

it("preserves malformed or oversized whiteboard table records as unsupported steps", () => {
  const f = fixture();
  const badData = [[], [[]], [["依据", "观察"], ["资料"]], [["依据"], [42]], [["字".repeat(2049)]]];
  Object.assign(f.scene, { actions: badData.map((data, index) => ({
    id: `invalid-${index}`, type: "wb_draw_table", x: 100, y: 90, width: 600, height: 225, data,
  })) });
  const view = sceneView(f.doc, f.row);
  expect(view.steps).toHaveLength(badData.length);
  expect(view.steps.every(step => step.kind === "unsupported" && step.text.includes("已保留原记录") && step.whiteboard === undefined)).toBe(true);
});

it("replays plain whiteboard text through backward navigation and a cold saved-position read", async () => {
  const f = fixture();
  Object.assign(f.scene, { actions: [
    { id: "open", type: "wb_open" },
    { id: "notes", type: "wb_draw_text", elementId: "reference", content: "<p>证据 &amp; 来源<img src='https://example.invalid/asset'></p>", x: 100, y: 90 },
    { id: "close", type: "wb_close" },
    { id: "example", type: "wb_draw_text", content: "1 < 3 > 2", x: 470, y: 220, width: 300, height: 80 },
    { id: "delete", type: "wb_delete", elementId: "reference" },
    { id: "clear", type: "wb_clear" },
  ] });
  const position = await ScenePosition.open(sceneView(f.doc, f.row), "workspace_1");
  let storedPosition: DocumentDto | undefined;
  bridge.call.mockImplementation(async (op, p) => {
    if (op === "documents_list") return { documents: [f.doc], next_cursor: null, snapshot_count: 1 };
    if (op === "course_openmaic_package_projection") return f.pack;
    if (op === "document_version") return f.doc;
    if (op === "document_create") {
      storedPosition = makeDoc(position.documentId, 1, p.body.editor_json);
      return structuredClone(storedPosition);
    }
    if (p.document_id === source.document_id) return { ...makeDoc(source.document_id, 1, {}), content_sha256: source.content_sha256 };
    if (p.document_id === position.documentId && storedPosition) return structuredClone(storedPosition);
    throw new ApiError(404, "missing");
  });
  const open = async () => {
    const panel = render(<OpenMaicScenePanel />);
    fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
    fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
    await screen.findByText(storedPosition ? "已打开固定场景版本与保存的阅读位置。" : "已打开固定版本课件，尚未保存阅读位置。");
    return panel;
  };
  const board = () => within(screen.getByRole("region", { name: "讲解白板" }));
  const next = () => fireEvent.click(screen.getByRole("button", { name: "下一步讲解" }));
  const previous = () => fireEvent.click(screen.getByRole("button", { name: "上一步讲解" }));
  const initial = await open();
  expect(board().queryByText("证据 & 来源")).toBeNull();
  next();
  expect(board().getByText("证据 & 来源")).toHaveStyle({ left: "10%", top: "16%", width: "40%" });
  expect(board().queryByRole("img")).toBeNull();
  next();
  expect(screen.queryByRole("region", { name: "讲解白板" })).toBeNull();
  next();
  expect(board().getByText("证据 & 来源")).toBeVisible();
  expect(board().getByText("1 < 3 > 2")).toBeVisible();
  next();
  expect(board().queryByText("证据 & 来源")).toBeNull();
  expect(board().getByText("1 < 3 > 2")).toBeVisible();
  next();
  expect(board().queryByText("1 < 3 > 2")).toBeNull();
  previous(); previous();
  fireEvent.click(screen.getByRole("button", { name: "保存阅读位置" }));
  expect(await screen.findByText("阅读位置已保存并读回；未记录成绩或掌握。")).toBeVisible();
  initial.unmount();

  await open();
  expect(screen.getByText("第 4 / 6 步")).toBeVisible();
  expect(board().getByText("证据 & 来源")).toBeVisible();
  expect(board().getByText("1 < 3 > 2")).toBeVisible();
  expect(bridge.call.mock.calls.filter(([op]) => op === "document_create" || op === "document_draft")).toHaveLength(1);
});

it("replays donor whiteboard shapes and a dashed arrow from the saved step", async () => {
  const f = fixture();
  Object.assign(f.scene, { actions: [
    { id: "one", type: "wb_draw_shape", shape: "rectangle", elementId: "box", x: 50, y: 80, width: 200, height: 100, fillColor: "#005b92" },
    { id: "two", type: "wb_draw_shape", shape: "circle", x: 450, y: 180, width: 140, height: 90 },
    { id: "three", type: "wb_draw_shape", shape: "triangle", x: 650, y: 180, width: 100, height: 90 },
    { id: "four", type: "wb_draw_line", startX: 250, startY: 125, endX: 450, endY: 210, width: 4, style: "dashed", points: ["", "arrow"] },
    { id: "five", type: "wb_delete", elementId: "box" },
    { id: "six", type: "wb_clear" },
  ] });
  const position = await ScenePosition.open(sceneView(f.doc, f.row), "workspace_1");
  let storedPosition: DocumentDto | undefined;
  bridge.call.mockImplementation(async (op, p) => {
    if (op === "documents_list") return { documents: [f.doc], next_cursor: null };
    if (op === "course_openmaic_package_projection") return f.pack;
    if (op === "document_version") return f.doc;
    if (op === "document_create") {
      storedPosition = makeDoc(position.documentId, 1, p.body.editor_json);
      return structuredClone(storedPosition);
    }
    if (p.document_id === source.document_id) return { ...makeDoc(source.document_id, 1, {}), content_sha256: source.content_sha256 };
    if (p.document_id === position.documentId && storedPosition) return structuredClone(storedPosition);
    throw new ApiError(404, "missing");
  });
  const open = async () => {
    const panel = render(<OpenMaicScenePanel />);
    fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
    fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
    await screen.findByText(storedPosition ? "已打开固定场景版本与保存的阅读位置。" : "已打开固定版本课件，尚未保存阅读位置。");
    return panel;
  };
  const initial = await open();
  const rectangle = () => screen.getByRole("img", { name: "白板矩形" });
  const next = () => fireEvent.click(screen.getByRole("button", { name: "下一步讲解" }));
  const previous = () => fireEvent.click(screen.getByRole("button", { name: "上一步讲解" }));
  expect(rectangle().querySelector("svg")).toHaveAttribute("x", "50");
  expect(rectangle().querySelector("svg")).toHaveAttribute("width", "200");
  expect(rectangle()).toHaveStyle({ color: "#005b92" });
  next(); next(); next();
  const arrow = screen.getByRole("img", { name: "白板箭头" });
  const line = arrow.querySelector("line");
  expect(line).toHaveAttribute("x1", "250");
  expect(line).toHaveAttribute("y2", "210");
  expect(line).toHaveAttribute("stroke-dasharray", "20 10");
  expect(line).toHaveAttribute("marker-end", `url(#${arrow.querySelector("marker")?.id})`);
  expect(line).not.toHaveAttribute("marker-start");
  next();
  expect(screen.queryByRole("img", { name: "白板矩形" })).toBeNull();
  next();
  expect(within(screen.getByRole("region", { name: "讲解白板" })).queryByRole("img")).toBeNull();
  previous(); previous();
  expect(rectangle()).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "保存阅读位置" }));
  await screen.findByText("阅读位置已保存并读回；未记录成绩或掌握。");
  initial.unmount();

  await open();
  expect(screen.getByText("第 4 / 6 步")).toBeVisible();
  expect(within(screen.getByRole("region", { name: "讲解白板" })).getAllByRole("img").map(item => item.getAttribute("aria-label")))
    .toEqual(["白板矩形", "白板圆形", "白板三角形", "白板箭头"]);
});

it.each(["fixed","changed","wrong-deck"])("P23 rechecks a P07 document absent from the first catalog page (%s)",async fault=>{
  const f=fixture();
  serveSlider(f);
  const original=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async(op,p)=>{
    if(op==="course_list")return {items:[],next_cursor:null};
    if(op==="documents_list")return {documents:[],next_cursor:"more"};
    if(op==="document_get"&&p.document_id===f.doc.document_id)return {...f.doc,version:2};
    return original(op,p);
  });
  const row=fault==="changed"?{...f.doc,content_sha256:"a".repeat(64)}:f.doc;
  const landing:ResourceLanding={kind:"document",page:"07",category:fault==="wrong-deck"?"courseware":"classroom",row};
  render(<PersonalAssetVisit.Provider value={{record:vi.fn(),visit:{destination:"07",trigger:null,landing}}}>
    <CanonicalLearningJourneySpace pageId="07" libraryTabs onOpenPage={vi.fn()}/>
  </PersonalAssetVisit.Provider>);
  if(fault==="wrong-deck"){
    expect(await screen.findByRole("alert")).toHaveTextContent("无法核对所选课件的版本");
    expect(bridge.call).toHaveBeenCalledWith("document_get",{document_id:f.doc.document_id});
    expect(bridge.call).not.toHaveBeenCalledWith("course_openmaic_package_projection",expect.anything());
    return;
  }
  if(fault==="fixed"){
    expect(await screen.findByRole("article",{name:"固定版本课件"})).toBeVisible();
    expect(bridge.call).toHaveBeenCalledWith("document_version",{document_id:f.doc.document_id,version:f.doc.version});
    fireEvent.click(screen.getByRole("button",{name:"返回课程目录"}));
    expect(await screen.findByRole("region",{name:"已保存课程"})).toBeVisible();
  }else{
    expect(await screen.findByRole("alert")).toHaveTextContent(/核对|版本/);
    expect(screen.queryByRole("article",{name:"固定版本课件"})).toBeNull();
    expect(bridge.call).not.toHaveBeenCalledWith("document_version",expect.anything());
  }
  expect(bridge.call).toHaveBeenCalledWith("course_openmaic_package_projection",{body:{document_ids:[f.doc.document_id]}});
  expect(bridge.call).not.toHaveBeenCalledWith("document_get",{document_id:f.doc.document_id});
});
it.each(["current", "changed", "wrong-workspace", "missing-source", "wrong-source"])("resumes a scene via the course directory and checks the saved position again (%s)", async fault => {
  const f = fixture();
  const position = await ScenePosition.open(sceneView(f.doc, f.row), working.server.workspace_id);
  const saved = makeDoc(position.documentId, 1, { type: "doc", content: [], attrs: { archeaxis_scene_position: {
    schema: "archeaxis.scene-position/v1", workspace_id: fault === "wrong-workspace" ? "another" : working.server.workspace_id,
    scene: { document_id: f.doc.document_id, version: f.doc.version, content_sha256: f.doc.content_sha256 },
    step: 1, learning_evidence: "NONE",
  } } });
  saved.title = "课程阅读位置 · " + position.scene.title;
  let projected = false;
  bridge.call.mockImplementation(async (op,p) => {
    if (op === "course_list") return { items:[], next_cursor:null };
    if (op === "documents_list") return { documents:[saved], next_cursor:null };
    if (op === "course_openmaic_package_projection") { projected = true; return f.pack; }
    if (op === "document_version" && p.document_id === f.doc.document_id && p.version === 1) return f.doc;
    if (op === "document_version" && p.document_id === source.document_id && p.version === source.version) {
      if(fault === "missing-source")throw new Error("fixed material missing");
      return { ...makeDoc(source.document_id, source.version, {}), content_sha256: fault === "wrong-source" ? "e".repeat(64) : source.content_sha256 };
    }
    if (op === "document_get" && p.document_id === source.document_id) return { ...makeDoc(source.document_id, 1, {}), content_sha256: source.content_sha256 };
    if (op === "document_get" && p.document_id === position.documentId) {
      return projected && fault === "changed" ? { ...saved,version:2,content_sha256:"f".repeat(64) } : saved;
    }
    throw new Error(op);
  });
  render(<CanonicalLearningJourneySpace pageId="07" libraryTabs onOpenPage={vi.fn()}/>);
  fireEvent.click(await screen.findByRole("button", {name:"继续听课"}));
  if (fault === "current") {
    expect(await screen.findByLabelText("讲解步骤")).toHaveTextContent("第 2 / 4 步");
    expect(bridge.call).toHaveBeenCalledWith("document_version",{document_id:source.document_id,version:source.version});
    const lesson = screen.getByRole("article",{name:"固定版本课件"});
    expect(lesson.closest('[role=dialog]')).toBeNull();
    expect(lesson.closest('[data-scene-page=true]')).toContainElement(screen.getByRole("navigation",{name:"场景文档"}));
    expect(within(lesson).getByRole("group",{name:"课堂视图"})).toBeVisible();
    fireEvent.click(screen.getByRole("button",{name:"返回课程目录"}));
    expect(await screen.findByRole("button",{name:"继续听课"})).toBeVisible();
  } else {
    const alert=await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/变化|核对|版本/);
    if(fault==="missing-source"||fault==="wrong-source") {
      expect(alert).toHaveTextContent("无法核对这节课绑定的材料 V1，已保留原阅读位置");
      expect(bridge.call).toHaveBeenCalledWith("document_version",{document_id:source.document_id,version:source.version});
    }
    expect(screen.queryByLabelText("讲解步骤")).toBeNull();
  }
  expect(bridge.call.mock.calls.every(([op])=>["course_list","documents_list","document_get","document_version","course_openmaic_package_projection"].includes(op))).toBe(true);
});

it.each(["unsaved", "saving"])("opens a pinned position while navigation is %s and saves only once ready", async status => {
  const f = fixture();
  const position = await ScenePosition.open(sceneView(f.doc, f.row), working.server.workspace_id);
  let saved = makeDoc(position.documentId, 1, { type: "doc", content: [], attrs: { archeaxis_scene_position: {
    schema: "archeaxis.scene-position/v1", workspace_id: working.server.workspace_id,
    scene: { document_id: f.doc.document_id, version: f.doc.version, content_sha256: f.doc.content_sha256 },
    step: 1, learning_evidence: "NONE",
  } } });
  bridge.call.mockImplementation(async (op, p) => {
    if (op === "documents_list") return { documents: [f.doc], next_cursor: null };
    if (op === "course_openmaic_package_projection") return f.pack;
    if (op === "document_version") return f.doc;
    if (op === "document_get" && p.document_id === source.document_id)
      return { ...makeDoc(source.document_id, 1, {}), content_sha256: source.content_sha256 };
    if (op === "document_get" && p.document_id === position.documentId) return saved;
    if (op === "document_draft" && p.document_id === position.documentId && p.body.expected_version === 1)
      return saved = makeDoc(position.documentId, 2, p.body.editor_json);
    throw new Error("unexpected operation");
  });
  working.status = status;
  const panel = render(<OpenMaicScenePanel />);
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
  const save = await screen.findByRole("button", { name: "保存阅读位置" });
  expect(screen.getByLabelText("讲解步骤")).toHaveTextContent("第 2 /");
  fireEvent.click(screen.getByRole("button", { name: "下一步讲解" }));
  expect(save).toBeDisabled();
  expect(saved.version).toBe(1);
  working.status = "ready";
  panel.rerender(<OpenMaicScenePanel />);
  expect(save).toBeEnabled();
  expect(screen.getByLabelText("讲解步骤")).toHaveTextContent("第 3 /");
  fireEvent.click(save);
  await screen.findByText("阅读位置已保存并读回；未记录成绩或掌握。");
  expect(saved.version).toBe(2);
  expect(saved.editor_json).toMatchObject({ attrs: { archeaxis_scene_position: { step: 2, learning_evidence: "NONE" } } });
});

it.each(["blocked", "recovery", "loading"])("does not adopt a reading position while workspace is %s", async status => {
  const f = fixture();
  serveSlider(f);
  working.status = status;
  working.server.recovery_requires_confirmation = status === "recovery";
  render(<OpenMaicScenePanel />);
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
  expect(await screen.findByRole("button", { name: "保存阅读位置" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "读取已保存位置" })).toBeDisabled();
  expect(bridge.call.mock.calls.filter(([op]) => op === "document_get")).toEqual([["document_get", { document_id: source.document_id }]]);
});

it("a failed position read does not block the lesson or trap read-only navigation", async () => {
  const f = fixture();
  bridge.call.mockImplementation(async (op, p) => {
    if (op === "documents_list") return { documents: [f.doc], next_cursor: null, snapshot_count: 1 };
    if (op === "course_openmaic_package_projection") return f.pack;
    if (op === "document_version") return f.doc;
    if (p.document_id === source.document_id) return { ...makeDoc(source.document_id, 1, {}), content_sha256: source.content_sha256 };
    throw new ApiError(500, "position unavailable");
  });
  render(<OpenMaicScenePanel />); fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
  expect(await screen.findByText("先区分来源和证据")).toBeVisible();
  expect(screen.getByRole("button", { name: "保存阅读位置" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "下一步讲解" }));
  expect(screen.getByRole("button", { name: "打开场景 候选课件" })).not.toBeDisabled();
});

it("a learner answer prevents changing scenes and publishes unsaved-work protection", async () => {
  const f = fixture();
  Object.assign(f.scene, { type: "quiz", content: { type: "quiz", questions: [{ id: "short1", type: "short_answer", question: "你的依据是什么？" }] }, actions: [] });
  Object.assign(f.saved.render, { scene_type: "quiz", renderer: "openmaic-quiz-objective" });
  Object.assign(f.row, { scene_type: "quiz", renderer: "openmaic-quiz-objective" });
  bridge.call.mockImplementation(async (op, p) => {
    if (op === "documents_list") return { documents: [f.doc], next_cursor: null, snapshot_count: 1 };
    if (op === "course_openmaic_package_projection") return f.pack;
    if (op === "document_version") return f.doc;
    if (p.document_id === source.document_id) return { ...makeDoc(source.document_id, 1, {}), content_sha256: source.content_sha256 };
    throw new ApiError(404, "missing");
  });
  const observed: boolean[] = [], listener = (event: Event) => { observed.push((event as CustomEvent).detail.dirty); };
  window.addEventListener("archeaxis-draft-dirty", listener);
  try {
    render(<OpenMaicScenePanel />); fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
    fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
    fireEvent.change(await screen.findByRole("textbox", { name: "你的回答" }), { target: { value: "尚未保存的解释" } });
    expect(screen.getByRole("button", { name: "打开场景 候选课件" })).toBeDisabled();
    expect(observed.at(-1)).toBe(true);
    expect(bridge.call.mock.calls.some(([op]) => op === "learning_provider_attempt_submit")).toBe(false);
  } finally { window.removeEventListener("archeaxis-draft-dirty", listener); }
});

it("browses only Core-reported scenes, retaining the rest of the page across batches", async () => {
  const f = fixture();
  const notes = Array.from({ length: 64 }, (_, i) => makeDoc("note_" + i, 1, {}));
  const ids: string[][] = [];
  bridge.call.mockImplementation(async (op, payload) => {
    if (op === "documents_list") return { documents: [...notes, f.doc], next_cursor: null };
    if (op === "course_openmaic_package_projection") {
      const requested: string[] = payload.body.document_ids;
      ids.push(requested);
      return { ...f.pack, document_count: requested.length,
        scenes: requested.map(document_id => document_id === f.doc.document_id ? f.row : { document_id, status: "not_a_scene_candidate" }) };
    }
    throw new Error(op);
  });
  render(<OpenMaicScenePanel />);
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  const more = await screen.findByRole("button", { name: "读取更多场景文档" });
  expect(screen.queryAllByRole("button", { name: "打开场景 候选课件" })).toHaveLength(0);
  fireEvent.click(more);
  expect(await screen.findByRole("button", { name: "打开场景 候选课件" })).toHaveTextContent("版本 1");
  expect(ids).toEqual([notes.map(n => n.document_id), ["scene_1"]]);
  expect(bridge.call.mock.calls.filter(([op]) => op === "documents_list")).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "读取更多场景文档" })).toBeNull();
});

it.each(["version", "hash"])("rejects a scene changed after listing by %s before fetching material", async fault => {
  const f = fixture();
  const change = fault === "version" ? { document_version: 2 } : { document_content_sha256: "a".repeat(64) };
  let calls = 0;
  bridge.call.mockImplementation(async op => {
    if (op === "documents_list") return { documents: [f.doc], next_cursor: null };
    if (op === "course_openmaic_package_projection") {
      calls++;
      return calls === 1 ? f.pack : { ...f.pack, scenes: [{ ...f.row, ...change }] };
    }
    if (op === "document_version") return f.doc;
    throw new ApiError(404, "missing");
  });
  render(<OpenMaicScenePanel />);
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("场景版本已变化");
  expect(screen.queryByRole("article", { name: "固定版本课件" })).toBeNull();
  expect(bridge.call.mock.calls.map(([op]) => op)).toEqual(["documents_list", "course_openmaic_package_projection", "course_openmaic_package_projection"]);
});

it("keeps internal request details out of the scene list and never repeats the request to inspect an error", async () => {
  const diagnostics = renderHook(useDiagnosticState);
  bridge.call.mockRejectedValueOnce(new Error("Core: /api/scene request_id=internal_task"));
  render(<OpenMaicScenePanel />);
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("课件列表读取失败");
  expect(document.body.textContent).not.toContain("internal_task");
  fireEvent.click(screen.getByRole("button", {name:"查看诊断：课件场景操作失败"}));
  expect(diagnostics.result.current.entries[0].label).toBe("课件场景操作失败");
  expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["documents_list"]);
});

it("refuses a substituted document in a scene index report", async () => {
  const f = fixture();
  bridge.call.mockImplementation(async op => {
    if (op === "documents_list") return { documents: [f.doc], next_cursor: null };
    if (op === "course_openmaic_package_projection") return { ...f.pack, scenes: [{ ...f.row, document_id: "other" }] };
    throw new Error(op);
  });
  render(<OpenMaicScenePanel />);
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("场景投影与固定文档版本不一致");
  expect(screen.queryByRole("button", { name: "打开场景 候选课件" })).toBeNull();
});

it("does not reset a known position to the first step when its document disappears", async () => {
  const f = fixture();
  const position = await ScenePosition.open(sceneView(f.doc, f.row), "workspace_1");
  bridge.call.mockResolvedValueOnce(makeDoc(position.documentId, 1, { type: "doc", content: [], attrs: {
    archeaxis_scene_position: { schema: "archeaxis.scene-position/v1", workspace_id: "workspace_1",
      scene: { document_id: f.doc.document_id, version: 1, content_sha256: f.doc.content_sha256 }, step: 1, learning_evidence: "NONE" },
  } })).mockRejectedValueOnce(new ApiError(404, "gone"));
  expect(await position.read()).toBe(1);
  await expect(position.read()).rejects.toMatchObject({ status: 404 });
  expect(bridge.call.mock.calls.map(([op]) => op)).toEqual(["document_get", "document_get"]);
});

it.each(["fixed", "other version", "other hash"] as const)("shows only the verified material pinned to a historical lesson (%s)", async receipt => {
  const f = fixture();
  serveSlider(f, "historical");
  const read = bridge.call.getMockImplementation()!;
  const text = "原始光谱 <i>固定值</i>";
  bridge.call.mockImplementation(async (op, p) => op === "document_version" && p.document_id === source.document_id
    ? { ...makeDoc(source.document_id, receipt === "other version" ? 2 : 1, {}),
      content_sha256: receipt === "other hash" ? "b".repeat(64) : source.content_sha256, text_projection: text }
    : read(op, p));
  render(<OpenMaicScenePanel />);
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
  const stage = await screen.findByRole("article", { name: "固定版本课件" });
  expect(stage).toHaveTextContent("绑定历史材料，未自动改用新版");
  bridge.call.mockClear();
  fireEvent.click(within(stage).getByRole("button", { name: "查看固定材料" }));
  if (receipt === "fixed") {
    const original = await within(stage).findByRole("region", { name: "课件固定材料" });
    expect(original).toHaveTextContent("材料版本 1");
    expect(original).toHaveTextContent(text);
    expect(original.querySelector("i")).toBeNull();
    fireEvent.click(within(stage).getByRole("button", { name: "收起固定材料" }));
  } else {
    expect(await screen.findByRole("alert")).toHaveTextContent("场景所绑定的材料版本无法核对");
  }
  expect(stage).not.toHaveTextContent(text);
  expect(bridge.call.mock.calls).toEqual([["document_version", { document_id: source.document_id, version: 1 }]]);
});

it("reader classroom filters by material without loading bodies and resumes the saved historical lesson", async () => {
  const f = fixture();
  const doc = { ...makeDoc(source.document_id, 2, { type: "doc", content: [{ type: "paragraph" }] }),
    title: "光学笔记", text_projection: "第二版" };
  const scene = { document_id: f.doc.document_id, version: f.doc.version, content_sha256: f.doc.content_sha256 };
  const workspace_id = working.server.workspace_id;
  const position = await ScenePosition.open(sceneView(f.doc, f.row), workspace_id);
  const stored = makeDoc(position.documentId, 1, { type: "doc", content: [], attrs: { archeaxis_scene_position: {
    schema: "archeaxis.scene-position/v1", workspace_id, scene, step: 1, learning_evidence: "NONE",
  } } });
  const others = [null, { ...source, document_id: "different" }, { ...source, version: 2 }, { ...source, version: 3 }];
  const unrelated = others.map((_, i) => ({ ...f.doc, document_id: "other_" + i, title: "其他课件" + i }));
  const documents = [doc, stored, f.doc, ...unrelated];
  const reports = documents.map(({ document_id }, i) => i < 2 ? { document_id, status: "not_a_scene_candidate" }
    : { ...f.row, document_id, source_snapshot: i === 2 ? source : others[i - 3] });
  bridge.call.mockImplementation(async (op, p) => {
    if (op === "documents_list") return { documents, snapshot_count: documents.length, next_cursor: null };
    if (op === "sources_list") return { sources: [] };
    if (op === "document_get" && p.document_id === doc.document_id) return doc;
    if (op === "document_get" && p.document_id === position.documentId) return stored;
    if (op === "course_openmaic_package_projection") {
      const scenes = reports.filter(r => p.body.document_ids.includes(r.document_id));
      return { ...f.pack, document_count: scenes.length, scenes };
    }
    if (op === "document_version" && p.document_id === f.doc.document_id && p.version === 1) return f.doc;
    if (op === "document_version" && p.document_id === source.document_id && p.version === 1)
      return { ...makeDoc(source.document_id, 1, {}), ...source, text_projection: "第一版原文" };
    throw new Error(op);
  });
  render(<CanonicalLibrarySpace purpose="reader" initialDocumentId={doc.document_id}/>);
  const editor = await screen.findByRole("textbox", { name: "文档草稿" });
  expect(bridge.call.mock.calls.some(([op]) => op === "course_openmaic_package_projection")).toBe(false);
  bridge.call.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "此材料的课堂" }));
  const room = await screen.findByRole("region", { name: "此材料的课堂" });
  expect(room.closest('[role="dialog"]')).toBeNull();
  expect(screen.queryByRole("dialog",{name:"此材料的课堂"})).toBeNull();
  expect(editor).not.toBeVisible();
  const panel = within(room);
  expect(panel.getByRole("button",{name:"返回阅读"})).toHaveFocus();
  const lesson = await panel.findByRole("button", { name: "打开场景 候选课件" });
  expect(panel.queryByRole("button", { name: /打开场景 其他课件/ })).toBeNull();
  expect(lesson).toHaveTextContent("材料版本 1（历史）");
  expect(lesson).toHaveTextContent("继续讲解");
  expect(bridge.call.mock.calls.map(([op]) => op)).toEqual(["documents_list", "course_openmaic_package_projection"]);
  fireEvent.click(lesson);
  expect(await panel.findByLabelText("讲解步骤")).toHaveTextContent("第 2 / 4 步");
  expect(panel.getByLabelText("固定版本课件")).toHaveTextContent("绑定历史材料");
  fireEvent.click(panel.getByRole("button", { name: "查看固定材料" }));
  expect(await panel.findByRole("region", { name: "课件固定材料" })).toHaveTextContent("第一版原文");
  fireEvent.click(panel.getByRole("button", { name: "下一步讲解" }));
  fireEvent.click(panel.getByRole("button", { name: "返回阅读" }));
  const warning = within(await screen.findByRole("alertdialog"));
  fireEvent.click(warning.getByRole("button", { name: "继续学习" }));
  expect(panel.getByLabelText("讲解步骤")).toHaveTextContent("第 3 / 4 步");
  fireEvent.click(panel.getByRole("button", { name: "不保存本地阅读位置" }));
  fireEvent.click(panel.getByRole("button", { name: "返回阅读" }));
  expect(await screen.findByRole("textbox", { name: "文档草稿" })).toBe(editor);
  expect(screen.getByRole("button",{name:"此材料的课堂"})).toHaveFocus();
  expect(bridge.call.mock.calls.some(([op]) => !["documents_list", "course_openmaic_package_projection",
    "document_version", "document_get"].includes(op))).toBe(false);
});

it.each(["second projection", "scene body", "material body"])("reader classroom refuses changed %s after selection", async fault => {
  const f = fixture();
  serveSlider(f, "historical");
  const read = bridge.call.getMockImplementation()!;
  const wrong = { ...source, content_sha256: "d".repeat(64) };
  let opened = false;
  bridge.call.mockImplementation(async (op, p) => {
    if (op === "course_openmaic_package_projection") {
      const source_snapshot = opened && fault === "second projection" ? wrong : source;
      opened = true;
      return { ...f.pack, scenes: [{ ...f.row, source_snapshot }] };
    }
    if (op === "document_version" && fault === "scene body") f.saved.request_frame = JSON.stringify({ source: wrong });
    if (op === "document_version" && fault === "material body" && p.document_id === source.document_id)
      return { ...makeDoc(source.document_id, 1, {}), ...wrong };
    return read(op, p);
  });
  render(<OpenMaicScenePanel readerSource={{ ...source, version: 2 }} />);
  fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("场景投影与固定文档版本不一致");
  expect(screen.queryByRole("article", { name: "固定版本课件" })).toBeNull();
});

it.each(["fixed", "changed"] as const)("takes a submitted OpenMAIC question to the pinned DeepTutor goal (%s)", async receipt => {
  const f = fixture();
  const quiz = openMaic13Fixture().scenes[1];
  Object.assign(f.scene, quiz, {actions: []});
  Object.assign(f.saved.render, {scene_type: "quiz", renderer: "openmaic-quiz-objective"});
  Object.assign(f.row, {scene_type: "quiz", renderer: "openmaic-quiz-objective"});
  serveSlider(f, "historical");
  const read = bridge.call.getMockImplementation()!;
  const activity = await courseActivity(f.doc, quiz.order, sceneView(f.doc, f.row).questions[0]);
  const answer = JSON.stringify({schema: "archeaxis.openmaic-response/v1", question_type: "single", values: ["guess"]});
  bridge.call.mockImplementation(async (op, p) => {
    if (op === "learning_provider_activity_get") {
      expect(p.activity_id).toBe(activity.activity_id);
      return {schema:"archeaxis.provider-learning-history/v1", activity, material_status:"current",
        question_binding:"client_declared_unverified", provider_identity:"adapter_declared_unverified",
        provider_result_verification:"unverified_client_report", independent_mastery:"not_established", next_cursor:null,
        attempts:[{state:"submitted", attempt_id:"attempt_1", origin_restore_epoch:"epoch_1", created_at:"start", completed_at:"end",
          client_event_id:"event_1", result:{answer, client_event_id:"event_1", provider_correct:null, self_report:false, rating:null}}]};
    }
    if (op === "document_version" && p.document_id === source.document_id && receipt === "changed")
      return {...makeDoc(source.document_id, 1, {}), content_sha256:"d".repeat(64)};
    return read(op,p);
  });
  render(<OpenMaicScenePanel/>);
  fireEvent.click(screen.getByRole("button",{name:"浏览课件"}));
  fireEvent.click(await screen.findByRole("button",{name:"打开场景 候选课件"}));
  const history = await screen.findByRole("button",{name:"读取已保存作答"});
  expect(screen.queryByRole("button",{name:"用学伴复习这道题"})).toBeNull();
  fireEvent.click(history);
  const review = await screen.findByRole("button",{name:"用学伴复习这道题"});
  expect(screen.getByText(/本地评分 0/)).toBeVisible();
  bridge.call.mockClear();
  fireEvent.click(review);
  if (receipt === "changed") {
    expect(await screen.findByRole("alert")).toHaveTextContent("场景所绑定的材料版本无法核对");
    expect(screen.queryByRole("complementary",{name:"伴学助手"})).toBeNull();
    expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["document_version"]);
    return;
  }
  const pane = await screen.findByRole("complementary",{name:"伴学助手"});
  expect(pane).toHaveTextContent("第 1 版");
  const add = await within(pane).findByRole("button",{name:"加入本次学习目标"});
  expect(pane).toHaveTextContent("这是历史材料。学习目标仍保存在本版，开始新练习请打开新版材料。");
  expect(within(pane).queryByRole("button",{name:"保存材料授权"})).toBeNull();
  expect(within(pane).queryByRole("button",{name:"生成一道题目候选"})).toBeNull();
  expect(within(pane).queryByText("从本地题库选择练习")).toBeNull();
  expect(within(pane).getByRole("button",{name:"保存学习草稿"})).toBeEnabled();
  await waitFor(()=>expect(add).toBeEnabled());
  const goal = within(pane).getByLabelText("本次学习目标");
  expect(goal).toHaveValue("");
  fireEvent.change(goal,{target:{value:"保留自己的目标"}});
  fireEvent.click(add);
  expect(goal).toHaveValue("保留自己的目标\n复习第 1 题：选择来源 <script>never()</script>");
  expect(pane.querySelector("script")).toBeNull();
  expect(within(pane).queryByRole("button",{name:"加入本次学习目标"})).toBeNull();
  expect(screen.getByRole("button",{name:"打开场景 候选课件"})).toBeDisabled();
  expect(bridge.call).toHaveBeenCalledWith("document_version",{document_id:source.document_id,version:1});
  expect(bridge.call.mock.calls.every(([op])=>op==="document_version"||op==="document_get")).toBe(true);
});

it("filters only revealed incoming and outgoing relations, without changing the saved graph", async () => {
  const f = diagramFixture(graphScript({
    ...graph,
    nodes: [...graph.nodes, { id: "leaf", label: "Leaf" }],
    edges: [...graph.edges, { id: "link", from: "branch", to: "leaf" }],
  }));
  serveSlider(f);
  render(<OpenMaicScenePanel />);
  fireEvent.click(screen.getByRole("button", { name: "浏览课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开场景 候选课件" }));
  fireEvent.click(await screen.findByRole("button", { name: "打开本地交互预览" }));
  const next = () => fireEvent.click(screen.getByRole("button", { name: "显示下一个节点" }));
  next();
  expect(screen.queryByText("Branch → Leaf")).toBeNull();
  next();
  const focus = screen.getByRole("button", { name: "只看所选节点的连线" });
  fireEvent.click(focus);
  expect(focus).toHaveAttribute("aria-pressed", "true");
  expect(screen.queryByText("Branch → Leaf")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Branch" }));
  expect(screen.getByText("Branch → Leaf")).toBeVisible();
  expect(screen.getByText("System → Branch（Contains）")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Leaf" }));
  expect(screen.queryByText("System → Branch（Contains）")).toBeNull();
  fireEvent.click(focus);
  expect(screen.getByText("System → Branch（Contains）")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "收起上一个节点" }));
  expect(screen.queryByText("Branch → Leaf")).toBeNull();
  expect(document.querySelector("iframe, script")).toBeNull();
});

it("guides a different-material pending request to the real course tools without generating again",async()=>{
  working.pendingMaterial={document_id:"other_material",version:1,content_sha256:"d".repeat(64)};
  bridge.call.mockImplementation(async(op)=>{
    if(op==="documents_list")return {documents:[],next_cursor:null,snapshot_count:0};
    throw new Error("unexpected command "+op);
  });
  render(<OpenMaicScenePanel readerSource={source}/>);
  expect(await screen.findByText(/学习库 → 课程 → 课程工具 → 浏览已存课件/)).toBeVisible();
  expect(screen.queryByRole("button",{name:"用此材料生成课件"})).toBeNull();
  expect(screen.queryByText(/学习与表达 → 课堂与外部课程/)).toBeNull();
  expect(bridge.call.mock.calls.some(([op])=>!["documents_list","course_openmaic_package_projection"].includes(op))).toBe(false);
});

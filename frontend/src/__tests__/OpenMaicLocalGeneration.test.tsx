import { fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { DiagnosticConsole } from "../components/DiagnosticConsole";
import { beginDiagnosticObservation, recordDiagnosticFailure, resetDiagnostics, useDiagnosticState } from "../presentation/diagnostics";
import { ApiError } from "../api/client";
import type { DocumentDto } from "../api/generated/core-contract";
import { OpenMaicLocalGeneration } from "../components/OpenMaicLocalGeneration";
import { OpenMaicScenePanel } from "../components/OpenMaicScenePanel";
import { CanonicalLearningJourneySpace } from "../spaces/CanonicalLearningJourneySpace";
import { LearningDocumentDialog } from "../spaces/LearningDocumentDialog";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { documentPin } from "../presentation/openMaicGeneration";
import { sha256 } from "../presentation/exchangeProof";
import { CoreWorkingStateSession, type WorkingRead } from "../presentation/coreWorkingState";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";

// Configuration read is a distinct read-only channel. Existing operation assertions
// continue to track the real document and provider invocation separately.
const bridge = vi.hoisted(() => ({ call: vi.fn(), model:vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand:(op:string,p?:unknown)=>op==="model_configuration_get"?bridge.model(op,p):bridge.call(op,p) }));

const makeDoc = (id: string, attrs = {}, sha = "a"): DocumentDto => ({
  document_id: id, version: 1, content_sha256: sha.repeat(64), title: "固定资料",
  editor_json: { type: "doc", attrs, content: [] }, text_projection: "固定资料的正文", blocks: [],
  source_id: null, source_revision: null,
});
const material = makeDoc("fixed_material"), target = documentPin(material);
const outlineOperation = "course_openmaic_interactive_outline_generate", sceneOperation = "course_openmaic_scene_generate";
let savedWorkspace: WorkingRead;
let beforeWrite: () => Promise<void>;

async function docId(prefix: string, request: string) {
  const internal = prefix + (await documentRequestIdentity(request)).slice("doc_req_".length);
  return documentRequestIdentity(internal);
}

function fixture({ lostOutlineAck = false, missingOutline = false, wrongScene = false, outlineFailure = 502, reason = "", sceneTimeout = false, lateScene = false } = {}) {
  const documents = new Map([[material.document_id, material]]);
  bridge.call.mockImplementation(async (op, payload = {}) => {
    if (op === "model_configuration_get") return {revision:7,workspace_id:savedWorkspace.workspace_id,restore_epoch:savedWorkspace.restore_epoch,
      profiles:{chosen:{model:"arbitrary-id",protocol:"ollama",credential_ref:null,endpoint:"http://127.0.0.1:11434"},external:{model:"cloud",protocol:"openai-buffered"}},bindings:[{purpose:"course",lane:"deep",profile_id:"chosen"}]};
    if (op === "documents_list") return { documents: [material], next_cursor: null };
    if (op === "document_version") {
      const found = documents.get(payload.document_id);
      if (found && payload.version === 1) return found;
      throw new ApiError(404, "missing");
    }
    if (op === outlineOperation) {
      const body = payload.body;
      expect(savedWorkspace.state.pending_openmaic?.request_id).toBe(body.create_request_id);
      expect(body.source).toEqual(target);
      expect(body.source_text).toBe(material.text_projection);
      expect(body.requirement).toBe("理解间隔复习");
      const id = await docId("openmaic_interactive_outline_generate_", body.create_request_id);
      const doc = makeDoc(id, { archeaxis_openmaic_interactive_outline_generate_candidate: {
        schema: "archeaxis.openmaic-interactive-outline-generate-document/v1", create_request_id: body.create_request_id,
        request_frame: body, human_review_required: true, response_origin: "LOCAL_MODEL_UNVERIFIED",
        outlines: [{ id: "diagram_a", title: "间隔复习图表", type: "interactive" }, { id: "outside", title: "其他能力", type: "future" }],
      } }, "b");
      if (!missingOutline) documents.set(id, doc);
      if (lostOutlineAck) throw Object.assign(new ApiError(outlineFailure, "provider response"), { openMaicReason: reason || undefined });
      return { document: doc, schema: "archeaxis.openmaic-interactive-outline-generate-persistence/v1", human_review_required: true };
    }
    if (op === sceneOperation) {
      if (sceneTimeout) throw new ApiError(504, "scene timeout");
      const body = payload.body, outline = documents.get(body.outline_document_id)!;
      expect(savedWorkspace.state.pending_openmaic?.request_id).toBe(body.create_request_id);
      expect(body.outline).toEqual(documentPin(outline));
      expect(body.source).toEqual(target);
      expect(body.outline_index).toBe(0);
      expect(body).not.toHaveProperty("ground_in_source");
      const id = await docId("openmaic_scene_", body.create_request_id);
      const doc = makeDoc(id, { archeaxis_openmaic_scene_candidate: {
        human_review_required: true, request_frame: JSON.stringify({ source: body.source }),
        derived_metadata: { create_request_id: body.create_request_id, outline_document_id: outline.document_id,
          outline_document_version: outline.version, outline_document_content_sha256: wrongScene ? "d".repeat(64) : outline.content_sha256,
          outline_index: 0, outline_id: "diagram_a" },
      } }, "c");
      documents.set(id, doc);
      if (lateScene) throw new ApiError(504, "late scene");
      return { document: doc, schema: "archeaxis.openmaic-interactive-persistence/v1", human_review_required: true };
    }
    throw new Error(`unexpected operation ${op}`);
  });
}

async function mount(inClassroom: boolean | "directory" = false) {
  const session = new CoreWorkingStateSession({
    read: async () => structuredClone(savedWorkspace),
    write: async ({ workspace_id, restore_epoch, state_revision, state }) => {
      await beforeWrite();
      expect({ workspace_id, restore_epoch, state_revision }).toEqual({ workspace_id: savedWorkspace.workspace_id,
        restore_epoch: savedWorkspace.restore_epoch, state_revision: savedWorkspace.state_revision });
      savedWorkspace = { ...savedWorkspace, state_revision: state_revision + 1, state: structuredClone(state) };
      return structuredClone(savedWorkspace);
    },
    clearSaved: async () => { throw new Error("unexpected document write"); },
    recover: async () => { throw new Error("unexpected workspace restore"); },
  });
  await session.load();
  const open = vi.fn();
  const { container, unmount } = render(<CoreWorkingStateProvider session={session}>
    {inClassroom === "directory" ? <CanonicalLearningJourneySpace pageId="07" libraryTabs onOpenPage={vi.fn()}/>
      : inClassroom ? <OpenMaicScenePanel /> : <OpenMaicLocalGeneration blocked={false} onBusy={vi.fn()} onOpen={open} />}
  </CoreWorkingStateProvider>);
  if (inClassroom !== "directory") container.querySelector("section[aria-label=本地课件生成]")!.closest("details")!.open = true;
  return { open, unmount };
}

it("starts a guided course only with the chosen local model and a current reviewed material pin",async()=>{
  const scope={workspace_id:savedWorkspace.workspace_id,restore_epoch:savedWorkspace.restore_epoch};
  const model={...scope,revision:7,profiles:{chosen:{model:"lesson",protocol:"ollama",credential_ref:null,endpoint:"http://127.0.0.1:11434"}},bindings:[{purpose:"course",lane:"deep",profile_id:"chosen"}]};
  bridge.model.mockResolvedValue(model);
  const doc={...material,source_id:"s1",source_revision:"1".repeat(64)};
  const pin=(i:number)=>({source_id:"s"+i,source_revision:String(i).repeat(64),anchor_id:"anchor"+i,
    quote:doc.text_projection,origin:"lab"+i+".example"});
  const decision={...scope,...documentPin(doc),issue_id:"pressure",target:pin(1),subject:"pressure",
    unit:"kPa",action:"confirmed",evidence:[pin(2),pin(3)],expected_revision:2,note:""};
  bridge.call.mockImplementation(async (op)=>{
    if(op==="course_list")return {items:[],next_cursor:null};
    if(op==="documents_list")return {documents:[doc],next_cursor:null};
    if(op==="document_version")return doc;
    if(op==="model_configuration_get")return model;
    if(op==="material_review_read")return {...scope,status:"confirmed",revision:3,confirmed_for_course:true,human_checked:true,
      record:{decision,revision:3,recorded_at:"2026-12-19 10:10:00"},
      locations:[1,2,3].map(i=>({...pin(i),position:{type:"text",start:0,end:new TextEncoder().encode(doc.text_projection).length}}))};
    if(op==="course_openmaic_outline_generate")throw new ApiError(503,"offline");
    throw new Error(op);
  });
  await mount("directory");
  fireEvent.click(await screen.findByRole("button",{name:"用资料生成 AI 课程"}));
  fireEvent.click(await screen.findByRole("button",{name:"读取可用资料"}));
  fireEvent.change(await screen.findByLabelText("用于生成的资料"), {target:{value:doc.document_id}});
  const issue=await screen.findByLabelText("资料库中的疑点名称");
  expect(screen.queryByLabelText("使用已确认的资料校对结果")).toBeNull();
  fireEvent.change(screen.getByLabelText("生成目标"),{target:{value:"理解压力"}});
  fireEvent.change(issue,{target:{value:"pressure"}});
  const create=screen.getByRole("button",{name:"确认在本机生成大纲"});
  expect(create).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"读取本版校对结果"}));
  await screen.findByText(/已确认 · 第 1 版/);
  await screen.findByText(/已绑定课程模型：lesson/);
  expect(screen.queryByLabelText("生成模型")).toBeNull();
  expect(create).toBeEnabled();
  fireEvent.click(create);
  await waitFor(()=>expect(calls("course_openmaic_outline_generate")).toHaveLength(1));
  expect(calls("material_review_read")).toHaveLength(2);
  expect(calls("model_configuration_get")).toHaveLength(2);
  expect(calls("course_openmaic_outline_generate")[0][1].body).toMatchObject({
    source:documentPin(doc),require_confirmed_review:true,confirmed_review:{issue_id:"pressure",revision:3},
    local_profile:{...scope,revision:7,profile_id:"chosen"},
  });
});

async function enter(inClassroom = false) {
  const mounted = await mount(inClassroom);
  fireEvent.click(screen.getByRole("button", { name: "读取可用资料" }));
  fireEvent.change(await screen.findByLabelText("用于生成的资料"), { target: { value: material.document_id } });
  await screen.findByText(/使用固定版本 固定资料 · v1/);
  fireEvent.change(screen.getByLabelText("生成目标"), { target: { value: "理解间隔复习" } });
  fireEvent.change(screen.getByLabelText("大纲类型"), { target: { value: "interactive" } });
  return mounted;
}

const calls = (operation: string) => (operation==="model_configuration_get"?bridge.model:bridge.call).mock.calls.filter(([op]) => op === operation);

function checkRequestNumber(id: string) {
  expect(screen.queryByText(id)).not.toBeInTheDocument();
  const button = screen.getByRole("button", {name:"查看诊断：课件生成请求"});
  const view = render(<DiagnosticConsole/>);
  fireEvent.click(button);
  const target = view.container.querySelector('li[data-diagnostic-selected="true"] details[open] pre');
  expect(target).toHaveTextContent(id);
  view.unmount();
}

beforeEach(() => {
  bridge.model.mockReset();bridge.model.mockImplementation(async()=>({revision:7,workspace_id:savedWorkspace.workspace_id,restore_epoch:savedWorkspace.restore_epoch,
    profiles:{chosen:{model:"arbitrary-id",protocol:"ollama",credential_ref:null,endpoint:"http://127.0.0.1:11434"},external:{model:"cloud",protocol:"openai-buffered"}},bindings:[{purpose:"course",lane:"deep",profile_id:"chosen"}]}));
  resetDiagnostics();
  bridge.call.mockReset();
  savedWorkspace = { schema: "archeaxis.ui-working-state/v1", workspace_id: "a".repeat(32), restore_epoch: "initial",
    state_revision: 0, state: { drafts: {}, opened_documents: [], active_document: null, page_id: "07", pending_original: null },
    draft_digests: {}, pending_document_id: null, recovery_candidates: null, recovery_requires_confirmation: false };
  beforeWrite = async () => {};
});

it("clears stale prompts when the material, section or goal changes", async () => {
  fixture();
  await enter();
  expect(screen.queryByText(/请选择资料的已保存版本/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "确认在本机生成大纲" }));
  const section = await screen.findByLabelText("要生成的章节");
  expect(screen.getByRole("status")).toHaveTextContent("大纲已保存");
  fireEvent.change(section, { target: { value: "diagram_a" } });
  expect(screen.queryByText(/请选择一节|选择一节/)).toBeNull();
  fireEvent.change(screen.getByLabelText("生成目标"), { target: { value: "换一个学习目标" } });
  expect(screen.queryByLabelText("要生成的章节")).toBeNull();
  expect(screen.queryByText(/大纲已保存/)).toBeNull();
  expect(calls(outlineOperation)).toHaveLength(1);
  expect(calls(sceneOperation)).toHaveLength(0);
});

it("keeps the verified version, actual stage and exactly one action together", async () => {
  fixture();
  await enter();
  const controls = within(screen.getByRole("group", {name:"生成进度"}));
  function step(message:RegExp, action:string, enabled:boolean) {
    expect(controls.getByText(/使用固定版本/)).toHaveTextContent("固定资料 · v1");
    expect(controls.getByRole("status")).toHaveTextContent(message);
    expect(controls.getAllByRole("button")).toHaveLength(1);
    const button = controls.getByRole("button", {name:action});
    if (enabled) expect(button).toBeEnabled();
    else expect(button).toBeDisabled();
    return button;
  }
  fireEvent.change(screen.getByLabelText("生成目标"), {target:{value:"   "}});
  step(/填写生成目标/, "确认在本机生成大纲", false);
  fireEvent.change(screen.getByLabelText("生成目标"), {target:{value:"理解间隔复习"}});
  fireEvent.click(step(/待生成大纲/, "确认在本机生成大纲", true));
  const section = await screen.findByLabelText("要生成的章节");
  step(/大纲已保存/, "确认在本机生成所选章节", false);
  fireEvent.change(section,{target:{value:"diagram_a"}});
  fireEvent.click(step(/待生成章节/, "确认在本机生成所选章节", true));
  await controls.findByRole("button", {name:"打开本次生成的课件"});
  step(/课件已保存/, "打开本次生成的课件", true);
  expect(calls(outlineOperation)).toHaveLength(1);
  expect(calls(sceneOperation)).toHaveLength(1);
});

it("shows the pinned version when refreshing the list until the newer version is selected", async () => {
  fixture();
  await enter();
  const newer = { ...material, version: 2, content_sha256: "d".repeat(64) };
  bridge.call.mockResolvedValueOnce({ documents: [newer], next_cursor: null });
  fireEvent.click(screen.getByRole("button", { name: "读取可用资料" }));
  const option = await screen.findByRole("option", { name: "固定资料 · v2" });
  const select = screen.getByLabelText<HTMLSelectElement>("用于生成的资料");
  expect(select.selectedOptions[0]).toHaveTextContent("固定资料 · v1");
  expect(screen.getByText(/使用固定版本/)).toHaveTextContent("固定资料 · v1");
  expect(screen.queryByText(/请选择资料的已保存版本/)).toBeNull();
  bridge.call.mockResolvedValueOnce(newer);
  fireEvent.change(select, { target: { value: (option as HTMLOptionElement).value } });
  await screen.findByText(/使用固定版本 固定资料 · v2/);
  expect(select.selectedOptions[0]).toHaveTextContent("固定资料 · v2");
  expect(calls("document_version").at(-1)?.[1]).toEqual({ document_id: material.document_id, version: 2 });
  expect(calls(outlineOperation)).toHaveLength(0);
  expect(calls(sceneOperation)).toHaveLength(0);
});

it("uses the explicitly chosen local profile for both confirmations without starting on selection", async () => {
  fixture();
  await enter();
  await screen.findByText(/已绑定课程模型：arbitrary-id/);
  expect(screen.queryByLabelText("生成模型")).toBeNull();
  expect(screen.queryByRole("option",{name:/cloud/})).toBeNull();
  expect(calls(outlineOperation)).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "确认在本机生成大纲" }));
  const section = await screen.findByLabelText("要生成的章节");
  expect(calls(outlineOperation)[0][1].body).toMatchObject({model:"arbitrary-id",local_profile:{profile_id:"chosen",revision:7}});
  fireEvent.change(section, { target: { value: "diagram_a" } });
  expect(calls(sceneOperation)).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "确认在本机生成所选章节" }));
  await screen.findByRole("button", { name: "打开本次生成的课件" });
  expect(calls(sceneOperation)[0][1].body).toMatchObject({model:"arbitrary-id",local_profile:{profile_id:"chosen",revision:7}});
  expect(calls(sceneOperation)).toHaveLength(1);
});

it("stops before saving a pending request when a selected model becomes stale", async()=>{
  fixture();await enter();
  await screen.findByText(/已绑定课程模型：arbitrary-id/);
  bridge.model.mockResolvedValueOnce({revision:8,profiles:{}});
  fireEvent.click(screen.getByRole("button",{name:"确认在本机生成大纲"}));
  await screen.findByText(/模型配置已变化/);
  expect(calls(outlineOperation)).toHaveLength(0);
  expect(savedWorkspace.state.pending_openmaic).toBeFalsy();
});

it("requires two explicit confirmations and opens just the verified saved scene", async () => {
  fixture();
  const { open } = await enter();
  expect(calls(outlineOperation)).toHaveLength(0);
  const outline = screen.getByRole("button", { name: "确认在本机生成大纲" });
  fireEvent.click(outline);
  fireEvent.click(outline);
  const choice = await screen.findByLabelText("要生成的章节");
  expect(calls(outlineOperation)).toHaveLength(1);
  expect(calls(sceneOperation)).toHaveLength(0);
  expect(screen.getByRole("option", { name: /其他能力/ })).toBeDisabled();
  fireEvent.change(choice, { target: { value: "diagram_a" } });
  expect(calls(sceneOperation)).toHaveLength(0);
  const generate = screen.getByRole("button", { name: "确认在本机生成所选章节" });
  fireEvent.click(generate);
  fireEvent.click(generate);
  fireEvent.click(await screen.findByRole("button", { name: "打开本次生成的课件" }));
  expect(calls(sceneOperation)).toHaveLength(1);
  expect(open).toHaveBeenCalledWith({ document_id: await docId("openmaic_scene_", calls(sceneOperation)[0][1].body.create_request_id),
    version: 1, content_sha256: "c".repeat(64) });
});

it.each([false, true])("recovers a lost outline acknowledgement only by GET (missing: %s)", async missingOutline => {
  fixture({ lostOutlineAck: true, missingOutline });
  await enter();
  fireEvent.click(screen.getByRole("button", { name: "确认在本机生成大纲" }));
  const check = await screen.findByRole("button", { name: "核对原生成结果" });
  expect(screen.queryByRole("button", { name: "准备新的生成请求" })).toBeNull();
  fireEvent.click(check);
  if (missingOutline) await screen.findByText("还没查到匹配的结果，已保留原请求。");
  else await screen.findByLabelText("要生成的章节");
  expect(calls(outlineOperation)).toHaveLength(1);
  expect(calls(sceneOperation)).toHaveLength(0);
  const reads = calls("document_version");
  expect(reads.at(-1)?.[1]).toEqual({ document_id: await docId("openmaic_interactive_outline_generate_",
    calls(outlineOperation)[0][1].body.create_request_id), version: 1 });
});

it.each(["match", "changed outline", "wrong section", "changed material", "late result", "unknown result"])("reopens a timed-out section after restart without regenerating the outline (%s)", async scenario => {
  fixture({ sceneTimeout: scenario !== "late result", lateScene: scenario === "late result" });
  const first = await enter();
  fireEvent.click(screen.getByRole("button", { name: "确认在本机生成大纲" }));
  fireEvent.change(await screen.findByLabelText("要生成的章节"), { target: { value: "diagram_a" } });
  fireEvent.click(screen.getByRole("button", { name: "确认在本机生成所选章节" }));
  await screen.findByRole("button", { name: "准备新的生成请求" });
  first.unmount();
  const prior = structuredClone(savedWorkspace.state.pending_openmaic!);
  if (prior.target.kind !== "scene") throw new Error("missing section checkpoint");
  if (scenario === "changed outline") prior.target.outline.content_sha256 = "d".repeat(64);
  if (scenario === "wrong section") prior.target.section_id = "another";
  if (scenario === "changed material") prior.material.version++;
  if (scenario === "unknown result") bridge.call.mockRejectedValueOnce(new ApiError(503, "unavailable"));
  savedWorkspace.state.pending_openmaic = prior;
  await mount();
  fireEvent.click(screen.getByRole("button", { name: "准备新的生成请求" }));
  if (scenario === "match") {
    expect(await screen.findByLabelText("要生成的章节")).toHaveValue("diagram_a");
    expect(screen.getByLabelText("用于生成的资料")).toHaveValue(material.document_id);
    expect(screen.getByLabelText("生成目标")).toHaveValue("理解间隔复习");
    expect(screen.getByLabelText("大纲类型")).toHaveValue("interactive");
    expect(screen.getByRole("button", { name: "确认在本机生成所选章节" })).toBeEnabled();
    expect(savedWorkspace.state.pending_openmaic).toBeUndefined();
  } else {
    expect(await screen.findByRole("alert")).toHaveTextContent("保留原请求");
    expect(screen.queryByLabelText("要生成的章节")).toBeNull();
    expect(savedWorkspace.state.pending_openmaic).toEqual(prior);
    if (scenario === "late result") {
      fireEvent.click(screen.getByRole("button", { name: "核对原生成结果" }));
      expect(await screen.findByRole("button", { name: "打开本次生成的课件" })).toBeEnabled();
      expect(savedWorkspace.state.pending_openmaic).toBeUndefined();
    }
  }
  expect(calls(outlineOperation)).toHaveLength(1);
  expect(calls(sceneOperation)).toHaveLength(1);
});

it("keeps a returned scene with mismatched outline provenance out of the reader", async () => {
  fixture({ wrongScene: true });
  const { open } = await enter();
  fireEvent.click(screen.getByRole("button", { name: "确认在本机生成大纲" }));
  fireEvent.change(await screen.findByLabelText("要生成的章节"), { target: { value: "diagram_a" } });
  fireEvent.click(screen.getByRole("button", { name: "确认在本机生成所选章节" }));
  await screen.findByText(/原请求结果未知。请先核对，不会自动重试/);
  fireEvent.click(screen.getByRole("button", { name: "核对原生成结果" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("无法核对原结果"));
  expect(screen.queryByRole("button", { name: "打开本次生成的课件" })).toBeNull();
  expect(calls(sceneOperation)).toHaveLength(1);
  expect(open).not.toHaveBeenCalled();
});

it.each([
  ["NO_FINAL_ANSWER", "模型没有返回最终内容。请先核对原结果。", "invalid"],
  ["MODEL_TIMEOUT", "本地模型响应超时。请先核对原结果。", "timeout"],
  ["MODEL_REJECTED", "本地模型拒绝了请求。请检查模型设置。", "invalid"],
] as const)("explains %s without disclosing the response, retrying or storing extra data", async (reason, message, failure) => {
  fixture({ lostOutlineAck: true, missingOutline: true, outlineFailure: reason === "MODEL_REJECTED" ? 422 : 504, reason });
  const view = await enter();
  fireEvent.click(screen.getByRole("button", { name: "确认在本机生成大纲" }));
  expect(await screen.findByText(message)).toBeVisible();
  expect(document.body).not.toHaveTextContent("provider response");
  const prior = savedWorkspace.state.pending_openmaic!;
  expect(prior.observed_failure).toBe(failure);
  expect(JSON.stringify(prior)).not.toContain(reason);
  checkRequestNumber(prior.request_id);
  if (reason === "NO_FINAL_ANSWER") {
    fireEvent.click(screen.getByRole("button", {name:"核对原生成结果"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("模型没有返回最终内容");
    expect(calls(outlineOperation)).toHaveLength(1);
  }
  view.unmount();
  await mount();
  expect(screen.getByRole("button", { name: "准备新的生成请求" })).toBeEnabled();
  if (reason === "NO_FINAL_ANSWER") expect(document.body).not.toHaveTextContent("超时");
  expect(calls(outlineOperation)).toHaveLength(1);
});

it("opens measurements on the original diagnostic only, including after a missing-result check", async () => {
  fixture({ missingOutline: true });
  await enter();
  const error = new ApiError(504, "本地模型未完成课件生成。");
  error.openMaicReason = "NO_FINAL_ANSWER";
  error.openMaicMeasurements = {finish_reason:"length", max_tokens:2048, usage:{output_tokens:2048}};
  bridge.call.mockImplementationOnce(async operation => {
    recordDiagnosticFailure(operation, error, beginDiagnosticObservation());
    recordDiagnosticFailure(operation, new ApiError(503, "other"), beginDiagnosticObservation());
    throw error;
  });
  fireEvent.click(screen.getByRole("button", {name:"确认在本机生成大纲"}));
  expect(await screen.findByText("模型没有返回最终内容。请先核对原结果。")).toBeVisible();
  const request = savedWorkspace.state.pending_openmaic!;
  expect(JSON.stringify(request)).not.toContain("max_tokens");
  const panel = render(<DiagnosticConsole/>);
  expect(document.body).not.toHaveTextContent("max_tokens");
  function check() {
    fireEvent.click(screen.getByRole("button", {name:"查看诊断：课件生成请求"}));
    expect(panel.container.querySelectorAll("li")).toHaveLength(2);
    const pre = panel.container.querySelector('li[data-diagnostic-selected="true"] details[open] pre');
    expect(JSON.parse(pre!.textContent!)).toMatchObject({status:504,
      details:{request_id:request.request_id, model:error.openMaicMeasurements}});
  }
  check();
  fireEvent.click(screen.getByRole("button", {name:"核对原生成结果"}));
  expect(await screen.findByRole("alert")).toHaveTextContent("还没查到匹配的结果");
  check();
  expect(calls(outlineOperation)).toHaveLength(1);
  expect(savedWorkspace.state.pending_openmaic).toEqual(request);
});

it.each([false, true])("waits for acknowledgement and checks the same request after cold remount (observed timeout: %s)", async observedTimeout => {
  fixture({ lostOutlineAck: true, missingOutline: observedTimeout, outlineFailure: observedTimeout ? 504 : 502 });
  const { unmount } = await enter();
  let acknowledge!: () => void;
  const writeStarted = vi.fn();
  const gate = new Promise<void>(resolve => { acknowledge = resolve; });
  beforeWrite = async () => { writeStarted(); await gate; };
  fireEvent.click(screen.getByRole("button", { name: "确认在本机生成大纲" }));
  await waitFor(() => expect(writeStarted).toHaveBeenCalledOnce());
  expect(calls(outlineOperation)).toHaveLength(0);
  acknowledge();
  const outcome = observedTimeout ? /未收到可用结果。请先核对原结果/ : /原请求结果未知/;
  await screen.findByText(outcome);
  const pending = savedWorkspace.state.pending_openmaic!;
  expect(pending).toMatchObject({ origin_restore_epoch: "initial", material: target,
    target: { kind: "interactive_outline", goal_sha256: expect.stringMatching(/^[0-9a-f]{64}$/) },
    observed_failure: observedTimeout ? "timeout" : null });
  expect(JSON.stringify(pending)).not.toMatch(/理解间隔复习|固定资料的正文/);
  const readsBeforeCold = calls("document_version").length;
  unmount();
  await mount();
  checkRequestNumber(pending.request_id);
  expect(screen.getByText(outcome)).toBeVisible();
  expect(calls("document_version")).toHaveLength(readsBeforeCold);
  expect(calls(outlineOperation)).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "核对原生成结果" }));
  if (observedTimeout) await screen.findByText(/还没查到匹配的结果/);
  else await screen.findByLabelText("要生成的章节");
  expect(calls("document_version")[readsBeforeCold][1]).toEqual({
    document_id: await docId("openmaic_interactive_outline_generate_", pending.request_id), version: 1,
  });
  expect(savedWorkspace.state.pending_openmaic).toEqual(observedTimeout ? pending : undefined);
  expect(calls(outlineOperation)).toHaveLength(1);
  expect(calls(sceneOperation)).toHaveLength(0);
});

it("keeps the course form in the teaching area and preserves edits through Escape", async () => {
  fixture();
  await enter(true);
  const form = screen.getByRole("region", { name: "本地课件生成" });
  expect(screen.getByRole("navigation", { name: "场景文档" })).not.toContainElement(form);
  expect(form.closest(".fusion-scene-main")).toBeInTheDocument();
  const goal = screen.getByLabelText("生成目标");
  goal.focus();
  fireEvent.keyDown(goal, { key: "Escape", keyCode:229 });
  expect(goal).toHaveFocus();
  expect(form.closest("details")).toHaveAttribute("open");
  fireEvent.keyDown(goal, { key: "Escape" });
  const trigger = screen.getByText("从资料生成课件");
  expect(trigger).toHaveFocus();
  expect(form.closest("details")).not.toHaveAttribute("open");
  fireEvent.click(trigger);
  expect(screen.getByLabelText("生成目标")).toHaveValue("理解间隔复习");
  expect(screen.getByLabelText("用于生成的资料")).toHaveValue(material.document_id);
  expect(calls(outlineOperation)).toHaveLength(0);
  expect(calls(sceneOperation)).toHaveLength(0);
});

it("keeps the classroom generation controls mounted through journal acknowledgement and cold recovery", async () => {
  fixture({ lostOutlineAck: true });
  const warm = await enter(true);
  fireEvent.click(screen.getByRole("button", { name: "确认在本机生成大纲" }));
  await screen.findByText(/原请求结果未知/);
  const pending = savedWorkspace.state.pending_openmaic!;
  expect(calls(outlineOperation)).toHaveLength(1);
  warm.unmount();

  await mount(true);
  checkRequestNumber(pending.request_id);
  fireEvent.click(screen.getByRole("button", { name: "核对原生成结果" }));
  await screen.findByLabelText("要生成的章节");
  expect(savedWorkspace.state.pending_openmaic).toBeUndefined();
  expect(calls(outlineOperation)).toHaveLength(1);
});

// Local prompt editing. Only the explicit save and the normal generation journal may write.
const promptOutline = "course_openmaic_outline_generate";
const promptOriginal = "给初学者讲清预印本的评审状态。\n  Format: Slides\n练习：一道判断题\n/no_think";
const promptEdited = "验收：能指出需要另查的版本信息。\n" + promptOriginal;
const promptV2 = { ...material, version: 2, content_sha256: "d".repeat(64), text_projection: "仅在第二版出现的正文" };
const promptDraft = { original: promptOriginal, candidate: promptEdited, material: target, mode: "lesson" };
const promptDialog = { name: "增强提示词" };
const promptGoal = () => screen.getByLabelText<HTMLTextAreaElement>("生成目标");
const promptButton = (name: string) => screen.getByRole("button", { name });

function expectNoPromptRequests() {
  for (const op of [promptOutline, outlineOperation, sceneOperation]) expect(calls(op)).toHaveLength(0);
  expect(savedWorkspace.state.pending_openmaic).toBeUndefined();
}


// A completed outline has no pending request after restart. Use the ordinary material picker.
async function savedOutlineFixture(fault = "") {
  const id = "saved_outline_request";
  const source = { ...material, version: 5, content_sha256: "5".repeat(64), text_projection:
    fault === "over budget" ? "汉".repeat(2731) : fault === "boundary" ? "汉".repeat(2730)+"ab" : "保留第五版正文" };
  const latest = { ...source, version: 6, content_sha256: "6".repeat(64), text_projection: "新版不能替换" };
  const requirement = "核对预印本的出版状态";
  const frame = {
    ...(fault==="reviewed" ? {confirmed_review:{issue_id:"pressure",revision:3}} : {}),
    create_request_id: id, model: null, requirement, schema: "archeaxis.openmaic-outline-generate/v1",
    source: { content_sha256: source.content_sha256, document_id: source.document_id, version: source.version },
    source_text: fault === "wrong source text" ? latest.text_projection : source.text_projection,
  };
  const rows = [{ id: "scene_1", type: "slide", title: "出版状态" }, { id: "scene_2", type: "quiz", title: "核对出版状态" }];
  const workerRows = rows.map(row => ({...row,description:"与资料核对",keyPoints:[]}));
  if (fault === "swapped worker rows") workerRows.reverse();
  const saved = {
    schema: "archeaxis.openmaic-outline-generate-document/v1", create_request_id: id,
    request_frame: frame, generation_route: "local_model", model_call: "INVOKED",
    generation_request_sha256: fault === "request hash" ? "f".repeat(64) : await sha256(new TextEncoder().encode(JSON.stringify(frame))),
    active_content_executed: false, rendering_authorized: false,
    human_review_required: true, response_origin: "LOCAL_MODEL_UNVERIFIED", outlines: rows,
    worker_document: { status: "CANDIDATE", request_id: id, data: { outlines: workerRows } },
  };
  const outlineId = await docId("openmaic_outline_generate_", fault === "wrong request" ? "other" : id);
  const outline = makeDoc(outlineId, { archeaxis_openmaic_outline_generate_candidate: saved }, "b");
  outline.title = "同名材料";
  const other = { ...makeDoc("same_title", {}, "c"), title: outline.title };
  let moved = fault === "stale outline";
  bridge.call.mockImplementation(async (op, p = {}) => {
    if (op === "material_review_read") return {
      workspace_id:savedWorkspace.workspace_id,restore_epoch:savedWorkspace.restore_epoch,
      status:"unreviewed",revision:0,record:null,locations:[],human_checked:false,confirmed_for_course:false,
    };
    if (op === "documents_list") return { documents: [other, ...(fault==="stale source" ? [latest] : []), outline], next_cursor: null };
    if (op === "document_get" && p.document_id === source.document_id) return fault==="stale source" ? latest : source;
    if (op === "ui_state_read") return { ...savedWorkspace,
      workspace_id: fault === "other workspace" ? "d".repeat(32) : savedWorkspace.workspace_id,
      restore_epoch: fault === "restored" ? "different" : savedWorkspace.restore_epoch,
      recovery_requires_confirmation: fault === "unconfirmed recovery" };
    if (op === "document_get" && p.document_id === outlineId) return moved ? { ...outline, version: 2 } : outline;
    if (op === "document_version" && p.version === 1 && p.document_id === other.document_id) return other;
    if (op === "document_version" && p.version === 1 && p.document_id === outlineId) return outline;
    if (op === "document_version" && p.version === 5 && p.document_id === source.document_id)
      return fault === "source hash" ? { ...source,content_sha256:"0".repeat(64) } : source;
    if (op === sceneOperation) throw new ApiError(503, "offline");
    throw new Error("unexpected operation " + op);
  });
  const {unmount}=await mount();
  expect(bridge.call).not.toHaveBeenCalled();
  fireEvent.click(promptButton("读取可用资料"));
  const select = await screen.findByLabelText("用于生成的资料");
  fireEvent.change(select,{target:{value:other.document_id}});
  await screen.findByText(/使用固定版本 同名材料 · v1/);
  expect(screen.queryByRole("button",{name:"打开已存大纲"})).toBeNull();
  fireEvent.change(select,{target:{value:outlineId}});
  const reopen = await screen.findByRole("button",{name:"打开已存大纲"});
  return {unmount,reopen,source,outline,requirement,select,move:()=>{moved=true;}};
}

it("P23 shows only verified chapter titles from an offline replay, never authorizes it or resumes generation",async()=>{
  const id="offline_53", input={schema:"archeaxis.openmaic-outline-replay/v1",request_id:"r_1",source_text:"不显示原文",
    requirement:"不显示提示",reply:{kind:"synthetic_response",value:"不显示回复"}};
  const frame=JSON.stringify(input)+"\n",digest=await sha256(new TextEncoder().encode(frame));
  const chapter={id:"lesson_1",type:"slide",title:"资料与经验"};
  const record={
    schema:"archeaxis.openmaic-outline-document/v1",create_request_id:id,response_origin:"CALLER_DECLARED_UNVERIFIED",
    model_call:"NOT_INVOKED",human_review_required:true,active_content_executed:false,rendering_authorized:false,
    request_frame:frame,input_sha256:digest,outlines:[chapter],
    worker_document:{schema:"archeaxis.openmaic-outline-replay-result/v1",status:"CANDIDATE",
      input,input_sha256:digest,model_call:"NOT_INVOKED",network_performed:false,core_task:"NOT_CONNECTED",
      response_origin_verification:"CALLER_DECLARED_UNVERIFIED",canonical_bindings_verified:false,human_review_required:true,
      active_content_executed:false,data:{outlines:[{...chapter,description:"不显示描述"}]}},
  };
  const doc=makeDoc(await docId("openmaic_outline_",id),{archeaxis_openmaic_outline_candidate:record});
  bridge.call.mockReset().mockResolvedValue(doc);
  const request={kind:"document" as const,page:"07",category:"outline",row:doc};
  const panel=render(<LearningDocumentDialog request={request} onReturn={vi.fn()}/>);
  const dialog=within(await screen.findByRole("dialog",{name:"课堂提纲"}));
  const detail=await dialog.findByRole("article",{name:"固定课堂提纲"});
  expect(detail).toHaveTextContent("离线回放候选");
  expect(detail).toHaveTextContent("资料与经验");
  expect(detail).not.toHaveTextContent("不显示");
  expect(bridge.call.mock.calls).toEqual([
    ["document_version",{document_id:doc.document_id,version:1}],["document_get",{document_id:doc.document_id}],
  ]);
  for (const changed of [{rendering_authorized:true},{request_frame:frame+"\n"},{outlines:[{...chapter,title:"替换内容"}]}]) {
    bridge.call.mockReset().mockResolvedValue(makeDoc(doc.document_id,{archeaxis_openmaic_outline_candidate:{...record,...changed}}));
    panel.rerender(<LearningDocumentDialog request={{...request}} onReturn={vi.fn()}/>);
    expect(await dialog.findByRole("alert")).toHaveTextContent("无法核对已存提纲");
    expect(dialog.queryByRole("article")).toBeNull();
    expect(bridge.call.mock.calls).toEqual([["document_version",{document_id:doc.document_id,version:1}]]);
  }
  panel.unmount();
});
it("P23 reads only fixed outline chapters without taking over the retained generator or accepting a newer outline",async()=>{
  const {outline,source,move,reopen}=await savedOutlineFixture();
  const onReturn=vi.fn(),request={kind:"document" as const,page:"07",category:"outline",row:outline};
  bridge.call.mockClear();
  const panel=render(<LearningDocumentDialog request={request} onReturn={onReturn}/>);
  const dialog=within(await screen.findByRole("dialog",{name:"课堂提纲"}));
  const detail=await dialog.findByRole("article",{name:"固定课堂提纲"});
  expect(detail).toHaveTextContent("核对出版状态");
  expect(detail).toHaveTextContent("第 5 版");
  expect(detail).not.toHaveTextContent(source.text_projection);
  expect(bridge.call.mock.calls).toEqual([
    ["document_version",{document_id:outline.document_id,version:outline.version}],
    ["document_version",{document_id:source.document_id,version:source.version}],
    ["document_get",{document_id:outline.document_id}],
  ]);
  move();
  panel.rerender(<LearningDocumentDialog request={{...request}} onReturn={onReturn}/>);
  expect(await dialog.findByRole("alert")).toHaveTextContent("无法核对已存提纲");
  expect(dialog.queryByText("核对出版状态")).toBeNull();
  fireEvent.click(dialog.getByRole("button",{name:"返回我的资源"}));
  expect(onReturn).toHaveBeenCalledOnce();
  panel.unmount();
  expect(reopen).toBeEnabled();
  expectNoPromptRequests();
});
it("cannot downgrade a reopened reviewed outline to an unchecked chapter",async()=>{
  const {reopen}=await savedOutlineFixture("reviewed");
  fireEvent.click(reopen);
  const sections=await screen.findByLabelText("要生成的章节");
  fireEvent.change(sections,{target:{value:"scene_1"}});
  expect(screen.queryByLabelText("使用已确认的资料校对结果")).toBeNull();
  const submit=promptButton("确认在本机生成所选章节");
  expect(submit).toBeDisabled();
  fireEvent.click(promptButton("读取原校对记录"));
  await screen.findByText(/原大纲的校对决定已失效/);
  expect(calls("material_review_read")).toHaveLength(1);
  expect(submit).toBeDisabled();
  expectNoPromptRequests();
});

it("reopens only the saved result, requires explicit chapter selection and never regenerates the outline",async()=>{
  const {reopen,source,outline,requirement,select}=await savedOutlineFixture();
  expectNoPromptRequests();
  fireEvent.click(reopen);
  const sections=await screen.findByLabelText("要生成的章节");
  await waitFor(()=>expect(sections).toHaveFocus());
  expect(sections).toHaveValue("");
  expect(promptGoal()).toHaveValue(requirement);
  expect((select as HTMLSelectElement).selectedOptions[0]).toHaveTextContent("固定资料 · v5（已固定）");
  expect(screen.getByText(/固定大纲 同名材料 · v1/)).toBeVisible();
  expect(screen.queryByRole("option",{name:"固定资料 · v6"})).toBeNull();
  expect(calls("document_get").map(call=>call[1])).toEqual([{document_id:outline.document_id}]);
  expect(calls("document_version").at(-1)?.[1]).toEqual({document_id:source.document_id,version:5});
  const submit=promptButton("确认在本机生成所选章节");
  expect(submit).toBeDisabled();
  expect(screen.queryByRole("button",{name:"确认在本机生成大纲"})).toBeNull();
  fireEvent.change(sections,{target:{value:"scene_2"}});
  expect(sections).toHaveValue("scene_2");
  expect(submit).toBeDisabled();
  expect(consentBox()).not.toBeChecked();
  fireEvent.click(consentBox());
  expect(submit).toBeEnabled();
  expectNoPromptRequests();
  expect(savedWorkspace.state_revision).toBe(0);
  fireEvent.click(submit);
  await screen.findByRole("button",{name:"核对原生成结果"});
  expect(calls(sceneOperation)).toHaveLength(1);
  expect(calls(sceneOperation)[0][1].body).toMatchObject({
    source:documentPin(source),outline:documentPin(outline),outline_document_id:outline.document_id,outline_index:1,
    ground_in_source:true,
  });
  expect(calls(sceneOperation)[0][1].body).not.toHaveProperty("source_text");
  expect(JSON.stringify(calls(sceneOperation)[0][1].body)).not.toContain(source.text_projection);
  expect(calls(promptOutline)).toHaveLength(0);
  expect(calls(outlineOperation)).toHaveLength(0);
  expect(savedWorkspace.state.pending_openmaic?.target).toMatchObject({kind:"scene",section_id:"scene_2",section_index:1});
});

it.each(["wrong request","request hash","wrong source text","source hash","swapped worker rows",
  "stale outline","other workspace","restored","unconfirmed recovery"])("rejects a stored outline with %s without sending or creating pending state",async fault=>{
  const {reopen,outline,select}=await savedOutlineFixture(fault);
  fireEvent.click(reopen);
  expect(await screen.findByRole("alert")).toHaveTextContent(/无法核对|已变化/);
  expect(promptButton("查看诊断：课件操作错误详情")).toBeEnabled();
  expect(select).toHaveValue(outline.document_id);
  expect(promptGoal()).toHaveValue("");
  expect(screen.queryByLabelText("要生成的章节")).toBeNull();
  expect(savedWorkspace.state_revision).toBe(0);
  expectNoPromptRequests();
});

it("keeps an edited goal and refuses an outline that advances before explicit scene confirmation",async()=>{
  const {reopen,move}=await savedOutlineFixture();
  fireEvent.change(promptGoal(),{target:{value:"我的未保存目标"}});
  fireEvent.click(reopen);
  expect(await screen.findByRole("alert")).toHaveTextContent("当前生成目标");
  expect(promptGoal()).toHaveValue("我的未保存目标");
  expectNoPromptRequests();
  fireEvent.change(promptGoal(),{target:{value:""}});
  fireEvent.click(reopen);
  const sections=await screen.findByLabelText("要生成的章节");
  fireEvent.change(sections,{target:{value:"scene_2"}});
  fireEvent.click(consentBox());
  move();
  fireEvent.click(promptButton("确认在本机生成所选章节"));
  expect(await screen.findByRole("alert")).toHaveTextContent("大纲版本已变化");
  expect(sections).toHaveValue("scene_2");
  expect(savedWorkspace.state_revision).toBe(0);
  expectNoPromptRequests();
});

const quizConsentLabel = "使用固定原文";
const consentBox = () => screen.getByRole("radio",{name:quizConsentLabel});
const submitChapter = () => promptButton("确认在本机生成所选章节");
async function chooseStoredQuiz(fault = "") {
  const saved=await savedOutlineFixture(fault);
  fireEvent.click(saved.reopen);
  const sections=await screen.findByLabelText("要生成的章节");
  fireEvent.change(sections,{target:{value:"scene_2"}});
  return {...saved,sections};
}

it("shows the exact original at the UTF-8 limit, clears permission on section change and sends nothing by previewing",async()=>{
  const {source,sections}=await chooseStoredQuiz("boundary");
  expect(submitChapter()).toBeDisabled();
  const summary=screen.getByText("查看出题原文 · 固定资料 · v5 · 8192 字节");
  fireEvent.click(summary);
  const preview=screen.getByLabelText("本次出题原文");
  expect(preview).toHaveValue(source.text_projection);
  expect(preview).toHaveAttribute("readonly");
  expect(consentBox()).not.toBeChecked();
  fireEvent.click(consentBox());
  expect(submitChapter()).toBeEnabled();
  fireEvent.change(sections,{target:{value:"scene_1"}});
  expect(screen.queryByRole("radio",{name:quizConsentLabel})).toBeNull();
  expect(submitChapter()).toBeEnabled();
  fireEvent.change(sections,{target:{value:"scene_2"}});
  expect(consentBox()).not.toBeChecked();
  expect(submitChapter()).toBeDisabled();
  expectNoPromptRequests();
  expect(savedWorkspace.state_revision).toBe(0);
});

it("rejects 8193 UTF-8 bytes without clipping or silently switching to outline-only generation",async()=>{
  await chooseStoredQuiz("over budget");
  expect(screen.getByRole("alert")).toHaveTextContent("出题原文超过 8,192 字节，未截断");
  expect(screen.queryByRole("radio",{name:quizConsentLabel})).toBeNull();
  expect(submitChapter()).toBeDisabled();
  fireEvent.click(submitChapter());
  expectNoPromptRequests();
  expect(savedWorkspace.state_revision).toBe(0);
});

it("keeps V5 visible but consumes consent and stops before a stale source can be dispatched",async()=>{
  const {select}=await chooseStoredQuiz("stale source");
  expect((select as HTMLSelectElement).selectedOptions[0]).toHaveTextContent("固定资料 · v5（已固定）");
  expect(screen.getByRole("option",{name:"固定资料 · v6"})).toBeEnabled();
  fireEvent.click(consentBox());
  fireEvent.click(submitChapter());
  expect(await screen.findByRole("alert")).toHaveTextContent("资料版本已变化");
  expect(consentBox()).not.toBeChecked();
  expect(submitChapter()).toBeDisabled();
  expect((select as HTMLSelectElement).selectedOptions[0]).toHaveTextContent("固定资料 · v5（已固定）");
  expectNoPromptRequests();
  expect(savedWorkspace.state_revision).toBe(0);
});

async function quizDocument(id: string, source: DocumentDto, outline: DocumentDto, fault = "") {
  const bytes = new TextEncoder().encode(source.text_projection);
  const context = {
    document: {...documentPin(source), version:fault === "version" ? source.version+1 : source.version},
    excerpt_bytes: bytes.length + (fault === "bytes" ? 1 : 0),
    excerpt_sha256: fault === "digest" ? "0".repeat(64) : await sha256(bytes),
  };
  return makeDoc(await docId("openmaic_scene_",id), {archeaxis_openmaic_scene_candidate:{
    human_review_required:true, request_frame:JSON.stringify({source:documentPin(source)}),
    derived_metadata:{create_request_id:id,outline_document_id:outline.document_id,
      outline_document_version:outline.version,outline_document_content_sha256:outline.content_sha256,
      outline_index:1,outline_id:"scene_2",outline_type:"quiz",
      ...(fault === "missing" ? {} : {source_context:context})},
  }},"c");
}

it.each(["valid","bad response","version","bytes","digest","missing","lost response","missing material"])(
  "requires exact material evidence on receipt and restart, with zero automatic retries (%s)",async scenario=>{
    const {source,outline,unmount}=await chooseStoredQuiz();
    const old=bridge.call.getMockImplementation()!;
    let record:DocumentDto | undefined;
    bridge.call.mockImplementation(async(op,p={})=>{
      if(op===sceneOperation) {
        const id=p.body.create_request_id;
        record=await quizDocument(id,source,outline,scenario);
        if(scenario==="lost response" || scenario==="missing material") throw new ApiError(504,"lost response");
        const document=scenario==="bad response" ? await quizDocument(id,source,outline,"missing")
          : await quizDocument(id,source,outline);
        return {document,schema:"archeaxis.openmaic-quiz-persistence/v1",human_review_required:true};
      }
      if(record && op==="document_version" && p.document_id===record.document_id && p.version===1) return record;
      if(record && scenario==="missing material" && op==="document_version" && p.document_id===source.document_id)
        throw new ApiError(404,"material gone");
      return old(op,p);
    });
    fireEvent.click(consentBox());
    fireEvent.click(submitChapter());
    if(scenario==="valid"){
      expect(await screen.findByRole("button",{name:"打开本次生成的课件"})).toBeEnabled();
      expect(savedWorkspace.state.pending_openmaic).toBeUndefined();
    } else {
      await screen.findByRole("button",{name:"核对原生成结果"});
      expect(screen.queryByRole("button",{name:"打开本次生成的课件"})).toBeNull();
      const pending=structuredClone(savedWorkspace.state.pending_openmaic!);
      expect(pending.request_id).toBe(calls(sceneOperation)[0][1].body.create_request_id);
      expect(pending.request_id).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
      expect(JSON.stringify(pending)).not.toContain(source.text_projection);
      unmount();
      await mount();
      expect(savedWorkspace.state.pending_openmaic).toEqual(pending);
      fireEvent.click(promptButton("核对原生成结果"));
      if(scenario==="lost response" || scenario==="bad response") {
        expect(await screen.findByRole("button",{name:"打开本次生成的课件"})).toBeEnabled();
        expect(savedWorkspace.state.pending_openmaic).toBeUndefined();
      } else {
        expect(await screen.findByRole("alert")).toHaveTextContent("无法核对原结果，已保留原请求");
        if(scenario==="missing material") {
          fireEvent.click(promptButton("准备新的生成请求"));
          await screen.findByText(/无法确认原结果是否已保存/);
        }
        expect(screen.queryByRole("button",{name:"打开本次生成的课件"})).toBeNull();
        expect(savedWorkspace.state.pending_openmaic).toEqual(pending);
      }
    }
    expect(calls(sceneOperation)).toHaveLength(1);
    expect(calls(sceneOperation)[0][1].body.ground_in_source).toBe(true);
    expect(calls(promptOutline)).toHaveLength(0);
    expect(calls(outlineOperation)).toHaveLength(0);
});

it("restores a confirmed missing chapter without reusing the one-shot permission",async()=>{
  const {unmount,outline}=await chooseStoredQuiz();
  const old=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async(op,p={})=>{
    if(op==="document_version" && p.document_id!==material.document_id && p.document_id!==outline.document_id)
      throw new ApiError(404,"not saved");
    return old(op,p);
  });
  fireEvent.click(consentBox());
  fireEvent.click(submitChapter());
  await screen.findByRole("button",{name:"准备新的生成请求"});
  unmount();
  await mount();
  fireEvent.click(promptButton("准备新的生成请求"));
  await screen.findByText(/已恢复原资料/);
  expect(screen.getByLabelText("要生成的章节")).toHaveValue("scene_2");
  expect(consentBox()).not.toBeChecked();
  expect(submitChapter()).toBeDisabled();
  expect(savedWorkspace.state.pending_openmaic).toBeUndefined();
  expect(calls(sceneOperation)).toHaveLength(1);
});

it("clears the quiz basis on refresh, keeps the original selected and never applies it to a new material",async()=>{
  const {source,select}=await chooseStoredQuiz();
  fireEvent.click(consentBox());
  expect(submitChapter()).toBeEnabled();
  const old=bridge.call.getMockImplementation()!;
  const latest={...source,version:6,content_sha256:"6".repeat(64),text_projection:"新版不能替换"};
  bridge.call.mockImplementation(async(op,p={})=>{
    if(op==="documents_list") return {documents:[latest],next_cursor:null};
    if(op==="document_version" && p.document_id===latest.document_id && p.version===6) return latest;
    return old(op,p);
  });
  fireEvent.click(promptButton("读取可用资料"));
  expect(await screen.findByRole("option",{name:"固定资料 · v6"})).toBeEnabled();
  expect((select as HTMLSelectElement).selectedOptions[0]).toHaveTextContent("固定资料 · v5（已固定）");
  expect(consentBox()).not.toBeChecked();
  expect(submitChapter()).toBeDisabled();
  fireEvent.click(consentBox());
  fireEvent.change(select,{target:{value:latest.document_id}});
  await screen.findByText(/使用固定版本 固定资料 · v6/);
  expect(screen.queryByRole("radio",{name:quizConsentLabel})).toBeNull();
  expect(screen.queryByLabelText("要生成的章节")).toBeNull();
  expect(screen.queryByLabelText("本次出题原文")).toBeNull();
  expect(screen.queryByRole("button",{name:"确认在本机生成所选章节"})).toBeNull();
  expectNoPromptRequests();
});

it("keeps outline-only generation explicit and never sends a previously selected excerpt", async () => {
  const {source}=await chooseStoredQuiz();
  expect(screen.getByText(/出题和讲解.*两次/)).toBeVisible();
  const outlineOnly=screen.getByRole("radio",{name:"只用大纲"});
  expect(outlineOnly).not.toBeChecked();
  expect(consentBox()).not.toBeChecked();
  expect(submitChapter()).toBeDisabled();
  fireEvent.click(consentBox());
  fireEvent.click(outlineOnly);
  expect(consentBox()).not.toBeChecked();
  expectNoPromptRequests();
  fireEvent.click(submitChapter());
  await screen.findByRole("button",{name:"核对原生成结果"});
  expect(calls(sceneOperation)).toHaveLength(1);
  const body=calls(sceneOperation)[0][1].body;
  expect(body.source).toEqual(documentPin(source));
  expect(body).not.toHaveProperty("ground_in_source");
  expect(body).not.toHaveProperty("source_text");
  expect(JSON.stringify(body)).not.toContain(source.text_projection);
});


it.each(["Escape","summary"])("EXTRA18 closing via %s drops only quiz permission and keeps the pinned goal",async close=>{
 const {source,requirement,sections}=await chooseStoredQuiz();
 fireEvent.click(consentBox());
 expect(submitChapter()).toBeEnabled();
 const editor=sections.closest("details")!;
 const summary=editor.querySelector("summary")!;
 if(close==="Escape")fireEvent.keyDown(consentBox(),{key:"Escape"});else fireEvent.click(summary);
 expect(editor.open).toBe(false);
 fireEvent.click(summary);
 expect(editor.open).toBe(true);
 expect(promptGoal()).toHaveValue(requirement);
 expect(sections).toHaveValue("scene_2");
 expect(screen.getByLabelText("本次出题原文")).toHaveValue(source.text_projection);
 expect(consentBox()).not.toBeChecked();
 expect(submitChapter()).toBeDisabled();
 expectNoPromptRequests();
});

it.each(["receipt","stored","lost"])("EXTRA18 outline-only quiz rejects unexpected source evidence on %s without retrying",async scenario=>{
 const {source,outline,unmount}=await chooseStoredQuiz();
 const old=bridge.call.getMockImplementation()!;
 let record:DocumentDto|undefined;
 bridge.call.mockImplementation(async(op,p={})=>{
   if(op===sceneOperation){
     const id=p.body.create_request_id;
     record=await quizDocument(id,source,outline,scenario==="receipt"?"missing":"");
     if(scenario==="lost")throw new ApiError(504,"synthetic lost");
     const document=await quizDocument(id,source,outline,scenario==="receipt"?"":"missing");
     return {document,schema:"archeaxis.openmaic-quiz-persistence/v1",human_review_required:true};
   }
   if(record&&op==="document_version"&&p.document_id===record.document_id)return record;
   return old(op,p);
 });
 fireEvent.click(consentBox());
 fireEvent.click(screen.getByRole("radio",{name:"只用大纲"}));
 fireEvent.click(submitChapter());
 await waitFor(()=>expect(calls(sceneOperation)).toHaveLength(1));
 expect(calls(sceneOperation)[0][1].body).not.toHaveProperty("ground_in_source");
 await waitFor(()=>expect(screen.getByLabelText("本地课件生成")).toHaveAttribute("aria-busy","false"));
 expect(screen.queryByRole("button",{name:"打开本次生成的课件"})).toBeNull();
 if(scenario!=="lost")expect(screen.getByRole("alert")).toHaveTextContent("测验回执含未选用的原文，已保留原请求");
 const pending=savedWorkspace.state.pending_openmaic;
 expect(pending?.request_id).toBe(calls(sceneOperation)[0][1].body.create_request_id);
 if(scenario!=="receipt"){
  unmount();await mount();
  fireEvent.click(await screen.findByRole("button",{name:"核对原生成结果"}));
  await waitFor(()=>expect(screen.getByLabelText("本地课件生成")).toHaveAttribute("aria-busy","false"));
  expect(screen.queryByRole("button",{name:"打开本次生成的课件"})).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("测验回执含未选用的原文，已保留原请求");
  expect(savedWorkspace.state.pending_openmaic).toEqual(pending);
 }
 expect(calls(sceneOperation)).toHaveLength(1);
});

it("EXTRA18 accepts an outline-only result with no source evidence on a late readback",async()=>{
 const {source,outline,unmount}=await chooseStoredQuiz();
 const old=bridge.call.getMockImplementation()!;
 let record:DocumentDto|undefined;
 bridge.call.mockImplementation(async(op,p={})=>{
   if(op===sceneOperation){
     record=await quizDocument(p.body.create_request_id,source,outline,"missing");
     throw new ApiError(504,"synthetic lost");
   }
   if(record&&op==="document_version"&&p.document_id===record.document_id)return record;
   return old(op,p);
 });
 fireEvent.click(screen.getByRole("radio",{name:"只用大纲"}));
 fireEvent.click(submitChapter());
 await screen.findByRole("button",{name:"核对原生成结果"});
 unmount();await mount();
 fireEvent.click(await screen.findByRole("button",{name:"核对原生成结果"}));
 expect(await screen.findByRole("button",{name:"打开本次生成的课件"})).toBeEnabled();
 expect(savedWorkspace.state.pending_openmaic).toBeUndefined();
 expect(calls(sceneOperation)).toHaveLength(1);
});

it("locks the original confirmation in flight and dispatches no second request on another click",async()=>{
  await chooseStoredQuiz();
  let release!:()=>void;
  const pause=new Promise<void>(resolve=>{release=resolve;});
  beforeWrite=()=>pause;
  fireEvent.click(consentBox());
  const submit=submitChapter();
  fireEvent.click(submit);
  try {
    expect(submit).toBeDisabled();
    fireEvent.click(submit);
    expect(calls(sceneOperation)).toHaveLength(0);
  } finally { release(); }
  await screen.findByRole("button",{name:"核对原生成结果"});
  expect(calls(sceneOperation)).toHaveLength(1);
  expect(calls(sceneOperation)[0][1].body.ground_in_source).toBe(true);
  expect(savedWorkspace.state.pending_openmaic?.request_id).toBe(calls(sceneOperation)[0][1].body.create_request_id);
});

async function startPrompt(withMaterial = true) {
  fixture();
  const mounted = await mount();
  if (withMaterial) {
    fireEvent.click(promptButton("读取可用资料"));
    fireEvent.change(await screen.findByLabelText("用于生成的资料"), { target: { value: material.document_id } });
    // The goal is present even before the version GET completes.
    await screen.findByText(/使用固定版本 固定资料 · v1/);
  }
  fireEvent.change(promptGoal(), { target: { value: promptOriginal } });
  return mounted;
}

async function openPrompt() {
  const trigger = promptButton("增强提示词");
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = await screen.findByRole("dialog", promptDialog);
  const panel = within(dialog);
  const original = panel.getByLabelText("原文");
  expect(original).toHaveValue(promptOriginal);
  expect(original).toHaveAttribute("readonly");
  const input = panel.getByLabelText<HTMLTextAreaElement>("候选提示词");
  expect(input).toBeEnabled();
  expect(input).not.toHaveAttribute("readonly");
  return { trigger, dialog, panel, input };
}

async function finishPrompt(dialog: HTMLElement, name: string) {
  const button = within(dialog).getByRole("button", { name });
  expect(button).toBeEnabled();
  fireEvent.click(button);
  await waitFor(() => expect(screen.queryByRole("dialog", promptDialog)).toBeNull());
}

async function applyPrompt() {
  const { input, dialog } = await openPrompt();
  fireEvent.change(input, { target: { value: promptEdited } });
  await finishPrompt(dialog, "应用候选");
  expect(promptGoal()).toHaveValue(promptEdited);
}

async function savePrompt() {
  const previous = structuredClone(savedWorkspace);
  const { input, panel } = await openPrompt();
  fireEvent.change(input, { target: { value: promptEdited } });
  expect(savedWorkspace).toEqual(previous);
  expectNoPromptRequests();
  fireEvent.click(panel.getByRole("button", { name: "保存草稿" }));
  await waitFor(() => expect(savedWorkspace.state).toEqual({ ...previous.state, openmaic_prompt_draft: promptDraft }));
  expect(savedWorkspace.state_revision).toBe(previous.state_revision + 1);
  const dialog = screen.queryByRole("dialog", promptDialog);
  if (dialog) await finishPrompt(dialog, "取消");
  expect(promptGoal()).toHaveValue(promptOriginal);
  expectNoPromptRequests();
}

it("allows local comparison without a material, preserves focus on Escape and never calls Core", async () => {
  const prior = structuredClone(savedWorkspace);
  beforeWrite = vi.fn(async () => {});
  await startPrompt(false);
  const { trigger, panel, input } = await openPrompt();
  expect(panel.getByLabelText("提示词资料")).toHaveTextContent("资料待确认");
  expect(input.value).toContain(promptOriginal);
  expect(input.value).not.toBe(promptOriginal);
  fireEvent.change(input, { target: { value: promptEdited } });
  const apply = panel.queryByRole("button", { name: "应用候选" });
  if (apply) expect(apply).toBeDisabled();
  input.focus();
  fireEvent.keyDown(input, { key: "Escape", code: "Escape" });
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(screen.queryByRole("dialog", promptDialog)).toBeNull();
  expect(trigger.closest("details")).toHaveAttribute("open");
  expect(promptGoal()).toHaveValue(promptOriginal);
  expect(bridge.call).not.toHaveBeenCalled();
  expect(beforeWrite).not.toHaveBeenCalled();
  expect(savedWorkspace).toEqual(prior);
});

it("saves a material-free prompt only on explicit request without assigning a source", async () => {
  await startPrompt(false);
  const prior = structuredClone(savedWorkspace);
  const { input, panel } = await openPrompt();
  fireEvent.change(input, { target: { value: promptEdited } });
  expect(savedWorkspace).toEqual(prior);
  fireEvent.click(panel.getByRole("button", { name: "保存草稿" }));
  await waitFor(() => expect(savedWorkspace.state).toEqual({
    ...prior.state, openmaic_prompt_draft: { ...promptDraft, material: null },
  }));
  expect(savedWorkspace.state_revision).toBe(prior.state_revision + 1);
  expect(bridge.call).not.toHaveBeenCalled();
});

function assertPromptPinDiagnostic(binding:HTMLElement,pin:ReturnType<typeof documentPin>) {
  const probe=renderHook(()=>useDiagnosticState());
  fireEvent.click(within(binding).getByRole("button",{name:"查看诊断：提示词资料固定版本"}));
  expect(probe.result.current.entries.find(row=>row.label==="提示词资料固定版本")?.payload).toEqual({
    document_id:pin.document_id,version:pin.version,content_sha256:pin.content_sha256
  });
  probe.unmount();
}
it("keeps the fixed pin outside editable text and preserves input on cancel, apply and undo", async () => {
  const prior = structuredClone(savedWorkspace);
  beforeWrite = vi.fn(async () => {});
  await startPrompt();
  const { panel, dialog, input } = await openPrompt();
  const binding = panel.getByLabelText("提示词资料");
  expect(binding).toHaveTextContent(/v1/i);
  expect(binding).not.toHaveTextContent(target.document_id);
  expect(binding).not.toHaveTextContent(target.content_sha256);
  assertPromptPinDiagnostic(binding,target);
  expect(binding.querySelector("textarea,input,select,[contenteditable=true]")).toBeNull();
  expect(dialog).toHaveTextContent("出处待确认");
  expect(input.value).toContain(promptOriginal);
  for (const hidden of [material.text_projection, target.document_id, target.content_sha256]) {
    expect(input.value).not.toContain(hidden);
  }
  fireEvent.change(input, { target: { value: "取消的草稿" } });
  await finishPrompt(dialog, "取消");
  expect(promptGoal()).toHaveValue(promptOriginal);
  await applyPrompt();
  expectNoPromptRequests();
  fireEvent.click(promptButton("撤销应用"));
  expect(promptGoal()).toHaveValue(promptOriginal);
  expect(beforeWrite).not.toHaveBeenCalled();
  expect(savedWorkspace).toEqual(prior);
  expect(bridge.call.mock.calls.map(([op]) => op)).toEqual(["documents_list", "document_version", "document_version"]);
});

it.each(["mode", "other material", "new version"])("drops an applied draft only when its binding changes (%s)", async change => {
  await startPrompt();
  await applyPrompt();
  const next = change === "new version" ? promptV2 : { ...makeDoc("same_title", {}, "e"), text_projection: "同名不同正文" };
  if (change === "mode") {
    fireEvent.change(screen.getByLabelText("大纲类型"), { target: { value: "interactive" } });
  } else {
    bridge.call.mockResolvedValueOnce({ documents: [next], next_cursor: null });
    fireEvent.click(promptButton("读取可用资料"));
    const select = screen.getByLabelText<HTMLSelectElement>("用于生成的资料");
    await waitFor(() => expect(select.selectedOptions[0]).toHaveTextContent("固定资料 · v1（已固定）"));
    expect(promptGoal()).toHaveValue(promptEdited);
    bridge.call.mockResolvedValueOnce(next);
    fireEvent.change(select, { target: { value: next.document_id } });
    await waitFor(() => expect(select).toHaveValue(next.document_id));
    expect(calls("document_version").at(-1)?.[1]).toEqual({ document_id: next.document_id, version: next.version });
  }
  await waitFor(() => expect(promptGoal()).toHaveValue(promptOriginal));
  const undo = screen.queryByRole("button", { name: "撤销应用" });
  if (undo) expect(undo).toBeDisabled();
  const { input, dialog, panel } = await openPrompt();
  expect(input.value).not.toContain("能指出需要另查的版本信息");
  assertPromptPinDiagnostic(panel.getByLabelText("提示词资料"),change === "mode" ? target : documentPin(next));
  await finishPrompt(dialog, "取消");
  expectNoPromptRequests();
  expect(savedWorkspace.state_revision).toBe(0);
});

it("restores only the saved V1 by explicit choice and submits the edited text once despite a 503", async () => {
  const warm = await startPrompt();
  bridge.call.mockResolvedValueOnce({ documents: [promptV2], next_cursor: null });
  fireEvent.click(promptButton("读取可用资料"));
  await screen.findByRole("option", { name: "固定资料 · v2" });
  await savePrompt();
  const afterSave = structuredClone(savedWorkspace);
  warm.unmount();

  const base = bridge.call.getMockImplementation()!;
  bridge.call.mockClear();
  bridge.call.mockImplementation(async (op, payload = {}) => {
    if (op === "documents_list") return { documents: [promptV2], next_cursor: null };
    if (op === "document_get" || (op === "document_version" && payload.version === 2)) return promptV2;
    if (op === promptOutline) throw new ApiError(503, "model offline");
    return base(op, payload);
  });
  const restored = await mount();
  expect(promptGoal()).not.toHaveValue(promptEdited);
  expect(calls("document_version")).toHaveLength(0);
  expect(screen.queryByRole("dialog", promptDialog)).toBeNull();
  fireEvent.click(promptButton("恢复草稿"));
  await waitFor(() => {
    const modal = screen.queryByRole("dialog", promptDialog);
    expect(modal !== null || promptGoal().value === promptOriginal).toBe(true);
  });
  const dialog = screen.queryByRole("dialog", promptDialog) ?? (await openPrompt()).dialog;
  const recovered = within(dialog);
  expect(recovered.getByLabelText("原文")).toHaveValue(promptOriginal);
  expect(recovered.getByLabelText("候选提示词")).toHaveValue(promptEdited);
  expect(promptGoal()).not.toHaveValue(promptEdited);
  assertPromptPinDiagnostic(recovered.getByLabelText("提示词资料"),target);
  expect(calls("document_version").map(([, payload]) => payload)).toEqual([{ document_id: target.document_id, version: 1 }]);
  expect(calls("document_get")).toHaveLength(0);
  expect(savedWorkspace).toEqual(afterSave);
  await finishPrompt(dialog, "应用候选");
  expect(screen.getByText(/使用固定版本 固定资料 · v1/)).toBeVisible();
  expect(promptGoal()).toHaveValue(promptEdited);
  expect(savedWorkspace).toEqual(afterSave);
  expectNoPromptRequests();

  const submit = promptButton("确认在本机生成大纲");
  fireEvent.click(submit);
  fireEvent.click(submit);
  await screen.findByRole("button", { name: "核对原生成结果" });
  expect(calls(promptOutline)).toHaveLength(1);
  const sent = calls(promptOutline)[0][1].body;
  expect(sent).toMatchObject({ source: target, source_text: material.text_projection, requirement: promptEdited, model: "arbitrary-id", local_profile:{profile_id:"chosen",revision:7} });
  expect(promptGoal()).toHaveValue(promptEdited);
  const pending = savedWorkspace.state.pending_openmaic!;
  expect(pending).toMatchObject({ request_id: sent.create_request_id, material: target, observed_failure: "unavailable" });
  expect(savedWorkspace.state).toMatchObject({ openmaic_prompt_draft: promptDraft });
  const afterFailure = structuredClone(savedWorkspace);
  restored.unmount();

  await mount();
  expect(calls(promptOutline)).toHaveLength(1);
  fireEvent.click(promptButton("核对原生成结果"));
  expect(await screen.findByRole("alert")).toHaveTextContent("已保留原请求");
  expect(calls("document_version").at(-1)?.[1]).toEqual({
    document_id: await docId("openmaic_outline_generate_", sent.create_request_id), version: 1,
  });
  expect(savedWorkspace).toEqual(afterFailure);
  expect(calls(promptOutline)).toHaveLength(1);
  expect(calls(outlineOperation)).toHaveLength(0);
  expect(calls(sceneOperation)).toHaveLength(0);
});

it.each(["missing", "wrong hash", "wrong ID", "latest only"])("does not substitute unavailable saved material (%s)", async issue => {
  const warm = await startPrompt();
  await savePrompt();
  warm.unmount();
  const prior = structuredClone(savedWorkspace);
  bridge.call.mockClear();
  bridge.call.mockImplementation(async op => {
    if (op === "documents_list") return { documents: [promptV2], next_cursor: null };
    if (op === "document_get") return promptV2;
    if (op === "document_version") {
      if (issue === "missing") throw new ApiError(404, "no V1");
      if (issue === "wrong hash") return { ...material, content_sha256: "9".repeat(64) };
      if (issue === "wrong ID") return { ...material, document_id: "same_title_elsewhere" };
      return promptV2;
    }
    throw new Error("unexpected operation " + op);
  });
  await mount();
  const current = "保留我当前正在编辑的目标";
  fireEvent.change(promptGoal(), { target: { value: current } });
  fireEvent.click(promptButton("恢复草稿"));
  expect(await screen.findByRole("alert")).not.toBeEmptyDOMElement();
  expect(calls("document_version").map(([, payload]) => payload)).toEqual([{ document_id: target.document_id, version: 1 }]);
  expect(calls("document_get")).toHaveLength(0);
  expect(promptGoal()).toHaveValue(current);
  fireEvent.click(screen.getByText("查看已存草稿"));
  expect(screen.getByLabelText("已存原文")).toHaveValue(promptOriginal);
  expect(screen.getByLabelText("已存候选")).toHaveValue(promptEdited);
  expect(screen.getByLabelText("已存候选")).toHaveAttribute("readonly");
  expect(screen.queryByRole("button", { name: "应用候选" })).toBeNull();
  expect(screen.queryByText(/使用固定版本/)).toBeNull();
  expect(savedWorkspace).toEqual(prior);
  expectNoPromptRequests();
});

it("keeps usable focus through a pending and acknowledged prompt save, Escape, apply and undo", async () => {
  await startPrompt();
  const prior = structuredClone(savedWorkspace);
  let acknowledge!: () => void;
  const gate = new Promise<void>(resolve => { acknowledge = resolve; });
  beforeWrite = vi.fn(() => gate);
  const { dialog, panel, input, trigger } = await openPrompt();
  fireEvent.change(input, { target: { value: promptEdited } });
  const save = panel.getByRole("button", { name: "保存草稿" });
  const inside = () => {
    const active = document.activeElement;
    // JSDOM can retain a disabled button as activeElement after a native browser would blur it.
    return active instanceof HTMLElement && dialog.contains(active)
      && !active.closest(":disabled,[inert],[hidden],[aria-hidden=true],[aria-disabled=true]");
  };
  // fireEvent.click alone would leave focus on the initially focused field.
  save.focus();
  expect(save).toHaveFocus();
  fireEvent.click(save);
  let duringSave = false;
  try {
    await waitFor(() => expect(beforeWrite).toHaveBeenCalledOnce());
    expect(save).toBeDisabled();
    duringSave = inside();
    expect(savedWorkspace).toEqual(prior);
    expectNoPromptRequests();
  } finally {
    acknowledge();
  }
  await waitFor(() => expect(savedWorkspace.state_revision).toBe(prior.state_revision + 1));
  await waitFor(() => expect(input).toBeEnabled());
  expect(save).toBeDisabled();
  expect({ duringSave, afterSave: inside() }).toEqual({ duringSave: true, afterSave: true });
  expect(panel.getByLabelText("原文")).toHaveValue(promptOriginal);
  expect(input).toHaveValue(promptEdited);
  expect(savedWorkspace.state).toEqual({ ...prior.state, openmaic_prompt_draft: promptDraft });
  const saved = structuredClone(savedWorkspace);

  fireEvent.keyDown(document.activeElement!, { key: "Escape", code: "Escape" });
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(screen.queryByRole("dialog", promptDialog)).toBeNull();
  expect(promptGoal()).toHaveValue(promptOriginal);
  const reopened = await openPrompt();
  expect(reopened.input).toHaveValue(promptEdited);
  reopened.panel.getByRole("button", { name: "应用候选" }).focus();
  await finishPrompt(reopened.dialog, "应用候选");
  await waitFor(() => expect(reopened.trigger).toHaveFocus());
  expect(promptGoal()).toHaveValue(promptEdited);
  const undo = promptButton("撤销应用");
  undo.focus();
  expect(undo).toHaveFocus();
  fireEvent.click(undo);
  await waitFor(() => expect([promptGoal(), reopened.trigger]).toContain(document.activeElement));
  expect(promptGoal()).toHaveValue(promptOriginal);
  expect(screen.queryByRole("button", { name: "撤销应用" })).toBeNull();
  expect(beforeWrite).toHaveBeenCalledOnce();
  expect(savedWorkspace).toEqual(saved);
  expectNoPromptRequests();
});

it("advances only the confirmed draft after each explicit save in the same comparison",async () => {
  await startPrompt();
  const { panel,input,dialog } = await openPrompt();
  const save = panel.getByRole("button",{name:"保存草稿"});
  const rev = savedWorkspace.state_revision;
  for (const [index,text] of [promptEdited,"再次修订",promptEdited].entries()) {
    fireEvent.change(input,{target:{value:text}});
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(savedWorkspace.state_revision).toBe(rev+index+1));
    await waitFor(() => expect(input).toBeEnabled());
    expect(savedWorkspace.state.openmaic_prompt_draft).toEqual({...promptDraft,candidate:text});
    expect(save).toBeDisabled();
  }
  await finishPrompt(dialog,"取消");
  expect(promptGoal()).toHaveValue(promptOriginal);
  expectNoPromptRequests();
});
it("keeps the editable draft and original visible if the workspace write fails", async () => {
  await startPrompt();
  const prior = structuredClone(savedWorkspace);
  beforeWrite = vi.fn(async () => { throw new Error("草稿写入未确认"); });
  const { panel, input } = await openPrompt();
  fireEvent.change(input, { target: { value: promptEdited } });
  fireEvent.click(panel.getByRole("button", { name: "保存草稿" }));
  expect(await screen.findByRole("alert")).not.toBeEmptyDOMElement();
  expect(panel.getByLabelText("原文")).toHaveValue(promptOriginal);
  expect(panel.getByLabelText("候选提示词")).toHaveValue(promptEdited);
  expect(beforeWrite).toHaveBeenCalledOnce();
  expect(savedWorkspace).toEqual(prior);
  expectNoPromptRequests();
});

it("sends a plain goal without saving a prompt draft", async () => {
  fixture();
  const prior = structuredClone(savedWorkspace);
  const writes: WorkingRead["state"][] = [];
  beforeWrite = async () => { writes.push(structuredClone(savedWorkspace.state)); };
  await enter();
  expect(writes).toHaveLength(0);
  expect(savedWorkspace).toEqual(prior);
  fireEvent.click(promptButton("确认在本机生成大纲"));
  await screen.findByLabelText("要生成的章节");
  expect(calls(outlineOperation)).toHaveLength(1);
  expect(calls(outlineOperation)[0][1].body.requirement).toBe("理解间隔复习");
  expect(calls(promptOutline)).toHaveLength(0);
  expect(savedWorkspace.state).toEqual(prior.state);
  for (const state of writes) expect(state).not.toHaveProperty("openmaic_prompt_draft");
});

it.each(["cancel", "end", "late", "unavailable", "timeout", "unknown"] as const)(
  "isolates an old generation after a backup restore (%s)", async scenario => {
    fixture({ lostOutlineAck: true, missingOutline: scenario !== "late",
      outlineFailure: scenario === "unknown" ? 502 : scenario === "timeout" ? 504 : 422 });
    const warm = await enter();
    fireEvent.click(screen.getByRole("button", { name: "确认在本机生成大纲" }));
    await screen.findByRole("button", { name: "核对原生成结果" });
    warm.unmount();
    const frozen = structuredClone(savedWorkspace.state.pending_openmaic!);
    savedWorkspace.restore_epoch = "b".repeat(32);
    await mount();
    expect(screen.queryByRole("button", { name: "准备新的生成请求" })).toBeNull();
    if (scenario === "timeout" || scenario === "unknown") {
      expect(screen.queryByRole("button", { name: "结束旧失败请求" })).toBeNull();
    } else {
      fireEvent.click(screen.getByRole("button", { name: "结束旧失败请求" }));
      const dialog = await screen.findByRole("dialog", { name: "结束旧失败请求？" });
      expect(dialog).not.toHaveTextContent(frozen.request_id);
      expect(within(dialog).getByRole("button",{name:"查看诊断：课件生成请求"})).toBeEnabled();
      expect(document.activeElement).toHaveTextContent("保留请求");
      const before = calls("document_version").length;
      if (scenario === "unavailable") bridge.call.mockRejectedValueOnce(new ApiError(503, "offline"));
      fireEvent.click(within(dialog).getByRole("button", { name: scenario === "cancel" ? "保留请求" : "确认结束" }));
      if (scenario === "cancel") {
        expect(calls("document_version")).toHaveLength(before);
      } else {
        if (scenario === "end") {
          await screen.findByText("旧失败请求已结束。请重新选择资料。");
          expect(savedWorkspace.state.pending_openmaic).toBeUndefined();
          expect(screen.getByLabelText("生成目标")).toHaveValue("");
          expect(screen.queryByText(/使用固定版本/)).toBeNull();
        } else {
          expect(await screen.findByRole("alert")).toHaveTextContent("保留原请求");
        }
        expect(calls("document_version")).toHaveLength(before + 1);
      }
    }
    if (scenario !== "end") expect(savedWorkspace.state.pending_openmaic).toEqual(frozen);
    expect(calls(outlineOperation)).toHaveLength(1);
    expect(calls(sceneOperation)).toHaveLength(0);
  },
);

it("does not substitute an unrelated local profile when the course binding is empty",async()=>{
  fixture();
  bridge.model.mockResolvedValue({revision:7,workspace_id:savedWorkspace.workspace_id,restore_epoch:savedWorkspace.restore_epoch,
    profiles:{chosen:{model:"arbitrary-id",protocol:"ollama",credential_ref:null,endpoint:"http://127.0.0.1:11434"}},bindings:[]});
  await enter();
  await screen.findByText(/尚未绑定可执行的课程深度模型/);
  expect(screen.getByRole("button",{name:"确认在本机生成大纲"})).toBeDisabled();
  expect(screen.queryByLabelText("生成模型")).toBeNull();
  expect(calls(outlineOperation)).toHaveLength(0);
  expect(savedWorkspace.state.pending_openmaic).toBeFalsy();
});

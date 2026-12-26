import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import type { DocumentDto } from "../api/generated/core-contract";
import { OpenMaicScenePanel } from "../components/OpenMaicScenePanel";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { sha256 } from "../presentation/exchangeProof";
import { prepareOfflineLecture, type OfflineLecture } from "../presentation/offlineLecture";
import { sceneView } from "../presentation/openMaicSceneReader";

const bridge = vi.hoisted(() => ({ call:vi.fn(), lookup:vi.fn(), epoch:"restore_1", status:"ready" }));
vi.mock("../api/core",()=>({coreCommand:bridge.call,readInitialScenePosition:bridge.lookup}));
vi.mock("../presentation/useCoreWorkingState",()=>({useOptionalCoreWorkingState:()=>({
  status:bridge.status, state:{}, server:{workspace_id:"workspace_1",restore_epoch:bridge.epoch,recovery_requires_confirmation:false},
})}));
const source = {document_id:"doc_material",version:3,content_sha256:"c".repeat(64)};
const material:DocumentDto = {...source, title:"隔离材料",text_projection:"只应留在来源文档的文字",
  source_id:null,source_revision:null,blocks:[],editor_json:{}};
const create = "course_openmaic_scene_create";
const writes = () => bridge.call.mock.calls.filter(call => call[0] === create);
const raw = "保留原文 <script> & 1 < 2";
const button = (name:string) => screen.getByRole("button",{name});
const click = (name:string) => fireEvent.click(button(name));

async function build({create_request_id:id,request:f}:{create_request_id:string;request:OfflineLecture["frame"]}) {
  const frame = JSON.stringify(f)+"\n";
  const hash = await sha256(new TextEncoder().encode(frame));
  const scene = {id:f.scene_id,stageId:f.stage_id,outlineId:f.outline.id,order:0,type:"slide",
    title:f.outline.title,actions:f.actions,content:{type:"slide",canvas:{id:"one",viewportSize:1000,viewportRatio:0.5625,
      theme:{backgroundColor:"#ffffff",fontColor:"#333333",fontName:"Microsoft YaHei",themeColors:[]},...f.content}}};
  const render = {schema:"archeaxis.openmaic-scene-render/v1",scene_type:"slide",renderer:"openmaic-canvas-text",playable:true};
  const flags = {rendering_authorized:false,human_review_required:true};
  const worker = {...flags,schema:"archeaxis.openmaic-scene-build-result/v1",status:"CANDIDATE",request_id:f.request_id,
    input_sha256:hash,attempt:1,source:f.source,source_binding:"client_declared_unverified",active_content_executed:false,
    authority_effect:"candidate_only",model_call:"NOT_INVOKED",canonical_bindings_verified:false,scene};
  const saved = {...flags,schema:"archeaxis.openmaic-scene-document/v2",source_derivation:"client_declared_unverified",
    create_request_id:id,source_snapshot_status_at_commit:"current",request_frame:frame,input_sha256:hash,worker_document:worker,render};
  const title = "OpenMAIC candidate · "+f.outline.title;
  const document_id = await documentRequestIdentity("openmaic_scene_"+await sha256(new TextEncoder().encode(id)));
  const doc = {...material,document_id,title,text_projection:title,version:1,content_sha256:"a".repeat(64),
    editor_json:{type:"doc",attrs:{archeaxis_openmaic_scene_candidate:saved}}};
  const row = {document_id,document_version:1,document_content_sha256:doc.content_sha256,source_snapshot:f.source,
    status:"recorded",contract_version:saved.schema,scene_type:"slide",renderer:render.renderer,playability:"playable"};
  const pack = {...flags,schema:"archeaxis.openmaic-course-package-projection/v1",renderer_executed:false,document_count:1,scenes:[row]};
  const receipt = {...flags,schema:"archeaxis.openmaic-scene-persistence/v1",document:doc,contract_version:saved.schema,
    answer_secrecy:"not_established",source_derivation:saved.source_derivation,candidate_document_status:"current",worker_invoked:true};
  return {doc,worker,pack,receipt};
}

let stored:Awaited<ReturnType<typeof build>>|undefined;
let current = material;
let issue = "";
beforeEach(()=>{
  bridge.call.mockReset();bridge.lookup.mockReset();bridge.epoch="restore_1";bridge.status="ready";
  stored=undefined;current=material;issue="";
  bridge.lookup.mockImplementation(async id=>stored?.doc.document_id===id ? stored?.doc : null);
  bridge.call.mockImplementation(async (operation,payload)=>{
    if(operation==="documents_list")return {documents:stored?[stored.doc]:[],next_cursor:null};
    if(operation==="document_get" && payload.document_id===source.document_id)return current;
    if(operation==="document_version" && payload.document_id===source.document_id && payload.version===source.version)return material;
    if(operation===create){
      if(issue==="disabled")throw new ApiError(503,"disabled");
      if(issue==="timeout")throw new Error("timeout");
      stored=await build(payload.body);
      if(issue==="lost")throw new Error("lost");
      if(issue==="changed")stored.worker.scene.stageId="another";
      return stored.receipt;
    }
    if(operation==="course_openmaic_package_projection" && stored){
      if(issue==="read error")throw new ApiError(403,"reading denied");
      return stored.pack;
    }
    if(operation==="document_version" && stored && stored.doc.document_id===payload.document_id && payload.version===1)return stored.doc;
    throw new Error(operation);
  });
});

async function preview() {
  const view = render(<OpenMaicScenePanel readerSource={source}/>);
  await screen.findByText(/本批文档暂无可核对的课件/);
  click("手写一页讲解");
  fireEvent.change(await screen.findByLabelText("讲解标题"),{target:{value:"方法与依据"}});
  fireEvent.change(screen.getByLabelText("页面正文"),{target:{value:raw}});
  fireEvent.change(screen.getByLabelText("分段讲解（每行一步）"),{target:{value:"先读材料\n\n再核对推理"}});
  click("预览讲解");
  const body = await screen.findByRole("region",{name:"离线讲解预览"});
  expect(body).toHaveTextContent(raw);
  expect(writes()).toHaveLength(0);
  return view;
}

it("creates only an inert manual candidate, verifies it, opens the exact source and reopens after remount",async()=>{
  const view=await preview();
  click("保存离线课件");
  fireEvent.click(await screen.findByRole("button",{name:"打开已保存课件"}));
  const page=await screen.findByRole("article",{name:"固定版本课件"});
  expect(within(page).getByRole("region",{name:"手写讲解正文"}).textContent).toBe(raw);
  expect(within(page).queryByLabelText("文本幻灯片")).toBeNull();
  expect(page.querySelector("script")).toBeNull();
  expect(page).toHaveTextContent("先读材料");
  const progress=within(page).getByRole("slider",{name:"讲解进度"});
  expect(progress).toHaveValue("1");
  const outline=within(screen.getByRole("navigation",{name:"场景文档"}));
  fireEvent.click(outline.getByRole("button",{name:"转到第 2 步"}));
  expect(progress).toHaveValue("2");
  expect(page).toHaveTextContent("再核对推理");
  fireEvent.change(progress,{target:{value:"1"}});
  expect(outline.getByRole("button",{name:"转到第 1 步"})).toHaveAttribute("aria-current","step");
  expect(writes()).toHaveLength(1);
  click("下一步讲解");
  expect(page).toHaveTextContent("再核对推理");
  click("查看固定材料");
  expect(await within(page).findByRole("region",{name:"课件固定材料"})).toHaveTextContent(material.text_projection);
  expect(writes()).toHaveLength(1);
  const {body}=writes()[0][1];
  expect(body.request.source).toEqual(source);
  expect(JSON.stringify(body)).not.toContain(material.text_projection);
  expect(body.request.content.elements[0].content).toBe("保留原文 &lt;script&gt; &amp; 1 &lt; 2");
  expect(bridge.lookup).toHaveBeenCalledWith(stored!.doc.document_id);
  view.unmount();
  render(<OpenMaicScenePanel readerSource={source}/>);
  fireEvent.click(await screen.findByRole("button",{name:"打开场景 方法与依据"}));
  expect((await screen.findByRole("region",{name:"手写讲解正文"})).textContent).toBe(raw);
  expect(bridge.call.mock.calls.every(([op])=>["documents_list","document_get","document_version",
    create,"course_openmaic_package_projection"].includes(op))).toBe(true);
});

it("reflows only the literal manual page and preserves spacing without decoding twice", async()=>{
  const text = "第一段 &lt;\n\n\n第二段 <b>  &  </b>";
  const {id,frame}=await prepareOfflineLecture(source,{title:"分段",text,speech:""});
  const {doc,pack}=await build({create_request_id:id,request:frame});
  expect(sceneView(doc,pack.scenes[0]).lectureText).toBe(text);
  frame.content.elements[0].rotate = 10;
  const rotated=await build({create_request_id:id,request:frame});
  const view=sceneView(rotated.doc,rotated.pack.scenes[0]);
  expect(view.lectureText).toBeUndefined();
  expect(view.slide?.elements[0].rotate).toBe(10);
});

it.each(["lost","read error"])("reconciles %s by reading the original identity without rewriting",async failure=>{
  await preview();issue=failure;click("保存离线课件");
  const check=await screen.findByRole("button",{name:"核对保存结果"});
  expect(screen.queryByText("保存离线课件")).toBeNull();
  issue="";fireEvent.click(check);
  expect(await screen.findByRole("button",{name:"打开已保存课件"})).toBeEnabled();
  expect(writes()).toHaveLength(1);
});

it("offers an identical retry only after Core confirms absence",async()=>{
  await preview();issue="timeout";click("保存离线课件");
  fireEvent.click(await screen.findByRole("button",{name:"核对保存结果"}));
  const retry=await screen.findByRole("button",{name:"按原请求重试"});
  issue="";fireEvent.click(retry);
  await screen.findByRole("button",{name:"打开已保存课件"});
  expect(writes()).toHaveLength(2);
  expect(writes()[0]).toEqual(writes()[1]);
});

it("finds a late commit on a second read even after the material changes, without a second write",async()=>{
  await preview();issue="timeout";click("保存离线课件");
  fireEvent.click(await screen.findByRole("button",{name:"核对保存结果"}));
  await screen.findByRole("button",{name:"按原请求重试"});
  stored=await build(writes()[0][1].body);
  current={...material,version:4,content_sha256:"d".repeat(64)};
  click("核对保存结果");
  fireEvent.click(await screen.findByRole("button",{name:"打开已保存课件"}));
  expect(await screen.findByRole("article",{name:"固定版本课件"})).toHaveTextContent("绑定历史材料");
  expect(writes()).toHaveLength(1);
});

it("refuses to call a different stored scene a success",async()=>{
  await preview();issue="changed";click("保存离线课件");
  fireEvent.click(await screen.findByRole("button",{name:"核对保存结果"}));
  await screen.findByText(/仍无法核对这次保存/);
  expect(screen.queryByText("打开已保存课件")).toBeNull();
  expect(screen.queryByText("按原请求重试")).toBeNull();
  expect(writes()).toHaveLength(1);
});

it("checks the working state, rechecks the source before submission and isolates restore epochs",async()=>{
  const view=await preview();bridge.status="saving";view.rerender(<OpenMaicScenePanel readerSource={source}/>);
  expect(button("保存离线课件")).toBeDisabled();
  bridge.status="ready";view.rerender(<OpenMaicScenePanel readerSource={source}/>);
  current={...material,version:4};click("保存离线课件");
  await screen.findByText(/当前材料或工作区无法核对/);
  expect(writes()).toHaveLength(0);
  bridge.epoch="restore_2";view.rerender(<OpenMaicScenePanel readerSource={source}/>);
  await waitFor(()=>expect(button("手写一页讲解")).toBeEnabled());
  expect(screen.queryByText(raw)).toBeNull();
});

it("keeps the editable original on a definite capability refusal",async()=>{
  await preview();issue="disabled";click("保存离线课件");
  await screen.findByText(/离线课件组件不可用/);
  click("返回编辑");
  expect(screen.getByLabelText("页面正文")).toHaveValue(raw);
  expect(writes()).toHaveLength(1);
});

it("bounds UTF-8 after escaping and limits the complete request without silent truncation",async()=>{
  const prepare=(text:string,speech="")=>prepareOfflineLecture(source,{title:"离线",text,speech});
  await expect(prepare("&".repeat(3201))).rejects.toThrow("16,000");
  await expect(prepare("原稿","一步\n".repeat(101))).rejects.toThrow("100");
  await expect(prepare("原稿",("字".repeat(5000)+"\n").repeat(18))).rejects.toThrow("拆分");
});

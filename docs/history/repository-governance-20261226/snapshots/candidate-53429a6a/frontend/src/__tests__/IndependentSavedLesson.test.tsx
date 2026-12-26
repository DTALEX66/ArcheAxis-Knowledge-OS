import { webcrypto } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError } from "../api/client";
import { CanonicalLearningSpace } from "../spaces/CanonicalLearningSpace";
import { useLearningStart } from "../spaces/useLearningStart";
import { OpenMaicScenePanel } from "../components/OpenMaicScenePanel";
import { ScenePosition } from "../presentation/openMaicSceneReader";
import { openMaic13Fixture } from "../test/fixtures/openmaicV2";

const io=vi.hoisted(()=>({call:vi.fn(),practice:vi.fn(),review:vi.fn(),route:vi.fn(),
  working:{status:"ready",server:{workspace_id:"workspace_r469",restore_epoch:"one",recovery_requires_confirmation:false},
    state:{pending_reviews:{},learning_drafts:{}}}}));
vi.mock("../api/core",()=>({coreCommand:io.call,readInitialScenePosition:(id:string)=>io.call("document_get",{document_id:id})}));
vi.mock("../presentation/useCoreWorkingState",()=>({useOptionalCoreWorkingState:()=>io.working}));
const source={document_id:"fixed-R469",version:1,content_sha256:"a".repeat(64)};
const scene={document_id:"scene-R469",version:1,content_sha256:"b".repeat(64)};
function Journey(){
  const s=useLearningStart({enabled:true,page:"06",hasCourses:false,onOpenPage:io.route});
  if(s.current&&"scene" in s.current)return <OpenMaicScenePanel initialScene={s.current.scene} initialSourcePin={s.current.sourcePin} resume={s.current.resume}/>;
  return <CanonicalLearningSpace overview={{...s.next,onPractice:io.practice,onReview:io.review}}/>;
}
type Queue="empty"|"restricted"|"unavailable"|"pending";
type Fault="none"|"original missing"|"wrong sha"|"scene missing"|"own position missing";
async function serve(queue:Queue, fault:Fault, hasPosition=true){
  const id=(await ScenePosition.identity(scene,io.working.server.workspace_id)).documentId;
  const render={schema:"archeaxis.openmaic-scene-render/v1",scene_type:"slide",renderer:"openmaic-canvas-text",playable:true};
  const school={...openMaic13Fixture().scenes[0],actions:[{id:"first",type:"speech",text:"第一步"},{id:"second",type:"speech",text:"第二步"}]};
  const document={...scene,title:"OpenMAIC candidate · 记录",text_projection:"课件",editor_json:{type:"doc",content:[],attrs:{
    archeaxis_openmaic_scene_candidate:{schema:"archeaxis.openmaic-scene-document/v2",human_review_required:true,rendering_authorized:false,
      request_frame:JSON.stringify({source}),render,worker_document:{status:"CANDIDATE",human_review_required:true,active_content_executed:false,rendering_authorized:false,scene:school}}
  }}};
  const pos={document_id:id,version:1,content_sha256:"c".repeat(64),title:"课程阅读位置 · 记录",text_projection:"",editor_json:{type:"doc",content:[],attrs:{
    archeaxis_scene_position:{schema:"archeaxis.scene-position/v1",workspace_id:io.working.server.workspace_id,scene,step:1,learning_evidence:"NONE"}
  }}};
  const material={...source,title:"原始观察",text_projection:"固定材料 V1"};
  io.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
    if(op==="documents_list")return {documents:[document,pos],next_cursor:null};
    if(op==="learning_items"){
      if(queue==="unavailable")throw new ApiError(503,"unavailable");
      if(queue==="pending")return new Promise(()=>{});
      return {items:queue==="restricted"?[{item_key:"unrelated",display_title:"其它练习",next_review:"2026-01-01T00:00:00Z"}]:[]};
    }
    if(op==="assessment_get")throw new ApiError(403,"restricted");
    if(op==="document_get"&&p.document_id===id){if(!hasPosition)return null;if(fault==="own position missing")throw new ApiError(503,"missing");return pos;}
    if(op==="document_get"&&p.document_id===source.document_id)return {...material,version:2,content_sha256:"d".repeat(64),text_projection:"新版内容绝不能替代以前的材料"};
    if(op==="document_version"&&p.document_id===scene.document_id&&p.version===1){if(fault==="scene missing")throw new ApiError(404,"missing");return document;}
    if(op==="document_version"&&p.document_id===source.document_id&&p.version===1){
      if(fault==="original missing")throw new ApiError(503,"missing");
      return fault==="wrong sha"?{...material,content_sha256:"e".repeat(64)}:material;
    }
    if(op==="course_openmaic_package_projection")return {schema:"archeaxis.openmaic-course-package-projection/v1",document_count:1,
      renderer_executed:false,rendering_authorized:false,human_review_required:true,scenes:[{document_id:scene.document_id,document_version:1,
        document_content_sha256:scene.content_sha256,status:"recorded",contract_version:"archeaxis.openmaic-scene-document/v2",
        scene_type:"slide",renderer:"openmaic-canvas-text",playability:"playable",source_snapshot:source}]};
    throw Error("unexpected operation: "+op);
  });
}
function noWrite(){
  expect(io.call.mock.calls.every(([op])=>["documents_list","document_version","document_get","learning_items","assessment_get","course_openmaic_package_projection"].includes(op))).toBe(true);
  expect(io.practice).not.toHaveBeenCalled();expect(io.review).not.toHaveBeenCalled();
}
beforeEach(()=>{Object.defineProperty(globalThis,"crypto",{value:webcrypto,configurable:true});vi.clearAllMocks();});
it.each(["restricted","unavailable","pending"] as const)("a verified saved lecture survives its unrelated %s exercise queue",async queue=>{
  await serve(queue,"none");render(<Journey/>);const resume=await screen.findByRole("button",{name:"继续听课"});
  if(queue==="unavailable")expect(screen.getByText(/复习队列未能读取/)).toBeVisible();
  if(queue==="restricted")await waitFor(()=>expect(io.call.mock.calls.some(([op])=>op==="assessment_get")).toBe(true));
  fireEvent.click(resume);
  expect(await screen.findByText("已打开固定场景版本与保存的阅读位置。")).toBeVisible();
  expect(screen.getByLabelText("讲解步骤")).toHaveTextContent("第 2 / 2 步");expect(io.call).toHaveBeenCalledWith("document_version",{document_id:source.document_id,version:1});
  expect(screen.queryByText("新版内容绝不能替代以前的材料")).toBeNull();noWrite();
});
it.each(["original missing","wrong sha","scene missing"] as const)("never reports successful continuation when the %s result cannot match the saved position",async fault=>{
  await serve("empty",fault);render(<Journey/>);fireEvent.click(await screen.findByRole("button",{name:"继续听课"}));
  const alert=await screen.findByRole("alert");expect(alert).toBeVisible();if(fault!=="scene missing")expect(alert).toHaveTextContent("材料 V1，已保留原阅读位置");
  expect(screen.queryByText("已打开固定场景版本与保存的阅读位置。")).toBeNull();expect(screen.queryByRole("article",{name:"固定版本课件"})).toBeNull();noWrite();
});
it("does not turn an unavailable saved position into a continuation",async()=>{
  await serve("empty","own position missing");render(<Journey/>);
  expect(await screen.findByText("无法确认原课或课时位置，已保留原记录。")).toBeVisible();
  expect(screen.queryByRole("button",{name:"继续听课"})).toBeNull();noWrite();
});
it("ordinary explicit historical inspection may show the stored lesson even if its old original is missing; it is not a successful resume",async()=>{
  await serve("empty","original missing",false);render(<OpenMaicScenePanel initialScene={scene}/>);
  expect(await screen.findByRole("article",{name:"固定版本课件"})).toBeVisible();
  expect(screen.queryByText("已打开固定场景版本与保存的阅读位置。")).toBeNull();
  expect(io.call.mock.calls.filter(([op,p])=>op==="document_version"&&p.document_id===source.document_id)).toEqual([]);noWrite();
});

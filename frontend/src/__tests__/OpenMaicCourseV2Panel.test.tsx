import { webcrypto } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
const storage = vi.hoisted(() => ({ prepare: vi.fn(), save: vi.fn(), reopen: vi.fn(), preserve: vi.fn(), call: vi.fn() }));
vi.mock("../presentation/importedCourseStorage", async original => ({ ...await original<typeof import("../presentation/importedCourseStorage")>(),
  prepareCourseImport: storage.prepare, saveCourseImport: storage.save, reopenCourseImport: storage.reopen, preserveCourseOriginal: storage.preserve }));
vi.mock("../api/core", () => ({ coreCommand: storage.call }));
import { ImportedCoursePanel } from "../components/ImportedCoursePanel";
import { parseOpenMaicCourseV2 } from "../adapters/openmaicCourseV2";
import { fixture13Bytes } from "../test/fixtures/openmaicV2";
import { ApiError } from "../api/client";
import type { DocumentDto } from "../api/generated/core-contract";
import { CoreWorkingStateSession, type WorkingRead } from "../presentation/coreWorkingState";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { courseActivity } from "../presentation/importedCourseAttempts";
import type { StoredCourseImport } from "../presentation/importedCourseStorage";

beforeEach(() => { vi.stubGlobal("crypto", webcrypto); Object.values(storage).forEach(fn => fn.mockReset()); });
async function select() {
  const data = fixture13Bytes(), file = new File([data], "manifest.json", { type: "application/json" });
  Object.defineProperty(file, "arrayBuffer", { value: async () => data.slice().buffer });
  await userEvent.setup().upload(screen.getByLabelText("选择课程文件"), file);
}
describe("limited offline v2 course view", () => {
  it("restores the explicit fixed-course position on cold reopen and reads the original quiz attempt", async () => {
    const draft=parseOpenMaicCourseV2(fixture13Bytes());
    const scenes=draft.scenes.map(scene=>({...scene,order:scene.order===0?2:9}));
    const material={document_id:"doc_1",version:3,content_sha256:"a".repeat(64)};
    const doc:DocumentDto={...material,title:"外部课程",source_id:"src_course",source_revision:"b".repeat(64),text_projection:"课程",editor_json:{type:"doc",content:[]},blocks:[]};
    const saved: StoredCourseImport = { document: doc, course: {
      ...draft, scenes, schema: "archeaxis.imported-course/v2", status: "candidate", grounding: "external_unverified",
      human_review_required: true, provenance: {
        adapter: "openmaic-1.3.0-manifest/v2", adapter_upstream_version: "1.3.0", file_name: "manifest.json",
        source_id: "src_course", sha256: "b".repeat(64), byte_length: fixture13Bytes().length,
      },
    }};
    const activity=await courseActivity(doc,9,scenes[1].questions[0]);
    const attempt={attempt_id:"attempt_original",state:"submitted",origin_restore_epoch:"initial",client_event_id:"event_original",
      result:{client_event_id:"event_original",answer:JSON.stringify({schema:"archeaxis.openmaic-response/v1",question_type:"single",values:["source"]}),
        provider_correct:null,rating:null,self_report:false},created_at:"now",completed_at:"now"};
    storage.reopen.mockResolvedValue(saved);
    const positions=new Map<string,DocumentDto>();
    let lastPosition:DocumentDto|undefined;
    storage.call.mockImplementation(async (op:string,payload:any)=>{
      if(op==="documents_list")return {documents:[doc],next_cursor:null};
      if(op==="document_get"){
        const read=positions.get(payload.document_id);
        if(!read)throw new ApiError(404,"absent");
        return structuredClone(read);
      }
      if(op==="document_create"){
        const document_id=await documentRequestIdentity(payload.body.create_request_id);
        lastPosition={...doc,document_id,version:1,title:payload.body.title,editor_json:payload.body.editor_json};
        positions.set(document_id,lastPosition);
        return structuredClone(lastPosition);
      }
      if(op==="learning_provider_activity_get") {
        expect(payload.activity_id).toBe(activity.activity_id);
        return {schema:"archeaxis.provider-learning-history/v1",activity,question_binding:"client_declared_unverified",
          provider_identity:"adapter_declared_unverified",provider_result_verification:"unverified_client_report",independent_mastery:"not_established",
          material_status:"current",next_cursor:null,attempts:[attempt]};
      }
      throw new Error(op);
    });
    async function mount(workspace:string){
      const read:WorkingRead={schema:"archeaxis.ui-working-state/v1",workspace_id:workspace,restore_epoch:"initial",state_revision:0,
        state:{drafts:{},opened_documents:[],active_document:null,page_id:null,pending_original:null},draft_digests:{},
        pending_document_id:null,recovery_candidates:null,recovery_requires_confirmation:false};
      const session=new CoreWorkingStateSession({read:async()=>read,write:vi.fn(),clearSaved:vi.fn(),recover:vi.fn()});
      await session.load();
      const mounted=render(<CoreWorkingStateProvider session={session}><ImportedCoursePanel/></CoreWorkingStateProvider>);
      const user=userEvent.setup();
      await user.click(screen.getByRole("button",{name:"浏览已保存文档"}));
      await user.click(await screen.findByRole("button",{name:"打开 外部课程"}));
      await waitFor(()=>expect(screen.getByRole("button",{name:"保存课程位置"})).toBeEnabled());
      return {mounted,user};
    }
    const workspace="e".repeat(32);
    const first=await mount(workspace);
    expect(screen.getByText("第 1 / 2 节")).toBeVisible();
    await first.user.click(screen.getByRole("button",{name:"下一节"}));
    await first.user.click(screen.getByRole("button",{name:"上一节"}));
    await first.user.click(screen.getByRole("button",{name:"下一节"}));
    expect(storage.call.mock.calls.filter(([op])=>op==="document_create")).toHaveLength(0);
    await first.user.click(screen.getByRole("button",{name:"保存课程位置"}));
    await screen.findByText("课程位置已保存并读回。");
    expect(lastPosition?.editor_json).toEqual({type:"doc",content:[],attrs:{archeaxis_imported_course_position:{
      schema:"archeaxis.imported-course-position/v1",workspace_id:workspace,course:material,scene_order:9,learning_evidence:"NONE"}}});
    expect(lastPosition?.document_id).not.toBe(doc.document_id);
    first.mounted.unmount();
    const second=await mount(workspace);
    expect(screen.getByText("第 2 / 2 节")).toBeVisible();
    await second.user.click(screen.getByRole("button",{name:"读取已保存作答"}));
    expect(await screen.findByText("已提交：原件")).toBeVisible();
    second.mounted.unmount();
    const other=await mount("f".repeat(32));
    expect(screen.getByText("第 1 / 2 节")).toBeVisible();
    other.mounted.unmount();
    expect(storage.call.mock.calls.filter(([op])=>op==="document_create")).toHaveLength(1);
    expect(storage.call.mock.calls.some(([op])=>op==="document_draft"||op==="learning_provider_attempt_submit")).toBe(false);
  });
  it("plays a positioned text slide followed by quiz feedback without a Core write", async () => {
    storage.prepare.mockResolvedValue({ draft: parseOpenMaicCourseV2(fixture13Bytes()), requestId: "preview" });
    render(<ImportedCoursePanel />); await select();
    expect(await screen.findByText("核对原件 & 来源")).toBeVisible();
    expect(screen.getByLabelText("文本幻灯片")).toBeVisible();
    expect(document.querySelector("script, img, iframe")).toBeNull();
    const user = userEvent.setup(); await user.click(screen.getByRole("button", { name: "下一节" }));
    await user.click(screen.getByLabelText("原件"));
    await user.click(screen.getByRole("button", { name: "核对课件参考答案" }));
    expect(screen.getByText(/与课件参考答案一致/)).toHaveTextContent("不代表掌握");
    await user.click(screen.getByRole("button", { name: "上一节" }));
    await user.click(screen.getByRole("button", { name: "下一节" }));
    expect(screen.getByLabelText("原件")).toBeChecked();
    expect(storage.call).not.toHaveBeenCalled();
    expect(screen.getByText(/作答暂不保存，也不记录掌握/)).toBeInTheDocument();
  });
  it("offers explicit original custody for unsupported inputs without creating a candidate", async () => {
    storage.prepare.mockRejectedValue(new Error("unsupported media"));
    storage.preserve.mockResolvedValue({ sourceId: "source1", sha256: "a".repeat(64) });
    render(<ImportedCoursePanel />); await select();
    await userEvent.setup().click(await screen.findByRole("button", { name: "仅保全课程原件" }));
    expect(await screen.findByText(/原件已保全并读回核对/)).toHaveTextContent("未创建课程");
    expect(storage.preserve).toHaveBeenCalledTimes(1);
    expect(storage.save).not.toHaveBeenCalled();
  });
  it("records a version-bound answer and reads it again after remount without replay", async () => {
    const course: StoredCourseImport["course"] = {
      ...parseOpenMaicCourseV2(fixture13Bytes()), schema: "archeaxis.imported-course/v2", status: "candidate",
      grounding: "external_unverified", human_review_required: true, provenance: {
        adapter: "openmaic-1.3.0-manifest/v2", adapter_upstream_version: "1.3.0", file_name: "manifest.json",
        source_id: "src_course", sha256: "b".repeat(64), byte_length: fixture13Bytes().length,
      },
    };
    const saved: StoredCourseImport = { document: { document_id: "doc_1", version: 1, content_sha256: "a".repeat(64),
      title: "外部课程", source_id: "src_course", source_revision: "b".repeat(64), text_projection: "课程",
      editor_json: { type: "doc", content: [] }, blocks: [] }, course };
    storage.prepare.mockResolvedValue({ draft: course, requestId: "preview" });
    storage.save.mockResolvedValue(saved); storage.reopen.mockResolvedValue(saved);
    let activity: any, attemptId = "", submission: any;
    storage.call.mockImplementation(async (op: string, payload: any) => {
      if (op === "learning_provider_activity_create") {
        activity = payload.body;
        return { schema: "archeaxis.provider-learning-activity/v1", activity, duplicate: false,
          material_status: "current", question_binding: "client_declared_unverified", provider_identity: "adapter_declared_unverified", independent_mastery: "not_established" };
      }
      if (op === "learning_provider_attempt_start") {
        attemptId = payload.body.attempt_id;
        return { schema: "archeaxis.provider-learning-attempt/v1", activity_id: activity.activity_id, attempt_id: attemptId,
          state: "pending", origin_restore_epoch: "epoch", duplicate: false, material_status: "current" };
      }
      if (op === "learning_provider_attempt_submit") {
        submission = payload.body;
        return { schema: "archeaxis.provider-learning-result/v1", activity_id: activity.activity_id, attempt_id: attemptId, ...submission,
          duplicate: false, material_status: "current", question_binding: "client_declared_unverified", provider_result_verification: "unverified_client_report", independent_mastery: "not_established" };
      }
      if (op === "learning_provider_activity_get") return { schema: "archeaxis.provider-learning-history/v1", activity,
        question_binding: "client_declared_unverified", provider_identity: "adapter_declared_unverified", provider_result_verification: "unverified_client_report",
        independent_mastery: "not_established", material_status: "current", next_cursor: null,
        attempts: [{ attempt_id: attemptId, state: "submitted", origin_restore_epoch: "epoch", client_event_id: submission.client_event_id,
          result: submission, client_cancel_id: null, created_at: "now", completed_at: "now" }] };
      if (op === "documents_list") return { documents: [{ document_id: "doc_1", title: "外部课程" }], next_cursor: null };
      throw new Error(op);
    });
    const first = render(<ImportedCoursePanel />); await select();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "保全原件并保存课程候选" }));
    await user.click(await screen.findByRole("button", { name: "下一节" }));
    await user.click(screen.getByRole("button", { name: "开始记录本次作答" }));
    await screen.findByText(/已开始记录/);
    await user.click(screen.getByLabelText("原件"));
    await user.click(screen.getByRole("button", { name: "保存作答" }));
    expect(await screen.findByText(/本次作答已保存并读回核对/)).toHaveTextContent("未建立独立掌握");
    expect(submission.provider_correct).toBeNull();
    first.unmount(); render(<ImportedCoursePanel />);
    await user.click(screen.getByRole("button", { name: "浏览已保存文档" }));
    await user.click(await screen.findByRole("button", { name: "打开 外部课程" }));
    await user.click(await screen.findByRole("button", { name: "下一节" }));
    await user.click(screen.getByRole("button", { name: "读取已保存作答" }));
    expect(await screen.findByText(/以下记录按尝试编号分页/)).toHaveTextContent("不是供体评分或独立掌握");
    expect(storage.call.mock.calls.filter(([op]) => op === "learning_provider_attempt_submit")).toHaveLength(1);
  });
});

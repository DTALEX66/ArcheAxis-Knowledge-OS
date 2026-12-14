import { webcrypto } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
const storage = vi.hoisted(() => ({ prepare: vi.fn(), save: vi.fn(), reopen: vi.fn(), preserve: vi.fn(), call: vi.fn() }));
vi.mock("../presentation/importedCourseStorage", async original => ({ ...await original<typeof import("../presentation/importedCourseStorage")>(),
  prepareCourseImport: storage.prepare, saveCourseImport: storage.save, reopenCourseImport: storage.reopen, preserveCourseOriginal: storage.preserve }));
vi.mock("../api/core", () => ({
  coreCommand: storage.call,
  async readInitialScenePosition(document_id: string) {
    try { return await storage.call("document_get", { document_id }); }
    catch (error) {
      if (error instanceof ApiError && error.status === 404 && error.message === "absent") return null;
      throw error;
    }
  },
}));
import { ImportedCoursePanel, Question } from "../components/ImportedCoursePanel";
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

const currentRestoreEpoch = "c".repeat(32);

function draftReceipt(activity: Awaited<ReturnType<typeof courseActivity>>, attemptId: string,
  draft?: { request_id: string; expected_revision: number; values: string[] }) {
  return { schema: "archeaxis.openmaic-answer-draft/v1", activity_id: activity.activity_id, attempt_id: attemptId,
    binding: { workspace_id: "b".repeat(32), origin_restore_epoch: currentRestoreEpoch,
      activity_id: activity.activity_id, attempt_id: attemptId, material: activity.material, ...activity.question },
    revision: draft ? draft.expected_revision + 1 : 0, request_id: draft?.request_id ?? null, values: draft?.values ?? null };
}

it("keeps an unconfirmed quiz answer protected, retries exactly, and restores the same input after a cold mount", async () => {
  const first = await reopenedQuestion();
  let draft: { request_id: string; expected_revision: number; values: string[] } | undefined;
  const attemptId = "draft_attempt";
  storage.call.mockImplementation(async (op, request) => {
    expect(request.activity_id).toBe(first.activity.activity_id);
    if (op === "learning_provider_activity_get") return {
      schema: "archeaxis.provider-learning-history/v1", activity: first.activity, question_binding: "client_declared_unverified",
      provider_identity: "adapter_declared_unverified", provider_result_verification: "unverified_client_report",
      independent_mastery: "not_established", material_status: "current", next_cursor: null,
      attempts: [{ attempt_id: attemptId, origin_restore_epoch: currentRestoreEpoch, state: "pending", result: null,
        client_event_id: null, client_cancel_id: null, created_at: "now", completed_at: null }],
    };
    expect(request.attempt_id).toBe(attemptId);
    if (op === "learning_provider_answer_draft_read") return draftReceipt(first.activity, attemptId, draft);
    expect(op).toBe("learning_provider_answer_draft_write");
    if (!draft) {
      draft = structuredClone(request.body);
      throw new Error("dropped draft acknowledgement");
    }
    expect(request.body).toEqual(draft);
    return draftReceipt(first.activity, attemptId, draft);
  });
  await first.user.click(screen.getByRole("button", { name: "读取已保存作答" }));
  await first.user.click(await screen.findByRole("button", { name: "继续此尝试" }));
  await screen.findByText(/已继续原尝试；/);
  await first.user.click(screen.getByLabelText("原件"));
  await waitFor(() => expect(first.onDirtyChange).toHaveBeenLastCalledWith(true));
  await first.user.click(screen.getByRole("button", { name: "保存答案草稿" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("同请求重试");
  expect(screen.getByRole("button", { name: "保存作答" })).toBeDisabled();
  expect(first.onDirtyChange).toHaveBeenLastCalledWith(true);
  await first.user.click(screen.getByRole("button", { name: "重试保存同一草稿" }));
  await screen.findByText(/答案草稿已保存/);
  await waitFor(() => expect(first.onDirtyChange).toHaveBeenLastCalledWith(false));
  first.mounted.unmount();

  const cold = await reopenedQuestion();
  await cold.user.click(screen.getByRole("button", { name: "读取已保存作答" }));
  await cold.user.click(await screen.findByRole("button", { name: "继续此尝试" }));
  await screen.findByText(/恢复已保存的答案草稿/);
  expect(screen.getByLabelText("原件")).toBeChecked();
  expect(cold.onDirtyChange).toHaveBeenLastCalledWith(false);
  expect(storage.call.mock.calls.map(([op]) => op)).toEqual([
    "learning_provider_activity_get", "learning_provider_answer_draft_read", "learning_provider_answer_draft_write",
    "learning_provider_answer_draft_write", "learning_provider_activity_get", "learning_provider_answer_draft_read",
  ]);
});

async function reopenedQuestion(onDirtyChange = vi.fn(), question = parseOpenMaicCourseV2(fixture13Bytes()).scenes[1].questions[0]) {
  const doc: DocumentDto = {
    document_id: "course_reopened", version: 2, content_sha256: "a".repeat(64),
    title: "保存的课程", source_id: "src_course", source_revision: "b".repeat(64),
    text_projection: "课程", editor_json: { type: "doc", content: [] }, blocks: [],
  };
  const activity = await courseActivity(doc, 7, question);
  const read: WorkingRead = {
    schema: "archeaxis.ui-working-state/v1", workspace_id: "b".repeat(32), restore_epoch: currentRestoreEpoch, state_revision: 0,
    state: { drafts: {}, opened_documents: [], active_document: null, page_id: null, pending_original: null },
    draft_digests: {}, pending_document_id: null, recovery_candidates: null, recovery_requires_confirmation: false,
  };
  const session = new CoreWorkingStateSession({ read: async () => read, write: vi.fn(), clearSaved: vi.fn(), recover: vi.fn() });
  await session.load();
  const mounted = render(<CoreWorkingStateProvider session={session}>
    <Question question={question} group="restored-question" stored={{ document: doc }} order={7} onDirtyChange={onDirtyChange} />
  </CoreWorkingStateProvider>);
  return { activity, mounted, onDirtyChange, user: userEvent.setup() };
}

describe("saved OpenMAIC pending attempts", () => {
  const pendingRow = (attempt_id: string, origin_restore_epoch = currentRestoreEpoch) => ({
    attempt_id, origin_restore_epoch, state: "pending", result: null, client_event_id: null,
    client_cancel_id: null, created_at: "2026-12-03T08:00:00Z", completed_at: null,
  });
  const remembered = [pendingRow("attempt_a"), pendingRow("attempt_b"), pendingRow("attempt_orphan", "initial")];

  it("withdraws the old draft success on edit and keeps a competing revision until an explicit save", async () => {
    const { activity, user, onDirtyChange } = await reopenedQuestion(vi.fn(), {
      id: "distance", type: "short_answer", question: "距离是多少？",
    });
    const id = "draft_conflict";
    const writes: number[] = [];
    let revision = 0;
    storage.call.mockImplementation(async (op, req) => {
      if (op === "learning_provider_activity_get") return {
        schema: "archeaxis.provider-learning-history/v1", activity, question_binding: "client_declared_unverified",
        provider_identity: "adapter_declared_unverified", provider_result_verification: "unverified_client_report",
        independent_mastery: "not_established", material_status: "current", next_cursor: null, attempts: [pendingRow(id)],
      };
      expect(req.attempt_id).toBe(id);
      if (op === "learning_provider_answer_draft_read") return draftReceipt(activity, id,
        revision ? { request_id: "other", expected_revision: 1, values: ["另一窗口"] } : undefined);
      expect(op).toBe("learning_provider_answer_draft_write");
      writes.push(req.body.expected_revision);
      if (req.body.expected_revision !== revision) throw new ApiError(409, "answer draft revision changed");
      revision++;
      return draftReceipt(activity, id, req.body);
    });
    await user.click(screen.getByRole("button", { name: "读取已保存作答" }));
    await user.click(await screen.findByRole("button", { name: "继续此尝试" }));
    const answer = screen.getByLabelText("你的回答");
    const save = await screen.findByRole("button", { name: "保存答案草稿" });
    await user.type(answer, "5");
    await user.click(save);
    await screen.findByText(/答案草稿已保存/);
    await user.type(answer, " 秒差距");
    expect(screen.queryByText(/答案草稿已保存/)).toBeNull();
    revision = 2; // Another window saved revision 2 from revision 1.
    await user.click(save);
    expect(await screen.findByRole("alert")).toHaveTextContent("其他窗口更新");
    expect(screen.queryByText(/答案草稿已保存/)).toBeNull();
    expect(answer).toHaveValue("5 秒差距");
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(writes).toEqual([0, 1]);
    await user.click(save);
    await screen.findByText(/答案草稿已保存/);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(writes).toEqual([0, 1, 2]);
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it("omits choice scoring from short-answer history without hiding pending work", async () => {
    const { activity, user } = await reopenedQuestion(vi.fn(), {
      id: "short", type: "short_answer", question: "如何换算？",
    });
    storage.call.mockResolvedValueOnce({
      schema: "archeaxis.provider-learning-history/v1", activity, question_binding: "client_declared_unverified",
      provider_identity: "adapter_declared_unverified", provider_result_verification: "unverified_client_report",
      independent_mastery: "not_established", material_status: "current", next_cursor: null, attempts: [pendingRow("short_work")],
    });
    await user.click(screen.getByRole("button", { name: "读取已保存作答" }));
    expect(await screen.findByRole("button", { name: "继续此尝试" })).toBeEnabled();
    expect(screen.queryByText(/按原课件在本机计分/)).toBeNull();
    expect(storage.call.mock.calls.map(([op]) => op)).toEqual(["learning_provider_activity_get"]);
  });

  it("keeps old results and drafts with duplicate labels read-only, without regrading or starting a new attempt", async () => {
    const question = parseOpenMaicCourseV2(fixture13Bytes()).scenes[1].questions[0];
    question.options![1].label = question.options![0].label;
    const { activity, user, onDirtyChange } = await reopenedQuestion(vi.fn(), question);
    const answer = JSON.stringify({ schema: "archeaxis.openmaic-response/v1", question_type: "single", values: ["guess"] });
    storage.call.mockImplementation(async (op, request) => {
      expect(request.activity_id).toBe(activity.activity_id);
      if (op === "learning_provider_activity_get") return {
        schema: "archeaxis.provider-learning-history/v1", activity, question_binding: "client_declared_unverified",
        provider_identity: "adapter_declared_unverified", provider_result_verification: "unverified_client_report",
        independent_mastery: "not_established", material_status: "current", next_cursor: null,
        attempts: [pendingRow("attempt_a"), { ...pendingRow("attempt_b"), state: "submitted", completed_at: "now",
          client_event_id: "evt_1", result: { answer, client_event_id: "evt_1", provider_correct: null, self_report: false, rating: null } }],
      };
      expect(op).toBe("learning_provider_answer_draft_read");
      return draftReceipt(activity, "attempt_a", { request_id: "draft_1", expected_revision: 0, values: ["source"] });
    });
    expect(screen.getByText(/选项文字重复/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "核对课件参考答案" })).toBeNull();
    expect(screen.queryByRole("button", { name: /开始.*作答/ })).toBeNull();
    for (const option of screen.getAllByRole("radio")) expect(option).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "读取已保存作答" }));
    expect(await screen.findByText(/已提交：第 2 项/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "查看原草稿" }));
    await waitFor(() => expect(screen.getAllByRole("radio")[0]).toBeChecked());
    expect(screen.getAllByRole("radio")[0]).toBeDisabled();
    expect(screen.queryByRole("button", { name: /^(保存作答|保存答案草稿|取消本次)$/ })).toBeNull();
    expect(screen.queryByText(/OpenMAIC 本地评分|与课件参考答案|按原课件在本机计分/)).toBeNull();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(storage.call.mock.calls.map(([op]) => op)).toEqual(["learning_provider_activity_get", "learning_provider_answer_draft_read"]);
  });

  it.each(["submit", "cancel"] as const)("only uses the explicitly selected original ID to %s", async action => {
    const { activity, onDirtyChange, user } = await reopenedQuestion();
    let submission: { client_event_id: string } | undefined;
    let cancelled: string | undefined;
    let writes = 0;
    storage.call.mockImplementation(async (operation, request) => {
      expect(request.activity_id).toBe(activity.activity_id);
      if (operation === "learning_provider_activity_get") return {
        schema: "archeaxis.provider-learning-history/v1", activity, question_binding: "client_declared_unverified",
        provider_identity: "adapter_declared_unverified", provider_result_verification: "unverified_client_report",
        independent_mastery: "not_established", material_status: "current", next_cursor: null,
        attempts: remembered.filter(row => !request.after_attempt_id || row.attempt_id > request.after_attempt_id)
          .map(row => row.attempt_id !== "attempt_b" ? row : submission ? {
            ...row, state: "submitted", result: submission, client_event_id: submission.client_event_id, completed_at: "now",
          } : cancelled ? { ...row, state: "cancelled", client_cancel_id: cancelled, completed_at: "now" } : row),
      };
      if (operation === "learning_provider_answer_draft_read") return draftReceipt(activity, request.attempt_id);
      expect(operation).toBe(`learning_provider_attempt_${action}`);
      expect(request.attempt_id).toBe("attempt_b");
      if (++writes === 1) throw new Error("lost acknowledgement");
      if (action === "cancel") {
        cancelled = request.body.client_cancel_id;
        return {
          schema: "archeaxis.provider-learning-cancel/v1", activity_id: activity.activity_id, attempt_id: "attempt_b",
          client_cancel_id: cancelled, state: "cancelled", duplicate: true, provider_stop_state: "unknown",
        };
      }
      submission = request.body;
      return {
        schema: "archeaxis.provider-learning-result/v1", activity_id: activity.activity_id, attempt_id: "attempt_b",
        ...request.body, duplicate: true, material_status: "current", question_binding: "client_declared_unverified",
        provider_result_verification: "unverified_client_report", independent_mastery: "not_established",
      };
    });
    await user.click(screen.getByRole("button", { name: "读取已保存作答" }));
    const options = await screen.findAllByRole("button", { name: "继续此尝试" });
    expect(options).toHaveLength(2);
    expect(screen.getByRole("button", { name: "开始新一次作答" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "保存作答" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "取消本次" })).not.toBeInTheDocument();
    expect(storage.call.mock.calls.map(([op]) => op)).toEqual(["learning_provider_activity_get"]);
    const orphan = screen.getByText("此尝试来自较早的恢复代次，仅保留历史。").closest("li")!;
    expect(orphan).toHaveAttribute("data-course-attempt-id", "attempt_orphan");
    expect(orphan).toBeVisible();
    expect(within(orphan).queryByRole("button")).not.toBeInTheDocument();

    const selected = options.find(option => option.closest("li")?.dataset.courseAttemptId === "attempt_b")!;
    await user.click(selected);
    // Resuming a persisted attempt asynchronously restores the working draft;
    // user.click only settles the click, not the Core readback.
    expect(await screen.findByRole("button", { name: "保存作答" })).toBeVisible();
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false));
    await user.click(screen.getByLabelText("原件"));
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(true));
    expect(screen.getByRole("button", { name: "继续此尝试" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: action === "submit" ? "保存作答" : "取消本次" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("同请求重试");
    await user.click(screen.getByRole("button", { name: action === "submit" ? "重试保存同一作答" : "重试取消" }));
    expect(await screen.findByText(action === "submit" ? /本次作答已保存并读回核对/ : /本次作答已取消/)).toBeVisible();
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false));
    const requests = storage.call.mock.calls.filter(([op]) => op === `learning_provider_attempt_${action}`);
    expect(requests).toHaveLength(2);
    expect(requests[0][1]).toEqual(requests[1][1]);
    if (action === "submit") expect(JSON.parse(requests[0][1].body.answer).values).toEqual(["source"]);
    await user.click(screen.getByRole("button", { name: "读取已保存作答" }));
    expect(await screen.findByText(action === "submit" ? "已提交：原件" : "已取消")).toBeVisible();
    expect(screen.getAllByRole("button", { name: "继续此尝试" })).toHaveLength(1);
    expect(storage.call.mock.calls.some(([op]) => op === "learning_provider_activity_create" || op === "learning_provider_attempt_start")).toBe(false);
  });
});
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
    const controls = screen.getByRole("navigation", { name: "课程场景" });
    expect(Array.from(controls.querySelectorAll('svg[aria-hidden="true"][focusable="false"]'), icon => icon.getAttribute("data-aaos-icon")))
      .toEqual(["Previous", "Next", "SavePosition", "ReadPosition"]);
    const next = screen.getByRole("button", { name: "下一节" });
    next.focus();
    await first.user.keyboard("{Enter}");
    expect(screen.getByText("第 2 / 2 节")).toHaveFocus();
    const reload = screen.getByRole("button", { name: "重新读取课程位置" });
    await first.user.click(reload);
    const empty = await screen.findByText("尚未保存课程位置，从第一节开始。");
    expect(empty.querySelector('svg[data-aaos-icon="Info"]')).not.toBeNull();
    expect(reload).toHaveFocus();
    expect(screen.queryByText("已读取保存的课程位置。")).toBeNull();
    await first.user.click(next);
    expect(empty).not.toBeInTheDocument();
    await first.user.click(screen.getByRole("button",{name:"上一节"}));
    await first.user.click(screen.getByRole("button",{name:"下一节"}));
    expect(storage.call.mock.calls.filter(([op])=>op==="document_create")).toHaveLength(0);
    await first.user.click(screen.getByRole("button",{name:"保存课程位置"}));
    const confirmed = await screen.findByText("课程位置已保存并读回。");
    expect(confirmed.querySelector('svg[data-aaos-icon="PositionSaved"]')).not.toBeNull();
    expect(screen.getByRole("button", { name: "保存课程位置" })).toHaveFocus();
    await first.user.click(screen.getByRole("button", { name: "上一节" }));
    expect(screen.getByText("第 1 / 2 节")).toHaveFocus();
    expect(confirmed).not.toBeInTheDocument();
    expect(lastPosition?.editor_json).toEqual({type:"doc",content:[],attrs:{archeaxis_imported_course_position:{
      schema:"archeaxis.imported-course-position/v1",workspace_id:workspace,course:material,scene_order:9,learning_evidence:"NONE"}}});
    expect(lastPosition?.document_id).not.toBe(doc.document_id);
    first.mounted.unmount();
    const second=await mount(workspace);
    expect(screen.getByText("第 2 / 2 节")).toBeVisible();
    expect(screen.getByText("已读取保存的课程位置。")).toBeVisible();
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
    expect(screen.getByText(/本次作答已保存并读回核对/)).toHaveTextContent("OpenMAIC 本地评分 2 / 2");
    expect(submission.provider_correct).toBeNull();
    first.unmount(); render(<ImportedCoursePanel />);
    await user.click(screen.getByRole("button", { name: "浏览已保存文档" }));
    await user.click(await screen.findByRole("button", { name: "打开 外部课程" }));
    await user.click(await screen.findByRole("button", { name: "下一节" }));
    await user.click(screen.getByRole("button", { name: "读取已保存作答" }));
    expect(await screen.findByText(/选择题按原课件在本机计分/)).toHaveTextContent("未计入复习或掌握");
    expect(screen.getByText(/已提交：原件/)).toHaveTextContent("OpenMAIC 本地评分 2 / 2 · 与课件参考答案一致");
    expect(storage.call.mock.calls.filter(([op]) => op === "learning_provider_attempt_submit")).toHaveLength(1);
  });
});

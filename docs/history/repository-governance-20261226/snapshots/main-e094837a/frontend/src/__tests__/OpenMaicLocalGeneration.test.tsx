import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import type { DocumentDto } from "../api/generated/core-contract";
import { OpenMaicLocalGeneration } from "../components/OpenMaicLocalGeneration";
import { OpenMaicScenePanel } from "../components/OpenMaicScenePanel";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { documentPin } from "../presentation/openMaicGeneration";
import { CoreWorkingStateSession, type WorkingRead } from "../presentation/coreWorkingState";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";

const bridge = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));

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

function fixture({ lostOutlineAck = false, missingOutline = false, wrongScene = false, outlineFailure = 502 } = {}) {
  const documents = new Map([[material.document_id, material]]);
  bridge.call.mockImplementation(async (op, payload = {}) => {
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
      if (lostOutlineAck) throw new ApiError(outlineFailure, "provider response");
      return { document: doc, schema: "archeaxis.openmaic-interactive-outline-generate-persistence/v1", human_review_required: true };
    }
    if (op === sceneOperation) {
      const body = payload.body, outline = documents.get(body.outline_document_id)!;
      expect(savedWorkspace.state.pending_openmaic?.request_id).toBe(body.create_request_id);
      expect(body.outline).toEqual(documentPin(outline));
      expect(body.source).toEqual(target);
      expect(body.outline_index).toBe(0);
      const id = await docId("openmaic_scene_", body.create_request_id);
      const doc = makeDoc(id, { archeaxis_openmaic_scene_candidate: {
        human_review_required: true, request_frame: JSON.stringify({ source: body.source }),
        derived_metadata: { create_request_id: body.create_request_id, outline_document_id: outline.document_id,
          outline_document_version: outline.version, outline_document_content_sha256: wrongScene ? "d".repeat(64) : outline.content_sha256,
          outline_index: 0, outline_id: "diagram_a" },
      } }, "c");
      documents.set(id, doc);
      return { document: doc, schema: "archeaxis.openmaic-interactive-persistence/v1", human_review_required: true };
    }
    throw new Error(`unexpected operation ${op}`);
  });
}

async function mount(inClassroom = false) {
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
    {inClassroom ? <OpenMaicScenePanel /> : <OpenMaicLocalGeneration blocked={false} onBusy={vi.fn()} onOpen={open} />}
  </CoreWorkingStateProvider>);
  const details = container.querySelector("section[aria-label=本地课件生成]")!.closest("details")!;
  details.open = true;
  return { open, unmount };
}

async function enter(inClassroom = false) {
  const mounted = await mount(inClassroom);
  fireEvent.click(screen.getByRole("button", { name: "读取可用资料" }));
  fireEvent.change(await screen.findByLabelText("用于生成的资料"), { target: { value: material.document_id } });
  fireEvent.change(await screen.findByLabelText("生成目标"), { target: { value: "理解间隔复习" } });
  fireEvent.change(screen.getByLabelText("大纲类型"), { target: { value: "interactive" } });
  return mounted;
}

const calls = (operation: string) => bridge.call.mock.calls.filter(([op]) => op === operation);

beforeEach(() => {
  bridge.call.mockReset();
  savedWorkspace = { schema: "archeaxis.ui-working-state/v1", workspace_id: "a".repeat(32), restore_epoch: "initial",
    state_revision: 0, state: { drafts: {}, opened_documents: [], active_document: null, page_id: "07", pending_original: null },
    draft_digests: {}, pending_document_id: null, recovery_candidates: null, recovery_requires_confirmation: false };
  beforeWrite = async () => {};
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
  if (missingOutline) await screen.findByText("仍未读到与原请求一致的固定结果。已保留请求编号。");
  else await screen.findByLabelText("要生成的章节");
  expect(calls(outlineOperation)).toHaveLength(1);
  expect(calls(sceneOperation)).toHaveLength(0);
  const reads = calls("document_version");
  expect(reads.at(-1)?.[1]).toEqual({ document_id: await docId("openmaic_interactive_outline_generate_",
    calls(outlineOperation)[0][1].body.create_request_id), version: 1 });
});

it("keeps a returned scene with mismatched outline provenance out of the reader", async () => {
  fixture({ wrongScene: true });
  const { open } = await enter();
  fireEvent.click(screen.getByRole("button", { name: "确认在本机生成大纲" }));
  fireEvent.change(await screen.findByLabelText("要生成的章节"), { target: { value: "diagram_a" } });
  fireEvent.click(screen.getByRole("button", { name: "确认在本机生成所选章节" }));
  await screen.findByText(/生成结果未确认/);
  fireEvent.click(screen.getByRole("button", { name: "核对原生成结果" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("仍未读到与原请求一致的固定结果"));
  expect(screen.queryByRole("button", { name: "打开本次生成的课件" })).toBeNull();
  expect(calls(sceneOperation)).toHaveLength(1);
  expect(open).not.toHaveBeenCalled();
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
  const outcome = observedTimeout ? /生成超时，未收到可用结果/ : /原请求结果未知/;
  await screen.findByText(outcome);
  const pending = savedWorkspace.state.pending_openmaic!;
  expect(pending).toMatchObject({ origin_restore_epoch: "initial", material: target,
    target: { kind: "interactive_outline", goal_sha256: expect.stringMatching(/^[0-9a-f]{64}$/) },
    observed_failure: observedTimeout ? "timeout" : null });
  expect(JSON.stringify(pending)).not.toMatch(/理解间隔复习|固定资料的正文/);
  const readsBeforeCold = calls("document_version").length;
  unmount();
  await mount();
  expect(screen.getByText(`原请求编号 ${pending.request_id}`)).toBeVisible();
  expect(screen.getByText(outcome)).toBeVisible();
  expect(calls("document_version")).toHaveLength(readsBeforeCold);
  expect(calls(outlineOperation)).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "核对原生成结果" }));
  if (observedTimeout) await screen.findByText(/仍未读到与原请求一致/);
  else await screen.findByLabelText("要生成的章节");
  expect(calls("document_version")[readsBeforeCold][1]).toEqual({
    document_id: await docId("openmaic_interactive_outline_generate_", pending.request_id), version: 1,
  });
  expect(savedWorkspace.state.pending_openmaic).toEqual(observedTimeout ? pending : undefined);
  expect(calls(outlineOperation)).toHaveLength(1);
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
  expect(screen.getByText(`原请求编号 ${pending.request_id}`)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "核对原生成结果" }));
  await screen.findByLabelText("要生成的章节");
  expect(savedWorkspace.state.pending_openmaic).toBeUndefined();
  expect(calls(outlineOperation)).toHaveLength(1);
});

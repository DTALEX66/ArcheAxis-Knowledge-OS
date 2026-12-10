import { Blob as NodeBlob } from "node:buffer";
import { createHash, webcrypto } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { coreCommand } from "../api/core";
import { ApiError } from "../api/client";
import { previewH5pObservation, saveH5pObservation } from "../presentation/h5pObservationImport";
import type { RecordView } from "../api/generated/teaching-contract";
import { H5pContinuationPanel } from "../components/H5pContinuationPanel";
import { downloadBytes } from "../presentation/exchangeProof";
import { prepareH5pContinuation } from "../presentation/h5pContinuation";
import { h5pQuestionParameters } from "../presentation/h5pQuestionPackage";

vi.mock("../api/core", () => ({ coreCommand: vi.fn() }));
vi.mock("../presentation/exchangeProof", async importOriginal => ({
  ...await importOriginal<typeof import("../presentation/exchangeProof")>(), downloadBytes: vi.fn(),
}));

const call = vi.mocked(coreCommand);
const hash = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");
const subcontentId = "94fd99d6-33ec-4ee5-9067-7c6554678d8c";
const legacyRecordId = "h5p-2434d1357637fcddaab3912c322e6b17605623ba78f363d4cd61f1c1bed8d635";
const params = { question: "Berries?", answers: [{ text: "More than 50" }, { text: "10" }] };

function questionPackage(question = params, copies = 1, declaredSize?: number) {
  const body = Buffer.from(JSON.stringify({ presentation: { slides: [
    { elements: [{ action: { subContentId: subcontentId, library: "H5P.MultiChoice 1.9", params: question } }] },
  ] } }));
  const compressed = deflateRawSync(body);
  const name = Buffer.from("content/content.json");
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(declaredSize ?? body.length, 22);
  local.writeUInt16LE(name.length, 26);
  const directory = Buffer.alloc(46);
  directory.writeUInt32LE(0x02014b50);
  directory.writeUInt16LE(8, 10);
  directory.writeUInt32LE(compressed.length, 20);
  directory.writeUInt32LE(declaredSize ?? body.length, 24);
  directory.writeUInt16LE(name.length, 28);
  const localEntry = Buffer.concat([local, name, compressed]);
  const centralEntry = Buffer.concat([directory, name]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(copies, 8);
  end.writeUInt16LE(copies, 10);
  end.writeUInt32LE(copies * centralEntry.length, 12);
  end.writeUInt32LE(localEntry.length, 16);
  return new Uint8Array(Buffer.concat([localEntry, ...Array.from({ length: copies }, () => centralEntry), end]));
}

function fixture(bytes = questionPackage()) {
  const rawParams = Buffer.from(JSON.stringify(params));
  const material = { knowledge_id: "fixed-knowledge", package_sha256: hash(bytes),
    params_sha256: hash(rawParams), subcontent_id: subcontentId };
  const external_answered = { interaction_type: "choice", verb: "http://adlnet.gov/expapi/verbs/answered",
    result: { response: "0", completion: true, score: { raw: 1, max: 1 }, duration: "PT0.14S" } };
  const rawCapture = Buffer.from(JSON.stringify({ official_source_archive_sha256: material.package_sha256,
    fixed_extracted_params_sha256: material.params_sha256, original_subcontent_id: material.subcontent_id,
    external_draft_state: { answers: [0] }, events: [{ ...external_answered, object_id: "local-quiz" }] }));
  const content = { schema: "archeaxis.h5p-external-multichoice/v1", material,
    params_source: "src-params", capture_source: "src-capture", capture_sha256: hash(rawCapture),
    external_draft_state: { answers: [0] }, external_answered };
  const row: RecordView = { content_sha256: "2".repeat(64), withdrawn: false, scoring_status: "not_scored",
    record: { schema: "archeaxis.teaching-record/v2", record_id: legacyRecordId, kind: "observation",
      knowledge_id: material.knowledge_id, knowledge_version: material.knowledge_id, course_id: null,
      parent_id: null, purpose: "Berries 外部观察", scope: "personal", privacy: "local_only",
      content: JSON.stringify(content), feedback_class: null, assessment_id: null, rubric_version: null,
      assisted: true, producer_kind: "external_material" } };
  const source = (source_id: string, raw: Buffer) => ({ source_id, sha256: hash(raw),
    name: source_id + ".json", media_type: "application/json", content_base64: raw.toString("base64") });
  const sources = [source("src-params", rawParams), source("src-capture", rawCapture)];
  return { row, sources, bytes, material };
}

function teach(data: ReturnType<typeof fixture>, withdrawDuringRead = false) {
  let reads = 0;
  call.mockImplementation(async (operation, payload) => {
    if (operation === "teaching_list") return { items: [data.row], next_cursor: null };
    if (operation === "teaching_get") {
      expect(payload).toEqual({ record_id: legacyRecordId });
      return { ...data.row, withdrawn: data.row.withdrawn || (withdrawDuringRead && ++reads === 2) };
    }
    if (operation === "knowledge_get") return {
      knowledge_id: data.material.knowledge_id, anchor_id: "anchor-fixed", source_id: "src-params",
    };
    if (operation === "source_original") return data.sources.find(source => source.source_id === payload?.source_id);
    throw new Error("Unexpected operation " + operation);
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("Blob", NodeBlob);
});
afterEach(() => vi.unstubAllGlobals());

describe("H5P external continuation", () => {
  it("discovers and checks an old observation with its original ID before downloading the exact player options", async () => {
    const data = fixture();
    teach(data);
    render(<H5pContinuationPanel />);
    fireEvent.click(screen.getByRole("button", { name: "读取 H5P 历史" }));
    fireEvent.click(await screen.findByRole("button", { name: /Berries 外部观察.*fixed-knowledge/ }));
    const input = await screen.findByLabelText("选择原始 H5P 课件");
    const original = { name: "Berries.h5p", size: data.bytes.length, arrayBuffer: async () => data.bytes.buffer };
    fireEvent.change(input, { target: { files: [original] } });
    fireEvent.click(screen.getByRole("button", { name: "核对原件并下载续做配置" }));
    await screen.findByText(/player.options/);
    const [json, filename, mediaType] = vi.mocked(downloadBytes).mock.calls[0];
    expect(filename).toBe(legacyRecordId + "-resume.json");
    expect(mediaType).toBe("application/json");
    expect(JSON.parse(String(json))).toEqual({ record_id: legacyRecordId, material: data.material, scoring_status: "not_scored",
      player: { name: "h5p-standalone", version: "3.8.2", options: { saveFreq: 100, contentUserData: [{ state: '{"answers":[0]}' }] } } });
    expect(call.mock.calls.map(([operation]) => operation)).toEqual([
      "teaching_list", "teaching_get", "teaching_get", "knowledge_get", "source_original", "source_original", "teaching_get",
    ]);
  });

  it("refuses a different package or changed fixed parameters", async () => {
    const data = fixture();
    teach(data);
    await expect(prepareH5pContinuation(data.row, questionPackage({ ...params, question: "Different" })))
      .rejects.toThrow("原件摘要不一致");
    const different = fixture(questionPackage({ ...params, question: "Different" }));
    teach(different);
    await expect(prepareH5pContinuation(different.row, different.bytes)).rejects.toThrow("与已保全参数不一致");
  });

  it("shows withdrawn history without a file action and rechecks an in-flight withdrawal", async () => {
    const data = fixture();
    teach(data, true);
    await expect(prepareH5pContinuation(data.row, data.bytes)).rejects.toThrow("已撤回");
    data.row.withdrawn = true;
    teach(data);
    render(<H5pContinuationPanel />);
    fireEvent.click(screen.getByRole("button", { name: "读取 H5P 历史" }));
    fireEvent.click(await screen.findByRole("button", { name: /Berries 外部观察/ }));
    await screen.findByText("记录已撤回，仅供历史查阅。");
    expect(screen.queryByRole("button", { name: "核对原件并下载续做配置" })).not.toBeInTheDocument();
    expect(downloadBytes).not.toHaveBeenCalled();
  });

  it("rejects duplicate archive entries and stops after decoding beyond the declared bound", async () => {
    await expect(h5pQuestionParameters(questionPackage(params, 2), subcontentId)).rejects.toThrow("原件不是受支持");
    await expect(h5pQuestionParameters(questionPackage(params, 1, 4), subcontentId)).rejects.toThrow("原件不是受支持");
  });
});

describe("H5P external capture import", () => {
  function setupImport() {
    const data = fixture();
    const writes: string[] = [];
    const state = { workspace: "workspace-fixed", epoch: "restore-fixed", anchor: "CURRENT",
      record: undefined as RecordView | undefined, readError: 404, createError: 0, retained: false };
    const raw = Buffer.from(data.sources[1].content_base64, "base64");
    const selectedFile = (name: string, bytes: Uint8Array) => ({ name, size: bytes.length,
      async arrayBuffer() { return Uint8Array.from(bytes).buffer; } } as File);
    const stage = () => previewH5pObservation(data.material.knowledge_id,
      selectedFile("Official.h5p", data.bytes), selectedFile("Original.json", raw));

    call.mockImplementation(async (operation, payload) => {
      switch (operation) {
        case "ui_state_read": return { workspace_id: state.workspace, restore_epoch: state.epoch, recovery_requires_confirmation: false };
        case "knowledge_get": return { knowledge_id: data.material.knowledge_id, version: "review-revision",
          status: "accepted", source_id: "src-params", anchor_id: "anchor-fixed" };
        case "anchor_resolve": return { source_id: "src-params", anchor_id: "anchor-fixed", status: state.anchor,
          source_revision: data.material.params_sha256, current_source_revision: data.material.params_sha256 };
        case "source_original": return data.sources.find(source => source.source_id === payload?.source_id);
        case "teaching_get":
          if (state.record?.record.record_id === payload?.record_id) return state.record;
          throw new ApiError(state.readError, "observation find response");
        case "teaching_list": return payload?.cursor
          ? { items: state.record ? [state.record] : [], next_cursor: null }
          : { items: [], next_cursor: "legacy-page" };
        case "source_import": {
          writes.push(operation);
          expect(payload?.body).toEqual({ name: "Original.json", content_base64: raw.toString("base64") });
          const duplicate = state.retained;
          state.retained = true;
          return { source_id: "src-capture", sha256: hash(raw), duplicate };
        }
        case "teaching_create":
          writes.push(operation);
          if (state.createError) throw new ApiError(state.createError, "observed write error");
          state.record = { scoring_status: "not_scored", withdrawn: false, content_sha256: "9".repeat(64),
            record: payload?.body as RecordView["record"] };
          return { item: state.record, duplicate: false };
        default: throw new Error("Unexpected operation " + operation);
      }
    });
    return { stage, state, writes, raw, data };
  }

  it("previews without writes and preserves the exact capture once across two confirms", async () => {
    const { stage, writes, raw, data } = setupImport();
    const preview = await stage();
    expect(writes).toEqual([]);
    const material = { knowledge_id: data.material.knowledge_id, package_sha256: data.material.package_sha256,
      params_sha256: data.material.params_sha256, subcontent_id: data.material.subcontent_id };
    expect(preview.recordId).toBe("h5p-" + hash(JSON.stringify([material, "desktop-" + hash(raw)])));
    const saved = await saveH5pObservation(preview, () => true);
    expect(saved.duplicate).toBe(false);
    expect(saved.item).toMatchObject({ scoring_status: "not_scored", record: { record_id: preview.recordId,
      producer_kind: "external_material", scope: "personal", privacy: "local_only" } });
    expect(JSON.parse(saved.item.record.content)).toMatchObject({ material, capture_sha256: hash(raw),
      capture_source: "src-capture", external_draft_state: { answers: [0] } });
    expect(await saveH5pObservation(preview, () => true)).toEqual({ item: saved.item, duplicate: true });
    expect(writes).toEqual(["source_import", "teaching_create"]);
  });

  it("keeps the original when create fails and repeats only the same new observation identity", async () => {
    const { stage, state, writes, raw } = setupImport();
    const prepared = await stage();
    state.createError = 503;
    await expect(saveH5pObservation(prepared, () => true)).rejects.toMatchObject({
      sourceId: "src-capture", originalSha256: hash(raw),
    });
    expect(state.retained).toBe(true);
    expect(state.record).toBeUndefined();
    state.createError = 0;
    const saved = await saveH5pObservation(prepared, () => true);
    expect(saved.item.record.record_id).toBe(prepared.recordId);
    expect(writes).toEqual(["source_import", "teaching_create", "source_import", "teaching_create"]);
  });

  it("refuses withdrawals, stale bindings and non-404 record reads before importing anything else", async () => {
    const { stage, state, writes } = setupImport();
    const prepared = await stage();
    state.readError = 403;
    await expect(saveH5pObservation(prepared, () => true)).rejects.toMatchObject({ status: 403 });
    state.readError = 404;
    state.anchor = "STALE";
    await expect(saveH5pObservation(prepared, () => true)).rejects.toThrow("参数锚点已失效");
    state.anchor = "CURRENT";
    state.epoch = "restore-other";
    await expect(saveH5pObservation(prepared, () => true)).rejects.toThrow("工作区已变化");
    state.epoch = "restore-fixed";
    expect(writes).toEqual([]);
    const saved = await saveH5pObservation(prepared, () => true);
    state.record = { ...saved.item, withdrawn: true };
    await expect(saveH5pObservation(prepared, () => true)).rejects.toThrow("已撤回");
    expect(writes).toEqual(["source_import", "teaching_create"]);
  });

  it("finds a legacy attempt by exact capture bytes and cannot reimport it after withdrawal", async () => {
    const { stage, state, writes, data } = setupImport();
    const prepared = await stage();
    state.record = { ...data.row, record: { ...data.row.record, purpose: "external H5P.MultiChoice activity observation" } };
    expect(state.record.record.record_id).not.toBe(prepared.recordId);
    expect(await saveH5pObservation(prepared, () => true)).toEqual({ item: state.record, duplicate: true });
    state.record = { ...state.record, withdrawn: true };
    await expect(saveH5pObservation(prepared, () => true)).rejects.toThrow("已撤回");
    expect(writes).toEqual([]);
  });

});

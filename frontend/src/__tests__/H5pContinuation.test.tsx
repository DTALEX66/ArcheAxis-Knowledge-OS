import { Blob as NodeBlob } from "node:buffer";
import { createHash, webcrypto } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { coreCommand } from "../api/core";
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

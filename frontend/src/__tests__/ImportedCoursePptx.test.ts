import { webcrypto } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import { sha256 } from "../presentation/exchangeProof";
import { slideText } from "../presentation/importedCourse";
import { CoursePptxJobFailure, prepareCoursePptx, readCoursePptx } from "../presentation/importedCoursePptx";

const bridge = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));

const originalMime = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const textEncoder = new TextEncoder();

async function fixture(state: "missing" | "failed" | "succeeded" = "succeeded", slides = 4) {
  const bytes = new Uint8Array([0x50, 0x4b, 3, 4, 1]), file_name = "课程.PPTX";
  const original = { file_name, source_id: "src_pptx", sha256: await sha256(bytes), byte_length: bytes.length };
  const savedOriginal = { ...original, name: "previously-imported.pptx", media_type: originalMime,
    content_base64: btoa(String.fromCharCode(...bytes)) };
  const literal = "标题 😀 <img src=\"https://example.invalid\"> &lt;\v下一行";
  const parts = [literal, "备注不要显示", "Image: 不要显示", "最后一页"];
  const kinds = ["slide", "slide_notes", "embedded_image", "slide"];
  const places = [["slide-1", "shape-5"], ["slide-1", "notes"], ["slide-3", "shape-8"], ["slide-4", "shape-5"]];
  let cursor = 0;
  const rows = parts.map((text, index) => {
    const start = cursor, end = start + Array.from(text).length;
    cursor = end + 1;
    return { kind: kinds[index], path: [...places[index], kinds[index]], char_start: start, char_end: end,
      ...(kinds[index] === "slide" ? { shape_id: 5 } : {}) };
  });
  const receipt = { engine: "python-worker-office", params: { engine: "python-pptx", slides,
    worker_output: { format: "pptx" }, worker_structure: rows } };
  const rawOutputs = { text: parts.join("\n"), document_structure: JSON.stringify([]), loss_report: JSON.stringify(receipt) };
  const outputs = await Promise.all(Object.entries(rawOutputs).map(async ([kind, content]) => {
    const body = textEncoder.encode(content);
    return { content, metadata: { kind, sha256: await sha256(body), byte_length: body.length } };
  }));
  const machine: { state: string; attempt: number; nextEligible: boolean } = { state, attempt: state === "missing" ? 0 : 1, nextEligible: true };
  bridge.call.mockImplementation(async (operation, payload) => {
    switch (operation) {
      case "source_original":
        return savedOriginal;
      case "job_execution_status": {
        if (machine.state === "missing") throw new ApiError(404, "not found");
        const request_id = machine.attempt ? `${payload.job_id}_${machine.attempt}` : null;
        return { job_id: payload.job_id, input_ref: original.source_id, kind: "office", state: machine.state,
          attempt: machine.attempt || null, request_id, error: machine.state === "failed" ? "worker failed" : null,
          attempts: request_id ? [{ attempt: machine.attempt, request_id, state: machine.state,
            budget: { capability: "office.structure" },
            checkpoint: { status: "CORE_COMMITTED", outputs_capped: false, outputs: outputs.map(item => ({ ...item.metadata })) },
            continuation: { new_attempt_eligible_state: machine.nextEligible },
          }] : [] };
      }
      case "job_enqueue":
        expect(payload.body).toMatchObject({ kind: "office", input_ref: original.source_id });
        machine.state = "queued";
        return {};
      case "job_execute":
        machine.attempt++;
        expect(payload.request_id).toBe(`${payload.job_id}_${machine.attempt}`);
        machine.state = "succeeded";
        return { job_id: payload.job_id, request_id: payload.request_id, state: "succeeded", replayed: false };
      case "job_output":
        return structuredClone(outputs.find(output => output.metadata.kind === payload.kind));
      default:
        throw new Error(operation);
    }
  });
  return { bytes, original, savedOriginal, outputs, machine, literal };
}

beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  bridge.call.mockReset();
});

describe("source-bound PPTX course projection", () => {
  it("distinguishes a large deck from a malformed receipt and does not truncate either", async () => {
    const full = await fixture("succeeded", 80);
    expect((await readCoursePptx(full.original, false)).draft.scenes).toHaveLength(80);
    const over = await fixture("succeeded", 81);
    await expect(readCoursePptx(over.original, false)).rejects.toThrow(/超过 80 页.*按页另存副本/);
    const bad = await fixture("succeeded", 0);
    await expect(readCoursePptx(bad.original, false)).rejects.toThrow("PPTX 转换回执无效");
    expect(bridge.call.mock.calls.map(([op]) => op)).not.toContain("document_create");
  });

  it("freezes the selected bytes and rejects renamed or malformed input", async () => {
    const { bytes, original } = await fixture();
    const selected = await prepareCoursePptx(bytes, original.file_name);
    bytes[0] = 0;
    expect(selected.bytes[0]).toBe(0x50);
    expect(selected.sha256).toBe(original.sha256);
    await expect(prepareCoursePptx(selected.bytes, "相同.zip")).rejects.toThrow();
    await expect(prepareCoursePptx(bytes, original.file_name)).rejects.toThrow();
  });

  it("retains every page and literal text, and only cold-reads committed outputs", async () => {
    const { original, literal } = await fixture("missing");
    const imported = await readCoursePptx(original, true);
    expect(imported.draft.title).toBe("课程");
    expect(imported.draft.scenes.map(scene => scene.order)).toEqual([1, 2, 3, 4]);
    expect(imported.draft.scenes.slice(1, 3).map(scene => scene.slide?.elements)).toEqual([[], []]);
    const elements = imported.draft.scenes.flatMap(scene => scene.slide?.elements ?? []);
    expect(elements.map(element => slideText(element.content))).toEqual([literal.replace("\v", "\n"), "最后一页"]);
    expect(elements[0].content).not.toContain("<img");
    expect(imported.draft.report[1]).toContain("2 个非正文片段");
    bridge.call.mockClear();
    expect(await readCoursePptx(original, false)).toEqual(imported);
    expect(bridge.call.mock.calls.map(([operation]) => operation)).not.toContain("job_execute");
    expect(bridge.call.mock.calls.map(([operation]) => operation)).not.toContain("job_enqueue");
  });

  it("exposes a failed job and starts at most one explicit Core-eligible retry", async () => {
    const { original, machine } = await fixture("failed");
    await expect(readCoursePptx(original, false)).rejects.toMatchObject({ state: "failed" });
    machine.nextEligible = false;
    await expect(readCoursePptx(original, true)).rejects.toBeInstanceOf(CoursePptxJobFailure);
    expect(bridge.call.mock.calls.map(([operation]) => operation)).not.toContain("job_execute");
    machine.nextEligible = true;
    const result = await readCoursePptx(original, true);
    expect(machine.attempt).toBe(2);
    expect(bridge.call.mock.calls.filter(([operation]) => operation === "job_execute")).toHaveLength(1);
    expect(await readCoursePptx(original, true)).toEqual(result);
    expect(bridge.call.mock.calls.filter(([operation]) => operation === "job_execute")).toHaveLength(1);
  });

  it("rejects changed original bytes before using any job", async () => {
    const { original, savedOriginal } = await fixture();
    savedOriginal.content_base64 = btoa("wrong");
    await expect(readCoursePptx(original, true)).rejects.toThrow("原件字节核验失败");
    expect(bridge.call.mock.calls.map(([operation]) => operation)).toEqual(["source_original"]);
  });

  it("rejects a different but internally valid output that the fixed attempt did not commit", async () => {
    const { original } = await fixture();
    const handler = bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async (operation, input) => {
      const response = await handler(operation, input);
      if (operation !== "job_output" || input.kind !== "text") return response;
      const bytes = textEncoder.encode("替换后的文字");
      return { content: "替换后的文字", metadata: { kind: "text", sha256: await sha256(bytes), byte_length: bytes.length } };
    });
    await expect(readCoursePptx(original, false)).rejects.toThrow("与固定尝试不符");
  });

  it("rejects reordered slide locations even when Core committed their digests", async () => {
    const { original, outputs } = await fixture();
    const item = outputs.find(output => output.metadata.kind === "loss_report")!;
    const receipt = JSON.parse(item.content);
    receipt.params.worker_structure[1].path[0] = "slide-4";
    item.content = JSON.stringify(receipt);
    const bytes = textEncoder.encode(item.content);
    item.metadata = { kind: "loss_report", sha256: await sha256(bytes), byte_length: bytes.length };
    await expect(readCoursePptx(original, false)).rejects.toThrow("幻灯片顺序或文字位置无法核对");
  });
});

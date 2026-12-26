// MINIMAX M3.1 FLASH：补 F15 的关键不变量——readOdsCell 的"等值不得替代原值"
// 与"重复单元格必须被拒"。
//
// 运行状态：本工作树 frontend/node_modules 不存在，且不得指向主树依赖或自行下载，
// 因此本文件**未在本地实跑**。断言已用与源码等价的判定逻辑逐条复核（见 artifacts/progress.md）。
// 主会话在具备前端依赖的树里运行：
//   cd frontend && npx vitest run src/__tests__/minimax_flash/readingPlaceOdsCell.test.ts
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readOdsCell, type OdsCell } from "../../presentation/readingPlace";

afterEach(() => { delete window.__TAURI__; });

// 与仓内现有测试同一做法：Node 的 SHA-256，UTF-8 输入。
const sha = (value: string) => createHash("sha256").update(value).digest("hex");

// 与 src/presentation/jobContentExecution.ts 的 verifiedJobOutput 保持一致：
// metadata.sha256 必须等于内容的 UTF-8 SHA-256，byte_length 必须是 UTF-8 字节数。
const lossReceipt = (content: string, kind = "loss_report") => ({
  content,
  metadata: { kind, sha256: sha(content), byte_length: Buffer.byteLength(content) },
});

const job = {
  job_id: "job-1",
  input_ref: "src-1",
  state: "succeeded",
  attempt: 1,
};

const cell: OdsCell = { job_id: "job-1", attempt: 1, path: "Beta/r1c14", value: "石英" };

const loss = (locations: unknown[]) =>
  JSON.stringify({
    params: {
      format: {
        format: "ods",
        locations: locations.map((node) => ({
          kind: "odf_table_cell",
          sheet: "Beta",
          row: 1,
          column: 14,
          path: "Beta/r1c14",
          value: "石英",
          ...(node as Record<string, unknown>),
        })),
      },
    },
  });

const install = (options: {
  locations?: unknown[];
  jobOverride?: Record<string, unknown>;
  content?: string;
}) => {
  const content = options.content ?? loss(options.locations ?? []);
  const receipt = lossReceipt(content);
  const invoke = vi.fn(async (command: string, args: Record<string, unknown>) => {
    const request = args.request as { operation: string; payload: Record<string, unknown> };
    if (request.operation === "jobs_get") {
      return { status: 200, body: { ...job, ...(options.jobOverride ?? {}) } };
    }
    if (request.operation === "job_output") {
      return { status: 200, body: receipt };
    }
    throw new Error("unexpected operation " + request.operation);
  });
  window.__TAURI__ = { core: { invoke } };
  return { invoke };
};

describe("ODS cell readback", () => {
  it("reads the pinned cell again and returns the stored value", async () => {
    install({ locations: [{}] });
    await expect(readOdsCell("src-1", cell)).resolves.toEqual(cell);
  });

  it("refuses an equal value from a different worksheet", async () => {
    install({ locations: [{ sheet: "Gamma", path: "Gamma/r1c14" }] });
    await expect(readOdsCell("src-1", cell)).rejects.toThrow("ODS cell identity");
  });

  it("refuses a duplicated cell address instead of silently taking one", async () => {
    install({ locations: [{}, {}] });
    await expect(readOdsCell("src-1", cell)).rejects.toThrow("ODS cell identity");
  });

  it("refuses a cell whose stored value differs from the captured quote", async () => {
    install({ locations: [{ value: "长石" }] });
    await expect(readOdsCell("src-1", cell)).rejects.toThrow("ODS quote mismatch");
  });

  it("refuses a cell from a different job attempt or input source", async () => {
    install({ locations: [{}], jobOverride: { attempt: 2 } });
    await expect(readOdsCell("src-1", cell)).rejects.toThrow("ODS job identity");
    install({ locations: [{}], jobOverride: { input_ref: "src-other" } });
    await expect(readOdsCell("src-1", cell)).rejects.toThrow("ODS job identity");
    install({ locations: [{}], jobOverride: { state: "failed" } });
    await expect(readOdsCell("src-1", cell)).rejects.toThrow("ODS job identity");
  });

  it("refuses a receipt whose fingerprint does not match its content", async () => {
    install({ locations: [{}] });
    const invoke = vi.fn(async (command: string, args: Record<string, unknown>) => {
      const request = args.request as { operation: string; payload: Record<string, unknown> };
      if (request.operation === "jobs_get") return { status: 200, body: job };
      if (request.operation === "job_output") {
        return { status: 200, body: { content: "{}", metadata: { kind: "loss_report", sha256: "wrong", byte_length: 2 } } };
      }
      throw new Error("unexpected operation");
    });
    window.__TAURI__ = { core: { invoke } };
    await expect(readOdsCell("src-1", cell)).rejects.toThrow();
  });

  it("refuses a loss report that is not an ODS format receipt", async () => {
    install({ content: JSON.stringify({ params: { format: { format: "pdf", locations: [] } } }) });
    await expect(readOdsCell("src-1", cell)).rejects.toThrow("ODS receipt");
  });
});

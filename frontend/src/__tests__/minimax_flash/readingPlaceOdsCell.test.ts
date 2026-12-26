import { createHash, webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readOdsWindow, readOdsCell, type OdsCell } from "../../presentation/readingPlace";
import { outputReceipt } from "../fixtures/jobContentCoreFixture";

beforeEach(() => { vi.stubGlobal("crypto", webcrypto); });
afterEach(() => { vi.unstubAllGlobals(); });

const job = { job_id: "job-1", input_ref: "src-1", state: "succeeded", attempt: 1 };
const cell: OdsCell = { job_id: "job-1", attempt: 1, path: "Beta/r14c3", value: "石英" };
const location = {
  kind: "odf_table_cell", sheet: "Beta", row: 14, column: 3, path: "Beta/r14c3", value: "石英",
};

function install({
  locations = [location], jobOverride = {}, format = "ods", corruptDigest = false,
}: {
  locations?: Record<string, unknown>[];
  jobOverride?: Record<string, unknown>;
  format?: string;
  corruptDigest?: boolean;
} = {}) {
  const content = JSON.stringify({ params: { format: { format, locations } } });
  const receipt = outputReceipt("loss_report", content);
  if (corruptDigest) receipt.metadata.sha256 = "0".repeat(64);

  const invoke = vi.fn(async (command: string, args?: Record<string, unknown>) => {
    const request = args?.request as { operation: string } | undefined;
    if (command !== "core_command" || !request) throw new Error("unexpected Core command");
    if (request.operation === "jobs_get") return { status: 200, body: { ...job, ...jobOverride } };
    if (request.operation === "job_output") return { status: 200, body: receipt };
    throw new Error("unexpected operation " + request.operation);
  });
  vi.stubGlobal("__TAURI__", { core: { invoke } });
  return invoke;
}

describe("SIMULATED ODS cell readback", () => {
  it("loads the exact job and loss report for the pinned cell", async () => {
    const invoke = install();
    await expect(readOdsCell("src-1", cell)).resolves.toEqual(cell);
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(invoke).toHaveBeenCalledWith("core_command", {
      request: { operation: "jobs_get", payload: { job_id: "job-1" } },
    });
    expect(invoke).toHaveBeenCalledWith("core_command", {
      request: { operation: "job_output", payload: { job_id: "job-1", kind: "loss_report" } },
    });
  });

  it("opens adjacent values only from the pinned sheet and verifies the stored quote first",async()=>{
    const neighbor={...location,path:"Beta/r14c2",column:2,value:"同表"};
    const invoke=install({locations:[location,neighbor,{...neighbor,path:"Other/r14c2",sheet:"Other",value:"另一表"}]});
    const hash=createHash("sha256").update(cell.value).digest("hex");
    const window=await readOdsWindow("src-1",{...cell,value:""},hash);
    expect(window.rows.find(r=>r.number===14)?.values).toEqual([null,"同表","石英"]);
    expect(invoke).toHaveBeenCalledTimes(2);
    await expect(readOdsWindow("src-1",cell,"0".repeat(64))).rejects.toThrow("checksum");
  });

  it("rejects invalid coordinates before reading job data", async () => {
    const invoke = install();
    await expect(readOdsCell("src-1", { ...cell, path: "Beta/r0c3" })).rejects.toThrow("ODS locator");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("rejects the same value on another sheet, a duplicate or contradictory coordinates", async () => {
    for (const locations of [
      [{ ...location, sheet: "Gamma", path: "Gamma/r14c3" }],
      [location, { ...location }],
      [{ ...location, sheet: "Gamma" }],
      [{ ...location, row: 15 }],
      [{ ...location, column: 4 }],
    ]) {
      install({ locations });
      await expect(readOdsCell("src-1", cell)).rejects.toThrow("ODS cell identity");
    }
    install({ locations: [{ ...location, row: "14" }] });
    await expect(readOdsCell("src-1", cell)).rejects.toThrow("ODS coordinates");
  });

  it("checks the research quote when no reading checksum is given", async () => {
    install({ locations: [{ ...location, value: "长石" }] });
    await expect(readOdsCell("src-1", cell)).rejects.toThrow("ODS quote mismatch");
  });

  it("restores the reader from the original value and refuses a mismatched checksum", async () => {
    install();
    const checksum = createHash("sha256").update("石英", "utf8").digest("hex");
    await expect(readOdsCell("src-1", { ...cell, value: "" }, checksum)).resolves.toEqual(cell);
    await expect(readOdsCell("src-1", cell, "0".repeat(64))).rejects.toThrow("ODS cell checksum mismatch");
  });

  it("rejects changed job, attempt, input or status", async () => {
    for (const jobOverride of [{ job_id: "job-2" }, { attempt: 2 }, { input_ref: "other" }, { state: "failed" }]) {
      install({ jobOverride });
      await expect(readOdsCell("src-1", cell)).rejects.toThrow("ODS job identity");
    }
  });

  it("checks the receipt digest even when the cell and quote match", async () => {
    install({ corruptDigest: true });
    await expect(readOdsCell("src-1", cell)).rejects.toThrow("产物种类、SHA256或UTF8字节长度不匹配");
  });

  it("rejects a valid receipt for another format", async () => {
    install({ format: "pdf" });
    await expect(readOdsCell("src-1", cell)).rejects.toThrow("ODS receipt");
  });
});

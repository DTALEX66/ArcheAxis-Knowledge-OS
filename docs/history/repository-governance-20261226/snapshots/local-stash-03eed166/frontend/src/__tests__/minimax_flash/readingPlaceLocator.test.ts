import { describe, expect, it } from "vitest";
import { readReadingLocator } from "../../presentation/coreReadingPlace";
import { odsCellFromPosition, pdfPageFromPosition } from "../../presentation/readingPlace";

const cell = (path: string, extra: Record<string, unknown> = {}) => JSON.stringify({
  type: "format_location", kind: "odf_table_cell", location_status: "located",
  path, job_id: "job-1", attempt: 1, ...extra,
});

describe("ODS cell locator", () => {
  it("keeps the exact sheet and C14 coordinates, including a slash in the sheet name", () => {
    for (const path of ["Beta/r14c3", "一组/二组/r14c3"]) {
      expect(odsCellFromPosition(cell(path), "石英")).toEqual({
        job_id: "job-1", attempt: 1, path, value: "石英",
      });
    }
  });

  it("ignores unrelated locations but refuses a cell whose location is unverified", () => {
    expect(odsCellFromPosition(JSON.stringify({ type: "text", start: 0, end: 4 }), "x")).toBeUndefined();
    expect(odsCellFromPosition(cell("Beta/r14c3", { kind: "object_path" }), "x")).toBeUndefined();
    expect(() => odsCellFromPosition(cell("Beta/r14c3", { location_status: "unverified" }), "石英"))
      .toThrow("ODS locator");
  });

  it("rejects malformed paths and coordinates outside the Core u32 range", () => {
    for (const path of [
      "Beta/r0c3", "Beta/r14c0", "Beta/C14", "Beta/r14c3x", "Beta/row14/col3", " /r14c3",
      "Beta/r014c3", "Beta/r14c03", "Beta/r4294967296c3", "Beta/r14c4294967296",
    ]) {
      expect(() => odsCellFromPosition(cell(path), "石英")).toThrow("ODS locator");
    }
    const last = "Beta/r4294967295c4294967295";
    expect(odsCellFromPosition(cell(last), "石英")?.path).toBe(last);
  });

  it("requires a job identity and a positive safe integer attempt", () => {
    for (const job_id of ["", "  ", null]) {
      expect(() => odsCellFromPosition(cell("Beta/r14c3", { job_id }), "石英")).toThrow("ODS locator");
    }
    for (const attempt of [0, -1, "1", 1.5, true, null, [1], Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => odsCellFromPosition(cell("Beta/r14c3", { attempt }), "石英")).toThrow("ODS locator");
    }
  });
});

describe("PDF page projection", () => {
  const locator = (path: unknown) => ({
    type: "pdf_line", path, kind: "line", job_id: "pdf-job", attempt: 1,
    char_start: 0, char_end: 4, result_sha256: "a".repeat(64), checksum: "b".repeat(64),
  });

  it("reads the page from a canonical line and from a saved citation with only its path", () => {
    const pinned = locator(["page-3", "line-12"]);
    expect(readReadingLocator(pinned)).toEqual(pinned);
    expect(pdfPageFromPosition(JSON.stringify(pinned))).toBe(3);
    const path = ["page-12", "line-1"];
    expect(pdfPageFromPosition(JSON.stringify({ type: "pdf_line", path }))).toBe(12);
    expect(pdfPageFromPosition(JSON.stringify({ type: "text", path }))).toBeUndefined();
  });

  it("never projects a page from a malformed or ambiguous line path", () => {
    for (const path of [
      ["page-0", "line-1"], ["chapter-3", "line-1"], ["page-3"], ["page-3", 12],
      ["page-3", "line-0"], ["page-3", "row-1"], ["page-3", "line-1", "extra"],
      ["page-9007199254740992", "line-1"], ["page-3", "line-9007199254740992"],
      { 0: "page-3", 1: "line-1" }, null,
    ]) {
      const pinned = locator(path);
      expect(pdfPageFromPosition(JSON.stringify(pinned))).toBeUndefined();
      expect(() => readReadingLocator(pinned)).toThrow("reading locator");
    }
  });
});

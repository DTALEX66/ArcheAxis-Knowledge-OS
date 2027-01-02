import { describe, expect, it } from "vitest";
import { conversionKindFor, EXTENSION_TO_KIND, legacyOfficeRequirementFor } from "../api/conversionKinds";

describe("original file conversion route declarations", () => {
  it("does not infer a format from an extensionless name or dot in a parent directory", () => {
    for (const name of ["pdf", "DOC", "png", "xls", "folder.pdf/doc", "folder.png\\pdf", "name.", "", "folder.pdf/"]) {
      expect(conversionKindFor(name), name).toBeNull();
    }
  });

  it("never returns inherited object members for unregistered suffixes", () => {
    for (const name of ["sample.constructor", "sample.__proto__", "sample.toString", "sample.hasOwnProperty", "sample.unknown", "sample.EXE"]) {
      expect(conversionKindFor(name), name).toBeNull();
    }
  });

  it("recognizes registered case-insensitive suffixes only on the final file segment", () => {
    for (const [name, kind] of [["paper.PDF", "pdf"], [".pdf", "pdf"], [".DOC", "office"], ["backup.final.docx", "office"], ["root.dir/photo.JPEG", "image"], ["C:\\dir.with.dot\\report.PDF", "pdf"], [".report.pdf", "pdf"], ["a..pdf", "pdf"], ["bundle.part.tar", "archive"], ["root/clip.SRT", "subtitles"]]) {
      expect(conversionKindFor(name), name).toBe(kind);
    }
  });

  it("keeps all 83 registered suffixes and all 10 declaration kinds", () => {
    const entries = Object.entries(EXTENSION_TO_KIND);
    expect(entries).toHaveLength(83);
    expect(new Set(entries.map(([, kind]) => kind)).size).toBe(10);
    for (const [suffix, kind] of entries) {
      expect(conversionKindFor(`sample.${suffix}`), suffix).toBe(kind);
      expect(conversionKindFor(`nested.path/sample.${suffix.toUpperCase()}`), suffix).toBe(kind);
      expect(conversionKindFor(suffix), suffix).toBeNull();
    }
  });

  it("keeps legacy Office requirements limited to actual .doc, .xls and .ppt suffixes", () => {
    for (const name of ["doc", "xls", "ppt", "dir.doc/ppt", "file.docx", "file.constructor"]) {
      expect(legacyOfficeRequirementFor(name), name).toBeNull();
    }
    for (const [name, engine] of [["paper.DOC", "declared antiword binary + license/permission readback"], [".doc", "declared antiword binary + license/permission readback"], ["root/data.xls", "xlrd engine + BIFF/formula/style loss receipt"], ["C:\\dir\\slides.PPT", "declared Tika/JVM + version and slide loss receipt"]]) {
      expect(legacyOfficeRequirementFor(name), name).toEqual({
        capability: "office.structure", engine_requirement: engine,
        qualification: "DECLARATION_ONLY", requires_actual_result: true,
      });
    }
  });
});

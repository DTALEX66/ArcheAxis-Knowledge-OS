import { webcrypto } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import type { DocumentDto } from "../api/generated/core-contract";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { createEditablePptxCourse, EDITABLE_PPTX_COURSE_TITLE_PREFIX,
  reopenEditablePptxCourse, saveEditablePptxCourse } from "../presentation/editablePptxCourse";
import { sha256 } from "../presentation/exchangeProof";
import { slideText, type ImportedCourseV2 } from "../presentation/importedCourse";
import { importedCourseEditor } from "../presentation/importedCourseStorage";

const bridge = vi.hoisted(() => ({ call: vi.fn(), projection: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));
vi.mock("../presentation/importedCoursePptx", async original => ({
  ...await original<typeof import("../presentation/importedCoursePptx")>(), readCoursePptx: bridge.projection,
}));

beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  bridge.call.mockReset();
  bridge.projection.mockReset();
});

async function setup() {
  const bytes = new Uint8Array([0x50, 0x4b, 3, 4, 5]);
  const source = { file_name: "测试课堂.pptx", source_id: "src_deck", sha256: await sha256(bytes), byte_length: bytes.length,
    job_id: "course_pptx_work" };
  const sourceOriginal = { source_id: source.source_id, name: source.file_name, sha256: source.sha256,
    media_type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    content_base64: btoa(String.fromCharCode(...bytes)) };
  const draft = { title: "测试课堂", report: ["原件保留"], scenes: [1, 2].map(order => ({ order, title: `第 ${order} 页`,
    kind: "slide" as const, questions: [], slide: { id: `pptx-slide-${order}`, viewportSize: 1000, viewportRatio: 0.5625,
      theme: { backgroundColor: "#ffffff" }, elements: order === 1 ? [{ type: "text" as const, id: "pptx-slide-1-text",
        left: 42, top: 36, width: 916, height: 490, rotate: 0, defaultFontName: "system-ui", defaultColor: "#1f2937",
        content: "原始文字" }] : [] } })) };
  const course: ImportedCourseV2 = { ...draft, schema: "archeaxis.imported-course/v2", status: "candidate", grounding: "external_unverified",
    human_review_required: true, provenance: { ...source, adapter: "office-pptx-course/v1" } };
  const sourceFields = { source_id: source.source_id, source_revision: source.sha256 };
  const fake = async (id: string, version: number, title: string, editor_json: unknown, revision_basis: unknown = null) => ({
    document_id: id, version, title, editor_json, revision_basis, ...sourceFields,
    content_sha256: await sha256(new TextEncoder().encode(JSON.stringify({ id, version, editor_json }))),
    text_projection: "", blocks: [],
  } as DocumentDto);
  const parent = await fake("doc_parent", 1, "外部课程候选 · " + course.title, importedCourseEditor(course));
  const history = new Map<string, DocumentDto[]>([[parent.document_id, [parent]]]);
  bridge.projection.mockResolvedValue({ draft, jobId: source.job_id });
  bridge.call.mockImplementation(async (operation, args) => {
    switch (operation) {
      case "source_original":
        expect(args.source_id).toBe(source.source_id);
        return structuredClone(sourceOriginal);
      case "document_get":
      case "document_version": {
        const versions = history.get(args.document_id);
        const doc = operation === "document_get" ? versions?.at(-1) : versions?.[args.version - 1];
        if (!doc) throw new ApiError(404, "missing");
        return structuredClone(doc);
      }
      case "document_create": {
        const body = args.body;
        const id = await documentRequestIdentity(body.create_request_id);
        expect(body).toMatchObject(sourceFields);
        const original = history.get(id)?.[0];
        if (original) return structuredClone(original);
        const doc = await fake(id, 1, body.title, body.editor_json);
        history.set(id, [structuredClone(doc)]);
        return doc;
      }
      case "document_draft": {
        const list = history.get(args.document_id)!;
        const last = list.at(-1)!;
        if (args.body.expected_version !== last.version) throw new ApiError(409, "changed");
        const doc = await fake(last.document_id, last.version + 1, last.title, args.body.editor_json, args.body.revision_basis);
        list.push(structuredClone(doc));
        return doc;
      }
      default:
        throw new Error(operation);
    }
  });
  return { parent: { document: parent, course }, history, sourceOriginal };
}

describe("editable PPTX classroom", () => {
  it("creates v1 separately, reopens it from fixed sources, and leaves original candidate untouched", async () => {
    const { parent, history } = await setup();
    const editable = await createEditablePptxCourse(parent);
    expect(editable.document.document_id).not.toBe(parent.document.document_id);
    expect(editable.document.title).toBe(EDITABLE_PPTX_COURSE_TITLE_PREFIX + parent.course.title);
    expect(editable.document.version).toBe(1);
    expect(editable.parent).toEqual({ document_id: parent.document.document_id, version: 1, content_sha256: parent.document.content_sha256 });
    expect(editable.document.source_revision).toBe(parent.document.source_revision);
    expect(editable.pages[0].slide.elements[0].left).toBe(42);
    expect(slideText(editable.pages[0].slide.elements[0].content)).toBe("原始文字");
    expect(editable.pages[1].slide.elements).toEqual([]);
    expect(history.get(parent.document.document_id)).toEqual([parent.document]);
    bridge.call.mockClear();
    bridge.projection.mockClear();
    expect(await reopenEditablePptxCourse(editable.document.document_id)).toEqual(editable);
    expect(new Set(bridge.call.mock.calls.map(([operation]) => operation)))
      .toEqual(new Set(["document_get", "document_version", "source_original"]));
    expect(bridge.projection).not.toHaveBeenCalled();
    expect(await createEditablePptxCourse(parent)).toEqual(editable);
  });

  it("writes later revisions through CAS and preserves both initial edit and another window's newer version", async () => {
    const { parent, history } = await setup();
    const editable = await createEditablePptxCourse(parent);
    const revised = structuredClone(editable.pages);
    revised[0].slide.elements[0].left = 77;
    revised[0].slide.elements[0].top = 58;
    revised[0].slide.elements[0].defaultColor = "#aa44ee";
    revised[0].slide.elements[0].content = "编辑 &lt;script&gt;字面&lt;/script&gt; &amp; 示例";
    revised[1].slide.elements.push({ ...revised[0].slide.elements[0], id: "individual-page-text", content: "补写空白页" });
    const saved = await saveEditablePptxCourse(editable, revised);
    expect(saved.document.version).toBe(2);
    expect(saved.document.revision_basis).toMatchObject({ reference_version: 1, position: { original_course: editable.parent } });
    expect(saved.pages).toEqual(revised);
    expect(slideText(saved.pages[0].slide.elements[0].content)).toBe("编辑 <script>字面</script> & 示例");
    expect(await saveEditablePptxCourse(editable, revised)).toEqual(saved);
    const conflicting = structuredClone(revised);
    conflicting[0].title = "另一份本地改动";
    await expect(saveEditablePptxCourse(editable, conflicting)).rejects.toMatchObject({ status: 409 });
    expect(history.get(editable.document.document_id)).toEqual([editable.document, saved.document]);
    expect(history.get(parent.document.document_id)).toEqual([parent.document]);
    expect(bridge.call.mock.calls.filter(([operation]) => operation === "document_draft")).toHaveLength(1);
  });

  it("rejects changed parent history and original bytes on independent reopen", async () => {
    const { parent, history, sourceOriginal } = await setup();
    const first = await createEditablePptxCourse(parent);
    history.get(parent.document.document_id)!.push({ ...parent.document, version: 2, content_sha256: "b".repeat(64) });
    expect(await reopenEditablePptxCourse(first.document.document_id)).toEqual(first);
    sourceOriginal.content_base64 = btoa("changed");
    await expect(reopenEditablePptxCourse(first.document.document_id)).rejects.toThrow("原件字节核验失败");
    sourceOriginal.content_base64 = btoa(String.fromCharCode(...[0x50, 0x4b, 3, 4, 5]));
    history.get(parent.document.document_id)![0] = { ...parent.document, content_sha256: "c".repeat(64) };
    await expect(reopenEditablePptxCourse(first.document.document_id)).rejects.toThrow("固定版本无法核对");
  });

  it("rejects forged page identity and out-of-canvas geometry before any Core write", async () => {
    const { parent } = await setup();
    const first = await createEditablePptxCourse(parent);
    bridge.call.mockClear();
    const forged = structuredClone(first.pages);
    forged[0].slide.id = "different-slide";
    await expect(saveEditablePptxCourse(first, forged)).rejects.toThrow("来源或页序不符");
    forged[0].slide.elements[0].left = -1;
    await expect(saveEditablePptxCourse(first, forged)).rejects.toThrow("文本内容或坐标无效");
    expect(bridge.call.mock.calls.some(([operation]) => ["document_create", "document_draft"].includes(operation))).toBe(false);
  });
});

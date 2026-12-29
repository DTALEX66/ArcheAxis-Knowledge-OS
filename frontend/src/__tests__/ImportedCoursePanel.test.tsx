import { webcrypto } from "node:crypto";
import { ApiError } from "../api/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
const storage = vi.hoisted(() => ({ prepare: vi.fn(), save: vi.fn(), savePptx: vi.fn(), reopen: vi.fn(), call: vi.fn(),
  createEditable: vi.fn(), reopenEditable: vi.fn(), readEditable: vi.fn() }));
vi.mock("../presentation/importedCourseStorage", () => ({ prepareCourseImport: storage.prepare, saveCourseImport: storage.save, saveCoursePptx: storage.savePptx, reopenCourseImport: storage.reopen }));
vi.mock("../presentation/editablePptxCourse", () => ({ EDITABLE_PPTX_COURSE_TITLE_PREFIX: "可编辑 PPTX 课堂 · ",
  EDITABLE_PPTX_ATTRIBUTE:"archeaxis_editable_pptx_course", readEditablePptxCourse:storage.readEditable,
  createEditablePptxCourse: storage.createEditable, reopenEditablePptxCourse: storage.reopenEditable }));
vi.mock("../components/EditablePptxCourseEditor", () => ({ default: () => <div>已打开幻灯片编辑器</div> }));
vi.mock("../api/core", () => ({ coreCommand: storage.call }));
vi.mock("../components/OpenMaicWhiteboardChart", async importOriginal => {
  const actual = await importOriginal<typeof import("../components/OpenMaicWhiteboardChart")>();
  const { whiteboardChartOption } = await import("../presentation/openMaicWhiteboardChart");
  return { ...actual, OpenMaicChartPlot: ({ chart, label }: Parameters<typeof actual.OpenMaicChartPlot>[0]) => {
    const option = whiteboardChartOption(chart);
    return <div role="img" aria-label={label} data-axes={JSON.stringify([option.xAxis, option.yAxis])} />;
  } };
});
import { ImportedCoursePanel } from "../components/ImportedCoursePanel";
import { DiagnosticConsole } from "../components/DiagnosticConsole";
import { resetDiagnostics } from "../presentation/diagnostics";
import { parseOpenMaicCourse } from "../adapters/openmaicCourse";
import { parseOpenMaic17CourseManifest } from "../adapters/openmaicCourseV2";
import officialCourse from "../test/fixtures/openmaicV17.json?raw";
import { fixtureBytes } from "../test/fixtures/openmaic";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { sha256 } from "../presentation/exchangeProof";
import type { DocumentDto, OriginalDto } from "../api/generated/core-contract";

const draft = () => parseOpenMaicCourse(fixtureBytes());
const saved = () => ({ document: { document_id: "doc1", version: 1 }, course: { ...draft(), status: "candidate", grounding: "external_unverified", human_review_required: true } });
beforeEach(() => {
  resetDiagnostics();
  vi.stubGlobal("crypto", webcrypto); Object.values(storage).forEach(fn => fn.mockReset());
  storage.prepare.mockResolvedValue({ draft: draft(), requestId: "frozen1" });
  storage.save.mockResolvedValue(saved()); storage.reopen.mockResolvedValue(saved());
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
async function select(bytes = fixtureBytes()) {
  const file = new File([bytes], "manifest.json", { type: "application/json" });
  Object.defineProperty(file, "arrayBuffer", { value: async () => bytes.slice().buffer });
  await userEvent.setup().upload(screen.getByLabelText("选择课程文件"), file);
  await screen.findByRole("button", { name: "保全原件并保存课程候选" });
}
describe("optional external course import and reference practice", () => {
  it("the actual imported workbench keeps the chooser reachable without leaving a full-width replacement form over the lesson", async () => {
    vi.stubGlobal("CSS",{...globalThis.CSS,supports:()=>true});
    const bytes=new TextEncoder().encode(officialCourse);const latest=parseOpenMaic17CourseManifest(bytes);
    storage.prepare.mockResolvedValue({draft:latest,requestId:"frozen17"});
    storage.save.mockResolvedValue({document:{document_id:"doc1",version:1},course:{...latest,status:"candidate",grounding:"external_unverified",human_review_required:true}});
    render(<ImportedCoursePanel workbench />);
    const choose=screen.getByRole("button",{name:"选择课程文件"});
    const input=screen.getByLabelText("选择课程文件",{selector:"input"});
    expect(choose).toBeEnabled();expect(input).toHaveAttribute("type","file");
    expect(input).toHaveAttribute("tabindex","-1");expect(input).toHaveAttribute("hidden");expect(input).not.toBeVisible();
    expect(screen.getAllByRole("button",{name:"选择课程文件"})).toEqual([choose]);
    expect(choose).toHaveAccessibleDescription("选择课程清单、.maic.zip 课包或 PowerPoint，导入时保留原件。");
    const picker=vi.spyOn(input,"click");
    const user=userEvent.setup();await user.click(choose);
    expect(picker).toHaveBeenCalledTimes(1);expect(choose).toHaveFocus();
    await user.keyboard("{Enter}");expect(picker).toHaveBeenCalledTimes(2);expect(choose).toHaveFocus();
    picker.mockRestore();
    await select(bytes);
    const confirm=screen.getByRole("button",{name:"保全原件并保存课程候选"});
    await userEvent.setup().click(confirm);
    expect(await screen.findByText("候选已保存并读回核对；内容与参考答案仍待复核。")).toBeVisible();
    const replace=screen.getByText("更换课程或导入另一份");
    expect(replace.closest("details")).not.toHaveAttribute("open");
    expect(screen.getByRole("button",{name:"选择课程文件",hidden:true})).not.toBeVisible();
    const stage=screen.getByRole("region",{name:"当前课时内容"});expect(stage).toBeVisible();
    expect(stage).toHaveAttribute("data-slide-fit","window");
    const slide=screen.getByLabelText("文本幻灯片");expect(slide).toBeVisible();
    const calls=storage.call.mock.calls.length;
    await user.click(screen.getByRole("button",{name:"放大课件"}));
    expect(stage).toHaveAttribute("data-slide-fit","width");expect(screen.getByLabelText("文本幻灯片")).toBe(slide);
    await user.click(screen.getByRole("button",{name:"适应窗口"}));
    expect(stage).toHaveAttribute("data-slide-fit","window");expect(storage.call.mock.calls.length).toBe(calls);
    await user.click(screen.getByRole("button",{name:"下一节"}));
    expect(stage).not.toHaveAttribute("data-slide-fit");expect(screen.queryByRole("button",{name:"放大课件"})).toBeNull();
    await userEvent.setup().click(replace);
    expect(screen.getByRole("button",{name:"选择课程文件"})).toBeVisible();
    expect(storage.save).toHaveBeenCalledTimes(1);
  });

  it("explains the classroom caps without reading a large deck or claiming it has been saved", async () => {
    render(<ImportedCoursePanel />);
    const file = new File(["unread"], "大课件.PPTX");
    const read = vi.fn();
    Object.defineProperties(file, {size:{value:8*1024**2+1}, arrayBuffer:{value:read}});
    fireEvent.change(screen.getByLabelText("选择课程文件"), {target:{files:[file]}});
    const refusal = await screen.findByRole("alert");
    expect(refusal).toHaveTextContent("未读取或保存");
    expect(refusal).toHaveTextContent("8 MiB");
    expect(refusal).toHaveTextContent("文本课件最多 80 页");
    expect(refusal).toHaveTextContent("视觉课件最多 64 页");
    expect(refusal).toHaveTextContent("按页另存副本");
    expect(read).not.toHaveBeenCalled();
    expect(storage.savePptx).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", {name:"保全原件并保存课程候选"})).toBeNull();
  });

  it("offers the correct split advice only after a verified original and a known slide-count refusal", async () => {
    render(<ImportedCoursePanel />);
    const data=new Uint8Array([0x50,0x4b,3,4,5]);
    const file=new File([data],"材料.pptx");
    Object.defineProperty(file,"arrayBuffer",{value:async()=>data.slice().buffer});
    fireEvent.change(screen.getByLabelText("选择课程文件"), {target:{files:[file]}});
    const confirm=await screen.findByRole("button",{name:"保全原件并保存课程候选"});
    const {pptxCoursePageNotice}=await import("../presentation/pptxLimits");
    storage.savePptx.mockRejectedValueOnce(new Error("PPTX 原件已保全；课程尚未保存。"+pptxCoursePageNotice));
    fireEvent.click(confirm);
    expect(await screen.findByRole("alert")).toHaveTextContent("PPTX 原件已保全，课程尚未保存。文本课件超过 80 页");
    storage.savePptx.mockRejectedValueOnce(new Error("PPTX 原件已保全；课程尚未保存。OTHER"));
    fireEvent.click(screen.getByRole("button",{name:"同请求重试保存"}));
    await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent(/^PPTX 原件已保全，课程尚未保存。$/));
  });

  it("confirms PowerPoint before passing fixed bytes to the local course import", async () => {
    render(<ImportedCoursePanel />);
    const data = new Uint8Array([0x50, 0x4b, 3, 4, 5]);
    const file = new File([data], "Course.PPTX", { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" });
    Object.defineProperty(file, "arrayBuffer", { value: async () => data.slice().buffer });
    const user = userEvent.setup();
    await user.upload(screen.getByLabelText("选择课程文件"), file);
    const confirm = await screen.findByRole("button", { name: "保全原件并保存课程候选" });
    expect(storage.savePptx).not.toHaveBeenCalled();
    expect(storage.prepare).not.toHaveBeenCalled();
    const parent = saved();
    storage.savePptx.mockResolvedValue({ ...parent, course: { ...parent.course,
      provenance: { adapter: "office-pptx-course/v1" } } });
    await user.click(confirm);
    expect(await screen.findByText(/候选已保存并读回核对/)).toBeInTheDocument();
    expect(storage.savePptx).toHaveBeenCalledWith(
      { bytes: data, fileName: "Course.PPTX", sha256: expect.stringMatching(/^[a-f0-9]{64}$/) }, expect.any(Function));
    storage.createEditable.mockResolvedValue({ document: { document_id: "editable-doc" } });
    await user.click(screen.getByRole("button", { name: "打开或创建 PPTX 编辑副本" }));
    expect(await screen.findByText("已打开幻灯片编辑器")).toBeInTheDocument();
    expect(storage.createEditable).toHaveBeenCalledWith(expect.objectContaining({ document: parent.document }));
  });
  const pinnedDeck = {document_id:"deck_1",version:3,content_sha256:"a".repeat(64),title:"可编辑 PPTX 课堂 · 光",
    source_id:"original_1",source_revision:"b".repeat(64)};
  const deckBody = {...pinnedDeck,text_projection:"光",editor_json:{attrs:{archeaxis_editable_pptx_course:{}}}};
  it("P23 opens an exact editable deck once and preserves the mounted editor across a second request",async()=>{
    storage.call.mockResolvedValue(deckBody);
    storage.readEditable.mockResolvedValue({document:deckBody});
    const panel=render(<ImportedCoursePanel workbench fixedCourseware={pinnedDeck}/>);
    expect(await screen.findByText("已打开幻灯片编辑器")).toBeVisible();
    expect(storage.readEditable).toHaveBeenCalledWith(deckBody,pinnedDeck.document_id);
    panel.rerender(<ImportedCoursePanel workbench fixedCourseware={{...pinnedDeck,document_id:"deck_2"}}/>);
    expect(await screen.findByRole("alert")).toHaveTextContent("已保留当前内容");
    expect(screen.getByText("已打开幻灯片编辑器")).toBeVisible();
    expect(storage.call.mock.calls).toEqual([["document_get",{document_id:"deck_1"}]]);
    expect(storage.reopenEditable).not.toHaveBeenCalled();
    expect(storage.reopen).not.toHaveBeenCalled();
  });
  it.each([{version:4},{document_id:"other"},{content_sha256:"f".repeat(64)},{source_revision:"e".repeat(64)},
    {editor_json:{attrs:{archeaxis_visual_pptx_course:{},archeaxis_editable_pptx_course:{}}}},{editor_json:{attrs:{}}}])(
    "P23 rejects a changed or ambiguous deck without trying a different reader (%j)",async patch=>{
      storage.call.mockResolvedValue({...deckBody,...patch});
      render(<ImportedCoursePanel workbench fixedCourseware={pinnedDeck}/>);
      expect(await screen.findByRole("alert")).toHaveTextContent("无法核对所选课件的版本");
      expect(storage.call.mock.calls).toEqual([["document_get",{document_id:"deck_1"}]]);
      expect(storage.readEditable).not.toHaveBeenCalled();
      expect(storage.reopen).not.toHaveBeenCalled();
    });
  it("P23 keeps a file awaiting explicit import confirmation",async()=>{
    const panel=render(<ImportedCoursePanel/>);
    await select();
    panel.rerender(<ImportedCoursePanel fixedCourseware={pinnedDeck}/>);
    expect(await screen.findByRole("alert")).toHaveTextContent("已保留当前内容");
    expect(screen.getByRole("button",{name:"保全原件并保存课程候选"})).toBeEnabled();
    expect(storage.call).not.toHaveBeenCalled();
    expect(storage.save).not.toHaveBeenCalled();
  });
  it.each([
    ["source", 503, "原件保全结果未知，课程尚未提交。"],
    ["visual", 503, "PPTX 原件已保全。视觉课件导入暂不可用"],
    ["visual", 422, "PPTX 原件已保全。视觉课件未通过导入校验"],
    ["visual", 502, "原件已保全，课程保存结果待核对。"],
    ["receipt", 503, "原件已保全，课程保存结果待核对。"],
  ] as const)("reports the verified visual PPTX stage on %s %i without exposing response text", async (phase, status, notice) => {
    const bytes = new Uint8Array([0x50, 0x4b, 3, 4, 5]);
    const hash = await sha256(bytes);
    storage.call.mockImplementation(async operation => {
      if (operation === "source_import" && phase !== "source")
        return { source_id:"source_slides", sha256:hash, duplicate:false };
      if (operation === "course_openmaic_pptx_visual_import" && phase === "receipt") return {};
      throw new ApiError(status, "private-response");
    });
    const file = new File([bytes], "我的课件.pptx", { type:"application/vnd.openxmlformats-officedocument.presentationml.presentation" });
    Object.defineProperty(file, "arrayBuffer", { value: async () => bytes.slice().buffer });
    render(<ImportedCoursePanel workbench/>);
    const user = userEvent.setup();
    await user.upload(screen.getByLabelText("选择课程文件"), file);
    expect(await screen.findByText(file.name)).toBeVisible();
    const submit = screen.getByRole("button", { name:"导入视觉 PPTX 课堂" });
    await user.click(submit);
    expect(await screen.findByRole("alert")).toHaveTextContent(notice);
    expect(screen.queryByText(/private-response/)).not.toBeInTheDocument();
    expect(storage.call.mock.calls.map(([op]) => op)).toEqual(phase === "source"
      ? ["source_import"] : ["source_import","course_openmaic_pptx_visual_import"]);
    expect(submit).toBeEnabled();
    await user.click(screen.getByRole("button", { name:"清除预览" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(file.name)).toBeNull();
  });
  it("reopens migrated PPTX content and local audio with read-only Core calls", async () => {
    const bytes = new Uint8Array([0x50, 0x4b, 3, 4, 5]);
    const mime = "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    const source = { source_id: "source_pptx", sha256: await sha256(bytes) };
    const importer = { version: "0.3.1", sha256: "6a15b9cde267a1bead50772fc789e50204094007399ee23c5d1e9b5503b77405" };
    const literal = "<img src='example'> A";
    const profile = "embedded-media-and-charts/v1";
    const mp3 = new Uint8Array([0xff, 0xfb, 0x90, 0]);
    const audioHash = await sha256(mp3);
    let audio = { source_id: "source_audio", sha256: audioHash, media_type: "audio/mpeg" };
    const png = "iVBORw0KGgoAAAANSUhEUgAAADAAAAAeCAIAAADlxgqWAAAAW0lEQVR4nO3XMQqAUAwE0fmD91ZP/u0Fwc5RfO1CCNkqAzZKJEZiJEZiJEZiJGa5TOZ6d8bYv3whiZEYiZEYiZEYiZEYiZEYiZGY8X8db6tMYiRGYiTGpxc4OwCG/QM94jBeiAAAAABJRU5ErkJggg==";
    const rasterHash = await sha256(Uint8Array.from(atob(png), value => value.charCodeAt(0)));
    let raster = { source_id: "source_image", sha256: rasterHash, media_type: "image/png" };
    const createObjectURL = vi.fn(() => "blob:owned-pptx-test"), revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }));
    let savedDocument: DocumentDto, derived: OriginalDto;
    let localSource = source;
    storage.call.mockImplementation(async (operation, payload) => {
      if (operation === "source_import") return { ...source, duplicate: false };
      if (operation === "course_openmaic_pptx_visual_import") {
        expect(payload.body).toMatchObject({ source, profile });
        const request = payload.body.create_request_id;
        const frame = new TextEncoder().encode(JSON.stringify({
          schema: "archeaxis.openmaic-pptx-import-result/v1", status: "CANDIDATE", request_id: request, profile,
          source_sha256: source.sha256, importer_version: importer.version, importer_sha256: importer.sha256,
          slides: [
            { order: 1, viewport_width: 960, viewport_height: 720, elements: [] },
            { order: 2, viewport_width: 960, viewport_height: 720, elements: [
              { kind: "table", id: "s2-e2", x: 96, y: 96, width: 384, height: 144, rotate: 0,
                rows: [[literal, "B"], ["1", "2"]] },
              { kind: "image", id: "s2-e3", x: 500, y: 96, width: 144, height: 90, rotate: 12,
                sha256: rasterHash, flip_h: true, flip_v: false, crop: { left: 0, top: 0, right: 80, bottom: 100 } },
              { kind: "image", id: "s2-e4", x: 660, y: 96, width: 144, height: 90, rotate: 0,
                sha256: rasterHash, flip_h: false, flip_v: false },
              { kind: "chart", id: "s2-e5", x: 96, y: 280, width: 384, height: 260, rotate: 0,
                chart_type: "column", categories: ["Total"], series: [{ name: "Actual", values: [22] }, { name: "Plan", values: [11] }] },
              { kind: "audio", id: "s2-e6", x: 500, y: 300, width: 144, height: 40, rotate: 0, sha256: audioHash },
            ] },
          ],
          losses: [{ code: "formatting_and_notes_not_projected" }, { code: "unsupported_element", kind: "chart", slide_order: 1 }],
        }));
        const projection = { source_id: "source_projection", sha256: await sha256(frame) };
        derived = { ...projection, name: "visual.json", media_type: "application/json", content_base64: btoa(String.fromCharCode(...frame)) };
        savedDocument = { document_id: await documentRequestIdentity(request), title: "视觉 PPTX 课堂 · Course",
          source_id: source.source_id, source_revision: source.sha256, version: 1, content_sha256: "a".repeat(64),
          text_projection: "A B 1 2", blocks: [], editor_json: { attrs: { archeaxis_visual_pptx_course: {
            schema: "archeaxis.visual-pptx-course/v1", source, projection, importer, slide_count: 2, profile, images: [raster], media: [audio],
          } } } };
        return { schema: "archeaxis.visual-pptx-course-persistence/v1", status: "CANDIDATE", worker_invoked: true,
          document: savedDocument, projection };
      }
      if (operation === "document_get") {
        expect(payload.document_id).toBe(savedDocument.document_id);
        return savedDocument;
      }
      if (operation === "source_original") {
        if (payload.source_id === audio.source_id)
          return { ...audio, name: "stored.mp3", content_base64: btoa(String.fromCharCode(...mp3)) };
        if (payload.source_id === raster.source_id)
          return { ...raster, name: "previously-saved.bin", media_type: "application/octet-stream", content_base64: png };
        return payload.source_id === localSource.source_id
          ? { ...localSource, name: "Course.pptx", media_type: mime, content_base64: btoa(String.fromCharCode(...bytes)) }
          : derived;
      }
      if (operation === "documents_list") return { documents: [savedDocument], next_cursor: null };
      throw new Error(operation);
    });
    const user = userEvent.setup();
    const first = render(<ImportedCoursePanel />);
    const file = new File([bytes], "Course.pptx", { type: mime });
    Object.defineProperty(file, "arrayBuffer", { value: async () => bytes.slice().buffer });
    await user.upload(screen.getByLabelText("选择课程文件"), file);
    expect(storage.call).not.toHaveBeenCalled();
    await user.click(await screen.findByRole("button", { name: "导入视觉 PPTX 课堂" }));
    await user.click(await screen.findByRole("button", { name: "下一页" }));
    const cells = () => within(screen.getByRole("table", { name: "PowerPoint 表格" })).getAllByRole("cell").map(cell => cell.textContent);
    expect(cells()).toEqual([literal, "B", "1", "2"]);
    const pictures = await screen.findAllByRole("img", { name: "PowerPoint 内嵌图片" });
    expect(pictures).toHaveLength(2);
    expect(pictures[0]).toHaveAttribute("src", "blob:owned-pptx-test");
    expect(pictures[0]).toHaveStyle({ width: "125%" });
    expect(pictures[0].parentElement).toHaveStyle({ transform: "scale(-1, 1)" });
    expect(pictures[0].parentElement!.parentElement).toHaveStyle({ transform: "rotate(12deg)" });
    expect(document.querySelector("img[src='example']")).toBeNull();
    expect(await screen.findByLabelText("PowerPoint 内嵌音频")).toHaveAttribute("controls");
    expect(screen.getByLabelText("PowerPoint 内嵌音频")).not.toHaveAttribute("autoplay");
    expect(createObjectURL.mock.calls).toHaveLength(3);
    expect(screen.getByRole("table").parentElement).toHaveStyle({ left: "10%", width: "40%" });
    first.unmount();
    expect(revokeObjectURL).toHaveBeenCalledTimes(3);
    // A portable copy keeps the producer identity while both lookups use the destination workspace.
    const producer = { document_id: savedDocument!.document_id, source_id: source.source_id };
    localSource = { ...source, source_id: "destination_pptx" };
    raster = { ...raster, source_id: "destination_raster" };
    audio = { ...audio, source_id: "destination_audio" };
    derived = { ...derived!, source_id: "destination_projection" };
    const projection = { source_id: derived.source_id, sha256: derived.sha256 };
    savedDocument = { ...savedDocument!, document_id: await documentRequestIdentity("portable_import_course"),
      source_id: localSource.source_id, editor_json: { attrs: { archeaxis_visual_pptx_course: {
        schema: "archeaxis.visual-pptx-course/v1", source: localSource, projection, importer, slide_count: 2, producer,
        profile, images: [raster], media: [audio],
      } } } };
    storage.call.mockClear();
    const second=render(<ImportedCoursePanel />);
    await user.click(screen.getByRole("button", { name: "浏览已保存文档" }));
    await user.click(await screen.findByRole("button", { name: "打开 视觉 PPTX 课堂 · Course" }));
    await user.click(await screen.findByRole("button", { name: "下一页" }));
    expect(cells()).toEqual([literal, "B", "1", "2"]);
    expect(await screen.findAllByRole("img", { name: "PowerPoint 内嵌图片" })).toHaveLength(2);
    expect(await screen.findByLabelText("PowerPoint 内嵌音频")).toHaveAttribute("src", "blob:owned-pptx-test");
    const chart = await screen.findByRole("img", { name: "PowerPoint 柱状图" });
    expect(JSON.parse(chart.getAttribute("data-axes")!)).toMatchObject([{ type: "category", data: ["Total"] }, { type: "value" }]);
    await user.click(screen.getByText("查看本页图表数据"));
    const chartData = await screen.findByRole("table", { name: "图表数据" });
    expect(within(chartData).getAllByRole("columnheader").map(cell => cell.textContent)).toEqual(["类别", "Actual", "Plan"]);
    expect(within(chartData).getAllByRole("cell").map(cell => cell.textContent)).toEqual(["22", "11"]);
    await user.click(screen.getByText("导入范围"));
    expect(screen.getByText("有图表无法完整导入，请在 PowerPoint 原件中查看。")).toBeVisible();
    expect(storage.call.mock.calls.map(([op]) => op)).toEqual(["documents_list", "document_get", "source_original", "source_original", "source_original", "source_original"]);
    expect(storage.call.mock.calls.filter(([op]) => op === "source_original").map(([, payload]) => payload.source_id))
      .toEqual([localSource.source_id, projection.source_id, raster.source_id, audio.source_id]);
    second.unmount();
    storage.call.mockClear();
    render(<ImportedCoursePanel workbench fixedCourseware={savedDocument}/>);
    await user.click(await screen.findByRole("button", {name:"下一页"}));
    expect(cells()).toEqual([literal,"B","1","2"]);
    expect(storage.call.mock.calls.map(([op])=>op)).toEqual(["document_get","source_original","source_original","source_original","source_original"]);
    expect(storage.reopen).not.toHaveBeenCalled();
  });
  it("only writes after explicit preview confirmation, uses literal text, and does not record mastery", async () => {
    render(<ImportedCoursePanel />); await select();
    expect(storage.save).not.toHaveBeenCalled();
    expect(screen.getByText(/选择来源 <script>/)).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "保全原件并保存课程候选" }));
    expect(await screen.findByText(/候选已保存并读回核对/)).toBeInTheDocument();
    expect(storage.save).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", {name:"核对课件参考答案"})).toBeDisabled();
    expect(screen.queryByText(/课件解析：/)).toBeNull();
    await userEvent.setup().click(screen.getByLabelText("原件"));
    await userEvent.setup().click(screen.getByRole("button", { name: "核对课件参考答案" }));
    expect(screen.getByText(/与课件参考答案一致/)).toHaveTextContent("不代表掌握");
    await userEvent.setup().click(screen.getByLabelText("猜测"));
    expect(screen.queryByText(/课件解析：/)).toBeNull();
    expect(screen.queryByText(/与课件参考答案一致/)).toBeNull();
    expect(storage.call).not.toHaveBeenCalled();
  });
  it("invalid files keep the parser reason in explicit diagnostics and never offer a write", async () => {
    storage.prepare.mockRejectedValue(new Error("$.scenes[0].type：不支持 slide"));
    render(<><ImportedCoursePanel /><DiagnosticConsole /></>);
    const file = new File(["{}"], "manifest.json", { type: "application/json" });
    Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode("{}").buffer });
    await userEvent.setup().upload(screen.getByLabelText("选择课程文件"), file);
    expect(await screen.findByRole("alert")).toHaveTextContent("请核对文件格式");
    expect(document.body.textContent).not.toContain("$.scenes[0].type");
    fireEvent.click(screen.getByRole("button", { name: "查看诊断：课程导入错误详细信息" }));
    expect(screen.getByRole("region", { name: "诊断控制台" })).toHaveTextContent("$.scenes[0].type：不支持 slide");
    expect(screen.queryByRole("button", { name: "保全原件并保存课程候选" })).not.toBeInTheDocument();
    expect(storage.save).not.toHaveBeenCalled();
  });
  it("unknown save results stay unresolved and retry uses the frozen selection, not a new request", async () => {
    storage.save.mockRejectedValueOnce(new Error("原件已保全；课程保存结果待核对。"));
    render(<ImportedCoursePanel />); await select();
    const user = userEvent.setup(); await user.click(screen.getByRole("button", { name: "保全原件并保存课程候选" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("待核对");
    expect(screen.queryByText(/候选已保存并读回核对/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "同请求重试保存" }));
    await screen.findByText(/候选已保存并读回核对/);
    expect(storage.save.mock.calls[0][0]).toBe(storage.save.mock.calls[1][0]);
    expect(storage.prepare).toHaveBeenCalledTimes(1);
  });
  it("does not preserve an obsolete empty list or lose the specific diagnostic when reloading fails", async () => {
    const user = userEvent.setup();
    storage.call.mockResolvedValueOnce({ documents: [], next_cursor: null }).mockRejectedValueOnce(new Error("catalog read dropped"));
    render(<><ImportedCoursePanel /><DiagnosticConsole /></>);
    const browse = screen.getByRole("button", { name: "浏览已保存文档" });
    await user.click(browse);
    expect(await screen.findByText("没有已保存文档。")).toBeInTheDocument();
    await user.click(browse);
    expect(await screen.findByRole("alert")).toHaveTextContent("列表读取失败");
    expect(screen.queryByText("没有已保存文档。")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain("catalog read dropped");
    await user.click(screen.getByRole("button", { name: "查看诊断：课程导入错误详细信息" }));
    expect(screen.getByRole("region", { name: "诊断控制台" })).toHaveTextContent("catalog read dropped");
    expect(storage.call).toHaveBeenCalledTimes(2);
  });
  it("lists only on request, reads selected documents, and never presents a failed list as empty", async () => {
    render(<ImportedCoursePanel />); expect(storage.call).not.toHaveBeenCalled();
    storage.call.mockRejectedValueOnce(new Error("offline"));
    await userEvent.setup().click(screen.getByRole("button", { name: "浏览已保存文档" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("列表读取失败");
    expect(screen.queryByText("没有已保存文档。", { exact: true })).not.toBeInTheDocument();
    storage.call.mockResolvedValue({ documents: [{ document_id: "doc1", title: "外部课程候选 · 证据与来源" }], next_cursor: null });
    await userEvent.setup().click(screen.getByRole("button", { name: "浏览已保存文档" }));
    await userEvent.setup().click(await screen.findByRole("button", { name: "打开 外部课程候选 · 证据与来源" }));
    await waitFor(() => expect(storage.reopen).toHaveBeenCalledWith("doc1"));
    expect(await screen.findByText(/已从保存的原件与文档重新核对/)).toBeInTheDocument();
  });
  it("keeps a submitted save single-flight through repeated clicks", async () => {
    let complete!: (value: unknown) => void;
    storage.save.mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
    render(<ImportedCoursePanel />); await select();
    const button = screen.getByRole("button", { name: "保全原件并保存课程候选" });
    fireEvent.click(button); fireEvent.click(button);
    expect(storage.save).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/候选已保存并读回核对/)).not.toBeInTheDocument();
    complete(saved()); await screen.findByText(/候选已保存并读回核对/);
  });
  it("does not publish a late unmounted reply into a reopened panel; reselect retains the frozen request", async () => {
    let complete!: (value: unknown) => void;
    storage.save.mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
    const first = render(<ImportedCoursePanel />); await select();
    await userEvent.setup().click(screen.getByRole("button", { name: "保全原件并保存课程候选" }));
    const frozen = storage.save.mock.calls[0][0]; first.unmount();
    render(<ImportedCoursePanel />); complete(saved());
    await waitFor(() => expect(screen.queryByText(/候选已保存并读回核对/)).not.toBeInTheDocument());
    await select(); await userEvent.setup().click(screen.getByRole("button", { name: "保全原件并保存课程候选" }));
    await screen.findByText(/候选已保存并读回核对/);
    expect(storage.save.mock.calls[1][0].requestId).toBe(frozen.requestId);
  });
});

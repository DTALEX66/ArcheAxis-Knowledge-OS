import { webcrypto } from "node:crypto";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import EditablePptxCourseEditor from "../components/EditablePptxCourseEditor";
import { slideText } from "../presentation/importedCourse";
import type { StoredEditablePptxCourse } from "../presentation/editablePptxCourse";
import { VisualPptxCourse } from "../components/VisualPptxCourse";
import { ImportedCoursePosition } from "../presentation/importedCourseStorage";
import { CoreWorkingStateSession, type WorkingRead } from "../presentation/coreWorkingState";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";

const bridge = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("../presentation/editablePptxCourse", () => ({ saveEditablePptxCourse: bridge.save }));

const hash = "a".repeat(64);
function initial(): StoredEditablePptxCourse {
  return {
    title: "固定课件", parent: { document_id: "original", version: 1, content_sha256: hash },
    document: { document_id: "copy", title: "可编辑 PPTX 课堂 · 固定课件", version: 1, content_sha256: hash,
      source_id: "pptx", source_revision: hash, editor_json: {}, text_projection: "", blocks: [] },
    pages: [
      { order: 1, title: "第一页", slide: { id: "slide1", viewportSize: 960, viewportRatio: .75,
        theme: { backgroundColor: "#ffffff" }, elements: [] } },
      { order: 2, title: "第二页", slide: { id: "slide2", viewportSize: 960, viewportRatio: .75,
        theme: { backgroundColor: "#ffffff" }, elements: [] } },
    ],
  };
}

it("uses the donor to add, edit and move a textbox, then saves only the derivative", async () => {
  vi.stubGlobal("crypto", webcrypto);
  const user = userEvent.setup(), original = initial(), onClose = vi.fn();
  bridge.save.mockImplementation(async (doc, pages) => ({ ...doc, pages, document: { ...doc.document, version: 2 } }));
  const { unmount } = render(<EditablePptxCourseEditor initial={original} onClose={onClose}
    renderSlide={slide => <output>{slide.elements.map(element => slideText(element.content)).join("\n")}</output>} />);
  await user.click(screen.getByRole("button", { name: "下一页" }));
  await user.click(screen.getByRole("button", { name: "新增文本框" }));
  fireEvent.change(screen.getByRole("textbox", { name: "文字" }), { target: { value: "本地标记 <script>" } });
  fireEvent.change(screen.getByRole("spinbutton", { name: "横向位置" }), { target: { value: "150" } });
  fireEvent.change(screen.getByRole("spinbutton", { name: "纵向位置" }), { target: { value: "225" } });
  expect(screen.getByRole("button", { name: "返回课堂候选" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "保存可编辑副本" }));
  expect(await screen.findByText("可编辑副本已保存为第 2 版。")).toBeInTheDocument();
  expect(bridge.save).toHaveBeenCalledTimes(1);
  const [base, pages] = bridge.save.mock.calls[0];
  expect(base).toBe(original);
  expect(original.pages[1].slide.elements).toEqual([]);
  expect(pages[1].slide.elements[0]).toMatchObject({ left: 150, top: 225 });
  expect(slideText(pages[1].slide.elements[0].content)).toBe("本地标记 <script>");
  expect(document.querySelector("script")).toBeNull();
  await user.click(screen.getByRole("button", { name: "返回课堂候选" }));
  expect(onClose).toHaveBeenCalledOnce();
  unmount();
  vi.unstubAllGlobals();
});

it("keeps the edited text and puts a technical save failure in diagnostics", async () => {
  vi.stubGlobal("crypto", webcrypto);
  bridge.save.mockReset().mockRejectedValueOnce(new Error("Core /api/workspace request_id=private_probe"));
  try {
    const user = userEvent.setup();
    render(<EditablePptxCourseEditor initial={initial()} onClose={vi.fn()} renderSlide={() => null} />);
    await user.click(screen.getByRole("button", {name:"新增文本框"}));
    fireEvent.change(screen.getByLabelText("文字"),{target:{value:"保留本次编辑"}});
    await user.click(screen.getByRole("button",{name:"保存可编辑副本"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("保存结果未确认");
    expect(document.body.textContent).not.toContain("private_probe");
    expect(screen.getByLabelText("文字")).toHaveValue("保留本次编辑");
    expect(screen.getByRole("button",{name:"查看诊断：幻灯片编辑失败"})).toBeEnabled();
    expect(bridge.save).toHaveBeenCalledTimes(1);
  } finally { vi.unstubAllGlobals(); }
});

it("permits a manual visual-course position read after the first read failed and blocks writes until then", async () => {
  vi.stubGlobal("crypto", webcrypto);
  const read = vi.spyOn(ImportedCoursePosition.prototype,"read")
    .mockRejectedValueOnce(new Error("offline position")).mockResolvedValueOnce(2);
  // Stubbing read() bypasses its saved-version update. Reflect the confirmed
  // second read so this fixture distinguishes it from a first, unsaved visit.
  const confirmed = vi.spyOn(ImportedCoursePosition.prototype,"hasSavedPosition","get").mockReturnValue(true);
  const save = vi.spyOn(ImportedCoursePosition.prototype,"save");
  try {
    const state: WorkingRead = {
      schema:"archeaxis.ui-working-state/v1", workspace_id:"b".repeat(32), restore_epoch:"c".repeat(32), state_revision:0,
      state:{ drafts:{}, opened_documents:[], active_document:null, page_id:null, pending_original:null },
      draft_digests:{}, pending_document_id:null, recovery_candidates:null, recovery_requires_confirmation:false,
    };
    const session = new CoreWorkingStateSession({ read:async()=>state, write:vi.fn(), clearSaved:vi.fn(), recover:vi.fn() });
    await session.load();
    const user = userEvent.setup();
    const slides = [1,2].map(order=>({order,viewport_width:960,viewport_height:720,elements:[]}));
    render(<CoreWorkingStateProvider session={session}>
      <VisualPptxCourse saved={{document:initial().document, slides, losses:[], images:new Map(), media:new Map(), downloadOriginal:vi.fn()}}/>
    </CoreWorkingStateProvider>);
    expect(await screen.findByRole("alert")).toHaveTextContent("课程位置未确认");
    expect(read).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button",{name:"保存课程位置"})).toBeDisabled();
    expect(screen.getByRole("button",{name:"查看诊断：课程位置核对失败"})).toBeEnabled();
    await user.click(screen.getByRole("button",{name:"重新读取课程位置"}));
    expect(await screen.findByText("已读取保存的课程位置。")).toBeVisible();
    expect(screen.getByText("第 2 / 2 页")).toBeVisible();
    expect(screen.getByRole("button",{name:"保存课程位置"})).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(read).toHaveBeenCalledTimes(2);
    expect(save).not.toHaveBeenCalled();
  } finally { read.mockRestore(); confirmed.mockRestore(); save.mockRestore(); vi.unstubAllGlobals(); }
});

import { webcrypto } from "node:crypto";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import EditablePptxCourseEditor from "../components/EditablePptxCourseEditor";
import { slideText } from "../presentation/importedCourse";
import type { StoredEditablePptxCourse } from "../presentation/editablePptxCourse";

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

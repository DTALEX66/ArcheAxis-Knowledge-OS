import { applyEditorTransaction, createEditorTransactionFromIntents, type EditIntent } from "@openmaic/editor/core";
import type { Slide, SlideContent } from "@openmaic/dsl";
import type { ImportedTextSlide } from "../presentation/importedCourse";

export type SlideEdit =
  | { type: "add"; id: string; text: string; x: number; y: number; width: number; height: number }
  | { type: "edit"; id: string; text: string }
  | { type: "move"; id: string; x: number; y: number };

function literalContent(text: string): string {
  if (text.length > 16_000 || text.includes("\0")) throw new Error("文本内容无效或过长。");
  const encoded = text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  if (encoded.length > 16_000) throw new Error("文本内容超过幻灯片限额。");
  return encoded;
}

function fitsSlide(slide: ImportedTextSlide, x: number, y: number, width: number, height: number): boolean {
  const viewportWidth = slide.viewportSize;
  const viewportHeight = viewportWidth * slide.viewportRatio;
  const tolerance = 0.00001;
  return Number.isFinite(viewportWidth) && Number.isFinite(viewportHeight)
    && x >= 0 && y >= 0 && width >= 0.01 && width <= viewportWidth && height >= 0.01 && height <= viewportHeight
    && x + width <= viewportWidth + tolerance && y + height <= viewportHeight + tolerance;
}

/** Apply a single, bounded local edit using the frozen OpenMAIC editor core. */
export function applySlideEdit(slide: ImportedTextSlide, edit: SlideEdit): ImportedTextSlide {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(edit.id)) throw new Error("文本框编号无效。");
  const matches = slide.elements.filter(element => element.id === edit.id);

  let intent: EditIntent;
  if (edit.type === "add") {
    if (matches.length || slide.elements.length >= 200) throw new Error("文本框编号已存在或数量超过限额。");
    if (!fitsSlide(slide, edit.x, edit.y, edit.width, edit.height)) throw new Error("文本框超出幻灯片范围。");
    intent = {
      type: "element.add",
      element: { type: "text", id: edit.id, left: edit.x, top: edit.y, width: edit.width, height: edit.height,
        rotate: 0, content: literalContent(edit.text), defaultFontName: "system-ui", defaultColor: "#1f2937" },
    };
  } else {
    if (matches.length !== 1 || matches[0].type !== "text") throw new Error("未找到唯一的文本框。");
    const { width, height } = matches[0];
    if (edit.type === "move" && !fitsSlide(slide, edit.x, edit.y, width, height)) {
      throw new Error("文本框超出幻灯片范围。");
    }
    intent = edit.type === "edit"
      ? { type: "text.updateContent", id: edit.id, target: "text", content: literalContent(edit.text) }
      : { type: "element.update", id: edit.id, props: { left: edit.x, top: edit.y } };
  }

  // The text player also accepts projections with a partial theme. The donor
  // operations above only require the canvas identity and text elements.
  const content: SlideContent = { type: "slide", schemaVersion: 1, canvas: slide as unknown as Slide };
  const transaction = createEditorTransactionFromIntents({ content, intents: [intent], origin: "canvas" });
  if (!transaction) return slide;
  return applyEditorTransaction(content, transaction).canvas as unknown as ImportedTextSlide;
}

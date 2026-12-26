import { describe, expect, it } from "vitest";
import { slideText, type ImportedTextSlide } from "../presentation/importedCourse";
import { applySlideEdit, type SlideEdit } from "./openmaicSlideEditor";

const base: ImportedTextSlide = {
  id: "slide-1", viewportSize: 1000, viewportRatio: 0.5625, theme: { backgroundColor: "#fff" },
  elements: [{ id: "original", type: "text", content: "Original text", left: 42, top: 36, width: 916, height: 490,
    rotate: 0, defaultFontName: "system-ui", defaultColor: "#1f2937" }],
};
const add: SlideEdit = { type: "add", id: "annotation", text: "first", x: 14, y: 120, width: 180, height: 50 };

describe("OpenMAIC text slide editor adapter", () => {
  it("adds, edits and moves one text box without mutating the original projection", () => {
    const before = structuredClone(base);
    const added = applySlideEdit(base, add);
    const literal = `<img src="x" onerror="alert(1)">&amp;\n2 < 3`;
    const edited = applySlideEdit(added, { type: "edit", id: "annotation", text: literal });
    const moved = applySlideEdit(edited, { type: "move", id: "annotation", x: 317, y: 216 });
    expect(base).toEqual(before);
    expect(added.elements[1]).toMatchObject({ content: "first", left: 14, top: 120 });
    expect(edited.elements[1]).toMatchObject({ left: 14, top: 120 });
    expect(moved.elements[0]).toEqual(base.elements[0]);
    expect(moved.elements[1]).toMatchObject({ left: 317, top: 216, width: 180, height: 50 });
    expect(moved.elements[1].content).not.toContain("<img");
    expect(slideText(moved.elements[1].content)).toBe(literal);
    expect(moved.theme).toEqual(base.theme);
  });

  it("keeps literal stored whitespace and refuses invalid edits", () => {
    const literal = `  <literal>\n\n\n&raw  `;
    const edited = applySlideEdit(base, { type: "edit", id: "original", text: literal });
    expect(edited.elements[0].content).toBe(`  &lt;literal&gt;\n\n\n&amp;raw  `);
    expect(() => applySlideEdit(base, { ...add, id: "original" })).toThrow();
    expect(() => applySlideEdit(base, { type: "edit", id: "missing", text: "ignored" })).toThrow();
    expect(() => applySlideEdit(base, { type: "move", id: "original", x: Infinity, y: 0 })).toThrow();
    expect(() => applySlideEdit(base, { ...add, text: "&".repeat(16_000) })).toThrow();
  });

  it("requires a new or moved box to fit entirely in the stored viewport", () => {
    expect(() => applySlideEdit(base, { ...add, x: -1 })).toThrow();
    expect(() => applySlideEdit(base, { ...add, x: 821 })).toThrow();
    expect(() => applySlideEdit(base, { ...add, y: 513 })).toThrow();
    const aligned = applySlideEdit(base, { type: "move", id: "original", x: 84, y: 72.5 });
    expect(aligned.elements[0]).toMatchObject({ left: 84, top: 72.5 });
    expect(() => applySlideEdit(base, { type: "move", id: "original", x: 85, y: 72.5 })).toThrow();
    expect(() => applySlideEdit(base, { type: "move", id: "original", x: 84, y: 73 })).toThrow();
  });
});

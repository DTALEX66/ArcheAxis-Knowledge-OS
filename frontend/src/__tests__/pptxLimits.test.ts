import { describe, expect, it } from "vitest";
import { pptxOriginalAdvice, pptxCourseGuide } from "../presentation/pptxLimits";

describe("PowerPoint limits by path", () => {
  it("only warns for an actual PPTX above the Office input limit", () => {
    const limit = 16 * 1024 ** 2;
    expect(pptxOriginalAdvice("讲稿.pptx", limit)).toBeNull();
    expect(pptxOriginalAdvice("讲稿.pptx.pdf", limit + 1)).toBeNull();
    const advice = pptxOriginalAdvice("讲稿.PPTX", limit + 1);
    expect(advice).toContain("16 MiB");
    expect(advice).toContain("按页另存副本");
    expect(advice).toContain(pptxCourseGuide);
    expect(advice).not.toMatch(/已保存|已入库/);
  });
});

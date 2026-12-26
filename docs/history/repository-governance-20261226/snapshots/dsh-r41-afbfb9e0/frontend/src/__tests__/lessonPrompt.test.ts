import { describe, expect, it } from "vitest";
import { lessonPromptLimit, proposeLessonPrompt } from "../presentation/lessonPrompt";

describe("本地课件提示词草稿", () => {
  it("空白或单独的模型指令不产生课题", () => {
    for (const value of ["", " \t\r\n", "/no_think", " /think\n"]) {
      expect(proposeLessonPrompt(value, "lesson")).toBe(value);
    }
  });

  it("只摘出明确要求，保留完整原文", () => {
    const input = "辨别预印本与已发表论文。\n难度：入门\n形式：三页幻灯片\n练习：一道判断题\n验收：能独立说明差异";
    expect(proposeLessonPrompt(input, "lesson")).toBe([
      "【课程大纲要求】", "难度　入门", "形式　三页幻灯片", "练习　一道判断题", "验收　能独立说明差异",
      "", "【原始目标】", input,
    ].join("\n"));
  });

  it("没有明确的难度、形式、练习或达标标准时不猜", () => {
    const input = "给小学生介绍星光。难度待定，验收标准未指定。";
    const draft = proposeLessonPrompt(input, "interactive");
    expect(draft).toBe([
      "【交互大纲要求】", "难度　待确认", "形式　待确认", "练习　待确认", "验收　待确认",
      "", "【原始目标】", input,
    ].join("\n"));
  });

  it("只有其他要求时，不能把难度或验收标准冒充目标", () => {
    const input = "难度：入门，形式：讲解。练习：判断题。验收：答对一题。";
    const draft = proposeLessonPrompt(input, "lesson");
    expect(draft).toContain("学习目标　待确认");
    expect(draft.endsWith(input)).toBe(true);
  });

  it("保留否定、排除和不确定条件", () => {
    const draft = proposeLessonPrompt("不用幻灯片，不出题。难度：入门，难度：高级。", "lesson");
    expect(draft).toContain("难度　见原文");
    expect(draft).toContain("形式　不用幻灯片");
    expect(draft).toContain("练习　不出题");
    expect(draft).toContain("验收　待确认");
  });

  it("中英文、缩进、代码块、空行与尾部指令保持原样", () => {
    const input = "  Level: Beginner\r\n  Format: Slides\r\n\r\n" +
      "```json\r\n{\"practice\":\"quiz\"}\r\n```\r\n\t讲清 arXiv 是什么。\r\n/no_think  ";
    const draft = proposeLessonPrompt(input, "interactive");
    expect(draft.endsWith(input)).toBe(true);
    expect(draft).toContain("难度　Beginner\n形式　Slides\n练习　待确认");
    expect(draft.match(/\/no_think/g)).toHaveLength(1);
  });

  it("只把原文作为数据处理，不把过长的限定条件截成新指令", () => {
    const value = "先描述两种检索方法的区别，再各自举例说明，最后注明推断的局限。";
    const original = "验收：" + value;
    const draft = proposeLessonPrompt(original, "lesson");
    expect(draft.endsWith(original)).toBe(true);
    expect(draft).toContain("验收　见原文");
    expect(proposeLessonPrompt("验收：列出问题，说明原因。", "lesson")).toContain("验收　列出问题，说明原因");
    expect(draft).not.toMatch(/source_id|document_id|sha256|https?:\/\//iu);
    expect(proposeLessonPrompt("验收：" + "须逐条核对".repeat(8), "lesson")).toContain("验收　见原文");
  });

  it("不重复套模板，改选大纲类型不重写编辑过的草稿", () => {
    const first = proposeLessonPrompt("给初学者讲解光谱。", "lesson").replace("练习　待确认", "练习　不需要");
    expect(proposeLessonPrompt(first, "lesson")).toBe(first);
    const second = proposeLessonPrompt(first, "interactive");
    expect(second).toBe(first.replace("【课程大纲要求】", "【交互大纲要求】"));
    const windows = second.replace(/\n/g, "\r\n");
    expect(proposeLessonPrompt(windows, "interactive")).toBe(windows);
  });
});

describe("与 Core 一致的生成目标限制", () => {
  it("普通大纲按 Unicode 码点计数，不按 UTF-16 单元计数", () => {
    const full = "📖".repeat(8000);
    expect(lessonPromptLimit(full, "lesson")).toBeNull();
    expect(lessonPromptLimit(full + "中", "lesson")).toContain("8001 个字符");
    expect(lessonPromptLimit("e\u0301".repeat(4000) + " ", "lesson")).toContain("8001 个字符");
  });

  it("交互大纲按 UTF-8 字节计数", () => {
    const full = "中".repeat(2666) + "ab";
    expect(lessonPromptLimit(full, "interactive")).toBeNull();
    expect(lessonPromptLimit(full + "!", "interactive")).toContain("8001 字节");
    expect(lessonPromptLimit("📖".repeat(2000), "interactive")).toBeNull();
    expect(lessonPromptLimit("📖".repeat(2001), "interactive")).toContain("8004 字节");
  });

  it("超限不截断，预览与提交都可独立验证", () => {
    for (const mode of ["lesson", "interactive"] as const) {
      const input = "x".repeat(8000);
      const draft = proposeLessonPrompt(input, mode);
      expect(lessonPromptLimit(input, mode)).toBeNull();
      expect(draft.endsWith(input)).toBe(true);
      expect(lessonPromptLimit(draft, mode)).toContain("8000");
      expect(lessonPromptLimit(" \r\n", mode)).toContain("填写生成目标");
      expect(lessonPromptLimit("\uD800", mode)).toContain("不完整");
    }
  });
});

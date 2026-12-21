import { describe, expect, it } from "vitest";
import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { capabilityDetailText } from "../presentation/capabilityCenter";

describe("historical system labels", () => {
  it.each([
    ["OpenMAIC candidate", "候选课件"],
    ["OpenMAIC outline candidate", "候选大纲"],
    ["OpenMAIC local-model outline candidate", "本地生成的候选大纲"],
    ["OpenMAIC interactive outline candidate", "互动课件候选大纲"],
    ["DeepTutor question candidate", "候选题目"],
    ["DeepTutor teaching feedback", "教学反馈"],
  ])("shows the purpose of %s without changing its subject", (source, display) => {
    const title = source + " · 观测 · 第三次读数";
    expect(documentDisplayTitle(title)).toBe(display + " · 观测 · 第三次读数");
    expect(documentDisplayTitle(title, true)).toBe("观测 · 第三次读数");
  });

  it("preserves authored text and maps the old built-in labels", () => {
    expect(documentDisplayTitle("DeepTutor 本地题库练习")).toBe("本地题库练习");
    expect(documentDisplayTitle("比较 OpenMAIC 和 DeepTutor")).toBe("比较 OpenMAIC 和 DeepTutor");
    expect(documentDisplayTitle("OpenMAIC candidate · ")).toBe("候选课件");
    expect(capabilityDetailText("复杂编排WORK-LAB主责")).toBe("复杂编排交由外部工具处理");
  });
});

import type { OutlineMode } from "./openMaicGeneration";

const limit = 8000;
const criteria = [
  {
    name: "难度",
    label: /^(?:难度(?:等级)?|difficulty|level)\s*[:：=]\s*/iu,
    cue: /零基础|初学者?|入门(?:级)?|初级(?!中学)|中级|进阶(?:级)?|高级(?!设置|选项|中学)|专家级|\b(?:beginner(?:s)?|intermediate|advanced|entry[- ]level)\b/iu,
  },
  {
    name: "形式",
    label: /^(?:形式|(?:课件|教学|呈现)形式|format)\s*[:：=]\s*/iu,
    cue: /幻灯片|讲解|图解|演示|互动课件|交互课件|视频课|\b(?:slides?|pptx?|walkthrough|lecture|video)\b/iu,
  },
  {
    name: "练习",
    label: /^(?:练习(?:方式)?|习题|practice|exercises?)\s*[:：=]\s*/iu,
    cue: /单选题?|多选题?|选择题|判断题|填空题|简答题|测验|练习(?!曲)|不出题|道小?题|\b(?:quiz(?:zes)?|exercises?|practice)\b/iu,
  },
  {
    name: "验收",
    label: /^(?:验收(?:标准|条件|方式)?|达标要求|通过标准|acceptance(?: criteria)?|success criteria)\s*[:：=]\s*/iu,
    cue: /正确率|答对|能独立|通过标准|达标条件|验收标准|\b(?:pass mark|accuracy|must be able to)\b/iu,
  },
] as const;

function identify(parts: string[], field: typeof criteria[number]): string {
  const found = new Set<string>();
  for (const part of parts) {
    const explicit = field.label.test(part);
    if (!explicit && criteria.some(other => other.label.test(part))) continue;
    const value = explicit ? part.replace(field.label, "") : part;
    if (!value || /待确认|待定|未指定|未说明|另定|\b(?:TBD|unspecified)\b/iu.test(value)) continue;
    const match = value.match(field.cue);
    if (!explicit && !match) continue;
    // Keep conditions and negations with their words. Never turn “不要单选题” into “单选题”.
    const detail = field.name === "验收" || field.name === "练习" || explicit
      || /不|没|无|非|别|勿|避免|禁止|排除|仅|只|或|[0-9]|\b(?:no|not|without|avoid|only|or)\b/iu.test(value);
    const summary = detail ? value : match?.[0] ?? value;
    if (Array.from(summary).length > 24) return "见原文";
    found.add(summary);
  }
  if (found.size > 1) return "见原文";
  return [...found][0] ?? "待确认";
}

/** A local editable draft. The complete user input stays verbatim at the end. */
export function proposeLessonPrompt(original: string, mode: OutlineMode): string {
  const title = mode === "interactive" ? "【交互大纲要求】" : "【课程大纲要求】";
  const prior = original.match(/^【(?:课程|交互)大纲要求】(?=\r?\n)/u);
  if (prior && /\r?\n【原始目标】\r?\n/u.test(original)) return title + original.slice(prior[0].length);
  const plain = original.replace(/```[\s\S]*?(?:```|$)|\/(?:no_think|think)\b/giu, " ");
  if (!plain.trim()) return original;
  const named = (part: string) => criteria.some(field => field.label.test(part));
  const parts = plain.split(/[。；;！？!?\r\n]/u).flatMap(line => {
    const fragments = line.split(/[，,]/u).map(part => part.trim());
    // Keep a named requirement's comma-separated qualifications together.
    return named(line.trim()) && !fragments.every(named) ? [line.trim()] : fragments;
  });
  const lines = criteria.map(field => field.name + "　" + identify(parts, field));
  if (parts.every(part => !part || named(part))) lines.unshift("学习目标　待确认");
  return [title, ...lines, "", "【原始目标】", original].join("\n");
}

/** Mirror the two Core request validators. The caller checks both the draft and the final text. */
export function lessonPromptLimit(text: string, mode: OutlineMode): string | null {
  if (!text.trim()) return "请先填写生成目标。";
  if (/[\uD800-\uDFFF]/u.test(text)) return "目标含有不完整的字符，请检查后再试。";
  if (mode === "interactive") {
    const bytes = new TextEncoder().encode(text).byteLength;
    return bytes > limit ? `交互大纲最多 ${limit} 字节（UTF-8），当前 ${bytes} 字节。` : null;
  }
  const count = Array.from(text).length;
  return count > limit ? `课程大纲最多 ${limit} 个字符，当前 ${count} 个字符。` : null;
}

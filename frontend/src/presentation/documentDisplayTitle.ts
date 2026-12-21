// Core and stored receipts retain their original titles. Translate only known
// generated labels at the point of display, never a user's free-form text.
const generatedTitles = [
  ["OpenMAIC candidate · ", "候选课件"],
  ["OpenMAIC outline candidate · ", "候选大纲"],
  ["OpenMAIC local-model outline candidate · ", "本地生成的候选大纲"],
  ["OpenMAIC interactive outline candidate · ", "互动课件候选大纲"],
  ["DeepTutor question candidate · ", "候选题目"],
  ["DeepTutor teaching feedback · ", "教学反馈"],
] as const;

export function documentDisplayTitle(title: string, nameOnly = false): string {
  if (title === "DeepTutor 本地题库练习") return "本地题库练习";
  const match = generatedTitles.find(([prefix]) => title.startsWith(prefix));
  if (!match) return title;
  const name = title.slice(match[0].length).trim();
  if (!name) return match[1];
  return nameOnly ? name : `${match[1]} · ${name}`;
}

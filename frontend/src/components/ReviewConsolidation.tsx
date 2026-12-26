import type { reviewAnswers } from "../presentation/learningReviewReadback";
import { normalizeSelectedText } from "../presentation/deepTutorSelection";

type History = ReturnType<typeof reviewAnswers>;
type Version = {assessment_id?: unknown; knowledge_version?: unknown; question_version?: unknown};

// Consolidate a read-only projection, never merge or delete Core events.
// The three bound ids are the identity, not the answer string or title.
export function sameReviewVersion(rows: History, current: Version | null | undefined) {
  if (!current) return [];
  return rows.filter(row => row.assessmentId === current.assessment_id &&
    row.knowledgeVersion === current.knowledge_version &&
    row.questionVersion === (current.question_version ?? null));
}

export function ReviewConsolidation({rows}: {rows: History}) {
  if (rows.length < 2) return null;
  const [latest, previous] = rows;
  const unchanged = latest.answer === previous.answer;
  const whitespaceOnly = !unchanged && latest.answer.length <= 12000 && previous.answer.length <= 12000 &&
    normalizeSelectedText(latest.answer) === normalizeSelectedText(previous.answer);
  const wrong = rows.filter(row => !row.correct).length;
  return <section aria-label="同版复习对照">
    <h4>同一题目版本 · 已读回 {rows.length} 次作答</h4>
    <p>自评答错 {wrong} 次 · 最近两次自评为{previous.correct ? "答对" : "答错"}、{latest.correct ? "答对" : "答错"}。</p>
    <p>{unchanged ? "两次作答原文相同。" : whitespaceOnly ? "两次作答仅空白格式不同。" : "两次作答内容有变化。"}自评不代表已经掌握。</p>
    <details><summary>对照最近两次作答</summary>
      <p>上一次</p><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{previous.answer}</p>
      <p>最近一次</p><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{latest.answer}</p>
    </details>
  </section>;
}

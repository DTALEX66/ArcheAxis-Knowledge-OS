import { coreCommand } from "../api/core";
import type { DocumentDto } from "../api/generated/core-contract";
import { object, pinnedDocument, sameValue } from "./exchangeProof";
import { localChoiceScore, type CourseImportDraft, type ImportedQuestion } from "./importedCourse";
import { courseActivity, courseAnswerValues, readInitialCourseHistory, readCourseHistory, type CourseHistoryRow } from "./importedCourseAttempts";
import { courseEndActions, type CourseEndAction } from "../../../services/learning-providers/openmaic/vendor/classroom-1.7.1/lib/classroom/course-end-actions";

type ReviewStatus = "unattempted" | "matches" | "differs" | "needs-review" | "unknown";
export type QuestionReview = { id: string; order: number; question: ImportedQuestion; status: ReviewStatus };
export type CourseReview = { rows: QuestionReview[]; actions: { kind: CourseEndAction; order: number }[]; counts: Record<ReviewStatus, number> };
const MAX_HISTORY_PAGES = 8;
const MAX_QUESTIONS = 200; // same existing import budget, never scan an unlimited ledger
const MAX_CONCURRENT = 4;
function assertCurrent(current: () => boolean) { if (!current()) throw new Error("课程或工作区已变化。"); }

// UTC completion time is emitted by Core (strftime %Y-%m-%dT%H:%M:%fZ).
// Reject invalid/noncanonical evidence and unequal answers at tied completion times.
function completionTime(row: CourseHistoryRow): number | null {
  const value = row.completedAt;
  if (!value || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value ? timestamp : null;
}
function classify(question: ImportedQuestion, rows: CourseHistoryRow[]): ReviewStatus {
  const submitted = rows.filter(row => row.state === "submitted");
  // Pending drafts and cancelled attempts are not reviewed answers or wrong answers.
  if (!submitted.length) return "unattempted";
  const times = submitted.map(completionTime);
  if (times.some(time => time === null)) return "unknown";
  const latestTime = Math.max(...times as number[]);
  const latest = submitted.filter((_, index) => times[index] === latestTime);
  if (latest.some(row => row.answer === null || row.selfReport !== false || row.rating !== null)) return "unknown";
  const values = latest.map(row => courseAnswerValues(row.answer!, question));
  if (values.some(value => value === null) || !values.every(value => sameValue(value, values[0]))) return "unknown";
  const score = localChoiceScore(question, values[0]!);
  return score ? (score.correct ? "matches" : "differs") : "needs-review";
}

async function readQuestion(document: DocumentDto, order: number, question: ImportedQuestion, current: () => boolean): Promise<ReviewStatus> {
  try {
    assertCurrent(current);
    const activity = await courseActivity(document, order, question);
    assertCurrent(current);
    let page = await readInitialCourseHistory(activity);
    assertCurrent(current);
    if (page === null) return "unattempted"; // only the typed exact Core missing-object receipt
    if (page.materialStatus === "unavailable") return "unknown";
    const status = page.materialStatus;
    const rows = [...page.rows];
    let count = 1;
    while (page.nextCursor) {
      if (count++ >= MAX_HISTORY_PAGES) return "unknown";
      page = await readCourseHistory(activity, page.nextCursor);
      assertCurrent(current);
      if (page.materialStatus !== status) return "unknown";
      rows.push(...page.rows);
    }
    return classify(question, rows);
  } catch {
    assertCurrent(current);
    return "unknown"; // unavailable or malformed is not zero/wrong/unattempted
  }
}

/** Read-only summary on the saved course version. It never creates an activity,
 * submits a draft, sets course complete, grants a model or updates review/mastery. */
export async function readCourseReview(document: DocumentDto, course: CourseImportDraft, current: () => boolean): Promise<CourseReview> {
  assertCurrent(current);
  // CoursePlayer's stored imported candidate has already been checked against CAS on open.
  // Re-read the exact document and compare all fields, not the current/latest version.
  const verifyDocument = async () => {
    assertCurrent(current);
    const fixed = pinnedDocument(await coreCommand<DocumentDto>("document_version", {
      document_id: document.document_id, version: document.version,
    }), document.document_id);
    assertCurrent(current);
    if (fixed.document_id !== document.document_id || fixed.version !== document.version
      || fixed.content_sha256 !== document.content_sha256 || fixed.source_id !== document.source_id
      || fixed.source_revision !== document.source_revision || fixed.title !== document.title
      || fixed.text_projection !== document.text_projection || !sameValue(fixed.editor_json, document.editor_json)
      || !sameValue(fixed.blocks, document.blocks))
      throw new Error("固定课程版本无法核对。");
    const saved = object(object(object(fixed.editor_json).attrs).archeaxis_imported_course);
    if (!["archeaxis.imported-course/v1", "archeaxis.imported-course/v2"].includes(saved.schema as string)
      || saved.status !== "candidate" || saved.grounding !== "external_unverified" || saved.human_review_required !== true
      || saved.title !== course.title || !sameValue(saved.scenes, course.scenes) || !sameValue(saved.report, course.report))
      throw new Error("课程复盘不是此固定课程的内容。");
  };
  await verifyDocument();
  const scenes = [...course.scenes].sort((a, b) => a.order - b.order);
  const targets = scenes.filter(scene => scene.kind === "quiz" || !scene.kind)
    .flatMap(scene => scene.questions.map(question => ({ id: JSON.stringify([scene.order, question.id]), order: scene.order, question })));
  if (!scenes.length || targets.length > MAX_QUESTIONS || new Set(targets.map(target => target.id)).size !== targets.length)
    throw new Error("课程复盘范围无法核对。");
  const rows: QuestionReview[] = [];
  // Bounded batches keep local query latency low and stop scheduling new reads when the workspace switches.
  for (let offset = 0; offset < targets.length; offset += MAX_CONCURRENT) {
    assertCurrent(current);
    const batch = targets.slice(offset, offset + MAX_CONCURRENT);
    rows.push(...await Promise.all(batch.map(async target => ({ ...target,
      status: await readQuestion(document, target.order, target.question, current),
    }))));
  }
  await verifyDocument();
  const counts: CourseReview["counts"] = { unattempted: 0, matches: 0, differs: 0, "needs-review": 0, unknown: 0 };
  for (const row of rows) counts[row.status]++;
  const unattemptedQuizIds = rows.filter(row => row.status === "unattempted").map(row => row.id);
  const firstWrongQuizId = rows.find(row => row.status === "differs")?.id ?? null;
  const actions = courseEndActions({ unattemptedQuizIds, firstWrongQuizId }).map(kind => ({ kind,
    order: kind === "restart" ? scenes[0].order : rows.find(row => row.id === (kind === "doQuiz" ? unattemptedQuizIds[0] : firstWrongQuizId))!.order,
  }));
  return { rows, counts, actions };
}

import { coreCommand } from "../api/core";
import { object, sameValue } from "./exchangeProof";
import type { ImportedQuestion } from "./importedCourse";
import type { CourseAttempt } from "./importedCourseAttempts";

export type AnswerDraftBasis = { workspace_id: string; restore_epoch: string };
type Binding = { workspace_id: string; origin_restore_epoch: string; activity_id: string; attempt_id: string;
  material: CourseAttempt["activity"]["material"];
  question_id: string; question_version: string };
export type AnswerDraftWrite = { binding: Binding; expected_revision: number; request_id: string; values: string[] };
type AnswerDraft = { revision: number; requestId: string | null; values: string[] | null };

function bind(attempt: CourseAttempt, basis: AnswerDraftBasis): Binding {
  if (attempt.originRestoreEpoch !== basis.restore_epoch) throw new Error("答题草稿所属恢复代次已变化；原输入保留。");
  return { workspace_id: basis.workspace_id, origin_restore_epoch: basis.restore_epoch, ...route(attempt),
    material: attempt.activity.material, ...attempt.activity.question };
}

function validValues(question: ImportedQuestion, values: unknown): values is string[] {
  if (!Array.isArray(values) || values.length > 32 || new Set(values).size !== values.length
    || values.some(value => typeof value !== "string" || value.includes("\u0000"))
    || new TextEncoder().encode(JSON.stringify(values)).length > 20_000) return false;
  if (question.type === "short_answer") return values.length <= 1;
  return (question.type !== "single" || values.length <= 1)
    && values.every(value => question.options?.some(option => option.value === value));
}

function readReceipt(raw: unknown, attempt: CourseAttempt, question: ImportedQuestion, expected: Binding): AnswerDraft {
  const receipt = object(raw), { binding, revision, request_id, values } = receipt;
  const validDraft = revision === 0 ? request_id === null && values === null
    : typeof request_id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(request_id) && validValues(question, values);
  if (receipt.schema !== "archeaxis.openmaic-answer-draft/v1" || receipt.activity_id !== attempt.activity.activity_id
    || receipt.attempt_id !== attempt.attemptId || !sameValue(binding, expected)
    || typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 || !validDraft)
    throw new Error("答题草稿回执或版本身份不一致；原输入保留。");
  return { revision, requestId: request_id as string | null, values: values as string[] | null };
}

function route(attempt: CourseAttempt) {
  return { activity_id: attempt.activity.activity_id, attempt_id: attempt.attemptId };
}

export function createAnswerDraftWrite(attempt: CourseAttempt, question: ImportedQuestion, basis: AnswerDraftBasis,
  revision: number, values: string[]): AnswerDraftWrite {
  if (!validValues(question, values)) throw new Error("答题草稿超限或选项无效；原输入保留。");
  return { binding: bind(attempt, basis), expected_revision: revision, request_id: `draft_${crypto.randomUUID()}`,
    values: [...values] };
}

export async function readAnswerDraft(attempt: CourseAttempt, question: ImportedQuestion, basis: AnswerDraftBasis): Promise<AnswerDraft> {
  const expected = bind(attempt, basis);
  return readReceipt(await coreCommand("learning_provider_answer_draft_read", route(attempt)), attempt, question, expected);
}

export async function writeAnswerDraft(attempt: CourseAttempt, question: ImportedQuestion, basis: AnswerDraftBasis,
  request: AnswerDraftWrite): Promise<AnswerDraft> {
  const expected = bind(attempt, basis);
  if (!sameValue(expected, request.binding)) throw new Error("答题草稿所属工作区或恢复代次已变化；原输入保留。");
  const receipt = readReceipt(await coreCommand("learning_provider_answer_draft_write", { ...route(attempt), body: request }),
    attempt, question, expected);
  if (receipt.revision !== request.expected_revision + 1 || receipt.requestId !== request.request_id
    || !sameValue(receipt.values, request.values)) throw new Error("答题草稿保存回执或正文不一致；原输入保留。");
  return receipt;
}

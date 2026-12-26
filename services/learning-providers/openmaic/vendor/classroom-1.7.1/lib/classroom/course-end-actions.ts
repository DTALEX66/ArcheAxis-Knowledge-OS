// MIT, adapted from THU-MAIC/OpenMAIC v1.7.1 (5452b1bd5e4ad4c6488da237aaccaca23882ab82),
// lib/classroom/course-end.ts (Git blob d734e4103a1386676fc347de662e6af324451aab).
// Only the summary-action policy is reused. AAOS supplies independently read-back Core evidence.
// See existing LICENSE and ORIGINALS.json.
export type CourseEndAction = 'reviewWrong' | 'doQuiz' | 'restart';

/** What the card offers, the first the main one, at most two. */
export function courseEndActions(summary: { readonly unattemptedQuizIds: readonly string[]; readonly firstWrongQuizId: string | null }): CourseEndAction[] {
  const actions: CourseEndAction[] = [];
  if (summary.unattemptedQuizIds.length > 0) actions.push('doQuiz');
  if (summary.firstWrongQuizId) actions.push('reviewWrong');
  if (actions.length < 2) actions.push('restart');
  return actions;
}

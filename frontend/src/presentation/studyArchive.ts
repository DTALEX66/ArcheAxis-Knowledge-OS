import { coreCommand } from "../api/core";
import type { DeepTutorMaterialSnapshotDto as Snapshot, DocumentDto, DocumentsListDto } from "../api/generated/core-contract";
import { DeepTutorJourneySession, JOURNEY_NAMESPACE, journeyIdentity, parseJourney, snapshot } from "./deepTutorJourney";
import { object, sameValue } from "./exchangeProof";

export type ArchiveScope = { workspace_id:string; restore_epoch:string };
export type StudyArchiveEntry = {
  journal: Snapshot;
  purpose: string;
  question?: string;
  answers: { text:string; correct:unknown }[];
  feedback: string[];
  pending: boolean;
};

// A backup can contain several generations of the same material's journal.
// Reuse the normal pinned output checks in a disposable reader. Never expose
// its session, grants, queued requests or draft to the live editor.
async function readEntry(doc:DocumentDto, material:Snapshot, scope:ArchiveScope, signal:AbortSignal):Promise<StudyArchiveEntry|null> {
  const row = object(object(object(doc.editor_json).attrs)[JOURNEY_NAMESPACE]);
  if (row.workspace_id!==scope.workspace_id || row.restore_epoch===scope.restore_epoch || !sameValue(row.material,material)) return null;
  const value = parseJourney(doc,material);
  const previous = {workspace_id:value.workspace_id,restore_epoch:value.restore_epoch};
  const id = await journeyIdentity(material,previous);
  if (!previous.restore_epoch || doc.document_id!==id.document_id) throw Error("记录身份不符");
  if (value.activity && !sameValue(value.activity.material,material)) throw Error("作答材料不符");

  const reader = new DeepTutorJourneySession(material, previous, async (op, payload) => {
    signal.throwIfAborted();
    if (op==="document_get" && payload?.document_id===id.document_id) return doc;
    if (op==="document_get" || op==="document_version") {
      const saved = await coreCommand<DocumentDto>(op,payload);
      if (value.feedback && sameValue(snapshot(saved),value.feedback)) {
        const feedback = object(object(object(saved.editor_json).attrs).archeaxis_deeptutor_teaching_feedback_candidate);
        if (feedback.session_id!==id.request) throw Error("反馈会话不符");
      }
      return saved;
    }
    if (op==="learning_provider_activity_get" || op==="learning_deeptutor_question_view") return coreCommand(op,payload);
    throw Error("历史记录只允许读取");
  });
  await reader.load();
  if (value.attempt_id && !reader.result) throw Error("作答记录未找到");
  const answers = [...reader.previousAttempts,reader.result].flatMap(attempt=>{
    if (attempt?.state!=="submitted") return [];
    const proof=object(attempt.grade_evidence);
    if (proof.origin_restore_epoch!==previous.restore_epoch || !sameValue(proof.question_document,value.question))
      throw Error("作答版本不符");
    const result=object(attempt.result);
    return [{text:String(result.answer??""),correct:result.provider_correct}];
  });
  const question = reader.question ? object(reader.question.question).question : undefined;
  const observations = reader.guidance?.teaching_observations;
  return {
    journal:snapshot(doc), purpose:value.purpose,
    question:typeof question==="string"?question:undefined,
    answers, pending:!!value.pending || !!value.unknown_requests.length,
    feedback:observations && typeof observations==="object"
      ? Object.values(observations).map(item=>object(item).text).filter((text):text is string=>typeof text==="string") : [],
  };
}

export async function studyArchivePage(material:Snapshot,scope:ArchiveScope,signal:AbortSignal,cursor?:string) {
  const page=await coreCommand<DocumentsListDto>("documents_list",cursor?{cursor}:{});
  const entries:StudyArchiveEntry[]=[];
  let incomplete=false;
  for(const summary of page.documents) {
    if (summary.title!=="学习记录 · 材料练习") continue;
    signal.throwIfAborted();
    try {
      const doc=await coreCommand<DocumentDto>("document_version",{document_id:summary.document_id,version:summary.version});
      if (summary.document_id!==doc.document_id || summary.version!==doc.version || summary.content_sha256!==doc.content_sha256) throw Error("学习记录版本不符");
      const entry=await readEntry(doc,material,scope,signal);
      if (entry) entries.push(entry);
    } catch { signal.throwIfAborted(); incomplete=true; }
  }
  signal.throwIfAborted();
  const state=await coreCommand<ArchiveScope & {recovery_requires_confirmation:boolean}>("ui_state_read");
  if (state.workspace_id!==scope.workspace_id || state.restore_epoch!==scope.restore_epoch || state.recovery_requires_confirmation!==false)
    throw Error("工作区已切换");
  return {entries,incomplete,next:page.next_cursor};
}

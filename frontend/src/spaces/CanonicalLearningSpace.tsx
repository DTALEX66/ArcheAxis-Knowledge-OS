import { MotionCue } from "../components/MotionCue";
import { BookOpen, CalendarClock, CircleHelp, Clock3, FileInput, GraduationCap, History, ListChecks, NotebookPen } from "lucide-react";
import {ReviewConsolidation,sameReviewVersion} from "../components/ReviewConsolidation";
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {hasRestrictedReview, reviewAnswers, validateSubmission, type ReviewSubmission} from "../presentation/learningReviewReadback";
import { useDraftRecoverySource } from "../workspace/draftRecovery";
import { AaosButton, useAaosConfirm } from "../design-system/AaosPrimitives";
import {useOptionalCoreWorkingState} from "../presentation/useCoreWorkingState";
import type {LearningDraft, PendingReview} from "../presentation/coreWorkingState";
import { courseLearningTarget } from "../presentation/courseLearningTarget";
import { coreCommand } from "../api/core";
import {LearningContentVisible} from "./LearningLibraryTabs";
import {learningAccess,useLearningQueue} from "./useLearningQueue";
import type {LearningItemsDto} from "../api/generated/core-contract";
import {learningTitle} from "../presentation/learningTitle";
import { ApiError } from "../api/client";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import type { ObjectTrailLevel } from "../components/NavTrail";
import { coreFailureReason, failureMessage } from "../presentation/labels";
import { reviewDeadline, workspaceReviews } from "../presentation/workspaceReview";
import { localDateTime } from "../presentation/display";
import "./stitch-learning.css";
import "./learning-workspace.css";
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid response");
  return value as Record<string, unknown>;
}
function nextReviewTime(value: unknown): string {
  if (value === null || value === undefined || typeof value === "string" && !value.trim()) return "未安排";
  return typeof value === "string" ? localDateTime(value) : "时间待核对";
}
/**
 * Reading surface for the history readback: what is known, in plain terms, and nothing invented.
 * The untouched payload never appears here — it goes to the diagnostic console via RawReceiptButton,
 * the same channel this file already uses for the machine-capability receipt. The state is either the
 * bare `learning_history` readback or a submitted receipt wrapping the readback it was taken with, so
 * the event count is looked for in both shapes rather than guessed at.
 */
function eventCount(value: Record<string, unknown>): number | null {
  if (Array.isArray(value.events)) return value.events.length;
  const nested = value.history;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) return eventCount(nested as Record<string, unknown>);
  return null;
}
function historySummary(history: unknown): string {
  if (history === null || history === undefined) return "尚未读回复习历史。";
  if (typeof history !== "object" || Array.isArray(history)) return "复习历史已读回，这条记录无法在此摘要；未改写的回执见诊断控制台。";
  const value = history as Record<string, unknown>;
  const events = eventCount(value);
  const parts: string[] = [events === null ? "本次回执未附带可数的复习事件记录。" : `已读回 ${events} 条复习事件记录。`];

  return parts.join("");
}
import {assertJourneyAssessment,type LearningJourneyTarget} from "../presentation/learningJourney";

export type LearningStart = { startLabel:string; heading?:string; hint?:string; checking?:boolean; saved?:boolean; verifiedPosition?:true; onStart:()=>void; onOpenFixed?:()=>void; openFixedLabel?:string;
  onExplore?:(page:"07"|"08")=>void; onStartNew?:()=>void; firstMaterial?:boolean };
type LearningOverview = LearningStart & {
  onPractice:(key:string,resume?:LearningDraft)=>void;
  onReview:(key:string)=>void;
  study?:ReactNode;
  resumeIdentity?:string;
};
const emptyLearningItems: LearningItemsDto["items"] = [];
// Keep native disclosure keyboard activation. Its closed content remains
// mounted for draft state and labels, but is explicitly hidden from interaction.
function PracticeDisclosure({title,autoOpen=false,children}:{title:string;autoOpen?:boolean;children:ReactNode}){
  const [open,setOpen]=useState(autoOpen);
  useLayoutEffect(()=>setOpen(autoOpen),[autoOpen]);
  return <details className="practice-tools" open={open}>
    <summary onClick={event=>{event.preventDefault();setOpen(value=>!value);}}>{title}</summary>
    <div hidden={!open} style={{display:open?"contents":"none"}}>{children}</div>
  </details>;
}
export function CanonicalLearningSpace({active=true,onTrail, initialItemKey, resourceReview, expectedJourney, onItemSelected, onReturnCourse, onAccessDenied, overview,tools,reviewHistory=false}:{resourceReview?:Extract<import("../presentation/personalAssetVisit").ResourceLanding,{kind:"review"}>;onAccessDenied?:()=>void;tools?:ReactNode;reviewHistory?:boolean;overview?:LearningOverview;active?:boolean;onReturnCourse?:(key:string,knowledgeId:string,knowledgeVersion:string)=>void;onItemSelected?:(key:string)=>void;expectedJourney?:LearningJourneyTarget;onTrail?:(levels:readonly ObjectTrailLevel[])=>void; initialItemKey?:string} = {}) {
  const working=useOptionalCoreWorkingState();
  const discardConfirm=useAaosConfirm();
  const journalReview=useRef<PendingReview|null>(null);
  const journalWorkspace=useRef<{workspace_id:string;restore_epoch:string}|null>(null);
  const localDrafts=useRef<Record<string,LearningDraft>>({});
  const draftAtReview=useRef<LearningDraft|undefined>(undefined);
  const [focusMode, setFocusMode] = useState(false);
  useEffect(()=>{if(!active&&focusMode){setFocusMode(false);window.dispatchEvent(new CustomEvent("archeaxis-learning-focus",{detail:false}));}},[active,focusMode]);
  const queueScope=JSON.stringify([working?.server?.workspace_id,working?.server?.restore_epoch,working?.server?.recovery_requires_confirmation]);
  const queueAllowed=!working||!!(working.server&&!working.server.recovery_requires_confirmation&&working.status!=="blocked"&&working.status!=="recovery");
  const [queueReceipt,setQueueReceipt]=useState<{scope:string;items?:LearningItemsDto["items"];error?:{cause:unknown}}>();
  const scopedQueue=queueAllowed&&queueReceipt?.scope===queueScope?queueReceipt:undefined;
  const items=scopedQueue?.items??emptyLearningItems;
  const queueError=scopedQueue?.error;
  const queueStatus=queueError?"error":scopedQueue?.items?"ready":"loading";
  const queueGeneration=useRef(0);
  const [today,setToday]=useState(Date.now);
  useEffect(()=>{
    if(!overview||!active)return;
    const timer=window.setInterval(()=>setToday(Date.now()),60_000);
    return ()=>window.clearInterval(timer);
  },[Boolean(overview),active]);
  const [itemKey, setItemKey] = useState("");
  const [state, setState] = useState<Record<string, unknown>|null>(null);
  const [history, setHistory] = useState<unknown>(null);
  const [pastAnswers,setPastAnswers]=useState<ReturnType<typeof reviewAnswers>>([]);
  const [readIssue,setReadIssue]=useState<{key:string;submission?:ReviewSubmission}|null>(null);
  const [restricted,setRestricted]=useState(false);
  const [answer, setAnswer] = useState("");
  const [rating, setRating] = useState("");
  const [checkedCorrect, setCheckedCorrect] = useState<boolean|null>(null);
  const [answerRevealed, setAnswerRevealed] = useState(false);
  const [answerEdited,setAnswerEdited]=useState(false);
  const radioName=useId();
  const startHint=useId();
  const [resultId,setResultId]=useState<number|null>(null);
  const [repeat,setRepeat]=useState(false);
  const answerInput=useRef<HTMLTextAreaElement>(null);
  const compareHeading=useRef<HTMLHeadingElement>(null);
  const nextAction=useRef<HTMLButtonElement>(null);
  const resultHeading=useRef<HTMLHeadingElement>(null);
  const focusCompare=useRef(false),focusAnswer=useRef(false);
  useLayoutEffect(()=>{
    if(focusCompare.current&&compareHeading.current){
      focusCompare.current=false;compareHeading.current.focus({preventScroll:true});
      compareHeading.current.scrollIntoView?.({block:"nearest"});
    }
    if(resultId!==null)resultHeading.current?.focus();
    if(focusAnswer.current&&answerInput.current){
      focusAnswer.current=false;answerInput.current.focus();
    }
  },[answerRevealed,resultId,repeat]);
  const ratingConsistent = rating !== "" && checkedCorrect !== null && ((Number(rating) === 1) === !checkedCorrect);
  const [message, setMessage] = useState("");
  const [failureReason, setFailureReason] = useState<string | null>(null);
  const [failureDetails, setFailureDetails] = useState<{origin:unknown}|null>(null);
  function captureFailure(origin: unknown) {
    setFailureDetails({origin});
  }
  const [busy, setBusy] = useState(false);
  const epoch = useRef(0);
  const eventId = useRef<string|null>(null);
  const frozenReview = useRef<Record<string,unknown>|null>(null);
  const [reviewPending,setReviewPending] = useState(false);
  const initialSelectionContext=useRef<{workspaceId?:string;restoreEpoch?:string;recovery?:boolean}|null>(null);
  const dirtyOwner = useRef(`learning-review:${crypto.randomUUID()}`).current;
  // A locally refused answer is neither an accepted draft nor a persisted review.
  // Preserve only the current input, in this component and original workspace.
  const [refusedAnswer,setRefusedAnswer]=useState<{text:string;key:string;scope:string;session:NonNullable<typeof working>["session"]} | null>(null);
  const refusedInput=useRef<HTMLTextAreaElement>(null);
  function currentRefusal(){
    if(!refusedAnswer||!working||refusedAnswer.session!==working.session||refusedAnswer.key!==itemKey)return null;
    const live=working.session.getSnapshot().server;
    if(!live||live.recovery_requires_confirmation)return null;
    return refusedAnswer.scope===JSON.stringify([live.workspace_id,live.restore_epoch,live.recovery_requires_confirmation])?refusedAnswer:null;
  }
  const refused=currentRefusal();
  useLayoutEffect(()=>{if(refusedAnswer&&!refused)setRefusedAnswer(null);},[refusedAnswer,refused]);
  useDraftRecoverySource(dirtyOwner,"未应用的学习输入",()=>{
    const value=currentRefusal();
    return value?[{label:"未应用的学习输入（仅本次会话）",text:value.text}]:[];
  });
  const learningDrafts=working?.state.learning_drafts??localDrafts.current;
  useEffect(()=>{window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:dirtyOwner,dirty:reviewPending||busy||Boolean(refused)||Object.keys(learningDrafts).length>0,
    practiceDraftOnly:!!working && !refused && !reviewPending && !busy && !frozenReview.current}}));},[reviewPending,busy,learningDrafts,answer,rating,dirtyOwner,working?.session,refused]);
  useEffect(()=>()=>{window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:dirtyOwner,dirty:false}}));},[dirtyOwner]);
  async function refresh(savedMessage="") {
    if(!queueAllowed)return;
    const start=epoch.current, request=++queueGeneration.current;
    setQueueReceipt(undefined);
    try {
      const list = await coreCommand<LearningItemsDto>("learning_items");
      if (!Array.isArray(list.items)) throw new Error("invalid items");
      if (list.items.some(row=>typeof row.item_key !== "string" || !row.item_key) ||
        new Set(list.items.map(row=>row.item_key)).size!==list.items.length) throw new Error("invalid item key");
      if(request!==queueGeneration.current)return;
      setQueueReceipt({scope:queueScope,items:list.items});
    } catch (error) {
      if(request!==queueGeneration.current)return;
      setQueueReceipt({scope:queueScope,error:{cause:error}});
      if (overview || start!==epoch.current) return;
      setMessage(savedMessage+"学习队列读取失败，请重试。");captureFailure(error);setFailureReason(coreFailureReason(error));
    }
  }
  useEffect(()=>{
    if(queueAllowed)void refresh();else setQueueReceipt(undefined);
    return()=>{queueGeneration.current++;};
  },[queueScope,queueAllowed]);
  useEffect(()=>()=>{epoch.current+=1;},[]);
  useEffect(()=>{
    const context={workspaceId:working?.server?.workspace_id,restoreEpoch:working?.server?.restore_epoch,recovery:working?.server?.recovery_requires_confirmation};
    const previous=initialSelectionContext.current;
    const sameContext=previous!==null&&previous.workspaceId===context.workspaceId&&previous.restoreEpoch===context.restoreEpoch&&previous.recovery===context.recovery;
    initialSelectionContext.current=context;
    // A shell callback echoes our successful selection through initialItemKey.
    // Skip only that already-loaded identity; a new workspace/restore must reread.
    if(initialItemKey&&(!working||working.server&&!working.server.recovery_requires_confirmation)
      &&!(sameContext&&!resourceReview&&itemKey===initialItemKey&&state?.item_key===initialItemKey))void open(initialItemKey);
  },[initialItemKey,resourceReview,working?.server?.workspace_id,working?.server?.restore_epoch,working?.server?.recovery_requires_confirmation]);
  const pendingReviews=Object.values(working?.state.pending_reviews??{});
  useEffect(()=>{const entries=Object.values(working?.state.pending_reviews??{});const entry=initialItemKey?entries.find(row=>row.item_key===initialItemKey):entries.length===1?entries[0]:undefined;if(entry&&!frozenReview.current)void open(entry.item_key,entry);},[working?.state.pending_reviews,initialItemKey]);
  useEffect(()=>{
    const entry=journalReview.current,basis=journalWorkspace.current,server=working?.server;
    if(!working||busy||!entry||!basis||!server||working.status==="blocked"||working.status==="recovery"||server.recovery_requires_confirmation
      ||server.workspace_id!==basis.workspace_id||server.restore_epoch!==basis.restore_epoch
      ||working.state.pending_reviews?.[entry.client_event_id]||server.state.pending_reviews?.[entry.client_event_id]
      ||frozenReview.current?.client_event_id!==entry.client_event_id)return;
    // Another retained view confirmed this exact request in this controller's
    // context. A preserved request may legitimately retain an older origin epoch.
    // Reopen shared raw drafts instead of copying this view's old answer.
    journalReview.current=null;journalWorkspace.current=null;frozenReview.current=null;eventId.current=null;draftAtReview.current=undefined;setReviewPending(false);
    void open(itemKey);
  },[working?.state.pending_reviews,working?.server,working?.status,busy,itemKey]);
  useEffect(() => {
    const levels: ObjectTrailLevel[] = [];
    if (itemKey && state) {
      const item = items.find((row) => row.item_key === itemKey);
      levels.push(
        { id: "section:review", label: "复习队列", region: "review" },
        { id: `item:${itemKey}`, label: learningTitle(item?.display_title, expectedJourney?.display_title, "学习项目（标题尚未核对）"), detail: `下次复习 ${nextReviewTime(item?.next_review)}`, region: "review" },
      );
    }
    onTrail?.(levels);
  }, [itemKey, state, items, onTrail, expectedJourney?.display_title]);
  function currentDrafts(){return working?.session.getSnapshot().state.learning_drafts??localDrafts.current;}
  async function discardDraft(draft:LearningDraft) {
    if(busy||Object.values(working?.session.getSnapshot().state.pending_reviews??{}).some(entry=>entry.item_key===draft.item_key)||frozenReview.current&&itemKey===draft.item_key)return;
    const confirmed=await discardConfirm.request({
      title:"丢弃未提交答案",
      description:"丢弃后不会生成复习记录。",
      confirmLabel:"丢弃答案",
      cancelLabel:"保留答案",
      tone:"danger",
    });
    if(!confirmed)return;
    const current=++epoch.current;setBusy(true);
    try{
      if(working)await working.session.discardLearningDraft(draft);
      else if(localDrafts.current[draft.assessment_id]===draft){const next={...localDrafts.current};delete next[draft.assessment_id];localDrafts.current=next;}
      const assessment=state&&record(state.learner).assessment;
      if(current===epoch.current&&assessment&&record(assessment).assessment_id===draft.assessment_id&&!currentDrafts()[draft.assessment_id]){setAnswer("");setRating("");setCheckedCorrect(null);setAnswerRevealed(false);draftAtReview.current=undefined;}
      setMessage(currentDrafts()[draft.assessment_id]?"原草稿已丢弃，较新的本地输入仍保留。":working?"已丢弃这份学习草稿。":"已丢弃本次页面中的学习草稿。");
    }catch(error){captureFailure(error);setMessage(`${failureMessage(error)} 丢弃未确认，原答案保留。`);}finally{setBusy(false);}
  }
  function edit(patch:Partial<Pick<LearningDraft,"answer"|"rating"|"checked_correct"|"answer_revealed">>) {
    if(!state||busy||reviewPending||frozenReview.current||currentRefusal())return;
    const assessment=record(record(state.learner).assessment);
    if(typeof assessment.assessment_id!=="string"||typeof assessment.knowledge_version!=="string")return;
    const draft:LearningDraft={item_key:itemKey,assessment_id:assessment.assessment_id,knowledge_version:assessment.knowledge_version,
      ...(typeof assessment.question_version==="string"?{question_version:assessment.question_version}:{}),
      answer,rating:rating?Number(rating):null,checked_correct:checkedCorrect,answer_revealed:answerRevealed,...patch};
    try {
      if(working)working.session.rememberLearningDraft(draft);else localDrafts.current={...localDrafts.current,[draft.assessment_id]:draft};
      setAnswer(draft.answer);setRating(draft.rating===null?"":String(draft.rating));setCheckedCorrect(draft.checked_correct);setAnswerRevealed(draft.answer_revealed);eventId.current=null;
    }catch(error){
      captureFailure(error);
      const live=working?.session.getSnapshot().server;
      if(working&&live&&!live.recovery_requires_confirmation&&typeof patch.answer==="string"&&patch.answer!==answer&&
        queueScope===JSON.stringify([live.workspace_id,live.restore_epoch,live.recovery_requires_confirmation])){
        setRefusedAnswer({text:patch.answer,key:itemKey,scope:queueScope,session:working.session});
        setMessage(`${failureMessage(error)} 学习草稿保存未确认，原答案保留。新输入仅暂存在本页，请复制或明确丢弃。`);
      }else setMessage(`${failureMessage(error)} 学习草稿保存未确认，原答案保留。`);
    }
  }
  function conceal(key: string) {
    setRefusedAnswer(null);setRestricted(true);setState(null);setHistory(null);setPastAnswers([]);
    setAnswer("");setAnswerRevealed(false);setCheckedCorrect(null);setRating("");
    setReadIssue({key});setFailureDetails(null);setFailureReason(null);
    setMessage("这版知识暂不可用，原记录已保留。请重新核对学习项目。");
    onAccessDenied?.();
  }
  async function open(key: string, restored?:PendingReview, submission?:ReviewSubmission) {
    if(currentRefusal()){setMessage("请先复制或明确丢弃未应用的输入，原答案仍保留。");return;}
    if(busy&&frozenReview.current)return;
    restored??=Object.values(working?.session.getSnapshot().state.pending_reviews??{}).find(row=>row.item_key===key);
    const retained=journalReview.current&&working?.session.getSnapshot().state.pending_reviews?.[journalReview.current.client_event_id];
    if(frozenReview.current&&(!restored||!retained)){setMessage("复习结果尚未确认；请重试同一次提交。原答案仍保留。");return;}
    if(restored){journalReview.current=restored;const server=working?.session.getSnapshot().server;journalWorkspace.current=server?{workspace_id:server.workspace_id,restore_epoch:server.restore_epoch}:null;frozenReview.current=structuredClone(restored.body);eventId.current=restored.client_event_id;setReviewPending(true);}
    const current = ++epoch.current; setState(null);setHistory(null);setItemKey(key);setFailureReason(null);setFailureDetails(null);if(!restored)eventId.current=null;
    setReadIssue(null);setMessage("");setAnswerEdited(false);setPastAnswers([]);setRestricted(false);setResultId(null);setRepeat(false);
    try {
      const [stateRead, historyRead] = await Promise.allSettled([
        coreCommand("learning_state",{item_key:key}), coreCommand("learning_history",{item_key:key}),
      ]);
      if (current !== epoch.current) return;
      if ([stateRead, historyRead].some(r => r.status === "rejected" && r.reason instanceof ApiError && r.reason.status === 403)
        || (historyRead.status === "fulfilled" && (submission || courseLearningTarget(key))
          && hasRestrictedReview(historyRead.value, key, submission?.receipt.event_id))) {
        conceal(key);
        return;
      }
      if (stateRead.status === "rejected") throw stateRead.reason;
      const data = record(stateRead.value);
      if (data.item_key !== key || !data.learner || !data.machine) throw new Error("invalid learning state");
      const assessment=record(data.learner).assessment;
      if (assessment && record(assessment).restricted===true) {
        if (current===epoch.current) conceal(key);
        return;
      }
      if(resourceReview?.itemKey===key&&resourceReview.assessment&&(!assessment||
          record(assessment).assessment_id!==resourceReview.assessment||
          resourceReview.knowledge&&record(assessment).knowledge_version!==resourceReview.knowledge)){
        if(current===epoch.current)setMessage("题目版本已变化，请返回我的资源核对。");
        return;
      }
      if (historyRead.status === "rejected") throw historyRead.reason;
      const events=historyRead.value;
      const answers=reviewAnswers(events,key,submission);
      if(restored){const assessment=record(record(data.learner).assessment);if(assessment.assessment_id!==restored.body.assessment_id||assessment.knowledge_version!==restored.body.knowledge_version)throw new Error("frozen assessment changed");}
      if(expectedJourney){if(key!==expectedJourney.item_key)throw new Error("different pinned learning item");assertJourneyAssessment(record(data.learner).assessment,expectedJourney);}
      if (current === epoch.current) {
        const bound=assessment&&typeof assessment==="object"?assessment as Record<string,unknown>:null;
        const candidate=bound&&typeof bound.assessment_id==="string"?currentDrafts()[bound.assessment_id]:undefined;
        const draft=candidate&&candidate.item_key===key&&candidate.knowledge_version===bound?.knowledge_version&&candidate.question_version===(typeof bound?.question_version==="string"?bound.question_version:undefined)?candidate:undefined;
        draftAtReview.current=draft;
        setAnswer(restored?.body.answer??draft?.answer??"");setRating(restored?String(restored.body.rating):draft?.rating?String(draft.rating):"");setCheckedCorrect(restored?.body.correct??draft?.checked_correct??null);setAnswerRevealed(!!restored||!!draft?.answer_revealed);
        const draftNotice=candidate&&!draft?"已有草稿与当前题目修订不同；原答案单独保留，未套入当前题目。":"";
        setState(data);setPastAnswers(answers);
        setHistory(submission?{receipt:submission.receipt,history:events}:events);
        if(key!==initialItemKey)onItemSelected?.(key);
        if(submission){
          const receipt=submission.receipt;
          if(typeof receipt.event_id==="number")setResultId(receipt.event_id);
          const scheduled=typeof receipt.next_review==="string"&&receipt.next_review.trim()
            ? `下次复习：${nextReviewTime(receipt.next_review)}`
            : receipt.next_review_days===-1?"暂时无法安排下次复习。":"下次复习时间未提供。";
          const saved=`复习记录已保存。${scheduled}${draftNotice}`;
          setMessage(saved);
          await refresh(saved);
        }else setMessage(draftNotice);
      }
    } catch (error) {
      if(current!==epoch.current)return;
      if(error instanceof ApiError && error.status===403){conceal(key);return;}
      setReadIssue({key,submission});
      setMessage(submission?"已收到提交回执，复习历史未能核对。":"学习记录读取失败，暂时不能提交结果。");
      captureFailure(error);setFailureReason(coreFailureReason(error));
    }
  }
  async function review() {
    if (!state || busy || currentRefusal()) return;
    const current = epoch.current;setBusy(true);setFailureDetails(null);
    // Keep the same event key for retries of the same answer, preventing duplicates.
    eventId.current ??= crypto.randomUUID();
    try {
      const learner = record(state.learner);
      const assessment = learner.assessment ? record(learner.assessment) : null;
      if (!assessment || typeof assessment.assessment_id !== "string" || typeof assessment.question !== "string" || typeof assessment.knowledge_version !== "string") throw new Error("a real assessment is required");
      if(expectedJourney){assertJourneyAssessment(assessment,expectedJourney);if(itemKey!==expectedJourney.item_key)throw new Error("different pinned learning item");}
      if (!answer.trim() || checkedCorrect === null || !rating) throw new Error("answer, answer check and self-rating are required");
      if (!ratingConsistent) throw new Error("The Core review contract requires rating 1 for an incorrect answer, and rating 2-4 for a correct answer.");
      const body:Record<string,unknown> = {item_key:itemKey,client_event_id:eventId.current,correct:checkedCorrect,rating:Number(rating),answer:answer.trim()};
      if (assessment) {
        for (const field of ["assessment_id","question_version","knowledge_version"] as const) if (typeof assessment[field] === "string") body[field]=assessment[field];
      }
      if(!frozenReview.current)draftAtReview.current=currentDrafts()[String(body.assessment_id)];
      frozenReview.current ??= structuredClone(body);setReviewPending(true);
      if(working){const server=working.session.getSnapshot().server;if(!server)throw new Error("工作日志尚未读回，未发送复习。");journalReview.current??={item_key:itemKey,client_event_id:String(frozenReview.current.client_event_id),body:structuredClone(frozenReview.current) as PendingReview["body"],origin_restore_epoch:server.restore_epoch};journalWorkspace.current??={workspace_id:server.workspace_id,restore_epoch:server.restore_epoch};
        try{await working.session.freezeReview(journalReview.current);}catch(error){
          // A local preflight refusal has no frozen Core intent to retry. Unknown write ACKs retain their journal.
          if(!working.session.getSnapshot().state.pending_reviews?.[journalReview.current.client_event_id]){journalReview.current=null;journalWorkspace.current=null;frozenReview.current=null;eventId.current=null;setReviewPending(false);}
          throw error;
        }
      }
      const submitted=structuredClone(frozenReview.current);
      const receipt = record(await coreCommand("learning_review",{body:submitted}));
      const confirmation=validateSubmission(submitted,receipt);
      if(working&&journalReview.current)await working.session.finishReview(journalReview.current,draftAtReview.current);
      else if(draftAtReview.current&&localDrafts.current[draftAtReview.current.assessment_id]===draftAtReview.current){const next={...localDrafts.current};delete next[draftAtReview.current.assessment_id];localDrafts.current=next;}
      draftAtReview.current=undefined;
      journalReview.current=null;journalWorkspace.current=null;frozenReview.current=null;setReviewPending(false);
      if (current === epoch.current) await open(itemKey,undefined,confirmation);
    } catch (error) {
      if (current!==epoch.current) return;
      if (error instanceof ApiError && error.status===403) {
        if(!journalReview.current){frozenReview.current=null;setReviewPending(false);}
        conceal(itemKey);return;
      }
      captureFailure(error);if(working&&!journalReview.current&&!frozenReview.current){setMessage(`${failureMessage(error)} 未发送复习，答案仍可编辑。`);return;}if(!journalReview.current&&error instanceof ApiError && error.status>=400 && error.status<500){frozenReview.current=null;setReviewPending(false);}setMessage(error instanceof ApiError && error.status >= 400 && error.status < 500
      ? `复习提交未完成。${failureMessage(error)} 请检查答案与自评，答案仍保留。`
      : "复习提交未确认，请保留答案并重试同一条目。");}
    finally {setBusy(false);}
  }
  const visibleInLibrary=useContext(LearningContentVisible);
  const recheckAction=useRef<HTMLButtonElement>(null);
  const returnToReview=useRef<string|null>(null);
  useLayoutEffect(()=>{
    if(returnToReview.current===null)return;
    const target=recheckAction.current;
    if(active && visibleInLibrary && itemKey===returnToReview.current && !restricted && !readIssue){
      if(busy || (reviewPending && !state))return;
      // Saving disables the former button. Only recover focus if the user left it there.
      if(reviewPending && document.activeElement===document.body && !target?.closest("[hidden],[inert]"))target?.focus();
    }
    returnToReview.current=null;
  },[active,visibleInLibrary,itemKey,busy,reviewPending,state,restricted,readIssue]);
  const overviewVisible=Boolean(overview && active && visibleInLibrary);
  const previousOverview=useRef(overviewVisible);
  const verifyOverview=useRef<()=>void>(()=>{});
  useLayoutEffect(()=>{
    verifyOverview.current=()=>{
      if(!overviewVisible||!queueAllowed||busy||document.visibilityState==="hidden")return;
      void refresh();
      // A retained overview may still have the old title and "continue"
      // action after access was revoked in the exercise. Only read here.
      if(itemKey && state?.item_key===itemKey && !readIssue && !restricted && !reviewPending &&
          !frozenReview.current)void open(itemKey);
    };
  });
  useLayoutEffect(()=>{
    const returning=overviewVisible&&!previousOverview.current;
    previousOverview.current=overviewVisible;
    if(!overviewVisible)return;
    const verify=()=>verifyOverview.current();
    if(returning)verify();
    window.addEventListener("focus",verify);
    document.addEventListener("visibilitychange",verify);
    return ()=>{
      window.removeEventListener("focus",verify);
      document.removeEventListener("visibilitychange",verify);
    };
  },[overviewVisible]);
  const projected=useLearningQueue(items,overviewVisible&&queueAllowed&&queueStatus==="ready",queueScope);
  if(overview&&!queueAllowed) {
    return <section className="learning-path-overview" data-context-surface="learning" data-context-identity={queueScope} data-learning-path-state="recovery" aria-label="学习路径总览">
      <header className="learning-path-lead"><div><p className="learning-path-eyebrow">下一步</p>
        <h2>学习位置待确认</h2><p>当前工作区待核对，原学习位置和作答记录已保留。</p></div>
        <button type="button" data-context-command="retry" className="learning-path-primary" disabled={!overview.saved||overview.checking} onClick={overview.onStart}>重新核对</button>
      </header>
    </section>;
  }
  if(overview) {
    const assessment=state?.learner && typeof state.learner==="object"
      ? (state.learner as {assessment?:Record<string,unknown>}).assessment : undefined;
    const ready=!!(itemKey && state?.item_key===itemKey && assessment?.item_key===itemKey &&
      typeof assessment.assessment_id==="string" && assessment.assessment_id &&
      typeof assessment.knowledge_id==="string" && assessment.knowledge_id &&
      assessment.knowledge_version===assessment.knowledge_id &&
      typeof assessment.question==="string" && assessment.question.trim());
    const selection=learningAccess(itemKey,assessment);
    const historical=ready&&selection==="history";
    const unavailable=restricted || selection==="restricted" ||
      (ready && assessment?.knowledge_state!==undefined && selection==="unchecked");
    const currentItem=items.find(item=>item.item_key===itemKey);
    const pending=pendingReviews.some(entry=>entry.item_key===itemKey);
    // A retained overview may outlive edits or a confirmed save in another view.
    const shared=ready&&typeof assessment?.assessment_id==="string"?learningDrafts[assessment.assessment_id]:undefined;
    const draft=!pending && !unavailable && !historical && shared?.item_key===itemKey &&
      shared.knowledge_version===assessment?.knowledge_version &&
      shared.question_version===(typeof assessment?.question_version==="string"?assessment.question_version:undefined) &&
      shared.answer.trim()?shared:undefined;
    const readyTitle=learningTitle(currentItem?.display_title,"已选学习项目");
    const rows=projected.visible.filter(row=>row.item_key!==itemKey);
    const available=rows.filter(row=>projected.access?.get(row.item_key)==="current");
    const due=workspaceReviews(available,today).due;
    const other=available.filter(row=>!due.includes(row));
    const archived=rows.filter(row=>projected.access?.get(row.item_key)==="history");
    const blocked=rows.filter(row=>projected.access?.get(row.item_key)==="restricted");
    const unchecked=rows.filter(row=>projected.access?.get(row.item_key)==="unchecked");
    // A sole unavailable item is already the next action. Don't repeat it in
    // the queue or treat it as an overdue exercise based on an old date.
    // A verified saved study position and the exercise queue are independent read paths.
    // A retry action is not a verified position; the player still rechecks its original pin.
    const hasSavedAction=!itemKey&&overview.saved&&!overview.checking;
    const hasIndependentPosition=hasSavedAction&&overview.verifiedPosition===true;
    const queueUnavailable=queueStatus==="error";
    const retryQueueSeparately=hasSavedAction&&queueUnavailable;
    const independentQueueLoading=hasSavedAction&&queueStatus==="loading";
    const onlyBlocked=!hasSavedAction&&!itemKey && rows.length===1 && blocked.length+unchecked.length===1 && !projected.more;
    const needsCheck=unavailable||onlyBlocked||!!readIssue;
    const picking=!!itemKey&&!state&&!readIssue&&!restricted;
    const loading=!itemKey&&(!hasSavedAction&&(queueStatus==="loading"||projected.checking&&!rows.length)||!!overview.checking&&!rows.length);
    const waiting=picking||loading||busy;
    const retryList=!hasSavedAction&&!itemKey&&queueUnavailable;
    const moreItems=[...other,...archived,...(onlyBlocked?[]:[...unchecked,...blocked])];
    const candidates=[...due,...moreItems];
    const resume=!itemKey&&overview.saved&&!needsCheck&&!retryList;
    const primary=needsCheck||retryList?"重新核对":historical?"查看复习":ready?
      (pending?"核对提交结果":draft?"继续作答":"继续练习"):resume?overview.startLabel:
      due.length?"开始复习":available.length?"开始练习":overview.startLabel;
    function chooseNext(){
      if(waiting)return;
      if(readIssue)void open(itemKey,undefined,readIssue.submission);
      else if(needsCheck)void open(onlyBlocked?rows[0].item_key:itemKey);
      else if(ready) {
        if(pending||historical)overview!.onReview(itemKey);
        else if(draft)overview!.onPractice(itemKey,draft);
        else overview!.onPractice(itemKey);
      }
      else if(retryList)void refresh();
      else if(!resume&&available.length)overview!.onPractice((due[0]??other[0]).item_key);
      else overview!.onStart();
    }
    function itemRow(item:LearningItemsDto["items"][number]){
      const check=projected.access?.get(item.item_key);
      const timing=check==="history"?"历史版 · 只读":check==="restricted"?"重新核对":check==="unchecked"?"待核对"
        :due.includes(item)?"今日复习":item.next_review===null?"未安排":reviewDeadline(item.next_review)===null?"日期待核对":"已安排";
      const Status=check==="history"?History:check!=="current"?CircleHelp:due.includes(item)?CalendarClock:item.next_review===null?ListChecks:Clock3;
      const sameTitle=items.some(row=>row!==item&&row.display_title===item.display_title);
      const heading=check==="restricted"?"暂不可用的学习项目":check==="unchecked"?"待核对的学习项目":learningTitle(item.display_title,"学习项目（标题待核对）");
      return <li key={item.item_key} data-context-surface="learning" data-context-identity={JSON.stringify([queueScope,item.item_key,check,item.next_review])}>
        <button type="button"
          data-context-command={check==="current"||check==="history"?"inspect":"verify"}
          data-context-label={check==="current"?"选择学习项目":check==="history"?"选择历史答卷":"重新核对学习项目"}
          aria-pressed={state?.item_key===item.item_key} data-learning-item-key={item.item_key}
          onClick={event=>{
            // This item leaves the list on selection. Preserve the keyboard path
            // immediately, before the read starts, never after its result arrives.
            if(document.activeElement===event.currentTarget)nextAction.current?.focus();
            void open(item.item_key);
          }} disabled={waiting}>
          <span>{heading}</span><small><Status aria-hidden size={15}/>{check==="current"&&sameTitle?"当前版 · ":""}{timing}</small>
        </button>
      </li>;
    }
    const know=assessment?.knowledge_id;
    const upcoming=due[0]??other[0];
    const title=needsCheck?"暂时无法打开这项练习":ready?readyTitle:loading||picking?"正在核对学习记录"
      :retryList?"学习列表未能读取":itemKey&&state?"此项目还没有题目":
      !resume&&upcoming?(due.length?"今天有 "+due.length+" 道题可以复习":learningTitle(upcoming.display_title,"复习题")):overview.heading??"今天学什么？";
    const hint=needsCheck?"原记录已保留，未计入今日复习。"
      :historical?"知识已有修订。可以查看原题和当时的答卷。"
      :ready?(pending?"上次提交待核对，不会重复记录。":draft?"上次的答案还没提交，可以接着写。":"先独立作答，再对照本题依据。")
      :loading||picking?null:retryList?"原记录和未提交的内容已保留。"
      :!resume&&upcoming?(due.length?(due.length>1?"从第一道开始，或在下方选题。":null):"先独立作答，再核对。")
      :overview.hint;
    const explore=!itemKey && !waiting && !needsCheck && !retryList && !resume && !upcoming && !candidates.length
      ? overview.onExplore : undefined;
    const MaterialIcon=overview.firstMaterial?FileInput:BookOpen;
    const study=!explore&&!waiting&&!needsCheck&&!retryList&&overview.study;
    const hasQueue=candidates.length>0||projected.more||ready&&!unavailable||retryQueueSeparately||independentQueueLoading;
    const primaryIdentity=JSON.stringify([queueScope,itemKey||(!resume&&upcoming?.item_key)||undefined,
      onlyBlocked?rows[0].item_key:undefined,assessment?.assessment_id,assessment?.knowledge_version,
      assessment?.question_version,overview.resumeIdentity,primary]);
    return <section className="learning-path-overview" aria-label="学习路径总览" data-context-surface="learning"
      data-context-identity={primaryIdentity} data-study-shelf={study?"true":undefined}>
      {explore ? <section className="learning-path-start" aria-label="选择学习方式">
        <h2>{title}</h2>
        <div className="learning-path-options">
          <button type="button" data-context-command="open" ref={nextAction} onClick={chooseNext} aria-label={primary} aria-describedby={startHint+"-material"}>
            <MaterialIcon aria-hidden size={21}/><span><strong>{primary}</strong>
            <small id={startHint+"-material"}>{overview.firstMaterial?"从本机文件开始阅读":"选择已有文章或笔记"}</small></span>
          </button>
          <button type="button" data-context-command="edit" onClick={()=>explore("08")} aria-label="写下学习目标" aria-describedby={startHint+"-goal"}>
            <NotebookPen aria-hidden size={21}/><span><strong>写下学习目标</strong><small id={startHint+"-goal"}>先记下问题，稍后再选资料</small></span>
          </button>
          <button type="button" data-context-command="open" onClick={()=>explore("07")} aria-label="查看课程" aria-describedby={startHint+"-course"}>
            <GraduationCap aria-hidden size={21}/><span><strong>查看课程</strong><small id={startHint+"-course"}>浏览课件或打开外部课程</small></span>
          </button>
        </div>
      </section> : <header className="learning-path-lead">
        {study&&<span aria-hidden="true" className="learning-resume-icon">
          {hasIndependentPosition?<BookOpen size={24}/>:<ListChecks size={24}/>}
        </span>}
        <div><p className="learning-path-eyebrow">{historical?"历史版 · 只读":draft?"上次的练习":resume&&primary==="继续学习"?"上次学到":"下一步"}</p>
          <h2 title={title}>{title}</h2>
          {hint&&<p aria-live="polite">{hint}</p>}
          {resume&&overview.onOpenFixed?<AaosButton type="button" data-context-command="read" variant="secondary" disabled={waiting} onClick={overview.onOpenFixed}>{overview.openFixedLabel??"打开固定版本（不恢复原位置）"}</AaosButton>:null}
          {resume&&!hasIndependentPosition&&overview.onStartNew?<AaosButton type="button" data-context-command="open" variant="secondary" disabled={waiting} onClick={overview.onStartNew}>从资料库开始新学习（保留原位置）</AaosButton>:null}
        </div>
        <button type="button" className="learning-path-primary" ref={nextAction} onClick={chooseNext}
          data-context-command={needsCheck||retryList||primary==="重新核对"?"retry":pending||historical?"review":resume||draft?"resume":"open"}
          data-context-reason="正在核对学习记录"
          aria-disabled={waiting} aria-busy={picking||loading} aria-label={needsCheck?"重新核对学习项目":undefined}>
          {picking||loading?"正在核对…":primary}
        </button>
      </header>}
      {study}
      {(hasQueue||study)&&
        <section className="learning-path-queue" aria-label="今日与其它学习项目">
          {study&&<header className="learning-shelf-heading"><h3>复习与练习</h3>
            {due.length>0&&<small>{projected.more?"当前列表 · ":""}{due.length} 项到期</small>}
          </header>}
          {study&&!hasQueue&&<p className="learning-queue-hint">
            {projected.checking?"正在核对学习项目…":"当前列表没有待复习的项目。"}
          </p>}
          {(retryQueueSeparately||independentQueueLoading)&&<div className="learning-queue-retry"><p role="status">{independentQueueLoading?"正在核对复习队列…":"复习队列未能读取，原记录已保留。"}</p>
            <button type="button" data-context-command="refresh" disabled={independentQueueLoading} onClick={()=>void refresh()}>刷新学习队列</button></div>}
          {due.length>0&&<><h3>今日复习</h3>
            {hasSavedAction&&!hasIndependentPosition&&<p className="learning-queue-hint">也可以先选择已核对的复习项目，保存的学习位置不会因此更换。</p>}
            <ul aria-label="今日复习">{due.map(itemRow)}</ul></>}
          {moreItems.length>0&&<details className="learning-more" open={due.length===0}>
            <summary>{archived.length?"其他练习与历史项目":"更多练习"} · {moreItems.length}</summary>
            <ul>{moreItems.map(itemRow)}</ul>
          </details>}
          {projected.more&&<button type="button" data-context-command="view" disabled={projected.checking} onClick={projected.showMore}>查看更多项目</button>}
          {ready&&!unavailable&&<div className="learning-path-context" aria-label="所选学习项目的相关操作">
            {!pending&&!historical&&<button type="button" data-context-command="review" onClick={()=>overview.onReview(itemKey)}>查看复习</button>}
            {onReturnCourse&&typeof know==="string"&&courseLearningTarget(itemKey)&&<button type="button" data-context-command="revisit"
              aria-label="返回原课程与绑定版本" onClick={()=>onReturnCourse(itemKey,know,know)}>回原课</button>}
          </div>}
        </section>}
      <details className="learning-path-tools" data-context-surface="learning" data-context-identity={queueScope}>
        <summary>学习工具</summary>
        <p>以下方式均可按需使用，无需按顺序完成课程或练习。</p>
        <ol className="learning-path-steps" aria-label="学习流程">
          <li>选材料或课程</li><li>学习课时</li><li>独立练习</li><li>复习回源</li>
        </ol>
        {!retryQueueSeparately&&!independentQueueLoading&&<button type="button" data-context-command="refresh" disabled={!queueAllowed||queueStatus==="loading"} onClick={()=>void refresh()}>刷新学习队列</button>}
        {currentItem?.next_review&&reviewDeadline(currentItem.next_review)!==null&&<p>所选项目安排：{nextReviewTime(currentItem.next_review)}</p>}
        <form onSubmit={event=>{event.preventDefault();const key=new FormData(event.currentTarget).get("itemKey");if(typeof key==="string"&&key.trim())void open(key.trim());}}>
          <label>学习项目键 <input name="itemKey" disabled={busy||reviewPending}/></label>
          <button type="submit" disabled={busy||reviewPending}>读取项目</button>
        </form>
        {Object.values(learningDrafts).map(d=><div key={d.assessment_id} data-context-surface="learning" data-context-identity={JSON.stringify([queueScope,d.item_key,d.assessment_id,d.knowledge_version,d.question_version])}><span>未提交作答 · {learningTitle(items.find(i=>i.item_key===d.item_key)?.display_title,"保留的学习项目")}</span>
          <button type="button" data-context-command="read" disabled={busy} onClick={()=>void open(d.item_key)}>读取草稿题目</button></div>)}
        {pendingReviews.filter(entry=>entry.item_key!==itemKey).map(entry=><button type="button" key={entry.client_event_id} data-context-surface="learning" data-context-command="read" data-context-identity={JSON.stringify([queueScope,entry.item_key,entry.client_event_id])} disabled={busy}
          onClick={()=>void open(entry.item_key)}>读取未确认复习请求</button>)}
      </details>
      {(queueError||failureDetails)&&<details className="learning-path-tools">
        <summary>技术信息与诊断</summary>
        {queueError&&<RawReceiptButton label="学习队列读取失败" payload={queueError.cause}/>}
        {failureDetails&&<RawReceiptButton label="学习操作错误详情" payload={failureDetails.origin}/>}
      </details>}
    </section>;
  }
  const queue = <>{!focusMode?<button type="button" className="learning-refresh-queue" onClick={()=>void refresh()}>刷新学习队列</button>:null}
    <ul className="stitch-learning-queue" tabIndex={-1} data-section="review" aria-label="复习队列">{items.map(item=><li key={String(item.item_key)}><button aria-pressed={itemKey===item.item_key} data-learning-item-key={item.item_key} disabled={busy} onClick={()=>void open(item.item_key)}>{learningTitle(item.display_title, "学习项目（标题尚未核对）")}</button> · 下次复习 {nextReviewTime(item.next_review)}</li>)}</ul></>;
  const learner=state?record(state.learner):null;
  const assessment=learner?.assessment?record(learner.assessment):null;
  const ids={item_key:itemKey,...Object.fromEntries(["assessment_id","question_version","knowledge_id","knowledge_version","source_id","anchor_id"].filter(field=>assessment?.[field]!==undefined).map(field=>[field,assessment![field]]))};
  const focusAction=<button type="button" data-context-command="view" aria-pressed={focusMode} onClick={()=>{
    const next=!focusMode;
    setFocusMode(next);
    window.dispatchEvent(new CustomEvent("archeaxis-learning-focus",{detail:next}));
  }}>{focusMode?"退出聚焦模式":"进入聚焦模式"}</button>;
  const relatedDrafts=Object.values(learningDrafts).filter(d=>!expectedJourney||d.item_key===expectedJourney.item_key);
  const resources=<>
    {relatedDrafts.length>0&&<section className="stitch-learning-drafts stitch-learning-glass" aria-label="未提交学习草稿">
      {relatedDrafts.map((draft,index,list)=><details key={draft.assessment_id} data-assessment-id={draft.assessment_id}>
        <summary>学习草稿 · {learningTitle(items.find(item=>item.item_key===draft.item_key)?.display_title,
          expectedJourney?.item_key===draft.item_key?expectedJourney.display_title:undefined, "学习项目（标题尚未核对）")}
          <small>未提交{list.length>1?` · ${index+1}/${list.length}`:""}</small>
        </summary>
        {(!courseLearningTarget(draft.item_key) || (state && draft.item_key===itemKey && !restricted &&
          (record(state.learner).assessment as {assessment_id?:string}|null)?.assessment_id===draft.assessment_id))
          ? <label>草稿答案<textarea readOnly rows={2} value={draft.answer}/></label>
          : <p>草稿已保留。打开原题核对后可查看。</p>}
        <div className="learning-draft-actions">
          <button type="button" disabled={busy} onClick={()=>void open(draft.item_key)}>打开草稿题目</button>
          <button type="button" disabled={busy||pendingReviews.some(entry=>entry.item_key===draft.item_key)||reviewPending&&itemKey===draft.item_key} onClick={()=>void discardDraft(draft)}>丢弃草稿</button>
        </div>
        <details className="learning-draft-identity"><summary>题目与版本</summary>
          <p>学习项目键 {draft.item_key}</p><p>题目 {draft.assessment_id}</p>
          {draft.question_version&&<p>题目版本 {draft.question_version}</p>}
          <p className="learning-draft-revision">知识修订：{draft.knowledge_version}</p>
        </details>
      </details>)}
    </section>}
    {!expectedJourney&&<>
    {pendingReviews.length>1?<section className="stitch-learning-glass" aria-label="未确认复习请求"><p>有多个未确认的复习请求，请明确选择；其他请求仍保留。</p>{pendingReviews.map((entry,index)=><div key={entry.client_event_id}><button disabled={busy} onClick={()=>void open(entry.item_key)}>恢复复习请求 {index+1} · {learningTitle(items.find(item=>item.item_key===entry.item_key)?.display_title,"学习项目（标题待核对）")}</button><details><summary>请求身份详情</summary><p>学习项目键 {entry.item_key}</p></details></div>)}</section>:null}
    <section className="stitch-learning-glass" aria-label="学习项目目录"><header className="stitch-learning-card-heading"><h3>学习队列</h3><span>当前已读 {items.length} 项</span></header>{queue}</section>
    </>}
    <details className="stitch-learning-locator" aria-label="按键定位学习项目"><summary>按学习项目键定位</summary><form onSubmit={event=>{event.preventDefault();void open(itemKey);}}><label>学习项目键 <input value={itemKey} readOnly={!!expectedJourney} disabled={busy||reviewPending||!!refused} onChange={event=>{epoch.current+=1;setItemKey(event.target.value);setState(null);setReadIssue(null);setMessage("");setFailureDetails(null);setFailureReason(null);}} /></label><button disabled={!itemKey.trim()||busy} title={!itemKey.trim()?"需要先输入学习项目键":undefined}>读取项目</button></form></details>
  </>;
  const versionAnswers=sameReviewVersion(pastAnswers, assessment);
  const savedAnswer=pastAnswers.find(row=>row.eventId===resultId);
  const recap=expectedJourney && !reviewPending && !answer && !answerEdited && !repeat && (savedAnswer ||
    (reviewHistory ? versionAnswers[0] : undefined));
  // The readback deliberately clears state. Keep a single presentation slot
  // across that read; never keep the previous question or answer on screen.
  const question=state||expectedJourney&&busy?<p className="learning-question">
    {!state?"正在核对复习记录…":assessment&&typeof assessment.question==="string"?assessment.question:"暂无题目，请先从知识页创建学习题。"}
    {expectedJourney&&(answerRevealed||reviewPending||!!savedAnswer||busy)&&
      <span className="practice-save-cue" aria-hidden>
        <MotionCue kind="feedback" phase={busy?"working":reviewPending||failureDetails?"attention":savedAnswer?"confirmed":"rest"}/>
        {busy?"核对中":reviewPending||failureDetails?"待核对":savedAnswer?"已保存":"自评"}
      </span>}
  </p>:null;
  const resultMessage=message&&!(expectedJourney&&reviewPending&&state)?<p className="practice-status" role="status">{message}</p>:null;
  return <section className="stitch-learning-review" data-focus={focusMode}
      data-context-surface="learning" data-context-identity={JSON.stringify([queueScope,ids,recap&&recap.eventId])}
      data-pinned={!!expectedJourney} aria-label={expectedJourney?"练习与复习":"学习"}>
    {!expectedJourney&&<>
      <header className="stitch-learning-review-heading"><h2>{onReturnCourse?"练习与复习":"学习"}</h2>{focusAction}</header>
      {resources}
    </>}
    {expectedJourney&&question}
    {state?<article className={expectedJourney?"stitch-learning-assessment":"stitch-learning-assessment stitch-learning-glass"}>
      {!expectedJourney&&<>
        <p aria-label="当前学习项目">{learningTitle(items.find(item=>item.item_key===itemKey)?.display_title,"学习项目（标题尚未核对）")}</p>
        <h3>复习题</h3>
        {onReturnCourse && courseLearningTarget(itemKey) && assessment && typeof assessment.knowledge_id==="string" &&
          assessment.knowledge_id.length>0 && assessment.knowledge_version===assessment.knowledge_id ?
          <button type="button" data-context-command="revisit" disabled={busy||reviewPending||!!refused} onClick={()=>onReturnCourse(itemKey,assessment.knowledge_id as string,assessment.knowledge_version as string)}>返回原课程与绑定版本</button>:null}
        <RawReceiptButton label="学习项目与题目版本" category="data" payload={ids}/>
      </>}
      {!expectedJourney&&question}
      {recap?<section className="practice-recorded" aria-label="本次复盘">
        <h3 ref={resultHeading} tabIndex={-1}>{savedAnswer?"本次结果":"上次作答"} · {recap.correct?"自评答对":"自评答错"}</h3>
        {resultMessage}
        <div className="practice-comparison">
          <div><h4>你的答案</h4><p>{recap.answer}</p></div>
          <div><h4>核对内容</h4><p>{typeof assessment?.content==="string"?assessment.content:"未能读回核对内容"}</p></div>
        </div>
        {!savedAnswer&&<p>下次复习 · {nextReviewTime(recap.nextReview)}</p>}
        <button type="button" data-context-command="review" className="learning-primary" onClick={()=>{
          setRepeat(true);setMessage("");setResultId(null);focusAnswer.current=true;
        }}>再练一次</button>
      </section>:<>
        <section className={answerRevealed?"practice-comparison":"stitch-learning-answer"}>
          <label>本次答案
            <textarea ref={answerInput} rows={answerRevealed?3:6} value={answer}
              placeholder="用自己的话写下答案…" disabled={busy||reviewPending||!!refused||!assessment||!!working&&!working.server}
              onChange={event=>{setAnswerEdited(true);edit({answer:event.target.value,checked_correct:null,rating:null});}}/>
          </label>
          {expectedJourney&&!answerRevealed&&!refused&&<aside className="practice-writing-guide" aria-label="独立作答提示">
            <strong>先独立回忆</strong>
            <p>试着写下关键要点，再用一个例子解释。写完后再查看原题依据，自行核对。</p>
            <small>已输入 {Array.from(answer).length} 字符</small>
          </aside>}
          {refused&&<section aria-label="未应用的输入">
            <p role="alert">新输入未保存，仅保留在当前页面。复制后可明确丢弃这段输入，再继续编辑原答案。</p>
            <label>未应用的输入（只读）<textarea ref={refusedInput} rows={4} readOnly value={refused.text}/></label>
            <button type="button" onClick={()=>{refusedInput.current?.focus();refusedInput.current?.select();}}>全选未应用的输入，按 Ctrl+C 复制</button>
            <button type="button" onClick={()=>{setRefusedAnswer(null);setMessage("已丢弃未应用的输入，原答案保留。");}}>丢弃未应用的输入</button>
          </section>}
          {!answerRevealed?<button type="button" className="learning-primary" disabled={busy||!!refused||!assessment||!answer.trim()}
            aria-label="查看答案与核对内容"
            onClick={()=>{focusCompare.current=true;edit({answer_revealed:true});}}>{expectedJourney?"查看答案":"查看答案与核对内容"}</button>
          :<section className="stitch-learning-revealed" aria-label="答案与核对内容">
            <h4 tabIndex={-1} ref={compareHeading}>答案与核对内容</h4>
            <p>{typeof assessment?.content==="string"?assessment.content:"本题没有可核对的内容。"}</p>
          </section>}
        </section>
        {expectedJourney&&reviewPending&&!busy&&<p className="practice-status" role="status">
          结果待核对，原答案已保留。重新核对只读取记录。
        </p>}
        {answerRevealed&&<div className="stitch-learning-review-controls">
          <fieldset disabled={busy||reviewPending||!!refused}><legend>按答案核对</legend>
            <label><input type="radio" aria-label="回答正确" name={radioName} checked={checkedCorrect===true}
              onChange={()=>edit({checked_correct:true,rating:rating==="1"?null:rating?Number(rating):null})}/>{expectedJourney?"正确":"回答正确"}</label>
            <label><input type="radio" aria-label="回答不正确" name={radioName} checked={checkedCorrect===false}
              onChange={()=>edit({checked_correct:false,rating:1})}/>{expectedJourney?"不正确":"回答不正确"}</label>
          </fieldset>
          <label>{expectedJourney?"自评难度":"学习者自评"}
            <select aria-label="学习者自评" value={rating} disabled={busy||reviewPending||!!refused} onChange={event=>edit({rating:event.target.value?Number(event.target.value):null})}>
              <option value="">选择本次难度</option><option value="1">忘记</option>
              <option value="2">困难</option><option value="3">一般</option><option value="4">轻松</option>
            </select>
          </label>
          {rating&&checkedCorrect!==null&&!ratingConsistent?<p role="alert">{checkedCorrect?"答对请选择其他难度。":"答错请选择“忘记”。"}</p>:null}
          {expectedJourney&&reviewPending&&!busy?
            <button type="button" data-context-command="verify" ref={recheckAction} className="learning-primary" onClick={event=>{
              returnToReview.current=document.activeElement===event.currentTarget?itemKey:null;
              void open(itemKey,journalReview.current??undefined);
            }}>重新核对</button>:
            <button type="button" className="learning-primary" disabled={busy||!!refused||!assessment||!answer.trim()||!ratingConsistent}
              onClick={event=>{
                returnToReview.current=expectedJourney&&document.activeElement===event.currentTarget?itemKey:null;
                void review();
              }}>{expectedJourney?(busy?"正在保存…":"保存复习结果"):"记录复习结果"}</button>}
        </div>}
      </>}
      {!expectedJourney&&<RawReceiptButton label="机器能力详细记录" category="runtime" payload={state.machine}/>}
      {(!expectedJourney||answerRevealed||recap)&&<details className="stitch-learning-history" tabIndex={-1} data-section="record" aria-label="复习记录与回执">
      <summary>历史与回执</summary><p>{historySummary(history)}</p>
      <ReviewConsolidation rows={versionAnswers}/>
      {pastAnswers.length>0&&<ol aria-label="已保存作答">{pastAnswers.map(row=>{
        const assessment=record(state.learner).assessment;
        const same=assessment && typeof assessment==="object" && record(assessment).assessment_id===row.assessmentId
          && record(assessment).knowledge_version===row.knowledgeVersion
          && (record(assessment).question_version??null)===row.questionVersion;
        return <li key={row.eventId}>
          <strong>{same?"本题":"其他题目版本"} · {row.correct?"自评答对":"自评答错"}</strong>
          <p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{row.answer}</p>
          <small>当时安排 · {nextReviewTime(row.nextReview)}</small>
        </li>;
      })}</ol>}
      {!expectedJourney&&<RawReceiptButton label="复习历史与提交详情" payload={history} />}
    </details>}
    </article>:null}
    {!recap&&resultMessage}
    {readIssue?.key===itemKey&&<>
      {readIssue.submission&&!courseLearningTarget(itemKey)&&<details><summary>本次提交</summary>
        <p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{String(readIssue.submission.body.answer)}</p>
        <small>回执中的复习安排 · {nextReviewTime(readIssue.submission.receipt.next_review)}</small>
      </details>}
      <button type="button" data-context-command="retry" disabled={busy} onClick={()=>void open(itemKey,undefined,readIssue.submission)}>重新读取复习记录</button>
    </>}
    {failureReason?<p className="state-reason">{failureReason}</p>:null}
    {expectedJourney?<>
      <PracticeDisclosure title="练习方式与草稿" autoOpen={Boolean(state&&!restricted&&(answerRevealed||recap||reviewPending))}>
        <div className="practice-tool-actions" role="group" aria-label="练习操作">{tools}{focusAction}
          {reviewPending&&state&&frozenReview.current&&<button type="button" disabled={busy||restricted}
            onClick={()=>void review()}>重试同一次提交</button>}
        </div>
        {resources}
      </PracticeDisclosure>
      <PracticeDisclosure title="技术信息与诊断">
        <RawReceiptButton label="同对象学习身份" category="data" payload={{
          ...ids, course:expectedJourney.course&&{id:expectedJourney.course.id,artifactId:expectedJourney.course.artifactId,
            sourceRevision:expectedJourney.course.sourceRevision},machine:state?.machine,
          history:answerRevealed||recap?history:undefined,issue:failureDetails?.origin
        }}/>
      </PracticeDisclosure>
    </>:failureDetails?<RawReceiptButton label="学习操作错误详情" failure={readIssue?.submission?failureDetails.origin:undefined} payload={readIssue?.submission?.receipt??failureDetails.origin}/>:null}
    {discardConfirm.dialog}
  </section>;
}

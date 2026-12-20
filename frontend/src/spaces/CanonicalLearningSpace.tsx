import { useEffect, useRef, useState } from "react";
import {reviewAnswers, validateSubmission, type ReviewSubmission} from "../presentation/learningReviewReadback";
import { useAaosConfirm } from "../design-system/AaosPrimitives";
import {useOptionalCoreWorkingState} from "../presentation/useCoreWorkingState";
import type {LearningDraft, PendingReview} from "../presentation/coreWorkingState";
import { courseLearningTarget } from "../presentation/courseLearningTarget";
import { coreCommand } from "../api/core";
import type {LearningItemsDto} from "../api/generated/core-contract";
import {learningTitle} from "../presentation/learningTitle";
import { ApiError } from "../api/client";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import type { ObjectTrailLevel } from "../components/NavTrail";
import { coreFailureReason, failureMessage } from "../presentation/labels";
import { reviewDeadline, workspaceReviews } from "../presentation/workspaceReview";
import { localDateTime } from "../presentation/display";
import "./stitch-learning.css";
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

type LearningOverview = { startLabel:string; onStart:()=>void; onPractice:(key:string)=>void; onReview:(key:string)=>void };
export function CanonicalLearningSpace({active=true,onTrail, initialItemKey, expectedJourney, onItemSelected, onReturnCourse, overview}:{overview?:LearningOverview;active?:boolean;onReturnCourse?:(key:string,knowledgeId:string,knowledgeVersion:string)=>void;onItemSelected?:(key:string)=>void;expectedJourney?:LearningJourneyTarget;onTrail?:(levels:readonly ObjectTrailLevel[])=>void; initialItemKey?:string} = {}) {
  const working=useOptionalCoreWorkingState();
  const discardConfirm=useAaosConfirm();
  const journalReview=useRef<PendingReview|null>(null);
  const journalWorkspace=useRef<{workspace_id:string;restore_epoch:string}|null>(null);
  const localDrafts=useRef<Record<string,LearningDraft>>({});
  const draftAtReview=useRef<LearningDraft|undefined>(undefined);
  const [focusMode, setFocusMode] = useState(false);
  useEffect(()=>{if(!active&&focusMode){setFocusMode(false);window.dispatchEvent(new CustomEvent("archeaxis-learning-focus",{detail:false}));}},[active,focusMode]);
  const [items, setItems] = useState<LearningItemsDto["items"]>([]);
  const [queueStatus,setQueueStatus]=useState<"loading"|"ready"|"error">("loading");
  const [queueError,setQueueError]=useState<{cause:unknown}>();
  const queueGeneration=useRef(0);
  const firstDue=useRef<HTMLButtonElement>(null),firstOther=useRef<HTMLButtonElement>(null);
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
  const [answer, setAnswer] = useState("");
  const [rating, setRating] = useState("");
  const [checkedCorrect, setCheckedCorrect] = useState<boolean|null>(null);
  const [answerRevealed, setAnswerRevealed] = useState(false);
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
  const learningDrafts=working?.state.learning_drafts??localDrafts.current;
  useEffect(()=>{window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:dirtyOwner,dirty:reviewPending||busy||Object.keys(learningDrafts).length>0}}));},[reviewPending,busy,learningDrafts,answer,rating,dirtyOwner]);
  useEffect(()=>()=>{window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:dirtyOwner,dirty:false}}));},[dirtyOwner]);
  async function refresh(savedMessage="") {
    const start=epoch.current, request=++queueGeneration.current;
    setQueueError(undefined);setQueueStatus("loading");
    try {
      const list = await coreCommand<LearningItemsDto>("learning_items");
      if (!Array.isArray(list.items)) throw new Error("invalid items");
      if (list.items.some(row=>typeof row.item_key !== "string") ||
        new Set(list.items.map(row=>row.item_key)).size!==list.items.length) throw new Error("invalid item key");
      if(request!==queueGeneration.current)return;
      setItems(list.items);setQueueStatus("ready");
    } catch (error) {
      if(request!==queueGeneration.current)return;
      setQueueStatus("error");setQueueError({cause:error});
      if (overview || start!==epoch.current) return;
      setMessage(savedMessage+"学习队列读取失败，请重试。");captureFailure(error);setFailureReason(coreFailureReason(error));
    }
  }
  useEffect(()=>{void refresh();return()=>{epoch.current+=1;queueGeneration.current++;};},[]);
  useEffect(()=>{
    const context={workspaceId:working?.server?.workspace_id,restoreEpoch:working?.server?.restore_epoch,recovery:working?.server?.recovery_requires_confirmation};
    const previous=initialSelectionContext.current;
    const sameContext=previous!==null&&previous.workspaceId===context.workspaceId&&previous.restoreEpoch===context.restoreEpoch&&previous.recovery===context.recovery;
    initialSelectionContext.current=context;
    // A shell callback echoes our successful selection through initialItemKey.
    // Skip only that already-loaded identity; a new workspace/restore must reread.
    if(initialItemKey&&(!working||working.server&&!working.server.recovery_requires_confirmation)
      &&!(sameContext&&itemKey===initialItemKey&&state?.item_key===initialItemKey))void open(initialItemKey);
  },[initialItemKey,working?.server?.workspace_id,working?.server?.restore_epoch,working?.server?.recovery_requires_confirmation]);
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
    if(!state||busy||reviewPending||frozenReview.current)return;
    const assessment=record(record(state.learner).assessment);
    if(typeof assessment.assessment_id!=="string"||typeof assessment.knowledge_version!=="string")return;
    const draft:LearningDraft={item_key:itemKey,assessment_id:assessment.assessment_id,knowledge_version:assessment.knowledge_version,
      ...(typeof assessment.question_version==="string"?{question_version:assessment.question_version}:{}),
      answer,rating:rating?Number(rating):null,checked_correct:checkedCorrect,answer_revealed:answerRevealed,...patch};
    try {
      if(working)working.session.rememberLearningDraft(draft);else localDrafts.current={...localDrafts.current,[draft.assessment_id]:draft};
      setAnswer(draft.answer);setRating(draft.rating===null?"":String(draft.rating));setCheckedCorrect(draft.checked_correct);setAnswerRevealed(draft.answer_revealed);eventId.current=null;
    }catch(error){captureFailure(error);setMessage(`${failureMessage(error)} 学习草稿保存未确认，原答案保留。`);}
  }
  async function open(key: string, restored?:PendingReview, submission?:ReviewSubmission) {
    if(busy&&frozenReview.current)return;
    restored??=Object.values(working?.session.getSnapshot().state.pending_reviews??{}).find(row=>row.item_key===key);
    const retained=journalReview.current&&working?.session.getSnapshot().state.pending_reviews?.[journalReview.current.client_event_id];
    if(frozenReview.current&&(!restored||!retained)){setMessage("复习结果尚未确认；请重试同一次提交。原答案仍保留。");return;}
    if(restored){journalReview.current=restored;const server=working?.session.getSnapshot().server;journalWorkspace.current=server?{workspace_id:server.workspace_id,restore_epoch:server.restore_epoch}:null;frozenReview.current=structuredClone(restored.body);eventId.current=restored.client_event_id;setReviewPending(true);}
    const current = ++epoch.current; setState(null);setHistory(null);setItemKey(key);setFailureReason(null);setFailureDetails(null);if(!restored)eventId.current=null;
    setReadIssue(null);setMessage("");setPastAnswers([]);
    try {
      const [raw, events] = await Promise.all([coreCommand("learning_state",{item_key:key}),coreCommand("learning_history",{item_key:key})]);
      const data = record(raw);
      const answers=reviewAnswers(events,key,submission);
      if (data.item_key !== key || !data.learner || !data.machine) throw new Error("invalid learning state");
      if(restored){const assessment=record(record(data.learner).assessment);if(assessment.assessment_id!==restored.body.assessment_id||assessment.knowledge_version!==restored.body.knowledge_version)throw new Error("frozen assessment changed");}
      if(expectedJourney){if(key!==expectedJourney.item_key)throw new Error("different pinned learning item");assertJourneyAssessment(record(data.learner).assessment,expectedJourney);}
      if (current === epoch.current) {
        const assessment=record(data.learner).assessment;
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
      setReadIssue({key,submission});
      setMessage(submission?"已收到提交回执，复习历史未能核对。":"学习记录读取失败，暂时不能提交结果。");
      captureFailure(error);setFailureReason(coreFailureReason(error));
    }
  }
  async function review() {
    if (!state || busy) return;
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
    } catch (error) {captureFailure(error);if(working&&!journalReview.current&&!frozenReview.current){setMessage(`${failureMessage(error)} 未发送复习，答案仍可编辑。`);return;}if(!journalReview.current&&error instanceof ApiError && error.status>=400 && error.status<500){frozenReview.current=null;setReviewPending(false);}setMessage(error instanceof ApiError && error.status >= 400 && error.status < 500
      ? `复习提交未完成。${failureMessage(error)} 请检查答案与自评，答案仍保留。`
      : "复习提交未确认，请保留答案并重试同一条目。");}
    finally {setBusy(false);}
  }
  if(overview) {
    const assessment=state?.learner && typeof state.learner==="object"
      ? (state.learner as {assessment?:Record<string,unknown>}).assessment : undefined;
    const ready=!!(itemKey && state?.item_key===itemKey && assessment?.item_key===itemKey &&
      typeof assessment.assessment_id==="string" && assessment.assessment_id &&
      typeof assessment.knowledge_id==="string" && assessment.knowledge_id &&
      assessment.knowledge_version===assessment.knowledge_id &&
      typeof assessment.question==="string" && assessment.question.trim());
    const currentItem=items.find(item=>item.item_key===itemKey);
    const pending=pendingReviews.some(entry=>entry.item_key===itemKey);
    const draft=ready && !!draftAtReview.current;
    const readyTitle=learningTitle(currentItem?.display_title,"已选学习项目");
    const due=queueStatus==="ready"?workspaceReviews(items,today).due:[];
    const dueKeys=new Set(due.map(item=>item.item_key));
    const other=queueStatus==="ready"?items.filter(item=>!dueKeys.has(item.item_key)):[];
    const picking=!!itemKey&&!state&&!readIssue;
    const reference=assessment?.knowledge_state as Record<string,unknown>|undefined;
    const historical=ready && !!courseLearningTarget(itemKey) && reference?.knowledge_id===assessment?.knowledge_id
      && reference?.status==="accepted" && reference.currentness==="superseded" && reference.active===false;
    const unavailable=ready && reference!==undefined && !historical &&
      (reference?.knowledge_id!==assessment?.knowledge_id || reference?.active!==true || reference.currentness!=="current");
    const primary=unavailable ? "重新核对学习项目" : historical ? "查看复习" : ready ? (pending ? "继续核对复习" : "继续练习")
      : readIssue ? "重读学习项目" : itemKey && state && other.length ? "选择其它项目"
      : due.length ? "选择今日复习" : overview.startLabel;
    function chooseNext() {
      if(unavailable)void open(itemKey);
      else if(ready) { if(pending||historical)overview!.onReview(itemKey);else overview!.onPractice(itemKey); }
      else if(readIssue)void open(itemKey,undefined,readIssue.submission);
      else if(itemKey&&state&&other.length)firstOther.current?.focus();
      else if(due.length)firstDue.current?.focus();
      else overview!.onStart();
    }
    function itemRow(item:LearningItemsDto["items"][number],isDue:boolean,index:number){
      const deadline=reviewDeadline(item.next_review);
      const timing=isDue?"已到期":item.next_review===null?"未安排":deadline===null?"日期待核对":"已安排";
      return <li key={item.item_key}>
        <button ref={index===0?(isDue?firstDue:firstOther):undefined} type="button" aria-pressed={state?.item_key===item.item_key}
          data-learning-item-key={item.item_key} onClick={()=>void open(item.item_key)} disabled={busy}>
          {learningTitle(item.display_title,"学习项目（标题待核对）")}
        </button><small>{timing}</small>
      </li>;
    }
    const know=assessment?.knowledge_id;
    return <section className="learning-path-overview" aria-label="学习路径总览">
      <header className="learning-path-lead">
        <div><p className="learning-path-eyebrow">下一步</p>
          <h3>{ready?readyTitle:picking?"正在核对学习项目":readIssue?"学习项目未能读取":itemKey&&state?"此项目还没有题目":"今天学什么？"}</h3>
          <p>{unavailable?"这版知识暂不可用。学习记录已保留，请重新核对。"
            :historical?"知识已有修订。可以查看原题和当时的答卷。"
            :ready?(pending?"上次提交还待核对，不会重复记录。":draft?"未提交作答已保留，可以接着做。":"题目已读回，先独立作答，再核对原课程依据。")
            :picking?"正在读取所选题目和复习记录。":readIssue?"暂不进入练习，原记录与未提交内容保留。"
            :itemKey&&state?"可以重新选择项目，或从已保存课程建立练习。":"从一份已保存课程开始，也可以先选要复习的项目。"}</p>
        </div>
        {!picking&&<button type="button" className="learning-path-primary" onClick={chooseNext} disabled={busy}>{primary}</button>}
      </header>
      <ol className="learning-path-steps" aria-label="学习流程">
        <li><small>01</small>选材料或课程</li><li><small>02</small>学习课时</li>
        <li aria-current={ready&&!pending&&!unavailable&&!historical?"step":undefined}><small>03</small>独立练习</li><li><small>04</small>复习回源</li>
      </ol>
      {ready && !unavailable && <div className="learning-path-context" aria-label="所选学习项目的相关操作">
        {!pending&&!historical&&<button type="button" onClick={()=>overview.onReview(itemKey)}>查看复习</button>}
        {onReturnCourse&&typeof know==="string"&&courseLearningTarget(itemKey)&&<button type="button"
          onClick={()=>onReturnCourse(itemKey,know,know)}>返回原课程与绑定版本</button>}
      </div>}
      <section className="learning-path-queue" aria-label="今日与其它学习项目">
        <div><h3>今日要复习 <small>{due.length||null}</small></h3>
          {queueStatus==="loading"?<p role="status">正在读取学习队列…</p>:queueStatus==="error"?
            <p role="alert">学习队列读取失败，可在下方工具重试。</p>:due.length?
            <ul>{due.slice(0,3).map((item,i)=>itemRow(item,true,i))}</ul>:<p>当前没有已核实的到期项目。</p>}
          {due.length>3&&<details><summary>其余到期项目（{due.length-3}）</summary><ul>{due.slice(3).map((item,i)=>itemRow(item,true,i+3))}</ul></details>}
        </div>
        <div><h3>其它项目</h3>
          {queueStatus==="ready"&&!other.length?<p>还没有其它学习项目。</p>:other.length?
            <ul>{other.slice(0,3).map((item,i)=>itemRow(item,false,i))}</ul>:null}
          {other.length>3&&<details><summary>更多项目（{other.length-3}）</summary><ul>{other.slice(3).map((item,i)=>itemRow(item,false,i+3))}</ul></details>}
        </div>
      </section>
      <details className="learning-path-tools">
        <summary>学习工具与诊断</summary>
        <button type="button" disabled={queueStatus==="loading"} onClick={()=>void refresh()}>刷新学习队列</button>
        {queueError&&<RawReceiptButton label="学习队列读取失败" payload={queueError.cause}/>}
        {failureDetails&&<RawReceiptButton label="学习操作错误详情" payload={failureDetails.origin}/>}
        {currentItem?.next_review&&reviewDeadline(currentItem.next_review)!==null&&<p>所选项目安排：{nextReviewTime(currentItem.next_review)}</p>}
        <form onSubmit={event=>{event.preventDefault();const key=new FormData(event.currentTarget).get("itemKey");if(typeof key==="string"&&key.trim())void open(key.trim());}}>
          <label>学习项目键 <input name="itemKey" disabled={busy||reviewPending}/></label>
          <button type="submit" disabled={busy||reviewPending}>读取项目</button>
        </form>
        {Object.values(learningDrafts).map(d=><div key={d.assessment_id}><span>未提交作答 · {learningTitle(items.find(i=>i.item_key===d.item_key)?.display_title,"保留的学习项目")}</span>
          <button type="button" disabled={busy} onClick={()=>void open(d.item_key)}>读取草稿题目</button></div>)}
        {pendingReviews.filter(entry=>entry.item_key!==itemKey).map(entry=><button type="button" key={entry.client_event_id} disabled={busy}
          onClick={()=>void open(entry.item_key)}>读取未确认复习请求</button>)}
      </details>
    </section>;
  }
  const queue = <>{!focusMode?<button type="button" className="learning-refresh-queue" onClick={()=>void refresh()}>刷新学习队列</button>:null}
    <ul className="stitch-learning-queue" tabIndex={-1} data-section="review" aria-label="复习队列">{items.map(item=><li key={String(item.item_key)}><button aria-pressed={itemKey===item.item_key} data-learning-item-key={item.item_key} disabled={busy} onClick={()=>void open(item.item_key)}>{learningTitle(item.display_title, "学习项目（标题尚未核对）")}</button> · 下次复习 {nextReviewTime(item.next_review)}</li>)}</ul></>;
  return <section className="stitch-learning-review" data-focus={focusMode} aria-label={expectedJourney?"练习与复习":"学习"}><header className="stitch-learning-review-heading"><div><h2>{expectedJourney||onReturnCourse?"练习与复习":"学习"}</h2></div><button type="button" aria-pressed={focusMode} onClick={()=>{const next=!focusMode;setFocusMode(next);window.dispatchEvent(new CustomEvent("archeaxis-learning-focus",{detail:next}));}}>{focusMode?"退出聚焦模式":"进入聚焦模式"}</button></header>
    {Object.values(learningDrafts).length>0&&<section className="stitch-learning-drafts stitch-learning-glass" aria-label="未提交学习草稿">
      {Object.values(learningDrafts).map((draft,index,list)=><details key={draft.assessment_id} data-assessment-id={draft.assessment_id}>
        <summary>学习草稿 · {learningTitle(items.find(item=>item.item_key===draft.item_key)?.display_title,
          expectedJourney?.item_key===draft.item_key?expectedJourney.display_title:undefined, "学习项目（标题尚未核对）")}
          <small>未提交{list.length>1?` · ${index+1}/${list.length}`:""}</small>
        </summary>
        <label>草稿答案<textarea readOnly rows={2} value={draft.answer}/></label>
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
    {pendingReviews.length>1?<section className="stitch-learning-glass" aria-label="未确认复习请求"><p>有多个未确认的复习请求，请明确选择；其他请求仍保留。</p>{pendingReviews.map(entry=><button key={entry.client_event_id} disabled={busy} onClick={()=>void open(entry.item_key)}>恢复复习请求 {entry.item_key}</button>)}</section>:null}
    <section className="stitch-learning-glass" aria-label="学习项目目录"><header className="stitch-learning-card-heading"><h3>学习队列</h3><span>当前已读 {items.length} 项</span></header>{expectedJourney?<details aria-label="学习队列工具"><summary>学习队列</summary>{queue}</details>:queue}</section>
    <details className="stitch-learning-locator" aria-label="按键定位学习项目"><summary>按学习项目键定位</summary><form onSubmit={event=>{event.preventDefault();void open(itemKey);}}><label>学习项目键 <input value={itemKey} disabled={busy||reviewPending} onChange={event=>{epoch.current+=1;setItemKey(event.target.value);setState(null);setReadIssue(null);setMessage("");setFailureDetails(null);setFailureReason(null);}} /></label><button disabled={!itemKey.trim()||busy} title={!itemKey.trim()?"需要先输入学习项目键":undefined}>读取项目</button></form></details>
    {state?<article className="stitch-learning-assessment stitch-learning-glass">{(()=>{const learner=record(state.learner);const assessment=learner.assessment?record(learner.assessment):null;return <>
      {!expectedJourney?<p aria-label="当前学习项目">{learningTitle(items.find(item=>item.item_key===itemKey)?.display_title, "学习项目（标题尚未核对）")}</p>:null}
      <h3>复习题</h3>
      {onReturnCourse && courseLearningTarget(itemKey) && assessment && typeof assessment.knowledge_id === "string" && assessment.knowledge_id.length > 0 && assessment.knowledge_version === assessment.knowledge_id ? <button type="button" disabled={busy||reviewPending} onClick={()=>onReturnCourse(itemKey, assessment.knowledge_id as string, assessment.knowledge_version as string)}>返回原课程与绑定版本</button> : null}
      {assessment&&typeof assessment.question==="string"?<p className="learning-question">{assessment.question}</p>:<p>暂无题目，请先从知识页创建学习题。</p>}
      <RawReceiptButton label="学习项目与题目版本" category="data" payload={{item_key:state.item_key,...Object.fromEntries(["assessment_id","question_version","knowledge_id","knowledge_version","source_id","anchor_id"].filter(field=>assessment?.[field]!==undefined).map(field=>[field,assessment![field]]))}} />
      <section className="stitch-learning-answer"><h4>先独立作答</h4><label>本次答案 <textarea value={answer} disabled={busy||reviewPending||!assessment||!!working&&!working.server} onChange={event=>edit({answer:event.target.value,checked_correct:null,rating:null})} /></label>
      <button type="button" disabled={busy||!assessment||!answer.trim()} onClick={()=>edit({answer_revealed:true})}>{answerRevealed?"已显示核对内容":"查看答案与核对内容"}</button></section>
      {answerRevealed&&assessment&&typeof assessment.content==="string"?<section className="stitch-learning-revealed" aria-label="答案与核对内容"><h4>答案与核对内容</h4><p>{assessment.content}</p><small>来自本题绑定的知识修订快照</small></section>:null}
      <div className="stitch-learning-review-controls"><fieldset disabled={busy||reviewPending||!answerRevealed}><legend>按答案核对</legend><label><input type="radio" name="learning-correct" checked={checkedCorrect===true} onChange={()=>edit({checked_correct:true})} /> 回答正确</label><label><input type="radio" name="learning-correct" checked={checkedCorrect===false} onChange={()=>edit({checked_correct:false})} /> 回答不正确</label></fieldset>
      <label>学习者自评 <select value={rating} disabled={busy||reviewPending||!answerRevealed} onChange={event=>edit({rating:event.target.value?Number(event.target.value):null})}><option value="">选择本次难度</option><option value="1">忘记</option><option value="2">困难</option><option value="3">一般</option><option value="4">轻松</option></select></label>
      <p>答错选“忘记”，答对按难度自评。</p>
      {rating&&checkedCorrect!==null&&!ratingConsistent?<p role="alert">{checkedCorrect?"答对请选择其他难度。":"答错请选择“忘记”。"}</p>:null}
      <button disabled={busy||!assessment||!answer.trim()||!ratingConsistent} onClick={()=>void review()}>记录复习结果</button></div>
      <RawReceiptButton label="机器能力详细记录" category="runtime" payload={state.machine}/>
    </>})()}<details className="stitch-learning-history" tabIndex={-1} data-section="record" aria-label="复习记录与回执">
      <summary>历史与回执</summary><p>{historySummary(history)}</p>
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
      <RawReceiptButton label="复习历史与提交详情" payload={history} />
    </details></article>:null}
    {message?<p role="status">{message}</p>:null}
    {readIssue?.key===itemKey&&<>
      {readIssue.submission&&<details><summary>本次提交</summary>
        <p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{String(readIssue.submission.body.answer)}</p>
        <small>回执中的复习安排 · {nextReviewTime(readIssue.submission.receipt.next_review)}</small>
      </details>}
      <button type="button" disabled={busy} onClick={()=>void open(itemKey,undefined,readIssue.submission)}>重新读取复习记录</button>
    </>}
    {failureDetails?<RawReceiptButton label="学习操作错误详情" failure={readIssue?.submission?failureDetails.origin:undefined} payload={readIssue?.submission?.receipt??failureDetails.origin}/>:null}
    {failureReason ? <p className="state-reason">{failureReason}</p> : null}
    {discardConfirm.dialog}</section>;
}

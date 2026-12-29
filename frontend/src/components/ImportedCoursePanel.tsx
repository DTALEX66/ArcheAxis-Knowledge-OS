import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { localDateTime } from "../presentation/display";
import { userErrorMessage } from "../presentation/labels";
import { ApiError } from "../api/client";
import { object, pinnedDocument, sameValue } from "../presentation/exchangeProof";
import { createAnswerDraftWrite, readAnswerDraft, writeAnswerDraft,
  type AnswerDraftBasis, type AnswerDraftWrite } from "../presentation/importedCourseAnswerDraft";
import { RawReceiptButton } from "./DiagnosticConsole";
import { AaosButton } from "../design-system/AaosPrimitives";
import { lazy, Suspense, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { DocumentDto, DocumentSummaryDto, DocumentsListDto } from "../api/generated/core-contract";
import { COURSE_IMPORT_MAX_BYTES } from "../adapters/openmaicCourse";
import { localChoiceScore, referenceFeedback, slideText, type CourseImportDraft, type ImportedQuestion, type ImportedTextSlide } from "../presentation/importedCourse";
import { cancelCourseAttempt, courseActivity, courseAnswerValues, freezeCourseAnswer, newCourseAttempt, readCourseHistory,
  resumeCourseAttempt, startCourseAttempt, submitCourseAttempt, type CourseAttempt, type CourseHistoryRow, type MaterialStatus } from "../presentation/importedCourseAttempts";
import { courseNarrations, ImportedCoursePosition, prepareCourseImport, preserveCourseOriginal, reopenCourseImport, saveCourseArchive, saveCourseImport, saveCoursePptx,
  type CourseDocumentPin, type ImportedNarrationPosition, type ImportedSliderPosition, type PreparedCourseImport, type StoredCourseImport } from "../presentation/importedCourseStorage";
import { COURSE_ARCHIVE_MAX_BYTES, isOpenMaicArchive, OPENMAIC_ARCHIVE_ADAPTER, OPENMAIC_MEDIA_ARCHIVE_ADAPTER,
  OPENMAIC_MULTI_NARRATION_ARCHIVE_ADAPTER, OPENMAIC_NARRATION_ARCHIVE_ADAPTER, OPENMAIC_POSTER_ARCHIVE_ADAPTER, OPENMAIC_SLIDER_ARCHIVE_ADAPTER, prepareCourseArchive,
  type CourseArchivePick } from "../presentation/importedCourseArchive";
import { OPENMAIC_PPTX_TEXT_ADAPTER, PPTX_COURSE_MAX_BYTES, isCoursePptx, prepareCoursePptx } from "../presentation/importedCoursePptx";
import { pptxCourseGuide, pptxCoursePageNotice, pptxCourseSizeNotice } from "../presentation/pptxLimits";
import { createEditablePptxCourse, EDITABLE_PPTX_COURSE_TITLE_PREFIX, reopenEditablePptxCourse,
  EDITABLE_PPTX_ATTRIBUTE, readEditablePptxCourse,
  type StoredEditablePptxCourse } from "../presentation/editablePptxCourse";
import { VISUAL_PPTX_ATTRIBUTE } from "../presentation/visualPptxBinding";
import { readVisualPptxCourse, reopenVisualPptxCourse, saveVisualPptxCourse, VISUAL_PPTX_COURSE_TITLE_PREFIX,
  visualImportRefused, visualImportUnavailable,
  type StoredVisualPptxCourse } from "../presentation/visualPptxCourse";
import { VisualPptxCourse } from "./VisualPptxCourse";
import { OpenMaicCourseReview } from "./OpenMaicCourseReview";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { FixedNarrationPlayer, FixedSlideImage, FixedVideoPlayer, type VideoOutcome } from "./FixedSlideMedia";
import { SliderActivity } from "./SliderActivity";
import { initialSliderProgress } from "../presentation/sliderActivity";
import type { SavedSlideMedia } from "../presentation/fixedSlideMedia";
import type { CSSProperties, ReactNode, Ref, RefObject } from "react";
import "./ImportedCoursePanel.css";

const EditablePptxCourseEditor = lazy(() => import("./EditablePptxCourseEditor"));

// Only known local validation hints belong on the lesson surface.
// A service error can share their prefix and still include a path or request data.
const answerHints = new Set([
  "请先填写有效答案。", "短答只能保存一份文字答案。", "请选择有效选项后保存。",
  "这次未提交的作答属于另一恢复代次，不能继续。请保留历史记录并开始新一次作答。",
  "答题草稿所属恢复代次已变化；原输入保留。", "答题草稿回执或版本身份不一致；原输入保留。",
  "答题草稿超限或选项无效；原输入保留。", "答题草稿保存回执或正文不一致；原输入保留。",
  "答题草稿所属工作区或恢复代次已变化；原输入保留。",
  "答题草稿已在其他窗口更新，本次输入保留，请核对后再保存。",
]);
function answerFailureMessage(error: unknown) {
  if (error instanceof Error) {
    if (error.message === "答案超过 Core 限额；未提交。") return "答案过长，未提交。请缩短后再保存。";
    if (answerHints.has(error.message)) return error.message;
  }
  return "作答结果未确认，请先查已保存作答，或用相同请求重试。";
}

const coursewareMismatch = "无法核对所选课件的版本、类型或原件。请返回我的资源查看固定版本。";
function courseFailureMessage(failure: string, pendingSave: boolean) {
  if (failure === coursewareMismatch || failure === visualImportUnavailable || failure === visualImportRefused) return failure;
  if (failure === pptxCourseSizeNotice) return failure;
  if (failure === "PPTX 原件已保全；课程尚未保存。" + pptxCoursePageNotice)
    return "PPTX 原件已保全，课程尚未保存。" + pptxCoursePageNotice;
  if (failure === "文档列表读取失败，请重新浏览已保存文档。" || failure === "课程格式、原件或版本无法核对，已保存内容未替换。") return failure;
  if (failure.startsWith("PPTX 原件已保全；课程尚未保存。")) return "PPTX 原件已保全，课程尚未保存。";
  if (failure.startsWith("原件已保全；课程尚未保存。")) return "原件已保全，课程尚未保存。";
  if (failure.startsWith("原件保全结果尚未确认")) return "原件保全结果未知，课程尚未提交。";
  if (/^(PPTX )?原件已保全；课程保存结果待核对。/.test(failure)) return "原件已保全，课程保存结果待核对。";
  const summary = userErrorMessage(failure);
  return summary !== userErrorMessage(null) ? summary : pendingSave
    ? "课程保存结果待核对，请保留当前选择，重试原保存请求。"
    : "课程暂时无法读取，请核对文件格式。";
}

const feedbackLabels = { invalid_response: "请选择有效选项后核对。", no_reference: "此题未提供可用参考答案，请自行复核。",
  review_required: "短答需要自行复核，不自动判对。", matches_reference: "与课件参考答案一致；不代表掌握，也未记录复习成绩。",
  differs_from_reference: "与课件参考答案不同；请复核原件和解析。" };
function localResult(question: ImportedQuestion, values: string[]) {
  const score = localChoiceScore(question, values);
  return score ? `本地评分 ${score.earned} / ${score.possible} · ${score.correct ? "与课件参考答案一致" : "与课件参考答案不同"}`
    : feedbackLabels[referenceFeedback(question, values)];
}
const materialLabels: Record<MaterialStatus, string> = {
  current: "课件仍是导入时的版本。", historical: "课件是较早的版本，记录不会转到新版本。",
  unavailable: "暂时无法核对课件版本；记录仍按原版本保留。",
};
const HISTORY_BATCH = 12;
type HistoryFilter = "all" | CourseHistoryRow["state"];
const attemptLabels = { pending: "未提交", cancelled: "已取消", submitted: "已提交" } as const;
export function Question({ question, group, stored, order, onDirtyChange, onReview, focusMarker, questionNumber }: { onReview?: () => void; question: ImportedQuestion; group: string; stored?: Pick<StoredCourseImport, "document">; order?: number; onDirtyChange?: (dirty: boolean) => void;
  focusMarker?: Ref<HTMLFieldSetElement>; questionNumber?: number }) {
  const working = useOptionalCoreWorkingState();
  const [selected, setSelected] = useState<string[]>([]), [answer, setAnswer] = useState("");
  const [feedback, setFeedback] = useState<string>();
  const [phase, setPhase] = useState<"idle" | "starting" | "pending" | "submitting" | "saved" | "cancelling" | "cancelled">("idle");
  const [busy, setBusy] = useState(false), [saveMessage, setSaveMessage] = useState(""), [saveError, setSaveError] = useState("");
  const [answerFailure, setAnswerFailure] = useState<{ cause: unknown }>();
  const [savedDraft, setSavedDraft] = useState({ revision: 0, values: [] as string[] });
  const [draftRetry, setDraftRetry] = useState<AnswerDraftWrite>();
  const [history, setHistory] = useState<CourseHistoryRow[] | null>(null), [cursor, setCursor] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("all"), [visibleHistory, setVisibleHistory] = useState(HISTORY_BATCH);
  const attempt = useRef<CourseAttempt>(), lock = useRef(false), epoch = useRef(0), seenCursors = useRef(new Set<string>());
  const dirtyCallback = useRef(onDirtyChange); dirtyCallback.current = onDirtyChange;
  const values = question.type === "short_answer" ? (answer.length ? [answer] : []) : selected;
  const hasDraft = Boolean(draftRetry) || (phase === "idle" && values.length > 0)
    || (phase === "pending" && !sameValue(values, savedDraft.values));
  const restoreEpoch = working?.status === "ready" ? working.server?.restore_epoch : undefined;
  const attemptEpoch = attempt.current?.originRestoreEpoch;
  const staleResume = ["pending", "submitting", "cancelling"].includes(phase)
    && attemptEpoch !== undefined && attemptEpoch !== restoreEpoch;
  const canChooseHistory = !hasDraft && ["idle", "pending", "saved", "cancelled"].includes(phase);
  useEffect(() => { dirtyCallback.current?.(busy || ["starting", "submitting", "cancelling"].includes(phase) || hasDraft); }, [hasDraft, phase, busy]);
  useEffect(() => () => { dirtyCallback.current?.(false); }, []);
  useEffect(() => () => { epoch.current++; }, []);
  async function action(work: (current: () => boolean) => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setSaveMessage(""); setSaveError(""); setAnswerFailure(undefined); const request = epoch.current;
    const current = () => epoch.current === request;
    try { await work(current); }
    catch (error) {
      if (current()) {
        setSaveMessage("");
        setAnswerFailure({ cause: error });
        setSaveError(answerFailureMessage(error));
      }
    }
    finally { lock.current = false; if (current()) setBusy(false); }
  }
  function activeDraftBasis(): AnswerDraftBasis | undefined {
    const view = working?.session.getSnapshot();
    return view?.status === "ready" && view.server ? view.server : undefined;
  }
  function activeRestoreEpoch() { return activeDraftBasis()?.restore_epoch; }
  function writableAttempt() {
    const current = attempt.current;
    if (current?.originRestoreEpoch !== undefined && current.originRestoreEpoch !== activeRestoreEpoch()) {
      setSaveMessage(""); setAnswerFailure(undefined);
      setSaveError("无法核对原作答的恢复状态，请读取已保存作答。");
      return undefined;
    }
    return current;
  }
  function clearHistoryPage() {
    setHistory(null); setCursor(null); seenCursors.current.clear();
    setHistoryFilter("all"); setVisibleHistory(HISTORY_BATCH);
  }
  async function resume(row: CourseHistoryRow) {
    if (!stored || order === undefined || !canChooseHistory || !restoreEpoch || row.originRestoreEpoch !== restoreEpoch) return;
    await action(async current => {
      const activity = await courseActivity(stored.document, order, question);
      const basis = activeDraftBasis();
      const resumed = await resumeCourseAttempt(activity, row, basis?.restore_epoch ?? "");
      if (!current() || !basis) return;
      const draft = await readAnswerDraft(resumed, question, basis);
      if (!current()) return;
      checkDraftBasis(basis);
      attempt.current = resumed;
      const restored = draft.values ?? [];
      setSavedDraft({ revision: draft.revision, values: restored });
      setSelected(question.type === "short_answer" ? [] : restored);
      setAnswer(question.type === "short_answer" ? restored[0] ?? "" : "");
      setFeedback(undefined); setPhase("pending");
      setSaveMessage(draft.values === null ? "已继续原尝试；可填写、保存草稿、提交或取消。" : "已继续原尝试并恢复已保存的答案草稿。");
    });
  }
  async function begin() {
    if (!stored || order === undefined) return;
    await action(async current => {
      if (phase === "idle" || phase === "saved" || phase === "cancelled") attempt.current = undefined;
      if (!attempt.current) {
        const activity = await courseActivity(stored.document, order, question);
        if (!current()) return;
        attempt.current = newCourseAttempt(activity);
      }
      setPhase("starting"); setSaveMessage("正在开始本次作答记录…");
      const active = attempt.current;
      const status = await startCourseAttempt(active, current, restore => {
        if (working) attempt.current = { ...active, originRestoreEpoch: restore };
      });
      if (status) {
        setSavedDraft({ revision: 0, values: [] });
        setPhase("pending"); setSaveMessage(`已开始记录。${materialLabels[status]}`);
      }
    });
  }
  function checkDraftBasis(expected: AnswerDraftBasis) {
    const current = activeDraftBasis();
    if (!current || current.workspace_id !== expected.workspace_id || current.restore_epoch !== expected.restore_epoch)
      throw new Error("答题草稿所属工作区或恢复代次已变化；原输入保留。");
  }
  async function saveAnswerDraft() {
    const active = writableAttempt(), basis = activeDraftBasis();
    if (!active || !basis || phase !== "pending" || !hasDraft) return;
    await action(async current => {
      const request = draftRetry ?? createAnswerDraftWrite(active, question, basis, savedDraft.revision, values);
      if (request.binding.workspace_id !== basis.workspace_id || request.binding.origin_restore_epoch !== basis.restore_epoch)
        throw new Error("答题草稿所属工作区或恢复代次已变化；原输入保留。");
      setDraftRetry(request);
      let receipt;
      try { receipt = await writeAnswerDraft(active, question, basis, request); }
      catch (error) {
        if (!(error instanceof ApiError) || error.status !== 409) throw error;
        const observed = await readAnswerDraft(active, question, basis);
        if (!current()) return;
        checkDraftBasis(basis);
        if (observed.revision <= request.expected_revision) throw error;
        setSavedDraft({ revision: observed.revision, values: observed.values ?? [] });
        setDraftRetry(undefined);
        throw new Error("答题草稿已在其他窗口更新，本次输入保留，请核对后再保存。");
      }
      if (!current()) return;
      checkDraftBasis(basis);
      setSavedDraft({ revision: receipt.revision, values: request.values });
      setDraftRetry(undefined);
      setSaveMessage("答案草稿已保存，重开后可继续。");
    });
  }
  async function submit() {
    const active = writableAttempt();
    if (!active) return;
    await action(async current => {
      attempt.current = freezeCourseAnswer(active, question, question.type === "short_answer" ? [answer] : selected);
      setPhase("submitting"); setSaveMessage("正在保存并核对同一作答…");
      const status = await submitCourseAttempt(attempt.current, current);
      if (status) {
        clearHistoryPage();
        const saved = attempt.current.submission && courseAnswerValues(attempt.current.submission.answer, question);
        setPhase("saved");
        setSaveMessage(`本次作答已保存并读回核对。${saved ? localResult(question, saved).replace(/。$/, "") + "。" : ""}未建立独立掌握。${materialLabels[status]}`);
      }
    });
  }
  async function cancel() {
    const active = writableAttempt();
    if (!active) return;
    await action(async current => {
      setPhase("cancelling"); setSaveMessage("正在核对取消结果…");
      await cancelCourseAttempt(active);
      if (current()) {
        clearHistoryPage(); setDraftRetry(undefined);
        setPhase("cancelled"); setSaveMessage("本次作答已取消，未提交。");
      }
    });
  }
  async function loadHistory(more = false) {
    if (!stored || order === undefined) return;
    await action(async current => {
      const activity = await courseActivity(stored.document, order, question);
      if (!current()) return;
      const next = more ? cursor ?? undefined : undefined;
      if (next && seenCursors.current.has(next)) throw new Error("重复分页");
      const page = await readCourseHistory(activity, next);
      if (!current()) return;
      if (!more) {
        seenCursors.current.clear();
        setHistoryFilter("all"); setVisibleHistory(HISTORY_BATCH);
      }
      if (next) seenCursors.current.add(next);
      setHistory(previous => more ? [...(previous ?? []), ...page.rows] : page.rows);
      setCursor(page.nextCursor);
      setSaveMessage(!more && !page.rows.length ? materialLabels[page.materialStatus] : `已读取本课保存的作答，参考答案待核验。${materialLabels[page.materialStatus]}`);
    });
  }
  function changed() {
    setFeedback(undefined);
    if (phase === "saved" || phase === "cancelled") { attempt.current = undefined; setPhase("idle"); setSaveMessage(""); }
  }
  const inputLocked = busy || Boolean(draftRetry) || staleResume || phase === "submitting" || phase === "cancelling";
  const submitted = phase === "saved" || history?.some(row => row.state === "submitted" && row.answer !== null && courseAnswerValues(row.answer, question));
  // Browsing an already-read list is entirely local. Do not fetch history
  // implicitly, filter away unresolved attempts, or label a partial list as all.
  const filteredHistory = (history ?? []).map((row, index) => ({row,index}))
    .filter(({row}) => historyFilter === "all" || row.state === historyFilter);
  return <fieldset ref={focusMarker} tabIndex={focusMarker ? -1 : undefined} className="course-question">
    <legend>{question.question}</legend>
    {questionNumber !== undefined && <p className="course-question-number" aria-hidden="true">第 {questionNumber} 题</p>}
    {question.type === "short_answer" ? <label>你的回答<textarea disabled={inputLocked} value={answer} onChange={event => { setAnswer(event.target.value); changed(); }} /></label>
      : <div className="course-option-grid" data-compact={Boolean(question.options?.length&&question.options.every(option=>option.label.length<=48))}>{question.options?.map(option => <label key={option.value} className="imported-course-option"><input
        type={question.type === "single" ? "radio" : "checkbox"} name={group} checked={selected.includes(option.value)} disabled={inputLocked}
        onChange={event => { changed(); setSelected(previous => question.type === "single" ? [option.value]
          : event.target.checked ? [...previous, option.value] : previous.filter(v => v !== option.value)); }} />{option.label}</label>)}</div>}
    <div className="course-question-action-row">
    <button type="button" className="course-check-answer" disabled={busy || !values.some(value=>value.trim())}
      onClick={() => setFeedback(feedbackLabels[referenceFeedback(question, values)])}>核对课件参考答案</button>
    {stored && order !== undefined ? <div className="course-answer-actions">
      {phase === "idle" || phase === "saved" || phase === "cancelled" || phase === "starting" ? <button type="button" disabled={busy} onClick={() => void begin()}>
        {phase === "starting" ? "重试开始记录" : phase === "idle" && !history?.some(row => row.state === "pending") ? "开始记录本次作答" : "开始新一次作答"}</button> : null}
      {phase==="idle" && hasDraft && <button type="button" disabled={busy} onClick={()=>{setSelected([]);setAnswer("");changed();}}>清空本次输入</button>}
      {phase === "pending" || phase === "submitting" || phase === "cancelling" ? <>
        {phase === "pending" && working ? <button type="button" disabled={busy || staleResume || !restoreEpoch || !hasDraft} onClick={() => void saveAnswerDraft()}>
          {draftRetry ? "重试保存同一草稿" : "保存答案草稿"}</button> : null}
        <button type="button" className="course-submit-answer" disabled={busy || Boolean(draftRetry) || staleResume || (phase === "cancelling" && !attempt.current?.submission)} onClick={() => void submit()}>
          {phase === "pending" ? "保存作答" : "重试保存同一作答"}</button>
        <button type="button" disabled={busy || staleResume} onClick={() => void cancel()}>{phase === "cancelling" ? "重试取消" : "取消本次"}</button>
      </> : null}
      {staleResume ? <p>无法核对原作答的恢复状态，请读取已保存作答。</p> : null}
      <button type="button" disabled={busy} onClick={() => void loadHistory()}>读取已保存作答</button>
      </div> : null}
    </div>
    {feedback ? <div role="status"><p>{feedback}</p>{feedback!==feedbackLabels.invalid_response && question.hasAnswer !== false && question.answer?.length ? <p>课件参考答案：{question.answer.map(v => question.options?.find(o => o.value === v)?.label ?? v).join("；")}</p> : null}
      {feedback!==feedbackLabels.invalid_response && question.analysis ? <p>课件解析：{question.analysis}</p> : null}</div> : null}
    {stored && order !== undefined ? <div className="imported-course-attempts">
      {saveMessage ? <p role="status">{saveMessage}</p> : null}
      {saveError ? <><p role="alert">{saveError}</p>{answerFailure ? <RawReceiptButton label="课件作答失败" payload={answerFailure.cause}/> : null}</> : null}
      {history ? <div className="course-attempt-history"><p>选择题按原课件在本机计分，未计入复习或掌握。</p>
        {history.length > 0 && <p className="course-list-count" role="status">此题已读取 {history.length} 条作答{cursor ? "，还有记录可读取" : ""}。</p>}
        {(history.length > HISTORY_BATCH || !!cursor) && <label className="course-list-filter">筛选已读取作答
          <select value={historyFilter} onChange={event => { setHistoryFilter(event.target.value as HistoryFilter); setVisibleHistory(HISTORY_BATCH); }}>
            <option value="all">全部已读取记录（{history.length}）</option>
            {Object.entries(attemptLabels).map(([state, label]) => <option key={state} value={state}>{label}（{history.filter(row=>row.state===state).length}）</option>)}
          </select>
        </label>}
        {history.length > HISTORY_BATCH && <p className="course-list-count">
          当前显示 {Math.min(visibleHistory, filteredHistory.length)} / {filteredHistory.length} 条已读取记录
        </p>}
        {!history.length ? saveError ? null : <p>此版本暂无记录，可开始记录本次作答。</p> : !filteredHistory.length ? <p>已读取的记录中没有此状态的作答。</p> : <ul aria-label="已读取的作答记录">{filteredHistory.slice(0, visibleHistory).map(({row,index}) => {
          const values = row.answer === null ? null : courseAnswerValues(row.answer, question);
          const answerText = values?.map(value => question.options?.find(option => option.value === value)?.label ?? value).join("；");
          const active = phase === "pending" && attempt.current?.attemptId === row.attemptId;
          const eligible = restoreEpoch !== undefined && row.originRestoreEpoch === restoreEpoch;
          return <li key={row.attemptId} data-course-attempt-id={row.attemptId}>{row.state === "pending" ? "未提交" : row.state === "cancelled" ? "已取消" : "已提交"}
            {row.state === "pending" ? <>
              <p>第 {index + 1} 条 · {localDateTime(row.createdAt)}</p>
              {eligible ? <button type="button" disabled={busy || !canChooseHistory || active} onClick={() => void resume(row)}>
                {active ? "正在继续此尝试" : "继续此尝试"}</button> : <p>{restoreEpoch === undefined ? "工作区恢复代次尚未确认。" : "此尝试来自较早的恢复代次，仅保留历史。"}</p>}
            </> : null}
            {row.answer !== null ? values ? <>{(answerText?.length ?? 0) > 180
              ? <details className="course-history-answer"><summary>查看完整作答</summary><p>{answerText}</p></details> : <>：{answerText}</>}
              <p>{localResult(question, values)}{row.selfReport && " · 自报"}{row.rating && ` · 自评 ${row.rating}`}</p></>
              : "；此记录格式无法由本课程读取，原记录仍保留。" : null}</li>;
        })}</ul>}
        {history.some(row => row.state === "pending") ? <RawReceiptButton label="课件作答记录标识" category="data" payload={history.map((row, index) => ({ row: index + 1, attempt_id: row.attemptId, state: row.state }))}/> : null}
        <div className="course-list-actions">
          {visibleHistory < filteredHistory.length && <AaosButton variant="secondary" disabled={busy} onClick={() => setVisibleHistory(previous => previous + HISTORY_BATCH)}>显示更多已读取作答</AaosButton>}
          {cursor ? <AaosButton variant="secondary" disabled={busy} onClick={() => void loadHistory(true)}>读取更多作答</AaosButton> : null}
        </div></div> : null}
      {submitted && onReview && <button type="button" disabled={busy || !canChooseHistory} onClick={onReview}>用学伴复习这道题</button>}
    </div> : null}
  </fieldset>;
}
function SceneNarration({ segments, current, resumeAtMs, playerRef, disabled, onChange }: {
  segments: ReturnType<typeof courseNarrations>; current: number; resumeAtMs: number;
  playerRef: RefObject<HTMLAudioElement>; disabled: boolean; onChange: (index: number) => void;
}) {
  const segment = segments[current];
  return <>
    {segments.length > 1 ? <label>讲解片段<select value={current} disabled={disabled} onChange={event => onChange(Number(event.target.value))}>
      {segments.map(({actionId}, index) => <option key={actionId} value={index}>第 {index + 1} 段</option>)}
    </select></label> : null}
    <FixedNarrationPlayer key={segment.actionId} source={segment.audio} text={segment.text} playerRef={playerRef} resumeAtMs={resumeAtMs}
      mime={segment.memberPath.endsWith(".mp3") ? "audio/mpeg" : "audio/wav"} />
  </>;
}

export function CoursePreview({ course, identity, stored, onDirtyChange, resume, workbench = false }: { resume?:CourseDocumentPin; course: CourseImportDraft; identity: string; stored?: StoredCourseImport; onDirtyChange: (dirty:boolean)=>void; workbench?: boolean }) {
  if (course.scenes.length > 1 || course.scenes.some(scene => scene.kind)) return <CoursePlayer resume={resume} course={course} identity={identity} stored={stored} onDirtyChange={onDirtyChange} workbench={workbench} />;
  const title=<><h4>{course.title}</h4><p>外部课程 · 来源与参考答案未核验 · 不记录掌握或复习成绩</p></>;
  const notes=<details className="course-original-info"><summary>转换与呈现说明</summary><ul>{course.report.map(item => <li key={item}>{item}</li>)}</ul></details>;
  const content=[...course.scenes].sort((a, b) => a.order - b.order).map(scene => <section key={scene.order}><h5>{scene.title}</h5>
      {scene.questions.map(q => <Question key={`${identity}:${scene.order}:${q.id}`} group={`${identity}:${scene.order}:${q.id}`} question={q} />)}</section>);
  return workbench ? <article className="imported-course-player" aria-label="外部课程候选预览" data-course-workbench>
    <header className="course-player-head"><div>{title}</div></header>
    <div className="course-player-body">
      <div className="course-player-main" role="region" aria-label="当前课时内容" tabIndex={0}>{content}</div>
      <aside className="course-player-side" aria-label="课件说明" tabIndex={0}>{notes}</aside>
    </div>
  </article> : <article aria-label="外部课程候选预览">{title}{notes}{content}</article>;
}
type CourseSlideMedia = SavedSlideMedia & { index: number };
type CourseSceneMedia = { placements: CourseSlideMedia[]; videoActions: string[] };
export function TextSlide({ slide, focusElement, media = [], player, reflow }: {
  slide: ImportedTextSlide; focusElement?: string; media?: readonly CourseSlideMedia[];
  player?: { id: string; element: ReactNode };
  reflow?: boolean;
}) {
  const background = slide.background as Record<string, unknown> | undefined;
  const backgroundColor = typeof background?.color === "string" ? background.color : String(slide.theme.backgroundColor);
  const height = slide.viewportSize * slide.viewportRatio;
  const geometry = (element: Pick<SavedSlideMedia, "left" | "top" | "width" | "height" | "rotate">) => ({
      left: `${element.left / slide.viewportSize * 100}%`, top: `${element.top / height * 100}%`,
      width: `${element.width / slide.viewportSize * 100}%`, height: `${element.height / height * 100}%`,
      transform: `rotate(${element.rotate}deg)`,
  });
  // Retain the column of each comparison point. The narrow grid lets rows
  // grow with their text instead of giving every box a separate scrollbar.
  const flow = reflow && !media.length && slide.elements.every(element => element.rotate === 0);
  const column = (x: number) => Math.max(1, Math.min(101, 1 + Math.round(100 * x / slide.viewportSize)));
  const elements = slide.elements.map(element => <div key={element.id} className="imported-course-slide-text" data-focused={element.id === focusElement ? "true" : undefined} style={{
      gridColumn: flow ? `${Math.min(100,column(element.left))} / ${column(element.left+element.width)}` : undefined,
      ...geometry(element), ...(flow ? { width: `var(--course-reflow-width, ${geometry(element).width})`, height: `var(--course-reflow-height, ${geometry(element).height})` } : {}), color: element.defaultColor,
      outline: element.id === focusElement ? "3px solid currentColor" : undefined,
    }}>{slideText(element.content)}</div>);
  for (const item of media) {
    elements.splice(item.index, 0, item.type === "image"
      ? <FixedSlideImage key={item.id} image={item} style={geometry(item)} />
      : <div key={item.id} style={{ ...geometry(item), position: "absolute" }}>
        {player?.id === item.id ? player.element : <span>课件中的本地视频</span>}
      </div>);
  }
  return <div className="imported-course-slide" data-reflow={flow || undefined} aria-label={media.length ? "静态幻灯片" : "文本幻灯片"}
    style={{ aspectRatio: flow ? `var(--course-reflow-aspect, ${1 / slide.viewportRatio})` : `${1 / slide.viewportRatio}`, backgroundColor, "--course-slide-ratio":1 / slide.viewportRatio } as CSSProperties}>
    {elements}
  </div>;
}

function ArchiveMediaSlide({ slide, media, disabled }: { slide: ImportedTextSlide; media: CourseSceneMedia; disabled: boolean }) {
  const [step, setStep] = useState(0);
  const [outcome, setOutcome] = useState<VideoOutcome>();
  const order = [...media.videoActions, ...media.placements.filter(p => p.type === "video" && !media.videoActions.includes(p.id)).map(p => p.id)];
  const video = media.placements.find(p => p.id === order[step] && p.type === "video");
  const renderSlide = (element?: ReactNode) => <TextSlide slide={slide} media={media.placements}
    player={video && element ? { id: video.id, element } : undefined} />;
  return <>
    {video && outcome !== "skipped"
      ? <FixedVideoPlayer key={step} media={video} playback={{ outcome, disabled, finish: setOutcome }} renderSlide={renderSlide} />
      : renderSlide()}
    {outcome && <p role="status">{outcome === "ended" ? "本地视频已播放完毕。" : "本次视频未完成播放。"}</p>}
    {outcome && step + 1 < order.length ? <button type="button" disabled={disabled} onClick={() => {
      setOutcome(undefined); setStep(step + 1);
    }}>下一段视频</button> : null}
  </>;
}

/** Use local plaintext and verified archive media in the existing course player. */
const COURSE_DIRECTORY_BATCH = 12;
const sceneQuestionKey = (order: number, questionId: string) => JSON.stringify([order, questionId]);
function CoursePlayer({ course, identity, stored, onDirtyChange, resume, workbench = false }: { resume?:CourseDocumentPin; course: CourseImportDraft; identity: string; stored?: StoredCourseImport; onDirtyChange: (dirty:boolean)=>void; workbench?: boolean }) {
  const [current, setCurrent] = useState(0);
  const [fitSlide, setFitSlide] = useState(true);
  const [check, recheck] = useState(0);
  const [positionBusy,setPositionBusy]=useState(false),[positionReady,setPositionReady]=useState(false);
  const directory = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(()=>{
    const details=directory.current;
    const container=details?.closest(workbench ? ".imported-course-player" : ".learning-saved-course");
    if(!details || !container) return;
    // Apply the correct first frame, then observe the available width instead
    // of resetting the user's choice on every resize or scene change.
    let wide=container.getBoundingClientRect().width>=720;
    details.open=wide;
    if(typeof ResizeObserver==="undefined")return;
    const observer=new ResizeObserver(([entry])=>{
      const next=entry.contentRect.width>=720;
      if(entry.contentRect.width>0 && next!==wide) {details.open=next;wide=next;}
    });
    observer.observe(container);
    return ()=>observer.disconnect();
  },[stored,positionReady,workbench]);
  const [openedPin, setOpenedPin] = useState<CourseDocumentPin>();
  const [positionMessage,setPositionMessage]=useState(""),[positionError,setPositionError]=useState("");
  const retryPin=useRef<CourseDocumentPin>();
  const retryPosition=useRef<HTMLButtonElement>(null);
  const restoredScene=useRef<HTMLHeadingElement>(null);
  const [reviewJump, setReviewJump] = useState(0);
  const questionMarkers = useRef(new Map<string, HTMLFieldSetElement>());
  const jumpQuestion = useRef<string>();
  useLayoutEffect(() => {
    if (reviewJump > 0) {
      const marker = jumpQuestion.current ? questionMarkers.current.get(jumpQuestion.current) : undefined;
      const destination = marker ?? restoredScene.current;
      destination?.focus();
      destination?.scrollIntoView?.({block:"nearest",inline:"nearest"});
      jumpQuestion.current = undefined;
    }
  }, [reviewJump]);
  useLayoutEffect(()=>{
    if(!retryPin.current || positionBusy)return;
    const target=openedPin===resume ? restoredScene.current : retryPosition.current;
    if(retryPin.current===resume && target && document.activeElement===document.body && !target.closest("[hidden],[inert]")){
      target.focus();
    }
    retryPin.current=undefined;
  },[resume,openedPin,positionBusy,positionError]);
  const [sliderProgress, setSliderProgress] = useState<readonly ImportedSliderPosition[]>([]);
  const [narrationProgress, setNarrationProgress] = useState<ImportedNarrationPosition | null>(null);
  const [narrationRead, setNarrationRead] = useState(0);
  const narrationAudio = useRef<HTMLAudioElement>(null);
  // Last visited segment first within each scene. Only the explicitly saved
  // current segment goes to the versioned Core position document.
  const visits = useRef(new Map<number, ImportedNarrationPosition[]>());
  const position=useRef<ImportedCoursePosition|null>(null),positionEpoch=useRef(0),positionLock=useRef(false);
  const dirtyQuestions = useRef(new Set<string>());
  const working=useOptionalCoreWorkingState();
  const {workspace_id:workspaceId,restore_epoch:restoreEpoch,recovery_requires_confirmation:recoveryRequired}=working?.server??{};
  const scenes = [...course.scenes].sort((a, b) => a.order - b.order);
  const [directoryPage, setDirectoryPage] = useState(0);
  useLayoutEffect(() => { setDirectoryPage(Math.floor(current / COURSE_DIRECTORY_BATCH)); }, [current, identity, scenes.length, stored?.document.version]);
  const scopeCurrent = () => {
    const latest = working?.session?.getSnapshot();
    return latest?.status === "ready" && latest.server?.workspace_id === workspaceId
      && latest.server?.restore_epoch === restoreEpoch && latest.server?.recovery_requires_confirmation === false;
  };
  const origin = stored?.course.provenance;
  const mediaByOrder = useMemo(() => {
    const result = new Map<number, CourseSceneMedia>();
    if (origin?.adapter === OPENMAIC_ARCHIVE_ADAPTER) {
      result.set(course.scenes[0].order, { videoActions: [],
        placements: [{ ...origin.archive.image, type: "image", source: origin.archive.media }] });
    } else if (origin?.adapter === OPENMAIC_MEDIA_ARCHIVE_ADAPTER || origin?.adapter === OPENMAIC_SLIDER_ARCHIVE_ADAPTER
      || origin?.adapter === OPENMAIC_POSTER_ARCHIVE_ADAPTER || origin?.adapter === OPENMAIC_NARRATION_ARCHIVE_ADAPTER || origin?.adapter === OPENMAIC_MULTI_NARRATION_ARCHIVE_ADAPTER) {
      const sources = new Map(origin.archive.media.map(member => [member.member, member]));
      for (const { order, placements, videoActions } of origin.archive.scenes) {
        result.set(order, { videoActions, placements: placements.map(({ memberPath, posterMemberPath, ...placement }) => {
          const source = sources.get(memberPath);
          const poster = posterMemberPath ? sources.get(posterMemberPath) : undefined;
          if (!source || (posterMemberPath && !poster)) throw new Error("课包的固定素材来源缺失。");
          return { ...placement, source, ...(poster ? { poster } : {}) };
        }) });
      }
    }
    return result;
  }, [course, origin]);
  const narrations = stored ? courseNarrations(stored.course) : [];
  const sceneNarrations = narrations.filter(row => row.order === scenes[current]?.order);
  const activeNarrationIndex = Math.max(0, sceneNarrations.findIndex(row => row.order === narrationProgress?.scene_order
    && row.actionId === narrationProgress.action_id && row.audio.sha256 === narrationProgress.audio_sha256));
  const activeNarration = sceneNarrations[activeNarrationIndex];
  const activeOffset = activeNarration && activeNarration.order === narrationProgress?.scene_order
    && activeNarration.actionId === narrationProgress.action_id && activeNarration.audio.sha256 === narrationProgress.audio_sha256
    ? narrationProgress.offset_ms : 0;
  function captureNarration(): ImportedNarrationPosition | null {
    if (!activeNarration) return null;
    const player = narrationAudio.current;
    // A quick second jump can happen before the verified audio has loaded.
    const offset = player && player.readyState >= HTMLMediaElement.HAVE_METADATA && Number.isFinite(player.currentTime)
      ? Math.max(0, Math.min(Math.floor(player.currentTime * 1000), Math.floor(activeNarration.durationSeconds * 1000)))
      : activeOffset;
    return { scene_order: activeNarration.order, action_id: activeNarration.actionId,
      audio_sha256: activeNarration.audio.sha256, offset_ms: offset };
  }
  function visit(index:number, segment?:typeof activeNarration) {
    if (positionLock.current || !scenes[index] || (index === current && !segment)) return;
    const leaving = captureNarration();
    if (leaving) {
      const previous = visits.current.get(leaving.scene_order) ?? [];
      visits.current.set(leaving.scene_order, [leaving, ...previous.filter(row => row.action_id !== leaving.action_id)]);
    }
    const recalled = visits.current.get(scenes[index].order)?.find(row => !segment ||
      (row.action_id === segment.actionId && row.audio_sha256 === segment.audio.sha256));
    setNarrationProgress(recalled ?? (segment ? { scene_order: segment.order, action_id: segment.actionId,
      audio_sha256: segment.audio.sha256, offset_ms: 0 } : null));
    setPositionMessage("");
    setCurrent(index);
  }
  function jumpToLesson(order: number, questionId?: string) {
    const index = scenes.findIndex(scene => scene.order === order);
    if (index < 0 || positionLock.current || (questionId !== undefined && !scenes[index].questions.some(question=>question.id===questionId))) return;
    jumpQuestion.current = questionId === undefined ? undefined : sceneQuestionKey(order, questionId);
    visit(index);
    setReviewJump(value => value + 1);
  }
  const sliders = origin?.adapter === OPENMAIC_SLIDER_ARCHIVE_ADAPTER ? origin.archive.sliders : [];
  useEffect(()=>{
    const epoch=++positionEpoch.current;
    setOpenedPin(undefined);
    visits.current.clear();
    position.current=null;positionLock.current=false;
    setCurrent(0);setPositionReady(false);setPositionBusy(false);setPositionError("");setPositionMessage("");setSliderProgress([]);setNarrationProgress(null);
    if (!stored || !workspaceId || recoveryRequired) return;
    positionLock.current=true;setPositionBusy(true);
    void (async()=>{
      try {
        const record=await ImportedCoursePosition.open(stored,workspaceId);
        if(epoch!==positionEpoch.current)return;
        position.current=record;
        const order=await record.read(resume);
        if(epoch!==positionEpoch.current)return;
        setOpenedPin(resume);
        setCurrent(scenes.findIndex(scene=>scene.order===order));setPositionReady(true);setSliderProgress(record.sliderProgress);
        setNarrationProgress(record.narrationProgress);setNarrationRead(value=>value+1);
      } catch {
        if(epoch===positionEpoch.current)setPositionError("已保存位置暂时无法核对，可继续阅读，请重读位置后再保存。");
      } finally {
        if(epoch===positionEpoch.current){positionLock.current=false;setPositionBusy(false);}
      }
    })();
    return()=>{positionEpoch.current++;};
  },[stored,workspaceId,restoreEpoch,recoveryRequired,resume,check]);
  async function updatePosition(save:boolean){
    const record=position.current;
    if (!record || positionLock.current || !working?.server || recoveryRequired
      || (save && (working.status!=="ready" || !positionReady || record.unresolved))) return;
    const epoch=positionEpoch.current;
    positionLock.current=true;setPositionBusy(true);setPositionMessage("");setPositionError("");
    try {
      const order=await (save?record.save(scenes[current].order,sliderProgress,captureNarration()):record.read());
      if(epoch!==positionEpoch.current)return;
      setCurrent(scenes.findIndex(scene=>scene.order===order));setPositionReady(true);setSliderProgress(record.sliderProgress);
      setNarrationProgress(record.narrationProgress);
      if (!save) { visits.current.clear(); setNarrationRead(value=>value+1); }
      setPositionMessage(save?"课程位置已保存并读回。":"已读取保存的课程位置。");
    } catch {
      if(epoch===positionEpoch.current){
        setPositionReady(false);
        setPositionError("位置未确认，当前场景保留，请重新读取后再保存。");
      }
    } finally {
      if(epoch===positionEpoch.current){positionLock.current=false;setPositionBusy(false);}
    }
  }
  if (resume && openedPin!==resume) return positionError || !workspaceId || recoveryRequired
    ? <div><p role="alert">原课时位置无法确认，已保留原记录。</p>
      <button type="button" ref={retryPosition} disabled={positionBusy || !workspaceId || recoveryRequired} onClick={event=>{
        retryPin.current=document.activeElement===event.currentTarget ? resume : undefined;
        recheck(value => value + 1);
      }}>重新核对</button></div>
    : <p role="status">正在核对上次保存的课时…</p>;
  const title=<><h4>{course.title}</h4>
    <p>外部课程 · 来源与参考答案未核验 · {stored ? "可记录作答，不记录掌握" : "预览作答暂不保存，也不记录掌握"}</p></>;
  // Only bounded static text/image slides are fitted. Interactive questions,
  // video/narration and the original non-workbench views remain unchanged.
  const staticFit = workbench && scenes[current]?.kind === "slide" && !!scenes[current].slide && !sceneNarrations.length
    && !mediaByOrder.get(scenes[current].order)?.placements.some(item=>item.type === "video")
    && typeof CSS !== "undefined" && typeof CSS.supports === "function"
    && CSS.supports("container-type","size") && CSS.supports("width","1cqh");
  const navigation=<nav aria-label="课程场景"><button type="button" disabled={positionBusy || current === 0} onClick={() => visit(current - 1)}>上一节</button>
      <span aria-live="polite">第 {current + 1} / {scenes.length} 节</span>
      <button type="button" disabled={positionBusy || current === scenes.length - 1} onClick={() => visit(current + 1)}>下一节</button>
      {stored?<button type="button" disabled={positionBusy || !positionReady || working?.status!=="ready" || recoveryRequired} onClick={()=>void updatePosition(true)}>保存课程位置</button>:null}
      {staticFit&&<AaosButton type="button" variant="secondary" data-course-fit-toggle onClick={()=>setFitSlide(value=>!value)}>{fitSlide?"放大课件":"适应窗口"}</AaosButton>}
    </nav>;
  const boundedDirectory = workbench && scenes.length > COURSE_DIRECTORY_BATCH;
  const directoryStart = boundedDirectory ? directoryPage * COURSE_DIRECTORY_BATCH : 0;
  const displayedScenes = boundedDirectory ? scenes.slice(directoryStart, directoryStart + COURSE_DIRECTORY_BATCH) : scenes;
  const sceneDirectory=scenes.length > 1 && <details className="learning-scene-directory" ref={directory}><summary>课时目录</summary>
      {boundedDirectory && <div className="course-directory-actions">
        <p className="course-list-count">显示第 {directoryStart + 1}–{directoryStart + displayedScenes.length} 节，共 {scenes.length} 节</p>
        <div className="course-list-actions">
          <AaosButton variant="secondary" disabled={directoryPage === 0} onClick={()=>setDirectoryPage(page=>page-1)}>上一组课时</AaosButton>
          <AaosButton variant="secondary" disabled={directoryStart + displayedScenes.length >= scenes.length}
            onClick={()=>setDirectoryPage(page=>page+1)}>下一组课时</AaosButton>
          <AaosButton variant="secondary" disabled={directoryPage === Math.floor(current / COURSE_DIRECTORY_BATCH)}
            onClick={()=>setDirectoryPage(Math.floor(current / COURSE_DIRECTORY_BATCH))}>定位当前课时</AaosButton>
        </div>
      </div>}
      <ol start={directoryStart + 1}>{displayedScenes.map((scene,offset) => <li key={scene.order}>
        <button type="button" aria-current={directoryStart + offset === current ? "step" : undefined}
          disabled={positionBusy} onClick={()=>workbench?jumpToLesson(scene.order):visit(directoryStart + offset)}>{scene.title}</button>
      </li>)}</ol></details>;
  const positionStatus=<>{positionMessage?<p role="status">{positionMessage}</p>:null}
    {positionError&&<p role="alert">{positionError} {position.current&&<button type="button" disabled={positionBusy||recoveryRequired} onClick={()=>void updatePosition(false)}>重新读取课程位置</button>}</p>}</>;
  const sceneContent=scenes.map((scene, index) => {
      const media = mediaByOrder.get(scene.order);
      const slider = sliders.find(item => item.order === scene.order);
      return <section key={scene.order} hidden={index !== current}>
        <h5 ref={index===current ? restoredScene : undefined} tabIndex={-1}>{scene.title}</h5>
        {scene.kind === "slide" && scene.slide && index === current
          ? media ? <ArchiveMediaSlide slide={scene.slide} media={media} disabled={positionBusy} />
            : <TextSlide slide={scene.slide} /> : null}
        {sceneNarrations.length && index === current
          ? <SceneNarration key={JSON.stringify([workspaceId, restoreEpoch, recoveryRequired, stored?.document.document_id,
              stored?.document.version, stored?.document.content_sha256, narrationRead])} segments={sceneNarrations} current={activeNarrationIndex}
            resumeAtMs={activeOffset} playerRef={narrationAudio} disabled={positionBusy}
            onChange={segmentIndex => {
              const segment = sceneNarrations[segmentIndex];
              if (segment) visit(current, segment);
            }} /> : null}
        {scene.kind === "interactive" && slider && index === current ? <SliderActivity
          slider={slider}
          progress={sliderProgress.find(item => item.scene_order === scene.order) ?? initialSliderProgress(slider)}
          disabled={positionBusy || Boolean(position.current?.unresolved)}
          onChange={next => setSliderProgress(previous => [
            ...previous.filter(item => item.scene_order !== scene.order),
            { ...next, scene_order: scene.order, html_sha256: slider.htmlSha256 },
          ])}
        /> : null}
        {(scene.kind === "quiz" || !scene.kind) && workbench && index === current && scene.questions.length > 1 &&
          <label className="course-list-filter course-question-directory">本节题目 · {scene.questions.length} 题
            <select value="" disabled={positionBusy} onChange={event=>{
              const questionIndex=Number(event.target.value);
              if(event.target.value !== "" && Number.isInteger(questionIndex) && scene.questions[questionIndex])
                jumpToLesson(scene.order,scene.questions[questionIndex].id);
            }}>
              <option value="" disabled>选择要定位的题目</option>
              {scene.questions.map((question, questionIndex)=><option key={question.id} value={questionIndex}>
                第 {questionIndex+1} 题 · {question.question}
              </option>)}
            </select>
          </label>}
        {scene.kind === "quiz" || !scene.kind ? scene.questions.map((q, questionIndex) => {
          const key = `${identity}:${scene.order}:${q.id}`;
          return <Question key={key} group={key} question={q} stored={stored} order={scene.order}
            questionNumber={workbench && scene.questions.length > 1 ? questionIndex+1 : undefined}
            focusMarker={marker=>{
              const id=sceneQuestionKey(scene.order,q.id);
              if(marker)questionMarkers.current.set(id,marker);
              else questionMarkers.current.delete(id);
            }}
            onDirtyChange={stored ? value => {
              if (value) dirtyQuestions.current.add(key); else dirtyQuestions.current.delete(key);
              onDirtyChange(dirtyQuestions.current.size > 0);
            } : undefined} />;
        }) : null}
      </section>;
    });
  const review=stored && workspaceId && restoreEpoch && current === scenes.length - 1 &&
      <OpenMaicCourseReview key={JSON.stringify([workspaceId, restoreEpoch, stored.document.document_id,
        stored.document.version, stored.document.content_sha256])} document={stored.document} course={course}
        disabled={positionBusy || !scopeCurrent()} current={scopeCurrent}
        onJump={jumpToLesson} />;
  const notes=<details className="course-original-info"><summary>转换与呈现说明</summary>
      {stored&&!positionError&&<button type="button" disabled={positionBusy || !position.current || recoveryRequired} onClick={()=>void updatePosition(false)}>重新读取课程位置</button>}
      <ul>{course.report.map(item => <li key={item}>{item}</li>)}</ul>
    </details>;
  if (!workbench) return <article aria-label="外部课程候选预览">{title}{navigation}{sceneDirectory}{positionStatus}{sceneContent}{review}{notes}</article>;
  return <article className="imported-course-player" aria-label="外部课程候选预览" data-course-workbench>
    <header className="course-player-head"><div>{title}</div>{navigation}</header>
    <div className="course-player-body">
      <div className="course-player-main" data-slide-fit={staticFit ? (fitSlide ? "window" : "width") : undefined} role="region" aria-label="当前课时内容" tabIndex={0}>
        {positionStatus}{sceneContent}
      </div>
      <aside className="course-player-side" aria-label="课时目录与复盘" tabIndex={0}>
        {review}{sceneDirectory}{notes}
      </aside>
    </div>
  </article>;
}

// Both PPTX kinds share a directory category. Verify the exact current body
// once, then pass that same body to the matching source/parent verifier.
async function readFixedCourseware(pin:DocumentSummaryDto) {
  const {document_id}=pin;
  const document=pinnedDocument(await coreCommand<DocumentDto>("document_get",{document_id}),document_id);
  if(document.version!==pin.version || document.content_sha256!==pin.content_sha256 ||
    document.source_id!==pin.source_id || document.source_revision!==pin.source_revision)throw Error();
  const attrs=object(object(document.editor_json).attrs);
  const visual=Object.hasOwn(attrs,VISUAL_PPTX_ATTRIBUTE),editable=Object.hasOwn(attrs,EDITABLE_PPTX_ATTRIBUTE);
  if(visual===editable)throw Error();
  return visual ? {kind:"visual" as const, saved:await readVisualPptxCourse(document,document_id)}
    : {kind:"editable" as const, saved:await readEditablePptxCourse(document,document_id)};
}

/** Optional content adapter UI, mounted by the existing learning space; no new product shell. */
export function ImportedCoursePanel({ workbench = false, onDirtyChange, fixedCourseware }: {
  workbench?: boolean; onDirtyChange?: (dirty:boolean)=>void; fixedCourseware?:DocumentSummaryDto;
} = {}) {
  const [prepared, setPrepared] = useState<PreparedCourseImport>();
  const [binary, setBinary] = useState<{ kind: "archive" | "pptx"; pick: CourseArchivePick }>();
  const [stored, setStored] = useState<StoredCourseImport>();
  const [editable, setEditable] = useState<StoredEditablePptxCourse>();
  const [visual, setVisual] = useState<StoredVisualPptxCourse>();
  const [unsupported, setUnsupported] = useState<{ bytes: Uint8Array; fileName: string }>();
  const [busy, setBusy] = useState(false), [attempted, setAttempted] = useState(false);
  const [answersDirty, setAnswersDirty] = useState(false);
  const dirtyOwner = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const fileHelpId = useId();
  const [message, setMessage] = useState(""), [failure, setFailure] = useState("");
  const [importFailure, setImportFailure] = useState<{ cause: unknown }>();
  const [preservedSource, setPreservedSource] = useState<string>();
  const [rows, setRows] = useState<DocumentSummaryDto[]>([]), [cursor, setCursor] = useState<string | null>(null), [listed, setListed] = useState(false);
  const locked = useRef(false), epoch = useRef(0), seenCursors = useRef(new Set<string>());
  useEffect(() => () => { epoch.current++; }, []);
  useEffect(() => { window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", {detail:{owner:dirtyOwner,dirty:answersDirty}})); }, [dirtyOwner,answersDirty]);
  useEffect(() => () => { window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", {detail:{owner:dirtyOwner,dirty:false}})); }, [dirtyOwner]);
  useEffect(() => { onDirtyChange?.(answersDirty); return () => onDirtyChange?.(false); }, [onDirtyChange, answersDirty]);
  async function action(work: (current: () => boolean) => Promise<void>) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setFailure(""); setMessage(""); const request = epoch.current;
    setImportFailure(undefined); setPreservedSource(undefined);
    try { await work(() => request === epoch.current); }
    catch (error) {
      if (request === epoch.current) {
        setMessage("");
        setImportFailure({ cause: error instanceof Error && error.cause != null ? error.cause : error });
        setFailure(error instanceof Error && error.message ? error.message : "操作未完成，请保留文件后重试。");
      }
    }
    finally { locked.current = false; if (request === epoch.current) setBusy(false); }
  }
  async function select(file: File) {
    await action(async current => {
      setPrepared(undefined); setBinary(undefined); setStored(undefined); setVisual(undefined); setUnsupported(undefined); setAttempted(false);
      const zipped = isOpenMaicArchive(file.name);
      const pptx = isCoursePptx(file.name);
      const limit = zipped ? COURSE_ARCHIVE_MAX_BYTES : pptx ? PPTX_COURSE_MAX_BYTES : COURSE_IMPORT_MAX_BYTES;
      if (pptx && file.size > limit) throw new Error(pptxCourseSizeNotice);
      if (file.size > limit)
        throw new Error(`文件超过 ${limit >= 1024 ** 2 ? limit / 1024 ** 2 + " MiB" : limit / 1024 + " KiB"}，未读取或截断。`);
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (zipped || pptx) {
        const pick = await (zipped ? prepareCourseArchive : prepareCoursePptx)(bytes, file.name);
        if (current()) {
          setBinary({ kind: zipped ? "archive" : "pptx", pick });
          setMessage(zipped ? "已选择本地课包，确认后在本机读取。"
            : "已选择 PowerPoint，可生成文本课件或保留位置和表格的视觉课件。" + pptxCourseGuide);
        }
        return;
      }
      let selected: PreparedCourseImport;
      try { selected = await prepareCourseImport(bytes, file.name); }
      catch (error) { if (current() && bytes.length) setUnsupported({ bytes: bytes.slice(), fileName: file.name }); throw error; }
      if (current()) { setPrepared(selected); setMessage("预览尚未保全或保存，请核对后确认。"); }
    });
  }
  async function preserveOriginal() {
    if (!unsupported) return;
    await action(async current => {
      const receipt = await preserveCourseOriginal(unsupported.bytes, unsupported.fileName);
      if (current()) { setUnsupported(undefined); setPreservedSource(receipt.sourceId); setMessage("原件已保全并读回核对，未创建课程或执行不支持的内容。"); }
    });
  }
  async function save() {
    if (!prepared && !binary) return;
    await action(async current => {
      setAttempted(true);
      const checkpoint = (phase: "original_confirmed" | "document_submitted") => {
        if (current()) setMessage(phase === "original_confirmed" ? "原件已保全，正在保存课程候选…" : "课程保存已提交，正在核对结果…");
      };
      const saved = binary
        ? await (binary.kind === "pptx" ? saveCoursePptx(binary.pick, checkpoint) : saveCourseArchive(binary.pick))
        : await saveCourseImport(prepared!, checkpoint);
      if (current()) { setStored(saved); setPrepared(undefined); setBinary(undefined); setMessage("候选已保存并读回核对；内容与参考答案仍待复核。"); }
    });
  }
  async function list(more = false) {
    await action(async current => {
      const next = more ? cursor : null;
      if (next && seenCursors.current.has(next)) throw new Error("分页已重复；请从首页刷新文档列表。");
      let page: DocumentsListDto;
      try { page = await coreCommand<DocumentsListDto>("documents_list", next ? { cursor: next } : {}); }
      catch (cause) { if (current() && !more) setListed(false); throw new Error("文档列表读取失败，请重新浏览已保存文档。", { cause }); }
      if (!Array.isArray(page.documents) || !(page.next_cursor === null || typeof page.next_cursor === "string")
        || page.documents.some(row => typeof row.document_id !== "string" || !row.document_id || typeof row.title !== "string")) throw new Error("文档列表格式无法核对。");
      if (current()) {
        if (!more) seenCursors.current.clear();
        if (next) seenCursors.current.add(next);
        setRows(previous => more ? [...previous, ...page.documents.filter(row => !previous.some(old => old.document_id === row.document_id))] : page.documents);
        setCursor(page.next_cursor); setListed(true);
      }
    });
  }
  async function saveVisual() {
    if (binary?.kind !== "pptx") return;
    await action(async current => {
      const saved = await saveVisualPptxCourse(binary.pick);
      if (current()) {
        setVisual(saved); setStored(undefined); setPrepared(undefined); setBinary(undefined);
        setAttempted(false); setMessage("视觉课堂已保存，原件和投影已读回核对。");
      }
    });
  }
  async function open(id: string, title?: string) {
    await action(async current => {
      setVisual(undefined);
      if (title?.startsWith(VISUAL_PPTX_COURSE_TITLE_PREFIX)) {
        const saved = await reopenVisualPptxCourse(id);
        if (current()) {
          setStored(undefined); setPrepared(undefined); setBinary(undefined); setUnsupported(undefined);
          setVisual(saved); setAttempted(false);
        }
        return;
      }
      if (title?.startsWith(EDITABLE_PPTX_COURSE_TITLE_PREFIX)) {
        const copy = await reopenEditablePptxCourse(id);
        if (current()) {
          setStored(undefined); setPrepared(undefined); setBinary(undefined); setUnsupported(undefined);
          setEditable(copy);
        }
        return;
      }
      setStored(undefined); setPrepared(undefined); setBinary(undefined); setUnsupported(undefined);
      try {
        const saved = await reopenCourseImport(id);
        if (current()) { setStored(saved); setAttempted(false); setMessage("已从保存的原件与文档重新核对；仍是未核验课程候选。"); }
      } catch (cause) { throw new Error("课程格式、原件或版本无法核对，已保存内容未替换。", { cause }); }
    });
  }
  const working = useOptionalCoreWorkingState();
  const canCreateCopy = working === null
    || (working.status === "ready" && !working.server?.recovery_requires_confirmation);
  const handledCourseware=useRef<DocumentSummaryDto>();
  const [refusedCourseware,setRefusedCourseware]=useState<DocumentSummaryDto>();
  const pendingInput=useRef(false);
  useLayoutEffect(()=>{pendingInput.current=!!(editable || answersDirty || prepared || binary || unsupported);});
  const scope=JSON.stringify([working?.server?.workspace_id,working?.server?.restore_epoch]);
  useEffect(()=>{
    if(!fixedCourseware)return;
    let cancelled=false;
    queueMicrotask(()=>{
      if(cancelled || handledCourseware.current===fixedCourseware)return;
      handledCourseware.current=fixedCourseware;
      if(locked.current || pendingInput.current){ setRefusedCourseware(fixedCourseware); return; }
      void action(async current=>{
        try {
          const result=await readFixedCourseware(fixedCourseware);
          if(cancelled || !current())return;
          if(pendingInput.current){ setRefusedCourseware(fixedCourseware); return; }
          setStored(undefined); setAttempted(false);
          setVisual(result.kind==="visual"?result.saved:undefined);
          if(result.kind==="editable")setEditable(result.saved);
        } catch(cause) {
          if(!cancelled && current())throw new Error(coursewareMismatch,{cause});
        }
      });
    });
    return ()=>{cancelled=true;};
  },[fixedCourseware,scope]);
  const refusal=fixedCourseware && fixedCourseware===refusedCourseware &&
    <p role="alert">已保留当前内容。请先完成编辑、作答或导入并返回课堂候选，再从我的资源打开课件。</p>;
  if (editable) return <>{refusal}<Suspense fallback={<p role="status">正在加载 PPTX 编辑器…</p>}>
    <EditablePptxCourseEditor key={editable.document.document_id} initial={editable}
      onClose={() => setEditable(undefined)} renderSlide={(slide, selected) => <TextSlide slide={slide} focusElement={selected} />} />
  </Suspense></>;
  const fileHelp=<p id={fileHelpId}>选择课程清单、.maic.zip 课包或 PowerPoint，导入时保留原件。</p>;
  const fileControl=workbench ? <div className="course-file-control">{fileHelp}
    <AaosButton type="button" variant="secondary" disabled={busy||answersDirty} aria-describedby={fileHelpId}
      onClick={event=>{event.currentTarget.focus({preventScroll:true});fileInput.current?.click();}}>选择课程文件</AaosButton>
    {/* A real user-activated file chooser, not a second focusable/announced control. */}
    <input ref={fileInput} type="file" className="course-file-native" hidden aria-label="选择课程文件" tabIndex={-1} accept=".json,.maic.zip,.pptx,application/json,application/zip,application/vnd.openxmlformats-officedocument.presentationml.presentation" disabled={busy||answersDirty} onChange={event => {
      const file = event.target.files?.[0]; event.target.value = ""; if (file) void select(file);
    }} />
  </div> : <>{fileHelp}<label className="exchange-choose-file" data-disabled={busy||answersDirty}><span>选择课程文件</span><input ref={fileInput} type="file" aria-description="支持 manifest.json、.maic.zip 和 .pptx" accept=".json,.maic.zip,.pptx,application/json,application/zip,application/vnd.openxmlformats-officedocument.presentationml.presentation" disabled={busy||answersDirty} onChange={event => {
      const file = event.target.files?.[0]; event.target.value = ""; if (file) void select(file);
    }} /></label></>;
  return <section className="imported-course-panel" aria-label="外部课程候选" data-course-panel-workbench={workbench||undefined} data-course-loaded={workbench&&Boolean(stored||visual)||undefined}>
    {workbench && (stored||visual) ? null : fileControl}
    {binary && <p className="course-selection"><bdi>{binary.pick.fileName}</bdi></p>}
    {prepared || binary ? <div className="course-import-actions"><button disabled={busy} onClick={() => void save()}>{attempted ? "同请求重试保存" : "保全原件并保存课程候选"}</button>
      {binary?.kind === "pptx" ? <button disabled={busy || !canCreateCopy} onClick={() => void saveVisual()}>导入视觉 PPTX 课堂</button> : null}
      <button disabled={busy} onClick={() => { setPrepared(undefined); setBinary(undefined); setImportFailure(undefined); setMessage("预览已清除，已保全的原件和已提交的保存不受影响。"); setFailure(""); }}>清除预览</button></div> : null}
    {refusal}
    {busy ? <p role="status">正在核对课程；关闭面板不会撤销已经提交的保存。</p> : null}
    {message ? <p role="status" className="course-import-status">{message}</p> : null}
    {preservedSource ? <RawReceiptButton label="课程原件标识" category="data" payload={{ source_id: preservedSource }}/> : null}
    {failure ? <><p role="alert">{courseFailureMessage(failure, attempted)}</p><RawReceiptButton label="课程导入错误详细信息" failure={importFailure?.cause} payload={{error:failure}}/></> : null}
    {unsupported ? <div><p>无法转换此课程，可单独保全原件，不创建课程或执行内容。</p>
      <button disabled={busy} onClick={() => void preserveOriginal()}>仅保全课程原件</button></div> : null}
    {stored || prepared ? <CoursePreview key={stored?.document.document_id ?? prepared?.requestId} course={(stored?.course ?? prepared!.draft)}
      identity={stored?.document.document_id ?? prepared!.requestId} stored={stored?.course.schema === "archeaxis.imported-course/v2" ? stored : undefined} onDirtyChange={setAnswersDirty} workbench={workbench} /> : null}
    {visual ? <VisualPptxCourse workbench={workbench} key={JSON.stringify([visual.document.document_id,visual.document.version,visual.document.content_sha256])} saved={visual} /> : null}
    <div className="course-management-actions">
    {workbench && (stored||visual) ? <details className="course-replace-file"><summary>更换课程或导入另一份</summary>{fileControl}</details> : null}
    {stored ? <button disabled={busy||answersDirty} onClick={() => void open(stored.document.document_id)}>重新核对已保存课程</button> : null}
    {stored?.course.provenance?.adapter === OPENMAIC_PPTX_TEXT_ADAPTER
      ? <button disabled={busy || answersDirty || !canCreateCopy} onClick={() => void action(async current => {
        const copy = await createEditablePptxCourse(stored);
        if (current()) setEditable(copy);
      })}>打开或创建 PPTX 编辑副本</button> : null}
    <details><summary>重新打开已保存候选</summary><p>列表包含普通文档，打开时会核对课程格式与原件。</p>
      <button disabled={busy} onClick={() => void list()}>浏览已保存文档</button>
      {listed && !rows.length ? <p>没有已保存文档。</p> : null}
      <ul>{rows.map(row => <li key={row.document_id}><button disabled={busy||answersDirty} onClick={() => void open(row.document_id, row.title)}>打开 {documentDisplayTitle(row.title)}</button></li>)}</ul>
      {cursor ? <button disabled={busy} onClick={() => void list(true)}>读取更多文档</button> : null}
    </details>
    </div>
  </section>;
}

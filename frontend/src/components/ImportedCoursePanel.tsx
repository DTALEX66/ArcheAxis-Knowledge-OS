import { userErrorMessage } from "../presentation/labels";
import { ApiError } from "../api/client";
import { sameValue } from "../presentation/exchangeProof";
import { createAnswerDraftWrite, readAnswerDraft, writeAnswerDraft,
  type AnswerDraftBasis, type AnswerDraftWrite } from "../presentation/importedCourseAnswerDraft";
import { RawReceiptButton } from "./DiagnosticConsole";
import { AaosIcon } from "./AaosIcon";
import { focusVisibleTarget } from "../presentation/focus";
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { DocumentSummaryDto, DocumentsListDto } from "../api/generated/core-contract";
import { COURSE_IMPORT_MAX_BYTES } from "../adapters/openmaicCourse";
import { duplicateChoiceLabels, localChoiceScore, referenceFeedback, slideText, type CourseImportDraft, type ImportedQuestion, type ImportedTextSlide } from "../presentation/importedCourse";
import { cancelCourseAttempt, courseActivity, courseAnswerValues, freezeCourseAnswer, newCourseAttempt, readCourseHistory,
  resumeCourseAttempt, startCourseAttempt, submitCourseAttempt, type CourseAttempt, type CourseHistoryRow, type MaterialStatus } from "../presentation/importedCourseAttempts";
import { courseNarrations, ImportedCoursePosition, prepareCourseImport, preserveCourseOriginal, reopenCourseImport, saveCourseArchive, saveCourseImport, saveCoursePptx,
  type ImportedNarrationPosition, type ImportedSliderPosition, type PreparedCourseImport, type StoredCourseImport } from "../presentation/importedCourseStorage";
import { COURSE_ARCHIVE_MAX_BYTES, isOpenMaicArchive, OPENMAIC_ARCHIVE_ADAPTER, OPENMAIC_MEDIA_ARCHIVE_ADAPTER,
  OPENMAIC_MULTI_NARRATION_ARCHIVE_ADAPTER, OPENMAIC_NARRATION_ARCHIVE_ADAPTER, OPENMAIC_POSTER_ARCHIVE_ADAPTER, OPENMAIC_SLIDER_ARCHIVE_ADAPTER, prepareCourseArchive,
  type CourseArchivePick } from "../presentation/importedCourseArchive";
import { OPENMAIC_PPTX_TEXT_ADAPTER, PPTX_COURSE_MAX_BYTES, isCoursePptx, prepareCoursePptx } from "../presentation/importedCoursePptx";
import { createEditablePptxCourse, EDITABLE_PPTX_COURSE_TITLE_PREFIX, reopenEditablePptxCourse,
  type StoredEditablePptxCourse } from "../presentation/editablePptxCourse";
import { reopenVisualPptxCourse, saveVisualPptxCourse, VISUAL_PPTX_COURSE_TITLE_PREFIX,
  type StoredVisualPptxCourse } from "../presentation/visualPptxCourse";
import { VisualPptxCourse } from "./VisualPptxCourse";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { FixedNarrationPlayer, FixedSlideImage, FixedVideoPlayer, type VideoOutcome } from "./FixedSlideMedia";
import { SliderActivity } from "./SliderActivity";
import { initialSliderProgress } from "../presentation/sliderActivity";
import type { SavedSlideMedia } from "../presentation/fixedSlideMedia";
import type { ReactNode, RefObject } from "react";
import "./ImportedCoursePanel.css";

const EditablePptxCourseEditor = lazy(() => import("./EditablePptxCourseEditor"));

function courseFailureMessage(failure: string, pendingSave: boolean) {
  const summary = userErrorMessage(failure);
  return summary !== userErrorMessage(null) ? summary : pendingSave
    ? "课程保存结果仍待核对；请保留当前选择，使用同一次保存重试或打开运行诊断。"
    : "课程内容暂时无法读取，请核对文件格式；具体原因见运行诊断。";
}

const feedbackLabels = { duplicate_labels: "选项文字重复，本题仅供查看，不核对答案、不计分。",
  invalid_response: "请选择有效选项后核对。", no_reference: "此题未提供可用参考答案，请自行复核。",
  review_required: "短答需要自行复核，不自动判对。", matches_reference: "与课件参考答案一致；不代表掌握，也未记录复习成绩。",
  differs_from_reference: "与课件参考答案不同；请复核原件和解析。" };
function localResult(question: ImportedQuestion, values: string[]) {
  const score = localChoiceScore(question, values);
  return score ? `OpenMAIC 本地评分 ${score.earned} / ${score.possible} · ${score.correct ? "与课件参考答案一致" : "与课件参考答案不同"}`
    : feedbackLabels[referenceFeedback(question, values)];
}
const materialLabels: Record<MaterialStatus, string> = {
  current: "课件绑定的版本仍是当前版本。", historical: "课件绑定的是历史版本，记录不会转移到新版本。",
  unavailable: "课件当前版本暂无法核对；记录仍绑定原版本。",
};
export function Question({ question, group, stored, order, onDirtyChange, onReview }: { onReview?: () => void; question: ImportedQuestion; group: string; stored?: Pick<StoredCourseImport, "document">; order?: number; onDirtyChange?: (dirty: boolean) => void }) {
  const working = useOptionalCoreWorkingState();
  const readOnly = duplicateChoiceLabels(question);
  const [selected, setSelected] = useState<string[]>([]), [answer, setAnswer] = useState("");
  const [feedback, setFeedback] = useState<string>();
  const [phase, setPhase] = useState<"idle" | "starting" | "pending" | "submitting" | "saved" | "cancelling" | "cancelled">("idle");
  const [busy, setBusy] = useState(false), [saveMessage, setSaveMessage] = useState(""), [saveError, setSaveError] = useState("");
  const [savedDraft, setSavedDraft] = useState({ revision: 0, values: [] as string[] });
  const [draftRetry, setDraftRetry] = useState<AnswerDraftWrite>();
  const [history, setHistory] = useState<CourseHistoryRow[] | null>(null), [cursor, setCursor] = useState<string | null>(null);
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
    lock.current = true; setBusy(true); setSaveError(""); const request = epoch.current;
    const current = () => epoch.current === request;
    try { await work(current); }
    catch (error) { if (current()) setSaveError(error instanceof Error && /^(请先填写|短答只能|请选择有效|答案超过|这次未提交的作答属于|答题草稿)/.test(error.message)
      ? error.message : "作答操作结果未确认；保留当前请求，可同请求重试或读取已保存记录。"); }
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
      setSaveError("原尝试的恢复代次已变化或暂时无法确认。请读取历史核对。");
      return undefined;
    }
    return current;
  }
  function clearHistoryPage() {
    setHistory(null); setCursor(null); seenCursors.current.clear();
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
      if (readOnly) {
        setSaveMessage(draft.values === null ? "此尝试没有已保存的草稿。" : "已读取原草稿，仅供查看。");
        return;
      }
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
        setPhase("pending"); setSaveMessage(`已开始记录；可保存草稿、提交或取消。${materialLabels[status]}`);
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
        setSaveMessage("");
        setDraftRetry(undefined);
        throw new Error("答题草稿已在其他窗口更新；本次输入保留，请核对后再次选择保存。");
      }
      if (!current()) return;
      checkDraftBasis(basis);
      setSavedDraft({ revision: receipt.revision, values: request.values });
      setDraftRetry(undefined);
      setSaveMessage("答案草稿已保存；可以离开并在重开后继续原尝试。");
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
        setPhase("cancelled"); setSaveMessage("本次作答已取消；未将它当作已提交结果。");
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
      if (!more) seenCursors.current.clear();
      if (next) seenCursors.current.add(next);
      setHistory(previous => more ? [...(previous ?? []), ...page.rows] : page.rows);
      setCursor(page.nextCursor);
      setSaveMessage(`已读回本版作答${readOnly ? "" : "，参考答案待核验"}。${materialLabels[page.materialStatus]}`);
    });
  }
  function changed() {
    setFeedback(undefined);
    // A successful draft receipt belongs only to the text or choices it confirmed.
    if (phase === "pending" && savedDraft.revision > 0) setSaveMessage("");
    if (phase === "saved" || phase === "cancelled") { attempt.current = undefined; setPhase("idle"); setSaveMessage(""); }
  }
  function historyLabel(value: string) {
    const index = question.options?.findIndex(option => option.value === value) ?? -1;
    const label = question.options?.[index]?.label ?? value;
    return readOnly && index >= 0 ? `第 ${index + 1} 项（${label}）` : label;
  }
  const inputLocked = readOnly || busy || Boolean(draftRetry) || staleResume || phase === "submitting" || phase === "cancelling";
  const submitted = phase === "saved" || history?.some(row => row.state === "submitted" && row.answer !== null && courseAnswerValues(row.answer, question));
  return <fieldset className="course-question"><legend>{question.question}</legend>
    {question.type === "short_answer" ? <label>你的回答<textarea disabled={inputLocked} value={answer} onChange={event => { setAnswer(event.target.value); changed(); }} /></label>
      : question.options?.map(option => <label key={option.value} className="imported-course-option"><input
        type={question.type === "single" ? "radio" : "checkbox"} name={group} checked={selected.includes(option.value)} disabled={inputLocked}
        onChange={event => { changed(); setSelected(previous => question.type === "single" ? [option.value]
          : event.target.checked ? [...previous, option.value] : previous.filter(v => v !== option.value)); }} />{option.label}</label>)}
    {readOnly ? <p role="status">{feedbackLabels.duplicate_labels}</p>
      : <button onClick={() => setFeedback(feedbackLabels[referenceFeedback(question, question.type === "short_answer" ? [answer] : selected)])}>核对课件参考答案</button>}
    {!readOnly && feedback ? <div role="status"><p>{feedback}</p>{question.hasAnswer !== false && question.answer?.length ? <p>课件参考答案：{question.answer.map(v => question.options?.find(o => o.value === v)?.label ?? v).join("；")}</p> : null}
      {question.analysis ? <p>课件解析：{question.analysis}</p> : null}</div> : null}
    {stored && order !== undefined ? <div className="imported-course-attempts">
      <div className="course-answer-actions">
      {!readOnly && (phase === "idle" || phase === "saved" || phase === "cancelled" || phase === "starting") ? <button type="button" disabled={busy} onClick={() => void begin()}>
        {phase === "starting" ? "重试开始记录" : phase === "idle" && !history?.some(row => row.state === "pending") ? "开始记录本次作答" : "开始新一次作答"}</button> : null}
      {!readOnly && (phase === "pending" || phase === "submitting" || phase === "cancelling") ? <>
        {phase === "pending" && working ? <button type="button" disabled={busy || staleResume || !restoreEpoch || !hasDraft} onClick={() => void saveAnswerDraft()}>
          {draftRetry ? "重试保存同一草稿" : "保存答案草稿"}</button> : null}
        <button type="button" disabled={busy || Boolean(draftRetry) || staleResume || (phase === "cancelling" && !attempt.current?.submission)} onClick={() => void submit()}>
          {phase === "pending" ? "保存作答" : "重试保存同一作答"}</button>
        <button type="button" disabled={busy || staleResume} onClick={() => void cancel()}>{phase === "cancelling" ? "重试取消" : "取消本次"}</button>
      </> : null}
      {staleResume ? <p>原尝试的恢复代次已变化或暂时无法确认。请读取历史核对。</p> : null}
      <button type="button" disabled={busy} onClick={() => void loadHistory()}>读取已保存作答</button>
      </div>
      {saveMessage ? <p role="status">{saveMessage}</p> : null}{saveError ? <p role="alert">{saveError}</p> : null}
      {history ? <div className="course-attempt-history">{!readOnly && question.type !== "short_answer" && <p>选择题按原课件在本机计分，未计入复习或掌握。</p>}
        {!history.length ? <p>此版本暂无记录。</p> : <ul>{history.map(row => {
          const values = row.answer === null ? null : courseAnswerValues(row.answer, question);
          const active = phase === "pending" && attempt.current?.attemptId === row.attemptId;
          const eligible = restoreEpoch !== undefined && row.originRestoreEpoch === restoreEpoch;
          return <li key={row.attemptId} data-course-attempt-id={row.attemptId}>{row.state === "pending" ? "未提交" : row.state === "cancelled" ? "已取消" : "已提交"}
            {row.state === "pending" ? <>
              <p>编号 {row.attemptId} · {row.createdAt}</p>
              {eligible ? <button type="button" disabled={busy || !canChooseHistory || active} onClick={() => void resume(row)}>
                {readOnly ? (active ? "正在查看原草稿" : "查看原草稿") : active ? "正在继续此尝试" : "继续此尝试"}</button> : <p>{restoreEpoch === undefined ? "工作区恢复代次尚未确认。" : "此尝试来自较早的恢复代次，仅保留历史。"}</p>}
            </> : null}
            {row.answer !== null ? values ? <>：{values.map(historyLabel).join("；")}
              {!readOnly && <p>{localResult(question, values)}{row.selfReport && " · 自报"}{row.rating && ` · 自评 ${row.rating}`}</p>}</>
              : "；此记录格式无法由本课程读取，原记录仍保留。" : null}</li>;
        })}</ul>}
        {cursor ? <button type="button" disabled={busy} onClick={() => void loadHistory(true)}>读取更多作答</button> : null}</div> : null}
      {!readOnly && submitted && onReview && <button type="button" disabled={busy || !canChooseHistory} onClick={onReview}>用学伴复习这道题</button>}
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

function CoursePreview({ course, identity, stored, onDirtyChange }: { course: CourseImportDraft; identity: string; stored?: StoredCourseImport; onDirtyChange: (dirty:boolean)=>void }) {
  if (course.scenes.some(scene => scene.kind)) return <CoursePlayer course={course} identity={identity} stored={stored} onDirtyChange={onDirtyChange} />;
  return <article aria-label="外部课程候选预览"><h4>{course.title}</h4>
    <p>外部课程候选 · 来源与参考答案未核验 · 不记录掌握或复习成绩</p>
    <details><summary>转换与呈现说明</summary><ul>{course.report.map(item => <li key={item}>{item}</li>)}</ul></details>
    {[...course.scenes].sort((a, b) => a.order - b.order).map(scene => <section key={scene.order}><h5>{scene.title}</h5>
      {scene.questions.map(q => <Question key={`${identity}:${scene.order}:${q.id}`} group={`${identity}:${scene.order}:${q.id}`} question={q} />)}</section>)}
  </article>;
}
type CourseSlideMedia = SavedSlideMedia & { index: number };
type CourseSceneMedia = { placements: CourseSlideMedia[]; videoActions: string[] };
export function TextSlide({ slide, focusElement, media = [], player }: {
  slide: ImportedTextSlide; focusElement?: string; media?: readonly CourseSlideMedia[];
  player?: { id: string; element: ReactNode };
}) {
  const background = slide.background as Record<string, unknown> | undefined;
  const backgroundColor = typeof background?.color === "string" ? background.color : String(slide.theme.backgroundColor);
  const height = slide.viewportSize * slide.viewportRatio;
  const geometry = (element: Pick<SavedSlideMedia, "left" | "top" | "width" | "height" | "rotate">) => ({
      left: `${element.left / slide.viewportSize * 100}%`, top: `${element.top / height * 100}%`,
      width: `${element.width / slide.viewportSize * 100}%`, height: `${element.height / height * 100}%`,
      transform: `rotate(${element.rotate}deg)`,
  });
  const elements = slide.elements.map(element => <div key={element.id} className="imported-course-slide-text" data-focused={element.id === focusElement ? "true" : undefined} style={{
      ...geometry(element), color: element.defaultColor,
      outline: element.id === focusElement ? "3px solid currentColor" : undefined,
    }}>{slideText(element.content)}</div>);
  for (const item of media) {
    elements.splice(item.index, 0, item.type === "image"
      ? <FixedSlideImage key={item.id} image={item} style={geometry(item)} />
      : <div key={item.id} style={{ ...geometry(item), position: "absolute" }}>
        {player?.id === item.id ? player.element : <span>课件中的本地视频</span>}
      </div>);
  }
  return <div className="imported-course-slide" aria-label={media.length ? "静态幻灯片" : "文本幻灯片"}
    style={{ aspectRatio: `${1 / slide.viewportRatio}`, backgroundColor }}>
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
function CoursePlayer({ course, identity, stored, onDirtyChange }: { course: CourseImportDraft; identity: string; stored?: StoredCourseImport; onDirtyChange: (dirty:boolean)=>void }) {
  const [current, setCurrent] = useState(0);
  const [positionBusy,setPositionBusy]=useState(false),[positionReady,setPositionReady]=useState(false);
  const [positionNotice, setPositionNotice] = useState<"saved" | "read" | "empty" | null>(null);
  const [positionError,setPositionError]=useState("");
  const stepLabel = useRef<HTMLSpanElement>(null);
  const returnTarget = useRef<HTMLButtonElement | null>(null);
  const [sliderProgress, setSliderProgress] = useState<readonly ImportedSliderPosition[]>([]);
  const [narrationProgress, setNarrationProgress] = useState<ImportedNarrationPosition | null>(null);
  const [narrationRead, setNarrationRead] = useState(0);
  const narrationAudio = useRef<HTMLAudioElement>(null);
  const position=useRef<ImportedCoursePosition|null>(null),positionEpoch=useRef(0),positionLock=useRef(false);
  const dirtyQuestions = useRef(new Set<string>());
  const working=useOptionalCoreWorkingState();
  const {workspace_id:workspaceId,restore_epoch:restoreEpoch,recovery_requires_confirmation:recoveryRequired}=working?.server??{};
  const scenes = [...course.scenes].sort((a, b) => a.order - b.order);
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
  const sliders = origin?.adapter === OPENMAIC_SLIDER_ARCHIVE_ADAPTER ? origin.archive.sliders : [];
  useEffect(()=>{
    const epoch=++positionEpoch.current;
    position.current=null;positionLock.current=false;returnTarget.current=null;
    setCurrent(0);setPositionReady(false);setPositionBusy(false);setPositionError("");setPositionNotice(null);setSliderProgress([]);setNarrationProgress(null);
    if (!stored || !workspaceId || recoveryRequired) return;
    positionLock.current=true;setPositionBusy(true);
    void (async()=>{
      try {
        const record=await ImportedCoursePosition.open(stored,workspaceId);
        if(epoch!==positionEpoch.current)return;
        position.current=record;
        const order=await record.read();
        if(epoch!==positionEpoch.current)return;
        setCurrent(scenes.findIndex(scene=>scene.order===order));setPositionReady(true);setSliderProgress(record.sliderProgress);
        setNarrationProgress(record.narrationProgress);setNarrationRead(value=>value+1);
        if (record.hasSavedPosition) setPositionNotice("read");
      } catch {
        if(epoch===positionEpoch.current)setPositionError("已保存位置暂时无法核对；可以继续阅读，重新读取后再保存位置。");
      } finally {
        if(epoch===positionEpoch.current){positionLock.current=false;setPositionBusy(false);}
      }
    })();
    return()=>{positionEpoch.current++;};
  },[stored,workspaceId,restoreEpoch,recoveryRequired]);
  useEffect(() => {
    if (positionBusy) return;
    const trigger = returnTarget.current;
    returnTarget.current = null;
    // A user who tabbed away during readback keeps their new focus.
    if (trigger && document.activeElement === stepLabel.current) focusVisibleTarget(trigger, stepLabel.current);
  }, [positionBusy, positionNotice, positionError]);

  function moveScene(index: number, trigger: HTMLButtonElement) {
    if ((index === 0 || index === scenes.length - 1) && document.activeElement === trigger) {
      stepLabel.current?.focus({ preventScroll: true });
    }
    setPositionNotice(null);
    setCurrent(index);
  }

  async function updatePosition(save:boolean, trigger: HTMLButtonElement){
    const record=position.current;
    if (!record || positionLock.current || !working?.server || recoveryRequired
      || (save && (working.status!=="ready" || !positionReady || record.unresolved))) return;
    const epoch=positionEpoch.current;
    // All controls temporarily disable. Park focus on the persistent section counter.
    if (document.activeElement === trigger) {
      returnTarget.current = trigger;
      stepLabel.current?.focus({ preventScroll: true });
    }
    positionLock.current=true;setPositionBusy(true);setPositionNotice(null);setPositionError("");
    try {
      let narration: ImportedNarrationPosition | null = null;
      if (save && activeNarration) {
        const player = narrationAudio.current;
        const offset = player && player.readyState >= HTMLMediaElement.HAVE_METADATA && Number.isFinite(player.currentTime)
          ? Math.max(0, Math.min(Math.floor(player.currentTime * 1000), Math.floor(activeNarration.durationSeconds * 1000)))
          : activeOffset;
        narration = { scene_order: activeNarration.order, action_id: activeNarration.actionId,
          audio_sha256: activeNarration.audio.sha256, offset_ms: offset };
      }
      const order=await (save?record.save(scenes[current].order,sliderProgress,narration):record.read());
      if(epoch!==positionEpoch.current)return;
      setCurrent(scenes.findIndex(scene=>scene.order===order));setPositionReady(true);setSliderProgress(record.sliderProgress);
      setNarrationProgress(record.narrationProgress);
      if (!save) setNarrationRead(value=>value+1);
      setPositionNotice(record.hasSavedPosition ? (save ? "saved" : "read") : "empty");
    } catch {
      if(epoch===positionEpoch.current){
        setPositionReady(false);
        setPositionError("课程位置结果尚未确认；保留当前场景，请重新读取后再保存。");
      }
    } finally {
      if(epoch===positionEpoch.current){positionLock.current=false;setPositionBusy(false);}
    }
  }
  return <article aria-label="外部课程候选预览"><h4>{course.title}</h4>
    <p>外部课程候选 · 来源与参考答案未核验 · {stored ? "可记录作答，不记录掌握" : "预览作答暂不保存，也不记录掌握"}</p>
    <details><summary>转换与呈现说明</summary><ul>{course.report.map(item => <li key={item}>{item}</li>)}</ul></details>
    <nav aria-label="课程场景" className="course-controls">
      <button type="button" disabled={positionBusy || current === 0} onClick={event => moveScene(current - 1, event.currentTarget)}>
        <AaosIcon name="Previous" />上一节
      </button>
      <span ref={stepLabel} tabIndex={-1} aria-live="polite" aria-atomic="true">第 {current + 1} / {scenes.length} 节</span>
      <button type="button" disabled={positionBusy || current === scenes.length - 1} onClick={event => moveScene(current + 1, event.currentTarget)}>
        下一节<AaosIcon name="Next" />
      </button>
      {stored ? <>
        <button type="button" disabled={positionBusy || !positionReady || working?.status!=="ready" || recoveryRequired}
          onClick={event => void updatePosition(true, event.currentTarget)}>
          <AaosIcon name="SavePosition" />保存课程位置
        </button>
        <button type="button" disabled={positionBusy || !position.current || recoveryRequired}
          onClick={event => void updatePosition(false, event.currentTarget)}>
          <AaosIcon name="ReadPosition" />重新读取课程位置
        </button>
      </> : null}
    </nav>
    {positionNotice ? <p role="status" className="course-position-notice" data-position={positionNotice}>
      <AaosIcon size={18} name={positionNotice === "empty" ? "Info" : "PositionSaved"} />
      {positionNotice === "saved" ? "课程位置已保存并读回。"
        : positionNotice === "read" ? "已读取保存的课程位置。" : "尚未保存课程位置，从第一节开始。"}
    </p> : null}
    {positionError?<p role="alert">{positionError}</p>:null}
    {scenes.map((scene, index) => {
      const media = mediaByOrder.get(scene.order);
      const slider = sliders.find(item => item.order === scene.order);
      return <section key={scene.order} hidden={index !== current}><h5>{scene.title}</h5>
        {scene.kind === "slide" && scene.slide && (!media || index === current)
          ? media ? <ArchiveMediaSlide slide={scene.slide} media={media} disabled={positionBusy} />
            : <TextSlide slide={scene.slide} /> : null}
        {sceneNarrations.length && index === current
          ? <SceneNarration key={narrationRead} segments={sceneNarrations} current={activeNarrationIndex}
            resumeAtMs={activeOffset} playerRef={narrationAudio} disabled={positionBusy}
            onChange={segmentIndex => {
              const segment = sceneNarrations[segmentIndex];
              if (segment) setNarrationProgress({ scene_order: segment.order, action_id: segment.actionId,
                audio_sha256: segment.audio.sha256, offset_ms: 0 });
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
        {scene.kind === "quiz" ? scene.questions.map(q => {
          const key = `${identity}:${scene.order}:${q.id}`;
          return <Question key={key} group={key} question={q} stored={stored} order={scene.order}
            onDirtyChange={stored ? value => {
              if (value) dirtyQuestions.current.add(key); else dirtyQuestions.current.delete(key);
              onDirtyChange(dirtyQuestions.current.size > 0);
            } : undefined} />;
        }) : null}
      </section>;
    })}
  </article>;
}

/** Optional content adapter UI, mounted by the existing learning space; no new product shell. */
export function ImportedCoursePanel() {
  const [prepared, setPrepared] = useState<PreparedCourseImport>();
  const [binary, setBinary] = useState<{ kind: "archive" | "pptx"; pick: CourseArchivePick }>();
  const [stored, setStored] = useState<StoredCourseImport>();
  const [editable, setEditable] = useState<StoredEditablePptxCourse>();
  const [visual, setVisual] = useState<StoredVisualPptxCourse>();
  const [unsupported, setUnsupported] = useState<{ bytes: Uint8Array; fileName: string }>();
  const [busy, setBusy] = useState(false), [attempted, setAttempted] = useState(false);
  const [answersDirty, setAnswersDirty] = useState(false);
  const dirtyOwner = useId();
  const [message, setMessage] = useState(""), [failure, setFailure] = useState("");
  const [rows, setRows] = useState<DocumentSummaryDto[]>([]), [cursor, setCursor] = useState<string | null>(null), [listed, setListed] = useState(false);
  const locked = useRef(false), epoch = useRef(0), seenCursors = useRef(new Set<string>());
  useEffect(() => () => { epoch.current++; }, []);
  useEffect(() => { window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", {detail:{owner:dirtyOwner,dirty:answersDirty}})); }, [dirtyOwner,answersDirty]);
  useEffect(() => () => { window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", {detail:{owner:dirtyOwner,dirty:false}})); }, [dirtyOwner]);
  async function action(work: (current: () => boolean) => Promise<void>) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setFailure(""); setMessage(""); const request = epoch.current;
    try { await work(() => request === epoch.current); }
    catch (error) { if (request === epoch.current) { setMessage(""); setFailure(error instanceof Error ? error.message : "操作未完成，请保留文件后重试。"); } }
    finally { locked.current = false; if (request === epoch.current) setBusy(false); }
  }
  async function select(file: File) {
    await action(async current => {
      setPrepared(undefined); setBinary(undefined); setStored(undefined); setVisual(undefined); setUnsupported(undefined); setAttempted(false);
      const zipped = isOpenMaicArchive(file.name);
      const pptx = isCoursePptx(file.name);
      const limit = zipped ? COURSE_ARCHIVE_MAX_BYTES : pptx ? PPTX_COURSE_MAX_BYTES : COURSE_IMPORT_MAX_BYTES;
      if (file.size > limit)
        throw new Error(`文件超过 ${limit >= 1024 ** 2 ? limit / 1024 ** 2 + " MiB" : limit / 1024 + " KiB"}，未读取或截断。`);
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (zipped || pptx) {
        const pick = await (zipped ? prepareCourseArchive : prepareCoursePptx)(bytes, file.name);
        if (current()) {
          setBinary({ kind: zipped ? "archive" : "pptx", pick });
          setMessage(zipped ? "已选择 OpenMAIC 课包。确认后使用本地归档读取。"
            : "已选择 PowerPoint。可在本地生成文本课件，或保留文本位置和表格的视觉课件。");
        }
        return;
      }
      let selected: PreparedCourseImport;
      try { selected = await prepareCourseImport(bytes, file.name); }
      catch (error) { if (current() && bytes.length) setUnsupported({ bytes: bytes.slice(), fileName: file.name }); throw error; }
      if (current()) { setPrepared(selected); setMessage("预览就绪，尚未保全或保存。请核对后确认。"); }
    });
  }
  async function preserveOriginal() {
    if (!unsupported) return;
    await action(async current => {
      const receipt = await preserveCourseOriginal(unsupported.bytes, unsupported.fileName);
      if (current()) { setUnsupported(undefined); setMessage(`原件已保全并读回核对（来源 ${receipt.sourceId}）；未创建课程或执行不支持的内容。`); }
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
      catch { throw new Error("文档列表读取失败；未当作没有已保存文档。"); }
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
      } catch { throw new Error("此文档不是可核对的外部课程候选，或原件、版本、内容已变化。未替换已保存内容。"); }
    });
  }
  const working = useOptionalCoreWorkingState();
  const canCreateCopy = working === null
    || (working.status === "ready" && !working.server?.recovery_requires_confirmation);
  if (editable) return <Suspense fallback={<p role="status">正在加载 PPTX 编辑器…</p>}>
    <EditablePptxCourseEditor key={editable.document.document_id} initial={editable}
      onClose={() => setEditable(undefined)} renderSlide={(slide, selected) => <TextSlide slide={slide} focusElement={selected} />} />
  </Suspense>;
  return <section className="imported-course-panel" aria-label="外部课程候选">
    <p>支持 OpenMAIC 清单、课包和 PowerPoint。PPTX 保留原件，可生成文本课件或带表格的视觉课件。</p>
    <label>选择课程文件<input type="file" aria-description="支持 manifest.json、.maic.zip 和 .pptx" accept=".json,.maic.zip,.pptx,application/json,application/zip,application/vnd.openxmlformats-officedocument.presentationml.presentation" disabled={busy||answersDirty} onChange={event => {
      const file = event.target.files?.[0]; event.target.value = ""; if (file) void select(file);
    }} /></label>
    {prepared || binary ? <div><button disabled={busy} onClick={() => void save()}>{attempted ? "同请求重试保存" : "保全原件并保存课程候选"}</button>
      {binary?.kind === "pptx" ? <button disabled={busy || !canCreateCopy} onClick={() => void saveVisual()}>导入视觉 PPTX 课堂</button> : null}
      <button disabled={busy} onClick={() => { setPrepared(undefined); setBinary(undefined); setMessage("已清除预览；不会删除已保全原件或撤销已提交保存。"); setFailure(""); }}>清除预览</button></div> : null}
    {busy ? <p role="status">正在核对课程；关闭面板不会撤销已经提交的保存。</p> : null}
    {message ? <p role="status">{message}</p> : null}{failure ? <><p role="alert">{courseFailureMessage(failure, attempted)}</p><RawReceiptButton label="课程导入错误详细信息" payload={{error:failure}}/></> : null}
    {unsupported ? <div><p>课程无法按当前支持范围转换。可单独保全所选原件；这不会创建课程或执行其中的内容。</p>
      <button disabled={busy} onClick={() => void preserveOriginal()}>仅保全课程原件</button></div> : null}
    {stored || prepared ? <CoursePreview key={stored?.document.document_id ?? prepared?.requestId} course={(stored?.course ?? prepared!.draft)}
      identity={stored?.document.document_id ?? prepared!.requestId} stored={stored?.course.schema === "archeaxis.imported-course/v2" ? stored : undefined} onDirtyChange={setAnswersDirty} /> : null}
    {visual ? <VisualPptxCourse key={visual.document.document_id} saved={visual} /> : null}
    {stored ? <button disabled={busy||answersDirty} onClick={() => void open(stored.document.document_id)}>重新核对已保存课程</button> : null}
    {stored?.course.provenance?.adapter === OPENMAIC_PPTX_TEXT_ADAPTER
      ? <button disabled={busy || answersDirty || !canCreateCopy} onClick={() => void action(async current => {
        const copy = await createEditablePptxCourse(stored);
        if (current()) setEditable(copy);
      })}>打开或创建 PPTX 编辑副本</button> : null}
    <details><summary>重新打开已保存候选</summary><p>从现有文档中选择，打开时核对课程格式与原件。列表也可能包含普通文档，不凭标题认定课程身份。</p>
      <button disabled={busy} onClick={() => void list()}>浏览已保存文档</button>
      {listed && !rows.length ? <p>没有已保存文档。</p> : null}
      <ul>{rows.map(row => <li key={row.document_id}><button disabled={busy||answersDirty} onClick={() => void open(row.document_id, row.title)}>打开 {row.title}</button></li>)}</ul>
      {cursor ? <button disabled={busy} onClick={() => void list(true)}>读取更多文档</button> : null}
    </details>
  </section>;
}

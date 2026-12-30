import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { useEffect, useId, useRef, useState } from "react";
import { AaosIcon } from "./AaosIcon";
import { AaosButton, AaosDialog } from "../design-system/AaosPrimitives";
import { LessonPromptDialog } from "./LessonPromptDialog";
import { lessonPromptLimit } from "../presentation/lessonPrompt";
import { RawReceiptButton } from "./DiagnosticConsole";
import { ApiError } from "../api/client";
import type { ModelConfiguration } from "../api/generated/model-configuration-contract";
import type { LocalLessonModel } from "../presentation/openMaicGeneration";
import { coreCommand } from "../api/core";
import type { DocumentDto, DocumentsListDto, DocumentSummaryDto } from "../api/generated/core-contract";
import { canGenerateScene, checkGeneration, describeGeneration, documentPin, generateOpenMaic, outlineChoices, outlineReview, prepareOutline,
  UnexpectedQuizSource, isStoredOutline, prepareScene, quizExcerpt, readStoredOutline, readSelectedMaterial, recoverSceneInput, type DocumentPin, type OutlineChoice,
  type OutlineMode } from "../presentation/openMaicGeneration";
import type { PendingOpenMaic, WorkingRead } from "../presentation/coreWorkingState";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { sameValue } from "../presentation/exchangeProof";
import { issueKey, readReview } from "../presentation/materialReview";

type OpenedIn = Pick<WorkingRead, "workspace_id" | "restore_epoch">;
type Outline = { doc: DocumentDto; choices: OutlineChoice[]; openedIn?: OpenedIn };
type ObservedFailure = NonNullable<PendingOpenMaic["observed_failure"]>;

type Props = {
  pinnedMaterial?:DocumentDto;
  initialGoal?:string;
  openRequest?: number;
  onGoalDirty?:(dirty:boolean)=>void;
  onOpenModelSettings?:()=>void;
  blocked: boolean;
  openedScene?: DocumentPin;
  onBusy: (busy: boolean) => void;
  onOpen: (pin: DocumentPin) => void;
};

const sceneKinds: Record<string, string> = { slide: "幻灯片", quiz: "测验", interactive: "交互场景" };

const failureMessages: Record<ObservedFailure, string> = {
  unauthorized: "没有生成权限。请检查工作区授权。",
  invalid: "生成未通过校验。请检查资料或模型输出。",
  unavailable: "本地模型或课程组件暂不可用。",
  // Older requests used this category for every 504, including missing model output.
  timeout: "未收到可用结果。请先核对原结果。",
};

const modelMessages: Record<NonNullable<ApiError["openMaicReason"]>, string> = {
  MATERIAL_REVIEW_REQUIRED: "校对决定已变更或不适用。没有发给模型，请重新核对资料。",
  MATERIAL_REVIEW_CHANGED: "模型已运行，校对决定随后发生变化。结果未保存，请重新核对资料。",
  INVALID_OUTLINE: "大纲数量或结构不符合要求，未保存。",
  INVALID_SLIDE: "课件格式未通过检查，未保存本章。已保存的大纲仍可使用。",
  NO_FINAL_ANSWER: "模型没有返回最终内容。请先核对原结果。",
  MODEL_SELECTION: "请在模型与连接中保存课程深度模型，核对原结果后重新读取。",
  MODEL_TIMEOUT: "本地模型响应超时。请先核对原结果。",
  MODEL_REJECTED: "本地模型拒绝了请求。请检查模型设置。",
};

function confirmedFailure(error: unknown): ObservedFailure | null {
  if (error instanceof ApiError && error.openMaicReason === "MATERIAL_REVIEW_REQUIRED") return "invalid";
  const status = error instanceof ApiError ? error.status : null;
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 422 || (error instanceof ApiError && error.openMaicReason === "NO_FINAL_ANSWER")) return "invalid";
  if (status === 503) return "unavailable";
  if (status === 504) return "timeout";
  return null;
}

export function OpenMaicLocalGeneration({ openRequest, pinnedMaterial, initialGoal="", onGoalDirty, blocked, onBusy, onOpen, openedScene, onOpenModelSettings }: Props) {
  const id = useId();
  const working = useOptionalCoreWorkingState();
  const pending = working?.state.pending_openmaic;
  const ready = Boolean(working?.server && ["ready", "unsaved"].includes(working.status));
  const [rows, setRows] = useState<DocumentSummaryDto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [material, setMaterial] = useState<DocumentDto | null>(pinnedMaterial??null);
  const [reviewName, setReviewName] = useState<string|null>(null);
  const [outline, setOutline] = useState<Outline | null>(null);
  const boundReview = outline && outlineReview(outline.doc);
  // The course directory's explicit creation path requires the reviewed
  // source and a centrally bound course profile. Reading never starts model execution.
  const guided = !!openRequest;
  const requireReview = guided || !!boundReview || reviewName !== null;
  const [consent, setConsent] = useState<{material:DocumentPin; scope:OpenedIn; issue_id:string; revision:number; quote:string}|null>(null);
  const reviewed = !!(consent && working?.server && material && sameValue(documentPin(material),consent.material)
    && (!boundReview || (boundReview.issue_id === consent.issue_id && boundReview.revision === consent.revision))
    && working.server.workspace_id === consent.scope.workspace_id && working.server.restore_epoch === consent.scope.restore_epoch);
  const needsReview = requireReview && !reviewed;
  async function chooseReview() {
    if (!working?.server || !material || !requireReview || !ready) return;
    const {workspace_id,restore_epoch} = working.server;
    const scope = {workspace_id,restore_epoch};
    setConsent(null);
    await run(async current => {
      const issue_id = boundReview?.issue_id ?? await issueKey(reviewName ?? "");
      const value = await readReview(material,scope,issue_id);
      if (!current()) return;
      if (boundReview && (value.revision !== boundReview.revision || !value.confirmed_for_course)) {
        throw new Error("原大纲的校对决定已失效。请回资料库核对，再从原资料生成新大纲。");
      }
      if (!value.confirmed_for_course || !value.record) throw new Error("本版疑点尚未确认。请先在资料库完成校对。");
      setConsent({scope,material:documentPin(material),issue_id,revision:value.revision,quote:value.record.decision.target.quote});
    });
  }
  const [requirement, setRequirement] = useState(initialGoal);
  const [mode, setMode] = useState<OutlineMode>("lesson");
  const [builderOpen,setBuilderOpen]=useState(Boolean(openRequest||pinnedMaterial));
  const [modelList,setModelList]=useState<ModelConfiguration|null>(null);
  const [modelReadState,setModelReadState]=useState<"reading"|"ready"|"missing"|"error">("reading");
  const courseScope=working?.server;
  const courseWorkspace=courseScope?.workspace_id,courseEpoch=courseScope?.restore_epoch;
  const modelReadSequence=useRef(0);
  const boundCourse=(config:ModelConfiguration|null)=>{
    const id=config?.bindings?.find(b=>b.purpose==="course"&&b.lane==="deep")?.profile_id;
    const profile=id&&config?.profiles[id];
    const options=id&&config?.options?.[id];
    const provider=options&&config?.providers?.[options.provider_id];
    if(!id||!profile||profile.credential_ref!==null||!["ollama","openai"].includes(profile.protocol)||
       !/^http:\/\/(127\.0\.0\.1|\[::1\]):[1-9][0-9]{0,4}(\/v1)?$/.test(profile.endpoint)||
       (options&&(!provider||provider.destination!=="local"||!options.capabilities.includes("text")||Object.keys(options.parameters).length!==0)))return null;
    return {id,profile,options,provider};
  };
  const currentCourse=boundCourse(modelList);
  const needsModel=!currentCourse||modelReadState!=="ready";
  async function loadModels(){
    const request=++modelReadSequence.current;
    setModelList(null);setModelReadState("reading");
    try {
      const list=await coreCommand<ModelConfiguration>("model_configuration_get");
      if(request!==modelReadSequence.current)return;
      if(list.workspace_id!==courseWorkspace||list.restore_epoch!==courseEpoch)throw new Error("model workspace changed");
      setModelList(list);setModelReadState(boundCourse(list)?"ready":"missing");
    }catch {if(request===modelReadSequence.current)setModelReadState("error");}
  }
  useEffect(()=>{
    if(!builderOpen||!courseWorkspace||!courseEpoch)return;
    void loadModels();
    const refresh=()=>void loadModels();
    window.addEventListener("archeaxis-model-configuration-saved",refresh);
    return()=>{modelReadSequence.current++;window.removeEventListener("archeaxis-model-configuration-saved",refresh);};
  },[builderOpen,courseWorkspace,courseEpoch]);
  const [applied, setApplied] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);
  const promptTrigger = useRef<HTMLButtonElement>(null);
  const [closingOld, setClosingOld] = useState<string | null>(null);
  const savedPrompt = working?.server?.state?.openmaic_prompt_draft;
  const matchesDraft = savedPrompt?.mode === mode && savedPrompt.original === requirement
    && sameValue(savedPrompt.material, material && documentPin(material));
  const goal = applied ?? requirement;
  const goalError = lessonPromptLimit(goal, mode);
  const [selectedOutline, setSelectedOutline] = useState<{doc: DocumentDto; origin: OpenedIn} | null>(null);
  const chapter = useRef<HTMLSelectElement>(null);
  const focusOpenedChapter = useRef(false);
  const [choice, setChoice] = useState<OutlineChoice | null>(null);
  const [scene, setScene] = useState<DocumentDto | null>(null);
  const [quizConsent, setQuizConsent] = useState<{key: string; basis: "outline" | "source"} | null>(null);
  const excerpt = material && outline && choice?.kind === "quiz" ? quizExcerpt(material, outline.doc) : null;
  const consentKey = working?.server && material && outline && choice && excerpt
    ? JSON.stringify([working.server.workspace_id, working.server.restore_epoch,
        documentPin(material), documentPin(outline.doc), choice.id, choice.index]) : null;
  const quizBasis = consentKey && quizConsent?.key === consentKey ? quizConsent.basis : null;
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [failure, setFailure] = useState<{cause:unknown; request?:string}|null>(null);
  const [activity, setActivity] = useState<"edit" | "generate" | "check" | null>(null);
  const busy = activity !== null;
  const [notice, setNotice] = useState<{ request: string; message: string } | null>(null);
  const lock = useRef(false), generation = useRef(0);

  useEffect(() => () => { generation.current++; onBusy(false); }, [onBusy]);

  async function run(task: (current: () => boolean) => Promise<void>, action:NonNullable<typeof activity> = "edit") {
    if (lock.current || blocked) return;
    lock.current = true;
    setActivity(action);
    onBusy(true);
    setFailure(null);
    setError("");
    const epoch = generation.current, current = () => epoch === generation.current;
    try { await task(current); }
    catch (e) {
      if (current()) {
        setFailure({cause:e});
        setError(e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) && !/[\n\r]|\b(?:Bearer|api[ _-]?key|sk-)/i.test(e.message)
          ? e.message : "操作未完成，已保留当前选择。");
      }
    }
    finally {
      if (current()) {
        lock.current = false;
        setActivity(null);
        onBusy(false);
      }
    }
  }

  async function load(more = false) {
    await run(async current => {
      setQuizConsent(null);
      const page = await coreCommand<DocumentsListDto>("documents_list", more && cursor ? { cursor } : {});
      if (!current()) return;
      if (!Array.isArray(page.documents) || (more && page.next_cursor === cursor)
        || new Set(page.documents.map(doc => doc.document_id)).size !== page.documents.length) {
        throw new Error("资料列表无法核对，请刷新后再试。");
      }
      setRows(previous => more ? [...previous, ...page.documents.filter(doc => !previous.some(old => old.document_id === doc.document_id))]
        : page.documents);
      setCursor(page.next_cursor);
      setStatus(page.documents.length || material ? "" : "这一页没有可选资料。");
    });
  }

  function selectSection(next: OutlineChoice | null) {
    setQuizConsent(null);
    setChoice(next);
    setScene(null);
    setStatus("");
    setFailure(null);
    setError("");
  }

  function resetOutline() {
    setOutline(null);
    selectSection(null);
  }

  async function restorePrompt() {
    if (!savedPrompt || !working?.server || pending || !ready) return;
    const { session, server } = working;
    await run(async current => {
      let source: DocumentDto | null = null;
      try {
        if (savedPrompt.material) source = await readSelectedMaterial(savedPrompt.material);
      } catch {
        throw new Error("无法核对草稿的固定版本。已保留当前输入。");
      }
      if (!current()) return;
      const view = session.getSnapshot();
      if (view.server?.workspace_id !== server.workspace_id || view.server.restore_epoch !== server.restore_epoch
        || view.state.pending_openmaic || !sameValue(view.state.openmaic_prompt_draft, savedPrompt)) {
        throw new Error("工作进度已变化，请重新核对草稿。");
      }
      setMaterial(source);
      setMode(savedPrompt.mode);
      setRequirement(savedPrompt.original);
      setApplied(null);
      resetOutline();
      setStatus("已恢复原文，可在「增强提示词」中查看候选。");
    });
  }

  async function loadStudyGoal(){
    const scope=working?.server;
    if(!scope||!material||goal.trim()||pending||outline||scene)return;
    await run(async current=>{
      const {savedLearningGoal}=await import("./StudyRecordReader");
      const text=await savedLearningGoal(material,scope).catch(()=>"");
      if(!current())return;
      const active=working?.session.getSnapshot().server;
      if(active?.workspace_id!==scope.workspace_id||active.restore_epoch!==scope.restore_epoch||active.recovery_requires_confirmation)return;
      if(!text.trim()){setStatus("本版没有可核对的学习目标，请直接填写。");return;}
      setRequirement(text);setStatus("已带入本版学习目标，请核对。");
    });
  }

  async function selectMaterial(documentId: string) {
    const server = working?.server;
    setSelectedOutline(null);
    setApplied(null);
    setConsent(null);
    setReviewName(null);
    setMaterial(null);
    resetOutline();
    const row = rows.find(item => item.document_id === documentId);
    if (!row) return;
    await run(async current => {
      const found = await readSelectedMaterial(row);
      if (!current()) return;
      setMaterial(found);
      if (server && isStoredOutline(found)) {
        setSelectedOutline({doc: found, origin: {workspace_id: server.workspace_id, restore_epoch: server.restore_epoch}});
      }
    });
  }

  async function readInWorkspace(pick: DocumentPin, origin: OpenedIn) {
    const same = (scope: WorkingRead | null) => !!scope && scope.workspace_id === origin.workspace_id
      && scope.restore_epoch === origin.restore_epoch && !scope.recovery_requires_confirmation && !scope.state.pending_openmaic;
    const active = () => {
      const view = working?.session.getSnapshot();
      return view && ["ready", "unsaved"].includes(view.status) && !view.state.pending_openmaic && same(view.server);
    };
    if (!active()) throw new Error("工作区已变化，请重新选择大纲。");
    const result = await readStoredOutline(pick);
    if (!same(await coreCommand<WorkingRead>("ui_state_read")) || !active()) {
      throw new Error("工作区已变化，请重新选择大纲。");
    }
    return result;
  }

  function outlineError(cause: unknown) {
    setFailure({cause});
    const reason = cause instanceof Error ? cause.message : "";
    setError(["工作区已变化，请重新选择大纲。", "大纲版本已变化，请重新核对。"].includes(reason)
      ? reason : "无法核对大纲或原资料的固定版本，未调用模型。");
  }

  async function openStoredOutline() {
    if (!selectedOutline || selectedOutline.doc !== material || pending || !ready) return;
    const { doc, origin } = selectedOutline;
    await run(async current => {
      if (requirement || applied !== null) throw new Error("请先保留并清空当前生成目标，再打开已存大纲。");
      try {
        const result = await readInWorkspace(documentPin(doc), origin);
        if (!current()) return;
        setMaterial(result.material);
        setConsent(null);
        setReviewName(null);
        setRequirement(result.requirement);
        setMode(result.mode);
        focusOpenedChapter.current = true;
        setOutline({ ...result.outline, openedIn: origin });
        setSelectedOutline(null);
        selectSection(null);
        setStatus("已打开固定大纲，请核对并选择章节。");
      } catch (cause) { if (current()) outlineError(cause); }
    });
  }

  function accept(result: Awaited<ReturnType<typeof checkGeneration>>) {
    setQuizConsent(null);
    if (result.stage === "outline") {
      setMode(result.mode);setRequirement(result.requirement);setApplied(null);
      setOutline({ doc: result.doc, choices: result.choices });
      setChoice(null);
      setStatus("大纲已保存并读回。");
    } else {
      setScene(result.doc);
      setStatus("课件已保存并读回。");
    }
  }

  async function submit(stage: "outline" | "scene") {
    if (!material || pending || !working?.server || !ready || needsReview || needsModel) return;
    const { session, server } = working;
    const prepare = stage === "outline" && !goalError ? () => prepareOutline(material, goal, mode)
      : stage === "scene" && outline && choice && canGenerateScene(choice)
        && (choice.kind !== "quiz" || quizBasis !== null)
        ? () => prepareScene(material, outline.doc, choice, quizBasis) : null;
    if (!prepare) return;
    await run(async current => {
      if (stage === "scene") setQuizConsent(null);
      if (stage === "scene" && outline?.openedIn) {
        try {
          const stored = await readInWorkspace(documentPin(outline.doc), outline.openedIn);
          if (!current()) return;
          if (!sameValue(documentPin(stored.material), documentPin(material)) || stored.requirement !== goal || stored.mode !== mode
            || !choice || !sameValue(stored.outline.choices[choice.index], choice)) throw new Error("章节不一致");
        } catch (cause) { if (current()) outlineError(cause); return; }
      }
      if(!modelList||!currentCourse)throw new Error("请先在模型与连接中保存课程深度模型。");
      const latest=await coreCommand<ModelConfiguration>("model_configuration_get");
      if(!current())return;
      const latestCourse=boundCourse(latest);
      if(!latestCourse||latest.revision!==modelList.revision||latest.workspace_id!==server.workspace_id||
         latest.restore_epoch!==server.restore_epoch||latest.workspace_id!==modelList.workspace_id||
         latest.restore_epoch!==modelList.restore_epoch||!sameValue(latestCourse,currentCourse)){
        setModelList(null);setModelReadState("missing");
        throw new Error("模型配置已变化，请重新读取。未发送生成请求。");
      }
      const selected:LocalLessonModel={model:latestCourse.profile.model,local_profile:{workspace_id:latest.workspace_id,restore_epoch:latest.restore_epoch,revision:latest.revision,profile_id:latestCourse.id}};
      const request = await prepare();
      if (requireReview && (!consent || !reviewed)) {
        throw new Error("请先读取本版校对结果。未发送生成请求。");
      }
      if (requireReview && consent) {
        const decision = await readReview(material,consent.scope,consent.issue_id);
        if (!current()) return;
        if (!decision.confirmed_for_course || decision.revision !== consent.revision
          || decision.record?.decision.target.quote !== consent.quote) {
          setConsent(null);
          throw new Error("资料校对已变化，未发送生成请求。请重新核对。");
        }
      }
      const descriptor = await describeGeneration(request, server.restore_epoch);
      if (!current()) return;
      const scope = session.getSnapshot().server;
      if (scope?.workspace_id !== server.workspace_id || scope.restore_epoch !== server.restore_epoch) {
        throw new Error("工作区身份已变化；课件请求尚未发送。");
      }
      await session.replaceOpenMaic(undefined, descriptor);
      if (!current()) return;
      setStatus(stage === "outline" ? "正在本机生成大纲…" : "正在本机生成课件…");
      let result: DocumentDto;
      try {
        result = await generateOpenMaic(request, selected, requireReview && consent
          ? {require_confirmed_review:true, confirmed_review:{issue_id:consent.issue_id, revision:consent.revision}}
          : {require_confirmed_review:false});
      } catch (e) {
        const failure = confirmedFailure(e);
        if (failure) await session.replaceOpenMaic(descriptor, { ...descriptor, observed_failure: failure });
        if (current()) {
          setStatus("");
          setFailure({cause:e, request:descriptor.request_id});
          if (e instanceof UnexpectedQuizSource) setError(e.message);
          if (e instanceof ApiError && e.openMaicReason) {
            if (e.openMaicReason === "MATERIAL_REVIEW_REQUIRED" || e.openMaicReason === "MATERIAL_REVIEW_CHANGED") setConsent(null);
            setNotice({ request: descriptor.request_id, message: modelMessages[e.openMaicReason] });
          }
        }
        return;
      }
      if (!current()) return;
      await session.replaceOpenMaic(descriptor, undefined);
      if (current()) accept(request.stage === "outline"
        ? { stage: "outline", doc: result, choices: outlineChoices(result, request),mode:request.mode,requirement:request.requirement }
        : { stage: "scene", doc: result });
    }, "generate");
  }

  async function verify() {
    if (!pending || !working || !ready) return;
    await run(async current => {
      let result: Awaited<ReturnType<typeof checkGeneration>>;
      try {
        result = await checkGeneration(pending);
      } catch (e) {
        if (current()) {
          // A missing result does not replace the original measured generation failure.
          const retain = e instanceof ApiError && e.status === 404 && !fromBackup
            && failure?.request === pending.request_id && failure.cause instanceof ApiError && failure.cause.openMaicMeasurements;
          setFailure(retain ? failure : {cause:e});
          const original = notice?.request === pending.request_id ? notice.message.split("。")[0] + "。" : "";
          const detail = e instanceof ApiError && e.status === 404
            ? "还没查到匹配的结果，已保留原请求。" : "无法核对原结果，已保留原请求。";
          setError(e instanceof UnexpectedQuizSource ? e.message : original + detail);
        }
        return;
      }
      if (!current()) return;
      const source = result.stage === "outline" && (!material || !sameValue(documentPin(material), pending.material))
        ? await readSelectedMaterial(pending.material) : null;
      if (!current()) return;
      await working.session.replaceOpenMaic(pending, undefined);
      if (!current()) return;
      if (source) setMaterial(source);
      accept(result);
    }, "check");
  }

  const fromBackup = !!pending && pending.origin_restore_epoch !== working?.server?.restore_epoch;
  const oldFailure = fromBackup && !!pending?.observed_failure && pending.observed_failure !== "timeout";
  async function allowNewAttempt() {
    if (!pending?.observed_failure || !working?.server || !ready) return;
    if (fromBackup && (!oldFailure || closingOld !== pending.request_id)) return;
    const { session, server } = working;
    await run(async current => {
      // Check for a late result before releasing a failed request. Only a
      // definite absence permits the operator to prepare another request.
      try {
        await checkGeneration(pending);
        if (current()) setError("已找到结果，请核对。已保留原请求。");
        return;
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 404)) {
          throw new Error("无法确认原结果是否已保存，已保留原请求。");
        }
      }
      if (!current()) return;
      let restored: Awaited<ReturnType<typeof recoverSceneInput>> | undefined;
      if (!fromBackup && pending.target.kind === "scene") {
        try { restored = await recoverSceneInput(pending); }
        catch { throw new Error("无法核对资料、大纲或章节，已保留原请求。"); }
      }
      if (!current()) return;
      const scope = session.getSnapshot().server;
      if (scope?.workspace_id !== server.workspace_id || scope.restore_epoch !== server.restore_epoch
        || !sameValue(scope.state.pending_openmaic, pending)) {
        throw new Error("工作区或恢复版本已变化，已保留原请求。");
      }
      await session.replaceOpenMaic(pending, undefined);
      if (!current()) return;
      if (fromBackup) {
        // Only a recorded failure can be ended. A 404 in a restored copy says nothing about
        // the previous workspace. Never replay the old request, material or authorization.
        setMaterial(pinnedMaterial??null);
        setConsent(null);
        setReviewName(null);
        setApplied(null);
        setRequirement(initialGoal);
        resetOutline();
        setStatus("旧失败请求已结束。请重新选择资料。");
      } else if (restored) {
        const { material, mode, requirement, outline, choice } = restored;
        setRows(previous => [material, ...previous.filter(row => row.document_id !== material.document_id)]);
        setMaterial(material);
        setMode(mode);
        setRequirement(requirement);
        setApplied(null);
        setOutline(outline);
        setConsent(null);
        setQuizConsent(null);
        setChoice(choice);
        setScene(null);
        setStatus("已恢复原资料、大纲和章节。请核对后再生成。");
      } else {
        setStatus(material ? "可以审阅原设置，准备另一次生成。" : "原请求未生成大纲，请重新选择资料并填写目标。");
      }
    }, "check");
  }

  const inputDisabled = blocked || busy || !!pending;
  // A refreshed page may contain a newer version of the same document.
  const pinOutsideList = material && !rows.some(row => row.document_id === material.document_id
    && row.version === material.version && row.content_sha256 === material.content_sha256);
  const hasMaterials = rows.length > 0 || !!material;
  const stage = scene ? "课件已保存并读回。"
    : excerpt && !quizBasis ? "请选择出题依据"
    : outline ? (choice ? "待生成章节" : "大纲已保存，请选择章节。")
    : material ? (goal.trim() ? goalError ?? "待生成大纲" : "填写生成目标") : "";
  const checking = !!pending && activity!=="generate";
  const requestFailure = failure?.request && (fromBackup || failure.request !== pending?.request_id)
    ? undefined : failure?.cause;
  const measurements = requestFailure instanceof ApiError ? requestFailure.openMaicMeasurements : undefined;
  const progress = activity==="check" ? "正在核对原生成结果…" : pending && checking
    ? pending.observed_failure
      ? notice?.request === pending.request_id ? notice.message : failureMessages[pending.observed_failure]
      : "原请求结果未知。请先核对，不会自动重试。"
    : status || stage;
  useEffect(()=>{onGoalDirty?.(!outline&&!scene&&(requirement!==initialGoal||!!applied));},[outline,scene,requirement,initialGoal,applied,onGoalDirty]);
  const editor = useRef<HTMLDetailsElement>(null);
  useEffect(()=>{
    if(openRequest && editor.current) editor.current.open=true;
  },[openRequest]);
  useEffect(()=>{if(pinnedMaterial&&editor.current){editor.current.open=true;editor.current.scrollIntoView?.({block:"nearest"});}},[pinnedMaterial]);
  useEffect(() => {
    if (!focusOpenedChapter.current || inputDisabled) return;
    focusOpenedChapter.current = false;
    // Wait for the field to unlock, without interrupting someone who moved on.
    if (outline?.openedIn && editor.current?.open && document.activeElement === document.body) chapter.current?.focus();
  }, [inputDisabled, outline]);
  const trigger = useRef<HTMLElement>(null);
  useEffect(() => {
    if (openedScene && editor.current) {
      setQuizConsent(null);
      editor.current.open = false;
    }
  }, [openedScene]);
  if(pinnedMaterial&&pending&&!sameValue(documentPin(pinnedMaterial),pending.material))
    return <p role="status">另一份材料有未确认的课件请求。请到课堂核对，当前输入已保留。</p>;
  return <details className="lesson-builder" ref={editor} onToggle={event=>setBuilderOpen(event.currentTarget.open)} onKeyDown={event => {
    if (!event.currentTarget.contains(event.target as Node) || event.key !== "Escape" || event.defaultPrevented || (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) || !event.currentTarget.open) return;
    event.stopPropagation();
    event.preventDefault();
    setQuizConsent(null);
    event.currentTarget.open = false;
    trigger.current?.focus();
  }}>
    <summary ref={trigger} onClick={() => { if (editor.current?.open) setQuizConsent(null); }}><AaosIcon name="Knowledge" size={18} />从资料生成课件<AaosIcon name="Expand" size={16} /></summary>
    <section className="lesson-build-content" aria-label="本地课件生成" aria-busy={busy}>
      {(!checking || material) && <>
        <div className="lesson-build-source">
          {pinnedMaterial&&<p>已固定《{documentDisplayTitle(pinnedMaterial.title)}》第 {pinnedMaterial.version} 版。先核对目标，再生成大纲。</p>}
          {guided && <p>选择资料库中已确认的资料，读取本版校对结果，再使用设置中已绑定的课程模型。阅读知识无需建课。</p>}
          <details><summary>生成前检查</summary><p>需要本机模型和课程组件。可到「设置 → 模型」检查服务。大纲、出题和讲解分别生成，某一步失败时保留已保存的内容。也可返回材料，用本地题库练习。</p></details>
          {!pinnedMaterial&&<><div className="lesson-build-intro">
            {hasMaterials ? <label htmlFor={id+"-material"}>用于生成的资料</label> : <p>在本机生成，内容由你核对。</p>}
            <button type="button" disabled={inputDisabled} onClick={() => void load()}>读取可用资料</button>
          </div>
          {hasMaterials && <select id={`${id}-material`} value={pinOutsideList ? `${id}-pinned` : material?.document_id ?? ""} disabled={inputDisabled}
              onChange={event => void selectMaterial(event.target.value)}>
              <option value="">请选择已保存资料</option>
              {pinOutsideList && <option value={`${id}-pinned`} disabled>{documentDisplayTitle(material.title)} · v{material.version}（已固定）</option>}
              {rows.map(row => <option key={row.document_id} value={row.document_id}>{documentDisplayTitle(row.title)} · v{row.version}</option>)}
            </select>}
          {cursor && <button type="button" disabled={inputDisabled} onClick={() => void load(true)}>读取更多资料</button>}</>}
          {selectedOutline && selectedOutline.doc === material && !pending && !outline && !scene &&
            <button type="button" disabled={inputDisabled || !ready} onClick={() => void openStoredOutline()}>打开已存大纲</button>}
          {guided && material && !pending && !scene && !material.source_id && <p role="status">
            {selectedOutline ? "请先打开已存大纲，核对原资料。" : "此文档未绑定原件。请选择带原件的已核资料。"}
          </p>}
          {material && !pending && !scene && (material.source_id || (!guided && requireReview)) && <div>
            {boundReview ? <p>本章沿用原大纲的资料校对决定。{!reviewed && "生成前请读取原记录。"}</p> :
            !guided && <label><input type="checkbox" disabled={inputDisabled} checked={reviewName !== null}
              onChange={e=>{setReviewName(e.target.checked ? "" : null);setConsent(null);}}/>使用已确认的资料校对结果</label>}
            {requireReview && <>
              {!boundReview && <label>资料库中的疑点名称 <input value={reviewName ?? ""} disabled={inputDisabled} maxLength={120}
                onChange={e=>{setReviewName(e.target.value);setConsent(null);}}/></label>}
              <button type="button" disabled={inputDisabled || !ready || (!boundReview && !reviewName?.trim())} onClick={()=>void chooseReview()}>
                {boundReview ? "读取原校对记录" : "读取本版校对结果"}
              </button>
              {reviewed && consent && <p>已确认 · 第 {material.version} 版 · {consent.quote}</p>}
            </>}
          </div>}
          <div className="lesson-goal-head">
            <label htmlFor={id+"-objective"}>生成目标</label>
            {material&&!goal.trim()&&!pending&&!outline&&!scene&&<button type="button" disabled={inputDisabled||!ready} onClick={()=>void loadStudyGoal()}>使用本版学习目标</button>}
            {!pinnedMaterial && savedPrompt && !matchesDraft && <button type="button" disabled={inputDisabled || !ready}
              onClick={() => void restorePrompt()}>恢复草稿</button>}
            {applied !== null && <button type="button" disabled={inputDisabled}
              onClick={() => { promptTrigger.current?.focus(); setApplied(null); resetOutline(); }}>撤销应用</button>}
            <button ref={promptTrigger} type="button" disabled={inputDisabled} onClick={() => setComparing(true)}>增强提示词</button>
          </div>
          <textarea id={id+"-objective"} value={goal} rows={4} disabled={inputDisabled}
            placeholder="写下要讲解的问题、学习对象和重点"
            onChange={event => {
              if (applied === null) setRequirement(event.target.value);
              else setApplied(event.target.value);
              resetOutline();
            }} />
          {working?.server?.openmaic_prompt_unavailable && <p role="alert">已存草稿暂不可读，原记录会保留。</p>}
          {comparing && <LessonPromptDialog original={requirement}
            initial={applied ?? (matchesDraft ? savedPrompt.candidate : null)} mode={mode} material={material}
            onClose={() => setComparing(false)} onApply={text => {
              setApplied(text);
              setComparing(false);
              resetOutline();
            }} />}
        </div>
        {material && <div className="lesson-build-options">
          {!scene&&<div className="lesson-build-meta">
            <span aria-live="polite">{modelReadState==="reading"?"正在读取课程模型…":currentCourse&&modelReadState==="ready"?`已绑定课程模型：${currentCourse.profile.model}（深度）`:modelReadState==="error"?"课程模型读取失败，请重新读取。":"尚未绑定可执行的课程深度模型，请在设置中配置。"}</span>
            <button type="button" disabled={inputDisabled||modelReadState==="reading"} onClick={()=>void loadModels()}>重新读取课程模型</button>
            {onOpenModelSettings&&<button type="button" disabled={inputDisabled} onClick={onOpenModelSettings}>前往模型与连接</button>}
          </div>}
          <label htmlFor={`${id}-mode`}><span>大纲类型</span>
            <select id={`${id}-mode`} value={mode} disabled={inputDisabled}
              onChange={event => { setApplied(null); setMode(event.target.value === "interactive" ? "interactive" : "lesson"); resetOutline(); }}>
              <option value="lesson">课程大纲</option><option value="interactive">交互大纲</option>
            </select>
          </label>
          {outline && <>
            <label htmlFor={`${id}-section`}>要生成的章节
              <select ref={chapter} id={`${id}-section`} value={choice?.id ?? ""} disabled={inputDisabled}
                onChange={event => selectSection(outline.choices.find(row => row.id === event.target.value) ?? null)}>
                <option value="">请选择大纲章节</option>
                {outline.choices.map(row => <option key={row.id} value={row.id} disabled={!canGenerateScene(row)}>
                  {row.title} · {sceneKinds[row.kind] ?? "此类型暂不可生成"}
                </option>)}
              </select>
            </label>
            <p className="lesson-build-meta" title={documentDisplayTitle(outline.doc.title)}>
              固定大纲 {documentDisplayTitle(outline.doc.title, true)} · v{outline.doc.version}
            </p>
            {choice?.kind==="slide" && !pending && !scene &&
              <p className="lesson-build-meta">幻灯片只使用大纲。生成后可对照固定材料核实内容。</p>}
            {choice?.kind==="quiz" && !pending && !scene &&
              <p className="lesson-build-meta">出题和讲解分两次调用本机模型。讲解失败时仍可保留测验。</p>}
            {excerpt && material && !pending && !scene && <div className="lesson-build-basis" role="radiogroup" aria-label="本次在本机出题的依据">
              <label className="lesson-build-pin">
                <input type="radio" name={id+"-basis"} disabled={inputDisabled || !ready || !consentKey} checked={quizBasis === "outline"}
                  onChange={() => consentKey && setQuizConsent({key:consentKey, basis:"outline"})} />
                只用大纲
              </label>
              {"error" in excerpt ? <p role="alert">{excerpt.error}</p> : <>
                <label className="lesson-build-pin">
                  <input type="radio" name={id+"-basis"} disabled={inputDisabled || !ready || !consentKey} checked={quizBasis === "source"}
                    onChange={() => consentKey && setQuizConsent({key:consentKey, basis:"source"})} />
                  使用固定原文
                </label>
                <details className="lesson-build-meta">
                  <summary>查看出题原文 · {documentDisplayTitle(material.title)} · v{material.version} · {excerpt.bytes} 字节</summary>
                  <textarea aria-label="本次出题原文" readOnly value={excerpt.text} rows={4} />
                </details>
              </>}
            </div>}
          </>}
        </div>}
      </>}
      {!pinnedMaterial && savedPrompt && (!matchesDraft || pending) && <details className="lesson-saved-preview">
        <summary>查看已存草稿</summary>
        <p>{savedPrompt.material
          ? <>固定资料 <code>{savedPrompt.material.document_id}</code> · v{savedPrompt.material.version}</>
          : "资料待确认"}</p>
        <label>已存原文<textarea className="aaos-input" readOnly value={savedPrompt.original} /></label>
        {savedPrompt.candidate != null && <label>已存候选<textarea className="aaos-input" readOnly value={savedPrompt.candidate} /></label>}
      </details>}
      {(material || pending || progress || error) && <div className="lesson-build-actions" role="group" aria-label="生成进度">
        <div className="lesson-build-state">
          {material && <p className="lesson-build-pin"><AaosIcon name="Source" size={15} />
            <span>使用固定版本 {documentDisplayTitle(material.title)} · v{material.version}</span></p>}
          {error ? <p role="alert">{error}</p> : progress && <p role="status">{progress}</p>}
          {pending&&checking&&pending.observed_failure&&!fromBackup&&<p>请先核对原生成结果，这一步不会重发。若未找到，请检查本机模型和课程组件，再决定是否准备新请求。原材料和已保存的内容仍可阅读。</p>}
          {pending && checking ?
            <RawReceiptButton label="课件生成请求" failure={requestFailure} payload={{
              request_id:pending.request_id, stage:pending.target.kind, observed_failure:pending.observed_failure,
              ...(measurements ? { model: measurements } : {}),
            }}/>
            : failure && <RawReceiptButton label="课件操作错误详情" payload={failure.cause}/>}

        </div>
        {pending && checking ? <>
          <button type="button" className="lesson-build-primary" disabled={blocked || busy || !ready} onClick={() => void verify()}>核对原生成结果</button>
          {pending.observed_failure && !fromBackup && <button type="button" disabled={blocked || busy || !ready}
            onClick={() => void allowNewAttempt()}>准备新的生成请求</button>}
          {oldFailure && <button type="button" disabled={blocked || busy || !ready}
            onClick={() => setClosingOld(pending.request_id)}>结束旧失败请求</button>}
          {closingOld === pending.request_id && oldFailure && <AaosDialog open title="结束旧失败请求？"
            description="只核对恢复库。结束后需重新选择资料，不会重发请求。"
            onOpenChange={open => { if (!open) setClosingOld(null); }}>
            <div className="aaos-dialog-actions">
              <AaosButton onClick={() => setClosingOld(null)}>保留请求</AaosButton>
              <RawReceiptButton label="课件生成请求" payload={{request_id:pending.request_id, stage:pending.target.kind, observed_failure:pending.observed_failure}}/>
              <AaosButton onClick={() => { setClosingOld(null); void allowNewAttempt(); }}>确认结束</AaosButton>
            </div>
          </AaosDialog>}
        </> : material && !outline && !scene ?
          <button type="button" className="lesson-build-primary" disabled={inputDisabled || !ready || needsReview || !!goalError || needsModel}
            onClick={() => void submit("outline")}>确认在本机生成大纲</button>
          : outline && !scene ?
            <button type="button" className="lesson-build-primary" disabled={inputDisabled || !ready || needsReview || needsModel || !choice || !canGenerateScene(choice)
                || (choice.kind === "quiz" && !quizBasis)}
              onClick={() => void submit("scene")}>确认在本机生成所选章节</button>
            : scene && <button type="button" className="lesson-build-primary" disabled={blocked || busy}
              onClick={() => onOpen(documentPin(scene))}>打开本次生成的课件</button>}
      </div>}
    </section>
  </details>;
}

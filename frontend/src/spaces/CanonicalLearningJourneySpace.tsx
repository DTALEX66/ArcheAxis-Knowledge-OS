import { useResourceLanding } from "../presentation/personalAssetVisit";
import { BookOpen, ChevronRight, FolderOpen, GraduationCap, NotebookPen, Presentation } from "lucide-react";
import { lazy, Suspense, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { CourseSourceOrigin, SourceJourneyTarget } from "../presentation/sourceJourney";
import { courseLearningTarget } from "../presentation/courseLearningTarget";
import { coreCommand } from "../api/core";
import { coreFailureReason } from "../presentation/labels";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import { readCurrentness } from "../components/KnowledgeCurrentnessNotice";
import { KnowledgeCoursePanel } from "../components/KnowledgeCoursePanel";
import type { ObjectReference } from "../api/generated/research-contract";
import type { DocumentSummaryDto } from "../api/generated/core-contract";
import { useLearningStart } from "./useLearningStart";
import type { InteractiveSceneTarget } from "../presentation/openMaicSceneReader";
import { LearningContentVisible } from "./LearningLibraryTabs";
import { CanonicalLearningSpace } from "./CanonicalLearningSpace";
import type { LearningDraft } from "../presentation/coreWorkingState";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { EmptyState } from "../design-system/shell";
import { AaosButton } from "../design-system/AaosPrimitives";
import type { ObjectTrailLevel } from "../components/NavTrail";
import { OpenDesignCoursePath } from "../design-system/OpenDesignCoursePath";
import "./stitch-learning.css";

type CourseRow = { manifest_id: string; title: string; stale: boolean; status: "candidate"; human_review_required: true };
type KnowledgeRow = { knowledge_id: string; head: string };
import type { PblPracticeSnapshot } from "../api/generated/teaching-contract";

const CoursePreview = lazy(() => import("../components/ImportedCoursePanel").then(module => ({ default: module.CoursePreview })));
const VisualPptxCourse = lazy(() => import("../components/VisualPptxCourse").then(module => ({ default: module.VisualPptxCourse })));
const ImportedCoursePanel = lazy(() => import("../components/ImportedCoursePanel").then(module => ({ default: module.ImportedCoursePanel })));
const H5pContinuationPanel = lazy(() => import("../components/H5pContinuationPanel").then(module => ({ default: module.H5pContinuationPanel })));
const OpenMaicScenePanel = lazy(() => import("../components/OpenMaicScenePanel").then(module => ({ default: module.OpenMaicScenePanel })));
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid learning projection");
  return value as Record<string, unknown>;
}
function coursePage(value: unknown): { items: CourseRow[]; next: string | null } {
  const result = record(value);
  if (!Array.isArray(result.items) || result.items.length > 20 || !(result.next_cursor === null || typeof result.next_cursor === "string")) throw new Error("invalid course page");
  const items = result.items.map(record);
  if (items.some(item => typeof item.manifest_id !== "string" || !item.manifest_id || typeof item.title !== "string"
    || typeof item.stale !== "boolean" || item.status !== "candidate" || item.human_review_required !== true)
    || new Set(items.map(item => item.manifest_id)).size !== items.length) throw new Error("invalid course identity");
  return { items: items as CourseRow[], next: result.next_cursor as string | null };
}
type ShelfEntry = {
  identity:string;
  title:string;
  hint:string;
  kind:"position"|"course"|"material";
  open:(origin:HTMLButtonElement)=>void;
};

// Use only actions supplied by the existing course player and page router.
// A catalog order is not evidence of which lesson was read most recently.
function LearningShelf({entries,blocked,openPage}:{entries:ShelfEntry[];blocked:boolean;openPage:(page:string)=>void}){
  const [choice,setFilter]=useState<"all"|"course"|"material">("all");
  const hasCourses=entries.some(row=>row.kind!=="material");
  const filter=hasCourses?choice:"all";
  const shown=entries.filter(row=>filter==="all"||(filter==="material"?row.kind==="material":row.kind!=="material"));
  const tabs=[["all","全部"],["course","课件"],["material","资料与目标"]] as const;
  return <section className="learning-shelf" aria-label="我的学习" data-context-surface="learning" data-context-identity={filter}>
    <header className="learning-shelf-heading">
      <h3>我的学习</h3>
      {hasCourses&&<div role="group" aria-label="筛选学习内容">
        {tabs.map(([value,label])=><button key={value} type="button" data-context-command="filter"
          data-context-label={value==="all"?"显示全部学习内容":`只显示${label}`} aria-pressed={filter===value} onClick={()=>setFilter(value)}>{label}</button>)}
      </div>}
    </header>
    <ul>{shown.map(row=>{
      const Icon=row.kind==="position"?BookOpen:row.kind==="course"?Presentation:row.identity==="02"?FolderOpen:NotebookPen;
      return <li key={row.identity} data-context-surface="learning" data-context-identity={row.identity}>
        <button type="button" disabled={blocked} data-context-command={row.kind==="position"?"resume":"open"}
          data-context-label={row.kind==="position"?"继续此课时":row.kind==="course"?"打开此课件":row.title}
          onClick={event=>row.open(event.currentTarget)}>
          <span className="learning-shelf-icon"><Icon aria-hidden size={20}/></span>
          <span><strong>{row.title}</strong><small>{row.hint}</small></span>
          <ChevronRight size={16} aria-hidden/>
        </button>
      </li>;
    })}</ul>
    <footer><button type="button" data-context-command="open" disabled={blocked} onClick={()=>openPage("07")}>
      <GraduationCap size={17} aria-hidden/>浏览课程目录<ChevronRight size={16} aria-hidden/>
    </button>
    <button type="button" data-context-command="history" disabled={blocked} onClick={()=>openPage("10")}>学习内容与版本</button></footer>
  </section>;
}

/** One canonical course/learning journey shared by semantic pages 06 and 07. */
export function CanonicalLearningJourneySpace({ onOpenModelSettings, onOpenReference, reviewRequest, pageId = "06", libraryTabs = false, onOpenPage, onTrail, initialItemKey, onLearningItem, onResumePractice, onOpenPracticePreparation, onReadSource, sourceVisitActive, courseReturn, consumeCourseReturn, activationRevision, interactiveRequest }: {
  onOpenModelSettings?:()=>void;
  onOpenReference?:(reference:ObjectReference,sha:string)=>void;
  reviewRequest?:number; pageId?: string; libraryTabs?: boolean; onOpenPage?: (id: string) => void; onTrail?: (levels: readonly ObjectTrailLevel[]) => void;
  initialItemKey?: string; onLearningItem?:(key:string)=>void;
  onResumePractice?:(draft:LearningDraft)=>void;
  onOpenPracticePreparation?: (preparation: PblPracticeSnapshot) => void;
  onReadSource?: (target: SourceJourneyTarget) => boolean;
  sourceVisitActive?: boolean;
  courseReturn?: CourseSourceOrigin;
  consumeCourseReturn?: (receipt: CourseSourceOrigin) => void;
  activationRevision?: number;
  interactiveRequest?: {target:InteractiveSceneTarget;sequence:number};
}) {
  const [learningPane, setLearningPane] = useState<"courses"|"review"|"sources"|"imports"|"external"|"context">(pageId === "07" ? "courses" : "review");
  // 06 and 07 reuse the same retained panel. Expose the destination before
  // the shell focuses a heading, so the previous heading cannot take focus.
  useLayoutEffect(() => { setLearningPane(pageId === "07" ? "courses" : "review"); }, [pageId,reviewRequest]);
  const stageContent=useRef<HTMLDivElement>(null),paneOpener=useRef<HTMLElement|null>(null);
  function showLearningPane(next:typeof learningPane){
    if(next===learningPane)return;
    if(next==="imports")setClassroomVisited(true);
    if(next==="external")setExternalCourseOpen(true);
    const focused=document.activeElement;
    paneOpener.current=focused instanceof HTMLElement&&stageContent.current?.contains(focused)?focused:null;
    setLearningPane(next);
  }
  useLayoutEffect(()=>{
    const opener=paneOpener.current;paneOpener.current=null;
    if(opener?.closest(".stitch-learning-stage[hidden]")&&stageContent.current?.contains(opener))stageContent.current.querySelector<HTMLElement>(".stitch-learning-stage:not([hidden])")?.focus({preventScroll:true});
  },[learningPane]);
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [sourceChoice, setSourceChoice] = useState<{ id:string; epoch:number; issue?:string }>();
  const [results, setResults] = useState<KnowledgeRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [knowledgeId, setKnowledgeId] = useState<string>();
  const [knowledgeTitle, setKnowledgeTitle] = useState("");
  const [courseId, setCourseId] = useState<string>();
  const [returnItemKey, setReturnItemKey] = useState<string>();
  const [courseRead, setCourseRead] = useState(0);
  const [adoption,setAdoption]=useState<{receipt:CourseSourceOrigin;serial:number}>();
  useEffect(()=>{
    if(!courseReturn || !sourceVisitActive || adoption?.receipt===courseReturn)return;
    setLearningPane("courses");
    setCourseId(courseReturn.courseId);
    setKnowledgeId(courseReturn.knowledgeId);
    setReturnItemKey(`course:${courseReturn.courseId}:artifact:${courseReturn.artifactId}`);
    setAdoption(previous=>({receipt:courseReturn,serial:(previous?.serial??0)+1}));
  },[courseReturn,sourceVisitActive,adoption]);
  const [externalCourseOpen, setExternalCourseOpen] = useState(false);
  const [requestedCourseware,setRequestedCourseware]=useState<DocumentSummaryDto>();
  const [classroomVisited, setClassroomVisited] = useState(false);
  const [buildRequest,requestBuild]=useState(0);
  const [itemKey, setItemKey] = useState<string | undefined>(initialItemKey);
  const working = useOptionalCoreWorkingState();
  useEffect(() => {
    if (itemKey) return;
    const pending = Object.values(working?.state.pending_reviews ?? {});
    const drafts = Object.values(working?.state.learning_drafts ?? {}).filter(draft=>draft.answer.trim());
    if (pending.length === 1) setItemKey(pending[0].item_key);
    else if (!pending.length && drafts.length===1) setItemKey(drafts[0].item_key);
  }, [itemKey, working?.state.pending_reviews, working?.state.learning_drafts]);
  useEffect(()=>{if(initialItemKey)setItemKey(initialItemKey);},[initialItemKey]);
  type ReadFailure = { label: string; message: string; cause: unknown };
  const [catalogFailure, setCatalogFailure] = useState<ReadFailure | null>(null);
  const [sourceFailure, setSourceFailure] = useState<ReadFailure | null>(null);
  const failure = learningPane === "sources" ? sourceFailure : learningPane === "courses" ? catalogFailure : null;
  const reason = failure && coreFailureReason(failure.cause);
  const catalogEpoch = useRef(0), sourceEpoch = useRef(0);
  async function load(next?: string) {
    const epoch = ++catalogEpoch.current;
    setLoading(true); setCatalogFailure(null);
    try {
      const page = coursePage(await coreCommand("course_list", next ? { cursor: next } : {}));
      if (epoch !== catalogEpoch.current) return;
      setCourses(previous => next ? [...previous, ...page.items.filter(item => !previous.some(row => row.manifest_id === item.manifest_id))] : page.items);
      setCursor(page.next); setLoaded(true);
    } catch (error) {
      if (epoch === catalogEpoch.current) {
        setLoaded(false);
        setCatalogFailure({ label: "课程列表读取失败", message: "课程列表读取失败，请重试。", cause: error });
      }
    } finally { if (epoch === catalogEpoch.current) setLoading(false); }
  }
  useEffect(() => { void load(); return () => { catalogEpoch.current++; sourceEpoch.current++; }; }, []);
  // A later search or a return to the catalogue supersedes pending selection reads.
  useLayoutEffect(() => {
    if (learningPane !== "sources") {
      sourceEpoch.current++;
      setSourceChoice(undefined);
      setSearching(false);
    }
  }, [learningPane]);
  async function search() {
    setSourceChoice(undefined); setResults([]);
    const epoch = ++sourceEpoch.current; setSearching(true); setSourceFailure(null); setSearched(false);
    try {
      const value = record(await coreCommand("search", { q: query, active_only: true }));
      if (!Array.isArray(value.items)) throw new Error("invalid knowledge results");
      const found = value.items.map(record);
      if (found.some(item => typeof item.knowledge_id !== "string" || typeof item.head !== "string")) throw new Error("invalid knowledge identity");
      if (epoch === sourceEpoch.current) { setResults(found as KnowledgeRow[]); setSearched(true); }
    } catch (error) { if (epoch === sourceEpoch.current) { setSourceFailure({ label: "课程来源搜索失败", message: "知识搜索未完成，请重试。", cause: error }); } }
    finally { if (epoch === sourceEpoch.current) setSearching(false); }
  }
  async function chooseKnowledge(row: KnowledgeRow) {
    const epoch = ++sourceEpoch.current; setSearching(true); setSourceFailure(null); setSourceChoice(undefined);
    try {
      const knowledge = record(await coreCommand("knowledge_get", { id: row.knowledge_id }));
      if (knowledge.knowledge_id !== row.knowledge_id || knowledge.status !== "accepted") throw new Error("course requires accepted knowledge");
      if (epoch !== sourceEpoch.current) return;
      const id = row.knowledge_id;
      if (typeof knowledge.source_id !== "string" || !knowledge.source_id.trim()
        || typeof knowledge.anchor_id !== "string" || !knowledge.anchor_id.trim()) {
        setSourceChoice({id, epoch, issue:"这条知识未关联来源位置。请选择能回查出处的知识。"});
        return;
      }
      const proof = readCurrentness(await coreCommand("knowledge_qualification", {id}), id);
      if (epoch !== sourceEpoch.current) return;
      if (!proof.active || proof.currentness !== "current" || proof.status !== "accepted") {
        setSourceChoice({id, epoch, issue:"这条知识已不再适用，请重新搜索当前版本。"});
        return;
      }
      if (libraryTabs && pageId === "07") {
        setSourceChoice({id, epoch});
        return;
      }
      setReturnItemKey(undefined); setKnowledgeId(id); setKnowledgeTitle(row.head); setCourseId(undefined); setItemKey(undefined);
      showLearningPane("courses");onOpenPage?.("07");
    } catch (error) { if (epoch === sourceEpoch.current) { setSourceFailure({ label: "课程来源核对失败", message: "此知识暂不能用于生成课程，请核对来源。", cause: error }); } }
    finally { if (epoch === sourceEpoch.current) setSearching(false); }
  }
  function chooseCourse(row: CourseRow) {
    sourceEpoch.current++; setReturnItemKey(undefined); setSearching(false); setKnowledgeId(undefined); setCourseId(row.manifest_id); setItemKey(undefined); setSourceFailure(null);
    if(pageId!=="07")onOpenPage?.("07");
  }
  function returnCourse(key: string, knowledgeId: string, knowledgeVersion: string) {
    const target = courseLearningTarget(key);
    if (!target || !knowledgeId || knowledgeVersion !== knowledgeId) return;
    sourceEpoch.current++; setSearching(false); setKnowledgeId(knowledgeId); setKnowledgeTitle("");
    setCourseId(target.courseId); setReturnItemKey(key); setCourseRead(value => value + 1);
    setSourceFailure(null); showLearningPane("courses");onOpenPage?.("07");
  }
  const start=useLearningStart({enabled:libraryTabs, page:pageId, activation:activationRevision, hasCourses:courses.length>0, onOpenPage,onReadSource,onOpenReference});
  const [answersDirty,setAnswersDirty]=useState(false);
  const [externalAnswersDirty,setExternalAnswersDirty]=useState(false);
  const [sceneState,setSceneState]=useState<"ready"|"busy"|"dirty">("ready");
  const [importsSceneState,setImportsSceneState]=useState<"ready"|"busy"|"dirty">("ready");
  const sceneBlocked=!!start.current && "scene" in start.current && sceneState!=="ready";
  const cannotLeave=answersDirty || sceneBlocked || (learningPane === "external" && externalAnswersDirty);
  const handledInteractive=useRef<number>();
  const [interactiveError,setInteractiveError]=useState("");
  useEffect(()=>{
    if(!sourceVisitActive||pageId!=="07"||!interactiveRequest||handledInteractive.current===interactiveRequest.sequence)return;
    if(cannotLeave||importsSceneState!=="ready"){handledInteractive.current=interactiveRequest.sequence;setInteractiveError("请先保存或核对当前作答与课件进度；若原场景在课程工具中，请返回浏览已存课件。之后从互动课件目录重新选择。");return;}
    if(start.openInteractiveScene(interactiveRequest.target)){handledInteractive.current=interactiveRequest.sequence;setInteractiveError("");}
  },[sourceVisitActive,pageId,interactiveRequest,cannotLeave,importsSceneState,start]);
  const resourceRequest=useResourceLanding(pageId);
  const handledResource=useRef<typeof resourceRequest>(undefined);
  const visibleInLibrary=useContext(LearningContentVisible);
  useEffect(()=>{
    if(!resourceRequest||handledResource.current===resourceRequest||resourceRequest.kind==="section")return;
    // Fixed learning details are read in the active SpaceView dialog. Leave
    // retained editors and their drafts alone, including while the rail is hidden.
    if(resourceRequest.kind==="document"&&!["course","progress","classroom","courseware"].includes(resourceRequest.category))return;
    if(!visibleInLibrary)return;
    if(cannotLeave||externalAnswersDirty||importsSceneState!=="ready"){
      handledResource.current=resourceRequest;
      setInteractiveError("请先保存或核对当前作答与课件进度，再从我的资源打开。");
      return;
    }
    // A fixed selection can lie beyond the first catalog page. Its owner
    // verifies the supplied version directly, without substituting a list row.
    if(resourceRequest.kind==="document"&&(resourceRequest.category==="classroom"||resourceRequest.category==="courseware")){
      if(start.opening||working?.status==="loading")return;
      handledResource.current=resourceRequest;
      if(!start.canOpenFixed||pageId!=="07"){
        setInteractiveError("当前工作区无法核对这份课件，请返回我的资源查看固定版本。");
        return;
      }
      setInteractiveError("");
      if(resourceRequest.category==="classroom")start.openFixedScene(resourceRequest.row);
      else{
        if(start.visible)start.close();
        setRequestedCourseware(resourceRequest.row);
        showLearningPane("external");
      }
      return;
    }
    if(resourceRequest.kind==="document"){
      if(start.opening||working?.status==="loading")return;
      if(!start.canOpenFixed){
        handledResource.current=resourceRequest;
        setInteractiveError("当前工作区无法核对这份课程记录，请返回我的资源查看固定版本。");
        return;
      }
      if(!start.catalog)return;
    }
    handledResource.current=resourceRequest;
    setInteractiveError("");
    if(resourceRequest.kind==="course"){
      if(start.visible)start.close();
      sourceEpoch.current++;
      setSearching(false);setKnowledgeId(undefined);setKnowledgeTitle("");setSourceFailure(null);
      setCourseId(resourceRequest.courseId);
      setReturnItemKey(`course:${resourceRequest.courseId}:artifact:${resourceRequest.artifactId}`);
      setCourseRead(value=>value+1);
      setLearningPane("courses");setAdoption(undefined);
    }else if(resourceRequest.kind==="review"){
      if(start.visible)start.close();
      setLearningPane("review");setItemKey(resourceRequest.itemKey);
    }else if(resourceRequest.kind==="document"){
      void start.open(resourceRequest.row,resourceRequest.category==="progress");
    }
  },[resourceRequest,visibleInLibrary,cannotLeave,externalAnswersDirty,importsSceneState,start,pageId,working?.status]);
  const dirtyOwner=useId();
  useEffect(()=>{
    const notify=(dirty:boolean)=>window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:dirtyOwner,dirty}}));
    if(!answersDirty)return;
    notify(true);
    return ()=>{notify(false);};
  },[dirtyOwner,answersDirty]);
  const returnToStart=useRef(false);
  const opener=useRef<HTMLButtonElement|null>(null);
  const back=useRef<HTMLButtonElement|null>(null);
  const directory=learningPane==="courses"&&!courseId&&!knowledgeId;
  const directoryCatalogFailure=libraryTabs&&pageId==="07"&&directory&&!start.visible?catalogFailure:null;
  // Direct reading retains the practice editors, never an old permission
  // decision or lesson body. Remount only the read-only stored projection.
  const showCourse=!libraryTabs || !courseId || (visibleInLibrary && learningPane==="courses");
  const directoryHeading=useRef<HTMLHeadingElement>(null);
  const scenePage=!!(start.visible && start.current && "scene" in start.current);
  const importedClassroom=libraryTabs && (start.visible ? Boolean(start.current && !("scene" in start.current)) : learningPane === "external");
  const drilldown=libraryTabs&&(start.visible||pageId==="07"&&!directory);
  function remember(button:HTMLButtonElement){
    opener.current=button;
    button.closest("details")?.removeAttribute("open");
  }
  function goBack(){
    if(cannotLeave)return;
    if(start.visible){returnToStart.current=pageId==="06";start.close();}
    else {
      setRequestedCourseware(undefined);
      sourceEpoch.current++; setSearching(false);setSourceFailure(null);
      setKnowledgeId(undefined);setKnowledgeTitle("");setCourseId(undefined);setReturnItemKey(undefined);
      // Import and authored classroom tools persist their own fixed candidates.
      // Returning to the directory must invalidate the previously read catalog,
      // not show its old empty state or automatically choose a substitute.
      // Keep this a read-only refresh of the same acknowledged workspace.
      const observed=working?.session?.getSnapshot()??working;
      if(libraryTabs&&pageId==="07"&&(learningPane==="external"||learningPane==="imports"&&importsSceneState==="ready")
        &&working?.server&&observed?.server&&!observed.server.recovery_requires_confirmation
        &&observed.status!=="blocked"&&observed.status!=="recovery"
        &&observed.server.workspace_id===working.server.workspace_id
        &&observed.server.restore_epoch===working.server.restore_epoch) start.reload();
      setLearningPane("courses");
    }
  }
  useLayoutEffect(()=>{
    if(drilldown){
      if(!courseReturn)back.current?.focus();
    }else if(returnToStart.current){
      returnToStart.current=false;
      stageContent.current?.querySelector<HTMLButtonElement>(".learning-path-primary")?.focus();
    }else if(opener.current){
      const source=opener.current;opener.current=null;
      if(source.isConnected){
        source.closest("details")?.setAttribute("open","");
        source.focus();
      }else directoryHeading.current?.focus();
    }
  },[drilldown]);
  const external=start.catalog?.courses??[];
  const positions=start.catalog?.positions??[];
  const scenes=start.catalog?.scenes??[];
  const savedCount=courses.length+external.length+scenes.length;
  const complete=loaded && !loading && !cursor && !start.checking && !start.error && !start.catalog?.more;
  // A single saved position is unambiguous even when other courses exist.
  // Several positions must remain individual choices, never silently sorted.
  const singlePosition=positions.length===1 ? positions[0] : undefined;
  const emptyDirectory=complete&&!savedCount&&!positions.length;
  const compactDirectory=directory && !start.visible && !start.opening && !answersDirty && !cannotLeave &&
    ((complete && Boolean(start.catalog) && savedCount+positions.length<=3) ||
      (!!directoryCatalogFailure && !loading && !cursor && !start.checking && !savedCount && !positions.length));
  const importActions=<div className="learning-course-files">
    <button type="button" data-context-command="open" onClick={event=>{remember(event.currentTarget);showLearningPane("imports");}}>
      <Presentation aria-hidden size={17}/>浏览已存课件
    </button>
    <button type="button" data-context-command="open" onClick={event=>{remember(event.currentTarget);showLearningPane("external");}}>
      <FolderOpen aria-hidden size={17}/>导入或打开外部课程
    </button>
  </div>;
  const onlyCourse=!positions.length && savedCount===1 && !courses[0]?.stale;
  const resumeTitle=libraryTabs && complete && (singlePosition || onlyCourse)
    ? singlePosition?.title.slice("课程阅读位置 · ".length) ?? courses[0]?.title
      ?? external[0]?.title.slice("外部课程候选 · ".length) ?? scenes[0]?.title.slice("OpenMAIC candidate · ".length)
    : undefined;
  const shelfScope=JSON.stringify([working?.server?.workspace_id,working?.server?.restore_epoch,start.catalog?.key]);
  const courseIdentity=(course:CourseRow)=>JSON.stringify([shelfScope,"course",course.manifest_id,course.stale]);
  const documentIdentity=(row:Pick<DocumentSummaryDto,"document_id"|"version"|"content_sha256">)=>
    JSON.stringify([shelfScope,row.document_id,row.version,row.content_sha256]);
  const savedReading=start.catalog?.reading;
  const resumeIdentity=singlePosition?documentIdentity(singlePosition):savedReading?.document?documentIdentity(savedReading.document)
    :savedReading?.target?JSON.stringify([shelfScope,savedReading.target.source_id,savedReading.target.source_revision,savedReading.target.sha256])
    :shelfScope;
  const entries:ShelfEntry[]=[];
  const showShelf=libraryTabs&&pageId==="06"&&onOpenPage&&loaded&&!catalogFailure&&!loading&&!start.error&&!start.next.checking
    &&(!start.next.saved||start.next.verifiedPosition);
  if(showShelf&&onOpenPage){
    if(positions.length>1)for(const row of positions.slice(0,3)){
      entries.push({identity:documentIdentity(row),kind:"position",title:row.title.slice("课程阅读位置 · ".length)||"已保存的课时",
        hint:"课时位置 · 打开时核对原课",open:origin=>{remember(origin);void start.open(row,true);}});
    }
    for(const row of courses.slice(0,3-entries.length)){
      entries.push({identity:courseIdentity(row),title:row.title||"已保存课程",kind:"course",
        hint:row.stale?"来源已变化 · 历史只读":"已保存课程 · 打开时核对固定版本",open:origin=>{remember(origin);chooseCourse(row);}});
    }
    for(const row of [...scenes,...external].slice(0,3-entries.length)){
      const scene=scenes.includes(row);
      entries.push({identity:documentIdentity(row),kind:"course",title:row.title.slice(scene?"OpenMAIC candidate · ".length:"外部课程候选 · ".length)||"已保存课件",
        hint:`${scene?"候选课件":"外部课件"} · 第 ${row.version} 版 · 打开时核对`,
        open:origin=>{remember(origin);if(scene)start.openScene(row);else void start.open(row,false);}});
    }
    entries.push(
      {identity:"02",kind:"material",title:"学习资料",hint:"从资料库打开文档或笔记",open:()=>onOpenPage("02")},
      {identity:"08",kind:"material",title:"编辑学习目标",hint:"记录要解决的问题和已有资料",open:()=>onOpenPage("08")},
    );
  }
  const topic = courses.find(course => course.manifest_id === courseId)?.title || knowledgeTitle || (pageId === "07" ? "课程与课时" : "");
  return <section className="stitch-learning-family fusion-learning" aria-label={pageId === "07" ? "课程与视觉教学内容" : "学习路径内容"} data-learning-pane={learningPane} data-scene-page={scenePage||undefined} data-imported-classroom={importedClassroom||undefined}
    onKeyDown={event=>{
      if(drilldown&&event.key==="Escape"&&!event.defaultPrevented&&!event.nativeEvent.isComposing&&!cannotLeave&&
        !(event.target as HTMLElement).closest("dialog,[role=dialog],input,textarea,select,[contenteditable]")){
        event.stopPropagation();event.preventDefault();goBack();
      }
    }}>
    {drilldown&&(scenePage||importedClassroom) ? <div className="tide-lesson-origin">
      <OpenDesignCoursePath parent={pageId==="07"?"课程目录":"继续学习"} parentLabel={pageId==="07"?"返回课程目录":"返回继续学习"} parentRef={back} current={importedClassroom?"外部课程":"当前课堂"} onReturn={goBack} disabled={cannotLeave}
        returnToLibrary={pageId==="07"&&onOpenPage&&!resourceRequest?()=>onOpenPage("06"):undefined}
        returnToResources={importedClassroom&&resourceRequest&&onOpenPage?()=>onOpenPage("23"):undefined}/>
    </div> : drilldown&&<button ref={back} type="button" className="learning-back" disabled={cannotLeave} onClick={goBack}>
      <span aria-hidden="true">‹</span> {pageId==="07"?"返回课程目录":"返回继续学习"}
    </button>}
    {interactiveError&&<p role="alert">{interactiveError}</p>}
    {start.current&&<section className="learning-saved-course imported-course-panel" aria-label="已打开的课程" hidden={!start.visible}>
      <Suspense fallback={<p role="status">正在打开课程…</p>}>
        {"scene" in start.current
          ? <OpenMaicScenePanel onOpenModelSettings={onOpenModelSettings} key={JSON.stringify([start.current.scene.document_id,start.current.scene.version,start.current.scene.content_sha256])}
              initialScene={start.current.scene} initialSourcePin={start.current.sourcePin} resume={start.current.resume}
              onLeaveState={setSceneState} onOpenPractice={onOpenPracticePreparation}/>
          : "visual" in start.current
          ? <VisualPptxCourse key={JSON.stringify([start.current.pin.document_id,start.current.pin.version,start.current.pin.content_sha256])}
              saved={start.current.visual} resume={start.current.pin} workbench={importedClassroom}/>
          : <CoursePreview key={start.current.stored.document.document_id} resume={start.current.pin} workbench={importedClassroom}
          identity={start.current.stored.document.document_id} course={start.current.stored.course}
          stored={start.current.stored.course.schema==="archeaxis.imported-course/v2"?start.current.stored:undefined}
          onDirtyChange={setAnswersDirty}/>}
      </Suspense>
      {answersDirty&&<p role="status">本题有未保存的输入。请先保存或清空输入，再返回。</p>}
      {sceneBlocked&&sceneState==="dirty"&&<p role="status">请先保存或重新读取讲解位置，并处理未保存的作答与伴学草稿。</p>}
    </section>}
    {!libraryTabs&&<header className="stitch-learning-topic">
      {pageId==="06"?<div><h2>学习路径</h2></div>:topic ? <div><h2>{topic}</h2></div> : null}
      {pageId!=="06"&&<div className="stitch-learning-topic-state"><span>{loaded ? "已读课程 · "+courses.length : courses.length ? "上次读取 · "+courses.length : "课程目录待读取"}</span></div>}
    </header>}
    {!libraryTabs && <nav className="stitch-learning-navigation" aria-label="学习内容导航">
      <button type="button" aria-pressed={learningPane === "review"} onClick={() => {showLearningPane("review");onOpenPage?.("06");}}>学习路径</button>
      <button type="button" aria-pressed={learningPane === "courses"} onClick={() => {showLearningPane("courses");onOpenPage?.("07");}}>课程与课时</button>
      <button type="button" aria-pressed={learningPane === "sources"} onClick={() => showLearningPane("sources")}>课程来源</button>
      <button type="button" aria-pressed={learningPane === "imports"} onClick={() => showLearningPane("imports")}>课堂与外部课程</button>
      <button type="button" aria-pressed={learningPane === "context"} onClick={() => showLearningPane("context")}>学习说明</button>
    </nav>}
    {failure && !directoryCatalogFailure && (!libraryTabs||!start.visible&&pageId==="07"&&(!courseId||learningPane==="sources")) ? <div className="stitch-learning-notice"><p role="alert">{failure.message}</p>{reason ? <p className="state-reason">{reason}</p> : null}<RawReceiptButton label={failure.label} payload={failure.cause}/></div> : null}
    <div className="stitch-learning-stage-content" ref={stageContent} hidden={start.visible}>
      <section tabIndex={-1} hidden={learningPane !== "courses"} className="stitch-learning-stage" aria-label="课程内容槽">
        <section className="stitch-learning-glass learning-directory" data-context-surface="learning" data-context-identity={shelfScope} data-compact-directory={compactDirectory?"true":undefined} aria-label="已保存课程" hidden={libraryTabs&&!directory}>
          <header className="stitch-learning-card-heading"><h2 ref={directoryHeading} tabIndex={-1}>已保存课程</h2>
            <button type="button" className={!libraryTabs || (complete && !positions.length && !savedCount) ? "learning-primary" : undefined}
              onClick={event=>{remember(event.currentTarget);if(libraryTabs)requestBuild(n=>n+1);showLearningPane("imports");}}>
              {libraryTabs?"用资料生成 AI 课程":"用资料制作课件"}</button>
            {!libraryTabs&&<button data-context-command="refresh" disabled={loading} onClick={() => void load()}>刷新课程</button>}
          </header>
          {directoryCatalogFailure&&<div className="aaos-read-recovery learning-directory-recovery" data-read-failed="true" role="group" aria-label="读取与恢复课程列表">
            <p role="alert">{directoryCatalogFailure.message}</p>
            <AaosButton data-context-command="retry" variant="primary" className="learning-primary" disabled={loading} onClick={()=>{directoryHeading.current?.focus();void load();start.reload();}}>重试读取课程</AaosButton>
            <RawReceiptButton label={directoryCatalogFailure.label} payload={directoryCatalogFailure.cause}/>
            {reason?<p className="state-reason">{reason}</p>:null}
          </div>}
          {loading || start.checking ? <p role="status">正在读取课程…</p> : null}
          {emptyDirectory ? <EmptyState icon={GraduationCap} action={libraryTabs?importActions:undefined}
            title="尚无已保存课程。"
            description="可使用已有课件、打开外部课程，或挑选资料生成课程。阅读原文或笔记可直接去资料库。" /> : null}
          {resumeTitle && <header className="learning-path-lead" data-context-surface="learning"
            data-context-identity={singlePosition?documentIdentity(singlePosition):courses[0]?courseIdentity(courses[0]):documentIdentity(external[0]??scenes[0])}>
            <div><p className="learning-path-eyebrow">{singlePosition?"上次学到":"已保存课程"}</p>
              <h2>{resumeTitle}</h2>
              <p>{singlePosition?"将核对原课程和保存的讲解位置。":"打开时核对固定版本及可用课时。"}</p>
            </div>
            <button type="button" data-context-command={singlePosition?"resume":"open"} className="learning-primary" disabled={start.opening||cannotLeave}
              onClick={event=>{
                remember(event.currentTarget);
                if(singlePosition)void start.open(singlePosition,true);
                else if(courses[0])chooseCourse(courses[0]);
                else if(external[0])void start.open(external[0],false);
                else if(scenes[0])start.openScene(scenes[0]);
              }}>{singlePosition?"继续听课":courses[0]?"打开课程":"打开课件"}</button>
          </header>}
          {start.error&&<p role="alert">{start.error} <button type="button" data-context-command="retry" onClick={start.reload}>重新核对</button></p>}
          <ul className="stitch-learning-course-list">{courses.map(course => <li key={course.manifest_id} data-context-surface="learning" data-context-identity={courseIdentity(course)} data-selected={course.manifest_id === courseId}>
            <button type="button" data-context-command="open" data-context-label="打开此课程" aria-pressed={course.manifest_id === courseId} onClick={event=>{remember(event.currentTarget);chooseCourse(course);}}>{course.title}</button>
            <small>{course.stale ? "来源已变化 · 历史只读" : "打开时核对固定版本"}</small>
          </li>)}
          {scenes.map(row=><li key={row.document_id} data-context-surface="learning" data-context-identity={documentIdentity(row)}>
            <button type="button" data-context-command="open" data-context-label="打开候选课件" disabled={start.opening||cannotLeave} onClick={event=>{remember(event.currentTarget);start.openScene(row);}}>{row.title.slice("OpenMAIC candidate · ".length)}</button>
            <small>候选课件 · 第 {row.version} 版 · 打开时核对</small>
          </li>)}
          {external.map(row=><li key={row.document_id} data-context-surface="learning" data-context-identity={documentIdentity(row)}>
            <button type="button" data-context-command="open" data-context-label="打开外部课件" disabled={start.opening||answersDirty} onClick={event=>{remember(event.currentTarget);void start.open(row,false);}}>{row.title.slice("外部课程候选 · ".length)}</button>
            <small>外部课件 · 打开时核对</small>
          </li>)}</ul>
          {positions.length>0&&<details className="learning-positions" open={positions.length>1}><summary>已保存的课时位置</summary>
            {positions.map(row=><button type="button" key={row.document_id} data-context-surface="learning" data-context-identity={documentIdentity(row)}
              data-context-command="resume" data-context-label="继续此课时" disabled={start.opening||answersDirty}
              onClick={event=>{remember(event.currentTarget);void start.open(row,true);}}>{row.title.slice("课程阅读位置 · ".length)}</button>)}
          </details>}
          {cursor && <button data-context-command="view" disabled={loading} onClick={() => void load(cursor)}>读取更多课程</button>}
          {start.catalog?.more && <button type="button" data-context-command="view" disabled={start.opening} onClick={start.more}>查找更多课件与位置</button>}
          {libraryTabs && <details className="stitch-learning-course-options">
            <summary data-context-command="view">课程工具</summary>
            <div className="stitch-learning-navigation" aria-label="课程工具选项">
              <button type="button" data-context-command="source" onClick={event=>{remember(event.currentTarget);showLearningPane("sources");}}>课程来源</button>
              {!emptyDirectory&&importActions}
              <button type="button" data-context-command="details" onClick={event=>{remember(event.currentTarget);showLearningPane("context");}}>学习说明</button>
              {!directoryCatalogFailure&&<button type="button" data-context-command="refresh" disabled={loading} onClick={()=>{void load();start.reload();}}>刷新课程</button>}
            </div>
          </details>}
        </section>
        <div className="stitch-learning-course-detail" hidden={libraryTabs&&directory}>{showCourse && (courseId || knowledgeId) ? <KnowledgeCoursePanel compact={libraryTabs} key={(courseId ?? knowledgeId)+":"+courseRead+":"+(adoption?.serial??0)} courseId={courseId} knowledgeId={knowledgeId} expectedItemKey={returnItemKey}
          onReadSource={onReadSource} sourceVisitActive={sourceVisitActive && learningPane==="courses"}
          courseReturn={adoption?.receipt===courseReturn?courseReturn:undefined} consumeCourseReturn={consumeCourseReturn} activationRevision={activationRevision}
          onCourseCreated={id => { setCourseId(id); void load(); }} onLearning={key => { setItemKey(key);showLearningPane("review"); onLearningItem?.(key); onOpenPage?.("06"); }} /> : libraryTabs?null:<section className="stitch-learning-glass stitch-learning-empty"><h3>{courses.length ? "打开一份课程" : "从已有知识建课"}</h3><button type="button" onClick={() => showLearningPane("sources")}>选择课程来源</button></section>}
          {knowledgeId&&!courseId ? <p className="stitch-learning-caption">课程来源：{knowledgeTitle}<br/>生成课程不改写原知识，也不记录掌握。</p> : null}
        </div>
      </section>
      <section tabIndex={-1} hidden={learningPane !== "review"} className="stitch-learning-stage" aria-label="练习内容槽">
        {!onOpenPage&&!itemKey&&<section className="stitch-learning-next" aria-label="本次学习下一步">
          <h3>{courses.length?"选择课程":"选择学习资料"}</h3>
          <button type="button" onClick={()=>showLearningPane(courses.length?"courses":"sources")}>{courses.length?"选择已有课程":"从已有知识开始"}</button>
        </section>}
        {pageId === "06" || itemKey ? <CanonicalLearningSpace active={learningPane === "review"&&!start.visible}
          overview={onOpenPage ? {
            ...(libraryTabs ? catalogFailure ? {startLabel:"重新核对", heading:"课程列表暂时无法读取", onStart:()=>void load()}
              : {...start.next, checking: start.next.checking || loading}
              : {startLabel:courses.length?"选择已有课程":"从已有知识开始",onStart:()=>showLearningPane(courses.length?"courses":"sources")}),
            resumeIdentity,
            study:showShelf&&onOpenPage?<LearningShelf key={shelfScope} entries={entries} blocked={cannotLeave||start.opening} openPage={onOpenPage}/>:undefined,
            onPractice:(key,draft)=>{
              if(draft && onResumePractice)return onResumePractice(draft);
              onLearningItem?.(key);onOpenPage("11");
            },
            onReview:key=>{onLearningItem?.(key);onOpenPage("12");},
          }:undefined} onReturnCourse={returnCourse} onTrail={onTrail}
          resourceReview={resourceRequest?.kind==="review"?resourceRequest:undefined}
          initialItemKey={resourceRequest?.kind==="review"&&handledResource.current!==resourceRequest?resourceRequest.itemKey:itemKey} onItemSelected={key=>{setItemKey(key);onLearningItem?.(key);}} /> : <section className="stitch-learning-glass stitch-learning-empty"><h3>选择本次学习项目</h3><p>先从课时建立练习题。</p><button type="button" onClick={() => showLearningPane("courses")}>查看已保存课程</button></section>}
      </section>
      <section tabIndex={-1} hidden={learningPane !== "sources"} className="stitch-learning-stage stitch-learning-glass learning-source-picker" aria-label="课程来源选择" data-context-surface="learning" data-context-identity={shelfScope}>
        <div className="learning-source-header">
          <div><h3>选择课程来源</h3><p>查找已接纳的知识。生成课程需要有来源位置的有效版本。</p></div>
          {onOpenPage&&<button type="button" data-context-command="open" onClick={()=>onOpenPage("02")}>从资料库继续学习</button>}
        </div>
        <form className="stitch-learning-source-search" onSubmit={event => { event.preventDefault(); void search(); }}>
          <label>查找课程来源知识<input value={query} onChange={event => {
            sourceEpoch.current++; setSearching(false); setSourceFailure(null); setSourceChoice(undefined);
            setSearched(false); setResults([]); setQuery(event.target.value);
          }} /></label>
          <button data-context-command="search" className="learning-primary" disabled={searching}>搜索知识</button>
        </form>
        {searched && !results.length ? <p role="status">未找到知识，请更换关键词。</p> : null}
        <ul className="learning-source-results" aria-label="课程来源搜索结果" aria-busy={searching}>
          {results.map(row => {
            const choice = sourceChoice?.id === row.knowledge_id ? sourceChoice : undefined;
            return <li key={row.knowledge_id} data-context-surface="learning" data-context-identity={JSON.stringify([shelfScope,row.knowledge_id])}>
              <button type="button" data-context-command="inspect" data-context-label={choice?"收起课程来源":"核对课程来源"} aria-expanded={!!choice} onClick={() => {
                if (choice) { sourceEpoch.current++; setSourceChoice(undefined); }
                else void chooseKnowledge(row);
              }}>{row.head}</button>
              {choice && (choice.issue ? <p role="alert">{choice.issue}</p> : <div className="learning-source-confirm">
                <p role="status">已关联来源位置。生成课程不会改写原知识，也不记录掌握。</p>
                <KnowledgeCoursePanel compact knowledgeId={row.knowledge_id} onCourseCreated={id => {
                  if (sourceEpoch.current !== choice.epoch) return;
                  setReturnItemKey(undefined); setKnowledgeId(row.knowledge_id); setKnowledgeTitle(row.head);
                  setItemKey(undefined); setCourseId(id); showLearningPane("courses"); void load();
                }}/>
              </div>)}
            </li>;
          })}
        </ul>
      </section>
      <section tabIndex={-1} hidden={learningPane !== "imports"} className="stitch-learning-stage" aria-label="外部课程内容槽">
        {classroomVisited && <Suspense fallback={<p role="status">正在打开课堂…</p>}>
          <OpenMaicScenePanel onOpenModelSettings={onOpenModelSettings} buildRequest={buildRequest} onLeaveState={setImportsSceneState} onOpenPractice={onOpenPracticePreparation ?? (onOpenPage ? () => onOpenPage("08") : undefined)} />
        </Suspense>}
        {!libraryTabs && <details className="fusion-course-import" onToggle={event => { if(event.currentTarget.open)setExternalCourseOpen(true); }}>
          <summary>导入或打开外部课程</summary>
          {externalCourseOpen && <Suspense fallback={<p role="status">正在打开课程…</p>}>
            <ImportedCoursePanel />
            {pageId === "07" && learningPane === "imports" && <H5pContinuationPanel />}
          </Suspense>}
        </details>}
      </section>
      {libraryTabs&&externalCourseOpen&&<section tabIndex={-1} hidden={learningPane!=="external"} className="stitch-learning-stage fusion-course-import" data-imported-classroom-pane>
        <h2>导入或打开外部课程</h2>
        <Suspense fallback={<p role="status">正在打开课程…</p>}>
          <ImportedCoursePanel workbench onDirtyChange={setExternalAnswersDirty}
            fixedCourseware={visibleInLibrary && learningPane==="external" && resourceRequest?.kind==="document" &&
              resourceRequest.row===requestedCourseware ? requestedCourseware : undefined}/>
          {learningPane==="external"&&<details><summary>外部作答续做</summary><H5pContinuationPanel/></details>}
        </Suspense>
      </section>}
      <section tabIndex={-1} hidden={learningPane !== "context"} className="stitch-learning-stage stitch-learning-glass" aria-label="学习边界与后续能力"><h3>学习计划与能力</h3><p>按课时练习，核对后记录复习结果。</p>
        <ol className="stitch-learning-steps" aria-label="学习旅程"><li>选择知识或课程</li><li>阅读绑定版本与学习目标</li><li>独立作答和核对</li><li>记录反馈，按真实安排复习</li></ol>
        <details><summary>诊断、先修与负荷计划</summary><p>暂不支持知识诊断、跨课程先修检查和自动排课。</p></details>
        <details><summary>复述练习与自我检查</summary><p>复述练习可记录自己的讲解，不计入成绩。</p></details>
        <details><summary>视觉教学与扩展渲染</summary><p>此处支持文本课时，其他形式以能打开的课件为准。</p></details>
        <button onClick={() => onOpenPage?.("17")}>查看完整能力与依赖</button>
      </section>
    </div>
  </section>;
}

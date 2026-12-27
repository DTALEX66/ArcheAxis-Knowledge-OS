import { AaosButton } from "../design-system/AaosPrimitives";
import {CanonicalControlledAiSpace} from "./CanonicalControlledAiSpace";
import { findUiPage, uiEntryForPage } from "../presentation/uiPages";
import { CanonicalWorkspaceSpace } from "./CanonicalWorkspaceSpace";
import { SpaceId } from "./spaces";
import { useCallback, useEffect, useRef, useState } from "react";
import { CanonicalLibrarySpace, type ReaderFocusRequest } from "./CanonicalLibrarySpace";
import { CanonicalKnowledgeSpace } from "./CanonicalKnowledgeSpace";
import type { LearningDraft } from "../presentation/coreWorkingState";
import { LearningLibraryTabs, isLearningLibraryPage } from "./LearningLibraryTabs";
import { CanonicalLearningJourneySpace } from "./CanonicalLearningJourneySpace";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { CanonicalTeachingSpace } from "./CanonicalTeachingSpace";
import { CanonicalExchangeSpace } from "./CanonicalExchangeSpace";
import { CanonicalExpressionSpace } from "./CanonicalExpressionSpace";
import { CanonicalResearchSpace } from "./CanonicalResearchSpace";
import { CanonicalRelationSpace } from "./CanonicalRelationSpace";
import { ProjectHandoffReader } from "../components/ProjectHandoffReader";
import { PinnedReferencePanel } from "../components/PinnedReferencePanel";
import type { OpenPinnedReference } from "../components/usePinnedReferenceOutlet";
import { CollectionPanel } from "../components/CollectionPanel";
import type { ObjectReference } from "../api/generated/research-contract";
import type { FolderBatchSelection } from "../presentation/ingestRelations";
import { CanonicalCapabilitiesSpace } from "./CanonicalCapabilitiesSpace";
import { CanonicalResourcesSpace } from "./CanonicalResourcesSpace";
import { StitchSettingsSpace, type SettingsEntry } from "./StitchSettingsSpace";
import type { InspectionHandler } from "../components/Inspector";
import type { ObjectTrailLevel } from "../components/NavTrail";
import type { CanonicalSurface } from "../presentation/spaceSections";
import { usePerformanceMonitor } from "../runtime/performance";

// The desktop shell routes spaces onto canonical surfaces; the secondary level and
// the object trail must describe the surface that is really rendered, not the space name.
export function canonicalSurface(spaceId: SpaceId, desktop: boolean): CanonicalSurface {
  void desktop;
  switch (spaceId) {
    case "workspace": return "canonical_workspace";
    case "settings":
      return "canonical_capabilities";
    case "library":
    case "intake":
    case "exchange":
      return "canonical_library";
    case "vault":
    case "evidence":
    case "ai-assets":
      return "canonical_knowledge";
    case "learning":
      return "canonical_learning";
  }
}

import { FixedTransformReader } from "./FixedTransformReader";
import type { SourceJourneyTarget, CandidateJourneyTarget, CourseSourceOrigin } from "../presentation/sourceJourney";
import type { PblPracticeSnapshot } from "../api/generated/teaching-contract";
import type { InteractiveSceneTarget } from "../presentation/openMaicSceneReader";

export type SpaceNavigation = { spaceId: SpaceId; section: string; sequence: number };

function navigationFor(spaceId: SpaceId, navigation?: SpaceNavigation) {
  return navigation && navigation.spaceId === spaceId
    ? { section: navigation.section, sequence: navigation.sequence }
    : undefined;
}

// SpaceView renders the active space content (AXW-UI-802).
// Shortcuts and the workspace rail must activate the same retained page.
const workbenchDestinations: Partial<Record<SpaceId, string>> = {
  library: "02", intake: "16", settings: "17", learning: "06", "ai-assets": "13",
};

export function SpaceView({
  spaceId,
  onInspect,
  onNavigate,
  onOpenCapability, onOpenPage, onOpenInteractiveScene,
  navigation, keepRailFocus,
  selectedCapabilityId, uiPageId, initialDocumentId, readerFocusRequest, onOpenDocument, hasUnsavedDrafts, settingsEntry, onSettingsSection,
  onTrail,
  initialLearningItemKey, onReviewItem, initialPracticePreparation, onOpenPracticePreparation, requestedBatch, onOpenFolderBatch,
  activationRevision, sourceJourney, pageRequest, receiptReturnPage, sourceVisitActive = true, returnedCourse, onReturnedCourse, onOpenPinnedReference,
}: {
  spaceId: SpaceId;
  onInspect: InspectionHandler;
  onNavigate: (id: SpaceId) => void;
  onOpenCapability?: (id: string) => void; onOpenPage?: (id:string, keepRailFocus?:boolean, onAccepted?:()=>void, stillCurrent?:()=>boolean)=>boolean|void|"pending";
  onOpenInteractiveScene?: (target:InteractiveSceneTarget, accepted:()=>void, stillCurrent:()=>boolean) => boolean|void|"pending";
  navigation?: SpaceNavigation;
  keepRailFocus?: boolean;
  selectedCapabilityId?: string | null;
  uiPageId?: string; initialDocumentId?: string; readerFocusRequest?:ReaderFocusRequest; onOpenDocument?: (id:string,keyboardTrigger?:HTMLButtonElement,onAccepted?:()=>void)=>void;
  hasUnsavedDrafts?: boolean;
  settingsEntry?: SettingsEntry;
  onSettingsSection?: (section:SettingsEntry["section"])=>void;
  onTrail?: (levels: readonly ObjectTrailLevel[]) => void;
  initialLearningItemKey?: string; onReviewItem?: (key:string, practicePage?:"11"|"12", resume?:LearningDraft)=>void;
  initialPracticePreparation?: PblPracticeSnapshot;
  requestedBatch?:FolderBatchSelection; onOpenFolderBatch?:(selection:FolderBatchSelection)=>void;
  onOpenPracticePreparation?: (preparation: PblPracticeSnapshot) => void;
  pageRequest?:{id:string;sequence:number;taskId?:string;result?:{source_id:string;sha256:string;jobId:string};interactiveScene?:InteractiveSceneTarget};
  receiptReturnPage?: "13"|"14";
  activationRevision?: number;
  sourceVisitActive?: boolean;
  onOpenPinnedReference?: OpenPinnedReference;
  returnedCourse?: CourseSourceOrigin;
  onReturnedCourse?: (value?: CourseSourceOrigin) => void;
  sourceJourney?: {target?:SourceJourneyTarget;onChange:(target?:SourceJourneyTarget)=>void};
}) {
   usePerformanceMonitor("SpaceView");
  const [localSourceTarget,setLocalSourceTarget]=useState<SourceJourneyTarget>();
  const sourceTarget=sourceJourney?sourceJourney.target:localSourceTarget;
  const setSourceTarget=sourceJourney?.onChange??setLocalSourceTarget;
  const [localReturn,setLocalReturn]=useState<CourseSourceOrigin>();
  const courseReturn=sourceJourney ? returnedCourse : localReturn;
  const focusedCourseReturn=useRef<CourseSourceOrigin>();
  const setCourseReturn=onReturnedCourse??setLocalReturn;
  const working=useOptionalCoreWorkingState();
  const pendingReviews=Object.values(working?.state.pending_reviews??{});
  const recoveredReview=useRef<{scope:string;itemKey?:string}>({scope:""});
  const reviewScope=working?.server?`${working.server.workspace_id}:${working.server.restore_epoch}`:"";
  if(recoveredReview.current.scope!==reviewScope)recoveredReview.current={scope:reviewScope};
  if(pendingReviews.length===1)recoveredReview.current.itemKey=pendingReviews[0].item_key;
  const pendingReviewItemKey=recoveredReview.current.itemKey;
  const routeVisit=useRef({target:sourceTarget,scope:reviewScope,page:uiPageId,active:sourceVisitActive,token:0});
  if(routeVisit.current.target!==sourceTarget || routeVisit.current.scope!==reviewScope ||
     routeVisit.current.page!==uiPageId || routeVisit.current.active!==sourceVisitActive)
    routeVisit.current={target:sourceTarget,scope:reviewScope,page:uiPageId,active:sourceVisitActive,token:routeVisit.current.token+1};
  useEffect(()=>{
    if(sourceJourney)return;
    if(uiPageId!=="03" && localSourceTarget?.courseOrigin)setLocalSourceTarget(undefined);
    if(uiPageId!=="07" && localReturn)setLocalReturn(undefined);
  },[uiPageId,sourceJourney,localSourceTarget,localReturn]);
  const previousVisitScope=useRef(reviewScope);
  useEffect(()=>{
    if(previousVisitScope.current!==reviewScope){
      previousVisitScope.current=reviewScope;
      setLocalSourceTarget(undefined);setLocalReturn(undefined);
    }
    const invalidate=()=>{routeVisit.current.token++;setLocalSourceTarget(undefined);setLocalReturn(undefined);};
    window.addEventListener("workspace-restore-start",invalidate);
    window.addEventListener("workspace-invalidated",invalidate);
    return ()=>{
      routeVisit.current.token++;
      window.removeEventListener("workspace-restore-start",invalidate);
      window.removeEventListener("workspace-invalidated",invalidate);
    };
  },[reviewScope]);
  const [candidateTarget,setCandidateTarget]=useState<CandidateJourneyTarget>();
  const reviewRegion = useRef<HTMLElement>(null);
  useEffect(()=>{if(candidateTarget){
    reviewRegion.current?.focus({preventScroll:true});
    reviewRegion.current?.scrollIntoView?.({block:"start"});
  }},[candidateTarget]);
  useEffect(()=>{setCandidateTarget(undefined);},[initialDocumentId,sourceTarget?.source_id,uiPageId]);
  const [knowledgeLedger,setKnowledgeLedger]=useState<"new"|"open"|"closed">("new");
  const externalDocument=useRef(initialDocumentId);
  useEffect(()=>{if(externalDocument.current!==initialDocumentId){externalDocument.current=initialDocumentId;if(!sourceJourney)setLocalSourceTarget(undefined);}},[initialDocumentId,sourceJourney]);
  const openJourneyDocument=(id:string,trigger?:HTMLButtonElement)=>{
    if(sourceTarget)onOpenDocument?.(id,trigger,()=>setSourceTarget(undefined));
    else if(trigger)onOpenDocument?.(id,trigger);
    else onOpenDocument?.(id);
  };
  const readSourceJourney=(target:SourceJourneyTarget)=>{
    if(!onOpenPage)return false;
    // The shell commits the exact target only after accepting the transition.
    let applied=false;
    const token=routeVisit.current.token;
    const stillCurrent=target.courseOrigin ? ()=>routeVisit.current.token===token&&routeVisit.current.active&&routeVisit.current.page==="07" : undefined;
    const accepted=()=>{if(stillCurrent&&!stillCurrent())return;applied=true;setSourceTarget(target);setCandidateTarget(undefined);};
    const result=stillCurrent ? onOpenPage("03",false,accepted,stillCurrent) : onOpenPage("03",false,accepted);
    if(!applied && result!=="pending" && result!==false)accepted();
    return result!==false;
  };
  const returnCourseOrigin=sourceTarget?.courseOrigin;
  function returnToCourse() {
    if(!onOpenPage || !returnCourseOrigin || uiPageId!=="03" || !sourceVisitActive)return;
    const token=routeVisit.current.token;
    const stillCurrent=()=>routeVisit.current.token===token&&routeVisit.current.active&&routeVisit.current.page==="03";
    let applied=false;
    const accepted=()=>{
      if(!stillCurrent())return;
      applied=true;
      setSourceTarget(undefined);
      setCourseReturn(returnCourseOrigin);
    };
    const result=onOpenPage("07",false,accepted,stillCurrent);
    if(!applied && result!=="pending" && result!==false && stillCurrent())accepted();
  }
  const candidateReview=(target?:CandidateJourneyTarget)=>{if(target)setCandidateTarget(target);else onNavigate("vault");};
  useEffect(()=>{if(sourceTarget)setCandidateTarget(undefined);},[sourceTarget]);
  useEffect(()=>{const clear=(event:Event)=>{if((event as CustomEvent<{confirmed?:boolean}>).detail?.confirmed){setLocalSourceTarget(undefined);setCandidateTarget(undefined);setKnowledgeLedger("new");}};window.addEventListener("workspace-invalidated",clear);return()=>window.removeEventListener("workspace-invalidated",clear);},[]);
  const view = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState<{ reference: ObjectReference; expectedDocumentSha?: string } | null>(null);
  const setPinnedReference = useCallback((reference: ObjectReference | null, expectedDocumentSha?: string) => {
    if (onOpenPinnedReference) {
      if (sourceVisitActive) onOpenPinnedReference(reference, expectedDocumentSha);
      return;
    }
    setPinned(reference ? { reference, expectedDocumentSha } : null);
  }, [onOpenPinnedReference,sourceVisitActive]);
  // Standalone reader fixtures keep the legacy inline host. Production routes
  // pass a single App-owned right-hand host, whose owner decides dismissal.
  useEffect(()=>{setPinned(null);},[uiPageId,spaceId]);
  useEffect(() => {
    // Reuse the Avalonia AaosTheme route opacity transition (180ms), keeping
    // the existing content mounted so navigation never resets draft state.
    const motionPreference = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (motionPreference?.matches || document.visibilityState === "hidden" || !document.hasFocus() ||
        typeof view.current?.animate !== "function") return;
    const transition = view.current.animate(
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: 180, easing: "ease-out" },
    );
    const stop = () => transition.cancel();
    const onVisibility = () => { if (document.visibilityState === "hidden") stop(); };
    const onPreference = () => { if (motionPreference?.matches) stop(); };
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", onVisibility);
    motionPreference?.addEventListener("change", onPreference);
    return () => {
      window.removeEventListener("blur", stop);
      document.removeEventListener("visibilitychange", onVisibility);
      motionPreference?.removeEventListener("change", onPreference);
      stop();
    };
  }, [spaceId]);
  const learningLibrary = Boolean(onOpenPage) && !selectedCapabilityId && isLearningLibraryPage(uiPageId);
  const contentOwnsParentReturn = learningLibrary || !!uiPageId && ["03","08","09","10","14","15","16","17","18","20","22"].includes(uiPageId);
  const parentEntry = uiPageId ? uiEntryForPage(uiPageId) : undefined;
  const parent = parentEntry?.pageId !== uiPageId ? parentEntry : undefined;
  const parentReturn = parent && onOpenPage ? <AaosButton variant="secondary" className="tide-parent-return" onClick={()=>onOpenPage(parent.pageId)}>
    <span aria-hidden="true">←</span> 返回{parent.label}
  </AaosButton> : undefined;
  const content = (() => {
  if (selectedCapabilityId || uiPageId === "17" || uiPageId === "18") {
    return <CanonicalCapabilitiesSpace parentReturn={uiPageId==="18" || selectedCapabilityId ? undefined : parentReturn} onSettingsSection={onSettingsSection}
      detailLanding={uiPageId==="18" || Boolean(selectedCapabilityId)} selectedCapabilityId={selectedCapabilityId}
      taskId={pageRequest?.id==="17"?pageRequest.taskId:undefined} catalogRequest={pageRequest?.id==="17"?pageRequest.sequence:undefined}
      onNavigate={onNavigate} onOpenPage={onOpenPage} onCapabilityRoute={onOpenCapability}
      onCatalogRoute={onOpenPage?()=>onOpenPage("17"):undefined} onEmptyDetailRoute={onOpenPage?()=>onOpenPage("18"):undefined}
      navigation={navigationFor(spaceId,navigation)} onTrail={onTrail}/>;
  }
  if(uiPageId==="03" && sourceTarget?.courseOrigin && sourceTarget.extracted) return <FixedTransformReader
    target={sourceTarget} active={sourceVisitActive} onReturn={sourceVisitActive?returnToCourse:undefined} />;
  if (uiPageId === "02" || uiPageId === "03") return <CanonicalLibrarySpace futureHostActive={uiPageId==="02"&&sourceVisitActive} parentReturn={uiPageId==="03"?parentReturn:undefined} onReturnLibrary={onOpenPage?()=>onOpenPage("02"):undefined} onReadSource={readSourceJourney} onOpenReference={setPinnedReference} activationRevision={activationRevision} purpose={uiPageId === "02" ? "library" : "reader"} initialSourceTarget={uiPageId==="03"?sourceTarget:undefined} onReturnToCourse={uiPageId==="03"&&returnCourseOrigin&&sourceVisitActive?returnToCourse:undefined} initialDocumentId={initialDocumentId} readerFocusRequest={uiPageId==="03"?readerFocusRequest:undefined} onOpenDocument={openJourneyDocument} onLibraryView={onOpenPage} onOpenImport={()=>onOpenPage ? onOpenPage("16") : onNavigate("intake")} onKnowledge={candidateReview} onInspect={onInspect} onOpenCapability={onOpenCapability} navigation={uiPageId === "02" && keepRailFocus ? undefined : {section:"documents",sequence:1}} onTrail={onTrail} knowledgeLedger={uiPageId === "02" ? {
    expanded: knowledgeLedger === "open",
    onToggle: () => setKnowledgeLedger(mode => mode === "open" ? "closed" : "open"),
    panel: knowledgeLedger !== "new" && <CanonicalKnowledgeSpace embeddedLedgerOpen={knowledgeLedger === "open"}
      onLearning={key => { if (key) onReviewItem?.(key); else onOpenPage?.("06"); }} />,
  } : undefined}/>;
  if (uiPageId === "21") return <CanonicalExpressionSpace onTrail={onTrail} onOpenCapability={onOpenCapability}/>;
  if (uiPageId === "04") return <CanonicalRelationSpace parentReturn={learningLibrary?parentReturn:undefined} onOpenReference={setPinnedReference} onOpenLibrary={()=>onOpenPage?onOpenPage("02"):onNavigate("vault")} onOpenImport={()=>onOpenPage?onOpenPage("16"):onNavigate("intake")} renderCollection={(document,envelope,change,pending,readOnly)=>{
    const attrs=envelope.attrs && typeof envelope.attrs==="object" && !Array.isArray(envelope.attrs) ? envelope.attrs as Record<string,unknown> : {};
    return <CollectionPanel document={document} value={attrs.archeaxis_collection} readOnly={readOnly} onPendingEditChange={pending} onOpenReference={setPinnedReference} onChange={value=>change({...envelope,attrs:{...attrs,archeaxis_collection:value}})}/>;
  }}/>;
  if (uiPageId === "05") return <CanonicalResearchSpace futureHostActive={sourceVisitActive} startAtTopics onOpenReference={setPinnedReference} onReadSource={readSourceJourney} onTrail={onTrail}/>;
  if(uiPageId&&["13","14","22"].includes(uiPageId))return <CanonicalControlledAiSpace futureHostActive={sourceVisitActive} parentReturn={parentReturn} receiptReturnPage={receiptReturnPage} pageId={uiPageId} initialLearningItemKey={initialLearningItemKey ?? pendingReviewItemKey} onOpenPage={onOpenPage} onOpenReference={setPinnedReference} onOpenFolderBatch={onOpenFolderBatch}/>;
  if (uiPageId === "15") return <CanonicalResourcesSpace futureHostActive={sourceVisitActive} parentReturn={parentReturn} onOpenDocument={onOpenDocument} onOpenCapability={onOpenCapability}/>;
  if (uiPageId === "06" || uiPageId === "07") return <CanonicalLearningJourneySpace onOpenReference={setPinnedReference} reviewRequest={pageRequest?.id==="06"?pageRequest.sequence:undefined} libraryTabs={Boolean(onOpenPage)} pageId={uiPageId} initialItemKey={initialLearningItemKey} onLearningItem={onReviewItem} onResumePractice={onReviewItem?draft=>onReviewItem(draft.item_key,"11",draft):undefined} onOpenPage={onOpenPage} onTrail={onTrail} onOpenPracticePreparation={onOpenPracticePreparation} onReadSource={readSourceJourney} sourceVisitActive={uiPageId==="07"&&sourceVisitActive} courseReturn={uiPageId==="07" && courseReturn!==focusedCourseReturn.current?courseReturn:undefined}
    consumeCourseReturn={receipt=>{if(courseReturn===receipt)focusedCourseReturn.current=receipt;}} activationRevision={activationRevision} interactiveRequest={pageRequest?.id==="07"&&pageRequest.interactiveScene?{target:pageRequest.interactiveScene,sequence:pageRequest.sequence}:undefined}/>;
  if (uiPageId && ["08","09","10","11","12"].includes(uiPageId)) return <CanonicalTeachingSpace parentReturn={!learningLibrary?parentReturn:undefined} pageId={uiPageId} libraryTabs={learningLibrary} onPracticeItem={onReviewItem} initialItemKey={initialLearningItemKey ?? pendingReviewItemKey} onOpenPage={onOpenPage} onTrail={onTrail}
    initialPracticePreparation={uiPageId === "08" ? initialPracticePreparation : undefined} onOpenReference={setPinnedReference}/>;
  if (uiPageId === "16") return <section className="stitch-exchange-workspace" aria-label="互通工作区"><CanonicalExchangeSpace navigation={navigationFor(spaceId,navigation)} active={sourceVisitActive} parentReturn={parentReturn} resultTarget={pageRequest?.id==="16"?pageRequest.result:undefined} importRequest={pageRequest?.id==="16"?pageRequest.sequence:undefined} requestedBatch={requestedBatch} onReadSource={readSourceJourney} onSelectRelations={selection=>readSourceJourney({source_id:selection.source_id,source_revision:selection.source_revision,sha256:selection.source_revision,folder_member:selection})} initialDocumentId={initialDocumentId} onOpenDocument={onOpenDocument} onOpenPage={onOpenPage} onTrail={onTrail}/><details className="exchange-handoff-disclosure"><summary>项目交接资料</summary><ProjectHandoffReader /></details></section>;
  const semanticPage = uiPageId ? findUiPage(uiPageId) : undefined;
  if (semanticPage && !semanticPage.implemented) return <section className="ui-pending-page" aria-label={semanticPage.label}><h2>{semanticPage.label}尚未提供界面</h2><p>该能力的入口已保留，但当前版本还没有完整的用户路径。</p><button onClick={()=>onNavigate("settings")}>查看能力、依赖与系统状态</button></section>;
  if (spaceId === "workspace") return <CanonicalWorkspaceSpace onOpenClassroom={onOpenPage?()=>onOpenPage("07"):undefined} activationRevision={activationRevision} onReadSource={readSourceJourney} onNavigate={id=>{
    const destination = workbenchDestinations[id];
    if (onOpenPage && destination && (uiPageId === "01" || id==="intake" || id==="settings")) onOpenPage(destination);
    else onNavigate(id);
  }} onOpenDocument={onOpenDocument} onOpenReference={setPinnedReference} onReviewItem={onReviewItem}/>;
  if (uiPageId === "19") return <StitchSettingsSpace futureHostActive={sourceVisitActive} hasUnsavedDrafts={hasUnsavedDrafts} entry={settingsEntry} onOpenPage={onOpenPage} />;
  if (uiPageId === "20") return <section className="stitch-history-page" aria-label="历史与来源"><CanonicalLibrarySpace parentReturn={parentReturn} onOpenReference={setPinnedReference} activationRevision={activationRevision} purpose="history" onLibraryView={onOpenPage} initialDocumentId={initialDocumentId} onInspect={onInspect} navigation={{section:"versions",sequence:1}} onTrail={onTrail} /></section>;
  switch (spaceId) {
    case "library": case "intake": case "exchange":
      return <CanonicalLibrarySpace onOpenReference={setPinnedReference} activationRevision={activationRevision} initialDocumentId={initialDocumentId} onKnowledge={candidateReview} onInspect={onInspect} onOpenCapability={onOpenCapability} navigation={navigationFor(spaceId,navigation)} onTrail={onTrail}/>;
    case "vault": case "evidence": case "ai-assets":
      return <CanonicalKnowledgeSpace onLearning={()=>onNavigate("learning")} onTrail={onTrail}/>;
    case "learning": return <CanonicalLearningJourneySpace onOpenPage={onOpenPage} onTrail={onTrail}/>;
    case "settings": return <CanonicalCapabilitiesSpace parentReturn={parentReturn} onSettingsSection={onSettingsSection} taskId={pageRequest?.id==="17"?pageRequest.taskId:undefined} catalogRequest={pageRequest?.id==="17"?pageRequest.sequence:undefined} onNavigate={onNavigate} onOpenPage={onOpenPage} navigation={navigationFor(spaceId,navigation)} onTrail={onTrail}/>;
  }
  })();

  return <div ref={view} className="space-view" data-space-page={uiPageId} data-sideglass-active-view={sourceVisitActive?"true":"false"} data-motion="enter">
    {!contentOwnsParentReturn && parentReturn}
    {learningLibrary
    ? <LearningLibraryTabs page={uiPageId!} active={sourceVisitActive} activationRevision={activationRevision} openPage={onOpenPage} onOpenInteractiveScene={onOpenInteractiveScene} onPractice={onReviewItem?key=>onReviewItem(key,"11"):undefined} parentReturn={parentReturn} contentOwnsHeader={uiPageId==="04"}>{content}</LearningLibraryTabs>
    : content}{candidateTarget?<section ref={reviewRegion} tabIndex={-1} aria-label="同源候选审核"><button onClick={()=>setCandidateTarget(undefined)}>关闭候选审核</button><CanonicalKnowledgeSpace key={candidateTarget.knowledge_id} initialCandidate={candidateTarget} showMachine={false} onLearning={key=>{if(key)onReviewItem?.(key);else onOpenPage?.("06");}}/></section>:null}{!onOpenPinnedReference && pinned && <PinnedReferencePanel reference={pinned.reference} expectedDocumentSha={pinned.expectedDocumentSha} onClose={()=>setPinnedReference(null)} onOpenReference={setPinnedReference}/>}</div>;
}

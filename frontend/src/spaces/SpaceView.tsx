import { AaosButton } from "../design-system/AaosPrimitives";
import { useReadingPlaceSession } from "../presentation/useCoreReadingPlace";
import { explicitDocumentTarget, explicitReaderTarget } from "../presentation/readerView";
import { GuidePractice } from "../components/GuidePractice";
import type { PracticeVisit } from "../presentation/guideProgress";
import {CanonicalControlledAiSpace} from "./CanonicalControlledAiSpace";
import { findUiPage, resolveViewPage, uiEntryForPage } from "../presentation/uiPages";
import { CanonicalWorkspaceSpace } from "./CanonicalWorkspaceSpace";
import { SpaceId } from "./spaces";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { PersonalAssetsSpace } from "./PersonalAssetsSpace";
import { PersonalAssetVisit, resourceLanding, type ResourceLanding } from "../presentation/personalAssetVisit";
import type { ResourceItem } from "../api/personalResources";
import type { DocumentSnapshotDto } from "../api/generated/core-contract";
import { CanonicalLibrarySpace, LibraryReaderNavigation, type ReaderFocusRequest } from "./CanonicalLibrarySpace";
import { LearningDocumentDialog } from "./LearningDocumentDialog";
import { FixedRecordSummary } from "./FixedRecordSummary";
import { CanonicalKnowledgeSpace, ResearchResultDialog } from "./CanonicalKnowledgeSpace";
import type { LearningDraft } from "../presentation/coreWorkingState";
import { LearningLibraryTabs, isLearningLibraryPage } from "./LearningLibraryTabs";
import { CanonicalLearningJourneySpace } from "./CanonicalLearningJourneySpace";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { CanonicalTeachingSpace } from "./CanonicalTeachingSpace";
import { CanonicalExchangeSpace } from "./CanonicalExchangeSpace";
import { CanonicalExpressionSpace } from "./CanonicalExpressionSpace";
import { CanonicalResearchSpace } from "./CanonicalResearchSpace";
import { CanonicalRelationSpace } from "./CanonicalRelationSpace";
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
    case "my-assets": return "canonical_personal_assets";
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

export type SharedLibraryToolVisit = {origin:"02"|"03"|"20";target:"04"|"21";scope:string;panelId?:string;documentId?:string;section:SpaceNavigation};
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

export type DocumentOpenRequest = {
  sequence: number;
  expected?: DocumentSnapshotDto;
};

export function SpaceView({
  spaceId: incomingSpace,
  onInspect,
  onNavigate,
  onOpenCapability, onOpenPage, onOpenInteractiveScene,
  navigation, keepRailFocus,
  selectedCapabilityId, uiPageId: requestedPage, initialDocumentId, documentOpenRequest, readerFocusRequest, onOpenDocument, hasUnsavedDrafts, settingsEntry, onSettingsSection, onOpenQualification, onOpenExchangeSection,
  onTrail,
  initialLearningItemKey, onReviewItem, initialPracticePreparation, onOpenPracticePreparation, requestedBatch, onOpenFolderBatch,
  activationRevision, sourceJourney, pageRequest, receiptReturnPage, sharedLibraryTool, onOpenLibraryTool, onReturnLibraryTool, sourceVisitActive = true, returnedCourse, onReturnedCourse, onOpenPinnedReference,
}: {
  spaceId: SpaceId;
  onInspect: InspectionHandler;
  onNavigate: (id: SpaceId) => void;
  onOpenCapability?: (id: string,taskId?:string) => void; onOpenPage?: (id:string, keepRailFocus?:boolean, onAccepted?:()=>void, stillCurrent?:()=>boolean)=>boolean|void|"pending";
  onOpenInteractiveScene?: (target:InteractiveSceneTarget, accepted:()=>void, stillCurrent:()=>boolean) => boolean|void|"pending";
  navigation?: SpaceNavigation;
  keepRailFocus?: boolean;
  selectedCapabilityId?: string | null;
  uiPageId?: string; initialDocumentId?: string; documentOpenRequest?:DocumentOpenRequest; readerFocusRequest?:ReaderFocusRequest; onOpenDocument?: (id:string,keyboardTrigger?:HTMLButtonElement,onAccepted?:()=>void,expected?:DocumentOpenRequest["expected"])=>void;
  hasUnsavedDrafts?: boolean;
  settingsEntry?: SettingsEntry;
  onSettingsSection?: (section:SettingsEntry["section"])=>void;
  onOpenQualification?: (directionId?:string)=>void;
  onOpenExchangeSection?: (section:import("./CapabilityTaskIndex").ExchangeSection)=>void;
  onTrail?: (levels: readonly ObjectTrailLevel[]) => void;
  initialLearningItemKey?: string; onReviewItem?: (key:string, practicePage?:"11"|"12", resume?:LearningDraft)=>void;
  initialPracticePreparation?: PblPracticeSnapshot;
  requestedBatch?:FolderBatchSelection; onOpenFolderBatch?:(selection:FolderBatchSelection)=>void;
  onOpenPracticePreparation?: (preparation: PblPracticeSnapshot) => void;
  pageRequest?:{id:string;sequence:number;practice?:PracticeVisit;taskId?:string;qualification?:{directionId?:string};result?:{source_id:string;sha256:string;jobId:string};interactiveScene?:InteractiveSceneTarget};
  receiptReturnPage?: "13"|"14";
  activationRevision?: number;
  sourceVisitActive?: boolean;
  sharedLibraryTool?:SharedLibraryToolVisit;
  onOpenLibraryTool?:(id:string)=>boolean|void|"pending";
  onReturnLibraryTool?:()=>boolean|void|"pending";
  onOpenPinnedReference?: OpenPinnedReference;
  returnedCourse?: CourseSourceOrigin;
  onReturnedCourse?: (value?: CourseSourceOrigin) => void;
  sourceJourney?: {target?:SourceJourneyTarget;onChange:(target?:SourceJourneyTarget)=>void};
}) {
  usePerformanceMonitor("SpaceView");
  const {id:uiPageId,space:spaceId}=resolveViewPage(incomingSpace,requestedPage,selectedCapabilityId);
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
    if(uiPageId!=="03" && localSourceTarget?.courseOrigin&&!(sharedLibraryTool?.origin==="03"&&sharedLibraryTool.target===uiPageId))setLocalSourceTarget(undefined);
    if(uiPageId!=="07" && localReturn)setLocalReturn(undefined);
  },[uiPageId,sourceJourney,localSourceTarget,localReturn,sharedLibraryTool]);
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
  // Keep the row's identity through the same guarded transition as ordinary edits.
  // Only P03 can verify the current content after the user accepts the navigation.
  const readingSession=useReadingPlaceSession();
  const openListedDocument=onOpenDocument && ((row:DocumentSnapshotDto,trigger?:HTMLButtonElement)=>{
    const {document_id,version,content_sha256}=row;
    const pin={document_id,version,content_sha256};
    onOpenDocument(document_id,trigger,sourceTarget?()=>setSourceTarget(undefined):undefined,
      sourceVisitActive ? explicitDocumentTarget(pin,content_sha256,readingSession) : pin);
  });
  const readSourceJourney=(target:SourceJourneyTarget)=>{
    if(!onOpenPage)return false;
    // Only an explicit reader handoff carries intent. A retained target or an
    // import result alone cannot count as a visit to the original.
    const request=sourceVisitActive && !target.folder_member && !target.extracted &&
      (uiPageId==="01" || uiPageId==="02" || uiPageId==="03" || uiPageId==="16")
      ? explicitReaderTarget(target,readingSession) : target;
    // The shell commits the exact target only after accepting the transition.
    let applied=false;
    const token=routeVisit.current.token;
    const stillCurrent=target.courseOrigin ? ()=>routeVisit.current.token===token&&routeVisit.current.active&&routeVisit.current.page==="07" : undefined;
    const accepted=()=>{if(stillCurrent&&!stillCurrent())return;applied=true;setSourceTarget(request);setCandidateTarget(undefined);};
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
  const assets = useContext(PersonalAssetVisit);
  const ownsAssets = uiPageId==="23";
  const fromAssets = sourceVisitActive && !selectedCapabilityId && !!uiPageId && assets?.visit?.destination===uiPageId;
  const assetTrigger = (trigger:Element|null=document.activeElement) =>
    trigger instanceof HTMLElement && view.current?.contains(trigger) ? trigger : null;

  // Record only after App accepts this exact visit, never on a refused draft
  // guard or a stale selection from another retained panel.
  const openAssetPage = (id:string,keep=false,accepted?:()=>void,current?:()=>boolean,landing?:ResourceLanding) => {
    if(!sourceVisitActive || !ownsAssets || !onOpenPage || id==="23") return false;
    const token=routeVisit.current.token;
    const trigger=assetTrigger();
    const valid=()=>routeVisit.current.token===token && routeVisit.current.active && (!current || current());
    return onOpenPage(id,keep,()=>{
      if (!valid()) return;
      if (id==="03") setSourceTarget(undefined);
      assets?.record({destination:id,trigger,landing});
      accepted?.();
    },valid);
  };
  const openResource = (item:ResourceItem,current?:()=>boolean) => {
    const route=resourceLanding(item);
    if(route?.kind==="rubric" || route?.kind==="record-summary"){
      const state=working?.session.getSnapshot(),server=state?.server;
      if(!server||!state||!["ready","unsaved","saving"].includes(state.status)||server.recovery_requires_confirmation)return false;
      // Pin the workspace at the accepted explicit resource departure. An
      // old visit must not be reinterpreted after restoration or replacement.
      return openAssetPage(route.page,false,undefined,current,{...route,basis:{workspace_id:server.workspace_id,restore_epoch:server.restore_epoch}});
    }
    return route ? openAssetPage(route.page,false,undefined,current,route) : false;
  };
  const landing=fromAssets ? assets?.visit?.landing : undefined;
  const knowledgeRequest=landing?.kind==="knowledge" ? landing : undefined;
  const assetDocument=sourceVisitActive&&assets?.visit?.destination==="03"&&assets.visit.landing?.kind==="document"&&assets.visit.landing.page==="03" ? assets.visit.landing.row : undefined;
  const expectedDocument=documentOpenRequest?.expected??assetDocument;
  useEffect(()=>{if (knowledgeRequest) setKnowledgeLedger("open");},[knowledgeRequest]);
  const openAssetDocument = (id:string,keyboardTrigger:HTMLButtonElement,expected:Extract<ResourceLanding,{kind:"document"}>) => {
    if(!sourceVisitActive || !ownsAssets || !onOpenDocument || expected.page!=="03" || expected.row.document_id!==id) return;
    const token=routeVisit.current.token;
    const trigger=assetTrigger(keyboardTrigger);
    onOpenDocument(id,keyboardTrigger,()=>{
      if (routeVisit.current.token!==token || !routeVisit.current.active) return;
      setSourceTarget(undefined);
      assets?.record({destination:"03",trigger,landing:expected});
    });
  };
  const openAssetSource=(target:SourceJourneyTarget,current?:()=>boolean) => openAssetPage("03",false,()=>{
    setSourceTarget(target);setCandidateTarget(undefined);
  },current)!==false;
  const libraryToolVisit=sourceVisitActive&&sharedLibraryTool?.target===uiPageId?sharedLibraryTool:undefined;
  const visitLibraryTool=(id:string)=>{
    if((id==="04"||id==="21")&&onOpenLibraryTool)return sourceVisitActive?onOpenLibraryTool(id):false;
    if(libraryToolVisit?.origin===id&&onReturnLibraryTool)return onReturnLibraryTool();
    return onOpenPage?.(id);
  };
  const learningLibrary = Boolean(onOpenPage) && !selectedCapabilityId && isLearningLibraryPage(uiPageId);
  const contentOwnsParentReturn = learningLibrary || fromAssets && ["05","13"].includes(uiPageId??"") || !!uiPageId && ["03","08","09","10","14","15","16","17","18","20","22"].includes(uiPageId);
  const parentEntry = uiPageId ? uiEntryForPage(uiPageId) : undefined;
  const parent = fromAssets ? uiEntryForPage("23") : libraryToolVisit ? uiEntryForPage("02") : parentEntry?.pageId !== uiPageId ? parentEntry : undefined;
  const parentReturn = parent && onOpenPage ? <>{landing?.kind==="section" &&
    <span role="status" className="asset-location-status">已进入原页面。这里暂不能定位这条资源，请返回查看固定版本。</span>}
    <AaosButton variant="secondary" className="tide-parent-return" onClick={()=>libraryToolVisit&&onReturnLibraryTool?onReturnLibraryTool():onOpenPage(parent.pageId)}>
    <span aria-hidden="true">←</span> 返回{parent.label}{libraryToolVisit?.origin==="03"?" · 阅读与编辑":libraryToolVisit?.origin==="20"?" · 版本与历史":""}
  </AaosButton></> : undefined;
  const libraryGroup = uiPageId==="02" && sourceVisitActive && !keepRailFocus &&
    navigation?.spaceId==="library" && navigation.sequence>0 &&
    ["sources","documents","anchors"].includes(navigation.section) ? navigation : undefined;
  // The global active document is retained across pages. Only an explicit
  // document-export action should use it to select the Exchange documents tab.
  const exportRequested = navigation?.spaceId==="exchange" && navigation.section==="export" && navigation.sequence>0;
  const example = uiPageId==="03" && pageRequest?.id==="03" && pageRequest.practice;
  if (example) return <div ref={view} className="space-view" data-space-page="03" data-sideglass-active-view={sourceVisitActive?"true":"false"}>
    {sourceVisitActive && <GuidePractice key={pageRequest.sequence} visit={example} active={sourceVisitActive} exit={()=>onOpenPage?.("01")} openImport={()=>onOpenPage?.("16")}/>}
  </div>;
  const content = (() => {
  if (ownsAssets) return null;
  if (selectedCapabilityId || uiPageId === "17" || uiPageId === "18") {
    return <CanonicalCapabilitiesSpace onOpenExchangeSection={onOpenExchangeSection} onOpenQualification={onOpenQualification} parentReturn={uiPageId==="18" || selectedCapabilityId ? undefined : parentReturn} onSettingsSection={onSettingsSection}
      detailLanding={uiPageId==="18" || Boolean(selectedCapabilityId)} selectedCapabilityId={selectedCapabilityId}
      taskId={pageRequest?.id==="17"?pageRequest.taskId:undefined} detailTaskId={pageRequest?.id==="18"?pageRequest.taskId:undefined} catalogRequest={pageRequest?.id==="17"?pageRequest.sequence:undefined}
      onNavigate={onNavigate} onOpenPage={onOpenPage} onCapabilityRoute={onOpenCapability}
      onCatalogRoute={onOpenPage?()=>onOpenPage("17"):undefined} onEmptyDetailRoute={onOpenPage?()=>onOpenPage("18"):undefined}
      navigation={navigationFor(spaceId,navigation)} onTrail={onTrail}/>;
  }
  if(uiPageId==="03" && sourceTarget?.courseOrigin && sourceTarget.extracted) return <FixedTransformReader
    navigation={<LibraryReaderNavigation purpose="reader" onLibraryView={onOpenPage?visitLibraryTool:undefined}/>}
    target={sourceTarget} active={sourceVisitActive} onReturn={sourceVisitActive?returnToCourse:undefined} />;
  if (uiPageId === "02" || uiPageId === "03") return <CanonicalLibrarySpace onOpenModelSettings={onSettingsSection?()=>onSettingsSection("models"):undefined} futureHostActive={uiPageId==="02"&&sourceVisitActive} parentReturn={uiPageId==="03"?parentReturn:undefined} onReturnLibrary={onOpenPage?()=>onOpenPage("02"):undefined} onReadSource={readSourceJourney} onOpenReference={setPinnedReference} activationRevision={activationRevision} purpose={uiPageId === "02" ? "library" : "reader"} initialSourceTarget={uiPageId==="03"?sourceTarget:undefined} onReturnToCourse={uiPageId==="03"&&returnCourseOrigin&&sourceVisitActive?returnToCourse:undefined} initialDocumentId={initialDocumentId} documentOpenRequest={uiPageId==="03"?documentOpenRequest?.sequence:undefined} readerActive={uiPageId!=="03"||sourceVisitActive} expectedInitialDocument={uiPageId==="03"&&expectedDocument?.document_id===initialDocumentId?expectedDocument:undefined} readerFocusRequest={uiPageId==="03"?readerFocusRequest:undefined} onOpenDocument={openJourneyDocument} onOpenListedDocument={openListedDocument} onLibraryView={onOpenPage?visitLibraryTool:undefined} onOpenFolderBatch={onOpenFolderBatch} onOpenImport={()=>onOpenPage ? onOpenPage("16") : onNavigate("intake")} onKnowledge={candidateReview} onInspect={onInspect} onOpenCapability={onOpenCapability} navigation={uiPageId === "02" && keepRailFocus ? undefined : libraryGroup ? {...libraryGroup,explicit:true} : {section:"documents",sequence:1}} originalDirectoryActive={uiPageId==="02"&&sourceVisitActive} onTrail={onTrail} knowledgeLedger={uiPageId === "02" ? {
    expanded: knowledgeLedger === "open",
    onToggle: () => setKnowledgeLedger(mode => mode === "open" ? "closed" : "open"),
    panel: knowledgeLedger !== "new" && <CanonicalKnowledgeSpace resourceRequest={knowledgeRequest} embeddedLedgerOpen={knowledgeLedger === "open"} onOpenListedDocument={openListedDocument}
      onLearning={key => { if (key) onReviewItem?.(key); else onOpenPage?.("06"); }} />,
  } : undefined}/>;
  if (uiPageId === "21") return <CanonicalExpressionSpace headerInParent={learningLibrary} onTrail={onTrail} onOpenCapability={onOpenCapability}/>;
  if (uiPageId === "04") return <CanonicalRelationSpace libraryOrigin={!!libraryToolVisit} parentReturn={learningLibrary?parentReturn:undefined} onOpenReference={setPinnedReference} onOpenLibrary={()=>onOpenPage?onOpenPage("02"):onNavigate("vault")} onOpenImport={()=>onOpenPage?onOpenPage("16"):onNavigate("intake")} renderCollection={(document,envelope,change,pending,readOnly)=>{
    const attrs=envelope.attrs && typeof envelope.attrs==="object" && !Array.isArray(envelope.attrs) ? envelope.attrs as Record<string,unknown> : {};
    return <CollectionPanel document={document} value={attrs.archeaxis_collection} readOnly={readOnly} onPendingEditChange={pending} onOpenReference={setPinnedReference} onChange={value=>change({...envelope,attrs:{...attrs,archeaxis_collection:value}})}/>;
  }}/>;
  if (uiPageId === "05") return <CanonicalResearchSpace onOpenModelSettings={onSettingsSection?()=>onSettingsSection("models"):undefined} parentReturn={fromAssets?parentReturn:undefined} futureHostActive={sourceVisitActive} startAtTopics onOpenReference={setPinnedReference} onReadSource={readSourceJourney} onTrail={onTrail}/>;
  if(uiPageId&&["13","14","22"].includes(uiPageId))return <CanonicalControlledAiSpace active={sourceVisitActive} futureHostActive={sourceVisitActive} parentReturn={parentReturn} receiptReturnPage={receiptReturnPage} pageId={uiPageId} initialLearningItemKey={initialLearningItemKey ?? pendingReviewItemKey} onOpenPage={onOpenPage} onOpenReference={setPinnedReference} onOpenFolderBatch={onOpenFolderBatch}/>;
  if (uiPageId === "15") return <CanonicalResourcesSpace futureHostActive={sourceVisitActive} parentReturn={parentReturn} onOpenDocument={onOpenDocument} onOpenCapability={onOpenCapability}/>;
  if (uiPageId === "06" || uiPageId === "07") return <CanonicalLearningJourneySpace onOpenModelSettings={onSettingsSection?()=>onSettingsSection("models"):undefined} onOpenReference={setPinnedReference} reviewRequest={pageRequest?.id==="06"?pageRequest.sequence:undefined} libraryTabs={Boolean(onOpenPage)} pageId={uiPageId} initialItemKey={landing?.kind==="review"?landing.itemKey:fromAssets?undefined:initialLearningItemKey} onLearningItem={onReviewItem} onResumePractice={onReviewItem?draft=>onReviewItem(draft.item_key,"11",draft):undefined} onOpenPage={onOpenPage} onTrail={onTrail} onOpenPracticePreparation={onOpenPracticePreparation} onReadSource={readSourceJourney} sourceVisitActive={uiPageId==="07"&&sourceVisitActive} courseReturn={uiPageId==="07" && !fromAssets && courseReturn!==focusedCourseReturn.current?courseReturn:undefined}
    consumeCourseReturn={receipt=>{if(courseReturn===receipt)focusedCourseReturn.current=receipt;}} activationRevision={activationRevision} interactiveRequest={pageRequest?.id==="07"&&pageRequest.interactiveScene?{target:pageRequest.interactiveScene,sequence:pageRequest.sequence}:undefined}/>;
  if (uiPageId && ["08","09","10","11","12"].includes(uiPageId)) return <CanonicalTeachingSpace parentReturn={!learningLibrary?parentReturn:undefined} pageId={uiPageId} libraryTabs={learningLibrary} onOpenTeachingExchange={onOpenExchangeSection && (()=>onOpenExchangeSection("teaching"))} onPracticeItem={onReviewItem} initialItemKey={fromAssets?undefined:initialLearningItemKey ?? pendingReviewItemKey} onOpenPage={onOpenPage} onTrail={onTrail}
    initialPracticePreparation={uiPageId === "08" && !fromAssets ? initialPracticePreparation : undefined} onOpenReference={setPinnedReference}/>;
  if (uiPageId === "16") return <section className="stitch-exchange-workspace" aria-label="互通工作区"><CanonicalExchangeSpace navigation={navigationFor(spaceId,navigation)} active={sourceVisitActive} parentReturn={parentReturn} resultTarget={pageRequest?.id==="16"?pageRequest.result:undefined} qualificationRequest={pageRequest?.id==="16"?pageRequest.qualification:undefined} importRequest={!exportRequested&&navigation?.section!=="teaching"&&pageRequest?.id==="16"&&!pageRequest.qualification?pageRequest.sequence:undefined} requestedBatch={requestedBatch} onReadSource={readSourceJourney} onSelectRelations={selection=>readSourceJourney({source_id:selection.source_id,source_revision:selection.source_revision,sha256:selection.source_revision,folder_member:selection})} initialDocumentId={exportRequested?initialDocumentId:undefined} onOpenListedDocument={openListedDocument} onOpenPage={onOpenPage} onTrail={onTrail}/></section>;
  const semanticPage = uiPageId ? findUiPage(uiPageId) : undefined;
  if (semanticPage && !semanticPage.implemented) return <section className="ui-pending-page" aria-label={semanticPage.label}><h2>{semanticPage.label}尚未提供界面</h2><p>该能力的入口已保留，但当前版本还没有完整的用户路径。</p><button onClick={()=>onNavigate("settings")}>查看能力、依赖与系统状态</button></section>;
  if (uiPageId === "01") return <CanonicalWorkspaceSpace activationRevision={activationRevision} onReadSource={readSourceJourney} onNavigate={id=>{
    const destination = workbenchDestinations[id];
    if (onOpenPage && destination) onOpenPage(destination);
    else onNavigate(id);
  }} onOpenDocument={onOpenDocument} onOpenListedDocument={openListedDocument} onOpenReference={setPinnedReference} onReviewItem={onReviewItem}/>;
  if (uiPageId === "19") return <StitchSettingsSpace futureHostActive={sourceVisitActive} hasUnsavedDrafts={hasUnsavedDrafts} entry={settingsEntry} onOpenPage={onOpenPage} />;
  if (uiPageId === "20") return <section className="stitch-history-page" aria-label="历史与来源"><CanonicalLibrarySpace onOpenModelSettings={onSettingsSection?()=>onSettingsSection("models"):undefined} parentReturn={parentReturn} onOpenReference={setPinnedReference} activationRevision={activationRevision} purpose="history" onLibraryView={onOpenPage?visitLibraryTool:undefined} initialDocumentId={initialDocumentId} onInspect={onInspect} navigation={{section:"versions",sequence:1}} onTrail={onTrail} /></section>;
  // Never mount an untyped compatibility form behind a formal panel.
  return <div role="alert">页面未登记。<AaosButton onClick={()=>onNavigate("workspace")}>返回工作台</AaosButton></div>;
  })();

  return <div ref={view} className="space-view" data-space-page={uiPageId} data-sideglass-active-view={sourceVisitActive?"true":"false"} data-motion="enter">
    {(ownsAssets || (!sourceJourney && fromAssets)) && <div className="personal-asset-host" data-section="assets" hidden={!ownsAssets}>
      <PersonalAssetsSpace active={sourceVisitActive && ownsAssets} activationRevision={activationRevision}
        keepRailFocus={keepRailFocus} onOpenPage={onOpenPage && openAssetPage}
        onOpenResource={onOpenPage && openResource} onOpenReference={setPinnedReference}
        onOpenDocument={onOpenDocument && openAssetDocument} onReadSource={onOpenPage && openAssetSource}/>
    </div>}
    {!contentOwnsParentReturn && parentReturn}
    {landing?.kind==="record-summary" && landing.page===uiPageId && onOpenPage &&
      <FixedRecordSummary request={landing} onReturn={()=>onOpenPage("23")}/>}
    {landing?.kind==="document" && landing.page===uiPageId && onOpenPage &&
      ((uiPageId==="06" && ["plan","question"].includes(landing.category)) || (uiPageId==="07" && landing.category==="outline")) &&
      <LearningDocumentDialog request={landing} onReturn={()=>onOpenPage("23")}/>}
    {uiPageId==="05" && landing?.kind==="research-result" && onOpenPage &&
      <ResearchResultDialog request={landing} onReturn={()=>onOpenPage("23")}/>}
    {learningLibrary
    ? <LearningLibraryTabs page={uiPageId!} active={sourceVisitActive} activationRevision={activationRevision} openPage={onOpenPage} onOpenInteractiveScene={onOpenInteractiveScene} onPractice={onReviewItem?key=>onReviewItem(key,"11"):undefined} parentReturn={parentReturn} contentOwnsHeader={uiPageId==="04"} workspaceLabel={libraryToolVisit?"资料库":undefined} contextRail={libraryToolVisit?<LibraryReaderNavigation purpose="library" className="aaos-learning-rail" toolPage={uiPageId} onLibraryView={visitLibraryTool}/>:undefined}>{content}</LearningLibraryTabs>
    : content}{candidateTarget?<section ref={reviewRegion} tabIndex={-1} aria-label="同源候选审核"><button onClick={()=>setCandidateTarget(undefined)}>关闭候选审核</button><CanonicalKnowledgeSpace key={candidateTarget.knowledge_id} initialCandidate={candidateTarget} showMachine={false} onLearning={key=>{if(key)onReviewItem?.(key);else onOpenPage?.("06");}}/></section>:null}{!onOpenPinnedReference && pinned && <PinnedReferencePanel reference={pinned.reference} expectedDocumentSha={pinned.expectedDocumentSha} onClose={()=>setPinnedReference(null)} onOpenReference={setPinnedReference}/>}</div>;
}

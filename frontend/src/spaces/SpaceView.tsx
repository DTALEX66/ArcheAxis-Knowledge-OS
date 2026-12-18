import {CanonicalControlledAiSpace} from "./CanonicalControlledAiSpace";
import { findUiPage } from "../presentation/uiPages";
import { CanonicalWorkspaceSpace } from "./CanonicalWorkspaceSpace";
import { SpaceId } from "./spaces";
import { useCallback, useEffect, useRef, useState } from "react";
import { CanonicalLibrarySpace, type ReaderFocusRequest } from "./CanonicalLibrarySpace";
import { CanonicalKnowledgeSpace } from "./CanonicalKnowledgeSpace";
import { CanonicalLearningJourneySpace } from "./CanonicalLearningJourneySpace";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { CanonicalTeachingSpace } from "./CanonicalTeachingSpace";
import { CanonicalExchangeSpace } from "./CanonicalExchangeSpace";
import { CanonicalExpressionSpace } from "./CanonicalExpressionSpace";
import { CanonicalResearchSpace } from "./CanonicalResearchSpace";
import { CanonicalRelationSpace } from "./CanonicalRelationSpace";
import { ProjectHandoffReader } from "../components/ProjectHandoffReader";
import { PinnedReferencePanel } from "../components/PinnedReferencePanel";
import { CollectionPanel } from "../components/CollectionPanel";
import type { ObjectReference } from "../api/generated/research-contract";
import type { FolderBatchSelection } from "../presentation/ingestRelations";
import { CanonicalCapabilitiesSpace } from "./CanonicalCapabilitiesSpace";
import { CanonicalResourcesSpace } from "./CanonicalResourcesSpace";
import { StitchSettingsSpace } from "./StitchSettingsSpace";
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

import type { SourceJourneyTarget, CandidateJourneyTarget } from "../presentation/sourceJourney";
import type { PblPracticeSnapshot } from "../api/generated/teaching-contract";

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
  onOpenCapability, onOpenPage,
  navigation, keepRailFocus,
  selectedCapabilityId, uiPageId, initialDocumentId, readerFocusRequest, onOpenDocument, hasUnsavedDrafts,
  onTrail,
  initialLearningItemKey, onReviewItem, initialPracticePreparation, onOpenPracticePreparation, requestedBatch, onOpenFolderBatch,
  activationRevision, sourceJourney,
}: {
  spaceId: SpaceId;
  onInspect: InspectionHandler;
  onNavigate: (id: SpaceId) => void;
  onOpenCapability?: (id: string) => void; onOpenPage?: (id:string, keepRailFocus?:boolean, onAccepted?:()=>void)=>boolean|void|"pending";
  navigation?: SpaceNavigation;
  keepRailFocus?: boolean;
  selectedCapabilityId?: string | null;
  uiPageId?: string; initialDocumentId?: string; readerFocusRequest?:ReaderFocusRequest; onOpenDocument?: (id:string,keyboardTrigger?:HTMLButtonElement,onAccepted?:()=>void)=>void;
  hasUnsavedDrafts?: boolean;
  onTrail?: (levels: readonly ObjectTrailLevel[]) => void;
  initialLearningItemKey?: string; onReviewItem?: (key:string)=>void;
  initialPracticePreparation?: PblPracticeSnapshot;
  requestedBatch?:FolderBatchSelection; onOpenFolderBatch?:(selection:FolderBatchSelection)=>void;
  onOpenPracticePreparation?: (preparation: PblPracticeSnapshot) => void;
  activationRevision?: number;
  sourceJourney?: {target?:SourceJourneyTarget;onChange:(target?:SourceJourneyTarget)=>void};
}) {
   usePerformanceMonitor("SpaceView");
  const [localSourceTarget,setLocalSourceTarget]=useState<SourceJourneyTarget>();
  const sourceTarget=sourceJourney?sourceJourney.target:localSourceTarget;
  const setSourceTarget=sourceJourney?.onChange??setLocalSourceTarget;
  const working=useOptionalCoreWorkingState();
  const pendingReviews=Object.values(working?.state.pending_reviews??{});
  const recoveredReview=useRef<{scope:string;itemKey?:string}>({scope:""});
  const reviewScope=working?.server?`${working.server.workspace_id}:${working.server.restore_epoch}`:"";
  if(recoveredReview.current.scope!==reviewScope)recoveredReview.current={scope:reviewScope};
  if(pendingReviews.length===1)recoveredReview.current.itemKey=pendingReviews[0].item_key;
  const pendingReviewItemKey=recoveredReview.current.itemKey;
  const [candidateTarget,setCandidateTarget]=useState<CandidateJourneyTarget>();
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
    const accepted=()=>{applied=true;setSourceTarget(target);setCandidateTarget(undefined);};
    const result=onOpenPage("03",false,accepted);
    if(!applied && result!=="pending" && result!==false)accepted();
    return result!==false;
  };
  const candidateReview=(target?:CandidateJourneyTarget)=>{if(target)setCandidateTarget(target);else onNavigate("vault");};
  useEffect(()=>{if(sourceTarget)setCandidateTarget(undefined);},[sourceTarget]);
  useEffect(()=>{const clear=(event:Event)=>{if((event as CustomEvent<{confirmed?:boolean}>).detail?.confirmed){setLocalSourceTarget(undefined);setCandidateTarget(undefined);setKnowledgeLedger("new");}};window.addEventListener("workspace-invalidated",clear);return()=>window.removeEventListener("workspace-invalidated",clear);},[]);
  const view = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState<{ reference: ObjectReference; expectedDocumentSha?: string } | null>(null);
  const setPinnedReference = useCallback((reference: ObjectReference | null, expectedDocumentSha?: string) => {
    setPinned(reference ? { reference, expectedDocumentSha } : null);
  }, []);
  useEffect(()=>{setPinnedReference(null);},[uiPageId,spaceId,setPinnedReference]);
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
  const content = (() => {
  if (selectedCapabilityId) {
    return <CanonicalCapabilitiesSpace onNavigate={onNavigate} onOpenPage={onOpenPage} selectedCapabilityId={selectedCapabilityId} navigation={navigation} onTrail={onTrail} />;
  }
  if (uiPageId === "02" || uiPageId === "03") return <CanonicalLibrarySpace onReadSource={readSourceJourney} onOpenReference={setPinnedReference} activationRevision={activationRevision} purpose={uiPageId === "02" ? "library" : "reader"} initialSourceTarget={uiPageId==="03"?sourceTarget:undefined} initialDocumentId={initialDocumentId} readerFocusRequest={uiPageId==="03"?readerFocusRequest:undefined} onOpenDocument={openJourneyDocument} onOpenImport={()=>onOpenPage ? onOpenPage("16") : onNavigate("intake")} onKnowledge={candidateReview} onInspect={onInspect} onOpenCapability={onOpenCapability} navigation={uiPageId === "02" && keepRailFocus ? undefined : {section:"documents",sequence:1}} onTrail={onTrail} knowledgeLedger={uiPageId === "02" ? {
    expanded: knowledgeLedger === "open",
    onToggle: () => setKnowledgeLedger(mode => mode === "open" ? "closed" : "open"),
    panel: knowledgeLedger !== "new" && <CanonicalKnowledgeSpace embeddedLedgerOpen={knowledgeLedger === "open"}
      onLearning={key => { if (key) onReviewItem?.(key); else onOpenPage?.("06"); }} />,
  } : undefined}/>;
  if (uiPageId === "21") return <CanonicalExpressionSpace onTrail={onTrail} onOpenCapability={onOpenCapability}/>;
  if (uiPageId === "04") return <CanonicalRelationSpace onOpenReference={setPinnedReference} renderCollection={(document,envelope,change,pending,readOnly)=>{
    const attrs=envelope.attrs && typeof envelope.attrs==="object" && !Array.isArray(envelope.attrs) ? envelope.attrs as Record<string,unknown> : {};
    return <CollectionPanel document={document} value={attrs.archeaxis_collection} readOnly={readOnly} onPendingEditChange={pending} onOpenReference={setPinnedReference} onChange={value=>change({...envelope,attrs:{...attrs,archeaxis_collection:value}})}/>;
  }}/>;
  if (uiPageId === "05") return <CanonicalResearchSpace onOpenReference={setPinnedReference} onReadSource={readSourceJourney} onTrail={onTrail}/>;
  if(uiPageId&&["13","14","22"].includes(uiPageId))return <CanonicalControlledAiSpace pageId={uiPageId} initialLearningItemKey={initialLearningItemKey ?? pendingReviewItemKey} onOpenPage={onOpenPage} onOpenReference={setPinnedReference} onOpenFolderBatch={onOpenFolderBatch}/>;
  if (uiPageId === "15") return <CanonicalResourcesSpace onOpenDocument={onOpenDocument} onOpenCapability={onOpenCapability}/>;
  if (uiPageId === "06" || uiPageId === "07") return <CanonicalLearningJourneySpace pageId={uiPageId} initialItemKey={initialLearningItemKey} onLearningItem={onReviewItem} onOpenPage={onOpenPage} onTrail={onTrail} onOpenPracticePreparation={onOpenPracticePreparation}/>;
  if (uiPageId && ["08","09","10","11","12"].includes(uiPageId)) return <CanonicalTeachingSpace pageId={uiPageId} initialItemKey={initialLearningItemKey ?? pendingReviewItemKey} onOpenPage={onOpenPage} onTrail={onTrail}
    initialPracticePreparation={uiPageId === "08" ? initialPracticePreparation : undefined} onOpenReference={setPinnedReference}/>;
  if (uiPageId === "16") return <section className="stitch-exchange-workspace" aria-label="互通工作区"><CanonicalExchangeSpace requestedBatch={requestedBatch} onReadSource={readSourceJourney} onSelectRelations={selection=>readSourceJourney({source_id:selection.source_id,source_revision:selection.source_revision,sha256:selection.source_revision,folder_member:selection})} initialDocumentId={initialDocumentId} onOpenDocument={onOpenDocument} onOpenPage={onOpenPage} onTrail={onTrail}/><details className="exchange-card"><summary>项目交接资料</summary><ProjectHandoffReader /></details></section>;
  const semanticPage = uiPageId ? findUiPage(uiPageId) : undefined;
  if (semanticPage && !semanticPage.implemented) return <section className="ui-pending-page" aria-label={semanticPage.label}><h2>{semanticPage.label}尚未提供界面</h2><p>该能力的入口已保留，但当前版本还没有完整的用户路径。</p><button onClick={()=>onNavigate("settings")}>查看能力、依赖与系统状态</button></section>;
  if (spaceId === "workspace") return <CanonicalWorkspaceSpace activationRevision={activationRevision} onReadSource={readSourceJourney} onNavigate={id=>{
    const destination = workbenchDestinations[id];
    if (uiPageId === "01" && onOpenPage && destination) onOpenPage(destination);
    else onNavigate(id);
  }} onOpenDocument={onOpenDocument} onOpenReference={setPinnedReference} onReviewItem={onReviewItem}/>;
  if (uiPageId === "19") return <StitchSettingsSpace hasUnsavedDrafts={hasUnsavedDrafts} />;
  if (uiPageId === "20") return <section className="stitch-history-page" aria-label="历史与来源"><CanonicalLibrarySpace onOpenReference={setPinnedReference} activationRevision={activationRevision} purpose="history" initialDocumentId={initialDocumentId} onInspect={onInspect} navigation={{section:"versions",sequence:1}} onTrail={onTrail} /></section>;
  if (uiPageId === "18") return <CanonicalCapabilitiesSpace detailLanding onNavigate={onNavigate} onOpenPage={onOpenPage} onTrail={onTrail}/>;
  switch (spaceId) {
    case "library": case "intake": case "exchange":
      return <CanonicalLibrarySpace onOpenReference={setPinnedReference} activationRevision={activationRevision} initialDocumentId={initialDocumentId} onKnowledge={candidateReview} onInspect={onInspect} onOpenCapability={onOpenCapability} navigation={navigationFor(spaceId,navigation)} onTrail={onTrail}/>;
    case "vault": case "evidence": case "ai-assets":
      return <CanonicalKnowledgeSpace onLearning={()=>onNavigate("learning")} onTrail={onTrail}/>;
    case "learning": return <CanonicalLearningJourneySpace onOpenPage={onOpenPage} onTrail={onTrail}/>;
    case "settings": return <CanonicalCapabilitiesSpace onNavigate={onNavigate} onOpenPage={onOpenPage} navigation={navigationFor(spaceId,navigation)} onTrail={onTrail}/>;
  }
  })();

  return <div ref={view} className="space-view" data-motion="enter">{content}{candidateTarget?<section aria-label="同源候选审核"><button onClick={()=>setCandidateTarget(undefined)}>关闭候选审核</button><CanonicalKnowledgeSpace key={candidateTarget.knowledge_id} initialCandidate={candidateTarget} showMachine={false} onLearning={key=>{if(key)onReviewItem?.(key);else onOpenPage?.("06");}}/></section>:null}{pinned && <PinnedReferencePanel reference={pinned.reference} expectedDocumentSha={pinned.expectedDocumentSha} onClose={()=>setPinnedReference(null)} onOpenReference={setPinnedReference}/>}</div>;
}

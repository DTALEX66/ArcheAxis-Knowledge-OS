import {findPageFocusHeading, WorkspaceLocation} from "../design-system/shell";
import { useSideglassDock } from '../design-system/useSideglassDock';
import {SidebarRailTransportContext} from '../design-system/SidebarRailTransport';
import { useReferenceWorkspaceLayout } from '../design-system/useReferenceWorkspaceLayout';
import { OpticalLayer, OpticalWall } from '../design-system/OpticalLayer';
import { ClassroomLocation } from "../spaces/ReaderClassroom";
import { MaterialVisit } from "../presentation/materialVisit";
import { focusVisibleTarget, workspaceDialogOpen } from "../presentation/focus";
import { CoreWorkingStateSession, isSavedPracticeReturn, teachingDraftNeedsProtection, type LearningDraft, type WorkingRead } from "../presentation/coreWorkingState";
import { CoreReadingPlaceProvider, useCoreReadingPlace } from "../presentation/useCoreReadingPlace";
import { CoreWorkingStateProvider, useCoreWorkingState } from "../presentation/useCoreWorkingState";
import {CompanionSessionProvider} from "../companion/CompanionSessionProvider";
import {ConversationPanel} from "../components/ConversationPanel";
import {ZhizhiSidebarMode} from "../components/ZhizhiSidebarMode";
import {FrontendFailureNotice} from "../components/FrontendFailureNotice";
import {DiagnosticCenter, DiagnosticCenterTrigger, RawReceiptButton} from "../components/DiagnosticConsole";
import {userErrorMessage} from "../presentation/labels";
import { updateDraftOwners } from "../workspace/draftProtection";
import { DraftRecoveryScope, useDraftRecoveryRegistry, type RecoveryDraft } from "../workspace/draftRecovery";
import { installNativeCloseProtection } from "../workspace/nativeCloseProtection";
import {DocumentSnapshot} from "../components/DocumentSnapshot";
import type {JSONContent} from "@tiptap/core";
import { coreCommand } from "../api/core";
import { AaosButton, AaosDialog } from "../design-system/AaosPrimitives";
import { useAaosTheme } from "../design-system/ThemeProvider";
import { brandArtwork } from "../design-system/theme";
import { PinnedReferencePanel } from "../components/PinnedReferencePanel";
import { usePinnedReferenceOutlet } from "../components/usePinnedReferenceOutlet";
import type { ObjectReference } from "../api/generated/research-contract";
import type { FolderBatchSelection } from "../presentation/ingestRelations";
import type { PblPracticeSnapshot } from "../api/generated/teaching-contract";
import type { InteractiveSceneTarget } from "../presentation/openMaicSceneReader";
import { findUiPage, pageForSpace, uiEntryForPage, UI_PAGES } from "../presentation/uiPages";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { SpaceId, SPACES } from "../spaces/spaces";
import { StatusBar } from "../components/StatusBar";
import { SpaceRail } from "../components/SpaceRail";
import { Moon, Sun, Maximize, Minimize } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import qiPortrait from "../assets/sideglass/qi-mascot-v1.png";
import { MotionConfig } from "motion/react";
import { ActivityDock, type ActivityStatusSummary } from "../components/ActivityDock";
import { Inspector, type InspectionTarget } from "../components/Inspector";
import type { SettingsEntry, SettingsSection } from "../spaces/StitchSettingsSpace";
import { SpaceView, canonicalSurface, type DocumentOpenRequest, type SharedLibraryToolVisit } from "../spaces/SpaceView";
import { PersonalAssetVisit, type AssetVisit } from "../presentation/personalAssetVisit";
import type {ReaderFocusRequest} from "../spaces/CanonicalLibrarySpace";
import { DockWorkspace, type DockNavigationTarget, type LayoutStatusSummary } from "../workspace/DockWorkspace";
import { RecoveryShell } from "../components/RecoveryShell";
import { AaosIcon } from "../components/AaosIcon";
import { FusionWorkspaceRail, workspaceEntryLabel } from "../components/FusionWorkspaceRail";
import { WorkspaceContextMenu } from "../components/WorkspaceContextMenu";
import { FirstUseGuide, requestFirstUseGuide } from "../components/FirstUseGuide";
import type { PracticeVisit } from "../presentation/guideProgress";
import { ContextNav } from "../components/ContextNav";
import { NavTrail, type ObjectTrailLevel } from "../components/NavTrail";
import { StitchResearchOutlet } from "../components/StitchWorkspaceChrome";
import { focusSpaceSection, spaceSectionsFor, type SpaceSectionDef } from "../presentation/spaceSections";
import { EFFECTIVE_NAVIGATION_ENTRIES, resolveNavigationHash, resolveCapabilityTask, capabilityDetailHash } from "../presentation/navigation";
import {
  enterRecoverySafeMode,
  getRecoveryStatus,
  waitForCoreExit,
  getStatus,
  resetRuntimeClient,
  restoreRecoveryBackup,
  retryDesktopBackend,
} from "../api/workspace";
import { runtimeProjectionMessage } from "../api/client";
import { verifyCanonicalCore } from "../api/core";
import {
  checkingRecoveryStatus,
  failedRecoveryStatus,
  isRecoveryReady,
  type RecoveryStatusDto,
} from "../runtime/recovery";

const DESKTOP_LIVENESS_INTERVAL_MS = 10_000;
const RECOVERY_BOOT_POLL_MS = 250;
const RECOVERY_BOOT_TIMEOUT_MS = 30_000;
// AXW-UI-802: composite left navigation, central task area, on-demand inspector,
// and activity dock. Capability entries share one generated navigation projection.
function createWorkingSession() {
  return new CoreWorkingStateSession({
    read:()=>coreCommand<WorkingRead>("ui_state_read"),
    write:body=>coreCommand<WorkingRead>("ui_state_write",{body}),
    clearMachine:body=>coreCommand<WorkingRead>("ui_state_clear_machine",{body}),
    clearJob:body=>coreCommand<WorkingRead>("ui_state_clear_job",{body}),
    clearSaved:body=>coreCommand<WorkingRead>("ui_state_clear_saved",{body}),
    recover:body=>coreCommand<WorkingRead>("ui_state_recover",{body}),
  });
}
export function App() {
  const [session,setSession]=useState(createWorkingSession);
  useEffect(()=>{
    // Only a confirmed workspace replacement owns a new session. CAS/permission
    // refusals and ambiguous restore receipts retain the App-owned local drafts.
    const reset=(event:Event)=>{if((event as CustomEvent<{confirmed?:boolean}>).detail?.confirmed===true)setSession(createWorkingSession());};
    window.addEventListener("workspace-invalidated",reset);
    return()=>window.removeEventListener("workspace-invalidated",reset);
  },[]);
  return <CoreWorkingStateProvider session={session}><CoreReadingPlaceProvider><DraftRecoveryScope><CompanionSessionProvider><AppBody /><FrontendFailureNotice /><DiagnosticCenter /></CompanionSessionProvider></DraftRecoveryScope></CoreReadingPlaceProvider></CoreWorkingStateProvider>;
}
function recoverySummary(state: WorkingRead["recovery_candidates"] | undefined): string {
  if (!state) return "请核对上次的工作进度。";
  const counts: [number, string][] = [
    [Object.keys(state.drafts).length, "份文档草稿"],
    [Object.keys(state.learning_drafts ?? {}).length, "份学习草稿"],
    [Object.keys(state.teaching_drafts ?? {}).length, "份教学草稿"],
    [Object.keys(state.pending_jobs ?? {}).length, "个转换任务"],
    [Object.keys(state.pending_machine ?? {}).length, "个 AI 任务"],
    [Object.keys(state.pending_reviews ?? {}).length, "个复习任务"],
    [state.pending_openmaic ? 1 : 0, "个课件任务"],
    [state.openmaic_prompt_draft ? 1 : 0, "份课件提示词草稿"],
    [state.pending_original ? 1 : 0, "条待确认笔记"],
  ];
  const items = counts.filter(([n]) => n > 0).map(([n, label]) => n + " " + label);
  return items.length ? "待恢复内容包括 " + items.join("、") + "。" : "请核对上次的工作进度。";
}

function hasProtectedWork(state: WorkingRead["state"]) {
  return !!state.pending_original || Object.values(state.teaching_drafts ?? {}).some(teachingDraftNeedsProtection) ||
    [state.drafts, state.pending_jobs, state.pending_reviews, state.learning_drafts, state.pending_machine]
      .some(items => Object.keys(items ?? {}).length > 0);
}

/** Real fullscreen for the native host. Maximize is not fullscreen. */
function useFullscreenControl() {
  const [supported, setSupported] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
    let alive = true;
    getCurrentWindow().isFullscreen()
      .then(value => { if (alive) setFullscreen(value); })
      .catch(() => { if (alive) setNotice("暂时无法确认全屏状态，请重试。"); })
      .finally(() => { if (alive) setSupported(true); });
    return () => { alive = false; };
  }, []);
  async function toggle() {
    if (!supported || pending) return;
    setPending(true);
    setNotice("");
    try {
      const current = getCurrentWindow();
      const next = !(await current.isFullscreen());
      await current.setFullscreen(next);
      const actual = await current.isFullscreen();
      setFullscreen(actual);
      if (actual !== next) setNotice("窗口未切换全屏状态，请重试。");
    } catch {
      setNotice("全屏切换未确认，请检查窗口状态后重试。");
    } finally {
      setPending(false);
    }
  }
  return { supported, fullscreen, pending, toggle, notice, dismiss: () => setNotice("") };
}

function AppBody() {
  const working=useCoreWorkingState();
  const { theme, setTheme, sideglassLayout } = useAaosTheme();
  const fullscreenControl = useFullscreenControl();
  const recoverySources = useDraftRecoveryRegistry();
  const [recoveryDrafts, setRecoveryDrafts] = useState<RecoveryDraft[] | null>(null);
  const recoveryText = useRef<HTMLTextAreaElement>(null);
  const hydratedSession=useRef<CoreWorkingStateSession|null>(null);
  const adoptingWorkingScene=useRef(false);
  const [workingEntered,setWorkingEntered]=useState(false);
  // A ready work area owns live editors. A lost Core connection or a fresh
  // handshake must not unmount those editors and publish their cleanup as saved.
  const workspaceMounted = useRef(false);
  useLayoutEffect(() => { if (workingEntered) workspaceMounted.current = true; }, [workingEntered]);
  const desktop = Boolean(window.__TAURI__?.core?.invoke);
  const [initialNavigation] = useState(() => resolveNavigationHash(window.location.hash));
  const [activeSpace, setActiveSpace] = useState<SpaceId>(initialNavigation?.spaceId ?? "workspace");
  const [navigationOpen,setNavigationOpen] = useState(false);
  const [companionOpen, setCompanionOpen] = useState(false);
  const companionPanel = useRef<HTMLElement>(null);
  const companionOpener = useRef<HTMLElement | null>(null);
  const focusNextAuxiliary = useRef(false);
  const [uiPageId,setUiPageId] = useState<string|undefined>(initialNavigation?.capabilityId ? "18" : initialNavigation?.pageId ?? "01");
  const [pageRequest,setPageRequest]=useState<{id:string; sequence:number;practice?:PracticeVisit;taskId?:string;qualification?:{directionId?:string};result?:{source_id:string;sha256:string;jobId:string};interactiveScene?:InteractiveSceneTarget}|undefined>(
    initialNavigation?.view==="index" ? {id:"17", sequence:1, taskId:initialNavigation.taskId} : initialNavigation?.capabilityId&&initialNavigation.taskId ? {id:"18",sequence:1,taskId:initialNavigation.taskId} : undefined);
  const inGuidePractice = uiPageId === "03" && !!pageRequest?.practice;
  const [receiptReturnPage,setReceiptReturnPage]=useState<"13"|"14">("13");
  const [inClassroom,setInClassroom] = useState(false);
  const [openedDocumentId,setOpenedDocumentId] = useState<string|undefined>();
  const documentOpenSerial=useRef(0);
  const [documentOpenRequest,setDocumentOpenRequest]=useState<DocumentOpenRequest>();
  const [activeDockPanelId,setActiveDockPanelId] = useState<string>();
  const [dockNavigationRevision,setDockNavigationRevision] = useState(0);
  const [railKeyboardPage, setRailKeyboardPage] = useState<string | null>(null);
  const [assetVisit, setAssetVisit] = useState<AssetVisit>();
  const [sharedLibraryTool,setSharedLibraryTool]=useState<SharedLibraryToolVisit>();
  const assetFocus = useRef<HTMLElement | null>(null);
  const requestDockNavigation = useCallback(() => {
    setAssetVisit(undefined);
    setSharedLibraryTool(undefined);
    setDocumentOpenRequest(undefined);
    assetFocus.current=null;
    setActiveDockPanelId(undefined);
    setDockNavigationRevision(value=>value+1);
  },[]);
  const [initialLearningItemKey, setInitialLearningItemKey] = useState<string|undefined>();
  const [initialPracticePreparation, setInitialPracticePreparation] = useState<PblPracticeSnapshot>();
  useEffect(()=>{ if (uiPageId !== "08") setInitialPracticePreparation(undefined); }, [uiPageId]);
  const composing = useRef(false);
  // A section chosen inside the drawer runs after the modal has released focus. Radix's
  // close callback is the fast path; the timer is the fallback when it does not fire, so
  // the section either opens and receives focus or the drawer's return-to-trigger wins.
  const pendingSection = useRef<SpaceSectionDef | null>(null);
  const [selectedCapabilityId, setSelectedCapabilityId] = useState<string | null>(initialNavigation?.capabilityId ?? null);
  const [sectionNavigation, setSectionNavigation] = useState<{ spaceId: SpaceId; section: string; sequence: number }>({ spaceId: "library", section: "sources", sequence: 0 });
  const [objectTrail, setObjectTrail] = useState<readonly ObjectTrailLevel[]>([]);
  const unresolvedLink = "无法定位此链接。已保留当前工作区，你可以从导航重新选择。";
  const [sectionNotice, setSectionNotice] = useState<string | null>(() =>
    window.location.hash && !initialNavigation ? unresolvedLink : null);
  const [inspectionTarget, setInspectionTarget] = useState<InspectionTarget | null>(null);
  // Empty inspection never claims a desktop column until explicitly requested.
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [researchPreviewOpen, setResearchPreviewOpen] = useState(false);
  const [learningFocus, setLearningFocus] = useState(false);
  const [desktopReady, setDesktopReady] = useState(!desktop);
  const [verificationPending, setVerificationPending] = useState(desktop);
  const [recoveryStatus, setRecoveryStatus] = useState<RecoveryStatusDto | null>(
    desktop ? checkingRecoveryStatus() : null,
  );
  const recoveryOverWorkspace = desktop && !desktopReady && Boolean(recoveryStatus) && workspaceMounted.current;
  useEffect(() => { if (!recoveryOverWorkspace) setRecoveryDrafts(null); }, [recoveryOverWorkspace]);
  const recoveryBarrier = useRef(false);
  recoveryBarrier.current = recoveryOverWorkspace;
  const contentEntered = !desktop || workingEntered || workspaceMounted.current;
  const operation = useRef({ epoch: 0, mounted: true });
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const draftDirty = useRef(false);
  const draftOwners = useRef(new Set<string>());
  const practiceDraftOwners = useRef(new Set<string>());
  const [unsavedDrafts, setUnsavedDrafts] = useState(false);
  const [nativeClosePending, setNativeClosePending] = useState(false);
  const [nativeCloseError, setNativeCloseError] = useState("");
  useEffect(() => {
    if (!window.__TAURI__?.core?.invoke || !("__TAURI_INTERNALS__" in window)) return;
    return installNativeCloseProtection({
      isDirty: () => draftDirty.current,
      pending: value => { setNativeClosePending(value); if (value) setNativeCloseError(""); },
      error: setNativeCloseError,
    });
  }, []);
  const [workspaceRestoring, setWorkspaceRestoring] = useState(false);
  const restoringRef = useRef(false);
  const [restoreNotice, setRestoreNotice] = useState<{confirmed:boolean;message:string;receipt?:unknown}|null>(null);
  const [workspaceEpoch, setWorkspaceEpoch] = useState(0);
  const libraryVisitScope=JSON.stringify([working.server?.workspace_id,working.server?.restore_epoch,workspaceEpoch]);
  const scopedLibraryTool=sharedLibraryTool?.scope===libraryVisitScope?sharedLibraryTool:undefined;
  const [folderBatch, setFolderBatch] = useState<{selection:FolderBatchSelection;workspaceEpoch:number}>();
  useEffect(()=>{if(uiPageId!=="16")setFolderBatch(undefined);},[uiPageId]);
  const requestedBatch=folderBatch?.workspaceEpoch===workspaceEpoch?folderBatch.selection:undefined;
  const researchReference = uiPageId === "05" && contentEntered;
  const showResearchPreview = researchReference && !inspectorOpen;
  const referenceOpen = showResearchPreview ? researchPreviewOpen : inspectorOpen;
  const pinnedScope=JSON.stringify([working.server?.workspace_id,working.server?.restore_epoch,workspaceEpoch,uiPageId,activeSpace,activeDockPanelId,dockNavigationRevision,openedDocumentId,pageRequest?.sequence,sectionNavigation.sequence]);
  const pinnedOutlet=usePinnedReferenceOutlet(pinnedScope,contentEntered && (!desktop||desktopReady) && !selectedCapabilityId && !learningFocus && !workspaceRestoring && !recoveryOverWorkspace);
  const pinnedReference=pinnedOutlet.visible;
  const openPinnedReference=useCallback((reference:ObjectReference|null,expectedDocumentSha?:string)=>{
    if(restoringRef.current||recoveryBarrier.current)return false;
    const accepted=pinnedOutlet.open(reference,expectedDocumentSha);
    if(accepted&&reference)setCompanionOpen(false);
    return accepted;
  },[pinnedOutlet.open]);
  const searchPinPending=useRef(false);
  const openSearchReference=useCallback((reference:ObjectReference,sha?:string)=>{
    if(openPinnedReference(reference,sha))searchPinPending.current=true;
  },[openPinnedReference]);
  useEffect(()=>{
    if(commandPaletteOpen||!searchPinPending.current)return;
    searchPinPending.current=false;
    if(!pinnedReference)return;
    // Radix returns focus after closing the search dialog. Move into the
    // accepted reader only if the user hasn't already focused another action.
    const frame=requestAnimationFrame(()=>{
      if(workspaceDialogOpen())return;
      const host=document.querySelector<HTMLElement>('[data-pinned-reference-host="true"][data-reference-sequence="'+pinnedReference.sequence+'"]');
      const focus=document.activeElement;
      if(host&&(focus===document.body||focus===pinnedReference.opener||focus?.matches(".command-trigger")))
        focusVisibleTarget(host.querySelector<HTMLElement>(".ui-pinned-reference"),null);
    });
    return()=>cancelAnimationFrame(frame);
  },[commandPaletteOpen,pinnedReference]);
  const referenceVisible = (Boolean(pinnedReference) || referenceOpen) && !selectedCapabilityId && !learningFocus && !workspaceRestoring;
  const referenceWorkspace=useReferenceWorkspaceLayout();
  const companionVisible = contentEntered && companionOpen && !learningFocus && !referenceVisible && !workspaceRestoring;
  useLayoutEffect(() => {
    if (!focusNextAuxiliary.current) return;
    if (companionVisible) companionPanel.current?.focus();
    else if (referenceVisible) document.querySelector<HTMLElement>('.fusion-reference button[aria-label="关闭相关资料"]')?.focus();
    focusNextAuxiliary.current = false;
  }, [companionVisible, referenceVisible]);
  const [dockToolsHost, setDockToolsHost] = useState<HTMLDivElement | null>(null);
  const [activityHost,setActivityHost]=useState<HTMLDivElement|null>(null);
  const [activitySummary,setActivitySummary]=useState<ActivityStatusSummary|null>(null);
  const [layoutSummary,setLayoutSummary]=useState<LayoutStatusSummary|null>(null);
  const [workingDetailsOpen,setWorkingDetailsOpen]=useState(false);
  const workingDetailsOpener=useRef<HTMLButtonElement|null>(null);
  const [knowledgeRailCollapsed,setKnowledgeRailCollapsed]=useState(false);
  const railCollapseControl=useRef<HTMLButtonElement>(null), railCollapseFocus=useRef(false);
  useLayoutEffect(()=>{
    if(!railCollapseFocus.current)return;
    railCollapseFocus.current=false;
    // Some DOM engines lose focus when moving a focused keyed footer control.
    // Restore only from the explicit user toggle, never on unrelated navigation.
    if(!document.activeElement||document.activeElement===document.body)railCollapseControl.current?.focus({preventScroll:true});
  },[knowledgeRailCollapsed]);
  const [compactRail,setCompactRail]=useState(()=>window.matchMedia?.("(max-width: 720px)").matches??false);
  const [drawerOpen,setDrawerOpen]=useState(false);
  const [directoryOutlet,setDirectoryOutlet]=useState<HTMLDivElement|null>(null);
  const sideglass = useSideglassDock(sideglassLayout,!knowledgeRailCollapsed?directoryOutlet:null);
  const bindSideglass = useCallback((element:HTMLDivElement|null)=>{
    sideglass.bind(element);
    if(element)element.inert=recoveryOverWorkspace;
  },[sideglass.bind,recoveryOverWorkspace]);
  const menuTrigger=useRef<HTMLButtonElement>(null);
  const navigationOrigin=useRef<{opener:HTMLButtonElement; disclosure:HTMLDetailsElement|null; wasOpen:boolean}|null>(null);
  const navigationCancelled=useRef(false);
  const drawerSelected=useRef(false);
  const pageFocus=useRef<string|null>(uiPageId??null);
  const objectFocus=useRef<string|null>(null);
  const firstPageFocus=useRef(true);
  const [initialLayoutReady,setInitialLayoutReady]=useState(!desktop);
  const layoutSettled=useCallback(()=>setInitialLayoutReady(true),[]);
  const currentPage=useRef(uiPageId);
  useEffect(()=>{
    const media=window.matchMedia?.("(max-width: 720px)");
    if(!media)return;
    const resize=()=>{setCompactRail(media.matches);if(!media.matches)setDrawerOpen(false);};
    resize();media.addEventListener?.("change",resize);
    return ()=>media.removeEventListener?.("change",resize);
  },[]);
  useEffect(()=>{
    const region=objectFocus.current;
    if(!region)return;
    const expectedPage=region==="versions"?"20":"02";
    if(activeSpace!=="library" || uiPageId!==expectedPage || sectionNavigation.section!==region){
      objectFocus.current=null;
      return;
    }
    if(!contentEntered || navigationOpen)return;
    pageFocus.current=null;
    let frame=0,attempt=0;
    const gestures=new AbortController();
    const finish=()=>{objectFocus.current=null;gestures.abort();cancelAnimationFrame(frame);};
    for(const event of ["pointerdown","keydown","wheel"])
      window.addEventListener(event,finish,{capture:true,signal:gestures.signal});
    const focus=()=>{
      if(objectFocus.current!==region)return;
      if(!workspaceDialogOpen() && focusSpaceSection(region,expectedPage)){finish();return;}
      if(++attempt<32)frame=requestAnimationFrame(focus);
      else{
        setSectionNotice("当前分组无法定位，请先选择对应的资料。");
        finish();
      }
    };
    frame=requestAnimationFrame(focus);
    return ()=>{gestures.abort();cancelAnimationFrame(frame);};
  },[activeSpace,contentEntered,navigationOpen,sectionNavigation,uiPageId]);
  useEffect(()=>{
    if(currentPage.current!==uiPageId){
      firstPageFocus.current=false;
      currentPage.current=uiPageId;
      if(railKeyboardPage===uiPageId||!uiPageId){pageFocus.current=null;return;}
      pageFocus.current=objectFocus.current ? null : uiPageId;
    }
    if(!contentEntered||!pageFocus.current||drawerOpen||navigationOpen)return;
    if(firstPageFocus.current&&!initialLayoutReady)return;
    let frame=0,tries=0;
    // A newer physical gesture wins while the retained panel is being attached.
    const gestures = new AbortController();
    const cancelAssetFocus = () => {assetFocus.current=null;pageFocus.current=null;};
    if (uiPageId==="23" || (uiPageId==="16" && requestedBatch)) {
      const options={capture:true,signal:gestures.signal};
      window.addEventListener("pointerdown",cancelAssetFocus,options);
      window.addEventListener("keydown",cancelAssetFocus,options);
      window.addEventListener("wheel",cancelAssetFocus,options);
      window.addEventListener("blur",cancelAssetFocus,{signal:gestures.signal});
    }
    const focusTitle=()=>{
      if(pageFocus.current!==uiPageId||++tries>32)return;
      if(!workspaceDialogOpen()){
        const host=document.querySelector(".app-shell .fusion-desk main");
        if (uiPageId==="23" && assetFocus.current) {
          const trigger=assetFocus.current;
          const scope=trigger.closest('[data-section="assets"]');
          if (scope && host?.contains(trigger) && trigger.getClientRects().length &&
            !trigger.closest("[disabled],[inert],[hidden],[aria-disabled=true],[aria-hidden=true],[data-sideglass-active-view=false]")) {
            assetFocus.current=null;
            pageFocus.current=null;
            gestures.abort();
            if(!scope.contains(document.activeElement)) trigger.focus({preventScroll:true});
            return;
          }
        }
        const heading=findPageFocusHeading(host,uiPageId);
        if(heading){
          pageFocus.current=null;
          gestures.abort();
          if (uiPageId==="23") assetFocus.current=null;
          const startup=firstPageFocus.current;
          firstPageFocus.current=false;
          if(startup && document.activeElement && document.activeElement!==document.body)return;
          if(uiPageId==="23" && host?.contains(document.activeElement) &&
            document.activeElement?.closest('[data-sideglass-active-view="true"] [data-section="assets"]'))return;
          if(host?.contains(document.activeElement)&&document.activeElement?.matches("input,textarea,[contenteditable=true],[data-reader-position],[data-task-id]"))return;
          if(uiPageId==="17" && host?.contains(document.activeElement) &&
            document.activeElement?.closest("[data-entry-id],[data-task-id]"))return;
          if(uiPageId==="18" && host?.contains(document.activeElement) &&
            document.activeElement?.matches('[data-section="details"] article > h3, [data-section="details"] article [data-capability-detail-focus="true"]'))return;
          // Restoring a saved dock layout can detach a focused catalog row.
          // Use the accepted target only if it survived the restore and filters.
          if (uiPageId === "17" && pageRequest?.id === "17" && pageRequest.taskId) {
            const row = Array.from(host?.querySelectorAll<HTMLElement>("[data-task-id]") ?? [])
              .find(el => el.dataset.taskId === pageRequest.taskId && el.getClientRects().length &&
                !el.closest("[inert],[hidden],[aria-hidden=true]"));
            if (row) {
              row.focus({preventScroll:true});
              row.scrollIntoView?.({block:"center",inline:"nearest",behavior:"instant"});
              return;
            }
          }
          if (uiPageId === "16" && requestedBatch) {
            const button = host?.querySelector<HTMLButtonElement>(
              '[data-space-page="16"] [data-folder-batch-trigger="true"]:enabled');
            if (button?.getClientRects().length && !button.closest('[hidden],[inert],[aria-hidden=true]')) {
              button.focus({preventScroll:true});
              button.scrollIntoView?.({block:"nearest",behavior:"instant"});
              return;
            }
          }
          heading.tabIndex=-1;
          heading.focus({preventScroll:true});
          heading.scrollIntoView?.({block:"nearest",inline:"nearest",behavior:"instant"});
          return;
        }
      }
      frame=requestAnimationFrame(focusTitle);
    };
    frame=requestAnimationFrame(focusTitle);
    return ()=>{gestures.abort();cancelAnimationFrame(frame);};
  },[uiPageId,railKeyboardPage,drawerOpen,navigationOpen,initialLayoutReady,contentEntered,pageRequest,requestedBatch]);
  const [researchMaterialsHost, setResearchMaterialsHost] = useState<HTMLDivElement | null>(null);
  const inspectorOrigin=useRef<{element:HTMLElement;view:Element|null;route:string}|null>(null);
  const rememberInspectorOrigin=useCallback((trigger?:HTMLElement)=>{
    const element=trigger??document.activeElement;
    if(!(element instanceof HTMLElement)||!element.isConnected||element===document.body||element.closest(".fusion-reference,[hidden],[inert],[aria-hidden=true]"))return;
    inspectorOrigin.current={element,view:document.querySelector(".space-view[data-sideglass-active-view=true]"),route:window.location.hash};
  },[]);
  const closeReference = useCallback(() => {
    if(pinnedReference){pinnedOutlet.dismiss(true);return;}
    const origin=inspectorOrigin.current;
    inspectorOrigin.current=null;
    if (document.activeElement?.closest(".fusion-reference")) {
      const currentView=document.querySelector(".space-view[data-sideglass-active-view=true]");
      const preferred=origin?.element.isConnected&&origin.view===currentView&&origin.route===window.location.hash?origin.element:null;
      focusVisibleTarget(preferred,document.querySelector<HTMLElement>(".orbit-utilities:not([open]) > summary, button.inspector-trigger"));
    }
    if (showResearchPreview) setResearchPreviewOpen(false);
    else setInspectorOpen(false);
  }, [showResearchPreview,pinnedReference,pinnedOutlet.dismiss]);
  const openResearchPreview = useCallback((trigger?:HTMLElement) => {
    if (!restoringRef.current && !recoveryBarrier.current) {
      rememberInspectorOrigin(trigger);
      pinnedOutlet.dismiss(false);
      setCompanionOpen(false);
      setInspectorOpen(false);
      setResearchPreviewOpen(true);
    }
  }, [pinnedOutlet.dismiss,rememberInspectorOrigin]);
  const navigationHash = useRef(window.location.hash);
  // A pending choice owns only this transition. Never grant the next click a bypass.
  const pendingLeave = useRef<{from:string; commit:()=>void}>();
  const [askingToLeave, setAskingToLeave] = useState(false);
  const stayButton = useRef<HTMLButtonElement>(null);
  const settleLeave = useCallback((leave:boolean) => {
    const pending = pendingLeave.current;
    pendingLeave.current = undefined;
    setAskingToLeave(false);
    if (leave && pending && pending.from===navigationHash.current &&
        !restoringRef.current && !recoveryBarrier.current && !composing.current) pending.commit();
  }, []);
  useLayoutEffect(()=>{
    if (recoveryOverWorkspace) settleLeave(false);
  },[recoveryOverWorkspace,settleLeave]);
  const guardTransition = useCallback((commit:()=>void, protect=true) => {
    if (restoringRef.current || recoveryBarrier.current || composing.current || pendingLeave.current) return false;
    if (protect && draftDirty.current) {
      pendingLeave.current={from:navigationHash.current,commit};
      setAskingToLeave(true);
      return "pending" as const;
    }
    commit();
    return true;
  },[]);
  const liveness = useRef<{
    generation: number;
    timeout: ReturnType<typeof globalThis.setTimeout> | null;
  }>({ generation: 0, timeout: null });

  useEffect(() => {
    const start = () => { composing.current = true; };
    const end = () => { composing.current = false; };
    window.addEventListener("compositionstart", start, true);
    window.addEventListener("compositionend", end, true);
    return () => {
      window.removeEventListener("compositionstart", start, true);
      window.removeEventListener("compositionend", end, true);
      composing.current = false;
    };
  }, []);

  useEffect(() => {
    operation.current.mounted = true;
    return () => {
      operation.current.mounted = false;
      operation.current.epoch += 1;
    };
  }, []);

  useEffect(() => {
    const listener = (event: Event) => {
      const value = (event as CustomEvent<unknown>).detail;
      draftDirty.current = updateDraftOwners(draftOwners.current, value);
      if (value && typeof value==="object" && "owner" in value && typeof value.owner==="string" &&
        value.owner.startsWith("learning-review:")) {
        if (draftOwners.current.has(value.owner) && "practiceDraftOnly" in value && value.practiceDraftOnly===true)
          practiceDraftOwners.current.add(value.owner);
        else practiceDraftOwners.current.delete(value.owner);
      }
      setUnsavedDrafts(draftDirty.current);
    };
    window.addEventListener("archeaxis-draft-dirty", listener);
    return () => window.removeEventListener("archeaxis-draft-dirty", listener);
  }, []);

  useEffect(() => {
    const lock = () => {
      restoringRef.current = true;
      settleLeave(false);
      setRestoreNotice(null); setNavigationOpen(false); setInspectorOpen(false); pinnedOutlet.dismiss(false);
      liveness.current.generation += 1;
      if (liveness.current.timeout !== null) globalThis.clearTimeout(liveness.current.timeout);
      for (const area of document.querySelectorAll(".app-body, .status-bar, .activity-dock, .ui-navigation-trigger, .aaos-dialog-overlay, .aaos-dialog-content")) area.setAttribute("inert", "");
      setWorkspaceRestoring(true);
    };
    const unlock = () => {
      restoringRef.current = false;
      for (const area of document.querySelectorAll(".app-body, .status-bar, .activity-dock, .ui-navigation-trigger, .aaos-dialog-overlay, .aaos-dialog-content")) area.removeAttribute("inert");
      setWorkspaceRestoring(false);
    };
    const invalidate = (event:Event) => {
      settleLeave(false);
      const detail=(event as CustomEvent<{confirmed?:boolean;message?:string;receipt?:unknown}>).detail;
      setRestoreNotice({receipt:detail?.receipt,confirmed:detail?.confirmed===true,message:typeof detail?.message==="string"?detail.message:"恢复结果尚未确认，旧视图已失效，请核对当前工作区。"});
      composing.current = false;
      resetRuntimeClient();
      // Every mounted data view and editor belongs to the replaced workspace.
      draftOwners.current.clear(); practiceDraftOwners.current.clear(); draftDirty.current = false; setUnsavedDrafts(false);
      workspaceMounted.current = false; setWorkingEntered(false);
      setWorkspaceEpoch(value => value + 1);
      setReceiptReturnPage("13");
      requestDockNavigation();
      setPageRequest(last=>last?.practice ? undefined : last);
      setUiPageId("01"); setActiveSpace("workspace"); setOpenedDocumentId(undefined); setInitialLearningItemKey(undefined);
      setSelectedCapabilityId(null); setInspectionTarget(null); setObjectTrail([]);
      pinnedOutlet.dismiss(false);
      setLearningFocus(false); setNavigationOpen(false);
      const hash = "#page=01";
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${hash}`);
      navigationHash.current = hash;
    };
    // Capture before portal/CommandPalette/window listeners, even in the same
    // dispatch turn before React has applied the restoring state render.
    const blockInteraction=(event:Event)=>{
      if (!restoringRef.current) {
        if (!recoveryBarrier.current) return;
        const insideRecovery = event.target instanceof Element && Boolean(event.target.closest(".runtime-recovery-dialog"));
        // The recovery controls remain live. Global palettes/Inspector shortcuts
        // cannot escape the modal and activate an unavailable business view.
        const shortcut = event instanceof KeyboardEvent && (event.ctrlKey || event.metaKey || event.altKey)
          && ["k", "i"].includes(event.key.toLowerCase());
        if (insideRecovery && !shortcut) return;
      }
      event.preventDefault();event.stopImmediatePropagation();
    };
    const blockedEvents=["keydown","pointerdown","click","beforeinput","input","change","submit"];
    for(const name of blockedEvents)window.addEventListener(name,blockInteraction,true);
    window.addEventListener("workspace-restore-start", lock);
    window.addEventListener("workspace-restore-finish", unlock);
    window.addEventListener("workspace-invalidated", invalidate);
    return () => {
      for(const name of blockedEvents)window.removeEventListener(name,blockInteraction,true);
      unlock();
      window.removeEventListener("workspace-restore-start", lock);
      window.removeEventListener("workspace-restore-finish", unlock);
      window.removeEventListener("workspace-invalidated", invalidate);
    };
  }, []);

  useEffect(() => {
    const protectDocumentClose = (event: BeforeUnloadEvent) => {
      if (!draftDirty.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", protectDocumentClose);
    return () => window.removeEventListener("beforeunload", protectDocumentClose);
  }, []);

  useEffect(() => {
    const listener = (event: Event) => {
      const focused = (event as CustomEvent<boolean>).detail === true;
      setLearningFocus(focused);
      if (focused) setInspectorOpen(false);
    };
    window.addEventListener("archeaxis-learning-focus", listener);
    return () => window.removeEventListener("archeaxis-learning-focus", listener);
  }, []);

  const enterSpace = useCallback((id: SpaceId, explicitPage?: string) => {
    const owner=findUiPage(explicitPage??"")??pageForSpace(id);
    // The exercise belongs to one explicit visit, never a restored document, tab or deep link.
    setPageRequest(last=>last?.practice ? undefined : last);
    requestDockNavigation();
    setRailKeyboardPage(null);
    setNavigationOpen(false);
    setUiPageId(owner.id);
    setActiveSpace(owner.space);
    if(id!=="learning"&&learningFocus){setLearningFocus(false);window.dispatchEvent(new CustomEvent("archeaxis-learning-focus",{detail:false}));}
    setSelectedCapabilityId(null);
    setInspectionTarget(null);
    setObjectTrail([]);
    setSectionNotice(null);
    const nextHash = `#space=${encodeURIComponent(id)}`;
    if (window.location.hash !== nextHash) window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${nextHash}`);
    navigationHash.current = nextHash;
  }, [learningFocus]);

  const [settingsEntry, setSettingsEntry] = useState<SettingsEntry|undefined>(
    initialNavigation?.view==="models" ? {section:"models"} : undefined);
  const requestPage = useCallback((id:string, keepRailFocus = false, onAccepted?:()=>void, stillCurrent?:()=>boolean, returningToDraft=false, forceGuard=false) => {
    const page=findUiPage(id);
    if (!page || (stillCurrent && !stillCurrent())) return false;
    const same = uiPageId === id && activeSpace === page.space && !selectedCapabilityId;
    // These pages share one mounted journey; changing its visible panel retains
    // frozen requests and dirty owners. Leaving the family still uses navigate.
    const retainedAiJourney = uiPageId !== undefined &&
      ["13", "14", "22"].includes(uiPageId) && ["13", "14", "22"].includes(id) &&
      activeSpace === "ai-assets" && page.space === "ai-assets" && !selectedCapabilityId;
    return guardTransition(()=>{
      if(stillCurrent && !stillCurrent())return;
      objectFocus.current=null;
      if (same || retainedAiJourney) {setNavigationOpen(false);requestDockNavigation();}
      else enterSpace(page.space,id);
      setPageRequest(last=>({id,sequence:(last?.sequence??0)+1}));
      if(id==="22"&&uiPageId!=="22")setReceiptReturnPage(uiPageId==="14"?"14":"13");
      if (id==="23" && !keepRailFocus && assetVisit && assetVisit.destination===uiPageId)
        assetFocus.current=assetVisit.trigger;
      setRailKeyboardPage(keepRailFocus ? id : null);
      setUiPageId(id);
      const hash=`#page=${encodeURIComponent(id)}`;
      if(window.location.hash!==hash) window.history.replaceState(null,"",`${window.location.pathname}${window.location.search}${hash}`);
      navigationHash.current=hash;
      if(id==="19") setSettingsEntry(undefined);
      if(id==="02")setSectionNavigation({spaceId:"library",section:"sources",sequence:0});
      // A new explicit visit to Exchange must not replay an older object-tab request.
      if(id==="16")setSectionNavigation(previous=>({spaceId:"exchange",section:"",sequence:previous.sequence+1}));
      onAccepted?.();
    },forceGuard || inGuidePractice || (!same && !retainedAiJourney && !returningToDraft));
  },[enterSpace, guardTransition, uiPageId, activeSpace, selectedCapabilityId, requestDockNavigation, assetVisit, inGuidePractice]);
  const navigate = useCallback((id:SpaceId)=>requestPage(pageForSpace(id).id)===true,[requestPage]);
  const openInteractiveScene = useCallback((target:InteractiveSceneTarget, accepted:()=>void, stillCurrent:()=>boolean) =>
    requestPage("07",false,()=>{setPageRequest(last=>last?.id==="07"?{...last,interactiveScene:target}:last);accepted();},stillCurrent,false,true),[requestPage]);
  // Only an accepted visit carries the read-only direction. An ordinary
  // import gets a new page request and never reuses a previous direction.
  const requestQualification = useCallback((directionId?:string) =>
    requestPage("16",false,()=>setPageRequest(last=>last?.id==="16"
      ? {...last,qualification:{directionId}} : last)), [requestPage]);
  const requestExchangeSection = useCallback((section:import("../spaces/CapabilityTaskIndex").ExchangeSection) =>
    requestPage("16",false,()=>setSectionNavigation(last=>({
      spaceId:"exchange",section,sequence:last.sequence+1
    }))),[requestPage]);
  const requestSettingsSection = useCallback((section: SettingsSection, accepted?: () => void, valid?: () => boolean) =>
    requestPage("19", false, () => { setSettingsEntry({section}); accepted?.(); },valid), [requestPage]);
  const openPage=useCallback((id:string,keepRailFocus=false)=>requestPage(id,keepRailFocus)===true,[requestPage]);
  // Shared tools retain only an explicitly accepted visit from the library.
  // Restore the actual prior host/section, rather than navigate to a default
  // page or construct a new document identity.
  const openLibraryTool=useCallback((target:string)=>{
    if(target!=="04"&&target!=="21")return false;
    const previous=scopedLibraryTool?.target===uiPageId?scopedLibraryTool:undefined;
    if(previous?.target===target)return true;
    const origin=previous??(["02","03","20"].includes(uiPageId??"")?{
      origin:uiPageId as SharedLibraryToolVisit["origin"],panelId:activeDockPanelId,
      documentId:openedDocumentId,section:sectionNavigation,scope:libraryVisitScope
    }:undefined);
    if(!origin)return false;
    return requestPage(target,false,()=>setSharedLibraryTool({...origin,target}));
  },[uiPageId,activeDockPanelId,openedDocumentId,sectionNavigation,scopedLibraryTool,libraryVisitScope,requestPage]);
  const returnLibraryTool=useCallback(()=>{
    if(!scopedLibraryTool||scopedLibraryTool.target!==uiPageId)return false;
    const origin=scopedLibraryTool;
    return requestPage(origin.origin,false,()=>{
      setActiveDockPanelId(origin.panelId);
      setOpenedDocumentId(origin.documentId);
      setSectionNavigation(origin.section);
    });
  },[scopedLibraryTool,uiPageId,requestPage]);
  const openPracticePreparation = useCallback((preparation: PblPracticeSnapshot) => {
    requestPage("08",false,()=>setInitialPracticePreparation(preparation));
  }, [requestPage]);
  const openFolderBatch = useCallback((selection:FolderBatchSelection) => {
    requestPage("16",false,()=>setFolderBatch({selection,workspaceEpoch}));
  }, [requestPage,workspaceEpoch]);
  const activateDockView = useCallback((target:DockNavigationTarget) => {
    if(restoringRef.current||recoveryBarrier.current||composing.current)return false;
    const page=findUiPage(target.uiPageId??"");if(!page)return false;
    const capability=target.selectedCapabilityId??null;
    const capabilityTask=capability?resolveCapabilityTask(capability,target.capabilityTaskId):undefined;
    const reader=["02","03","20"].includes(page.id);
    const same=uiPageId===page.id&&activeSpace===target.spaceId&&selectedCapabilityId===capability&&(!capability||pageRequest?.taskId===capabilityTask)&&(!reader||openedDocumentId===target.initialDocumentId);
    const retainedAiJourney=uiPageId!==undefined&&["13","14","22"].includes(uiPageId)&&["13","14","22"].includes(page.id)&&activeSpace==="ai-assets"&&target.spaceId==="ai-assets"&&!selectedCapabilityId&&!capability;
    return guardTransition(()=>{
      // A split must not add or move any view before this exact transition is accepted.
      if(target.placeSplit && !target.placeSplit())return;
      setRailKeyboardPage(null);
      if (!same) {
        assetFocus.current=page.id==="23" && assetVisit?.destination===uiPageId ? assetVisit?.trigger??null : null;
        setAssetVisit(undefined);
        setSharedLibraryTool(target.sharedLibraryTool?.scope===libraryVisitScope&&target.sharedLibraryTool.target===page.id?target.sharedLibraryTool:undefined);
      }
      setDocumentOpenRequest(undefined);
      setPageRequest(last=>capability?{id:"18",sequence:(last?.sequence??0)+1,taskId:capabilityTask}:last?.practice ? undefined : last);
      setActiveDockPanelId(target.panelId);setUiPageId(page.id);setActiveSpace(target.spaceId);setSelectedCapabilityId(capability);
      if(reader)setOpenedDocumentId(target.initialDocumentId);
      setNavigationOpen(false);
      if(!same){setInspectionTarget(null);setObjectTrail([]);setSectionNotice(null);}
      if(target.spaceId!=="learning"&&learningFocus){setLearningFocus(false);window.dispatchEvent(new CustomEvent("archeaxis-learning-focus",{detail:false}));}
      const hash=capability?capabilityDetailHash(capability,capabilityTask):`#page=${encodeURIComponent(page.id)}`;
      window.history.replaceState(null,"",`${window.location.pathname}${window.location.search}${hash}`);navigationHash.current=hash;
    },inGuidePractice || Boolean(target.placeSplit) || (!same && !retainedAiJourney))===true;
  },[uiPageId,activeSpace,selectedCapabilityId,openedDocumentId,learningFocus,guardTransition,assetVisit,inGuidePractice,pageRequest?.taskId,libraryVisitScope]);
  const pendingReaderFocus=useRef<ReaderFocusRequest>();
  const [readerFocusRequest,setReaderFocusRequest]=useState<ReaderFocusRequest>();
  const cancelReaderFocus=useCallback(()=>pendingReaderFocus.current?.cancel(),[]);
  useLayoutEffect(()=>{
    if(uiPageId!=="03"||pendingReaderFocus.current?.documentId!==openedDocumentId) cancelReaderFocus();
  },[uiPageId,openedDocumentId,cancelReaderFocus]);
  useLayoutEffect(()=>cancelReaderFocus,[workspaceEpoch,cancelReaderFocus]);
  const openDocument = useCallback((id:string, keyboardTrigger?:HTMLButtonElement, onAccepted?:()=>void, expected?:DocumentOpenRequest["expected"]) => guardTransition(()=>{
    enterSpace("library","03");
    onAccepted?.();
    cancelReaderFocus();
    if(keyboardTrigger&&(uiPageId==="02"||uiPageId==="23")) {
      const listener=new AbortController();
      const cancel=()=>{listener.abort();if(pendingReaderFocus.current===request)pendingReaderFocus.current=undefined;};
      const request:ReaderFocusRequest={documentId:id,cancel,claim:()=>{
        const active=document.activeElement;
        // The shell may have focused its own page heading before the document
        // finished loading. A newer physical gesture still cancels this request.
        const autoHeading=active?.matches('.aaos-page-title')&&
          active===findPageFocusHeading(document.querySelector(".app-shell .fusion-desk main"),"03");
        const accepted=pendingReaderFocus.current===request&&window.location.hash==="#page=03"&&
          (active===document.body||active===keyboardTrigger||!active?.isConnected||!!autoHeading);
        cancel(); return accepted;
      }};
      const withdraw=(event:Event)=>{if(event.isTrusted)cancel();};
      const options={capture:true,signal:listener.signal};
      window.addEventListener("keydown",withdraw,options);
      window.addEventListener("pointerdown",withdraw,options);
      window.addEventListener("blur",cancel,{signal:listener.signal});
      pendingReaderFocus.current=request; setReaderFocusRequest(request);
    }else setReaderFocusRequest(undefined);
    setDocumentOpenRequest({sequence:++documentOpenSerial.current,expected});
    setUiPageId("03");setOpenedDocumentId(id);
    const hash = "#page=03";
    window.history.replaceState(null,"",`${window.location.pathname}${window.location.search}${hash}`);
    navigationHash.current = hash;
  })===true,[guardTransition,enterSpace,uiPageId,cancelReaderFocus]);
  const openReviewItem = useCallback((itemKey: string, practicePage?: "11" | "12", resume?: LearningDraft) => {
    if (!itemKey || restoringRef.current || recoveryBarrier.current || composing.current) return;
    if (practicePage) {
      // The list and the exercise share the selected item. Change it only
      // when the normal navigation and draft guards accept the request.
      const sameDraft = uiPageId==="06" && activeSpace==="learning" && !selectedCapabilityId &&
        practicePage==="11" && resume?.item_key===itemKey &&
        isSavedPracticeReturn(working.session.getSnapshot(),resume,draftOwners.current,practiceDraftOwners.current);
      requestPage(practicePage, false, () => setInitialLearningItemKey(itemKey), undefined, sameDraft);
      return;
    }
    // A selection in this review pane only echoes the loaded item to its owner.
    // Other entry points still use normal navigation, including the draft guard.
    if (uiPageId === "06" && activeSpace === "learning" && !selectedCapabilityId) {
      setInitialLearningItemKey(itemKey);
      return;
    }
    requestPage("06",false,()=>setInitialLearningItemKey(itemKey));
  }, [requestPage, uiPageId, activeSpace, selectedCapabilityId, working.session]);
  const openCapability = useCallback((id: string,taskId?:string) => {
    if(restoringRef.current || recoveryBarrier.current || composing.current)return false;
    const entry = EFFECTIVE_NAVIGATION_ENTRIES.find((item) => item.entry_id === id && item.capability);
    if (!entry?.capability || (taskId&&!resolveCapabilityTask(id,taskId))) return false;
    return guardTransition(()=>{
      requestDockNavigation();
      setNavigationOpen(false);
      setUiPageId("18");
      setActiveSpace("settings");
      if(learningFocus){setLearningFocus(false);window.dispatchEvent(new CustomEvent("archeaxis-learning-focus",{detail:false}));}
      setSelectedCapabilityId(id);
      setPageRequest(last=>({id:"18",sequence:(last?.sequence??0)+1,taskId}));
      setInspectionTarget(null);
      setObjectTrail([]);
      setSectionNotice(null);
      const nextHash = capabilityDetailHash(id,taskId);
      if (window.location.hash !== nextHash) window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${nextHash}`);
      navigationHash.current = nextHash;
    })===true;
  }, [learningFocus,guardTransition,requestDockNavigation]);

  useEffect(() => {
    const onHashChange = () => {
      if(window.location.hash===navigationHash.current)return;
      if(restoringRef.current || recoveryBarrier.current || composing.current){window.history.replaceState(null,"",`${window.location.pathname}${window.location.search}${navigationHash.current}`);return;}
      const target = resolveNavigationHash(window.location.hash);
      if (!target) {
        setSectionNotice(window.location.hash ? unresolvedLink : null);
        return;
      }
      const retainedAiJourney = uiPageId !== undefined && ["13", "14", "22"].includes(uiPageId) &&
        target.pageId !== undefined && ["13", "14", "22"].includes(target.pageId) &&
        activeSpace === "ai-assets" && target.spaceId === "ai-assets" && !selectedCapabilityId && !target.capabilityId;
      const destination=window.location.hash;
      const replace=(hash:string)=>window.history.replaceState(null,"",window.location.pathname+window.location.search+hash);
      const accepted=guardTransition(()=>{
        if (window.location.hash!==destination) replace(destination);
        if(target.spaceId!=="learning"&&learningFocus){setLearningFocus(false);window.dispatchEvent(new CustomEvent("archeaxis-learning-focus",{detail:false}));}
        navigationHash.current = window.location.hash;
        requestDockNavigation();
        setRailKeyboardPage(null);
        setPageRequest(last=>last?.practice ? undefined : last);
        if(target.pageId==="17") setPageRequest(last=>({id:"17",sequence:(last?.sequence??0)+1,taskId:target.taskId}));
        if(target.capabilityId) setPageRequest(last=>({id:"18",sequence:(last?.sequence??0)+1,taskId:target.taskId}));
        if(target.pageId==="19") setSettingsEntry(target.view==="models"?{section:"models"}:undefined);
        if(target.pageId==="22"&&uiPageId!=="22")setReceiptReturnPage(uiPageId==="14"?"14":"13");
        if(target.pageId==="16"){
          setPageRequest(last=>({id:"16",sequence:(last?.sequence??0)+1}));
          setSectionNavigation(last=>({spaceId:"exchange",section:"",sequence:last.sequence+1}));
        }
        setUiPageId(target.capabilityId ? "18" : target.pageId ?? pageForSpace(target.spaceId).id);
        setActiveSpace(target.spaceId);
        setSelectedCapabilityId(target.capabilityId);
        setInspectionTarget(null);
        setObjectTrail([]);
        setSectionNotice(null);
      }, !retainedAiJourney);
      if(accepted!==true)replace(navigationHash.current);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [learningFocus, uiPageId, activeSpace, selectedCapabilityId,guardTransition,requestDockNavigation]);

  const inspect = useCallback((target: InspectionTarget, options?: { reveal?: boolean }) => {
    if(restoringRef.current||recoveryBarrier.current)return;
    setInspectionTarget(target);
    // Synchronising the current object never takes the reading area; an explicit
    // inspection reveals the auxiliary window at any size, and an open one keeps updating.
    if (options?.reveal === false) return;
    rememberInspectorOrigin();
    pinnedOutlet.dismiss(false);
    setCompanionOpen(false);
    setInspectorOpen(true);
  }, [pinnedOutlet.dismiss,rememberInspectorOrigin]);

  const surface = canonicalSurface(activeSpace, desktop);
  const sections = spaceSectionsFor(activeSpace, surface).filter(section=>
    // In the actual settings/catalog pages, a family detail is chosen from P17;
    // don't offer an empty duplicate object entry from the legacy navigation.
    !(activeSpace==="settings"&&(uiPageId==="19"||uiPageId==="17")&&section.id==="details"));
  const activeSection = sectionNavigation.spaceId === activeSpace
    ? sectionNavigation.section
    : sections.find((section) => section.state === "ready")?.id;

  const focusRegion = useCallback((region: string) => {
    if (focusSpaceSection(region)) { setSectionNotice(null); return; }
    // A tab-mounted region only exists after the surface re-renders, so retry once
    // before telling the user the group has nothing open.
    globalThis.setTimeout(() => {
      if (!focusSpaceSection(region)) setSectionNotice("这个分组当前没有可打开的区域；请先在当前视图选择具体对象。");
    }, 0);
  }, []);

  const activateSection = useCallback((section: SpaceSectionDef) => {
    if(restoringRef.current||recoveryBarrier.current)return;
    if (section.state !== "ready") return;
    if(section.route){
      if(section.route.settingsSection)requestSettingsSection(section.route.settingsSection);
      else requestPage(section.route.pageId);
      return;
    }
    if(activeSpace==="library"){
      const selectGroup=()=>{
        if(section.id==="versions"||section.id==="documents"||section.id==="sources"||(section.id==="anchors"&&uiPageId==="02"))
          objectFocus.current=section.id;
        setSectionNotice(null);
        setSectionNavigation(previous=>({spaceId:"library",section:section.id,sequence:previous.sequence+1}));
      };
      if(section.id==="documents"||section.id==="sources"||(section.id==="anchors"&&uiPageId==="02")){
        // Keep the list filters and the same dirty-work guard as normal page visits.
        if(uiPageId==="02"){setRailKeyboardPage(null);selectGroup();}
        else requestPage("02",false,selectGroup);
        return;
      }
      if(section.id==="versions"){
        if(uiPageId!=="20")requestPage("20",false,selectGroup);
        else selectGroup();
        return;
      }
      if(section.id==="anchors"){
        selectGroup();
        const target=uiPageId==="03" ? focusSpaceSection("anchors") : null;
        if(target instanceof HTMLDetailsElement)target.open=true;
        if(target)return;
        const tools=uiPageId==="03" ? focusSpaceSection("anchor-tools") : null;
        if(tools instanceof HTMLButtonElement){
          if(tools.getAttribute("aria-expanded")!=="true")tools.click();
          requestAnimationFrame(()=>{
            if(tools.isConnected && tools.closest('[data-sideglass-active-view="true"]') && tools.getAttribute("aria-expanded")==="true")focusSpaceSection("anchors");
          });
        } else setSectionNotice("请先打开实际来源原件或已核对原件版本的关联文档，再查看来源锚点。");
        return;
      }
    }
    if(uiPageId==="16"&&activeSpace==="exchange"&&(section.id==="sources"||section.id==="export")){
      // This is the existing retained Exchange tab switch, not a cross-page
      // transition or a global DOM focus guess.
      guardTransition(()=>{
        setSectionNotice(null);
        setSectionNavigation(previous=>({spaceId:"exchange",section:section.id,sequence:previous.sequence+1}));
      },false);
      return;
    }
    if (section.goto) {
      const target = section.goto;
      if(target.space==="intake" || target.space==="exchange") {
        requestPage("16");
        return;
      }
      guardTransition(()=>{
        enterSpace(target.space);
        setSectionNavigation((previous) => ({ spaceId: target.space, section: target.section, sequence: previous.sequence + 1 }));
        const region = spaceSectionsFor(target.space, canonicalSurface(target.space, desktop))
          .find((item) => item.id === target.section)?.region;
        if (region) focusRegion(region);
      });
      return;
    }
    setSectionNavigation((previous) => ({ spaceId: activeSpace, section: section.id, sequence: previous.sequence + 1 }));
    if (section.region) focusRegion(section.region);
  }, [activeSpace, uiPageId, desktop, focusRegion, enterSpace, guardTransition,requestPage,requestSettingsSection]);

  const toggleInspector = useCallback(() => {
    if (restoringRef.current || recoveryBarrier.current) return;
    if (referenceVisible) closeReference();
    else {
      const writing=document.activeElement?.closest('textarea,input,select,[contenteditable=true]');
      focusNextAuxiliary.current = Boolean(document.activeElement?.closest(".fusion-companion") || (researchReference&&!writing));
      rememberInspectorOrigin();
      if (researchReference) openResearchPreview();
      else {
        setCompanionOpen(false);
        setInspectorOpen(true);
      }
    }
  }, [referenceVisible, researchReference, closeReference, openResearchPreview,rememberInspectorOrigin]);
  // A shortcut invoked from an editor leaves the caret in place. A research
  // preview may also be open on the topic list, without an editor portal.
  useEffect(()=>{
    if(!showResearchPreview||!referenceVisible||pinnedReference)return;
    const escape=(event:KeyboardEvent)=>{
      if(event.key!=="Escape"||event.defaultPrevented||event.repeat||event.isComposing||event.keyCode===229||workspaceDialogOpen())return;
      if(event.target instanceof Element&&event.target.closest(
        '.fusion-reference,[role=menu],[role=listbox],[role=combobox],[data-radix-popper-content-wrapper],details.orbit-utilities[open]'))return;
      event.preventDefault();
      closeReference();
    };
    window.addEventListener("keydown",escape);
    return ()=>window.removeEventListener("keydown",escape);
  },[showResearchPreview,referenceVisible,pinnedReference,closeReference]);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || restoringRef.current || recoveryBarrier.current || commandPaletteOpen || event.repeat || event.isComposing || event.keyCode === 229 || event.getModifierState("AltGraph")) return;
      if (event.ctrlKey && event.altKey && !event.metaKey && !event.shiftKey && event.key.toLowerCase() === "i") {
        event.preventDefault();
        if (!workspaceDialogOpen()) toggleInspector();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [commandPaletteOpen, toggleInspector]);

  const beginOperation = useCallback(() => {
    recoveryBarrier.current = workspaceMounted.current;
    liveness.current.generation += 1;
    if (liveness.current.timeout !== null) {
      globalThis.clearTimeout(liveness.current.timeout);
      liveness.current.timeout = null;
    }
    operation.current.epoch += 1;
    setVerificationPending(true);
    return operation.current.epoch;
  }, []);

  const isCurrent = useCallback((epoch: number) => (
    operation.current.mounted && operation.current.epoch === epoch
  ), []);

  const finishOperation = useCallback((epoch: number) => {
    if (isCurrent(epoch)) setVerificationPending(false);
  }, [isCurrent]);

  const verifyReadyStatus = useCallback(async (status: RecoveryStatusDto, epoch: number) => {
    if (!isCurrent(epoch)) return false;
    setRecoveryStatus(status);
    setDesktopReady(false);
    if (!isRecoveryReady(status)) {
      return false;
    }
    try {
      if (desktop) await verifyCanonicalCore();
      else await getStatus();
      if (!isCurrent(epoch)) return false;
      setDesktopReady(true);
      return true;
    } catch (error) {
      if (!isCurrent(epoch)) return false;
      setDesktopReady(false);
      const message = runtimeProjectionMessage(error);
      setRecoveryStatus(failedRecoveryStatus(message, status));
      try {
        const freshStatus = await getRecoveryStatus();
        if (!isCurrent(epoch)) return false;
        setRecoveryStatus(failedRecoveryStatus(message, freshStatus));
      } catch {
        if (!isCurrent(epoch)) return false;
        setRecoveryStatus(failedRecoveryStatus(message, status));
      }
      return false;
    }
  }, [desktop, isCurrent]);

  useEffect(() => {
    if (!desktop) return;
    const epoch = beginOperation();
    void (async () => {
      try {
        let status = await getRecoveryStatus();
        const bootDeadline = Date.now() + RECOVERY_BOOT_TIMEOUT_MS;
        if (!isCurrent(epoch)) return;
        while (status.state === "booting") {
          if (Date.now() >= bootDeadline) {
            setDesktopReady(false);
            setRecoveryStatus({
              ...status,
              state: "failed",
              backend_available: false,
              message: "本地核心启动超时；可查看安全诊断或重试。",
            });
            return;
          }
          setRecoveryStatus(status);
          setDesktopReady(false);
          const remaining = bootDeadline - Date.now();
          await new Promise((resolve) => globalThis.setTimeout(
            resolve,
            Math.min(RECOVERY_BOOT_POLL_MS, remaining),
          ));
          if (!isCurrent(epoch)) return;
          status = await getRecoveryStatus();
          if (!isCurrent(epoch)) return;
        }
        await verifyReadyStatus(status, epoch);
      } catch {
        if (isCurrent(epoch)) {
          setDesktopReady(false);
          setRecoveryStatus(failedRecoveryStatus("桌面恢复状态不可用。"));
        }
      } finally {
        finishOperation(epoch);
      }
    })();
  }, [beginOperation, desktop, finishOperation, isCurrent, verifyReadyStatus]);

  useEffect(() => {
    if (!desktop || !desktopReady || verificationPending || workspaceRestoring) return;

    const generation = ++liveness.current.generation;
    const epoch = operation.current.epoch;
    const loopIsCurrent = () => (
      operation.current.mounted
      && operation.current.epoch === epoch
      && liveness.current.generation === generation
    );
    const claimRecovery = (fallback: RecoveryStatusDto, pending: boolean) => {
      if (!loopIsCurrent()) return null;
      recoveryBarrier.current = workspaceMounted.current;
      const recoveryEpoch = ++operation.current.epoch;
      const recoveryGeneration = ++liveness.current.generation;
      if (liveness.current.timeout !== null) {
        globalThis.clearTimeout(liveness.current.timeout);
        liveness.current.timeout = null;
      }
      setDesktopReady(false);
      setNavigationOpen(false);
      setVerificationPending(pending);
      setRecoveryStatus(fallback);
      return { epoch: recoveryEpoch, generation: recoveryGeneration };
    };
    const recoveryIsCurrent = (claim: { epoch: number; generation: number }) => (
      operation.current.mounted
      && operation.current.epoch === claim.epoch
      && liveness.current.generation === claim.generation
    );
    const schedule = () => {
      if (!loopIsCurrent()) return;
      liveness.current.timeout = globalThis.setTimeout(() => {
        liveness.current.timeout = null;
        void check();
      }, DESKTOP_LIVENESS_INTERVAL_MS);
    };
    const recoverHandshakeFailure = async (status: RecoveryStatusDto, error: unknown) => {
      const claim = claimRecovery(
        failedRecoveryStatus(runtimeProjectionMessage(error), status),
        true,
      );
      if (!claim) return;
      try {
        const freshStatus = await getRecoveryStatus();
        if (!recoveryIsCurrent(claim)) return;
        setRecoveryStatus(failedRecoveryStatus(runtimeProjectionMessage(error), freshStatus));
      } catch {
        if (!recoveryIsCurrent(claim)) return;
      } finally {
        if (recoveryIsCurrent(claim)) setVerificationPending(false);
      }
    };
    const check = async () => {
      let status: RecoveryStatusDto;
      try {
        status = await getRecoveryStatus();
      } catch {
        if (!loopIsCurrent()) return;
        claimRecovery(failedRecoveryStatus("桌面恢复状态不可用。"), false);
        return;
      }
      if (!loopIsCurrent()) return;
      if (!isRecoveryReady(status)) {
        claimRecovery(status, false);
        return;
      }
      try {
        await verifyCanonicalCore();
      } catch (error) {
        if (!loopIsCurrent()) return;
        await recoverHandshakeFailure(status, error);
        return;
      }
      if (!loopIsCurrent()) return;
      schedule();
    };

    // The native snapshot arrives without enumerating backups. Show the
    // interruption first, then populate backup choices for this recovery epoch.
    void (async () => {
      try {
        const status = await waitForCoreExit();
        if (!loopIsCurrent() || isRecoveryReady(status)) return;
        const claim = claimRecovery(status, false);
        if (!claim) return;
        const detail = await getRecoveryStatus();
        if (recoveryIsCurrent(claim)) setRecoveryStatus(detail);
      } catch {
        // Older hosts and unavailable wait handles retain the authenticated timer.
      }
    })();
    schedule();
    return () => {
      if (liveness.current.timeout !== null) {
        globalThis.clearTimeout(liveness.current.timeout);
        liveness.current.timeout = null;
      }
      if (liveness.current.generation === generation) {
        liveness.current.generation += 1;
      }
    };
  }, [desktop, desktopReady, verificationPending, workspaceRestoring]);

  const runRetry = useCallback(async (epoch: number) => {
    let retryFailed = false;
    try {
      await retryDesktopBackend();
    } catch {
      retryFailed = true;
    }
    if (!isCurrent(epoch)) return false;
    resetRuntimeClient();
    const status = await getRecoveryStatus();
    if (!isCurrent(epoch)) return false;
    const ready = await verifyReadyStatus(status, epoch);
    return !retryFailed && ready;
  }, [isCurrent, verifyReadyStatus]);

  const retry = useCallback(async () => {
    const epoch = beginOperation();
    setDesktopReady(false);
    try {
      const ready = await runRetry(epoch);
      if (isCurrent(epoch) && !ready) throw new Error("本地核心重试未完成");
    } finally {
      finishOperation(epoch);
    }
  }, [beginOperation, finishOperation, isCurrent, runRetry]);

  const enterSafeMode = useCallback(async () => {
    const epoch = beginOperation();
    setDesktopReady(false);
    try {
      const status = await enterRecoverySafeMode();
      if (!isCurrent(epoch)) return;
      setRecoveryStatus(status);
    } finally {
      finishOperation(epoch);
    }
  }, [beginOperation, finishOperation, isCurrent]);

  const reloadCurrentCore = useCallback(async () => {
    const epoch = beginOperation();
    setDesktopReady(false);
    try {
      const status = await enterRecoverySafeMode();
      if (!isCurrent(epoch)) return;
      setRecoveryStatus(status);
      resetRuntimeClient();
      const ready = await runRetry(epoch);
      if (isCurrent(epoch) && !ready) throw new Error("当前核心重新加载未完成");
    } finally {
      finishOperation(epoch);
    }
  }, [beginOperation, finishOperation, isCurrent, runRetry]);

  const restoreBackup = useCallback(async (
    name: string,
    onReceipt: () => void,
  ): Promise<"refreshed" | "refresh-unavailable" | "not-started-status-refreshed" | "failed-status-refreshed" | "failed-status-unavailable"> => {
    if (draftDirty.current) throw new Error("草稿尚未保存，请先保存或保留文字后恢复备份。");
    const epoch = beginOperation();
    setDesktopReady(false);
    try {
      try {
        await restoreRecoveryBackup(name);
      } catch (error) {
        // A refusal can precede shutdown, while another failure can follow
        // it. Read the host observation, but do not automatically reopen the
        // workspace or turn a ready report into a verified handshake.
        if (!isCurrent(epoch)) return "failed-status-unavailable";
        try {
          const status = await getRecoveryStatus();
          if (!isCurrent(epoch)) return "failed-status-unavailable";
          setRecoveryStatus(status);
          // Tauri rejects the command with this exact primitive only when the
          // host refused before shutdown or staging. Similar text and Error
          // objects are not evidence that a restore did not run.
          return error === "CORE_UNAVAILABLE" ? "not-started-status-refreshed" : "failed-status-refreshed";
        } catch {
          if (isCurrent(epoch)) {
            setRecoveryStatus(failedRecoveryStatus("备份恢复未完成；本地核心状态无法确认。", recoveryStatus ?? undefined));
          }
          return "failed-status-unavailable";
        }
      }
      if (!isCurrent(epoch)) return "refresh-unavailable";
      onReceipt();
      try {
        const status = await getRecoveryStatus();
        if (!isCurrent(epoch)) return "refresh-unavailable";
        await verifyReadyStatus(status, epoch);
        if (!isCurrent(epoch)) return "refresh-unavailable";
        return "refreshed";
      } catch {
        if (!isCurrent(epoch)) return "refresh-unavailable";
        setRecoveryStatus(failedRecoveryStatus("备份已恢复，但本地核心状态无法确认。", recoveryStatus ?? undefined));
        return "refresh-unavailable";
      }
    } finally {
      finishOperation(epoch);
    }
  }, [beginOperation, finishOperation, isCurrent, recoveryStatus, verifyReadyStatus]);

  const readingSession=useCoreReadingPlace()?.session;
  const readingWorkspace=working.server?.workspace_id, readingEpoch=working.server?.restore_epoch;
  const readingAllowed=desktop&&desktopReady&&!verificationPending&&!workspaceRestoring&&!recoveryOverWorkspace&&!working.server?.recovery_requires_confirmation;
  useLayoutEffect(()=>{
    readingSession?.setScope(readingAllowed&&readingWorkspace&&readingEpoch?{workspace_id:readingWorkspace,restore_epoch:readingEpoch}:null);
  },[readingSession,readingAllowed,readingWorkspace,readingEpoch]);
  useEffect(()=>{
    if(!desktop||!desktopReady||verificationPending||workspaceRestoring)return;
    let alive=true;
    setWorkingEntered(false);
    void working.session.load().then(read=>{
      if(!alive||read.recovery_requires_confirmation)return;
      const snapshot=working.session.getSnapshot();
      if(snapshot.status==="blocked")return;
      if(hydratedSession.current!==working.session) {
        hydratedSession.current=working.session;
        requestDockNavigation();
        // A valid deep link wins over an idle scene only.
        // Recovery and pending work always retain their original destination.
        const target=resolveNavigationHash(navigationHash.current);
        const hasOwner=snapshot.state.page_id!==null || Boolean(target?.view);
        const requested=target && (!hasOwner || (!draftDirty.current && !read.pending_document_id && !hasProtectedWork(snapshot.state)));
        if (target && !requested) {
          setPageRequest(undefined);
          setSettingsEntry(undefined);
          const restored = "#page=" + (snapshot.state.page_id ?? "01");
          window.history.replaceState(null, "", window.location.pathname + window.location.search + restored);
          navigationHash.current = restored;
        }
        const page=findUiPage((requested ? target.capabilityId ? "18" : target.pageId : snapshot.state.page_id)??"01");
        if(page){setUiPageId(page.id);setActiveSpace(page.space);setSelectedCapabilityId(requested ? target.capabilityId : null);}
        setOpenedDocumentId(snapshot.state.active_document??undefined);
      }
      setWorkingEntered(true);
    }).catch(()=>{});
    return()=>{alive=false;};
  },[desktop,desktopReady,verificationPending,workspaceRestoring,working.session]);
  useEffect(()=>{
    if(!desktop)return;
    // Scene CAS status also includes page/opened-object bookkeeping. Only actual
    // content drafts or a frozen create request own the content navigation guard.
    const dirty=hasProtectedWork(working.state);
    if(dirty)draftOwners.current.add("core-working-state");else draftOwners.current.delete("core-working-state");
    draftDirty.current=draftOwners.current.size>0;setUnsavedDrafts(draftDirty.current);
  },[desktop,working.state,working.status,workspaceEpoch]);
  useEffect(()=>{
    if(!desktop||!workingEntered||adoptingWorkingScene.current||working.status==="blocked"||working.status==="recovery")return;
    if(!inGuidePractice && working.state.page_id!==(uiPageId??null))working.session.rememberScene(uiPageId??null);
  },[desktop,workingEntered,uiPageId,working.session,working.state.page_id,working.status,inGuidePractice]);
  useEffect(()=>{
    if(!desktop||working.status!=="unsaved"||workspaceRestoring)return;
    const timer=window.setTimeout(()=>{void working.session.flush().catch(()=>{});},250);
    return()=>window.clearTimeout(timer);
  },[desktop,working.state,working.status,workspaceRestoring,working.session]);
  function adoptWorkingRecovery() {
    const view=working.session.getSnapshot();
    if(view.status!=="ready")return;
    requestDockNavigation();setSelectedCapabilityId(null);
    const page=findUiPage(view.state.page_id??"");
    if(page){setUiPageId(page.id);setActiveSpace(page.space);const hash=`#page=${encodeURIComponent(page.id)}`;window.history.replaceState(null,"",`${window.location.pathname}${window.location.search}${hash}`);navigationHash.current=hash;}
    setOpenedDocumentId(view.state.active_document??undefined);
    hydratedSession.current=working.session;setWorkingEntered(true);
  }
  async function rereadWorkingState() {
    const resolvingRecovery = Boolean(working.session.getSnapshot().server?.recovery_requires_confirmation);
    if (resolvingRecovery) adoptingWorkingScene.current=true;
    try {
      const read=await working.session.load();
      if (resolvingRecovery) {
        if (!read.recovery_requires_confirmation) adoptWorkingRecovery();
        return;
      }
      const view=working.session.getSnapshot();
      if(!read.recovery_requires_confirmation&&view.status!=="blocked") {
        if(hydratedSession.current!==working.session){requestDockNavigation();setSelectedCapabilityId(null);const page=findUiPage(view.state.page_id??"");if(page){setUiPageId(page.id);setActiveSpace(page.space);}setOpenedDocumentId(view.state.active_document??undefined);hydratedSession.current=working.session;}
        setWorkingEntered(true);
      }
    }catch{/* Session retains the exact local draft and displays the refusal. */}
    finally{if (resolvingRecovery) adoptingWorkingScene.current=false;}
  }
  async function decideWorkingRecovery(action:"preserve"|"discard") {
    // 恢复回执发布到采纳页面之间，禁止旧页面把恢复场景写回覆盖。
    adoptingWorkingScene.current=true;
    try {
      await working.session.recover(action);
      adoptWorkingRecovery();
    }catch{/* Explicit choice may still be refused; no candidate replaces local input. */}
    finally{adoptingWorkingScene.current=false;}
  }
  // Page-only autosaves must not insert a banner between pointer movement and
  // click. Keep real draft saves, recovery actions and errors visible.
  const recovery = working.server?.recovery_candidates;
  const recovering = working.server?.recovery_requires_confirmation;
  const promptDraft = recovery?.openmaic_prompt_draft;
  const promptUnavailable = working.server?.openmaic_prompt_unavailable;
  const workingNoticeVisible = Boolean(
    (unsavedDrafts && !(working.status === "ready" && working.state.pending_openmaic))
    || working.error || recovering || working.status === "blocked"
    || (working.status === "saving" && working.state.pending_openmaic));
  const sceneOnly = recovery && !working.error && !unsavedDrafts && !working.server?.pending_document_id
    && !recovery.pending_openmaic && !recovery.pending_original && !promptDraft && !promptUnavailable
    && [recovery.drafts, recovery.learning_drafts, recovery.teaching_drafts, recovery.pending_jobs,
        recovery.pending_machine, recovery.pending_reviews].every(group => !Object.keys(group ?? {}).length);
  const recoveryPage = findUiPage(recovery?.page_id ?? "")?.label;
  const mustKeep = Boolean(recovery?.pending_openmaic || Object.keys(recovery?.pending_machine ?? {}).length
    || Object.keys(recovery?.pending_reviews ?? {}).length
    || Object.values(recovery?.teaching_drafts ?? {}).some(draft => draft.pending_record || draft.preparation_attempt));
  const hasPreview = Boolean(promptDraft) || (recovery && [recovery.drafts, recovery.learning_drafts, recovery.teaching_drafts]
    .some(group => Object.keys(group ?? {}).length > 0));
  const workingStateText=recovering?sceneOnly?`要恢复上次的浏览位置吗？${recoveryPage ? "上次打开了「" + recoveryPage + "」。" : ""}已保存的资料和作答不受影响。`:recoverySummary(recovery):working.error?userErrorMessage(working.error):working.status==="ready"?"还有未提交的内容或待确认的操作。":working.status==="saving"?"正在保存工作草稿…":working.status==="loading"?"正在读取草稿…":"草稿尚未保存，请保留当前页面。";
  const forceWorkingDetails=Boolean(desktop&&workingNoticeVisible&&!workspaceRestoring&&!recoveryOverWorkspace&&(recovering||!contentEntered));
  useEffect(()=>{if(!workingNoticeVisible)setWorkingDetailsOpen(false);},[workingNoticeVisible]);
  const workingNotice=desktop&&workingNoticeVisible?<section aria-label="工作草稿详情" data-working-state={working.status} role={working.error?"alert":"status"}>
    {recovering ? <p>{sceneOnly
      ? `要恢复上次的浏览位置吗？${recoveryPage ? "上次打开了「" + recoveryPage + "」。" : ""}已保存的资料和作答不受影响。`
      : recoverySummary(recovery)}</p>
      : !working.error && <p>{working.status==="ready" ? "还有未提交的内容或待确认的操作。"
        : working.status==="saving" ? "正在保存工作草稿…" : working.status==="loading" ? "正在读取草稿…" : "草稿尚未保存，请保留当前页面。"}</p>}
    {working.error?<><p>{userErrorMessage(working.error)}</p><RawReceiptButton label="工作草稿保存错误" payload={{status:working.status,error:working.error}} category="runtime"/></>:null}
    {["blocked","loading","unsaved"].includes(working.status)?<><button onClick={()=>void rereadWorkingState()}>核对工作状态</button><button disabled={working.status!=="unsaved"} onClick={()=>void working.session.flush().catch(()=>{})}>重试保存工作草稿</button></>:null}
    {working.server?.recovery_requires_confirmation?<>{!sceneOnly && <>
      {promptUnavailable && <p>课件提示词暂不可读，原记录会保留。</p>}
      {hasPreview && <details><summary>预览待恢复草稿</summary><div className="working-recovery-preview" role="region" aria-label="待恢复草稿预览" tabIndex={0}>
        {Object.entries(working.server.recovery_candidates?.drafts??{}).map(([key,draft],index)=><DocumentSnapshot key={key} value={draft.editor_json as JSONContent} label={`文档草稿 ${index+1}`} showRaw={false}/>)}
        {Object.entries(working.server.recovery_candidates?.learning_drafts??{}).map(([key,draft],index)=><p key={key}>学习草稿 {index+1}：{draft.answer||"尚未填写回答"}</p>)}
        {Object.entries(working.server.recovery_candidates?.teaching_drafts??{}).map(([key,draft],index)=><p key={key}>教学草稿 {index+1}：{draft.form.content||"尚未填写正文"}</p>)}
        {promptDraft && <>
          <p>{promptDraft.mode === "lesson" ? "课程大纲" : "互动大纲"} · {promptDraft.material ? '资料 v' + promptDraft.material.version : '未选资料'}</p>
          <p>提示词原文</p><p>{promptDraft.original || "未填写"}</p>
          {promptDraft.candidate !== null && <><p>候选</p><p>{promptDraft.candidate || "未填写"}</p></>}
        </>}
      </div></details>}</>}
      <button disabled={working.status==="blocked"} onClick={()=>void decideWorkingRecovery("preserve")}>保留恢复候选</button>
      <button disabled={mustKeep || working.status==="blocked"} onClick={()=>void decideWorkingRecovery("discard")}>丢弃恢复候选</button>
      {mustKeep && <p>有任务等待核对。请先保留，丢弃草稿不能取消任务。</p>}
    </>:null}
  </section>:null;

  const recoveryContent = !desktopReady && recoveryStatus ? (
      <>
      {nativeClosePending ? <p role="status">正在确认退出，页面编辑已暂停；取消退出后可继续。</p> : null}
      {nativeCloseError ? <p role="alert">{nativeCloseError}</p> : null}
      {restoreNotice ? <p role={restoreNotice.confirmed ? "status" : "alert"} className="workspace-restore-notice">{restoreNotice.message}</p> : null}
      <RecoveryShell
        status={recoveryStatus}
        hasUnsavedDrafts={unsavedDrafts}
        verificationPending={verificationPending}
        onEnterSafeMode={enterSafeMode}
        onRetry={retry}
        onRestoreBackup={restoreBackup}
        onReloadCurrentCore={reloadCurrentCore}
      />
      {!workspaceMounted.current ? <DiagnosticCenterTrigger /> : null}
      </>
    ) : null;
  const closeCompanionForNavigation = () => { companionOpener.current=null; setCompanionOpen(false); };
  const toggleCompanion = (opener?: HTMLElement) => {
    if (restoringRef.current || recoveryBarrier.current) return;
    if (companionOpen) {
      const prior = companionOpener.current;
      const visible = (element: HTMLElement | null) =>
        element?.isConnected && element.getClientRects().length > 0 && !element.closest("[inert]");
      const originMenu = prior?.closest<HTMLDetailsElement>("details.orbit-utilities");
      const menuSummary = originMenu?.querySelector<HTMLElement>(":scope > summary") ?? null;
      const primaryTrigger = document.querySelector<HTMLElement>(".tide-companion-trigger");
      // A closed disclosure can retain descendant layout rectangles but cannot focus them.
      const returnTarget = visible(prior) && (!originMenu || originMenu.open) ? prior :
        visible(menuSummary) ? menuSummary : primaryTrigger;
      returnTarget?.focus();
      companionOpener.current = null;
    } else {
      companionOpener.current = opener ?? null;
      closeReference();
      setInspectorOpen(false);
      if (researchReference) setResearchPreviewOpen(false);
      focusNextAuxiliary.current = true;
    }
    setCompanionOpen(!companionOpen);
  };
  // Radix restores focus on a deferred unmount callback. Immediately after
  // the settings portal closes, a real Escape can briefly target body rather
  // than the still-open companion. The regular panel handler remains primary.
  useEffect(() => {
    if (!companionVisible) return;
    const closeCompanionWhenFocusIsLost = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229
          || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
          || restoringRef.current || recoveryBarrier.current || commandPaletteOpen) return;
      const active = document.activeElement;
      if (active !== document.body && active !== document.documentElement) return;
      const panel = companionPanel.current;
      if (!panel?.isConnected || panel.hidden || panel.closest("[inert]") || workspaceDialogOpen()) return;
      // Never dismiss the companion underneath an open menu, Select or a
      // more-tools/status disclosure. They retain their own Escape behavior.
      const higherLayer = [...document.querySelectorAll<HTMLElement>(
        '[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper],details.orbit-utilities[open],details[data-workspace-status-center][open]'
      )].some(layer => !layer.closest('[hidden],[inert],[aria-hidden="true"]')
        && layer.getClientRects().length > 0 && getComputedStyle(layer).visibility !== "hidden");
      if (higherLayer) return;
      event.preventDefault();
      toggleCompanion();
    };
    window.addEventListener("keydown", closeCompanionWhenFocusIsLost);
    return () => window.removeEventListener("keydown", closeCompanionWhenFocusIsLost);
  }, [companionVisible, commandPaletteOpen, toggleCompanion]);

  if (recoveryContent && !workspaceMounted.current) return recoveryContent;

  const sharedToolInLibrary=!!scopedLibraryTool&&scopedLibraryTool.target===uiPageId;
  const currentSpaceLabel = uiEntryForPage(sharedToolInLibrary?"02":uiPageId ?? "")?.label ?? SPACES.find((space) => space.id === activeSpace)?.label ?? "";
  const firstReadyRegion = sections.find((section) => section.state === "ready" && section.region)?.region;
  const trailLevels: readonly ObjectTrailLevel[] = objectTrail.length === 0 ? [] : [
    { id: `space:${activeSpace}`, label: currentSpaceLabel, ...(firstReadyRegion ? { region: firstReadyRegion } : {}) },
    ...objectTrail,
  ];
  const viewTools = desktop && <div className="fusion-view-tools" ref={setDockToolsHost} />;
  const statusSummary=[workingNoticeVisible?recovering?"草稿恢复待确认":working.error?"工作草稿状态异常":unsavedDrafts?"有未提交内容":"工作草稿待核对":unsavedDrafts?"有待核对内容":"",layoutSummary?.text,nativeClosePending?"正在确认退出":nativeCloseError?"退出未确认":null,restoreNotice?restoreNotice.confirmed?"工作区恢复已确认":"工作区恢复待核对":null,!learningFocus&&activitySummary?.text].filter(Boolean).join("；");
  const workspaceStatus={summary:statusSummary,alert:Boolean(working.error||working.status==="blocked"||layoutSummary?.alert||nativeCloseError||(restoreNotice&&!restoreNotice.confirmed)||(!learningFocus&&activitySummary?.alert)),urgent:Boolean(forceWorkingDetails||layoutSummary?.urgent),autoOpen:Boolean(layoutSummary?.urgent&&!forceWorkingDetails),hasDraft:unsavedDrafts,content:<>
    {nativeClosePending?<p role="status">正在确认退出，页面编辑已暂停；取消退出后可继续。</p>:null}
    {nativeCloseError?<p role="alert">{nativeCloseError}</p>:null}
    {restoreNotice?<p role={restoreNotice.confirmed?"status":"alert"}>{restoreNotice.message} {restoreNotice.receipt!=null&&<RawReceiptButton label="恢复工作区结果" category="data" payload={restoreNotice.receipt}/>}</p>:null}
    {desktop&&workingNoticeVisible?<section aria-label="工作草稿状态"><p role={working.error?"alert":"status"}>{workingDetailsOpen||forceWorkingDetails?"工作草稿需要核对；请在工作草稿窗口处理。":workingStateText}</p><div className="workspace-status-actions"><AaosButton variant="secondary" onClick={event=>{workingDetailsOpener.current=event.currentTarget;setWorkingDetailsOpen(true);}}>查看工作草稿</AaosButton>{working.error&&<RawReceiptButton label="工作草稿保存错误" payload={{status:working.status,error:working.error}} category="runtime"/>}</div></section>:null}
    {layoutSummary?<p role={layoutSummary.alert?"alert":"status"}>{layoutSummary.text} · 打开“布局与面板”核对。</p>:null}
    {!learningFocus&&<div className="workspace-activity-host" ref={setActivityHost}/>}
  </>};
  function mast(settings?:React.ReactNode, navigation?:React.ReactNode) {
    return <>
        {!learningFocus && <button type="button" className="tide-companion-trigger" title="知知 · 伴学会话"
          aria-label={companionVisible ? "收起知知" : "打开知知"} aria-expanded={companionVisible}
          onClick={event => toggleCompanion(event.currentTarget)}>
          <span aria-hidden="true"><img src={qiPortrait} alt="" width={1254} height={1254}/></span>知知
        </button>}
      <StatusBar
        mastActions={<>{!learningFocus&&<button type="button" className="commercial-theme" aria-label={theme==="white"?"切换到暗黑主题":"切换到纯白主题"}
          onClick={()=>setTheme(theme==="white"?"black":"white")}>{theme==="white"?<Moon size={18}/>:<Sun size={18}/>}</button>}
          {fullscreenControl.supported&&<button type="button" className="commercial-theme" disabled={fullscreenControl.pending} aria-pressed={fullscreenControl.fullscreen}
            aria-label={fullscreenControl.fullscreen?"退出全屏":"进入全屏"} title={fullscreenControl.fullscreen?"退出全屏":"进入全屏"}
            onClick={()=>void fullscreenControl.toggle()}>{fullscreenControl.fullscreen?<Minimize size={18}/>:<Maximize size={18}/>}</button>}
          {settings}</>}
        auxiliaryActions={learningFocus ? viewTools : <>{navigation}{auxiliaryActions}{viewTools}</>}
        key={desktopReady ? "connected-tools" : "unavailable-tools"}
        activeSpace={activeSpace}
        workspaceStatus={workspaceStatus}
        commandPaletteOpen={commandPaletteOpen}
        backendState={!desktop
          ? "web"
          : verificationPending ? "checking" : desktopReady ? "available" : "unavailable"}
        externalDev={recoveryStatus?.external_dev === true}
        onPage={openPage} onNavigate={navigate}
        onOpenCapability={openCapability}
        selectedCapabilityId={selectedCapabilityId}
        onCommandPaletteOpenChange={setCommandPaletteOpen}
        onOpenObject={openSearchReference}
        inspectorOpen={referenceVisible}
        onToggleInspector={toggleInspector}
      />
    </>;
  }
  const shownPage = sharedToolInLibrary?"02":inClassroom && uiPageId==="03" ? "06" : uiPageId;
  // Desktop shell migration candidate: reuse the existing canonical route and guards.
  const sidebarLayout=!compactRail&&!learningFocus;
  const workspaceLocation=workspaceEntryLabel(shownPage) ?? findUiPage(uiPageId ?? "")?.label ?? currentSpaceLabel;
  const sidebarContext=<div className="fusion-sidebar-context">
    <button ref={sideglass.trigger} className="sideglass-dock-toggle" type="button" aria-label={sideglass.open?"收起左侧导航":"呼出左侧导航"} aria-expanded={sideglass.open} aria-controls={sideglass.controls||undefined} hidden={!sideglass.available||learningFocus||compactRail||!knowledgeRailCollapsed} onClick={sideglass.toggle}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.8"/><path d="M9 5v14M13 9l3 3-3 3"/></svg><span>当前工作区目录</span>
    </button>
    <div className="knowledge-current-directory" ref={setDirectoryOutlet} hidden={knowledgeRailCollapsed||!sideglass.available}/>
  </div>;
  const collapseControl=<button ref={railCollapseControl} type="button" className="knowledge-rail-collapse" aria-label={knowledgeRailCollapsed?"展开主侧栏":"折叠主侧栏"} aria-expanded={!knowledgeRailCollapsed} title={knowledgeRailCollapsed?"展开主侧栏":"折叠主侧栏"} onClick={()=>{railCollapseFocus.current=true;setKnowledgeRailCollapsed(value=>!value);}}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M9 6v12m6-9-3 3 3 3"/></svg></button>;
  const railGuide=<button type="button" className="knowledge-rail-help" data-fusion-help="" aria-label="使用引导 F1" aria-keyshortcuts="F1" title="使用引导 F1" onClick={()=>requestFirstUseGuide("context")}><AaosIcon name="Help" size={18}/><span>使用引导</span><kbd aria-hidden="true">F1</kbd></button>;
  const rail=<FusionWorkspaceRail vertical={sidebarLayout} collapsed={knowledgeRailCollapsed} contextSlot={sidebarContext} helpSlot={sidebarLayout?railGuide:undefined} utilitySlot={sidebarLayout?collapseControl:undefined} mast={sidebarLayout||compactRail?undefined:mast} pageId={shownPage} onPage={(page,keepFocus)=>{
    const accepted=openPage(page,keepFocus);
    if(compactRail&&!keepFocus){
      drawerSelected.current=accepted&&page!==uiPageId;
      setDrawerOpen(false);
    }
    return accepted;
  }} onNavigation={opener=>{
    // This disclosure gave way to a modal. Close it at the explicit action;
    // StatusBar intentionally keeps it during focus movement into dialogs.
    const origin=opener.closest<HTMLDetailsElement>("details.orbit-utilities");
    navigationOrigin.current={opener,disclosure:origin,wasOpen:Boolean(origin?.open)};
    navigationCancelled.current=false;
    if(origin)origin.open=false;
    setDrawerOpen(false);setNavigationOpen(true);
  }}/>;

  const auxiliaryActions = !learningFocus && <>
    <button type="button" className="fusion-companion-trigger" aria-label={companionVisible ? "收起伴学" : "打开伴学"} aria-expanded={companionVisible} title="伴学会话" onClick={event => toggleCompanion(event.currentTarget)}><AaosIcon name="HumanAi" size={17} />{companionVisible ? "收起伴学" : "打开伴学"}</button>
    <button type="button" onClick={()=>openPage("16")}><AaosIcon name="ImportDocument" size={17}/>导入</button>
    {!sidebarLayout&&<button type="button" data-fusion-help="" aria-label="使用引导" title="使用引导" onClick={()=>requestFirstUseGuide("context")}><AaosIcon name="Help" size={17}/>使用引导</button>}
  </>;
  return (
    <MotionConfig reducedMotion="user">
    <SidebarRailTransportContext.Provider value={sidebarLayout}>
    <StitchResearchOutlet.Provider value={researchReference ? { host: referenceOpen && referenceVisible && showResearchPreview ? researchMaterialsHost : null, onLocate: openResearchPreview, onPreview: openResearchPreview, onDismiss: closeReference } : null}>
    <div className="app-shell fusion-workspace" data-retained-workspace data-fusion-workspace="true" data-sideglass-authority="owner" data-knowledge-sidebar={sidebarLayout?"true":undefined} data-knowledge-rail-collapsed={sidebarLayout&&knowledgeRailCollapsed?"true":undefined} data-cabin-page={uiPageId ?? ""} aria-hidden={recoveryOverWorkspace || undefined}
      ref={bindSideglass}>
      <OpticalWall/>
      {sidebarLayout&&<aside className="fusion-knowledge-sidebar" aria-label="主侧栏">
        <div className="knowledge-brand-row">
        <button type="button" className="fusion-brand" title="星环知识系统 · 返回工作台" aria-label="星环知识系统 · 返回工作台" onClick={()=>openPage("01")}>
          <picture className="fusion-brand-art">
            <img className="aaos-brand-mark" {...brandArtwork(knowledgeRailCollapsed)} alt="星环知识系统" />
          </picture>
        </button>

        </div>
        {rail}
      </aside>}
      <header className="fusion-header">
        {!sidebarLayout && <button ref={sideglass.trigger} className="sideglass-dock-toggle" type="button" aria-label={sideglass.open?"收起左侧导航":"呼出左侧导航"} aria-expanded={sideglass.open} aria-controls={sideglass.controls||undefined} hidden={!sideglass.available||learningFocus||compactRail} onClick={sideglass.toggle}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.8"/><path d="M9 5v14M13 9l3 3-3 3"/></svg>
        </button>}
        {compactRail&&!learningFocus&&<AaosDialog material="floating" brief title="工作区导航" description="选择工作区域" open={drawerOpen}
          onOpenChange={setDrawerOpen} contentClassName="commercial-drawer"
          onCloseAutoFocus={event=>{if(drawerSelected.current)event.preventDefault();drawerSelected.current=false;}}
          trigger={<button type="button" className="commercial-menu" ref={menuTrigger} aria-label="打开导航菜单" aria-expanded={drawerOpen}>☰</button>}>
          <button type="button" onClick={()=>setDrawerOpen(false)}>关闭导航抽屉</button>
          {rail}
        </AaosDialog>}
        {!sidebarLayout && <button type="button" className="fusion-brand" title="星环知识系统 · 返回工作台" aria-label="星环知识系统 · 返回工作台" onClick={()=>openPage("01")}>
          <picture className="fusion-brand-art">
            <img className="aaos-brand-mark" {...brandArtwork(false)} alt="星环知识系统" />
          </picture>
        </button>}
        <div className="fusion-location" aria-label="当前工作位置"><strong>{workspaceLocation}</strong></div>
        {mast()}
      </header>
      {workspaceRestoring ? <div role="status" className="workspace-restore-overlay">正在恢复工作区，请等待读取完成…</div> : null}

      {!learningFocus && <AaosDialog material="floating" brief title="产品导航" description="选择要打开的页面。" open={navigationOpen} onOpenChange={open=>{if(!open)navigationCancelled.current=true;setNavigationOpen(open);}} onCloseAutoFocus={event=>{
        const pending=pendingSection.current;pendingSection.current=null;
        const origin=navigationOrigin.current;navigationOrigin.current=null;
        const cancelled=navigationCancelled.current;navigationCancelled.current=false;
        event.preventDefault();
        if(pending){activateSection(pending);return;}
        if(cancelled&&origin?.opener.isConnected){
          // A cancelled modal returns to its actual disclosed control, not the summary.
          if(origin.disclosure?.isConnected&&origin.wasOpen)origin.disclosure.open=true;
          origin.opener.focus();
          if(document.activeElement===origin.opener)return;
        }
        (menuTrigger.current??document.querySelector<HTMLElement>('.orbit-utilities:not([open]) > summary, button[aria-label="全部页面，打开产品导航"]'))?.focus();
      }} contentClassName="ui-navigation-drawer"><button className="ui-navigation-close" onClick={()=>{navigationCancelled.current=true;setNavigationOpen(false);}}>关闭导航</button><NavTrail levels={trailLevels} onJump={region=>{
        const group=activeSpace==="library"?sections.find(row=>row.state==="ready" && row.region===region):undefined;
        if(group)pendingSection.current=group;
        setNavigationOpen(false);
        globalThis.setTimeout(()=>{
          if(!group){focusRegion(region);return;}
          if(pendingSection.current!==group)return;
          pendingSection.current=null;activateSection(group);
        },120);
      }} /><SpaceRail active={activeSpace} onNavigate={navigate} onOpenCapability={openCapability} activeCapabilityId={selectedCapabilityId} spaces={SPACES} pageId={uiPageId} onPage={openPage}/>
        <button type="button" onClick={()=>openPage("17")}>全部能力与规划</button>
        <details className="fusion-all-pages">
          <summary>所有页面</summary>
          <ul>{UI_PAGES.map(page => <li key={page.id}><button type="button" data-page-id={page.id}
            aria-current={page.id === uiPageId ? "page" : undefined} onClick={() => openPage(page.id)}>{page.label}</button></li>)}</ul>
        </details>
        {!selectedCapabilityId && ["02","03","16","17","19","20"].includes(uiPageId ?? "03") && <ContextNav active={activeSpace} onNavigate={navigate} sections={sections} activeSection={activeSection} onSection={section=>{if(restoringRef.current||section.state!=="ready")return;pendingSection.current=section;setNavigationOpen(false);globalThis.setTimeout(()=>{if(pendingSection.current!==section)return;pendingSection.current=null;activateSection(section);},120);}} />}</AaosDialog>}
      <div className="app-body" key={`workspace:${workspaceEpoch}`} aria-busy={workspaceRestoring}>
        <MaterialVisit><ClassroomLocation.Provider value={setInClassroom}><div ref={referenceWorkspace.bindDesk} className="fusion-desk" data-reference-layout={referenceVisible?referenceWorkspace.layout:undefined} data-side-by-side={referenceVisible&&referenceWorkspace.layout==="split"||undefined} data-research-workspace={researchReference || undefined} data-pinned-reference={Boolean(pinnedReference)||undefined}>
        <PersonalAssetVisit.Provider value={{visit:assetVisit,record:setAssetVisit}}>
        <WorkspaceLocation.Provider value={sidebarLayout ? workspaceLocation : undefined}>
        <main className="app-center" role="main" aria-label="当前空间内容">
          {sectionNotice ? <p className="nav-trail-notice" role="status">{sectionNotice}</p> : null}
          {fullscreenControl.notice && <p className="nav-trail-notice" role="alert">{fullscreenControl.notice} <button type="button" onClick={fullscreenControl.dismiss}>关闭全屏提示</button></p>}
          <div className="sr-only" data-current-page-id={uiPageId ?? ""}><h1>{findUiPage(uiPageId ?? "")?.label ?? currentSpaceLabel}</h1></div>
          {contentEntered?(desktop?<DockWorkspace shellRailCollapsed={sidebarLayout && knowledgeRailCollapsed} sharedLibraryTool={scopedLibraryTool} onOpenLibraryTool={openLibraryTool} onReturnLibraryTool={returnLibraryTool} onOpenExchangeSection={requestExchangeSection} onOpenQualification={requestQualification} onSettingsSection={requestSettingsSection} onInitialLayoutSettled={layoutSettled} toolsHost={dockToolsHost} onLayoutStatus={setLayoutSummary} activePanelId={activeDockPanelId} navigationRevision={dockNavigationRevision} onActivateView={activateDockView} onOpenInteractiveScene={openInteractiveScene} initialLearningItemKey={initialLearningItemKey} initialPracticePreparation={initialPracticePreparation} onOpenPracticePreparation={openPracticePreparation} requestedBatch={requestedBatch} onOpenFolderBatch={openFolderBatch} onReviewItem={openReviewItem} pageRequest={pageRequest} onOpenPage={requestPage} receiptReturnPage={receiptReturnPage} hasUnsavedDrafts={unsavedDrafts} settingsEntry={settingsEntry} uiPageId={uiPageId} keepRailFocus={uiPageId === railKeyboardPage} initialDocumentId={openedDocumentId} documentOpenRequest={uiPageId==="03"?documentOpenRequest:undefined} readerFocusRequest={uiPageId==="03"?readerFocusRequest:undefined} onOpenDocument={openDocument} spaceId={activeSpace} onInspect={inspect} onNavigate={navigate} onOpenCapability={openCapability} navigation={sectionNavigation} selectedCapabilityId={selectedCapabilityId} onTrail={setObjectTrail} onOpenPinnedReference={openPinnedReference}/>:<SpaceView sharedLibraryTool={scopedLibraryTool} onOpenLibraryTool={openLibraryTool} onReturnLibraryTool={returnLibraryTool} onOpenExchangeSection={requestExchangeSection} onOpenQualification={requestQualification} onSettingsSection={requestSettingsSection} onOpenInteractiveScene={openInteractiveScene} initialLearningItemKey={initialLearningItemKey} initialPracticePreparation={initialPracticePreparation} onOpenPracticePreparation={openPracticePreparation} requestedBatch={requestedBatch} onOpenFolderBatch={openFolderBatch} onReviewItem={openReviewItem} pageRequest={pageRequest} onOpenPage={requestPage} receiptReturnPage={receiptReturnPage} hasUnsavedDrafts={unsavedDrafts} settingsEntry={settingsEntry} uiPageId={uiPageId} keepRailFocus={uiPageId === railKeyboardPage} initialDocumentId={openedDocumentId} documentOpenRequest={uiPageId==="03"?documentOpenRequest:undefined} readerFocusRequest={uiPageId==="03"?readerFocusRequest:undefined} onOpenDocument={openDocument} spaceId={activeSpace} onInspect={inspect} onNavigate={navigate} onOpenCapability={openCapability} navigation={sectionNavigation} selectedCapabilityId={selectedCapabilityId} onTrail={setObjectTrail} onOpenPinnedReference={openPinnedReference} />):sceneOnly && working.server?.recovery_requires_confirmation ? null : <p role="status">尚未确认草稿状态；请先重新读取或选择恢复方式。</p>}
        </main>
        </WorkspaceLocation.Provider>
        </PersonalAssetVisit.Provider>
        {referenceVisible && <div className="fusion-reference" data-workspace-reference-layout={referenceWorkspace.layout} data-pinned-reference-host={pinnedReference?"true":undefined} data-reference-sequence={pinnedReference?.sequence}
          onKeyDown={event => { if (event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !(event.target instanceof Element && event.target.closest('[role="dialog"],[role="alertdialog"]'))) { event.preventDefault(); closeReference(); } }}>
          {pinnedReference && <PinnedReferencePanel key={pinnedReference.sequence} reference={pinnedReference.reference} expectedDocumentSha={pinnedReference.expectedDocumentSha} onClose={()=>pinnedOutlet.dismiss(true)} onOpenReference={reference=>pinnedOutlet.follow(pinnedReference.sequence,reference)}/>}
          {referenceOpen && showResearchPreview ? <section hidden={Boolean(pinnedReference)} aria-label="研究原件预览"><div className="fusion-panel-bar"><strong>资料对照</strong><button type="button" aria-label="关闭相关资料" onClick={closeReference}>收起 <span aria-hidden="true"><AaosIcon name="Next" size={14} /></span></button></div><div ref={setResearchMaterialsHost} /></section> : !pinnedReference && <Inspector onTasks={()=>requestPage("22",false,closeReference)} target={inspectionTarget} onClose={closeReference} />}
        </div>}
        {contentEntered && <aside className="fusion-reference fusion-companion sideglass-qi-window" data-glass-surface="floating" ref={companionPanel} tabIndex={-1} hidden={!companionVisible} aria-label="伴学会话"
          onKeyDown={event => { if (event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229 && !(event.target instanceof Element && event.target.closest('[role="dialog"],[role="alertdialog"]'))) { event.preventDefault(); toggleCompanion(); } }}>
          <OpticalLayer role="floating"/>
          <div className="fusion-panel-bar"><strong>知知 · 伴学助手</strong><button type="button" onClick={()=>{toggleCompanion();requestFirstUseGuide("context");}}>本页提示</button><button type="button" onClick={() => toggleCompanion()}>收起伴学</button></div>
          <ZhizhiSidebarMode page={uiPageId}>{sidebarHelpHidden=><ConversationPanel key="existing-zhizhi-companion" slot="sidebar" sidebarHelpHidden={sidebarHelpHidden} onOpenAiLibrary={()=>requestPage("13",false,closeCompanionForNavigation)} onOpenMemoryProfile={()=>requestPage("14",false,closeCompanionForNavigation)} onOpenModelSettings={()=>requestSettingsSection("models",closeCompanionForNavigation)} />}</ZhizhiSidebarMode>
        </aside>}
        </div></ClassroomLocation.Provider></MaterialVisit>
      </div>
      {!learningFocus && <ActivityDock embedded host={activityHost} onSummary={setActivitySummary} onResult={result=>requestPage("16",false,()=>setPageRequest(last=>last?.id==="16"?{...last,result}:last))} onTasks={()=>openPage("22")} key={`activity:${workspaceEpoch}`} onInspect={inspect} commandPaletteOpen={commandPaletteOpen} />}
      <WorkspaceContextMenu onPage={openPage} onCompanion={toggleCompanion} onInspector={toggleInspector} companionOpen={companionVisible} inspectorOpen={referenceVisible} disabled={workspaceRestoring} workspaceActions={!learningFocus}/>
      <FirstUseGuide key={workspaceEpoch} page={uiPageId} onPage={openPage} onSettingsSection={requestSettingsSection}
        onVisit={(page, accepted, valid, practice, taskId) => requestPage(page, false, () => {
          if (practice || taskId) setPageRequest(last => last?.id === page ? {...last, practice, taskId} : last);
          accepted();
        }, valid, false, !!practice)}
        enabled={!workspaceRestoring && !recoveryOverWorkspace && contentEntered}
        autoOpen={initialLayoutReady && !initialNavigation && uiPageId==="01" && !unsavedDrafts && !working.state.active_document}
        inPractice={inGuidePractice}/>
    </div>
    {workingNotice&&<AaosDialog title="工作草稿与恢复" description="核对草稿和恢复状态；不会自动提交或覆盖原稿。" open={(workingDetailsOpen||forceWorkingDetails)&&!recoveryOverWorkspace&&!nativeClosePending}
      onOpenChange={open=>{if(!forceWorkingDetails)setWorkingDetailsOpen(open);}} onCloseAutoFocus={event=>{const target=workingDetailsOpener.current;workingDetailsOpener.current=null;if(target?.isConnected){event.preventDefault();const center=target.closest<HTMLDetailsElement>("details.orbit-utilities");(center?.open?target:center?.querySelector<HTMLElement>("summary")??target).focus();}}} contentClassName="workspace-working-dialog">
      {workingNotice}{!forceWorkingDetails&&<AaosButton onClick={()=>setWorkingDetailsOpen(false)}>关闭工作草稿</AaosButton>}
    </AaosDialog>}
    <AaosDialog role="alertdialog" title="草稿尚未保存" description="离开前请先保存或复制内容。"
      contentClassName="aaos-confirm-dialog" open={askingToLeave}
      onOpenChange={open=>{if(!open)settleLeave(false);}}
      onOpenAutoFocus={event=>{event.preventDefault();stayButton.current?.focus();}}>
      {askingToLeave&&<div className="draft-origins">
        {inGuidePractice && <p>离开将丢弃未保存的演示文字，个人资料不受影响。</p>}
        {Array.from(new Set((recoverySources?.read()??[]).map(source=>source.label))).map(label=><p key={label}>未保存 · {label}</p>)}
        {Object.keys(working.state.pending_reviews??{}).length>0&&<p>资料审核 · 有待核对的决定</p>}
        {Object.entries(working.state.teaching_drafts??{}).filter(([,d])=>teachingDraftNeedsProtection(d)).map(([key,d])=>
          <div key={key}><p>{findUiPage(d.page_id)?.label??"教学记录"} · {d.pending_record||d.preparation_attempt?"等待核对保存结果":"正文或设置有修改"} · {Array.from(d.form.purpose||d.form.content).slice(0,40).join("")}</p>
            <button type="button" onClick={()=>{
              settleLeave(false);
              requestPage(d.page_id,false,()=>setInitialLearningItemKey(d.context_item_key??undefined),undefined,true);
            }}>回到这份教学草稿</button>
          </div>)}
        {Object.keys(working.state.drafts).length>0&&<p>阅读与编辑 · 有 {Object.keys(working.state.drafts).length} 份文档草稿</p>}
        {Object.keys(working.state.learning_drafts??{}).length>0&&<p>练习与复盘 · 有未提交的作答</p>}
        {(working.state.pending_original||Object.keys(working.state.pending_jobs??{}).length>0)&&<p>资料处理 · 请先核对未完成的任务</p>}
        {Object.keys(working.state.pending_machine??{}).length>0&&<p>AI 复用 · 有待核对的请求</p>}
      </div>}
      <div className="aaos-dialog-actions">
        <AaosButton ref={stayButton} onClick={()=>settleLeave(false)}>留在本页</AaosButton>
        <AaosButton variant="danger" onClick={()=>settleLeave(true)}>仍然离开</AaosButton>
      </div>
    </AaosDialog>
    {recoveryOverWorkspace ? <AaosDialog open title="本地核心暂不可用" description="页面和输入还在。请复制未保存的内容，或重试启动。未保存草稿会阻止恢复备份。" onOpenChange={() => {}} contentClassName="runtime-recovery-dialog">
      <section aria-label="保留未保存原稿">
        <button type="button" onClick={() => setRecoveryDrafts(recoverySources?.read() ?? [])}>查看已登记编辑区的未保存原稿</button>
        {recoveryDrafts !== null ? <><p>下面是未保存的原稿，请复制到安全位置。</p>
          {recoveryDrafts.length ? <><label>未保存原稿（只读）<textarea ref={recoveryText} readOnly rows={12} value={recoveryDrafts.map(draft => `【${draft.label}】\n${draft.text}`).join("\n\n")} /></label><button type="button" onClick={() => { recoveryText.current?.focus(); recoveryText.current?.select(); }}>全选原稿，按 Ctrl+C 复制</button></> : <p role="status">当前没有可读取的未保存内容原稿；不会读取设置或诊断信息。</p>}</> : null}
      </section>
      {recoveryContent}
    </AaosDialog> : null}
    </StitchResearchOutlet.Provider>
    </SidebarRailTransportContext.Provider>
    </MotionConfig>
  );
}

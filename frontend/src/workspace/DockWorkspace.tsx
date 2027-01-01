import { useCallback,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type ComponentProps } from "react";
import { createPortal } from "react-dom";
import { DockviewReact,DockviewDefaultTab,themeDark,type IDockviewPanelProps,type IDockviewPanelHeaderProps,type IDockviewHeaderActionsProps,type DockviewReadyEvent,type DockviewApi } from "dockview-react";
import "dockview-react/dist/styles/dockview.css";
import "./dock-workspace.css";
import { SpaceView } from "../spaces/SpaceView";
import { AaosIcon } from "../components/AaosIcon";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import { useAaosConfirm } from "../design-system/AaosPrimitives";
import { StitchResearchOutlet } from "../components/StitchWorkspaceChrome";
import { findUiPage,resolveViewPage } from "../presentation/uiPages";
import { failureMessage, userErrorMessage } from "../presentation/labels";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import type {CourseSourceOrigin,SourceJourneyTarget} from "../presentation/sourceJourney";
import { PanelRegistry,businessPanelId,documentPanelId,documentObjectId,presentationPanelId } from "./PanelRegistry";
import { DocumentBusinessSessions,DocumentBusinessProvider } from "./documentSessions";
import { WorkspaceController,layoutPresets } from "./WorkspaceController";
import { desktopLayoutTransport } from "./layoutPort";
import { captureLayout,restoreLayout,layoutFitsSurface,tabbedLayout } from "./dockLayout";
// WebView2 reports an intermediate size while entering fullscreen. Dockview
// writes to descendants, so never do that in the ResizeObserver delivery loop.
// Read the live box once per frame to avoid replaying an old rail width.
function observeDockBox(element:HTMLElement,measure:()=>void) {
 let frame:number|undefined;
 const observer=new ResizeObserver(()=>{
  if(frame!==undefined)return;
  frame=requestAnimationFrame(()=>{
   frame=undefined;
   if(element.isConnected)measure();
  });
 });
 observer.observe(element);
 return ()=>{
  observer.disconnect();
  if(frame!==undefined)cancelAnimationFrame(frame);
 };
}
type ViewProps=ComponentProps<typeof SpaceView>;
const learningAnnouncement: NonNullable<ComponentProps<typeof DockviewReact>["getAnnouncement"]> = ({panel,kind}) => {
  if (!["06","07","11","12"].includes(panel.id)) return undefined;
  const actions = {open:"已打开", close:"已关闭", maximize:"已最大化", restore:"已恢复",
    float:"已浮动显示", dock:"已停靠", popout:"已在新窗口打开"};
  return actions[kind] + (panel.title || findUiPage(panel.id)?.label || "学习库");
};
const layoutPresetLabels:Record<keyof typeof layoutPresets,string>={default:"默认",reading:"阅读",research:"研究",learning:"学习"};
export type DockNavigationTarget=Pick<ViewProps,"uiPageId"|"spaceId"|"initialDocumentId"|"selectedCapabilityId"|"sharedLibraryTool">&{panelId:string;capabilityTaskId?:string;placeSplit?:()=>boolean};
export type LayoutStatusSummary={text:string;alert:boolean;urgent:boolean};
type Props=ViewProps&{shellRailCollapsed?:boolean;onInitialLayoutSettled?:()=>void;toolsHost?:HTMLDivElement|null;activePanelId?:string;navigationRevision?:number;onActivateView?:(target:DockNavigationTarget)=>boolean;onLayoutStatus?:(value:LayoutStatusSummary|null)=>void};
function AccessibleDockTab(props:IDockviewPanelHeaderProps){
 const middleDown=useRef(false);
 // 标签内部只保留标签内容；关闭操作放在 tablist 的同级区域。
 return <DockviewDefaultTab {...props} hideClose onPointerDown={event=>{middleDown.current=event.button===1;if(middleDown.current)event.preventDefault();}} onPointerUp={event=>{if(middleDown.current&&event.button===1)props.api.close();middleDown.current=false;}} onPointerCancel={()=>{middleDown.current=false;}} onPointerLeave={()=>{middleDown.current=false;}}/>;
}
function DockGroupActions({activePanel}:IDockviewHeaderActionsProps){
 const title=useSyncExternalStore(useCallback((notify:()=>void)=>{const subscription=activePanel?.api.onDidTitleChange(()=>notify());return()=>subscription?.dispose();},[activePanel]),()=>activePanel?.title??"",()=>activePanel?.title??"");
 return <button type="button" className="dock-group-close" disabled={!activePanel} aria-label={`关闭视图 ${title}`} title="关闭此组当前视图；保留草稿" onClick={event=>{
  const workspace=event.currentTarget.closest(".dock-workspace");
  activePanel?.api.close();
  queueMicrotask(()=>{if(document.activeElement===document.body||!document.activeElement?.isConnected){
   const tabs=[...workspace?.querySelectorAll<HTMLElement>('[role="tab"][aria-selected="true"]')??[]];
   (tabs.find(tab=>tab.getClientRects().length>0)??workspace?.querySelector<HTMLElement>(".dock-layout-options summary")??workspace?.closest(".fusion-workspace")?.querySelector<HTMLElement>(".fusion-view-tools .dock-layout-options summary"))?.focus();
  }});
 }}>×</button>;
}
export function DockWorkspace(props:Props){
 const working=useOptionalCoreWorkingState(),workspaceId=working?.server?.workspace_id??"unverified",epoch=working?.server?.restore_epoch??"initial";
 return <WorkspaceDockSession key={`${workspaceId}:${epoch}`} {...props} workspaceId={workspaceId} epoch={epoch}/>;
}
function WorkspaceDockSession(props:Props&{workspaceId:string;epoch:string}){
 const researchOutlet=useContext(StitchResearchOutlet);
 const {workspaceId,epoch,toolsHost,activePanelId,shellRailCollapsed,navigationRevision=0,onActivateView,onInitialLayoutSettled,onLayoutStatus,...incoming}=props;
 const owner=resolveViewPage(incoming.spaceId,incoming.uiPageId,incoming.selectedCapabilityId);
 const view={...incoming,spaceId:owner.space,uiPageId:owner.id};
 const page=owner.id,id=activePanelId??businessPanelId(view.selectedCapabilityId?"17":page);
 const registry=useMemo(()=>new PanelRegistry(workspaceId,epoch),[workspaceId,epoch]);
 const documentSessions=useMemo(()=>new DocumentBusinessSessions(workspaceId,epoch),[workspaceId,epoch]);
 useSyncExternalStore(documentSessions.subscribe,documentSessions.snapshot,documentSessions.snapshot);
 const working=useOptionalCoreWorkingState();
 if(view.initialDocumentId&&working&&businessPanelId(page)==="03"){const binding=registry.documentSession(view.initialDocumentId,working.session);registry.host(id).dataset.objectSessionKey=binding.key;}
 const parking=useRef<HTMLDivElement>(null),api=useRef<DockviewApi|null>(null),hydrating=useRef(false),mounted=useRef(true);
 const surface=useRef<HTMLDivElement>(null),surfaceSize=useRef({width:0,height:0}),responsiveLayout=useRef<typeof layoutPresets.default|null>(null);
 const [compactFallback,setCompactFallback]=useState(false);
 const [layoutError,setLayoutError]=useState<{message:string;origin:unknown}>();
 const reportLayoutError=(error:unknown)=>{const message=failureMessage(error);setLayoutError({message,origin:error});setNotice(message);};
 const [version,refresh]=useState(0),[ready,setReady]=useState(false),[locked,setLocked]=useState(false),[preset,setPreset]=useState<keyof typeof layoutPresets>("default"),[notice,setNotice]=useState("");
 const lockedRef=useRef(locked);lockedRef.current=locked;
 const presetRef=useRef(preset);presetRef.current=preset;
 const retained=useRef(new Map<string,ViewProps>());retained.current.set(id,view);
 const documentTitles=useRef(new Map<string,string>());
 const closeOthersConfirm=useAaosConfirm();
 const [viewQuery,setViewQuery]=useState("");
 const inspections=useRef(new Map<string,ViewProps["onInspect"]>());
 const acceptance=useRef(onActivateView);acceptance.current=onActivateView;
 const controlled=useRef(0),acceptedPanel=useRef(id),interaction=useRef(0);
 const rollbackPending=useRef(false);
 const quiet=(operation:()=>void)=>{controlled.current++;try{operation();}finally{controlled.current--;}};
 const activations=useRef(new Map<string,number>());
 const controller=useMemo(()=>new WorkspaceController(desktopLayoutTransport(),()=>{if(mounted.current)refresh(v=>v+1);},{workspace_id:workspaceId,restore_epoch:epoch}),[]);
 const current=useRef(view);current.current=view;
 const pinNavigationRevision=useRef(navigationRevision);pinNavigationRevision.current=navigationRevision;
 // A retained Dock page can finish async work after it becomes invisible.
 // Owner identity is accepted panel + actual visible active Dockview panel +
 // activation and navigation revision. Never use saved callback from a parked view.
 function pinFor(panelId:string,saved:ViewProps):ViewProps["onOpenPinnedReference"]{
  if(!view.onOpenPinnedReference)return undefined;
  const generation=activations.current.get(panelId)??0,transition=interaction.current;
  const expectedRevision=navigationRevision,expectedPage=saved.uiPageId,expectedDocument=saved.initialDocumentId;
  return (reference,sha)=>{
   const panel=api.current?.getPanel(panelId),latest=current.current;
   if(!mounted.current||hydrating.current||rollbackPending.current||panelId!==acceptedPanel.current||
      api.current?.activePanel?.id!==panelId||!panel?.api.isVisible||
      generation!==(activations.current.get(panelId)??0)||transition!==interaction.current||
      expectedRevision!==pinNavigationRevision.current||expectedPage!==latest.uiPageId||expectedDocument!==latest.initialDocumentId||
      !registry.host(panelId).isConnected||registry.host(panelId).closest('[hidden],[inert],[aria-hidden="true"]'))return;
   latest.onOpenPinnedReference?.(reference,sha);
  };
 }
 const [sourceTarget,setSourceTarget]=useState<SourceJourneyTarget>();
 const [returnedCourse,setReturnedCourse]=useState<CourseSourceOrigin>();
 const [pendingSource,setPendingSource]=useState<{target:SourceJourneyTarget;documentId?:string}>();
 const changeSource=useCallback((target?:SourceJourneyTarget)=>{
  if(target){setReturnedCourse(undefined);setPendingSource({target,documentId:current.current.initialDocumentId});}
  else {setPendingSource(undefined);setSourceTarget(undefined);}
 },[]);
 // App navigation guards run synchronously in the requesting event. Commit only
 // after the accepted page change; a refused request must not alter a hidden reader
 // or survive to a later, unrelated visit to page 03.
 useEffect(()=>{if(pendingSource){if(page==="03"&&pendingSource.documentId===view.initialDocumentId)setSourceTarget(pendingSource.target);setPendingSource(undefined);}},[pendingSource,page,view.initialDocumentId]);
 useLayoutEffect(()=>{setPendingSource(undefined);setSourceTarget(undefined);},[view.initialDocumentId]);
 useEffect(()=>{
  if(page!=="03"&&sourceTarget?.courseOrigin&&!(view.sharedLibraryTool?.origin==="03"&&view.sharedLibraryTool.target===page))setSourceTarget(undefined);
  if(page!=="07"&&returnedCourse)setReturnedCourse(undefined);
 },[page,sourceTarget,returnedCourse,view.sharedLibraryTool]);
 useEffect(()=>{
  const clear=()=>{changeSource(undefined);setReturnedCourse(undefined);};
  window.addEventListener("workspace-restore-start",clear);
  window.addEventListener("workspace-invalidated",clear);
  return()=>{window.removeEventListener("workspace-restore-start",clear);window.removeEventListener("workspace-invalidated",clear);};
 },[changeSource]);
 const components=useMemo(()=>({business:function BusinessSlot(panel:IDockviewPanelProps){const slot=useRef<HTMLDivElement>(null);const panelId=presentationPanelId(panel.api.id);useLayoutEffect(()=>{const container=slot.current;const host=registry.host(panelId);if(container)container.appendChild(host);
  // Read the actual scroll owner, including tab strips and split panels.
  // An inactive group must not leave a zero-height limit on reactivation.
  const measureHost=()=>{
    const gutter=Math.max(0,host.offsetWidth-host.clientWidth);
    const height=host.clientHeight;
    host.style.setProperty("--aaos-host-scrollbar-inline",`${gutter}px`);
    if(height>0)host.style.setProperty("--aaos-host-block-size",`${height}px`);
    else host.style.removeProperty("--aaos-host-block-size");
  };
  measureHost();const stopMeasuring=observeDockBox(host,measureHost);
  const activate=()=>{activations.current.set(panelId,(activations.current.get(panelId)??0)+1);refresh(v=>v+1);};const visibility=panel.api.onDidVisibilityChange(event=>{if(event.isVisible)activate();else refresh(v=>v+1);});if(panel.api.isVisible)activate();return()=>{stopMeasuring();host.style.removeProperty("--aaos-host-scrollbar-inline");host.style.removeProperty("--aaos-host-block-size");visibility.dispose();if(parking.current&&host.parentElement===container)registry.park(panelId,parking.current);};},[panelId]);return <div className="dock-slot" ref={slot}/>;}}),[registry]);
 const viewPage=(host:string)=>retained.current.get(host)?.uiPageId;
 const viewFor=(panelId:string,requested=panelId):ViewProps=>{
  const saved=retained.current.get(panelId);if(saved)return saved;
  const objectId=documentObjectId(panelId);
  // Historical 03 is also the empty library host. Only a bound document or
  // a retained reader establishes an actual object for the reading page.
  const pageId=objectId?"03":requested==="03"?"02":requested;
  const definition=findUiPage(pageId);
  return {...current.current,uiPageId:pageId,spaceId:definition?.space??"workspace",selectedCapabilityId:null,initialDocumentId:objectId,sharedLibraryTool:undefined,navigation:undefined,onTrail:undefined};
 };
 const ensure=(panelId:string,requested=panelId)=>{if(!retained.current.has(panelId))retained.current.set(panelId,viewFor(panelId,requested));registry.host(panelId);};
 // 宿主身份只决定保留的业务会话；标签使用该宿主最后获准展示的页面。
 const titleFor=(panelId:string)=>{const saved=retained.current.get(panelId),objectId=documentObjectId(panelId)??(saved?.uiPageId==="03"?saved.initialDocumentId:undefined);if(objectId){const title=documentTitles.current.get(objectId)??(documentObjectId(panelId)?`文档 · ${objectId.slice(-8)}`:findUiPage(saved?.uiPageId??"03")?.label??"文档"),owner=documentSessions.session(objectId).owner;return `${title}${working?.state.drafts?.[objectId]?" · 未保存":""}${owner&&owner!==registry.key(panelId)?" · 只读":""}`;}return findUiPage(saved?.uiPageId??(saved?.selectedCapabilityId?"18":panelId))?.label??panelId;};
 const updateTitles=()=>{if(!api.current)return;quiet(()=>{for(const panel of api.current!.panels){const title=titleFor(panel.id);if(panel.title!==title)panel.api.setTitle(title);}});};
 useEffect(()=>{updateTitles();});
 // Reuse the library's confirmed title and identity; keep a stable callback so
 // retained readers do not rerun their inspection effect on every layout render.
 const inspectFor=(panelId:string):ViewProps["onInspect"]=>{
  let inspect=inspections.current.get(panelId);
  if(!inspect){
   inspect=(target,options)=>{
    if(!mounted.current)return;
    const saved=retained.current.get(panelId),expected=documentObjectId(panelId)??saved?.initialDocumentId;
    const documentId=target.identityDetails?.document_id;
    if(expected&&documentId===expected&&target.title.trim()&&documentTitles.current.get(expected)!==target.title){
     documentTitles.current.set(expected,target.title);updateTitles();refresh(v=>v+1);
    }
    saved?.onInspect(target,options);
   };
   inspections.current.set(panelId,inspect);
  }
  return inspect;
 };
 const expandedPreference=()=>{
  const saved=responsiveLayout.current,dock=api.current;
  // Close/add events may still be coalesced when the next resize/save arrives.
  if(saved&&dock&&(saved.registered_panels.length!==dock.panels.length||saved.registered_panels.some(id=>!dock.getPanel(presentationPanelId(id))))){responsiveLayout.current=null;setCompactFallback(false);}
  return responsiveLayout.current;
 };
 const apply=(layout:typeof layoutPresets.default,notify=true)=>{
  if(!api.current)return;layout.registered_panels.forEach(page=>ensure(presentationPanelId(page),page));
  const {width,height}=surfaceSize.current,active=api.current.activePanel?.id;
  const compact=width>0&&height>0&&!layoutFitsSurface(layout,width,height)&&tabbedLayout(layout)!==layout;
  hydrating.current=true;try{restoreLayout(api.current,compact?tabbedLayout(layout,active):layout,{workspaceId,epoch});responsiveLayout.current=compact?layout:null;setCompactFallback(compact);updateTitles();setPreset(layout.preset_id);setLocked(layout.schema_version===2?layout.locked??false:false);refresh(v=>v+1);}finally{hydrating.current=false;}if(notify)synchronize();
 };
 const fitWorkspace=(layoutBeforeResize?:typeof layoutPresets.default)=>{
  const dock=api.current,{width,height}=surfaceSize.current;if(!dock||hydrating.current||width<=0||height<=0)return;
  const previous=expandedPreference(),active=dock.activePanel?.id;
  const layout=previous??layoutBeforeResize??captureLayout(dock,presetRef.current,{workspaceId,epoch,locked:lockedRef.current,viewPage});
  if(!previous&&tabbedLayout(layout)===layout)return;
  if(previous?!layoutFitsSurface(previous,width,height):layoutFitsSurface(layout,width,height))return;
  apply(layout,false);if(active)open(active,undefined,false);
 };
 const fitCurrent=useRef(fitWorkspace);fitCurrent.current=fitWorkspace;
 // One size authority for both layout commits and real container resizes.
 // Sidebar changes commit React's grid first; Dockview must receive the same
 // width before painting, rather than briefly retaining the collapsed width.
 const sizing=useRef(false);
 const syncSurface=useRef<()=>void>(()=>{});
 syncSurface.current=()=>{
  const host=surface.current,dock=api.current;
  if(!host||!dock||!mounted.current||sizing.current)return;
  const width=host.clientWidth,height=host.clientHeight;
  if(width<=0||height<=0)return;
  if(surfaceSize.current.width===width&&surfaceSize.current.height===height&&dock.width===width&&dock.height===height)return;
  sizing.current=true;
  try{
   // Preserve the expanded split proportions before Dockview enforces
   // minimum group sizes against the smaller viewport. The compact
   // projection never replaces the user's saved expanded geometry.
   const before=expandedPreference()||!dock.panels.length?undefined:captureLayout(dock,presetRef.current,{workspaceId,epoch,locked:lockedRef.current,viewPage});
   surfaceSize.current={width,height};
   if(dock.width!==width||dock.height!==height)dock.layout(width,height);
   fitCurrent.current(before);
  }catch(error){reportLayoutError(error);}finally{sizing.current=false;}
 };
 useLayoutEffect(()=>{
  if(!ready||!surface.current)return;
  const host=surface.current;
  syncSurface.current();
  return observeDockBox(host,()=>syncSurface.current());
 },[ready]);
 useLayoutEffect(()=>{if(ready)syncSurface.current();},[ready,shellRailCollapsed]);
 const open=(panelId:string,direction?:"right"|"below",notify=true)=>{
  const dock=api.current;if(!dock)return;ensure(panelId);
   const existing=dock.getPanel(panelId);if(existing){const title=titleFor(panelId),changed=existing.title!==title;quiet(()=>{if(changed)existing.api.setTitle(title);if(direction){const target=dock.activeGroup===existing.group&&existing.group.panels.length===1?dock.groups.find(group=>group!==existing.group):dock.activeGroup;if(target){const options={group:target,position:direction==="below"?"bottom" as const:"right" as const};if(target!==existing.group)existing.group.api.moveTo(options);else existing.api.moveTo(options);}}existing.api.setActive();});if(changed||direction)refresh(v=>v+1);if(notify)synchronize();else acceptedPanel.current=panelId;return;}
  // 布局刚恢复时 activeGroup 可能尚未建立；已有组仍是默认标签归宿。
  // 只有明确的分栏操作才创建相邻组，不让普通导航意外压窄阅读区。
  const group=dock.activeGroup??dock.groups[0];
   quiet(()=>{dock.addPanel({id:panelId,component:"business",title:titleFor(panelId),params:{pageId:documentObjectId(panelId)?"03":panelId},...(group?{position:{referenceGroup:group,direction:direction??"within"}}:{})});});
  refresh(v=>v+1);
   if(notify)synchronize();else acceptedPanel.current=panelId;
 };
 // 只采纳已存在视图的上下文；不能把激活反馈重新解释成打开普通页面。
 const synchronize=()=>{
  const panel=api.current?.activePanel;if(!panel||hydrating.current||controlled.current||rollbackPending.current||!mounted.current)return;
  if(panel.id===acceptedPanel.current)return;
  const saved=retained.current.get(panel.id);if(!saved)return;
  interaction.current++;
  const previous=acceptedPanel.current;
  const accepted=acceptance.current?.({panelId:panel.id,uiPageId:saved.uiPageId,spaceId:saved.spaceId,initialDocumentId:saved.initialDocumentId,selectedCapabilityId:saved.selectedCapabilityId,sharedLibraryTool:saved.sharedLibraryTool,capabilityTaskId:saved.pageRequest?.id==="18"?saved.pageRequest.taskId:undefined})!==false;
  if(accepted)acceptedPanel.current=panel.id;
  else{
   // 原生关闭已移除标签时恢复同一保留宿主；不会丢弃草稿或重新挂载业务。
   rollbackPending.current=true;
   queueMicrotask(()=>{rollbackPending.current=false;if(!mounted.current||acceptedPanel.current!==previous)return;open(previous,undefined,false);setNotice("视图切换未获确认，已恢复原视图；草稿保留。");});
  }
  refresh(v=>v+1);
 };
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;controller.invalidate();};},[controller]);
 useEffect(()=>{if(ready)open(id,undefined,false);},[id,ready,page,navigationRevision]);
 useEffect(()=>{if(!ready||workspaceId==="unverified")return;let alive=true;const started=interaction.current;void controller.read().then(result=>{if(!alive)return;if(result.workspace_id!==workspaceId||result.restore_epoch!==epoch)throw new Error("布局属于其他工作区；保留当前视图");if([...Object.values(result.layout.floating_bounds),...(result.layout.schema_version===2?result.layout.floating_groups??[]:[]).map(g=>g.bounds)].some(b=>b.x+b.width>window.innerWidth||b.y+b.height>window.innerHeight))throw new Error("屏幕范围已变化；请确认布局恢复以调整浮动面板");if(!result.recovery_reason){if(started!==interaction.current){setNotice("已读取已保存的布局；保留当前视图。需要时可选择“应用已保存布局”。");return;}apply(result.layout,false);const latest=current.current;open(businessPanelId(latest.selectedCapabilityId?"17":resolveViewPage(latest.spaceId,latest.uiPageId).id),undefined,false);}}).catch(error=>{if(alive)reportLayoutError(error);}).finally(()=>{
    // Dockview can detach and remount the focused title when restoring a layout.
    if(alive)onInitialLayoutSettled?.();
  });return()=>{alive=false;};},[ready,workspaceId,epoch,onInitialLayoutSettled]);
 const onReady=(event:DockviewReadyEvent)=>{api.current=event.api;open(id,undefined,false);event.api.onDidActivePanelChange(()=>synchronize());event.api.onDidRemovePanel(()=>{if(!hydrating.current&&!controlled.current)interaction.current++;refresh(v=>v+1);});event.api.onDidLayoutChange(()=>{if(hydrating.current||!mounted.current)return;try{
  const layout=captureLayout(event.api,presetRef.current,{workspaceId,epoch,locked:lockedRef.current,viewPage});
  // Tab selection is presentation only. A deliberate panel addition/close replaces
  // the temporary projection, so growing the window cannot resurrect closed tabs.
  controller.stage(expandedPreference()??layout);setNotice("");
 }catch(error){reportLayoutError(error);}});setReady(true);};
 const action=(operation:()=>void|Promise<unknown>)=>{interaction.current++;try{Promise.resolve(operation()).catch(error=>reportLayoutError(error));}catch(error){reportLayoutError(error);}};
 // Describe the destination without creating its host. A pending choice owns only this placement.
 const requestSplit=(panelId:string,direction:"right"|"below")=>{
  const owner=api.current,from=acceptedPanel.current,started=interaction.current;
  if(!owner||lockedRef.current)return;
  const {uiPageId,spaceId,initialDocumentId,selectedCapabilityId,pageRequest,sharedLibraryTool}=viewFor(panelId);
  const fit=!documentObjectId(panelId);
  let attempted=false;
  const placeSplit=()=>{
   if(attempted||!mounted.current||owner!==api.current||lockedRef.current||from!==acceptedPanel.current||started!==interaction.current)return false;
   attempted=true;
   try{
    // App already owns the guard. Suppress the ordinary activation callback for this placement only.
    open(panelId,fit&&responsiveLayout.current?undefined:direction,false);
    if(fit)fitCurrent.current();
    return true;
   }catch(error){reportLayoutError(error);return false;}
  };
  const opener=document.activeElement;
  if(current.current.hasUnsavedDrafts&&toolsHost?.contains(opener))opener?.closest(".dock-layout-options")?.querySelector("summary")?.focus();
  const accepted=acceptance.current?.({panelId,uiPageId,spaceId,initialDocumentId,selectedCapabilityId,sharedLibraryTool,capabilityTaskId:pageRequest?.id==="18"?pageRequest.taskId:undefined,placeSplit});
  if(accepted!==false&&!attempted)placeSplit();
 };
 const split=(direction:"right"|"below")=>action(()=>requestSplit(id==="17"?"03":"17",direction));
 const active=()=>api.current?.activePanel;
 // Navigation already exposes these singleton pages. Keep tabs for every real
 // multi-group, floating or object view; compacting never closes a business host.
 const compactReader=page==="03"&&api.current?.groups.length===1&&api.current.groups[0].api.location.type==="grid"&&api.current.panels.every(panel=>panel.id==="01"||panel.id==="03");
 // A single dock always offers the same view picker. Opening a secondary page
 // must not turn on the tab bar. Keep it for splits, floating panes and responsive fallback.
 const [showTabs,setShowTabs]=useState(false);
 const dock=api.current;
 const compactGroup=toolsHost && dock?.groups.length===1 &&
   dock.groups[0].api.location.type==="grid" && !compactFallback ? dock.groups[0] : null;
 useLayoutEffect(()=>{
   if(!compactGroup || showTabs)return;
   const header=compactGroup.model.header;
   const previous=header.hidden;
   header.hidden=true;
   return ()=>{header.hidden=previous;};
 },[compactGroup,showTabs]);
 const needsLayoutRecovery=Boolean(controller.snapshot?.recovery_reason);
 const layoutAlert=Boolean(notice&&notice===layoutError?.message)||needsLayoutRecovery;
 const layoutSummary=needsLayoutRecovery?"布局需要确认恢复":layoutAlert?"本地布局暂不可用":notice?"布局有更新":compactFallback?"窄窗已改标签视图":"";
 useEffect(()=>{
  onLayoutStatus?.(layoutSummary?{text:layoutSummary,alert:layoutAlert,urgent:needsLayoutRecovery}:null);
 },[onLayoutStatus,layoutSummary,layoutAlert,needsLayoutRecovery]);
 useEffect(()=>()=>onLayoutStatus?.(null),[onLayoutStatus]);
 useEffect(()=>{if(onLayoutStatus&&needsLayoutRecovery&&toolsHost){const details=toolsHost.querySelector<HTMLDetailsElement>(".dock-layout-options");if(details)details.open=true;}},[onLayoutStatus,needsLayoutRecovery,toolsHost]);
 const layoutNotices=<>
  {notice?<p className="dock-workspace-notice" role={!onLayoutStatus||layoutAlert?"alert":"status"}>{notice}
   {notice===layoutError?.message&&<RawReceiptButton label="布局错误详情" category="data" payload={layoutError.origin}/>}
  </p>:null}
  {compactFallback?<p role="status">当前面板空间不足，已改为标签视图；空间足够时恢复分栏，已保存布局与草稿保留。</p>:null}
  {needsLayoutRecovery?<p role="alert">布局需要确认恢复。请展开“布局与面板”核对并确认恢复。</p>:null}
 </>;
 const controls=<>
  <details className="dock-open-views"><summary title="已打开视图">{toolsHost && <AaosIcon name="Canvas" size={17}/>}<span>已打开视图（{api.current?.panels.length??1}）</span></summary><div className="dock-open-view-list"><label>查找已打开视图<input type="search" value={viewQuery} onChange={event=>setViewQuery(event.target.value)}/></label>{api.current?.panels.filter(panel=>titleFor(panel.id).toLocaleLowerCase().includes(viewQuery.toLocaleLowerCase())).map(panel=><button type="button" key={panel.id} aria-current={panel.api.isActive?"page":undefined} title={titleFor(panel.id)} onClick={()=>{panel.api.setActive();synchronize();}}>{titleFor(panel.id)}</button>)}</div></details>
  <details className="dock-layout-options"><summary title="布局与面板">{toolsHost ? <><AaosIcon name="Workspace" size={17}/><span>布局与面板</span></> : "布局与面板"}</summary><div className="dock-layout-body"><div className="dock-toolbar" role="toolbar" aria-label="布局操作">
   {compactGroup && <button type="button" aria-pressed={showTabs} onClick={()=>setShowTabs(value=>!value)}>{showTabs?"收起标签栏":"显示标签栏"}</button>}
   <button onClick={()=>split("right")} disabled={locked}>左右分栏</button><button onClick={()=>split("below")} disabled={locked}>上下分栏</button>
   <button disabled={locked||!(view.initialDocumentId??working?.state.active_document)} onClick={()=>action(()=>requestSplit(documentPanelId(view.initialDocumentId??working!.state.active_document!),"right"))}>并排打开当前文档</button>
   <button onClick={()=>{const panel=active();if(panel)api.current?.removePanel(panel);}}>关闭当前视图</button>
   <button disabled={locked||!api.current?.activePanel} onClick={()=>action(async()=>{const selected=document.querySelector('.dock-workspace [role="tab"][aria-selected="true"]')?.getAttribute("data-tab-panel-id");const keep=api.current?.panels.find(panel=>panel.id===selected)??active();if(!keep||!api.current)return;if(view.hasUnsavedDrafts){const ok=await closeOthersConfirm.request({title:"关闭其他视图",description:"草稿和已提交的任务都会保留。",confirmLabel:"关闭其他视图",cancelLabel:"取消"});if(!ok)return;}for(const panel of [...api.current.panels]){if(panel.id!==keep.id)api.current.removePanel(panel);}})}>关闭其他视图</button>
   {[...retained.current.keys()].filter(panelId=>documentObjectId(panelId)).map(panelId=><button key={panelId} disabled={locked} onClick={()=>action(()=>requestSplit(panelId,"right"))}>重开 {titleFor(panelId)}</button>)}
   {[...retained.current.keys()].some(panelId=>documentObjectId(panelId))&&<RawReceiptButton label="文档视图详细信息" visibleLabel="查看文档详情" category="data" payload={[...retained.current.keys()].filter(panelId=>documentObjectId(panelId)).map(panelId=>({title:titleFor(panelId),document_id:documentObjectId(panelId)}))}/>}
   <button disabled={locked||compactFallback} onClick={()=>action(()=>{const panel=active();if(panel)api.current?.addFloatingGroup(panel,{position:{left:24,top:24},width:600,height:440});fitCurrent.current();})}>浮动当前面板</button>
   <button disabled={locked} onClick={()=>action(()=>{const panel=active(),target=api.current?.panels.find(p=>p.group!==panel?.group);if(panel&&target)panel.api.moveTo({group:target.group,position:"right"});})}>停靠当前面板</button>
   <button onClick={()=>{interaction.current++;const panel=active();if(panel)panel.api.isMaximized()?panel.api.exitMaximized():panel.api.maximize();}}>缩放当前面板</button>
   <button aria-pressed={locked} onClick={()=>{interaction.current++;const next=!locked;setLocked(next);const expanded=expandedPreference();if(expanded?.schema_version===2)responsiveLayout.current={...expanded,locked:next};api.current?.updateOptions({locked:next,disableDnd:next||compactFallback});}}>锁定布局</button>
   <select aria-label="布局预设" value={preset} disabled={locked} onChange={e=>action(()=>apply(layoutPresets[e.target.value as keyof typeof layoutPresets]))}>{Object.keys(layoutPresets).map(name=><option key={name} value={name}>{layoutPresetLabels[name as keyof typeof layoutPresets]}</option>)}</select>
   <button disabled={locked} onClick={()=>action(()=>apply(layoutPresets.default))}>重置视图布局</button>
   <button onClick={()=>action(async()=>{if(api.current)controller.stage(expandedPreference()??captureLayout(api.current,preset,{workspaceId,epoch,locked,viewPage}));await controller.save();})}>保存布局</button>
   <button onClick={()=>action(async()=>{await controller.read();setNotice("已读取已保存的布局；当前视图保留。请确认是否应用。");})}>读取已保存布局</button>
   <button disabled={locked} onClick={()=>action(()=>{if(controller.snapshot){apply(controller.snapshot.layout);setNotice("已应用保存的布局；草稿和任务保留。");}})}>应用已保存布局</button>
   <button disabled={locked} onClick={()=>action(async()=>{const recovered=await controller.recover(Math.max(320,window.innerWidth),Math.max(240,window.innerHeight));apply(recovered.layout);})}>确认布局恢复</button>
  </div>{locked?<p className="muted">布局已锁定；解锁后可调整面板。</p>:!(view.initialDocumentId??working?.state.active_document)?<p className="muted">并排打开需要先打开一份文档。</p>:null}<p role="status">{userErrorMessage(controller.status)} · 关闭面板仅关闭视图；草稿与已提交任务保留。</p>{onLayoutStatus&&layoutNotices}</div></details>
 </>;
 useEffect(()=>{
  if(!toolsHost)return;
  const dismiss=(event:Event)=>{
   for(const panel of toolsHost.querySelectorAll<HTMLDetailsElement>("details[open]")){
    if(event instanceof KeyboardEvent){
     if(event.key!=="Escape"||event.defaultPrevented||event.isComposing||event.keyCode===229||!panel.contains(event.target as Node))continue;
     panel.querySelector("summary")?.focus();
    }else if(panel.contains(event.target as Node))continue;
    panel.open=false;
   }
  };
  document.addEventListener("pointerdown",dismiss,true);
  document.addEventListener("focusin",dismiss,true);
  toolsHost.addEventListener("keydown",dismiss);
  return ()=>{
   document.removeEventListener("pointerdown",dismiss,true);
   document.removeEventListener("focusin",dismiss,true);
   toolsHost.removeEventListener("keydown",dismiss);
  };
 },[toolsHost]);
 return <section className="dock-workspace" aria-label="自由布局工作区" data-layout-version={version} data-panel-count={api.current?.panels.length??1} data-compact-reader={compactReader||undefined} data-responsive-tabs={compactFallback||undefined}>
  {toolsHost?createPortal(controls,toolsHost):controls}
  {!onLayoutStatus&&layoutNotices}
  <div className="dock-surface" ref={surface}><DockviewReact disableAutoResizing getAnnouncement={learningAnnouncement} components={components} defaultTabComponent={AccessibleDockTab} rightHeaderActionsComponent={DockGroupActions} theme={themeDark} onReady={onReady} locked={locked} disableDnd={locked||compactFallback}/></div>
  <div hidden aria-hidden="true" ref={parking}/>
  {[...retained.current].map(([panelId,saved])=>createPortal(<DocumentBusinessProvider sessions={documentSessions} viewId={registry.key(panelId)} closed={ready && !!dock && !dock.getPanel(panelId)} revealOwner={owner=>{const ownerPanel=[...retained.current.keys()].find(candidate=>registry.key(candidate)===owner);if(ownerPanel)open(ownerPanel);}}><StitchResearchOutlet.Provider value={researchOutlet && !(panelId===id && api.current?.activePanel?.id===panelId && api.current.getPanel(panelId)?.api.isVisible) ? {...researchOutlet,host:null} : researchOutlet}><SpaceView {...saved} onOpenPinnedReference={pinFor(panelId,saved)} returnedCourse={panelId===businessPanelId("07") && saved.uiPageId==="07" ? returnedCourse : undefined} onReturnedCourse={setReturnedCourse} sourceVisitActive={panelId===id} onInspect={inspectFor(panelId)} navigation={panelId===id?view.navigation:saved.navigation} sourceJourney={{target:panelId==="03"?sourceTarget:undefined,onChange:changeSource}} activationRevision={activations.current.get(panelId)??0} onTrail={panelId===id?saved.onTrail:undefined}/></StitchResearchOutlet.Provider></DocumentBusinessProvider>,registry.host(panelId),registry.key(panelId)))}
 {closeOthersConfirm.dialog}
 </section>;
}

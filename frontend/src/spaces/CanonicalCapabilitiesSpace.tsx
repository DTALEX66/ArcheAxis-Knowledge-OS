import { useEffect, useRef, useState } from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { Archive, ArrowRight, ArrowLeftRight, Atom, BookOpen, BrainCircuit, FileSearch, FileStack, FlaskConical, Layers, Network, Orbit, PanelsTopLeft, Presentation, ScanText, Search, Settings2, Shapes, Workflow, X, type LucideIcon } from "lucide-react";
import { AaosField } from "../design-system/AaosPrimitives";
import { Button, EmptyState, PageHeader, PageShell, Panel, RailBranch, SecondaryRail, StatusBanner, Toolbar } from "../design-system/shell";
import { coreCommand } from "../api/core";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import { CAPABILITY_CATALOG, type CapabilityCatalogEntry } from "../api/generated/capability-catalog";
import { absorptionClassification, SURFACE_CLASS_LABEL, templatesRequiring } from "../templates/capabilityRequirements";
import { canNavigateToCapability, CAPABILITY_NAVIGATION_ENTRIES, CAPABILITY_PAGES, getCapabilityDestination, getCapabilityNextStep, navigationEntryMatches, resolveCapabilityTask } from "../presentation/navigation";
import { coreFailureReason } from "../presentation/labels";
import type { SpaceId } from "./spaces";
import type { ObjectTrailLevel } from "../components/NavTrail";
import { UI_CAPABILITY_INTENT, UI_CAPABILITY_SOURCE } from "../presentation/uiCapabilityIntent";
import { RESEARCH_BOUNDARIES } from "../presentation/researchBoundaries";
import { readScopedReadiness } from "../api/scopedReadiness";
import { capabilityPresentation, capabilityOperationName, capabilityDetailText, capabilityDesignDetails, type CapabilityGroup } from "../presentation/capabilityCenter";
import { CapabilityPackageDetails } from "../components/CapabilityPackageDetails";
import { templateRequirementStatus } from "../presentation/templateCapabilities";
import { findUiPage } from "../presentation/uiPages";
import { focusVisibleTarget } from "../presentation/focus";
import type { SettingsSection } from "./StitchSettingsSpace";
import { BusinessContract, CapabilityTaskIndex, capabilityTasks, countFutureMatches } from "./CapabilityTaskIndex";
import { FUTURE_SLOTS } from "../api/generated/future-slot-projection";
import "./capabilities.css";
import "./capability-discovery.css";

// Stable authored catalog type, not a live readiness or permission badge.
const capabilityFamilyGlyphs: Readonly<Record<string,LucideIcon>> = {
  "CAP-0010":FileStack, "CAP-0020":ScanText, "CAP-0030":FileSearch, "CAP-0040":BookOpen,
  "CAP-0050":BrainCircuit, "CAP-0060":Presentation, "CAP-0070":Atom, "CAP-0080":Orbit,
  "CAP-0090":FlaskConical, "CAP-0100":ArrowLeftRight, "CAP-0110":Network, "CAP-0120":PanelsTopLeft,
  "CAP-0130":Workflow, "CAP-0140":Archive, "CAP-0150":Settings2, "CAP-0160":Shapes,
};

// These are already existing, narrower work surfaces. A link to one must
// never change the formal future-family declaration or its disabled execution entry.
const relatedExistingSurfaces: Readonly<Partial<Record<string, { page: string; label: string; boundary: string }>>> = {
  "CAP-0070": { page:"07", label:"查看现有课程与互动课件", boundary:"固定课程和已审核的互动类型；不是通用仿真或任意执行。" },
  "CAP-0100": { page:"16", label:"打开现有导入导出与互通", boundary:"本地原件、交换和方向资格；不表示全部平台、同步或往返语义已接入。" },
  "CAP-0130": { page:"22", label:"查看现有任务与记录", boundary:"已有受限任务的状态和回执；不是新的通用执行器。" },
  "CAP-0160": { page:"21", label:"打开现有二维画布与表达", boundary:"已有二维表达与固定来源；不表示动画、三维或沉浸表征已实现。" },
};

export function CanonicalCapabilitiesSpace({parentReturn, catalogRequest, taskId, detailTaskId, onSettingsSection, onOpenQualification, onOpenExchangeSection, detailLanding=false, onNavigate, onOpenPage, onCapabilityRoute, onCatalogRoute, onEmptyDetailRoute, selectedCapabilityId, navigation, onTrail }: {parentReturn?:import("react").ReactNode; catalogRequest?:number; taskId?:string; detailTaskId?:string; onOpenQualification?:(directionId?:string)=>void; onOpenExchangeSection?:(section:import("./CapabilityTaskIndex").ExchangeSection)=>void; onSettingsSection?:(section:SettingsSection)=>void; detailLanding?:boolean; onNavigate: (id: SpaceId) => void; onOpenPage?: (id: string) => void; onCapabilityRoute?:(id:string,taskId?:string)=>void; onCatalogRoute?:()=>void; onEmptyDetailRoute?:()=>void; selectedCapabilityId?: string | null; navigation?: { section: string; sequence: number }; onTrail?: (levels: readonly ObjectTrailLevel[]) => void }) {
  const [selected, setSelected] = useState<CapabilityCatalogEntry | null>(() => CAPABILITY_CATALOG.entries.find((entry) => entry.atlas.capability_id === selectedCapabilityId) ?? null);
  const [selectedTaskId,setSelectedTaskId]=useState<string|undefined>(()=>selectedCapabilityId?resolveCapabilityTask(selectedCapabilityId,detailTaskId):undefined);
  const [activeTab, setActiveTab] = useState(selectedCapabilityId || detailLanding ? "details" : "catalog");
  const detailsHeading=useRef<HTMLHeadingElement>(null),leafHeading=useRef<HTMLHeadingElement>(null),focusDetails=useRef(Boolean(selectedCapabilityId));
  const [query, setQuery] = useState("");
  const [expandedFamilies,setExpandedFamilies] = useState<ReadonlySet<string>>(()=>new Set<string>());
  function toggleFamily(id:string) {
    setExpandedFamilies(previous=>{
      const next=new Set(previous);
      if(next.has(id))next.delete(id);else next.add(id);
      return next;
    });
  }
  const catalogSearch = useRef<HTMLInputElement>(null);
  const catalogResults=useRef<HTMLElement>(null);
  // The actual user query/filter changes only. Keep retained detail and opener.
  const resetCatalogResults=()=>{if(catalogResults.current) catalogResults.current.scrollTop=0;};
  function clearSearch() {
    setQuery("");
    resetCatalogResults();
    catalogSearch.current?.focus();
  }
  function searchKey(event:React.KeyboardEvent<HTMLInputElement>) {
    if(event.defaultPrevented||event.repeat||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||
       event.nativeEvent.isComposing||event.nativeEvent.keyCode===229)return;
    if(event.key==="Escape"&&query) {
      event.preventDefault();
      event.stopPropagation();
      clearSearch();
      return;
    }
    if(event.key!=="ArrowDown"&&event.key!=="Enter")return;
    // Move to a visible result or group. No navigation or execution on typing.
    const list=catalogResults.current;
    const target=list?.querySelector<HTMLElement>(".org-step[open] [data-task-id] .org-entry-placement > summary")
      ??list?.querySelector<HTMLElement>(".org-branch .org-step > summary")
      ??list?.querySelector<HTMLElement>(".org-area-card,.capability-family-group > summary,button[data-entry-id]");
    if(!target)return;
    event.preventDefault();
    target.focus({preventScroll:true});
    (target.closest<HTMLElement>("[data-task-id]")??target).scrollIntoView?.({block:"nearest",behavior:"instant"});
  }
  const catalogOrigin = useRef<{ capabilityId:string; element:HTMLElement }>();
  const focusCatalog = useRef(false);
  const wasDetailRoute = useRef(Boolean(selectedCapabilityId || detailLanding));
  const [catalogLink,setCatalogLink] = useState<{sequence:number;id:string}>();
  function openDetails(entry:CapabilityCatalogEntry, opener?:HTMLElement, task?:string) {
    const exact=resolveCapabilityTask(entry.atlas.capability_id,task);
    if(opener)catalogOrigin.current={capabilityId:entry.atlas.capability_id,element:opener};
    if(onCapabilityRoute){if(exact)onCapabilityRoute(entry.atlas.capability_id,exact);else onCapabilityRoute(entry.atlas.capability_id);return;}
    focusDetails.current=true;setSelected(entry);setSelectedTaskId(exact);setActiveTab("details");
  }
  function returnToCatalog() {
    focusCatalog.current=true;
    if(onCatalogRoute && (detailLanding || selectedCapabilityId)){onCatalogRoute();return;}
    setActiveTab("catalog");
  }
  function changeTab(tab:string) {
    if(tab===activeTab)return;
    if(tab==="catalog"){returnToCatalog();return;}
    if(selected){openDetails(selected,undefined,selectedTaskId);return;}
    if(onEmptyDetailRoute){onEmptyDetailRoute();return;}
    setActiveTab("details");
  }
  const [category, setCategory] = useState<CapabilityGroup | "all" | "design">("all");
  const [observation, setObservation] = useState<{ capabilityId: string; sequence: number; expiresAt: number; rows: Map<string, Record<string, unknown>> } | null>(null);
  const live = observation && observation.capabilityId === selected?.atlas.capability_id && observation.expiresAt > Date.now() ? observation.rows : null;
  const permissions = live ? Array.from(live.values()) : [];
  const denied = permissions.filter(row => row.enabled === false).length;
  const unknown = permissions.filter(row => row.enabled === undefined).length;
  const permissionState = !permissions.length ? "权限未知"
    : denied || unknown ? [denied && `${denied} 项已禁用`, unknown && `${unknown} 项权限未知`].filter(Boolean).join(" · ")
    : "权限允许";
  const [message, setMessage] = useState("");
  const [failureReason, setFailureReason] = useState<string | null>(null);
  const [failure,setFailure] = useState<{origin:unknown}|null>(null);

  const sequence=useRef(0);
  async function refresh(target=selected) {
    const generation=++sequence.current;setObservation(null);setFailure(null);setFailureReason(null);setMessage("正在读取所选能力的状态…");
    if(!target||!target.implementation.runtime_capabilities.length){setFailureReason(null);setMessage("");return;}
    const operations:readonly string[]=target.implementation.runtime_capabilities;

    try {
      const scope=`view:${target.atlas.capability_id}`;
      const response = await coreCommand("operation_readiness",{body:{scope,operations}});
      if(generation!==sequence.current)return;
      const { snapshot, expiresAt } = readScopedReadiness(response, scope, operations);
      setObservation({capabilityId:target.atlas.capability_id,sequence:generation,expiresAt,
        rows:new Map(snapshot.operations.map(row=>[row.operation,{...row,enabled:row.permission==="ENABLED"?true:row.permission==="DISABLED"?false:undefined,health:row.connection}]))});
      setMessage("已读取当前视图权限，不加载模型。");
    } catch (error) {
      if(generation!==sequence.current)return;
      setObservation(null);
      setMessage("权限读取失败，显示未知。");
      setFailure({origin:error});setFailureReason(coreFailureReason(error));
    }
  }

  useEffect(() => { void refresh(selected);return()=>{sequence.current++;}; }, [selected]);
  useEffect(()=>{if(!observation)return;const timer=setTimeout(()=>{if(sequence.current!==observation.sequence)return;setObservation(null);setMessage("状态已过期，权限未知。");},Math.max(0,observation.expiresAt-Date.now()));return()=>clearTimeout(timer);},[observation]);
  useEffect(() => {
    const entry = CAPABILITY_CATALOG.entries.find((item) => item.atlas.capability_id === selectedCapabilityId) ?? null;
    const isDetailRoute=Boolean(entry || detailLanding);
    if(isDetailRoute) {
      if(!entry || catalogOrigin.current?.capabilityId!==entry.atlas.capability_id)catalogOrigin.current=undefined;
      setSelected(entry);
      setSelectedTaskId(entry?resolveCapabilityTask(entry.atlas.capability_id,detailTaskId):undefined);
      focusDetails.current=!!entry;
    } else if(wasDetailRoute.current) {
      // Same retained family. The directory's query, source, page and
      // previous detail disclosure remain intact on a real route return.
      focusCatalog.current=true;
    }
    wasDetailRoute.current=isDetailRoute;
    setActiveTab(isDetailRoute ? "details" : "catalog");
  }, [selectedCapabilityId, detailLanding, detailTaskId]);
  useEffect(()=>{
    // Only a new explicitly linked external task resets its directory
    // filter. Ordinary page 17 navigation is a retained directory return.
    if(catalogRequest && taskId && catalogRequest!==catalogLink?.sequence){
      setCatalogLink({sequence:catalogRequest,id:taskId});
      setActiveTab("catalog");setQuery(taskId);setCategory("all");catalogOrigin.current=undefined;
    }
  },[catalogRequest,taskId,catalogLink?.sequence]);
  useEffect(()=>{
    if(activeTab!=="catalog" || !focusCatalog.current)return;
    const frame=requestAnimationFrame(()=>{
      if(!focusCatalog.current)return;
      const preferred=catalogOrigin.current?.element??null;
      focusVisibleTarget(preferred,catalogSearch.current);
      focusCatalog.current=false;
    });
    return()=>cancelAnimationFrame(frame);
  },[activeTab]);
  useEffect(()=>{
    if(activeTab!=="details"||!selected||!focusDetails.current)return;
    // Radix mounts the selected panel through Presence. Focus after that
    // commit rather than while the previous panel is still being detached.
    const frame=requestAnimationFrame(()=>{const heading=leafHeading.current??detailsHeading.current;if(!heading||!focusDetails.current)return;focusVisibleTarget(heading,null);if(document.activeElement===heading){heading.scrollIntoView?.({block:"start",inline:"nearest",behavior:"instant"});focusDetails.current=false;}});
    return()=>cancelAnimationFrame(frame);
  },[selected,activeTab,selectedTaskId]);
  useEffect(() => {
    if (!navigation?.sequence) return;
    changeTab(navigation.section === "details" ? "details" : "catalog");
  }, [navigation?.section, navigation?.sequence]);
  useEffect(() => {
    onTrail?.(activeTab==="details" && selected ? [
      { id: "section:catalog", label: "能力目录与搜索", region: "catalog" },
      { id: selected.atlas.capability_id, label: selected.atlas.canonical_name, detail: capabilityPresentation(selected).status, region: "details" },
    ] : []);
  }, [activeTab, selected, onTrail]);

  const visible = CAPABILITY_NAVIGATION_ENTRIES.filter((entry) => (navigationEntryMatches(entry, query) || Boolean(query.trim() && capabilityDesignDetails(entry.entry_id, query).length))
    && (category === "all" || category === "design" || capabilityPresentation(entry.capability).group === category));
  // Ordinary browsing starts with the position directory and compact family headers.
  // Search and explicit categories continue to present matching cards directly.
  const compactFamilies=category==="all"&&!query.trim();
  const futureMatches = category === "future" ? countFutureMatches(query) : 0;
  const selectedTask=selectedTaskId?capabilityTasks.flatMap(group=>group.rows).find(row=>row.id===selectedTaskId&&row.capability?.atlas.capability_id===selected?.atlas.capability_id):undefined;
  const destination = selected ? getCapabilityDestination(selected) : undefined;
  const pageDestination = selected ? CAPABILITY_PAGES[selected.atlas.capability_id] : undefined;
  const backupDestination = selected?.atlas.capability_id === "CAP-0140" && onSettingsSection;
  const destinationLabel = backupDestination ? "数据与备份"
    : pageDestination && onOpenPage ? findUiPage(pageDestination)?.label : undefined;
  const usesModelSettings = selected?.implementation.runtime_capabilities.some(operation =>
    operation === "machine.answer" || operation === "course.openmaic.outline-model" || operation === "search.semantic");
  const DetailIcon = selected && capabilityFamilyGlyphs[selected.atlas.capability_id] || Layers;
  function hasEntry(capability: CapabilityCatalogEntry) {
    return canNavigateToCapability(capability) && Boolean(getCapabilityDestination(capability) || (CAPABILITY_PAGES[capability.atlas.capability_id] && onOpenPage));
  }
  function statusFor(entry:CapabilityCatalogEntry){
    if(capabilityPresentation(entry).group==="future")return "仅规划 · 未接入";
    if(!hasEntry(entry))return "暂无产品入口";
    if(!entry.implementation.runtime_capabilities.length)return "可直接打开 · 无运行检测";
    if(selected!==entry||!live||!permissions.length)return "有入口 · 运行待核对";
    if(denied||permissions.some(row=>row.status==="NOT_READY"||row.dependencies==="MISSING"))return "需准备 · 查看权限和组件";
    if(permissions.every(row=>row.status==="READY"))return "运行检查就绪";
    return "可打开 · 运行条件未确认";
  }
  const hasDestination = selected !== null && hasEntry(selected);
  const relatedSurface = selected && selected.implementation.state === "not_implemented" ? relatedExistingSurfaces[selected.atlas.capability_id] : undefined;
  // The reverse read of the template suite: derived from the same declarations the template surface
  // resolves against, so the two views cannot disagree, and it owns no second template list.
  const requiring = selected ? templatesRequiring(selected.atlas.capability_id) : [];
  const absorption = selected ? absorptionClassification(selected.atlas.capability_id) : null;
  const catalog = <div className="space-section-region" data-section="catalog" tabIndex={-1} aria-label="能力目录与搜索">
    <div className="stitch-capability-browser">
      <section className="stitch-capability-controls" data-context-surface="capability" data-context-identity={"catalog-"+category} aria-label="能力筛选与状态">
        <Toolbar label="能力目录筛选" className="capability-search-toolbar">
          <div className="capability-query">
            <AaosField label="查找能力" ref={catalogSearch} value={query} onKeyDown={searchKey}
              onChange={event=>{
                const next=event.currentTarget.value;
                if(next!==query)resetCatalogResults();
                setQuery(next);
              }} placeholder="名称、任务、原编号或依赖"/>
            {query && <button type="button" aria-label="清空能力搜索" data-context-command="filter" data-context-label="清空能力搜索" title="清空搜索" onClick={clearSearch}>
              <X size={17} aria-hidden="true"/>
            </button>}
          </div>
          <div className="capability-center-filters" role="group" aria-label="能力分类">{([
            ["all", "全部"], ["builtin", "内置能力"], ["extension", "扩展能力"], ["future", "未来规划"], ["design", "全部设计细项"],
          ] as const).map(([id,label])=><Button key={id} variant="secondary" aria-pressed={category===id} onClick={()=>{if(id!==category)resetCatalogResults();setCategory(id);}}>{label}</Button>)}</div>
        </Toolbar>
        <div className="capability-directory-context">
          <p>{category === "future" ? "计划位置已确定，完整扩展尚未接入执行。" : "点能力可查本机条件。未来规划暂不可用。"}</p>
          {(category === "future" ? visible.length > 0 : ((query.trim() && visible.length > 0) || (category !== "all" && category !== "design"))) ? <span className="capability-result-count">显示 {visible.length} / {CAPABILITY_CATALOG.entries.length} 个能力族</span> : null}
          <details><summary>查看说明</summary>
            <p>设计细项包含后续规划，实际可用范围请看各项入口。</p>
            <p>插件、技能与 MCP 是接入形式，目录不负责安装。</p>
            <RawReceiptButton label="目录投影来源与哈希" payload={CAPABILITY_CATALOG.sources}/>
          </details>
        </div>
        {category === "design" ? <p className="capability-design-note">设计细项需逐条验证。</p> : null}
      </section>
      <section ref={catalogResults} className="stitch-capability-results" aria-label="能力列表">
    {(category === "all" || (category === "future" && futureMatches > 0)) && <CapabilityTaskIndex onOpenExchangeSection={onOpenExchangeSection} onOpenQualification={onOpenQualification} key={category + ":" + (catalogLink?.sequence ?? 0)} linkedId={category === "all" ? catalogLink?.id : undefined} onSettingsSection={onSettingsSection} query={query} onOpenPage={onOpenPage}
      fixedSource={category === "future" ? "未来扩展" : undefined} onDetails={openDetails} onDiscoveryFilterChange={resetCatalogResults}/>}
    {!visible.length && category !== "all" && (category !== "future" || futureMatches === 0) ? <div role="status"><EmptyState compact icon={Search} title="没有符合条件的能力" description="可以清空搜索或切换分类。"/></div> : null}
    {compactFamilies?<h3 className="capability-family-browser-title">按能力族浏览 · {visible.length} 个能力族</h3>:null}
    <ul className={compactFamilies?"capability-family-browser":`capability-directory capability-center-list${category === "design" ? " capability-design-overview" : ""}`}>{visible.map((navigationEntry) => {const view=capabilityPresentation(navigationEntry.capability);const details=capabilityDesignDetails(navigationEntry.entry_id);const matches=query.trim()?capabilityDesignDetails(navigationEntry.entry_id,query):[];const preview=category==="design"?(query.trim()?matches:details):matches;const FamilyGlyph=capabilityFamilyGlyphs[navigationEntry.entry_id] ?? Layers;return <li key={navigationEntry.entry_id} data-context-surface="capability" data-context-identity={navigationEntry.entry_id} data-capability-state={view.group}>
      {compactFamilies?<details className="capability-family-group" open={expandedFamilies.has(navigationEntry.entry_id)}>
        <summary data-context-command="view" data-context-label={expandedFamilies.has(navigationEntry.entry_id)?"收起能力族":"展开能力族"}
          onClick={event=>{event.preventDefault();toggleFamily(navigationEntry.entry_id);}}>
          <span className="capability-family-name">{navigationEntry.label}</span>
          <small>{view.group==="extension"?"可选适配器 · ":""}{details.length} 条设计细项 · {statusFor(navigationEntry.capability)}</small>
        </summary>
        <div className="capability-family-group-body">
          <p>{view.purpose}</p>
          <Button variant="secondary" data-entry-id={navigationEntry.entry_id} data-context-command={view.group==="future"?undefined:"details"} data-context-label="查看能力详情" aria-label={navigationEntry.label+" · "+(view.group==="future"?"查看规划":"查看详情")} onClick={event=>openDetails(navigationEntry.capability,event.currentTarget)}>{view.group==="future"?"查看规划":"查看详情"} →</Button>
        </div>
      </details>:<>
      <button data-entry-id={navigationEntry.entry_id} data-context-command={view.group==="future"?undefined:"details"} data-context-label="查看能力详情" onClick={event => openDetails(navigationEntry.capability,event.currentTarget)}>
        <span className="capability-family-glyph" aria-hidden="true"><FamilyGlyph size={34} strokeWidth={1.65}/></span>
        <b>{navigationEntry.label}</b><span>{view.purpose}</span><small>{view.group === "extension" && "可选适配器 · "}{details.length} 条设计细项</small><span className="capability-card-action">{view.group === "future" ? "查看规划" : "查看详情"} →</span>
      </button>
      <span className="capability-state-badge">{statusFor(navigationEntry.capability)}</span>
      {preview.length ? <section className="capability-design-preview" aria-label={`${navigationEntry.label}${query.trim() ? "匹配的设计细项" : "设计蓝图"}`}>
        <p>{query.trim() ? `命中 ${matches.length} 条设计细项 · ` : null}独立证据未核验</p>
        <ul>{(category === "design" ? preview : preview.slice(0, 6)).map(item => <li key={item}>{capabilityDetailText(item)}</li>)}</ul>
        {category !== "design" && preview.length > 6 ? <small>另有 {preview.length - 6} 条命中项，可在全部设计细项中查看。</small> : null}
      </section> : null}
      </>}
    </li>;})}</ul></section></div>
  </div>;

  const runtimeHealth=selected && selected.implementation.runtime_capabilities.length > 0 ? <div className="capability-actions capability-health">
    <Button variant="secondary" data-context-command={capabilityPresentation(selected).group==="future"?undefined:"refresh"} data-context-label="刷新当前健康与权限" onClick={() => void refresh()}>刷新当前健康与权限</Button>
    {message && <StatusBanner tone={failureReason ? "warning" : "info"}>{message}</StatusBanner>}
    {failureReason && <p className="state-reason">{failureReason}</p>}
    {failure && <RawReceiptButton label="能力权限读取失败" payload={failure.origin}/>}
  </div>:null;
  const details = <div className="space-section-region" data-section="details" tabIndex={-1} aria-label="能力详情">{selected ? <article key={selected.atlas.capability_id+":"+(selectedTaskId??"")} aria-label="能力详情" className="capability-detail-layout"
    data-context-surface="capability" data-context-identity={selectedTask?.id??selected.atlas.capability_id}>
    <section className="capability-detail-main" aria-label="能力用途和入口">
    <header className="capability-detail-heading">
      <DetailIcon size={32} strokeWidth={1.65} aria-hidden="true"/>
      <h3 ref={detailsHeading} tabIndex={-1} data-capability-detail-focus="true">{selected.atlas.canonical_name}</h3>
    <p className="capability-detail-purpose">{capabilityPresentation(selected).purpose}</p></header>
    {selectedTask&&<section aria-label="已选能力细项" data-selected-task-id={selectedTask.id}>
      <h4 ref={leafHeading} tabIndex={-1} data-capability-detail-focus="true">{selectedTask.label}</h4>
      <p>{selectedTask.id} · 独立运行资格未核验；下方是所属能力的入口与状态。</p>
      <BusinessContract id={selectedTask.id}/>
    </section>}
    <div className="capability-detail-state"><p>{capabilityPresentation(selected).status} · {capabilityPresentation(selected).form}</p>
    <p className="capability-state-badge">{statusFor(selected)}</p></div>
    <p className="capability-next-step">下一步：{getCapabilityNextStep(selected, Boolean(onOpenPage))}</p>
    <div className="capability-detail-cta">{hasDestination
      ? <Button variant="primary" data-context-command={capabilityPresentation(selected).group==="future"?undefined:"open"} data-context-label="打开已有产品入口" onClick={() => {
          if (backupDestination) backupDestination("workspace");
          else if (pageDestination && onOpenPage) onOpenPage(pageDestination);
          else if (destination) onNavigate(destination);
        }}>
          {selectedTask?"打开所属能力的已有入口":"打开当前产品入口"}
        </Button>
      : <span className="capability-no-entry">当前执行入口尚未提供</span>}
      {hasDestination && destinationLabel && <span className="capability-target">
        <ArrowRight size={16} aria-hidden="true"/>{destinationLabel}
      </span>}
    </div>
    {relatedSurface && onOpenPage ? <details className="capability-existing-surface">
      <summary>现有相关工作面（不是本能力执行入口）</summary>
      <p>{relatedSurface.boundary}</p>
      <Button variant="secondary" onClick={()=>onOpenPage(relatedSurface.page)}>{relatedSurface.label}</Button>
    </details> : null}
    {selected.atlas.capability_id === "CAP-0150" ? <p>完整模型管理尚未接入。<Button disabled={!onOpenPage} disabledReason={!onOpenPage ? "当前无法打开模型设置页面" : undefined} onClick={()=>onSettingsSection ? onSettingsSection("models") : onOpenPage?.("19")}>查看现有模型配置</Button></p> : null}
    <section aria-label="设计细项与独立证据"><details>
      <summary>查看设计细项（{(UI_CAPABILITY_INTENT[selected.atlas.capability_id] ?? []).length}）</summary>
      <p>以下细项尚未逐条核验。</p>
      <ul className="capability-family-leaves">{(UI_CAPABILITY_INTENT[selected.atlas.capability_id] ?? []).map((intent,index) => {
        const id=selected.atlas.capability_id+"#"+(index+1);
        return <li key={id}><details>
          <summary>{capabilityDetailText(intent)}</summary>
          <BusinessContract id={id}/>
        </details></li>;
      })}</ul>
    </details></section>
    {RESEARCH_BOUNDARIES[selected.atlas.capability_id] && <section aria-label="集合与研究实施边界">
      <h4>当前入口提供的范围</h4>
      <p>以下是本地入口范围，安装态、真人验收与来源平台语义资格仍分别核验。</p>
      <ul>{RESEARCH_BOUNDARIES[selected.atlas.capability_id].available.map(item => <li key={item}>{item}</li>)}</ul>
      <h4>待实现或待独立资格验收</h4>
      <ul>{RESEARCH_BOUNDARIES[selected.atlas.capability_id].pending.map(item => <li key={item}>{item} · 未执行</li>)}</ul>
    </section>}
    <details className="capability-template-details"><summary>查看关联的学科模板（{requiring.length}）</summary>
    <h4>使用此能力的模板</h4>
    {requiring.length ? <ul className="capability-directory">{requiring.map((reference) => <li key={`${reference.template_id}:${reference.declared}`}>
      <b>{reference.template_name}</b>
      <small>{capabilityOperationName(reference.declared)} · {templateRequirementStatus[reference.status]}</small>
    </li>)}</ul> : <p>尚无关联模板。</p>}

    {requiring.length ? <Button variant="secondary" onClick={() => onNavigate("library")}>到资料库打开学科模板</Button> : null}
    </details>
    </section>
    <Panel title="权限与来源证据" className="capability-detail-inspector">
      <dl className="capability-qualification-summary">
        <div><dt>核对范围</dt><dd>{selectedTask?"细项及所属能力":"能力族"}</dd></div>
        <div><dt>运行检测项</dt><dd>{selected.implementation.runtime_capabilities.length} 项</dd></div>
        <div><dt>当前权限</dt><dd>{selected.implementation.runtime_capabilities.length?permissionState:"未列检测项"}</dd></div>
        <div><dt>单项资格</dt><dd>{capabilityPresentation(selected).group==="future"?"尚在规划":"需独立验证"}</dd></div>
      </dl>
      {selected.implementation.runtime_capabilities.length === 0 ? <p className="capability-inspector-note">目录未列运行检测项，不据此推定当前运行可用。</p> : null}
    {selected.implementation.runtime_capabilities.length > 0 && <details className="capability-runtime-details">
      <summary>查看各项权限 · {permissionState}</summary>
      <p>在资源与扩展中核对工作区开关和连接状态。启用组件不会代替本次操作的授权。</p>
      <div className="capability-detail-cta">
        {onOpenPage && <Button variant="secondary" onClick={()=>onOpenPage("15")}>接入来源与运行设置</Button>}
        {usesModelSettings && onSettingsSection &&
          <Button variant="secondary" onClick={()=>onSettingsSection("models")}>模型与连接</Button>}
      </div>
      <ul>{selected.implementation.runtime_capabilities.map(capability => {
        const row=live?.get(capability);
        const name=capabilityOperationName(capability);
        return <li key={capability}>{name} · 权限{row?.enabled === true ? "允许" : row?.enabled === false ? "已禁用" : "未知"}
          {row && <RawReceiptButton label={`能力运行详细信息 · ${name}`} category="runtime" payload={row}/>}
        </li>;
      })}</ul>
    </details>}

      {activeTab==="details" ? runtimeHealth : null}
    <details><summary>实现与来源详情</summary>
      <RawReceiptButton label="能力登记与运行声明" payload={{atlas:selected.atlas,implementation:selected.implementation}} />
      <p>相关视图：{selected.atlas.views.join("、")}</p>
      <p>依赖声明：{selected.atlas.dependencies.length ? selected.atlas.dependencies.join("、") : "目录未列依赖"}</p>
      <p>执行前提：{selected.atlas.entry_gate.map(capabilityDetailText).join("；") || "目录未列前提"}</p>
      <p>所需验收证据：{selected.atlas.exit_evidence.map(capabilityDetailText).join("；") || "目录未列证据要求"}</p>
      <p>降级与回退：{selected.atlas.fallbacks.map(capabilityDetailText).join("；") || "目录未列回退"}</p>
      <RawReceiptButton label="设计来源与校验指纹" payload={{source:UI_CAPABILITY_SOURCE,items:UI_CAPABILITY_INTENT[selected.atlas.capability_id]??[]}} />
      <p>{absorption?.sources.length ? "以下复用来源按当前能力登记关联；分类与历史验证分别保留，不代表本轮运行通过。" : "供体映射未建立；不按相似名称推断已吸收关系。"}</p>
      <div>吸收来源分类：{absorption?.label}。{absorption?.sources.length
        ? <ul>{absorption!.sources.map((row) => <li key={`${row.source}/${row.surface_class}`}>{row.source}<p>类别：{SURFACE_CLASS_LABEL[row.surface_class]} · 历史验证层级 {row.verification_tier ?? "未分层"} · 历史可用登记：{row.currently_usable ? "是" : "否"}（不代表当前运行可用） · 跨词汇表分歧 {row.conflicts} 条</p></li>)}</ul>
        : <>候选类别为 {absorption!.classes.map((item) => item.label).join("、")}；尚未登记此能力的复用来源。</>}
      </div>
      <RawReceiptButton label="复用来源登记" payload={absorption} />
      <RawReceiptButton label="模板需求对应记录" payload={requiring} category="runtime" />
      <CapabilityPackageDetails capabilityId={selected.atlas.capability_id} />
    </details>

    </Panel>
  </article> : <EmptyState compact headingLevel={3} icon={Layers} title="尚未选择能力"
    description="先按名称、编号或任务查找能力，再查看来源、可用条件和验证状态。"
    action={<Button variant="primary" data-context-surface="capability-return" data-context-command="open" onClick={returnToCatalog}>返回能力目录</Button>}/>}</div>;

  return <TabsPrimitive.Root orientation="vertical" value={activeTab} onValueChange={changeTab} activationMode="manual"
    onFocusCapture={event=>{
      // A user may already be on "Back" or typing by the time the panel's
      // focus frame runs. The shell's automatic heading focus is transient.
      if(event.target.closest("button,summary,input,textarea,select,a[href],[contenteditable=true]")){
        focusDetails.current=false;
        focusCatalog.current=false;
      }
    }}>
    <PageShell sideglassStage className={activeTab==="details"&&!selected?"capability-detail-awaiting-selection":undefined} label="能力中心" rail={<SecondaryRail title="能力中心" className="tide-section-rail">
      <TabsPrimitive.List className="aaos-rail-list" aria-label="能力目录视图" aria-orientation="vertical">
        <TabsPrimitive.Trigger className="aaos-tab" value="catalog"><Search size={18} aria-hidden/>目录与搜索</TabsPrimitive.Trigger>
        <TabsPrimitive.Trigger className="aaos-tab" value="details"><Layers size={18} aria-hidden/>能力详情</TabsPrimitive.Trigger>
      </TabsPrimitive.List>
      {onOpenPage && <RailBranch label="按任务打开" icon={Workflow}>
        {([["16","导入资料"],["02","查资料与记录"],["05","研究与比较"],["11","练习与复盘"],
          ["07","课程与课件"],["14","纠正 AI 回答"],["22","查任务结果"]] as const).map(([id,label])=>
          <button key={id} type="button" className="aaos-rail-item" onClick={()=>onOpenPage(id)}>{label}</button>)}
      </RailBranch>}
    </SecondaryRail>}>
      <PageHeader sideglassStage sideglassCompact="toolbar" eyebrow="设置" actions={activeTab==="details" ? selected && <Button variant="secondary" onClick={returnToCatalog}>返回能力目录</Button> : parentReturn} title={activeTab==="details" ? "能力详情" : "全部能力与未来蓝图"} meta={activeTab==="catalog" ? <span>{capabilityTasks.reduce((sum,group)=>sum+group.rows.length,0)} 条能力登记 · {FUTURE_SLOTS.length} 项未来规划</span> : undefined} />
      <div className="stitch-capability-space">
        <TabsPrimitive.Content value="catalog" forceMount hidden={activeTab !== "catalog"} tabIndex={activeTab==="catalog" ? 0 : -1}>{catalog}</TabsPrimitive.Content>
        {/* Returning to the same capability keeps expanded read-only evidence. The
            hidden tab cannot take focus; selecting a different capability resets
            its disclosure state via the article key above. */}
        <TabsPrimitive.Content value="details" forceMount hidden={activeTab !== "details"}
          tabIndex={activeTab === "details" ? 0 : -1}>{details}</TabsPrimitive.Content>
      </div>
    </PageShell>
  </TabsPrimitive.Root>;
}

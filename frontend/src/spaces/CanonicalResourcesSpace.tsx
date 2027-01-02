import { FutureHostBoundary, useFutureHostReadBasis, resourceHostObject } from "../components/FutureHostBoundary";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { Cable, GraduationCap, Puzzle, Cpu, PanelsTopLeft, FileCode, Package, Clock3, CircleSlash } from "lucide-react";
import { coreCommand } from "../api/core";
import type { ResourceCatalog, ResourceClass, ResourceEntry, ResourceEvidence } from "../api/generated/resource-catalog";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import { AaosField } from "../design-system/AaosPrimitives";
import { AaosSelect } from "../design-system/AaosSelect";
import { Button, PageHeader, PageShell, SecondaryRail } from "../design-system/shell";
import { SURFACE_CLASS_LABEL } from "../templates/capabilityRequirements";
import { TemplateWorkspace } from "../templates/TemplateWorkspace";
import { T3LifecycleControls } from "../templates/T3LifecycleControls";
import { changeTemplate, readTemplateState, type Definition, type TemplateAction, type TemplateState } from "../templates/templateLifecycle";
import { capabilityHealthLabel, coreFailureReason, jobKindLabel } from "../presentation/labels";
import { capabilityOperationName } from "../presentation/capabilityCenter";
import { readResourceHandshake, readCapabilityDecision, hasConfirmedCapabilitySetting, type CapabilityHandshake as Handshake } from "../api/capabilitySettings";
import { projectResourceReadSlot, workspaceSettingObservation, type ResourceReadSlot } from "../presentation/existingExtensionReadSlot";
import { ExistingResourceReadSlot, WORKSPACE_SETTING_LABEL } from "../components/ExistingExtensionReadSlot";
import { FUTURE_SLOTS } from "../api/generated/future-slot-projection";
import { futureTitles, futurePlanningScope } from "./futurePlanningPresentation";
import "./resources.css";

export { readResourceHandshake, readCapabilityDecision } from "../api/capabilitySettings";
type Read = { state: "not_read" } | { state: "reading" } | { state: "failed"; reason: string; cause: unknown; changed?: string } | { state: "read"; rows: Handshake[] };

const evidenceStateLabel: Record<string,string> = { FORMAT_REFERENCE:"格式说明", HISTORICAL_SOURCE_NOT_CURRENT:"仅有历史记录", LOCK_PINNED:"版本已记录", SOURCE_CONTRACT:"来源要求已记录", UNVERIFIED:"尚未核实", DECLARED_NOT_REQUALIFIED:"已有声明，尚未重新核实", LOCAL_DECLARATION_WITH_OFFICIAL_READBACK:"本机声明已核对", OFFICIAL_READBACK_NOT_EXACT_SNAPSHOT:"已查到公开资料，版本仍待核对", DECLARED_INHERITED:"沿用已有声明", NOT_RUN:"尚未运行核对", INHERITED_ONLY:"仅有历史依据" };
const dispositionLabel: Record<string,string> = { CURRENT_PAGE_SELECTED:"当时选用", FROZEN_NOT_SELECTED:"当时未选用", "REJECT-CORE":"当时不适用", "REVIEW-BLOCK":"当时等待审核" };
const absorptionLabel: Record<string,string> = { ALGORITHM_DONOR:"参考处理方法", CONTRACT_ADAPTER:"通过适配器接入", DIRECT_DEPENDENCY:"作为基础组件", PYTHON_WORKER:"通过文件处理服务接入", REFERENCE_ONLY:"仅供参考", SELF_BUILD_GAP:"功能仍待实现", SIDECAR:"通过独立服务接入", UX_DONOR:"参考交互设计" };
// Concise, real upstream aliases from the existing source register. Raw repo paths,
// package variants and exact historical names remain in the one diagnostic record.
const conciseNames:Readonly<Record<string,string>>={antiword:"antiword",apachetika:"Apache Tika",apscheduler:"APScheduler",azulzulucommunityjre21:"Azul Zulu Community JRE 21",chromium:"Chromium",crawl4ai:"Crawl4AI",fasterwhisper:"faster-whisper",ffmpeg:"FFmpeg",fsrs:"py-fsrs",jiwer:"JiWER",jsonschemaspec:"JSON Schema",kuzu:"Kùzu",langfuse:"Langfuse",litellm:"LiteLLM",loguru:"Loguru",magika:"Magika",markitdown:"MarkItDown",networkx:"NetworkX",openapispecification:"OpenAPI Specification",pdfjs:"PDF.js",prosemirror:"ProseMirror",pymupdf:"PyMuPDF",pytesseracttesseractocr:"Tesseract-OCR",rapidfuzz:"RapidFuzz",rapidocr:"RapidOCR",sherpaonnx:"sherpa-onnx",silerovad:"Silero VAD",sqlitevec:"sqlite-vec",structlog:"structlog",syft:"Syft",tiptap:"Tiptap",trafilatura:"Trafilatura"};
// The immutable source register is only used by P15. Keep it out of the
// default workbench entry chunk; the current workspace read remains separate.
let savedCatalog: ResourceCatalog | undefined;
let catalogLoad: Promise<ResourceCatalog> | undefined;
function loadResourceCatalog(): Promise<ResourceCatalog> {
  if (savedCatalog) return Promise.resolve(savedCatalog);
  if (!catalogLoad) catalogLoad = import("../api/generated/resource-catalog").then(({ RESOURCE_CATALOG }) => {
    savedCatalog = RESOURCE_CATALOG;
    return RESOURCE_CATALOG;
  }).finally(() => { catalogLoad = undefined; });
  return catalogLoad;
}
const RESOURCE_PAGE_SIZE=8;
// Category glyphs are the existing Lucide primitives, not upstream logos or
// indicators of installation, availability, connection, or endorsement.
const resourceClassGlyph:Record<ResourceClass,typeof Puzzle>={
  enableable_plugin:Puzzle,absorbed_algorithm:Cpu,ux_donor:PanelsTopLeft,
  format_spec:FileCode,base_dependency:Package,future_candidate:Clock3,not_adopted:CircleSlash,
};
const resourceFutureSlots=FUTURE_SLOTS.filter(slot=>slot.landing_page==="P15");
const resourceCategoryOptions:readonly {value:ResourceClass|"all";label:string}[]=[{value:"all",label:"全部来源"},...Object.entries(SURFACE_CLASS_LABEL).map(([value,label])=>({value:value as ResourceClass,label}))];
const capabilityName = (capability: string) => capability === "text.extract" ? jobKindLabel(capability) : capabilityOperationName(capability);

const directoryStatusOptions = [
  {value:"all",label:"全部状态"},
  {value:"enabled",label:"开关已确认启用"},
  {value:"disabled",label:"开关已确认禁用"},
  {value:"responsive",label:"开关启用且连接有响应"},
  {value:"unknown",label:"状态待确认"},
  {value:"unregistered",label:"无独立操作入口"},
] as const;
type DirectoryStatusFilter = typeof directoryStatusOptions[number]["value"];
const connectionResponded = (slot:ResourceReadSlot) => slot.state==="observed" && (slot.health==="healthy" || slot.health==="handshake_ready");
function matchesDirectoryStatus(slot:ResourceReadSlot,filter:DirectoryStatusFilter):boolean {
  if(filter==="all")return true;
  if(filter==="unregistered")return slot.state==="unregistered";
  if(filter==="unknown")return slot.state!=="unregistered" && (slot.state!=="observed" || slot.setting==="unknown" || !connectionResponded(slot));
  if(slot.state!=="observed")return false;
  if(filter==="disabled")return slot.setting==="confirmed-disabled";
  if(filter==="enabled")return slot.setting==="confirmed-enabled";
  return slot.setting==="confirmed-enabled" && connectionResponded(slot);
}
function directoryStatusLabel(slot:ResourceReadSlot):string {
  if(slot.state==="unregistered")return "无独立操作入口";
  if(slot.state==="reading")return "正在核对状态";
  if(slot.state==="read-failed")return "读取失败 · 状态待确认";
  if(slot.state!=="observed")return "状态待确认";
  const setting=slot.setting==="confirmed-enabled"?"开关已确认启用":slot.setting==="confirmed-disabled"?"开关已确认禁用":"开关状态未知";
  return setting+" · "+(connectionResponded(slot)?"连接有响应":"连接尚未确认");
}

function resourceTitle(entry: ResourceEntry) {
  switch (entry.stable_key) {
    case "deeptutor": return "练习与教学反馈";
    case "openmaic": return "互动课件与讲解";
    default: return conciseNames[entry.stable_key] || entry.display_names[0] || entry.stable_key;
  }
}

function Evidence({ title, evidence }: { title: string; evidence: ResourceEvidence }) {
  return <section aria-label={title} className="resources-evidence">
    <h5>{title} · {evidenceStateLabel[evidence.state] ?? "尚未核实"}</h5>
    <span>{evidence.source_refs.length ? `${evidence.source_refs.length} 条依据` : "未登记依据"}</span>
    <RawReceiptButton visibleLabel={`查看${title}`} label={`${title}来源与原始登记`} payload={evidence}/>
  </section>;
}

export function CanonicalResourcesSpace({ parentReturn, onOpenDocument, onOpenCapability, onDirtyChange, futureHostActive=false }: {
  futureHostActive?:boolean;
  parentReturn?:import("react").ReactNode;
  onOpenDocument?: (id: string) => void;
  onOpenCapability?: (id: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const futureHost=useFutureHostReadBasis();
  const [catalog,setCatalog] = useState<ResourceCatalog|undefined>(()=>savedCatalog);
  const [catalogFailed,setCatalogFailed] = useState(false);
  const [catalogAttempt,setCatalogAttempt] = useState(0);
  useEffect(()=>{
    if (catalog) return;
    let active=true;
    void loadResourceCatalog().then(value=>{if(active)setCatalog(value);},()=>{if(active)setCatalogFailed(true);});
    return()=>{active=false;};
  },[catalog,catalogAttempt]);
  const [tab, setTab] = useState("resources");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ResourceClass | "all">("all");
  const [statusFilter,setStatusFilter]=useState<DirectoryStatusFilter>("all");
  const [sourcePage,setSourcePage]=useState(0);
  const sourceSearch=useRef<HTMLInputElement>(null);
  const sourceList=useRef<HTMLUListElement>(null);
  const focusAfterPaging=useRef<"first"|"selected"|null>(null);
  const selectedHeading=useRef<HTMLHeadingElement>(null);
  const [selected, setSelected] = useState<ResourceEntry | null>(null);
  const [read, setRead] = useState<Read>({ state: "not_read" });
  const [message, setMessage] = useState("");
  const [changing, setChanging] = useState<string | null>(null);
  const [decisionNotice, setDecisionNotice] = useState<{ failed: false; text: string } | { failed: true; text: string; cause: unknown } | null>(null);
  const writePending = useRef<symbol|null>(null);
  const generation = useRef(0), workspaceEpoch=useRef(0), mounted = useRef(true), templateDirty = useRef(false);
  const restoringRef=useRef(false);
  const [restoring,setRestoring]=useState(false);
  const [workspaceNotice,setWorkspaceNotice]=useState("");
  const actionButtons=useRef(new Map<string,HTMLButtonElement>());
  const owner = useId();
  const callbacks = useRef({ onDirtyChange, onOpenDocument });
  callbacks.current = { onDirtyChange, onOpenDocument };

  const publishDirty=useCallback(()=>{
    const dirty=templateDirty.current||writePending.current!==null;
    callbacks.current.onDirtyChange?.(dirty);
    window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: { owner, dirty } }));
  },[owner]);
  const onTemplateDirty = useCallback((dirty: boolean) => {
    templateDirty.current = dirty;publishDirty();
  }, [publishDirty]);
  const writeCurrent=(token:symbol,scope:number)=>mounted.current&&writePending.current===token&&workspaceEpoch.current===scope&&!restoringRef.current;
  function beginWrite(name:string) {
    const token=Symbol(name);writePending.current=token;setChanging(name);publishDirty();return token;
  }
  function endWrite(token:symbol) {
    if(writePending.current!==token)return;
    writePending.current=null; if(mounted.current){setChanging(null);publishDirty();}
  }
  async function refresh(changed?: string) {
    if(restoringRef.current)return;
    setWorkspaceNotice("");
    const epoch = ++generation.current, hostRead=futureHost.capture();
    setRead({ state: "reading" });
    try {
      const rows = readResourceHandshake(await coreCommand("capabilities_list"));
      if (mounted.current && epoch === generation.current) {
        futureHost.remember(rows,hostRead);setRead({ state: "read", rows });
        return rows;
      }
    } catch (reason) {
      if (mounted.current && epoch === generation.current) setRead({ state: "failed", reason: coreFailureReason(reason) ?? "UNKNOWN", cause: reason, changed });
    }
  }
  async function changeEnabled(row: Handshake) {
    if (writePending.current || restoringRef.current || !hasConfirmedCapabilitySetting(row) || templateDirty.current) return;
    const token=beginWrite(row.capability),scope=workspaceEpoch.current;
    const enabled = !row.enabled;
    ++generation.current;
    setDecisionNotice(null);
    setRead({ state: "reading" });
    let readbackRequested = false;
    try {
      readCapabilityDecision(await coreCommand("capability_set_enabled", { capability: row.capability, enabled }), row.capability, enabled);
      if (!writeCurrent(token,scope)) return;
      readbackRequested = true;
      const rows = await refresh(capabilityName(row.capability));
      if (!writeCurrent(token,scope)||!rows) return;
      const actual = rows.find(item => item.capability === row.capability);
      if (!hasConfirmedCapabilitySetting(actual) || actual.enabled !== enabled) throw new Error("decision readback unavailable");
      setDecisionNotice({ failed: false, text: `${capabilityName(row.capability)}已${enabled ? "启用" : "禁用"}，工作区设置已确认。实际运行与结果质量仍须单独验证。` });
    } catch (cause) {
      if (!writeCurrent(token,scope)) return;
      setDecisionNotice({ failed: true, cause, text: `${capabilityName(row.capability)}的变更未获确认，可能已保存，请先核对当前设置。` });
      if (!readbackRequested) await refresh();
    } finally {endWrite(token);}
  }
  async function changeT3(state:TemplateState,action:TemplateAction,target=state.definition) {
    if(writePending.current||restoringRef.current||templateDirty.current)return;
    const token=beginWrite("template.T3"),scope=workspaceEpoch.current;
    ++generation.current;setDecisionNotice(null);setRead({state:"reading"});let readbackRequested=false;
    try {
      const next=await changeTemplate(state,action,target);
      if(!writeCurrent(token,scope))return;
      readbackRequested=true;const rows=await refresh("学习与实践模板");
      if(!writeCurrent(token,scope)||!rows)return;
      const actual=readTemplateState(rows.find(row=>row.capability==="template.T3"));
      if(actual.state_epoch!==next.state_epoch||actual.definition.version!==next.definition.version||actual.definition.sha256!==next.definition.sha256||actual.installed!==next.installed||actual.enabled!==next.enabled)throw new Error("模板变更读回不一致");
      setDecisionNotice({failed:false,text:`学习与实践模板变更已保存并读回：v${actual.definition.version}，${actual.installed?(actual.enabled?"已启用":"已停用"):"已卸载"}；已有对象保留。`});
    } catch (cause) {
      if(!writeCurrent(token,scope))return;
      setDecisionNotice({failed:true,cause,text:"模板变更未确认或状态已变化；不自动重发，请核对当前读回。"});
      if(!readbackRequested)await refresh();
    } finally {endWrite(token);}
  }
  useEffect(() => {
    mounted.current=true;void refresh();
    // Restore may replace the entire workspace. Its old acknowledgements and
    // readbacks cannot enable controls in the newly active workspace.
    const invalidate=()=>{++workspaceEpoch.current;++generation.current;writePending.current=null;setChanging(null);setDecisionNotice(null);setRead({state:"not_read"});setWorkspaceNotice("工作区已变化，请重新读取当前设置；先前操作不代表当前结果。");publishDirty();};
    const pause=()=>{restoringRef.current=true;setRestoring(true);invalidate();};
    const resume=()=>{restoringRef.current=false;setRestoring(false);};
    window.addEventListener("workspace-invalidated",invalidate);
    window.addEventListener("workspace-restore-start",pause);
    window.addEventListener("workspace-restore-finish",resume);
    return()=>{mounted.current=false;++workspaceEpoch.current;++generation.current;writePending.current=null;onTemplateDirty(false);window.removeEventListener("workspace-invalidated",invalidate);window.removeEventListener("workspace-restore-start",pause);window.removeEventListener("workspace-restore-finish",resume);};
  },[onTemplateDirty,publishDirty]);

  function changeTab(next: string) {
    if (templateDirty.current||writePending.current) { setMessage("有未保存修改或待确认操作；请先保存或检查结果，再切换目录。"); return; }
    setMessage(""); setTab(next);
  }
  const term = query.trim().toLocaleLowerCase();
  const projected = useMemo(()=>(catalog?.entries??[]).map(entry => ({entry,slot:projectResourceReadSlot(entry,read)})),[catalog,read]);
  const visible = useMemo(()=>projected.filter(({entry,slot}) => (category === "all" || entry.surface_class === category)
    && matchesDirectoryStatus(slot,statusFilter)
    && (!term || JSON.stringify({ names: [resourceTitle(entry), ...entry.display_names], key: entry.stable_key, mode: entry.absorption_mode, reason: entry.classification_reason, qualification: entry.qualification.reason, conflicts: entry.original_surface.conflicts }).toLocaleLowerCase().includes(term))),[projected,category,statusFilter,term]);
  const pageCount=Math.max(1,Math.ceil(visible.length/RESOURCE_PAGE_SIZE));
  const currentPage=Math.min(sourcePage,pageCount-1);
  function turnSourcePage(next:number, target:"first"|"selected"="first") {
    focusAfterPaging.current=target;
    setSourcePage(next);
  }
  useLayoutEffect(()=>{
    const target=focusAfterPaging.current;
    if (!target) return;
    focusAfterPaging.current=null;
    const button=sourceList.current?.querySelector<HTMLButtonElement>(target==="selected"?'button[aria-pressed="true"]':"button");
    button?.focus({preventScroll:true});
    button?.scrollIntoView?.({block:"nearest"});
  },[currentPage]);
  const pageRows=visible.slice(currentPage*RESOURCE_PAGE_SIZE,(currentPage+1)*RESOURCE_PAGE_SIZE);
  const selectedIndex=selected?visible.findIndex(({entry})=>entry.stable_key===selected.stable_key):-1;
  function chooseSource(entry:ResourceEntry){if(selected===entry){selectedHeading.current?.scrollIntoView?.({block:"nearest"});selectedHeading.current?.focus({preventScroll:true});}else setSelected(entry);}
  useEffect(()=>{if(!selected||tab!=="resources")return;selectedHeading.current?.scrollIntoView?.({block:"nearest"});selectedHeading.current?.focus({preventScroll:true});},[selected]);
  const connection = selected ? projectResourceReadSlot(selected, read) : null;
  const canLocate=connection?.state==="observed"&&connection.setting!=="unknown"&&!!connection.route&&!restoring&&changing===null;
  const originalConflicts = selected?.original_surface.conflicts;
  const conflicts = Array.isArray(originalConflicts) ? originalConflicts : [];

  const directory = <section className="resource-directory-pane" data-source-selection={selected?"selected":"waiting"} data-business-scroll-owner="resource-directory" tabIndex={0} aria-label="资源目录">
    {catalog ? <><p className="resources-intro">查看 {catalog.entries.length} 项资源来源（不是能力数量）。工作区开关、连接与具体任务授权分别确认。</p>
    <div className="resources-controls" data-context-surface="capability" data-context-identity="resource-filters"><AaosField ref={sourceSearch} label="查找资源" value={query} onChange={event => {setQuery(event.currentTarget.value);setSourcePage(0);}}/>
      <AaosSelect contextCommand="filter" label="来源类别" value={category} options={resourceCategoryOptions} onValueChange={value=>{setCategory(value);setSourcePage(0);}}/>
      <AaosSelect contextCommand="filter" label="状态筛选" value={statusFilter} options={directoryStatusOptions} onValueChange={value=>{setStatusFilter(value);setSourcePage(0);}}/>
    </div>
    <p><span role="status">筛选结果 {visible.length} 项。</span>浏览不会安装、升级、授权或启动组件。</p>
    {!visible.length && <div className="resources-empty">
      <span>没有匹配的来源。可更换关键词或清空筛选。</span>
      <Button onClick={()=>{setQuery("");setCategory("all");setStatusFilter("all");setSourcePage(0);sourceSearch.current?.focus();}}>清空来源筛选</Button>
    </div>}</> : catalogFailed ? <>
      <p role="alert">资源来源目录未能读取；不会显示未核对的来源数量。</p>
      <Button variant="secondary" onClick={()=>{setCatalogFailed(false);setCatalogAttempt(value=>value+1);}}>重新读取资源来源目录</Button>
    </> : <p role="status">正在读取资源来源目录…</p>}
    <div className="stitch-resource-browser resources-directory" data-no-matches={catalog ? !visible.length : undefined}>
      {catalog ? <nav className="resources-by-class" aria-label="按来源类别浏览">
        <h3>来源分类</h3>
        {resourceCategoryOptions.map(option=>{
          const Glyph=option.value==="all"?Cable:resourceClassGlyph[option.value];
          const total=projected.filter(({entry})=>option.value==="all"||entry.surface_class===option.value).length;
          return <button type="button" key={option.value} data-context-surface="capability" data-context-identity={"resource-class-"+option.value}
            data-context-command="filter" data-context-label={"筛选"+option.label}
            aria-pressed={category===option.value} onClick={()=>{setCategory(option.value);setSourcePage(0);}}>
            <Glyph size={17} aria-hidden="true"/><span>{option.label}</span><small>{total}</small>
          </button>;
        })}
        <small>数量按全部登记来源统计。</small>
      </nav> : <div className="resources-by-class" aria-hidden="true"/>}
      <div className="resources-list-pane">{catalog ? <><ul ref={sourceList} className="resources-list" aria-label="来源列表">{pageRows.map(({entry,slot}) => {
        const Glyph=resourceClassGlyph[entry.surface_class];
        return <li key={entry.stable_key} data-resource-key={entry.stable_key} data-context-surface="capability" data-context-identity={entry.stable_key}>
          <button type="button" data-context-command={entry.surface_class==="future_candidate"?undefined:"inspect"} data-context-label="查看来源详情" aria-pressed={selected?.stable_key === entry.stable_key} onClick={() => chooseSource(entry)}>
          <Glyph size={22} className="resource-class-icon" aria-hidden="true" focusable="false"/>
          <span className="resources-row-copy"><strong>{resourceTitle(entry)}</strong><span className="resources-row-meta"><span>{SURFACE_CLASS_LABEL[entry.surface_class]}</span><span className="resource-directory-observation">{directoryStatusLabel(slot)}</span></span></span>
        </button></li>;
      })}</ul>
      {visible.length>RESOURCE_PAGE_SIZE?<div className="resources-pagination" role="group" aria-label="来源分页">
        <Button disabled={currentPage===0} onClick={()=>turnSourcePage(currentPage-1)}>上一页来源</Button>
        <span aria-live="polite">第 {currentPage+1} / {pageCount} 页 · {visible.length} 项</span>
        <Button disabled={currentPage+1>=pageCount} onClick={()=>turnSourcePage(currentPage+1)}>下一页来源</Button>
      </div>:null}</> : null}</div>
      <div className="resources-inspector-stack"><aside aria-label="资源来源详情" className="stitch-resource-details" data-context-surface="capability" data-context-identity={selected?.stable_key??"unselected"}>{!catalog ? <><h3>来源详情</h3><p>来源目录尚未读取。</p></> : selected ? <>
        <h3 ref={selectedHeading} tabIndex={-1}>{resourceTitle(selected)}</h3>
        {selectedIndex<0?<p>已选来源不在当前筛选结果，仍保留其详情。</p>:Math.floor(selectedIndex/RESOURCE_PAGE_SIZE)!==currentPage?<p>已选来源位于第 {Math.floor(selectedIndex/RESOURCE_PAGE_SIZE)+1} 页，详情仍保留。 <Button onClick={()=>turnSourcePage(Math.floor(selectedIndex/RESOURCE_PAGE_SIZE),"selected")}>返回所选来源页</Button></p>:null}
        <p>类别：{SURFACE_CLASS_LABEL[selected.surface_class]} · 历史接入方式：{absorptionLabel[selected.absorption_mode] ?? "待确认"}</p>
        <section aria-label="使用条件"><h4>使用条件</h4>
          <p>许可历史依据：{evidenceStateLabel[selected.qualification.evidence.license.state]??"尚未核实"}。本次任务授权仍需另行确认；历史记录不代表当前可用。</p>
        </section>
        <section aria-label="使用提醒"><p>{conflicts.length?"既有来源记录有分歧，使用前须核对。":"未发现已登记分歧；仍需确认当前使用条件。"}</p></section>
        {connection?<ExistingResourceReadSlot slot={connection} healthLabel={capabilityHealthLabel}/>:null}
        <FutureHostBoundary page="P15" anchor="settings.resourceInspector" active={futureHostActive&&tab==="resources"&&!restoring}
          scope={futureHost.scope} object={resourceHostObject(connection)} objectScope={read.state==="read"?futureHost.scopeOf(read.rows):null}
          workspaceSetting={connection?.setting}/>
        {canLocate?<Button data-context-command={selected.surface_class==="future_candidate"?undefined:"view"} data-context-label="定位此来源的工作区开关" onClick={()=>{const button=actionButtons.current.get(connection!.route!);button?.scrollIntoView?.({block:"nearest"});button?.focus({preventScroll:true});}}>定位此来源的工作区开关</Button>:null}
        <details key={selected.stable_key} className="resources-technical">
          <summary>版本、许可、权限与运行依据</summary>
          <p>登记时选择：{dispositionLabel[selected.qualification.disposition] ?? "当时尚未核实"} · 登记时启用条件：{selected.qualification.activation.state === "FROZEN" ? "当时冻结" : "仅供参考"} · 原始登记冲突 {conflicts.length} 条。</p>
          <p>从下列入口在统一的系统与诊断中核对所选来源登记，浏览不会安装、运行或授权组件。</p>
          <div className="resources-diagnostic-actions">
            <RawReceiptButton visibleLabel="查看来源分类依据" label="资源分类与选择依据详细信息" category="data" payload={{stable_key:selected.stable_key,absorption_mode:selected.absorption_mode,classification_reason:selected.classification_reason,qualification:selected.qualification}}/>
            <RawReceiptButton visibleLabel="查看登记启用条件" label="资源启用条件详细信息" category="data" payload={selected.qualification.activation}/>
            {conflicts.length?<RawReceiptButton visibleLabel="查看来源冲突原记录" label="资源来源冲突详细信息" category="data" payload={conflicts}/>:null}
            <RawReceiptButton visibleLabel="查看完整来源登记" label="完整供体与历史冲突登记" payload={selected}/>
          </div>
          <Evidence title="版本证据" evidence={selected.qualification.evidence.version}/>
          <Evidence title="许可证证据" evidence={selected.qualification.evidence.license}/>
          <Evidence title="权限证据" evidence={selected.qualification.evidence.permissions}/>
          <Evidence title="运行证据" evidence={selected.qualification.evidence.runtime}/>
          <Evidence title="实测资格" evidence={selected.qualification.evidence.qualification}/>
        </details>
      </> : <><h3>选择一项来源</h3><p>查看所选来源的接入条件、连接状态与使用限制。不选择也可继续浏览或使用现有工作区设置。</p></>}</aside>
    <section aria-label="工作区能力设置与连接" data-context-surface="settings" data-context-identity="workspace-capabilities"><h3>工作区能力设置与连接</h3>
      <Button variant="secondary" data-context-command="refresh" data-context-label="刷新工作区能力设置"
        data-context-reason={restoring?"正在恢复工作区":changing!==null?"正在更新工作区设置":undefined}
        disabled={changing !== null||restoring} onClick={() => { setDecisionNotice(null); void refresh(); }}>刷新工作区能力设置</Button>
      {restoring?<p role="status">工作区正在恢复，暂停读取和变更设置。</p>:workspaceNotice?<p role="status">{workspaceNotice}</p>:null}
      <p>开关只影响当前工作区，不安装组件或更改模型、服务设置。禁用后，已启动的任务仍会继续。</p>
      {changing ? <p role="status">正在更新 {changing === "template.T3" ? "学习与实践模板" : capabilityName(changing)}，等待保存结果…</p> : null}
      {decisionNotice ? <>
        <p role={decisionNotice.failed ? "alert" : "status"}>{decisionNotice.text}</p>
        {decisionNotice.failed ? <RawReceiptButton visibleLabel="查看变更未确认详情" label="能力变更未确认" payload={decisionNotice.cause}/> : null}
      </> : null}
      {read.state === "reading" ? <p role="status">正在核对工作区能力…</p> : read.state === "failed" ? <p role="alert">{read.changed ? `${read.changed}的变更未获确认，可能已保存，请刷新工作区能力设置。` : "无法确认工作区能力设置与连接，请刷新工作区能力设置。"}</p> : read.state === "not_read" ? <p>本次尚未检查。</p> : <>
        {read.rows.length ? <p>已读取 {read.rows.length} 项能力状态；具体任务权限与运行结果仍需确认。</p> : null}
        {read.rows.length ? <ul>{read.rows.map(row => <li key={row.capability}>{row.capability==="template.T3"?<T3LifecycleControls row={row} disabled={changing!==null||templateDirty.current||restoring} onChange={(state:TemplateState,action:TemplateAction,target?:Definition)=>void changeT3(state,action,target)}/>:<>{capabilityName(row.capability)} · {WORKSPACE_SETTING_LABEL[workspaceSettingObservation(row)]} · 连接状态 {capabilityHealthLabel(row.health)} {hasConfirmedCapabilitySetting(row) ? <Button ref={node=>{if(node)actionButtons.current.set(row.capability,node);else actionButtons.current.delete(row.capability);}} variant="secondary" disabled={changing !== null||restoring} aria-label={`${row.enabled === false ? "启用" : "禁用"}${capabilityName(row.capability)}`} onClick={() => void changeEnabled(row)}>{row.enabled === false ? "启用" : "禁用"}</Button> : <span> · 执行设置未确认，无法变更</span>}</>}</li>)}</ul> : <p>当前没有返回可确认的能力设置，可刷新重新核对。</p>}
      </>}
      <RawReceiptButton visibleLabel="查看运行详情" label="能力运行详细信息"
        failure={read.state === "failed" ? read.cause : undefined}
        payload={read.state === "failed" ? { state: read.state, reason: read.reason } : read}/>
    </section>
    <details className="resources-technical resources-future"><summary>尚未接入的扩展计划（{resourceFutureSlots.length} 项）</summary>
      <p>这些只读规划属于既有能力目录；没有可运行的扩展对象。未接入、未确认安装、未启用、未授权，不提供执行操作。</p>
      <ul>{resourceFutureSlots.map(slot=><li key={slot.id} data-planned-slot={slot.id}><h4>{futureTitles[slot.id]}</h4><p>规划范围：{futurePlanningScope(slot.id)}</p><p>规划承载位置：{slot.container}</p><p>适用对象：{slot.object_context}</p><small>接入后仍须确认版本、许可、权限、实际结果和停用方式；当前不可运行。</small></li>)}</ul>
    </details>
    {catalog ? <details className="resources-technical"><summary>资源目录登记与启用规则</summary>
      <p>历史登记 {catalog.entries.length} 项来源，原始登记冲突 {String(catalog.crosswalk_metadata.conflict_count)} 条。查看原始登记以核对记录版本与冲突依据。</p>
      <RawReceiptButton visibleLabel="查看目录原始登记" label="资源来源与启用规则详情" payload={{ sources: catalog.sources, original: catalog.crosswalk_metadata, overlay: catalog.qualification_metadata, freeze: catalog.freeze_register }}/>
    </details> : null}
    </div></div>
  </section>;
  return <TabsPrimitive.Root orientation="vertical" value={tab} onValueChange={changeTab} activationMode="manual">
    <PageShell sideglassStage label="资源与扩展内容" rail={<SecondaryRail title="资源与扩展" className="tide-section-rail">
      <TabsPrimitive.List className="aaos-rail-list" aria-label="资源与模板工作区" aria-orientation="vertical">
        <TabsPrimitive.Trigger className="aaos-tab" value="templates"><GraduationCap size={18} aria-hidden/>学科模板</TabsPrimitive.Trigger>
        <TabsPrimitive.Trigger className="aaos-tab" value="resources"><Cable size={18} aria-hidden/>接入来源与运行设置</TabsPrimitive.Trigger>
      </TabsPrimitive.List>
    </SecondaryRail>}>
      <PageHeader sideglassStage sideglassCompact="toolbar" eyebrow="设置" title="资源与扩展" actions={parentReturn} />
      <div className="stitch-resources">
        <TabsPrimitive.Content value="templates"><div className="template-launcher"><TemplateWorkspace resourceOverview onOpen={id => {
          if (callbacks.current.onOpenDocument) callbacks.current.onOpenDocument(id);
          else setMessage("当前宿主未提供文档阅读入口；已保存模板仍保留。");
        }} onOpenCapability={onOpenCapability} onDirtyChange={onTemplateDirty}/></div></TabsPrimitive.Content>
        <TabsPrimitive.Content value="resources">{directory}</TabsPrimitive.Content>
      </div>
      {message ? <p role="status">{message}</p> : null}
    </PageShell>
  </TabsPrimitive.Root>;
}

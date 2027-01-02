import { currentSettingsLabel } from "../presentation/settingsLabels";
import {AaosSelect} from "../design-system/AaosSelect";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeftRight, BookOpen, ChevronRight, ClipboardList, Clock3, GitBranch, FileStack, FlaskConical, House, Layers, MapPin, Search, Settings, Sparkles, Users, type LucideIcon } from "lucide-react";
import { CAPABILITY_CATALOG, type CapabilityCatalogEntry } from "../api/generated/capability-catalog";
import { businessPositionFor, capabilityPlacementFor } from "../api/generated/capability-placement";
import { futureSlotFor } from "../api/generated/future-slot-projection";
import { capabilityDetailText } from "../presentation/capabilityCenter";
import { UI_CAPABILITY_INTENT } from "../presentation/uiCapabilityIntent";
import { findUiPage } from "../presentation/uiPages";
import type { SettingsSection } from "./StitchSettingsSpace";
import { directionTasks, taskGroups } from "./capabilityTaskGroups";
import { futureTitles, futurePlanningScope } from "./futurePlanningPresentation";
import { compatibilityHistoryLabel, compatibilityHistoryNote, compatibilityDirectionAliases } from "./CompatibilityDirectionDirectory";

export type ExchangeSection = "sources" | "teaching" | "export";
type SettingsLink = {
  onOpenExchangeSection?: (section: ExchangeSection) => void;
  onSettingsSection?: (section:SettingsSection) => void;
  onOpenQualification?: (directionId?:string) => void;
};
// The glyph describes the authored area/source; it is not execution evidence.
const areaGlyphs: Readonly<Record<string,LucideIcon>> = {
  "工作台":House, "资料库":FileStack, "学习库":BookOpen, "研究库":FlaskConical,
  "AI库":Sparkles, "协作":Users, "设置":Settings,
};
const sourceGlyphs: Readonly<Record<string,LucideIcon>> = {
  "原始能力":Layers, "页面职责":ClipboardList, "未来扩展":Clock3, "平台特色":FileStack,
  "蓝图交叉项":Layers, "调研补充":Search, "教学情境":BookOpen, "兼容方向":ArrowLeftRight,
};
const placementSettings: Readonly<Partial<Record<string, SettingsSection>>> = {
  "通用与外观": "general", "模型与匹配": "models", "模型与连接": "models", "资料处理与连接": "materials",
  "扩展与插件": "extensions", "数据与备份": "workspace", "隐私与权限": "privacy", "系统与诊断": "diagnostics",
};

/** The same read-only contract is available from a search result and its
 * family detail. It never probes permissions or starts an operation. */
export function BusinessContract({id}:{id:string}) {
  const position=businessPositionFor(id);
  if (!position) return null;
  return <dl className="capability-business-contract" data-contract-id={id}>
    <div><dt>业务位置</dt><dd>{position.businessOwner} / {currentSettingsLabel(position.secondary)} / {position.host}</dd></div>
    <div><dt>可用范围</dt><dd>{position.status}</dd></div>
    <div><dt>业务对象</dt><dd>{position.object}</dd></div>
    <div><dt>来源与固定版本</dt><dd>{position.version}</dd></div>
    <div><dt>输入</dt><dd>{position.input}</dd></div>
    <div><dt>输出</dt><dd>{position.output}</dd></div>
    <div><dt>权限范围</dt><dd>{position.permission}</dd></div>
    <div><dt>失败与回退</dt><dd>{position.fallback}</dd></div>
  </dl>;
}


// A search can leave the matching disclosure just above the fold. Bring
// the row into its own results pane without moving the workspace or focus.
function revealConditions(details:HTMLDetailsElement) {
  const list=details.closest<HTMLElement>(".stitch-capability-results");
  const row=details.closest<HTMLElement>("[data-task-id]");
  if(!details.open || !list || !row || !list.clientHeight)return;
  const item=row.getBoundingClientRect();
  const target=item.height<=list.clientHeight ? item : details.getBoundingClientRect();
  const inset=Math.max(0,Math.min(6,(list.clientHeight-target.height)/2));
  const top=list.getBoundingClientRect().top+list.clientTop+inset;
  if(target.bottom>top+list.clientHeight-2*inset || target.top<top)list.scrollTop+=target.top-top;
}

// This only describes the published location of a design item. Opening a
// related surface must go through the existing guarded navigation callbacks.
function PlacementDisclosure({id, rowPageId, groupPageId, groupSection, onOpenPage, onSettingsSection}: SettingsLink & {
  id:string; rowPageId?:string; groupPageId?:string; groupSection?:SettingsSection;
  onOpenPage?: (id:string) => void;
}) {
  const placement = capabilityPlacementFor(id);
  const position = businessPositionFor(id);
  const future = futureSlotFor(id);
  if (!placement || !position) return <details className="org-entry-placement"><summary>位置与使用条件</summary>
    <p>未登记具体位置；本项运行资格仍未知。</p></details>;
  const target = /^P\d{2}$/.test(position.page) ? findUiPage(position.page.slice(1)) : undefined;
  const section = target?.id === "19" ? placementSettings[position.secondary] : undefined;
  const settingsAction = section && onSettingsSection && target?.implemented && rowPageId !== target.id && section !== groupSection;
  const pageAction = !settingsAction && onOpenPage && target?.implemented && !["17","18"].includes(target.id) &&
    target.id !== groupPageId && target.id !== rowPageId;
  const state = placement.recommendedDisplayState
    .replace("能力族声明 core_native", "所属能力声明：核心实现")
    .replace("能力族声明 worker_backed", "所属能力声明：工作器接入");
  const location=`${position.businessOwner} / ${currentSettingsLabel(position.secondary)} / ${position.host}`;
  return <details className="org-entry-placement" data-planned-slot={future?.id}
    onToggle={event=>revealConditions(event.currentTarget)}
    onKeyDown={event=>{
      if(!event.currentTarget.open || event.defaultPrevented || event.key!=="Escape" || event.repeat ||
        event.nativeEvent.isComposing || event.nativeEvent.keyCode===229)return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.open=false;
      event.currentTarget.querySelector("summary")?.focus();
    }}>
    <summary>位置与使用条件 <span className="org-placement-preview" data-placement-summary aria-hidden="true"><MapPin size={15} aria-hidden="true"/><span>{location}</span></span></summary>
    <BusinessContract id={id}/>
      {future && <dl><div><dt>规划范围</dt><dd>{futurePlanningScope(future.id)}</dd></div><div><dt>计划承载位置</dt><dd>{future.container}</dd></div>
        <div><dt>对应对象</dt><dd>{future.object_context}</dd></div></dl>}
    <details className="org-registration"><summary>原登记与使用前提</summary>
    <dl>
      <div><dt><ClipboardList size={15} aria-hidden="true"/>对应操作情境</dt><dd>{placement.displayContext}</dd></div>
      <div><dt>登记状态</dt><dd>{state}</dd></div>
      <div><dt><Layers size={15} aria-hidden="true"/>使用前提</dt><dd>{placement.prerequisites}</dd></div>
      <div><dt>未取得资格时</dt><dd>{placement.ifUnavailable}</dd></div>
    </dl>
    </details>
    {future
      ? <p className="org-future-status">计划位置已确定，接入、授权和运行验收完成后才提供操作入口。</p>
      : <p>目录只说明使用位置，不代表本项已接入、已授权或已独立通过运行验收。</p>}
    {settingsAction
      ? <button type="button" onClick={()=>section && onSettingsSection?.(section)}>前往关联设置 · {currentSettingsLabel(position.secondary)}</button>
      : pageAction && target && <button type="button" onClick={()=>onOpenPage?.(target.id)}>前往关联页面 · {target.label}</button>}
  </details>;
}


const notes: Record<string,string> = {
  "原始能力": "查看所属能力的使用条件，具体操作需单独核对。",
  "页面职责": "保留原页面入口，具体功能以打开的页面为准。",
  "未来扩展": "完整扩展尚未接入，可先使用相关页面的已有功能。",
  "平台特色": "平台特色需单独验证，保留原件后再尝试交换。",
  "蓝图交叉项": "设计参考，未提供独立执行入口。",
  "调研补充": "调研建议，尚未确认可用范围。",
  "教学情境": "需核对具体课件的内容和播放器支持。",
};

// Keep discovery metadata separate from the formal runtime catalog and permissions.
export const authoredTasks = taskGroups.map(({ area, step, relatedPage, items }) => {
  const displayStep = area === "学习库" && step === "备课与课程生成" && relatedPage === "07" ? "学习素材与课程内容" : currentSettingsLabel(step);
  const authored = items.map(([id, source, title]) => ({ id, source, title, state: "" }));
  if (step === "知识库兼容性") authored.push(...directionTasks);
  const rows = authored.map(({ id, title, source, state }) => {
    const [family, position] = id.split("#");
    const capability = CAPABILITY_CATALOG.entries.find(item => item.atlas.capability_id === family);
    const page = source === "页面职责" ? findUiPage(id.slice(3)) : undefined;
    const original = title || UI_CAPABILITY_INTENT[family]?.[Number(position) - 1] || id;
    const future = futureSlotFor(id);
    const label = future ? futureTitles[future.id] : capability ? capabilityDetailText(original) : original;
    const aliases = step === "模型与匹配" ? "模型与连接 LM Studio Ollama" : "";
    const placement=capabilityPlacementFor(id);
    const business = businessPositionFor(id);
    const search = [id, original, label, source, area, step, displayStep, aliases, capability?.atlas.canonical_name,
      business?.businessOwner,business?.secondary,business?.host,business?.object,business?.page,
      future?.container, future?.object_context, future?.display_context,
      placement?.navigationPrimary, placement?.navigationSecondary, placement?.displayContext, placement?.landingPage,
      page?.label, page && "PAGE-" + page.id, source === "兼容方向" ? state + " " + compatibilityHistoryLabel(state) + " " + compatibilityDirectionAliases(id) : ""].join(" ").toLowerCase();
    const note = id === "F09" ? "历史合成单摆计算已有限验证；研究页中的同版操作闭环尚未验证。完整仿真扩展仍为规划。" : source !== "兼容方向" ? notes[source] : compatibilityHistoryNote(state);
    return { id, label, source, search, capability, page, note, state, business };
  });
  return { area, step, displayStep, relatedPage, rows };
});
// Keep historical task names as search aliases only. A branch links to a
// page when all matching rows share it. Mixed branches route per object.
type TaskRow = typeof authoredTasks[number]["rows"][number];
type BusinessGroup = { area:string; step:string; displayStep:string; rows:TaskRow[] };
function groupByBusiness() {
  const groups=new Map<string,BusinessGroup>();
  for(const authored of authoredTasks) for(const row of authored.rows){
    const area=row.business?.businessOwner ?? authored.area;
    const step=row.business?.secondary ?? authored.displayStep;
    // Interoperability has 185 independent directions and its own evidence.
    const displayStep=row.source==="兼容方向" ? "知识库兼容性" : currentSettingsLabel(step);
    const key=area+"/"+displayStep;
    const group=groups.get(key) ?? {area,step,displayStep,rows:[] as TaskRow[]};
    group.rows.push(row);
    groups.set(key,group);
  }
  return [...groups.values()];
}
export const capabilityTasks=groupByBusiness();
const areas = ["工作台","资料库","学习库","研究库","AI库","协作","设置"];
const sources = [...new Set(capabilityTasks.flatMap(group => group.rows.map(row => row.source)))];

const ids = new Set(capabilityTasks.flatMap(group => group.rows.map(row => row.id.toLowerCase())));
// A known explicit ID selects the exact registered row, never another row
// that only mentions its prefix or cross-reference. Multiple explicit IDs
// select that set; ordinary words remain conjunctive across the merged text.
function taskMatches(row:{id:string;search:string},words:readonly string[]) {
  const explicit=words.filter(word=>ids.has(word));
  return (!explicit.length||explicit.includes(row.id.toLowerCase()))
    && words.every(word=>ids.has(word)||row.search.includes(word));
}
export function countFutureMatches(query: string) {
  const term=query.toLowerCase().trim();
  const exact=ids.has(term);
  const words=term.split(/\s+/).filter(Boolean);
  return capabilityTasks.reduce((n,group)=>n+group.rows.filter(row=>row.source==="未来扩展" &&
    (exact ? row.id.toLowerCase()===term : taskMatches(row,words))).length,0);
}

// These are filters over published scope, never a runtime qualification.
const positionBands = [
  {key:"all",title:"全部位置"},
  {key:"page",title:"历史页面验证"},
  {key:"limited",title:"已登记或部分支持"},
  {key:"pending",title:"未接入或未执行"},
  {key:"future",title:"未来预留"},
] as const;
type PositionBand=typeof positionBands[number]["key"];
function positionBand(row:TaskRow):PositionBand|"unknown" {
  switch(row.business?.status) {
    case "历史页面验证，仅限原范围":return "page";
    case "能力族有登记，具体操作待核":
    case "部分支持，限登记版本与样本":return "limited";
    case "平台参考，未接入":
    case "方向已登记，未执行":
    case "设计参考，未接入":
    case "调研登记，未接入":
    case "未实现":return "pending";
    case "未来规划，未接入":return "future";
    default:return "unknown";
  }
}

function PositionOverview({rows,onDetails}:{
  rows:TaskRow[]; onDetails:(entry:CapabilityCatalogEntry,opener:HTMLElement,taskId?:string)=>void;
}) {
  const [page,setPage]=useState(0);
  const [opened,setOpened]=useState("");
  const list=useRef<HTMLDivElement>(null);
  const size=8;
  const last=Math.ceil(rows.length/size);
  useLayoutEffect(()=>{
    if(!list.current?.contains(document.activeElement))return;
    const first=list.current.querySelector<HTMLButtonElement>("[aria-expanded]");
    first?.focus({preventScroll:true});
    first?.scrollIntoView?.({block:"nearest"});
  },[page]);
  function turn(delta:number){setOpened("");setPage(value=>value+delta);}
  return <div ref={list} className="capability-positions">
    <div className="capability-position-labels" aria-hidden="true"><span>能力与位置</span><span>所属区域</span><span>来源</span><span>登记状态</span><span>详情</span></div>
    {rows.slice(page*size,(page+1)*size).map(row=>{
      const expanded=opened===row.id,planned=row.source==="未来扩展",future=futureSlotFor(row.id);
      return <div key={row.id} className="capability-position" data-position={row.id}
        data-context-surface="capability" data-context-identity={row.id}>
        <div className="capability-position-line">
          <span><strong>{row.label}</strong><small>{row.id}</small></span>
          <span>{row.business?.businessOwner}<small>{currentSettingsLabel(row.business?.secondary??"")}</small></span>
          <span>{row.source}</span>
          <span data-position-band={positionBand(row)}>{row.business?.status??"状态未知"}</span>
          <button type="button" aria-expanded={expanded} aria-label={(expanded?"收起位置 · ":"查看位置 · ")+row.label}
            data-context-command={planned?undefined:"inspect"} data-context-label={expanded?"收起登记位置":"查看登记位置"}
            onClick={()=>setOpened(expanded?"":row.id)}>{expanded?"收起":"查看"}</button>
        </div>
        {expanded&&<div className="capability-position-facts">
          <BusinessContract id={row.id}/>
          {future&&<p>{futurePlanningScope(future.id)} · 完整扩展暂不可用。</p>}
          {!planned&&row.capability&&<button type="button" data-context-command="details" data-context-label="查看所属能力"
            onClick={event=>{if(row.capability)onDetails(row.capability,event.currentTarget,row.id);}}>查看所属能力</button>}
        </div>}
      </div>;
    })}
    {last>1&&<div className="org-pages">
      <button type="button" disabled={page===0} onClick={()=>turn(-1)}>上一页位置</button>
      <span aria-live="polite">{page+1} / {last} · 共 {rows.length} 项</span>
      <button type="button" disabled={page+1===last} onClick={()=>turn(1)}>下一页位置</button>
    </div>}
  </div>;
}

export function CapabilityTaskIndex({ linkedId, query, onOpenPage, onDetails, onSettingsSection, onOpenQualification, onOpenExchangeSection, fixedSource, onDiscoveryFilterChange }: SettingsLink & {
  fixedSource?: "未来扩展";
  onDiscoveryFilterChange?: () => void;
  linkedId?: string;
  query: string; onOpenPage?: (id:string) => void; onDetails: (entry:CapabilityCatalogEntry, opener:HTMLElement, taskId?:string) => void;
}) {
  const [selectedSource, setSource] = useState("");
  const source = fixedSource ?? selectedSource;
  const [scope,setScope]=useState<PositionBand>("all");
  const [selection,setSelection] = useState({area:"",query:""});
  const root = useRef<HTMLElement>(null);
  const focused = useRef(false);
  useEffect(() => {
    if (!linkedId || query !== linkedId || focused.current) return;
    const frame = requestAnimationFrame(() => {
      const row = root.current?.querySelector<HTMLElement>("[data-task-id]");
      if (row?.dataset.taskId !== linkedId || row.closest("[hidden],[inert],[aria-hidden=true]") ||
          document.querySelector("dialog[open],[role=dialog][aria-modal=true]")) return;
      row.focus({preventScroll:true});
      row.scrollIntoView?.({block:"center", inline:"nearest", behavior:"instant"});
      focused.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [linkedId, query]);
  const term = query.toLowerCase().trim();
  const exact = ids.has(term);
  const words = term.split(/\s+/).filter(Boolean);
  const band=!term&&!fixedSource?scope:"all";
  const original = capabilityTasks.map(group => ({ ...group, rows: group.rows.filter(row =>
    (!source || source === row.source) && (exact ? row.id.toLowerCase() === term : taskMatches(row,words))) }));
  const groups=band==="all"?original:original.map(group=>({...group,rows:group.rows.filter(row=>positionBand(row)===band)}));
  const positions=original.flatMap(group=>group.rows);
  const count = (zone:string) => groups.reduce((n, group) => n + (zone === group.area ? group.rows.length : 0), 0);
  const matched = areas.filter(zone => count(zone));
  // A software query can also match unrelated family/feature rows in other areas.
  // Surface the real directional group first, but respect an explicit area choice for this exact query.
  const directionCount = groups.reduce((n,group)=>n+group.rows.filter(row=>row.source==="兼容方向").length,0);
  const directionArea = term && directionCount ? groups.find(group=>group.rows.some(row=>row.source==="兼容方向"))?.area : undefined;
  const area = selection.query===query ? selection.area : "";
  const current = matched.includes(area) ? area : directionArea ?? (matched.length === 1 || (fixedSource && !term) ? matched[0] ?? "" : "");
  const branches = groups.filter(group => group.area === current && group.rows.length);
  function collapseArea() {
    root.current?.querySelector<HTMLButtonElement>('.org-area-card[aria-pressed="true"]')?.focus();
    setSelection({area:"",query});
  }
  return <section ref={root} className="task-index" aria-label="按区域与环节查找">
    {!term&&!fixedSource&&<div className="capability-position-filters" role="group" aria-label="按登记状态筛选">
      {positionBands.map(({key,title})=>{
        const total=key==="all"?positions.length:positions.filter(row=>positionBand(row)===key).length;
        return <button type="button" key={key} aria-pressed={band===key} disabled={!total}
          data-context-surface="capability" data-context-identity={"positions-"+key} data-context-command="filter" data-context-label={"筛选"+title}
          onClick={()=>{setScope(key);setSelection({area:"",query});onDiscoveryFilterChange?.();}}>
          <strong>{total}</strong><span>{title}</span>
        </button>;
      })}
    </div>}
    <div className="org-toolbar" data-context-surface="capability" data-context-identity="position-source">
      <strong>{fixedSource ? "按业务区域查看计划位置" : "按区域与环节查找"}</strong>
      {fixedSource ? <small role="status">{groups.reduce((total, group) => total + group.rows.length, 0)} 条未来扩展 · 完整接入待实现</small> : <AaosSelect contextCommand="filter" label="按来源筛选" showLabel={false} value={source}
        options={[{value:"",label:"全部来源"},...sources.map(name=>({value:name,label:name}))]}
        onValueChange={next=>{if(next!==source)onDiscoveryFilterChange?.();setSource(next);setScope("all");setSelection({area:"",query});}}/>}
    </div>
    {term && directionCount>0 && <p role="status">命中 {directionCount} 条兼容方向 · 历史记录，不等于当前运行资格。</p>}
    {term && directionCount>0 && <p className="org-area-context">下列区域计数含所有匹配来源；上方单独统计兼容方向。</p>}
    <div className="org-areas">
      {matched.map(zone => {
        const AreaGlyph=areaGlyphs[zone] ?? Layers,total=count(zone);
        return <button key={zone} type="button" className="org-area-card" data-context-surface="capability" data-context-identity={zone}
          data-context-command="filter" data-context-label={"按"+zone+"筛选"} aria-pressed={zone === current}
          aria-label={`${zone} · ${total}`} onClick={() => setSelection({area:zone,query})}>
          <span className="org-area-glyph" aria-hidden="true"><AreaGlyph size={24} strokeWidth={1.7}/></span>
          <span className="org-area-copy"><strong>{zone}</strong><small>{total} 条目录项</small></span>
        </button>;
      })}
    </div>
    {!current&&!term&&!fixedSource&&matched.length>0&&<PositionOverview key={source+"/"+band}
      rows={groups.flatMap(group=>group.rows)} onDetails={onDetails}/>}
    {!matched.length && <p>{fixedSource ? "没有匹配的计划位置，可清空搜索查看全部。" : "此来源下没有匹配项，可切换来源或清空搜索。"}</p>}
    {current && <div className="org-branch">
      <div className="org-branch-root">
        <GitBranch size={18} aria-hidden="true"/>
        <strong>{current} · {branches.length} 个环节</strong>
        <span>{count(current)} 条{fixedSource ? "规划" : "登记"}</span>
        {!directionArea && !fixedSource && matched.length > 1 &&
          <button type="button" onClick={collapseArea}>收起环节</button>}
      </div>
      <div className="org-branches">{branches.map(group =>
        <TaskStep key={[current,group.displayStep,source,query,band].join("/")} group={group} onOpenExchangeSection={onOpenExchangeSection} onOpenQualification={onOpenQualification} onSettingsSection={onSettingsSection} onOpenPage={onOpenPage} onDetails={onDetails}
          showIdentity={exact} expand={!!words.length && (count(current) <= 6 || group.rows.some(row=>row.source==="兼容方向"))}/>)}
      </div>
    </div>}
  </section>;
}

function TaskStep({ group, onOpenPage, onDetails, expand, showIdentity, onSettingsSection, onOpenQualification, onOpenExchangeSection }: SettingsLink & {
  group: typeof capabilityTasks[number]; onOpenPage?: (id:string) => void;
  onDetails: (entry:CapabilityCatalogEntry, opener:HTMLElement, taskId?:string) => void; expand:boolean;showIdentity:boolean;
}) {
  const [pageIndex, setPageIndex] = useState(0);
  const step=useRef<HTMLDetailsElement>(null);
  const pageRequested=useRef(false);
  function turnPage(next:number) {
    pageRequested.current=true;
    setPageIndex(next);
  }
  // Link navigation owns the initial focus. Only move it on explicit paging.
  useLayoutEffect(()=>{
    if (!pageRequested.current) return;
    pageRequested.current=false;
    const first=step.current?.querySelector<HTMLElement>("[data-task-id]");
    first?.focus({preventScroll:true});
    first?.scrollIntoView?.({block:"nearest"});
  },[pageIndex]);
  const size = 6;
  const pages=new Set(group.rows.map(row=>row.business?.page));
  const common=pages.size===1 ? group.rows[0]?.business?.page : undefined;
  const page=common?.match(/^P[0-9]{2}$/) ? findUiPage(common.slice(1)) : undefined;
  const setting=page?.id==="19" ? placementSettings[group.step] : undefined;
  const location=setting ? currentSettingsLabel(group.step) : page?.label;
  const directions=page?.id==="16" && group.rows.every(row=>row.source==="兼容方向");
  const hosts=page?.id==="16" && !directions ? group.rows.map(row=>row.business?.host ?? "") : [];
  const exchangeSections=([
    ["sources","原件与转换"], ["export","文档导出"], ["teaching","人工教学交换"],
  ] as const).filter(([,label])=>hosts.some(host=>host.startsWith(label)));
  const qualification=hosts.some(host=>host.startsWith("互通资格"));
  return <details ref={step} className="org-step" open={expand}>
    <summary>
      <ChevronRight size={16} aria-hidden="true"/>
      {group.displayStep} · {group.rows.length}
      {location && location!==group.displayStep && <small className="org-step-link"><MapPin size={14} aria-hidden="true"/>{location}</small>}
    </summary>
    {group.area === "协作" && <p>从左侧导航「协作」查看本机交接与固定引用。跨端同步和外部审阅尚未接入。</p>}
    {setting && onSettingsSection
      ? <button type="button" onClick={() => onSettingsSection(setting)}>相关页面 · {currentSettingsLabel(group.step)}</button>
      : directions && onOpenQualification ? null
      : (exchangeSections.length > 0 && onOpenExchangeSection) || (qualification && onOpenQualification) ? <>
        {onOpenExchangeSection && exchangeSections.map(([section,label])=>
          <button key={section} type="button" onClick={()=>onOpenExchangeSection(section)}>相关页面 · {label}</button>)}
        {qualification && onOpenQualification && <button type="button" onClick={()=>onOpenQualification()}>查看互通资格</button>}
      </>
      : onOpenPage && page?.implemented && !["17","18"].includes(page.id) &&
      <button type="button" onClick={() => onOpenPage(page.id)}>相关页面 · {page.label}</button>}
    {group.rows.slice(size*pageIndex,size*(pageIndex+1)).map(({ id, label, source, note, capability, page: rowPage, state }) => {
      const SourceGlyph=sourceGlyphs[source] ?? Layers;
      const placement=businessPositionFor(id);
      const rowSettingsSection=rowPage?.id==="19"&&placement?.page==="P19"?placementSettings[placement.secondary]:undefined;
      return <div key={id} tabIndex={-1} className="org-entry" data-context-surface="capability" data-context-identity={id} data-task-id={id} data-future-slot={source === "未来扩展" ? id : undefined} data-direction-state={source === "兼容方向" ? state : undefined}>
        <div><strong className="org-entry-title"><SourceGlyph size={18} strokeWidth={1.8} aria-hidden="true"/><span>{label}</span></strong><small className={source === "兼容方向" ? "org-direction-id" : undefined}>{source}{showIdentity ? ` · ${id}` : ""}</small>{source === "兼容方向" && <small className="org-direction-state">{compatibilityHistoryLabel(state)}</small>}<p className={source === "兼容方向" ? "org-direction-note" : undefined}>{note}</p>
          <PlacementDisclosure id={id} rowPageId={rowPage?.id} groupPageId={page?.id} groupSection={onSettingsSection ? setting : undefined}
            onOpenPage={onOpenPage} onSettingsSection={onSettingsSection}/></div>
        {source==="兼容方向" && onOpenQualification &&
          <button type="button" data-context-command="inspect" data-context-label="查看方向记录" onClick={()=>onOpenQualification(id)}>查看方向记录</button>}
        {capability && <button type="button" data-context-command={source==="未来扩展"?undefined:"details"} data-context-label="查看所属能力" onClick={event=>onDetails(capability,event.currentTarget,id)}>查看所属能力</button>}
        {rowPage?.implemented && !["17","18"].includes(rowPage.id) && onOpenPage && rowPage.id!==page?.id &&
          <button type="button" data-context-command={source==="未来扩展"?undefined:"open"} onClick={() => rowSettingsSection&&onSettingsSection ? onSettingsSection(rowSettingsSection) : onOpenPage(rowPage.id)}>打开{rowSettingsSection&&onSettingsSection ? currentSettingsLabel(placement?.secondary??"") : rowPage.label}</button>}
      </div>;
    })}
    {group.rows.length > size && <div className="org-pages">
      <button type="button" disabled={!pageIndex} onClick={() => turnPage(pageIndex-1)}>上一页</button>
      <span aria-live="polite" aria-atomic="true">{pageIndex+1} / {Math.ceil(group.rows.length/size)}</span>
      <button type="button" disabled={(pageIndex+1)*size >= group.rows.length} onClick={() => turnPage(pageIndex+1)}>下一页</button>
    </div>}
  </details>;
}

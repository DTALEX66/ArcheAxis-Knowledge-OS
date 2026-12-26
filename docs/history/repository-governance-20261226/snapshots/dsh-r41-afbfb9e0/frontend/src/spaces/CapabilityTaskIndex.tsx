import {AaosSelect} from "../design-system/AaosSelect";
import { useEffect, useRef, useState } from "react";
import { CAPABILITY_CATALOG, type CapabilityCatalogEntry } from "../api/generated/capability-catalog";
import { capabilityDetailText } from "../presentation/capabilityCenter";
import { UI_CAPABILITY_INTENT } from "../presentation/uiCapabilityIntent";
import { findUiPage } from "../presentation/uiPages";
import type { SettingsSection } from "./StitchSettingsSpace";
import { directionTasks, taskGroups } from "./capabilityTaskGroups";
import { compatibilityHistoryLabel, compatibilityHistoryNote, compatibilityDirectionAliases } from "./CompatibilityDirectionDirectory";

const settingsDestinations: Record<string, [SettingsSection, string]> = {
  "模型与匹配": ["models", "模型与匹配"], "桌面与外观": ["general", "通用与外观"],
  "权限与外发": ["privacy", "隐私与权限"], "备份与恢复": ["workspace", "数据与备份"],
};
type SettingsLink = { onSettingsSection?: (section:SettingsSection) => void };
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
export const capabilityTasks = taskGroups.map(({ area, step, relatedPage, items }) => {
  const authored = items.map(([id, source, title]) => ({ id, source, title, state: "" }));
  if (step === "知识库兼容性") authored.push(...directionTasks);
  const rows = authored.map(({ id, title, source, state }) => {
    const [family, position] = id.split("#");
    const capability = CAPABILITY_CATALOG.entries.find(item => item.atlas.capability_id === family);
    const page = source === "页面职责" ? findUiPage(id.slice(3)) : undefined;
    const original = title || UI_CAPABILITY_INTENT[family]?.[Number(position) - 1] || id;
    const label = capability ? capabilityDetailText(original) : original;
    const aliases = step === "模型与匹配" ? "LM Studio Ollama" : "";
    const search = [id, original, label, source, area, step, aliases, capability?.atlas.canonical_name,
      page?.label, page && "PAGE-" + page.id, source === "兼容方向" ? state + " " + compatibilityHistoryLabel(state) + " " + compatibilityDirectionAliases(id) : ""].join(" ").toLowerCase();
    const note = source !== "兼容方向" ? notes[source] : compatibilityHistoryNote(state);
    return { id, label, source, search, capability, page, note, state };
  });
  return { area, step, relatedPage, rows };
});
const areas = [...new Set(capabilityTasks.map(group => group.area))];
const sources = [...new Set(capabilityTasks.flatMap(group => group.rows.map(row => row.source)))];

const ids = new Set(capabilityTasks.flatMap(group => group.rows.map(row => row.id.toLowerCase())));

export function CapabilityTaskIndex({ linkedId, query, onOpenPage, onDetails, onSettingsSection }: SettingsLink & {
  linkedId?: string;
  query: string; onOpenPage?: (id:string) => void; onDetails: (entry:CapabilityCatalogEntry, opener:HTMLElement) => void;
}) {
  const [source, setSource] = useState("");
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
  const groups = capabilityTasks.map(group => ({ ...group, rows: group.rows.filter(row =>
    (!source || source === row.source) && (exact ? row.id.toLowerCase() === term : words.every(token => row.search.includes(token)))) }));
  const count = (zone:string) => groups.reduce((n, group) => n + (zone === group.area ? group.rows.length : 0), 0);
  const matched = areas.filter(zone => count(zone));
  // A software query can also match unrelated family/feature rows in other areas.
  // Surface the real directional group first, but respect an explicit area choice for this exact query.
  const directionCount = groups.reduce((n,group)=>n+group.rows.filter(row=>row.source==="兼容方向").length,0);
  const directionArea = term && directionCount ? groups.find(group=>group.rows.some(row=>row.source==="兼容方向"))?.area : undefined;
  const area = selection.query===query ? selection.area : "";
  const current = matched.includes(area) ? area : directionArea ?? (matched.length === 1 ? matched[0] : "");
  return <section ref={root} className="task-index" aria-label="按区域与环节查找">
    <div className="org-toolbar">
      <strong>按区域与环节查找</strong>
      <AaosSelect label="按来源筛选" showLabel={false} value={source}
        options={[{value:"",label:"全部来源"},...sources.map(name=>({value:name,label:name}))]}
        onValueChange={next=>{setSource(next);setSelection({area:"",query});}}/>
    </div>
    {term && directionCount>0 && <p role="status">命中 {directionCount} 条兼容方向 · 历史记录，不等于当前运行资格。</p>}
    {term && directionCount>0 && <p className="org-area-context">下列区域计数含所有匹配来源；上方单独统计兼容方向。</p>}
    <div className="org-areas">
      {matched.map(zone => <button key={zone} type="button" aria-pressed={zone === current}
        onClick={() => setSelection({area:zone,query})}>{zone} · {count(zone)}</button>)}
    </div>
    {!matched.length && <p>此来源下没有匹配项，可切换来源或清空搜索。</p>}
    {current && groups.filter(group => group.area === current && group.rows.length).map(group =>
      <TaskStep key={[current,group.step,source,query].join("/")} group={group} onSettingsSection={onSettingsSection} onOpenPage={onOpenPage} onDetails={onDetails}
        expand={!!words.length && (count(current) <= 6 || group.rows.some(row=>row.source==="兼容方向"))}/>)}
  </section>;
}

function TaskStep({ group, onOpenPage, onDetails, expand, onSettingsSection }: SettingsLink & {
  group: typeof capabilityTasks[number]; onOpenPage?: (id:string) => void;
  onDetails: (entry:CapabilityCatalogEntry, opener:HTMLElement) => void; expand:boolean;
}) {
  const [pageIndex, setPageIndex] = useState(0);
  const size = 6;
  const page = findUiPage(group.relatedPage);
  const setting = page?.id === "19" ? settingsDestinations[group.step] : undefined;
  return <details className="org-step" open={expand}>
    <summary>{group.step} · {group.rows.length}</summary>
    {group.area === "协作" && <p>跨端同步和外部审阅尚未接入。可先到导入导出页查阅交接材料。</p>}
    {setting && onSettingsSection
      ? <button type="button" onClick={() => onSettingsSection(setting[0])}>相关页面 · {setting[1]}</button>
      : onOpenPage && page?.implemented && page.id !== "17" &&
      <button type="button" onClick={() => onOpenPage(page.id)}>相关页面 · {page.label}</button>}
    {group.rows.slice(size*pageIndex,size*(pageIndex+1)).map(({ id, label, source, note, capability, page, state }) =>
      <div key={id} tabIndex={-1} className="org-entry" data-task-id={id} data-direction-state={source === "兼容方向" ? state : undefined}>
        <div><strong>{label}</strong><small className={source === "兼容方向" ? "org-direction-id" : undefined}>{source} · {id}</small>{source === "兼容方向" && <small className="org-direction-state">{compatibilityHistoryLabel(state)} · {state}</small>}<p className={source === "兼容方向" ? "org-direction-note" : undefined}>{note}</p></div>
        {capability && <button type="button" onClick={event=>onDetails(capability,event.currentTarget)}>查看所属能力</button>}
        {page?.implemented && page.id !== "17" && onOpenPage &&
          <button type="button" onClick={() => onOpenPage(page.id)}>打开{page.label}</button>}
      </div>)}
    {group.rows.length > size && <div className="org-pages">
      <button type="button" disabled={!pageIndex} onClick={() => setPageIndex(pageIndex-1)}>上一页</button>
      <span>{pageIndex+1} / {Math.ceil(group.rows.length/size)}</span>
      <button type="button" disabled={(pageIndex+1)*size >= group.rows.length} onClick={() => setPageIndex(pageIndex+1)}>下一页</button>
    </div>}
  </details>;
}

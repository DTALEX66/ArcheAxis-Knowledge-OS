import { OpticalLayer } from "../design-system/OpticalLayer";
import {AaosSelect} from "../design-system/AaosSelect";
import { useState } from "react";
import { Field } from "../design-system/shell";
import { directionTasks, platformHistory } from "./capabilityTaskGroups";
import "./capability-discovery.css";

/** Read-only projection of the frozen platform-direction records, never a runtime check. */
export function compatibilityHistoryLabel(state:string) {
  if(state==="PARTIAL")return "历史部分验证 · 当前待核";
  if(state==="NOT_EXECUTED")return "历史未执行";
  return "历史状态未登记";
}
export function compatibilityHistoryNote(state:string) {
  if(state==="PARTIAL")return "历史样本只验证了部分行为，当前版本待核对。";
  if(state==="NOT_EXECUTED")return "此方向尚无运行验证，请保留原件。";
  return "没有可确认的历史记录，请保留原件。";
}
// Search synonyms are attached to the existing direction IDs, not new qualifications.
const directionSearchAliases: Record<string,string> = {
  incremental_sync: "增量同步",
  external_aaos_external: "往返 双向往返",
  aaos_external_aaos: "往返 双向往返",
};
export function compatibilityDirectionAliases(id:string) {
  const match=/^[^/]+\/([^/]+)$/.exec(id);
  return match&&Object.hasOwn(directionSearchAliases,match[1])?directionSearchAliases[match[1]]:"";
}
const historicalPartial=directionTasks.filter(row=>row.state==="PARTIAL").length;
const historicalUnexecuted=directionTasks.filter(row=>row.state==="NOT_EXECUTED").length;
export function CompatibilityDirectionDirectory() {
  const [query,setQuery]=useState("");
  const [status,setStatus]=useState("");
  const [page,setPage]=useState(0);
  const terms=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results=directionTasks.filter(row=>(!status||row.state===status)&&terms.every(term=>
    (row.id+" "+row.title+" "+row.state+" "+compatibilityHistoryLabel(row.state)+" "+compatibilityDirectionAliases(row.id)).toLowerCase().includes(term)));
  const pages=Math.max(1,Math.ceil(results.length/6));
  return <section className="exchange-card task-index" data-business-glass-frame="peer" aria-label="平台兼容方向"><OpticalLayer role="pane"/>
    <h3>平台兼容方向</h3>
    <p>{platformHistory.length} 个平台 · {directionTasks.length} 条历史方向 · 部分验证 {historicalPartial} · 未执行 {historicalUnexecuted}。这不是当前运行、同步或安装资格。</p>
    <div className="org-toolbar">
      <Field label="查找软件兼容方向" value={query} placeholder="软件名称，如 Obsidian 或思源"
        onChange={event=>{setQuery(event.currentTarget.value);setPage(0);}}/>
      <AaosSelect label="按兼容历史状态筛选" value={status}
        options={[{value:"",label:"全部历史状态"},{value:"PARTIAL",label:"历史部分验证"},{value:"NOT_EXECUTED",label:"历史未执行"}]}
        onValueChange={next=>{setStatus(next);setPage(0);}}/>
      {(query||status)&&<button type="button" onClick={()=>{setQuery("");setStatus("");setPage(0);}}>清空方向筛选</button>}
    </div>
    <p role="status">命中 {results.length} / {directionTasks.length} 条方向</p>
    {!results.length&&<p>没有匹配的兼容方向；清空筛选或尝试其他软件名称。</p>}
    {results.slice(page*6,(page+1)*6).map(row=><div className="org-entry" key={row.id} data-direction-id={row.id} data-direction-state={row.state}>
      <div><strong>{row.title}</strong><small className="org-direction-state">{compatibilityHistoryLabel(row.state)} · {row.state}</small><small className="org-direction-id">{row.id}</small><p className="org-direction-note">{compatibilityHistoryNote(row.state)}</p></div>
    </div>)}
    {results.length>6&&<div className="org-pages">
      <button type="button" disabled={page===0} onClick={()=>setPage(n=>n-1)}>上一页</button>
      <span>{page+1} / {pages}</span>
      <button type="button" disabled={page+1>=pages} onClick={()=>setPage(n=>n+1)}>下一页</button>
    </div>}
  </section>;
}

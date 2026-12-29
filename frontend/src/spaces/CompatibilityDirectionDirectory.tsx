import {AaosSelect} from "../design-system/AaosSelect";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DirectionHistory, VersionHistory } from "../api/generated/compatibility-history";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import { AaosButton } from "../design-system/AaosPrimitives";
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
type HistoricalDetail = {direction:DirectionHistory;versions:VersionHistory};
function DirectionEvidence({id,state}:{id:string;state:string}) {
  const [open,setOpen]=useState(false),[data,setData]=useState<HistoricalDetail>(),[failed,setFailed]=useState(false),[retry,setRetry]=useState(0);
  useEffect(()=>{
    if(!open||data)return;
    let alive=true;setFailed(false);
    // The packaged read-only projection is lazy loaded only on explicit expansion.
    void import("../api/generated/compatibility-history").then(module=>{
      if(!alive)return;
      const value=module.compatibilityHistoryFor(id);
      if(!value||value.direction.state!==state){setFailed(true);return;}
      setData(value);
    },()=>{if(alive)setFailed(true);});
    return()=>{alive=false;};
  },[id,state,open,data,retry]);
  return <details className="exchange-direction-evidence" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>查看历史依据与限制</summary>
    {open&&<dl className="exchange-direction-identity"><div><dt>历史登记编号</dt><dd>{id}</dd></div><div><dt>历史登记状态（原文）</dt><dd>{state}</dd></div></dl>}
    {open&&!data&&!failed?<p role="status">正在读取随应用保留的历史登记…</p>:null}
    {open&&failed?<><p role="alert">历史依据暂不可核对；不会将此方向标记为可运行。</p><AaosButton onClick={()=>setRetry(value=>value+1)}>重读历史依据</AaosButton></>:null}
    {open&&data?<div className="exchange-direction-content">
      <p>以下是随应用保留的历史记录原文，不是当前软件或设备实测。</p>
      <dl><div><dt>来源实际应用版本</dt><dd>{data.versions.source.application_version??"未观察到应用版本"}</dd></div>
      <div><dt>格式或接口版本</dt><dd>{data.versions.source.format_or_api_version??"未登记"}</dd></div>
      <div><dt>来源版本依据（原文）</dt><dd>{data.versions.source.application_observation}</dd><dd>{data.versions.source.version_basis}</dd></div>
      <div><dt>AAOS 历史目标</dt><dd>{data.versions.target.application} {data.versions.target.release_label}</dd><dd>{data.versions.target.qualification}</dd></div>
      <div><dt>此方向损失与限制（原文）</dt><dd>{data.direction.losses==="UNKNOWN"?"未知，尚无运行验证。":data.direction.losses}</dd></div>
      <div><dt>历史证据样本</dt><dd>{data.direction.samples.length} 个；当前运行资格仍须另验。</dd></div></dl>
      {data.direction.samples.map((sample,index)=><details key={`${sample.id??"sample"}-${index}`}><summary>历史样本 {index+1}</summary>
        <dl><div><dt>来源版本</dt><dd>{sample.sourceVersion}</dd></div><div><dt>实际消费者与观察范围</dt><dd>{sample.consumer}</dd></div>
        <div><dt>重启与读回</dt><dd>{sample.restart}</dd></div><div><dt>导出记录</dt><dd>{sample.export}</dd></div><div><dt>样本损失</dt><dd>{sample.loss}</dd></div></dl>
        <RawReceiptButton label="历史兼容样本登记" visibleLabel="查看样本登记" category="data" payload={{direction:id,observation_id:sample.id,candidate_manifest_sha256:sample.manifestSha,target_source_patch_sha256:sample.patchSha}}/>
      </details>)}
      <p>尚未取得当前方向资格时，请保留源文件与版本。这里不会安装、同步、执行或向其他软件发送资料。</p>
    </div>:null}
  </details>;
}
const historicalPartial=directionTasks.filter(row=>row.state==="PARTIAL").length;
const historicalUnexecuted=directionTasks.filter(row=>row.state==="NOT_EXECUTED").length;
export function CompatibilityDirectionDirectory({request}:{request?:{directionId?:string}}) {
  const [query,setQuery]=useState("");
  const [status,setStatus]=useState("");
  const [page,setPage]=useState(0);
  const directory=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    if(!request)return;
    setStatus("");setPage(0);setQuery(request.directionId??"");
    if(!request.directionId)return;
    const frame=requestAnimationFrame(()=>{
      const item=directory.current?.querySelector<HTMLElement>("[data-direction-id]");
      if(!item||item.dataset.directionId!==request.directionId||item.closest("[hidden],[inert]"))return;
      item.scrollIntoView?.({block:"nearest"});
    });
    return ()=>cancelAnimationFrame(frame);
  },[request]);
  const terms=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const exact=terms.length===1&&directionTasks.some(row=>row.id===terms[0]);
  const results=directionTasks.filter(row=>(!status||row.state===status)&&(exact?row.id===terms[0]:terms.every(term=>
    (row.id+" "+row.title+" "+row.state+" "+compatibilityHistoryLabel(row.state)+" "+compatibilityDirectionAliases(row.id)).toLowerCase().includes(term))));
  const pages=Math.max(1,Math.ceil(results.length/6));
  return <section ref={directory} className="exchange-direction-directory-contained task-index" aria-label="平台兼容方向">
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
      <div><strong>{row.title}</strong><small className="org-direction-state">{compatibilityHistoryLabel(row.state)}</small><p className="org-direction-note">{compatibilityHistoryNote(row.state)}</p><DirectionEvidence id={row.id} state={row.state}/></div>
    </div>)}
    {results.length>6&&<div className="org-pages">
      <button type="button" disabled={page===0} onClick={()=>setPage(n=>n-1)}>上一页</button>
      <span>{page+1} / {pages}</span>
      <button type="button" disabled={page+1>=pages} onClick={()=>setPage(n=>n+1)}>下一页</button>
    </div>}
  </section>;
}

import { useEffect, useState } from "react";
import { RawReceiptButton } from "./DiagnosticConsole";
import { wikipediaLead } from "../presentation/wikipediaLead";
import type { PublicResearchChannelDto, PublicResearchReceiptDto, PublicResearchSourceDto } from "../api/generated/core-contract";
import { comparisonStances, type ComparisonChoice } from "../presentation/publicEvidenceComparison";
import "./PublicResearchPanel.css";

// Presentation inputs remain separate from the canonical IPC DTOs.
export type PublicResearchFamily = "encyclopedia" | "community" | "research";
export type PublicResearchCommunitySite = "academia" | "stats";
export const publicResearchFamilies: Record<PublicResearchFamily,string> = {encyclopedia:"百科",community:"社区",research:"科研"};
const communitySites:Record<PublicResearchCommunitySite,string>={academia:"Academia（学术交流）",stats:"Cross Validated（统计）"};
const providerNames:Record<string,string>={wikipedia:"Wikipedia",dbpedia:"DBpedia",stackexchange:"Stack Exchange",openalex:"OpenAlex",crossref:"Crossref"};
export type PublicResearchHit = {
  id:string; family:PublicResearchFamily; provider:string; title:string; url:string;
  retrievedAt:string; content:"metadata"|"excerpt"|"full_text";
  excerpt:string; locator:string|null; license:string|null; freeAccess:"free"|"unknown";
};
type Channel = Pick<PublicResearchChannelDto,"family"|"status"> &
  Partial<Pick<PublicResearchChannelDto,"error_code"|"retry_after_seconds">> & {provider?:string};

function channelDetail(channel:Channel) {
  const code=channel.error_code??"";
  const reason=/^http_[1-5]\d{2}$/.test(code)?`HTTP ${code.slice(5)}`
    :code==="invalid_response"?"响应格式无法验证"
    :code==="transport_or_policy"?"传输失败或安全策略限制"
    :code==="proxy_timeout"?"代理连接超时"
    :code==="quota_exhausted"?"服务额度已用尽":"";
  const seconds=channel.retry_after_seconds;
  return (reason?` · ${reason}`:"")+(seconds!=null&&seconds>0?` · 服务当时要求等待 ${seconds} 秒`:"");
}

export type PublicResearchSnapshot =
  | {status:"unavailable"|"idle"|"loading"|"failed"|"cancelled"}
  | {status:"read";query:string;families:PublicResearchFamily[];communitySite?:PublicResearchCommunitySite;channels:Channel[];hits:PublicResearchHit[]};
const unavailable:PublicResearchSnapshot={status:"unavailable"};
const contentLabels={metadata:"仅元数据",excerpt:"已取得摘录",full_text:"已取得全文"};
const channelLabels={complete:"本次检索完成",limited:"限流，结果可能不完整",failed:"检索失败，结果未知",offline:"离线，结果未知",unknown:"状态未知"};
const requestLabels:Record<PublicResearchReceiptDto["state"],string>={
  complete:"检索完成",partial:"部分完成",failed:"检索失败",cancelled:"已请求停止",unknown:"结果未知",
};
const stanceLabels=comparisonStances;
type Stance=keyof typeof stanceLabels;

export function PublicResearchPanel({snapshot=unavailable,onSearch,onCancel,onRevoke,onKeepNote,onCompare,readOnly=false,receipt,requestId,journal=[],message,acting=false,onRead,onList,onMaterialize,onOpenRaw}: {
  snapshot?:PublicResearchSnapshot;
  onSearch?:(query:string,families:PublicResearchFamily[],communitySite:PublicResearchCommunitySite,purpose:string)=>void;
  onRevoke?:()=>void;
  onCancel?:()=>void;
  onKeepNote:(text:string)=>boolean;
  onCompare?:(choices:readonly ComparisonChoice[])=>Promise<boolean>;
  readOnly?:boolean;
  receipt?:PublicResearchReceiptDto|null; requestId?:string; journal?:PublicResearchReceiptDto[]; message?:string; acting?:boolean;
  onRead?:(receipt?:PublicResearchReceiptDto)=>void; onList?:()=>void;
  onMaterialize?:(hit:PublicResearchHit)=>void; onOpenRaw?:(reference:PublicResearchSourceDto)=>void;
}) {
  const [purpose,setPurpose]=useState("研究资料对照");
  const [query,setQuery]=useState("");
  const [families,setFamilies]=useState<PublicResearchFamily[]>(["encyclopedia","community","research"]);
  const [communitySite,setCommunitySite]=useState<PublicResearchCommunitySite>("academia");
  const [content,setContent]=useState("all");
  const [selection,setSelection]=useState<{snapshot:PublicResearchSnapshot;values:Record<string,Stance>}>({snapshot,values:{}});
  const [focus,setFocus]=useState<{snapshot:PublicResearchSnapshot;url:string}|null>(null);
  const [notice,setNotice]=useState("");
  const [kept,setKept]=useState("");
  useEffect(()=>{if(receipt){setQuery(receipt.query);setFamilies([...receipt.families]);setCommunitySite(receipt.community_site??"academia");}},[receipt?.request_id]);
  const result=snapshot.status==="read"?snapshot:null;
  const current=!!result&&result.query===query&&families.length===result.families.length&&families.every(f=>result.families.includes(f))&&(!families.includes("community")||(result.communitySite??"academia")===communitySite);
  const allComplete=!!result&&result.families.length>0&&result.families.every(f=>{const rows=result.channels.filter(row=>row.family===f);return rows.length===1&&rows[0].status==="complete";});
  // Receiving a stored failure receipt is distinct from retrieving evidence.
  const allFailed=!!result&&result.families.length>0&&!result.hits.length
    &&result.families.every(f=>result.channels.some(row=>row.family===f))
    &&result.channels.every(row=>row.status==="offline"||row.status==="failed");
  const allOffline=allFailed&&result.channels.every(row=>row.status==="offline");
  const chosen=selection.snapshot===snapshot?selection.values:{};
  // Same-address grouping is a display aid only: all returned records and their
  // version/time/content differences remain visible and in the authored note.
  const groups=new Map<string,PublicResearchHit[]>();
  for(const hit of result?.hits??[])groups.set(hit.url,[...(groups.get(hit.url)??[]),hit]);
  const visible=[...groups].filter(([,hits])=>content==="all"||hits.some(hit=>hit.content===content));
  const selected=[...groups].filter(([url])=>Object.hasOwn(chosen,url));
  const plan=`公开检索计划（未执行外部检索）\n关键词：${query}\n来源范围：${families.map(f=>publicResearchFamilies[f]).join("、")}\n${families.includes("community")?`论坛站点：${communitySites[communitySite]}\n`:""}每个来源最多 3 条。\n仅使用明确输入的公开关键词；没有发送研究正文。`;
  const comparison=`作者对照记录（未核验，未绑定固定原件）\n关键词：${result?.query??""}\n${selected.map(([url,hits],i)=>`对照 ${i+1}：${stanceLabels[chosen[url]]}\n${hits.map(hit=>`来源：${publicResearchFamilies[hit.family]} / ${hit.provider}\n标题：${hit.title}\n地址：${hit.url}\n取得时间：${hit.retrievedAt}\n内容范围：${contentLabels[hit.content]}\n定位：${hit.locator??"未提供"}\n许可：${hit.license??"未知"}\n免费条件：${hit.freeAccess==="free"?"本次返回声明免费；不推定后续条件":"未知"}\n摘录：${hit.excerpt}`).join("\n")}\n`).join("\n")}`;
  function keep(text:string) {
    if(readOnly||kept===text)return;
    if(onKeepNote(text)){setKept(text);setNotice("已加入未决草稿，尚未固定引用或入库，请保存。");}
    else setNotice("未加入未决草稿，输入和选择已保留，请检查保存限制。");
  }
  async function keepComparison(){
    if(readOnly||acting||!current||kept===comparison)return;
    if(!onCompare){keep(comparison);return;}
    const choices=selected.flatMap(([url,hits])=>hits.map(hit=>({family:hit.family,id:hit.id,stance:chosen[url]})));
    if(await onCompare(choices)){setKept(comparison);setNotice("判断和引文已加入草稿，请保存。尚未入库。");}
    else setNotice("未加入比较草稿，输入和选择已保留，请核对来源、位置和保存限制。");
  }
  function choose(url:string,checked:boolean) {
    if(!current)return;
    const values={...chosen};
    if(checked){if(selected.length>=6){setNotice("最多同时对照 6 个地址；请先移除一项。");return;}values[url]="unclassified";}
    else delete values[url];
    setSelection({snapshot,values});setNotice("");
  }
  const busy=snapshot.status==="loading";
  const received=current && allComplete && receipt?.state==="complete" && (!requestId || receipt.request_id===requestId);
  const records=<>
    {requestId?<><p>回读只读取这次请求的已存回执，不会重新联网或自动重试。</p>{receipt?.request_id !== requestId ? <RawReceiptButton label="公开检索请求编号" payload={{request_id:requestId}} category="data"/> : null}</>:null}
    {onRead&&requestId?<button type="button" data-context-command="history" disabled={busy||acting} onClick={()=>onRead()}>回读本次公开请求</button>:null}
    {onList?<button type="button" data-context-command="history" disabled={busy||acting} onClick={onList}>恢复最近公开请求记录</button>:null}
    {journal.length?<ul aria-label="最近公开请求">{journal.map(item=><li key={item.request_id} data-context-surface="public-request" data-context-identity={item.request_id}>{item.query} · {requestLabels[item.state]}<button type="button" data-context-command={onRead?"history":undefined} data-context-label="回读已保存的请求" disabled={busy||acting} onClick={()=>onRead?.(item)}>回读请求 {item.query}</button></li>)}</ul>:null}
    {receipt?<>{!received&&<p>请求状态：{requestLabels[receipt.state]} · 知识采用：未执行。</p>}<RawReceiptButton label="公开检索正式回执与原始来源" payload={receipt} category="data"/>{receipt.channels?.map(channel=>channel.raw_source&&onOpenRaw?<button type="button" key={`${channel.family}:${channel.provider}`} onClick={()=>onOpenRaw(channel.raw_source!)}>读取{publicResearchFamilies[channel.family]}{receipt.channels!.filter(row=>row.family===channel.family).length>1?` · ${providerNames[channel.provider]??channel.provider}`:""}原始 API 原件</button>:null)}</>:null}
  </>;
  return <section className="public-research-panel" data-context-surface="local-research-history" data-context-identity={requestId} aria-label="公开资料检索">
    <header className="public-research-heading"><h3>公开资料检索</h3>
      {(!result||allFailed)&&<span className="research-state">{busy?"检索中":allOffline?"全部来源离线":allFailed?"检索失败":snapshot.status==="idle"?"尚未检索公开资料":snapshot.status==="unavailable"?"暂不可用":"结果需核对"}</span>}
    </header>
    {onSearch&&<div className="public-search-scope">
      <p className="public-research-mode"><strong>限定公开来源</strong><span>本机资料搜索是独立入口 · 固定快照与作者对照待核对</span></p>
      <p className="public-research-provider-scope">{[
        families.includes("encyclopedia")&&"英文 Wikipedia（符合回退条件时 DBpedia）",
        families.includes("community")&&`Stack Exchange · ${communitySites[communitySite]}`,
        families.includes("research")&&"OpenAlex（符合回退条件时 Crossref，仅元数据）",
      ].filter(Boolean).join("、")||"尚未选择来源"}</p>
      <div className="public-research-consent">
        <p>点击授权后仅本次检索有效，授权时限 2 分钟。</p>
        <p>只向所选来源发送关键词，不发送正文或附件，请勿填写隐私内容。</p>
      </div>
      <details aria-label="检索范围和结果"><summary>查看说明</summary>
        <p>每个来源最多返回 3 条。百科保留导言原始标记，社区取问题正文，科研返回文献信息和可用摘要。检索结果与你的判断分开保存。</p>
        <p>打开来源、保留固定快照与原始 API、加入对照草稿是不同操作；已检索不代表已核验或已入库。</p>
        <p>范围预留（未接入）：通用全网搜索、整站采集、其他论坛或文库。这里不会抓取任意网页，也不会绕过访问限制。</p>
      </details>
    </div>}
    {onSearch&&<label>本次用途<input value={purpose} disabled={busy||acting} maxLength={128} onChange={e=>setPurpose(e.target.value)}/></label>}
    <label>公开检索关键词<input aria-label="公开检索关键词" value={query} maxLength={1000} disabled={busy||acting} onChange={event=>{setQuery(event.target.value);setNotice("");}}/></label>
    <fieldset disabled={busy||acting}><legend>检索来源范围</legend>{(Object.entries(publicResearchFamilies) as [PublicResearchFamily,string][]).map(([id,label])=><label key={id}><input type="checkbox" checked={families.includes(id)} onChange={event=>setFamilies(previous=>event.target.checked?[...previous,id]:previous.filter(f=>f!==id))}/>{label}</label>)}</fieldset>
    <label>社区论坛站点<select aria-label="社区论坛站点" value={communitySite} disabled={busy||acting||!families.includes("community")} onChange={event=>{setCommunitySite(event.target.value as PublicResearchCommunitySite);setNotice("");}}>{(Object.entries(communitySites) as [PublicResearchCommunitySite,string][]).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
    <div className="research-reference-actions"><button type="button" disabled={!onSearch||busy||acting||!purpose.trim()||!query.trim()||!families.length} title={!onSearch?"公开检索暂不可用":undefined} onClick={()=>onSearch?.(query,[...families],communitySite,purpose)}>授权并检索公开资料</button>{onRevoke&&<button type="button" onClick={onRevoke}>撤回本次外发授权</button>}{busy&&onCancel?<button type="button" onClick={onCancel}>请求停止公开检索</button>:null}<button type="button" disabled={readOnly||!query.trim()||!families.length||kept===plan} onClick={()=>keep(plan)}>把检索计划加入未决草稿</button></div>
    {!query.trim()||!families.length?<p className="research-action-reason">{!query.trim()?"请先填写关键词。":"请至少选择一个来源。"}</p>:readOnly?<p className="research-action-reason">当前只读，请在可编辑的研究页添加检索计划。</p>:null}
    <p role={snapshot.status==="failed"||allFailed?"alert":"status"}>{snapshot.status==="unavailable"?"公开检索暂不可用，未发送请求，结果未知。":snapshot.status==="idle"?null:busy?"正在检索公开资料。":snapshot.status==="failed"?"公开检索未确认，是否存在结果仍未知，请回读原请求。":snapshot.status==="cancelled"?"本页已停止等待，远端是否停止仍未知。":!current?`以下是上次关键词“${result?.query}”和原范围的结果，条件已变化，请重新检索。`:allFailed?"没有取得检索结果，无法判断是否有匹配资料。":received?"已收到本次检索返回，内容尚未核验或采纳。":"已收到本次检索返回，内容尚未核验。"}</p>
    {received?<details key={receipt.request_id} className="public-request-records">
      <summary>查看检索记录</summary>
      {records}
    </details>:records}
    {message?<p role="status">{message}</p>:null}
    {result?<>
      <ul aria-label="本次来源状态">{result.families.map(f=>{const channels=result.channels.filter(row=>row.family===f);return channels.length?channels.map((channel,index)=><li key={`${f}:${channel.provider??index}`}>{publicResearchFamilies[f]}{channel.provider?` / ${providerNames[channel.provider]??channel.provider}`:""}：{channelLabels[channel.status]}{channel.provider==="stackexchange"?` · ${communitySites[result.communitySite??"academia"]}`:""}{channel.provider==="crossref"?"（OpenAlex 不可用后的回退来源，仅元数据）":""}{channelDetail(channel)}</li>):<li key={f}>{publicResearchFamilies[f]}：状态未知</li>;})}</ul>
      {allOffline?<p className="research-action-reason">请检查网络和现用代理，恢复后可重新检索。</p>
        :!allComplete&&!allFailed?<p className="research-action-reason">部分来源尚未完成，已返回的结果仍保留，请核对来源状态和限流提示。</p>:null}
      <label>结果内容范围<select aria-label="结果内容范围" value={content} onChange={event=>setContent(event.target.value)}><option value="all">全部返回内容</option>{Object.entries(contentLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      {!allFailed&&<p>{groups.size?`收到 ${result.hits.length} 条记录，按相同地址分组为 ${groups.size} 项；原记录均保留。`:(allComplete?"本次所选来源均完成，未返回匹配结果。":"本次未返回记录；未完成来源是否存在结果仍未知。")}{groups.size>0&&visible.length===0?" 当前内容筛选没有匹配项。":""}</p>}
      <ul className="public-research-results">{visible.map(([url,hits],i)=><li key={url} data-context-surface="research-result" data-context-identity={JSON.stringify([requestId,...hits.map(hit=>hit.id)])} data-selected={focus?.snapshot===snapshot&&focus.url===url}><article><div className="research-evidence-heading"><button type="button" data-context-command="details" aria-pressed={focus?.snapshot===snapshot&&focus.url===url} onClick={()=>setFocus({snapshot,url})}>聚焦结果 {i+1}</button><span>{hits.length} 条原始返回记录</span></div><h4 data-context-copy="复制结果标题">{hits[0].title}</h4><p>{hits.map(hit=>`${publicResearchFamilies[hit.family]} / ${hit.provider}`).join("；")}</p><p><span data-context-copy={sourceUrl(url)?"复制来源地址":undefined}>{url}</span></p>{sourceUrl(url)?<a href={url} target="_blank" rel="noopener noreferrer">打开来源页面</a>:null}<label><input type="checkbox" data-context-command="compare" data-context-label={Object.hasOwn(chosen,url)?"移出本次对照":"加入本次对照"} data-context-reason="请先核对当前检索状态" checked={Object.hasOwn(chosen,url)} disabled={!current||acting} onChange={event=>choose(url,event.target.checked)}/>对照结果 {i+1}</label><details open={focus?.snapshot===snapshot&&focus.url===url}><summary>查看结果 {i+1} 详情 · 相同地址 {hits.length} 条记录</summary>{hits.map(hit=><div key={hit.id}><p>{hit.title} · {hit.provider} · {contentLabels[hit.content]}</p><p>取得时间：{hit.retrievedAt}</p><p>许可：{hit.license??"未知"} · 免费条件：{hit.freeAccess==="free"?"本次返回声明免费；后续条件仍需核对":"未知"}</p><p>原文定位：{hit.locator??"未提供；不能声称已定位"}</p><blockquote className="public-research-excerpt" tabIndex={0} aria-label={`${hit.title} · ${hit.provider} 摘录`}>{hit.excerpt||"未取得正文或摘录"}</blockquote>{onMaterialize?<button type="button" disabled={readOnly||busy||acting||!current} onClick={()=>onMaterialize(hit)}>将{hit.title}固定快照与原始 API 加入材料</button>:null}</div>)}<RawReceiptButton label={`公开检索结果 ${i+1} 的完整记录`} payload={hits} category="data"/></details></article></li>)}</ul>
      {selected.length?<section aria-label="公开来源对照"><h4>作者对照 · {selected.length}/6</h4><p className="research-action-reason">多条记录可能同源，标注仅代表你的判断。</p>
        {onCompare&&<details className="comparison-note" aria-label="引文保存方式"><summary>查看说明</summary>
          <p>引文定位在完整快照内，来源说明一并保留。每段最多 16 KiB，过长时引用返回的摘录。原站与原始响应需另行核对。</p>
        </details>}<div className="public-research-comparison">{selected.map(([url,hits],i)=><article key={url}><h5>{hits[0].title}</h5><ComparedExcerpt hits={hits} i={i}/><label>对照 {i+1} 判断<select aria-label={`对照 ${i+1} 判断`} value={chosen[url]} disabled={!current||acting} onChange={event=>setSelection({snapshot,values:{...chosen,[url]:event.target.value as Stance}})}>{Object.entries(stanceLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label></article>)}</div><button type="button" disabled={readOnly||acting||!current||kept===comparison} onClick={()=>void keepComparison()}>把对照记录加入未决草稿</button></section>:null}
    </>:null}
    {notice?<p role="status">{notice}</p>:null}
  </section>;
}
function ComparedExcerpt({hits,i}:{hits:PublicResearchHit[];i:number}) {
  const first=hits[0];
  const lead=hits.length===1 && first.family==="encyclopedia" && first.provider==="wikipedia" && first.content==="excerpt"
    ? wikipediaLead(first.excerpt,first.locator,first.url) : undefined;
  const raw=<p className="public-research-excerpt" tabIndex={0} role="region" aria-label={`对照 ${i+1} 摘录`}>{hits.map(hit=>`${hit.provider} · ${hit.excerpt||contentLabels[hit.content]}`).join("\n")}</p>;
  if (!lead) return raw;
  return <div>
    <p className="public-research-lead" tabIndex={0} role="region" aria-label={"对照 "+(i+1)+" 正文节选"}>
      正文节选 · <span data-research-lead="">{lead}</span>
    </p>
    <details><summary>查看原始摘录</summary>{raw}</details>
  </div>;
}

function sourceUrl(value:string){
  try {
    const url=new URL(value);
    if(url.protocol!=="https:"||url.username||url.password||url.port)return false;
    if(url.hostname==="dbpedia.org")return /^https:\/\/dbpedia\.org\/resource\/[A-Za-z0-9_.,()'!~*+&=:%-]{1,240}$/.test(value);
    return ["en.wikipedia.org","academia.stackexchange.com","stats.stackexchange.com","openalex.org","doi.org"].includes(url.hostname);
  }catch{return false;}
}

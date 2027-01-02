import { useLayoutEffect, useRef, useState } from "react";
import { Files, SearchX } from "lucide-react";
import { Button, Field } from "../design-system/shell";
import { ContextDisclosure } from "../design-system/ContentContext";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import type { InspectionHandler } from "../components/Inspector";
import type { ObjectReferenceDto } from "../api/generated/core-contract";
import { FutureHostBoundary, libraryDirectoryObject, responseWorkspace } from "../components/FutureHostBoundary";
import { readResourceScope, sameScope, type ResourceItem } from "../api/personalResources";
import { originalDirectoryPin, ORIGINAL_PAGE_SIZE } from "../presentation/originalDirectory";
import { reviewLabels, sourceKey, type Review } from "../presentation/materialVisit";
import type { SourceJourneyTarget } from "../presentation/sourceJourney";
import type { HostScope } from "../presentation/futureHostSlot";
import { useOriginalDirectory } from "./useOriginalDirectory";

type Props = {
  active: boolean;
  query: string;
  onQueryChange: (value: string) => void;
  selectedRow: string;
  onSelectRow: (key: string) => void;
  reviewStatus: (pin: {source_id:string;sha256:string}) => Review;
  onReadSource?: (target: SourceJourneyTarget) => boolean;
  onInspect?:InspectionHandler;
  onOpenReference?:(reference:ObjectReferenceDto)=>void;
  hostScope: HostScope | null;
  futureHostActive: boolean;
};

/** A separate view of the same P02 originals, not a second store or a substitute
 * for the loaded document-source relationships in the general library view. */
export function FullOriginalDirectory({active,query,onQueryChange,selectedRow,onSelectRow,reviewStatus,onReadSource,onInspect,onOpenReference,hostScope,futureHostActive}:Props){
  const [draft,setDraft]=useState(query);
  const [routeError,setRouteError]=useState("");
  const [opening,setOpening]=useState(false);
  const directory=useOriginalDirectory(active,query);
  const current=useRef(directory);
  current.current=directory;
  const mounted=useRef(false),navigationEpoch=useRef(0),openingLock=useRef(false);
  useLayoutEffect(()=>{
    mounted.current=true;
    return()=>{mounted.current=false;++navigationEpoch.current;openingLock.current=false;};
  },[]);
  useLayoutEffect(()=>{
    if(!active){++navigationEpoch.current;openingLock.current=false;setOpening(false);setRouteError("");}
  },[active]);
  const page=directory.page;
  const rows=page?.items??[];
  const selected=rows.find(row=>sourceKey(originalDirectoryPin(row))===selectedRow);
  const results=useRef<HTMLUListElement>(null);
  const focusNext=useRef(false);
  useLayoutEffect(()=>{
    if(!active || directory.error){focusNext.current=false;return;}
    if(directory.busy || !page || !results.current)return;
    results.current.scrollTop=0;
    if(focusNext.current)results.current.querySelector<HTMLButtonElement>("[data-open-row]")?.focus({preventScroll:true});
    focusNext.current=false;
  },[active,page,directory.error,directory.busy]);
  const pageCount=Math.max(1,Math.ceil((page?.total??0)/ORIGINAL_PAGE_SIZE));
  const pageIndicator=page?.total?`第 ${directory.index+1} / ${pageCount} 页 · `:"";
  const groups=new Map<string,ResourceItem[]>();
  for(const row of rows){
    const key=row.title.toLocaleLowerCase(),group=groups.get(key)??[];
    group.push(row);groups.set(key,group);
  }
  for(const group of groups.values())group.sort((a,b)=>sourceKey(originalDirectoryPin(a)).localeCompare(sourceKey(originalDirectoryPin(b))));
  async function openRow(item:ResourceItem,action:"read"|"details"="read"){
    if(!active||!page||directory.error||directory.busy||openingLock.current||!page.items.includes(item))return;
    if(action==="read"?!onReadSource:!onInspect)return;
    const pin=originalDirectoryPin(item);
    const ticket=++navigationEpoch.current;
    const valid=()=>mounted.current&&navigationEpoch.current===ticket&&current.current.page===page&&!current.current.error&&!current.current.busy;
    openingLock.current=true;setOpening(true);setRouteError("");
    try{
      const scope=await readResourceScope();
      if(!valid())return;
      if(!sameScope(page,scope)){
        setRouteError("工作区已变化，请刷新后重新选择原件。");
        current.current.refresh();return;
      }
      // The title inspector and the reader share the current, authorized pin.
      if(sourceKey(originalDirectoryPin(item))!==sourceKey(pin)){
        setRouteError("原件版本已变化，请刷新后重新选择原件。");
        current.current.refresh();return;
      }
      if(action==="details"){
        onSelectRow(sourceKey(pin));
        onInspect?.({title:item.title,source:"已保存的原件",lifecycle:"原件已保存",rawSha256:pin.sha256,
          material:{sourceId:pin.source_id,revision:pin.source_revision},openReference:onOpenReference,
          detail:"全库目录中的固定原件身份；查看详情不代表已核对原件正文。",identityDetails:pin},{reveal:true});
      }else if(!onReadSource?.(pin))setRouteError("未打开所选原件，当前资料保留。");
    }catch{
      if(valid()){
        setRouteError("暂时无法核对工作区，请刷新后重新选择原件。");
        current.current.refresh();
      }
    }finally{
      if(mounted.current&&navigationEpoch.current===ticket){openingLock.current=false;setOpening(false);}
    }
  }
  const disabled=directory.busy||!!directory.error||opening;
  return <>
    <header><h3>全部原件</h3><span className="stitch-library-loaded-count" aria-live="polite">
      {page?`${pageIndicator}${query?"匹配":"已保存"} ${page.total} 份原件${directory.error?"（上次读取）":""}`:"原件总数待核对"}
    </span></header>
    <form className="stitch-library-filters stitch-library-compact-toolbar" aria-label="全库原件搜索" onSubmit={event=>{event.preventDefault();setRouteError("");onQueryChange(draft.trim());}}>
      <Field data-context-command="search" data-context-label="搜索全部原件" label="搜索全部原件" labelClassName="sr-only" type="search" placeholder="名称、文件格式…" value={draft} onChange={event=>setDraft(event.target.value)}/>
      <Button type="submit" variant="secondary" disabled={directory.busy||opening}>查询原件</Button>
      {query?<Button type="button" variant="secondary" onClick={()=>{setDraft("");setRouteError("");onQueryChange("");}}>清空原件搜索</Button>:null}
      <Button type="button" data-context-command="refresh" variant="secondary" disabled={directory.busy||opening} onClick={()=>{setRouteError("");directory.refresh();}}>刷新原件目录</Button>
      <ContextDisclosure className="stitch-library-scope-context" summary="范围 · 全库原件"><p>搜索整个资料库的原件。要查看文档和标签，请回到「全部内容」。</p></ContextDisclosure>
    </form>
    {routeError?<p role="alert">{routeError}</p>:null}
    {directory.error?<><p role="alert">原件目录未确认：{directory.error.message}{page?"；上次已读内容暂不可选择，请刷新后重试。":""}</p><RawReceiptButton label="原件目录读取错误" payload={directory.error.origin}/></>:null}
    {directory.busy?<p role="status">正在读取原件目录…</p>:null}
    {page&&page.total===0&&!directory.busy&&!directory.error?<div className="original-directory-empty" role="status">
      {query?<SearchX size={30} aria-hidden/>:<Files size={30} aria-hidden/>}
      <p>{query?"全库原件中没有匹配内容。":"资料库还没有保存原件。可先导入原件。"}</p>
      {query && <small>换一个关键词，或清空原件搜索以查看全库。</small>}
    </div>:null}
    <ul ref={results} className="stitch-document-cards" aria-busy={directory.busy} aria-label="当前页原件">
      {rows.map(item=>{
        const pin=originalDirectoryPin(item),key=sourceKey(pin);
        const group=groups.get(item.title.toLocaleLowerCase())??[];
        const sequence=group.length>1?group.findIndex(row=>sourceKey(originalDirectoryPin(row))===key)+1:0;
        const prefix=pin.source_revision.slice(0,12);
        const duplicatePrefix=group.filter(row=>row.pin.revision.slice(0,12)===prefix).length>1;
        const review=reviewStatus(pin);
        return <li key={key}><article className="stitch-document-card" data-selected={selectedRow===key} data-context-surface="directory-source" data-context-identity={key}>
          <span className="stitch-document-kind" aria-hidden="true">{item.format&&item.format!=="original"?item.format.toUpperCase():"原件"}</span>
          <div className="stitch-document-card-copy"><h4>{onInspect?<button type="button" className="library-title-inspect" data-context-command="details" data-context-label="查看原件详情" disabled={disabled||!active} aria-label={`查看原件详情 ${item.title} · ${prefix}${duplicatePrefix?` · 同名 ${sequence}`:""}`} onClick={()=>void openRow(item,"details")}><span data-context-copy="复制原件名称">{item.title}</span></button>:item.title}</h4><p>固定原件{sequence?` · 本页同名 ${sequence}`:""} {review!=="pending" && <span className="material-status" data-review={review}>{reviewLabels[review]}</span>}</p></div>
          {!directory.busy&&!directory.error?<RawReceiptButton iconOnly label="原件身份与版本" category="data" payload={pin}/>:null}
          <button type="button" data-open-row="" data-context-command="read" data-context-label="打开固定原件" data-context-reason={onReadSource?"请先核对目录":"当前没有阅读入口"} disabled={disabled||!onReadSource} aria-current={selectedRow===key?"true":undefined}
            aria-label={`打开原件 ${item.title} · ${prefix}${duplicatePrefix?` · 同名 ${sequence}`:""}`}
            onFocus={()=>onSelectRow(key)} onClick={()=>void openRow(item)}>打开原件</button>
        </article></li>;
      })}
    </ul>
    <FutureHostBoundary page="P02" anchor="library.originalInspector" active={active&&futureHostActive&&!directory.busy&&!directory.error}
      scope={hostScope} object={libraryDirectoryObject(selected?originalDirectoryPin(selected):null)}
      objectScope={responseWorkspace(page??null)}/>
    {page && pageCount>1?<div className="exchange-result-actions" role="group" aria-label="原件目录分页">
      <Button type="button" variant="secondary" disabled={disabled||directory.index===0} onClick={event=>{focusNext.current=event.detail===0;directory.previous();}}>上一页</Button>
      <Button type="button" variant="secondary" disabled={disabled||!page.next_cursor} onClick={event=>{focusNext.current=event.detail===0;directory.next();}}>下一页</Button>
    </div>:null}
  </>;
}

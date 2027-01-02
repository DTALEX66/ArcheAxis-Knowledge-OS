import { memo, type KeyboardEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Clock3, Folders, Inbox, LayoutGrid, ScanSearch, Star, X } from "lucide-react";
import { PageHeader, PageShell, SecondaryRail } from "../design-system/shell";
import { AaosButton as Button } from "../design-system/AaosPrimitives";
import type { OpenPinnedReference } from "../components/usePinnedReferenceOutlet";
import { matchesResearchOrigin, type SourceJourneyTarget } from "../presentation/sourceJourney";
import { dedicatedRecord, resourceLanding, type ResourceLanding } from "../presentation/personalAssetVisit";
import { findUiPage } from "../presentation/uiPages";
import { citationLabel, readPinnedSource } from "../presentation/readingPlace";
import { pdfLinePage } from "../presentation/coreReadingPlace";
import { sha256 } from "../presentation/exchangeProof";
import { coreCommand } from "../api/core";
import type { AnchorResolutionDto } from "../api/generated/core-contract";
import { pinKey, type ResourceItem, type ResourcePin, type ResourceQuery } from "../api/personalResources";
import { useResourceDirectory } from "./useResourceDirectory";
import { useResourceBatch } from "./ResourceBatch";
import { ResourceInspector } from "./ResourceInspector";
import { ResourceTools, ResourceViewTools, initialCriteria, type Criteria, type Save, type ResourceSection } from "./ResourceTools";
import { resourceCaption, dateText, itemTitle, kindIcon, kindLabel, libraries, stateLabel } from "./resourceLabels";
import "./personal-assets.css";

type Props={
  active:boolean;activationRevision?:number;keepRailFocus?:boolean;
  onOpenPage?:(id:string,keepRailFocus?:boolean,onAccepted?:()=>void,stillCurrent?:()=>boolean)=>boolean|void|"pending";
  onOpenDocument?:(id:string,keyboardTrigger:HTMLButtonElement,landing:Extract<ResourceLanding,{kind:"document"}>)=>void;
  onReadSource?:(target:SourceJourneyTarget,stillCurrent?:()=>boolean)=>boolean;
  onOpenReference?:OpenPinnedReference;
  onOpenResource?:(item:ResourceItem,stillCurrent?:()=>boolean)=>boolean|void|"pending";
};
const sections=[
  {key:"all",label:"全部资源",icon:LayoutGrid},{key:"recent",label:"最近使用",icon:Clock3},
  {key:"favorites",label:"我的收藏",icon:Star},{key:"collections",label:"我的集合",icon:Folders},
  {key:"smart",label:"智能视图",icon:ScanSearch},
] as const;
const groupKey=(item:ResourceItem)=>item.source_id && item.source_revision?
  JSON.stringify([item.source_id,item.source_revision]):pinKey(item.pin);

function request(c:Criteria):ResourceQuery {
  // Membership belongs to the selected section. Changing order must not widen a viewed-only query.
  const view=c.section==="favorites"?"favorites":c.section==="collections"&&c.collection?"collection":
    c.section==="recent"?"viewed":"all";
  return {view,filter:c.filter,sort:c.sort,group_by_source:c.group,limit:40,
    ...(view==="collection"?{collection:c.collection}:{})};
}

const validSourceId=(value:unknown):value is string=>typeof value==="string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const validHash=(value:unknown):value is string=>typeof value==="string" && /^[a-f0-9]{64}$/.test(value);
// Only label collisions in the loaded results. The ordinal is a reading aid;
// selection, organization and reopening always use the full resource pin.
function sourceLabels(rows:ResourceItem[]){
  const names=new Map<string,string>(),sameName=new Map<string,ResourceItem[]>(),markers=new Map<string,string>();
  for(const row of rows){
    if(row.pin.kind!=="source")continue;
    const title=itemTitle(row);
    names.set(groupKey(row),title);
    const group=sameName.get(title);
    if(group)group.push(row);
    else sameName.set(title,[row]);
  }
  for(const group of sameName.values()){
    if(group.length<2)continue;
    group.forEach((row,index)=>{
      const version=validHash(row.pin.revision) ? "固定版本 "+row.pin.revision.slice(0,8) : "版本待核实";
      markers.set(groupKey(row),`同名 ${index+1} · ${version}`);
    });
  }
  return {names,markers};
}
function sourcePin(item:ResourceItem):SourceJourneyTarget|undefined {
  if(!validSourceId(item.source_id)||!validHash(item.source_revision))return;
  if(item.pin.kind==="source"&&(item.pin.id!==item.source_id||item.pin.revision!==item.source_revision))return;
  return {source_id:item.source_id,source_revision:item.source_revision,sha256:item.source_revision,originalOnly:true};
}
function anchorType(item:ResourceItem):string|undefined {
  if(item.pin.kind!=="anchor"||!validSourceId(item.pin.id)||!validHash(item.pin.revision)||!sourcePin(item))return;
  const loc=item.locator as Record<string,unknown>|null;
  if(!loc||typeof loc!=="object")return;
  return loc.type==="text"||loc.type==="time"||loc.type==="pdf_line"||
    (loc.type==="format_location"&&loc.kind==="odf_table_cell") ? String(loc.type) : undefined;
}
// Core pins an anchor with SHA256 over its exact UTF-8 fields, each framed
// by its u64 big-endian byte length (personal_resources/objects.rs::digest).
async function anchorPinRevision(parts:string[]) {
  const fields=parts.map(part=>new TextEncoder().encode(part));
  const framed=new Uint8Array(fields.reduce((n,part)=>n+8+part.length,0));
  const sizes=new DataView(framed.buffer);
  let offset=0;
  for(const part of fields){sizes.setBigUint64(offset,BigInt(part.length));offset+=8;framed.set(part,offset);offset+=part.length;}
  return sha256(framed);
}
class CitationCheckError extends Error {}
async function verifiedAnchorTarget(item:ResourceItem):Promise<SourceJourneyTarget> {
  const pin=sourcePin(item),type=anchorType(item);
  if(!pin||!type)throw new CitationCheckError("该引文当前没有可核对的直接定位入口。");
  const [lookup,proof]=await Promise.all([
    readPinnedSource(pin),
    coreCommand<AnchorResolutionDto>("anchor_resolve",{source_id:pin.source_id,anchor_id:item.pin.id}),
  ]);
  if("error" in lookup)throw new CitationCheckError(lookup.error);
  if(proof.source_id!==pin.source_id||proof.anchor_id!==item.pin.id||
    proof.scope!=="locator_provenance_only"||proof.status!=="CURRENT"||
    proof.source_revision!==pin.source_revision||proof.current_source_revision!==pin.source_revision||
    typeof proof.position!=="string"||await anchorPinRevision([pin.source_id,pin.source_revision,proof.position])!==item.pin.revision)
    throw new CitationCheckError("所选固定引文已变化或暂不可用，未跳转。");
  const position=JSON.parse(proof.position);
  if(!position||position.type!==type||position.location_status!=="located"||
    !citationLabel(lookup.source,proof.position))throw new CitationCheckError("此引文当前无法精确定位，可查看固定原件。");
  if(type==="pdf_line"){
    const page=pdfLinePage(position.path);
    if(page===undefined)throw new CitationCheckError("引用页码未能核对，未跳转。");
    // The existing PDF reader supports a verified page, not exact line focus.
    return {...pin,pdfPage:page};
  }
  return {...pin,resume:{anchor_id:item.pin.id,position:proof.position}};
}

export function PersonalAssetsSpace({active,keepRailFocus,onOpenPage,onOpenDocument,onReadSource,onOpenReference,onOpenResource}:Props){
  const [criteria,setCriteria]=useState(initialCriteria);
  const [search,setSearch]=useState("");
  const [grid,setGrid]=useState(()=>window.matchMedia?.("(min-width: 1200px)")?.matches ?? false);
  const [size,setSize]=useState(204);
  const [trail,setTrail]=useState<ResourcePin[]>([]);
  const [routeError,setRouteError]=useState("");
  const list=useRef<HTMLDivElement>(null);
  const origin=useRef<HTMLButtonElement|null>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const scroll=useRef(0);
  const nextFocus=useRef<number>();
  const restoring=useRef<{top:number;pin?:string}>();
  const wasActive=useRef(active);
  const directory=useResourceDirectory(active,request(criteria));
  const {page,selected,detail,notice,error,loading,writing,change,close,choose,recheck}=directory;
  const title=sections.find(section=>section.key===criteria.section)!.label;
  const waitingCollection=criteria.section==="collections" && !criteria.collection;
  const visible=waitingCollection?undefined:page;
  const rows=visible?.items??[];
  const labels=useMemo(()=>sourceLabels(rows),[rows]);
  const text=criteria.filter.q??"";
  const batch=useResourceBatch({active,page,rows,error,waiting:writing||loading||search!==text,organizeMany:directory.organizeMany});
  useEffect(()=>{
    if(search===text)return;
    const timer=setTimeout(()=>{
      setCriteria(previous=>({...previous,smart:"",filter:{...previous.filter,q:search}}));
    },220);
    return ()=>clearTimeout(timer);
  },[search,text]);

  useEffect(()=>{
    const first=page?.collections[0];
    if(waitingCollection && first)setCriteria(c=>({...c,collection:first}));
  },[waitingCollection,page]);

  const selectedKey=selected && pinKey(selected);
  const originKey=selectedKey && trail.length?pinKey(trail[0]):selectedKey;
  const routeIntent=useRef(0);
  useLayoutEffect(()=>{++routeIntent.current;return()=>{++routeIntent.current;};},[active,selectedKey,detail]);
  useLayoutEffect(()=>{
    if(!active && wasActive.current)restoring.current={top:scroll.current,pin:selectedKey};
    wasActive.current=active;
    if(!active || !restoring.current)return;
    const watch=new AbortController();
    const cancel=()=>{restoring.current=undefined;watch.abort();};
    for(const event of ["pointerdown","keydown","wheel","blur"])
      window.addEventListener(event,cancel,{capture:event!=="blur",signal:watch.signal});
    return ()=>watch.abort();
  },[active,selectedKey]);

  // The returning Dock panel may still be parked. Wait for the new scope,
  // rows and preview; never reuse the detached inspector button.
  useLayoutEffect(()=>{
    const pending=restoring.current;
    if(!active || !pending)return;
    if(error || pending.pin!==selectedKey){restoring.current=undefined;return;}
    if(loading || !visible || (selectedKey && !detail))return;
    let frame=0,tries=0;
    const restore=()=>{
      if(restoring.current!==pending)return;
      const host=list.current;
      if(!host?.isConnected || host.closest('[hidden],[inert],[aria-hidden="true"],[data-sideglass-active-view="false"]') ||
          (host.closest(".dock-workspace") && !host.getClientRects().length)){
        if(++tries<32)frame=requestAnimationFrame(restore);
        else restoring.current=undefined;
        return;
      }
      restoring.current=undefined;
      if(document.querySelector('[aria-modal="true"]'))return;
      // Related items can be outside the active search. Resolve the original
      // row by its exact pin, even when its index changed during the visit.
      const first=host.querySelector<HTMLButtonElement>('.resource-open[data-preview-origin]');
      const row=host.querySelector<HTMLButtonElement>('.resource-open[aria-pressed="true"]')??first;
      if(pending.pin && !row)return;
      host.scrollTop=pending.top;
      if(!row)return;
      origin.current=first??row;
      const focused=document.activeElement;
      if(keepRailFocus || (focused && focused!==document.body && focused!==heading.current))return;
      row.focus({preventScroll:true});
    };
    frame=requestAnimationFrame(restore);
    return ()=>cancelAnimationFrame(frame);
  },[active,keepRailFocus,loading,visible,selectedKey,detail,error]);

  useLayoutEffect(()=>{
    const index=nextFocus.current;
    if(index===undefined || loading)return;
    nextFocus.current=undefined;
    if(!active || error || document.activeElement!==document.body)return;
    list.current?.querySelectorAll<HTMLButtonElement>(".resource-open")[index]?.focus();
  },[active,loading,error,visible]);
  function update(next:Criteria){
    const nextText=next.filter.q??"";
    setSearch(nextText);
    // Apply saved searches and section changes atomically. Only free typing
    // waits for the debounce, so an earlier query cannot clear a saved view.
    const direct=next.smart!=="" || next.section!==criteria.section || !nextText;
    setCriteria({...next,filter:{...next.filter,q:direct?nextText:text}});
    ++routeIntent.current;
    setRouteError("");
    setTrail([]);
    close();
    scroll.current=0;
    if(list.current)list.current.scrollTop=0;
  }
  function navigate(section:ResourceSection){
    update({...initialCriteria,section,
      collection:section==="collections"?page?.collections[0]??"":"",
      sort:section==="recent"?"viewed_desc":"updated_desc"});
  }
  function dismiss(){
    ++routeIntent.current;
    close();
    setTrail([]);
    setRouteError("");
    requestAnimationFrame(()=>{
      if(origin.current?.isConnected)origin.current.focus({preventScroll:true});
      else heading.current?.focus({preventScroll:true});
    });
  }
  const select=useCallback((pin:ResourcePin,button:HTMLButtonElement)=>{
    ++routeIntent.current;
    scroll.current=list.current?.scrollTop??scroll.current;
    origin.current=button;
    setTrail([]);
    setRouteError("");
    choose(pin);
  },[choose]);

  function fixed(item:ResourceItem){
    if(!onOpenReference || !item.permissions.read || item.status==="withdrawn" || dedicatedRecord(item))return;
    if(item.pin.kind==="knowledge"){
      onOpenReference({kind:"knowledge",knowledge_id:item.pin.id});
    } else if(item.pin.kind==="document" && item.version){
      const [version,hash]=item.pin.revision.split(":");
      if(Number(version)===item.version && /^[a-f0-9]{64}$/.test(hash))
        onOpenReference({kind:"document",document_id:item.pin.id,version:item.version},hash);
    }
  }
  function entry(item:ResourceItem) {
    if(!item.current||!item.permissions.read||item.status==="historical")return;
    const label=findUiPage(item.page)?.label;
    if(!label)return;
    if(item.pin.kind==="source"){
      if(onReadSource&&sourcePin(item))return {kind:"source" as const,label:"阅读原件"};
      return;
    }
    if(item.page==="03"){
      if(item.pin.kind==="document" && onOpenDocument){
        const landing=resourceLanding(item);
        if(landing?.kind==="document")return {kind:"document" as const,label:"打开编辑与导出",landing};
      }
      if(onReadSource&&anchorType(item))return {kind:"anchor" as const,label:anchorType(item)==="pdf_line"?"核对引用所在页":"核对并定位固定引文"};
      return;
    }
    const landing=resourceLanding(item);
    const pageOnly="查看"+label+"页面（不定位本条）";
    if(landing&&onOpenResource){
      const action=landing.kind==="section" ? pageOnly :
        landing.kind==="rubric" ? "打开固定评测准则" :
        landing.kind==="research-result" ? "查看固定研究结论" :
        landing.kind==="record-summary" ? ({
          experiment:"核对实验记录",activity:"查看练习记录",authorization:"核对授权记录",
        } as const)[landing.category] :
        landing.kind==="document" ? ({
          classroom:"核对并打开课堂候选",courseware:"核对并打开课件",
          plan:"查看固定实践准备",outline:"查看固定课堂提纲",question:"查看固定题目",
        } as Record<string,string>)[landing.category] ?? "进入"+label : "进入"+label;
      return {kind:"business" as const,landing,label:action};
    }
    if(landing&&landing.kind!=="rubric"&&onOpenPage)return {kind:"section" as const,label:pageOnly};
  }
  async function readSource(item:ResourceItem){
    const target=sourcePin(item);
    if(!target||!onReadSource)return;
    const ticket=++routeIntent.current,current=()=>routeIntent.current===ticket;
    scroll.current=list.current?.scrollTop??scroll.current;
    const pin={kind:"source",id:target.source_id,revision:target.source_revision};
    const fresh=await recheck(pin);
    if(!fresh||!current())return;
    if(!onReadSource(target,current)&&current())setRouteError("原件暂未打开，请保留本次预览。");
  }
  async function open(row:ResourceItem,trigger:HTMLButtonElement){
    scroll.current=list.current?.scrollTop??scroll.current;
    setRouteError("");
    const chosen=entry(row);
    if(!chosen)return;
    if(chosen.kind==="source"){await readSource(row);return;}
    const ticket=++routeIntent.current,current=()=>routeIntent.current===ticket;
    const fresh=await recheck(row.pin);
    if(!fresh||!current())return;
    const item=fresh.item, next=entry(item);
    if(!next || item.page!==row.page || item.library!==row.library || item.category!==row.category || next.kind!==chosen.kind ||
      (chosen.kind==="business"&&(next.kind!=="business"||next.landing.kind!==chosen.landing.kind)) ||
      (chosen.kind==="business"&&chosen.landing.kind==="research-result"&&(next.kind!=="business"||
        next.landing.kind!=="research-result"||next.landing.source!==chosen.landing.source||
        next.landing.anchor!==chosen.landing.anchor||!matchesResearchOrigin(next.landing.origin,chosen.landing.origin))) ||
      (chosen.kind==="business"&&chosen.landing.kind==="rubric"&&(next.kind!=="business"||next.landing.kind!=="rubric"||
        JSON.stringify(next.landing.pin)!==JSON.stringify(chosen.landing.pin)))){
      setRouteError("原位置已更新，保留当前固定版本。");return;
    }
    if(next.kind==="document"&&onOpenDocument){
      onOpenDocument(item.pin.id,trigger,next.landing);return;
    }
    if(next.kind==="anchor"&&onReadSource){
      try{
        const target=await verifiedAnchorTarget(item);
        if(current()&&!onReadSource(target,current)&&current())setRouteError("引文暂未打开，请保留本次预览。");
      }catch(error){if(current())setRouteError(error instanceof CitationCheckError?error.message:"引文核对未完成；未跳转。请查看固定原件或重试。");}
      return;
    }
    const outcome=next.kind==="business"?onOpenResource?.(item,current):onOpenPage?.(item.page);
    if(outcome===false&&current())setRouteError("无法打开所属页面，仍可在这里查看固定资源。");
  }

  const filtered=Object.values(criteria.filter).some(Boolean);
  // A short first page can still represent thousands of rows. Only compact
  // a completed empty result or the existing single filtered list result.
  const completeResult=active && search===text &&
    !waitingCollection && !loading && !writing && !error && !routeError &&
    !selected && !batch.picking && visible && visible.next_cursor===null &&
    visible.items.length===visible.total;
  const compactResult=!completeResult ? undefined : visible.total===0 ? "empty" :
    filtered && !grid && visible.total===1 ? "single-filtered" : undefined;
  const empty=filtered?"没有符合条件的资源":criteria.section==="favorites"?"还没有收藏":
    criteria.section==="collections"?"集合中还没有资源":criteria.section==="recent"?
      "还没有查看记录":"还没有可浏览的资源";
  const emptyHelp=filtered?"换一个关键词或清空筛选后再试。":
    criteria.section==="favorites"?"在资源旁选中星标，就能在这里找到它。":
    criteria.section==="collections"?"预览一份资源，选择「加入集合」即可创建或整理集合。":
    criteria.section==="recent"?"打开资源预览后，会在这里留下记录。":
    "可以添加原件，也可以直接写下灵感、经验或笔记；保存后回到这里浏览。";
  const showEmpty=!loading && !error && page && (!page.total || waitingCollection && !page.collections.length);
  const displayGroup=(item:ResourceItem)=>item.source_id===null && item.source_revision===null ? "independent" : groupKey(item);
  function groupTitle(item:ResourceItem){
    const key=groupKey(item),name=labels.names.get(key),marker=labels.markers.get(key);
    if(name)return marker ? name+" · "+marker : name;
    return item.source_id ? "关联原件 · "+(item.source_revision ? "固定版本 "+item.source_revision.slice(0,8) : "版本待核实") : "独立资源";
  }
  const previewEntry=detail && entry(detail.item);
  const dateColumn=criteria.sort==="viewed_desc"?"最近查看":criteria.sort==="created_desc"?"添加日期":"更新时间";
  return <PageShell label="个人资源中心" className="personal-assets" sideglassStage
    contextSurface="resource-list" contextIdentity={JSON.stringify([criteria.section, grid, batch.picking, batch.shown])}
    rail={<SecondaryRail title="我的资源" label="我的资源导航" className="tide-section-rail"
      items={sections.map(s=>({...s,current:criteria.section===s.key,onSelect:()=>navigate(s.key)}))}/>}>
    <PageHeader sideglassStage sideglassCompact="toolbar"
      actions={<ResourceViewTools selection={batch.button} grid={grid} setGrid={setGrid} size={size} setSize={setSize}
        loading={loading} reload={()=>{++routeIntent.current;directory.reload();}}/>} headingRef={heading} headingProps={{tabIndex:-1}}
      eyebrow="我的资源" title={title} meta={visible ? <span aria-live="polite">{visible.total.toLocaleString("zh-CN")} 项{visible.next_cursor ? ` · 已显示 ${rows.length.toLocaleString("zh-CN")} 项` : ""}</span>:null}/>
    <div className="resource-work" data-resource-compact={compactResult} onKeyDown={e=>{
      if(e.key==="Escape" && !e.nativeEvent.isComposing && !e.defaultPrevented && (selected || batch.picking) &&
        !document.querySelector('[aria-modal="true"],[role="listbox"]')){e.preventDefault();if(selected)dismiss();else batch.exit();}
    }}>
      <ResourceTools criteria={{...criteria,filter:{...criteria.filter,q:search}}} update={update} page={page} save={change} writing={writing}/>
      {batch.strip}
      {error?<div className="resource-feedback" role="alert">{error}<Button data-context-command="retry" onClick={directory.reload}>重试</Button></div>:
        (routeError||notice) && <div className="resource-feedback" role="status">{routeError||notice}</div>}
      <div className="resource-stage" data-preview={selected?"open":"closed"}>
        <div className="resource-browse-pane" data-picking={batch.picking}>
        {!grid && rows.length>0 && <div className="resource-list-heading" role="group" aria-label="资源列表列名">
          {batch.picking && <span className="resource-pick-slot" aria-hidden/>}
          <div className="resource-list-fields">
            <span aria-hidden="true"/>
            <span>名称</span>
            <span className="resource-type">类型</span>
            <span className="resource-library">归属库</span>
            <span className="resource-status">状态</span>
            <span className="resource-date">{dateColumn}</span>
          </div>
          <span className="resource-star-spacer">收藏</span>
        </div>}
        <div className="resource-scroll" ref={list} onScroll={e=>{if(active&&!restoring.current)scroll.current=e.currentTarget.scrollTop;}}
          role="region" onKeyDown={moveWithinResources} aria-label="资源浏览区" aria-busy={loading} tabIndex={0}>
          {showEmpty && <div className="resource-empty">
            <Inbox size={34} aria-hidden/><h3>{empty}</h3><p>{emptyHelp}</p>
            {filtered?<Button onClick={()=>update({...criteria,filter:{},smart:""})}>清空搜索与筛选</Button>:
              criteria.section!=="all"?<Button onClick={()=>navigate("all")}>浏览全部资源</Button>:
              onOpenPage && <><Button data-context-command="import" onClick={()=>onOpenPage("16")}>添加资料</Button><Button onClick={()=>onOpenPage("03")}>打开阅读与编辑写笔记</Button></>}
          </div>}
          {rows.length>0 && <ul aria-label="我的资源列表" className={grid?"resource-grid":"resource-list"}
            style={{"--resource-tile":size+"px"} as CSSProperties}>
            {rows.map((item,i)=>{
              const id=pinKey(item.pin);
              const showGroup=criteria.group && (i===0 || displayGroup(rows[i-1])!==displayGroup(item));
              const date=criteria.sort==="viewed_desc"?item.viewed_at:criteria.sort==="created_desc"?item.created_at:item.updated_at;
              return <ResourceRow key={id} item={item} grid={grid} dateColumn={dateColumn} date={date}
                group={showGroup?groupTitle(item):undefined} selected={selectedKey===id} origin={originKey===id}
                marker={item.pin.kind==="source"?labels.markers.get(groupKey(item)):undefined}
                picking={batch.picking} checked={batch.keys.has(id)} mark={batch.mark} select={select}
                writing={writing} change={change}/>;
            })}
          </ul>}
          {loading && <p className="resource-more" role="status">正在读取资源…</p>}
          {visible?.next_cursor && !loading && <div className="resource-more">
            <Button disabled={writing} onClick={event=>{if(!event.detail)nextFocus.current=rows.length;directory.loadMore();}}>加载更多 · {rows.length} / {visible.total}</Button>
          </div>}
        </div>
        </div>
        {selected && (detail ?
          <ResourceInspector key={pinKey(detail.item.pin)} data={detail} collections={page?.collections??[]} save={change}
            writing={writing} close={dismiss} recheck={recheck} entryLabel={previewEntry?.label} previous={trail.length>0}
            pageOnly={previewEntry?.kind==="section" || previewEntry?.kind==="business" && previewEntry.landing.kind==="section"}
            select={pin=>{++routeIntent.current;setTrail(current=>[...current,selected]);choose(pin);}}
            goBack={()=>{const last=trail.at(-1);if(last){++routeIntent.current;setTrail(t=>t.slice(0,-1));choose(last);}}}
            open={(item,trigger)=>void open(item,trigger)}
            readFixed={onOpenReference?async item=>{const fresh=await recheck(item.pin);if(fresh)fixed(fresh.item);}:undefined}
            original={onReadSource&&sourcePin(detail.item)?item=>void readSource(item):undefined}/>:
          <aside className="resource-inspector" aria-label="读取资源详情"><div className="resource-side-title">
            <span role="status">正在读取固定版本…</span><Button onClick={dismiss} aria-label="关闭预览"><X size={18}/></Button>
          </div></aside>)}
      </div>
    </div>
  </PageShell>;
}

// Keep an appended window cheap. Items from prior pages retain their identity.
// Rapid check/uncheck and opening the inspector need only update affected rows.
const ResourceRow=memo(function ResourceRow({item,grid,selected,origin,checked,picking,group,marker,date,dateColumn,select,mark,writing,change}:{
  item:ResourceItem;grid:boolean;selected:boolean;origin:boolean;checked:boolean;picking:boolean;group?:string;marker?:string;
  date:string|null;dateColumn:string;select:(pin:ResourcePin,button:HTMLButtonElement)=>void;
  mark:(id:string,checked:boolean)=>void;writing:boolean;change:Save;
}){
  const Icon=kindIcon(item.category);
  const caption=resourceCaption(item);
  const kind=kindLabel(item.category);
  const summary=!grid && caption===kind ? "" : !grid && caption.startsWith(kind+" · ") ? caption.slice(kind.length+3) : caption;
  const cardCaption=[libraries[item.library],kind,item.version!=null?"v"+item.version:null,marker].filter(Boolean).join(" · ");
  const excerpt=grid && item.permissions.read && item.summary.trim() && item.summary!==itemTitle(item)
    && ["note","document","knowledge","experience","result"].includes(item.category) ? item.summary.slice(0,190) : "";
  const secondary=marker && !group ? [marker,summary].filter(Boolean).join(" · ") : summary;
  const description=marker ? marker+" · "+caption : caption;
  return <li className="resource-unit" data-context-surface={picking ? undefined : "resource"} data-context-identity={pinKey(item.pin)} data-selected={selected} data-checked={checked}>
    {group && <div className="resource-group">{group}</div>}
    <div className="resource-card">
      {picking && <label className="resource-pick-slot">
        {item.permissions.organize && <input type="checkbox" checked={checked} aria-label={"选择 "+itemTitle(item)} aria-description={marker}
          onChange={event=>mark(pinKey(item.pin),event.target.checked)}/>}
      </label>}
      <button type="button" className="resource-open" data-context-command={picking ? undefined : "open"} data-context-label="预览固定版本" aria-pressed={selected} data-preview-origin={origin||undefined} title={itemTitle(item)+" · "+description}
        aria-label={"预览 "+itemTitle(item)} aria-description={[description, "类型："+kind, "归属库："+libraries[item.library], "状态："+stateLabel(item.status), dateColumn+"："+dateText(date)].filter(Boolean).join("；")} onClick={e=>select(item.pin,e.currentTarget)}>
        <span className="resource-glyph" data-library={item.library} aria-hidden="true">
          {excerpt ? <span className="resource-page-sample"><b>{kind}{item.version!=null?" · v"+item.version:""}</b><span>{excerpt}</span></span> :
            <Icon aria-hidden size={grid?36:22} strokeWidth={1.6}/>}
        </span>
        <span className="resource-name"><strong data-context-copy={picking ? undefined : "复制标题"}>{itemTitle(item)}</strong>
          {grid ? <small>{cardCaption}</small> : secondary && <small>{secondary}</small>}</span>
        {!grid && <span className="resource-type">{kind}</span>}
        <span className="resource-library">{libraries[item.library]}</span>
        <span className="resource-status">{stateLabel(item.status)}</span>
        <span className="resource-date">{dateText(date)}</span>
      </button>
      {item.permissions.organize ? <button type="button" className="resource-star" data-context-command={picking ? undefined : "favorite"} data-context-label={item.favorite?"取消收藏":"收藏"} aria-pressed={item.favorite}
        aria-label={(item.favorite?"取消收藏 ":"收藏 ")+itemTitle(item)} aria-description={marker} title={item.favorite?"取消收藏":"收藏"}
        disabled={writing} onClick={()=>void change({action:item.favorite?"favorite_remove":"favorite_add",pin:item.pin})}>
        <Star size={17} fill={item.favorite?"currentColor":"none"} aria-hidden/>
      </button> : !grid ? <span aria-hidden="true" className="resource-star-spacer"/> : null}
    </div>
  </li>;
});

function moveWithinResources(event:KeyboardEvent<HTMLDivElement>){
  if(event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey ||
    !["ArrowDown","ArrowUp","Home","End"].includes(event.key))return;
  const target=event.target as HTMLElement;
  const column=target.closest(".resource-open,.resource-star,.resource-pick-slot input");
  if(!column)return;
  const query=column.matches(".resource-open")?".resource-open":column.matches(".resource-star")?".resource-star":".resource-pick-slot input";
  const items=Array.from(event.currentTarget.querySelectorAll<HTMLElement>(query+":not(:disabled)"));
  const index=items.indexOf(column as HTMLElement);
  if(index<0)return;
  const grid=target.closest(".resource-grid");
  const stride=grid ? Math.max(1,getComputedStyle(grid).gridTemplateColumns.split(" ").length) : 1;
  const next=event.key==="Home"?0:event.key==="End"?items.length-1:index+(event.key==="ArrowDown"?stride:-stride);
  event.preventDefault();
  items[Math.max(0,Math.min(items.length-1,next))].focus();
}

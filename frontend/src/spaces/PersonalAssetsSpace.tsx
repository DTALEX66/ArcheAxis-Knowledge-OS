import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Clock3, Folders, Inbox, LayoutGrid, ScanSearch, Star, X } from "lucide-react";
import { PageHeader, PageShell, SecondaryRail } from "../design-system/shell";
import { AaosButton as Button } from "../design-system/AaosPrimitives";
import type { OpenPinnedReference } from "../components/usePinnedReferenceOutlet";
import type { SourceJourneyTarget } from "../presentation/sourceJourney";
import { pinKey, type ResourceItem, type ResourcePin, type ResourceQuery } from "../api/personalResources";
import { useResourceDirectory } from "./useResourceDirectory";
import { ResourceInspector } from "./ResourceInspector";
import { ResourceTools, initialCriteria, type Criteria, type ResourceSection } from "./ResourceTools";
import { resourceCaption, dateText, itemTitle, kindIcon, libraries, stateLabel } from "./resourceLabels";
import "./personal-assets.css";

type Props={
  active:boolean;activationRevision?:number;keepRailFocus?:boolean;
  onOpenPage?:(id:string,keepRailFocus?:boolean,onAccepted?:()=>void,stillCurrent?:()=>boolean)=>boolean|void|"pending";
  onOpenDocument?:(id:string,keyboardTrigger?:HTMLButtonElement,onAccepted?:()=>void)=>void;
  onReadSource?:(target:SourceJourneyTarget)=>boolean;
  onOpenReference?:OpenPinnedReference;
  onOpenResource?:(item:ResourceItem)=>boolean|void|"pending";
};
const sections=[
  {key:"all",label:"全部资源",icon:LayoutGrid},{key:"recent",label:"最近使用",icon:Clock3},
  {key:"favorites",label:"我的收藏",icon:Star},{key:"collections",label:"我的集合",icon:Folders},
  {key:"smart",label:"智能视图",icon:ScanSearch},
] as const;
const groupKey=(item:ResourceItem)=>item.source_id && item.source_revision?
  JSON.stringify([item.source_id,item.source_revision]):pinKey(item.pin);

function request(c:Criteria):ResourceQuery {
  const view=c.section==="favorites"?"favorites":c.section==="collections"&&c.collection?"collection":
    c.section==="recent"&&c.sort==="viewed_desc"?"viewed":"all";
  return {view,filter:c.filter,sort:c.sort,group_by_source:c.group,limit:40,
    ...(view==="collection"?{collection:c.collection}:{})};
}

export function PersonalAssetsSpace({active,keepRailFocus,onOpenPage,onOpenDocument,onReadSource,onOpenReference,onOpenResource}:Props){
  const [criteria,setCriteria]=useState(initialCriteria);
  const [search,setSearch]=useState("");
  const [grid,setGrid]=useState(false);
  const [size,setSize]=useState(192);
  const [trail,setTrail]=useState<ResourcePin[]>([]);
  const [routeError,setRouteError]=useState("");
  const list=useRef<HTMLDivElement>(null);
  const origin=useRef<HTMLButtonElement|null>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const scroll=useRef(0);
  const restoring=useRef<{top:number;pin?:string}>();
  const wasActive=useRef(active);
  const directory=useResourceDirectory(active,request(criteria));
  const {page,selected,detail,notice,error,loading,writing,change,close,choose,recheck}=directory;
  const title=sections.find(section=>section.key===criteria.section)!.label;
  const waitingCollection=criteria.section==="collections" && !criteria.collection;
  const visible=waitingCollection?undefined:page;
  const text=criteria.filter.q??"";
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
      const row=host.querySelector<HTMLButtonElement>('.resource-open[aria-pressed="true"]');
      if(pending.pin && !row)return;
      host.scrollTop=pending.top;
      if(!row)return;
      origin.current=row;
      const focused=document.activeElement;
      if(keepRailFocus || (focused && focused!==document.body && focused!==heading.current))return;
      row.focus({preventScroll:true});
    };
    frame=requestAnimationFrame(restore);
    return ()=>cancelAnimationFrame(frame);
  },[active,keepRailFocus,loading,visible,selectedKey,detail,error]);

  function update(next:Criteria){
    const nextText=next.filter.q??"";
    setSearch(nextText);
    // Apply saved searches and section changes atomically. Only free typing
    // waits for the debounce, so an earlier query cannot clear a saved view.
    const direct=next.smart!=="" || next.section!==criteria.section || !nextText;
    setCriteria({...next,filter:{...next.filter,q:direct?nextText:text}});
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
    close();
    setTrail([]);
    setRouteError("");
    requestAnimationFrame(()=>{
      if(origin.current?.isConnected)origin.current.focus({preventScroll:true});
      else heading.current?.focus({preventScroll:true});
    });
  }
  function select(pin:ResourcePin,button:HTMLButtonElement){
    scroll.current=list.current?.scrollTop??scroll.current;
    origin.current=button;
    setTrail([]);
    setRouteError("");
    choose(pin);
  }

  function fixed(item:ResourceItem){
    if(!onOpenReference || item.status==="withdrawn" || item.category==="authorization")return;
    if(item.pin.kind==="knowledge"){
      onOpenReference({kind:"knowledge",knowledge_id:item.pin.id});
    } else if(item.pin.kind==="document" && item.version){
      const [version,hash]=item.pin.revision.split(":");
      if(Number(version)===item.version && /^[a-f0-9]{64}$/.test(hash))
        onOpenReference({kind:"document",document_id:item.pin.id,version:item.version},hash);
    }
  }
  async function readSource(item:ResourceItem){
    if(!item.source_id || !item.source_revision || !onReadSource)return;
    scroll.current=list.current?.scrollTop??scroll.current;
    const pin={kind:"source",id:item.source_id,revision:item.source_revision};
    const fresh=await recheck(pin);
    if(!fresh)return;
    if(!onReadSource({source_id:pin.id,source_revision:pin.revision,sha256:pin.revision,originalOnly:true}))
      setRouteError("原件暂未打开，请保留本次预览。");
  }
  async function open(row:ResourceItem,trigger:HTMLButtonElement){
    scroll.current=list.current?.scrollTop??scroll.current;
    setRouteError("");
    if(row.pin.kind==="source"){await readSource(row);return;}
    const fresh=await recheck(row.pin);
    if(!fresh)return;
    const item=fresh.item;
    if(!item.current || item.page!==row.page){
      setRouteError("原位置已更新，保留当前固定版本。");return;
    }
    if(item.page==="03" && item.pin.kind==="document" && onOpenDocument){
      onOpenDocument(item.pin.id,trigger);return;
    }
    if(item.page==="03"){
      // A section link alone cannot identify the original or its reader version.
      setRouteError("无法定位这份资源的阅读位置。请保留当前版本，或从关联原件进入。");return;
    }
    const outcome=onOpenResource?onOpenResource(item):onOpenPage?.(item.page);
    if(outcome===false || (!onOpenResource && !onOpenPage))setRouteError("无法定位这份资源，仍可在这里查看固定版本。");
  }

  const filtered=Object.values(criteria.filter).some(Boolean);
  const empty=filtered?"没有符合条件的资源":criteria.section==="favorites"?"还没有收藏":
    criteria.section==="collections"?"集合中还没有资源":criteria.section==="recent"&&criteria.sort==="viewed_desc"?
      "还没有查看记录":"还没有可浏览的资源";
  const emptyHelp=filtered?"换一个关键词或清空筛选后再试。":
    criteria.section==="favorites"?"在资源旁选中星标，就能在这里找到它。":
    criteria.section==="collections"?"预览一份资源，选择「加入集合」即可创建或整理集合。":
    criteria.section==="recent"&&criteria.sort==="viewed_desc"?"打开资源预览后，会在这里留下记录。":
    "在资料库添加原件或保存笔记后，回到这里就能浏览。";
  const showEmpty=!loading && !error && page && (!page.total || waitingCollection && !page.collections.length);
  const rows=visible?.items??[];
  const titles=new Map(rows.filter(r=>r.pin.kind==="source").map(r=>[groupKey(r),itemTitle(r)]));
  return <PageShell label="个人资源中心" className="personal-assets" sideglassStage
    rail={<SecondaryRail title="我的资源" label="我的资源导航" className="tide-section-rail"
      items={sections.map(s=>({...s,current:criteria.section===s.key,onSelect:()=>navigate(s.key)}))}/>}>
    <PageHeader sideglassStage sideglassCompact="toolbar" headingRef={heading} headingProps={{tabIndex:-1}}
      eyebrow="我的资源" title={title} meta={visible ? <span aria-live="polite">{visible.total.toLocaleString("zh-CN")} 项</span>:null}/>
    <div className="resource-work" onKeyDown={e=>{
      if(e.key==="Escape" && !e.nativeEvent.isComposing && !e.defaultPrevented && selected &&
        !document.querySelector('[aria-modal="true"],[role="listbox"]')){e.preventDefault();dismiss();}
    }}>
      <ResourceTools criteria={{...criteria,filter:{...criteria.filter,q:search}}} update={update} page={page}
        grid={grid} setGrid={setGrid} size={size} setSize={setSize} save={change} writing={writing}
        loading={loading} reload={directory.reload}/>
      {error?<div className="resource-feedback" role="alert">{error}<Button onClick={directory.reload}>重试</Button></div>:
        (routeError||notice) && <div className="resource-feedback" role="status">{routeError||notice}</div>}
      <div className="resource-stage" data-preview={selected?"open":"closed"}>
        <div className="resource-scroll" ref={list} onScroll={e=>{if(active&&!restoring.current)scroll.current=e.currentTarget.scrollTop;}}
          role="region" aria-label="资源浏览区" aria-busy={loading} tabIndex={0}>
          {showEmpty && <div className="resource-empty">
            <Inbox size={34} aria-hidden/><h3>{empty}</h3><p>{emptyHelp}</p>
            {filtered?<Button onClick={()=>update({...criteria,filter:{},smart:""})}>清空搜索与筛选</Button>:
              criteria.section!=="all"?<Button onClick={()=>navigate("all")}>浏览全部资源</Button>:
              onOpenPage && <Button onClick={()=>onOpenPage("16")}>添加资料</Button>}
          </div>}
          {rows.length>0 && <ul aria-label="我的资源列表" className={grid?"resource-grid":"resource-list"}
            style={{"--resource-tile":size+"px"} as CSSProperties}>
            {rows.map((item,i)=>{
              const id=pinKey(item.pin);
              const Icon=kindIcon(item.category);
              const caption=resourceCaption(item);
              const showGroup=criteria.group && (i===0 || groupKey(rows[i-1])!==groupKey(item));
              const date=criteria.sort==="viewed_desc"?item.viewed_at:criteria.sort==="created_desc"?item.created_at:item.updated_at;
              return <li key={id} className="resource-unit" data-selected={selectedKey===id}>
                {showGroup && <div className="resource-group">{titles.get(groupKey(item))??
                  (item.source_id?"关联原件 · "+item.source_revision?.slice(0,8):"独立资源")}</div>}
                <div className="resource-card">
                  <button type="button" className="resource-open" aria-pressed={selectedKey===id} title={itemTitle(item)+" · "+caption}
                    aria-label={"预览 "+itemTitle(item)} aria-description={caption} onClick={e=>select(item.pin,e.currentTarget)}>
                    <span className="resource-glyph" data-library={item.library}><Icon aria-hidden size={grid?36:22} strokeWidth={1.6}/></span>
                    <span className="resource-name"><strong>{itemTitle(item)}</strong>
                      <small>{caption}</small></span>
                    <span className="resource-library">{libraries[item.library]}</span>
                    <span className="resource-status">{stateLabel(item.status)}</span>
                    <span className="resource-date">{dateText(date)}</span>
                  </button>
                  {item.permissions.organize && <button type="button" className="resource-star" aria-pressed={item.favorite}
                    aria-label={(item.favorite?"取消收藏 ":"收藏 ")+itemTitle(item)} title={item.favorite?"取消收藏":"收藏"}
                    disabled={writing} onClick={()=>void change({action:item.favorite?"favorite_remove":"favorite_add",pin:item.pin})}>
                    <Star size={17} fill={item.favorite?"currentColor":"none"} aria-hidden/>
                  </button>}
                </div>
              </li>;
            })}
          </ul>}
          {loading && <p className="resource-more" role="status">正在读取资源…</p>}
          {visible?.next_cursor && !loading && <div className="resource-more">
            <Button onClick={directory.loadMore}>加载更多 · {rows.length} / {visible.total}</Button>
          </div>}
        </div>
        {selected && (detail ?
          <ResourceInspector key={pinKey(detail.item.pin)} data={detail} collections={page?.collections??[]} save={change}
            writing={writing} close={dismiss} recheck={recheck} previous={trail.length>0}
            select={pin=>{setTrail(current=>[...current,selected]);choose(pin);}}
            goBack={()=>{const last=trail.at(-1);if(last){setTrail(t=>t.slice(0,-1));choose(last);}}}
            open={(item,trigger)=>void open(item,trigger)}
            readFixed={onOpenReference?async item=>{const fresh=await recheck(item.pin);if(fresh)fixed(fresh.item);}:undefined}
            original={onReadSource?item=>void readSource(item):undefined}/>:
          <aside className="resource-inspector" aria-label="读取资源详情"><div className="resource-side-title">
            <span role="status">正在读取固定版本…</span><Button onClick={dismiss} aria-label="关闭预览"><X size={18}/></Button>
          </div></aside>)}
      </div>
    </div>
  </PageShell>;
}

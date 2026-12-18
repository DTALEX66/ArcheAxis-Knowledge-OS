import { useEffect, useState, type ReactNode } from "react";
import { Folder, ChevronRight, FileText, FileSpreadsheet, Captions, Layers, NotebookText, BookOpen, Sparkles } from "lucide-react";
import { coreCommand } from "../api/core";
import type { DocumentSummaryDto, SourceDto, SourcesListDto } from "../api/generated/core-contract";
import type { ObjectReference } from "../api/generated/research-contract";
import type { SourceJourneyTarget } from "../presentation/sourceJourney";
import { placeChanged, readPlace, type SavedReading } from "../presentation/readingPlace";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import type { SpaceId } from "./spaces";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import { SavedCitationResume } from "./SavedCitationResume";

const tools = [
  ["资料处理","intake",Layers], ["知识笔记","library",NotebookText],
  ["学习课堂","learning",BookOpen], ["复用记录","ai-assets",Sparkles],
] as const;

export function OrbitReading({onRead,onNavigate,activationRevision,documents,documentsReady=true,onReference,onOpenDocument,findButton,findPanel}:{
  findButton?:ReactNode;
  findPanel?:ReactNode;
  documents:DocumentSummaryDto[];
  documentsReady?:boolean;
  onOpenDocument?:(id:string)=>void;
  onReference?:(reference:ObjectReference,sha:string)=>void;
  onRead:(target:SourceJourneyTarget)=>boolean;
  onNavigate:(space:SpaceId)=>void;
  activationRevision?:number;
}) {
  const working=useOptionalCoreWorkingState();
  const server=working?.server;
  const [recent,setRecent]=useState<{key:string; sources?:SourceDto[]; failure?:{origin:unknown}}>();
  const [reading,setReading]=useState<{key:string; saved:SavedReading}>();
  const [error,setError]=useState("");
  const [revision,refresh]=useState(0);
  const key=JSON.stringify([server?.workspace_id,server?.restore_epoch,activationRevision,revision]);
  useEffect(()=>{
    const reload=()=>refresh(n=>n+1);
    window.addEventListener(placeChanged,reload);
    return ()=>window.removeEventListener(placeChanged,reload);
  },[]);
  useEffect(()=>{
    let active=true;
    setError("");
    if (server) {
      void readPlace(server).then(saved=>{if(active)setReading({key,saved});});
    }
    // A delayed or failed list must not block a pinned read.
    coreCommand<SourcesListDto>("sources_list").then(result=>{
      if(!active)return;
      if(!Array.isArray(result.sources))throw Error();
      setRecent({key,sources:[...result.sources].sort((a,b)=>(b.imported_at??'').localeCompare(a.imported_at??''))});
    }).catch(origin=>{if(active)setRecent({key,failure:{origin}});});
    return ()=>{active=false;};
  },[key]);

  const sources=recent?.key===key ? recent.sources : undefined;
  const listFailure=recent?.key===key ? recent.failure : undefined;
  const pending=!!working && (!server || reading?.key!==key);
  const saved=reading?.key===key ? reading.saved : {};
  const fixed = saved.document;
  const canResume = !!(saved.target || fixed);
  const empty = !pending && documentsReady && sources?.length===0 && documents.length===0 && !saved.error && !canResume;
  const hasContent = !!sources?.length || documents.length > 0;
  const checking = pending || (!canResume && !saved.error && !hasContent && !listFailure && sources === undefined);
  function resume() {
    if (fixed && onReference) {
      const {document_id,version,block_id,content_sha256}=fixed;
      onReference({kind:"document",document_id,version,block_id},content_sha256);
    } else if (saved.target) open(saved.target);
    else setError("固定版本阅读入口未就绪，保存的位置保留。");
  }
  function open(target:SourceJourneyTarget) {
    if(!onRead(target))setError("阅读页未打开，已保存的位置保留。");
  }
  return <>
    <section className="orbit-next" data-empty={empty || undefined} aria-label="接续阅读" aria-busy={checking}>
      <small><Folder size={16}/> {canResume?"上次保存的阅读位置":"本地资料库"}</small>
      {checking ? <p role="status">正在核对阅读位置…</p> : <>
      <h3>{fixed ? saved.documentTitle :
        saved.source?.original_name ?? (saved.error?"阅读位置不可用":empty?"资料库还没有资料":hasContent?"选择一份资料开始阅读":"资料列表待确认")}</h3>
      {error||saved.error?<p role="alert">{error||saved.error}</p>:
        <p>{fixed?saved.label:saved.target ? "固定原件 "+saved.target.source_revision.slice(0,12)+" · "+saved.label :
          empty?"导入后可保存阅读位置。":hasContent?"选中原文中的位置，点击「保存阅读位置」，下次从这里继续。":""}</p>}
      {canResume?<button className="orbit-primary" onClick={resume}>继续阅读 <ChevronRight size={16}/></button>:
        empty?<button className="orbit-primary" onClick={()=>onNavigate("intake")}>导入第一份资料 <Folder size={16}/></button>:
        (hasContent || (!saved.retry && saved.error))&&<button className="orbit-primary" onClick={()=>onNavigate("library")}>打开资料库 <Folder size={16}/></button>}
      {(error||saved.retry)&&<button onClick={()=>refresh(n=>n+1)}>重新核对</button>}
      </>}
    </section>
    {!empty && <nav className="orbit-tools" aria-label="工作台常用入口">{tools.map(([name,id,Icon])=>
      <button key={id} onClick={()=>onNavigate(id)}><i><Icon size={18}/></i>{name}<ChevronRight size={14}/></button>)}</nav>}
    {!empty && <section className="orbit-recent" aria-label="最近资料">
      <header role="group" aria-label="最近资料操作"><h3>最近资料</h3>{findButton}<SavedCitationResume onRead={onRead}/>
        <button onClick={()=>onNavigate("library")}>查看全部</button></header>
      {findPanel}
      {listFailure&&<p role="alert">原件列表读取失败。 <button onClick={()=>refresh(n=>n+1)}>重试</button> <RawReceiptButton label="读取原件列表" payload={listFailure.origin}/></p>}
      {sources?.slice(0,5).map(row=>{
        const format = /\.([a-z0-9]{1,8})$/i.exec(row.original_name)?.[1]?.toUpperCase();
        const Icon = format==="ODS" || format==="XLSX" ? FileSpreadsheet : format==="SRT" ? Captions : FileText;
        const pin = saved.target;
        const here = pin?.source_id===row.source_id && pin.sha256===row.sha256 && pin.source_revision===row.source_revision;
        return (
        <button className="orbit-file" key={row.source_id} onClick={()=>open({source_id:row.source_id,source_revision:row.source_revision,sha256:row.sha256})}>
          <i data-format={format}><Icon size={16}/></i>
          <span><b>{row.original_name}</b><small>{format ? format+" · " : ""}固定原件 {row.source_revision.slice(0,10)}{here && " · "+saved.label}</small></span>
          <small>{row.imported_at?.slice(0,10)}</small><ChevronRight size={15}/>
        </button>);})}
      {!sources?.length && onOpenDocument && documents.slice(0,5).map(doc=>
        <button className="orbit-file" key={doc.document_id} onClick={()=>onOpenDocument(doc.document_id)}>
          <i><FileText size={16}/></i><span><b>{doc.title}</b><small>文档 V{doc.version}</small></span><ChevronRight size={15}/>
        </button>)}
    </section>}
  </>;
}

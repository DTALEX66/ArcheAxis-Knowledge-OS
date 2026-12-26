import { OpticalLayer } from "../design-system/OpticalLayer";
import { GlassSegments, GlassSurface } from "../design-system/GlassSurface";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, FolderPlus, RefreshCw, LayoutGrid, List, Folder, ChevronRight, FileText, FileSpreadsheet, Captions, Layers, NotebookText, BookOpen, Sparkles } from "lucide-react";
import { coreCommand } from "../api/core";
import type { DocumentSummaryDto, SourceDto, SourcesListDto } from "../api/generated/core-contract";
import type { ObjectReference } from "../api/generated/research-contract";
import type { SourceJourneyTarget } from "../presentation/sourceJourney";
import { reviewLabels, useMaterialVisit } from "../presentation/materialVisit";
import { projectCoreReading, type SavedReading } from "../presentation/readingPlace";
import { projectWorkbenchResume } from "../presentation/workbenchResume";
import { useCoreReadingPlace } from "../presentation/useCoreReadingPlace";
import type { ReadingSnapshot } from "../presentation/coreReadingPlace";
import type { SpaceId } from "./spaces";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import { SavedCitationResume } from "./SavedCitationResume";

const longName = (row: SourceDto) => row.original_name.length > 22;

export const WORKBENCH_ENTRIES = [
  ["资料处理","intake",Layers], ["知识笔记","library",NotebookText],
  ["学习课堂","learning",BookOpen], ["复用记录","ai-assets",Sparkles],
] as const;
const tools = WORKBENCH_ENTRIES;

export function WorkbenchTools({onNavigate}:{onNavigate:(space:SpaceId)=>void}) {
  return <nav className="orbit-tools" aria-label="工作台常用入口">
    <strong>常用入口</strong>
    {tools.map(([name,id,Icon], index)=>
      <button key={id} type="button" aria-label={name} onClick={()=>onNavigate(id)}>
        <span className="orbit-tool-icon" aria-hidden="true"><Icon size={19}/></span>
        <span className="orbit-tool-label">{name}<small>{["导入与整理", "浏览与编辑", "课程与练习", "查看 AI 资产"][index]}</small></span><ChevronRight size={15} aria-hidden="true"/>
      </button>)}
  </nav>;
}

export function OrbitReading({onRead,onNavigate,activationRevision,documents,documentsReady,workspaceReadFailed=false,onReload,onReference,onOpenDocument,findButton,findPanel,searchTrigger,searchContent,homeLayout=false}:{
  searchTrigger?:ReactNode;
  searchContent?:ReactNode;
  findButton?:ReactNode;
  findPanel?:ReactNode;
  homeLayout?:boolean;
  documents:DocumentSummaryDto[];
  documentsReady?:boolean;
  workspaceReadFailed?:boolean;
  onReload?:()=>void;
  onOpenDocument?:(id:string)=>void;
  onReference?:(reference:ObjectReference,sha:string)=>void;
  onRead:(target:SourceJourneyTarget)=>boolean;
  onNavigate:(space:SpaceId)=>void;
  activationRevision?:number;
}) {
  const visit=useMaterialVisit();
  const [cards,setCards]=useState(homeLayout);
  const [fullNames,setFullNames]=useState(false);
  const core=useCoreReadingPlace();
  const working=useOptionalCoreWorkingState();
  const snapshot=core?.phase==="ready"?core.snapshot:null;
  const [recent,setRecent]=useState<{key:string; sources?:SourceDto[]; failure?:{origin:unknown}}>();
  const [reading,setReading]=useState<{snapshot:ReadingSnapshot;saved:SavedReading}>();
  const [error,setError]=useState("");
  const [revision,refresh]=useState(0);
  const scope=core?.session.getScope();
  const mayListRecent=!core||Boolean(scope);
  const key=JSON.stringify([scope?.workspace_id,scope?.restore_epoch,activationRevision,revision]);
  function refreshReading() {
    setError("");
    refresh(n=>n+1);
    if (workspaceReadFailed) onReload?.();
    if (scope) void core?.session.refresh();
    else if (working?.status==="blocked" && !working.server) void working.session.load().catch(()=>{ /* working state reports the failure */ });
  }
  useEffect(()=>{
    if(!snapshot)return;
    let active=true;
    void projectCoreReading(snapshot).then(saved=>{if(active)setReading({snapshot,saved});})
      .catch(()=>{if(active)setReading({snapshot,saved:{error:"暂时无法核对阅读位置，原记录保留。",retry:true}});});
    return()=>{active=false;};
  },[snapshot]);
  useEffect(()=>{
    let active=true;
    setError("");
    if(!mayListRecent)return;
    // A delayed or failed list must not block a pinned read.
    coreCommand<SourcesListDto>("sources_list").then(result=>{
      if(!active)return;
      if(!Array.isArray(result.sources))throw Error();
      setRecent({key,sources:[...result.sources].sort((a,b)=>(b.imported_at??'').localeCompare(a.imported_at??''))});
    }).catch(origin=>{if(active)setRecent({key,failure:{origin}});});
    return ()=>{active=false;};
  },[key,mayListRecent]);

  const sources=recent?.key===key ? recent.sources : undefined;
  const listFailure=recent?.key===key ? recent.failure : undefined;
  const identityUnavailable=Boolean(core && !scope && (workspaceReadFailed || working?.status==="blocked" || working?.status==="recovery"));
  const pending=!identityUnavailable&&(core?.phase==="checking"||core?.phase==="saving"||Boolean(snapshot&&reading?.snapshot!==snapshot));
  const scopedSaved:SavedReading|undefined=identityUnavailable?{error:"当前工作区身份无法确认，已保存的阅读位置保留。",retry:true}:core?.phase==="unknown"?{error:"保存结果尚未核对；请重新读取工作台位置，不会自动重试。",retry:true}:
    core?.phase==="unavailable"?{error:"暂时无法读取已保存的阅读位置。",retry:true}:snapshot&&reading?.snapshot===snapshot?reading.saved:undefined;
  const saved=scopedSaved ?? {};
  const fixed = saved.document;
  const next = projectWorkbenchResume({pending,saved:scopedSaved,hasDocumentOpener:!!onReference});

  const canResume=next.kind==="ready";

  const failure="message" in next ? next : undefined;
  const fallbackDocuments = !sources?.length && onOpenDocument ? documents.slice(0,5) : [];
  const noRecent = sources?.length === 0 && documentsReady && documents.length === 0;
  const recentPending = !sources && !listFailure && mayListRecent;
  const recentIdentityUnavailable=identityUnavailable;
  // A missing location does not imply an empty library. Only present first
  // import after the scoped read and both material lists agree. A verified
  // pin remains usable even when an independent list cannot be refreshed.
  const inventoryError = !canResume && !failure && (listFailure || workspaceReadFailed);
  const checking = !inventoryError && (next.kind==="checking" ||
    (next.kind==="empty" && (recentPending || documentsReady===false)));
  const empty = !error && next.kind==="empty" && !inventoryError && sources?.length===0 &&
    documentsReady!==false && documents.length===0;
  const failed = Boolean(error || failure || inventoryError);
  const state = checking?"loading":failed?"failure":canResume?"resume":empty?"empty":"library";
  function openFixed() {
    const recovery=failure?.fixedReading;
    if (recovery?.kind==="source") open({...recovery.target,originalOnly:true});
    if (recovery?.kind==="document" && onReference) {
      const {document_id,version,content_sha256}=recovery.target;
      onReference({kind:"document",document_id,version},content_sha256);
    }
  }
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
  const verifiedTitle = saved.documentTitle ?? saved.source?.original_name;
  const heading = checking ? "正在核对阅读位置…" : error ? "阅读页暂未打开" :
    failure ? (failure.kind==="unknown" ? "阅读位置待核对" : "已保存位置无法续读") :
    inventoryError ? "资料列表暂不可用" : canResume ? "接着上次阅读" :
    empty ? "开启你的知识空间" : "今天想探索什么？";
  return <>
    <section className="orbit-next sideglass-intent" tabIndex={-1} data-home-state={state}
      data-empty={empty || undefined} aria-label={empty?"开启你的知识空间":state==="library"?"资料库入口":"接续阅读"} aria-busy={checking}>
      <h3 aria-live="polite">{heading}</h3>
      <div className="home-search-bar">
        {searchTrigger && <OpticalLayer role="segments"/>}
        {searchTrigger}
      {!checking && <div className="orbit-resume-actions">
        {canResume ? <button className="orbit-primary" onClick={resume}>继续阅读 <ArrowRight size={18}/></button> :
          empty ? <button className="orbit-primary" onClick={()=>onNavigate("intake")}><FolderPlus size={19}/>导入资料</button> :
          failure?.fixedReading ? <button className="orbit-primary" onClick={openFixed}>打开固定版本 <ChevronRight size={16}/></button> :
          inventoryError || (failure?.retry && !!core) ? <button className="orbit-primary" onClick={refreshReading}>重新核对 <RefreshCw size={16}/></button> :
          <button className="orbit-primary" onClick={()=>onNavigate("library")}>打开资料库 <Folder size={16}/></button>}
        {(error || (failure?.fixedReading && failure.retry)) && <button onClick={refreshReading}>重新核对</button>}
      </div>}
      </div>
      <div className="home-context" aria-live="polite">
        {verifiedTitle && <strong>{verifiedTitle}</strong>}
        {failed ? <span role="alert">{error || failure?.message || "请重新读取，已有资料会保留。"}</span> :
          canResume ? <span>{saved.target && <><span>已固定此原件</span>{saved.source?.imported_at && <> · {saved.source.imported_at.slice(0,10)} 导入</>} · </>}{saved.label}</span> :
          empty ? "从本机选择第一份资料，原件保存在本地。" :
          !checking && "在原文中保存阅读位置后，就能从这里继续。"}
      </div>
      {searchContent}
    </section>
    {(!empty||homeLayout) && <GlassSurface as="section" material="pane" lens={false} className="orbit-recent" data-workbench-pane="recent" data-view={cards?"cards":"list"} aria-label="最近资料" tabIndex={0} data-full-names={fullNames || undefined}>
      <header role="group" aria-label="最近资料操作"><h3>最近资料</h3>
        {Boolean(sources?.length) && <GlassSegments aria-label="资料显示方式">
          <button type="button" aria-label="卡片视图" aria-pressed={cards} onClick={()=>setCards(true)}><LayoutGrid size={15}/></button>
          <button type="button" aria-label="列表视图" aria-pressed={!cards} onClick={()=>setCards(false)}><List size={15}/></button>
        </GlassSegments>}
        {sources?.slice(0,5).some(longName) &&
          <button type="button" aria-pressed={fullNames} onClick={()=>setFullNames(current=>!current)}>{fullNames?"收起全名":"展开全名"}</button>}
        {!empty && findButton}<SavedCitationResume onRead={onRead}/>
        {!empty && <button onClick={()=>onNavigate("library")}>查看全部</button>}</header>
      <div className="workbench-pane-scroll" role="region" aria-label="最近资料列表" tabIndex={0}>
      {findPanel}
      {listFailure&&<div className="home-list-error" role="alert">原件列表读取失败。 {!inventoryError && <button onClick={()=>refresh(n=>n+1)}>重试</button>} <RawReceiptButton label="读取原件列表" payload={listFailure.origin}/></div>}
      <div className="tide-files" data-empty={!sources?.length || undefined}>
      {sources?.slice(0,5).map(row=>{
        const format = /\.([a-z0-9]{1,8})$/i.exec(row.original_name)?.[1]?.toUpperCase();
        const Icon = format==="ODS" || format==="XLSX" ? FileSpreadsheet : format==="SRT" ? Captions : FileText;
        const pin = saved.target;
        const here = pin?.source_id===row.source_id && pin.sha256===row.sha256 && pin.source_revision===row.source_revision;
        return (
        <button type="button" className="orbit-file" data-long-name={longName(row) || undefined} title={row.original_name} key={row.source_id} onClick={()=>open({source_id:row.source_id,source_revision:row.source_revision,sha256:row.sha256})}>
          <i data-format={format}><Icon size={16}/>{cards && (format||"原件")}</i>
          <span><b>{row.original_name}</b><small>{!cards && format ? format+" · " : ""}固定原件{here && " · "+saved.label}</small></span>
          <span className="commercial-file-state">
            <span className="material-status" data-review={visit.status(row)}>{reviewLabels[visit.status(row)]}</span>
            <small>{row.imported_at?.slice(0,10)}</small>
          </span><ChevronRight size={15}/>
        </button>);})}
      </div>
      {!listFailure && !sources?.length && !fallbackDocuments.length && <div className="orbit-library-note">
        <span className="orbit-tool-icon" aria-hidden="true"><Folder size={19}/></span>
        <div>{noRecent ? <p>暂无最近资料</p>
          : recentIdentityUnavailable?<p role="alert">工作区身份未确认，最近资料无法读取。请重新读取工作区。</p>:
            <p role="status">{recentPending ? "正在读取最近资料…" : !mayListRecent ? "正在核对最近资料…" : "暂无可显示的最近资料。"}</p>}</div>
      </div>}
      {fallbackDocuments.map(doc=>
        <button className="orbit-file" key={doc.document_id} onClick={()=>onOpenDocument?.(doc.document_id)}>
          <i><FileText size={16}/></i><span><b>{documentDisplayTitle(doc.title)}</b><small>文档 V{doc.version}</small></span><ChevronRight size={15}/>
        </button>)}
      </div>
    </GlassSurface>}
  </>;
}

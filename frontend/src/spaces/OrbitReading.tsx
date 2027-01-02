import { LocalDocumentSearch } from "../components/LocalDocumentSearch";
import { GlassSegments, GlassSurface } from "../design-system/GlassSurface";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, RefreshCw, LayoutGrid, List, Folder, ChevronRight, FileText, FileSpreadsheet, Captions, Layers, Sparkles } from "lucide-react";
import { coreCommand } from "../api/core";
import type { DocumentSummaryDto, SourceDto, SourcesListDto } from "../api/generated/core-contract";
import type { ObjectReference } from "../api/generated/research-contract";
import type { SourceJourneyTarget } from "../presentation/sourceJourney";
import { reviewLabels, sourceKey, useMaterialVisit } from "../presentation/materialVisit";
import { fixedPageRecoveryLabel, fixedSourceOpenTarget, projectCoreReading, type SavedReading } from "../presentation/readingPlace";
import { projectWorkbenchResume } from "../presentation/workbenchResume";
import { useCoreReadingPlace } from "../presentation/useCoreReadingPlace";
import type { ReadingSnapshot } from "../presentation/coreReadingPlace";
import type { SpaceId } from "./spaces";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import { SavedCitationResume } from "./SavedCitationResume";
import { queryResources, pinKey, type ResourceItem } from "../api/personalResources";
import { explicitDocumentTarget, viewedEvent } from "../presentation/readerView";

const longName = (row: SourceDto) => row.original_name.length > 22;

export const WORKBENCH_ENTRIES = [
  ["资料处理","intake",Layers], ["复用记录","ai-assets",Sparkles],
] as const;
const tools = WORKBENCH_ENTRIES;

export function WorkbenchTools({onNavigate}:{onNavigate:(space:SpaceId)=>void}) {
  return <nav className="orbit-tools" aria-label="工作台常用入口">
    <strong>常用入口</strong>
    {tools.map(([name,id,Icon], index)=>
      <button key={id} type="button" aria-label={name} onClick={()=>onNavigate(id)}>
        <span className="orbit-tool-icon" aria-hidden="true"><Icon size={19}/></span>
        <span className="orbit-tool-label">{name}<small>{["导入与整理", "查看 AI 资产"][index]}</small></span><ChevronRight size={15} aria-hidden="true"/>
      </button>)}
  </nav>;
}

export function OrbitReading({onRead,onNavigate,activationRevision,documents,documentsReady,workspaceReadFailed=false,onReload,onReference:openReference,onOpenDocument,documentError,homeLayout=false,greeting,agenda,documentDirectory}:{
  documentError?:ReactNode;
  greeting?:ReactNode;
  agenda?:ReactNode;
  documentDirectory?:ReactNode;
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
  const [cardPreference,setCards]=useState<boolean>();
  const [fullNames,setFullNames]=useState(false);
  const [opened,setOpened]=useState<{key:string; items?:ResourceItem[]; failed?:true; total?:number}>();
  const core=useCoreReadingPlace();
  const onReference=openReference && ((ref:ObjectReference,digest:string)=>openReference(
    ref.kind==="document" ? explicitDocumentTarget(ref,digest,core?.session??null) : ref,digest));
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

  useEffect(()=>{
    if(!homeLayout || !scope)return;
    let latest=0;
    // A fast return can mount the workbench before the reader's CAS completes.
    function loadOpened(){
      const request=++latest;
      void queryResources(scope!,{view:"viewed",sort:"viewed_desc",filter:{library:"materials"},limit:20}).then(page=>{
        if(request===latest)setOpened({key,total:page.total,items:page.items.filter(row=>row.viewed_at && row.permissions.read && row.current && !["withdrawn","revoked","expired"].includes(row.status) && (row.pin.kind==="source" || (row.pin.kind==="document" && row.page==="03")))});
      }).catch(()=>{if(request===latest)setOpened({key,failed:true});});
    }
    const changed=(event:Event)=>{if((event as CustomEvent).detail===scope)loadOpened();};
    loadOpened();
    window.addEventListener(viewedEvent,changed);
    return()=>{++latest;window.removeEventListener(viewedEvent,changed);};
  },[key,homeLayout]);
  const viewed=opened?.key===key?opened:undefined;
  const sources=recent?.key===key ? recent.sources : undefined;
  const listFailure=recent?.key===key ? recent.failure : undefined;
  const identityUnavailable=Boolean(core && !scope && (workspaceReadFailed || working?.status==="blocked" || working?.status==="recovery"));
  const pending=!identityUnavailable&&(core?.phase==="checking"||core?.phase==="saving"||Boolean(snapshot&&reading?.snapshot!==snapshot));
  const scopedSaved:SavedReading|undefined=identityUnavailable?{error:"当前工作区身份无法确认，最近资料无法读取。已保存的位置保留。",retry:true}:core?.phase==="unknown"?{error:"保存结果尚未核对；请重新读取工作台位置，不会自动重试。",retry:true}:
    core?.phase==="unavailable"?{error:"暂时无法读取已保存的阅读位置。",retry:true}:snapshot&&reading?.snapshot===snapshot?reading.saved:undefined;
  const saved=scopedSaved ?? {};
  const fixed = saved.document;
  const next = projectWorkbenchResume({pending,saved:scopedSaved,hasDocumentOpener:!!onReference});

  const canResume=next.kind==="ready";

  const failure="message" in next ? next : undefined;
  const others = sources?.filter(row=>!(canResume && saved.target?.source_id===row.source_id &&
    saved.target.sha256===row.sha256 && saved.target.source_revision===row.source_revision)).slice(0,5);
  const cards = cardPreference ?? false;
  const fallbackDocuments = !sources?.length && (onReference || onOpenDocument) ? documents.filter(doc=>
    !(canResume && fixed?.document_id===doc.document_id && fixed.version===doc.version)).slice(0,5) : [];
  const noRecent = sources?.length === 0 && documentsReady && documents.length === 0;
  const recentPending = !sources && !listFailure && mayListRecent;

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
    if (recovery?.kind==="source") {
      if(recovery.verifiedPage){
        const live=core?.session.getSnapshot(), liveScope=core?.session.getScope();
        if(!snapshot||live?.phase!=="ready"||live.snapshot!==snapshot||
          liveScope?.workspace_id!==snapshot.workspace_id||liveScope.restore_epoch!==snapshot.restore_epoch){
          setError("保存的位置已变化，请重新核对；原记录保留。");return;
        }
      }
      open(fixedSourceOpenTarget(recovery));
    }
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
  const showResume = checking || canResume || failure || error;
  const openedRows = viewed?.items?.slice(0,6) ?? [];
  const validHash=(value:unknown):value is string => typeof value==="string" && /^[a-f0-9]{64}$/.test(value);
  function openViewed(row:ResourceItem) {
    if(!row.permissions.read || !row.current || !row.viewed_at || !viewed?.items?.includes(row))return;
    if(row.pin.kind==="source" && row.source_id===row.pin.id && row.source_revision===row.pin.revision && validHash(row.pin.revision)) {
      open({source_id:row.pin.id,source_revision:row.pin.revision,sha256:row.pin.revision,originalOnly:true});return;
    }
    if(row.pin.kind==="document" && row.page==="03" && row.version!==null && Number.isSafeInteger(row.version) && row.version>0 && onReference){
      const prefix=String(row.version)+":";const digest=row.pin.revision.slice(prefix.length);
      if(row.pin.revision===prefix+digest && validHash(digest)) {onReference({kind:"document",document_id:row.pin.id,version:row.version},digest);return;}
    }
    setError("最近打开的固定资源已无法核对，请在资料库重新选择。");
  }
  const heading = empty ? "开启你的知识空间" : "今天想探索什么？";
  return <div className="workbench-replica" data-replica-state={state}>
    <section data-context-surface="workbench" data-context-identity={state} className="orbit-next sideglass-intent" tabIndex={-1} data-home-state={state}
      data-empty={empty || undefined} aria-label={heading}>
      <div className="workbench-welcome">{greeting}<h3 data-aaos-wall-readable="large"><span>{heading}</span></h3></div>
      <div className="workbench-find"><LocalDocumentSearch separateImportAction onImport={()=>onNavigate("intake")} onOpenDocument={onOpenDocument}
        onOpenResult={onReference && (row=>onReference(
          {kind:"document",document_id:row.document_id,version:row.version},row.content_sha256
        ))}/></div>
      <div className="workbench-quick-actions" role="group" aria-label="工作台快捷操作">
        {!empty && !canResume && <button type="button" className="workbench-primary" data-context-command="open" onClick={()=>onNavigate("library")}><Folder size={16}/>打开资料库</button>}
        {empty && <button type="button" className="workbench-primary" data-context-command="import" onClick={()=>onNavigate("intake")}><Layers size={16}/>导入第一份资料</button>}
        <button type="button" data-context-command="open" onClick={()=>onNavigate("library")}><FileText size={16}/>打开资料库写笔记</button>
        {!empty && <button type="button" data-context-command="import" onClick={()=>onNavigate("intake")}><Layers size={16}/>导入资料</button>}
      </div>
    </section>
    {showResume && <GlassSurface as="section" material="pane" lens={false} className="workbench-resume" data-context-surface="workbench-resume" data-context-identity={JSON.stringify([snapshot?.revision,snapshot?.restore_epoch,fixed?.document_id,fixed?.version,fixed?.block_id,fixed?.content_sha256,saved.target?.source_id,saved.target?.source_revision])} aria-label="接续阅读">
      <div className="workbench-resume-description">
        {checking ? <p role="status">正在核对阅读位置…</p> : <>
          <small>{canResume ? "上次阅读位置" : failure?.kind==="unknown" ? "阅读位置待核对" : failure ? "已保存位置无法续读" : "打开资料未完成"}</small>
          {verifiedTitle && <h4 data-context-copy="复制标题">{verifiedTitle}</h4>}
          {canResume && <p>{saved.document ? "固定版本 V"+saved.document.version : "已固定此原件"}</p>}
          {(error || failure) && <p role="alert">{error || (failure?.fixedReading?.kind==="source" && failure.fixedReading.verifiedPage ? "可打开上次保存的 PDF 页；原行位置仍保留。" : failure?.message)}</p>}
          {!error && failure?.fixedReading?.kind==="source" && failure.fixedReading.verifiedPage && <details className="workbench-resume-help"><summary>位置核对详情</summary><p>{failure.message}</p></details>}
        </>}
      </div>
      <div className="workbench-resume-action">
        {canResume && <><strong>{saved.label}</strong><button type="button" className="workbench-primary" data-context-command="resume" onClick={resume}>继续阅读 <ArrowRight size={16}/></button></>}
        {failure?.fixedReading && <button type="button" data-context-command="read" onClick={openFixed}>{failure.fixedReading.kind==="source"&&failure.fixedReading.verifiedPage?"打开固定 PDF 第 "+failure.fixedReading.verifiedPage.page+" 页":fixedPageRecoveryLabel(failure.fixedReading)??"打开固定版本"} <ChevronRight size={16}/></button>}
        {(error || (failure?.retry && core)) && <button type="button" data-context-command="refresh" onClick={refreshReading}>重新核对 <RefreshCw size={15}/></button>}
        {!checking && !canResume && <button type="button" onClick={()=>onNavigate("library")}>打开资料库</button>}
      </div>
    </GlassSurface>}
    <div className="workbench-bottom">
    <GlassSurface as="section" material="pane" lens={false} className="orbit-recent" data-context-surface="recent" data-workbench-pane="recent" data-view={cards?"cards":"list"} aria-label="最近资料" tabIndex={0} data-full-names={fullNames || undefined}>
      <header role="group" aria-label="最近资料操作"><h3>{homeLayout?"最近打开":"最近资料"}</h3>
        {Boolean(openedRows.length || others?.length) && <GlassSegments aria-label="资料显示方式">
          <button type="button" aria-label="卡片视图" data-context-command={cards?undefined:"view"} aria-pressed={cards} onClick={()=>setCards(true)}><LayoutGrid size={15}/></button>
          <button type="button" aria-label="列表视图" data-context-command={cards?"view":undefined} aria-pressed={!cards} onClick={()=>setCards(false)}><List size={15}/></button>
        </GlassSegments>}
        {others?.some(longName) &&
          <button type="button" data-context-command="view" aria-pressed={fullNames} onClick={()=>setFullNames(current=>!current)}>{fullNames?"收起全名":"展开全名"}</button>}
        {!empty && <SavedCitationResume onRead={onRead}/>}
        {!empty && <button data-context-command="open" data-context-label="查看全部资料" onClick={()=>onNavigate("library")}>查看全部</button>}</header>
      <div className="workbench-pane-scroll" role="region" aria-label="最近资料列表" tabIndex={0}>
      {workspaceReadFailed && !identityUnavailable && <div className="home-list-error" role="alert">文档列表读取失败。
        <button type="button" data-context-command="retry" data-context-label="重试读取文档" onClick={onReload}>重试</button>{documentError}
      </div>}
      {listFailure && <div className="home-list-error" role="alert">原件列表读取失败。
        <button type="button" data-context-command="retry" data-context-label="重试读取原件" onClick={()=>refresh(n=>n+1)}>重试</button>
        <RawReceiptButton label="读取原件列表" payload={listFailure.origin}/>
      </div>}
      {!homeLayout ? null : openedRows.length>0 ? <div className="tide-files workbench-opened">{openedRows.map(row=><button type="button" key={pinKey(row.pin)} data-context-surface="viewed" data-context-identity={pinKey(row.pin)} data-context-command={row.permissions.read&&row.current&&row.viewed_at?"open":undefined} data-context-label="打开固定版本" className="orbit-file" onClick={()=>openViewed(row)}><i><FileText size={16}/></i><span><b data-context-copy={row.permissions.read && row.title?"复制标题":undefined}>{row.title || "未命名资料"}</b><small>{row.format || "固定资料"}{row.version!==null ? " · V"+row.version : ""}</small></span><small>{row.viewed_at?.slice(0,10)}</small><ChevronRight size={15}/></button>)}</div> : <p className="orbit-empty-note" role="status">{viewed?.failed?"最近打开记录暂不可读取。":viewed?viewed.total?"暂无可在此直接打开的近期资料":"还没有打开过资料":scope?"正在读取最近打开记录…":"最近打开记录待核对。"}</p>}
      {Boolean(others?.length) && <details className="workbench-imported"><summary>最近导入 · {others?.length} 份</summary>
      <div className="tide-files" data-empty={!others?.length || undefined}>
      {others?.map(row=>{
        const review = visit.status(row);
        const imported = row.imported_at?.slice(0,10);
        const sameName = others.filter(item=>item.original_name===row.original_name);
        const ordinal = sameName.length>1 ? sameName.indexOf(row)+1 : 0;
        const format = /\.([a-z0-9]{1,8})$/i.exec(row.original_name)?.[1]?.toUpperCase();
        const Icon = format==="ODS" || format==="XLSX" ? FileSpreadsheet : format==="SRT" ? Captions : FileText;
        return (
        <button type="button" className="orbit-file" data-context-surface="recent-source" data-context-identity={sourceKey(row)} data-context-command="read" data-context-label="打开固定原件" data-long-name={longName(row) || undefined} title={row.original_name} key={sourceKey(row)} onClick={()=>open({source_id:row.source_id,source_revision:row.source_revision,sha256:row.sha256})}>
          <i data-format={format}><Icon size={16}/>{cards && (format||"原件")}</i>
          <span><b data-context-copy="复制原件名称">{row.original_name}</b>
            <small>{!cards && format ? format+" · " : ""}固定原件{ordinal ? " · 同名 "+ordinal : ""}{cards && imported ? " · "+imported : ""}</small>
          </span>
          {(!cards || review!=="pending") && <span className="commercial-file-state">
            {review!=="pending" && <span className="material-status" data-review={review}>{reviewLabels[review]}</span>}
            {!cards && imported && <small>{imported}</small>}
          </span>}<ChevronRight size={15}/>
        </button>);})}
      </div></details>}
      {!homeLayout && !canResume && !failure && !listFailure && !workspaceReadFailed && !sources?.length && !fallbackDocuments.length && <div className="orbit-library-note">
        <span className="orbit-tool-icon" aria-hidden="true"><Folder size={19}/></span>
        <div>{noRecent ? <p>暂无最近资料</p>
          :
            <p role="status">{recentPending ? "正在读取最近资料…" : !mayListRecent ? "正在核对最近资料…" : "暂无可显示的最近资料。"}</p>}</div>
      </div>}
      {documentDirectory ?? (fallbackDocuments.length>0 && <details className="workbench-imported"><summary>已保存文档 · {fallbackDocuments.length} 篇</summary>{fallbackDocuments.map(doc=>
        <button type="button" className="orbit-file" key={doc.document_id} data-context-surface="recent-document" data-context-identity={JSON.stringify([doc.document_id,doc.version,doc.content_sha256])} data-context-command={onReference || onOpenDocument?"open":undefined} data-context-label={onReference?"打开文档 V"+doc.version:"打开当前文档"} onClick={()=>{
          if(onReference)onReference({kind:"document",document_id:doc.document_id,version:doc.version},doc.content_sha256);
          else onOpenDocument?.(doc.document_id);
        }}>
          <i><FileText size={16}/></i><span><b data-context-copy={doc.title?"复制标题":undefined}>{documentDisplayTitle(doc.title)}</b><small>{onReference?"文档 V"+doc.version:"打开当前文档"}</small></span><ChevronRight size={15}/>
        </button>)}</details>)}
      </div>
    </GlassSurface>
    {agenda}
    </div>
  </div>;
}

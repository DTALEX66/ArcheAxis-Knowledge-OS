import { FutureHostBoundary, useFutureHostReadBasis, fixedDocumentObject, fixedSourceObject } from "../components/FutureHostBoundary";
import { OpticalLayer } from "../design-system/OpticalLayer";
import { Button, Field, PageHeader, SecondaryRail, Select } from "../design-system/shell";
import { Files, FileOutput, ArrowLeftRight, ShieldCheck } from "lucide-react";
import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { originalDirectoryPin, ORIGINAL_PAGE_SIZE } from "../presentation/originalDirectory";
import { readResourceScope, sameScope, scopeOf, type ResourceScope, type ResourceItem } from "../api/personalResources";
import { useOriginalDirectory } from "./useOriginalDirectory";
import { localDateTime } from "../presentation/display";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { DocumentDto, DocumentExportDto, DocumentSnapshotDto, DocumentsListDto, OriginalDto, SourceDto } from "../api/generated/core-contract";
import { FolderIngest } from "../components/FolderIngest";
import { SingleOriginalImport } from "../components/SingleOriginalImport";
import { MobileMaterials } from "../components/MobileMaterials";
import { pptxOriginalAdvice } from "../presentation/pptxLimits";
import { PortableDocumentExchange } from "../components/PortableDocumentExchange";
import { JobContent } from "../components/JobContent";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import type { ObjectTrailLevel } from "../components/NavTrail";
import { CanonicalTeachingSpace } from "./CanonicalTeachingSpace";
import { CompatibilityDirectionDirectory } from "./CompatibilityDirectionDirectory";
import { downloadBytes, object, pinnedDocument, sameValue, verifiedExport, verifiedOriginal } from "../presentation/exchangeProof";
import { failureMessage } from "../presentation/labels";
import "./exchange.css";

type Tab="originals"|"documents"|"teaching"|"qualification";
const tabs:readonly [Tab,string][]=[["originals","原件与转换"],["documents","文档导出"],["teaching","人工教学交换"],["qualification","互通资格"]];
type SourceTarget={id:string;jobId?:string;pin?:Pick<SourceDto,"source_id"|"sha256">;scope?:ResourceScope};
type OriginalSelection={source:SourceDto; original:OriginalDto; bytes:Uint8Array; jobId?:string};
type ExchangeFailure = {message:string; origin:unknown; missing:boolean};
const reason = (error:unknown):ExchangeFailure => ({
  message:failureMessage(error), origin:error, missing:(error as {status?:number}|null)?.status === 404,
});
const qualificationLabel = { PARTIAL: "部分完成", NOT_EXECUTED: "尚未执行" } as const;
const interoperability=[
  ["功能等价","PARTIAL","可定位原件、查看转换结果、导出文档快照。结构和版式的保留程度因格式而异。"],
  ["数据兼容","PARTIAL","下载原件时核对内容指纹。导出的文档快照保存在 manifest.json 中。"],
  ["双向往返","PARTIAL","支持学习记录的 JSON 预检与人工导入。Markdown 和 Obsidian 导出仍需在目标软件核对。"],
  ["增量同步","NOT_EXECUTED","尚未接入外部双向增量同步。手动交换后请保留原件。"],
] as const;

/** Read-only source/document inspection plus existing canonical import and teaching actions. */
import type { SourceJourneyTarget } from "../presentation/sourceJourney";
import { verifiedSource, type FolderBatchSelection, type FolderMemberSelection } from "../presentation/ingestRelations";

export function CanonicalExchangeSpace({parentReturn,resultTarget,importRequest,qualificationRequest,initialDocumentId,onOpenListedDocument,onOpenPage,onTrail,onReadSource,onSelectRelations,requestedBatch,navigation,active=true}:{navigation?:{section:string;sequence:number};active?:boolean;parentReturn?:import("react").ReactNode;resultTarget?:{source_id:string;sha256:string;jobId:string};importRequest?:number;qualificationRequest?:{directionId?:string};requestedBatch?:FolderBatchSelection;onSelectRelations?:(selection:FolderMemberSelection)=>void;onReadSource?:(target:SourceJourneyTarget)=>void;initialDocumentId?:string;onOpenListedDocument?:(row:DocumentSnapshotDto)=>void;onOpenPage?:(id:string)=>void;onTrail?:(levels:readonly ObjectTrailLevel[])=>void}) {
  const futureHost=useFutureHostReadBasis();
  const [tab,setTab]=useState<Tab>(initialDocumentId?"documents":"originals"),tabRef=useRef(tab);tabRef.current=tab;
  // The existing four modes remain mounted. Returning from read-only qualification restores the last working tab.
  const priorQualificationTab=useRef<Exclude<Tab,"qualification">>(initialDocumentId?"documents":"originals");
  const tabButtons=useRef<Partial<Record<Tab,HTMLButtonElement>>>({});
  const activeHeading=useRef<HTMLHeadingElement>(null);
  const exchangeRoot=useRef<HTMLElement>(null),handledNavigation=useRef(0);
  function selectTab(next:Tab){
    if(next==="qualification"&&tabRef.current!=="qualification")priorQualificationTab.current=tabRef.current;
    setTab(next);
  }
  function returnFromQualification(){
    const previous=priorQualificationTab.current;
    setTab(previous);
    requestAnimationFrame(()=>{
      if(tabRef.current!==previous)return;
      const button=tabButtons.current[previous];
      // The drawer may already be closed. Restore focus in the visible task
      // without forcing the drawer open or losing the retained draft.
      if(button && !button.closest('[hidden],[inert],[aria-hidden="true"]'))button.focus({preventScroll:true});
      else activeHeading.current?.focus({preventScroll:true});
    });
  }
  const [sourceFilter,setSourceFilter]=useState(""),[sourceQuery,setSourceQuery]=useState(""),[sourceId,setSourceId]=useState("");
  const directory=useOriginalDirectory(active,sourceQuery);
  const sourceListError=directory.error,sourceListBusy=directory.busy,sources=directory.page?.items??[];
  const sourceSearch=useRef<HTMLInputElement>(null);
  const sourceRows=useRef<HTMLUListElement>(null);
  const pagingFrom=useRef<number>();
  function turnPage(action:()=>void) {
    pagingFrom.current=directory.index;
    action();
  }
  useLayoutEffect(()=>{
    if (!active || tab!=="originals" || sourceListError) { pagingFrom.current=undefined; return; }
    if (!directory.page || sourceListBusy || pagingFrom.current===undefined) return;
    const previous=pagingFrom.current;
    pagingFrom.current=undefined;
    const list=sourceRows.current;
    if (!list || previous===directory.index) return;
    list.scrollTop=0;
    // A slow page response must not interrupt a new search or an open dialog.
    const focused=document.activeElement;
    if (focused && focused!==document.body && !focused.closest('[aria-label="原件目录分页"]')) return;
    const first=list.querySelector('button');
    first?.focus({preventScroll:true});
    first?.scrollIntoView?.({block:"nearest"});
  },[active,tab,directory.page,directory.index,sourceListBusy,sourceListError]);
  const sourcesLoaded=!!directory.page;
  const refreshSources=directory.refresh;
  const imported=useRef<Pick<SourceDto,"source_id"|"sha256">>();
  const sourceTarget=useRef<SourceTarget>();
  const pendingSourceEpoch=useRef<number|null>(null);
  const [sourceStage,setSourceStage]=useState<"metadata"|"bytes"|"hash">("metadata");
  const [original,setOriginal]=useState<OriginalSelection|null>(null),[sourceBusy,setSourceBusy]=useState(false),[sourceError,setSourceError]=useState<ExchangeFailure|null>(null),[sourceMessage,setSourceMessage]=useState("");
  const [documents,setDocuments]=useState<DocumentsListDto["documents"]>([]),[cursor,setCursor]=useState<string|null>(null),[count,setCount]=useState<number|null>(null),[docsLoaded,setDocsLoaded]=useState(false),[docsBusy,setDocsBusy]=useState(false),[docsError,setDocsError]=useState<ExchangeFailure|null>(null);
  const [documentId,setDocumentId]=useState(initialDocumentId??""),[saved,setSaved]=useState<DocumentDto|null>(null),[documentBusy,setDocumentBusy]=useState(false),[documentError,setDocumentError]=useState<ExchangeFailure|null>(null),[documentMessage,setDocumentMessage]=useState("");
  const [format,setFormat]=useState<"markdown"|"obsidian">("markdown"),[proof,setProof]=useState<DocumentExportDto|null>(null);
  const mounted=useRef(true),sourceEpoch=useRef(0),documentEpoch=useRef(0),docListEpoch=useRef(0),docListLock=useRef(false),exportLock=useRef(false),seenCursors=useRef(new Set<string>()),snapshotCount=useRef<number|null>(null),docRows=useRef<DocumentsListDto["documents"]>([]);
  const currentSource=(epoch:number)=>mounted.current&&sourceEpoch.current===epoch;
  const currentDocument=(epoch:number)=>mounted.current&&documentEpoch.current===epoch;
  const teachingTrail=useCallback((levels:readonly ObjectTrailLevel[])=>{if(tabRef.current==="teaching")onTrail?.(levels);},[onTrail]);
  const folderSection = useRef<HTMLDetailsElement>(null);
  const mobileSection = useRef<HTMLDetailsElement>(null);
  function showMobile() {
    const panel = mobileSection.current;
    if (!panel) return;
    panel.open = true;
    panel.querySelector("summary")?.focus();
  }
  function showFolder() {
    const panel = folderSection.current;
    if (!panel) return;
    panel.open = true;
    panel.querySelector("summary")?.focus();
  }
  async function loadDocuments(next?:string) {
    if(docListLock.current)return;docListLock.current=true;setDocsBusy(true);setDocsError(null);const epoch=++docListEpoch.current;
    try{const value=await coreCommand<DocumentsListDto>("documents_list",next?{cursor:next}:{});
      if(!Array.isArray(value.documents)||value.documents.length>500||!Number.isSafeInteger(value.snapshot_count)||value.snapshot_count<0||!(value.next_cursor===null||typeof value.next_cursor==="string")||new Set(value.documents.map(d=>d.document_id)).size!==value.documents.length)throw new Error("文档列表未完整加载，请重试。");
      if(next&&(snapshotCount.current!==value.snapshot_count||value.next_cursor===next||value.next_cursor!==null&&seenCursors.current.has(value.next_cursor)))throw new Error("列表内容或加载位置发生变化；已读内容保留，请刷新目录。");
      const previous=next?docRows.current:[];
      if(next&&value.documents.some(row=>previous.some(old=>old.document_id===row.document_id)))throw new Error("继续加载时返回了重复文档；已读列表和加载位置已保留。");
      const combined=[...previous,...value.documents];
      if(value.next_cursor!==null&&(value.documents.length===0||combined.length>=value.snapshot_count)||combined.length>value.snapshot_count||value.next_cursor===null&&combined.length!==value.snapshot_count)throw new Error("列表数量与返回总数不一致；已读列表和加载位置已保留。");
      if(!mounted.current||epoch!==docListEpoch.current)return;
      if(!next){seenCursors.current.clear();snapshotCount.current=value.snapshot_count;}else seenCursors.current.add(next);
      docRows.current=combined;setDocuments(combined);
      setCursor(value.next_cursor);setCount(value.snapshot_count);setDocsLoaded(true);
    }catch(error){if(mounted.current&&epoch===docListEpoch.current)setDocsError(reason(error));}
    finally{if(epoch===docListEpoch.current){docListLock.current=false;if(mounted.current)setDocsBusy(false);}}
  }
  async function openSource(id:string,jobId?:string,pin?:Pick<SourceDto,"source_id"|"sha256">,activate=true,scope?:ResourceScope) {
    const hostRead=futureHost.capture(),epoch=++sourceEpoch.current;pendingSourceEpoch.current=epoch;if(activate)setTab("originals");sourceTarget.current={id,jobId,pin,scope};setSourceId(id);setOriginal(null);setSourceError(null);setSourceMessage("");setSourceBusy(true);setSourceStage("metadata");
    try{
      // A catalogue row is a fixed source pin, not a substitute for original metadata.
      if(scope&&!sameScope(scope,await readResourceScope()))throw new Error("工作区已变化，请刷新后选择原件。");
      if(!currentSource(epoch))return;
      const metadata=await coreCommand<SourceDto>("source_get",{source_id:id});
      if(!currentSource(epoch))return;
      let source:SourceDto;
      try{
        const expected=pin?pin.sha256:metadata.sha256;
        if(!/^[a-f0-9]{64}$/.test(expected)||pin&&(pin.source_id!==id||"source_revision" in pin&&pin.source_revision!==expected))
          throw new Error("source pin");
        source=verifiedSource(metadata,id,expected);
      }catch{throw new Error("无法唯一确认所选原件；不会改用同名文件。请保留导入结果并检查。");}
      sourceTarget.current={id,jobId,pin:{source_id:id,sha256:source.sha256},scope};setSourceStage("bytes");
      const value=await coreCommand<OriginalDto>("source_original",{source_id:id});
      if(!currentSource(epoch))return;setSourceStage("hash");
      const bytes=await verifiedOriginal(source,value);
      if(!currentSource(epoch))return;
      if(scope&&!sameScope(scope,await readResourceScope()))throw new Error("工作区已变化，原件详情未确认。请刷新后重新选择。");
      if(!currentSource(epoch))return;
      setOriginal(futureHost.remember({source,original:value,bytes,jobId},hostRead));setSourceMessage("原件已保存，身份与字节指纹一致；内容真伪由你判断。转换结果会单独显示。");
    }catch(error){if(currentSource(epoch))setSourceError(reason(error));}
    finally{if(currentSource(epoch)){pendingSourceEpoch.current=null;setSourceBusy(false);}}
  }
  function retrySource(){const target=sourceTarget.current;if(target&&pendingSourceEpoch.current===null)void openSource(target.id,target.jobId,target.pin,true,target.scope);}
  function openDirectorySource(item:ResourceItem) {
    if(!directory.page||sourceListError||sourceListBusy)return;
    const pin=originalDirectoryPin(item);
    void openSource(pin.source_id,undefined,pin,true,scopeOf(directory.page));
  }
  // Clearing a stale catalogue must not rebind a selected pin to a new workspace.
  useLayoutEffect(()=>{
    const target=sourceTarget.current;
    if(!target?.scope)return;
    const unavailable=!!directory.error&&!directory.context;
    if(!unavailable&&(!directory.context||sameScope(target.scope,directory.context)))return;
    ++sourceEpoch.current;pendingSourceEpoch.current=null;sourceTarget.current=undefined;
    setOriginal(null);setSourceBusy(false);setSourceMessage("");setSourceError(reason(new Error(unavailable?"暂时无法核对工作区，原件未确认。请刷新后重新选择。":"工作区已变化，请刷新后重新选择原件。")));
  },[directory.context,directory.error]);
  async function openDocument(id:string,expected?:DocumentSnapshotDto) {
    if(exportLock.current)return;const hostRead=futureHost.capture(),epoch=++documentEpoch.current;setDocumentId(id);setSaved(null);setProof(null);setDocumentError(null);setDocumentMessage("");setDocumentBusy(true);
    try{
      const value=pinnedDocument(await coreCommand<DocumentDto>("document_get",{document_id:id}),id);
      if(!currentDocument(epoch))return;
      if(expected&&(expected.document_id!==value.document_id||expected.version!==value.version||expected.content_sha256!==value.content_sha256)){
        const message="所选文档版本已变化，未打开新版。请刷新文档目录后重新选择。";
        setDocumentError({message,origin:new Error(message),missing:false});return;
      }
      setSaved(futureHost.remember(value,hostRead));
      setDocumentMessage("已读取当前保存的版本；未保存草稿和历史版本不会从此处导出。");
    }
    catch(error){if(currentDocument(epoch))setDocumentError(reason(error));}finally{if(currentDocument(epoch))setDocumentBusy(false);}
  }
  async function prepareExport() {
    if(exportLock.current||!saved)return;exportLock.current=true;setDocumentBusy(true);setDocumentError(null);setProof(null);const epoch=documentEpoch.current,target=saved,targetFormat=format;
    try{
      const before=pinnedDocument(await coreCommand<DocumentDto>("document_get",{document_id:target.document_id}),target.document_id);
      if(!sameValue(before,target))throw new Error("已保存文档版本变化；请重新读取后审阅导出范围。");
      const result=await verifiedExport(target,await coreCommand<DocumentExportDto>("document_export",{document_id:target.document_id,format:targetFormat}),targetFormat);
      const after=pinnedDocument(await coreCommand<DocumentDto>("document_get",{document_id:target.document_id}),target.document_id);
      if(!sameValue(after,target))throw new Error("导出期间文档版本变化；导出结果尚未确认，不能视为已成功导出。");
      if(currentDocument(epoch)){setProof(result);setDocumentMessage("导出内容已核对。请分别下载正文与完整记录；媒体只保留引用。");}
    }catch(error){if(currentDocument(epoch))setDocumentError(reason(error));}
    finally{exportLock.current=false;if(currentDocument(epoch))setDocumentBusy(false);}
  }
  function downloadOriginal(){if(!original)return;try{downloadBytes(original.bytes,original.original.name,original.original.media_type);setSourceMessage("已请求下载原文件，请在下载文件夹确认是否完成。转换后的正文不会替代原件。");}catch(error){setSourceError(reason(error));}}
  function downloadFile(path:"document.md"|"manifest.json") {if(!proof)return;const file=proof.files.find(f=>f.path===path);if(!file)return;try{downloadBytes(file.content,`${proof.document_id}-v${proof.version}-${path}`,file.media_type);setDocumentMessage(`已请求下载 ${path}，请在下载文件夹确认是否完成。请保留同版本的两个文件。`);}catch(error){setDocumentError(reason(error));}}
  useEffect(()=>{mounted.current=true;void loadDocuments();return()=>{mounted.current=false;sourceEpoch.current++;documentEpoch.current++;docListEpoch.current++;docListLock.current=false;};},[]);
  // Apply the document-driven default before observers or explicit tab actions.
  // The asynchronous read must not later overwrite the user's import selection.
  useLayoutEffect(()=>{
    if(qualificationRequest)selectTab("qualification");
    else if(requestedBatch||importRequest)setTab("originals");
    else if(initialDocumentId)setTab("documents");
  },[initialDocumentId,requestedBatch,importRequest,qualificationRequest]);
  useLayoutEffect(()=>{
    if(!active||!navigation?.sequence||handledNavigation.current===navigation.sequence)return;
    const next=navigation.section==="sources"?"originals":navigation.section==="export"?"documents":navigation.section==="teaching"?"teaching":null;
    if(!next)return;
    if(tab!==next){setTab(next);return;}
    handledNavigation.current=navigation.sequence;
    const region=exchangeRoot.current?.querySelector<HTMLElement>(next==="originals"?"#exchange-original":next==="teaching"?"#exchange-teaching":"#exchange-export");
    region?.focus({preventScroll:true});region?.scrollIntoView?.({block:"nearest"});
  },[active,navigation?.sequence,navigation?.section,tab]);
  const resultHeading=useRef<HTMLHeadingElement>(null),sourceDetail=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(resultTarget)void openSource(resultTarget.source_id,resultTarget.jobId,resultTarget);
  },[resultTarget,importRequest]);
  useEffect(()=>{
    if(!original||tabRef.current!=="originals")return;
    resultHeading.current?.focus({preventScroll:true});
    resultHeading.current?.scrollIntoView?.({block:"nearest"});
  },[original]);
  useEffect(()=>{if(initialDocumentId&&!importRequest)void openDocument(initialDocumentId);},[initialDocumentId,importRequest]);
  useEffect(()=>{if(tab==="teaching")return;onTrail?.(tab==="originals"&&original?[{id:`source:${original.source.source_id}`,label:original.original.name,region:"exchange-original",detail:original.jobId??"原件"}]:tab==="documents"&&saved?[{id:`document:${saved.document_id}`,label:documentDisplayTitle(saved.title),region:"exchange-export",detail:`已保存 v${saved.version}`}]:[]);},[tab,original,saved,onTrail]);
  // A search miss is not an empty library. Only an unfiltered, confirmed zero may collapse an unused inspector.
  const hideUnusedDetail=sourcesLoaded&&directory.page?.total===0&&!sourceListBusy&&!sourceListError&&!original&&!sourceBusy&&!sourceError&&!sourceMessage;
  const menuOriginal=active && !sourceBusy && !sourceError && original;
  const catalogEmpty=hideUnusedDetail&&!sourceQuery.trim();
  const waitingForSource=sourcesLoaded&&sources.length>0&&!sourceListBusy&&!sourceListError&&!original&&!sourceBusy&&!sourceError&&!sourceMessage;
  const directoryErrorOnly=!!sourceListError&&!original&&!sourceBusy&&!sourceError&&!sourceMessage;
  const pptxAdvice = original && pptxOriginalAdvice(original.original.name, original.bytes.byteLength);
  const sourcePageCount=Math.max(1,Math.ceil((directory.page?.total??0)/ORIGINAL_PAGE_SIZE));
  // Captions distinguish same names on this page only. No guessed global duplicate count.
  const nameGroups=new Map<string,ResourceItem[]>();
  for(const item of sources){const key=item.title.toLocaleLowerCase(),group=nameGroups.get(key)??[];group.push(item);nameGroups.set(key,group);}
  const duplicateCaptions=new Map<string,string>();
  for(const group of nameGroups.values()){
    if(group.length<2)continue;
    group.sort((a,b)=>a.pin.id.localeCompare(b.pin.id)||a.pin.revision.localeCompare(b.pin.revision));
    group.forEach((item,index)=>duplicateCaptions.set(item.pin.id,`本页同名原件 ${index+1}/${group.length}`));
  }
  const duplicateCaption=(id:string)=>duplicateCaptions.get(id);
  const importedDate=(raw:string|null|undefined)=>{
    const value=localDateTime(raw??undefined);
    return value==="时间未记录"||value==="时间待核对"?undefined:`导入 ${value}`;
  };
  const duplicateReceipts=sources.filter(item=>duplicateCaptions.has(item.pin.id)).map(item=>({
    name:item.title,caption:duplicateCaption(item.pin.id),imported_at:item.created_at,...originalDirectoryPin(item),
  }));
  // The active task owns the one shared context row, inside its existing
  // business surface. Hidden tab content remains mounted and unchanged.
  const contextHeader=(title:string,actions=parentReturn)=><PageHeader sideglassStage sideglassCompact="toolbar" className="exchange-context-heading" headingRef={activeHeading} headingProps={{tabIndex:-1}} eyebrow="资料库 · 导入与互通" title={title} actions={actions}/>;
  return <section ref={exchangeRoot} className="stitch-exchange-page" aria-label="导入、导出与互通">
    <SecondaryRail className="tide-section-rail" title="导入与互通" label="导入导出区域">
        {/* The legacy exchange-tabs hook stays on the entry list, one entry per line. */}
        <div className="exchange-tabs" style={{display:"flex",flexDirection:"column",alignItems:"stretch",gap:2,margin:0,border:0}}>
          {tabs.map(([id,label])=>{
            const Icon=id==="originals"?Files:id==="documents"?FileOutput:id==="teaching"?ArrowLeftRight:ShieldCheck;
            return <button key={id} type="button" className="aaos-rail-item" data-guide={id==="originals"?"import-originals-tab":undefined}
              ref={node=>{if(node)tabButtons.current[id]=node;else delete tabButtons.current[id];}} aria-pressed={tab===id} onClick={()=>selectTab(id)}><Icon size={18} aria-hidden/><span className="aaos-rail-label">{label}</span></button>;
          })}
        </div>
      </SecondaryRail>
    {/* Keep sessions mounted across tabs; theme updates never key or recreate an editor. */}
    <section hidden={tab!=="originals"} data-context-surface="exchange-directory" aria-label="原件与转换" id="exchange-original" tabIndex={-1}>
      <section className="exchange-card exchange-intake-panel" data-business-glass-frame="peer"><OpticalLayer role="pane"/>{tab==="originals"&&contextHeader("导入资料")}
        <details className="exchange-first-steps"><summary>查看说明</summary><p>选择文件、文件夹、已清洗网页整理稿或手机收件。先确认保存原件；阅读、转换和知识整理在保存后由你选择。原件与提取结果分开保留，字节校验不等于内容真实性。</p><p>具体格式和软件互通能力请查看「互通资格」。本页不执行网址抓取、自动外发或自动转换。</p></details>
        <SingleOriginalImport importRequest={importRequest} onImported={receipt=>{imported.current=receipt;sourceEpoch.current++;setOriginal(null);setSourceError(null);setSourceBusy(false);setSourceMessage("");void refreshSources();
          // Fill the real detail pane with the just-confirmed original instead of
          // leaving an empty whole-column placeholder; the receipt pins the bytes.
          void openSource(receipt.source_id,undefined,receipt,false);}}
          onOpenSource={id=>{if(sourceTarget.current?.id===id&&sourceTarget.current?.pin?.sha256===imported.current?.sha256){if(pendingSourceEpoch.current!==null){sourceDetail.current?.scrollIntoView?.({block:"nearest"});return;}if(original){resultHeading.current?.focus();resultHeading.current?.scrollIntoView?.({block:"nearest"});return;}}void openSource(id,undefined,imported.current);}}
          onShowFolder={showFolder} onShowMobile={showMobile}/>
        <details ref={folderSection} className="exchange-folder-import" open={requestedBatch?true:undefined}><summary>批量导入文件夹</summary><p>最多 10000 项文件清单；先保留原件，再由你决定何时开始转换。关闭应用后，未上传的文件需重新选择。</p><FolderIngest onOpenSource={(id,job,revision)=>void openSource(id,job,revision===undefined?undefined:{source_id:id,sha256:revision})} onSelectRelations={onSelectRelations} requestedBatch={requestedBatch}/></details>
        <MobileMaterials panel={mobileSection} visible={tab === "originals"}
          onAdmitted={() => void refreshSources()}
          onOpen={(id, sha) => void openSource(id, undefined, {source_id:id, sha256:sha})}/>
      </section>
      <div className="exchange-columns" data-catalog-empty={hideUnusedDetail||undefined}><section className="exchange-card" data-business-glass-frame="peer"><OpticalLayer role="pane"/><div className="exchange-card-heading"><h3>原件目录</h3><Button data-context-command="refresh" disabled={sourceListBusy} onClick={()=>void refreshSources()}>刷新原件目录</Button></div>{sourceListError?<p role="alert">目录读取失败，{sourceListError.message}{sourcesLoaded?"；保留上次已读取的目录，最新状态待核对。刷新后可继续选择。":""}</p>:null}{sourceListBusy?<p role="status">{sourcesLoaded?"正在刷新原件目录，保留上次已读取内容…":"正在读取原件目录…"}</p>:null}
         <form className="exchange-result-actions" onSubmit={e=>{e.preventDefault();setSourceQuery(sourceFilter.trim());}}><Field ref={sourceSearch} data-context-command="search" data-context-label="搜索全部原件" label="搜索全部原件" value={sourceFilter} onChange={e=>setSourceFilter(e.target.value)} help="按名称或格式搜索全库，也可按编号精确定位。"/><Button type="submit" disabled={sourceListBusy}>搜索</Button>{sourceQuery?<Button type="button" onClick={()=>{setSourceFilter("");setSourceQuery("");sourceSearch.current?.focus();}}>清空筛选</Button>:null}</form>
         <ul className="exchange-object-list" ref={sourceRows} aria-label="原件目录列表">{sources.map(item=><li key={item.pin.id} data-context-surface="exchange-original" data-context-identity={JSON.stringify([item.pin.id,item.pin.revision])}><button data-context-command="details" data-context-label="查看原件及转换详情" aria-label={duplicateCaption(item.pin.id)?`${item.title} · ${duplicateCaption(item.pin.id)}`:undefined} aria-description={duplicateCaption(item.pin.id)?importedDate(item.created_at):undefined} aria-pressed={sourceTarget.current?.id===item.pin.id&&sourceTarget.current?.pin?.sha256===item.pin.revision} disabled={sourceListBusy||!!sourceListError} onClick={()=>openDirectorySource(item)}><span data-context-copy="复制原件名称">{item.title}</span>{duplicateCaption(item.pin.id)&&<small aria-hidden="true">{duplicateCaption(item.pin.id)}{importedDate(item.created_at)?` · ${importedDate(item.created_at)}`:""}</small>}</button></li>)}</ul>
         {directory.page?<div className="exchange-result-actions" aria-label="原件目录分页"><Button disabled={sourceListBusy||!!sourceListError||directory.index===0} onClick={()=>turnPage(directory.previous)}>上一页</Button><span aria-live="polite" aria-atomic="true">第 {directory.index+1} / {sourcePageCount} 页 · {directory.page.total} 份{sourceQuery?"匹配原件":"原件"}{sourceListError?"（上次读取）":""}</span><Button disabled={sourceListBusy||!!sourceListError||!directory.page.next_cursor} onClick={()=>turnPage(directory.next)}>下一页</Button></div>:null}{catalogEmpty?<p>还没有原件，请先导入资料。</p>:null}{directory.page?.total===0&&sourceQuery&&!sourceListBusy&&!sourceListError?<p>整个原件目录中没有匹配项。</p>:null}
         {original && directory.page && !sourceListError && !sourceListBusy && !sources.some(item=>
           item.pin.id===original.source.source_id && item.pin.revision===original.source.sha256) &&
           <p className="exchange-retained-pin">正在查看的原件不在本页，仍保留所选版本的详情。</p>}
         <details className="exchange-advanced"><summary>按编号定位原件（高级）</summary><form onSubmit={e=>{e.preventDefault();if(sourceId.trim())void openSource(sourceId.trim());}}><Field label="按原件编号定位" help="输入已知的精确编号，不按同名文件猜测。" value={sourceId} onChange={e=>setSourceId(e.target.value)} /><Button type="submit" disabled={!sourceId.trim()}>读取所选原件</Button></form>{duplicateReceipts.length>0?<RawReceiptButton label="同名原件目录身份" visibleLabel="核对同名原件身份" category="data" payload={{scope:"当前已读取页面",rows:duplicateReceipts}}/>:null}</details>
      </section><section ref={sourceDetail} className="exchange-card" data-context-surface="exchange-detail" data-context-identity={menuOriginal?JSON.stringify([menuOriginal.source.source_id,menuOriginal.source.source_revision,menuOriginal.source.sha256,menuOriginal.jobId??null]):undefined} data-business-glass-frame="peer" aria-label="原件及转换详情" data-detail-state={waitingForSource?"waiting":directoryErrorOnly?"directory-error":undefined} hidden={hideUnusedDetail} aria-busy={sourceBusy}><OpticalLayer role="pane"/>{sourceBusy?<div className="exchange-import-progress" role="status"><strong>{sourceStage==="metadata"?"正在确认原件身份与版本":sourceStage==="bytes"?"正在读取原件字节":"正在核对原件指纹"}…</strong><small>原件保存回执与详情读取分别确认；此处核对身份、版本与字节，不判断内容真伪。</small></div>:null}{sourceError?<><p role="alert">原件未核验：{sourceError.message}</p>{!original&&sourceTarget.current?<Button data-context-command={active?"retry":undefined} data-context-binding={JSON.stringify([sourceTarget.current.id,sourceTarget.current.jobId,sourceTarget.current.pin?.sha256])} onClick={retrySource}>重试读取同一原件</Button>:null}</>:null}{sourceMessage?<p role="status">{sourceMessage}</p>:null}
        {original?<><h3 ref={resultHeading} tabIndex={-1}>{original.original.name}</h3>{duplicateCaption(original.source.source_id)?<p>{duplicateCaption(original.source.source_id)}{importedDate(original.source.imported_at)?` · ${importedDate(original.source.imported_at)}`:""}</p>:null}<p>原文件校验通过 · {original.bytes.byteLength} 字节 · 已按核对时的版本固定保存</p><p className="exchange-action-reason">原件按所选版本读取、手动下载，不以转换结果替代，不自动外发。</p><div className="exchange-result-actions"><Button data-context-command={menuOriginal?"export":undefined} data-context-confirm="将下载已核对的固定原件。请在下载目录确认结果。" onClick={downloadOriginal}>下载已核对的原文件</Button>{onReadSource?<Button data-context-command={menuOriginal?"read":undefined} onClick={()=>onReadSource({source_id:original.source.source_id,source_revision:original.source.source_revision,sha256:original.source.sha256,job_id:original.jobId})}>阅读此原件与整理知识候选</Button>:null}</div><h3>派生正文、结构、定位与损失</h3>
        {pptxAdvice && <p className="exchange-action-reason">{pptxAdvice}</p>}
        <JobContent sourceId={original.source.source_id} sourceRevision={original.source.source_revision} name={original.original.name} pinnedJobId={original.jobId} readOnly/></>:sources.length > 0 && !sourceMessage && !sourceError && !sourceBusy ? <div className="exchange-detail-prompt">
          <Files size={34} strokeWidth={1.5} aria-hidden/>
          <h3>选择一份原件</h3>
          <p>从左侧目录选择文件，查看原件版本和转换结果，或下载原文件。</p>
        </div> : null}
        {directoryErrorOnly?<p>原件目录尚未读取，刷新原件目录后再选择查看详情。</p>:null}
        {sourceListError||sourceError||original?<details className="exchange-advanced"><summary>系统与诊断</summary><div className="exchange-diagnostic-actions">{sourceListError?<RawReceiptButton label="原件目录读取错误详情" payload={sourceListError.origin}/>:null}{sourceError?<RawReceiptButton label="原件读取错误详情" payload={sourceError.origin}/>:null}{original?<RawReceiptButton label="原件与处理任务详细信息" category="data" payload={{source_id:original.source.source_id,source_revision:original.source.source_revision,sha256:original.source.sha256,job_id:original.jobId}}/>:null}</div></details>:null}
      </section></div>
    </section>
    <section hidden={tab!=="documents"} data-context-surface="export-directory" aria-label="文档导出" id="exchange-export" tabIndex={-1}><div className="exchange-columns"><section className="exchange-card" data-business-glass-frame="peer"><OpticalLayer role="pane"/><div className="exchange-card-heading"><h3>选择已保存文档</h3><Button data-context-command="refresh" disabled={docsBusy} onClick={()=>void loadDocuments()}>刷新文档目录</Button></div>{docsError?<p role="alert">文档列表未更新，{docsError.message}</p>:null}{docsBusy?<p role="status">正在读取文档页面…</p>:null}<p>已读 {documents.length} / {count??"总数待确认"}</p><ul className="exchange-object-list">{documents.map(d=><li key={d.document_id} data-context-surface="export-document" data-context-identity={JSON.stringify([d.document_id,d.version,d.content_sha256])}><button data-context-command="inspect" data-context-label={"审阅导出范围 · V"+d.version} disabled={documentBusy} aria-pressed={saved?.document_id===d.document_id} onClick={()=>void openDocument(d.document_id,d)}>{documentDisplayTitle(d.title)}<small>第 {d.version} 版</small></button></li>)}</ul>{cursor?<button disabled={docsBusy} onClick={()=>void loadDocuments(cursor)}>加载更多文档</button>:null}{docsLoaded&&!docsBusy&&!docsError&&!documents.length?<p>当前列表没有文档。</p>:null}<details className="exchange-advanced"><summary>按编号定位文档（高级）</summary><form onSubmit={e=>{e.preventDefault();if(documentId.trim())void openDocument(documentId.trim());}}><Field label="按文档编号定位" help="输入已知的精确编号，只读取当前已保存版本。" disabled={documentBusy} value={documentId} onChange={e=>setDocumentId(e.target.value)} /><Button type="submit" disabled={documentBusy||!documentId.trim()}>读取已保存文档</Button></form></details></section>
      <section className="exchange-card" data-business-glass-frame="peer" aria-label="导出范围审阅"><OpticalLayer role="pane"/>{tab==="documents"&&contextHeader("审阅导出范围")}
        <div className="exchange-review-body" data-business-scroll-owner="export-review" role="region" aria-label="文档版本与导出操作" tabIndex={0}>
        {documentBusy?<p role="status">读取或核验当前已保存版本…</p>:null}{documentError?<p role="alert">{saved ? `导出未确认：${documentError.message}` : documentError.missing ? "没找到这份文档，请核对编号。" : `读取失败：${documentError.message}`}</p>:null}{documentMessage?<p role="status">{documentMessage}</p>:null}{saved?<><h4>{documentDisplayTitle(saved.title)}</h4><p>已保存第 {saved.version} 版{saved.source_id ? "，关联原件" : "，无关联原件"}。{saved.source_id ? (saved.source_revision && /^[a-f0-9]{64}$/.test(saved.source_revision) ? "已按保存时的原件版本固定引用。" : "原件引用版本待确认。") : null}</p>
        <div className="exchange-export-actions" data-context-surface="export-options" data-context-identity={JSON.stringify([saved.document_id,saved.version,saved.content_sha256,format])}><Select label="导出格式" disabled={documentBusy} value={format} onChange={e=>{setFormat(e.target.value as "markdown"|"obsidian");setProof(null);setDocumentMessage("");}}><option value="markdown">Markdown</option><option value="obsidian">Obsidian Markdown（包含来源信息）</option></Select><button data-context-command="inspect" disabled={documentBusy} onClick={()=>void prepareExport()}>检查导出内容</button>{onOpenListedDocument?<button data-context-command="open" disabled={documentBusy} onClick={()=>onOpenListedDocument(saved)}>打开文档继续编辑</button>:null}</div>
      {proof?<section aria-label="核验导出结果"><p>已核对第 {proof.version} 版的 {proof.format === "obsidian" ? "Obsidian Markdown" : "Markdown"} 导出内容。</p><div className="exchange-download-actions"><button onClick={()=>downloadFile("document.md")}>下载 document.md</button><button onClick={()=>downloadFile("manifest.json")}>下载完整 manifest.json</button></div><h4>导出可能丢失的内容</h4><ul>{(object(JSON.parse(proof.files.find(f=>f.path==="manifest.json")!.content)).loss as unknown[]).map((v,i)=><li key={i}>{String(object(v).message)}</li>)}</ul></section>:null}<p>请保留同版本的两个文件，媒体仅含引用；由你手动下载，不自动发送给其他软件。</p><details className="exchange-review-preview" key={saved.document_id+":"+saved.version}>
        <summary>预览第 {saved.version} 版正文</summary>
        <p className="exchange-projection">{saved.text_projection}</p>
      </details>
      <details><summary>查看说明</summary><p>Markdown 供阅读。完整记录保留文档结构、属性、引用位置和损失说明。导出不能代替工作区备份。</p></details></>:!documentBusy?<p>请选择已保存的文档。</p>:null}
      {docsError||documentError||saved||proof?<details className="exchange-advanced"><summary>系统与诊断</summary><div className="exchange-diagnostic-actions">{docsError?<RawReceiptButton label="文档目录读取错误详情" payload={docsError.origin}/>:null}{documentError?<RawReceiptButton label="文档读取与导出错误详情" payload={documentError.origin}/>:null}{saved?<RawReceiptButton label="文档与来源详细信息" category="data" payload={{document_id:saved.document_id,version:saved.version,content_sha256:saved.content_sha256,source_id:saved.source_id,source_revision:saved.source_revision}}/>:null}{proof?<RawReceiptButton label="导出核对详细信息" category="data" payload={proof}/>:null}</div></details>:null}
        </div>
      </section></div>
      <PortableDocumentExchange saved={saved} onImported={id=>{void loadDocuments();void openDocument(id);}}/>
    </section>
    <section hidden={tab!=="teaching"} id="exchange-teaching" tabIndex={-1} aria-label="人工教学交换" className="exchange-card exchange-contained-work" data-business-glass-frame="peer"><OpticalLayer role="pane"/>{tab==="teaching"&&contextHeader("人工教学交换")}
      <div className="exchange-contained-scroll" role="region" tabIndex={0} aria-label="教学交换内容" data-business-scroll-owner="exchange-teaching">
        <p>检查选中的交换文件，或从已有记录中选择已授权的导出对象。</p><CanonicalTeachingSpace pageId="16" embeddedExchange onOpenPage={onOpenPage} onTrail={teachingTrail}/>
      </div>
    </section>
    <section hidden={tab!=="qualification"} aria-label="四类互通资格" className="exchange-card exchange-contained-work" data-business-glass-frame="peer"><OpticalLayer role="pane"/>{tab==="qualification"&&contextHeader("分别核验四类互通目标",<><Button variant="secondary" onClick={returnFromQualification}>返回{tabs.find(([id])=>id===priorQualificationTab.current)?.[1]}</Button>{parentReturn}</>)}
      <div className="exchange-contained-scroll" role="region" tabIndex={0} aria-label="互通方向与历史" data-business-scroll-owner="exchange-qualification">
        <div className="exchange-qualification">
          {interoperability.map(([name,status,detail])=>
            <article className="exchange-qualification-item" key={name}>
              <h4>{name}</h4><strong>{qualificationLabel[status]}</strong><p>{detail}</p>
            </article>)}
        </div>
        <p>按平台和方向查找历史记录。使用前核对版本、安装与权限，迁移前保留可恢复的备份。</p>
        {tab==="qualification"&&<FutureHostBoundary page="P16" anchor="exchange.directionInspector"
      active={active&&!sourceBusy&&!documentBusy} scope={futureHost.scope}
      object={priorQualificationTab.current==="originals"&&!sourceError?fixedSourceObject("exchange-source",original?.source):priorQualificationTab.current==="documents"&&!documentError?fixedDocumentObject("document",saved):null}
      objectScope={priorQualificationTab.current==="originals"&&!sourceError?futureHost.scopeOf(original):priorQualificationTab.current==="documents"&&!documentError?futureHost.scopeOf(saved):null}/>}
        <CompatibilityDirectionDirectory request={qualificationRequest}/>
      </div>
    </section>
  </section>;
}

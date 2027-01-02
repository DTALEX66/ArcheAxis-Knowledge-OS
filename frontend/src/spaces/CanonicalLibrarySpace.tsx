import { ReaderContentModes } from "../components/ReaderContentModes";
import { reportGuideReceipt } from "../presentation/guideReceipts";
import { FutureHostBoundary, useFutureHostReadBasis, libraryDirectoryObject, fixedDocumentObject, fixedSourceObject } from "../components/FutureHostBoundary";
import { readResourceScope, sameScope } from "../api/personalResources";
import { OpticalLayer } from "../design-system/OpticalLayer";
import { Button, Field, PageHeader, RailBranch, SecondaryRail, Toolbar, type RailItem } from "../design-system/shell";
import { AaosSelect } from "../design-system/AaosSelect";
import { ContentMeta, ContextDisclosure, InlineTaskContext } from "../design-system/ContentContext";
import {GlassSurface} from "../design-system/GlassSurface";
import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { useReaderClassroom } from "./ReaderClassroom";
import { MaterialReview } from "../components/MaterialReview";
import { reviewLabels, sourceKey, useMaterialVisit, type Review } from "../presentation/materialVisit";
import { orderLoadedLibrary, type LibraryTitleOrder } from "../presentation/libraryTitleOrder";
import {isStudyRecord,StudyRecordReader} from "../components/StudyRecordReader";
import { savedSubtitleOutputs, subtitleLocation, subtitleTiming } from "../presentation/subtitleLocation";
import {MaterialQuestionPanel} from "../components/MaterialQuestionPanel";
import {DeepTutorLearningPanel} from "../components/DeepTutorLearningPanel";
import {ConversationPanel} from "../components/ConversationPanel";
import { useAaosConfirm } from "../design-system/AaosPrimitives";
import { SheetWindowTable } from "../components/ResearchSheet";
import { sheetAddress } from "../presentation/sheetAddress";
import { citationSurface, revealCitation, visibleCitation } from "../presentation/citationVisibility";
import {useCoreReadingPlace} from "../presentation/useCoreReadingPlace";
import {useDisplayedDocument, useOriginalView} from "../presentation/readerView";
import {matchesPinnedLocator,pdfLinePage,sameReadingValue,type ReadingPin,type ReadingScope} from "../presentation/coreReadingPlace";
import { type Place, odsCellFromPosition, readOdsWindow, type OdsWindow, readPinnedSource, resolvePosition, citationLabel, verifiedPdfPageCount } from "../presentation/readingPlace";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { documentWriteFailure, useDocumentWriteLease } from "../workspace/documentSessions";
import { useDraftOwner } from "../workspace/draftProtection";
import { useDraftRecoverySource } from "../workspace/draftRecovery";
import type { WorkingDraft, WorkingEditor, PendingOriginal } from "../presentation/coreWorkingState";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { DocumentJournalError } from "../presentation/documentSaveStage";
import { confirmedImport } from "../presentation/importReceipt";
import { downloadBytes, sameValue, sha256 } from "../presentation/exchangeProof";
import { JOURNEY_NAMESPACE, JOURNEY_SCHEMA } from "../presentation/deepTutorJourney";
import { assertCanvasBudget, assertCanvasOriginalSize, confirmCanvasDocument, isCanvasEditor, isCanvasSource, mappedCanvasTexts, prepareCanvasDocument, verifiedCanvas, verifyCanvasExport, withCanvasEdgeEndpoints, withCanvasNodeGeometry, withCanvasNodeInFront, type CanvasSource } from "../presentation/canvasDocument";
import { preserveBlockIdentities } from "../presentation/blockIdentity";
import { CanvasDocumentPanel } from "../components/CanvasDocumentPanel";
import { FullOriginalDirectory } from "./FullOriginalDirectory";
import { lazy, Suspense, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Bookmark, Layers, PencilLine, Library, Link2, Network, History, PanelsTopLeft, BookOpen, GraduationCap, ArrowLeftRight } from "lucide-react";
import { SubRipReader, subRipPreview } from "../components/subRipPreview";
import type { JSONContent } from "@tiptap/core";
import { coreCommand } from "../api/core";
import { parseAiAsset, parseAssetGrant } from "../api/aiAssets";
import { assertCoreDto, type MachineRubricDto } from "../api/generated/core-contract";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import {TagNavigation,SavedDocumentMetadata,matchesTag} from "../components/DocumentTags";
import { DocumentEmbeds, isSiyuanCliArchiveEditor } from "../components/DocumentEmbeds";
import { ReaderVersionTimeline } from "../components/ReaderVersionTimeline";
import { DocumentBacklinks } from "../components/DocumentBacklinks";
import { CollectionPanel } from "../components/CollectionPanel";
import { ObsidianBasesReading } from "../components/ObsidianBasesReading";
import { DocumentSnapshot } from "../components/DocumentSnapshot";
import { PortableDocumentExchange } from "../components/PortableDocumentExchange";
import type { SourceDto, DocumentDto, DocumentSummaryDto, DocumentsListDto, OriginalDto, AnchorDto, DocumentExportDto, RevisionBasisDto } from "../api/generated/core-contract";
import { MediaReader } from "../components/MediaReader";
import type { EpubPosition } from "../components/EpubParagraphs";
import { JobContent } from "../components/JobContent";
import { OriginalTextCitation } from "../components/OriginalTextCitation";
import {OcrImageReader,type OcrImageSeek} from "../components/OcrImageReader";
import { CheckPanel } from "../components/CheckPanel";
import { PdfPageRecognition } from "../components/PdfPageRecognition";
import { IngestRelationsPanel } from "../components/IngestRelationsPanel";
import {verifiedSource,type FolderBatchSelection,type FolderMemberSelection} from "../presentation/ingestRelations";
import { FolderIngest } from "../components/FolderIngest";
import "../components/content.css";
import "./stitch-library.css";
import "./tide-reader.css";
import type { InspectionHandler } from "../components/Inspector";
import type { ObjectTrailLevel } from "../components/NavTrail";
import { coreFailureReason, failureMessage } from "../presentation/labels";
import { confirmOriginalNote, prepareOriginalNote, OriginalNoteRefused, type OriginalNoteAttempt } from "../presentation/originalNoteWrite";

// PDF.js is a large renderer and is needed only when the selected original is a PDF.
const PdfReader = lazy(() => import("../components/PdfReader").then(module => ({ default: module.PdfReader })));
// Tiptap/ProseMirror are needed only after a versioned document is selected.
const DocumentEditor = lazy(() => import("../components/DocumentEditor").then(module => ({ default: module.DocumentEditor })));

import type { SourceJourneyTarget, CandidateJourneyTarget } from "../presentation/sourceJourney";


// Exact reserved records use dedicated business writers. No generic lease
// does not mean write permission. Never classify by title or namespace prefix.
const ownedRecordRoutes = {
  archeaxis_scene_position:"06", archeaxis_imported_course_position:"06",
  archeaxis_ai_asset:"13", archeaxis_machine_rubric:"14", archeaxis_asset_context_grant:"13"
} as const;
type OwnedRecordKey=keyof typeof ownedRecordRoutes;
function ownedRecordKeys(editor:unknown):OwnedRecordKey[]{
  const attrs=(editor as JSONContent|undefined|null)?.attrs;
  return attrs&&typeof attrs==="object"?(Object.keys(ownedRecordRoutes) as OwnedRecordKey[]).filter(key=>Object.prototype.hasOwnProperty.call(attrs,key)):[];
}
function recordOwnerRoute(record:DocumentDto|null|undefined){
  const routes=[...new Set(ownedRecordKeys(record?.editor_json).map(key=>ownedRecordRoutes[key]))];
  return routes.length===1?routes[0]:null;
}
function validDocumentIdentity(value:DocumentDto,id:string){
  return value.document_id===id&&Number.isSafeInteger(value.version)&&value.version>=1&&/^[a-f0-9]{64}$/.test(value.content_sha256);
}
function fixedHistoryIdentity(value:DocumentDto,base:DocumentDto,version:number){
  return validDocumentIdentity(value,base.document_id)&&value.version===version
    &&(version!==base.version||value.content_sha256===base.content_sha256);
}

// A bounded text comparison. Keep the full, unchanged versions underneath.
function VersionChanges({before,after}:{before:string;after:string}){
  if(before===after)return <p>两版正文相同。属性和附件请分别核对。</p>;
  let start=0,tail=0;
  while(start<Math.min(before.length,after.length)&&before[start]===after[start])start++;
  if(start>0&&/[\uD800-\uDBFF]/.test(before[start-1]))start--;
  while(tail<Math.min(before.length,after.length)-start&&before[before.length-1-tail]===after[after.length-1-tail])tail++;
  if(tail>0&&/[\uDC00-\uDFFF]/.test(before[before.length-tail]))tail--;
  const excerpt=(value:string)=>{
    const end=value.length-tail;
    const part=value.slice(start,Math.min(start+500,end));
    return end-start>500?part.replace(/[\uD800-\uDBFF]$/,"")+"…":part;
  };
  const oldText=excerpt(before),newText=excerpt(after);
  return <section className="version-delta" aria-label="两版正文变化">
    <h5>{!oldText?"新增正文":!newText?"移除正文":"正文变动范围"}</h5>
    {oldText&&<p>原来　<del>{oldText}</del></p>}
    {newText&&<p>现在　<mark>{newText}</mark></p>}
    <small>省略相同的开头和结尾。多处修改之间可能包含未改文字，长内容请看完整正文。</small>
  </section>;
}

function libraryDraftEntries(drafts:Record<string,WorkingDraft> = {}) {
  // DeepTutor and the global working state protect the journal; the reader owns ordinary document drafts.
  return Object.entries(drafts).filter(([,draft])=>{
    const journal:unknown=draft.editor_json.attrs?.[JOURNEY_NAMESPACE];
    return !(journal && typeof journal==="object" && !Array.isArray(journal) && "schema" in journal && journal.schema===JOURNEY_SCHEMA);
  });
}

type ReadingSessionView=NonNullable<ReturnType<typeof useCoreReadingPlace>>;
function ReadingPlaceActions({reading,pin,verify,savedLabel,bookmark}:{
  bookmark?:boolean;
  reading:ReadingSessionView;
  pin:ReadingPin|null;
  verify:(locator:Record<string,unknown>)=>boolean;
  savedLabel:string;
}){
  const {session,phase,snapshot}=reading;
  const [notice,setNotice]=useState<{text:string;error:boolean;view:ReadingSessionView["snapshot"]}|null>(null);
  const [conflictScope,setConflictScope]=useState<ReadingScope|null>(null);
  const conflict=conflictScope!==null&&conflictScope===session.getScope();
  const note=useRef<HTMLElement>(null);
  const focusResult=useRef(false);
  const visible=conflict&&phase==="ready"
    ?{text:"阅读位置已变更。要从这里继续，请重新选择后再保存。",error:true}
    :notice?.view===snapshot?notice:null;
  useEffect(()=>{
    if(!focusResult.current||!visible)return;
    focusResult.current=false;
    if(document.activeElement===document.body)note.current?.focus();
  },[visible]);
  async function save(){
    if(!pin||conflict)return;
    const scope=session.getScope();
    setNotice(null);
    const result=await session.save(pin,verify);
    if(session.getScope()!==scope)return;
    if(result==="conflict"){
      setConflictScope(scope);
      return;
    }
    const text=result==="saved"?savedLabel:
      result==="rejected"?"此位置未保存，之前的阅读位置保留。":
      result==="not-ready"?"阅读位置还没核对，暂不能保存。":"保存结果尚未核对，请重新核对阅读位置。不会自动重试。";
    setNotice({text,error:result!=="saved",view:session.getSnapshot().snapshot});
  }
  async function recheck(){
    const scope=session.getScope();
    setNotice(null);
    await session.refresh();
    if(session.getScope()!==scope)return;
    const {phase,snapshot:current}=session.getSnapshot();
    // A fresh read proves where Continue points now, not who wrote that position.
    const matches=phase==="ready"&&current?.status==="resumable"&&pin&&
      sameReadingValue(current.place,pin)&&current.locator&&verify(current.locator);
    const text=phase!=="ready"?"暂时无法核对阅读位置，请稍后再试。":
      matches?"已核对，工作台可从这里继续。":"当前续读位置与这里不一致，未再次保存。";
    focusResult.current=true;
    setNotice({text,error:!matches,view:current});
  }
  return <>
    <button type="button" data-context-surface={pin?.kind==="pdf_page"?undefined:"reading-position"} data-context-command="save" data-context-binding={JSON.stringify([pin,snapshot?.revision,snapshot?.restore_epoch])} data-context-reason={conflict?"请先重新选择位置":!pin?"请选择已核对的位置":"正在核对阅读位置"} disabled={!pin||conflict||phase!=="ready"} onClick={()=>void save()}>{bookmark && <Bookmark size={16} aria-hidden/>}保存阅读位置</button>
    {conflict&&phase==="ready"&&<button type="button" onClick={()=>{
      setConflictScope(null);
      focusResult.current=true;
      setNotice({text:"已选择这里，尚未保存。",error:false,view:snapshot});
    }}>重新选择这里</button>}
    {(phase==="unknown"||phase==="unavailable")&&<button type="button" data-context-surface="reading-check" data-context-command="refresh" onClick={()=>void recheck()}>重新核对阅读位置</button>}
    {visible&&<small tabIndex={-1} ref={note} role={visible.error?"alert":"status"}>{visible.text}</small>}
  </>;
}

/** Only a Core-verified complete page inventory plus this PDF.js finished draw
 * can save a page bookmark; no OCR child count or client-only page claim. */
function BookmarkablePdfReader({source,bytes,page,onPageChange,focusRequest,expectedPageCount,onRendered}:{
  source:SourceDto;bytes:Uint8Array;page:number;onPageChange:(page:number)=>void;
  focusRequest:number;expectedPageCount?:number;
  onRendered?:(bytes:Uint8Array,page:number)=>void;
}){
  const reading=useCoreReadingPlace();
  const scope=reading?.session.getScope();
  const identity=scope&&source.source_revision===source.sha256
    ?JSON.stringify([scope.workspace_id,scope.restore_epoch,source.source_id,source.source_revision]):null;
  const [recheck,setRecheck]=useState(0);
  const [proof,setProof]=useState<{key:string;pageCount:number|null;attempt:number}>();
  useEffect(()=>{
    if(!identity)return;
    let active=true;
    void verifiedPdfPageCount(source).then(pageCount=>{
      if(active)setProof({key:identity,pageCount,attempt:recheck});
    }).catch(()=>{
      if(active)setProof({key:identity,pageCount:null,attempt:recheck});
    });
    return ()=>{active=false;};
  },[identity,recheck]);
  const current=proof?.key===identity&&proof?.attempt===recheck?proof:undefined;
  const count=current?.pageCount;
  return <>
    <PdfReader bytes={bytes} page={page} onPageChange={onPageChange} focusRequest={focusRequest}
      expectedPageCount={expectedPageCount} onRendered={onRendered}
      pageActions={(visiblePage,actualCount)=>reading&&count!==null&&count!==undefined
        ? count===actualCount
          ? <ReadingPlaceActions key={JSON.stringify([identity,visiblePage,count])} reading={reading}
              pin={{kind:"pdf_page",source_id:source.source_id,source_revision:source.source_revision,page:visiblePage}}
              verify={locator=>sameReadingValue(locator,{type:"pdf_page",source_revision:source.source_revision,page:visiblePage,page_count:actualCount})}
              savedLabel="已保存固定 PDF 当前页，下次可从工作台继续；不保存行位置。"/>
          : <small role="alert">阅读器页数与已核对回执不符，不能保存当前页。</small>
        : null}/>
    {!identity ? <small>当前工作区身份未核对，暂不能保存 PDF 页。</small>
      : !current ? <small role="status">正在核对可保存的 PDF 页数…</small>
      : count===null ? <div><small>未核对到可保存的 PDFium 页数；仍可阅读，暂不能保存当前页。完成转换后可重新核对。</small>
          <button type="button" onClick={()=>setRecheck(n=>n+1)}>重新核对页数</button></div>:null}
  </>;
}

function SavedParagraph({doc}:{doc:DocumentDto}) {
  const reading=useCoreReadingPlace();
  const [selected,select]=useState("");
  if (!reading) return null;
  const blocks=doc.blocks?.filter(block=>block.kind==="paragraph" && block.text_projection.trim() && block.block_id) ?? [];
  if (!blocks.length) return null;
  const index=blocks.findIndex(block=>block.block_id===selected);
  return <div className="orbit-paragraph-pin">
    <label>已保存版本 V{doc.version}
      <select aria-label="保存版本中的段落" value={selected} onChange={e=>select(e.target.value)}>
        <option value="">选择阅读段落</option>
        {blocks.map((block,i)=><option key={block.block_id} value={block.block_id}>第 {i+1} 段 · {block.text_projection.slice(0,32)}</option>)}
      </select>
    </label>
    <ReadingPlaceActions key={selected} reading={reading}
      pin={index<0?null:{kind:"document",document_id:doc.document_id,version:doc.version,content_sha256:doc.content_sha256,block_id:selected}}
      verify={locator=>locator.type==="paragraph"&&locator.block_id===selected&&locator.paragraph===index+1}
      savedLabel={"已保存阅读位置 · V"+doc.version+" 第 "+(index+1)+" 段"}/>
  </div>;
}

export type ReaderFocusRequest={documentId:string;claim:()=>boolean;cancel:()=>void};
type LibraryProps = {onOpenModelSettings?:()=>void;futureHostActive?:boolean;originalDirectoryActive?:boolean;parentReturn?:ReactNode;onReturnLibrary?:()=>void;activationRevision?:number;initialSourceTarget?:SourceJourneyTarget;onReadSource?:(target:SourceJourneyTarget)=>boolean;onReturnToCourse?:()=>void;purpose?:"library"|"reader"|"history";onOpenDocument?:(id:string,trigger?:HTMLButtonElement)=>void;onOpenListedDocument?:(row:DocumentSummaryDto,trigger?:HTMLButtonElement)=>void;onOpenImport?:()=>void;onOpenFolderBatch?:(selection:FolderBatchSelection)=>void;onLibraryView?:(page:string)=>void;onKnowledge?:(target?:CandidateJourneyTarget)=>void;initialDocumentId?:string;documentOpenRequest?:number;readerActive?:boolean;expectedInitialDocument?:Pick<DocumentSummaryDto,"document_id"|"version"|"content_sha256">;readerFocusRequest?:ReaderFocusRequest;onDirtyChange?:(dirty:boolean)=>void;onInspect?:InspectionHandler;onOpenCapability?:(id:string)=>void;navigation?:{section:string;sequence:number;explicit?:boolean};onTrail?:(levels:readonly ObjectTrailLevel[])=>void;onOpenReference?:(reference:import("../api/generated/core-contract").ObjectReferenceDto)=>void;knowledgeLedger?:{expanded:boolean;onToggle:()=>void;panel:ReactNode}};

type LibraryNavigationProps = Pick<LibraryProps,"purpose"|"onLibraryView"> & {toolPage?:string;className?:string};

function LibraryToolGroup({purpose,onLibraryView,toolPage}:LibraryNavigationProps) {
  if(!onLibraryView)return null;
  const libraryTool = (item: RailItem) => <button key={item.key} type="button" className="aaos-rail-item"
    aria-current={item.current ? "page" : undefined} onClick={item.onSelect} title={item.label}>
    {item.icon ? <item.icon size={18} aria-hidden/> : null}<span className="aaos-rail-label">{item.label}</span>
  </button>;
  return <>
    {libraryTool({key:"02",label:"资料与知识",icon:Library,current:purpose==="library"&&!toolPage,onSelect:()=>onLibraryView("02")})}
    <RailBranch label="阅读与校对" icon={BookOpen} current={!toolPage&&(purpose==="reader"||purpose==="history")}>
      <div className="aaos-rail-list">
        {libraryTool({key:"03",label:"阅读与编辑",icon:BookOpen,current:!toolPage&&purpose==="reader",onSelect:()=>onLibraryView("03")})}
        {libraryTool({key:"20",label:"版本与历史",icon:History,current:!toolPage&&purpose==="history",onSelect:()=>onLibraryView("20")})}
      </div>
    </RailBranch>
    <RailBranch label="关系与来源" icon={Network} current={!!toolPage}>
      <div className="aaos-rail-list">
        {libraryTool({key:"04",label:"双链与图谱",icon:Network,current:toolPage==="04",onSelect:()=>onLibraryView("04")})}
        {libraryTool({key:"21",label:"画布与表达",icon:PanelsTopLeft,current:toolPage==="21",onSelect:()=>onLibraryView("21")})}
      </div>
    </RailBranch>
    {libraryTool({key:"16",label:"导入导出与互通",icon:ArrowLeftRight,onSelect:()=>onLibraryView("16")})}
  </>;
}

export function LibraryReaderNavigation({purpose,onLibraryView,toolPage,className}:LibraryNavigationProps) {
  if(!onLibraryView)return null;
  return <SecondaryRail className={className??"tide-section-rail"} title="资料库" label="资料导航">
    <LibraryToolGroup purpose={purpose} onLibraryView={onLibraryView} toolPage={toolPage}/>
  </SecondaryRail>;
}

export function CanonicalLibrarySpace(props:LibraryProps) {
  const purpose = props.purpose==="reader" || props.purpose==="history" ? props.purpose : "library";
  const result=useLibraryWorkspace({...props,purpose});
  return "model" in result ? <p role="alert">资料库视图暂时不可用，请返回工作台后重试。</p> : result;
}

// Rendering belongs to a registered page. The shared controller contains no standalone form.
export function useLibraryWorkspace({onOpenModelSettings,parentReturn,onReturnLibrary,activationRevision,initialSourceTarget,onReadSource,onReturnToCourse,purpose,onOpenDocument,onOpenListedDocument,onOpenImport,onOpenFolderBatch,onLibraryView,onKnowledge,initialDocumentId,documentOpenRequest,readerActive=true,expectedInitialDocument,readerFocusRequest,onDirtyChange,onInspect,onOpenCapability,navigation,onTrail,onOpenReference,knowledgeLedger,futureHostActive=false,originalDirectoryActive=true}:LibraryProps) {
  const futureHost=useFutureHostReadBasis();
  const workingContext=useOptionalCoreWorkingState();
  const coreReading=useCoreReadingPlace();
  const closeTabConfirm=useAaosConfirm();
  // Core working-state persistence belongs to the verified formal desktop host.
  // Browser presentation fixtures do not obtain a native persistence receipt.
  const working=window.__TAURI__?.core?.invoke?workingContext:null;
  const canvasDraftReady=working?.status==="ready"&&!working.server?.recovery_requires_confirmation;
  const canvasEditBlocked = working && (!working.server || working.server.recovery_requires_confirmation
    || ["loading", "blocked", "recovery"].includes(working.status));
  const workingNow=useRef(working);workingNow.current=working;
  const savedJournalPending=useRef(new Map<string,{sent:WorkingDraft;version:number}>());
  const librarySearch = useRef<HTMLInputElement>(null);
  const visit=useMaterialVisit();
  const initialList=purpose==="library"?visit.list.current:undefined;
  const [documentSearch,setDocumentSearch]=useState(initialList?.query??"");
  const [selectedTag,setSelectedTag]=useState(initialList?.tag??"");
  const [contentFilter,setContentFilter]=useState<"all"|"sources"|"original"|"linked"|"collection">(initialList?.content??"all");
  const [originalQuery,setOriginalQuery]=useState(initialList?.originalQuery??"");
  const fullOriginalView=purpose==="library"&&contentFilter==="sources";
  const [reviewFilter,setReviewFilter]=useState<"all"|Review>(initialList?.review??"all");
  const [formatFilter,setFormatFilter]=useState(initialList?.format??"");
  const [selectedRow,setSelectedRow]=useState(initialList?.selected??"");
  const [titleOrder,setTitleOrder]=useState<LibraryTitleOrder>(initialList?.titleOrder??"listed");
  const results=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(purpose==="library")visit.list.current={selected:selectedRow,query:documentSearch,tag:selectedTag,content:contentFilter,review:reviewFilter,format:formatFilter,originalQuery,titleOrder};
  },[purpose,selectedRow,documentSearch,selectedTag,contentFilter,reviewFilter,formatFilter,originalQuery,titleOrder,visit.list]);
  function moveInList(event:import("react").KeyboardEvent,fromSearch=false){
    if(event.nativeEvent.isComposing||event.nativeEvent.keyCode===229||event.defaultPrevented||event.altKey||event.metaKey||event.ctrlKey||event.shiftKey)return;
    if(fromSearch&&event.key==="Escape"){event.preventDefault();clearFilters();return;}
    if(event.key!=="ArrowDown"&&event.key!=="ArrowUp"&&!(fromSearch&&event.key==="Enter"))return;
    const rows=Array.from((fullOriginalView?sourceNavigation.current:results.current)?.querySelectorAll<HTMLButtonElement>("button[data-open-row]:not(:disabled)")??[])
      .filter(row=>!row.closest("details:not([open]),[hidden],[inert]"));
    const current=rows.indexOf(event.target as HTMLButtonElement);
    if(!rows.length||(!fromSearch&&current<0))return;
    event.preventDefault();
    const next=fromSearch?(event.key==="ArrowUp"?rows.length-1:0):Math.max(0,Math.min(rows.length-1,current+(event.key==="ArrowDown"?1:-1)));
    rows[next].focus();
  }
  const [showSource,setShowSource] = useState(false);
  const [candidateEditing,setCandidateEditing]=useState(false);
  const [showVersions,setShowVersions] = useState(purpose === "history");
  const comparison=useRef<HTMLElement>(null);
  const versionButton=useRef<HTMLButtonElement>(null);
  const practiceButton=useRef<HTMLButtonElement>(null);
  const citationButton=useRef<HTMLButtonElement>(null);
  const sourceEvidence=useRef<HTMLDetailsElement>(null);
  const parseButton=useRef<HTMLButtonElement>(null);
  const readerPanelTrigger = useRef<HTMLButtonElement | null>(null);
  const [showReaderDetails,setShowReaderDetails] = useState(purpose === "history");
  const readerDetailsId=useId();
  const [sources, setSources] = useState<SourceDto[]>([]);
  const [libraryBootSettled,setLibraryBootSettled] = useState(false);
  const [sourcePage, setSourcePage] = useState(0);
  const [documents, setDocuments] = useState<DocumentSummaryDto[]>([]);
  const [nextDocumentCursor, setNextDocumentCursor] = useState<string | null>(null);
  const [loadingDocuments, setLoadingDocuments] = useState(false);
  const documentPageInFlight = useRef(false);
  const documentSnapshotCount = useRef<number | null>(null);
  const consumedDocumentCursors = useRef(new Set<string>());
  const libraryMounted = useRef(true);
  const detailRequest = useRef(0);
  const [detailError,setDetailError] = useState("");
  useEffect(()=>{
    ++detailRequest.current;
    setDetailError("");
  },[originalDirectoryActive,activationRevision,contentFilter]);
  const listGeneration = useRef(0), listRefreshInFlight = useRef(false);
  const [listSnapshot,setListSnapshot] = useState(0);
  const sourceTargetKey=initialSourceTarget?JSON.stringify([initialSourceTarget.source_id,initialSourceTarget.source_revision,initialSourceTarget.sha256,initialSourceTarget.folder_member,initialSourceTarget.research_origin,initialSourceTarget.pdfPage,initialSourceTarget.pdfPageCount,initialSourceTarget.resume,initialSourceTarget.originalOnly]):null;
  const sourceTargetAttempt=useRef<{key:string|null;navigation:number;editing:number;pending:boolean;consumed:boolean;retry?:boolean}|null>(null);
  const listHasSnapshot=useRef(false);
  const [refreshingLists,setRefreshingLists] = useState(true);
  const [listError,setListError] = useState<string|null>(null);
  const [listFailure,setListFailure] = useState<{origin:unknown}|null>(null);
  const [openedDocuments, setOpenedDocuments] = useState<DocumentSummaryDto[]>([]);
  const [relationSelection,setRelationSelection]=useState<FolderMemberSelection|null>(null);
  const [relationToolsOpen,setRelationToolsOpen]=useState(false);
  const relationPending=useRef(false);
  const [folderJob,setFolderJob]=useState<{source_id:string;job_id?:string}|null>(null);
  const [source, setSource] = useState<SourceDto | null>(null);
  const [original, setOriginal] = useState<OriginalDto | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [documentSource, setDocumentSource] = useState<SourceDto | null>(null);
  const [documentOriginal, setDocumentOriginal] = useState<OriginalDto | null>(null);
  const [documentBytes, setDocumentBytes] = useState<Uint8Array | null>(null);
  const [document, setDocument] = useState<DocumentDto | null>(null);
  const classroom=useReaderClassroom(JSON.stringify([purpose,initialDocumentId,document?.document_id,document?.version,
    document?.content_sha256,workingContext?.server?.workspace_id,workingContext?.server?.restore_epoch,workingContext?.server?.recovery_requires_confirmation]));
  const [showReaderLearning,setShowReaderLearning] = useState(false);
  const [blockedStudyKey,setBlockedStudyKey] = useState<string | null>(null);
  const [readerLearningSnapshot,setReaderLearningSnapshot] = useState<DocumentDto | null>(null);
  const dirtyOwner=useDraftOwner("library");
  const [documentDrafts, setDocumentDrafts] = useState<Record<string, {content:JSONContent;baseVersion:number}>>(()=>Object.fromEntries(libraryDraftEntries(working?.state.drafts).map(([id,draft])=>[id,{content:structuredClone(draft.editor_json),baseVersion:draft.base_version}])));
  const documentDraftsRef = useRef(documentDrafts);
  documentDraftsRef.current = documentDrafts;
  const dirtyDocumentIds = useRef(new Set(Object.keys(documentDrafts)));
  const noteAttempt=useRef<OriginalNoteAttempt|null>(null);
  // Only a newly prepared, never-dispatched Canvas request may POST. Restored or
  // uncertain requests use fixed-version readback, even from the generic retry UI.
  const canvasMayCreate=useRef<string|null>(null);
  const [noteUncertain,setNoteUncertain]=useState(false);
  const [anchors, setAnchors] = useState<AnchorDto[]>([]);
  const [sourceReadAux,setSourceReadAux] = useState<{key:string; anchorsUnavailable:boolean; linkedDocumentUnavailable:boolean; linkDocument:boolean; originalOnly:boolean}|null>(null);
  const auxiliary = source && sourceReadAux?.key===sourceKey(source) ? sourceReadAux : null;
  const [page, setPage] = useState(1);
  const [focusRequest, setFocusRequest] = useState(0);
  const [ocrSeek,setOcrSeek]=useState<OcrImageSeek>();
  const [epubSeek,setEpubSeek]=useState<{sourceId:string;position:EpubPosition}|undefined>();
  const [mediaSeek,setMediaSeek]=useState<{sourceId:string;milliseconds:number;sequence:number}|undefined>();
  const [mediaDuration,setMediaDuration]=useState<{sourceId:string;seconds:number}|undefined>();
  const [restoreVersion, setRestoreVersion] = useState("1");
  const [historicalDocument, setHistoricalDocument] = useState<DocumentDto | null>(null);
  const historyGeneration = useRef(0);
  const currentDocument = useRef(document);
  currentDocument.current = document;
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [savingCanvasEdit, setSavingCanvasEdit] = useState(false);
  const [message, setMessage] = useState("");
  const [failure, setFailure] = useState(false);
  // The library and reader share one mounted host. A location notice belongs
  // to the previous surface, while an unconfirmed write must stay visible.
  useEffect(()=>{if(!failure)setMessage("");},[purpose]);
  const [failureReason, setFailureReason] = useState<string | null>(null);
  const [importFailure, setImportFailure] = useState<{summary:string;detail:unknown}|null>(null);
  const [importing, setImporting] = useState(false);
  const [importReceipt,setImportReceipt]=useState<{name:string;bytes:number;state:string}|null>(null);
  const [exportProof, setExportProof] = useState<DocumentExportDto | null>(null);
  const revisionBasis = useRef<RevisionBasisDto | null>(null);
  const dirty = useRef(false);
  useDraftRecoverySource(dirtyOwner, "文档草稿", () => [
    ...Object.entries(documentDraftsRef.current).map(([id, value]) => ({ label: "文档 · "+documentDisplayTitle(documents.find(item=>item.document_id===id)?.title??(document?.document_id===id?document.title:"未命名文档"))+" · 第 "+value.baseVersion+" 版", text: JSON.stringify({ document_id: id, base_version: value.baseVersion, editor_json: value.content }, null, 2) })),
    ...(noteAttempt.current ? [{ label: "尚未确认的原件笔记", text: JSON.stringify(noteAttempt.current.body, null, 2) }] : []),
  ]);
  const writeInFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const sharedDraft=document?working?.state.drafts[document.document_id]:undefined;
  const journal=isStudyRecord(document);
  // Course position objects are protocol records, not generic editable notes.
  // Classify the reserved envelope namespace after the actual document read,
  // never its display title. Unknown revisions also remain read-only.
  const positionAttributes=(document?.editor_json as JSONContent|undefined)?.attrs??{};
  const reservedKeys=ownedRecordKeys(document?.editor_json);
  const positionNamespaces=reservedKeys.filter(key=>key==="archeaxis_scene_position"||key==="archeaxis_imported_course_position");
  const coursePositionRecord=positionNamespaces.length>0;
  // The existing AI library owns candidate/review/adoption/authorization
  // transactions. Even an unknown asset revision is a reserved record.
  const aiAssetRecord=reservedKeys.includes("archeaxis_ai_asset");
  // Rubrics are immutable business records registered by the dedicated evaluation workflow.
  const machineRubricRecord=reservedKeys.includes("archeaxis_machine_rubric");
  const assetGrantRecord=reservedKeys.includes("archeaxis_asset_context_grant");
  const reservedRestore=reservedKeys.length>0;
  const documentLease=useDocumentWriteLease(journal||reservedRestore?undefined:document?.document_id,{
    releaseOnClose:!!document && !busy && !savingCanvasEdit && !writeInFlight.current &&
      !dirtyDocumentIds.current.has(document.document_id) && !documentDrafts[document.document_id] && !sharedDraft &&
      !savedJournalPending.current.has(document.document_id) && !revisionBasis.current &&
      !noteAttempt.current && !noteUncertain && !relationPending.current &&
      (!working || (working.status==="ready" && !!working.server && !working.server.recovery_requires_confirmation)),
  });
  const editGeneration = useRef(0);
  const generation = useRef(0);
  const textRegion = useRef<HTMLPreElement>(null);
  const [locatedCell,setLocatedCell]=useState<{cell:OdsWindow;owner:string}>();
  const cellTarget=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(!locatedCell || !cellTarget.current)return;
    cellTarget.current.focus();
    cellTarget.current.scrollIntoView?.({block:"center"});
    if (cellTarget.current.getClientRects().length) {
      setFailure(false);
      setMessage("已定位原件单元格。");
    } else {setFailure(true);setMessage("已读取原件，但未能显示指定单元格。");}
  },[locatedCell]);
  const [verifiedPlace,setVerifiedPlace]=useState<Place|null>(null);
  const [pendingTextLocation,setPendingTextLocation]=useState<{epoch:number;start?:number;end?:number;place?:Place}|null>(null);
  useEffect(()=>{
    if(!pendingTextLocation)return;
    if(pendingTextLocation.epoch!==generation.current){setPendingTextLocation(null);return;}
    const region=textRegion.current;
    if(!region || (pendingTextLocation.place && !citationSurface(region))) {
      if(pendingTextLocation.place){setFailure(true);setMessage("原件已打开，但未找到正文位置。");setPendingTextLocation(null);}
      return;
    }
    region.focus({preventScroll:!!pendingTextLocation.place});
    const {start,end}=pendingTextLocation,node=region.firstChild;
    if(node&&start!==undefined&&end!==undefined&&start>=0&&start<=end&&end<=(node.textContent?.length??0)){
      const range=window.document.createRange();range.setStart(node,start);range.setEnd(node,end);
      const selection=window.getSelection();selection?.removeAllRanges();selection?.addRange(range);
      if (pendingTextLocation.place) revealCitation(region,range);
      if (pendingTextLocation.place && visibleCitation(region,range,(node.textContent??"").slice(start,end),selection)) {
        setVerifiedPlace(pendingTextLocation.place);
        setFailure(false);setMessage("已定位原文。");
      } else if(pendingTextLocation.place) {
        setVerifiedPlace(null);setFailure(true);setMessage("原件已打开，但未能显示指定位置。");
      }
    } else if(pendingTextLocation.place) {setFailure(true);setMessage("原件已打开，但指定位置无效。");}
    setPendingTextLocation(null);
  },[pendingTextLocation,showSource,bytes]);
  const sourceNavigation = useRef<HTMLElement>(null);
  const documentNavigation = useRef<HTMLElement>(null);
  const anchorNavigation = useRef<HTMLElement>(null);
  const versionNavigation = useRef<HTMLDivElement>(null);
  function publishDirtyState() {
    dirty.current = dirtyDocumentIds.current.size > 0 || noteAttempt.current !== null || relationPending.current;
    onDirtyChange?.(dirty.current);
    window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: {owner:dirtyOwner,dirty:dirty.current} }));
  }
  function selectFolderRelations(selection:FolderMemberSelection) {
    if(relationPending.current||writeInFlight.current||dirty.current){setMessage("原关系请求、草稿或写入未确认，保留原映射；请先核对。");return;}
    setRelationSelection(selection);setRelationToolsOpen(true);
    // This exact member can open its own relationship editor. Global
    // batch registration, history and conversion stay in P16.
    if(purpose==="reader"){setShowReaderDetails(true);setShowVersions(false);setShowReaderLearning(false);}
  }
  useEffect(()=>{
    const selection=initialSourceTarget?.folder_member;
    if(!selection)return;
    if(selection.source_id!==initialSourceTarget.source_id||selection.source_revision!==initialSourceTarget.source_revision||selection.source_revision!==initialSourceTarget.sha256){setMessage("批次成员与所选原件身份不符，未打开关系映射。");return;}
    selectFolderRelations(selection);
  },[sourceTargetKey]);
  function reportEditorDirty(id:string, value:boolean) {
    if(value) dirtyDocumentIds.current.add(id); else dirtyDocumentIds.current.delete(id);
    if(value) editGeneration.current += 1;
    if(!value) setDocumentDrafts(previous => { const next={...previous}; delete next[id]; return next; });
    publishDirtyState();
  }
  function rememberDraft(id:string, content:JSONContent, baseVersion:number) {
    if(!documentLease.canWrite)throw new Error("此文档视图只读；共享草稿保持不变");
    const next={...documentDraftsRef.current,[id]:{content:structuredClone(content),baseVersion}};
    documentDraftsRef.current=next;setDocumentDrafts(next);
    working?.session.rememberDraft(id,content as WorkingEditor,baseVersion);
  }
  useEffect(()=>{
    if(!working)return;
    let alive=true;
    const pending=working.state.pending_original;
    if(pending&&!noteAttempt.current){setNoteUncertain(true);void documentRequestIdentity(pending.create_request_id).then(id=>{if(alive&&!noteAttempt.current){noteAttempt.current={id,body:structuredClone(pending)};publishDirtyState();}});}
    for(const [id,draft] of libraryDraftEntries(working.state.drafts)) {
      dirtyDocumentIds.current.add(id);
      if(!documentDraftsRef.current[id]) {
        const next={...documentDraftsRef.current,[id]:{content:structuredClone(draft.editor_json),baseVersion:draft.base_version}};
        documentDraftsRef.current=next;setDocumentDrafts(next);
      }
    }
    if(working.status==="ready"&&!working.state.pending_original&&noteAttempt.current){noteAttempt.current=null;setNoteUncertain(false);}
    publishDirtyState();
    return()=>{alive=false;};
  },[working?.state,working?.status,working?.session]);
  useEffect(()=>{
    if(!working||!libraryBootSettled)return;
    let alive=true;
    void Promise.all(working.state.opened_documents.map(id=>coreCommand<DocumentDto>("document_get",{document_id:id}))).then(items=>{if(alive)setOpenedDocuments(previous=>[...previous,...items.filter(item=>!previous.some(row=>row.document_id===item.document_id))]);}).catch(()=>{if(alive){setMessage("已打开文档暂时无法加载；你的草稿仍保留，请重试。");setFailure(true);}});
    return()=>{alive=false;};
  },[libraryBootSettled,working?.session]);
  const handledLibrarySection=useRef<string>();
  useEffect(() => {
    if (!navigation?.sequence) return;
    if(purpose==="library"){
      const key=JSON.stringify([navigation.section,navigation.sequence,navigation.explicit]);
      if(handledLibrarySection.current===key)return;
      if(navigation.section==="sources"&&!fullOriginalView){setContentFilter("sources");return;}
      // Only an explicit document/anchor navigation overrides the user's
      // remembered full-originals view. The generic default is not a request.
      if(navigation.explicit&&navigation.section!=="sources"&&fullOriginalView){setContentFilter("all");return;}
      handledLibrarySection.current=key;
      if(fullOriginalView&&navigation.section!=="sources")return;
    }
    const regions: Record<string, { current: HTMLElement | null } | undefined> = {
      sources: sourceNavigation, documents: documentNavigation, anchors: anchorNavigation, versions: versionNavigation,
    };
    const target = regions[navigation.section]?.current;
    target?.scrollIntoView?.({ block: "nearest", behavior: "auto" });
    target?.focus();
  }, [purpose, navigation?.section, navigation?.sequence, navigation?.explicit, fullOriginalView, source?.source_id, document?.document_id]);
  useEffect(() => {
    const levels: ObjectTrailLevel[] = [];
    if (source) {
      levels.push(
        { id: "section:sources", label: "来源原件", region: "sources" },
        { id: `source:${source.source_id}`, label: source.original_name, detail: document ? `关联文档第 ${document.version} 版` : "已保存原件", region: "sources" },
      );
    } else if (document) {
      levels.push(
        { id: "section:documents", label: "已保存文档", region: "documents" },
        { id: `document:${document.document_id}`, label: documentDisplayTitle(document.title), detail: `文档第 ${document.version} 版`, region: "documents" },
      );
    }
    if (document && historicalDocument?.document_id === document.document_id) {
      levels.push({ id: `version:${historicalDocument.version}`, label: `历史版本 v${historicalDocument.version}`, detail: "已保存的历史版本", region: "versions" });
    }
    onTrail?.(levels);
  }, [source, document, historicalDocument, onTrail]);
  function inspectCurrent(reveal:boolean){
    if (!document && !source) return;
    const show=(button:HTMLButtonElement|null)=>{
      if(!button?.isConnected)return;
      if(button.getAttribute("aria-expanded")!=="true"&&button.getAttribute("aria-pressed")!=="true")button.click();
      button.focus();button.scrollIntoView?.({block:"nearest"});
    };
    const actions=document?[
      {label:"版本与对比",run:()=>show(versionButton.current)},
      {label:"属性、引文与提问",run:()=>show(citationButton.current)},
      {label:"继续学习与练习",run:()=>show(practiceButton.current)},
    ]:[
      {label:"查看已保存引文",run:()=>{
        const box=sourceEvidence.current;
        if(!box)return;
        box.open=true;box.focus();box.scrollIntoView?.({block:"nearest"});
      }},
      {label:"查看解析与整理结果",run:()=>show(parseButton.current)}
    ];
    onInspect?.({
      actions:purpose==="reader"&&!journal?actions:undefined,
      material:{documentId:document?.document_id,version:document?.version,digest:document?.content_sha256,
        sourceId:document?document.source_id??undefined:source?.source_id,revision:document?document.source_revision??undefined:source?.source_revision},
      openReference:onOpenReference,
      title: document?.title ?? source!.original_name,
      source: source ? "已保存的原件" : document?.source_id ? "关联原件的文档" : "独立文档",
      lifecycle: document ? "已保存，内容审核需另行确认" : "原件已保存",
      rawSha256: document ? undefined : source?.sha256,
      version: document ? String(document.version) : undefined,
      updatedAt: source?.imported_at,
      detail: document ? (document.source_id ? "已关联原件；原件和文档版本分别保留。保存不代表内容已被证实。" : "此版本为独立文档，不要求关联原件。保存不代表内容已被证实。") : auxiliary?.anchorsUnavailable ? "原件已保存；引用列表尚未核对。" : `原件已保存，有 ${anchors.length} 个引用位置。`,
      identityDetails: document ? {document_id:document.document_id,version:document.version,content_sha256:document.content_sha256,source_id:document.source_id,source_revision:document.source_revision} : {source_id:source!.source_id,source_revision:source!.source_revision,raw_sha256:source!.sha256,...(auxiliary?.anchorsUnavailable?{anchor_count_verified:false}:{anchor_count:anchors.length})},
    }, { reveal });
  }
  useEffect(()=>{inspectCurrent(false);}, [document, source, anchors, sourceReadAux, onInspect, purpose]);
  useEffect(() => {
    libraryMounted.current = true;
    const refresh=()=>{void refreshLists();};
    window.addEventListener("archeaxis-job-changed",refresh);
    return () => { window.removeEventListener("archeaxis-job-changed",refresh); libraryMounted.current = false; listGeneration.current += 1; generation.current += 1; onDirtyChange?.(false); window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: {owner:dirtyOwner,dirty:false} })); };
  }, []);
  const fixedReading=initialSourceTarget?.resume || initialSourceTarget?.pdfPage!==undefined || initialSourceTarget?.originalOnly ? initialSourceTarget : undefined;
  const [fixedRetry,retryFixed]=useState(0);
  const isPdf = original?.media_type === "application/pdf" || /\.pdf$/i.test(source?.original_name ?? "");
  // An explicit source can bring along its draft. In that case only its
  // verified side-by-side original, never the draft or its title, proves a draw.
  const linkedDisplay=!!(document && showSource && source && bytes && initialSourceTarget &&
    document.source_id===source.source_id && document.source_revision===source.source_revision &&
    documentSource===source && documentOriginal===original && documentBytes===bytes &&
    source.source_id===initialSourceTarget.source_id && source.source_revision===initialSourceTarget.source_revision);
  const view=useOriginalView(initialSourceTarget,purpose==="reader" && readerActive && (!document || linkedDisplay) && !classroom.active,
    coreReading?.session,bytes,isPdf,activationRevision);
  useEffect(()=>{
    if (sourceTargetAttempt.current?.pending) generation.current++;
    sourceTargetAttempt.current={key:sourceTargetKey,navigation:generation.current,editing:editGeneration.current,pending:false,consumed:false};
  },[sourceTargetKey,fixedReading,fixedRetry,view.visit]);
  useEffect(()=>{void refreshLists();},[activationRevision,sourceTargetKey]);
  // List reads have their own generation. Refreshing never reopens selected content or resets a write.
  async function refreshLists() {
    ++detailRequest.current;
    setDetailError("");
    const hostRead=futureHost.capture();
    const current=++listGeneration.current;
    listRefreshInFlight.current=true;documentPageInFlight.current=false;
    setRefreshingLists(true);setLoadingDocuments(false);setListError(null);setListFailure(null);
    try {
      const [sourcesResult,docsResult]=await Promise.all([
        coreCommand<{sources:SourceDto[]}>("sources_list"),coreCommand<DocumentsListDto>("documents_list"),
      ]);
      if(!libraryMounted.current||current!==listGeneration.current)return;
      sourcesResult.sources.forEach(row=>futureHost.remember(row,hostRead));docsResult.documents.forEach(row=>futureHost.remember(row,hostRead));
      setSources(sourcesResult.sources);setDocuments(docsResult.documents);setSourcePage(0);
      setNextDocumentCursor(docsResult.next_cursor ?? null);
      documentSnapshotCount.current = docsResult.snapshot_count ?? null;
      consumedDocumentCursors.current.clear();listHasSnapshot.current=true;setListSnapshot(current);
    }catch(error){if(libraryMounted.current&&current===listGeneration.current){setListError(listHasSnapshot.current?"资料列表刷新失败，当前内容与草稿保留。":"资料列表读取失败，请刷新。");setListFailure({origin:error});}}
    finally{if(libraryMounted.current&&current===listGeneration.current){listRefreshInFlight.current=false;setRefreshingLists(false);setLibraryBootSettled(true);}}
  }
  function refreshReader() {
    const attempt=sourceTargetAttempt.current;
    if(fixedReading && attempt?.retry && !attempt.pending && attempt.navigation===generation.current &&
      attempt.editing===editGeneration.current && !dirty.current && !writeInFlight.current) retryFixed(n=>n+1);
    void refreshLists();
  }
  async function loadMoreDocuments() {
    const hostRead=futureHost.capture();
    if (!nextDocumentCursor || documentPageInFlight.current || listRefreshInFlight.current) return;
    const cursor = nextDocumentCursor;
    const current=listGeneration.current;
    documentPageInFlight.current = true;
    setLoadingDocuments(true);
    try {
      const result = await coreCommand<DocumentsListDto>("documents_list", { cursor });
      if (!libraryMounted.current || current!==listGeneration.current) return;
      if (result.snapshot_count !== documentSnapshotCount.current || result.next_cursor === cursor
        || (result.next_cursor && consumedDocumentCursors.current.has(result.next_cursor))) {
        throw new Error("document pagination snapshot is incompatible");
      }
      consumedDocumentCursors.current.add(cursor);result.documents.forEach(row=>futureHost.remember(row,hostRead));
      setDocuments(previous => {
        const existing = new Set(previous.map(item => item.document_id));
        return [...previous, ...result.documents.filter(item => !existing.has(item.document_id))];
      });
      setNextDocumentCursor(result.next_cursor);
      setListError(null); setListFailure(null);
    } catch (error) {
      if (libraryMounted.current && current===listGeneration.current) {
        setListError("更多文档读取失败；已加载文档与草稿仍保留，可重试。");
        setListFailure({origin:error});
      }
    } finally {
      if (libraryMounted.current && current===listGeneration.current) {documentPageInFlight.current = false;setLoadingDocuments(false);}
    }
  }
  const readerTitle=useRef<HTMLHeadingElement>(null);
  const originalTitle=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{
    // Loading a standalone original replaces the temporary page heading.
    // Preserve explicit selection, citation focus and any newer user action.
    if(purpose!=="reader" || document || !source || !original || !initialSourceTarget
      || initialSourceTarget.resume || initialSourceTarget.pdfPage!==undefined
      || source.source_id!==initialSourceTarget.source_id
      || source.source_revision!==initialSourceTarget.source_revision
      || source.sha256!==initialSourceTarget.sha256)return;
    const frame=requestAnimationFrame(()=>{
      const title=originalTitle.current;
      if(!title?.isConnected || !title.getClientRects().length
        || title.closest("[inert], [hidden], [aria-hidden=true], details:not([open])")
        || title.ownerDocument.activeElement!==title.ownerDocument.body)return;
      title.focus({preventScroll:true});
      title.scrollIntoView?.({block:"nearest",inline:"nearest"});
    });
    return ()=>cancelAnimationFrame(frame);
  },[purpose,document,source,original,sourceTargetKey]);
  const [loadedForFocus,setLoadedForFocus]=useState<{request:ReaderFocusRequest;generation:number;document:DocumentDto}>();
  const initialDocumentProof=useRef<{expected:NonNullable<LibraryProps["expectedInitialDocument"]>;consumed:boolean}>();
  const acceptedDocumentRequest=useRef<number>();
  const [selectedDocument,setSelectedDocument]=useState<{request:NonNullable<LibraryProps["expectedInitialDocument"]>;value:DocumentDto}>();
  // The return link/asset visit is a navigation convenience, not the fixed
  // read's lifetime. A parked reader must keep even a refused pin. Only a
  // different document, or a new explicitly accepted document open, resets it.
  if(documentOpenRequest!==undefined&&documentOpenRequest!==acceptedDocumentRequest.current){
    acceptedDocumentRequest.current=documentOpenRequest;
    initialDocumentProof.current=expectedInitialDocument?{expected:expectedInitialDocument,consumed:false}:undefined;
  }else if(expectedInitialDocument&&initialDocumentProof.current?.expected!==expectedInitialDocument){
    initialDocumentProof.current={expected:expectedInitialDocument,consumed:false};
  }else if(initialDocumentProof.current&&initialDocumentProof.current.expected.document_id!==initialDocumentId){
    initialDocumentProof.current=undefined;
  }
  // Navigation may clear the transient App request and asset-return context
  // even when the reader is already on the same page. That is not a new
  // document open. Depend on the accepted intent and its retained fixed proof,
  // not disappearance of the incoming signals; real activation/explicit opens
  // and document changes still perform the existing read/identity checks.
  const acceptedOpenSequence=acceptedDocumentRequest.current;
  const retainedInitialProof=initialDocumentProof.current;
  useEffect(()=>{
    if(readerActive&&initialDocumentId&&!initialSourceTarget&&libraryBootSettled&&purpose!=="library") {
      const focus=purpose==="reader"&&readerFocusRequest?.documentId===initialDocumentId?readerFocusRequest:undefined;
      const proof=retainedInitialProof;
      void openDocument(initialDocumentId,focus,proof&&!proof.consumed&&proof.expected.document_id===initialDocumentId?proof:undefined);
    }
  },[initialDocumentId,acceptedOpenSequence,readerActive,retainedInitialProof,initialSourceTarget,libraryBootSettled,activationRevision,purpose,readerFocusRequest]);
  useEffect(()=>{
    if(!loadedForFocus||loadedForFocus.request!==readerFocusRequest||loadedForFocus.document!==document||purpose!=="reader")return;
    const frame=requestAnimationFrame(()=>{
      const title=readerTitle.current;
      if(loadedForFocus.generation!==generation.current||!title?.isConnected||!title.getClientRects().length||title.closest("[inert], [hidden], [aria-hidden=true]"))return;
      if(loadedForFocus.request.claim())title.focus();
    });
    return()=>cancelAnimationFrame(frame);
  },[document,loadedForFocus,purpose,readerFocusRequest]);
  useEffect(()=>{
    const attempt=sourceTargetAttempt.current;
    if(!initialSourceTarget||!attempt||attempt.key!==sourceTargetKey||attempt.pending||attempt.consumed)return;
    // A newer explicit selection or edit wins over delayed source navigation.
    if(attempt.navigation!==generation.current||attempt.editing!==editGeneration.current){attempt.consumed=true;return;}
    // Ordinary handoffs still wait for a fresh document list so they can open a linked draft.
    // Only an absent ID needs another read. A conflicting row stays a failed identity check.
    const missingId=!fixedReading && listSnapshot===listGeneration.current &&
      !sources.some(row=>row.source_id===initialSourceTarget.source_id);
    if(fixedReading||missingId){
      attempt.pending=true;attempt.retry=false;
      attempt.navigation=++generation.current;
      const current=()=>libraryMounted.current && sourceTargetAttempt.current===attempt &&
        attempt.navigation===generation.current && attempt.editing===editGeneration.current;
      void readPinnedSource(initialSourceTarget).then(async result=>{
        if(!current())return;
        if(dirty.current||writeInFlight.current){
          setFailure(true);setMessage("请先处理当前草稿或待确认写入，原位置保留。");return;
        }
        if("error" in result){attempt.retry=true;setFailure(true);setMessage(result.error);return;}
        setCandidateEditing(false);setShowSource(true);
        const originalOnly=initialSourceTarget.originalOnly===true;
        const reading=open(result.source,!fixedReading,originalOnly?undefined:initialSourceTarget.resume,
          originalOnly?undefined:initialSourceTarget.pdfPage,originalOnly,
          originalOnly?undefined:initialSourceTarget.pdfPageCount,initialSourceTarget);
        attempt.navigation=generation.current;
        attempt.retry=(await reading)==="failure";
      }).finally(()=>{
        attempt.pending=false;
        // Fixed positions need an explicit retry. Ordinary handoffs retry on the next successful list refresh.
        attempt.consumed=!!fixedReading||!attempt.retry;
      });
      return;
    }
    if(listSnapshot!==listGeneration.current)return;
    const matches=sources.filter(s=>s.source_id===initialSourceTarget.source_id&&s.source_revision===initialSourceTarget.source_revision&&s.sha256===initialSourceTarget.sha256);
    if(matches.length!==1){setFailure(true);setMessage("所选原件版本未唯一核对；不会切换为同名或新版原件。");return;}
    attempt.pending=true;setCandidateEditing(false);setShowSource(true);
    const reading=open(matches[0],true,undefined,undefined,false,undefined,initialSourceTarget);attempt.navigation=generation.current;
    void reading.then(result=>{
      if(sourceTargetAttempt.current!==attempt)return;
      attempt.pending=false;attempt.consumed=result!=="failure";
      // Failure waits for another successful list refresh; it never loops on its own.
    });
  },[sourceTargetKey,fixedReading,fixedRetry,sources,listSnapshot,view.visit]);
  async function importFile(file: File) {
    setImportReceipt({name:file.name,bytes:file.size,state:"正在检查原件"});
    if (file.size > 64 * 1024 * 1024) { setMessage("当前导入上限为 64 MiB，请选择不超过上限的原件。"); setFailure(true); setImportReceipt({name:file.name,bytes:file.size,state:"未导入：超过大小上限"}); return; }
    setImporting(true); setFailure(false); setImportFailure(null); setMessage("正在导入原件…");
    try {
      const content = new Uint8Array(await file.arrayBuffer());
      const expectedSha256 = await sha256(content);
      let binary = "";
      for (let offset = 0; offset < content.length; offset += 8192) binary += String.fromCharCode(...content.subarray(offset, offset + 8192));
      confirmedImport(await coreCommand("source_import", { body: { name: file.name, content_base64: btoa(binary) } }), expectedSha256);
      setImportReceipt({name:file.name,bytes:file.size,state:"原件已保留；转换尚未执行"}); setMessage("原件已导入；选择它开始阅读。");
      await refreshLists();
    } catch (error) { const summary=`原件是否导入成功仍待确认，请保留文件并检查导入记录。${failureMessage(error)}`;setImportReceipt({name:file.name,bytes:file.size,state:"导入未确认，请保留原件"});setImportFailure({summary,detail:error instanceof Error?{...error,name:error.name,message:error.message}:error});setMessage(summary);setFailure(true); }
    finally { setImporting(false); }
  }
  async function open(selected: SourceDto, linkDocument=true, resume?:SourceJourneyTarget["resume"],pdfPage?:number,originalOnly=false,pdfPageCount?:number,request?:SourceJourneyTarget):Promise<"success"|"stale"|"failure"> {
    revisionBasis.current = null;
    const epoch = ++generation.current;
    const editingEpoch=editGeneration.current;
    setLocatedCell(undefined);setVerifiedPlace(null);setSubtitleSelection(null);setPendingTextLocation(null);
    setMessage(originalOnly?"正在读取固定原件…":"正在读取原件与文档…"); setFailure(false);
    let readStage="原件与引用读取";
    // A normal open or explicitly selected original-only read may show verified
    // original bytes without optional references or a linked draft. Pinned
    // positions/pages and folder/processing handoffs retain strict semantics.
    const plainRead=(linkDocument||originalOnly||pdfPageCount!==undefined)&&!resume&&(pdfPage===undefined||pdfPageCount!==undefined);
    try {
      const assetRead=coreCommand<OriginalDto>("source_original", { source_id: selected.source_id });
      const anchorRead=coreCommand<{ anchors: AnchorDto[] }>("anchors_list", { source_id: selected.source_id }).then(result=>{
        if(!Array.isArray(result?.anchors))throw new Error("anchor list invalid");
        return result;
      });
      const [asset, evidence] = await Promise.all([
        assetRead,
        plainRead?anchorRead.catch(()=>null):anchorRead,
      ]);
      if (epoch !== generation.current || editingEpoch !== editGeneration.current) return "stale";
      readStage="原件版本核对";
      if (asset.source_id!==selected.source_id||asset.sha256 !== selected.sha256) throw new Error("source identity mismatch");
      assertCanvasOriginalSize(selected,asset);
      const decoded = Uint8Array.from(atob(asset.content_base64), (character) => character.charCodeAt(0));
      assertCanvasOriginalSize(selected,asset,decoded);
      readStage="原件字节核验";
      const actualHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", decoded))).map((value) => value.toString(16).padStart(2, "0")).join("");
      if (actualHash !== selected.sha256) throw new Error("source bytes mismatch");
      if (epoch !== generation.current || editingEpoch !== editGeneration.current) return "stale";
      if(pdfPage!==undefined && (asset.media_type!=="application/pdf" || !Number.isSafeInteger(pdfPage) || pdfPage<1)){
        setFailure(true);setMessage("固定页码与原件不符，未跳转。");return "failure";
      }
      if(pdfPageCount!==undefined){
        readStage="固定 PDF 页数核对";
        if(originalOnly||resume||pdfPage===undefined||!Number.isSafeInteger(pdfPageCount)||pdfPageCount<1||pdfPage>pdfPageCount||
          await verifiedPdfPageCount(selected)!==pdfPageCount){
          if(epoch!==generation.current||editingEpoch!==editGeneration.current)return "stale";
          setFailure(true);setMessage("固定 PDF 页数未通过核对，未恢复到其他页。原记录保留。");return "failure";
        }
        if(epoch!==generation.current||editingEpoch!==editGeneration.current)return "stale";
      }
      let resolved:string|undefined;
      if(resume) {
        readStage="已保存引文核对";
        const position=await resolvePosition(selected,resume);
        if (epoch !== generation.current || editingEpoch !== editGeneration.current) return "stale";
        if(!position || JSON.parse(position)?.location_status!=="located"){
          setFailure(true);setMessage("找不到该版本的已保存引文，未跳转。原记录保留。");return "failure";
        }
        resolved=position;
      }
      const linked = linkDocument ? documents.find((item) => item.source_id === selected.source_id && item.source_revision === selected.source_revision) : undefined;
      readStage="草稿版本读取";
      let active:DocumentDto|null=null,linkedDocumentUnavailable=false;
      if(linked) {
        try {
          const read=await coreCommand<DocumentDto>("document_get", { document_id: linked.document_id });
          if(read.document_id!==linked.document_id||read.source_id!==selected.source_id||read.source_revision!==selected.source_revision)throw new Error("linked document identity mismatch");
          active=read;
        } catch(error) {
          if(!plainRead)throw error;
          linkedDocumentUnavailable=true;
        }
      }
      if (epoch !== generation.current || editingEpoch !== editGeneration.current) return "stale";
      const anchorsUnavailable=evidence===null;
      if((anchorsUnavailable||linkedDocumentUnavailable) &&
          (dirty.current||writeInFlight.current||noteAttempt.current||relationPending.current)){
        setFailure(true);setMessage("原件的补充信息尚未核对；当前草稿或写入保留，请先处理后再打开。");return "failure";
      }
      setSourceReadAux(anchorsUnavailable||linkedDocumentUnavailable
        ? {key:sourceKey(selected),anchorsUnavailable,linkedDocumentUnavailable,linkDocument,originalOnly} : null);
      if(anchorsUnavailable)setOcrSeek(undefined);
      setSource(selected); setOriginal(asset); setBytes(decoded); setDocument(active); setAnchors(evidence?.anchors??[]);
      setDocumentSource(active ? selected : null); setDocumentOriginal(active ? asset : null); setDocumentBytes(active ? decoded : null);
      if (active) setOpenedDocuments(previous => previous.some(item => item.document_id === active.document_id) ? previous : [...previous, active]);
      setExportProof(null); setFailureReason(null);
      setEditorEpoch((value) => value + 1); setPage(pdfPage??1);
      if(pdfPage!==undefined) setFocusRequest(value=>value+1);
      setMessage(pdfPageCount!==undefined?"已核对固定 PDF 原件。":originalOnly?"已打开指定版本的原件，未跳转到上次位置。":"原件与导入时一致。草稿与原件分开保存。");
      publishDirtyState();
      if(resume) {
        setMessage("原件已打开，正在核对位置…");
        const located=await jump({...resume,source_id:selected.source_id,source_revision:selected.source_revision},selected,decoded,resolved,asset.media_type);
        if(epoch!==generation.current)return "stale";
        if(!located){setFailure(true);return "failure";}
      }
      if(request && request.source_id===selected.source_id && request.source_revision===selected.source_revision &&
          selected.source_revision===actualHash) view.confirmed(request,decoded);
      return "success";
    } catch (error) {
      if(epoch!==generation.current||editingEpoch!==editGeneration.current)return "stale";
      setFailure(true);setMessage(`${readStage}未完成；未替换当前内容，请保留原件重试。`);setFailureReason(coreFailureReason(error));return "failure";
    }
  }
  function retrySourceAuxiliary() {
    if(!source||!auxiliary)return;
    if(dirty.current||writeInFlight.current||noteAttempt.current||relationPending.current){
      setFailure(true);setMessage("当前草稿或写入尚未处理，保留原输入后再核对。");return;
    }
    void open(source,auxiliary.linkDocument,undefined,undefined,auxiliary.originalOnly);
  }
  async function openFolderSource(id:string,jobId?:string,revision?:string) {
    if(dirty.current||writeInFlight.current||!revision){setMessage("草稿、未确认写入或来源版本尚未处理；当前内容保留。");setFailure(true);return;}
    // Reserve navigation at the click, before the first metadata await. An older
    // selection must never enter open() and displace a newer pending selection.
    let navigation=++generation.current;const editing=editGeneration.current;
    try {
      const selected=verifiedSource(await coreCommand<SourceDto>("source_get",{source_id:id}),id,revision);
      if(!libraryMounted.current||navigation!==generation.current||editing!==editGeneration.current||dirty.current||writeInFlight.current)return;
      const reading=open(selected,false);navigation=generation.current;
      const result=await reading;
      if(result==="success"&&libraryMounted.current&&navigation===generation.current&&editing===editGeneration.current&&!dirty.current&&!writeInFlight.current){setFolderJob({source_id:id,job_id:jobId});setSources(old=>[selected,...old.filter(s=>s.source_id!==id)]);}
    }catch{if(libraryMounted.current&&navigation===generation.current&&editing===editGeneration.current){setMessage("所选来源身份未读回；未替换为同名来源或文档。");setFailure(true);}}
  }
  async function relationWrite<T>(action:()=>Promise<T>):Promise<T> {
    if(writeInFlight.current||dirtyDocumentIds.current.size||noteAttempt.current)throw new Error("当前有草稿或写入，未提交关系");
    writeInFlight.current=true;setBusy(true);
    try{return await documentLease.write(action);}finally{writeInFlight.current=false;setBusy(false);}
  }
  function relationApplied(saved:DocumentDto){
    if(currentDocument.current?.document_id!==saved.document_id||dirtyDocumentIds.current.has(saved.document_id)){setMessage("关系已保存；期间新增草稿保留，请读取冲突版本核对。");return;}
    setDocument(saved);setDocuments(old=>old.map(d=>d.document_id===saved.document_id?saved:d));setOpenedDocuments(old=>old.map(d=>d.document_id===saved.document_id?saved:d));setEditorEpoch(v=>v+1);
  }
  async function openDocument(id:string,focus?:ReaderFocusRequest,proof?:NonNullable<typeof initialDocumentProof.current>,resetOriginalPreview=false) {
    // Retained readers must re-read a clean document on explicit reactivation.
    // Reopening never replaces an independent draft or interrupts an in-flight write.
    const matches=(value:Pick<DocumentDto,"document_id"|"version"|"content_sha256">)=>!proof || value.document_id===proof.expected.document_id &&
      value.version===proof.expected.version && value.content_sha256===proof.expected.content_sha256;
    if (currentDocument.current?.document_id === id && (dirty.current || writeInFlight.current || working?.state.drafts[id])) {
      focus?.cancel();
      if(proof && (!matches(currentDocument.current)||initialDocumentProof.current!==proof)){
        setMessage("当前草稿基于不同版本，未切换所选版本；原草稿保留。");setFailure(true);
      }else if(proof)proof.consumed=true;
      return;
    }
    revisionBasis.current = null;
    const epoch = ++generation.current;
    const editingEpoch=editGeneration.current;
    try {
      const active = await coreCommand<DocumentDto>("document_get", { document_id: id });
      if (epoch !== generation.current || editingEpoch !== editGeneration.current) return;
      if(!validDocumentIdentity(active,id)) throw new Error("document identity mismatch");
      if(proof && (initialDocumentProof.current!==proof||!matches(active))){
        focus?.cancel();setMessage("所选文档固定版本已变化；未打开新版，当前内容仍保留。请返回列表核对版本。");setFailure(true);return;
      }
      if(proof)proof.consumed=true;
      setSelectedDocument(proof ? {request:proof.expected,value:active} : undefined);
      if(focus)setLoadedForFocus({request:focus,generation:epoch,document:active});
      working?.session.rememberScene("03",active.document_id);
      if (!active.source_id || (purpose==="reader" &&
        (resetOriginalPreview || currentDocument.current?.document_id!==active.document_id ||
         currentDocument.current?.source_id!==active.source_id ||
         currentDocument.current?.source_revision!==active.source_revision))) setShowSource(false);
      currentDocument.current = active;
      setSourceReadAux(null);setDocument(active); setSource(null); setOriginal(null); setBytes(null); setAnchors([]);
      setDocumentSource(null); setDocumentOriginal(null); setDocumentBytes(null);
      setOpenedDocuments(previous => previous.some(item => item.document_id === active.document_id) ? previous.map(item => item.document_id === active.document_id ? active : item) : [...previous, active]);
      setEditorEpoch(value => value + 1); setExportProof(null);
      setMessage("文档已打开。"); setFailure(false);
      publishDirtyState();
      if (active.source_id && active.source_revision) {
        try {
          let linked = sources.find(item => item.source_id === active.source_id && item.source_revision === active.source_revision && item.sha256 === active.source_revision);
          if (!linked) {
            if (sources.some(item => item.source_id === active.source_id)) {
              setMessage("文档已读取；关联的固定原件尚未核对，未切换到其他版本。仍可编辑保存文档。");
              return;
            }
            const metadata=await coreCommand<SourceDto>("source_get",{source_id:active.source_id});
            if (!libraryMounted.current || epoch!==generation.current) return;
            linked=verifiedSource(metadata,active.source_id,active.source_revision);
          }
          const [asset, evidence] = await Promise.all([
            coreCommand<OriginalDto>("source_original", { source_id: linked.source_id }),
            coreCommand<{anchors: AnchorDto[]}>("anchors_list", { source_id: linked.source_id }),
          ]);
          assertCanvasOriginalSize(linked,asset);
          const decoded = Uint8Array.from(atob(asset.content_base64), char => char.charCodeAt(0));
          assertCanvasOriginalSize(linked,asset,decoded);
          const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", decoded))).map(value => value.toString(16).padStart(2,"0")).join("");
          if (asset.source_id !== linked.source_id || asset.sha256 !== linked.sha256 || active.source_revision !== linked.source_revision || active.source_id !== linked.source_id || digest !== linked.sha256) throw new Error("source mismatch");
          // An edit changes the draft, not the pinned bytes. A different tab or binding invalidates both.
          const current = currentDocument.current;
          if (!libraryMounted.current || epoch !== generation.current ||
              current?.document_id !== active.document_id || current.source_id !== linked.source_id ||
              current.source_revision !== linked.source_revision) return;
          setDocumentSource(linked); setDocumentOriginal(asset); setDocumentBytes(decoded);
          if (editingEpoch === editGeneration.current) {
            setSource(linked); setOriginal(asset); setBytes(decoded); setAnchors(evidence.anchors); setPage(1);
          }
        } catch { if (epoch === generation.current && editingEpoch === editGeneration.current) setMessage("文档已读取；关联原件未完成核验，仍可编辑保存文档。"); }
      }
    } catch { if (epoch === generation.current && editingEpoch === editGeneration.current) { focus?.cancel(); setMessage("文档读取未完成；当前内容仍保留。"); setFailure(true); } }
  }
  async function createOriginal(readOnly=false) {
    const epoch=++generation.current;
    const editingEpoch=editGeneration.current;
    try {
      if(!noteAttempt.current) {
        const pending=working?.state.pending_original;
        noteAttempt.current=pending?{id:await documentRequestIdentity(pending.create_request_id),body:structuredClone(pending)}:await prepareOriginalNote();
      }
      setNoteUncertain(true);publishDirtyState();
      const attempt=noteAttempt.current;
      const canvas=isCanvasEditor(attempt.body.editor_json);
      const canvasBasis=canvas&&working?.server?{workspace:working.server.workspace_id,epoch:working.server.restore_epoch}:null;
      const assertCanvasWorkspace=()=>{
        if(!canvas)return;
        const latest=workingNow.current?.session.getSnapshot();
        if(!libraryMounted.current||workingNow.current?.session!==working?.session||!canvasBasis||!latest?.server||latest.status!=="ready"||latest.server.recovery_requires_confirmation||latest.server.workspace_id!==canvasBasis.workspace||latest.server.restore_epoch!==canvasBasis.epoch)throw new Error("页面、工作区或恢复状态已变化；画布请求保留，未继续提交或清理。");
      };
      if(canvas) {
        if(!working||working.status!=="ready"||working.server?.recovery_requires_confirmation)throw new Error("先核对工作区与恢复状态，再保存画布映射。");
        assertCanvasBudget(attempt.body.editor_json,working.state,attempt.body as PendingOriginal);
      }
      await working?.session.stageOriginal(attempt.body as PendingOriginal);
      assertCanvasWorkspace();
      const canvasReadOnly=readOnly||canvasMayCreate.current!==attempt.body.create_request_id;
      const created = canvas ? await confirmCanvasDocument(attempt,canvasReadOnly,()=>{assertCanvasWorkspace();canvasMayCreate.current=null;}) : await confirmOriginalNote(attempt,readOnly);
      assertCanvasWorkspace();
      await working?.session.finishOriginal(attempt.body as PendingOriginal);
      noteAttempt.current=null;setNoteUncertain(false);publishDirtyState();
      if(!libraryMounted.current)return;
      setDocuments(previous=>[created,...previous.filter(row=>row.document_id!==created.document_id)]);
      if(listRefreshInFlight.current||documentPageInFlight.current)void refreshLists();
      setOpenedDocuments(previous => [created,...previous.filter(row=>row.document_id!==created.document_id)]);
      if(epoch!==generation.current||editingEpoch!==editGeneration.current){setMessage("原创笔记已建立，当前编辑内容仍保留；可从已保存文档打开新笔记。");return;}
      revisionBasis.current = null;
      setShowSource(false); setDocument(created);
      setSource(null); setOriginal(null); setBytes(null); setAnchors([]); setExportProof(null); setDocumentSource(null); setDocumentOriginal(null); setDocumentBytes(null);
      setEditorEpoch(value => value + 1); setMessage("原创笔记已建立。"); setFailure(false);
      publishDirtyState();
      if(attempt.body.source_id) await openDocument(created.document_id);
      if(purpose === "library") onOpenDocument?.(created.document_id);
    } catch(error) {
      if(!libraryMounted.current)return;
      if(error instanceof OriginalNoteRefused) {
        try{if(noteAttempt.current)await working?.session.finishOriginal(noteAttempt.current.body as PendingOriginal);}
        catch{setMessage("创建未被接受；请先确认上次操作的结果，草稿仍保留。");setFailure(true);return;}
        noteAttempt.current=null;setNoteUncertain(false);publishDirtyState();
        setMessage("原创笔记创建被明确拒绝；现有草稿保留，修正条件后可重新创建。");
      } else {
        setNoteUncertain(noteAttempt.current!==null);
        setMessage("笔记是否创建成功尚未确认；请重试同一次操作或检查结果，不会另建笔记。");
      }
      setFailure(true);
    }
  }
  // A second click during an in-flight create/restore/export would persist a duplicate
  // document, version, or export, so only one such write may be outstanding.
  async function singleWrite(action: () => Promise<unknown>) {
    if (writeInFlight.current) return;
    writeInFlight.current = true; setBusy(true);
    try { await action(); } finally { writeInFlight.current = false; setBusy(false); }
  }
  async function create() {
    if (!source || !original || !bytes) return;
    if(auxiliary?.linkedDocumentUnavailable){setFailure(true);setMessage("关联草稿尚未核对，不能另建同源草稿；可继续阅读或重新核对。");return;}
    // Share the durable frozen create journal, including source identity. A
    // lost ACK must never regenerate the request or substitute a newer source.
    if(!noteAttempt.current) {
      if(isCanvasSource(source)) {
        if(!working||!canvasDraftReady){setFailure(true);setMessage("请先核对工作区，画布原件仍可只读查看。");return;}
        const navigation=generation.current,editing=editGeneration.current;
        try {
          const attempt=await prepareCanvasDocument(source,original,bytes);
          assertCanvasBudget(attempt.body.editor_json,working.state,attempt.body as PendingOriginal);
          if(navigation!==generation.current||editing!==editGeneration.current)return;
          noteAttempt.current=attempt;canvasMayCreate.current=attempt.body.create_request_id;
        } catch(error){setFailure(true);setMessage(error instanceof Error?error.message:"画布映射未建立，原件仍保留。");return;}
      } else {
      const attempt=await prepareOriginalNote();
      const plain=original.media_type.startsWith("text/")?new TextDecoder().decode(bytes):"";
      attempt.body.source_id=source.source_id;attempt.body.source_revision=source.source_revision;
      attempt.body.title=source.original_name;
      if(plain)attempt.body.editor_json.content![0].content=[{type:"text",text:plain}];
      if(/\.(md|markdown)$/i.test(source.original_name))attempt.body.editor_json.attrs={...attempt.body.editor_json.attrs,archeaxis_markup:"markdown"};
      noteAttempt.current=attempt;
      }
    }
    await createOriginal();
  }
  async function save(content: JSONContent, expectedVersion: number) {
    return documentLease.write(()=>saveDraft(content,expectedVersion));
  }
  async function saveCanvasEdit(edit: (source: SourceDto, target: DocumentDto) => JSONContent) {
    if (!document || !documentSource || writeInFlight.current) throw new Error("请等待当前文档操作完成。");
    if (canvasEditBlocked) throw new Error("请先核对工作区草稿状态。");
    const target = document;
    const editor = edit(documentSource, target);
    if (sameValue(editor, target.editor_json)) return;
    const pending = working?.session.getSnapshot().state.drafts[target.document_id];
    const local = documentDraftsRef.current[target.document_id];
    const differentDraft = pending && (pending.base_version !== target.version || !sameValue(pending.editor_json, editor))
      || local && (local.baseVersion !== target.version || !sameValue(local.content, editor));
    if (differentDraft || (dirtyDocumentIds.current.has(target.document_id) && !pending && !local)) {
      throw new Error("请先保存或核对现有文档草稿，再修改画布。");
    }
    await singleWrite(async () => {
      setSavingCanvasEdit(true);
      try {
        const result = await documentLease.write(() => saveDraft(editor, target.version, true));
        if (currentDocument.current?.document_id !== target.document_id) return;
        setEditorEpoch(value => value + 1);
        setExportProof(null);
        if (result.workingStateConfirmed) {
          setMessage(`画布已保存为版本 ${result.version}。`);
          setFailure(false);
        }
      } finally { setSavingCanvasEdit(false); }
    });
  }
  async function saveDraft(content: JSONContent, expectedVersion: number, canvasEdit = false) {
    if (!document) throw new Error("document not loaded");
    // The editor keeps only schema-declared attributes, so a rewritten body
    // arrives without block or canvas node IDs. Carry the previous version's
    // identities back before anything is written or journalled.
    let payload: JSONContent = content;
    try { payload = preserveBlockIdentities(typeof document.editor_json==="object"&&document.editor_json?document.editor_json as JSONContent:undefined, content); }
    catch(error){ throw new Error("正文块身份保留失败，未提交保存：" + (error instanceof Error?error.message:String(error))); }
    const ownerSession=working?.session,writeScope=ownerSession?.getSnapshot().server;
    const assertWriteScope=()=>{
      const actual=workingNow.current?.session,latest=actual?.getSnapshot();
      if(!libraryMounted.current||actual!==ownerSession||(ownerSession&&(!writeScope||!latest?.server||latest.server.workspace_id!==writeScope.workspace_id||latest.server.restore_epoch!==writeScope.restore_epoch||latest.server.recovery_requires_confirmation||["blocked","recovery","loading"].includes(latest.status))))throw new Error("页面或工作区身份已变化；草稿仍保留，未继续提交或清理正文。");
    };
    const requestedDocumentId = document.document_id;
    const sentBasis = revisionBasis.current;
    const sent:WorkingDraft={base_version:expectedVersion,editor_json:structuredClone(payload) as WorkingEditor};
    const canvasWrite = canvasEdit || isCanvasEditor(document.editor_json);
    if(canvasWrite)assertCanvasBudget(payload,working?.state,undefined,{id:requestedDocumentId,baseVersion:expectedVersion});
    if(working){working.session.rememberDraft(requestedDocumentId,sent.editor_json,expectedVersion);try{await working.session.flush();}catch(error){throw new DocumentJournalError(error);}}
    assertWriteScope();
    const saved = await coreCommand<DocumentDto>("document_draft", { document_id: requestedDocumentId, body: { expected_version: expectedVersion, editor_json: payload, ...(sentBasis ? {revision_basis:sentBasis} : {}) } });
    if (saved.document_id !== requestedDocumentId || saved.version!==expectedVersion+1) throw new Error("document identity or version mismatch");
    if(canvasWrite) {
      if(saved.source_id!==document.source_id||saved.source_revision!==document.source_revision||!sameValue(saved.editor_json,payload)||!/^[a-f0-9]{64}$/.test(saved.content_sha256))throw new Error("画布正文保存回执不一致；草稿仍保留。");
      const read=await coreCommand<DocumentDto>("document_version",{document_id:requestedDocumentId,version:saved.version});
      if(!sameValue(read,saved))throw new Error("画布正文版本读回不一致；草稿仍保留。");
    }
    assertWriteScope();
    if (revisionBasis.current === sentBasis && currentDocument.current?.document_id === requestedDocumentId) revisionBasis.current = null;
    if(currentDocument.current?.document_id===saved.document_id) setDocument(saved);
    setDocuments((previous) => previous.map((item) => item.document_id === saved.document_id ? saved : item));
    if(listRefreshInFlight.current||documentPageInFlight.current)void refreshLists();
    setOpenedDocuments((previous) => previous.map((item) => item.document_id === saved.document_id ? saved : item));
    // Document ACK is already known. Journal failures must not rewind it or
    // send the same body again just to obtain a working-state cleanup receipt.
    let workingStateConfirmed=true;
    try {
      const cleared=working?await working.session.clearSaved(requestedDocumentId,sent,saved.version):true;
      const draft=documentDraftsRef.current[requestedDocumentId];
      if(draft&&JSON.stringify(draft.content)===JSON.stringify(content)&&cleared)reportEditorDirty(requestedDocumentId,false);
      else if(draft&&JSON.stringify(draft.content)!==JSON.stringify(content)) {
        rememberDraft(requestedDocumentId,draft.content,saved.version);
        if(working)await working.session.flush();
      } else if(!cleared)workingStateConfirmed=false;
    }catch {
      workingStateConfirmed=false;
      savedJournalPending.current.set(requestedDocumentId,{sent,version:saved.version});
      setMessage("正文版本已保存；工作草稿清理未确认，输入保留。请仅核对或重试工作状态，不要重复保存同一正文。");setFailure(true);
    }
    if (!canvasWrite && workingStateConfirmed && currentDocument.current?.document_id === requestedDocumentId
      && sameValue(saved.editor_json, payload) && /^[a-f0-9]{64}$/.test(saved.content_sha256)) {
      reportGuideReceipt({ kind:"write", version:saved.version });
    }
    return { content: saved.editor_json as JSONContent, version: saved.version, workingStateConfirmed };
  }
  async function readDocumentConflict(baseVersion:number) {
    if(!document)throw new Error("document not loaded");
    const id=document.document_id;
    // Preserve the independent draft before fetching snapshots. A read never
    // adopts the other version, overwrites input or grants write permission.
    if(working)await working.session.flush();
    const [base,current]=await Promise.all([
      coreCommand<DocumentDto>("document_version",{document_id:id,version:baseVersion}),
      coreCommand<DocumentDto>("document_get",{document_id:id}),
    ]);
    if(currentDocument.current?.document_id!==id||base.document_id!==id||current.document_id!==id
      ||base.version!==baseVersion||!Number.isSafeInteger(current.version)||current.version<baseVersion
      ||!/^([a-f0-9]{64})$/.test(current.content_sha256)
      ||base.source_id!==current.source_id||base.source_revision!==current.source_revision)throw new Error("conflict snapshot identity mismatch");
    return {base:{...base,editor_json:base.editor_json as JSONContent},current:{...current,editor_json:current.editor_json as JSONContent}};
  }
  async function retrySavedJournal(id:string):Promise<boolean> {
    if(!working)return true;
    await working.session.load();
    const pending=savedJournalPending.current.get(id);
    const draft=working.session.getSnapshot().state.drafts[id];
    if(!draft){savedJournalPending.current.delete(id);reportEditorDirty(id,false);return true;}
    if(pending&&JSON.stringify(draft)===JSON.stringify(pending.sent)) {
      const cleared=await working.session.clearSaved(id,pending.sent,pending.version);
      if(cleared){savedJournalPending.current.delete(id);reportEditorDirty(id,false);return true;}
    }
    // Later editing is an independent draft based on the already confirmed
    // document version. Flush only the journal; never write document_draft here.
    await working.session.flush();return false;
  }

  async function readHistory(selectedVersion = Number(restoreVersion)) {
    if (!document) return;
    const epoch = generation.current;
    const request = ++historyGeneration.current;
    const requestedDocument = document;
    const isCurrentHistoryRequest = () => epoch === generation.current && request === historyGeneration.current
      && currentDocument.current?.document_id === requestedDocument.document_id
      && currentDocument.current?.version === requestedDocument.version
      && currentDocument.current?.content_sha256 === requestedDocument.content_sha256;
    const version = selectedVersion;
    if (!Number.isInteger(version) || version < 1 || version > document.version) { setMessage("请输入已有的正整数版本。"); setFailure(true); return; }
    try {
      const historical = await coreCommand<DocumentDto>("document_version", { document_id: document.document_id, version });
      if (!isCurrentHistoryRequest()) return;
      if (!fixedHistoryIdentity(historical,requestedDocument,version)) throw new Error("history identity mismatch");
      setHistoricalDocument(historical); setMessage("历史版本已读取，当前草稿保持不变。"); setFailure(false);
      const historicalSource = sources.find(item => item.source_id === historical.source_id && item.source_revision === historical.source_revision);
      // The reader already exposes history in its contextual panel. Do not open a second global inspector.
      if (purpose !== "reader") onInspect?.({
        title: historical.title,
        source: historicalSource ? "关联原件的历史文档" : "历史文档",
        lifecycle: "历史版本，只能查看；内容审核需另行确认",
        version: String(historical.version),
        rawSha256: historicalSource?.sha256,
        detail: "历史正文只读；当前草稿和最新版本不变。保存不代表内容已被证实。",
        identityDetails: {document_id:historical.document_id,version:historical.version,content_sha256:historical.content_sha256,source_id:historical.source_id,source_revision:historical.source_revision,raw_sha256:historicalSource?.sha256??null},
      }, purpose === "history" ? { reveal:false } : undefined);
    } catch {
      if (isCurrentHistoryRequest()) { setMessage("历史版本未读取，请重试。"); setFailure(true); }
    }
  }
  async function restore(version = Number(restoreVersion)) {
    try{await documentLease.write(() => restoreDocument(version));}catch(error){setMessage(documentWriteFailure(error));setFailure(true);}
  }
  async function restoreDocument(previous: number) {
    if (!document) return;
    if(ownedRecordKeys(document.editor_json).length||isStudyRecord(document)){setMessage("此记录由专属工作流管理，不能通过正文历史恢复。");setFailure(true);return;}
    const requested=document;
    const epoch = generation.current;
    const editingEpoch=editGeneration.current;
    const ownerSession=working?.session,writeScope=ownerSession?.getSnapshot().server;
    const inRestoreScope=()=>{
      const actual=workingNow.current?.session,latest=actual?.getSnapshot();
      return libraryMounted.current&&actual===ownerSession&&(!ownerSession||!!writeScope&&!!latest?.server&&
        latest.server.workspace_id===writeScope.workspace_id&&latest.server.restore_epoch===writeScope.restore_epoch&&
        !latest.server.recovery_requires_confirmation&&!["blocked","recovery","loading"].includes(latest.status));
    };
    if(!inRestoreScope()){setMessage("工作区尚未核对，恢复未执行。");setFailure(true);return;}
    if (!Number.isInteger(previous) || previous < 1 || previous > document.version) { setMessage("请输入已有的正整数版本。"); setFailure(true); return; }
    if (dirtyDocumentIds.current.has(document.document_id)) { setMessage("恢复操作暂停：请先保存当前文档，再读取历史版本并恢复。"); return; }
    let writeRequested=false;
    try {
      // Read the specific immutable version before requesting a new restored revision.
      const historical=await coreCommand<DocumentDto>("document_version", { document_id: requested.document_id, version: previous });
      if(!inRestoreScope())return;
      if(!fixedHistoryIdentity(historical,requested,previous) ||
        (historicalDocument?.document_id===requested.document_id&&historicalDocument.version===previous&&historicalDocument.content_sha256!==historical.content_sha256))
        throw new Error("historical restore identity mismatch");
      if(ownedRecordKeys(historical.editor_json).length||isStudyRecord(historical)){setMessage("此历史版本由专属工作流管理，不能通过正文历史恢复。");setFailure(true);return;}
      if(!inRestoreScope())return;
      if(epoch!==generation.current||editingEpoch!==editGeneration.current||currentDocument.current?.document_id!==requested.document_id||
        currentDocument.current?.version!==requested.version||currentDocument.current?.content_sha256!==requested.content_sha256||
        dirtyDocumentIds.current.has(requested.document_id)){setMessage("当前文档或草稿已变化，恢复尚未执行。");setFailure(true);return;}
      writeRequested=true;
      const restored = await coreCommand<DocumentDto>("document_restore", { document_id: requested.document_id, body: { expected_version: requested.version, restore_version: previous } });
      if(!inRestoreScope())return;
      if(!validDocumentIdentity(restored,requested.document_id)||restored.version!==requested.version+1||
        restored.content_sha256!==historical.content_sha256||restored.source_id!==historical.source_id||restored.source_revision!==historical.source_revision||
        restored.text_projection!==historical.text_projection||!sameValue(restored.editor_json,historical.editor_json)) throw new Error("restore receipt mismatch");
      setDocuments(previous=>previous.map(item=>item.document_id===restored.document_id?restored:item));
      if(listRefreshInFlight.current||documentPageInFlight.current)void refreshLists();
      if (epoch !== generation.current || editingEpoch !== editGeneration.current) return;
      setDocument(restored); setEditorEpoch((value) => value + 1); reportEditorDirty(restored.document_id,false);
      setOpenedDocuments(previous => previous.map(item => item.document_id === restored.document_id ? restored : item));
      const sourceStillMatches=source?.source_id===restored.source_id&&source?.source_revision===restored.source_revision&&source?.sha256===restored.source_revision;
      if(!sourceStillMatches){setSource(null);setOriginal(null);setBytes(null);setAnchors([]);setShowSource(false);}
      setDocumentSource(sourceStillMatches?source:null);setDocumentOriginal(sourceStillMatches?original:null);setDocumentBytes(sourceStillMatches?bytes:null);
      setMessage(`已从版本 ${previous} 恢复为新版本 ${restored.version}。`); setFailure(false);
    } catch (error) { if (inRestoreScope() && epoch === generation.current && editingEpoch === editGeneration.current) { setMessage(writeRequested?"恢复结果尚未核对；当前草稿仍保留。请重新打开该文档核对实际版本，不要直接重复恢复。":"恢复失败或版本已变化；当前草稿仍保留。"); setFailureReason(coreFailureReason(error)); setFailure(true); } }
  }
  async function cite(): Promise<JSONContent> {
    if (!source) throw new Error("source not loaded");
    const epoch = generation.current;
    const textBytes = !isPdf && original?.media_type.startsWith("text/") ? bytes : null;
    const checksum = textBytes ? Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", textBytes.slice().buffer)), (value) => value.toString(16).padStart(2, "0")).join("") : undefined;
    const anchor = await coreCommand<AnchorDto>("anchor_create", {
      source_id: source.source_id, body: { revision: source.source_revision,
      position: JSON.stringify(isPdf ? { type: "pdf_page", page } : textBytes ? { type: "text", start: 0, end: textBytes.length } : { type: "source", source_id: source.source_id }), ...(checksum ? { checksum } : {}) },
    });
    if (epoch !== generation.current) throw new Error("source changed during reference creation");
    if (!anchor.anchor_id || anchor.source_revision !== source.source_revision) throw new Error("anchor revision mismatch");
    setAnchors((previous) => [...previous, anchor]);
    return { type: "evidenceReference", attrs: { anchor_id: anchor.anchor_id, source_id: source.source_id, source_revision: source.source_revision, position: anchor.position, page: isPdf ? page : null, excerpt: isPdf ? `第 ${page} 页` : source.original_name } };
  }
  const [subtitleSelection,setSubtitleSelection]=useState<Awaited<ReturnType<typeof subtitleLocation>>>(null);
  const subtitleJump=useRef(0);
  const subtitleTarget=useRef<HTMLElement|null>(null);
  const pickedSubtitle=subtitleSelection?.sourceId===source?.source_id&&subtitleSelection?.revision===source?.source_revision?subtitleSelection:null;
  useEffect(()=>{
    if(!showSource||!pickedSubtitle)return;
    const element=subtitleTarget.current;
    const disclosure=element?.closest("details");
    if(disclosure)disclosure.open=true;
    if(!element) return;
    // Preserve the directory and back action when the selected cue is already visible.
    element.scrollIntoView?.({block:"nearest",inline:"nearest",behavior:"instant"});
    const mark=element.querySelector("mark");
    if(!mark) return;
    const range=mark.ownerDocument.createRange();
    range.selectNodeContents(mark);
    revealCitation(mark,range);
    if(visibleCitation(mark,range,pickedSubtitle.quote)) {
      element.focus({preventScroll:true});
      if(element.ownerDocument.activeElement===element) setMessage("已定位到原字幕，时间和内容与保存的引文一致。");
    }
  },[pickedSubtitle,showSource]);
  const saveReadingPlace=verifiedPlace && verifiedPlace.source_id===source?.source_id &&
    verifiedPlace.source_revision===source.source_revision && coreReading ?
    <ReadingPlaceActions bookmark={!!pickedSubtitle} key={JSON.stringify([verifiedPlace.source_id,verifiedPlace.source_revision,verifiedPlace.resume.anchor_id])} reading={coreReading}
      pin={{kind:"source",source_id:verifiedPlace.source_id,source_revision:verifiedPlace.source_revision,anchor_id:verifiedPlace.resume.anchor_id}}
      verify={locator=>matchesPinnedLocator(verifiedPlace.resume.position,locator)}
      savedLabel="已保存阅读位置，下次可从工作台继续。"/> : null;
  const subtitleExcerpt=pickedSubtitle?<section ref={subtitleTarget} tabIndex={-1} aria-label="已定位字幕段">
    <h5>字幕 {pickedSubtitle.index+1} · {pickedSubtitle.label}</h5>
    <pre><mark>{pickedSubtitle.quote}</mark></pre>
    {saveReadingPlace}
  </section>:null;
  const isSubtitle=(name:string|undefined)=>/\.(srt|vtt)$/i.test(name??"");
  const selectedSource=source, selectedBytes=bytes;
  async function jump(attributes: Record<string, unknown>, source=selectedSource, bytes=selectedBytes, resolved?:string, mediaType=original?.media_type) {
    if (!source || attributes.source_id !== source.source_id || attributes.source_revision !== source.source_revision) { setMessage("此引用绑定另一来源版本，请打开对应原件。不会自动迁移定位。"); return; }
    if (typeof attributes.anchor_id !== "string" || typeof attributes.position !== "string") { setMessage("引用缺少可核验身份，保留记录并待重新定位。"); return; }
    const epoch = generation.current;
    const jumpId=++subtitleJump.current;
    setLocatedCell(undefined);setSubtitleSelection(null);setVerifiedPlace(null);
    const place:Place={source_id:source.source_id,source_revision:source.source_revision,sha256:source.sha256,
      resume:{anchor_id:attributes.anchor_id,position:attributes.position}};
    let location: Record<string, unknown>;
    try {
      const position = resolved ?? await resolvePosition(source,place.resume);
      if (epoch !== generation.current||jumpId!==subtitleJump.current) return;
      if (!position || position!==attributes.position) {
        setMessage("引用定位未通过当前核验，保留来源记录并待重新定位。不会自动迁移定位。"); return;
      }
      const stored:unknown = JSON.parse(position);
      if (!stored || typeof stored !== "object" || Array.isArray(stored)) throw new Error("invalid locator");
      location = stored as Record<string,unknown>;
    } catch { if (epoch === generation.current && jumpId === subtitleJump.current) setMessage("引用核验未完成，请保留来源记录后重试。"); return; }
    setShowSource(true);
    if(location.type==="time"&&isSubtitle(source.original_name)){
      const pin=subtitleTiming(location);
      if(!pin){setMessage("字幕时间段未通过核验；未跳转。");return;}
      try{
        const params={job_id:pin.job_id};
        const transform = await coreCommand<Record<string, unknown>>("source_job_transform", {source_id: source.source_id, ...params});
        if (epoch !== generation.current || jumpId !== subtitleJump.current) return;
        const saved = savedSubtitleOutputs(transform);
        const [job,loss,text] = saved ? [saved.job, saved.loss, saved.text] : await Promise.all([
          coreCommand("jobs_get", params), coreCommand("job_output", {...params, kind:"loss_report"}),
          coreCommand("job_output", {...params, kind:"text"}),
        ]);
        const result=await subtitleLocation(source.source_id,source.source_revision,location,job,transform,loss,text);
        if(epoch!==generation.current||jumpId!==subtitleJump.current)return;
        if(!result){setMessage("字幕时间段未通过核验；未跳转。");return;}
        setVerifiedPlace(place);setSubtitleSelection(result);setFailure(false);setMessage("已核对字幕时间与内容，尚未确认高亮可见。");return true;
      }catch{if(epoch===generation.current&&jumpId===subtitleJump.current)setMessage("字幕时间段未通过核验；未跳转。");}
      return;
    }
    if (location.type==="format_location" && location.kind==="odf_table_cell" && /\.ods$/i.test(source.original_name)) {
      try {
        const cell=odsCellFromPosition(attributes.position,"");
        if(!cell || typeof location.checksum!=="string") throw Error();
        const verified=await readOdsWindow(source.source_id,cell,location.checksum);
        if(epoch!==generation.current || jumpId!==subtitleJump.current)return;
        setVerifiedPlace(place);setLocatedCell({cell:verified,owner:source.source_id});return true;
      } catch {
        if(epoch===generation.current && jumpId===subtitleJump.current)setMessage("无法核对原件的工作表与单元格，未跳转。");
        return;
      }
    }
    if(location.type==="ocr_line"){setOcrSeek(previous=>({sourceId:source.source_id,revision:source.source_revision,anchorId:String(attributes.anchor_id),position:String(attributes.position),sequence:(previous?.sequence??0)+1}));return;}
    if(location.type==="pdf_line"){
      const page=pdfLinePage(location.path);
      if(page===undefined || (mediaType!=="application/pdf" && !/\.pdf$/i.test(source.original_name))){
        setMessage("无法核对 PDF 行对应的原件或页码，未跳转；原引文保留。");return;
      }
      // Anchor provenance establishes a page request, not a visual line or a completed render.
      setPage(page);setFocusRequest(value=>value+1);
      setMessage("已核对原件与原引文；已请求固定 PDF 第 "+page+" 页，阅读器将单独核对页码并绘制。不定位行，原引文保留。");
      return true;
    }
    const pdfPage = location.page;
    if (Number.isSafeInteger(pdfPage) && (pdfPage as number) > 0) { setPage(pdfPage as number); setFocusRequest((value) => value + 1); return true; }
    else {
      setPendingTextLocation({epoch});
      if(location.type==="epub"){setEpubSeek({sourceId:source.source_id,position:location as EpubPosition});return;}
      if(location.type==="time"&&typeof location.start_ms==="number"&&Number.isFinite(location.start_ms)&&location.start_ms>=0){setMediaSeek(previous=>({sourceId:source.source_id,milliseconds:Number(location.start_ms),sequence:(previous?.sequence??0)+1}));return;}
      if (bytes && location.type === "text" && Number.isInteger(location.start) && Number.isInteger(location.end)) {
        try {
          if (Number(location.start)<0 || Number(location.end)<=Number(location.start) || Number(location.end)>bytes.length)
            throw new Error("invalid citation bounds");
          const decoder=new TextDecoder("utf-8",{fatal:true});
          const start=decoder.decode(bytes.slice(0,Number(location.start))).length;
          const end=decoder.decode(bytes.slice(0,Number(location.end))).length;
          setPendingTextLocation({epoch,start,end,place});return true;
        } catch {setMessage("此引用的文本边界无法读取，保留引用并待重新定位。");}
      } else setMessage("原件已打开，但无法定位此引文。");
    }
  }
  async function exportDocument(format: "markdown"|"obsidian"|"canvas") {
    if (!document) return;
    const selected=document;
    const epoch = generation.current;
    try {
      let originalCanvas: CanvasSource | undefined;
      if(format==="canvas") {
        if(!documentSource||!documentOriginal||!documentBytes)throw new Error("先核对固定画布原件，再导出已保存版本。");
        originalCanvas = await verifiedCanvas(documentSource,documentOriginal,documentBytes);
        mappedCanvasTexts(originalCanvas,documentSource,selected);
      }
      const proof = await coreCommand<DocumentExportDto>("document_export", {document_id:selected.document_id,format});
      if(format==="canvas")await verifyCanvasExport(selected,proof,originalCanvas);
      if (epoch !== generation.current) return;
      setExportProof(proof);
      const saved = await coreCommand<unknown>("document_export_save", {document_id:selected.document_id,format,expected_version:selected.version,expected_content_sha256:selected.content_sha256});
      if (!saved || typeof saved !== "object" || !("directory" in saved) || typeof saved.directory !== "string" || !("version" in saved) || saved.version !== proof.version) throw new Error("invalid export receipt");
      if (epoch !== generation.current) return;
      let dependencyMessage = "";
      const report = proof.format === "canvas" && "canvas_dependency_report" in saved ? saved.canvas_dependency_report
        : proof.format === "markdown" && "markdown_dependency_report" in saved ? saved.markdown_dependency_report : undefined;
      if (report !== undefined) {
        if (!report || typeof report !== "object"
          || !("bound_dependencies" in report) || !Array.isArray(report.bound_dependencies)
          || !("dependency_omissions" in report) || !Array.isArray(report.dependency_omissions)
          || !("loss" in report) || !Array.isArray(report.loss)) throw new Error("文件依赖回执无效。");
        const {bound_dependencies, dependency_omissions, loss} = report;
        const mergeManifest = <T extends {path: string; content: string}>(file: T): T => file.path === "manifest.json"
          ? {...file, content: JSON.stringify({...JSON.parse(file.content), bound_dependencies, dependency_omissions, loss}, null, 2)}
          : file;
        setExportProof(proof.format === "canvas"
          ? {...proof, files: proof.files.map(mergeManifest)}
          : {...proof, files: proof.files.map(mergeManifest)});
        if (bound_dependencies.length || dependency_omissions.length) {
          dependencyMessage = `已附带 ${bound_dependencies.length} 个文件，${dependency_omissions.length} 处引用未随包导出。详见导出详情。`;
        }
      }
      setMessage(`已导出到产品资料目录 ${saved.directory}。${dependencyMessage}外部应用读取仍需单独验证。`);
      setFailure(false);
    } catch(error) {setMessage(format==="canvas"&&error instanceof Error?`画布导出未确认：${error.message} 原件与普通文档仍保留。`:"导出未确认；原件与草稿仍保留。");setFailure(true);}
  }
  async function closeDocumentTab(id: string) {
    if (dirtyDocumentIds.current.has(id)) {
      const confirmed = await closeTabConfirm.request({
        title: "关闭有未保存更改的文档",
        description: working
          ? "关闭后仍保留工作草稿。"
          : "关闭后将丢失未保存的草稿。",
        confirmLabel: "关闭标签",
        cancelLabel: "保留标签",
        tone: working ? "neutral" : "danger",
      });
      if (!confirmed) return;
    }
    if(dirtyDocumentIds.current.has(id)&&!working) reportEditorDirty(id,false);
    const remaining = openedDocuments.filter(item => item.document_id !== id);
    setOpenedDocuments(remaining);
    working?.session.change(state=>{state.opened_documents=state.opened_documents.filter(value=>value!==id);if(state.active_document===id)state.active_document=remaining[0]?.document_id??null;});
    if (currentDocument.current?.document_id === id) {
      generation.current++;
      currentDocument.current = null;
      setDocument(null); setHistoricalDocument(null); setSource(null); setOriginal(null); setBytes(null); setAnchors([]); setDocumentSource(null); setDocumentOriginal(null); setDocumentBytes(null);
      publishDirtyState();
      if (remaining[0]) void openDocument(remaining[0].document_id);
      else setMessage("文档标签已关闭。已保存文档仍可从列表重新打开。");
    }
  }
  const linkedOriginal = Boolean(document && document.source_id && document.source_revision
    && documentSource?.source_id === document.source_id
    && documentSource.source_revision === document.source_revision
    && documentOriginal?.source_id === document.source_id
    && documentBytes);
  const linkedPdf = documentOriginal?.media_type === "application/pdf" || /\.pdf$/i.test(documentSource?.original_name ?? "");
  // Chunk-load placeholder, deliberately not a live region: the page's own outcome region below already
  // announces "正在读取资料…" / "正在读取原件与文档…", so a second placeholder region would make one
  // page read announce several times. The text stays where the editor appears.
  const documentEditor = document ? documentLease.canWrite?<Suspense fallback={<p>正在载入文档编辑器…</p>}><DocumentEditor key={`${document.document_id}:${editorEpoch}`} content={sharedDraft?.editor_json??documentDrafts[document.document_id]?.content ?? document.editor_json as JSONContent} documentTitle={documentDisplayTitle(document.title)} version={sharedDraft?.base_version??documentDrafts[document.document_id]?.baseVersion ?? document.version} writePaused={savingCanvasEdit} onSave={save} onReadConflict={readDocumentConflict} onRetryWorkingState={()=>retrySavedJournal(document.document_id)} onDirtyChange={value=>reportEditorDirty(document.document_id,value)} onDraftChange={(content,baseVersion)=>rememberDraft(document.document_id,content,baseVersion)} onCreateReference={source && original && bytes && !auxiliary?.anchorsUnavailable ? cite : undefined} onReferenceActivate={jump} /></Suspense>:<section aria-label="共享文档只读视图" data-business-session-key={documentLease.sessionKey}><p>此文档已在另一处编辑，当前只读显示共享草稿。</p><button disabled={!documentLease.canRevealOwner} onClick={documentLease.revealOwner}>打开文档写入视图</button><DocumentSnapshot label="共享文档当前内容" value={sharedDraft?.editor_json??document.editor_json as JSONContent}/></section> : null;

  const originalIdentity=linkedOriginal&&documentOriginal&&documentSource?<RawReceiptButton iconOnly label="关联原件身份" category="data" payload={{source_id:documentSource.source_id,source_revision:documentSource.source_revision,sha256:documentOriginal.sha256}}/>:null;
  const originalPane = document ? <article ref={linkedDisplay?view.surface:undefined} className="original-derived-pane" aria-label={purpose==="reader"?"原件预览":"关联原件（只读）"}>
              {purpose==="reader"?<header>
                <div className="reader-original-preview-heading"><h4>原件预览</h4>{linkedOriginal?<small>只读 · 与关联时的版本一致</small>:null}{originalIdentity}</div>
                {linkedOriginal&&documentBytes&&documentOriginal&&documentSource?
                  <p>来源：{documentSource.original_name} · 文档第 {document.version} 版</p>:
                  <p>关联原件尚未核对或当前未提供，不以其他原件替代。</p>}
              </header>:<header><h4>关联原件（只读）</h4><p>{linkedOriginal ? "文件与关联时保存的版本一致，正文编辑不会改动原件。" : "关联原件尚未核对或当前未提供，不以其他原件替代。"}</p></header>}
              {linkedOriginal && documentBytes && documentOriginal && documentSource ? <>
                {purpose!=="reader"&&<><p>来源：{documentSource.original_name} · 文档第 {document.version} 版</p>{originalIdentity}</>}
                {isSiyuanCliArchiveEditor(document.editor_json) && /\.sy\.zip$/i.test(documentOriginal.name)
                  ? <button type="button" onClick={() => downloadBytes(documentBytes, documentOriginal.name, "application/zip")}>下载原始思源导出包</button>
                  : null}
                 {isCanvasSource(documentSource) ? <CanvasDocumentPanel source={documentSource} original={documentOriginal} bytes={documentBytes}/> : linkedPdf ? <Suspense fallback={<p>正在载入 PDF 阅读器…</p>}><><BookmarkablePdfReader source={documentSource} bytes={documentBytes} page={page} onPageChange={setPage} focusRequest={focusRequest} onRendered={linkedDisplay?view.onRendered:undefined}/><PdfPageRecognition key={`pages:${documentSource.source_id}:${documentSource.source_revision}`} sourceId={documentSource.source_id} onPageSelect={setPage} currentPage={page}/></></Suspense> : documentOriginal.media_type==="multipart/related" ? <p>MHTML 网页归档原件已保全。正文与 MIME 根部件位置请在同源转换结果中读取；此处不加载脚本、图片或外部地址。</p> : documentOriginal.media_type === "application/x-subrip" ? subRipPreview(documentBytes, purpose === "reader" ? textRegion : undefined, true) : documentOriginal.media_type.startsWith("text/") ? <pre data-linked-original="" ref={purpose === "reader" ? textRegion : undefined} data-subtitles={isSubtitle(documentSource.original_name)||undefined} tabIndex={0} aria-label="并排原件正文">{new TextDecoder().decode(documentBytes)}</pre> : documentOriginal.media_type.startsWith("image/") ? <OcrImageReader key={`${documentSource.source_id}:${documentSource.source_revision}:${auxiliary?.anchorsUnavailable?"references-unavailable":"references-ready"}`} sourceId={documentSource.source_id} revision={documentSource.source_revision} name={documentSource.original_name} original={documentOriginal} anchors={anchors} seek={ocrSeek}/> : documentOriginal.media_type.startsWith("audio/") || documentOriginal.media_type.startsWith("video/") ? <MediaReader key={`derived-media:${documentSource.source_id}`} bytes={documentBytes} mediaType={documentOriginal.media_type} seek={mediaSeek?.sourceId===documentSource.source_id?mediaSeek:undefined}/> : <p>暂不支持并排预览此格式。原件已保存在本地，可从原件列表打开。</p>}
                 {subtitleExcerpt}
              </> : <p>原件读取失败、身份不匹配或未绑定到此文档版本。正文指纹与原件指纹保持分开显示。</p>}
            </article> : null;
  const savedCollection = (saved: DocumentDto) => {
    const editor = saved.editor_json;
    if (!editor || typeof editor !== "object" || Array.isArray(editor)) return null;
    const attrs = (editor as Record<string, unknown>).attrs;
    if (!attrs || typeof attrs !== "object" || Array.isArray(attrs) || !Object.hasOwn(attrs, "archeaxis_collection")) return null;
    return <CollectionPanel key={`collection:${saved.document_id}:${saved.version}:${saved.content_sha256}`} document={saved} value={(attrs as Record<string, unknown>).archeaxis_collection} presentation="reader" onChange={()=>{}} onOpenReference={onOpenReference}/>;
  };
  const canvasPanelFor = (saved: DocumentDto, current = false) => documentSource && documentOriginal && documentBytes && isCanvasSource(documentSource)
    && saved.source_id === documentSource.source_id && saved.source_revision === documentSource.source_revision
    ? <CanvasDocumentPanel source={documentSource} original={documentOriginal} bytes={documentBytes} document={saved} onOpenReference={onOpenReference}
        positionBlocked={current && canvasEditBlocked ? "工作区草稿核对完成后可修改画布。" : undefined}
        onSaveGeometry={current && documentLease.canWrite ? (canvas, nodeId, edit) => saveCanvasEdit((source, target) => withCanvasNodeGeometry(canvas, source, target, nodeId, edit)) : undefined}
        onSaveEdgeEndpoints={current && documentLease.canWrite ? (canvas, edgeId, endpoints) => saveCanvasEdit((source, target) => withCanvasEdgeEndpoints(canvas, source, target, edgeId, endpoints)) : undefined}
        onMoveNodeToFront={current && documentLease.canWrite ? (canvas, nodeId) => saveCanvasEdit((source, target) => withCanvasNodeInFront(canvas, source, target, nodeId)) : undefined}/> : null;
  const savedCanvas = document ? canvasPanelFor(document, purpose !== "history") : null;
  const canvasExportAction=document&&(isCanvasEditor(document.editor_json)||isCanvasSource(documentSource))?<button type="button" disabled={busy} onClick={()=>void singleWrite(()=>exportDocument("canvas"))}>Canvas 已保存版导出到产品资料目录</button>:null;
  const subtitleDesk=purpose==="reader" && !document && !!source && !!bytes &&
    original?.media_type==="application/x-subrip" && /\.srt$/i.test(source.original_name);
  const sourceAnchorLinks = <>
    {auxiliary?.anchorsUnavailable?<p className="muted">已保存引用列表未核对，不表示没有引用。</p>:anchors.length===0?<p className="muted">此来源尚无引用记录。</p>:null}
            {anchors.map((anchor) => { let location: Record<string, unknown> = {}; try { location = JSON.parse(anchor.position) ?? {}; } catch { /* Preserve unresolved position, never invent a locator. */ }
              const timing=isSubtitle(source?.original_name)?subtitleTiming(location):null;
              let projected:string|null=null;
              try{if(source)projected=citationLabel(source,anchor.position);}catch{/* malformed locator stays unresolved */}
              const name=projected??(typeof location.page==="number"?"第 "+location.page+" 页":
                timing?"字幕 "+(timing.cue_index+1)+" · "+timing.label:"来源引用");
              const suffix=anchor.location_status==="revision_mismatch"?" · 需重新定位":
                anchor.location_status!=="located"?" · 定位未核实":"";
              return <div key={anchor.anchor_id}><button type="button"
                aria-current={pickedSubtitle && verifiedPlace?.resume.anchor_id===anchor.anchor_id ? "location" : undefined}
                aria-label={subtitleDesk?name+suffix:undefined} title={subtitleDesk?name+suffix:undefined}
                disabled={anchor.location_status === "revision_mismatch"}
                onClick={() => void jump({ anchor_id:anchor.anchor_id, position:anchor.position, source_id: anchor.source_id, source_revision: anchor.source_revision })}>
                {subtitleDesk && <Bookmark size={16} aria-hidden/>}
                {subtitleDesk && timing && !suffix ? <>
                  <span>字幕 {timing.cue_index+1} ·</span>
                  <span className="cue-range">{timing.label}</span>
                </> : name+suffix}
              </button><RawReceiptButton iconOnly label="引用来源详细信息" category="data" payload={{anchor_id:anchor.anchor_id,source_revision:anchor.source_revision,position:anchor.position,location_status:anchor.location_status}}/></div>;
            })}
  </>;
  useEffect(()=>{
    if(comparison.current&&historicalDocument?.document_id===document?.document_id){
      comparison.current.focus({preventScroll:true});
      comparison.current.scrollIntoView?.({block:"nearest"});
    }
  },[historicalDocument,document?.document_id]);
  const restoreOwnerNotice=(record:DocumentDto)=><div role="note"><p>此固定记录由专属工作流管理；可读取、查看历史与导出，不通过普通正文恢复。</p>{onLibraryView&&recordOwnerRoute(record)&&<button type="button" onClick={()=>{const route=recordOwnerRoute(record);if(route)onLibraryView(route);}}>前往专属记录管理</button>}</div>;
  const selectedProtectedHistory=historicalDocument?.document_id===document?.document_id&&historicalDocument?.version===Number(restoreVersion)&&ownedRecordKeys(historicalDocument?.editor_json).length>0;
  const showVersionTimeline=purpose==="reader"||purpose==="history";
  const advancedVersionTools=<><label>恢复历史版本 <input type="number" min="1" max={document?.version} value={restoreVersion} onChange={(event) => setRestoreVersion(event.target.value)} /></label><button type="button" onClick={() => void readHistory()}>只读查看历史版本</button>{document&&(reservedRestore?(purpose==="history"?null:restoreOwnerNotice(document)):selectedProtectedHistory&&historicalDocument?(purpose==="history"?null:restoreOwnerNotice(historicalDocument)):<button type="button" disabled={busy||!documentLease.canWrite} onClick={() => void singleWrite(restore)}>读取并恢复版本</button>)}</>;
  const versionControls = document ? <><div ref={versionNavigation} tabIndex={-1} data-section="versions" aria-label="文档版本导航" className={showVersionTimeline?undefined:"draft-restore"}>
    {showVersionTimeline?<><ReaderVersionTimeline key={`${document.document_id}:${document.version}`} current={document.version}
       viewed={historicalDocument?.document_id === document.document_id ? historicalDocument.version : undefined}
       onRead={version => {if(purpose==="reader")setHistoricalDocument(null);else setRestoreVersion(String(version));void readHistory(version);}}/>
       {purpose==="history"&&(reservedRestore?restoreOwnerNotice(document):selectedProtectedHistory&&historicalDocument?restoreOwnerNotice(historicalDocument):null)}
       {purpose==="history"?<details className="draft-restore"><summary>高级版本定位与恢复</summary><p>旧版本编号是读取目标，实际读取后才显示已核对正文。恢复会创建新版本，不改写历史；请先保存当前草稿，再明确执行。</p>{advancedVersionTools}</details>:null}</>:advancedVersionTools}
  </div>
          {historicalDocument?.document_id===document.document_id?<section ref={comparison} tabIndex={-1} aria-label="历史版本详情"><h4>历史版本 {historicalDocument.version}</h4>
            {purpose&&<VersionChanges before={historicalDocument.text_projection} after={document.text_projection}/>}
            {purpose === "reader" ? <div className="reader-version-comparison" aria-label="已保存版本比较" role="group">
              <div><h5>第 {historicalDocument.version} 版 · 历史正文</h5><pre className="document-snapshot-text" tabIndex={0} aria-label="历史正文">{historicalDocument.text_projection}</pre></div>
              <div><h5>第 {document.version} 版 · 当前已保存正文</h5><pre className="document-snapshot-text" tabIndex={0} aria-label="当前已保存正文">{document.text_projection}</pre></div>
            </div> : <ObsidianBasesReading document={historicalDocument} onOpenReference={onOpenReference}><pre className="document-snapshot-text">{historicalDocument.text_projection}</pre></ObsidianBasesReading>}
            <SavedDocumentMetadata document={historicalDocument} onTag={setSelectedTag}/>
            {historicalDocument.version < document.version && <DocumentBacklinks historical
              key={`backlinks:${historicalDocument.document_id}:${historicalDocument.version}:${historicalDocument.content_sha256}`}
              document={historicalDocument} onOpenReference={onOpenReference}/>}
            <DocumentEmbeds key={`${historicalDocument.document_id}:${historicalDocument.version}:${historicalDocument.content_sha256}`} editor={historicalDocument.editor_json} onOpenReference={onOpenReference}/>{savedCollection(historicalDocument)}{canvasPanelFor(historicalDocument)}{historicalDocument.revision_basis?<RawReceiptButton label="历史修订依据" payload={historicalDocument.revision_basis} />:<p>此版本没有记录修订依据。</p>}<PortableDocumentExchange key={historicalDocument.version} saved={historicalDocument} exportOnly/>{purpose === "reader" && historicalDocument.version < document.version && (reservedRestore||ownedRecordKeys(historicalDocument.editor_json).length>0) ? restoreOwnerNotice(historicalDocument) : purpose === "reader" && historicalDocument.version < document.version ? <details><summary>恢复为新版本</summary>
              <p>恢复不会改写旧版。请先保存当前草稿，再明确执行。</p>
              <button type="button" disabled={busy||!documentLease.canWrite} onClick={() => {const version = historicalDocument.version; void singleWrite(() => restore(version));}}>从第 {historicalDocument.version} 版创建新版本</button>
            </details> : null}<button type="button" onClick={()=>{historyGeneration.current+=1;setHistoricalDocument(null);}}>关闭历史详情</button></section>:null}</> : null;
  const sourceAuxiliaryStatus = auxiliary?<section aria-label="原件补充信息" className="reader-original-read-state">
    <ContentMeta>原件字节已核对，可以继续阅读。</ContentMeta>
    {auxiliary.anchorsUnavailable?<p>已保存引用列表暂不可用；独立转换仍可选择，原引用不会被删除或自动迁移。</p>:null}
    {auxiliary.linkedDocumentUnavailable?<p>关联草稿暂未核对；先重新核对，不能另建同源草稿。</p>:null}
    <button type="button" disabled={busy||dirty.current||writeInFlight.current||!!noteAttempt.current} onClick={retrySourceAuxiliary}>重新核对原件补充信息</button>
  </section>:null;
  const pendingRecoveryBody=working?.state.pending_original??noteAttempt.current?.body;
  const canvasRecoveryBlocked=!!pendingRecoveryBody&&isCanvasEditor(pendingRecoveryBody.editor_json)&&!canvasDraftReady;
  const noteRecovery=noteUncertain?<div key="pending-original-note-recovery" aria-label="待确认的笔记创建"><p>笔记创建结果尚未确认；先检查结果，再重试同一次操作。</p><button disabled={busy||canvasRecoveryBlocked} onClick={()=>void singleWrite(createOriginal)}>重试同一次笔记创建</button><button disabled={busy||canvasRecoveryBlocked} onClick={()=>void singleWrite(()=>createOriginal(true))}>检查笔记创建结果</button></div>:null;
  const readerOwnsNoteRecovery=purpose==="reader"||purpose==="history";
  // A verified citation requests an exact page; only the reader can report its completed draw.
  // Keep the detailed handoff on demand rather than repeating the renderer's status above the PDF.
  const pdfCitationPage=!failure&&message ? /^已核对原件与原引文；已请求固定 PDF 第 ([1-9]\d*) 页，阅读器将单独核对页码并绘制。不定位行，原引文保留。$/.exec(message)?.[1] : undefined;
  const messageFeedback=message ? !failure&&message==="原件与导入时一致。草稿与原件分开保存。" ?
    <ContextDisclosure summary="原件一致 · 草稿独立" announce><p>{message}</p></ContextDisclosure> : pdfCitationPage ?
    <ContextDisclosure key={pdfCitationPage} summary={`引文已核对 · 目标第 ${pdfCitationPage} 页（仅页码）`} announce><p>{message}</p></ContextDisclosure> :
    <p role={failure ? "alert" : "status"}>{message}</p> : null;
  const feedback = <>{sourceAuxiliaryStatus}{readerOwnsNoteRecovery?null:noteRecovery}{messageFeedback}{failure&&importFailure?.summary===message?<RawReceiptButton label="原件导入错误详细信息" category="data" payload={importFailure.detail}/>:null}{failureReason ? <p className="state-reason">{failureReason}</p> : null}</>;
  // List reads own one announcement; content/write outcomes remain independent.
  const listFailureReason=listFailure ? coreFailureReason(listFailure.origin) : null;
  const refreshListButton=<button type="button" data-context-command="refresh" data-context-reason="正在读取列表" disabled={refreshingLists} onClick={refreshReader}>刷新资料列表</button>;
  const listStatus=<>{refreshingLists?<p role="status">{libraryBootSettled?"正在刷新资料列表…":"正在读取资料…"}</p>:null}{listError && <p role="alert">{listError}</p>}{listError && listFailureReason && <p className="state-reason">{listFailureReason}</p>}{listFailure && <RawReceiptButton label="资料列表读取错误" payload={listFailure.origin}/>}</>;
  const listControls=<section className="library-list-controls" aria-label="资料列表刷新">{refreshListButton}{listStatus}</section>;
  // Format uses the loaded filename extension only, not MIME or conversion qualification.
  const sourceFor=(item:DocumentSummaryDto)=>sources.find(value=>value.source_id===item.source_id&&value.source_revision===item.source_revision);
  const sourceFormat=(name:string)=>/\.([a-z0-9]{1,8})$/i.exec(name)?.[1]?.toUpperCase()??"unknown";
  const formatLabel=(format:string)=>format==="unknown"?"无明确扩展名":format;
  const formatChoices=[...new Set([...sources.map(item=>sourceFormat(item.original_name)),...(formatFilter?[formatFilter]:[])])].sort();
  const sourceFormatMatches=(item:SourceDto)=>!formatFilter||sourceFormat(item.original_name)===formatFilter;
  const filteredDocuments = orderLoadedLibrary(documents.filter(item => {
    if(fullOriginalView||reviewFilter!=="all")return false;
    if(contentFilter === "original" && item.source_id) return false;
    if(contentFilter === "linked" && !item.source_id) return false;
    if(contentFilter === "collection" && item.has_collection !== true) return false;
    if(!matchesTag(item,selectedTag))return false;
    const pinnedSource=sourceFor(item);
    if(formatFilter&&(!pinnedSource||!sourceFormatMatches(pinnedSource)))return false;
    const sourceName=pinnedSource?.original_name??"";
    return `${item.title} ${documentDisplayTitle(item.title)} ${sourceName}`.toLocaleLowerCase().includes(documentSearch.trim().toLocaleLowerCase());
  }),purpose==="library"?titleOrder:"listed",item=>documentDisplayTitle(item.title));
  const collectionPresenceUnknown = documents.some(item=>typeof item.has_collection!=="boolean");
  function selectForReading(row:DocumentSummaryDto,trigger?:HTMLButtonElement) {
    if(onOpenListedDocument) {onOpenListedDocument(row,trigger);return;}
    const id=row.document_id;
    if(onOpenDocument) {if(trigger)onOpenDocument(id,trigger);else onOpenDocument(id);} else void openDocument(id);
  }
  const tagInformationIncomplete=documents.some(item=>item.metadata_status!=="COMPLETE"||!Array.isArray(item.tags));
  const hasFilters = Boolean(reviewFilter!=="all" || documentSearch || selectedTag || contentFilter !== "all" || formatFilter);
  const showTags = selectedTag || tagInformationIncomplete || nextDocumentCursor || documents.some(item => item.tags?.length);
  function clearFilters() {
    setDocumentSearch("");
    setSelectedTag("");
    setContentFilter("all");
    setReviewFilter("all");
    setFormatFilter("");
    librarySearch.current?.focus();
  }
  const tagControls=<TagNavigation documents={documents} value={selectedTag} onChange={tag=>{setSelectedTag(tag);setReviewFilter("all");}}/>;
  const visibleOriginals = purpose === "library" && onReadSource && !selectedTag && contentFilter === "all"
    ? orderLoadedLibrary(sources.filter(item => sourceFormatMatches(item)&&(reviewFilter==="all"||visit.status(item)===reviewFilter)&&item.original_name.toLocaleLowerCase().includes(documentSearch.trim().toLocaleLowerCase())),titleOrder,item=>item.original_name)
    : purpose === "reader" && onReadSource
      ? sources.filter(item => item.source_id !== source?.source_id)
      : [];
  const sourceNameGroups=new Map<string,SourceDto[]>();
  for(const item of sources){const name=item.original_name.toLocaleLowerCase();const group=sourceNameGroups.get(name)??[];group.push(item);sourceNameGroups.set(name,group);}
  for(const group of sourceNameGroups.values())group.sort((a,b)=>sourceKey(a).localeCompare(sourceKey(b)));
  const originalSequence=(item:SourceDto)=>{const group=sourceNameGroups.get(item.original_name.toLocaleLowerCase())??[];return group.length>1?group.findIndex(other=>sourceKey(other)===sourceKey(item))+1:0;};
  const originalLabel=(item:SourceDto)=>{const prefix=item.source_revision.slice(0,12),group=sourceNameGroups.get(item.original_name.toLocaleLowerCase())??[];return `打开原件 ${item.original_name} · ${prefix}${group.filter(other=>other.source_revision.slice(0,12)===prefix).length>1?` · 同名 ${originalSequence(item)}`:""}`;};
  const documentNameGroups=new Map<string,DocumentSummaryDto[]>();
  for(const item of documents){const title=documentDisplayTitle(item.title);const group=documentNameGroups.get(title)??[];group.push(item);documentNameGroups.set(title,group);}
  for(const group of documentNameGroups.values())group.sort((a,b)=>a.document_id.localeCompare(b.document_id));
  const documentSequence=(item:DocumentSummaryDto)=>{const group=documentNameGroups.get(documentDisplayTitle(item.title))??[];return group.length>1?group.findIndex(other=>other.document_id===item.document_id)+1:0;};
  // A directory row describes a version, not verified content. Bind it to the
  // workspace that returned this particular object, even after a restore.
  async function inspectLibrarySelection(row:SourceDto|DocumentSummaryDto,trigger:HTMLButtonElement){
    if(!onInspect||!originalDirectoryActive||listRefreshInFlight.current||listError||listFailure)return;
    const ticket=++detailRequest.current;
    const basis=futureHost.scopeOf(row);
    const fixed="document_id" in row ? fixedDocumentObject("document",row) : fixedSourceObject("source",row);
    const reject=()=>setDetailError("无法核对工作区或资料版本，未打开详情。请刷新资料列表后重试。");
    if(!basis||fixed?.version.state!=="fixed")return reject();
    const expected={workspace_id:basis.workspaceId,restore_epoch:basis.restoreEpoch};
    const current=()=>libraryMounted.current&&trigger.isConnected&&ticket===detailRequest.current;
    let scope;
    try{scope=await readResourceScope();}
    catch{if(current())reject();return;}
    if(!current())return;
    const live=futureHost.capture().scope;
    if(!sameScope(expected,scope)||futureHost.scopeOf(row)!==basis||!live||
       live.workspaceId!==basis.workspaceId||live.restoreEpoch!==basis.restoreEpoch||
       ("document_id" in row
         ? row.document_id!==fixed.id||String(row.version)!==fixed.version.revision||row.content_sha256!==fixed.version.sha256
         : row.source_id!==fixed.id||row.source_revision!==fixed.version.revision||row.sha256!==fixed.version.sha256))return reject();
    setDetailError("");
    if("document_id" in row){
      setSelectedRow(row.document_id);
      onInspect({title:documentDisplayTitle(row.title),source:row.source_id?"关联原件文档":"独立文档",lifecycle:"已保存，内容审核需另行确认",version:String(row.version),
        material:{documentId:row.document_id,version:row.version,digest:row.content_sha256,sourceId:row.source_id??undefined,revision:row.source_revision??undefined},openReference:onOpenReference,
        detail:"当前所选列表中的固定文档版本；核对正文请打开文档。",identityDetails:{document_id:row.document_id,version:row.version,content_sha256:row.content_sha256,source_id:row.source_id,source_revision:row.source_revision}}, {reveal:true});
    }else{
      setSelectedRow(sourceKey(row));
      onInspect({title:row.original_name,source:"已保存的原件",lifecycle:"原件已保存",rawSha256:row.sha256,updatedAt:row.imported_at,
        material:{sourceId:row.source_id,revision:row.source_revision},openReference:onOpenReference,
        detail:"固定原件身份；查看详情不代表已核对原件正文。",identityDetails:{source_id:row.source_id,source_revision:row.source_revision,raw_sha256:row.sha256}}, {reveal:true});
    }
  }
  const renderOriginal = (item:SourceDto) => <li key={sourceKey(item)}>
    <article className="stitch-document-card" data-selected={selectedRow===sourceKey(item)} data-context-surface="library-source" data-context-identity={sourceKey(item)}>
      <span className="stitch-document-kind" aria-hidden="true">{/\.([a-z0-9]{1,5})$/i.exec(item.original_name)?.[1]?.toUpperCase()??"原件"}</span>
      <div className="stitch-document-card-copy"><h4>{purpose==="library"&&onInspect?<button type="button" className="library-title-inspect" data-context-command="details" data-context-label="查看原件详情" data-context-reason="请先刷新并核对资料列表" disabled={!originalDirectoryActive||refreshingLists||!!listError||!!listFailure} aria-label={originalLabel(item).replace("打开原件","查看原件详情")} onClick={event=>void inspectLibrarySelection(item,event.currentTarget)}><span data-context-copy="复制原件名称">{item.original_name}</span></button>:item.original_name}</h4>
        <p>固定原件{originalSequence(item)?` · 同名 ${originalSequence(item)}${item.imported_at?` · ${item.imported_at.slice(0,10)}`:""}`:""} {visit.status(item)!=="pending" && <span className="material-status" data-review={visit.status(item)}>{reviewLabels[visit.status(item)]}</span>}</p>
      </div>
      <RawReceiptButton iconOnly label="原件身份与版本" category="data"
        payload={{source_id:item.source_id,source_revision:item.source_revision,sha256:item.sha256}}/>
      <button type="button" data-open-row="" data-context-command="read" data-context-label="打开固定原件" data-context-disabled={!onReadSource||refreshingLists||!!listError} data-context-reason={onReadSource?"请先刷新并核对资料列表":"当前无法打开原件"} aria-current={selectedRow===sourceKey(item)?"true":undefined} onFocus={()=>setSelectedRow(sourceKey(item))} aria-label={originalLabel(item)}
        onClick={() => {
          if (!onReadSource?.({source_id:item.source_id,source_revision:item.source_revision,sha256:item.sha256,...(purpose === "reader" ? {originalOnly:true as const} : {})})) {
            setFailure(true);setMessage("未打开所选原件，当前资料保留。");
          }
        }}>打开原件</button>
    </article>
  </li>;
  const originalsList = (visibleOriginals.length > 0 || purpose==="library" && navigation?.section==="sources") && <section
    ref={sourceNavigation} data-section="sources" tabIndex={-1} aria-label="原件" className={purpose==="reader"?"stitch-reader-original-choices":undefined}>
    {!visibleOriginals.length && <p>{listError?"原件列表暂时无法读取，请刷新后重试。":refreshingLists?"正在读取原件…":sources.length?"当前筛选下没有可见原件，请调整筛选。":"还没有原件，可先导入资料。"}</p>}
    {purpose==="reader"&&<header><h3>保留原件</h3><p>直接查看固定原件与已保存的转换结果；不会自动创建笔记或改写续读位置。</p></header>}
    <ul className="stitch-document-cards">{visibleOriginals.slice(0,5).map(renderOriginal)}</ul>
    {visibleOriginals.length > 5 && <details>
      <summary>更多原件（{visibleOriginals.length - 5}）</summary>
      <ul className="stitch-document-cards">{visibleOriginals.slice(5).map(renderOriginal)}</ul>
    </details>}
    {purpose!=="library"&&sources.length >= 500 && <p>仅列出最近 500 份原件，可从导入页按编号打开。</p>}
  </section>;
  // The reader already offers import and a new note. Keep filters and pagination independent.
  const readerEmptyActions = (purpose === "reader" || purpose === "history") && !document && !source
    && !documents.length && !nextDocumentCursor && !selectedTag && !documentSearch.trim() && contentFilter === "all" && !formatFilter;
  const documentList = <>
    <nav ref={documentNavigation} tabIndex={-1} data-guide="saved-documents" data-section="documents" aria-label="已保存文档" className="stitch-document-list">
      <ul className="stitch-document-cards">
        {filteredDocuments.map(item => <li key={item.document_id}>
          <article className="stitch-document-card" data-selected={selectedRow===item.document_id} data-context-surface="document-card" data-context-identity={JSON.stringify([item.document_id,item.version,item.content_sha256])}>
            <span className="stitch-document-kind" aria-hidden="true">{item.has_collection === true ? "集合" : "文档"}</span>
            <div className="stitch-document-card-copy"><h4>{purpose==="library"&&onInspect?<button type="button" className="library-title-inspect" data-context-command="details" data-context-label="查看文档详情" data-context-reason="请先刷新并核对资料列表" disabled={!originalDirectoryActive||refreshingLists||!!listError||!!listFailure} aria-label={`查看文档详情 ${documentDisplayTitle(item.title)}${documentSequence(item)?` · 同名 ${documentSequence(item)}`:""}`} onClick={event=>void inspectLibrarySelection(item,event.currentTarget)}><span data-context-copy={item.title?"复制标题":undefined}>{documentDisplayTitle(item.title)}</span></button>:documentDisplayTitle(item.title)}</h4><p>{documentSequence(item)?`同名 ${documentSequence(item)} · `:""}{item.source_id ? "关联原件文档" : "独立文档"}{item.source_id ? <> · {sourceFor(item)?.original_name ?? "已绑定来源（版本待核对）"}</> : null}</p>{item.has_collection===true?<small>含保存版集合</small>:null}</div>
            <span className="stitch-document-version">v{item.version}</span>
            <button type="button" data-open-row="" onFocus={()=>setSelectedRow(item.document_id)} data-context-command="read" data-context-label={purpose==="history"?"查看版本历史":"打开文档 V"+item.version} data-context-disabled={refreshingLists||!!listError} data-context-reason="请先刷新并核对资料列表" onClick={event=>selectForReading(item,event.detail===0&&event.nativeEvent.isTrusted?event.currentTarget:undefined)} aria-label={`${purpose==="history"?"查看版本历史":"打开文档"} ${documentDisplayTitle(item.title)}${documentSequence(item)?` · 同名 ${documentSequence(item)}`:""}`}>{purpose==="history"?"查看版本历史":"打开文档"}</button>
          </article>
        </li>)}
      </ul>
      {contentFilter==="collection"&&collectionPresenceUnknown?<p role="status">部分已加载文档未提供集合信息，无法据此判断没有集合。可刷新列表或从全部内容打开文档查看。</p>:null}
      {!readerEmptyActions && !failure && !message && !listError && !refreshingLists && !visibleOriginals.length && filteredDocuments.length===0 && !(purpose==="library"&&formatFilter) && !(contentFilter==="collection"&&collectionPresenceUnknown) && !(selectedTag&&tagInformationIncomplete) ? <p>{selectedTag ? documentSearch.trim()||contentFilter!=="all" ? "已加载文档中没有同时匹配当前筛选的内容。" : nextDocumentCursor ? "已加载文档中没有匹配标签；可继续加载更多文档。" : "已加载文档中没有匹配标签。" : contentFilter==="collection" ? documentSearch.trim()&&documents.some(item=>item.has_collection===true) ? "已加载集合中没有匹配文档。" : nextDocumentCursor ? "已加载文档中没有集合；可继续加载更多文档。" : "当前列表没有集合文档。" : documents.length ? "已加载内容中没有匹配文档。" : "暂无已保存文档，可以新建原创笔记。"}</p> : null}
    </nav>
    {nextDocumentCursor ? <button type="button" disabled={loadingDocuments} onClick={()=>void loadMoreDocuments()}>{loadingDocuments ? "正在加载文档…" : "加载更多文档"}</button> : null}
  </>;
  const originalTextCitation=source&&bytes&&!auxiliary?.anchorsUnavailable&&/\.(txt|md)$/i.test(source.original_name)?<OriginalTextCitation readingRegion={!document&&original?.media_type.startsWith("text/")?textRegion:undefined} sourceId={source.source_id} revision={source.source_revision} bytes={bytes} onAnchor={anchor=>setAnchors(previous=>[...previous.filter(item=>item.anchor_id!==anchor.anchor_id),anchor])}/>:null;
  const relationMapping=relationSelection?<IngestRelationsPanel key={JSON.stringify(relationSelection)} selection={relationSelection} document={document} documents={documents} dirty={dirtyDocumentIds.current.size>0||!!noteAttempt.current||!!sharedDraft} canWrite={documentLease.canWrite} write={relationWrite} onApplied={relationApplied} onPendingChange={pending=>{relationPending.current=pending;publishDirtyState();}} onOpenDocument={id=>{if(!dirty.current&&!writeInFlight.current)void openDocument(id,undefined,undefined,true);}} onMore={()=>void loadMoreDocuments()} hasMore={!!nextDocumentCursor}/>:null;
  const folderRelations=<>
    <div className="space-section-region" data-section="folder" tabIndex={-1} aria-label="目录批量导入"><FolderIngest requestedBatch={relationSelection??undefined} onOpenSource={(id,job,revision)=>void openFolderSource(id,job,revision)} onSelectRelations={selectFolderRelations}/></div>
    {relationMapping}
  </>;
  const learningDocument = purpose === "reader" && document && readerLearningSnapshot?.document_id === document.document_id
    ? readerLearningSnapshot : null;
  const studyKey = document ? `deeptutor:${document.document_id}` : "";
  const learningPanelOpen = Boolean(learningDocument && showReaderLearning);
  const readerPanelOpen = showReaderDetails || showVersions || learningPanelOpen || purpose === "history";
  const historyBody=useRef<HTMLElement>(null);
  // The library and reader share this mounted workspace, including special record views.
  const documentViewMissed=useDisplayedDocument(historyBody,retainedInitialProof?.expected,
    purpose==="reader" && readerActive && !classroom.active && !initialSourceTarget && document &&
    !assetGrantRecord && !machineRubricRecord && !aiAssetRecord && !coursePositionRecord && !journal &&
    selectedDocument?.value===document && selectedDocument.request===retainedInitialProof?.expected &&
    !sharedDraft && !documentDrafts[document.document_id] && !dirtyDocumentIds.current.has(document.document_id)
      ? document : undefined,coreReading?.session,activationRevision);
  const historyProperties=useRef<HTMLHeadingElement>(null);
  const historyInspectorScroll=useRef<HTMLDivElement>(null);
  const focusHistory=(target:HTMLElement|null)=>{target?.focus({preventScroll:true});target?.scrollIntoView?.({block:"nearest"});};
  const focusHistoryProperties=()=>{
    if(historyInspectorScroll.current)historyInspectorScroll.current.scrollTop=0;
    focusHistory(historyProperties.current);
    historyInspectorScroll.current?.querySelector("[data-document-properties]")?.scrollIntoView?.({block:"nearest"});
  };
  useEffect(()=>{
    if(!readerPanelOpen||!document)return;
    const panel=window.document.getElementById(readerDetailsId);
    const target=showVersions?versionNavigation.current??panel:panel;
    if(readerPanelTrigger.current&&target){
      target.focus({preventScroll:true});target.scrollIntoView?.({block:"nearest"});
      if(learningPanelOpen&&panel)panel.scrollTop=0;
    }
  },[showVersions,learningPanelOpen,readerPanelOpen,readerDetailsId,document?.document_id]);
  const libraryDirectoryRow=purpose==="library"?(visibleOriginals.find(row=>sourceKey(row)===selectedRow)??filteredDocuments.find(row=>row.document_id===selectedRow)):undefined;
  if(purpose === "library") return <section className="stitch-library-page" aria-label="资料库文档视图" data-stitch-library="library">
    <div className="stitch-library-browser library-business-only">
      <LibraryReaderNavigation purpose="library" onLibraryView={onLibraryView} className="library-route-navigation"/>
      <div className="library-content">
    <GlassSurface as="section" material="pane" lens={false} className="sideglass-stage-body sideglass-library-body" data-context-surface="library" data-context-identity={contentFilter}>
    <PageHeader sideglassStage sideglassCompact="toolbar" eyebrow="资料库" title="资料与知识" actions={
      <Toolbar label="资料库操作" className="stitch-library-actions">
        {!fullOriginalView&&refreshListButton}
        {knowledgeLedger && <Button variant="secondary" aria-expanded={knowledgeLedger.expanded} onClick={knowledgeLedger.onToggle}>{knowledgeLedger.expanded ? "关闭知识账本" : "浏览知识账本"}</Button>}
        <Button variant="secondary" data-context-command="import" data-context-reason="导入入口暂不可用" onClick={onOpenImport} disabled={!onOpenImport}>导入原件</Button>
        <Button variant="primary" data-context-command="create" data-context-reason={noteUncertain?"请先核对上一笔保存结果":"正在保存"} disabled={busy||noteUncertain} onClick={()=>void singleWrite(createOriginal)}>新建笔记</Button>
      </Toolbar>
    } />
    <Toolbar label="内容筛选" className="stitch-library-quick-views library-business-facets">
      <button type="button" data-context-command={contentFilter==="all"?undefined:"view"} aria-pressed={contentFilter==="all"} onClick={()=>{setReviewFilter("all");setContentFilter("all");}}>全部内容</button>
      <button type="button" data-context-command={fullOriginalView?undefined:"view"} aria-pressed={fullOriginalView} onClick={()=>setContentFilter("sources")}>全部原件</button>
      <button type="button" aria-pressed={contentFilter==="original"} onClick={()=>{setReviewFilter("all");setContentFilter("original");}}>独立文档</button>
      <button type="button" aria-pressed={contentFilter==="linked"} onClick={()=>{setReviewFilter("all");setContentFilter("linked");}}>关联原件</button>
      <button type="button" aria-pressed={contentFilter==="collection"} onClick={()=>{setReviewFilter("all");setContentFilter("collection");}}>集合文档</button>
      {onLibraryView?<><Button variant="secondary" onClick={()=>onLibraryView("04")}><Network size={16} aria-hidden/>关系图谱</Button><Button variant="secondary" onClick={()=>onLibraryView("23")}>我的资源（收藏与排序）</Button></>:null}
      {!fullOriginalView&&showTags?<details open={selectedTag?true:undefined} className="stitch-library-tags library-business-tags"><summary>保存版标签{selectedTag?" · "+selectedTag:""}</summary>{tagControls}</details>:null}
      <ContextDisclosure summary="集合与视图"><p>从集合文档进入保存版表格、列表、看板、日历和画廊；筛选覆盖已加载文档，可继续分页。</p><Button variant="secondary" onClick={()=>onOpenCapability?.("CAP-0020")} disabled={!onOpenCapability}>查看集合能力详情</Button></ContextDisclosure>
    </Toolbar>
    {!fullOriginalView&&(refreshingLists||listError||listFailure)?<section className="sideglass-library-read-state" aria-label="资料列表读取状态">{listStatus}</section>:null}
    {knowledgeLedger?.panel}
    {detailError && <p role="alert">{detailError}</p>}
    {feedback}
    {fullOriginalView?<section ref={sourceNavigation} data-section="sources" tabIndex={-1} aria-label="全部原件" className="stitch-library-results" onKeyDown={event=>moveInList(event)}>
      <FullOriginalDirectory active={originalDirectoryActive} query={originalQuery} onQueryChange={setOriginalQuery} selectedRow={selectedRow} onSelectRow={setSelectedRow}
        reviewStatus={visit.status} onReadSource={onReadSource} onInspect={onInspect} onOpenReference={onOpenReference} hostScope={futureHost.scope} futureHostActive={futureHostActive&&!knowledgeLedger?.expanded}/>
    </section>:<>
      <Toolbar label="筛选已保存内容" className="stitch-library-filters stitch-library-compact-toolbar">
        <Field data-context-command="search" data-context-label="搜索已加载资料" label="筛选已加载文档标题与来源" labelClassName="sr-only" ref={librarySearch} type="search"
          aria-label="筛选已加载文档标题与来源" placeholder="搜索标题、来源…" value={documentSearch}
          onKeyDown={event=>moveInList(event,true)} onChange={event=>setDocumentSearch(event.target.value)} />
        <AaosSelect<"all"|Review> contextCommand="filter" label="原件核对状态" showLabel={false} value={reviewFilter}
          options={[{value:"all",label:"全部状态"},...(Object.entries(reviewLabels) as [Review,string][]).map(([value,label])=>({value,label}))]}
          onValueChange={next=>{
            setReviewFilter(next);
            if(next!=="all"){setSelectedTag("");setContentFilter("all");}
          }} />
        <AaosSelect<string> contextCommand="filter" label="已加载原件格式" showLabel={false} value={formatFilter} options={[{value:"",label:"全部格式"},...formatChoices.map(format=>({value:format,label:formatLabel(format)}))]} onValueChange={setFormatFilter}/>
        <AaosSelect<LibraryTitleOrder> contextCommand="sort" label="已加载标题排序" showLabel={false} value={titleOrder} options={[{value:"listed",label:"列表原序"},{value:"title_asc",label:"标题升序"},{value:"title_desc",label:"标题降序"}]} onValueChange={setTitleOrder}/>
        <ContextDisclosure className="stitch-library-scope-context" summary="范围 · 已加载"><p>仅筛选和排序已加载资料；原件与文档分别按标题排序，格式按原件文件扩展名识别</p></ContextDisclosure>
      </Toolbar>
      <section ref={results} onKeyDown={event=>moveInList(event)} className="stitch-library-results" aria-label="已保存内容列表">
        <header>
          <h3>已保存内容</h3>
          {hasFilters ? <button type="button" data-context-command="filter" onClick={clearFilters}>清除全部筛选</button> : null}
          <span className="stitch-library-loaded-count" aria-live="polite">
            {listError ? "读取未确认" : <>{visibleOriginals.length > 0||hasFilters&&sources.length>0 ? `已加载原件 ${visibleOriginals.length} 份 · ` : ""}{hasFilters ? `匹配 ${filteredDocuments.length} / ` : ""}已加载 {documents.length} 篇</>}
          </span>
        </header>
        {sources.length>=500?<p role="status">总览仅显示最近 500 份原件。要搜索所有原件，请打开资料范围中的「全部原件」。</p>:null}
        {hasFilters&&!listError&&!listFailure&&!refreshingLists&&!visibleOriginals.length&&!filteredDocuments.length?<div role="status"><p>{formatFilter?"当前格式与其他筛选条件在已加载资料中未匹配（尚未核对来源不计入）；不代表全库无原件。全库搜索使用关键词，不沿用此格式筛选。":"这里仅筛选已加载资料；未匹配不代表全库无原件。"}</p><Button variant="secondary" onClick={()=>{setOriginalQuery(documentSearch.trim());setContentFilter("sources");}}>搜索全部原件</Button></div>:null}
        {navigation?.section==="anchors" && <section ref={anchorNavigation} data-section="anchors" tabIndex={-1} aria-label="来源锚点">
          <p>请先选择实际来源原件，再查看该版本的引文。未关联原件的文档可以没有来源锚点。</p>
        </section>}
        {originalsList}
        {documentList}
        {/* Focusing a row must not insert content above the pending pointer click. */}
        <FutureHostBoundary page="P02" anchor="library.originalInspector" active={futureHostActive&&!refreshingLists&&!listError&&!knowledgeLedger?.expanded}
          scope={futureHost.scope} object={libraryDirectoryObject(libraryDirectoryRow)} objectScope={futureHost.scopeOf(libraryDirectoryRow)}/>
        <div className="stitch-library-capture-context">
          <ContextDisclosure summary="笔记无需先导入或建课"><p>灵感、经验或阶段成果可直接新建笔记，不要求导入原件或创建课程。{knowledgeLedger&&<>可在「浏览知识账本」查找已接纳知识，按需引用、研究或学习；AI 使用另需明确授权。</>}</p></ContextDisclosure>
          {knowledgeLedger&&<ContentMeta>AI 使用需明确授权</ContentMeta>}
        </div>
      </section></>}
      </GlassSurface>
      </div>
    </div>
  </section>;
  const mediaOriginal = original?.media_type.startsWith("audio/") || original?.media_type.startsWith("video/");
  const seekSourceMedia = (sourceId: string, seconds: number) => {
    setMediaSeek(previous => ({ sourceId, milliseconds: seconds * 1000, sequence: (previous?.sequence ?? 0) + 1 }));
  };
  const readerMediaSeek = source && mediaOriginal && (!document || (linkedOriginal
    && documentSource?.source_id === source.source_id && documentSource.source_revision === source.source_revision))
    ? (seconds: number) => {
        if (document) setShowSource(true);
        seekSourceMedia(source.source_id, seconds);
      }
    : undefined;
  const resumePageCount=source&&initialSourceTarget?.source_id===source.source_id&&
    initialSourceTarget.source_revision===source.source_revision&&initialSourceTarget.sha256===source.sha256&&
    !initialSourceTarget.originalOnly?initialSourceTarget.pdfPageCount:undefined;
  // open() publishes these bytes only after checking the selected source identity and SHA.
  // An original can be read before it has any editable Document.
  const sourcePreview=source&&original&&bytes ? isCanvasSource(source) ? <CanvasDocumentPanel source={source} original={original} bytes={bytes}/> : isPdf ? <Suspense fallback={<p>正在载入 PDF 阅读器…</p>}><><BookmarkablePdfReader source={source} bytes={bytes} page={page} onPageChange={setPage} focusRequest={focusRequest} expectedPageCount={resumePageCount} onRendered={view.onRendered}/><PdfPageRecognition key={`pages:${source.source_id}:${source.source_revision}`} sourceId={source.source_id} onPageSelect={setPage} currentPage={page}/></></Suspense>
    : locatedCell?.owner===source.source_id && original.media_type==="application/vnd.oasis.opendocument.spreadsheet" ?
      <article className="reader-located-cell" aria-label="原件单元格" tabIndex={-1} ref={cellTarget}>
        <p className="reader-cell-caption">固定定位值 · 只读单元格</p>
        <h5>{sheetAddress(locatedCell.cell.path)}</h5><pre><mark>{locatedCell.cell.value}</mark></pre>
        <SheetWindowTable cell={locatedCell.cell}/>
        <small>定位记录 · {locatedCell.cell.path}　— 表示无可用的提取记录</small>{saveReadingPlace}
      </article>
    : original.media_type==="application/vnd.oasis.opendocument.spreadsheet" ?
      <div className="reader-format-handoff"><p>ODS 工作表 · 选择已核对的单元格引用，可查看该表相邻行列。</p>
        {purpose==="reader"?<button onClick={()=>setCandidateEditing(true)}>查看此原件的转换内容</button>:null}</div>
    : original.media_type.startsWith("image/") ? <OcrImageReader key={`${source.source_id}:${source.source_revision}:${auxiliary?.anchorsUnavailable?"references-unavailable":"references-ready"}`} sourceId={source.source_id} revision={source.source_revision} name={source.original_name} original={original} anchors={anchors} seek={ocrSeek}/>
    : original.media_type==="multipart/related" ? <div className="reader-format-handoff"><p>MHTML 网页归档原件已保全。通过转换读取正文、根部件位置和损失说明；不加载脚本、图片或外部地址。</p>{purpose==="reader"?<button onClick={()=>setCandidateEditing(true)}>读取 MHTML 正文与位置</button>:null}</div>
    : original.media_type === "application/x-subrip" ? subRipPreview(bytes, textRegion, purpose === "reader")
    : original.media_type.startsWith("text/") ? <><pre ref={textRegion} data-context-native="" data-subtitles={isSubtitle(source.original_name)||undefined} tabIndex={purpose==="reader"?0:-1} aria-label={purpose==="reader"?"并排原件正文":"原件正文"}>{new TextDecoder().decode(bytes)}</pre>{!pickedSubtitle && saveReadingPlace}</>
    : mediaOriginal ? <MediaReader key={`media:${source.source_id}`} bytes={bytes} mediaType={original.media_type} seek={mediaSeek?.sourceId===source.source_id?mediaSeek:undefined} onDuration={seconds=>setMediaDuration({sourceId:source.source_id,seconds})}/>
    : <div className="reader-format-handoff"><p>此格式暂不能在这里直接预览，可查看同一来源已提取的文字，或保留原件写笔记。</p>{purpose==="reader"?<button onClick={()=>setCandidateEditing(true)}>查看此原件的转换内容</button>:null}</div> : null;
  const canvasDraftBlocked=source!==null&&isCanvasSource(source)&&!canvasDraftReady;
  const researchOrigin=source&&initialSourceTarget?.source_id===source.source_id
    &&initialSourceTarget.source_revision===source.source_revision&&initialSourceTarget.sha256===source.sha256
    ?initialSourceTarget.research_origin:undefined;
  // A subtitle can have saved time references before the reader has a linked note.
  // Once a note exists the same links live in its details pane.
  const standaloneSubtitleLinks = !document && isSubtitle(source?.original_name) && anchors.length > 0 ?
    <section aria-label="原件引用定位">
      <h4>原件引用定位</h4>
      {sourceAnchorLinks}
      {subtitleExcerpt}
    </section> : null;
  // The independent TXT/Markdown reader can reopen a confirmed raw-byte anchor
  // here; transform selections still belong to the separate extraction reader.
  const standaloneRawText = !document && source && original?.media_type.startsWith("text/") &&
    /\.(txt|md)$/i.test(source.original_name) ? source : undefined;
  const standaloneTextLinks = standaloneRawText ? anchors.flatMap(anchor=>{
    if (anchor.source_id!==standaloneRawText.source_id || anchor.source_revision!==standaloneRawText.source_revision ||
      anchor.location_status!=="located" || !anchor.anchor_id) return [];
    try {
      const position=JSON.parse(anchor.position);
      if(position.type!=="text" || "schema" in position || position.location_status!=="located" ||
        typeof position.checksum!=="string" || !/^[a-f0-9]{64}$/.test(position.checksum) ||
        !Number.isSafeInteger(position.start) || !Number.isSafeInteger(position.end) ||
        position.start<0 || position.end<=position.start) return [];
      const selected=verifiedPlace?.source_id===anchor.source_id && verifiedPlace.source_revision===anchor.source_revision &&
        verifiedPlace.resume.anchor_id===anchor.anchor_id && verifiedPlace.resume.position===anchor.position;
      return [<div key={anchor.anchor_id}><button type="button" aria-pressed={selected} onClick={()=>{
        const readerEpoch=generation.current;
        setFailure(false);
        const done=jump({anchor_id:anchor.anchor_id,position:anchor.position,source_id:anchor.source_id,source_revision:anchor.source_revision});
        const attempt=subtitleJump.current;
        void done.then(located=>{if(!located && generation.current===readerEpoch && subtitleJump.current===attempt)setFailure(true);});
      }}>定位 · 正文 · 字节 {position.start}–{position.end}</button></div>];
    }catch{return [];}
  }) : [];
  const standaloneTextAnchorLinks = standaloneTextLinks.length ?
    <section aria-label="原件引用定位"><h4>原件引用定位</h4>{standaloneTextLinks}</section> : null;
  const courseSource = purpose==="reader" && Boolean(onReturnToCourse && !document && source && original && bytes &&
    initialSourceTarget?.source_id===source.source_id && initialSourceTarget.source_revision===source.source_revision &&
    initialSourceTarget.sha256===source.sha256);
  // Formal routes provide their own return. The object context owns that
  // one action; independent and course returns stay distinct.
  const backToLibrary=purpose==="reader"&&!parentReturn&&onReturnLibrary&&<button aria-label="返回资料与知识" className="commercial-back" type="button" onClick={onReturnLibrary}><ArrowLeft size={18} aria-hidden/>返回资料与知识</button>;
  const citations=<details ref={sourceEvidence} data-section="anchors" tabIndex={-1} open={subtitleDesk || undefined}>
    <summary>已保存引文（{auxiliary?.anchorsUnavailable?"待核对":anchors.length}）</summary>
    {subtitleDesk?<section aria-label="原件引用定位">{sourceAnchorLinks}</section>:
      standaloneSubtitleLinks??standaloneTextAnchorLinks??sourceAnchorLinks}
  </details>;
  const sourceContent=purpose==="reader"&&source&&original&&bytes?<section ref={!document?view.surface:undefined} className="stitch-reader-source-tools" aria-label="同源知识整理" data-course-source={courseSource || undefined}>
    <header className="reader-original-title" data-context-surface="reading-source" data-context-identity={sourceKey(source)}>
      {subtitleDesk && <span className="cue-format" aria-hidden="true">SRT</span>}
      <h3 ref={originalTitle} aria-current="true" tabIndex={-1}>{!subtitleDesk && "来源 "}{source.original_name}</h3>
      {visit.status(source)!=="pending" && <span className="material-status" data-review={visit.status(source)}>内容{reviewLabels[visit.status(source)]}</span>}
      <button type="button" data-context-command="verify" aria-pressed={visit.status(source)==="checked"} onClick={()=>visit.mark(source,visit.status(source)==="checked"?"pending":"checked")}>
        {visit.status(source)==="checked"?"取消本次内容核对":"标记本次内容已核对"}
      </button>
      {onInspect&&<button type="button" data-context-command="details" data-context-label="查看原件详情" onClick={()=>inspectCurrent(true)}>详情</button>}
      <details><summary>系统与诊断</summary><RawReceiptButton iconOnly label="原件编号与版本详细信息" category="data" payload={{source_id:source.source_id,source_revision:source.source_revision,sha256:original.sha256}}/>{!document&&!subtitleDesk?refreshListButton:null}</details>
      {!document&&!subtitleDesk?<>{citations}<div className="reader-original-read-state">{listStatus}{feedback}</div></>:null}
    </header>
    {view.missed && <small role="status">最近打开未能记录，已保存的阅读位置不变。</small>}
    {document&&!courseSource&&originalTextCitation}
    {!document?<>
    {subtitleDesk ? <>
      <SubRipReader key={sourceKey(source)} bytes={bytes} selected={pickedSubtitle}
        target={subtitleTarget} original={sourcePreview} actions={saveReadingPlace} fallback={subtitleExcerpt}/>
      <div className="cue-feedback">{feedback}</div>
    </> : sourcePreview}
    {originalTextCitation}
    <button data-guide="reader-create-draft" disabled={busy||canvasDraftBlocked||!!auxiliary?.linkedDocumentUnavailable} title={auxiliary?.linkedDocumentUnavailable?"关联草稿未核对，先重新读取":canvasDraftBlocked?"工作区就绪后可创建画布草稿":undefined} onClick={()=>void singleWrite(create)}>{subtitleDesk && <PencilLine size={16} aria-hidden/>}创建可编辑草稿</button>
    </>:null}
    <button ref={parseButton} aria-pressed={candidateEditing} onClick={()=>setCandidateEditing(true)}>{subtitleDesk && <Layers size={16} aria-hidden/>}解析原件并整理为知识候选</button>
    {researchOrigin?<p>引用将关联到已存研究版本 {researchOrigin.version} 的所选结论。</p>:null}{candidateEditing?<JobContent onOpenModelSettings={onOpenModelSettings} key={`journey:${source.source_id}:${source.source_revision}:${JSON.stringify(researchOrigin??null)}`} researchOrigin={researchOrigin} sourceId={source.source_id} sourceRevision={source.source_revision} name={source.original_name} pinnedJobId={initialSourceTarget?.job_id} epubSeek={epubSeek?.sourceId===source.source_id?epubSeek.position:undefined} onEpubSeek={position=>setEpubSeek({sourceId:source.source_id,position})} onKnowledge={onKnowledge} onTimeSeek={readerMediaSeek} onDirtyChange={value=>{if(value)dirtyDocumentIds.current.add("source-candidate");else dirtyDocumentIds.current.delete("source-candidate");publishDirtyState();}} onAnchor={anchor=>setAnchors(previous=>[...previous.filter(a=>a.anchor_id!==anchor.anchor_id),anchor])}/>:null}</section>:null;
  // The bytes have already passed the original identity/hash check in open().
  // Compact only a small, complete standalone plain-text reading surface;
  // never a converted preview, fixed-location resume, or editable document.
  const compactPlainOriginal=Boolean(purpose==="reader" && !document && standaloneRawText &&
    source && original && bytes && /^(text\/plain|text\/markdown|text\/x-markdown)(?:;|$)/i.test(original.media_type) &&
    bytes.byteLength<=1024 && new TextDecoder().decode(bytes).split(/\r\n|\n|\r/).length<=8 &&
    source.source_revision===source.sha256 && original.sha256===source.sha256 && original.source_id===source.source_id &&
    !subtitleDesk && !candidateEditing && !courseSource && !researchOrigin && !initialSourceTarget?.resume &&
    !verifiedPlace && !busy && !failure && !auxiliary?.anchorsUnavailable);
  const originalReadingSurface=sourceContent&&!document?<GlassSurface as="div" material="pane" lens={false} className="sideglass-stage-body p03-original-stage">{sourceContent}</GlassSurface>:sourceContent;
  const readerSourceTools=subtitleDesk?<div className="cue-desk p03-cue-desk">
    <GlassSurface as="aside" material="sidebar" lens={false} className="cue-index sideglass-stage-body p03-cue-index" aria-label="字幕定位索引">{citations}{listControls}</GlassSurface>
    {originalReadingSurface}
  </div>:originalReadingSurface;
  const readerChooser=!document&&!source&&!readerSourceTools;
  const readerNavigation=<LibraryReaderNavigation purpose={purpose} onLibraryView={onLibraryView}/>;
  const returnCourseAction=onReturnToCourse && !document && (!source || (initialSourceTarget?.source_id===source.source_id &&
      initialSourceTarget.source_revision===source.source_revision && initialSourceTarget.sha256===source.sha256)) ?
      <button type="button" className="stitch-reader-return-course" onClick={onReturnToCourse}>返回同一课时</button> : null;
  // Only an explicitly selected, read-back fixed member can own this tool.
  // The initial request is not a settled reader: mounting the relation panel
  // in the transient chooser could lose a batch read when the real owner
  // mounts. Preserve any pending request regardless of later read status.
  const relationMatchesCurrent=Boolean(relationSelection && (relationPending.current ||
    (document ? document.source_id===relationSelection.source_id && document.source_revision===relationSelection.source_revision :
     source ? source.source_id===relationSelection.source_id && source.source_revision===relationSelection.source_revision : false)));
  function manageSelectedBatch(){
    if(!relationSelection)return;
    if(relationPending.current||writeInFlight.current||dirty.current){setMessage("原关系请求、草稿或写入未确认，保留原映射；请先核对。");return;}
    if(onOpenFolderBatch)onOpenFolderBatch(relationSelection);
    else onOpenImport?.();
  }
  const readerBatchTools=relationMatchesCurrent?<details className="reader-batch-tools" open={relationToolsOpen} onToggle={event=>setRelationToolsOpen(event.currentTarget.open)}><summary>批次链接与附件{relationPending.current?" · 请求尚未确认":""}</summary><p>只整理当前固定原件中的链接与附件，不会按同名猜测。</p>{relationMapping}{(onOpenFolderBatch||onOpenImport)&&<button type="button" onClick={manageSelectedBatch}>前往资料处理 · 本批次</button>}</details>:null;
  const aiAssetActions=onLibraryView&&<>
    <p>进入 AI 库后，在左侧导航抽屉中依次选择「知识与记忆」和「AI 资产候选」。{assetGrantRecord?"选择对应的固定资产，核对使用授权。":"选择要查看的资产，核对固定版本。"}</p>
    <div className="stitch-reader-empty-actions">
      <button type="button" onClick={()=>onLibraryView("13")}>前往 AI 库</button>
      <button type="button" onClick={()=>onLibraryView("20")}>查看历史版本</button>
    </div>
  </>;
  if(assetGrantRecord&&document&&purpose==="reader"){
    const grant=parseAssetGrant(positionAttributes.archeaxis_asset_context_grant);
    const pendingGrantDraft=sharedDraft?.editor_json??documentDrafts[document.document_id]?.content;
    return <section className="stitch-reader-page study-resume" aria-label="AI 资产授权固定版本记录">
      {readerNavigation}{backToLibrary}<PageHeader sideglassStage sideglassCompact="toolbar" actions={parentReturn} eyebrow="AI 库授权 · 固定记录只读" title={documentDisplayTitle(document.title)}/>
      <p>已保存记录 · 第 {document.version} 版。只有 AI 库的专属授权流程可核对用途、期限与当前可用性，阅读此记录不授予权限。</p>
      {grant?<><p>本版记录状态：{grant.state==="candidate"?"候选（尚未生效）":grant.state==="revoked"?"已撤回":"已登记授权（当前是否可用仍需核对）"}</p>
        <h3>固定资产 · 第 {grant.asset.version} 版</h3><p>这是授权记录绑定的版本；实际资产及当前权限请在 AI 库核对。</p>
        <h3>使用用途</h3><p>{grant.purpose||"尚未填写"}</p>
        <h3>记录的使用端与操作</h3><p>{grant.consumer==="manual-context-packet"?"手工上下文包":"本地机器"} · {grant.operations.map(op=>op==="read_packet"?"读取手工包":op==="answer"?"回答":"独立复测").join("、")||"未选择"}</p>
      </>:<p role="status">此授权格式尚未核对；原始记录保留，不作为正文编辑。</p>}
      {aiAssetActions}
      <details><summary>固定版本与完整原始记录</summary><RawReceiptButton label="授权记录身份与固定指纹" visibleLabel="记录身份与固定指纹" category="data" payload={{document_id:document.document_id,version:document.version,content_sha256:document.content_sha256,asset:grant?.asset??null}}/><pre className="stitch-history-text">{JSON.stringify(document.editor_json,null,2)}</pre></details>
      {pendingGrantDraft&&<details><summary>已存在的未确认草稿（只读保留）</summary><p>此页不会覆盖或清除旧草稿，请先保全原内容。</p><pre className="stitch-history-text">{JSON.stringify(pendingGrantDraft,null,2)}</pre></details>}
    </section>;
  }
  if(machineRubricRecord&&document&&purpose==="reader"){
    let rubric:MachineRubricDto|null=null;
    try{
      const value=assertCoreDto<MachineRubricDto>("MachineRubricDto",positionAttributes.archeaxis_machine_rubric);
      if(value.schema==="archeaxis.machine-rubric/v1"&&Array.isArray(value.criteria)&&value.criteria.length>0&&value.criteria.length<=64&&new Set(value.criteria.map(c=>c.criterion_id)).size===value.criteria.length&&value.criteria.every(c=>c.label?.trim()&&c.expectation?.trim()))rubric=value;
    }catch{/* Unknown record formats remain read-only, never ordinary notes. */}
    const pendingRubricDraft=sharedDraft?.editor_json??documentDrafts[document.document_id]?.content;
    return <section className="stitch-reader-page study-resume" aria-label="机器评测准则固定版本记录">
      {readerNavigation}{backToLibrary}<PageHeader sideglassStage sideglassCompact="toolbar" actions={parentReturn} eyebrow="人工机器评测 · 固定准则只读" title={documentDisplayTitle(document.title)}/>
      <p>已保存记录 · 第 {document.version} 版。准则用于人工判断，不代表已通过评测；请在人工机器评测中选择固定版本或创建新准则。</p>
      {rubric?<><h3>准则用途</h3><p>{rubric.purpose}</p><h3>评测项目与预期</h3><ul>{rubric.criteria.map(c=><li key={c.criterion_id}><strong>{c.label}</strong><p>{c.expectation}</p></li>)}</ul></>:<p role="status">此准则格式尚未核对；原始记录保留，不作为正文编辑。</p>}
      {onLibraryView&&<div className="stitch-reader-empty-actions"><button type="button" onClick={()=>onLibraryView("14")}>前往人工机器评测</button><button type="button" onClick={()=>onLibraryView("20")}>查看历史版本</button></div>}
      <details><summary>固定版本与完整原始记录</summary><RawReceiptButton label="准则记录身份与固定指纹" visibleLabel="记录身份与固定指纹" category="data" payload={{document_id:document.document_id,version:document.version,content_sha256:document.content_sha256}}/><pre className="stitch-history-text">{JSON.stringify(document.editor_json,null,2)}</pre></details>
      {pendingRubricDraft&&<details><summary>已存在的未确认草稿（只读保留）</summary><p>此页不会覆盖或清除旧草稿，请先保全原内容。</p><pre className="stitch-history-text">{JSON.stringify(pendingRubricDraft,null,2)}</pre></details>}
    </section>;
  }
  if(aiAssetRecord&&document&&purpose==="reader"){
    const asset=parseAiAsset(positionAttributes.archeaxis_ai_asset);
    const pendingAssetDraft=sharedDraft?.editor_json??documentDrafts[document.document_id]?.content;
    return <section className="stitch-reader-page study-resume" aria-label="AI 资产固定版本记录">
      {readerNavigation}{backToLibrary}<PageHeader sideglassStage sideglassCompact="toolbar" actions={parentReturn} eyebrow="AI 库资产 · 固定版本只读" title={documentDisplayTitle(document.title)}/>
      <p>已保存记录 · 第 {document.version} 版。资产用途、内容、评审与采用由 AI 库管理；普通正文编辑不会修改这些业务字段。</p>
      {asset?<><p>当前记录状态：{asset.state==="candidate"?"候选（不代表授权）":asset.state==="adopted"?"已采用（不代表授权）":"已撤回"}</p>
        <h3>资产用途</h3><p>{asset.purpose||"尚未填写"}</p><h3>资产内容（只读）</h3><pre className="stitch-history-text">{typeof asset.content==="string"?asset.content:JSON.stringify(asset.content,null,2)}</pre>
      </>:<p role="status">此资产格式尚未核对；原始记录保留，不作为正文编辑。</p>}
      {aiAssetActions}
      <details><summary>固定版本与完整原始记录</summary><RawReceiptButton label="资产记录身份与固定指纹" visibleLabel="记录身份与固定指纹" category="data" payload={{document_id:document.document_id,version:document.version,content_sha256:document.content_sha256}}/><pre className="stitch-history-text">{JSON.stringify(document.editor_json,null,2)}</pre></details>
      {pendingAssetDraft&&<details><summary>已存在的未确认草稿（只读保留）</summary><p>此页不会覆盖或清除旧草稿，请先保全原内容。</p><pre className="stitch-history-text">{JSON.stringify(pendingAssetDraft,null,2)}</pre></details>}
    </section>;
  }
  if(coursePositionRecord&&document&&purpose==="reader"){
    const record=positionNamespaces.length===1?positionAttributes[positionNamespaces[0]]:null;
    const shape=record&&typeof record==="object"&&!Array.isArray(record)?record as Record<string,unknown>:null;
    const recognized=positionNamespaces[0]==="archeaxis_scene_position"?shape?.schema==="archeaxis.scene-position/v1":
      typeof shape?.schema==="string"&&["archeaxis.imported-course-position/v1","archeaxis.imported-course-position/v2","archeaxis.imported-course-position/v3"].includes(shape.schema);
    const pendingPositionDraft=sharedDraft?.editor_json??documentDrafts[document.document_id]?.content;
    return <section className="stitch-reader-page study-resume" aria-label="课程阅读位置记录">
      {readerNavigation}{backToLibrary}<PageHeader sideglassStage sideglassCompact="toolbar" actions={parentReturn} eyebrow="课程内部记录 · 只读" title={documentDisplayTitle(document.title)} />
      <p>已保存记录 · 第 {document.version} 版。课程阅读位置由学习库管理，不是可编辑知识笔记。</p>
      <p>{recognized?"已识别课程位置记录格式；课程与课时需在学习路径中重新核对。":"此记录格式尚未核对，原始记录保留，不能作为正文编辑。"}</p>
      {onLibraryView&&<div className="stitch-reader-empty-actions"><button type="button" onClick={()=>onLibraryView("06")}>前往学习路径</button><button type="button" onClick={()=>onLibraryView("20")}>查看历史版本</button></div>}
      <details><summary>固定版本与原始记录</summary><RawReceiptButton visibleLabel="记录身份与固定指纹" label="课程阅读位置记录身份" category="data" payload={{document_id:document.document_id,version:document.version,content_sha256:document.content_sha256}}/><pre className="stitch-history-text">{JSON.stringify(document.editor_json,null,2)}</pre></details>
      {pendingPositionDraft&&<details><summary>已存在的未确认草稿（只读保留）</summary><p>本页不会覆盖或清除旧草稿，请先保全原内容。</p><pre className="stitch-history-text">{JSON.stringify(pendingPositionDraft,null,2)}</pre></details>}
    </section>;
  }
  if(journal&&document&&(purpose==="reader"||purpose==="history")){
    const scope=workingContext?.server;
    return <>{classroom.page}<StudyRecordReader
      navigation={<>{readerNavigation}{purpose==="reader"?(parentReturn||backToLibrary?<InlineTaskContext returnAction={parentReturn??backToLibrary}/>:null):
        parentReturn&&<PageHeader sideglassStage sideglassCompact="toolbar" eyebrow="资料库" title="文档历史" actions={parentReturn}/>}</>}
      hidden={classroom.active} key={JSON.stringify([document.document_id,document.version,document.content_sha256,scope?.workspace_id,scope?.restore_epoch])}
      classroom={material=>classroom.trigger(material,busy)}
      record={document} scope={scope&&!scope.recovery_requires_confirmation?scope:undefined} readOnly={purpose==="history"}
      onDirtyChange={dirty=>{
        if(dirty)dirtyDocumentIds.current.add(studyKey);else dirtyDocumentIds.current.delete(studyKey);
        publishDirtyState();
      }}/></>;
  }
  const readerBody=document?<>
        <article ref={historyBody} tabIndex={purpose==="history"?-1:undefined} className="stitch-reader-document" aria-label="文档正文与编辑">{purpose==="history"?<header><h3>当前保存正文</h3><small>只读 · 在右侧选择历史版本进行比较。</small></header>:null}
          {purpose==="reader"&&!initialSourceTarget?<header className="tide-reader-title">
            <div className="tide-reader-meta">
              <span>{document.source_id?"关联原件文档":"独立文档"} · V{document.version}{dirtyDocumentIds.current.has(document.document_id)?" · 未保存":""}</span>
              {onInspect&&<button type="button" onClick={()=>inspectCurrent(true)}>详情</button>}
            </div>
            <h2 ref={readerTitle} tabIndex={-1}>{documentDisplayTitle(document.title)}</h2>
          </header>:null}
          {documentViewMissed && <small role="status">最近打开未能记录，已保存的阅读位置不变。</small>}
          {/* The reader feedback already owns the visible degraded-source notice and retry. */}
          {purpose==="reader"&&initialSourceTarget&&<SavedParagraph key={"paragraph:"+document.document_id+":"+document.version} doc={document}/>}
          {purpose==="reader" && document.source_id && <MaterialReview key={"review:"+document.document_id+":"+document.version} document={document} disabled={busy || !documentLease.canWrite || Boolean(canvasEditBlocked)}/>}
          <ObsidianBasesReading document={document} editable={purpose!=="history" && documentLease.canWrite} onOpenReference={onOpenReference}>
            {purpose!=="history" ? documentEditor : <pre className="stitch-history-text">{document.text_projection}</pre>}
          </ObsidianBasesReading>
          <DocumentEmbeds key={`${document.document_id}:${document.version}:${document.content_sha256}`} editor={document.editor_json} onOpenReference={onOpenReference}/>{savedCollection(document)}{savedCanvas}

        </article>
        {purpose==="history" && showSource && document.source_id ? <section className="stitch-reader-original" aria-label="关联原件阅读">{originalPane}</section> : null}
        {readerSourceTools?<details className="reader-source-tools" open={Boolean(initialSourceTarget)||undefined}><summary>整理关联来源</summary>{readerSourceTools}</details>:null}
  </>:null;
  const readerUsesBusinessContext=purpose==="reader"&&!readerChooser;

  const readerStatusAndPosition=<>
    {!readerChooser && !subtitleDesk && (document || !readerSourceTools) && feedback}
    {purpose==="reader"&&document&&!initialSourceTarget?<div className="tide-reader-top">
      <SavedParagraph key={"paragraph:"+document.document_id+":"+document.version} doc={document}/>
    </div>:null}
  </>;
  const readerDocumentControls=document?<>
      {(purpose==="history"||(purpose==="reader"&&initialSourceTarget))&&<header className="stitch-reader-heading">
        <h2 ref={readerTitle} tabIndex={-1}>{documentDisplayTitle(document.title)}</h2>
        <div className="tide-reader-meta">
          <span><span>{document.source_id ? "关联原件文档" : "独立文档"}</span> · V{document.version}{dirtyDocumentIds.current.has(document.document_id) ? " · 未保存" : ""}</span>
          {onInspect&&<button type="button" onClick={()=>inspectCurrent(true)}>详情</button>}
        </div>
      </header>}
      <div className="stitch-reader-toolbar">
      <div className="stitch-reader-modes" role="group" aria-label="阅读辅助视图">
        <ReaderContentModes body={purpose==="history"?undefined:!showSource&&!showVersions&&!showReaderDetails&&!learningPanelOpen}
          linked={!!document.source_id} original={showSource && !!document.source_id}
          onBody={()=>{if(purpose==="history"){focusHistory(historyBody.current);return;}setShowSource(false);setShowVersions(false);setShowReaderDetails(false);setShowReaderLearning(false);}}
          onOriginal={()=>setShowSource(value=>!value)}/>
        <button ref={versionButton} type="button" aria-pressed={purpose==="history"?undefined:showVersions} onClick={event=>{if(purpose==="history"){focusHistory(versionNavigation.current);return;}readerPanelTrigger.current=event.currentTarget;setShowReaderDetails(false);setShowReaderLearning(false);setShowVersions(value=>!value);}}><History size={16} aria-hidden/>版本</button>
        <button ref={citationButton}
          data-section={purpose==="reader"&&linkedOriginal&&source?.source_id===document.source_id&&source?.source_revision===document.source_revision?"anchor-tools":undefined}
          type="button" aria-expanded={purpose==="history"?undefined:showReaderDetails} aria-controls={readerDetailsId} aria-label="属性与引用" aria-describedby={purpose==="reader"&&relationPending.current?`${readerDetailsId}-batch-status`:undefined} onClick={event=>{if(purpose==="history"){focusHistoryProperties();return;}readerPanelTrigger.current=event.currentTarget;setShowReaderDetails(value=>!value);setShowVersions(false);setShowReaderLearning(false);}}><Link2 size={16} aria-hidden/>属性与引用{purpose==="reader"&&relationPending.current?<span id={`${readerDetailsId}-batch-status`}> · 批次待核对</span>:null}</button>
        {purpose === "reader" ? <button ref={practiceButton} type="button" aria-expanded={learningPanelOpen} aria-controls={readerDetailsId} onClick={event=>{
          readerPanelTrigger.current=event.currentTarget;
          if (!learningDocument) setReaderLearningSnapshot(document);
          setShowReaderLearning(!learningPanelOpen);
          setShowReaderDetails(false);setShowVersions(false);
        }}><GraduationCap size={16} aria-hidden/>围绕此材料学习与练习</button> : null}
        {purpose === "reader" && classroom.trigger(document,busy || Boolean(canvasEditBlocked))}
      </div>{listControls}</div>
  </>:null;
  const readerStart=readerChooser && readerEmptyActions && !listError && !refreshingLists &&
    (purpose==="history" || (!sources.length && !readerBatchTools));
  // The reader's source query is bounded by the server at 500; below that
  // boundary it is a complete result. The document query is cursor-paged, so
  // a short loaded page is not a short collection without the snapshot proof.
  // Never infer size from visible DOM rows or virtualized/filtered results.
  // History only displays saved documents; unrelated originals must not inflate
  // its confirmed short chooser or let a partially loaded document page qualify.
  const readerChoiceCount=documents.length+(purpose==="reader"?sources.length:0);
  const readerChoiceComplete=(purpose==="reader"||purpose==="history")&&readerChooser&&!readerBatchTools&&!hasFilters&&
    listHasSnapshot.current&&!refreshingLists&&!loadingDocuments&&!listError&&!nextDocumentCursor&&
    documentSnapshotCount.current===documents.length&&
    (purpose==="history"||(visibleOriginals.length===sources.length&&sources.length<500))&&
    readerChoiceCount>0;
  const readerChoiceCompact=readerChoiceComplete&&readerChoiceCount<=4;
  // P03 already has a real source/document/chooser heading. Do not add a
  // redundant route heading or a glass navigation card over that object.
  const readerReturnActions=<>{parentReturn??backToLibrary}{returnCourseAction}</>;
  const readerHasInlineContext=Boolean(document||parentReturn||backToLibrary||returnCourseAction||!readerSourceTools);
  const readerPageHeading=!readerChooser&&purpose==="history"?<PageHeader sideglassStage sideglassCompact="toolbar"
    eyebrow="资料库" title="文档历史" actions={parentReturn}/>:null;
  if(purpose === "reader" || purpose === "history") return <>{classroom.page}<section hidden={classroom.active} className="stitch-reader-page" aria-label={purpose==="history" ? "文档版本视图" : "阅读与编辑文档视图"} data-stitch-library={purpose} data-reader-choice-complete={readerChoiceComplete||undefined} data-reader-choice-density={readerChoiceCompact?"confirmed-short":undefined} data-reader-original={purpose==="reader"&&!document&&!!sourceContent||undefined} data-reader-original-density={compactPlainOriginal?"confirmed-short":undefined} data-reader-layout={document&&(!initialSourceTarget||purpose==="reader")?"split":undefined} data-details-open={readerPanelOpen}>
    {readerNavigation}
    {!readerUsesBusinessContext&&readerPageHeading}
    {noteRecovery}
    {readerUsesBusinessContext?(readerHasInlineContext?<section className="reader-business-context" aria-label="阅读与编辑工具">
      <InlineTaskContext returnAction={readerReturnActions} context={<div className="reader-context-status-position">{readerStatusAndPosition}</div>}/>
      {readerDocumentControls}
      {!document&&!readerSourceTools?listControls:null}
    </section>:null):readerStatusAndPosition}
    {!readerUsesBusinessContext&&!document&&!readerSourceTools&&!readerChooser?listControls:null}
    {!document&&(readerSourceTools||source)?<>{readerSourceTools}<GlassSurface as="section" material="pane" lens={false} className="p03-reader-aux" aria-label="阅读补充工具"><details className="reader-source-help"><summary>查看说明</summary><p>先对照原文件阅读。需要提取文字时，点“解析原件并整理为知识候选”，再执行内容转换；只想写笔记时，可点“创建可编辑草稿”。草稿保存在本地知识库，成为正式知识仍需另行审查。</p></details>{documents.length>0||nextDocumentCursor?<details className="reader-other-documents"><summary>打开其他已保存文档</summary>{documentList}</details>:null}{purpose==="reader"&&visibleOriginals.length>0?<details className="reader-other-documents"><summary>打开其他保留原件</summary>{originalsList}</details>:null}{purpose==="reader"?readerBatchTools:null}</GlassSurface></>:null}
    {document ? <>
      {!readerUsesBusinessContext&&readerDocumentControls}
      <div className="stitch-reader-workspace" data-study-open={learningPanelOpen}><div className="stitch-reader-spread" data-business-glass-frame={purpose==="reader"?"peer":undefined} data-original-open={showSource && !!document.source_id}>
        {purpose==="reader"&&<OpticalLayer role="pane"/>}
        <div className="stitch-reader-body" data-business-scroll-owner={purpose==="history"?"history-body":"reader-body"} role="region" aria-label="正文与原件滚动区" tabIndex={0} data-original-open={showSource && !!document.source_id}>{readerBody}</div>
        {purpose==="reader" && showSource && document.source_id && <section className="stitch-reader-original"
          data-business-scroll-owner="reader-original" tabIndex={0} aria-label="关联原件阅读">{originalPane}</section>}
      </div>
<aside id={readerDetailsId} className="stitch-reader-details" data-business-glass-frame={purpose==="reader"?"peer":undefined} aria-label="内容详情" hidden={!readerPanelOpen} tabIndex={0} onKeyDown={event=>{
        if (purpose !== "reader" || event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
        event.preventDefault();
        event.stopPropagation();
        setShowReaderDetails(false); setShowVersions(false); setShowReaderLearning(false);
        readerPanelTrigger.current?.focus();
      }}>
        {purpose==="reader"&&<OpticalLayer role="pane"/>}
        {learningDocument ? <div className="reader-study-pane" data-business-scroll-owner={purpose==="reader"?"reader-inspector":undefined} role={purpose==="reader"?"region":undefined} aria-label={purpose==="reader"?"材料学伴内容":undefined} tabIndex={purpose==="reader"?0:undefined} hidden={!learningPanelOpen}>
          <header><h3>材料学伴</h3><button type="button" onClick={()=>{
            setShowReaderLearning(false); readerPanelTrigger.current?.focus();
          }}>收起学伴</button></header>
          {learningDocument.version !== document.version || learningDocument.content_sha256 !== document.content_sha256 ?
            <div className="reader-study-version-notice">
              <p>当前练习仍使用第 {learningDocument.version} 版。正文已保存为第 {document.version} 版，不会自动更换练习材料。</p>
              <button type="button" disabled={blockedStudyKey === studyKey} onClick={()=>{if(!dirtyDocumentIds.current.has(studyKey))setReaderLearningSnapshot(document);}}>改用当前保存版</button>
            </div> : null}
          <DeepTutorLearningPanel key={`dt:${learningDocument.document_id}:${learningDocument.version}:${learningDocument.content_sha256}`}
            document={learningDocument} onDirtyChange={value=>{
              if(value)dirtyDocumentIds.current.add(studyKey);else dirtyDocumentIds.current.delete(studyKey);
              setBlockedStudyKey(previous => value ? studyKey : previous === studyKey ? null : previous);
              publishDirtyState();
            }}/>
        </div> : null}
        {!learningPanelOpen&&<h3 className="reader-inspector-title" ref={historyProperties} tabIndex={purpose==="history"?-1:undefined}>内容详情</h3>}
        <div ref={purpose==="history"?historyInspectorScroll:undefined} data-business-scroll-owner={purpose==="history"?"history-inspector":"reader-inspector"} role="region" aria-label="内容详情滚动区域" tabIndex={0} hidden={learningPanelOpen}>
        {(showVersions || purpose==="history") && <section className="reader-comparison-first" aria-label="版本与影响">
          <h4>版本对照</h4>
          {versionControls}
        </section>}
        <dl data-document-properties=""><div><dt>文档类型</dt><dd>{document.source_id ? "关联原件文档" : "独立文档"}</dd></div><div><dt>文档版本</dt><dd>v{document.version}{dirtyDocumentIds.current.has(document.document_id) ? " · 未保存更改" : ""}</dd></div><div><dt>来源版本</dt><dd>{document.source_id ? linkedOriginal ? "与关联时的原件版本一致" : "已关联，原件版本待核对" : "未关联原件，可直接保存"}</dd></div></dl>
        <SavedDocumentMetadata document={document} onTag={setSelectedTag}/>
        {purpose==="reader"?readerBatchTools:null}
        <details className="reader-backlinks"><summary>反向链接（谁引用了本页）</summary><DocumentBacklinks key={`backlinks:${document.document_id}:${document.version}:${document.content_sha256}`} document={document} onOpenReference={onOpenReference}/></details>
        {selectedTag?<section aria-label="标签关联文档"><h4>含此标签的文档</h4>{tagControls}{filteredDocuments.map(item=><button key={item.document_id} type="button" onClick={()=>selectForReading(item)}>{documentDisplayTitle(item.title)} · v{item.version}</button>)}{nextDocumentCursor?<button type="button" disabled={loadingDocuments} onClick={()=>void loadMoreDocuments()}>加载更多文档</button>:null}</section>:null}
        <details><summary>系统与诊断</summary><RawReceiptButton label="文档与来源详细信息" visibleLabel="文档与来源详细信息" payload={{document_id:document.document_id,source_id:document.source_id,source_revision:document.source_revision,content_sha256:document.content_sha256}}/></details>
        <details><summary>依据与修订记录</summary><CheckPanel key={`checks:${document.document_id}:${document.version}`} document={document} onRevisionBasis={value=>{revisionBasis.current=value;}}/></details>
        {purpose === "reader" && !showVersions && linkedOriginal && source?.source_id === document.source_id && source?.source_revision === document.source_revision ?
          <section data-section="anchors" tabIndex={-1} aria-label="原件引用定位"><h4>原件引用定位</h4>{sourceAnchorLinks}</section> : null}
        {!showVersions && purpose!=="history" && <button type="button" onClick={()=>{
          readerPanelTrigger.current=citationButton.current;
          setShowReaderDetails(false);
          setShowVersions(true);
        }}>查看历史版本</button>}
        <details data-context-surface="document-export" data-context-identity={JSON.stringify([document.document_id,document.version,document.content_sha256])}><summary>导出已保存文档</summary><button type="button" data-context-command="export" data-context-confirm="将此已保存版本导出为 Markdown，写入产品资料目录。" disabled={busy} onClick={()=>void singleWrite(()=>exportDocument("markdown"))}>Markdown 导出到产品资料目录</button><button type="button" data-context-command="export" data-context-confirm="将此已保存版本导出为 Obsidian 包，写入产品资料目录。" disabled={busy} onClick={()=>void singleWrite(()=>exportDocument("obsidian"))}>Obsidian 包导出到产品资料目录</button>{canvasExportAction}{exportProof?<RawReceiptButton label="导出详情与内容损失" payload={exportProof}/>:null}</details>
        <details className="reader-material-tools"><summary>围绕此文档提问</summary><MaterialQuestionPanel onOpenModelSettings={onOpenModelSettings} key={`material:${document.document_id}:${document.version}`} material={{kind:"document",document_id:document.document_id,version:document.version,content_sha256:document.content_sha256,block_id:null}} text={document.text_projection} materialTitle={documentDisplayTitle(document.title)} documentSource={{source_id:document.source_id,source_revision:document.source_revision}}/><ConversationPanel materialTitle={documentDisplayTitle(document.title)} slot="reader" material={{kind:"document",document_id:document.document_id,version:document.version,content_sha256:document.content_sha256,block_id:null}}/></details>
        </div>
      </aside>
      </div>
    </> : source ? null : <GlassSurface as="section" material="pane" lens={false} className="stitch-reader-empty" data-reader-start={readerStart||undefined}>
      {readerChooser&&(purpose==="history"?<PageHeader sideglassStage sideglassCompact="toolbar" eyebrow="资料库" title="文档历史" actions={<>{listControls}{parentReturn}</>}/>:
        <InlineTaskContext returnAction={readerReturnActions} context={listControls}/>)}
      {readerChooser&&feedback}
      {readerStart?<div className="reader-start-heading">
        {purpose==="history"?<History aria-hidden size={24}/>:<BookOpen aria-hidden size={24}/>}
        <div><h2>还没有可编辑的文档</h2>
        {purpose!=="history"&&<p>{onOpenImport?"导入后可以直接阅读原件，也可以新建笔记。":"可以先写一篇笔记，稍后再关联资料。"}</p>}</div>
      </div>:<h2>{refreshingLists ? "正在读取资料" : listError ? "资料列表暂时无法读取" : purpose==="reader"&&visibleOriginals.length ? documents.length ? "选择阅读内容" : "选择原件阅读" : documents.length ? "选择已保存文档" : "还没有可编辑的文档"}</h2>}
      {!refreshingLists && !listError && documents.length === 0 && <div className="stitch-reader-empty-actions">
        {onOpenImport && sources.length===0 && <button type="button" className="stitch-library-primary" onClick={onOpenImport}>导入第一份资料</button>}
        <button type="button" data-guide="new-note" disabled={busy||noteUncertain} onClick={()=>void singleWrite(createOriginal)}>新建原创笔记</button>
      </div>}
      {purpose==="reader"&&visibleOriginals.length>0&&documents.length>0? <h3 className="stitch-reader-choice-heading">已保存文档</h3>:null}
      {purpose==="history" && <div ref={versionNavigation} data-section="versions" tabIndex={-1}
        role="region" aria-label="文档版本导航">{readerStart?"保存笔记后，就能在这里查看每次保存的版本。":"请先选择已保存文档，再查看它的历史版本。"}</div>}
      <div className="reader-choice-scroll" role="region" aria-label={purpose==="history"?"可滚动历史文档":"可滚动阅读资料"} tabIndex={readerStart?-1:0}>
        {documentList}{purpose==="reader"?<>{originalsList}{readerBatchTools}</>:null}
      </div>
    </GlassSurface>}

  </section></>;
  return {model:{
    listControls,openDocument,onOpenCapability,dirtyDocumentIds,publishDirtyState,
    importing,importFile,importReceipt,folderRelations,sourceNavigation,sources,sourcePage,
    setSourcePage,source,open,original,bytes,sourceAuxiliaryStatus,sourcePreview,subtitleExcerpt,
    originalTextCitation,folderJob,epubSeek,setEpubSeek,onKnowledge,seekSourceMedia,setAnchors,
    mediaDuration,anchorNavigation,sourceAnchorLinks,document,busy,auxiliary,singleWrite,create,
    openedDocuments,closeDocumentTab,noteUncertain,createOriginal,documentNavigation,documents,
    nextDocumentCursor,loadingDocuments,loadMoreDocuments,navigation,versionNavigation,originalPane,
    documentEditor,revisionBasis,onOpenReference,savedCollection,savedCanvas,versionControls,
    exportDocument,canvasExportAction,exportProof,message,failure,importFailure,failureReason,
    dirty,closeTabConfirm
  }};
}

import { reportGuideReceipt } from "../presentation/guideReceipts";
import { useResourceLanding } from "../presentation/personalAssetVisit";
import { FutureHostBoundary, useFutureHostReadBasis, fixedDocumentObject } from "../components/FutureHostBoundary";
import { OpticalLayer } from "../design-system/OpticalLayer";
import { GlassSurface } from '../design-system/GlassSurface';
import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { OrbitResearch, sourceCaption, comparisonCaption, publicMaterialDisplayNote } from "./OrbitResearch";
import { Check, NotebookPen, SquarePen, ArrowLeft, Telescope, BookMarked, FlaskConical, Plus, Files, History, Scale, Notebook, FileOutput, Compass, MessageSquare, Library, Search, ChartNoAxesCombined, ClipboardList, FileCheck2, type LucideIcon } from "lucide-react";
import { ResearchSheet } from "../components/ResearchSheet";
import { sheetAddress } from "../presentation/sheetAddress";
import { visibleCitation } from "../presentation/citationVisibility";
import { focusResearchTarget, revealResearchElement } from "../presentation/researchScroll";
import { documentWriteFailure, useDocumentWriteLease } from "../workspace/documentSessions";
import { useDraftOwner } from "../workspace/draftProtection";
import { useDraftRecoverySource } from "../workspace/draftRecovery";
import { lazy, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { StitchResearchOutlet } from "../components/StitchWorkspaceChrome";
import { coreCommand } from "../api/core";
import { readSubRip } from "../components/subRipPreview";
import { OriginalTextCitation } from "../components/OriginalTextCitation";
import { odsCellFromPosition, readOdsWindow, pdfPageFromPosition, type OdsCell, type OdsWindow } from "../presentation/readingPlace";
import { StructureCitations } from "../components/StructureCitations";
import { PinnedReferencePanel } from "../components/PinnedReferencePanel";
import { MaterialQuestionPanel } from "../components/MaterialQuestionPanel";
import { ConversationPanel } from "../components/ConversationPanel";
import { CompanionSessionProvider } from "../companion/CompanionSessionProvider";
import type { MaterialContextDto } from "../api/generated/conversation";
import { PublicResearchPanel } from "../components/PublicResearchPanel";
import { usePublicResearch } from "../presentation/publicResearch";
import { appendEvidenceComparisons, appendPublicResearchSelection, withoutComparisonRelation, type EvidenceComparison } from "../presentation/publicEvidenceComparison";
import type { PublicResearchSelectionDto } from "../api/generated/core-contract";
import { parseResearchOrigin, type SourceJourneyTarget } from "../presentation/sourceJourney";
import { verifiedSource } from "../presentation/ingestRelations";
import { isResearchReference, parseResearch } from "../presentation/researchRecord";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import type { DocumentDto, DocumentsListDto, DocumentSummaryDto, SourcesListDto, SourceDto, SourceJobsDto, OriginalDto, SearchDto, DocumentExportDto, AnchorDto, AnchorResolutionDto } from "../api/generated/core-contract";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import { KnowledgeCurrentnessNotice } from "../components/KnowledgeCurrentnessNotice";
import { AaosDialog } from "../design-system/AaosPrimitives";
import { ContentMeta, ContentSummaryRow } from "../design-system/ContentContext";
import { Button, EmptyState, PageHeader, RailBranch, SecondaryRail, StatusBanner } from "../design-system/shell";
import { focusVisibleTarget, workspaceDialogOpen } from "../presentation/focus";
import type { ObjectTrailLevel } from "../components/NavTrail";
import "./research.css";
import "./fusion-research.css";
import "./tide-research.css";
import "./research-workspace.css";

import type { ObjectReference, ResearchDocument, ResearchCitation, ResearchConclusion } from "../api/generated/research-contract";
export { parseResearch } from "../presentation/researchRecord";
export type { ResearchEntry, ResearchConclusion } from "../api/generated/research-contract";
export type ResearchReference = ObjectReference;
export type ResearchValue = ResearchDocument;
type EntrySection = "hypotheses" | "methods" | "experiments" | "counterevidence" | "unresolved";
type Target = { kind: "material" } | { kind: EntrySection; id: string } | { kind: "conclusion"; id: string; field: "sources" | "basis" };
type ResearchSelection = DocumentSummaryDto | "__new";
function matchesDocument(row:DocumentSummaryDto,doc:DocumentDto) {
  return doc.document_id===row.document_id && Number.isSafeInteger(row.version) && row.version>0
    && doc.version===row.version && /^[a-f0-9]{64}$/.test(row.content_sha256)
    && doc.content_sha256===row.content_sha256;
}
type Attempt = { operation: "document_create" | "document_draft"; payload: Record<string, unknown>; editor: Record<string, unknown>; serial: number; version: number; expectedDocumentId?: string };
type Buffer = { value: ResearchValue; envelope: Record<string, unknown>; title: string; base: DocumentDto | null; serial: number; dirty: boolean; undoQuestion?:string; attempt?: Attempt };
const ODS_MEDIA = "application/vnd.oasis.opendocument.spreadsheet";
type CitationRead = { key:string; epoch:number; generation:number; state:"reading"|"read"|"failed"; result?:AnchorResolutionDto; pdfPage?:number; odsCell?:OdsCell; observed_at:string };
type TextLocation = { start:number; end:number; quote:string; onDisplay:(shown:boolean)=>void };
type SourceRead = { ref:Extract<ResearchReference,{kind:"source"}>; name:string; mediaType:string; sha256:string; length:number; raw:Uint8Array; fixedPdfPage?:number; odsCell?:OdsWindow; priorSheet?:SourceRead; comparing?:boolean; materialId?:string; owner:string; text?:string; textError?:string; marked?:[string,string,string]; onDisplay?:TextLocation["onDisplay"]; focusOrigin:Element|null };
function markedText(raw:Uint8Array,{start,end,quote}:TextLocation):[string,string,string] {
  // Anchor offsets are UTF-8 bytes. Searching for the quote can select a duplicate.
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>raw.length)throw Error("text range");
  const decoder=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true});
  if(decoder.decode(raw.subarray(start,end))!==quote)throw Error("text quote");
  return [decoder.decode(raw.subarray(0,start)),quote,decoder.decode(raw.subarray(end))];
}
const PdfReader = lazy(() => import("../components/PdfReader").then(module => ({ default: module.PdfReader })));

function isLongEvidenceExcerpt(content:string){return content.length>220||content.split(/\r\n?|\n/,5).length>=5;}
function EvidenceExcerpt({number,text,quoted}:{number:number;text:string;quoted:boolean}){
  const content = text || "尚未填写材料说明";
  const full = <p className="research-evidence-preview">{content}</p>;
  if(!isLongEvidenceExcerpt(content))return full;
  const words = Array.from(content.replace(/\s+/gu," ").trim().slice(0,180));
  const preview = words.slice(0,88).join("") + (words.length>88?"…":"");
  return <details className="research-long-excerpt">
    <summary>材料 {number} · 完整{quoted?"摘录":"说明"}<span>{preview}</span></summary>
    {full}
  </details>;
}

function ReuseExcerpt({read,onChoose}:{read:SourceRead;onChoose:(anchor:AnchorDto)=>void}){
  const [quotes,setQuotes]=useState<Array<{anchor:AnchorDto;text:string}>>([]);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const alive=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  async function browse(){
    setBusy(true);setMessage("");
    try{
      const result=await coreCommand<{anchors:AnchorDto[]}>("anchors_list",{source_id:read.ref.source_id});
      const verified:Array<{anchor:AnchorDto;text:string}>=[];
      for(const anchor of result.anchors){
        if(!alive.current)return;
        if(anchor.source_id!==read.ref.source_id||anchor.source_revision!==read.sha256||anchor.location_status!=="located")continue;
        try{
          const {type,start,end,checksum}=JSON.parse(anchor.position);
          if(type!=="text"||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>read.raw.length||end-start>16384)continue;
          const bytes=read.raw.slice(start,end);
          if(await sha256(bytes)!==checksum)continue;
          verified.push({anchor,text:new TextDecoder("utf-8",{fatal:true}).decode(bytes)});
        }catch{continue;}
      }
      if(alive.current){setQuotes(verified);setMessage(verified.length?"请选择一条摘录。":"本版没有可复用的文字引文。");}
    }catch{if(alive.current)setMessage("引文列表读取失败，可直接在正文中选取。");}
    finally{if(alive.current)setBusy(false);}
  }
  async function choose(anchor:AnchorDto){
    setBusy(true);
    try{
      const result=await coreCommand<AnchorResolutionDto>("anchor_resolve",{source_id:anchor.source_id,anchor_id:anchor.anchor_id});
      if(!alive.current)return;
      if(result.status!=="CURRENT"||result.scope!=="locator_provenance_only"||result.source_id!==anchor.source_id||
        result.anchor_id!==anchor.anchor_id||result.source_revision!==read.sha256||result.current_source_revision!==read.sha256||
        result.position!==anchor.position)throw new Error();
      onChoose(anchor);
    }catch{if(alive.current)setMessage("原引文位置已变化或无法核对，未替换摘录。");}
    finally{if(alive.current)setBusy(false);}
  }
  return <section aria-label="已保存的文字引文">
    <button type="button" disabled={busy} onClick={()=>void browse()}>从本版已保存引文选择</button>
    {message&&<p role="status">{message}</p>}
    {quotes.map(({anchor,text})=><button type="button" disabled={busy} key={anchor.anchor_id} onClick={()=>void choose(anchor)}>使用摘录 · {text}</button>)}
  </section>;
}

function StructuredMaterialCitation({sourceId, revision, ods=false, onAnchor}: {sourceId:string; revision:string; ods?:boolean; onAnchor:(anchor:AnchorDto, quote:string)=>void}) {
  const [job, setJob] = useState<string | null>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    coreCommand<SourceJobsDto>("source_jobs", {source_id:sourceId}).then(result => {
      if (result.source_id !== sourceId) throw new Error("job list belongs to another source");
      const match = result.jobs.find(row => row.kind === (ods ? "text" : "pdf") && row.state === "succeeded" && row.input_ref === sourceId);
      if (active) setJob(match?.job_id ?? null);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [sourceId, ods]);
  const format = ods ? "ODS" : "PDF";
  if (failed) return <p role="status">未能读取 {format} 处理记录。</p>;
  if (job === undefined) return <p role="status">正在读取 {format} 处理记录…</p>;
  if (!job) return <p>先在阅读页完成 {format} 正文提取，再添加{ods?"单元格":"页行"}引文。</p>;
  return <StructureCitations sourceId={sourceId} revision={revision} jobId={job} kind={ods?"format_location":"pdf_line"} onQuote={onAnchor}/>;
}

type ConversationBinding =
  | { state: "reading" | "failed" }
  | { state: "ready"; title: string; text: string; documentSource:{source_id:string|null;source_revision:string|null}; material: Extract<MaterialContextDto, {kind: "document"}> };
type KnowledgeRead = {state:"not_read"}|{state:"reading"|"read"|"failed";query:string};
const citationStatusText: Record<AnchorResolutionDto["status"],string> = {
  CURRENT:"引文定位仍有效；仅核对定位，不表示内容已证实。",
  STALE:"引文定位已过期；历史快照仍保留，可核对当前原件。",
  UNSUPPORTED:"当前无法解析这种定位；历史快照仍保留。",
  MISSING:"未找到对应定位；历史快照仍保留。",
};
const sections: [EntrySection, string][] = [["hypotheses", "假设"], ["methods", "方法"], ["experiments", "实验"], ["counterevidence", "反证"], ["unresolved", "未决"]];
// These are views of the original research document, not new document kinds.
// Every entry keeps its stable id, references and version in the same draft.
const entryWorkspaces = [
  {pane:"notes", area:"research-plan", title:"假设与论证", keys:["hypotheses","counterevidence","unresolved"],
    hint:"记下待验证的假设，列出相反证据和仍未解决的问题。",slot:undefined},
  {pane:"methods", area:"analysis-methods", title:"方法与数据分析", keys:["methods"],
    hint:"记录分析方法，引用原始数据或固定版本的计算笔记。",slot:"research.methodRecord"},
  {pane:"experiments", area:"experiment-results", title:"实验记录与仿真结果", keys:["experiments"],
    hint:"仿真由外部工具执行。在这里记录实验或引用已保存的仿真结果。",slot:"research.simulationAdapter"},
] as const;
const materialPrompts:Record<string,[LucideIcon,string,string]>={
  overview:[BookMarked,"选取研究材料","选择本地原件、文档或知识，保留引用时的来源和版本。"],
  evidence:[Library,"回看原文与摘录","在文献与批注中添加材料后，可在这里核对出处。"],
  notes:[Notebook,"对照不同观点","添加材料后，可在假设或反证中引用。"],
  methods:[ChartNoAxesCombined,"复查分析过程","选取原始数据或计算笔记，对照分析步骤。"],
  experiments:[FlaskConical,"对照实验结果","选取实验记录或已导入的仿真报告，核对参数和单位。"],
  conversation:[MessageSquare,"选择对话材料","先添加文档，再选择本次对话要使用的版本。"],
  conclusions:[Scale,"核对判断依据","将材料加入专题后，可选作结论的来源或依据。"],
  log:[FileCheck2,"核对研究成果","选取原始记录，对照分析方法和实验结果。"],
};
const blank = (): ResearchValue => ({ schema: "archeaxis.research/v1", question: "", materials: [], hypotheses: [], methods: [], experiments: [], counterevidence: [], conclusions: [], unresolved: [] });
const bytes = (s: string) => new TextEncoder().encode(s).length;
function object(v: unknown): v is Record<string, unknown> { return !!v && typeof v === "object" && !Array.isArray(v); }
async function sha256(value: Uint8Array): Promise<string> { return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",value.slice().buffer)),v=>v.toString(16).padStart(2,"0")).join(""); }
function decode(doc: DocumentDto) { if (!object(doc.editor_json) || !object(doc.editor_json.attrs)) return null; return parseResearch(doc.editor_json.attrs.archeaxis_research); }
function encode(buffer: Buffer) { const e = structuredClone(buffer.envelope); return { ...e, attrs: { ...(object(e.attrs) ? e.attrs : {}), archeaxis_research: structuredClone(buffer.value) } }; }
function canonical(v: unknown): unknown { return Array.isArray(v) ? v.map(canonical) : object(v) ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])) : v; }
function same(a: unknown,b: unknown) { return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b)); }
// Core may assign stable block IDs; all sent fields and unknown body data must still survive.
function preserved(sent: unknown, received: unknown): boolean { return Array.isArray(sent) ? Array.isArray(received) && sent.length===received.length && sent.every((v,i)=>preserved(v,received[i])) : object(sent) ? object(received) && Object.keys(sent).every(k=>preserved(sent[k],received[k])) : sent===received; }

type FixedSource = Extract<ResearchReference,{kind:"source"}>;
type SourcePreviewFailure = {ref:FixedSource;owner:string;epoch:number;serial:number;noticeRevision:number};
const sourcePinKey=(source:Pick<SourceDto,"source_id"|"sha256">)=>JSON.stringify([source.source_id,source.sha256]);
function fixedSources(value:ResearchValue):FixedSource[]{
  const refs:ResearchReference[]=[
    ...value.materials.map(m=>m.reference),...value.conclusions.flatMap(c=>[...c.sources,...c.basis]),
    ...sections.flatMap(([key])=>value[key].flatMap(entry=>entry.references)),
  ];
  return refs.filter((ref):ref is FixedSource=>ref.kind==="source");
}
// Current Core's source_id denotes one original. Two rows for the same id
// cannot be safely selected through an id-only request. Reject the entire
// ambiguous or malformed list instead of picking the first matching row.
function checkedSourceChoices(value:unknown):SourceDto[]{
  if(!object(value)||!Array.isArray(value.sources))throw Error("sources shape");
  const ids=new Set<string>();
  for(const source of value.sources){
    if(!object(source)||!isResearchReference({kind:"source",source_id:source.source_id,sha256:source.sha256})
      ||typeof source.source_id!=="string"||source.source_revision!==source.sha256
      ||typeof source.original_name!=="string"||!source.original_name.trim()
      ||typeof source.imported_at!=="string"||ids.has(source.source_id))throw Error("source identity");
    ids.add(source.source_id);
  }
  return value.sources as SourceDto[];
}
async function verifiedOriginal(ref:FixedSource) {
  const original=await coreCommand<OriginalDto>("source_original",{source_id:ref.source_id});
  if(original.source_id!==ref.source_id||original.sha256!==ref.sha256)throw new Error("CAS identity");
  const raw=Uint8Array.from(atob(original.content_base64),c=>c.charCodeAt(0));
  const hash=await sha256(raw);
  if(hash!==ref.sha256)throw new Error("CAS bytes");
  return {original,raw,hash};
}
async function verifyLocation(ref:FixedSource,captured:ResearchCitation,result:AnchorResolutionDto) {
  if(result.source_id!==ref.source_id||result.anchor_id!==captured.anchor_id||result.source_revision!==captured.source_sha256||result.scope!=="locator_provenance_only"||typeof result.position!=="string"||await sha256(new TextEncoder().encode(result.position))!==captured.anchor_position_sha256)throw new Error("resolution identity");
  return result.position;
}
async function verifyQuote(ref:FixedSource,captured:ResearchCitation,result:AnchorResolutionDto) {
  if (result.status!=="CURRENT" || typeof result.position!=="string") throw new Error("stale location");
  const position=JSON.parse(result.position);
  if(result.current_source_revision!==ref.sha256||captured.source_sha256!==ref.sha256||captured.read_snapshot_sha256!==ref.sha256
    ||position.checksum!==captured.quote_sha256||await sha256(new TextEncoder().encode(captured.quote))!==captured.quote_sha256)throw new Error("quote identity");
  return position;
}
function conclusionSources(conclusion: ResearchConclusion, materials: ResearchValue["materials"]) {
  const allowed=new Set([...conclusion.sources,...conclusion.basis].flatMap(ref=>ref.kind==="source"?[`${ref.source_id}:${ref.sha256}`]:[]));
  return materials.flatMap(material=>{
    const ref=material.reference;
    return ref.kind==="source" && allowed.delete(`${ref.source_id}:${ref.sha256}`)?[{...material,reference:ref}]:[];
  });
}

function ConclusionCandidate({index,options,disabled,refName,onOrganize}:{index:number;options:ReturnType<typeof conclusionSources>;disabled:boolean;refName:(ref:FixedSource)=>string;onOrganize:(ref:FixedSource)=>void}) {
  const [chosen,setChosen]=useState("");
  const material=options.find(option=>option.id===chosen)??(options.length===1?options[0]:undefined);
  if (!options.length) return <p>可为结论添加已绑定的原件来源或依据，再整理为候选。</p>;
  return <div className="research-reference-actions">
    <label>候选引用来源 <select aria-label={`结论 ${index}的候选来源`} value={material?.id??""} disabled={disabled} onChange={event=>setChosen(event.target.value)}>
      <option value="">选择固定原件</option>
      {options.map((option,i)=><option key={option.id} value={option.id}>{`材料 ${i+1} · ${option.note||refName(option.reference)}`}</option>)}
    </select></label>
    <button type="button" aria-label={`从已存结论 ${index}整理候选`} disabled={disabled||!material} onClick={()=>{if(material)onOrganize(material.reference);}}>从已存结论整理候选</button>
  </div>;
}

export function CanonicalResearchSpace({ parentReturn, startAtTopics=false, onOpenReference, onOpenDocument, onReadSource, onTrail, onOpenModelSettings, futureHostActive=false }: { onOpenModelSettings?:()=>void; parentReturn?:import("react").ReactNode; futureHostActive?:boolean; startAtTopics?:boolean; onOpenReference?: (reference: ObjectReference) => void; onOpenDocument?: (id: string, version: number, block?: string) => void; onReadSource?: (target:SourceJourneyTarget)=>boolean|void; onTrail?: (levels: readonly ObjectTrailLevel[]) => void }) {
  const futureHost=useFutureHostReadBasis();
  const buffers = useRef(new Map<string,Buffer>()); if (!buffers.current.size) buffers.current.set("new",{value:blank(),envelope:{type:"doc",content:[]},title:"研究草稿",base:null,serial:0,dirty:false});
  const active=useRef("new"), epoch=useRef(0), mounted=useRef(true), saving=useRef(false), listLock=useRef(false);
  const outlet = useContext(StitchResearchOutlet);
  // The fixed original lives inside Tide's right column. A user-opened
  // reference pane can still host the same reader without making a copy.
  const relatedOutlet = startAtTopics && !outlet?.host ? null : outlet;
  const [topics,setTopics]=useState(startAtTopics);
  // The starter edits the same protected buffer as the editor. Entering a
  // question must not replace the field with the “continue” card mid-typing.
  const [startingQuestion,setStartingQuestion]=useState(false);
  const wasTopics=useRef(topics);
  const originalRegion = useRef<HTMLElement>(null);
  const [, redraw]=useState(0); const [rows,setRows]=useState<DocumentSummaryDto[]>([]),[cursor,setCursor]=useState<string|null>(null),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false);
  const [topicListSnapshot,setTopicListSnapshot]=useState<number|null>(null);
  const [message,setMessage]=useState("读取研究文档…"),[error,setError]=useState(false),[switchTo,setSwitchTo]=useState<ResearchSelection|null>(null),[history,setHistory]=useState<DocumentDto|null>(null),[unsupported,setUnsupported]=useState<DocumentDto|null>(null),[historyVersion,setHistoryVersion]=useState("1");
  const [target,setTarget]=useState<Target|null>(null),[materialNote,setMaterialNote]=useState(""),[picked,setPicked]=useState<ResearchReference|null>(null),[pickedDoc,setPickedDoc]=useState<DocumentDto|null>(null),[documentBusy,setDocumentBusy]=useState(false),[searchBusy,setSearchBusy]=useState(false),[sources,setSources]=useState<SourceDto[]>([]),[query,setQuery]=useState(""),[knowledgeRows,setKnowledgeRows]=useState<SearchDto["items"]>([]),[sourceRead,setSourceRead]=useState<SourceRead|null>(null);
  const [documentFailed,setDocumentFailed]=useState(false);
  const [sourceChoicesState,setSourceChoicesState]=useState<"idle"|"reading"|"read"|"failed">("idle");
  const sourceChoicesRequest=useRef(0);
  const [pdfPreviewPage, setPdfPreviewPage] = useState(1);
  const [drawnPdf,setDrawnPdf]=useState<{bytes:Uint8Array;page:number}>();
  const onPdfRendered=useCallback((bytes:Uint8Array,page:number)=>setDrawnPdf({bytes,page}),[]);
  function changePdfPage(page:number){setDrawnPdf(undefined);setPdfPreviewPage(page);}
  const [pinnedRead,setPinnedRead]=useState<ResearchReference|null>(null);
  const pinnedOpener=useRef<HTMLElement|null>(null);
  const originalScroll=useRef<HTMLDivElement|null>(null);
  const [replaceFor,setReplaceFor]=useState<SourceRead|null>(null);
  const [undoExcerpt,setUndoExcerpt]=useState<{owner:string;id:string;previous:ResearchCitation;next:string}|null>(null);
  const [materialSelection,setMaterialSelection]=useState<{owner:string;id:string}|null>(null);
  const [sourceNavigationBusy,setSourceNavigationBusy]=useState(false);
  const sourceNavigation=useRef(0);
  const [researchPane,setResearchPane]=useState("overview");
  const [conversationMaterial,setConversationMaterial]=useState("");
  const [conversationBinding,setConversationBinding]=useState<ConversationBinding|null>(null);
  const conversationRequest=useRef(0);
  const documentTools = useRef<HTMLDetailsElement>(null);
  const paneFocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!paneFocus.current) return;
    const scroll=researchRegion.current?.querySelector<HTMLElement>(".research-stage-content");
    if(scroll)scroll.scrollTop=0;
    const element = researchRegion.current?.querySelector<HTMLElement>(paneFocus.current);
    paneFocus.current = null;
    if(element?.matches(".research-public-disclosure > summary"))element.parentElement?.setAttribute("open","");
    if(element?.dataset.researchPane) element.focus({preventScroll:true});
    else focusResearchTarget(element);
  }, [researchPane]);
  const pickerBusy=documentBusy||searchBusy;
  const historyGeneration=useRef(0);
  const historyEntryOrigin=useRef<Element|null>(null);
  const displayedHistory=useRef<string|null>(null);
  const researchHeading=useRef<HTMLHeadingElement>(null);
  useLayoutEffect(()=>{
    if(wasTopics.current===topics)return;
    wasTopics.current=topics;
    const heading=researchHeading.current;
    if(heading&&!workspaceDialogOpen()) {
      heading.focus({preventScroll:true});
      if(researchRegion.current)researchRegion.current.scrollTop=0;
      heading.closest(".tide-study")?.scrollTo?.({top:0});
    }
  },[topics]);
  const [citationRead,setCitationRead]=useState<CitationRead|null>(null);
  const [knowledgeRead,setKnowledgeRead]=useState<KnowledgeRead>({state:"not_read"});
  const citationRequest=useRef(0),messageRevision=useRef(0),citationNoticeRevision=useRef<number|null>(null);
  // A failure belongs to an exact original/locator request. Successful reads of a
  // different source (or a different location) must not acknowledge that failure.
  const sourceFailureRecords=useRef(new Map<string,SourcePreviewFailure>());
  const [sourcePreviewFailures,setSourcePreviewFailures]=useState<SourcePreviewFailure[]>([]);
  function clearSourceFailures(){
    sourceFailureRecords.current.clear();
    setSourcePreviewFailures([]);
  }
  function publishSourceFailures(){setSourcePreviewFailures([...sourceFailureRecords.current.values()]);}
  const researchRegion=useRef<HTMLDivElement>(null),pickerOpener=useRef<HTMLElement|null>(null),switchOpener=useRef<HTMLElement|null>(null);
  useLayoutEffect(()=>{
    if (!sourceRead) return;
    const region=originalRegion.current, mark=region?.querySelector<HTMLElement>("mark[tabindex]");
    const ownsFocus=sourceRead.focusOrigin?.isConnected && document.activeElement===sourceRead.focusOrigin;
    if (sourceRead.marked && sourceRead.onDisplay) {
      // Never announce a location until its actual quote renders in the open preview.
      if (relatedOutlet?.onPreview && !relatedOutlet.host) return;
      const range=document.createRange();
      if (mark) {
        range.selectNodeContents(mark);
        if (ownsFocus) {
          // Move the actual original's pane, not the editor or secondary rail.
          // The exact rendered quote is still checked below before announcing it.
          const first = Array.from(range.getClientRects?.() ?? []).find(rect => rect.width > 0 && rect.height > 0);
          revealResearchElement(mark, {rect:first});
        }
      }
      const shown=!!mark && visibleCitation(mark,range,sourceRead.marked[1]);
      sourceRead.onDisplay(shown);
      setSourceRead(previous=>previous===sourceRead
        ? {...sourceRead,onDisplay:undefined,marked:shown?sourceRead.marked:undefined} : previous);
      return;
    }
    if (ownsFocus) {
      if (sourceRead.marked && mark) mark.focus({preventScroll:true});
      else if(sourceRead.odsCell && region) {
        const target=region.querySelector<HTMLElement>('.tide-sheet')??region;
        const scroller=region.closest<HTMLElement>(".tide-original-scroll");
        if(scroller)scroller.scrollTop=0;
        focusResearchTarget(target);
        const cell=target.querySelector<HTMLElement>("td mark");
        if(cell)revealResearchElement(cell);
      }else focusResearchTarget(region);
    }
  },[sourceRead,relatedOutlet?.host]);
  function restoreDialogFocus(event:Event,opener:typeof pickerOpener){event.preventDefault();focusVisibleTarget(opener.current,researchRegion.current);opener.current=null;}
  const pickerSession=useRef(0), referenceRequest=useRef(0), searchRequest=useRef(0), sourceRequest=useRef(0);
  const pending=useRef(false); pending.current=target!==null || pickerBusy;
  const b=buffers.current.get(active.current)!;
  const historicSourceValue=history?decode(history):null;
  const fixedSourceKeys=Array.from(new Set([...fixedSources(b.value),...(historicSourceValue?fixedSources(historicSourceValue):[])].map(sourcePinKey))).sort();
  const fixedSourceOrdinals=new Map(fixedSourceKeys.map((key,index)=>[key,index+1]));
  function caption(source:Pick<SourceDto,"source_id"|"sha256"|"original_name">) {
    const item=b.value.materials.find(({reference})=>reference.kind==="source"
      &&reference.source_id===source.source_id&&reference.sha256===source.sha256);
    return sourceCaption(item,source);
  }
  function readableSourceName(ref:Pick<SourceDto,"source_id"|"sha256">,name:string|undefined) {
    if(!name)return "固定原件（名称待核）";
    const label=caption({...ref,original_name:name});
    // Give currently known equal display names distinct, stable choices without exposing technical hashes.
    const identities=Array.from(new Set([sourcePinKey(ref),...sources.filter(source=>caption(source)===label).map(sourcePinKey)])).sort();
    return identities.length>1 ? `${label} · 同名原件 ${identities.indexOf(sourcePinKey(ref))+1}` : label;
  }
  function referenceSourceName(ref:FixedSource,name:string|undefined){
    // A saved research can open before any source-list names are read. Give
    // distinct fixed objects a stable local ordinal even when both names are
    // unknown; names are never filled from another same-name/id revision.
    const ordinal=fixedSourceOrdinals.get(sourcePinKey(ref));
    if(!name&&fixedSourceKeys.length>1&&ordinal!==undefined)return `名称待核 · 固定原件 ${ordinal}`;
    // Already verified, different names stay unchanged. Only the actual
    // equal display names in a read list need the existing same-name ordinal.
    return readableSourceName(ref,name);
  }
  function fixedSourceDisplayName(ref:FixedSource) {
    return sourceRead&&same(sourceRead.ref,ref)?sourceRead.name:sources.find(source=>source.source_id===ref.source_id&&source.sha256===ref.sha256)?.original_name;
  }
  function sourceNamePending(ref:ResearchReference) {
    return ref.kind==="source"&&!fixedSourceDisplayName(ref);
  }
  function refName(ref: ResearchReference) {
    if(ref.kind==="document") {
      const doc=pickedDoc?.document_id===ref.document_id&&pickedDoc.version===ref.version?pickedDoc:rows.find(row=>row.document_id===ref.document_id&&row.version===ref.version);
      return `${doc?.title ? documentDisplayTitle(doc.title) : "文档名称尚未读取"} · 版本 ${ref.version}${ref.block_id?" · 已固定片段":""}`;
    }
    if(ref.kind==="source") {
      return referenceSourceName(ref,fixedSourceDisplayName(ref));
    }
    return `${knowledgeRows.find(item=>item.knowledge_id===ref.knowledge_id)?.head??"知识名称尚未读取"} · 固定知识版本`;
  }
  const documentLease=useDocumentWriteLease(b.base?.document_id,{
    releaseOnClose:!b.dirty && !b.attempt && !busy && !saving.current && !pending.current && !sourceNavigationBusy,
  });
  const dirtyOwner=useDraftOwner("research");
  useDraftRecoverySource(dirtyOwner, "研究草稿", () => [...new Set(buffers.current.values())].filter(value => value.dirty || value.attempt).map(value => ({
    label: `研究 · ${value.title}`, text: JSON.stringify({ title: value.title, editor_json: encode(value), ...(value.attempt ? { pending_save: value.attempt.editor } : {}) }, null, 2),
  })));
  function publish() { if (!mounted.current) return; window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:dirtyOwner,dirty:[...buffers.current.values()].some(v=>v.dirty||!!v.attempt)||saving.current||pending.current}})); redraw(n=>n+1); }
  function note(text:string, failed=false) { if(mounted.current){messageRevision.current++;setMessage(text);setError(failed);} }
  useEffect(()=>{ mounted.current=true;void list(false);return()=>{mounted.current=false;epoch.current++;window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:dirtyOwner,dirty:false}}));};},[]);
  useEffect(()=>{publish();},[target,pickerBusy]);
  useEffect(()=>{onTrail?.([{id:"page:05",label:"研究空间",region:"research"},...(b.base?[{id:b.base.document_id,label:documentDisplayTitle(b.base.title),detail:`版本 ${b.base.version}`,region:"research"}]:[])]);},[b.base?.document_id,b.base?.version,onTrail]);
  async function list(more:boolean) {
    if(listLock.current)return;listLock.current=true;setLoading(true);setTopicListSnapshot(null);
    try{const page=await coreCommand<DocumentsListDto>("documents_list",{include_research:true,...(more&&cursor?{cursor}:{})});if(!Array.isArray(page.documents)||!Number.isSafeInteger(page.snapshot_count)||!(page.next_cursor===null||typeof page.next_cursor==="string"))throw new Error("list shape");if(mounted.current){setRows(old=>more?[...old,...page.documents.filter(d=>!old.some(o=>o.document_id===d.document_id))]:page.documents);setCursor(page.next_cursor);setTopicListSnapshot(page.snapshot_count);note(!more && page.snapshot_count===0 && page.documents.length===0 && page.next_cursor===null ? "尚无文档，请先写下研究问题。" : "文档列表已更新。");}}
    catch{note("文档列表读取失败，请在“研究文档与版本”中刷新。",true);}finally{listLock.current=false;if(mounted.current)setLoading(false);}
  }
  function edit(next:ResearchValue,removedJudgment?:ResearchValue["unresolved"][number]){
    if(!documentLease.canWrite)return;
    if(!parseResearch(next)){note("研究结构超出条目／引用／文字限制；当前内容保留。",true);return;}
    const cur=buffers.current.get(active.current)!;
    const attrs=cur.envelope.attrs;
    if(removedJudgment&&object(attrs)){
      const relations=withoutComparisonRelation(attrs.archeaxis_relations,removedJudgment);
      if(relations!==attrs.archeaxis_relations)cur.envelope={...cur.envelope,attrs:{...attrs,archeaxis_relations:relations}};
    }
    cur.value=structuredClone(next);cur.serial++;cur.dirty=true;historyGeneration.current++;setHistory(null);publish();
  }
  function changeText(change:()=>ResearchValue,text:string){if(bytes(text)>16384){note("文字超过 16384 UTF-8 字节；未截断或覆盖原文。",true);return;}edit(change());}
  function addEntry(section:EntrySection){edit({...b.value,[section]:[...b.value[section],{id:crypto.randomUUID(),text:"",references:[]}]});}
  function appendEntry(key:EntrySection,label:string) {
    const owner=active.current, index=b.value[key].length;
    addEntry(key);
    const added=b.value[key][index];
    if (!added) return;
    requestAnimationFrame(()=>{
      if(active.current!==owner || b.value[key][index]?.id!==added.id || workspaceDialogOpen())return;
      focusResearchTarget(researchRegion.current?.querySelector('.research-notes:not([hidden]) textarea[aria-label="'+label+' '+(index+1)+'"]'));
    });
  }
  function recordDoubt() {
    if (readonly || busy || b.attempt || pending.current) return;
    const index=b.value.unresolved.length;
    addEntry("unresolved");
    if (b.value.unresolved.length===index) return;
    paneFocus.current='[data-research-pane="notes"] textarea[aria-label="未决 '+(index+1)+'"]';
    setResearchPane("notes");
  }
  const assetRequest=useResourceLanding("05");
  useEffect(()=>{
    if (assetRequest?.kind!=="document") return;
    const {row}=assetRequest;
    const retained=buffers.current.get(row.document_id);
    if (pending.current||saving.current||b.dirty||b.attempt||retained?.dirty||retained?.attempt) {
      note("已有研究输入待处理，未切换专题。请先保留或处理草稿。",true);return;
    }
    let current=true;
    setTopics(false);setResearchPane("overview");
    void open(row,()=>current);
    return ()=>{current=false;};
  },[assetRequest]);
  async function open(selected:ResearchSelection,current?:()=>boolean){const hostRead=futureHost.capture();historyGeneration.current++;sourceRequest.current++;const request=++epoch.current;const old=active.current,serial=buffers.current.get(old)!.serial;setSwitchTo(null);setHistory(null);setUnsupported(null);setSourceRead(null);setPinnedRead(null);pinnedOpener.current=null;clearSourceFailures();
    conversationRequest.current++;setConversationBinding(null);setConversationMaterial("");
    if(selected==="__new"){const id=`local_${crypto.randomUUID()}`;buffers.current.set(id,{value:blank(),envelope:{type:"doc",content:[]},title:"研究草稿",base:null,serial:0,dirty:false});active.current=id;publish();return;}
    const key=selected.document_id;
    const cached=buffers.current.get(key);
    const different=!cached?.base || !matchesDocument(selected,cached.base);
    if(!current && cached && (!different || cached.dirty || cached.attempt)){
      active.current=key;publish();
      if(different)note("保存版本已有变化。正在显示原草稿，未覆盖新版本。",true);
      if(documentTools.current)documentTools.current.open=false;
      return;
    }
    let received:DocumentDto|null=null;
    try{const doc=await coreCommand<DocumentDto>("document_get",{document_id:key});
      if (request!==epoch.current||!mounted.current||(current && !current())) return;
      if (!matchesDocument(selected,doc)) {
        const reason=current?"研究文档已变化，未替换为其他版本，请返回我的资源重新核对。":"所选文档的版本或内容已变化。未切换文档，请刷新列表后重新选择。";
        note("研究读取失败。"+reason,true);return;
      }
      received=doc;const value=decode(doc);if(!value)throw new Error("unsupported");if(request!==epoch.current||!mounted.current)return;if(active.current!==old||buffers.current.get(old)?.serial!==serial||saving.current){note("读取期间新增编辑保留；请重新选择文档。",true);return;}buffers.current.set(key,{value:structuredClone(value),envelope:structuredClone(doc.editor_json as Record<string,unknown>),title:doc.title,base:futureHost.remember(doc,hostRead),serial:0,dirty:false});active.current=key;publish();if(documentTools.current)documentTools.current.open=false;note("作者记录，未采纳为已核验知识。");}
    catch{if(request===epoch.current&&mounted.current){if(received&&active.current===old&&buffers.current.get(old)?.serial===serial)setUnsupported(received);note("研究读取失败或格式不支持；当前草稿与原始完整文档保留，不转换或覆盖。",true);}}
  }
  function requestOpen(key:string){if(pending.current){note("先完成或取消引用选择；当前临时输入保留。",true);return;}if(saving.current){note("保存尚未确认，当前对象不切换。",true);return;}
    // Preserve the row the user saw, even across the keep-draft dialog.
    const selection=key==="__new"?key:rows.find(row=>row.document_id===key);
    if(!selection){note("未找到所选文档，请刷新列表后重新选择。",true);return;}
    if(b.dirty||b.attempt){switchOpener.current=document.activeElement instanceof HTMLElement?document.activeElement:null;setSwitchTo(selection);return;}
    void open(selection);
  }
  function makeAttempt(cur:Buffer):Attempt{const editor=encode(cur);return {operation:cur.base?"document_draft":"document_create",payload:cur.base?{document_id:cur.base.document_id,body:{expected_version:cur.base.version,editor_json:editor}}:{body:{create_request_id:`research_${crypto.randomUUID()}`,title:cur.title,editor_json:editor}},editor,serial:cur.serial,version:cur.base?cur.base.version+1:1};}
  function accept(cur:Buffer,attempt:Attempt,doc:DocumentDto){const expectedMetadata=object(attempt.editor.attrs)?attempt.editor.attrs.archeaxis_research:null;if(!decode(doc)||doc.version!==attempt.version||!same(decode(doc),expectedMetadata)||!preserved(attempt.editor,doc.editor_json))throw new Error("readback content");
    const previous=cur.base?decode(cur.base):null;
    cur.undoQuestion=previous && previous.question!==decode(doc)?.question ? previous.question : undefined;
    if (mounted.current && cur.serial === attempt.serial && /^[a-f0-9]{64}$/.test(doc.content_sha256)) {
      reportGuideReceipt({ kind:"research", version:doc.version });
    }
    cur.base=doc;cur.envelope=structuredClone(doc.editor_json as Record<string,unknown>);cur.attempt=undefined;cur.dirty=cur.serial!==attempt.serial;if(!cur.dirty)cur.value=structuredClone(decode(doc)!);buffers.current.set(doc.document_id,cur);if(mounted.current)setRows(old=>[doc,...old.filter(r=>r.document_id!==doc.document_id)]);note(cur.dirty?"发送时的研究版本已读回；随后编辑仍未保存。":"研究草稿已保存并读回；未变为核验或采用状态。");}
  async function save(){try{await documentLease.write(saveResearch);}catch(error){note(documentWriteFailure(error),true);}}
  async function saveResearch(){const hostRead=futureHost.capture();if(saving.current)return;if(pending.current){note("先完成或取消引用选择；保存未发送，临时输入保留。",true);return;}if(unsupported||history){note("原始或历史文档只读；返回当前草稿后保存。",true);return;}historyGeneration.current++;const cur=buffers.current.get(active.current)!;const attempt=cur.attempt??makeAttempt(cur);cur.attempt=attempt;saving.current=true;setBusy(true);publish();
    try{const createBody=attempt.operation==="document_create"?attempt.payload.body as {create_request_id:string;title:string}:null;if(createBody&&!attempt.expectedDocumentId)attempt.expectedDocumentId=await documentRequestIdentity(createBody.create_request_id);const expectedId=attempt.expectedDocumentId??cur.base!.document_id;const matchesIdentity=(doc:DocumentDto)=>doc.document_id===expectedId&&doc.version===attempt.version&&(!createBody||(doc.title===createBody.title&&doc.source_id===null&&doc.source_revision===null));const result=await coreCommand<DocumentDto>(attempt.operation,structuredClone(attempt.payload));if(!matchesIdentity(result))throw new Error("save identity");const read=await coreCommand<DocumentDto>("document_get",{document_id:expectedId});if(!matchesIdentity(read)||read.content_sha256!==result.content_sha256||!same(read.editor_json,result.editor_json))throw new Error("readback identity");accept(cur,attempt,futureHost.remember(read,hostRead));}
    catch{note("保存未确认（可能存在版本冲突或未收到保存结果）；草稿和本次保存请求仍保留。可点击“重试本次保存”，不会另建研究文档。",true);}finally{saving.current=false;if(mounted.current){setBusy(false);publish();}}
  }
  async function reconcile(){const hostRead=futureHost.capture();if(!b.base||saving.current||pending.current)return;const cur=buffers.current.get(active.current)!;saving.current=true;setBusy(true);publish();try{const read=await coreCommand<DocumentDto>("document_get",{document_id:cur.base!.document_id});if(read.document_id!==cur.base!.document_id)throw new Error("identity");if(cur.attempt&&read.version===cur.attempt.version&&preserved(cur.attempt.editor,read.editor_json))accept(cur,cur.attempt,futureHost.remember(read,hostRead));else if(read.version===cur.base!.version)note("已保存版本未变化；草稿及原保存请求仍保留，可重试。");else{clearVersionPreview();setUnsupported(read);note("已保存版本发生变化；最新文档只读，当前草稿和原保存版本不会自动覆盖。",true);}}catch{note("核对最新版本失败；当前草稿保留。",true);}finally{saving.current=false;if(mounted.current){setBusy(false);publish();}}}
  function clearVersionPreview(){
    // Invalidate both an already-open preview and in-flight reads owned by the previous version.
    sourceRequest.current++;citationRequest.current++;
    setSourceRead(null);setPinnedRead(null);pinnedOpener.current=null;
    setCitationRead(null);setDrawnPdf(undefined);clearSourceFailures();
  }
  function returnFromHistory(){
    historyGeneration.current++;
    clearVersionPreview();setHistory(null);setUnsupported(null);
    researchHeading.current?.focus({preventScroll:true});
  }
  async function readHistory(selectedVersion?:number,expectedSha?:string){if(pending.current||saving.current){note("先完成或取消引用选择／保存；历史未改变临时输入。",true);return;}if(!b.base)return;const focusOrigin=document.activeElement;const id=b.base.document_id,v=selectedVersion??Number(historyVersion),request=epoch.current,key=active.current,serial=b.serial,generation=++historyGeneration.current;if(!Number.isSafeInteger(v)||v<1||v>b.base.version){note("请输入已有的正整数历史版本。",true);return;}const current=()=>generation===historyGeneration.current&&request===epoch.current&&active.current===key&&buffers.current.get(key)?.serial===serial&&mounted.current;try{const doc=await coreCommand<DocumentDto>("document_version",{document_id:id,version:v});if(doc.document_id!==id||doc.version!==v||(expectedSha&&doc.content_sha256!==expectedSha))throw new Error("history identity");if(current()){const previous=history??unsupported??b.base;if(previous.document_id!==doc.document_id||previous.version!==doc.version||previous.content_sha256!==doc.content_sha256)clearVersionPreview();historyEntryOrigin.current=focusOrigin;setHistory(doc);note("历史只读，当前草稿未替换。");}}catch{if(current())note("历史读取失败；当前草稿保留。",true);}}
  async function loadSourceChoices(session:number){
    const request=epoch.current,serial=++sourceChoicesRequest.current;
    const current=()=>request===epoch.current&&session===pickerSession.current&&serial===sourceChoicesRequest.current&&mounted.current;
    setSourceChoicesState("reading");setSources([]);
    setPicked(previous=>previous?.kind==="source"?null:previous);
    try{
      const result=checkedSourceChoices(await coreCommand<SourcesListDto>("sources_list"));
      if(current()){setSources(result);setSourceChoicesState("read");}
    }catch{
      if(current())setSourceChoicesState("failed");
    }
  }
  async function beginPick(next:Target){if(saving.current)return;pickerOpener.current=document.activeElement instanceof HTMLElement?document.activeElement:null;const session=++pickerSession.current;sourceRequest.current++;setDocumentBusy(false);setSearchBusy(false);setKnowledgeRead({state:"not_read"});setTarget(next);setPicked(null);setPickedDoc(null);setDocumentFailed(false);setMaterialNote("");setSourceRead(null);void list(false);void loadSourceChoices(session);}
  async function pickDocument(id:string){
    const row=rows.find(item=>item.document_id===id);
    const request=epoch.current,cur=active.current,session=pickerSession.current,serial=++referenceRequest.current;
    const current=()=>request===epoch.current&&session===pickerSession.current&&serial===referenceRequest.current&&active.current===cur&&mounted.current;
    setPicked(null);setPickedDoc(null);setDocumentFailed(false);setDocumentBusy(true);
    try{
      if(!row)throw new Error("missing reference");
      const doc=await coreCommand<DocumentDto>("document_version",{document_id:id,version:row.version});
      if(!matchesDocument(row,doc))throw new Error("reference identity");
      if(current()){
        setPickedDoc(doc);
        setPicked({kind:"document",document_id:id,version:row.version,block_id:null});
      }
    }catch{
      if(current())setDocumentFailed(true);
    }finally{
      if(mounted.current&&session===pickerSession.current&&serial===referenceRequest.current)setDocumentBusy(false);
    }
  }
  async function searchKnowledge(){
    const request=epoch.current,session=pickerSession.current,serial=++searchRequest.current,submitted=query;
    const current=()=>request===epoch.current&&session===pickerSession.current&&serial===searchRequest.current&&mounted.current;
    setSearchBusy(true);setKnowledgeRead({state:"reading",query:submitted});setPicked(previous=>previous?.kind==="knowledge"?null:previous);
    try{
      const result=await coreCommand<SearchDto>("search",{q:submitted,active_only:false});
      if(!Array.isArray(result.items))throw new Error("search shape");
      if(current()){setKnowledgeRows(result.items);setKnowledgeRead({state:"read",query:submitted});}
    }catch{if(current()){setKnowledgeRead({state:"failed",query:submitted});note("本地检索失败；未显示虚构结果或空结果。",true);}}
    finally{if(current())setSearchBusy(false);}
  }
  function cancelPick(){pickerSession.current++;sourceChoicesRequest.current++;referenceRequest.current++;searchRequest.current++;setSourceChoicesState("idle");setTarget(null);setPicked(null);setPickedDoc(null);setMaterialNote("");setDocumentBusy(false);setSearchBusy(false);}
  function addPicked(){if(!target||!picked||pickerBusy)return;if(picked.kind==="source"&&(sourceChoicesState!=="read"||!sources.some(src=>src.source_id===picked.source_id&&src.sha256===picked.sha256))){note("所选原件身份未核对；请重新读取来源列表。",true);return;}const next=structuredClone(b.value);if(target.kind==="material")next.materials.push({id:crypto.randomUUID(),note:materialNote,reference:picked});else if(target.kind==="conclusion"){const item=next.conclusions.find(v=>v.id===target.id);if(item)item[target.field].push(picked);}else{const item=next[target.kind].find(v=>v.id===target.id);if(item)item.references.push(picked);}if(!parseResearch(next)){note("研究条目或引用超过保存限制；临时选择保留。",true);return;}edit(next);cancelPick();}
  function keepUnboundMaterial(){if(!target||target.kind!=="material")return;const next=structuredClone(b.value);next.unresolved.push({id:crypto.randomUUID(),text:materialNote,references:[]});if(!parseResearch(next)){note("待整理材料说明超过限制，原输入保留。",true);return;}edit(next);cancelPick();note("说明已保留为未决草稿；未伪造材料来源。");}
  async function readSource(ref:Extract<ResearchReference,{kind:"source"}>,materialId?:string,pdfPage?:number,odsCell?:OdsCell,textLocation?:TextLocation,focusOrigin=document.activeElement){
    const request=epoch.current,serial=++sourceRequest.current,owner=active.current;
    const current=()=>mounted.current&&request===epoch.current&&serial===sourceRequest.current&&owner===active.current;
    const failureKey=JSON.stringify([sourcePinKey(ref),pdfPage??null,odsCell??null,
      textLocation?[textLocation.start,textLocation.end,textLocation.quote]:null]);
    const retry=sourceFailureRecords.current.get(failureKey);
    setDrawnPdf(undefined);
    relatedOutlet?.onPreview?.(focusOrigin instanceof HTMLElement?focusOrigin:undefined);setPinnedRead(null);pinnedOpener.current=null;setSourceRead(null);
    try {
      const {original,raw,hash}=await verifiedOriginal(ref);
      if(!current())return;
      if(pdfPage!==undefined&&original.media_type!=="application/pdf")throw new Error("PDF original identity");
      if(odsCell&&original.media_type!==ODS_MEDIA)throw new Error("ODS original identity");
      // Research stores an exact original byte span, distinct from the
      // processed subtitle timeline and its conversion attempt.
      const decoded = original.media_type === "application/x-subrip" ? readSubRip(raw) : undefined;
      const text = decoded && "text" in decoded ? decoded.text :
        original.media_type.startsWith("text/") ? new TextDecoder().decode(raw) : undefined;
      if(textLocation && text===undefined)throw new Error("text original identity");
      const verifiedCell=odsCell?await readOdsWindow(ref.source_id,odsCell):undefined;
      const marked=textLocation?markedText(raw,textLocation):undefined;
      if(!current())return;
      setPdfPreviewPage(pdfPage??1);
      setSourceRead({ref,odsCell:verifiedCell,name:original.name,sha256:hash,length:raw.length,raw,fixedPdfPage:pdfPage,materialId,owner,focusOrigin,marked,onDisplay:textLocation?.onDisplay,
        mediaType:original.media_type,text,textError:decoded && "error" in decoded ? decoded.error : undefined});
      if(retry&&retry.owner===owner&&retry.epoch===request&&retry.serial<serial&&sourceFailureRecords.current.get(failureKey)===retry){
        sourceFailureRecords.current.delete(failureKey);publishSourceFailures();
        // Never replace a newer save, citation or unrelated source notice.
        // The earlier diagnostic observation remains independent and intact.
        if(messageRevision.current===retry.noticeRevision)note("原件已重新读取并核对指纹；仍需人工核对内容。");
      }
    } catch {
      if(!current())return;
      note(textLocation?"原件内容与引文位置不符，未跳转到其他位置。":"原件读取或内容指纹核对失败，未显示未经核对的内容。",true);
      sourceFailureRecords.current.set(failureKey,{ref,owner,epoch:request,serial,noticeRevision:messageRevision.current});
      publishSourceFailures();
    }
  }
  async function exportSaved(){if(!b.base||saving.current)return;const base=b.base;saving.current=true;setBusy(true);publish();try{const result=await coreCommand<DocumentExportDto>("document_export",{document_id:base.document_id,format:"markdown"});if(result.document_id!==base.document_id||result.version!==base.version)throw new Error("export version");const artifact={schema:"archeaxis.authored-research-snapshot/v1",document:base,projection:result,role:"authored_not_verified"};const url=URL.createObjectURL(new Blob([JSON.stringify(artifact,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download=`research-${base.document_id}-v${base.version}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),0);note("已导出保存版本与引用；未保存草稿不在此快照，未打包原件或传给外部检索。");}catch{note("导出失败或版本已变化；没有报告导出成功。",true);}finally{saving.current=false;if(mounted.current){setBusy(false);publish();}}}
  function openPinned(ref:ResearchReference, opener?:HTMLElement) {
    sourceRequest.current++;
    setSourceRead(null);
    // Reopening the same pin keeps its loaded reader. The command still
    // needs to bring the preview back into view above the material list.
    if (originalScroll.current) originalScroll.current.scrollTop=0;
    if (opener) pinnedOpener.current = opener;
    relatedOutlet?.onPreview?.(opener);
    setPinnedRead(structuredClone(ref));
  }
  function closePinned() {
    setPinnedRead(null);
    focusVisibleTarget(pinnedOpener.current, researchRegion.current);
    pinnedOpener.current = null;
  }
  function navigateRef(ref:ResearchReference,opener?:HTMLElement){if(pending.current){note("先完成或取消引用选择，当前输入保留。",true);return;}if(startAtTopics||relatedOutlet?.onPreview){openPinned(ref,opener??(document.activeElement instanceof HTMLElement?document.activeElement:undefined));return;}if(onOpenReference){onOpenReference(structuredClone(ref));return;}if(ref.kind==="source"){void readSource(ref,undefined,undefined,undefined,undefined,opener??document.activeElement);return;}if(b.dirty||b.attempt){note("当前研究未保存；请先保存或保留草稿再打开引用。",true);return;}if(ref.kind==="document")onOpenDocument?.(ref.document_id,ref.version,ref.block_id??undefined);}
  async function organizeSource(ref:FixedSource, conclusionId?:string){
    if(!onReadSource||readonly||sourceNavigationBusy||busy||saving.current||pending.current||b.attempt||b.dirty||!b.base)return;
    const base=b.base;
    const origin=conclusionId?parseResearchOrigin({document_id:base.document_id,version:base.version,content_sha256:base.content_sha256,conclusion_id:conclusionId}):undefined;
    if(conclusionId&&!origin){note("研究结论的固定版本未能核对；请重新读取已保存的研究。",true);return;}
    const request=epoch.current,key=active.current,serial=b.serial,version=b.base.version,generation=historyGeneration.current,ticket=++sourceNavigation.current;
    setSourceNavigationBusy(true);
    try{
      const result=await coreCommand<SourceDto>("source_get",{source_id:ref.source_id});
      if(!mounted.current||ticket!==sourceNavigation.current||request!==epoch.current||key!==active.current||generation!==historyGeneration.current)return;
      const current=buffers.current.get(key)!;
      if(current.serial!==serial||current.base?.version!==version||current.base.content_sha256!==base.content_sha256||current.dirty||current.attempt||saving.current||pending.current){note("研究内容已变化；请先保存当前草稿，再在阅读页整理。",true);return;}
      const source=verifiedSource(result,ref.source_id,ref.sha256);
      if(onReadSource({source_id:source.source_id,source_revision:source.source_revision,sha256:source.sha256,...(origin?{research_origin:origin}:{})})===false)note("页面切换已取消；研究草稿和原材料保持不变。");
    }catch{if(mounted.current&&ticket===sourceNavigation.current&&request===epoch.current&&key===active.current)note("材料来源读取或版本核对失败；未切换到其他原件。请保留研究后重试。",true);}
    finally{if(mounted.current&&ticket===sourceNavigation.current)setSourceNavigationBusy(false);}
  }
  async function captureMaterial(anchor:AnchorDto,projectedQuote?:string){
    const read=sourceRead,request=epoch.current,sourceSerial=sourceRequest.current;
    if(!read?.materialId||read.materialId!==selectedMaterialId||read.ref.kind!=="source"||read.owner!==active.current||saving.current||b.attempt||history||unsupported)return;
    try{
      const position=JSON.parse(anchor.position),start=position.start,end=position.end;
      if(anchor.source_id!==read.ref.source_id||anchor.source_revision!==read.sha256||anchor.location_status!=="located")throw new Error("capture identity");
      let selected:Uint8Array,quote:string;
      if(projectedQuote!==undefined && ((read.mediaType==="application/pdf" && pdfPageFromPosition(anchor.position)!==undefined)
        || (read.mediaType===ODS_MEDIA && odsCellFromPosition(anchor.position,projectedQuote)))){
        quote=projectedQuote;
        selected=new TextEncoder().encode(quote);
      } else {
        if(position.type!=="text"||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>read.raw.length)throw new Error("capture span");
        selected=read.raw.slice(start,end);
        quote=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(selected);
      }
      const quoteSha=await sha256(selected),positionSha=await sha256(new TextEncoder().encode(anchor.position));
      if(position.checksum!==quoteSha||quote.length===0||selected.length>16384)throw new Error("capture checksum");
      if(request!==epoch.current||sourceSerial!==sourceRequest.current||read.owner!==active.current||!mounted.current)return;
      const current=buffers.current.get(active.current)!;
      if(current.attempt||saving.current)return;
      const item=current.value.materials.find(m=>m.id===read.materialId);
      if(!item||!same(item.reference,read.ref))throw new Error("capture target changed");
      const captured:ResearchCitation={schema:"archeaxis.research-citation/v1",anchor_id:anchor.anchor_id,source_sha256:read.sha256,anchor_position_sha256:positionSha,quote,quote_sha256:quoteSha,read_snapshot_sha256:read.sha256};
      if(item.citation && (replaceFor!==read || item.citation.anchor_id!==previewTarget?.citation?.anchor_id))return;
      sourceRequest.current++;
      setUndoExcerpt(item.citation?{owner:read.owner,id:item.id,previous:item.citation,next:captured.anchor_id}:null);
      setReplaceFor(null);
      edit({...current.value,materials:current.value.materials.map(m=>m.id===item.id?{...m,citation:captured}:m)});
      note("原件引文快照已放入草稿；保存后随研究版本保留，不代表内容已证实。");
    }catch{if(request===epoch.current&&sourceSerial===sourceRequest.current&&read.owner===active.current&&mounted.current)note("引文快照未确认；材料说明和原输入保留。",true);}
  }
  async function replayCitation(captured:ResearchCitation,ref:ResearchReference,openOriginal=false,focusOrigin=document.activeElement){
    if(ref.kind!=="source")return;
    const sourceSerial=openOriginal?++sourceRequest.current:sourceRequest.current;
    if(openOriginal)setSourceRead(null);
    const request=epoch.current,generation=historyGeneration.current,serial=++citationRequest.current,key=JSON.stringify([ref,captured]);
    const current=()=>request===epoch.current&&generation===historyGeneration.current&&serial===citationRequest.current&&mounted.current;
    // Only a notice still owned by this citation may be cleared on selection.
    // A later save/read failure is a different operation and must remain visible.
    const citationNote=(text:string,failed=false)=>{note(text,failed);citationNoticeRevision.current=messageRevision.current;};
    citationNote("正在核验所选引文的位置…");const notice=messageRevision.current;
    setCitationRead({key,epoch:request,generation,state:"reading",observed_at:new Date().toISOString()});
    let result:AnchorResolutionDto|undefined;
    try{
      result=await coreCommand<AnchorResolutionDto>("anchor_resolve",{source_id:ref.source_id,anchor_id:captured.anchor_id});
      if(!current())return;
      const location=await verifyLocation(ref,captured,result);
      if(!current())return;
      const pdfPage=result.status==="CURRENT"?pdfPageFromPosition(location):undefined;
      const odsCell=result.status==="CURRENT"?odsCellFromPosition(location,captured.quote):undefined;
      let textLocation:TextLocation|undefined;
      if(result.status==="CURRENT"&&(openOriginal||odsCell||pdfPage!==undefined)){
        const position=await verifyQuote(ref,captured,result);
        if(position.type==="text")textLocation={start:position.start,end:position.end,quote:captured.quote,
          onDisplay(shown){
            if (!current() || sourceSerial+1!==sourceRequest.current) return;
            if (!shown) setCitationRead(old=>old?.key===key?{...old,state:"failed"}:old);
            if (messageRevision.current===notice) citationNote(shown
              ? "已核对原件指纹。请在预览中核对引文。" : "原件已打开，但未能显示指定位置。",!shown);
          }};
        if(!textLocation&&!odsCell&&pdfPage===undefined)throw new Error("unsupported location");
      }
      if(!current())return;
      setCitationRead({key,epoch:request,generation,state:"read",result,pdfPage,odsCell,observed_at:new Date().toISOString()});
      if(openOriginal&&result.status==="CURRENT"){
        if(sourceSerial!==sourceRequest.current)return;
        await readSource(ref,undefined,pdfPage,odsCell,textLocation,focusOrigin);
        if(!textLocation&&current()&&messageRevision.current===notice&&sourceSerial+1===sourceRequest.current)citationNote("已核对原件指纹。请在预览中核对引文。");
      }else if(messageRevision.current===notice)citationNote(citationStatusText[result.status],result.status!=="CURRENT");
    }catch{if(current()){
      setCitationRead({key,epoch:request,generation,state:"failed",result,observed_at:new Date().toISOString()});
      if(messageRevision.current===notice)citationNote("引文当前定位未确认；历史快照仍保留。",true);
    }}
  }
  function showCitation(captured:ResearchCitation|undefined,ref:ResearchReference,materialId?:string){
    if(!captured)return null;
    const observation=citationRead?.key===JSON.stringify([ref,captured])&&citationRead.epoch===epoch.current&&citationRead.generation===historyGeneration.current?citationRead:null;
    const pdfPage=observation?.pdfPage,odsCell=observation?.odsCell;
    return <aside className="research-citation" data-context-surface="research"
      data-context-identity={JSON.stringify([ref,materialId,captured.anchor_id,captured.anchor_position_sha256])} aria-label="已保存版本的引文快照"><blockquote style={{whiteSpace:"pre-wrap"}}>{captured.quote}</blockquote>{!observation?<p>引文保留所选原件版本与位置；当前定位有效性需重新核验。</p>:null}
      {observation?<p>{observation.state==="reading"?"正在核验当前引文定位…":`最近一次定位核验：${observation.state==="read"&&observation.result?citationStatusText[observation.result.status]:"定位尚未确认，历史快照仍保留。"}`}</p>:null}
      <div className="research-reference-actions"><RawReceiptButton iconOnly label="研究引文原始记录" payload={{reference:ref,citation:captured}} category="data"/>
        <button type="button" data-context-command="verify" disabled={ref.kind!=="source"||observation?.state==="reading"} onClick={()=>void replayCitation(captured,ref)}>重新核验引文定位</button>
        {ref.kind==="source"&&pdfPage!==undefined?<button type="button" data-context-command="source" onClick={event=>void readSource(ref,undefined,pdfPage,undefined,undefined,event.currentTarget)}>打开 PDF 第 {pdfPage} 页</button>:null}
        {ref.kind==="source"&&odsCell?<button type="button" data-context-command="source" onClick={event=>void readSource(ref,materialId,undefined,odsCell,undefined,event.currentTarget)}>打开原件单元格 {sheetAddress(odsCell.path)}</button>:null}
        {observation&&observation.state!=="reading"?<RawReceiptButton iconOnly label="引文定位核验记录" payload={{reference:ref,citation:captured,result:observation.result??null,observed_at:observation.observed_at,outcome:observation.state}} category="data"/>:null}
      </div></aside>;
  }
  function showRefs(refs:ResearchReference[],remove?:(index:number)=>void){return <ul className="research-reference-list">{refs.map((ref,i)=><li data-context-surface="research" data-context-identity={JSON.stringify(ref)} key={`${JSON.stringify(ref)}-${i}`}><span className="research-reference-name">{refName(ref)}</span><RawReceiptButton iconOnly label={`研究引用 ${i+1} 的原始身份`} payload={ref} category="data"/>{ref.kind!=="knowledge"||onOpenReference?<button type="button" data-context-command={ref.kind==="source"?"source":"read"} onClick={event=>navigateRef(ref,event.currentTarget)}>{ref.kind==="source"?"读取校验原件":ref.kind==="knowledge"?"打开不变知识版本":"打开固定版本"}</button>:<span>作者引用；不表示知识已接受或AI资格</span>}{ref.kind==="knowledge"?<KnowledgeCurrentnessNotice knowledgeId={ref.knowledge_id} onOpenReference={onOpenReference}/>:null}{remove?<button type="button" onClick={()=>remove(i)} aria-label={`删除引用 ${i+1}`}>删除引用</button>:null}</li>)}</ul>;}
  const readonly=!!history||!!unsupported||!documentLease.canWrite;const shown=history??unsupported;const shownValue=shown?decode(shown):null;
  const currentMaterialsById=new Map(b.value.materials.map(m=>[m.id,m]));
  const historyMaterialsById=new Map((shownValue?.materials??[]).map(m=>[m.id,m]));
  const displayMaterialNote=(material:ResearchValue["materials"][number])=>publicMaterialDisplayNote(material,currentMaterialsById);
  const shownIdentity=shown?JSON.stringify([shown.document_id,shown.version,shown.content_sha256]):null;
  useLayoutEffect(()=>{
    if(displayedHistory.current===shownIdentity)return;
    displayedHistory.current=shownIdentity;
    if(!shownIdentity||topics)return;
    // A new immutable history has its own local first screen. Do not carry
    // the former diff's scroll offset into it or alter either original pane,
    // the outer workspace, other documents, or a saved reading position.
    const stage=researchRegion.current?.querySelector<HTMLElement>(".research-stage-content");
    if(stage)stage.scrollTop=0;
    const origin=historyEntryOrigin.current;
    historyEntryOrigin.current=null;
    const focused=document.activeElement;
    if(!workspaceDialogOpen()&&(!focused?.isConnected||focused===origin||focused===document.body))
      stage?.parentElement?.querySelector<HTMLElement>(":scope > .tide-pane-heading")?.focus({preventScroll:true});
  },[shownIdentity,topics]);
  function keepPublicMaterial(selection:PublicResearchSelectionDto,identity:string):boolean|"already-present" {
    if(readonly||busy||b.attempt||pending.current||saving.current)return false;
    try {
      const next=appendPublicResearchSelection(b.value,selection,identity);
      if(next===b.value)return "already-present";
      if(!parseResearch(next))return false;
      edit(next);return true;
    } catch {return false;}
  }
  function keepPublicComparison(bindings:readonly EvidenceComparison[]):boolean {
    if(readonly||busy||b.attempt||pending.current||saving.current)return false;
    try{
      const cur=buffers.current.get(active.current)!;
      const attrs=object(cur.envelope.attrs)?cur.envelope.attrs:{};
      const next=appendEvidenceComparisons(cur.value,attrs.archeaxis_relations,bindings);
      if(!parseResearch(next.research))throw Error("comparison research bounds");
      cur.envelope={...cur.envelope,attrs:{...attrs,archeaxis_relations:next.relations}};
      edit(next.research);return true;
    }catch{note("比较条目或引用超限／身份冲突；原研究正文、属性与人工判断保留，未部分追加。",true);return false;}
  }
  const publicResearch=usePublicResearch(`${active.current}:${!!shown}`,keepPublicMaterial,keepPublicComparison);
  function keepPublicResearchNote(text:string):boolean {
    if(readonly||busy||b.attempt||pending.current){note("先完成引用选择或保存核对；公开检索准备仍留在本页。",true);return false;}
    const next={...b.value,unresolved:[...b.value.unresolved,{id:crypto.randomUUID(),text,references:[]}]};
    if(!parseResearch(next)){note("对照文字或未决条目超过保存限制；本页输入和原研究保留。",true);return false;}
    edit(next);return true;
  }
  const knowledgeCurrent=knowledgeRead.state==="read"&&knowledgeRead.query===query;
  const selectedMaterialId=materialSelection?.owner===active.current&&b.value.materials.some(m=>m.id===materialSelection.id)?materialSelection.id:b.value.materials[0]?.id;
  const conversationDocuments=b.value.materials.filter(item=>item.reference.kind==="document");
  const conversationReference=conversationDocuments.find(item=>item.id===conversationMaterial)?.reference;
  const conversationIdentity=JSON.stringify(conversationReference);
  useLayoutEffect(()=>{
    conversationRequest.current++;
    setConversationBinding(null);
  },[researchPane,conversationMaterial,conversationIdentity,shown]);

  async function bindConversation() {
    if(shown||conversationReference?.kind!=="document")return;
    const reference=conversationReference;
    const owner=active.current,readEpoch=epoch.current,ticket=++conversationRequest.current;
    const current=()=>mounted.current&&ticket===conversationRequest.current&&readEpoch===epoch.current
      &&owner===active.current&&same(buffers.current.get(owner)?.value.materials.find(item=>item.id===conversationMaterial)?.reference,reference);
    setConversationBinding({state:"reading"});
    try {
      const {document_id,version,block_id}=reference;
      const doc=await coreCommand<DocumentDto>("document_version",{document_id,version});
      if(!current())return;
      if(doc.document_id!==document_id||doc.version!==version||typeof doc.title!=="string"
        ||typeof doc.content_sha256!=="string"||!/^[a-f0-9]{64}$/.test(doc.content_sha256)
        ||(block_id&&(!Array.isArray(doc.blocks)||!doc.blocks.some(block=>block.block_id===block_id))))throw Error("fixed context");
      const text=block_id?doc.blocks.find(block=>block.block_id===block_id)?.text_projection:doc.text_projection;
      if(typeof text!=="string")throw Error("fixed context text");
      setConversationBinding({state:"ready",title:doc.title,text,documentSource:{source_id:doc.source_id,source_revision:doc.source_revision},material:{
        kind:"document",document_id,version,block_id:block_id??null,content_sha256:doc.content_sha256,
      }});
    } catch {
      if(current())setConversationBinding({state:"failed"});
    }
  }

  function closeResearchDisclosure(event:KeyboardEvent<HTMLDetailsElement>){
    if(event.key!=="Escape"||event.defaultPrevented||event.nativeEvent.isComposing||event.nativeEvent.keyCode===229||!event.currentTarget.open)return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.open=false;
    event.currentTarget.querySelector("summary")?.focus();
  }
  const freshOverview=researchPane==="overview"&&!b.base&&!b.dirty&&!b.attempt&&!shown;
  const draftState=readonly?"只读研究记录":b.attempt?"冻结保存待核对":b.dirty?"草稿有未保存修改":b.base?"已读取保存版本":"尚未保存";
  function focusResearchPane(pane:string){
    setResearchPane(pane);
    paneFocus.current = `[data-research-pane="${pane}"]`;
    if (researchPane !== pane) return;
    const element=researchRegion.current?.querySelector<HTMLElement>(`[data-research-pane="${pane}"]`);
    paneFocus.current = null;
    focusResearchTarget(element);
  }
  function researchChoice(pane:string,label:string,Icon:LucideIcon,detail?:string){
    return <button type="button" className="aaos-rail-item" aria-pressed={researchPane===pane}
      onClick={()=>focusResearchPane(pane)}>
      <Icon size={18} aria-hidden/><span className="aaos-rail-label">{label}
        {detail&&<>{" "}<span className="sr-only">· {detail}</span></>}
      </span>
    </button>;
  }
  function revealPublicSearch(){
    // Revealing the existing disclosure never submits a search or grants access.
    if(researchPane!=="overview"){
      paneFocus.current=".research-public-disclosure > summary";
      setResearchPane("overview");
      return;
    }
    const panel=researchRegion.current?.querySelector<HTMLDetailsElement>(".research-public-disclosure");
    if(panel){panel.open=true;focusResearchTarget(panel.querySelector("summary"));}
  }
  function changeSelection(id:string){
    if(id!==selectedMaterialId){
      // Retire both preview/capture and citation replay, even when the user
      // merely checked a location without opening the source file.
      sourceRequest.current++;citationRequest.current++;
      setCitationRead(null);setDrawnPdf(undefined);
      if(citationNoticeRevision.current===messageRevision.current)note("已选择新的材料，请按需重新核验引文。");
      citationNoticeRevision.current=null;
      setReplaceFor(null);
      setSourceRead(null);
      setPinnedRead(null);
      pinnedOpener.current=null;
    }
    setMaterialSelection({owner:active.current,id});
  }
  function selectMaterial(id:string){
    changeSelection(id);setResearchPane("evidence");
    paneFocus.current = `[data-research-material="${id}"]`;
    if (researchPane !== "evidence") return;
    const element=researchRegion.current?.querySelector<HTMLElement>(`[data-research-material="${id}"]`);
    paneFocus.current = null;
    focusResearchTarget(element);
  }
  const saved=b.base&&!shown?decode(b.base):null;
  const previewTarget=b.value.materials.find(m=>m.id===selectedMaterialId);
  const matchedPreview = Boolean(sourceRead?.materialId && previewTarget && sourceRead.materialId===previewTarget.id && same(previewTarget.reference,sourceRead.ref) && sourceRead.owner===active.current && !readonly && !b.attempt);
  const canCite = matchedPreview && (!previewTarget?.citation || replaceFor===sourceRead);
  const pinnedSheet=sourceRead?.priorSheet??sourceRead;
  const newerSheet=history && b.base && history.version<b.base.version && history.document_id===b.base.document_id &&
    pinnedSheet?.odsCell && pinnedSheet.materialId
      ? decode(b.base)?.materials.find(m=>m.id===pinnedSheet.materialId && m.reference.kind==="source"
        && m.citation && m.reference.sha256!==pinnedSheet.ref.sha256) : undefined;
  async function compareSheet() {
    const fixed=pinnedSheet,ref=newerSheet?.reference,citation=newerSheet?.citation;
    if(!fixed?.odsCell || fixed.comparing || ref?.kind!=="source" || !citation)return;
    const serial=++sourceRequest.current;
    const current=()=>mounted.current && serial===sourceRequest.current && fixed.owner===active.current;
    setSourceRead({...fixed,comparing:true});
    try {
      const anchor=await coreCommand<AnchorResolutionDto>("anchor_resolve",{source_id:ref.source_id,anchor_id:citation.anchor_id});
      if(!current())return;
      const location=await verifyLocation(ref,citation,anchor);
      await verifyQuote(ref,citation,anchor);
      const next=odsCellFromPosition(location,citation.quote);
      if(!next || next.path!==fixed.odsCell.path)throw new Error("different cell");
      if(!current())return;
      const {original,raw,hash}=await verifiedOriginal(ref);
      if(original.media_type!==ODS_MEDIA)throw new Error("different format");
      if(!current())return;
      const odsCell=await readOdsWindow(ref.source_id,next);
      if(!current())return;
      setSourceRead({ref,odsCell,name:original.name,mediaType:original.media_type,sha256:hash,
        raw,length:raw.length,priorSheet:fixed,owner:fixed.owner,focusOrigin:fixed.focusOrigin});
    } catch {
      if(!current())return;
      setSourceRead(fixed);
      note("新版未能核对到同一工作表和单元格。已保留原引文。",true);
    }
  }
  function restoreSheet(){
    if(!sourceRead?.priorSheet)return;
    sourceRequest.current++;
    setSourceRead(sourceRead.priorSheet);
  }
  function closeOriginal(){
    if(!sourceRead)return;
    sourceRequest.current++;
    setSourceRead(null);
    focusVisibleTarget(sourceRead.focusOrigin instanceof HTMLElement?sourceRead.focusOrigin:null,researchRegion.current);
  }
  const pdfPageDrawn=!!sourceRead && drawnPdf?.bytes===sourceRead.raw && drawnPdf.page===pdfPreviewPage;
  const fixedPdfPageVisible=pdfPageDrawn && (sourceRead?.fixedPdfPage===undefined || sourceRead.fixedPdfPage===pdfPreviewPage);
  const comparisonName=sourceRead&&saved&&researchPane==="overview"?comparisonCaption(saved,sourceRead.ref,sourceRead.name):null;
  const previewIdentity=sourceRead?(comparisonName&&comparisonName!==sourceRead.name?comparisonName:referenceSourceName(sourceRead.ref,sourceRead.name)):null;
  const sourcePreview = sourceRead ? (
    <section ref={originalRegion} className="research-original-view" tabIndex={-1} data-research-pane="original" aria-label="已读取并核对指纹的原件">
      {!sourceRead.odsCell&&<header><h4 title={sourceRead.name}>{matchedPreview?"材料 "+(b.value.materials.findIndex(m=>m.id===selectedMaterialId)+1)+" · ":""}
        {previewIdentity}</h4><button type="button" onClick={closeOriginal} aria-label="关闭原件预览">关闭</button></header>}
      {matchedPreview && !canCite && <button type="button" disabled={busy} onClick={()=>setReplaceFor(sourceRead)}>替换材料 {b.value.materials.findIndex(m=>m.id===selectedMaterialId)+1} 的摘录</button>}
      {canCite && previewTarget?.citation && <p>引用新选区后将替换这条摘录。<button type="button" onClick={()=>{sourceRequest.current++;setReplaceFor(null);}}>取消替换</button></p>}
      <div className="research-original-proof"><p style={{minWidth:0,overflowWrap:"anywhere"}}>{sourceRead.odsCell&&<><strong title={sourceRead.name}>{previewIdentity}</strong> · </>}已打开原件，文件与固定版本一致。内容由你判断。</p>
      <RawReceiptButton iconOnly label="研究原件读取记录" payload={{reference:sourceRead.ref,name:sourceRead.name,sha256:sourceRead.sha256,byte_length:sourceRead.length}} category="data"/>
      {sourceRead.odsCell&&<button type="button" className="study-link" onClick={closeOriginal} aria-label="关闭原件预览">关闭</button>}</div>
      {sourceRead.mediaType==="application/pdf" ? <>
        {sourceRead.fixedPdfPage!==undefined && <p role="status">{fixedPdfPageVisible
          ? `已显示固定引文第 ${sourceRead.fixedPdfPage} 页；页面显示不等于人工核对文字。`
          : `当前未显示固定引文第 ${sourceRead.fixedPdfPage} 页。`}</p>}
        {canCite?<StructuredMaterialCitation key={sourceRead.ref.source_id} sourceId={sourceRead.ref.source_id} revision={sourceRead.sha256} onAnchor={(anchor,quote)=>void captureMaterial(anchor,quote)}/>:null}
        <Suspense fallback={<p role="status">正在加载 PDF 阅读器…</p>}><PdfReader bytes={sourceRead.raw} page={pdfPreviewPage} onPageChange={changePdfPage} onRendered={onPdfRendered}/></Suspense>
      </> : sourceRead.mediaType===ODS_MEDIA ? (
        sourceRead.odsCell?<ResearchSheet cell={sourceRead.odsCell} version={sourceRead.priorSheet?b.base?.version:history?.version} comparing={!!sourceRead.priorSheet}/>
        : canCite?<StructuredMaterialCitation ods key={sourceRead.ref.source_id} sourceId={sourceRead.ref.source_id} revision={sourceRead.sha256} onAnchor={(anchor,quote)=>void captureMaterial(anchor,quote)}/>
        : <p>已保留原件。核验引文定位后可打开对应单元格。</p>
      ) : sourceRead.textError ? <p role="alert">{sourceRead.textError}</p> : sourceRead.text!==undefined ? (
        canCite ? <>{sourceRead.mediaType==="application/x-subrip" && <p>选中字幕原文可保存文字位置。需要一并保留时间时，请连同时码一起选中。</p>}<ReuseExcerpt key={sourceRead.materialId} read={sourceRead} onChoose={anchor=>void captureMaterial(anchor)}/>
             <OriginalTextCitation sourceId={sourceRead.ref.source_id} revision={sourceRead.sha256} bytes={sourceRead.raw} onAnchor={anchor=>void captureMaterial(anchor)}/></>
          : <p style={{whiteSpace:"pre-wrap"}}>{sourceRead.marked?<>{sourceRead.marked[0]}<mark tabIndex={-1} aria-label={sourceRead.onDisplay?undefined:"已定位的原文引文"}>{sourceRead.marked[1]}</mark>{sourceRead.marked[2]}</>:sourceRead.text}</p>
      ) : <p>已保留原件。</p>}
    </section>
  ) : null;
  const currentMaterial = b.value.materials.find(item => item.id === selectedMaterialId);
  const presentedMaterialKind = pinnedRead?.kind ?? (sourceRead ? "source" : !shown ? currentMaterial?.reference.kind : undefined);
  const materialHeading = presentedMaterialKind==="source"?"固定原件":presentedMaterialKind==="document"?"固定文档":presentedMaterialKind==="knowledge"?"固定知识":"固定材料";
  const noMaterial=!b.value.materials.length&&!sourceRead&&!pinnedRead;
  const [MaterialIcon,materialTitle,materialHint]=materialPrompts[researchPane]??materialPrompts.overview;
  const addMaterial=<button type="button" disabled={readonly||busy||!!b.attempt} onClick={()=>void beginPick({kind:"material"})}>
    <Plus size={16} aria-hidden/>资料与证据
  </button>;
  const relatedMaterials = <aside className="research-related-materials" data-business-glass-frame={relatedOutlet?undefined:"peer"} aria-label="相关资料"
    onKeyDown={event=>{
      // A React portal bubbles to the editor, bypassing the shell drawer's key handler.
      if(event.key!=="Escape" || event.defaultPrevented || event.repeat || event.nativeEvent.isComposing ||
        event.nativeEvent.keyCode===229 || workspaceDialogOpen())return;
      if(!sourceRead && !pinnedRead && !relatedOutlet?.onDismiss)return;
      event.preventDefault();
      if(pinnedRead)closePinned();
      else if(sourceRead?.priorSheet){restoreSheet();return;}
      else if(sourceRead)closeOriginal();
      relatedOutlet?.onDismiss?.();
    }}>
      {!relatedOutlet&&<OpticalLayer role="pane"/>}
      <div className="tide-pane-title">
        <h3 className="tide-pane-heading">{materialHeading}</h3>
        {sourceRead?.odsCell&&<span title={sourceRead.name+" · "+sourceRead.sha256}>{sourceRead.name}</span>}
      </div>
      {!shown&&currentMaterial?<div className="tide-pinned-toolbar" aria-label="固定资料入口">
        <div>
          <span className="study-chip" data-fixed="true">{currentMaterial.reference.kind==="document"?`固定材料 V${currentMaterial.reference.version}`:currentMaterial.citation?"固定引文":"固定来源"}</span>
          <p className="research-fixed-source-name" data-source-name-pending={sourceNamePending(currentMaterial.reference)||undefined} title={refName(currentMaterial.reference)}>{refName(currentMaterial.reference)}</p>
        </div>
        <button type="button" onClick={event=>openPinned(currentMaterial.reference,event.currentTarget)}>
          {currentMaterial.reference.kind==="source"?"在此预览固定原件":"打开固定引用"}
        </button>
      </div>:null}
      <div ref={originalScroll} className="tide-original-scroll" role="region" aria-label="固定原件内容" tabIndex={0}>
      {pinnedRead?<PinnedReferencePanel reference={pinnedRead} onClose={closePinned} onOpenReference={openPinned} embedded/>:sourcePreview}
      {shown?(sourceRead?.odsCell?null:<>
        <p>只读 · 版本 {shown.version}</p>
        {!sourceRead&&!pinnedRead&&!!shownValue?.materials.length&&<p className="sideglass-object-guidance">选择左侧材料的打开入口，查看对应的只读内容。</p>}
      </>):<>
      {!sourceRead&&!pinnedRead&&currentMaterial?.reference.kind==="source" && currentMaterial.citation && <div className="tide-fixed">
        <EvidenceExcerpt key={currentMaterial.id} number={b.value.materials.indexOf(currentMaterial)+1}
          text={currentMaterial.citation.quote} quoted/>
        <button type="button" className="study-link" onClick={event=>void replayCitation(currentMaterial.citation!,currentMaterial.reference,true,event.currentTarget)}>展开原引文</button>
      </div>}
      {!sourceRead&&!pinnedRead&&currentMaterial?.reference.kind==="source"&&!currentMaterial.citation&&<p className="sideglass-object-guidance">尚未固定原文摘录；可预览原件，按需明确选择摘录位置。</p>}
      <header>
        <h3>相关资料 ({b.value.materials.length})</h3>
        {(b.dirty||b.attempt||readonly)?<span>{draftState}</span>:b.base?<span>研究基准 V{b.base.version}</span>:null}
      </header>
      {currentMaterial?<section className="research-pinned-material" aria-label="选中的固定资料">
                {currentMaterial.reference.kind==="source" && !matchedPreview && researchPane!=="evidence" && <button type="button"
          disabled={readonly||busy||!!b.attempt}
          onClick={event=>{if(currentMaterial.reference.kind==="source")void readSource(currentMaterial.reference,currentMaterial.id,undefined,undefined,undefined,event.currentTarget);}}>
          {currentMaterial.citation?"查看或替换摘录":"从原件摘录"}
        </button>}
        {currentMaterial.citation && researchPane!=="evidence" && (sourceRead||pinnedRead||currentMaterial.reference.kind!=="source") &&
          <EvidenceExcerpt key={currentMaterial.id} number={b.value.materials.indexOf(currentMaterial)+1} text={currentMaterial.citation.quote} quoted/>}
      </section>:null}
      {b.value.materials.length?<ul>{b.value.materials.map((m,i)=><li key={m.id} data-selected={selectedMaterialId===m.id}><button type="button" aria-pressed={selectedMaterialId===m.id} onClick={()=>{selectMaterial(m.id);relatedOutlet?.onLocate();}} aria-label={`定位相关材料 ${i+1}`}><span className="research-related-label">材料 {i+1}{selectedMaterialId===m.id?" · 当前选中":""}</span><strong className="research-related-note">{displayMaterialNote(m)||"尚未填写材料说明"}</strong><span className="research-related-source" data-source-name-pending={sourceNamePending(m.reference)||undefined}>{refName(m.reference)}</span><span className="research-related-location">{m.citation?"已固定引文快照；有效性需回读核对":"尚无摘录定位"}</span></button></li>)}</ul> : noMaterial ? <div className="research-source-start">
        <MaterialIcon size={26} aria-hidden/>
        <strong>{materialTitle}</strong>
        <p>{materialHint}</p>
        {researchPane!=="evidence"&&addMaterial}
      </div> : null}
      </>}
      </div>
      {history && newerSheet && b.base && sourceRead && <div className="research-related-context">
        <button type="button" onClick={closeOriginal}>关闭原引文</button>
        <button type="button" className="study-compare" aria-disabled={sourceRead.comparing||undefined}
          onClick={sourceRead.priorSheet?restoreSheet:compareSheet}>
          {sourceRead.priorSheet?"回到研究 V"+history.version:sourceRead.comparing?"正在核对…":"对比研究 V"+b.base.version}
        </button>
      </div>}
      {!shown&&<div className="research-related-context">
        <button type="button" onClick={()=>{focusResearchPane("conclusions");relatedOutlet?.onLocate();}}>查看结论与引用依据</button>
        {!noMaterial&&researchPane!=="evidence"&&addMaterial}
      </div>}
    </aside>;
  const comparing=researchPane==="overview" && !!saved?.materials.some(m=>m.reference.kind==="source");
  const questionChanged=b.dirty && b.value.question!==saved?.question;
  // The active question is context, not another input. Preserve the exact
  // original in its existing editor and identify whether the value is saved.
  const questionBasis=saved&&b.value.question===saved.question&&b.base
    ? `固定版本 V${b.base.version}` : b.attempt?"待核对的草稿":"未保存问题草稿";
  const questionText=b.value.question.trim();
  const questionWords=Array.from(questionText.replace(/\s+/gu," "));
  const questionExcerpt=questionWords.length>92;
  // This is a literal lead, not an AI or inferred summary. Prefer a complete
  // opening sentence (or line) over an arbitrary cut through later evidence.
  const questionLine=(questionText.split(/[\r\n]+/u)[0]??"").replace(/\s+/gu," ").trim();
  const questionLead=questionLine.match(/^.*?(?:[。！？!?；;]|\.(?=\s|$))/u)?.[0]??questionLine;
  const questionPreview=questionExcerpt
    ? questionLead&&Array.from(questionLead).length<=92?questionLead:questionWords.slice(0,92).join("")+"…"
    : questionWords.join("");
  function undoQuestionEdit(){
    if(!saved || readonly || busy || b.attempt || pending.current)return;
    const question=questionChanged?saved.question:b.undoQuestion;
    if(question===undefined)return;
    // Only change the question. Restoring a published version always needs another explicit save.
    edit({...b.value,question});
    const current=buffers.current.get(active.current)!;
    if(current.value.question!==question)return;
    if(current.base && same(current.value,saved) && same(current.envelope,current.base.editor_json)){
      current.dirty=false;
      publish();
    }
    note(questionChanged?"已撤销研究问题的修改，其他内容保留。":"已将修订前的问题放回草稿。确认修订后将另存新版。");
  }
  const previewed=sourceRead && (sourceRead.text!==undefined || sourceRead.odsCell || fixedPdfPageVisible) &&
    (!relatedOutlet || relatedOutlet.host || !relatedOutlet.onPreview) ? sourceRead.ref : undefined;
  const summaries=rows.filter(item=>item.research_summary?.schema==="archeaxis.research/v1");
  const first=summaries[0];
  const hasDraft=b.dirty||!!b.attempt;
  function enterStudy(id?:string) {
    if (pending.current || busy) return;
    setTopics(false);
    setResearchPane("overview");
    if (id && (id!==active.current || !hasDraft)) requestOpen(id);
    else if (!id && (hasDraft || b.base)) requestOpen("__new");
  }
  const openResearchDocuments = () => {
    if (pending.current || busy) return;
    // Opening the local chooser is not a request to reopen a saved row.
    // A new draft has no server ID, and the active version must stay pinned.
    setTopics(false);
    setResearchPane("log");
    requestAnimationFrame(() => {
      if (documentTools.current) {
        documentTools.current.open = true;
        focusResearchTarget(documentTools.current.querySelector("summary"));
      }
    });
  };
  const topicsEmpty = topicListSnapshot===rows.length && !first && !loading && !cursor && !error && (!hasDraft || (startingQuestion && !b.base));
  const canStartHere=topicsEmpty&&!b.base;
  // Only a complete, confirmed short directory can shrink; a filtered research
  // projection is not proof of how many saved documents exist.
  const compactTopics=!b.base&&!hasDraft&&!busy&&!pending.current&&!loading&&!error&&!cursor&&
    topicListSnapshot===rows.length&&rows.length<=3;
  if (topics) return <section className="stitch-research-space tide-study" aria-label="研究专题内容">
    {relatedOutlet?.host&&createPortal(
      <div className="reference-start" role="status">
        <BookMarked size={22} aria-hidden/>
        <div><strong>先打开一个研究问题</strong>
          <p>在研究库新建问题或打开已有研究，再从“文献与证据”选择材料。这里会显示对应的原件和引用。</p>
        </div>
      </div>,relatedOutlet.host)}
    <SecondaryRail className="tide-section-rail" title="研究导航" label="研究库导航"
      items={[
        {key:"topics", label:"专题研究", icon:Files, current:true, onSelect:()=>researchHeading.current?.focus()},
        {key:"documents", label:"研究文档与版本", icon:History, onSelect:openResearchDocuments},
      ]}/>
    <div className="tide-study-wrap" ref={researchRegion} tabIndex={-1} data-section="research">
      <GlassSurface as="section" material="pane" lens={false} className="sideglass-stage-body sideglass-research-library" data-empty-topics={topicsEmpty||undefined} data-compact-directory={compactTopics?"true":undefined}>
      <PageHeader sideglassStage sideglassCompact="toolbar" eyebrow="研究库" title="专题研究" actions={parentReturn} headingRef={researchHeading} headingProps={{tabIndex:-1}} />
      {first||(hasDraft&&!canStartHere) ? <div className="tide-study-hero" data-context-surface="research"
        data-context-identity={JSON.stringify(hasDraft?[active.current,b.base?.version,b.serial]:[first?.document_id,first?.version])}>
        <div>
          <ContentMeta>{hasDraft?"本次草稿":"已保存的研究"}</ContentMeta>
          <h3>{hasDraft?b.title:first?.title||"新建研究专题"}</h3>
          {hasDraft&&<p>草稿保留在当前视图，可继续编辑。</p>}
          <div className="tide-study-actions">
            <Button variant="primary" data-context-command="resume" data-context-label={hasDraft?"继续研究草稿":"继续研究"} onClick={()=>enterStudy(hasDraft?active.current:first?.document_id)}>
              <Telescope size={17}/>{hasDraft?"继续研究草稿":first?.research_summary?.question_preview|| (first?"继续研究":"新建研究问题")}
            </Button>
            <Button variant="secondary" data-context-command="create" onClick={()=>enterStudy()}><Plus size={16}/>新建研究问题</Button>
          </div>
        </div>
      </div> : <EmptyState compact icon={Compass} title="从一个研究问题开始" description={topicsEmpty ? "当前列表还没有研究摘要。可从文档与版本中打开已保存的研究。" : "从一个具体问题开始，添加资料与证据。"}
        action={<>
          {canStartHere&&<label className="research-question-start">
            <span>研究问题</span>
            <textarea rows={4} placeholder="想验证什么？可以先写下疑问，再补充材料。"
              value={b.value.question} disabled={readonly||busy||!!b.attempt}
              onChange={event=>{
                const question=event.target.value;
                setStartingQuestion(true);
                changeText(()=>({...b.value,question}),question);
              }}/>
          </label>}
          {canStartHere&&error&&<p role="alert">{message}</p>}
          <div className="tide-study-actions" data-context-surface="research" data-context-identity={JSON.stringify([active.current,b.serial])}>
            <Button variant="primary" data-context-command="create" disabled={busy} onClick={()=>enterStudy(canStartHere&&hasDraft?active.current:undefined)}><Plus size={16}/>新建研究问题</Button>
            <Button variant="secondary" data-context-command="history" disabled={busy} onClick={openResearchDocuments}><History size={16} aria-hidden/>打开研究文档与版本</Button>
          </div>
        </>}/>}

      {!topicsEmpty && <section className="tide-outcomes" aria-label="研究成果">
        <h3>研究成果</h3>
        {error?<StatusBanner tone="danger" title="文档列表读取失败。" action={<Button variant="secondary" disabled={loading} onClick={()=>void list(false)}>重试</Button>}/>:
          loading?<p role="status">正在读取专题…</p>:!summaries.length?<p>当前列表还没有研究摘要。可从文档与版本中打开已保存的研究。</p>:null}
        {summaries.map(item=><ContentSummaryRow key={item.document_id} className="tide-fact"
          primary={item.research_summary?.question_preview||documentDisplayTitle(item.title)}
          secondary={documentDisplayTitle(item.title)}
          meta={"V"+item.version} metaLabel={"版本 "+item.version} onOpen={()=>enterStudy(item.document_id)}/>)}
        {cursor&&<Button variant="secondary" disabled={loading} onClick={()=>void list(true)}>继续查找专题</Button>}
      </section>}
      </GlassSurface>
    </div>
  </section>;
  return <section className="stitch-research-space tide-study" aria-label="研究专题内容"><div className="research-editor tide-study-wrap" ref={researchRegion} tabIndex={-1} role="region" aria-label="研究编辑区" data-section="research" data-active-pane={researchPane} data-history-view={!!shown} data-fixed-preview-open={!!(sourceRead||pinnedRead)||undefined}>
    {!shown&&<SecondaryRail className="tide-section-rail" title="专题研究" label="研究内容导航">
      {researchChoice("overview","证据对照",Scale)}
      <RailBranch label="文献与证据" icon={Library} current={researchPane==="evidence"||researchPane==="conversation"}>
        <div className="aaos-rail-list">
          {researchChoice("evidence","文献与批注",BookMarked,"证据对比 ("+b.value.materials.length+")")}
          <button type="button" className="aaos-rail-item" onClick={revealPublicSearch}>
            <Search size={18} aria-hidden/><span className="aaos-rail-label">公开检索</span>
          </button>
          {researchChoice("conversation","研究对话",MessageSquare)}
        </div>
      </RailBranch>
      <RailBranch label="研究方案与方法" icon={ClipboardList} current={researchPane==="notes"||researchPane==="methods"}>
        <div className="aaos-rail-list">
          {researchChoice("notes","假设与论证",Notebook)}
          {researchChoice("methods","方法与数据分析",ChartNoAxesCombined)}
        </div>
      </RailBranch>
      {researchChoice("experiments","实验与仿真",FlaskConical)}
      <RailBranch label="结论与成果" icon={FileCheck2} current={["conclusions","log","export"].includes(researchPane)}>
        <div className="aaos-rail-list">
          {researchChoice("conclusions","记录判断",SquarePen,"结论 ("+b.value.conclusions.length+")")}
          {researchChoice("log","修订与成果",History)}
          {researchChoice("export","导出",FileOutput)}
        </div>
      </RailBranch>
    </SecondaryRail>}
    <div className="research-workspace-grid" data-related-external={relatedOutlet ? true : undefined}><div className="research-main-column" data-business-glass-frame="peer"
      role={shown?"complementary":undefined} aria-label={shown?"只读文档":undefined}><OpticalLayer role="pane"/>
      <header className="tide-study-nav" role={shown?"navigation":undefined} aria-label={shown?"历史研究导航":undefined}>
        <PageHeader sideglassStage sideglassCompact="toolbar" eyebrow="研究库"
          title={shown?"历史研究":documentDisplayTitle(b.title)||"研究草稿"}
          actions={<>{parentReturn}<button className="tide-back" type="button" disabled={busy||pending.current} onClick={()=>{
            epoch.current++;historyGeneration.current++;
            clearVersionPreview();setHistory(null);setUnsupported(null);setStartingQuestion(false);setTopics(true);void list(false);
          }}><ArrowLeft size={16}/>{shown?"返回研究库":"返回"}</button>
          {shown?<button type="button" className="tide-history-current" onClick={returnFromHistory}>返回当前研究草稿</button>:null}</>}
          headingRef={researchHeading} headingProps={{tabIndex:-1}} />
      </header>
      {shown && <h3 className="tide-pane-heading" tabIndex={-1}>{documentDisplayTitle(shown.title)} · 版本 {shown.version} · 只读</h3>}
      {!shown && <h3 className="tide-pane-heading">{entryWorkspaces.find(item=>item.pane===researchPane)?.title??({overview:"主张与证据",evidence:"文献与批注",conclusions:"判断与修订",log:"修订与成果",export:"导出研究摘录",conversation:"研究对话"} as Record<string,string>)[researchPane]}</h3>}
      {!shown&&researchPane!=="overview"&&<section className="tide-pinned-toolbar research-question-context" aria-label="当前研究问题">
        <div className="research-question-context-copy">
          <div className="research-question-context-heading"><strong>当前研究问题</strong><span className="study-chip">{questionBasis}</span>{questionExcerpt?<span className="research-question-excerpt-label">原文开头</span>:null}</div>
          <p className="research-question-context-text">{questionPreview||"尚未填写研究问题"}</p>
        </div>
        <button className="study-link" type="button" onClick={()=>focusResearchPane("overview")}>查看完整问题</button>
      </section>}
    <div className="research-stage-content" tabIndex={0} role="region" aria-label="当前研究内容">
    {error&&b.attempt?<div className="research-save-recovery"><p>保存结果待确认，草稿已保留，请重试原请求以免重复创建。</p><button type="button" disabled={busy||readonly} onClick={()=>void save()}>重试原保存请求</button></div>:null}
    {!documentLease.canWrite?<div className="research-reference-actions">
      <p role="status">此文档已有写入视图；研究记录只读，草稿保留。</p>
      {documentLease.canRevealOwner?<button type="button" onClick={documentLease.revealOwner}>打开文档写入视图</button>:null}
    </div>:null}
      {!shown && researchPane==="log" && <section className="research-results" aria-label="专题成果" tabIndex={-1} data-research-pane="log">
        <p className="research-results-version"><History size={17} aria-hidden/>
          {b.base?"当前研究版本 V"+b.base.version:"尚未保存研究版本。"}
          {hasDraft&&<span className="study-chip">{b.attempt?"待核对的草稿":"含未保存的修改"}</span>}
        </p>
        {!b.value.conclusions.length&&!b.value.experiments.length&&!b.value.methods.length
          ? <p className="research-entry-guidance">这里汇集本专题的判断、分析方法和实验结果。</p>
          : <ul>{([["conclusions","判断"],["methods","方法"],["experiments","实验"]] as const)
              .flatMap(([key,label])=>b.value[key].map((item,i)=>
                <li key={key+item.id}>
                  <p>{label} {i+1}　{item.text||"尚未填写"}</p>
                  {"references" in item
                    ? item.references.length>0&&showRefs(item.references)
                    : <>
                      {item.sources.length>0&&<div>来源{showRefs(item.sources)}</div>}
                      {item.basis.length>0&&<div>依据{showRefs(item.basis)}</div>}
                    </>}
                </li>))}
            </ul>}
      </section>}
      {!shown && researchPane==="export" && <section tabIndex={-1} data-research-pane="export">
        <p>{b.base?b.base.title+" · 已保存版本 V"+b.base.version:"请先保存研究草稿。"}</p>
        <p>导出 JSON 快照，包含已保存的研究文档、固定引用和 Markdown 投影。未保存的修改和原件文件不在快照内。</p>
        <button type="button" className="tide-primary" disabled={!b.base||busy} onClick={()=>void exportSaved()}>导出保存版本</button>
      </section>}
    <fieldset className="research-authoring" hidden={!!shown} aria-label={b.base ? undefined : "新研究"} disabled={readonly}>{b.base ? <legend className="research-editor-legend">{`${documentDisplayTitle(b.base.title)} · 当前基准版本 ${b.base.version}`}</legend> : null}
    <section hidden={researchPane!=="overview"} className="research-question-card research-composer" data-research-pane="overview" tabIndex={-1} aria-label="核心研究问题">
      <label>研究问题<textarea disabled={readonly} aria-label="研究问题" placeholder="例如：这两份资料对同一问题有哪些相同和不同？" value={b.value.question} onChange={event=>changeText(()=>({...b.value,question:event.target.value}),event.target.value)}/></label></section>
    <div className="research-overview-disclosures" hidden={researchPane!=="overview"}>
      {!b.base?<details key={active.current} onKeyDown={closeResearchDisclosure}><summary>编辑标题</summary><label>研究标题<input aria-label="研究标题" value={b.title} disabled={busy||!!b.attempt} onChange={event=>{b.title=event.target.value;b.serial++;b.dirty=true;publish();}}/></label></details>:null}
      <details className="research-first-steps" aria-label="研究步骤" onKeyDown={closeResearchDisclosure}><summary>查看说明</summary><ol><li>写下一个具体问题。</li><li>在“文献与批注”添加材料并查看出处。</li><li>在“研究方案与方法”记录假设、分析步骤和未决问题。可另行添加实验记录或结论。</li><li>保存后可从“研究文档与版本”重开。</li></ol><p>保存在本地研究文档</p><p>保存后仍需人工核实结论。</p><p>公开检索需手动填写关键词，暂不支持多步自动研究。</p></details>
    </div>
    </fieldset>
      {b.base && saved && researchPane==="overview" &&
        <OrbitResearch key={b.base.document_id+":"+b.base.version+":"+b.base.content_sha256} doc={b.base} value={saved} decode={decode}
          opened={previewed} failed={sourcePreviewFailures.filter(f=>f.owner===active.current&&f.epoch===epoch.current).map(f=>f.ref)} open={({id,reference:ref,citation},opener)=>{
            const match=b.value.materials.find(m=>m.id===id&&same(m.reference,ref));
            if(match)changeSelection(match.id);
            if(citation)void replayCitation(citation,ref,true,opener);
            else void readSource(ref,undefined,undefined,undefined,undefined,opener);
          }} history={(v,sha)=>void readHistory(v,sha)}>
          {comparing?<>{questionChanged && <p className="orbit-revision-preview">修订稿 · {b.value.question || "清空研究问题"}</p>}
          <div role="group" aria-label="研究记录操作" className="orbit-decision" data-context-surface="research"
            data-context-identity={JSON.stringify([b.base.document_id,b.base.version,b.base.content_sha256,b.serial])}>
            <small>{questionChanged ? "保存当前研究草稿，原件不变。" : "核对标记仅本次有效。"}</small>
            {saved && (questionChanged || b.undoQuestion!==undefined) && <button type="button" data-context-command="undo"
              onClick={undoQuestionEdit} disabled={readonly || busy || !!b.attempt || !!pending.current}>
              {questionChanged?"撤销问题修改":"撤销本次修订"}</button>}
            <button type="button" data-context-command="record" onClick={recordDoubt} disabled={readonly || busy || !!b.attempt}
              title="在研究笔记中添加未决草稿"><NotebookPen size={15} aria-hidden/>保留疑点</button>
            <button type="button" data-context-command={questionChanged?undefined:"edit"} disabled={readonly || busy || !!b.attempt}
              onClick={()=>questionChanged ? void save() : focusResearchTarget(researchRegion.current?.querySelector('textarea[aria-label="研究问题"]'))}>
              {questionChanged ? <><Check size={15} aria-hidden/>确认修订</> : <><SquarePen size={15} aria-hidden/>修订记录</>}
            </button>
          </div></>:null}
        </OrbitResearch>}
      {shown?<div className="tide-history-body">{shownValue?<><p style={{whiteSpace:"pre-wrap"}}>问题：{shownValue.question}</p><h4>材料</h4>{shownValue.materials.map(m=><article key={m.id}><p style={{whiteSpace:"pre-wrap"}}>{publicMaterialDisplayNote(m,historyMaterialsById)}</p>{showRefs([m.reference])}{showCitation(m.citation,m.reference,m.id)}</article>)}{sections.filter(([key])=>shownValue[key].length).map(([key,label])=><section key={key} aria-label={`历史${label}`}><h4>{label}</h4>{shownValue[key].map(e=><article key={e.id}><p style={{whiteSpace:"pre-wrap"}}>{e.text}</p>{showRefs(e.references)}</article>)}</section>)}{shownValue.conclusions.length>0&&<h4>结论（作者记录）</h4>}{shownValue.conclusions.map(c=><div key={c.id}><p style={{whiteSpace:"pre-wrap"}}>{c.text}</p><h4>来源</h4>{showRefs(c.sources)}<h4>依据</h4>{showRefs(c.basis)}</div>)}</>:<p>不支持的研究属性保持完整原文，只读不转换。</p>}</div>:null}


    {/* A second view can verify saved evidence without acquiring the document's write lease. */}
    <fieldset className="research-authoring" disabled={!!shown} hidden={!!shown||researchPane!=="evidence"}>
    <section hidden={researchPane!=="evidence"} className="research-evidence-section" data-research-slot="literature-evidence" data-research-pane="evidence" tabIndex={-1} aria-label="材料与原文"><h3>材料与原文</h3><FutureHostBoundary page="P05" anchor="research.evidence" active={futureHostActive&&researchPane==="evidence"&&!shown&&!busy&&!b.dirty&&!b.attempt&&!unsupported} scope={futureHost.scope} object={fixedDocumentObject("research-topic",b.base)} objectScope={futureHost.scopeOf(b.base)}/>
      {undoExcerpt && undoExcerpt.owner===active.current && b.dirty && !b.attempt && b.value.materials.some(m=>m.id===undoExcerpt.id && m.citation?.anchor_id===undoExcerpt.next) &&
        <button type="button" disabled={busy||readonly} onClick={()=>{
          sourceRequest.current++;setReplaceFor(null);
          edit({...b.value,materials:b.value.materials.map(m=>m.id===undoExcerpt.id?{...m,citation:undoExcerpt.previous}:m)});
          setUndoExcerpt(null);note("已恢复之前的摘录。");
        }}>撤销替换材料 {b.value.materials.findIndex(m=>m.id===undoExcerpt.id)+1} 的摘录</button>}
      {onReadSource&&b.value.materials.some(m=>m.reference.kind==="source")&&(b.dirty||!!b.attempt||!b.base)?<p>保存后可在阅读页整理知识候选，仍需人工接纳。</p>:null}
      {!b.value.materials.length&&<p className="research-entry-guidance">固定文档版本、摘录原件或引用知识。只有线索时，也可以先记录待整理说明。</p>}
      <Button variant="secondary" disabled={readonly||busy||!!b.attempt} onClick={()=>void beginPick({kind:"material"})}><Plus size={16} aria-hidden/>添加材料或待整理说明</Button>
      <ul className="research-evidence-cards">{b.value.materials.map((m,i)=><li key={m.id} tabIndex={-1} data-research-material={m.id} data-context-surface="research"
        data-context-identity={JSON.stringify([active.current,b.base?.version,m.id,m.reference,m.citation?.anchor_id,m.citation?.anchor_position_sha256])} data-selected={selectedMaterialId===m.id}><div className="research-evidence-heading"><button type="button" data-context-command="compare" data-context-label={selectedMaterialId===m.id?"定位当前材料":"选择材料对照"} aria-pressed={selectedMaterialId===m.id} onClick={event=>{changeSelection(m.id);relatedOutlet?.onPreview?.(event.currentTarget);}}>材料 {i+1}{selectedMaterialId===m.id?" · 当前选中":" · 选择对照"}</button><span>{m.citation?"已有固定引文快照":"尚无摘录定位"}</span>
              {selectedMaterialId===m.id && m.reference.kind==="source"?<button type="button" data-context-command="read" disabled={readonly||busy||!!b.attempt} onClick={event=>{if(m.reference.kind==="source")void readSource(m.reference,m.id,undefined,undefined,undefined,event.currentTarget);}}>摘录材料 {i+1}原文</button>:null}
            </div>
            {(selectedMaterialId!==m.id||!m.citation&&(displayMaterialNote(m)!==m.note||isLongEvidenceExcerpt(m.note)))&&
              <EvidenceExcerpt number={i+1} text={m.citation?.quote||displayMaterialNote(m)} quoted={!!m.citation?.quote}/>}
            <div className="research-evidence-detail" hidden={selectedMaterialId!==m.id}><label>材料说明 {i+1}<textarea disabled={readonly} aria-label={`材料说明 ${i+1}`} value={m.note} onChange={e=>changeText(()=>({...b.value,materials:b.value.materials.map(v=>v.id===m.id?{...v,note:e.target.value}:v)}),e.target.value)}/></label>{showRefs([m.reference])}{showCitation(m.citation,m.reference)}<button type="button" disabled={readonly} onClick={()=>edit({...b.value,materials:b.value.materials.filter(v=>v.id!==m.id)})}>删除材料 {i+1}</button></div>{(selectedMaterialId!==m.id||onReadSource&&m.reference.kind==="source")&&<div className="research-evidence-source">{selectedMaterialId!==m.id&&<><span>{refName(m.reference)}</span><button type="button" data-context-command="source" onClick={event=>navigateRef(m.reference,event.currentTarget)}>查看出处原文</button></>}{onReadSource&&m.reference.kind==="source"?<button type="button" aria-label={`在阅读页整理材料 ${i+1}`} disabled={readonly||busy||sourceNavigationBusy||b.dirty||!!b.attempt||!b.base||pending.current} onClick={()=>{if(m.reference.kind==="source")void organizeSource(m.reference);}}>在阅读页整理此来源</button>:null}</div>}</li>)}</ul></section>
    </fieldset>
    <fieldset className="research-authoring" disabled={readonly} hidden={!!shown||(researchPane!=="conclusions"&&!entryWorkspaces.some(item=>item.pane===researchPane))}>
      {entryWorkspaces.map(({pane,area,title,keys,hint,slot})=>
        <div key={pane} hidden={researchPane!==pane} className="research-notes" data-research-pane={pane}
          data-research-slot={area} tabIndex={-1} role="region" aria-label={title}>
          {slot&&<FutureHostBoundary page="P05" anchor="research.notes" slot={slot}
            active={futureHostActive&&researchPane===pane&&!shown&&!busy&&!b.dirty&&!b.attempt&&!unsupported}
            scope={futureHost.scope} object={fixedDocumentObject("research-topic",b.base)} objectScope={futureHost.scopeOf(b.base)}/>}
          <p className="research-entry-guidance">{hint}</p>
          {sections.filter(([key])=>keys.some(candidate=>candidate===key)).map(([key,label])=>{
            const direct=key==="methods"||key==="experiments";
            // Render a writable first line without inserting an empty record
            // into a saved document. Keep its DOM identity through IME input.
            const entries=direct&&!b.value[key].length ? [null] : b.value[key];
            return <section className="research-note-section" key={key} aria-label={label} data-direct={direct||undefined}>
              <header><h3>{label}</h3><Button variant="secondary" onClick={()=>appendEntry(key,label)}><Plus size={16} aria-hidden/>添加{label}</Button></header>
              {entries.map((entry,i)=><article key={direct&&i===0?"initial":entry?.id}>
                <label>{(!direct||entries.length>1)&&`${label} ${i+1}`}
                  <textarea aria-label={`${label} ${i+1}`} value={entry?.text??""}
                    placeholder={key==="experiments"?"实验条件、参数与单位、测量或仿真结果":key==="methods"?"数据范围、计算步骤、复现条件":undefined}
                    onChange={e=>{
                      const text=e.target.value;
                      changeText(()=>({...b.value,[key]:entry
                        ? b.value[key].map(v=>v.id===entry.id?{...v,text}:v)
                        : [{id:crypto.randomUUID(),text,references:[]}]}),text);
                    }}/>
                </label>
                {entry&&<>
                  {showRefs(entry.references,index=>edit({...b.value,[key]:b.value[key].map(v=>v.id===entry.id?{...v,references:v.references.filter((_,i)=>i!==index)}:v)}))}
                  <div className="research-reference-actions"><button type="button" onClick={()=>void beginPick({kind:key,id:entry.id})}>为{label} {i+1}添加引用</button><button type="button" onClick={()=>edit({...b.value,[key]:b.value[key].filter(v=>v.id!==entry.id)},key==="unresolved"?entry:undefined)}>删除{label} {i+1}</button></div>
                </>}
              </article>)}
            </section>;
          })}
        </div>)}
    <section hidden={researchPane!=="conclusions"} className="research-conclusion-section" data-research-pane="conclusions" tabIndex={-1} aria-label="结论"><h3>结论 · 作者记录</h3><button type="button" onClick={()=>edit({...b.value,conclusions:[...b.value.conclusions,{id:crypto.randomUUID(),text:"",sources:[],basis:[]}]})}>添加结论</button>{b.value.conclusions.map((c,i)=><article key={c.id}><label>结论 {i+1}<textarea aria-label={`结论 ${i+1}`} value={c.text} style={{width:"100%",boxSizing:"border-box"}} onChange={e=>changeText(()=>({...b.value,conclusions:b.value.conclusions.map(v=>v.id===c.id?{...v,text:e.target.value}:v)}),e.target.value)}/></label>{(["sources","basis"] as const).map(field=><section key={field} aria-label={`结论 ${i+1}${field==="sources"?"来源":"依据"}`}><h4>{field==="sources"?"来源／原文":"依据／论证引用"}</h4>{showRefs(c[field],index=>edit({...b.value,conclusions:b.value.conclusions.map(v=>v.id===c.id?{...v,[field]:v[field].filter((_,i)=>i!==index)}:v)}))}<button type="button" onClick={()=>void beginPick({kind:"conclusion",id:c.id,field})}>为结论 {i+1}添加{field==="sources"?"来源":"依据"}</button></section>)}{onReadSource&&c.text.trim()?<ConclusionCandidate key={JSON.stringify([b.base?.document_id,b.base?.version,c.id])}
        index={i+1} options={conclusionSources(c,b.value.materials)} refName={refName}
        disabled={readonly||busy||sourceNavigationBusy||b.dirty||!!b.attempt||!b.base||pending.current}
        onOrganize={ref=>void organizeSource(ref,c.id)}/>:null}<button type="button" onClick={()=>edit({...b.value,conclusions:b.value.conclusions.filter(v=>v.id!==c.id)})}>删除结论 {i+1}</button></article>)}</section>
</fieldset>


    <div hidden={researchPane!=="overview"}>    {!shown?<details key={active.current} className="research-public-disclosure" onKeyDown={closeResearchDisclosure}><summary>展开公开检索</summary><FutureHostBoundary page="P05" anchor="research.publicLookup" active={futureHostActive&&researchPane==="overview"&&!shown&&!busy&&!b.dirty&&!b.attempt&&!unsupported} scope={futureHost.scope} object={fixedDocumentObject("research-topic",b.base)} objectScope={futureHost.scopeOf(b.base)}/><PublicResearchPanel snapshot={publicResearch.snapshot} receipt={publicResearch.receipt} requestId={publicResearch.target?.request_id} journal={publicResearch.journal} message={publicResearch.message} acting={publicResearch.acting||publicResearch.revoking} onRevoke={publicResearch.grant&&!publicResearch.revoking?()=>void publicResearch.revoke():undefined} onSearch={(q,f,site,purpose)=>void publicResearch.search(q,f,site,purpose)} onCancel={()=>void publicResearch.cancel()} onRead={r=>void publicResearch.read(r)} onList={()=>void publicResearch.list()} onMaterialize={hit=>{const record=publicResearch.receipt?.channels?.flatMap(c=>c.hits).find(h=>h.id===hit.id&&h.family===hit.family);if(record)void publicResearch.materialize(record);}} onOpenRaw={navigateRef} onKeepNote={keepPublicResearchNote} onCompare={choices=>publicResearch.compare(choices)} readOnly={readonly||busy||!!b.attempt||pending.current}/></details>:null}
</div>    {!documentLease.canWrite&&!shown?<RawReceiptButton label="只读研究引用记录" payload={{base_document:b.base?{document_id:b.base.document_id,version:b.base.version}:null,draft:b.value,draft_dirty:b.dirty,save_pending:!!b.attempt}} category="data"/>:null}

    {!shown&&researchPane==="conversation"?<section className="research-conversation" data-research-pane="conversation" tabIndex={-1} aria-label="研究对话">
      <FutureHostBoundary page="P05" anchor="research.tools" active={futureHostActive&&researchPane==="conversation"&&!shown&&!busy&&!b.dirty&&!b.attempt&&!unsupported} scope={futureHost.scope} object={fixedDocumentObject("research-topic",b.base)} objectScope={futureHost.scopeOf(b.base)}/>
      {!shown&&conversationDocuments.length?<div className="research-conversation-binding">
        <label>研究对话的固定文档<select value={conversationReference?conversationMaterial:""} onChange={event=>setConversationMaterial(event.target.value)}>
          <option value="">选择已绑定的文档版本</option>
          {conversationDocuments.map(item=><option key={item.id} value={item.id}>
            {item.note||"未填写说明的材料"} · {refName(item.reference)}
          </option>)}
        </select></label>
        <button type="button" disabled={!conversationReference||conversationBinding?.state==="reading"||conversationBinding?.state==="ready"} onClick={()=>void bindConversation()}>读取固定版本以对话</button>
      </div>:<p>请在研究材料中绑定一个已保存的文档版本。</p>}
      {conversationBinding?.state==="reading"?<p role="status">正在核对文档版本与引用片段…</p>:null}
      {conversationBinding?.state==="failed"?<p role="alert">固定版本或引文未确认，请核对材料后重试。</p>:null}
      {!shown&&conversationBinding?.state==="ready"?<>
        <p>{documentDisplayTitle(conversationBinding.title)} · 版本 {conversationBinding.material.version}{conversationBinding.material.block_id?" · 已固定片段":""}</p>
        {conversationBinding.text.trim()&&<details className="reader-material-tools"><summary>围绕此证据进行科研分析</summary><MaterialQuestionPanel modelPurpose="research" onOpenModelSettings={onOpenModelSettings} key={JSON.stringify(conversationBinding.material)} material={conversationBinding.material} text={conversationBinding.text} materialTitle={documentDisplayTitle(conversationBinding.title)} documentSource={conversationBinding.documentSource}/></details>}
        <CompanionSessionProvider>
          <ConversationPanel material={conversationBinding.material} materialTitle={documentDisplayTitle(conversationBinding.title)}/>
        </CompanionSessionProvider>
      </>:null}
    </section>:null}
    <details ref={documentTools} className="research-document-tools" data-context-surface="research" data-context-identity={JSON.stringify([active.current,b.base?.version,b.serial])}
      onKeyDown={closeResearchDisclosure}><summary>研究文档与版本</summary>    <div className="research-document-switcher"><h3>研究文档</h3><div className="research-reference-actions"><button type="button" data-context-command="create" disabled={busy} onClick={()=>requestOpen("__new")}>新建研究草稿</button><button type="button" data-context-command="refresh" disabled={loading} onClick={()=>void list(false)}>刷新文档列表</button></div>
    <ul aria-label="研究文档列表">{rows.map(row=><li key={row.document_id} data-context-surface="research" data-context-identity={JSON.stringify([row.document_id,row.version])}><button data-context-command="open" data-context-label="打开研究文档" type="button" onClick={()=>requestOpen(row.document_id)}>{documentDisplayTitle(row.title)} · 版本 {row.version}</button></li>)}</ul>{cursor?<button type="button" disabled={loading} onClick={()=>void list(true)}>更多文档</button>:null}</div>
    <div className="research-version-controls" data-context-surface="research"
      data-context-identity={JSON.stringify([b.base?.document_id,b.base?.version,b.base?.content_sha256,Number(historyVersion)])}>{b.base?<><button type="button" disabled={busy} data-context-command="verify" onClick={()=>void reconcile()}>核对最新保存版本</button><label>历史版本<input aria-label="研究历史版本" value={historyVersion} onChange={e=>setHistoryVersion(e.target.value)}/></label><button type="button" data-context-command="history" onClick={()=>void readHistory()}>读取研究历史</button></>:null}</div>

</details>
    {relatedOutlet && !relatedOutlet.host && !relatedOutlet.onPreview ? sourcePreview : null}
    </div>
    <footer className="research-save-bar" aria-label="研究状态与操作">
      <div className="research-stage-status"><span hidden={!!shown} className="research-state" role="status" aria-label="研究草稿状态">{draftState}</span><p role={error?"alert":"status"} aria-label="研究操作状态">{message}</p></div>
      {shown&&<div className="research-footer-actions"><RawReceiptButton label="完整原文与未知载荷" payload={shown.editor_json}/></div>}
      <div className="research-footer-actions" hidden={!!shown}>{!freshOverview?<button type="button" onClick={()=>focusResearchPane("conclusions")}>草稿预览</button>:null}<button className="research-save-primary" type="button" disabled={busy||readonly} onClick={()=>void save()}>{b.attempt?"重试本次保存":"保存研究草稿"}</button></div>
    </footer>
    </div>{relatedOutlet ? relatedOutlet.host ? createPortal(relatedMaterials, relatedOutlet.host) : null : relatedMaterials}</div>

    <AaosDialog title="选择研究引用" description="选取本地资料，引用时固定版本。" open={target!==null} onOpenChange={open=>{if(!open)cancelPick();}} onCloseAutoFocus={event=>restoreDialogFocus(event,pickerOpener)}>
      <div className="research-citation-picker">
      {target?.kind==="material"?<label>待整理材料说明<textarea aria-label="待整理材料说明" value={materialNote} onChange={e=>setMaterialNote(e.target.value)}/></label>:null}
      {target&&target.kind!=="material"&&b.value.materials.length>0&&<fieldset><legend>从本次研究选用依据</legend>
        {b.value.materials.map((m,i)=><button key={m.id} type="button" disabled={pickerBusy} aria-pressed={!!picked&&same(picked,m.reference)}
          onClick={()=>{referenceRequest.current++;setPickedDoc(null);setPicked(structuredClone(m.reference));}}>
          材料 {i+1} · {m.citation?.quote.slice(0,90)||displayMaterialNote(m)||refName(m.reference)}</button>)}
        <small>关联材料的固定版本。摘录留在文献与批注中。</small>
      </fieldset>}
      <label>文档<select aria-label="引用文档" disabled={loading} value={picked?.kind==="document"&&rows.some(row=>row.document_id===picked.document_id&&row.version===picked.version)?picked.document_id:""} onChange={e=>{if(e.target.value)void pickDocument(e.target.value);}}><option value="">选择文档</option>{rows.map(row=><option key={row.document_id} value={row.document_id}>{documentDisplayTitle(row.title)} · 版本 {row.version}</option>)}</select></label>
      {documentFailed&&!picked&&<p role="alert">所选文档版本或内容指纹无法核对。未添加引用，请重新选择。</p>}
      {pickedDoc?<label>固定版本中的片段<select aria-label="引用块" value={picked?.kind==="document"?picked.block_id??"":""} onChange={e=>setPicked({kind:"document",document_id:pickedDoc.document_id,version:pickedDoc.version,block_id:e.target.value||null})}><option value="">整个固定版本</option>{pickedDoc.blocks.map(block=><option key={block.block_id} value={block.block_id}>片段 {block.ordinal+1} · {block.text_projection||"无文字预览"}</option>)}</select></label>:null}
      <div className="citation-source">
        <label>原件来源<select aria-label="引用原件" disabled={sourceChoicesState!=="read"} value={picked?.kind==="source"?picked.source_id:""} onChange={e=>{
          if(sourceChoicesState!=="read")return;
          const src=sources.find(v=>v.source_id===e.target.value);
          if(src){referenceRequest.current++;setDocumentBusy(false);setPickedDoc(null);setPicked({kind:"source",source_id:src.source_id,sha256:src.sha256});}
          else setPicked(previous=>previous?.kind==="source"?null:previous);
        }}><option value="">选择来源</option>{sourceChoicesState==="read"&&sources.map(src=><option key={sourcePinKey(src)} value={src.source_id} title={src.original_name}>{readableSourceName(src,src.original_name)}</option>)}</select></label>
        {sourceChoicesState==="reading"&&<p role="status">正在读取来源…</p>}
        {sourceChoicesState==="failed"&&<><p role="alert">来源列表读取或身份核对失败，不能使用此前列表或同名来源。</p><button type="button" onClick={()=>void loadSourceChoices(pickerSession.current)}>重新读取来源列表</button></>}
        {sourceChoicesState==="read"&&!sources.length&&<p>本次读取未返回可选原件。</p>}
        {picked?.kind==="source"&&<RawReceiptButton label="所选研究引用身份"
          payload={{...picked,original_name:sources.find(s=>s.source_id===picked.source_id&&s.sha256===picked.sha256)?.original_name}}
          category="data" iconOnly/>}
      </div>
      <div className="citation-local-search"><label>本地知识检索<input aria-label="研究本地知识检索" value={query} onChange={e=>{if(e.target.value!==query)setPicked(previous=>previous?.kind==="knowledge"?null:previous);setQuery(e.target.value);}}/></label><button type="button" disabled={pickerBusy} onClick={()=>void searchKnowledge()} aria-label="检索本地知识">检索</button></div>
      {knowledgeRead.state!=="not_read"&&<p role={knowledgeRead.state==="failed"?"alert":"status"}>{knowledgeRead.state==="reading"?"正在检索…":knowledgeRead.state==="failed"?"本地检索失败，是否存在结果仍未知；可重新检索。":knowledgeCurrent?`本地检索完成：${knowledgeRows.length} 项结果。`:`以下是上次关键词“${knowledgeRead.query}”的结果；输入已变化，请重新检索。`}</p>}
      {knowledgeRead.state==="read"||knowledgeRead.state==="reading"?<ul className="research-knowledge-results">{knowledgeRows.map((item,index)=><li key={item.knowledge_id}><button type="button" disabled={!knowledgeCurrent||pickerBusy} aria-label={`选择本地知识结果 ${index+1} · ${item.head}`} onClick={()=>{referenceRequest.current++;setDocumentBusy(false);setPickedDoc(null);setPicked({kind:"knowledge",knowledge_id:item.knowledge_id});}}>结果 {index+1} · {item.head}</button><RawReceiptButton label={`本地知识结果 ${index+1}`} payload={item} category="data"/></li>)}</ul>:null}
      {picked&&picked.kind!=="source"&&<div className="citation-selection">
        <p role="status">将绑定 {refName(picked)}</p>
        <RawReceiptButton label="所选研究引用身份" payload={picked} category="data" iconOnly/>
      </div>}
      <div className="citation-actions">
        {target?.kind==="material"?<button type="button" disabled={pickerBusy} onClick={keepUnboundMaterial} aria-label="无来源说明先保留为未决草稿">仅保留说明</button>:null}
        <button type="button" onClick={cancelPick} aria-label="取消引用选择">取消</button>
        <button type="button" className="citation-primary" disabled={!picked||pickerBusy||(picked.kind==="source"&&sourceChoicesState!=="read")} onClick={addPicked}>添加所选引用</button>
      </div>
      </div>
    </AaosDialog>
    <AaosDialog title="保留研究草稿并切换" description="草稿只在本页保留，切换不会保存。" open={switchTo!==null} onOpenChange={open=>{if(!open)setSwitchTo(null);}} onCloseAutoFocus={event=>restoreDialogFocus(event,switchOpener)}><button type="button" onClick={()=>setSwitchTo(null)}>取消切换</button><button type="button" onClick={()=>{const next=switchTo;setSwitchTo(null);if(next)void open(next);}}>保留草稿并切换</button></AaosDialog>
  </div></section>;
}

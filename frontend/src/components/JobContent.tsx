import { failureMessage } from "../presentation/labels";
import {textareaOriginalRange,selectReadOnlyText} from "../presentation/originalTextSelection";
import {MaterialQuestionPanel} from "./MaterialQuestionPanel";
import { useJobJournal, JobJournalRecovery } from "../presentation/useJobJournal";
import { savedSubtitleOutputs } from "../presentation/subtitleLocation";
import { downloadBytes, object } from "../presentation/exchangeProof";
import { useEffect, useId, useRef, useState } from "react";
import { ApiError, type JobAdmissionRefusal } from "../api/client";
import { FrozenCapabilityRecovery } from "./FrozenCapabilityRecovery";
import { recoverableJobRefusal } from "../api/jobAdmission";
import { freezeManualAttempt, freezeRegisteredImageAttempt, registeredImageDispatch, registeredImageQueued, manualStatus, pinnedSuccess, verifiedJobOutput, verifiedSplitProgress, type ManualAttempt } from "../presentation/jobContentExecution";
import { folderExecutionAck, folderCancelAck, folderJobStatus, terminalJobState } from "../presentation/folderIngestExecution";
import { coreCommand } from "../api/core";
import { conversionKindFor } from "../api/conversionKinds";
import { estimateMediaWork, formatEstimate, describeSplit, partialMediaNotice, MEDIA_CEILING_MS, MEDIA_REALTIME_FACTOR, type SplitProgress } from "../presentation/mediaEstimate";
import { RawReceiptButton } from "./DiagnosticConsole";
import { ConversionRecoveryNotice } from "./ConversionRecoveryNotice";
import { DataTable, Section } from "./RealData";
import { DocxBodyImages } from "./DocxBodyImages";
import { StructureCitations } from "./StructureCitations";
import { TranscriptionCues, transcriptionProof, type TranscriptionProof } from "./TranscriptionCues";
import { EpubParagraphs, epubProof, type EpubProof, type EpubPosition } from "./EpubParagraphs";
import type { AnchorDto } from "../api/generated/core-contract";

const readbackUnconfirmed="结果尚未确认，不会自动重新执行任务。";
function record(value:unknown):Record<string,unknown>{if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("invalid response");return value as Record<string,unknown>;}
type MhtmlRoot = {path:string;contentId:string|null;location:string|null;charset:string;resources:number};
function mhtmlRootOf(loss:unknown,revision:string):MhtmlRoot {
 const params=record(record(loss).params),mime=record(params.mhtml),root=record(mime.root),path=root.path;
 const declaration=(value:unknown)=>value===null||typeof value==="string"&&value.length>0&&value.length<=4096&&!/[\u0000-\u001f]/.test(value);
 if(params.source_sha256!==revision||mime.schema!=="archeaxis.mhtml-projection/v1"||mime.format!=="mhtml"
  ||!["start-content-id","first-body-part"].includes(String(mime.root_selection))
  ||!Array.isArray(path)||path.length!==1||typeof path[0]!=="string"||!/^mime-part-[1-9][0-9]*$/.test(path[0])
  ||!["text/html","application/xhtml+xml"].includes(String(root.media_type))
  ||typeof root.charset!=="string"||!root.charset||typeof root.decoded_sha256!=="string"||!/^[a-f0-9]{64}$/.test(root.decoded_sha256)
  ||!Number.isSafeInteger(root.decoded_bytes)||Number(root.decoded_bytes)<0||Number(root.decoded_bytes)>16*1024*1024
  ||!declaration(root.content_id)||!declaration(root.content_location)
  ||!Number.isSafeInteger(mime.part_count)||Number(mime.part_count)<1||Number(mime.part_count)>127
  ||!Number.isSafeInteger(mime.resource_count)||Number(mime.resource_count)<0||Number(mime.resource_count)>=Number(mime.part_count)
  ||!Array.isArray(mime.resources)||mime.resources.length!==mime.resource_count)throw new Error("MHTML original/root receipt mismatch");
 return {path:path[0],contentId:root.content_id as string|null,location:root.content_location as string|null,charset:root.charset,resources:Number(mime.resource_count)};
}
function htmlSnapshotOf(lossValue: unknown, revision: string) {
 const loss=object(lossValue), params=object(loss.params), output=object(params.worker_output);
 if(loss.engine!=="python-worker-html"||params.source_sha256!==revision||params.mhtml!==undefined
  ||typeof output.title!=="string"||!Array.isArray(output.links)) return null;
 const links: {href: string; text: string}[]=[];
 const verifiedLabels=params.link_labels==="anchor-text/v1";
 for(const item of output.links) {
  const row=object(item);
  if(typeof row.href!=="string"||!row.href||typeof row.text!=="string") return null;
  links.push({href:row.href,text:verifiedLabels?row.text:""});
 }
 return {title:output.title,links,verifiedLabels};
}
function HtmlSnapshot({snapshot}:{snapshot:NonNullable<ReturnType<typeof htmlSnapshotOf>>}) {
 const [page,setPage]=useState(0);
 const count=30;
 return <section aria-label="HTML 网页快照">
  <h4>HTML 网页快照</h4>
  <p>网页标题：{snapshot.title||"原件未提供"}</p>
  {snapshot.links.length>0?<>
   <p>链接地址仅供查看，未访问。</p>
   {!snapshot.verifiedLabels?<p>旧转换记录的链接文字未核对，以下仅显示地址。</p>:null}
   <DataTable columns={[{key:"text",label:"链接文字"},{key:"href",label:"原地址"}]}
    rows={snapshot.links.slice(page*count,(page+1)*count).map(link=>({...link,text:link.text||(snapshot.verifiedLabels?"无链接文字":"—")}))}
    empty="此页没有链接。"/>
   {snapshot.links.length>count?<div>
    <button type="button" disabled={page===0} onClick={()=>setPage(page-1)}>上一页链接</button>
    <button type="button" disabled={(page+1)*count>=snapshot.links.length} onClick={()=>setPage(page+1)}>下一页链接</button>
   </div>:null}
  </>:<p>快照未提取到链接。</p>}
 </section>;
}
function StructurePreview({structure,text}:{structure:unknown;text:string}) {
 const [page,setPage]=useState(0);
 const nodes=Array.isArray(structure)?structure:[];
 const characters=Array.from(text);
 const rows=nodes.map((value)=>{
  const node=value&&typeof value==="object"?value as Record<string,unknown>:{};
  const start=node.char_start,end=node.char_end;
  const valid=Number.isInteger(start)&&Number.isInteger(end)&&Number(start)>=0&&Number(end)>=Number(start)&&Number(end)<=characters.length;
  return {path:Array.isArray(node.path)?node.path.join(" / "):typeof node.path==="string"?node.path:"位置未提供",kind:typeof node.kind==="string"?node.kind:"结构类型未提供",content:valid?characters.slice(Number(start),Number(end)).join(""):typeof node.text==="string"?node.text:"正文范围未提供或未匹配"};
 });
 return <Section title="结构化结果预览"><p className="muted">位置来自转换产物，正文按其字符范围读取；不等同原件定位已核实。</p><DataTable columns={[{key:"path",label:"工作表 / 页 / 路径"},{key:"kind",label:"结构"},{key:"content",label:"单元格 / 段落内容"}]} rows={rows.slice(page*30,(page+1)*30)} empty="此产物没有可显示的结构条目；原始记录仍保留。"/>{rows.length>30?<div><button disabled={page===0} onClick={()=>setPage(value=>value-1)}>上一组结构</button><span>{page+1} / {Math.ceil(rows.length/30)}</span><button disabled={(page+1)*30>=rows.length} onClick={()=>setPage(value=>value+1)}>下一组结构</button></div>:null}</Section>;
}
function ankiHistoryOf(lossValue: unknown) {
 const asRecord = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value)
  ? value as Record<string, unknown> : {};
 const loss = asRecord(lossValue), params = asRecord(loss.params);
 const anki = asRecord(asRecord(params.structure).anki), history = asRecord(anki.source_review_history);
 if (loss.engine !== "python-worker-archive" || params.container_profile !== "anki-package"
  || anki.aaos_operation !== "read_only_projection" || anki.scheduling_origin !== "imported_from_source"
  || history.origin !== "imported_from_source" || !Array.isArray(history.events)) return null;
 if (history.available === false && history.total === null && history.events.length === 0) {
  return {total: null, rows: []};
 }
 if (history.available !== true || typeof history.total !== "number"
  || !Number.isSafeInteger(history.total) || history.total < history.events.length) return null;

 const rows: Array<{id: number; card: number; rating: number; interval: string}> = [];
 for (const rawEvent of history.events) {
  const {id, cid, ease, ivl} = asRecord(rawEvent);
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0
   || typeof cid !== "number" || !Number.isSafeInteger(cid) || cid <= 0
   || typeof ease !== "number" || !Number.isSafeInteger(ease)
   || typeof ivl !== "number" || !Number.isSafeInteger(ivl)) return null;
  rows.push({id, card: cid, rating: ease, interval: ivl < 0 ? `${-ivl} 秒` : `${ivl} 天`});
 }
 return {total: history.total, rows};
}

function AnkiReviewHistory({history}: {history: NonNullable<ReturnType<typeof ankiHistoryOf>>}) {
 return <section aria-label="Anki 来源复习记录">
  <h4>Anki 来源复习记录</h4>
  {history.total === null ? <p>原包未提供复习日志。</p> : <>
   <p>原包包含 {history.total} 条复习记录，显示最近 {history.rows.length} 条。</p>
   <DataTable columns={[
    {key: "id", label: "原记录 ID"},
    {key: "card", label: "原卡片 ID"},
    {key: "rating", label: "Anki 评分值"},
    {key: "interval", label: "复习后间隔"},
   ]} rows={history.rows} empty="原包的复习日志中没有记录。"/>
  </>}
 </section>;
}

function ResultTransparency({proof}:{proof:unknown}) {
 if(!proof||typeof proof!=="object"||Array.isArray(proof))return null;
 const p=proof as Record<string,unknown>;const q=p.quality&&typeof p.quality==="object"&&!Array.isArray(p.quality)?p.quality as Record<string,unknown>:{};
 const count=Number.isSafeInteger(q.loss_count)&&Number(q.loss_count)>=0?Number(q.loss_count):null;
 return <Section title="转换与损失说明">
   <p>{count===null?"本次转换未提供可核对的内容损失数量。":`本次转换记录 ${count} 项内容损失。`}</p>
   <p>转换记录不等于无损保证，页、段落或字符位置仍需核对原件；不表示专业内容正确。</p>
   <RawReceiptButton label="损失、引擎与处理记录" visibleLabel="查看转换详情" category="data" payload={proof}/>
 </Section>;
}
import { matchesResearchOrigin, type CandidateJourneyTarget, type ResearchOrigin } from "../presentation/sourceJourney";
type CandidateRead = { target: CandidateJourneyTarget; body: string; start: number; end: number };
type CandidateFailure = { origin: unknown; stage: "write" | "read" | "refused" };

export function JobContent({onOpenModelSettings,sourceId,name,pinnedJobId,registeredPdfPage,readOnly=false,onKnowledge,onDirtyChange,sourceRevision,onTimeSeek,onAnchor,epubSeek,onEpubSeek,mediaDurationSeconds,researchOrigin}:{onOpenModelSettings?:()=>void;sourceId:string;name:string;pinnedJobId?:string;registeredPdfPage?:{verify:()=>Promise<void>;onVerifiedResult:()=>void};readOnly?:boolean;onKnowledge?:(target?:CandidateJourneyTarget)=>void;onDirtyChange?:(dirty:boolean)=>void;sourceRevision?:string;onTimeSeek?:(seconds:number)=>void;onAnchor?:(anchor:AnchorDto)=>void;epubSeek?:EpubPosition;onEpubSeek?:(position:EpubPosition)=>void;mediaDurationSeconds?:number;researchOrigin?:ResearchOrigin}) {
 const [mhtmlRoot,setMhtmlRoot]=useState<MhtmlRoot|null>(null);
 const [epub,setEpub]=useState<EpubProof|null>(null);
 const [transcription,setTranscription]=useState<TranscriptionProof|null>(null);
 const loadGeneration=useRef(0);

 const [readbackFailure,setReadbackFailure]=useState<{origin:unknown}|null>(null);
 const [readbackFiles,setReadbackFiles]=useState<Array<{source_id:string;job_id:string;request_id:string;attempt:number;name:string;content:string;media_type:string}>>([]);
 const [text,setText]=useState(""); const [proof,setProof]=useState<unknown>(null); const [capabilities,setCapabilities]=useState<unknown>(null); const [message,setMessage]=useState(""); const [busy,setBusy]=useState(false); const [job,setJob]=useState(""); const alive=useRef(true);
 const extension=name.split(".").pop()?.toLowerCase();
 const [latestState,setLatestState]=useState<unknown>(null);
 const [splitProgress,setSplitProgress]=useState<SplitProgress|null>(null);
 const [quoteError,setQuoteError]=useState(false);
 const [candidateFailure,setCandidateFailure]=useState<CandidateFailure|null>(null);
 const quoteRef=useRef({start:0,end:0});
 function setQuote(next:{start:number;end:number}){
  quoteRef.current=next;setSelection(next);
  if(candidateRef.current.trim())publishDirty();
 }
 function selectQuote(area:HTMLTextAreaElement){
  setQuoteError(false);
  if(area.selectionStart===area.selectionEnd){setQuote({start:0,end:0});return;}
  try{setQuote(textareaOriginalRange(text,area.selectionStart,area.selectionEnd));}
  catch{setQuote({start:0,end:0});setQuoteError(true);}
 }
 const [transform,setTransform]=useState<Record<string,unknown>|null>(null);const [selection,setSelection]=useState({start:0,end:0});const [candidateBody,setCandidateBody]=useState("");const [candidateId,setCandidateId]=useState("");const [candidateTarget,setCandidateTarget]=useState<CandidateJourneyTarget>();
 const owner=`job-content-${useId()}`; const dirtyCallback=useRef(onDirtyChange);dirtyCallback.current=onDirtyChange;
 const journal=useJobJournal("manual");
 const flight=useRef(false), cancelFlight=useRef(false), pending=useRef<ManualAttempt|null>(null), candidateRef=useRef(""), savedCandidate=useRef<CandidateRead|null>(null);
 // A valid write receipt authorizes readback only. Missing acknowledgements need a user check.
 const pendingCandidate=useRef<CandidateRead|"unknown"|null>(null);
 const conversionBlocked=!!pendingCandidate.current||!!candidateBody.trim();
 function matchesSaved(){
  const saved=savedCandidate.current;
  return !!saved&&saved.body===candidateRef.current&&saved.start===quoteRef.current.start&&saved.end===quoteRef.current.end;
 }
 const [frozen,setFrozen]=useState<ManualAttempt|null>(null),[cancelBusy,setCancelBusy]=useState(false),[refused,setRefused]=useState(false);
 const [admissionProof,setAdmissionProof]=useState<JobAdmissionRefusal|null>(null),[capabilityBusy,setCapabilityBusy]=useState(false);const capabilityFlight=useRef(false);
 const [failureDetails,setFailureDetails]=useState<{origin:unknown;error:string;result:"UNKNOWN"|null;request:ManualAttempt|null}|null>(null);
 function reportFailure(error:unknown){setFailureDetails({origin:error,error:error instanceof Error?error.message:String(error),result:pending.current?"UNKNOWN":null,request:pending.current});return failureMessage(error);}
 const queued=useRef(new Set<string>()),committed=useRef(new Set<string>()),timers=useRef(new Map<number,()=>void>());
 function publishDirty(){if(!alive.current)return;const dirty=flight.current||cancelFlight.current||!!pending.current||!!pendingCandidate.current||(!!candidateRef.current.trim()&&!matchesSaved());dirtyCallback.current?.(dirty);window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner,dirty}}));}
 function setAttempt(a:ManualAttempt|null){pending.current=a;setFrozen(a);if(!a){setAdmissionProof(null);setCapabilityBusy(false);capabilityFlight.current=false;}publishDirty();}
 async function finish(a:ManualAttempt){await journal.clear(a.request_id);if(alive.current&&currentIdentity.current===a.identity&&pending.current?.request_id===a.request_id)setAttempt(null);}
 function wait(ms:number):Promise<void>{return new Promise(resolve=>{const id=window.setTimeout(()=>{timers.current.delete(id);resolve();},ms);timers.current.set(id,resolve);});}
 useEffect(()=>()=>{for(const [id,resolve] of timers.current){window.clearTimeout(id);resolve();}timers.current.clear();dirtyCallback.current?.(false);window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner,dirty:false}}));},[owner]);
 const scopedJournalEntries=journal.entries.filter(e=>e.source_id===sourceId&&e.source_revision===sourceRevision&&(!registeredPdfPage||e.job_id===pinnedJobId));
 const persistedFrozen=scopedJournalEntries.length>0;
 const [registeredRefresh,setRegisteredRefresh]=useState(0);
 const kind=conversionKindFor(name);
 // The Core refuses a job deadline above the ceiling, so the user is told what the current
 // recording is expected to cost before anything is executed.
 const mediaEstimate=mediaDurationSeconds&&(kind==="transcribe"||kind==="video")?estimateMediaWork(Math.round(mediaDurationSeconds*1000)):null;
 const identity=JSON.stringify([sourceId,sourceRevision??"",extension??"",pinnedJobId??""]);const currentIdentity=useRef(identity);currentIdentity.current=identity;
 const originKey=researchOrigin?JSON.stringify([researchOrigin.document_id,researchOrigin.version,researchOrigin.content_sha256,researchOrigin.conclusion_id]):"";
 const currentOrigin=useRef(originKey);currentOrigin.current=originKey;

 useEffect(()=>{
  let active=true;const generation=++loadGeneration.current;
  flight.current=false;cancelFlight.current=false;pending.current=null;setFrozen(null);setRefused(false);setAdmissionProof(null);setCapabilityBusy(false);capabilityFlight.current=false;setCancelBusy(false);candidateRef.current="";savedCandidate.current=null;pendingCandidate.current=null;quoteRef.current={start:0,end:0};setCandidateTarget(undefined);setCandidateBody("");publishDirty();
  setReadbackFailure(null);setReadbackFiles([]);setEpub(null);setTranscription(null);setMhtmlRoot(null);setText("");setTransform(null);setProof(null);setLatestState(null);setSplitProgress(null);setJob("");setBusy(false);setMessage("");setFailureDetails(null);setCandidateId("");setSelection({start:0,end:0});setQuoteError(false);setCandidateFailure(null);
  if(!sourceRevision)return()=>{active=false;};
  const current=()=>active&&generation===loadGeneration.current;
  (async()=>{
   // An explicit batch result is read by its durable job ID, even when it is older
   // than the recent-source window. Never substitute a newer successful job.
   let pinned=pinnedJobId?record(await coreCommand("job_execution_status",{job_id:pinnedJobId})):null;
   if(pinned&&(pinned.job_id!==pinnedJobId||pinned.input_ref!==sourceId||typeof pinned.kind!=="string"))throw new Error("pinned job identity mismatch");
   if(registeredPdfPage&&pinned&&pinnedJobId){
    const first=folderJobStatus(pinned,pinnedJobId,sourceId);
    if(first.kind!=="image")throw new Error("此页登记任务类型不符");
    if(!terminalJobState(first.state)&&first.request_id!==null&&first.attempt!==null){
     const boundRequest=first.request_id,boundAttempt=first.attempt,deadline=Date.now()+60000;
     if(current()){setLatestState(first);setMessage("正在核对此页已有识别请求；不会再次执行。");}
     while(current()&&Date.now()<deadline&&!terminalJobState(String(pinned.state))){
      await wait(300);if(!current())return;
      const next=folderJobStatus(await coreCommand("job_execution_status",{job_id:pinnedJobId}),pinnedJobId,sourceId);
      if(!current())return;
      if(next.kind!=="image"||next.request_id!==boundRequest||next.attempt!==boundAttempt)throw new Error("此页执行身份已变化；未认领其他请求。");
      pinned=next;setLatestState(next);
     }
    }
   }
   const listing=pinned?{source_id:sourceId,jobs:[pinned],jobs_capped:false}:record(await coreCommand("source_jobs",{source_id:sourceId}));
   if(listing.source_id!==sourceId||!Array.isArray(listing.jobs)||listing.jobs.length>50)throw new Error("bounded source jobs mismatch");
   const rows=listing.jobs as Array<Record<string,unknown>>;
   if(rows.some(row=>row.input_ref!==sourceId))throw new Error("source jobs identity mismatch");
   // Read the persisted result back under the same route kind the conversion produced. A
   // text/office/pdf/html/image/archive result must reopen from storage without starting a job,
   // so it can no longer be searched for under a hardcoded "transcribe".
   const targetKind=pinned?String(pinned.kind):extension==="epub"?"text":kind;
   const isMediaRoute=targetKind==="transcribe"||targetKind==="video";
   const resultLabel=isMediaRoute?"转写":extension==="epub"?"章节内容":"转换结果";
   const latest=rows.find(row=>row.kind===targetKind);
   const successful=rows.find(row=>row.kind===targetKind&&row.state==="succeeded");
   if(!successful){if(current()){if(latest){setLatestState(latest);setMessage(`最近一次转换任务状态为 ${String(latest.state)}；未找到成功产物，不表示此前结果不存在。`);}if(listing.jobs_capped===true)setMessage(`仅检查最近 50 个来源任务；未找到其中的成功${resultLabel}，不表示更早结果不存在。`);}return;}
   if(typeof successful.job_id!=="string")throw new Error("persisted job identity missing");
   const id=successful.job_id;
   const readTransform = () => coreCommand("source_job_transform", {source_id:sourceId, job_id:id});
   const subtitle = readOnly && targetKind==="subtitles" ? record(await readTransform()) : null;
   if(subtitle && !current())return;
   const offline = subtitle && savedSubtitleOutputs(subtitle);
   const [stateValue,rawText,structureValue,lossValue,quality,transformValue] = offline
    ? [offline.job, offline.text, null, offline.loss, null, subtitle]
    : await Promise.all([
      coreCommand("jobs_get",{job_id:id}),coreCommand("job_output",{job_id:id,kind:"text"}),
      coreCommand("job_output",{job_id:id,kind:"document_structure"}),coreCommand("job_output",{job_id:id,kind:"loss_report"}),
      coreCommand("job_quality",{job_id:id}),subtitle ?? readTransform()]);
   const state=record(stateValue),saved=record(transformValue);
   const [textOutput,structure,loss]=await Promise.all([verifiedJobOutput(rawText,"text"),
    offline ? null : verifiedJobOutput(structureValue,"document_structure"),verifiedJobOutput(lossValue,"loss_report")]);
   // All persisted routes must bind the successful attempt and original revision,
   // not only explicit pins. source_jobs supplies attempt but not request_id.
   pinnedSuccess(state,id,sourceId);
   if(!Number.isSafeInteger(successful.attempt)||Number(successful.attempt)<1||state.attempt!==successful.attempt
    ||saved.raw_sha256!==sourceRevision)throw new Error("persisted result changed or source revision mismatch");
   if(pinned){pinnedSuccess(pinned,id,sourceId);if(state.request_id!==pinned.request_id)throw new Error("pinned result request changed");}
   if(typeof textOutput.content!=="string"||(!offline&&typeof structure?.content!=="string")||typeof loss.content!=="string"
    ||saved.source_id!==sourceId||saved.job_id!==id||!Number.isSafeInteger(saved.transform_id)||Number(saved.transform_id)<1||saved.content!==textOutput.content)throw new Error("persisted transform mismatch");
   if(!structure){
    // No runtime structure or engine receipt is available in projection-only mode.
    // Do not offer unverified downloads, citations or actions based on this view.
    if(current()){
     setText(textOutput.content);setLatestState(latest??state);
     setMessage("已读回保存的字幕正文。处理服务未启用，可在阅读页打开已保存的字幕引用。");
    }
    return;
   }
   const verifiedEpub=extension==="epub"?await epubProof(sourceId,sourceRevision,id,state,loss,successful):null;
   const verified=isMediaRoute?await transcriptionProof(sourceId,sourceRevision,id,state,loss,successful,targetKind==="video"?"video":"transcribe"):null;
   if(record(quality).job_id!==id)throw new Error("persisted quality job identity mismatch");
   const parsedStructure=JSON.parse(structure.content),parsedLoss=JSON.parse(loss.content);
    const verifiedMhtml=extension==="mht"||extension==="mhtml"?mhtmlRootOf(parsedLoss,sourceRevision):null;
   if(!current())return;
   if(registeredPdfPage){await registeredPdfPage.verify();if(!current())return;}
    setMhtmlRoot(verifiedMhtml);
   if(verified)setTranscription(verified);if(verifiedEpub)setEpub(verifiedEpub);setText(textOutput.content);setTransform(saved);setProof({structure:parsedStructure,loss:parsedLoss,quality});
   setReadbackFiles([{source_id:sourceId,job_id:id,request_id:String(state.request_id),attempt:Number(state.attempt),name:"正文.txt",content:textOutput.content,media_type:"text/plain"},{source_id:sourceId,job_id:id,request_id:String(state.request_id),attempt:Number(state.attempt),name:"结构.json",content:structure.content,media_type:"application/json"},{source_id:sourceId,job_id:id,request_id:String(state.request_id),attempt:Number(state.attempt),name:"损失.json",content:loss.content,media_type:"application/json"},{source_id:sourceId,job_id:id,request_id:String(state.request_id),attempt:Number(state.attempt),name:"引擎回执.json",content:JSON.stringify(quality,null,2),media_type:"application/json"}]);
   setJob(typeof latest?.job_id==="string"?latest.job_id:id);setLatestState(latest??state);
   const partial=partialMediaNotice(verified?.pipeline);
   const readback=partial?`已读回保存的结果。${partial}`:`已读回持久化${resultLabel}；最新处理状态与已成功的内容分别保留。`;
   setMessage(readback+(listing.jobs_capped===true?"仅检查最近 50 个来源任务。":""));
   if(registeredPdfPage)registeredPdfPage.onVerifiedResult();
  })().catch((cause:unknown)=>{if(current()){setReadbackFailure({origin:cause});setMessage(readbackUnconfirmed);}});
  return()=>{active=false;};
 },[sourceId,sourceRevision,extension,pinnedJobId,readOnly,originKey,registeredRefresh]);

 useEffect(()=>{alive.current=true;coreCommand("capabilities_list").then(value=>{if(alive.current)setCapabilities(value);}).catch(()=>{if(alive.current)setMessage("处理能力读取失败；本次处理是否成功仍需单独检查。");});return()=>{alive.current=false;};},[]);
 /** Run one job to a terminal state and publish whatever it produced.
  *
  * Returns the parsed loss receipt so a split caller can read its own progress from the same
  * receipt it publishes; nothing here invents a second opinion about what completed.
  */
 async function runAndPublish(a:ManualAttempt,send:boolean,current:()=>boolean):Promise<Record<string,unknown>|null>{
  const job_id=a.job_id,executionKind=a.kind;
  if(registeredPdfPage){
   if(a.job_id!==pinnedJobId||a.source_id!==sourceId||a.source_revision!==sourceRevision||a.kind!=="image")throw new Error("此页冻结任务身份不符");
   await registeredPdfPage.verify();if(!current())return null;
  }
  if(send&&!committed.current.has(a.request_id)){
   await journal.stage({source_id:a.source_id,source_revision:a.source_revision,job_id:a.job_id,request_id:a.request_id,kind:a.kind,body:a.body,mode:a.mode,relative:null});
   if(!current())return null;
   let dispatch=true;
   if(registeredPdfPage){
    const read=await coreCommand("job_execution_status",{job_id});if(!current())return null;
    dispatch=registeredImageDispatch(read,a)==="send";
   }else if(!queued.current.has(job_id)){
    const queue=record(await coreCommand("job_enqueue",{body:{job_id,kind:executionKind,input_ref:a.source_id}}));if(!current())return null;
    if(queue.job_id!==job_id||typeof queue.state!=="string"||!["queued","pending","running","leased","starting","succeeded","failed","cancelled","rejected"].includes(queue.state))throw new Error("job identity mismatch");queued.current.add(job_id);
   }
   if(dispatch){
    window.dispatchEvent(new Event("archeaxis-job-changed"));
    const ack=await coreCommand("job_execute",{job_id,request_id:a.request_id,body:a.body});if(!current())return null;folderExecutionAck(ack,a);
   }
  }
  let state:Record<string,unknown>|null=null;const deadline=Date.now()+a.body.deadline_ms+10000;
  while(current()&&Date.now()<deadline){const read=await coreCommand("job_execution_status",{job_id});if(!current())return null;state=manualStatus(read,a);setLatestState(state);if(terminalJobState(String(state.state)))break;await wait(300);}
  if(!current())return null;
  if(!state||!terminalJobState(String(state.state)))throw new Error("处理结果尚未确认；上次请求已保留");
  committed.current.add(a.request_id);if(state.state!=="succeeded"){await finish(a);throw new Error("job did not succeed");}
  const [rawText,structureValue,lossValue,quality]=await Promise.all([coreCommand("job_output",{job_id,kind:"text"}),coreCommand("job_output",{job_id,kind:"document_structure"}),coreCommand("job_output",{job_id,kind:"loss_report"}),coreCommand("job_quality",{job_id})]);if(!current())return null;
  const [result,structureOutput,lossOutput]=await Promise.all([verifiedJobOutput(rawText,"text"),verifiedJobOutput(structureValue,"document_structure"),verifiedJobOutput(lossValue,"loss_report")]);if(!current())return null;
  if(record(quality).job_id!==job_id)throw new Error("quality job identity mismatch");
  const parsedStructure=JSON.parse(structureOutput.content),parsedLoss=JSON.parse(lossOutput.content);
   const verifiedMhtml=extension==="mht"||extension==="mhtml"?mhtmlRootOf(parsedLoss,a.source_revision):null;
  let actualSourceJob:Record<string,unknown>|null=null;
  if(executionKind==="transcribe"||executionKind==="video"||extension==="epub"){
   const listing=record(await coreCommand("source_jobs",{source_id:a.source_id}));if(listing.source_id!==a.source_id||!Array.isArray(listing.jobs)||listing.jobs.length>50)throw new Error("bounded source jobs mismatch");
   const rows=listing.jobs.map(record);if(rows.some(row=>row.input_ref!==a.source_id))throw new Error("source jobs identity mismatch");const matches=rows.filter(row=>row.job_id===job_id);if(matches.length!==1)throw new Error("successful source job missing or ambiguous");actualSourceJob=matches[0];
  }
  const verifiedEpub=extension==="epub"?await epubProof(a.source_id,a.source_revision,job_id,state,lossOutput,actualSourceJob!):null;
  const verifiedTranscription=(executionKind==="transcribe"||executionKind==="video")?await transcriptionProof(a.source_id,a.source_revision,job_id,state,lossOutput,actualSourceJob!,executionKind):null;
  const sourceTransform=record(await coreCommand("source_job_transform",{source_id:a.source_id,job_id}));
  if(sourceTransform.source_id!==a.source_id||sourceTransform.job_id!==job_id||sourceTransform.raw_sha256!==a.source_revision||!Number.isSafeInteger(sourceTransform.transform_id)||Number(sourceTransform.transform_id)<1||sourceTransform.content!==result.content)throw new Error("source transform mismatch");
  if(registeredPdfPage){await registeredPdfPage.verify();if(!current())return null;}
   if(current()){setMhtmlRoot(verifiedMhtml);if(verifiedTranscription)setTranscription(verifiedTranscription);if(verifiedEpub)setEpub(verifiedEpub);setText(result.content);setTransform(sourceTransform);savedCandidate.current=null;quoteRef.current={start:0,end:0};setCandidateTarget(undefined);setCandidateId("");setSelection({start:0,end:0});setQuoteError(false);setCandidateFailure(null);setLatestState(state);setProof({structure:parsedStructure,loss:parsedLoss,quality});setReadbackFiles([{source_id:a.source_id,job_id,request_id:a.request_id,attempt:Number(state.attempt),name:"正文.txt",content:result.content,media_type:"text/plain"},{source_id:a.source_id,job_id,request_id:a.request_id,attempt:Number(state.attempt),name:"结构.json",content:structureOutput.content,media_type:"application/json"},{source_id:a.source_id,job_id,request_id:a.request_id,attempt:Number(state.attempt),name:"损失.json",content:lossOutput.content,media_type:"application/json"},{source_id:a.source_id,job_id,request_id:a.request_id,attempt:Number(state.attempt),name:"引擎回执.json",content:JSON.stringify(quality,null,2),media_type:"application/json"}]);await finish(a);if(registeredPdfPage&&current())registeredPdfPage.onVerifiedResult();}return record(parsedLoss);
 }
 async function drive(a:ManualAttempt,send:boolean,current:()=>boolean){
  let next=a;const cap=a.mode==="split"?(mediaEstimate?.windowsTotal??0)+1:1;
  for(let round=1;round<=cap&&current();round++){
   setJob(next.job_id);const loss=await runAndPublish(next,send,current);if(!loss||!current())return;
   const params=record(loss.params??{});
   const partial=next.kind==="transcribe"||next.kind==="video"?partialMediaNotice(params.worker_output):null;
   if(next.mode!=="split"){
    const scanPages=Array.isArray(params.pages_without_text)?params.pages_without_text:[];
    setMessage(partial??(next.kind==="pdf"&&scanPages.length?`PDF 文字层处理已完成；${scanPages.length} 页没有文字层，仍需页面识别。请读取页面与识别文本，再选择页面处理。`:"转换已完成；请检查下方正文、结构和内容损失说明。"));
    return;
   }
   const progress=verifiedSplitProgress(loss);setSplitProgress(progress);
   if(!progress){setAttempt(next);throw new Error("分段记录未提供；不能自动启动下一轮");}
   if(progress.status==="complete"){setMessage(partial??`分段转写已完成：${describeSplit(progress)}请检查下方正文、结构和内容损失说明。`);return;}
   if(progress.present===0){setMessage("尚无完整转写的分段，已停止自动处理。请核对现有文字后再决定是否重新执行。");return;}
   if(round===cap)throw new Error("split did not complete within the planned rounds");
   next=freezeManualAttempt(a.source_id,a.source_revision,a.kind,a.identity,true,a.body.words);setAttempt(next);send=true;setMessage(`分段执行第 ${round+1} 次（单次上限 ${formatEstimate(MEDIA_CEILING_MS)}）；按已读回窗口记录复用完成的分段。`);
  }
 }
 async function perform(a:ManualAttempt,send:boolean){
   if(flight.current||capabilityFlight.current)return;flight.current=true;setBusy(true);setFailureDetails(null);if(send){setRefused(false);setAdmissionProof(null);}setAttempt(a);
  const generation=++loadGeneration.current;const current=()=>alive.current&&currentIdentity.current===a.identity&&loadGeneration.current===generation;publishDirty();
  try{await drive(a,send,current);}catch(error){if(current()){const recovery=recoverableJobRefusal(error,a,a.source_id,a.kind);setFailureDetails({origin:error,error:error instanceof Error?error.message:String(error),result:recovery?null:pending.current?"UNKNOWN":null,request:pending.current});if(recovery)setAdmissionProof((error as ApiError).jobAdmission!);else if(send&&error instanceof ApiError&&error.status>=400&&error.status<500){setRefused(true);setAdmissionProof(null);}setMessage(error instanceof Error&&error.message==="分段记录未提供；不能自动启动下一轮"
   ?"分段记录未提供，已停止后续处理。":recovery?"已确认上次处理未受理；处理功能已停用。可在此启用，再点击“重试上次处理”；请求信息会保持不变。":`转换未完成或产物读取失败。${pending.current?"处理结果尚未确认；已保留上次请求，请检查结果或重试上次处理。":"已保留上次处理状态；仅显示已核对的内容。"}`);}}
  finally{window.dispatchEvent(new Event("archeaxis-job-changed"));if(current()){flight.current=false;setBusy(false);publishDirty();}}
 }
 async function executeRegistered(){
  if(!registeredPdfPage||!pinnedJobId||readOnly||journal.blocked||journal.getJobOwner(pinnedJobId)||flight.current||cancelFlight.current||capabilityFlight.current||pending.current||pendingCandidate.current||candidateRef.current.trim())return;
  flight.current=true;setBusy(true);const generation=loadGeneration.current;const current=()=>alive.current&&currentIdentity.current===identity&&loadGeneration.current===generation;
  let a:ManualAttempt|undefined;
  try{
   await registeredPdfPage.verify();if(!current())return;
   const read=await coreCommand("job_execution_status",{job_id:pinnedJobId});if(!current())return;
   if(!registeredImageQueued(read,pinnedJobId,sourceId)){setRegisteredRefresh(n=>n+1);setMessage("此页已登记任务不再处于可执行的排队状态；仅核对原任务。");return;}
   if(journal.getJobOwner(pinnedJobId))throw new Error("此页已有待确认请求；未重复启动。");
   a=freezeRegisteredImageAttempt(read,pinnedJobId,sourceId,sourceRevision,identity);
  }catch(error){if(current())setMessage(reportFailure(error));}
  finally{if(current()){flight.current=false;setBusy(false);publishDirty();}}
  if(a&&current()){setLatestState({state:"starting"});setMessage("正在执行此页已登记的识别任务…");await perform(a,true);}
 }
 async function execute(executionKind=kind){
  if(registeredPdfPage||readOnly||journal.blocked||journal.entries.some(e=>e.source_id===sourceId&&e.source_revision===sourceRevision)||!executionKind||flight.current||cancelFlight.current||pending.current||pendingCandidate.current||candidateRef.current.trim())return;
  try{const a=freezeManualAttempt(sourceId,sourceRevision,executionKind,identity,false,executionKind==="transcribe"&&extension==="wav");setSplitProgress(null);setLatestState({state:"starting"});setMessage("正在启动真实转换…");await perform(a,true);}catch(error){setMessage(reportFailure(error));}
 }
 async function executeSplit(){
  if(readOnly||journal.blocked||journal.entries.some(e=>e.source_id===sourceId&&e.source_revision===sourceRevision)||!kind||flight.current||cancelFlight.current||pending.current||pendingCandidate.current||candidateRef.current.trim()||!mediaEstimate)return;
  try{const a=freezeManualAttempt(sourceId,sourceRevision,kind,identity,true,kind==="transcribe"&&extension==="wav");setSplitProgress(null);setLatestState({state:"starting"});setMessage(`分段执行第 1 次（单次上限 ${formatEstimate(MEDIA_CEILING_MS)}）；完成窗口仅以真实回执为准。`);await perform(a,true);}catch(error){setMessage(reportFailure(error));}
 }
 async function cancelCurrent(){
  const a=pending.current;if(!a||cancelFlight.current||capabilityFlight.current)return;cancelFlight.current=true;setCancelBusy(true);publishDirty();
  const boundIdentity=a.identity;let generation=loadGeneration.current;const current=()=>alive.current&&currentIdentity.current===boundIdentity&&loadGeneration.current===generation&&pending.current?.request_id===a.request_id;
  try{const ack=await coreCommand("job_execution_cancel",{job_id:a.job_id,request_id:a.request_id});if(!current())return;folderCancelAck(ack,a);setMessage("已收到取消申请；处理尚未确认取消，请以上次处理的最新状态为准。");if(!flight.current){const reconciliation=perform(a,false);generation=loadGeneration.current;await reconciliation;}}
  catch(error){if(current()){reportFailure(error);setMessage("取消尚未确认，已保留上次处理。");}}
  finally{if(alive.current&&currentIdentity.current===boundIdentity&&loadGeneration.current===generation&&(!pending.current||pending.current.request_id===a.request_id)){cancelFlight.current=false;setCancelBusy(false);publishDirty();}}
 }
 async function createCandidate(readOnlyRetry=false){
  if(readOnly||!transform||flight.current||cancelFlight.current||pending.current||!sourceRevision)return;
  const checkDecision=readOnlyRetry&&!pendingCandidate.current&&!!researchOrigin&&matchesSaved();
  const previous=checkDecision?savedCandidate.current:pendingCandidate.current;
  if(previous==="unknown"||readOnlyRetry!==!!previous)return;
  if(!previous&&(selection.end<=selection.start||!candidateBody.trim()||matchesSaved()))return;
  if(transform.source_id!==sourceId||transform.raw_sha256!==sourceRevision||transform.content!==text
     ||typeof transform.job_id!=="string"||typeof transform.transform_id!=="number")return;
  const generation=loadGeneration.current;
  const current=()=>alive.current&&currentIdentity.current===identity&&currentOrigin.current===originKey&&loadGeneration.current===generation;
  let submitted=previous;
  flight.current=true;publishDirty();setCandidateFailure(null);setCandidateTarget(undefined);setCandidateId("");setBusy(true);setMessage("");
  try{
   const origin=researchOrigin?structuredClone(researchOrigin):undefined;
   const matchesOrigin=(actual:unknown)=>origin?matchesResearchOrigin(actual,origin):actual==null;
   const statusMatches=(status:unknown)=>status==="candidate"||!!origin&&["accepted","rejected","superseded"].some(value=>value===status);
   if(!submitted){
    const exactBody=candidateRef.current;
    const {start,end}=selection;
    const body={knowledge_type:"NOTE",body:exactBody.trim(),source_id:sourceId,job_id:transform.job_id,transform_id:transform.transform_id,selection_start_utf16:start,selection_end_utf16:end,quote:text.slice(start,end)};
    pendingCandidate.current="unknown";
    const receipt=record(await (origin
     ?coreCommand("knowledge_from_research_transform",{body:{...body,research_origin:origin}})
     :coreCommand("knowledge_from_transform",{body})));
    if(!current())return;
    if(!statusMatches(receipt.status)||typeof receipt.knowledge_id!=="string"||!receipt.knowledge_id.trim()
       ||typeof receipt.anchor_id!=="string"||!receipt.anchor_id.trim()||receipt.source_id!==sourceId
       ||receipt.raw_sha256!==sourceRevision||receipt.job_id!==transform.job_id||receipt.transform_id!==transform.transform_id
       ||!matchesOrigin(receipt.research_origin))throw new Error("candidate receipt mismatch");
    submitted={body:exactBody,start,end,target:{source_id:sourceId,source_revision:sourceRevision,sha256:sourceRevision,
     job_id:transform.job_id,transform_id:transform.transform_id,knowledge_id:receipt.knowledge_id,anchor_id:receipt.anchor_id,
     ...(origin?{research_origin:origin}:{})}};
   }
   pendingCandidate.current=submitted;
   const {target}=submitted;
   if(target.source_id!==sourceId||target.source_revision!==sourceRevision||target.job_id!==transform.job_id
      ||target.transform_id!==transform.transform_id||!matchesOrigin(target.research_origin))throw new Error("candidate selection changed");
   const saved=record(await coreCommand("knowledge_get",{id:target.knowledge_id}));
   if(!current())return;
   if(saved.knowledge_id!==target.knowledge_id||saved.source_id!==sourceId||saved.anchor_id!==target.anchor_id||saved.body!==submitted.body.trim()
      ||!statusMatches(saved.status)||typeof saved.version!=="string"||!saved.version
      ||!matchesOrigin(saved.research_origin))throw new Error("candidate body readback mismatch");
   savedCandidate.current=submitted;pendingCandidate.current=null;
   setCandidateTarget(target);setCandidateId(target.knowledge_id);
   setMessage(readOnlyRetry&&saved.status==="candidate"?"已读回原候选，未再次创建。":!origin?"已创建来源与引文绑定的知识候选，尚未接受。":saved.status==="candidate"
    ?"已保留绑定固定研究结论和引文的知识候选，尚未接受。":"已读回绑定固定研究结论的知识条目，保留原有审核决定。");
  }catch(error){
   if(!current())return;
   const refused=!submitted&&error instanceof ApiError&&[400,403,404,409,422].includes(error.status);
   if(refused)pendingCandidate.current=null;
   setCandidateFailure({origin:error,stage:submitted?"read":refused?"refused":"write"});
  }finally{if(current()){flight.current=false;setBusy(false);publishDirty();}}
 }
  // These existing text.extract readers report native values in params.format.locations.
  // Missing/ambiguous locations remain a Core refusal, never an invented page or byte offset.
  const citationKind=["csv","tsv","json","jsonl","yaml","yml","toml","xml","eml","odt","ods","odp","rtf","py"].includes(extension??"")?"format_location":extension==="pdf"?"pdf_line":["png","jpg","jpeg"].includes(extension??"")?"ocr_line":["srt","vtt"].includes(extension??"")?"subtitle_time":["docx","xlsx","pptx","html","mht","mhtml","canvas"].includes(extension??"")?"worker_structure":null;
 const citationJob=proof?record(record(proof).quality).job_id:null;
 const htmlSnapshot=proof&&sourceRevision&&["html","htm","xhtml"].includes(extension??"")
   &&transform?.source_id===sourceId&&transform.raw_sha256===sourceRevision&&transform.job_id===citationJob
   ?htmlSnapshotOf(record(proof).loss,sourceRevision):null;
 const docxResult=extension==="docx"&&transform?.source_id===sourceId&&transform.raw_sha256===sourceRevision&&transform.job_id===citationJob
   ? proof as {loss?:{params?:{worker_structure?:unknown;unresolved_body_image_references?:unknown}}}|null
   : null;
 const ankiHistory = proof && sourceRevision && ["apkg", "colpkg"].includes(extension ?? "")
   && transform?.source_id === sourceId && transform.raw_sha256 === sourceRevision && transform.job_id === citationJob
   ? ankiHistoryOf(record(proof).loss) : null;
 return <section aria-label="真实转换产物">
 {ankiHistory ? <AnkiReviewHistory history={ankiHistory}/> : null}
 {htmlSnapshot?<HtmlSnapshot key={JSON.stringify([identity,citationJob])} snapshot={htmlSnapshot}/>:null}
 {mhtmlRoot?<section aria-label="MHTML 正文根部件"><h4>MHTML 正文根部件</h4><p>根部件：{mhtmlRoot.path}；字符集：{mhtmlRoot.charset}。其他部件 {mhtmlRoot.resources} 个，原字节保留在网页归档中。</p>{mhtmlRoot.contentId?<p>Content-ID 声明：{mhtmlRoot.contentId}</p>:null}{mhtmlRoot.location?<p>Content-Location 声明（未访问）：{mhtmlRoot.location}</p>:null}<p>以下位置对应解码 HTML 后的派生正文，含 MIME 部件路径；不是整份原件的字节位置或浏览器坐标。脚本、图片、样式和嵌入对象未执行或加载，引用地址仅作文字显示。</p></section>:null}{!readOnly?<JobJournalRecovery entries={scopedJournalEntries} disabled={busy||cancelBusy||capabilityBusy||journal.blocked} onRestore={entry=>{if(registeredPdfPage&&(entry.job_id!==pinnedJobId||entry.kind!=="image"||entry.mode!=="single"||entry.body.deadline_ms!==60000||entry.body.split||entry.body.words))return;if(pending.current&&pending.current.request_id!==entry.request_id)return;const restored:ManualAttempt={...entry,mode:entry.mode,identity};setAttempt(restored);setRefused(false);setAdmissionProof(null);setJob(entry.job_id);setMessage("已找回待确认的转换请求；请先检查实际状态。不会自动再次执行。");}} onAbandon={async entry=>{await journal.clear(entry.request_id,"abandon_unadmitted");if(alive.current&&pending.current?.request_id===entry.request_id)setAttempt(null);}}/>:null}{readOnly?<p>当前可以查看转换结果；转换执行和知识候选编辑暂不可用。定位引用时会另行保存位置。</p>:null}{readOnly&&readbackFiles.length?<section aria-label="派生结果下载"><p>以下是已保存的转换结果文件，可分别下载；它们不包含原件或全部媒体。</p><RawReceiptButton label="转换结果文件来源详细信息" category="data" payload={readbackFiles.map(file=>({source_id:file.source_id,job_id:file.job_id,request_id:file.request_id,attempt:file.attempt,name:file.name}))}/>{readbackFiles.map(file=><button key={file.name} onClick={()=>{try{downloadBytes(file.content,`${file.source_id}-${file.job_id}-${file.request_id}-attempt-${file.attempt>0?file.attempt:"UNVERIFIED"}-${file.name}`,file.media_type);setMessage(`已请求浏览器下载派生${file.name}；请在下载位置确认文件。`);}catch{setMessage("派生结果下载未完成；保留实际任务与输出。");}}}>下载派生{file.name}</button>)}</section>:null}{citationKind&&sourceRevision&&typeof citationJob==="string"?<StructureCitations sourceId={sourceId} revision={sourceRevision} jobId={citationJob} kind={citationKind} spreadsheet={extension==="ods"} onAnchor={onAnchor}/>:null}{["transcribe","video"].includes(kind??"")?<p>媒体头信息探测不表示已解码、转写或核对时间段内容。</p>:null}{kind==="media"?<p>仅探测媒体头信息；不表示已解码、转写或核对时间段内容。</p>:kind==="archive"?<p>容器清点与成员正文处理分别记录；清点成功不表示所有成员已读取。</p>:null}<RawReceiptButton label="处理能力详细信息" visibleLabel="处理能力" payload={capabilities} />{mediaEstimate?<div className="media-estimate"><p>原件时长 {formatEstimate(Math.round((mediaDurationSeconds??0)*1000))}；按当前声明策略（CPU 系数 {MEDIA_REALTIME_FACTOR}、单作业上限 {formatEstimate(MEDIA_CEILING_MS)}）整体执行预计 {formatEstimate(mediaEstimate.wholeEstimatedMs)}。</p>{mediaEstimate.wholeExceedsCeiling?<p>整体执行预计 {formatEstimate(mediaEstimate.wholeEstimatedMs)}，已超过单作业上限，无法在一次执行内完成；此原件需分 {mediaEstimate.windowsTotal} 段（每段约 {formatEstimate(mediaEstimate.windowAudioMs)} 音频，单段预计 {formatEstimate(mediaEstimate.windows[0].estimatedMs)}）。请选择“切分执行”；整体执行会在 {formatEstimate(MEDIA_CEILING_MS)} 处被中止。</p>:<p>整体执行在上限内，可直接执行；也可由你选择切分执行——分段按录音自身的时长在同一策略下划分，结果同源。</p>}{splitProgress?<p>{describeSplit(splitProgress)}</p>:null}</div>:null}{!readOnly&&(registeredPdfPage?<><button disabled={busy||cancelBusy||capabilityBusy||journal.blocked||persistedFrozen||!!frozen||conversionBlocked||!pinnedJobId||!registeredImageQueued(latestState,pinnedJobId,sourceId)} onClick={()=>void executeRegistered()}>执行此页已登记识别任务</button><button disabled={busy||cancelBusy||capabilityBusy||!!frozen} onClick={()=>setRegisteredRefresh(n=>n+1)}>核对原识别任务状态</button></>:mediaEstimate?<><button disabled={busy||cancelBusy||journal.blocked||persistedFrozen||!!frozen||conversionBlocked||mediaEstimate.wholeExceedsCeiling} onClick={()=>void execute()}>{mediaEstimate.wholeExceedsCeiling?"整体执行（超过单作业上限，已停用）":"整体执行"}</button><button disabled={busy||cancelBusy||journal.blocked||persistedFrozen||!!frozen||conversionBlocked} onClick={()=>void executeSplit()}>切分执行（{mediaEstimate.windowsTotal} 段，可续跑）</button></>:kind?<button disabled={busy||cancelBusy||journal.blocked||persistedFrozen||!!frozen||conversionBlocked} onClick={()=>void execute()}>{kind==="media"?"执行媒体头信息探测":kind==="archive"?"清点容器与登记成员":kind==="transcribe"?"执行真实语音转写":kind==="video"?"执行真实视频分析":"执行真实内容转换"}</button>:<p>此格式尚无当前阅读转换通路，原件已保留。</p>)}{!readOnly&&!registeredPdfPage&&["transcribe","video"].includes(kind??"")?<button disabled={busy||cancelBusy||journal.blocked||persistedFrozen||!!frozen||conversionBlocked} onClick={()=>void execute("media")}>执行媒体头信息探测</button>:null}{!readOnly&&frozen?<div><p>已保留本次处理请求；单次处理上限 {formatEstimate(frozen.body.deadline_ms)}。检查或重试时沿用已保存的请求信息。</p>{frozen.mode==="split"?<p>检查完成的分段后，会按既有计划继续下一轮处理；已完成的分段会复用。</p>:null}{!failureDetails&&<RawReceiptButton label="上次处理请求详情" payload={{request_id:frozen.request_id,job_id:job||null,deadline_ms:frozen.body.deadline_ms}}/>}<button disabled={busy||cancelBusy||capabilityBusy||refused} onClick={()=>void perform(frozen,true)}>重试上次处理</button><button disabled={busy||cancelBusy||capabilityBusy} onClick={()=>void perform(frozen,false)}>检查上次处理结果</button><button disabled={cancelBusy||capabilityBusy} onClick={()=>void cancelCurrent()}>请求取消当前转换</button>{admissionProof?<FrozenCapabilityRecovery key={frozen.request_id} proof={admissionProof} attempt={frozen} source={frozen.source_id} kind={frozen.kind} disabled={busy||cancelBusy} current={()=>alive.current&&currentIdentity.current===frozen.identity&&pending.current?.request_id===frozen.request_id&&!flight.current&&!cancelFlight.current} onBusyChange={value=>{if(alive.current&&currentIdentity.current===frozen.identity&&pending.current?.request_id===frozen.request_id){capabilityFlight.current=value;setCapabilityBusy(value);}}}/>:null}</div>:null}{epub?<EpubParagraphs proof={epub} seek={epubSeek} onSeek={onEpubSeek} onAnchor={onAnchor}/>:null}{transcription?<TranscriptionCues proof={transcription} onTimeSeek={onTimeSeek} onAnchor={onAnchor}/>:null}<ConversionRecoveryNotice status={latestState}/>{latestState&&!failureDetails?<RawReceiptButton label="最新处理状态与错误记录" visibleLabel="处理记录" payload={latestState} />:null}{/* The one announce path of this surface: every round of execute / split-execute / candidate creation writes its loading, success or failure sentence here, and the persisted ceiling advisory and split readout above stay plain text, so one action is announced exactly once instead of three times. */}{message?<p role="status">{message}</p>:null}{readbackFailure&&message===readbackUnconfirmed?<RawReceiptButton label="处理结果尚未确认" failure={readbackFailure.origin} payload={{state:"UNCONFIRMED",operation:"read_result",auto_retry:false}}/>:null}{failureDetails&&<RawReceiptButton label="上次处理错误详细信息" failure={failureDetails.origin} payload={{
   error:failureDetails.error,result:failureDetails.result,latest_state:latestState,
   request_id:failureDetails.request?.request_id??frozen?.request_id,job_id:failureDetails.request?.job_id??job,deadline_ms:failureDetails.request?.body.deadline_ms??frozen?.body.deadline_ms
 }}/>}{text&&transform&&typeof transform.transform_id==="number"&&typeof transform.raw_sha256==="string"&&typeof transform.content==="string"?<TransformQuestion onOpenModelSettings={onOpenModelSettings} key={`material:${transform.job_id}:${transform.transform_id}:${transform.raw_sha256}`} sourceId={sourceId} transform={transform}/>:null}{text?<section className="job-excerpt" aria-label="引文与知识候选">
    <details><summary>查看提取正文</summary><pre aria-label="Core 提取正文">{text}</pre></details>
    <label>选择实际引文 <textarea readOnly value={text.replace(/\r\n?/g,"\n")} onKeyDown={selectReadOnlyText} onSelect={event=>selectQuote(event.currentTarget)}/></label>
    {quoteError?<p role="alert">引文截断了字符，请重新选择。</p>
      :selection.end>selection.start?<p>已选引文：{text.slice(selection.start,selection.end)}</p>:null}
    {!readOnly?<><label>知识候选正文 <textarea value={candidateBody} disabled={busy} onChange={event=>{candidateRef.current=event.target.value;setCandidateBody(event.target.value);publishDirty();}}/></label>
    {pendingCandidate.current==="unknown"?
      <button disabled={busy} onClick={()=>{pendingCandidate.current=null;setCandidateFailure(null);publishDirty();}}>{busy?"正在创建候选…":"已核对，继续编辑"}</button>
     :pendingCandidate.current?
      <button disabled={busy||cancelBusy||!!frozen||!transform} onClick={()=>void createCandidate(true)}>{busy?"正在读取候选…":"重新读取候选"}</button>
     :researchOrigin&&matchesSaved()?
      <button disabled={busy||cancelBusy||!!frozen||!transform} onClick={()=>void createCandidate(true)}>重新读取审核状态</button>
     :<button disabled={busy||cancelBusy||!!frozen||!transform||selection.end<=selection.start||!candidateBody.trim()||matchesSaved()} onClick={()=>void createCandidate()}>创建知识候选</button>}
    {candidateFailure&&<>
      <p role="alert">{candidateFailure.stage==="read"?"候选读回未确认，重新读取不会再次创建。":candidateFailure.stage==="refused"?"知识候选创建被拒绝，请检查已有候选和引文。":"知识候选创建未确认，请先在知识库核对。"}</p>
      <RawReceiptButton label={candidateFailure.stage==="read"?"知识候选读回未确认":candidateFailure.stage==="refused"?"知识候选创建被拒绝":"知识候选创建未确认"} failure={candidateFailure.origin} payload={{state:candidateFailure.stage==="refused"?"refused":"unknown"}}/>
    </>}
    {candidateId?<p>{!matchesSaved()&&"当前正文或选区变更未保存，审核入口仅对应上次候选。"}<button disabled={!candidateTarget} onClick={()=>onKnowledge?.(candidateTarget)}>前往知识库审核</button></p>:null}</>:null}
   </section>:null}{docxResult?<DocxBodyImages key={JSON.stringify([identity,citationJob])} sourceId={sourceId} structure={docxResult.loss?.params?.worker_structure} text={text} unresolved={docxResult.loss?.params?.unresolved_body_image_references}/>:null}{proof&&typeof proof==="object"&&"structure" in proof?<StructurePreview key={job} structure={proof.structure} text={text}/>:null}{proof?<ResultTransparency proof={proof}/>:null}</section>;
}

function TransformQuestion({sourceId,transform,onOpenModelSettings}:{sourceId:string;transform:Record<string,unknown>;onOpenModelSettings?:()=>void}){
 const [digest,setDigest]=useState<string|null>(null);
 const text=String(transform.content);
 useEffect(()=>{let live=true;crypto.subtle.digest("SHA-256",new TextEncoder().encode(text)).then(v=>{if(live)setDigest(Array.from(new Uint8Array(v)).map(n=>n.toString(16).padStart(2,"0")).join(""));});return()=>{live=false;};},[text]);
 return digest?<MaterialQuestionPanel onOpenModelSettings={onOpenModelSettings} material={{kind:"transform",source_id:sourceId,raw_sha256:String(transform.raw_sha256),job_id:String(transform.job_id),transform_id:Number(transform.transform_id),transform_sha256:digest}} text={text}/>:null;
}

import { useResourceLanding } from "../presentation/personalAssetVisit";
import { GlassSurface } from '../design-system/GlassSurface';
import { PageHeader, SecondaryRail } from '../design-system/shell';
import { ArrowLeftRight, MessageSquare, NotebookPen, PackageCheck, PencilLine, Presentation } from 'lucide-react';
import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { useDocumentWriteLease } from "../workspace/documentSessions";
import { useDraftOwner } from "../workspace/draftProtection";
import { useDraftRecoverySource } from "../workspace/draftRecovery";
import { AaosButton, AaosDialog } from "../design-system/AaosPrimitives";
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import { assertCoreDto, type DocumentDto, type DocumentSummaryDto, type DocumentsListDto } from "../api/generated/core-contract";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { downloadBytes, sameValue, sha256 } from "../presentation/exchangeProof";
import type { PblPracticeSnapshot, TeachingRecord, RecordView, RecordPage, WriteReceipt, ExchangeBundle, WithdrawalReceipt, ImportReceipt } from "../api/generated/teaching-contract";
import { assertTeachingDto } from "../api/generated/teaching-contract";
import type { ObjectReference } from "../api/generated/research-contract";
import { pblPreparation, pblRequirementContent, readPracticeDocument, resolvePracticeSource, teachingPracticeText } from "../presentation/pblPracticeHandoff";
import { coreFailureReason } from "../presentation/labels";
import { KnowledgeCoursePanel } from "../components/KnowledgeCoursePanel";
import { TeachingPreparationProgress, TeachingStageWorkspace } from "../components/TeachingStageWorkspace";
import { ExternalPracticeActions } from "../components/ExternalPracticeActions";
import { practiceActions,practiceDraft,practicePreparationEditor,teachingParents as parents,teachingParentRequired,usableTeachingSource,type PracticeAction } from "../presentation/externalPractice";
import { ApiError } from "../api/client";
import { LearningContentVisible } from "./LearningLibraryTabs";
import { LearningPracticeList } from "./LearningPracticeList";
import { CanonicalLearningSpace } from "./CanonicalLearningSpace";
import type { ObjectTrailLevel } from "../components/NavTrail";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { teachingDraftNeedsProtection, type TeachingDraft } from "../presentation/coreWorkingState";

import {useCoreReadingPlace} from "../presentation/useCoreReadingPlace";
import {resolveLearningJourney,type LearningJourneyTarget} from "../presentation/learningJourney";
import {learningTitle} from "../presentation/learningTitle";
import {RawReceiptButton} from "../components/DiagnosticConsole";
import "./stitch-teaching.css";

type Kind = TeachingRecord["kind"];
type TeachingField = "purpose" | "content" | "knowledge" | "parent" | "kind" | "feedback" | "rubric" | "scope" | "privacy";
type Knowledge = { knowledge_id: string; head: string };
type Course = { manifest_id: string; title: string; stale: boolean };
type PreparationAttempt = NonNullable<TeachingDraft["preparation_attempt"]>;
const pages = [ ["08", "学习目标与资料", NotebookPen], ["09", "讲解方案与预览", Presentation], ["10", "学习内容与版本", PackageCheck], ["11", "复述练习", MessageSquare], ["12", "反馈与修订", PencilLine], ["16", "人工交换", ArrowLeftRight] ] as const;
const kinds: Record<string, Kind[]> = { "08": ["observation", "requirement"], "09": ["proposal"], "10": ["delivery"], "11": ["teach_back"], "12": ["feedback", "revision"], "16": [] };
const names: Record<Kind, string> = { observation:"观察", requirement:"需求", proposal:"表达方案", delivery:"交付", teach_back:"复述练习", feedback:"反馈", revision:"修订" };
const feedbackClasses = ["professional_basis", "evidence_fidelity", "recognition_quality", "expression_fit", "operation_fault", "mastery", "ai_qualification"] as const;
const feedbackLabels: Record<typeof feedbackClasses[number], string> = { professional_basis:"专业依据", evidence_fidelity:"来源内容一致性", recognition_quality:"文字识别质量", expression_fit:"表达是否合适", operation_fault:"操作问题", mastery:"理解与掌握", ai_qualification:"AI 学习评估" };
function object(value: unknown): Record<string, unknown> { if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid teaching response"); return value as Record<string, unknown>; }
function view(value: unknown): RecordView {
  return assertTeachingDto<RecordView>("RecordView",value);
}
function boundedId(prefix: string) { return `${prefix}_${crypto.randomUUID()}`; }
export function preparationText(doc:DocumentDto):string {
  const editor=object(doc.editor_json);
  if(doc.source_id!==null||doc.source_revision!==null||doc.revision_basis!==null||doc.title.length>512||editor.type!=="doc"||Object.keys(editor).some(key=>!["type","content","attrs"].includes(key))||(editor.attrs!==undefined&&(Object.keys(object(editor.attrs)).length!==1||!pblPreparation(doc)))||!Array.isArray(editor.content)||!editor.content.length||doc.blocks.length!==editor.content.length||!/^[a-f0-9]{64}$/.test(doc.content_sha256))throw new Error("unsupported preparation document");
  const ids=new Set<string>();
  const lines=editor.content.map((value,index)=>{
    const node=object(value),attrs=object(node.attrs),block=doc.blocks[index];
    if(node.type!=="paragraph"||Object.keys(node).some(key=>!["type","attrs","content"].includes(key))||Object.keys(attrs).some(key=>key!=="block_id")||typeof attrs.block_id!=="string"||!attrs.block_id||ids.has(attrs.block_id))throw new Error("unsupported preparation paragraph");
    ids.add(attrs.block_id);
    if(node.content!==undefined&&(!Array.isArray(node.content)||node.content.length>1))throw new Error("unsupported preparation inline content");
    const child=Array.isArray(node.content)&&node.content.length?object(node.content[0]):null;
    if(child&&(child.type!=="text"||typeof child.text!=="string"||!child.text||Object.keys(child).some(key=>!["type","text"].includes(key))||(child.text as string).includes("\n")))throw new Error("unsupported preparation text");
    const text=child?child.text as string:"";
    if(block.block_id!==attrs.block_id||block.ordinal!==index||block.kind!=="paragraph"||block.codec_status!=="known"||block.text_projection!==text||!sameValue(block.node_json,node))throw new Error("preparation block mismatch");
    return text;
  });
  const text=lines.join("\n");
  if(text.length>65536||doc.text_projection!==lines.filter(Boolean).join("\n"))throw new Error("preparation projection mismatch");
  return text;
}
// The existing journal helper already recognizes source/pin/form metadata without body text.
function teachingMetadata(entry:TeachingDraft):TeachingDraft {
  return {...entry,form:{...entry.form,purpose:"",content:""},preparation:null,saved_preparation:"",pending_record:null,preparation_attempt:undefined};
}
function teachingMetadataProtected(entry:TeachingDraft):boolean {return teachingDraftNeedsProtection(teachingMetadata(entry));}
function blank(kind: Kind) { return { kind, purpose:"", content:"", scope:"personal" as TeachingRecord["scope"], privacy:"local_only" as TeachingRecord["privacy"], assisted:false, feedback_class: null as TeachingRecord["feedback_class"], rubric_version:"", producer_kind:"human_authored" as TeachingRecord["producer_kind"] }; }

type TeachingProps={embeddedExchange?:boolean;onOpenTeachingExchange?:()=>void;parentReturn?:import("react").ReactNode;libraryTabs?:boolean;onPracticeItem?:(key:string,page:"11"|"12")=>void;initialItemKey?:string;pageId?:string;onOpenPage?:(id:string)=>void;onTrail?:(levels:readonly ObjectTrailLevel[])=>void;initialPracticePreparation?:PblPracticeSnapshot;onOpenReference?:(reference:ObjectReference,expectedDocumentSha?:string)=>void};
/** A form belongs to one page/object and one acknowledged workspace epoch. */
export function CanonicalTeachingSpace(props:TeachingProps) {
  const working=useOptionalCoreWorkingState();
  const recoveryOwner=useDraftOwner("retained-teaching");
  useDraftRecoverySource(recoveryOwner, "保留的教学草稿", () => Object.entries(working?.state.teaching_drafts ?? {}).filter(([, value]) => value.pending_record || value.preparation_attempt || teachingMetadataProtected(value) || ((value.form.content || value.form.purpose) && JSON.stringify({purpose:value.form.purpose,content:value.form.content}) !== value.saved_preparation)).map(([key, value]) => ({ label: `教学 · ${key}`, text: JSON.stringify(value, null, 2) })));
  if(working&&(!working.server||working.server.recovery_requires_confirmation||working.status==="blocked"))return <section aria-label="教学草稿保全">{!(props.pageId==="16"&&props.embeddedExchange)&&<PageHeader sideglassStage eyebrow="学习库" title={({ "08":"学习目标与资料","09":"讲解方案与预览","10":"学习内容与版本","11":"复述练习","12":"反馈与修订" } as Record<string,string>)[props.pageId??"08"]??"教学旅程"} actions={props.parentReturn}/>}<p role="status">{working.error??"请检查并恢复草稿，正文不会自动提交。"}</p>{Object.entries(working.state.teaching_drafts??{}).map(([key,draft])=><label key={key}>保留的教学正文 {key}<textarea readOnly value={draft.form.content}/></label>)}</section>;
  return <TeachingEditor key={working?`${working.server!.workspace_id}:${working.server!.restore_epoch}:${props.pageId??"08"}:${props.initialItemKey??""}`:undefined} {...props}/>;
}
/** Manual records share one canonical Core state; a record never constitutes a score. */
function TeachingEditor({pageId="08", embeddedExchange, onOpenTeachingExchange, parentReturn, libraryTabs, onPracticeItem, onOpenPage, onTrail, initialItemKey, initialPracticePreparation, onOpenReference}:TeachingProps) {
  const working=useOptionalCoreWorkingState(),draftKey=`${pageId}:${initialItemKey??""}`;
  const retained=working?.state.teaching_drafts?.[draftKey];
  const reading=useCoreReadingPlace();
  const workspace=reading?.snapshot?.workspace_id,restoreEpoch=reading?.snapshot?.restore_epoch;
  const standalone=reading===null;
  const [journey,setJourney]=useState<LearningJourneyTarget>();
  const [returnedCourse,setReturnedCourse]=useState<LearningJourneyTarget>();
  const [courseRead,setCourseRead]=useState(0);
  useEffect(()=>{setReturnedCourse(undefined);},[pageId,initialItemKey,workspace,restoreEpoch]);
  const [journeyFailure,setJourneyFailure]=useState<{error:unknown}|null>(null);
  const journeyEpoch=useRef(0);
  const [journeyRetry,retryJourney]=useState(0);
  const journeyAlert=useRef<HTMLParagraphElement>(null);
  const revealFailure=useRef(false);
  useLayoutEffect(()=>{
    if(!journeyFailure||!revealFailure.current)return;
    revealFailure.current=false;
    const alert=journeyAlert.current;
    if(!alert || alert.closest("[hidden],[inert],[aria-hidden=true]") ||
       (document.activeElement!==document.body && document.activeElement!==alert))return;
    alert.focus({preventScroll:true});
    alert.scrollIntoView?.({block:"center",inline:"nearest",behavior:"instant"});
  },[journeyFailure]);
  const [listing,setListing]=useState(false);
  const [editing,setEditing]=useState(Boolean(retained?.pending_record || retained?.preparation_attempt));
  const practiceVisible=useContext(LearningContentVisible) && !listing;
  const [checkingPractice,setCheckingPractice]=useState(false);
  const practiceRoot=useRef<HTMLDivElement>(null);
  const parkedFocus=useRef<HTMLElement|null>(null);
  const verifiedPractice=useRef(false);
  useLayoutEffect(()=>{
    if(checkingPractice)return;
    const prior=parkedFocus.current;parkedFocus.current=null;
    if(prior?.isConnected && prior.getClientRects().length && document.activeElement===document.body)
      prior.focus({preventScroll:true});
  },[checkingPractice]);
  function recheckArchive() {
    revealFailure.current = true;
    setJourney(undefined);
    retryJourney(value => value + 1);
  }
  function withholdPractice(error:unknown) {
    if(verifiedPractice.current)revealFailure.current=true;
    verifiedPractice.current=false;
    setCheckingPractice(false);
    ++journeyEpoch.current;
    setJourney(undefined);
    setReturnedCourse(undefined);
    setJourneyFailure({error});
  }
  const currentPracticeHeading=useRef<HTMLHeadingElement>(null);
  function returnCourse(key:string,knowledgeId:string,knowledgeVersion:string) {
    if(!journey?.course||journey.item_key!==key||journey.knowledge_id!==knowledgeId||journey.knowledge_version!==knowledgeVersion||knowledgeVersion!==knowledgeId)return;
    focusNext.current="source";
    setReturnedCourse(journey);setCourseRead(value=>value+1);
  }
  const [items,setItems]=useState<RecordView[]>([]), [cursor,setCursor]=useState<string|null>(null), [loaded,setLoaded]=useState(false);
  const [listLoading,setListLoading]=useState(true), [listFailure,setListFailure]=useState<{kind:"incompatible"|"unavailable";error:unknown}|null>(null);
  const exchangePage=pageId==="16", embedded=exchangePage&&embeddedExchange;
  const [selected,setSelected]=useState<RecordView|null>(null), [draft,setDraft]=useState(()=>retained?.form??blank(kinds[pageId]?.[0] ?? "observation"));
  const [comparison,setComparison]=useState<{owner:RecordView;basis:RecordView;page:string;generation:number}>();
  const [knowledge,setKnowledge]=useState<Knowledge|null>(()=>retained?.knowledge_id?{knowledge_id:retained.knowledge_id,head:"上次选择的知识 · 保存前请核对"}:null), [query,setQuery]=useState(""), [results,setResults]=useState<Knowledge[]>([]);
  const [courses,setCourses]=useState<Course[]>([]), [courseId,setCourseId]=useState<string|null>(retained?.course_id??null), [itemKey,setItemKey]=useState<string|null>(retained?.item_key??null), [assessmentId,setAssessmentId]=useState<string|null>(retained?.assessment_id??null);
  const [courseMessage,setCourseMessage]=useState("文字记录可不选课程。");
  const [courseCursor,setCourseCursor]=useState<string|null>(null), [courseFailure,setCourseFailure]=useState(false);
  const consumedCourseCursors=useRef(new Set<string>());
  const [preparation,setPreparation]=useState<{document_id:string;version:number;title:string}|null>(retained?.preparation??null), [savedPreparation,setSavedPreparation]=useState(retained?.saved_preparation??"");
  const [fixedPreparation,setFixedPreparation]=useState(false);
  // A completion notice belongs to the form that was actually acknowledged.
  const [noticeForm,setNoticeForm]=useState<typeof draft|null>(null);
  const [registeredBlank,setRegisteredBlank]=useState(false);
  useEffect(()=>{if(draft.content||draft.purpose)setRegisteredBlank(false);},[draft.content,draft.purpose]);
  const preparationChanged=Boolean(draft.purpose||draft.content||preparation&&!registeredBlank)&&
    JSON.stringify({purpose:draft.purpose,content:draft.content})!==savedPreparation;
  const [practiceOrigin,setPracticeOrigin]=useState<{recordId:string;source:NonNullable<Awaited<ReturnType<typeof resolvePracticeSource>>>}>();
  const [preparationRows,setPreparationRows]=useState<DocumentSummaryDto[]>([]), [preparationCursor,setPreparationCursor]=useState<string|null>(null), [preparationListed,setPreparationListed]=useState(false);
  const documentLease=useDocumentWriteLease(preparation?.document_id);
  const dirtyOwner=useDraftOwner("teaching");
  const [parent,setParent]=useState<RecordView|null>(retained?.parent??null), [busy,setBusy]=useState(false), [message,setMessage]=useState(retained?"已恢复草稿，保存时会核对来源和父记录。":""), [failure,setFailure]=useState<{text:string;error:unknown}|null>(null);
  const [pending,setPending]=useState(Boolean(retained?.pending_record)), [withdrawReason,setWithdrawReason]=useState(""), [withdrawDialog,setWithdrawDialog]=useState(false);
  const [originalExchange,setOriginalExchange]=useState<File|null>(null);
  const [bundle,setBundle]=useState<ExchangeBundle|null>(null), [preview,setPreview]=useState<{record_count:number;duplicate_count:number;package_sha256:string}|null>(null), [exchangeDialog,setExchangeDialog]=useState(false), [practice,setPractice]=useState(false);
  const lock=useRef(false), epoch=useRef(0), listEpoch=useRef(0), fileEpoch=useRef(0);
  const createAttempt=useRef<TeachingRecord|null>(retained?.pending_record??null), withdrawalAttempt=useRef<{schema:"archeaxis.teaching-withdrawal/v2";withdrawal_id:string;record_id:string;reason:string}|null>(null);
  const preparationAttempt=useRef<PreparationAttempt|null>(retained?.preparation_attempt??null);
  // A confirmed collision is not an unknown ACK. The original Core preparation journal is immutable.
  const [preparationConflict,setPreparationConflict]=useState<{id:string;version:number}|null>(null);
  const [copiedPreparation,setCopiedPreparation]=useState<{snapshot:string;id:string;digest:string}|null>(null);
  const conflict=preparationConflict && preparationAttempt.current?.operation==="document_draft"
    && preparationAttempt.current.payload.document_id===preparationConflict.id ? preparationConflict : null;
  const journalBaseline=useRef<string|null>(null);
  // Suppress the blank/new record left after exact domain readback, but never suppress a later changed binding or attribute.
  const acknowledgedMetadata=useRef<string|null>(null);
  const editor=useRef<HTMLElement>(null), issueId=useId();
  const [issue,setIssue]=useState<{field:TeachingField;reason:string}|null>(null);
  // A journal can be frozen before teaching_create. A restored journal stays uncertain.
  const [beforeDispatch,setBeforeDispatch]=useState(false);
  const practiceEntry=Object.values(practiceActions).find(action=>draft.purpose===`外部实践 · ${action.label}`);
  const parentRequired=teachingParentRequired(draft.kind)||Boolean(practiceEntry?.parents.length);
  function incomplete(field:TeachingField,reason:string){setIssue({field,reason});}
  function fieldProps(field:TeachingField){
    return field===issue?.field?{"aria-invalid":true,"aria-describedby":issueId,onChangeCapture:()=>setIssue(null)} as const:{};
  }
  function explain(...fields:TeachingField[]){
    return issue&&fields.includes(issue.field)?<p id={issueId} role="alert" className="stitch-teaching-failure" style={{gridColumn:"1 / -1"}}>内容记录未提交，{issue.reason}</p>:null;
  }
  useLayoutEffect(()=>{
    if(!issue||busy)return;
    const field=editor.current?.querySelector<HTMLElement>(`[aria-describedby="${issueId}"]`);
    const properties=field?.closest("details");
    if(properties)properties.open=true;
    field?.focus();
  },[issue,issueId,busy]);
  function teachingSnapshot():TeachingDraft {return {page_id:pageId as TeachingDraft["page_id"],context_item_key:initialItemKey??null,form:structuredClone(draft),knowledge_id:knowledge?.knowledge_id??null,course_id:courseId,item_key:itemKey,assessment_id:assessmentId,parent:parent?structuredClone(parent):null,preparation:preparation?{...preparation}:null,saved_preparation:savedPreparation,pending_record:createAttempt.current?structuredClone(createAttempt.current):null,...(preparationAttempt.current?{preparation_attempt:structuredClone(preparationAttempt.current)}:{})};}
  const metadata=teachingMetadata(teachingSnapshot());
  const metadataProtected=teachingDraftNeedsProtection(metadata)&&JSON.stringify(metadata)!==acknowledgedMetadata.current;
  useDraftRecoverySource(dirtyOwner, "教学当前原稿", () => (preparationChanged || metadataProtected || createAttempt.current || preparationAttempt.current || withdrawReason || withdrawalAttempt.current) ? [{ label: `教学当前输入 · ${pageId}`, text: JSON.stringify({ draft: teachingSnapshot(), ...(withdrawReason || withdrawalAttempt.current ? { withdrawal_reason: withdrawReason, pending_withdrawal: withdrawalAttempt.current } : {}) }, null, 2) }] : []);
  useEffect(()=>{
    if(!working||pageId==="16")return;
    const entry=teachingSnapshot(),json=JSON.stringify(entry);
    if(journalBaseline.current===json||!entry.form.content&&!entry.form.purpose&&!entry.pending_record&&!entry.preparation_attempt&&!retained&&!metadataProtected)return;
    try{working.session.rememberTeachingDraft(draftKey,entry);journalBaseline.current=json;}catch(error){report("教学草稿未保全，请保留当前正文。",error);}
  },[draft,knowledge,courseId,itemKey,assessmentId,parent,preparation,savedPreparation,pending,metadataProtected,working?.session,draftKey]);
  const currentSelection=useRef<string|null>(null), currentBundle=useRef<ExchangeBundle|null>(null);
  function note(text:string,appliesTo:typeof draft|null=null) {setNoticeForm(appliesTo);setMessage(text);setFailure(null);}
  function report(text:string,error:unknown) {setMessage("");setFailure({text,error});}
  function merge(item:RecordView) {setItems(previous=>[item,...previous.filter(row=>row.record.record_id!==item.record.record_id)]);}
  async function load(next?:string) {
    const request=++listEpoch.current;
    setListLoading(true);setListFailure(null);setLoaded(false);
    setComparison(undefined);
    let decoding=false;
    try { const raw=await coreCommand<RecordPage>("teaching_list",next?{cursor:next}:{});
      decoding=true;const value=object(raw);
      if(!Array.isArray(value.items) || !(value.next_cursor===null || typeof value.next_cursor==="string")) throw new Error("invalid teaching page");
      const rows=value.items.map(view); if(new Set(rows.map(item=>item.record.record_id)).size!==rows.length) throw new Error("duplicate teaching page");
      if(request===listEpoch.current) {setItems(previous=>next?[...previous,...rows.filter(item=>!previous.some(row=>row.record.record_id===item.record.record_id))]:rows);setCursor(value.next_cursor as string|null);setLoaded(true);}
    } catch(error) {if(request===listEpoch.current){
      // Keep only the previous verified list; an unreadable response never means empty.
      const incompatible=decoding||error instanceof ApiError&&error.code==="incompatible";
      setListFailure({kind:incompatible?"incompatible":"unavailable",error});
    }}finally{if(request===listEpoch.current)setListLoading(false);}
  }
  useEffect(()=>{void load();return()=>{epoch.current++;listEpoch.current++;fileEpoch.current++;};},[]);
  useEffect(()=>{epoch.current++;setIssue(null);if(!working&&!createAttempt.current){setDraft(previous=>({...previous,kind:kinds[pageId]?.[0] ?? previous.kind}));}setPractice(Boolean(initialItemKey&&["11","12"].includes(pageId)));},[pageId,initialItemKey]);
  useLayoutEffect(()=>{
    setJourneyFailure(null);
    if(!initialItemKey||!["11","12"].includes(pageId)){verifiedPractice.current=false;setCheckingPractice(false);setJourney(undefined);return;}
    const scope=standalone?"standalone":workspace&&restoreEpoch?{workspace_id:workspace,restore_epoch:restoreEpoch}:undefined;
    const verify=()=>{
      const request=++journeyEpoch.current;
      const focused=document.activeElement;
      if(focused instanceof HTMLElement && practiceRoot.current?.contains(focused))parkedFocus.current=focused;
      setCheckingPractice(verifiedPractice.current);
      // Discard read-only history immediately. Keep a live editor mounted behind
      // the access check so that validation cannot erase a draft or replay a write.
      setJourney(previous=>previous?.item_key===initialItemKey&&!previous.archivedReview?previous:undefined);
      void resolveLearningJourney(initialItemKey,coreCommand,scope).then(target=>{
        if(request!==journeyEpoch.current)return;
        revealFailure.current=false;
        verifiedPractice.current=true;
        setJourney(target);
        setReturnedCourse(previous=>previous?.item_key===target.item_key && previous.knowledge_id===target.knowledge_id
          && previous.assessment_id===target.assessment_id ? target : undefined);
        setCheckingPractice(false);
      }).catch(error=>{
        if(request===journeyEpoch.current)withholdPractice(error);
      });
    };
    const recheck=()=>{if(practiceVisible && verifiedPractice.current && document.visibilityState!=="hidden")verify();};
    const invalidate=()=>{
      verifiedPractice.current=false;journeyEpoch.current++;setCheckingPractice(false);
      setJourney(undefined);setReturnedCourse(undefined);
    };
    window.addEventListener("workspace-invalidated",invalidate);
    window.addEventListener("focus",recheck);
    document.addEventListener("visibilitychange",recheck);
    if(practiceVisible)verify();
    return ()=>{
      journeyEpoch.current++;
      window.removeEventListener("workspace-invalidated",invalidate);
      window.removeEventListener("focus",recheck);
      document.removeEventListener("visibilitychange",recheck);
    };
  },[initialItemKey,pageId,standalone,workspace,restoreEpoch,journeyRetry,practiceVisible]);
  useEffect(()=>{const dirty=preparationChanged||metadataProtected||pending;window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:dirtyOwner,dirty}}));},[preparationChanged,metadataProtected,pending,dirtyOwner]);
  useEffect(()=>()=>{window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:dirtyOwner,dirty:false}}));},[dirtyOwner]);
  useEffect(()=>{onTrail?.(selected?[{id:`teaching:${selected.record.record_id}`,label:names[selected.record.kind],region:"teaching"}]:[]);},[selected,onTrail]);
  async function run(task:(request:number)=>Promise<void>,failureText?:()=>string|undefined) {
    if(lock.current)return;
    lock.current=true;setBusy(true);setMessage("");setFailure(null);setIssue(null);
    const request=epoch.current;
    try{await task(request);}
    catch(error){if(request===epoch.current)report(failureText?.()??"操作未确认完成，请保留正文并检查结果。",error);}
    finally{lock.current=false;setBusy(false);}
  }
  function changeSelection() {epoch.current++;setSelected(null);setComparison(undefined);currentSelection.current=null;setAssessmentId(null);setPractice(false);withdrawalAttempt.current=null;setWithdrawDialog(false);}
  const recordTitle=useRef<HTMLHeadingElement>(null);
  const historyOpen=useRef<{item:RecordView;trigger:HTMLButtonElement}|null>(null);
  useLayoutEffect(()=>{
    const request=historyOpen.current;
    if(!request)return;
    historyOpen.current=null;
    // Only a history read may move focus. Keep a later choice or a parked view undisturbed.
    const title=recordTitle.current;
    if(request.item!==selected||!title?.isConnected||!request.trigger.isConnected||
      (document.activeElement!==request.trigger&&document.activeElement!==document.body)||
      title.closest("[hidden],[inert],[aria-hidden=true],[data-sideglass-active-view=false],details:not([open])"))return;
    title.focus({preventScroll:true});
    title.scrollIntoView?.({block:"start",inline:"nearest",behavior:"instant"});
  },[selected]);
  async function open(row:RecordView,trigger:HTMLButtonElement) {
    if(lock.current||pending)return;
    changeSelection();
    const request=epoch.current;
    currentSelection.current=row.record.record_id;
    await run(async()=>{
      const saved=view(await coreCommand<RecordView>("teaching_get",{record_id:row.record.record_id}));
      if(saved.record.record_id!==row.record.record_id||(!exchangePage&&saved.content_sha256!==row.content_sha256))throw new Error("teaching identity changed");
      if(request!==epoch.current)return;
      historyOpen.current={item:saved,trigger};
      setSelected(saved);merge(saved);note("已读取实际教学记录；此记录不计分。");
    });
  }
  // Parent links are record IDs, not an assertion that two bodies are
  // successive drafts. Compare only the actual stored, version-bound pair.
  async function compareStored(row:RecordView) {
    const id=row.record.parent_id;
    if(!id||exchangePage||lock.current||row.withdrawn||pending||listLoading)return;
    const generation=listEpoch.current;
    const listed=items.find(item=>item.record.record_id===id);
    await run(async request=>{
      const [again,basis]=(await Promise.all([row.record.record_id,id].map(record_id=>
        coreCommand<RecordView>("teaching_get",{record_id})))).map(view);
      if(request!==epoch.current||generation!==listEpoch.current||currentSelection.current!==row.record.record_id)return;
      if(again.withdrawn||again.content_sha256!==row.content_sha256||!sameValue(again.record,row.record)||
        basis.withdrawn||basis.record.record_id!==id||!parents[row.record.kind]?.includes(basis.record.kind)||
        (listed&&(listed.content_sha256!==basis.content_sha256||!sameValue(listed.record,basis.record)))||
        basis.record.knowledge_id!==row.record.knowledge_id||basis.record.knowledge_version!==row.record.knowledge_version||
        basis.record.course_id!==row.record.course_id)throw new Error("teaching comparison pins changed");
      setComparison({owner:row,basis,page:pageId,generation});
    },()=>"无法核对两条记录的关联与版本，请刷新内容记录。原文和草稿已保留。");
  }
  const assetRequest=useResourceLanding(pageId);
  useEffect(()=>{
    if(assetRequest?.kind!=="teaching"||assetRequest.page!==pageId)return;
    // The practice list hides the saved record and its verification notice.
    // This explicit resource visit opens that record without starting a practice.
    if(pageId==="11"||pageId==="12")setEditing(true);
    if(lock.current||pending||preparationChanged||metadataProtected||withdrawDialog){
      note("请先核对当前编辑与待确认的操作，再从我的资源打开。");return;
    }
    let live=true;
    const {recordId,hash}=assetRequest;
    setSelected(null);
    currentSelection.current=null;
    note("正在核对所选学习记录…");
    const request=epoch.current;
    void (async()=>{
      try {
        const saved=view(await coreCommand<RecordView>("teaching_get",{record_id:recordId}));
        if(!live||request!==epoch.current||lock.current)return;
        if(saved.record.record_id!==recordId||saved.content_sha256!==hash||saved.withdrawn||
            !(kinds[pageId]??[]).includes(saved.record.kind))throw new Error("teaching identity changed");
        currentSelection.current=recordId;
        setSelected(saved);merge(saved);setPractice(false);
        note("已读取实际教学记录；此记录不计分。");
      } catch {
        if(live&&request===epoch.current)note("未能核对指定的教学记录，请返回我的资源刷新。");
      }
    })();
    return ()=>{live=false;};
  },[assetRequest,pageId]);
  function beginChild(row:RecordView) {
    if(lock.current||pending)return;
    const allowed=parents[draft.kind];if(row.withdrawn || !allowed?.includes(row.record.kind)){note("请选择类型匹配且未撤回的父记录。");return;}
    changeSelection();clearCourseCatalog();setParent(row);setKnowledge({knowledge_id:row.record.knowledge_id,head:`沿用“${row.record.purpose}”的知识`});setCourseId(row.record.course_id);setItemKey(null);setAssessmentId(null);note("已沿用父记录的知识和课程版本，新记录尚未保存。");
  }
  async function preparePractice(action:PracticeAction,basis:RecordView|null) {
    if(lock.current||pending||preparationAttempt.current)return;
    if(preparationChanged){note("当前文字尚未保存，请先保存准备正文或当前记录。");return;}
    const allowed:readonly string[]=practiceActions[action].parents;
    if(allowed.length&&(!basis||basis.withdrawn||!allowed.includes(basis.record.kind))){note("请先选择此实践步骤对应的已保存记录。");return;}
    await run(async request=>{
      let confirmed:RecordView|null=null;
      if(basis){confirmed=view(await coreCommand("teaching_get",{record_id:basis.record.record_id}));
        if(confirmed.withdrawn||!sameValue(confirmed.record,basis.record)||confirmed.content_sha256!==basis.content_sha256)throw new Error("实践依据与所选固定记录不同；原输入保留。");}
      if(request!==epoch.current)return;
      const content=practiceDraft(action);setDraft({...blank(content.kind),...content,feedback_class:content.kind==="feedback"?"expression_fit":null});
      setParent(confirmed);if(confirmed)setKnowledge({knowledge_id:confirmed.record.knowledge_id,head:`沿用“${confirmed.record.purpose}”的知识`});
      clearCourseCatalog();setCourseId(confirmed?.record.course_id??null);setItemKey(null);setAssessmentId(null);setPreparation(null);setSavedPreparation("");
      setSelected(null);currentSelection.current=null;setPractice(false);
      note("已准备实践文字草稿，请补充实际过程或反馈后保存。");
    });
  }
  async function search() {await run(async request=>{const value=object(await coreCommand("search",{q:query,active_only:true}));if(!Array.isArray(value.items))throw new Error("invalid knowledge search");const found=value.items.map(object);if(found.some(row=>typeof row.knowledge_id!=="string"||typeof row.head!=="string"))throw new Error("invalid knowledge identity");if(request===epoch.current){setResults(found as Knowledge[]);note(found.length?"请选择并核对来源知识。":"没有匹配的来源知识。");}});}
  async function chooseKnowledge(row:Knowledge) {if(pending||lock.current)return;await run(async request=>{
    const saved=object(await coreCommand("knowledge_get",{id:row.knowledge_id}));
    if(saved.knowledge_id!==row.knowledge_id||!usableTeachingSource(draft.kind,saved))throw new Error("此知识状态不适用于当前记录类型；交付仍需 Core 核对当前接受状态。");
    if(request===epoch.current){
      // A failed read or a recheck of the same immutable knowledge must not erase old course/question/assessment pins.
      if(knowledge?.knowledge_id===row.knowledge_id){setKnowledge(row);note("已核对当前来源知识；原课程和题目关联保留。");return;}
      changeSelection();setKnowledge(row);setParent(null);setCourseId(null);setItemKey(null);clearCourseCatalog();
      note(saved.status==="candidate"?"已绑定未接纳的知识候选，内容未核验，不能正式交付。":"已核对来源知识的固定版本。保存记录不会改变掌握情况。");}
  });}
  function clearCourseCatalog() {
    setCourses([]);setCourseCursor(null);consumedCourseCursors.current.clear();setCourseFailure(false);
    setCourseMessage("课程可选，尚未读取；不影响文字记录。");
  }
  async function loadCourses(next?:string){
    if(!knowledge||pending||lock.current||(next!==undefined&&next!==courseCursor))return;
    await run(async request=>{
      setCourseFailure(false);
      try{
        const catalog=object(await coreCommand("course_list",next?{cursor:next}:{}));
        const cursor=catalog.next_cursor;
        if(!Array.isArray(catalog.items)||catalog.items.length>20||
          !(cursor===null||typeof cursor==="string"&&cursor.length>0)||
          (cursor!==null&&(!catalog.items.length||next!==undefined&&(cursor===next||consumedCourseCursors.current.has(cursor)))))
          throw new Error("invalid course catalog page");
        const rows=catalog.items.map(object);
        const ids=new Set(next?courses.map(row=>row.manifest_id):[]);
        for(const row of rows){
          if(typeof row.manifest_id!=="string"||!row.manifest_id||typeof row.title!=="string"||typeof row.stale!=="boolean"||ids.has(row.manifest_id))
            throw new Error("invalid course catalog identity");
          ids.add(row.manifest_id);
        }
        if(request!==epoch.current)return;
        if(next)consumedCourseCursors.current.add(next);else consumedCourseCursors.current.clear();
        const available=next?[...courses,...rows as Course[]]:rows as Course[];
        setCourses(available);setCourseCursor(cursor);
        setCourseMessage(`已读取 ${available.length} 门课程${cursor?"，尚有更多课程可读取":""}；选择后仍需核对固定知识绑定。`);
      }catch{
        if(request===epoch.current){
          setCourseFailure(true);
          setCourseMessage(next?"更多课程读取失败；已读取课程、原绑定和草稿保留，可重试。":
            "可选课程暂时无法读取，已读取课程、知识和草稿仍保留，可不选课程保存。");
        }
      }
    });
  }
  async function chooseCourse(id:string) {if(pending||lock.current)return;if(!id){setCourseId(null);setItemKey(null);setAssessmentId(null);return;}await run(async request=>{const saved=object(await coreCommand("course_get",{course_id:id})),manifest=object(saved.manifest);if(saved.stale!==false||manifest.manifest_id!==id||!Array.isArray(saved.bindings)||!Array.isArray(manifest.artifacts))throw new Error("invalid course binding");const bindings=saved.bindings.map(object);if(!knowledge||!bindings.some(row=>row.knowledge_id===knowledge.knowledge_id&&row.knowledge_version===knowledge.knowledge_id))throw new Error("course is bound to different knowledge");const artifact=manifest.artifacts.map(object).find(row=>row.artifact_type==="lesson"&&row.renderer==="native-lesson");if(!artifact||typeof artifact.artifact_id!=="string")throw new Error("no native lesson");if(request===epoch.current){const nextItem=`course:${id}:artifact:${artifact.artifact_id}`;
      // Commit the new binding only after an exact non-stale course read. Preserve the assessment when the rechecked course and item are identical.
      if(courseId!==id||itemKey!==nextItem)setAssessmentId(null);setCourseId(id);setItemKey(nextItem);note("课程与知识版本已核对。尚未声明学习成绩。");}});}
  async function readAssessment() {if(!itemKey)return;await run(async request=>{const saved=object(await coreCommand("assessment_get",{item_key:itemKey}));if(saved.restricted===true||typeof saved.assessment_id!=="string"||!saved.assessment_id||saved.item_key!==itemKey||saved.knowledge_id!==knowledge?.knowledge_id||saved.knowledge_version!==knowledge?.knowledge_id)throw new Error("assessment item or knowledge mismatch");if(request===epoch.current){setAssessmentId(saved.assessment_id);note("已核对关联题目，复述记录不计分。");}});}
  async function savePreparation() {try{await documentLease.write(savePreparationDocument);}catch(error){report("此文档视图未保存，请保留正文。",error);}}
  function newPreparation() {
    if(lock.current||pending)return;
    if(preparationAttempt.current){note("上次准备正文保存尚未确认；请先重试同一请求，当前文字保留。");return;}
    setPreparation(null);setFixedPreparation(false);setSavedPreparation("");note("当前用途与正文保留为新准备草稿，再次保存将新建文档并保留原件。");
  }
  async function listPreparations(more=false) {
    await run(async request=>{
      const page=assertCoreDto<DocumentsListDto>("DocumentsListDto",await coreCommand("documents_list",more&&preparationCursor?{cursor:preparationCursor}:{}));
      if(new Set(page.documents.map(doc=>doc.document_id)).size!==page.documents.length)throw new Error("duplicate document identity");
      if(request===epoch.current){setPreparationRows(previous=>more?[...previous,...page.documents.filter(doc=>!previous.some(row=>row.document_id===doc.document_id))]:page.documents);setPreparationCursor(page.next_cursor);setPreparationListed(true);note("已读取本地文档列表。");}
    });
  }
  async function openPreparation(id:string,pin?:PblPracticeSnapshot) {
    if(lock.current||pending)return;
    if(preparationAttempt.current||preparationChanged){note("当前准备正文尚未保存或保存未确认；请先保存并读回，当前文字保留。");return;}
    setStageEditorRequested(true);
    await run(async request=>{
      const doc=pin?await readPracticeDocument(pin):assertCoreDto<DocumentDto>("DocumentDto",await coreCommand("document_get",{document_id:id}));
      if(doc.document_id!==id)throw new Error("preparation identity changed");
      const fixed=Boolean(pblPreparation(doc));
      if(pin&&!fixed)throw new Error("准备正文缺少固定里程碑。");
      if(fixed&&pageId!=="08")throw new Error("请在学习目标与资料打开里程碑准备正文。");
      const content=preparationText(doc);
      if(request!==epoch.current)return;
      setFixedPreparation(fixed);
      if(fixed){
        setDraft({...blank("requirement"),purpose:doc.title,content});
        setParent(null);setKnowledge(null);clearCourseCatalog();setCourseId(null);setItemKey(null);setAssessmentId(null);
        note("已读回固定里程碑准备正文，请补充来源知识和需求。");
      }else{
        setDraft(previous=>({...previous,purpose:doc.title,content}));
        note(`准备正文已从本地文档重开，当前为第 ${doc.version} 版。`);
      }
      setPreparation({document_id:id,version:doc.version,title:doc.title});setSavedPreparation(JSON.stringify({purpose:doc.title,content}));
    });
  }
  async function savePreparationDocument() {
    await run(async request=>{
      if(fixedPreparation)throw new Error("里程碑准备正文为固定来源；可以另存新的学习目标记录。");
      const retrying=Boolean(preparationAttempt.current);
      const current=preparation&&!preparationAttempt.current
        ?assertCoreDto<DocumentDto>("DocumentDto",await coreCommand("document_get",{document_id:preparation.document_id})):null;
      if(current&&pblPreparation(current)){setFixedPreparation(true);throw new Error("里程碑准备正文为固定来源；可以另存新的学习目标记录。");}
      if(request!==epoch.current)return;
      const editor_json=practicePreparationEditor(draft.content);
      const currentSnapshot=JSON.stringify({purpose:draft.purpose,content:draft.content});
      const attempt:PreparationAttempt=preparationAttempt.current??(preparation
        ?{operation:"document_draft",payload:{document_id:preparation.document_id,body:{expected_version:preparation.version,editor_json}},snapshot:currentSnapshot,persistedPurpose:savedPreparation?JSON.parse(savedPreparation).purpose:"",expectedTitle:preparation.title}
        :{operation:"document_create",payload:{body:{create_request_id:boundedId("preparation"),title:draft.purpose.trim()||"教学准备草稿",editor_json}},snapshot:currentSnapshot,persistedPurpose:draft.purpose,expectedTitle:draft.purpose.trim()||"教学准备草稿"});
      const journal={...teachingSnapshot(),preparation_attempt:structuredClone(attempt)};
      if(working)working.session.rememberTeachingDraft(draftKey,journal);
      preparationAttempt.current=attempt;
      if(working){const ack=await working.session.flush();if(!sameValue(ack.state.teaching_drafts?.[draftKey]?.preparation_attempt,attempt))throw new Error("preparation journal not acknowledged");}
      const snapshot=attempt.snapshot;
      const expectedId=attempt.operation==="document_create"?await documentRequestIdentity(attempt.payload.body.create_request_id):attempt.payload.document_id;
      const expectedVersion=attempt.operation==="document_create"?1:attempt.payload.body.expected_version+1;
      const nodes=attempt.payload.body.editor_json.content;
      const texts=nodes.map(node=>(node.content??[]).map(child=>child.text).join(""));
      function verified(value:unknown):DocumentDto {
        const doc=assertCoreDto<DocumentDto>("DocumentDto",value);
        if(doc.document_id!==expectedId||doc.version!==expectedVersion||!/^[a-f0-9]{64}$/.test(doc.content_sha256)||doc.source_id!==null||doc.source_revision!==null
          ||doc.title!==attempt.expectedTitle
          ||!sameValue(doc.editor_json,attempt.payload.body.editor_json)||doc.text_projection!==texts.filter(text=>text.length>0).join("\n")
          ||doc.blocks.length!==nodes.length||doc.blocks.some((block,index)=>block.block_id!==nodes[index].attrs.block_id||block.kind!=="paragraph"||block.ordinal!==index||block.text_projection!==texts[index]||block.codec_status!=="known"||!sameValue(block.node_json,nodes[index])))throw new Error("preparation snapshot mismatch");
        return doc;
      }
      if(request!==epoch.current)return;
      let result:DocumentDto;
      if(attempt.operation==="document_draft"){
        const head=current??assertCoreDto<DocumentDto>("DocumentDto",await coreCommand("document_get",{document_id:expectedId}));
        if(head.document_id!==expectedId)throw new Error("preparation identity changed");
        try {
          if(head.version>=expectedVersion)result=verified(head.version===expectedVersion?head:await coreCommand("document_version",{document_id:expectedId,version:expectedVersion}));
          else if(retrying)throw new Error("上次提交结果尚未确认，只读核对，没有重发。");
          else result=verified(await coreCommand(attempt.operation,structuredClone(attempt.payload)));
        }catch(error){
          // Only an exact immutable target with a different body proves that our write cannot own that version.
          const pinned=await coreCommand("document_version",{document_id:expectedId,version:expectedVersion}).then(v=>assertCoreDto<DocumentDto>("DocumentDto",v)).catch(()=>null);
          if(pinned&&pinned.document_id===expectedId&&pinned.version===expectedVersion&&/^[a-f0-9]{64}$/.test(pinned.content_sha256)
            && !sameValue(pinned.editor_json,attempt.payload.body.editor_json)){
            if(request===epoch.current&&preparationAttempt.current===attempt){setPreparationConflict({id:expectedId,version:expectedVersion});note("");}
            return;
          }
          throw error;
        }
      }else if(retrying){
        result=verified(await coreCommand("document_version",{document_id:expectedId,version:1}));
      }else result=verified(await coreCommand(attempt.operation,structuredClone(attempt.payload)));
      const readback=verified(await coreCommand("document_get",{document_id:expectedId}));
      if(readback.content_sha256!==result.content_sha256||readback.title!==result.title)throw new Error("preparation readback mismatch");
      if(request!==epoch.current)return;
      const nextPreparation={document_id:result.document_id,version:result.version,title:result.title},nextSaved=JSON.stringify({purpose:attempt.persistedPurpose,content:JSON.parse(snapshot).content});
      if(working){
        if(!await working.session.finishTeachingPreparation(draftKey,attempt,nextPreparation,nextSaved))throw new Error("preparation intent changed; retained");
        const current=working.session.getSnapshot().state.teaching_drafts?.[draftKey];
        const finished:TeachingDraft={...journal,preparation:nextPreparation,saved_preparation:nextSaved};delete finished.preparation_attempt;
        journalBaseline.current=JSON.stringify(current??finished);
      }
      if(request===epoch.current){
        setPreparation(nextPreparation);setSavedPreparation(nextSaved);preparationAttempt.current=null;
        // A retry acknowledges the original snapshot, never text typed after the lost reply.
        note(currentSnapshot!==snapshot?"":JSON.parse(snapshot).purpose!==attempt.persistedPurpose
          ?"用途改动仍留在当前表单，未重命名已保存文档。":"正文草稿已保存并核对，教学记录需另行保存。",draft);
      }
    });
  }
  async function copyConflictingPreparation() {
    if(!working||!conflict||!draft.content.trim()&&!working.state.pending_original)return;
    const route=conflict,snapshot=JSON.stringify([draft.purpose,draft.content]);
    if(copiedPreparation?.snapshot===snapshot)return;
    await run(async request=>{
      const pendingOriginal=working.session.getSnapshot().state.pending_original;
      let title=draft.purpose.trim()||"教学准备正文副本",text=draft.content;
      if(pendingOriginal){
        title=pendingOriginal.title;
        // The request is recoverable even when the user has edited again after an unknown ACK.
        text=pendingOriginal.editor_json.content.map(n=>(n.content??[]).map(t=>t.text??"").join("")).join("\n");
      }
      const editor_json=practicePreparationEditor(text,i=>"copy_"+i);
      if(new TextEncoder().encode(title).length>512)throw new Error("用途过长，可先下载本人原文。");
      const create_request_id="teaching_copy_"+await sha256(new TextEncoder().encode(JSON.stringify([draftKey,route.id,route.version,title,text])));
      const body={create_request_id,title,editor_json},id=await documentRequestIdentity(create_request_id);
      if(pendingOriginal&&!sameValue(pendingOriginal,body))throw new Error("另一个新文档请求尚未核对，不覆盖它；可先下载本人原文。");
      if(id===route.id)throw new Error("副本不能复用原文档身份。");
      function exact(value:unknown) {
        const doc=assertCoreDto<DocumentDto>("DocumentDto",value);
        if(doc.document_id!==id||doc.version!==1||doc.title!==title||doc.source_id!==null||doc.source_revision!==null||!/^[a-f0-9]{64}$/.test(doc.content_sha256)
          ||!sameValue(doc.editor_json,editor_json)||preparationText(doc)!==text)throw new Error("新文档 V1 读回与本人原文不符。");
        return doc;
      }
      // An outstanding original request is *read only*: never dispatch again after an unknown write.
      let ack:DocumentDto|undefined;
      if(!pendingOriginal){await working.session.stageOriginal(body);ack=exact(await coreCommand("document_create",{body}));}
      const read=exact(await coreCommand("document_version",{document_id:id,version:1}));
      if(ack&&ack.content_sha256!==read.content_sha256)throw new Error("新文档 V1 摘要不一致。");
      await working.session.finishOriginal(body);
      if(request===epoch.current){
        if(title===(draft.purpose.trim()||"教学准备正文副本")&&text===draft.content)setCopiedPreparation({snapshot,id,digest:read.content_sha256});
        else note("上次另存的独立文档 V1 已读回；当前输入与副本不同，尚未另存。");
      }
    },()=>"副本尚未核对。不会覆盖旧正文；如无法核对，请下载本人原文。");
  }
  async function save() {
    let dispatched=Boolean(createAttempt.current)&&!beforeDispatch;
    await run(async request=>{
      if(preparationAttempt.current)return incomplete("content",conflict?"原准备冲突尚未解决。可下载本人原文或另存独立文档。":"请先重试保存准备正文。");
      let record=createAttempt.current;
      const readOnly=record!==null;
      if(!record){
        if(practiceEntry&&draft.kind!==practiceEntry.kind)return incomplete("kind",`请选择“${names[practiceEntry.kind]}”记录类型。`);
        const allowed:readonly Kind[]=practiceEntry?.parents.length?practiceEntry.parents:parents[draft.kind]??[];
        if(parentRequired&&!parent||parent&&(parent.withdrawn||!allowed.includes(parent.record.kind))){
          const options=allowed.map(kind=>names[kind]).join("或");
          return incomplete("parent",`请选择有效的父记录（${options}）。`);
        }
        if(draft.kind==="feedback"&&!draft.feedback_class)return incomplete("feedback","请选择反馈分类。");
        if(!knowledge)return incomplete("knowledge","请搜索并选择来源知识。");
        const purpose=draft.purpose.trim();
        if(!purpose)return incomplete("purpose","请填写用途。");
        if(draft.purpose.length>512||new TextEncoder().encode(purpose).length>512)return incomplete("purpose","请缩短用途（最多 512 字节）。");
        if(!draft.content.trim())return incomplete("content","请填写内容。");
        if(draft.content.length>65536||new TextEncoder().encode(draft.content).length>65536)return incomplete("content","请缩短内容（最多 65536 字节）。");
        // Compare only for validation. Keep the submitted text and its layout intact.
        const visibleText = (value:string) => value.replace(/[\s\p{Cf}]/gu, "");
        const contribution = visibleText(draft.content);
        if (!contribution || Object.values(practiceActions).some(action => visibleText(action.outline) === contribution))
          return incomplete("content","请补充本人的决定、过程或反馈。");
        const rubric=draft.rubric_version.trim();
        if(rubric&&!/^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,128}$/.test(rubric))return incomplete("rubric","请检查评测准则版本，限 128 位英文字母、数字、点、短横线或下划线。");
        if(draft.kind==="delivery"){
          const source=object(await coreCommand("knowledge_get",{id:knowledge.knowledge_id}));
          if(request!==epoch.current)return;
          if(source.knowledge_id!==knowledge.knowledge_id||!usableTeachingSource("delivery",source))return incomplete("parent","请选择绑定可交付知识的父记录。");
        }
        let content=draft.content;
        if(preparation&&(draft.kind==="requirement"||fixedPreparation||retained?.preparation?.document_id===preparation.document_id)){
          const doc=assertCoreDto<DocumentDto>("DocumentDto",await coreCommand("document_version",{document_id:preparation.document_id,version:preparation.version}));
          if(request!==epoch.current)return;
          if(doc.document_id!==preparation.document_id||doc.version!==preparation.version)throw new Error("固定准备正文身份已变化。");
          if(pblPreparation(doc)){
            if(draft.kind!=="requirement"||parent||draft.scope!=="personal"||draft.privacy!=="local_only")
              return incomplete(draft.kind!=="requirement"?"kind":parent?"parent":draft.scope!=="personal"?"scope":"privacy","固定里程碑只用于无父记录的个人本地学习目标记录。");
            if(contribution===visibleText(preparationText(doc)))return incomplete("content","请补充本人需求。");
            content=pblRequirementContent(doc,draft.content);
          }else if(fixedPreparation)throw new Error("已选准备正文缺少固定里程碑。");
        }
        if(request!==epoch.current)return;
        record={schema:"archeaxis.teaching-record/v2",record_id:boundedId("teaching"),kind:draft.kind,knowledge_id:knowledge.knowledge_id,knowledge_version:knowledge.knowledge_id,course_id:courseId,parent_id:parent?.record.record_id??null,purpose:draft.purpose.trim(),scope:draft.scope,privacy:draft.privacy,content,feedback_class:draft.kind==="feedback"?draft.feedback_class:null,assessment_id:draft.kind==="teach_back"?assessmentId:null,rubric_version:draft.rubric_version.trim()||null,assisted:draft.assisted,producer_kind:draft.producer_kind};
      }
      assertTeachingDto("TeachingRecord",record);
      const journal=teachingSnapshot();journal.pending_record=structuredClone(record);
      if(working)working.session.rememberTeachingDraft(draftKey,journal);
      createAttempt.current=record;setPending(true);setBeforeDispatch(!dispatched);
      if(working){const ack=await working.session.flush();if(!sameValue(ack.state.teaching_drafts?.[draftKey],journal))throw new Error("teaching draft journal not acknowledged");}
      if(request!==epoch.current)return; // A persisted draft is not authority to dispatch after its workspace/view changed.
      let saved:RecordView|null=null,duplicate=readOnly;
      if(!readOnly){dispatched=true;setBeforeDispatch(false);const receipt=object(await coreCommand<WriteReceipt>("teaching_create",{body:record}));saved=view(receipt.item);
        if(!sameValue(saved.record,record)||typeof receipt.duplicate!=="boolean")throw new Error("create identity or body changed");duplicate=receipt.duplicate;}
      const readback=view(await coreCommand("teaching_get",{record_id:record.record_id}));
      if(!sameValue(readback.record,record)||saved&&readback.content_sha256!==saved.content_sha256||readback.scoring_status!=="not_scored")throw new Error("teaching saved readback mismatch");
      if(request!==epoch.current)return;
      if(working&&!await working.session.finishTeachingDraft(draftKey,journal))throw new Error("teaching draft changed after save; retained");
      if(request===epoch.current){merge(readback);setSelected(readback);currentSelection.current=readback.record.record_id;const fixed=teachingPracticeText(record.content)!==record.content;const cleared={...journal,form:blank(record.kind),parent:null,pending_record:null,...(fixed?{preparation:null,saved_preparation:""}:{})};journalBaseline.current=JSON.stringify(cleared);acknowledgedMetadata.current=JSON.stringify(teachingMetadata(cleared));setRegisteredBlank(true);setDraft(cleared.form);setParent(null);if(fixed){setPreparation(null);setFixedPreparation(false);setSavedPreparation("");}createAttempt.current=null;setPending(false);setBeforeDispatch(false);note(duplicate?"已读回同一客户端记录，未重复创建。":"内容记录已保存；仍为不计分的个人记录。",cleared.form);}
    },()=>dispatched?undefined:createAttempt.current?"内容记录未提交，草稿保存未确认。":"内容记录未提交，请检查来源与草稿。");
  }
  async function releasePending() {
    if(!working||!createAttempt.current)return;
    await run(async request=>{
      const journal=teachingSnapshot();
      if(!await working.session.releaseTeachingDraft(draftKey,journal))throw new Error("冻结记录身份已变化；原文保留。");
      if(request!==epoch.current)return;
      createAttempt.current=null;setPending(false);setBeforeDispatch(false);journal.pending_record=null;journalBaseline.current=JSON.stringify(journal);
      note("已解除冻结，正文和来源可编辑，旧请求已停用，保存会新建记录。");
    });
  }
  async function exportSelected() {if(!selected)return;const target=selected;await run(async request=>{if(target.record.scope!=="manual_exchange"||target.record.privacy!=="authorized_export")throw new Error("record is not authorized for manual exchange");const value=await coreCommand<ExchangeBundle>("teaching_export",{record_id:target.record.record_id});const result=object(value);if(result.schema!=="archeaxis.teaching-exchange/v2"||!Array.isArray(result.records)||typeof result.package_sha256!=="string")throw new Error("invalid exchange export");if(request!==epoch.current)return;const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:"application/json"}));const link=document.createElement("a");link.href=url;link.download=`teaching-${target.record.record_id}.json`;link.click();URL.revokeObjectURL(url);note("已导出交换包，未外发或执行材料。");});}
  function downloadOriginalExchange() {if(!originalExchange)return;const url=URL.createObjectURL(originalExchange);const link=document.createElement("a");link.href=url;link.download=originalExchange.name;link.click();URL.revokeObjectURL(url);note("已下载原文件，未修改或导入记录。");}
  async function chooseFile(file:File|undefined) {setOriginalExchange(file??null);const request=++fileEpoch.current;setBundle(null);currentBundle.current=null;setPreview(null);setExchangeDialog(false);if(!file)return;if(file.size>4*1024*1024){note("交换文件过大，请核对文件大小。");return;}try{const value=JSON.parse(await file.text());if(request!==fileEpoch.current)return;const parsed=object(value);if(parsed.schema!=="archeaxis.teaching-exchange/v2"||!Array.isArray(parsed.records)||typeof parsed.package_sha256!=="string")throw new Error("invalid exchange bundle");currentBundle.current=value as ExchangeBundle;setBundle(value as ExchangeBundle);note("已读取用户选择的JSON，请先检查文件，尚未导入或执行。");}catch(error){if(request===fileEpoch.current){report("交换JSON读取失败；未导入。",error);}}}
  async function previewImport() {const target=currentBundle.current;if(!target)return;const fileRequest=fileEpoch.current;await run(async()=>{const result=object(await coreCommand("teaching_import_preview",{body:target}));if(result.valid!==true||!Number.isInteger(result.record_count)||!Number.isInteger(result.duplicate_count)||result.package_sha256!==target.package_sha256)throw new Error("invalid exchange preview");if(fileRequest===fileEpoch.current&&currentBundle.current===target){setPreview(result as {record_count:number;duplicate_count:number;package_sha256:string});setExchangeDialog(true);note("Core文件检查通过，请核对来源和记录数。");}});}
  async function importBundle() {const target=currentBundle.current;if(!target||!preview||target.package_sha256!==preview.package_sha256)return;const fileRequest=fileEpoch.current;await run(async()=>{const result=object(await coreCommand<ImportReceipt>("teaching_import",{body:target}));if(!Array.isArray(result.items)||!Number.isInteger(result.duplicate_count)||result.package_sha256!==target.package_sha256)throw new Error("invalid import receipt");const imported=result.items.map(view);if(fileRequest===fileEpoch.current&&currentBundle.current===target){for(const item of imported)merge(item);setExchangeDialog(false);setPreview(null);note(`人工导入已读回 ${imported.length} 条，重复 ${result.duplicate_count} 条。外部材料未执行，未写入掌握或AI资格。`);}});}
  async function withdraw() {if(!selected||!withdrawReason.trim())return;const target=selected;await run(async request=>{const body=withdrawalAttempt.current??{schema:"archeaxis.teaching-withdrawal/v2" as const,withdrawal_id:boundedId("withdrawal"),record_id:target.record.record_id,reason:withdrawReason.trim()};withdrawalAttempt.current=body;await coreCommand<WithdrawalReceipt>("teaching_withdraw",{body});const saved=view(await coreCommand("teaching_get",{record_id:target.record.record_id}));if(saved.record.record_id!==target.record.record_id||!saved.withdrawn)throw new Error("withdrawal not read back");if(request===epoch.current){merge(saved);setSelected(saved);setWithdrawDialog(false);withdrawalAttempt.current=null;setWithdrawReason("");note("撤回已读回；保留历史记录与版本，没有删除原知识或课程。");void load();}});}
  async function checkPracticeOrigin(selected:RecordView) {
    const recordId=selected.record.record_id;
    await run(async request=>{
      const source=await resolvePracticeSource(selected);
      if(request!==epoch.current||currentSelection.current!==recordId)return;
      if(source){setPracticeOrigin({recordId,source});note("固定准备正文、课件、材料和里程碑已读回。");}
      else note("该教学记录没有固定里程碑来源。");
    });
  }
  function openPracticeReference(pin:PblPracticeSnapshot) {
    onOpenReference?.({kind:"document",document_id:pin.document_id,version:pin.version,block_id:null},pin.content_sha256);
  }
  const source=practiceOrigin?.recordId===selected?.record.record_id?practiceOrigin?.source:undefined;
  const compared=comparison&&comparison.owner===selected&&comparison.page===pageId&&comparison.generation===listEpoch.current
    ?comparison.basis:undefined;
  const stageIdentity=JSON.stringify([working?.server?.workspace_id??workspace,working?.server?.restore_epoch??restoreEpoch,
    pageId,initialItemKey,preparation?.document_id,preparation?.version,parent?.record.record_id,parent?.content_sha256,
    knowledge?.knowledge_id,courseId,itemKey,assessmentId]);
  const recordIdentity=(row:RecordView)=>JSON.stringify([stageIdentity,row.record.record_id,row.content_sha256,row.withdrawn]);
  const pageKinds=kinds[pageId]??[],formKinds=[...new Set([...pageKinds,draft.kind])], visible=pageId==="16"?items:items.filter(row=>pageKinds.includes(row.record.kind));
  const parentKinds:readonly Kind[]=practiceEntry?.parents.length?practiceEntry.parents:parents[draft.kind]??[];
  const eligible=items.filter(row=>!row.withdrawn&&parentKinds.includes(row.record.kind));
  const archive=journey?.item_key===initialItemKey?journey?.archivedReview:undefined;
  const learningPage=pageId==="11"||pageId==="12";
  const inLibrary=learningPage && Boolean(initialItemKey || libraryTabs);
  const listVisible=listing||!initialItemKey;
  useEffect(()=>setListing(false),[initialItemKey,pageId]);
  const sourceTrigger=useRef<HTMLButtonElement>(null);
  const sourceBack=useRef<HTMLButtonElement>(null);
  const manualBack=useRef<HTMLButtonElement>(null);
  const focusNext=useRef<"source"|"exercise"|"manual"|"return"|null>(null);
  const readingCourse=Boolean(returnedCourse?.course && returnedCourse===journey);
  const practicing=inLibrary && !editing;
  function leaveCourse(){
    focusNext.current="return";
    setReturnedCourse(undefined);
  }
  const overviewStage = pageId==="08" || pageId==="09" || pageId==="10";
  const historyRefreshRef=useRef<HTMLButtonElement>(null);
  const restoreHistoryRefreshFocus=useRef(false);
  // Native disabled controls can lose focus on a read. Restore only the
  // initiating refresh, only in the same visible stage, and never take focus
  // from another control while the readback is pending.
  useLayoutEffect(()=>{
    if(listLoading||!restoreHistoryRefreshFocus.current)return;
    restoreHistoryRefreshFocus.current=false;
    const button=historyRefreshRef.current;
    if(overviewStage&&document.activeElement===document.body&&button?.isConnected&&!button.disabled&&
      !button.closest("[hidden],[inert],[aria-hidden=true],[data-sideglass-active-view=false],details:not([open])"))
      button.focus({preventScroll:true});
  },[listLoading,overviewStage]);
  const stagePurpose=useRef<HTMLInputElement>(null);
  const stageBody=useRef<HTMLTextAreaElement>(null);
  const stageFocus=useRef<"purpose"|"outline"|null>(null);
  const [stageEditorRequested, setStageEditorRequested] = useState(false);
  const stageEditorLocked = preparationChanged || metadataProtected || pending || Boolean(fixedPreparation || preparationAttempt.current);
  const showStageEditor = !overviewStage || stageEditorRequested || stageEditorLocked;
  const preparationSaveDisabled=busy||pending||fixedPreparation||!documentLease.canWrite;
  // Move focus only during the render that accepted the user's command.
  // A later frame could steal keystrokes from a field they already selected.
  useLayoutEffect(()=>{
    const target=stageFocus.current;
    stageFocus.current=null;
    if(!target||!showStageEditor)return;
    if(target==="purpose")stagePurpose.current?.focus({preventScroll:true});
    else if(stageBody.current&&!stageBody.current.disabled){
      const field=stageBody.current;
      field.focus();
      const start=field.value.indexOf("\n");
      if(start>=0)field.setSelectionRange(start,start);
    }
  },[showStageEditor,draft.content]);
  const stageIntro=pageId==="08"
    ? {order:"学习准备",title:"明确我想学习的知识和问题",description:"先记录自己想了解的主题、疑问和学习目标，无需先选资料。可保存独立正文，之后按需关联来源和课程；也可直接去课程或互动课件中学习。"}
    : pageId==="09"
      ? {order:"内容预览",title:"查看并编辑讲解内容",description:"先整理自己的解释、示例和表达形式，无需先选资料或学习目标。可保存独立正文，之后自愿关联已保存目标；不会自动生成 AI 讲解。",previous:"08",previousLabel:"查看学习目标与资料"}
      : {order:"版本核对",title:"保留这次学习内容与版本",description:"先记录本次学习内容、疑问与版本，无需先选资料或讲解方案。可保存独立正文，之后按需核对并关联原方案；保存不等于掌握知识。",previous:"09",previousLabel:"查看讲解方案与预览"};
  function showEditor(next:boolean){
    focusNext.current=next?"manual":"exercise";
    setEditing(next);
  }
  useLayoutEffect(()=>{
    const move=focusNext.current;
    if(!move||checkingPractice)return;
    focusNext.current=null;
    const dest=move==="source"?sourceBack.current:move==="manual"?manualBack.current:
      move==="return"?sourceTrigger.current:currentPracticeHeading.current;
    if(move==="exercise"&&listVisible)return;
    dest?.focus({preventScroll:true});
    dest?.scrollIntoView?.({block:"nearest",inline:"nearest"});
  },[readingCourse,practicing,listVisible,checkingPractice]);
  const manualAction=<><button type="button" data-context-command="edit" className="learning-note-action" onClick={()=>showEditor(true)}>
    {pageId==="11"?"记录我的讲解":"编写反馈或修订"}{preparationChanged?" · 有草稿":""}
  </button>
    {onOpenPage&&initialItemKey&&pageId==="11"&&<button type="button" data-context-command="review" disabled={busy||pending} onClick={()=>onOpenPage("12")}>反馈与修订</button>}
  </>;
  function selectPractice(key:string,page:"11"|"12"){
    if(key===initialItemKey&&(page===pageId||!onPracticeItem)){
      focusNext.current="exercise";
      setCheckingPractice(true);
      setListing(false);
    }else onPracticeItem?.(key,page);
  }
  const learningWorkspace=<div ref={practiceRoot} className="practice-surface" hidden={!practicing}>
    {checkingPractice&&!listVisible&&<p role="status">正在核对学习记录…</p>}
    {listVisible&&practicing&&<LearningPracticeList review={pageId==="12"} current={initialItemKey} open={selectPractice} courses={()=>onOpenPage?.("07")} library={onOpenPage?()=>onOpenPage("06"):undefined} tools={manualAction}/>}
    {initialItemKey&&<section aria-label="同对象练习与复习" data-context-surface="learning"
      data-context-identity={JSON.stringify([workspace,restoreEpoch,pageId,initialItemKey,journey?.knowledge_version,journey?.assessment_id])} hidden={readingCourse||listing||checkingPractice}>
      <header className="practice-heading">
        {onPracticeItem&&<button type="button" data-context-command="view" data-context-label="返回练习列表" className="learning-back" onClick={()=>setListing(true)}>
          <span aria-hidden="true">‹</span> 返回练习列表
        </button>}
        <h2 ref={currentPracticeHeading} tabIndex={-1}>
          {journey ? learningTitle(journey.display_title,"复习题") : "学习项目（标题尚未核对）"}
        </h2>
        {journey?.course&&<button type="button" data-context-command="revisit" className="practice-source" ref={sourceTrigger}
          aria-label="返回原课程与绑定版本" title="查看本题对应的固定版本"
          onClick={()=>returnCourse(journey.item_key,journey.knowledge_id,journey.knowledge_version)}>
          回原课 <span aria-hidden="true">↗</span>
        </button>}
      </header>
      {archive&&journey?
        <section className="practice-archive" aria-label="历史答卷">
          <h3>历史答卷 · 只读</h3>
          <p>知识已有修订。这里保留当时的题目和作答。</p>
          <h4>原题</h4><p>{archive.question}</p>
          {archive.answers.length?<ol aria-label="已保存作答">{archive.answers.map(row=><li key={row.eventId}>
            <strong>{row.correct?"自评答对":"自评答错"}</strong>
            <p>{row.answer}</p>
          </li>)}</ol>:<p>没有可核对的本题作答。</p>}
          <h4>当时的核对内容</h4><p>{archive.content}</p>
        </section>:journey&&!journey.course?.stale?
        <CanonicalLearningSpace key={JSON.stringify([journey.item_key,journey.knowledge_version,journey.assessment_id])} initialItemKey={journey.item_key}
          onAccessDenied={()=>withholdPractice(new Error("这版知识暂不可用，原作答已保留。"))}
          expectedJourney={journey} reviewHistory={pageId==="12"} tools={manualAction} onTrail={onTrail}/>
        :journeyFailure?<div className="practice-problem"><p role="alert" ref={journeyAlert} tabIndex={-1}>暂时无法打开这份学习记录，不能提交结果。{coreFailureReason(journeyFailure.error)}</p>
          <button type="button" data-context-command="retry" className="learning-primary" onClick={()=>{revealFailure.current=true;retryJourney(n=>n+1);}}>重新核对学习记录</button>
        </div>:<p role="status">正在核对学习记录…</p>}
      {(archive||journeyFailure)&&<>
        <details className="practice-tools"><summary>{pageId==="12"?"手工反馈与修订":"更多练习方式"}</summary>{manualAction}</details>
        {journeyFailure&&<details className="practice-tools"><summary>技术信息与诊断</summary>
          <RawReceiptButton label="学习项目核对失败" payload={journeyFailure.error}/>
        </details>}
      </>}
    </section>}
    {readingCourse&&returnedCourse?.course&&<section className="practice-original" hidden={checkingPractice} aria-label="原课程与绑定版本"
      data-context-surface="learning" data-context-identity={JSON.stringify([workspace,restoreEpoch,returnedCourse.item_key,returnedCourse.knowledge_version,returnedCourse.course.id,returnedCourse.course.artifactId])}
      onKeyDown={event=>{if(event.key==="Escape"&&!event.defaultPrevented&&!event.nativeEvent.isComposing){
        event.preventDefault();event.stopPropagation();leaveCourse();
      }}}>
      <header className="practice-heading"><h2>原课 · 固定版本</h2>
        <button type="button" data-context-command="resume" ref={sourceBack} aria-label="关闭课程并继续编辑" onClick={leaveCourse}>返回练习</button>
      </header>
      <KnowledgeCoursePanel compact key={courseRead} readOnly courseId={returnedCourse.course.id}
        knowledgeId={returnedCourse.knowledge_id} expectedItemKey={returnedCourse.item_key} expectedCourse={returnedCourse.course}
        onReadFailure={error=>{if(returnedCourse.archivedReview || error instanceof ApiError && error.status===403)withholdPractice(error);}} onRecheckArchive={returnedCourse.archivedReview?recheckArchive:undefined}/>
    </section>}
  </div>;
  const failureNotice=failure?<><p className="stitch-teaching-failure" role="alert">{failure.text}{coreFailureReason(failure.error)}</p><RawReceiptButton label="教学操作失败" payload={failure.error}/></>:null;
  const recordRules=<details className="stitch-teaching-rules" aria-label="记录规则与资格"><summary>{exchangePage?"查看说明":"记录与授权说明"}</summary><p>{exchangePage?"先检查所选文件，再确认导入。仅本地人工交换，不执行材料或外发；只有有效且已授权导出的记录可以导出。":"保存时核对权限，并保留父记录、知识和课程版本。手工记录不计分，人工反馈不改变掌握状态或 AI 授权。"}</p></details>;
  const historyRefresh=<AaosButton data-context-command={exchangePage?undefined:"refresh"} ref={overviewStage?historyRefreshRef:undefined} disabled={busy||listLoading} onClick={event=>{
    if(overviewStage)restoreHistoryRefreshFocus.current=document.activeElement===event.currentTarget;
    void load();
  }}>刷新内容记录</AaosButton>;
  const historyLoading=listLoading?<p role="status">正在读取内容记录…</p>:null;
  const historyFailureAlert=listFailure?<p role="alert">{listFailure.kind==="incompatible"?"暂时无法读取内容记录；原记录保留。请核对应用版本后刷新。":"内容记录读取失败，请刷新内容记录。"}</p>:null;
  const historyFailureReason=listFailure?.kind==="unavailable"?coreFailureReason(listFailure.error):null;
  const historyFailureDiagnostic=listFailure?<RawReceiptButton label="教学记录读取失败" payload={listFailure.error}/>:null;
  const teachingHeader=!embedded&&!libraryTabs&&<PageHeader sideglassStage={!libraryTabs} sideglassCompact={overviewStage?"toolbar":undefined} eyebrow={!libraryTabs?"学习库":undefined} actions={parentReturn} className="stitch-teaching-topic" title={pages.find(([id])=>id===pageId)?.[1]??"教学旅程"} meta="手工记录 · 不计分"/>;
  // Ordinary preparation and formal association share the same editor, but not
  // the same submission intent. Source/parent/actor validation stays in save().
  const associationHelpId=issueId+"-formal-association";
  const associationFields=<details className="stitch-teaching-properties"><summary>记录属性与关联</summary>{explain("kind","parent","scope","privacy","feedback","rubric")}<div><label>记录类型<select {...fieldProps("kind")} disabled={fixedPreparation} value={draft.kind} onChange={event=>{setIssue(null);setDraft(previous=>({...previous,kind:event.target.value as Kind}));setParent(null);}}>{formKinds.map(kind=><option key={kind} value={kind}>{names[kind]}</option>)}</select></label>
          <label>父记录<select {...fieldProps("parent")} aria-required={parentRequired} value={parent?.record.record_id??""} onChange={event=>{const row=eligible.find(item=>item.record.record_id===event.target.value);if(row)beginChild(row);else setParent(null);}}><option value="">{parentRequired && loaded && !listLoading && !eligible.length
            ? (cursor ? "本批没有可选记录，请读取更多" : "还没有可用的"+parentKinds.map(kind=>names[kind]).join("或")+"记录")
            : "请选择父记录"}</option>{eligible.map(row=><option key={row.record.record_id} value={row.record.record_id}>{names[row.record.kind]} · {row.record.purpose}</option>)}</select></label>
          <label>范围<select {...fieldProps("scope")} disabled={fixedPreparation} value={draft.scope} onChange={event=>setDraft(previous=>({...previous,scope:event.target.value as TeachingRecord["scope"]}))}><option value="personal">个人记录</option><option value="manual_exchange">人工交换</option></select></label><label>隐私<select {...fieldProps("privacy")} disabled={fixedPreparation} value={draft.privacy} onChange={event=>setDraft(previous=>({...previous,privacy:event.target.value as TeachingRecord["privacy"]}))}><option value="local_only">仅本地</option><option value="authorized_export">授权导出</option></select></label>
          <label className="stitch-teaching-checkbox"><input type="checkbox" checked={draft.assisted} onChange={event=>setDraft(previous=>({...previous,assisted:event.target.checked}))}/>使用了辅助（不自动判定行为者）</label><label>内容来源声明（不授予行为者权限）<select value={draft.producer_kind} onChange={event=>setDraft(previous=>({...previous,producer_kind:event.target.value as TeachingRecord["producer_kind"]}))}><option value="human_authored">人工撰写</option><option value="external_material">外部材料</option><option value="machine_generated">机器生成</option></select></label><label>评测准则版本<input {...fieldProps("rubric")} value={draft.rubric_version} onChange={event=>setDraft(previous=>({...previous,rubric_version:event.target.value}))}/></label>
          {draft.kind==="feedback"?<label>反馈分类<select {...fieldProps("feedback")} aria-required="true" value={draft.feedback_class??""} onChange={event=>setDraft(previous=>({...previous,feedback_class:(event.target.value||null) as TeachingRecord["feedback_class"]}))}><option value="">请选择</option>{feedbackClasses.map(value=><option key={value} value={value}>{feedbackLabels[value]}</option>)}</select></label>:null}
          </div></details>;
  const associationSummary=<> <p>来源选择：知识{knowledge ? "已选择" : "尚未选择"}、课程{courseId ? "已关联" : "未关联"}、学习问题{assessmentId ? "已关联" : "未关联"}。</p><RawReceiptButton label="教学来源详细信息" category="data" payload={{knowledge_id:knowledge?.knowledge_id,course_id:courseId,assessment_id:assessmentId}}/></>;
  const teachingBody=<>
    {message&&(!noticeForm||noticeForm===draft)?<p className="stitch-teaching-message" role="status">{message}</p>:null}{!withdrawDialog&&!exchangeDialog?failureNotice:null}
    {!overviewStage&&!inLibrary&&recordRules}
    {embedded&&onOpenPage?<div><AaosButton variant="ghost" disabled={busy||pending} onClick={()=>onOpenPage("08")}>打开学习内容与实践</AaosButton></div>:null}
    {!initialItemKey&&practice&&itemKey?<CanonicalLearningSpace initialItemKey={itemKey} onTrail={onTrail}/>:null}

    {overviewStage ? <section className="stitch-teaching-stage-intro" data-editing={showStageEditor} aria-label="本阶段任务" data-context-surface="learning" data-context-identity={stageIdentity}>
      {!showStageEditor&&<div className="stitch-teaching-stage-goal">
        <span className="teaching-stage-kicker">自由学习 · {stageIntro.order}</span>
        <h3>{stageIntro.title}</h3><p>{stageIntro.description}</p>
      </div>}
      <div className="stitch-teaching-entry-actions"><AaosButton data-context-command={showStageEditor?"view":"edit"} data-context-reason={busy?"正在核对教学记录":"当前编辑内容需要保留"} variant={showStageEditor?"secondary":"primary"} aria-expanded={showStageEditor} disabled={busy || stageEditorLocked}
        onClick={()=>{
          setStageEditorRequested(!showStageEditor);
          if(!showStageEditor)stageFocus.current="purpose";
        }}>
        {showStageEditor ? "收起编辑工具" : "新建记录或编辑草稿"}
      </AaosButton>
        {!showStageEditor&&stageIntro.previous&&onOpenPage&&<AaosButton data-context-command="revisit" variant="ghost" onClick={()=>onOpenPage(stageIntro.previous!)}>{stageIntro.previousLabel}</AaosButton>}
      </div>
      {recordRules}
    </section> : null}
    {showStageEditor&&!exchangePage ? (!draft.purpose.startsWith("外部实践 · ")?<TeachingStageWorkspace pageId={pageId} parent={parent?.record??null} purpose={draft.purpose} content={draft.content} disabled={busy||pending} onOutline={content=>{
          stageFocus.current="outline";
          setDraft(previous=>({...previous,content}));
        }}/>:<p>实践草稿将按所选父记录保存为{names[draft.kind]}。</p>) : null}

    <div className="stitch-teaching-layout" style={!showStageEditor && !selected ? {gridTemplateColumns:"minmax(0,1fr)"} : undefined}>
      {(showStageEditor || selected) ? <div className="stitch-teaching-current">
        <div className="stitch-teaching-selected">{selected?<article aria-label="已保存内容记录"
          data-context-surface={exchangePage?undefined:"learning"} data-context-identity={exchangePage?undefined:recordIdentity(selected)}>
          <h3 ref={recordTitle} tabIndex={-1}>{names[selected.record.kind]} · {selected.record.purpose}</h3>
          {!exchangePage&&selected.record.parent_id&&!selected.withdrawn&&<button type="button" data-context-command="compare"
            aria-expanded={!!compared} disabled={busy||pending||listLoading} onClick={()=>compared?setComparison(undefined):void compareStored(selected)}>
            {compared?"收起记录对照":"对照关联的父记录"}
          </button>}
          {compared?<section className="teaching-record-comparison" aria-label="已保存记录对照">
            <div><h4>父记录 · {names[compared.record.kind]}</h4><strong>{compared.record.purpose}</strong><p>{teachingPracticeText(compared.record.content)}</p></div>
            <div><h4>所选记录 · {names[selected.record.kind]}</h4><strong>{selected.record.purpose}</strong><p>{teachingPracticeText(selected.record.content)}</p></div>
          </section>:<p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{teachingPracticeText(selected.record.content)}</p>}
          <p>关联知识：已保存固定版本，名称待核对；{selected.record.assisted ? "使用了辅助" : "未声明辅助"}；{selected.withdrawn ? "记录已撤回，仅供查看" : "记录有效，不计分"}。</p><RawReceiptButton label="教学记录与关联详细信息" category="data" payload={selected}/>
        {(selected.record.parent_id||teachingPracticeText(selected.record.content)!==selected.record.content)?<button data-context-command={exchangePage?undefined:"verify"} disabled={busy} onClick={()=>void checkPracticeOrigin(selected)}>核对固定实践来源</button>:null}
        {source?<section aria-label="固定实践来源"><p>里程碑 · {source.milestone}</p>{onOpenReference?<><button data-context-command={exchangePage?undefined:"read"} onClick={()=>openPracticeReference(source.preparation)}>查看固定准备正文</button><button data-context-command={exchangePage?undefined:"open"} onClick={()=>openPracticeReference(source.binding.scene)}>打开固定课件</button><button data-context-command={exchangePage?undefined:"source"} onClick={()=>openPracticeReference(source.binding.material)}>打开固定材料</button></>:null}</section>:null}
        {exchangePage&&<p>{selected.withdrawn?"已撤回，仅供历史查看，不能导出。":selected.record.scope==="manual_exchange"&&selected.record.privacy==="authorized_export"?"具备人工导出授权；导出到本机，不代表外发。":"未获得人工导出授权；不能导出这条记录。"}</p>}<AaosButton disabled={busy||selected.withdrawn||selected.record.scope!=="manual_exchange"||selected.record.privacy!=="authorized_export"} onClick={()=>void exportSelected()}>导出人工交换 JSON</AaosButton><AaosDialog role="alertdialog" title="确认撤回教学记录" description="原记录、知识和课程都会保留，可查历史。" open={withdrawDialog} onOpenChange={open=>{if(!busy){if(open&&!withdrawalAttempt.current)setFailure(null);setWithdrawDialog(open);}}} trigger={<button disabled={busy||selected.withdrawn}>审阅撤回记录</button>}><label>撤回原因<textarea disabled={busy||!!withdrawalAttempt.current} value={withdrawReason} onChange={event=>setWithdrawReason(event.target.value)}/></label>{failureNotice}<button disabled={busy||!withdrawReason.trim()} onClick={()=>void withdraw()}>确认撤回</button><button disabled={busy} onClick={()=>{setWithdrawDialog(false);}}>取消撤回</button></AaosDialog>
      </article>:null}</div>
        {showStageEditor ?<section className="stitch-teaching-card stitch-teaching-editor" aria-label={pageId==="16"?"当前人工交换文件":"当前教学编辑"}>
          <header><h3>{pageId==="16"?"人工交换文件":pageId==="08"?"记录学习目标与疑问":pageId==="09"?"编辑讲解内容":pageId==="10"?"核对学习内容版本":pageId==="11"?"记录我的讲解":"编写反馈或修订"}</h3><span>{pending?beforeDispatch?"草稿锁定":"写入待确认":pageId==="16"?"选择后检查":preparationAttempt.current?"准备正文保存待确认":!issue&&!failure&&(draft.content||draft.purpose||parent||draft.feedback_class)?overviewStage?fixedPreparation?"固定准备正文":preparation&&!preparationChanged?"独立正文已保存 · 正式关联未提交":"准备正文待保存":"内容记录待保存":"正文草稿"}</span></header>
          {pageId!=="16"?<form onSubmit={event=>{event.preventDefault();if(!overviewStage||pending)void save();else if(!preparationSaveDisabled&&!conflict)void savePreparation();}} aria-label={overviewStage?"学习准备正文与正式关联":"创建教学记录"}>
        <div className="tide-teaching-scroll" role="region" aria-label="教学记录正文与属性" tabIndex={0}>
        {initialPracticePreparation&&!fixedPreparation?<button type="button" disabled={busy||pending} onClick={()=>void openPreparation(initialPracticePreparation.document_id,initialPracticePreparation)}>使用固定里程碑准备正文</button>:null}
        {fixedPreparation?<p>已绑定固定里程碑，请选择同源知识。</p>:null}
        <fieldset className="teaching-draft-fields" disabled={busy||pending} aria-label={overviewStage?"独立准备正文":"准备正文"}>
          <label className="stitch-teaching-purpose">用途<input ref={stagePurpose} {...fieldProps("purpose")} aria-required={(!overviewStage||fixedPreparation)||undefined} maxLength={512} value={draft.purpose} onChange={event=>setDraft(previous=>({...previous,purpose:event.target.value}))}/></label>{explain("purpose")}<label className="stitch-teaching-body">内容<textarea ref={stageBody} {...fieldProps("content")} aria-required={(!overviewStage||fixedPreparation)||undefined} maxLength={65536} rows={12} value={draft.content} onChange={event=>setDraft(previous=>({...previous,content:event.target.value}))}/></label>
          {explain("content")}
          {pageId==="08"&&!practiceEntry&&<TeachingPreparationProgress purpose={draft.purpose} content={draft.content} source={!!knowledge}/>}
          {!overviewStage&&associationFields}
        </fieldset>{!overviewStage&&associationSummary}
        {conflict?<section aria-label="准备正文版本冲突"><p role="status">第 {conflict.version} 版已有其他正文，你的输入仍在。原准备记录仍冻结，不能在这里覆盖或提交。</p>
          <button type="button" onClick={()=>downloadBytes(draft.content,"教学准备-本人原文.txt","text/plain;charset=utf-8")}>下载本人原文</button>
          {working&&(draft.content.trim()||working.state.pending_original)?<button disabled={busy||copiedPreparation?.snapshot===JSON.stringify([draft.purpose,draft.content])} type="button" onClick={()=>void copyConflictingPreparation()}>{working.state.pending_original?"核对另存文档结果":"另存本人正文为新文档"}</button>:null}
          {copiedPreparation?.snapshot===JSON.stringify([draft.purpose,draft.content])?<p role="status">独立文档 V1 已读回，可从资料库打开。原准备记录未解锁。</p>:null}
          <p>另存仅复制当前正文，不复制教学记录、来源绑定或授权。</p></section>:
          <>{overviewStage?<AaosButton variant="primary" disabled={preparationSaveDisabled} type="submit">保存准备正文草稿</AaosButton>:<button disabled={preparationSaveDisabled} type="button" onClick={()=>void savePreparation()}>保存准备正文草稿</button>}{preparation?<button disabled={busy||pending} type="button" onClick={newPreparation}>作为新准备草稿</button>:null}</>}<p>{conflict?"原固定版本和关联信息保留。":preparationAttempt.current?"请重试上次准备正文，当前输入会保留。"
          :fixedPreparation&&preparation?`固定准备正文第 ${preparation.version} 版`
          :preparation&&preparationChanged?`已核对文档第 ${preparation.version} 版，当前改动未保存。`
          :preparation?`已保存文档第 ${preparation.version} 版`:"尚未保存准备正文"}</p><details aria-label="准备正文保存方式"><summary>草稿怎样保存？</summary><p>需求、父记录或知识尚未填全时，也可先保存准备正文。首次用途会成为文档标题，更换标题需另存为新草稿。</p></details>{preparation?<RawReceiptButton label="准备草稿文档详细信息" category="data" payload={preparation}/>:null}
        {overviewStage&&!fixedPreparation&&<p>独立文档保存到本机资料库，可从下方「本地准备文档」重开。无需关联来源或课程。</p>}
        {overviewStage?<><p className="teaching-association-help" id={associationHelpId}><strong>正式关联（可选）</strong>核对固定来源{parentRequired?"和有效父记录":""}后，再保存内容记录。独立正文会保留。</p>
          <fieldset aria-label="正式关联属性" disabled={busy||pending}>{associationFields}</fieldset>{associationSummary}</>:null}
        </div>
        {overviewStage?<AaosButton variant={pending||fixedPreparation?"primary":"secondary"} disabled={busy||Boolean(conflict)} type="button" aria-describedby={associationHelpId} onClick={()=>void save()}>{pending?"重试同一记录":"保存内容记录"}</AaosButton>:<button disabled={busy||Boolean(conflict)} type="submit">{pending?"重试同一记录":"保存内容记录"}</button>}{pending?<><p role="status">{beforeDispatch?"草稿已锁定，请检查结果并恢复编辑。":"上次写入尚未确认，正文已保留并锁定，重试只读原记录，不会再次提交。"}</p>{working?<><button type="button" disabled={busy} onClick={()=>void releasePending()}>检查结果并恢复编辑</button><p>确认未登记并停用原请求后才能恢复编辑，已保存的请查原记录。</p></>:null}</>:null}
      </form>:<section aria-label="人工交换导入"><label className="exchange-choose-file" data-disabled={busy}><span>选择人工交换文件</span><input aria-label="选择人工交换 JSON" type="file" accept="application/json,.json" disabled={busy} onChange={event=>void chooseFile(event.target.files?.[0])}/></label><AaosDialog role="alertdialog" title="确认人工交换导入" description="仅导入本机，不外发或执行文件内容。" open={exchangeDialog} onOpenChange={open=>{if(!open&&!busy)setExchangeDialog(false);}} trigger={<AaosButton variant="primary" disabled={busy||!bundle} onClick={()=>void previewImport()}>检查交换文件</AaosButton>}>{preview?<><p>文件包含 {preview.record_count} 条记录，其中 {preview.duplicate_count} 条已存在。</p><RawReceiptButton label="交换文件核对详细信息" category="data" payload={preview}/>{failureNotice}<button disabled={busy} onClick={()=>void importBundle()}>确认人工导入</button><button disabled={busy} onClick={()=>setExchangeDialog(false)}>取消导入</button></>:null}</AaosDialog>{originalExchange?<><button type="button" onClick={downloadOriginalExchange}>下载所选原始交换文件</button><p>原件：{originalExchange.name} · {originalExchange.size} 字节，无法导入时仍可下载原件。</p></>:null}<p>仅检查所选文件，内容损坏、记录冲突或权限不足时无法导入。</p></section>}
        </section>: null}
      </div> : null}
      <aside className="stitch-teaching-support" aria-label={exchangePage?"教学交换记录":"教学历史与来源"}>
        {showStageEditor&&!exchangePage ?<section className="stitch-teaching-card stitch-teaching-source" aria-label="真实教学来源" data-context-surface="learning" data-context-identity={stageIdentity}><h3>{overviewStage?"关联来源 · 仅正式记录需要":"选择来源"}</h3>
        <div className="tide-teaching-scroll" role="region" aria-label="教学来源选择" tabIndex={0}>
        {explain("knowledge")}<form onSubmit={event=>{event.preventDefault();void search();}}><label>查找来源知识<input {...fieldProps("knowledge")} value={query} disabled={busy||pending} onChange={event=>{setQuery(event.target.value);setResults([]);}}/></label><button data-context-command="search" disabled={busy||pending}>搜索来源知识</button></form>
        <ul aria-label="可关联的知识">{results.map(row=><li key={row.knowledge_id}>
          <button type="button" aria-pressed={knowledge?.knowledge_id===row.knowledge_id}
            disabled={busy||pending} onClick={()=>void chooseKnowledge(row)}>{row.head}</button>
        </li>)}</ul>
        {knowledge && <p className="teaching-source-caption">已选来源 · {knowledge.head}</p>}
      <button type="button" data-context-command="read" disabled={busy||pending||!knowledge} onClick={()=>void loadCourses()}>读取可选课程</button><p role={courseFailure?"alert":"status"}>{courseMessage}</p>
      <label>绑定实际课程<select disabled={busy||pending||!knowledge||!!parent} value={courseId??""} onChange={event=>void chooseCourse(event.target.value)}><option value="">不绑定课程</option>{courseId&&!courses.some(row=>row.manifest_id===courseId)?<option value={courseId} disabled>保留的课程关联 · 未列入当前批次</option>:null}{courses.map(row=><option disabled={row.stale} key={row.manifest_id} value={row.manifest_id}>{documentDisplayTitle(row.title)}{row.stale?" · 来源失效":""}</option>)}</select></label>
      {courseCursor?<button type="button" data-context-command="view" disabled={busy||pending||!knowledge} onClick={()=>void loadCourses(courseCursor)}>读取更多课程</button>:null}
      {parent&&courseId?<button disabled={busy} onClick={()=>void chooseCourse(courseId)}>核对父课程并读取练习入口</button>:null}
      {pageId==="11"?<>
        <button type="button" data-context-command="read" disabled={busy||!itemKey||pending} onClick={()=>void readAssessment()}>读取绑定的真实学习问题</button>
        {initialItemKey ? <button type="button" data-context-command="revisit" disabled={busy||journey?.item_key!==initialItemKey}
          onClick={()=>{setListing(false);showEditor(false);}}>定位当前练习</button> :
          <button type="button" data-context-command="view" disabled={busy||!itemKey} aria-expanded={practice&&!!itemKey}
            onClick={()=>setPractice(value=>!value)}>{practice&&itemKey?"收起练习队列":"打开练习队列"}</button>}
        {!itemKey?<p className="muted">为讲解关联题目，请先核对课程。</p>:null}
      </>:null}
        </div>
    </section>: null}
        <details className="stitch-teaching-card stitch-teaching-history"
          data-context-surface={exchangePage?undefined:"learning"} data-context-identity={exchangePage?undefined:stageIdentity} open><summary>{exchangePage?"已有内容记录 · 导出":"内容历史与记录"}</summary><div aria-busy={listLoading}>
      {overviewStage?<div className="aaos-read-recovery" data-read-failed={!!listFailure||undefined} role="group" aria-label="读取与恢复教学记录">
        {historyFailureAlert}{historyRefresh}{historyFailureDiagnostic}{historyLoading}
        {historyFailureReason?<p className="teaching-recovery-reason">{historyFailureReason}</p>:null}
      </div>:<>{historyRefresh}{historyLoading}{listFailure?<div>{historyFailureAlert}{historyFailureReason?<p>{historyFailureReason}</p>:null}{historyFailureDiagnostic}</div>:null}</>}
      {(listFailure||listLoading)&&visible.length>0?<p>以下为上次核对的记录，不代表本次读取成功；打开时将重新核对。</p>:null}
      {loaded&&!listLoading&&!visible.length?<p>{cursor?"本批没有本阶段记录，可继续读取更多。":exchangePage?"尚无已保存内容记录；可从选中的交换文件导入。":overviewStage?"本页尚无已保存记录；可先写主题或正文，正式关联由你选择。":"本页尚无已保存记录，请先选择来源。"}</p>:null}
      <ul>{visible.map(row=><li key={row.record.record_id}
        data-active-record={!exchangePage&&selected?.record.record_id===row.record.record_id||undefined}
        data-context-surface={exchangePage?undefined:"learning"} data-context-identity={exchangePage?undefined:recordIdentity(row)}>
        <button data-context-command={exchangePage?undefined:"history"} data-context-label={exchangePage?undefined:"打开此内容记录"} disabled={busy||pending} onClick={event=>void open(row,event.currentTarget)}>{names[row.record.kind]} · {row.record.purpose}</button><small>{row.withdrawn?"已撤回 · 历史只读":"已保存 · 不计分"}{exchangePage&&!row.withdrawn?(row.record.scope==="manual_exchange"&&row.record.privacy==="authorized_export"?" · 可人工导出":" · 未获导出授权"):""}</small></li>)}</ul>
      {cursor?<AaosButton data-context-command={exchangePage?undefined:"view"} disabled={busy||listLoading} onClick={()=>void load(cursor)}>读取更多内容记录</AaosButton>:null}</div></details>
        {pageId!=="16"?<details className="stitch-teaching-card stitch-teaching-preparations"><summary>本地准备文档</summary><section aria-label="重开准备正文" data-context-surface="learning" data-context-identity={stageIdentity}><h3>选择文档</h3><button disabled={busy||pending} type="button" data-context-command="refresh" onClick={()=>void listPreparations()}>读取准备文档列表</button><p>仅可编辑普通段落，其他格式和已绑定来源的文档保留原件。</p>{preparationListed&&!preparationRows.length?<p>本地文档列表为空。</p>:null}<ul>{preparationRows.map(row=><li key={row.document_id}><button disabled={busy||pending} type="button" onClick={()=>void openPreparation(row.document_id)}>重开正文 · {documentDisplayTitle(row.title)}</button><small>列表第 {row.version} 版 · 打开最新版</small></li>)}</ul>{preparationCursor?<button disabled={busy||pending} type="button" data-context-command="view" onClick={()=>void listPreparations(true)}>读取更多正文文档</button>:null}</section></details>:null}
      </aside>
    </div>
    {pageId!=="16"?<ExternalPracticeActions items={items} disabled={busy||pending||!!preparationAttempt.current} onPrepare={(action,basis)=>void preparePractice(action,basis)}/>:null}
  </>;
  return <>
    {inLibrary&&learningWorkspace}
    <section ref={editor} className="stitch-teaching" data-teaching-step={exchangePage?undefined:pageId}
      data-context-surface={exchangePage?undefined:"learning"} data-context-identity={exchangePage?undefined:stageIdentity} hidden={practicing} aria-label="学习内容与实践">
    {inLibrary&&<div className="teaching-record-actions">
      <AaosButton data-context-command="resume" variant="secondary" className="teaching-return" type="button" ref={manualBack}
        onClick={()=>showEditor(false)}>返回练习</AaosButton>
      {recordRules}
    </div>}
    {!embedded&&!libraryTabs&&<SecondaryRail className="tide-section-rail" title="学习内容与实践" label="学习内容工具">
      <div className="aaos-rail-list stitch-teaching-stages">{pages.map(([id,label,Icon])=><button type="button" key={id} className="aaos-rail-item" aria-pressed={pageId===id} disabled={busy||pending} onClick={()=>id==="16"&&onOpenTeachingExchange?onOpenTeachingExchange():onOpenPage?.(id)}><Icon size={18} aria-hidden/><span className="aaos-rail-label">{label}</span></button>)}</div>
    </SecondaryRail>}
    {overviewStage?<GlassSurface as="section" material="pane" lens={false} className="sideglass-stage-body sideglass-teaching-body">
      {teachingHeader}<div className="sideglass-teaching-overview-scroll" role="region" aria-label="教学任务与记录" tabIndex={0}>{teachingBody}</div>
    </GlassSurface>:<>{teachingHeader}{teachingBody}</>}
  </section></>;
}

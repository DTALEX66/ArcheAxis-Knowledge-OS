import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import { assertCoreDto, type ContextConsumptionDto, type ContextGrantDto, type DocumentDto, type MachineDocumentSummaryDto, type MachineDocumentsPageDto } from "../api/generated/core-contract";
import type { AssetPacketRequest } from "../api/generated/ai-asset-contract";
import type { AssetConsumption } from "../presentation/assetConsumption";
import { AaosButton } from "../design-system/AaosPrimitives";
import { AssetMachineSlots } from "../components/AssetMachineSlots";
import { MachineAnswerPanel } from "../components/MachineAnswerPanel";
import { MachineEvaluationPanel } from "../components/MachineEvaluationPanel";
import { failureMessage } from "../presentation/labels";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import { expiryDescription } from "../presentation/localExpiry";
import { compactIdentity, contextRowLabels } from "../presentation/display";
import { ContextSnapshotMismatch, verifyContextSnapshot } from "../presentation/contextSnapshot";
import { subscribeGrantWrites, useRetainedGrant, type GrantWrite } from "../presentation/useRetainedGrant";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import type { RubricResourceLanding } from "../presentation/personalAssetVisit";
import type { ObjectReference } from "../api/generated/research-contract";

type Selection = { document: DocumentDto; grant: ContextGrantDto; snapshot: ContextConsumptionDto; current: boolean;knowledge?:Record<string,unknown> };
type GrantSlot = "original" | "corrected";
export type ContextSelectionRequest = { slot: GrantSlot; sequence: number; snapshot: ContextConsumptionDto };
const unverified = (prior: Selection | null) => prior ? {...prior,current:false} : null;
type CorrectionSelection = { candidateId: string | null; successorId: string | null };
const record = (value: unknown): Record<string,unknown> => { if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("上下文格式不兼容"); return value as Record<string,unknown>; };
function readGrant(document: DocumentDto): ContextGrantDto { return assertCoreDto<ContextGrantDto>("ContextGrantDto",record(record(document.editor_json).attrs).archeaxis_context_grant); }
function snapshot(document: DocumentDto, grant: ContextGrantDto): ContextConsumptionDto { return {document_id:document.document_id,version:document.version,content_sha256:document.content_sha256,purpose:grant.purpose}; }
function selectionLabel(selection:Selection, permitted:boolean, now:number) {
  const {grant,current}=selection;
  if(grant.state==="revoked")return "已撤回";
  if(!current)return "授权待核对";
  if(grant.state!=="granted")return "待确认";
  if(grant.expires_at!=null && grant.expires_at<=now)return "已到期";
  return permitted?"已授权":"不适用于当前操作";
}
function eligible(selection: Selection | null, operation: "answer"|"retest", knowledgeId: string|null, now:number) {
  return !!selection && selection.current && selection.grant.state==="granted" && selection.grant.consumer==="local-machine"
    && selection.grant.operations.includes(operation) && !!knowledgeId && selection.grant.knowledge_id===knowledgeId
    && (selection.grant.expires_at===null || selection.grant.expires_at>now);
}

/** No inferred knowledge/permission/model: only exact persisted consumption snapshots. */
export function CanonicalAiJourneySpace({ returnAction, supplementalContent, resourceRubric, onOpenReference, active=true, grantWrite, contextSelection, initialConsumption, initialRetestConsumption, initialAssetConsumption, onTask, onCandidate, onOpenContext, onOpenReceipts }: {
  returnAction?: React.ReactNode;
  supplementalContent?: React.ReactNode; resourceRubric?: RubricResourceLanding; onOpenReference?:(reference:ObjectReference)=>void;
  active?: boolean; grantWrite?: GrantWrite; contextSelection?: ContextSelectionRequest;
  initialConsumption?: ContextConsumptionDto;initialRetestConsumption?:ContextConsumptionDto; initialAssetConsumption?:AssetPacketRequest; onTask?: (id:string)=>void; onCandidate?: (id:string)=>void;
  onOpenContext?: (slot?:"original"|"corrected",knowledgeId?:string)=>void;onOpenReceipts?:(taskId:string)=>void;
}) {
  const [rows,setRows]=useState<MachineDocumentSummaryDto[]>([]),[cursor,setCursor]=useState<string|null>(null);
  const [loaded,setLoaded]=useState(false),[listing,setListing]=useState(false);
  const [readingSlot,setReadingSlot]=useState<GrantSlot|null>(null);
  const reading=readingSlot!==null;
  const [listFailure,setListFailure]=useState<{reason:unknown}|null>(null);
  const [error,setError]=useState<unknown>(null),[message,setMessage]=useState("");
  const [original,setOriginal]=useState<Selection|null>(null),[corrected,setCorrected]=useState<Selection|null>(null);
  const [correction,setCorrection]=useState<CorrectionSelection>({candidateId:null,successorId:null});
  const [chooseOriginal,setChooseOriginal]=useState(false);
  const correctionRef=useRef(correction),correctedEpoch=useRef(0);
  const [latestTask,setLatestTask]=useState<string>();
  const evaluationDisclosure=useRef<HTMLDetailsElement>(null);
  useLayoutEffect(()=>{
    if(!active||!resourceRubric)return;
    const disclosure=evaluationDisclosure.current;
    if(!disclosure)return;
    disclosure.open=true;
    const section=disclosure.querySelector<HTMLElement>('[aria-label="固定评测准则"]');
    const scroller=disclosure.closest<HTMLElement>(".journey-workspace-content");
    if(section&&scroller){
      scroller.scrollTop+=section.getBoundingClientRect().top-scroller.getBoundingClientRect().top;
      section.focus({preventScroll:true});
    }
  },[active,resourceRubric]);
  const [assetHold,setAssetHold]=useState({answer:false,retest:false});
  const [assetAnswer,setAssetAnswer]=useState<AssetConsumption|null>(null),[assetRetest,setAssetRetest]=useState<AssetConsumption|null>(null);
  const mounted=useRef(true),listEpoch=useRef(0),readEpoch=useRef(0),dirty=useRef(new Set<string>());
  const working=useOptionalCoreWorkingState(),session=working?.session,ownerEpoch=useRef(0);
  // A retained page can survive workspace replacement, restore and hiding.
  // A stopped selection is never allowed to overwrite its prior slot.
  useLayoutEffect(()=>{ownerEpoch.current++;},[active,session,working?.server?.workspace_id,working?.server?.restore_epoch,working?.server?.recovery_requires_confirmation]);
  function ownerIdentity() {
    const server=session?.getSnapshot().server;
    return JSON.stringify([server?.workspace_id,server?.restore_epoch,server?.recovery_requires_confirmation]);
  }
  const retestKey=initialRetestConsumption?JSON.stringify(initialRetestConsumption):"";
  const initialKey=initialConsumption ? JSON.stringify(initialConsumption) : "";
  const initialRetestOwner=useRef({retestKey,initialKey});
  function changeCorrection(next:CorrectionSelection) {
    const previous=correctionRef.current;
    if(previous.candidateId===next.candidateId&&previous.successorId===next.successorId)return;
    correctionRef.current=next;
    setCorrection(next);
    setChooseOriginal(false);
    // First reading a candidate may complete a preselected grant's binding. A
    // change to an established target requires a new explicit grant selection.
    if(previous.candidateId){correctedEpoch.current++;setCorrected(null);}
  }
  function blocked() { if (dirty.current.size) { setMessage("切换授权前请先处理草稿。"); return true; } return false; }
  async function list(next?:string) {
    const seq=++listEpoch.current;setListing(true);setListFailure(null);
    try {
      const page=await coreCommand<MachineDocumentsPageDto>("machine_contexts_list",next?{cursor:next}:{});
      if(!Array.isArray(page.items) || new Set(page.items.map(row=>row.document_id)).size!==page.items.length
        || (page.next_cursor!==null && typeof page.next_cursor!=="string") || (next && page.next_cursor===next)) throw new Error("上下文分页身份不兼容");
      if(!mounted.current || seq!==listEpoch.current)return;
      setRows(previous=>next?[...previous,...page.items.filter(row=>!previous.some(old=>old.document_id===row.document_id))]:page.items);setCursor(page.next_cursor);setLoaded(true);
    } catch(reason) {if(mounted.current && seq===listEpoch.current)setListFailure({reason});}
    finally {if(mounted.current && seq===listEpoch.current)setListing(false);}
  }
  async function select(which:GrantSlot,expected:MachineDocumentSummaryDto|ContextConsumptionDto,refresh=false) {
    const id=expected.document_id;
    if(!refresh && blocked())return;
    const seq=++readEpoch.current;setReadingSlot(which);setError(null);setMessage("");
    const targetEpoch=correctedEpoch.current,owner=ownerEpoch.current,identity=ownerIdentity();
    const live=()=>mounted.current&&seq===readEpoch.current&&owner===ownerEpoch.current&&identity===ownerIdentity()&&(which==="original"||targetEpoch===correctedEpoch.current);
    try {
      const document=await coreCommand<DocumentDto>("document_get",{document_id:id});
      verifyContextSnapshot(expected,document);
      const grant=readGrant(document),actual=snapshot(document,grant);
      if("purpose" in expected && expected.purpose!==actual.purpose)throw new ContextSnapshotMismatch();
      if(!live())return;
      if(!refresh && blocked())return;
      let knowledgeCurrent=true;let knowledge:Record<string,unknown>|undefined;if(grant.knowledge_id){knowledge=record(await coreCommand("knowledge_get",{id:grant.knowledge_id}));if(knowledge.knowledge_id!==grant.knowledge_id||typeof knowledge.body!=="string"||typeof knowledge.version!=="string"||!knowledge.version)throw new Error("知识当前正文与修订未核对");knowledgeCurrent=knowledge.status==="accepted"&&!(which==="corrected"&&Array.isArray(knowledge.superseded_by)&&knowledge.superseded_by.length>0);}
      if(!live())return;
      // A user can start editing while the knowledge read is in flight. Never
      // replace either slot after that new draft has appeared.
      if(!refresh && blocked())return;
      const value:Selection={document,grant,snapshot:actual,current:knowledgeCurrent,knowledge};
      if(which==="original"){setOriginal(value);if(!refresh)setChooseOriginal(false);if(original?.grant.knowledge_id!==grant.knowledge_id){setLatestTask(undefined);changeCorrection({candidateId:null,successorId:null});setCorrected(null);}}
      else setCorrected(value);
      setMessage(grant.state==="revoked"?"授权已撤回，历史仍可读。":"");
      return true;
    } catch(reason) {
      if(!live())return;
      setError(reason);
      // Preserve history and unfinished work, never the old slot's permission.
      // A mismatched snapshot also invalidates a shared or dependent grant.
      if(which==="original")setOriginal(unverified);
      else setCorrected(unverified);
      if(reason instanceof ContextSnapshotMismatch){
        if(which==="original")setCorrected(unverified);
        else setOriginal(old=>old?.document.document_id===id?unverified(old):old);
      }
    } finally {if(mounted.current && seq===readEpoch.current)setReadingSlot(null);}
  }
  useEffect(()=>{
    mounted.current=true;
    const listener=(event:Event)=>{const value=(event as CustomEvent<{owner?:string;dirty?:boolean}>).detail;if(!value?.owner)return;if(value.dirty)dirty.current.add(value.owner);else dirty.current.delete(value.owner);};
    window.addEventListener("archeaxis-draft-dirty",listener);
    return ()=>{mounted.current=false;listEpoch.current++;readEpoch.current++;window.removeEventListener("archeaxis-draft-dirty",listener);};
  },[]);
  // The context editor may replace the current version while this page is
  // retained. Refresh only the selector. The pinned history is independent.
  useEffect(()=>{
    if(!active)return;
    void list();
    const unsubscribe=subscribeGrantWrites(change=>{
      if(change.state==="settled")void list();
    });
    return ()=>{ listEpoch.current++; unsubscribe(); };
  },[active,session,working?.server?.workspace_id,working?.server?.restore_epoch]);
  useLayoutEffect(()=>{
    if(!contextSelection)return;
    // A direct choice in P13 supersedes the selected slot before paint. Do not
    // replay the original grant when the user only asked to bind a retest.
    const {slot,snapshot}=contextSelection;
    if(slot==="original")setOriginal(unverified);
    else setCorrected(unverified);
    void select(slot,snapshot);
  },[contextSelection?.sequence]);
  useEffect(()=>{
    if(initialRetestOwner.current.retestKey!==retestKey)initialRetestOwner.current={retestKey,initialKey};
    let alive=true;
    void(async()=>{
      if(initialConsumption && !(await select("original",initialConsumption)))return;
      if(alive&&initialRetestConsumption&&initialRetestOwner.current.initialKey===initialKey)await select("corrected",initialRetestConsumption);
    })();
    return()=>{alive=false;};
  },[initialKey,retestKey]);
  const knowledgeId=original?.grant.knowledge_id??null;
  const retestKnowledgeId=correction.successorId??correction.candidateId;
  // A grant can expire while this view remains open. Refresh locally, without calling Core or a model.
  const [expiryTick,tickExpiry]=useState(0);
  const now=Math.floor(Date.now()/1000);
  const nextExpiry=Math.min(...[original,corrected].map(item=>item?.grant.expires_at)
    .filter((value):value is number=>value!=null&&value>now));
  useEffect(()=>{
    if(!Number.isFinite(nextExpiry))return;
    const timer=window.setTimeout(()=>tickExpiry(n=>n+1),Math.min(2_147_483_647,Math.max(0,nextExpiry*1000-Date.now())));
    return ()=>window.clearTimeout(timer);
  },[nextExpiry,expiryTick]);
  const answerHold=useRetainedGrant(active,original?.grant.state==="granted"?original.document:null,grantWrite,true);
  const retestHold=useRetainedGrant(active,corrected?.grant.state==="granted"?corrected.document:null,grantWrite,true);
  const assetPending=assetHold.answer||assetHold.retest;
  // Dock can park this page without changing its page ID or unmounting a pending request.
  const answerBlocked=!active||!!answerHold||readingSlot==="original"||original?.current===false;
  const retestBlocked=!active||!!retestHold||readingSlot==="corrected"||corrected?.current===false;
  const answerPermission=!answerBlocked&&eligible(original,"answer",knowledgeId,now)?original!.snapshot:undefined;
  const retestPermission=!retestBlocked&&eligible(corrected,"retest",retestKnowledgeId,now)?corrected!.snapshot:undefined;
  function receiveCandidate(id:string){
    if(correctionRef.current.candidateId!==id)changeCorrection({candidateId:id,successorId:null});
    onCandidate?.(id);
  }
  function receiveRetestTarget(id:string|null){
    const {candidateId}=correctionRef.current;
    if(candidateId)changeCorrection({candidateId,successorId:id===candidateId?null:id});
  }
  function receiveTask(id:string){setLatestTask(id);onTask?.(id);}
  const rowLabels=contextRowLabels(rows);
  const correctedChoice=correction.successorId?"选择纠正后继授权":"选择纠正候选授权";
  // List summaries do not establish eligibility. Offer a single, explicit slot
  // per row, and rely on the exact document/knowledge reads above to check it.
  const selectionSlot=retestKnowledgeId&&!chooseOriginal?"corrected":"original";
  const rowAction=selectionSlot==="corrected"?correctedChoice:"选择原知识授权";
  const emptyList=loaded&&!listing&&!listFailure&&!error&&!rows.length;
  return <section aria-label="纠正、评测与复测内容" data-section="ai-journey">
    <header className="journey-workspace-header">
      <div className="journey-title-row"><h2>回答质量与反馈</h2>{returnAction}</div>
      <div className="journey-progress-caption"><span>当前处理阶段 · 不代表评测通过</span><ol className="journey-progress" aria-label="当前任务进度">
        <li aria-current={!latestTask&&!retestKnowledgeId?"step":undefined}>准备回答</li>
        <li aria-current={latestTask&&!retestKnowledgeId?"step":undefined}>人工评阅与纠正依据</li>
        <li aria-current={retestKnowledgeId?"step":undefined}>独立复测与结果证据</li>
      </ol></div>
    </header>
    <div className="journey-workspace-content" aria-label="回答与评阅任务内容" role="region" tabIndex={0}>
    <section className="journey-step" aria-label="实际上下文授权" data-context-surface="journey" data-context-identity={JSON.stringify([latestTask,retestKnowledgeId,selectionSlot])} data-list-unavailable={!!listFailure&&!rows.length&&!original&&!corrected||undefined}>
      <h3>{selectionSlot==="corrected"?(retestPermission?"已选复测授权":"选择复测授权"):answerPermission?original?.document.title:emptyList?"选择要用于回答的知识":"选择已保存授权"}</h3>
      <p>{emptyList&&!original?"先在「授权上下文」选择知识，确认用途和使用范围。只保存草稿不会授权。":selectionSlot==="original"&&answerPermission?"核对当前知识后，输入要回答的问题。":selectionSlot==="corrected"?(correction.successorId?"为已选后继知识选择独立复测授权。":"为当前纠正候选选择独立复测授权。"):"选择记录后核对当前授权，也可以从历史中继续评阅。"}</p>
      {retestKnowledgeId?<div className="ai-grant-actions">
        {chooseOriginal?<><p role="status">改选其他原知识会切换当前旅程并解除此纠正复测绑定；已保存记录仍可从历史读取。</p><button disabled={reading} onClick={()=>setChooseOriginal(false)}>取消更换原知识授权</button></>:<button disabled={reading} onClick={()=>{if(!blocked())setChooseOriginal(true);}}>更换原知识授权</button>}
      </div>:null}
      <details><summary>查看授权说明</summary><p>回答和复测分别授权，纠正后需绑定对应知识。</p><p>使用时会再次核对，运行完成不代表评测通过。</p></details>
      <div className="ai-grant-toolbar">
      <div className="ai-grant-actions" role="group" aria-label="授权与任务操作">
    {onOpenContext?<AaosButton variant={!listFailure&&!rows.length&&!original?"primary":"secondary"} onClick={()=>onOpenContext("original",knowledgeId??undefined)}>管理本次知识授权</AaosButton>:null}
    {retestKnowledgeId&&onOpenContext?<button data-context-command="revisit" data-context-label="查看独立复测授权选项" onClick={()=>onOpenContext("corrected",retestKnowledgeId)}>{correction.successorId?"为所选纠正后继建立独立复测授权":"为此纠正知识建立独立复测授权"}</button>:null}
    {latestTask&&onOpenReceipts?<button data-context-command="details" onClick={()=>onOpenReceipts(latestTask)}>查看本次运行详细记录</button>:null}
      </div>
      <div className="aaos-read-recovery" data-read-failed={!!listFailure||undefined} role="group" aria-label="读取与恢复授权列表">
      {listFailure?<p role="alert">授权列表读取失败，请刷新。</p>:null}
      <AaosButton data-context-command="refresh" variant={listFailure?"primary":"secondary"} disabled={listing} onClick={()=>void list()}>刷新上下文列表</AaosButton>
      {listFailure?<RawReceiptButton label="授权列表读取失败" payload={listFailure.reason}/>:null}
      </div>
      </div>
      {listing?<p role="status">正在读取授权…</p>:null}
      {rows.length?<ul className="ai-grant-rows">{rows.map((row,index)=>{
        const selected=selectionSlot==="corrected"?corrected:original;
        const hold=selectionSlot==="corrected"?retestHold:answerHold;
        const sameRecord=selected?.document.document_id===row.document_id;
        const changed=sameRecord&&(selected.document.version!==row.version||selected.document.content_sha256!==row.content_sha256);
        const revoked=sameRecord&&!changed&&(hold?.revoked||selected.grant.state==="revoked");
        const action=changed?"核对当前版本":revoked?"查看撤回记录":rowAction;
        return <li key={row.document_id} data-context-surface="journey-grant" data-context-identity={JSON.stringify([selectionSlot,row.document_id,row.version,row.content_sha256])}>
        <span>{rowLabels[index]} · 第 {row.version} 版{changed?" · 与已选版本不同":revoked?" · 已撤回":""}</span>
        <button data-context-command="open" data-context-label={action} aria-label={`${action} ${rowLabels[index]}`} disabled={reading||listing} onClick={()=>void select(selectionSlot,row)}>{action}</button>
      </li>})}</ul>:null}
      {cursor?<button disabled={listing} onClick={()=>void list(cursor)}>读取更多上下文</button>:null}
    </section>
    {error!=null?<><p role="alert">{error instanceof ContextSnapshotMismatch?error.message:failureMessage(error)}</p><RawReceiptButton label="授权读取失败" payload={error}/></>:message?<p role="status">{message}</p>:null}
    {original||corrected?<div className="ai-journey-grants">{([original,corrected] as const).map((selection,index)=>selection?<section key={index} data-context-surface="authorization-snapshot" data-context-identity={JSON.stringify([selection.document.document_id,selection.document.version,selection.document.content_sha256])} aria-label={index===0?"原知识授权快照":"纠正候选授权快照"}>
      <h3>{index===0?"原知识授权":"纠正候选授权"}</h3>
        <p>{selection.document.title} · 第 {selection.document.version} 版 · <strong aria-live="polite">{(index===0?answerHold:retestHold)?.label??selectionLabel(selection,!!(index===0?answerPermission:retestPermission),now)}</strong></p><p>用途：{selection.grant.purpose}</p>
        <details className="journey-evidence"><summary>核对正文与授权依据</summary><p>授权依据：{selection.grant.authorization_basis||"未填写"}</p>
        {selection.knowledge?<><p>知识修订 <span title={String(selection.knowledge.version)}>{compactIdentity(String(selection.knowledge.version))}</span></p><pre aria-label={index===0?"原知识当前正文":"纠正知识当前正文"}>{String(selection.knowledge.body)}</pre></>:null}</details>
        <p>有效期：{expiryDescription(selection.grant.expires_at)} · {(index===0?answerPermission:retestPermission)?"本机允许":"记录范围："}{selection.grant.operations.map(operation => operation === "answer" ? "回答" : "复测").join(" / ")}</p>
        {(index===0?answerHold:retestHold)?.error!=null?<RawReceiptButton label={index===0?"回答授权核对失败":"复测授权核对失败"} payload={(index===0?answerHold:retestHold)?.error}/>:null}
        <button data-context-command="verify" disabled={reading} onClick={()=>void select(index===0?"original":"corrected",selection.snapshot,true)}>检查授权是否仍有效</button>
        <RawReceiptButton label={index===0?"原知识授权详细信息":"纠正候选授权详细信息"} payload={selection}/>
    </section>:null)}</div>:null}
    {!corrected&&retestKnowledgeId?<p>请选择对应的复测授权。</p>:null}
    <details className="journey-option" open={assetPending||!!initialAssetConsumption||!!assetAnswer||!!assetRetest}>
      <summary>附加 AI 资产授权{assetPending?" · 待核对":assetAnswer||assetRetest?" · 已选择":"（可选）"}</summary>
      <AssetMachineSlots initial={initialAssetConsumption} onAnswer={setAssetAnswer} onRetest={setAssetRetest} blocked={blocked}
        onHoldChange={(op,held)=>setAssetHold(old=>old[op]===held?old:{...old,[op]:held})}/>
    </details>
    {knowledgeId?<MachineAnswerPanel answerHold={answerBlocked||assetHold.answer} retestHold={retestBlocked||assetHold.retest} knowledgeId={knowledgeId} scoped contextGrant={answerPermission} retestContextGrant={retestPermission} retestGrantKnowledgeId={retestPermission?retestKnowledgeId??undefined:undefined} assetScoped={!!assetAnswer||assetHold.answer} retestAssetScoped={!!assetRetest||assetHold.retest} assetContextGrant={!assetHold.answer&&assetAnswer?.current?assetAnswer.request:undefined} retestAssetContextGrant={!assetHold.retest&&assetRetest?.current?assetRetest.request:undefined} onTask={receiveTask} onCandidate={receiveCandidate} onRetestTarget={receiveRetestTarget}/>:null}
    <details ref={evaluationDisclosure} className="journey-option" open={!!latestTask}>
      <summary>{latestTask?"评阅本次回答":"找回历史回答与人工评测"}</summary>
      <MachineEvaluationPanel taskId={latestTask} resourceRubric={active?resourceRubric:undefined} onOpenReference={onOpenReference}/>
    </details>
    {supplementalContent}
    </div>
  </section>;
}

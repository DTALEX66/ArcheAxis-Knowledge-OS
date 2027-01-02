import { machineExcerpt, machineTime } from "../presentation/machineHistory";
import { compactIdentity } from "../presentation/display";
import { resolveProductModel } from "../runtime/modelBinding";
import type { ModelLane } from "../api/generated/model-configuration-contract";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { ContextConsumptionDto, MachineTaskRowDto, MachineTasksPageDto, MachineInventoryDto, MachineJournalStatusDto, MachineCancelDto } from "../api/generated/core-contract";
import { assertAiAssetDto, type AssetPacketRequest, type MachineAssetContext } from "../api/generated/ai-asset-contract";
import { sameAssetPin } from "../presentation/assetConsumption";
import { ApiError, type MachineAdmissionRefusal } from "../api/client";
import { readMachineAdmissionRefusal } from "../api/machineAdmission";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { RawReceiptButton } from "./DiagnosticConsole";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { subscribeGrantWrites } from "../presentation/useRetainedGrant";
import type { PendingMachine } from "../presentation/coreWorkingState";
import { assertUiWorkingState, type UiWorkingStateMachineResponseFormat } from "../api/generated/ui-working-state-contract";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid response");
  return value as Record<string, unknown>;
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item as Record<string,unknown>).sort(([a],[b]) => a<b?-1:a>b?1:0)) : item);
}

async function hashCanonical(value: unknown): Promise<string> {
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(canonical(value)));
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
}

function normalizeResponseFormat(raw: unknown): UiWorkingStateMachineResponseFormat | undefined {
  if (raw == null) return undefined;
  const format=assertUiWorkingState<UiWorkingStateMachineResponseFormat>("MachineResponseFormat",raw);
  const schema=format.json_schema.schema;
  const required=[...schema.required].sort();
  if (canonical(required)!==canonical(Object.keys(schema.properties).sort())) throw new Error("invalid response format fields");
  return {...format,json_schema:{...format.json_schema,schema:{...schema,required}}};
}

async function responseFormatBinding(raw: unknown) {
  const response_format=normalizeResponseFormat(raw);
  return response_format ? {response_format,response_format_sha256:await hashCanonical(response_format)} : {};
}

function matchResponseFormat(request: unknown, expected: {response_format?:unknown;response_format_sha256?:unknown}) {
  const {response_format,response_format_sha256}=record(request??{});
  if (canonical(response_format??null)!==canonical(expected.response_format??null)
    || (response_format_sha256??null)!==(expected.response_format_sha256??null)) throw new Error("response format binding mismatch");
}

async function frozenFingerprint(entry: PendingMachine): Promise<string> {
  const body=entry.body;
  const responseFormat=normalizeResponseFormat(body.response_format);
  const request={knowledge_id:body.knowledge_id,question:body.question,max_tokens:body.max_tokens,timeout_s:body.timeout_s,
    context_grant:body.context_grant??null,asset_context_grant:body.asset_context_grant??null,
    client_request_id:entry.operation==="answer"?body.client_request_id??null:null,
    retest_of:entry.operation==="retest"?body.retest_of??null:null,...(body.model===undefined?{}:{model:body.model}),...(body.model_configuration===undefined?{}:{model_configuration:body.model_configuration}),...(responseFormat?{response_format:responseFormat}:{})};
  return hashCanonical({operation:entry.operation,request});
}

type ReviewAction = "accepted" | "rejected" | "deprecated";
type RetestSuccessor = { id:string; version:string; body:string };

// A permission withdrawn and then restored during the same await still invalidates the click.
function useAccessRevision(inputs: unknown[], grantId?: string) {
  const key=canonical(inputs);
  const revision=useRef(0);
  useLayoutEffect(()=>()=>{ revision.current+=1; },[key]);
  // Invalidate immediately, even before React commits a sibling's pending grant state.
  useLayoutEffect(()=>grantId ? subscribeGrantWrites(change=>{
    if (change.id===grantId) revision.current+=1;
  }) : undefined,[grantId]);
  return revision;
}

function validateHistoricalGrant(doc:Record<string,unknown>, operation:"answer"|"retest") {
  // Older records may omit a consumption receipt. Never infer current permission from this record.
  if (doc.context_authorization===undefined) return;
  const receipt=record(doc.context_authorization);
  const pin=record(doc.request??{}).context_grant;
  if (pin==null && receipt.mode==="legacy_knowledge_eligibility_only"
    && receipt.context_grant==="NOT_PROVIDED" && receipt.scoped_context_qualification===false) return;
  const grant=record(pin), auth=record(receipt.authorization);
  if (typeof grant.document_id!=="string" || !grant.document_id || grant.document_id!==receipt.document_id
    || typeof grant.version!=="number" || !Number.isSafeInteger(grant.version) || grant.version<1 || grant.version!==receipt.version
    || typeof grant.content_sha256!=="string" || !/^[a-f0-9]{64}$/.test(grant.content_sha256) || grant.content_sha256!==receipt.content_sha256
    || receipt.operation!==operation || receipt.current_permission_valid!==true
    || auth.schema!=="archeaxis.context-grant/v1" || auth.state!=="granted" || auth.consumer!=="local-machine"
    || auth.knowledge_id!==doc.knowledge_id || typeof grant.purpose!=="string" || grant.purpose!==auth.purpose
    || !Array.isArray(auth.operations) || !auth.operations.includes(operation)) throw new Error("grant receipt mismatch");
}

function validateRetestExecution(doc:Record<string,unknown>, required:boolean) {
  const request=record(doc.request);
  const execution=record(doc.execution_request??{});
  const timeout=execution.timeout_s;
  if (timeout!==undefined && (typeof timeout!=="number" || !Number.isInteger(timeout) || timeout<1 || timeout>120))
    throw new Error("invalid retest timeout");
  if (request.timeout_s!==undefined && request.timeout_s!==timeout) throw new Error("conflicting retest timeout");
  // Legacy history stored only a timeout. A v1 envelope must bind the complete request.
  if (required || Object.keys(execution).some(key=>key!=="timeout_s")) {
    if (execution.schema!=="archeaxis.machine-retest-execution/v1" || timeout===undefined
      || canonical(execution.request)!==canonical(request) || typeof execution.context_sha256!=="string"
      || !/^[a-f0-9]{64}$/.test(execution.context_sha256)) throw new Error("retest execution envelope mismatch");
  }
  return execution;
}

function lineageIds(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every(id=>typeof id==="string" && /^[A-Za-z0-9_-]{1,128}$/.test(id))) throw new Error("invalid knowledge lineage");
  return value;
}

async function currentRetestTarget(id:string) {
  const qualification=record(await coreCommand("knowledge_qualification",{id}));
  if (qualification.knowledge_id!==id) throw new Error("retest target identity mismatch");
  return qualification.status==="accepted" && qualification.active===true && qualification.currentness==="current";
}

export function MachineAnswerPanel({ answerHold=false, retestHold=false, knowledgeId, contextGrant, retestContextGrant, retestGrantKnowledgeId, scoped = false, assetContextGrant, retestAssetContextGrant, assetScoped=false, retestAssetScoped=false, onTask, onCandidate, onRetestTarget }: {
  answerHold?: boolean; retestHold?: boolean;
  knowledgeId: string; contextGrant?: ContextConsumptionDto; retestContextGrant?: ContextConsumptionDto;
  retestGrantKnowledgeId?:string; scoped?: boolean; assetContextGrant?:AssetPacketRequest; retestAssetContextGrant?:AssetPacketRequest; assetScoped?:boolean; retestAssetScoped?:boolean; onTask?: (id: string) => void; onCandidate?: (id: string) => void; onRetestTarget?: (id:string|null)=>void;
}) {
  const answerScoped=scoped||assetScoped||!!assetContextGrant;
  const working=useOptionalCoreWorkingState();
  const pendingAnswer=useRef<PendingMachine|null>(null);
  const pendingRetest=useRef<PendingMachine|null>(null);
  const [restoredPending,setRestoredPending]=useState(false);
  const [withheldAudit,setWithheldAudit]=useState<{taskId:string;entry:PendingMachine;failed?:true}|null>(null);
  const [selectedJournal,setSelectedJournal]=useState("");
  const [question, setQuestion] = useState("");
  const editedQuestion=useRef(false);
  const answerAccess=useAccessRevision([knowledgeId,answerHold,scoped,contextGrant,assetScoped,assetContextGrant],contextGrant?.document_id);
  const retestAccess=useAccessRevision([knowledgeId,retestHold,scoped,retestContextGrant,retestGrantKnowledgeId,retestAssetScoped,retestAssetContextGrant],retestContextGrant?.document_id);
  const [answer, setAnswer] = useState<Record<string, unknown> | null>(null);
  const [task, setTask] = useState<unknown>(null);
  const [corrected, setCorrected] = useState("");
  const [note, setNote] = useState("");
  const [correctionAuthor, setCorrectionAuthor] = useState("");
  const [reviewer, setReviewer] = useState("");
  const [reviewNote, setReviewNote] = useState("");
  const [correction, setCorrection] = useState<Record<string, unknown> | null>(null);
  const [candidate, setCandidate] = useState<Record<string, unknown> | null>(null);
  const [successors,setSuccessors]=useState<RetestSuccessor[]|null>(null);
  const [successor,setSuccessor]=useState<RetestSuccessor|null>(null);
  const [retest, setRetest] = useState<Record<string, unknown> | null>(null);
  const [retestTask, setRetestTask] = useState<unknown>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [inventoryError, setInventoryError] = useState<unknown>(null);
  const [inventory, setInventory] = useState<MachineInventoryDto|null>(null);
  const [inventoryBusy, setInventoryBusy] = useState(false);
  const [lane,setLane]=useState<ModelLane>("fast");
  const [maxTokens, setMaxTokens] = useState<2048|4096>(2048);
  const inventoryPending = useRef(false);
  const alive = useRef(true);
  const epoch = useRef(0);
  const [history, setHistory] = useState<MachineTaskRowDto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [withheld, setWithheld] = useState(false);
  const [admissionRefusal,setAdmissionRefusal]=useState<MachineAdmissionRefusal|null>(null);
  const [retestFailure,setRetestFailure]=useState<{phase:string;status:number|null;code:string;reason_code?:string;diagnostics?:Record<string,unknown>;execution?:ApiError["execution"]}|null>(null);
  const [answerFailure,setAnswerFailure]=useState<unknown>(null);
  const frozenAnswer = useRef<Record<string, unknown> | null>(null);
  const frozenRetest = useRef<Record<string, unknown> | null>(null);
  const dirtyOwner = useId(); const savedReview = useRef("");
  const requestLive = (generation: number) => alive.current && epoch.current === generation;
  function staleResult(generation: number, permission: number, access: {current:number}) {
    if (!requestLive(generation)) return true;
    if (permission===access.current) return false;
    // This request already left the panel. Keep its identity and the user's draft for reconciliation.
    setUncertain(true);
    setMessage("授权已变化，未显示返回内容。请核对机器学习历史。");
    return true;
  }
  const originalHasSuccessors=Array.isArray(candidate?.superseded_by) && candidate.superseded_by.length>0;
  const targetNeedsGrant=scoped||Boolean(successor)||retestAssetScoped||Boolean(retestAssetContextGrant)||record(answer?.request??{}).asset_context!==undefined;
  const targetGrant=Boolean(retestContextGrant) && (!successor || retestGrantKnowledgeId===successor.id);
  const targetNeedsAsset=retestAssetScoped||record(answer?.request??{}).asset_context!==undefined;
  const retestDisabled=retestHold||restoredPending||busy||uncertain||withheld||Boolean(retest)
    || (!frozenRetest.current&&((targetNeedsGrant&&!targetGrant)||(targetNeedsAsset&&!retestAssetContextGrant)));

  function resetRetestTarget() {
    setSuccessors(null);setSuccessor(null);onRetestTarget?.(null);
  }

  useEffect(() => {
    alive.current = true; epoch.current += 1;
    frozenAnswer.current = null; frozenRetest.current = null; savedReview.current = "";
    pendingAnswer.current=null;pendingRetest.current=null;setRestoredPending(false);setWithheldAudit(null);setSelectedJournal("");
    setRetestFailure(null);
    setAnswerFailure(null);
    inventoryPending.current = false; setInventoryBusy(false); setInventory(null); setInventoryError(null); setMaxTokens(2048);
    setAnswer(null); setTask(null); setCorrection(null); setCandidate(null); setRetest(null); setRetestTask(null); resetRetestTarget();
    editedQuestion.current=false; setQuestion(""); setCorrected(""); setNote(""); setReviewNote(""); setReviewer(""); setCorrectionAuthor("");
    setHistory([]); setCursor(null); setBusy(false); setUncertain(false); setWithheld(false); setAdmissionRefusal(null); setMessage("");
    return () => { alive.current = false; epoch.current += 1; window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:dirtyOwner,dirty:false}})); };
  }, [knowledgeId]);
  useEffect(()=>{
    if(!working||working.status!=="ready"||pendingAnswer.current||pendingRetest.current)return;
    const entries=Object.values(working.state.pending_machine??{}).filter(e=>e.owner_knowledge_id===knowledgeId);
    if(entries.length>1){setUncertain(true);setRestoredPending(true);setMessage("有多条未确认机器请求，请逐条核对。");return;}
    if(entries.length!==1)return;
    const entry=entries[0];
    if(entry.operation==="answer"){pendingAnswer.current=structuredClone(entry);frozenAnswer.current=Object.freeze(structuredClone(entry.body));}
    else {pendingRetest.current=structuredClone(entry);frozenRetest.current=Object.freeze(structuredClone(entry.body));}
    if(!editedQuestion.current)setQuestion(entry.body.question);
    setMaxTokens(entry.body.max_tokens===4096?4096:2048);
    setUncertain(true);setRestoredPending(true);setMessage("已恢复未确认的机器请求，请核对历史。");
  },[knowledgeId,working?.status,working?.state.pending_machine]);
  useEffect(()=>{
    if(!working||working.status!=="ready"||busy)return;
    const entries=Object.values(working.state.pending_machine??{}).filter(entry=>entry.owner_knowledge_id===knowledgeId);
    if(pendingAnswer.current&&!entries.some(entry=>entry.journal_id===pendingAnswer.current?.journal_id)){pendingAnswer.current=null;frozenAnswer.current=null;}
    if(pendingRetest.current&&!entries.some(entry=>entry.journal_id===pendingRetest.current?.journal_id)){pendingRetest.current=null;frozenRetest.current=null;}
    if(entries.length===1&&!pendingAnswer.current&&!pendingRetest.current&&restoredPending){
      const entry=entries[0];
      if(entry.operation==="answer"){pendingAnswer.current=structuredClone(entry);frozenAnswer.current=structuredClone(entry.body);}
      else {pendingRetest.current=structuredClone(entry);frozenRetest.current=structuredClone(entry.body);}
      if(!editedQuestion.current)setQuestion(String(entry.body.question));
      setMaxTokens(entry.body.max_tokens===4096?4096:2048);
    }
    if(selectedJournal&&!entries.some(entry=>entry.journal_id===selectedJournal))setSelectedJournal("");
    if(entries.length===0&&restoredPending&&!withheldAudit){
      pendingAnswer.current=null;pendingRetest.current=null;frozenAnswer.current=null;frozenRetest.current=null;
      setRestoredPending(false);setUncertain(false);setWithheld(false);
      setMessage("暂无待核对请求，已保留草稿。");
    }
  },[working?.status,working?.state.pending_machine,knowledgeId,busy,restoredPending,selectedJournal,withheldAudit]);
  useEffect(()=>{
    if(!withheldAudit||!working||working.status!=="ready"||working.state.pending_machine?.[withheldAudit.entry.journal_id])return;
    if(pendingAnswer.current?.journal_id===withheldAudit.entry.journal_id){pendingAnswer.current=null;frozenAnswer.current=null;}
    if(pendingRetest.current?.journal_id===withheldAudit.entry.journal_id){pendingRetest.current=null;frozenRetest.current=null;}
    setWithheldAudit(null);setWithheld(false);setUncertain(false);
    setRestoredPending(Object.values(working.state.pending_machine??{}).some(entry=>entry.owner_knowledge_id===knowledgeId));
    setMessage("已结束待核对记录，历史保留。");
  },[withheldAudit,working?.status,working?.state.pending_machine,knowledgeId]);
  async function readInventory() {
    if (inventoryPending.current || busy || uncertain || frozenRetest.current) return;
    const generation = epoch.current;
    inventoryPending.current = true; setInventoryBusy(true); setInventory(null); setInventoryError(null);
    try {
      const value = await coreCommand<MachineInventoryDto>("machine_inventory");
      if (requestLive(generation)) setInventory(value);
    } catch (error) {
      if (requestLive(generation)) { setInventory(null); setInventoryError(error); }
    } finally {
      if (requestLive(generation)) { inventoryPending.current = false; setInventoryBusy(false); }
    }
  }
  function downstreamDirty() {
    return corrected.trim() !== String(correction?.corrected_answer ?? "") || note.trim() !== String(correction?.error_note ?? "")
      || correctionAuthor.trim() !== String(correction?.reviewer ?? "")
      || canonical([reviewer.trim(),reviewNote.trim()]) !== (savedReview.current || canonical([String(correction?.reviewer ?? ""),""]));
  }
  useEffect(() => {
    const dirty = busy || uncertain || !!frozenRetest.current || question.trim() !== String(answer?.question ?? "") || downstreamDirty();
    window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:dirtyOwner,dirty}}));
  },[busy,uncertain,question,corrected,note,correctionAuthor,reviewer,reviewNote,answer,correction,dirtyOwner]);

  function validateAnswer(value: Record<string, unknown>, id: string, expectedQuestion?: string) {
    const body = record(value.answer);
    if (value.schema !== "archeaxis.machine-answer/v1" || value.knowledge_id !== id
      || typeof value.answer_id !== "string" || !value.answer_id || typeof value.question !== "string"
      || !value.question.trim() || (expectedQuestion !== undefined && value.question !== expectedQuestion)
      || typeof body.answer !== "string" || !body.answer.trim() || typeof body.model !== "string" || !body.model
      || value.authority !== "candidate") throw new Error("answer identity mismatch");
  }

  function validateTask(proof: Record<string, unknown>, response: Record<string, unknown>, scope: string, taskId: string) {
    const stored = record(JSON.parse(String(proof.conditions)));
    validateHistoricalGrant(stored,scope==="runtime.retest"?"retest":"answer");
    const {response_format,response_format_sha256}=record(response.request??{});
    matchResponseFormat(stored.request,{response_format,response_format_sha256});
    if (proof.task_id !== taskId || proof.scope !== scope || proof.outcome !== "unmeasured"
      || proof.model_version !== record(response.answer).model || typeof proof.knowledge_version !== "string"
      || !proof.knowledge_version.startsWith(String(response.knowledge_id) + "@")
      || stored.schema !== response.schema || stored.answer_id !== response.answer_id || stored.answer_id!==taskId
      || stored.client_request_id!==response.client_request_id
      || canonical(stored.context_authorization)!==canonical(response.context_authorization)
      || stored.knowledge_id !== response.knowledge_id || stored.question !== response.question
      || canonical(stored.answer) !== canonical(response.answer)
      || stored.authority !== "candidate"
      || canonical(stored.request) !== canonical(response.request)) throw new Error("task identity mismatch");
    if (scope === "runtime.retest" && (proof.retest_of !== response.retest_of || response.retest_task_id!==taskId
      || canonical(stored.prior)!==canonical(response.prior)
      || stored.retest_task_id !== response.retest_task_id || stored.retest_of !== response.retest_of
      || canonical(stored.execution_request) !== canonical(response.execution_request))) throw new Error("retest binding mismatch");
    return stored;
  }

  function validateAssetContext(value:unknown,expected:AssetPacketRequest){const actual=assertAiAssetDto<MachineAssetContext>("MachineAssetContext",value);if(!sameAssetPin(actual.asset,expected.asset)||!sameAssetPin(actual.grant,expected.grant)||actual.consumer!==expected.consumer||actual.operation!==expected.operation)throw new Error("asset consumption receipt mismatch");}
  async function validateFrozenAnswer(response:Record<string,unknown>,request:Record<string,unknown>){
    validateAnswer(response,String(request.knowledge_id),String(request.question));
    matchResponseFormat(response.request,await responseFormatBinding(request.response_format));
    if(request.client_request_id!==undefined||request.asset_context_grant!==undefined){
      if(typeof request.client_request_id!=="string")throw new Error("missing frozen answer request identity");
      const expected=(await documentRequestIdentity(request.client_request_id)).replace("doc_req_","answer_req_");
      const proof=record(response.request);
      if(response.answer_id!==expected||response.client_request_id!==request.client_request_id
        ||proof.schema!=="archeaxis.machine-answer-request/v1"||proof.knowledge_id!==request.knowledge_id
        ||proof.question!==request.question||proof.max_tokens!==request.max_tokens||proof.timeout_s!==request.timeout_s
        ||typeof proof.context_sha256!=="string"||!/^[a-f0-9]{64}$/.test(proof.context_sha256)
        ||canonical(proof.context_grant)!==canonical(request.context_grant??null)
        ||canonical(proof.model_configuration??null)!==canonical(request.model_configuration??null)
        ||proof.model!==request.model || (request.model!==undefined&&(record(response.answer).model!==request.model||record(response.answer).requested_model!==request.model)))throw new Error("frozen answer identity mismatch");
      if(request.asset_context_grant!==undefined){
        if(canonical(proof.asset_context_grant)!==canonical(request.asset_context_grant)
          ||proof.asset_client_request_id!==request.client_request_id
          ||typeof proof.knowledge_context_sha256!=="string"||!/^[a-f0-9]{64}$/.test(proof.knowledge_context_sha256))throw new Error("frozen asset request mismatch");
        validateAssetContext(proof.asset_context,assertAiAssetDto<AssetPacketRequest>("AssetPacketRequest",request.asset_context_grant));
      }else if(proof.asset_context_grant!==undefined||proof.asset_context!==undefined)throw new Error("unexpected asset request");
    }
  }
  async function readHistory(more = false) {
    if (busy) return;
    const generation = epoch.current; setBusy(true);
    try {
      const page = await coreCommand<MachineTasksPageDto>("machine_tasks_list", {limit:20, ...(more && cursor ? {cursor} : {})});
      if (!Array.isArray(page.items) || (page.next_cursor !== null && typeof page.next_cursor !== "string")
        || (more && page.next_cursor !== null && page.next_cursor === cursor)) throw new Error("invalid history page");
      if (requestLive(generation)) { setHistory(previous => more ? [...previous, ...page.items.filter(row => !previous.some(p => p.task_id === row.task_id))] : page.items); setCursor(page.next_cursor); setMessage("已读取历史，未调用模型。"); }
    } catch { if (requestLive(generation)) setMessage("历史读取失败，执行状态待核对。"); }
    finally { if (requestLive(generation)) setBusy(false); }
  }

  async function restoreHistory(row: MachineTaskRowDto) {
    if (busy) return;
    if(row.scope==="runtime.execution.withheld"){await inspectWithheld(row);return;}
    const frozenMatch = frozenAnswer.current && (()=>{try {const doc=record(JSON.parse(row.conditions));return doc.client_request_id===frozenAnswer.current!.client_request_id && doc.question===question.trim();}catch{return false;}})();
    const restoredRetestMatch=frozenRetest.current&&row.scope==="runtime.retest"&&(()=>{try{const doc=record(JSON.parse(row.conditions));return doc.retest_of===frozenRetest.current!.retest_of&&doc.knowledge_id===frozenRetest.current!.knowledge_id&&doc.question===frozenRetest.current!.question;}catch{return false;}})();
    const pendingHistory=restoredPending&&(()=>{try{const doc=record(JSON.parse(row.conditions));return pendingEntries().some(entry=>
      row.scope==="runtime.retest"?entry.operation==="retest"&&entry.body.retest_of===doc.retest_of&&entry.body.knowledge_id===doc.knowledge_id
      :entry.operation==="answer"&&entry.body.client_request_id===doc.client_request_id&&entry.body.knowledge_id===doc.knowledge_id);}catch{return false;}})();
    if (downstreamDirty() || (frozenRetest.current&&!restoredRetestMatch&&!pendingHistory) || (question.trim() !== String(answer?.question ?? "") && !frozenMatch&&!restoredRetestMatch&&!pendingHistory)) {
      setMessage("请先保存草稿或核对当前请求。"); return;
    }
    const generation = ++epoch.current; setBusy(true);
    try {
      const proof = record(await coreCommand("machine_task_get", {task_id:row.task_id}));
      if (proof.task_id !== row.task_id || proof.scope !== row.scope || proof.conditions !== row.conditions) throw new Error("history identity changed");
      const doc = record(JSON.parse(String(proof.conditions)));
      const evaluation = row.scope === "runtime.evaluation.failed" ? doc : row.scope === "runtime.retest" ? record(record(doc.prior).conditions) : null;
      const original = evaluation ?? doc;
      validateAnswer(original, knowledgeId);
      if(row.scope==="runtime.answer" && row.task_id!==original.answer_id)throw new Error("answer row mismatch");
      const formatBinding=await responseFormatBinding(record(original.request??{}).response_format);
      matchResponseFormat(original.request,formatBinding);
      let selected:PendingMachine|null=null;
      if(row.scope==="runtime.retest"){
        matchResponseFormat(doc.request,formatBinding);
        const execution=validateRetestExecution(doc,!!formatBinding.response_format);
        const saved=record(doc.request), prior=record(doc.prior);
        if (doc.schema!=="archeaxis.machine-retest/v1" || doc.question!==original.question
          || saved.question!==doc.question || saved.knowledge_id!==doc.knowledge_id || saved.retest_of!==doc.retest_of
          || typeof record(doc.answer).answer!=="string" || !String(record(doc.answer).answer).trim()
          || (prior.outcome!==undefined && prior.outcome!=="failed")
          || (prior.model_version!==undefined && prior.model_version!==record(original.answer).model))
          throw new Error("retest history identity mismatch");
        const request={...saved,timeout_s:execution.timeout_s};
        const candidates=await Promise.all(pendingEntries().filter(entry=>entry.operation==="retest").map(async entry=>
          await frozenFingerprint(entry)===await frozenFingerprint({...entry,body:request as PendingMachine["body"]})?entry:null));
        const matches=candidates.filter((entry):entry is PendingMachine=>entry!==null);
        if(matches.length>1)throw new Error("ambiguous frozen retest history");selected=matches[0]??null;
        if(frozenRetest.current&&await frozenFingerprint({journal_id:"comparison",owner_knowledge_id:knowledgeId,operation:"retest",origin_restore_epoch:"initial",body:frozenRetest.current as PendingMachine["body"]})!==await frozenFingerprint({journal_id:"comparison",owner_knowledge_id:knowledgeId,operation:"retest",origin_restore_epoch:"initial",body:request as PendingMachine["body"]}))throw new Error("frozen retest history mismatch");
      }else{
        const matches=pendingEntries().filter(entry=>entry.operation==="answer"&&entry.body.client_request_id===original.client_request_id);
        if(matches.length>1)throw new Error("ambiguous frozen answer history");selected=matches[0]??null;
        if(selected)await validateFrozenAnswer(original,selected.body);
        else if(frozenAnswer.current)await validateFrozenAnswer(original,frozenAnswer.current);
      }
      if(pendingHistory&&!selected)throw new Error("frozen history input mismatch");
      if(record(original.request??{}).asset_context!==undefined)assertAiAssetDto<MachineAssetContext>("MachineAssetContext",record(original.request).asset_context);
      if(row.scope==="runtime.retest"&&record(doc.execution_request??{}).asset_context!==undefined)assertAiAssetDto<MachineAssetContext>("MachineAssetContext",record(doc.execution_request).asset_context);
      const originalTask = record(await coreCommand("machine_task_get", {task_id:original.answer_id}));
      const originalSaved=validateTask(originalTask, original, "runtime.answer", String(original.answer_id));
      let correctionValue: Record<string,unknown> | null = null;
      let candidateValue: Record<string,unknown> | null = null;
      if (evaluation) {
        correctionValue = record(evaluation.correction);
        if (correctionValue.answer_id !== original.answer_id || correctionValue.corrects_knowledge_id !== knowledgeId
          || correctionValue.question !== original.question || correctionValue.machine_answer !== record(original.answer).answer
          || typeof correctionValue.corrected_answer !== "string" || typeof correctionValue.correction_candidate_id !== "string"
          || correctionValue.failed_task_id !== `evaluation_${String(original.answer_id)}`) throw new Error("correction history mismatch");
        if ((row.scope==="runtime.evaluation.failed" && row.task_id!==correctionValue.failed_task_id)
          || canonical({...originalSaved,correction:correctionValue})!==canonical(evaluation))throw new Error("evaluation history mismatch");
        candidateValue=await readCorrectionCandidate(originalSaved,correctionValue);
      }
      if (row.scope === "runtime.retest") {
        const prior=record(doc.prior);
        if (doc.retest_of!==correctionValue?.failed_task_id
          || (prior.knowledge_version!==undefined && prior.knowledge_version!==originalTask.knowledge_version))
          throw new Error("retest history target mismatch");
        validateTask(proof, doc, "runtime.retest", row.task_id);
      }
      else if (row.scope !== "runtime.answer" && row.scope !== "runtime.evaluation.failed") throw new Error("not a learning history task");
      if (!requestLive(generation)) return;
      if(selected&&working){if(working.status!=="ready")throw new Error("working state unconfirmed");if(working.session.getSnapshot().state.pending_machine?.[selected.journal_id])await working.session.clearMachine(selected,selected.operation==="answer"?String(original.answer_id):row.task_id);
        if(requestLive(generation)){if(pendingAnswer.current?.journal_id===selected.journal_id){pendingAnswer.current=null;frozenAnswer.current=null;}if(pendingRetest.current?.journal_id===selected.journal_id){pendingRetest.current=null;frozenRetest.current=null;}}}
      if (!requestLive(generation)) return;
      setAnswer(original); setTask(originalTask);
      if(!editedQuestion.current || question===original.question){
        setQuestion(String(original.question));editedQuestion.current=false;
      }
      setMaxTokens(record(original.request??{}).max_tokens===4096?4096:2048);
      setCorrection(correctionValue); setCandidate(candidateValue); resetRetestTarget();
      if (candidateValue) onCandidate?.(String(candidateValue.knowledge_id));
      setCorrectionAuthor(correctionValue ? String(correctionValue.reviewer) : "");
      setReviewer(correctionValue ? String(correctionValue.reviewer) : ""); setReviewNote(""); savedReview.current="";
      setCorrected(correctionValue ? String(correctionValue.corrected_answer) : ""); setNote(correctionValue ? String(correctionValue.error_note) : "");
      setRetest(row.scope === "runtime.retest" ? doc : null); setRetestTask(row.scope === "runtime.retest" ? proof : null);
      const remaining=hasPendingOwner();setRestoredPending(remaining);setUncertain(remaining);if(!remaining)frozenAnswer.current=null;
      onTask?.(row.scope === "runtime.retest" ? String(row.task_id) : String(original.answer_id)); setMessage("已恢复历史回答，使用前需重新核对授权。"+(remaining?"请核对其余请求。":""));
    } catch { if (requestLive(generation)) {setUncertain(true); setMessage("历史记录不符，执行状态待核对。");} }
    finally { if (requestLive(generation)) setBusy(false); }
  }

  function pendingEntries():PendingMachine[] {
    const entries=new Map<string,PendingMachine>();
    for(const entry of [pendingAnswer.current,pendingRetest.current,...Object.values(working?.session.getSnapshot().state.pending_machine??{})]){
      if(entry&&entry.owner_knowledge_id===knowledgeId)entries.set(entry.journal_id,entry);
    }
    return Array.from(entries.values()).filter(entry=>(working?.status!=="ready"||!!working.state.pending_machine?.[entry.journal_id])&&(!selectedJournal||entry.journal_id===selectedJournal));
  }
  function hasPendingOwner():boolean {
    return Object.values(working?.session.getSnapshot().state.pending_machine??{}).some(entry=>entry.owner_knowledge_id===knowledgeId);
  }

  function machineFailureMessage(reason: unknown, operation: "回答" | "复测"): string {
    if (!(reason instanceof ApiError && reason.machineFailure)) {
      return operation + "结果待核对，请读取历史。";
    }
    const failure = reason.machineFailure;
    if (failure.reason_code === "NO_FINAL_ANSWER" && failure.diagnostics?.finish_reason === "length") {
      const next = hasPendingOwner()
        ? "请先检查上次调用结果。确认失败并保留草稿后，可在「本地模型与输出设置」核对预算。"
        : "请先查看回答与复测历史。";
      return "生成达到长度上限，模型未返回最终答案。" + next;
    }
    return reason.message.split("；")[0] + "，请核对历史。";
  }

  async function inspectWithheld(row: MachineTaskRowDto) {
    const generation=epoch.current;setBusy(true);setWithheldAudit(null);
    try {
      const proof=record(await coreCommand("machine_task_get",{task_id:row.task_id}));
      if(proof.task_id!==row.task_id||proof.scope!=="runtime.execution.withheld"||proof.conditions!==row.conditions||proof.outcome!=="failed")throw new Error("audit identity changed");
      const doc=record(JSON.parse(String(proof.conditions)));
      const candidates=pendingEntries().filter(entry=>entry.operation===doc.operation&&entry.body.knowledge_id===doc.knowledge_id);
      const entries=(await Promise.all(candidates.map(async entry=>await frozenFingerprint(entry)===doc.admission_request_sha256?entry:null))).filter((entry):entry is PendingMachine=>entry!==null);
      if(entries.length!==1)throw new Error("audit has no unique frozen request");
      const entry=entries[0];
      if(entry.owner_knowledge_id!==knowledgeId||doc.schema!=="archeaxis.machine-execution-withheld/v1"||doc.execution_state!=="EXECUTED_BUT_WITHHELD"
        ||doc.answer_published!==false||doc.authority!=="historical_execution_audit"||doc.audit_task_id!==row.task_id
        ||doc.admission_request_sha256!==await frozenFingerprint(entry)
        ||(entry.operation==="answer"&&(doc.client_request_id!==entry.body.client_request_id||doc.retest_of!==null||proof.retest_of!==null))
        ||(entry.operation==="retest"&&(doc.retest_of!==entry.body.retest_of||proof.retest_of!==entry.body.retest_of)))throw new Error("audit frozen identity mismatch");
      if(entry.operation==="retest"){
        const failed=record(await coreCommand("machine_task_get",{task_id:entry.body.retest_of}));const prior=record(JSON.parse(String(failed.conditions)));
        if(failed.task_id!==entry.body.retest_of||failed.scope!=="runtime.evaluation.failed"||prior.knowledge_id!==knowledgeId||prior.question!==entry.body.question)throw new Error("audit journey mismatch");
      }
      if(requestLive(generation)){setWithheld(true);setUncertain(true);setWithheldAudit({taskId:row.task_id,entry:structuredClone(entry)});setMessage("已核对未发布记录，可结束原请求。");}
    }catch{if(requestLive(generation))setMessage("未发布记录待核对，请勿重复运行。");}
    finally{if(requestLive(generation))setBusy(false);}
  }
  async function finishWithheld() {
    if(busy||!working||!withheldAudit)return;
    const generation=epoch.current;const audit=withheldAudit;setBusy(true);
    try {
      await working.session.clearMachine(audit.entry,audit.taskId);
      if(!requestLive(generation))return;
      if(pendingAnswer.current?.journal_id===audit.entry.journal_id){pendingAnswer.current=null;frozenAnswer.current=null;}
      if(pendingRetest.current?.journal_id===audit.entry.journal_id){pendingRetest.current=null;frozenRetest.current=null;}
      const remaining=hasPendingOwner();setWithheldAudit(null);setWithheld(false);setUncertain(remaining);setRestoredPending(remaining);
      setMessage("已结束待核对记录，已保留问题和纠正草稿。");
    }catch{if(requestLive(generation))setMessage("结束回执未确认，请核对工作状态。");}
    finally{if(requestLive(generation))setBusy(false);}
  }
  async function inspectFailure() {
    if(busy||!working||working.status!=="ready")return;
    const entries=pendingEntries();if(entries.length!==1){setMessage("请选择待核对的请求。");return;}
    const entry=structuredClone(entries[0]);const server=working.session.getSnapshot().server;
    if(!server)return;
    const generation=epoch.current;setBusy(true);setWithheldAudit(null);
    try {
      const value=await coreCommand<MachineJournalStatusDto>("ui_state_machine_status",{body:{workspace_id:server.workspace_id,restore_epoch:server.restore_epoch,state_revision:server.state_revision,journal_id:entry.journal_id}});
      if(!requestLive(generation))return;
      if(value.journal_id!==entry.journal_id)throw new Error("status identity mismatch");
      if(!["FAILED","CANCELLED_LOCAL_WORKER"].includes(value.status)||!value.can_clear||typeof value.task_id!=="string"||!value.task_id||typeof value.attempt!=="number"||value.attempt<1||value.attempt>3){
        setUncertain(true);setMessage("未确认当前请求的失败终态，请稍后核对。");return;
      }
      setWithheld(false);setUncertain(true);setWithheldAudit({taskId:value.task_id,entry,failed:true});
      setMessage(`第 ${value.attempt} 次${value.status==="CANCELLED_LOCAL_WORKER"?"本地处理已取消":"调用失败"}，服务是否停止、用量与费用仍未知。`);
    }catch{if(requestLive(generation)){setUncertain(true);setMessage("结果读取失败，原请求已保留。");}}
    finally{if(requestLive(generation))setBusy(false);}
  }

  async function cancelMachine() {
    if(!working||working.status!=="ready")return;
    const entries=pendingEntries();if(entries.length!==1){setMessage("请选择要取消的请求。");return;}
    const entry=structuredClone(entries[0]);const server=working.session.getSnapshot().server;
    if(!server)return;
    const generation=epoch.current;
    try {
      const value=await coreCommand<MachineCancelDto>("ui_state_cancel_machine",{body:{workspace_id:server.workspace_id,restore_epoch:server.restore_epoch,state_revision:server.state_revision,journal_id:entry.journal_id}});
      if(!requestLive(generation))return;
      if(value.journal_id!==entry.journal_id)throw new Error("cancel identity mismatch");
      setMessage(value.cancel_requested?"取消请求已接收，停止状态、用量与费用仍未知。":"未确认可取消的任务，请核对结果。");
    }catch{if(requestLive(generation))setMessage("取消未确认，请核对结果。");}
  }

  async function readCandidate(id: string) {
    const value = record(await coreCommand("knowledge_get", { id }));
    if (value.knowledge_id !== id || typeof value.body !== "string" || typeof value.version !== "string" || !value.version
      || !["candidate", "accepted", "rejected", "deprecated", "superseded"].includes(String(value.status))) {
      throw new Error("invalid correction candidate");
    }
    return value;
  }

  async function readCorrectionCandidate(original:Record<string,unknown>, receipt:Record<string,unknown>) {
    const id=receipt.correction_candidate_id;
    if(typeof id!=="string" || !id.trim() || id===original.knowledge_id
      || receipt.failed_task_id!=="evaluation_"+String(original.answer_id)
      || (receipt.schema!==undefined && receipt.schema!=="archeaxis.machine-correction/v1"))
      throw new Error("correction identity mismatch");
    const failed=record(await coreCommand("machine_task_get",{task_id:receipt.failed_task_id}));
    if(failed.task_id!==receipt.failed_task_id || failed.scope!=="runtime.evaluation.failed" || failed.outcome!=="failed"
      || canonical(record(JSON.parse(String(failed.conditions))))!==canonical({...original,correction:receipt}))
      throw new Error("evaluation readback mismatch");
    const value=await readCandidate(id);
    if(value.body!==receipt.corrected_answer) throw new Error("candidate receipt mismatch");
    return value;
  }

  async function configuredRequest(purpose:"answer"|"retest") {
    const frozen=await resolveProductModel(purpose,lane);
    if(!frozen)return {};
    return {model_configuration:frozen,model:frozen.profile.model,max_tokens:Math.min(maxTokens,frozen.profile.max_tokens),timeout_s:frozen.profile.timeout_s};
  }
  async function ask() {
    const generation = epoch.current;
    const permission=answerAccess.current;
    if(restoredPending)return;
    if (answerHold || !question.trim() || busy || inventoryPending.current || uncertain || (answerScoped && !contextGrant && !frozenAnswer.current) || (assetScoped && !assetContextGrant && !frozenAnswer.current)) return;
    if (answer && (downstreamDirty() || frozenRetest.current)) {setMessage("请先保存并核对纠正或审核草稿。");return;}
    let binding: Awaited<ReturnType<typeof configuredRequest>> = {};
    if(!frozenAnswer.current){
      setBusy(true);
      try{binding=await configuredRequest("answer");}
      catch{if(requestLive(generation)){setMessage("回答用途配置未绑定或读取失败，请在设置中检查。");setBusy(false);}return;}
    }
    if(!requestLive(generation))return;
    if(permission!==answerAccess.current){setBusy(false);setMessage("授权已变化，未发送问题。请重新核对授权。");return;}
    const request = frozenAnswer.current ?? Object.freeze({knowledge_id:knowledgeId,question:question.trim(),max_tokens:maxTokens,timeout_s:120,
      ...(contextGrant ? {context_grant:structuredClone(contextGrant)} : {}), ...(assetContextGrant ? {asset_context_grant:{...structuredClone(assetContextGrant),request_id:`assetanswer_${crypto.randomUUID()}`,consumer:"local-machine",operation:"answer"}} : {}), client_request_id:`machine_${crypto.randomUUID()}`, ...binding});
    frozenAnswer.current = request;
    setAnswerFailure(null);
    setBusy(true); setAnswer(null); setTask(null); setCorrection(null); setCandidate(null); setRetest(null); setRetestTask(null); resetRetestTarget();
    setAdmissionRefusal(null);
    setCorrected(""); setNote(""); setReviewNote(""); setMessage("本机正在回答…");
    try {
      if(working){
        const entry=pendingAnswer.current??{journal_id:String(request.client_request_id),owner_knowledge_id:knowledgeId,operation:"answer" as const,origin_restore_epoch:working.server?.restore_epoch??"",body:request as PendingMachine["body"]};
        if(canonical(entry.body)!==canonical(request))throw new Error("原请求待核对，新输入未发送。");
        pendingAnswer.current=entry;await working.session.stageMachine(entry);
      }else if(window.__TAURI__)throw new Error("无法保存工作状态，未发送问题。");
      if(!requestLive(generation))return;
      if(permission!==answerAccess.current){
        setUncertain(true);setRestoredPending(true);setMessage("授权已变化，未发送问题。已保留请求，请核对记录。");return;
      }
      const response = record(await coreCommand("machine_answer", { body: request }));
      if (staleResult(generation,permission,answerAccess)) return;
      await validateFrozenAnswer(response,request);
      if (staleResult(generation,permission,answerAccess)) return;
      const proof = record(await coreCommand("machine_task_get", { task_id: response.answer_id }));
      if (staleResult(generation,permission,answerAccess)) return;
      validateTask(proof, response, "runtime.answer", String(response.answer_id));
      if(working&&pendingAnswer.current&&requestLive(generation)){await working.session.clearMachine(pendingAnswer.current,String(response.answer_id));if(requestLive(generation))pendingAnswer.current=null;}
      if (staleResult(generation,permission,answerAccess)) return;
      editedQuestion.current=false; frozenAnswer.current = null; setUncertain(false); setAnswer(response); setTask(proof); onTask?.(String(response.answer_id)); setMessage("已读取保存的回答，可能来自同一请求的历史。");
    } catch (reason) {
      if (!staleResult(generation,permission,answerAccess)) {
        if (!(reason instanceof ApiError && reason.machineAdmission)) setAnswerFailure(reason instanceof ApiError ? reason.machineFailure ?? reason.execution ?? reason : reason);
        if (reason instanceof ApiError && reason.machineAdmission) {
          const refusal=await readMachineAdmissionRefusal(reason.machineAdmission,"answer",request);
          if(staleResult(generation,permission,answerAccess))return;
          setUncertain(true);setAdmissionRefusal(refusal??null);
          setMessage(refusal?"本次请求被拒绝，请核对历史并重新授权。":"授权拒绝身份未确认，请核对历史。");
        }
        else if (reason instanceof ApiError && reason.execution) {frozenAnswer.current=null;setUncertain(true);setWithheld(true);setMessage(reason.execution.audit_status === "RECORDED" ? `推理已执行，答案未发布，请核对授权。` : "推理已执行，答案未发布，记录待核对。");}
        else if (reason instanceof ApiError && [400,403,404,422].includes(reason.status)) {setUncertain(true);setMessage("本次回答请求被拒绝，请核对历史。");}
        else {setUncertain(true); setMessage(machineFailureMessage(reason, "回答"));}
      }
    } finally { if (requestLive(generation)) setBusy(false); }
  }

  async function correct() {
    const generation = epoch.current;
    if (!answer || correction || busy || !corrected.trim() || !note.trim() || !correctionAuthor.trim()) return;
    setBusy(true);
    try {
      const receipt = record(await coreCommand("machine_correction", { body: {
        answer_id: answer.answer_id, knowledge_id: knowledgeId, question: answer.question,
        machine_answer: record(answer.answer).answer, corrected_answer: corrected.trim(),
        error_note: note.trim(), reviewer: correctionAuthor.trim(),
      } }));
      if (receipt.answer_id !== answer.answer_id || receipt.status !== "candidate" || receipt.authority !== "candidate"
        || receipt.corrects_knowledge_id !== knowledgeId || receipt.question !== answer.question
        || receipt.machine_answer !== record(answer.answer).answer || receipt.corrected_answer !== corrected.trim()
        || receipt.error_note !== note.trim() || receipt.reviewer !== correctionAuthor.trim()
        || typeof receipt.correction_candidate_id !== "string" || typeof receipt.failed_task_id !== "string") throw new Error("invalid correction receipt");
      if (!requestLive(generation)) return;
      setCorrection(receipt); setReviewer(correctionAuthor.trim());
      const value = await readCorrectionCandidate(answer,receipt);
      if (requestLive(generation)) { setCandidate(value); resetRetestTarget(); onCandidate?.(String(value.knowledge_id)); setMessage(value.status==="candidate"?"已保存纠正候选，待审核。":"已核对原纠正记录和当前审核状态。"); }
    } catch {
      if (requestLive(generation)) setMessage("纠正结果待核对，请重新读取候选。");
    } finally { if (requestLive(generation)) setBusy(false); }
  }

  async function reviewCorrection(action: ReviewAction) {
    const generation = epoch.current;
    if (!candidate || busy || !reviewer.trim() || !reviewNote.trim()) return;
    setBusy(true);
    try {
      const id = String(candidate.knowledge_id);
      const receipt = record(await coreCommand("knowledge_review", { id, body: {
        action, reviewer: reviewer.trim(), note: reviewNote.trim(), expected_version: candidate.version,
      } }));
      if (receipt.knowledge_id !== id || typeof receipt.version !== "string") throw new Error("review identity mismatch");
      const latest = await readCandidate(id);
      if (latest.status !== action || latest.version !== receipt.version || latest.body !== candidate.body) throw new Error("review status readback mismatch");
      if (requestLive(generation)) {
        savedReview.current=canonical([reviewer.trim(),reviewNote.trim()]);
        setCandidate(latest);
        resetRetestTarget();
        onCandidate?.(String(latest.knowledge_id));
        setMessage(action === "accepted" ? "已接受纠正，尚未复测。"
          : action === "rejected" ? "已拒绝纠正，原回答和审核记录保留。"
          : "已撤回纠正，历史保留。" );
      }
    } catch {
      if (requestLive(generation)) setMessage("纠正审核未完成，请重新读取候选。");
    } finally { if (requestLive(generation)) setBusy(false); }
  }

  async function reloadCandidate() {
    const generation = epoch.current;
    if (!answer || !correction || busy) return;
    setBusy(true);
    try {
      const value = await readCorrectionCandidate(answer,correction);
      if (requestLive(generation)) { setCandidate(value); resetRetestTarget(); onCandidate?.(String(value.knowledge_id)); setMessage("已重新读取候选版本。"); }
    }
    catch { if (requestLive(generation)) setMessage("候选读取失败，审核已暂停。"); }
    finally { if (requestLive(generation)) setBusy(false); }
  }

  async function loadRetestSuccessors() {
    if (!candidate || busy || uncertain || frozenRetest.current) return;
    const generation=epoch.current;
    const rootId=String(candidate.knowledge_id);
    setBusy(true);
    try {
      const root=await readCandidate(rootId);
      const queue:{id:string;parent:string|null;knowledge?:Record<string,unknown>}[]=[{id:rootId,parent:null,knowledge:root}];
      const seen=new Set([rootId]);
      const options:RetestSuccessor[]=[];
      for (let index=0;index<queue.length;index++) {
        if (!requestLive(generation)) return;
        const {id,parent,knowledge:loaded}=queue[index];
        const knowledge=loaded??await readCandidate(id);
        if (parent&&!lineageIds(knowledge.supersedes).includes(parent)) throw new Error("knowledge lineage changed");
        const children=lineageIds(knowledge.superseded_by);
        if (parent&&!children.length&&knowledge.status==="accepted"&&await currentRetestTarget(id)) {
          options.push({id,version:String(knowledge.version),body:String(knowledge.body)});
        }
        for (const child of children) {
          if (seen.has(child)) continue;
          if (seen.size>=128) throw new Error("knowledge lineage exceeds reader limit");
          seen.add(child);
          queue.push({id:child,parent:id,knowledge:undefined});
        }
      }
      if (!requestLive(generation)) return;
      if (root.body!==candidate.body) throw new Error("original correction body changed");
      setCandidate(root);setSuccessors(options);setSuccessor(null);onRetestTarget?.(null);
      setMessage(options.length?"请选择后续修订并授权复测。":"暂无可复测的后续修订。");
    } catch {
      if (requestLive(generation)) setMessage("后续修订待核对，请检查更新记录。");
    } finally { if (requestLive(generation)) setBusy(false); }
  }

  async function runIndependentRetest() {
    const generation = epoch.current;
    const permission=retestAccess.current;
    if (!answer || !correction || !candidate || retestDisabled || (!successor&&(candidate.status!=="accepted"||originalHasSuccessors))) return;
    const failedTaskId = correction.failed_task_id;
    const candidateId = successor?.id??String(candidate.knowledge_id);
    const originalQuestion = String(answer.question);
    const originalRequest = record(answer.request??{});
    setBusy(true);
    let formatBinding: Awaited<ReturnType<typeof responseFormatBinding>>;
    try {
      formatBinding=await responseFormatBinding(originalRequest.response_format);
      matchResponseFormat(originalRequest,formatBinding);
      if (frozenRetest.current && canonical(normalizeResponseFormat(frozenRetest.current.response_format))!==canonical(formatBinding.response_format)) throw new Error("frozen retest response format mismatch");
    } catch {
      if (requestLive(generation)) {setMessage("原回答格式不符，未发送复测。");setBusy(false);}
      return;
    }
    if (!requestLive(generation)) return;
    if (successor && !frozenRetest.current) {
      try {
        const current=await readCandidate(successor.id);
        if (current.version!==successor.version || !await currentRetestTarget(successor.id)) throw new Error("selected retest target changed");
      } catch {
        if (requestLive(generation)) {resetRetestTarget();setMessage("修订已变化，请重新选择复测目标。");setBusy(false);}
        return;
      }
      if (!requestLive(generation)) return;
    }
    let binding: Awaited<ReturnType<typeof configuredRequest>> = {};
    if(!frozenRetest.current){try{binding=await configuredRequest("retest");}catch{if(requestLive(generation)){setMessage("复测配置不可用，请在设置中检查。");setBusy(false);}return;}if(!requestLive(generation))return;}
    if(permission!==retestAccess.current){setBusy(false);setMessage("授权已变化，未发送复测。请重新核对授权。");return;}
    const request = frozenRetest.current ?? { retest_of: failedTaskId, knowledge_id: candidateId, question: originalQuestion, max_tokens: maxTokens, timeout_s: 120, ...(retestContextGrant ? {context_grant:structuredClone(retestContextGrant)} : {}), ...(retestAssetContextGrant ? {asset_context_grant:{...structuredClone(retestAssetContextGrant),request_id:`assetretest_${crypto.randomUUID()}`,consumer:"local-machine",operation:"retest"}} : {}), ...(formatBinding.response_format ? {response_format:formatBinding.response_format} : {}), ...binding };
    frozenRetest.current=request;
    setRetestFailure(null);
    setAnswerFailure(null);
    let phase = "invoke";
    setAdmissionRefusal(null); setBusy(true); setMessage("正在用纠正后的知识重答原问题…");
    try {
      if(working){
        const entry=pendingRetest.current??{journal_id:`retest_${crypto.randomUUID()}`,owner_knowledge_id:knowledgeId,operation:"retest" as const,origin_restore_epoch:working.server?.restore_epoch??"",body:request as PendingMachine["body"]};
        if(canonical(entry.body)!==canonical(request))throw new Error("原复测待核对，新输入未发送。");
        pendingRetest.current=entry;await working.session.stageMachine(entry);
      }else if(window.__TAURI__)throw new Error("无法保存工作状态，未发送复测。");
      if(!requestLive(generation))return;
      if(permission!==retestAccess.current){
        setUncertain(true);setRestoredPending(true);setMessage("授权已变化，未发送复测。已保留请求，请核对记录。");return;
      }
      const response = record(await coreCommand("machine_retest", { body: request }));
      if (staleResult(generation,permission,retestAccess)) return;
      phase = "receipt_validation";
      const machine = record(response.answer);
      if (response.schema !== "archeaxis.machine-retest/v1" || response.retest_of !== failedTaskId
        || response.knowledge_id !== candidateId || response.question !== originalQuestion
        || response.authority !== "candidate" || typeof response.retest_task_id !== "string"
        || typeof machine.answer !== "string" || !machine.answer.trim()) throw new Error("invalid retest receipt");
      if (canonical(response.request) !== canonical({retest_of:request.retest_of,knowledge_id:request.knowledge_id,question:request.question,max_tokens:request.max_tokens,...(request.model ? {model:request.model,timeout_s:request.timeout_s} : {}),...(request.context_grant ? {context_grant:request.context_grant} : {}),...(request.asset_context_grant ? {asset_context_grant:request.asset_context_grant} : {}),...(request.model_configuration?{model_configuration:request.model_configuration}:{}),...formatBinding}) || (request.model!==undefined&&(machine.model!==request.model||machine.requested_model!==request.model))) throw new Error("retest request mismatch");
      const execution = validateRetestExecution(response,true);
      if (execution.timeout_s !== request.timeout_s) throw new Error("retest timeout mismatch");
      if (request.asset_context_grant) {
        if (typeof execution.knowledge_context_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(execution.knowledge_context_sha256))
          throw new Error("retest knowledge context mismatch");
        validateAssetContext(execution.asset_context, assertAiAssetDto<AssetPacketRequest>("AssetPacketRequest", request.asset_context_grant));
      }
      phase = "task_readback";
      const proof = record(await coreCommand("machine_task_get", { task_id: response.retest_task_id }));
      if (staleResult(generation,permission,retestAccess)) return;
      validateTask(proof, response, "runtime.retest", String(response.retest_task_id));
      if(working&&pendingRetest.current&&requestLive(generation)){await working.session.clearMachine(pendingRetest.current,String(response.retest_task_id));if(requestLive(generation))pendingRetest.current=null;}
      if (!staleResult(generation,permission,retestAccess)) {
        setRetest(response); setRetestTask(proof);
        frozenRetest.current=null;
        onTask?.(String(response.retest_task_id));
        setMessage("已保存复测，尚未评测。");
      }
    } catch (reason) {
      if (!staleResult(generation,permission,retestAccess)) {
        if (reason instanceof ApiError && reason.machineAdmission) {
          const refusal=await readMachineAdmissionRefusal(reason.machineAdmission,"retest",request);
          if(staleResult(generation,permission,retestAccess))return;
          setUncertain(true);setAdmissionRefusal(refusal??null);
          setMessage(refusal?"本次复测请求被拒绝，请核对历史并重新授权。":"复测授权拒绝身份未确认，请核对历史。");
        }
        else if (reason instanceof ApiError && reason.execution) {frozenRetest.current=null;setUncertain(true);setWithheld(true);setMessage(reason.execution.audit_status === "RECORDED" ? `复测已执行，答案未发布，请核对授权。` : "复测已执行，答案未发布，记录待核对。");}
        else if (reason instanceof ApiError && [400,403,404,422].includes(reason.status)) {setMessage("本次复测请求被拒绝，请核对历史。");}
        else {setUncertain(true); setMessage(machineFailureMessage(reason, "复测"));}
        setRetestFailure({phase,...(reason instanceof ApiError && reason.execution ? {execution:reason.execution} : {}),status:reason instanceof ApiError ? reason.status : null,code:reason instanceof ApiError ? reason.code : "unverified",...(reason instanceof ApiError && reason.machineFailure ? {reason_code:reason.machineFailure.reason_code,...(reason.machineFailure.diagnostics?{diagnostics:reason.machineFailure.diagnostics}:{})}: {})});
        setUncertain(true);
      }
    } finally { if (requestLive(generation)) setBusy(false); }
  }

  const comparison=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    if(retest&&comparison.current){
      comparison.current.focus({preventScroll:true});
      comparison.current.scrollIntoView?.({block:"start",behavior:"instant"});
    }
  },[retest]);

  return <section aria-label="知识到机器回答" className="ui-machine-answer" data-context-surface="machine-answers" data-context-identity={JSON.stringify([knowledgeId,correction?.failed_task_id,pendingEntries().map(entry=>entry.journal_id)])} data-retest-failure={retestFailure?JSON.stringify(retestFailure):undefined}>
    {answerFailure!=null?<RawReceiptButton label="回答失败脱敏诊断" payload={answerFailure}/>:null}
    {retestFailure?<RawReceiptButton label="复测失败脱敏诊断" payload={retestFailure}/>:null}
    {admissionRefusal?<section aria-label="恢复授权拒绝" data-context-admission-refusal={JSON.stringify(admissionRefusal)}><p>恢复后旧授权已隔离，本次未执行，历史执行尚未核实。</p><RawReceiptButton label="恢复授权拒绝回执" payload={admissionRefusal}/></section>:null}
    {withheld ? <><p>请先核对未发布记录。</p><button disabled={busy||!withheldAudit||!working} onClick={()=>void finishWithheld()}>结束已执行但未发布的请求，保留草稿</button></> : null}
    {working&&hasPendingOwner()?<><button data-context-command="cancel" data-context-confirm="请求取消当前本地生成，保留原任务记录。请以取消回执为准。" data-context-disabled={pendingEntries().length!==1} data-context-reason="请先核对唯一的待处理请求" disabled={working.status!=="ready"} onClick={()=>void cancelMachine()}>请求取消本次本地生成</button><button data-context-command="inspect" disabled={busy||working.status!=="ready"} onClick={()=>void inspectFailure()}>检查上次调用结果</button></>:null}
    {withheldAudit?.failed?<button disabled={busy||!working} onClick={()=>void finishWithheld()}>结束失败请求，保留草稿</button>:null}
    {answer&&candidate&&retest?<section className="journey-review" aria-label="独立复测结果对照" tabIndex={-1} ref={comparison}>
      <div className="journey-current journey-review-header">
        <h4>独立复测结果对照</h4>
        <span className="journey-review-state">需人工比较</span>
      </div>
      <h3>{String(answer.question)}</h3>
      <div className="journey-pair">
        <div><h5>原机器回答（纠正前）</h5><pre>{String(record(answer.answer).answer)}</pre></div>
        <div><h5>纠正后复测回答（候选）</h5><pre aria-label="独立复测机器回答">{String(record(retest.answer).answer)}</pre></div>
      </div>
      <div className="journey-current">
        <strong>请人工比较两次回答。</strong>
        <p>独立复测已记录；结果证据不等于评测通过，请核对对应人工评阅。</p>
        <p>复测可以使用获准的纠正内容。同题答对后，还要用新问题检验能否独立运用。</p>
        <div className="ai-grant-actions" role="group" aria-label="独立复测结果证据">
          <details><summary>核对复测知识</summary><code aria-label="复测使用的知识" title={String(retest.knowledge_id)}>{compactIdentity(String(retest.knowledge_id))}</code></details>
          <RawReceiptButton label="独立复测请求与结果" visibleLabel="查看本次复测记录" payload={{requestRecord:retestTask,answerResult:retest}} />
        </div>
      </div>
    </section>:null}
    <details className="journey-option" open={uncertain||restoredPending}><summary>已保存的 AI 回答记录</summary>
    {working&&Object.values(working.state.pending_machine??{}).filter(entry=>entry.owner_knowledge_id===knowledgeId).length>1?
      <label>待核对机器请求 <select value={selectedJournal} disabled={busy||working.status!=="ready"} onChange={event=>{
        const entry=working.state.pending_machine?.[event.target.value];setSelectedJournal(event.target.value);setWithheldAudit(null);setWithheld(false);
        if(!entry||entry.owner_knowledge_id!==knowledgeId)return;
        pendingAnswer.current=entry.operation==="answer"?structuredClone(entry):null;pendingRetest.current=entry.operation==="retest"?structuredClone(entry):null;
        frozenAnswer.current=entry.operation==="answer"?Object.freeze(structuredClone(entry.body)):null;frozenRetest.current=entry.operation==="retest"?Object.freeze(structuredClone(entry.body)):null;
        if(!editedQuestion.current)setQuestion(entry.body.question);
        setMaxTokens(entry.body.max_tokens===4096?4096:2048);setRestoredPending(true);setUncertain(true);
      }}><option value="">选择一条请求核对</option>{Object.values(working.state.pending_machine??{}).filter(entry=>entry.owner_knowledge_id===knowledgeId).map(entry=><option key={entry.journal_id} value={entry.journal_id}>{entry.operation==="answer"?"回答":"复测"} · {entry.body.question.slice(0,80)}</option>)}</select></label>:null}
    <button data-context-command="history" disabled={busy} onClick={() => void readHistory()}>查看回答与复测历史</button>
    <ul aria-label="已保存的回答与复测">{history.filter(row => ["runtime.answer","runtime.evaluation.failed","runtime.retest","runtime.execution.withheld"].includes(row.scope)).map(row => <li key={row.task_id} data-task-id={row.task_id} data-context-surface="machine-result" data-context-identity={row.task_id}><span>{row.scope === "runtime.execution.withheld" ? "已执行但未发布" : row.scope === "runtime.evaluation.failed" ? "使用者纠正" : row.scope === "runtime.retest" ? "复测" : "回答"} · {row.scope === "runtime.evaluation.failed" ? "已记录" : row.outcome === "succeeded" ? "已完成" : row.outcome === "failed" ? "失败" : "未测评"} · {machineTime(row.recorded_at)}</span>{machineExcerpt(row)&&<p title={row.model_version}>{machineExcerpt(row)}</p>}<button data-context-command="details" disabled={busy} onClick={() => void restoreHistory(row)}>{row.scope === "runtime.execution.withheld" ? "查看未显示结果的请求" : row.scope === "runtime.evaluation.failed" ? "查看人工核对记录" : row.scope === "runtime.retest" ? "查看独立复测" : "查看原回答"}</button></li>)}</ul>
    {cursor ? <button disabled={busy} onClick={() => void readHistory(true)}>读取更多任务</button> : null}
    {uncertain && !message ? <p>请先检查上次调用结果，避免重复运行。</p> : null}
    </details>
    <h4>基于当前知识的本地回答</h4>
    <p>仅向本机服务发送授权内容和问题，用量和费用未知。</p>
    <details className="journey-option"><summary>本地模型与输出设置</summary>
    <button disabled={busy || inventoryBusy || uncertain || !!frozenRetest.current} onClick={() => void readInventory()}>探测本地模型清单</button>
    <p aria-label="本地模型清单探测结果" aria-live="polite">{inventoryBusy ? "正在读取清单…" : inventoryError != null ? "清单读取失败，请重新探测。" : !inventory ? null : inventory.status === "READ_VERIFIED" ? `共 ${inventory.listed_model_count} 项，推理未验证。` : inventory.status === "DISABLED" ? "本地回答已停用。" : inventory.status === "BUSY" ? "模型服务正忙，请稍后重试。" : "清单读取失败，请重新探测。"}</p>
    {inventoryError!=null?<RawReceiptButton label="读取模型清单失败" payload={inventoryError}/>:inventory?<RawReceiptButton label="本地模型清单" payload={inventory}/>:null}
    <label>用途执行通道 <select value={lane} disabled={busy||uncertain||!!frozenRetest.current} onChange={e=>setLane(e.target.value as ModelLane)}><option value="fast">快速</option><option value="deep">深入</option></select></label>
    <p>模型统一由「设置 → 模型与连接」按用途配置，本页不临时指定或切换模型。尚未保存任何模型配置时，快速通道仅使用既有本机启动配置；没有可用模型请前往设置。</p>
    <label>本次输出预算 <select value={maxTokens} disabled={busy||uncertain||!!frozenRetest.current} onChange={event=>setMaxTokens(event.target.value==="4096"?4096:2048)}><option value="2048">2048 tokens</option><option value="4096">4096 tokens</option></select></label>
    <details><summary>查看说明</summary><p>探测只读取本机清单，实际回答可能加载所选模型，不自动转云。</p><p>选择仅用于本次回答和复测，重试沿用原选择。</p><p>推理和正文可能共用输出预算，最多等待 120 秒。</p></details>
    </details>
    <label>实际问题 <textarea value={question} disabled={busy} onChange={event => {
      editedQuestion.current=event.target.value!==String(answer?.question??"");setQuestion(event.target.value);
    }} /></label>
    {answerScoped && !contextGrant ? <p>请先选择允许回答的授权。</p> : null}
    <button disabled={answerHold || restoredPending || busy || inventoryBusy || uncertain || !question.trim() || (answerScoped && !contextGrant && !frozenAnswer.current) || (assetScoped && !assetContextGrant && !frozenAnswer.current)} onClick={() => void ask()}>{frozenAnswer.current ? "重试同一回答请求" : "执行本地机器回答"}</button>
    {assetScoped&&!assetContextGrant?<p>请重新核对资产授权。</p>:null}
    {message ? <p role="status">{message}</p> : null}
    {answer ? <>
      <h4>机器回答候选</h4>
      {question!==answer.question?<p>这条回答对应的问题为「{String(answer.question)}」。输入框中的草稿已保留。</p>:null}
      <pre aria-label="真实机器回答">{String(record(answer.answer).answer)}</pre>
      <dl aria-label="本次模型调用证据">
        <dt>请求模型</dt><dd>{String(record(answer.answer).requested_model ?? record(answer.answer).model ?? "未知")}</dd>
        <dt>服务返回模型</dt><dd>{typeof record(answer.answer).observed_model === "string" && record(answer.answer).observed_model ? String(record(answer.answer).observed_model) : "未提供"}</dd>
        <dt>完成状态</dt><dd>{record(answer.answer).finish_reason === "stop" && record(answer.answer).truncated === false ? "完整返回候选答案" : record(answer.answer).truncated === true ? "答案截断" : "未知"}</dd>
        <dt>用量与费用</dt><dd>{record(answer.answer).usage_status === "REPORTED" ? `用量已报告，费用未知` : "未知"}</dd>
      </dl>


      <RawReceiptButton label="任务、模型与用量详细信息" payload={{task,answer:answer.answer}} />
      {!correction && <><h4>纠正依据</h4><p id={dirtyOwner + "-correction-guide"}>把正确做法写进“正确答案”。审核通过并授权后，模型可在复测时使用它。“具体错误依据”只用于审核记录。</p></>}
      <label>正确答案 <textarea aria-describedby={correction ? undefined : dirtyOwner + "-correction-guide"} value={corrected} disabled={busy || !!correction} onChange={event => setCorrected(event.target.value)} /></label>
      <label>具体错误依据 <textarea aria-describedby={correction ? undefined : dirtyOwner + "-correction-guide"} value={note} disabled={busy || !!correction} onChange={event => setNote(event.target.value)} /></label>
      <label>纠正提交者 <input value={correctionAuthor} disabled={busy || !!correction} onChange={event => setCorrectionAuthor(event.target.value)} /></label>
      <button disabled={busy || !!correction || !corrected.trim() || !note.trim() || !correctionAuthor.trim()} onClick={() => void correct()}>记录使用者纠正候选</button>
      {correction ? <>
        <h4>纠正对照与范围</h4>
        <details><summary>查看说明</summary><p>先核对纠正依据和提交人，再决定接受或拒绝。</p><p>接受后仍需单独授权复测。</p></details>

        <dl><div><dt>纠正候选</dt><dd>{candidate?"通过原回答关联原知识。接受纠正不会自动替换原知识。":"已收到纠正回执，原回答和纠正记录待核对。"}</dd></div>
          <div><dt>纠正出处</dt><dd>{candidate?.anchor_id===null?"未单独绑定原件，原知识的出处仅供对照。":
            typeof candidate?.anchor_id==="string" && candidate.anchor_id?"已记录独立定位，仍需核对正文。":"纠正出处尚未核实。"}</dd></div>
          <div><dt>纠正候选修订</dt><dd>{candidate ? String(candidate.version) : "纠正候选尚未核实"}</dd></div>
          <div><dt>本题</dt><dd>{String(correction.question)}</dd></div>
          <div><dt>原机器回答</dt><dd>{String(correction.machine_answer)}</dd></div>
          <div><dt>使用者纠正</dt><dd>{String(correction.corrected_answer)}</dd></div>
          <div><dt>已保存的纠正正文</dt><dd>{candidate ? String(candidate.body) : "未确认；审核操作不可用"}</dd></div>
          <div><dt>纠正记录提交者</dt><dd>{String(correction.reviewer)}</dd></div>
          <div><dt>提交的纠正依据</dt><dd>{String(correction.error_note)}</dd></div>
          <div><dt>状态</dt><dd>{candidate ? originalHasSuccessors ? "已有后继版本" : candidate.status === "accepted" ? "已接受" : candidate.status === "rejected" ? "已拒绝" : candidate.status === "deprecated" ? "已撤回" : "待审核" : "纠正候选尚未核实"}</dd></div>
        </dl>
        <RawReceiptButton label="机器纠正候选回执" payload={correction} />
        {!candidate ? <button disabled={busy} onClick={() => void reloadCandidate()}>重新读取纠正候选</button> : null}
      </> : null}
      {candidate ? <section aria-label="纠正候选审核" data-context-surface="correction" data-context-identity={JSON.stringify([candidate.knowledge_id,candidate.version,successor?.id])}>
        <h4>真人审核与决定</h4>
        <label>审核者 <input value={reviewer} disabled={busy} onChange={event => setReviewer(event.target.value)} /></label>
        <label>审核依据 <textarea value={reviewNote} disabled={busy} onChange={event => setReviewNote(event.target.value)} /></label>
        <button disabled={busy || candidate.status !== "candidate" || !reviewer.trim() || !reviewNote.trim()} onClick={() => void reviewCorrection("accepted")}>接受纠正知识</button>
        <button disabled={busy || candidate.status !== "candidate" || !reviewer.trim() || !reviewNote.trim()} onClick={() => void reviewCorrection("rejected")}>拒绝纠正候选</button>
        <button data-context-command="refresh" disabled={busy} onClick={() => void reloadCandidate()}>重新读取审核版本</button>
        <button disabled={busy || originalHasSuccessors || candidate.status !== "accepted" || !reviewer.trim() || !reviewNote.trim()} onClick={() => void reviewCorrection("deprecated")}>撤回已接受纠正（标记为弃用）</button>
        {!retest?<button data-context-command="review" disabled={busy||uncertain||restoredPending||Boolean(frozenRetest.current)} onClick={()=>void loadRetestSuccessors()}>读取纠正后继</button>:null}
        {successors?.length&&!retest?<ul aria-label="可复测的纠正后继">{successors.map((option,index)=><li key={option.id}>
          <button disabled={busy||uncertain||Boolean(frozenRetest.current)} title={option.id} aria-pressed={successor?.id===option.id} onClick={()=>{setSuccessor(option);onRetestTarget?.(option.id);}}>选择后继复测 {option.id.length>20?`第 ${index+1} 项 · `:""}{compactIdentity(option.id)}</button>
          <p title={option.version}>修订 {compactIdentity(option.version)}
            {option.id.length>20||option.version.length>20?<RawReceiptButton iconOnly label={`后继 ${index+1} 的知识编号与修订`} category="data" payload={{knowledge_id:option.id,version:option.version}}/>:null}
          </p><pre>{option.body}</pre>
        </li>)}</ul>:null}
        {(successor||(candidate.status === "accepted"&&!originalHasSuccessors)||retest) ? <>
          <h4>独立复测</h4>
          <p>{retest?"已记录复测结果，评测结论仍需核对。":"复测需独立授权，接受纠正不代表已复测。"}</p>
          {!retest&&targetNeedsGrant&&!targetGrant ? <p>请先为纠正后的知识授权复测。</p> : null}
          <button data-context-command={retest?undefined:"revisit"} data-context-focus="" data-context-label="定位独立复测入口" data-context-reason={targetNeedsGrant&&!targetGrant?"需先单独授权复测":"请先核对复测条件和当前请求"} disabled={retestDisabled} onClick={() => void runIndependentRetest()}>{retest ? "独立复测已记录" : frozenRetest.current ? "重试上次复测" : "以已接受纠正知识运行独立复测"}</button>
        </> : null}

      </section> : null}
    </> : null}
  </section>;
}

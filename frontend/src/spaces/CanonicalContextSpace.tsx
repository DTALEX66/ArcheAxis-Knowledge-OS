import { useDocumentWriteLease } from "../workspace/documentSessions";
import { useEffect, useId, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import { ApiError } from "../api/client";
import { assertCoreDto, type ContextGrantDto, type ContextConsumptionDto, type DocumentDto, type MachineDocumentSummaryDto, type MachineDocumentsPageDto, type KnowledgeDto, type SearchDto } from "../api/generated/core-contract";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { localExpiryValue, parseLocalExpiry, expiryDescription } from "../presentation/localExpiry";
import { compactIdentity, contextRowLabels, displayTitle } from "../presentation/display";
import { ContextSnapshotMismatch, verifyContextSnapshot } from "../presentation/contextSnapshot";
import { grantScopeHold, notifyGrantWrite, useRetainedGrant, type GrantWrite } from "../presentation/useRetainedGrant";
import { failureMessage, stateLabel } from "../presentation/labels";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import { AaosButton, AaosDialog } from "../design-system/AaosPrimitives";
import { focusVisibleTarget } from "../presentation/focus";
import type { ObjectReference } from "../api/generated/research-contract";

const revokedWithDraft = "已撤回并核对原授权。未保存的编辑已保留为新草稿，尚未授权。";
const revokeChecked = "撤回未保存，原授权仍有效";
const revokeUnknown = "撤回未保存，原授权状态待核对";
type Draft = { value: ContextGrantDto; envelope: Record<string, unknown>; base: DocumentDto | null; serial: number; dirty: boolean };
type Attempt = { operation: "document_create" | "document_draft"; payload: Record<string, unknown>; expectedId: string; version: number; serial: number; value: ContextGrantDto };
const blank = (): Draft => ({ value: { schema: "archeaxis.context-grant/v1", purpose: "", consumer: "local-machine", operations: ["answer"], knowledge_id: null, provenance: [], authorization_basis: "", expires_at: null, state: "candidate" }, envelope: { type: "doc", content: [] }, base: null, serial: 0, dirty: false });
const record = (v: unknown): Record<string, unknown> => { if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("invalid object"); return v as Record<string, unknown>; };
function metadata(doc: DocumentDto) { return assertCoreDto<ContextGrantDto>("ContextGrantDto", record(record(doc.editor_json).attrs).archeaxis_context_grant); }
function canonical(value: unknown): unknown { return Array.isArray(value) ? value.map(canonical) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a],[b]) => a.localeCompare(b)).map(([key,item]) => [key,canonical(item)])) : value; }
function equal(a: unknown, b: unknown) { return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b)); }
function requestedEditor(frozen: Attempt) { return record(frozen.payload.body).editor_json; }

import {resolveLearningJourney} from "../presentation/learningJourney";

export function CanonicalContextSpace({ active=true, onGrantWrite, onUse, onOpenReference, initialLearningItemKey, proposedKnowledgeId, onKnowledgeBound }: {
  active?: boolean; onGrantWrite?: (change: GrantWrite) => void;
  initialLearningItemKey?:string;proposedKnowledgeId?:string;onKnowledgeBound?:(id:string)=>void;
  onUse?: (value: ContextConsumptionDto, grant: ContextGrantDto) => void; onOpenReference?: (reference: ObjectReference) => void;
}) {
  const workspace = useOptionalCoreWorkingState();
  const [refusedRevoke, setRefusedRevoke] = useState<{base:DocumentDto; workspace:string|null; checked:boolean}|null>(null);
  const draft = useRef<Draft>(blank()); const attempt = useRef<Attempt | null>(null);
  const written = useRef<DocumentDto | null>(null);
  const peerTicket = useRef<string | null>(null);
  function notifyPeers(id: string, state: GrantWrite["state"]) {
    const ticket = peerTicket.current ??= crypto.randomUUID();
    notifyGrantWrite({ id, state, ticket });
    if (state === "settled") peerTicket.current = null;
  }
  const documentLease=useDocumentWriteLease(draft.current.base?.document_id);
  const dirtyOwner = useId();
  const mounted = useRef(true), epoch = useRef(0), saving = useRef(false);
  const [, redraw] = useState(0);
  const [rows, setRows] = useState<MachineDocumentSummaryDto[]>([]);
  const [staleBase, setStaleBase] = useState<DocumentDto | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false), [listing, setListing] = useState(false);
  const [listFailure, setListFailure] = useState<{ reason: unknown } | null>(null);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const [editorOpen,setEditorOpen]=useState(false);
  const [grantFieldsOpen,setGrantFieldsOpen]=useState(true);
  const heading=useRef<HTMLHeadingElement>(null), newContextButton=useRef<HTMLButtonElement>(null);
  const [discardOpen,setDiscardOpen]=useState(false);
  const discardRequest=useRef<{draft:Draft;serial:number;opener:HTMLButtonElement;confirmed:boolean;newCandidate:boolean}|null>(null);
  useEffect(()=>{if(editorOpen)heading.current?.focus();},[editorOpen]);
  const [error, setError] = useState<unknown>(null), [unsupported, setUnsupported] = useState<DocumentDto | null>(null);
  const [boundLabel,setBoundLabel]=useState<{id:string;title:string}|null>(null);
  const [searched,setSearched]=useState(false);
  const [search, setSearch] = useState(""), [hits, setHits] = useState<Array<{ id: string; title: string }>>([]);
  const [expiry, setExpiry] = useState<string | null>(null), expiryRef = useRef<string | null>(null);
  const listEpoch = useRef(0), searchEpoch = useRef(0);
  function publish() { if (!mounted.current) return; redraw(v => v + 1); window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: {owner:dirtyOwner,dirty:draft.current.dirty || !!attempt.current || saving.current || expiryRef.current !== null} })); }
  async function list(next?: string) {
    const seq = ++listEpoch.current; setListing(true); setListFailure(null);
    try {
      const page = await coreCommand<MachineDocumentsPageDto>("machine_contexts_list", next ? { cursor: next } : {});
      if (seq !== listEpoch.current) return;
      setRows(old => next ? [...old, ...page.items.filter(row => !old.some(x => x.document_id === row.document_id))] : page.items);
      setCursor(page.next_cursor); setLoaded(true);
    } catch (reason) { if (seq === listEpoch.current) setListFailure({ reason }); }
    finally { if (seq === listEpoch.current) setListing(false); }
  }
  useEffect(() => { mounted.current = true; void list(); return () => { mounted.current = false; epoch.current++; listEpoch.current++; searchEpoch.current++; window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: {owner:dirtyOwner,dirty:false} })); }; }, []);
  function edit(change: Partial<ContextGrantDto>) {
    if (saving.current || !documentLease.canWrite || draft.current.value.state === "revoked" || (attempt.current && attempt.current.value.state !== "candidate")) return;
    if (!attempt.current) { setMessage(""); setError(null); }
    draft.current = { ...draft.current, value: { ...draft.current.value, ...change }, serial: draft.current.serial + 1, dirty: true }; publish();
  }
  function blocked() { if (saving.current || draft.current.dirty || attempt.current || expiryRef.current !== null) { setMessage("切换前请保存、放弃或核对草稿。"); return true; } return false; }
  async function open(expected: MachineDocumentSummaryDto) {
    const id = expected.document_id;
    if (blocked()) return; const seq = ++epoch.current; const serial = draft.current.serial;
    setBusy(true); setError(null); setMessage("");
    try {
      const doc = await coreCommand<DocumentDto>("document_get", { document_id: id });
      if (seq !== epoch.current || !mounted.current) return;
      verifyContextSnapshot(expected, doc);
      if (draft.current.serial !== serial || draft.current.dirty || saving.current) { setMessage("读取期间的编辑已保留，请重新选择。"); return; }
      let value: ContextGrantDto;
      try { value = metadata(doc); } catch { setUnsupported(doc); setMessage("不支持的上下文原文保持只读。"); return; }
      draft.current = { value: structuredClone(value), envelope: structuredClone(record(doc.editor_json)), base: doc, serial: 0, dirty: false };
      searchEpoch.current++;setHits([]);setSearch("");setSearched(false);setBoundLabel(null);
      attempt.current = null; setUnsupported(null); setEditorOpen(true); publish(); setMessage("已读取授权版本。");
    } catch (reason) {
      if (seq !== epoch.current || !mounted.current) return;
      if (reason instanceof ContextSnapshotMismatch && draft.current.base?.document_id === id) setStaleBase(draft.current.base);
      setError(reason);
    }
    finally { if (seq === epoch.current && mounted.current) setBusy(false); }
  }
  function confirmReadback(doc: DocumentDto, frozen: Attempt) {
    const receipt = written.current;
    if (doc.document_id !== frozen.expectedId || doc.version !== frozen.version
        || (receipt && (receipt.document_id !== doc.document_id || receipt.version !== doc.version || receipt.content_sha256 !== doc.content_sha256))
        || !equal(metadata(doc), frozen.value) || !equal(doc.editor_json, requestedEditor(frozen))) return false;
    const current = draft.current;
    if (frozen.value.state === "revoked" && current.base && !equal(current.value, metadata(current.base))) {
      // The original document is now terminal. Keep edits in memory without granting or creating another record.
      draft.current = { ...blank(), value: { ...current.value, state: "candidate" }, dirty: true, serial: current.serial + 1 };
    } else {
      current.base = doc; current.envelope = structuredClone(record(doc.editor_json)); current.dirty = current.serial !== frozen.serial;
      if (!current.dirty) current.value = structuredClone(frozen.value);
    }
    attempt.current = null; written.current = null;
    return true;
  }
  // A saved "granted" flag alone does not prove permission after restore or a knowledge revision.
  async function checkRefusedRevoke(base: DocumentDto | null) {
    const server = workspace?.server;
    if (!workspace || !base || !server?.workspace_id || server.restore_epoch !== "initial" || server.recovery_requires_confirmation) return false;
    const saved = metadata(base);
    if (saved.state !== "granted" || !saved.knowledge_id || saved.consumer !== "local-machine" ||
        !saved.operations.length || !saved.authorization_basis.trim() || !saved.purpose.trim()) return false;
    const current = record(await coreCommand("knowledge_qualification", { id: saved.knowledge_id }));
    if (current.knowledge_id !== saved.knowledge_id || current.exists !== true || current.active !== true ||
        current.currentness !== "current" || current.status !== "accepted" ||
        current.successor_count !== 0 || current.superseded_by !== null) return false;
    const read = await coreCommand<DocumentDto>("document_get", { document_id: base.document_id });
    const last = workspace.session.getSnapshot();
    return last.status === "ready" && last.server?.workspace_id === server.workspace_id &&
      last.server.restore_epoch === "initial" && !last.server.recovery_requires_confirmation &&
      !grantScopeHold(read, last.server) && read.document_id === base.document_id && read.version === base.version &&
      read.content_sha256 === base.content_sha256 && equal(read.editor_json, base.editor_json) &&
      (saved.expires_at == null || saved.expires_at * 1000 > Date.now());
  }
  async function save(target?: "granted" | "revoked") {
    try { await documentLease.write(() => saveContext(target)); }
    catch (error) { setMessage(""); setError(error); }
  }
  async function saveContext(target?: "granted" | "revoked") {
    if (saving.current || unsupported || written.current || (attempt.current && target)) return;
    if (expiryRef.current !== null) { setMessage("请先应用或取消到期时间修改。"); return; }
    const current = draft.current;
    const retrying = !!attempt.current;
    if (!retrying) {
      // Revocation always concerns the last fixed grant, never the unsaved form.
      // Core still requires the saved grant's own valid purpose and exact version.
      const value = target === "revoked" && current.base ? metadata(current.base) : current.value;
      if (value.state === "revoked" || (target === "revoked" && (!current.base || value.state !== "granted" || stale || !!readHold || busy || !documentLease.canWrite))) return;
      if (!value.purpose.trim()) { setMessage("请先填写用途。"); return; }
      if ((target ?? value.state) === "granted" && (!value.knowledge_id || !value.authorization_basis.trim() || !value.operations.length)) return;
    }
    searchEpoch.current++;
    setRefusedRevoke(null);
    const previousId = current.base?.document_id;
    if (previousId) {
      notifyPeers(previousId, "saving");
      onGrantWrite?.({ id: previousId, state: "saving" });
    }
    saving.current = true; setBusy(true); setMessage("正在保存并核对…"); setError(null); publish();
    try {
      if (!attempt.current) {
        const value = structuredClone(target === "revoked" && current.base ? metadata(current.base) : current.value);
        if (target) value.state = target;
        const envelope = target === "revoked" && current.base ? record(current.base.editor_json) : current.envelope;
        const attrs = envelope.attrs ? record(envelope.attrs) : {};
        const editor = { ...envelope, attrs: { ...attrs, archeaxis_context_grant: value } };
        const requestId = `context_${crypto.randomUUID()}`;
        attempt.current = current.base ? { operation: "document_draft", payload: { document_id: current.base.document_id, body: { expected_version: current.base.version, editor_json: editor } }, expectedId: current.base.document_id, version: current.base.version + 1, serial: current.serial, value }
          : { operation: "document_create", payload: { body: { create_request_id: requestId, title: value.purpose, editor_json: editor } }, expectedId: await documentRequestIdentity(requestId), version: 1, serial: current.serial, value };
      }
      const frozen = attempt.current;
      written.current = await coreCommand<DocumentDto>(frozen.operation, structuredClone(frozen.payload));
      const read = await coreCommand<DocumentDto>("document_get", { document_id: frozen.expectedId });
      if (!confirmReadback(read, frozen)) throw new Error("context saved snapshot mismatch");
      setMessage(draft.current !== current ? revokedWithDraft : current.dirty ? "已保存提交版本，后续编辑已保留。" : frozen.value.state === "candidate" ? "已保存候选，尚未授权。" : frozen.value.state === "granted" ? "已保存并核对授权。" : "已撤回并核对授权。"); void list();
    } catch (reason) {
      const refused = !retrying && !written.current && reason instanceof ApiError && [400,403,422].includes(reason.status);
      if (refused) attempt.current = null;
      if (refused && target === "revoked" && current.base) {
        const base = current.base;
        let checked = false;
        let error:unknown = reason;
        try { checked = await checkRefusedRevoke(base); }
        catch (verification) { error = { reason, verification }; }
        if (!mounted.current || draft.current.base !== base) return;
        setRefusedRevoke({ base, workspace: workspace?.server?.workspace_id ?? null, checked });
        setError(error); setMessage("");
        return;
      }
      setError(reason);
      setMessage(attempt.current ? "请核对原保存结果。" : "未保存，已保留输入。");
    } finally {
      saving.current = false;
      if (previousId) notifyPeers(previousId, attempt.current ? "uncertain" : "settled");
      if (mounted.current) {
        if (previousId) onGrantWrite?.({ id: previousId, state: attempt.current ? "uncertain" : "settled" });
        setBusy(false); publish();
      }
    }
  }
  async function reconcile() {
    const frozen = attempt.current; if (!frozen || saving.current) return;
    saving.current = true; setBusy(true); setError(null); setMessage("正在核对原保存结果…"); publish();
    try {
      const doc = await coreCommand<DocumentDto>("document_get", { document_id: frozen.expectedId });
      if (doc.document_id !== frozen.expectedId) throw new Error("context identity mismatch");
      if (confirmReadback(doc, frozen)) {
        setMessage(!draft.current.base ? revokedWithDraft : draft.current.dirty ? "已保存提交版本，后续编辑已保留。" : "原保存结果已核对。");
        void list();
      } else { setUnsupported(doc); setMessage("读回版本不符，已保留草稿。"); }
    } catch (reason) { setError(reason); setMessage("原保存结果仍待核对。"); }
    finally {
      saving.current = false;
      if (frozen.operation === "document_draft") notifyPeers(frozen.expectedId, attempt.current ? "uncertain" : "settled");
      if (mounted.current) {
        if (frozen.operation === "document_draft") onGrantWrite?.({ id: frozen.expectedId, state: attempt.current ? "uncertain" : "settled" });
        setBusy(false); publish();
      }
    }
  }
  async function searchKnowledge() {
    const seq = ++searchEpoch.current; setError(null); setMessage("");setSearched(false);setHits([]);
    try {
      const page = await coreCommand<SearchDto>("search", { q: search, active_only: true });
      if (seq === searchEpoch.current && mounted.current) {
        setHits(page.items.map(item => ({ id: item.knowledge_id, title: item.head })));
        setSearched(true);
      }
    } catch (reason) { if (seq === searchEpoch.current && mounted.current) setError(reason); }
  }
  async function chooseKnowledge(id: string) {
    const seq = ++searchEpoch.current, serial = draft.current.serial; setError(null); setMessage("");
    try {
      const knowledge = await coreCommand<KnowledgeDto>("knowledge_get", { id });
      if (knowledge.knowledge_id !== id || knowledge.status !== "accepted") throw new Error("context knowledge is not accepted");
      if (seq !== searchEpoch.current || !mounted.current || serial !== draft.current.serial) return;
      const hit=hits.find(row=>row.id===id);
      setBoundLabel(hit??null);
      edit({ knowledge_id: id, provenance: [{ kind: "knowledge", knowledge_id: id }] });
    } catch (reason) { if (seq === searchEpoch.current && mounted.current) setError(reason); }
  }
  async function prepareJourneyContext(){
    if(blocked())return;const seq=++searchEpoch.current,serial=draft.current.serial;setBusy(true);setError(null);setMessage("");
    try{const target=proposedKnowledgeId??(initialLearningItemKey?(await resolveLearningJourney(initialLearningItemKey)).knowledge_id:null);if(!target)throw new Error("missing selected knowledge");const knowledge=await coreCommand<KnowledgeDto>("knowledge_get",{id:target});if(knowledge.knowledge_id!==target||knowledge.status!=="accepted"||typeof knowledge.body!=="string"||typeof knowledge.version!=="string")throw new Error("knowledge binding changed");if(seq!==searchEpoch.current||!mounted.current)return;if(draft.current.serial!==serial||draft.current.dirty){setMessage("已保留草稿，未切换知识。");return;}epoch.current++;draft.current=blank();draft.current.value={...draft.current.value,operations:[],knowledge_id:target,provenance:[{kind:"knowledge",knowledge_id:target}]};draft.current.dirty=true;setUnsupported(null);setEditorOpen(true);onKnowledgeBound?.(target);publish();setMessage("已选知识，请填写用途和授权依据。");}
    catch(reason){if(seq===searchEpoch.current&&mounted.current)setError(reason);}finally{if(seq===searchEpoch.current&&mounted.current)setBusy(false);}
  }
  const current = draft.current, grant = current.value;
  const saved=current.base?metadata(current.base):null;
  // New candidates need their input fields; saved grants open to a read-only summary.
  useEffect(()=>{setGrantFieldsOpen(!current.base||grant.state==="candidate"||current.dirty||expiry!==null);},[current.base?.document_id,current.base?.version,grant.state,editorOpen]);
  const nextVersion=(current.base?.version??0)+1;
  const savedExpiry = saved?.state === "granted" ? saved.expires_at : null;
  const [expiryTick, tickExpiry] = useState(0);
  const expired = savedExpiry != null && savedExpiry * 1000 <= Date.now();
  useEffect(() => {
    if (expired || savedExpiry == null) return;
    const timer = window.setTimeout(() => tickExpiry(n => n + 1), Math.min(2_147_483_647, Math.max(0, savedExpiry * 1000 - Date.now())));
    return () => window.clearTimeout(timer);
  }, [expired, savedExpiry, expiryTick]);
  const stale = !!current.base && staleBase === current.base;
  const refusal = refusedRevoke?.base === current.base ? refusedRevoke : null;
  const checkedExpiry = refusal?.checked ? metadata(refusal.base).expires_at : null;
  const unchanged = !!refusal?.checked && workspace?.server?.workspace_id === refusal.workspace &&
    workspace?.status === "ready" && workspace.server?.restore_epoch === "initial" && !workspace.server.recovery_requires_confirmation;
  const readHold = useRetainedGrant(active, grant.state === "granted" && !attempt.current ? current.base : null);
  const checked = !readHold && !stale && unchanged && (checkedExpiry == null || checkedExpiry * 1000 > Date.now());
  useEffect(() => {
    if (!refusal?.checked) return;
    const expire = () => setRefusedRevoke(old => old === refusal ? { ...old, checked:false } : old);
    if (!unchanged) { expire(); return; }
    if (checkedExpiry == null) return;
    const timer = window.setTimeout(expire, Math.min(2_147_483_647, Math.max(0, checkedExpiry * 1000 - Date.now())));
    return () => window.clearTimeout(timer);
  }, [refusal, checkedExpiry, unchanged]);
  const pending = attempt.current?.value.state;
  const pendingAction = pending === "granted" ? "授权" : pending === "revoked" ? "撤回" : null;
  const locked = busy || stale || !!readHold?.fenced || !documentLease.canWrite || grant.state === "revoked" || !!pendingAction;
  const missingPurpose = !grant.purpose.trim();
  const grantReady = !missingPurpose && !!grant.knowledge_id && !!grant.authorization_basis.trim() && grant.operations.length > 0;
  const nextGrantStep=busy?"等待当前操作结果":pendingAction||attempt.current?"核对原保存结果":stale||readHold||refusal&&!checked?"重新读取并核对授权":expired?"重新授权":saved?.state==="revoked"?"只读查看记录":!documentLease.canWrite?"当前只读":expiry!==null?"应用或取消到期时间修改":current.dirty?"保存本次编辑或放弃草稿":grant.state==="candidate"?"核对用途和范围，再明确授权":"按需使用或撤回原授权";
  // Discard changes only this local buffer; it does not confer permission.
  // Existing stale/version/expiry/lease and readback guards remain intact.
  function canDiscard(){return draft.current.dirty&&!saving.current&&!busy&&!attempt.current&&!written.current&&expiryRef.current===null&&!readHold&&!unsupported;}
  function requestDiscard(opener:HTMLButtonElement){
    if(!canDiscard())return;
    const d=draft.current;
    discardRequest.current={draft:d,serial:d.serial,opener,confirmed:false,newCandidate:!d.base};
    setDiscardOpen(true);
  }
  function confirmDiscard(){
    const req=discardRequest.current,d=draft.current;
    if(!req||req.draft!==d||req.serial!==d.serial||!canDiscard()){
      setDiscardOpen(false);setMessage("当前操作或草稿已变化，未放弃任何修改。");return;
    }
    let restored:Draft;
    try{restored=d.base?{value:structuredClone(metadata(d.base)),envelope:structuredClone(record(d.base.editor_json)),base:d.base,serial:d.serial+1,dirty:false}:{...blank(),serial:d.serial+1};}
    catch(error){setError(error);setDiscardOpen(false);return;}
    epoch.current++;searchEpoch.current++;draft.current=restored;setSearch("");setHits([]);setSearched(false);setBoundLabel(null);
    setError(null);setMessage(d.base?"已放弃未保存修改，已保存授权版本不变。":"已放弃未保存的上下文候选。");
    req.confirmed=true;setDiscardOpen(false);if(!d.base)setEditorOpen(false);publish();
  }
  function restoreDiscardFocus(event:Event){
    event.preventDefault();const req=discardRequest.current;discardRequest.current=null;if(!req)return;
    if(req.confirmed)focusVisibleTarget(req.newCandidate?newContextButton.current:heading.current,newContextButton.current);
    else focusVisibleTarget(req.opener,heading.current);
  }
  const rowLabels = contextRowLabels(rows);
  return <section aria-label="项目记忆与上下文内容" data-context-surface="context-library" data-context-readonly={!documentLease.canWrite} data-context-identity={JSON.stringify([current.base?.document_id,current.base?.version,current.base?.content_sha256])} className="ui-content-main-side">{!documentLease.canWrite?<p role="status">另一视图正在编辑，当前只读。</p>:null}
    <div><h2>已保存的上下文</h2>
      <div className="context-library-actions">
      {initialLearningItemKey||proposedKnowledgeId?<button disabled={busy} onClick={()=>void prepareJourneyContext()}>读取指定知识并建立上下文候选</button>:null}
      <button ref={newContextButton} disabled={busy} onClick={() => { if (!blocked()) { epoch.current++; searchEpoch.current++; draft.current = blank(); setSearch("");setHits([]);setSearched(false);setBoundLabel(null);setUnsupported(null); setEditorOpen(true); setMessage(""); setError(null); publish(); } }} className={listFailure?undefined:"tide-primary"}>新建上下文候选</button>
      <div className="aaos-read-recovery" data-read-failed={!!listFailure||undefined} role="group" aria-label="读取与恢复上下文列表">
        {listFailure?<p role="alert">上下文列表读取失败，请刷新。</p>:null}
        <AaosButton variant={listFailure?"primary":"secondary"} data-context-command="refresh" disabled={busy||listing} onClick={()=>void list()}>刷新上下文</AaosButton>
        {listFailure?<RawReceiptButton label="上下文列表读取失败" payload={listFailure.reason}/>:null}
      </div>
      </div>
      {listing ? <p role="status">正在读取上下文…</p> : null}
      {loaded&&!listing&&!listFailure&&!error&&!editorOpen&&!rows.length&&<p>新建候选后，可查找本机已保存的知识。</p>}
      <ul className="action-list">{rows.map((row, index) => <li key={row.document_id} data-context-surface="context-row" data-context-identity={JSON.stringify([row.document_id,row.version,row.content_sha256])}><button data-context-command="inspect" data-context-label={"查看上下文 V"+row.version}
        aria-current={current.base?.document_id === row.document_id && current.base.version === row.version && current.base.content_sha256 === row.content_sha256 ? "true" : undefined}
        disabled={busy} onClick={() => void open(row)}>{rowLabels[index]} · v{row.version}</button></li>)}</ul>
      {cursor ? <button disabled={listing} onClick={() => void list(cursor)}>读取下一页上下文</button> : null}
    </div>
    <div className="semantic-panel tide-context-detail">
      {unsupported ? <><h3>原文只读</h3><RawReceiptButton label="完整上下文文档" payload={unsupported} /><button onClick={() => setUnsupported(null)}>返回保留的草稿</button></> : <>
        {!editorOpen?<div className="tide-ai-empty"><strong>尚未选择上下文</strong><p>打开已保存记录查看固定版本、用途和到期时间，或新建候选。草稿不会授权。</p></div>:null}
        <div hidden={!editorOpen}>
        <h3 ref={heading} tabIndex={-1}>{current.base ? `上下文版本 ${current.base.version}` : "上下文候选草稿"}</h3>
        <div className="context-grant-status">
          <p aria-live="polite">状态：{pendingAction ? pendingAction+"结果待核对" : readHold ? readHold.label + (current.dirty ? " · 已保留未保存输入" : "") : stale || refusal && !checked ? "授权待核对" : expired ? "已到期，请重新授权。" : current.dirty && grant.state === "granted" ? "上次读回已授权，修改未生效" : grant.state === "candidate" ? "候选，尚未授权" : stateLabel(grant.state)}</p>
          <RawReceiptButton iconOnly label="完整上下文授权" payload={grant} />
          {readHold?.error != null && <RawReceiptButton iconOnly label="上下文授权核对失败" payload={readHold.error} />}
        </div>
        <dl className="tide-ai-facts" aria-label="上下文授权摘要">
          <div><dt>用途</dt><dd>{grant.purpose.trim()||"未填写"}</dd></div>
          <div><dt>来源</dt><dd>{grant.provenance.length?`${grant.provenance.length} 项引用`:"未添加"}</dd></div>
          <div><dt>使用范围{current.dirty?"（草稿）":""}</dt><dd>{grant.operations.map(op=>op==="answer"?"本地回答":"本地复测").join("、")||"未选择"}</dd></div>
          <div><dt>到期</dt><dd>{expiryDescription(grant.expires_at)}</dd></div>
          <div><dt>下一步</dt><dd>{nextGrantStep}</dd></div>
        </dl>
        {refusal && <p role="alert">{checked ? revokeChecked : revokeUnknown}</p>}
        {missingPurpose && !pending && grant.knowledge_id && <p role="status">{saved?.state === "granted" ? "未保存的用途为空；撤回仍针对已保存的原授权。" : "授权前请填写用途。"}</p>}
        {!busy&&!pending&&!stale&&!readHold&&(!refusal||checked)&&(
          saved?.state==="granted"&&current.base?<p>第 {current.base.version} 版授权用于“{saved.purpose}”，范围为{saved.operations.map(op=>op==="answer"?"本地回答":"本地复测").join("、")}。{current.dirty?"撤回只针对已保存的授权，未保存的修改将保留为新草稿。":""}撤回将保存第 {nextVersion} 版，停止用这份授权发起新任务。历史回答和其他授权保留。</p>:
          saved?.state==="revoked"&&current.base?<p>第 {current.base.version} 版已撤回。既有回答仍可查阅，继续使用请另行授权。</p>:
          <p>保存草稿不会授权。明确授权后将保存第 {nextVersion} 版，只允许所选知识在指定用途和期限内执行勾选的操作。</p>)}
        <details className="tide-reference-technical" aria-label="上下文授权设置" open={grantFieldsOpen||expiry!==null} onToggle={event=>{if(expiry===null)setGrantFieldsOpen(event.currentTarget.open);}}>
        <summary>{locked?"查看用途、范围和到期":"编辑用途、范围和到期"}</summary>
        <label>用途 <textarea disabled={locked} aria-required="true" placeholder="请填写用途" value={grant.purpose} onChange={e => edit({ purpose: e.target.value })} /></label>
        <div className="context-lookup">
        <label>查找已保存知识 <input type="text" disabled={locked} value={search} onChange={e=>{
          searchEpoch.current++;setSearch(e.target.value);setHits([]);setSearched(false);
        }} onKeyDown={e=>{
          if(e.key==="Enter"&&!e.nativeEvent.isComposing&&!e.repeat&&search.trim()){e.preventDefault();void searchKnowledge();}
        }}/></label>
        <button disabled={locked || !search.trim()} onClick={() => void searchKnowledge()}>查找上下文知识</button>
        </div>
        {searched&&!hits.length&&<p role="status">没有匹配的知识。可更换关键词，已选内容保留。</p>}
        {hits.map((hit,index) => <div key={hit.id} className="context-lookup-row"><button aria-pressed={grant.knowledge_id===hit.id} title={`完整知识编号：${hit.id}`} disabled={locked} onClick={() => void chooseKnowledge(hit.id)}>{displayTitle(hit.title,"未命名知识")} · 结果 {index + 1}</button><RawReceiptButton iconOnly label={`知识结果 ${index + 1} 完整编号`} category="data" payload={{knowledge_id:hit.id,title:hit.title}}/></div>)}
        <p className="context-selected-source">固定知识：{grant.knowledge_id ? <><span title={grant.knowledge_id}>{boundLabel?.id===grant.knowledge_id?displayTitle(boundLabel.title,"已选知识"):compactIdentity(grant.knowledge_id)}</span> <RawReceiptButton iconOnly label="固定知识完整编号" category="data" payload={{knowledge_id:grant.knowledge_id}}/></> : "尚未选择"}</p>
        {grant.provenance.map((reference,index) => <button key={index} data-context-command={onOpenReference?"source":undefined} data-context-binding={JSON.stringify(reference)} onClick={() => onOpenReference?.(reference)}>查看来源 {index + 1}</button>)}
        <label>授权依据 <textarea disabled={locked} value={grant.authorization_basis} onChange={e => edit({ authorization_basis: e.target.value })} /></label>
        <div className="context-grant-options">
          {(["answer", "retest"] as const).map(op => <label key={op}><input type="checkbox" disabled={locked} checked={grant.operations.includes(op)} onChange={e => edit({ operations: e.target.checked ? [...grant.operations, op] : grant.operations.filter(value => value !== op) })} />{op === "answer" ? "允许本地回答" : "允许本地复测"}</label>)}
        </div>
        <label>到期时间（本地时间） <input type="datetime-local" step="1" disabled={locked} value={expiry ?? localExpiryValue(grant.expires_at) ?? ""} onChange={e => { expiryRef.current = e.target.value; setExpiry(e.target.value); publish(); }} /></label>
        <p>当前到期：{expiryDescription(grant.expires_at)}{expiry !== null && !expiry ? " · 应用后不限时" : ""}</p>
        {localExpiryValue(grant.expires_at) === null ? <><p role="status">日期选择器无法显示原到期时间，已保留原值。</p><button disabled={locked} onClick={() => { expiryRef.current = ""; setExpiry(""); publish(); }}>修改为不限时</button></> : null}
        {expiry !== null ? <><button disabled={locked} onClick={() => { try { const value = parseLocalExpiry(expiry, grant.expires_at); edit({ expires_at: value }); expiryRef.current = null; setExpiry(null); publish(); } catch (e) { setError(e instanceof Error ? e.message : "到期时间无效，原时间保留。"); } }}>应用到期时间</button><button onClick={() => { expiryRef.current = null; setExpiry(null); publish(); }}>取消到期时间修改</button></> : null}
        </details>
        <div className="context-grant-actions" role="group" aria-label="保存与使用授权">
          {!written.current && <button disabled={busy || stale || !!readHold || !documentLease.canWrite || expiry !== null || (!attempt.current && (grant.state === "revoked" || (grant.state === "granted" && (!current.dirty || !grantReady))))} onClick={() => void save()}>
            {attempt.current ? "重试原上下文保存" : grant.state === "granted" ? "更新授权并保存" : "保存上下文草稿"}
          </button>}
          {attempt.current ? <button data-context-command="inspect" disabled={busy} onClick={() => void reconcile()}>核对原保存结果</button> : null}
          <button className="tide-primary" disabled={locked || !!attempt.current || expiry !== null || grant.state !== "candidate" || !grantReady} onClick={() => void save("granted")}>明确授权并保存</button>
          {current.base&&saved?.state!=="revoked"&&!readHold?.revoked&&!readHold?.fenced&&<button disabled={locked || !!readHold || !!attempt.current || expiry !== null || !current.base || saved?.state !== "granted" || !saved.purpose.trim()} onClick={() => void save("revoked")}>撤回上下文授权</button>}
           {current.dirty?<AaosButton type="button" variant="secondary" disabled={!canDiscard()} onClick={event=>requestDiscard(event.currentTarget)}>放弃上下文未保存修改</AaosButton>:null}
          <button disabled={busy || stale || expired || !!readHold || (!!refusal && !checked) || current.dirty || !!attempt.current || expiry !== null || !current.base || grant.state !== "granted"} onClick={() => {
            if (stale || readHold || !current.base || !grant.knowledge_id || (savedExpiry != null && savedExpiry * 1000 <= Date.now())) return;
            onUse?.({ document_id: current.base.document_id, version: current.base.version, content_sha256: current.base.content_sha256, purpose: grant.purpose }, grant);
          }}>使用已保存上下文进入纠正与评测</button>
        </div>
        </div>
      </>}
      <AaosDialog role="alertdialog" title="放弃上下文未保存修改？" description={current.base?"只放弃编辑中的修改，已保存授权、历史和权限状态不变。":"只放弃尚未保存的上下文候选，不撤销或删除其他授权。"} open={discardOpen} onOpenChange={setDiscardOpen} onCloseAutoFocus={restoreDiscardFocus}>
         <AaosButton type="button" variant="secondary" onClick={()=>setDiscardOpen(false)}>继续编辑</AaosButton>
         <AaosButton type="button" variant="primary" onClick={confirmDiscard}>确认放弃</AaosButton>
       </AaosDialog>
       {error != null ? <>{error instanceof ContextSnapshotMismatch ? <p role="alert">{error.message}</p> : !refusal && <p role="alert">{attempt.current || message === "未保存，已保留输入。" ? message || "请核对原保存结果。" : failureMessage(error)}</p>}<RawReceiptButton label="上下文操作失败" payload={error}/></> : message && !(readHold && ["已保存并核对授权。","已读取授权版本。","原保存结果已核对。"].includes(message)) ? <p role="status">{message}</p> : null}
    </div>
  </section>;
}

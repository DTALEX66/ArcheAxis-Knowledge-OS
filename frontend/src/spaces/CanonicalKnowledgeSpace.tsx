import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { coreCommand, listKnowledgeLedger, type KnowledgeLedgerDto, type KnowledgeLedgerItemDto } from "../api/core";
import { AaosButton, AaosDialog, useAaosConfirm } from "../design-system/AaosPrimitives";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import { MachineAnswerPanel } from "../components/MachineAnswerPanel";
import { KnowledgeCoursePanel } from "../components/KnowledgeCoursePanel";
import { PinnedReferencePanel } from "../components/PinnedReferencePanel";
import { isResearchReference, parseResearch } from "../presentation/researchRecord";
import { storedComparisonPreviews } from "../presentation/publicEvidenceComparison";
import type { DocumentChecksDto, DocumentDto, DocumentSnapshotDto } from "../api/generated/core-contract";
import type { ObjectReference, ResearchConclusion, ResearchDocument } from "../api/generated/research-contract";
import { coreFailureReason, failureMessage, stateLabel } from "../presentation/labels";
import type { ObjectTrailLevel } from "../components/NavTrail";
import { matchesResearchOrigin, parseResearchOrigin, type CandidateJourneyTarget, type ResearchOrigin } from "../presentation/sourceJourney";
import {createFixedKnowledgeAssessment} from "../presentation/knowledgeAssessment";
import "./canonical-knowledge.css";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid response");
  return value as Record<string, unknown>;
}
function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new Error("invalid list");
  return value.map(record);
}

type FixedResearch = {origin:ResearchOrigin;document:DocumentDto;research:ResearchDocument;conclusion:ResearchConclusion};

async function readFixedResearch(origin:ResearchOrigin):Promise<FixedResearch> {
  const document=await coreCommand<DocumentDto>("document_version",{document_id:origin.document_id,version:origin.version});
  if(document.document_id!==origin.document_id||document.version!==origin.version||document.content_sha256!==origin.content_sha256)
    throw new Error("research snapshot identity mismatch");
  const research=parseResearch(record(record(document.editor_json).attrs).archeaxis_research);
  const conclusion=research?.conclusions.find(item=>item.id===origin.conclusion_id);
  if(!research||!conclusion)throw new Error("fixed research conclusion missing");
  return {origin,document,research,conclusion};
}

type ResearchComparison = {
  origin: ResearchOrigin;
  message: string;
  newer?: Pick<DocumentChecksDto, "version" | "content_sha256">;
};

// Omitting the version returns Core's current document identity. Neither its check
// records nor knowledge qualification decide whether the pinned research is current.
async function compareResearch(origin: ResearchOrigin): Promise<ResearchComparison> {
  try {
    const head = await coreCommand<DocumentChecksDto>("document_checks", { document_id: origin.document_id });
    if (head.document_id !== origin.document_id || head.historical !== false
      || !Number.isSafeInteger(head.version) || head.version < origin.version
      || typeof head.content_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(head.content_sha256)) {
      throw new Error("invalid current research identity");
    }
    if (head.version === origin.version) return { origin, message: head.content_sha256 === origin.content_sha256
      ? "引用的研究版本与当前版本一致。"
      : "同一版本的内容指纹不一致，请核对原研究。此处保留原引用。" };
    return { origin, message: `研究已更新至第 ${head.version} 版。此条目仍引用第 ${origin.version} 版。`,
      newer: { version: head.version, content_sha256: head.content_sha256 } };
  } catch {
    return { origin, message: "未能核对当前研究版本。此处保留原引用，可重新读取候选。" };
  }
}

function FixedResearchPreview({value}:{value:FixedResearch}) {
  const {origin,document,research,conclusion}=value;
  const [opened,setOpened]=useState<{reference:ObjectReference;sha?:string}>();
  const [comparison, setComparison] = useState<ResearchComparison>();
  useEffect(() => {
    let active = true;
    void compareResearch(origin).then(result => { if (active) setComparison(result); });
    return () => { active = false; };
  }, [origin]);
  const observed = comparison?.origin === origin ? comparison : undefined;
  const newer = observed?.newer;
  const attrs=(document.editor_json as {attrs?:{archeaxis_relations?:{schema?:unknown;relations?:unknown}}}).attrs;
  const rawRelations=attrs?.archeaxis_relations;
  const previews=storedComparisonPreviews(research,rawRelations);
  const shown=new Set(Array.from(previews.values(),item=>item.relation.id));
  const relations=rawRelations?.schema==="archeaxis.relations/v1"&&Array.isArray(rawRelations.relations)
    ? rawRelations.relations.flatMap(relation=>relation&&typeof relation.id==="string"&&typeof relation.label==="string" && !shown.has(relation.id)
        &&(relation.kind==="supports"||relation.kind==="contradicts")&&isResearchReference(relation.target)?[{
          id:relation.id as string,label:relation.label as string,kind:relation.kind as "supports"|"contradicts",target:relation.target as ObjectReference,
        }]:[])
    : [];
  const showRefs=(references:ObjectReference[])=>references.length?<ul>{references.map((reference,i)=><li key={i}>
    <button type="button" onClick={()=>setOpened({reference})}>{reference.kind==="source"?"打开固定原件":reference.kind==="document"?`打开固定文档版本 ${reference.version}`:"读取固定知识"} {i+1}</button>
  </li>)}</ul>:null;
  const openResearch=()=>setOpened({reference:{kind:"document",document_id:origin.document_id,version:origin.version},sha:origin.content_sha256});
  return <section aria-label="固定研究结论">
    <h5>{documentDisplayTitle(document.title)} · 研究版本 {origin.version}</h5>
    <p role="status" aria-label="研究版本对照">{observed?.message ?? "正在核对研究版本…"}</p>
    <p>{conclusion.text}</p>
    <button type="button" onClick={openResearch}>查看固定研究版本</button>
    {newer && <button type="button" onClick={() => setOpened({
      reference: { kind: "document", document_id: origin.document_id, version: newer.version },
      sha: newer.content_sha256,
    })}>对照第 {newer.version} 版</button>}
    {conclusion.sources.length?<section aria-label="结论来源"><h6>结论来源</h6>{showRefs(conclusion.sources)}</section>:null}
    {conclusion.basis.length?<section aria-label="结论依据"><h6>结论依据</h6>{showRefs(conclusion.basis)}</section>:null}
    {relations.length?<section aria-label="研究快照中的对照判断"><h6>研究快照中的对照判断</h6><ul>{relations.map((row,index)=><li key={JSON.stringify([row.id,index])}>
      <p>{row.kind==="supports"?"支持":"相反"} · {row.label}</p>{showRefs([row.target])}</li>)}</ul></section>:null}
    {research.counterevidence.length?<section aria-label="研究快照中的反证"><h6>研究快照中的反证</h6>{research.counterevidence.map(entry=><div key={entry.id}><p>{entry.text}</p>{showRefs(entry.references)}</div>)}</section>:null}
    {research.unresolved.length?<section aria-label="研究快照中的未决事项">
      <h6>研究快照中的未决事项</h6>
      {previews.size>0&&<p>公开来源待核对，独立性待确认。</p>}
      {research.unresolved.map((entry,index)=>{
        const comparison=previews.get(entry.id);
        if (!comparison) return <div key={entry.id}><p>{entry.text}</p>{showRefs(entry.references)}</div>;
        const [snapshot,raw]=entry.references;
        return <div key={entry.id} style={{overflowWrap:"anywhere"}}>
          <p><strong><bdi>{comparison.title}</bdi></strong> · {comparison.scope} · {comparison.judgment==="尚未判断"?"作者尚未判断":"作者判断为"+comparison.judgment}</p>
          <button type="button" onClick={()=>setOpened({reference:snapshot})}>查看固定快照 {index+1}</button>
          <details>
            <summary>来源详情 {index+1}</summary>
            <p style={{whiteSpace:"pre-wrap"}}>{entry.text}</p>
            <p>{comparison.relation.label}</p>
            <button type="button" onClick={()=>setOpened({reference:raw})}>查看原始响应 {index+1}</button>
          </details>
        </div>;
      })}
    </section>:null}
    {opened?<PinnedReferencePanel reference={opened.reference} expectedDocumentSha={opened.sha} onOpenReference={reference=>setOpened({reference})} onClose={()=>setOpened(undefined)} embedded/>:null}
  </section>;
}

type ResultRequest = Extract<import("../presentation/personalAssetVisit").ResourceLanding,{kind:"research-result"}>;

// The retained P05 workspace may contain an unrelated draft. Keep its editor
// untouched and reuse the knowledge ledger's read-only, version-bound reader.
export function ResearchResultDialog({request,onReturn}:{request:ResultRequest;onReturn:()=>void}) {
  const [result,setResult]=useState<{request:ResultRequest;value?:FixedResearch}>();
  useEffect(()=>{
    let live=true;
    async function read(){
      const item=record(await coreCommand("knowledge_get",{id:request.id}));
      if (!live) return;
      if (item.knowledge_id!==request.id || !matchesResearchOrigin(item.research_origin,request.origin)
        || (request.source!==null && item.source_id!==request.source)
        || (request.anchor && item.anchor_id!==request.anchor)) throw new Error("research result identity mismatch");
      const value=await readFixedResearch(request.origin);
      if(live)setResult({request,value});
    }
    void read().catch(()=>{if(live)setResult({request});});
    return ()=>{live=false;};
  },[request]);
  return <AaosDialog open material="floating" title="研究结论" description="核对保存时的结论、依据和来源。" brief
    contentClassName="research-result-dialog" onOpenChange={open=>{if(!open)onReturn();}}>
    {result?.request!==request ? <p role="status">正在核对研究结论和固定版本…</p>
      : result.value ? <FixedResearchPreview value={result.value}/>
      : <p role="alert">未能核对这条结论的来源和固定版本，已停止打开。请返回我的资源核对记录。</p>}
    <AaosButton variant="secondary" onClick={onReturn}>返回我的资源</AaosButton>
  </AaosDialog>;
}

const LEDGER_ROW_HEIGHT = 44;
const LEDGER_OVERSCAN = 4;
const LEDGER_WINDOW_HEIGHT = LEDGER_OVERSCAN * LEDGER_ROW_HEIGHT;
const ledgerCurrentness: Record<KnowledgeLedgerItemDto["currentness"], string> = {
  current: "有效",
  superseded: "已被后继版本替代",
  not_current: "非有效",
  unavailable: "有效状态暂不可用",
};

export function KnowledgeLedger({ hidden, onOpen }: { hidden: boolean; onOpen: (id: string, trigger: HTMLButtonElement) => void }) {
  const [page, setPage] = useState<KnowledgeLedgerDto | null>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<{ message: string; retry: "page" | "restart" | "none"; cursor?: string } | null>(null);
  const [windowIndex, setWindowIndex] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(360);
  const [focused, setFocused] = useState<number | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const savedScrollTop = useRef(0);
  const inFlight = useRef(false);

  async function load(cursor?: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFailure(null);
    try {
      const result = await listKnowledgeLedger(cursor);
      if (cursor === undefined) {
        savedScrollTop.current = 0;
        if (viewport.current) viewport.current.scrollTop = 0;
        setWindowIndex(0);
        setFocused(null);
      }
      setPage(previous => cursor === undefined || !previous
        ? result
        : { ...result, items: [...previous.items, ...result.items] });
    } catch (error) {
      const status = error instanceof ApiError ? error.status : undefined;
      if (status === 404 || status === 405) {
        setFailure({ message: "当前本地核心暂不提供知识账本，可继续使用搜索。", retry: "none" });
      } else if (cursor !== undefined && (status === 400 || status === 409)) {
        setFailure({ message: "知识账本的续读位置已失效。请从第一页重新读取。", retry: "restart" });
      } else {
        setFailure({ message: coreFailureReason(error) ?? "知识账本读取失败，请重试。", retry: "page", cursor });
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  // The first page is requested only when the user enters the ledger.
  useEffect(() => { void load(); }, []);
  useLayoutEffect(() => {
    if (!hidden && viewport.current) viewport.current.scrollTop = savedScrollTop.current;
  }, [hidden]);
  useEffect(() => {
    const element = viewport.current;
    if (!element || hidden) return;
    const measure = () => {
      if (element.clientHeight > 0) setViewportHeight(element.clientHeight);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hidden]);

  const items = page?.items ?? [];
  const next = page?.next_cursor ?? null;
  const loadedHeight = items.length * LEDGER_ROW_HEIGHT;
  const windowStart = windowIndex * LEDGER_OVERSCAN;
  const first = Math.max(0, windowStart - LEDGER_OVERSCAN);
  // The forward overscan covers the full distance to the next window anchor.
  const end = Math.min(items.length, windowStart + Math.ceil(viewportHeight / LEDGER_ROW_HEIGHT) + LEDGER_OVERSCAN);

  function renderRow(item: KnowledgeLedgerItemDto, index: number) {
    const label = item.head.trim() ? item.head : item.knowledge_id;
    return <li className="knowledge-ledger-row" key={item.knowledge_id} data-knowledge-ledger-row=""
      data-knowledge-id={item.knowledge_id} aria-posinset={index + 1} aria-setsize={page?.snapshot_count}
      style={{ top: index * LEDGER_ROW_HEIGHT, height: LEDGER_ROW_HEIGHT }}>
      <button type="button" title={label} onClick={event => onOpen(item.knowledge_id, event.currentTarget)}
        onFocus={() => setFocused(index)} onBlur={() => setFocused(null)}>{label}</button>
      <span>{stateLabel(item.status)} · {ledgerCurrentness[item.currentness]}</span>
    </li>;
  }

  return <div hidden={hidden} data-section="knowledge-ledger" data-total-rows={page?.snapshot_count}
    data-loaded-rows={items.length}>
    {page && <p>已读取 {items.length} / {page.snapshot_count} 个知识版本</p>}
    <div ref={viewport} className="knowledge-ledger-viewport" data-knowledge-ledger-viewport="" hidden={items.length === 0}
      tabIndex={0} role="region" aria-label="知识账本滚动区域" onScroll={event => {
        if (hidden) return;
        const offset = event.currentTarget.scrollTop;
        const nextWindow = Math.floor(offset / LEDGER_WINDOW_HEIGHT);
        if (nextWindow !== Math.floor(savedScrollTop.current / LEDGER_WINDOW_HEIGHT)) setWindowIndex(nextWindow);
        savedScrollTop.current = offset;
        if (!failure && next !== null && loadedHeight - viewportHeight - offset <= LEDGER_WINDOW_HEIGHT) {
          void load(next);
        }
      }}>
      <ul className="knowledge-ledger-list" aria-label="知识账本版本" style={{ height: loadedHeight }}>
        {focused !== null && focused < first && items[focused] && renderRow(items[focused], focused)}
        {items.slice(first, end).map((item, offset) => renderRow(item, first + offset))}
        {focused !== null && focused >= end && items[focused] && renderRow(items[focused], focused)}
      </ul>
    </div>
    {page && items.length === 0 && !failure && !pending && <p>知识账本尚无记录。</p>}
    {pending && <p role="status">正在读取知识账本…</p>}
    {failure && <p role="status">{failure.message}</p>}
    {failure?.retry === "restart" && <button type="button" onClick={() => void load()}>重新读取账本</button>}
    {failure?.retry === "page" && <button type="button" onClick={() => void load(failure.cursor)}>重试读取账本</button>}
    {!failure && next !== null && <button type="button" disabled={pending} onClick={() => void load(next)}>加载更多</button>}
    {!failure && page && <button type="button" disabled={pending} onClick={() => void load()}>刷新账本</button>}
  </div>;
}

type KnowledgeProps = {resourceRequest?:Extract<import("../presentation/personalAssetVisit").ResourceLanding,{kind:"knowledge"}>;initialCandidate?:CandidateJourneyTarget;showMachine?:boolean;onLearning?:(itemKey?:string)=>void;onTrail?:(levels:readonly ObjectTrailLevel[])=>void;embeddedLedgerOpen?:boolean;onOpenListedDocument?:(row:DocumentSnapshotDto,trigger?:HTMLButtonElement)=>void};

export function CanonicalKnowledgeSpace(props:KnowledgeProps) {
  const embeddedLedgerOpen=props.embeddedLedgerOpen ?? true;
  const {searchForm,results,reviewPanel}=useKnowledgeWorkspace({...props,embeddedLedgerOpen});
  if(props.initialCandidate)return reviewPanel;
  return <section className="space-card" aria-label="知识账本" hidden={!embeddedLedgerOpen}>
    {searchForm}{results}{reviewPanel}
  </section>;
}

export function useKnowledgeWorkspace({resourceRequest,initialCandidate,showMachine=true,onLearning,onTrail,embeddedLedgerOpen,onOpenListedDocument}:KnowledgeProps) {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Record<string, unknown>[]>([]);
  const [ledgerMode, setLedgerMode] = useState<"new" | "visible" | "hidden">("new");
  const [documents,setDocuments]=useState<Record<string,unknown>[]>([]);
  const [documentId,setDocumentId]=useState<string|null>(null);
  const [transforms, setTransforms] = useState<Record<string, unknown>[]>([]);
  const [selected, setSelected] = useState<Record<string, unknown> | null>(null);
  const [fixedResearch,setFixedResearch]=useState<FixedResearch>();
  const [qualification, setQualification] = useState<unknown>(null);
  const [qualificationState, setQualificationState] = useState<"pending"|"ready"|"unavailable">("pending");
  const [reviewer, setReviewer] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [failureReason, setFailureReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const epoch = useRef(0);
  const draftDirty = useRef(false);
  const noteOwner = useRef<string|null>(null);
  const unsavedDraft = useAaosConfirm();
  function openSearchDocument(item:Record<string,unknown>, trigger?:HTMLButtonElement) {
    const id=typeof item.document_id==="string"?item.document_id:"";
    if (!id.trim()) {setMessage("此结果缺少文档编号，请重新搜索。");return;}
    if (embeddedLedgerOpen !== undefined) {
      if (busy || note.trim()) {setMessage("请先处理当前审核或备注，再打开文档。");return;}
      if (!onOpenListedDocument) {setMessage("暂不能打开这份文档，请保留当前搜索结果。");return;}
      const {version,content_sha256}=item;
      if(typeof version!=="number"||!Number.isSafeInteger(version)||version<1||
        typeof content_sha256!=="string"||!/^[a-f0-9]{64}$/.test(content_sha256)){
        setMessage("无法核对搜索结果的文档版本和指纹，请重新搜索。");return;
      }
      onOpenListedDocument({document_id:id,version,content_sha256},trigger);
      return;
    }
    void selectDocument(id);
  }
  async function selectDocument(id:string|null) {
    if(id===documentId)return;
    if(draftDirty.current){
      const confirmed = await unsavedDraft.request({
        title: "草稿尚未保存",
        description: "关闭或切换文档会丢失本次修改。",
        confirmLabel: "离开并放弃草稿",
        cancelLabel: "留在本页",
        tone: "danger",
      });
      if(!confirmed)return;
    }
    setDocumentId(id);
  }
  async function search() {
    setLedgerMode(mode => mode === "new" ? mode : "hidden");
    const current = ++epoch.current; setSelected(null); setFixedResearch(undefined); setMessage(""); setFailureReason(null);
    try {
      const result = record(await coreCommand("search", {q:query,active_only:false}));
      const found = records(result.items), extracted = records(result.transforms), docs = records(result.documents ?? []);
      if(docs.some(item=>typeof item.document_id!=="string"||typeof item.title!=="string"||typeof item.head!=="string"||typeof item.version!=="number"))throw new Error("invalid document search");
      if (found.some(item => typeof item.knowledge_id !== "string" || typeof item.head !== "string") || extracted.some(item => typeof item.source_id !== "string" || typeof item.head !== "string")) throw new Error("invalid search fields");
      if (current === epoch.current) {setItems(found);setTransforms(extracted);setDocuments(docs);}
    } catch (error) {setMessage("搜索失败，请重试。不会将失败显示为空结果。");setFailureReason(coreFailureReason(error));}
  }
  async function open(id: string) {
    const current = ++epoch.current; setSelected(null); setFixedResearch(undefined); setQualification(null); setQualificationState("pending"); setFailureReason(null);
    if(noteOwner.current!==id){noteOwner.current=id;setNote("");}
    // Annotation reads cannot grant or veto the user's version-bound review.
    // Attach the rejection handler immediately, including if the object read fails.
    const proofRequest = coreCommand("knowledge_qualification",{id}).then(
      value => ({state:"ready" as const,value}),
      () => ({state:"unavailable" as const,value:null}),
    );
    try {
      const detail = await coreCommand("knowledge_get",{id});
      const data = record(detail);
      if (data.knowledge_id !== id || typeof data.body !== "string" || typeof data.version !== "string" || !data.version) throw new Error("invalid knowledge fields");
      if(resourceRequest?.id===id && (resourceRequest.source!==null&&data.source_id!==resourceRequest.source ||
          resourceRequest.anchor&&data.anchor_id!==resourceRequest.anchor))throw new Error("knowledge provenance mismatch");
      if(initialCandidate){if(data.knowledge_id!==initialCandidate.knowledge_id||data.source_id!==initialCandidate.source_id||data.anchor_id!==initialCandidate.anchor_id)throw new Error("candidate identity mismatch");const anchor=record(await coreCommand("anchor_resolve",{source_id:initialCandidate.source_id,anchor_id:initialCandidate.anchor_id}));if(anchor.source_id!==initialCandidate.source_id||anchor.anchor_id!==initialCandidate.anchor_id||anchor.source_revision!==initialCandidate.source_revision||anchor.current_source_revision!==initialCandidate.source_revision||anchor.status!=="CURRENT"||anchor.scope!=="locator_provenance_only")throw new Error("candidate source version mismatch");}
      if (current !== epoch.current) return;
      const expected=initialCandidate?.research_origin;
      const origin=parseResearchOrigin(data.research_origin);
      if ((data.research_origin!==undefined&&!origin)||(expected&&!matchesResearchOrigin(origin,expected)))
        throw new Error("research candidate provenance mismatch");
      const research=origin?await readFixedResearch(origin):undefined;
      if (current === epoch.current) {
        setSelected(data);setFixedResearch(research);setMessage("");
        void proofRequest.then(proof=>{if(current===epoch.current){setQualification(proof.value);setQualificationState(proof.state);}});
      }
    } catch (error) {if(current===epoch.current){setMessage("候选或来源绑定读取失败，审核按钮不可用。");setFailureReason(coreFailureReason(error));}}
  }
  useEffect(()=>{
    if(!resourceRequest)return;
    if(draftDirty.current||note.trim()||busy){setMessage("请先处理当前文档或审核意见，再从我的资源打开。");return;}
    setDocumentId(null);
    void open(resourceRequest.id);
    return ()=>{epoch.current++;};
  },[resourceRequest]);
  useEffect(()=>{if(initialCandidate)void open(initialCandidate.knowledge_id);return()=>{epoch.current++;};},[initialCandidate]);
  async function review(action: "accepted"|"rejected"|"deprecated") {
    if (!selected || !reviewer.trim() || busy) return;
    const current = epoch.current; setBusy(true);
    try {
      const receipt = record(await coreCommand("knowledge_review",{id:selected.knowledge_id,body:{action,reviewer:reviewer.trim(),note,expected_version:selected.version}}));
      if (typeof receipt.knowledge_id !== "string" || receipt.knowledge_id !== selected.knowledge_id || typeof receipt.version !== "string") throw new Error("invalid review receipt");
      if (current === epoch.current) {setNote(value=>value===note?"":value);await open(receipt.knowledge_id);setMessage("审核决定已由本地核心记录。");}
    } catch (error) {setMessage("审核未完成，可能版本已变化。保留备注并重新读取候选后再决定。");setFailureReason(coreFailureReason(error));}
    finally {setBusy(false);}
  }
  async function study() {
    if (!selected || busy || selected.status!=="accepted" || typeof selected.knowledge_id!=="string") return;
    const request=epoch.current, knowledgeId=selected.knowledge_id;
    const sourceId=selected.source_id??null, anchorId=selected.anchor_id??null;
    setBusy(true); setFailureReason(null); setMessage("");
    const item_key = `assessment_${crypto.randomUUID()}`;
    try {
      if(!await createFixedKnowledgeAssessment(item_key,knowledgeId,sourceId,anchorId,()=>request===epoch.current))return;
      setMessage("已创建绑定此知识版本的问题，请在学习队列打开。");
      onLearning?.(item_key);
    } catch (error) {if(request===epoch.current){setMessage("学习问题创建未完成，请先核对学习队列。");setFailureReason(failureMessage(error));}}
    finally {setBusy(false);}
  }
  useEffect(() => {
    const levels: ObjectTrailLevel[] = [];
    if (selected) {
      levels.push(
        { id: "section:candidates", label: "知识候选与审核", region: "candidates" },
        { id: `knowledge:${String(selected.knowledge_id)}`, label: String(selected.title), detail: `${String(selected.knowledge_id)} · 版本 ${String(selected.version)} · ${stateLabel(selected.status)}`, region: "candidates" },
      );
    }
    onTrail?.(levels);
  }, [selected, onTrail]);
  const embedded = embeddedLedgerOpen !== undefined;
  const searchForm = !initialCandidate && <><p>候选、已接受知识和提取文本分别展示；审核由当前使用者作出。</p>
    <form onSubmit={event=>{event.preventDefault();void search();}} tabIndex={-1} data-section="search"><label>搜索内容 <input value={query} onChange={event=>setQuery(event.target.value)} /></label><button>搜索</button></form>
  </>;
  const results = !initialCandidate && <>
    <div tabIndex={-1} data-section="candidates">
      <ul hidden={ledgerMode === "visible"} aria-label="知识候选列表">{items.map(item=><li key={String(item.knowledge_id)}><button onClick={()=>void open(String(item.knowledge_id))}>{String(item.head)}</button> · {stateLabel(item.status)} · {item.active === true ? "有效" : "非有效"}</li>)}</ul>
      {(embedded || ledgerMode !== "new") && <KnowledgeLedger hidden={embedded ? !embeddedLedgerOpen : ledgerMode !== "visible"} onOpen={id => void open(id)} />}
    </div>
    <h4>来源提取文本</h4><ul tabIndex={-1} data-section="transforms" aria-label="来源提取文本列表">{transforms.map(item=><li key={String(item.transform_id)}>{String(item.head)} · 来源 {String(item.source_id)} · 引擎 {String(item.engine)}</li>)}</ul>
    <h4>普通文档</h4><p>原创与未核验内容可读取编辑；搜索命中不等同知识接受或核验通过。</p><ul tabIndex={-1} data-section="documents" aria-label="普通文档列表">{documents.map(item=><li key={String(item.document_id)}><button type="button" onClick={event=>openSearchDocument(item,event.detail===0&&event.nativeEvent.isTrusted?event.currentTarget:undefined)}>{documentDisplayTitle(String(item.title))} · 版本 {String(item.version)}</button><p>{String(item.head)}</p></li>)}</ul>
  </>;
  const reviewPanel = <>
    {selected ? <article aria-label="候选对照" data-knowledge-id={String(selected.knowledge_id)}><h4>类型 {String(selected.title)}</h4><pre>{String(selected.body)}</pre><p>状态 {stateLabel(selected.status)} · 版本 {String(selected.version)}</p><p>{qualificationState==="ready"?"来源与核验标注已读取；采用仍由使用者决定。":qualificationState==="pending"?"来源与核验标注尚未读回；可独立作出采用选择。":"来源与核验标注读取失败，可重新读取；未将失败写成核验通过，也不替代采用选择。"}</p>{qualificationState==="ready"?<RawReceiptButton label="Core 证据与资格回执" payload={qualification} />:null}
      {fixedResearch?<FixedResearchPreview key={String(selected.knowledge_id)} value={fixedResearch}/>:null}
      <label>审核者 <input value={reviewer} onChange={event=>setReviewer(event.target.value)} /></label><label>审核备注 <textarea value={note} onChange={event=>setNote(event.target.value)} /></label>
      <button disabled={!reviewer.trim()||busy} onClick={()=>void review("accepted")}>接受当前候选</button><button disabled={!reviewer.trim()||busy} onClick={()=>void review("rejected")}>拒绝当前候选</button><button disabled={!reviewer.trim()||busy} onClick={()=>void review("deprecated")}>降级为弃用</button>
      <button disabled={busy} onClick={()=>void open(String(selected.knowledge_id))}>重新读取候选</button><button disabled={busy||selected.status!=="accepted"} onClick={()=>void study()}>由当前知识建立学习问题</button></article>:null}
    {selected?.status === "accepted" ? <>
      <KnowledgeCoursePanel key={`course:${String(selected.knowledge_id)}:${String(selected.version)}`} knowledgeId={String(selected.knowledge_id)} onLearning={onLearning} />
      {showMachine?<MachineAnswerPanel key={`${String(selected.knowledge_id)}:${String(selected.version)}`} knowledgeId={String(selected.knowledge_id)} />:null}
    </> : null}
    {message?<p role="status">{message}</p>:null}
    {failureReason?<p className="state-reason">{failureReason}</p>:null}
    {unsavedDraft.dialog}</>;
  return {searchForm,results,reviewPanel,ledgerMode,setLedgerMode,documentId,selectDocument,draftDirty};
}

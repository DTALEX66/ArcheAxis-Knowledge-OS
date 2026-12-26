import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { coreCommand, listKnowledgeLedger } from "../api/core";
import { ApiError } from "../api/client";
import type { DocumentsListDto, DocumentSummaryDto, DocumentSearchDto, KnowledgeLedgerDto, SearchDto } from "../api/generated/core-contract";
import type { ObjectReference } from "../api/generated/research-contract";
import { PinnedReferencePanel } from "../components/PinnedReferencePanel";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { KnowledgeLedger } from "./CanonicalKnowledgeSpace";
import { KNOWLEDGE_FILTERS, createKnowledgeReadGate, filterKnowledge, knowledgeBrowseOutcome, knowledgeRetryKind, mergeKnowledgeLedger, type KnowledgeFilter, type KnowledgeHit } from "./learningKnowledgeBrowse";

type Reading = { reference: ObjectReference; sha?: string };
type BrowseRead = { key: string; pending: boolean; failed: boolean; retry?: "page" | "restart"; search?: SearchDto; ledger?: KnowledgeLedgerDto };

const knowledgeStatus: Record<string, string> = { accepted: "已接受", candidate: "待审核", rejected: "已拒绝",
  deprecated: "已弃用", superseded: "历史版本" };
function describeKnowledge(row: KnowledgeHit) {
  const label = knowledgeStatus[row.status] ?? "状态待核对";
  if (row.currentness === "unavailable") return label + " · 有效状态待核对";
  if (row.currentness === "superseded") return label + " · 已被后继版本替代";
  if (row.status === "accepted") return label + (row.active && (row.currentness === undefined || row.currentness === "current") ? " · 当前有效" : " · 非当前");
  return label;
}

/** The shelf contains identities only. Each visit, including Back, reads the
 * exact object again. A changed workspace must not retain the previous stack. */
export default function LearningKnowledge({ openLibrary }: { openLibrary?: () => void }) {
  const working = useOptionalCoreWorkingState();
  if (working && (!working.server || working.server.recovery_requires_confirmation || working.status === "blocked")) {
    return <p role="status">请先核对工作区，再读取知识。</p>;
  }
  return <Shelf key={JSON.stringify([working?.server?.workspace_id, working?.server?.restore_epoch])}
    openLibrary={openLibrary}/>;
}

function Shelf({ openLibrary }: { openLibrary?: () => void }) {
  const [stack, setStack] = useState<Reading[]>([]);
  const [notes, setNotes] = useState<DocumentsListDto>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [applied, setApplied] = useState("");
  const [filter, setFilter] = useState<KnowledgeFilter>("all");
  const [revision, setRevision] = useState(0);
  const [browse, setBrowse] = useState<BrowseRead>();
  const request = useRef(createKnowledgeReadGate());
  const currentRead = useRef<BrowseRead>();
  const key = applied ? "search:" + applied : filter !== "all" ? "ledger" : "";
  const shown = browse?.key === key ? browse : undefined;
  const setRead = (next: BrowseRead) => { currentRead.current = next; setBrowse(next); };
  const trigger = useRef<HTMLButtonElement | null>(null);
  const item = stack.at(-1);

  async function readBrowse(target: string, term: string, cursor?: string) {
    const prior = currentRead.current;
    if (cursor && (!prior || prior.key !== target || prior.pending || prior.ledger?.next_cursor !== cursor)) return;
    const token = request.current.begin();
    const retained = cursor && prior?.key === target ? prior.ledger : undefined;
    setRead({ key: target, pending: true, failed: false, ledger: retained });
    try {
      if (term) {
        // The existing Core search is capped; do not describe it as a complete
        // result set, and do not introduce a second search/index or mutation.
        const found = await coreCommand<SearchDto>("search", { q: term, active_only: false });
        if (!Array.isArray(found.items) || found.items.some(row => !row.knowledge_id ||
            typeof row.head !== "string" || typeof row.status !== "string" || typeof row.active !== "boolean") ||
            new Set(found.items.map(row => row.knowledge_id)).size !== found.items.length ||
            ((found.documents ?? []).some(row => !row.document_id || !Number.isSafeInteger(row.version) || row.version < 1 ||
              !/^[0-9a-f]{64}$/.test(row.content_sha256))) ||
            new Set((found.documents ?? []).map(row => row.document_id)).size !== (found.documents ?? []).length)
          throw Error("invalid knowledge search result");
        if (request.current.current(token)) setRead({ key: target, pending: false, failed: false, search: found });
      } else {
        const page = await listKnowledgeLedger(cursor);
        const ledger = mergeKnowledgeLedger(retained, page, cursor);
        if (request.current.current(token)) setRead({ key: target, pending: false, failed: false, ledger });
      }
    } catch (error) {
      if (request.current.current(token)) setRead({ key: target, pending: false, failed: true, ledger: retained,
        retry: knowledgeRetryKind(cursor, error instanceof ApiError ? error.status : undefined) });
    }
  }
  useEffect(() => {
    if (!key) { request.current.invalidate(); currentRead.current = undefined; setBrowse(undefined); return; }
    void readBrowse(key, applied);
    return () => { request.current.invalidate(); };
  }, [key, applied, revision]);

  function clearBrowse() {
    request.current.invalidate(); currentRead.current = undefined; setBrowse(undefined);
  }
  function submitSearch() {
    clearBrowse();
    const term = query.trim();
    if (term === applied) setRevision(value => value + 1);
    else setApplied(term);
  }
  function resetSearch() {
    clearBrowse();
    setQuery(""); setApplied(""); setFilter("all");
  }
  function chooseStatus(next: KnowledgeFilter) {
    if (!applied && (next === "all" || filter === "all")) clearBrowse();
    setFilter(next);
  }
  const knowledgeRows = shown?.search?.items ?? shown?.ledger?.items ?? [];
  const visibleKnowledge = filterKnowledge(knowledgeRows, filter);
  const searchedDocuments = filter === "all" ? shown?.search?.documents ?? [] : [];
  const outcome = knowledgeBrowseOutcome({
    loading: !!key && (!shown || shown.pending), failed: !!shown?.failed, ready: !!(shown?.search || shown?.ledger),
    rowCount: visibleKnowledge.length + searchedDocuments.length,
    sourceCount: knowledgeRows.length + (shown?.search?.documents?.length ?? 0),
    bounded: !!shown?.search || !!shown?.ledger?.next_cursor, filtered: filter !== "all",
  });

  async function listNotes(cursor?: string) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const page = await coreCommand<DocumentsListDto>("documents_list", cursor ? { cursor } : {});
      const documents = cursor && notes ? [...notes.documents, ...page.documents] : page.documents;
      if ((cursor && page.next_cursor === cursor) || new Set(documents.map(row => row.document_id)).size !== documents.length
        || page.documents.some(row => !row.document_id || !Number.isSafeInteger(row.version) || row.version < 1
          || !/^[0-9a-f]{64}$/.test(row.content_sha256))) throw new Error("invalid document listing");
      setNotes({ ...page, documents });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  function readNote(row: DocumentSummaryDto | DocumentSearchDto, button: HTMLButtonElement) {
    trigger.current = button;
    setStack([{ reference: { kind: "document", document_id: row.document_id, version: row.version }, sha: row.content_sha256 }]);
  }
  function readKnowledge(id: string, button: HTMLButtonElement) {
    trigger.current = button;
    setStack([{ reference: { kind: "knowledge", knowledge_id: id } }]);
  }
  function back() { setStack(previous => previous.slice(0, -1)); }
  useLayoutEffect(() => {
    if (!item && trigger.current) {
      trigger.current.focus();
      trigger.current = null;
    }
  }, [item]);

  return <section className="learning-directory learning-knowledge" aria-label="知识阅读" onKeyDown={event => {
    if (!item || event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.key !== "Escape"
      || (event.target as HTMLElement).closest("dialog,[role=dialog],input,textarea,select,[contenteditable]")) return;
    event.stopPropagation();
    event.preventDefault();
    back();
  }}>
    <div hidden={!!item}>
      <header className="stitch-learning-card-heading">
        <h2>直接阅读</h2>
        {openLibrary && <button type="button" onClick={openLibrary}>打开资料库</button>}
      </header>
      <p>选择一个知识版本阅读。候选和历史版本保留原状态。</p>
      <form aria-label="查找知识与文档" className="stitch-learning-source-search" onSubmit={event => { event.preventDefault(); submitSearch(); }}>
        <label>关键词<input value={query} onChange={event => setQuery(event.target.value)} placeholder="查找知识、文档与笔记"/></label>
        <button type="submit">搜索</button>
        <label>知识状态<select value={filter} onChange={event => chooseStatus(event.target.value as KnowledgeFilter)}>
          {KNOWLEDGE_FILTERS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select></label>
        {(key || query) && <button type="button" onClick={resetSearch}>清除查找与筛选</button>}
      </form>
      <KnowledgeLedger hidden={!!item || !!key} onOpen={readKnowledge}/>
      {key && <section aria-label="知识查找结果">
        {applied ? <p>查找「{applied}」 · 本次搜索仅显示已读取的结果，不代表已查遍整个资料库。</p> :
          <p>按状态筛选已读取的知识版本{shown?.ledger ? " · 已读取 " + shown.ledger.items.length + " / " + shown.ledger.snapshot_count + " 项" : ""}。</p>}
        {outcome === "loading" && <p role="status">正在读取知识…</p>}
        {outcome === "failed" && <p role="alert">暂时无法读取查找结果。{shown?.ledger ? "已保留此前读回的版本。" : "没有将读取失败当成空库。"}
          <button type="button" onClick={() => {
            if (shown?.retry === "page" && shown.ledger?.next_cursor) void readBrowse(key, applied, shown.ledger.next_cursor);
            else { clearBrowse(); setRevision(value => value + 1); }
          }}>{shown?.retry === "restart" && shown.ledger ? "从第一页重新核对" : "重新核对"}</button></p>}
        {outcome === "partial-no-match" && <p role="status">{applied ? "本次返回的条目中没有匹配项，可修改关键词或状态。" : "已读取的版本没有匹配项；尚有更多版本。"}</p>}
        {outcome === "no-match" && <p role="status">已读回的全部知识版本中没有匹配当前状态的条目。</p>}
        {outcome === "empty" && <p role="status">知识账本尚无记录。</p>}
        {outcome === "results" && <p role="status">显示 {visibleKnowledge.length} 项知识{searchedDocuments.length ? "、" + searchedDocuments.length + " 项文档" : ""}。</p>}
        <ul className="stitch-learning-course-list" aria-label="匹配的知识版本">{visibleKnowledge.map(row => <li key={row.knowledge_id}>
          <button type="button" onClick={event => readKnowledge(row.knowledge_id, event.currentTarget)}>{row.head.trim() || row.knowledge_id}</button>
          <small>{describeKnowledge(row)}</small>
        </li>)}</ul>
        {searchedDocuments.length > 0 && <><h3>匹配的文档与笔记</h3><ul className="stitch-learning-course-list">{searchedDocuments.map(row => <li key={row.document_id}>
          <button type="button" onClick={event => readNote(row, event.currentTarget)}>{row.title || row.document_id}</button><small>第 {row.version} 版</small>
        </li>)}</ul></>}
        {applied && filter !== "all" && <p>知识状态只筛选知识条目；选全部状态可查看文档搜索结果。</p>}
        {applied && (shown?.search?.transform_count ?? 0) > 0 && <p>转换稿不视为已接受知识，可在资料库继续整理。</p>}
        {shown?.ledger?.next_cursor && !shown.failed && <button type="button" disabled={shown.pending} onClick={() => void readBrowse(key, applied, shown.ledger!.next_cursor!)}>读取更多知识版本</button>}
      </section>}
      {!applied && <><h3>文档与笔记</h3>
      <button type="button" disabled={busy} onClick={() => void listNotes()}>{notes ? "刷新文档与笔记" : "浏览文档与笔记"}</button>
      {busy && <p role="status">正在读取文档…</p>}
      {failed && <p role="alert">暂时无法核对文档版本。请刷新列表或在资料库查看。</p>}
      {notes && !busy && !failed && !notes.documents.length && !notes.next_cursor && <p>尚无已保存文档。</p>}
      <ul className="stitch-learning-course-list">{notes?.documents.map(row => <li key={row.document_id}>
        <button type="button" onClick={event => readNote(row, event.currentTarget)}>{row.title || row.document_id}</button>
        <small>第 {row.version} 版</small>
      </li>)}</ul>
      {notes?.next_cursor && <button type="button" disabled={busy} onClick={() => void listNotes(notes.next_cursor!)}>读取更多文档</button>}</>}
    </div>
    {item && <PinnedReferencePanel key={stack.length} reference={item.reference} expectedDocumentSha={item.sha}
      learningBack={stack.length === 1 ? "返回知识列表" : "返回上一处"} onClose={back}
      onOpenReference={reference => setStack(previous => [...previous, { reference }])}/>}
  </section>;
}

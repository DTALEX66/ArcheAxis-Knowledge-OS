import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { coreCommand, listKnowledgeLedger } from "../api/core";
import { ApiError } from "../api/client";
import type { DocumentsListDto, DocumentSummaryDto, DocumentSearchDto, KnowledgeLedgerDto, SearchDto, KnowledgeDto } from "../api/generated/core-contract";
import type { ObjectReference } from "../api/generated/research-contract";
import { PinnedReferencePanel } from "../components/PinnedReferencePanel";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { KnowledgeLedger } from "./CanonicalKnowledgeSpace";
import { readCurrentness } from "../components/KnowledgeCurrentnessNotice";
import { createFixedKnowledgeAssessment } from "../presentation/knowledgeAssessment";
import { AaosButton } from "../design-system/AaosPrimitives";
import { KNOWLEDGE_FILTERS, createKnowledgeReadGate, filterKnowledge, knowledgeBrowseOutcome, knowledgeRetryKind, mergeKnowledgeLedger, type KnowledgeFilter, describeKnowledge } from "./learningKnowledgeBrowse";

type Reading = { reference: ObjectReference; sha?: string };
type BrowseRead = { key: string; pending: boolean; failed: boolean; retry?: "page" | "restart"; search?: SearchDto; ledger?: KnowledgeLedgerDto };

/** The shelf contains identities only. Each visit, including Back, reads the
 * exact object again. A changed workspace must not retain the previous stack. */
export default function LearningKnowledge({ openLibrary, onPractice }: { openLibrary?: () => void; onPractice?: (key:string)=>void }) {
  const working = useOptionalCoreWorkingState();
  if (working && (!working.server || working.server.recovery_requires_confirmation || working.status === "blocked")) {
    return <p role="status">请先核对工作区，再读取知识。</p>;
  }
  return <Shelf key={JSON.stringify([working?.server?.workspace_id, working?.server?.restore_epoch])}
    openLibrary={openLibrary} onPractice={onPractice}/>;
}

function Shelf({ openLibrary, onPractice }: { openLibrary?: () => void; onPractice?: (key:string)=>void }) {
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
    <div hidden={!!item} data-context-surface="learning" data-context-identity={JSON.stringify([filter,revision])}>
      <header className="stitch-learning-card-heading">
        <h2>直接阅读</h2>
        {openLibrary && <button type="button" data-context-command="open" onClick={openLibrary}>打开资料库</button>}
      </header>
      <p>选择一个知识版本阅读。候选和历史版本保留原状态。</p>
      <form aria-label="查找知识与文档" className="stitch-learning-source-search" onSubmit={event => { event.preventDefault(); submitSearch(); }}>
        <label>关键词<input value={query} onChange={event => setQuery(event.target.value)} placeholder="查找知识、文档与笔记"/></label>
        <button type="submit" data-context-command="search">搜索</button>
        <label>知识状态<select value={filter} onChange={event => chooseStatus(event.target.value as KnowledgeFilter)}>
          {KNOWLEDGE_FILTERS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select></label>
        {(key || query) && <button type="button" data-context-command="filter" onClick={resetSearch}>清除查找与筛选</button>}
      </form>
      <KnowledgeLedger hidden={!!item || !!key} onOpen={readKnowledge}/>
      {key && <section aria-label="知识查找结果">
        {applied ? <p>查找「{applied}」 · 本次搜索仅显示已读取的结果，不代表已查遍整个资料库。</p> :
          <p>按状态筛选已读取的知识版本{shown?.ledger ? " · 已读取 " + shown.ledger.items.length + " / " + shown.ledger.snapshot_count + " 项" : ""}。</p>}
        {outcome === "loading" && <p role="status">正在读取知识…</p>}
        {outcome === "failed" && <p role="alert">暂时无法读取查找结果。{shown?.ledger ? "已保留此前读回的版本。" : "没有将读取失败当成空库。"}
          <button type="button" data-context-command="retry" onClick={() => {
            if (shown?.retry === "page" && shown.ledger?.next_cursor) void readBrowse(key, applied, shown.ledger.next_cursor);
            else { clearBrowse(); setRevision(value => value + 1); }
          }}>{shown?.retry === "restart" && shown.ledger ? "从第一页重新核对" : "重新核对"}</button></p>}
        {outcome === "partial-no-match" && <p role="status">{applied ? "本次返回的条目中没有匹配项，可修改关键词或状态。" : "已读取的版本没有匹配项；尚有更多版本。"}</p>}
        {outcome === "no-match" && <p role="status">已读回的全部知识版本中没有匹配当前状态的条目。</p>}
        {outcome === "empty" && <p role="status">知识账本尚无记录。</p>}
        {outcome === "results" && <p role="status">显示 {visibleKnowledge.length} 项知识{searchedDocuments.length ? "、" + searchedDocuments.length + " 项文档" : ""}。</p>}
        <ul className="stitch-learning-course-list" aria-label="匹配的知识版本">{visibleKnowledge.map(row => <li key={row.knowledge_id} data-context-surface="learning" data-context-identity={row.knowledge_id}>
          <button type="button" data-context-command="read" data-context-label="阅读此知识版本" onClick={event => readKnowledge(row.knowledge_id, event.currentTarget)}>{row.head.trim() || row.knowledge_id}</button>
          <small>{describeKnowledge(row)}</small>
        </li>)}</ul>
        {searchedDocuments.length > 0 && <><h3>匹配的文档与笔记</h3><ul className="stitch-learning-course-list">{searchedDocuments.map(row => <li key={row.document_id} data-context-surface="learning" data-context-identity={JSON.stringify([row.document_id,row.version,row.content_sha256])}>
          <button type="button" data-context-command="read" data-context-label="阅读此文档版本" onClick={event => readNote(row, event.currentTarget)}>{row.title || row.document_id}</button><small>第 {row.version} 版</small>
        </li>)}</ul></>}
        {applied && filter !== "all" && <p>知识状态只筛选知识条目；选全部状态可查看文档搜索结果。</p>}
        {applied && (shown?.search?.transform_count ?? 0) > 0 && <p>转换稿不视为已接受知识，可在资料库继续整理。</p>}
        {shown?.ledger?.next_cursor && !shown.failed && <button type="button" data-context-command="view" disabled={shown.pending} onClick={() => void readBrowse(key, applied, shown.ledger!.next_cursor!)}>读取更多知识版本</button>}
      </section>}
      {!applied && <><h3>文档与笔记</h3>
      <button type="button" data-context-command="refresh" disabled={busy} onClick={() => void listNotes()}>{notes ? "刷新文档与笔记" : "浏览文档与笔记"}</button>
      {busy && <p role="status">正在读取文档…</p>}
      {failed && <p role="alert">暂时无法核对文档版本。请刷新列表或在资料库查看。</p>}
      {notes && !busy && !failed && !notes.documents.length && !notes.next_cursor && <p>尚无已保存文档。</p>}
      <ul className="stitch-learning-course-list">{notes?.documents.map(row => <li key={row.document_id} data-context-surface="learning" data-context-identity={JSON.stringify([row.document_id,row.version,row.content_sha256])}>
        <button type="button" data-context-command="read" data-context-label="阅读此文档版本" onClick={event => readNote(row, event.currentTarget)}>{row.title || row.document_id}</button>
        <small>第 {row.version} 版</small>
      </li>)}</ul>
      {notes?.next_cursor && <button type="button" data-context-command="view" disabled={busy} onClick={() => void listNotes(notes.next_cursor!)}>读取更多文档</button>}</>}
    </div>
    {item && <PinnedReferencePanel key={stack.length} reference={item.reference} expectedDocumentSha={item.sha}
      learningBack={stack.length === 1 ? "返回知识列表" : "返回上一处"} onClose={back}
      learningKnowledgeActions={onPractice?(knowledge,view)=>knowledge.status==="accepted"&&view.status==="accepted"&&view.currentness==="current"&&view.active?
        <DirectKnowledgePractice knowledge={knowledge} onPractice={onPractice}/>:null:undefined}
      onOpenReference={reference => setStack(previous => [...previous, { reference }])}/>}
  </section>;
}

/** A reader is free to leave without any mutation. Only the explicit practice
 * action uses the same Core route as the knowledge ledger, and it does not
 * dispatch a course build, model, acceptance, review or mastery event. */
function DirectKnowledgePractice({knowledge,onPractice}:{knowledge:KnowledgeDto;onPractice:(key:string)=>void}) {
  const working=useOptionalCoreWorkingState();
  const scope=working?.server;
  const session=working?.session;
  const life=useRef(false), lock=useRef(false), itemKey=useRef<string>();
  const [busy,setBusy]=useState(false);
  const [created,setCreated]=useState<string>();
  const [message,setMessage]=useState("");
  useEffect(()=>{life.current=true;return()=>{life.current=false;};},[]);
  function current(){
    if(!life.current)return false;
    if(!working)return true;
    const latest=session?.getSnapshot()??working;
    return !!scope&&!!latest.server&&latest.server.workspace_id===scope.workspace_id&&
      latest.server.restore_epoch===scope.restore_epoch&&!latest.server.recovery_requires_confirmation&&
      latest.status!=="blocked"&&latest.status!=="recovery";
  }
  async function prepare(){
    if(lock.current||created||!current())return;
    lock.current=true;setBusy(true);setMessage("");
    let writing=false;
    try{
      const fresh=await coreCommand<KnowledgeDto>("knowledge_get",{id:knowledge.knowledge_id});
      if(!current())return;
      const proof=readCurrentness(await coreCommand("knowledge_qualification",{id:knowledge.knowledge_id}),knowledge.knowledge_id);
      if(!current())return;
      if(fresh.knowledge_id!==knowledge.knowledge_id||!fresh.version||fresh.version!==knowledge.version||
        fresh.body!==knowledge.body||fresh.status!=="accepted"||fresh.source_id!==knowledge.source_id||
        fresh.anchor_id!==knowledge.anchor_id||proof.status!=="accepted"||proof.currentness!=="current"||!proof.active){
        setMessage("此知识的有效状态或固定版本已变化，请返回核对；未建立练习。");return;
      }
      const key=itemKey.current??(itemKey.current="assessment_"+crypto.randomUUID());
      writing=true;
      if(!await createFixedKnowledgeAssessment(key,knowledge.knowledge_id,knowledge.source_id??null,knowledge.anchor_id??null,current))return;
      setCreated(key);setMessage("已建立这版知识的独立练习，尚未作答或记录掌握。");
    }catch{
      if(current())setMessage(writing?"练习创建未完整核对，原知识已保留。重试只核对同一练习，不会另建题目。":"暂时无法核对此知识的有效状态；未建立练习。");
    }finally{
      lock.current=false;
      if(current())setBusy(false);
    }
  }
  return <div className="learning-path-context" aria-label="从当前知识练习">
    {!created?<AaosButton disabled={busy} onClick={()=>void prepare()}>{busy?"正在核对…":"由此知识建立独立练习"}</AaosButton>
      :<AaosButton onClick={()=>{if(current())onPractice(created);}}>打开本次练习</AaosButton>}
    <p>可直接练习，不需要创建课程，也不调用 AI。</p>
    {message&&<p role="status">{message}</p>}
  </div>;
}

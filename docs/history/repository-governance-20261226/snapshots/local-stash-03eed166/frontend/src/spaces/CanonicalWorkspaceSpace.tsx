import { useEffect, useId, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { DocumentSummaryDto, LearningItemsDto } from "../api/generated/core-contract";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import type { ObjectReference } from "../api/generated/research-contract";
import type { SpaceId } from "./spaces";
import { LocalDocumentSearch } from "../components/LocalDocumentSearch";
import { localDateTime } from "../presentation/display";
import { workspaceReviews } from "../presentation/workspaceReview";
import { learningTitle } from "../presentation/learningTitle";
import { AaosIcon } from "../components/AaosIcon";
import { WorkbenchDocuments } from "./WorkbenchDocuments";
import type { SourceJourneyTarget } from "../presentation/sourceJourney";
import { OrbitReading } from "./OrbitReading";
import "./stitch-workbench.css";

function workbenchDate(clock:number) {
  const date = new Date(clock);
  const greetings = ["凌晨好","早上好","上午好","中午好","下午好","晚上好"];
  return <div className="tide-greeting">
    <h2>{greetings[[5,9,11,14,18,24].findIndex(hour => date.getHours()<hour)]}</h2>
    <time dateTime={date.toISOString()}>{date.getMonth()+1} 月 {date.getDate()} 日　星期{"日一二三四五六"[date.getDay()]}</time>
  </div>;
}

/** SUP-042. The local clock supplies the greeting. All tasks and materials come from Core. */
export function CanonicalWorkspaceSpace({ onNavigate, onOpenDocument, onOpenReference, onReviewItem, onReadSource, activationRevision }: {
  activationRevision?:number;
  onReadSource?: (target: SourceJourneyTarget) => boolean;
  onNavigate: (space: SpaceId) => void;
  onOpenDocument?: (id: string) => void;
  onOpenReference?: (reference: ObjectReference, expectedDocumentSha: string) => void;
  onReviewItem?: (key: string) => void;
}) {
  const searchId = useId();
  const searchTrigger = useRef<HTMLButtonElement>(null);
  const searchOptions = useRef<HTMLDivElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  const [documents, setDocuments] = useState<DocumentSummaryDto[]>([]);
  const [learning, setLearning] = useState<LearningItemsDto["items"]>([]);
  type Load = {state:"loading"|"ready"} | {state:"error"; cause:unknown};
  const [docsState,setDocsState] = useState<Load>({state:"loading"});
  const [studyState,setStudyState] = useState<Load>({state:"loading"});
  const [retry, setRetry] = useState(0);
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    let alive = true;
    setDocsState({state:"loading"});
    setStudyState({state:"loading"});
    // Reading a pinned original must never depend on an unrelated review or list query.
    coreCommand<{documents:DocumentSummaryDto[]}>("documents_list").then(docs => {
      if (!Array.isArray(docs.documents)) throw new Error("文档列表结构不兼容");
      if (alive) { setDocuments(docs.documents); setDocsState({state:"ready"}); }
    }).catch(cause => { if (alive) setDocsState({state:"error",cause}); });
    coreCommand<LearningItemsDto>("learning_items").then(items => {
      if (!Array.isArray(items.items)) throw new Error("复习列表结构不兼容");
      if (alive) { setLearning(items.items); setStudyState({state:"ready"}); }
    }).catch(cause => { if (alive) setStudyState({state:"error",cause}); });
    return () => { alive = false; };
  }, [retry,activationRevision]);
  const reviews = workspaceReviews(learning, clock);
  const ready = docsState.state === "ready" && studyState.state === "ready";
  const empty = ready && documents.length === 0 && learning.length === 0;
  useEffect(() => {
    if (searchOpen) searchOptions.current?.querySelector<HTMLInputElement>("input[type='search']")?.focus();
  }, [searchOpen]);

  const findButton = <button ref={searchTrigger} type="button" aria-label="查找文档" title="查找本地文档"
    aria-expanded={searchOpen} aria-controls={searchId} onClick={()=>setSearchOpen(open=>!open)}>
    <AaosIcon name="Search" size={16}/>{!onReadSource && "查找文档"}
  </button>;
  const findPanel = <div id={searchId} ref={searchOptions} hidden={!searchOpen} className="stitch-workbench-search"
      onKeyDown={event=>{
        if(event.key!=="Escape"||(event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)||event.defaultPrevented)return;
        event.preventDefault();
        event.stopPropagation();
        setSearchOpen(false);
        searchTrigger.current?.focus();
      }}><LocalDocumentSearch
      onOpenDocument={onOpenDocument}
      onOpenResult={onOpenReference && (row => onOpenReference(
        { kind: "document", document_id: row.document_id, version: row.version }, row.content_sha256
      ))}
    /></div>;
  return <section className="stitch-workbench orbit-workbench" aria-label="今日工作台内容">
    <header className="stitch-workbench-summary" role="group" aria-label="工作台概览">
      {onReadSource ? workbenchDate(clock) : <div className="stitch-workbench-topic"><h2>工作台</h2><p>继续阅读，或处理待复习的内容。</p></div>}
      <div className="stitch-workbench-actions" aria-label="工作台快捷操作">
        <button type="button" className="orbit-import" onClick={() => onNavigate("intake")}><AaosIcon name="ImportDocument" size={16}/>导入资料</button>
        {!onReadSource && <><button type="button" aria-label="新建笔记与阅读" onClick={() => onNavigate("library")}><AaosIcon name="Write" size={16}/>新建笔记</button>
        <button type="button" onClick={()=>onNavigate("settings")}>全部能力与规划</button>
        {findButton}</>}
      </div>
    </header>
    {!onReadSource && findPanel}
    {(docsState.state === "error" || studyState.state === "error") &&
      <div className="stitch-workbench-status">
        {docsState.state === "error" && <div role="alert">文档列表读取失败。 <RawReceiptButton label="读取文档列表" payload={docsState.cause}/></div>}
        {studyState.state === "error" && <div role="alert">复习队列读取失败。 <RawReceiptButton label="读取复习队列" payload={studyState.cause}/></div>}
        <button type="button" onClick={() => setRetry(value => value + 1)}>重新读取工作区</button>
      </div>}
    {!onReadSource && (docsState.state === "loading" || studyState.state === "loading") && <p role="status">正在读取本地工作区…</p>}
    {onReadSource && <OrbitReading documents={docsState.state === "ready" ? documents : []}
      documentsReady={docsState.state === "ready"} onOpenDocument={onOpenDocument} onReference={onOpenReference}
      findButton={findButton} findPanel={findPanel} onRead={onReadSource} onNavigate={onNavigate} activationRevision={activationRevision}/>}
    {(docsState.state==="ready"||studyState.state==="ready") && !empty ? <div className="stitch-workbench-grid">
      {docsState.state==="ready"&&(!onReadSource||documents.length>0)&&<WorkbenchDocuments documents={documents} onOpen={onOpenDocument} onLibrary={() => onNavigate("library")} />}

      {studyState.state==="ready"&&<section className="stitch-workbench-card" data-section="review" tabIndex={-1} aria-labelledby="stitch-workbench-reviews">
        <header><h2 id="stitch-workbench-reviews"><AaosIcon name="Review" size={17}/>到期复习</h2></header>
        <p className="stitch-workbench-caption">{reviews.due.length} 个已到期 · {reviews.unscheduled} 个未安排 · {reviews.unverified} 个日期待核实</p>
        <div className="stitch-workbench-card-content">
          {reviews.due.length ? <ul className="stitch-workbench-objects">{reviews.due.slice(0, 8).map(item => <li key={item.item_key}>
            <button type="button" data-learning-item-key={item.item_key} disabled={!onReviewItem} onClick={() => onReviewItem?.(item.item_key)}><span>{learningTitle(item.display_title)}</span><AaosIcon name="Review" size={15}/></button>
            <small>到期 {localDateTime(item.next_review)}</small>
          </li>)}</ul> : <p className="stitch-workbench-empty">{learning.length ? "当前没有已核实的到期复习。" : "还没有学习条目。可以从一份资料开始学习。"}</p>}
        </div>
        <footer>{reviews.due.length > 8 ? <span>先显示最早到期的 8 个。</span> : null}<button type="button" onClick={() => onNavigate("learning")}>查看全部学习条目 →</button></footer>
      </section>}
    </div> : null}
  </section>;
}

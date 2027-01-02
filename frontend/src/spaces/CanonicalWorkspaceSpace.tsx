import { useEffect, useId, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { DocumentsListDto, DocumentSummaryDto, LearningItemsDto } from "../api/generated/core-contract";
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
import { Button, PageHeader, SecondaryRail, Toolbar } from '../design-system/shell';
import { LayoutDashboard } from 'lucide-react';
import { OrbitReading, WORKBENCH_ENTRIES } from "./OrbitReading";
import {GlassSurface} from '../design-system/GlassSurface';
import "./stitch-workbench.css";

/** The greeting is a line of support text, not the page title. Every page
   names itself once, in the same place and at the same size. */
function workbenchGreeting(clock:number) {
  const date = new Date(clock);
  const greetings = ["凌晨好","早上好","上午好","中午好","下午好","晚上好"];
  const greeting = greetings[[5,9,11,14,18,24].findIndex(hour => date.getHours()<hour)];
  return <>{greeting} · <time dateTime={date.toISOString()}>{date.getMonth()+1} 月 {date.getDate()} 日　星期{"日一二三四五六"[date.getDay()]}</time></>;
}

/** SUP-042. The local clock supplies the greeting. All tasks and materials come from Core. */
export function CanonicalWorkspaceSpace({ onNavigate, onOpenDocument, onOpenListedDocument, onOpenReference, onReviewItem, onReadSource, activationRevision }: {
  activationRevision?:number;
  onReadSource?: (target: SourceJourneyTarget) => boolean;
  onNavigate: (space: SpaceId) => void;
  onOpenDocument?: (id: string) => void;
  onOpenListedDocument?: (row: DocumentSummaryDto) => void;
  onOpenReference?: (reference: ObjectReference, expectedDocumentSha: string) => void;
  onReviewItem?: (key: string) => void;
}) {
  const searchId = useId();
  const desk = useRef<HTMLElement>(null);
  const searchTrigger = useRef<HTMLButtonElement|null>(null);
  const searchOptions = useRef<HTMLDivElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  const [documents, setDocuments] = useState<DocumentSummaryDto[]>([]);
  const [documentCount,setDocumentCount]=useState<number>();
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
    coreCommand<DocumentsListDto>("documents_list").then(docs => {
      if (!Array.isArray(docs.documents)) throw new Error("文档列表结构不兼容");
      if (!alive)return;
      const count=docs.snapshot_count;
      // A finite first page is never evidence that the snapshot ended.
      // Older sources without a total can still show their loaded window.
      const known=Number.isSafeInteger(count) && count>=docs.documents.length &&
        (count>docs.documents.length)===Boolean(docs.next_cursor);
      setDocumentCount(known?count:docs.next_cursor?undefined:docs.documents.length);
      setDocuments(docs.documents);
      setDocsState({state:"ready"});
    }).catch(cause => { if (alive) setDocsState({state:"error",cause}); });
    coreCommand<LearningItemsDto>("learning_items").then(items => {
      if (!Array.isArray(items.items)) throw new Error("复习列表结构不兼容");
      if (alive) { setLearning(items.items); setStudyState({state:"ready"}); }
    }).catch(cause => { if (alive) setStudyState({state:"error",cause}); });
    return () => { alive = false; };
  }, [retry,activationRevision]);
  const reviews = workspaceReviews(learning, clock);
  const reviewPreview = onReadSource ? reviews.due.length : 8;
  const ready = docsState.state === "ready" && studyState.state === "ready";
  const empty = ready && documents.length === 0 && learning.length === 0;
  useEffect(() => {
    if (searchOpen) searchOptions.current?.querySelector<HTMLInputElement>("input[type='search']")?.focus();
  }, [searchOpen]);

  const findButton = <button type="button" aria-label="查找文档" title="查找本地文档"
    aria-expanded={searchOpen} aria-controls={searchId} onClick={event=>{searchTrigger.current=event.currentTarget;setSearchOpen(open=>!open);}}>
    <AaosIcon name="Search" size={16}/>查找文档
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
  const workbenchActions = <Toolbar label="工作台快捷操作" className="stitch-workbench-actions">
        <Button variant="primary" className="orbit-import" onClick={() => onNavigate("intake")}><AaosIcon name="ImportDocument" size={16}/>导入资料</Button>
        {!onReadSource && <><Button variant="secondary" aria-label="新建笔记与阅读" onClick={() => onNavigate("library")}><AaosIcon name="Write" size={16}/>新建笔记</Button>
        <Button variant="secondary" onClick={()=>onNavigate("settings")}>全部能力与规划</Button>
        {findButton}</>}
      </Toolbar>;
  // The workbench agenda follows its learning read independently of the document directory.
  const queue = (onReadSource ? studyState.state==="ready" : (docsState.state==="ready"||studyState.state==="ready") && !empty) ? <div className="stitch-workbench-grid">
      {studyState.state==="ready" && (onReadSource && !learning.length ?
        <p className="orbit-empty-note">今天暂无待办。</p> :
        <section className="stitch-workbench-card" data-section="review" tabIndex={-1} aria-labelledby="stitch-workbench-reviews">
        <header><h2 id="stitch-workbench-reviews"><AaosIcon name="Review" size={17}/>到期复习</h2></header>
        <p className="stitch-workbench-caption">{reviews.due.length} 个已到期 · {reviews.unscheduled} 个未安排 · {reviews.unverified} 个日期待核实</p>
        <div className="stitch-workbench-card-content">
          {reviews.due.length ? <ul className="stitch-workbench-objects">{reviews.due.slice(0, reviewPreview).map(item => <li key={item.item_key} data-context-surface="due-review" data-context-identity={item.item_key}>
            <button type="button" data-learning-item-key={item.item_key} data-context-command="review" data-context-label="打开到期复习" data-context-reason="复习入口尚未就绪" disabled={!onReviewItem} onClick={() => onReviewItem?.(item.item_key)}><i className="workbench-review-icon" aria-hidden="true"><AaosIcon name="Review" size={18}/></i><span data-context-copy={item.display_title?"复制学习标题":undefined}>{learningTitle(item.display_title)}</span></button>
            <small>到期 {localDateTime(item.next_review)}</small>
          </li>)}</ul> : <p className="stitch-workbench-empty">{learning.length ? "当前没有已核实的到期复习。" : "还没有学习条目。可以从一份资料开始学习。"}</p>}
        </div>
        <footer>{reviews.due.length > reviewPreview ? <span>先显示最早到期的 {reviewPreview} 个。</span> : null}<button type="button" data-context-command="open" data-context-label="查看全部学习条目" onClick={() => onNavigate("learning")}>查看全部学习条目 →</button></footer>
      </section>)}
      {!onReadSource&&docsState.state==="ready"&&<WorkbenchDocuments documents={documents} onOpen={onOpenDocument} onOpenListedDocument={onOpenListedDocument} onLibrary={() => onNavigate("library")} />}
    </div> : null;
  const documentDirectory = onReadSource&&docsState.state==="ready"&&documents.length>0
    ? <details className="workbench-secondary-list"><summary>{documentCount===undefined?"已加载文档":"已保存文档"} · {documentCount??documents.length} 篇</summary><WorkbenchDocuments documents={documents} previewCount={3} onOpen={onOpenDocument} onOpenListedDocument={onOpenListedDocument} onLibrary={() => onNavigate("library")} /></details>
    : undefined;
  const agenda = <GlassSurface as="aside" material="pane" lens={false} className="tide-workbench-next" data-context-surface="workbench-agenda" data-workbench-pane="plan" aria-label="今天接着做" tabIndex={0}>
      <h3>今日安排与待办</h3>
      <div className="workbench-pane-scroll" role="region" aria-label="待办与复习" tabIndex={0}>
        {studyState.state==="error" && <div className="home-list-error" role="alert">复习队列读取失败。
          <button type="button" data-context-command="retry" data-context-label="重试读取复习队列" onClick={()=>setRetry(n=>n+1)}>重试</button>
          <RawReceiptButton label="读取复习队列" payload={studyState.cause}/>
        </div>}
        {queue ?? (studyState.state!=="error" && <p className="orbit-empty-note">{studyState.state==="loading"?"正在读取工作区安排…":"今天暂无待办。"}</p>)}
      </div>
    </GlassSurface>;
  return <section ref={desk} className="stitch-workbench orbit-workbench" aria-label="今日工作台内容" data-tide-desk={!!onReadSource || undefined} data-workbench-replica={!!onReadSource || undefined}>
    {onReadSource && <SecondaryRail className="desk-rail" title="工作台" label="工作台常用入口"
      items={[
        {key:"overview", label:"今日概览", icon:LayoutDashboard, current:true,
          onSelect:()=>desk.current?.querySelector<HTMLElement>('.orbit-next')?.focus()},
        ...WORKBENCH_ENTRIES.map(([label,id,Icon])=>({key:id,label,icon:Icon,onSelect:()=>onNavigate(id)})),
      ]}/>}
    {!onReadSource && <header className="stitch-workbench-summary" role="group" aria-label="工作台概览"><PageHeader title="今日工作台" description={workbenchGreeting(clock)} actions={workbenchActions} /></header>}
    {!onReadSource && findPanel}
    {!onReadSource && (docsState.state === "error" || studyState.state === "error") &&
      <div className="stitch-workbench-status">
        {docsState.state==="error"&&<div role="alert"><span>文档列表读取失败。</span><RawReceiptButton label="读取文档列表" payload={docsState.cause}/></div>}
        {studyState.state==="error"&&<div role="alert"><span>复习队列读取失败。</span><RawReceiptButton label="读取复习队列" payload={studyState.cause}/></div>}
        <button type="button" onClick={() => setRetry(value => value + 1)}>重新读取工作区</button>
      </div>}
    {!onReadSource && (docsState.state === "loading" || studyState.state === "loading") && <p role="status">正在读取本地工作区…</p>}
    {onReadSource && <div className="tide-reading-column"><OrbitReading documents={docsState.state === "ready" ? documents : []}
      documentsReady={docsState.state === "ready"} workspaceReadFailed={docsState.state==="error"} onReload={()=>setRetry(n=>n+1)} onOpenDocument={onOpenDocument} onReference={onOpenReference}
      homeLayout greeting={<div className="sideglass-home-greeting"><span data-aaos-wall-readable="muted">{workbenchGreeting(clock)}</span></div>} agenda={agenda} documentDirectory={documentDirectory} documentError={docsState.state==="error" && <RawReceiptButton label="读取文档列表" payload={docsState.cause}/>}
      onRead={onReadSource} onNavigate={onNavigate} activationRevision={activationRevision}/></div>}
    {!onReadSource && queue}
  </section>;
}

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
import { Button, PageHeader, SecondaryRail, Toolbar } from '../design-system/shell';
import { ArrowUpRight, LayoutDashboard } from 'lucide-react';
import { OrbitReading, WORKBENCH_ENTRIES } from "./OrbitReading";
import {GlassSurface} from '../design-system/GlassSurface';
import {OpticalLayer} from '../design-system/OpticalLayer';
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
export function CanonicalWorkspaceSpace({ onNavigate, onOpenDocument, onOpenReference, onReviewItem, onReadSource, activationRevision }: {
  activationRevision?:number;
  onReadSource?: (target: SourceJourneyTarget) => boolean;
  onNavigate: (space: SpaceId) => void;
  onOpenDocument?: (id: string) => void;
  onOpenReference?: (reference: ObjectReference, expectedDocumentSha: string) => void;
  onReviewItem?: (key: string) => void;
}) {
  const searchId = useId();
  const desk = useRef<HTMLElement>(null);
  const searchTrigger = useRef<HTMLButtonElement|null>(null);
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
  const reviewPreview = onReadSource ? 2 : 8;
  const ready = docsState.state === "ready" && studyState.state === "ready";
  const empty = ready && documents.length === 0 && learning.length === 0;
  useEffect(() => {
    if (searchOpen) searchOptions.current?.querySelector<HTMLInputElement>("input[type='search']")?.focus();
  }, [searchOpen]);

  const findButton = <button type="button" aria-label={onReadSource?"搜索本地知识与资料":"查找文档"} title="查找本地文档"
    aria-expanded={searchOpen} aria-controls={searchId} onClick={event=>{searchTrigger.current=event.currentTarget;setSearchOpen(open=>!open);}}>
    {onReadSource?<OpticalLayer role="segments"/>:null}<AaosIcon name="Search" size={16}/>{onReadSource ? <><span className="sideglass-intent-label">搜索本地知识与资料</span><span className="sideglass-intent-arrow" aria-hidden="true"><ArrowUpRight size={21}/></span></> : "查找文档"}
  </button>;
  const recentFindButton = <button type="button" aria-label="查找文档" title="查找本地文档"
    aria-expanded={searchOpen} aria-controls={searchId} onClick={event=>{searchTrigger.current=event.currentTarget;setSearchOpen(open=>!open);}}>
    <AaosIcon name="Search" size={16}/>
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
  const queue = (docsState.state==="ready"||studyState.state==="ready") && !empty ? <div className="stitch-workbench-grid">
      {studyState.state==="ready"&&<section className="stitch-workbench-card" data-section="review" tabIndex={-1} aria-labelledby="stitch-workbench-reviews">
        <header><h2 id="stitch-workbench-reviews"><AaosIcon name="Review" size={17}/>到期复习</h2></header>
        <p className="stitch-workbench-caption">{reviews.due.length} 个已到期 · {reviews.unscheduled} 个未安排 · {reviews.unverified} 个日期待核实</p>
        <div className="stitch-workbench-card-content">
          {reviews.due.length ? <ul className="stitch-workbench-objects">{reviews.due.slice(0, reviewPreview).map(item => <li key={item.item_key}>
            <button type="button" data-learning-item-key={item.item_key} disabled={!onReviewItem} onClick={() => onReviewItem?.(item.item_key)}><i className="workbench-review-icon" aria-hidden="true"><AaosIcon name="Review" size={18}/></i><span>{learningTitle(item.display_title)}</span></button>
            <small>到期 {localDateTime(item.next_review)}</small>
          </li>)}</ul> : <p className="stitch-workbench-empty">{learning.length ? "当前没有已核实的到期复习。" : "还没有学习条目。可以从一份资料开始学习。"}</p>}
        </div>
        <footer>{reviews.due.length > reviewPreview ? <span>先显示最早到期的 {reviewPreview} 个。</span> : null}<button type="button" onClick={() => onNavigate("learning")}>查看全部学习条目 →</button></footer>
      </section>}
      {docsState.state==="ready"&&(!onReadSource||documents.length>0)&&(onReadSource
        ? <details className="workbench-secondary-list"><summary>继续阅读与编辑 · {documents.length} 篇</summary><WorkbenchDocuments documents={documents} previewCount={3} onOpen={onOpenDocument} onLibrary={() => onNavigate("library")} /></details>
        : <WorkbenchDocuments documents={documents} onOpen={onOpenDocument} onLibrary={() => onNavigate("library")} />)}
    </div> : null;
  return <section ref={desk} className="stitch-workbench orbit-workbench" aria-label="今日工作台内容" data-tide-desk={!!onReadSource || undefined}>
    {onReadSource && <SecondaryRail className="desk-rail" title="工作台" label="工作台常用入口"
      items={[
        {key:"overview", label:"今日概览", icon:LayoutDashboard, current:true,
          onSelect:()=>desk.current?.querySelector<HTMLElement>('.orbit-next')?.focus()},
        ...WORKBENCH_ENTRIES.map(([label,id,Icon])=>({key:id,label,icon:Icon,onSelect:()=>onNavigate(id)})),
      ]}/>}
    <header className="stitch-workbench-summary" role="group" aria-label="工作台概览">
      {onReadSource?<div className="sideglass-home-greeting"><span>{workbenchGreeting(clock)}</span></div>:<PageHeader title="今日工作台" description={workbenchGreeting(clock)} actions={workbenchActions} />}
    </header>
    {onReadSource ? <section className="sideglass-intent" aria-label="本地知识检索">
      <h3>今天想探索什么？</h3>
      {findButton}
      {findPanel}
      <div className="sideglass-home-shortcuts" aria-label="工作台快捷任务">
        <button type="button" onClick={()=>onNavigate("intake")}><AaosIcon name="ImportDocument" size={17}/>导入资料</button>
        <button type="button" onClick={()=>onNavigate("library")}><AaosIcon name="Write" size={17}/>知识笔记</button>
        <button type="button" onClick={()=>onNavigate("learning")}><AaosIcon name="Review" size={17}/>继续学习</button>
      </div>
      {searchOpen && <p>仅搜索已保存资料的标题和正文。</p>}
    </section> : findPanel}
    {(docsState.state === "error" || studyState.state === "error") &&
      <div className="stitch-workbench-status">
        <div className="sideglass-read-errors">
          {docsState.state==="error"&&<div role="alert"><span>文档列表读取失败。</span><RawReceiptButton label="读取文档列表" payload={docsState.cause}/></div>}
          {studyState.state==="error"&&<div role="alert"><span>复习队列读取失败。</span><RawReceiptButton label="读取复习队列" payload={studyState.cause}/></div>}
        </div>
        <button type="button" onClick={() => setRetry(value => value + 1)}>重新读取工作区</button>
      </div>}
    {!onReadSource && (docsState.state === "loading" || studyState.state === "loading") && <p role="status">正在读取本地工作区…</p>}
    {onReadSource && <div className="tide-reading-column"><OrbitReading documents={docsState.state === "ready" ? documents : []}
      documentsReady={docsState.state === "ready"} workspaceReadFailed={docsState.state==="error"&&studyState.state==="error"} onOpenDocument={onOpenDocument} onReference={onOpenReference}
      homeLayout findButton={recentFindButton} onRead={onReadSource} onNavigate={onNavigate} activationRevision={activationRevision}/></div>}
    {onReadSource ? <GlassSurface as="aside" material="pane" lens={false} className="tide-workbench-next" data-workbench-pane="plan" aria-label="今天接着做" tabIndex={0}>
      <h3>今日安排与待办</h3>
      <div className="workbench-pane-scroll" role="region" aria-label="待办与可续读文档" tabIndex={0}>{queue ?? <p className="orbit-empty-note">{docsState.state==="error"||studyState.state==="error"?"工作区读取未完成，无法确认今日安排。请重新读取。":!ready?"正在读取工作区安排…":"当前没有待复习或待处理的内容。导入资料后，这里会显示可继续的工作。"}</p>}</div>
    </GlassSurface> : queue}
  </section>;
}

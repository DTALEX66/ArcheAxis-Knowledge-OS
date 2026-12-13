import { useEffect, useId, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { DocumentSummaryDto, LearningItemsDto } from "../api/generated/core-contract";
import { coreFailureReason } from "../presentation/labels";
import type { ObjectReference } from "../api/generated/research-contract";
import type { SpaceId } from "./spaces";
import { LocalDocumentSearch } from "../components/LocalDocumentSearch";
import { workspaceReviews } from "../presentation/workspaceReview";
import { learningTitle } from "../presentation/learningTitle";
import { AaosIcon } from "../components/AaosIcon";
import { WorkbenchDocuments } from "./WorkbenchDocuments";
import "./stitch-workbench.css";

/** Stitch workbench presentation; existing Core readbacks remain the only source. */
export function CanonicalWorkspaceSpace({ onNavigate, onOpenDocument, onOpenReference, onReviewItem }: {
  onNavigate: (space: SpaceId) => void;
  onOpenDocument?: (id: string) => void;
  onOpenReference?: (reference: ObjectReference, expectedDocumentSha: string) => void;
  onReviewItem?: (key: string) => void;
}) {
  const searchId = useId();
  const searchOptions = useRef<HTMLDivElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [documents, setDocuments] = useState<DocumentSummaryDto[]>([]);
  const [learning, setLearning] = useState<LearningItemsDto["items"]>([]);
  const [state, setState] = useState("正在读取本地工作区…");
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    let alive = true;
    setState("正在读取本地工作区…"); setFailed(false);
    Promise.all([
      coreCommand<{ documents: DocumentSummaryDto[] }>("documents_list"),
      coreCommand<LearningItemsDto>("learning_items"),
    ]).then(([docs, items]) => {
      if (!Array.isArray(docs.documents) || !Array.isArray(items.items)) throw new Error("工作区内容结构不兼容");
      if (alive) { setDocuments(docs.documents); setLearning(items.items); setState(""); }
    }).catch(error => {
      if (alive) { setState(coreFailureReason(error) ?? "本地工作区暂时无法读取，请重试。"); setFailed(true); }
    });
    return () => { alive = false; };
  }, [retry]);
  const reviews = workspaceReviews(learning, clock);
  const ready = !failed && !state;
  const empty = ready && documents.length === 0 && learning.length === 0;
  useEffect(() => {
    if (searchOpen) searchOptions.current?.querySelector<HTMLInputElement>("input[type='search']")?.focus();
  }, [searchOpen]);

  return <section className="stitch-workbench" aria-label="今日工作台内容">
    <header className="stitch-workbench-summary" role="group" aria-label="工作台概览">
      <div className="stitch-workbench-topic">
        <h2>{empty ? "从第一份资料开始" : "今日工作台"}</h2>
        <p>{empty ? "导入资料，或先记下一个想法。" : "继续阅读已保存文档，处理已到期的复习。"}</p>
      </div>
      <div className="stitch-workbench-actions" aria-label="工作台快捷操作">
          <button type="button" className="stitch-workbench-primary" onClick={() => onNavigate("intake")}><AaosIcon name="ImportDocument" size={16}/>{empty ? "导入第一份资料" : "导入资料"}</button>
          <button type="button" aria-label="新建笔记与阅读" onClick={() => onNavigate("library")}><AaosIcon name="Write" size={16}/>新建笔记</button>
          <button type="button" aria-expanded={searchOpen} aria-controls={searchId} onClick={() => setSearchOpen(open => !open)}><AaosIcon name="Search" size={16}/>查找文档</button>
          <button type="button" aria-label="打开学习空间" onClick={() => onNavigate("learning")}><AaosIcon name="Review" size={16}/>学习</button>

      </div>
    </header>

    <div id={searchId} ref={searchOptions} hidden={!searchOpen} className="stitch-workbench-search"><LocalDocumentSearch
      onOpenDocument={onOpenDocument}
      onOpenResult={onOpenReference && (row => onOpenReference(
        { kind: "document", document_id: row.document_id, version: row.version }, row.content_sha256
      ))}
    /></div>
    {state ? <div className="stitch-workbench-status"><p role={failed ? "alert" : "status"}>{state}</p>{failed ? <button type="button" onClick={() => setRetry(value => value + 1)}>重新读取工作区</button> : null}</div> : null}
    {empty ? <p className="stitch-workbench-empty">导入后可直接阅读、摘录原文，也能用同一份材料开始练习。</p> : null}

    {ready && !empty ? <div className="stitch-workbench-grid">
      <WorkbenchDocuments documents={documents} onOpen={onOpenDocument} onLibrary={() => onNavigate("library")} />

      <section className="stitch-workbench-card" data-section="review" tabIndex={-1} aria-labelledby="stitch-workbench-reviews">
        <header><h2 id="stitch-workbench-reviews"><AaosIcon name="Review" size={17}/>到期复习</h2></header>
        <p className="stitch-workbench-caption">{reviews.due.length} 个已到期 · {reviews.unscheduled} 个未安排 · {reviews.unverified} 个日期待核实</p>
        <div className="stitch-workbench-card-content">
          {reviews.due.length ? <ul className="stitch-workbench-objects">{reviews.due.slice(0, 8).map(item => <li key={item.item_key}>
            <button type="button" data-learning-item-key={item.item_key} disabled={!onReviewItem} onClick={() => onReviewItem?.(item.item_key)}><span>{learningTitle(item.display_title)}</span><AaosIcon name="Review" size={15}/></button>
            <small>到期 {item.next_review}（UTC）</small>
          </li>)}</ul> : <p className="stitch-workbench-empty">{learning.length ? "当前没有已核实的到期复习。" : "还没有学习条目。可以从一份资料开始学习。"}</p>}
        </div>
        <footer>{reviews.due.length > 8 ? <span>先显示最早到期的 8 个。</span> : null}<button type="button" onClick={() => onNavigate("learning")}>查看全部学习条目 →</button></footer>
      </section>
    </div> : null}
  </section>;
}

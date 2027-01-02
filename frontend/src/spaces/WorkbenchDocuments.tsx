import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { useEffect, useRef, useState } from "react";
import type { DocumentSummaryDto } from "../api/generated/core-contract";
import { AaosIcon } from "../components/AaosIcon";

const views = [["all", "全部"], ["linked", "关联原件"], ["notes", "独立文档"]] as const;
type View = typeof views[number][0];
const pageSize = 8;

/** A view over the loaded snapshot. Only the original Core IDs can open a document. */
export function WorkbenchDocuments({ documents, onOpen, onOpenListedDocument, onLibrary, previewCount = pageSize }: {
  documents: readonly DocumentSummaryDto[];
  previewCount?: number;
  onOpen?: (id: string) => void;
  onOpenListedDocument?: (row: DocumentSummaryDto) => void;
  onLibrary: () => void;
}) {
  const [view, setView] = useState<View>("all");
  const [limit, setLimit] = useState(previewCount);
  const list = useRef<HTMLUListElement>(null);
  const firstAdded = useRef<number>();
  useEffect(() => {
    if (firstAdded.current === undefined) return;
    list.current?.children[firstAdded.current]?.querySelector("button")?.focus();
    firstAdded.current = undefined;
  }, [limit]);
  const rows = view === "all" ? documents : documents.filter(doc => Boolean(doc.source_id) === (view === "linked"));
  return <section className="stitch-workbench-card" data-section="documents" data-context-surface="saved-documents" tabIndex={-1} aria-labelledby="stitch-workbench-documents">
    <header>
      <h2 id="stitch-workbench-documents">继续阅读与编辑</h2>
      <button type="button" data-context-command="open" data-context-label="查看全部资料" onClick={onLibrary}>全部资料 →</button>
    </header>
    {documents.length > 0 && <div role="group" aria-label="筛选工作台已加载文档" className="workbench-views">
      {views.map(([id, label]) => <button key={id} type="button" data-context-command={view===id?undefined:"filter"} aria-pressed={view === id}
        onClick={() => { setView(id); setLimit(previewCount); }}>{label}</button>)}
      <small role="status">已加载 {documents.length} 篇 · 匹配 {rows.length} 篇</small>
    </div>}
    {rows.length ? <ul ref={list} className="stitch-workbench-objects">{rows.slice(0, limit).map(doc =>
      <li key={doc.document_id} data-context-surface="saved-document" data-context-identity={JSON.stringify([doc.document_id,doc.version,doc.content_sha256])}>
        <button type="button" data-context-command="open" data-context-label={onOpenListedDocument?"打开文档 V"+doc.version:"打开当前文档"} disabled={!onOpenListedDocument && !onOpen} onClick={() => onOpenListedDocument ? onOpenListedDocument(doc) : onOpen?.(doc.document_id)}
          aria-label={[documentDisplayTitle(doc.title), doc.source_id ? "关联原件" : "独立文档", "第 " + doc.version + " 版"].join(" ")}>
          <AaosIcon name={doc.source_id ? "Evidence" : "Source"} size={18}/>
          <span data-context-copy={doc.title?"复制标题":undefined}>{documentDisplayTitle(doc.title)}</span>
          <small>{doc.source_id ? "关联原件" : "独立文档"}</small>
          <small>第 {doc.version} 版</small>
        </button>
      </li>)}</ul> : <p className="stitch-workbench-empty">
        {documents.length ? "已加载的文档中没有匹配项。" : "还没有已保存文档，可从新建笔记开始。"}
      </p>}
    {rows.length > limit && <footer><button type="button" onClick={() => { firstAdded.current = limit; setLimit(value => value + pageSize); }}>显示更多文档</button></footer>}
  </section>;
}

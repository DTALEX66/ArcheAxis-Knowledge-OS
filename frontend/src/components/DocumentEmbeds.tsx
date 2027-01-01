import { useEffect, useRef, useState } from "react";
import { assertCoreDto, type DocumentRelationsDto, type ObjectReferenceDto, type RelationDto } from "../api/generated/core-contract";
import { PinnedReferencePanel } from "./PinnedReferencePanel";

const PAGE_SIZE = 3;
const SIYUAN_CLI_ARCHIVE = "archeaxis.siyuan-cli-markdown-archive/v1";

export function isSiyuanCliArchiveEditor(editor: unknown): boolean {
  const value = (editor as {attrs?:{siyuan_cli_archive?:{schema?:unknown}}} | null)?.attrs?.siyuan_cli_archive;
  return value?.schema === SIYUAN_CLI_ARCHIVE;
}

function embedTitle(relation: RelationDto): string {
  // This only shortens a known importer display label. Targets and permissions
  // always come from the validated typed reference, never this text.
  const imported = /^ingest_[a-f0-9]{64}$/.test(relation.id)
    ? /^Original CAS [a-f0-9]{64} · embed: (.+)$/s.exec(relation.label) : null;
  return imported ? `嵌入：${imported[1].replace(/ \(human-selected block\)(?= \| |$)/g, "（已选定块）")}` : relation.label;
}

function EmbedPage({ relations, headingSections, onOpenReference }: { relations: RelationDto[]; headingSections: Set<string>; onOpenReference?: (reference: ObjectReferenceDto) => void }) {
  const [page, setPage] = useState(0);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const cards = useRef(new Map<string, HTMLElement>());
  const visible = relations.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const focusNext = useRef(false);
  useEffect(() => {
    if (focusNext.current) cards.current.get(relations[page * PAGE_SIZE]?.id)?.focus();
    focusNext.current = false;
  }, [page, relations]);
  function turnPage(value: number) {
    focusNext.current = true;
    setPage(value);
  }
  return <section className="ui-document-embeds" aria-label="文档嵌入内容">
    <h3>已绑定的嵌入内容</h3>
    <p>以下内容只读。目标更新后，这里仍显示引用时的版本。</p>
    <p aria-live="polite">第 {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, relations.length)} 项，共 {relations.length} 项</p>
    {visible.map(relation => <article key={relation.id} className="ui-document-embed" tabIndex={-1} ref={node => { if (node) cards.current.set(relation.id, node); else cards.current.delete(relation.id); }}>
      <header><h4>{embedTitle(relation)}</h4>{onOpenReference && <button type="button" onClick={() => onOpenReference(relation.target)}>打开固定引用</button>}</header>
      {embedTitle(relation) !== relation.label && <details>
        <summary>原始关系说明</summary>
        <p>
          {relation.target.kind === "document" && relation.target.block_id &&
            / \(human-selected block\)(?= \| |$)/.test(relation.label) &&
            <span>旧版标签表示此处是固定块引用。导入器也会建立这种绑定。{" "}</span>}
          <span>{relation.label}</span>
        </p>
      </details>}
      {collapsed.has(relation.id)
        ? <button type="button" onClick={() => {
            setCollapsed(previous => { const next = new Set(previous); next.delete(relation.id); return next; });
            cards.current.get(relation.id)?.focus();
          }}>展开嵌入 {embedTitle(relation)}</button>
        : <PinnedReferencePanel embedded headingSection={headingSections.has(relation.id)} reference={relation.target} onOpenReference={onOpenReference} onClose={() => { setCollapsed(previous => new Set(previous).add(relation.id)); cards.current.get(relation.id)?.focus(); }}/>}
    </article>)}
    {relations.length > PAGE_SIZE && <nav aria-label="嵌入分页">
      <button type="button" disabled={page === 0} onClick={() => turnPage(page - 1)}>上一组嵌入</button>
      <button type="button" disabled={(page + 1) * PAGE_SIZE >= relations.length} onClick={() => turnPage(page + 1)}>下一组嵌入</button>
    </nav>}
  </section>;
}

/** Consume the saved relation envelope, never derive a second graph from labels or
 * edited Markdown. Target readers do not mount this component recursively. */
export function DocumentEmbeds({ editor, onOpenReference }: { editor: unknown; onOpenReference?: (reference: ObjectReferenceDto) => void }) {
  const attrs = (editor as { attrs?: { archeaxis_relations?: unknown; archeaxis_obsidian_heading_sections?: unknown } } | null)?.attrs;
  const metadata = attrs?.archeaxis_relations;
  if (metadata === undefined) return null;
  let relations: RelationDto[];
  let archiveAttachments: RelationDto[] = [];
  try {
    const envelope = assertCoreDto<DocumentRelationsDto>("DocumentRelationsDto", metadata);
    if (envelope.relations.length > 256 || new Set(envelope.relations.map(item => item.id)).size !== envelope.relations.length) throw new Error("relation budget or duplicate identity");
    relations = envelope.relations.filter(relation => relation.presentation === "embed");
    if (isSiyuanCliArchiveEditor(editor)) {
      archiveAttachments = envelope.relations.filter(relation => relation.presentation !== "embed" &&
        relation.kind === "related" && relation.target.kind === "source" &&
        /^siyuan-cli-asset-[1-9]\d*$/.test(relation.id));
    }
  } catch {
    return <p role="alert">嵌入关系结构不可用；原文保留，未猜测目标或读取其他版本。</p>;
  }
  if (!relations.length && !archiveAttachments.length) return null;
  const sections = attrs?.archeaxis_obsidian_heading_sections as {schema?: unknown; targets?: Record<string, Partial<ObjectReferenceDto>>} | undefined;
  const headingSections = new Set<string>();
  if (sections?.schema === "archeaxis.obsidian-heading-sections/v1"
      && sections.targets && typeof sections.targets === "object" && !Array.isArray(sections.targets)
      && Object.keys(sections.targets).length <= 256) {
    for (const {id, target} of relations) {
      const proof = Object.hasOwn(sections.targets, id) ? sections.targets[id] : undefined;
      if (/^ingest_[a-f0-9]{64}$/.test(id) && target.kind === "document" && target.version === 1 && target.block_id
          && proof?.kind === "document" && proof.document_id === target.document_id
          && proof.version === target.version && proof.block_id === target.block_id) {
        headingSections.add(id);
      }
    }
  }
  return <>
    {archiveAttachments.length > 0 && <details className="reader-source-tools">
      <summary>思源导入附件（{archiveAttachments.length}）</summary>
      <ul aria-label="思源导入附件">
        {archiveAttachments.map(({id, label, target}) => <li key={id}>
          <button type="button" disabled={!onOpenReference} onClick={() => onOpenReference?.(target)}>
            打开附件 {label.replace(/^assets\//, "")}
          </button>
        </li>)}
      </ul>
    </details>}
    {relations.length > 0 && <EmbedPage key={JSON.stringify([relations, [...headingSections]])} relations={relations} headingSections={headingSections} onOpenReference={onOpenReference}/>}
  </>;
}

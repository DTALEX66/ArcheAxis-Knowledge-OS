import { useEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { DocumentDto, ObjectReferenceDto, RelationEdgeDto, RelationNodeDto, RelationProjectionDto } from "../api/generated/core-contract";
import "./document-backlinks.css";

type SavedCenter = Pick<DocumentDto, "document_id" | "version" | "content_sha256">;
type Backlink = { edge: RelationEdgeDto; source: ObjectReferenceDto | null; title?: string };
const kindLabels = { related: "相关", supports: "支持", contradicts: "矛盾", depends_on: "依赖" } as const;
const EDGE_LIMIT = 1000;

// 按钮文案承担来源身份核对职责，保留完整标识，避免用户无法确认打开的是哪个对象。
function referenceLabel(reference: ObjectReferenceDto): string {
  if (reference.kind === "document") return `${reference.document_id} · v${reference.version}${reference.block_id ? ` · ${reference.block_id}` : ""}`;
  if (reference.kind === "source") return `${reference.source_id} · ${reference.sha256}`;
  return reference.knowledge_id;
}

/** The resolved source of an incoming edge, never a substitute for it. */
function sourceReference(edge: RelationEdgeDto, nodes: RelationNodeDto[]): ObjectReferenceDto | null {
  const node = nodes.find(item => item.key === edge.from);
  if (!node || node.status !== "resolved") return null;
  const reference = node.reference;
  if (reference.kind !== "document" || reference.document_id !== edge.source_snapshot.document_id || reference.version !== edge.source_snapshot.version) return null;
  return reference;
}

function readProjection(value: RelationProjectionDto, center: SavedCenter): RelationEdgeDto[] {
  if (value.schema !== "archeaxis.relation-projection/v1") throw new Error("关系投影结构不符");
  if (value.center.document_id !== center.document_id || value.center.version !== center.version || value.center.content_sha256 !== center.content_sha256) throw new Error("关系投影中心版本不符");
  if (!Array.isArray(value.nodes) || !Array.isArray(value.edges) || !Array.isArray(value.unsupported_sources)) throw new Error("关系投影缺少节点或边");
  const seen = new Set<string>();
  for (const edge of value.edges) {
    if (typeof edge.id !== "string" || seen.has(edge.id)) throw new Error("关系投影边身份重复");
    seen.add(edge.id);
    if (edge.direction !== "backlink" && edge.direction !== "outgoing") throw new Error("关系投影方向未知");
    if (!edge.source_snapshot || typeof edge.source_snapshot.document_id !== "string" || !Number.isSafeInteger(edge.source_snapshot.version) || typeof edge.source_snapshot.content_sha256 !== "string") throw new Error("关系投影来源快照无效");
    if (!edge.relation || typeof edge.relation.label !== "string" || !Object.hasOwn(kindLabels, edge.relation.kind)) throw new Error("关系投影关系类型无效");
  }
  return value.edges;
}

/** Read-only reading surface for references other notes make to this saved version.
 * Local projection only: it never claims a whole-library search. */
export function DocumentBacklinks({ document, onOpenReference, historical = false }: { document: SavedCenter; historical?: boolean; onOpenReference?: (reference: ObjectReferenceDto) => void }) {
  const [projection, setProjection] = useState<RelationProjectionDto | null>(null);
  const [coverage, setCoverage] = useState({ links: [] as Backlink[], limited: false, truncated: false, unsupported: false });
  const backlinks = coverage.links;
  const partial = coverage.limited || coverage.truncated || coverage.unsupported;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);
  const center = `${document.document_id}:${document.version}:${document.content_sha256}`;
  const current = useRef(center);
  current.current = center;
  useEffect(() => { request.current++; setProjection(null); setCoverage({ links: [], limited: false, truncated: false, unsupported: false }); setError(""); setBusy(false); }, [center]);

  async function load(cursor?: string) {
    if (busy) return;
    const token = ++request.current, identity = center;
    setBusy(true); setError("");
    try {
      const value = await coreCommand<RelationProjectionDto>("document_graph", cursor ? { document_id: document.document_id, version: document.version, cursor } : { document_id: document.document_id, version: document.version });
      if (token !== request.current || identity !== current.current) return;
      const next = readProjection(value, document);
      const page = next.filter(edge => edge.direction === "backlink")
        .map(edge => {
          const source = sourceReference(edge, value.nodes);
          const object = source && value.nodes.find(node => node.key === edge.from)?.object;
          const title = object && "content_sha256" in object && object.content_sha256 === edge.source_snapshot.content_sha256
            && "title" in object && typeof object.title === "string" ? object.title.trim() : undefined;
          return { edge, source, title };
        });
      setProjection(value);
      setCoverage(previous => {
        const retained = cursor ? previous.links : [];
        const known = new Set(retained.map(({ edge }) => edge.id));
        const combined = [...retained, ...page.filter(({ edge }) => !known.has(edge.id))];
        return {
          links: combined.slice(0, EDGE_LIMIT),
          limited: Boolean(cursor && previous.limited) || combined.length > EDGE_LIMIT,
          truncated: Boolean(cursor && previous.truncated) || value.projection_truncated === true,
          unsupported: Boolean(cursor && previous.unsupported) || value.unsupported_sources.length > 0,
        };
      });
    } catch {
      if (token === request.current && identity === current.current) setError("反链读取失败；未显示为空或全库结论。当前文档与草稿保持不变，可重试。");
    } finally {
      if (token === request.current) setBusy(false);
    }
  }

  const label = historical ? `第 ${document.version} 版反向链接` : "反向链接";
  return <section className="document-backlinks" aria-label={historical ? label : "本页反向链接"}>
    <h4>{label}</h4>
    <p>只显示其他文档当前版本中指向第 {document.version} 版的引用。{!historical && document.version > 1 && "如需查找指向旧版的引用，请在版本详情中查看。"}</p>
    <button type="button" disabled={busy} onClick={() => void load()}>{projection ? "重新读取" : "读取"}{label}</button>
    {busy ? <p role="status">正在读取固定版本反链…</p> : null}
    {error ? <p role="alert">{error}</p> : null}
    {projection ? <>
      <p role="status">扫描当前来源版本 {projection.scan.scanned} 项；{projection.scan.complete ? (partial ? "已扫描到最后一页，结果不完整" : "这一范围扫描完成") : "扫描尚未完成，不能断言全库无反链"}；已显示 {backlinks.length} 条反链。</p>
      {coverage.limited ? <p role="alert">已达到 {EDGE_LIMIT} 条反链的显示上限，还有反链未列出。</p> : null}
      {coverage.truncated ? <p role="alert">{projection.projection_truncated ? `这一页达到 ${EDGE_LIMIT} 条关系上限，另有 ${projection.omitted_edges ?? 0} 条未显示；当前反链只是部分投影。` : "已读取的页面中有关系超过单页上限，返回的投影不完整。"}</p> : null}
      {coverage.unsupported ? <p role="status">{projection.unsupported_sources.length ? `有 ${projection.unsupported_sources.length} 个来源的关系或集合元数据暂不支持，未当作无反链。` : "已读取的来源中有暂不支持的关系或集合元数据，部分反链可能未列出。"}</p> : null}
      {backlinks.length ? <ul aria-label="反向链接列表">{backlinks.map(({ edge, source, title }) => (
        <li key={edge.id}>
          <p>{kindLabels[edge.relation.kind]} · {edge.relation.label || "未填写说明"}{edge.origin === "collection_property" ? " · 来自集合记录" : ""}</p>
          {title ? <details><summary>来源身份</summary><p>{edge.source_snapshot.document_id} · v{edge.source_snapshot.version}</p>
            <p>{edge.source_snapshot.content_sha256}</p></details> : <p>来源 {edge.source_snapshot.document_id} · v{edge.source_snapshot.version}</p>}
          {source ? <button type="button" title={referenceLabel(source)} disabled={!onOpenReference} onClick={() => onOpenReference?.(source)}>打开来源固定版本 {title ? `${title} · v${edge.source_snapshot.version}` : referenceLabel(source)}</button>
            : <p role="status">来源对象不可用或身份不符；未替换为最新对象。</p>}
        </li>
      ))}</ul> : <p>{partial ? "当前结果未列出反链。" : projection.scan.complete ? "这一范围扫描完成，没有反链记录。" : "此页没有反链记录；扫描未完成。"}</p>}
      {projection.scan.next_cursor ? <button type="button" disabled={busy} onClick={() => void load(projection.scan.next_cursor ?? undefined)}>读取下一页反链</button> : null}
    </> : null}
  </section>;
}

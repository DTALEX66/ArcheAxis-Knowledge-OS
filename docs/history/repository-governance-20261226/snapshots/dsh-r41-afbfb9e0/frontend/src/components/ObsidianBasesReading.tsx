import { useEffect, useState, type ReactNode } from "react";
import { coreCommand } from "../api/core";
import type { DocumentDto, ObjectReferenceDto } from "../api/generated/core-contract";
import { parseCollection } from "../api/generated/collection-contract";
import { object, pinnedDocument } from "../presentation/exchangeProof";
import { CollectionPanel } from "./CollectionPanel";

const bindingKey = "archeaxis_obsidian_bases_embed";
const id = /^[A-Za-z0-9_-]{1,128}$/;
const digest = /^[a-f0-9]{64}$/;
const markerFormat = /^!\[\[[^/\[\]|#\r\n]+\.base#Genre\]\]$/;
type InlineBinding = {
  target: { document_id: string; version: number; content_sha256: string };
  viewId: string;
  marker: string;
  before: string;
  after: string;
};

function findBinding(document: DocumentDto): InlineBinding | null {
  const value = (document.editor_json as { attrs?: Record<string, unknown> } | null)?.attrs?.[bindingKey];
  if (value === undefined) return null;
  const editor = object(document.editor_json);
  const binding = object(value);
  const target = object(binding.target);
  if (binding.schema !== "archeaxis.obsidian-bases-embed/v1" || binding.block_id !== "vault-markdown"
    || binding.view_id !== "genre" || typeof binding.marker !== "string" || !markerFormat.test(binding.marker)
    || typeof target.document_id !== "string" || !id.test(target.document_id) || target.document_id === document.document_id
    || target.version !== 1 || typeof target.content_sha256 !== "string" || !digest.test(target.content_sha256)
    || !Array.isArray(editor.content) || editor.content.length !== 1) throw new Error("Invalid Bases binding");
  const block = object(editor.content[0]);
  if (block.type !== "paragraph" || object(block.attrs).block_id !== binding.block_id
    || !Array.isArray(block.content) || block.content.length !== 1) throw new Error("Invalid Bases location");
  const text = object(block.content[0]);
  if (text.type !== "text" || typeof text.text !== "string"
    || (text.marks !== undefined && (!Array.isArray(text.marks) || text.marks.length > 0)))
    throw new Error("Invalid Bases text");
  const lines = text.text.split(/\r?\n/);
  const index = lines.findIndex(line => line.trim() === binding.marker);
  if (index < 0 || lines.slice(index + 1).some(line => line.trim() === binding.marker))
    throw new Error("Missing or ambiguous Bases location");
  return { target: { document_id: target.document_id, version: target.version, content_sha256: target.content_sha256 },
    viewId: binding.view_id, marker: lines[index], before: lines.slice(0, index).join("\n"), after: lines.slice(index + 1).join("\n") };
}

function FixedCollection({ binding, onOpenReference }: { binding: InlineBinding; onOpenReference?: (reference: ObjectReferenceDto) => void }) {
  const { document_id, version, content_sha256 } = binding.target;
  const { viewId, marker } = binding;
  const [result, setResult] = useState<{ document: DocumentDto; value: unknown } | "unavailable">();
  useEffect(() => {
    let active = true;
    coreCommand<DocumentDto>("document_version", { document_id, version }).then(raw => {
      const document = pinnedDocument(raw, document_id);
      if (document.version !== version || document.content_sha256 !== content_sha256) throw new Error("Bases collection identity differs");
      const value = object(object(document.editor_json).attrs).archeaxis_collection;
      if (!parseCollection(value)?.views.some(view => view.view_id === viewId)) throw new Error("Bases view missing");
      if (active) setResult({ document, value });
    }).catch(() => { if (active) setResult("unavailable"); });
    return () => { active = false; };
  }, [document_id, version, content_sha256, viewId]);
  if (!result) return <p role="status">正在读取固定的 Bases 集合视图…</p>;
  if (result === "unavailable") return <><pre className="stitch-history-text">{marker}</pre><p role="status">固定的 Bases 集合视图暂不可用。</p></>;
  return <CollectionPanel document={result.document} value={result.value} fixedViewId={viewId}
    presentation="reader" onChange={() => {}} onOpenReference={onOpenReference}/>;
}

export function ObsidianBasesReading({ document, children, editable = false, onOpenReference }: {
  document: DocumentDto; children: ReactNode; editable?: boolean; onOpenReference?: (reference: ObjectReferenceDto) => void;
}) {
  let binding: InlineBinding | null;
  try { binding = findBinding(document); }
  catch { return <>{children}<p role="status">Bases 嵌入标记已变化或无法核对，原文可继续阅读。</p></>; }
  if (!binding) return <>{children}</>;
  return <>
    <section aria-label="Obsidian Bases 原位视图">
      {binding.before && <pre className="stitch-history-text">{binding.before}</pre>}
      <FixedCollection key={`${document.document_id}:${document.version}:${document.content_sha256}`} binding={binding} onOpenReference={onOpenReference}/>
      {binding.after && <pre className="stitch-history-text">{binding.after}</pre>}
    </section>
    {editable && <details><summary>编辑正文与嵌入标记</summary>{children}</details>}
  </>;
}

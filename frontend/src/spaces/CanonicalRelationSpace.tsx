import { useResourceLanding } from "../presentation/personalAssetVisit";
import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { documentWriteFailure, useDocumentWriteLease } from "../workspace/documentSessions";
import { useDraftOwner } from "../workspace/draftProtection";
import { useDraftRecoverySource } from "../workspace/draftRecovery";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { focusVisibleTarget } from "../presentation/focus";
import { coreCommand, type ProvenanceRelationProjection, type RelationProvenanceKind } from "../api/core";
import { ApiError } from "../api/client";
import type { DocumentDto, DocumentSummaryDto, DocumentsListDto, RelationDto, ObjectReferenceDto, OriginalDto, RelationNodeDto, RelationEdgeDto } from "../api/generated/core-contract";
import { ConstellationGraph } from "../components/ConstellationGraph";
import { ObjectReferencePicker } from "../components/ObjectReferencePicker";
import { RelationProposalPanel } from "../components/RelationProposalPanel";
import "./stitch-relations.css";
import type { ConstellationNode, ConstellationEdge } from "../presentation/neuralGraph";
import { AaosDialog } from "../design-system/AaosPrimitives";
import { AaosSelect } from "../design-system/AaosSelect";
import { PageHeader, Toolbar } from "../design-system/shell";
import { assertCoreDto, type DocumentRelationsDto } from "../api/generated/core-contract";
type J = Record<string, unknown>;
const relationKindLabels = { related: "相关", supports: "支持", contradicts: "矛盾", depends_on: "依赖" } as const;
const provenanceLabels = { unknown: "来源未登记", human_declared: "人工声明", imported: "导入", ai_inferred: "AI 推断" } as const;
const targetKindLabels = { document: "文档", source: "来源原件", knowledge: "知识" } as const;
function sameReference(a:ObjectReferenceDto,b:ObjectReferenceDto){
  return a.kind===b.kind&&(a.kind==="document"&&b.kind==="document"?a.document_id===b.document_id&&a.version===b.version&&(a.block_id??null)===(b.block_id??null):a.kind==="source"&&b.kind==="source"?a.source_id===b.source_id&&a.sha256===b.sha256:a.kind==="knowledge"&&b.kind==="knowledge"&&a.knowledge_id===b.knowledge_id);
}
function objectTitle(value: object | null, reference: ObjectReferenceDto):string|undefined {
  const row=value as J|null;if(!row)return;
  if(reference.kind==="document"&&((row.document_id!==undefined&&row.document_id!==reference.document_id)||(row.version!==undefined&&row.version!==reference.version)))return;
  if(reference.kind==="source"&&((row.source_id!==undefined&&row.source_id!==reference.source_id)||(row.sha256!==undefined&&row.sha256!==reference.sha256)))return;
  if(reference.kind==="knowledge"&&row.knowledge_id!==undefined&&row.knowledge_id!==reference.knowledge_id)return;
  const title=reference.kind==="source"?row.original_name??row.name??row.title:row.title;
  return typeof title==="string"&&title.trim()?title:undefined;
}
function referenceTitle(reference:ObjectReferenceDto,title?:string){
  const name=title??`${targetKindLabels[reference.kind]}（名称尚未读取）`;
  return reference.kind==="document"?`${name} · 第 ${reference.version} 版${reference.block_id?" · 段落":""}`:name;
}
type Attempt = { operation: "document_create" | "document_draft"; payload: J; editor: J; serial: number; version:number; expectedDocumentId?:string; submitted: string[] };
type DocumentChoice = Pick<DocumentSummaryDto,"document_id"|"version"|"content_sha256">;
type PendingSwitch = { key:string; expected?:DocumentChoice };
type Buffer = { base: DocumentDto | null; envelope: J; relations: RelationDto[]; dirty: boolean; serial: number; attempt?: Attempt; unsupported: boolean; declared?: Set<string>; adopted?: Map<string,string> };
function object(v: unknown): J { if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("无效文档结构"); return v as J; }
function canonical(v: unknown): unknown { return Array.isArray(v) ? v.map(canonical) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, canonical(x)])) : v; }
function same(a: unknown, b: unknown) { return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b)); }
function fromDoc(d: DocumentDto): Buffer { const envelope = structuredClone(object(d.editor_json)); let relations: RelationDto[] = [], unsupported = false;
  try { const attrs = envelope.attrs ? object(envelope.attrs) : {}, r = attrs.archeaxis_relations;
    if (r !== undefined) { const m = assertCoreDto<DocumentRelationsDto>("DocumentRelationsDto",r);
      relations = structuredClone(m.relations);
    }
  } catch { unsupported = true; }
  return { base: d, envelope, relations, dirty: false, serial: 0, unsupported };
}
function editor(b: Buffer) { return { ...structuredClone(b.envelope), attrs: { ...(b.envelope.attrs ? structuredClone(object(b.envelope.attrs)) : {}), archeaxis_relations: { schema: "archeaxis.relations/v1", relations: structuredClone(b.relations) } } }; }
// 详情区承担对象身份核对职责，保留完整标识；可见主视图由 displayReference 负责。
function label(r: ObjectReferenceDto) { return r.kind === "document" ? `${r.document_id} · v${r.version}${r.block_id ? " · " + r.block_id : ""}` : r.kind === "source" ? `${r.source_id} · ${r.sha256}` : r.knowledge_id; }
function relationGraphNode(node: RelationNodeDto, title:string, ordinal:number): ConstellationNode {
  return { id: node.key, label: title, referenceLabel: `${title} · 节点 ${ordinal}`, status: node.status,
    group: node.status === "unavailable" ? "unavailable" : node.reference.kind === "source" ? "sources" : node.reference.kind === "knowledge" ? "knowledge" : node.reference.block_id ? "blocks" : "documents" };
}
function relationGraphEdge(edge: RelationEdgeDto): ConstellationEdge {
  return { id: JSON.stringify([edge.source_snapshot.document_id, edge.source_snapshot.version, edge.source_snapshot.content_sha256, edge.id, edge.relation.id, edge.from, edge.to, edge.direction, edge.origin, edge.record_id, edge.property_id]), sourceId: edge.id,
    from: edge.from, to: edge.to, label: [relationKindLabels[edge.relation.kind],edge.relation.label].filter(Boolean).join(" · "),
    kind: edge.relation.kind, direction: edge.direction };
}
export function CanonicalRelationSpace({ onOpenReference, onOpenDocument, onOpenLibrary, onOpenImport, renderCollection, parentReturn, libraryOrigin=false }: { parentReturn?: ReactNode; libraryOrigin?:boolean; onOpenLibrary?: () => void; onOpenImport?: () => void; onOpenReference?: (reference: ObjectReferenceDto) => void; onOpenDocument?: (id: string, version: number, block?: string) => void; renderCollection?: (document: DocumentDto | null, envelope: J, onChange:(envelope:J)=>void, onPendingChange:(pending:boolean)=>void, readOnly:boolean) => ReactNode }) {
  const section = useRef<HTMLElement>(null), switchOpener = useRef<HTMLElement|null>(null);
  const relationStage=useRef<HTMLElement>(null),relationTools=useRef<HTMLElement>(null);
  function jumpToPanel(panel:HTMLElement|null){if(!panel)return;panel.focus({preventScroll:true});panel.scrollIntoView?.({block:"start",inline:"nearest"});}
  const buffers = useRef(new Map<string, Buffer>()), active = useRef("new"), mounted = useRef(true), epoch = useRef(0), graphEpoch = useRef(0), locked = useRef(false), listLocked = useRef(false);
  if (!buffers.current.size) buffers.current.set("new", { base: null, envelope: { type: "doc", content: [] }, relations: [], dirty: false, serial: 0, unsupported: false });
  const [, redraw] = useState(0), [rows, setRows] = useState<DocumentSummaryDto[]>([]), [cursor, setCursor] = useState<string | null>(null), [busy, setBusy] = useState(false), [message, setMessage] = useState("读取文档列表…"), [failed, setFailed] = useState(false), [pending, setPending] = useState<PendingSwitch | null>(null);
  const [loadedProjection, setProjection] = useState<ProvenanceRelationProjection | null>(null), [graphBusy, setGraphBusy] = useState(false), [listOnly, setListOnly] = useState(false), [history, setHistory] = useState<DocumentDto | null>(null), [version, setVersion] = useState("1"), [original, setOriginal] = useState<OriginalDto | null>(null);
  const [kind, setKind] = useState<RelationDto["kind"]>("related"), [relationLabel, setRelationLabel] = useState(""), [targetKind, setTargetKind] = useState<ObjectReferenceDto["kind"]>("document"), [targetId, setTargetId] = useState(""), [targetVersion, setTargetVersion] = useState("1"), [block, setBlock] = useState(""), [sha, setSha] = useState("");
  const [collectionPending,setCollectionPending]=useState(false);
  const [documentListState,setDocumentListState]=useState<"loading"|"ready"|"error">("loading");
  const [documentSnapshotCount,setDocumentSnapshotCount]=useState<number|null>(null);
  const [pickingTarget,setPickingTarget]=useState(false);
  const [directionFilter, setDirectionFilter] = useState("all"), [relationFilter, setRelationFilter] = useState("all"), [objectFilter, setObjectFilter] = useState("all");
  const [provenanceFilter,setProvenanceFilter]=useState<"all"|RelationProvenanceKind>("all");
  const [filterOptionsOpen,setFilterOptionsOpen]=useState(false),[relationEditorOpen,setRelationEditorOpen]=useState(false),[nodeIndexOpen,setNodeIndexOpen]=useState(false);
  useEffect(()=>{if(directionFilter!=="all"||relationFilter!=="all"||objectFilter!=="all"||provenanceFilter!=="all")setFilterOptionsOpen(true);},[directionFilter,relationFilter,objectFilter,provenanceFilter]);
  const b = buffers.current.get(active.current)!, formDirty = !!(targetId || relationLabel || block || sha) || collectionPending;
  // Retain only a projection of the exact visible saved snapshot. A pending
  // read of history must never render or activate the previous version's edges.
  const shownDocument = history ?? b.base;
  const projection = loadedProjection && shownDocument &&
    loadedProjection.center.document_id === shownDocument.document_id &&
    loadedProjection.center.version === shownDocument.version &&
    loadedProjection.center.content_sha256 === shownDocument.content_sha256
      ? loadedProjection : null;
  // Switching snapshots can replace a scrolled edit form with a taller graph.
  // Preserve the camera and scroll on refresh, pagination and filtering.
  const displayedGraph = useRef<{id:string;version:number} | null>(null);
  useLayoutEffect(() => {
    if (!projection) return;
    const {document_id:id, version}=projection.center;
    const previous=displayedGraph.current;
    displayedGraph.current={id,version};
    if (previous?.id===id && previous.version===version) return;
    if (b.dirty || formDirty || relationTools.current?.contains(window.document.activeElement)
        && window.document.activeElement?.matches("input,textarea,select,[contenteditable=true]")) return;
    if (section.current) section.current.scrollTop=0;
  },[projection,b.dirty,formDirty]);
  useEffect(()=>{if(formDirty)setRelationEditorOpen(true);},[formDirty]);
  const documentLease=useDocumentWriteLease(b.base?.document_id);
  const dirtyOwner=useDraftOwner("relations");
  useDraftRecoverySource(dirtyOwner, "关系草稿", () => [
    ...[...new Set(buffers.current.values())].filter(value => value.dirty || value.attempt).map(value => ({ label: `关系 · ${value.base?.title ?? "未命名草稿"}`, text: JSON.stringify({ editor_json: editor(value), ...(value.attempt ? { pending_save: value.attempt.editor } : {}) }, null, 2) })),
    ...(formDirty ? [{ label: "未提交关系输入", text: JSON.stringify({ kind, relationLabel, targetKind, targetId, targetVersion, block, sha }, null, 2) }] : []),
  ]);
  const pendingInput = useRef(false); pendingInput.current = formDirty;
  function note(m: string, error = false) { if (mounted.current) { setMessage(m); setFailed(error); } }
  function publish() { if (!mounted.current) return; const dirty=[...buffers.current.values()].some(x => x.dirty || x.attempt) || locked.current || formDirty;window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: {owner:dirtyOwner,dirty} })); redraw(x => x + 1); }
  useEffect(() => { mounted.current = true; void list("initial"); return () => { mounted.current = false; epoch.current++; graphEpoch.current++; window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: {owner:dirtyOwner,dirty:false} })); }; }, []);
  useEffect(() => { publish(); }, [targetId, relationLabel, block, sha, collectionPending]);
  async function list(mode: "initial" | "refresh" | "more") {
    if (listLocked.current) return;
    const more = mode === "more";
    listLocked.current = true;
    setDocumentListState("loading");
    try {
      const r = await coreCommand<DocumentsListDto>("documents_list", more && cursor ? { cursor } : {});
      if (!mounted.current) return;
      setRows(old => more ? [...old, ...r.documents.filter(x => !old.some(y => y.document_id === x.document_id))] : r.documents);
      setCursor(r.next_cursor);
      setDocumentSnapshotCount(r.snapshot_count);
      setDocumentListState("ready");
      note(mode === "refresh" ? "文档列表已读取。请选择要核对的版本。" : "");
    } catch {
      if (mounted.current) setDocumentListState("error");
      note("文档列表读取失败；未当成空列表。", true);
    } finally {
      listLocked.current = false;
    }
  }
  async function graph(d: DocumentDto, next?: string, readonlyNotice?: string) { const token = ++graphEpoch.current; setGraphBusy(true); try { const r = await coreCommand<ProvenanceRelationProjection>("document_graph", { document_id: d.document_id, version: d.version, provenance: true, ...(next ? { cursor: next } : {}) }); if (!mounted.current || token !== graphEpoch.current) return; if (r.center.document_id !== d.document_id || r.center.version !== d.version || r.center.content_sha256 !== d.content_sha256) throw new Error("图投影身份不符"); setProjection(r); note(readonlyNotice ?? "关系已读取，图与列表使用同一版本。"); } catch { if (mounted.current && token === graphEpoch.current) { setProjection(null); note("关系读取失败；未报告无关系。", true); } } finally { if (mounted.current && token === graphEpoch.current) setGraphBusy(false); } }
  const assetRequest=useResourceLanding("04");
  useEffect(()=>{
    if(assetRequest?.kind!=="document") return;
    const {row}=assetRequest, retained=buffers.current.get(row.document_id);
    if (b.dirty || b.attempt || locked.current || pendingInput.current || retained?.dirty || retained?.attempt) {
      note("当前关系或集合输入待处理，已保留原草稿。",true);return;
    }
    let live=true;
    void open(row.document_id,row,()=>live);
    return ()=>{live=false;};
  },[assetRequest]);
  async function open(key: string, expected?:DocumentChoice, live?:()=>boolean) {
    if (locked.current) return;
    const token = ++epoch.current, prior = active.current, serial = b.serial;
    graphEpoch.current++; setPending(null); setGraphBusy(false); setPickingTarget(false);
    const clearPrevious=()=>{setHistory(null);setOriginal(null);setProjection(null);};
    if (key === "__new") { clearPrevious(); const k = `local_${crypto.randomUUID()}`; buffers.current.set(k, { base: null, envelope: { type: "doc", content: [] }, relations: [], dirty: false, serial: 0, unsupported: false }); active.current = k; setRelationEditorOpen(true); note("已开始新关系草稿；尚未保存。"); publish(); return; }
    const matchesChoice=(d:DocumentDto|null|undefined)=>!!d && (!expected || (d.document_id===expected.document_id&&d.version===expected.version&&d.content_sha256===expected.content_sha256));
    try {
      let current = buffers.current.get(key);
      // A clean cached view may reload the selected fixed version. A dirty
      // buffer or unconfirmed save always retains its own original basis.
      if (live || !current || (!current.dirty && !current.attempt && !matchesChoice(current.base))) {
        const d=await coreCommand<DocumentDto>("document_get", { document_id: key });
        if (live && !live()) return;
        if (!mounted.current || token !== epoch.current) return;
        if (d.document_id !== key || !matchesChoice(d)) {
          note("目录所选文档身份或版本已变化；未打开其他版本，当前草稿保留。请刷新文档后重新选择。",true); return;
        }
        current=fromDoc(d);
      }
      if (current.base?.document_id !== key) throw new Error("文档身份不符");
      if (!mounted.current || token !== epoch.current) return;
      if (active.current !== prior || buffers.current.get(prior)?.serial !== serial || pendingInput.current) { note("读取期间新增编辑仍保留；请重新选择对象。"); return; }
      clearPrevious(); buffers.current.set(key, current); active.current = key; setRelationEditorOpen(false); publish();
      if (current.unsupported) note("未知关系结构保留；仅只读，未转换。", true);
      if (current.base) void graph(current.base,undefined,!matchesChoice(current.base)?"已恢复原有草稿的固定版本；目录已有不同版本，可按需核对最新版本。":undefined);
    } catch { if (mounted.current && token === epoch.current) note("读取失败；当前草稿保留。", true); }
  }
  function requestOpen(key: string, opener?: HTMLElement, expected?:DocumentChoice) {
    if (locked.current) return;
    if (formDirty) { note("请先添加或取消未提交关系；输入保留。", true); return; }
    const choice=expected?{document_id:expected.document_id,version:expected.version,content_sha256:expected.content_sha256}:undefined;
    if (b.dirty || b.attempt) {
      switchOpener.current = opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      setPending({key,expected:choice});
    } else void open(key,choice);
  }
  function clearForm() { setTargetId(""); setRelationLabel(""); setBlock(""); setSha(""); setPickingTarget(false); }
  function chooseTarget(target: ObjectReferenceDto) {
    if (busy || !documentLease.canWrite || b.unsupported || history) return;
    setTargetKind(target.kind);
    setTargetId(target.kind === "document" ? target.document_id : target.kind === "source" ? target.source_id : target.knowledge_id);
    setTargetVersion(target.kind === "document" ? String(target.version) : "1");
    setBlock(target.kind === "document" ? target.block_id ?? "" : "");
    setSha(target.kind === "source" ? target.sha256 : "");
    setPickingTarget(false);
    note("关联对象已选择；请填写关系说明，再加入草稿。尚未保存。");
  }
  function change(relations: RelationDto[]) { if (b.unsupported || history || !documentLease.canWrite) return; b.relations = relations; b.serial++; b.dirty = true; publish(); }
  function add() { try { const id = targetId.trim(); if (!id) throw new Error(); let target: ObjectReferenceDto;
    if (targetKind === "document") { const v = Number(targetVersion); if (!Number.isSafeInteger(v) || v < 1) throw new Error(); target = { kind: "document", document_id: id, version: v, ...(block ? { block_id: block } : {}) }; }
    else if (targetKind === "source") { if (!/^[a-f0-9]{64}$/.test(sha)) throw new Error(); target = { kind: "source", source_id: id, sha256: sha }; }
    else target = { kind: "knowledge", knowledge_id: id };
    if (b.unsupported || history || !documentLease.canWrite) return;
    const relationId = `relation_${crypto.randomUUID()}`;
    (b.declared ??= new Set()).add(relationId);
    change([...b.relations, { id: relationId, kind, label: relationLabel, target }]); clearForm(); note("关系已加入草稿；尚未由本地知识库验证或保存。");
  } catch { note("请填写真实目标与正整数版本 / 来源SHA；输入保留。", true); } }
  function adopt(relation: Omit<RelationDto, "id">, answerId: string) {
    if (!b.base || b.unsupported || history || !documentLease.canWrite || locked.current || formDirty) return;
    if ([...(b.adopted?.values() ?? [])].includes(answerId)) {
      note("同一条 AI 建议已在草稿中。"); return;
    }
    const relationId = `relation_${crypto.randomUUID()}`;
    (b.adopted ??= new Map()).set(relationId,answerId);
    change([...b.relations,{id:relationId,...relation}]);
    setRelationEditorOpen(true);
    note("已采用建议并加入草稿；保存后将保留 AI 来源和人工采用记录。");
  }
  async function save() { try{await documentLease.write(saveRelations);}catch(error){note(documentWriteFailure(error),true);} }
  async function saveRelations() { if (locked.current || b.unsupported || history || formDirty) { if (formDirty) note("未提交关系仍保留；请先添加或取消。", true); return; } locked.current = true; setBusy(true); publish(); const current = b; let writeAcknowledged = false;
    try {
      const attempt: Attempt = current.attempt ?? (() => {
        const e = editor(current);
        const declared = current.relations.filter(relation => current.declared?.has(relation.id)).map(relation => relation.id);
        const adopt = current.relations.flatMap(relation => {
          const answerId = current.adopted?.get(relation.id);
          return answerId ? [{relation_id:relation.id,answer_id:answerId}] : [];
        });
        const requestId = `relations_${crypto.randomUUID()}`;
        const body = {
          editor_json: e,
          ...(declared.length || adopt.length ? {relation_intent: {request_id: requestId, declare: declared, ...(adopt.length ? {adopt} : {})}} : {}),
        };
        return {
          operation: current.base ? "document_draft" : "document_create",
          payload: current.base ? {document_id: current.base.document_id, body: {...body, expected_version: current.base.version}}
            : {body: {...body, create_request_id: requestId, title: "关系文档"}},
          editor: e, serial: current.serial, version: current.base ? current.base.version + 1 : 1, submitted: [...declared,...adopt.map(entry=>entry.relation_id)],
        };
      })();
      current.attempt = attempt;
      if (attempt.operation === "document_create" && !attempt.expectedDocumentId) attempt.expectedDocumentId = await documentRequestIdentity(String(object(attempt.payload.body).create_request_id));
      const saved = await coreCommand<DocumentDto>(attempt.operation, attempt.payload); writeAcknowledged = true;
      if (attempt.operation === "document_create" && (saved.document_id !== attempt.expectedDocumentId || saved.title !== object(attempt.payload.body).title || saved.source_id !== null || saved.source_revision !== null)) throw new Error("新建回执身份不符"); if (current.base && saved.document_id !== current.base.document_id) throw new Error("保存身份不符"); const d = await coreCommand<DocumentDto>("document_get", { document_id: saved.document_id }); if ((attempt.operation === "document_create" && (d.document_id !== attempt.expectedDocumentId || d.title !== object(attempt.payload.body).title || d.source_id !== null || d.source_revision !== null)) || d.document_id !== saved.document_id || d.version !== saved.version || d.version !== attempt.version || d.content_sha256 !== saved.content_sha256 || !same(d.editor_json, attempt.editor)) throw new Error("保存读回不一致"); accept(current, d, attempt);
      const outcome=current.dirty ? "已保存发送时的版本；随后编辑仍是未保存草稿。" : "关系已保存并读回核对。";
      note(outcome);
      void graph(d,undefined,outcome);
    } catch (error) { if (!writeAcknowledged && error instanceof ApiError && error.status === 400) { current.attempt = undefined; current.dirty = true; note("本地知识库已明确拒绝此请求，未保存；全部草稿保留，可修改后重新保存。", true); } else note("保存未确认；草稿与本次保存请求保留。冲突需核对，未报告成功。", true); } finally { locked.current = false; if (mounted.current) { setBusy(false); publish(); } }
  }
  function accept(current: Buffer, d: DocumentDto, attempt: Attempt) { current.base = d; current.attempt = undefined; for (const id of attempt.submitted) { current.declared?.delete(id); current.adopted?.delete(id); } current.dirty = current.serial !== attempt.serial; if (!current.dirty) { current.envelope = structuredClone(object(d.editor_json)); current.relations = fromDoc(d).relations; } buffers.current.set(d.document_id, current); if (mounted.current) setRows(old => [d, ...old.filter(x => x.document_id !== d.document_id)]); }
  async function reconcile() { if (!b.base || locked.current) return; if (pendingInput.current) { note("请先完成或取消未提交关系／集合输入；当前输入保留。", true); return; } locked.current = true; setBusy(true); const current = b, serial = b.serial, key = active.current, token = epoch.current; try { const d = await coreCommand<DocumentDto>("document_get", { document_id: current.base!.document_id }); if (!mounted.current || active.current !== key || epoch.current !== token) return; if (pendingInput.current || current.serial !== serial) { note("核对期间新增输入保留；未切换版本，请完成输入后重新核对。"); return; } if (d.document_id !== current.base!.document_id) throw new Error(); const a = current.attempt; if (a?.operation === "document_draft" && d.version === current.base!.version + 1 && same(d.editor_json, a.editor)) { epoch.current++; setHistory(null); setOriginal(null); accept(current, d, a); note("最新保存版本与本次保存内容匹配；随后编辑保留。"); void graph(d); } else if (d.version === current.base!.version) {
        if (d.content_sha256 !== current.base!.content_sha256) throw new Error("固定版本内容身份不符");
        note("保存版本未变化；草稿与本次保存请求保留。");
      } else {
        epoch.current++; setHistory(d); setOriginal(null);
        const notice="最新版本不同，仅只读比较；原草稿和原保存版本保留。";
        note(notice, true); void graph(d, undefined, notice);
      } } catch { note("核对失败；草稿保留。", true); } finally { locked.current = false; setBusy(false); publish(); } }
  async function readHistory() { if (!b.base || locked.current) return; if (pendingInput.current) { note("请先完成或取消未提交关系／集合输入；未进入历史，当前输入保留。", true); return; } const v = Number(version); if (!Number.isSafeInteger(v) || v < 1) { note("历史版本必须是正整数。", true); return; }
    const token = ++epoch.current, key = active.current, current = b, serial = b.serial, id = b.base.document_id, baseVersion = b.base.version;
    try { const d = await coreCommand<DocumentDto>("document_version", { document_id: id, version: v }); if (!mounted.current || token !== epoch.current || active.current !== key) return; if (current.serial !== serial || current.base?.version !== baseVersion || pendingInput.current || locked.current) { note("历史读取期间新增编辑仍保留；未切换为只读历史，请重新审阅。"); return; } if (d.document_id !== id || d.version !== v) throw new Error(); epoch.current++; setHistory(d); setOriginal(null); void graph(d, undefined, "历史版本只读；当前关系草稿保留。"); note("历史版本只读；当前关系草稿保留。"); }
    catch { if (mounted.current && token === epoch.current && active.current === key && current.serial === serial && current.base?.version === baseVersion) note("历史版本不可用；未替换为最新版本。", true); }
  }
  async function follow(r: ObjectReferenceDto) { if (onOpenReference) { onOpenReference(r); return; } if (r.kind === "document") { if (b.dirty || b.attempt || formDirty) { note("请先保存或留在此页；未跳转，草稿保留。", true); return; } if (onOpenDocument) onOpenDocument(r.document_id, r.version, r.block_id ?? undefined); else note("固定文档详情入口尚未接通；未跳转到最新版本。", true); }
    else if (r.kind === "source") { const token = epoch.current; const key = active.current; try { const o = await coreCommand<OriginalDto>("source_original", { source_id: r.source_id }); if (o.source_id !== r.source_id || o.sha256 !== r.sha256) throw new Error(); const bytes = Uint8Array.from(atob(o.content_base64), c => c.charCodeAt(0)); const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).map(x => x.toString(16).padStart(2, "0")).join(""); if (digest !== r.sha256) throw new Error(); if (mounted.current && token === epoch.current && key === active.current) { setOriginal(o); note("来源原件身份与实际文件指纹已核对。"); } } catch { if (mounted.current && token === epoch.current && key === active.current) note("原件读取或文件指纹核对失败；未打开错误原件。", true); } }
    else note("此知识的详情入口尚未接通；未跳转到其他内容。");
  }
  const shown = history ? fromDoc(history).relations : b.relations;
  function displayReference(reference:ObjectReferenceDto){
    const node=projection?.nodes.find(row=>row.status==="resolved"&&sameReference(row.reference,reference));
    let title=node?objectTitle(node.object,reference):undefined;
    if(!title&&reference.kind==="document"){
      const document=[history,b.base,...rows].find(row=>row?.document_id===reference.document_id&&row.version===reference.version);
      if(document)title=objectTitle(document,reference);
    }
    return referenceTitle(reference,title);
  }
  function identityDetails(reference:ObjectReferenceDto){return <details><summary>对象与版本详情</summary><p>{label(reference)}</p></details>;}
  // Filter only the loaded, fixed-version projection; never imply a whole-library query.
  const visibleEdges = projection?.edges.filter(edge =>
    (directionFilter === "all" || edge.direction === directionFilter) &&
    (relationFilter === "all" || edge.relation.kind === relationFilter) &&
    (provenanceFilter === "all" || (edge.provenance?.kind ?? "unknown") === provenanceFilter) &&
    (objectFilter === "all" || (edge.direction === "backlink" ? projection.nodes.find(node => node.key === edge.from)?.reference.kind : edge.relation.target.kind) === objectFilter)) ?? [];
  const visibleKeys = new Set(visibleEdges.flatMap(edge => [edge.from, edge.to]));
  const filtersActive = directionFilter !== "all" || relationFilter !== "all" || objectFilter !== "all" || provenanceFilter !== "all";
  const visibleNodes = projection?.nodes.filter(node => !filtersActive || visibleKeys.has(node.key) || (node.reference.kind === "document" && node.reference.document_id === projection.center.document_id && node.reference.version === projection.center.version)) ?? [];
  const nodeOrdinals = new Map(projection?.nodes.map((node,index)=>[node.key,index+1]));
  const graphNode = (node:RelationNodeDto)=>relationGraphNode(node,displayReference(node.reference),nodeOrdinals.get(node.key)!);
  const unknownProvenanceCount=projection?.edges.filter(edge=>(edge.provenance?.kind??"unknown")==="unknown").length??0;
  const unavailableNodeCount=projection?.nodes.filter(node=>node.status==="unavailable").length??0;
  const visibleUnavailableCount=visibleNodes.filter(node=>node.status==="unavailable").length;
  const nodeIndex=<ul aria-label="关系节点">{visibleNodes.map(n=><li key={n.key} data-context-surface="relation-node" data-context-identity={JSON.stringify([projection?.snapshot_sha256,n.key,n.reference])}>{displayReference(n.reference)} · {n.status==="resolved"?"可读取":"目标不可用，未替换最新对象"}<button data-context-command="open" data-context-reason="目标不可用，未替换为其他版本" disabled={n.status!=="resolved"} onClick={()=>void follow(n.reference)}>打开节点 {nodeOrdinals.get(n.key)}：{displayReference(n.reference)}</button>{identityDetails(n.reference)}</li>)}</ul>;
  const objectChosen = !!b.base || active.current !== "new" || b.dirty || !!b.attempt || formDirty;
  const compactChooser=!objectChosen && !busy && !pending && !cursor &&
    documentListState==="ready" && documentSnapshotCount===rows.length && rows.length<=3;
  const documentChoices = <ul aria-label="已保存文档">{rows.map(d => <li key={d.document_id} data-context-surface="relation-document" data-context-identity={JSON.stringify([d.document_id,d.version,d.content_sha256])}><button data-context-command="open" data-context-label={"查看第 "+d.version+" 版双链"} disabled={busy} onClick={event => requestOpen(d.document_id,event.currentTarget,d)}><strong data-context-copy={d.title?"复制文档标题":undefined}>{documentDisplayTitle(d.title)}</strong>{" "}<span>· v{d.version}</span></button></li>)}</ul>;
  const graphActions=<div className="stitch-relations-view-tools" data-context-surface="relation-view" data-context-identity={JSON.stringify([shownDocument?.document_id,shownDocument?.version,shownDocument?.content_sha256,projection?.snapshot_sha256])}><button data-context-command="refresh" data-context-reason={!b.base?"请先保存或打开文档":"正在读取固定版本关系"} disabled={!b.base || graphBusy} onClick={() => b.base && void graph(history ?? b.base)}>刷新关系</button><button data-context-command="view" data-context-reason="关系尚未就绪" disabled={!projection || graphBusy} onClick={() => setListOnly(x => !x)}>{listOnly ? "显示关系图" : "只看列表"}</button><button type="button" className="stitch-relations-dock-jump" onClick={()=>jumpToPanel(relationTools.current)}>文档与编辑工具</button></div>;
  return <>
    <PageHeader sideglassStage sideglassCompact="toolbar" eyebrow={libraryOrigin?"资料库":"学习库"} title="双链与关系工作区" actions={<><Toolbar label="关系操作" className="stitch-relations-actions"><button data-context-surface="relation-create" data-context-command="create" onClick={event => requestOpen("__new",event.currentTarget)} disabled={busy}>新关系草稿</button><button data-context-surface="relation-list" data-context-command="refresh" onClick={() => void list("refresh")} disabled={busy || documentListState==="loading"}>刷新文档</button>{objectChosen&&<><button disabled={busy || !documentLease.canWrite || b.unsupported || !!history || formDirty || (!b.dirty && !b.attempt)} onClick={() => void save()}>{b.attempt ? "重试本次保存" : "保存关系草稿"}</button><button onClick={() => void reconcile()} disabled={!b.base || busy}>核对最新版本（保留草稿）</button></>}</Toolbar>{parentReturn}</>} />
    <section ref={section} tabIndex={-1} aria-label="关系工作区" className="stitch-relations-page">
    {!objectChosen&&<p role={failed ? "alert" : "status"} className="stitch-relations-feedback" hidden={!message}>{message}</p>}
    {!objectChosen ? <section className="stitch-relations-chooser" data-compact-directory={compactChooser?"true":undefined} aria-label="选择文档核对双链">
      <header><h3>从已保存知识查看双链</h3><p>选择文档，查看这个版本的出链、反链与关联证据。</p></header>
      {documentListState==="loading"&&<p>正在读取文档列表…</p>}
      {documentListState==="error"&&<p>文档列表未能核对；可刷新文档重试，不能判定为空。</p>}
      {rows.length>0 ? documentChoices : documentListState==="ready"&&!cursor&&documentSnapshotCount===0 ? <div className="stitch-relations-first-use"><p>当前资料库还没有可供核对关系的文档。</p><p>先导入资料或在资料库创建、保存一份知识笔记，再回来核对双链。</p><div>{onOpenImport&&<button onClick={onOpenImport}>导入资料</button>}{onOpenLibrary&&<button onClick={onOpenLibrary}>打开资料库</button>}</div></div> : documentListState==="ready"?<p>当前页没有文档，完整列表尚待核对。</p>:null}
      {cursor&&<button disabled={documentListState==="loading"} onClick={()=>void list("more")}>加载更多文档</button>}
    </section> : <>
    <div className="stitch-relations-context"><p role={failed ? "alert" : "status"} className="stitch-relations-feedback">{message}</p><div className="stitch-relations-session"><p data-business-session-key={documentLease.sessionKey}>{!documentLease.canWrite?"此文档正在其他视图编辑；当前只读。 ":""}{history&&b.base ? `${documentDisplayTitle(history.title)} · 只读比较 v${history.version}；未覆盖草稿 · 草稿基准第 ${b.base.version} 版${b.dirty?"（含未保存编辑）":""}` : b.base ? `${documentDisplayTitle(b.base.title)} · 第 ${b.base.version} 版 · ${b.dirty ? "未保存编辑" : "无未保存编辑"}` : b.dirty ? "草稿未保存" : "尚未编辑"}</p>{shownDocument?identityDetails({kind:"document",document_id:shownDocument.document_id,version:shownDocument.version}):null}{history&&<button type="button" onClick={() => { epoch.current++; setHistory(null); setOriginal(null); if (b.base) void graph(b.base); }}>返回当前草稿</button>}</div></div>
    <div className="stitch-relations-workspace">
      <section ref={relationStage} tabIndex={-1} className="stitch-relations-stage" aria-label="固定版本关系图与列表">{(!projection||listOnly)&&<header><h3>关系图与列表</h3>{graphActions}</header>}
        {!projection ? <p className="stitch-relations-empty">{graphBusy ? "正在读取固定版本关系…" : b.base ? "关系尚未就绪；可刷新关系重试，当前草稿保留。" : "新关系草稿尚未保存；保存并读回后才能核对图谱。"}</p> : null}
        {!projection&&!graphBusy&&!b.base?<div className="stitch-relations-empty-actions"><button onClick={()=>{setRelationEditorOpen(true);jumpToPanel(relationTools.current);}}>开始添加关系</button></div>:null}
        {projection && <>{projection.projection_truncated && <p role="alert">这一页达到 1000 条关系的显示上限，另有 {projection.omitted_edges} 条未显示；图与列表只显示部分关系。请打开来源固定版本／集合视图查看完整定义。</p>}{!projection.scan.complete&&<p role="status">扫描尚未完成，不能断言全库无关系。</p>}{projection.scan.next_cursor && <button disabled={graphBusy} onClick={() => void graph(history ?? b.base!, projection.scan.next_cursor!)}>读取下一页反链</button>}
      {!listOnly && <ConstellationGraph fitAvailableHeight toolbarActions={<><h3>关系图与列表</h3>{graphActions}</>}
        key={`${projection.center.document_id}:${projection.center.version}:${projection.snapshot_sha256}`}
        nodes={visibleNodes.map(graphNode)} layoutNodes={projection.nodes.map(graphNode)} edges={visibleEdges.map(relationGraphEdge)}
        centerId={projection.nodes.find(node => node.reference.kind === "document" && node.reference.document_id === projection.center.document_id && node.reference.version === projection.center.version && !node.reference.block_id)?.key ?? null}
        onOpen={id => { const node = visibleNodes.find(item => item.key === id); if (node?.status === "resolved") void follow(node.reference); }}/>}
        <div className="relation-summary">
          <p>{visibleNodes.length} 个节点 · {visibleEdges.length} 条关系{filtersActive ? "（已筛选）" : ""}
            {projection.scan.next_cursor ? " · 还有更多关系可加载" : null}
            {projection.unsupported_sources.length ? " · 暂不能读取的来源 "+projection.unsupported_sources.length : null}
          </p>
          <details><summary>关系对象与扫描详情</summary>
          <p>当前文档：{displayReference({kind:"document",document_id:projection.center.document_id,version:projection.center.version})}</p>
          <p>已检查 {projection.scan.scanned} 项来源{projection.scan.complete ? "，这一范围扫描完成" : ""}。{projection.scan.next_cursor ? "还有更多关系可加载" : "本次已无更多分页"}。暂不能读取的来源 {projection.unsupported_sources.length}</p><p>中心文档：第 {projection.center.version} 版</p><p>固定内容指纹：{projection.snapshot_sha256}</p><p>列表加载位置：{projection.scan.next_cursor ?? "已到末尾"}</p></details>
        </div>
       <p className="stitch-relations-evidence-note">关系来源仅供追溯，结论需单独核对。{unknownProvenanceCount>0? ` 已加载关系中 ${unknownProvenanceCount} 条来源未登记。`:null}{unavailableNodeCount>0? ` 已加载固定对象中 ${unavailableNodeCount} 个不可用（当前显示 ${visibleUnavailableCount} 个），不会改用最新对象。`:null}</p>
       <details className="stitch-relations-filter-options" open={filterOptionsOpen} onToggle={event=>setFilterOptionsOpen(event.currentTarget.open)}><summary>筛选当前关系{filtersActive?" · 已启用筛选":""} · {visibleEdges.length} 条</summary><fieldset className="stitch-relations-filters"><legend>当前页局部关系筛选</legend>
         <AaosSelect label="筛选关系方向" value={directionFilter} onValueChange={setDirectionFilter} options={[{value:"all",label:"全部方向"},{value:"outgoing",label:"出链"},{value:"backlink",label:"反链"}]}/>
         <AaosSelect label="筛选关系类型" value={relationFilter} onValueChange={setRelationFilter} options={[{value:"all",label:"全部关系"},...(["related","supports","contradicts","depends_on"] as const).map(value=>({value,label:relationKindLabels[value]}))]}/>
         <AaosSelect label="筛选关联对象类型" value={objectFilter} onValueChange={setObjectFilter} options={[{value:"all",label:"全部对象"},{value:"document",label:"文档"},{value:"source",label:"来源原件"},{value:"knowledge",label:"知识"}]}/>
         <AaosSelect<"all"|RelationProvenanceKind> label="筛选关系由来" value={provenanceFilter} onValueChange={setProvenanceFilter} options={[{value:"all",label:"全部由来"},...(["human_declared","imported","ai_inferred","unknown"] as const).map(value=>({value,label:provenanceLabels[value]}))]}/>
         <button type="button" onClick={() => { setDirectionFilter("all"); setRelationFilter("all"); setObjectFilter("all"); setProvenanceFilter("all"); }}>重置关系筛选</button><p aria-live="polite">当前页显示 {visibleEdges.length} / {projection.edges.length} 条关系；筛选仅作用于已加载的固定版本关系，未查询全库。</p></fieldset></details>
      <ul aria-label="同版本关系列表">{visibleEdges.map((e, i) => {const from={kind:"document" as const,document_id:e.source_snapshot.document_id,version:e.source_snapshot.version};const target=e.direction==="backlink"?(projection.nodes.find(n=>n.key===e.from)?.reference??from):e.relation.target;const resolved=projection.nodes.find(n=>sameReference(n.reference,target))?.status;const sourceUnavailable=projection.nodes.some(n=>sameReference(n.reference,from)&&n.status==="unavailable");return <li key={e.id+i} data-context-surface="relation-edge" data-context-identity={JSON.stringify([projection.snapshot_sha256,e.id,from,target])}>{e.direction==="backlink"?"反链":"出链"} · {relationKindLabels[e.relation.kind]} · {e.relation.label}{e.origin==="collection_property"?" · 集合中的关系":""} <span className="stitch-relation-evidence-state">{provenanceLabels[e.provenance?.kind??"unknown"]} · {resolved==="resolved"?"固定目标可读取":resolved==="unavailable"?"固定目标不可用":"固定目标尚未核对"}</span> · 来源 <button data-context-command="source" data-context-label="打开关系来源" data-context-reason="固定来源不可用" disabled={sourceUnavailable} onClick={()=>void follow(from)}>{displayReference(from)}</button><button data-context-command={resolved==="resolved"?"open":undefined} disabled={resolved==="unavailable"} title={resolved==="unavailable"?"固定目标不可用；刷新关系后重试":undefined} onClick={()=>void follow(target)}>打开关联内容：{displayReference(target)}</button><details><summary data-context-command="details">关系来源与对象详情</summary><p>关系由来：{provenanceLabels[e.provenance?.kind ?? "unknown"]}</p><p>来源：{label(from)}</p><p>目标：{label(target)}</p>{e.origin==="collection_property"?<p>来自集合记录</p>:null}</details></li>;})}</ul>{!projection.edges.length && <p>此页没有关系记录；仅限上述扫描范围。</p>}{projection.edges.length > 0 && !visibleEdges.length && <p>当前筛选没有匹配关系；已加载关系仍保留，可重置筛选。</p>}{listOnly?nodeIndex:<details className="stitch-relations-node-index" open={nodeIndexOpen} onToggle={event=>setNodeIndexOpen(event.currentTarget.open)}><summary>关系节点与固定对象 · {visibleNodes.length} 个{visibleUnavailableCount>0?` · ${visibleUnavailableCount} 个不可用`:""}</summary>{nodeIndex}</details>}</>}
      </section>
      <aside ref={relationTools} tabIndex={-1} className="stitch-relations-tools" aria-label="关系对象与编辑工具">
        <button type="button" className="stitch-relations-dock-jump" onClick={()=>jumpToPanel(relationStage.current)}>返回关系图与列表</button>
        <section className="stitch-relations-card"><header><h3>文档与草稿</h3></header>{documentChoices}{cursor && <button onClick={() => void list("more")}>加载更多文档</button>}</section>
        <details className="stitch-relations-card" open={relationEditorOpen} onToggle={event=>setRelationEditorOpen(event.currentTarget.open)}><summary>编辑当前对象关系{formDirty?" · 有未提交输入":""}</summary><fieldset disabled={busy || !documentLease.canWrite || b.unsupported || !!history}><legend>关系编辑</legend><label>关系类型<select value={kind} onChange={e => setKind(e.target.value as RelationDto["kind"])}>{(["related", "supports", "contradicts", "depends_on"] as const).map(x => <option key={x} value={x}>{relationKindLabels[x]}</option>)}</select></label><label>关系说明<input value={relationLabel} onChange={e => setRelationLabel(e.target.value)}/></label>
          <button type="button" onClick={() => setPickingTarget(true)}>选择关联对象</button>
          {pickingTarget ? <><ObjectReferencePicker disabled={busy || !documentLease.canWrite || b.unsupported || !!history} onPick={chooseTarget}/><button type="button" onClick={() => setPickingTarget(false)}>取消对象选择</button></> : null}
          {targetId ? <p>当前目标：{targetKind==="document"?Number.isSafeInteger(Number(targetVersion))&&Number(targetVersion)>0?displayReference({kind:"document",document_id:targetId,version:Number(targetVersion),...(block?{block_id:block}:{})}):"文档（版本待填写）":displayReference(targetKind==="source"?{kind:"source",source_id:targetId,sha256:sha}:{kind:"knowledge",knowledge_id:targetId})}；尚未加入关系草稿。</p> : <p>从已保存内容选择对象；也可展开下方高级选项手动定位。</p>}
          <details><summary>手动指定对象</summary><p>高级定位：请填写准确的对象编号、文档版本或原件文件指纹。加入草稿后仍需保存并核对，不会自动改用其他对象。</p><label>目标类型<select value={targetKind} onChange={e => setTargetKind(e.target.value as ObjectReferenceDto["kind"])}><option value="document">文档</option><option value="source">来源原件</option><option value="knowledge">知识</option></select></label><label>目标对象ID<input value={targetId} onChange={e => setTargetId(e.target.value)}/></label>{targetKind === "document" && <><label>固定目标版本<input value={targetVersion} onChange={e => setTargetVersion(e.target.value)}/></label><label>目标段落编号<input value={block} onChange={e => setBlock(e.target.value)}/></label></>}{targetKind === "source" && <label>来源文件指纹<input value={sha} onChange={e => setSha(e.target.value)}/></label>}</details><button onClick={add}>加入关系草稿</button><button onClick={clearForm}>取消未提交关系</button>
      <ul aria-label="关系草稿">{shown.map((r,i) => <li key={r.id}>{relationKindLabels[r.kind]} · {r.label} · {displayReference(r.target)}{identityDetails(r.target)} <label><input type="checkbox" aria-label={`嵌入呈现 第 ${i+1} 条关系`} checked={r.presentation === "embed"} onChange={event => change(b.relations.map(item => { if (item.id !== r.id) return item; const next = { ...item }; if (event.target.checked) next.presentation = "embed"; else delete next.presentation; return next; }))}/>在文档中显示固定嵌入</label> <button onClick={() => change(b.relations.filter(x => x.id !== r.id))} aria-label={`删除第 ${i+1} 条关系`}>删除</button></li>)}</ul></fieldset></details>
        {b.base && !history && !b.unsupported && <RelationProposalPanel
          key={`${b.base.document_id}:${b.base.version}:${b.base.content_sha256}`} source={b.base}
          enabled={!busy && !formDirty && !b.attempt && documentLease.canWrite} onAdopt={adopt}/>}
        <details className="stitch-relations-card"><summary>历史与只读比较</summary><div className="stitch-relations-history"><label>历史版本<input value={version} onChange={e => setVersion(e.target.value)}/></label><button disabled={!b.base || busy} title={!b.base?"需要先打开或保存一份文档":undefined} onClick={() => void readHistory()}>读取历史关系（只读）</button></div></details>
        <details className="stitch-relations-card"><summary>关系保存与能力范围</summary><p>文档关系由本地知识库保存；图形和列表展示同一份已保存内容。学术检索与图谱增强尚未接入。</p></details>
        {b.unsupported && <details><summary>保留的原始文档（只读）</summary><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{JSON.stringify(b.envelope, null, 2)}</pre></details>}
        {original && <details open><summary>已核对本地原件</summary><p>{original.name} · {original.media_type} · {original.sha256}；原件字节已读取，不执行附件。</p></details>}
      </aside>
    </div>
    {renderCollection ? <details className="stitch-relations-collection" aria-label="保存版集合与关系属性"><summary>集合属性与视图</summary>{renderCollection?.(history ?? b.base, history ? object(history.editor_json) : b.envelope, next=>{if(b.unsupported || history || !documentLease.canWrite)return;b.envelope=structuredClone(next);b.serial++;b.dirty=true;publish();},setCollectionPending,busy || !documentLease.canWrite || b.unsupported || !!history)}</details> : null}
    </>}
    <AaosDialog onCloseAutoFocus={event => { event.preventDefault(); focusVisibleTarget(switchOpener.current,section.current); switchOpener.current=null; }} open={!!pending} title="保留关系草稿后切换" description="草稿只在本页保留，关闭前请保存。" onOpenChange={v => { if (!v) setPending(null); }}><button onClick={() => setPending(null)}>取消切换</button><button onClick={() => pending && void open(pending.key,pending.expected)}>保留草稿并切换</button></AaosDialog>
  </section>
  </>;
}

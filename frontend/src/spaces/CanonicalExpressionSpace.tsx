import { useResourceLanding } from "../presentation/personalAssetVisit";
import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { documentWriteFailure, useDocumentWriteLease } from "../workspace/documentSessions";
import { useDraftOwner } from "../workspace/draftProtection";
import { useDraftRecoverySource } from "../workspace/draftRecovery";
import { focusVisibleTarget } from "../presentation/focus";
import { useCallback, useEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { DocumentDto, DocumentsListDto, DocumentSummaryDto, DocumentExportDto, SourcesListDto, SourceDto, OriginalDto, SearchDto, KnowledgeDto } from "../api/generated/core-contract";
import type { RecordView, RecordPage } from "../api/generated/teaching-contract";
import { CanonicalExpressionBoard } from "../components/CanonicalExpressionBoard";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import "./stitch-expression.css";
import { parseExpressionDocument, validExpressionMedia } from "../presentation/expression";
import type { ExpressionDocument, ExpressionMedia, ExpressionNode } from "../presentation/expression";
import { AaosDialog } from "../design-system/AaosPrimitives";
import { PageHeader, Toolbar } from "../design-system/shell";
import { MediaReader } from "../components/MediaReader";
import { sha256 } from "../presentation/exchangeProof";
import { stateLabel } from "../presentation/labels";
import type { ObjectTrailLevel } from "../components/NavTrail";
type Buffer = {
    value: ExpressionDocument;
    base: DocumentDto | null;
    envelope: Record<string, unknown>;
    dirty: boolean;
    serial: number;
    attempt?: Attempt;
};
type Attempt = {
    operation: "document_create" | "document_draft";
    payload: Record<string, unknown>;
    editor: unknown;
    serial: number;
};
const blank = (): ExpressionDocument => ({ schema: "archeaxis.expression/v1", nodes: [], edges: [] });
function object(v: unknown): Record<string, unknown> {
    if (!v || typeof v !== "object" || Array.isArray(v))
        throw new Error("对象响应无效");
    return v as Record<string, unknown>;
}
function decode(d: DocumentDto): ExpressionDocument {
    const e = object(d.editor_json), a = object(e.attrs), v = object(a.archeaxis_expression);
    if (!parseExpressionDocument(v))
        throw new Error("此文档不是可编辑的表达对象；未转换原文");
    return structuredClone(v) as unknown as ExpressionDocument;
}
type CheckState = "verified" | "ordinary" | "unsupported" | "unavailable" | "changed";
function listPin(d: DocumentSummaryDto) { return JSON.stringify([d.document_id,d.version,d.content_sha256]); }
function sameListPin(row:DocumentSummaryDto|undefined,doc:DocumentDto|null) {
    return !!row && !!doc && row.document_id===doc.document_id && row.version===doc.version && !!row.content_sha256 && row.content_sha256===doc.content_sha256;
}
function classifyDoc(d:DocumentDto):CheckState {
    try {
        const editor=object(d.editor_json);
        if(editor.attrs==null)return "ordinary";
        const attrs=object(editor.attrs);
        if(!Object.hasOwn(attrs,"archeaxis_expression"))return "ordinary";
        decode(d);
        return "verified";
    } catch {return "unsupported";}
}
const checkLabel:Record<CheckState,string>={verified:"已核对表达",ordinary:"非表达文档 · 只读原文",unsupported:"表达格式待核对 · 只读原文",unavailable:"读取未完成 · 可重试",changed:"版本已变化 · 请刷新"};
function encode(b: Buffer) { const e = structuredClone(b.envelope); return { ...e, attrs: { ...(e.attrs ? object(e.attrs) : {}), archeaxis_expression: structuredClone(b.value) } }; }
function canonical(v: unknown): unknown { return Array.isArray(v) ? v.map(canonical) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, canonical(x)])) : v; }
function same(a: unknown, b: unknown) { return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b)); }
async function original(m: ExpressionMedia): Promise<Uint8Array> {
    if (!validExpressionMedia(m))
        throw new Error("此媒体类型仅保留引用，不执行或渲染");
    const o = await coreCommand<OriginalDto>("source_original", { source_id: m.source_id });
    if (o.source_id !== m.source_id || o.sha256 !== m.sha256 || o.media_type !== m.media_type)
        throw new Error("来源身份、SHA 或 MIME 不符");
    const bytes = Uint8Array.from(atob(o.content_base64), c => c.charCodeAt(0));
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).map(x => x.toString(16).padStart(2, "0")).join("");
    if (digest !== m.sha256)
        throw new Error("原件内容校验失败");
    return bytes;
}
function CasMedia({ media }: {
    media: ExpressionMedia;
}) {
    const [bytes, setBytes] = useState<Uint8Array | null>(null), [url, setUrl] = useState(""), [failure, setFailure] = useState("");
    useEffect(() => {
        let live = true, owned = "";
        setBytes(null);
        setUrl("");
        setFailure("");
        original(media).then(b => {
            if (!live)
                return;
            setBytes(b);
            if (media.media_type.startsWith("image/")) {
                owned = URL.createObjectURL(new Blob([b.slice().buffer], { type: media.media_type }));
                setUrl(owned);
            }
        }).catch(() => {
            if (live)
                setFailure("媒体读取或校验未完成；保留引用，未播放。");
        });
        return () => {
            live = false;
            if (owned)
                URL.revokeObjectURL(owned);
        };
    }, [media.source_id, media.sha256, media.media_type]);
    return failure ? <span role="status">{failure}</span> : url ? <img src={url} alt="本地保存的原件" style={{ maxWidth: "100%", maxHeight: "100%" }}/> : bytes ? <MediaReader bytes={bytes} mediaType={media.media_type}/> : <span>读取本地原件…</span>;
}
/** Canonical Document persistence; editing a board never grants an engine capability. */
export function CanonicalExpressionSpace({ onTrail, onOpenCapability, headerInParent=false }: {
    /** The retained learning page supplies the single fixed page heading. */
    headerInParent?: boolean;
    onTrail?: (levels: readonly ObjectTrailLevel[]) => void;
    onOpenCapability?: (id: string) => void;
}) {
    const section = useRef<HTMLElement>(null), pendingBoard = useRef(false), switchOpener=useRef<HTMLElement|null>(null);
    const historyEpoch = useRef(0);
    // Separate intent clocks: multiple reads can target the same canvas and draft serial.
    const searchIntent=useRef(0), choiceIntent=useRef(0), bindingIntent=useRef(0);
    const pendingBinding=useRef<number|null>(null), queryRef=useRef("");
    const [fault, setFault] = useState<{ cause: unknown }>();
    const [boardPending, setBoardPending] = useState(false);
    const [focusedBoard,setFocusedBoard]=useState(false);
    const [creatingBoard, setCreatingBoard] = useState(false);
    const buffers = useRef(new Map<string, Buffer>()), active = useRef("new"), epoch = useRef(0), lock = useRef(false), listLock = useRef(false), mounted = useRef(true);
    if (!buffers.current.size)
        buffers.current.set("new", { value: blank(), base: null, envelope: { type: "doc", content: [] }, dirty: false, serial: 0 });
    const [documentSnapshotCount,setDocumentSnapshotCount]=useState<number|null>(null);
    const [, redraw] = useState(0), [rows, setRows] = useState<DocumentSummaryDto[]>([]), [cursor, setCursor] = useState<string | null>(null), [loading, setLoading] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState("读取已保存表达文档…"), [failed, setFailed] = useState(false), [pending, setPending] = useState<{ key: string; row?: DocumentSummaryDto } | null>(null), [history, setHistory] = useState<DocumentDto | null>(null), [unsupported, setUnsupported] = useState<DocumentDto | null>(null), [version, setVersion] = useState("1");
    const [checks,setChecks]=useState<Record<string,CheckState>>({});
    const [checking,setChecking]=useState(false);const checkLock=useRef(false);
    const [sources, setSources] = useState<SourceDto[]>([]), [sourceId, setSourceId] = useState(""), [query, setQuery] = useState(""), [knowledgeRows, setKnowledgeRows] = useState<SearchDto["items"]>([]), [courses, setCourses] = useState<{
        manifest_id: string;
        title: string;
        stale: boolean;
    }[]>([]), [proposals, setProposals] = useState<RecordView[]>([]);
    const [searching,setSearching]=useState(false), [loadingChoices,setLoadingChoices]=useState(false), [bindingPending,setBindingPending]=useState(false);
    const b = buffers.current.get(active.current)!;
    const documentLease=useDocumentWriteLease(b.base?.document_id);
    // Keep only the latest removal, scoped to the exact unsaved buffer.
    const removal=useRef<{owner:Buffer; serial:number; after:ExpressionDocument; before:ExpressionDocument; dirty:boolean} | null>(null);
    useEffect(()=>{
        const last=removal.current;
        if (last && (last.owner!==b || last.serial!==b.serial || b.value!==last.after ||
            !documentLease.canWrite || history || b.attempt || !b.dirty)) removal.current=null;
    },[b,b.serial,b.value,documentLease.canWrite,history,b.attempt,b.dirty]);
    const contextEditable=useRef(false);
    contextEditable.current=!history&&!busy&&documentLease.canWrite;
    const dirtyOwner=useDraftOwner("expression");
    useDraftRecoverySource(dirtyOwner, "表达草稿", () => [...new Set(buffers.current.values())].filter(value => value.dirty || value.attempt).map(value => ({
        label: `表达 · ${documentDisplayTitle(value.base?.title ?? "未命名草稿")}`, text: JSON.stringify({ editor_json: encode(value), ...(value.attempt ? { pending_save: value.attempt.editor } : {}) }, null, 2),
    })));
    function publish() { const dirty = [...buffers.current.values()].some(x => x.dirty || x.attempt) || lock.current || pendingBoard.current; window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: {owner:dirtyOwner,dirty} })); redraw(x => x + 1); }
    const pendingChanged = useCallback((value: boolean) => {
        if (!mounted.current)
            return;
        if (value) historyEpoch.current++;
        pendingBoard.current = value;
        setBoardPending(value);
        publish();
    }, []);
    function note(text: string, error = false, cause?: unknown) {
        if (mounted.current) {
            setMessage(text);
            setFailed(error);
            setFault(error && cause != null ? { cause } : undefined);
        }
    }
    useEffect(() => { mounted.current = true; void list(false); return () => { mounted.current = false; epoch.current++; window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: {owner:dirtyOwner,dirty:false} })); }; }, []);
    useEffect(() => { onTrail?.([{ id: "page:21", label: "表达工作区", region: "expression" }, ...(b.base ? [{ id: b.base.document_id, label: documentDisplayTitle(b.base.title), region: "expression" }] : [])]); }, [b.base?.document_id, onTrail]);
    async function list(more: boolean) {
        if (listLock.current)
            return;
        listLock.current = true;
        setLoading(true);
        try {
            const result = await coreCommand<DocumentsListDto>("documents_list", more && cursor ? { cursor } : {});
            if (!mounted.current)
                return;
            setRows(old => more ? [...old, ...result.documents.filter(v => !old.some(o => o.document_id === v.document_id))] : result.documents);
            setCursor(result.next_cursor);
            setDocumentSnapshotCount(result.snapshot_count);
            note("文档列表已更新，打开时会核对表达格式。");
        }
        catch (cause) {
            note("文档列表读取失败，请刷新文档。", true, cause);
        }
        finally {
            listLock.current = false;
            if (mounted.current)
                setLoading(false);
        }
    }
    function checkState(row:DocumentSummaryDto):CheckState|undefined {
        const cached=buffers.current.get(row.document_id)?.base;
        return sameListPin(row,cached??null)?"verified":checks[listPin(row)];
    }
    function markCheck(row:DocumentSummaryDto|undefined,state:CheckState) {
        if(row&&mounted.current)setChecks(previous=>({...previous,[listPin(row)]:state}));
    }
    async function checkVisible() {
        if(checkLock.current)return;
        const candidates=rows.filter(row=>!checkState(row)).slice(0,12);
        if(!candidates.length)return;
        checkLock.current=true;setChecking(true);
        try {
            for(const row of candidates){
                if(!mounted.current)break;
                try {
                    const doc=await coreCommand<DocumentDto>("document_get",{document_id:row.document_id});
                    markCheck(row,sameListPin(row,doc)?classifyDoc(doc):"changed");
                } catch { markCheck(row,"unavailable"); }
            }
        } finally {checkLock.current=false;if(mounted.current)setChecking(false);}
    }
    function change(v:ExpressionDocument) {
        if (!documentLease.canWrite) return;
        const current=buffers.current.get(active.current)!;
        const before=current.value,dirty=current.dirty;
        const removing=before.nodes.length>v.nodes.length || before.edges.length>v.edges.length;
        current.value=structuredClone(v);
        current.dirty=true;
        current.serial++;
        removal.current=removing && !current.attempt && !lock.current
            ? {owner:current,serial:current.serial,before,after:current.value,dirty} : null;
        historyEpoch.current++;
        setHistory(null);
        publish();
    }
    function undoRemoval() {
        const last=removal.current;
        if (!last || !documentLease.canWrite || busy || lock.current || history || pendingBoard.current ||
            bindingPending || b.attempt || buffers.current.get(active.current)!==last.owner ||
            last.owner!==b || b.value!==last.after || b.serial!==last.serial) return;
        removal.current=null;
        b.value=last.before;
        b.dirty=last.dirty;
        b.serial++;
        historyEpoch.current++;
        publish();
        note("已撤销删除，画布已回到删除前的状态。");
        section.current?.querySelector<HTMLElement>(".expression-viewport")?.focus({preventScroll:true});
    }
    function capabilityNote(field: "animation_note" | "simulation_note" | "spatial_note", text: string) {
        if (new TextEncoder().encode(text).length > 4096) {
            note("能力说明超出 4096 UTF-8 字节；原说明与其他能力数据保留。", true);
            return;
        }
        const next = structuredClone(b.value);
        next.capability_metadata = { ...next.capability_metadata, [field]: text };
        if (!parseExpressionDocument(next)) {
            note("能力说明超过整体 16 KiB 或结构限制；未改变原有数据。", true);
            return;
        }
        change(next);
        note("能力说明已修改，尚未保存；生成引擎尚未接入。");
    }
    function cancelBinding() {
        bindingIntent.current++;
        pendingBinding.current=null;
        setBindingPending(false);
    }
    function resetContextReads() {
        searchIntent.current++;choiceIntent.current++;cancelBinding();
        setSearching(false);setLoadingChoices(false);
        setKnowledgeRows([]);setCourses([]);setProposals([]);
    }
    const assetRequest=useResourceLanding("21");
    useEffect(()=>{
        if (assetRequest?.kind!=="document") return;
        const {row}=assetRequest, retained=buffers.current.get(row.document_id);
        if (b.dirty || b.attempt || pendingBoard.current || lock.current || retained?.dirty || retained?.attempt) {
            note("画布仍有未处理的输入，已保留原草稿。",true); return;
        }
        let current=true;
        setFocusedBoard(false);
        void open(row.document_id,row,()=>current);
        return ()=>{current=false;};
    },[assetRequest]);
    async function open(key: string, row?: DocumentSummaryDto, current?:()=>boolean) {
        const request = ++epoch.current, priorKey = active.current, priorSerial = buffers.current.get(priorKey)!.serial;
        resetContextReads();
        setPending(null);
        setHistory(null);
        setUnsupported(null);
        if (key === "__new") {
            setCreatingBoard(true);
            const id = `local_${crypto.randomUUID()}`;
            buffers.current.set(id, { value: blank(), base: null, envelope: { type: "doc", content: [] }, dirty: false, serial: 0 });
            active.current = id;
            publish();
            return;
        }
        const cached = buffers.current.get(key);
        const matches = (doc: DocumentDto | null) => sameListPin(row,doc);
        if (!current && cached && (cached.dirty || cached.attempt || matches(cached.base))) {
            active.current = key;
            publish();
            if (!matches(cached.base)) note("列表版本已变化，已保留原版本的本地草稿，请先核对。", true);
            else note(cached.dirty || cached.attempt ? "已回到保留的本地草稿。" : "已回到打开的表达对象。");
            return;
        }
        let received: DocumentDto | null = null;
        try {
            const doc = await coreCommand<DocumentDto>("document_get", { document_id: key });
            if (current && !current()) return;
            if (!matches(doc)) {
                if (request === epoch.current) markCheck(row,"changed");
                if (request === epoch.current) note("列表版本或内容已变化，请刷新文档后再打开。", true, new Error("expression list binding mismatch"));
                return;
            }
            received = doc;
            if(request===epoch.current)markCheck(row,classifyDoc(doc));
            const value = decode(doc);
            if (request !== epoch.current || !mounted.current)
                return;
            if (active.current !== priorKey || buffers.current.get(priorKey)?.serial !== priorSerial) {
                note("读取已完成，期间新增编辑仍保留；请重新选择对象。");
                return;
            }
            buffers.current.set(key, { value, base: doc, envelope: structuredClone(object(doc.editor_json)), dirty: false, serial: 0 });
            active.current = key;
            publish();
            note("表达对象已读取。");
        }
        catch (cause) {
            if (request === epoch.current && mounted.current) {
                if (received)
                    setUnsupported(received);
                else markCheck(row,"unavailable");
                if(received && classifyDoc(received)==="ordinary")note("这是普通文档，原始文档仅只读查看；未改变当前表达草稿。");
                else note(received ? "无法读取此表达对象，草稿已保留，原始文档仅只读查看。" : "表达对象读取失败，当前草稿已保留。", true, cause);
            }
        }
    }
    function requestOpen(key: string, opener?:HTMLElement) {
        if (pendingBoard.current) {
            note("先完成或取消位置／连线编辑；当前输入保留。", true);
            return;
        }
        if (lock.current)
            return;
        const row = key === "__new" ? undefined : rows.find(item => item.document_id === key);
        if (b.dirty || b.attempt) {
            switchOpener.current=opener ?? (document.activeElement instanceof HTMLElement?document.activeElement:null);
            setPending({ key, row });
        }
        else
            void open(key, row);
    }
    async function validateContext(value: ExpressionDocument) {
        const context = value.context;
        if (!context)
            return;
        const k = context.knowledge_id ? await coreCommand<KnowledgeDto>("knowledge_get", { id: context.knowledge_id }) : null;
        if (k && k.knowledge_id !== context.knowledge_id)
            throw new Error("知识真实身份不匹配");
        if (context.course_id) {
            const course = object(await coreCommand("course_get", { course_id: context.course_id })), manifest = object(course.manifest);
            if (manifest.manifest_id !== context.course_id || !Array.isArray(course.bindings))
                throw new Error("课程真实身份无效");
            if (k && !course.bindings.some(x => { const v = object(x); return v.knowledge_id === k.knowledge_id && v.knowledge_version === k.knowledge_id; }))
                throw new Error("课程与显式知识绑定不匹配");
        }
        if (context.teaching_record_id) {
            const v = await coreCommand<RecordView>("teaching_get", { record_id: context.teaching_record_id });
            if (v.record.record_id !== context.teaching_record_id || v.withdrawn || !["proposal", "revision", "delivery"].includes(v.record.kind) || (k && (v.record.knowledge_id !== k.knowledge_id || v.record.knowledge_version !== k.knowledge_id)) || (context.course_id && v.record.course_id && v.record.course_id !== context.course_id))
                throw new Error("教学引用撤回或显式上下文不匹配");
        }
    }
    async function save() {try{await documentLease.write(saveExpression);}catch(error){note(documentWriteFailure(error),true);}}
    async function saveExpression() {
        if (pendingBinding.current!==null) {
            note("请先核对或取消当前上下文选择；尚未发送旧草稿。",true);
            return;
        }
        if (pendingBoard.current) {
            note("未发送旧画布，请先完成或取消位置、连线编辑。", true);
            return;
        }
        if (lock.current)
            return;
        lock.current = true;
        setBusy(true);
        publish();
        const key = active.current, current = buffers.current.get(key)!;
        try {
            const attempt = current.attempt ?? (() => { const editor = encode(current); return { operation: current.base ? "document_draft" as const : "document_create" as const, payload: current.base ? { document_id: current.base.document_id, body: { expected_version: current.base.version, editor_json: editor } } : { body: { create_request_id: `expression_${crypto.randomUUID()}`, title: "表达工作区", editor_json: editor } }, editor, serial: current.serial }; })();
            current.attempt = attempt;
            await validateContext(object(object(attempt.editor).attrs).archeaxis_expression as ExpressionDocument);
            const saved = await coreCommand<DocumentDto>(attempt.operation, attempt.payload);
            if (current.base && saved.document_id !== current.base.document_id)
                throw new Error("保存身份不一致");
            const readback = await coreCommand<DocumentDto>("document_get", { document_id: saved.document_id });
            if (readback.document_id !== saved.document_id || readback.version !== saved.version || !saved.content_sha256 || readback.content_sha256 !== saved.content_sha256 || !same(readback.editor_json, attempt.editor))
                throw new Error("保存读回不一致");
            current.base = readback;
            buffers.current.set(readback.document_id, current);
            current.envelope = structuredClone(object(readback.editor_json));
            current.attempt = undefined;
            current.dirty = current.serial !== attempt.serial;
            if (!current.dirty)
                current.value = decode(readback);
            if (mounted.current) {
                setRows(old => [readback, ...old.filter(r => r.document_id !== readback.document_id)]);
                note(current.dirty ? "已保存发送时的版本；随后编辑仍是未保存草稿。" : "表达草稿已保存并读回核对。");
            }
        }
        catch (cause) {
            note("保存未确认，草稿和原请求已保留，请先核对最新版本再重试。", true, cause);
        }
        finally {
            lock.current = false;
            if (mounted.current) {
                setBusy(false);
                publish();
            }
        }
    }
    async function reconcileSave() {
        if (!b.base || lock.current || pendingBoard.current)
            return;
        const key = active.current, current = buffers.current.get(key)!, id = current.base!.document_id;
        lock.current = true;
        setBusy(true);
        publish();
        try {
            const d = await coreCommand<DocumentDto>("document_get", { document_id: id });
            if (d.document_id !== id || d.version < current.base!.version || (d.version === current.base!.version && d.content_sha256 !== current.base!.content_sha256))
                throw new Error("读回身份不符");
            decode(d);
            const attempt = current.attempt;
            if (attempt?.operation === "document_draft" && d.version === current.base!.version + 1 && same(d.editor_json, attempt.editor)) {
                current.base = d;
                current.envelope = structuredClone(object(d.editor_json));
                current.attempt = undefined;
                current.dirty = current.serial !== attempt.serial;
                if (!current.dirty)
                    current.value = decode(d);
                if (mounted.current) {
                    setRows(old => [d, ...old.filter(r => r.document_id !== id)]);
                    note("已从本地知识库读回，与上次保存一致；未另写版本，随后编辑仍保留。");
                }
            }
            else if (d.version === current.base!.version) {
                note("保存版本未变，草稿已保留，可重试原请求。");
            }
            else if (mounted.current) {
                setUnsupported(d);
                note("发现新版本，请对照只读原文，草稿和原版本均保留。", true);
            }
        }
        catch (cause) {
            note("最新保存版本核对失败；当前草稿保留。", true, cause);
        }
        finally {
            lock.current = false;
            if (mounted.current) {
                setBusy(false);
                publish();
            }
        }
    }
    async function readHistory() {
        const sequence = ++historyEpoch.current;
        if (pendingBinding.current!==null) cancelBinding();
        if (pendingBoard.current) {
            note("先完成或取消位置／连线编辑；历史读取未改变当前输入。", true);
            return;
        }
        if (!b.base)
            return;
        const id = b.base.document_id, n = Number(version), request = epoch.current;
        if (!Number.isInteger(n) || n < 1 || n > b.base.version) {
            note("请输入已有的正整数版本。", true);
            return;
        }
        try {
            const d = await coreCommand<DocumentDto>("document_version", { document_id: id, version: n });
            if (d.document_id !== id || d.version !== n || (n === b.base.version && d.content_sha256 !== b.base.content_sha256))
                throw new Error("历史身份不符");
            decode(d);
            if (sequence === historyEpoch.current && request === epoch.current && mounted.current) {
                setHistory(d);
                note("历史只读；当前草稿未替换。");
            }
        }
        catch (cause) {
            if (sequence === historyEpoch.current && request === epoch.current)
                note("历史读取失败，当前草稿保留。", true, cause);
        }
    }
    async function exportSnapshot(format: "markdown" | "canvas") {
        if (!b.base || history || lock.current)
            return;
        lock.current = true;
        setBusy(true);
        publish();
        const base = b.base, request = epoch.current;
        try {
            const result = await coreCommand<DocumentExportDto>("document_export", { document_id: base.document_id, format });
            if (result.document_id !== base.document_id || result.version !== base.version)
                throw new Error("导出版本已变化");
            if (format === "canvas") {
                if (result.format !== "canvas" || result.source_revision !== base.source_revision || result.files.length !== 2
                    || result.files.some(file => file.media_type !== "application/json" || typeof file.content !== "string"))
                    throw new Error("画布导出文件或来源不符");
                const canvas = result.files.find(file => file.path === "document.canvas");
                const manifestFile = result.files.find(file => file.path === "manifest.json");
                if (!canvas || !manifestFile) throw new Error("画布导出文件不完整");
                const encoder = new TextEncoder(), bytes = encoder.encode(canvas.content);
                if (bytes.length > 24 * 1024 * 1024 || encoder.encode(manifestFile.content).length > 24 * 1024 * 1024)
                    throw new Error("画布导出文件超出大小限制");
                const manifest = object(JSON.parse(manifestFile.content));
                if (manifest.schema !== "archeaxis-canvas-export/v1" || manifest.reconstruction_scope !== "AUTHORED_EXPRESSION_STATIC_LAYOUT"
                    || !same(manifest.document, base) || !Array.isArray(manifest.loss)
                    || await sha256(bytes) !== manifest.canvas_sha256)
                    throw new Error("画布导出快照或指纹不符");
                const codes = new Set(manifest.loss.map(value => {
                    const loss = object(value);
                    if (typeof loss.code !== "string" || !loss.code || typeof loss.message !== "string" || !loss.message)
                        throw new Error("画布导出损失说明不完整");
                    return loss.code;
                }));
                if (request !== epoch.current || !mounted.current) return;
                const saved = object(await coreCommand("document_export_save", { document_id: base.document_id, format,
                    expected_version: base.version, expected_content_sha256: base.content_sha256 }));
                if (saved.document_id !== base.document_id || saved.version !== base.version || saved.format !== format
                    || typeof saved.directory !== "string" || !saved.directory.trim() || !Array.isArray(saved.files)
                    || saved.files.length !== 2 || !saved.files.includes("document.canvas") || !saved.files.includes("manifest.json"))
                    throw new Error("画布写出回执不符");
                const losses = [codes.has("integer_geometry") && "部分坐标或尺寸已取整。",
                    codes.has("media_reference_only") && "媒体仅保留引用。",
                    codes.has("snapshot_context_only") && "上下文仅保留在快照中。"].filter(Boolean).join("");
                if (request === epoch.current) note(`已导出 JSON Canvas 静态布局到产品资料目录 ${saved.directory}。${losses}${codes.size ? "损失详情见 manifest.json。" : ""}`);
                return;
            }
            const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], { type: "application/json" }));
            const a = document.createElement("a");
            a.href = url;
            a.download = `expression-${base.document_id}-v${base.version}-references.json`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 0);
            note("仅导出已保存版本的快照和媒体引用，未外发。");
        }
        catch (cause) {
            if (request === epoch.current) note(format === "canvas" ? "JSON Canvas 导出未确认；已保存版本与草稿仍保留。" : "导出失败或版本已变化，请核对版本后重试。", true, cause);
        }
        finally {
            lock.current = false;
            if (mounted.current) {
                setBusy(false);
                publish();
            }
        }
    }
    async function readSources() {
        try {
            const r = await coreCommand<SourcesListDto>("sources_list", {});
            if (mounted.current)
                setSources(r.sources);
        }
        catch (cause) {
            note("来源读取失败；未添加虚构媒体。", true, cause);
        }
    }
    async function addMedia(): Promise<ExpressionMedia | null> {
        if (pendingBoard.current) {
            note("先完成或取消位置／连线编辑；媒体尚未添加。", true);
            return null;
        }
        const key = active.current, serial = buffers.current.get(key)!.serial;
        const s = sources.find(x => x.source_id === sourceId);
        if (!s) {
            note("先从真实来源列表选择媒体。", true);
            return null;
        }
        try {
            const o = await coreCommand<OriginalDto>("source_original", { source_id: s.source_id });
            if (o.source_id !== s.source_id || o.sha256 !== s.sha256)
                throw new Error("来源不符");
            const m = { source_id: s.source_id, sha256: s.sha256, media_type: o.media_type as ExpressionMedia["media_type"] };
            await original(m);
            return key === active.current && serial === buffers.current.get(key)?.serial && mounted.current ? m : null;
        }
        catch (cause) {
            note("媒体不支持、来源或文件指纹核对失败；未添加。", true, cause);
            return null;
        }
    }
    function changeQuery(value:string) {
        queryRef.current=value;
        searchIntent.current++;
        setQuery(value);setSearching(false);setKnowledgeRows([]);
    }
    async function search() {
        const generation=++searchIntent.current, request=epoch.current, key=active.current, q=queryRef.current;
        const current=()=>mounted.current&&generation===searchIntent.current&&request===epoch.current&&key===active.current&&q===queryRef.current;
        setSearching(true);setKnowledgeRows([]);
        try {
            const r = await coreCommand<SearchDto>("search", { q });
            if (current()) setKnowledgeRows(r.items);
        }
        catch (cause) {
            if (current()) note("知识搜索失败。", true, cause);
        }
        finally {
            if (current()) setSearching(false);
        }
    }
    async function contextChoices() {
        const generation=++choiceIntent.current, request=epoch.current, key=active.current;
        const current=()=>mounted.current&&generation===choiceIntent.current&&request===epoch.current&&key===active.current;
        setLoadingChoices(true);setCourses([]);setProposals([]);
        try {
            const [c, t] = await Promise.all([coreCommand("course_list", {}), coreCommand<RecordPage>("teaching_list", {})]);
            const rows = object(c).items;
            if (!Array.isArray(rows))
                throw new Error("课程目录无效");
            if (current()) {
                setCourses(rows as typeof courses);
                setProposals(t.items.filter(v => !v.withdrawn && ["proposal", "revision", "delivery"].includes(v.record.kind)));
            }
        }
        catch (cause) {
            if (current()) note("课程或方案未能读取，请重试。", true, cause);
        }
        finally {
            if (current()) setLoadingChoices(false);
        }
    }
    async function selectContext(field: "knowledge_id" | "course_id" | "teaching_record_id", id: string) {
        if(!contextEditable.current||lock.current||pendingBoard.current)return;
        const generation=++bindingIntent.current, request=epoch.current, history=historyEpoch.current;
        const key = active.current, current = buffers.current.get(key)!, serial = current.serial, base = current.base, attempt=current.attempt, next = structuredClone(current.value);
        const latest=()=>mounted.current&&generation===bindingIntent.current&&request===epoch.current&&key===active.current;
        const safe=()=>latest()&&buffers.current.get(key)===current&&serial===current.serial&&base===current.base&&attempt===current.attempt&&history===historyEpoch.current&&
            contextEditable.current&&!lock.current&&!pendingBoard.current;
        pendingBinding.current=generation;setBindingPending(true);
        next.context = { ...next.context, [field]: id || null };
        if (field === "knowledge_id") {
            next.context.course_id = null;
            next.context.teaching_record_id = null;
        }
        if (field === "course_id")
            next.context.teaching_record_id = null;
        try {
            await validateContext(next);
            if (safe()) {
                change(next);
                note("上下文真实身份已核对；尚未保存。");
            } else if (latest()) {
                note("核对期间草稿或历史状态已变化；保留原绑定，请重新明确选择。");
            }
        }
        catch (cause) {
            if (safe()) note("上下文不匹配或读取失败；未改变草稿绑定。", true, cause);
            else if (latest()) note("核对期间草稿或历史状态已变化；保留原绑定，请重新明确选择。");
        }
        finally {
            if (mounted.current&&pendingBinding.current===generation) {
                pendingBinding.current=null;setBindingPending(false);
            }
        }
    }
    const shown = history ? decode(history) : b.value;
    const showBoard = creatingBoard || !!b.base || !!history || b.dirty || boardPending;
    const compactDirectory=!showBoard && !unsupported && !pending && !busy && !loading && !checking && !cursor &&
      (documentSnapshotCount===rows.length && rows.length<=3 || failed && rows.length===0);
    useEffect(()=>setFocusedBoard(false),[active.current,history?.version]);
    const verifiedRows=rows.filter(row=>checkState(row)==="verified");
    const uncheckedRows=rows.filter(row=>checkState(row)!=="verified");
    function rowItem(row:DocumentSummaryDto){const check=checkState(row);return <li key={listPin(row)} data-context-surface="expression-document" data-context-identity={listPin(row)}><button data-context-command={check==="verified"?"open":"verify"} data-context-label={(check==="verified"?"打开表达对象":"核对原文")+" · v"+row.version} disabled={busy} onClick={event=>requestOpen(row.document_id,event.currentTarget)}>{documentDisplayTitle(row.title)} · v{row.version}</button><small>{check?checkLabel[check]:"待核对 · 选择后核对原文"}</small></li>;}
    const expressionActions=<Toolbar label="表达操作" className="stitch-expression-primary-actions">
      <button data-context-surface="expression-create" data-context-command="create" disabled={busy} onClick={event => requestOpen("__new",event.currentTarget)}>新表达草稿</button>
      {removal.current?.owner===b && b.serial===removal.current.serial && b.value===removal.current.after &&
        b.dirty && !b.attempt && !history && documentLease.canWrite &&
        <button type="button" disabled={busy || bindingPending || boardPending}
          title="恢复刚删除的节点和相关连线，继续编辑或保存后失效" onClick={undoRemoval}>撤销删除</button>}
      <button disabled={busy || bindingPending || !!history || !documentLease.canWrite || (!b.dirty && !b.attempt)} onClick={() => void save()}>{b.attempt ? "重试原保存请求" : "保存表达草稿"}</button></Toolbar>;
    return <section ref={section} tabIndex={-1} className="stitch-expression-page" data-compact-directory={compactDirectory?"true":undefined} aria-label="表达工作区">
      {!headerInParent&&<PageHeader title="表达工作区" actions={expressionActions} />}
      <div className="stitch-expression-status-strip">
      {!documentLease.canWrite?<p role="status">此文档已有写入视图；画布只读，草稿保留。</p>:null}
      <p role={failed ? "alert" : "status"} className="stitch-expression-feedback">{message}</p>
      {fault ? <RawReceiptButton label="表达操作失败" payload={fault.cause}/> : null}
      <div className="stitch-expression-state">{boardPending ? <p className="stitch-expression-pending">位置或连线未提交，请完成或取消编辑。</p> : null}<p>{b.base ? `${documentDisplayTitle(b.base.title)} · 第 ${b.base.version} 版` : "本地草稿"} · {history?`正在查看第 ${history.version} 版历史，原草稿保留`:b.dirty ? "未保存" : "无未保存编辑"}</p>{b.base?<details><summary>对象编号与保存版本</summary><p>{b.base.document_id} · 第 {b.base.version} 版</p></details>:null}</div>
      {headerInParent&&expressionActions}
      </div>
      <>{unsupported ? <details aria-label="原始文档／核对版本（只读）"><summary>只读原文 {documentDisplayTitle(unsupported.title)} · v{unsupported.version}</summary><p>文档编号 {unsupported.document_id}</p><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{JSON.stringify(unsupported.editor_json, null, 2)}</pre></details> : null}</>
      <div className="stitch-expression-workspace" data-board-focused={focusedBoard&&showBoard||undefined} style={showBoard ? undefined : {gridTemplateColumns:"minmax(0,1fr)"}}>{showBoard ? <section className="stitch-expression-stage" aria-label="表达画布与节点工具"><CanonicalExpressionBoard key={active.current + (history ? `:history:${history.version}` : "")} onPendingEditChange={pendingChanged} value={shown} onChange={change} onAddMedia={addMedia} renderMedia={(media: ExpressionMedia, _node: ExpressionNode) => <CasMedia media={media}/>} readOnly={!!history||!documentLease.canWrite} focused={focusedBoard} onFocusViewChange={setFocusedBoard}/></section> : <p>打开已核对的表达对象，核对其他文档格式，或新建一份表达草稿。</p>}
      <div className="stitch-expression-toolkit" hidden={focusedBoard&&showBoard}>
        <section className="stitch-expression-card" aria-label="已核对表达对象"><header><h3>已核对表达对象</h3><div className="stitch-expression-document-actions" data-context-surface="expression-list" data-context-identity={cursor??""}><button data-context-command="refresh" disabled={busy || loading} onClick={() => void list(false)}>刷新文档</button>{cursor ? <button data-context-command="open" disabled={loading} onClick={() => void list(true)}>更多文档</button> : null}</div></header>{verifiedRows.length?<ul aria-label="已核对表达列表">{verifiedRows.map(rowItem)}</ul>:<p>当前已加载并核对的文档中暂无可编辑表达对象；下方普通文档仍可核对。</p>}</section>
        <section className="stitch-expression-card" aria-label="待核对文档"><header><h3>待核对文档与只读原文</h3><button disabled={checking||!uncheckedRows.some(row=>!checkState(row))} onClick={()=>void checkVisible()}>{checking?"正在核对…":"核对已加载文档（最多 12 份）"}</button></header><details><summary>查看核对规则</summary><p>不按标题推断类型。只有读回同一文档、版本和摘要且格式有效，才显示为表达对象。</p></details>{uncheckedRows.length?<ul aria-label="待核对文档列表">{uncheckedRows.map(rowItem)}</ul>:<p>{loading?"正在读取文档…":"当前已加载列表无待核对文档。"}</p>}</section>
        {showBoard&&<>
        <details className="stitch-expression-card stitch-expression-history" data-context-surface="expression-history" data-context-identity={JSON.stringify([b.base?.document_id,b.base?.version,b.base?.content_sha256,history?.version,b.serial])}><summary data-context-command="history">保存核对与历史</summary><div className="stitch-expression-secondary-actions"><button disabled={busy || !b.base || boardPending} title={!b.base?"需要先打开或保存一份表达文档":boardPending?"需要先完成当前节点或连线输入":undefined} onClick={() => void reconcileSave()}>核对最新保存版本（不覆盖草稿）</button><button disabled={busy || !b.base || !!history} title={!b.base?"需要先打开或保存一份表达文档":history?"历史视图不导出，请先回到保留草稿":undefined} onClick={() => void exportSnapshot("markdown")}>导出已保存快照 / 引用</button><button disabled={busy || !b.base || !!history} title={!b.base?"需要先打开或保存一份表达文档":history?"历史视图不导出，请先回到保留草稿":undefined} onClick={() => void exportSnapshot("canvas")}>导出已保存 JSON Canvas</button></div><p>只导出当前已保存版本，不含未保存的编辑或历史版本。</p><label>历史版本<input inputMode="numeric" value={version} onChange={e => { historyEpoch.current++; setVersion(e.target.value); }}/></label><button disabled={busy || !b.base} title={!b.base?"需要先打开或保存一份表达文档":undefined} onClick={() => void readHistory()}>读取历史（只读）</button>{history ? <button onClick={() => { historyEpoch.current++; setHistory(null); note("已回到保留草稿。"); }}>回到保留草稿</button> : null}</details>
        <div className="stitch-expression-support">
          <section className="stitch-expression-card"><details><summary>上下文与来源</summary><p>文档保留版本，媒体只引用已保存的原件。</p><label>知识搜索<input value={query} onChange={e => changeQuery(e.target.value)}/></label><button onClick={() => void search()}>查找实际知识</button>{searching?<small role="status">正在查找当前知识查询…</small>:null}<label>知识版本<select disabled={!!history || busy || boardPending || searching || !documentLease.canWrite} value={b.value.context?.knowledge_id ?? ""} onChange={e => void selectContext("knowledge_id", e.target.value)}><option value="">无知识绑定</option>{b.value.context?.knowledge_id && !knowledgeRows.some(k => k.knowledge_id === b.value.context?.knowledge_id) ? <option value={b.value.context?.knowledge_id ?? ""}>已绑定知识（当前列表未包含）</option> : null}{knowledgeRows.map(k => <option key={k.knowledge_id} value={k.knowledge_id}>{k.head} · {stateLabel(k.status)}</option>)}</select></label><button onClick={() => void contextChoices()}>读取实际课程与方案</button>{loadingChoices?<small role="status">正在读取课程与方案…</small>:null}<label>课程<select disabled={!!history || busy || boardPending || loadingChoices || !documentLease.canWrite} value={b.value.context?.course_id ?? ""} onChange={e => void selectContext("course_id", e.target.value)}><option value="">无课程绑定</option>{b.value.context?.course_id&&!courses.some(c=>c.manifest_id===b.value.context?.course_id)?<option value={b.value.context?.course_id ?? ""}>已绑定课程（当前列表未包含）</option>:null}{courses.map(c => <option key={c.manifest_id} value={c.manifest_id}>{c.title} {c.stale ? "陈旧" : ""}</option>)}</select></label><label>方案 / 修订 / 交付<select disabled={!!history || busy || boardPending || loadingChoices || !documentLease.canWrite} value={b.value.context?.teaching_record_id ?? ""} onChange={e => void selectContext("teaching_record_id", e.target.value)}><option value="">无教学绑定</option>{b.value.context?.teaching_record_id&&!proposals.some(p=>p.record.record_id===b.value.context?.teaching_record_id)?<option value={b.value.context?.teaching_record_id ?? ""}>已绑定教学记录（当前列表未包含）</option>:null}{proposals.map(p => <option key={p.record.record_id} value={p.record.record_id}>{p.record.purpose}</option>)}</select></label>{bindingPending?<div><small role="status">正在核对所选上下文；当前草稿绑定尚未改变。</small><button type="button" onClick={()=>{cancelBinding();note("已取消上下文选择；原绑定保留。");}}>取消本次上下文核对</button></div>:null}<button onClick={() => void readSources()}>读取媒体来源</button><label>来源原件<select value={sourceId} onChange={e => setSourceId(e.target.value)}><option value="">选择来源</option>{sources.map(s => <option key={s.source_id} value={s.source_id}>{s.original_name}</option>)}</select></label></details></section>
          <section className="stitch-expression-card"><details><summary>动画、仿真与空间说明</summary><p>仅保存文字说明，尚不支持运行动画、仿真或空间场景。</p>{([["animation_note", "动画产物说明", "CAP-0070"], ["simulation_note", "仿真参数说明", "CAP-0070"], ["spatial_note", "空间 XR 场景说明", "CAP-0080"]] as const).map(([field, label, cap]) => <div key={field}><label>{label}<textarea disabled={!!history} value={typeof shown.capability_metadata?.[field] === "string" ? shown.capability_metadata[field] as string : ""} onChange={e => capabilityNote(field, e.target.value)}/></label>{shown.capability_metadata?.[field] != null && typeof shown.capability_metadata[field] !== "string" ? <p>原说明格式不同，输入文字将替换此项。</p> : null}{onOpenCapability ? <button onClick={() => onOpenCapability(cap)}>查看{label}能力状态</button> : null}</div>)}<div className="stitch-expression-secondary-actions">{onOpenCapability ? <button onClick={() => onOpenCapability("CAP-0160")}>能力与资格</button> : null}</div></details></section>
        </div>
        </>}
      </div>
      </div>
      <AaosDialog onCloseAutoFocus={event => { event.preventDefault(); focusVisibleTarget(switchOpener.current,section.current); switchOpener.current=null; }} open={pending !== null} onOpenChange={v => {
            if (!v)
                setPending(null);
        }} title="切换表达对象？" description="草稿只在本页保留，离开工作区前请保存。"><button onClick={() => setPending(null)}>取消切换</button><button disabled={boardPending} onClick={() => {
            if (pending && !pendingBoard.current) {
                // On confirmation the old list row can move from unchecked to
                // verified. Use the retained workspace rather than a row about
                // to unmount. Cancel/Escape restores the actual original opener.
                switchOpener.current=null;
                void open(pending.key, pending.row);
            }
        }}>保留草稿并切换</button></AaosDialog>
    </section>;
}

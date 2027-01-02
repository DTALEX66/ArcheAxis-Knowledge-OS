import { useEffect, useRef, useState } from "react";
import { Extension, Node, type JSONContent } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { Plugin, Selection as EditorSelection } from "@tiptap/pm/state";
import { Mapping } from "@tiptap/pm/transform";
import StarterKit from "@tiptap/starter-kit";
import { ApiError } from "../api/client";
import { DocumentJournalError } from "../presentation/documentSaveStage";
import "./DocumentConflictComparison.css";
import "./document-selection-actions.css";
import { Bold, Redo2, Undo2 } from "lucide-react";
import { MotionCue } from "./MotionCue";
import {DocumentSnapshot} from "./DocumentSnapshot";

export type DocumentConflictRead = {
  base: { version: number; editor_json: JSONContent };
  current: { version: number; editor_json: JSONContent; content_sha256: string };
};
function SnapshotComparison({label,value}:{label:string;value:JSONContent}) {
  return <section aria-label={label}><h3>{label}</h3><DocumentSnapshot label={label} value={value}/></section>;
}

const knownNodes = new Set(["doc", "paragraph", "heading", "blockquote", "codeBlock", "bulletList", "orderedList", "listItem", "horizontalRule", "hardBreak", "text", "evidenceReference"]);
const knownMarks = new Set(["bold", "italic", "strike", "code", "underline", "link"]);
const blockTypes = [...knownNodes].filter((name) => !["doc", "hardBreak", "text", "evidenceReference"].includes(name));
const EvidenceReference = Node.create({
  name: "evidenceReference", inline: true, group: "inline", atom: true,
  addAttributes() { return Object.fromEntries(["anchor_id", "source_id", "source_revision", "page", "position", "excerpt"].map((name) => [name, { default: null, rendered: false }])); },
  parseHTML() { return [{ tag: "span[data-evidence-reference]" }]; },
  renderHTML({ node }) { return ["span", { "data-evidence-reference": "true", role: "button", tabindex: "0", "data-page": node.attrs.page }, `引用：${node.attrs.excerpt || `第 ${node.attrs.page} 页`}`]; },
});
const BlockIdentity = Extension.create({
  name: "blockIdentity",
  addGlobalAttributes() { return [{ types: blockTypes, attributes: {
    block_id: { default: null },
    originalAttrs: { default: null, rendered: false },
  } }, {types:["doc"],attributes:{originalAttrs:{default:null,rendered:false}}}]; },
  addProseMirrorPlugins() { return [new Plugin({
    appendTransaction(transactions, previous, current) {
      if (!transactions.some(transaction => transaction.docChanged)) return null;
      const occupied = new Set<string>(), preserved = new Set<string>();
      const owners = new Map<string, number>();
      const collectPreserved = (node: JSONContent) => {
        if (typeof node.attrs?.block_id === "string" && node.attrs.block_id) {
          occupied.add(node.attrs.block_id); preserved.add(node.attrs.block_id);
        }
        node.content?.forEach(collectPreserved);
      };
      current.doc.descendants((node, position) => {
        if (node.type.name === "preservedUnknown" && node.attrs.raw) collectPreserved(node.attrs.raw);
        if (blockTypes.includes(node.type.name) && typeof node.attrs.block_id === "string" && node.attrs.block_id) {
          occupied.add(node.attrs.block_id);
          if (!owners.has(node.attrs.block_id)) owners.set(node.attrs.block_id, position);
        }
      });
      // A paste before an existing block must not steal that block's identity.
      // Map the previous owner through the edit before assigning IDs to copies.
      const mapping = new Mapping();
      transactions.forEach(transaction => mapping.appendMapping(transaction.mapping));
      previous.doc.descendants((node, position) => {
        if (!blockTypes.includes(node.type.name) || !node.attrs.block_id) return;
        const mapped = mapping.mapResult(position, 1);
        if (!mapped.deleted && current.doc.nodeAt(mapped.pos)?.attrs.block_id === node.attrs.block_id) {
          owners.set(node.attrs.block_id, mapped.pos);
        }
      });
      const repair = current.tr;
      current.doc.descendants((node, position) => {
        if (!blockTypes.includes(node.type.name)) return;
        const id = node.attrs.block_id;
        // A block that still owns its own identity keeps it, unless that identity
        // belongs to an unknown preserved node. Rewriting a body must not renumber
        // every block, because references, revision checks and canvas mapping are
        // keyed by these IDs.
        if (typeof id === "string" && id && owners.get(id) === position && !preserved.has(id)) return;
        let replacement: string;
        do { replacement = crypto.randomUUID(); } while (occupied.has(replacement));
        occupied.add(replacement);
        repair.setNodeMarkup(position, undefined, { ...node.attrs, block_id: replacement });
      });
      return repair.docChanged ? repair : null;
    },
  })]; },
});
const PreservedUnknown = Node.create({
  name: "preservedUnknown",
  group: "block", atom: true,
  addAttributes() { return { raw: { default: null, rendered: false } }; },
  parseHTML() { return [{ tag: "div[data-preserved-node]" }]; },
  renderHTML() { return ["div", { "data-preserved-node": "true", contenteditable: "false" }, "未支持的内容节点已保留；保存不会丢弃其原始内容。"]; },
});

function unsupported(node: JSONContent): boolean {
  return !knownNodes.has(node.type ?? "") || Boolean(node.marks?.some((mark) => !knownMarks.has(mark.type))) || Boolean(node.content?.some(unsupported));
}
function decodeNode(node: JSONContent): JSONContent {
  return { ...node, ...(node.attrs ? { attrs: { ...node.attrs, originalAttrs: node.attrs } } : {}), ...(node.content ? { content: node.content.map(decodeNode) } : {}) };
}
export function decodeEditorContent(content: JSONContent): JSONContent {
  return { ...content, ...(content.attrs?{attrs:{originalAttrs:content.attrs}}:{}), content: (content.content ?? []).map((node) => unsupported(node)
    ? { type: "preservedUnknown", attrs: { raw: node } } : decodeNode(node)) };
}
export function encodeEditorContent(content: JSONContent): JSONContent {
  if (content.type === "preservedUnknown") return content.attrs?.raw as JSONContent;
  const { attrs: nodeAttrs, ...node } = content;
  const { originalAttrs, ...attrs } = nodeAttrs ?? {};
  const merged = { ...(originalAttrs ?? {}), ...attrs };
  for (const key of Object.keys(merged)) if (merged[key] === null) delete merged[key];
  // Absent attributes must stay absent across JSON/native transport. An own
  // undefined key disappears on the wire and would falsely fail journal ACKs.
  return { ...node, ...(Object.keys(merged).length ? { attrs: merged } : {}), ...(content.content ? { content: content.content.map(encodeEditorContent) } : {}) };
}

export function DocumentEditor({ content, version, documentTitle, writePaused, manualSaveOnly = false, onSave, onReadConflict, onRetryWorkingState, onDirtyChange, onDraftChange, onCreateReference, onReferenceActivate }: {
  content: JSONContent;
  manualSaveOnly?: boolean;
  version: number;
  onSave: (content: JSONContent, expectedVersion: number) => Promise<{ content: JSONContent; version: number; workingStateConfirmed?:boolean }>;
  onRetryWorkingState?:()=>Promise<boolean>;
  onReadConflict?: (baseVersion: number) => Promise<DocumentConflictRead>;
  onDirtyChange?: (dirty: boolean) => void;
  documentTitle?: string;
  writePaused?: boolean;
  onDraftChange?: (content: JSONContent, baseVersion: number) => void;
  onCreateReference?: () => Promise<JSONContent>;
  onReferenceActivate?: (attributes: Record<string, unknown>) => void;
}) {
  const [status, setStatus] = useState(manualSaveOnly && version === 1 ? "演示样本，尚未保存" : "已保存");
  const [failure, setFailure] = useState(false);
  const [savePhase, setSavePhase] = useState<"rest"|"working"|"confirmed">("rest");
  const [changes, setChanges] = useState(0);
  const composing = useRef(false);
  const saving = useRef(false);
  const journalPending=useRef(false);
  const saveTimer=useRef<number|null>(null);
  const acknowledgedContent=useRef<string|null>(null);
  const blocked=useRef<"conflict"|"permission"|"journal"|null>(null);
  const editSerial=useRef(0);
  const comparisonFlight=useRef(false);
  const merging=useRef(false);
  const [comparison,setComparison]=useState<DocumentConflictRead|null>(null);
  const [mergeMode,setMergeMode]=useState(false);
  const citing = useRef(false);
  const currentVersion = useRef(version);
  const mounted = useRef(true);
  const callbacks = useRef({ writePaused, onSave, onReadConflict, onRetryWorkingState, onDirtyChange, onDraftChange, onCreateReference, onReferenceActivate });
  callbacks.current = { writePaused, onSave, onReadConflict, onRetryWorkingState, onDirtyChange, onDraftChange, onCreateReference, onReferenceActivate };
  const editor = useEditor({
    // The desktop host disallows inline style injection. Base editor styles are
    // bundled in content.css, so selecting text never creates a blocked <style>.
    injectCSS: false,
    extensions: [StarterKit.configure({ link: { openOnClick: false } }), BlockIdentity, PreservedUnknown, EvidenceReference],
    content: decodeEditorContent(content),
    editorProps: {
      attributes: { role: "textbox", "aria-label": "文档草稿", "aria-multiline": "true", spellcheck: "false" },
      handleDOMEvents: {
        click(view,event) {
          const target=(event.target as HTMLElement).closest("[data-evidence-reference]");
          if(!target||!view.dom.contains(target))return false;
          const node=view.state.doc.nodeAt(view.posAtDOM(target,0));
          if(node?.type.name!=="evidenceReference")return false;
          callbacks.current.onReferenceActivate?.(node.attrs);
          event.preventDefault();return true;
        },
      },
      handleClickOn(_view, _position, node) {
        if (node.type.name !== "evidenceReference") return false;
        callbacks.current.onReferenceActivate?.(node.attrs);
        return true;
      },
      handleKeyDown(view, event) {
        if (event.key !== "Enter" && event.key !== " ") return false;
        const target = event.target as HTMLElement;
        const reference=target.closest("[data-evidence-reference]");
        if (!reference||!view.dom.contains(reference)) return false;
        const node = view.state.doc.nodeAt(view.posAtDOM(reference,0));
        if (node?.type.name !== "evidenceReference") return false;
        callbacks.current.onReferenceActivate?.(node.attrs);
        return true;
      },
    },
    onCreate({ editor }) {
      if (manualSaveOnly) editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    },
    onUpdate({ editor, transaction }) {
      // Tiptap's trailing-node/identity plugins may append document changes to a
      // selection, focus or initialization transaction. Those are not user
      // content edits and must never create an automatic draft or save.
      if (!transaction.docChanged) return;
      editSerial.current++;
      if(!merging.current)setComparison(null);
      callbacks.current.onDraftChange?.(encodeEditorContent(editor.getJSON()), currentVersion.current);
      journalPending.current=false;
      setStatus(blocked.current==="conflict"?"版本冲突：草稿仍保留；请比较后明确决定。":blocked.current==="permission"?"身份拒绝：草稿仍保留；不会自动重试正文。":blocked.current==="journal"?"工作草稿保全待核对；输入仍保留，正文不会自动重试。":"尚未保存");
      setFailure(Boolean(blocked.current));
      setSavePhase("rest");
      setChanges((value) => value + 1);
      callbacks.current.onDirtyChange?.(true);
    },
  });
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function save(resolvedVersion?:number) {
    if (!editor || callbacks.current.writePaused || composing.current || saving.current || journalPending.current) return;
    if(blocked.current==="conflict"&&resolvedVersion===undefined)return;
    if(resolvedVersion!==undefined) {
      if(!comparison||resolvedVersion!==comparison.current.version)return;
      currentVersion.current=resolvedVersion;
      callbacks.current.onDraftChange?.(encodeEditorContent(editor.getJSON()),resolvedVersion);
    }
    if(saveTimer.current!==null){window.clearTimeout(saveTimer.current);saveTimer.current=null;}
    const sent = encodeEditorContent(editor.getJSON());
    if(resolvedVersion===undefined&&acknowledgedContent.current===JSON.stringify(sent))return;
    saving.current = true;
    setSavePhase("working");
    setStatus("正在保存…");
    try {
      const saved = await callbacks.current.onSave(sent, currentVersion.current);
      if (!mounted.current) return;
      currentVersion.current = saved.version;
      blocked.current=null;setComparison(null);merging.current=false;setMergeMode(false);
      acknowledgedContent.current=JSON.stringify(sent);
      if(saved.workingStateConfirmed===false) {
        journalPending.current=true;
        if(JSON.stringify(encodeEditorContent(editor.getJSON()))!==JSON.stringify(sent))callbacks.current.onDraftChange?.(encodeEditorContent(editor.getJSON()),saved.version);
        setStatus("正文已保存；工作草稿保全尚未确认，请核对工作状态。");setFailure(true);
        callbacks.current.onDirtyChange?.(true);return;
      }
      if (JSON.stringify(encodeEditorContent(editor.getJSON())) === JSON.stringify(sent)) {
        // An acknowledgment is not an edit. Replacing the whole document on
        // every autosave puts the cursor at its end and breaks subsequent undo.
        // Compare schema nodes so reordered JSON keys do not reset the editor.
        const accepted = decodeEditorContent(saved.content);
        const fromCore = editor.schema.nodeFromJSON(accepted);
        if (!fromCore.eq(editor.schema.nodeFromJSON(decodeEditorContent(sent)))) {
          // Preserve Core's normalized block identities. Restore the selection
          // as it is *now*, since the user may have moved while awaiting save.
          const { selection, storedMarks } = editor.state;
          editor.chain().setContent(accepted, { emitUpdate: false }).command(({tr}) => {
            tr.setMeta("addToHistory", false);
            try {
              tr.setSelection(EditorSelection.fromJSON(tr.doc, selection.toJSON()));
            } catch {
              tr.setSelection(EditorSelection.near(tr.doc.resolve(Math.min(selection.head, tr.doc.content.size))));
            }
            if (storedMarks && tr.selection.empty) tr.setStoredMarks(storedMarks);
            return true;
          }).run();
          acknowledgedContent.current=JSON.stringify(encodeEditorContent(editor.getJSON()));
        }
        setSavePhase("confirmed");
        setStatus("已保存");
        setFailure(false);
        callbacks.current.onDirtyChange?.(false);
      } else {
        callbacks.current.onDraftChange?.(encodeEditorContent(editor.getJSON()), saved.version);
        setStatus("尚未保存");
        setChanges((value) => value + 1);
      }
    } catch(error) {
      if (mounted.current) {
        if(error instanceof DocumentJournalError) {
          blocked.current=error.failure instanceof ApiError&&[401,403].includes(error.failure.status)?"permission":"journal";
          setStatus(blocked.current==="permission"?"身份拒绝：工作草稿保全未获许可，输入仍保留，正文未发送。":"工作草稿保全尚未确认，请核对工作状态；输入仍保留，正文未发送。");
        } else if(error instanceof ApiError&&error.status===409) {
          blocked.current="conflict";setComparison(null);merging.current=false;setMergeMode(false);
          setStatus("版本冲突：原草稿和保存基准保留；请读取当前版本并比较。正文不会自动重试。");
        } else if(error instanceof ApiError&&(error.status===403||error.status===401)) {
          blocked.current="permission";setStatus("身份拒绝：原草稿仍保留；权限未改变，正文不会自动重试。");
        } else setStatus("草稿尚未保存；内容仍保留，请重试。版本冲突时请先保留当前文字。");
        setFailure(true);
      }
    } finally {
      saving.current = false;
      if (mounted.current) setSavePhase(phase=>phase==="working"?"rest":phase);
    }
  }
  async function readConflict() {
    if(!editor||!callbacks.current.onReadConflict||comparisonFlight.current||saving.current)return;
    comparisonFlight.current=true;
    setComparison(null);merging.current=false;setMergeMode(false);
    const serial=editSerial.current,base=currentVersion.current;
    try {
      const value=await callbacks.current.onReadConflict(base);
      if(!mounted.current)return;
      if(serial!==editSerial.current||base!==currentVersion.current) {
        setStatus("比较读取期间新增输入已保留；请重新读取当前版本并比较。");setFailure(true);return;
      }
      setComparison(value);merging.current=false;setMergeMode(false);
      setStatus("比较已读取；未覆盖草稿或改变保存基准。请明确保留本稿或人工合并。");
    }catch(error){if(mounted.current){setComparison(null);setFailure(true);setStatus(error instanceof ApiError&&(error.status===403||error.status===401)?"身份拒绝：比较未读取，原草稿仍保留。":"比较未确认：原草稿与基准仍保留，请重新读取。");}}
    finally{comparisonFlight.current=false;}
  }
  async function retryJournal() {
    if(saving.current)return;
    saving.current=true;
    try {
      const cleared=await callbacks.current.onRetryWorkingState?.();
      if(!mounted.current)return;
      journalPending.current=false;
      setFailure(false);setStatus(cleared?"已保存":"工作草稿已保全；仍有后续编辑尚未保存。");
      if(cleared)callbacks.current.onDirtyChange?.(false);
    }catch{if(mounted.current){setStatus("工作草稿保全仍未确认；正文版本不会重复写入。");setFailure(true);}}
    finally{saving.current=false;}
  }
  async function cite() {
    if (citing.current) return;
    citing.current = true;
    try {
      const reference = await callbacks.current.onCreateReference?.();
      if (reference && mounted.current && !callbacks.current.writePaused) editor?.chain().focus().insertContent(reference).run();
    } catch { setStatus("引用尚未保存；请重试。"); setFailure(true); }
    finally { citing.current = false; }
  }
  useEffect(() => {
    if (!changes || manualSaveOnly) return;
    saveTimer.current = window.setTimeout(() => { saveTimer.current=null;if (!composing.current&&!blocked.current) void save(); }, 900);
    return () => {if(saveTimer.current!==null){window.clearTimeout(saveTimer.current);saveTimer.current=null;}};
    // Editor identity and callbacks are stable refs; updates debounce committed input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changes, manualSaveOnly]);
  function formatSelected(mark:"bold"|"italic") {
    if (!editor || callbacks.current.writePaused || composing.current || saving.current
      || editor.state.selection.empty || editor.view.dom.closest('[hidden],[inert],[aria-hidden="true"]')) return;
    const chain=editor.chain().focus();
    if(mark==="bold")chain.toggleBold().run();else chain.toggleItalic().run();
  }
  return <section className="document-editor" aria-label="文档草稿编辑器" data-context-surface="document-editor" data-context-identity={JSON.stringify([currentVersion.current,changes])}
    ref={element => { element?.toggleAttribute("inert", Boolean(writePaused)); }}>
    <nav aria-label="草稿工具栏">
      <button type="button" className="document-format" title="加粗" onClick={() => editor?.chain().focus().toggleBold().run()}><Bold aria-hidden size={16}/><span>加粗</span></button>
      <button type="button" className="document-format" title="撤销" data-context-command="undo" disabled={!editor?.can().undo()} data-context-reason="没有可撤销的编辑" onClick={() => editor?.chain().focus().undo().run()}><Undo2 aria-hidden size={16}/><span>撤销</span></button>
      <button type="button" className="document-format" title="重做" data-context-command="redo" disabled={!editor?.can().redo()} data-context-reason="没有可重做的编辑" onClick={() => editor?.chain().focus().redo().run()}><Redo2 aria-hidden size={16}/><span>重做</span></button>
      <button type="button" data-guide="document-save" data-context-command="save" data-context-reason={journalPending.current?"请先核对草稿保全":"请先比较冲突版本"} disabled={journalPending.current||blocked.current==="conflict"} aria-busy={savePhase==="working" || undefined} onClick={() => void save()}>
        <MotionCue kind="feedback" phase={savePhase==="working"?savePhase:failure?"attention":savePhase}/>保存草稿
      </button>
      {journalPending.current&&onRetryWorkingState?<button type="button" data-context-command="retry" onClick={()=>void retryJournal()}>仅核对工作草稿保全</button>:null}
      {onCreateReference ? <button type="button" data-context-command="cite" onClick={() => void cite()}>引用当前页</button> : null}
    </nav>
    <div className="document-editor-input" onCompositionStart={() => { composing.current = true; editor?.commands.setMeta("documentSelectionMenu","hide"); }} onCompositionEnd={() => { composing.current = false; setChanges((value) => value + 1); }}>
      <EditorContent editor={editor} />
      {editor&&!writePaused?<BubbleMenu editor={editor} pluginKey="documentSelectionMenu" updateDelay={0}
        className="document-selection-actions" role="group" aria-label="选中文字操作"
        shouldShow={({state,view,element})=>!composing.current&&!callbacks.current.writePaused
          &&!saving.current&&!state.selection.empty&&(view.hasFocus()||element.contains(document.activeElement))
          &&!view.dom.closest('[hidden],[inert],[aria-hidden="true"]')}>
        <button type="button" onMouseDown={event=>event.preventDefault()} onClick={()=>formatSelected("bold")}>加粗所选文字</button>
        <button type="button" onMouseDown={event=>event.preventDefault()} onClick={()=>formatSelected("italic")}>斜体所选文字</button>
      </BubbleMenu>:null}
    </div>
    {blocked.current==="conflict"&&onReadConflict?<section aria-label="文档版本冲突恢复">
      <button type="button" data-context-command="compare" onClick={()=>void readConflict()}>读取当前版本并比较（保留草稿）</button>
      {comparison?<>
        <p>合并前原稿尚未归档为永久历史；编辑会更新独立工作草稿，明确保存才写入正文版本。</p>
        <p>原基准 v{comparison.base.version} · 当前已保存 v{comparison.current.version} · 我的草稿正文仍可编辑</p>
        <div className="document-conflict-comparison">
          <SnapshotComparison label="原基准" value={comparison.base.editor_json}/>
          <SnapshotComparison label="当前已保存" value={comparison.current.editor_json}/>
          <SnapshotComparison label="我的草稿" value={editor?encodeEditorContent(editor.getJSON()):content}/>
        </div>
        <button type="button" onClick={()=>{merging.current=true;setMergeMode(true);editor?.commands.focus();}}>编辑合并稿</button>
        <button type="button" onClick={()=>void save(comparison.current.version)}>{mergeMode?"明确采用合并稿并按已比较版本保存":"明确保留本稿并按已比较版本保存"}</button>
      </>:null}
    </section>:null}
    <p className="document-save-status" role={failure ? "alert" : "status"}>
      正文{documentTitle && (blocked.current==="conflict" && onReadConflict
        ? <span className="aaos-sr-only">「{documentTitle}」</span>
        : `「${documentTitle}」`)}：{status}{(!manualSaveOnly || currentVersion.current > 1) && <> · 当前已保存版本 {currentVersion.current}</>}
    </p>
  </section>;
}

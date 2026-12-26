import { useLayoutEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { DocumentsListDto, DocumentSummaryDto } from "../api/generated/core-contract";
import type { ObjectReference } from "../api/generated/research-contract";
import { PinnedReferencePanel } from "../components/PinnedReferencePanel";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { KnowledgeLedger } from "./CanonicalKnowledgeSpace";

type Reading = { reference: ObjectReference; sha?: string };

/** The shelf contains identities only. Each visit, including Back, reads the
 * exact object again. A changed workspace must not retain the previous stack. */
export default function LearningKnowledge({ openLibrary }: { openLibrary?: () => void }) {
  const working = useOptionalCoreWorkingState();
  if (working && (!working.server || working.server.recovery_requires_confirmation || working.status === "blocked")) {
    return <p role="status">请先核对工作区，再读取知识。</p>;
  }
  return <Shelf key={JSON.stringify([working?.server?.workspace_id, working?.server?.restore_epoch])}
    openLibrary={openLibrary}/>;
}

function Shelf({ openLibrary }: { openLibrary?: () => void }) {
  const [stack, setStack] = useState<Reading[]>([]);
  const [notes, setNotes] = useState<DocumentsListDto>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const item = stack.at(-1);

  async function listNotes(cursor?: string) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const page = await coreCommand<DocumentsListDto>("documents_list", cursor ? { cursor } : {});
      const documents = cursor && notes ? [...notes.documents, ...page.documents] : page.documents;
      if ((cursor && page.next_cursor === cursor) || new Set(documents.map(row => row.document_id)).size !== documents.length
        || page.documents.some(row => !row.document_id || !Number.isSafeInteger(row.version) || row.version < 1
          || !/^[0-9a-f]{64}$/.test(row.content_sha256))) throw new Error("invalid document listing");
      setNotes({ ...page, documents });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  function readNote(row: DocumentSummaryDto, button: HTMLButtonElement) {
    trigger.current = button;
    setStack([{ reference: { kind: "document", document_id: row.document_id, version: row.version }, sha: row.content_sha256 }]);
  }
  function back() { setStack(previous => previous.slice(0, -1)); }
  useLayoutEffect(() => {
    if (!item && trigger.current) {
      trigger.current.focus();
      trigger.current = null;
    }
  }, [item]);

  return <section className="learning-directory learning-knowledge" aria-label="知识阅读" onKeyDown={event => {
    if (!item || event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.key !== "Escape"
      || (event.target as HTMLElement).closest("dialog,[role=dialog],input,textarea,select,[contenteditable]")) return;
    event.stopPropagation();
    event.preventDefault();
    back();
  }}>
    <div hidden={!!item}>
      <header className="stitch-learning-card-heading">
        <h2>直接阅读</h2>
        {openLibrary && <button type="button" onClick={openLibrary}>打开资料库</button>}
      </header>
      <p>选择一个知识版本阅读。候选和历史版本保留原状态。</p>
      <KnowledgeLedger hidden={!!item} onOpen={(knowledge_id, button) => {
        trigger.current = button;
        setStack([{ reference:{ kind:"knowledge", knowledge_id } }]);
      }}/>
      <h3>文档与笔记</h3>
      <button type="button" disabled={busy} onClick={() => void listNotes()}>{notes ? "刷新文档与笔记" : "浏览文档与笔记"}</button>
      {busy && <p role="status">正在读取文档…</p>}
      {failed && <p role="alert">暂时无法核对文档版本。请刷新列表或在资料库查看。</p>}
      {notes && !busy && !failed && !notes.documents.length && !notes.next_cursor && <p>尚无已保存文档。</p>}
      <ul className="stitch-learning-course-list">{notes?.documents.map(row => <li key={row.document_id}>
        <button type="button" onClick={event => readNote(row, event.currentTarget)}>{row.title || row.document_id}</button>
        <small>第 {row.version} 版</small>
      </li>)}</ul>
      {notes?.next_cursor && <button type="button" disabled={busy} onClick={() => void listNotes(notes.next_cursor!)}>读取更多文档</button>}
    </div>
    {item && <PinnedReferencePanel key={stack.length} reference={item.reference} expectedDocumentSha={item.sha}
      learningBack={stack.length === 1 ? "返回知识列表" : "返回上一处"} onClose={back}
      onOpenReference={reference => setStack(previous => [...previous, { reference }])}/>}
  </section>;
}

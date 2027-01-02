import { useEffect, useId, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { IngestBatchesDto } from "../api/generated/core-contract";
import { compactIdentity, localDateTime } from "../presentation/display";
import type { FolderBatchSelection } from "../presentation/ingestRelations";
import { RawReceiptButton } from "./DiagnosticConsole";
import { failureMessage } from "../presentation/labels";

const SIZE = 8;

// Only ingest_batches.created_at uses SQLite datetime('now') here.
// Other unzoned values must continue through the generic conservative formatter.
function batchTime(value: string) {
  if (/^\d{4}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(value)) {
    return value.replace(" ", "T") + "Z";
  }
  return value;
}

export function FolderBatchTasks({ onOpen, disabled, onClose }: {
  onOpen: (selection: FolderBatchSelection) => void;
  disabled?: boolean;
  onClose?: () => void;
}) {
  const [page, setPage] = useState<IngestBatchesDto>();
  const [busy, setBusy] = useState(false);
  const [error, setFailure] = useState<unknown>(null);
  const sequence = useRef(0);
  const cursors = useRef(new Set<string>());
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [incomplete, setIncomplete] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const focusRow = useRef(false);
  const rowPrefix = useId();
  const inline = !!onClose;

  async function load(previous?: IngestBatchesDto) {
    const request = ++sequence.current;
    setBusy(true);
    setFailure(undefined);
    if (!previous) cursors.current.clear();
    const cursor = previous?.next_cursor;
    try {
      const current = await coreCommand<IngestBatchesDto>("ingest_batches_list", cursor ? { cursor } : {});
      if (request !== sequence.current) return;
      const batches = previous ? [...previous.batches, ...current.batches] : current.batches;
      if (new Set(batches.map(row => row.batch_id)).size !== batches.length
        || current.batches.some(row => row.registered_members > row.expected_members || row.complete !== (row.registered_members === row.expected_members))
        || current.next_cursor !== null && (!current.batches.length || cursors.current.has(current.next_cursor))
        || cursor && (current.next_cursor === cursor ||
          current.workspace_id !== previous?.workspace_id || current.restore_epoch !== previous.restore_epoch)) {
        throw new Error("批次列表身份发生变化，请刷新后重试。");
      }
      if (current.next_cursor) cursors.current.add(current.next_cursor);
      if (!previous) setIndex(0);
      setPage({ ...current, batches });
    } catch (error) {
      if (request === sequence.current) setFailure(error);
    } finally {
      if (request === sequence.current) setBusy(false);
    }
  }

  useEffect(() => {
    if (inline) search.current?.focus();
    // React StrictMode immediately retires its first setup. Do not issue a
    // native read until that abandoned pass has been cleaned up.
    let active = true;
    queueMicrotask(() => { if (active) void load(); });
    return () => { active = false; sequence.current++; };
  }, []);

  const term = query.trim().toLocaleLowerCase();
  const groups = page?.batches ?? [];
  const filtered = groups.filter(row => (!incomplete || !row.complete) &&
    (!term || row.folder_label.toLocaleLowerCase().includes(term) || row.batch_id.toLowerCase().includes(term)));
  const total = Math.ceil(filtered.length / SIZE);
  const shown = Math.min(index, Math.max(0, total - 1));
  const duplicate = new Set<string>();
  const seen = new Set<string>();
  for (const row of groups) {
    if (seen.has(row.folder_label)) duplicate.add(row.folder_label);
    seen.add(row.folder_label);
  }
  const blocked = !!disabled || busy || error != null;
  function turn(next: number) {
    focusRow.current = true;
    setIndex(next);
  }
  useEffect(() => {
    if (focusRow.current) list.current?.querySelector<HTMLButtonElement>("button:enabled")?.focus();
    focusRow.current = false;
  }, [shown]);
  function clear() {
    setQuery(""); setIncomplete(false); setIndex(0);
    search.current?.focus();
  }
  return <section className={(inline ? "" : "machine-processing-pane ") + "folder-history"}
    aria-label="文件夹导入批次记录" data-context-surface="folder-batches" data-context-identity={page?.restore_epoch} onKeyDown={event => {
      if (event.key !== "Escape" || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
      if (!query && !incomplete && !inline) return;
      event.preventDefault(); event.stopPropagation();
      if (query || incomplete) clear();
      else onClose?.();
    }}>
    <div className="batch-filters">
      <input ref={search} data-context-command="search" type="search" aria-label="查找已读批次" placeholder="文件夹名称或批次编号"
        value={query} onChange={event => { setQuery(event.currentTarget.value); setIndex(0); }}/>
      <button type="button" data-context-command="filter" data-context-label={incomplete?"查看全部登记状态":"只看登记未完成"} aria-pressed={incomplete} onClick={() => {
        setIncomplete(value => !value); setIndex(0);
      }}>只看登记未完成</button>
      {(query || incomplete) && <button type="button" onClick={clear}>清除筛选</button>}
      <button type="button" data-context-command="refresh" disabled={busy || disabled} onClick={() => void load()}>刷新批次记录</button>
      {inline && <button type="button" onClick={onClose}>收起历史批次</button>}
    </div>
    {error != null && <>
      <p role="alert">{inline ? "历史批次未读回" : "批次记录未确认"}，请刷新。{failureMessage(error)}</p>
      <RawReceiptButton label={inline ? "最近文件夹处理错误详细信息" : "批次读取失败"} payload={error instanceof Error ? {name: error.name, message: error.message} : error}/>
    </>}
    <div className="batch-range">
      <span role="status">{busy ? "正在读取批次记录…" : page && error == null ?
        !groups.length ? "请先导入文件夹。" :
        "已读 " + groups.length + " 个批次" + (page.next_cursor ? "，还有更多" : "") +
        (term || incomplete ? " · " + (filtered.length ? "匹配 " + filtered.length + " 个" : "已读记录中没有匹配批次") : "") : ""}</span>
      {page?.next_cursor && <button type="button" disabled={blocked} onClick={() => void load(page)}>
        {inline ? "更多历史批次" : "查看更多批次记录"}
      </button>}
      {total > 1 && <div role="group" aria-label="批次记录分页">
        <button type="button" disabled={blocked || !shown} onClick={() => turn(0)}>首页</button>
        <button type="button" disabled={blocked || !shown} onClick={() => turn(shown - 1)}>上一页批次</button>
        <span>{shown + 1} / {total}</span>
        <button type="button" disabled={blocked || shown + 1 >= total} onClick={() => turn(shown + 1)}>下一页批次</button>
        <button type="button" disabled={blocked || shown + 1 >= total} onClick={() => turn(total - 1)}>末页</button>
      </div>}
    </div>
    {page && filtered.length > 0 && <ul ref={list}>
      {filtered.slice(shown * SIZE, (shown + 1) * SIZE).map((batch, offset) => {
        const stamp = batchTime(batch.created_at);
        const label = localDateTime(stamp);
        const same = duplicate.has(batch.folder_label);
        const rowId = rowPrefix + "-" + offset;
        return <li key={batch.batch_id} data-context-surface="folder-batch" data-context-identity={JSON.stringify([page.workspace_id,page.restore_epoch,batch.batch_id])}>
          <div><strong>{batch.folder_label}</strong>
            {same && <span id={rowId} title={batch.batch_id}>同名批次 · {compactIdentity(batch.batch_id)}</span>}
          </div>
          <span>{batch.complete ? "清单登记完成" : "清单登记未完成"} · 已登记 {batch.registered_members} / {batch.expected_members} 项</span>
          <time dateTime={stamp} title={batch.created_at}>{label}</time>
          <button type="button" data-context-command="open" data-context-label={inline?"读取批次":"查看并继续批次"} disabled={blocked} aria-describedby={same ? rowId : undefined}
            aria-label={(inline ? "查看批次 " : "查看并继续批次 ") + batch.folder_label}
            onClick={() => onOpen({batch_id: batch.batch_id, workspace_id: page.workspace_id, restore_epoch: page.restore_epoch})}>
            {inline ? "读取批次" : "查看并继续"}
          </button>
        </li>;
      })}
    </ul>}
  </section>;
}

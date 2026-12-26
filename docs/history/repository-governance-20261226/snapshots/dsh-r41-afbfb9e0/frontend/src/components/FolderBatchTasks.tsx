import { useEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { IngestBatchesDto } from "../api/generated/core-contract";
import { localDateTime } from "../presentation/display";
import type { FolderBatchSelection } from "../presentation/ingestRelations";
import { RawReceiptButton } from "./DiagnosticConsole";

export function FolderBatchTasks({ onOpen }: { onOpen: (selection: FolderBatchSelection) => void }) {
  const [page, setPage] = useState<IngestBatchesDto>();
  const [busy, setBusy] = useState(false);
  const [error, setFailure] = useState<unknown>(null);
  const sequence = useRef(0);

  async function load(previous?: IngestBatchesDto) {
    const request = ++sequence.current;
    setBusy(true);
    setFailure(undefined);
    const cursor = previous?.next_cursor;
    try {
      const current = await coreCommand<IngestBatchesDto>("ingest_batches_list", cursor ? { cursor } : {});
      const batches = previous ? [...previous.batches, ...current.batches] : current.batches;
      if (new Set(batches.map(row => row.batch_id)).size !== batches.length
        || current.batches.some(row => row.registered_members > row.expected_members)
        || cursor && (current.next_cursor === cursor ||
          current.workspace_id !== previous?.workspace_id || current.restore_epoch !== previous.restore_epoch)) {
        throw new Error("批次列表身份发生变化，请刷新后重试。");
      }
      if (request === sequence.current) setPage({ ...current, batches });
    } catch (error) {
      if (request === sequence.current) setFailure(error);
    } finally {
      if (request === sequence.current) setBusy(false);
    }
  }

  useEffect(() => {
    void load();
    return () => { sequence.current++; };
  }, []);

  return <section className="machine-processing-pane" aria-label="文件夹导入批次记录">
    <button type="button" disabled={busy} onClick={() => void load()}>刷新批次记录</button>
    {busy ? <p role="status">正在读取批次记录…</p> : null}
    {error!=null ? <><p role="alert">批次记录未确认，请刷新。</p><RawReceiptButton label="批次读取失败" payload={error}/></> : null}
    {page && !busy && error == null && page.batches.length === 0 ? <p>请先导入文件夹。</p> : null}
    {page && page.batches.length > 0 ? <ul className="action-list">
      {page.batches.map(batch => <li key={batch.batch_id}>
        <button type="button" disabled={busy || error!=null} onClick={() => onOpen({
          batch_id: batch.batch_id, workspace_id: page.workspace_id, restore_epoch: page.restore_epoch,
        })}>查看并继续批次 {batch.folder_label}</button>
        <p>{batch.complete ? "清单登记完成" : "清单登记未完成"} · 已登记 {batch.registered_members} / {batch.expected_members} 项 · <time dateTime={batch.created_at}>{localDateTime(batch.created_at)}</time></p>
      </li>)}
    </ul> : null}
    {page?.next_cursor ? <button type="button" disabled={busy || error!=null} onClick={() => void load(page)}>查看更多批次记录</button> : null}
  </section>;
}

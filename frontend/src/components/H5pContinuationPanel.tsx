import { useEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { RecordPage, RecordView } from "../api/generated/teaching-contract";
import { downloadBytes } from "../presentation/exchangeProof";
import { isH5pObservation, prepareH5pContinuation } from "../presentation/h5pContinuation";
import { H5P_PACKAGE_MAX_BYTES } from "../presentation/h5pQuestionPackage";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { H5pObservationImport } from "./H5pObservationImport";

export function H5pContinuationPanel() {
  const working = useOptionalCoreWorkingState();
  if (working && (!working.server || working.server.recovery_requires_confirmation || working.status === "blocked"))
    return <p>请先恢复工作区，再读取 H5P 外部作答。</p>;
  return <H5pHistory key={working?.server ? working.server.workspace_id + ":" + working.server.restore_epoch : undefined} />;
}

function H5pHistory() {
  const [records, setRecords] = useState<RecordView[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<RecordView>();
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const generation = useRef(0);
  const pending = useRef(false);

  useEffect(() => () => { generation.current++; }, []);

  async function run(action: (current: () => boolean) => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    const epoch = ++generation.current;
    const current = () => generation.current === epoch;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action(current);
    } catch (cause) {
      if (current()) setError(cause instanceof Error ? cause.message : "未完成 H5P 操作，请重试。");
    } finally {
      pending.current = false;
      if (current()) setBusy(false);
    }
  }

  async function readHistory(next?: string) {
    await run(async current => {
      if (!next) {
        setSelected(undefined);
        setFile(undefined);
      }
      const page = await coreCommand<RecordPage>("teaching_list", next ? { cursor: next } : {});
      if (!current()) return;
      const rows = page.items.filter(isH5pObservation);
      setRecords(previous => next ? [...previous, ...rows.filter(row =>
        !previous.some(item => item.record.record_id === row.record.record_id))] : rows);
      setCursor(page.next_cursor);
      if (!next && !rows.length && !page.next_cursor) setMessage("暂无 H5P 作答，请先导入外部捕获。");
      if (!rows.length && page.next_cursor) setMessage("本页没有 H5P 记录，可以继续读取较早历史。");
    });
  }

  async function chooseRecord(record_id: string) {
    await run(async current => {
      setFile(undefined);
      setSelected(undefined);
      const row = await coreCommand<RecordView>("teaching_get", { record_id });
      if (!current()) return;
      if (row.record.record_id !== record_id || !isH5pObservation(row)) throw new Error("所选 H5P 记录无法确认。");
      setSelected(row);
    });
  }

  async function downloadContinuation() {
    if (!selected || selected.withdrawn || !file) return;
    await run(async current => {
      if (!file.name.toLowerCase().endsWith(".h5p") || file.size < 22 || file.size > H5P_PACKAGE_MAX_BYTES)
        throw new Error("请选择不超过 8 MiB 的原始 .h5p 课件。");
      const result = await prepareH5pContinuation(selected, new Uint8Array(await file.arrayBuffer()));
      if (!current()) return;
      downloadBytes(JSON.stringify(result, null, 2), result.record_id + "-resume.json", "application/json");
      setMessage("续做配置已交给浏览器下载。");
    });
  }

  return <section aria-label="H5P 外部作答续做">
    <h3>H5P 外部作答</h3>
    <p>核对同一份原课件后，可下载续做配置。</p>
    <details aria-label="外部续做方式"><summary>查看说明</summary><p>将下载的 player.options 交给外部 h5p-standalone 3.8.2 播放器，与原课件配合使用。</p></details>
    <H5pObservationImport onSaved={row => {
      setRecords(previous => [row, ...previous.filter(item => item.record.record_id !== row.record.record_id)]);
      setSelected(row);
      setFile(undefined);
    }} />
    <button type="button" disabled={busy} onClick={() => void readHistory()}>读取 H5P 历史</button>
    {records.length > 0 && <ul>{records.map(row => <li key={row.record.record_id}>
      <button type="button" disabled={busy} onClick={() => void chooseRecord(row.record.record_id)}>
        {row.record.purpose} · {row.record.knowledge_version} · {row.record.record_id.slice(-12)}
      </button>
      {row.withdrawn && <span> · 已撤回</span>}
    </li>)}</ul>}
    {cursor && <button type="button" disabled={busy} onClick={() => void readHistory(cursor)}>读取更早的教学历史</button>}
    {selected && <article aria-label="所选 H5P 外部观察">
      <p>固定知识版本 {selected.record.knowledge_version} · 外部观察 · 不计分</p>
      {selected.withdrawn ? <p>记录已撤回，仅供历史查阅。</p> : <>
        <label className="exchange-choose-file" data-disabled={busy}><span>选择原始 H5P 课件</span><input type="file" accept=".h5p" disabled={busy}
          onChange={event => { setFile(event.target.files?.[0]); setError(""); setMessage(""); event.target.value = ""; }} /></label>
        {file && <p>{file.name}</p>}
        <button type="button" disabled={!file || busy} onClick={() => void downloadContinuation()}>核对原件并下载续做配置</button>
      </>}
    </article>}
    {busy && <p role="status">正在核对 H5P 记录…</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}

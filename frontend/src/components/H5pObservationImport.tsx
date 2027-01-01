import { useEffect, useId, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { RecordView } from "../api/generated/teaching-contract";
import { RawReceiptButton } from "./DiagnosticConsole";
import { H5pCaptureRetained, previewH5pObservation, saveH5pObservation, type H5pObservationPreview } from "../presentation/h5pObservationImport";

type Knowledge = { knowledge_id: string; head: string };

export function H5pObservationImport({ onSaved }: { onSaved: (row: RecordView) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Knowledge[]>([]);
  const [knowledge, setKnowledge] = useState<Knowledge>();
  const [original, setOriginal] = useState<File>();
  const [capture, setCapture] = useState<File>();
  const [preview, setPreview] = useState<H5pObservationPreview>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [retained, setRetained] = useState<H5pCaptureRetained>();
  const owner = useId();
  const alive = useRef(true);
  const pending = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: { owner, dirty: false } }));
    };
  }, [owner]);

  function clearPreview() {
    setPreview(undefined);
    setRetained(undefined);
    setMessage("");
    setError("");
  }

  async function run(action: () => Promise<void>, saving = false) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    if (saving) window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: { owner, dirty: true } }));
    try {
      await action();
    } catch (cause) {
      if (alive.current) {
        if (cause instanceof H5pCaptureRetained) setRetained(cause);
        setError(cause instanceof Error ? cause.message : "未确认外部捕获，请重试。");
      }
    } finally {
      pending.current = false;
      if (alive.current) setBusy(false);
      if (saving) window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: { owner, dirty: false } }));
    }
  }

  async function search() {
    const q = query.trim();
    if (!q) return;
    clearPreview();
    setKnowledge(undefined);
    setResults([]);
    await run(async () => {
      const page = await coreCommand<{ items: Knowledge[] }>("search", { q, active_only: true });
      if (alive.current) {
        setResults(page.items);
        if (!page.items.length) setMessage("未找到匹配记录，请选择已关联参数来源的知识。");
      }
    });
  }

  async function check() {
    if (!knowledge || !original || !capture) return;
    clearPreview();
    await run(async () => {
      const result = await previewH5pObservation(knowledge.knowledge_id, original, capture);
      if (alive.current) setPreview(result);
    });
  }

  async function save() {
    if (!preview) return;
    await run(async () => {
      const result = await saveH5pObservation(preview, () => alive.current);
      if (!alive.current) return;
      setRetained(undefined);
      setPreview(undefined);
      setMessage(result.duplicate ? "已读回同一条已保存观察 · 不计分。" : "已保存捕获原件及外部观察 · 不计分。");
      onSaved(result.item);
    }, true);
  }

  return <details>
    <summary>导入 H5P 外部捕获</summary>
    <p>请选择已关联参数来源的知识，确认导入后会在当前工作区保留原始捕获文件。</p>
    <form onSubmit={event => { event.preventDefault(); void search(); }}>
      <label>查找 H5P 参数对应知识<input value={query} disabled={busy}
        onChange={event => { setQuery(event.currentTarget.value); clearPreview(); }} /></label>
      <button type="submit" disabled={busy || !query.trim()}>查找固定知识</button>
    </form>
    {results.length > 0 && <ul>{results.map((row,index) => <li key={row.knowledge_id}>
      <button type="button" disabled={busy} aria-pressed={knowledge?.knowledge_id === row.knowledge_id}
        onClick={() => { setKnowledge(row); clearPreview(); }}>选择知识 · {row.head}{results.filter(item=>item.head===row.head).length>1? ` · 同名第${index+1}项` : ""}</button>
    </li>)}</ul>}
    <label className="exchange-choose-file" data-disabled={busy}><span>选择待核对的 H5P 原课件</span><input type="file" accept=".h5p" disabled={busy}
      onChange={event => { setOriginal(event.currentTarget.files?.[0]); clearPreview(); }} /></label>
    <label className="exchange-choose-file" data-disabled={busy}><span>选择外部捕获 JSON</span><input type="file" accept=".json,application/json" disabled={busy}
      onChange={event => { setCapture(event.currentTarget.files?.[0]); clearPreview(); }} /></label>
    <button type="button" disabled={busy || !knowledge || !original || !capture} onClick={() => void check()}>预览外部观察</button>
    {preview && <section aria-label="固定 H5P 外部观察预览">
      <p>{preview.original} · {preview.capture}</p>
      <p>已核对关联知识「{knowledge?.head??"名称待确认"}」及对应原课件题目。</p>
      <p>选项记录 {preview.projection.external_draft_state.answers.length} 项
        {preview.projection.external_answered ? " · 有外部提交结果" : " · 仅保存作答草稿"} · 不计分</p>
      <RawReceiptButton label="外部课件记录详情" category="data" payload={{knowledge_id:preview.material.knowledge_id,subcontent_id:preview.material.subcontent_id,capture_sha256:preview.captureSha,package_sha256:preview.material.package_sha256,params_sha256:preview.material.params_sha256}}/>
      <button type="button" disabled={busy} onClick={() => void save()}>确认保留捕获并保存观察</button>
      <button type="button" disabled={busy} onClick={clearPreview}>取消预览</button>
    </section>}
    {busy && <p role="status">正在核对 H5P 捕获…</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {retained && <><p>已保留原始记录文件，保存结果尚未确认。</p><RawReceiptButton label="已保留的原件详情" category="data" payload={{source_id:retained.sourceId,original_sha256:retained.originalSha256}}/></>}
  </details>;
}

import { useEffect, useState } from "react";
import type { ModelConfiguration } from "../api/generated/model-configuration-contract";
import { localOption, localServices, missingLocalLanes, type LocalChoices, type LocalOption, type LocalService } from "../runtime/lmStudioPreset";
import { readModelInventory } from "../runtime/modelConnection";
import { RawReceiptButton } from "./DiagnosticConsole";

type Result =
  | { state: "pending"; cancel: () => void }
  | { state: "cancelled" | "timeout" }
  | { state: "failed"; error: unknown }
  | { state: "ready"; models: LocalOption[] };
type Row = { service: LocalService; result: Result };

function DirectoryStatus({ service, result }: Row) {
  switch (result.state) {
    case "pending": return <>查找中 <button type="button" aria-label={`取消查找 ${service.label} ${service.endpoint}`} onClick={result.cancel}>取消</button></>;
    case "cancelled": return <>已取消</>;
    case "timeout": return <>读取超时，请检查本机服务。</>;
    case "failed": return <>读取失败，请核对服务地址。<RawReceiptButton category="runtime" label="模型连接错误" payload={result.error}/></>;
    case "ready": return <>{result.models.length ? `列出 ${result.models.length} 个模型` : "目录为空"}</>;
  }
}

export function ModelDirectory({ configuration, saved, draftOnly, canAdd, onApply, onCancel }: {
  configuration: ModelConfiguration;
  saved: ModelConfiguration["profiles"];
  draftOnly: boolean;
  canAdd: boolean;
  onApply: (inventory: LocalOption[], choices: LocalChoices, single?: LocalOption) => void;
  onCancel: () => void;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [choices, setChoices] = useState<LocalChoices>({ fast: "", deep: "" });
  const [single, setSingle] = useState("");
  useEffect(() => {
    // One controller per explicitly listed service. Native reads may finish after
    // cancellation; never merge a late directory into this or another selection.
    const stops: (() => void)[] = [];
    const initial = localServices(saved).map((service): Row => {
      const controller = new AbortController();
      const { signal } = controller;
      const finish = (result: Result) => {
        if (signal.aborted) return;
        clearTimeout(timer);
        setRows(previous => previous.map(row => row.service === service ? { service, result } : row));
      };
      const stop = (state: "cancelled" | "timeout") => {
        finish({ state });
        controller.abort();
      };
      const timer = setTimeout(() => stop("timeout"), 5000);
      stops.push(() => { clearTimeout(timer); controller.abort(); });
      // React StrictMode runs an immediate setup/cleanup before the live effect.
      // Let that abandoned pass retire before issuing an IPC or GET request.
      queueMicrotask(() => {
        if (signal.aborted) return;
        void readModelInventory(service, signal).then(names => {
          finish({ state: "ready", models: [...new Set(names)].map(name => localOption(service, name)) });
        }, error => finish({ state: "failed", error }));
      });
      return { service, result: { state: "pending", cancel: () => stop("cancelled") } };
    });
    setRows(initial);
    return () => stops.forEach(stop => stop());
  }, [saved]);

  const models = rows.flatMap(({ result }) => result.state === "ready" ? result.models : []);
  const missing = missingLocalLanes(configuration);
  const selected = models.find(option => option.key === single);
  const options = <>
    <option value="">请选择模型</option>
    {models.map(({ key, model, service }) => <option key={key} value={key}>
      {model} · {service.label} · {service.endpoint}
    </option>)}
  </>;
  return <fieldset className="mdl-result">
    <legend>本机模型目录</legend>
    <div aria-live="polite">
      {rows.map(row => <div className="mdl-card" key={row.service.protocol + row.service.endpoint}>
        <span><strong>{row.service.label}</strong><small>{row.service.endpoint}</small></span>
        <span><DirectoryStatus {...row}/></span>
      </div>)}
    </div>
    <p>目录只列出名称，尚未确认加载状态或回答质量。本地失败不会转到云端。</p>
    {!missing.length && <p>现有用途绑定已完整，已有配置与输出预算保留，未重复保存。</p>}
    {!!models.length && !!missing.length && <>
      <p>选择本地对话模型，仅补齐 AI 回答、复测、材料问答和陪伴的空缺。同一模型可用于两种速度。</p>
      <div className="model-pairs">
        {missing.map(lane => <label key={lane}>{lane === "fast" ? "快速模型" : "深度模型"}
          <select value={choices[lane]} onChange={event => setChoices({ ...choices, [lane]: event.target.value })}>{options}</select>
        </label>)}
      </div>
      <button type="button" disabled={missing.some(lane => !choices[lane])}
        onClick={() => onApply(models, choices)}>{draftOnly ? "应用到草稿" : "保存所选模型与用途"}</button>
    </>}
    {canAdd && !!models.length && <details className="mdl-detail" open={!missing.length}>
      <summary>只添加模型，稍后分配用途</summary>
      <label>本地模型<select value={single} onChange={event => setSingle(event.target.value)}>{options}</select></label>
      <button type="button" disabled={!selected} onClick={() => selected && onApply(models, choices, selected)}>加入配置草稿</button>
    </details>}
    <button type="button" onClick={onCancel}>取消选择</button>
  </fieldset>;
}

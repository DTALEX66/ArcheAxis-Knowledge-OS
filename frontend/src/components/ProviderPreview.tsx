import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { AaosButton } from "../design-system/AaosPrimitives";
import { AaosSelect } from "../design-system/AaosSelect";
import {
  previewProvider, providerFailure, readProviders, type Registry, type ResolveRequest, type ResolvedRoute,
} from "../api/providerPreview";

const purposeLabels = {
  answer: "AI 回答", retest: "AI 复测", material: "材料问答", document_check: "文档核验",
  embedding: "向量嵌入", companion: "日常陪伴", speech: "语音朗读",
};
const gates = {
  DISABLED: "能力开关已关闭", ENABLED: "能力开关已开启",
  NO_KNOWN_GATE: "无对应开关", NOT_EVALUATED: "开关状态未确认",
};

function Result({plan, label}: {plan: ResolvedRoute; label: (id: string) => string}) {
  const {readiness, legacy_configuration: legacy, fallback, embedding_identity: index} = plan;
  const matches = (value: boolean | null) => value === null ? "未判断" : value ? "匹配" : "不匹配";
  return <div role="status">
    <strong>{label(plan.model.id)}</strong>
    <p>已登记 · {readiness.sdk_pin_required ? readiness.sdk_installed ? "SDK 已安装" : "SDK 未安装" : "无需 SDK"}
      {" · "}{readiness.execution === "NOT_WIRED" ? "未接入执行" : "已有通道未接入此计划"} · 未授权</p>
    <p>备用模型 · {fallback.candidates.map(c => label(c.model_id)).join("、") || "未指定"}。未尝试切换。</p>
    <p>已保存配置 · {legacy.binding_present ? "已有绑定" : "无绑定"} · {gates[legacy.permission_gate_state]}</p>
    {/* The gate is a stored availability flag, not an authorization or a live channel. */}
    <p>能力开关只表示已登记项可用，不等于已授权；当前运行未授权、未接入执行，也不会调用模型。</p>
    {legacy.binding_present && <p>协议{matches(legacy.protocol_match)} · 模型{matches(legacy.model_match)}
      {" · "}{legacy.credential_bound ? "已有凭证绑定" : "无凭证绑定"}</p>}
    {index && <p>{index.preserved ? "已核对原有索引绑定" : "尚无原有索引绑定"}。未迁移索引。</p>}
  </div>;
}

function Plans({registry, canRead, panelRef}: {registry: Registry; canRead: () => boolean; panelRef: RefObject<HTMLDivElement>}) {
  const [purpose, setPurpose] = useState(registry.purposes[0].purpose);
  const [lane, setLane] = useState<ResolveRequest["lane"]>("deep");
  const [selected, setSelected] = useState("");
  const [fallback, setFallback] = useState("");
  const [plan, setPlan] = useState<ResolvedRoute>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  function clear() {
    sequence.current++;
    setPlan(undefined);
    setError("");
    setBusy(false);
  }
  useEffect(() => {
    window.addEventListener("archeaxis-model-configuration-saved", clear);
    window.addEventListener("workspace-invalidated", clear);
    window.addEventListener("workspace-restore-start", clear);
    return () => {
      sequence.current++;
      window.removeEventListener("archeaxis-model-configuration-saved", clear);
      window.removeEventListener("workspace-invalidated", clear);
      window.removeEventListener("workspace-restore-start", clear);
    };
  }, []);
  const route = registry.purposes.find(p => p.purpose === purpose)!;
  const model = selected || route.routes[lane];
  const label = (id: string) => {
    const item = registry.models.find(m => m.id === id)!;
    const provider = registry.providers.find(p => p.id === item.provider_id)!;
    return provider.display_name + " · " + item.display_name.split(" (")[0];
  };
  const choices = registry.models.filter(m => m.capabilities.includes(route.capability))
    .map(m => ({value: m.id, label: label(m.id)}));
  async function preview() {
    if (!canRead()) return;
    clear();
    const current = sequence.current;
    setBusy(true);
    try {
      const value = await previewProvider(registry, {purpose, lane, model,
        ...(fallback && {fallback_mode: "explicit", fallback: [fallback]})});
      if (current === sequence.current) setPlan(value);
    } catch (cause) {
      if (current === sequence.current) setError(providerFailure(cause));
    } finally {
      if (current === sequence.current) setBusy(false);
    }
  }
  function reset() { clear(); setSelected(""); setFallback(""); }
  return <div ref={panelRef} className="model-advanced mdl-result">
    <p>{registry.providers.length} 家供应商 · {registry.models.length} 个登记模型。仅查看已保存的配置，不调用模型或更改授权。</p>
    <div className="model-pairs">
      <AaosSelect label="预览用途" value={purpose}
        options={registry.purposes.map(p => ({value: p.purpose, label: purposeLabels[p.purpose]}))}
        onValueChange={next => { reset(); setPurpose(next); }}/>
      <AaosSelect label="预览模式" value={lane}
        options={[{value: "fast", label: "快速"}, {value: "deep", label: "深度"}]}
        onValueChange={next => { reset(); setLane(next); }}/>
      <AaosSelect label="首选模型" value={model} options={choices}
        onValueChange={next => { reset(); setSelected(next); }}/>
      <AaosSelect label="备用模型" value={fallback || "none"}
        options={[{value: "none", label: "不切换"}, ...choices.filter(o => o.value !== model)]}
        onValueChange={next => { clear(); setFallback(next === "none" ? "" : next); }}/>
    </div>
    <AaosButton busy={busy} onClick={preview}>预览匹配计划</AaosButton>
    {error && <p role="alert">{error}</p>}
    {plan && <Result plan={plan} label={label}/>}
    <details><summary>查看全部供应商</summary>
      {registry.providers.map(provider => <p key={provider.id}>
        {provider.display_name}（{provider.kind === "local" ? "本地" : "云端"}） · {
          registry.models.filter(m => m.provider_id === provider.id).map(m => m.display_name.split(" (")[0]).join("、") || "未登记模型"}
      </p>)}
    </details>
  </div>;
}

// P19 tabs are force-mounted. Only a deliberate user action may read the directory.
export function ProviderPreview() {
  const [registry, setRegistry] = useState<Registry>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [notice, setNotice] = useState("");
  const pending = useRef<symbol | null>(null);
  const directoryActive = useRef(false);
  const restoreActive = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const feedback = useRef<HTMLParagraphElement>(null);
  const returnFocus = useRef(false);

  useEffect(() => {
    function invalidate() {
      const focused = document.activeElement;
      if (panel.current?.contains(focused) || (restoreActive.current && focused === trigger.current)) {
        returnFocus.current = true;
      }
      pending.current = null;
      directoryActive.current = false;
      setBusy(false);
      setRegistry(undefined);
      setError("");
      setNotice("工作区已变化，请重新读取模型目录与匹配计划。");
    }
    const pause = () => { restoreActive.current = true; setRestoring(true); invalidate(); };
    const resume = () => { restoreActive.current = false; setRestoring(false); };
    window.addEventListener("workspace-invalidated", invalidate);
    window.addEventListener("workspace-restore-start", pause);
    window.addEventListener("workspace-restore-finish", resume);
    return () => {
      pending.current = null;
      directoryActive.current = false;
      returnFocus.current = false;
      window.removeEventListener("workspace-invalidated", invalidate);
      window.removeEventListener("workspace-restore-start", pause);
      window.removeEventListener("workspace-restore-finish", resume);
    };
  }, []);

  useLayoutEffect(() => {
    if (!returnFocus.current) return;
    const focused = document.activeElement;
    if (focused && focused !== document.body && focused !== feedback.current &&
        focused !== trigger.current && !panel.current?.contains(focused)) {
      returnFocus.current = false;
      return;
    }
    if (restoring) feedback.current?.focus();
    else { returnFocus.current = false; trigger.current?.focus(); }
  }, [registry, restoring, notice]);

  async function load() {
    if (pending.current || restoreActive.current) return;
    const request = Symbol();
    pending.current = request;
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const next = await readProviders();
      if (pending.current === request) {
        directoryActive.current = true;
        setRegistry(next);
      }
    } catch (cause) {
      if (pending.current === request) setError(providerFailure(cause));
    } finally {
      if (pending.current === request) { pending.current = null; setBusy(false); }
    }
  }
  const canRead = () => directoryActive.current && !restoreActive.current;
  return <div className="model-settings-view">
    <div><AaosButton ref={trigger} busy={busy} disabled={restoring} onClick={() => {
      if (restoreActive.current) return;
      if (registry) { directoryActive.current = false; setRegistry(undefined); }
      else void load();
    }}>
      {registry ? "收起模型目录" : "查看模型目录与匹配计划"}
    </AaosButton></div>
    {(restoring || notice) && <p ref={feedback} tabIndex={-1} role="status">{restoring ? "工作区正在恢复，暂时无法读取模型目录与匹配计划。" : notice}</p>}
    {error && <p role="alert">{error}</p>}
    {registry && <Plans registry={registry} canRead={canRead} panelRef={panel}/>}
  </div>;
}

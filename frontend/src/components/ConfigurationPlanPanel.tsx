import { useEffect, useRef, useState } from "react";
import { readHostConfigurationPlans } from "../api/uiHost";
import type { ConfigurationPlanCatalog } from "../api/generated/core-contract";
import { capabilityDisplayId, capabilityOperationName } from "../presentation/capabilityCenter";
import { localDirectoryBase } from "../runtime/lmStudioPreset";
import { RawReceiptButton } from "./DiagnosticConsole";

// Older hosts returned a pair of plans even for cloud profiles. A download
// has no endpoint, so require a unique matching local service before showing it.
function localPlans(plans: ConfigurationPlanCatalog["plans"]) {
  const models = new Map<string, string | null>();
  for (const plan of plans) {
    if (plan.mode !== "existing_service") continue;
    const local = !models.has(plan.profile_id) && !plan.source.endsWith("/") &&
      localDirectoryBase(plan.source, "ollama") !== null;
    models.set(plan.profile_id, local ? plan.model : null);
  }
  return plans.filter(plan => models.get(plan.profile_id) === plan.model);
}

export function ConfigurationPlanPanel() {
  const [catalog, setCatalog] = useState<ConfigurationPlanCatalog | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("尚未读取计划。");
  const pending = useRef<symbol | null>(null);
  const [restoring, setRestoring] = useState(false);
  useEffect(() => {
    function invalidate() {
      pending.current = null;
      setBusy(false);
      setCatalog(null);
      setMessage("配置或工作区已变化，请重新读取计划。");
    }
    const pause = () => { setRestoring(true); invalidate(); };
    const resume = () => { setRestoring(false); };
    window.addEventListener("archeaxis-model-configuration-saved", invalidate);
    window.addEventListener("workspace-invalidated", invalidate);
    window.addEventListener("workspace-restore-start", pause);
    window.addEventListener("workspace-restore-finish", resume);
    return () => {
      pending.current = null;
      window.removeEventListener("archeaxis-model-configuration-saved", invalidate);
      window.removeEventListener("workspace-invalidated", invalidate);
      window.removeEventListener("workspace-restore-start", pause);
      window.removeEventListener("workspace-restore-finish", resume);
    };
  }, []);
  async function read() {
    if (pending.current || restoring) return;
    const request = Symbol();
    pending.current = request;
    setBusy(true);
    setCatalog(null);
    setMessage("正在读取已保存的配置…");
    try {
      const next = await readHostConfigurationPlans();
      if (pending.current === request) {
        setCatalog({ ...next, plans: localPlans(next.plans) });
        setMessage("已读取当前配置中已保存的版本。服务可用性与安装状态尚未验证。");
      }
    } catch {
      if (pending.current === request) setMessage("计划读取失败，当前状态未知。请手动重试。");
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  return <section aria-label="配置与部署计划" className="card" style={{ padding: 16, overflowWrap: "anywhere" }}>
    <h2>配置与部署计划</h2>
    <p>这里只列出已保存的本机服务，不包含未保存的模型草稿和云端服务。读取计划不会连接服务、下载或安装模型。</p>
    <button disabled={busy || restoring} onClick={() => void read()}>读取配置与部署计划</button>
    <p role="status">{restoring ? "工作区正在恢复，暂时无法读取计划。" : message}</p>
    {catalog && <>
      <p>上次读取的配置版本 {catalog.configuration_revision}</p>
      <RawReceiptButton label="本机配置与下载计划" category="runtime" payload={{
        configuration_revision:catalog.configuration_revision, configuration_sha256:catalog.configuration_sha256,
        note:"配置指纹不代表模型文件已校验", modules:catalog.modules.map(row=>({capability:row.capability,display_name:capabilityDisplayId(row.capability),enabled:row.enabled})),
        plans:catalog.plans.map(plan=>({plan_id:plan.plan_id,profile_id:plan.profile_id,model:plan.model,artifact_sha256:plan.artifact_sha256,version:plan.version,size_bytes:plan.size_bytes}))
      }} />
      <h3>已登记功能</h3>
      {catalog.modules.length === 0 ? <p>当前未登记功能。</p> : <ul>{catalog.modules.map(row => <li key={row.capability}>
        {row.capability === "text.extract" ? "文字解析" : capabilityOperationName(row.capability)} · {row.enabled === null ? "启用状态未知" : row.enabled ? "已启用（可能为默认设置）" : "已停用"} · 实际运行尚未验证
      </li>)}</ul>}
      <h3>服务与下载候选</h3>
      {catalog.plans.length === 0 && <p>这个版本没有可展示的本机服务计划。</p>}
      {catalog.plans.map(plan => <article key={plan.plan_id}>
        <h4>{plan.model} · {plan.mode === "existing_service" ? "已有本机服务" : "本机下载"}</h4>
        <p>来源：{plan.source ?? "未知，尚无获准来源"} · 版本：{plan.version ?? "未知"} · 大小：{plan.size_bytes === null ? "未知" : `${plan.size_bytes} 字节`}</p>
        <p>{plan.mode === "existing_service" ? "尚未检查服务连接；本次只读取配置，不会连接服务或更改当前模型。连接前仍需检查权限。" : "暂不可下载或安装：还没有可用的安装工具与已获允许的下载来源。本次未创建文件。"}</p>
        <p>{plan.artifact_sha256 === null ? "文件指纹尚未登记" : "已登记文件指纹；实际文件仍需核验"}</p>
      </article>)}
    </>}
  </section>;
}

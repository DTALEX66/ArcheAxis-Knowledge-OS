import { productEdition, productName } from "../presentation/productIdentity";
import { useState, type ReactNode } from "react";
import { coreCommand } from "../api/core";
import type { MachineConfigurationDto } from "../api/generated/core-contract";
import { ModelTaskRoles } from "./ModelTaskRoles";
import { DiagnosticDetails } from "./DiagnosticDetails";

type Check = {name:string; read:() => Promise<{caption:string; details:unknown}>};

function ReadStatus({name,read}: Check) {
  const [busy,setBusy] = useState(false);
  const [result,setResult] = useState<{caption:string; details:unknown}|null>(null);
  async function run() {
    if (busy) return;
    setBusy(true);
    setResult(null);
    try { setResult(await read()); }
    catch (reason) { setResult({caption:"读取失败，状态未知。", details:reason}); }
    finally { setBusy(false); }
  }
  return <div>
    <button type="button" disabled={busy} onClick={() => void run()}>{name}</button>
    {busy && <span role="status">正在读取…</span>}
    {result && <>
      <p role="status">{result.caption}</p>
      <details><summary>查看详情</summary><DiagnosticDetails payload={result.details}/></details>
    </>}
  </div>;
}

async function version() {
  const value = await coreCommand<Record<string, unknown>>("system_version");
  if (value.runtime !== "archeaxis-api" || typeof value.contract !== "string" ||
      !Number.isInteger(value.schema_version) || typeof value.sqlite_version !== "string") {
    throw new Error("运行身份无法核实");
  }
  const product = value.product as {version?:unknown;channel?:unknown}|undefined;
  const build = typeof product?.version === "string" && typeof product?.channel === "string"
    ? ` · ${product.version} ${product.channel.toUpperCase()}` : "";
  return {caption:`Core 已连接${build} · SQLite ${value.sqlite_version}`, details:value};
}

async function connection() {
  const status = await coreCommand<MachineConfigurationDto>("machine_configuration");
  return {caption:status.worker_registered ? "已配置本地服务，未验证推理。" : "本地回答服务尚未配置。", details:status};
}

export function VersionSourcePanel({children}: {children:ReactNode}) {
  return <section className="diagnostic-runtime" aria-label="版本与连接">
    <h4>版本与连接</h4>
    <p aria-label="关于星环知识系统">{productName} · {productEdition}</p>
    {children}
    <ReadStatus name="核对组件版本" read={version}/>
    <ReadStatus name="读取模型配置状态" read={connection}/>
    <details><summary>模型与工具说明</summary><ModelTaskRoles capabilities={null}/></details>
  </section>;
}

import { useState } from "react";
import { diagnosticDisplayDetails, safeDiagnosticDetails } from "../presentation/diagnosticDetails";

export function DiagnosticDetails({payload}: {payload: unknown}) {
  const [status,setStatus] = useState("");
  const redacted = safeDiagnosticDetails(payload);
  const text = JSON.stringify(redacted, null, 2);
  const displayed = JSON.stringify(diagnosticDisplayDetails(redacted), null, 2);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("已复制脱敏详情");
    } catch {
      setStatus(displayed === text ? "复制失败，请手动选择下方内容。" : "复制失败，请重试。下方显示的是当前名称。");
    }
  }
  return <>
    <button type="button" onClick={() => void copy()}>复制脱敏详情</button>
    <span role="status">{status}</span>
    {displayed !== text && <p>下方使用当前名称。复制的脱敏详情保留原始名称和技术标识。</p>}
    <pre>{displayed}</pre>
  </>;
}

import { useState } from "react";
import { safeDiagnosticDetails } from "../presentation/diagnosticDetails";

export function DiagnosticDetails({payload}: {payload: unknown}) {
  const [status,setStatus] = useState("");
  const text = JSON.stringify(safeDiagnosticDetails(payload),null,2);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("已复制脱敏详情");
    } catch {
      setStatus("复制失败，请手动选择下方内容。");
    }
  }
  return <>
    <button type="button" onClick={() => void copy()}>复制脱敏详情</button>
    <span role="status">{status}</span>
    <pre>{text}</pre>
  </>;
}

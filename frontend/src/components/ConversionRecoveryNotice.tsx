import { conversionRecovery } from "../presentation/conversionRecovery";
import { RawReceiptButton } from "./DiagnosticConsole";

/** Guidance only: execution and retry remain governed by the existing job controls. */
export function ConversionRecoveryNotice({ status }: { status: unknown }) {
  const recovery = conversionRecovery(status);
  if (!recovery) return null;
  return <section aria-label="语音转写组件恢复指引">
    <h4>{recovery.title}</h4>
    <p>原件已保留，请先补齐语音转写组件。</p>
    <details><summary>查看说明</summary>
      <p>请维护人员补齐获准模型或修复登记位置，应用不会自动下载模型。</p>
      <p>当前界面没有语音模型目录选择器。</p>
      <p>重启后在原件中核对状态再重试，无需重新导入原件。</p>
    </details>
    <RawReceiptButton label="语音转写模型缺失诊断" category="data" payload={status}/>
  </section>;
}

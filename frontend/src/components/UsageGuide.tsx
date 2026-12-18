import { AaosIcon, type AaosIconName } from "./AaosIcon";
import { FIRST_USE_STEPS, requestFirstUseGuide } from "./FirstUseGuide";
import "./UsageGuide.css";

export type GuideStep = { label: string; description: string; icon: AaosIconName };

const icons: readonly AaosIconName[] = ["Import", "Source", "Research", "Knowledge", "Review", "Settings", "HumanAi", "Review", "Source", "Apps"];
export const USAGE_GUIDE_STEPS: readonly GuideStep[] = FIRST_USE_STEPS.map((step, index) => ({ label: step.label, description: step.description, icon: icons[index] }));

/** Settings → 使用引导: the finite product loop without adding home-page chrome. */
export function UsageGuidePanel() {
  return <div className="usage-guide-panel">
    <p>导入、阅读和记笔记都不需要模型。</p>
    <button className="usage-guide-resume" type="button" onClick={requestFirstUseGuide}>开始或继续首次使用引导</button>
    <ol className="usage-guide-steps">
      {USAGE_GUIDE_STEPS.map((step, index) => <li key={step.label}>
        <span className="usage-guide-icon" aria-hidden="true"><AaosIcon name={step.icon} size={20}/></span>
        <span className="usage-guide-index" aria-hidden="true">{index + 1}</span>
        <span><strong>{step.label}</strong><small>{step.description}</small></span>
      </li>)}
    </ol>
    <p className="usage-guide-note">可在「模型与连接」配置本机模型，云端请求需逐次确认上传与费用。</p>
  </div>;
}

import type { RefObject } from "react";
import { AaosIcon, type AaosIconName } from "./AaosIcon";
import { FIRST_USE_STEPS, requestFirstUseGuide } from "./FirstUseGuide";
import { revealDisclosureStart } from "../presentation/revealDisclosureStart";
import "./UsageGuide.css";

export type GuideStep = { label: string; description: string; icon: AaosIconName };

const icons: readonly AaosIconName[] = ["Import", "Source", "Research", "Knowledge", "Review", "Settings", "HumanAi", "Review", "Source", "Apps"];
export const USAGE_GUIDE_STEPS: readonly GuideStep[] = FIRST_USE_STEPS.map((step, index) => ({ label: step.label, description: step.description, icon: icons[index] }));

/** Reveal the first complete guide row within its own appearance scroller. */
export function revealUsageGuideStart(owner: HTMLElement, details: HTMLDetailsElement): void {
  const first = details.querySelector<HTMLElement>(":scope > .usage-guide-steps > li:first-child");
  if (first) revealDisclosureStart(owner, details, first);
}

/** Settings → 使用引导: the finite product loop without adding home-page chrome. */
export function UsageGuidePanel({ scrollOwner }: { scrollOwner?: RefObject<HTMLElement | null> } = {}) {
  return <div className="usage-guide-panel">
    <h3>使用引导</h3>
    <p>按任务查找，或按 F1 查看本页提示。</p>
    <button className="usage-guide-resume" type="button" onClick={()=>requestFirstUseGuide("center")}>开始或继续首次使用引导</button>
    <button className="usage-guide-resume" type="button" onClick={()=>requestFirstUseGuide("welcome")}>重新体验</button>
    <details className="usage-guide-reference" onToggle={event => {
      const owner = scrollOwner?.current;
      if (owner) revealUsageGuideStart(owner, event.currentTarget);
    }}>
      <summary>查看完整引导步骤</summary>
      <ol className="usage-guide-steps">
      {USAGE_GUIDE_STEPS.map((step, index) => <li key={step.label}>
        <span className="usage-guide-icon" aria-hidden="true"><AaosIcon name={step.icon} size={20}/></span>
        <span className="usage-guide-index" aria-hidden="true">{index + 1}</span>
        <span><strong>{step.label}</strong><small>{step.description}</small></span>
      </li>)}
      </ol>
    </details>
    <p className="usage-guide-note">可在「模型与连接」配置本机模型，云端请求需逐次确认上传与费用。</p>
  </div>;
}

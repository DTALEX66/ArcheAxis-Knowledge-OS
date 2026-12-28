import type { RefObject } from "react";
import { AaosIcon, type AaosIconName } from "./AaosIcon";
import { FIRST_USE_STEPS, requestFirstUseGuide } from "./FirstUseGuide";
import "./UsageGuide.css";

export type GuideStep = { label: string; description: string; icon: AaosIconName };

const icons: readonly AaosIconName[] = ["Import", "Source", "Research", "Knowledge", "Review", "Settings", "HumanAi", "Review", "Source", "Apps"];
export const USAGE_GUIDE_STEPS: readonly GuideStep[] = FIRST_USE_STEPS.map((step, index) => ({ label: step.label, description: step.description, icon: icons[index] }));

/** Reveal the first complete guide row within its own appearance scroller.
 * Keep the disclosure summary/focus, the surrounding pane and unrelated
 * settings untouched. An exceptionally tall row still scrolls normally. */
export function revealUsageGuideStart(owner: HTMLElement, details: HTMLDetailsElement): void {
  if (!details.open || !owner.contains(details) || owner.clientHeight === 0 || owner.scrollHeight <= owner.clientHeight) return;
  const summary = details.querySelector<HTMLElement>(":scope > summary");
  const first = details.querySelector<HTMLElement>(":scope > .usage-guide-steps > li:first-child");
  if (!summary || !first) return;
  const start = owner.getBoundingClientRect().top + owner.clientTop;
  const end = start + owner.clientHeight;
  const style = getComputedStyle(owner);
  const paddingStart = Number.parseFloat(style.scrollPaddingBlockStart) || 0;
  const paddingEnd = Number.parseFloat(style.scrollPaddingBlockEnd) || 0;
  const needed = Math.ceil(first.getBoundingClientRect().bottom - end + paddingEnd);
  const keepSummary = Math.floor(summary.getBoundingClientRect().top - start - paddingStart);
  const available = owner.scrollHeight - owner.clientHeight - owner.scrollTop;
  const step = Math.min(needed, keepSummary, available);
  if (step > 0) owner.scrollTop += step;
}

/** Settings → 使用引导: the finite product loop without adding home-page chrome. */
export function UsageGuidePanel({ scrollOwner }: { scrollOwner?: RefObject<HTMLElement | null> } = {}) {
  return <div className="usage-guide-panel">
    <h3>首次使用引导</h3>
    <p>导入、阅读和记笔记都不需要模型。</p>
    <button className="usage-guide-resume" type="button" onClick={requestFirstUseGuide}>开始或继续首次使用引导</button>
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
    <p className="usage-guide-note">可在「模型与匹配」配置本机模型，云端请求需逐次确认上传与费用。</p>
  </div>;
}

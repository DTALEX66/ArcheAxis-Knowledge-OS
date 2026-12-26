import { motion } from "motion/react";
import { ProjectHandoffReader } from "./ProjectHandoffReader";
import type { KeyboardEvent, ReactNode } from "react";
import { AaosIcon, type AaosIconName } from "./AaosIcon";
import { UI_DAILY_ENTRY_POINTS, UI_FIXED_ENTRY_POINTS, uiEntryForPage } from "../presentation/uiPages";

const railIcons: Readonly<Record<string, AaosIconName>> = {
  "01": "Home", "02": "Folder", "06": "Knowledge", "05": "Compare", "13": "Sparkles", "19": "Settings",
};
const entries = [...UI_DAILY_ENTRY_POINTS, ...UI_FIXED_ENTRY_POINTS].map(entry => ({
  page: entry.pageId, label: entry.label, icon: railIcons[entry.pageId] ?? "Home",
  kind: entry.pageId === "19" ? "settings" : "primary",
}));

export function workspaceEntryLabel(pageId?:string) {
  return entries.find(entry=>entry.page===pageId)?.label;
}

export function FusionWorkspaceRail({ pageId, onPage, onNavigation, viewTools, mast }: {
  mast?: (settings:ReactNode, navigation:ReactNode) => ReactNode;
  viewTools?: ReactNode;
  pageId?: string;
  onPage: (page: string, keepRailFocus?: boolean) => boolean | void;
  onNavigation: () => void;
}) {
  const current = uiEntryForPage(pageId ?? "")?.pageId;

  function navigateByKey(event: KeyboardEvent<HTMLElement>) {
    // Ignore key events bubbling out of the portalled handoff dialog.
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(".tide-areas button, button[data-nav-kind=settings]"));
    const index = controls.indexOf(event.target as HTMLButtonElement);
    if (index < 0) return;
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
        event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const count = controls.length;
    let next: number;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowRight": next = (index + 1) % count; break;
      case "ArrowUp":
      case "ArrowLeft": next = (index + count - 1) % count; break;
      case "Home": next = 0; break;
      case "End": next = count - 1; break;
      default: return;
    }
    event.preventDefault();
    const target = controls[next];
    const page = target.dataset.pageId;
    // Only Enter or Space opens collaboration. A refused page change keeps focus.
    if (!page || onPage(page, true) !== false) target.focus();
  }

  function entry({page, label, icon, kind}: typeof entries[number]) {
    return <button key={page} type="button" title={label} aria-label={label}
      data-page-id={page} data-nav-kind={kind} aria-current={page === current ? "page" : undefined}
      onClick={() => onPage(page)}>
      {page === current && kind === "primary" && <motion.i aria-hidden="true" className="tide-lens" layoutId="tide-current"
        transition={{type:"spring", stiffness:420, damping:34}}/>}
      <AaosIcon name={icon} size={18} />
      <span>{label}</span>
    </button>;
  }
  const settings = entries.filter(item => item.kind === "settings").map(entry);
  const navigation = <button type="button" className="fusion-navigation-trigger" aria-label="全部页面，打开产品导航" title="全部页面与能力" onClick={onNavigation}>
    <AaosIcon name="Apps" size={19} /><span>全部页面</span>
  </button>;
  return <nav className="fusion-rail" aria-label="工作区入口" onKeyDown={navigateByKey}>
    <div className="tide-areas">
      {entries.filter(item => item.kind === "primary").map(entry)}
      <ProjectHandoffReader navigation/>
    </div>
    {mast ? mast(settings,navigation) : <>{settings}
    {viewTools && <div className="orbit-view-section" role="group" aria-label="工作视图">
      <span>工作视图</span>
      {viewTools}
    </div>}
    {navigation}</>}
  </nav>;
}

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

export function FusionWorkspaceRail({ pageId, onPage, onNavigation, viewTools }: {
  viewTools?: ReactNode;
  pageId?: string;
  onPage: (page: string, keepRailFocus?: boolean) => boolean | void;
  onNavigation: () => void;
}) {
  const current = uiEntryForPage(pageId ?? "")?.pageId;

  function navigateByKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
        event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    let next: number;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowRight": next = (index + 1) % entries.length; break;
      case "ArrowUp":
      case "ArrowLeft": next = (index + entries.length - 1) % entries.length; break;
      case "Home": next = 0; break;
      case "End": next = entries.length - 1; break;
      default: return;
    }
    event.preventDefault();
    const page = entries[next].page;
    if (onPage(page, true) !== false) {
      event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`button[data-page-id="${page}"]`)?.focus();
    }
  }

  return <nav className="fusion-rail" aria-label="工作区入口">
    {entries.map(({ page, label, icon, kind }, index) => <button key={page} type="button" title={label}
      data-page-id={page} data-nav-kind={kind} aria-current={page === current ? "page" : undefined}
      onKeyDown={event => navigateByKey(event, index)} onClick={() => onPage(page)}>
      <AaosIcon name={icon} size={18} />
      <span>{label}</span>
    </button>)}
    {viewTools && <div className="orbit-view-section" role="group" aria-label="工作视图">
      <span>工作视图</span>
      {viewTools}
    </div>}
    <button type="button" className="fusion-navigation-trigger" aria-label="全部页面，打开产品导航" title="全部页面与能力" onClick={onNavigation}>
      <AaosIcon name="Apps" size={19} />
      <span>全部页面</span>
    </button>
  </nav>;
}

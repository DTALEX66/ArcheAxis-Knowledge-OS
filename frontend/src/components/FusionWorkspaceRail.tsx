import type { KeyboardEvent, ReactNode } from "react";
import { AaosIcon, type AaosIconName } from "./AaosIcon";
import { uiEntryForPage } from "../presentation/uiPages";

const entries: ReadonlyArray<{ page: string; label: string; icon: AaosIconName }> = [
  { page: "01", label: "工作台", icon: "Home" },
  { page: "02", label: "资料与知识", icon: "Folder" },
  { page: "05", label: "研究与比较", icon: "Compare" },
  { page: "06", label: "学习与表达", icon: "Knowledge" },
  { page: "13", label: "AI 复用", icon: "Sparkles" },
];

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
    {entries.map(({ page, label, icon }, index) => <button key={page} type="button" title={label}
      data-page-id={page} aria-current={page === current ? "page" : undefined}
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

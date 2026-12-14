import type { KeyboardEvent } from "react";
import { AaosIcon, workspaceEntryIcon } from "./AaosIcon";
import { uiEntryForPage } from "../presentation/uiPages";

const entries: ReadonlyArray<{ page: string; label: string }> = [
  { page: "01", label: "工作台" },
  { page: "02", label: "资料与知识" },
  { page: "05", label: "研究与比较" },
  { page: "06", label: "学习与表达" },
  { page: "13", label: "AI 助手" },
];

export function FusionWorkspaceRail({ pageId, onPage, navigationOpen, onNavigation }: {
  pageId?: string;
  onPage: (page: string, keepRailFocus?: boolean) => boolean | void;
  navigationOpen: boolean;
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
    {entries.map(({ page, label }, index) => <button key={page} type="button" title={label}
      data-page-id={page} aria-current={page === current ? "page" : undefined}
      onKeyDown={event => navigateByKey(event, index)} onClick={() => onPage(page)}>
      <AaosIcon name={workspaceEntryIcon(page)} />
      <span>{label}</span>
    </button>)}
    <button type="button" className="fusion-navigation-trigger" aria-label="全部页面，打开产品导航" title="全部页面与能力"
      aria-haspopup="dialog" aria-expanded={navigationOpen} onClick={onNavigation}>
      <AaosIcon name="Panel" />
      <span>全部页面</span>
    </button>
  </nav>;
}

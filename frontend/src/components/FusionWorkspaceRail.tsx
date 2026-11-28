import { AaosIcon, type AaosIconName } from "./AaosIcon";
import { uiEntryForPage } from "../presentation/uiPages";

const entries: ReadonlyArray<{ page: string; label: string; icon: AaosIconName }> = [
  { page: "01", label: "工作台", icon: "Home" },
  { page: "02", label: "资料与知识", icon: "Knowledge" },
  { page: "05", label: "研究与比较", icon: "Research" },
  { page: "06", label: "学习与表达", icon: "Learning" },
  { page: "13", label: "AI 助手", icon: "HumanAi" },
];

export function FusionWorkspaceRail({ pageId, onPage, onNavigation }: {
  pageId?: string;
  onPage: (page: string) => void;
  onNavigation: () => void;
}) {
  const current = uiEntryForPage(pageId ?? "")?.pageId;
  return <nav className="fusion-rail" aria-label="工作区入口">
    {entries.map(({ page, label, icon }) => <button key={page} type="button" title={label}
      data-page-id={page} aria-current={page === current ? "page" : undefined} onClick={() => onPage(page)}>
      <AaosIcon name={icon} size={20} />
      <span>{label}</span>
    </button>)}
    <button type="button" className="fusion-navigation-trigger" aria-label="全部页面，打开产品导航" title="全部页面与能力" onClick={onNavigation}>
      <AaosIcon name="Apps" size={19} />
      <span>全部页面</span>
    </button>
  </nav>;
}

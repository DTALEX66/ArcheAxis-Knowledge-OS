import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import { App } from "../app/App";
import { UI_DAILY_ENTRY_POINTS, UI_FIXED_ENTRY_POINTS, UI_PAGES } from "../presentation/uiPages";
import { LearningSpace } from "../spaces/LearningSpace";
import userEvent from "@testing-library/user-event";

describe("OSUI v3 production contract", () => {
  it("exposes the six daily entries with preserved semantic pages and a detail-only page 18", async () => {
    const user = userEvent.setup();
    render(<App/>);
    expect(UI_PAGES).toHaveLength(23);
    if (!screen.getByTitle("更多").closest("details")!.open) await user.click(screen.getByTitle("更多"));
    await user.click(screen.getByRole("button", { name: "全部页面，打开产品导航" }));
    const rail=screen.getByRole("navigation",{name:"主空间导航"});
    for(const entry of [...UI_DAILY_ENTRY_POINTS,...UI_FIXED_ENTRY_POINTS]) expect(within(rail).getByRole("button",{name:entry.label})).toBeInTheDocument();
    expect(within(rail).queryByRole("button",{name:"研究空间"})).toBeNull();
    expect(within(rail).queryByRole("button",{name:"能力详情"})).toBeNull();
  });
  it("renders the product workbench instead of a generic status dashboard", () => {
    render(<App />);

    expect(document.querySelector(".app-shell")).toBeInTheDocument();
    expect(document.querySelector(".dock-workspace, .space-view")).toBeInTheDocument();
    const main = screen.getByRole("main", { name: "当前空间内容" });
    expect(within(main).getByRole("heading", { name: /工作台/, level: 1 })).toBeInTheDocument();
  });

  it("renders one complete product shell with global commands and contextual navigation", async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByRole("button", { name: "打开全局命令" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "显示相关资料" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "展开活动坞" })).toBeNull();
    if (!screen.getByTitle("更多").closest("details")!.open) await user.click(screen.getByTitle("更多"));
    const activity=within(screen.getByRole("region",{name:"活动与发送状态"}));
    expect(activity.getByRole("button",{name:"刷新活动"})).toBeEnabled();
    expect(activity.getByRole("button",{name:"任务与记录"})).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "全部页面，打开产品导航" }));
    expect(screen.getByRole("navigation", { name: "主空间导航" })).toBeInTheDocument();
  });

  it("uses the global command palette to reach an actual content surface", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: "打开全局命令" }));
    expect(screen.getByRole("dialog", { name: "全局命令" })).toBeInTheDocument();
    await user.type(screen.getByRole("searchbox", { name: "搜索空间或命令" }), "阅读与编辑");
    await user.click(screen.getByRole("option", { name: /阅读与编辑/ }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "全局命令" })).not.toBeInTheDocument());
    expect((await screen.findAllByRole("heading", { name: "阅读与编辑" })).length).toBeGreaterThan(0);
    expect(screen.queryByText("Agent")).not.toBeInTheDocument();
  });

  it("traps command focus, hides the background, supports arrows, and restores focus", async () => {
    const user = userEvent.setup();
    render(<App />);
    const trigger = screen.getByRole("button", { name: "打开全局命令" });
    await user.click(trigger);
    const search = screen.getByRole("searchbox", { name: "搜索空间或命令" });
    expect(search).toHaveFocus();
    await user.keyboard("{Control>}k{/Control}");
    expect(document.querySelector(".app-shell")).toHaveAttribute("inert");
    expect(document.querySelector(".app-shell")).toHaveAttribute("aria-hidden", "true");

    await user.keyboard("{ArrowDown}");
    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveFocus();
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    options.at(-1)?.focus();
    await user.tab();
    expect(search).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "关闭全局命令" })).toHaveFocus();
    await user.tab();
    expect(screen.queryByRole("checkbox", { name: /使用本机分类重排/ })).toBeNull();
    expect(options[0]).toHaveFocus();
    await user.tab({shift:true});
    await user.tab({shift:true});
    expect(search).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(trigger).toHaveFocus();
    expect(document.querySelector(".app-shell")).not.toHaveAttribute("inert");
    expect(document.querySelector(".app-shell")).not.toHaveAttribute("aria-hidden");
  });

  it("makes every Workbench quick action operable", async () => {
    const user = userEvent.setup();
    render(<App />);
    const rail = async () => {
      if (!screen.getByTitle("更多").closest("details")!.open) await user.click(screen.getByTitle("更多"));
      await user.click(screen.getByRole("button", { name: "全部页面，打开产品导航" }));
      return screen.getByRole("navigation", { name: "主空间导航" });
    };

    await user.click(within(await rail()).getByRole("button", { name: "资料库" }));
    await user.click(within(await rail()).getByRole("button", { name: /阅读与编辑/ }));
    expect((await screen.findAllByRole("heading", { name: "阅读与编辑" })).length).toBeGreaterThan(0);
    await user.click(within(await rail()).getByRole("button", { name: "工作台" }));
    await user.click(within(await rail()).getByRole("button", { name: /设置/ }));
    expect((await screen.findAllByRole("heading", { name: /设置/ })).length).toBeGreaterThan(0);
  });

  it("does not expose the former mixed-language primary labels", () => {
    render(<App />);

    for (const leaked of ["Workspace", "Library", "Evidence", "Learning", "AI Assets", "Settings"]) {
      expect(screen.queryByRole("button", { name: leaked })).not.toBeInTheDocument();
    }
    expect(document.body).not.toHaveTextContent("浏览器开发模式（Web development mode）");
  });

  it("keeps unfinished visual lesson and spatial memory out of ordinary navigation", () => {
    render(<LearningSpace />);

    expect(screen.queryByRole("button", { name: "视觉课件" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "空间记忆" })).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("播放未开放");
    expect(document.body).not.toHaveTextContent("规划中");
  });

  it("keeps the product visual structure and accessible motion contract in production", async () => {
    const user = userEvent.setup();
    render(<App />);

    const sidebar = screen.getByRole("complementary", { name: "主侧栏" });
    const rail = within(sidebar).getByRole("navigation", { name: "工作区入口" });
    for (const name of ["工作台", "我的资源", "资料库", "学习库", "研究库", "AI库", "协作"]) {
      expect(within(rail).getByRole("button", { name })).toBeVisible();
    }
    const workbench = within(rail).getByRole("button", { name: "工作台" });
    await user.click(workbench);
    expect(workbench).toHaveAttribute("aria-current", "page");
    const brand = within(sidebar).getByRole("button", { name: "星环知识系统 · 返回工作台" });
    const mark = within(brand).getByRole("img", { name: "星环知识系统" });
    expect(brand).toBeEnabled();
    expect(brand).not.toHaveAttribute("data-aaos-wall-readable");
    expect(document.querySelector(".fusion-header .fusion-brand")).toBeNull();
    expect(mark).toHaveAttribute("src", expect.stringMatching(/AAOS-Lockup\.png$/));
    expect(mark).toHaveAttribute("width", "1772");
    expect(mark).toHaveAttribute("height", "557");
    await user.click(within(sidebar).getByRole("button", { name: "折叠主侧栏" }));
    expect(within(sidebar).getByRole("button", { name: "展开主侧栏" })).toHaveAttribute("aria-expanded", "false");
    expect(mark).toHaveAttribute("src", expect.stringMatching(/AAOS-Icon\.png$/));
    expect(mark).toHaveAttribute("width", "639");
    expect(mark).toHaveAttribute("height", "545");
    await user.click(within(sidebar).getByRole("button", { name: "展开主侧栏" }));
    expect(within(sidebar).getByRole("button", { name: "折叠主侧栏" })).toHaveAttribute("aria-expanded", "true");
    expect(mark).toHaveAttribute("src", expect.stringMatching(/AAOS-Lockup\.png$/));
    expect(screen.getByRole("main", { name: "当前空间内容" }).closest(".fusion-desk")).toBeInTheDocument();
    expect(document.querySelector(".dock-workspace, .space-view[data-motion='enter']")).toBeInTheDocument();
  });

  it("moves focus and activates the persistent workspace entry with navigation keys", async () => {
    const user = userEvent.setup();
    render(<App />);
    const rail = within(screen.getByRole("navigation", { name: "工作区入口" }));
    const workbench = rail.getByRole("button", { name: "工作台" });
    const sources = rail.getByRole("button", { name: "资料库" });
    const settings = rail.getByRole("button", { name: "设置" });
    await user.click(workbench);

    const assets = rail.getByRole("button", { name: "我的资源" });
    expect(assets.querySelector('[data-aaos-icon="LayoutGrid"]')).not.toBeNull();
    await user.keyboard("{ArrowDown}");
    expect(assets).toHaveFocus();
    expect(assets).toHaveAttribute("aria-current", "page");
    await user.keyboard("{ArrowDown}");
    expect(sources).toHaveFocus();
    expect(sources).toHaveAttribute("aria-current", "page");
    await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
    expect(sources).toHaveFocus();
    expect(sources).toHaveAttribute("aria-current", "page");
    await user.keyboard("{End}");
    expect(settings).toHaveFocus();
    expect(settings).toHaveAttribute("aria-current", "page");
    await user.keyboard("{ArrowRight}");
    expect(workbench).toHaveFocus();
    expect(workbench).toHaveAttribute("aria-current", "page");
    await user.keyboard("{ArrowLeft}");
    expect(settings).toHaveFocus();
    await user.keyboard("{Home}");
    expect(workbench).toHaveFocus();
    expect(workbench).toHaveAttribute("aria-current", "page");
  });
});

// These shell/guard tests isolate onboarding; FirstUseGuideApp and FirstUseGuide test it directly.
vi.mock("../components/FirstUseGuide", async importOriginal => ({ ...await importOriginal<object>(), FirstUseGuide: () => null, requestFirstUseGuide: vi.fn() }));

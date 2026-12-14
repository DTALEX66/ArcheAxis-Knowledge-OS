// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { FusionWorkspaceRail } from "../components/FusionWorkspaceRail";
import { SpaceRail } from "../components/SpaceRail";

const names = {
  "01": ["工作台", "工作台", "Workspace"],
  "02": ["资料与知识", "知识", "Knowledge"],
  "05": ["研究与比较", "研究专题", "SourceReview"],
  "06": ["学习与表达", "学习", "Learning"],
  "13": ["AI 助手", "AI", "Context"],
} as const;

function expectIcon(root: HTMLElement, name: string, icon: string) {
  const button = within(root).getByRole("button", { name });
  const glyph = button.querySelector("svg");
  expect(button.querySelectorAll("svg")).toHaveLength(1);
  expect(glyph).toHaveAttribute("data-aaos-icon", icon);
  expect(glyph).toHaveAttribute("aria-hidden", "true");
  expect(glyph).toHaveAttribute("focusable", "false");
  expect(glyph).toHaveAttribute("stroke", "currentColor");
  expect(glyph).toHaveAttribute("stroke-width", "1.7");
  expect(glyph).toHaveAttribute("width", "20");
  expect(glyph).toHaveAttribute("height", "20");
  return button;
}

describe("workspace destination icons", () => {
  it("uses one glyph per destination in both entry points, without changing accessible names", () => {
    render(<>
      <FusionWorkspaceRail pageId="07" navigationOpen={false} onPage={vi.fn()} onNavigation={vi.fn()} />
      <SpaceRail active="workspace" pageId="07" onPage={vi.fn()} onNavigate={vi.fn()} spaces={[]} />
    </>);
    const main = screen.getByRole("navigation", { name: "工作区入口" });
    const drawer = screen.getByRole("navigation", { name: "主空间导航" });
    for (const [id, [primary, group, icon]] of Object.entries(names)) {
      const railButton = expectIcon(main, primary, icon);
      const groupButton = expectIcon(drawer, group, icon);
      expect(railButton).toHaveAttribute("data-page-id", id);
      expect(groupButton).toHaveAttribute("data-page-id", id);
      if (id === "06") {
        expect(railButton).toHaveAttribute("aria-current", "page");
        expect(groupButton).toHaveAttribute("aria-current", "true");
      } else {
        expect(railButton).not.toHaveAttribute("aria-current");
        expect(groupButton).not.toHaveAttribute("aria-current");
      }
    }
    expectIcon(drawer, "资源", "Extension");
    expectIcon(drawer, "全部能力", "Apps");
    expectIcon(drawer, "设置", "Settings");
    expectIcon(main, "全部页面，打开产品导航", "Panel");
  });

  it("keeps rejected keyboard navigation and a requested but unopened dialog visually uncommitted", () => {
    const onPage = vi.fn(() => false);
    const onNavigation = vi.fn();
    const props = { pageId: "03", onPage, onNavigation };
    const { rerender } = render(<FusionWorkspaceRail {...props} navigationOpen={false} />);
    const selected = screen.getByRole("button", { name: "资料与知识" });
    selected.focus();
    fireEvent.keyDown(selected, { key: "ArrowRight" });
    expect(onPage).toHaveBeenCalledWith("05", true);
    expect(selected).toHaveFocus();
    expect(selected).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "研究与比较" })).not.toHaveAttribute("aria-current");
    const trigger = screen.getByRole("button", { name: "全部页面，打开产品导航" });
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    fireEvent.click(trigger);
    expect(onNavigation).toHaveBeenCalledOnce();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    rerender(<FusionWorkspaceRail {...props} navigationOpen />);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    rerender(<FusionWorkspaceRail {...props} navigationOpen={false} />);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });
});

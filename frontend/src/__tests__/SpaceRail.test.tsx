import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SpaceRail } from "../components/SpaceRail";
import { SPACES } from "../spaces/spaces";
import { CAPABILITY_NAVIGATION_ENTRIES } from "../presentation/navigation";

// AXW-UI-804: SpaceRail navigation accessibility & interaction tests.
describe("SpaceRail", () => {
  it("renders every product space button with accessible names", () => {
    render(
      <SpaceRail active="workspace" onNavigate={vi.fn()} spaces={SPACES} />,
    );
    const nav = screen.getByRole("navigation", { name: "主空间导航" });
    expect(within(nav).getAllByRole("list", { name: "产品空间" }).flatMap((list) => within(list).getAllByRole("button"))).toHaveLength(SPACES.length);
    for (const space of SPACES) {
      expect(
        within(nav).getByRole("button", { name: space.label }),
      ).toBeInTheDocument();
    }
  });

  it("calls onNavigate with the space id when a button is clicked", async () => {
    const onNavigate = vi.fn();
    const user = userEvent.setup();
    render(
      <SpaceRail active="workspace" onNavigate={onNavigate} spaces={SPACES} />,
    );

    await user.click(screen.getByRole("button", { name: "资料库" }));
    expect(onNavigate).toHaveBeenCalledWith("library");

    await user.click(screen.getByRole("button", { name: "设置" }));
    expect(onNavigate).toHaveBeenCalledWith("settings");
  });

  it("marks exactly the active space with aria-current=page", () => {
    render(
      <SpaceRail active="evidence" onNavigate={vi.fn()} spaces={SPACES} />,
    );
    expect(screen.getByRole("button", { name: "证据" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    for (const space of SPACES.filter((s: (typeof SPACES)[number]) => s.id !== "evidence")) {
      expect(screen.getByRole("button", { name: space.label })).not.toHaveAttribute(
        "aria-current",
      );
    }
  });

  it("keeps every space button keyboard-focusable (Tab order + focus-visible)", async () => {
    const user = userEvent.setup();
    render(
      <SpaceRail active="workspace" onNavigate={vi.fn()} spaces={SPACES} />,
    );
    const buttons = within(screen.getByRole("list", { name: "产品空间" })).getAllByRole("button");
    expect(buttons).toHaveLength(SPACES.length);

    // Tab through the rail: each button must receive keyboard focus in order
    // and report focus-visible (keyboard-initiated focus).
    for (const button of buttons) {
      await user.tab();
      expect(button).toHaveFocus();
      expect(button.matches(":focus-visible")).toBe(true);
    }
  });

  it("moves and activates space navigation with arrow keys, Home, and End", async () => {
    const onNavigate = vi.fn();
    const user = userEvent.setup();
    render(
      <SpaceRail active="workspace" onNavigate={onNavigate} spaces={SPACES} />,
    );

    const workspace = screen.getByRole("button", { name: "工作台" });
    const library = screen.getByRole("button", { name: "资料库" });
    const settings = screen.getByRole("button", { name: "设置" });
    workspace.focus();

    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("button",{name:"我的资源"})).toHaveFocus();
    expect(onNavigate).toHaveBeenLastCalledWith("my-assets");
    await user.keyboard("{ArrowDown}");
    expect(library).toHaveFocus();
    expect(onNavigate).toHaveBeenLastCalledWith("library");

    await user.keyboard("{End}");
    expect(settings).toHaveFocus();
    expect(onNavigate).toHaveBeenLastCalledWith("settings");

    await user.keyboard("{Home}");
    expect(workspace).toHaveFocus();
    expect(onNavigate).toHaveBeenLastCalledWith("workspace");
  });

  it("shows the full catalog in collapsible groups with keyboard-reachable entries", async () => {
    const onOpenCapability = vi.fn();
    const user = userEvent.setup();
    render(<SpaceRail active="workspace" onNavigate={vi.fn()} onOpenCapability={onOpenCapability} spaces={SPACES} />);
    await user.click(screen.getByText("全能力目录"));
    const groups = screen.getByRole("navigation", {name:"主空间导航"}).querySelectorAll(".capability-nav-group");
    expect(groups.length).toBeGreaterThan(1);
    const entries = screen.getAllByRole("button").filter(button => button.hasAttribute("data-capability-id"));
    const entryIds = entries.map(entry => entry.getAttribute("data-entry-id"));
    expect(entryIds).toHaveLength(CAPABILITY_NAVIGATION_ENTRIES.length);
    expect(new Set(entryIds)).toEqual(new Set(CAPABILITY_NAVIGATION_ENTRIES.map(entry => entry.entry_id)));
    for (const entry of entries) expect(entry.closest(".capability-nav-group")).toHaveAttribute("open");
    entries[0].focus();
    await user.keyboard("{ArrowDown}");
    expect(entries[1]).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onOpenCapability).toHaveBeenCalledWith(entries[1].getAttribute("data-capability-id"));
  });

  it("titles capability groups with Chinese product-layer names, never the Core enum", () => {
    render(<SpaceRail active="workspace" onNavigate={vi.fn()} spaces={SPACES} />);
    const titles = [...document.querySelectorAll<HTMLElement>(".capability-nav-group > summary")].map((summary) => summary.textContent ?? "");
    expect(titles.length).toBeGreaterThan(1);
    for (const title of titles) expect(title).toMatch(/^[一-鿿]/);
    expect(titles).not.toContain("Workspace");
  });
});

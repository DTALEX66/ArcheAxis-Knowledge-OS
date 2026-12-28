import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { GlassSegments, GlassSurface } from "../design-system/GlassSurface";
import { FusionWorkspaceRail } from "../components/FusionWorkspaceRail";
import { AaosDialog } from "../design-system/AaosPrimitives";
import { WorkbenchOrbit } from "../components/WorkbenchOrbit";

afterEach(cleanup);
describe("formal glass components", () => {
  it("keeps the native buttons, labels and events inside the glass segment", () => {
    const select = vi.fn();
    render(<GlassSegments aria-label="资料显示方式"><button aria-pressed="true" onClick={select}>列表</button></GlassSegments>);
    const group = screen.getByRole("group", { name: "资料显示方式" });
    expect(group).toHaveAttribute("data-glass-surface", "segments");
    const button = within(group).getByRole("button", { name: "列表", pressed: true });
    button.focus(); expect(button).toHaveFocus(); fireEvent.click(button); expect(select).toHaveBeenCalledOnce();
  });
  it("uses a single glass capsule around the real seven primary destinations", () => {
    const go = vi.fn();
    render(<FusionWorkspaceRail pageId="01" onPage={go} onNavigation={() => {}} />);
    const work = screen.getByRole("button", { name: "工作台" });
    expect(work.closest('[data-glass-surface="track"]')?.querySelectorAll("button")).toHaveLength(7);
    fireEvent.click(screen.getByRole("button",{name:"我的资源"}));
    expect(go).toHaveBeenCalledWith("23");
    expect(work).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: "资料库" }));
    expect(go).toHaveBeenCalledWith("02");
  });
  it("retains Radix focus and dismissal on the floating optical surface", () => {
    const close = vi.fn();
    render(<AaosDialog open material="floating" title="测试面板" description="描述" onOpenChange={close}><input aria-label="查询" /></AaosDialog>);
    const dialog = screen.getByRole("dialog", { name: "测试面板" });
    expect(dialog).toHaveAttribute("data-glass-surface", "floating");
    const field = screen.getByRole("textbox", { name: "查询" });
    expect(field).toHaveFocus(); fireEvent.keyDown(field, { key: "Escape" });
    expect(close).toHaveBeenCalledWith(false);
  });
  it("keeps the workbench ornament out of the focus order and accessibility tree", () => {
    const { container } = render(<GlassSurface material="hero" as="section" aria-label="接续阅读"><WorkbenchOrbit /><button>打开资料库</button></GlassSurface>);
    expect(screen.getByRole("region", { name: "接续阅读" })).toHaveAttribute("data-glass-surface", "hero");
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector("svg")).toHaveAttribute("focusable", "false");
    expect(screen.getByRole("button", { name: "打开资料库" })).toBeEnabled();
  });
});

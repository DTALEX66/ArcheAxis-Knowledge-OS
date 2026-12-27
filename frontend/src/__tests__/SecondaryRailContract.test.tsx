import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { CanonicalWorkspaceSpace } from "../spaces/CanonicalWorkspaceSpace";
import { LearningLibraryTabs } from "../spaces/LearningLibraryTabs";

const bridge = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));
afterEach(() => { cleanup(); bridge.call.mockReset(); });

const source = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8");

/** A secondary rail entry is one full row: one icon beside one visible label. */
function expectFullRow(button: HTMLElement, label: string) {
  expect(button.querySelectorAll("svg")).toHaveLength(1);
  const labels = button.querySelectorAll(".aaos-rail-label");
  expect(labels).toHaveLength(1);
  expect(labels[0].textContent).toBe(label);
  expect(button.textContent).toBe(label);
  expect(button.getAttribute("aria-label")).toBeNull();
}

describe("shared secondary navigation contract", () => {
  it("uses the dedicated classroom destination once without redirecting the general learning shortcut",async()=>{
    bridge.call.mockImplementation(async (op: string) => ({
      documents_list: {documents:[]}, learning_items:{items:[]},sources_list:{sources:[]},
    }[op]));
    const classroom=vi.fn(),navigate=vi.fn();
    render(<CanonicalWorkspaceSpace onNavigate={navigate} onOpenClassroom={classroom} onReadSource={()=>true}/>);
    const rail=await screen.findByRole("navigation",{name:"工作台常用入口"});
    within(rail).getByRole("button",{name:/^学习课堂$/}).click();
    expect(classroom).toHaveBeenCalledTimes(1);expect(navigate).not.toHaveBeenCalled();
    within(rail).getByRole("button",{name:/^知识笔记$/}).click();
    expect(navigate).toHaveBeenCalledWith("library");
  });
  it("keeps every workbench entry on one full row inside the shared glass rail", async () => {
    bridge.call.mockImplementation(async (op: string) => ({
      documents_list: { documents: [] },
      learning_items: { items: [] },
      sources_list: { sources: [] },
    }[op]));
    render(<CanonicalWorkspaceSpace onNavigate={vi.fn()} onReadSource={() => true} />);
    const rail = await screen.findByRole("navigation", { name: "工作台常用入口" });
    expect(rail).toHaveAttribute("data-glass-surface", "sidebar");
    expect(rail.className).toContain("aaos-secondary-rail");
    // One shared lens follows the selected row of every rail.
    expect(rail.querySelector(".aaos-nav-lens")).not.toBeNull();
    for (const label of ["今日概览", "资料处理", "知识笔记", "学习课堂", "复用记录"]) {
      const button = within(rail).getByRole("button", { name: label });
      expectFullRow(button, label);
    }
  });

  it("keeps the learning library entries vertical, one line each, in the shared rail", () => {
    render(<LearningLibraryTabs page="06" active><span>内容</span></LearningLibraryTabs>);
    const rail = document.querySelector('[data-glass-surface="sidebar"]') as HTMLElement;
    expect(rail).toBeTruthy();
    expect(rail.className).toContain("aaos-secondary-rail");
    expect(rail.querySelector(".aaos-nav-lens")).not.toBeNull();
    const list = screen.getByRole("tablist", { name: "学习库功能" });
    expect(list).toHaveAttribute("aria-orientation", "vertical");
    for (const label of ["继续学习", "知识", "课程", "互动课件", "练习与复盘", "双链与图谱"]) {
      const tab = within(list).getByRole("tab", { name: label });
      expectFullRow(tab, label);
    }
  });

  it("keeps the source rules that prevent a single character vertical column", () => {
    const tide = source("../design-system/tide.css");
    const block = (anchor: string) => {
      const start = tide.indexOf(anchor);
      expect(start).toBeGreaterThan(-1);
      return tide.slice(start, tide.indexOf("\n  }", start));
    };
    // The one shared rule for every secondary rail entry.
    const railButton = block("& .tide-section-rail {");
    expect(railButton).toContain("white-space:nowrap");
    expect(railButton).toContain("overflow:hidden");
    expect(railButton).toContain("display:flex");
    // The lens is glass behind the letters, never on top of them.
    expect(block("& .aaos-nav-lens {")).toContain("z-index:-1");
    // No rule may reintroduce per-character wrapping on a rail entry.
    expect(tide).not.toMatch(/tide-section-rail button[^{]*\{[^}]*white-space:normal/);
    const pearl = source("../design-system/pearl-workspace.css");
    expect(pearl).not.toMatch(/desk-rail[^{]*\{[^}]*white-space:normal/);
  });

  it("keeps one page frame, one rail width and one control language", () => {
    const shell = source("../design-system/shell.css");
    const tokens = source("../design-system/tokens.css");
    // The geometry tokens live in the one token source, not in a layout file.
    expect(tokens).toContain("--aaos-rail-width:184px");
    expect(tokens).toContain("--aaos-page-gap");
    expect(tokens).toContain("--aaos-radius-control:10px");
    expect(tokens).toContain("--aaos-control-h:36px");
    expect(shell).not.toMatch(/--(?:ax|aaos)-[a-z0-9-]+\s*:/);
    // One page frame and one secondary rail.
    expect(shell).toContain(".aaos-page-shell");
    expect(shell).toContain(".aaos-secondary-rail");
    // The primary action uses the accent pair, never a hardcoded white.
    expect(shell).toContain("--aaos-on-primary");
    const commercial = source("../design-system/commercial.css");
    expect(commercial).not.toMatch(/background:var\(--commercial-accent\);color:#fff/);
    // The learning library no longer paints a black block over the shared button.
    const learning = source("../spaces/stitch-learning.css");
    expect(learning).not.toMatch(/background:\s*var\(--ax-fg\)/);
  });

  it("keeps one effective palette: the dark accent stays readable and the theme keeps the approved colours", () => {
    const appearance = source("../design-system/appearance.ts");
    // The dark preset keeps a readable accent instead of a near-white one.
    expect(appearance).toContain('accent: "#4c9bff"');
    expect(appearance).toContain('accent: "#0066cc"');
    // The appearance layer only overrides the theme when the user saved a scheme.
    const provider = source("../design-system/ThemeProvider.tsx");
    expect(provider).toContain("const palette = palettes[theme];");
    const main = source("../main.tsx");
    expect(main).toContain("applyPalette(readPalettes()[initialTheme]);");
    // Both themes keep the Owner-approved palette as their default.
    const themes = source("../design-system/themes.css");
    expect(themes).toContain("--aaos-background: var(--appearance-canvas,var(--palette-default-canvas,#f5f5f5));");
    expect(themes).toContain("--aaos-primary: var(--appearance-accent,var(--palette-default-accent,#242424));");
    expect(themes).toContain("--aaos-primary: var(--appearance-accent,var(--palette-default-accent,#dadada));");
    expect(themes).toContain("--aaos-text: var(--appearance-text,var(--palette-default-text,#1d1d1d));");
  });

  it("keeps the learning library rail a left column, not a retired horizontal pill row", () => {
    const css = source("../spaces/learning-library-tabs.css");
    expect(css).toContain("grid-template-columns: var(--section-width, 184px) minmax(0, 1fr)");
    expect(css).toContain("flex-flow: column nowrap");
  });
});

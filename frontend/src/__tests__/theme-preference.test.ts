import { DEFAULT_PALETTES, applyPalette } from "../design-system/appearance";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, resolve } from "node:path";
import { AAOS_THEMES, AAOS_THEME_REGISTRY, BRAND_MARK_SLOT, applyTheme, readThemePreference, writeThemePreference } from "../design-system/theme";

const frontend = basename(process.cwd()) === "frontend" ? process.cwd() : resolve(process.cwd(), "frontend");

describe("AAOS theme preferences", () => {
  it("exposes the two effective themes", () => {
    expect(AAOS_THEMES.map((theme) => theme.id)).toEqual(["black", "white"]);
  });

  it("uses the exact Owner-provided horizontal SVG in both themes", () => {
    expect(Object.keys(AAOS_THEME_REGISTRY)).toEqual(AAOS_THEMES.map(({ id }) => id));
    const mark = AAOS_THEME_REGISTRY.black.brandMark;
    expect(AAOS_THEME_REGISTRY.white.brandMark).toBe(mark);
    expect(basename(mark)).toBe("AAOS-2.svg");
    const bytes = readFileSync(resolve(frontend, "src/assets/brand", basename(mark)));
    expect(createHash("sha256").update(bytes).digest("hex"))
      .toBe("07d3a4e5aea9ff7db4f76b28c0bc18d3ff196eadb526650c265c5904df057fcb");
    expect(bytes.toString("latin1")).toContain(`viewBox="0 0 ${BRAND_MARK_SLOT.width} ${BRAND_MARK_SLOT.height}"`);
  });

  it("persists UI preference only and tolerates unavailable storage", () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) };
    expect(readThemePreference(storage)).toBe("white");
    writeThemePreference("black", storage);
    expect(readThemePreference(storage)).toBe("black");
    writeThemePreference("white", storage);
    expect(readThemePreference(storage)).toBe("white");
    expect(readThemePreference({ getItem: () => "warm-white" })).toBe("white");
    expect(() => readThemePreference({ getItem: () => { throw new Error("disabled"); } })).not.toThrow();
    expect(() => writeThemePreference("black", { setItem: () => { throw new Error("disabled"); } })).not.toThrow();
  });

  it("applies theme to the root without persisting business data", () => {
    const root = document.createElement("html");
    applyTheme("black", root);
    expect(root.dataset.aaosTheme).toBe("black");
  });

  it("keeps shared semantic tokens, pearl white and textual status semantics", () => {
    const css = readFileSync(resolve(frontend, "src/design-system/themes.css"), "utf8");
    const block = (id: string) => {
      const start = css.indexOf(`:root[data-aaos-theme="${id}"]`);
      const end = css.indexOf("\n}", start);
      expect(start).toBeGreaterThanOrEqual(0);
      expect(end).toBeGreaterThan(start);
      return css.slice(start, end);
    };
    // 只有 black / white 两个主题；遗留分支不得回到样式表。
    expect(css).not.toContain('data-aaos-theme="cosmic"');
    expect(css).not.toContain('data-aaos-theme="blueprint"');
    expect(css).not.toContain('data-aaos-theme="blueprint-light"');

    for (const id of ["black", "white"]) {
      const theme = block(id);
      // 纯黑白决策：语义色与正文同源，状态差异由图标形状 + 中文文案承担。
      for (const name of ["success", "warning", "danger"]) {
        expect(theme).toMatch(new RegExp(`--aaos-${name}:\\s*#[0-9a-f]{6};`, "i"));
      }
    }
    const white = block("white");
    const root=document.createElement("div");
    root.dataset.aaosTheme="white";
    applyPalette(undefined,root);
    expect(root.style.getPropertyValue("--palette-default-canvas")).toBe("#f5f5f7");
    expect(root.style.getPropertyValue("--palette-default-text")).toBe("#1d1d1f");
    expect(root.style.getPropertyValue("--palette-default-accent")).toBe("#0066cc");
    expect(white).toContain("--aaos-background: var(--appearance-canvas,var(--palette-default-canvas,#f5f5f5));");
    expect(white).toContain("--aaos-primary: var(--appearance-accent,var(--palette-default-accent,#242424));");
    root.dataset.aaosTheme="black";
    applyPalette(undefined,root);
    expect(root.style.getPropertyValue("--palette-default-accent")).toBe("#4c9bff");
    applyPalette({...DEFAULT_PALETTES.black,accent:"#aaaaaa"},root);
    expect(root.style.getPropertyValue("--appearance-accent")).toBe("#aaaaaa");
    applyPalette(undefined,root);
    expect(root.style.getPropertyValue("--appearance-accent")).toBe("");
    expect(root.style.getPropertyValue("--palette-default-accent")).toBe("#4c9bff");
    expect(css).toContain(':root[data-aaos-theme="white"] .badge-warning { color: var(--aaos-warning); background: var(--ax-warning-soft); }');
  });
});

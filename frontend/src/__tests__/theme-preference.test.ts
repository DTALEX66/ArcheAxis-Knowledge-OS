import { DEFAULT_PALETTES, applyPalette } from "../design-system/appearance";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, resolve } from "node:path";
import { AAOS_THEMES, AAOS_THEME_REGISTRY, BRAND_MARK_SLOT, brand4K, applyTheme, readThemePreference, writeThemePreference } from "../design-system/theme";

const frontend = basename(process.cwd()) === "frontend" ? process.cwd() : resolve(process.cwd(), "frontend");

describe("AAOS theme preferences", () => {
  it("exposes the two effective themes", () => {
    expect(AAOS_THEMES.map((theme) => theme.id)).toEqual(["black", "white"]);
  });

  it("keeps the exact vector and both resolutions of the transparent glass PNG", () => {
    expect(Object.keys(AAOS_THEME_REGISTRY)).toEqual(AAOS_THEMES.map(({ id }) => id));
    const mark = AAOS_THEME_REGISTRY.black.brandMark;
    expect(AAOS_THEME_REGISTRY.white.brandMark).toBe(mark);
    expect(basename(mark)).toBe("AAOS-glass.png");
    const display = readFileSync(resolve(frontend, "src/assets/brand", basename(mark)));
    expect(createHash("sha256").update(display).digest("hex")).toBe("8d2a45b99d019372392c191102c97735eeac7ca9476e664f939492e8804e5176");
    expect([display.readUInt32BE(16), display.readUInt32BE(20), display[25]]).toEqual([592, 354, 6]);
    expect(basename(brand4K)).toBe("AAOS-glass-4K.png");
    const png = readFileSync(resolve(frontend, "src/assets/brand", basename(brand4K)));
    expect(createHash("sha256").update(png).digest("hex")).toBe("63558468ec3a44d00e8ba5d36a85c4430f7d1f30ebf664732ac0da803a005421");
    expect(png.subarray(0,8).toString("hex")).toBe("89504e470d0a1a0a");
    expect([png.readUInt32BE(16), png.readUInt32BE(20), png[25]]).toEqual([3840, 2160, 6]);
    expect(BRAND_MARK_SLOT).toEqual({width: 592, height: 354});
    const bytes = readFileSync(resolve(frontend, "src/assets/brand/AAOS-2.svg"));
    expect(createHash("sha256").update(bytes).digest("hex"))
      .toBe("71b6e7860a9ef5e18a6d287919bd042b440273f8d69c53d08e5d0272cb2af327");
    expect(bytes.toString("latin1")).toContain(`viewBox="0 0 592 354"`);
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

import { DEFAULT_PALETTES, applyPalette } from "../design-system/appearance";
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, resolve } from "node:path";
import { AAOS_THEMES, AAOS_THEME_REGISTRY, brandArtwork, applyTheme, readThemeMode, readThemePreference, writeThemePreference } from "../design-system/theme";

const frontend = basename(process.cwd()) === "frontend" ? process.cwd() : resolve(process.cwd(), "frontend");

describe("AAOS theme preferences", () => {
  it("exposes the two effective themes", () => {
    expect(AAOS_THEMES.map((theme) => theme.id)).toEqual(["black", "white"]);
  });

  it("keeps the original vector intact and serves both exact silver glass PNGs", () => {
    expect(Object.keys(AAOS_THEME_REGISTRY)).toEqual(AAOS_THEMES.map(({ id }) => id));
    const mark = AAOS_THEME_REGISTRY.black.brandMark;
    expect(AAOS_THEME_REGISTRY.white.brandMark).toBe(mark);
    expect(brandArtwork(false)).toEqual({src:mark,width:1772,height:557});
    expect(basename(mark)).toBe("AAOS-Lockup.png");
    const display = readFileSync(resolve(frontend, "src/assets/brand", basename(mark)));
    expect(createHash("sha256").update(display).digest("hex")).toBe("605334d1398f3224aa84f696ed606d84fd562be680fd83b5f84b8bf561a85e3f");
    expect([display.readUInt32BE(16), display.readUInt32BE(20), display[25]]).toEqual([1772, 557, 6]);
    const symbol = brandArtwork(true);
    expect(basename(symbol.src)).toBe("AAOS-Icon.png");
    const png = readFileSync(resolve(frontend, "src/assets/brand", basename(symbol.src)));
    expect(createHash("sha256").update(png).digest("hex")).toBe("a4d24711064c0739ff8a0aec79d6fcb8a648867ace7c5e26ebb89eb0fd57fbc2");
    expect(png.subarray(0,8).toString("hex")).toBe("89504e470d0a1a0a");
    expect([png.readUInt32BE(16), png.readUInt32BE(20), png[25]]).toEqual([639, 545, 6]);
    expect([symbol.width, symbol.height]).toEqual([639,545]);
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

  it("uses charcoal on fresh Windows desktop profiles without overriding any saved mode", () => {
    const agent = vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Windows NT 10.0; Win64; x64)");
    const storage = {getItem: () => null, setItem: vi.fn()};
    try {
      expect(readThemeMode(storage)).toBe("white");
      vi.stubGlobal("__TAURI_INTERNALS__", {});
      expect(readThemeMode(storage)).toBe("black");
      expect(readThemeMode({getItem: () => "unknown"})).toBe("black");
      expect(readThemeMode({getItem: () => {throw new Error("blocked");}})).toBe("black");
      for (const mode of ["white","black","system"]) expect(readThemeMode({getItem: () => mode})).toBe(mode);
      expect(storage.setItem).not.toHaveBeenCalled();
      agent.mockReturnValue("Mozilla/5.0 (Macintosh)");
      expect(readThemeMode(storage)).toBe("white");
    } finally {
      agent.mockRestore();
      vi.unstubAllGlobals();
    }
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

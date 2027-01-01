import {chooseRadix} from "../test/chooseRadix";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppearanceEditor } from "../components/AppearanceEditor";
import { ThemePicker } from "../components/ThemePicker";
import { DEFAULT_PALETTES, encodePalette, paletteError, parsePalette, readPalettes, savePalettes } from "../design-system/appearance";
import { baseFinish } from '../design-system/material';
import { ThemeProvider } from "../design-system/ThemeProvider";

const root = document.documentElement;
const accent = () => root.style.getPropertyValue("--appearance-accent");
const button = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const setAccent = (value: string) => fireEvent.change(screen.getByRole("textbox", { name: "强调色" }), { target: { value } });
const tree = <ThemeProvider><ThemePicker /><AppearanceEditor /><input aria-label="业务草稿" /></ThemeProvider>;
afterEach(() => { cleanup(); localStorage.clear(); root.removeAttribute("style"); delete root.dataset.aaosTheme; vi.unstubAllGlobals(); });

describe("formal local appearance", () => {
  it("imports a local JSON using one visible keyboard action and no hidden input tab stop", async () => {
    const user=userEvent.setup();
    render(tree);
    const trigger=screen.getByRole("button",{name:"导入配色 JSON"});
    const input=screen.getByLabelText("配色 JSON 文件") as HTMLInputElement;
    expect(input).not.toBeVisible();
    expect(input).toHaveAttribute("hidden");
    expect(input.tabIndex).toBe(-1);
    const click=vi.spyOn(input,"click");
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(click).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveFocus();
    const palette={...DEFAULT_PALETTES.white,name:"导入试色",accent:"#58408b"};
    const file=new File([encodePalette("white",palette)],"local.json",{type:"application/json"});
    Object.defineProperty(file,"text",{value:async()=>encodePalette("white",palette)});
    fireEvent.change(input,{target:{files:[file]}});
    await waitFor(()=>expect(accent()).toBe("#58408b"));
    expect(readPalettes()).toEqual({});
    button("保存配色");
    expect(readPalettes().white).toMatchObject({name:"导入试色",accent:"#58408b"});
    click.mockRestore();
  });

  it("validates both defaults and rejects unreadable colors, URLs and unknown schema fields", () => {
    for (const theme of ["white", "black"] as const) {
      const palette = DEFAULT_PALETTES[theme];
      expect(paletteError(palette, theme)).toBeNull();
      expect(parsePalette(encodePalette(theme, palette), theme)).toEqual(palette);
      expect(parsePalette(encodePalette(theme, { ...palette, accent: palette.panel }), theme)).toBeNull();
      expect(parsePalette(encodePalette(theme, { ...palette, canvas: "url(https://example.invalid)" }), theme)).toBeNull();
      expect(parsePalette(encodePalette(theme, palette).replace('"version": 2', '"version": 1'), theme)).toBeNull();
      expect(parsePalette(encodePalette(theme, palette).replace('"version": 2', '"version": 2, "extra": true'), theme)).toBeNull();
    }
    expect(parsePalette(encodePalette("white", DEFAULT_PALETTES.white), "black")).toBeNull();
  });

  it("previews without saving or remounting business content and restores it on cancel", () => {
    render(tree);
    const draft = screen.getByRole("textbox", { name: "业务草稿" });
    fireEvent.change(draft, { target: { value: "保留这段草稿" } });
    expect(root.dataset.aaosTheme).toBe("white");
    button("编辑配色");
    setAccent("#58408b");
    expect(accent()).toBe("#58408b");
    expect(readPalettes()).toEqual({});
    setAccent("#ffffff");
    expect(screen.getByRole("alert")).toHaveTextContent("对比度不足");
    expect(screen.getByRole("button", { name: "保存配色" })).toBeDisabled();
    expect(accent()).toBe("");
    button("取消");
    expect(screen.getByRole("button", { name: "编辑配色" })).toHaveFocus();
    expect(screen.getByRole("textbox", { name: "业务草稿" })).toBe(draft);
    expect(draft).toHaveValue("保留这段草稿");
  });

  it("saves named colors, restores on remount, and confirms reset only when saved", () => {
    const first = render(tree);
    button("编辑配色"); setAccent("#58408b"); button("保存配色");
    expect(readPalettes().white).toMatchObject({ name: "珍珠白副本", accent: "#58408b" });
    first.unmount(); render(tree);
    expect(accent()).toBe("#58408b");
    button("编辑配色"); button("复位到默认");
    expect(accent()).toBe("#0066cc");
    button("取消"); expect(accent()).toBe("#58408b");
    button("编辑配色"); button("复位到默认"); button("保存配色");
    expect(accent()).toBe("");
    expect(readPalettes()).toEqual({});
  });

  it("follows system only when selected and discards the old mode's preview", async () => {
    const media = Object.assign(new EventTarget(), { matches: true });
    vi.stubGlobal("matchMedia", () => media);
    render(tree);
    expect(root.dataset.aaosTheme).toBe("white");
    button("编辑配色"); setAccent("#58408b");
    await chooseRadix(screen.getByRole("combobox",{name:"颜色方案"}),"跟随系统");
    expect(root.dataset.aaosTheme).toBe("black");
    expect(accent()).toBe("");
    expect(localStorage.getItem("aaos.ui.theme.v1")).toBe("system");
    media.matches = false;
    act(() => { media.dispatchEvent(new Event("change")); });
    expect(root.dataset.aaosTheme).toBe("white");
  });

  it("preserves valid custom colors when a local image is missing or malformed, without permitting remote images", () => {
    const palette = { ...DEFAULT_PALETTES.white, name: "custom", accent: "#58408b", finish: { ...baseFinish, kind: "image" } };
    localStorage.setItem("aaos.ui.appearance.v1", JSON.stringify({ version: 1, white: palette }));
    expect(readPalettes().white).toMatchObject({ name: "custom", accent: "#58408b", finish: { kind: "solid" } });
    localStorage.setItem("aaos.ui.appearance.v1", JSON.stringify({ version: 1, white: { ...palette, finish: { ...palette.finish, image: "https://example.invalid/image" } } }));
    expect(readPalettes().white).toMatchObject({ name: "custom", accent: "#58408b", finish: { kind: "solid" } });
    localStorage.setItem("aaos.ui.appearance.v1", JSON.stringify({ version: 1, white: { ...palette, finish: { ...palette.finish, veil: 500 } } }));
    expect(readPalettes()).toEqual({});
  });
  it("falls back from damaged storage and does not report a denied write as saved", () => {
    localStorage.setItem("aaos.ui.appearance.v1", '{"version":1,"white":{"name":"坏值"}}');
    expect(readPalettes()).toEqual({});
    expect(savePalettes({}, { setItem: () => { throw Error("unavailable"); } })).toBe(false);
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw Error("unavailable"); });
    try {
      render(tree); button("编辑配色"); setAccent("#58408b"); button("保存配色");
      expect(screen.getByRole("status")).toHaveTextContent("尚未保存");
      expect(readPalettes()).toEqual({});
      button("取消"); expect(accent()).toBe("");
    } finally { write.mockRestore(); }
  });
});

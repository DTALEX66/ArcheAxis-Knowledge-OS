import {chooseRadix} from "../test/chooseRadix";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "../design-system/ThemeProvider";
import { ThemePicker } from "../components/ThemePicker";
import { SurfaceAppearanceEditor } from "../components/SurfaceAppearanceEditor";
import { SURFACE_APPEARANCE_KEY, readSurfaceAppearance } from "../design-system/surfaceAppearance";
// This is a real provider/editor/state test. Only the native optical rendering is mocked.
// Optical rendering remains mocked; newly imported GlassControls also invokes OpticalLayer.
vi.mock("../design-system/OpticalLayer", () => ({ OpticalProvider: ({children}:{children: React.ReactNode}) => <>{children}</>, OpticalLayer: () => null }));
const root = document.documentElement;
const button = (name: RegExp|string) => fireEvent.click(screen.getByRole("button",{name}));
const tree = <ThemeProvider><ThemePicker/><SurfaceAppearanceEditor/><input aria-label="当前固定读位"/><textarea aria-label="业务草稿"/></ThemeProvider>;
afterEach(()=>{cleanup();localStorage.clear();root.removeAttribute("style");delete root.dataset.aaosTheme;delete root.dataset.aaosSurfaceStyle;vi.restoreAllMocks();});
describe("single-tree appearance preferences",()=>{
  it("previews style immediately, cancel restores it, and both business input element identities survive",()=>{
    localStorage.setItem("aaos.ui.theme.v1","white");
    render(tree);
    const reader=screen.getByLabelText("当前固定读位"),draft=screen.getByLabelText("业务草稿");
    fireEvent.change(reader,{target:{value:"SRT V1 #2 2500ms"}});fireEvent.change(draft,{target:{value:"未保存的真实编辑位置样例"}});
    expect(root.dataset.aaosSurfaceStyle).toBe("sideglass");
    button(/扁平卡片/);
    expect(root.dataset.aaosSurfaceStyle).toBe("classic-flat");
    expect(localStorage.getItem(SURFACE_APPEARANCE_KEY)).toBeNull();
    expect(screen.getByLabelText("当前固定读位")).toBe(reader);
    expect(screen.getByLabelText("业务草稿")).toBe(draft);
    expect((reader as HTMLInputElement).value).toBe("SRT V1 #2 2500ms");
    button("取消外观预览");
    expect(root.dataset.aaosSurfaceStyle).toBe("sideglass");
    expect((draft as HTMLTextAreaElement).value).toBe("未保存的真实编辑位置样例");
  });
  it("saves mode and per-theme tone, cold remount restores it; legacy palette data and selected theme keys are independent",async()=>{
    const palette='{"version":1,"white":{"name":"原用户配色","canvas":"#f5f5f7","panel":"#ffffff","text":"#1d1d1f","muted":"#6e6e73","accent":"#58408b","outline":"#85858a"}}';
    localStorage.setItem("aaos.ui.appearance.v1",palette);localStorage.setItem("aaos.ui.theme.v1","white");
    const mounted=render(tree);button(/扁平卡片/);
    fireEvent.change(screen.getByRole("slider",{name:"色调强度"}),{target:{value:"18"}});
    expect(root.style.getPropertyValue("--aaos-ambient-strength")).toBe("0.18");
    button("保存外观与色调");expect(readSurfaceAppearance().tones.white.strength).toBe(18);
    expect(localStorage.getItem("aaos.ui.appearance.v1")).toBe(palette);
    await chooseRadix(screen.getByRole("combobox"),"深邃黑");
    expect(root.dataset.aaosSurfaceStyle).toBe("classic-flat");expect(root.style.getPropertyValue("--aaos-ambient-strength")).toBe("0");
    fireEvent.change(screen.getByRole("slider",{name:"色调强度"}),{target:{value:"7"}});button("保存外观与色调");
    mounted.unmount();render(tree);
    expect(root.dataset.aaosTheme).toBe("black");expect(root.dataset.aaosSurfaceStyle).toBe("classic-flat");
    expect(root.style.getPropertyValue("--aaos-ambient-strength")).toBe("0.07");
    await chooseRadix(screen.getByRole("combobox"),"珍珠白");
    expect(root.style.getPropertyValue("--aaos-ambient-strength")).toBe("0.18");
    expect(localStorage.getItem("aaos.ui.appearance.v1")).toBe(palette);
  });
  it("invalid storage falls back; reset is a preview until confirmed; failed writes are not claimed saved",()=>{
    localStorage.setItem(SURFACE_APPEARANCE_KEY,"invalid");
    render(tree);expect(root.dataset.aaosSurfaceStyle).toBe("sideglass");button(/扁平卡片/);
    button("保存外观与色调");expect(readSurfaceAppearance().style).toBe("classic-flat");
    button("恢复默认主题与明暗色调");expect(root.dataset.aaosSurfaceStyle).toBe("sideglass");
    expect(readSurfaceAppearance().style).toBe("classic-flat");
    button("取消外观预览");expect(root.dataset.aaosSurfaceStyle).toBe("classic-flat");
    button(/苹果液态玻璃/);
    const write=vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw Error("unavailable")});
    button("保存外观与色调");expect(screen.getByText("本机存储未确认保存，当前仍是外观预览。")).toBeTruthy();
    expect(readSurfaceAppearance().style).toBe("classic-flat");write.mockRestore();
    button("取消外观预览");expect(root.dataset.aaosSurfaceStyle).toBe("classic-flat");
  });
});

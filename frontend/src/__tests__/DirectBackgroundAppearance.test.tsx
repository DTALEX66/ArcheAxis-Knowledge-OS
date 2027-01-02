import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AppearanceEditor } from "../components/AppearanceEditor";
import { ThemeProvider } from "../design-system/ThemeProvider";
import { contrast, DEFAULT_PALETTES, encodePalette, paletteError, readPalettes, savePalettes } from "../design-system/appearance";
import { baseFinish } from "../design-system/material";

// True synthetic 96x64 PNG/JPEG bytes. jsdom does not decode or rasterize:
// platform codec/canvas mocked; production validation and preview/save run.
const PNG="iVBORw0KGgoAAAANSUhEUgAAAGAAAABACAIAAABqVuVZAAABs0lEQVR4nO3au00DQRSF4WPLNSAiIhqgBScIiQJogcAVEFMPHZDSARISNdAACcGxLDz78D5m5r7mRJajq0+/dxNvPr9+oWn7p0fpE/D9/nL6vBW8Q+f+6wDYSd2hcAkNgNv9ayvouF4dtIIwTMNFL2hcB5ELukjDBS1oog4CFjSdhotV0FwdxCloAQ0XoqDFOnBf0BoaznNB63XgtaAsNJzDgjLqwFlBeWk4PwWV0IGPggrRcOYLKqoD0wWVpuGsFlRHBxYLqkbDGSuosg4MFVSfhrNRkJQO9BckSMOpLkhcB2oL0kDDaSxIjw6Ajap/d9xcfSTfCNJwigpSqANgc313L31Dz2/q8PYjckl38gVp1oHsW6z3YfxweBY5ZmhiBal6VY1MoCArNFztgmzpoGZB5mi4SgUZ1UGFguzScGULsq6DcgU5oOGKFORGB9kL8kTD5SzInw5yFeSShstQkGMdrCzINw23vKAIOlhWUBAabnZBoXQwq6BoNNzUgmLqYEpBYWm4CwUF18FIQY2G6y+o6ZyWFtRokp0V1HS6OxbUaIa2RdMZ3S7RaTTJzp5BTae7P4H6xMCK6wzvAAAAAElFTkSuQmCC";
const JPEG="data:image/jpeg;base64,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";
const tree=<ThemeProvider><AppearanceEditor/><input aria-label="固定读位" defaultValue="SRT V1 #2"/></ThemeProvider>;
const press=(name:string)=>fireEvent.click(screen.getByRole("button",{name}));
const picker=()=>screen.getByRole("dialog");
const setHex=(value:string)=>fireEvent.change(within(picker()).getByRole("textbox",{name:"HEX"}),{target:{value}});
const finishPicker=async(keep=true)=>{
  fireEvent.click(within(picker()).getByRole("button",{name:keep?"保留预览":"取消选色"}));
  await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
};
const pngFile=()=>{
  const bytes=Uint8Array.from(atob(PNG),c=>c.charCodeAt(0));
  const file=new File([bytes],"synthetic.png",{type:"image/png"});
  Object.defineProperty(file,"arrayBuffer",{value:async()=>bytes.buffer});return file;
};
const chooseFile=(file:File)=>fireEvent.change(screen.getByLabelText("本机背景图文件"),{target:{files:[file]}});
const bitmap=()=>Object.assign(document.createElement("canvas"), {width:96,height:64,close:vi.fn()});
const canvas=()=>{
  // Exercise the real 2D context, including the optical wall. Only encoding is simulated.
  vi.spyOn(HTMLCanvasElement.prototype,"toDataURL").mockReturnValue(JPEG);
};
afterEach(()=>{cleanup();localStorage.clear();document.documentElement.removeAttribute("style");vi.restoreAllMocks();vi.unstubAllGlobals();});
describe("direct production background entry",()=>{
  it("initial entry exposes real mode and image controls without writing",()=>{
    render(tree);const group=screen.getByRole("group",{name:"背景类型"});
    expect(within(group).getByRole("button",{name:"默认背景"})).toHaveAttribute("aria-pressed","true");
    expect(within(group).getByRole("button",{name:"纯色"})).toBeVisible();
    expect(within(group).getByRole("button",{name:"渐变"})).toBeVisible();
    expect(screen.getByRole("button",{name:"选择本机背景图"})).toBeVisible();
    expect(screen.getByRole("button",{name:"保存配色"})).toBeDisabled();expect(readPalettes()).toEqual({});
  });
  it("pure wallpaper opens actual shared picker and saves exact field",async()=>{
    expect(paletteError({...DEFAULT_PALETTES.white,canvas:"#f0f5ff"},"white")).toBeNull();
    const first=render(tree),fixed=screen.getByRole("textbox",{name:"固定读位"});
    press("纯色");press("选择纯色背景");expect(picker().querySelector(".react-colorful__saturation")).toBeTruthy();
    setHex("#f0f5ff");expect(document.documentElement.style.getPropertyValue("--appearance-canvas")).toBe("#f0f5ff");
    await finishPicker();expect(readPalettes()).toEqual({});expect(screen.getByRole("textbox",{name:"固定读位"})).toBe(fixed);
    press("保存配色");expect(readPalettes().white).toMatchObject({canvas:"#f0f5ff",finish:{kind:"solid"}});
    first.unmount();render(tree);expect(screen.getByText("纯色背景 · #f0f5ff")).toBeVisible();
  });
  it("keeps default helper text legible over sampled light glass and flat backgrounds",()=>{
    // P02 filter labels and P01 greeting on the stock light backgrounds.
    for(const backdrop of ["#9cccfc", "#eddec3"]){
      expect(contrast(DEFAULT_PALETTES.white.muted,backdrop)).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("keeps the original low-contrast canvas rejected without preview or save",async()=>{
    // Preserve the exact previous foreground/background pair and its rejection.
    const legacy={...DEFAULT_PALETTES.white,muted:"#6e6e73"};
    expect(paletteError({...legacy,canvas:"#e8e8ed"},"white")).toContain("辅助文字对比度不足");
    savePalettes({white:legacy});
    render(tree);press("纯色");press("选择纯色背景");setHex("#e8e8ed");
    expect(document.documentElement.style.getPropertyValue("--appearance-canvas")).not.toBe("#e8e8ed");
    await finishPicker();expect(screen.getByRole("alert")).toHaveTextContent("辅助文字对比度不足");
    expect(screen.getByRole("button",{name:"保存配色"})).toBeDisabled();expect(readPalettes()).toEqual({white:legacy});
    press("取消");expect(readPalettes()).toEqual({white:legacy});
  });
  it("direct gradient endpoints are edited in same transaction",async()=>{
    render(tree);press("渐变");press("选择渐变起点");setHex("#f0f5ff");await finishPicker();
    press("选择渐变终点");setHex("#224466");await finishPicker();expect(screen.getByRole("slider",{name:"遮罩"})).toHaveValue("27");
    expect(readPalettes()).toEqual({});press("保存配色");
    expect(readPalettes().white).toMatchObject({canvas:"#f0f5ff",finish:{kind:"gradient",stop:"#224466",veil:27}});
  });
  it("default background restores canvas and silver preserving material/other fields",()=>{
    savePalettes({white:{...DEFAULT_PALETTES.white,canvas:"#f0f5ff",accent:"#58408b",name:"保留方案",finish:{...baseFinish,kind:"gradient",stop:"#224466",refraction:41,veil:17}}});
    render(tree);press("默认背景");expect(readPalettes().white?.finish?.kind).toBe("gradient");
    press("保存配色");expect(readPalettes().white).toMatchObject({name:"保留方案",canvas:DEFAULT_PALETTES.white.canvas,accent:"#58408b",finish:{kind:"video",builtinWallpaper:"silver",videoPaused:false,refraction:41,veil:17}});
  });
  it("canceling first picker on saved pure background leaves no new draft",async()=>{
    savePalettes({white:{...DEFAULT_PALETTES.white,finish:{...baseFinish,kind:"solid"}}});
    render(tree);press("选择纯色背景");setHex("#f0f5ff");await finishPicker(false);
    expect(screen.getByRole("button",{name:"保存配色"})).toBeDisabled();expect(readPalettes().white?.canvas).toBe(DEFAULT_PALETTES.white.canvas);
    await waitFor(()=>expect(screen.getByRole("button",{name:"选择纯色背景"})).toHaveFocus());
  });
  it("local PNG follows actual localBackground pipeline with mocked codec, preview then save, no image export",async()=>{
    canvas();const image=bitmap();vi.stubGlobal("createImageBitmap",vi.fn(async()=>image));
    render(tree);chooseFile(pngFile());await waitFor(()=>expect(screen.getByRole("button",{name:"更换本机背景图"})).toBeVisible());
    expect(image.close).toHaveBeenCalledTimes(1);expect(screen.getByRole("combobox",{name:"铺放"})).toBeVisible();
    expect(screen.getByRole("slider",{name:"遮罩"})).toHaveValue("27");expect(readPalettes()).toEqual({});press("保存配色");
    const saved=readPalettes().white!;expect(saved.finish).toMatchObject({kind:"image",image:JPEG,veil:27});
    expect(encodePalette("white",saved)).not.toContain("data:image");
  });
  it("replacement preserves saved veil and corrupt file does not overwrite",async()=>{
    savePalettes({white:{...DEFAULT_PALETTES.white,finish:{...baseFinish,kind:"image",image:JPEG,veil:61}}});
    canvas();vi.stubGlobal("createImageBitmap",vi.fn(async()=>bitmap()));render(tree);
    chooseFile(new File(["bad"],"bad.png",{type:"image/png"}));await waitFor(()=>expect(screen.getByText(/请选择 8 MB/)).toBeVisible());
    expect(screen.getByRole("button",{name:"保存配色"})).toBeDisabled();expect(readPalettes().white?.finish).toMatchObject({kind:"image",image:JPEG,veil:61});
    chooseFile(pngFile());await waitFor(()=>expect(screen.getByRole("button",{name:"保存配色"})).not.toBeDisabled());
    press("保存配色");expect(readPalettes().white?.finish?.veil).toBe(61);
  });
  it("canceled delayed decode cannot create/overwrite a draft",async()=>{
    canvas();let release:(value:ReturnType<typeof bitmap>)=>void=()=>{};
    const pending=new Promise<ReturnType<typeof bitmap>>(r=>release=r);
    const decode=vi.fn(()=>pending);vi.stubGlobal("createImageBitmap",decode);
    render(tree);chooseFile(pngFile());await waitFor(()=>expect(decode).toHaveBeenCalledOnce());
    press("取消读取");await act(async()=>{release(bitmap());await pending;});
    expect(screen.getByRole("button",{name:"选择本机背景图"})).toBeVisible();
    expect(screen.getByRole("button",{name:"保存配色"})).toBeDisabled();expect(readPalettes()).toEqual({});
  });
});

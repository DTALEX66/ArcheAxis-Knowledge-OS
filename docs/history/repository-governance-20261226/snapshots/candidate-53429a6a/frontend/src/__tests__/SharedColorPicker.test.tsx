import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AppearanceEditor } from "../components/AppearanceEditor";
import { ThemePicker } from "../components/ThemePicker";
import { ThemeProvider } from "../design-system/ThemeProvider";
import { DEFAULT_PALETTES, readPalettes } from "../design-system/appearance";
import { baseFinish } from "../design-system/material";

const app=<ThemeProvider><ThemePicker/><AppearanceEditor/><input aria-label="固定读位" defaultValue="资料V1·页2"/></ThemeProvider>;
const click=(name:string)=>fireEvent.click(screen.getByRole("button",{name}));
const root=document.documentElement;
const color=(key:string)=>root.style.getPropertyValue("--appearance-"+key);
const dialog=()=>screen.getByRole("dialog");
const hex=()=>within(dialog()).getByRole("textbox",{name:"HEX"});
const setHex=(value:string)=>fireEvent.change(hex(),{target:{value}});
afterEach(()=>{cleanup();localStorage.clear();root.removeAttribute("style");delete root.dataset.aaosTheme;vi.unstubAllGlobals();});

describe("actual upstream react-colorful / production appearance seam",()=>{
  it("uses one shared real HSV picker only on demand and opens all six controls",async()=>{
    render(app);click("编辑配色");
    for (const [,label] of [["","界面底色"],["","阅读面"],["","正文"],["","辅助文字"],["","强调色"],["","控件边界"]]) {
      click("选择"+label);
      const d=dialog();expect(d).toHaveAccessibleName("选择"+label);
      expect(d.querySelectorAll(".react-colorful")).toHaveLength(1);
      expect(within(d).getByRole("slider",{name:"色相"})).toHaveAttribute("aria-valuenow");
      expect(within(d).getByRole("slider",{name:"饱和度与明度"})).toHaveAttribute("aria-valuenow");
      expect(d.querySelector(".react-colorful__saturation-pointer")).toBeTruthy();
      fireEvent.click(within(d).getByRole("button",{name:"取消选色"}));
      await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
    }
    expect(readPalettes()).toEqual({});
  });
  it("real upstream hue keyboard changes the six HEX field without persistence",async()=>{
    render(app);click("编辑配色");click("选择强调色");
    const h=within(dialog()).getByRole("slider",{name:"色相"});h.focus();
    fireEvent.keyDown(h,{key:"ArrowLeft",keyCode:37,which:37});
    fireEvent.keyUp(h,{key:"ArrowLeft",keyCode:37,which:37});
    await waitFor(()=>expect(hex()).not.toHaveValue(DEFAULT_PALETTES.white.accent));
    expect((hex() as HTMLInputElement).value).toMatch(/^#[a-f0-9]{6}$/);
    expect(readPalettes()).toEqual({});
  });
  it("real upstream saturation plane mouse coordinates change selection",async()=>{
    render(app);click("编辑配色");click("选择强调色");
    const s=within(dialog()).getByRole("slider",{name:"饱和度与明度"});
    vi.spyOn(s,"getBoundingClientRect").mockReturnValue({x:0,y:0,left:0,top:0,right:200,bottom:100,width:200,height:100,toJSON:()=>({})});
    fireEvent.mouseDown(s,{clientX:140,clientY:35,buttons:1});
    fireEvent.mouseUp(window,{clientX:140,clientY:35,buttons:0});
    await waitFor(()=>expect(hex()).not.toHaveValue(DEFAULT_PALETTES.white.accent));
    expect(readPalettes()).toEqual({});
  });
  it("strict HEX does not apply partial, alpha, or CSS text and disables local confirmation",()=>{
    render(app);click("编辑配色");click("选择强调色");
    for(const value of ["#12","#12345678","abcdef","url(x)"]){
      setHex(value);
      expect(hex()).toHaveAttribute("aria-invalid","true");
      expect(within(dialog()).getByRole("button",{name:"保留预览"})).toBeDisabled();
      expect(readPalettes()).toEqual({});
    }
    setHex("#58408b");expect(color("accent")).toBe("#58408b");
    expect(within(dialog()).getByRole("button",{name:"保留预览"})).not.toBeDisabled();
  });
  it("cancels only the selected field and restores the original opener focus and business node",async()=>{
    render(app);const business=screen.getByRole("textbox",{name:"固定读位"});
    click("编辑配色");
    fireEvent.change(screen.getByRole("textbox",{name:"正文"}),{target:{value:"#181818"}});
    click("选择强调色");setHex("#58408b");expect(color("accent")).toBe("#58408b");
    fireEvent.click(within(dialog()).getByRole("button",{name:"取消选色"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"选择强调色"})).toHaveFocus());
    expect(screen.getByRole("textbox",{name:"正文"})).toHaveValue("#181818");
    expect(screen.getByRole("textbox",{name:"强调色"})).toHaveValue(DEFAULT_PALETTES.white.accent);
    expect(screen.getByRole("textbox",{name:"固定读位"})).toBe(business);
    expect(readPalettes()).toEqual({});
  });
  it("retains preview only, then real parent Save/readback persists exact field",async()=>{
    render(app);click("编辑配色");click("选择强调色");setHex("#58408b");
    fireEvent.click(within(dialog()).getByRole("button",{name:"保留预览"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
    expect(color("accent")).toBe("#58408b");expect(readPalettes()).toEqual({});
    click("保存配色");expect(readPalettes().white?.accent).toBe("#58408b");
    expect(readPalettes().white?.panel).toBe(DEFAULT_PALETTES.white.panel);
  });
  it("escape discards only the picker preview",async()=>{
    render(app);click("编辑配色");click("选择强调色");setHex("#58408b");
    fireEvent.keyDown(hex(),{key:"Escape",code:"Escape"});
    await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("textbox",{name:"强调色"})).toHaveValue(DEFAULT_PALETTES.white.accent);
    expect(readPalettes()).toEqual({});
  });
  it("contrasting invalid palette still prevents parent save",async()=>{
    render(app);click("编辑配色");click("选择强调色");setHex("#ffffff");
    fireEvent.click(within(dialog()).getByRole("button",{name:"保留预览"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("button",{name:"保存配色"})).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("对比度不足");
    expect(readPalettes()).toEqual({});
  });
  it("local cancel preserves a pending reset-to-default transaction before actual save",async()=>{
    render(app);click("编辑配色");
    fireEvent.change(screen.getByRole("textbox",{name:"强调色"}),{target:{value:"#58408b"}});
    click("保存配色");expect(readPalettes().white?.accent).toBe("#58408b");
    click("编辑配色");click("复位到默认");click("选择强调色");setHex("#405080");
    fireEvent.click(within(dialog()).getByRole("button",{name:"取消选色"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
    click("保存配色");expect(readPalettes()).toEqual({});
  });
  it("gradient endpoint shares same actual picker, cancellation preserves its value, save restores exact finish",async()=>{
    render(app);click("编辑配色");click("背景");click("渐变");
    click("选择渐变终点");setHex("#123456");
    fireEvent.click(within(dialog()).getByRole("button",{name:"取消选色"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText(`渐变终点 · ${baseFinish.stop}`)).toBeTruthy();
    click("选择渐变终点");setHex("#234567");
    fireEvent.click(within(dialog()).getByRole("button",{name:"保留预览"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("渐变终点 · #234567")).toBeTruthy();
    expect(readPalettes()).toEqual({});click("保存配色");
    expect(readPalettes().white?.finish).toMatchObject({kind:"gradient",stop:"#234567"});
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ThemeProvider } from "../design-system/ThemeProvider";
import { SurfaceAppearanceEditor } from "../components/SurfaceAppearanceEditor";
import { defaultAdvancedAppearance } from "../design-system/advancedAppearance";
import { defaultSurfaceAppearance, readSurfaceAppearance, SURFACE_APPEARANCE_KEY } from "../design-system/surfaceAppearance";
vi.mock("../design-system/OpticalLayer",()=>({OpticalProvider:({children}:{children:React.ReactNode})=><>{children}</>,OpticalLayer:()=>null}));
const tree=<ThemeProvider><SurfaceAppearanceEditor/><input aria-label="固定读位" defaultValue="SRT V1 #2"/><textarea aria-label="业务草稿" defaultValue="未保存文本"/></ThemeProvider>;
const root=document.documentElement;
const press=(name:string)=>fireEvent.click(screen.getByRole("button",{name}));
const inside=(group:string,label:string)=>fireEvent.click(within(screen.getByRole("group",{name:group})).getByRole("button",{name:label}));
const open=()=>{fireEvent.click(screen.getByText("高级外观 · 正文、圆角、留白与边界"));};
afterEach(()=>{cleanup();localStorage.clear();root.removeAttribute("style");root.removeAttribute("data-aaos-edge-clear");delete root.dataset.aaosSurfaceStyle;vi.restoreAllMocks()});
describe("one existing P19 draft and durable surface transaction",()=>{
  it("previews raw controlled preferences without writing/remounting business",()=>{
    render(tree);const fixed=screen.getByRole("textbox",{name:"固定读位"}),draft=screen.getByRole("textbox",{name:"业务草稿"});
    expect(root.style.getPropertyValue("--aaos-advanced-reading-scale")).toBe("");
    open();inside("文档正文大小","125%");inside("工作面板圆角","柔和");inside("工作面内容留白","紧凑");inside("工作面边界","清晰");
    expect(root.style.getPropertyValue("--aaos-advanced-reading-scale")).toBe("1.25");
    expect(root.style.getPropertyValue("--aaos-advanced-stage-radius-delta")).toBe("5px");
    expect(root.style.getPropertyValue("--aaos-advanced-content-padding-delta")).toBe("-4px");
    expect(root.hasAttribute("data-aaos-edge-clear")).toBe(true);
    expect(localStorage.getItem(SURFACE_APPEARANCE_KEY)).toBeNull();
    expect(screen.getByRole("textbox",{name:"固定读位"})).toBe(fixed);expect(screen.getByRole("textbox",{name:"业务草稿"})).toBe(draft);
    press("取消外观预览");expect(root.style.getPropertyValue("--aaos-advanced-reading-scale")).toBe("");expect(root.hasAttribute("data-aaos-edge-clear")).toBe(false);
  });
  it("one save writes style, tone, and advanced v2 together, legacy palette stays intact and cold remount restores",()=>{
    const oldPalette='{"version":1,"white":{"name":"保留","canvas":"#f5f5f7","panel":"#ffffff","text":"#1d1d1f","muted":"#6e6e73","accent":"#58408b","outline":"#85858a"}}';
    const old=defaultSurfaceAppearance();
    localStorage.setItem("aaos.ui.appearance.v1",oldPalette);localStorage.setItem(SURFACE_APPEARANCE_KEY,JSON.stringify({version:1,style:"classic-flat",tones:old.tones}));
    const legacyRaw=localStorage.getItem(SURFACE_APPEARANCE_KEY);
    const mount=render(tree);expect(root.dataset.aaosSurfaceStyle).toBe("sideglass");expect(localStorage.getItem(SURFACE_APPEARANCE_KEY)).toBe(legacyRaw);open();inside("文档正文大小","110%");inside("工作面边界","清晰");
    fireEvent.change(screen.getByRole("slider",{name:"色调强度"}),{target:{value:"18"}});
    press("保存外观与色调");const saved=readSurfaceAppearance();
    expect(saved).toMatchObject({style:"sideglass",tones:{white:{strength:18}},advanced:{reading:"110",edge:"clear"}});
    expect(JSON.parse(localStorage.getItem(SURFACE_APPEARANCE_KEY)!).version).toBe(2);
    expect(localStorage.getItem("aaos.ui.appearance.v1")).toBe(oldPalette);
    mount.unmount();render(tree);expect(root.style.getPropertyValue("--aaos-advanced-reading-scale")).toBe("1.1");
    expect(root.hasAttribute("data-aaos-edge-clear")).toBe(true);
  });
  it("advanced reset is preview only and preserves style/tones until same transaction save",()=>{
    render(tree);fireEvent.change(screen.getByRole("slider",{name:"色调强度"}),{target:{value:"14"}});open();inside("工作面内容留白","舒展");press("保存外观与色调");
    press("重置高级外观");expect(readSurfaceAppearance().advanced.spacing).toBe("spacious");
    press("保存外观与色调");expect(readSurfaceAppearance().advanced).toEqual(defaultAdvancedAppearance());
    expect(readSurfaceAppearance().style).toBe("sideglass");
    expect(readSurfaceAppearance().tones.white.strength).toBe(14);
  });
});

it("explicit overlay retention choice persists independently of surface preview and reloads without moving fixed input",()=>{
  const m=render(tree);const fixed=screen.getByRole("textbox",{name:"固定读位"});open();
  inside("选择导航项后","保持展开");
  expect(localStorage.getItem("aaos.ui.sideglass-layout.v1")).toBe("fixed");
  expect(localStorage.getItem(SURFACE_APPEARANCE_KEY)).toBeNull();
  expect(screen.getByRole("textbox",{name:"固定读位"})).toBe(fixed);
  m.unmount();render(tree);open();
  const choice=within(screen.getByRole("group",{name:"选择导航项后"})).getByRole("button",{name:"保持展开"});
  expect(choice).toHaveAttribute("aria-pressed","true");
  inside("选择导航项后","自动收起");
  expect(localStorage.getItem("aaos.ui.sideglass-layout.v1")).toBe("peek");
  expect(localStorage.getItem(SURFACE_APPEARANCE_KEY)).toBeNull();
});

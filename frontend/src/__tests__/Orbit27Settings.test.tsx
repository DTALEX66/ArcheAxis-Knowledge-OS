import {chooseRadix} from "../test/chooseRadix";
// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from "vitest";
import {cleanup, fireEvent, render, screen, within, waitFor} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
vi.mock("../components/BackupPanel",()=>({BackupPanel:({hasUnsavedDrafts}:{hasUnsavedDrafts:boolean})=><div>备份组件 {hasUnsavedDrafts ? "保护草稿":""}</div>}));
vi.mock("../components/ModelConfigurationPanel",()=>({ModelConfigurationPanel:()=><input aria-label="本地模型草稿"/>}));
vi.mock("../components/ConfigurationPlanPanel",()=>({ConfigurationPlanPanel:()=><div>已有配置计划</div>}));
vi.mock("../components/UsageGuide",()=>({UsageGuidePanel:()=><div>已有使用引导</div>}));
vi.mock("../components/DiagnosticConsole",()=>({DiagnosticCenterTrigger:()=><button>真实诊断入口</button>}));
import {ThemePicker} from "../components/ThemePicker";
import {ThemeProvider} from "../design-system/ThemeProvider";
import {StitchSettingsSpace} from "../spaces/StitchSettingsSpace";
afterEach(()=>{cleanup();localStorage.removeItem("aaos.ui.theme.v1");delete document.documentElement.dataset.aaosTheme;});
describe("Orbit27 formal settings assembly",()=>{
 it("has one default and seven tabs in order; each uses its matching panel",async()=>{
   const user=userEvent.setup();
   render(<StitchSettingsSpace hasUnsavedDrafts/>);
   const labels=["通用与外观","模型与连接","资料处理与连接","扩展与插件","数据与备份","隐私与权限","系统与诊断"];
   expect(within(screen.getByRole("tablist")).getAllByRole("tab").map(x=>x.textContent)).toEqual(labels);
   expect(screen.getByRole("tabpanel",{name:labels[0]})).toBeTruthy();
   for(const name of labels){await user.click(screen.getByRole("tab",{name}));expect(screen.getAllByRole("tabpanel")).toHaveLength(1);expect(screen.getByRole("tabpanel",{name})).toBeTruthy();}
   expect(screen.getByRole("button",{name:"真实诊断入口"})).toBeTruthy();
 });
 it("keeps the first-screen appearance controls in the one labelled scroll region",()=>{
   render(<ThemeProvider><StitchSettingsSpace/></ThemeProvider>);
   const region=screen.getByRole("region",{name:"可滚动外观选项"});
   expect(region).toHaveClass("appearance-preference-scroll");
   expect(within(region).getByRole("combobox",{name:"颜色方案"})).toBeVisible();
   expect(within(region).getByRole("group",{name:"外观风格"})).toBeVisible();
   // The default background group that was cut below the inner scroll bottom stays
   // a real, named control set inside the same single scroll owner.
   for(const name of ["默认背景","纯色","渐变"])expect(within(region).getByRole("button",{name})).toBeVisible();
   expect(within(region).getByRole("button",{name:"编辑配色"})).toBeVisible();
   expect(region.querySelectorAll(".appearance-preference-scroll")).toHaveLength(0);
   expect(region.querySelector(".appearance-background-destination")).not.toBeNull();
 });
 it("keeps model editing state, retains backup guard and has no fake policy or plugin toggles",async()=>{
   const user=userEvent.setup();
   render(<StitchSettingsSpace hasUnsavedDrafts/>);
   await user.click(screen.getByRole("tab",{name:"模型与连接"}));
   const input=screen.getByRole("textbox",{name:"本地模型草稿"}) as HTMLInputElement;
   fireEvent.input(input,{target:{value:"草稿不会切页清除"}});
   await user.click(screen.getByRole("tab",{name:"数据与备份"}));
   expect(screen.getByText(/备份组件 保护草稿/)).toBeTruthy();
   await user.click(screen.getByRole("tab",{name:"扩展与插件"}));
   expect(within(screen.getByRole("tabpanel")).queryByRole("button",{name:/启用|停用|安装/})).toBeNull();
   expect(screen.getByRole("tabpanel")).toHaveTextContent(/登记的扩展可能尚未安装.*组件是否就绪.*当前工作区是否启用.*是否已授权本次操作/);
   await user.click(screen.getByRole("tab",{name:"隐私与权限"}));
   expect(within(screen.getByRole("tabpanel")).queryByRole("switch")).toBeNull();
   await user.click(screen.getByRole("tab",{name:"模型与连接"}));
   expect(screen.getByRole("textbox")).toBe(input);
   expect(input.value).toBe("草稿不会切页清除");
 });
 it("supports ArrowDown / End / Home with real focus and keeps IME composition untouched",async()=>{
   const user=userEvent.setup();
   render(<StitchSettingsSpace/>);
   const start=screen.getByRole("tab",{name:"通用与外观"}); start.focus();
   fireEvent.keyDown(start,{key:"ArrowDown",isComposing:true});
   await new Promise(resolve=>setTimeout(resolve,25));
   expect(start).toHaveFocus(); expect(start).toHaveAttribute("aria-selected","true");
   await user.keyboard("{ArrowDown}");
   const models=screen.getByRole("tab",{name:"模型与连接"}); await waitFor(()=>expect(models).toHaveFocus()); expect(models).toHaveAttribute("aria-selected","true");
   await user.keyboard("{End}");
   const end=screen.getByRole("tab",{name:"系统与诊断"}); await waitFor(()=>expect(end).toHaveFocus()); expect(end).toHaveAttribute("aria-selected","true");
   await user.keyboard("{Home}"); await waitFor(()=>expect(start).toHaveFocus()); expect(start).toHaveAttribute("aria-selected","true");
 });
});

it("shares live theme with the workspace selector and persists across reopen",async()=>{
 const tree=<ThemeProvider><aside aria-label="外部工具"><ThemePicker /></aside><StitchSettingsSpace /></ThemeProvider>;
 const first=render(tree);
 const settings=()=>within(screen.getByRole("tabpanel",{name:"通用与外观"})).getByRole("combobox",{name:"颜色方案"});
 const tools=()=>within(screen.getByRole("complementary",{name:"外部工具"})).getByRole("combobox",{name:"颜色方案"});
 expect(settings()).toHaveTextContent("珍珠白");
 await chooseRadix(settings(),"深邃黑");
 await chooseRadix(settings(),"珍珠白");
 expect(tools()).toHaveTextContent("珍珠白");
 expect(document.documentElement.dataset.aaosTheme).toBe("white");
 expect(localStorage.getItem("aaos.ui.theme.v1")).toBe("white");
 first.unmount();
 render(tree);
 expect(settings()).toHaveTextContent("珍珠白");
 await chooseRadix(tools(),"深邃黑");
 expect(settings()).toHaveTextContent("深邃黑");
 expect(document.documentElement.dataset.aaosTheme).toBe("black");
});

it("routes existing settings shortcuts without writing policy or bypassing a navigation decision",async()=>{
 const user=userEvent.setup();
 const open=vi.fn(()=>"pending" as const);
 render(<StitchSettingsSpace onOpenPage={open} />);
 for(const [group,label,page] of [
   ["资料处理与连接","导入导出与互通","16"],["资料处理与连接","版本、来源与历史","20"],["资料处理与连接","研究空间与检索","05"],
   ["扩展与插件","资源与扩展","15"],["扩展与插件","全部能力与未来蓝图","17"],["隐私与权限","前往 AI 库","13"],
 ]){
   await user.click(screen.getByRole("tab",{name:group}));
   const panel=within(screen.getByRole("tabpanel",{name:group}));
   if(page==="13") expect(panel.getByText(/左侧导航抽屉中依次选择「知识与记忆」和「授权上下文」/)).toHaveTextContent("草稿不会授权");
   fireEvent.click(panel.getByRole("button",{name:label}));
   expect(open).toHaveBeenLastCalledWith(page);
   expect(panel.queryByRole("switch")).toBeNull();
 }
 expect(within(screen.getByRole("tabpanel",{name:"隐私与权限"})).queryByRole("button",{name:"真实诊断入口"})).toBeNull();
 await user.click(screen.getByRole("tab",{name:"系统与诊断"}));
 expect(within(screen.getByRole("tabpanel",{name:"系统与诊断"})).getByRole("button",{name:"真实诊断入口"})).toBeVisible();
 expect(open).toHaveBeenCalledTimes(6);
});

it("drops a palette preview when leaving General without changing other settings",async()=>{
 const user=userEvent.setup();
 const first=render(<ThemeProvider><StitchSettingsSpace /></ThemeProvider>);
 fireEvent.click(screen.getByRole("button",{name:"编辑配色"}));
 const field=screen.getByRole("textbox",{name:"强调色"});
 fireEvent.change(field,{target:{value:"#58408b"}});
 expect(document.documentElement.style.getPropertyValue("--appearance-accent")).toBe("#58408b");
 await user.click(screen.getByRole("tab",{name:"模型与连接"}));
 expect(document.documentElement.style.getPropertyValue("--appearance-accent")).toBe("");
 expect(field.isConnected).toBe(true);
 expect(screen.queryByRole("textbox",{name:"强调色"})).toBeNull();
 await user.click(screen.getByRole("tab",{name:"通用与外观"}));
 expect(screen.getByRole("textbox",{name:"强调色"})).toBe(field);
 expect(field).toHaveValue("#58408b");
 expect(document.documentElement.style.getPropertyValue("--appearance-accent")).toBe("#58408b");
 await user.click(screen.getByRole("button",{name:/^取消$/}));
 expect(document.documentElement.style.getPropertyValue("--appearance-accent")).toBe("");
 first.unmount();
});


it("keeps local model deployment plans in the model settings and leaves resource operations in the existing resource page",async()=>{
 const user=userEvent.setup(),open=vi.fn();
 render(<StitchSettingsSpace onOpenPage={open}/>);
 await user.click(screen.getByRole("tab",{name:"模型与连接"}));
 const models=within(screen.getByRole("tabpanel",{name:"模型与连接"}));
 await user.click(models.getByText("本机服务与下载计划"));
 expect(models.getByText("已有配置计划")).toBeVisible();
 await user.click(screen.getByRole("tab",{name:"扩展与插件"}));
 const extensions=within(screen.getByRole("tabpanel",{name:"扩展与插件"}));
 expect(extensions.queryByText("已有配置计划")).toBeNull();
 expect(extensions.queryByRole("button",{name:/启用|停用|安装/})).toBeNull();
 await user.click(extensions.getByRole("button",{name:"资源与扩展"}));
 expect(open).toHaveBeenCalledWith("15");
});

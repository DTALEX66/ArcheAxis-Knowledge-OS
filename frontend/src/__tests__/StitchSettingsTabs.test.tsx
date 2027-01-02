import { useEffect } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ThemeProvider } from "../design-system/ThemeProvider";
import { WORKBENCH_ENTRIES } from "../spaces/OrbitReading";
import { StitchSettingsSpace } from "../spaces/StitchSettingsSpace";

// Isolate the real Radix lifecycle from Core and model access. The fixtures
// deliberately have local drafts and mount counters: no host/real data writes.
const visits = vi.hoisted(() => ({
  models: vi.fn(), modelsUnmount: vi.fn(), backup: vi.fn(), backupUnmount: vi.fn(),
}));
vi.mock("../components/ModelConfigurationPanel", () => ({
  ModelConfigurationPanel: () => {
    useEffect(() => { visits.models(); return () => { visits.modelsUnmount(); }; }, []);
    return <label>模型配置测试草稿<input defaultValue="初始模型" /></label>;
  },
}));
vi.mock("../components/BackupPanel", () => ({
  BackupPanel: () => {
    useEffect(() => { visits.backup(); return () => { visits.backupUnmount(); }; }, []);
    return <label>备份测试草稿<input defaultValue="初始备份" /></label>;
  },
}));
vi.mock("../components/ConfigurationPlanPanel", () => ({ ConfigurationPlanPanel: () => null }));
vi.mock("../components/ThemePicker", () => ({ ThemePicker: () => null }));
vi.mock("../components/AppearanceEditor", () => ({ AppearanceEditor: () => null }));
vi.mock("../components/SurfaceAppearanceEditor", () => ({ SurfaceAppearanceEditor: () => null }));
vi.mock("../components/UsageGuide", () => ({ UsageGuidePanel: () => null }));
vi.mock("../components/DiagnosticConsole", () => ({ DiagnosticCenterTrigger: () => null }));
afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); });

it("keeps the home preview's search and import together without duplicate shortcuts", () => {
  render(<StitchSettingsSpace />);
  const sample = screen.getByRole("img", { name: /工作台布局样板/ });
  const brand=sample.querySelector(".appearance-sample-brand img");
  expect(brand?.parentElement).not.toHaveAttribute("data-aaos-wall-readable");
  expect(brand).toHaveAttribute("alt","");
  expect(brand?.getAttribute("src")).toContain("AAOS-Lockup.png");
  expect(brand).toHaveAttribute("width", "1772");
  expect(brand).toHaveAttribute("height", "557");
  expect(sample.querySelector(".appearance-sample-nav")).toBeNull();
  expect(sample.querySelector(".appearance-sample-header")).toHaveTextContent("全局命令");
  expect(sample.querySelector(".appearance-sample-primary")?.textContent).toBe("工作台我的资源资料库学习库研究库AI库协作");
  expect(sample.querySelectorAll("[data-sample-current]")).toHaveLength(1);
  expect(sample.querySelectorAll("input,button,a")).toHaveLength(0);
  const hero = sample.querySelector(".appearance-sample-hero");
  expect(hero?.querySelector("strong")).toHaveAttribute("data-aaos-wall-readable");
  const search = hero?.querySelector(".appearance-sample-search");
  expect(search).toHaveTextContent("搜索本地知识与资料");
  expect(search).toHaveTextContent("导入资料");
  expect(hero).not.toHaveTextContent(/知识笔记|继续学习|学习课堂/);
  expect(hero?.querySelector("input,button,a")).toBeNull();
});

it("shows the same rail labels and puts the reading-resume sample in recent materials",async()=>{
  localStorage.setItem("aaos.ui.sideglass-layout.v1","fixed");
  const user=userEvent.setup();
  render(<ThemeProvider><StitchSettingsSpace/></ThemeProvider>);
  const sample=screen.getByRole("img",{name:/工作台布局样板/});
  const rail=sample.querySelector(".appearance-sample-rail");
  expect(rail).toBeVisible();
  expect(sample).toHaveAttribute("data-sample-sidebar","expanded");
  const originalPrimary=sample.querySelector(".appearance-sample-primary");
  const expandedBrand=sample.querySelector(".appearance-sample-brand img");
  await user.click(screen.getByRole("button",{name:"预览收起主侧栏"}));
  expect(rail).not.toBeVisible();
  expect(sample).toHaveAttribute("data-sample-sidebar","collapsed");
  expect(sample.querySelector(".appearance-sample-primary")).toBe(originalPrimary);
  const collapsedBrand=sample.querySelector(".appearance-sample-brand img");
  expect(collapsedBrand?.getAttribute("src")).toContain("AAOS-Icon.png");
  expect(collapsedBrand).toHaveAttribute("width", "639");
  expect(collapsedBrand).toHaveAttribute("height", "545");
  expect(collapsedBrand).not.toBe(expandedBrand);
  expect(collapsedBrand?.parentElement).not.toHaveAttribute("data-aaos-wall-readable");
  await user.click(screen.getByRole("button",{name:"预览展开主侧栏"}));
  expect(rail).toBeVisible();
  expect(sample).toHaveAttribute("data-sample-sidebar","expanded");
  expect(sample.querySelector(".appearance-sample-brand img")).not.toBe(collapsedBrand);
  expect(sample.querySelector(".appearance-sample-primary")).toBe(originalPrimary);
  for(const [label] of WORKBENCH_ENTRIES) expect(rail).toHaveTextContent(label);
  expect(sample.querySelector(".appearance-sample-recent")).toHaveTextContent("继续阅读");
  expect(sample.querySelector(".appearance-sample-plan")).not.toHaveTextContent("继续阅读");
  expect(sample.querySelector("input,button,a")).toBeNull();
});

it("uses the actual controlled vertical Radix tablist, with automatic keyboard activation matching the existing settings contract and matching labelled panels", async () => {
  const user = userEvent.setup();
  render(<StitchSettingsSpace entry={{ section: "models" }} />);
  const list = screen.getByRole("tablist", { name: "设置分组" });
  expect(list).toHaveAttribute("aria-orientation", "vertical");
  const model = screen.getByRole("tab", { name: "模型与连接" });
  const materials = screen.getByRole("tab", { name: "资料处理与连接" });
  expect(screen.getAllByRole("tab")).toHaveLength(7);
  expect(model).toHaveAttribute("data-state", "active");
  model.focus();
  await user.keyboard("{ArrowDown}");
  await waitFor(() => expect(materials).toHaveFocus());
  expect(model).toHaveAttribute("aria-selected", "false");
  expect(materials).toHaveAttribute("aria-selected", "true");
  await user.keyboard("{Enter}");
  expect(materials).toHaveAttribute("aria-selected", "true");
  const panel = screen.getByRole("tabpanel", { name: "资料处理与连接" });
  expect(panel).toHaveAttribute("id", materials.getAttribute("aria-controls"));
  expect(panel).toHaveAttribute("aria-labelledby", materials.id);
  expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
  expect(screen.getAllByRole("tabpanel", {hidden:true})).toHaveLength(7);
  await user.keyboard("{End}");
  const diagnostic = screen.getByRole("tab", { name: "系统与诊断" });
  await waitFor(() => expect(diagnostic).toHaveFocus());
  expect(screen.getByText("V0.1.1 BETA（内部测试版）")).toBeVisible();
  expect(diagnostic).toHaveAttribute("aria-selected", "true");
  await user.keyboard(" ");
  expect(diagnostic).toHaveAttribute("aria-selected", "true");
});

it("preserves mounted model and backup drafts across switches and a settings deep link", async () => {
  const user = userEvent.setup();
  const view = render(<StitchSettingsSpace entry={{ section: "models" }} />);
  const model = screen.getByRole("textbox", { name: "模型配置测试草稿" });
  await user.clear(model);
  await user.type(model, "待保存模型");
  await user.click(screen.getByRole("tab", { name: "数据与备份" }));
  const backup = screen.getByRole("textbox", { name: "备份测试草稿" });
  await user.clear(backup);
  await user.type(backup, "待确认备份");
  view.rerender(<StitchSettingsSpace entry={{ section: "privacy" }} />);
  await waitFor(() => expect(screen.getByRole("tab", {name:"隐私与权限"})).toHaveAttribute("aria-selected","true"));
  expect(model.isConnected).toBe(true);
  expect(backup.isConnected).toBe(true);
  expect(screen.queryByRole("textbox", { name: "模型配置测试草稿" })).toBeNull();
  expect(screen.queryByRole("textbox", { name: "备份测试草稿" })).toBeNull();
  await user.click(screen.getByRole("tab", { name: "模型与连接" }));
  expect(screen.getByRole("textbox", {name:"模型配置测试草稿"})).toBe(model);
  expect(model).toHaveValue("待保存模型");
  await user.click(screen.getByRole("tab", { name: "数据与备份" }));
  expect(screen.getByRole("textbox", {name:"备份测试草稿"})).toBe(backup);
  expect(backup).toHaveValue("待确认备份");
  expect(visits.models).toHaveBeenCalledTimes(1);
  expect(visits.backup).toHaveBeenCalledTimes(1);
  expect(visits.modelsUnmount).not.toHaveBeenCalled();
  expect(visits.backupUnmount).not.toHaveBeenCalled();
});

import {futureHostFixture,HOST_FIXTURE_SCOPE} from "../test/futureHostFixture";
it("future privacy seam appears only at existing privacy tab and never infers policy revision or grant",async()=>{
 const h=await futureHostFixture();const user=userEvent.setup();render(h.wrap(<StitchSettingsSpace futureHostActive entry={{section:"general"}}/>));
 expect(h.spy).not.toHaveBeenCalled();
 await user.click(screen.getByRole("tab",{name:"隐私与权限"}));
 expect(h.spy.mock.calls.at(-1)?.[1]).toMatchObject({page:"P19",anchor:"settings.privacy",scope:HOST_FIXTURE_SCOPE,objectScope:HOST_FIXTURE_SCOPE,object:{kind:"workspace-settings",id:HOST_FIXTURE_SCOPE.workspaceId,version:{state:"not-read"}},permission:{state:"not-read"}});
 expect(h.spy.mock.results.at(-1)!.value).toMatchObject({authorized:false,renderSlot:false});
 h.spy.mockClear();await user.click(screen.getByRole("tab",{name:"通用与外观"}));expect(h.spy).not.toHaveBeenCalled();expect(h.call).toHaveBeenCalledTimes(1);h.spy.mockRestore();
});

it("keeps the actual P19 Radix tab controls and mounted drafts when transported into the sidebar and collapsed overlay",async()=>{
 const {SidebarDirectoryHarness}=await import("./sidebarDirectoryHarness");
 const user=userEvent.setup();
 render(<SidebarDirectoryHarness><StitchSettingsSpace entry={{section:"models"}}/></SidebarDirectoryHarness>);
 const outlet=screen.getByTestId("actual-sidebar-directory");
 const list=await within(outlet).findByRole("tablist",{name:"设置分组"});
 const model=within(list).getByRole("tab",{name:"模型与连接"});
 const materials=within(list).getByRole("tab",{name:"资料处理与连接"});
 const draft=screen.getByRole("textbox",{name:"模型配置测试草稿"});await user.clear(draft);await user.type(draft,"保留P19模型草稿");
 model.focus();await user.keyboard("{ArrowDown}");await waitFor(()=>expect(materials).toHaveFocus());expect(materials).toHaveAttribute("aria-selected","true");
 fireEvent.click(screen.getByRole("button",{name:"切换主栏"}));
 fireEvent.click(await screen.findByRole("button",{name:"真实目录抽屉"}));
 await waitFor(()=>expect(screen.getByRole("tab",{name:"模型与连接"})).toBe(model));
 await user.click(model);await waitFor(()=>expect(model).toHaveAttribute("aria-selected","true"));expect(screen.getByRole("textbox",{name:"模型配置测试草稿"})).toHaveValue("保留P19模型草稿");
 expect(visits.models).toHaveBeenCalledTimes(1);expect(visits.modelsUnmount).not.toHaveBeenCalled();
});

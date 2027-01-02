import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { FirstUseGuide } from "../components/FirstUseGuide";
import { MachineReceiptRowButton } from "../components/MachineReceiptRowButton";
import { builtinWallpaperAvailable, builtinWallpaperOptions } from "../design-system/builtinWallpapers";
import { ThemeProvider } from "../design-system/ThemeProvider";
import { CapabilityTaskIndex } from "../spaces/CapabilityTaskIndex";
import { StitchSettingsSpace } from "../spaces/StitchSettingsSpace";

// Do not read a production workspace when exercising preference controls.
vi.mock("../components/BackupPanel",()=>({BackupPanel:()=>null}));
vi.mock("../components/ModelConfigurationPanel",()=>({ModelConfigurationPanel:()=>null}));
vi.mock("../components/ConfigurationPlanPanel",()=>({ConfigurationPlanPanel:()=>null}));
vi.mock("../components/DiagnosticConsole",()=>({DiagnosticCenterTrigger:()=>null}));

afterEach(()=>{
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.aaosTheme;
});

it("groups real business positions without upgrading a planned row into a command",()=>{
  const details=vi.fn(),open=vi.fn();
  const {container,rerender}=render(<CapabilityTaskIndex query="" onDetails={details} onOpenPage={open}/>);
  const filters=within(screen.getByRole("group",{name:"按登记状态筛选"})).getAllByRole("button");
  expect(filters.map(button=>button.querySelector("strong")?.textContent)).toEqual(["535","22","221","266","26"]);
  fireEvent.click(filters[4]);
  const planned=container.querySelector<HTMLElement>('[data-position^="F"]');
  expect(planned).toBeTruthy();
  fireEvent.click(within(planned!).getByRole("button",{name:/^查看位置/}));
  expect(planned!.querySelector("[data-contract-id]")).toHaveAttribute("data-contract-id",planned!.dataset.position);
  expect(planned!.querySelector("[data-context-command]")).toBeNull();
  rerender(<CapabilityTaskIndex query="CAP-0120#7" onDetails={details} onOpenPage={open}/>);
  const leaf=container.querySelector<HTMLElement>('[data-task-id="CAP-0120#7"]')!;
  expect(leaf).toHaveAttribute("data-context-identity","CAP-0120#7");
  const inspect=within(leaf).getByRole("button",{name:"查看所属能力"});
  expect(inspect).toHaveAttribute("data-context-command","details");
  expect(details).not.toHaveBeenCalled();
  fireEvent.click(inspect);
  expect(details).toHaveBeenCalledWith(expect.anything(),inspect,"CAP-0120#7");
  expect(open).not.toHaveBeenCalled();
});

it("keeps appearance tiles bound to the existing picker, live assets and preview focus",()=>{
  render(<ThemeProvider><StitchSettingsSpace/></ThemeProvider>);
  const tiles=within(screen.getByRole("group",{name:"界面外观"}));
  const black=tiles.getByRole("button",{name:"深邃黑"});
  fireEvent.click(black);
  expect(black).toHaveAttribute("aria-pressed","true");
  expect(screen.getByRole("combobox",{name:"颜色方案"})).toHaveTextContent("深邃黑");
  expect(localStorage.getItem("aaos.ui.theme.v1")).toBe("black");
  const installed=builtinWallpaperOptions.filter(option=>builtinWallpaperAvailable(option.value));
  const wall=screen.queryByRole("group",{name:"星环壁纸"});
  if(installed.length){
    const buttons=within(wall!).getAllByRole("button");
    expect(buttons.map(button=>button.textContent)).toEqual(installed.map(option=>option.label));
    for(const button of buttons)expect(button.querySelector("img")).toHaveAttribute("src");
    const next=buttons.find(button=>button.getAttribute("aria-pressed")==="false");
    if(next){
      fireEvent.click(next);
      expect(screen.getByRole("combobox",{name:"内置动态背景"})).toHaveTextContent(next.textContent!);
    }
  }else expect(wall).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"布局预览"}));
  expect(screen.getByRole("complementary",{name:"当前外观实时预览"})).toHaveFocus();
});

it("focuses guide search on demand without navigating or running a future entry",async()=>{
  const onPage=vi.fn();
  render(<FirstUseGuide page="01" onPage={onPage}/>);
  fireEvent.click(await screen.findByRole("button",{name:"按任务查找"}));
  const search=screen.getByRole("searchbox",{name:"搜索任务或能力"});
  expect(search).toHaveFocus();
  fireEvent.change(search,{target:{value:"F01"}});
  expect(screen.getByText(/未来预留 · 尚未接入/)).toBeVisible();
  expect(onPage).not.toHaveBeenCalled();
});

it("offers read-only inspection of a receipt without putting the question into its menu label",()=>{
  const read=vi.fn();
  render(<MachineReceiptRowButton label="读取结果" preview="示例问题" selected={false} onOpen={read}/>);
  const button=screen.getByRole("button",{name:"读取结果"});
  expect(button).toHaveAttribute("data-context-command","inspect");
  expect(button).toHaveAttribute("data-context-label","查看任务记录");
  expect(button).toHaveTextContent("列表记录 · 未核对");
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(read).toHaveBeenCalledTimes(1);
});

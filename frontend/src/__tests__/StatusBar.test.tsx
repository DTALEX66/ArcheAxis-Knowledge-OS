import {chooseRadix} from "../test/chooseRadix";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { AaosSelect } from "../design-system/AaosSelect";
import {useState} from "react";
import {createPortal} from "react-dom";
import userEvent from "@testing-library/user-event";
import { StatusBar } from "../components/StatusBar";
import { ThemeProvider } from "../design-system/ThemeProvider";

// Single Stitch window tool group; business navigation remains owned by App.
describe("StatusBar as Stitch window tools", () => {
  it.each([["web","浏览预览"],["available","本机空间"],["checking","连接中"],["unavailable","本机离线"]] as const)(
    "shows the actual %s workspace and keeps secondary tools reachable by keyboard", async (state, label) => {
      const user = userEvent.setup();
      render(<StatusBar activeSpace="workspace" backendState={state} auxiliaryActions={<button>导入</button>}/>);
      const more = screen.getByTitle("更多");
      expect(more).toHaveTextContent(label);
      expect(more.closest("details")).not.toHaveAttribute("open");
      await user.click(more);
      const menu = within(more.closest("details")!);
      for (const name of ["导入","界面与工具设置","收起相关资料","系统与诊断"])
        expect(menu.getByRole("button", { name })).toBeVisible();
      expect(menu.getByRole("status")).toHaveAttribute("data-state", state);
      await user.tab();
      expect(menu.getByRole("button", { name: "导入" })).toHaveFocus();
      await user.keyboard("{Escape}");
      expect(more.closest("details")).not.toHaveAttribute("open");
      expect(more).toHaveFocus();
    }
  );
  it("exposes one command trigger and tools without duplicating global navigation or branding", () => {
    render(<StatusBar activeSpace="library" backendState="available" />);
    const tools = screen.getByRole("group", { name: "搜索与工作空间工具" });
    expect(within(tools).getAllByRole("button", { name: "打开全局命令" })).toHaveLength(1);
    expect(within(tools).getByRole("button", { name: "界面与工具设置" })).toBeInTheDocument();
    expect(screen.queryByRole("banner")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("导航呈现")).not.toBeInTheDocument();
  });

  it("renders connection status with readable text rather than color alone", () => {
    render(<StatusBar activeSpace="workspace" backendState="checking" />);
    const badge = screen.getByRole("status");
    expect(badge).toHaveTextContent("正在检查本地连接…");
    expect(badge).toHaveAttribute("data-state", "checking");
  });

  it("renders a persistent DEV marker only for explicit external development", () => {
    const { rerender } = render(<StatusBar activeSpace="workspace" backendState="available" externalDev />);
    expect(screen.getByRole("status")).toHaveTextContent("本地连接可用 · 开发");
    rerender(<StatusBar activeSpace="workspace" backendState="available" externalDev={false} />);
    expect(screen.getByRole("status")).toHaveTextContent("本地连接可用");
    expect(screen.getByRole("status")).not.toHaveTextContent("开发");
  });

  it("renders unavailable state without exposing an unreachable recovery control", () => {
    render(<StatusBar activeSpace="workspace" backendState="unavailable" />);
    expect(screen.getByRole("status")).toHaveTextContent("本地连接不可用");
    expect(screen.getByRole("status")).toHaveAttribute("data-state", "unavailable");
    expect(screen.getByRole("button", { name: "打开全局命令" })).toHaveAttribute("aria-keyshortcuts", "Control+K");
    expect(screen.queryByRole("button", { name: /重试后端|进入安全模式|恢复备份/ })).not.toBeInTheDocument();
  });

  it("labels immediate non-desktop rendering as browser preview", () => {
    render(<StatusBar activeSpace="workspace" backendState="web" />);
    expect(screen.getByRole("status")).toHaveTextContent("浏览器预览");
    expect(screen.getByRole("status")).toHaveAttribute("data-state", "web");
    expect(screen.queryByText("本地连接可用")).not.toBeInTheDocument();
  });

  it("opens real theme controls in the tools dialog and restores focus after Escape", async () => {
    const preferenceKey = "aaos.ui.theme.v1", previousPreference = localStorage.getItem(preferenceKey);
    localStorage.removeItem(preferenceKey);
    const user = userEvent.setup();
    try {
      render(<ThemeProvider><StatusBar activeSpace="workspace" backendState="web" /></ThemeProvider>);
      const trigger = screen.getByRole("button", { name: "界面与工具设置" });
      await user.click(trigger);
      const dialog = screen.getByRole("dialog", { name: "界面与工具" });
      const picker = within(dialog).getByRole("combobox", { name: "界面主题" });
      for (const id of ["black", "white"] as const) {
        await chooseRadix(picker,id==="black"?"深邃黑":"珍珠白");
        expect(document.documentElement.dataset.aaosTheme).toBe(id);
        expect(localStorage.getItem(preferenceKey)).toBe(id);
      }
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog", { name: "界面与工具" })).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();
    } finally {
      if (previousPreference === null) localStorage.removeItem(preferenceKey);
      else localStorage.setItem(preferenceKey, previousPreference);
      delete document.documentElement.dataset.aaosTheme;
    }
  });

  it("delegates settings navigation to App and closes tools before the destination renders", async () => {
    const user = userEvent.setup(), onPage = vi.fn();
    render(<StatusBar activeSpace="workspace" backendState="web" onPage={onPage} />);
    await user.click(screen.getByRole("button", { name: "界面与工具设置" }));
    await user.click(within(screen.getByRole("dialog", { name: "界面与工具" })).getByRole("button", { name: "打开设置" }));
    expect(onPage).toHaveBeenCalledOnce();
    expect(onPage).toHaveBeenLastCalledWith("19");
    expect(screen.queryByRole("dialog", { name: "界面与工具" })).not.toBeInTheDocument();
  });
});


describe("R459 shared status center keeps one nonblocking owner",()=>{
  it("keeps the actual summary visible, existing tool host mounted, and restores focus on Escape",async()=>{
    const user=userEvent.setup();
    const status={summary:"有未提交内容；本地布局暂不可用；处理记录：2 条",alert:true,urgent:false,hasDraft:true,content:<><p>真实状态摘要</p><button type="button">刷新任务</button><input aria-label="保留的工具状态" /></>};
    render(<StatusBar activeSpace="ai-assets" backendState="unavailable" auxiliaryActions={<button>布局与面板</button>} workspaceStatus={status}/>);
    const trigger=screen.getByTitle("更多");
    const center=trigger.parentElement as HTMLDetailsElement;
    expect(trigger).toHaveTextContent("本机离线");
    expect(trigger).toHaveAccessibleName(/有未提交内容.*本地布局暂不可用/);
    expect(document.querySelectorAll("[data-workspace-status-center]")).toHaveLength(1);
    expect(center.open).toBe(false);
    await user.click(trigger);
    const input=screen.getByLabelText("保留的工具状态");
    await user.type(input,"retained");
    expect(screen.getByRole("button",{name:"刷新任务"})).toBeVisible();
    await user.keyboard("{Escape}");
    expect(center.open).toBe(false);
    expect(trigger).toHaveFocus();
    expect(input.isConnected).toBe(true);
    await user.click(trigger);
    expect(screen.getByLabelText("保留的工具状态")).toBe(input);
    expect(input).toHaveValue("retained");
  });
  it("dismisses on Escape and outside focus from the real portal host without unmounting it",async()=>{
    const user=userEvent.setup();
    function PortalFixture(){
      const [host,setHost]=useState<HTMLDivElement|null>(null);
      return <><button>返回页面</button>
        <StatusBar activeSpace="workspace" backendState="available"
          workspaceStatus={{summary:"就绪",alert:false,urgent:false,hasDraft:false,content:<div ref={setHost}/>}}/>
        {host&&createPortal(<button>刷新活动任务</button>,host)}
      </>;
    }
    render(<PortalFixture/>);
    const trigger=screen.getByText("本机空间").closest("summary")!;
    const center=trigger.closest("details")!;
    await user.click(trigger);
    const inside=screen.getByRole("button",{name:"刷新活动任务"});
    await user.click(inside);
    expect(center.open).toBe(true);
    await user.keyboard("{Escape}");
    expect(center.open).toBe(false);expect(trigger).toHaveFocus();
    await user.click(trigger);await user.click(inside);
    screen.getByRole("button",{name:"返回页面"}).focus();
    expect(center.open).toBe(false);expect(inside.isConnected).toBe(true);
  });
  it("announces a required layout decision without automatically covering the active business, even with legacy autoOpen",async()=>{
    const user=userEvent.setup(),recover=vi.fn();
    const status={summary:"布局需要确认恢复",alert:true,urgent:true,autoOpen:true,hasDraft:false,content:<button onClick={recover}>确认布局恢复</button>};
    const view=render(<><button>当前业务操作</button><StatusBar activeSpace="settings" backendState="available" workspaceStatus={status}/></>);
    const trigger=screen.getByTitle("更多"),center=trigger.parentElement as HTMLDetailsElement;
    const business=screen.getByRole("button",{name:"当前业务操作"});
    expect(trigger).toHaveTextContent("待确认");
    expect(trigger).toHaveAccessibleName(/布局需要确认恢复/);
    expect(center).toHaveAttribute("data-state-attention","urgent");
    expect(screen.getByRole("alert")).toHaveTextContent("布局需要确认恢复");
    expect(center.open).toBe(false);
    expect(document.querySelector("footer.activity-dock")).toBeNull();
    business.focus();
    view.rerender(<><button>当前业务操作</button><StatusBar activeSpace="settings" backendState="available" workspaceStatus={{...status,summary:"再次核对布局",alert:true}}/></>);
    expect(center.open).toBe(false);
    expect(business).toHaveFocus();
    fireEvent.keyDown(window,{key:"j",ctrlKey:true,altKey:true});
    expect(center.open).toBe(true);
    expect(trigger).toHaveFocus();
    await user.click(screen.getByRole("button",{name:"确认布局恢复"}));
    expect(recover).toHaveBeenCalledOnce();
    expect(screen.getByRole("button",{name:"系统与诊断"})).toBeVisible();
    await user.keyboard("{Escape}");
    expect(center.open).toBe(false);
    expect(trigger).toHaveFocus();
    await user.click(trigger);
    expect(center.open).toBe(true);
    await user.click(business);
    expect(center.open).toBe(false);
    expect(business).toHaveFocus();
    view.rerender(<><button>当前业务操作</button><StatusBar activeSpace="workspace" backendState="available" workspaceStatus={{...status,alert:false,urgent:false,autoOpen:false}}/></>);
    view.rerender(<><button>当前业务操作</button><StatusBar activeSpace="workspace" backendState="available" workspaceStatus={status}/></>);
    expect(center.open).toBe(false);
    expect(business).toHaveFocus();
  });
  it("keeps editing focus when toggling the task center from the Tiptap draft",()=>{
    const status={summary:"处理记录：1 条",alert:false,urgent:false,hasDraft:true,content:<button>任务与记录</button>};
    render(<><div aria-label="文档草稿编辑器"><div contentEditable className="tiptap" tabIndex={0}/></div>
      <StatusBar activeSpace="library" backendState="available" workspaceStatus={status}/></>);
    const editor=document.querySelector<HTMLElement>(".tiptap")!;
    editor.focus();
    const center=document.querySelector<HTMLDetailsElement>("[data-workspace-status-center]")!;
    for(const open of [true,false]){
      fireEvent.keyDown(editor,{key:"j",ctrlKey:true,altKey:true});
      expect(center.open).toBe(open);
      expect(editor).toHaveFocus();
    }
  });
  it("uses the existing task shortcut only for the one status center and respects the command palette",async()=>{
    const status={summary:"处理记录：1 条",alert:false,urgent:false,hasDraft:false,content:<button>任务与记录</button>};
    const {rerender}=render(<StatusBar activeSpace="ai-assets" backendState="available" workspaceStatus={status}/>);
    const trigger=screen.getByTitle("更多"),center=trigger.parentElement as HTMLDetailsElement;
    fireEvent.keyDown(window,{key:"j",ctrlKey:true,altKey:true});
    expect(center.open).toBe(true);
    expect(trigger).toHaveFocus();
    rerender(<StatusBar activeSpace="ai-assets" backendState="available" workspaceStatus={status} commandPaletteOpen/>);
    expect(center.open).toBe(false);
    fireEvent.keyDown(window,{key:"j",ctrlKey:true,altKey:true});
    expect(center.open).toBe(false);
    rerender(<StatusBar activeSpace="ai-assets" backendState="available" workspaceStatus={status}/>);
    fireEvent.keyDown(window,{key:"j",ctrlKey:true,altKey:true});
    expect(center.open).toBe(true);
  });
  it("does not collapse the status center when its existing Radix Select opens a portal",async()=>{
    const user=userEvent.setup(),select=vi.fn();
    function Harness(){const [value,setValue]=useState("one");return <StatusBar activeSpace="ai-assets" backendState="available" workspaceStatus={{summary:"处理记录：2 条",alert:false,urgent:false,hasDraft:false,content:<AaosSelect label="最近处理记录" value={value} options={[{value:"one",label:"原件甲"},{value:"two",label:"原件乙"}]} onValueChange={next=>{setValue(next);select(next);}}/>}}/>;}
    render(<Harness/>);
    const trigger=screen.getByTitle("更多");
    await user.click(trigger);
    await chooseRadix(screen.getByRole("combobox",{name:"最近处理记录"}),"原件乙");
    expect(select).toHaveBeenCalledWith("two");
    expect((trigger.parentElement as HTMLDetailsElement).open).toBe(true);
  });
});

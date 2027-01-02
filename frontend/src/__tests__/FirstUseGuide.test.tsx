import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FIRST_USE_GUIDE_STORAGE_KEY, FIRST_USE_STEPS, FirstUseGuide, requestFirstUseGuide } from "../components/FirstUseGuide";
import { UsageGuidePanel } from "../components/UsageGuide";
import { UI_PAGES } from "../presentation/uiPages";

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());
const dialog = () => screen.getByRole("dialog", { name: "首次使用引导" });
function returningUser() { localStorage.setItem(FIRST_USE_GUIDE_STORAGE_KEY, JSON.stringify({ version: 1, shown: true, current: 0, completed: [] })); }

describe("first-use guide UI progress (SIMULATED; no business success qualification)", () => {
  it("waits for readiness/home, opens once, and keeps skip reversible", async () => {
    const onPage = vi.fn(), user = userEvent.setup();
    const view = render(<FirstUseGuide onPage={onPage} enabled={false} autoOpen/>);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    view.rerender(<FirstUseGuide onPage={onPage} enabled autoOpen={false}/>);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    view.rerender(<FirstUseGuide onPage={onPage} enabled autoOpen/>);
    expect(await screen.findByRole("dialog", { name: "首次使用引导" })).toBeInTheDocument();
    expect(screen.getByText("V0.1.1 BETA（内部测试版）")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "暂时跳过，暂停并关闭首次使用引导" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    view.rerender(<FirstUseGuide onPage={onPage} enabled={false}/>); view.rerender(<FirstUseGuide onPage={onPage} enabled/>);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    act(() => requestFirstUseGuide()); expect(dialog()).toBeInTheDocument();
    expect(onPage).not.toHaveBeenCalled(); expect(JSON.parse(localStorage.getItem(FIRST_USE_GUIDE_STORAGE_KEY)!)).toMatchObject({ shown: true, completed: [] });
  });

  it("keeps the guide open when guarded navigation rejects and never infers completion from visiting", async () => {
    const onPage = vi.fn<((page: string) => boolean)>().mockReturnValue(false), user = userEvent.setup();
    render(<FirstUseGuide onPage={onPage}/>);
    await user.click(await screen.findByRole("button", {name:"直接进入工作台"}));
    act(() => requestFirstUseGuide("center"));
    await user.click(await screen.findByText("查看完整10步流程参考"));
    await user.click(screen.getByRole("button", { name: "打开导入导出" }));
    expect(onPage).toHaveBeenCalledWith("16"); expect(dialog()).toBeInTheDocument(); expect(screen.getByRole("status")).toHaveTextContent("当前页面暂未切换");
    onPage.mockReturnValue(true); await user.click(screen.getByRole("button", { name: "打开导入导出" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    act(() => requestFirstUseGuide());
    expect(screen.getByRole("checkbox", { name: "我已核对这一步（手动记录）" })).not.toBeChecked();
    expect(JSON.parse(localStorage.getItem(FIRST_USE_GUIDE_STORAGE_KEY)!)).toMatchObject({ completed: [] });
  });

  it("waits for an existing modal to close before the first automatic prompt", async () => {
    const modal = document.createElement("div"); modal.className = "aaos-dialog-content"; document.body.appendChild(modal);
    render(<FirstUseGuide onPage={vi.fn()}/>); expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    act(() => modal.remove());
    expect(await screen.findByRole("dialog", { name: "首次使用引导" })).toBeInTheDocument();
  });

  it("resumes the selected step and only explicit checks change manual progress", async () => {
    returningUser(); const user = userEvent.setup(), onPage = vi.fn();
    const view = render(<FirstUseGuide onPage={onPage}/>); act(() => requestFirstUseGuide());
    await user.click(screen.getByText("查看完整10步流程参考"));
    await user.click(within(screen.getByRole("navigation", { name: "引导步骤" })).getByRole("button", { name: "审查 AI 经验与授权" }));
    await user.click(screen.getByRole("checkbox"));
    expect(JSON.parse(localStorage.getItem(FIRST_USE_GUIDE_STORAGE_KEY)!)).toMatchObject({ current: 6, completed: ["ai-assets"] });
    await user.click(screen.getByRole("button", { name: "暂时跳过，暂停并关闭首次使用引导" })); view.unmount();
    render(<FirstUseGuide onPage={onPage}/>); expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); act(() => requestFirstUseGuide());
    expect(screen.getByRole("heading", { name: "审查 AI 经验与授权" })).toBeInTheDocument(); expect(screen.getByRole("checkbox")).toBeChecked();
    await user.click(screen.getByRole("checkbox")); expect(JSON.parse(localStorage.getItem(FIRST_USE_GUIDE_STORAGE_KEY)!)).toMatchObject({ completed: [] });
  });

  it("lets the settings entry reopen the guide without a permanent home banner", async () => {
    returningUser(); const user = userEvent.setup();
    render(<><UsageGuidePanel/><FirstUseGuide onPage={vi.fn()} autoOpen={false}/></>);
    await user.click(screen.getByRole("button", { name: "开始或继续首次使用引导" }));
    expect(dialog()).toBeInTheDocument(); expect(FIRST_USE_STEPS.length).toBe(10);
    const routes = FIRST_USE_STEPS.flatMap(step => step.routes.map(route => route.page));
    expect(routes.every(page => UI_PAGES.some(entry => entry.id === page))).toBe(true);
    expect(routes).toEqual(expect.arrayContaining(["16", "03", "05", "02", "06", "11", "12", "13", "14", "19", "22", "17"]));
  });

  it("retains readable progress when local preference storage is unavailable", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    render(<FirstUseGuide onPage={vi.fn()}/>);
    expect(await screen.findByRole("dialog", { name: "首次使用引导" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name:"直接进入工作台"}));
    act(() => requestFirstUseGuide("center"));
    fireEvent.click(screen.getByText("查看完整10步流程参考"));
    fireEvent.click(screen.getByRole("checkbox")); expect(screen.getByRole("checkbox")).toBeChecked();
    expect(screen.getByText(/本机暂不能保存引导偏好/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "暂时跳过，暂停并关闭首次使用引导" })); act(() => requestFirstUseGuide()); expect(screen.getByRole("checkbox")).toBeChecked();
  });

  it("sanitizes invalid UI preferences and does not allow a partial checklist to finish", async () => {
    localStorage.setItem(FIRST_USE_GUIDE_STORAGE_KEY, JSON.stringify({ version: 1, shown: true, current: 999, completed: ["import", "invented", "import"] }));
    render(<FirstUseGuide onPage={vi.fn()}/>); act(() => requestFirstUseGuide());
    expect(screen.getByRole("heading", { name: "发现全部能力与蓝图" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "完成引导" })).toBeDisabled();
    expect(screen.getByText("1 / 9 步已手动记录 · 蓝图可选")).toBeInTheDocument();
    fireEvent.keyDown(dialog(), { key: "Escape" }); await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("explains concrete actions, saved locations, failure next steps and terms for every stage", async () => {
    const onPage = vi.fn(); render(<FirstUseGuide onPage={onPage}/>);
    await screen.findByRole("dialog", { name: "首次使用引导" });
    fireEvent.click(screen.getByRole("button", {name:"直接进入工作台"}));
    act(() => requestFirstUseGuide("center"));
    fireEvent.click(screen.getByText("查看完整10步流程参考"));
    const start=within(screen.getByRole("region",{name:"先完成一次真实保存"}));
    expect(start.getByRole("button",{name:"带我操作：导入、阅读与保存"})).toBeEnabled();
    expect(start.getByText("离线也能用，请自行选择文件并保存；也可在资料库直接新建笔记。")).toBeVisible();
    for (const step of FIRST_USE_STEPS) {
      fireEvent.click(within(screen.getByRole("navigation", { name: "引导步骤" })).getByRole("button", { name: step.label }));
      expect(within(screen.getByRole("list", { name: "现在做什么" })).getAllByRole("listitem")).toHaveLength(2);
      expect(screen.getByText("保存后在哪找")).toBeInTheDocument(); expect(screen.getByText("没有成功怎么办")).toBeInTheDocument();
      const summary = screen.getByText("核对结果与名词说明"); expect(summary.parentElement).not.toHaveAttribute("open");
      fireEvent.click(summary); expect(summary.parentElement?.querySelectorAll("dt")).toHaveLength(2);
      if (step.id === "read") expect(dialog()).toHaveTextContent("点“版本”可只读查看旧版");
      if (step.id === "recovery") {
        expect(dialog()).not.toHaveTextContent(/隔离测试|核对产物|回执|Core|CAS/);
        expect(dialog()).toHaveTextContent("确认它已出现在备份列表中");
        expect(dialog()).toHaveTextContent("先保存或复制未保存的文字");
        expect(dialog()).toHaveTextContent("替换范围与授权影响");
      }
    }
    const skip = screen.getByRole("button", { name: "暂时跳过，暂停并关闭首次使用引导" });
    expect(skip.getAttribute("aria-label")).toContain(skip.textContent); expect(onPage).not.toHaveBeenCalled();
  });
});

it("keeps protected settings behind the navigation decision without completing a step", async () => {
  localStorage.setItem(FIRST_USE_GUIDE_STORAGE_KEY, JSON.stringify({version:1,shown:true,current:5,completed:[]}));
  const user = userEvent.setup();
  const onPage=vi.fn();
  let accept: (()=>void) | undefined;
  let mode: false | "pending" | true = false;
  const onSettingsSection=vi.fn((_section:"models"|"workspace", next:()=>void):false|"pending"|true => {
    if(mode==="pending") accept=next;
    if(mode===true) next();
    return mode;
  });
  render(<FirstUseGuide onPage={onPage} onSettingsSection={onSettingsSection} autoOpen={false} />);
  act(() => requestFirstUseGuide());
  await user.click(within(dialog()).getByRole("button",{name:"打开模型与连接"}));
  expect(dialog()).toBeVisible();
  expect(within(dialog()).getByText(/当前页面暂未切换/)).toBeVisible();
  mode="pending";
  await user.click(within(dialog()).getByRole("button",{name:"打开模型与连接"}));
  expect(onSettingsSection.mock.calls.at(-1)?.[0]).toBe("models");
  expect(dialog()).toBeVisible();
  act(() => accept?.());
  expect(screen.queryByRole("dialog",{name:"首次使用引导"})).not.toBeInTheDocument();
  act(() => requestFirstUseGuide());
  await user.click(within(dialog()).getByRole("button",{name:"重开、导出与恢复"}));
  mode=true;
  await user.click(within(dialog()).getByRole("button",{name:"打开数据与备份"}));
  expect(onSettingsSection.mock.calls.at(-1)?.[0]).toBe("workspace");
  expect(screen.queryByRole("dialog",{name:"首次使用引导"})).not.toBeInTheDocument();
  expect(onPage).not.toHaveBeenCalled();
  expect(JSON.parse(localStorage.getItem(FIRST_USE_GUIDE_STORAGE_KEY)!).completed).toEqual([]);
});


it("keeps the guide start visible and leaves the complete reference collapsed",async()=>{
  render(<UsageGuidePanel/>);
  const user=userEvent.setup();
  const reference=screen.getByText("查看完整引导步骤",{selector:"summary"});
  const details=reference.closest("details");
  const start=screen.getByRole("button",{name:"开始或继续首次使用引导"});
  expect(start).toBeVisible();
  expect(details).not.toHaveAttribute("open");
  await user.click(reference);
  expect(details).toHaveAttribute("open");
  expect(within(details!).getAllByRole("listitem")).toHaveLength(FIRST_USE_STEPS.length);
  await user.click(reference);
  expect(details).not.toHaveAttribute("open");
  expect(reference).toHaveFocus();
});

it("makes independent study and storage explicit without advancing the checklist on navigation", async () => {
  localStorage.setItem(FIRST_USE_GUIDE_STORAGE_KEY,JSON.stringify({version:1,shown:true,current:4,completed:[]}));
  const user=userEvent.setup(),onPage=vi.fn().mockReturnValue(true);
  render(<FirstUseGuide onPage={onPage} autoOpen={false}/>);
  act(()=>requestFirstUseGuide());
  expect(within(dialog()).getByText("资料、笔记、经验与灵感可独立保存；学习路径可选。")).toBeVisible();
  expect(within(dialog()).getByText("按需阅读知识、选课程、练习或讲解。")).toBeVisible();
  await user.click(within(dialog()).getByText("核对结果与名词说明",{selector:"summary"}));
  expect(within(dialog()).getByText("已接纳且仍有效的知识可直接练习，无需课程或 AI。展示过内容不等于掌握。")).toBeVisible();
  expect(within(dialog()).getByRole("checkbox")).not.toBeChecked();
  await user.click(within(dialog()).getByRole("button",{name:"打开学习库"}));
  expect(onPage).toHaveBeenCalledWith("06");
  expect(screen.queryByRole("dialog",{name:"首次使用引导"})).toBeNull();
  expect(JSON.parse(localStorage.getItem(FIRST_USE_GUIDE_STORAGE_KEY)!)).toMatchObject({current:4,completed:[]});
});

it("finishes required steps without visiting or marking the optional capability blueprint, and retains explicit route",async()=>{
 const completed=FIRST_USE_STEPS.filter(step=>step.id!=="discover").map(step=>step.id);
 localStorage.setItem(FIRST_USE_GUIDE_STORAGE_KEY,JSON.stringify({version:1,shown:true,current:8,completed}));
 const onPage=vi.fn();
 render(<FirstUseGuide onPage={onPage} autoOpen={false}/>);act(()=>requestFirstUseGuide());
 expect(screen.getByText("9 / 9 步已手动记录 · 蓝图可选")).toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:"完成引导"}));
 expect(screen.queryByRole("dialog")).toBeNull();
 expect(JSON.parse(localStorage.getItem(FIRST_USE_GUIDE_STORAGE_KEY)!).completed).toEqual(completed);
 act(()=>requestFirstUseGuide());
 fireEvent.click(screen.getByRole("button",{name:"查看可选参考"}));
 expect(screen.getByText("可选参考",{selector:".first-use-guide-eyebrow"})).toBeVisible();
 expect(screen.getByRole("checkbox")).not.toBeChecked();
 fireEvent.click(screen.getByRole("button",{name:"打开完整能力目录"}));
 expect(onPage).toHaveBeenCalledWith("17");
 expect(JSON.parse(localStorage.getItem(FIRST_USE_GUIDE_STORAGE_KEY)!).completed).toEqual(completed);
});

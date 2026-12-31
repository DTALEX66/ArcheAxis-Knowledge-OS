import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { businessPositionFor } from "../api/generated/capability-placement";
import { FUTURE_SLOTS } from "../api/generated/future-slot-projection";
import { FirstUseGuide, FIRST_USE_STEPS, requestFirstUseGuide } from "../components/FirstUseGuide";
import { guideDirectory, searchGuideDetails } from "../presentation/guideDirectory";
import { emptyProgress, FIRST_USE_GUIDE_STORAGE_KEY, readProgress, recordTopic } from "../presentation/guideProgress";
import { reportGuideReceipt } from "../presentation/guideReceipts";
import { GUIDE_AREAS, GUIDE_TASKS, guidePath, guideTask } from "../presentation/guideTasks";
import { UI_PAGES } from "../presentation/uiPages";

const preference = () => JSON.parse(localStorage.getItem(FIRST_USE_GUIDE_STORAGE_KEY)!);
const search = (text: string) => fireEvent.change(screen.getByRole("searchbox", { name:"搜索任务或能力" }), { target:{ value:text } });
const click = (name: string) => fireEvent.click(screen.getByRole("button",{name}));
const open = () => act(()=>requestFirstUseGuide("center"));

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup();localStorage.clear();vi.restoreAllMocks(); });

describe("the common help index", () => {
  it("covers all approved pages, with every original ID remaining searchable under its actual host", () => {
    expect([...new Set(GUIDE_TASKS.map(item=>item.area))]).toEqual(GUIDE_AREAS);
    expect(new Set(GUIDE_TASKS.map(item=>item.id)).size).toBe(GUIDE_TASKS.length);
    expect(new Set(GUIDE_TASKS.map(item=>item.page))).toEqual(new Set([...UI_PAGES.map(p=>p.id),"GLOBAL-COLLAB"]));
    expect(GUIDE_TASKS.filter(task=>task.page==="23")).toHaveLength(3);
    for (const task of GUIDE_TASKS) {
      expect(task.targets.length).toBeGreaterThan(0);
      expect([guidePath(task), task.reason,task.action,task.retry,task.result].every(value=>typeof value === "string" && value.trim().length>0)).toBe(true);
    }
    expect(guideDirectory).toHaveLength(535);
    expect(new Set(guideDirectory.map(item=>item.id)).size).toEqual(535);
    const future = guideDirectory.filter(row=>row.future);
    expect(future).toHaveLength(26);
    expect(new Set(future.map(item=>item.id))).toEqual(new Set(FUTURE_SLOTS.map(item=>item.id)));
    for(const row of guideDirectory) {
      expect(searchGuideDetails(row.id.toLowerCase())).toEqual([row]);
      expect(row.position).toEqual(businessPositionFor(row.id));
      expect(row.topic).toBeDefined();
      expect(row.position!.page).toBe(row.topic!.page==="GLOBAL-COLLAB" ? "GLOBAL-COLLAB" : "P"+row.topic!.page);
      expect(row.position!.permission && row.position!.fallback && row.position!.status).toBeTruthy();
      if (row.future) expect(row.future.landing_page).toBe(row.position!.page);
    }
  });
  it("offers exactly the three optional entry paths and retains personal data on direct entry", async () => {
    const onPage=vi.fn(),onVisit=vi.fn();
    localStorage.setItem("personal-note","retained");
    render(<FirstUseGuide page="01" onPage={onPage} onVisit={onVisit}/>);
    const start=await screen.findByRole("region",{name:"快速开始"});
    expect(within(start).getAllByRole("button").map(b=>b.getAttribute("aria-label")))
      .toEqual(["带我体验","导入自己的资料","直接进入工作台"]);
    click("直接进入工作台");
    expect(onPage).not.toHaveBeenCalled();expect(onVisit).not.toHaveBeenCalled();
    expect(localStorage.getItem("personal-note")).toBe("retained");
    expect(preference()).toEqual({...emptyProgress(),shown:true});
  });
  it("F1 selects the active page, previews search without ticking it and never executes a future extension",()=>{
    const onPage=vi.fn();
    render(<FirstUseGuide page="05" autoOpen={false} onPage={onPage}/>);
    fireEvent.keyDown(window,{key:"F1"});
    expect(screen.getByRole("heading",{name:guideTask("question")!.title})).toBeVisible();
    search("F01");
    expect(screen.getByText(/未来预留 · 尚未接入/)).toBeVisible();
    expect(screen.queryByRole("button",{name:/控件|操作位置|记录已操作/})).toBeNull();
    search("not-a-known-topic");
    expect(screen.getByText("没有匹配的引导")).toBeVisible();
    expect(screen.queryByRole("button",{name:"提示本页控件"})).toBeNull();
    expect(preference().seen).toEqual([]);expect(onPage).not.toHaveBeenCalled();
  });
  it("distinguishes seen, manual and skipped. Reset clears only the guide after confirmation",()=>{
    localStorage.setItem("personal-note","keep");
    localStorage.setItem("archeaxis.first-use-guide.practice.v1","keep-sample");
    render(<FirstUseGuide autoOpen={false} onPage={vi.fn()}/>);open();
    search("授权材料问答");fireEvent.click(screen.getByRole("button",{name:"授权材料问答"}));
    expect(preference()).toMatchObject({topic:"ask",seen:["ask"],manual:[],skipped:[]});
    click("跳过此主题");expect(preference()).toMatchObject({manual:[],skipped:["ask"]});
    click("手动记录已操作");expect(preference()).toMatchObject({manual:["ask"],skipped:[]});
    expect(screen.getByText(/不会确认业务成功/)).toBeVisible();
    act(()=>reportGuideReceipt({kind:"ask",status:"failed"}));
    expect(screen.getByText(/提问失败/)).toBeVisible();
    expect(preference().completed).toEqual([]);
    click("重置引导进度");click("取消");expect(preference().manual).toEqual(["ask"]);
    click("重置引导进度");click("确认重置");
    expect(preference()).toEqual({...emptyProgress(),shown:true});
    expect(localStorage.getItem("personal-note")).toBe("keep");
    expect(localStorage.getItem("archeaxis.first-use-guide.practice.v1")).toBe("keep-sample");
  });
  it("preserves manual choices across launches and never persists a business observation",()=>{
    const view=render(<FirstUseGuide page="03" autoOpen={false} onPage={vi.fn()}/>);open();
    search("写笔记、保存与找回");click("手动记录已操作");
    const before=localStorage.getItem(FIRST_USE_GUIDE_STORAGE_KEY);
    act(()=>reportGuideReceipt({kind:"write",version:3}));
    expect(screen.getByText(/已确认正文保存至第 3 版/)).toBeVisible();
    expect(localStorage.getItem(FIRST_USE_GUIDE_STORAGE_KEY)).toBe(before);
    view.unmount();render(<FirstUseGuide page="03" onPage={vi.fn()}/>);open();
    expect(screen.getByRole("button",{name:"取消手动记录"})).toBeVisible();
    expect(screen.queryByText(/已确认正文保存/)).toBeNull();
  });
  it("cancels pending practice visits without losing draft protection",async()=>{
    let allowed:(()=>boolean)|undefined, start:(()=>void)|undefined;
    const onVisit=vi.fn((_page:string,accepted:()=>void,valid:()=>boolean)=>{start=accepted;allowed=valid;return "pending" as const;});
    render(<FirstUseGuide onPage={vi.fn()} onVisit={onVisit}/>);
    click("带我体验");
    expect(onVisit.mock.calls[0][0]).toBe("03");expect(allowed?.()).toBe(true);
    click("暂时跳过，暂停并关闭首次使用引导");
    await waitFor(()=>expect(allowed?.()).toBe(false));act(()=>start?.());
    expect(preference().practice).toBeUndefined();
  });
  it("keeps old task names discoverable while routing to current pages",()=>{
    expect(searchGuideDetails("教学需求").map(r=>r.id)).toContain("UI-08");
    expect(searchGuideDetails("表达方案审阅").map(r=>r.id)).toContain("UI-09");
    expect(searchGuideDetails("交付登记与版本").map(r=>r.id)).toContain("UI-10");
    expect(searchGuideDetails("学术数据库检索与专用连接器").find(r=>r.id==="F01")?.future?.id).toBe("F01");
  });
  it("sanitizes untrusted resume pointers, and browsing alone does not revoke a skip",()=>{
    const p=recordTopic(recordTopic(emptyProgress(),"practice","skipped"),"practice","seen");
    expect(p.skipped).toEqual(["practice"]);
    localStorage.setItem(FIRST_USE_GUIDE_STORAGE_KEY,JSON.stringify({...p,seen:["practice","unknown"],topic:"unknown",
      resume:"tour",tour:99,practice:"unrelated",manual:["other"],completed:["unknown","model"]}));
    expect(readProgress(FIRST_USE_STEPS)).toMatchObject({topic:undefined,tour:undefined,resume:undefined,
      practice:undefined,manual:[],seen:["practice"],completed:["model"]});
  });
});

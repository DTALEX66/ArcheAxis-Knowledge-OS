import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, resolve } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CAPABILITY_CATALOG } from "../api/generated/capability-catalog";
import { CAPABILITY_PLACEMENT_SOURCE, businessPositionFor, capabilityPlacementFor } from "../api/generated/capability-placement";
import { FUTURE_SLOT_SOURCE, FUTURE_SLOTS, futureSlotFor } from "../api/generated/future-slot-projection";
import { canNavigateToCapability } from "../presentation/navigation";
import { UI_PAGES } from "../presentation/uiPages";
import { authoredTasks, CapabilityTaskIndex, capabilityTasks, countFutureMatches } from "../spaces/CapabilityTaskIndex";
import { futureTitles, futurePlanningScope } from "../spaces/futurePlanningPresentation";
import { CanonicalCapabilitiesSpace } from "../spaces/CanonicalCapabilitiesSpace";

const bridge=vi.hoisted(()=>vi.fn());
vi.mock("../api/core",()=>({coreCommand:bridge}));
beforeEach(()=>{bridge.mockReset();});

const root=basename(process.cwd())==="frontend"?resolve(".."):process.cwd();
const fields=["navigationPrimary","navigationSecondary","landingPage","displayContext","prerequisites",
  "recommendedDisplayState","ifUnavailable","evidenceBoundary"] as const;
it("projects all535 exact published placements, without changing IDs, historic directions or family qualifications",()=>{
  const raw=readFileSync(resolve(root,CAPABILITY_PLACEMENT_SOURCE.path));
  expect(createHash("sha256").update(raw).digest("hex")).toBe(CAPABILITY_PLACEMENT_SOURCE.sha256);
  const authority=JSON.parse(raw.toString("utf8")).entries as
    (Record<typeof fields[number],string>&{id:string;actualLeafExecutionQualified:boolean;entryState:string;source:string;originalIndexArea:string;originalIndexStep:string;originalRelatedPage:string})[];
  const rows=capabilityTasks.flatMap(g=>g.rows);
  const indexed=new Map(rows.map(row=>[row.id,row] as const));
  const sourceRows=new Map(authoredTasks.flatMap(g=>g.rows.map(row=>[row.id,{source:row.source,area:g.area,step:g.step,page:"P"+g.relatedPage,state:row.state||"SOURCE_REGISTERED"}] as const)));
  expect(authority).toHaveLength(535);
  expect(new Set(authority.map(x=>x.id)).size).toBe(535);
  expect(rows.map(x=>x.id).sort()).toEqual(authority.map(x=>x.id).sort());
  const pages=new Set(UI_PAGES.map(p=>"P"+p.id));
  for(const item of authority){
    expect(capabilityPlacementFor(item.id)).toEqual(Object.fromEntries(fields.map(field=>[field,item[field]])));
    for(const alias of ["navigationPrimary","navigationSecondary","displayContext","landingPage"] as const) expect(indexed.get(item.id)?.search).toContain(item[alias].toLowerCase());
    expect(item.actualLeafExecutionQualified).toBe(false);
    const current=businessPositionFor(item.id)!;
    expect(pages.has(current.page)||current.page==="GLOBAL-COLLAB").toBe(true);
    expect([current.businessOwner,current.secondary,current.host,current.version,current.permission,current.fallback].every(v=>v.trim())).toBe(true);
    expect(sourceRows.get(item.id)).toEqual({source:item.source,area:item.originalIndexArea,step:item.originalIndexStep,page:item.originalRelatedPage,state:item.entryState});
    expect(pages.has(item.landingPage)||item.landingPage==="GLOBAL-COLLAB").toBe(true);
  }
  expect(capabilityPlacementFor("unknown-id")).toBeUndefined();
  expect(capabilityPlacementFor("__proto__")).toBeUndefined();
  expect(rows.filter(r=>r.state==="PARTIAL")).toHaveLength(104);
  expect(rows.filter(r=>r.state==="NOT_EXECUTED")).toHaveLength(81);
  expect(CAPABILITY_CATALOG.entries.filter(r=>!canNavigateToCapability(r))).toHaveLength(6);
});

it("opens the exact placement in the existing compact row without probing the core, and uses its real settings section",async()=>{
  const user=userEvent.setup(),settings=vi.fn(),open=vi.fn(),detail=vi.fn();
  const {container}=render(<CapabilityTaskIndex query="CAP-0120#7" onDetails={detail} onOpenPage={open} onSettingsSection={settings}/>);
  const row=container.querySelector<HTMLElement>('[data-task-id="CAP-0120#7"]')!;
  expect(row).toBeVisible();
  const disclosure=row.querySelector("details.org-entry-placement")!;
  expect(disclosure).not.toHaveAttribute("open");
  expect(within(row).queryByText("前往关联设置 · 通用与外观")).toBeNull();
  await user.click(within(row).getByText("位置与使用条件"));
  expect(disclosure).toHaveAttribute("open");
  expect(disclosure).toHaveTextContent("设置 / 通用与外观");
  expect(disclosure).toHaveTextContent("所属能力声明：核心实现 · 细项运行未独立验证");
  expect(disclosure).toHaveTextContent("不代表本项已接入、已授权或已独立通过运行验收");
  expect(within(row).getByRole("button",{name:"查看所属能力"})).toBeVisible();
  await user.click(screen.getByRole("button",{name:"相关页面 · 通用与外观"}));
  expect(settings.mock.calls).toEqual([["general"]]);
  expect(open).not.toHaveBeenCalled();expect(detail).not.toHaveBeenCalled();expect(bridge).not.toHaveBeenCalled();
});

it.each(["UI-01","UI-04","UI-21","UI-16","UI-06","UI-07","UI-10","UI-05","UI-13","UI-14","UI-22","UI-15"])("keeps one exact page route for an isolated %s row and its group",async(id)=>{
  const open=vi.fn(),user=userEvent.setup();
  const {container}=render(<CapabilityTaskIndex query={id} onDetails={vi.fn()} onOpenPage={open}/>);
  const row=container.querySelector<HTMLElement>(`[data-task-id="${id}"]`)!;
  expect(row).toBeVisible();
  const route=screen.getByRole("button",{name:/^相关页面 · /});
  expect(within(row).queryByRole("button",{name:/^打开/})).toBeNull();
  await user.click(route);expect(open).toHaveBeenCalledTimes(1);expect(open).toHaveBeenCalledWith(id.slice(3));
  expect(bridge).not.toHaveBeenCalled();
});
it("never navigates to the historical group destination when a row now belongs to history",async()=>{
  const open=vi.fn(),user=userEvent.setup();
  const {container}=render(<CapabilityTaskIndex query="CAP-0010#8" onDetails={vi.fn()} onOpenPage={open}/>);
  const row=container.querySelector<HTMLElement>('[data-task-id="CAP-0010#8"]')!;
  await user.click(within(row).getByText("位置与使用条件"));
  expect(row).toHaveTextContent("资料库 / 阅读与校对 / 版本与历史");
  await user.click(screen.getByRole("button",{name:"相关页面 · 版本、来源与历史"}));
  expect(open.mock.calls).toEqual([["20"]]);
  expect(screen.queryByRole("button",{name:"相关页面 · 导入导出与互通"})).toBeNull();
  expect(bridge).not.toHaveBeenCalled();
});

it("keeps historical direction labels, global collaboration read-only and no duplicate executable shortcut",async()=>{
  const user=userEvent.setup(),open=vi.fn();
  for(const [id,state,text] of [
    ["obsidian/incremental_sync","PARTIAL","历史有部分证据 · 当前未复验"],
    ["notion/incremental_sync","NOT_EXECUTED","历史未执行 · 当前未验证"],
    ["CAP-0120#8",undefined,"当前协作仅本机固定引用只读"],
  ] as const){
    const {container}=render(<CapabilityTaskIndex query={id} onDetails={vi.fn()} onOpenPage={open}/>);
    const row=container.querySelector<HTMLElement>(`[data-task-id="${id}"]`)!;
    if(state)expect(row).toHaveAttribute("data-direction-state",state);
    await user.click(within(row).getByText("位置与使用条件"));
    expect(row.querySelector(".org-entry-placement")).toHaveTextContent(text);
    expect(within(row).queryByRole("button",{name:/前往关联/})).toBeNull();
    cleanup();
  }
  expect(open).not.toHaveBeenCalled();expect(bridge).not.toHaveBeenCalled();
});

it.each([
  ["CAP-0070","07","查看现有课程与互动课件"],
  ["CAP-0100","16","打开现有导入导出与互通"],
  ["CAP-0130","22","查看现有任务与记录"],
  ["CAP-0160","21","打开现有二维画布与表达"],
] as const)("opens a narrower existing work surface for %s without granting the future capability",async(id,page,label)=>{
  const user=userEvent.setup(),open=vi.fn(),navigate=vi.fn();
  render(<CanonicalCapabilitiesSpace onNavigate={navigate} onOpenPage={open} selectedCapabilityId={id}/>);
  const article=screen.getByRole("article",{name:"能力详情"});
  const actual=within(article).getByText("当前执行入口尚未提供");
  expect(actual).toBeVisible();expect(actual.closest("button")).toBeNull();
  expect(within(article).getByText("仅规划 · 未接入")).toBeVisible();
  expect(within(article).getByText(label)).not.toBeVisible();
  await user.click(within(article).getByText("现有相关工作面（不是本能力执行入口）"));
  await user.click(within(article).getByRole("button",{name:label}));
  expect(open.mock.calls).toEqual([[page]]);
  expect(actual).toBeVisible();expect(actual.closest("button")).toBeNull();expect(navigate).not.toHaveBeenCalled();expect(bridge).not.toHaveBeenCalled();
});

it("does not invent a memory-palace destination and keeps the existing explicitly scoped model shortcut",async()=>{
  const user=userEvent.setup(),open=vi.fn(),settings=vi.fn();
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} onOpenPage={open} selectedCapabilityId="CAP-0080"/>);
  let article=screen.getByRole("article",{name:"能力详情"});
  expect(within(article).queryByText("现有相关工作面（不是本能力执行入口）")).toBeNull();
  expect(within(article).queryByRole("button",{name:"当前执行入口尚未提供"})).toBeNull();
  cleanup();
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} onOpenPage={open} onSettingsSection={settings} selectedCapabilityId="CAP-0150"/>);
  article=screen.getByRole("article",{name:"能力详情"});
  expect(within(article).queryByRole("button",{name:"当前执行入口尚未提供"})).toBeNull();
  await user.click(within(article).getByRole("button",{name:"查看现有模型配置"}));
  expect(settings.mock.calls).toEqual([["models"]]);
  expect(open).not.toHaveBeenCalled();expect(bridge).not.toHaveBeenCalled();
});


it("binds all 26 planned positions to their authority without enabling future execution",()=>{
  const raw=readFileSync(resolve(root,FUTURE_SLOT_SOURCE.path));
  expect(createHash("sha256").update(raw).digest("hex")).toBe(FUTURE_SLOT_SOURCE.sha256);
  const declared=JSON.parse(raw.toString("utf8")).items;
  expect(FUTURE_SLOTS).toHaveLength(26);
  const ids=capabilityTasks.flatMap(group=>group.rows).filter(row=>row.source==="未来扩展").map(row=>row.id).sort();
  expect(FUTURE_SLOTS.map(row=>row.id).sort()).toEqual(ids);
  for (const item of declared){
    expect(futureSlotFor(item.id)).toEqual({
      id:item.id, landing_page:item.landing_page, display_context:item.display_context,
      container:item.container, object_context:item.object_context, slot:item.slot,
    });
    expect(futurePlanningScope(item.id)).toBe(item.label);
    expect(capabilityTasks.flatMap(group=>group.rows).find(row=>row.id===item.id)?.label).toBe(futureTitles[item.id as keyof typeof futureTitles]);
    expect(item.current_state).toBe("PLANNED_NOT_INTEGRATED");
    expect(item.ui_action_allowed).toBe(false);
  }
  expect(futureSlotFor("__proto__")).toBeUndefined();
});

it("finds a future item directly in the existing future tab and reveals its planned location without executing",async()=>{
  const user=userEvent.setup(), open=vi.fn();
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} onOpenPage={open}/>);
  await user.click(screen.getByRole("button",{name:"未来规划"}));
  expect(screen.getByText("26 条未来扩展 · 完整接入待实现")).toBeVisible();
  await user.type(screen.getByLabelText("查找能力"),"F14");
  const row=document.querySelector<HTMLElement>('[data-task-id="F14"]')!;
  expect(row).toBeVisible();
  await user.click(within(row).getByText("位置与使用条件"));
  expect(within(row).getByText("计划承载位置")).toBeVisible();
  expect(within(row).getByText("规划范围")).toBeVisible();
  expect(within(row).getByText(futurePlanningScope("F14"))).toBeVisible();
  expect(row).toHaveTextContent(futureSlotFor("F14")!.container);
  expect(row).toHaveTextContent("计划位置已确定，接入、授权和运行验收完成后才提供操作入口");
  expect(within(row).queryByRole("button",{name:/执行|启用|安装|授权/})).toBeNull();
  expect(open).not.toHaveBeenCalled();expect(bridge).not.toHaveBeenCalled();
});


it("distinguishes F09's historically verified limited calculation from the still planned complete simulator",async()=>{
  const user=userEvent.setup();
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} onOpenPage={vi.fn()}/>);
  await user.click(screen.getByRole("button",{name:"未来规划"}));
  await user.type(screen.getByLabelText("查找能力"),"F09");
  const row=document.querySelector<HTMLElement>('[data-task-id="F09"]')!;
  expect(row).toHaveTextContent("历史合成单摆计算已有限验证");
  expect(row).toHaveTextContent("研究页中的同版操作闭环尚未验证");
  expect(within(row).queryByRole("button",{name:/运行实验|执行仿真|安装/})).toBeNull();
  expect(bridge).not.toHaveBeenCalled();
});


it("opens UI-19 at its exact declared general settings section instead of its catalog group backup or prior subsection",async()=>{
  const user=userEvent.setup(),open=vi.fn(),settings=vi.fn();
  const {container}=render(<CapabilityTaskIndex query="UI-19" onOpenPage={open} onDetails={vi.fn()} onSettingsSection={settings}/>);
  const row=container.querySelector<HTMLElement>('[data-task-id="UI-19"]')!;
  expect(row).toBeVisible();
  await user.click(within(row).getByText("位置与使用条件"));
  expect(row.querySelector("details.org-entry-placement")).toHaveTextContent("设置 / 通用与外观");
  expect(within(row).queryAllByRole("button")).toHaveLength(0);
  await user.click(screen.getByRole("button",{name:"相关页面 · 通用与外观"}));
  expect(settings.mock.calls).toEqual([["general"]]);
  expect(open).not.toHaveBeenCalled();
  expect(screen.queryByRole("button",{name:"相关页面 · 数据与备份"})).toBeNull();
  expect(bridge).not.toHaveBeenCalled();
});

it("shows the learner-facing P07 display label but preserves exact historical index and both search aliases",async()=>{
  const expected=["CAP-0060#1","CAP-0060#2","CAP-0060#3","CAP-0060#5","CAP-0060#6","BLUE-3","UI-08","UI-09"].sort();
  for(const term of ["备课与课程生成","学习素材与课程内容"]){
    const user=userEvent.setup();
    const ui=render(<CapabilityTaskIndex query={term} onDetails={vi.fn()}/>);
    const found:string[]=[];
    for (const details of ui.container.querySelectorAll<HTMLDetailsElement>(".org-step")){
      if(!details.open) await user.click(details.querySelector("summary")!);
      do {
        found.push(...Array.from(details.querySelectorAll<HTMLElement>(".org-entry[data-task-id]")).map(x=>x.dataset.taskId!));
        const next=within(details).queryByRole("button",{name:"下一页"});
        if(!next || next.hasAttribute("disabled")) break;
        await user.click(next);
      } while(found.length<=expected.length);
    }
    expect(found.sort()).toEqual(expected);
    expect(bridge).not.toHaveBeenCalled();
    ui.unmount();
  }
});

// Discover by the published user-facing placement, not only by the internal ID.
// Legacy search words still reach the current business group.
it.each([
  ["UI-04","学习库 双链与图谱","全部","04"],
  ["CAP-0120#7","通用与外观 浅色","全部","19"],
  ["F20","扩展与插件 应用接口适配","未来规划","15"],
  ["F23","扩展与插件 MCP 工具接入与授权","未来规划","15"],
] as const)("discovers the registered placement of %s through real site search",async(id,query,filter,target)=>{
  const user=userEvent.setup(),open=vi.fn(),settings=vi.fn(),navigate=vi.fn();
  const historical=capabilityTasks.find(g=>g.rows.some(row=>row.id===id))!;
  const {container}=render(<CanonicalCapabilitiesSpace onNavigate={navigate} onOpenPage={open} onSettingsSection={settings}/>);
  await user.click(screen.getByRole("button",{name:filter}));
  await user.type(screen.getByLabelText("查找能力"),query);
  const area=screen.getByRole("button",{name:new RegExp("^"+historical.area+" · [0-9]+$")});
  await user.click(area);
  const step=Array.from(container.querySelectorAll<HTMLDetailsElement>("details.org-step")).find(x=>x.querySelector(":scope > summary")?.textContent?.startsWith(historical.displayStep+" · "));
  expect(step).toBeDefined();
  if(!step!.open)await user.click(step!.querySelector(":scope > summary")!);
  let row=step!.querySelector<HTMLElement>('[data-task-id="'+id+'"]');
  while(!row){
    const next=within(step!).queryByRole("button",{name:"下一页"});
    if(!next||next.hasAttribute("disabled"))break;
    await user.click(next);row=step!.querySelector<HTMLElement>('[data-task-id="'+id+'"]');
  }
  expect(row).toBeVisible();
  await user.click(within(row!).getByText("位置与使用条件"));
  const disclosure=row!.querySelector("details.org-entry-placement")!;
  const placement=capabilityPlacementFor(id)!;
  const position=businessPositionFor(id)!;
  expect(disclosure).toHaveTextContent(position.businessOwner+" / "+position.secondary+" / "+position.host);
  expect(disclosure).toHaveTextContent(placement.displayContext);
  if(target==="19"){
    await user.click(within(step!).getByRole("button",{name:"相关页面 · 通用与外观"}));
    expect(settings.mock.calls).toEqual([["general"]]);expect(open).not.toHaveBeenCalled();
  }else{
    if(filter==="未来规划"){
      expect(disclosure).toHaveTextContent("计划位置已确定，接入、授权和运行验收完成后才提供操作入口");
      expect(row).toHaveTextContent("设置 / 扩展与插件 / "+position.host);
      expect(within(row!).queryByRole("button",{name:/执行|启用|安装|授权/})).toBeNull();
    }
    await user.click(within(step!).getByRole("button",{name:/^相关页面 · /}));
    expect(open.mock.calls).toEqual([[target]]);expect(settings).not.toHaveBeenCalled();
  }
  expect(navigate).not.toHaveBeenCalled();expect(bridge).not.toHaveBeenCalled();
});

it("treats a registered ID token as a row selector instead of a prefix or another row's placement reference",()=>{
  const open=vi.fn();
  const view=render(<CapabilityTaskIndex query="CAP-0050#1 项目记忆" onOpenPage={open} onDetails={vi.fn()}/>);
  const matched=()=>Array.from(view.container.querySelectorAll<HTMLElement>(".org-entry[data-task-id]")).map(row=>row.dataset.taskId);
  expect(matched()).toEqual(["CAP-0050#1"]);
  view.rerender(<CapabilityTaskIndex query="CAP-0050#1 CAP-0050#11 项目记忆" onOpenPage={open} onDetails={vi.fn()}/>);
  expect(matched().sort()).toEqual(["CAP-0050#1","CAP-0050#11"]);
  expect(countFutureMatches("F20 F23")).toBe(2);
  expect(countFutureMatches("F20 扩展与插件")).toBe(1);
  expect(countFutureMatches("UI-04 双链与图谱")).toBe(0);
  expect(open).not.toHaveBeenCalled();expect(bridge).not.toHaveBeenCalled();
});

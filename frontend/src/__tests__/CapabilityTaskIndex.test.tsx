import {currentSettingsLabel} from "../presentation/settingsLabels";
import {chooseRadix} from "../test/chooseRadix";
import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { UI_CAPABILITY_INTENT } from "../presentation/uiCapabilityIntent";
import { resolveNavigationHash } from "../presentation/navigation";
import { UI_PAGES } from "../presentation/uiPages";
import { capabilityTasks } from "../spaces/CapabilityTaskIndex";
import { businessPositionFor, capabilityPlacementFor } from "../api/generated/capability-placement";
import { platformHistory } from "../spaces/capabilityTaskGroups";
import { CanonicalCapabilitiesSpace } from "../spaces/CanonicalCapabilitiesSpace";
import { scopedReadiness } from "../test/fixtures/readiness";

const core = vi.hoisted(() => vi.fn());
vi.mock("../api/core", () => ({ coreCommand: core }));
beforeEach(() => { core.mockReset().mockImplementation(async (_op,p) => scopedReadiness(p.body)); });

it("covers every authored identity, page and directional result without translating them into execution grants", () => {
  const rows = capabilityTasks.flatMap(group => group.rows);
  expect(rows).toHaveLength(535);
  for (const {id, source} of rows) {
    const kind = source === "兼容方向" ? "direction" : "entry";
    expect(resolveNavigationHash("#" + kind + "=" + encodeURIComponent(id))).toEqual({
      spaceId:"settings", capabilityId:null, pageId:"17", taskId:id, view:"index",
    });
  }
  for (const hash of ["#entry=%X","#direction=F14","#entry=markdown%2Fimport","#entry=CAP-0050%230","#entry=F14&run=true","#view=run"]) {
    expect(resolveNavigationHash(hash)).toBeNull();
  }
  expect(resolveNavigationHash("#view=models")).toMatchObject({pageId:"19",view:"models"});
  expect(resolveNavigationHash("#view=index")).toMatchObject({pageId:"17",view:"index"});
  expect(new Set(rows.map(row => row.id)).size).toBe(535);
  expect(new Set(capabilityTasks.map(group => group.area)).size).toBe(7);
  for (const group of capabilityTasks) for(const row of group.rows){
    const position=businessPositionFor(row.id)!;
    expect(group.area).toBe(position.businessOwner);
    expect(group.step).toBe(position.secondary);
    expect(Object.values(position).every(value=>value.trim().length>0)).toBe(true);
    if (group.area==="协作") expect(position.page).toBe("GLOBAL-COLLAB");
    if (row.source==="兼容方向") expect(position.page).toBe("P16");
  }
  const aiIds = capabilityTasks.filter(group=>group.area==="AI库").flatMap(group=>group.rows.map(row=>row.id));
  expect(aiIds).toHaveLength(36);
  expect(aiIds).not.toContain("CAP-0070#9");
  expect(businessPositionFor("CAP-0070#9")).toMatchObject({businessOwner:"研究库", page:"P05"});
  const ids = (source:string) => rows.filter(row => row.source === source).map(row => row.id).sort();
  expect(ids("原始能力")).toEqual(Object.entries(UI_CAPABILITY_INTENT).flatMap(([family, items]) =>
    items.map((_, i) => family + "#" + (i+1))).sort());
  // SUP-048 adds a personal view, while the original 535 destinations
  // and their 22 page responsibilities must remain intact.
  const frozen=Array.from({length:22},(_,i)=>String(i+1).padStart(2,"0"));
  expect(ids("页面职责")).toEqual(frozen.map(id=>"UI-"+id));
  expect(UI_PAGES.map(page=>page.id)).toEqual([...frozen,"23"]);
  expect(resolveNavigationHash("#space=my-assets")).toMatchObject({pageId:"23"});
  expect(ids("未来扩展")).toEqual(Array.from({length:26},(_, i) => "F"+String(i+1).padStart(2,"0")));
  expect(ids("兼容方向")).toHaveLength(185);
  const root = basename(process.cwd()) === "frontend" ? resolve("..") : process.cwd();
  const matrix = JSON.parse(readFileSync(resolve(root,"docs/current/AAOS-KNOWLEDGE-COMPATIBILITY-MATRIX.json"), "utf8"));
  expect(platformHistory).toEqual(matrix.platforms.map((platform:{platform_key:string; name:string; direction_results:Record<string,{state:string}>}) =>
    [platform.platform_key,platform.name,matrix.directions.map((direction:string) => platform.direction_results[direction].state)]));
  expect(ids("兼容方向")).toEqual(platformHistory.flatMap(([key]) =>
    matrix.directions.map((direction:string) => key + "/" + direction)).sort());
});

it("searches by old ID and opens the existing scoped family inspector only on explicit selection", async () => {
  const user=userEvent.setup();
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText("查找能力"),{target:{value:"CAP-0050#1 " + UI_CAPABILITY_INTENT["CAP-0050"][0]}});
  expect(core).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button",{name:"查看所属能力"}));
  expect(await screen.findByRole("article",{name:"能力详情"})).toBeVisible();
  expect(core.mock.calls.map(([op,p])=>[op,p.body.scope])).toEqual([["operation_readiness","view:CAP-0050"]]);
});

it("filters, pages and routes to the existing exchange surface without attempting sync or installing an extension", async () => {
  const user=userEvent.setup(), open=vi.fn();
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} onOpenPage={open}/>);
  const view = within(screen.getByRole("region",{name:"按区域与环节查找"}));
  await chooseRadix(view.getByRole("combobox",{name:"按来源筛选"}),"兼容方向");
  await user.click(view.getByText("知识库兼容性 · 185"));
  await user.click(view.getByText("下一页"));
  expect(view.getByText("2 / 31")).toBeVisible();
  expect(view.getByText("2 / 31").closest(".org-step")!.querySelector("[data-task-id]")).toHaveFocus();
  fireEvent.change(screen.getByLabelText("查找能力"),{target:{value:"markdown/incremental_sync"}});
  expect(view.getByText(/尚无运行验证/)).toBeVisible();
  await user.click(view.getByRole("button",{name:/相关页面 · 导入导出/}));
  expect(open.mock.calls).toEqual([["16"]]);
  await chooseRadix(view.getByRole("combobox",{name:"按来源筛选"}),"未来扩展");
  fireEvent.change(screen.getByLabelText("查找能力"),{target:{value:"F03"}});
  const futureTitle=view.getByText(/Zotero.*PaperQA2/,{selector:".org-entry-title > span"});
  expect(futureTitle).toBeVisible();expect(futureTitle.closest("[data-task-id]")).toHaveAttribute("data-task-id","F03");
  expect(view.getByText(/完整扩展尚未接入/)).toBeVisible();
  expect(core).not.toHaveBeenCalled();
});

it("selects only the linked item and opens settings without probing models", async () => {
  const section=vi.fn(), open=vi.fn();
  const props={onSettingsSection:section, onOpenPage:open, onNavigate:vi.fn()};
  const {container, rerender}=render(<CanonicalCapabilitiesSpace {...props} catalogRequest={1} taskId="CAP-0050#1"/>);
  expect(container.querySelectorAll("[data-task-id]")).toHaveLength(1);
  expect(container.querySelector("[data-task-id]")).toHaveAttribute("data-task-id","CAP-0050#1");
  rerender(<CanonicalCapabilitiesSpace {...props} catalogRequest={2} taskId="F14"/>);
  const target=await screen.findByText(/未来扩展 · F14/);
  await vi.waitFor(()=>expect(target.closest("[data-task-id]")).toHaveFocus());
  fireEvent.click(screen.getByRole("button",{name:"相关页面 · 模型与连接"}));
  expect(section).toHaveBeenCalledWith("models");
  expect(open).not.toHaveBeenCalled();
  expect(core).not.toHaveBeenCalled();
});

it("shows five exact Obsidian compatibility directions with historical states without selecting another area or family", async () => {
  const open=vi.fn();
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} onOpenPage={open}/>);
  fireEvent.change(screen.getByLabelText("查找能力"),{target:{value:"Obsidian"}});
  const view=screen.getByRole("region",{name:"按区域与环节查找"});
  expect(within(view).getByText(/命中 5 条兼容方向/)).toBeVisible();
  for(const [id,title] of [["import","导入"],["export","导出"],["external_aaos_external","带进星环修改，再送回原软件"],["aaos_external_aaos","带到其他软件修改，再送回星环"],["incremental_sync","只同步变化的部分"]]) {
    const row=view.querySelector(`[data-task-id="obsidian/${id}"]`)!;
    expect(row).toBeVisible();expect(row).toHaveTextContent("Obsidian · "+title);
    expect(row).toHaveAttribute("data-direction-state","PARTIAL");
    expect(row).not.toHaveTextContent("PARTIAL");expect(row).not.toHaveTextContent("obsidian/"+id);
    expect(row).toHaveTextContent("历史部分验证 · 当前待核");
  }
  // A different query must not retain a previously selected matched area or silently show old software.
  await chooseRadix(within(view).getByRole("combobox",{name:"按来源筛选"}),"兼容方向");
  fireEvent.change(screen.getByLabelText("查找能力"),{target:{value:"Notion"}});
  expect(view.querySelector('[data-task-id="notion/incremental_sync"]')).toHaveAttribute("data-direction-state","NOT_EXECUTED");
  expect(view.querySelectorAll('[data-task-id^="notion/"]')).toHaveLength(5);
  expect(view.querySelector('[data-task-id="obsidian/import"]')).toBeNull();
  expect(open).not.toHaveBeenCalled();expect(core).not.toHaveBeenCalled();
});

it("retains exact 104 historical PARTIAL and 81 NOT_EXECUTED direction rows in the source-driven projection", () => {
  const directions=capabilityTasks.flatMap(g=>g.rows).filter(r=>r.source==="兼容方向");
  expect(directions).toHaveLength(185);
  expect(directions.filter(r=>r.state==="PARTIAL")).toHaveLength(104);
  expect(directions.filter(r=>r.state==="NOT_EXECUTED")).toHaveLength(81);
});

it("respects deliberate area selection for a software search, then recomputes the visible directional results for a new query", async () => {
  const user=userEvent.setup();
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText("查找能力"),{target:{value:"Obsidian"}});
  const view=screen.getByRole("region",{name:"按区域与环节查找"});
  const area=within(view).getAllByRole("button",{name:/ · [0-9]+$/}).find(button=>!button.textContent?.startsWith("资料库"))!;
  expect(area).toBeDefined();
  await user.click(area);
  expect(area).toHaveAttribute("aria-pressed","true");
  expect(view.querySelector('[data-task-id="obsidian/import"]')).toBeNull();
  fireEvent.change(screen.getByLabelText("查找能力"),{target:{value:"SiYuan"}});
  expect(view.querySelector('[data-task-id="siyuan/incremental_sync"]')).toBeVisible();
  expect(core).not.toHaveBeenCalled();
});

it("matches software plus natural incremental/roundtrip terms against exactly the real direction IDs in P17", () => {
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()}/>);
  const view=screen.getByRole("region",{name:"按区域与环节查找"});
  const input=screen.getByLabelText("查找能力");
  const cases=[
    ["Obsidian 增量同步",["obsidian/incremental_sync"],"PARTIAL"],
    ["Obsidian 往返",["obsidian/external_aaos_external","obsidian/aaos_external_aaos"],"PARTIAL"],
    ["Notion 增量同步",["notion/incremental_sync"],"NOT_EXECUTED"],
  ] as const;
  for(const [query,ids,state] of cases){
    fireEvent.change(input,{target:{value:query}});
    const actual=Array.from(view.querySelectorAll<HTMLElement>("[data-direction-state]"));
    expect(actual.map(x=>x.dataset.taskId)).toEqual(ids);
    expect(actual.every(x=>x.dataset.directionState===state)).toBe(true);
    for(const row of actual)expect(row).toBeVisible();
    expect(within(view).getByText(new RegExp("命中 "+ids.length+" 条兼容方向"))).toBeVisible();
  }
  expect(core).not.toHaveBeenCalled();
});

it("shows the selected area with its authored branches and returns focus on collapse",async()=>{
  const user=userEvent.setup();render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()}/>);
  const region=screen.getByRole("region",{name:"按区域与环节查找"});
  const learning=within(region).getByRole("button",{name:/^学习库 · /});
  await user.click(learning);
  const groups=capabilityTasks.filter(group=>group.area==="学习库");
  expect(region.querySelectorAll(".org-branch .org-step")).toHaveLength(groups.length);
  expect(region.querySelector(".org-branch-root")).toHaveTextContent(groups.length+" 个环节");
  await user.click(within(region).getByRole("button",{name:"收起环节"}));
  expect(learning).toHaveFocus();
  expect(learning).toHaveAttribute("aria-pressed","false");
  expect(region.querySelector(".org-branch")).toBeNull();
  expect(core).not.toHaveBeenCalled();
});

it("keeps real region counts, exact searched identity and original placement facts",async()=>{
  const user=userEvent.setup();render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()}/>);
  const region=screen.getByRole("region",{name:"按区域与环节查找"});
  for(const area of new Set(capabilityTasks.map(group=>group.area))){
    const count=capabilityTasks.filter(group=>group.area===area).reduce((sum,group)=>sum+group.rows.length,0);
    const button=within(region).getByRole("button",{name:`${area} · ${count}`});
    expect(button).toHaveClass("org-area-card");expect(button.querySelector(".org-area-glyph svg")).toBeInTheDocument();
    expect(button).toHaveTextContent(`${count} 条目录项`);
  }
  fireEvent.change(screen.getByLabelText("查找能力"),{target:{value:"F14"}});
  const row=region.querySelector('[data-task-id="F14"]')!;expect(row).toHaveTextContent("未来扩展 · F14");
  const place=capabilityPlacementFor("F14")!,disclosure=row.querySelector<HTMLDetailsElement>("details.org-entry-placement")!;
  const position=businessPositionFor("F14")!;
  expect(disclosure.querySelector("[data-placement-summary]")).toHaveTextContent(`${position.businessOwner} / ${currentSettingsLabel(position.secondary)} / ${position.host}`);
  expect(disclosure.open).toBe(false);const summary=disclosure.querySelector("summary")!;
  await user.click(summary);expect(disclosure.open).toBe(true);expect(summary).toHaveFocus();
  expect(disclosure.querySelector(".org-registration dl")).toHaveTextContent(place.prerequisites);expect(disclosure.querySelector(".org-registration dl")).toHaveTextContent(place.ifUnavailable);
  await user.click(summary);expect(disclosure.open).toBe(false);expect(core).not.toHaveBeenCalled();
});

it.each(["obsidian/incremental_sync","notion/incremental_sync"])("P17 keeps the read-only direction %s when opening P16", (id)=>{
  const qualification=vi.fn(), open=vi.fn();
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} onOpenPage={open} onOpenQualification={qualification} taskId={id} catalogRequest={1}/>);
  expect(screen.queryByRole("button",{name:/相关页面 · 导入导出/})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"查看方向记录"}));
  expect(qualification.mock.calls).toEqual([[id]]);
  expect(open).not.toHaveBeenCalled();
  expect(core).not.toHaveBeenCalled();
});

it.each([
  ["CAP-0100#8", "人工教学交换", "teaching"],
  ["CAP-0100#9", "人工教学交换", "teaching"],
  ["NEW-17", "文档导出", "export"],
])("locates the actual exchange section of %s without starting an operation", (id, label, section)=>{
  const open=vi.fn(), select=vi.fn();
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} onOpenPage={open} onOpenExchangeSection={select} taskId={id} catalogRequest={1}/>);
  fireEvent.click(screen.getByRole("button",{name:"相关页面 · "+label}));
  expect(select.mock.calls).toEqual([[section]]);
  expect(open).not.toHaveBeenCalled();
  expect(core).not.toHaveBeenCalled();
});

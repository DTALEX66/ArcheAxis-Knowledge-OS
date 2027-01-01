import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { readRepositoryFixture } from "../test/repositoryFixture";
import { SpaceRail } from "../components/SpaceRail";
import { CommandPalette } from "../components/CommandPalette";
import { SPACES } from "../spaces/spaces";
import { UI_PAGES, UI_DAILY_ENTRY_POINTS, UI_FIXED_ENTRY_POINTS, uiEntryForPage } from "../presentation/uiPages";
import { EFFECTIVE_NAVIGATION_ENTRIES, resolveNavigationHash } from "../presentation/navigation";

const mappingText = readRepositoryFixture("pageMapping");

// SIMULATED UI evidence; no fixture is a Core authorization or implementation claim.
describe("current daily navigation", () => {
  it("preserves all original deep links and assigns one primary domain to each page", () => {
    const rows=mappingText.trim().split(/\r?\n/).slice(1);
    expect(rows).toHaveLength(22); // Original signed page mapping remains intact.
    const original=rows.map(row=>row.split(",")[0]).sort();
    expect(UI_PAGES.map(page=>page.id)).toEqual([...original,"23"]);
    expect(uiEntryForPage("23")).toEqual({label:"我的资源",pageId:"23",pageIds:["23"]});
    for (const hash of ["#page=23","#space=my-assets","#route=my-assets"]) {
      expect(resolveNavigationHash(hash)).toEqual({pageId:"23",spaceId:"my-assets",capabilityId:null});
    }
    expect(resolveNavigationHash("#page=24")).toBeNull();
    expect(resolveNavigationHash("#page=15")).toEqual({pageId:"15",spaceId:"settings",capabilityId:null});
    for(const row of rows){const [id]=row.split(",");expect(uiEntryForPage(id)).toBeDefined();expect(resolveNavigationHash(`#page=${id}`)?.pageId).toBe(id);}
    expect(uiEntryForPage("05")?.label).toBe("研究库");expect(uiEntryForPage("20")?.label).toBe("资料库");expect(uiEntryForPage("19")?.label).toBe("设置");
    const ids=[...UI_DAILY_ENTRY_POINTS,...UI_FIXED_ENTRY_POINTS].flatMap(entry=>entry.pageIds);
    expect(new Set(ids).size).toBe(23);expect(ids.slice().sort()).toEqual(UI_PAGES.map(page=>page.id).sort());
    expect(EFFECTIVE_NAVIGATION_ENTRIES.filter(entry=>entry.page)).toHaveLength(23);
  });
  it("shows six daily entries and settings while preserving research, canvas and receipt children", () => {
    const onPage=vi.fn();const view=render(<SpaceRail active="vault" pageId="05" onPage={onPage} onNavigate={vi.fn()} spaces={SPACES}/>);
    expect(within(screen.getByRole("list",{name:"日常工作流"})).getAllByRole("button").map(button=>button.textContent)).toEqual(["工作台","我的资源","资料库","学习库","研究库","AI库"]);
    expect(within(screen.getByRole("list",{name:"固定入口"})).getAllByRole("button").map(button=>button.textContent)).toEqual(["设置"]);
    expect(screen.getByRole("button",{name:"研究库"})).toHaveAttribute("aria-current","page");
    view.rerender(<SpaceRail active="library" pageId="02" onPage={onPage} onNavigate={vi.fn()} spaces={SPACES}/>);
    fireEvent.click(screen.getByText("资料库页面"));
    fireEvent.click(screen.getByRole("button",{name:"阅读与编辑"}));expect(onPage).toHaveBeenCalledWith("03");
    view.rerender(<SpaceRail active="learning" pageId="21" onPage={onPage} onNavigate={vi.fn()} spaces={SPACES}/>);
    expect(screen.getByRole("button",{name:"画布与视觉表达"})).toHaveAttribute("aria-current","page");
    view.rerender(<SpaceRail active="ai-assets" pageId="22" onPage={onPage} onNavigate={vi.fn()} spaces={SPACES}/>);
    expect(screen.getByRole("button",{name:"任务与记录"})).toHaveAttribute("aria-current","page");
    expect(screen.getByText("全能力目录")).toBeInTheDocument();
  });
  it("keeps keyboard navigation but does not consume composing, repeat or AltGraph input", () => {
    const onPage=vi.fn();render(<SpaceRail active="workspace" pageId="01" onPage={onPage} onNavigate={vi.fn()} spaces={SPACES}/>);
    const button=screen.getByRole("button",{name:"工作台"});button.focus();
    fireEvent.keyDown(button,{key:"ArrowDown",isComposing:true});fireEvent.keyDown(button,{key:"ArrowDown",repeat:true});
    const event=new KeyboardEvent("keydown",{key:"ArrowDown",bubbles:true});Object.defineProperty(event,"getModifierState",{value:(key:string)=>key==="AltGraph"});fireEvent(button,event);
    expect(onPage).not.toHaveBeenCalled();fireEvent.keyDown(button,{key:"ArrowDown"});
    const assets=screen.getByRole("button",{name:"我的资源"});
    expect(onPage).toHaveBeenLastCalledWith("23");expect(assets).toHaveFocus();
    fireEvent.keyDown(assets,{key:"ArrowDown"});expect(onPage).toHaveBeenLastCalledWith("02");expect(screen.getByRole("button",{name:"资料库"})).toHaveFocus();
  });
  it("opens one guarded destination for personal assets, separate from extensions",()=>{
    const onPage=vi.fn();render(<CommandPalette onPage={onPage} onNavigate={vi.fn()}/>);
    fireEvent.keyDown(window,{key:"k",ctrlKey:true});
    const input=screen.getByRole("searchbox",{name:"搜索空间或命令"});
    for (const term of ["我的资源","我的收藏","智能视图"]) {
      fireEvent.change(input,{target:{value:term}});
      expect(document.querySelectorAll('[data-entry-id="page:23"]')).toHaveLength(1);
      expect(document.querySelector('[data-entry-id="space:my-assets"]')).toBeNull();
      expect(document.querySelector('[data-entry-id="page:15"]')).toBeNull();
    }
    fireEvent.click(document.querySelector('[data-entry-id="page:23"]')!);
    expect(onPage).toHaveBeenCalledOnce();expect(onPage).toHaveBeenCalledWith("23");
  });
  it("searches all pages outside the active daily group without claiming object search", () => {
    const onPage=vi.fn();render(<CommandPalette onPage={onPage} onNavigate={vi.fn()}/>);
    fireEvent.keyDown(window,{key:"k",ctrlKey:true,isComposing:true});fireEvent.keyDown(window,{key:"k",ctrlKey:true,repeat:true});expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(window,{key:"k",ctrlKey:true});
    const input=screen.getByRole("searchbox",{name:"搜索空间或命令"});expect(input).toHaveAttribute("placeholder","搜索页面与能力…");
    fireEvent.change(input,{target:{value:"画布与视觉表达"}});const option=document.querySelector<HTMLButtonElement>('[data-entry-id="page:21"]');expect(option).not.toBeNull();fireEvent.click(option!);expect(onPage).toHaveBeenCalledWith("21");
  });
});


it("normalizes bare spaces, legacy aliases and route links before a panel can mount",()=>{
  const aliases={
    workspace:["01","workspace"],dashboard:["01","workspace"],home:["01","workspace"],
    library:["02","library"],sources:["02","library"],knowledge:["02","library"],
    vault:["02","library"],notes:["02","library"],evidence:["20","library"],
    intake:["16","exchange"],import:["16","exchange"],capture:["16","exchange"],
    exchange:["16","exchange"],integrations:["16","exchange"],learning:["06","learning"],
    review:["06","learning"],"ai-assets":["13","ai-assets"],machine:["13","ai-assets"],
    preferences:["19","settings"],settings:["19","settings"],"my-assets":["23","my-assets"],
  };
  for(const [id,[pageId,spaceId]] of Object.entries(aliases)){
    for(const prefix of ["#","#/","#space=","#route="]){
      expect(resolveNavigationHash(prefix+id)).toEqual({spaceId,pageId,capabilityId:null});
    }
  }
  expect(resolveNavigationHash("#space=constructor")).toBeNull();
  expect(resolveNavigationHash("#page=03")).toMatchObject({spaceId:"library",pageId:"03"});
});

it("shows only high-frequency real pages on empty desktop command search and preserves explicit advanced routes",()=>{
 const onPage=vi.fn(),onOpenCapability=vi.fn();
 render(<CommandPalette onPage={onPage} onNavigate={vi.fn()} onOpenCapability={onOpenCapability}/>);
 fireEvent.keyDown(window,{key:"k",ctrlKey:true});
 const input=screen.getByRole("searchbox",{name:"搜索空间或命令"});
 const ids=()=>screen.getAllByRole("option").map(x=>x.dataset.entryId);
 expect(ids()).toEqual(["page:01","page:23","page:02","page:06","page:05","page:13","page:16","page:19"]);
 expect(screen.queryByRole("group",{name:"能力说明"})).toBeNull();
 fireEvent.change(input,{target:{value:"未来规划"}});expect(ids()).toContain("page:17");
 fireEvent.change(input,{target:{value:"CAP-0070"}});expect(ids()).toContain("CAP-0070");
 fireEvent.click(document.querySelector('[data-entry-id="CAP-0070"]')!);expect(onOpenCapability).toHaveBeenCalledWith("CAP-0070");
 expect(onPage).not.toHaveBeenCalled();
 fireEvent.keyDown(window,{key:"k",ctrlKey:true});expect(ids()).toHaveLength(8);
});

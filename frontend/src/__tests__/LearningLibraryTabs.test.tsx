import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { LearningLibraryTabs } from "../spaces/LearningLibraryTabs";

it("opens the bundled course only on activation, keeps the original study draft mounted, and supports keyboard roving", async () => {
  // Load the real modules before the 1s JSDOM query. Actual mounting remains
  // gated by tab activation; production browser tests cover real lazy loading.
  await import("../spaces/LearningInteractiveCatalog");
  await import("../spaces/LearningInteractiveCourseSample");
  const openPage = vi.fn();
  render(<LearningLibraryTabs page="06" active openPage={openPage}><textarea aria-label="练习草稿" defaultValue="已有原稿"/></LearningLibraryTabs>);
  const list = screen.getByRole("tablist", { name:"学习库功能" });
  const [continued, knowledge, course, interactive, practice, canvas, graph] = within(list).getAllByRole("tab");
  expect([continued, knowledge, course, interactive, practice, graph].map(tab => tab.textContent)).toEqual(["继续学习","知识","课程","互动课件","练习与复盘","双链与图谱"]);
  expect(canvas).toHaveTextContent('画布与表达');
  expect(list).toHaveAttribute('aria-orientation','vertical');
  expect(continued).toHaveAttribute("aria-selected","true");
  expect(screen.queryByRole("region",{name:"单摆互动样课"})).toBeNull();
  interactive.focus();
  fireEvent.keyDown(interactive,{key:"Home"});
  expect(continued).toHaveFocus();
  fireEvent.keyDown(continued,{key:"ArrowRight"});
  expect(knowledge).toHaveFocus();
  fireEvent.keyDown(knowledge,{key:"ArrowRight"});
  expect(course).toHaveFocus();
  expect(continued).toHaveAttribute("aria-selected","true");
  fireEvent.keyDown(course,{key:"ArrowRight"});
  expect(interactive).toHaveFocus();
  fireEvent.keyDown(interactive,{key:"End"});
  expect(graph).toHaveFocus();
  const existing = screen.getByRole("textbox",{name:"练习草稿"});
  fireEvent.change(existing,{target:{value:"未提交的答案"}});
  fireEvent.click(interactive); // Keyboard Enter dispatches the native button click in Chromium.
  expect(await screen.findByRole("region",{name:"互动课件目录"})).toBeVisible();
  expect(screen.getAllByRole("heading",{name:"互动课件"})).toHaveLength(1);
  expect(screen.queryByRole("region",{name:"单摆互动样课"})).toBeNull();
  fireEvent.click(screen.getByText("体验内置样课（不是我的课程，不计学习记录）"));
  const sample = await screen.findByRole("region",{name:"单摆互动样课"});
  expect(sample.querySelector("iframe")).toBeNull();
  expect(within(sample).getByRole("slider",{name:"摆长"})).toBeVisible();
  expect(interactive).toHaveAttribute("aria-selected","true");
  expect(existing).not.toBeVisible();
  expect(openPage).not.toHaveBeenCalled();
  fireEvent.click(continued);
  expect(screen.queryByRole("region",{name:"单摆互动样课"})).toBeNull();
  expect(screen.getByRole("textbox",{name:"练习草稿"})).toBe(existing);
  expect(existing).toHaveValue("未提交的答案");
});

it("obeys denied and late guarded route requests and groups both practice routes under the same tab", () => {
  let pending: (()=>void) | undefined;
  function Fixture() {
    const [page,setPage] = useState("12");
    return <LearningLibraryTabs page={page} active openPage={(id,_keep,accepted,stillCurrent)=>{
      if (id==="07") return false;
      pending=()=>{if (stillCurrent?.()) {setPage(id);accepted?.();}};
      return "pending";
    }}><span>内容 {page}</span></LearningLibraryTabs>;
  }
  render(<Fixture/>);
  const course=screen.getByRole("tab",{name:"课程"});
  const practice=screen.getByRole("tab",{name:"练习与复盘"});
  expect(practice).toHaveAttribute("aria-selected","true");
  fireEvent.click(course);
  expect(practice).toHaveAttribute("aria-selected","true");
  expect(screen.getByText("内容 12")).toBeVisible();
  fireEvent.click(screen.getByRole("tab",{name:"继续学习"}));
  fireEvent.click(screen.getByRole("tab",{name:"互动课件"}));
  pending?.();
  expect(screen.getByRole("tab",{name:"互动课件"})).toHaveAttribute("aria-selected","true");
  expect(screen.queryByText("内容 06")).toBeNull();
});

it("routes through the guarded graph page and retains the same selected tab order", () => {
  function Fixture() {
    const [page,setPage] = useState("06");
    return <LearningLibraryTabs page={page} active openPage={id=>{setPage(id);return true;}}>
      <span>内容 {page}</span>
    </LearningLibraryTabs>;
  }
  render(<Fixture/>);
  fireEvent.click(screen.getByRole("tab",{name:"双链与图谱"}));
  expect(screen.getByRole("tab",{name:"双链与图谱"})).toHaveAttribute("aria-selected","true");
  expect(screen.getByText("内容 04")).toBeVisible();
});

it("keeps the explicit graph work title and return together, preserving the wrapper heading for local learning tabs",async()=>{
 const back=vi.fn(),openPage=vi.fn((_id:string,_retain?:boolean,accept?:()=>void)=>{accept?.();return true;});
 render(<LearningLibraryTabs page="04" active openPage={openPage} contentOwnsHeader parentReturn={<button onClick={back}>返回学习库</button>}>
   <section aria-label="关系内容"><h2>双链与关系工作区</h2><button onClick={back}>返回学习库</button></section>
 </LearningLibraryTabs>);
 expect(screen.getByRole("heading",{name:"双链与关系工作区"})).toBeVisible();
 expect(screen.queryByRole("heading",{name:"双链与图谱"})).toBeNull();
 expect(screen.getAllByRole("button",{name:"返回学习库"})).toHaveLength(1);
 fireEvent.click(screen.getByRole("tab",{name:"互动课件"}));
 expect(await screen.findByRole("region",{name:"互动课件目录"})).toBeVisible();
 expect(within(screen.getByRole("tabpanel").querySelector(":scope > .sideglass-learning-body > .aaos-page-header") as HTMLElement).getByRole("heading",{name:"互动课件"})).toBeVisible();
 expect(screen.getAllByRole("button",{name:"返回学习库"})).toHaveLength(1);
});

it.each(["04","06","21"])("learner content editing is optional and all existing guarded routes are reachable on %s",page=>{
 const onPage=vi.fn();render(<LearningLibraryTabs page={page} active openPage={onPage}><span>独立工作内容</span></LearningLibraryTabs>);
 const rail=screen.getByRole("navigation",{name:"学习库导航"});
 const trigger=within(rail).getByRole("button",{name:"学习内容与进阶编辑"});
 expect(trigger).toHaveAttribute("aria-expanded","false");expect(screen.getByText("独立工作内容")).toBeVisible();expect(onPage).not.toHaveBeenCalled();
 fireEvent.click(trigger);expect(trigger).toHaveAttribute("aria-expanded","true");
 const group=within(rail).getByRole("group",{name:"学习内容与进阶编辑"});
 expect(within(rail).queryByRole("tablist")).toBeNull();
 for(const [label,id] of [["学习目标与资料","08"],["讲解方案与预览","09"],["学习内容与版本","10"]]){
  fireEvent.click(within(group).getByRole("button",{name:label}));expect(onPage).toHaveBeenLastCalledWith(id);
 }
 expect(onPage).toHaveBeenCalledTimes(3);fireEvent.click(within(group).getByRole("button",{name:"返回上一级，学习内容与进阶编辑"}));
 expect(trigger).toHaveAttribute("aria-expanded","false");expect(trigger).toHaveFocus();
 expect(within(rail).getByRole("tablist",{name:"学习库功能"})).toBeVisible();
});

it("uses the actual P06 tablist and branch in the expanded sidebar and the same controls in the collapsed overlay",async()=>{
  const {SidebarDirectoryHarness}=await import("./sidebarDirectoryHarness");
  const route=vi.fn();
  render(<SidebarDirectoryHarness><LearningLibraryTabs page="06" active openPage={route}><textarea aria-label="真实原稿" defaultValue="保留原稿"/></LearningLibraryTabs></SidebarDirectoryHarness>);
  const outlet=screen.getByTestId("actual-sidebar-directory");
  const list=await within(outlet).findByRole("tablist",{name:"学习库功能"});
  const continueTab=within(list).getByRole("tab",{name:"继续学习"});
  expect(continueTab).toHaveAttribute("aria-selected","true");
  const courses=within(list).getByRole("tab",{name:"课程"});
  fireEvent.click(courses);expect(route).toHaveBeenLastCalledWith("07",false,expect.any(Function),expect.any(Function));
  const branch=within(outlet).getByRole("button",{name:"学习内容与进阶编辑"});
  fireEvent.click(branch);const choice=within(outlet).getByRole("button",{name:"学习目标与资料"});
  fireEvent.click(choice);expect(route).toHaveBeenLastCalledWith("08");
  fireEvent.keyDown(choice,{key:"Escape"});await waitFor(()=>expect(branch).toHaveFocus());
  fireEvent.click(screen.getByRole("button",{name:"切换主栏"}));
  fireEvent.click(await screen.findByRole("button",{name:"真实目录抽屉"}));
  await waitFor(()=>expect(screen.getByRole("tab",{name:"继续学习"})).toBe(continueTab));
  expect(screen.getByRole("textbox",{name:"真实原稿"})).toHaveValue("保留原稿");
});

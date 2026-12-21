import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { LearningLibraryTabs } from "../spaces/LearningLibraryTabs";

it("opens the bundled course only on activation, keeps the original study draft mounted, and supports keyboard roving", async () => {
  const openPage = vi.fn();
  render(<LearningLibraryTabs page="06" active openPage={openPage}><textarea aria-label="练习草稿" defaultValue="已有原稿"/></LearningLibraryTabs>);
  const list = screen.getByRole("tablist", { name:"学习库功能" });
  const [knowledge, ...tabs] = within(list).getAllByRole("tab");
  expect([knowledge, ...tabs].map(tab => tab.textContent)).toEqual(["知识","继续学习","课程","互动课件","练习与复盘"]);
  expect(tabs[0]).toHaveAttribute("aria-selected","true");
  expect(screen.queryByRole("region",{name:"单摆互动样课"})).toBeNull();
  tabs[0].focus();
  fireEvent.keyDown(tabs[0],{key:"Home"});
  expect(knowledge).toHaveFocus();
  fireEvent.keyDown(knowledge,{key:"ArrowRight"});
  expect(tabs[0]).toHaveFocus();
  fireEvent.keyDown(tabs[0],{key:"ArrowRight"});
  expect(tabs[1]).toHaveFocus();
  expect(tabs[0]).toHaveAttribute("aria-selected","true");
  fireEvent.keyDown(tabs[1],{key:"ArrowRight"});
  expect(tabs[2]).toHaveFocus();
  const existing = screen.getByRole("textbox",{name:"练习草稿"});
  fireEvent.change(existing,{target:{value:"未提交的答案"}});
  fireEvent.click(tabs[2]); // Keyboard Enter dispatches the native button click in Chromium.
  const sample = await screen.findByRole("region",{name:"单摆互动样课"});
  expect(sample.querySelector("iframe")).toBeNull();
  expect(within(sample).getByRole("slider",{name:"摆长"})).toBeVisible();
  expect(tabs[2]).toHaveAttribute("aria-selected","true");
  expect(existing).not.toBeVisible();
  expect(openPage).not.toHaveBeenCalled();
  fireEvent.click(tabs[0]);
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

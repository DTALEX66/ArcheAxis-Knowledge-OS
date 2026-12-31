import {render,screen,fireEvent,within} from "@testing-library/react";
import {expect,it,vi} from "vitest";
import {TeachingStageWorkspace} from "../components/TeachingStageWorkspace";
import type {TeachingRecord} from "../api/generated/teaching-contract";

const parent={purpose:"真实父记录标题",content:"原始内容，包含未解决的疑点。"} as TeachingRecord;
it.each([["09","讲解预览"],["10","内容版本预览"],["11","我的讲解"],["12","反馈与修订对照"]])("projects the actual parent and editable artifact in stage %s",(pageId,title)=>{
  render(<TeachingStageWorkspace pageId={pageId} parent={parent} purpose="当前目标" content="当前实际正文" disabled={false} onOutline={vi.fn()}/>);
  const stage=screen.getByRole("region",{name:title});
  expect(within(stage).getByRole("article",{name:"本阶段参考内容"})).toHaveTextContent(parent.content);
  expect(within(stage).getByRole("article",{name:"当前产物预览"})).toHaveTextContent("当前实际正文");
  expect(within(stage).queryByRole("progressbar")).toBeNull();
});
it.each([["08","写清自己的疑问、目标和可用资料。"],["10","标明与方案的差异和待解决的问题。"],["11","作答和复习请到学习区。"]])("shows a single actionable hint for %s",(pageId,hint)=>{
  render(<TeachingStageWorkspace pageId={pageId} parent={null} purpose="" content="" disabled={false} onOutline={vi.fn()}/>);
  expect(screen.getByText(hint)).toBeVisible();
  expect(screen.getByRole("button",{name:/^插入.*提纲$/})).toBeEnabled();
});
it("offers an explicit brief outline only for an empty draft and never overwrites existing text",()=>{
 const onOutline=vi.fn(); const {rerender}=render(<TeachingStageWorkspace pageId="08" parent={null} purpose="" content="" disabled={false} onOutline={onOutline}/>);
 const guide=screen.getByLabelText("需求问题");
 expect(guide).not.toHaveAttribute("open");
 fireEvent.click(within(guide).getByText("从哪些问题开始？"));
 expect(screen.getByText("具体卡在哪一步？")).toBeVisible();
 expect(onOutline).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"插入学习目标简报提纲"}));
 expect(onOutline).toHaveBeenCalledWith(expect.stringContaining("希望达到的结果"));
 rerender(<TeachingStageWorkspace pageId="08" parent={null} purpose="" content="我写的内容" disabled={false} onOutline={onOutline}/>);
 expect(screen.queryByRole("button",{name:"插入学习目标简报提纲"})).toBeNull();
});

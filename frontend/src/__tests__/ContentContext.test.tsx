import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ContentMeta, ContentSummaryRow, ContextDisclosure, InlineTaskContext } from "../design-system/ContentContext";

it("keeps passive details discoverable while scope and required actions remain visible",()=>{
  render(<><ContextDisclosure summary="范围 · 已加载"><p>仅筛选已加载资料，格式按原件文件扩展名识别</p></ContextDisclosure>
    <ContentMeta>AI 使用需明确授权</ContentMeta><button>搜索全部原件</button>
    <p role="alert">原件目录未确认，请刷新后重试。</p></>);
  const opener=screen.getByText("范围 · 已加载");
  const help=screen.getByText("仅筛选已加载资料，格式按原件文件扩展名识别");
  expect(opener).toBeVisible();expect(help).not.toBeVisible();
  expect(screen.getByText("AI 使用需明确授权")).toBeVisible();
  expect(screen.getByRole("button",{name:"搜索全部原件"})).toBeEnabled();
  expect(screen.getByRole("alert")).toBeVisible();
  fireEvent.click(opener);expect(help).toBeVisible();
  fireEvent.click(opener);expect(help).not.toBeVisible();
  expect(screen.getByRole("alert")).toBeVisible();
});

it("announces concise passive receipt and preserves its exact explanation",()=>{
  render(<ContextDisclosure summary="原件一致 · 草稿独立" announce>
    <p>原件与导入时一致。草稿与原件分开保存。</p>
  </ContextDisclosure>);
  expect(screen.getByRole("status")).toHaveTextContent("原件一致 · 草稿独立");
  const full=screen.getByText("原件与导入时一致。草稿与原件分开保存。");
  expect(full).not.toBeVisible();
  fireEvent.click(screen.getByText("原件一致 · 草稿独立"));expect(full).toBeVisible();
});

it("research row presents the question first, keeps version and activation, suppresses identical titles",()=>{
  const open=vi.fn();
  render(<ContentSummaryRow primary="同一时刻潮位的差异？" secondary="同一时刻潮位的差异？" meta="V2" metaLabel="版本 2" onOpen={open}/>);
  const row=screen.getByRole("button",{name:"同一时刻潮位的差异？ · 版本 2"});
  expect(within(row).getAllByText("同一时刻潮位的差异？")).toHaveLength(1);
  expect(row.firstElementChild?.firstElementChild).toHaveTextContent("同一时刻潮位的差异？");
  expect(within(row).getByText("V2")).toBeVisible();
  fireEvent.click(row);expect(open).toHaveBeenCalledOnce();
});

it("does not discard a distinct document title or change any fixed version meaning",()=>{
  render(<ContentSummaryRow primary="为什么观测不同？" secondary="潮位观测" meta="V1" metaLabel="版本 1" onOpen={()=>{}}/>);
  const row=screen.getByRole("button",{name:"为什么观测不同？ · 潮位观测 · 版本 1"});
  expect(within(row).getByText("潮位观测")).toBeVisible();expect(within(row).getByText("V1")).toBeVisible();
});

it("keeps one inline back action and actual status without adding a navigation or heading",()=>{
  const back=vi.fn(), refresh=vi.fn();
  render(<><h2>已选原件</h2><InlineTaskContext
    returnAction={<button className="tide-parent-return" onClick={back}>返回资料库</button>}
    context={<><p role="alert">原件补充信息未核对。</p><button onClick={refresh}>重新核对原件补充信息</button></>}/></>);
  expect(screen.getAllByRole("heading")).toHaveLength(1);
  expect(screen.getByRole("heading",{name:"已选原件"})).toBeVisible();
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(screen.getAllByRole("button",{name:"返回资料库"})).toHaveLength(1);
  expect(screen.getByRole("alert")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"返回资料库"}));expect(back).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button",{name:"重新核对原件补充信息"}));expect(refresh).toHaveBeenCalledOnce();
});

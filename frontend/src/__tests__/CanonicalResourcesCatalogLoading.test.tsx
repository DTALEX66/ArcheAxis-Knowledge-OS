import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CanonicalResourcesSpace } from "../spaces/CanonicalResourcesSpace";

const fixture=vi.hoisted(()=>{
  let release!:()=>void;
  const ready=new Promise<void>(resolve=>{release=resolve;});
  return {ready,release,loaded:vi.fn(),core:vi.fn()};
});
vi.mock("../api/generated/resource-catalog",async importOriginal=>{
  fixture.loaded();
  await fixture.ready;
  return importOriginal();
});
vi.mock("../api/core",()=>({coreCommand:fixture.core}));
afterEach(cleanup);

describe("P15 on-demand static source catalog",()=>{
  it("does not evaluate the large catalog until P15 mounts; keeps the real page heading and existing workspace settings during load",async()=>{
    fixture.core.mockResolvedValue({capabilities:[]});
    expect(fixture.loaded).not.toHaveBeenCalled();
    const view=render(<CanonicalResourcesSpace/>);
    const heading=screen.getAllByRole("heading",{name:"资源与扩展"}).at(-1)!;
    expect(heading).toBeVisible();
    expect(await screen.findByText("正在读取资源来源目录…")).toHaveAttribute("role","status");
    expect(screen.queryByText(/筛选结果 0 项/)).toBeNull();
    expect(screen.queryByRole("list",{name:"来源列表"})).toBeNull();
    const refresh=await screen.findByRole("button",{name:"刷新工作区能力设置"});
    expect(refresh).toBeEnabled();
    refresh.focus();
    expect(refresh).toHaveFocus();
    expect(await screen.findByText(/当前没有返回可确认的能力设置/)).toBeVisible();
    expect(fixture.loaded).toHaveBeenCalledOnce();
    // Resolve only the existing bundled catalog; no service or authorization call.
    await act(async()=>fixture.release());
    const list=await screen.findByRole("list",{name:"来源列表"});
    expect(within(list).getAllByRole("button")).toHaveLength(8);
    expect(screen.getByText(/查看 68 项资源来源/)).toBeVisible();
    expect(screen.getByText("筛选结果 68 项。")).toBeVisible();
    expect(screen.getAllByRole("heading",{name:"资源与扩展"}).at(-1)).toBe(heading);
    expect(screen.getByRole("button",{name:"刷新工作区能力设置"})).toBe(refresh);
    expect(refresh).toHaveFocus();
    expect(fixture.core.mock.calls).toEqual([["capabilities_list"]]);
    view.unmount();
    // The static data can be reused; real workspace state must still be read anew.
    render(<CanonicalResourcesSpace/>);
    expect(screen.getByRole("list",{name:"来源列表"})).toBeVisible();
    expect(fixture.loaded).toHaveBeenCalledOnce();
    expect(fixture.core.mock.calls).toEqual([["capabilities_list"],["capabilities_list"]]);
  });
});

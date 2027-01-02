// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { WorkspaceContextMenu } from "../components/WorkspaceContextMenu";

// Object menu lifecycle, not native popup, modal confirmation or console geometry.
const confirm = vi.hoisted(()=>({request:async()=>false,dialog:null}));
vi.mock("../design-system/AaosPrimitives", () => ({useAaosConfirm:()=>confirm}));
vi.mock("../components/ConsoleWindow", () => ({useConsoleWindow:()=>null}));
const props=()=>({onPage:vi.fn(),onCompanion:vi.fn(),onInspector:vi.fn(),companionOpen:false,inspectorOpen:false});
afterEach(cleanup);

function Fixture({hidden=false,removed=false,revision="1",unrelated=false,modal=false,run,menu}: {
  hidden?:boolean; removed?:boolean; revision?:string; unrelated?:boolean; modal?:boolean;
  run:()=>void; menu:ReturnType<typeof props>;
}) {
  return <><section hidden={hidden}>
    {!removed&&<article data-context-surface="document-card" data-context-identity={JSON.stringify(["asset",revision,"fixed-sha-"+revision])}>
      <button type="button" data-context-command="read" onClick={run}>打开固定版 V{revision}</button>
    </article>}
  </section>
  <button data-unrelated={unrelated} type="button">新工作区入口</button>
  {modal&&<div role="dialog" aria-modal="true" aria-label="另一个任务"><button>新任务</button></div>}
  <WorkspaceContextMenu {...menu}/></>;
}

describe("stale object context menu lifetime",()=>{
  it("dismisses an asynchronously parked old view without stealing newly focused route",async()=>{
    const run=vi.fn(),menu=props();
    const {rerender}=render(<Fixture run={run} menu={menu}/>);
    fireEvent.contextMenu(screen.getByRole("button",{name:"打开固定版 V1"}));
    expect(screen.getByRole("menuitem",{name:"打开固定版 V1"})).toBe(document.activeElement);
    rerender(<Fixture run={run} menu={menu} hidden/>);
    const next=screen.getByRole("button",{name:"新工作区入口"});next.focus();
    await waitFor(()=>expect(screen.queryByRole("menu")).toBeNull());
    expect(document.activeElement).toBe(next);
    expect(run).not.toHaveBeenCalled();
  });
  it("closes a menu when the same retained document row is updated to a different fixed version",async()=>{
    const run=vi.fn(),menu=props();
    const {rerender}=render(<Fixture run={run} menu={menu}/>);
    const old=screen.getByRole("button",{name:"打开固定版 V1"});
    fireEvent.contextMenu(old);
    rerender(<Fixture run={run} menu={menu} revision="2"/>);
    expect(screen.getByRole("button",{name:"打开固定版 V2"})).toBe(old);
    await waitFor(()=>expect(screen.queryByRole("menu")).toBeNull());
    expect(run).not.toHaveBeenCalled();
    fireEvent.contextMenu(old);
    fireEvent.click(screen.getByRole("menuitem",{name:"打开固定版 V2"}));
    expect(run).toHaveBeenCalledOnce();
  });
  it("dismisses removed owner instead of leaving its stale labels",async()=>{
    const run=vi.fn(),menu=props();
    const {rerender}=render(<Fixture run={run} menu={menu}/>);
    fireEvent.contextMenu(screen.getByRole("button",{name:"打开固定版 V1"}));
    rerender(<Fixture run={run} menu={menu} removed/>);
    await waitFor(()=>expect(screen.queryByRole("menu")).toBeNull());
    expect(run).not.toHaveBeenCalled();
  });
  it("dismisses when another modal opens and preserves its independently assigned focus",async()=>{
    const run=vi.fn(),menu=props();
    const {rerender}=render(<Fixture run={run} menu={menu}/>);
    fireEvent.contextMenu(screen.getByRole("button",{name:"打开固定版 V1"}));
    rerender(<Fixture run={run} menu={menu} modal/>);
    const next=screen.getByRole("button",{name:"新任务"});next.focus();
    await waitFor(()=>expect(screen.queryByRole("menu")).toBeNull());
    expect(document.activeElement).toBe(next);
    expect(run).not.toHaveBeenCalled();
  });
  it("keeps same visible fixed owner across unrelated DOM updates",async()=>{
    const run=vi.fn(),menu=props();
    const {rerender}=render(<Fixture run={run} menu={menu}/>);
    fireEvent.contextMenu(screen.getByRole("button",{name:"打开固定版 V1"}));
    rerender(<Fixture run={run} menu={menu} unrelated/>);
    await Promise.resolve();
    expect(screen.getByRole("menuitem",{name:"打开固定版 V1"})).toBe(document.activeElement);
    fireEvent.keyDown(document.activeElement!,{key:"Enter"});
    expect(run).toHaveBeenCalledOnce();
  });
});

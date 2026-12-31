// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
/* Icons do not change order, focus or navigation; use their semantic placeholder in this unit. */
vi.mock("../components/AaosIcon", ()=>({ AaosIcon: ()=> <i aria-hidden="true" /> }));
import { FusionWorkspaceRail, workspaceEntryLabel } from "../components/FusionWorkspaceRail";
import { UI_PAGES, uiEntryForPage } from "../presentation/uiPages";

afterEach(cleanup);
const keys=["工作台","我的资源","资料库","学习库","研究库","AI库","协作","设置"];
const guard=()=>true;
const noarg=()=>{};
describe("mounted App rail contract, Orbit 27",()=>{
  it("uses the actual Fusion component with six destinations, one separate settings target, and intact utilities",()=>{
    const {container}=render(<FusionWorkspaceRail pageId="01" onPage={guard} onNavigation={noarg} viewTools={<button>原视图工具</button>} />);
    expect([...container.querySelectorAll("[data-nav-kind=primary]")].map(b=>b.textContent)).toEqual(keys.slice(0,6));
    expect(container.querySelectorAll("[data-nav-kind=settings]")).toHaveLength(1);
    expect(screen.getByRole("button",{name:"原视图工具"})).toBeTruthy();
    expect(screen.getByRole("button",{name:"全部页面，打开产品导航"})).toBeTruthy();
  });
  it("keeps the existing guard authoritative and uses original IDs on mouse and keyboard",()=>{
    const onPage=vi.fn<(p:string,k?:boolean)=>boolean>().mockReturnValueOnce(false).mockReturnValue(true);
    const {container,rerender}=render(<FusionWorkspaceRail pageId="02" onPage={onPage} onNavigation={noarg}/>);
    const library=screen.getByRole("button",{name:"资料库"});
    library.focus(); fireEvent.keyDown(library,{key:"ArrowRight"});
    expect(onPage.mock.calls[0]).toEqual(["06",true]);
    expect(document.activeElement).toBe(library);
    expect(container.querySelector("[aria-current]")).toBe(library);
    fireEvent.keyDown(library,{key:"ArrowRight"});
    expect(document.activeElement).toBe(screen.getByRole("button",{name:"学习库"}));
    fireEvent.click(screen.getByRole("button",{name:"研究库"}));
    expect(onPage.mock.calls[2]).toEqual(["05"]);
    rerender(<FusionWorkspaceRail pageId="05" onPage={onPage} onNavigation={noarg}/>);
    expect(container.querySelector("[aria-current]")).toBe(screen.getByRole("button",{name:"研究库"}));
  });
  it("each of 23 page IDs has one active owner including diagnostics and backstage groups",()=>{
    const {container,rerender}=render(<FusionWorkspaceRail pageId="01" onPage={guard} onNavigation={noarg}/>);
    expect(UI_PAGES).toHaveLength(23);
    for(const {id} of UI_PAGES){
      rerender(<FusionWorkspaceRail pageId={id} onPage={guard} onNavigation={noarg}/>);
      const active=container.querySelectorAll("[aria-current]");
      expect(active).toHaveLength(1);
      expect(active[0].getAttribute("data-page-id")).toBe(uiEntryForPage(id)?.pageId);
      expect(workspaceEntryLabel(id)).toBe(uiEntryForPage(id)?.label);
    }
    expect(workspaceEntryLabel("23")).toBe("我的资源");
    expect(workspaceEntryLabel("19")).toBe("设置");
  });
  it("supports native Tab and Enter through to settings without bypassing the App callback",async()=>{
    const onPage=vi.fn(guard), user=userEvent.setup();
    render(<FusionWorkspaceRail pageId="01" onPage={onPage} onNavigation={noarg}/>);
    for(const name of keys){
      await user.tab();
      expect(document.activeElement).toBe(screen.getByRole("button",{name}));
    }
    await user.keyboard("{Enter}");
    expect(onPage.mock.calls).toEqual([["19"]]);
  });
});

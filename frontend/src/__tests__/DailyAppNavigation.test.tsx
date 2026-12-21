import { expectNoUnsavedDraftDialog, stayWithUnsavedDraft } from "../test/unsavedDraftDialog";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../app/App";
vi.mock("../spaces/SpaceView", async importOriginal => {
  const actual=await importOriginal<typeof import("../spaces/SpaceView")>();
  return {...actual,SpaceView:(props:{uiPageId?:string;initialDocumentId?:string;initialLearningItemKey?:string;onOpenDocument?:(id:string)=>void;onReviewItem?:(id:string)=>void})=><section aria-label="SIMULATED navigation port"><output data-testid="page">{props.uiPageId}</output><output data-testid="document">{props.initialDocumentId}</output><output data-testid="item">{props.initialLearningItemKey}</output><button onClick={()=>props.onOpenDocument?.("doc_actual_selection")}>选择真实ID</button><button onClick={()=>props.onReviewItem?.("review_actual_key")}>复习真实key</button></section>};
});
describe("actual App navigation guard with SIMULATED child ports",()=>{
  afterEach(()=>{vi.restoreAllMocks();window.history.replaceState(null,"","#page=01");});
  it.each(["review","document","hash"])("commits the exact %s selection only after confirmation",kind=>{
    window.history.replaceState(null,"","#page=01");render(<App/>);
    act(()=>window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:"prior",dirty:true}})));
    if(kind==="hash")act(()=>{
      window.history.replaceState(null,"","#page=05");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    else fireEvent.click(screen.getByRole("button",{name:kind==="review"?"复习真实key":"选择真实ID"}));
    const dialog=screen.getByRole("alertdialog",{name:"草稿尚未保存"});
    expect(screen.getByTestId("item")).toBeEmptyDOMElement();
    expect(screen.getByTestId("document")).toBeEmptyDOMElement();
    expect(window.location.hash).toBe("#page=01");
    fireEvent.click(within(dialog).getByRole("button",{name:"仍然离开"}));
    expect(window.location.hash).toBe(kind==="hash"?"#page=05":kind==="review"?"#page=06":"#page=03");
    if(kind!=="hash")expect(screen.getByTestId(kind==="review"?"item":"document")).toHaveTextContent(kind==="review"?"review_actual_key":"doc_actual_selection");
    expectNoUnsavedDraftDialog();
  });
  it("cancels a queued target when restoration starts and never applies it to the new workspace",()=>{
    window.history.replaceState(null,"","#page=01");render(<App/>);
    act(()=>window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:"prior",dirty:true}})));
    fireEvent.click(screen.getByRole("button",{name:"选择真实ID"}));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    act(()=>window.dispatchEvent(new Event("workspace-restore-start")));
    act(()=>window.dispatchEvent(new Event("workspace-restore-finish")));
    expectNoUnsavedDraftDialog();
    expect(screen.getByTestId("document")).toBeEmptyDOMElement();
    expect(window.location.hash).toBe("#page=01");
  });
  it("opens shell tools without remounting the active surface, while the product navigation still guards dirty navigation",async()=>{
    window.history.replaceState(null,"","#page=01");render(<App/>);
    const surface = screen.getByTestId("page");
    const confirm = vi.spyOn(window,"confirm").mockReturnValue(false);
    act(()=>window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:"shell-tools-test",dirty:true}})));
    fireEvent.click(screen.getByRole("button",{name:"打开全局命令"}));
    const tools=screen.getByRole("dialog",{name:"全局命令"});
    expect(within(tools).getByRole("searchbox",{name:"搜索空间或命令"})).toBeInTheDocument();
    expect(screen.queryByLabelText("导航呈现")).not.toBeInTheDocument();
    expect(screen.getByTestId("page")).toBe(surface);
    expectNoUnsavedDraftDialog();expect(confirm).not.toHaveBeenCalled();
    await userEvent.setup().keyboard("{Escape}");
    openReader();
    stayWithUnsavedDraft();expect(confirm).not.toHaveBeenCalled();expect(surface).toHaveTextContent("01");
    expect(window.location.hash).toBe("#page=01");
  });
  it("retains a selected Document and same-page draft without resetting it through navigate",()=>{
    window.history.replaceState(null,"","#page=01");render(<App/>);
    fireEvent.click(screen.getByRole("button",{name:"选择真实ID"}));expect(screen.getByTestId("document")).toHaveTextContent("doc_actual_selection");
    const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
    act(()=>window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:"selection",dirty:true}})));
    openReader();expectNoUnsavedDraftDialog();expect(confirm).not.toHaveBeenCalled();expect(screen.getByTestId("page")).toHaveTextContent("03");
    act(()=>window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:"selection",dirty:false}})));
    fireEvent.click(within(screen.getByRole("navigation",{name:"工作区入口"})).getByRole("button",{name:"工作台"}));fireEvent.click(within(screen.getByRole("navigation",{name:"工作区入口"})).getByRole("button",{name:"资料库"}));openReader();
    expect(screen.getByTestId("document")).toHaveTextContent("doc_actual_selection");expect(window.location.hash).toBe("#page=03");
  });
  it("does not set a review target on refused, composing or restoring navigation",()=>{
    window.history.replaceState(null,"","#page=01");render(<App/>);const confirm=vi.spyOn(window,"confirm").mockReturnValue(false);
    act(()=>window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:"draft",dirty:true}})));
    fireEvent.click(screen.getByRole("button",{name:"复习真实key"}));expect(screen.getByTestId("item")).toBeEmptyDOMElement();expect(window.location.hash).toBe("#page=01");stayWithUnsavedDraft();expect(confirm).not.toHaveBeenCalled();
    act(()=>window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:"draft",dirty:false}})));
    fireEvent.compositionStart(window);fireEvent.click(screen.getByRole("button",{name:"复习真实key"}));expect(screen.getByTestId("item")).toBeEmptyDOMElement();fireEvent.compositionEnd(window);
    act(()=>window.dispatchEvent(new Event("workspace-restore-start")));fireEvent.click(screen.getByRole("button",{name:"复习真实key"}));expect(screen.getByTestId("item")).toBeEmptyDOMElement();act(()=>window.dispatchEvent(new Event("workspace-restore-finish")));
    fireEvent.click(screen.getByRole("button",{name:"复习真实key"}));expect(screen.getByTestId("item")).toHaveTextContent("review_actual_key");expect(window.location.hash).toBe("#page=06");
    act(()=>window.dispatchEvent(new CustomEvent("workspace-invalidated",{detail:{confirmed:true}})));expect(screen.getByTestId("item")).toBeEmptyDOMElement();expect(screen.getByTestId("document")).toBeEmptyDOMElement();
  });
});

function openReader() {
 if (!screen.getByTitle("更多").closest("details")!.open) fireEvent.click(screen.getByTitle("更多"));
 fireEvent.click(screen.getByRole("button",{name:"全部页面，打开产品导航"}));
 const drawer=screen.getByRole("dialog",{name:"产品导航"});
 const allPages=within(drawer).getByText("所有页面",{selector:".fusion-all-pages > summary"});
 fireEvent.click(allPages);
 fireEvent.click(allPages.parentElement!.querySelector<HTMLButtonElement>('[data-page-id="03"]')!);
}

// These shell/guard tests isolate onboarding; FirstUseGuideApp and FirstUseGuide test it directly.
vi.mock("../components/FirstUseGuide", async importOriginal => ({ ...await importOriginal<object>(), FirstUseGuide: () => null, requestFirstUseGuide: vi.fn() }));

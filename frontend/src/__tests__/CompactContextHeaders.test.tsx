import {render,screen,within,fireEvent} from "@testing-library/react";
import {expect,it,vi} from "vitest";
import userEvent from "@testing-library/user-event";
import { PageHeader, PageShell,findPageFocusHeading } from "../design-system/shell";
import { StitchSettingsSpace } from "../spaces/StitchSettingsSpace";
import { LearningLibraryTabs } from "../spaces/LearningLibraryTabs";
vi.mock("../components/BackupPanel",()=>({BackupPanel:()=>null}));
vi.mock("../components/ModelConfigurationPanel",()=>({ModelConfigurationPanel:()=> <input aria-label="本地模型草稿"/>}));
vi.mock("../components/ConfigurationPlanPanel",()=>({ConfigurationPlanPanel:()=>null}));
vi.mock("../components/UsageGuide",()=>({UsageGuidePanel:()=>null}));
vi.mock("../components/DiagnosticConsole",()=>({DiagnosticCenterTrigger:()=>null}));
function rect(element:HTMLElement){
 Object.defineProperty(element,"offsetHeight",{configurable:true,value:24});
 element.getClientRects=()=>[new DOMRect(5,5,120,24)] as unknown as DOMRectList;
}
it("puts P19's destination heading inside the current business pane without duplicating its glass; every tab stays named",async()=>{
 const user=userEvent.setup();
 render(<StitchSettingsSpace/>);
 for(const name of ["通用与外观","模型与连接","资料处理与连接","扩展与插件","数据与备份","隐私与权限","系统与诊断"]){
   await user.click(screen.getByRole("tab",{name}));
   const pane=screen.getByRole("tabpanel",{name});
   const heading=within(pane).getByRole("heading",{name,level:2});
   const row=heading.closest("[data-sideglass-compact-header]")!;
   expect(row).toHaveAttribute("data-sideglass-compact-header","navigation");
   expect(row).toHaveAttribute("data-sideglass-redundant-navigation");
   expect(row.querySelector(".optical-film")).toBeNull();
 }
});
it("keeps real return, status and object commands and gives them one parent business surface",()=>{
 const back=vi.fn();
 const {container}=render(<PageShell sideglassStage><PageHeader sideglassStage sideglassCompact="toolbar" title="固定 V1" meta="12时25分 · 待核对" actions={<button onClick={back}>返回研究</button>}/><textarea aria-label="研究草稿" defaultValue="原文"/></PageShell>);
 const header=screen.getByRole("heading",{name:"固定 V1"}).closest("[data-sideglass-compact-header]")!;
 expect(header.closest(".sideglass-stage-body")).toBe(screen.getByLabelText("研究草稿").closest(".sideglass-stage-body"));
 expect(header).not.toHaveAttribute("data-sideglass-redundant-navigation");
 expect(header.querySelector(".optical-film")).toBeNull();
 expect(within(header as HTMLElement).getByText("12时25分 · 待核对")).toBeVisible();
 fireEvent.click(within(header as HTMLElement).getByRole("button",{name:"返回研究"}));expect(back).toHaveBeenCalledOnce();
 expect(screen.getByLabelText("研究草稿")).toHaveValue("原文");
 expect(container.querySelectorAll(".sideglass-stage-body")).toHaveLength(1);
});
it("waits for the accepted page instead of focusing a visible retained research panel",()=>{
 const {container}=render(<>
   <div className="space-view" data-space-page="05" data-sideglass-active-view="true"><h2>研究主题</h2></div>
   <div className="space-view" data-space-page="23" data-sideglass-active-view="false"><h2>我的资源</h2></div>
 </>);
 const [research,assets]=screen.getAllByRole("heading");
 rect(research);rect(assets);
 expect(findPageFocusHeading(container,"23")).toBeUndefined();
 assets.parentElement!.dataset.sideglassActiveView="true";
 expect(findPageFocusHeading(container,"23")).toBe(assets);
 research.parentElement!.dataset.sideglassActiveView="false";
 expect(findPageFocusHeading(container,"05")).toBeUndefined();
 expect(findPageFocusHeading(container)).toBe(assets);
});
it("routes focus to visible work when open, keeps the business heading after closing the overlay, and retains a fallback on empty work",()=>{
 const {container}=render(<div className="space-view"><div data-sideglass-dock-frame="open"><PageHeader sideglassStage sideglassCompact="navigation" title="通用与外观" headingProps={{tabIndex:-1}}/><h3>外观</h3></div><div hidden><h3>其他保留页</h3></div></div>);
 const frame=container.querySelector("[data-sideglass-dock-frame]")!, heading=screen.getByRole("heading",{name:"通用与外观"}), body=screen.getByRole("heading",{name:"外观"});
 rect(heading);rect(body);
 expect(findPageFocusHeading(container)).toBe(body);
 expect(heading).not.toHaveAttribute("aria-hidden");
 frame.setAttribute("data-sideglass-dock-frame","closed");
 expect(findPageFocusHeading(container)).toBe(heading);
 frame.setAttribute("data-sideglass-dock-frame","open");
 body.setAttribute("hidden","");
 expect(findPageFocusHeading(container)).toBe(heading); heading.focus();expect(heading).toHaveFocus();
});
it("retains learning's actual return and mounted answer when a title repeats its selected tab",()=>{
 const back=vi.fn();const {rerender}=render(<LearningLibraryTabs page="11" active parentReturn={<button onClick={back}>返回练习来源</button>}><textarea aria-label="复述草稿" defaultValue="我的答案"/></LearningLibraryTabs>);
 const input=screen.getByRole("textbox",{name:"复述草稿"});
 const row=screen.getByRole("heading",{name:"练习与复盘"}).closest("[data-sideglass-compact-header]")!;
 expect(row).not.toHaveAttribute("data-sideglass-redundant-navigation");
 expect(row.closest(".sideglass-stage-body")).toBe(input.closest(".sideglass-stage-body"));
 fireEvent.click(screen.getByRole("button",{name:"返回练习来源"}));expect(back).toHaveBeenCalledOnce();
 rerender(<LearningLibraryTabs page="11" active><textarea aria-label="复述草稿" defaultValue="我的答案"/></LearningLibraryTabs>);
 expect(screen.getByRole("textbox",{name:"复述草稿"})).toBe(input);
 expect(row).toHaveAttribute("data-sideglass-redundant-navigation");
});
it("never parks a navigation heading with real actions/metadata or ordinary focus pages",()=>{
 render(<><PageHeader sideglassStage sideglassCompact="navigation" title="能力详情" actions={<button>返回</button>} meta="独有状态"/><PageHeader sideglassStage title="教学需求"/></>);
 expect(screen.getByRole("heading",{name:"能力详情"}).closest("[data-sideglass-compact-header]")).not.toHaveAttribute("data-sideglass-redundant-navigation");
 expect(screen.getByRole("heading",{name:"教学需求"}).closest("[data-sideglass-stage-header]")).not.toHaveAttribute("data-sideglass-compact-header");
});

it("prefers the real business heading during the first route frame before the dock marks a visible rail",()=>{
 const {container}=render(<div className="space-view"><div><nav className="aaos-secondary-rail"><button>通用与外观</button></nav><PageHeader sideglassStage sideglassCompact="navigation" title="通用与外观" headingProps={{tabIndex:-1}}/><h3>外观</h3></div></div>);
 const heading=screen.getByRole("heading",{name:"通用与外观"}),body=screen.getByRole("heading",{name:"外观"}),rail=screen.getByRole("navigation");
 rect(heading);rect(body);rect(rail);
 expect(findPageFocusHeading(container)).toBe(body);
 heading.focus();expect(heading).toHaveFocus();expect(findPageFocusHeading(container)).toBe(body);
 rail.setAttribute("hidden","");expect(findPageFocusHeading(container)).toBe(heading);
 rail.removeAttribute("hidden");body.setAttribute("hidden","");expect(findPageFocusHeading(container)).toBe(heading);
});

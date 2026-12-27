import {render,screen,fireEvent,within} from "@testing-library/react";
import {expect,it,vi} from "vitest";
import {CanonicalControlledAiSpace} from "../spaces/CanonicalControlledAiSpace";
vi.mock("../spaces/CanonicalAiAssetsSpace",()=>({CanonicalAiAssetsSpace:({workspaceHeader}:{workspaceHeader?:import("react").ReactNode})=><section><div className="tide-ai-asset-main" data-glass-surface="pane">{workspaceHeader}<div role="region" aria-label="资产与评审滚动区域"><label>资产保留草稿<input defaultValue=""/></label></div></div><div className="tide-ai-asset-inspector" data-glass-surface="pane"/></section>}));
vi.mock("../spaces/CanonicalContextSpace",()=>({CanonicalContextSpace:()=> <label>上下文保留草稿<input defaultValue=""/></label>}));
vi.mock("../spaces/CanonicalAiJourneySpace",()=>({CanonicalAiJourneySpace:()=> <p>纠正与复测</p>}));
vi.mock("../spaces/CanonicalMachineReceiptsSpace",()=>({CanonicalMachineReceiptsSpace:()=> <p>任务记录</p>}));
vi.mock("../components/CharacterMemoryPanel",()=>({CharacterMemoryPanel:()=>null}));
it("keeps a single visible current workflow label when moving between AI pages",()=>{
 const open=vi.fn();
 const ui=render(<CanonicalControlledAiSpace pageId="13" onOpenPage={open}/>);
 for(const [id,label] of [["13","项目记忆与上下文"],["14","纠正、评测与复测"],["22","任务与记录"]]){
  ui.rerender(<CanonicalControlledAiSpace pageId={id} onOpenPage={open}/>);
  expect(screen.getAllByText(label)).toHaveLength(1);
  const current=screen.getByRole("button",{name:label,current:"page"});
  expect(current).toBeVisible();fireEvent.click(current);expect(open).toHaveBeenLastCalledWith(id);
 }
});
it("shows one object editor and retains both mounted drafts while switching workspace modes",()=>{
 render(<CanonicalControlledAiSpace pageId="13" onOpenPage={vi.fn()}/>);
 const context=screen.getByLabelText("上下文保留草稿"),asset=screen.getByLabelText("资产保留草稿");
 expect(asset).toBeVisible();expect(context).not.toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:"授权上下文"}));
 expect(context).toBeVisible();expect(asset).not.toBeVisible();
 fireEvent.change(context,{target:{value:"上下文未保存内容"}});
 fireEvent.click(screen.getByRole("button",{name:"AI 资产候选"}));
 expect(context).not.toBeVisible();expect(asset).toBeVisible();
 fireEvent.change(asset,{target:{value:"资产未保存内容"}});
 fireEvent.click(screen.getByRole("button",{name:"授权上下文"}));
 expect(context).toBeVisible();expect(context).toHaveValue("上下文未保存内容");expect(asset).toHaveValue("资产未保存内容");
});

it("keeps the one real receipt return action and the retained review destination",()=>{
 const open=vi.fn(); const generic=vi.fn();
 render(<CanonicalControlledAiSpace pageId="22" onOpenPage={open} parentReturn={<button onClick={generic}>返回AI库</button>}/>);
 expect(screen.queryByRole("button",{name:"返回AI库"})).toBeNull();
 const title=screen.getByRole("heading",{name:"调用与处理历史"});
 const peer=title.closest(".sideglass-stage-body")!;
 expect(peer).toHaveAttribute("data-glass-surface","pane");
 expect(title.closest(".aaos-page-header")?.parentElement).toBe(peer);
 const back=within(peer as HTMLElement).getByRole("button",{name:"返回纠正与复测"});
 expect(screen.getAllByRole("button",{name:"返回纠正与复测"})).toHaveLength(1);
 expect(back).toBeVisible();fireEvent.click(back);
 expect(open).toHaveBeenLastCalledWith("14");expect(generic).not.toHaveBeenCalled();
});


it("keeps context commands inside its stationary peer and returns focus across the retained two modes",()=>{
 const back=vi.fn();
 render(<CanonicalControlledAiSpace pageId="13" onOpenPage={vi.fn()} parentReturn={<button onClick={back}>返回AI库</button>}/>);
 const context=screen.getByLabelText("上下文保留草稿"),asset=screen.getByLabelText("资产保留草稿");
 const assetPane=screen.getByLabelText("资产候选工作区");
 const assetHeader=within(assetPane).getByRole("heading",{name:"可复用知识资产"}).closest(".aaos-page-header");
 const assetPeer=assetPane.querySelector(".tide-ai-asset-main")!;
 expect(assetHeader?.parentElement).toBe(assetPeer);
 expect(assetPeer).toHaveAttribute("data-glass-surface","pane");
 expect(assetPane).toContainElement(assetPeer as HTMLElement);
 expect(assetHeader?.nextElementSibling).toBe(within(assetPane).getByRole("region",{name:"资产与评审滚动区域"}));
 expect(assetPane).not.toHaveAttribute("data-glass-surface");
 expect(screen.getByLabelText("AI 受控工作区")).toHaveAttribute("data-ai-assets-header","true");
 expect(screen.getAllByRole("heading",{name:"可复用知识资产"})).toHaveLength(1);
 fireEvent.change(asset,{target:{value:"资产未保存"}});
 fireEvent.click(screen.getByRole("button",{name:"授权上下文"}));
 const peer=screen.getByLabelText("授权上下文工作区");
 expect(peer).toHaveAttribute("data-glass-surface","pane");
 expect(screen.getByRole("heading",{name:"知识使用授权"}).closest(".aaos-page-header")?.parentElement).toBe(peer);
 expect(within(peer).getByRole("region",{name:"上下文滚动区域"})).toContainElement(context);
 expect(within(peer).getByRole("button",{name:"授权上下文"})).toHaveFocus();
 expect(screen.getAllByRole("button",{name:"返回AI库"})).toHaveLength(1);
 fireEvent.change(context,{target:{value:"上下文未保存"}});
 fireEvent.click(within(peer).getByRole("button",{name:"AI 资产候选"}));
 expect(screen.getByRole("button",{name:"AI 资产候选"})).toHaveFocus();
 expect(screen.getByLabelText("资产候选工作区")).toBe(assetPane);
 expect(within(assetPane).getByRole("heading",{name:"可复用知识资产"}).closest(".aaos-page-header")?.parentElement).toBe(assetPeer);
 expect(assetPane.querySelector(".tide-ai-asset-main")).toBe(assetPeer);
 expect(screen.getAllByRole("heading",{name:"可复用知识资产"})).toHaveLength(1);
 expect(asset).toHaveValue("资产未保存");
 expect(screen.getAllByRole("button",{name:"返回AI库"})).toHaveLength(1);
 fireEvent.click(screen.getByRole("button",{name:"授权上下文"}));
 expect(context).toHaveValue("上下文未保存");
 expect(within(peer).getByRole("button",{name:"授权上下文"})).toHaveFocus();
 fireEvent.click(within(peer).getByRole("button",{name:"返回AI库"}));expect(back).toHaveBeenCalledTimes(1);
});

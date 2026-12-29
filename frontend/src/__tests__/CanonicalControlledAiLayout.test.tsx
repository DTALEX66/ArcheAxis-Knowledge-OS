import {render,screen,fireEvent,within} from "@testing-library/react";
import {expect,it,vi} from "vitest";
import {CanonicalControlledAiSpace} from "../spaces/CanonicalControlledAiSpace";
vi.mock("../spaces/CanonicalAiAssetsSpace",()=>({CanonicalAiAssetsSpace:({workspaceHeader}:{workspaceHeader?:import("react").ReactNode})=><section><div className="tide-ai-asset-main" data-glass-surface="pane">{workspaceHeader}<div role="region" aria-label="资产与评审滚动区域"><label>资产保留草稿<input defaultValue=""/></label></div></div><div className="tide-ai-asset-inspector" data-glass-surface="pane"/></section>}));
vi.mock("../spaces/CanonicalContextSpace",()=>({CanonicalContextSpace:()=> <label>上下文保留草稿<input defaultValue=""/></label>}));
vi.mock("../spaces/CanonicalAiJourneySpace",()=>({CanonicalAiJourneySpace:({onTask,onOpenReceipts}:{onTask?:(id:string)=>void;onOpenReceipts?:(id:string)=>void})=> <><p>纠正与复测</p><button onClick={()=>onTask?.("background-receipt")}>模拟运行完成</button><button onClick={()=>onOpenReceipts?.("fixture-receipt")}>模拟打开指定回执</button></>}));
vi.mock("../spaces/CanonicalMachineReceiptsSpace",()=>({CanonicalMachineReceiptsSpace:({initialTaskRequest,initialTaskId,headerInParent}:{initialTaskRequest?:number;initialTaskId?:string;headerInParent?:boolean})=> <p aria-label="模拟回执请求" data-header-in-parent={headerInParent}>{initialTaskRequest}:{initialTaskId??"none"}</p>}));
vi.mock("../components/CharacterMemoryPanel",()=>({CharacterMemoryPanel:()=>null}));
function selectContext(label:string){
 const rail=screen.getByRole("navigation",{name:"AI 工作流"});
 const opener=within(rail).queryByRole("button",{name:"知识与记忆"});
 if(opener)fireEvent.click(opener);
 const types=within(rail).getByRole("group",{name:"上下文对象类型"});
 fireEvent.click(within(types).getByRole("button",{name:label}));
}
it("keeps a single current location and places task choices inside the AI drawer only",()=>{
 const open=vi.fn();
 const ui=render(<CanonicalControlledAiSpace pageId="13" onOpenPage={open}/>);
 for(const [id,label] of [["13","知识与记忆"],["14","纠正、评测与复测"],["22","任务与记录"]]){
  ui.rerender(<CanonicalControlledAiSpace pageId={id} onOpenPage={open}/>);
  const rail=screen.getByRole("navigation",{name:"AI 工作流"});
  expect(within(rail).getAllByText(label)).toHaveLength(1);
  const current=within(rail).getByRole("button",{name:label,current:id==="14"?"page":"location"});
  expect(current).toBeVisible();
  expect(rail.querySelectorAll("[aria-current]")).toHaveLength(1);
  expect(screen.queryByRole("group",{name:/上下文对象类型|任务内容类型/})).toBeNull();
  fireEvent.click(current);
  if(id==="14"){expect(open).toHaveBeenLastCalledWith(id);continue;}
  const choices=within(rail).getByRole("group",{name:id==="13"?"上下文对象类型":"任务内容类型"});
  expect(choices.closest(".aaos-rail-subdrawer")).toBeVisible();
  expect(within(choices).getByRole("button",{pressed:true,name:id==="13"?"AI 资产候选":"AI 任务记录"})).toBeVisible();
  expect(within(choices).queryByRole("button",{name:"文件夹导入批次"})).toBeNull();
  fireEvent.click(within(rail).getByRole("button",{name:"返回上一级，"+label}));
  expect(current).toHaveFocus();
 }
});
it("holds the selected AI pane until guarded navigation is accepted",()=>{
 const open=vi.fn().mockReturnValue("pending");
 const ui=render(<CanonicalControlledAiSpace pageId="14" onOpenPage={open}/>);
 selectContext("授权上下文");
 expect(open).toHaveBeenCalledWith("13",false,expect.any(Function));
 ui.rerender(<CanonicalControlledAiSpace pageId="13" onOpenPage={open}/>);
 expect(screen.getByLabelText("资产保留草稿")).toBeVisible();
 expect(screen.getByLabelText("上下文保留草稿")).not.toBeVisible();
});
it("shows one object editor and retains both mounted drafts while switching workspace modes",()=>{
 render(<CanonicalControlledAiSpace pageId="13" onOpenPage={vi.fn()}/>);
 const context=screen.getByLabelText("上下文保留草稿"),asset=screen.getByLabelText("资产保留草稿");
 expect(asset).toBeVisible();expect(context).not.toBeVisible();
 selectContext("授权上下文");
 expect(context).toBeVisible();expect(asset).not.toBeVisible();
 fireEvent.change(context,{target:{value:"上下文未保存内容"}});
 selectContext("AI 资产候选");
 expect(context).not.toBeVisible();expect(asset).toBeVisible();
 fireEvent.change(asset,{target:{value:"资产未保存内容"}});
 selectContext("授权上下文");
 expect(context).toBeVisible();expect(context).toHaveValue("上下文未保存内容");expect(asset).toHaveValue("资产未保存内容");
});

it.each(["13","14"] as const)("keeps one real receipt return action matching its accepted source %s",origin=>{
 const open=vi.fn();const generic=vi.fn();
 render(<CanonicalControlledAiSpace pageId="22" receiptReturnPage={origin} onOpenPage={open} parentReturn={<button onClick={generic}>返回AI库</button>}/>);
 const title=screen.getByRole("heading",{name:"调用与处理历史"});
 const peer=title.closest(".sideglass-stage-body")!;
 expect(peer).toHaveAttribute("data-glass-surface","pane");
 expect(title.closest(".aaos-page-header")?.parentElement).toBe(peer);
 expect(within(peer as HTMLElement).getByLabelText("模拟回执请求")).toHaveAttribute("data-header-in-parent","true");
 const label=origin==="14"?"返回纠正与复测":"返回AI库";
 expect(screen.getAllByRole("button",{name:label})).toHaveLength(1);
 expect(screen.queryByRole("button",{name:origin==="14"?"返回AI库":"返回纠正与复测"})).toBeNull();
 fireEvent.click(within(peer as HTMLElement).getByRole("button",{name:label}));
 if(origin==="14"){expect(open).toHaveBeenLastCalledWith("14");expect(generic).not.toHaveBeenCalled();}
 else{expect(generic).toHaveBeenCalledTimes(1);expect(open).not.toHaveBeenCalled();}
});


it("publishes an explicit receipt request only after the guarded navigation is accepted",()=>{
 const open=vi.fn().mockReturnValue(false);
 const ui=render(<CanonicalControlledAiSpace pageId="22" onOpenPage={open}/>);
 fireEvent.click(screen.getByRole("button",{name:"任务与记录"}));
 fireEvent.click(screen.getByRole("button",{name:"资料处理任务"}));
 expect(screen.getByRole("heading",{name:"资料处理任务"})).toHaveFocus();
 ui.rerender(<CanonicalControlledAiSpace pageId="14" onOpenPage={open}/>);
 fireEvent.click(screen.getByRole("button",{name:"模拟运行完成"}));
 expect(screen.getByLabelText("模拟回执请求")).toHaveTextContent("0:none");
 expect(open).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"模拟打开指定回执"}));
 expect(open.mock.calls[0][0]).toBe("22");
 ui.rerender(<CanonicalControlledAiSpace pageId="22" onOpenPage={open}/>);
 expect(screen.getByLabelText("模拟回执请求")).toHaveTextContent("0:none");
 expect(screen.getByRole("heading",{name:"资料处理任务"})).toBeVisible();
 ui.rerender(<CanonicalControlledAiSpace pageId="14" onOpenPage={open}/>);
 open.mockImplementation((_id:string,_keep?:boolean,accepted?:()=>void)=>{accepted?.();return true;});
 fireEvent.click(screen.getByRole("button",{name:"模拟打开指定回执"}));
 ui.rerender(<CanonicalControlledAiSpace pageId="22" onOpenPage={open}/>);
 expect(screen.getByLabelText("模拟回执请求")).toHaveTextContent("1:fixture-receipt");
 expect(screen.getByRole("heading",{name:"调用与处理历史"})).toBeVisible();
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
 selectContext("授权上下文");
 const peer=screen.getByLabelText("授权上下文工作区");
 expect(peer).toHaveAttribute("data-glass-surface","pane");
 expect(screen.getByRole("heading",{name:"知识使用授权"}).closest(".aaos-page-header")?.parentElement).toBe(peer);
 expect(within(peer).getByRole("region",{name:"上下文滚动区域"})).toContainElement(context);
 expect(within(peer).getByRole("heading",{name:"知识使用授权"})).toHaveFocus();
 expect(within(peer).queryByRole("group",{name:"上下文对象类型"})).toBeNull();
 expect(screen.getAllByRole("button",{name:"返回AI库"})).toHaveLength(1);
 fireEvent.change(context,{target:{value:"上下文未保存"}});
 selectContext("AI 资产候选");
 expect(within(assetPane).getByRole("heading",{name:"可复用知识资产"})).toHaveFocus();
 expect(within(assetPane).queryByRole("group",{name:"上下文对象类型"})).toBeNull();
 expect(screen.getByLabelText("资产候选工作区")).toBe(assetPane);
 expect(within(assetPane).getByRole("heading",{name:"可复用知识资产"}).closest(".aaos-page-header")?.parentElement).toBe(assetPeer);
 expect(assetPane.querySelector(".tide-ai-asset-main")).toBe(assetPeer);
 expect(screen.getAllByRole("heading",{name:"可复用知识资产"})).toHaveLength(1);
 expect(asset).toHaveValue("资产未保存");
 expect(screen.getAllByRole("button",{name:"返回AI库"})).toHaveLength(1);
 selectContext("授权上下文");
 expect(context).toHaveValue("上下文未保存");
 expect(within(peer).getByRole("heading",{name:"知识使用授权"})).toHaveFocus();
 expect(within(peer).queryByRole("group",{name:"上下文对象类型"})).toBeNull();
 fireEvent.click(within(peer).getByRole("button",{name:"返回AI库"}));expect(back).toHaveBeenCalledTimes(1);
});

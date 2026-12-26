import {render,screen,fireEvent} from "@testing-library/react";
import {expect,it,vi} from "vitest";
import {CanonicalControlledAiSpace} from "../spaces/CanonicalControlledAiSpace";
vi.mock("../spaces/CanonicalAiAssetsSpace",()=>({CanonicalAiAssetsSpace:()=> <label>资产保留草稿<input defaultValue=""/></label>}));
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
 const back=screen.getByRole("button",{name:"返回纠正与复测"});
 expect(back).toBeVisible();fireEvent.click(back);
 expect(open).toHaveBeenLastCalledWith("14");expect(generic).not.toHaveBeenCalled();
});

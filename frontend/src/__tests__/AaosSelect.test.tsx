import {MaterialControls} from "../components/MaterialControls";
import {baseFinish,type Finish} from "../design-system/material";
import {useState} from "react";
import {fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {expect,it,vi} from "vitest";
import {AaosSelect} from "../design-system/AaosSelect";
import {chooseRadix} from "../test/chooseRadix";
const options=[{value:"",label:"全部"},{value:"partial",label:"部分"},{value:"blocked",label:"不可选",disabled:true},{value:"missing",label:"未执行"}] as const;
it("uses actual Radix listbox/keyboard/escape and one native form value without changing on focus",async()=>{
 const changes=vi.fn();
 function Demo(){const [v,set]=useState<""|"partial"|"blocked"|"missing">("partial");return <form aria-label="真实字段"><AaosSelect label="状态" name="state" required value={v} options={options} onValueChange={x=>{changes(x);set(x);}}/></form>}
 render(<Demo/>);const trigger=screen.getByRole("combobox",{name:"状态"}),form=screen.getByRole("form",{name:"真实字段"}) as HTMLFormElement;
 expect(trigger).toHaveTextContent("部分");expect(new FormData(form).get("state")).toBe("partial");
 trigger.focus();fireEvent.keyDown(trigger,{key:"ArrowDown"});
 const list=await screen.findByRole("listbox");
 expect(within(list).getByRole("option",{name:"不可选"})).toHaveAttribute("aria-disabled","true");
 const partial=within(list).getByRole("option",{name:"部分"});
 await waitFor(()=>expect(partial).toHaveFocus());
 fireEvent.keyDown(partial,{key:"ArrowDown"});
 const missing=within(list).getByRole("option",{name:"未执行"});
 await waitFor(()=>expect(missing).toHaveFocus());expect(changes).not.toHaveBeenCalled();
 fireEvent.keyDown(missing,{key:"Escape"});
 await waitFor(()=>expect(trigger).toHaveFocus());expect(trigger).toHaveTextContent("部分");expect(changes).not.toHaveBeenCalled();
 await chooseRadix(trigger,"未执行");expect(changes.mock.calls).toEqual([["missing"]]);expect(new FormData(form).get("state")).toBe("missing");
 await chooseRadix(trigger,"全部");expect(changes.mock.calls).toEqual([["missing"],[""]]);expect(new FormData(form).get("state")).toBe("");
 expect(trigger).toHaveAttribute("aria-required","true");
});
it("disabled choice never opens or writes",()=>{
 const change=vi.fn();render(<AaosSelect label="只读" options={options} value="partial" disabled onValueChange={change}/>);
 const trigger=screen.getByRole("combobox",{name:"只读"});
 expect(trigger).toBeDisabled();fireEvent.keyDown(trigger,{key:"ArrowDown"});expect(screen.queryByRole("listbox")).toBeNull();expect(change).not.toHaveBeenCalled();
});

it("changes only the real material image fit and retains all other preview fields",async()=>{
 const original:Finish={...baseFinish,kind:"image",fit:"cover",image:"data:image/png;base64,AA==",x:42,size:122};
 const changes=vi.fn();
 function Demo(){const [v,set]=useState(original);return <MaterialControls value={v} section="背景" canvas="#f5f5f7" defaultCanvas="#f5f5f7" onRestoreDefault={vi.fn()} canvasPickerExpanded={false} onPickCanvas={vi.fn()} gradientPickerExpanded={false} onPickGradientStop={vi.fn()} change={next=>{changes(next);set(next);}}/>}
 render(<Demo/>);
 await chooseRadix(screen.getByRole("combobox",{name:"铺放"}),"平铺");
 expect(changes.mock.calls).toEqual([[{...original,fit:"tile"}]]);
 expect(screen.getByRole("slider",{name:"缩放"})).toHaveValue("122");
});

it("initial controlled empty value is a placeholder, invalid while required, and clears only on an explicit selection",async()=>{
 const changes=vi.fn();
 function Demo(){const [v,set]=useState<""|"partial"|"blocked"|"missing">("");return <form aria-label="可空固定字段"><AaosSelect label="状态" name="state" required value={v} options={options} onValueChange={x=>{changes(x);set(x);}}/></form>}
 render(<Demo/>);
 const trigger=screen.getByRole("combobox",{name:"状态"}),form=screen.getByRole("form",{name:"可空固定字段"}) as HTMLFormElement;
 expect(trigger).toHaveTextContent("全部");expect(new FormData(form).get("state")).toBe("");expect(form.checkValidity()).toBe(false);
 expect(changes).not.toHaveBeenCalled();
 await chooseRadix(trigger,"部分");expect(form.checkValidity()).toBe(true);expect(new FormData(form).get("state")).toBe("partial");
 await chooseRadix(trigger,"全部");expect(form.checkValidity()).toBe(false);expect(new FormData(form).get("state")).toBe("");
 expect(changes.mock.calls).toEqual([["partial"],[""]]);
});
it("disabled empty options have no form value, no list, and no implicit selection",()=>{
 const change=vi.fn();
 render(<form aria-label="无可选固定项"><AaosSelect label="资料" name="source" required value="" options={[]} disabled onValueChange={change}/></form>);
 const trigger=screen.getByRole("combobox",{name:"资料"}),form=screen.getByRole("form",{name:"无可选固定项"}) as HTMLFormElement;
 expect(trigger).toBeDisabled();fireEvent.keyDown(trigger,{key:"ArrowDown"});
 expect(screen.queryByRole("listbox")).toBeNull();expect(new FormData(form).has("source")).toBe(false);expect(form.checkValidity()).toBe(true);
 expect(change).not.toHaveBeenCalled();
});

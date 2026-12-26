import { useState } from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { SliderActivity } from "../components/SliderActivity";
import type { SliderProgress } from "../presentation/sliderActivity";

const slider={min:0,max:10,initial:1,htmlSha256:"a".repeat(64)};
function Harness({disabled=false}:{disabled?:boolean}){
  const [state,setState]=useState<SliderProgress>({value:5,drawn:3,paused:true});
  return <SliderActivity slider={slider} progress={state} disabled={disabled} onChange={setState}/>;
}
const drawn=()=>screen.getByRole("status",{name:"上次绘制的数值"});
const value=()=>screen.getByRole("status",{name:"当前数值"});
const sliderInput=()=>screen.getByRole("slider",{name:"当前数值"});
const paused=()=>screen.getByRole("checkbox",{name:"暂停自动绘制"});
it("keeps restored, selected, drawn and paused values separate in one labelled experiment",()=>{
  render(<Harness/>);
  const group=screen.getByRole("region",{name:"实验参数"});
  expect(within(group).getByRole("slider",{name:"当前数值"})).toHaveValue("5");
  expect(drawn()).toHaveTextContent("3");
  expect(paused()).toBeChecked();
  expect(paused().closest("label")).toHaveTextContent("暂停自动绘制");
  expect(paused().closest("label")).toHaveClass("tide-experiment-pause");
  expect(screen.getByRole("button",{name:"绘制当前数值"})).toHaveClass("aaos-button");
});
it("preserves true pause/manual draw semantics with keyboard focus and native checkbox activation",async()=>{
  render(<Harness/>);const user=userEvent.setup();
  await user.tab();expect(sliderInput()).toHaveFocus();
  await user.tab();expect(paused()).toHaveFocus();
  await user.keyboard(" ");expect(paused()).not.toBeChecked();
  fireEvent.change(sliderInput(),{target:{value:"7"}});expect(value()).toHaveTextContent("7");expect(drawn()).toHaveTextContent("7");
  await user.keyboard(" ");expect(paused()).toBeChecked();
  fireEvent.change(sliderInput(),{target:{value:"9"}});expect(value()).toHaveTextContent("9");expect(drawn()).toHaveTextContent("7");
  await user.tab();expect(screen.getByRole("button",{name:"绘制当前数值"})).toHaveFocus();
  await user.keyboard("{Enter}");expect(drawn()).toHaveTextContent("9");
});
it("keeps all actual controls disabled under the existing same operation guard",async()=>{
  render(<Harness disabled/>);
  expect(sliderInput()).toBeDisabled();expect(paused()).toBeDisabled();expect(screen.getByRole("button",{name:"绘制当前数值"})).toBeDisabled();
  await userEvent.click(paused());expect(paused()).toBeChecked();
  expect(drawn()).toHaveTextContent("3");
});

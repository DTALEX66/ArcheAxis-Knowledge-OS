import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { LearningInteractiveCourseSample, pendulumPeriod } from "../spaces/LearningInteractiveCourseSample";

it("uses first-party DOM and a small-angle model with a mass-invariant period", async () => {
  const user = userEvent.setup();
  const { container } = render(<LearningInteractiveCourseSample />);
  const sample = screen.getByRole("region", { name: "单摆互动样课" });
  expect(container.querySelector("iframe, [style], script")).toBeNull();
  const period = within(sample).getByLabelText("当前周期");
  expect(period).toHaveTextContent("2.01 秒");
  const length = within(sample).getByRole("slider",{name:"摆长"});
  fireEvent.change(length,{target:{value:".25"}});
  expect(period).toHaveTextContent("1.00 秒");
  expect(pendulumPeriod(1,9.81) / pendulumPeriod(.25,9.81)).toBeCloseTo(2);
  await user.click(within(sample).getByRole("button",{name:"重置实验"}));
  fireEvent.change(within(sample).getByRole("slider",{name:"重力加速度"}),{target:{value:"4.91"}});
  expect(period).toHaveTextContent("2.84 秒");
  await user.click(within(sample).getByRole("button",{name:"重置实验"}));
  fireEvent.change(within(sample).getByRole("slider",{name:"摆球质量"}),{target:{value:"2"}});
  expect(period).toHaveTextContent("2.01 秒");
  expect(within(sample).getByText(/仅改变质量：周期不变/)).toBeVisible();
  const play=within(sample).getByRole("button",{name:"播放"});
  play.focus();
  await user.keyboard("{Enter}");
  expect(within(sample).getByRole("button",{name:"暂停"})).toBeVisible();
  await user.keyboard("{Enter}");
  expect(play).toHaveTextContent("播放");
});

it("keeps experiment parameters and keyboard focus, gives independent wrong explanations and allows retry", async () => {
  const user=userEvent.setup();
  render(<LearningInteractiveCourseSample />);
  fireEvent.change(screen.getByRole("slider",{name:"摆长"}),{target:{value:"2"}});
  await user.click(screen.getByRole("button",{name:/完成比较，去验证/}));
  expect(screen.getByRole("heading",{name:"用实验解释你的判断"})).toHaveFocus();
  const first=screen.getByRole("group",{name:/把摆长变为 4 倍/});
  const second=screen.getByRole("group",{name:/把摆球质量增为两倍/});
  for (const [i,group,wrong,right] of [[1,first,"变为 4 倍","变为 2 倍"],[2,second,"变短","不变"]] as const){
    await user.click(within(group).getByRole("radio",{name:wrong}));
    const check=screen.getByRole("button",{name:"检验第 "+i+" 题"});
    check.focus(); await user.keyboard("{Enter}");
    expect(screen.getByText(/还不对/)).toBeVisible();
    await user.click(screen.getByRole("button",{name:"重做第 "+i+" 题"}));
    expect(within(group).getAllByRole("radio")[0]).toHaveFocus();
    await user.click(within(group).getByRole("radio",{name:right}));
    await user.click(check);
  }
  expect(screen.getByText(/本次 2 \/ 2 题已答对/)).toBeVisible();
  await user.click(screen.getByRole("button",{name:/回到实验/}));
  expect(screen.getByRole("heading",{name:"一次只改变一个变量"})).toHaveFocus();
  expect(screen.getByRole("slider",{name:"摆长"})).toHaveAttribute("aria-valuetext","2.00 m");
});

import { expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { chooseRadix } from "../test/chooseRadix";
import { CapabilityTaskIndex } from "../spaces/CapabilityTaskIndex";

it("resets the single-area compatibility task page when the status filter shrinks results", async () => {
  const onDetails = vi.fn();
  const {container} = render(<CapabilityTaskIndex query="" onDetails={onDetails}/>);
  const view = within(screen.getByRole("region", {name:"按区域与环节查找"}));
  await chooseRadix(view.getByRole("combobox", {name:"按来源筛选"}), "兼容方向");
  const expand = (label:string) => {
    const summary = view.getByText(label);
    const details = summary.closest("details")!;
    if (!details.open) fireEvent.click(summary);
    // JSDOM details activation follows browser default semantics.
    expect(details).toHaveAttribute("open");
    return within(details);
  };
  const initial = expand("知识库兼容性 · 185");
  for (let n=0;n<18;n++) fireEvent.click(initial.getByRole("button", {name:"下一页"}));
  expect(initial.getByText("19 / 31")).toBeVisible();
  fireEvent.click(view.getByRole("button", {name:/104.*已登记或部分支持/}));
  const limited = expand("知识库兼容性 · 104");
  expect(limited.getByText("1 / 18")).toBeVisible();
  expect(limited.getByRole("button", {name:"上一页"})).toBeDisabled();
  expect(limited.getByRole("button", {name:"下一页"})).toBeEnabled();
  expect(container.querySelectorAll('[data-task-id][data-direction-state="PARTIAL"]')).toHaveLength(6);
  fireEvent.click(limited.getByRole("button", {name:"下一页"}));
  expect(limited.getByText("2 / 18")).toBeVisible();
  expect(limited.getByText("2 / 18").closest(".org-step")!.querySelector("[data-task-id]")).toHaveFocus();
  fireEvent.click(view.getByRole("button", {name:/81.*未接入或未执行/}));
  const pending = expand("知识库兼容性 · 81");
  expect(pending.getByText("1 / 14")).toBeVisible();
  expect(container.querySelectorAll('[data-task-id][data-direction-state="NOT_EXECUTED"]')).toHaveLength(6);
  expect(onDetails).not.toHaveBeenCalled();
});

import {createRef} from "react";
import {fireEvent, render, screen, within} from "@testing-library/react";
import {expect, it, vi} from "vitest";
import {MachineReceiptRowButton} from "../components/MachineReceiptRowButton";

it("makes the first visible question preview part of the existing historical read button",()=>{
  const open=vi.fn(), trigger=createRef<HTMLButtonElement>();
  const label="AI 回答 1 · 未测评", preview="问题预览（前 48 字）：固定记录中的问题";
  const {rerender}=render(<MachineReceiptRowButton label={label} preview={preview}
    selected={false} onOpen={open} buttonRef={trigger}/>);
  const button=screen.getByRole("button",{name:label});
  expect(trigger.current).toBe(button);
  expect(button.firstElementChild).toHaveTextContent(preview);
  expect(button).toHaveAccessibleDescription(preview+" 列表记录 · 未核对");
  expect(button).toHaveAttribute("aria-pressed","false");
  expect(within(button).getByText(label)).toBeVisible();
  expect(within(button).getByText("列表记录 · 未核对")).toBeVisible();
  fireEvent.click(within(button).getByText(preview));
  expect(open).toHaveBeenCalledTimes(1);
  trigger.current?.focus();
  rerender(<MachineReceiptRowButton label={label} preview={preview}
    selected={true} onOpen={open} buttonRef={trigger}/>);
  expect(button).toHaveFocus();
  expect(button).toHaveAttribute("aria-pressed","true");
});

it("describes each row separately and preserves the readable fallback when no question is recorded",()=>{
  const first=vi.fn(), second=vi.fn();
  const label1="AI 回答 1 · 失败", label2="AI 任务 2 · 未测评";
  render(<>
    <MachineReceiptRowButton label={label1} preview="问题预览：第一份记录"
      selected={false} onOpen={first}/>
    <MachineReceiptRowButton label={label2} preview=""
      selected={false} onOpen={second}/>
  </>);
  const a=screen.getByRole("button",{name:label1});
  const b=screen.getByRole("button",{name:label2});
  expect(a).toHaveAccessibleDescription("问题预览：第一份记录 列表记录 · 未核对");
  expect(b).toHaveAccessibleDescription("列表记录 · 未核对");
  expect(within(b).queryByText(/问题预览/)).not.toBeInTheDocument();
  expect(within(b).getByText(label2)).toBeVisible();
  expect(a.getAttribute("aria-describedby")).not.toContain(b.getAttribute("aria-describedby")!);
  fireEvent.click(b);
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
});

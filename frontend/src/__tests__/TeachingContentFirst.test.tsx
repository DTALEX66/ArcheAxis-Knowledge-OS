import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ExternalPracticeActions } from "../components/ExternalPracticeActions";

it("keeps external practice optional, retains the choice and prepares nothing without explicit action", () => {
  const onPrepare=vi.fn();
  render(<ExternalPracticeActions items={[]} disabled={false} onPrepare={onPrepare}/>);
  const details=document.querySelector<HTMLDetailsElement>('details[aria-label="外部实践计划与文字记录"]')!;
  const summary=details.querySelector("summary")!;
  expect(details.open).toBe(false);
  expect(details.querySelector("button")).not.toBeVisible();
  expect(onPrepare).not.toHaveBeenCalled();
  fireEvent.click(summary);
  const choice=screen.getByRole("combobox",{name:"实践操作"});
  fireEvent.change(choice,{target:{value:"plan"}});
  expect(screen.getByRole("button",{name:"准备实践文字草稿"})).toBeDisabled();
  fireEvent.click(summary);
  expect(details.open).toBe(false);
  fireEvent.click(summary);
  expect(choice).toHaveValue("plan");
  fireEvent.change(choice,{target:{value:"requirement"}});
  fireEvent.click(screen.getByRole("button",{name:"准备实践文字草稿"}));
  expect(onPrepare).toHaveBeenCalledTimes(1);
  expect(onPrepare).toHaveBeenCalledWith("requirement",null);
});

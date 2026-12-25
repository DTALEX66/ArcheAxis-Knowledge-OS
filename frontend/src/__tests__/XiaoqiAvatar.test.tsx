import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { XiaoqiAvatar } from "../components/XiaoqiAvatar";
import { xiaoqiStateLabels, type XiaoqiState } from "../companion/xiaoqiAssets";

it("keeps the approved mascot identity across framing changes; bad image stays readable, never restores the old person", () => {
  const view = render(<XiaoqiAvatar state="thinking" presentation="portrait"/>);
  const image = screen.getByRole("img", { name: "知知：思考中" });
  const source = image.getAttribute("src");
  expect(source).toContain("qi-mascot-v1.png");
  expect(image.closest(".xiaoqi-avatar")).toHaveAttribute("data-art", "owner-mascot-v1");
  view.rerender(<XiaoqiAvatar state="thinking" presentation="figure"/>);
  expect(screen.getByRole("img", { name: "知知：思考中" })).toHaveAttribute("src", source);
  expect(image.closest(".xiaoqi-avatar")).toHaveAttribute("data-media", "raster-2d-still");
  fireEvent.error(image);
  expect(screen.getByRole("img", { name: "知知：思考中，图像暂不可用" })).toBeVisible();
  expect(view.container.querySelector("img")).toBeNull();
  view.rerender(<XiaoqiAvatar state="completed" presentation="avatar"/>);
  expect(screen.getByRole("img", { name: "知知：已完成" })).toHaveAttribute("src");
});

it("preserves all nine actual semantic states without claiming a new nine-expression sprite or animation", () => {
  const states = Object.keys(xiaoqiStateLabels) as XiaoqiState[];
  const view = render(<XiaoqiAvatar/>);
  const source = screen.getByRole("img", { name: "知知：待命" }).getAttribute("src");
  states.forEach((state) => {
    view.rerender(<XiaoqiAvatar state={state}/>);
    const image = screen.getByRole("img", { name: `知知：${xiaoqiStateLabels[state]}` });
    const avatar = image.closest<HTMLElement>(".xiaoqi-avatar")!;
    expect(image).toHaveAttribute("src", source);
    expect(avatar).toHaveAttribute("data-visible-state", state);
    expect(avatar).toHaveAttribute("data-media", "raster-2d-still");
    expect(avatar).toHaveAttribute("data-art","owner-mascot-v1");
    expect(avatar.style.getPropertyValue("--xiaoqi-sheet-col")).toBe("");
    expect(avatar.style.getPropertyValue("--xiaoqi-sheet-row")).toBe("");
  });
});

it("retains keyboard-accessible interaction when supplied, without adding a second image label", () => {
  const onInteract = vi.fn(); render(<XiaoqiAvatar size="sm" onInteract={onInteract}/>);
  fireEvent.click(screen.getByRole("button", { name: "与知知互动：待命" }));
  expect(onInteract).toHaveBeenCalledOnce(); expect(screen.queryByRole("img")).not.toBeInTheDocument();
});

it("uses the current AAOS mascot name and does not render the retired public name", () => {
  render(<XiaoqiAvatar state="idle"/>);
  expect(screen.getByRole("img",{name:"知知：待命"})).toBeVisible();
  expect(screen.queryByRole("img",{name:"小栖：待命"})).toBeNull();
});

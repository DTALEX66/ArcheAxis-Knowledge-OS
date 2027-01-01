import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beginFirstUseTour } from "../presentation/firstUseTour";

// Real Driver.js and adapter; only viewport geometry is simulated in jsdom.
// These tests do not perform any import, save, or model request.
let stop: (() => void) | undefined;
const mount = () => {
  document.body.innerHTML = '<button id="origin">引导入口</button><button data-guide="test-save">保存草稿</button><button id="unrelated">其他操作</button>';
  const origin = document.querySelector<HTMLButtonElement>("#origin")!;
  const target = document.querySelector<HTMLButtonElement>('[data-guide="test-save"]')!;
  const unrelated = document.querySelector<HTMLButtonElement>("#unrelated")!;
  const click = vi.fn(), route = vi.fn(), unavailable = vi.fn(), onStop = vi.fn(), onShown = vi.fn();
  target.addEventListener("click", click);
  origin.focus();
  stop = beginFirstUseTour(route, unavailable, {restore:origin, onStop, onShown,
    stages:[{page:"03", selector:'[data-guide="test-save"]', title:"写下并保存", description:"请亲手保存。", path:"资料库 › 阅读与编辑", next:"结束提示"}]});
  return {origin,target,unrelated,click,route,unavailable,onStop,onShown};
};
const waitForActive = async (target: HTMLElement) => {
  await waitFor(() => expect(document.querySelector(".driver-active-element")).toBe(target));
  expect(document.querySelector(".driver-popover-title")?.textContent).toContain("写下并保存");
};
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function (this:HTMLElement) {
    return (this.closest('[hidden],[aria-hidden="true"],[inert]') ? [] : [{width:120,height:36}]) as unknown as DOMRectList;
  });
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
});
afterEach(() => { stop?.();stop=undefined;document.body.innerHTML="";vi.restoreAllMocks(); });

it.each(["disabled", "aria-disabled"])("active guide pauses honestly when its exact target becomes %s (real Driver/jsdom geometry)", async attr => {
  const {origin,target,unrelated,click,route,unavailable,onStop,onShown} = mount();
  await waitForActive(target);
  unrelated.setAttribute(attr,"true");
  await new Promise(resolve => setTimeout(resolve,80));
  expect(document.querySelector(".driver-active-element")).toBe(target);
  expect(unavailable).not.toHaveBeenCalled();
  target.setAttribute(attr,"true");
  await waitFor(() => expect(unavailable).toHaveBeenCalledTimes(1));
  expect(unavailable.mock.calls[0]?.[0]).toContain("控件");
  expect(unavailable.mock.calls[0]?.[0]).toContain("不可用");
  expect(onStop.mock.calls).toEqual([[false]]);
  expect(document.querySelector(".driver-popover")).toBeNull();
  expect(document.activeElement).toBe(origin);
  target.removeAttribute(attr);
  await new Promise(resolve => setTimeout(resolve,80));
  expect(document.querySelector(".driver-popover")).toBeNull();
  expect(onShown.mock.calls).toEqual([[0]]);
  expect(click).not.toHaveBeenCalled();expect(route).not.toHaveBeenCalled();
});

it("a next action in the same dispatch turn cannot finish a just-disabled stage", async () => {
  const {target,click,route,unavailable,onStop} = mount();
  await waitForActive(target);
  const next = screen.getByRole("button", {name:"结束提示"});
  target.disabled = true;
  // No await between the change and the next click: the mutation observer
  // has not yet had a chance to deliver the disabled attribute.
  fireEvent.click(next);
  await waitFor(() => expect(onStop).toHaveBeenCalledTimes(1));
  expect(onStop.mock.calls).toEqual([[false]]);
  expect(unavailable).toHaveBeenCalledTimes(1);
  expect(document.querySelector(".driver-popover")).toBeNull();
  expect(click).not.toHaveBeenCalled();expect(route).not.toHaveBeenCalled();
});

import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotionCue } from "../components/MotionCue";
import type { Player } from "../components/riveFeedback";

const { mount, sync, dispose } = vi.hoisted(() => {
  const sync = vi.fn(), dispose = vi.fn();
  return { mount: vi.fn((): Player => ({ sync, dispose })), sync, dispose };
});
vi.mock("../components/riveFeedback", () => ({ mountFeedback: mount }));

describe("decorative motion", () => {
  let intersect: (value: boolean) => void;
  let preference: EventTarget & { matches: boolean };
  const disconnect = vi.fn();
  beforeEach(() => {
    preference = Object.assign(new EventTarget(), { matches: false });
    vi.stubGlobal("matchMedia", () => preference);
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: (entries: {isIntersecting:boolean}[]) => void) {
        intersect = value => callback([{isIntersecting:value}]);
      }
      observe() {}
      disconnect = disconnect;
    });
    vi.spyOn(navigator, "hardwareConcurrency", "get").mockReturnValue(8);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("only starts when visible, follows live input and releases a removed cue", async () => {
    const view = render(<MotionCue kind="feedback" phase="rest" />);
    expect(mount).not.toHaveBeenCalled();
    expect(view.container.querySelector("span")?.getAttribute("aria-hidden")).toBe("true");
    act(() => intersect(true));
    await waitFor(() => expect(mount).toHaveBeenCalledTimes(1));
    expect(view.container.querySelectorAll("canvas")).toHaveLength(1);
    view.rerender(<MotionCue kind="feedback" phase="working" />);
    view.rerender(<MotionCue kind="feedback" phase="attention" />);
    expect(sync).toHaveBeenLastCalledWith({ kind:"feedback", phase:"attention" });
    expect(mount).toHaveBeenCalledTimes(1);
    act(() => intersect(false));
    expect(dispose).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(disconnect).toHaveBeenCalled();
  });

  it("honours motion preference changes and never mounts a stale asset", async () => {
    preference.matches = true;
    const view = render(<MotionCue kind="panel" expanded={false} />);
    act(() => intersect(true));
    expect(mount).not.toHaveBeenCalled();
    const reduce = (matches: boolean) => {
      preference.matches = matches;
      preference.dispatchEvent(new Event("change"));
    };
    await act(async () => { reduce(false); reduce(true); });
    expect(mount).not.toHaveBeenCalled();
    act(() => reduce(false));
    await waitFor(() => expect(mount).toHaveBeenCalledTimes(1));
    view.rerender(<MotionCue kind="panel" expanded />);
    expect(sync).toHaveBeenCalledWith({kind:"panel",expanded:true});
    act(() => reduce(true));
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(view.container.querySelector("canvas")).toBeNull();
    expect(view.container.querySelector("svg")).toBeTruthy();
  });

  it("preserves the static glyph when the runtime is unavailable", async () => {
    mount.mockImplementationOnce(() => { throw Error("offline"); });
    const view = render(<MotionCue kind="feedback" phase="confirmed" />);
    act(() => intersect(true));
    await waitFor(() => expect(mount).toHaveBeenCalledTimes(1));
    expect(view.container.querySelector("canvas")).toBeNull();
    expect(view.container.querySelector("svg")).toBeTruthy();
  });
});

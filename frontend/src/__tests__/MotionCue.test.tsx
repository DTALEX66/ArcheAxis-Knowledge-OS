import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotionCue } from "../components/MotionCue";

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
    const cue = view.container.querySelector("span")!;
    expect(cue).toHaveAttribute("aria-hidden", "true");
    expect(cue).toHaveAttribute("data-motion","off");
    act(() => intersect(true));
    await waitFor(() => expect(cue).toHaveAttribute("data-motion","on"));
    expect(cue.querySelectorAll("svg")).toHaveLength(1);
    view.rerender(<MotionCue kind="feedback" phase="working" />);
    expect(cue).toHaveAttribute("data-state","working");
    expect(cue.querySelectorAll("circle")).toHaveLength(3);
    view.rerender(<MotionCue kind="feedback" phase="attention" />);
    expect(cue).toHaveAttribute("data-state","attention");
    expect(cue.querySelectorAll("svg")).toHaveLength(1);
    expect(cue.querySelector("canvas")).toBeNull();
    act(() => intersect(false));
    expect(cue).toHaveAttribute("data-motion","off");
    view.unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(view.container).toBeEmptyDOMElement();
  });

  it("honours motion preference changes and never mounts a stale asset", async () => {
    preference.matches = true;
    const view = render(<MotionCue kind="panel" expanded={false} />);
    act(() => intersect(true));
    expect(view.container.querySelector("span")).toHaveAttribute("data-motion","off");
    const reduce = (matches: boolean) => {
      preference.matches = matches;
      preference.dispatchEvent(new Event("change"));
    };
    await act(async () => { reduce(false); reduce(true); });
    expect(view.container.querySelector("span")).toHaveAttribute("data-motion","off");
    act(() => reduce(false));
    await waitFor(() => expect(view.container.querySelector("span")).toHaveAttribute("data-motion","on"));
    view.rerender(<MotionCue kind="panel" expanded />);
    expect(view.container.querySelector("span")).toHaveAttribute("data-state","true");
    act(() => reduce(true));
    expect(view.container.querySelector("span")).toHaveAttribute("data-motion","off");
    expect(view.container.querySelector("canvas")).toBeNull();
    expect(view.container.querySelector("svg")).toBeTruthy();
  });

  it("preserves the static glyph when the runtime is unavailable", async () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const view = render(<MotionCue kind="feedback" phase="confirmed" />);
    expect(view.container.querySelector("span")).toHaveAttribute("data-motion","off");
    expect(view.container.querySelector("span")).toHaveAttribute("data-state","confirmed");
    expect(view.container.querySelector("canvas")).toBeNull();
    expect(view.container.querySelector("svg")).toBeTruthy();
  });
});

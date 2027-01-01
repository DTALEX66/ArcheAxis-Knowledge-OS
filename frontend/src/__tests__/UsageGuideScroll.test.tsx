import { createRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UsageGuidePanel, USAGE_GUIDE_STEPS, revealUsageGuideStart } from "../components/UsageGuide";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function setup() {
  const ref = createRef<HTMLDivElement>();
  render(<div data-testid="outer"><div ref={ref} data-testid="appearance-scroll" style={{ scrollPaddingBlockStart: "12px", scrollPaddingBlockEnd: "12px" }}>
    <UsageGuidePanel scrollOwner={ref}/>
  </div></div>);
  const owner = ref.current!;
  const summary = screen.getByText("查看完整引导步骤");
  const details = summary.closest("details")!;
  const first = details.querySelector<HTMLElement>(".usage-guide-steps > li:first-child")!;
  let start = 355;
  let end = 465;
  Object.defineProperties(owner, {
    clientHeight: { value: 300, configurable: true },
    scrollHeight: { value: 1000, configurable: true },
    clientTop: { value: 0, configurable: true },
  });
  owner.scrollTop = 200;
  vi.spyOn(owner, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 100, 400, 300));
  vi.spyOn(summary, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, start - (owner.scrollTop - 200), 200, 40));
  vi.spyOn(first, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, end - 60 - (owner.scrollTop - 200), 300, 60));
  return { owner, summary, details, first, position: (s: number, e: number) => { start = s; end = e; } };
}

it("native guide opening reveals its real first row without moving summary focus or outer scroll", () => {
  const { owner, summary, details, first } = setup();
  const outer = screen.getByTestId("outer");
  outer.scrollTop = 30;
  expect(details.querySelectorAll(".usage-guide-steps > li")).toHaveLength(USAGE_GUIDE_STEPS.length);
  expect(first.textContent).toContain(USAGE_GUIDE_STEPS[0].label);
  summary.focus();
  details.open = true;
  fireEvent(details, new Event("toggle"));
  expect(owner.scrollTop).toBe(277);
  expect(first.getBoundingClientRect().bottom).toBe(388);
  expect(summary.getBoundingClientRect().top).toBeGreaterThanOrEqual(112);
  expect(document.activeElement).toBe(summary);
  expect(outer.scrollTop).toBe(30);
  details.open = false;
  fireEvent(details, new Event("toggle"));
  expect(owner.scrollTop).toBe(277);
});

it("never jumps when the first guide row is visible, the owner is wrong, or the summary would be lost", () => {
  const { owner, details, position } = setup();
  details.open = true;
  position(220, 340);
  revealUsageGuideStart(owner, details);
  expect(owner.scrollTop).toBe(200);
  const other = screen.getByTestId("outer");
  revealUsageGuideStart(document.createElement("div"), details);
  expect(other.scrollTop).toBe(0);
  position(111, 520);
  revealUsageGuideStart(owner, details);
  expect(owner.scrollTop).toBe(200);
});

import { onTestFinished } from "vitest";

type Layout = "rendered" | "zero-width" | "zero-height" | "obscured" | "multiline";

/** jsdom fixture for control flow only. No layout simulators in production or the common setup. */
export function simulateCitationLayout(selector: string, expected: string, layout: Layout, observe?: (range: Range) => void) {
  const prior = Range.prototype.getClientRects;
  const property = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
  onTestFinished(() => {
    Range.prototype.getClientRects = prior;
    if (property) Object.defineProperty(document, "elementFromPoint", property);
    else Reflect.deleteProperty(document, "elementFromPoint");
  });
  Range.prototype.getClientRects = function(this: Range) {
    const host = document.querySelector(selector);
    if (!host?.contains(this.commonAncestorContainer) || this.toString() !== expected) return prior.call(this);
    observe?.(this);
    const boxes = [new DOMRect(10, 10, layout === "zero-width" ? 0 : 24, layout === "zero-height" ? 0 : 18)];
    if (layout === "multiline") boxes.unshift(new DOMRect(34, 1, 0, 9));
    return boxes as unknown as DOMRectList;
  };
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: (x: number, y: number) =>
    layout !== "obscured" && x > 10 && x < 34 && y > 10 && y < 28 ? document.querySelector(selector) : document.body });
}

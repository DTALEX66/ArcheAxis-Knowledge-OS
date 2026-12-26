/** Keep research navigation and original receipt readers in their own scroll owners.
 * Never spread one anchor/focus operation across every scrollable ancestor. */
type Alignment = "start" | "nearest";
type LocateOptions = { align?: Alignment; rect?: DOMRect | DOMRectReadOnly };
const localSelector = ".research-stage-content,.tide-original-scroll";
const frameSelector = ".fusion-reference,.stitch-research-space";

function scrollStyle(pane: HTMLElement, axis: "x" | "y"): boolean {
  const view = pane.ownerDocument.defaultView;
  if (!view) return false;
  const css = view.getComputedStyle(pane);
  return /^(auto|scroll|overlay)$/.test(axis === "y" ? css.overflowY : css.overflowX);
}

function within(pane: HTMLElement, target: DOMRect | DOMRectReadOnly, align: Alignment) {
  const bounds = pane.getBoundingClientRect();
  const top = bounds.top + pane.clientTop + 6;
  const bottom = bounds.top + pane.clientTop + pane.clientHeight - 6;
  const left = bounds.left + pane.clientLeft + 6;
  const right = bounds.left + pane.clientLeft + pane.clientWidth - 6;
  if (scrollStyle(pane, "y") && pane.scrollHeight > pane.clientHeight) {
    if (target.top < top || target.bottom > bottom) {
      const height = bottom - top;
      const delta = align === "start" || target.height > height || target.top < top
        ? target.top - top : target.bottom - bottom;
      pane.scrollTop += delta;
    }
  }
  if (scrollStyle(pane, "x") && pane.scrollWidth > pane.clientWidth) {
    if (target.left < left) pane.scrollLeft += target.left - left;
    else if (target.right > right) pane.scrollLeft += target.width > right - left ? target.left - left : target.right - right;
  }
}

/** The full-width desktop editor owns its two inner scrollers. Narrow stacked
 * content may use one nearest real business scroller; portal content never
 * falls through into an unrelated editor or global mast. */
export function revealResearchElement(element: HTMLElement, options: LocateOptions = {}): void {
  const view = element.ownerDocument.defaultView;
  if (!view || !element.isConnected || element.closest('[hidden],[inert],[aria-hidden="true"]')) return;
  const local = element.closest<HTMLElement>(localSelector);
  const frame = element.closest<HTMLElement>(frameSelector);
  if (!frame) return;
  const target = options.rect ?? element.getBoundingClientRect();
  const align = options.align ?? "nearest";
  const frameWidth = frame.clientWidth || frame.getBoundingClientRect().width;
  const portal = frame.classList.contains("fusion-reference");
  const naturalStack = !portal && ((frameWidth > 0 && frameWidth <= 1130) || view.innerWidth < 1240 || view.innerHeight < 640);
  if (local && local.clientHeight > 0 && (scrollStyle(local, "y") || scrollStyle(local, "x"))) {
    within(local, target, align);
    // A bounded active pane is authoritative; do not continue up the ancestor
    // chain even if content is longer than its visible area.
    if (!naturalStack || local.scrollHeight > local.clientHeight || local.scrollWidth > local.clientWidth) return;
    const current = element.getBoundingClientRect();
    if (current.top >= 0 && current.bottom <= view.innerHeight) return;
  }
  if (portal) {
    if (frame.clientHeight > 0) within(frame, element.getBoundingClientRect(), align);
    return;
  }
  if (!naturalStack) return;
  const owners = [frame, frame.closest<HTMLElement>(".dock-business-host"), frame.closest<HTMLElement>(".app-center")];
  const owner = owners.find(pane => pane && pane.clientHeight > 0 && scrollStyle(pane, "y") && pane.scrollHeight > pane.clientHeight);
  if (owner) within(owner, element.getBoundingClientRect(), align);
}

export function focusResearchTarget(element: HTMLElement | null | undefined): void {
  if (!element?.isConnected || element.closest('[hidden],[inert],[aria-hidden="true"]')) return;
  revealResearchElement(element, { align: "start" });
  element.focus({ preventScroll: true });
}

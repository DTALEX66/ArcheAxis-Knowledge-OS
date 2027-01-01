export type WorkspaceFocusTarget = HTMLElement | SVGElement;
/** Native HTML controls and SVG graph nodes share the browser focus contract. */
export function isWorkspaceFocusTarget(element: Element | null): element is WorkspaceFocusTarget {
  return element instanceof HTMLElement || element instanceof SVGElement;
}

/** Retained views and collapsed menu items aren't valid keyboard targets. */
function visibleTarget(element: WorkspaceFocusTarget | null): WorkspaceFocusTarget | null {
  if (!element?.isConnected || element.closest('[hidden],[inert],[aria-hidden="true"]')) return null;
  let target = element;
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement && !node.open) {
      const summary = node.querySelector<HTMLElement>(":scope > summary");
      if (!summary) return null;
      if (!summary.contains(target)) target = summary;
    }
  }
  if (target.matches(":disabled")) return null;
  for (let node: Element | null = target; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return null;
  }
  return target;
}

export function focusVisibleTarget(preferred: WorkspaceFocusTarget | null, fallback: WorkspaceFocusTarget | null): void {
  // document.activeElement defaults to body when there is no meaningful opener.
  // A visible node is not necessarily focusable (for example after a view changes).
  const restore = (element: WorkspaceFocusTarget | null): boolean => {
    const target = visibleTarget(element);
    if (!target || target.closest('[aria-disabled="true"]') || target === target.ownerDocument.body || target === target.ownerDocument.documentElement) return false;
    try { target.focus(); } catch { return false; }
    return target.ownerDocument.activeElement === target || target.matches(":focus");
  };
  if (!restore(preferred) && fallback !== preferred) restore(fallback);
}

/** Workspace shortcuts must not operate underneath a modal. */
export function workspaceDialogOpen(): boolean {
  return [...document.querySelectorAll<HTMLElement>('[role="dialog"],[role="alertdialog"],dialog[open]')]
    .some(dialog => visibleTarget(dialog) === dialog);
}

/** Retained views and collapsed menu items aren't valid keyboard targets. */
function visibleTarget(element: HTMLElement | null): HTMLElement | null {
  if (!element?.isConnected || element.closest('[hidden],[inert],[aria-hidden="true"]')) return null;
  let target = element;
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement && !node.open) {
      const summary = node.querySelector<HTMLElement>(":scope > summary");
      if (!summary) return null;
      if (!summary.contains(target)) target = summary;
    }
  }
  if (target.matches(":disabled")) return null;
  for (let node: HTMLElement | null = target; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return null;
  }
  return target;
}

export function focusVisibleTarget(preferred: HTMLElement | null, fallback: HTMLElement | null): void {
  // document.activeElement defaults to body when there is no meaningful opener.
  // A visible node is not necessarily focusable (for example after a view changes).
  const restore = (element: HTMLElement | null): boolean => {
    const target = visibleTarget(element);
    if (!target || target === target.ownerDocument.body || target === target.ownerDocument.documentElement) return false;
    target.focus();
    return target.ownerDocument.activeElement === target || target.matches(":focus");
  };
  if (!restore(preferred) && fallback !== preferred) restore(fallback);
}

/** Workspace shortcuts must not operate underneath a modal. */
export function workspaceDialogOpen(): boolean {
  return [...document.querySelectorAll<HTMLElement>('[role="dialog"],[role="alertdialog"],dialog[open]')]
    .some(dialog => visibleTarget(dialog) === dialog);
}

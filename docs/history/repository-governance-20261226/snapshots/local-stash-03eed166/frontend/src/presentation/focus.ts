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
  (visibleTarget(preferred) ?? visibleTarget(fallback))?.focus();
}

/** Workspace shortcuts must not operate underneath a modal. */
export function workspaceDialogOpen(): boolean {
  return [...document.querySelectorAll<HTMLElement>('[role="dialog"],[role="alertdialog"],dialog[open]')]
    .some(dialog => visibleTarget(dialog) === dialog);
}

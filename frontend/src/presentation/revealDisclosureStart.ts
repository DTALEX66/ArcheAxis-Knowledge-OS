/** Reveal a disclosure's first meaningful row/action in its actual scroll
 * owner. Do not move focus, scroll another pane, or jump when closed/already
 * visible. Keep the whole summary in view; an exceptionally large first
 * child remains normally scrollable. */
export function revealDisclosureStart(owner: HTMLElement, details: HTMLDetailsElement, first: HTMLElement): void {
  if (!details.open || !owner.contains(details) || !details.contains(first) || owner.clientHeight === 0 || owner.scrollHeight <= owner.clientHeight) return;
  const summary = details.querySelector<HTMLElement>(":scope > summary");
  if (!summary) return;
  const start = owner.getBoundingClientRect().top + owner.clientTop;
  const end = start + owner.clientHeight;
  const style = getComputedStyle(owner);
  const paddingStart = Number.parseFloat(style.scrollPaddingBlockStart) || 0;
  const paddingEnd = Number.parseFloat(style.scrollPaddingBlockEnd) || 0;
  const needed = Math.ceil(first.getBoundingClientRect().bottom - end + paddingEnd);
  const keepSummary = Math.floor(summary.getBoundingClientRect().top - start - paddingStart);
  const available = owner.scrollHeight - owner.clientHeight - owner.scrollTop;
  const step = Math.min(needed, keepSummary, available);
  if (step > 0) owner.scrollTop += step;
}

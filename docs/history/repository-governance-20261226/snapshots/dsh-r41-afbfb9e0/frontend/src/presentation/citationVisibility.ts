/** A CURRENT anchor verifies bytes. Measure the exact text, never the padded host or line union. */
function citationRects(range: Range) {
  return Array.from(range.getClientRects?.() ?? []).filter(rect =>
    rect.width > 0 && rect.height > 0 &&
    [rect.left, rect.right, rect.top, rect.bottom, rect.width, rect.height].every(Number.isFinite));
}

export function citationSurface(host: HTMLElement) {
  return host.isConnected && !host.closest('[hidden],[inert],[aria-hidden="true"]') &&
    host.checkVisibility?.({checkOpacity:true, checkVisibilityCSS:true}) !== false;
}

/** Scroll only this original's containers, from the text out to its own pane. */
export function revealCitation(host: HTMLElement, range: Range) {
  const view=host.ownerDocument.defaultView;
  if (!view || !citationSurface(host) || !host.contains(range.commonAncestorContainer)) return;
  const limit=host.closest(".dock-business-host,.fusion-reference,.app-center")
    ?? host.closest(".stitch-reader-page,.stitch-research-space") ?? host;
  for (let pane: HTMLElement | null=host; pane; pane=pane.parentElement) {
    if (pane.clientHeight && pane.scrollHeight>pane.clientHeight && /^(auto|scroll|overlay)$/.test(view.getComputedStyle(pane).overflowY)) {
      // Each inner scroll changes the viewport coordinates for the next ancestor.
      const lines=citationRects(range), first=lines[0];
      if (!first) return;
      const height=Math.min(pane.clientHeight, Math.max(first.height,lines[lines.length-1].bottom-first.top));
      const offset=first.top-pane.getBoundingClientRect().top-pane.clientTop;
      if (offset<0 || offset+height>pane.clientHeight)
        pane.scrollTop+=offset-(pane.clientHeight-height)/3;
    }
    if (pane===limit) break;
  }
}

export function visibleCitation(host: HTMLElement, range: Range, quote: string, selection?: Selection | null): boolean {
  const doc = host.ownerDocument, view = doc.defaultView;
  if (!view || !citationSurface(host) || !host.contains(range.commonAncestorContainer) ||
      !quote || range.collapsed || range.toString() !== quote) return false;

  // In the reader the browser selection must still belong to this exact occurrence.
  if (selection !== undefined) {
    if (!selection || selection.isCollapsed || selection.rangeCount !== 1 || !selection.toString()) return false;
    const actual = selection.getRangeAt(0);
    if (actual.startContainer !== range.startContainer || actual.startOffset !== range.startOffset ||
        actual.endContainer !== range.endContainer || actual.endOffset !== range.endOffset) return false;
  }

  // A long, wrapped excerpt need only have one unobscured line in the viewport.
  return citationRects(range).some(box => {
    const left = Math.max(0, box.left), right = Math.min(view.innerWidth, box.right);
    const top = Math.max(0, box.top), bottom = Math.min(view.innerHeight, box.bottom);
    return right > left && bottom > top && doc.elementFromPoint?.((left + right) / 2, (top + bottom) / 2) === host;
  });
}

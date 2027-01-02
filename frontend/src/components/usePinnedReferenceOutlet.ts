import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { ObjectReference } from "../api/generated/research-contract";
import {copyReaderReference} from "../presentation/readerView";
import { focusVisibleTarget, isWorkspaceFocusTarget, type WorkspaceFocusTarget } from "../presentation/focus";

export type OpenPinnedReference = (reference: ObjectReference | null, expectedDocumentSha?: string) => void;
type ReferenceVisit = { scope: string; generation: number; sequence: number; reference: ObjectReference; expectedDocumentSha?: string; opener: WorkspaceFocusTarget | null };

/** A single right-side reader owns one accepted workspace/view visit. It never
 * becomes a second document session or re-resolves a fixed version. */
export function usePinnedReferenceOutlet(scope: string, enabled: boolean) {
  const currentScope = useRef({ scope, enabled, generation: 0 });
  if(currentScope.current.scope!==scope || currentScope.current.enabled!==enabled)
    currentScope.current={scope,enabled,generation:currentScope.current.generation+1};
  const generation=currentScope.current.generation;
  const current = useRef<ReferenceVisit | null>(null);
  const counter = useRef(0);
  const returnFocus = useRef<ReferenceVisit | null>(null);
  const [visit, setVisit] = useState<ReferenceVisit | null>(null);
  const visible = enabled && visit?.scope === scope && visit.generation===generation ? visit : null;

  const dismiss = useCallback((restoreFocus = false) => {
    const prior = current.current;
    if (!prior) return;
    const focusInReader = document.activeElement?.closest('[data-pinned-reference-host="true"]');
    returnFocus.current = restoreFocus && focusInReader ? prior : null;
    current.current = null;
    setVisit(null);
  }, []);

  useLayoutEffect(() => {
    const item = current.current;
    if (item && (!enabled || item.scope !== scope || item.generation !== generation)) {
      current.current = null;
      returnFocus.current = null;
      setVisit(null);
    }
    const origin = returnFocus.current;
    returnFocus.current = null;
    if (origin && enabled && origin.scope === scope && origin.generation === generation && !current.current)
      focusVisibleTarget(origin.opener, document.querySelector<HTMLElement>('.command-trigger'));
  }, [enabled, scope, generation, visit]);

  const open = useCallback((reference: ObjectReference | null, expectedDocumentSha?: string): boolean => {
    // Retained or delayed business callbacks must not reopen an old visit.
    const latest = currentScope.current;
    if (!latest.enabled || latest.scope !== scope || latest.generation!==generation) return false;
    if (!reference) { dismiss(true); return true; }
    const focus = document.activeElement;
    const opener = isWorkspaceFocusTarget(focus) && !focus.closest('[data-pinned-reference-host="true"]') ?
      focus : current.current?.opener ?? null;
    returnFocus.current = null;
    const next: ReferenceVisit = { scope,generation, sequence: ++counter.current, reference:copyReaderReference(reference), expectedDocumentSha, opener };
    current.current = next;
    setVisit(next);
    return true;
  }, [scope, generation, dismiss]);

  function follow(sequence: number, reference: ObjectReference) {
    const previous = current.current, latest = currentScope.current;
    if (!previous || previous.sequence !== sequence || !latest.enabled || previous.scope !== latest.scope || previous.generation !== latest.generation) return;
    // The newly selected source has its own fixed identity; a document SHA
    // from a prior search cannot be carried over to another object.
    const next = { ...previous, reference:structuredClone(reference), expectedDocumentSha: undefined, sequence: ++counter.current };
    current.current = next;
    setVisit(next);
  }

  return { visible, open, dismiss, follow };
}

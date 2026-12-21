import { createContext, lazy, Suspense, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import "./learning-library-tabs.css";

// Retained children share the tab's actual visibility. Returning to a
// retained question rechecks access even without a new page identifier.
export const LearningContentVisible = createContext(true);

const InteractiveSample = lazy(() => import("./LearningInteractiveCourseSample").then(module => ({ default: module.LearningInteractiveCourseSample })));
const LearningKnowledge = lazy(() => import("./LearningKnowledge"));
const tabs = [
  { id: "knowledge", label: "知识" },
  { id: "continue", label: "继续学习", page: "06" },
  { id: "courses", label: "课程", page: "07" },
  { id: "interactive", label: "互动课件" },
  { id: "practice", label: "练习与复盘", page: "11" },
] as const;
type Tab = typeof tabs[number];
type TabId = Tab["id"];

export function isLearningLibraryPage(page?: string): boolean {
  return page === "06" || page === "07" || page === "11" || page === "12";
}

export function LearningLibraryTabs({ page, active, activationRevision, openPage, children }: {
  page: string;
  active: boolean;
  activationRevision?: number;
  openPage?: (id: string, keepRailFocus?: boolean, onAccepted?: () => void, stillCurrent?: () => boolean) => boolean | void | "pending";
  children: ReactNode;
}) {
  const normal = page === "07" ? "courses" : page === "11" || page === "12" ? "practice" : "continue";
  const [localTab, setLocalTab] = useState<"knowledge" | "interactive" | null>(null);
  const [focusable, setFocusable] = useState<TabId | null>(null);
  const selected = localTab ?? normal;
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const tabFocus = useRef<Record<string, HTMLButtonElement | null>>({});
  const transition = useRef(0);

  useLayoutEffect(() => {
    transition.current++;
    setLocalTab(null);
    setFocusable(null);
  }, [page, active, activationRevision]);

  function onKeys(event: KeyboardEvent<HTMLButtonElement>, current: number) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    let next: number;
    switch (event.key) {
      case "ArrowRight": next = (current + 1) % tabs.length; break;
      case "ArrowLeft": next = (current + tabs.length - 1) % tabs.length; break;
      case "Home": next = 0; break;
      case "End": next = tabs.length - 1; break;
      default: return;
    }
    event.preventDefault();
    setFocusable(tabs[next].id);
    tabFocus.current[tabs[next].id]?.focus();
  }

  function choose(tab: Tab) {
    if (!active) return;
    const ticket = ++transition.current;
    if (tab.id === "interactive" || tab.id === "knowledge") { setLocalTab(tab.id); return; }
    if (tab.id === normal) { setLocalTab(null); return; }
    const previous = document.activeElement;
    const focus = () => {
      // Wait until the requested view is painted, and never steal focus from an
      // object-level handoff or from an unrelated control the user has reached.
      let checks = 0;
      const move = () => {
        const current = document.activeElement;
        // After accepting the leave prompt the dialog releases focus after
        // the route commit. Do not leave the keyboard on a detached trigger.
        if (current?.closest('[role="alertdialog"]') || document.querySelector('[role="alertdialog"][data-state="open"]')) {
          if (++checks < 32) requestAnimationFrame(move);
          return;
        }
        if (current && current !== previous && current !== document.body && !current.closest("[data-learning-library-tabs]")) return;
        if (current?.matches("[role=tab]") && current !== previous) return;
        const visible = [...document.querySelectorAll<HTMLButtonElement>('[data-learning-library-tab="' + tab.id + '"][aria-selected="true"]')]
          .find(button => button.getClientRects().length > 0 && !button.closest("[hidden], [inert], [aria-hidden=true]"));
        if (visible) {
          visible.focus({ preventScroll: true });
          visible.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        } else if (++checks < 32) requestAnimationFrame(move);
      };
      requestAnimationFrame(move);
    };
    // A denied/pending navigation never changes the visible tab or editor.
    openPage?.(tab.page, false, focus, () => transition.current === ticket);
  }

  return <section className="aaos-learning-library-tabs" aria-label="学习库内容" data-learning-library-tabs>
    <div className="aaos-learning-tablist" role="tablist" aria-label="学习库功能" ref={list}
      onBlur={event => { if (!list.current?.contains(event.relatedTarget)) setFocusable(null); }}>
      {tabs.map((tab, index) => <button key={tab.id} type="button" role="tab" id={id + "-" + tab.id}
        aria-selected={selected === tab.id} aria-controls={id + "-panel"} tabIndex={(focusable ?? selected) === tab.id ? 0 : -1}
        data-learning-library-tab={tab.id} ref={button => { tabFocus.current[tab.id] = button; }}
        onKeyDown={event => onKeys(event, index)} onClick={() => choose(tab)}>{tab.label}</button>)}
    </div>
    <div role="tabpanel" id={id + "-panel"} aria-labelledby={id + "-" + selected} tabIndex={0}>
      <LearningContentVisible.Provider value={active && !localTab}>
        <div hidden={!!localTab}>{children}</div>
      </LearningContentVisible.Provider>
      {localTab === "knowledge" && active && <Suspense fallback={<p role="status">正在打开知识…</p>}>
        <LearningKnowledge openLibrary={openPage ? () => openPage("02") : undefined}/>
      </Suspense>}
      {localTab === "interactive" && active && <Suspense fallback={<p role="status">正在打开内置课件…</p>}><InteractiveSample /></Suspense>}
    </div>
  </section>;
}

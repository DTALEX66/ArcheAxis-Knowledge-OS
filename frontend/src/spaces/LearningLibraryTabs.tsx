import { PageHeader, RailBranch, SecondaryRail } from '../design-system/shell';
import {GlassSurface} from '../design-system/GlassSurface';
import { createContext, lazy, Suspense, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { BookOpen, GraduationCap, History, MonitorPlay, ListChecks, Network, PanelsTopLeft, NotebookPen, Presentation, PackageCheck } from "lucide-react";
import "./learning-library-tabs.css";

// Retained children share the tab's actual visibility. Returning to a
// retained question rechecks access even without a new page identifier.
export const LearningContentVisible = createContext(true);
// Reuse the actual knowledge tab from an empty practice list, even when the
// navigation rail is tucked away. The retained list is the return target.
export const PracticeKnowledge = createContext<((source:HTMLButtonElement)=>void)|undefined>(undefined);

const InteractiveCatalog = lazy(() => import("./LearningInteractiveCatalog").then(module => ({ default: module.LearningInteractiveCatalog })));
import type { InteractiveSceneTarget } from "../presentation/openMaicSceneReader";
const LearningKnowledge = lazy(() => import("./LearningKnowledge"));
/* The learning pages share one title line. The tab body keeps its own
   section headings; the page itself is named once, here. */
const pageTitles: Record<string, string> = {
  "06": "学习路径",
  "07": "课程与视觉教学",
  "11": "练习与复盘",
  "12": "反馈与修订", "04": "双链与图谱", "21": "画布与视觉表达",
};
const tabs = [
  { id: "continue", Icon: History, label: "继续学习", page: "06" },
  { id: "knowledge", Icon: BookOpen, label: "知识" },
  { id: "courses", Icon: GraduationCap, label: "课程", page: "07" },
  { id: "interactive", Icon: MonitorPlay, label: "互动课件" },
  { id: "practice", Icon: ListChecks, label: "练习与复盘", page: "11" },
  { id: "canvas", Icon: PanelsTopLeft, label: "画布与表达", page: "21" },
  { id: "graph", Icon: Network, label: "双链与图谱", page: "04" },
] as const;
type Tab = typeof tabs[number];
type TabId = Tab["id"];

export function isLearningLibraryPage(page?: string): boolean {
  return page === "21" || page === "04" || page === "06" || page === "07" || page === "11" || page === "12";
}

export function LearningLibraryTabs({ page, active, activationRevision, openPage, onOpenInteractiveScene, onPractice, parentReturn, contentOwnsHeader=false, workspaceLabel="学习库", contextRail, children }: {
  page: string;
  active: boolean;
  activationRevision?: number;
  openPage?: (id: string, keepRailFocus?: boolean, onAccepted?: () => void, stillCurrent?: () => boolean) => boolean | void | "pending";
  onOpenInteractiveScene?: (target:InteractiveSceneTarget, accepted:()=>void, stillCurrent:()=>boolean) => boolean|void|"pending";
  onPractice?: (key:string)=>void;
  parentReturn?: ReactNode;
  workspaceLabel?:string; contextRail?:ReactNode;
  /** Content supplies the real header; local learning tabs still own the wrapper header. */
  contentOwnsHeader?: boolean;
  children: ReactNode;
}) {
  const normal = page === "21" ? "canvas" : page === "04" ? "graph" : page === "07" ? "courses" : page === "11" || page === "12" ? "practice" : "continue";
  const [selection, setLocalTab] = useState<"knowledge" | "interactive" | "practice-knowledge" | null>(null);
  const fromPractice = selection==="practice-knowledge";
  const localTab = fromPractice ? "knowledge" : selection;
  const [focusable, setFocusable] = useState<TabId | null>(null);
  const selected = localTab ?? normal;
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const tabFocus = useRef<Record<string, HTMLButtonElement | null>>({});
  const transition = useRef(0);
  const practiceSource = useRef<HTMLButtonElement | null>(null);
  const practiceBack = useRef<HTMLButtonElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    transition.current++;
    practiceSource.current=null;
    setLocalTab(null);
    setFocusable(null);
    return ()=>{transition.current++;};
  }, [page, active, activationRevision]);

  useLayoutEffect(()=>{
    const source=practiceSource.current;
    if(!source||!active)return;
    if(localTab==="knowledge")practiceBack.current?.focus();
    else if(!localTab){
      practiceSource.current=null;
      if(source.isConnected&&!source.disabled)source.focus();
      if(document.activeElement!==source)panel.current?.focus();
    }
  },[localTab,active]);
  function openPracticeKnowledge(source:HTMLButtonElement){
    if(!active)return;
    transition.current++;
    practiceSource.current=source;
    setLocalTab("practice-knowledge");
  }
  function returnToPractice(){
    transition.current++;
    setLocalTab(null);
  }

  function onKeys(event: KeyboardEvent<HTMLButtonElement>, current: number) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    let next: number;
    switch (event.key) {
      case "ArrowDown": case "ArrowRight": next = (current + 1) % tabs.length; break;
      case "ArrowUp": case "ArrowLeft": next = (current + tabs.length - 1) % tabs.length; break;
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
    if(!("page" in tab)||tab.id===normal)practiceSource.current=null;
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
        if (current && current !== previous && current !== document.body && !current.closest("[data-learning-library-tabs]")&&!list.current?.contains(current)) return;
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

  return <section className="aaos-learning-library-tabs" aria-label={workspaceLabel+"内容"} data-learning-library-tabs>
    {contextRail??<SecondaryRail className="aaos-learning-rail" title="学习库" label="学习库导航">
    <div className="aaos-learning-tablist" role="tablist" aria-orientation="vertical" aria-label="学习库功能" ref={list}
      onBlur={event => { if (!list.current?.contains(event.relatedTarget)) setFocusable(null); }}>
      {tabs.map((tab, index) => <button key={tab.id} type="button" role="tab" id={id + "-" + tab.id}
        className="aaos-rail-item"
        aria-selected={selected === tab.id} aria-controls={id + "-panel"} tabIndex={(focusable ?? selected) === tab.id ? 0 : -1}
        data-learning-library-tab={tab.id} ref={button => { tabFocus.current[tab.id] = button; }}
        onKeyDown={event => onKeys(event, index)} onClick={() => choose(tab)}><tab.Icon size={18} aria-hidden/><span className="aaos-rail-label">{tab.label}</span></button>)}
    </div>
      {openPage && <RailBranch label="学习内容与进阶编辑" icon={NotebookPen}>
        <div className="aaos-rail-list">
        <button type="button" className="aaos-rail-item" onClick={()=>openPage("08")}><NotebookPen size={18} aria-hidden/><span className="aaos-rail-label">学习目标与资料</span></button>
        <button type="button" className="aaos-rail-item" onClick={()=>openPage("09")}><Presentation size={18} aria-hidden/><span className="aaos-rail-label">讲解方案与预览</span></button>
        <button type="button" className="aaos-rail-item" onClick={()=>openPage("10")}><PackageCheck size={18} aria-hidden/><span className="aaos-rail-label">学习内容与版本</span></button>
        </div>
      </RailBranch>}
    </SecondaryRail>}
    <div ref={panel} role="tabpanel" id={id + "-panel"} aria-labelledby={contextRail?undefined:id + "-" + selected} aria-label={contextRail?pageTitles[page]:undefined} tabIndex={0}
      onKeyDown={event=>{
        if(!active||!fromPractice||event.key!=="Escape"||event.defaultPrevented||event.nativeEvent.isComposing||
          (event.target as HTMLElement).closest("dialog,[role=dialog],input,textarea,select,[contenteditable]"))return;
        event.stopPropagation();event.preventDefault();returnToPractice();
      }}>
      <GlassSurface as="section" material="pane" lens={false} className="sideglass-stage-body sideglass-learning-body">
      {(!contentOwnsHeader||localTab)&&<PageHeader sideglassStage sideglassCompact={localTab||page==="04"||page==="11"?"navigation":"toolbar"} eyebrow={workspaceLabel} title={localTab==="knowledge"?"知识":localTab==="interactive"?"互动课件":pageTitles[page]??"学习库"}
        actions={fromPractice && active ? <>
          <button type="button" ref={practiceBack} className="learning-back" onClick={returnToPractice}>
            <span aria-hidden>‹</span> {page==="12"?"返回反馈与修订":"返回练习与复盘"}
          </button>
          {parentReturn}
        </> : parentReturn}/>}
      <LearningContentVisible.Provider value={active && !localTab}>
        <PracticeKnowledge.Provider value={normal==="practice" && active && onPractice ? openPracticeKnowledge : undefined}>
          <div hidden={!!localTab}>{children}</div>
        </PracticeKnowledge.Provider>
      </LearningContentVisible.Provider>
      {localTab === "knowledge" && active && <Suspense fallback={<p role="status">正在打开知识…</p>}>
        <LearningKnowledge openLibrary={openPage ? () => openPage("02") : undefined} onPractice={onPractice}/>
      </Suspense>}
      {localTab === "interactive" && active && <Suspense fallback={<p role="status">正在打开互动课件目录…</p>}><InteractiveCatalog onCourses={openPage?()=>choose(tabs.find(t=>t.id==="courses")!):undefined} onOpen={onOpenInteractiveScene ? (target,scopeCurrent)=>{
        const ticket=++transition.current;
        onOpenInteractiveScene(target,()=>{if(transition.current===ticket)setLocalTab(null);},()=>transition.current===ticket&&scopeCurrent());
      } : undefined}/></Suspense>}
      </GlassSurface>
    </div>
  </section>;
}

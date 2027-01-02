import { GlassSurface } from "../design-system/GlassSurface";
import { ProjectHandoffReader } from "./ProjectHandoffReader";
import { Fragment, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AaosIcon, type AaosIconName } from "./AaosIcon";
import { UI_DAILY_ENTRY_POINTS, UI_FIXED_ENTRY_POINTS, uiEntryForPage } from "../presentation/uiPages";

const railIcons: Readonly<Record<string, AaosIconName>> = {
  "01": "Home", "23": "LayoutGrid", "02": "Folder", "06": "Knowledge", "05": "Research", "13": "Sparkles", "19": "Settings",
};
export const workspaceRailEntries = [...UI_DAILY_ENTRY_POINTS, ...UI_FIXED_ENTRY_POINTS].map(entry => ({
  page: entry.pageId, label: entry.label, icon: railIcons[entry.pageId] ?? "Home",
  kind: entry.pageId === "19" ? "settings" : "primary",
}));

export function workspaceEntryLabel(pageId?:string) {
  // The global location names the active library. The page owns its task title.
  return uiEntryForPage(pageId ?? "")?.label;
}

/** A single viewport for the existing live directory carrier. Its geometry,
 * not a duplicated list of route data, owns the scroll cues. */
function DirectoryScroll({children, collapsed}: {children:ReactNode; collapsed:boolean}) {
  const viewport=useRef<HTMLDivElement>(null), content=useRef<HTMLDivElement>(null);
  const [edges,setEdges]=useState({above:false,below:false});
  useLayoutEffect(()=>{
    const element=viewport.current;
    if(!element)return;
    const update=()=>{
      const maximum=Math.max(0,element.scrollHeight-element.clientHeight);
      const above=!collapsed&&element.scrollTop>1,below=!collapsed&&maximum-element.scrollTop>1;
      setEdges(previous=>previous.above===above&&previous.below===below?previous:{above,below});
    };
    const observer=typeof ResizeObserver==="undefined"?undefined:new ResizeObserver(update);
    observer?.observe(element);
    if(content.current)observer?.observe(content.current);
    element.addEventListener("scroll",update,{passive:true});
    window.addEventListener("resize",update);
    update();
    return()=>{observer?.disconnect();element.removeEventListener("scroll",update);window.removeEventListener("resize",update)};
  },[collapsed]);
  return <div className="knowledge-directory-frame">
    <div className="knowledge-directory-viewport" ref={viewport}>
      <div className="knowledge-directory-content" ref={content}>{children}</div>
    </div>
    <span className="knowledge-directory-scroll-hint" data-edge="above" hidden={!edges.above} aria-hidden="true">向上查看更多</span>
    <span className="knowledge-directory-scroll-hint" data-edge="below" hidden={!edges.below} aria-hidden="true">向下查看更多</span>
  </div>;
}

export function FusionWorkspaceRail({ pageId, onPage, onNavigation, viewTools, mast, vertical=false, collapsed=false, contextSlot, helpSlot, utilitySlot }: {
  vertical?: boolean; collapsed?: boolean; contextSlot?: ReactNode; helpSlot?: ReactNode; utilitySlot?: ReactNode;
  mast?: (settings:ReactNode, navigation:ReactNode) => ReactNode;
  viewTools?: ReactNode;
  pageId?: string;
  onPage: (page: string, keepRailFocus?: boolean) => boolean | void;
  onNavigation: (opener: HTMLButtonElement) => void;
}) {
  const current = uiEntryForPage(pageId ?? "")?.pageId;

  function navigateByKey(event: KeyboardEvent<HTMLElement>) {
    // Ignore key events bubbling out of the portalled handoff dialog.
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(".tide-areas button, button[data-nav-kind=settings]"));
    const index = controls.indexOf(event.target as HTMLButtonElement);
    if (index < 0) return;
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
        event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const count = controls.length;
    let next: number;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowRight": next = (index + 1) % count; break;
      case "ArrowUp":
      case "ArrowLeft": next = (index + count - 1) % count; break;
      case "Home": next = 0; break;
      case "End": next = count - 1; break;
      default: return;
    }
    event.preventDefault();
    const target = controls[next];
    const page = target.dataset.pageId;
    // Only Enter or Space opens collaboration. A refused page change keeps focus.
    if (!page || onPage(page, true) !== false) target.focus();
  }

  function entry({page, label, icon, kind}: typeof workspaceRailEntries[number]) {
    return <button key={page} type="button" title={label} aria-label={label}
      data-page-id={page} data-nav-kind={kind} aria-current={page === current ? "page" : undefined}
      onClick={() => onPage(page)}>
      <AaosIcon name={icon} size={18} />
      <span>{label}</span>
    </button>;
  }
  const settings = workspaceRailEntries.filter(item => item.kind === "settings").map(entry);
  const navigation = <button type="button" className="fusion-navigation-trigger" aria-label="全部页面，打开产品导航" title="全部页面与能力" onClick={event => onNavigation(event.currentTarget)}>
    <AaosIcon name="Apps" size={19} /><span>全部页面</span>
  </button>;
  if(vertical) return <nav className="fusion-rail knowledge-vertical-rail" aria-label="工作区入口" onKeyDown={navigateByKey}>
    <div className="knowledge-rail-scroll"><div className="tide-areas knowledge-primary-list">
      {workspaceRailEntries.filter(item => item.kind === "primary").map(entry)}
      <ProjectHandoffReader/>
    </div>
    <DirectoryScroll collapsed={collapsed}>{contextSlot}</DirectoryScroll></div>
    {/* Key the controls so reordering never creates a second settings/actions owner.
        DOM order follows the visual order in both expanded and folded states. */}
    <div className="knowledge-rail-utilities">{[
      <Fragment key="all-pages">{navigation}</Fragment>,
      <Fragment key="guide">{helpSlot}</Fragment>,
      ...(collapsed
        ? [<Fragment key="collapse">{utilitySlot}</Fragment>,<Fragment key="settings">{settings}</Fragment>]
        : [<Fragment key="settings">{settings}</Fragment>,<Fragment key="collapse">{utilitySlot}</Fragment>]),
    ]}</div>
  </nav>;
  return <nav className="fusion-rail" aria-label="工作区入口" onKeyDown={navigateByKey}>
    <GlassSurface className="tide-areas" material="track">
      {workspaceRailEntries.filter(item => item.kind === "primary").map(entry)}
      <ProjectHandoffReader/>
    </GlassSurface>
    {mast ? <div className="sideglass-mast-tools">{mast(settings,navigation)}</div> : <>{settings}
    {viewTools && <div className="orbit-view-section" role="group" aria-label="工作视图">
      <span>工作视图</span>
      {viewTools}
    </div>}
    {navigation}</>}
  </nav>;
}

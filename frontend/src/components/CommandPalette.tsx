import { AaosIcon } from "./AaosIcon";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AaosButton, AaosDialog, AaosField } from "../design-system/AaosPrimitives";
import { canNavigateToCapability, EFFECTIVE_NAVIGATION_ENTRIES, navigationEntryMatches, type EffectiveNavigationEntry } from "../presentation/navigation";
import type { SpaceId } from "../spaces/spaces";
import { UI_DAILY_ENTRY_POINTS, UI_FIXED_ENTRY_POINTS } from "../presentation/uiPages";
import { GlobalObjectSearch } from "./GlobalObjectSearch";
import type { ObjectReference } from "../api/generated/research-contract";
import { focusVisibleTarget, workspaceDialogOpen } from "../presentation/focus";
import { commandKeyLabel } from "../presentation/keyboardShortcuts";

export function CommandPalette({ onNavigate, onOpenCapability, onOpenChange, onPage, onOpenObject, openRequest = 0 }: { onNavigate: (id: SpaceId) => void; onOpenCapability?: (id: string) => void; onOpenChange?: (open: boolean) => void; onPage?: (id:string)=>void; onOpenObject?:(reference:ObjectReference,contentSha?:string)=>void; openRequest?: number }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [composing,setComposing]=useState(false);
  const openRef = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const previousFocus = useRef<HTMLElement | null>(null);
  const consumedOpenRequest = useRef(0);

  useEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);
  useEffect(() => () => { onOpenChange?.(false); }, [onOpenChange]);

  const openPalette = useCallback(() => {
    if (openRef.current) return;
    openRef.current = true;
    previousFocus.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : triggerRef.current;
    setOpen(true);
  }, []);

  useEffect(() => {
    if (openRequest === consumedOpenRequest.current) return;
    consumedOpenRequest.current = openRequest;
    if (openRequest > 0) openPalette();
  }, [openRequest, openPalette]);

  const closePalette = useCallback(() => {
    openRef.current = false;
    setOpen(false);
    setQuery("");
    setComposing(false);
    setActiveIndex(-1);
  }, []);

  useEffect(()=>{window.addEventListener("workspace-restore-start",closePalette);return()=>window.removeEventListener("workspace-restore-start",closePalette);},[closePalette]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat || event.getModifierState("AltGraph") || event.altKey || event.shiftKey) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!workspaceDialogOpen()) openPalette();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openPalette]);

  useEffect(() => {
    if (!open) return;
    const shell = document.querySelector<HTMLElement>(".app-shell");
    shell?.setAttribute("inert", "");
    shell?.setAttribute("aria-hidden", "true");
    return () => {
      shell?.removeAttribute("inert");
      shell?.removeAttribute("aria-hidden");
    };
  }, [open]);

  const matches = useMemo(() => {
    // The actual desktop shell renders a short high-frequency list before any
    // search. Explicit search still uses the complete existing route projection.
    if(onPage&&!query.trim()){
      const daily=[...UI_DAILY_ENTRY_POINTS.map(entry=>entry.pageId),"16",...UI_FIXED_ENTRY_POINTS.map(entry=>entry.pageId)];
      return daily.flatMap(id=>EFFECTIVE_NAVIGATION_ENTRIES.filter(entry=>entry.page?.id===id));
    }
    return EFFECTIVE_NAVIGATION_ENTRIES.filter((entry) => (!onPage || !entry.space) && navigationEntryMatches(entry, query));
  }, [query, onPage]);

  useEffect(() => {
    setActiveIndex(-1);
    if(resultsRef.current)resultsRef.current.scrollTop=0;
    optionRefs.current = optionRefs.current.slice(0, matches.length);
  }, [matches]);

  const resultsRef=useRef<HTMLDivElement>(null);
  const objects=()=>[...(resultsRef.current?.querySelectorAll<HTMLButtonElement>("[data-object-result]:enabled")??[])];
  const focusOption = (index: number) => {
    if (matches.length === 0) return;
    const next = (index + matches.length) % matches.length;
    setActiveIndex(next);
    optionRefs.current[next]?.focus();
  };

  const select = (entry: EffectiveNavigationEntry) => {
    if (entry.page) { if(onPage) onPage(entry.page.id); else window.location.hash=`page=${entry.page.id}`; }
    else if (entry.capability) onOpenCapability?.(entry.capability.atlas.capability_id);
    else if (entry.space) onNavigate(entry.space.id);
    closePalette();
  };

  const onDialogOpenChange = (next: boolean) => next ? openPalette() : closePalette();
  const onOpenAutoFocus = (event: Event) => {
    event.preventDefault();
    queueMicrotask(() => inputRef.current?.focus());
  };
  const onCloseAutoFocus = (event: Event) => {
    event.preventDefault();
    focusVisibleTarget(previousFocus.current, triggerRef.current);
  };

  return <AaosDialog
    brief title="全局命令"
    description="搜索页面或命令。"
    trigger={<button ref={triggerRef} type="button" className="command-trigger" aria-label="打开全局命令" aria-keyshortcuts="Control+K" title={`打开全局命令（${commandKeyLabel()} K）`}>
      <AaosIcon name="Search" size={15} /><span>全局命令</span><kbd aria-hidden="true" className="orbit-command-key" data-shortcut={commandKeyLabel()+" K"}/>
    </button>}
    open={open}
    onOpenChange={onDialogOpenChange}
    overlayClassName="command-backdrop"
    contentClassName="command-palette"
    material="floating"
    onOpenAutoFocus={onOpenAutoFocus}
    onCloseAutoFocus={onCloseAutoFocus}
    onEscapeKeyDown={event => {
      if (composing || event.isComposing || event.keyCode === 229) event.preventDefault();
    }}
  >
      <header>
        <AaosField
          ref={inputRef}
          type="search"
          role="searchbox"
          label="搜索页面与能力"
          labelClassName="sr-only"
          className="command-search-input"
          aria-label="搜索空间或命令"
          aria-controls="command-options"
          placeholder={onOpenObject?"输入资料名按回车，或选择下方功能":"搜索页面与能力…"}
          value={query}
          onCompositionStart={()=>setComposing(true)}
          onCompositionEnd={()=>setComposing(false)}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.repeat || event.getModifierState("AltGraph")) return;
            if(event.key==="Enter"&&onOpenObject&&query.trim()){
              event.preventDefault();
              event.currentTarget.closest(".command-palette")?.querySelector<HTMLButtonElement>("[data-search-local]")?.click();
              return;
            }
            if (event.key === "ArrowDown") {
              event.preventDefault();
              const first=objects()[0];
              if(first)first.focus();else focusOption(0);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              const last=objects().at(-1);
              if(matches.length)focusOption(matches.length - 1);else last?.focus();
            }
          }}
        />
        <AaosButton variant="ghost" aria-label="关闭全局命令" onClick={closePalette}>关闭</AaosButton>
      </header>
      <div className="command-results" ref={resultsRef} onKeyDown={event=>{
        if(event.defaultPrevented||event.nativeEvent.isComposing||event.nativeEvent.keyCode===229||
          event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||
          !(event.target instanceof HTMLButtonElement)||!event.target.hasAttribute("data-object-result"))return;
        const rows=objects(),index=rows.indexOf(event.target);
        if(index<0||!["ArrowDown","ArrowUp","Home","End"].includes(event.key))return;
        event.preventDefault();
        const next=event.key==="Home"?0:event.key==="End"?rows.length-1:event.key==="ArrowDown"?index+1:index-1;
        if(next<0)inputRef.current?.focus();
        else if(next===rows.length){if(matches.length)focusOption(0);else inputRef.current?.focus();}
        else rows[next]?.focus();
      }}>
      {onOpenObject&&open?<section aria-label="已保存内容"><h3 className="command-result-heading">已保存内容</h3><GlobalObjectSearch query={query} composing={composing} onOpen={(reference,sha)=>{onOpenObject(reference,sha);closePalette();}}/></section>:null}
      <div id="command-options" role="listbox" aria-label="可用命令">
        {([{ label: "页面", accepts: (entry: EffectiveNavigationEntry) => Boolean(entry.page) }, { label: "产品空间", accepts: (entry: EffectiveNavigationEntry) => Boolean(entry.space) }, { label: "能力说明", accepts: (entry: EffectiveNavigationEntry) => Boolean(entry.capability) }]).map(group => matches.some(group.accepts) ? <div role="group" aria-label={group.label} key={group.label}><h3 className="command-result-heading" aria-hidden="true">{group.label}</h3>{matches.map((entry, index) => group.accepts(entry) ? <button
          ref={(element) => { optionRefs.current[index] = element; }}
          key={entry.entry_id}
          data-entry-id={entry.entry_id}
          type="button"
          role="option"
          aria-selected={activeIndex === index}
          onFocus={() => setActiveIndex(index)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.repeat || event.getModifierState("AltGraph")) return;
            if (event.key === "ArrowDown") {
              event.preventDefault();
              focusOption(index + 1);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              const last=index===0?objects().at(-1):undefined;
              if(last){setActiveIndex(-1);last.focus();}else focusOption(index - 1);
            } else if (event.key === "Home") {
              event.preventDefault();
              focusOption(0);
            } else if (event.key === "End") {
              event.preventDefault();
              focusOption(matches.length - 1);
            } else if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              select(entry);
            }
          }}
          onClick={() => select(entry)}
        >
          <span className="command-icon" aria-hidden="true">{entry.space ? <AaosIcon name={entry.space.icon} /> : <AaosIcon name={entry.page?.id === "23" ? "LayoutGrid" : "Marker"} />}</span>
          <span><b>{entry.label}</b><small>{entry.capability ? `${canNavigateToCapability(entry.capability) ? "能力说明" : "查看详情 · 尚未实现"} · ${entry.description}` : `${entry.group_id} · ${entry.description}`}</small></span>
        </button> : null)}</div> : null)}
        {matches.length === 0 && !onOpenObject ? <p className="command-empty">没有匹配的页面、空间或能力说明。<button type="button" onClick={() => { setQuery(""); setActiveIndex(-1); inputRef.current?.focus(); }}>清空查询</button></p> : null}
      </div>
      </div>
  </AaosDialog>;
}

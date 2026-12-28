import {useCallback,useLayoutEffect,useRef,useState} from "react";
import {sideglassPresentation,type SideglassLayoutPreference} from "./sideglassLayoutPreference";

/** Only existing secondary navigation planes, never the editor, source offsets,
 * dialog, inspector, dialogue or another workspace. Layout remains mounted. */
const railSelector=".aaos-secondary-rail,.tide-section-rail,.aaos-tabs-rail";
type OwnedRail={rail:HTMLElement;frame:HTMLElement;inert:boolean;hidden:string|null;id:string|null;availableBlock:string;availablePriority:string};
let serial=0;
function eligibleRail(rail:HTMLElement) {
  const view=rail.closest<HTMLElement>(".app-center .space-view");
  if(rail.closest("[hidden]") || !view || view.dataset.sideglassActiveView==="false")return null;
  const slot=rail.parentElement?.matches(".aaos-page-rail")?rail.parentElement:rail;
  const frame=slot.parentElement;
  // Radix hides the app outside its active portal. That is not a retired
  // Dockview frame: preserve the existing parked rail behind the modal.
  // Radix hideOthers may tag an intermediate Dockview grid when a live
  // region remains outside its dialog. Keep the rail parked throughout.
  const hiddenWithinCenter=frame?.closest<HTMLElement>('[aria-hidden=true]:not([data-aria-hidden="true"])');
  const center=frame?.closest(".app-center");
  if(!frame || frame.closest("[hidden]") || (hiddenWithinCenter && hiddenWithinCenter!==center && center?.contains(hiddenWithinCenter)) || !frame.matches(".aaos-page-shell,.orbit-workbench,.aaos-learning-library-tabs,.stitch-settings-layout,.stitch-library-browser,.stitch-ai-space,.stitch-teaching,.stitch-research-space,.research-editor,.stitch-reader-page,.stitch-exchange-page"))return null;
  // Only the actual top-level teaching rail (not the optional nested practice
  // editor) joins this gesture; inner object controls remain independently visible.
  if(frame.matches(".stitch-teaching")&&!frame.closest('.space-view:is([data-space-page="08"],[data-space-page="09"],[data-space-page="10"])'))return null;
  return {rail:slot,frame};
}
export function useSideglassDock(mode:SideglassLayoutPreference="peek"){
  const [root,setRoot]=useState<HTMLElement|null>(null);
  const [preferred,setPreferred]=useState(false);
  const [available,setAvailable]=useState(false);
  const [controls,setControls]=useState("");
  const trigger=useRef<HTMLButtonElement>(null);
  const state=useRef(preferred);state.current=preferred;
  const chosenMode=useRef(mode);chosenMode.current=mode;
  const refresh=useRef<()=>void>(()=>{});
  const owned=useRef<OwnedRail[]>([]);
  // Callback-ref remains stable; App does not create a new business tree.
  const bind=useCallback((element:HTMLElement|null)=>setRoot(previous=>previous===element?previous:element),[]);
  const moveFocus=()=>trigger.current?.focus({preventScroll:true});
  const toggle=()=>setPreferred(value=>!value);
  const open=preferred&&available;
  useLayoutEffect(()=>{
    if(!root)return;
    let frameId=0;
    const observed=new Set<HTMLElement>();
    const restore=(entry:OwnedRail)=>{
      entry.rail.toggleAttribute("inert",entry.inert);
      if(entry.hidden===null)entry.rail.removeAttribute("aria-hidden");else entry.rail.setAttribute("aria-hidden",entry.hidden);
      if(entry.id===null)entry.rail.removeAttribute("id");else entry.rail.id=entry.id;
      delete entry.rail.dataset.sideglassManagedRail;
      if(entry.frame.dataset.sideglassDockFrame!==undefined){
        delete entry.frame.dataset.sideglassDockFrame;
        delete entry.frame.dataset.sideglassDockMode;
        entry.frame.dispatchEvent(new Event("aaos-sideglass-dock-geometry",{bubbles:true}));
      }
      if(entry.availableBlock)entry.rail.style.setProperty("--sideglass-rail-available",entry.availableBlock,entry.availablePriority);
      else entry.rail.style.removeProperty("--sideglass-rail-available");
    };
    const run=()=>{
      frameId=0;
      // The original transient overlay is the default. Only an explicit
      // fixed preference in a single safely wide frame may reserve a track.
      const center=root.querySelector<HTMLElement>(".app-center");
      const allowed=window.innerWidth>720 && (center?.clientWidth??0)>0;
      const visibleFrames=[...root.querySelectorAll<HTMLElement>(railSelector)].map(eligibleRail).filter((x):x is {rail:HTMLElement;frame:HTMLElement}=>!!x);
      const currentFrames=new Set(visibleFrames.map(v=>v.frame));
      for(const frame of observed)if(!currentFrames.has(frame)){resize?.unobserve(frame);observed.delete(frame);}
      for(const frame of currentFrames)if(!observed.has(frame)){resize?.observe(frame);observed.add(frame);}
      const candidates=allowed?visibleFrames.filter(v=>v.frame.clientWidth>0):[];
      const known=new Set<HTMLElement>();
      const next=candidates.filter(({rail})=>known.has(rail)?false:(known.add(rail),true));
      for(const entry of owned.current)if(!next.some(v=>v.rail===entry.rail&&v.frame===entry.frame))restore(entry);
      const entries=next.map(({rail,frame})=>owned.current.find(v=>v.rail===rail&&v.frame===frame)??{rail,frame,inert:rail.hasAttribute("inert"),hidden:rail.getAttribute("aria-hidden"),id:rail.getAttribute("id"),
        availableBlock:rail.style.getPropertyValue("--sideglass-rail-available"),availablePriority:rail.style.getPropertyPriority("--sideglass-rail-available")});
      if (!entries.length && state.current) setPreferred(false);
      owned.current=entries;
      for(const entry of entries){
        const {rail,frame}=entry;
        if(!rail.id)rail.id="aaos-sideglass-rail-"+(++serial);
        rail.dataset.sideglassManagedRail="";
        if(!state.current&&rail.contains(document.activeElement))moveFocus();
        rail.toggleAttribute("inert",entry.inert||!state.current);
        if(!state.current)rail.setAttribute("aria-hidden","true");else if(entry.hidden===null)rail.removeAttribute("aria-hidden");else rail.setAttribute("aria-hidden",entry.hidden);
        const geometry=state.current?"open":"closed";
        const oldGeometry=frame.dataset.sideglassDockFrame,oldMode=frame.dataset.sideglassDockMode;
        frame.dataset.sideglassDockFrame=geometry;
        const css=getComputedStyle(frame);
        const contentWidth=frame.clientWidth-(parseFloat(css.paddingLeft)||0)-(parseFloat(css.paddingRight)||0);
        const presentation=sideglassPresentation(chosenMode.current,contentWidth,rail.getBoundingClientRect().width,entries.length===1);
        frame.dataset.sideglassDockMode=presentation;
        // A narrowing fixed rail resumes the original overlay contract.
        // Never strand focus in a now-covered body, or steal it from a portal.
        if(oldMode==="split"&&presentation==="overlay"&&state.current&&document.activeElement instanceof HTMLElement&&
          frame.contains(document.activeElement)&&!rail.contains(document.activeElement))setPreferred(false);
        if(oldGeometry!==geometry||oldMode!==presentation){
          // Instant/reduced-motion movement may not cause ResizeObserver.
          frame.dispatchEvent(new Event("aaos-sideglass-dock-geometry",{bubbles:true}));
        }
        if(center&&center.clientHeight>0){
          // Reserve the shared workspace bottom. Use the live host's vertical
          // geometry rather than a fixed viewport cap or another Dockview group's size.
          const top=Math.max(4,frame.getBoundingClientRect().top-center.getBoundingClientRect().top+center.scrollTop+(parseFloat(getComputedStyle(frame).paddingTop)||0));
          const spaceEnd=parseFloat(getComputedStyle(root).getPropertyValue("--sideglass-content-end"))||25;
          const height=Math.max(0,Math.floor(center.clientHeight-top-spaceEnd));
          const value=height+"px";
          if(rail.style.getPropertyValue("--sideglass-rail-available")!==value)rail.style.setProperty("--sideglass-rail-available",value);
        }
      }
      if(!entries.length&&document.activeElement===trigger.current)root.querySelector<HTMLElement>(".fusion-brand")?.focus({preventScroll:true});
      setAvailable(entries.length>0);
      setControls(entries.map(({rail})=>rail.id).join(" "));
    };
    const schedule=()=>{if(!frameId)frameId=requestAnimationFrame(run);};
    const watch=new MutationObserver(records=>{
      // Switching a local section is distinct from merely opening the drawer.
      // Reset only that section's scroll owner, never a reader or retained draft.
      for(const record of records){
        const key=record.attributeName;
        if(key!=="aria-pressed"&&key!=="aria-selected")continue;
        const item=record.target;
        if(!(item instanceof HTMLElement)||item.getAttribute(key)!=="true")continue;
        const frame=item.closest(".stitch-settings-layout,.stitch-exchange-page");
        if(!frame||!owned.current.some(v=>v.frame===frame&&v.rail.contains(item)))continue;
        const scroller=frame.closest<HTMLElement>(".dock-business-host");
        if(scroller)scroller.scrollTop=0;
      }
      if(records.some(record=>record.type==="attributes"
        ? record.attributeName==="hidden"||record.attributeName==="data-sideglass-active-view"|| (record.attributeName==="aria-hidden" && record.target instanceof Element && !record.target.matches("[data-sideglass-managed-rail]") && !owned.current.some(entry=>entry.rail===record.target) && !!record.target.querySelector(railSelector))
        : [...record.addedNodes,...record.removedNodes].some(node=>node instanceof Element&&(node.matches(railSelector)||node.matches(".space-view,.app-center")||node.querySelector(railSelector)))))schedule();
    });
    watch.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden","aria-hidden","data-sideglass-active-view","aria-pressed","aria-selected"]});
    const resize=typeof ResizeObserver!=="undefined"?new ResizeObserver(schedule):null;
    resize?.observe(root);
    const center=root.querySelector<HTMLElement>(".app-center");
    if(center)resize?.observe(center);
    window.addEventListener("resize",schedule);
    const inRail=(node:Node)=>owned.current.some(v=>v.rail.contains(node));
    const splitOpen=()=>owned.current.length===1&&owned.current[0].frame.dataset.sideglassDockMode==="split";
    const outside=(event:Event)=>{
      const node=event.target;
      if(!state.current||splitOpen()||!(node instanceof Element)||trigger.current?.contains(node)||inRail(node))return;
      if(node.closest('[role="dialog"],[role="alertdialog"],dialog[open]'))return;
      setPreferred(false);
    };
    const choose=(event:MouseEvent)=>{
      const node=event.target;
      if(!state.current||splitOpen()||!(node instanceof Element)||!inRail(node))return;
      if(node.closest('button:not(:disabled),a[href],[role="tab"]'))setPreferred(false);
    };
    const key=(event:KeyboardEvent)=>{
      if(event.defaultPrevented||event.isComposing||event.keyCode===229||!state.current)return;
      const node=event.target;
      if(!(node instanceof Element)||node.closest('[role="dialog"],[role="alertdialog"],dialog[open],details[open]'))return;
      if(event.key==="Tab"){
        if(splitOpen())return; // fixed navigation participates in ordinary document Tab order
        const items=owned.current.flatMap(v=>[...v.rail.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],[tabindex="0"]')])
          .filter(item=>item.tabIndex>=0&&!item.closest('[hidden],[inert],[aria-hidden=true]'));
        const first=items[0],last=items[items.length-1];
        if(node===trigger.current&&(first&&last)){
          event.preventDefault();(event.shiftKey?last:first).focus({preventScroll:true});
        }else if((event.shiftKey&&node===first)||(!event.shiftKey&&node===last)){
          event.preventDefault();moveFocus();
        }
      }else if(event.key==="Escape"){
        event.preventDefault();moveFocus();setPreferred(false);
      }
    };
    root.addEventListener("pointerdown",outside,true);
    root.addEventListener("focusin",outside,true);
    root.addEventListener("click",choose,true);
    root.addEventListener("keydown",key);
    refresh.current=run;run();
    return()=>{watch.disconnect();resize?.disconnect();cancelAnimationFrame(frameId);window.removeEventListener("resize",schedule);root.removeEventListener("keydown",key);
      root.removeEventListener("pointerdown",outside,true);
      root.removeEventListener("focusin",outside,true);
      root.removeEventListener("click",choose,true);
      owned.current.forEach(restore);owned.current=[];refresh.current=()=>{};};
  },[root]);
  useLayoutEffect(()=>refresh.current(),[preferred,mode]);
  return {bind,trigger,toggle,open,available,controls};
}

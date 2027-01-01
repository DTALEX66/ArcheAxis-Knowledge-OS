import {useCallback,useLayoutEffect,useRef,useState} from "react";
import {type SideglassLayoutPreference} from "./sideglassLayoutPreference";
import {relocateSidebarRail,sidebarRailCarrier} from "./SidebarRailTransport";

/** Only existing secondary navigation planes, never the editor, source offsets,
 * dialog, inspector, dialogue or another workspace. Layout remains mounted. */
const railSelector=".aaos-secondary-rail,.tide-section-rail,.aaos-tabs-rail";
type OwnedRail={anchor:HTMLElement;carrier?:HTMLElement;rail:HTMLElement;frame:HTMLElement;inert:boolean;hidden:string|null;id:string|null;availableBlock:string;availablePriority:string};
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
  return {rail:slot,frame,anchor:rail,carrier:sidebarRailCarrier(rail)};
}
export function useSideglassDock(mode:SideglassLayoutPreference="peek",directoryOutlet:HTMLElement|null=null){
  const [root,setRoot]=useState<HTMLElement|null>(null);
  const [preferred,setPreferred]=useState(false);
  const [available,setAvailable]=useState(false);
  const [controls,setControls]=useState("");
  const trigger=useRef<HTMLButtonElement>(null);
  const state=useRef(preferred);state.current=preferred;
  const directory=useRef(directoryOutlet);directory.current=directoryOutlet;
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
      if(entry.carrier){relocateSidebarRail(entry.anchor,entry.carrier);delete entry.carrier.dataset.sidebarRailInline;}

      entry.rail.toggleAttribute("inert",entry.inert);
      if(entry.hidden===null)entry.rail.removeAttribute("aria-hidden");else entry.rail.setAttribute("aria-hidden",entry.hidden);
      if(entry.id===null)entry.rail.removeAttribute("id");else entry.rail.id=entry.id;
      delete entry.rail.dataset.sideglassManagedRail;
      if(entry.frame.dataset.sideglassDockFrame!==undefined){
        delete entry.frame.dataset.sideglassDockFrame;
        delete entry.frame.dataset.sideglassDockMode;delete entry.frame.dataset.sidebarRailInline;
        entry.frame.dispatchEvent(new Event("aaos-sideglass-dock-geometry",{bubbles:true}));
      }
      if(entry.availableBlock)entry.rail.style.setProperty("--sideglass-rail-available",entry.availableBlock,entry.availablePriority);
      else entry.rail.style.removeProperty("--sideglass-rail-available");
    };
    const run=()=>{
      frameId=0;
      // SUP-053 keeps the business track unchanged, including with a legacy fixed preference.
      const center=root.querySelector<HTMLElement>(".app-center");
      const allowed=window.innerWidth>720 && (center?.clientWidth??0)>0;
      const visibleFrames=[...root.querySelectorAll<HTMLElement>(railSelector)].map(eligibleRail).filter((x):x is NonNullable<typeof x>=>!!x);
      const currentFrames=new Set(visibleFrames.map(v=>v.frame));
      for(const frame of observed)if(!currentFrames.has(frame)){resize?.unobserve(frame);observed.delete(frame);}
      for(const frame of currentFrames)if(!observed.has(frame)){resize?.observe(frame);observed.add(frame);}
      const candidates=allowed?visibleFrames.filter(v=>v.frame.clientWidth>0):[];
      const known=new Set<HTMLElement>();
      const next=candidates.filter(({rail})=>known.has(rail)?false:(known.add(rail),true));
      for(const entry of owned.current)if(!next.some(v=>v.rail===entry.rail&&v.frame===entry.frame))restore(entry);
      const entries=next.map(({rail,frame,anchor,carrier})=>owned.current.find(v=>v.rail===rail&&v.frame===frame&&v.carrier===carrier)??{rail,frame,anchor,carrier,inert:rail.hasAttribute("inert"),hidden:rail.getAttribute("aria-hidden"),id:rail.getAttribute("id"),
        availableBlock:rail.style.getPropertyValue("--sideglass-rail-available"),availablePriority:rail.style.getPropertyPriority("--sideglass-rail-available")});
      if (!entries.length && state.current) setPreferred(false);
      owned.current=entries;
      const inlineEntry=directory.current?entries.find(entry=>entry.carrier&&entry.anchor.closest("[data-sideglass-active-view=true]")):undefined;
      for(const entry of entries){
        const {rail,frame,anchor,carrier}=entry;
        const inline=entry===inlineEntry;
        if(carrier){
          if(inline&&directory.current){relocateSidebarRail(anchor,carrier,directory.current);carrier.dataset.sidebarRailInline="true";}
          else{relocateSidebarRail(anchor,carrier);delete carrier.dataset.sidebarRailInline;}
          if(!carrier.id)carrier.id="aaos-secondary-controls-"+(++serial);
        }
        if(!rail.id)rail.id="aaos-sideglass-rail-"+(++serial);
        rail.dataset.sideglassManagedRail="";
        if(!inline&&!state.current&&rail.contains(document.activeElement))moveFocus();
        rail.toggleAttribute("inert",entry.inert||inline||!state.current);
        if(inline||!state.current)rail.setAttribute("aria-hidden","true");else if(entry.hidden===null)rail.removeAttribute("aria-hidden");else rail.setAttribute("aria-hidden",entry.hidden);
        const geometry=!inline&&state.current?"open":"closed";
        const oldGeometry=frame.dataset.sideglassDockFrame,oldMode=frame.dataset.sideglassDockMode;
        frame.dataset.sideglassDockFrame=geometry;
        if(inline)frame.dataset.sidebarRailInline="true";else delete frame.dataset.sidebarRailInline;
        const presentation="overlay";
        frame.dataset.sideglassDockMode=presentation;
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
      setControls(entries.map(({rail,carrier})=>carrier?.id??rail.id).join(" "));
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
        const owner=owned.current.find(v=>(v.carrier??v.rail).contains(item)&&v.frame.matches(".stitch-settings-layout,.stitch-exchange-page"));
        if(!owner)continue;const frame=owner.frame;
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
    const inRail=(node:Node)=>owned.current.some(v=>(v.carrier??v.rail).contains(node));
    const outside=(event:Event)=>{
      const node=event.target;
      if(directory.current||!state.current||!(node instanceof Element)||trigger.current?.contains(node)||inRail(node))return;
      if(node.closest('[role="dialog"],[role="alertdialog"],dialog[open]'))return;
      setPreferred(false);
    };
    const choose=(event:MouseEvent)=>{
      const node=event.target;
      if(directory.current||!state.current||!(node instanceof Element)||!inRail(node))return;
      if(node.closest("[data-rail-drill],[data-rail-back]"))return;
      if(chosenMode.current!=="fixed" && node.closest('button:not(:disabled),a[href],[role="tab"]'))setPreferred(false);
    };
    const key=(event:KeyboardEvent)=>{
      if(event.defaultPrevented||event.isComposing||event.keyCode===229)return;
      if(directory.current){if(event.key==="Escape"&&event.target instanceof Element&&directory.current.contains(event.target)){const back=directory.current.querySelector<HTMLButtonElement>("[data-rail-back]");if(back){event.preventDefault();back.click();}}return;}
      if(!state.current)return;
      const node=event.target;
      if(!(node instanceof Element)||node.closest('[role="dialog"],[role="alertdialog"],dialog[open],details[open]'))return;
      if(event.key==="Tab"){
        const items=owned.current.flatMap(v=>[...v.rail.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],summary,[tabindex="0"]')])
          .filter(item=>item.tabIndex>=0&&!item.closest('[hidden],[inert],[aria-hidden=true]'));
        const first=items[0],last=items[items.length-1];
        if(node===trigger.current&&(first&&last)){
          event.preventDefault();(event.shiftKey?last:first).focus({preventScroll:true});
        }else if((event.shiftKey&&node===first)||(!event.shiftKey&&node===last)){
          event.preventDefault();moveFocus();
        }
      }else if(event.key==="Escape"){
        event.preventDefault();
        const back=owned.current.map(({rail})=>rail.querySelector<HTMLButtonElement>("[data-rail-back]")).find(Boolean);
        if(back){back.click();return;}
        moveFocus();setPreferred(false);
      }
    };
    root.addEventListener("pointerdown",outside,true);
    root.addEventListener("focusin",outside,true);
    // Run after React dispatches the action on the child portal. In Chrome
    // a capture-phase state change can make the rail inert and unmount the
    // child before its own click is dispatched.
    root.addEventListener("click",choose);
    root.addEventListener("keydown",key);
    refresh.current=run;run();
    return()=>{watch.disconnect();resize?.disconnect();cancelAnimationFrame(frameId);window.removeEventListener("resize",schedule);root.removeEventListener("keydown",key);
      root.removeEventListener("pointerdown",outside,true);
      root.removeEventListener("focusin",outside,true);
      root.removeEventListener("click",choose);
      owned.current.forEach(restore);owned.current=[];refresh.current=()=>{};};
  },[root]);
  useLayoutEffect(()=>{if(directoryOutlet&&preferred)setPreferred(false);refresh.current();},[preferred,mode,directoryOutlet]);
  return {bind,trigger,toggle,open,available,controls};
}

import { useCallback, useLayoutEffect, useState } from "react";

export type ReferenceWorkspaceLayout = "split" | "overlay" | "stacked";

/** Match the single existing right-hand track in sideglass-authority.css.
 * Never cross useSideglassDock's 1130px center eligibility by opening a reference. */
export function referenceWorkspaceLayout(deskWidth: number, viewportWidth: number): ReferenceWorkspaceLayout {
  if (!Number.isFinite(deskWidth) || !Number.isFinite(viewportWidth) || deskWidth < 1130 || viewportWidth < 1240)
    return "stacked";
  const track = Math.min(520, Math.max(300, viewportWidth * .31));
  // Leave one scrollbar/gutter and rounding reserve, not a forced narrow rail.
  return deskWidth - track >= 1154 ? "split" : "overlay";
}

/** One mounted host remains the reference owner when its layout changes. This
 * hook owns geometry only; it doesn't select an object, reopen Core, or move focus. */
export function useReferenceWorkspaceLayout() {
  const initial = typeof window === "undefined" ? 0 : window.innerWidth;
  const [layout,setLayout] = useState(() => referenceWorkspaceLayout(initial,initial));
  const [desk,setDesk] = useState<HTMLDivElement|null>(null);
  const bindDesk=useCallback((node:HTMLDivElement|null)=>setDesk(previous=>previous===node?previous:node),[]);
  useLayoutEffect(()=>{
    if(!desk)return;
    let alive=true;
    const measure=()=>{
      if(!alive)return;
      const next=referenceWorkspaceLayout(desk.clientWidth,window.innerWidth);
      setLayout(previous=>previous===next?previous:next);
    };
    measure();
    const observer=typeof ResizeObserver==="undefined"?null:new ResizeObserver(measure);
    observer?.observe(desk);
    window.addEventListener("resize",measure);
    return()=>{alive=false;observer?.disconnect();window.removeEventListener("resize",measure);};
  },[desk]);
  return {layout,bindDesk};
}

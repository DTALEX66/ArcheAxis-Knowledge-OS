/** Unknown media-feature support is not permission for transparent material.
 * Only the conservative, opaque decorative fallback may use this marker. */
export type TransparencyMediaState = { normal:boolean; reduce:boolean; forcedNone:boolean; forcedActive:boolean };
export type TransparencyCapability = "normal" | "reduce" | "unknown" | "blocked";
export function classifyGlassTransparency(state:TransparencyMediaState):TransparencyCapability {
  if (!state.forcedNone || state.forcedActive || (state.normal && state.reduce)) return "blocked";
  if (state.reduce) return "reduce";
  if (state.normal) return "normal";
  return "unknown";
}
const queries = ["(prefers-reduced-transparency:no-preference)", "(prefers-reduced-transparency:reduce)", "(forced-colors:none)", "(forced-colors:active)"] as const;
/** Re-read only browser-supplied values on change. Fail closed if listeners
 * cannot be installed; known non-reduced modes use the original CSS guards. */
export function watchGlassTransparency(root:HTMLElement, media:((query:string)=>MediaQueryList)|undefined) {
  const clear=()=>root.removeAttribute("data-aaos-glass-compat");
  clear();
  if (!media) return clear;
  const cleanups:(()=>void)[]=[];
  try {
    const [normal,reduce,forcedNone,forcedActive]=queries.map(q=>media(q));
    const update=()=>{
      try {
        const state=classifyGlassTransparency({normal:normal.matches,reduce:reduce.matches,forcedNone:forcedNone.matches,forcedActive:forcedActive.matches});
        if(state==="unknown")root.setAttribute("data-aaos-glass-compat","opaque");else clear();
      } catch {clear();}
    };
    for (const list of [normal,reduce,forcedNone,forcedActive]) {
      if(typeof list.addEventListener==="function"&&typeof list.removeEventListener==="function") {
        list.addEventListener("change",update);cleanups.push(()=>list.removeEventListener("change",update));
      } else if(typeof list.addListener==="function"&&typeof list.removeListener==="function") {
        list.addListener(update);cleanups.push(()=>list.removeListener(update));
      } else throw Error("media query listener unavailable");
    }
    update();
  } catch {for (const cleanup of cleanups.splice(0))cleanup();clear();}
  return ()=>{for (const cleanup of cleanups.splice(0))cleanup();clear();};
}

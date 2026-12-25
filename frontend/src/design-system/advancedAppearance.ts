/** Global reading/material preferences shared by white, black, and both surface styles.
 * Existing default geometry holds when owned variables are absent. */
export const ADVANCED_GEOMETRY_EVENT = "aaos-advanced-appearance-change";
export type AdvancedAppearance = {
  reading: "100" | "110" | "125";
  corners: "crisp" | "standard" | "soft";
  spacing: "compact" | "standard" | "spacious";
  edge: "standard" | "clear";
};
export function defaultAdvancedAppearance(): AdvancedAppearance {
  return { reading: "100", corners: "standard", spacing: "standard", edge: "standard" };
}
const reading = { "100": "1", "110": "1.1", "125": "1.25" } as const;
const corners = { crisp: ["-5px","-5px","-2px"], standard: ["0px","0px","0px"], soft: ["5px","4px","2px"] } as const;
const spacing = { compact: ["-4px","-1px"], standard: ["0px","0px"], spacious: ["4px","1px"] } as const;
export function validAdvancedAppearance(value: unknown): value is AdvancedAppearance {
  if (!value || typeof value !== "object" || Array.isArray(value))return false;
  const v=value as Record<string,unknown>;
  return Object.keys(v).length===4 && Object.hasOwn(v,"reading") && Object.hasOwn(v,"corners") &&
    Object.hasOwn(v,"spacing") && Object.hasOwn(v,"edge") &&
    typeof v.reading==="string" && Object.hasOwn(reading,v.reading) &&
    typeof v.corners==="string" && Object.hasOwn(corners,v.corners) &&
    typeof v.spacing==="string" && Object.hasOwn(spacing,v.spacing) &&
    (v.edge==="standard"||v.edge==="clear");
}
/** No business state mutation. The default removes only these owned properties.
 * One geometry event only when something actually changes; renderers use it
 * to re-read actual CSS radius even when ResizeObserver dimensions stay equal. */
export function applyAdvancedAppearance(value:AdvancedAppearance, root=document.documentElement):void {
  if (!validAdvancedAppearance(value))return;
  const c=corners[value.corners], s=spacing[value.spacing];
  const owned: ReadonlyArray<readonly [string,string|undefined]> = [
    ["--aaos-advanced-reading-scale",value.reading==="100"?undefined:reading[value.reading]],
    ["--aaos-advanced-stage-radius-delta",value.corners==="standard"?undefined:c[0]],
    ["--aaos-advanced-rail-radius-delta",value.corners==="standard"?undefined:c[1]],
    ["--aaos-advanced-sample-radius-delta",value.corners==="standard"?undefined:c[2]],
    ["--aaos-advanced-content-padding-delta",value.spacing==="standard"?undefined:s[0]],
    ["--aaos-advanced-sample-padding-delta",value.spacing==="standard"?undefined:s[1]]
  ];
  let changed=false;
  for(const [key,next] of owned){
    const before=root.style.getPropertyValue(key);
    if(before===(next??""))continue;
    if(next)root.style.setProperty(key,next);else root.style.removeProperty(key);
    changed=true;
  }
  const clear=value.edge==="clear";
  if(root.hasAttribute("data-aaos-edge-clear")!==clear){
    if(clear)root.setAttribute("data-aaos-edge-clear","true");else root.removeAttribute("data-aaos-edge-clear");
    changed=true;
  }
  if(changed)root.dispatchEvent(new Event(ADVANCED_GEOMETRY_EVENT,{bubbles:true}));
}

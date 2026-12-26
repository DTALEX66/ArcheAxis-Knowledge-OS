/** Layout only: separate from theme/color records and business workspaces. */
export type SideglassLayoutPreference = "peek" | "fixed";
export const SIDEGLASS_LAYOUT_KEY = "aaos.ui.sideglass-layout.v1";
export function readSideglassLayout(storage?: Pick<Storage,"getItem">):SideglassLayoutPreference {
  try { return (storage??globalThis.localStorage).getItem(SIDEGLASS_LAYOUT_KEY)==="fixed"?"fixed":"peek"; }
  catch { return "peek"; }
}
export function persistSideglassLayout(value:SideglassLayoutPreference,storage?:Pick<Storage,"setItem"|"getItem">):boolean {
  if(value!=="peek"&&value!=="fixed")return false;
  try {const target=storage??globalThis.localStorage;target.setItem(SIDEGLASS_LAYOUT_KEY,value);return target.getItem(SIDEGLASS_LAYOUT_KEY)===value;}
  catch {return false;}
}
/** Measure the unshrunk frame content, never the narrowed business child. */
export function sideglassPresentation(preference:SideglassLayoutPreference,frameContentWidth:number,railWidth:number,unambiguous:boolean):"overlay"|"split" {
  return preference==="fixed"&&unambiguous&&Number.isFinite(frameContentWidth)&&Number.isFinite(railWidth)&&railWidth>0&&frameContentWidth-railWidth-24>=1130?"split":"overlay";
}

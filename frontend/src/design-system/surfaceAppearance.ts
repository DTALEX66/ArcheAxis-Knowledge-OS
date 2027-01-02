/** UI-only preference. Do not add fields to or clear the existing theme/palette records. */
import type { AaosThemeId } from "./theme";
import { applyAdvancedAppearance, defaultAdvancedAppearance, validAdvancedAppearance, type AdvancedAppearance } from "./advancedAppearance";

export const SURFACE_APPEARANCE_KEY = "aaos.ui.surface.v1";
/** Renderer compatibility only: classic-flat is no longer a selectable product appearance. */
export type SurfaceStyle = "sideglass" | "classic-flat";
export type AmbientTone = { hue: number; saturation: number; lightness: number; strength: number };
export type SurfaceAppearance = { style: "sideglass"; tones: Record<AaosThemeId, AmbientTone>; advanced: AdvancedAppearance };
export const TONE_LIMITS = { hue: 360, saturation: 100, lightness: 100, strength: 25 } as const;
export function neutralTone(): AmbientTone { return { hue: 205, saturation: 35, lightness: 65, strength: 0 }; }
export function defaultSurfaceAppearance(): SurfaceAppearance {
  return { style: "sideglass", tones: { white: neutralTone(), black: neutralTone() }, advanced: defaultAdvancedAppearance() };
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
export function validAmbientTone(value: unknown): value is AmbientTone {
  return record(value) && exactKeys(value, Object.keys(TONE_LIMITS)) &&
    Object.entries(TONE_LIMITS).every(([key, max]) => {
      const n = value[key];
      return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= max;
    });
}
export function validSurfaceAppearance(value: unknown): value is SurfaceAppearance {
  return record(value) && exactKeys(value, ["style", "tones", "advanced"]) &&
    value.style === "sideglass" &&
    record(value.tones) && exactKeys(value.tones, ["white", "black"]) &&
    validAmbientTone(value.tones.white) && validAmbientTone(value.tones.black) && validAdvancedAppearance(value.advanced);
}
export function decodeSurfaceAppearance(raw: string | null | undefined): SurfaceAppearance | undefined {
  if (!raw || raw.length > 2048) return undefined;
  try {
    const v: unknown = JSON.parse(raw);
    if (!record(v)) return undefined;
    const isV1=v.version===1 && exactKeys(v,["version","style","tones"]);
    const isV2=v.version===2 && exactKeys(v,["version","style","tones","advanced"]);
    if(!isV1 && !isV2)return undefined;
    if(v.style!=="sideglass" && v.style!=="classic-flat")return undefined;
    // Migrate only a valid legacy style on read; preserve both tones and all advanced
    // preferences. The original record is not rewritten until an explicit save.
    const next = { style: "sideglass", tones: v.tones, advanced: isV1?defaultAdvancedAppearance():v.advanced };
    return validSurfaceAppearance(next) ? next : undefined;
  } catch { return undefined; }
}
export function readSurfaceAppearance(storage?: Pick<Storage, "getItem">): SurfaceAppearance {
  try { return decodeSurfaceAppearance((storage ?? globalThis.localStorage).getItem(SURFACE_APPEARANCE_KEY)) ?? defaultSurfaceAppearance(); }
  catch { return defaultSurfaceAppearance(); }
}
export function persistSurfaceAppearance(value: SurfaceAppearance, storage?: Pick<Storage, "setItem" | "getItem">): boolean {
  if (!validSurfaceAppearance(value)) return false;
  try {
    const target = storage ?? globalThis.localStorage;
    const raw = JSON.stringify({ version: 2, style: value.style, tones: value.tones, advanced: value.advanced });
    target.setItem(SURFACE_APPEARANCE_KEY, raw);
    // Do not claim durable persistence after a denied or unconfirmed read-back.
    return target.getItem(SURFACE_APPEARANCE_KEY) === raw;
  } catch { return false; }
}
export function toneColor(tone: AmbientTone): string {
  return `hsl(${tone.hue}, ${tone.saturation}%, ${tone.lightness}%)`;
}
export function applySurfaceAppearance(value: SurfaceAppearance, theme: AaosThemeId, root = document.documentElement): void {
  root.dataset.aaosSurfaceStyle = "sideglass";
  const tone = value.tones[theme];
  root.style.setProperty("--aaos-ambient-tone", toneColor(tone));
  root.style.setProperty("--aaos-ambient-strength", String(tone.strength / 100));
  applyAdvancedAppearance(value.advanced,root);
}

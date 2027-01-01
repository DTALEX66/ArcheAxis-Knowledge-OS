import { baseFinish, defaultWallpaperFinish, imageLimit, restoreDefaultWallpaperFinish, validFinish, type Finish } from "./material";
import type { AaosThemeId } from "./theme";

export const PALETTE_FIELDS = [
  ["canvas", "界面底色"], ["panel", "阅读面"], ["text", "正文"],
  ["muted", "辅助文字"], ["accent", "强调色"], ["outline", "控件边界"],
] as const;
type ColorField = typeof PALETTE_FIELDS[number][0];
export type Palette = Record<ColorField, string> & { name: string; finish?: Finish };
export type Palettes = Partial<Record<AaosThemeId, Palette>>;
export const DEFAULT_PALETTES: Record<AaosThemeId, Palette> = {
  white: { name: "珍珠白", canvas: "#f5f5f7", panel: "#ffffff", text: "#1d1d1f", muted: "#505056", accent: "#0066cc", outline: "#85858a", finish: {...defaultWallpaperFinish} },
  black: { name: "深邃黑", canvas: "#101012", panel: "#171719", text: "#f5f5f5", muted: "#b8b8ba", accent: "#4c9bff", outline: "#929294", finish: {...defaultWallpaperFinish} },
};
/** Legacy stock had no explicit media id. Retire only that old default.
 * A custom canvas, solid/gradient, owned local image/video, or selected
 * built-in always retains its own identity/parameters. This never writes storage. */
export function resolvePaletteWallpaper(palette:Palette,theme:AaosThemeId):Palette {
  if(palette.finish&&palette.finish.kind!=='pearl')return palette;
  const previous=palette.finish??baseFinish;
  const isLegacyStock=palette.canvas.toLowerCase()===DEFAULT_PALETTES[theme].canvas.toLowerCase();
  return {...palette,finish:isLegacyStock?restoreDefaultWallpaperFinish(previous):{...previous,kind:'solid'}};
}
export function restoreDefaultBackgroundPalette(palette:Palette,theme:AaosThemeId):Palette {
  return {...palette,canvas:DEFAULT_PALETTES[theme].canvas,finish:restoreDefaultWallpaperFinish(palette.finish)};
}
const storageKey = "aaos.ui.appearance.v1";

export const HEX_COLOR = /^#[0-9a-f]{6}$/i;
export const MAX_PALETTE_JSON = 4096;
const validName = (name: string) => name.trim().length > 0 && name.length <= 40 && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(name);

function luminance(hex: string): number {
  const channels = [1, 3, 5].map(offset => {
    const srgb = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return srgb <= .04045 ? srgb / 12.92 : ((srgb + .055) / 1.055) ** 2.4;
  });
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
}
export function contrast(a: string, b: string): number {
  const first = luminance(a), second = luminance(b);
  return (Math.max(first, second) + .05) / (Math.min(first, second) + .05);
}
function mix(base: string, tint: string, fraction: number): string {
  return "#" + [1, 3, 5].map(i => Math.round(parseInt(base.slice(i, i + 2), 16) * (1 - fraction) + parseInt(tint.slice(i, i + 2), 16) * fraction).toString(16).padStart(2, "0")).join("");
}
export function accentInk(accent: string): string {
  return contrast(accent, "#ffffff") >= contrast(accent, "#000000") ? "#ffffff" : "#000000";
}
export function paletteError(palette: Palette, theme: AaosThemeId): string | null {
  if (!validName(palette.name)) return "方案名称须为 1–40 个字符，不能含控制字符。";
  if (PALETTE_FIELDS.some(([key]) => !HEX_COLOR.test(palette[key]))) return "颜色须为六位 HEX，例如 #0066CC。";
  if (palette.finish && !validFinish(palette.finish,true)) return "背景或材质参数无效。";
  const { canvas, panel, text, muted, accent, outline } = palette;
  if ([canvas, panel].some(color => theme === "white" ? luminance(color) < .62 : luminance(color) > .10)) {
    return theme === "white" ? "珍珠白方案的底色和阅读面须保持浅色。" : "深邃黑方案的底色和阅读面须保持深色。";
  }
  // Includes the raised/selected surfaces that the shell blends from these roles.
  const surfaces = [canvas, panel, mix(panel, canvas, .72), mix(panel, accent, .06)];
  for (const [key, label] of PALETTE_FIELDS.slice(2)) {
    // Emphasis used as normal text as well as focus; boundaries are non-text controls.
    const min = Math.min(...surfaces.map(surface => contrast(palette[key], surface)));
    const threshold = key === "outline" ? 3 : 4.5;
    if (min < threshold) return `${label}对比度不足（最低 ${min.toFixed(2)}:1，需 ${threshold}:1）。`;
  }
  if (contrast(accent, accentInk(accent)) < 4.5 || contrast(text, panel) < 4.5 || contrast(muted, panel) < 4.5 || contrast(outline, canvas) < 3) return "当前颜色组合未达到可读性要求。";
  return null;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function decodePalette(value: unknown, theme: AaosThemeId, local = false): Palette | null {
  if (!record(value) || Object.keys(value).length !== PALETTE_FIELDS.length + 1 + Number(Object.hasOwn(value,'finish')) || typeof value.name !== "string") return null;
  const result = { name: value.name.trim() } as Palette;
  if (Object.hasOwn(value,'finish')) {
    if (validFinish(value.finish,local)) result.finish = value.finish;
    else if (local && record(value.finish) && ['image','video'].includes(String(value.finish.kind))) {
      // A missing/corrupt local raster must not discard the user's otherwise valid colors.
      const { image: _image, videoId: _videoId, videoPoster: _videoPoster, videoPaused: _videoPaused, builtinWallpaper: _builtin, ...finish } = value.finish;
      const fallback = { ...finish, kind: 'solid' };
      if (!validFinish(fallback, true)) return null;
      result.finish = fallback;
    } else return null;
  }
  for (const [key] of PALETTE_FIELDS) {
    const color = value[key];
    if (typeof color !== "string" || !HEX_COLOR.test(color)) return null;
    result[key] = color.toLowerCase();
  }
  return paletteError(result, theme) ? null : resolvePaletteWallpaper(result,theme);
}
export type AppearanceState = { palettes: Palettes; recovered: Partial<Record<AaosThemeId, boolean>> };
export function readAppearanceState(storage?: Pick<Storage, "getItem">): AppearanceState {
  const result: AppearanceState = { palettes: {}, recovered: {} };
  try {
    const raw = (storage ?? globalThis.localStorage).getItem(storageKey);
    if (!raw || raw.length > 2*imageLimit + 2*MAX_PALETTE_JSON) return result;
    const value: unknown = JSON.parse(raw);
    if (!record(value) || value.version !== 1 || Object.keys(value).some(key => !["version", "white", "black"].includes(key))) return result;
    for (const theme of ["white", "black"] as const) {
      const stored = value[theme];
      const palette = decodePalette(stored, theme, true);
      if (!palette) continue;
      result.palettes[theme] = palette;
      if (record(stored) && record(stored.finish) && ['image','video'].includes(String(stored.finish.kind)) && palette.finish?.kind === 'solid') {
        result.recovered[theme] = true;
      }
    }
    return result;
  } catch { return { palettes: {}, recovered: {} }; }
}
export function readPalettes(storage?: Pick<Storage, "getItem">): Palettes {
  return readAppearanceState(storage).palettes;
}
export function savePalettes(palettes: Palettes, storage?: Pick<Storage, "setItem">): boolean {
  try {
    (storage ?? globalThis.localStorage).setItem(storageKey, JSON.stringify({ version: 1, ...palettes }));
    return true;
  } catch { return false; }
}
export function encodePalette(theme: AaosThemeId, palette: Palette): string {
  const portable = { ...palette };
  if (portable.finish && (portable.finish.kind==='image'||(portable.finish.kind==='video'&&!portable.finish.builtinWallpaper))) {
    portable.finish = { ...portable.finish, kind: 'solid' };
    delete portable.finish.image;
    delete portable.finish.videoId; delete portable.finish.videoPoster; delete portable.finish.videoPaused;
  }
  return JSON.stringify({ version: portable.finish ? 2 : 1, theme, palette: portable }, null, 2);
}
export function parsePalette(raw: string, theme: AaosThemeId): Palette | null {
  if (raw.length > MAX_PALETTE_JSON) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!record(value) || Object.keys(value).length !== 3 || !record(value.palette) || value.version !== (Object.hasOwn(value.palette,'finish') ? 2 : 1) || value.theme !== theme) return null;
    return decodePalette(value.palette, theme);
  } catch { return null; }
}
export function applyPalette(palette?: Palette, root = document.documentElement): void {
  const defaults=DEFAULT_PALETTES[root.dataset.aaosTheme==="white"?"white":"black"];
  // Preserve the approved colour scheme even without a saved customization.
  // Draft properties remain unset on cancel, so state and export stay accurate.
  root.style.setProperty("--palette-default-ink",accentInk(defaults.accent));
  for (const [key] of PALETTE_FIELDS) {
    root.style.setProperty("--palette-default-"+key,defaults[key]);
    if (palette) root.style.setProperty(`--appearance-${key}`, palette[key]);
    else root.style.removeProperty(`--appearance-${key}`);
  }
  if (palette) root.style.setProperty("--appearance-on-accent", accentInk(palette.accent));
  else root.style.removeProperty("--appearance-on-accent");
}

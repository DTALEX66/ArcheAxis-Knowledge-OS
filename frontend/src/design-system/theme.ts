// The two owner-supplied transparent PNGs are shared by the live shell and P19.
import brandMark from "../assets/brand/AAOS-Lockup.png";
import brandIcon from "../assets/brand/AAOS-Icon.png";

export const AAOS_THEMES = [
  { id: "black", label: "深邃黑" },
  { id: "white", label: "珍珠白" },
] as const;

export type AaosThemeId = (typeof AAOS_THEMES)[number]["id"];

/** Theme-specific decorative resources share one source with the theme IDs. */
export const AAOS_THEME_REGISTRY = {
  black: { id: "black", brandMark },
  white: { id: "white", brandMark },
} as const satisfies Record<AaosThemeId, { id: AaosThemeId; brandMark: string }>;

const brandLockup = { src: brandMark, width: 1772, height: 557 } as const;
const brandSymbol = { src: brandIcon, width: 639, height: 545 } as const;

export function brandArtwork(collapsed: boolean) {
  return collapsed ? brandSymbol : brandLockup;
}

const PREFERENCE_KEY = "aaos.ui.theme.v1";

export type ThemePreference = AaosThemeId | "system";
export const SYSTEM_THEME_QUERY = "(prefers-color-scheme: dark)";

export function readThemeMode(storage?: Pick<Storage, "getItem">): ThemePreference {
  try {
    const stored = (storage ?? globalThis.localStorage)?.getItem(PREFERENCE_KEY);
    if (stored === "black" || stored === "system") return stored;
    if (stored === "white") return stored;
  } catch {
    // Private browsing and embedded WebViews may reject localStorage access.
  }
  // Windows desktop starts with the selected charcoal glass and silver palette.
  // Never write a default back to the profile or change the web/mobile fallback.
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window &&
      /\bWindows\b/i.test(window.navigator.userAgent)) return "black";
  return "white";
}

export function resolveTheme(mode: ThemePreference, systemDark?: boolean): AaosThemeId {
  if (mode !== "system") return mode;
  return (systemDark ?? globalThis.matchMedia?.(SYSTEM_THEME_QUERY)?.matches) ? "black" : "white";
}

export function readThemePreference(storage?: Pick<Storage, "getItem">): AaosThemeId {
  return resolveTheme(readThemeMode(storage));
}

export function writeThemePreference(theme: ThemePreference, storage?: Pick<Storage, "setItem">): void {
  try {
    (storage ?? globalThis.localStorage)?.setItem(PREFERENCE_KEY, theme);
  } catch {
    // The selected theme remains active for this session when storage is unavailable.
  }
}

export function applyTheme(theme: AaosThemeId, root: HTMLElement = document.documentElement): void {
  root.dataset.aaosTheme = theme;
}

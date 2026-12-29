// Both themes use the same transparent glass render of the AAOS-2.svg master.
import brandMark from "../assets/brand/AAOS-glass.png";
import brand4K from "../assets/brand/AAOS-glass-4K.png";
export { brand4K };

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

export const BRAND_MARK_SLOT = { width: 592, height: 354 } as const;

const PREFERENCE_KEY = "aaos.ui.theme.v1";

export type ThemePreference = AaosThemeId | "system";
export const SYSTEM_THEME_QUERY = "(prefers-color-scheme: dark)";

export function readThemeMode(storage?: Pick<Storage, "getItem">): ThemePreference {
  try {
    const stored = (storage ?? globalThis.localStorage)?.getItem(PREFERENCE_KEY);
    if (stored === "black" || stored === "system") return stored;
  } catch {
    // Private browsing and embedded WebViews may reject localStorage access.
  }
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

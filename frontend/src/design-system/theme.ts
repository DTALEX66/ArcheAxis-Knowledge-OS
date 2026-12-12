// Owner-selected horizontal artwork. Both themes use the original vector bytes.
import brandMark from "../assets/brand/AAOS-2.svg";

export const AAOS_THEMES = [
  { id: "black", label: "暗黑" },
  { id: "white", label: "纯白" },
] as const;

export type AaosThemeId = (typeof AAOS_THEMES)[number]["id"];

/** Theme-specific decorative resources share one source with the theme IDs. */
export const AAOS_THEME_REGISTRY = {
  black: { id: "black", brandMark },
  white: { id: "white", brandMark },
} as const satisfies Record<AaosThemeId, { id: AaosThemeId; brandMark: string }>;

export const BRAND_MARK_SLOT = { width: 592, height: 174 } as const;

const PREFERENCE_KEY = "aaos.ui.theme.v1";

export function readThemePreference(storage?: Pick<Storage, "getItem">): AaosThemeId {
  try {
    const stored = (storage ?? globalThis.localStorage)?.getItem(PREFERENCE_KEY);
    if (stored === "white" || stored === "blueprint-light") return "white";
  } catch {
    // Private browsing and embedded WebViews may reject localStorage access.
  }
  return "black";
}

export function writeThemePreference(theme: AaosThemeId, storage?: Pick<Storage, "setItem">): void {
  try {
    (storage ?? globalThis.localStorage)?.setItem(PREFERENCE_KEY, theme);
  } catch {
    // The selected theme remains active for this session when storage is unavailable.
  }
}

export function applyTheme(theme: AaosThemeId, root: HTMLElement = document.documentElement): void {
  root.dataset.aaosTheme = theme;
}

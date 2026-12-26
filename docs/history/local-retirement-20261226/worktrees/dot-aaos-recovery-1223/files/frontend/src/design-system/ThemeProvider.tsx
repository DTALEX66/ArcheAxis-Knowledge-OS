import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { applyTheme, readThemeMode, resolveTheme, SYSTEM_THEME_QUERY, writeThemePreference, type AaosThemeId, type ThemePreference } from "./theme";
import { OpticalProvider } from './OpticalLayer';
import { applyPalette, paletteError, readAppearanceState, savePalettes, type Palette } from "./appearance";

type ThemeContextValue = {
  theme: AaosThemeId;
  mode: ThemePreference;
  setTheme: (mode: ThemePreference) => void;
  palette?: Palette;
  backgroundRecovered?: boolean;
  setPreview: (theme: AaosThemeId, palette?: Palette) => void;
  savePalette: (theme: AaosThemeId, palette?: Palette) => boolean;
};
const ThemeContext = createContext<ThemeContextValue>({ theme: "white", mode: "white", setTheme: () => {}, setPreview: () => {}, savePalette: () => false });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState(readThemeMode);
  const [systemDark, setSystemDark] = useState(() => globalThis.matchMedia?.(SYSTEM_THEME_QUERY)?.matches ?? false);
  const [{palettes,recovered}, setAppearance] = useState(readAppearanceState);
  const [preview, setPreviewState] = useState<{ theme: AaosThemeId; palette: Palette }>();
  const theme = resolveTheme(mode, systemDark);
  const palette = palettes[theme];
  const setTheme = useCallback((next: ThemePreference) => {
    setPreviewState(undefined);
    setMode(next);
    writeThemePreference(next);
  }, []);
  useEffect(() => {
    const media = globalThis.matchMedia?.(SYSTEM_THEME_QUERY);
    if (!media) return;
    const update = () => setSystemDark(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const setPreview = useCallback((target: AaosThemeId, next?: Palette) => {
    setPreviewState(next && !paletteError(next, target) ? { theme: target, palette: next } : undefined);
  }, []);
  const savePalette = useCallback((target: AaosThemeId, next?: Palette) => {
    if (next && paletteError(next, target)) return false;
    const updated = { ...palettes };
    if (next) updated[target] = next;
    else delete updated[target];
    if (!savePalettes(updated)) return false;
    setAppearance({palettes:updated,recovered:{...recovered,[target]:false}});
    setPreviewState(undefined);
    return true;
  }, [palettes,recovered]);
  useLayoutEffect(() => {
    applyTheme(theme);
    applyPalette(preview?.theme === theme ? preview.palette : palette);
  }, [theme, palette, preview]);
  const value = useMemo(() => ({ theme, mode, setTheme, palette, backgroundRecovered:recovered[theme], setPreview, savePalette }), [theme, mode, setTheme, palette, recovered, setPreview, savePalette]);
  return <ThemeContext.Provider value={value}><OpticalProvider theme={theme} palette={preview?.theme === theme ? preview.palette : palette}>{children}</OpticalProvider></ThemeContext.Provider>;
}

export function useAaosTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

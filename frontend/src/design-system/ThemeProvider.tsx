import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { applyTheme, readThemeMode, resolveTheme, SYSTEM_THEME_QUERY, writeThemePreference, type AaosThemeId, type ThemePreference } from "./theme";
import {readSideglassLayout,persistSideglassLayout,type SideglassLayoutPreference} from "./sideglassLayoutPreference";
import { deleteStagedWallpaperVideo } from './wallpaperAssets';
import { OpticalProvider } from './OpticalLayer';
import { watchGlassTransparency } from "./glassTransparency";
import { applyPalette, paletteError, readAppearanceState, savePalettes, type Palette } from "./appearance";
import { applySurfaceAppearance, defaultSurfaceAppearance, persistSurfaceAppearance, readSurfaceAppearance, validSurfaceAppearance, type SurfaceAppearance } from "./surfaceAppearance";

type ThemeContextValue = {
  sideglassLayout:SideglassLayoutPreference;
  saveSideglassLayout:(value:SideglassLayoutPreference)=>boolean;
  theme: AaosThemeId;
  mode: ThemePreference;
  setTheme: (mode: ThemePreference) => void;
  palette?: Palette;
  backgroundRecovered?: boolean;
  setPreview: (theme: AaosThemeId, palette?: Palette) => void;
  savePalette: (theme: AaosThemeId, palette?: Palette) => boolean;
  surfaceSaved: SurfaceAppearance;
  surfaceAppearance: SurfaceAppearance;
  previewSurface: (appearance?: SurfaceAppearance) => void;
  saveSurface: (appearance: SurfaceAppearance) => boolean;
};
const ThemeContext = createContext<ThemeContextValue>({ sideglassLayout:"peek",saveSideglassLayout:()=>false,theme: "white", mode: "white", setTheme: () => {}, setPreview: () => {}, savePalette: () => false, surfaceSaved: defaultSurfaceAppearance(), surfaceAppearance: defaultSurfaceAppearance(), previewSurface: () => {}, saveSurface: () => false });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState(readThemeMode);
  const [systemDark, setSystemDark] = useState(() => globalThis.matchMedia?.(SYSTEM_THEME_QUERY)?.matches ?? false);
  const [{palettes,recovered}, setAppearance] = useState(readAppearanceState);
  const [preview, setPreviewState] = useState<{ theme: AaosThemeId; palette: Palette }>();
  const [sideglassLayout,setSideglassLayout]=useState(readSideglassLayout);
  const saveSideglassLayout=useCallback((next:SideglassLayoutPreference)=>{
    if(!persistSideglassLayout(next))return false;
    setSideglassLayout(next);return true;
  },[]);
  const [surfaceSaved, setSurfaceSaved] = useState(readSurfaceAppearance);
  const [surfacePreview, setSurfacePreview] = useState<SurfaceAppearance>();
  const surfaceAppearance = surfacePreview ?? surfaceSaved;
  const previewSurface = useCallback((next?: SurfaceAppearance) => {
    setSurfacePreview(next && validSurfaceAppearance(next) ? next : undefined);
  }, []);
  const saveSurface = useCallback((next: SurfaceAppearance) => {
    if (!persistSurfaceAppearance(next)) return false;
    setSurfaceSaved(next); setSurfacePreview(undefined); return true;
  }, []);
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
    const previousVideo=palettes[target]?.finish?.videoId;
    if(previousVideo && !Object.values(updated).some(value=>value?.finish?.videoId===previousVideo))
      void deleteStagedWallpaperVideo(previousVideo).catch(()=>{});
    setAppearance({palettes:updated,recovered:{...recovered,[target]:false}});
    setPreviewState(undefined);
    return true;
  }, [palettes,recovered]);
  useLayoutEffect(() => watchGlassTransparency(document.documentElement, globalThis.matchMedia?.bind(globalThis)), []);
  const effectivePalette = preview?.theme === theme ? preview.palette : palette;
  useLayoutEffect(() => {
    applyTheme(theme);
    applyPalette(effectivePalette);
    applySurfaceAppearance(surfaceAppearance, theme);
    const root = document.documentElement;
    root.toggleAttribute("data-aaos-neutral-dark-business", theme === "black" &&
      surfaceAppearance.style === "sideglass" && effectivePalette === undefined &&
      surfaceAppearance.tones.black.strength === 0);
    return () => root.removeAttribute("data-aaos-neutral-dark-business");
  }, [theme, effectivePalette, surfaceAppearance]);
  const value = useMemo(() => ({ sideglassLayout,saveSideglassLayout,theme, mode, setTheme, palette, backgroundRecovered:recovered[theme], setPreview, savePalette, surfaceSaved, surfaceAppearance, previewSurface, saveSurface }), [sideglassLayout,saveSideglassLayout,theme, mode, setTheme, palette, recovered, setPreview, savePalette, surfaceSaved, surfaceAppearance, previewSurface, saveSurface]);
  return <ThemeContext.Provider value={value}><OpticalProvider theme={theme} palette={effectivePalette} surfaceStyle={surfaceAppearance.style} ambientTone={surfaceAppearance.tones[theme]}>{children}</OpticalProvider></ThemeContext.Provider>;
}

export function useAaosTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

import { AAOS_THEMES } from "../design-system/theme";
import { useAaosTheme } from "../design-system/ThemeProvider";

export function ThemePicker({ showLabel = false }: { showLabel?: boolean } = {}) {
  const { theme, setTheme } = useAaosTheme();

  return <label className="theme-picker">
    <span className={showLabel ? undefined : "sr-only"}>界面主题</span>
    <select value={theme} onChange={(event) => {
      setTheme(event.currentTarget.value as typeof theme);
    }}>
      {AAOS_THEMES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
    </select>
  </label>;
}

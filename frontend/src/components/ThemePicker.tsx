import { AAOS_THEMES, type ThemePreference } from "../design-system/theme";
import { useAaosTheme } from "../design-system/ThemeProvider";

export function ThemePicker({ showLabel = false }: { showLabel?: boolean } = {}) {
  const { mode, setTheme } = useAaosTheme();

  return <label className="theme-picker">
    <span className={showLabel ? undefined : "sr-only"}>界面主题</span>
    <select value={mode} onChange={(event) => {
      setTheme(event.currentTarget.value as ThemePreference);
    }}>
      {[...AAOS_THEMES].reverse().map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      <option value="system">跟随系统</option>
    </select>
  </label>;
}

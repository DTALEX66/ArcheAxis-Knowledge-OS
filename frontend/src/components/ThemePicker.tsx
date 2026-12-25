import {AaosSelect} from "../design-system/AaosSelect";
import { AAOS_THEMES, type ThemePreference } from "../design-system/theme";
import { useAaosTheme } from "../design-system/ThemeProvider";

export function ThemePicker({ showLabel = false }: { showLabel?: boolean } = {}) {
  const { mode, setTheme } = useAaosTheme();

  return <AaosSelect<ThemePreference> className="theme-picker" label="界面主题" showLabel={showLabel}
    options={[...[...AAOS_THEMES].reverse().map(item=>({value:item.id,label:item.label})),{value:"system",label:"跟随系统"}]}
    value={mode} onValueChange={setTheme}/>;
}

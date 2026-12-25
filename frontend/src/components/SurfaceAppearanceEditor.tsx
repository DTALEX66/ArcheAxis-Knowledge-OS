import { useEffect, useState } from "react";
import { useAaosTheme } from "../design-system/ThemeProvider";
import { GlassRangeControl, GlassSegmentedControl } from "../design-system/GlassControls";
import { AdvancedAppearanceControls } from "./AdvancedAppearanceControls";
import { defaultSurfaceAppearance, neutralTone, toneColor, TONE_LIMITS, type AmbientTone, type SurfaceAppearance } from "../design-system/surfaceAppearance";

const styles = [
  { id: "sideglass", label: "液态玻璃", description: "当前默认风格，保留共享背景、真实光学与停靠导航。" },
  { id: "classic-flat", label: "经典扁平", description: "相同业务与布局，使用实体面板、简洁边界，不启用折射。" }
] as const;
const toneFields: readonly [keyof AmbientTone, string, string][] = [
  ["hue", "色调色相", "°"], ["saturation", "色调饱和度", "%"], ["lightness", "色调明度", "%"], ["strength", "色调强度", "%"]
];

export function SurfaceAppearanceEditor({active = true}: {active?: boolean} = {}) {
  const { theme, surfaceSaved, previewSurface, saveSurface } = useAaosTheme();
  const [draft, setDraft] = useState<SurfaceAppearance>();
  const [message, setMessage] = useState("");
  const value = draft ?? surfaceSaved;
  const tone = value.tones[theme];
  useEffect(() => () => previewSurface(), [previewSurface]);
  useEffect(() => { previewSurface(active ? draft : undefined); }, [active,draft,previewSurface]);
  function change(next: SurfaceAppearance) {
    setDraft(next); setMessage("");
  }
  function changeTone(key: keyof AmbientTone, n: number) {
    change({ ...value, tones: { ...value.tones, [theme]: { ...tone, [key]: n } } });
  }
  function cancel() {
    previewSurface(); setDraft(undefined); setMessage("已取消预览，恢复上次确认的外观；原配色与背景未修改。");
  }
  function save() {
    if (!draft) return;
    if (saveSurface(draft)) { setDraft(undefined); setMessage("风格、色调和高级外观已一起保存并读回核对（本机）。"); }
    else setMessage("本机存储未确认保存，当前仍是外观预览。");
  }
  return <section className="surface-appearance-editor" aria-label="界面风格与色调">
    <h4>界面风格</h4>
    <p>{draft ? "正在预览（未保存）" : "当前已保存设置"} · {styles.find(s => s.id === value.style)?.label}</p>
    <GlassSegmentedControl ariaLabel="外观风格" className="surface-style-options"
      options={styles.map(style => ({value:style.id,label:style.label}))}
      value={value.style} onValueChange={style => change({...value,style})}/>
    <ul className="surface-style-descriptions" aria-label="外观风格说明">
      {styles.map(style => <li key={style.id}><strong>{style.label}：</strong>{style.description}</li>)}
    </ul>
    <div className="surface-tone-controls">
      <h4>{theme === "white" ? "珍珠白" : "深邃黑"} · 背景环境色调</h4>
      <p>作用于真实背景及其取样，不改变正文、语义颜色和已保存图片。色调强度为0时保留原背景。</p>
      <span aria-hidden="true" className="surface-tone-swatch" style={{ background: toneColor(tone) }}/>
      {toneFields.map(([key, label, unit]) => <GlassRangeControl key={key} label={label} unit={unit} min={0} max={TONE_LIMITS[key]} value={tone[key]}
        onValueChange={n => changeTone(key,n)}/>)}
      <small>两主题分别保存色调。现有六项界面颜色在下方独立管理；复杂背景仍须保证实际阅读对比。</small>
    </div>
    <AdvancedAppearanceControls value={value.advanced} onChange={advanced=>change({...value,advanced})}/>
    <div className="appearance-actions">
      <button type="button" className="primary" disabled={!draft} onClick={save}>保存外观与色调</button>
      <button type="button" disabled={!draft} onClick={cancel}>取消外观预览</button>
      <button type="button" onClick={() => change({ ...value, tones: { ...value.tones, [theme]: neutralTone() } })}>重置当前色调</button>
      <button type="button" onClick={() => change({...defaultSurfaceAppearance(),advanced:value.advanced})}>恢复默认风格和两主题色调</button>
    </div>
    <p role="status" className="appearance-status">{message}</p>
  </section>;
}

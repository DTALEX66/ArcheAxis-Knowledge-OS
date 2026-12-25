import { useEffect, useId, useRef, useState } from "react";
import { DEFAULT_PALETTES, encodePalette, HEX_COLOR, MAX_PALETTE_JSON, paletteError, PALETTE_FIELDS, parsePalette, type Palette } from "../design-system/appearance";
import { useAaosTheme } from "../design-system/ThemeProvider";

import { useOpticalImageFailure } from '../design-system/OpticalLayer';
import { baseFinish } from '../design-system/material';
import { MaterialControls } from './MaterialControls';
import { GlassSegmentedControl } from '../design-system/GlassControls';

type Draft = { palette: Palette; reset: boolean };

export function AppearanceEditor() {
  const { theme, palette, backgroundRecovered, setPreview, savePalette, surfaceAppearance } = useAaosTheme();
  // Remount the editor when the effective light/dark base changes, not the app.
  return <PaletteEditor key={theme} theme={theme} saved={palette} backgroundRecovered={backgroundRecovered} classicFlat={surfaceAppearance.style==="classic-flat"} setPreview={setPreview} savePalette={savePalette} />;
}

type Theme = keyof typeof DEFAULT_PALETTES;
function PaletteEditor({ theme, saved, backgroundRecovered, classicFlat, setPreview, savePalette }: {
  theme: Theme;
  saved?: Palette;
  backgroundRecovered?: boolean;
  classicFlat: boolean;
  setPreview: (theme: Theme, palette?: Palette) => void;
  savePalette: (theme: Theme, palette?: Palette) => boolean;
}) {
  const id = useId();
  const imageFailed = useOpticalImageFailure();
  const base = DEFAULT_PALETTES[theme];
  const [section, setSection] = useState<'颜色'|'背景'|'玻璃'>('颜色');
  const [draft, setDraft] = useState<Draft>();
  const [message, setMessage] = useState("");
  const toggle = useRef<HTMLButtonElement>(null);
  const importRevision = useRef(0);
  const edited = draft?.palette ?? saved ?? base;
  const error = draft ? paletteError(edited, theme) : null;
  useEffect(() => () => { importRevision.current++; setPreview(theme); }, [setPreview, theme]);

  const preview = (next: Palette, reset = false) => {
    importRevision.current++;
    setDraft({ palette: next, reset });
    setMessage("");
    setPreview(theme, next);
  };
  const close = (result: string) => {
    importRevision.current++;
    setPreview(theme);
    setDraft(undefined);
    setSection('颜色');
    setMessage(result);
    toggle.current?.focus();
  };
  async function importFile(file?: File) {
    if (!file) return;
    const revision = ++importRevision.current;
    let next: Palette | null = null;
    try { if (file.size <= MAX_PALETTE_JSON) next = parsePalette(await file.text(), theme); }
    catch { /* Report read/validation failure without exposing local filenames. */ }
    if (revision !== importRevision.current) return;
    if (next) preview(next);
    else setMessage("未导入：仅支持同主题的版本 1 调色或版本 2 外观 JSON，且颜色须通过可读性检查。");
  }

  function exportFile() {
    const url = URL.createObjectURL(new Blob([encodePalette(theme, saved ?? base)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `archeaxis-palette-${theme}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }

  return <section className="appearance-editor" aria-labelledby={id + "-title"}>
    <header>
      <div><h4 id={id + "-title"}>调色</h4><p>当前方案：{saved?.name ?? base.name}{saved ? " · 本机自定义" : " · 系统预设"}</p></div>
      <button className="appearance-toggle" ref={toggle} type="button" aria-expanded={!!draft} aria-controls={id + "-controls"}
        onClick={() => draft ? close("已取消，恢复上次保存的颜色。") : preview({ ...(saved ?? base), name: saved?.name ?? `${base.name}副本` })}>
        {draft ? "关闭并取消调色" : "编辑配色"}
      </button>
    </header>
    {(imageFailed || backgroundRecovered) && <p className="appearance-warning" role="alert">背景图片无法读取，已显示当前配色的纯色背景。可重新选择本机图片或保存纯色背景。</p>}
    <div id={id + "-controls"} hidden={!draft}>
      {draft && <>
        <GlassSegmentedControl ariaLabel="外观项目" className="finish-options" options={['颜色','背景','玻璃'] as const} value={section} onValueChange={setSection}/>
        {section==='颜色'?<>
        <label className="appearance-name">方案名称<input value={edited.name} maxLength={40} onChange={event => preview({ ...edited, name: event.target.value })} /></label>
        <div className="appearance-colors" role="group" aria-label="界面颜色">
          {PALETTE_FIELDS.map(([key, label]) => <div className="appearance-color" key={key}>
            <label htmlFor={id + key}>{label}</label>
            <input aria-label={`选择${label}`} type="color" value={HEX_COLOR.test(edited[key]) ? edited[key] : base[key]}
              onChange={event => preview({ ...edited, [key]: event.target.value })} />
            <input id={id + key} value={edited[key]} maxLength={7} spellCheck={false} autoComplete="off"
              aria-invalid={!HEX_COLOR.test(edited[key])} onChange={event => preview({ ...edited, [key]: event.target.value })} />
          </div>)}
        </div>
        </>:<MaterialControls value={edited.finish ?? baseFinish} section={section} change={finish=>preview({...edited,finish})}/>}
        {classicFlat && section==="玻璃" && <p>经典扁平下不启用折射与玻璃光学。这里的参数可保存，切回液态玻璃时恢复。</p>}
        {error && <p className="appearance-warning" role="alert">{error} 暂不应用预览或保存。</p>}
        <div className="appearance-actions">
          <button className="primary" type="button" disabled={!!error} onClick={() => {
            if (savePalette(theme, draft.reset ? undefined : { ...edited, name: edited.name.trim() })) close(draft.reset ? "已恢复默认配色。" : "配色已保存到本机。");
            else setMessage("本机存储不可用，尚未保存配色。");
          }}>保存配色</button>
          <button type="button" onClick={() => close("已取消，恢复上次保存的颜色。")}>取消</button>
          <button type="button" onClick={() => preview(base, true)}>复位到默认</button>
          <button type="button" onClick={exportFile}>导出已保存配色</button>
          <label className="appearance-import">导入配色 JSON<input className="sr-only" type="file" accept=".json,application/json" onChange={event => {
            void importFile(event.target.files?.[0]);
            event.target.value = "";
          }} /></label>
        </div>
      </>}
    </div>
    <p className="appearance-status" role="status">{message}</p>
  </section>;
}

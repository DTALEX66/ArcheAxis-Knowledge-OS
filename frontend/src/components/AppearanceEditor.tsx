import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import { DEFAULT_PALETTES, encodePalette, HEX_COLOR, MAX_PALETTE_JSON, paletteError, restoreDefaultBackgroundPalette, PALETTE_FIELDS, parsePalette, type Palette } from "../design-system/appearance";
import { useAaosTheme } from "../design-system/ThemeProvider";

import { useOpticalImageFailure } from '../design-system/OpticalLayer';
import { builtinWallpaperAvailable } from '../design-system/builtinWallpapers';
import { deleteStagedWallpaperVideo } from '../design-system/wallpaperAssets';
import { baseFinish, defaultWallpaperFinish } from '../design-system/material';
import { MaterialControls } from './MaterialControls';
import { GlassSegmentedControl } from '../design-system/GlassControls';
import { ColorPickerTrigger, SharedColorPicker } from './SharedColorPicker';

type Draft = { palette: Palette; reset: boolean };
type PickerKey = typeof PALETTE_FIELDS[number][0] | "stop";
type PickerTarget = { key: PickerKey; label: string; fallback: string; previous: string; previousReset: boolean; wasEditing:boolean; serial: number };

export function AppearanceEditor({active = true}: {active?: boolean} = {}) {
  const { theme, palette, backgroundRecovered, setPreview, savePalette, surfaceAppearance } = useAaosTheme();
  // Remount the editor when the effective light/dark base changes, not the app.
  return <PaletteEditor key={theme} active={active} theme={theme} saved={palette} backgroundRecovered={backgroundRecovered} classicFlat={surfaceAppearance.style==="classic-flat"} setPreview={setPreview} savePalette={savePalette} />;
}

type Theme = keyof typeof DEFAULT_PALETTES;
function PaletteEditor({ active, theme, saved, backgroundRecovered, classicFlat, setPreview, savePalette }: {
  active: boolean;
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
  const [section, setSection] = useState<'颜色'|'背景'|'玻璃'>('背景');
  const [draft, setDraft] = useState<Draft>();
  const [materialEpoch,setMaterialEpoch]=useState(0);
  const [message, setMessage] = useState("");
  const toggle = useRef<HTMLButtonElement>(null);
  const [picker, setPicker] = useState<PickerTarget>();
  const [pickerOpen,setPickerOpen] = useState(false);
  const pickerTrigger = useRef<HTMLButtonElement | null>(null);
  const pickerSerial = useRef(0);
  const importRevision = useRef(0);
  const stagedVideo = useRef<string>();
  const importInput = useRef<HTMLInputElement>(null);
  const edited = draft?.palette ?? saved ?? base;
  const error = draft ? paletteError(edited, theme) : null;
  const builtinMissing=edited.finish?.kind==='video'&&!!edited.finish.builtinWallpaper&&!builtinWallpaperAvailable(edited.finish.builtinWallpaper);
  useEffect(() => () => { importRevision.current++; setPreview(theme); }, [setPreview, theme]);
  // Retained settings tabs keep local edits, not an invisible global preview.
  useEffect(() => { setPreview(theme, active ? draft?.palette : undefined); }, [active, draft, setPreview, theme]);

  const discardStaged = () => {
    const id=stagedVideo.current;stagedVideo.current=undefined;
    if(id)void deleteStagedWallpaperVideo(id).catch(()=>{});
  };
  useEffect(()=>()=>{const id=stagedVideo.current;if(id)void deleteStagedWallpaperVideo(id).catch(()=>{});},[]);
  const preview = (next: Palette, reset = false) => {
    const videoId=next.finish?.kind==='video'?next.finish.videoId:undefined;
    if(stagedVideo.current!==videoId)discardStaged();
    if(videoId&&videoId!==saved?.finish?.videoId)stagedVideo.current=videoId;
    importRevision.current++;
    // First direct background action enters the existing draft, not storage.
    const named = !draft && !saved && !reset && next.name===base.name ? {...next,name:`${base.name}副本`} : next;
    setDraft({ palette: named, reset });
    setMessage("");
  };
  const colorValue = (key: PickerKey) => key === "stop" ? (edited.finish ?? defaultWallpaperFinish).stop : edited[key];
  const showPicker = (key: PickerKey, label: string, fallback: string, event: MouseEvent<HTMLButtonElement>) => {
    pickerTrigger.current = event.currentTarget;
    setPicker({key,label,fallback,previous:colorValue(key),previousReset:draft?.reset??false,wasEditing:!!draft,serial:++pickerSerial.current});
    setPickerOpen(true);
  };
  const setColor = (key:PickerKey,next:string,reset=false) => {
    if(key==="stop") preview({...edited,finish:{...(edited.finish??defaultWallpaperFinish),stop:next}},reset);
    else preview({...edited,[key]:next},reset);
  };
  const finishPicker = (keep:boolean) => {
    if(!keep && picker){
      // Canceling the first direct pick returns to untouched persisted state.
      if(!picker.wasEditing){setDraft(undefined);setPreview(theme);}
      else if(colorValue(picker.key)!==picker.previous || draft?.reset!==picker.previousReset)
        setColor(picker.key,picker.previous,picker.previousReset);
    }
    setPickerOpen(false);
  };
  // A programmatic section change must not leave a modal over another panel.
  useEffect(() => { if (!active && pickerOpen) finishPicker(false); }, [active, pickerOpen]);
  const restorePickerFocus = (event:Event) => {
    event.preventDefault();
    if(active && pickerTrigger.current?.isConnected) pickerTrigger.current.focus();
  };
  const close = (result: string) => {
    discardStaged();
    importRevision.current++;
    setPreview(theme);
    setDraft(undefined);
    setPickerOpen(false);
    setSection('背景');
    setMaterialEpoch(n=>n+1);
    setMessage(result);
    toggle.current?.focus();
  };
  function restoreDefaultBackground(){
    // Only restore the background; preserve other palette/material fields.
    preview(restoreDefaultBackgroundPalette(edited,theme));
  }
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
      <div><h4 id={id + "-title"}>背景与配色</h4><p>{draft?"正在预览（未保存）":"当前方案"}：{edited.name}{!draft?(saved?" · 本机自定义":" · 系统预设"):""}</p></div>
      <button className="appearance-toggle" ref={toggle} type="button"
        onClick={() => {if(draft)close("已取消，恢复上次保存的外观配置。");else{setSection('颜色');preview({ ...(saved ?? base), name: saved?.name ?? `${base.name}副本` });}}}>
        {draft ? "关闭并取消调色" : "编辑配色"}
      </button>
    </header>
    {builtinMissing&&<p className="appearance-warning">内置动态背景原版未安装，当前使用主题纯色底色。</p>}
    {((imageFailed&&!builtinMissing) || backgroundRecovered) && <p className="appearance-warning" role="alert">背景资源无法读取，已使用静态封面或当前配色底色。可重新选择本机背景。</p>}
    <div id={id + "-controls"} className="appearance-direct-controls">
        <GlassSegmentedControl ariaLabel="外观项目" className="finish-options" options={['背景','颜色','玻璃'] as const} value={section} onValueChange={setSection}/>
        {section==='颜色'?<>
        <label className="appearance-name">方案名称<input value={edited.name} maxLength={40} onChange={event => preview({ ...edited, name: event.target.value })} /></label>
        <div className="appearance-colors" role="group" aria-label="界面颜色">
          {PALETTE_FIELDS.map(([key, label]) => <div className="appearance-color" key={key}>
            <label htmlFor={id + key}>{label}</label>
            <ColorPickerTrigger label={label} value={edited[key]} fallback={base[key]}
              expanded={pickerOpen&&picker?.key===key} onClick={event=>showPicker(key,label,base[key],event)}/>
            <input id={id + key} value={edited[key]} maxLength={7} spellCheck={false} autoComplete="off"
              aria-invalid={!HEX_COLOR.test(edited[key])} onChange={event => preview({ ...edited, [key]: event.target.value })} />
          </div>)}
        </div>
        </>:<MaterialControls key={materialEpoch} value={edited.finish ?? defaultWallpaperFinish} section={section} change={finish=>preview({...edited,finish})}
          canvas={edited.canvas} defaultCanvas={base.canvas} onRestoreDefault={restoreDefaultBackground}
          canvasPickerExpanded={pickerOpen&&picker?.key==="canvas"}
          onPickCanvas={(label,event)=>showPicker("canvas",label,base.canvas,event)}
          gradientPickerExpanded={pickerOpen&&picker?.key==="stop"}
          onPickGradientStop={event=>showPicker("stop","渐变终点",baseFinish.stop,event)}/>}
        {section==="背景" && <small>复杂背景下，品牌与工作台标题自动保持清晰；正文颜色不变。</small>}
        {classicFlat && section==="玻璃" && <p>扁平卡片下不启用折射与玻璃光学。这里的参数可保存，切回苹果液态玻璃时恢复。</p>}
        {error && <p className="appearance-warning" role="alert">{error} 暂不应用预览或保存。</p>}
        <div className="appearance-actions">
          <button className="primary" type="button" disabled={!draft||!!error} onClick={() => {
            if (!draft)return;
            if (savePalette(theme, draft.reset ? undefined : { ...edited, name: edited.name.trim() })) {stagedVideo.current=undefined;close(draft.reset ? "已恢复默认配色。" : "配色已保存到本机。");}
            else setMessage("本机存储不可用，尚未保存配色。");
          }}>保存配色</button>
          <button type="button" disabled={!draft} onClick={() => close("已取消，恢复上次保存的外观配置。")}>取消</button>
          <button type="button" onClick={() => preview(base, true)}>复位到默认</button>
          <button type="button" onClick={exportFile}>导出已保存配色</button>
          <button type="button" className="appearance-import" onClick={()=>importInput.current?.click()}>导入配色 JSON</button>
          <input ref={importInput} aria-label="配色 JSON 文件" tabIndex={-1} type="file" hidden accept=".json,application/json" onChange={event => {
            void importFile(event.target.files?.[0]);
            event.target.value = "";
          }} />
        </div>
        <small className="appearance-save-scope">保存配色会同时保存当前背景、六项颜色和玻璃材质；未保存预览可取消。</small>
    </div>
    {picker && <SharedColorPicker key={picker.serial} open={active && pickerOpen} label={picker.label} value={colorValue(picker.key)} fallback={picker.fallback}
      onValueChange={next=>{if(next!==colorValue(picker.key))setColor(picker.key,next);}} onFinish={finishPicker} restoreFocus={restorePickerFocus}/>}
    <p className="appearance-status" role="status">{message}</p>
  </section>;
}

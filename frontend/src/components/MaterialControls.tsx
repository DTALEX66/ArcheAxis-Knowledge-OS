import {AaosSelect} from "../design-system/AaosSelect";
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { baseFinish, localBackground, limits, type Finish } from '../design-system/material';
import { GlassRangeControl, GlassSegmentedControl } from '../design-system/GlassControls';
import { importWallpaperVideo, deleteStagedWallpaperVideo } from '../design-system/wallpaperAssets';
import { builtinWallpaperAvailable, builtinWallpaperOptions, type BuiltinWallpaperId } from '../design-system/builtinWallpapers';
import { ColorPickerTrigger } from './SharedColorPicker';

export function MaterialControls({value,change,section,canvas,defaultCanvas,onRestoreDefault,canvasPickerExpanded,onPickCanvas,gradientPickerExpanded,onPickGradientStop}:{value:Finish;change:(f:Finish)=>void;section:'背景'|'玻璃';canvas:string;defaultCanvas:string;onRestoreDefault:()=>void;canvasPickerExpanded:boolean;onPickCanvas:(label:string,event:MouseEvent<HTMLButtonElement>)=>void;gradientPickerExpanded:boolean;onPickGradientStop:(event:MouseEvent<HTMLButtonElement>)=>void}) {
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  const revision=useRef(0);
  const input=useRef<HTMLInputElement>(null);
  const videoInput=useRef<HTMLInputElement>(null);
  const missingBuiltin=value.kind==='video'&&!!value.builtinWallpaper&&!builtinWallpaperAvailable(value.builtinWallpaper);
  const invalidate=()=>{revision.current++;setLoading(false);};
  useEffect(()=>{setLoading(false);return()=>{revision.current++;};},[value,section]);
  const update=(patch:Partial<Finish>)=>{
    invalidate();
    const next={...value,...patch};
    if(next.kind!=='image') delete next.image;
    if(next.kind!=='video'){delete next.videoId;delete next.videoPoster;delete next.videoPaused;delete next.builtinWallpaper;}
    if(next.kind==='video'&&patch.videoId)delete next.builtinWallpaper;
    if(next.kind==='video'&&next.builtinWallpaper){delete next.videoId;delete next.videoPoster;}
    change(next);
  };
  const selectKind=(kind:'pearl'|'solid'|'gradient')=>{
    invalidate();setError('');
    if(kind==='pearl'){onRestoreDefault();return;}
    // Newly chosen wallpaper should be visible, without changing a saved
    // opacity until the user explicitly chooses a different type.
    update({kind,...(kind==='gradient'&&value.kind!=='gradient'?{veil:Math.min(value.veil,35)}:{})});
  };
  const chooseBuiltin=(id:BuiltinWallpaperId|'')=>{
    if(!id||!builtinWallpaperAvailable(id))return;
    setError('');
    update({kind:'video',builtinWallpaper:id,videoPaused:false,fit:value.fit==='tile'?'cover':value.fit,...(value.kind!=='video'?{veil:Math.min(value.veil,35)}:{})});
  };
  function range(key:keyof typeof limits,label:string) {
    return <GlassRangeControl label={label} min={key==='size'?50:0} max={limits[key]} value={value[key]} onValueChange={n=>update({[key]:n})}/>;
  }
  async function upload(file:File) {
    const token=++revision.current;setError('');setLoading(true);
    try { const image=await localBackground(file); if(token===revision.current)update({kind:'image',image,...(value.kind!=='image'?{veil:Math.min(value.veil,35)}:{})}); }
    catch {if(token===revision.current){setLoading(false);setError('请选择 8 MB、2400 万像素以内的 PNG 或 JPEG；文件需可解码并能压缩到本机设置容量内。');}}
  }
  async function uploadVideo(file:File) {
    const token=++revision.current;setError('');setLoading(true);
    try{
      const media=await importWallpaperVideo(file);
      if(token!==revision.current){void deleteStagedWallpaperVideo(media.videoId).catch(()=>{});return;}
      update({kind:'video',...media,fit:value.fit==='tile'?'cover':value.fit,...(value.kind!=='video'?{veil:Math.min(value.veil,35)}:{})});
    }catch{if(token===revision.current){setLoading(false);setError('无法读取动态背景。请选择可解码的本机 MP4/WebM（64 MiB、120 秒、4K 以内），并检查本机存储。');}}
  }
  return section==='背景'?<div className="finish-controls">
    <h4 className="aaos-background-heading">背景</h4>
    <div className="finish-options aaos-background-kind"><GlassSegmentedControl ariaLabel="背景类型" options={[{value:'pearl',label:'默认背景'},{value:'solid',label:'纯色'},{value:'gradient',label:'渐变'}] as const} value={value.kind==='video'&&value.builtinWallpaper==='silver'&&canvas.toLowerCase()===defaultCanvas.toLowerCase()?'pearl':value.kind==='solid'||value.kind==='gradient'?value.kind:undefined} onValueChange={selectKind}/></div>
    {builtinWallpaperOptions.some(item=>builtinWallpaperAvailable(item.value))&&<div className="aaos-background-file">
      <AaosSelect<BuiltinWallpaperId|''> label="内置动态背景" value={value.builtinWallpaper??''} options={[{value:'',label:'选择内置主题'},...builtinWallpaperOptions.filter(item=>builtinWallpaperAvailable(item.value))]} onValueChange={chooseBuiltin}/>
      <small>默认：银雾。其余为杏光、碧流、暮紫 · 本机原版 · 静态封面随同主题</small>
    </div>}
    <div className="aaos-background-file">
      <button type="button" className="aaos-background-file-button" onClick={()=>input.current?.click()}>{value.kind==='image'?'更换本机背景图':'选择本机背景图'}</button>
      {/* The real button above opens this chooser; keeping the file input hidden
          leaves one keyboard/pointer target and no clipped sr-only rect in the scroll band. */}
      <input ref={input} aria-label="本机背景图文件" tabIndex={-1} type="file" hidden accept="image/png,image/jpeg" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void upload(file);}}/>
      <small>{value.kind==='image'?'已选本机图片 · 不上传':'自定义图片 · PNG/JPEG · 本机离线'}</small>
    </div>
    <div className="aaos-background-file">
      <button type="button" className="aaos-background-file-button" onClick={()=>videoInput.current?.click()}>{value.kind==='video'&&!value.builtinWallpaper?'更换本机动态背景':'选择本机动态背景'}</button>
      <input ref={videoInput} aria-label="本机动态背景文件" tabIndex={-1} type="file" hidden accept="video/mp4,video/webm,.mp4,.webm" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void uploadVideo(file);}}/>
      <small>MP4/WebM · 本机静音循环 · 低硬件或系统减少动效时停在静态封面 · 动态玻璃使用轻量边缘</small>
      {value.kind==='video'&&!missingBuiltin&&<button type="button" onClick={()=>update({videoPaused:!value.videoPaused})}>{value.videoPaused?'播放动态背景':'暂停动态背景'}</button>}
    </div>
    {loading&&<div className="aaos-background-loading"><span role="status">正在读取本机背景…</span><button type="button" onClick={()=>{invalidate();setError('');}}>取消读取</button></div>}
    {(value.kind==='solid'||value.kind==='gradient')&&<div className="aaos-gradient-stop"><span>{value.kind==='solid'?'纯色背景':'渐变起点'} · {canvas}</span><ColorPickerTrigger label={value.kind==='solid'?'纯色背景':'渐变起点'} value={canvas} fallback={defaultCanvas} expanded={canvasPickerExpanded} onClick={event=>onPickCanvas(value.kind==='solid'?'纯色背景':'渐变起点',event)}/></div>}
    {value.kind==='gradient'&&<><div className="aaos-gradient-stop"><span>渐变终点 · {value.stop}</span><ColorPickerTrigger label="渐变终点" value={value.stop} fallback={baseFinish.stop} expanded={gradientPickerExpanded} onClick={onPickGradientStop}/></div>{range('angle','方向')}</>}
    {(value.kind==='image'||value.kind==='video')&&<><AaosSelect<Finish['fit']> label="铺放" value={value.fit} options={[{value:"cover",label:"填充"},{value:"contain",label:"适应"},...(value.kind==="video"?[]:[{value:"tile" as const,label:"平铺"}])]} onValueChange={fit=>update({fit})}/>{range('size','缩放')}{range('x','水平位置')}{range('y','垂直位置')}</>}
    {(value.kind==='gradient'||value.kind==='image'||value.kind==='video')&&range('veil','遮罩')}
    <small>纯色和渐变起点与当前主题底色同步，并通过原对比度校验。独立环境色调仍可设为 0。本机图片或视频不随 JSON 导出；内置主题只导出主题编号。</small>
    {error&&<p role="alert">{error}</p>}
  </div>:<div className="finish-controls">
    {range('transparency','透明度')}{range('blur','模糊')}{range('refraction','折射强度')}{range('light','边缘高光')}{range('shadow','阴影')}{range('motion','动效')}
    <label className="finish-solid-controls"><input type="checkbox" checked={value.solidControls} onChange={e=>update({solidControls:e.target.checked})}/><span>使用实色控件</span></label>
    <small>复杂背景会自动补足保持文字清晰所需的最低玻璃底色，不改变已保存的透明度或配色。系统减少透明度时使用实色，动效跟随系统限制。</small>
  </div>;
}

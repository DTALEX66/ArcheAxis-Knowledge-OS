import { useEffect, useRef, useState } from 'react';
import { localBackground, limits, type Finish } from '../design-system/material';

export function MaterialControls({value,change,section}:{value:Finish;change:(f:Finish)=>void;section:'背景'|'玻璃'}) {
  const [error,setError]=useState('');
  const revision=useRef(0);
  useEffect(()=>()=>{revision.current++;},[value]);
  const update=(patch:Partial<Finish>)=>{
    const next={...value,...patch};
    if(next.kind!=='image') delete next.image;
    change(next);
  };
  function range(key:keyof typeof limits,label:string) {
    return <label>{label} <span>{value[key]}</span><input type="range" aria-label={label} min={key==='size'?50:0} max={limits[key]} value={value[key]} onChange={e=>update({[key]:e.target.valueAsNumber})}/></label>;
  }
  async function upload(file:File) {
    const token=++revision.current;setError('');
    try { const image=await localBackground(file); if(token===revision.current)update({kind:'image',image}); }
    catch {if(token===revision.current)setError('请选择 8 MB、2400 万像素以内的 PNG 或 JPEG；文件需可解码并能压缩到本机设置容量内。');}
  }
  return section==='背景'?<div className="finish-controls">
    <div className="finish-options">{(['pearl','solid','gradient'] as const).map((kind,index)=><button type="button" key={kind} aria-pressed={value.kind===kind} onClick={()=>update({kind})}>{['星环','纯色','渐变'][index]}</button>)}
      <label className="appearance-import">本机图片<input type="file" className="sr-only" accept="image/png,image/jpeg" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void upload(file);}}/></label>
    </div>
    {value.kind==='gradient'&&<><label>渐变终点<input type="color" value={value.stop} onChange={e=>update({stop:e.target.value})}/></label>{range('angle','方向')}</>}
    {value.kind==='image'&&<><label>铺放<select value={value.fit} onChange={e=>update({fit:e.target.value as Finish['fit']})}><option value="cover">填充</option><option value="contain">适应</option><option value="tile">平铺</option></select></label>{range('size','缩放')}{range('x','水平位置')}{range('y','垂直位置')}</>}
    {(value.kind==='gradient'||value.kind==='image')&&range('veil','遮罩')}
    <small>纯色和渐变起点使用「颜色」里的界面底色。图片压缩保存在本机，不随 JSON 导出。</small>
    {error&&<p role="alert">{error}</p>}
  </div>:<div className="finish-controls">
    {range('transparency','透明度')}{range('blur','模糊')}{range('refraction','折射强度')}{range('light','边缘高光')}{range('shadow','阴影')}{range('motion','动效')}
    <label><input type="checkbox" checked={value.solidControls} onChange={e=>update({solidControls:e.target.checked})}/> 使用实色控件</label>
    <small>系统减少透明度时使用实色。文字区保留可读底色，动效跟随系统限制。</small>
  </div>;
}

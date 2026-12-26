import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_PALETTES, type Palette } from './appearance';
import { baseFinish } from './material';
import { makeLens } from './liquidGeometry';
import type { AaosThemeId } from './theme';

type Scene = { colors:Palette; dark:boolean; source:HTMLCanvasElement };
const SceneContext=createContext<Scene|null>(null);
const ImageFailureContext=createContext(false);
export function useOpticalImageFailure(){return useContext(ImageFailureContext);}
let serial=0;

// A private paint surface shared by all lenses. Never draws an application node, document or desktop.
function paint({source,colors,dark}:Scene,image?:HTMLImageElement) {
  const f=colors.finish??baseFinish;
  const scale=Math.min(devicePixelRatio,1920/innerWidth,1200/innerHeight);
  source.width=Math.round(innerWidth*scale);source.height=Math.round(innerHeight*scale);
  const ctx=source.getContext('2d');if(!ctx)return;
  const w=source.width,h=source.height;
  ctx.fillStyle=colors.canvas;ctx.fillRect(0,0,w,h);
  if(f.kind==='gradient') {
    const a=(f.angle-90)*Math.PI/180,dx=Math.cos(a),dy=Math.sin(a),r=(Math.abs(w*dx)+Math.abs(h*dy))/2;
    const grad=ctx.createLinearGradient(w/2-r*dx,h/2-r*dy,w/2+r*dx,h/2+r*dy);
    grad.addColorStop(0,colors.canvas);grad.addColorStop(1,f.stop);ctx.fillStyle=grad;ctx.fillRect(0,0,w,h);
  } else if(image && f.kind==='image') {
    const ratio=f.size/100*(f.fit==='tile'?scale:(f.fit==='cover'?Math.max:Math.min)(w/image.width,h/image.height));
    const iw=image.width*ratio,ih=image.height*ratio,x=(w-iw)*f.x/100,y=(h-ih)*f.y/100;
    if(f.fit==='tile') {
      const pattern=ctx.createPattern(image,'repeat');
      if(pattern){pattern.setTransform(new DOMMatrix().translate(x,y).scale(ratio));ctx.fillStyle=pattern;ctx.fillRect(0,0,w,h);}
    } else ctx.drawImage(image,x,y,iw,ih);
  } else if(f.kind==='pearl') {
    const glow=ctx.createRadialGradient(w*.63,0,0,w*.63,0,w*.6);
    glow.addColorStop(0,dark?'#28334d':'#d4e0f6');glow.addColorStop(1,colors.canvas);
    ctx.fillStyle=glow;ctx.fillRect(0,0,w,h);
  }
  if(f.kind==='gradient'||f.kind==='image') {
    ctx.globalAlpha=f.veil/100;ctx.fillStyle=colors.canvas;ctx.fillRect(0,0,w,h);ctx.globalAlpha=1;
  }
}

export function OpticalProvider({theme,palette,children}:{theme:AaosThemeId;palette?:Palette;children:ReactNode}) {
  const scene=useMemo(()=>({colors:palette??DEFAULT_PALETTES[theme],dark:theme==='black',source:document.createElement('canvas')}),[theme,palette]);
  const [failedScene,setFailedScene]=useState<Scene|null>(null);
  useLayoutEffect(()=>{
    if(!window.ResizeObserver||!window.matchMedia)return;
    const f=scene.colors.finish??baseFinish;
    const root=document.documentElement;
    let disposed=false,frame=0,image:HTMLImageElement|undefined;
    const refresh=()=>{
      if(disposed)return;
      paint(scene,image);
      scene.source.dispatchEvent(new Event('paint'));
      root.style.setProperty('--lens-shadow',String(f.shadow/100));
      root.dataset.finish=f.kind;
      root.dataset.opticalMotion=f.motion?'on':'off';
    };
    const resize=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(refresh);};
    if(f.kind==='image'&&f.image){const img=new Image();img.onload=()=>{image=img;resize();};img.onerror=()=>{if(!disposed){root.dataset.imageError='true';setFailedScene(scene);resize();}};img.src=f.image;}
    refresh(); window.addEventListener('resize',resize);
    return ()=>{disposed=true;window.removeEventListener('resize',resize);cancelAnimationFrame(frame);scene.source.remove();delete root.dataset.finish;delete root.dataset.opticalMotion;delete root.dataset.imageError;root.style.removeProperty('--lens-shadow');};
  },[scene]);
  return <SceneContext.Provider value={scene}><ImageFailureContext.Provider value={failedScene===scene}>{children}</ImageFailureContext.Provider></SceneContext.Provider>;
}

// A late-mounted workspace (after boot/recovery) always gets the current source.
export function OpticalWall() {
  const scene=useContext(SceneContext), slot=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    if(!scene||!slot.current)return;
    slot.current.append(scene.source);
    return ()=>scene.source.remove();
  },[scene]);
  return <div className="optical-wall" aria-hidden="true" ref={slot}/>;
}

type Role='track'|'selection'|'hero'|'floating'|'segments'|'sidebar';
// The orbital caustic sits behind the letters. It moves only in response to input.
function caustic(ctx:CanvasRenderingContext2D,w:number,h:number,role:Role,dark:boolean,shift:number) {
  ctx.save();ctx.translate(w*(role==='hero'?.82:.56)+shift,h*(role==='sidebar'?.24:.48));
  ctx.rotate(role==='hero'?-.54:-.26);
  const r=role==='hero'?w*.32:role==='sidebar'?w*.92:w*.68;
  const shade=ctx.createLinearGradient(0,-r*.28,0,r*.28);
  const colors=dark?['#202944','#546ea5','#eef5ff','#304d8e','#111529','#8298ca']:['#93acd6','#fdfdff','#fff','#618aca','#dbe5f4','#657eac'];
  colors.forEach((color,i)=>shade.addColorStop([0,.15,.23,.38,.74,1][i],color));
  for(let k=0;k<3;k++){
    ctx.beginPath();ctx.ellipse(0,0,r*(1-k*.095),r*(.31-k*.06),0,0,Math.PI*2);
    ctx.strokeStyle=shade;ctx.lineWidth=Math.max(4,r*(k===1?.095:.042));ctx.stroke();
    ctx.lineWidth=1.2;ctx.strokeStyle='#ffffffac';ctx.stroke();
  }
  ctx.restore();
}

export function OpticalLayer({role}:{role:Role}) {
  const scene=useContext(SceneContext),holder=useRef<HTMLSpanElement>(null);
  useLayoutEffect(()=>{
    const layer=holder.current,host=layer?.parentElement;
    if(!scene||!layer||!host||!window.ResizeObserver||!window.matchMedia)return;
    const {source,colors,dark}=scene,f=colors.finish??baseFinish;
    const solid=matchMedia('(prefers-reduced-transparency: reduce), (forced-colors: active)');
    const still=matchMedia('(prefers-reduced-motion: reduce)');
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    if(!ctx)return;
    let frame=0,shift=0,previous='';
    const id='local-lens-'+(++serial);
    const fallback=()=>{layer.replaceChildren();previous='';host.dataset.optic='solid';};
    const draw=()=>{
      frame=0;
      if(solid.matches||f.solidControls||!CSS.supports('filter','url(#'+id+')'))return fallback();
      const w=layer.clientWidth,h=layer.clientHeight;
      if(!w||!h||w*h>1300000)return fallback();
      const radius=Math.min(parseFloat(getComputedStyle(host).borderTopLeftRadius)||18,w/2,h/2);
      const dpr=Math.min(2,devicePixelRatio,Math.sqrt(1800000/(w*h)));
      const key=[w,h,radius,dpr].join('/');
      if(previous!==key){
        canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
        const svg=makeLens(w,h,radius,f.refraction,Math.min(f.blur,Math.min(w,h)/9),id);
        layer.replaceChildren(svg,canvas);canvas.style.filter=`url(#${id})`;previous=key;
      }
      const rect=layer.getBoundingClientRect();
      ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle=colors.canvas;ctx.fillRect(0,0,w,h);
      ctx.drawImage(source,-rect.left,-rect.top,innerWidth,innerHeight);
      if(f.kind==='pearl')caustic(ctx,w,h,role,dark,shift);
      const edge=Math.min(24,h*.22);
      const veil=ctx.createLinearGradient(0,0,0,h);
      const density=1-f.transparency/100;
      const mid=role==='hero'?.26:role==='track'?.55:role==='selection'?.72:role==='sidebar'?.78:.95;
      const tint=role==='selection'?(dark?'#25334a':colors.panel):colors.panel;
      for(const [point,alpha] of [[0,density*.22],[edge/h,mid+(1-mid)*density],[1-edge/h,mid+(1-mid)*density],[1,density*.18]])veil.addColorStop(point,tint+Math.round(255*alpha).toString(16).padStart(2,'0'));
      ctx.fillStyle=veil;ctx.fillRect(0,0,w,h);
      if(role==='hero'){
        const cover=ctx.createLinearGradient(0,0,w,0);cover.addColorStop(0,colors.panel);cover.addColorStop(.46,colors.panel+'ed');cover.addColorStop(.81,colors.panel+'00');
        ctx.fillStyle=cover;ctx.fillRect(0,0,w,h);
      }
      if(role==='sidebar'||role==='track'||role==='selection'){
        // Protect the text band without losing refraction on the exposed lateral bevel.
        const margin=Math.min(w/4,role==='sidebar'?17:10);
        const band=ctx.createLinearGradient(0,0,w,0);
        for(const [p,a] of [[0,0],[margin/w,.24],[1-margin/w,.24],[1,0]])band.addColorStop(p,tint+Math.round(255*a).toString(16).padStart(2,'0'));
        ctx.fillStyle=band;ctx.fillRect(0,0,w,h);
      }
      layer.style.setProperty('--lens-light',String(f.light/100));
      layer.style.setProperty('--lens-shift',`${50+shift}%`);host.dataset.optic='lens';
    };
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(()=>{try{draw();}catch{fallback();}});};
    const move=(e:PointerEvent)=>{
      if(still.matches||!f.motion||solid.matches||f.solidControls)return;
      const r=host.getBoundingClientRect();shift=((e.clientX-r.left)/r.width-.5)*f.motion*.65;schedule();
    };
    const reset=()=>{shift=0;schedule();};
    const target=role==='selection'?host.parentElement??host:host;
    const realign=(event:Event)=>{if(event.target instanceof Element && event.target!==host && event.target.contains(host))schedule();};
    const settle=()=>schedule();
    document.addEventListener('scroll',realign,true);
    host.addEventListener('transitionend',settle);
    const observer=new ResizeObserver(schedule);observer.observe(layer);
    source.addEventListener('paint',schedule);solid.addEventListener('change',reset);still.addEventListener('change',reset);
    target.addEventListener('pointermove',move,{passive:true});target.addEventListener('pointerleave',reset);
    canvas.addEventListener('contextlost',fallback);canvas.addEventListener('contextrestored',schedule);
    schedule();
    return ()=>{document.removeEventListener('scroll',realign,true);host.removeEventListener('transitionend',settle);observer.disconnect();cancelAnimationFrame(frame);source.removeEventListener('paint',schedule);solid.removeEventListener('change',reset);still.removeEventListener('change',reset);target.removeEventListener('pointermove',move);target.removeEventListener('pointerleave',reset);canvas.removeEventListener('contextlost',fallback);canvas.removeEventListener('contextrestored',schedule);layer.replaceChildren();delete host.dataset.optic;};
  },[scene,role]);
  return scene?<span className="optical-film" aria-hidden="true" ref={holder}/>:null;
}

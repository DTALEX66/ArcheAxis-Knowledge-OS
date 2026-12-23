import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_PALETTES, PALETTE_FIELDS, type Palette } from './appearance';
import { baseFinish } from './material';
import { makeLens } from './liquidGeometry';
import type { AaosThemeId } from './theme';

type Scene = { colors:Palette; dark:boolean; source:HTMLCanvasElement };
const SceneContext=createContext<Scene|null>(null);
const ImageFailureContext=createContext(false);
export function useOpticalImageFailure(){return useContext(ImageFailureContext);}
export function useLiveNavBackdropSettings(){
  const scene=useContext(SceneContext);
  const f=scene?.colors.finish??baseFinish;
  return {enabled:Boolean(scene)&&f.kind==='pearl'&&!f.solidControls,strength:f.refraction/52};
}
let serial=0;
function stockPearl(colors:Palette,dark:boolean) {
  const baseline=DEFAULT_PALETTES[dark?'black':'white'];
  return (colors.finish??baseFinish).kind==='pearl'&&PALETTE_FIELDS.every(([key])=>colors[key].toLowerCase()===baseline[key].toLowerCase());
}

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
    // Use the user's exact custom canvas. Only stock Pearl gets a subdued neutral atmosphere.
    const stockCanvas=stockPearl(colors,dark);
    const pearlBase=stockCanvas?(dark?'#121214':'#f5f5f7'):colors.canvas;
    ctx.fillStyle=pearlBase;ctx.fillRect(0,0,w,h);
    ctx.globalAlpha=stockCanvas?1:.14;
    const glow=ctx.createRadialGradient(w*.63,0,0,w*.63,0,Math.max(w*.65,h));
    glow.addColorStop(0,dark?'#29292c':'#e8e8eb');glow.addColorStop(1,pearlBase);
    ctx.fillStyle=glow;ctx.fillRect(0,0,w,h);
    // Continuous pearl atmosphere, visible beneath the entire desktop chrome;
    // smooth illumination rather than a painted opaque strip under the toolbar.
    const haze=ctx.createRadialGradient(w*.06,h*.04,0,w*.06,h*.04,w*.58);
    haze.addColorStop(0,dark?'#3b3b4050':'#ffffffa0');haze.addColorStop(.52,dark?'#30303328':'#fafafa50');haze.addColorStop(1,'#ffffff00');
    ctx.fillStyle=haze;ctx.fillRect(0,0,w,h);
    const bloom=ctx.createRadialGradient(w*.94,h*.14,0,w*.94,h*.14,w*.48);
    bloom.addColorStop(0,dark?'#33333744':'#dedee330');bloom.addColorStop(1,'#ffffff00');
    ctx.fillStyle=bloom;ctx.fillRect(0,0,w,h);
    if(stockCanvas){
      // Soft pearl/silver illumination local to the navigation plane. The
      // real backdrop map refracts this source; never draw over actual text.
      // Illuminated local fields with soft falloff rather than a full-width
      // silver band. Positions follow desktop chrome zones, not app/OS capture.
      for(const [x,y,r] of [[w*.075,h*.015,w*.146],[w*.32,h*.032,w*.23],[w*.87,h*.025,w*.16]]){
        const local=ctx.createRadialGradient(x,y,0,x,y,r);
        local.addColorStop(0,dark?'#878b9650':'#ffffffb0');
        local.addColorStop(.32,dark?'#68717f22':'#c5c9d240');
        local.addColorStop(.55,dark?'#9699a01e':'#ffffff42');
        local.addColorStop(1,'#ffffff00');
        ctx.fillStyle=local;ctx.fillRect(Math.max(0,x-r),0,Math.min(w,x+r)-Math.max(0,x-r),Math.min(h,y+r));
      }
      const left=ctx.createRadialGradient(w*.035,h*.24,0,w*.035,h*.24,w*.19);
      left.addColorStop(0,dark?'#77778028':'#ffffffa0');left.addColorStop(.42,dark?'#43434b15':'#d6d8de45');left.addColorStop(1,'#ffffff00');
      ctx.fillStyle=left;ctx.fillRect(0,0,w*.28,h*.75);
      // One shared painted light field for all stock glass surfaces. Broad,
      // softly fading orbital arcs beneath chrome; low-chroma spectral edge
      // strokes supply real source variation for displacement near the rim.
      const trace=(x:number,y:number,rx:number,ry:number,tilt:number,start:number,end:number)=>{
        const g=ctx.createLinearGradient(x-rx,y-ry,x+rx,y+ry);
        const stops=dark?['#b9cbe500','#a6b7d549','#e6eef266','#ddcdd64b','#a1b1d100']:['#a8b8d000','#b2c6df42','#ffffffec','#e9d9cc60','#c7d4e100'];
        stops.forEach((color,i)=>g.addColorStop([0,.25,.49,.71,1][i],color));
        ctx.save();ctx.lineCap='round';ctx.beginPath();ctx.ellipse(x,y,rx,ry,tilt,start,end);
        ctx.strokeStyle=g;ctx.shadowColor=dark?'#bac7e044':'#ffffffb8';ctx.shadowBlur=Math.max(3,5*scale);
        ctx.lineWidth=dark?3*scale:4*scale;ctx.stroke();
        ctx.shadowBlur=0;ctx.lineWidth=.85*scale;ctx.stroke();
        ctx.restore();
      };
      // Confine visible arc light to the primary glass itself. The left glass
      // already draws a bounded local caustic; do not draw a hard orbital line
      // across the logo, underlying paper or every page's outer wallpaper.
      const bar=document.querySelector<HTMLElement>('.fusion-header .tide-areas')?.getBoundingClientRect();
      const barLeft=bar?.width ? bar.left*scale : w*.19;
      const top=bar?.height ? bar.top*scale : 12*scale;
      const bw=bar?.width ? bar.width*scale : w*.40;
      const bh=bar?.height ? bar.height*scale : 52*scale;
      ctx.save();ctx.beginPath();ctx.roundRect(barLeft+2*scale,top+2*scale,bw-4*scale,bh-4*scale,Math.max(5,(bh-4*scale)/2));ctx.clip();
      ctx.globalAlpha=.6;
      trace(barLeft+bw*.50,top+bh*.18,bw*.46,bh*.53,-.065,.04,Math.PI*.96);
      trace(barLeft+bw*.50,top+bh*.19,bw*.41,bh*.41,-.065,.08,Math.PI*.92);
      ctx.restore();
    }
    ctx.globalAlpha=1;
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
      if(stockPearl(scene.colors,scene.dark))root.dataset.pearlStock='true';else delete root.dataset.pearlStock;
      root.dataset.opticalMotion=f.motion?'on':'off';
    };
    const resize=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(refresh);};
    if(f.kind==='image'&&f.image){const img=new Image();img.onload=()=>{image=img;resize();};img.onerror=()=>{if(!disposed){root.dataset.imageError='true';setFailedScene(scene);resize();}};img.src=f.image;}
    refresh(); window.addEventListener('resize',resize);
    return ()=>{disposed=true;window.removeEventListener('resize',resize);cancelAnimationFrame(frame);scene.source.remove();delete root.dataset.finish;delete root.dataset.pearlStock;delete root.dataset.opticalMotion;delete root.dataset.imageError;root.style.removeProperty('--lens-shadow');};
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
  const colors=dark?['#28282c','#707078','#f0f1f4','#4a4b51','#17171b','#96969d']:['#aaaab0','#fdfdff','#fff','#9f9fa7','#e6e6e9','#a8a8af'];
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
    // The stock pearl rim needs definition without changing custom finishes or text.
    const stock=stockPearl(colors,dark);
    const pearlChrome=f.kind==='pearl'&&(role==='selection'||role==='sidebar');
    const strength=pearlChrome
      ? f.refraction + (52-f.refraction)*f.refraction/52*.55
      : f.refraction;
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
        const svg=makeLens(w,h,radius,strength,Math.min(f.blur,Math.min(w,h)/9),id);
        layer.replaceChildren(svg,canvas);canvas.style.filter=`url(#${id})`;previous=key;
      }
      const rect=layer.getBoundingClientRect();
      ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle=colors.canvas;ctx.fillRect(0,0,w,h);
      ctx.drawImage(source,-rect.left,-rect.top,innerWidth,innerHeight);
      if(f.kind==='pearl'){ctx.save();if(stock&&role!=='hero')ctx.globalAlpha=.48;caustic(ctx,w,h,role,dark,shift);ctx.restore();}
      if(f.kind==='pearl'&&role==='track'){
        // Shared illuminated meniscus underneath the active refractive lens.
        // It is a local optical source; the actual navigation glyphs stay above it.
        ctx.save();ctx.lineCap='round';const wave=ctx.createLinearGradient(0,0,w,0);
        const colors=dark?['#5d5d6500','#a5a5b068','#e4e4ed8a','#77778238','#42424600']:['#c0c0c600','#b8b8bd44','#ffffffcc','#d1d1d680','#a9a9b000'];
        colors.forEach((color,i)=>wave.addColorStop([0,.22,.47,.72,1][i],color));
        ctx.strokeStyle=wave;ctx.lineWidth=Math.min(7,h*.14);ctx.beginPath();
        ctx.moveTo(0,h*.67);ctx.bezierCurveTo(w*.22,h*.34,w*.44,h*.91,w*.65,h*.63);ctx.bezierCurveTo(w*.80,h*.44,w*.90,h*.71,w,h*.45);ctx.stroke();ctx.restore();
      }
      if(pearlChrome){
        // A compact optical source, below the displacement filter and above the
        // scheme-coloured wallpaper. The later centre tint keeps glyphs clear.
        const rim=ctx.createLinearGradient(0,0,w,h*.8);
        const stops: [number,string][] = dark
          ? [[0,'#00000000'],[.026,'#9cbfff47'],[.053,'#d1ebff8a'],[.083,'#95aaff28'],[.115,'#00000000'],[.88,'#00000000'],[.955,'#79a4fc38'],[1,'#00000000']]
          : [[0,'#ffffff00'],[.026,'#7a94bf46'],[.053,'#ffffffe8'],[.083,'#b4d6fe55'],[.115,'#ffffff00'],[.88,'#ffffff00'],[.955,'#7593bf45'],[1,'#ffffff00']];
        for(const [at,color] of stops)rim.addColorStop(at,color);
        ctx.fillStyle=rim;ctx.fillRect(0,0,w,h);
      }
      const edge=Math.min(24,h*.22);
      const veil=ctx.createLinearGradient(0,0,0,h);
      const density=1-Math.min(1,f.transparency/100*(stock&&role!=='hero'?1.20:1));
      const mid=role==='hero'?.26:role==='track'?(stock?.18:f.kind==='pearl'?.29:.55):role==='selection'?(stock?.40:f.kind==='pearl'?.56:.72):role==='sidebar'?(stock?.32:f.kind==='pearl'?.48:.78):.95;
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
        // The dark selected label keeps its approved accent. Protect its central
        // glyph background from bright caustics; leave lateral glass edges intact.
        const darkSelection=dark&&role==='selection';
        const bandTint=darkSelection?'#172236':tint;
        const bandAlpha=darkSelection ? .64 : .24;
        for(const [p,a] of [[0,0],[margin/w,bandAlpha],[1-margin/w,bandAlpha],[1,0]])band.addColorStop(p,bandTint+Math.round(255*a).toString(16).padStart(2,'0'));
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

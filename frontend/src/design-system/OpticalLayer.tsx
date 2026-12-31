import approvedLakeOrbit from '../assets/sideglass/approved-lake-orbit.png';
import classicSea from '../assets/tide/sea.webp';
import classicNight from '../assets/tide/night.webp';
import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_PALETTES, PALETTE_FIELDS, type Palette } from './appearance';
import { baseFinish } from './material';
import { builtinWallpaper, wallpaperVariant, shouldPlayWallpaper } from './builtinWallpapers';
import { getWallpaperVideo, wallpaperVideoType, revokeWallpaperVideoUrl } from './wallpaperAssets';
import { makeLens } from './liquidGeometry';
import { MATERIAL_RIM_PROFILE, rasterizeSideglassRim, rasterizeSideglassRimTiles } from './sideglassRim';
import type { AaosThemeId } from './theme';

import { neutralTone, toneColor, type AmbientTone, type SurfaceStyle } from './surfaceAppearance';
import { ADVANCED_GEOMETRY_EVENT } from './advancedAppearance';
import { mountWallpaperReadability } from './wallReadability';
import { mountMaterialReadability } from './materialReadability';

type Scene = { colors:Palette; dark:boolean; source:HTMLCanvasElement; surfaceStyle:SurfaceStyle; ambientTone:AmbientTone };
const SceneContext=createContext<Scene|null>(null);
const ImageFailureContext=createContext(false);
export function useOpticalImageFailure(){return useContext(ImageFailureContext);}
export function useLiveNavBackdropSettings(){
  const scene=useContext(SceneContext);
  const f=scene?.colors.finish??baseFinish;
  return {enabled:Boolean(scene)&&scene?.surfaceStyle!=='classic-flat'&&f.kind==='pearl'&&!f.solidControls&&!usesApprovedSideglass(scene!.colors,scene!.dark),strength:f.refraction/52};
}
let serial=0;
const rimSources=new WeakMap<HTMLCanvasElement,ImageData>();
/** Owner-selected independent lake/planet image, not a raster UI.
 * Only the original stock Pearl canvas uses it. Local images, gradients, solid
 * fills and custom canvas colors continue to own their independent settings. */
export function usesApprovedSideglass(colors:Palette,dark:boolean) {
  return (colors.finish??baseFinish).kind==='pearl' &&
    colors.canvas.toLowerCase()===DEFAULT_PALETTES[dark?'black':'white'].canvas.toLowerCase();
}
export function coverImageRect(w:number,h:number,iw:number,ih:number) {
  const scale=Math.max(w/iw,h/ih);
  return {x:(w-iw*scale)/2,y:(h-ih*scale)/2,width:iw*scale,height:ih*scale};
}
function stockPearl(colors:Palette,dark:boolean) {
  const baseline=DEFAULT_PALETTES[dark?'black':'white'];
  return (colors.finish??baseFinish).kind==='pearl'&&PALETTE_FIELDS.every(([key])=>colors[key].toLowerCase()===baseline[key].toLowerCase());
}

// A private paint surface shared by all lenses. Never draws an application node, document or desktop.
function paint({source,colors,dark,surfaceStyle,ambientTone}:Scene,image?:HTMLImageElement,video?:HTMLVideoElement) {
  const f=colors.finish??baseFinish;
  rimSources.delete(source);
  const scale=Math.min(devicePixelRatio,1920/innerWidth,1200/innerHeight);
  const width=Math.round(innerWidth*scale),height=Math.round(innerHeight*scale);
  if(source.width!==width)source.width=width;if(source.height!==height)source.height=height;
  const ctx=source.getContext('2d',{willReadFrequently:true});if(!ctx)return;
  const w=source.width,h=source.height;
  ctx.fillStyle=colors.canvas;ctx.fillRect(0,0,w,h);
  if(f.kind==='gradient') {
    const a=(f.angle-90)*Math.PI/180,dx=Math.cos(a),dy=Math.sin(a),r=(Math.abs(w*dx)+Math.abs(h*dy))/2;
    const grad=ctx.createLinearGradient(w/2-r*dx,h/2-r*dy,w/2+r*dx,h/2+r*dy);
    grad.addColorStop(0,colors.canvas);grad.addColorStop(1,f.stop);ctx.fillStyle=grad;ctx.fillRect(0,0,w,h);
  } else if(f.kind==='video' && (video||image)) {
    const visual=video??image!;
    const vw=video?.videoWidth??image!.naturalWidth,vh=video?.videoHeight??image!.naturalHeight;
    if(vw>0&&vh>0){
      const ratio=f.size/100*(f.fit==='contain'?Math.min:Math.max)(w/vw,h/vh);
      const iw=vw*ratio,ih=vh*ratio;
      ctx.drawImage(visual,(w-iw)*f.x/100,(h-ih)*f.y/100,iw,ih);
    }
  } else if(image && f.kind==='image') {
    const ratio=f.size/100*(f.fit==='tile'?scale:(f.fit==='cover'?Math.max:Math.min)(w/image.width,h/image.height));
    const iw=image.width*ratio,ih=image.height*ratio,x=(w-iw)*f.x/100,y=(h-ih)*f.y/100;
    if(f.fit==='tile') {
      const pattern=ctx.createPattern(image,'repeat');
      if(pattern){pattern.setTransform(new DOMMatrix().translate(x,y).scale(ratio));ctx.fillStyle=pattern;ctx.fillRect(0,0,w,h);}
    } else ctx.drawImage(image,x,y,iw,ih);
  } else if(image && usesApprovedSideglass(colors,dark)) {
    const area=coverImageRect(w,h,image.naturalWidth||image.width,image.naturalHeight||image.height);
    ctx.drawImage(image,area.x,area.y,area.width,area.height);
    if(dark&&surfaceStyle==='sideglass'){ctx.fillStyle='#050b17';ctx.globalAlpha=.68;ctx.fillRect(0,0,w,h);ctx.globalAlpha=1;}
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
  if(f.kind==='gradient'||f.kind==='image'||f.kind==='video') {
    ctx.globalAlpha=f.veil/100;ctx.fillStyle=colors.canvas;ctx.fillRect(0,0,w,h);ctx.globalAlpha=1;
  }
  if(ambientTone.strength>0){ctx.globalAlpha=ambientTone.strength/100;ctx.fillStyle=toneColor(ambientTone);ctx.fillRect(0,0,w,h);ctx.globalAlpha=1;}
}

const NEUTRAL_AMBIENT_TONE=neutralTone();
export function OpticalProvider({theme,palette,children,surfaceStyle='sideglass',ambientTone=NEUTRAL_AMBIENT_TONE}:{theme:AaosThemeId;palette?:Palette;children:ReactNode;surfaceStyle?:SurfaceStyle;ambientTone?:AmbientTone}) {
  const scene=useMemo(()=>({colors:palette??DEFAULT_PALETTES[theme],dark:theme==='black',source:document.createElement('canvas'),surfaceStyle,ambientTone}),[theme,palette,surfaceStyle,ambientTone]);
  const [failedScene,setFailedScene]=useState<Scene|null>(null);
  const builtinId=scene.colors.finish?.builtinWallpaper;
  const [variant,setVariant]=useState(()=>wallpaperVariant(innerWidth,innerHeight));
  useLayoutEffect(()=>{
    if(!builtinId)return;
    const size=()=>setVariant(wallpaperVariant(innerWidth,innerHeight));
    size();window.addEventListener('resize',size);
    return ()=>window.removeEventListener('resize',size);
  },[builtinId]);
  useLayoutEffect(()=>{
    if(!window.ResizeObserver||!window.matchMedia)return;
    const f=scene.colors.finish??baseFinish;
    const root=document.documentElement;
    let disposed=false,frame=0,image:HTMLImageElement|undefined;
    const dynamic=f.kind==='video';
    const custom=f.kind==='gradient'||f.kind==='image'||dynamic;
    const readability=mountWallpaperReadability(scene.source,scene.colors,custom,scene.surfaceStyle==='classic-flat',"window",dynamic);
    const materialReadability=mountMaterialReadability(scene.source,scene.colors,scene.dark,custom&&scene.surfaceStyle==='sideglass'&&!f.solidControls,dynamic);
    const refresh=()=>{
      if(disposed)return;
      paint(scene,image);
      scene.source.dispatchEvent(new Event('paint'));
      root.style.setProperty('--lens-shadow',String(f.shadow/100));
      root.dataset.finish=f.kind;
      if(stockPearl(scene.colors,scene.dark))root.dataset.pearlStock='true';else delete root.dataset.pearlStock;
      if(usesApprovedSideglass(scene.colors,scene.dark)&&image)root.dataset.sideglassBackdrop=scene.surfaceStyle==='classic-flat'?'classic':'approved';else delete root.dataset.sideglassBackdrop;
      root.dataset.opticalMotion=f.motion?'on':'off';
      root.dataset.sideglassSolid=f.solidControls?'true':'false';
      root.style.setProperty('--sideglass-plane-density',String(Math.max(74,100-f.transparency*.38))+'%');
      root.style.setProperty('--sideglass-control-density',String(Math.max(67,100-f.transparency*.55))+'%');
      // Exact owner baseline at the existing default transparency/blur, with
      // continuous actual adjustment for custom backgrounds and appearance.
      const shift=(42-f.transparency)*.76;
      for(const [key,base] of [['pane-a',79],['pane-b',53],['pane-c',53],['pane-d',69],['control-a',88],['control-b',47],['control-c',38],['control-d',70]] as const)
        root.style.setProperty('--sideglass-'+key,Math.min(100,Math.max(22,base+shift))+'%');
      root.style.setProperty('--sideglass-pane-blur',(f.blur<=2?31*f.blur/2:31+(f.blur-2)*1.4)+'px');
      root.style.setProperty('--sideglass-control-blur',(f.blur<=2?19*f.blur/2:19+(f.blur-2)*1.2)+'px');
      readability.refresh();
      materialReadability.refresh();
    };
    const resize=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(refresh);};
    const builtin=builtinId?builtinWallpaper(builtinId,variant):undefined;
    const imageSource=dynamic?(builtinId?builtin?.poster:f.videoPoster):f.kind==='image'&&f.image ? f.image : usesApprovedSideglass(scene.colors,scene.dark)?(scene.surfaceStyle==='classic-flat'?(scene.dark?classicNight:classicSea):approvedLakeOrbit):undefined;
    if(imageSource){const img=new Image();img.onload=()=>{if(disposed)return;image=img;delete root.dataset.imageError;resize();};img.onerror=()=>{if(!disposed){root.dataset.imageError='true';setFailedScene(scene);resize();}};img.src=imageSource;}
    let video:HTMLVideoElement|undefined,videoUrl:string|undefined,videoFrame=0,loadTimeout=0,playing=false,failedVideo=false,playEpoch=0,lastFrame=0;
    const still=window.matchMedia('(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (forced-colors: active)');
    const canPlay=()=>!disposed&&!failedVideo&&shouldPlayWallpaper({
      paused:!!f.videoPaused,reduced:still.matches,hidden:document.visibilityState==='hidden',motion:f.motion,
      cores:navigator.hardwareConcurrency,memory:(navigator as Navigator & {deviceMemory?:number}).deviceMemory
    });
    const stopVideo=()=>{
      playEpoch++;playing=false;cancelAnimationFrame(videoFrame);videoFrame=0;video?.pause();
      if(dynamic&&!disposed){root.dataset.wallpaperVideoState='paused';refresh();}
    };
    const failVideo=()=>{
      if(disposed)return;
      failedVideo=true;stopVideo();root.dataset.wallpaperVideoState='fallback';if(!imageSource)root.dataset.imageError='true';setFailedScene(scene);
    };
    const tick=(now:number)=>{
      if(!playing||!video||!canPlay())return;
      if(now-lastFrame>=1000/12&&video.readyState>=2){
        lastFrame=now;
        try{paint(scene,image,video);scene.source.dispatchEvent(new Event('wall-frame'));}catch{failVideo();return;}
      }
      videoFrame=requestAnimationFrame(tick);
    };
    const resume=()=>{
      if(!dynamic||failedVideo)return;
      if(!canPlay()){stopVideo();return;}
      if(!video){startVideo();return;}
      if(video.readyState<2)return;
      if(playing)return;
      const epoch=++playEpoch;
      void video.play().then(()=>{
        if(epoch!==playEpoch||!canPlay())return;
        playing=true;root.dataset.wallpaperVideoState='playing';videoFrame=requestAnimationFrame(tick);
      }).catch(()=>{if(epoch===playEpoch)failVideo();});
    };
    let opening=false;
    const startVideo=()=>{
      if(opening||video||disposed||failedVideo)return;
      opening=true;root.dataset.wallpaperVideoState='loading';
      void (async()=>{
        let mediaSource:string;
        if(builtinId){
          if(!builtin?.video)throw Error('missing built-in asset');
          mediaSource=builtin.video;
        }else{
          const blob=await getWallpaperVideo(f.videoId??'');
          if(!blob||await wallpaperVideoType(blob)!==blob.type)throw Error('asset');
          if(disposed)return;
          videoUrl=URL.createObjectURL(blob); mediaSource=videoUrl;
        }
        if(disposed)return;
        video=document.createElement('video');
        video.muted=true;video.disableRemotePlayback=true;video.loop=true;video.playsInline=true;video.preload='auto';
        video.onerror=()=>{window.clearTimeout(loadTimeout);failVideo();};
        loadTimeout=window.setTimeout(failVideo,10000);
        video.onloadeddata=()=>{
          window.clearTimeout(loadTimeout);
          if(disposed||!video)return;
          if(!Number.isFinite(video.duration)||video.duration<=0||video.duration>120||
            !video.videoWidth||!video.videoHeight||video.videoWidth*video.videoHeight>3840*2160||Math.max(video.videoWidth,video.videoHeight)>3840){failVideo();return;}
          if(builtinId){
            const [w,h]=variant.split('x').map(Number);
            if(video.videoWidth!==w||video.videoHeight!==h||Math.abs(video.duration-24)>.05){failVideo();return;}
          }
          resume();
        };video.src=mediaSource;
      })().catch(failVideo);
    };
    if(dynamic){
      document.addEventListener('visibilitychange',resume);still.addEventListener('change',resume);
      if(builtinId&&!builtin?.video){failVideo();}
      else if(builtinId&&!canPlay()){stopVideo();}
      else startVideo();
    }
    refresh(); window.addEventListener('resize',resize);
    return ()=>{disposed=true;window.clearTimeout(loadTimeout);stopVideo();if(video){video.onerror=null;video.onloadeddata=null;video.removeAttribute('src');video.load();}if(videoUrl)revokeWallpaperVideoUrl(videoUrl);
      if(dynamic){still.removeEventListener('change',resume);document.removeEventListener('visibilitychange',resume);delete root.dataset.wallpaperVideoState;}
      readability.dispose();materialReadability.dispose();window.removeEventListener('resize',resize);cancelAnimationFrame(frame);scene.source.remove();delete root.dataset.finish;delete root.dataset.pearlStock;delete root.dataset.opticalMotion;delete root.dataset.imageError;delete root.dataset.sideglassBackdrop;delete root.dataset.sideglassSolid;root.style.removeProperty('--sideglass-plane-density');root.style.removeProperty('--sideglass-control-density');for(const key of ['pane-a','pane-b','pane-c','pane-d','control-a','control-b','control-c','control-d','pane-blur','control-blur'])root.style.removeProperty('--sideglass-'+key);root.style.removeProperty('--lens-shadow');};
  },[scene,builtinId,builtinId?variant:undefined]);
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

/** Settings sample draws only the same owned wallpaper canvas, never the app
 * window or any business content. The miniature controls are normal CSS. */
export function OpticalBackdropPreview() {
  const scene=useContext(SceneContext),target=useRef<HTMLCanvasElement>(null);
  useLayoutEffect(()=>{
    const canvas=target.current;if(!scene||!canvas)return;
    const sample=canvas.parentElement;
    const finish=scene.colors.finish??baseFinish;
    const dynamic=finish.kind==='video';
    const readability=sample && (finish.kind==='gradient'||finish.kind==='image'||dynamic)
      ? mountWallpaperReadability(canvas,scene.colors,true,scene.surfaceStyle==='classic-flat',sample,dynamic)
      : undefined;
    const rims=Array.from(sample?.querySelectorAll<HTMLCanvasElement>(".appearance-sample-rim")??[]);
    const solid=window.matchMedia?.('(prefers-reduced-transparency: reduce), (forced-colors: active)');
    const clearRims=()=>{for(const rim of rims){rim.width=0;rim.height=0;}};
    const draw=(motionFrame?:Event)=>{
      if(!scene.source.width||!scene.source.height||!canvas.clientWidth||!canvas.clientHeight)return;
      const width=Math.min(768,Math.round(canvas.clientWidth*Math.min(2,window.devicePixelRatio||1))),height=Math.max(1,Math.round(width*canvas.clientHeight/canvas.clientWidth));
      if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
      const ctx=canvas.getContext('2d');if(!ctx)return;
      const cover=coverImageRect(width,height,scene.source.width,scene.source.height);
      ctx.clearRect(0,0,width,height);ctx.drawImage(scene.source,cover.x,cover.y,cover.width,cover.height);
      if(motionFrame?.type!=='wall-frame')readability?.refresh();
      if(dynamic||scene.surfaceStyle==='classic-flat'||finish.solidControls||solid?.matches){clearRims();return;}
      // Same bounded edge engine as real navigation; the sample source is
      // ONLY its own wallpaper canvas, and its miniature labels stay HTML.
      const bounds=canvas.getBoundingClientRect();
      if(!bounds.width||!bounds.height){clearRims();return;}
      try {
        const pixels=ctx.getImageData(0,0,width,height);
        const scaleX=canvas.clientWidth/bounds.width,scaleY=canvas.clientHeight/bounds.height;
        for(const rim of rims){
          const host=rim.parentElement, box=rim.getBoundingClientRect(), w=rim.clientWidth,h=rim.clientHeight;
          if(!host||!w||!h){rim.width=0;rim.height=0;continue;}
          const radius=Math.min(parseFloat(getComputedStyle(host).borderTopLeftRadius)||13,w/2,h/2);
          const edge=rasterizeSideglassRim(pixels,{profile:MATERIAL_RIM_PROFILE,x:(box.left-bounds.left)*scaleX,y:(box.top-bounds.top)*scaleY,width:w,height:h,radius,viewportWidth:canvas.clientWidth,viewportHeight:canvas.clientHeight,dpr:Math.min(2,window.devicePixelRatio||1),refraction:finish.refraction,light:finish.light,dark:scene.dark});
          const output=rim.getContext('2d');
          if(!edge||!output){rim.width=0;rim.height=0;continue;}
          if(rim.width!==edge.width)rim.width=edge.width;if(rim.height!==edge.height)rim.height=edge.height;
          const image=output.createImageData(edge.width,edge.height);image.data.set(edge.data);output.putImageData(image,0,0);
        }
      } catch {clearRims();} // workspace preview remains readable on unsupported canvases
    };
    // During a dock animation the existing sample scales with its CSS box.
    // Recompute five refracting edges only once the new geometry settles.
    // Theme, backdrop and accessibility updates still paint immediately.
    let resizeTimer:number|undefined;
    const settlePreview=()=>{
      window.clearTimeout(resizeTimer);
      resizeTimer=window.setTimeout(draw,70);
    };
    const resize=typeof ResizeObserver!=='undefined'?new ResizeObserver(settlePreview):undefined;resize?.observe(canvas);
    for(const rim of rims)if(rim.parentElement)resize?.observe(rim.parentElement);
    solid?.addEventListener?.('change',draw);
    scene.source.addEventListener('paint',draw);if(dynamic)scene.source.addEventListener('wall-frame',draw);
    document.addEventListener(ADVANCED_GEOMETRY_EVENT,draw);draw();
    return ()=>{readability?.dispose();window.clearTimeout(resizeTimer);resize?.disconnect();solid?.removeEventListener?.('change',draw);scene.source.removeEventListener('paint',draw);scene.source.removeEventListener('wall-frame',draw);document.removeEventListener(ADVANCED_GEOMETRY_EVENT,draw);clearRims();};
  },[scene]);
  return <canvas ref={target} aria-hidden="true" className="appearance-sample-wall"/>;
}

// Retained workspaces may mount before their shell. Their centers must
// stay transparent even when closest() cannot yet see the Sideglass root.
export function isSideglassPane(host:Element,role:Role){
  return (role==="pane" && host.matches("[data-business-glass-frame=peer],.sideglass-stage-body,[data-workbench-pane],.sideglass-appearance-pane,.stitch-reader-empty"))
    || (role==="sidebar" && host.matches(".aaos-secondary-rail,.tide-section-rail,.aaos-tabs-rail,.desk-rail"))
    || (role==="hero" && host.matches(".orbit-next"))
    // Selected decorative controls may mount in a retained subtree before
    // its shell exists. Their own fill remains authoritative: do not paint
    // the legacy full-body SVG lens into this already-filled control.
    || (role==="selection" && host.matches(".aaos-gc-selected-lens,.aaos-gc-thumb,.tide-lens.aaos-nav-lens"))
    || (role==="segments" && host.matches(".sideglass-intent > .home-search-bar"))
    || (role==="floating" && host.matches(".aaos-dialog-content[data-glass-surface=floating]"));
}
/** Resource bounds select the shared CSS optical plane, not opaque paper.
 * Solid is reserved for the user's reduced-transparency / forced-colors
 * preference or legacy non-Sideglass control fallback. */
export function opticalFallbackMode(edgeOnly:boolean,solid:boolean):'css'|'solid'{
  return edgeOnly&&!solid?'css':'solid';
}
/** A contextlost DOM event must never become an implicitly truthy
 * user-selected solid preference. Retain this exact handler for cleanup. */
export function opticalContextLostHandler(fallback:(preferSolid:boolean)=>void,preferSolid:()=>boolean):EventListener {
  return () => fallback(preferSolid());
}
type Role='track'|'selection'|'hero'|'floating'|'segments'|'sidebar'|'pane';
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
    if(!scene||!layer||!host)return;
    if(scene.surfaceStyle==='classic-flat'){
      layer.replaceChildren();host.dataset.optic='solid';delete host.dataset.sideglassRim;
      return ()=>{delete host.dataset.optic;delete host.dataset.sideglassRim;};
    }
    if(scene.colors.finish?.kind==='video'){
      const accessibility=window.matchMedia?.('(prefers-reduced-transparency: reduce), (forced-colors: active)');
      const apply=()=>{layer.replaceChildren();const solid=scene.colors.finish?.solidControls||accessibility?.matches;
        host.dataset.optic=solid?'solid':'css';if(solid)delete host.dataset.sideglassRim;else host.dataset.sideglassRim='css';};
      apply();accessibility?.addEventListener('change',apply);
      return ()=>{accessibility?.removeEventListener('change',apply);delete host.dataset.optic;delete host.dataset.sideglassRim;};
    }
    if(!window.ResizeObserver||!window.matchMedia)return;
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
    const tiles=Array.from({length:4},()=>document.createElement('canvas'));
    if(!ctx)return;
    let frame=0,shift=0,previous='',previousPixels:ImageData|undefined;
    const dockMotion=new Map<Element,Set<string>>();
    const dockProperties=new Set(['grid-template-columns','column-gap','transform','clip-path','width','margin-left','margin-right','margin-inline-start','margin-inline-end']);
    const moving=()=>dockMotion.size>0&&!still.matches&&document.documentElement.dataset.opticalMotion!=='off';
    const id='local-lens-'+(++serial);
    const fallback=(preferSolid=false)=>{
      layer.replaceChildren();previous='';previousPixels=undefined;
      for(const tile of tiles){tile.width=0;tile.height=0;}
      const mode=opticalFallbackMode(edgeOnly,preferSolid);
      host.dataset.optic=mode;
      if(mode==='css')host.dataset.sideglassRim='css';
      else delete host.dataset.sideglassRim;
    };
    // A business pane can mount before its retained dock ancestor is attached.
    // Its explicit stage class already owns the shared transparent CSS plane;
    // never paint the legacy opaque full-body lens into that center.
    const edgeOnly=isSideglassPane(host,role)
      ||Boolean(host.closest('[data-sideglass-authority],.sideglass-qi-settings'));
    const draw=()=>{
      frame=0;
      if(solid.matches||f.solidControls)return fallback(true);
      // Keep the already-painted optical bitmap during the real dock transition,
      // including P01 legacy lenses. CSS continues the same visible geometry;
      // transition end/cancel schedules actual settled raster. Allow a newly
      // mounted layer without a bitmap to initialize and do not measure reflow
      // merely to return during a tracked transition.
      if(moving()&&(canvas.parentElement===layer||tiles[0].parentElement===layer))return;
      const w=layer.clientWidth,h=layer.clientHeight;
      if(!w||!h||(!edgeOnly&&w*h>1300000))return fallback();
      const radius=Math.min(parseFloat(getComputedStyle(host).borderTopLeftRadius)||18,w/2,h/2);
      const dpr=edgeOnly?Math.min(2,devicePixelRatio):Math.min(2,devicePixelRatio,Math.sqrt(1800000/(w*h)));
      if(edgeOnly){
        let pixels=rimSources.get(source);
        if(!pixels){const input=source.getContext('2d',{willReadFrequently:true});if(!input||!source.width||!source.height)return fallback();pixels=input.getImageData(0,0,source.width,source.height);rimSources.set(source,pixels);}
        const rect=layer.getBoundingClientRect();
        const key=[w,h,radius,dpr,rect.left,rect.top,source.width,source.height].join('/');
        if(previous===key&&previousPixels===pixels&&layer.firstElementChild===tiles[0])return;
        const edge=rasterizeSideglassRimTiles(pixels,{profile:MATERIAL_RIM_PROFILE,x:rect.left,y:rect.top,width:w,height:h,radius,viewportWidth:innerWidth,viewportHeight:innerHeight,dpr,refraction:f.refraction,light:f.light,dark});
        if(!edge)return fallback();
        // Four disjoint canvas strips cover only the perimeter. Their parent
        // retains the same opacity and clipping; content/center stays CSS.
        for(let i=0;i<tiles.length;i++){
          const tile=edge.tiles[i],surface=tiles[i];
          surface.dataset.opticalRimTile=String(i);
          surface.style.cssText=`position:absolute;left:${tile.x/edge.width*100}%;top:${tile.y/edge.height*100}%;width:${tile.width/edge.width*100}%;height:${tile.height/edge.height*100}%;border-radius:0;filter:none;pointer-events:none`;
          if(surface.width!==tile.width)surface.width=tile.width;
          if(surface.height!==tile.height)surface.height=tile.height;
          if(!tile.width||!tile.height)continue;
          const output=surface.getContext('2d');if(!output)return fallback();
          const image=output.createImageData(tile.width,tile.height);image.data.set(tile.data);output.putImageData(image,0,0);
        }
        if(layer.firstElementChild!==tiles[0])layer.replaceChildren(...tiles);
        previous=key;previousPixels=pixels;
        host.dataset.sideglassRim='edge';host.dataset.optic='lens';
        return;
      }
      if(!CSS.supports('filter','url(#'+id+')'))return fallback();
      const key=[w,h,radius,dpr].join('/');
      if(previous!==key){
        canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
        const svg=makeLens(w,h,radius,strength,Math.min(f.blur,Math.min(w,h)/9),id);
        layer.replaceChildren(svg,canvas);canvas.style.filter=`url(#${id})`;previous=key;
      }
      const rect=layer.getBoundingClientRect();
      ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle=colors.canvas;ctx.fillRect(0,0,w,h);
      ctx.drawImage(source,-rect.left,-rect.top,innerWidth,innerHeight);
      if(f.kind==='pearl'&&!usesApprovedSideglass(colors,dark)){ctx.save();if(stock&&role!=='hero')ctx.globalAlpha=.48;caustic(ctx,w,h,role,dark,shift);ctx.restore();}
      if(f.kind==='pearl'&&role==='track'&&!usesApprovedSideglass(colors,dark)){
        // Shared illuminated meniscus underneath the active refractive lens.
        // It is a local optical source; the actual navigation glyphs stay above it.
        ctx.save();ctx.lineCap='round';const wave=ctx.createLinearGradient(0,0,w,0);
        const colors=dark?['#5d5d6500','#a5a5b068','#e4e4ed8a','#77778238','#42424600']:['#c0c0c600','#b8b8bd44','#ffffffcc','#d1d1d680','#a9a9b000'];
        colors.forEach((color,i)=>wave.addColorStop([0,.22,.47,.72,1][i],color));
        ctx.strokeStyle=wave;ctx.lineWidth=Math.min(7,h*.14);ctx.beginPath();
        ctx.moveTo(0,h*.67);ctx.bezierCurveTo(w*.22,h*.34,w*.44,h*.91,w*.65,h*.63);ctx.bezierCurveTo(w*.80,h*.44,w*.90,h*.71,w,h*.45);ctx.stroke();ctx.restore();
      }
      if(pearlChrome&&!usesApprovedSideglass(colors,dark)){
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
      if(edgeOnly||still.matches||!f.motion||solid.matches||f.solidControls)return;
      const r=host.getBoundingClientRect();shift=((e.clientX-r.left)/r.width-.5)*f.motion*.65;schedule();
    };
    const reset=()=>{shift=0;schedule();};
    const target=role==='selection'?host.parentElement??host:host;
    const realign=(event:Event)=>{if(event.target instanceof Element && event.target!==host && event.target.contains(host))schedule();};
    const settle=()=>schedule();
    const geometryChange=(event:Event)=>{
      if(event.target instanceof Element&&event.target.contains(host)){
        if(!event.target.hasAttribute('data-sideglass-dock-frame'))dockMotion.clear();
        schedule();
      }
    };
    const transition=(event:TransitionEvent)=>{
      const target=event.target;
      if(!(target instanceof Element)||event.pseudoElement||!dockProperties.has(event.propertyName))return;
      if(event.type==='transitionrun'){
        if(!target.contains(host)||!target.closest('[data-sideglass-dock-frame]'))return;
        // Some P01 lenses mount before their retained authority ancestor. Reuse
        // their existing bitmap only for an actual workbench dock transition;
        // do not change other legacy glass or its settled render.
        if(!edgeOnly&&!target.closest('.orbit-workbench[data-tide-desk]'))return;
        const keys=dockMotion.get(target)??new Set<string>();keys.add(event.propertyName);dockMotion.set(target,keys);
      }else{
        if(!dockMotion.has(target))return;
        const keys=dockMotion.get(target);keys?.delete(event.propertyName);if(!keys?.size)dockMotion.delete(target);
      }
      schedule();
    };
    document.addEventListener('scroll',realign,true);
    document.addEventListener('aaos-sideglass-dock-geometry',geometryChange,true);
    document.addEventListener(ADVANCED_GEOMETRY_EVENT,schedule);
    document.addEventListener('transitionrun',transition,true);
    document.addEventListener('transitionend',transition,true);
    document.addEventListener('transitioncancel',transition,true);
    host.addEventListener('transitionend',settle);
    const observer=new ResizeObserver(schedule);observer.observe(layer);
    source.addEventListener('paint',schedule);solid.addEventListener('change',reset);still.addEventListener('change',reset);
    target.addEventListener('pointermove',move,{passive:true});target.addEventListener('pointerleave',reset);
    const onContextLost=opticalContextLostHandler(fallback,()=>solid.matches||Boolean(f.solidControls));
    for(const surface of [canvas,...tiles]){surface.addEventListener('contextlost',onContextLost);surface.addEventListener('contextrestored',schedule);}
    schedule();
    return ()=>{document.removeEventListener('scroll',realign,true);document.removeEventListener('aaos-sideglass-dock-geometry',geometryChange,true);document.removeEventListener(ADVANCED_GEOMETRY_EVENT,schedule);document.removeEventListener('transitionrun',transition,true);document.removeEventListener('transitionend',transition,true);document.removeEventListener('transitioncancel',transition,true);dockMotion.clear();host.removeEventListener('transitionend',settle);observer.disconnect();cancelAnimationFrame(frame);source.removeEventListener('paint',schedule);solid.removeEventListener('change',reset);still.removeEventListener('change',reset);target.removeEventListener('pointermove',move);target.removeEventListener('pointerleave',reset);for(const surface of [canvas,...tiles]){surface.removeEventListener('contextlost',onContextLost);surface.removeEventListener('contextrestored',schedule);}layer.replaceChildren();delete host.dataset.optic;delete host.dataset.sideglassRim;};
  },[scene,role]);
  return scene?<span className="optical-film" aria-hidden="true" ref={holder}/>:null;
}

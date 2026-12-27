import type { Palette } from './appearance';
import { ADVANCED_GEOMETRY_EVENT } from './advancedAppearance';

type Rgb = readonly [number, number, number];
const rgb=(hex:string):Rgb=>[1,3,5].map(i=>Number.parseInt(hex.slice(i,i+2),16)) as unknown as Rgb;
const luminance=([r,g,b]:Rgb)=>{
  const linear=(x:number)=>x/255<=.04045?x/255/12.92:((x/255+.055)/1.055)**2.4;
  return .2126*linear(r)+.7152*linear(g)+.0722*linear(b);
};
const blended=(back:Rgb,panel:Rgb,alpha:number):Rgb=>[
  back[0]*(1-alpha)+panel[0]*alpha,back[1]*(1-alpha)+panel[1]*alpha,back[2]*(1-alpha)+panel[2]*alpha,
];
/** A conservative luminance interval: channel-wise extrema also cover
 * multicolour pixels which lie between the extremes. Only the local backing
 * is adjusted; the actual wallpaper, palette and saved veil are unchanged. */
export function requiredWallpaperBacking(low:Rgb,high:Rgb,panel:Rgb,inks:readonly Rgb[],threshold=4.5):number {
  const safe=(alpha:number)=>{
    const l=luminance(blended(low,panel,alpha)),h=luminance(blended(high,panel,alpha));
    return inks.every(ink=>{
      const i=luminance(ink);
      const adjacent=i<l?l:i>h?h:i;
      return (Math.max(i,adjacent)+.05)/(Math.min(i,adjacent)+.05)>=threshold;
    });
  };
  if(safe(0))return 0;
  // If even the user's opaque palette is invalid (e.g. stale input), use
  // the safest available backing rather than pretending it passed contrast.
  if(!safe(1))return 1;
  let left=0,right=1;
  for(let i=0;i<10;i++){const mid=(left+right)/2;if(safe(mid))right=mid;else left=mid;}
  return Math.min(1,Math.ceil(right*100)/100+.02);
}
export function mountWallpaperReadability(source:HTMLCanvasElement,palette:Palette,enabled:boolean){
  const markers=new Set<HTMLElement>();
  let frame=0,disposed=false,revision=0;
  const lastMeasure=new WeakMap<HTMLElement,string>();
  const forced=window.matchMedia('(forced-colors: active)'),reduced=window.matchMedia('(prefers-reduced-transparency: reduce)');
  const panel=rgb(palette.panel),inks=[rgb(palette.text),rgb(palette.muted)];
  function clear(el:HTMLElement){el.removeAttribute('data-aaos-backdrop-guard');el.style.removeProperty('--aaos-wall-readable-fill');markers.delete(el);}
  function measure(){
    if(disposed)return;
    const available=enabled&&!forced.matches&&!reduced.matches&&source.width>0&&source.height>0;
    if(!available){revision++;markers.forEach(clear);return;}
    const context=source.getContext('2d',{willReadFrequently:true});
    const sx=source.width/Math.max(1,innerWidth),sy=source.height/Math.max(1,innerHeight);
    const current=new Set<HTMLElement>();
    for(const el of document.querySelectorAll<HTMLElement>('[data-aaos-wall-readable]')){
      if(el.closest('[hidden],[inert],[aria-hidden=true]'))continue;
      const r=el.getBoundingClientRect();
      const x=Math.max(0,Math.floor(r.left*sx)),y=Math.max(0,Math.floor(r.top*sy));
      const right=Math.min(source.width,Math.ceil(r.right*sx)),bottom=Math.min(source.height,Math.ceil(r.bottom*sy));
      if(right<=x||bottom<=y||getComputedStyle(el).visibility!=='visible')continue;
      current.add(el);
      const key=[revision,x,y,right,bottom].join(':');
      if(lastMeasure.get(el)===key)continue;
      lastMeasure.set(el,key);
      let alpha=1;
      try{
        if(context){
          const pixels=context.getImageData(x,y,right-x,bottom-y).data;
          const low:[number,number,number]=[255,255,255],high:[number,number,number]=[0,0,0];
          for(let i=0;i<pixels.length;i+=4)for(let c=0;c<3;c++){
            if(pixels[i+c]<low[c])low[c]=pixels[i+c];
            if(pixels[i+c]>high[c])high[c]=pixels[i+c];
          }
          alpha=requiredWallpaperBacking(low,high,panel,inks);
        }
      }catch{/* unavailable pixel read: retain local palette-backed text */}
      if(alpha>0){
        el.setAttribute('data-aaos-backdrop-guard','true');
        el.style.setProperty('--aaos-wall-readable-fill',`rgb(${panel.join(' ')} / ${alpha})`);
        markers.add(el);
      }else clear(el);
    }
    for(const el of markers)if(!current.has(el)){lastMeasure.delete(el);clear(el);}
  }
  const schedule=()=>{if(!enabled||disposed||frame)return;frame=requestAnimationFrame(()=>{frame=0;measure();});};
  // Only a custom gradient/image requires this check. Geometry/route changes
  // are coalesced and never cause a new wallpaper paint or lens renderer.
  const observer=enabled?new MutationObserver(schedule):null;
  observer?.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','data-sideglass-active-view','aria-hidden']});
  if(enabled){
    window.addEventListener('resize',schedule);window.addEventListener('hashchange',schedule);
    document.addEventListener('aaos-sideglass-dock-geometry',schedule,true);
    document.addEventListener(ADVANCED_GEOMETRY_EVENT,schedule);
    document.addEventListener('scroll',schedule,true);
    forced.addEventListener('change',schedule);reduced.addEventListener('change',schedule);
  }
  return {refresh:()=>{revision++;schedule();},dispose:()=>{
    disposed=true;cancelAnimationFrame(frame);observer?.disconnect();
    if(enabled){
      window.removeEventListener('resize',schedule);window.removeEventListener('hashchange',schedule);
      document.removeEventListener('aaos-sideglass-dock-geometry',schedule,true);
      document.removeEventListener(ADVANCED_GEOMETRY_EVENT,schedule);
      document.removeEventListener('scroll',schedule,true);
      forced.removeEventListener('change',schedule);reduced.removeEventListener('change',schedule);
    }
    markers.forEach(clear);
  }};
}

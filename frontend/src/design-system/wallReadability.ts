import type { Palette } from './appearance';
import { ADVANCED_GEOMETRY_EVENT } from './advancedAppearance';

type Rgb = readonly [number, number, number];
const rgb=(hex:string):Rgb=>[Number.parseInt(hex.slice(1,3),16),Number.parseInt(hex.slice(3,5),16),Number.parseInt(hex.slice(5,7),16)];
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
type WallpaperTextPlan={ink?:Rgb;backing:Rgb;alpha:number};
/** Prefer the user's original decorative ink. A common uniformly light/dark
 * wallpaper needs only the opposite neutral ink, not a second glass card.
 * On mixed textures, choose the smallest safe local backing. */
export function wallpaperTextPlan(low:Rgb,high:Rgb,panel:Rgb,ink:Rgb,threshold=4.5):WallpaperTextPlan {
  const original:WallpaperTextPlan={backing:panel,alpha:requiredWallpaperBacking(low,high,panel,[ink],threshold)};
  if(original.alpha===0)return original;
  const neutralDark:Rgb=[17,17,20],neutralLight:Rgb=[255,255,255];
  const alternatives:WallpaperTextPlan[]=[
    {ink:neutralDark,backing:neutralLight,alpha:requiredWallpaperBacking(low,high,neutralLight,[neutralDark],threshold)},
    {ink:neutralLight,backing:neutralDark,alpha:requiredWallpaperBacking(low,high,neutralDark,[neutralLight],threshold)},
  ];
  const noBacking=alternatives.find(candidate=>candidate.alpha===0);
  if(noBacking)return noBacking;
  // A real backing retains the active theme's light/dark surface polarity.
  const compatible=alternatives.find(candidate=>(luminance(candidate.backing)>.5)===(luminance(panel)>.5))!;
  return compatible.alpha+.03<original.alpha?compatible:original;
}
export function mountWallpaperReadability(source:HTMLCanvasElement,palette:Palette,enabled:boolean,flat=false,surface:"window"|"canvas"|HTMLElement="window",dynamic=false){
  // Desktop's wall spans the window. The phone canvas is centred with a
  // width cap. Settings previews own both their local canvas and refreshes.
  const preview=typeof surface==="string" ? undefined : surface;
  const markers=new Set<HTMLElement>();
  let frame=0,disposed=false,revision=0;
  const lastMeasure=new WeakMap<HTMLElement,string>();
  const forced=window.matchMedia('(forced-colors: active)'),reduced=window.matchMedia('(prefers-reduced-transparency: reduce)');
  const panel=rgb(palette.panel),text=rgb(palette.text),muted=rgb(palette.muted);
  const mutedInk=flat?muted:blended(text,muted,.16);
  function clear(el:HTMLElement){
    el.removeAttribute('data-aaos-backdrop-guard');el.removeAttribute('data-aaos-wall-ink');
    el.style.removeProperty('--aaos-wall-readable-fill');el.style.removeProperty('--aaos-wall-readable-ink');
    markers.delete(el);
  }
  function measure(){
    if(disposed)return;
    const available=enabled&&!forced.matches&&!reduced.matches&&source.width>0&&source.height>0;
    if(!available){revision++;markers.forEach(clear);return;}
    const context=source.getContext('2d',{willReadFrequently:true});
    // The decorative settings sample has its own cover crop. Use its painted
    // pixels and local coordinates, never the wallpaper behind the window.
    const bounds=surface==="window" ? undefined : source.getBoundingClientRect();
    const sx=source.width/Math.max(1,bounds?.width ?? innerWidth);
    const sy=source.height/Math.max(1,bounds?.height ?? innerHeight);
    const left=bounds?.left ?? 0,top=bounds?.top ?? 0;
    const current=new Set<HTMLElement>();
    for(const el of (preview ?? document).querySelectorAll<HTMLElement>('[data-aaos-wall-readable]')){
      if(el.closest(preview ? '[hidden],[inert]' : '[hidden],[inert],[aria-hidden=true]'))continue;
      const role=el.dataset.aaosWallReadable;
      const target=role==='large'?el.querySelector<HTMLElement>(':scope > span')??el:el;
      const r=target.getBoundingClientRect();
      const x=Math.max(0,Math.floor((r.left-left)*sx)),y=Math.max(0,Math.floor((r.top-top)*sy));
      const right=Math.min(source.width,Math.ceil((r.right-left)*sx)),bottom=Math.min(source.height,Math.ceil((r.bottom-top)*sy));
      if(right<=x||bottom<=y||getComputedStyle(el).visibility!=='visible')continue;
      current.add(el);
      const key=[revision,x,y,right,bottom].join(':');
      if(lastMeasure.get(el)===key)continue;
      lastMeasure.set(el,key);
      let plan:WallpaperTextPlan={backing:panel,alpha:1};
      try{
        if(dynamic){plan=wallpaperTextPlan([0,0,0],[255,255,255],panel,role==='muted'?mutedInk:text,role==='large'?3.1:4.6);}
        else if(context){
          const pixels=context.getImageData(x,y,right-x,bottom-y).data;
          const low:[number,number,number]=[255,255,255],high:[number,number,number]=[0,0,0];
          for(let i=0;i<pixels.length;i+=4)for(let c=0;c<3;c++){
            if(pixels[i+c]<low[c])low[c]=pixels[i+c];
            if(pixels[i+c]>high[c])high[c]=pixels[i+c];
          }
          plan=wallpaperTextPlan(low,high,panel,role==='muted'?mutedInk:text,role==='large'?3.1:4.6);
        }
      }catch{/* unavailable pixel read: retain local palette-backed text */}
      if(plan.ink){
        el.setAttribute('data-aaos-wall-ink',luminance(plan.ink)>.5?'light':'dark');
        el.style.setProperty('--aaos-wall-readable-ink',`rgb(${plan.ink.join(' ')})`);
      }else{el.removeAttribute('data-aaos-wall-ink');el.style.removeProperty('--aaos-wall-readable-ink');}
      if(plan.alpha>0){
        el.setAttribute('data-aaos-backdrop-guard','true');
        el.style.setProperty('--aaos-wall-readable-fill',`rgb(${plan.backing.join(' ')} / ${plan.alpha})`);
      }else{el.removeAttribute('data-aaos-backdrop-guard');el.style.removeProperty('--aaos-wall-readable-fill');}
      if(plan.alpha>0||plan.ink)markers.add(el);else clear(el);
    }
    for(const el of markers)if(!current.has(el)){lastMeasure.delete(el);clear(el);}
  }
  const schedule=()=>{if(!enabled||disposed||frame)return;frame=requestAnimationFrame(()=>{frame=0;measure();});};
  // Only a custom gradient/image requires this check. Geometry/route changes
  // are coalesced and never cause a new wallpaper paint or lens renderer.
  // The preview is refreshed by OpticalBackdropPreview's existing draw cycle.
  const observeWindow=enabled&&!preview;
  const observer=observeWindow?new MutationObserver(schedule):null;
  observer?.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','data-sideglass-active-view','aria-hidden']});
  if(observeWindow){
    window.addEventListener('resize',schedule);window.addEventListener('hashchange',schedule);
    document.addEventListener('aaos-sideglass-dock-geometry',schedule,true);
    document.addEventListener(ADVANCED_GEOMETRY_EVENT,schedule);
    document.addEventListener('scroll',schedule,true);
    forced.addEventListener('change',schedule);reduced.addEventListener('change',schedule);
  }
  return {refresh:()=>{revision++;schedule();},dispose:()=>{
    disposed=true;cancelAnimationFrame(frame);observer?.disconnect();
    if(observeWindow){
      window.removeEventListener('resize',schedule);window.removeEventListener('hashchange',schedule);
      document.removeEventListener('aaos-sideglass-dock-geometry',schedule,true);
      document.removeEventListener(ADVANCED_GEOMETRY_EVENT,schedule);
      document.removeEventListener('scroll',schedule,true);
      forced.removeEventListener('change',schedule);reduced.removeEventListener('change',schedule);
    }
    markers.forEach(clear);
  }};
}

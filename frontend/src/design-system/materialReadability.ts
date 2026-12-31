import type { Palette } from './appearance';
import { ADVANCED_GEOMETRY_EVENT } from './advancedAppearance';
type RGB=readonly[number,number,number];
export type MaterialStop={rgb:RGB;alpha:number};
type Bounds={low:RGB;high:RGB};
const rgb=(s:string):RGB=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16)) as unknown as RGB;
const clamp=(n:number)=>Math.max(0,Math.min(255,n));
const mix=(a:RGB,b:RGB,t:number):RGB=>[a[0]*(1-t)+b[0]*t,a[1]*(1-t)+b[1]*t,a[2]*(1-t)+b[2]*t];
const L=(v:RGB)=>v.reduce((n,x,i)=>n+[.2126,.7152,.0722][i]*(x/255<=.04045?x/3294.6:((x/255+.055)/1.055)**2.4),0);
function safe(ink:RGB,lo:number,hi:number,limit:number){const p=L(ink),near=Math.max(lo,Math.min(hi,p));return (Math.max(p,near)+.05)/(Math.min(p,near)+.05)>=limit;}
/** Underlay composites below the existing actual gradient, not over the
 * border/rim/foreground. Channel extrema conservatively include interpolated
 * stops and underlying wallpaper. A fully opaque fallback is exceptional:
 * it is necessary if the existing tint itself violates the user's ink. */
export function materialUnderlay(wall:Bounds,stops:readonly MaterialStop[],panel:RGB,inks:readonly RGB[],threshold=4.6):{alpha:number;solid:boolean}{
 const matches=(alpha:number)=>{
   const low:[number,number,number]=[255,255,255],high:[number,number,number]=[0,0,0];
   for(const stop of (stops.length?stops:[{rgb:panel,alpha:0}])){
     const a=mix(mix(wall.low,panel,alpha),stop.rgb,stop.alpha),b=mix(mix(wall.high,panel,alpha),stop.rgb,stop.alpha);
     for(let c=0;c<3;c++){low[c]=Math.min(low[c],a[c]);high[c]=Math.max(high[c],b[c]);}
   }
   return inks.every(ink=>safe(ink,L(low),L(high),threshold));
 };
 if(matches(0))return {alpha:0,solid:false};
 if(!matches(1))return {alpha:1,solid:true};
 let a=0,b=1;for(let i=0;i<10;i++){const m=(a+b)/2;if(matches(m))b=m;else a=m;}
 return {alpha:Math.min(1,Math.ceil(b*100)/100+.02),solid:false};
}
/** Only derived foreground ink; the raw palette/primary fill never changes.
 * Choose a link within the same luminance polarity and interval as validated
 * text/muted. A darker/lighter hue-preserving mix is retained whenever safe. */
export function readableLinkInk(accent:RGB,text:RGB,muted:RGB,dark:boolean):RGB{
 const edge=dark?Math.min(L(text),L(muted)):Math.max(L(text),L(muted));
 const meets=(ink:RGB)=>dark?L(ink)>=edge:L(ink)<=edge;
 if(meets(accent))return accent;
 for(let i=1;i<=100;i++){const v=mix(accent,text,i/100).map(Math.round) as unknown as RGB;if(meets(v))return v;}
 return text;
}
/** Parse Chromium's computed gradient colour stops; unknown serialization
 * gets conservative zero material contribution rather than false safety. */
function computedColour(value:string,panel:RGB):MaterialStop{
 if(value==='transparent')return {rgb:panel,alpha:0};
 const n=value.match(/[-+]?(?:\d*\.)?\d+%?/g)?.map(x=>x.endsWith('%')?parseFloat(x)/100:parseFloat(x))??[];
 if(n.length<3||n.some(x=>!Number.isFinite(x)))return {rgb:panel,alpha:0};
 const scale=value.startsWith('color(srgb')?255:1;
 return {rgb:[clamp(n[0]*scale),clamp(n[1]*scale),clamp(n[2]*scale)],alpha:Math.max(0,Math.min(1,n[3]??1))};
}
export function computedMaterialStops(value:string,panel:RGB):MaterialStop[]{
 if(!value||value==='none'||!/gradient\(/.test(value))return [{rgb:panel,alpha:0}];
 const tokens=value.match(/color\(srgb [^)]*\)|rgba?\([^)]*\)|\btransparent\b/gi)??[];
 return tokens.length?tokens.map(token=>computedColour(token,panel)):[{rgb:panel,alpha:0}];
}
/** Combine the existing foreground gradient stop or colour with a lower
 * material colour; preserve both alpha and premultiplied RGB. */
export function composeMaterial(top:MaterialStop,bottom:MaterialStop):MaterialStop{
 const alpha=top.alpha+bottom.alpha*(1-top.alpha);
 if(!alpha)return {rgb:bottom.rgb,alpha:0};
 return {rgb:[0,1,2].map(c=>(top.rgb[c]*top.alpha+bottom.rgb[c]*bottom.alpha*(1-top.alpha))/alpha) as unknown as RGB,alpha};
}
// Filter saturation can increase a channel; conservative linear matrix bounds
// follow CSS saturate(s). Padding covers nearby source pixels blurred inward.
export function saturatedBounds(bounds:Bounds,s=1.5):Bounds{
 const l=[.213,.715,.072],lo:[number,number,number]=[0,0,0],hi:[number,number,number]=[0,0,0];
 for(let c=0;c<3;c++)for(let i=0;i<3;i++){
  const k=(1-s)*l[i]+(c===i?s:0);
  lo[c]+=k*(k>=0?bounds.low[i]:bounds.high[i]);hi[c]+=k*(k>=0?bounds.high[i]:bounds.low[i]);
 }
 return {low:lo.map(clamp) as unknown as RGB,high:hi.map(clamp) as unknown as RGB};
}
/** One owned wallpaper read per real scene paint. Each 32px tile keeps
 * conservative RGB extrema; moving a viewport rectangle queries tiles only.
 * No actual application pixels or original document canvases are sampled. */
type WallTiles={width:number;height:number;size:number;cols:number;rows:number;low:Uint8Array;high:Uint8Array};
export function buildWallTiles(data:Uint8ClampedArray|Uint8Array,width:number,height:number,size=32):WallTiles{
 if(width<1||height<1||size<1||data.length!==width*height*4)throw Error('wall pixel dimensions');
 const cols=Math.ceil(width/size),rows=Math.ceil(height/size),low=new Uint8Array(cols*rows*3),high=new Uint8Array(cols*rows*3);low.fill(255);
 for(let ty=0;ty<rows;ty++)for(let tx=0;tx<cols;tx++){
  const tile=(ty*cols+tx)*3,x0=tx*size,x1=Math.min(width,x0+size),y0=ty*size,y1=Math.min(height,y0+size);
  // Scalar extrema stay in registers; only six bytes are written per tile.
  // Avoid a full-image object/array allocation or channel-loop overhead.
  let r0=255,g0=255,b0=255,r1=0,g1=0,b1=0;
  for(let y=y0;y<y1;y++)for(let at=(y*width+x0)*4,end=(y*width+x1)*4;at<end;at+=4){
   const r=data[at],g=data[at+1],b=data[at+2];
   if(r<r0)r0=r;if(r>r1)r1=r;if(g<g0)g0=g;if(g>g1)g1=g;if(b<b0)b0=b;if(b>b1)b1=b;
  }
  low[tile]=r0;low[tile+1]=g0;low[tile+2]=b0;
  high[tile]=r1;high[tile+1]=g1;high[tile+2]=b1;
 }
 return {width,height,size,cols,rows,low,high};
}
export function wallTileBounds(tiles:WallTiles,left:number,top:number,right:number,bottom:number):Bounds{
 const x0=Math.max(0,Math.floor(left/tiles.size)),y0=Math.max(0,Math.floor(top/tiles.size)),x1=Math.min(tiles.cols,Math.ceil(right/tiles.size)),y1=Math.min(tiles.rows,Math.ceil(bottom/tiles.size));
 if(x1<=x0||y1<=y0)throw Error('wall tile region');
 const low:[number,number,number]=[255,255,255],high:[number,number,number]=[0,0,0];
 for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
  const at=(y*tiles.cols+x)*3;
  for(let c=0;c<3;c++){if(tiles.low[at+c]<low[c])low[c]=tiles.low[at+c];if(tiles.high[at+c]>high[c])high[c]=tiles.high[at+c];}
 }
 return {low,high};
}
const HOST='.app-shell.fusion-workspace[data-sideglass-authority]';
const MAST_OWNER='.fusion-header :is(.sideglass-dock-toggle,.tide-companion-trigger,.sideglass-mast-tools :is(.command-trigger,.commercial-theme,[data-nav-kind=settings],.stitch-window-tool-settings,.stitch-window-icon))';
export function independentMaterialMast(element:Element):boolean{
 return element.matches(MAST_OWNER)&&!element.closest('details:not([open])');
}
const OWNER=[
 '[data-business-glass-frame="peer"]:not(.stitch-settings-general)',
 '.tide-areas','.aaos-secondary-rail','.aaos-page-rail','.tide-section-rail','.aaos-tabs-rail',
 '[data-glass-surface="track"]','[data-glass-surface="sidebar"]','[data-glass-surface="segments"]',
 '[data-glass-surface="hero"]','[data-glass-surface="floating"]',
 MAST_OWNER,
 '.sideglass-intent > .home-search-bar','.sideglass-dock-toggle','.tide-companion-trigger',
 '.stitch-history-page > .stitch-reader-page[data-stitch-library="history"][data-reader-layout="split"]',
 // The authority renders this particular idle P13 outer peer only if its
 // children are contained. Its transparent state is skipped below.
 '.stitch-ai-asset-workspace',
].join(',');
/** Only direct arrival/departure of an actual interactive material owner.
 * Pointer/focus moves between nested icon/text elements are not transitions. */
export function materialInteractionOwner(target:EventTarget|null,other:EventTarget|null):HTMLElement|undefined{
 if(!(target instanceof Element))return;
 const owner=target.closest<HTMLElement>(OWNER);
 if(!owner||!owner.matches('button,.home-search-bar'))return;
 if(other instanceof Node&&owner.contains(other))return;
 return owner;
}
export function mountMaterialReadability(source:HTMLCanvasElement,palette:Palette,dark:boolean,enabled:boolean,dynamic=false){
 const root=document.documentElement,panel=rgb(palette.panel),text=rgb(palette.text),muted=rgb(palette.muted);
 const inks=[text,muted];
 const marks=new Set<HTMLElement>(),last=new WeakMap<HTMLElement,string>(),known=new WeakSet<HTMLElement>();
 const saved=new WeakMap<HTMLElement,{color:string;colorPriority:string;image:string;imagePriority:string;base:MaterialStop}>();
 const forced=window.matchMedia('(forced-colors: active)'),reduced=window.matchMedia('(prefers-reduced-transparency: reduce)');
 let revision=0,paintRevision=0,frame=0,disposed=false,tileRevision=-1,tiles:WallTiles|undefined;
 const invalidated=new WeakSet<HTMLElement>();
 function clear(e:HTMLElement){
  const old=saved.get(e);
  if(old){
   if(e.style.getPropertyValue('background-color')==='var(--aaos-material-underlay)'){
    if(old.color)e.style.setProperty('background-color',old.color,old.colorPriority);else e.style.removeProperty('background-color');
   }
   if(e.dataset.aaosMaterialGuard==='solid'&&e.style.getPropertyValue('background-image')==='none'){
    if(old.image)e.style.setProperty('background-image',old.image,old.imagePriority);else e.style.removeProperty('background-image');
   }
   saved.delete(e);
  }
  e.removeAttribute('data-aaos-material-guard');e.style.removeProperty('--aaos-material-underlay');marks.delete(e);
 }
 function measure(){
  if(disposed)return;
  if(!enabled||forced.matches||reduced.matches||!source.width||!source.height){revision++;marks.forEach(clear);return;}
  const shell=document.querySelector(HOST);if(!shell)return;
  const sx=source.width/Math.max(1,innerWidth),sy=source.height/Math.max(1,innerHeight);
  const visible=new Set<HTMLElement>(),measured=new Set<HTMLElement>();
  // Portalled floating GlassSurfaces remain true shared material, not source
  // paper. The rest of the query stays inside the existing app shell.
  for(const e of [...shell.querySelectorAll<HTMLElement>(OWNER),...document.querySelectorAll<HTMLElement>('.aaos-dialog-content[data-glass-surface="floating"]')]){
   if(e.closest('[hidden],[inert],[aria-hidden=true]'))continue;
   const view=e.closest('.space-view[data-space-page]');if(view&&view.getAttribute('data-sideglass-active-view')!=='true')continue;
   // Native hover/focus style wins first. Restore only our own material
   // before reading the current real control material on a state boundary.
   if(invalidated.has(e)){invalidated.delete(e);last.delete(e);clear(e);}
   const r=e.getBoundingClientRect(),cs=getComputedStyle(e);if(r.width<=1||r.height<=1||cs.visibility!=='visible')continue;
   const pad=Math.ceil((parseFloat(cs.backdropFilter?.match(/blur\(([^)]+)\)/)?.[1]??'0')||0)*3);
   const x=Math.max(0,Math.floor((r.left-pad)*sx)),y=Math.max(0,Math.floor((r.top-pad)*sy)),right=Math.min(source.width,Math.ceil((r.right+pad)*sx)),bottom=Math.min(source.height,Math.ceil((r.bottom+pad)*sy));
   if(right<=x||bottom<=y)continue;
   visible.add(e);
   const outer=e.parentElement?.closest<HTMLElement>(OWNER);
   // Nested segments and ordinary controls already sit on the outer safe
   // material. Independent marked panes retain their own actual material.
   const mast=independentMaterialMast(e);
   if(outer&&measured.has(outer)&&!mast&&e.dataset.businessGlassFrame!=='peer'&&!e.matches('.tide-areas,.aaos-secondary-rail,.tide-section-rail,.aaos-tabs-rail')){clear(e);last.delete(e);continue;}
   const interactive=e.matches('button,.home-search-bar');
   const key=[revision,x,y,right,bottom,interactive&&e.matches(':hover'),interactive&&e.matches(':focus-within'),mast?cs.backgroundImage:'',mast?cs.color:''].join(':');if(last.get(e)===key){if(known.has(e))measured.add(e);continue;}last.set(e,key);
   // No new frame on deliberately transparent grouping/structural containers.
   // Existing true material gradients and opaque controls own actual glass.
   if(e.dataset.aaosMaterialGuard==='solid'){clear(e);}
   const actual=getComputedStyle(e),image=actual.backgroundImage;
   const base=saved.get(e)?.base??computedColour(actual.backgroundColor,panel);
   if(image==='none'&&base.alpha===0&&!mast){clear(e);continue;}
   measured.add(e);known.add(e);
   const stops=computedMaterialStops(image,panel).map(stop=>composeMaterial(stop,base));
   let plan:{alpha:number;solid:boolean}={alpha:1,solid:false};
   try{
    if(!dynamic&&tileRevision!==paintRevision){
     // Cache failure as well: a tainted/unavailable source never causes
     // every pane to retry a whole-wall read during the same frame/revision.
     tileRevision=paintRevision;tiles=undefined;
     const ctx=source.getContext('2d',{willReadFrequently:true});
     if(ctx)tiles=buildWallTiles(ctx.getImageData(0,0,source.width,source.height).data,source.width,source.height);
    }
    if(dynamic||tiles){
     // Mast controls have independently rendered ink. Do not rely on an
     // unrelated ancestor's safe material; check the actual button ink too.
     const required=mast?[...inks,computedColour(actual.color,panel).rgb]:inks;
     plan=materialUnderlay(dynamic?{low:[0,0,0],high:[255,255,255]}:saturatedBounds(wallTileBounds(tiles!,x,y,right,bottom)),stops,panel,required);
    }
   }catch{/* genuine local solid underlay if wallpaper read fails */}
   if(plan.alpha>0){
    if(!saved.has(e))saved.set(e,{color:e.style.getPropertyValue('background-color'),colorPriority:e.style.getPropertyPriority('background-color'),image:e.style.getPropertyValue('background-image'),imagePriority:e.style.getPropertyPriority('background-image'),base});
    e.dataset.aaosMaterialGuard=plan.solid?'solid':'underlay';
    const backing=plan.solid?{rgb:panel,alpha:1}:composeMaterial(base,{rgb:panel,alpha:plan.alpha});
    e.style.setProperty('--aaos-material-underlay',`rgb(${backing.rgb.join(' ')} / ${backing.alpha})`);
    // Inline background-color is the single existing layer beneath the actual
    // shared gradient. It beats old background shorthands without !important.
    e.style.setProperty('background-color','var(--aaos-material-underlay)');
    if(plan.solid)e.style.setProperty('background-image','none');
    marks.add(e);
   }
   else clear(e);
  }
  for(const e of marks)if(!visible.has(e)){last.delete(e);clear(e);}
 }
 const schedule=()=>{if(!enabled||disposed||frame)return;frame=requestAnimationFrame(()=>{frame=0;measure();});};
 const ownerState=(event:Event)=>{
  const owner=materialInteractionOwner(event.target,(event as MouseEvent|FocusEvent).relatedTarget);
  if(!owner)return;
  invalidated.add(owner);schedule();
 };
 const ownerEvents=['pointerover','pointerout','focusin','focusout'] as const;
 const observer=enabled?new MutationObserver(schedule):null;
 observer?.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','data-sideglass-active-view','aria-hidden','open']});
 // The actual wall/theme CSS variables can change after the layout-effect
 // paint. Revalidate independent mast gradient/ink fingerprints at that point.
 observer?.observe(root,{attributes:true,attributeFilter:['style','data-aaos-theme','data-finish','data-aaos-surface-style']});
 if(enabled){for(const name of ownerEvents)document.addEventListener(name,ownerState,true);window.addEventListener('resize',schedule);window.addEventListener('hashchange',schedule);document.addEventListener('aaos-sideglass-dock-geometry',schedule,true);document.addEventListener(ADVANCED_GEOMETRY_EVENT,schedule);document.addEventListener('scroll',schedule,true);forced.addEventListener('change',schedule);reduced.addEventListener('change',schedule);}
 const link=readableLinkInk(rgb(palette.accent),text,muted,dark);
 root.style.setProperty('--aaos-readable-link-ink',`rgb(${link.join(' ')})`);
 return {refresh:()=>{revision++;paintRevision++;tiles=undefined;schedule();},dispose:()=>{disposed=true;cancelAnimationFrame(frame);observer?.disconnect();tiles=undefined;marks.forEach(clear);root.style.removeProperty('--aaos-readable-link-ink');if(enabled){for(const name of ownerEvents)document.removeEventListener(name,ownerState,true);window.removeEventListener('resize',schedule);window.removeEventListener('hashchange',schedule);document.removeEventListener('aaos-sideglass-dock-geometry',schedule,true);document.removeEventListener(ADVANCED_GEOMETRY_EVENT,schedule);document.removeEventListener('scroll',schedule,true);forced.removeEventListener('change',schedule);reduced.removeEventListener('change',schedule);}}};
}

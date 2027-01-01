/** Sideglass owner-approved optical edge. Adapted from the user-supplied
 * optics.js (SHA256 47174515baee3e6fa02ea94eaa29e96265cfb180b205591102ee9fb236109cb3).
 * The source here is the actual independent wallpaper raster only, never a
 * screenshot of the app, its content, another window, or the desktop.
 * The original 1600 design's SDF, facet/light and RGB displacement constants
 * are preserved; device-pixel and arbitrary viewport bounds are explicit.
 */
export type RimSource = {width:number;height:number;data:Uint8ClampedArray};
export const MATERIAL_RIM_PROFILE="precision" as const;
// Retain the earlier fine profile as an explicit reproducible baseline.
export type RimGeometry = {profile?:"fine"|typeof MATERIAL_RIM_PROFILE;x:number;y:number;width:number;height:number;radius:number;viewportWidth:number;viewportHeight:number;dpr:number;refraction:number;light:number;dark:boolean};
export type RimTile={x:number;y:number;width:number;height:number;data:Uint8ClampedArray};
export type TiledRimRaster = {width:number;height:number;tiles:RimTile[];edgeWidth:number};
export type RimRaster = {width:number;height:number;data:Uint8ClampedArray;edgeWidth:number};
const clamp=(a:number,min:number,max:number)=>Math.min(Math.max(a,min),max);
const gauss=(x:number,u:number,s:number)=>Math.exp(-(((x-u)/s)**2));
function sample(source:RimSource,x:number,y:number,channel:number) {
  x=clamp(x,0,source.width-1);y=clamp(y,0,source.height-1);
  const lx=Math.floor(x),ly=Math.floor(y),hx=Math.min(lx+1,source.width-1),hy=Math.min(ly+1,source.height-1);
  const dx=x-lx,dy=y-ly;
  const a=(ly*source.width+lx)*4+channel,b=(ly*source.width+hx)*4+channel,c=(hy*source.width+lx)*4+channel,d=(hy*source.width+hx)*4+channel;
  return (source.data[a]*(1-dx)+source.data[b]*dx)*(1-dy)+(source.data[c]*(1-dx)+source.data[d]*dx)*dy;
}
/** Bounded optical perimeter; no full-panel transparent backing buffer. */
export function rasterizeSideglassRimTiles(source:RimSource,geometry:RimGeometry):TiledRimRaster|null {
  const {x,y,width:w,height:h,viewportWidth:vw,viewportHeight:vh,dark}=geometry;
  if(![x,y,w,h,vw,vh,geometry.radius,geometry.dpr,geometry.refraction,geometry.light].every(Number.isFinite)
    || Math.min(w,h,vw,vh,source.width,source.height)<1||source.data.length!==source.width*source.height*4
    || w>7680||h>4320)return null;
  const r=Math.min(geometry.radius,w/2,h/2);
  // The reference profile remains byte-identical when omitted; the actual
  // current glass uses a finer optical edge from the same SDF and RGB sampling.
  const t=geometry.profile===MATERIAL_RIM_PROFILE?Math.min(4.5,h*.10,r*.22):geometry.profile==="fine"?Math.min(8,h*.135,r*.30):Math.min(18,h*.175,r*.46);
  if(t<=0)return null;
  const scale=Math.min(2,Math.max(1,geometry.dpr),w*h<=1_300_000?Math.sqrt(1_800_000/(w*h)):2);
  const ww=Math.max(1,Math.round(w*scale)),hh=Math.max(1,Math.round(h*scale));
  const leftWidth=Math.min(Math.ceil(r*ww/w)+2,Math.ceil(ww/2));
  const rightWidth=Math.min(leftWidth,ww-leftWidth);
  const topHeight=Math.min(Math.ceil(r*hh/h)+2,Math.ceil(hh/2));
  const bottomHeight=Math.min(topHeight,hh-topHeight);
  const middleHeight=hh-topHeight-bottomHeight;
  const specs=[[0,0,ww,topHeight],[0,hh-bottomHeight,ww,bottomHeight],[0,topHeight,leftWidth,middleHeight],[ww-rightWidth,topHeight,rightWidth,middleHeight]];
  if(specs.reduce((total,tile)=>total+tile[2]*tile[3],0)>1_800_000)return null;
  const tiles=specs.map(([x,y,width,height])=>({x,y,width,height,data:new Uint8ClampedArray(width*height*4)}));
  const lensScale=clamp(geometry.refraction/28,0,1.85),lightScale=clamp(geometry.light/65,0,1.54);
  const sourceScaleX=source.width/vw,sourceScaleY=source.height/vh;
  // Float64 caches only arithmetic already evaluated in the reference
  // implementation. No approximated distance, quantized coordinate or
  // retained scene/pixel cache: every RGB/alpha still samples this source.
  type Profile = {len:number;u:number;k:number;opacity:number;highlightD:number;highlightU:number;shadeU:number};
  const profile=(dx:number,dy:number):Profile|null=>{
    const len=Math.hypot(dx,dy),d=r-len;
    if(d<=0||d>t||!len)return null;
    const u=d/t;
    return {len,u,k:(1-u)**2.2*(42+3.85*t)*lensScale,
      opacity:clamp(.92*(1-u)**1.14+.22*gauss(u,.42,.19),0,1),
      highlightD:gauss(d,1.4,.96),highlightU:gauss(u,.48,.23),shadeU:gauss(u,.255,.137)};
  };
  const xs=new Float64Array(ww),dxs=new Float64Array(ww),signs=new Float64Array(ww);
  const xProfiles:(Profile|null)[]=new Array(ww);
  for(let px=0;px<ww;px++){
    const X=xs[px]=(px+.5)*w/ww-w/2;
    const dx=dxs[px]=Math.max(0,Math.abs(X)-w/2+r);
    signs[px]=Math.sign(X);
    xProfiles[px]=dx===0?null:profile(dx,0);
  }
  const topCut=Math.ceil(t*hh/h),leftCut=r*ww/w,rightCut=ww-r*ww/w;
  const rightSkip=Math.floor(rightCut),shadeByChannel=[75,57,32];
  for(let py=0;py<hh;py++){
    const Y=(py+.5)*h/hh-h/2,dy=Math.max(0,Math.abs(Y)-h/2+r),signY=Math.sign(Y);
    const yProfile=dy===0?null:profile(0,dy);
    // Identical central skip including the original integral right boundary.
    const central=py>topCut&&py<hh-topCut;
    for(let px=0;px<ww;px++){
      if(central&&px>leftCut&&px<rightCut){px=rightSkip;continue;}
      const X=xs[px],dx=dxs[px];
      // Straight edge distances depend on only one axis; keep the original
      // hypot/powers/Gaussians and cache those exact values for this call.
      const radial=dy===0?xProfiles[px]:dx===0?yProfile:profile(dx,dy);
      if(!radial)continue;
      const {len,u,k,opacity,highlightD,highlightU,shadeU}=radial;
      const nx=dx/len*signs[px],ny=dy/len*signY;
      const sx=x+w/2+X-k*nx,sy=y+h/2+Y-k*ny;
      const lit=nx*(-.6)+ny*(-.8),spec=Math.abs(lit)**4,facet=.5+.5*Math.sin(.015*X+.027*Y+nx*2);
      const glint=(highlightD*(.49+.46*spec)+highlightU*(.2+.35*facet+.4*spec)+.15*u)*lightScale*(dark?.52:1);
      const shade=shadeU*(.28+.72*(1-spec))*(1-.6*facet);
      const tile=py<topHeight?tiles[0]:py>=hh-bottomHeight?tiles[1]:px<leftWidth?tiles[2]:px>=ww-rightWidth?tiles[3]:null;
      if(!tile)continue;
      const bits=tile.data;
      const at=((py-tile.y)*tile.width+px-tile.x)*4;
      for(let m=0;m<3;m++){
        const shift=(m-1)*1.85*(1-u)*lensScale;
        const col=sample(source,(sx+shift*nx)*sourceScaleX,(sy+shift*ny)*sourceScaleY,m);
        bits[at+m]=col+(255-col)*glint-shade*shadeByChannel[m];
      }
      bits[at+3]=255*opacity;
    }
  }
  return {width:ww,height:hh,tiles,edgeWidth:t};
}

// Small settings miniatures and numeric compatibility probes retain the legacy
// contiguous raster shape. Real business surfaces use the bounded tiles above.
export function rasterizeSideglassRim(source:RimSource,geometry:RimGeometry):RimRaster|null {
  if(geometry.width*geometry.height>1_300_000)return null;
  const rim=rasterizeSideglassRimTiles(source,geometry);
  if(!rim)return null;
  const data=new Uint8ClampedArray(rim.width*rim.height*4);
  for(const tile of rim.tiles)for(let y=0;y<tile.height;y++){
    data.set(tile.data.subarray(y*tile.width*4,(y+1)*tile.width*4),((tile.y+y)*rim.width+tile.x)*4);
  }
  return {width:rim.width,height:rim.height,edgeWidth:rim.edgeWidth,data};
}

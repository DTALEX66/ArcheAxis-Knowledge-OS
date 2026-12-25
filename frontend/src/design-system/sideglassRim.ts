/** Sideglass owner-approved optical edge. Adapted from the user-supplied
 * optics.js (SHA256 47174515baee3e6fa02ea94eaa29e96265cfb180b205591102ee9fb236109cb3).
 * The source here is the actual independent wallpaper raster only, never a
 * screenshot of the app, its content, another window, or the desktop.
 * The original 1600 design's SDF, facet/light and RGB displacement constants
 * are preserved; device-pixel and arbitrary viewport bounds are explicit.
 */
export type RimSource = {width:number;height:number;data:Uint8ClampedArray};
export type RimGeometry = {x:number;y:number;width:number;height:number;radius:number;viewportWidth:number;viewportHeight:number;dpr:number;refraction:number;light:number;dark:boolean};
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
export function rasterizeSideglassRim(source:RimSource,geometry:RimGeometry):RimRaster|null {
  const {x,y,width:w,height:h,viewportWidth:vw,viewportHeight:vh,dark}=geometry;
  if(![x,y,w,h,vw,vh,geometry.radius,geometry.dpr,geometry.refraction,geometry.light].every(Number.isFinite)
    || Math.min(w,h,vw,vh,source.width,source.height)<1||source.data.length!==source.width*source.height*4
    || w*h>1_300_000)return null;
  const r=Math.min(geometry.radius,w/2,h/2);
  const t=Math.min(18,h*.175,r*.46);
  if(t<=0)return null;
  const scale=Math.min(2,Math.max(1,geometry.dpr),Math.sqrt(1_800_000/(w*h)));
  const ww=Math.max(1,Math.round(w*scale)),hh=Math.max(1,Math.round(h*scale));
  const bits=new Uint8ClampedArray(ww*hh*4);
  const lensScale=clamp(geometry.refraction/28,0,1.85),lightScale=clamp(geometry.light/65,0,1.54);
  const sourceScaleX=source.width/vw,sourceScaleY=source.height/vh;
  for(let py=0;py<hh;py++){
    const Y=(py+.5)*h/hh-h/2,dy=Math.max(0,Math.abs(Y)-h/2+r);
    // The center stays transparent. Do not allocate a second whole-screen
    // filtered image or move the interior behind the reading text.
    const central=py>Math.ceil(t*hh/h)&&py<hh-Math.ceil(t*hh/h);
    for(let px=0;px<ww;px++){
      if(central&&px>r*ww/w&&px<ww-r*ww/w){px=Math.floor(ww-r*ww/w);continue;}
      const X=(px+.5)*w/ww-w/2,dx=Math.max(0,Math.abs(X)-w/2+r);
      const len=Math.hypot(dx,dy),d=r-len;if(d<=0||d>t||!len)continue;
      const nx=dx/len*Math.sign(X),ny=dy/len*Math.sign(Y),u=d/t;
      const k=(1-u)**2.2*(42+3.85*t)*lensScale,sx=x+w/2+X-k*nx,sy=y+h/2+Y-k*ny;
      const lit=nx*(-.6)+ny*(-.8),spec=Math.abs(lit)**4,facet=.5+.5*Math.sin(.015*X+.027*Y+nx*2);
      const opacity=clamp(.92*(1-u)**1.14+.22*gauss(u,.42,.19),0,1);
      // Same directional highlight and chromatic split; dark keeps the edge
      // physically readable without turning the entire rim into a white outline.
      const glint=(gauss(d,1.4,.96)*(.49+.46*spec)+gauss(u,.48,.23)*(.2+.35*facet+.4*spec)+.15*u)*lightScale*(dark?.52:1);
      const shade=gauss(u,.255,.137)*(.28+.72*(1-spec))*(1-.6*facet);
      const at=(py*ww+px)*4;
      for(let m=0;m<3;m++){
        const shift=(m-1)*1.85*(1-u)*lensScale;
        const col=sample(source,(sx+shift*nx)*sourceScaleX,(sy+shift*ny)*sourceScaleY,m);
        bits[at+m]=col+(255-col)*glint-shade*[75,57,32][m];
      }
      bits[at+3]=255*opacity;
    }
  }
  return {width:ww,height:hh,data:bits,edgeWidth:t};
}

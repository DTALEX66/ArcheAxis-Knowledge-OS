import {describe,it,expect,vi} from 'vitest';
import {materialUnderlay,readableLinkInk,computedMaterialStops,saturatedBounds,composeMaterial,buildWallTiles,wallTileBounds,materialInteractionOwner,independentMaterialMast,mountMaterialReadability} from '../design-system/materialReadability';
const black=[0,0,0] as const,white=[255,255,255] as const;
const body=[29,29,31] as const,muted=[80,80,86] as const,blue=[0,102,204] as const;
const night=[20,20,20] as const,light=[247,247,247] as const,dim=[189,189,189] as const,brightBlue=[76,155,255] as const;
const mix=(a:readonly number[],b:readonly number[],t:number)=>a.map((q,i)=>q*(1-t)+b[i]*t);
const L=(a:readonly number[])=>a.reduce((n,v,i)=>n+[.2126,.7152,.0722][i]*(v/255<=.04045?v/3294.6:((v/255+.055)/1.055)**2.4),0);
const contrast=(a:readonly number[],b:readonly number[])=>(Math.max(L(a),L(b))+.05)/(Math.min(L(a),L(b))+.05);
describe('bounded glass material underlay',()=>{
 it('preserves an already readable wall without added material',()=>{
  expect(materialUnderlay({low:white,high:white},[{rgb:white,alpha:.22}],white,[body,muted])).toEqual({alpha:0,solid:false});
  expect(materialUnderlay({low:black,high:black},[{rgb:night,alpha:.22}],night,[light,dim])).toEqual({alpha:0,solid:false});
 });
 it('uses actual material alpha instead of replacing the existing gradient',()=>{
  const lightStops=[{rgb:white,alpha:.22},{rgb:[224,237,249] as const,alpha:.30}];
  const darkStops=[{rgb:night,alpha:.22},{rgb:[27,37,51] as const,alpha:.30}];
  for(const [wall,panel,inks,stops] of [[black,white,[body,muted],lightStops],[white,night,[light,dim],darkStops]] as const){
   const plan=materialUnderlay({low:wall,high:wall},stops,panel,inks);
   expect(plan.alpha).toBeGreaterThan(0);expect(plan.alpha).toBeLessThan(1);expect(plan.solid).toBe(false);
   for(const stop of stops)for(const ink of inks)expect(contrast(ink,mix(mix(wall,panel,plan.alpha),stop.rgb,stop.alpha))).toBeGreaterThanOrEqual(4.6);
  }
 });
 it('reports the exceptional case where an opaque original tint cannot satisfy ink',()=>{
  expect(materialUnderlay({low:black,high:white},[{rgb:black,alpha:1}],white,[body])).toEqual({alpha:1,solid:true});
 });
 it('parses the real Chromium computed gradient serialization',()=>{
  const stops=computedMaterialStops('linear-gradient(148deg, color(srgb 1 1 1 / 0.67) 0%, color(srgb 0.88 0.928 0.976 / 0.48) 35%)',white);expect(stops[0]).toEqual({rgb:white,alpha:.67});expect(stops[1].alpha).toBe(.48);expect(stops[1].rgb[0]).toBeCloseTo(224.4);
  expect(computedMaterialStops('none',white)).toEqual([{rgb:white,alpha:0}]);
 });
 it('preserves an existing translucent colour above a new local backing',()=>{const result=composeMaterial({rgb:black,alpha:.25},{rgb:white,alpha:.5});expect(result.alpha).toBe(.625);expect(result.rgb[0]).toBeCloseTo(153);});
 it('accounts for non-neutral wallpaper saturation without pessimizing pure grey',()=>{
  expect(saturatedBounds({low:black,high:black})).toEqual({low:black,high:black});
  expect(saturatedBounds({low:white,high:white}).low.every(x=>Math.abs(x-255)<1e-8)).toBe(true);
  expect(saturatedBounds({low:[20,100,20],high:[20,100,20]}).low[1]).toBeGreaterThan(100);
 });
});
describe('readable link ink without changing saved accent or fill',()=>{
 it('keeps an already readable hue and adjusts insufficient accent toward validated text',()=>{
  const pale=readableLinkInk(blue,body,muted,false);expect(L(pale)).toBeLessThanOrEqual(Math.max(L(body),L(muted)));expect(pale).not.toEqual(blue);
  expect(readableLinkInk(body,body,muted,false)).toEqual(body);
  const deep=readableLinkInk(brightBlue,light,dim,true);expect(L(deep)).toBeGreaterThanOrEqual(Math.min(L(light),L(dim)));
 });
});

describe('single-paint conservative wallpaper tiles',()=>{
 it('limits queries to intersecting 32px tiles including partial edge tiles',()=>{
  const width=65,height=33,data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){const k=(y*width+x)*4;data[k]=x<32?12:x<64?120:230;data[k+1]=y<32?40:210;data[k+2]=65;data[k+3]=255;}
  const tiles=buildWallTiles(data,width,height);expect([tiles.cols,tiles.rows]).toEqual([3,2]);
  expect(wallTileBounds(tiles,0,0,32,32)).toEqual({low:[12,40,65],high:[12,40,65]});
  expect(wallTileBounds(tiles,31,31,34,33)).toEqual({low:[12,40,65],high:[120,210,65]});
  expect(wallTileBounds(tiles,64,32,65,33)).toEqual({low:[230,210,65],high:[230,210,65]});
 });
 it('fails closed on invalid pixel dimensions or empty ranges',()=>{
  expect(()=>buildWallTiles(new Uint8ClampedArray(0),1,1)).toThrow();
  const tiles=buildWallTiles(new Uint8ClampedArray(4),1,1);
  expect(()=>wallTileBounds(tiles,100,100,101,101)).toThrow();
 });
});

describe('material owner lifecycle and hover/focus boundary',()=>{
 it('ignores nested SVG/text transitions and ordinary business text',()=>{
  const shell=document.createElement('div');shell.className='fusion-header';shell.innerHTML='<div class="sideglass-mast-tools"><button class="command-trigger"><span>Search</span><svg></svg></button></div><div data-business-glass-frame="peer"><p>Document</p></div>';
  const button=shell.querySelector('button')!,span=shell.querySelector('span')!,svg=shell.querySelector('svg')!,business=shell.querySelector('p')!;
  expect(materialInteractionOwner(span,null)).toBe(button);
  expect(materialInteractionOwner(svg,span)).toBeUndefined();
  expect(materialInteractionOwner(button,business)).toBe(button);
  expect(materialInteractionOwner(business,button)).toBeUndefined();
 });
 it('reads wallpaper once per custom paint and no pixels while default is disabled',()=>{
  const q:FrameRequestCallback[]=[];const query={matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn()};
  vi.stubGlobal('matchMedia',()=>query);
  vi.stubGlobal('requestAnimationFrame',(fn:FrameRequestCallback)=>{q.push(fn);return q.length});
  vi.stubGlobal('cancelAnimationFrame',()=>{});
  const source=document.createElement('canvas');source.width=128;source.height=128;
  const data=new Uint8ClampedArray(128*128*4);const read=vi.fn(()=>({data,width:128,height:128}) as ImageData);
  const context=vi.spyOn(source,'getContext').mockReturnValue({getImageData:read} as unknown as CanvasRenderingContext2D);
  const p={name:'fixture',canvas:'#f5f5f7',panel:'#ffffff',text:'#1d1d1f',muted:'#505056',accent:'#0066cc',outline:'#85858a'};
  const shell=document.createElement('div');shell.className='app-shell fusion-workspace';shell.dataset.sideglassAuthority='owner';
  const owner=document.createElement('div');owner.className='tide-areas';owner.style.backgroundColor='rgba(255,255,255,.22)';shell.append(owner);document.body.append(shell);
  let x=0;vi.spyOn(owner,'getBoundingClientRect').mockImplementation(()=>({left:x,right:x+70,top:0,bottom:90,width:70,height:90,x,y:0,toJSON:()=>({})}) as DOMRect);
  const flush=()=>{while(q.length)q.shift()!(0);};
  try{
   const off=mountMaterialReadability(source,p,false,false);off.refresh();flush();expect(context).not.toHaveBeenCalled();off.dispose();
   const live=mountMaterialReadability(source,p,false,true);live.refresh();flush();expect(read).toHaveBeenCalledTimes(1);
   x=300;document.dispatchEvent(new Event('scroll'));flush();expect(read).toHaveBeenCalledTimes(1);
   live.refresh();flush();expect(read).toHaveBeenCalledTimes(2);live.dispose();
   expect(owner.style.backgroundColor).toBe('rgba(255, 255, 255, 0.22)');
  }finally{shell.remove();vi.unstubAllGlobals();vi.restoreAllMocks();}
 });
});

describe('independent glass mast owners',()=>{
 it('recognizes actual separate chrome buttons but not closed disclosure or paper',()=>{
  const host=document.createElement('header');host.className='fusion-header';
  host.innerHTML='<button class="sideglass-dock-toggle"></button><div class="sideglass-mast-tools"><button class="tide-companion-trigger"></button><button class="command-trigger"></button><details><summary>Tools</summary><button class="stitch-window-icon"></button></details></div><div class="stitch-reader-document"><button class="command-trigger"></button></div>';
  const [dock,companion,command,closed,paper]=host.querySelectorAll('button');
  expect([dock,companion,command,closed,paper].map(independentMaterialMast)).toEqual([true,true,true,false,false]);
  host.querySelector('details')!.open=true;expect(independentMaterialMast(closed)).toBe(true);
 });
 it('keeps a distinct actual mast material on a safe ancestor while leaving paper untouched',()=>{
  const q:FrameRequestCallback[]=[];const query={matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn()};
  vi.stubGlobal('matchMedia',()=>query);
  vi.stubGlobal('requestAnimationFrame',(fn:FrameRequestCallback)=>{q.push(fn);return q.length});vi.stubGlobal('cancelAnimationFrame',()=>{});
  const source=document.createElement('canvas');source.width=128;source.height=128;
  const data=new Uint8ClampedArray(128*128*4).fill(255);
  const read=vi.fn(()=>({data,width:128,height:128}) as ImageData);vi.spyOn(source,'getContext').mockReturnValue({getImageData:read} as unknown as CanvasRenderingContext2D);
  const palette={name:'night',canvas:'#141414',panel:'#141414',text:'#f7f7f7',muted:'#bdbdbd',accent:'#4c9bff',outline:'#85858a'};
  const host=document.createElement('div');host.className='app-shell fusion-workspace';host.dataset.sideglassAuthority='owner';
  host.innerHTML='<header class="fusion-header"><div class="tide-areas" style="background-color:#141414"><div class="sideglass-mast-tools"><button class="command-trigger" style="background-color:rgba(20,20,20,.22);color:#eeeeee">Icon</button></div></div></header><div class="stitch-reader-document" style="background-color:#141414">Paper</div>';
  document.body.append(host);
  const outer=host.querySelector<HTMLElement>('.tide-areas')!,button=host.querySelector<HTMLElement>('button')!,paper=host.querySelector<HTMLElement>('.stitch-reader-document')!;
  for(const el of [outer,button,paper])vi.spyOn(el,'getBoundingClientRect').mockReturnValue({left:0,right:70,top:0,bottom:90,width:70,height:90,x:0,y:0,toJSON:()=>({})} as DOMRect);
  try{
   const m=mountMaterialReadability(source,palette,true,true);m.refresh();while(q.length)q.shift()!(0);
   expect(button.dataset.aaosMaterialGuard).toBe('underlay');
   expect(button.style.getPropertyValue('--aaos-material-underlay')).toContain('rgb(');expect(paper.dataset.aaosMaterialGuard).toBeUndefined();
   expect(read).toHaveBeenCalledTimes(1);m.dispose();expect(button.style.backgroundColor).toBe('rgba(20, 20, 20, 0.22)');expect(paper.style.backgroundColor).toBe('rgb(20, 20, 20)');
  }finally{host.remove();vi.unstubAllGlobals();vi.restoreAllMocks();}
 });
 it('protects standalone mast ink even when its grouping parent was measured',()=>{
  const panel=[20,20,20] as const;
  const material=[{rgb:panel,alpha:.22}];
  const plan=materialUnderlay({low:white,high:white},material,panel,[light,dim,[238,238,238]],4.6);
  expect(plan.alpha).toBeGreaterThan(.6);expect(plan.solid).toBe(false);
  expect(contrast([238,238,238],mix(mix(white,panel,plan.alpha),panel,.22))).toBeGreaterThanOrEqual(3);
 });
});

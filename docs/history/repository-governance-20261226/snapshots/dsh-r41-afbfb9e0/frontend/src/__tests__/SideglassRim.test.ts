import {describe,expect,it} from "vitest";
import {rasterizeSideglassRim,type RimGeometry} from "../design-system/sideglassRim";
const w=160,h=100,source={width:w,height:h,data:new Uint8ClampedArray(w*h*4)};
for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;source.data.set([x*1.5,y*2,(x+y)%255,255],i);}
const g:RimGeometry={x:20,y:20,width:100,height:60,radius:20,viewportWidth:w,viewportHeight:h,dpr:1,refraction:28,light:65,dark:false};
const px=(r:NonNullable<ReturnType<typeof rasterizeSideglassRim>>,x:number,y:number)=>[...r.data.slice((y*r.width+x)*4,(y*r.width+x)*4+4)];
describe("the owner-approved optical rim",()=>{
 it("keeps the actual source and full interior untouched but paints a directionally lit local edge",()=>{
  const original=source.data.slice(),r=rasterizeSideglassRim(source,g)!;
  expect(r.width).toBe(100);expect(r.height).toBe(60);expect(r.edgeWidth).toBeCloseTo(9.2);
  expect(px(r,50,30)).toEqual([0,0,0,0]);expect(px(r,0,0)).toEqual([0,0,0,0]);
  expect(px(r,50,2)[3]).toBeGreaterThan(20);
  expect(px(r,50,57)).not.toEqual(px(r,50,2));
  expect(source.data).toEqual(original);
 });
 it("changes only the bounded optical edge with refraction or the actual local viewport coordinates",()=>{
  const a=rasterizeSideglassRim(source,g)!,b=rasterizeSideglassRim(source,{...g,refraction:0})!,c=rasterizeSideglassRim(source,{...g,x:34,dpr:2})!;
  expect(px(a,2,30)).not.toEqual(px(b,2,30));expect(px(c,100,60)).toEqual([0,0,0,0]);expect(c.width).toBe(200);
  expect(rasterizeSideglassRim(source,{...g,width:5000,height:5000})).toBeNull();
  expect(rasterizeSideglassRim(source,{...g,x:NaN})).toBeNull();
 });
});

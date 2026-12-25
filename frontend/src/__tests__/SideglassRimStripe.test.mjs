// Independent synthetic-only regression: actual AAOS rasterizeSideglassRim.
// Integrated unchanged independent assertions against the actual source with Vitest.
// Node 24+ loaded TypeScript directly in the verified environment. No production mutation or browser claim.
import {test} from 'vitest';
import assert from 'node:assert/strict';
import {rasterizeSideglassRim as R} from '../design-system/sideglassRim';
const [W,H]=[384,240];
const palette=[[247,16,46],[11,209,248],[249,222,17],[30,240,108]];
const mod=(v,m)=>((v%m)+m)%m;
const sourceOf=(at)=>{
 const data=new Uint8ClampedArray(W*H*4);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++)data.set([...at(x,y),255],(y*W+x)*4);
 return {width:W,height:H,data};
};
const stripe=(x,y)=>palette[mod(Math.floor(x/12)+2*Math.floor(y/16),4)];
const source=sourceOf(stripe), shiftedSource=sourceOf((x,y)=>stripe(x+12,y+16));
const grad=sourceOf((x,y)=>[Math.round(x*220/(W-1)+12),Math.round(y*220/(H-1)+12),Math.round((x+y)*220/(W+H-2)+12)]);
const g={x:84,y:70,width:120,height:60,radius:18,viewportWidth:W,viewportHeight:H,dpr:1,refraction:28,light:65,dark:false};
const live=(patch={},s=source)=>{const r=R(s,{...g,...patch});assert.ok(r);return r;};
const p=(r,x,y)=>[...r.data.slice((Math.floor(y)*r.width+Math.floor(x))*4,(Math.floor(y)*r.width+Math.floor(x))*4+4)];
const maxRGB=(a,b)=>Math.max(...a.slice(0,3).map((v,i)=>Math.abs(v-b[i])));
const edgeProbes=[[2,30],[5,29],[117,30],[114,20],[60,2],[60,57],[8,8],[109,51]];
const edgeDeltas=(a,b)=>edgeProbes.map(([x,y])=>maxRGB(p(a,x,y),p(b,x,y)));
function record(name,v){console.log('RECEIPT '+name+' '+JSON.stringify(v))}
function fullyTransparentInside(r,geom=g){
 for(let y=Math.ceil(r.height*.38);y<Math.floor(r.height*.62);y++)for(let x=Math.ceil(r.width*.3);x<Math.floor(r.width*.7);x++)assert.deepEqual(p(r,x,y),[0,0,0,0]);
}
test('high contrast synthetic stripes: real RGB, source immutable, interior unchanged',()=>{
 assert.notDeepEqual(stripe(1,1),stripe(13,1));assert.notDeepEqual(stripe(1,1),stripe(1,17));
 const prior=source.data.slice(),a=live();fullyTransparentInside(a);assert.deepEqual(source.data,prior);
 assert.ok(p(a,2,30)[3]>20);assert.ok(p(a,60,2)[3]>20);
 record('stripe-edge',{left:p(a,2,30),right:p(a,117,30),top:p(a,60,2),bottom:p(a,60,57),diagonal:p(a,8,8),interior:p(a,60,30)});
});
test('only actual x coordinate moves; independently only actual y coordinate moves',()=>{
 const a=live(), b=live({x:g.x+12}),c=live({y:g.y+16});
 const dx=edgeDeltas(a,b),dy=edgeDeltas(a,c);assert.ok(Math.max(...dx)>12);assert.ok(Math.max(...dy)>12);
 fullyTransparentInside(b);fullyTransparentInside(c);record('coordinate-shifts',{dx,dy});
});
test('actual background raster shifts while all geometry and parameters stay unchanged',()=>{
 const a=live(),b=live({},shiftedSource);const ds=edgeDeltas(a,b);assert.ok(Math.max(...ds)>24);fullyTransparentInside(b);
 record('source-shift',ds);
});
test('only refraction is changed; center never refracted or shaded',()=>{
 const a=live(),b=live({refraction:0}),c=live({refraction:52});const off=edgeDeltas(a,b),strong=edgeDeltas(a,c);
 assert.ok(Math.max(...off)>12);assert.ok(Math.max(...strong)>12);[a,b,c].forEach(r=>fullyTransparentInside(r));record('refraction-deltas',{off,strong});
});
test('independent DPI change: backing size changes but same CSS area and center remain transparent',()=>{
 // Smooth known field avoids expected sampling aliases at sharp stripe boundaries.
 const a=live({},grad), b=live({dpr:2},grad);assert.deepEqual([a.width,a.height,b.width,b.height],[120,60,240,120]);
 const x=2,y=30;const q=[p(b,x*2,y*2),p(b,x*2+1,y*2),p(b,x*2,y*2+1),p(b,x*2+1,y*2+1)];
 const mean=q[0].map((_,i)=>Math.round(q.reduce((s,v)=>s+v[i],0)/4));
 const actual=p(a,x,y);assert.ok(maxRGB(actual,mean)<=12,JSON.stringify({actual,mean}));assert.ok(Math.abs(actual[3]-mean[3])<=8);
 fullyTransparentInside(a);fullyTransparentInside(b);record('dpi',{actual,mean});
});
test('height-only and odd widths allocate valid buffer lengths; clipping and origin remain bounded',()=>{
 const a=live({width:121,height:61}),b=live({width:121,height:73}),c=live({width:121,height:73,x:-4,y:-4,dpr:2});
 assert.deepEqual([a.width,a.height,b.width,b.height,c.width,c.height],[121,61,121,73,242,146]);
 for(const r of [a,b,c]){assert.equal(r.data.length,r.width*r.height*4);fullyTransparentInside(r)};
 record('sizes',[[a.width,a.height],[b.width,b.height],[c.width,c.height]]);
});
test('actual dark material changes edge light but not geometric alpha or center',()=>{
 const a=live({},grad),b=live({dark:true},grad);const d=edgeDeltas(a,b);assert.ok(Math.max(...d)>12);
 for(const [x,y] of edgeProbes)assert.equal(p(a,x,y)[3],p(b,x,y)[3]);fullyTransparentInside(b);record('dark-deltas',d);
});

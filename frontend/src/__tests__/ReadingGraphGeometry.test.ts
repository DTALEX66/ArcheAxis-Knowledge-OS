import {describe,it,expect} from "vitest";
import {GRAPH_SIZE, READING_NODE, layoutReadingConstellation, readingGraphLabelLines, readingEdgeLabelPoints, cameraReadingScale, edgeLanes, readingCardEdgeCurve, fitViewport, usesReadingLayout, type ConstellationNode, type ConstellationEdge} from "../presentation/neuralGraph";
const make=(id:string,group:ConstellationNode["group"]="documents"):ConstellationNode=>({id,label:id,referenceLabel:id,status:group==="unavailable"?"unavailable":"resolved",group});
const center=make("center");const graph=[center,make("old","blocks"),make("pdf","sources"),make("missing","unavailable")];
const edges:ConstellationEdge[]=[
 {id:"r471_support",from:"center",to:"old",label:"量尺位置的历史证据",kind:"supports",direction:"outgoing"},
 {id:"r471_pdf",from:"center",to:"pdf",label:"观察校样原件",kind:"related",direction:"outgoing"},
 {id:"r471_missing",from:"center",to:"missing",label:"缺失的独立记录",kind:"depends_on",direction:"outgoing"}
];
describe("real reading geometry, not IPC or browser simulation",()=>{
 it("places every one of 1 to 6 nodes in separate, bounded, stable readable slots",()=>{
  for(let count=1;count<=6;count++){
    const nodes=[center,...Array.from({length:count-1},(_,i)=>make("node-"+i,"blocks"))];
    const layout=layoutReadingConstellation(nodes,"center",null), recalc=layoutReadingConstellation(nodes.slice().reverse(),"center",null);
    expect([...layout.positions]).toEqual([...recalc.positions]);expect(layout.positions.size).toBe(count);
    expect(usesReadingLayout(nodes)).toBe(true);
    const points=[...layout.positions.values()];
    for(const pt of points){expect(pt.x-READING_NODE.halfWidth).toBeGreaterThanOrEqual(0);expect(pt.x+READING_NODE.halfWidth).toBeLessThanOrEqual(GRAPH_SIZE.x);expect(pt.y-READING_NODE.halfHeight).toBeGreaterThanOrEqual(0);expect(pt.y+READING_NODE.halfHeight).toBeLessThanOrEqual(GRAPH_SIZE.y);}
    for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++) expect(Math.abs(points[i]!.x-points[j]!.x)>=240||Math.abs(points[i]!.y-points[j]!.y)>=92).toBe(true);
  }
  expect(usesReadingLayout([...graph,make("1"),make("2"),make("3")])).toBe(false);
 });
 it("has room for all three historic/unknown/imported fixture labels without touching the node cards",()=>{
  const {positions}=layoutReadingConstellation(graph,"center",null);
  const lanes=edgeLanes(edges),curves=new Map(edges.map(e=>[e.id,readingCardEdgeCurve(positions.get(e.from)!,positions.get(e.to)!,lanes.get(e.id))]));
  const anchors=readingEdgeLabelPoints(curves,edges,[...positions.values()]);
  expect(anchors.size).toBe(3);
  for(const e of edges){const curve=curves.get(e.id)!,target=positions.get(e.to)!;
    expect(Math.abs(curve.b.x-target.x)>120||Math.abs(curve.b.y-target.y)>46).toBe(true);
  }
  const bounds=edges.map(e=>{const p=anchors.get(e.id)!;const width=Array.from(e.label).length*20+8;return{left:p.x-width/2,right:p.x+width/2,top:p.y-22,bottom:p.y+6}});
  const intersect=(a:typeof bounds[number],b:typeof bounds[number])=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
  for(let i=0;i<bounds.length;i++){
   for(const p of positions.values())expect(intersect(bounds[i]!,{left:p.x-120,right:p.x+120,top:p.y-46,bottom:p.y+46})).toBe(false);
   for(let j=i+1;j<bounds.length;j++)expect(intersect(bounds[i]!,bounds[j]!)).toBe(false);
  }
 });
 it("retains legible camera scale at narrow and wide graph viewport sizes while keeping all small cards in view",()=>{
  const {positions}=layoutReadingConstellation(graph,"center",null);
  for(const [w,h] of [[820,520],[1127,620]]){
   const ratio=Math.min(w!/1200,h!/760),camera=cameraReadingScale(w!,h!,true);
   expect(READING_NODE.titleSize*ratio*camera).toBeGreaterThanOrEqual(12);
   expect(READING_NODE.metaSize*ratio*camera).toBeGreaterThanOrEqual(12);
   expect(READING_NODE.edgeSize*ratio*camera).toBeGreaterThanOrEqual(12);
   expect(camera).toBe(1);
   for(const p of positions.values())expect(p.x>=120&&p.x<=1080&&p.y>=46&&p.y<=714).toBe(true);
  }
  const oldRatio=535/1200;
  expect(cameraReadingScale(535,352,true)).toBeGreaterThan(1);
  expect(READING_NODE.metaSize*oldRatio*cameraReadingScale(535,352,true)).toBeGreaterThanOrEqual(12);
  expect(cameraReadingScale(820,520,false)).toBeGreaterThan(1);
  const overview=fitViewport([...positions.values()],{x:130,y:64});
  expect(overview.scale).toBeLessThanOrEqual(1);
 });
 it("wraps Chinese and emoji by code point while reserving fixed status line",()=>{
  expect(readingGraphLabelLines("潮位校准 · 关系样本 · 第 1 版")).toHaveLength(2);
  expect(readingGraphLabelLines("😀".repeat(42))).toEqual(["😀".repeat(9),"😀".repeat(8)+"…"]);
  expect(readingGraphLabelLines("短名")).toEqual(["短名"]);
 });
});

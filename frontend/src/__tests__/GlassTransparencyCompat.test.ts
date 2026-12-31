import { describe,expect,it } from "vitest";
import { classifyGlassTransparency,watchGlassTransparency } from "../design-system/glassTransparency";
const unknown={normal:false,reduce:false,forcedNone:true,forcedActive:false};
const marker=(root:HTMLElement)=>root.getAttribute("data-aaos-glass-compat");
function mediaFixture(){
  const lists=new Map<string,{matches:boolean;listeners:Set<()=>void>}>();
  const media=(q:string)=>{
    const record={matches:q.includes("forced-colors:none"),listeners:new Set<()=>void>()};lists.set(q,record);
    return {get matches(){return record.matches;},addEventListener:(_name:string,fn:()=>void)=>record.listeners.add(fn),removeEventListener:(_name:string,fn:()=>void)=>record.listeners.delete(fn)} as unknown as MediaQueryList;
  };
  function update(q:string,matches:boolean){const l=lists.get(q)!;l.matches=matches;for(const fn of l.listeners)fn();}
  return {media,update,lists};
}
describe("glass compatibility only on unknown media features",()=>{
  it("requires known forced-colors none and distinguishes actual preference",()=>{
    expect(classifyGlassTransparency(unknown)).toBe("unknown");
    expect(classifyGlassTransparency({...unknown,normal:true})).toBe("normal");
    expect(classifyGlassTransparency({...unknown,reduce:true})).toBe("reduce");
    expect(classifyGlassTransparency({...unknown,forcedNone:false})).toBe("blocked");
    expect(classifyGlassTransparency({...unknown,forcedActive:true})).toBe("blocked");
    expect(classifyGlassTransparency({...unknown,normal:true,reduce:true})).toBe("blocked");
  });
  it("removes the marker on reduce, normal, forced colors and cleanup",()=>{
    const root=document.createElement("div"),f=mediaFixture(),close=watchGlassTransparency(root,f.media);
    expect(marker(root)).toBe("opaque");
    f.update("(prefers-reduced-transparency:reduce)",true);expect(marker(root)).toBeNull();
    f.update("(prefers-reduced-transparency:reduce)",false);expect(marker(root)).toBe("opaque");
    f.update("(forced-colors:active)",true);expect(marker(root)).toBeNull();
    f.update("(forced-colors:active)",false);expect(marker(root)).toBe("opaque");
    f.update("(prefers-reduced-transparency:no-preference)",true);expect(marker(root)).toBeNull();
    close();expect(marker(root)).toBeNull();expect([...f.lists.values()].every(x=>!x.listeners.size)).toBe(true);
  });
  it("fails closed if matchMedia or listeners are unavailable",()=>{
    const root=document.createElement("div"); root.setAttribute("data-aaos-glass-compat","opaque");
    watchGlassTransparency(root,undefined)();expect(marker(root)).toBeNull();
    watchGlassTransparency(root,()=>{throw Error("unavailable")})();expect(marker(root)).toBeNull();
    watchGlassTransparency(root,()=>({matches:false}) as MediaQueryList)();expect(marker(root)).toBeNull();
  });
});

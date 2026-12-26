import { beforeEach, describe, expect, it } from "vitest";
import { focusResearchTarget, revealResearchElement } from "../presentation/researchScroll";

const rect=(x:number,y:number,w:number,h:number)=>({x,y,left:x,top:y,width:w,height:h,right:x+w,bottom:y+h,toJSON(){return {x,y,w,h}}}) as DOMRect;
function box(node:HTMLElement,x:number,y:number,w:number,h:number,scrollH=h,scrollW=w){
  Object.defineProperties(node,{clientHeight:{configurable:true,value:h},clientWidth:{configurable:true,value:w},scrollHeight:{configurable:true,value:scrollH},scrollWidth:{configurable:true,value:scrollW},clientTop:{configurable:true,value:0},clientLeft:{configurable:true,value:0}});
  node.getBoundingClientRect=()=>rect(x,y,w,h);
}
function make(cls:string,parent:HTMLElement,overflow=""){
 const n=document.createElement("section");n.className=cls;if(overflow){n.style.overflowY=overflow;n.style.overflowX=overflow;}
 parent.append(n);return n;
}
describe("bounded research scroll ownership",()=>{
  beforeEach(()=>{document.body.innerHTML="";Object.defineProperties(window,{innerWidth:{configurable:true,value:1536},innerHeight:{configurable:true,value:840}});});
  function inline(width=1500) {
    const shell=make("app-center",document.body,"auto");box(shell,0,90,1536,750,1480);
    const host=make("dock-business-host",shell,"auto");box(host,0,90,1528,750,1300);
    const frame=make("stitch-research-space",host,"auto");box(frame,0,90,width,750,1200);
    const main=make("research-stage-content",frame,"auto");box(main,300,175,580,580,1400);
    const original=make("tide-original-scroll",frame,"auto");box(original,900,175,590,580,1600,900);
    return {shell,host,frame,main,original};
  }
  it("V2 question focus scrolls the bounded editor only, even with scrollable ancestors",()=>{
    const {shell,host,frame,main,original}=inline();
    const question=make("research-question-card",main);question.tabIndex=-1;box(question,320,900,500,100);
    focusResearchTarget(question);
    expect(main.scrollTop).toBe(719);expect(original.scrollTop).toBe(0);
    expect([frame.scrollTop,host.scrollTop,shell.scrollTop]).toEqual([0,0,0]);
    expect(document.activeElement).toBe(question);
  });
  it("ODS cell uses original scroll only, preserving global rail and previously scrolled editor",()=>{
    const {shell,host,frame,main,original}=inline();main.scrollTop=115;
    const cell=document.createElement("mark");original.append(cell);box(cell,1500,870,95,30);
    revealResearchElement(cell);
    expect(original.scrollTop).toBe(151);expect(original.scrollLeft).toBe(111);
    expect(main.scrollTop).toBe(115);expect([frame.scrollTop,host.scrollTop,shell.scrollTop]).toEqual([0,0,0]);
  });
  it("visible exact quote does not disturb an existing local read position",()=>{
    const {main,frame,shell}=inline();main.scrollTop=92;
    const excerpt=document.createElement("mark");main.append(excerpt);box(excerpt,350,350,120,24);
    revealResearchElement(excerpt);
    expect(main.scrollTop).toBe(92);expect([frame.scrollTop,shell.scrollTop]).toEqual([0,0]);
  });
  it("uses the exact rendered range instead of the large wrapping mark box",()=>{
    const {main,frame}=inline();
    const excerpt=document.createElement("mark");main.append(excerpt);box(excerpt,310,350,540,2700);
    revealResearchElement(excerpt,{rect:rect(310,795,150,24)});
    expect(main.scrollTop).toBe(70);expect(frame.scrollTop).toBe(0);
  });
  it("a portal uses its own pane and cannot reach the retained editor",()=>{
    const {frame,main,shell}=inline();
    const portal=make("fusion-reference",shell,"auto");box(portal,1110,95,390,720,1400);
    const original=make("tide-original-scroll",portal,"auto");box(original,1126,180,350,600,1500);
    const target=make("source",original);box(target,1130,850,300,60);
    revealResearchElement(target);
    expect(original.scrollTop).toBe(136);expect(portal.scrollTop).toBe(0);
    expect([frame.scrollTop,main.scrollTop,shell.scrollTop]).toEqual([0,0,0]);
  });
  it("narrow stacked content uses only the nearest real business scroll owner",()=>{
    const {shell,host,frame,main}=inline(850);Object.defineProperty(window,"innerWidth",{configurable:true,value:900});
    main.style.overflowY="visible";main.style.overflowX="visible";box(main,12,94,800,600,600);
    const target=make("excerpt",main);box(target,20,900,600,50);
    revealResearchElement(target);
    expect(frame.scrollTop).toBe(116);expect([host.scrollTop,shell.scrollTop,main.scrollTop]).toEqual([0,0,0]);
  });
  it("desktop without a usable local owner refuses moving the shell",()=>{
    const {shell,frame,host,main}=inline();main.style.overflowY="visible";main.style.overflowX="visible";
    const target=make("excerpt",main);box(target,320,900,100,30);
    revealResearchElement(target);
    expect([frame.scrollTop,host.scrollTop,shell.scrollTop]).toEqual([0,0,0]);
  });
  it("hidden, inert and disconnected material cannot move focus or any pane",()=>{
    const {shell,frame,main}=inline();
    const target=make("excerpt",main);target.tabIndex=-1;box(target,320,900,100,30);
    const opener=document.createElement("button");document.body.append(opener);opener.focus();
    target.hidden=true;focusResearchTarget(target);target.hidden=false;main.setAttribute("inert","");focusResearchTarget(target);main.removeAttribute("inert");target.remove();focusResearchTarget(target);
    expect(document.activeElement).toBe(opener);expect([frame.scrollTop,main.scrollTop,shell.scrollTop]).toEqual([0,0,0]);
  });
});

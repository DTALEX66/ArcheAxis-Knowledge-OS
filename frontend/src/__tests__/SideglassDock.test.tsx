import { RailBranch, SecondaryRail } from "../design-system/shell";
import {useRef,useState} from "react";
import {afterEach,beforeEach,describe,expect,it} from "vitest";
import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {useSideglassDock} from "../design-system/useSideglassDock";
import {readSideglassLayout,persistSideglassLayout,SIDEGLASS_LAYOUT_KEY,type SideglassLayoutPreference} from "../design-system/sideglassLayoutPreference";
import {coverImageRect,usesApprovedSideglass} from "../design-system/OpticalLayer";
import {DEFAULT_PALETTES} from "../design-system/appearance";
import {baseFinish} from "../design-system/material";

function Fixture({mode="peek",frameWidth=1200,branches=false}:{mode?:SideglassLayoutPreference;frameWidth?:number;branches?:boolean}={}){
  const dock=useSideglassDock(mode);
  const [entry,setEntry]=useState("固定 V1 · 字幕 2");
  const input=useRef<HTMLInputElement>(null);
  return <div ref={dock.bind}>
    <button className="fusion-brand">工作台</button>
    <button ref={dock.trigger} hidden={!dock.available} aria-expanded={dock.open} aria-controls={dock.controls} onClick={dock.toggle}>停靠导航</button>
    <main className="app-center" ref={element=>{if(element)Object.defineProperty(element,"clientWidth",{configurable:true,value:1250});}}>
      <div className="space-view" data-sideglass-active-view="true">
        <div className="aaos-page-shell" ref={el=>{if(el)Object.defineProperty(el,"clientWidth",{configurable:true,value:frameWidth});}}>
          <div className="aaos-page-rail" ref={el=>{if(el)Object.defineProperty(el,"getBoundingClientRect",{configurable:true,value:()=>({width:251})});}}>{branches ? <SecondaryRail title="资料库">
            <button>父级工具</button>
            <RailBranch label="资料与知识" current>
              <button onClick={()=>setEntry("固定 V2 · 字幕 4")}>打开文档</button>
            </RailBranch>
          </SecondaryRail> : <nav className="aaos-secondary-rail"><button onClick={()=>setEntry("固定 V2 · 字幕 4")}>另一资料</button></nav>}</div>
          <section className="aaos-page-content"><label>读位<input ref={input} value={entry} onChange={e=>setEntry(e.target.value)}/></label><button>阅读原文</button></section>
        </div>
      </div>
      <div className="space-view" data-sideglass-active-view="false"><div className="aaos-page-shell"><nav className="aaos-secondary-rail"><button>其他保留面板</button></nav></div></div>
    </main>
  </div>;
}
describe("owner-approved Sideglass presentation",()=>{
  let original:number;
  beforeEach(()=>{original=window.innerWidth;Object.defineProperty(window,"innerWidth",{configurable:true,value:1536});});
  afterEach(()=>{Object.defineProperty(window,"innerWidth",{configurable:true,value:original});});
  it("uses one viewport cover crop without stretching or replacing custom backgrounds",()=>{
    expect(coverImageRect(1536,840,1672,941)).toEqual({x:0,y:(840-941*1536/1672)/2,width:1536,height:941*1536/1672});
    expect(usesApprovedSideglass(DEFAULT_PALETTES.white,false)).toBe(false);
    expect(DEFAULT_PALETTES.white.finish).toMatchObject({kind:"video",builtinWallpaper:"silver"});
    expect(DEFAULT_PALETTES.black.finish).toMatchObject({kind:"video",builtinWallpaper:"silver"});
    expect(usesApprovedSideglass({...DEFAULT_PALETTES.white,finish:baseFinish},false)).toBe(true); // legacy recognition only; no old media import
    expect(usesApprovedSideglass({...DEFAULT_PALETTES.white,finish:baseFinish,canvas:"#eeeeee"},false)).toBe(false);
    expect(usesApprovedSideglass({...DEFAULT_PALETTES.white,finish:{...baseFinish,kind:"solid"}},false)).toBe(false);
  });
  it("dismisses on outside input, Escape and navigation, preserving keyboard access",async()=>{
    render(<Fixture/>);
    const control=await screen.findByRole("button",{name:"停靠导航"});
    const input=screen.getByLabelText("读位");
    fireEvent.click(control);
    fireEvent.keyDown(control,{key:"Tab"});
    const item=screen.getByRole("button",{name:"另一资料"});
    expect(item).toHaveFocus();
    fireEvent.pointerDown(input);
    expect(control).toHaveAttribute("aria-expanded","false");
    fireEvent.click(control);fireEvent.keyDown(control,{key:"Escape"});
    expect(control).toHaveFocus();expect(control).toHaveAttribute("aria-expanded","false");
    fireEvent.click(control);fireEvent.click(item);
    expect(input).toHaveValue("固定 V2 · 字幕 4");
    expect(control).toHaveAttribute("aria-expanded","false");
  });
  it("resets only the selected local panel and never scrolls on overlay dismissal",async()=>{
    const {container}=render(<Fixture/>);
    const trigger=await screen.findByRole("button",{name:"停靠导航"});
    const frame=container.querySelector<HTMLElement>(".aaos-page-shell")!;
    const host=container.querySelector<HTMLElement>(".space-view")!;
    const button=frame.querySelector("button")!;
    frame.classList.add("stitch-settings-layout");
    host.classList.add("dock-business-host");
    host.scrollTop=360;
    fireEvent.click(trigger);
    fireEvent.keyDown(trigger,{key:"Escape"});
    expect(host.scrollTop).toBe(360);
    fireEvent.click(trigger);
    act(()=>button.setAttribute("aria-selected","true"));
    await waitFor(()=>expect(host.scrollTop).toBe(0));
    host.scrollTop=130;
    fireEvent.click(trigger);
    expect(host.scrollTop).toBe(130);
  });
  it("contains Tab within the SUP-046 overlay and restores covered input after Escape",async()=>{
    render(<Fixture/>);const trigger=await screen.findByRole("button",{name:"停靠导航"});
    fireEvent.click(trigger);const item=screen.getByRole("button",{name:"另一资料"});
    trigger.focus();fireEvent.keyDown(trigger,{key:"Tab"});expect(item).toHaveFocus();
    fireEvent.keyDown(item,{key:"Tab"});expect(trigger).toHaveFocus();
    fireEvent.keyDown(trigger,{key:"Tab",shiftKey:true});expect(item).toHaveFocus();
    fireEvent.keyDown(item,{key:"Tab",shiftKey:true});expect(trigger).toHaveFocus();
    fireEvent.keyDown(trigger,{key:"Escape"});expect(trigger).toHaveAttribute("aria-expanded","false");
    const reading=screen.getByLabelText("读位");reading.focus();expect(reading).toHaveFocus();expect(reading).toHaveValue("固定 V1 · 字幕 2");
  });
  it("parks the actual navigation without replacing the editor or its pinned read position",async()=>{
    const {container}=render(<Fixture/>);const control=await screen.findByRole("button",{name:"停靠导航"});
    expect(control).toHaveAttribute("aria-expanded","false");
    fireEvent.click(control);
    const input=screen.getByLabelText("读位");const old=container.querySelector(".aaos-page-shell");
    const rail=container.querySelector(".aaos-page-rail")!;
    const nav=screen.getByRole("button",{name:"另一资料"});
    fireEvent.change(input,{target:{value:"固定 V1 · 字幕 2 / 未保存"}});
    fireEvent.click(control);
    expect(control).toHaveAttribute("aria-expanded","false");
    expect(rail).toHaveAttribute("inert");expect(rail).toHaveAttribute("aria-hidden","true");
    expect(screen.getByRole("button",{name:"其他保留面板"}).closest("nav")).not.toHaveAttribute("inert");
    expect(old).toHaveAttribute("data-sideglass-dock-frame","closed");
    expect(screen.getByLabelText("读位")).toBe(input);
    expect(input).toHaveValue("固定 V1 · 字幕 2 / 未保存");
    fireEvent.click(control);
    expect(control).toHaveAttribute("aria-expanded","true");expect(rail).not.toHaveAttribute("inert");
    expect(container.querySelector(".aaos-page-rail button")).toBe(nav);
    act(()=>nav.focus());fireEvent.keyDown(nav,{key:"Escape"});
    expect(control).toHaveFocus();expect(control).toHaveAttribute("aria-expanded","false");
  });
  it("restores an actual parked rail when an ancestor becomes inaccessible and reclaims it when visible",async()=>{
    const {container}=render(<Fixture/>);const control=await screen.findByRole("button",{name:"停靠导航"});
    expect(control).toHaveAttribute("aria-expanded","false");
    fireEvent.click(control);
    const view=container.querySelector(".space-view")!,rail=container.querySelector(".aaos-page-rail")!;
    fireEvent.click(control);expect(rail).toHaveAttribute("inert");
    act(()=>view.setAttribute("aria-hidden","true"));
    await waitFor(()=>expect(rail).not.toHaveAttribute("inert"));
    expect(control).toHaveAttribute("hidden");
    act(()=>view.removeAttribute("aria-hidden"));
    await waitFor(()=>expect(rail).toHaveAttribute("inert"));
    expect(control).not.toHaveAttribute("hidden");
  });
  it("keeps a parked editor and its pin unchanged when a portal hides the outer app",async()=>{
    const {container}=render(<Fixture/>);const control=await screen.findByRole("button",{name:"停靠导航"});
    expect(control).toHaveAttribute("aria-expanded","false");
    fireEvent.click(control);
    const root=container.firstElementChild!, center=container.querySelector(".app-center")!, rail=container.querySelector(".aaos-page-rail")!, frame=container.querySelector(".aaos-page-shell")!;
    const reading=screen.getByLabelText("读位");
    fireEvent.change(reading,{target:{value:"固定 V1 · 字幕 2 / 未保存"}});
    fireEvent.click(control);expect(rail).toHaveAttribute("inert");
    act(()=>root.setAttribute("aria-hidden","true"));
    // The observer and resize tick may both run while the dialog is open.
    act(()=>window.dispatchEvent(new Event("resize")));
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,55));});
    expect(frame).toHaveAttribute("data-sideglass-dock-frame","closed");
    expect(rail).toHaveAttribute("inert");expect(reading).toHaveValue("固定 V1 · 字幕 2 / 未保存");
    act(()=>{root.removeAttribute("aria-hidden");center.setAttribute("aria-hidden","true");});
    act(()=>window.dispatchEvent(new Event("resize")));
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,55));});
    expect(frame).toHaveAttribute("data-sideglass-dock-frame","closed");expect(rail).toHaveAttribute("inert");
    act(()=>center.removeAttribute("aria-hidden"));
    await waitFor(()=>expect(frame).toHaveAttribute("data-sideglass-dock-frame","closed"));
    expect(control).toHaveAttribute("aria-expanded","false");
    expect(screen.getByLabelText("读位")).toBe(reading);
  });
  it("keeps navigation available in a narrow split and releases ownership in the compact shell",async()=>{
    const {container}=render(<Fixture/>);const control=await screen.findByRole("button",{name:"停靠导航"});
    expect(control).toHaveAttribute("aria-expanded","false");
    fireEvent.click(control);
    fireEvent.click(control);
    expect(container.querySelector(".aaos-page-rail")).toHaveAttribute("inert");
    act(()=>{Object.defineProperty(container.querySelector(".aaos-page-shell")!,"clientWidth",{configurable:true,value:920});window.dispatchEvent(new Event("resize"));});
    await waitFor(()=>expect(container.querySelector(".aaos-page-shell")).toHaveAttribute("data-sideglass-dock-frame","closed"));
    fireEvent.click(control);
    expect(screen.getByRole("button",{name:"另一资料"})).toBeVisible();
    fireEvent.click(control);
    act(()=>{Object.defineProperty(window,"innerWidth",{configurable:true,value:720});window.dispatchEvent(new Event("resize"));});
    await waitFor(()=>expect(container.querySelector(".aaos-page-rail")).not.toHaveAttribute("inert"));
    expect(container.querySelector(".aaos-page-shell")).not.toHaveAttribute("data-sideglass-dock-frame");
  });

  it("notifies only actual geometry changes during rapid reversals without replacing the editor",async()=>{
    const {container}=render(<Fixture/>);
    const control=await screen.findByRole("button",{name:"停靠导航"});
    expect(control).toHaveAttribute("aria-expanded","false");
    fireEvent.click(control);
    const frame=container.querySelector<HTMLElement>('.space-view[data-sideglass-active-view="true"] .aaos-page-shell')!;
    const rail=frame.querySelector(".aaos-page-rail")!,reading=screen.getByLabelText("读位");
    const states:string[]=[];
    frame.addEventListener("aaos-sideglass-dock-geometry",()=>states.push(frame.dataset.sideglassDockFrame??"released"));
    fireEvent.change(reading,{target:{value:"固定 V1 · 未保存读位"}});
    fireEvent.click(control);expect(rail).toHaveAttribute("inert");
    fireEvent.click(control);expect(rail).not.toHaveAttribute("inert");
    fireEvent.click(control);expect(rail).toHaveAttribute("inert");
    expect(states).toEqual(["closed","open","closed"]);
    act(()=>window.dispatchEvent(new Event("resize")));
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,55));});
    expect(states).toEqual(["closed","open","closed"]);
    expect(screen.getByLabelText("读位")).toBe(reading);
    expect(reading).toHaveValue("固定 V1 · 未保存读位");
  });
});

describe("overlay-only navigation, including a retained legacy preference",()=>{
  it("uses an independent read-backed preference and rejects unavailable/invalid storage",()=>{
    const map=new Map<string,string>([["aaos.ui.surface.v1","untouched"]]);
    const storage={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);}};
    expect(readSideglassLayout(storage)).toBe("peek");
    expect(persistSideglassLayout("fixed",storage)).toBe(true);expect(readSideglassLayout(storage)).toBe("fixed");
    expect(map.get("aaos.ui.surface.v1")).toBe("untouched");
    map.set(SIDEGLASS_LAYOUT_KEY,"unknown");expect(readSideglassLayout(storage)).toBe("peek");
    expect(persistSideglassLayout("fixed",{getItem:()=>null,setItem:()=>{}})).toBe(false);
    expect(persistSideglassLayout("peek",{getItem:()=>{throw Error();},setItem:()=>{throw Error();}})).toBe(false);
  });
  it.each(["peek","fixed"] as const)("retains reader state while moving between levels in %s mode", async mode=>{
    const {container}=render(<Fixture mode={mode} frameWidth={1920} branches/>);
    const trigger=await screen.findByRole("button",{name:"停靠导航"});
    const input=screen.getByLabelText("读位");
    const content=input.parentElement!.parentElement;
    const frame=container.querySelector<HTMLElement>(".aaos-page-shell")!;
    fireEvent.click(trigger);
    expect(frame).toHaveAttribute("data-sideglass-dock-mode","overlay");
    const branch=screen.getByRole("button",{name:"资料与知识"});
    fireEvent.click(branch);
    expect(trigger).toHaveAttribute("aria-expanded","true");
    expect(screen.queryByRole("button",{name:"父级工具"})).toBeNull();
    const back=screen.getByRole("button",{name:/返回上一级/});
    expect(back).toHaveFocus();
    expect(container.querySelectorAll("nav.aaos-secondary-rail .aaos-rail-detail")).toHaveLength(1);
    fireEvent.keyDown(back,{key:"Escape",isComposing:true});
    expect(back).toHaveFocus();
    fireEvent.keyDown(back,{key:"Escape"});
    expect(branch).toHaveFocus();
    expect(trigger).toHaveAttribute("aria-expanded","true");
    fireEvent.click(branch);
    fireEvent.click(screen.getByRole("button",{name:"打开文档"}));
    expect(input).toHaveValue("固定 V2 · 字幕 4");
    expect(screen.getByLabelText("读位").parentElement!.parentElement).toBe(content);
    expect(trigger).toHaveAttribute("aria-expanded",String(mode==="fixed"));
    if(mode==="fixed")fireEvent.pointerDown(input);
    expect(trigger).toHaveAttribute("aria-expanded","false");
    await waitFor(()=>expect(container.querySelector("[data-rail-back]")).toBeNull());
    fireEvent.click(trigger);
    expect(screen.getByRole("button",{name:"父级工具"})).toBeVisible();
  });
  it("closes a retained overlay on outside interaction, wraps Tab, and keeps an acted-on control if requested",async()=>{
    const {container}=render(<Fixture mode="fixed" frameWidth={1920}/>);
    const trigger=await screen.findByRole("button",{name:"停靠导航"});
    const frame=container.querySelector<HTMLElement>(".aaos-page-shell")!;
    expect(frame).toHaveAttribute("data-sideglass-dock-mode","overlay");
    fireEvent.click(trigger);const input=screen.getByLabelText("读位");
    act(()=>input.focus());fireEvent.pointerDown(input);fireEvent.change(input,{target:{value:"固定位 · 未提交"}});
    expect(trigger).toHaveAttribute("aria-expanded","false");
    expect(input).toHaveValue("固定位 · 未提交");
    fireEvent.click(trigger);
    const nav=screen.getByRole("button",{name:"另一资料"});nav.focus();
    expect(fireEvent.keyDown(nav,{key:"Tab"})).toBe(false);
    expect(trigger).toHaveFocus();
    fireEvent.click(nav);expect(trigger).toHaveAttribute("aria-expanded","true");
    expect(input).toHaveValue("固定 V2 · 字幕 4");
    fireEvent.keyDown(nav,{key:"Escape"});expect(trigger).toHaveFocus();expect(trigger).toHaveAttribute("aria-expanded","false");
    expect(screen.getByLabelText("读位")).toBe(input);
  });
  it("keeps the overlay contract through resize and a preference change",async()=>{
    const {container,rerender}=render(<Fixture mode="fixed" frameWidth={1920}/>);
    const trigger=await screen.findByRole("button",{name:"停靠导航"});
    const frame=container.querySelector<HTMLElement>(".aaos-page-shell")!;
    fireEvent.click(trigger);expect(frame).toHaveAttribute("data-sideglass-dock-mode","overlay");
    rerender(<Fixture mode="peek" frameWidth={1280}/>);act(()=>window.dispatchEvent(new Event("resize")));
    await waitFor(()=>expect(frame).toHaveAttribute("data-sideglass-dock-mode","overlay"));
    const input=screen.getByLabelText("读位");fireEvent.pointerDown(input);expect(trigger).toHaveAttribute("aria-expanded","false");
    fireEvent.click(trigger);expect(trigger).toHaveAttribute("aria-expanded","true");
    fireEvent.click(screen.getByRole("button",{name:"另一资料"}));expect(trigger).toHaveAttribute("aria-expanded","false");
    expect(input).toHaveValue("固定 V2 · 字幕 4");
  });
});

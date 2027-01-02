// @vitest-environment jsdom
import React, { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FusionWorkspaceRail } from "../components/FusionWorkspaceRail";
import { baseFinish, defaultWallpaperFinish, restoreDefaultWallpaperFinish } from "../design-system/material";

/* This is a focused existing rail interaction test. The independent handoff
   dialog and optical paint are outside its execution scope. */
vi.mock("../components/AaosIcon",()=>({AaosIcon:()=> <i aria-hidden="true"/>}));
vi.mock("../components/ProjectHandoffReader",()=>({ProjectHandoffReader:()=> <section><button>协作</button></section>}));
vi.mock("../design-system/GlassSurface",()=>({GlassSurface:({children}:{children:React.ReactNode})=><div>{children}</div>}));
afterEach(cleanup);

describe("final rail footer and truthful directory viewport",()=>{
  const keys=["工作台","我的资源","资料库","学习库","研究库","AI库","协作"];
  function TestRail({initial=false,onPage=()=>true,onHelp=()=>{}}:{initial?:boolean;onPage?:(page:string,focus?:boolean)=>boolean;onHelp?:()=>void}){
    const [folded,setFolded]=useState(initial);
    return <FusionWorkspaceRail vertical collapsed={folded} pageId="02" onPage={onPage} onNavigation={()=>{}}
      contextSlot={<button>真实目录内容</button>}
      helpSlot={<button onClick={onHelp}>使用引导 F1</button>}
      utilitySlot={<button onClick={()=>setFolded(!folded)}>{folded?"展开主侧栏":"折叠主侧栏"}</button>}/>;
  }
  function footer(){return document.querySelector<HTMLElement>(".knowledge-rail-utilities")!}
  function names(){return Array.from(footer().querySelectorAll("button")).map(button=>button.getAttribute("aria-label")||button.textContent)}
  it("keeps exactly the existing destinations and expanded/collapsed DOM order with one settings action",()=>{
    const {rerender}=render(<TestRail/>);
    expect(Array.from(document.querySelectorAll(".knowledge-primary-list button")).map(b=>b.getAttribute("aria-label")||b.textContent)).toEqual(keys);
    expect(names()).toEqual(["全部页面，打开产品导航","使用引导 F1","设置","折叠主侧栏"]);
    const settings=within(footer()).getByRole("button",{name:"设置"});
    fireEvent.click(screen.getByRole("button",{name:"折叠主侧栏"}));
    expect(names()).toEqual(["全部页面，打开产品导航","使用引导 F1","展开主侧栏","设置"]);
    expect(within(footer()).getByRole("button",{name:"设置"})).toBe(settings);
    fireEvent.click(screen.getByRole("button",{name:"展开主侧栏"}));
    expect(names()).toEqual(["全部页面，打开产品导航","使用引导 F1","设置","折叠主侧栏"]);
    rerender(<TestRail/>);
    expect(within(footer()).getAllByRole("button",{name:"设置"})).toHaveLength(1);
  });
  it.each([false,true])("keyboard Tab follows visual footer order when folded=%s",async initial=>{
    const onPage=vi.fn(()=>true), help=vi.fn(), user=userEvent.setup();
    render(<TestRail initial={initial} onPage={onPage} onHelp={help}/>);
    within(footer()).getByRole("button",{name:"全部页面，打开产品导航"}).focus();
    await user.tab();expect(document.activeElement).toBe(screen.getByRole("button",{name:"使用引导 F1"}));
    await user.keyboard("{Enter}");expect(help).toHaveBeenCalledTimes(1);
    await user.tab();
    if(initial){expect(document.activeElement).toBe(screen.getByRole("button",{name:"展开主侧栏"}));await user.tab();}
    expect(document.activeElement).toBe(screen.getByRole("button",{name:"设置"}));
    await user.keyboard("{Enter}");expect(onPage).toHaveBeenCalledWith("19");
  });
  it("announces neither scroll edge without real overflow and derives each cue from the same viewport",()=>{
    render(<TestRail/>);
    const viewport=document.querySelector<HTMLElement>(".knowledge-directory-viewport")!;
    const above=document.querySelector<HTMLSpanElement>("[data-edge=above]")!;
    const below=document.querySelector<HTMLSpanElement>("[data-edge=below]")!;
    expect(above.hidden).toBe(true);expect(below.hidden).toBe(true);
    let scrollTop=0;
    Object.defineProperties(viewport,{clientHeight:{configurable:true,value:100},scrollHeight:{configurable:true,value:180},scrollTop:{configurable:true,get:()=>scrollTop}});
    fireEvent.scroll(viewport);expect(above.hidden).toBe(true);expect(below.hidden).toBe(false);
    scrollTop=40;fireEvent.scroll(viewport);expect(above.hidden).toBe(false);expect(below.hidden).toBe(false);
    scrollTop=80;fireEvent.scroll(viewport);expect(above.hidden).toBe(false);expect(below.hidden).toBe(true);
    fireEvent.click(screen.getByRole("button",{name:"折叠主侧栏"}));
    expect(above.hidden).toBe(true);expect(below.hidden).toBe(true);
  });
  it("does not change the legacy material schema or overwrite a user's intentional material values",()=>{
    expect(baseFinish).toMatchObject({transparency:42,blur:2,veil:75});
    expect(defaultWallpaperFinish).toMatchObject({kind:"video",builtinWallpaper:"silver",transparency:49,blur:3,veil:27});
    const custom={...defaultWallpaperFinish,transparency:36,blur:7,refraction:25,veil:41};
    expect(restoreDefaultWallpaperFinish(custom)).toMatchObject({transparency:36,blur:7,refraction:25,veil:41});
  });
});

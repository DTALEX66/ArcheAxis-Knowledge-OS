import { act,renderHook } from "@testing-library/react";
import { afterEach,describe,expect,it,vi } from "vitest";
import { referenceWorkspaceLayout,useReferenceWorkspaceLayout } from "../design-system/useReferenceWorkspaceLayout";

describe("reference workspace geometry budget",()=>{
  it.each([
    [1280,1280,"overlay"],[1536,1536,"overlay"],[1920,1920,"split"],
    [1280,1920,"overlay"],[1100,1920,"stacked"],[1080,1080,"stacked"],
    [0,1920,"stacked"],[1640,1640,"overlay"],
  ] as const)("desk %i and viewport %i => %s",(desk,viewport,expected)=>{
    expect(referenceWorkspaceLayout(desk,viewport)).toBe(expected);
  });
  it("keeps the same measured desk while crossing the real overlay/split budget",()=>{
    let observer:ResizeObserverCallback|undefined;
    const disconnect=vi.fn(),observe=vi.fn();
    vi.stubGlobal("ResizeObserver",class {
      constructor(action:ResizeObserverCallback){observer=action;}
      observe=observe;disconnect=disconnect;unobserve=vi.fn();
    });
    const previous=Object.getOwnPropertyDescriptor(window,"innerWidth");
    const desk=document.createElement("div");document.body.append(desk);
    let width=1280;
    Object.defineProperty(desk,"clientWidth",{get:()=>width,configurable:true});
    Object.defineProperty(window,"innerWidth",{value:1280,writable:true,configurable:true});
    try{
      const {result,unmount}=renderHook(()=>useReferenceWorkspaceLayout());
      act(()=>result.current.bindDesk(desk));
      expect(result.current.layout).toBe("overlay");
      expect(observe).toHaveBeenCalledTimes(1);expect(observe).toHaveBeenCalledWith(desk);
      const identity=result.current.bindDesk;
      act(()=>{width=1920;window.innerWidth=1920;observer?.([],{} as ResizeObserver);});
      expect(result.current.layout).toBe("split");expect(result.current.bindDesk).toBe(identity);
      act(()=>{width=1280;observer?.([],{} as ResizeObserver);});
      expect(result.current.layout).toBe("overlay");expect(observe).toHaveBeenCalledTimes(1);
      act(()=>{width=1000;observer?.([],{} as ResizeObserver);});
      expect(result.current.layout).toBe("stacked");
      unmount();expect(disconnect).toHaveBeenCalledOnce();
    }finally{
      desk.remove();if(previous)Object.defineProperty(window,"innerWidth",previous);vi.unstubAllGlobals();
    }
  });
  afterEach(()=>vi.unstubAllGlobals());
});

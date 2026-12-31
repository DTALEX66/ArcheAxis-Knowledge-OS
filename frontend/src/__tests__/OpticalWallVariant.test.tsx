import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OpticalProvider, OpticalWall } from "../design-system/OpticalLayer";
import { DEFAULT_PALETTES } from "../design-system/appearance";

// This is a synthetic media/2D implementation on jsdom, not native codec,
// GPU, timing or pixel qualification. The React provider/consumer are real.
vi.mock("../design-system/wallReadability", () => ({
  mountWallpaperReadability: () => ({refresh(){},dispose(){}}),
}));
vi.mock("../design-system/materialReadability", () => ({
  mountMaterialReadability: () => ({refresh(){},dispose(){}}),
}));

function viewport(w:number,h:number) {
  vi.stubGlobal("innerWidth",w);
  vi.stubGlobal("innerHeight",h);
}
const ownVisibility=Object.getOwnPropertyDescriptor(document,"visibilityState");
const ownCores=Object.getOwnPropertyDescriptor(navigator,"hardwareConcurrency");
afterEach(()=>{
  cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();
  if(ownVisibility)Object.defineProperty(document,"visibilityState",ownVisibility);
  else Reflect.deleteProperty(document,"visibilityState");
  if(ownCores)Object.defineProperty(navigator,"hardwareConcurrency",ownCores);
  else Reflect.deleteProperty(navigator,"hardwareConcurrency");
});
describe("built-in dynamic wallpaper DOM ownership across real React effects",()=>{
  it("keeps one mounted canvas and draws simulated video across 1280→1920→1280",async()=>{
    viewport(1280,800);
    vi.stubGlobal("devicePixelRatio",1.25);
    Object.defineProperty(document,"visibilityState",{configurable:true,value:"visible"});
    Object.defineProperty(navigator,"hardwareConcurrency",{configurable:true,value:8});
    vi.stubGlobal("matchMedia",()=>({matches:false,addEventListener(){},removeEventListener(){}}));
    const pending = new Map<number,FrameRequestCallback>();
    let raf=0, now=1000;
    vi.stubGlobal("requestAnimationFrame",(callback:FrameRequestCallback)=>{pending.set(++raf,callback);return raf;});
    vi.stubGlobal("cancelAnimationFrame",(id:number)=>{pending.delete(id);});
    const drawImage=vi.fn();
    const contexts=new WeakMap<HTMLCanvasElement,object>();
    vi.spyOn(HTMLCanvasElement.prototype,"getContext").mockImplementation(function(this:HTMLCanvasElement) {
      if(!contexts.has(this))contexts.set(this,{fillRect:vi.fn(),drawImage});
      return contexts.get(this) as unknown as CanvasRenderingContext2D;
    } as typeof HTMLCanvasElement.prototype.getContext);
    vi.spyOn(HTMLMediaElement.prototype,"play").mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype,"pause").mockImplementation(()=>{});
    vi.spyOn(HTMLMediaElement.prototype,"load").mockImplementation(()=>{});
    const videos:HTMLVideoElement[]=[];
    const originalCreate=document.createElement.bind(document);
    vi.spyOn(document,"createElement").mockImplementation(((tag:string,...args:unknown[])=>{
      const e=originalCreate(tag,args[0] as ElementCreationOptions);
      if(tag==="video")videos.push(e as HTMLVideoElement);
      return e;
    }) as typeof document.createElement);
    const paintFrame=async()=>{
      await act(async()=>{
        now+=100;
        const frames=[...pending];pending.clear();
        for(const [,callback] of frames)callback(now);
      });
    };
    const initializeVideo=async(w:number,h:number)=>{
      const v=videos[videos.length-1];expect(v).toBeDefined();
      Object.defineProperties(v,{
        videoWidth:{value:w,configurable:true},videoHeight:{value:h,configurable:true},
        duration:{value:24,configurable:true},readyState:{value:2,configurable:true},
      });
      await act(async()=>{v.dispatchEvent(new Event("loadeddata"));await Promise.resolve();});
      expect(document.documentElement.dataset.wallpaperVideoState).toBe("playing");
      const before=drawImage.mock.calls.length;
      await paintFrame();
      expect(drawImage.mock.calls.length).toBeGreaterThan(before);
      expect(drawImage.mock.calls.at(-1)?.[0]).toBe(v);
    };
    const mounted=render(<OpticalProvider theme="white" palette={DEFAULT_PALETTES.white}><OpticalWall/></OpticalProvider>);
    const canvas=mounted.container.querySelector(".optical-wall > canvas") as HTMLCanvasElement;
    expect(canvas).toBeTruthy();
    expect([canvas.width,canvas.height]).toEqual([1600,1000]);
    await initializeVideo(1280,800);
    const validate=(w:number,h:number)=>{
      expect(mounted.container.querySelectorAll(".optical-wall > canvas")).toHaveLength(1);
      expect(mounted.container.querySelector(".optical-wall > canvas")).toBe(canvas);
      expect(canvas.isConnected).toBe(true);
      expect([canvas.width,canvas.height]).toEqual([w,h]);
    };
    validate(1600,1000);
    await act(async()=>{viewport(1920,1080);window.dispatchEvent(new Event("resize"));});
    validate(1920,1080);
    await initializeVideo(1920,1080);
    validate(1920,1080);
    await act(async()=>{viewport(1280,800);window.dispatchEvent(new Event("resize"));});
    validate(1600,1000);
    await initializeVideo(1280,800);
    validate(1600,1000);
    expect(videos).toHaveLength(3);
    mounted.unmount();expect(canvas.isConnected).toBe(false);
  });
});

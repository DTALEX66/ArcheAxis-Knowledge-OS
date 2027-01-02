// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpticalProvider } from "../design-system/OpticalLayer";
import { DEFAULT_PALETTES, type Palette } from "../design-system/appearance";
import { baseFinish } from "../design-system/material";

const media=vi.hoisted(()=>({get:vi.fn(),type:vi.fn(),revoke:vi.fn(),create:vi.fn()}));
vi.mock("../design-system/wallpaperAssets",()=>({getWallpaperVideo:media.get,wallpaperVideoType:media.type,revokeWallpaperVideoUrl:media.revoke}));
// Test the real provider lifecycle; no real pixels, IndexedDB, decoder or media asset.
vi.mock("../design-system/wallReadability",()=>({mountWallpaperReadability:()=>({refresh:()=>{},dispose:()=>{}})}));
vi.mock("../design-system/materialReadability",()=>({mountMaterialReadability:()=>({refresh:()=>{},dispose:()=>{}})}));
let reduced=false,hidden=false;
let listeners:Set<()=>void>;
const blob=()=>new Blob(["fixture-only"],{type:"video/mp4"});
function palette(videoPaused=false,motion=45):Palette {
  return {...DEFAULT_PALETTES.white,finish:{...baseFinish,kind:"video",videoId:"a".repeat(32),
    videoPoster:"data:image/jpeg;base64,/9j/AA==",videoPaused,motion}};
}
function changeVisibility(value:boolean){
  hidden=value;
  document.dispatchEvent(new Event("visibilitychange"));
}
function changeReduced(value:boolean){
  reduced=value;
  for(const callback of [...listeners])callback();
}
beforeEach(()=>{
  reduced=false;hidden=false;listeners=new Set();
  media.get.mockReset().mockImplementation(async()=>blob());
  media.type.mockReset().mockResolvedValue("video/mp4");
  media.revoke.mockReset();media.create.mockReset().mockReturnValue("blob:test-wallpaper");
  vi.stubGlobal("ResizeObserver",class {observe(){} disconnect(){}});
  vi.stubGlobal("matchMedia",vi.fn(()=>({get matches(){return reduced;},addEventListener:(_type:string,callback:()=>void)=>listeners.add(callback),
    removeEventListener:(_type:string,callback:()=>void)=>listeners.delete(callback)})));
  vi.spyOn(document,"visibilityState","get").mockImplementation(()=>hidden?"hidden":"visible");
  vi.spyOn(navigator,"hardwareConcurrency","get").mockReturnValue(8);
  vi.spyOn(HTMLCanvasElement.prototype,"getContext").mockReturnValue(null);
  vi.spyOn(HTMLMediaElement.prototype,"pause").mockImplementation(()=>{});
  vi.spyOn(HTMLMediaElement.prototype,"load").mockImplementation(()=>{});
  // jsdom has no object URL implementation.
  vi.stubGlobal("URL",class extends URL {static createObjectURL=media.create;});
});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();});
function mount(value=palette()){
  return render(<OpticalProvider theme="white" palette={value}><div>fixture</div></OpticalProvider>);
}

describe("custom dynamic wallpaper acquisition matches existing playback policy",()=>{
  it.each(["paused","reduced","hidden","motion-off"] as const)("does not read/decode video when %s; keeps poster fallback",async(reason)=>{
    if(reason==="reduced")reduced=true;
    if(reason==="hidden")hidden=true;
    mount(palette(reason==="paused",reason==="motion-off"?0:45));
    await act(async()=>{await Promise.resolve();});
    expect(media.get).not.toHaveBeenCalled();
    expect(media.create).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.wallpaperVideoState).toBe("paused");
  });
  it("resumes one deferred acquisition when the motion preference permits it",async()=>{
    reduced=true; mount();
    expect(media.get).not.toHaveBeenCalled();
    act(()=>changeReduced(false));
    await waitFor(()=>expect(media.create).toHaveBeenCalledOnce());
    expect(media.get).toHaveBeenCalledOnce();
    expect(media.type).toHaveBeenCalledOnce();
  });
  it("drops a pending blob without object URL/decoder allocation after visibility is lost, and resumes explicitly",async()=>{
    let complete!:(value:Blob)=>void;
    media.get.mockImplementationOnce(()=>new Promise<Blob>(resolve=>{complete=resolve;}));
    mount();
    expect(media.get).toHaveBeenCalledOnce();
    act(()=>changeVisibility(true));
    await act(async()=>{complete(blob());await Promise.resolve();});
    expect(media.create).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.wallpaperVideoState).toBe("paused");
    act(()=>changeVisibility(false));
    await waitFor(()=>expect(media.create).toHaveBeenCalledOnce());
    expect(media.get).toHaveBeenCalledTimes(2);
  });
  it("does not allocate a decoder after a pending file type check loses motion permission",async()=>{
    let complete!:(value:string)=>void;
    media.type.mockImplementationOnce(()=>new Promise<string>(resolve=>{complete=resolve;}));
    mount();
    await waitFor(()=>expect(media.type).toHaveBeenCalledOnce());
    act(()=>changeReduced(true));
    await act(async()=>{complete("video/mp4");await Promise.resolve();});
    expect(media.create).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.wallpaperVideoState).toBe("paused");
  });
  it("retains normal playable custom acquisition and releases the same URL on unmount",async()=>{
    const view=mount();
    await waitFor(()=>expect(media.create).toHaveBeenCalledOnce());
    expect(media.get).toHaveBeenCalledOnce();expect(media.type).toHaveBeenCalledOnce();
    view.unmount();
    expect(media.revoke).toHaveBeenCalledWith("blob:test-wallpaper");
  });
  it("keeps missing actual media fallback errors truthful when playback is permitted",async()=>{
    media.get.mockResolvedValueOnce(undefined);
    mount();
    await waitFor(()=>expect(document.documentElement.dataset.wallpaperVideoState).toBe("fallback"));
    expect(media.create).not.toHaveBeenCalled();
  });
});

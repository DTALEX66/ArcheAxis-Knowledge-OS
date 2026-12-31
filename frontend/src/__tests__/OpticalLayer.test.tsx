import {afterEach,expect,it} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {displacementMap} from '../design-system/liquidGeometry';
import {baseFinish,defaultWallpaperFinish,validFinish,localBackground} from '../design-system/material';
import {DEFAULT_PALETTES,encodePalette,parsePalette,readPalettes} from '../design-system/appearance';
import {ThemeProvider} from '../design-system/ThemeProvider';
import {AppearanceEditor} from '../components/AppearanceEditor';

import {isSideglassPane,opticalFallbackMode,opticalContextLostHandler} from "../design-system/OpticalLayer";

it.each(["recent","plan"])("keeps the detached %s pane center clear before dock attachment",kind=>{
 const pane=document.createElement("section");
 pane.dataset.workbenchPane=kind;
 expect(pane.closest("[data-sideglass-authority]")).toBeNull();
 expect(isSideglassPane(pane,"pane")).toBe(true);
 expect(isSideglassPane(pane,"hero")).toBe(false);
 delete pane.dataset.workbenchPane;
 expect(isSideglassPane(pane,"pane")).toBe(false);
});
it("uses the same edge-only renderer for explicit detached business peers",()=>{
 const peer=document.createElement("section");
 peer.dataset.businessGlassFrame="peer";
 expect(peer.closest("[data-sideglass-authority]")).toBeNull();
 expect(isSideglassPane(peer,"pane")).toBe(true);
 expect(isSideglassPane(peer,"sidebar")).toBe(false);
 peer.dataset.businessGlassFrame="contained";
 expect(isSideglassPane(peer,"pane")).toBe(false);
});
it("keeps the resume strip transparent even when it mounts outside the dock",()=>{
 const strip=document.createElement("section");
 strip.className="orbit-next";
 expect(isSideglassPane(strip,"hero")).toBe(true);
 expect(isSideglassPane(strip,"sidebar")).toBe(false);
});
afterEach(()=>{cleanup(); localStorage.clear();});
it('warps the rim inward on both axes, leaves the center neutral',()=>{
 const {pixels,width}=displacementMap(120,40,20,'pill');
 const at=(x:number,y:number,k:number)=>pixels[(y*width+x)*4+k];
 expect(at(60,20,0)).toBe(128);expect(at(60,20,1)).toBe(128);
 expect(at(60,0,1)).toBeGreaterThan(200);expect(at(60,39,1)).toBeLessThan(50);
 expect(at(0,20,0)).toBeGreaterThan(200);expect(at(119,20,0)).toBeLessThan(50);
});
it('round trips v2 glass on both bases and rejects unknown fields, URLs and out-of-range parameters',()=>{
 for(const theme of ['white','black'] as const){
  const palette={...DEFAULT_PALETTES[theme],finish:baseFinish};
  expect(parsePalette(encodePalette(theme,palette),theme)).toEqual({...palette,finish:defaultWallpaperFinish});
  for(const patch of [{blur:13},{refraction:-2},{stop:'url(https://example.invalid)'},{unknown:true},{image:'file:///bad'},{kind:'image',image:'data:image/jpeg;base64,/9j/AAAA'}]){
   expect(parsePalette(JSON.stringify({version:2,theme,palette:{...palette,finish:{...baseFinish,...patch}}}),theme)).toBeNull();
  }
 }
});
it('never exports image bytes; ignores damaged image data',async()=>{
 const palette={...DEFAULT_PALETTES.white,finish:{...baseFinish,kind:'image' as const,image:'data:image/jpeg;base64,/9j/AAAA'}};
 expect(encodePalette('white',palette)).not.toContain('base64');
 expect(parsePalette(encodePalette('white',palette),'white')?.finish?.kind).toBe('solid');
 expect(validFinish({...palette.finish,image:'javascript:bad'},true)).toBe(false);
 await expect(localBackground(new File(['bad'],'bad.png'))).rejects.toThrow();
});
it('material changes remain a draft until saved, cancel and reset are separate',()=>{
 render(<ThemeProvider><AppearanceEditor/></ThemeProvider>);
 const press=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));
 press('编辑配色');press('玻璃');fireEvent.change(screen.getByLabelText('折射强度'),{target:{value:'38'}});press('取消');expect(readPalettes()).toEqual({});
 press('编辑配色');press('背景');press('渐变');press('玻璃');fireEvent.change(screen.getByLabelText('折射强度'),{target:{value:'38'}});press('保存配色');
 expect(readPalettes().white?.finish).toMatchObject({kind:'gradient',refraction:38});
 press('编辑配色');press('复位到默认');press('保存配色');expect(readPalettes()).toEqual({});
});

it("keeps detached Sideglass appearance panes and rails on the same edge-only optical path",()=>{
  const plane=document.createElement("section");plane.className="sideglass-appearance-pane";
  const rail=document.createElement("nav");rail.className="aaos-secondary-rail";
  expect(isSideglassPane(plane,"pane")).toBe(true);
  expect(isSideglassPane(rail,"sidebar")).toBe(true);
  expect(isSideglassPane(plane,"sidebar")).toBe(false);
  expect(isSideglassPane(rail,"pane")).toBe(false);
});

it("uses a restrained edge-only optical strip on the actual workbench search control",()=> {
 const parent=document.createElement("section");parent.className="sideglass-intent";
 const button=document.createElement("div");button.className="home-search-bar";parent.append(button);
 expect(isSideglassPane(button,"segments")).toBe(true);
 expect(isSideglassPane(button,"pane")).toBe(false);
 expect(isSideglassPane(document.createElement("div"),"segments")).toBe(false);
});

it("retains the same transparent CSS pane on optical resource bounds, but honors real solid accessibility",()=> {
 expect(opticalFallbackMode(true,false)).toBe("css");
 expect(opticalFallbackMode(true,true)).toBe("solid");
 expect(opticalFallbackMode(false,false)).toBe("solid");
});

it("binds and removes the real DOM canvas-loss event without treating the Event as solid preference",()=>{
 const canvas=document.createElement("canvas");let solidPreference=false;
 const modes:string[]=[];const lost=opticalContextLostHandler(solid=>modes.push(opticalFallbackMode(true,solid)),()=>solidPreference);
 canvas.addEventListener("contextlost",lost);canvas.dispatchEvent(new Event("contextlost"));
 expect(modes).toEqual(["css"]);solidPreference=true;canvas.dispatchEvent(new Event("contextlost"));
 expect(modes).toEqual(["css","solid"]);canvas.removeEventListener("contextlost",lost);canvas.dispatchEvent(new Event("contextlost"));
 expect(modes).toHaveLength(2);
});

it("keeps the actual body-portaled Radix floating surface on the shared edge-only path",()=>{
 const floating=document.createElement("section");floating.className="aaos-dialog-content";floating.dataset.glassSurface="floating";
 document.body.appendChild(floating);
 expect(isSideglassPane(floating,"floating")).toBe(true);
 expect(isSideglassPane(floating,"segments")).toBe(false);
 floating.remove();
});

it.each(["aaos-gc-selected-lens","aaos-gc-thumb","tide-lens aaos-nav-lens"])("keeps detached %s out of the legacy full-body SVG lens",className=>{
 const selection=document.createElement("span");
 selection.className=className;
 expect(selection.closest("[data-sideglass-authority]")).toBeNull();
 expect(isSideglassPane(selection,"selection")).toBe(true);
 expect(isSideglassPane(selection,"pane")).toBe(false);
 expect(isSideglassPane(document.createElement("input"),"selection")).toBe(false);
 expect(opticalFallbackMode(true,false)).toBe("css");
 expect(opticalFallbackMode(true,true)).toBe("solid");
});

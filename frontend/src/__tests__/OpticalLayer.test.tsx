import {afterEach,expect,it} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {displacementMap} from '../design-system/liquidGeometry';
import {baseFinish,validFinish,localBackground} from '../design-system/material';
import {DEFAULT_PALETTES,encodePalette,parsePalette,readPalettes} from '../design-system/appearance';
import {ThemeProvider} from '../design-system/ThemeProvider';
import {AppearanceEditor} from '../components/AppearanceEditor';

import {isSideglassPane} from "../design-system/OpticalLayer";

it.each(["recent","plan"])("keeps the detached %s pane center clear before dock attachment",kind=>{
 const pane=document.createElement("section");
 pane.dataset.workbenchPane=kind;
 expect(pane.closest("[data-sideglass-authority]")).toBeNull();
 expect(isSideglassPane(pane,"pane")).toBe(true);
 expect(isSideglassPane(pane,"hero")).toBe(false);
 delete pane.dataset.workbenchPane;
 expect(isSideglassPane(pane,"pane")).toBe(false);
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
  expect(parsePalette(encodePalette(theme,palette),theme)).toEqual(palette);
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

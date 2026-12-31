import { describe,expect,it } from 'vitest';
import { baseFinish,validFinish } from '../design-system/material';
import { DEFAULT_PALETTES,encodePalette,readAppearanceState,savePalettes,parsePalette } from '../design-system/appearance';
import { wallpaperVideoType } from '../design-system/wallpaperAssets';
const id='a'.repeat(32),poster='data:image/jpeg;base64,/9j/AAAA';
const finish={...baseFinish,kind:'video' as const,videoId:id,videoPoster:poster,videoPaused:false};
const memory=()=>{let raw:string|null=null;return {getItem:()=>raw,setItem:(_key:string,value:string)=>{raw=value;}}};
const sample=(bytes:number[])=>({size:bytes.length,slice:()=>({arrayBuffer:async()=>Uint8Array.from(bytes).buffer})}) as unknown as Blob;
describe('local dynamic background (metadata and signature only)',()=>{
 it('preserves metadata on restart, exports no media or identifiers, rejects remote and script fields',()=>{
  const storage=memory(),palette={...DEFAULT_PALETTES.white,finish};expect(savePalettes({white:palette},storage)).toBe(true);
  expect(readAppearanceState(storage).palettes.white).toEqual(palette);
  expect(validFinish(finish)).toBe(false);expect(validFinish(finish,true)).toBe(true);
  const portable=encodePalette('white',palette);expect(portable).not.toContain(id);expect(portable).not.toContain('data:image');
  expect(parsePalette(portable,'white')?.finish?.kind).toBe('solid');
  expect(validFinish({...finish,url:'https://example.invalid/file.mp4'},true)).toBe(false);
  expect(validFinish({...finish,videoId:'../../path'},true)).toBe(false);
  expect(validFinish({...finish,fit:'tile'},true)).toBe(false);
 });
 it('recovers a damaged dynamic reference without losing unrelated colors',()=>{
  const storage=memory();storage.setItem('',JSON.stringify({version:1,white:{...DEFAULT_PALETTES.white,finish:{...finish,videoPoster:'broken'}}}));
  const state=readAppearanceState(storage);expect(state.recovered.white).toBe(true);expect(state.palettes.white?.finish?.kind).toBe('solid');
  expect(state.palettes.white?.canvas).toBe(DEFAULT_PALETTES.white.canvas);
 });
 it('accepts container signatures, not HTML renamed to video; real decode checks separately',async()=>{
  expect(await wallpaperVideoType(sample([0,0,0,24,102,116,121,112,0,0,0,0,0,0,0,0]))).toBe('video/mp4');
  expect(await wallpaperVideoType(sample([0x1a,0x45,0xdf,0xa3,0,0,0,0,0,0,0,0,0,0,0,0]))).toBe('video/webm');
  await expect(wallpaperVideoType(sample(Array.from(new TextEncoder().encode('<html>not video</html>'))))).rejects.toThrow('format');
 });
});

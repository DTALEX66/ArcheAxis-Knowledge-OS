import { describe, expect, it } from 'vitest';
import { baseFinish, validFinish } from '../design-system/material';
import { DEFAULT_PALETTES, encodePalette, parsePalette, readAppearanceState, restoreDefaultBackgroundPalette } from '../design-system/appearance';
import { builtinWallpaper, builtinWallpaperOptions, wallpaperVariant, shouldPlayWallpaper } from '../design-system/builtinWallpapers';
describe('owner bundled wallpaper references',()=>{
  it('keeps the prior default and accepts only fixed theme IDs and pause state, never arbitrary paths, URLs or mixed storage',()=>{
    expect(baseFinish.kind).toBe('pearl'); // legacy schema remains readable
    for(const theme of ['white','black'] as const)expect(DEFAULT_PALETTES[theme].finish).toMatchObject({kind:'video',builtinWallpaper:'silver',videoPaused:false});
    for(const {value} of builtinWallpaperOptions){
      const f={...baseFinish,kind:'video' as const,builtinWallpaper:value,videoPaused:false};
      expect(validFinish(f,true)).toBe(true);
      const p={...DEFAULT_PALETTES.white,finish:f};
      expect(parsePalette(encodePalette('white',p),'white')).toEqual(p);
      expect(validFinish({...f,videoId:'a'.repeat(32)},true)).toBe(false);
      expect(validFinish({...f,videoPoster:'data:image/jpeg;base64,/9j/AAAA'},true)).toBe(false);
      expect(validFinish({...f,fit:'tile'},true)).toBe(false);
      expect(validFinish({...f,kind:'solid'},true)).toBe(false);
    }
    for(const value of ['../../silver','https://example.com/x.mp4','fifth','Silver']){
      expect(validFinish({...baseFinish,kind:'video',builtinWallpaper:value,videoPaused:false},true)).toBe(false);
      expect(builtinWallpaper(value,'1280x800')).toBeUndefined();
    }
  });
  it('migrates only the legacy default in memory, never touches custom imports or writes storage',()=>{
    const {finish:_white,...legacyWhite}=DEFAULT_PALETTES.white;
    const {finish:_black,...legacyBlack}=DEFAULT_PALETTES.black;
    const legacy={...legacyWhite,finish:{...baseFinish,transparency:51,refraction:37,fit:'tile' as const}};
    const own={...legacyBlack,finish:{...baseFinish,kind:'video' as const,videoId:'a'.repeat(32),videoPoster:'data:image/jpeg;base64,/9j/AAAA',videoPaused:true}};
    const raw=JSON.stringify({version:1,white:legacy,black:own});
    const storage={getItem:()=>raw,setItem:()=>{throw Error('migration must not write')}};
    const migrated=readAppearanceState(storage).palettes;
    expect(migrated.white?.finish).toMatchObject({kind:'video',builtinWallpaper:'silver',videoPaused:false,fit:'cover',veil:35,transparency:51,refraction:37});
    expect(migrated.black).toEqual(own);
    const customCanvas={...legacyWhite,canvas:'#f0f5ff'};
    const customImage={...legacyWhite,finish:{...baseFinish,kind:'image' as const,image:'data:image/jpeg;base64,/9j/AAAA'}};
    const otherPreset={...legacyWhite,finish:{...baseFinish,kind:'video' as const,builtinWallpaper:'jade' as const,videoPaused:true}};
    const read=(white:unknown)=>readAppearanceState({getItem:()=>JSON.stringify({version:1,white})}).palettes.white;
    expect(read(customCanvas)?.finish?.kind).toBe('solid');
    expect(read(customImage)).toEqual(customImage);
    expect(read(otherPreset)).toEqual(otherPreset);
    expect(read(legacyWhite)?.finish).toMatchObject({builtinWallpaper:'silver'});
    expect(read({...legacyWhite,finish:{...baseFinish,kind:'solid'}})?.finish?.kind).toBe('solid');
    expect(read({...legacyWhite,finish:{...baseFinish,kind:'gradient'}})?.finish?.kind).toBe('gradient');
    const reset=restoreDefaultBackgroundPalette({...customImage,accent:'#58408b',finish:{...customImage.finish,veil:61,refraction:38}},'white');
    expect(reset).toMatchObject({accent:'#58408b',finish:{kind:'video',builtinWallpaper:'silver',videoPaused:false,veil:61,refraction:38}});
    expect(reset.finish).not.toHaveProperty('image');
    expect(customImage.finish.image).toBe('data:image/jpeg;base64,/9j/AAAA');
  });
  it('selects the two approved original asset sizes and blocks automatic motion under resource/accessibility conditions',()=>{
    expect(wallpaperVariant(1280,800)).toBe('1280x800');
    expect(wallpaperVariant(1920,1080)).toBe('1920x1080');
    const canPlay={paused:false,reduced:false,hidden:false,motion:45,cores:8,memory:8};
    expect(shouldPlayWallpaper(canPlay)).toBe(true);
    for(const change of [{paused:true},{reduced:true},{hidden:true},{motion:0},{cores:2},{memory:2}]){
      expect(shouldPlayWallpaper({...canPlay,...change})).toBe(false);
    }
    expect(shouldPlayWallpaper({...canPlay,cores:undefined,memory:undefined})).toBe(true);
  });
});

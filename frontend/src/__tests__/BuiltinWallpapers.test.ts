import { describe, expect, it } from 'vitest';
import { baseFinish, validFinish } from '../design-system/material';
import { DEFAULT_PALETTES, encodePalette, parsePalette } from '../design-system/appearance';
import { builtinWallpaper, builtinWallpaperOptions, wallpaperVariant, shouldPlayWallpaper } from '../design-system/builtinWallpapers';
describe('owner bundled wallpaper references',()=>{
  it('keeps the prior default and accepts only fixed theme IDs and pause state, never arbitrary paths, URLs or mixed storage',()=>{
    expect(baseFinish.kind).toBe('pearl');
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

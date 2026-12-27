import {describe,expect,it} from 'vitest';
import {contrast} from '../design-system/appearance';
import {requiredWallpaperBacking,wallpaperTextPlan} from '../design-system/wallReadability';

const black=[0,0,0] as const,white=[255,255,255] as const;
const darkInk=[29,29,31] as const,mutedDark=[80,80,86] as const;
const lightInk=[247,247,247] as const,mutedLight=[189,189,189] as const;
const darkPanel=[20,20,20] as const;
describe('local wallpaper readability backing',()=>{
  it('does not add a backing to already readable white or black wallpaper',()=>{
    expect(requiredWallpaperBacking([220,230,240],white,white,[darkInk,mutedDark])).toBe(0);
    expect(requiredWallpaperBacking(black,[24,29,35],darkPanel,[lightInk,mutedLight])).toBe(0);
  });
  it('protects opposite-polarity or mixed wallpaper without changing the chosen panel and inks',()=>{
    const whiteNeed=requiredWallpaperBacking(black,white,white,[darkInk,mutedDark]);
    const blackNeed=requiredWallpaperBacking(black,white,darkPanel,[lightInk,mutedLight]);
    expect(whiteNeed).toBeGreaterThan(.5);
    expect(blackNeed).toBeGreaterThan(.5);
    expect(whiteNeed).toBeLessThanOrEqual(1);
    expect(blackNeed).toBeLessThanOrEqual(1);
    expect(requiredWallpaperBacking([110,120,130],[180,195,210],white,[darkInk,mutedDark])).toBeLessThan(whiteNeed);
  });
  it('protects a colour interval containing the foreground and fails safe on a stale invalid palette',()=>{
    expect(requiredWallpaperBacking([20,20,20],[90,90,90],white,[darkInk])).toBeGreaterThan(0);
    expect(requiredWallpaperBacking(black,white,black,[black])).toBe(1);
  });
});

describe('adaptive decorative ink',()=>{
  it('keeps the user ink on a readable background and uses opposite ink without a sticker on uniform extreme walls',()=>{
    expect(wallpaperTextPlan(white,white,white,[29,29,31])).toEqual({backing:white,alpha:0});
    expect(wallpaperTextPlan(black,[38,40,43],white,darkInk)).toMatchObject({ink:[255,255,255],alpha:0});
    expect(wallpaperTextPlan([220,222,224],white,darkPanel,lightInk)).toMatchObject({ink:[17,17,20],alpha:0});
  });
  it('keeps a local backing only when the mixed range defeats either neutral ink, and retains the theme polarity',()=>{
    for(const [pane,ink] of [[white,darkInk],[darkPanel,lightInk]] as const){
      const plan=wallpaperTextPlan(black,white,pane,ink);
      expect(plan.alpha).toBeGreaterThan(0);
      expect(plan.alpha).toBeLessThanOrEqual(1);
      expect(plan.backing[0]>127).toBe(pane[0]>127);
      const rgbHex=(c:readonly number[])=>'#'+c.map(x=>Math.round(x).toString(16).padStart(2,'0')).join('');
      const fg=plan.ink??ink;
      for(const extreme of [black,white]){
        const composite=extreme.map((x,i)=>x*(1-plan.alpha)+plan.backing[i]*plan.alpha);
        expect(contrast(rgbHex(fg),rgbHex(composite))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
vi.mock('../design-system/builtinWallpapers',async(importOriginal)=>{
  const module=await importOriginal<typeof import('../design-system/builtinWallpapers')>();
  return {...module,builtinWallpaper:()=>undefined,builtinWallpaperAvailable:()=>false};
});
import {ThemeProvider} from '../design-system/ThemeProvider';
import {AppearanceEditor} from '../components/AppearanceEditor';
import {readPalettes} from '../design-system/appearance';
afterEach(()=>{cleanup();localStorage.clear();});
it('source-only build declares private default assets missing and preserves custom background actions',()=>{
  render(<ThemeProvider><AppearanceEditor/></ThemeProvider>);
  expect(screen.getByText('内置动态背景原版未安装，当前使用主题纯色底色。')).toBeVisible();
  expect(screen.queryByRole('combobox',{name:'内置动态背景'})).toBeNull();
  expect(screen.queryByRole('button',{name:'暂停动态背景'})).toBeNull();
  expect(screen.getByLabelText('本机背景图文件')).toBeInTheDocument();
  expect(screen.getByLabelText('本机动态背景文件')).toBeInTheDocument();
  expect(readPalettes()).toEqual({});
  fireEvent.click(screen.getByRole('button',{name:'纯色'}));
  fireEvent.click(screen.getByRole('button',{name:'保存配色'}));
  expect(readPalettes().white?.finish?.kind).toBe('solid');
});

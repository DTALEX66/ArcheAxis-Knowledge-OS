import { afterEach,describe,expect,it,vi } from 'vitest';
import { cleanup,fireEvent,render,screen,waitFor } from '@testing-library/react';
import { ThemeProvider } from '../design-system/ThemeProvider';
import { AppearanceEditor } from '../components/AppearanceEditor';
import { readPalettes } from '../design-system/appearance';
import { importWallpaperVideo,deleteStagedWallpaperVideo,getWallpaperVideo } from '../design-system/wallpaperAssets';
vi.mock('../design-system/wallpaperAssets',()=>({
  importWallpaperVideo:vi.fn(),deleteStagedWallpaperVideo:vi.fn(async()=>{}),
  getWallpaperVideo:vi.fn(async()=>undefined),revokeWallpaperVideoUrl:vi.fn(),wallpaperVideoType:vi.fn(async()=> 'video/webm'),
}));
const asset={videoId:'b'.repeat(32),videoPoster:'data:image/jpeg;base64,/9j/AAAA',videoPaused:false};
const view=<ThemeProvider><AppearanceEditor/><input aria-label="业务输入" defaultValue="固定草稿"/></ThemeProvider>;
const choose=()=>fireEvent.change(screen.getByLabelText('本机动态背景文件'),{target:{files:[new File(['fake-codec-fixture'],'fixture.webm',{type:'video/webm'})]}});
const press=(label:string)=>fireEvent.click(screen.getByRole('button',{name:label}));
afterEach(()=>{cleanup();localStorage.clear();vi.clearAllMocks();});
describe('SIMULATED local codec/store, actual appearance draft transaction',()=>{
  it('keeps draft local until save, discards staged blob on cancel, preserves business element',async()=>{
    vi.mocked(importWallpaperVideo).mockResolvedValue(asset);
    render(view);const draft=screen.getByLabelText('业务输入');choose();
    await screen.findByRole('button',{name:'更换本机动态背景'});expect(readPalettes()).toEqual({});
    press('取消');expect(readPalettes()).toEqual({});expect(deleteStagedWallpaperVideo).toHaveBeenCalledWith(asset.videoId);
    expect(screen.getByLabelText('业务输入')).toBe(draft);expect(draft).toHaveValue('固定草稿');
  });
  it('saved ID and pause preference survive remount; missing media cannot report playback',async()=>{
    vi.mocked(importWallpaperVideo).mockResolvedValue(asset);
    const first=render(view);choose();await screen.findByRole('button',{name:'更换本机动态背景'});
    press('暂停动态背景');press('保存配色');
    expect(Object.values(readPalettes())[0]?.finish).toMatchObject({kind:'video',videoId:asset.videoId,videoPaused:true});
    first.unmount();render(view);expect(screen.getByRole('button',{name:'播放动态背景'})).toBeVisible();
    await waitFor(()=>expect(getWallpaperVideo).toHaveBeenCalledWith(asset.videoId));
    expect(deleteStagedWallpaperVideo).not.toHaveBeenCalled();
    await screen.findByText(/背景资源无法读取/);
  });
  it('decode failure does not replace saved or start preview',async()=>{
    vi.mocked(importWallpaperVideo).mockRejectedValue(Error('codec'));
    render(view);choose();await screen.findByText(/无法读取动态背景/);
    expect(screen.getByRole('button',{name:'保存配色'})).toBeDisabled();expect(readPalettes()).toEqual({});
  });
});

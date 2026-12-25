import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup,fireEvent,render,screen,within } from "@testing-library/react";
import { useState, type ReactNode } from "react";
import { GlassSegmentedControl, GlassRangeControl } from "../design-system/GlassControls";
import { ThemeProvider } from "../design-system/ThemeProvider";
import { AppearanceEditor } from "../components/AppearanceEditor";
import { SurfaceAppearanceEditor } from "../components/SurfaceAppearanceEditor";
import { readPalettes } from "../design-system/appearance";
import { readSurfaceAppearance, SURFACE_APPEARANCE_KEY } from "../design-system/surfaceAppearance";
// Rendering and provider integration are actual React/Motion. jsdom cannot
// validate Canvas pixels or native range keyboard defaults. Mock ONLY AAOS optics
// with a detectable marker, so this proves its single active mounting boundary.
vi.mock("../design-system/OpticalLayer", () => ({ OpticalLayer: ({role}:{role:string})=><i data-testid="optic" data-role={role}/>, OpticalProvider:({children}:{children:ReactNode})=><>{children}</>, useOpticalImageFailure:()=>false }));
class TestPointerEvent extends MouseEvent {
  readonly pointerId:number; readonly isPrimary:boolean;
  constructor(type:string,init:PointerEventInit={}){super(type,init);this.pointerId=init.pointerId??1;this.isPrimary=init.isPrimary??true;}
}
const click=(name:RegExp|string)=>fireEvent.click(screen.getByRole("button",{name}));
beforeEach(()=>{
  vi.stubGlobal("PointerEvent",TestPointerEvent);
  vi.stubGlobal("matchMedia",vi.fn((query:string)=>({matches:false,media:query,addListener:()=>{},removeListener:()=>{},addEventListener:()=>{},removeEventListener:()=>{},dispatchEvent:()=>true})));
});
afterEach(()=>{cleanup();localStorage.clear();vi.restoreAllMocks();vi.unstubAllGlobals();});
describe("LiquiKit-derived AAOS controls",()=>{
 it("preserves native buttons and pressed semantics, one actual shared optic, arrow/Home/End skip disabled and keep focus",()=>{
   const calls=vi.fn();function Demo(){const [value,set]=useState<'A'|'B'|'C'>('A');return <GlassSegmentedControl ariaLabel="外观试片" options={[{value:'A',label:'A'},{value:'B',label:'B',disabled:true},{value:'C',label:'C'}] as const} value={value} onValueChange={x=>{calls(x);set(x);}}/>;}
   render(<Demo/>);const a=screen.getByRole('button',{name:'A'}),b=screen.getByRole('button',{name:'B'}),c=screen.getByRole('button',{name:'C'});
   expect(screen.getByRole('group',{name:'外观试片'}).querySelector('[data-gc-visual=selection]')?.hasAttribute('data-glass-surface')).toBe(false);expect(screen.getAllByTestId('optic')).toHaveLength(1);expect(a.getAttribute('aria-pressed')).toBe('true');
   fireEvent.click(a);expect(calls).not.toHaveBeenCalled();expect((b as HTMLButtonElement).disabled).toBe(true);
   a.focus();fireEvent.keyDown(a,{key:'ArrowRight'});expect(document.activeElement).toBe(c);expect(c.getAttribute('aria-pressed')).toBe('true');expect(calls.mock.calls).toEqual([['C']]);
   fireEvent.keyDown(c,{key:'Home'});expect(document.activeElement).toBe(a);expect(a.getAttribute('aria-pressed')).toBe('true');
   fireEvent.keyDown(a,{key:'End'});expect(document.activeElement).toBe(c);expect(calls.mock.calls).toEqual([['C'],['A'],['C']]);
   expect(screen.getAllByTestId('optic')).toHaveLength(1);
 });
 it("real React pointer drag commits the permitted hit on release, rejects disabled/outside/cancel and avoids duplicate click",()=>{
   const commit=vi.fn();function Demo(){const [v,set]=useState('A');return <GlassSegmentedControl ariaLabel="分段" options={[{value:'A',label:'A'},{value:'B',label:'B',disabled:true},{value:'C',label:'C'}]} value={v} onValueChange={x=>{commit(x);set(x);}}/>;}
   render(<Demo/>);const group=screen.getByRole('group',{name:'分段'});const [a,b,c]=within(group).getAllByRole('button');
   [a,b,c].forEach((el,i)=>vi.spyOn(el,'getBoundingClientRect').mockReturnValue({x:i*60,y:0,left:i*60,right:i*60+60,top:0,bottom:40,width:60,height:40,toJSON:()=>({})}));
   const start=()=>fireEvent.pointerDown(a,{pointerId:1,button:0,clientX:12,clientY:10,bubbles:true});
   start();fireEvent.pointerMove(group,{pointerId:1,clientX:80,clientY:10});fireEvent.pointerUp(group,{pointerId:1,clientX:80,clientY:10});expect(commit).not.toHaveBeenCalled();
   start();fireEvent.pointerMove(group,{pointerId:1,clientX:142,clientY:10});expect(group.getAttribute('data-gc-dragging')).toBe('true');fireEvent.pointerCancel(group,{pointerId:1});expect(commit).not.toHaveBeenCalled();
   start();fireEvent.pointerMove(group,{pointerId:1,clientX:220,clientY:10});fireEvent.pointerUp(group,{pointerId:1,clientX:220,clientY:10});expect(commit).not.toHaveBeenCalled();
   start();fireEvent.pointerMove(group,{pointerId:1,clientX:150,clientY:10});fireEvent.pointerUp(group,{pointerId:1,clientX:150,clientY:10});expect(commit.mock.calls).toEqual([['C']]);expect(document.activeElement).toBe(c);expect(c.getAttribute('aria-pressed')).toBe('true');
   fireEvent.click(a,{detail:1});expect(commit.mock.calls).toEqual([['C']]);
   start();fireEvent.pointerUp(a,{pointerId:1,clientX:12,clientY:10});fireEvent.click(a,{detail:1});expect(a.getAttribute('aria-pressed')).toBe('true');expect(commit.mock.calls).toEqual([['C'],['A']]);
 });
 it("native labeled range has one input, exact endpoint geometry, mounts one optic only while active/focused, no commit on release",()=>{
   const commit=vi.fn();function Demo(){const [v,set]=useState(0);return <GlassRangeControl label="折射强度" value={v} min={0} max={52} unit="%" onValueChange={x=>{commit(x);set(x);}}/>;}
   const {container}=render(<Demo/>); const slider=screen.getByRole('slider',{name:'折射强度'}) as HTMLInputElement;const body=container.querySelector('.aaos-gc-range-body') as HTMLElement;
   expect(container.querySelectorAll('input[type=range]')).toHaveLength(1);expect(container.querySelector('[data-gc-visual=thumb]')?.hasAttribute('data-glass-surface')).toBe(false);expect(slider.min).toBe('0');expect(slider.max).toBe('52');expect(slider.getAttribute('aria-valuetext')).toBe('0%');expect(body.style.getPropertyValue('--gc-thumb-pos')).toBe('calc(0% - -22px)');expect(screen.queryByTestId('optic')).toBeNull();
   fireEvent.focus(slider);expect(screen.getAllByTestId('optic')).toHaveLength(1);
   fireEvent.change(slider,{target:{value:'52'}});expect(commit.mock.calls).toEqual([[52]]);expect(slider.value).toBe('52');expect(body.style.getPropertyValue('--gc-thumb-pos')).toBe('calc(100% - 22px)');
   fireEvent.blur(slider);expect(screen.queryByTestId('optic')).toBeNull();
   fireEvent.pointerDown(slider,{pointerId:3,button:0});expect(body.getAttribute('data-gc-pressed')).toBe('true');expect(screen.getAllByTestId('optic')).toHaveLength(1);
   fireEvent.pointerUp(window,{pointerId:3});expect(body.getAttribute('data-gc-pressed')).toBeNull();expect(screen.queryByTestId('optic')).toBeNull();expect(commit.mock.calls).toEqual([[52]]);
 });
 it("existing AppearanceEditor uses actual segmented controls and native range; only explicit save mutates old palette, cancel restores original",()=>{
  render(<ThemeProvider><AppearanceEditor/></ThemeProvider>);click('编辑配色');click('玻璃');
  expect(screen.getByRole('group',{name:'外观项目'}).className).toContain('aaos-gc-segments');
  fireEvent.change(screen.getByRole('slider',{name:'折射强度'}),{target:{value:'38'}});click('取消');expect(readPalettes()).toEqual({});
  click('编辑配色');click('背景');expect(screen.getByRole('group',{name:'背景类型'}).className).toContain('aaos-gc-segments');click('渐变');click('玻璃');fireEvent.change(screen.getByRole('slider',{name:'折射强度'}),{target:{value:'38'}});expect(readPalettes()).toEqual({});click('保存配色');
  expect(readPalettes().white?.finish).toMatchObject({kind:'gradient',refraction:38});
 });
 it("current SurfaceAppearanceEditor uses actual control set, previews classic/tone then cancel or durable save; fixed business input stays in place",()=>{
   const tree=<ThemeProvider><SurfaceAppearanceEditor/><input aria-label="固定读位"/><textarea aria-label="业务未保存"/></ThemeProvider>;
   const first=render(tree);const read=screen.getByLabelText('固定读位'),draft=screen.getByLabelText('业务未保存');fireEvent.change(read,{target:{value:'SRT V1 #2'}});fireEvent.change(draft,{target:{value:'未保存文本'}});
   const group=screen.getByRole('group',{name:'外观风格'});
   const [glass,flat]=within(group).getAllByRole('button');
   expect(group.className).toContain('aaos-gc-segments');expect(group).not.toHaveAttribute('data-gc-detailed');
   expect(glass).toHaveAccessibleName('液态玻璃');expect(flat).toHaveAccessibleName('经典扁平');
   expect(glass).toHaveTextContent(/^液态玻璃$/);expect(flat).toHaveTextContent(/^经典扁平$/);
   expect(group.querySelectorAll('[data-gc-visual=selection]')).toHaveLength(1);
   const descriptions=screen.getByRole('list',{name:'外观风格说明'});
   expect(group.contains(descriptions)).toBe(false);
   expect(within(descriptions).getAllByRole('listitem')).toHaveLength(2);
   expect(descriptions).toHaveTextContent('当前默认风格，保留共享背景、真实光学与停靠导航。');
   expect(descriptions).toHaveTextContent('相同业务与布局，使用实体面板、简洁边界，不启用折射。');
   glass.focus();fireEvent.keyDown(glass,{key:'ArrowRight'});
   expect(flat).toHaveFocus();expect(flat).toHaveAttribute('aria-pressed','true');expect(glass).toHaveAttribute('aria-pressed','false');
   expect(document.documentElement.dataset.aaosSurfaceStyle).toBe('classic-flat');
   expect(localStorage.getItem(SURFACE_APPEARANCE_KEY)).toBeNull();
   expect(within(group).getAllByRole('button')).toEqual([glass,flat]);
   expect(group.querySelectorAll('[data-gc-visual=selection]')).toHaveLength(1);
   fireEvent.change(screen.getByRole('slider',{name:'色调强度'}),{target:{value:'18'}});expect(localStorage.getItem(SURFACE_APPEARANCE_KEY)).toBeNull();expect(screen.getByLabelText('固定读位')).toBe(read);expect((draft as HTMLTextAreaElement).value).toBe('未保存文本');
   click('取消外观预览');expect(readSurfaceAppearance().style).toBe('sideglass');click(/经典扁平/);fireEvent.change(screen.getByRole('slider',{name:'色调强度'}),{target:{value:'12'}});click('保存外观与色调');expect(readSurfaceAppearance().tones.white.strength).toBe(12);expect(readSurfaceAppearance().style).toBe('classic-flat');
   first.unmount();render(tree);expect(document.documentElement.dataset.aaosSurfaceStyle).toBe('classic-flat');expect((screen.getByRole('slider',{name:'色调强度'}) as HTMLInputElement).value).toBe('12');
 });
});

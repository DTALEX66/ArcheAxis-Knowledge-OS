import {describe,expect,it,vi} from 'vitest';
import {useState} from 'react';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {chooseRadix} from '../test/chooseRadix';
import {CanonicalCapabilitiesSpace} from '../spaces/CanonicalCapabilitiesSpace';
import {resolveNavigationHash} from '../presentation/navigation';
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock('../api/core',()=>({coreCommand:bridge.call}));
describe('formal capability detail navigation',()=>{
 it("keeps a user's new focus when the detail or catalog frame is still pending",async()=>{
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()}/>);
  const search=screen.getByRole("textbox",{name:"查找能力"});
  fireEvent.change(search,{target:{value:"CAP-0100#19"}});
  const opener=screen.getByRole("button",{name:"查看所属能力"});
  fireEvent.click(opener);
  const back=screen.getByRole("button",{name:"返回能力目录"});
  back.focus();
  await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
  expect(back).toHaveFocus();
  fireEvent.click(back);
  search.focus();
  await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
  expect(search).toHaveFocus();
  expect(search).toHaveValue("CAP-0100#19");
 });

 it('lets a keyboard user reach and dismiss matching placement conditions without launching a capability',async()=>{
  const user=userEvent.setup(),nav=vi.fn(),page=vi.fn();
  render(<CanonicalCapabilitiesSpace onNavigate={nav} onOpenPage={page}/>);
  const search=screen.getByRole("textbox",{name:"查找能力"});
  await user.type(search,"F01");
  const summary=screen.getByText("位置与使用条件");
  await user.keyboard("{ArrowDown}");
  expect(summary).toHaveFocus();
  // JSDOM does not activate a native summary on Enter. The browser
  // exercises Enter, here activate the focused disclosure directly.
  await user.click(summary);
  const disclosure=summary.closest("details");
  expect(disclosure).toHaveAttribute("open");
  expect(disclosure).toHaveTextContent("计划承载位置");
  await user.keyboard("{Escape}");
  expect(disclosure).not.toHaveAttribute("open");
  expect(summary).toHaveFocus();
  expect(search).toHaveValue("F01");
  expect(nav).not.toHaveBeenCalled();
  expect(page).not.toHaveBeenCalled();
 });
 it('clears a failed query in place, keeping the future filter and ignoring composition keys',async()=>{
  const user=userEvent.setup();
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()}/>);
  const search=screen.getByRole("textbox",{name:"查找能力"});
  const filter=screen.getByRole("button",{name:"未来规划"});
  await user.click(filter);
  await user.type(search,"not-registered-aaos.17");
  fireEvent.keyDown(search,{key:"Escape",isComposing:true});
  expect(search).toHaveValue("not-registered-aaos.17");
  await user.click(screen.getByRole("button",{name:"清空能力搜索"}));
  expect(search).toHaveValue("");
  expect(search).toHaveFocus();
  expect(filter).toHaveAttribute("aria-pressed","true");
  await user.type(search,"F09{Escape}");
  expect(search).toHaveValue("");
  expect(screen.queryByRole("button",{name:"清空能力搜索"})).toBeNull();
 });
 it('preserves expanded source evidence for the same capability across a directory round trip; hidden details are not visible',async()=>{
  const user=userEvent.setup();render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} selectedCapabilityId="CAP-0080"/>);
  const detail=screen.getByRole('article',{name:'能力详情'});const disclosure=within(detail).getByText('实现与来源详情').closest('details')!;
  await user.click(within(detail).getByText('实现与来源详情'));expect(disclosure).toHaveAttribute('open');
  await user.click(screen.getByRole('tab',{name:'目录与搜索'}));expect(screen.queryByRole('article',{name:'能力详情'})).toBeNull();
  const hiddenPanel=disclosure.closest('[role=tabpanel]')!;expect(hiddenPanel).toHaveAttribute('hidden');expect(hiddenPanel).toHaveAttribute('tabindex','-1');
  await user.click(screen.getByRole('tab',{name:'能力详情'}));const restored=screen.getByRole('article',{name:'能力详情'});
  expect(within(restored).getByText('实现与来源详情').closest('details')).toHaveAttribute('open');
  expect(within(restored).getByText(/^执行前提：/)).toBeVisible();expect(bridge.call).not.toHaveBeenCalled();
 });
 it('does not leak disclosure state from a different selected capability and keeps unavailable entry disabled',async()=>{
  const user=userEvent.setup();const nav=vi.fn();const ui=render(<CanonicalCapabilitiesSpace onNavigate={nav} selectedCapabilityId="CAP-0080"/>);
  const article=screen.getByRole('article',{name:'能力详情'});await user.click(within(article).getByText('实现与来源详情'));
  await user.click(screen.getByRole('tab',{name:'目录与搜索'}));ui.rerender(<CanonicalCapabilitiesSpace onNavigate={nav} selectedCapabilityId="CAP-0160"/>);
  const other=screen.getByRole('article',{name:'能力详情'});expect(within(other).getByText('实现与来源详情').closest('details')).not.toHaveAttribute('open');
  expect(nav).not.toHaveBeenCalled();
 });
 it('returns through the accepted detail route to the exact directory opener, preserving filters and task selection',async()=>{
  const user=userEvent.setup();
  const route=vi.fn();
  function Routed(){
    const [id,setId]=useState<string|null>(null);
    return <CanonicalCapabilitiesSpace onNavigate={vi.fn()} detailLanding={!!id} selectedCapabilityId={id}
      onCapabilityRoute={value=>{route(value);setId(value);}} onCatalogRoute={()=>{route("17");setId(null);}}/>;
  }
  render(<Routed/>);
  const search=screen.getByLabelText("查找能力");
  fireEvent.change(search,{target:{value:"空间记忆"}});
  await user.click(screen.getByRole("button",{name:"未来规划"}));
  const opener=screen.getByRole("button",{name:/空间记忆与沉浸学习/});
  opener.focus();await user.keyboard("{Enter}");
  expect(route).toHaveBeenLastCalledWith("CAP-0080");
  expect(await screen.findByRole("heading",{name:"能力详情"})).toBeVisible();
  await waitFor(()=>expect(screen.getByRole("heading",{name:"空间记忆与沉浸学习"})).toHaveFocus());
  expect(search).not.toBeVisible();
  await user.click(screen.getByRole("button",{name:"返回能力目录"}));
  expect(route).toHaveBeenLastCalledWith("17");
  expect(await screen.findByRole("heading",{name:"全部能力与未来蓝图"})).toBeVisible();
  expect(screen.getByRole("button",{name:"未来规划"})).toHaveAttribute("aria-pressed","true");
  expect(screen.getByLabelText("查找能力")).toBe(search);
  expect(search).toHaveValue("空间记忆");
  expect(screen.getByRole("button",{name:/空间记忆与沉浸学习/})).toBe(opener);
  await waitFor(()=>expect(opener).toHaveFocus());
  expect(bridge.call).not.toHaveBeenCalled();
 });
 it('preserves the task source, exact query and actual opener DOM',async()=>{
  const user=userEvent.setup();
  function Routed(){
    const [id,setId]=useState<string|null>(null);
    return <CanonicalCapabilitiesSpace onNavigate={vi.fn()} detailLanding={!!id} selectedCapabilityId={id}
      onCapabilityRoute={setId} onCatalogRoute={()=>setId(null)}/>;
  }
  render(<Routed/>);
  const search=screen.getByLabelText("查找能力");
  fireEvent.change(search,{target:{value:"CAP-0080#1"}});
  const index=screen.getByRole("region",{name:"按区域与环节查找"});
  await chooseRadix(within(index).getByRole("combobox",{name:"按来源筛选"}),"原始能力");
  const opener=within(index).getByRole("button",{name:"查看所属能力"});
  await user.click(opener);
  await user.click(screen.getByRole("button",{name:"返回能力目录"}));
  expect(search).toHaveValue("CAP-0080#1");
  expect(within(index).getByRole("combobox",{name:"按来源筛选"})).toHaveTextContent("原始能力");
  expect(within(index).getByRole("button",{name:"查看所属能力"})).toBe(opener);
  await waitFor(()=>expect(opener).toHaveFocus());
 });
 it('resets actual results only on explicit user filters and retains previous scroll/opener on detail return',async()=>{
  const user=userEvent.setup();
  function Routed(){
    const [id,setId]=useState<string|null>(null);
    return <CanonicalCapabilitiesSpace onNavigate={vi.fn()} detailLanding={!!id} selectedCapabilityId={id} onCapabilityRoute={setId} onCatalogRoute={()=>setId(null)}/>;
  }
  render(<Routed/>);
  const search=screen.getByLabelText("查找能力"),results=screen.getByRole("region",{name:"能力列表"});
  results.scrollTop=240;fireEvent.change(search,{target:{value:"CAP-0080#1"}});expect(results.scrollTop).toBe(0);
  results.scrollTop=185;const index=screen.getByRole("region",{name:"按区域与环节查找"});
  await chooseRadix(within(index).getByRole("combobox",{name:"按来源筛选"}),"原始能力");expect(results.scrollTop).toBe(0);
  const opener=within(index).getByRole("button",{name:"查看所属能力"});
  results.scrollTop=123;opener.focus();await user.keyboard("{Enter}");expect(search).not.toBeVisible();
  await user.click(screen.getByRole("button",{name:"返回能力目录"}));
  expect(screen.getByRole("region",{name:"能力列表"})).toBe(results);expect(results.scrollTop).toBe(123);
  expect(search).toHaveValue("CAP-0080#1");await waitFor(()=>expect(opener).toHaveFocus());expect(bridge.call).not.toHaveBeenCalled();
  results.scrollTop=90;await user.click(screen.getByRole("button",{name:/^未来规划$/}));expect(results.scrollTop).toBe(0);
 });
 it('restores search when a direct deep link has no directory opener',async()=>{
  const user=userEvent.setup();
  function Routed(){
    const [id,setId]=useState<string|null>("CAP-0080");
    return <CanonicalCapabilitiesSpace onNavigate={vi.fn()} detailLanding={!!id} selectedCapabilityId={id}
      onCapabilityRoute={setId} onCatalogRoute={()=>setId(null)}/>;
  }
  render(<Routed/>);
  expect(screen.getByRole("article",{name:"能力详情"})).toBeVisible();
  await user.click(screen.getByRole("button",{name:"返回能力目录"}));
  await waitFor(()=>expect(screen.getByLabelText("查找能力")).toHaveFocus());
  expect(screen.getByLabelText("查找能力")).toHaveValue("");
 });
});

describe("P17/P18 coherent work surfaces",()=>{
 it("keeps search and five classification controls in one toolbar, seven real quick routes, and a single retained search result",async()=>{
  const onPage=vi.fn(),user=userEvent.setup();
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} onOpenPage={onPage}/>);
  const directory=screen.getByRole("region",{name:"能力列表"});
  const familyButtons=Array.from(directory.querySelectorAll<HTMLButtonElement>("button[data-entry-id]"));
  expect(familyButtons).toHaveLength(16);
  const glyphs=familyButtons.map(button=>{
    const glyph=button.querySelector(".capability-family-glyph");
    expect(glyph).toHaveAttribute("aria-hidden","true");expect(glyph?.querySelectorAll("svg")).toHaveLength(1);
    expect(button.querySelector("b")?.textContent).toBeTruthy();return glyph?.querySelector("svg")?.getAttribute("class");
  });
  expect(new Set(glyphs).size).toBe(16);expect(new Set(familyButtons.map(button=>button.dataset.entryId)).size).toBe(16);
  const toolbar=screen.getByRole("group",{name:"能力目录筛选"});
  const query=within(toolbar).getByRole("textbox",{name:"查找能力"});
  const categories=within(toolbar).getByRole("group",{name:"能力分类"});
  expect(within(categories).getAllByRole("button").map(button=>button.textContent)).toEqual(["全部","内置能力","扩展能力","未来规划","全部设计细项"]);
  expect(document.querySelector(".stitch-capability-controls nav")).toBeNull();
  await user.click(screen.getByRole("button",{name:"按任务打开"}));
  const tasks=screen.getByRole("group",{name:"按任务打开"});
  expect(within(tasks).getAllByRole("button").filter(button=>!button.hasAttribute("data-rail-back")).map(button=>button.textContent)).toEqual(["导入资料","查资料与记录","研究与比较","练习与复盘","课程与课件","纠正 AI 回答","查任务结果"]);
  await user.click(within(tasks).getByRole("button",{name:"研究与比较"}));expect(onPage).toHaveBeenLastCalledWith("05");
  fireEvent.change(query,{target:{value:"空间记忆"}});
  await user.click(within(categories).getByRole("button",{name:"未来规划"}));
  const list=screen.getByRole("region",{name:"能力列表"});
  expect(list.querySelectorAll("button[data-entry-id]")).toHaveLength(1);
  expect(within(list).getByRole("button",{name:/空间记忆与沉浸学习/})).toHaveAttribute("data-entry-id","CAP-0080");
  expect(screen.getByText("显示 1 / 16 个能力族")).toBeVisible();
  fireEvent.change(query,{target:{value:"nonexistent-test-90261"}});
  expect(list.querySelectorAll("button[data-entry-id]")).toHaveLength(0);
  expect(within(list).getByRole("status")).toHaveTextContent("没有符合条件的能力");
 });
 it("presents an actual planned object and independent source inspector without suggesting execution",async()=>{
  bridge.call.mockClear();
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} selectedCapabilityId="CAP-0080"/>);
  const detail=screen.getByRole("article",{name:"能力详情"});
  const task=within(detail).getByRole("region",{name:"能力用途和入口"});
  const inspector=detail.querySelector(".capability-detail-inspector") as HTMLElement;
  expect(inspector).toBeVisible();
  expect(within(task).getByRole("heading",{name:"空间记忆与沉浸学习"})).toBeVisible();
  expect(within(task).getByText(/^下一步：/)).toBeVisible();
  expect(within(task).queryByRole("button",{name:"当前执行入口尚未提供"})).toBeNull();
  expect(within(inspector).getByText("目录未列运行检测项，不据此推定当前运行可用。")).toBeVisible();
  const source=within(inspector).getByText("实现与来源详情");
  expect(within(inspector).getByText(/^执行前提：/)).not.toBeVisible();
  await userEvent.setup().click(source);
  expect(within(inspector).getByText(/^执行前提：/)).toBeVisible();
  expect(within(inspector).getByText(/^所需验收证据：/)).toBeVisible();
  expect(bridge.call).not.toHaveBeenCalled();
 });
 it("preserves the true empty-detail route without a fabricated dossier or source inspector",async()=>{
  const onReturn=vi.fn(),user=userEvent.setup();
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} detailLanding onCatalogRoute={onReturn}/>);
  expect(screen.getByRole("heading",{name:"尚未选择能力"})).toBeVisible();
  expect(screen.queryByRole("article",{name:"能力详情"})).toBeNull();
  expect(document.querySelector(".capability-detail-inspector")).toBeNull();
  await user.click(screen.getByRole("button",{name:"返回能力目录"}));expect(onReturn).toHaveBeenCalledOnce();
 });
});

it('keeps the selected registered leaf in detail instead of silently jumping to its family',async()=>{
  const user=userEvent.setup();
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} onOpenPage={vi.fn()}/>);
  const input=screen.getByRole('textbox',{name:'查找能力'});
  fireEvent.change(input,{target:{value:'CAP-0080#1'}});
  const row=document.querySelector<HTMLElement>('[data-task-id="CAP-0080#1"]')!;
  const opener=within(row).getByRole('button',{name:'查看所属能力'});
  await user.click(opener);
  const selected=screen.getByRole('region',{name:'已选能力细项'});
  expect(selected).toHaveAttribute('data-selected-task-id','CAP-0080#1');
  expect(selected.querySelector('[data-contract-id="CAP-0080#1"]')).toBeVisible();
  expect(selected).toHaveTextContent('独立运行资格未核验');
  expect(screen.queryByRole('button',{name:'打开所属能力的已有入口'})).toBeNull();
  await user.click(screen.getByRole('button',{name:'返回能力目录'}));
  expect(input).toHaveValue('CAP-0080#1');
  expect(within(row).getByRole('button',{name:'查看所属能力'})).toBe(opener);
  await waitFor(()=>expect(opener).toHaveFocus());
});
it('resolves an exact registered detail leaf without turning a future design slot or wrong family into execution',()=>{
  expect(resolveNavigationHash('#capability/CAP-0080/entry/CAP-0080%231')).toEqual({spaceId:'settings',capabilityId:'CAP-0080',pageId:'18',taskId:'CAP-0080#1'});
  expect(resolveNavigationHash('#capability/CAP-0050/entry/CAP-0080%231')).toBeNull();
  expect(resolveNavigationHash('#capability/CAP-0080/entry/F14')).toBeNull();
  expect(resolveNavigationHash('#capability/CAP-0080')).toEqual({spaceId:'settings',capabilityId:'CAP-0080'});
});

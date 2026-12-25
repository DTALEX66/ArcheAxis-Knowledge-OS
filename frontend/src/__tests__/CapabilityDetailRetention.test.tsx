import {describe,expect,it,vi} from 'vitest';
import {useState} from 'react';
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {chooseRadix} from '../test/chooseRadix';
import {CanonicalCapabilitiesSpace} from '../spaces/CanonicalCapabilitiesSpace';
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock('../api/core',()=>({coreCommand:bridge.call}));
describe('formal capability detail navigation',()=>{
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

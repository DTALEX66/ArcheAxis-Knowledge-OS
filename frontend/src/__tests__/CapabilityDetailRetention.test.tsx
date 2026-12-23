import {describe,expect,it,vi} from 'vitest';
import {render,screen,within} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
});

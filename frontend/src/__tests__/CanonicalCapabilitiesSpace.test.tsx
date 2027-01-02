import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { CanonicalCapabilitiesSpace } from "../spaces/CanonicalCapabilitiesSpace";
import { CAPABILITY_CATALOG } from "../api/generated/capability-catalog";
import { scopedReadiness } from "../test/fixtures/readiness";
import { DiagnosticConsole } from "../components/DiagnosticConsole";
import { resetDiagnostics } from "../presentation/diagnostics";
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const repository=basename(process.cwd()) === "frontend" ? resolve(process.cwd(),"..") : process.cwd();
describe("single-source capability exploration",()=>{
 it("does not inherit the last directory selection on an explicit empty detail route",async()=>{
  const user=userEvent.setup();
  bridge.call.mockImplementation(async(_op:string,p:{body:{scope:string,operations:string[]}})=>scopedReadiness(p.body));
  const dispatch=vi.fn();
  const ui=render(<CanonicalCapabilitiesSpace onNavigate={dispatch}/>);
  await user.click(screen.getByText(/AI 学习资产与受控调用/,{selector:".capability-family-name"}));
  await user.click(screen.getByRole("button",{name:/AI 学习资产与受控调用.*查看详情/}));
  await screen.findByText(/已读取当前视图/);
  expect(screen.getByRole("article",{name:"能力详情"})).toHaveTextContent("AI 学习资产与受控调用");
  ui.rerender(<CanonicalCapabilitiesSpace detailLanding onNavigate={dispatch}/>);
  const noSelection=await screen.findByRole("heading",{name:"尚未选择能力"});
  expect(noSelection).toBeVisible();
  const shell=noSelection.closest(".aaos-page-shell");
  expect(shell).toHaveClass("capability-detail-awaiting-selection");
  expect(within(shell as HTMLElement).getByRole("button",{name:"返回能力目录"})).toBeVisible();
  expect(screen.getAllByRole("button",{name:"返回能力目录"})).toHaveLength(1);
  expect(screen.queryByRole("article",{name:"能力详情"})).toBeNull();
  expect(screen.queryByText(/已读取当前视图/)).toBeNull();
  expect(bridge.call).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button",{name:"返回能力目录"}));
  expect(screen.getByRole("tab",{name:"目录与搜索"})).toHaveAttribute("aria-selected","true");
  expect(shell).not.toHaveClass("capability-detail-awaiting-selection");
  ui.rerender(<CanonicalCapabilitiesSpace onNavigate={dispatch} selectedCapabilityId="CAP-0020"/>);
  const selectedHeading=await screen.findByRole("heading",{name:"多格式转换"});
  expect(selectedHeading).toBeVisible();
  expect(selectedHeading.closest(".aaos-page-shell")).not.toHaveClass("capability-detail-awaiting-selection");
  ui.rerender(<CanonicalCapabilitiesSpace onNavigate={dispatch}/>);
  expect(screen.getByRole("tab",{name:"目录与搜索"})).toHaveAttribute("aria-selected","true");
  expect(dispatch).not.toHaveBeenCalled();
 });
 beforeEach(()=>{bridge.call.mockReset();resetDiagnostics();});
 it("keeps default family headers compact, searches all families and preserves manual expansion",async()=>{
  const user=userEvent.setup();
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()}/>);
  const result=screen.getByRole("region",{name:"能力列表"});
  const ai=()=>within(result).getByText(/AI 学习资产与受控调用/,{selector:".capability-family-name"}).closest("details")!;
  const future=()=>within(result).getByText(/空间记忆与沉浸学习/,{selector:".capability-family-name"}).closest("details")!;
  expect(within(result).getByText("按能力族浏览 · 16 个能力族")).toBeVisible();
  expect(result.querySelectorAll(".capability-family-group")).toHaveLength(CAPABILITY_CATALOG.entries.length);
  expect(result.querySelectorAll(".capability-family-group[open]")).toHaveLength(0);
  expect(within(ai()).getByRole("button",{name:/查看详情/,hidden:true})).not.toBeVisible();
  expect(within(result).getByRole("region",{name:"按区域与环节查找"})).toBeVisible();
  await user.click(ai().querySelector("summary")!);
  expect(ai().open).toBe(true);expect(future().open).toBe(false);
  expect(within(ai()).getByRole("button",{name:/查看详情/})).toBeVisible();
  const search=screen.getByLabelText("查找能力");
  await user.type(search,"CAP-0080");
  expect(result.querySelectorAll(".capability-family-group")).toHaveLength(0);
  const match=within(result).getByRole("button",{name:/空间记忆与沉浸学习.*查看规划/});
  expect(match).toBeVisible();
  await user.clear(search);
  expect(ai().open).toBe(true);expect(future().open).toBe(false);
  await user.click(future().querySelector("summary")!);
  expect(within(future()).getByText(/仅规划 · 未接入/)).toBeVisible();
  await user.click(within(future()).getByRole("button",{name:/查看规划/}));
  expect(screen.getByRole("article",{name:"能力详情"})).toHaveTextContent("完整能力尚未接入");
  expect(screen.queryByRole("button",{name:"当前执行入口尚未提供"})).toBeNull();
  expect(bridge.call).not.toHaveBeenCalled();
 });
 it.each([
  ["markdown/import","PARTIAL",false],
  ["markdown/incremental_sync","NOT_EXECUTED",false],
  ["F23",null,true],
 ] as const)("discovers %s by keyboard without promoting its registered status",async(id,directionStatus,planned)=>{
  const user=userEvent.setup(),navigate=vi.fn(),openPage=vi.fn(),qualification=vi.fn();
  render(<CanonicalCapabilitiesSpace onNavigate={navigate} onOpenPage={openPage} onOpenQualification={qualification}/>);
  const search=screen.getByLabelText("查找能力");
  await user.type(search,id);
  const result=screen.getByRole("region",{name:"能力列表"});
  const row=result.querySelector<HTMLElement>(`[data-task-id="${id}"]`)!;
  expect(row).toBeVisible();
  expect(result.querySelectorAll("[data-task-id]")).toHaveLength(1);
  if(directionStatus)expect(row).toHaveAttribute("data-direction-state",directionStatus);
  if(planned)expect(row).toHaveAttribute("data-future-slot",id);
  const disclosure=row.querySelector<HTMLDetailsElement>(".org-entry-placement")!;
  const summary=disclosure.querySelector("summary")!;
  await user.keyboard("{ArrowDown}");
  expect(summary).toHaveFocus();
  // JSDOM does not synthesize the browser's default Enter activation for
  // native summary. Exercise keyboard discovery and Escape here, using an
  // actual summary click for the native disclosure activation.
  await user.click(summary);
  expect(disclosure).toHaveAttribute("open");
  expect(disclosure.querySelector("[data-contract-id]")).toHaveAttribute("data-contract-id",id);
  if(planned){
    expect(disclosure).toHaveTextContent("计划位置已确定，接入、授权和运行验收完成后才提供操作入口。");
    expect(within(row).queryByRole("button",{name:"执行"})).toBeNull();
  } else {
    expect(disclosure).toHaveTextContent("目录只说明使用位置，不代表本项已接入、已授权或已独立通过运行验收。");
    expect(within(row).getByRole("button",{name:"查看方向记录"})).toBeVisible();
  }
  await user.keyboard("{Escape}");
  expect(disclosure).not.toHaveAttribute("open");
  expect(summary).toHaveFocus();
  expect(navigate).not.toHaveBeenCalled();expect(openPage).not.toHaveBeenCalled();
  expect(qualification).not.toHaveBeenCalled();expect(bridge.call).not.toHaveBeenCalled();
 });
 it("restores keyboard focus to the retained family action after returning from its planning detail",async()=>{
  const user=userEvent.setup();
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()}/>);
  const family=screen.getByText(/空间记忆与沉浸学习/,{selector:".capability-family-name"}).closest("details")!;
  const summary=family.querySelector("summary")!;
  summary.focus();
  // Native summary Enter/Space activation is browser acceptance, not JSDOM;
  // keep the disclosure activation and actual keyboard focus assertions.
  await user.click(summary);
  expect(family).toHaveAttribute("open");expect(summary).toHaveFocus();
  await user.tab();
  const opener=within(family).getByRole("button",{name:/查看规划/});
  expect(opener).toHaveFocus();
  await user.keyboard("{Enter}");
  await waitFor(()=>expect(screen.getByRole("heading",{name:"空间记忆与沉浸学习"})).toHaveFocus());
  const back=screen.getByRole("button",{name:"返回能力目录"});
  back.focus();await user.keyboard("{Enter}");
  await waitFor(()=>expect(opener).toHaveFocus());
  expect(family).toHaveAttribute("open");
  summary.focus();await user.click(summary);
  expect(family).not.toHaveAttribute("open");expect(summary).toHaveFocus();
  expect(bridge.call).not.toHaveBeenCalled();
 });
 it("keeps internal directory identity and state in diagnostics while future capability limits remain visible",async()=>{
  const entry=CAPABILITY_CATALOG.entries.find(item=>item.atlas.capability_id==="CAP-0080")!;
  render(<><CanonicalCapabilitiesSpace onNavigate={vi.fn()} selectedCapabilityId={entry.atlas.capability_id}/><DiagnosticConsole/></>);
  const details=screen.getByRole("article",{name:"能力详情"});
  expect(details).not.toHaveTextContent(/CAP-0080|binding_long_term|not_implemented|UNKNOWN|Atlas\/implementation|config\/capability-map/);
  expect(details).toHaveTextContent("完整能力尚未接入");expect(screen.queryByRole("button",{name:"当前执行入口尚未提供"})).toBeNull();
  await userEvent.setup().click(within(details).getByText("实现与来源详情"));
  await userEvent.setup().click(screen.getByRole("button",{name:/能力登记与运行声明/}));
  expect(JSON.parse(screen.getByLabelText("诊断控制台").querySelector("pre")!.textContent!)).toEqual({atlas:entry.atlas,implementation:entry.implementation});
  expect(bridge.call).not.toHaveBeenCalled();
 });
 it("covers exactly the existing Atlas/map and records the current source hashes",()=>{
  for(const source of CAPABILITY_CATALOG.sources){const bytes=readFileSync(resolve(repository,source.path));expect(createHash("sha256").update(bytes).digest("hex")).toBe(source.sha256);}
  const atlas=readFileSync(resolve(repository,"docs/truth/CAPABILITY_ATLAS_V2.yaml"),"utf8");const atlasIds=[...atlas.matchAll(/^  - capability_id: "([^"]+)"/gm)].map(match=>match[1]);
  const mapping=JSON.parse(readFileSync(resolve(repository,"config/capability-map.v1.json"),"utf8"));
  expect(CAPABILITY_CATALOG.entries.map(entry=>entry.atlas.capability_id)).toEqual(atlasIds);
  for(const entry of CAPABILITY_CATALOG.entries)expect(entry.implementation).toEqual(mapping.capabilities.find((item:{capability_id:string})=>item.capability_id===entry.atlas.capability_id));
 });
 it("keeps future formal details available while refusing an unimplemented execution",async()=>{
  bridge.call.mockResolvedValue({capabilities:[]});const navigate=vi.fn();render(<CanonicalCapabilitiesSpace onNavigate={navigate}/>);
  await userEvent.setup().click(screen.getByText(/空间记忆与沉浸学习/,{selector:".capability-family-name"}));
  await userEvent.setup().click(screen.getByRole("button",{name:/空间记忆与沉浸学习.*查看规划/}));
  expect(screen.getByRole("article",{name:"能力详情"})).toHaveTextContent("完整能力尚未接入");expect(screen.queryByRole("button",{name:"当前执行入口尚未提供"})).toBeNull();expect(screen.getByText(/供体映射未建立/)).toBeInTheDocument();expect(navigate).not.toHaveBeenCalled();
  expect(bridge.call).not.toHaveBeenCalled();
 });
 it("separates observed handshake/permissions from implementation declaration and routes only a real UI",async()=>{
  bridge.call.mockImplementation(async(_op:string,p:{body:{scope:string,operations:string[]}})=>{const snapshot=scopedReadiness(p.body);snapshot.operations.forEach(row=>{row.permission="DISABLED";row.reasons=["CAPABILITY_DISABLED"];});return snapshot;});const navigate=vi.fn();render(<><CanonicalCapabilitiesSpace onNavigate={navigate}/><DiagnosticConsole/></>);
  await userEvent.setup().click(screen.getByText(/AI 学习资产与受控调用/,{selector:".capability-family-name"}));
  await userEvent.setup().click(screen.getByRole("button",{name:/AI 学习资产与受控调用.*查看详情/}));await screen.findByText(/已读取当前视图/);
  const permission = screen.getByText("查看各项权限 · 1 项已禁用", {selector:"summary"});
  expect(permission).toBeVisible();
  expect(screen.getByRole("article",{name:"能力详情"})).not.toHaveTextContent(/"health"|连接状态未知/);
  await userEvent.setup().click(permission);
  expect(screen.getByText(/· 权限已禁用/)).toBeVisible();
  await userEvent.setup().click(screen.getByRole("button",{name:/能力运行详细信息/}));
  const observed=JSON.parse(screen.getByLabelText("诊断控制台").querySelector("pre")!.textContent!);
  expect(observed).toMatchObject({enabled:false,health:"UNKNOWN",qualification:"UNVERIFIED",reasons:["CAPABILITY_DISABLED"]});
  await userEvent.setup().click(screen.getByRole("button",{name:"打开当前产品入口"}));expect(navigate).toHaveBeenCalledWith("vault");
 });
 it("preserves the formal directory when current health is unavailable",async()=>{
  bridge.call.mockImplementation(async()=>{throw new Error("unavailable");});await act(async()=>{render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} selectedCapabilityId="CAP-0050"/>);});
  expect(screen.getByRole("status")).toHaveTextContent("显示未知");await userEvent.setup().click(screen.getByRole("tab",{name:"目录与搜索"}));expect(document.querySelectorAll("button[data-entry-id]")).toHaveLength(CAPABILITY_CATALOG.entries.length);
 });
 it("prioritizes purpose, truthful status and next action while retaining implementation evidence behind disclosure",async()=>{
  render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} selectedCapabilityId="CAP-0080"/>);
  const details=screen.getByRole("article",{name:"能力详情"});
  const summary=within(details).getByText("实现与来源详情"),disclosure=summary.closest("details")!;
  expect(disclosure).not.toHaveAttribute("open");
  expect(within(details).getByText(/^执行前提：/)).not.toBeVisible();
  expect(within(details).getByText(/^所需验收证据：/)).not.toBeVisible();
  expect(within(details).getByText(/供体映射未建立/)).not.toBeVisible();
  const next=within(details).getByText(/^下一步：/);
  expect(next).toBeVisible();
    expect(next).toHaveTextContent(/尚未|暂未|不能使用/);
    expect(next).not.toHaveTextContent(/合同|契约|入口映射|实施包|资格|回执/);
  expect(next.compareDocumentPosition(disclosure)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(details).getByText("完整能力尚未接入",{exact:false})).toBeVisible();
  expect(within(details).getByText("当前执行入口尚未提供")).toBeVisible();
  expect(within(details).queryByRole("button",{name:"当前执行入口尚未提供"})).toBeNull();
  expect(within(details).getByRole("region",{name:"设计细项与独立证据"})).toBeVisible();
  await userEvent.setup().click(summary);
  expect(disclosure).toHaveAttribute("open");
  expect(within(details).getByText(/^执行前提：/)).toBeVisible();
  expect(within(details).getByText(/^所需验收证据：/)).toBeVisible();
  expect(within(details).getByText(/供体映射未建立/)).toBeVisible();
  expect(bridge.call).not.toHaveBeenCalled();
 });
});

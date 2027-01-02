import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CanonicalCapabilitiesSpace } from "../spaces/CanonicalCapabilitiesSpace";
import { scopedReadiness } from "../test/fixtures/readiness";
import { readScopedReadiness } from "../api/scopedReadiness";
import { findUiPage } from "../presentation/uiPages";
import { UI_CAPABILITY_INTENT } from "../presentation/uiCapabilityIntent";
import { capabilityDetailText } from "../presentation/capabilityCenter";
const bridge = vi.hoisted(() => ({call: vi.fn()}));
vi.mock("../api/core", () => ({coreCommand: bridge.call}));
describe("capability center uses existing identities without inventing runtime availability", () => {
  beforeEach(() => { bridge.call.mockReset(); bridge.call.mockImplementation(async (_: string, p: any) => scopedReadiness(p.body)); });
  it("labels only actual destinations, and opens details before any page", async () => {
    const user = userEvent.setup(), onNavigate = vi.fn(), onOpenPage = vi.fn();
    const { rerender } = render(<CanonicalCapabilitiesSpace onNavigate={onNavigate}/>);
    await user.click(screen.getByText(/LER 视觉教学与课件/,{selector:".capability-family-name"}));
    const course = () => screen.getByRole("button", { name: /LER 视觉教学与课件.*查看详情/ });
    expect(course()).toHaveTextContent("查看详情");
    expect(course().closest("li")).toHaveTextContent("暂无产品入口");
    expect(screen.queryByText("显示 16 / 16 个能力族")).toBeNull();
    await user.click(screen.getByRole("button", {name:"扩展能力"}));
    expect(screen.getByText("显示 1 / 16 个能力族")).toBeVisible();
    rerender(<CanonicalCapabilitiesSpace onNavigate={onNavigate} onOpenPage={onOpenPage}/>);
    expect(course().closest("li")).toHaveTextContent("有入口 · 运行待核对");
    await user.click(course());
    expect(onOpenPage).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button",{name:"打开当前产品入口"}));
    expect(onOpenPage).toHaveBeenCalledWith("07");
    expect(onNavigate).not.toHaveBeenCalled();
    // Opening an actual detail may read its scoped permissions, but never loads a model.
    expect(bridge.call.mock.calls).toEqual([["operation_readiness", {body:{
      scope:"view:CAP-0060",operations:["course.general","course.openmaic.outline-model"],
    }}]]);
  });
  it("filters the existing catalog, keeps future details and never installs or probes during browsing", async () => {
    render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()}/>); const user = userEvent.setup();
    expect(document.querySelectorAll("button[data-entry-id]")).toHaveLength(16);
    await user.click(screen.getByRole("button", {name:"内置能力"}));
    expect(document.querySelectorAll("button[data-entry-id]")).toHaveLength(9);
    await user.click(screen.getByRole("button", {name:"扩展能力"}));
    expect(document.querySelectorAll("button[data-entry-id]")).toHaveLength(1);
    expect(screen.getByRole("button", {name:/LER 视觉教学与课件/})).toHaveTextContent("可选适配器");
    await user.click(screen.getByRole("button", {name:"未来规划"}));
    expect(document.querySelectorAll("button[data-entry-id]")).toHaveLength(6);
    await user.type(screen.getByLabelText("查找能力"), "CAP-0080");
    expect(document.querySelectorAll("button[data-entry-id]")).toHaveLength(1);
    await user.click(screen.getByRole("button", {name:/空间记忆与沉浸学习/}));
    await waitFor(()=>expect(screen.getByRole("heading",{name:"空间记忆与沉浸学习"})).toHaveFocus());
    expect(screen.queryByRole("button",{name:"当前执行入口尚未提供"})).toBeNull();
    expect(bridge.call).not.toHaveBeenCalled();
  });
  it("shows the complete 16-family / 186-item authored blueprint without promoting unknown child evidence", async () => {
    render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()}/>); const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "全部设计细项" }));
    expect(document.querySelectorAll("button[data-entry-id]")).toHaveLength(16);
    const previews = [...document.querySelectorAll(".capability-design-preview")];
    expect(previews).toHaveLength(16);
    expect(previews.flatMap(preview => [...preview.querySelectorAll("li")])).toHaveLength(186);
    for (const [id, items] of Object.entries(UI_CAPABILITY_INTENT)) {
      const card = document.querySelector(`button[data-entry-id="${id}"]`)!.closest("li")!;
      expect([...card.querySelectorAll(".capability-design-preview li")].map(item => item.textContent)).toEqual(items.map(capabilityDetailText));
      expect(card).toHaveTextContent("独立证据未核验");
    }
    expect(bridge.call).not.toHaveBeenCalled();
  });
  it("previews matching child intentions before opening details and lets future browsing include partially implemented families", async () => {
    render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()}/>); const user = userEvent.setup();
    await user.type(screen.getByLabelText("查找能力"), "VR");
    const matching = screen.getByRole("region", { name: "空间记忆与沉浸学习匹配的设计细项" });
    expect(matching).toHaveTextContent("VR"); expect(matching).toHaveTextContent("独立证据未核验");
    await user.clear(screen.getByLabelText("查找能力"));
    await user.click(screen.getByRole("button", { name: "未来规划" }));
    expect(screen.queryByRole("button", { name: "查看全部设计蓝图" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "全部设计细项" }));
    const cards = within(screen.getByRole("region", { name: "能力列表" })).getAllByRole("button", { name: /条设计细项/ });
    expect(cards).toHaveLength(16); expect(bridge.call).not.toHaveBeenCalled();
  });
  it("labels donor usability as historical and limits role observations to the selected capability", async () => {
    render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} selectedCapabilityId="CAP-0020"/>);
    await screen.findByText(/已读取当前视图/);
    expect(screen.getAllByText(/历史可用登记/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/当前可用：/)).not.toBeInTheDocument();
    expect(screen.getByRole("heading",{name:"多格式转换"})).toBeInTheDocument();
    expect(screen.queryByText(/当前 Core 登记/)).not.toBeInTheDocument();
    expect(screen.queryByRole("region",{name:"模型与工具职责"})).toBeNull();
    expect(bridge.call.mock.calls.every(([,arg])=>!arg?.body?.operations.includes("machine.answer"))).toBe(true);
  });
  it("opens an existing course page through the guarded callback and keeps partial model configuration separate", async () => {
    const open=vi.fn(),navigate=vi.fn();const view=render(<CanonicalCapabilitiesSpace onNavigate={navigate} onOpenPage={open} selectedCapabilityId="CAP-0060"/>);
    await userEvent.setup().click(screen.getByRole("button",{name:"打开当前产品入口"}));
    expect(open).toHaveBeenCalledWith("07");expect(navigate).not.toHaveBeenCalled();
    view.rerender(<CanonicalCapabilitiesSpace onNavigate={navigate} onOpenPage={open} selectedCapabilityId="CAP-0150"/>);
    expect(screen.queryByRole("button",{name:"当前执行入口尚未提供"})).toBeNull();
    await userEvent.setup().click(screen.getByRole("button",{name:"查看现有模型配置"}));
    expect(open).toHaveBeenLastCalledWith("19");
  });
  it.each([["CAP-0060", "07"], ["CAP-0090", "05"], ["CAP-0120", "19"]])("keeps %s next-step guidance consistent with its page entry", async (id, page) => {
    const open=vi.fn();render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} onOpenPage={open} selectedCapabilityId={id}/>);
    expect(screen.queryByText(/尚未关联可打开的产品动作入口/)).not.toBeInTheDocument();
    expect(screen.getByText(/进入对应页面操作，处理结果请在该页面确认/)).toBeInTheDocument();
    expect(screen.getByRole("button",{name:"打开当前产品入口"}).parentElement).toHaveTextContent(findUiPage(page)!.label);
    await userEvent.setup().click(screen.getByRole("button", {name:"打开当前产品入口"}));
    expect(open).toHaveBeenCalledWith(page);
  });
  it("P18 opens data and backup settings without starting a backup or restore", async () => {
    const open = vi.fn(), settings = vi.fn(), navigate = vi.fn();
    render(<CanonicalCapabilitiesSpace selectedCapabilityId="CAP-0140" onNavigate={navigate}
      onOpenPage={open} onSettingsSection={settings}/>);
    const entry = screen.getByRole("button", {name:"打开当前产品入口"});
    expect(entry.parentElement).toHaveTextContent("数据与备份");
    await userEvent.setup().click(entry);
    expect(settings.mock.calls).toEqual([["workspace"]]);
    expect(open).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(bridge.call).not.toHaveBeenCalled();
  });
  it.each([
    ["CAP-0020", false], ["CAP-0030", false],
    ["CAP-0050", true], ["CAP-0060", true], ["CAP-0110", true],
  ] as const)("P18 opens workspace controls for %s and only offers applicable model settings", async (id, usesModel) => {
    const user = userEvent.setup(), open = vi.fn(), settings = vi.fn(), navigate = vi.fn();
    render(<CanonicalCapabilitiesSpace selectedCapabilityId={id} onNavigate={navigate}
      onOpenPage={open} onSettingsSection={settings}/>);
    await screen.findByText(/已读取当前视图/);
    const detail = within(screen.getByRole("article", {name:"能力详情"}));
    await user.click(detail.getByText(/^查看各项权限/, {selector:"summary"}));
    await user.click(detail.getByRole("button", {name:"接入来源与运行设置"}));
    expect(open.mock.calls).toEqual([["15"]]);
    expect(settings).not.toHaveBeenCalled();
    if (usesModel) {
      await user.click(detail.getByRole("button", {name:"模型与连接"}));
      expect(settings.mock.calls).toEqual([["models"]]);
    } else {
      expect(detail.queryByRole("button", {name:"模型与连接"})).toBeNull();
    }
    expect(navigate).not.toHaveBeenCalled();
    expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["operation_readiness"]);
  });
  it("disables model configuration when the host has no page callback instead of opening the catalog again", async () => {
    const navigate=vi.fn();render(<CanonicalCapabilitiesSpace onNavigate={navigate} selectedCapabilityId="CAP-0150"/>);
    const button=screen.getByRole("button", {name:/^查看现有模型配置/});
    expect(button).toBeDisabled();
    await userEvent.setup().click(button);
    expect(navigate).not.toHaveBeenCalled();
    expect(button).toHaveAttribute("title", "当前无法打开模型设置页面");
  });
  it.each(["resolve", "reject"])("ignores a late old-scope %s and clears old failure while reading a new scope", async mode => {
    let finish!: (v: unknown) => void, fail!: (v: unknown) => void;
    bridge.call.mockImplementationOnce(() => new Promise((resolve, reject) => { finish=resolve; fail=reject; }));
    const view = render(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} selectedCapabilityId="CAP-0050"/>);
    view.rerender(<CanonicalCapabilitiesSpace onNavigate={vi.fn()} selectedCapabilityId="CAP-0020"/>);
    await screen.findByText(/已读取当前视图/);
    await act(async () => { if(mode === "resolve") finish(scopedReadiness({scope:"view:CAP-0050",operations:["machine.answer"]})); else fail(new Error("late failure")); });
    expect(screen.queryByText(/读取失败/)).not.toBeInTheDocument();
    expect(screen.getByRole("heading",{name:"多格式转换"})).toBeInTheDocument();
    expect(screen.getAllByText(/· 权限(允许|未知|已禁用)/,{selector:"li"})).toHaveLength(13);
    const user=userEvent.setup(), observedCalls=bridge.call.mock.calls.length;
    await user.click(screen.getByRole("tab",{name:"目录与搜索"}));
    expect(screen.queryByRole("button",{name:"刷新当前健康与权限"})).toBeNull();
    expect(screen.queryByText(/已读取当前视图/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab",{name:"能力详情"}));
    const detail=screen.getByRole("article",{name:"能力详情"});
    expect(await within(detail).findByText(/已读取当前视图/)).toBeVisible();expect(bridge.call.mock.calls).toHaveLength(observedCalls);
    bridge.call.mockRejectedValueOnce(new Error("current failure"));
    await user.click(within(detail).getByRole("button",{name:"刷新当前健康与权限"}));await within(detail).findByText(/读取失败，显示未知/);
    const failedCalls=bridge.call.mock.calls.length;
    await user.click(screen.getByRole("tab",{name:"目录与搜索"}));
    expect(screen.queryByRole("button",{name:"刷新当前健康与权限"})).toBeNull();expect(screen.queryByText(/读取失败，显示未知/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab",{name:"能力详情"}));
    const restored=screen.getByRole("article",{name:"能力详情"});
    expect(await within(restored).findByText(/读取失败，显示未知/)).toBeVisible();expect(bridge.call.mock.calls).toHaveLength(failedCalls);
    bridge.call.mockImplementationOnce(() => new Promise(()=>{}));
    await user.click(within(restored).getByRole("button",{name:"刷新当前健康与权限"}));
    expect(screen.queryByText(/读取失败，显示未知/)).not.toBeInTheDocument();
    expect(within(restored).getByText(/正在读取所选能力/)).toBeInTheDocument();
  });
});

describe("readiness rejects malformed, stale or out-of-scope permission observations", () => {
  const query = {scope:"view:CAP-0050",operations:["machine.answer"]};
  it.each(["nan", "infinity", "unsafe", "expired row", "fractional row", "wrong scope", "duplicate", "wrong operation", "invented ready connection", "missing field", "future observed", "invalid enum"])("rejects %s", mode => {
    const snapshot: any = scopedReadiness(query, 1000, 30000);
    if(mode === "nan") snapshot.expires_at_ms=NaN;
    if(mode === "infinity") snapshot.expires_at_ms=Infinity;
    if(mode === "unsafe") snapshot.expires_at_ms=Number.MAX_SAFE_INTEGER+1;
    if(mode === "expired row") snapshot.operations[0].expires_at_ms=999;
    if(mode === "fractional row") snapshot.operations[0].expires_at_ms=1001.5;
    if(mode === "wrong scope") snapshot.scope="other";
    if(mode === "duplicate") snapshot.operations.push({...snapshot.operations[0]});
    if(mode === "wrong operation") snapshot.operations[0].operation="image.ocr";
    if(mode === "invented ready connection") snapshot.operations[0].connection="READY";
    if(mode === "missing field") delete snapshot.operations[0].dependencies;
    if(mode === "future observed") snapshot.observed_at_ms=1002;
    if(mode === "invalid enum") snapshot.operations[0].permission="YES";
    expect(() => readScopedReadiness(snapshot,query.scope,query.operations,1001)).toThrow();
  });
  it("uses the earliest scoped row expiry and keeps permission distinct from connection and qualification", () => {
    const snapshot = scopedReadiness(query,1000);snapshot.operations[0].expires_at_ms=2000;
    const result=readScopedReadiness(snapshot,query.scope,query.operations,1001);
    expect(result.expiresAt).toBe(2000);expect(result.snapshot.operations[0]).toMatchObject({permission:"ENABLED",connection:"UNKNOWN",qualification:"UNVERIFIED"});
  });
});

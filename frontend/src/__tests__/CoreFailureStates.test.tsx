// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ArchivedKnowledgeSpace as CanonicalKnowledgeSpace } from "./archive/ArchivedKnowledgeSpace";
import { CanonicalLearningSpace } from "../spaces/CanonicalLearningSpace";
import { CAPABILITY_CATALOG } from "../api/generated/capability-catalog";
import { CanonicalCapabilitiesSpace } from "../spaces/CanonicalCapabilitiesSpace";
import { ApiError } from "../api/client";
import { coreFailureReason, failureMessage } from "../presentation/labels";

const bridge = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));

function scopedReadiness(body:{scope:string;operations:readonly string[]}) {
 const expires=Date.now()+30_000;
 return {schema:"archeaxis.operation-readiness/v1",scope:body.scope,observed_at_ms:Date.now(),expires_at_ms:expires,aggregate:"UNVERIFIED",network_performed:false,models_loaded:false,execution_authorized:false,operations:body.operations.map(operation=>({operation,implementation:"IMPLEMENTED",dependencies:"AVAILABLE",connection:"UNKNOWN",qualification:"UNVERIFIED",permission:"ENABLED",status:"UNVERIFIED",reasons:["CONNECTION_NOT_PROBED","RUNTIME_QUALIFICATION_UNVERIFIED"],expires_at_ms:expires}))};
}

async function failSearch(error: unknown) {
  bridge.call.mockRejectedValueOnce(error);
  const user = userEvent.setup();
  render(<CanonicalKnowledgeSpace />);
  await user.type(screen.getByLabelText("搜索内容"), "样板");
  await user.click(screen.getByRole("button", { name: "搜索" }));
  return screen.findByText(/^(离线|冲突|权限|缺失|繁忙|不兼容|不可用)：/);
}

describe("UI-03 distinct failure states", () => {
  beforeEach(() => {
    bridge.call.mockReset();
  });

  it("clears an old capability failure only after a validated successful refresh", async () => {
    bridge.call.mockRejectedValueOnce(new ApiError(0, "offline", "offline"));
    const user = userEvent.setup();
    render(<CanonicalCapabilitiesSpace onNavigate={() => {}} selectedCapabilityId="CAP-0050" />);
    await screen.findByText(/^离线：/);
    const observedCalls=bridge.call.mock.calls.length;
    await user.click(screen.getByRole("tab", { name: "目录与搜索" }));
    expect(screen.queryByRole("button", { name: "刷新当前健康与权限" })).toBeNull();
    expect(screen.queryByText(/^离线：/)).not.toBeInTheDocument();
    expect(screen.queryByText("权限读取失败，显示未知。")).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "能力详情" }));
    const detail=screen.getByRole("article",{name:"能力详情"});
    expect(await within(detail).findByText(/^离线：/)).toBeVisible();expect(bridge.call.mock.calls).toHaveLength(observedCalls);
    const refresh=within(detail).getByRole("button", {name:"刷新当前健康与权限"});
    bridge.call.mockResolvedValueOnce(scopedReadiness({scope:"view:CAP-0050",operations:CAPABILITY_CATALOG.entries.find(entry=>entry.atlas.capability_id==="CAP-0050")!.implementation.runtime_capabilities}));
    await user.click(refresh);
    await screen.findByText("已读取当前视图权限，不加载模型。");
    expect(screen.queryByText(/^离线：/)).not.toBeInTheDocument();
    expect(within(detail).getAllByRole("status")).toHaveLength(1);
    bridge.call.mockRejectedValueOnce(new ApiError(403, "denied", "unauthorized"));
    await user.click(refresh);
    await screen.findByText(/^权限：/);
    bridge.call.mockResolvedValueOnce({...scopedReadiness({scope:"view:CAP-0050",operations:["machine.answer"]}),scope:"other-view"});
    await user.click(refresh);
    await screen.findByText("权限读取失败，显示未知。");
    expect(screen.queryByText(/^权限：/)).not.toBeInTheDocument();
    expect(screen.queryByText("已读取当前视图权限，不加载模型。")).not.toBeInTheDocument();
    expect(within(detail).getAllByRole("status")).toHaveLength(1);
  });

  it.each([
    [new ApiError(0, "请在本地桌面应用打开此内容。", "offline"), "离线"],
    [new ApiError(409, "版本已变化，请保留当前草稿并重新读取。", "unavailable"), "冲突"],
    [new ApiError(403, "本地核心拒绝了此操作的身份。", "unauthorized"), "权限"],
    [new ApiError(404, "本地核心找不到 search 所需的对象。", "unavailable"), "缺失"],
    [new ApiError(429, "本地核心繁忙，请稍后重试。", "unavailable"), "繁忙"],
    [new ApiError(502, "本地核心未能完成 search（502）。", "incompatible"), "不兼容"],
  ])("names a %s failure as %s without dropping the generic sentence", async (error, label) => {
    const found = await failSearch(error);
    expect(found.textContent).toContain(label);
    expect(await screen.findByText("搜索失败，请重试。不会将失败显示为空结果。")).toBeInTheDocument();
    expect(found.textContent).not.toMatch(/\d{3}/);
    expect(found.textContent).not.toMatch(/\/api|http|->/);
  });

  it("does not invent a reason when the failure is not one the Core contract describes", async () => {
    bridge.call.mockRejectedValueOnce(new Error("invalid search fields"));
    const user = userEvent.setup();
    render(<CanonicalKnowledgeSpace />);
    await user.type(screen.getByLabelText("搜索内容"), "样板");
    await user.click(screen.getByRole("button", { name: "搜索" }));
    expect(await screen.findByText("搜索失败，请重试。不会将失败显示为空结果。")).toBeInTheDocument();
    expect(screen.queryByText(/^(离线|冲突|权限|缺失|繁忙|不兼容|不可用)：/)).not.toBeInTheDocument();
  });

  it("keeps exactly one status live region so a supplementary reason cannot steal the announcement", async () => {
    bridge.call.mockRejectedValueOnce(new ApiError(409, "版本已变化，请保留当前草稿并重新读取。", "unavailable"));
    const user = userEvent.setup();
    render(<CanonicalKnowledgeSpace />);
    await user.type(screen.getByLabelText("搜索内容"), "样板");
    await user.click(screen.getByRole("button", { name: "搜索" }));
    await screen.findByText("搜索失败，请重试。不会将失败显示为空结果。");
    expect(await screen.findByText(/^冲突：/)).toBeInTheDocument();
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  // A classified reason is supplementary reading text: promoting it would make one failed read
  // announce twice. This is now the rule for every space page, not just the ones below — see the
  // page-level bound in LiveRegionBudget.test.tsx and the "keeps exactly one status live region"
  // case above.
  it.each([
    ["学习", () => render(<CanonicalLearningSpace />), new ApiError(404, "本地核心找不到 learning_items 所需的对象。", "unavailable"), /^缺失：/],
    ["全能力目录", () => render(<CanonicalCapabilitiesSpace onNavigate={() => {}} selectedCapabilityId="CAP-0050" />), new ApiError(429, "本地核心繁忙，请稍后重试。", "unavailable"), /^繁忙：/],
  ])("shows the classified reason on %s as plain text, not as a second announcement", async (_page, renderPage, error, pattern) => {
    bridge.call.mockRejectedValue(error);
    renderPage();
    const reason = await screen.findByText(pattern);
    expect(reason.hasAttribute("role")).toBe(false);
    expect(reason).toHaveClass("state-reason");
  });

  // The reason carries no role AND the page keeps exactly one live region: a page that owned several
  // regions for one failure would let a supplementary sentence steal the announcement, which is what
  // the knowledge-page case above already pins for a single surface.
  it.each([
    ["学习", () => render(<CanonicalLearningSpace />), new ApiError(404, "本地核心找不到 learning_items 所需的对象。", "unavailable")],
    ["全能力目录", () => render(<CanonicalCapabilitiesSpace onNavigate={() => {}} selectedCapabilityId="CAP-0050" />), new ApiError(429, "本地核心繁忙，请稍后重试。", "unavailable")],
  ])("leaves %s with exactly one status live region while the same read fails", async (_page, renderPage, error) => {
    bridge.call.mockRejectedValue(error);
    renderPage();
    await screen.findByText(/^缺失：|^繁忙：/);
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  it("keeps the legacy pages' 5xx wording while naming the classes they used to flatten", () => {
    expect(failureMessage(new ApiError(0, "local Core is offline", "offline"))).toMatch(/^离线：/);
    expect(failureMessage(new ApiError(403, "desktop write scope is unavailable", "unauthorized"))).toMatch(/^权限：/);
    expect(failureMessage(new ApiError(503, "workspace migration is in progress", "migrating"))).toMatch(/^迁移中：/);
    expect(failureMessage(new ApiError(503, "workspace migration is unavailable", "backend_starting"))).toMatch(/^正在启动：/);
    // A transport failure the Core contract does not describe keeps the established sentence.
    expect(failureMessage(new ApiError(500, "/workspace/api/v1/home -> 500", "unavailable"))).toBe(
      "本地数据暂时不可用，请稍后重试。",
    );
  });

  it("keeps the six classified reasons distinct, digit-free and free of transport detail", () => {
    const reasons = [
      new ApiError(0, "请在本地桌面应用打开此内容。", "offline"),
      new ApiError(409, "版本已变化，请保留当前草稿并重新读取。", "unavailable"),
      new ApiError(403, "本地核心拒绝了此操作的身份。", "unauthorized"),
      new ApiError(404, "本地核心找不到 document_restore 所需的对象。", "unavailable"),
      new ApiError(429, "本地核心繁忙，请稍后重试。", "unavailable"),
      new ApiError(502, "本地核心未能完成 document_draft（502）。", "incompatible"),
    ].map(coreFailureReason);

    expect(new Set(reasons).size).toBe(reasons.length);
    for (const reason of reasons) {
      expect(reason).not.toBeNull();
      expect(reason).not.toMatch(/\d/);
      expect(reason).not.toMatch(/\/api|https?:|->|_|\{|\}/);
      expect(reason).toMatch(/保留|重新读取|未改动|保持不变|未被替换|稍后重试|已停止/);
    }
    expect(coreFailureReason(new Error("invalid knowledge fields"))).toBeNull();
    expect(coreFailureReason(undefined)).toBeNull();
  });
});

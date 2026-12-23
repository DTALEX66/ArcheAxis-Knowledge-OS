// SIMULATED UI journeys; native FE24 installation/restart is a separate gate.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, act, cleanup, waitFor, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ModelConfigurationPanel } from "../components/ModelConfigurationPanel";
import { DiagnosticCenter } from "../components/DiagnosticConsole";
import { resetDiagnostics } from "../presentation/diagnostics";
import type { ModelConfiguration } from "../api/generated/model-configuration-contract";
const bridge = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));
let saved: ModelConfiguration;
beforeEach(() => {
  resetDiagnostics();
  saved = { schema: "archeaxis.model-configuration/v1", workspace_id: "a".repeat(32), restore_epoch: "initial", revision: 3,
    profiles: { local: { endpoint: "http://127.0.0.1:1234/v1", protocol: "openai", model: "chosen", credential_ref: null, max_tokens: 512, timeout_s: 20 } },
    bindings: [{ purpose: "answer", lane: "deep", profile_id: "local" }] };
  bridge.call.mockReset();
  bridge.call.mockImplementation(async (op: string, args: any) => {
    if (op === "model_configuration_get") return saved;
    if (op === "model_configuration_put") { saved = { ...args.body.configuration, revision: saved.revision + 1 }; return saved; }
    throw new Error(`Unexpected operation ${op}`);
  });
});
afterEach(() => { cleanup(); resetDiagnostics(); vi.unstubAllGlobals(); });
async function open() {
  const user = userEvent.setup(); render(<><ModelConfigurationPanel /><DiagnosticCenter/></>);
  await user.click(screen.getByRole("button", { name: "读取模型配置" }));
  const advanced=await screen.findByText(/高级配置/,{selector:"summary"});
  expect(advanced.closest("details")).toHaveAttribute("open");
  expect(await screen.findByLabelText("模型名称")).toBeVisible();return user;
}
async function originalDiagnostic(user:ReturnType<typeof userEvent.setup>, message:string) {
  expect(document.body.textContent).not.toContain(message);
  expect(screen.queryByRole("dialog",{name:"系统与诊断"})).toBeNull();
  const entry=screen.getByRole("button",{name:"查看诊断：模型连接错误"});
  expect(screen.getAllByRole("button",{name:/查看诊断.*模型连接/})).toHaveLength(1);
  await user.click(entry);
  const dialog=await screen.findByRole("dialog",{name:"系统与诊断"});
  expect(within(dialog).getByRole("region",{name:"诊断控制台"})).toHaveTextContent(message);
  await user.click(within(dialog).getByRole("button",{name:"关闭系统与诊断"}));
  await waitFor(()=>expect(entry).toHaveFocus());
}
describe("SIMULATED configuration read → diagnose → save → read", () => {
  it("uses the native directory command in the actual settings component without browser CORS", async()=>{
    const invoke=vi.fn().mockResolvedValue({schema:"archeaxis.local-model-inventory/v1",models:["chosen"],inference_status:"NOT_EXECUTED",loaded_status:"UNKNOWN"});
    const fetcher=vi.fn().mockRejectedValue(new TypeError("CORS blocked"));
    vi.stubGlobal("__TAURI__",{core:{invoke}});vi.stubGlobal("fetch",fetcher);
    const user=await open();await user.click(screen.getByRole("button",{name:"测试连接"}));await screen.findByText(/已找到模型，尚未测试回答/);
    expect(invoke).toHaveBeenCalledTimes(1);expect(fetcher).not.toHaveBeenCalled();
    expect(bridge.call.mock.calls.some(([op])=>op==="model_configuration_put")).toBe(false);
    expect(saved.profiles.local.model).toBe("chosen");
  });
  it("starts a new profile at LM Studio without overwriting existing profiles or bindings", async () => {
    const user = await open();
    await user.clear(screen.getByLabelText("配置名称"));
    await user.type(screen.getByLabelText("配置名称"), "new-local");
    expect(screen.getByLabelText("本地服务地址")).toHaveValue("http://127.0.0.1:1234/v1");
    expect(screen.getByLabelText("协议")).toHaveValue("openai");
    expect(screen.getByLabelText("模型名称")).toHaveValue("");
    expect(saved.profiles.local.model).toBe("chosen");
    expect(saved.bindings).toEqual([{ purpose: "answer", lane: "deep", profile_id: "local" }]);
    expect(bridge.call.mock.calls.every(([op]) => op === "model_configuration_get")).toBe(true);
  });
  it.each([
    ["openai", "http://127.0.0.1:1234/v1", "/v1/models", { data: [{ id: "chosen" }] }],
    ["openai", "http://127.0.0.1:1234/v1/", "/v1/models", { data: [{ id: "chosen" }] }],
    ["openai", "http://127.0.0.1:1234", "/v1/models", { data: [{ id: "chosen" }] }],
    ["ollama", "http://127.0.0.1:11434/", "/api/tags", { models: [{ name: "chosen" }] }],
  ])("diagnoses %s at %s and preserves bindings", async (protocol, endpoint, path, inventory) => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(inventory), { status: 200, headers: {"Content-Type":"application/json"} })); vi.stubGlobal("fetch", fetcher);
    const user = await open(); await user.selectOptions(screen.getByLabelText("协议"), protocol as string);
    await user.clear(screen.getByLabelText("本地服务地址")); await user.type(screen.getByLabelText("本地服务地址"), endpoint as string);
    await user.click(screen.getByRole("button", { name: "测试连接" })); await screen.findByText(/已找到模型，尚未测试回答/);
    expect(fetcher.mock.calls[0][0]).toBe(new URL(path as string, endpoint as string).href);
    expect(fetcher.mock.calls[0][1]).toMatchObject({ credentials: "omit", redirect: "error" });
    expect(bridge.call.mock.calls.some(([op]) => op === "model_configuration_put")).toBe(false);
    const save=screen.getByRole("button", { name:"保存配置与用途绑定" });
    if(saved.profiles.local.protocol===protocol&&saved.profiles.local.endpoint===endpoint)expect(save).toBeDisabled();
    const timeout=screen.getByLabelText("超时秒数");
    const amendedTimeout=Number((timeout as HTMLInputElement).value)+1;
    fireEvent.change(timeout,{target:{value:String(amendedTimeout)}});
    expect(save).toBeEnabled();
    await user.click(save); await screen.findByText(/已保存版本 4/);
    await user.click(screen.getByRole("button", { name: "读取模型配置" }));
    expect(screen.getByLabelText("超时秒数")).toHaveValue(amendedTimeout);
    const expectedEndpoint = protocol === "openai" && endpoint === "http://127.0.0.1:1234"
      ? "http://127.0.0.1:1234/v1" : (endpoint as string).replace(/\/+$/, "");
    expect(screen.getByLabelText("本地服务地址")).toHaveValue(expectedEndpoint);
    expect(saved.profiles.local.endpoint).toBe(expectedEndpoint);
    expect(screen.getByLabelText("AI 回答 / 深度")).toHaveValue("local");
    expect(saved.profiles.local.protocol).toBe(protocol);
  });
  it.each([null, { data: {} }, { data: [{ id: "" }] }, { models: [] }])("rejects malformed inventory %j", async inventory => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(inventory), { status: 200, headers: {"Content-Type":"application/json"} }))); const user = await open();
    await user.click(screen.getByRole("button", { name: "测试连接" })); await screen.findByText(/响应格式不正确/);
    expect(screen.queryByText(/已找到模型，尚未测试回答/)).toBeNull();
  });
  it("retains input after HTTP failure and supports retry", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValue(new Response(JSON.stringify({ data: [{ id: "unsaved" }] }), {status:200}));
    vi.stubGlobal("fetch", fetcher); const user = await open();
    await user.clear(screen.getByLabelText("模型名称")); await user.type(screen.getByLabelText("模型名称"), "unsaved");
    await user.click(screen.getByRole("button", { name: "测试连接" })); await screen.findByText(/本地数据暂时不可用/);
    expect(screen.getByLabelText("模型名称")).toHaveValue("unsaved");
    expect(saved.profiles.local.model).toBe("chosen");
    await originalDiagnostic(user,"目录读取失败：HTTP 503");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(bridge.call.mock.calls.some(([op])=>op==="model_configuration_put")).toBe(false);
    await user.click(screen.getByRole("button", { name: "测试连接" })); await screen.findByText(/已找到模型，尚未测试回答/);
  });
  it("does not claim an absent configured model is available", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ id: "different" }] }), {status:200})));
    const user = await open(); await user.click(screen.getByRole("button", { name: "测试连接" }));
    await screen.findByText(/所选模型不在目录中/);
  });
  it("discards a late diagnosis after a profile edit", async () => {
    let resolve!: (value: unknown) => void;
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(done => { resolve = done; })));
    const user = await open(); await user.click(screen.getByRole("button", { name: "测试连接" }));
    await user.clear(screen.getByLabelText("模型名称")); await user.type(screen.getByLabelText("模型名称"), "changed");
    await act(async () => { resolve(new Response(JSON.stringify({ data: [{ id: "chosen" }] }), {status:200})); });
    expect(screen.queryByText(/已找到模型，尚未测试回答|连接成功/)).toBeNull();
    expect(screen.getByRole("button", { name: "测试连接" })).toBeEnabled();
  });
  it.each(["https://example.com/v1", "http://localhost:1234/v1", "http://user:pass@127.0.0.1:1234/v1", "http://127.0.0.1:1234/v1?key=value"])("rejects unsupported destination %s before networking", async endpoint => {
    const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher); saved.profiles.local.endpoint = endpoint;
    const user = await open(); await user.click(screen.getByRole("button", { name: "测试连接" }));
    await screen.findByText(/只支持这台电脑的本地服务地址.*不要填用户名、密码或查询参数/);
    await originalDiagnostic(user,"连接诊断仅支持无凭据、无查询参数的 HTTP 数值 loopback 地址。");
    expect(fetcher).not.toHaveBeenCalled();
    expect(saved.profiles.local.endpoint).toBe(endpoint);
    expect(bridge.call.mock.calls.some(([op])=>op==="model_configuration_put")).toBe(false);
  });
});


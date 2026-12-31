import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ModelConfiguration, ModelProviderConnection } from "../api/generated/model-configuration-contract";
import { ModelConfigurationPanel } from "../components/ModelConfigurationPanel";
import { StructuredModelConnection } from "../components/StructuredModelConnection";
import { chooseRadix } from "../test/chooseRadix";
import { candidateForPurpose, changeMainModel } from "../runtime/modelPurposeCategories";
import { numericModelEndpoint, validConfigurationCredentials } from "../runtime/modelConnectionPolicy";
import { fillLocalBindings, IncompatibleLocalModel, localOption, lmStudio } from "../runtime/lmStudioPreset";

const bridge = vi.hoisted(() => vi.fn());
vi.mock("../api/core", () => ({ coreCommand: bridge }));
const ref = "aak_cred_" + "b".repeat(32);
const legacy = { endpoint: lmStudio.endpoint, protocol: "openai" as const, model: "chat", max_tokens: 512, timeout_s: 30, credential_ref: null };
const initial: ModelConfiguration = {
  schema: "archeaxis.model-configuration/v1", workspace_id: "a".repeat(32), revision: 3, restore_epoch: "initial",
  profiles: { legacy }, bindings: [],
};

function model(changes: Partial<ModelProviderConnection> = {}): ModelConfiguration {
  const provider: ModelProviderConnection = {
    name: "Synthetic", destination: "self_hosted", protocol: "openai-buffered", auth: "none",
    credential_ref: null, endpoint: "http://192.168.10.8:8000/v1", ...changes,
  };
  const { endpoint, protocol, credential_ref } = provider;
  return {
    ...initial, bindings: [], profiles: { legacy, test: { ...legacy, model: "test", endpoint, protocol, credential_ref, max_tokens: 4096, timeout_s: 120 } },
    providers: { p: provider }, options: { test: { provider_id: "p", name: "Test", context_tokens: 8192,
      concurrency: 1, parameters: {}, capabilities: ["text"] } },
  };
}

function vectors() {
  const config = model({ destination: "local", protocol: "openai", endpoint: lmStudio.endpoint });
  config.options!.test.capabilities = ["embedding", "rerank"];
  return config;
}

beforeEach(() => {
  bridge.mockReset();
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("No network allowed")));
  vi.stubGlobal("__TAURI__", undefined);
});
afterEach(() => {
  expect(window.fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

it("allows canonical numeric LAN endpoints only, independently of the loopback route", () => {
  for (const endpoint of [
    "http://10.0.0.1:80", "https://172.16.0.1:443/v1", "http://172.31.255.255:65535",
    "http://192.168.1.10:5000", "http://[fc00::1]:1234", "https://[FD00:a::2]:443/proxy/f-v_1",
  ]) {
    expect(numericModelEndpoint(endpoint, "self_hosted")).toBe(true);
    expect(numericModelEndpoint(endpoint, "local")).toBe(false);
    expect(validConfigurationCredentials(model({ endpoint }), {})).toBe(true);
  }
  for (const endpoint of [
    lmStudio.endpoint, "http://[::1]:1234", "http://172.15.3.1:5", "http://172.32.3.1:1",
    "http://127.0.0.2:1234", "https://service.invalid:443", "http://169.254.1.1:80",
    "http://[fe80::1]:5555", "http://[::ffff:10.0.0.1]:5555", "http://[fd00:::1]:4",
    "http://[fd00::1%2]:5", "http://010.0.0.1:1", "http://10.0.0.256:1", "http://10.1:2",
    "http://10.0.0.1", "http://10.0.0.1:0", "http://10.0.0.1:080", "http://10.0.0.1:65536",
    "http://a@10.0.0.1:5", "http://10.0.0.1:5/?s", "http://10.0.0.1:5/%2f", "http://10.0.0.1:1/v1/..",
  ]) expect(validConfigurationCredentials(model({ endpoint }), {}), endpoint).toBe(false);
});

it("does not allow forged anonymous registrations, wrong protocols or raw values through either credential field", () => {
  const secure = { endpoint: "https://10.0.0.1:443/v1", auth: "bearer" as const, credential_ref: ref };
  const cloud = { destination: "cloud" as const, endpoint: "https://service.synthetic.dev/v1" };
  expect(validConfigurationCredentials(model(secure), {})).toBe(true);
  expect(validConfigurationCredentials(model({ ...secure, ...cloud }), {})).toBe(true);
  for (const changes of [
    cloud, { ...cloud, auth: "bearer" as const }, { ...secure, credential_ref: "raw" }, { auth: "none" as const, credential_ref: ref },
    { ...secure, protocol: "anthropic" as const }, { ...secure, endpoint: "http://10.0.0.1:80" },
    { destination: "local" as const }, { protocol: "openai" as const },
  ]) expect(validConfigurationCredentials(model(changes), {})).toBe(false);
  const cfg = model();
  for (const provider of [{ protocol: "ollama" as const }, { endpoint: "http://10.0.0.2:5" }, { credential_ref: ref }]) {
    const profiles = { ...cfg.profiles, test: { ...cfg.profiles.test, ...provider } };
    expect(validConfigurationCredentials({ ...cfg, profiles }, cfg.profiles)).toBe(false);
  }
  expect(validConfigurationCredentials({ ...cfg, providers: {} }, cfg.profiles)).toBe(false);
  expect(validConfigurationCredentials({ ...cfg, options: {} }, {})).toBe(false);
  const unused = { ...cfg.providers!.p, credential_ref: "raw" };
  expect(validConfigurationCredentials({ ...cfg, providers: { ...cfg.providers, unused } }, {})).toBe(false);
});

const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
async function open(start: ModelConfiguration) {
  let current = start;
  bridge.mockImplementation(async (op, params) => {
    if (op === "model_configuration_get") return current;
    if (op !== "model_configuration_put") throw new Error("Unexpected command");
    current = { ...params.body.configuration, revision: params.body.expected_revision + 1 };
    return current;
  });
  render(<ModelConfigurationPanel/>);
  fireEvent.click(screen.getByText("读取模型配置"));
  await screen.findByText("自定义供应商与模型");
}

it("saves an anonymous LAN connection, reads it back separately and requires fresh external probe consent", async () => {
  await open(initial);
  fireEvent.click(screen.getByText("自定义供应商与模型"));
  change("服务位置", "self_hosted");
  expect(screen.queryByLabelText("使用此自建服务的授权凭证")).toBeNull();
  change("服务协议", "openai-buffered");
  for (const [label, value] of [
    ["供应商标识", "p"], ["供应商名称", "Synthetic"], ["模型配置标识", "test"], ["服务模型 ID", "test"], ["模型显示名称", "Test"],
    ["服务端点", "https://service.invalid:443"],
  ]) change(label, value);
  expect(screen.getByText("加入配置草稿")).toBeDisabled();
  change("服务端点", model().profiles.test.endpoint);
  const auth = screen.getByLabelText("使用此自建服务的授权凭证");
  fireEvent.click(auth);
  expect(screen.getByText("加入配置草稿")).toBeDisabled();
  expect(screen.queryByLabelText("写入新密钥")).toBeNull();
  fireEvent.click(auth);
  fireEvent.click(screen.getByText("加入配置草稿"));
  change("材料问答 / 快速", "test");
  expect(within(screen.getByLabelText("AI 回答 / 深度")).queryByRole("option", { name: "test" })).toBeNull();
  fireEvent.click(screen.getByText("保存配置与用途绑定"));
  await screen.findByText(/已保存版本 4/);
  const body = bridge.mock.calls[1][1].body;
  expect(body.expected_revision).toBe(3);
  expect(body.configuration.providers.p).toEqual(model().providers!.p);
  expect(body.configuration.bindings).toEqual([{ purpose: "material", lane: "fast", profile_id: "test" }]);
  fireEvent.click(screen.getByText("读取模型配置"));
  await screen.findByText(/已读取版本 4/);
  await chooseRadix(screen.getByRole("combobox", { name: "配置范围" }), "本地配置");
  expect(within(screen.getByLabelText("选择配置")).queryByRole("option", { name: "test" })).toBeNull();
  await chooseRadix(screen.getByRole("combobox", { name: "配置范围" }), "自建配置");
  change("选择配置", "test");
  expect(screen.getByText("读取已保存连接目录")).toBeDisabled();
  fireEvent.click(screen.getByLabelText("确认本次检测连接已配置的自建服务"));
  expect(screen.getByText("读取已保存连接目录")).toBeEnabled();
  expect(screen.getByText("验证固定文本推理")).toBeDisabled();
  change("模型名称", "temporary");
  change("模型名称", "test");
  expect(screen.getByText("读取已保存连接目录")).toBeDisabled();
  expect(bridge.mock.calls.map(([op]) => op)).toEqual(["model_configuration_get", "model_configuration_put", "model_configuration_get"]);
});

it("guides users to the official account entry without launching login or listing any models", async () => {
  const invoke = vi.fn().mockResolvedValue({ schema: "archeaxis.chatgpt-registration/v1",
    inference: "NOT_EXECUTED", profiles: [], selected: null, models: null, revocation: null, first_grant: false });
  vi.stubGlobal("__TAURI__", { core: { invoke } });
  bridge.mockResolvedValueOnce(initial);
  render(<ModelConfigurationPanel/>);
  const read = screen.getByRole("button", { name: "读取模型配置" });
  expect(read).toHaveAccessibleDescription(/登录或断开 ChatGPT.*自定义供应商与模型.*官方账号授权/);
  fireEvent.click(read);
  const custom = await screen.findByRole("button", { name: "自定义供应商与模型" });
  expect(custom).toHaveAccessibleDescription(/官方账号授权.*登录或断开 ChatGPT/);
  fireEvent.click(custom);
  expect(invoke).not.toHaveBeenCalled();
  change("接入方式", "account");
  expect(await screen.findByText(/本机尚未登记 ChatGPT/)).toBeVisible();
  expect(invoke).toHaveBeenCalledExactlyOnceWith("chatgpt_account", { request: { operation: "status" } });
  expect(bridge.mock.calls.map(([op]) => op)).toEqual(["model_configuration_get"]);
});

it("does not attach a late secure-storage reply to another endpoint", async () => {
  let finish!: (value: string) => void;
  const invoke = vi.fn(() => new Promise<string>(resolve => { finish = resolve; }));
  vi.stubGlobal("__TAURI__", { core: { invoke } });
  render(<StructuredModelConnection profiles={{}} providers={{}} disabled={false} onAdd={vi.fn()} onCancel={vi.fn()}/>);
  change("服务端点", "https://first.invalid");
  change("写入新密钥", "synthetic");
  fireEvent.click(screen.getByText("写入本机安全存储"));
  change("服务端点", "https://second.invalid");
  await act(async () => finish(ref));
  expect(screen.getByLabelText("安全凭证引用")).toHaveValue("");
  expect(screen.getByText(/未绑定到新连接/)).toBeInTheDocument();
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("preserves a legacy index without offering it for new semantic searches or allowing an implicit migration", async () => {
  const cfg = vectors();
  cfg.bindings.push({ purpose: "embedding", lane: "fast", profile_id: "legacy" });
  await open(cfg);
  expect(screen.getByLabelText("向量嵌入 / 快速")).toHaveValue("legacy");
  expect(screen.getByLabelText("向量嵌入 / 快速")).toBeDisabled();
  expect(screen.getByLabelText("向量嵌入 / 快速")).toHaveAccessibleDescription(/此路线未适配.*迁移索引/);
  for (const field of ["模型名称", "本地服务地址", "最大输出 token", "超时秒数"]) {
    expect(screen.getByLabelText(field)).toHaveAttribute("readonly");
  }
  const deep = screen.getByLabelText("向量嵌入 / 深度");
  expect(within(deep).queryByRole("option", { name: "legacy" })).toBeNull();
  change("选择配置", "test");
  expect(screen.getByText("验证固定文本推理")).toBeDisabled();
  expect(screen.queryByLabelText(/允许本次固定合成文本推理/)).toBeNull();
  change("向量嵌入 / 深度", "test");
  expect(deep).toHaveAccessibleDescription(/保存后变更需迁移索引/);
  expect(bridge).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("保存配置与用途绑定"));
  await screen.findByText(/已保存版本 4/);
  expect(deep).toBeDisabled();
  expect(screen.getByLabelText("检索重排 / 深度")).toBeEnabled();
  expect(bridge.mock.calls[1][1].body.configuration.bindings).toEqual([
    ...cfg.bindings, { purpose: "embedding", lane: "deep", profile_id: "test" },
  ]);
});

it("requires declared local semantic capabilities and only shares an actually compatible text configuration", () => {
  const cfg = vectors();
  expect(candidateForPurpose(cfg, "test", "embedding")).toBe(true);
  expect(candidateForPurpose(cfg, "test", "rerank")).toBe(true);
  expect(candidateForPurpose(cfg, "legacy", "embedding")).toBe(false);
  expect(changeMainModel(cfg, "test", "fast", "add").bindings).toEqual([]);
  const selected = localOption(lmStudio, "test");
  const choices = { fast: selected.key, deep: selected.key };
  expect(() => fillLocalBindings(cfg, [selected], choices, false)).toThrow(IncompatibleLocalModel);
  expect(cfg.bindings).toEqual([]);
  cfg.profiles.second = { ...cfg.profiles.test };
  cfg.options!.second = { ...cfg.options!.test, capabilities: ["text"] };
  const assigned = fillLocalBindings(cfg, [selected], choices, false);
  expect(assigned.bindings).toHaveLength(8);
  expect(new Set(assigned.bindings.map(b => b.profile_id))).toEqual(new Set(["second"]));
  cfg.profiles.test.protocol = "ollama";
  cfg.providers!.p.protocol = "ollama";
  expect(candidateForPurpose(cfg, "test", "rerank")).toBe(false);
  expect(candidateForPurpose(cfg, "test", "embedding")).toBe(false);
  cfg.providers!.p.endpoint = cfg.profiles.test.endpoint = "http://[::1]:11434";
  expect(candidateForPurpose(cfg, "test", "embedding")).toBe(true);
});

it("labels configuration-only lanes and never credits a text probe to visual or retrieval tasks", async () => {
  const cfg = vectors();
  cfg.options!.test.capabilities = ["text", "embedding", "rerank", "vision"];
  for (const purpose of ["answer", "course", "vision", "embedding", "rerank"] as const) {
    for (const lane of ["fast", "deep"] as const) cfg.bindings.push({ purpose, lane, profile_id: "test" });
  }
  await open(cfg);
  change("选择配置", "test");
  bridge.mockResolvedValueOnce({ operation: "inference", profile_id: "test", revision: 3,
    status: "INFERENCE_PASSED", models: [], observed_model: "test", usage: null });
  fireEvent.click(screen.getByLabelText(/允许本次固定合成文本推理/));
  fireEvent.click(screen.getByText("验证固定文本推理"));
  await screen.findByText(/固定合成文本推理通过/);
  expect(screen.getByLabelText("AI 回答 / 快速")).toHaveAccessibleDescription(/固定文本检测通过/);
  expect(screen.getByLabelText("学习课程 / 快速")).toHaveAccessibleDescription("已配置 · 仅保存，课程生成使用深度通道");
  expect(screen.getByLabelText("学习课程 / 深度")).toHaveAccessibleDescription(/本用途业务未核/);
  for (const label of ["向量嵌入", "检索重排"]) {
    expect(screen.getByLabelText(label + " / 深度")).toHaveAccessibleDescription(/仅保存，全局语义搜索使用快速通道/);
    expect(screen.getByLabelText(label + " / 快速")).not.toHaveAccessibleDescription(/固定文本检测通过/);
  }
  expect(screen.getByLabelText("向量嵌入 / 快速")).toHaveAccessibleDescription(/向量计算未核/);
  expect(screen.getByLabelText("检索重排 / 快速")).toHaveAccessibleDescription(/重排未核/);
  expect(screen.getByLabelText("视觉理解 / 快速")).toHaveAccessibleDescription(/视觉推理未核/);
  expect(screen.getByLabelText("视觉理解 / 深度")).not.toHaveAccessibleDescription(/固定文本检测通过/);
  change("识别辅助 / 快速", ":disable");
  expect(screen.getByLabelText("识别辅助 / 快速")).toHaveAccessibleDescription(/独立识别不受影响/);
  expect(bridge.mock.calls.map(([op]) => op)).toEqual(["model_configuration_get", "model_configuration_probe"]);
});

it("reports retained per-lane transcription blocks and desktop-wide speech output blocks accurately", async () => {
  await open({ ...initial, speech: { asr: "installed", tts: "installed" }, routing: {
    main_models: [], rules: [
      { purpose: "speech_input", lane: "deep", assignment: "disabled" },
      { purpose: "speech_output", lane: "fast", assignment: "disabled" },
    ],
  } });
  expect(screen.getByText(/视频转写已禁用/)).toHaveTextContent("语音合成 · 已禁用");
  expect(screen.getByLabelText("本机语音合成")).toHaveValue("installed");
  expect(bridge).toHaveBeenCalledTimes(1);
});

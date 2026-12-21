import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { StrictMode } from "react";
import { createServer } from "node:http";
import { once } from "node:events";
import { transferableAbortController } from "node:util";
import userEvent from "@testing-library/user-event";
import { ModelConfigurationPanel } from "../components/ModelConfigurationPanel";

const core = vi.hoisted(() => vi.fn());
const httpFetch = globalThis.fetch;
vi.mock("../api/core", () => ({ coreCommand: core }));
const lm = "http://127.0.0.1:1234/v1";
const ollama = "http://127.0.0.1:11434";
const saved = { endpoint: lm, protocol: "openai", credential_ref: null, model: "old", max_tokens: 512, timeout_s: 20 };
const config = {
  schema: "archeaxis.model-configuration/v1", revision: 6, workspace_id: "a".repeat(32), restore_epoch: "initial",
  profiles: { saved }, bindings: [{ purpose: "answer", lane: "deep", profile_id: "saved" }],
};
const inventory = (...models: string[]) => ({
  schema: "archeaxis.local-model-inventory/v1", models, loaded_status: "UNKNOWN", inference_status: "NOT_EXECUTED",
});

beforeEach(() => {
  core.mockReset().mockImplementation(async (op, args) => {
    if (op === "model_configuration_get") return config;
    if (op === "model_configuration_put") return { ...args.body.configuration, revision: 7 };
    throw Error("unexpected operation");
  });
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(Error("No fallback allowed")));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("queries each saved numeric local service once, preserves same IDs across services and writes only selected routes", async () => {
  const custom = "http://[::1]:8042/v1";
  const profiles = {
    saved, alias: { ...saved, endpoint: "http://127.0.0.1:1234" },
    third: { ...saved, endpoint: custom },
    remote: { ...saved, endpoint: "https://cloud.invalid/v1", protocol: "openai-buffered" },
  };
  core.mockResolvedValueOnce({ ...config, profiles });
  const invoke = vi.fn(async (_op, { request }) => request.endpoint === custom ? inventory() : inventory("shared", "shared"));
  vi.stubGlobal("__TAURI__", { core: { invoke } });
  const user = userEvent.setup();
  render(<StrictMode><ModelConfigurationPanel/></StrictMode>);
  expect(invoke).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "一键查找" }));
  expect(await screen.findByText(/目录为空/)).toBeVisible();
  expect(invoke.mock.calls).toEqual([
    ["model_inventory_read", { request: { endpoint: lm, protocol: "openai" } }],
    ["model_inventory_read", { request: { endpoint: ollama, protocol: "ollama" } }],
    ["model_inventory_read", { request: { endpoint: custom, protocol: "openai" } }],
  ]);
  expect(core.mock.calls.map(([op]) => op)).toEqual(["model_configuration_get"]);
  const fast = screen.getByLabelText("快速模型");
  const deep = screen.getByLabelText("深度模型");
  expect(within(fast).getAllByRole("option", { name: /shared/ })).toHaveLength(2);
  expect(fast).toHaveValue("");
  await user.selectOptions(fast, within(fast).getByRole("option", { name: /shared.*Ollama/ }));
  await user.selectOptions(deep, within(deep).getByRole("option", { name: /shared.*LM Studio/ }));
  await user.click(screen.getByRole("button", { name: "保存所选模型与用途" }));
  const body = core.mock.calls[1][1].body;
  expect(body.expected_revision).toBe(6);
  expect(body.configuration).toMatchObject({ ...config, profiles, bindings: expect.arrayContaining(config.bindings) });
  for (const binding of body.configuration.bindings.slice(1)) {
    expect(body.configuration.profiles[binding.profile_id]).toMatchObject(binding.lane === "fast"
      ? { endpoint: ollama, protocol: "ollama", model: "shared" } : { endpoint: lm, protocol: "openai", model: "shared" });
  }
  expect(fetch).not.toHaveBeenCalled();
});

it("allows independent cancellation, keeps another directory live and ignores late results after manual edits", async () => {
  let late!: (result: unknown) => void;
  const invoke = vi.fn().mockImplementationOnce(() => new Promise(resolve => { late = resolve; }))
    .mockResolvedValue(inventory("current"));
  vi.stubGlobal("__TAURI__", { core: { invoke } });
  const user = userEvent.setup();
  render(<ModelConfigurationPanel/>);
  await user.click(screen.getByText("读取模型配置"));
  await user.click(screen.getByText("从本机目录选择模型"));
  expect(await screen.findByLabelText("快速模型")).toBeVisible();
  expect(invoke).toHaveBeenCalledTimes(2);
  await user.click(screen.getByRole("button", { name: /取消查找 LM Studio/ }));
  expect(screen.getByText(/已取消/)).toBeVisible();
  expect(screen.getByLabelText("快速模型")).toBeEnabled();
  await user.type(screen.getByLabelText("模型名称"), "-mine");
  await act(async () => late(inventory("late")));
  expect(screen.queryByLabelText("快速模型")).toBeNull();
  expect(screen.getByLabelText("模型名称")).toHaveValue("old-mine");
  expect(core.mock.calls.map(([op]) => op)).toEqual(["model_configuration_get"]);
});

it("expires a stalled directory independently without releasing its late reply or replacing a manual choice", async () => {
  let late!: (result: unknown) => void;
  const invoke = vi.fn().mockResolvedValueOnce(inventory("chosen")).mockImplementationOnce(() => new Promise(resolve => { late = resolve; }));
  vi.stubGlobal("__TAURI__", { core: { invoke } });
  render(<ModelConfigurationPanel/>);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await act(async () => { fireEvent.click(screen.getByText("一键查找")); });
  const fast = screen.getByLabelText("快速模型");
  const option = within(fast).getByRole("option", { name: /chosen/ }) as HTMLOptionElement;
  fireEvent.change(fast, { target: { value: option.value } });
  await act(async () => { await vi.advanceTimersByTimeAsync(5001); });
  expect(screen.getByText(/读取超时/)).toBeVisible();
  await act(async () => late(inventory("obsolete")));
  expect(fast).toHaveValue(option.value);
  expect(screen.queryByText(/obsolete/)).toBeNull();
  expect(core.mock.calls.map(([op]) => op)).toEqual(["model_configuration_get"]);
});

it("only scans saved local destinations and can add a model as an unbound draft despite another service failing", async () => {
  const invoke = vi.fn().mockRejectedValueOnce({ code:"HTTP_FAILURE", status:503, body:"private body" }).mockResolvedValue(inventory("pick"));
  vi.stubGlobal("__TAURI__", { core: { invoke } });
  const user = userEvent.setup();
  render(<ModelConfigurationPanel/>);
  await user.click(screen.getByText("读取模型配置"));
  await user.clear(screen.getByLabelText("本地服务地址"));
  await user.type(screen.getByLabelText("本地服务地址"), "http://127.0.0.1:8888/v1");
  await user.click(screen.getByText("从本机目录选择模型"));
  expect(await screen.findByText(/读取失败，请核对服务地址/)).toBeVisible();
  expect(screen.queryByText(/private body/)).toBeNull();
  expect(invoke.mock.calls.map(([,args]) => args.request.endpoint)).toEqual([lm, ollama]);
  await user.click(screen.getByText("只添加模型，稍后分配用途"));
  const single = screen.getByLabelText("本地模型");
  await user.selectOptions(single, within(single).getByRole("option", { name: /pick.*Ollama/ }));
  await user.click(screen.getByText("加入配置草稿"));
  expect(core.mock.calls.map(([op]) => op)).toEqual(["model_configuration_get"]);
  expect(screen.getByLabelText("模型名称")).toHaveValue("pick");
  expect(screen.getByLabelText("协议")).toHaveValue("ollama");
  expect(screen.getByLabelText("材料问答 / 快速")).toHaveValue("");
  await user.click(screen.getByText("保存配置与用途绑定"));
  expect(core.mock.calls[1][1].body.configuration).toMatchObject({
    profiles: { saved: { endpoint: "http://127.0.0.1:8888/v1" }, ollama: { model: "pick", endpoint: ollama } },
    bindings: config.bindings,
  });
});

it("uses real GETs to an isolated synthetic dual-protocol service and preserves both routes on the same port", async () => {
  const observed: unknown[] = [];
  const server = createServer((req, res) => {
    observed.push([req.method, req.url, req.headers.authorization ?? null, req.headers.cookie ?? null]);
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(req.url === "/api/tags" ? { models: [{ name: "same" }] } : { data: [{ id: "same" }] }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw Error("Missing test address");
    const base = "http://127.0.0.1:" + address.port;
    core.mockResolvedValueOnce({ ...config, profiles: {
      saved: { ...saved, endpoint: base + "/v1" }, native: { ...saved, endpoint: base, protocol: "ollama" },
    } });
    // No requests may reach the user's default services, including on failure.
    vi.stubGlobal("fetch", vi.fn(async (url: string, options: RequestInit) => {
      if (![base + "/v1/models", base + "/api/tags"].includes(url)) throw Error("blocked");
      // Node fetch rejects jsdom's AbortSignal brand. Bridge cancellation to the
      // corresponding Node controller without changing the outgoing request.
      const controller = transferableAbortController();
      options.signal?.throwIfAborted();
      options.signal?.addEventListener("abort", () => controller.abort(), { once: true });
      return httpFetch(url, { ...options, signal: controller.signal });
    }));
    render(<ModelConfigurationPanel/>);
    const user = userEvent.setup();
    await user.click(screen.getByText("一键查找"));
    const fast = await screen.findByLabelText("快速模型");
    expect(await within(fast).findByRole("option", { name: /same.*Ollama/ })).toBeInTheDocument();
    expect(await within(fast).findByRole("option", { name: /same.*OpenAI/ })).toBeInTheDocument();
    expect(observed).toHaveLength(2);
    expect(observed).toEqual(expect.arrayContaining([["GET", "/v1/models", null, null], ["GET", "/api/tags", null, null]]));
    expect(core.mock.calls.map(([op]) => op)).toEqual(["model_configuration_get"]);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

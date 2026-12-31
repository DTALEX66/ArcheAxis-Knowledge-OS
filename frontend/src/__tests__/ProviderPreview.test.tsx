// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import registry from "../../../config/model-providers/test-fixtures/captured/registry.json";
import answer from "../../../config/model-providers/test-fixtures/captured/resolve-answer-deep.json";
import speech from "../../../config/model-providers/test-fixtures/captured/resolve-speech-fast.json";
import embedding from "../../../config/model-providers/test-fixtures/captured/resolve-embedding-preserved.json";
import { ProviderPreview } from "../components/ProviderPreview";
import { chooseRadix } from "../test/chooseRadix";

const original = window.__TAURI__;
afterEach(() => { cleanup(); window.__TAURI__ = original; });

async function open(response: unknown, status = 200) {
  const invoke = vi.fn().mockResolvedValueOnce({status: 200, body: registry})
    .mockImplementationOnce(async () => ({status, body: await response}));
  window.__TAURI__ = {core: {invoke}};
  render(<ProviderPreview/>);
  expect(invoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", {name:"查看模型目录与匹配计划"}));
  await screen.findByText(/6 家供应商/);
  expect(invoke).toHaveBeenCalledWith("core_command", {request: {operation:"model_providers_list", payload:{}}});
  return invoke;
}

function preview() {
  fireEvent.click(screen.getByRole("button", {name:"预览匹配计划"}));
}

it("reads only the registry and the matching plan without saving, authorizing or running it", async () => {
  const invoke = await open(answer);
  preview();
  const output = await screen.findByRole("status");
  expect(output).toHaveTextContent("已登记 · SDK 未安装 · 未接入执行 · 未授权");
  expect(output).toHaveTextContent("无绑定");
  // The stored capability flag must not read like a granted or wired model.
  expect(output).toHaveTextContent("能力开关只表示已登记项可用，不等于已授权");
  expect(output).toHaveTextContent("当前运行未授权、未接入执行，也不会调用模型");
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(invoke).toHaveBeenLastCalledWith("core_command", {request:{operation:"model_provider_resolve",
    payload:{body:{purpose:"answer", lane:"deep", model:"openai/gpt-5"}}}});
  act(() => { window.dispatchEvent(new Event("archeaxis-model-configuration-saved")); });
  expect(screen.queryByRole("status")).toBeNull();
});

it("only includes a user-selected fallback, which is never attempted", async () => {
  const invoke = await open({...answer, fallback: {mode:"explicit", attempted:[], candidates:[
    {model_id:"openai/gpt-4o-mini", provider_id:"openai", capability:"text", execution:"NOT_WIRED"}]}});
  await chooseRadix(screen.getByLabelText("备用模型"), "OpenAI · GPT-4o mini");
  preview();
  expect(await screen.findByRole("status")).toHaveTextContent("备用模型 · OpenAI · GPT-4o mini。未尝试切换。");
  expect(invoke.mock.calls[1][1].request.payload.body).toMatchObject({
    fallback_mode:"explicit", fallback:["openai/gpt-4o-mini"]});
});

it("distinguishes the existing local speech channel without an SDK requirement", async () => {
  await open(speech);
  await chooseRadix(screen.getByLabelText("预览用途"), "语音朗读");
  await chooseRadix(screen.getByLabelText("预览模式"), "快速");
  preview();
  expect(await screen.findByRole("status")).toHaveTextContent("无需 SDK · 已有通道未接入此计划 · 未授权");
});

it("displays the fixed embedding identity without claiming a migration", async () => {
  await open(embedding);
  await chooseRadix(screen.getByLabelText("预览用途"), "向量嵌入");
  preview();
  expect(await screen.findByRole("status")).toHaveTextContent("已核对原有索引绑定。未迁移索引。");
});

it.each([
  [409, "NEEDS_INDEX_REBUILD", "需另行核对并重建索引"],
  [503, "MODEL_CONFIGURATION_UNAVAILABLE", "配置尚未初始化"],
  [503, "MODEL_CAPABILITY_GATE_UNAVAILABLE", "无法读取能力开关"],
  [422, "FALLBACK_CYCLE", "备用模型与当前计划不兼容"],
  [404, "UNKNOWN", "当前版本未提供模型预览"],
  [503, "UNKNOWN", "暂时无法读取模型计划"],
] as const)("shows a safe refusal %s %s and never retries", async (status,error,message) => {
  const invoke = await open({error, message:"private-provider-details"}, status);
  preview();
  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  expect(document.body).not.toHaveTextContent("private-provider-details");
  expect(invoke).toHaveBeenCalledTimes(2);
});

it("rejects an unrelated reply even when it satisfies the response schema", async () => {
  await open(speech);
  preview();
  expect(await screen.findByRole("alert")).toHaveTextContent("与所选模型或用途不一致");
  expect(screen.queryByRole("status")).toBeNull();
});

it("ignores a late response after purpose changes", async () => {
  let resolve!: (body: unknown) => void;
  await open(new Promise(done => { resolve = done; }));
  preview();
  await chooseRadix(screen.getByLabelText("预览用途"), "语音朗读");
  expect(screen.getByRole("button", {name:"预览匹配计划"})).toBeEnabled();
  await act(async () => { resolve(answer); });
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("does not expose unexpected fields or allow a malformed registry to reach the resolver", async () => {
  const invoke = vi.fn().mockResolvedValue({status:200, body:{...registry, extra:"unexpected-field"}});
  window.__TAURI__ = {core:{invoke}};
  render(<ProviderPreview/>);
  fireEvent.click(screen.getByRole("button", {name:"查看模型目录与匹配计划"}));
  expect(await screen.findByRole("alert")).toHaveTextContent("重新读取");
  expect(document.body).not.toHaveTextContent("unexpected-field");
  expect(screen.queryByRole("button", {name:"预览匹配计划"})).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(1);
});

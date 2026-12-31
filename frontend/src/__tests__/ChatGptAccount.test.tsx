import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ChatGptAccount } from "../components/ChatGptAccount";
import { StructuredModelConnection } from "../components/StructuredModelConnection";
import { accountRequest } from "../runtime/chatGptAccount";

const first = "a".repeat(43), second = "b".repeat(43);
const empty = {
  schema: "archeaxis.chatgpt-registration/v1", inference: "NOT_EXECUTED", profiles: [],
  selected: null, models: null, revocation: null, first_grant: false,
};
const connected = { ...empty, profiles: [
  { id: first, state: "CONNECTED", plan: true },
  { id: second, state: "CONNECTED", plan: false },
], selected: first };
const catalog = { ...connected, models: [{ display_name: "Synthetic", slug: "example-1" }] };

function native() {
  const invoke = vi.fn();
  vi.stubGlobal("__TAURI__", { core: { invoke } });
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("no network allowed")));
  return invoke;
}

afterEach(() => {
  if (vi.isMockFunction(window.fetch)) expect(window.fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

it("does not provide login, inference, secret inputs or an external fallback in the browser", () => {
  vi.stubGlobal("__TAURI__", undefined);
  vi.stubGlobal("fetch", vi.fn());
  const { container } = render(<ChatGptAccount disabled={false}/>);
  expect(screen.getByText(/Windows 正式客户端/)).toBeInTheDocument();
  expect(screen.getByText(/不会改用付费 API/)).toBeInTheDocument();
  expect(container.querySelector("button, input, a")).toBeNull();
});

it("makes no request while disabled and only checks local status when enabled", async () => {
  const invoke = native().mockResolvedValue(empty);
  const ui = render(<ChatGptAccount disabled/>);
  expect(invoke).not.toHaveBeenCalled();
  ui.rerender(<ChatGptAccount disabled={false}/>);
  expect(await screen.findByText(/本机尚未登记/)).toBeInTheDocument();
  expect(invoke).toHaveBeenCalledExactlyOnceWith("chatgpt_account", { request: { operation: "status" } });
});

it("keeps CLI and subscription inert and opens the native sign-in only on a deliberate click", async () => {
  const invoke = native().mockResolvedValue(empty);
  const add = vi.fn();
  const launch = vi.spyOn(window, "open").mockReturnValue(null);
  try {
    render(<StructuredModelConnection providers={{}} profiles={{}} disabled={false} onCancel={vi.fn()} onAdd={add}/>);
    const method = screen.getByLabelText("接入方式");
    for (const value of ["official_cli", "subscription"]) {
      fireEvent.change(method, { target: { value } });
      expect(screen.queryByText("Continue with ChatGPT")).toBeNull();
      expect(screen.queryByText("加入配置草稿")).toBeNull();
      expect(screen.queryByLabelText("写入新密钥")).toBeNull();
    }
    expect(invoke).not.toHaveBeenCalled();
    fireEvent.change(method, { target: { value: "account" } });
    const signIn = await screen.findByRole("button", { name: "Continue with ChatGPT" });
    expect(screen.getByText(/本机尚未登记/)).toBeVisible();
    expect(screen.getByText(/无法限定最大输出量/)).toBeVisible();
    expect(screen.queryByText("读取模型目录")).toBeNull();
    expect(screen.queryByText("断开连接")).toBeNull();
    expect(invoke).toHaveBeenCalledExactlyOnceWith("chatgpt_account", { request: { operation: "status" } });
    fireEvent.click(screen.getByRole("button", { name: "管理用量" }));
    await waitFor(() => expect(signIn).toBeEnabled());
    expect(invoke).toHaveBeenNthCalledWith(2, "chatgpt_account", { request: { operation: "manage_usage" } });
    invoke.mockRejectedValueOnce("ACCOUNT_DECLINED");
    fireEvent.click(signIn);
    expect(await screen.findByText(/你已拒绝授权/)).toBeVisible();
    await waitFor(() => expect(signIn).toBeEnabled());
    expect(invoke.mock.calls.map(([, payload]) => payload.request.operation))
      .toEqual(["status", "manage_usage", "sign_in", "status"]);
    expect(launch).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
  } finally {
    launch.mockRestore();
  }
});

it("shows explicit cancellation while sign-in is pending and never retries it", async () => {
  let reject!: (reason: string) => void;
  const invoke = native().mockResolvedValueOnce(empty)
    .mockImplementationOnce(() => new Promise((_, end) => { reject = end; })).mockResolvedValue(empty);
  render(<ChatGptAccount disabled={false}/>);
  fireEvent.click(await screen.findByText("Continue with ChatGPT"));
  const attempt = invoke.mock.calls[1][1].request.attempt;
  expect(screen.getByText("管理用量")).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "取消等待" }));
  expect(invoke).toHaveBeenNthCalledWith(3, "chatgpt_account", { request: { operation: "cancel", attempt } });
  await act(async () => reject("ACCOUNT_CANCELLED"));
  expect(await screen.findByText(/已停止等待授权/)).toBeVisible();
  await waitFor(() => expect(screen.getByText("Continue with ChatGPT")).toBeEnabled());
  expect(invoke.mock.calls.map(([, payload]) => payload.request.operation))
    .toEqual(["status", "sign_in", "cancel", "status"]);
});

it.each(["CONNECTED", "RENEWAL_REQUIRED", "EXPIRED"])("keeps disconnection available for %s without requiring a catalog read", async state => {
  const result = { ...connected, profiles: [
    connected.profiles[0], { id: second, state: "SIGNED_OUT", plan: false },
  ], selected: second, revocation: "CONFIRMED" };
  const invoke = native().mockResolvedValueOnce({ ...connected, profiles: [
    connected.profiles[0], { id: second, state, plan: false },
  ] }).mockResolvedValueOnce(result);
  render(<ChatGptAccount disabled={false}/>);
  fireEvent.change(await screen.findByLabelText("ChatGPT 本机连接"), { target: { value: second } });
  expect(screen.queryByText("读取模型目录")).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(1);
  const disconnect = screen.getByRole("button", { name: "断开连接" });
  expect(disconnect).toHaveAccessibleDescription(/尝试撤销所选账号的续期授权.*保留账号登记/);
  fireEvent.click(disconnect);
  expect(await screen.findByText(/已撤销续期授权并清除本机登录信息/)).toBeVisible();
  expect(invoke).toHaveBeenNthCalledWith(2, "chatgpt_account", { request: { operation: "sign_out", profile: second } });
  expect(screen.queryByText("断开连接")).toBeNull();
  fireEvent.change(screen.getByLabelText("ChatGPT 本机连接"), { target: { value: first } });
  expect(screen.getByText("读取模型目录")).toBeEnabled();
  expect(invoke).toHaveBeenCalledTimes(2);
});

it("keeps profile catalogs separate and never treats identity as plan authorization", async () => {
  const invoke = native().mockResolvedValueOnce(connected).mockResolvedValueOnce(catalog)
    .mockResolvedValueOnce({ ...connected, selected: second });
  render(<ChatGptAccount disabled={false}/>);
  fireEvent.click(await screen.findByText("读取模型目录"));
  expect(await screen.findByText("Synthetic · example-1")).toBeInTheDocument();
  expect(screen.getByText(/未验证推理或实际业务/)).toBeInTheDocument();
  expect(invoke).toHaveBeenNthCalledWith(2, "chatgpt_account", { request: { operation: "catalog", profile: first } });
  fireEvent.change(screen.getByLabelText("ChatGPT 本机连接"), { target: { value: second } });
  expect(screen.queryByText("读取模型目录")).toBeNull();
  expect(screen.queryByText("Synthetic · example-1")).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByText("Continue with ChatGPT"));
  await waitFor(() => expect(screen.getByText("Continue with ChatGPT")).toBeEnabled());
  expect(invoke).toHaveBeenNthCalledWith(3, "chatgpt_account", { request: {
    operation: "sign_in", attempt: expect.any(String), profile: second, consent: true,
  } });
});

it("requests a separate registration, shows the first grant, and distinguishes an unconfirmed remote signout", async () => {
  const invoke = native().mockResolvedValueOnce(empty)
    .mockResolvedValueOnce({ ...connected, first_grant: true })
    .mockResolvedValueOnce({ ...connected, profiles: [{ id: first, state: "SIGNED_OUT", plan: false }], revocation: "UNCONFIRMED" });
  render(<ChatGptAccount disabled={false}/>);
  fireEvent.click(await screen.findByText("Continue with ChatGPT"));
  expect(await screen.findByRole("dialog", { name: "已授予 ChatGPT 套餐权限" })).toBeInTheDocument();
  expect(invoke).toHaveBeenNthCalledWith(2, "chatgpt_account", { request: {
    operation: "sign_in", profile: null, attempt: expect.any(String), consent: false,
  } });
  fireEvent.click(screen.getByText("知道了"));
  fireEvent.click(screen.getByText("断开连接"));
  expect(await screen.findByText(/远端撤销未确认/)).toBeInTheDocument();
  expect(screen.queryByText("读取模型目录")).toBeNull();
  expect(invoke).toHaveBeenNthCalledWith(3, "chatgpt_account", { request: { operation: "sign_out", profile: first } });
});

it("correlates cancellation with the pending attempt and discards late results on unmount", async () => {
  let finish!: (value: unknown) => void;
  const invoke = native().mockResolvedValueOnce(empty)
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue(empty);
  const ui = render(<ChatGptAccount disabled={false}/>);
  fireEvent.click(await screen.findByText("Continue with ChatGPT"));
  const attempt = invoke.mock.calls[1][1].request.attempt;
  expect(screen.getByText("取消等待")).toBeInTheDocument();
  ui.unmount();
  expect(invoke).toHaveBeenNthCalledWith(3, "chatgpt_account", { request: { operation: "cancel", attempt } });
  await act(async () => finish(connected));
  expect(invoke).toHaveBeenCalledTimes(3);
});

it("does not render raw errors or reuse revoked credentials", async () => {
  const invoke = native().mockResolvedValueOnce(connected).mockRejectedValueOnce("synthetic private error")
    .mockResolvedValueOnce({ ...connected, profiles: [{ id: first, state: "SIGNED_OUT", plan: false }] });
  render(<ChatGptAccount disabled={false}/>);
  fireEvent.click(await screen.findByText("读取模型目录"));
  expect(await screen.findByText(/未能确认连接结果/)).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText("读取模型目录")).toBeNull());
  expect(screen.queryByText(/synthetic private/)).toBeNull();
  expect(invoke).toHaveBeenLastCalledWith("chatgpt_account", { request: { operation: "status" } });
});

it("forgets the account and ignores a pending catalog after the section is disabled", async () => {
  let finish!: (value: unknown) => void;
  const invoke = native().mockResolvedValueOnce(connected)
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue(empty);
  const ui = render(<ChatGptAccount disabled={false}/>);
  fireEvent.click(await screen.findByText("读取模型目录"));
  ui.rerender(<ChatGptAccount disabled/>);
  await act(async () => finish(catalog));
  expect(screen.queryByLabelText("ChatGPT 本机连接")).toBeNull();
  expect(screen.queryByText("Synthetic · example-1")).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(2);
  ui.rerender(<ChatGptAccount disabled={false}/>);
  expect(await screen.findByText(/本机尚未登记/)).toBeInTheDocument();
});

it("rejects contradictory identity, account plan and revocation replies", async () => {
  const invoke = native();
  for (const data of [empty, { ...connected, selected: second }, {
    ...connected, profiles: [{ id: first, state: "CONNECTED", plan: false }], first_grant: true,
  }]) {
    invoke.mockResolvedValueOnce(data);
    await expect(accountRequest({ operation: "sign_in", attempt: "abc", consent: false, profile: first }))
      .rejects.toBe("ACCOUNT_REPLY_INVALID");
  }
  for (const state of ["CONNECTED", "SIGNED_OUT", "REGISTRATION_PENDING"]) {
    invoke.mockResolvedValueOnce({ ...connected, profiles: [{ id: first, state, plan: true }], revocation: "CONFIRMED" });
    await expect(accountRequest({ operation: "sign_out", profile: first })).rejects.toBe("ACCOUNT_REPLY_INVALID");
  }
});

it.each([
  { ...catalog, inference: "EXECUTED" },
  { ...catalog, selected: second },
  { ...catalog, profiles: [{ id: first, state: "CONNECTED", plan: false }] },
  { ...catalog, models: [{ slug: "example-1", display_name: "bad\nname" }] },
  { ...catalog, models: Array(257).fill(catalog.models[0]) },
  { ...catalog, models: [catalog.models[0], catalog.models[0]] },
])("rejects malformed, unauthorized or mismatched catalog evidence", async data => {
  native().mockResolvedValueOnce(data);
  await expect(accountRequest({ operation: "catalog", profile: first })).rejects.toBe("ACCOUNT_REPLY_INVALID");
});

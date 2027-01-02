// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ProviderPreview } from "../components/ProviderPreview";

const ports = vi.hoisted(() => ({ read: vi.fn(), preview: vi.fn() }));
vi.mock("../api/providerPreview", () => ({
  readProviders: ports.read,
  previewProvider: ports.preview,
  providerFailure: () => "当前模型计划未获准读取，请手动重试。",
}));

// These tests exercise only directory/preview buttons and lifecycle; no Radix
// selection is involved. The route directory choices are synthetic.
vi.mock("../design-system/AaosSelect", () => ({
  AaosSelect: ({label, value, options, onValueChange}: {
    label: string; value: string; options: Array<{value: string; label: string}>;
    onValueChange: (next: string) => void;
  }) => <select aria-label={label} value={value} onChange={e => onValueChange(e.target.value)}>
    {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select>,
}));

const registry = {
  providers: [{id:"local", display_name:"合成本机", kind:"local"}],
  models: [{id:"local/synthetic", provider_id:"local", display_name:"合成模型", capabilities:["text"]}],
  purposes: [{purpose:"answer", capability:"text", routes:{fast:"local/synthetic", deep:"local/synthetic"}}],
};
function plan(binding: boolean) {
  return {model:{id:"local/synthetic"},
    readiness:{sdk_pin_required:false, sdk_installed:false, execution:"NOT_WIRED"},
    legacy_configuration:{binding_present:binding, permission_gate_state:binding?"ENABLED":"NOT_EVALUATED",
      protocol_match:binding?true:null, model_match:binding?true:null, credential_bound:false},
    fallback:{candidates:[]}, embedding_identity:null,
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return {promise, resolve, reject};
}
const signal = (name: string) => act(() => { window.dispatchEvent(new Event(name)); });
const directory = () => screen.getByRole<HTMLButtonElement>("button", {name:"查看模型目录与匹配计划"});
const preview = () => screen.getByRole<HTMLButtonElement>("button", {name:"预览匹配计划"});
async function openDirectory() {
  fireEvent.click(directory());
  await screen.findByText(/1 家供应商/);
}
beforeEach(() => { ports.read.mockReset(); ports.preview.mockReset(); });
afterEach(cleanup);

it("retires a visible old workspace plan, returning only its own focused control", async () => {
  ports.read.mockResolvedValue(registry);
  ports.preview.mockResolvedValueOnce(plan(true)).mockResolvedValueOnce(plan(false));
  render(<ProviderPreview/>);
  expect(ports.read).not.toHaveBeenCalled();
  expect(ports.preview).not.toHaveBeenCalled();
  await openDirectory();
  fireEvent.click(preview());
  await screen.findByText(/已保存配置 · 已有绑定/);
  preview().focus();
  signal("workspace-invalidated");
  expect(screen.queryByText(/已保存配置 · 已有绑定/)).toBeNull();
  expect(screen.queryByRole("button", {name:"预览匹配计划"})).toBeNull();
  expect(document.activeElement).toBe(directory());
  expect(ports.read).toHaveBeenCalledTimes(1);
  expect(ports.preview).toHaveBeenCalledTimes(1);
  await openDirectory();
  fireEvent.click(preview());
  await screen.findByText(/已保存配置 · 无绑定/);
  expect(ports.read).toHaveBeenCalledTimes(2);
  expect(ports.preview).toHaveBeenCalledTimes(2);
});

it("blocks reads during restore and ignores the previous workspace deferred preview", async () => {
  const old = deferred<ReturnType<typeof plan>>();
  ports.read.mockResolvedValue(registry);
  ports.preview.mockImplementationOnce(() => old.promise).mockResolvedValueOnce(plan(false));
  render(<ProviderPreview/>);
  await openDirectory();
  fireEvent.click(preview());
  expect(ports.preview).toHaveBeenCalledTimes(1);
  signal("workspace-restore-start");
  expect(screen.getByText(/工作区正在恢复/)).toBeTruthy();
  expect(directory().disabled).toBe(true);
  expect(screen.queryByRole("button", {name:"预览匹配计划"})).toBeNull();
  fireEvent.click(directory());
  expect(ports.read).toHaveBeenCalledTimes(1);
  signal("workspace-restore-finish");
  expect(directory().disabled).toBe(false);
  expect(ports.read).toHaveBeenCalledTimes(1);
  expect(ports.preview).toHaveBeenCalledTimes(1);
  await openDirectory();
  fireEvent.click(preview());
  await screen.findByText(/已保存配置 · 无绑定/);
  await act(async () => old.resolve(plan(true)));
  expect(screen.queryByText(/已保存配置 · 已有绑定/)).toBeNull();
  expect(screen.getByText(/已保存配置 · 无绑定/)).toBeTruthy();
  expect(ports.preview).toHaveBeenCalledTimes(2);
});

it("drops a late registry refusal after recovery and shows only a fresh explicitly requested refusal", async () => {
  const old = deferred<typeof registry>();
  ports.read.mockImplementationOnce(() => old.promise).mockResolvedValueOnce(registry);
  ports.preview.mockRejectedValueOnce(new Error("synthetic refused"));
  render(<ProviderPreview/>);
  fireEvent.click(directory());
  signal("workspace-restore-start");
  fireEvent.click(directory());
  expect(ports.read).toHaveBeenCalledTimes(1);
  signal("workspace-restore-finish");
  expect(directory().disabled).toBe(false);
  expect(ports.read).toHaveBeenCalledTimes(1);
  await openDirectory();
  await act(async () => old.reject(new Error("old synthetic workspace")));
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(preview());
  expect((await screen.findByRole("alert")).textContent).toBe("当前模型计划未获准读取，请手动重试。");
  expect(screen.queryByText(/已保存配置 ·/)).toBeNull();
  expect(ports.read).toHaveBeenCalledTimes(2);
  expect(ports.preview).toHaveBeenCalledTimes(1);
});

it("uses the recovery status while its focused preview is removed, without stealing later outside focus", async () => {
  ports.read.mockResolvedValue(registry);
  render(<><button type="button">独立外部操作</button><ProviderPreview/></>);
  await openDirectory();
  preview().focus();
  signal("workspace-restore-start");
  const status = screen.getByText(/工作区正在恢复/);
  expect(document.activeElement).toBe(status);
  signal("workspace-restore-finish");
  expect(document.activeElement).toBe(directory());
  await openDirectory();
  preview().focus();
  signal("workspace-restore-start");
  const outside = screen.getByRole("button",{name:"独立外部操作"});
  outside.focus();
  signal("workspace-restore-finish");
  expect(document.activeElement).toBe(outside);
  expect(ports.read).toHaveBeenCalledTimes(2);
  expect(ports.preview).not.toHaveBeenCalled();
});

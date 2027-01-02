import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "../app/App";
import { FIRST_USE_GUIDE_STORAGE_KEY } from "../components/FirstUseGuide";
import { resetRuntimeClient } from "../api/workspace";

afterEach(() => { resetRuntimeClient(); localStorage.clear(); vi.unstubAllGlobals(); history.replaceState(null, "", "/"); });

it("keeps the default workspace visible and opens guarded first-use routes from the persistent guide entry", async () => {
  localStorage.clear(); history.replaceState(null, "", "/#page=01");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({}) }));
  render(<App/>);
  expect(screen.queryByRole("dialog", { name: "首次使用引导" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "使用引导 F1" }));
  expect(screen.getByRole("dialog", { name: "首次使用引导" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "暂时跳过，暂停并关闭首次使用引导" }));
  expect(screen.queryByRole("dialog", { name: "首次使用引导" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "使用引导 F1" }));
  expect(screen.getByRole("dialog", { name: "首次使用引导" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", {name:"查看完整10步流程参考"}));
  fireEvent.click(screen.getByRole("button", { name: "打开导入导出" }));
  await waitFor(() => expect(document.querySelector('[data-current-page-id="16"]')).not.toBeNull());
  expect(screen.queryByRole("dialog", { name: "首次使用引导" })).not.toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem(FIRST_USE_GUIDE_STORAGE_KEY)!).completed).toEqual([]);
  for (const [step, route, page] of [
    ["阅读、定位与保存", "打开阅读与编辑", "03"],
    ["搜索并比较证据", "打开研究空间", "05"],
    ["学习、练习与复习", "打开学习库", "06"],
    ["审查 AI 经验与授权", "打开 AI 资产与上下文", "13"],
    ["纠正回答并复测", "打开纠正与复测", "14"],
    ["连接 AI 模型", "打开模型与连接", "19"],
    ["重开、导出与恢复", "打开数据与备份", "19"],
  ]) {
    fireEvent.click(screen.getByRole("button", { name: "使用引导 F1" }));
    const guide = screen.getByRole("dialog", { name: "首次使用引导" });
    fireEvent.click(within(guide).getByRole("button", {name:"查看完整10步流程参考"}));
    fireEvent.click(within(guide).getByRole("button", { name: step }));
    fireEvent.click(within(guide).getByRole("button", { name: route }));
    await waitFor(() => expect(document.querySelector(`[data-current-page-id="${page}"]`)).not.toBeNull());
    if(page==="19") await screen.findByRole("tabpanel",{name:route.replace("打开","")});
    expect(screen.queryByRole("dialog", { name: "首次使用引导" })).not.toBeInTheDocument();
  }
  expect(JSON.parse(localStorage.getItem(FIRST_USE_GUIDE_STORAGE_KEY)!).completed).toEqual([]);
});

// Actual empty reader -> semantic import page, using only a synthetic Core transport.
vi.mock("../api/core", () => ({ coreCommand: async (operation: string) => {
  if (operation === "sources_list") return { sources: [] };
  if (operation === "documents_list") return { documents: [], snapshot_count: 0 };
  throw new Error("SYNTHETIC unsupported operation: " + operation);
} }));

it("opens the real single-file import page from the actual empty reader", async () => {
  localStorage.clear(); history.replaceState(null, "", "/#page=03");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({}) }));
  render(<App/>);
  fireEvent.click(await screen.findByRole("button", { name: "导入第一份资料" }));
  await waitFor(() => expect(document.querySelector('[data-current-page-id="16"]')).not.toBeNull());
  expect(window.location.hash).toBe("#page=16");
  expect(within(screen.getByRole("region", { name: "导入一份原件" })).getByLabelText("导入原件")).toHaveAttribute("type", "file");
});


it("opens the real personal resources page from the optional guide without marking the step complete",async()=>{
  localStorage.clear(); history.replaceState(null,"","/#page=01");
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue({ok:false,status:503,json:async()=>({})}));
  render(<App/>);
  fireEvent.click(screen.getByRole("button",{name:"使用引导 F1"}));
  const guide=screen.getByRole("dialog",{name:"首次使用引导"});
  const reference=within(guide).getByText("查看完整10步流程参考");
  if(!reference.closest("details")?.open)fireEvent.click(reference);
  fireEvent.click(within(guide).getByRole("button",{name:"整理为自己的知识"}));
  const personal=within(guide).getByRole("button",{name:/打开我的资源/});
  expect(personal).toBeEnabled();
  expect(within(guide).getByRole("button",{name:/打开资料库/})).toBeEnabled();
  fireEvent.click(personal);
  await waitFor(()=>expect(document.querySelector('[data-current-page-id="23"]')).not.toBeNull());
  expect(window.location.hash).toBe("#page=23");
  expect(screen.queryByRole("dialog",{name:"首次使用引导"})).not.toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem(FIRST_USE_GUIDE_STORAGE_KEY)!).completed).toEqual([]);
});

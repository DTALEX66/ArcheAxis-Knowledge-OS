import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BackupPanel } from "../components/BackupPanel";
import { DiagnosticConsole } from "../components/DiagnosticConsole";
import { resetDiagnostics } from "../presentation/diagnostics";
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const receipt={backup_id:"a".repeat(32),filename:`${"a".repeat(32)}.sqlite`,sha256:"b".repeat(64),bytes:4096,schema_version:"9",sqlite_version:"3.51.3",source_sha_list:["c".repeat(64)],verified:true};
describe("owned consistent backup",()=>{
 beforeEach(()=>{bridge.call.mockReset();resetDiagnostics();});
 it("creates without any UI path and keeps unchanged technical metadata in the shared diagnostic view",async()=>{
  bridge.call.mockResolvedValue(receipt);const view=render(<><BackupPanel/><DiagnosticConsole/></>);const user=userEvent.setup();await user.click(screen.getByRole("button",{name:"创建备份"}));
  expect(await screen.findByText("备份 · 尾号 "+receipt.backup_id.slice(-8))).toBeInTheDocument();expect(screen.queryByText(/SHA-256|SQLite|数据结构版本|Core|CAS/)).not.toBeInTheDocument();expect(view.container.textContent).not.toContain(receipt.sha256);expect(view.container.textContent).not.toContain(receipt.filename);
  expect(bridge.call).toHaveBeenCalledWith("workspace_backup",{body:{}});expect(screen.getByRole("status")).toHaveTextContent("备份已创建");
  await user.click(screen.getByRole("button",{name:/备份详细信息/}));
  expect(JSON.parse(view.container.querySelector("pre")!.textContent!)).toEqual({backup:receipt});expect(bridge.call).toHaveBeenCalledTimes(1);
 });
 it("four logical libraries do not claim separate physical roots, usage or cleanup",()=>{
  render(<BackupPanel/>);expect(screen.getByRole("region",{name:"本地资料与存储"})).toBeVisible();
  expect(screen.getByLabelText("四个业务库的内容归属")).toHaveTextContent(/资料库.*学习库.*研究库.*AI 库/);
  expect(screen.getByText("本版尚无法读取当前资料目录；独立库目录未接入。")).toBeVisible();
  expect(screen.getByText("本版尚无法核对实际占用。")).toBeVisible();
  expect(screen.getByText("尚无经过验证的安全清理入口。")).toBeVisible();
  expect(screen.queryByRole("button",{name:/清理|删除|打开目录|迁移/})).toBeNull();
  expect(screen.getByText("资料保管与清理说明").closest("details")).not.toHaveAttribute("open");
  expect(bridge.call).not.toHaveBeenCalled();
 });
 it("refuses empty or invalid artifact proof and preserves an earlier valid receipt",async()=>{
  bridge.call.mockResolvedValueOnce(receipt).mockResolvedValueOnce({backups:[{...receipt,sha256:"",bytes:0}]});
  render(<BackupPanel/>);const user=userEvent.setup();await user.click(screen.getByRole("button",{name:"创建备份"}));await screen.findByText("备份 · 尾号 "+receipt.backup_id.slice(-8));await user.click(screen.getByRole("button",{name:"刷新备份列表"}));
  expect(await screen.findByText(/列表读取失败/)).toBeInTheDocument();expect(screen.getByText("备份 · 尾号 "+receipt.backup_id.slice(-8))).toBeInTheDocument();
 });
});

import { webcrypto, createHash } from "node:crypto";
import { createRef } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { coreCommand } from "../api/core";
import { MobileMaterials } from "../components/MobileMaterials";
import { SingleOriginalImport } from "../components/SingleOriginalImport";
import { isMobileTransfer, readTransfer, verifyTransfer } from "../presentation/mobileTransfer";
import type { MobileEntryDto, MobileFileReceipt, MobileSnapshotDto } from "../api/generated/core-contract";

const workspace_id = "e".repeat(32), restore_epoch = "initial";
const scope = {workspace_id, restore_epoch, generation:"d".repeat(32)};
const target = {workspace_id, restore_epoch, ticket:"c".repeat(32)};
const operation_id = "a".repeat(32), received_at = "2026-12-27T20:15:01Z";
const wire = " " + JSON.stringify({format:"aaoshandoff/1", operation_id, target, items:[], progress:null}) + "\n";
const request_sha256 = createHash("sha256").update(wire).digest("hex");
const item = {name:"笔记.txt", kind:"note" as const, sha256:"f".repeat(64), size:10};
const row: MobileEntryDto = {operation_id, request_sha256, received_at, active:true, admitted:false, items:[item]};
const receipt: MobileFileReceipt = {format:"aaos.receipt/1", operation_id, request_sha256, target,
  state:"inbox", receipt_id:"b".repeat(32), desktop:null, received_at};
const snapshot: MobileSnapshotDto = {scope, active:true, revoked:false, entries:[], next_before:null, unreadable:0};
const unopened = {...snapshot, active:false, scope:{...scope,generation:null}};
const source = {kind:item.kind, source_id:"src_" + "b".repeat(24), source_revision:item.sha256};
const admitted = {format:"aaos.admitted/1" as const, receipt, sources:[source]};
const invoke = vi.fn(), onAdmitted = vi.fn(), onOpen = vi.fn();
const panel = () => {
  const ref = createRef<HTMLDetailsElement>();
  const result = render(<MobileMaterials panel={ref} visible onAdmitted={onAdmitted} onOpen={onOpen}/>);
  fireEvent.click(screen.getByText("手机收件"));
  return {ref, result};
};
function packet(content = wire, name = "资料.aaoshandoff") {
  const bytes = new TextEncoder().encode(content);
  const file = new File([bytes], name);
  Object.defineProperty(file,"arrayBuffer",{value:vi.fn(async()=>bytes.slice().buffer)});
  return file;
}
function receive(content = wire) {
  fireEvent.change(screen.getByLabelText("选择手机资料包"),{target:{files:[packet(content)]}});
}
function answer(current = snapshot, file: unknown = null) {
  invoke.mockResolvedValueOnce({status:200,body:{snapshot:current,file}});
}
beforeEach(() => {
  vi.stubGlobal("crypto",webcrypto);
  vi.stubGlobal("__TAURI__",{core:{invoke}});
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.resetAllMocks(); });

describe("P16 manual materials via the real desktop DTO boundary", () => {
  it("uses the original wire bytes, waits for a separate confirmation, and pins the exact source", async () => {
    answer(unopened);
    const received = {...snapshot,entries:[row]};
    answer(snapshot,{format:"aaos.target/1",target});
    answer(received, receipt);
    answer({...snapshot,entries:[{...row,admitted:true}]},admitted);
    panel();
    await screen.findByText("交接未开启");
    expect(screen.queryByLabelText("选择手机资料包")).toBeNull();
    fireEvent.click(screen.getByText("导出交接目标"));
    await screen.findByText("交接目标已准备好");
    expect(screen.getByText(/工作区文件.*导入交接文件.*交接队列/)).toBeVisible();
    expect(document.body.textContent).not.toContain(target.ticket);
    receive();
    await screen.findByText("收件回执已准备好");
    expect(onAdmitted).not.toHaveBeenCalled();
    const actions = () => invoke.mock.calls.map(([,args])=>args.request.payload.body);
    expect(actions()).toEqual([{action:"status"},{action:"issue",scope:unopened.scope},
      {action:"receive",scope,wire_base64:Buffer.from(wire).toString("base64")}]);
    const approve=screen.getByText("批准入库");
    fireEvent.click(screen.getByText("核对交接编号"));
    await waitFor(()=>expect(screen.getByText("核对交接编号").parentElement).toHaveAttribute("open"));
    expect(invoke).toHaveBeenCalledTimes(3);
    fireEvent.click(approve);
    expect(screen.getByText("取消")).toHaveFocus();
    fireEvent.keyDown(screen.getByText("取消"),{key:"Escape"});
    expect(approve).toHaveFocus();
    expect(invoke).toHaveBeenCalledTimes(3);
    fireEvent.click(approve);
    fireEvent.click(screen.getByText("确认入库"));
    await screen.findByText("入库回执已准备好");
    expect(actions()[3]).toEqual({action:"admit",scope,operation_id,request_sha256});
    expect(onAdmitted).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("打开第 1 份原件"));
    expect(onOpen).toHaveBeenCalledWith(source.source_id,item.sha256);
    expect(invoke.mock.calls.every(([op,args])=>op==="core_command"&&args.request.operation==="mobile_materials")).toBe(true);
  });
  it("will not surface wrong-workspace or changed-byte replies for download", async () => {
    answer(); answer(snapshot,{...receipt,target:{...target,ticket:"0".repeat(32)}});
    answer(); answer(snapshot,{...receipt,request_sha256:"0".repeat(64)});
    panel(); await screen.findByLabelText("选择手机资料包"); receive();
    expect(await screen.findByRole("alert")).toHaveTextContent("不一致");
    expect(screen.queryByText("下载回件")).toBeNull();
    fireEvent.click(screen.getByText("刷新收件箱"));
    await screen.findByLabelText("选择手机资料包"); receive();
    expect(await screen.findByRole("alert")).toHaveTextContent("首次收件");
    expect(screen.queryByText("下载回件")).toBeNull();
    expect(screen.queryByLabelText("选择手机资料包")).toBeNull();
  });
  it("rejects a mismatched source revision even in a well-shaped admission", async () => {
    const received = {...snapshot,entries:[row]};
    answer(received); answer(received,{...admitted,sources:[{...source,source_revision:"0".repeat(64)}]});
    panel();
    fireEvent.click(await screen.findByText("批准入库"));
    fireEvent.click(screen.getByText("确认入库"));
    expect(await screen.findByRole("alert")).toHaveTextContent("不一致");
    expect(onAdmitted).not.toHaveBeenCalled();
    expect(screen.queryByText("下载回件")).toBeNull();
  });
  it("keeps a revoked generation read-only and distinguishes an unreadable row from an empty inbox", async () => {
    answer({...snapshot,active:false,revoked:true,entries:[{...row,active:false}],unreadable:1});
    panel();
    await screen.findByText(/旧目标只读/);
    expect(screen.getByRole("alert")).toHaveTextContent("1 条");
    expect(screen.queryByText("批准入库")).toBeNull();
    expect(screen.queryByText("还没有收到手机资料。")).toBeNull();
    expect(screen.queryByLabelText("选择手机资料包")).toBeNull();
    expect(screen.getByText("重新获取撤销记录")).toBeInTheDocument();
  });
  it("explicitly confirms revocation and sends no raw ticket", async () => {
    answer(); answer({...snapshot,active:false,revoked:true,scope:{...scope,generation:"1".repeat(32)}},{format:"aaos.revoked/1",target});
    panel(); fireEvent.click(await screen.findByText("撤销交接"));
    expect(invoke).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("确认撤销"));
    await screen.findByText("撤销记录已准备好");
    expect(invoke.mock.calls[1][1].request.payload).toEqual({body:{action:"revoke",scope}});
    expect(document.body.textContent).not.toContain(target.ticket);
  });
  it("distinguishes malformed packages, progress and local-only controls before sending anything", async () => {
    answer(); panel(); await screen.findByLabelText("选择手机资料包");
    receive("invalid"); expect(await screen.findByRole("alert")).toHaveTextContent("无法读取");
    receive(JSON.stringify({format:"aaoshandoff/1",progress:{}}));
    await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent("阅读进度"));
    await expect(readTransfer(packet(wire,"wrong.json"),"receive")).rejects.toThrow("交接文件");
    await expect(readTransfer(packet("x".repeat(4097)),"reconcile")).rejects.toThrow("4 KiB");
    expect(invoke).toHaveBeenCalledTimes(1);
  });
  it("checks the historical receipt and hash for reconciliation", async () => {
    const name = operation_id+"-reconcile.json";
    const raw = JSON.stringify({format:"aaos.reconcile-request/1",operation_id,request_sha256,original_workspace_id:workspace_id});
    const input = await readTransfer(packet(raw,name),"reconcile");
    const request = {action:"reconcile" as const,scope,wire_base64:input.wire_base64};
    const file = {format:"aaos.reconciliation/1" as const,operation_id,request_sha256,target,state:"present" as const,receipt};
    expect(()=>verifyTransfer(request,{snapshot,file},undefined,input.identity)).toThrow("不一致");
    verifyTransfer(request,{snapshot,file:{...file,receipt:{...receipt,target:{...target,ticket:"3".repeat(32)}}}},undefined,input.identity);
    verifyTransfer(request,{snapshot,file:{...file,state:"absent",receipt:null}},undefined,input.identity);
  });
  it("does not render stale work after closing the panel", async () => {
    let finish!: (value:unknown)=>void;
    invoke.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
    const {ref} = panel();
    await waitFor(()=>expect(invoke).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByText("手机收件"));
    await waitFor(()=>expect(screen.queryByRole("status")).toBeNull());
    expect(ref.current?.open).toBe(false);
    await act(async()=>{finish({status:200,body:{snapshot,file:null}});});
    expect(screen.queryByText("交接已开启")).toBeNull();
  });
  it("rejects unknown request and reply fields and does not expose raw errors",async()=>{
    await expect(coreCommand("mobile_materials",{body:{action:"status",ticket:target.ticket}})).rejects.toThrow("交接请求");
    expect(invoke).not.toHaveBeenCalled();
    answer({...snapshot,secret:target.ticket} as MobileSnapshotDto);
    await expect(coreCommand("mobile_materials",{body:{action:"status"}})).rejects.toThrow("不兼容");
    invoke.mockResolvedValueOnce({status:409,body:{error:"expired",detail:target.ticket}});
    panel();
    expect(await screen.findByRole("alert")).toHaveTextContent("交接目标已变更");
    expect(document.body.textContent).not.toContain(target.ticket);
  });
  it("does not save mobile control files as ordinary originals",()=>{
    const onShowMobile=vi.fn();
    render(<SingleOriginalImport onShowMobile={onShowMobile}/>);
    for(const name of ["回件.AAOSHANDOFF",operation_id+"-reconcile.json"]){
      const file=packet(wire,name);
      fireEvent.change(screen.getByLabelText("导入原件"),{target:{files:[file]}});
      expect(file.arrayBuffer).not.toHaveBeenCalled();
    }
    expect(isMobileTransfer("notes.json")).toBe(false);
    expect(onShowMobile).toHaveBeenCalledTimes(2);
    expect(invoke).not.toHaveBeenCalled();
  });
});

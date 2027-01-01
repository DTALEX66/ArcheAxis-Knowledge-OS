import type {
  MobileEntryDto, MobileMaterialRequest, MobileMaterialResponse,
  MobileFileTarget, MobileScopeDto,
} from "../api/generated/core-contract";
import { sameValue, sha256 } from "./exchangeProof";

export const isMobileTransfer = (name: string) =>
  /\.aaoshandoff$/i.test(name) || /^(?:[a-f0-9]{32})-reconcile\.json$/i.test(name);

export type WireIdentity = { operation: string; digest: string; target?: unknown };
export class TransferNotice extends Error {}

export async function readTransfer(file: File, action: "receive" | "reconcile") {
  const check = action === "reconcile";
  const limit = check ? 4096 : 12 * 1024 * 1024;
  if (!isMobileTransfer(file.name) || (!check && !/\.aaoshandoff$/i.test(file.name))) {
    throw new TransferNotice("请选择手机导出的交接文件。");
  }
  if (!file.size || file.size > limit) throw new TransferNotice(check
    ? "请选择手机发出的核查请求，文件不能超过 4 KiB。"
    : "交接包不能为空或超过 12 MiB。请在手机上分批导出。");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length !== file.size) throw new TransferNotice("文件读取不完整，未发送。");
  let data;
  try { data = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(bytes)); }
  catch { throw new TransferNotice("无法读取交接文件，请从手机重新导出。"); }
  if (data?.format !== (check ? "aaos.reconcile-request/1" : "aaoshandoff/1")) {
    throw new TransferNotice(check ? "请选择手机导出的核查请求。" : "请选择手机导出的资料包。核查请求请用旁边的入口。");
  }
  if (!check && data.progress != null) {
    throw new TransferNotice("这里只接收资料。阅读进度留在手机上，不会改动桌面读位。");
  }
  const identity: WireIdentity = {
    operation: data.operation_id,
    digest: check ? data.request_sha256 : await sha256(bytes),
    target: check ? undefined : data.target,
  };
  // Hand the Core the original bytes, including whitespace and key order.
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return {wire_base64: btoa(binary), identity};
}

function sameLibrary(scope: MobileScopeDto, other: MobileScopeDto | MobileFileTarget) {
  return scope.workspace_id === other.workspace_id && scope.restore_epoch === other.restore_epoch;
}

function requireMatch(ok: unknown): asserts ok {
  if (!ok) throw new TransferNotice("返回记录与所选资料或当前工作区不一致。请保留原包并刷新收件箱，暂不发送回件。");
}

/** The schema validates shape. These checks bind the private reply to this choice. */
export function verifyTransfer(request: MobileMaterialRequest, reply: MobileMaterialResponse, row?: MobileEntryDto, wire?: WireIdentity) {
  const { snapshot, file } = reply;
  const { scope, active, revoked, entries } = snapshot;
  requireMatch(!(active && revoked) && !!scope.generation === (active || revoked));
  requireMatch(new Set(entries.map(e => e.operation_id)).size === entries.length);
  requireMatch(entries.length + snapshot.unreadable <= 6 && entries.every(e => !e.active || active));
  if (request.action === "status") {
    requireMatch(file === null);
    return;
  }
  requireMatch(file && sameLibrary(scope, request.scope));
  const target = file.format === "aaos.admitted/1" ? file.receipt.target : file.target;
  requireMatch(sameLibrary(scope, target));
  if (request.action === "issue" || request.action === "revoke") {
    requireMatch(request.action === "issue" ? active && file.format === "aaos.target/1" : revoked && file.format === "aaos.revoked/1");
    return;
  }
  requireMatch(active && sameValue(request.scope, scope));
  if (request.action === "reconcile") {
    requireMatch(wire && file.format === "aaos.reconciliation/1" &&
      wire.operation === file.operation_id && wire.digest === file.request_sha256);
    const old = file.receipt;
    requireMatch(file.state === "present" ? old &&
      old.operation_id === wire.operation && old.request_sha256 === wire.digest &&
      old.target.workspace_id === scope.workspace_id && !sameValue(old.target, target) : old === null);
    return;
  }
  if (request.action === "receive") {
    requireMatch(wire && file.format === "aaos.receipt/1" && wire.operation === file.operation_id &&
      sameValue(wire.target, file.target));
    if (wire.digest !== file.request_sha256) {
      throw new TransferNotice("文件与首次收件的字节不同。请刷新收件箱，按手机上的操作 ID 重新获取回执，或选择第一次导出的原包。");
    }
    return;
  }
  requireMatch(row && row.active);
  if (request.action === "admit") {
    requireMatch(file.format === "aaos.admitted/1" && row.items.length === file.sources.length &&
      file.sources.every((source, i) => source.source_revision === row.items[i].sha256 && source.kind === row.items[i].kind));
    requireMatch(file.receipt.operation_id === row.operation_id && file.receipt.request_sha256 === row.request_sha256);
  } else {
    requireMatch(file.format === "aaos.receipt/1" && file.operation_id === row.operation_id && file.request_sha256 === row.request_sha256);
  }
}

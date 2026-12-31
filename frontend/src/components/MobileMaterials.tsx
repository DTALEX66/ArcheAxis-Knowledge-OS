import { useEffect, useRef, useState, type RefObject } from "react";
import { ApiError } from "../api/client";
import { coreCommand } from "../api/core";
import type {
  MobileEntryDto, MobileMaterialRequest, MobileMaterialResponse, MobileSnapshotDto,
} from "../api/generated/core-contract";
import { Button } from "../design-system/shell";
import { localDateTime } from "../presentation/display";
import { downloadBytes } from "../presentation/exchangeProof";
import { readTransfer, TransferNotice, verifyTransfer } from "../presentation/mobileTransfer";

type ReplyFile = NonNullable<MobileMaterialResponse["file"]>;
type Props = {
  panel: RefObject<HTMLDetailsElement>;
  visible: boolean;
  onAdmitted: () => void;
  onOpen: (id: string, sha: string) => void;
};

const kindName = { note: "笔记", link: "链接", srt: "字幕", pdf: "PDF" };
const fileInfo = {
  "aaos.target/1": ["交接目标", "把这个工作区文件带到手机，点“导入交接文件”，再从交接队列导出资料包。"],
  "aaos.receipt/1": ["收件回执", "回执只确认收到文件。请核对附件，单独批准入库。"],
  "aaos.admitted/1": ["入库回执", "原件已入库。可打开原件，按需转换或核验。"],
  "aaos.revoked/1": ["撤销记录", "旧目标已在桌面停用。请把撤销记录交给手机，手机副本仍保留。"],
  "aaos.reconciliation/1": ["核查结果", "在手机导入结果。只有确认缺失的资料才能重新发送。"],
} as const;

export function MobileMaterials({ panel, visible, onAdmitted, onOpen }: Props) {
  const [snapshot, setSnapshot] = useState<MobileSnapshotDto | null>(null);
  const [outgoing, setOutgoing] = useState<ReplyFile | null>(null);
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<MobileEntryDto | "revoke" | null>(null);
  const generation = useRef(0);
  const flight = useRef(false);
  const anchor = useRef<HTMLDivElement>(null);
  const confirmation = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLButtonElement | null>(null);
  useEffect(() => () => { generation.current++; }, []);
  useEffect(() => {
    if (!visible && panel.current?.open) panel.current.open = false;
  }, [visible, panel]);
  useEffect(() => { if (confirm) confirmation.current?.focus(); }, [confirm]);

  function closeView() {
    generation.current++;
    flight.current = false;
    setBusy(false);
    setConfirm(null);
    setOutgoing(null);
    setSnapshot(null);
    setNotice("");
    setProblem("");
  }

  async function run(
    request: MobileMaterialRequest | {action:"receive" | "reconcile"; file: File},
    row?: MobileEntryDto,
  ) {
    if (flight.current) return;
    flight.current = true;
    const token = ++generation.current;
    setBusy(true);
    setProblem("");
    setOutgoing(null);
    setNotice("");
    setConfirm(null);
    let submitted = false;
    try {
      let body: MobileMaterialRequest;
      let wire;
      if ("file" in request) {
        if (!snapshot?.active) throw new TransferNotice("请先导出本机交接目标。");
        const input = await readTransfer(request.file, request.action);
        if (token !== generation.current) return;
        body = {action: request.action, scope: snapshot.scope, wire_base64: input.wire_base64};
        wire = input.identity;
      } else {
        body = request;
      }
      submitted = true;
      const reply = await coreCommand<MobileMaterialResponse>("mobile_materials", {body});
      if (token !== generation.current) return;
      verifyTransfer(body, reply, row, wire);
      setSnapshot(reply.snapshot);
      setOutgoing(reply.file);
      if (reply.file?.format === "aaos.admitted/1") onAdmitted();
      if (reply.file || (body.action === "status" && body.before)) {
        requestAnimationFrame(() => {
          if (token === generation.current) anchor.current?.focus();
        });
      }
    } catch (error) {
      if (token !== generation.current) return;
      if (submitted || !(error instanceof TransferNotice) || !("file" in request)) setSnapshot(null);
      setProblem(error instanceof ApiError || error instanceof TransferNotice ? error.message :
        "没有确认交接结果。请保留原文件，刷新收件箱后再试。");
    } finally {
      if (token === generation.current) { flight.current = false; setBusy(false); }
    }
  }

  function saveFile(file: ReplyFile) {
    try {
      const [name] = fileInfo[file.format];
      downloadBytes(JSON.stringify(file), name + "-" + crypto.randomUUID().slice(0, 8) + ".aaoshandoff", "application/octet-stream");
      setNotice("已请求下载。请核对保存位置，再将文件交给自己的手机。");
      setProblem("");
    } catch {
      setProblem("未能发起下载。回件仍在这里，可以重试。");
    }
  }

  function choose(action: "receive" | "reconcile", label: string) {
    return <label className="exchange-choose-file" data-disabled={busy}>
      <span>{label}</span>
      <input type="file" aria-label={label} disabled={busy}
        accept={action === "receive" ? ".aaoshandoff" : ".aaoshandoff,.json"}
        onChange={e => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) void run({action, file});
        }} />
    </label>;
  }

  function select(row: MobileEntryDto, action: "admit" | "receipt") {
    if (!snapshot) return;
    void run({action, scope:snapshot.scope, operation_id:row.operation_id, request_sha256:row.request_sha256}, row);
  }

  function ask(row: MobileEntryDto | "revoke", button: HTMLButtonElement) {
    returnTo.current = button;
    setConfirm(row);
  }

  function cancel() {
    setConfirm(null);
    returnTo.current?.focus();
  }

  function confirmationRow(label: string, onConfirm: () => void) {
    return <div role="group" className="mobile-inbox-actions" aria-label={label}
      onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); cancel(); } }}>
      <span>{label}</span>
      <Button type="button" ref={confirmation} onClick={cancel}>取消</Button>
      <Button type="button" variant="primary" disabled={busy} onClick={onConfirm}>
        {confirm === "revoke" ? "确认撤销" : "确认入库"}
      </Button>
    </div>;
  }

  const replyId = outgoing?.format === "aaos.admitted/1" ? outgoing.receipt.operation_id
    : outgoing && "operation_id" in outgoing ? outgoing.operation_id : undefined;

  return <details className="mobile-materials" ref={panel} onToggle={e => {
    if (e.target !== e.currentTarget) return;
    if (e.currentTarget.open) void run({action:"status"});
    else closeView();
  }}>
    <summary>手机收件</summary>
    <div className="mobile-inbox-body" ref={anchor} tabIndex={-1} aria-busy={busy}>
      <div className="mobile-inbox-actions">
        <strong>{snapshot ? snapshot.active ? "交接已开启" : "交接未开启" : "本机收件箱"}</strong>
        <Button type="button" disabled={busy} onClick={() => void run({action:"status"})}>刷新收件箱</Button>
        {snapshot && <Button type="button" disabled={busy} onClick={() => void run({action:"issue",scope:snapshot.scope})}>导出交接目标</Button>}
        {snapshot?.active && <Button type="button" disabled={busy} onClick={e => ask("revoke", e.currentTarget)}>撤销交接</Button>}
        {snapshot?.revoked && <Button type="button" disabled={busy} onClick={() => void run({action:"revoke",scope:snapshot.scope})}>重新获取撤销记录</Button>}
      </div>
      {confirm === "revoke" && snapshot && confirmationRow("撤销后旧目标不能再收件或批准入库。已收资料会保留，未批准的资料将变成只读。", () => void run({action:"revoke",scope:snapshot.scope}))}
      <p>手动传递文件。先把本机的交接目标带到手机，再选择手机导出的资料包。每包最多 8 个附件，合计 8 MiB。只接收 PDF、字幕、笔记和链接。</p>
      <p>交接文件为明文，未签名。请只用自行制作的测试资料，在自己的设备之间传递。</p>
      <p>请妥善保管交接文件。完整本机备份保留收件记录，通用导出不含待收资料和交接目标。入库不会授权 AI，也不会改变阅读进度。</p>
      {snapshot?.active && <div className="mobile-inbox-actions">
        {choose("receive", "选择手机资料包")}
        {choose("reconcile", "选择手机核查请求")}
      </div>}
      {busy && <p role="status">正在核对本机记录…</p>}
      {problem && <p role="alert">{problem}</p>}
      {outgoing && <div className="mobile-inbox-reply">
        <div role="status">
          <strong>{fileInfo[outgoing.format][0]}已准备好</strong>
          {outgoing.format === "aaos.reconciliation/1" && <span>{outgoing.state === "present" ? " · 找到原收件，入库情况请查收件记录" : " · 未找到原收件"}</span>}
          <p>{fileInfo[outgoing.format][1]}</p>
          {replyId && <details><summary>核对回件编号</summary><p>手机交接记录中的操作 ID <bdi>{replyId}</bdi></p></details>}
          {notice && <p>{notice}</p>}
        </div>
        <Button type="button" variant="primary" disabled={busy} onClick={() => saveFile(outgoing)}>下载回件</Button>
        {outgoing.format === "aaos.admitted/1" && outgoing.sources.map((s,i) =>
          <Button key={s.source_id} type="button" onClick={() => onOpen(s.source_id, s.source_revision)}>打开第 {i+1} 份原件</Button>)}
      </div>}
      {!!snapshot?.unreadable && <p role="alert">本页有 {snapshot.unreadable} 条记录未通过完整性检查。请保留原包并核对本机备份。</p>}
      {snapshot && !snapshot.entries.length && !snapshot.unreadable && <p>还没有收到手机资料。</p>}
      {!!snapshot?.entries.length && <ul className="mobile-inbox-entries" aria-label="手机收件记录">
        {snapshot.entries.map(row => <li key={row.operation_id} aria-current={replyId === row.operation_id || undefined}>
          <h4>{localDateTime(row.received_at)} · {row.admitted ? "已入库" : "已收件，未入库"}{!row.active && " · 旧目标只读"}</h4>
          <details><summary>{replyId === row.operation_id && <strong>本次回件 · </strong>}核对交接编号</summary>
            <p>手机交接记录中的操作 ID <bdi>{row.operation_id}</bdi></p></details>
          {!row.active && !row.admitted && <p>旧授权已失效。这批资料不能再批准或重发。仍需入库时，在手机打开资料并点“另存原件”，再用上方“选择文件并导入”导入原文件。请勿选择旧交接包。</p>}
          {row.items.map(item => <p key={item.sha256}>
            <bdi>{item.name}</bdi> · {kindName[item.kind]} · {item.size.toLocaleString()} 字节
          </p>)}
          {row.active && <div className="mobile-inbox-actions">
            <Button type="button" disabled={busy} onClick={() => select(row,"receipt")}>重新获取收件回执</Button>
            {row.admitted
              ? <Button type="button" disabled={busy} onClick={() => select(row,"admit")}>重新获取入库回执</Button>
              : <Button type="button" disabled={busy} onClick={e => ask(row,e.currentTarget)}>批准入库</Button>}
          </div>}
          {confirm === row && confirmationRow(`请与手机交接记录核对操作 ID ${row.operation_id}。将这批原件存入本机资料库，保留原来的文件。`, () => select(row,"admit"))}
        </li>)}
      </ul>}
      {snapshot?.next_before != null && <Button type="button" disabled={busy} onClick={() => void run({action:"status",before:snapshot.next_before!})}>查看更早收件</Button>}
    </div>
  </details>;
}

import { MacCustodyDirectory,useMacPickerStatus,pickerMessage } from "./MacCustodyPicker";
import { isMobileTransfer } from "../presentation/mobileTransfer";
import { relationSourcePath, type FolderBatchSelection, type FolderMemberSelection } from "../presentation/ingestRelations";
import { useJobJournal, JobJournalRecovery } from "../presentation/useJobJournal";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { coreCommand } from "../api/core";
import type { IngestBatchDto, IngestBatchesDto } from "../api/generated/core-contract";
import { ApiError, type JobAdmissionRefusal } from "../api/client";
import { FolderBatchTasks } from "./FolderBatchTasks";
import { FrozenCapabilityRecovery } from "./FrozenCapabilityRecovery";
import { recoverableJobRefusal } from "../api/jobAdmission";
import { conversionKindFor } from "../api/conversionKinds";
import { confirmedImport, type ImportReceipt } from "../presentation/importReceipt";
import { sha256 as contentSha256 } from "../presentation/exchangeProof";
import { RawReceiptButton } from "./DiagnosticConsole";
import { failureMessage, userErrorMessage } from "../presentation/labels";
import { conversionRecovery } from "../presentation/conversionRecovery";
import { ConversionRecoveryNotice } from "./ConversionRecoveryNotice";
import type { BoundedJobCommand, JobStatus } from "./BoundedJobPanel";
import { freezeFolderAttempt, folderCancelAck, folderExecutionAck, freshAttemptEligible, jobState, pollFolderAttempt, readFolderStatus, terminalJobState, type FolderAttempt, type JobState } from "../presentation/folderIngestExecution";

const MAX_FILES = 200; // per-batch budget; already-handled and explicitly-excluded items never re-consume it
const MAX_BYTES = 64 * 1024 * 1024;
const EXCLUDED_DIRS = new Set([".git", ".hg", ".svn", "node_modules", "__pycache__", ".venv", "venv",
  ".project-local", ".hermes", ".cache", "dist", "build", "target"]);
// Compared case-insensitively, matching `directory_batch.py`'s `part.casefold()` rule; on Windows
// the file system is case-insensitive, so `.CODEX` is the same private state as `.codex`.
const PRIVATE_STATE = new Set([".zcode", ".codex", ".hermes", ".openhuman", ".git"]);

type RefusalState = "跳过：隐藏路径" | "跳过：排除目录" | "未导入：超过大小上限";
type Refusal = { relative: string; bytes: number; state: RefusalState; detail: string };
type RowState = "WAIT_FILE" | JobState | RefusalState | "UNKNOWN" | "ORIGINAL_ONLY" | "IMPORT_FAILED" | "ENQUEUE_FAILED" | "IDENTITY_CONFLICT";
type Row = { key: string; batch_id: string; relative: string; bytes: number; state: RowState; detail: string; last_error_message?: string;
  source_id?: string; sha256?: string; job_id?: string; kind?: string; status?: JobStatus;
  attempt?: FolderAttempt; cancelPending?: boolean; executionRefused?: boolean; admissionProof?:JobAdmissionRefusal; capabilityBusy?:boolean };
const LABEL: Record<RowState, string> = {
  queued:"已入队", pending:"已入队", running:"作业运行中", leased:"作业运行中", starting:"作业运行中",
  succeeded:"已成功", failed:"失败待处理", cancelled:"已取消", rejected:"已拒绝",
  WAIT_FILE:"未上传", UNKNOWN:"处理结果待确认", ORIGINAL_ONLY:"仅保管原件", IMPORT_FAILED:"原件导入未确认",
  ENQUEUE_FAILED:"转换未入队", IDENTITY_CONFLICT:"作业身份冲突",
  "跳过：隐藏路径":"跳过：隐藏路径", "跳过：排除目录":"跳过：排除目录", "未导入：超过大小上限":"未导入：超过大小上限",
};

// A folder status confirms delivery, not how much speech was transcribed.
// Opening the pinned job verifies its loss report in JobContent.
const MEDIA_REVIEW = "媒体结果待核对";
function mediaNeedsReview(state: RowState, kind?: string) {
  return state === "succeeded" && (kind === "transcribe" || kind === "video");
}
function rowLabel(state: RowState, kind?: string) {
  return mediaNeedsReview(state, kind) ? MEDIA_REVIEW : LABEL[state];
}

function folderFailureSummary(status: JobStatus): string {
  const fallback = "转换未完成，请查看诊断详情核对原因。";
  if (status.state !== "failed" || !status.error) return fallback;
  const recovery = conversionRecovery(status);
  if (recovery) return recovery.summary;
  const safeSummary = (message: unknown) => {
    const summary = userErrorMessage(message);
    return summary === userErrorMessage(null) ? fallback : summary;
  };
  const error = status.error.trim();
  if (!error.startsWith("{")) return safeSummary(error);
  try {
    const result = JSON.parse(error);
    // The outer status has already passed readFolderStatus's row/source checks.
    // An embedded worker response must also belong to this exact failed attempt.
    if (!result || result.schema !== "archeaxis.worker-response/v1" || result.type !== "job_result"
      || result.status !== "failed" || result.job_id !== status.job_id
      || !status.request_id || result.request_id !== status.request_id
      || !Number.isSafeInteger(status.attempt) || Number(status.attempt) < 1 || result.attempt !== status.attempt
      || !result.error || typeof result.error.code !== "string" || typeof result.error.message !== "string"
      || typeof result.error.retryable !== "boolean") return fallback;
    if (result.error.code === "AAK-WORKER-003" && result.error.message === "File is not a zip file") {
      return "文档结构无法读取，请检查文件格式或文件是否损坏。";
    }
    return safeSummary(result.error.message);
  } catch { return fallback; }
}
// Stable module-level finite port: no component render changes the command identity.
const folderCommand: BoundedJobCommand = (operation, payload) => coreCommand(operation, payload);

function base64Of(buffer: ArrayBuffer): string {
  const content = new Uint8Array(buffer);
  let binary = "";
  for (let offset = 0; offset < content.length; offset += 8192) {
    binary += String.fromCharCode(...content.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

/** The picked folder's own name, or null when the selection does not look like one folder. */
function folderOf(files: File[]): string | null {
  const roots = new Set(files.map((file) => (file.webkitRelativePath || file.name).split("/")[0]));
  return roots.size === 1 ? [...roots][0] : null;
}

/** The path stored as the original's name: inside the folder, without the folder's own name. */
function relativeOf(file: File): string {
  const path = file.webkitRelativePath || file.name;
  const parts = path.split("/");
  return parts.length > 1 ? parts.slice(1).join("/") : path;
}

/** The full visible path the picker handed over, including the root folder's own name. */
function visiblePathOf(file: File): string {
  return file.webkitRelativePath || file.name;
}

/** A private-state segment anywhere in the visible path, root name included, case-insensitively. */
function privateVisibleSegment(file: File): string | null {
  return (visiblePathOf(file).split("/").find((part) => PRIVATE_STATE.has(part.toLowerCase())) ?? null);
}

function refuseBeforeUpload(relative: string, bytes: number): Refusal | null {
  const segments = relative.split("/");
  if (segments.some((part) => part.startsWith("."))) {
    return { relative, bytes, state: "跳过：隐藏路径", detail: "以点开头的路径不进入原件库。" };
  }
  if (segments.some((part) => EXCLUDED_DIRS.has(part.toLowerCase()))) {
    return { relative, bytes, state: "跳过：排除目录", detail: "构建与依赖目录不是用户的文档。" };
  }
  if (bytes > MAX_BYTES) {
    return { relative, bytes, state: "未导入：超过大小上限", detail: `原件导入上限为 ${MAX_BYTES / 1024 / 1024} MiB。` };
  }
  return null;
}

const FILES_PER_PAGE = 24;

function folderTally(list: Row[]) {
  const counts = new Map<RowState, number>();
  let retained = 0, media = 0;
  for (const row of list) {
    if (mediaNeedsReview(row.state, row.kind)) media++;
    else counts.set(row.state, (counts.get(row.state) ?? 0) + 1);
    if (row.source_id) retained++;
  }
  const count = (...states: RowState[]) => states.reduce((n, state) => n + (counts.get(state) ?? 0), 0);
  const results: [string, number][] = [
    ["已入队", count("queued", "pending")], ["运行中", count("running", "leased", "starting")],
    ["已成功", count("succeeded")], [MEDIA_REVIEW, media], ["失败待处理", count("failed")], ["已取消", count("cancelled")],
    ["已拒绝", count("rejected")], ["仅保管", count("ORIGINAL_ONLY")], ["处理结果待确认", count("UNKNOWN")],
    ["冲突", count("IDENTITY_CONFLICT")], ["未入队", count("ENQUEUE_FAILED")],
    ["原件导入未确认", count("IMPORT_FAILED")], ["未上传", count("WAIT_FILE")],
    ["跳过", count("跳过：隐藏路径", "跳过：排除目录", "未导入：超过大小上限")],
  ];
  return ["原件已保管 " + retained, ...results.filter(([, n]) => n > 0).map(([name, n]) => name + " " + n)].join(" · ");
}

// Only the visible rows mount diagnostic and recovery controls. Execution and
// cancellation keep the full, ordered selection and the original request IDs.
function FileRows({ list, label, locked, children }: {
  list: Row[]; label: string; locked: boolean; children: (row: Row) => ReactNode;
}) {
  const [index, setIndex] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  const total = Math.ceil(list.length / FILES_PER_PAGE);
  const page = Math.min(index, total - 1);
  const start = page * FILES_PER_PAGE;
  const pending = list.findIndex(row => row.attempt || row.cancelPending);
  function turn(next: number) {
    setIndex(next);
    if (!viewport.current) return;
    viewport.current.scrollTop = 0;
    viewport.current.scrollLeft = 0;
    viewport.current.focus({preventScroll: true});
  }
  return <>
    {total > 1 && <div className="folder-row-pages" role="group" aria-label={label + "分页"}>
      <span aria-live="polite">第 {start + 1}–{Math.min(start + FILES_PER_PAGE, list.length)} 项，共 {list.length} 项</span>
      {pending >= 0 && Math.floor(pending / FILES_PER_PAGE) !== page &&
        <button type="button" disabled={locked} onClick={() => turn(Math.floor(pending / FILES_PER_PAGE))}>定位待确认文件</button>}
      <button type="button" aria-label="第一页文件" disabled={locked || page === 0} onClick={() => turn(0)}>首页</button>
      <button type="button" aria-label="上一页文件" disabled={locked || page === 0} onClick={() => turn(page - 1)}>上一页</button>
      <span>{page + 1} / {total}</span>
      <button type="button" aria-label="下一页文件" disabled={locked || page + 1 === total} onClick={() => turn(page + 1)}>下一页</button>
      <button type="button" aria-label="最后一页文件" disabled={locked || page + 1 === total} onClick={() => turn(total - 1)}>末页</button>
    </div>}
    <div ref={viewport} className="folder-ingest-table-scroll" role="region" aria-label={label} tabIndex={0}>
      <table className="data-table">
        <thead><tr>{["文件夹内路径","字节","原件","转换结果","说明","操作"].map(name => <th scope="col" key={name}>{name}</th>)}</tr></thead>
        <tbody>{list.slice(start, start + FILES_PER_PAGE).map(children)}</tbody>
      </table>
    </div>
  </>;
}

type FolderIngestProps = {
  onOpenSource?: (sourceId: string, jobId?: string, revision?:string) => void;
  onSelectRelations?:(selection:FolderMemberSelection)=>void;
  requestedBatch?:FolderBatchSelection | FolderMemberSelection;
};
export function FolderIngest(props:FolderIngestProps) {
  const mac=useMacPickerStatus();
  if(mac==="OTHER")return <ExistingFolderIngest {...props}/>;
  if(mac==="CHECKING")return <section aria-label="Mac 原件目录选择" role="status">正在确认本机原件接入能力…</section>;
  if(mac==="UNAVAILABLE")return <section aria-label="Mac 原件目录选择" role="status">{pickerMessage.UNAVAILABLE}</section>;
  return <MacCustodyDirectory onOpenSource={props.onOpenSource}/>;
}
function ExistingFolderIngest({ onOpenSource, onSelectRelations, requestedBatch }: {
  onOpenSource?: (sourceId: string, jobId?: string, revision?:string) => void;
  onSelectRelations?:(selection:FolderMemberSelection)=>void;
  requestedBatch?:FolderBatchSelection | FolderMemberSelection;
}) {
  const journal=useJobJournal("folder");
  const [rows, setRows] = useState<Row[]>([]), [folder, setFolder] = useState<string | null>(null);
  const [batchId, setBatchId] = useState<string | null>(null), [message, setMessage] = useState("");
  const [step, setStep] = useState<"register" | "import" | "convert" | "inspect">("inspect");
  const startButton = useRef<HTMLButtonElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false), [remaining, setRemaining] = useState(0), [cancelBusy, setCancelBusy] = useState(false);
  const rowsRef = useRef<Row[]>([]), queue = useRef(new Map<string, File>()), handled = useRef(new Set<string>());
  const folderRef = useRef<string | null>(null), batchRef = useRef<string | null>(null);
  const running = useRef(false), stopAfter = useRef(false), cancelFlight = useRef(false);
  const capabilityFlight = useRef(false);
  const mounted = useRef(true), epoch = useRef(0), active = useRef<{ key: string; attempt: FolderAttempt } | null>(null);
  const timers = useRef(new Map<number, () => void>()), callback = useRef(onOpenSource); callback.current = onOpenSource;
  const owner = `folder-ingest-${useId()}`;
  const durable = useRef<IngestBatchDto | null>(null);
  const [failure,setFailure]=useState<unknown>(null);
  useEffect(()=>{setFailure(null);},[batchId]);
  function reportFailure(error:unknown){setFailure(error instanceof Error?{name:error.name,message:error.message}:error);return failureMessage(error);}
  const ordinals = useRef(new Map<string, number>());
  const [showHistory, setShowHistory] = useState(false);
  const historyButton = useRef<HTMLButtonElement>(null);
  const [needsFiles,setNeedsFiles]=useState(false),[manifestPending,setManifestPending]=useState(false);
  const registration=useRef<Record<string,unknown>[]|null>(null);
  async function restoreBatch(batch:string,pin?:FolderBatchSelection | FolderMemberSelection){
    const generation=lock();if(generation===null)return;
    try{
      let page=await coreCommand<IngestBatchDto>("ingest_batch_get",{batch_id:batch});
      const head=page, members=[...page.members];
      if(head.batch_id!==batch||pin&&(head.workspace_id!==pin.workspace_id||head.restore_epoch!==pin.restore_epoch)){
        throw new Error("所选批次或工作区身份已变化，请重新选择。");
      }
      while(page.next_ordinal!==null){
        const after=page.next_ordinal;
        page=await coreCommand<IngestBatchDto>("ingest_batch_get",{batch_id:batch,after_ordinal:after});
        if(page.batch_id!==batch||page.workspace_id!==head.workspace_id||page.restore_epoch!==head.restore_epoch
          ||page.next_ordinal!==null&&page.next_ordinal<=after||members.length+page.members.length>10000){
          throw new Error("批次分页或工作区恢复身份已变化，请重新读取。");
        }
        members.push(...page.members);
      }
      if(!current(generation))return;
      if(pin && "ordinal" in pin){
        const matches=members.filter(member=>member.ordinal===pin.ordinal);
        if(matches.length!==1 || matches[0].source_id!==pin.source_id || matches[0].source_revision!==pin.source_revision){
          throw new Error("批次里的原件或版本已变化，请重新选择。");
        }
      }
      setShowHistory(false);
      followAction.current = true;
      durable.current={...head,members};registration.current=null;setManifestPending(false);
      batchRef.current=batch;folderRef.current=head.folder_label;setBatchId(batch);setFolder(head.folder_label);
      queue.current.clear();handled.current.clear();ordinals.current.clear();setRemaining(0);
      const restored: Row[] = [];
      for(const m of members){
        ordinals.current.set(m.relative_path,m.ordinal);
        const refusal=refuseBeforeUpload(m.relative_path,m.byte_length);
        restored.push({key:`${batch}:${m.relative_path}`,batch_id:batch,relative:m.relative_path,bytes:m.byte_length,
          source_id:m.source_id??undefined,sha256:m.source_revision??undefined,job_id:m.job_id??undefined,kind:m.kind??undefined,
          state:refusal?.state??(m.job_id?jobState(m.job_state):m.source_id?"ORIGINAL_ONLY":"WAIT_FILE"),
          detail:refusal?.detail??(m.source_id?"已读取保存的原件和处理状态；未自动执行。":"原文件内容未上传；需重新选择文件夹。")});
        if(m.source_id||refusal)handled.current.add(m.relative_path);
      }
      update(old => [...old.filter(row => row.batch_id !== batch), ...restored]);
      setNeedsFiles(members.some(m=>!m.source_id&&m.disposition==="pending")||!head.complete);
      setMessage("已读取历史批次。未上传的文件需重新选择，没有启动转换。");
    }catch(error){if(current(generation))setMessage(`批次未完整读回：${reportFailure(error)}`);}
    finally{unlock(generation);}
  }
  async function registerSelection(){
    const generation=lock("register");if(generation===null)return;
    let ready=false;
    try{
      if(!registration.current){
        const identity=durable.current??await coreCommand<IngestBatchesDto>("ingest_batches_list",{});
        if(!current(generation))return;
        const files=[...queue.current.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0);
        const members=files.map(([relative,file],ordinal)=>{
          ordinals.current.set(relative,ordinal);
          const state=refuseBeforeUpload(relative,file.size)?.state;
          return {ordinal,relative_path:relative,byte_length:file.size,disposition:state==="跳过：隐藏路径"?"excluded_hidden":state==="跳过：排除目录"?"excluded_directory":state?"too_large":"pending"};
        });
        registration.current=[];
        for(let offset=0;offset<members.length;offset+=200)registration.current.push({
          workspace_id:identity.workspace_id,restore_epoch:identity.restore_epoch,batch_id:batchRef.current,
          folder_label:folderRef.current,expected_members:members.length,members:members.slice(offset,offset+200),
        });
      }
      for(const body of registration.current){
        if(stopAfter.current)throw new Error("已停止后续清单登记；原批次保留。");
        const receipt=await coreCommand<IngestBatchDto>("ingest_batch_register",{body});
        if(!current(generation))return;
        if(receipt.batch_id!==batchRef.current||receipt.workspace_id!==body.workspace_id||receipt.restore_epoch!==body.restore_epoch)throw new Error("批次登记回执身份不匹配");
        durable.current=receipt;
      }
      if(!durable.current?.complete)throw new Error("清单尚不完整；未上传或入队。");
      registration.current=null;setManifestPending(false);setNeedsFiles(false);
      if(stopAfter.current){
        setRemaining([...queue.current.keys()].filter(relative=>!handled.current.has(relative)).length);
        setMessage("清单已登记；已停止后续导入，需明确继续下一批。");
      }else ready=true;
    }catch(error){if(current(generation)){setManifestPending(true);setMessage(`清单登记未确认：${reportFailure(error)}；保留相同批次，可核对历史或重试登记。`);}}
    finally{unlock(generation);}
    if(ready&&current(generation))await runBatch();
  }
  async function retryImport(key:string){
    const row=rowsRef.current.find(item=>item.key===key);
    if(!row||row.batch_id!==batchRef.current)return;
    const file=queue.current.get(row.relative);
    if(!file){setNeedsFiles(true);setMessage("原文件句柄不可用，请重新选择此批次文件夹。");return;}
    const generation=lock();if(generation===null)return;
    try{const result=await processFile(file,row.relative,row.batch_id,generation);if(result&&current(generation))replace(result);}
    finally{unlock(generation);}
  }
  async function enqueueRetained(key:string){
    const row=rowsRef.current.find(item=>item.key===key),identity=durable.current;
    if(!row?.source_id||!row.sha256||!identity||row.batch_id!==identity.batch_id)return;
    const kind=conversionKindFor(row.relative);if(!kind)return;
    const generation=lock();if(generation===null)return;
    try{
      const receipt=await coreCommand<{job_id:string;state:string}>("ingest_member_enqueue",{batch_id:row.batch_id,body:{
        workspace_id:identity.workspace_id,restore_epoch:identity.restore_epoch,ordinal:ordinals.current.get(row.relative),
        source_id:row.source_id,source_revision:row.sha256,kind}});
      if(current(generation)&&receipt.job_id===`folder-${kind}-${row.sha256}`)patch(key,{job_id:receipt.job_id,kind,state:jobState(receipt.state),detail:"已核对成员并入队；尚未执行。"});
    }catch(error){if(current(generation))setMessage(`入队未确认：${reportFailure(error)}；来源保留。`);}
    finally{unlock(generation);}
  }
  function current(generation: number) { return mounted.current && epoch.current === generation; }
  function publish() { if (mounted.current) window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: { owner, dirty: running.current || rowsRef.current.some(row => !!row.attempt || row.cancelPending) } })); }
  function update(transform: (old: Row[]) => Row[]) {
    if (!mounted.current) return;
    rowsRef.current = transform(rowsRef.current); setRows(rowsRef.current); publish();
  }
  function patch(key: string, value: Partial<Row>) { update(old => old.map(row => row.key === key ? { ...row, ...value } : row)); }
  function replace(row: Row) { update(old => old.some(item => item.key === row.key) ? old.map(item => item.key === row.key ? row : item) : [...old, row]); }
  function wait(ms: number): Promise<void> { return new Promise(resolve => { const timer = window.setTimeout(() => { timers.current.delete(timer); resolve(); }, ms); timers.current.set(timer, resolve); }); }
  useEffect(() => { mounted.current = true; return () => {
    mounted.current = false; epoch.current++; for (const [timer, resolve] of timers.current) { window.clearTimeout(timer); resolve(); } timers.current.clear();
    window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: { owner, dirty: false } }));
  }; }, [owner]);
  async function processFile(file: File, relative: string, batch: string, generation: number): Promise<Row | null> {
    const base = { key: `${batch}:${relative}`, batch_id: batch, relative, bytes: file.size };
    const refusal = refuseBeforeUpload(relative, file.size);
    if (refusal) { handled.current.add(relative); return { ...base, ...refusal }; }
    let imported: ImportReceipt;
    try {
      const bytes = await file.arrayBuffer();
      const expectedSha256 = await contentSha256(new Uint8Array(bytes));
      const content_base64 = base64Of(bytes); if (!current(generation)) return null;
      const identity=durable.current;
      if(!identity?.complete||identity.batch_id!==batch)throw new Error("已保存的文件清单与当前批次尚未核对。");
      const ordinal=ordinals.current.get(relative);
      const receipt=await coreCommand<{batch_id:string;ordinal:number}>("ingest_member_import", { batch_id:batch,body: {
        workspace_id:identity.workspace_id,restore_epoch:identity.restore_epoch,
        ordinal,expected_sha256:expectedSha256,content_base64 } });
      if(receipt.batch_id!==batch||receipt.ordinal!==ordinal)throw new Error("成员导入回执身份不匹配。");
      imported=confirmedImport(receipt,expectedSha256);
      if (!current(generation)) return null;
      handled.current.add(relative);
    } catch (error) {
      if (!current(generation)) return null;
      handled.current.add(relative); return { ...base, state: "IMPORT_FAILED", detail: failureMessage(error), last_error_message: error instanceof Error ? error.message : String(error) };
    }
    const {source_id, sha256} = imported, kind = conversionKindFor(relative);
    if (!kind) return { ...base, source_id, sha256, state: "ORIGINAL_ONLY", detail: "当前未提供此格式的转换方式；原件已单独保存，未安排转换。" };
    const job_id = `folder-${kind}-${sha256}`, original = { ...base, source_id, sha256, kind, job_id };
    try {
      const identity=durable.current!;
      const receipt = await coreCommand<{ job_id?: unknown; state?: unknown }>("ingest_member_enqueue", { batch_id:batch,body: {
        workspace_id:identity.workspace_id,restore_epoch:identity.restore_epoch,ordinal:ordinals.current.get(relative),
        kind,source_id,source_revision:sha256 } });
      if (!current(generation)) return null;
      if (receipt.job_id !== job_id) return { ...original, state: "UNKNOWN", detail: "转换入队回执身份不匹配；未执行任何作业。" };
      const state = jobState(receipt.state);
      const row: Row = { ...original, state, detail: `原件已保留${imported.duplicate ? "（相同内容的原件已存在）" : ""}；转换状态：${rowLabel(state,kind)}。` };
      if (!["queued", "pending"].includes(state)) {
        try { row.status = await readFolderStatus(folderCommand, job_id, source_id); if (!current(generation)) return null; row.state = jobState(row.status.state); }
        catch { row.detail += " 当前新尝试条件未读回；不会自动重执行。"; }
      }
      return row;
    } catch (error) {
      if (!current(generation)) return null;
      const explicitlyRefused=error instanceof ApiError && error.status>=400 && error.status<500;
      return { ...original, state: error instanceof ApiError && error.status === 409 ? "IDENTITY_CONFLICT" : explicitlyRefused ? "ENQUEUE_FAILED" : "UNKNOWN",
        detail: error instanceof ApiError && error.status === 409 ? `同一作业标识持有不同的 ${kind} 参数，需人工核对。` : `原件已保留，${kind} 入队未确认；请查看处理进度，不会自动执行。` };
    }
  }
  function lock(operation: typeof step = "inspect"): number | null {
    if (capabilityFlight.current || running.current) return null;
    running.current = true; stopAfter.current = false;
    setStep(operation); setMessage(""); setBusy(true); publish();
    return epoch.current;
  }
  function unlock(generation: number) { if (!current(generation)) return; running.current = false; setBusy(false); active.current = null; publish(); }
  async function runBatch() {
    const generation = lock("import"); if (generation === null) return;
    const batch = batchRef.current!;
    const next = [...queue.current.keys()].filter(relative => !handled.current.has(relative)).sort((a, b) => a.localeCompare(b)).slice(0, MAX_FILES);
    try {
      for (const relative of next) {
        if (!current(generation) || stopAfter.current) break;
        const row = await processFile(queue.current.get(relative)!, relative, batch, generation);
        if (!current(generation)) return; if (row) replace(row);
      }
      const left = [...queue.current.keys()].filter(relative => !handled.current.has(relative)).length;
      if (current(generation)) {
        setRemaining(left);
        setMessage([stopAfter.current ? "已停止后续导入" : "", left ? "剩余 " + left + " 项待下一批" : ""].filter(Boolean).join(" · "));
        window.dispatchEvent(new Event("archeaxis-job-changed"));
      }
    } finally { unlock(generation); }
  }
  function statusPatch(key: string, status: JobStatus) {
    const row=rowsRef.current.find(item=>item.key===key);
    const frozen=row?.attempt;
    if(journal.available&&frozen&&terminalJobState(status.state)&&status.request_id===frozen.request_id){
      void journal.clear(frozen.request_id).then(()=>{if(mounted.current&&rowsRef.current.some(row=>row.key===key&&row.attempt?.request_id===frozen.request_id))patch(key,{attempt:undefined,cancelPending:false,executionRefused:false,admissionProof:undefined});}).catch(()=>{if(mounted.current&&rowsRef.current.some(row=>row.key===key&&row.attempt?.request_id===frozen.request_id))patch(key,{detail:"处理结果已记录，但待处理记录尚未确认清理；本次处理记录仍保留，请再核对状态。"});});
    }
    const terminal = terminalJobState(status.state);
    const state = jobState(status.state);
    patch(key, { status, state, detail: status.state === "failed" ? `原件已保留；${folderFailureSummary(status)}` : terminal ? `转换状态：${rowLabel(state,row?.kind)}；原件已保留。${status.error ? ` ${status.error}` : ""}` : `转换状态：${LABEL[state]}；最终结果尚未确认。`,
      ...(terminal && !journal.available ? { attempt: undefined, cancelPending: false, executionRefused: false, admissionProof:undefined, capabilityBusy:false } : {}) });
  }
  async function executeOne(key: string, mode: "queued" | "fresh" | "same", generation: number) {
    let row = rowsRef.current.find(item => item.key === key);
    if (!row?.job_id || !row.source_id) return;
    if (mode !== "same") {
      try {
        const checked = await readFolderStatus(folderCommand, row.job_id, row.source_id);
        if (!current(generation)) return; statusPatch(key, checked);
        if (mode === "fresh" ? !freshAttemptEligible(checked) : !["queued", "pending"].includes(checked.state)) {
          // Another path may point to the very same completed conversion.
          if (mode === "fresh") setMessage("暂时不能重新处理，原件、历史与错误记录已保留。");
          return;
        }
      } catch (error) {
        if (current(generation)) { patch(key, { state:"UNKNOWN", last_error_message:error instanceof Error?error.message:String(error), detail:`执行前状态未确认：${failureMessage(error)}；未创建执行请求。` }); stopAfter.current = true; }
        return;
      }
    }
    row = rowsRef.current.find(item => item.key === key)!;
    const attempt = mode === "same" ? row.attempt : freezeFolderAttempt(row.job_id!);
    if (!attempt || mode === "same" && row.executionRefused) return;
    const source = row.source_id!;
    const belongs = () => current(generation) && rowsRef.current.some(item => item.key === key && item.attempt?.request_id === attempt.request_id);
    patch(key, { attempt, state: "UNKNOWN", detail: "已保留本次处理记录；等待处理结果，本次最多等待 90 秒。", executionRefused: false, admissionProof:undefined }); active.current = { key, attempt };
    try {
      if(!row.sha256||!row.kind)throw new Error("来源与种类身份缺失；未执行。");
      await journal.stage({source_id:source,source_revision:row.sha256,kind:row.kind,job_id:attempt.job_id,request_id:attempt.request_id,body:attempt.body,mode:"single",relative:row.relative});
      if(!belongs())return;
      const receipt = await folderCommand("job_execute", { job_id: attempt.job_id, request_id: attempt.request_id, body: attempt.body });
      if (!belongs()) return;
      folderExecutionAck(receipt, attempt); // An ACK is not a terminal readback.
      await pollFolderAttempt(folderCommand, attempt, source, belongs, status => { if (belongs()) statusPatch(key, status); }, wait);
      if (current(generation)) window.dispatchEvent(new Event("archeaxis-job-changed"));
    } catch (error) {
      if (belongs()) {
        const recovery = recoverableJobRefusal(error, attempt, source, row.kind);
        patch(key, { state: "UNKNOWN", executionRefused: error instanceof ApiError && error.status >= 400 && error.status < 500 && !recoverableJobRefusal(error, attempt, source, row.kind),
          admissionProof:recovery?(error as ApiError).jobAdmission:undefined,
          last_error_message:error instanceof Error?error.message:String(error), detail: recovery ? "本地服务已确认上次处理未受理；此功能已禁用。可在此启用，本次处理记录仍保留；之后另点“重试上次处理”。" : `执行未确认：${failureMessage(error)}；保留本次处理记录；仅重试上次处理或查看进度，不会另行创建处理任务。` });
        stopAfter.current = true;
      }
    } finally { if (active.current?.attempt.request_id === attempt.request_id) active.current = null; }
  }
  async function executeBatch() {
    const generation = lock("convert"); if (generation === null) return;
    try {
      const keys = rowsRef.current.filter(row => row.batch_id===batchRef.current && ["queued", "pending"].includes(row.state) && row.job_id && !row.attempt).map(row => row.key);
      for (const key of keys) { if (!current(generation) || stopAfter.current) break; await executeOne(key, "queued", generation); }
      if (current(generation) && stopAfter.current) setMessage("已停止后续转换，当前文件的处理记录已保留。");
    } finally { unlock(generation); }
  }
  async function rowAction(key: string, mode: "fresh" | "same" | "read") {
    const generation = lock(); if (generation === null) return;
    try {
      const row = rowsRef.current.find(item => item.key === key);
      if (!row?.job_id || !row.source_id) return;
      if (mode === "read") {
        const attempt = row.attempt, source = row.source_id;
        const belongs = () => current(generation) && (!attempt || rowsRef.current.some(item => item.key === key && item.attempt?.request_id === attempt.request_id));
        const status = await readFolderStatus(folderCommand, row.job_id, source, attempt);
        if (belongs()) statusPatch(key, status);
        if (attempt && belongs() && !terminalJobState(status.state)) await pollFolderAttempt(folderCommand, attempt, source, belongs, status => { if (belongs()) statusPatch(key,status); }, wait);
      }
      else await executeOne(key, mode, generation);
    } catch (error) { if (current(generation)) setMessage(`状态或新尝试条件未确认：${reportFailure(error)}；本次处理记录和历史仍保留。`); }
    finally { unlock(generation); }
  }
  async function cancel(key: string) {
    const row = rowsRef.current.find(item => item.key === key), attempt = row?.attempt;
    if (!row?.source_id || !attempt || cancelFlight.current || capabilityFlight.current) return;
    const generation = epoch.current; cancelFlight.current = true; setCancelBusy(true); stopAfter.current = true;
    const belongs = () => current(generation) && rowsRef.current.some(item => item.key === key && item.attempt?.request_id === attempt.request_id);
    patch(key, { cancelPending: true, detail: "取消待确认；继续读回当前转换，202 不等于已取消。" });
    try {
      const receipt = await folderCommand("job_execution_cancel", { job_id: attempt.job_id, request_id: attempt.request_id });
      if (!belongs()) return; folderCancelAck(receipt, attempt);
      const status = await readFolderStatus(folderCommand, attempt.job_id, row.source_id, attempt);
      if (belongs()) statusPatch(key, status);
      if (belongs() && !terminalJobState(status.state)) await pollFolderAttempt(folderCommand, attempt, row.source_id, belongs, status => { if (belongs()) statusPatch(key,status); }, wait);
    } catch (error) { if (belongs()) patch(key, { last_error_message:error instanceof Error?error.message:String(error), detail: `取消未确认：${failureMessage(error)}；同身份取消可重试，原件和当前尝试保留。` }); }
    finally { cancelFlight.current = false; if (current(generation)) setCancelBusy(false); }
  }
  function open(row: Row) {
    if (capabilityFlight.current || running.current || rowsRef.current.some(item => item.attempt || item.cancelPending)) { setMessage("仍有正在处理或结果待确认的任务，请先核对状态再打开来源；批次与原件保留。"); return; }
    if (row.source_id) callback.current?.(row.source_id, row.state === "succeeded" ? row.job_id : undefined, row.sha256);
  }
  function selectRelations(row:Row) {
    const saved=durable.current,ordinal=ordinals.current.get(row.relative);
    if(running.current||capabilityFlight.current||rowsRef.current.some(item=>item.attempt||item.cancelPending)||!saved||saved.batch_id!==row.batch_id||ordinal===undefined||!row.source_id||!row.sha256)return;
    onSelectRelations?.({batch_id:row.batch_id,ordinal,workspace_id:saved.workspace_id,restore_epoch:saved.restore_epoch,source_id:row.source_id,source_revision:row.sha256});
  }
  const capabilityBusy = rows.some(row=>row.capabilityBusy);
  const hasAttempt = rows.some(row => !!row.attempt || row.cancelPending);
  const selected = rows.filter(row => row.batch_id === batchId);
  const prior = rows.filter(row => row.batch_id !== batchId && row.batch_id !== "recovered");
  const recovered = rows.filter(row => row.batch_id === "recovered");
  const queued = selected.some(row => row.state === "queued" || row.state === "pending");
  const followAction = useRef(false);
  useEffect(() => {
    if (busy || !followAction.current) return;
    followAction.current = false;
    // A disabled or removed trigger may leave focus on the document. Respect
    // any explicit focus change made while Core was processing the selection.
    if (document.activeElement === document.body) {
      (startButton.current ?? summary.current)?.focus({ preventScroll: true });
    }
  }, [busy, batchId]);
  const renderRow = (row: Row) => <tr key={row.key}>
      <td>{row.relative}</td><td>{row.bytes}</td><td>{row.source_id ? <span>原件已保存</span> : "原件未确认"}</td><td>{rowLabel(row.state,row.kind)}{row.cancelPending ? " · 取消待确认" : ""}</td>
      <td>{row.detail}<ConversionRecoveryNotice status={row.status}/>{row.source_id || row.job_id || row.attempt || row.status || row.last_error_message ? <RawReceiptButton label="此文件导入与转换详细信息" category="data" payload={{source_id:row.source_id,sha256:row.sha256,job_id:row.job_id,attempt:row.attempt,status:row.status,last_error_message:row.last_error_message}}/> : null}</td>
      <td><div className="folder-row-actions">{row.job_id ? <button disabled={busy||capabilityBusy} onClick={() => void rowAction(row.key,"read")}>{row.attempt ? "检查上次处理结果" : "查看处理进度"}</button> : null}
        {row.batch_id===batchId&&!row.source_id&&row.state==="IMPORT_FAILED"?<button disabled={busy||capabilityBusy} onClick={()=>void retryImport(row.key)}>重试导入此文件</button>:null}
        {row.batch_id===batchId&&row.source_id&&(!row.job_id||row.state==="ENQUEUE_FAILED")&&conversionKindFor(row.relative)?<button disabled={busy||capabilityBusy} onClick={()=>void enqueueRetained(row.key)}>继续处理此文件</button>:null}
        {row.attempt && row.state === "UNKNOWN" && !row.executionRefused ? <button disabled={busy||capabilityBusy} onClick={() => void rowAction(row.key,"same")}>重试上次处理</button> : null}
        {row.attempt&&row.admissionProof&&row.source_id?<FrozenCapabilityRecovery key={row.attempt.request_id} proof={row.admissionProof} attempt={row.attempt} source={row.source_id} kind={row.kind} disabled={busy||cancelBusy||capabilityBusy} current={()=>mounted.current&&!running.current&&!cancelFlight.current&&rowsRef.current.some(item=>item.key===row.key&&item.attempt?.request_id===row.attempt?.request_id)} onBusyChange={value=>{if(mounted.current&&rowsRef.current.some(item=>item.key===row.key&&item.attempt?.request_id===row.attempt?.request_id)){capabilityFlight.current=value;patch(row.key,{capabilityBusy:value});}}}/>:null}{!row.attempt && row.status && freshAttemptEligible(row.status) ? <button disabled={busy||capabilityBusy} onClick={() => void rowAction(row.key,"fresh")}>重新处理失败文件</button> : null}
        {row.attempt ? <button disabled={cancelBusy||capabilityBusy} onClick={() => void cancel(row.key)}>请求取消当前转换</button> : null}
        {onSelectRelations&&row.source_id&&row.sha256&&row.batch_id===batchId&&relationSourcePath(row.relative)?<button disabled={busy||hasAttempt} onClick={()=>selectRelations(row)}>映射此原件中的链接</button>:null}
        {row.source_id && onOpenSource ? <button disabled={busy || hasAttempt} onClick={() => open(row)}>{mediaNeedsReview(row.state,row.kind) ? "打开并核对媒体结果" : row.state === "succeeded" ? "打开成功产物与来源" : "打开保留原件"}</button> : null}</div></td>
    </tr>;
  return <section aria-label="文件夹导入" className="folder-ingest">
    <JobJournalRecovery entries={journal.entries} disabled={busy||cancelBusy||capabilityFlight.current||journal.blocked} onRestore={entry=>{const key=`recovered:${entry.request_id}`;replace({key,batch_id:"recovered",relative:entry.relative??entry.source_id,bytes:0,source_id:entry.source_id,sha256:entry.source_revision,job_id:entry.job_id,kind:entry.kind,attempt:{job_id:entry.job_id,request_id:entry.request_id,body:entry.body},state:"UNKNOWN",detail:"待确认任务已找回；本地待处理文件列表未恢复。请先检查状态，不会自动再次执行。"});}} onAbandon={async entry=>{await journal.clear(entry.request_id,"abandon_unadmitted");update(old=>old.filter(row=>row.attempt?.request_id!==entry.request_id));}}/>
    <div className="folder-selection">
    <label className="exchange-choose-file" data-disabled={busy || hasAttempt}><span>选择一个文件夹</span><input type="file" aria-label="选择文件夹" disabled={busy || hasAttempt} {...({ webkitdirectory: "", directory: "" } as Record<string, string>)} multiple onChange={event => {
      if (capabilityFlight.current || running.current || rowsRef.current.some(row => !!row.attempt)) return;
      const files = Array.from(event.target.files ?? []); event.target.value = "";
      if (!files.length) { setMessage("没有收到任何文件；浏览器可能拒绝了此选择。"); return; }
      const root = folderOf(files); if (!root) { setMessage("所选内容不像是同一个文件夹，未开始导入。"); return; }
      if (files.some(file => isMobileTransfer(file.name))) {
        setMessage("文件夹含有手机交接文件，未登记或上传。请将交接文件单独放好，再用“手机收件”核对。");
        return;
      }
      const privates = files.map(privateVisibleSegment).filter((p): p is string => p !== null);
      if (privates.length) { setMessage(`整个文件夹被拒绝：${privates.length} 条路径落在私有状态目录里（如 ${privates[0]}），未导入任何文件。请重新选择或明确缩小范围。`); return; }
      if(root.startsWith(".")||EXCLUDED_DIRS.has(root.toLowerCase())){setMessage("选中的根目录属于排除目录；未登记或导入，原批次保留。");return;}
      // A picker selection is a new provenance batch: identical root names do not
      // identify the same disk folder or the same content revision. Preserve rows
      // and frozen-request guards; Core job identity remains content-addressed.
      if(files.length>10000||new Set(files.map(relativeOf)).size!==files.length){setMessage("清单超过 10000 项或相对路径重复；未登记或上传。");return;}
      setShowHistory(false);
      epoch.current++; handled.current.clear(); queue.current.clear();durable.current=null;registration.current=null;ordinals.current.clear();
      setNeedsFiles(false);setManifestPending(false);folderRef.current = root; batchRef.current = crypto.randomUUID(); setFolder(root); setBatchId(batchRef.current); setRemaining(0);
      for (const file of files) queue.current.set(relativeOf(file), file);
      followAction.current = true;
      void registerSelection();
    }}/></label>
    {requestedBatch?<button type="button" data-folder-batch-trigger="true" className="tide-primary" disabled={busy||hasAttempt} onClick={()=>void restoreBatch(requestedBatch.batch_id,requestedBatch)}>{"ordinal" in requestedBatch?"读取当前原件所在批次":"读取从任务记录选定的批次"}</button>:null}
    <button type="button" ref={historyButton} disabled={busy || hasAttempt} aria-expanded={showHistory}
      onClick={() => setShowHistory(open => !open)}>读取历史批次</button>
    {needsFiles?<label className="exchange-choose-file" data-disabled={busy}><span>继续未上传成员</span><input type="file" aria-label="重新选择此批次文件夹" disabled={busy} multiple {...({webkitdirectory:"",directory:""} as Record<string,string>)} onChange={event=>{
      const files=Array.from(event.target.files??[]);event.target.value="";const saved=durable.current;
      if(!saved||running.current)return;
      if (files.some(file => isMobileTransfer(file.name))) {
        setMessage("文件夹中有手机交接文件，未上传。请使用“手机收件”。");
        return;
      }
      if(saved.folder_label.startsWith(".")||EXCLUDED_DIRS.has(saved.folder_label.toLowerCase())){setMessage("选中的根目录属于排除目录；历史批次仍可读取，未继续登记或导入。");return;}
      const sorted=files.sort((a,b)=>relativeOf(a)<relativeOf(b)?-1:relativeOf(a)>relativeOf(b)?1:0);
      if(folderOf(files)!==saved.folder_label||files.length!==saved.expected_members||new Set(files.map(relativeOf)).size!==files.length
        ||files.some(file=>privateVisibleSegment(file))||saved.members.some(member=>!sorted[member.ordinal]||relativeOf(sorted[member.ordinal])!==member.relative_path||sorted[member.ordinal].size!==member.byte_length)){
        setMessage("所选文件夹与已保存的文件清单在路径、数量或大小上不符；未上传。");return;
      }
      queue.current.clear();for(const file of files)queue.current.set(relativeOf(file),file);
      registration.current=null;void registerSelection();
    }}/></label>:null}
    </div>
    {showHistory && <FolderBatchTasks disabled={busy || hasAttempt}
      onOpen={pin => void restoreBatch(pin.batch_id, pin)}
      onClose={() => { setShowHistory(false); historyButton.current?.focus(); }}/>}
    <details><summary>导入与恢复说明</summary><p>原件和转换结果分别保留。停止后续文件后，当前转换会继续，可单独请求取消。每次最多等 90 秒，结果待确认时请先检查，不会自动重试。</p>
      <p>每次选择文件夹都会建立新批次，系统保存完整相对路径、原件与处理记录的关联。重新打开应用后，历史记录仍可读取；尚未上传的文件需要重新选择。</p>
      <p>重新选择时会核对文件路径、数量和大小，但这不代表文件内容完全相同；你重新选择的实际内容将作为本次提交的内容。应用不会保存可在重启后直接读取文件的句柄，也无法从浏览器取得磁盘绝对路径。</p>
      <p>转换完成后，从 Markdown 或 JSON Canvas 所在行点“映射此原件中的链接”，在阅读页选择本批笔记和附件。</p>
    </details>
    {folder || message || busy ? <div className="folder-progress">
      <div ref={summary} role="status" tabIndex={-1} aria-atomic="true">
        {folder && <strong>当前批次「{folder}」</strong>}
        {busy && <span>{{register:"正在登记文件清单…",import:"正在保存原件…",convert:"正在转换，停止后续文件不会取消当前转换。",inspect:"正在核对处理记录…"}[step]}</span>}
        {selected.length > 0 && <span aria-label="批次真实统计">{folderTally(selected)}</span>}
        {message && <span>{message}</span>}
      </div>
      <div className="folder-batch-actions">
        {remaining > 0 && <button disabled={busy || hasAttempt} onClick={() => { followAction.current = true; void runBatch(); }}>下一批（剩余 {remaining}）</button>}
        {manifestPending && <button disabled={busy} onClick={() => void registerSelection()}>重试准备此批次</button>}
        {queued && <button className="tide-primary" ref={startButton} disabled={busy || hasAttempt}
          onClick={() => { followAction.current = true; void executeBatch(); }}>开始处理本批文件</button>}
        {busy && step !== "inspect" && <button disabled={stopAfter.current} onClick={() => {
          stopAfter.current = true;
          setMessage("已请求停止后续文件，正在核对当前结果。");
        }}>停止</button>}
      </div>
    </div> : null}
    {failure !== null && <RawReceiptButton label="最近文件夹处理错误详细信息" payload={failure}/>}
    {recovered.length > 0 && <><h4>找回的处理记录</h4>
      <FileRows list={recovered} label="找回的处理记录" locked={capabilityBusy}>{renderRow}</FileRows></>}
    {selected.length > 0 && <>
      <FileRows key={batchId} list={selected} label="批次明细与操作，可横向滚动" locked={capabilityBusy}>{renderRow}</FileRows>
      <p>转换结果可从对应文件打开，识别内容和专业依据仍需核对。</p>
    </>}
    {prior.length > 0 && <details open={prior.some(row => !!row.attempt) || undefined}>
      <summary>此前选择的文件（{prior.length}）</summary>
      <FileRows list={prior} label="此前选择的文件" locked={capabilityBusy}>{renderRow}</FileRows>
    </details>}
  </section>;
}

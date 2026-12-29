import { folderJobStatus } from "../presentation/folderIngestExecution";
import { useJobJournal, JobJournalRecovery } from "../presentation/useJobJournal";
import type { PendingJob } from "../presentation/coreWorkingState";
import { useEffect, useId, useRef, useState } from "react";
import { useOriginalDirectory } from "../spaces/useOriginalDirectory";
import { originalDirectoryPin, ORIGINAL_PAGE_SIZE } from "../presentation/originalDirectory";
import { compactIdentity } from "../presentation/display";
import type { SourceJobsDto } from "../api/generated/core-contract";
import { FormatQualificationPanel } from "./FormatQualificationPanel";
import { RawReceiptButton } from "./DiagnosticConsole";
import { ConversionRecoveryNotice } from "./ConversionRecoveryNotice";
import { jobKindLabel, stateLabel } from "../presentation/labels";
import "./bounded-job.css";

/** Integration port: add these finite operations to generated Core/native contracts first. */
export type BoundedJobOperation = "source_jobs" | "jobs_get" | "job_execute" | "job_execution_status" | "job_execution_cancel" | "source_job_format_qualification";
export type BoundedJobCommand = (operation: BoundedJobOperation, payload: Record<string, unknown>) => Promise<unknown>;
export type JobStatus = { job_id: string; input_ref: string; state: string; attempt: number | null; request_id: string | null; error: string | null; [key: string]: unknown };
type Attempt = { job_id: string; request_id: string; body: { deadline_ms: number; split: boolean; words: boolean } };
const terminal = (state: string) => ["succeeded", "failed", "cancelled", "rejected"].includes(state);
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("响应结构无效");
  return value as Record<string, unknown>;
}
function statusOf(value: unknown, job: string, source: string): JobStatus {
  const row = object(value);
  if (row.job_id !== job || row.input_ref !== source || typeof row.state !== "string"
    || !(row.attempt === null || (Number.isSafeInteger(row.attempt) && Number(row.attempt) > 0))
    || !(row.request_id === null || typeof row.request_id === "string")
    || !(row.error === null || typeof row.error === "string")) throw new Error("任务状态身份不匹配");
  return row as JobStatus;
}

function checkpointSummary(receipt: Record<string, unknown>): string {
  const checkpoint = receipt.checkpoint && typeof receipt.checkpoint === "object" ? receipt.checkpoint as Record<string, unknown> : {};
  const continuation = receipt.continuation && typeof receipt.continuation === "object" ? receipt.continuation as Record<string, unknown> : {};
  const saved = checkpoint.status === "CORE_COMMITTED" ? "有已保存的输出记录" : checkpoint.status === "NOT_OBSERVED" ? "尚未观察到已保存的输出" : "输出保存状态尚未确认";
  const resume = continuation.resume_status === "NOT_SUPPORTED" ? "不支持从保存位置继续" : "能否从保存位置继续尚未核实";
  return `${saved} · ${resume}`;
}

type JobSource = { source_id:string; source_revision:string; name:string };

export function BoundedJobPanel({ command, pollMs = 1000, active = true }: {
  command: BoundedJobCommand; pollMs?: number; active?: boolean;
}) {
  const journal=useJobJournal("bounded");
  const restoreEntry=useRef<PendingJob|null>(null);
  const owner = `bounded-job-${useId()}`;
  const [search, setSearch] = useState("");
  const [criteria, setCriteria] = useState("");
  const [selected, select] = useState<JobSource>();
  // Keep the selected page while another task tab is visible. Reopening page
  // one would strand the selected, version-bound job outside that window.
  const directory = useOriginalDirectory(active || !!selected, criteria);
  const sourceSearch = useRef<HTMLInputElement>(null);
  const sourcePicker = useRef<HTMLSelectElement>(null);
  const focusResult = useRef(false);
  const sources: JobSource[] = directory.page?.items.map(item => ({
    ...originalDirectoryPin(item), name: item.title,
  })) ?? [];
  const sourceId = selected?.source_id ?? "";
  const inWindow = sources.some(item => item.source_id === sourceId && item.source_revision === selected?.source_revision);
  const incomplete = !directory.page || directory.busy || !!directory.error;
  const maxPages = Math.ceil((directory.page?.total ?? 0) / ORIGINAL_PAGE_SIZE);
  useEffect(() => {
    if (!focusResult.current || directory.busy || (!directory.page && !directory.error)) return;
    focusResult.current = false;
    if (directory.page?.items.length && !directory.error) sourcePicker.current?.focus();
    else sourceSearch.current?.focus();
  }, [directory.page, directory.busy, directory.error]);
  const [jobRead,setJobRead]=useState<"loading"|"ready"|"failed">("ready");
  const [jobRetry,reloadJobs]=useState(0);
  const [jobs, setJobs] = useState<SourceJobsDto["jobs"]>([]);
  const [capped, setCapped] = useState(false);
  const [jobId, setJobId] = useState("");
  const [status, setStatus] = useState<JobStatus | null>(null);
  const [deadline, setDeadline] = useState("60000");
  const [split, setSplit] = useState(false);
  const [words, setWords] = useState(false);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [cancelPending, setCancelPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setReadFailure] = useState<unknown>(null);
  const epoch = useRef(0), alive = useRef(true), readSerial = useRef(0), action = useRef(false);
  const currentAttempt = useRef(attempt); currentAttempt.current = attempt;
  const cancelRequest = useRef<string | null>(null);
  const polling = useRef(false);
  // An acknowledgement, a poll and a manual refresh can all observe one
  // terminal request. Only that request may share its verified journal clear.
  const settled = useRef<{
    request: string; kind: string; attempt: number | null; state: string; cleared: Promise<void>;
  }>();
  const selectedJob = jobs.find(row => row.job_id === jobId);
  const persistedOwner=journal.allEntries.find(entry=>entry.job_id===jobId);
  const currentReceipt = status && Array.isArray(status.attempts) ? status.attempts.find(value => value && typeof value === "object" && (value as Record<string, unknown>).attempt === status.attempt) as Record<string, unknown> | undefined : undefined;
  const continuation = currentReceipt?.continuation && typeof currentReceipt.continuation === "object" ? currentReceipt.continuation as Record<string, unknown> : undefined;
  const pending = uncertain || cancelPending || !!attempt && !(status && terminal(status.state) && status.request_id === attempt.request_id);
  const dirty = deadline !== "60000" || split || words || pending;
  useEffect(() => { window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: { owner, dirty } })); }, [owner, dirty]);
  useEffect(() => () => { window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty", { detail: { owner, dirty: false } })); }, [owner]);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; epoch.current++; };
  }, []);
  useEffect(() => {
    const generation = ++epoch.current; ++readSerial.current;
    setJobs([]); setJobId(""); setStatus(null); setReadFailure(null); setCapped(false); setAttempt(null); setUncertain(false); setCancelPending(false); cancelRequest.current = null;
    setJobRead(sourceId?"loading":"ready");
    if (!sourceId) return;
    command("source_jobs", { source_id: sourceId }).then(value => {
      const row = object(value);
      if (row.source_id !== sourceId || !Array.isArray(row.jobs) || row.jobs.length > 50 || row.jobs.some(raw => object(raw).input_ref !== sourceId)) throw new Error("来源任务不匹配");
      if (alive.current && generation === epoch.current) { setJobRead("ready");setJobs(row.jobs as SourceJobsDto["jobs"]); setCapped(row.jobs_capped === true);if(restoreEntry.current?.source_id===sourceId)setJobId(restoreEntry.current.job_id); }
    }).catch(error => { if (alive.current && generation === epoch.current) {setJobRead("failed");setMessage("来源任务读取失败，预算已保留。");setReadFailure(error);} });
  }, [command, sourceId, jobRetry]);
  async function refresh(job = jobId, source = sourceId, generation = epoch.current, initial = false) {
    const serial = ++readSerial.current;
    try {
      const value = statusOf(await command(initial ? "jobs_get" : "job_execution_status", { job_id: job }), job, source);
      if (!alive.current || generation !== epoch.current || serial !== readSerial.current) return;
      const frozen = currentAttempt.current;
      if(frozen&&journal.available){
        folderJobStatus(value,job,source,frozen);
        const binding = journal.getJobOwner(job);
        const previous = settled.current;
        if (previous?.request === frozen.request_id) {
          if (previous.kind !== value.kind || previous.attempt !== value.attempt || previous.state !== value.state ||
            (binding && binding.request_id !== previous.request)) throw new Error("处理记录与已核对的结果不符");
        } else if (!binding || binding.request_id !== frozen.request_id || binding.source_id !== source ||
          value.kind !== binding.kind) throw new Error("处理记录与所选任务不符");
      }
      const expectedRequest = frozen?.request_id ?? cancelRequest.current;
      if (expectedRequest && value.request_id !== expectedRequest) throw new Error("当前任务已是另一请求；保留原请求回执");
      setStatus(value);
      setJobs(list => list.map(row => row.job_id === job && row.input_ref === source && row.state !== value.state
        ? {...row, state: value.state} : row));
      setReadFailure(null);
      if (terminal(value.state) || frozen && value.request_id === frozen.request_id) setMessage("");
      if (!frozen && terminal(value.state)) setCancelPending(false);
      if(frozen&&journal.available&&terminal(value.state)&&value.request_id===frozen.request_id){
        if (settled.current?.request !== frozen.request_id) {
          settled.current = {
            request: frozen.request_id, kind: String(value.kind), attempt: value.attempt, state: value.state,
            cleared: journal.clear(frozen.request_id),
          };
        }
        const proof = settled.current;
        try { await proof.cleared; }
        catch (reason) {
          if (settled.current === proof) settled.current = undefined;
          if (alive.current && generation === epoch.current && serial === readSerial.current) {
            setReadFailure(reason);
            setMessage("已读到处理结果，待确认记录尚未清除。请刷新实际状态。");
            setUncertain(false); setCancelPending(false);
          }
          return;
        }
        if(!alive.current||generation!==epoch.current||serial!==readSerial.current)return;
      }
      if (frozen && value.request_id === frozen.request_id) {
        setUncertain(false);
        if (terminal(value.state)) setCancelPending(false);
      }
    } catch (error) {
      if (alive.current && generation === epoch.current && serial === readSerial.current) {
        setMessage("任务状态暂时无法确认，已有处理记录和进度保留。");
        setReadFailure(error);
      }
    }
  }
  useEffect(() => {
    if (!jobId) return;
    const generation = ++epoch.current; ++readSerial.current;
    setStatus(null); setReadFailure(null); setAttempt(null); setUncertain(false); setCancelPending(false); cancelRequest.current = null; setSplit(false); setWords(false);
    const restored=restoreEntry.current;
    if(restored?.job_id===jobId&&restored.source_id===sourceId){
      const frozen={job_id:restored.job_id,request_id:restored.request_id,body:restored.body};
      currentAttempt.current=frozen;setAttempt(frozen);setUncertain(true);setDeadline(String(restored.body.deadline_ms));setSplit(restored.body.split);setWords(restored.body.words);restoreEntry.current=null;
    }else currentAttempt.current=null;
    void refresh(jobId, sourceId, generation, true).then(() => {
      if (alive.current && generation === epoch.current) return refresh(jobId, sourceId, generation);
    });
  }, [jobId]);
  useEffect(() => {
    if (!jobId || !(pending || status?.state === "running")) return;
    const timer = window.setInterval(() => {
      if (polling.current) return;
      polling.current = true;
      void refresh().finally(() => { polling.current = false; });
    }, Math.max(250, pollMs));
    return () => window.clearInterval(timer);
  }, [jobId, sourceId, pending, status?.state, command, pollMs]);
  async function execute(retry: boolean) {
    if (action.current || !jobId || journal.blocked) return;
    if (!retry && (!active || incomplete || !inWindow)) {
      setMessage("来源已不在当前目录，请重新查找并选择。");
      return;
    }
    if(!retry&&journal.getJobOwner(jobId)){setMessage("请先找回原请求，避免重复提交。");return;}
    const budget = Number(deadline);
    if (!retry && (!/^\d+$/.test(deadline) || !Number.isSafeInteger(budget) || budget < 1 || budget > 300000)) { setMessage("预算必须是 1 至 300000 毫秒的整数。"); return; }
    const frozen = retry ? currentAttempt.current : { job_id: jobId, request_id: `job_${crypto.randomUUID()}`, body: { deadline_ms: budget, split: selectedJob?.kind === "transcribe" && split, words: selectedJob?.kind === "transcribe" && words } };
    if (!frozen) return;
    action.current = true; setBusy(true); setAttempt(frozen); currentAttempt.current = frozen; setUncertain(true);
    const generation = epoch.current;
    try {
      if(journal.available&&(!selected?.source_revision||!selectedJob?.kind))throw new Error("来源指纹或作业种类未读回。");
      const binding=journal.getJobOwner(frozen.job_id);
      if(selected&&selectedJob)await journal.stage({source_id:sourceId,source_revision:selected.source_revision,kind:selectedJob.kind,job_id:frozen.job_id,request_id:frozen.request_id,body:frozen.body,mode:frozen.body.split?"split":"single",relative:binding?.relative??null});
      if(!alive.current||generation!==epoch.current)return;
      const receipt = object(await command("job_execute", { ...frozen }));
      if (receipt.job_id !== frozen.job_id || receipt.request_id !== frozen.request_id || typeof receipt.state !== "string") throw new Error("执行回执身份不匹配");
      if (alive.current && generation === epoch.current) { setMessage("正在核对任务状态…"); await refresh(); }
    } catch (error) {
      if (alive.current && generation === epoch.current) {setMessage("执行未确认，请先刷新状态。");setReadFailure(error);}
    } finally { action.current = false; if (alive.current && generation === epoch.current) setBusy(false); }
  }
  async function cancel() {
    const request = currentAttempt.current?.request_id ?? status?.request_id;
    if (action.current || !request || !jobId) return;
    const generation = epoch.current; action.current = true; setBusy(true); setCancelPending(true); cancelRequest.current = request;
    try {
      const receipt = object(await command("job_execution_cancel", { job_id: jobId, request_id: request }));
      if (receipt.job_id !== jobId || receipt.request_id !== request || typeof receipt.cancel_requested !== "boolean") throw new Error("取消回执身份不匹配");
      if (alive.current && generation === epoch.current) { setMessage("正在核对取消结果…"); await refresh(); }
    } catch (error) { if (alive.current && generation === epoch.current) {setMessage("取消请求未确认，请刷新状态。");setReadFailure(error);} }
    finally { action.current = false; if (alive.current && generation === epoch.current) setBusy(false); }
  }
  const locked = busy || pending || status?.state === "running";
  function resetSelection() {
    select(undefined); setMessage(""); setReadFailure(null);
  }
  function searchFor(text: string) {
    if (locked) return;
    resetSelection();
    focusResult.current = true;
    if (criteria === text.trim()) directory.refresh();
    else setCriteria(text.trim());
  }
  function turnPage(next: () => void) {
    if (locked || incomplete) return;
    resetSelection();
    focusResult.current = true;
    next();
  }
  return <section aria-label="受限任务执行"><JobJournalRecovery entries={journal.allEntries} disabled={busy||journal.blocked} onRestore={entry=>{if(currentAttempt.current&&currentAttempt.current.request_id!==entry.request_id)return;restoreEntry.current=entry;if(sourceId!==entry.source_id)select({source_id:entry.source_id,source_revision:entry.source_revision,name:entry.relative || "已找回的来源"});else if(jobId!==entry.job_id)setJobId(entry.job_id);else{const frozen={job_id:entry.job_id,request_id:entry.request_id,body:entry.body};currentAttempt.current=frozen;setAttempt(frozen);setUncertain(true);setDeadline(String(entry.body.deadline_ms));setSplit(entry.body.split);setWords(entry.body.words);restoreEntry.current=null;}setMessage("已找回任务，未重新执行。");}} onAbandon={async entry=>{await journal.clear(entry.request_id,"abandon_unadmitted");if(alive.current&&currentAttempt.current?.request_id===entry.request_id){currentAttempt.current=null;setAttempt(null);setUncertain(false);}}}/>
    <h2>资料处理与进度</h2>
    {message ? <p role="status">{message}</p> : null}
      {error != null ? <RawReceiptButton label="任务状态读取错误详细信息" payload={error} /> : null}

    <form role="search" aria-label="查找任务来源" className="bounded-job-search" onSubmit={event => {
      event.preventDefault(); searchFor(search);
    }}>
      <input type="search" aria-label="查找任务来源" placeholder="搜索全部原件" value={search} ref={sourceSearch}
        disabled={locked} onChange={event => setSearch(event.currentTarget.value)}
        onKeyDown={event => {
          if (event.key !== "Escape" || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || (!search && !criteria)) return;
          event.preventDefault(); event.stopPropagation(); setSearch(""); searchFor("");
        }}/>
      <button type="submit" disabled={locked || directory.busy}>查找来源</button>
      {(criteria || search) && <button type="button" disabled={locked} onClick={() => { setSearch(""); searchFor(""); }}>清除查找</button>}
      {directory.page && !directory.error && <div role="group" aria-label="任务来源分页">
        <span aria-live="polite">{criteria ? "匹配 " : "共 "}{directory.page.total} 份{maxPages > 1 ? " · " + (directory.index + 1) + " / " + maxPages : ""}</span>
        {maxPages > 1 && <>
          <button type="button" disabled={locked || incomplete || !directory.index} onClick={() => turnPage(directory.previous)}>上一页来源</button>
          <button type="button" disabled={locked || incomplete || !directory.page.next_cursor} onClick={() => turnPage(directory.next)}>下一页来源</button>
        </>}
      </div>}
    </form>
    {directory.error && <>
      <p role="alert">来源列表读取失败，请稍后重试。{directory.error.message}</p>
      <button type="button" disabled={locked || directory.busy} onClick={() => searchFor(criteria)}>重新读取来源</button>
      <RawReceiptButton label="来源目录读取错误详情" payload={directory.error.origin}/>
    </>}
    <div className="bounded-job-picker">
    <label>已保存来源 <select ref={sourcePicker} value={sourceId} disabled={locked || incomplete || !sources.length}
      onChange={event => {
        const chosen = sources.find(item => item.source_id === event.currentTarget.value);
        select(chosen); setMessage("");
      }}>
      <option value="">选择来源</option>
      {selected && !inWindow && <option value={sourceId} disabled>{selected.name} · 已选</option>}
      {sources.map(row => <option key={row.source_id} value={row.source_id}>{row.name}
        {sources.some(other => other.source_id !== row.source_id && other.name === row.name)
          ? " · " + compactIdentity(row.source_id) : ""}
      </option>)}
    </select></label>
    <label>来源任务 <select value={jobId} disabled={locked||!sourceId||!jobs.length} onChange={event => { setJobId(event.target.value); setMessage(""); }}><option value="">选择任务</option>{jobs.map(row => <option key={row.job_id} value={row.job_id}>{jobKindLabel(row.kind)} · {stateLabel(row.state)}</option>)}</select></label>
    </div>
    {jobRead==="failed"&&sourceId&&!jobId&&<button type="button" disabled={locked} onClick={()=>{setMessage("");reloadJobs(n=>n+1);}}>重新读取来源任务</button>}
    {capped ? <p>只列最近 50 个任务。</p> : null}
    <details className="bounded-job-options"><summary>处理选项 · 默认等待 60 秒</summary><div>
    <label>最长等待时间（毫秒）<input type="number" min={1} max={300000} step={1} value={deadline} disabled={locked} onChange={event => setDeadline(event.target.value)} /></label>
    <label><input type="checkbox" checked={split} disabled={locked || selectedJob?.kind !== "transcribe"} onChange={event => setSplit(event.target.checked)} />分段处理媒体</label>
    <label><input type="checkbox" checked={words} disabled={locked || selectedJob?.kind !== "transcribe"} onChange={event => setWords(event.target.checked)} />词级时间</label>
    </div></details>
    {!jobId?<p className="bounded-job-next" role="status">
      {sourceId
        ?jobRead==="loading"?"正在读取来源任务…":jobRead==="failed"?null:jobs.length?"请选择来源任务。":"这份资料还没有处理任务，可切换到其他来源。"
         :directory.error?null:incomplete?"正在读取来源…":sources.length?"请选择已保存来源。":criteria?"没有匹配的原件，可清除查找后重试。":"还没有已保存来源。可先从工作台导入资料。"}
    </p>:<header className="bounded-job-selection"><h3>{selectedJob?jobKindLabel(selectedJob.kind):"所选处理任务"}</h3>{!status && !error?<p>正在核对任务状态…</p>:null}</header>}
    <div className="bounded-job-actions" hidden={!jobId&&!pending}>
    <button className={uncertain||cancelPending?"bounded-job-primary":undefined} disabled={!jobId || busy} title={!jobId?"需要先执行或选择一项任务":undefined} onClick={() => void refresh()}>刷新实际状态</button>
    <button disabled={!status || incomplete || !inWindow || locked || journal.blocked || !!persistedOwner || !["queued", "pending"].includes(status.state)} title={!status || incomplete || !inWindow || locked || journal.blocked || !!persistedOwner || !["queued", "pending"].includes(status.state)?"需要先选择已保存来源和任务，且没有正在运行的请求":undefined} onClick={() => void execute(false)}>执行已保存任务</button>
    <button disabled={!attempt || !uncertain || busy} title={!attempt || !uncertain?"当前没有需要同请求重试的任务":undefined} onClick={() => void execute(true)}>同请求重试</button>
    <button disabled={locked || incomplete || !inWindow || journal.blocked || !!persistedOwner || !status || !["failed", "cancelled"].includes(status.state) || continuation?.new_attempt_eligible_state !== true} title={locked || incomplete || !inWindow || journal.blocked || !!persistedOwner || !status || !["failed", "cancelled"].includes(status.state) || continuation?.new_attempt_eligible_state !== true?"当前状态不允许新请求重试":undefined} onClick={() => void execute(false)}>重新处理</button>
    <button disabled={busy || !(status?.state === "running" || pending) || !(attempt?.request_id || status?.request_id)} title={!(status?.state === "running" || pending) || !(attempt?.request_id || status?.request_id)?"当前没有可取消的请求":undefined} onClick={() => void cancel()}>请求取消</button>
    </div>
    {cancelPending ? <p>取消待确认，正在查询状态。</p> : null}
    <ConversionRecoveryNotice status={status}/>
    {status && status.job_id === jobId && status.input_ref === sourceId ? <FormatQualificationPanel
      key={JSON.stringify([sourceId, selected?.source_revision, jobId, status.attempt, status.state])}
      command={command} identity={{sourceId, sourceRevision: selected?.source_revision ?? "", jobId, attempt: status.attempt, jobState: status.state}} error={status.error}/> : null}
    {attempt ? <>{pending?<p>有待确认的任务请求，最长等待 {attempt.body.deadline_ms} 毫秒。</p>:null}<RawReceiptButton label={pending?"待确认任务详细信息":"历史处理请求"} payload={attempt}/></> : null}
    {currentReceipt ? <><h3>处理进度与记录</h3><p>{checkpointSummary(currentReceipt)}</p><RawReceiptButton label="任务步骤与继续条件详细信息" payload={currentReceipt}/></> : jobId && status ? <p>暂无进度记录，能否续接待核对。</p> : null}
    {status ? <><p>当前状态：{status.state === "succeeded" ? "已完成" : status.state === "failed" ? "失败" : status.state === "cancelled" ? "已取消" : status.state === "running" ? "正在处理" : status.state === "rejected" ? "已拒绝" : "待确认"}。{status.error ? "可查看诊断。" : ""}</p><RawReceiptButton label="任务状态与保存进度详细信息" payload={status}/>{["failed", "cancelled", "rejected"].includes(status.state) ? <details><summary>查看说明</summary><p>“同请求重试”沿用原请求，“重新处理”会新建一次请求，不保证从上次进度继续。</p></details> : null}</> : null}
  </section>;
}

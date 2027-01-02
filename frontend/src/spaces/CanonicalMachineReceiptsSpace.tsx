import { FutureHostBoundary, useFutureHostReadBasis, receiptHostObject } from "../components/FutureHostBoundary";
import { useEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import { Button, EmptyState } from "../design-system/shell";
import { History } from "lucide-react";
import { FolderBatchTasks } from "../components/FolderBatchTasks";
import type { FolderBatchSelection } from "../presentation/ingestRelations";
import { BoundedJobPanel, type BoundedJobCommand } from "../components/BoundedJobPanel";
import type { MachineTaskRowDto, MachineTasksPageDto } from "../api/generated/core-contract";
import { machineTime, machineSummary } from "../presentation/machineHistory";
import { KnowledgeCurrentnessNotice } from "../components/KnowledgeCurrentnessNotice";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import { projectReceiptReadSlot, verifiedReceiptIdentity } from "../presentation/existingExtensionReadSlot";
import { ExistingReceiptReadSlot } from "../components/ExistingExtensionReadSlot";
import { MachineReceiptRowButton } from "../components/MachineReceiptRowButton";
import "./machine-receipts.css";

const outcomeLabel = { succeeded: "已完成", failed: "失败", unmeasured: "未测评" };
function taskKind(scope: string): string {
  return ({ "runtime.material.answer": "材料提问", "runtime.answer": "AI 回答", "runtime.retest": "纠正后复测", "runtime.evaluation.failed": "回答评测", "runtime.execution.withheld": "未发布的 AI 运行" } as Record<string, string>)[scope] ?? "AI 任务";
}
// Parent updates must not replace the port and reset an accepted running job.
const boundedJobCommand: BoundedJobCommand = (operation,payload) => coreCommand(operation,payload);

/** List metadata is not an identity-checked receipt. Do not preview its answer. */
function unverifiedQuestionPreview(row: MachineTaskRowDto) {
  const question = Array.from(machineSummary(row)?.question ?? "");
  const preview = question.slice(0,48).join("");
  if (!preview) return "";
  return (question.length > 48 ? "问题预览（前 48 字）：" : "问题预览：") + preview;
}

/** Durable Core history, separate from human mastery and general agent execution. */
type TaskIdentity=Omit<MachineTaskRowDto,"principal"|"recorded_at">&Partial<Pick<MachineTaskRowDto,"principal"|"recorded_at">>;
type ReceiptTarget = {kind:"listed";row:TaskIdentity} | {kind:"pinned";id:string};
export type ReceiptPane = "history"|"processing"|"folder";
export function CanonicalMachineReceiptsSpace({pane="history",initialTaskId,initialTaskRequest,active=true,onOpenFolderBatch,futureHostActive=false,headerInParent=false}:{pane?:ReceiptPane;headerInParent?:boolean;initialTaskId?:string;initialTaskRequest?:number;active?:boolean;futureHostActive?:boolean;onOpenFolderBatch?:(selection:FolderBatchSelection)=>void}={}) {
  const futureHost=useFutureHostReadBasis();
  const [rows, setRows] = useState<MachineTaskRowDto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [filter,setFilter]=useState("");
  const [outcome,setOutcome]=useState<MachineTaskRowDto["outcome"]|"">("");
  const [selected, setSelected] = useState<TaskIdentity | null>(null);
  const [detailTarget,setDetailTarget]=useState<ReceiptTarget|null>(null);
  const detailTriggerId=useRef<string|null>(null);
  const rowTriggers=useRef(new Map<string,HTMLButtonElement>());
  const refreshTrigger=useRef<HTMLButtonElement|null>(null);
  const [receipt, setReceipt] = useState<Record<string, unknown> | null>(null);
  const [reading, setReading] = useState(false);
  const [detailError, setDetailError] = useState<unknown>(null);
  const listEpoch = useRef(0), detailEpoch = useRef(0);

  async function load(next?: string) {
    const epoch = ++listEpoch.current;
    setLoading(true); setError(null);
    try {
      const page = await coreCommand<MachineTasksPageDto>("machine_tasks_list", next ? { cursor: next } : {});
      if (new Set(page.items.map(row => row.task_id)).size !== page.items.length) throw new Error("duplicate receipt identity");
      if (epoch !== listEpoch.current) return;
      setRows(previous => next ? [...previous, ...page.items.filter(row => !previous.some(old => old.task_id === row.task_id))] : page.items);
      setCursor(page.next_cursor); setLoaded(true);
    } catch (reason) { if (epoch === listEpoch.current) setError(reason); }
    finally { if (epoch === listEpoch.current) setLoading(false); }
  }
  useEffect(() => { void load(); return () => { listEpoch.current++; detailEpoch.current++; }; }, []);

  // Recover only the exact read target. A failed historical read never
  // repeats a model task or falls back to a different list row.
  async function readTarget(target:ReceiptTarget) {
    const epoch = ++detailEpoch.current, hostRead=futureHost.capture();
    const id=target.kind==="listed"?target.row.task_id:target.id;
    setDetailTarget(target);
    setSelected(target.kind==="listed"?target.row:null);
    setReceipt(null); setDetailError(null); setReading(true);
    try {
      const proof=await coreCommand<Record<string,unknown>>("machine_task_get",{task_id:id});
      if(epoch!==detailEpoch.current)return;
      if(target.kind==="listed"){
        if(projectReceiptReadSlot(target.row,proof).state!=="historical")throw new Error("receipt readback identity mismatch");
      }else{
        if(!verifiedReceiptIdentity(proof)||proof.task_id!==id)throw new Error("pinned task identity mismatch");
        setSelected(proof as TaskIdentity);
      }
      setReceipt(futureHost.remember(proof,hostRead));
    } catch(reason){if(epoch===detailEpoch.current)setDetailError(reason);}
    finally{if(epoch===detailEpoch.current)setReading(false);}
  }
  function closeDetail(){
    detailEpoch.current++;
    setDetailTarget(null);setSelected(null);setReceipt(null);setReading(false);setDetailError(null);
    const trigger=detailTriggerId.current?rowTriggers.current.get(detailTriggerId.current):undefined;
    if(trigger?.isConnected&&!trigger.disabled&&!trigger.closest("[hidden],[inert],[aria-hidden=true]"))trigger.focus();
    else refreshTrigger.current?.focus();
    detailTriggerId.current=null;
  }
  useEffect(()=>{
    if(!initialTaskId)return;
    detailTriggerId.current=null;
    void readTarget({kind:"pinned",id:initialTaskId});
    return()=>{detailEpoch.current++;};
  },[initialTaskId,initialTaskRequest]);
  const receiptSlot=selected?projectReceiptReadSlot(selected,receipt):null;
  let conditions: Record<string, unknown> | null = null;
  if (receiptSlot?.state==="historical" && receipt && selected?.scope!=="runtime.execution.withheld" && typeof receipt.conditions === "string") {
    try { const parsed: unknown = JSON.parse(receipt.conditions); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) conditions = parsed as Record<string, unknown>; }
    catch { /* Non-JSON conditions are retained in the immutable receipt below. */ }
  }
  const answer = conditions?.answer && typeof conditions.answer === "object" ? (conditions.answer as Record<string, unknown>).answer : null;
  const fixedKnowledgeId = typeof conditions?.knowledge_id === "string"
    && (selected?.scope === "runtime.answer" || selected?.scope === "runtime.retest")
    && conditions.answer_id === selected.task_id
    && selected.knowledge_version === `${conditions.knowledge_id}@v1`
    ? conditions.knowledge_id : null;
  // Only filter visible list metadata. Neither fetch nor search private answer
  // bodies. Preserve original numbering and the detail the user already pinned.
  const query=filter.trim().toLocaleLowerCase();
  const filtered=rows.map((row,index)=>({row,index})).filter(({row})=>
    (!outcome||row.outcome===outcome)&&(!query||[
      taskKind(row.scope),row.model_version==="UNKNOWN"?"未记录":row.model_version,unverifiedQuestionPreview(row)
    ].some(text=>text.toLocaleLowerCase().includes(query))));
  const historyEmpty=loaded&&!loading&&error==null&&rows.length===0&&!cursor&&!detailTarget&&!selected&&!reading&&detailError==null;
  // A failed list without any known/pinned task is not an empty history. Only remove its unused detail column.
  const historyUnavailable=error!=null&&rows.length===0&&!cursor&&!detailTarget&&!selected&&!reading&&receipt==null&&detailError==null;
  return <section aria-label="资料处理与 AI 任务记录" className="ui-machine-receipts">
    {!headerInParent&&<header className="machine-receipts-heading"><h2>任务与记录</h2></header>}
    {active&&pane==="folder"&&onOpenFolderBatch?<FolderBatchTasks onOpen={onOpenFolderBatch}/>:null}
    <div hidden={pane!=="processing"} className="machine-processing-pane"><BoundedJobPanel command={boundedJobCommand} active={active && pane === "processing"} /></div>
    <div hidden={pane!=="history"} className="machine-history-workspace" data-history-empty={historyEmpty||undefined} data-history-unavailable={historyUnavailable||undefined}><div className="machine-task-list" data-context-surface="task">

      <div className="aaos-read-recovery" data-read-failed={error!=null||undefined} role="group" aria-label="读取与恢复任务记录">
        {error!=null?<p role="alert">任务读取失败，请刷新记录。</p>:null}
        <Button ref={refreshTrigger} variant={error!=null?"primary":"secondary"} aria-disabled={loading}
          data-context-command="refresh" data-context-label="刷新任务记录" data-context-reason={loading?"正在读取任务记录":undefined}
          onClick={()=>{if(!loading) void load();}}>刷新任务记录</Button>
        {error!=null?<RawReceiptButton label="任务读取失败" payload={error}/>:null}
      </div>
      {historyEmpty ? <EmptyState compact icon={History} title="还没有 AI 任务记录"
        description="运行一次回答后可查看记录。这里不发起模型调用，也不会重发以前的任务。"/> : null}
      {loading ? <p role="status">正在读取任务记录…</p> : null}
      {rows.length>0&&<>
        <div className="machine-local-filter" role="search" aria-label="筛选已加载的任务">
          <label>筛选已加载记录<input type="search" value={filter} placeholder="问题预览、任务类型或模型" onChange={e=>setFilter(e.target.value)}/></label>
          <label>运行结果<select value={outcome} onChange={e=>setOutcome(e.target.value as typeof outcome)}>
            <option value="">全部</option>
            {(["succeeded","failed","unmeasured"] as const).map(key=><option key={key} value={key}>{outcomeLabel[key]}</option>)}
          </select></label>
          <button type="button" disabled={!filter&&!outcome} data-context-command="filter" data-context-label="清除任务筛选"
            data-context-reason={!filter&&!outcome?"尚未设置筛选条件":undefined} onClick={()=>{setFilter("");setOutcome("");}}>清除筛选</button>
        </div>
        {(query||outcome)&&<p role="status">{filtered.length?"匹配 "+filtered.length+" 条已加载记录。":"已加载的记录中没有匹配项。"}{cursor?"可继续加载更多记录。":""}</p>}
      </>}
      {rows.length>0&&<div className="machine-history-count"><h3>最近记录</h3><span>已加载 {rows.length} 条</span></div>}
      <ul className="action-list" hidden={historyEmpty}>{filtered.map(({row,index}) => {
        const preview = unverifiedQuestionPreview(row);
        return <li key={row.task_id} data-context-surface="task" data-context-identity={JSON.stringify([row.task_id,row.recorded_at,row.outcome])} data-receipt-outcome={row.outcome}>
          <MachineReceiptRowButton label={`${taskKind(row.scope)} ${index + 1} · ${outcomeLabel[row.outcome]}`}
            preview={preview} selected={selected?.task_id === row.task_id}
            buttonRef={node=>{if(node)rowTriggers.current.set(row.task_id,node);else rowTriggers.current.delete(row.task_id);}}
            onOpen={()=>{detailTriggerId.current=row.task_id;void readTarget({kind:"listed",row});}} />
          <p>模型 {row.model_version==="UNKNOWN"?"未记录":row.model_version} · <time dateTime={row.recorded_at} title={row.recorded_at}>{machineTime(row.recorded_at)}</time></p>
        </li>;
      })}</ul>
      {cursor ? <button disabled={loading} onClick={() => void load(cursor)}>查看更多任务记录</button> : null}

    </div>
    <aside hidden={historyEmpty||historyUnavailable} aria-label="任务记录详情" className="machine-task-detail"
      data-context-surface="task" data-context-identity={detailTarget?.kind==="pinned"?detailTarget.id:detailTarget?.row.task_id}>
      {!selected&&reading?<p role="status">正在读取指定 AI 任务…</p>:null}
      {detailError!=null&&<>
        <p role="alert">任务记录尚未确认。可重新读取此记录，不会重新执行任务。</p>
        <div className="machine-receipt-recovery" role="group" aria-label="记录恢复操作">
          {detailTarget&&<Button variant="primary" disabled={reading} data-context-command="retry" data-context-label="重新读取这条记录"
            onClick={()=>void readTarget(detailTarget)}>重新读取该任务</Button>}
          <RawReceiptButton label="任务详情读取失败" payload={detailError}/>
        </div>
      </>}
      {selected ? <>
        <h3>{taskKind(selected.scope)} · {outcomeLabel[selected.outcome]}</h3>
        {reading ? <p role="status">正在检查已保存的记录…</p> : null}
        {receiptSlot?.state!=="historical" && <p className="machine-receipt-observation">记录身份尚未核对。</p>}

        {receipt && receiptSlot?.state==="historical" ? <>
          <p className="machine-receipt-observation"><History size={16} aria-hidden/>已确认的历史记录；当前授权未读取。</p>
          <ExistingReceiptReadSlot slot={receiptSlot}/>
          <FutureHostBoundary page="P22" anchor="ai.taskInspector" active={futureHostActive&&active&&pane==="history"&&!reading}
            scope={futureHost.scope} object={receiptHostObject(receiptSlot)} objectScope={futureHost.scopeOf(receipt)}/>
          {selected.recorded_at&&<p>记录时间 · {machineTime(selected.recorded_at)}</p>}
          {machineSummary(selected)?.question ? <><h4>原问题</h4><p>{machineSummary(selected)?.question}</p></> : null}
          {typeof answer === "string" ? <><h4>原机器回答</h4><pre aria-label="历史机器回答">{answer}</pre></> : null}
          {fixedKnowledgeId ? <KnowledgeCurrentnessNotice knowledgeId={fixedKnowledgeId}/> : null}
          {selected.outcome==="failed" && <p><span>任务失败，请查看诊断。</span>历史记录已保留，查看记录不会重发。{selected.scope==="runtime.material.answer"?"请回到材料，先恢复本版上次提问并核对模型设置。":"请检查知识授权与模型设置后再决定是否新建任务。"}</p>}
          <details><summary>查看说明</summary><p>历史只读，撤回授权会保留先前回答。</p><p>运行完成不代表回答正确。</p></details>
          <RawReceiptButton label="完整任务详细信息" payload={{ ...receipt, principal: selected.principal, recorded_at: selected.recorded_at }} />
        </> : null}
      </> : rows.length && !reading && !detailError ? <div className="machine-task-empty"><h3>选择一条任务记录</h3></div> : null}
      {detailTarget&&<Button variant="secondary" data-context-command="view" data-context-label="关闭任务详情" onClick={closeDetail}>关闭任务详情</Button>}
    </aside>
    </div>
  </section>;
}

import { DiagnosticDetails } from "./DiagnosticDetails";
import { VersionSourcePanel } from "./VersionSourcePanel";
import {coreCommand} from "../api/core";
import {assertUiWorkingState} from "../api/generated/ui-working-state-contract";
import type {WorkingRead} from "../presentation/coreWorkingState";
import { readHostBuildIdentity } from "../api/uiHost";
import { useCallback, useLayoutEffect, useReducer, useRef, useState } from "react";
import { AaosIcon } from "./AaosIcon";
import { AaosDialog } from "../design-system/AaosPrimitives";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { localDateTime } from "../presentation/display";
import { diagnosticDisplayText } from "../presentation/diagnosticDetails";
import type {FailureLogSnapshot} from "../api/generated/core-contract";
import { useDiagnosticState, clearDiagnostics, publishDiagnostic, diagnosticCategories, openDiagnostics, closeDiagnostics, restoreDiagnosticFocus, resetDiagnostics, suspendDiagnostics, resumeDiagnostics, connectDiagnosticPersistence, reloadDiagnosticPersistence, setDiagnosticFilter, type DiagnosticCategory, type DiagnosticEntry } from "../presentation/diagnostics";

function connectLog(workspace_id:string,restore_epoch:string) {
  connectDiagnosticPersistence({workspace_id,restore_epoch},{read:body=>coreCommand<FailureLogSnapshot>("operation_failure_log_read",{body}),append:body=>coreCommand<FailureLogSnapshot>("operation_failure_log_append",{body}),clear:body=>coreCommand<FailureLogSnapshot>("operation_failure_log_clear",{body})});
}

/** Resolve a failure by identity or open a redacted receipt in the same center. */
export function RawReceiptButton({ label, payload, failure, visibleLabel, iconOnly = false, category = "operation" }: { label: string; payload: unknown; failure?:unknown; visibleLabel?: string; iconOnly?: boolean; category?: DiagnosticCategory }) {
  const {suspended}=useDiagnosticState();
  const displayLabel = diagnosticDisplayText(label);
  const text = suspended ? "请先核对工作状态" : diagnosticDisplayText(visibleLabel ?? "查看诊断");
  const compact = iconOnly && !suspended && !visibleLabel;
  return (
    <button type="button" className="raw-receipt" data-icon-only={compact || undefined} data-diagnostic-label={displayLabel} aria-label={`${text}：${displayLabel}`} disabled={suspended} title={suspended?"正在恢复或工作状态尚未确认，请先核对工作状态。":`${text}：${displayLabel}`} onClick={event => publishDiagnostic(label, payload, category, event.currentTarget, failure)}>
        {compact ? <AaosIcon name="Info" size={16}/> : text}
    </button>
  );
}

function HostBuildIdentity() {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function check() {
    setBusy(true);
    try {
      const { host_version, source_revision } = await readHostBuildIdentity();
      const revision = source_revision ? `源码提交 ${source_revision}` : "未记录可核对的提交";
      setMessage(`桌面版 ${host_version} · ${revision}`);
    } catch {
      setMessage("暂时无法读取本机版本，请检查桌面连接。");
    } finally {
      setBusy(false);
    }
  }
  return <div>
    <button type="button" onClick={() => void check()} disabled={busy}>核对本机版本</button>
    {message && <p aria-label="本机版本" aria-live="polite">{message}</p>}
  </div>;
}

function DiagnosticRow({entry, selected}: {entry: DiagnosticEntry; selected:boolean}) {
  const [expanded, setExpanded] = useState(selected);
  const {context} = useDiagnosticState();
  const label = diagnosticDisplayText(entry.label);
  const payload = selected && context && entry.automatic
    ? {...entry.payload as object, details:context} : entry.payload;
  return <li data-diagnostic-selected={selected || undefined}>
    {entry.summary && <p>{label}：{diagnosticDisplayText(entry.summary)}{entry.occurrences && entry.occurrences > 1 ? `（共发生${entry.occurrences}次）` : ""}</p>}
    <details open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>{entry.automatic ? "查看技术信息" : label} · {diagnosticCategories[entry.category]} · {localDateTime(entry.at)}{entry.historical?" · 恢复前记录":""}{entry.persisted?" · 已保存":entry.automatic?" · 本次会话（未确认保存）":""}</summary>
      <DiagnosticDetails key={`${entry.at}:${entry.occurrences}`} payload={payload} />
    </details>
  </li>;
}

export function DiagnosticConsole() {
  const {entries, filter, selected, persistence, persistenceFailure} = useDiagnosticState();
  const visible = entries.filter(entry => filter === "all" || entry.category === filter);
  const target = visible.find(entry => entry.sequence === selected);
  const ordered = target ? [target,...visible.filter(item => item !== target)] : visible;
  const status = persistence==="loading" ? "正在读取问题记录…" :
    persistence==="clearing" ? "正在清空问题记录…" :
    persistence==="corrupt" ? "问题记录无法读取，文档和草稿不受影响。" :
    persistence==="unavailable" ? (persistenceFailure==="clear" ? "清空结果尚未确认，请重新读取。" :
      persistenceFailure==="append" ? "问题摘要暂未确认保存，关闭后可能丢失。" : "历史记录读取失败，当前记录仅本次可见。") : "";
  return (
    <section className="diagnostic-console" aria-label="诊断控制台">
      <header className="diagnostic-console-header">
        <h4>问题与运行记录</h4>
        <span className="diagnostic-console-count">共 {entries.length} 条记录</span>
        <button type="button" disabled={(entries.length === 0&&persistence!=="corrupt")||persistence==="loading"||persistence==="clearing"} onClick={()=>void clearDiagnostics()}>清空诊断</button>
      </header>
      <label>诊断分类<select value={filter} onChange={event => setDiagnosticFilter(event.target.value as DiagnosticCategory | "all")}><option value="all">全部</option>{Object.entries(diagnosticCategories).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      {status && <p role="status">{status}</p>}
      {(persistence==="unavailable"||persistence==="corrupt") && <button type="button" onClick={reloadDiagnosticPersistence}>重新读取问题记录</button>}
      {selected !== null && !target ? <p role="alert">原记录已清空或不在当前工作区，无法定位。</p>
        : !visible.length && persistence!=="loading" && <p className="diagnostic-console-empty">{entries.length?"此分类暂无记录。":"暂无诊断记录。"}</p>}
      {!!visible.length && <ul className="diagnostic-console-list">
        {ordered.map(entry => <DiagnosticRow key={`${entry.sequence}:${entry === target}`} entry={entry} selected={entry === target}/>)}
      </ul>}
      <details>
        <summary>查看说明</summary>
        <p>{persistence==="ready"?"已保存的问题摘要最多 50 条，备份也会保留。": "未保存的记录仅本次可见。"}手动查看的详情不写入备份。</p>
      </details>
    </section>
  );
}

export function DiagnosticCenterTrigger({showLabel = false}: {showLabel?: boolean} = {}) {
  const {suspended} = useDiagnosticState();
  return <><button type="button" className="diagnostic-center-trigger" aria-label="系统与诊断" data-diagnostic-trigger="true" disabled={suspended} onClick={event => openDiagnostics(event.currentTarget)} title="系统与诊断"><AaosIcon name="Diagnostics" size={17}/>{showLabel && "系统与诊断"}</button>{suspended?<button type="button" onClick={() => window.dispatchEvent(new Event("diagnostic-workspace-check"))}>重新检查诊断连接</button>:null}</>;
}

/** One App-owned surface, independent of page, activity expansion or recovery UI. */
export function DiagnosticCenter() {
  const {open} = useDiagnosticState();
  useLayoutEffect(() => {
    if (!open) return;
    // This App-owned portal can open above a picker owned by another tree.
    // Handle its focused Escape before a lower Radix document listener can
    // dismiss that picker during the portal's layer-registration effects.
    const dismissFocusedDiagnostic = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !(event.target instanceof Element) || !event.target.closest('.aaos-dialog-content')?.classList.contains("diagnostic-center")) return;
      event.stopPropagation();
      if (event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
      event.preventDefault();
      closeDiagnostics();
    };
    window.addEventListener("keydown", dismissFocusedDiagnostic, true);
    return () => window.removeEventListener("keydown", dismissFocusedDiagnostic, true);
  }, [open]);
  const working = useOptionalCoreWorkingState();
  const identity = useRef<{session: unknown; workspace: string; restore: string} | null>(null);
  const latest = useRef(working); latest.current = working;
  const barrier = useRef({restoring:false, awaitingRead:false, epoch:0});
  const [readbackRevision, recheckIdentity] = useReducer(value => value + 1, 0);
  const verify = useCallback(async () => {
    const expected = latest.current, gate = barrier.current;
    if (!expected?.server || gate.restoring || ["blocked", "loading", "recovery"].includes(expected.status) || expected.server.recovery_requires_confirmation) return;
    const attempt = ++gate.epoch;
    try {
      // Deliberately bypass session.load(): that may reuse a pre-restore readFlight.
      const fresh = assertUiWorkingState<WorkingRead>("Read", await coreCommand("ui_state_read"));
      const current = latest.current;
      if (attempt !== gate.epoch || gate.restoring || current?.session !== expected.session || !current.server || ["blocked", "loading", "recovery"].includes(current.status) || current.server.recovery_requires_confirmation || fresh.recovery_requires_confirmation || fresh.workspace_id !== current.server.workspace_id || fresh.restore_epoch !== current.server.restore_epoch) return;
      const previous = identity.current;
      if (!previous || previous.session !== current.session || previous.workspace !== fresh.workspace_id || previous.restore !== fresh.restore_epoch) resetDiagnostics();
      identity.current = {session:current.session, workspace:fresh.workspace_id, restore:fresh.restore_epoch};
      gate.awaitingRead = false; resumeDiagnostics();connectLog(fresh.workspace_id,fresh.restore_epoch);
    } catch { /* Keep quarantine; an ordinary CAS ACK cannot release this barrier. */ }
  }, []);
  useLayoutEffect(() => {
    if (!working) return;
    const gate = barrier.current;
    if (gate.restoring || !working.server || ["blocked", "loading", "recovery"].includes(working.status) || working.server.recovery_requires_confirmation) {suspendDiagnostics(); return;}
    if (gate.awaitingRead) {suspendDiagnostics(); void verify(); return;}
    const next = {session: working.session, workspace: working.server.workspace_id, restore: working.server.restore_epoch};
    const previous = identity.current;
    if (!previous || previous.session !== next.session || previous.workspace !== next.workspace || previous.restore !== next.restore) resetDiagnostics();
    identity.current = next; resumeDiagnostics();connectLog(next.workspace,next.restore);
  }, [working?.session, working?.server?.workspace_id, working?.server?.restore_epoch, working?.status, readbackRevision, verify]);
  useLayoutEffect(() => {
    const pause = () => {barrier.current.epoch++; barrier.current.awaitingRead = true; suspendDiagnostics();};
    const start = () => {barrier.current.restoring = true; pause();};
    const finish = () => {barrier.current.restoring = false; barrier.current.awaitingRead = true; recheckIdentity();};
    const check = () => {if (barrier.current.awaitingRead) void verify();};
    const invalidate = (event: Event) => {
      if ((event as CustomEvent<{confirmed?: boolean}>).detail?.confirmed === true) {identity.current = null; resetDiagnostics();}
      pause();
    };
    window.addEventListener("workspace-invalidated", invalidate);
    window.addEventListener("workspace-restore-start", start);
    window.addEventListener("workspace-restore-finish", finish);
    window.addEventListener("diagnostic-workspace-check", check);
    return () => {barrier.current.epoch++; window.removeEventListener("workspace-invalidated", invalidate); window.removeEventListener("workspace-restore-start", start); window.removeEventListener("workspace-restore-finish", finish); window.removeEventListener("diagnostic-workspace-check", check); resetDiagnostics();};
  }, [verify]);
  return <AaosDialog title="系统与诊断" brief description="查看当前工作区的记录和本机连接。" open={open} onOpenChange={value => {if (!value) closeDiagnostics();}} onCloseAutoFocus={event => {event.preventDefault(); restoreDiagnosticFocus();}} contentClassName="diagnostic-center">
    <button type="button" aria-label="关闭系统与诊断" onClick={closeDiagnostics}>返回</button>
    <DiagnosticConsole />
    <VersionSourcePanel><HostBuildIdentity /></VersionSourcePanel>
  </AaosDialog>;
}

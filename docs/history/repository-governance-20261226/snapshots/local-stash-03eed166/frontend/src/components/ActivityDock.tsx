import { RawReceiptButton } from "./DiagnosticConsole";
import { workspaceDialogOpen } from "../presentation/focus";
import { useCallback, useEffect, useState } from "react";
import {
  dispatchDelivery,
  getActivity,
  getActivityObject,
  getDelivery,
  retryFailedDelivery,
  type ActivityItemDto,
} from "../api/workspace";
import type { InspectionTarget } from "./Inspector";
import { AaosIcon } from "./AaosIcon";
import { stateLabel, userErrorMessage } from "../presentation/labels";
import { coreCommand } from "../api/core";
import type { SourceDto, SourceJobDto, SourceJobsDto } from "../api/generated/core-contract";

type DockProps = { onResult?:(result:{source_id:string;sha256:string;jobId:string})=>void; onTasks?:()=>void; onInspect?: (target: InspectionTarget) => void; commandPaletteOpen?: boolean };

function useDockExpansion(commandPaletteOpen: boolean) {
  const [expanded, setExpanded] = useState(false);
  const toggle = useCallback(() => setExpanded(value => !value), []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (commandPaletteOpen || event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229 || event.getModifierState("AltGraph")) return;
      if (!event.ctrlKey || !event.altKey || event.shiftKey || event.metaKey || event.key.toLowerCase() !== "j") return;
      event.preventDefault();
      if (!workspaceDialogOpen()) toggle();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [commandPaletteOpen, toggle]);
  return { expanded, toggle };
}

function CanonicalActivityDock({ onResult, onTasks, onInspect, commandPaletteOpen = false }: DockProps) {
  const [failure,setFailure] = useState<{origin:unknown}|null>(null);
  const [jobs, setJobs] = useState<Array<SourceJobDto & { name: string; result:{source_id:string;sha256:string;jobId:string} }>>([]);
  const [message, setMessage] = useState("正在读取处理任务…");
  const { expanded, toggle } = useDockExpansion(commandPaletteOpen);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let alive = true;
    const changed = () => setRefresh(value => value + 1);
    window.addEventListener("archeaxis-job-changed", changed);
    coreCommand<{ sources: SourceDto[] }>("sources_list").then(async ({ sources }) => {
      let capped = false;
      const results: Array<Array<SourceJobDto & { name: string; result:{source_id:string;sha256:string;jobId:string} }>> = [];
      for (const source of sources.slice(0, 20)) {
        if (!alive) return;
        const result = await coreCommand<SourceJobsDto>("source_jobs", { source_id: source.source_id });
        if (result.source_id !== source.source_id || result.jobs.some(job => job.input_ref !== source.source_id)) throw new Error("source jobs identity mismatch");
        capped ||= result.jobs_capped;
        results.push(result.jobs.map(job => ({ ...job, result:{source_id:source.source_id,sha256:source.sha256,jobId:job.job_id}, name: source.original_name })));
      }
      if (!alive) return;
      const rows = results.flat().sort((a, b) => (b.completed_at ?? b.created_at).localeCompare(a.completed_at ?? a.created_at));
      setFailure(null);
      setJobs(rows.slice(0, 5));
      if (sources.length === 0) setMessage("就绪");
      else if (sources.length > 20) setMessage(`最近 20 个原件${rows.length === 0 ? "暂无处理记录" : `有 ${rows.length} 条处理记录`}${capped ? "（部分原件仅读取最近 50 条）" : ""}`);
      else if (rows.length === 0 && !capped) setMessage("暂无处理记录");
      else setMessage(`处理记录：${rows.length} 条${capped ? "（部分原件仅读取最近 50 条）" : ""}`);
    }).catch(error => { if (alive) { setFailure({origin:error}); setJobs([]); setMessage("处理任务读取失败，请刷新重试。"); } });
    return () => { alive = false; window.removeEventListener("archeaxis-job-changed", changed); };
  }, [refresh]);
  return <footer id="activity-dock" className="activity-dock" aria-label="活动坞">
    <div className="activity-dock-summary"><span className="activity-dock-indicator" aria-hidden="true" /><span className="activity-dock-item">资料处理 · <span>{message}</span></span>{failure && <RawReceiptButton label="处理记录读取错误" payload={failure.origin}/>}{message !== "就绪" || expanded ? <button type="button" onClick={() => setRefresh(value => value + 1)}>刷新任务</button> : null}<button type="button" aria-label={expanded ? "折叠活动坞" : "展开活动坞"} aria-expanded={expanded} title="展开/收起处理记录（Ctrl+Alt+J）" aria-keyshortcuts="Control+Alt+J" onClick={toggle}><AaosIcon name={expanded ? "Expand" : "Collapse"} size={16} /></button></div>
    {expanded ? <div className="activity-dock-body">{onTasks&&<button type="button" onClick={onTasks}>查看 AI 任务记录</button>}{jobs.map(job => <span className="activity-dock-item" key={job.job_id}>{job.name} · {stateLabel(job.state)} <button type="button" onClick={() => onInspect?.({ title: job.name, source: "资料处理", actions:onResult?[{label:"打开这次处理结果",run:()=>onResult(job.result)}]:undefined, material:{sourceId:job.result.source_id,revision:job.result.sha256}, lifecycle: stateLabel(job.state), updatedAt: job.completed_at ?? job.created_at, detail: `尝试 ${job.attempt ?? "尚未执行"}${job.error ? "，存在处理错误，请到资料页核对。" : ""}` })}>查看活动详情</button>{onResult&&<button type="button" onClick={()=>onResult(job.result)}>查看处理结果</button>} <RawReceiptButton label="处理任务记录" payload={job} iconOnly={!job.error}/></span>)}</div> : null}
  </footer>;
}

// Bottom activity dock: always projects durable Job/Outbox state. It never
// labels arbitrary controls as completed work.
export function ActivityDock({ onResult, onTasks, onInspect, commandPaletteOpen = false }: DockProps) {
  return window.__TAURI__?.core?.invoke ? <CanonicalActivityDock onResult={onResult} onTasks={onTasks} onInspect={onInspect} commandPaletteOpen={commandPaletteOpen} /> : <LegacyActivityDock onInspect={onInspect} commandPaletteOpen={commandPaletteOpen} />;
}

function LegacyActivityDock({ onInspect, commandPaletteOpen = false }: DockProps) {
  const [items, setItems] = useState<ActivityItemDto[]>([]);
  const [summary, setSummary] = useState("正在读取活动…");
  const [delivery, setDelivery] = useState("发送状态：读取中");
  const { expanded, toggle } = useDockExpansion(commandPaletteOpen);

  async function refresh() {
    const [activity, currentDelivery] = await Promise.all([getActivity(5), getDelivery()]);
    setItems(activity.items);
    setSummary(activity.items.length === 0 ? "暂无活动记录" : `最近活动：${activity.items.length}`);
    const failed = currentDelivery.summary.outbox.failed ?? 0;
    setDelivery(currentDelivery.summary.jobs === 0
      ? "发送状态：暂无记录"
      : failed > 0 ? `发送状态：失败 ${failed}` : "发送状态：可用");
  }

  useEffect(() => {
    let alive = true;
    refresh()
      .then(() => { if (!alive) return; })
      .catch((error: Error) => {
        if (!alive) return;
        setSummary(`活动不可用：${userErrorMessage(error.message)}`);
        setDelivery("发送状态：不可用");
      });
    return () => { alive = false; };
  }, []);

  async function operate(action: () => Promise<{ status: string }>) {
    let result: { status: string };
    try {
      result = await action();
    } catch (error) {
      setDelivery(`发送状态：${userErrorMessage(error instanceof Error ? error.message : error)}`);
      return;
    }
    const verdict = stateLabel(result.status);
    setDelivery(`发送状态：${verdict}`);
    try {
      await refresh();
      setDelivery(`发送状态：${verdict}`);
    } catch {
      setDelivery(`发送状态：${verdict}；状态刷新暂不可用`);
    }
  }

  async function inspect(item: ActivityItemDto) {
    try {
      const detail = await getActivityObject(item.public_ref);
      onInspect?.({
        title: detail.label,
        source: detail.source ?? "工作台",
        lifecycle: stateLabel(detail.state),
        updatedAt: detail.updated_at,
        detail: "活动详情已从本地回读",
      });
    } catch (error) {
      setSummary(`活动详情不可用：${userErrorMessage(error instanceof Error ? error.message : error)}`);
    }
  }

  return (
    <footer id="activity-dock" className="activity-dock" aria-label="活动坞">
      <div className="activity-dock-summary">
        <span className="activity-dock-indicator" aria-hidden="true" />
        <span className="activity-dock-item">{summary}</span>
        <span className="activity-dock-item">{delivery}</span>
        <button type="button" aria-label={expanded ? "折叠活动坞" : "展开活动坞"} aria-expanded={expanded} title="展开/收起处理记录（Ctrl+Alt+J）" aria-keyshortcuts="Control+Alt+J" onClick={toggle}><AaosIcon name={expanded ? "Expand" : "Collapse"} size={16} /></button>
      </div>
      {expanded ? <div className="activity-dock-body">
        {items.slice(0, 3).map((item) => <span className="activity-dock-item" key={item.public_ref}>{item.label} · {stateLabel(item.state)} <button type="button" onClick={() => void inspect(item)}>查看活动详情</button></span>)}
        <span className="activity-dock-item">记录：处理任务 / 发送进度 / 处理结果</span>
        <button type="button" onClick={() => void operate(dispatchDelivery)}>发送下一条</button>
        <button type="button" onClick={() => void operate(retryFailedDelivery)}>重试发送失败的记录</button>
      </div> : null}
    </footer>
  );
}

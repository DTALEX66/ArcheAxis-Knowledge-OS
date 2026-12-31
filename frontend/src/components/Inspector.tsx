import { AaosButton } from "../design-system/AaosPrimitives";
import { Files } from "lucide-react";
import { workspaceDialogOpen } from "../presentation/focus";
import { MaterialDetails, type MaterialPin } from "./MaterialDetails";
import type { ObjectReferenceDto } from "../api/generated/core-contract";
import { useEffect } from "react";
import { RawReceiptButton } from "./DiagnosticConsole";
import { machineTime } from "../presentation/machineHistory";
import { stateLabel } from "../presentation/labels";
import { displayTitle, localDateTime } from "../presentation/display";

export interface InspectionTarget {
  material?:MaterialPin;
  openReference?:(reference:ObjectReferenceDto)=>void;
  actions?:Array<{label:string;run:()=>void}>;
  title: string;
  source: string;
  lifecycle: string;
  rawSha256?: string;
  detail?: string;
  identityDetails?: Record<string,unknown>;
  version?: string;
  evidenceSource?: string;
  updatedAt?: string;
  conflict?: boolean;
  rights?: string[];
  scopes?: string[];
  review?: {
    decision: string;
    reviewer_id: string;
    reviewed_at: string;
    rationale: string;
  } | null;
  versionHistory?: Array<{
    versionId: string;
    lifecycle: string;
    conflictStatus?: string;
  }>;
}

export type InspectionHandler = (target: InspectionTarget, options?: { reveal?: boolean }) => void;

// Right inspector: source/evidence/conflict/version (task pack §15.3).
export function Inspector({ target, onClose, onTasks }: { onTasks?:()=>void; target: InspectionTarget | null; onClose?: () => void }) {
  useEffect(() => {
    const dismiss = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing && event.keyCode!==229 && !event.repeat && !workspaceDialogOpen()) onClose?.(); };
    window.addEventListener("keydown", dismiss);
    return () => {
      window.removeEventListener("keydown", dismiss);
      // Closing from the in-panel button unmounts the focused control, which strands focus on <body>.
      if (document.activeElement === document.body) document.querySelector<HTMLElement>("button.inspector-trigger")?.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (target) {
    return (
      <aside className="inspector" aria-label="相关资料">
        <div className="inspector-heading"><h2 className="inspector-title">条目详情</h2>{onClose ? <AaosButton variant="ghost" aria-label="关闭相关资料" onClick={onClose}>×</AaosButton> : null}</div>
        <dl className="inspector-details">
          <dt>条目</dt><dd>{displayTitle(target.title)}</dd>
          <dt>来源</dt><dd>{target.source}</dd>
          <dt>状态</dt><dd>{target.lifecycle}</dd>
          {target.rawSha256 ? <><dt>原件保存信息</dt><dd>已记录</dd></> : null}
          {target.version ? <><dt>版本</dt><dd>{target.version}</dd></> : null}
          {target.evidenceSource ? <><dt>证据来源</dt><dd>{target.evidenceSource}</dd></> : null}
          {target.updatedAt ? <><dt>更新时间</dt><dd><time dateTime={target.updatedAt} title={target.updatedAt}>{target.material?machineTime(target.updatedAt):localDateTime(target.updatedAt)}</time></dd></> : null}
          {target.conflict !== undefined ? <><dt>证据冲突</dt><dd>{target.conflict ? "存在支持/反驳冲突" : "未发现支持/反驳冲突"}</dd></> : null}
          {target.rights?.length ? <><dt>权利标记</dt><dd>{target.rights.join("、")}</dd></> : null}
          {target.scopes?.length ? <><dt>适用范围</dt><dd>{target.scopes.join("、")}</dd></> : null}
          {target.review ? <><dt>人工复核</dt><dd>{stateLabel(target.review.decision)} · <time dateTime={target.review.reviewed_at} title={target.review.reviewed_at}>{localDateTime(target.review.reviewed_at)}</time><br />{target.review.rationale}</dd></> : null}
          {target.versionHistory?.length ? <><dt>关联版本</dt><dd>{target.versionHistory.map((version, index) => (
            <div key={version.versionId}>版本 {index + 1} · {stateLabel(version.lifecycle)}{version.conflictStatus ? ` · 冲突 ${stateLabel(version.conflictStatus)}` : ""}</div>
          ))}</dd></> : null}
          {target.detail ? <><dt>说明</dt><dd>{target.detail}</dd></> : null}
        </dl>
        {target.actions?.length?<div className="inspector-actions" role="group" aria-label="条目操作">{target.actions.map(action=><AaosButton key={action.label} onClick={()=>{onClose?.();action.run();}}>{action.label}</AaosButton>)}</div>:null}
        {target.material&&<MaterialDetails key={JSON.stringify(target.material)} pin={target.material} onOpen={target.openReference}/>}
        {onTasks&&<AaosButton onClick={onTasks}>全部任务与 AI 记录</AaosButton>}
        {target.identityDetails?<details><summary>系统与诊断</summary><RawReceiptButton label="条目来源详细信息" visibleLabel="查看来源详情" category="data" payload={target.identityDetails}/></details>:null}
      </aside>
    );
  }
  return (
    <aside className="inspector" aria-label="相关资料">
      <div className="inspector-heading"><h2 className="inspector-title">来源、证据与版本</h2>{onClose ? <AaosButton variant="ghost" className="inspector-empty-close" aria-label="关闭相关资料" onClick={onClose}>×</AaosButton> : null}</div>
      <div className="inspector-empty reference-start"><Files size={22} aria-hidden/><div>选择条目以查看来源、证据与版本</div></div>
    </aside>
  );
}

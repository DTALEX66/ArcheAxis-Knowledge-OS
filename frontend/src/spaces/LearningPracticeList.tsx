import { useEffect, useRef, useState, type ReactNode } from "react";
import { ListChecks } from "lucide-react";
import { coreCommand } from "../api/core";
import { Button, EmptyState, StatusBanner } from "../design-system/shell";
import type { LearningItemsDto } from "../api/generated/core-contract";
import { learningTitle } from "../presentation/learningTitle";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { useLearningQueue } from "./useLearningQueue";

export function LearningPracticeList({ current, open, courses, tools, review }: {
  review?:boolean;
  current?: string;
  open: (key: string, page: "11" | "12") => void;
  courses: () => void;
  tools: ReactNode;
}) {
  const working = useOptionalCoreWorkingState();
  const scope = JSON.stringify([working?.server?.workspace_id, working?.server?.restore_epoch]);
  const [rows, setRows] = useState<LearningItemsDto["items"]>([]);
  const [phase, setPhase] = useState<"loading" | "ready" | "failed">("loading");
  const [revision, refresh] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  const selection = useRef<HTMLButtonElement>(null);
  const queue = useLearningQueue(rows, phase === "ready", scope);

  useEffect(() => {
    let live = true;
    setPhase("loading");
    void coreCommand<LearningItemsDto>("learning_items").then(({ items }) => {
      if (!Array.isArray(items) || items.some(i => !i.item_key || typeof i.item_key !== "string")
        || new Set(items.map(i => i.item_key)).size !== items.length) throw Error();
      if (live) { setRows(items); setPhase("ready"); }
    }).catch(() => { if (live) setPhase("failed"); });
    return () => { live = false; };
  }, [revision, scope]);
  useEffect(() => {
    if (current) title.current?.focus();
  }, [current]);
  useEffect(() => {
    if (current && title.current === document.activeElement) selection.current?.focus();
  }, [current, queue.access]);

  return <section className="practice-start" aria-label="选择练习">
    <h3 tabIndex={-1} ref={title}>{review?"复盘记录":"练习列表"}</h3>
    {phase === "loading" || queue.checking ? <p role="status">正在核对练习…</p> : null}
    {phase === "failed" && <StatusBanner tone="danger" title="练习列表暂时无法读取，原记录已保留。"
      action={<Button variant="primary" onClick={() => refresh(n => n + 1)}>重新核对</Button>} />}
    {phase === "ready" && (rows.length ? <div className="learning-path-queue">
      <ul>{queue.visible.map(item => {
        const key = item.item_key, access = queue.access?.get(key);
        const usable = access === "current", history = access === "history";
        const pending = Object.values(working?.state.pending_reviews ?? {}).some(row => row.item_key === key);
        const drafting = Object.values(working?.state.learning_drafts ?? {}).some(row => row.item_key === key && row.answer.trim());
        return <li key={key}><button type="button" data-learning-item-key={key} ref={current === key ? selection : undefined}
          onClick={() => open(key, history || pending ? "12" : "11")}>
          <span>{usable || history ? learningTitle(item.display_title, "复习题") : "学习记录暂不可用"}</span>
          <small>{history ? "历史答卷 · 只读" : !usable ? "重新核对" : pending ? "提交待核对" : drafting ? "继续作答" : "开始练习"}</small>
        </button></li>;
      })}</ul>
      {queue.more && <button type="button" disabled={queue.checking} onClick={queue.showMore}>查看更多练习</button>}
    </div> : <EmptyState icon={ListChecks}
      title={review?"暂无可以复盘的答卷":"还没有练习"}
      description={review?"完成课程练习后，可在这里查看反馈。":"打开课程，选择一个课时出题。"}
      action={<Button variant="primary" onClick={courses}>查看课程</Button>} />)}
    <details className="practice-tools"><summary>更多练习方式</summary>{tools}</details>
  </section>;
}

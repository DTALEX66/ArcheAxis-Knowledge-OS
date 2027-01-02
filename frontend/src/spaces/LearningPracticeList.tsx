import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ListChecks } from "lucide-react";
import { coreCommand } from "../api/core";
import { Button, EmptyState, StatusBanner } from "../design-system/shell";
import type { LearningItemsDto } from "../api/generated/core-contract";
import { learningTitle } from "../presentation/learningTitle";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { PracticeKnowledge } from "./LearningLibraryTabs";
import { useLearningQueue } from "./useLearningQueue";

const emptyRows:LearningItemsDto["items"] = [];

export function LearningPracticeList({ current, open, courses, library, tools, review }: {
  review?:boolean;
  current?: string;
  open: (key: string, page: "11" | "12") => void;
  courses: () => void;
  library?: () => void;
  tools: ReactNode;
}) {
  const knowledge=useContext(PracticeKnowledge);
  const working = useOptionalCoreWorkingState();
  const scope = JSON.stringify([working?.server?.workspace_id, working?.server?.restore_epoch,
    working?.server?.recovery_requires_confirmation]);
  const allowed = !working || !!(working.server && !working.server.recovery_requires_confirmation
    && working.status !== "blocked" && working.status !== "recovery");
  // A successful list belongs to the exact workspace and read attempt. Never
  // preview old IDs against a restored/new workspace while the next list loads.
  const [receipt, setReceipt] = useState<{scope:string;revision:number;items?:LearningItemsDto["items"];count?:number;failed?:true}>();
  const [revision, refresh] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  const selection = useRef<HTMLButtonElement>(null);
  const currentReceipt = allowed && receipt?.scope===scope && receipt.revision===revision ? receipt : undefined;
  const rows = currentReceipt?.items ?? emptyRows;
  const phase = !allowed ? "waiting" : currentReceipt?.items ? "ready" : currentReceipt?.failed ? "failed" : "loading";
  const queue = useLearningQueue(rows, phase === "ready", scope);

  useEffect(() => {
    let live = true;
    setReceipt(undefined);
    if(!allowed)return;
    void coreCommand<LearningItemsDto>("learning_items").then(({ items, count }) => {
      if (!Array.isArray(items) || items.some(i => !i.item_key || typeof i.item_key !== "string")
        || new Set(items.map(i => i.item_key)).size !== items.length) throw Error();
      if (live) setReceipt({scope,revision,items,count});
    }).catch(() => { if (live) setReceipt({scope,revision,failed:true}); });
    return () => { live = false; };
  }, [revision, scope, allowed]);
  useEffect(() => {
    if (current) title.current?.focus();
  }, [current]);
  useEffect(() => {
    if (current && title.current === document.activeElement) selection.current?.focus();
  }, [current, queue.access]);

  const compactDirectory=(phase==="ready" && currentReceipt?.count===rows.length && rows.length<=3 && !queue.checking && !queue.more) ||
    phase==="failed" || phase==="waiting";
  return <section className="practice-start" data-context-surface="learning" data-context-identity={JSON.stringify([scope,revision,current,review])} data-compact-directory={compactDirectory?"true":undefined} aria-label="选择练习">
    <h3 tabIndex={-1} ref={title}>{review?"复盘学习项目":"练习列表"}</h3>
    {review&&<p className="practice-list-hint">选择学习项目，查看已保存的作答或核对尚未确认的结果。</p>}
    {phase==="waiting"&&<p role="status">当前工作区待核对，学习记录已保留。请先恢复工作区。</p>}
    {phase === "loading" || queue.checking ? <p role="status">正在核对练习…</p> : null}
    {phase === "failed" && <StatusBanner tone="danger" title="练习列表暂时无法读取，原记录已保留。"
      action={<Button data-context-command="retry" variant="primary" onClick={() => refresh(n => n + 1)}>重新核对</Button>} />}
    {phase === "ready" && (rows.length ? <div className="learning-path-queue">
      <ul>{queue.visible.map(item => {
        const key = item.item_key, access = queue.access?.get(key);
        const usable = access === "current", history = access === "history";
        const pending = Object.values(working?.state.pending_reviews ?? {}).some(row => row.item_key === key);
        const drafting = Object.values(working?.state.learning_drafts ?? {}).some(row => row.item_key === key && row.answer.trim());
        const next=review||history||pending?"12":"11";
        return <li key={key} data-context-surface="learning"
          data-context-identity={JSON.stringify([scope,revision,key,access,next,drafting,pending])}>
          <button type="button" data-learning-item-key={key} ref={current === key ? selection : undefined}
            data-context-command={history?"history":!usable?"retry":next==="12"?"review":drafting?"resume":"open"}
            data-context-label={history?"查看历史答卷":!usable?"重新核对学习记录":next==="12"?"核对练习与反馈":drafting?"继续作答":"打开练习"}
          onClick={() => open(key,next)}>
          <span>{usable || history ? learningTitle(item.display_title, "复习题") : "学习记录暂不可用"}</span>{" "}
          <small>{history ? "历史答卷 · 只读" : !usable ? "重新核对" : pending ? "提交待核对" :
            review ? drafting ? "核对未提交作答" : "查看反馈与修订" : drafting ? "继续作答" : "开始练习"}</small>
        </button></li>;
      })}</ul>
      {queue.more && <button type="button" data-context-command="view" disabled={queue.checking} onClick={queue.showMore}>{review?"查看更多复盘项目":"查看更多练习"}</button>}
    </div> : <EmptyState icon={ListChecks}
      title={review?"暂无学习项目可复盘":"还没有练习"}
      description={review?"完成一次实际作答后，可在这里查看反馈与修订。":"可从学习库「知识」选择有效知识直接练习，也可按需打开课程。"}
      action={<>{knowledge?<Button data-context-command="open" variant="primary" onClick={event=>knowledge(event.currentTarget)}>从知识中选择</Button>
        :library&&<Button data-context-command="open" variant="primary" onClick={library}>打开学习库</Button>}
        <Button data-context-command="open" variant={knowledge||library?"secondary":"primary"} onClick={courses}>查看课程</Button></>} />)}
    {allowed&&<details className="practice-tools"><summary>{review?"手工反馈与修订":"更多练习方式"}</summary>{tools}</details>}
  </section>;
}

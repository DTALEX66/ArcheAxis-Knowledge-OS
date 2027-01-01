import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, ChevronRight, CircleCheck, Search, LocateFixed, MapPin, RotateCcw } from "lucide-react";
import { AaosButton } from "../design-system/AaosPrimitives";
import { GUIDE_AREAS, GUIDE_TASKS, guidePath, guideTask, type GuideTask } from "../presentation/guideTasks";
import { searchGuideDetails, type guideDirectory } from "../presentation/guideDirectory";
import type { GuideProgress } from "../presentation/guideProgress";

type Detail = typeof guideDirectory[number];
type Props = {
  page?: string;
  progress: GuideProgress;
  contextual: boolean;
  receiptFor: (id:string) => string | undefined;
  onRecord: (id:string, action:"seen"|"manual"|"skipped") => void;
  onLocate: (task:GuideTask) => void;
  onDetail: (id:string) => void;
  onReset: () => void;
};

function initialTopic(page:string|undefined, progress:GuideProgress, contextual:boolean) {
  const current = GUIDE_TASKS.filter(item => item.page === page);
  const previous = guideTask(progress.topic);
  if (contextual && current.length) {
    if (page === "19") {
      const pane = document.querySelector('.space-view[data-sideglass-active-view=true] [role=tabpanel]:not([hidden])');
      const match = current.find(item => pane?.querySelector(".stitch-settings-" + item.section));
      if (match) return match;
    }
    return previous && current.includes(previous) ? previous : current[0];
  }
  return previous ?? GUIDE_TASKS[0];
}

export function GuideTopics({page,progress,contextual,receiptFor,onRecord,onLocate,onDetail,onReset}:Props) {
  const [choice, setSelected] = useState(() => initialTopic(page,progress,contextual));
  const [area,setArea] = useState<GuideTask["area"] | undefined>(choice.area);
  const [query,setQuery] = useState("");
  const [limit,setLimit] = useState(12);
  const [picked,setDetail] = useState<Detail>();
  const [pickedTopic,setPickedTopic] = useState(false);
  const [resetting,setResetting] = useState(false);
  const [resetNotice, setResetNotice] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const reset = useRef<HTMLButtonElement>(null);
  const cancelReset = useRef<HTMLButtonElement>(null);
  const text = query.trim().toLowerCase();
  const hits = text ? searchGuideDetails(text) : [];
  const filtered = text ? GUIDE_TASKS.filter(item => text.split(/\s+/).every(part =>
    [item.title,item.area,guidePath(item),item.action,item.reason,item.result,item.retry,...item.term ?? []].join(" ").toLowerCase().includes(part))) : [];
  // Preview a search result without recording an action or moving focus from the field.
  const detail = text && !pickedTopic ? picked ?? (filtered.length ? undefined : hits[0]) : undefined;
  const selected = text && !pickedTopic ? filtered[0] ?? choice : choice;
  const empty = text && !filtered.length && !hits.length;
  const receipt = receiptFor(selected.id);
  const manual = progress.manual.includes(selected.id);
  const status = (id:string) => progress.manual.includes(id) ? "手动记录" : progress.skipped.includes(id) ? "已跳过" :
    progress.seen.includes(id) ? "已查看" : "";
  function choose(task:GuideTask) {
    setSelected(task); setArea(task.area); setPickedTopic(true); setDetail(undefined); setResetNotice(false);
    onRecord(task.id,"seen");
  }
  useLayoutEffect(() => { if(panel.current) panel.current.scrollTop=0; },[selected,detail]);
  useLayoutEffect(() => {
    if (!list.current) return;
    list.current.scrollTop=0;
    if (!text) list.current.querySelector('[aria-current="true"]')?.scrollIntoView?.({block:"nearest"});
  },[area,text]);
  useEffect(() => { if (resetting) cancelReset.current?.focus(); },[resetting]);
  function itemButton(item:GuideTask) {
    return <button key={item.id} type="button" aria-current={!detail && selected.id === item.id ? "true":undefined}
      className="guide-topic-link" onClick={()=>choose(item)}>
      <span>{item.title}</span>{status(item.id) && <small>{status(item.id)}</small>}
    </button>;
  }
  return <>
    <div className="guide-topic-layout">
      <nav aria-label="按业务区查找引导" className="guide-topics-list">
        <label className="guide-search"><Search size={16} aria-hidden/><input type="search" aria-label="搜索任务或能力"
          placeholder="搜索任务、细项或编号" value={query} onChange={event=>{setLimit(12);setQuery(event.target.value);setDetail(undefined);setPickedTopic(false);}}/></label>
        <div className="guide-topic-scroll" ref={list}>
        {text ? <>
          <p role="status">{filtered.length} 个主题 · {hits.length} 个相关细项</p>
          {filtered.map(itemButton)}
          {hits.length>0 && <h3>相关细项</h3>}
          {hits.slice(0,limit).map(row=><button className="guide-topic-link guide-detail-link" type="button"
            key={row.id} aria-current={detail?.id===row.id?"true":undefined}
            onClick={()=>{setDetail(row);setPickedTopic(false);setResetNotice(false);}}>
            <span>{row.label}<small>{row.id} · {row.future ? "未来预留" : row.position?.secondary}</small></span>
          </button>)}
          {hits.length>limit && <AaosButton variant="ghost" onClick={()=>setLimit(value=>value+12)}>显示更多细项</AaosButton>}

        </> : GUIDE_AREAS.map(group=>{
          const tasks=GUIDE_TASKS.filter(item=>item.area===group);
          const expanded=area===group;
          return <section key={group}>
            <button type="button" className="guide-disclosure" aria-expanded={expanded}
              onClick={()=>{if(!expanded)choose(tasks[0]);else setArea(undefined);}}>
              <ChevronRight size={15} aria-hidden/><span>{group}</span><small>{tasks.length}</small>
            </button>
            {expanded && tasks.map(itemButton)}
          </section>;
        })}
        </div>
      </nav>
      <section ref={panel} className="guide-topic-content" aria-label="任务说明" tabIndex={0}>
        {empty ? <><h3>没有匹配的引导</h3><p>换个说法试试，例如「原件」「复习」或「未连接」。</p>
          <AaosButton onClick={()=>{setQuery("");setDetail(undefined);}}>清空搜索</AaosButton></> : detail ? <>
          <p className="guide-eyebrow">{detail.future?"未来预留 · 尚未接入":detail.source} · {detail.id}</p>
          <h3>{detail.label}</h3>
          <p>{detail.future ? "这里说明保留的业务位置。暂时不能执行这个扩展。" : detail.note}</p>
          {detail.position && <dl className="first-use-guide-help">
            <div><dt>业务位置</dt><dd>{detail.position.businessOwner} › {detail.position.secondary} › {detail.position.host}</dd></div>
            <div><dt>可用范围</dt><dd>{detail.position.status}</dd></div>
            <div><dt>权限与条件</dt><dd>{detail.position.permission}</dd></div>
            <div><dt>无法使用时</dt><dd>{detail.position.fallback}</dd></div>
          </dl>}
          <div className="guide-task-actions">
            {detail.topic && <AaosButton onClick={()=>{if(detail.topic){setQuery("");choose(detail.topic);}}}>相关说明 · {detail.topic.title}</AaosButton>}
            <AaosButton variant="ghost" onClick={()=>onDetail(detail.id)}>在能力目录核对<ArrowRight aria-hidden size={15}/></AaosButton>
          </div>
        </> : <>
          <p className="guide-eyebrow"><MapPin size={15} aria-hidden/>{guidePath(selected)}</p>
          <h3>{selected.title}</h3>
          <p>{selected.reason}</p>
          <dl className="first-use-guide-help">
            <div><dt>现在做什么</dt><dd>{selected.action}</dd></div>
            <div><dt>结果在哪找</dt><dd>{selected.result}</dd></div>
            <div><dt>遇到问题</dt><dd>{selected.retry}</dd></div>
          </dl>
          {selected.term && <details key={selected.id} className="first-use-guide-check"><summary>什么是{selected.term[0]}？</summary><p>{selected.term[1]}</p></details>}
          <div className="guide-task-actions">
            <AaosButton variant="primary" onClick={()=>{choose(selected);onLocate(selected);}}>
              <LocateFixed size={16} aria-hidden/>{page===selected.page?"提示本页控件":"带我到操作位置"}
            </AaosButton>
            <AaosButton aria-pressed={manual} onClick={()=>onRecord(selected.id,"manual")}>
              <CircleCheck size={16} aria-hidden/>{manual ? "取消手动记录" : "手动记录已操作"}
            </AaosButton>
            <AaosButton variant="ghost" onClick={()=>onRecord(selected.id,"skipped")}>
              {progress.skipped.includes(selected.id) ? "取消跳过" : "跳过此主题"}
            </AaosButton>
          </div>
          <p className="guide-observation" role="status">{receipt ? "本次会话最近回执 · " + receipt + "。当前内容请在原页面核对。" : "查看提示或手动记录不会确认业务成功。实际结果请在业务页核对。"}</p>
        </>}
      </section>
    </div>
    <footer className="guide-topic-footer">
      {resetting ? <>
        <span>仅清除引导进度，保留业务数据和已保存的演示笔记。</span>
        <AaosButton ref={cancelReset} onClick={()=>{setResetting(false);requestAnimationFrame(()=>reset.current?.focus());}}>取消</AaosButton>
        <AaosButton variant="danger" onClick={()=>{
          onReset();setResetting(false);setSelected(GUIDE_TASKS[0]);setArea(GUIDE_AREAS[0]);setDetail(undefined);setQuery("");
          setResetNotice(true);requestAnimationFrame(()=>reset.current?.focus());
        }}>确认重置</AaosButton>
      </> : <>
        <span aria-live="polite">{resetNotice ? "引导进度已重置" : "已查看 " + progress.seen.length + " · 手动记录 " + progress.manual.length + " · 已跳过 " + progress.skipped.length}</span>
        <AaosButton ref={reset} variant="ghost" onClick={()=>setResetting(true)}><RotateCcw size={14} aria-hidden/>重置引导进度</AaosButton>
      </>}
    </footer>
  </>;
}

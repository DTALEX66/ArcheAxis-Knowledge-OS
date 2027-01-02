import { lazy, Suspense, useLayoutEffect, useRef, useState } from "react";
import { MonitorPlay, RefreshCw } from "lucide-react";
import { coreCommand } from "../api/core";
import type { DocumentsListDto } from "../api/generated/core-contract";
import { EmptyState, StatusBanner, Button } from "../design-system/shell";
import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { listInteractiveSceneCandidates, sceneBatchSize, type InteractiveSceneTarget } from "../presentation/openMaicSceneReader";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";

const InteractiveSample = lazy(() => import("./LearningInteractiveCourseSample").then(module => ({ default: module.LearningInteractiveCourseSample })));

// A fresh first page may reuse an old cursor; only a continuation must
// prove novelty against the current opened catalog snapshot.
export function verifyInteractivePage(page: DocumentsListDto, next: string|undefined, seen: ReadonlySet<string>, consumed: ReadonlySet<string>) {
  if (!Array.isArray(page.documents) || new Set(page.documents.map(row=>row.document_id)).size!==page.documents.length
    || (next && page.documents.some(row=>seen.has(row.document_id)))) throw Error("文档目录身份异常");
  if (page.next_cursor!==null && (typeof page.next_cursor!=="string"||!page.next_cursor||page.next_cursor===next||(next&&consumed.has(page.next_cursor)))) throw Error("重复分页");
}
export function interactiveSelectionCurrent(scope: string|null, live: string|null, ticket: number, current: number) {
  return scope!==null && scope===live && ticket===current;
}

export function LearningInteractiveCatalog({onOpen,onCourses}: {onCourses?:()=>void;onOpen?: (target: InteractiveSceneTarget, stillCurrent:()=>boolean) => void}) {
  const working = useOptionalCoreWorkingState();
  const scope = working?.server && !working.server.recovery_requires_confirmation && working.status !== "blocked"
    ? JSON.stringify([working.server.workspace_id, working.server.restore_epoch]) : null;
  const currentScope=useRef(scope);currentScope.current=scope;
  const [listedScope,setListedScope]=useState<string|null>(null);
  const [rows,setRows] = useState<InteractiveSceneTarget[]>([]);
  const [cursor,setCursor] = useState<string|null>(null), [loading,setLoading] = useState(false);
  const [failed,setFailed] = useState(false), [known,setKnown] = useState(false), [unverified,setUnverified] = useState(0);
  const [sample,setSample] = useState(false);
  const request = useRef(0), consumed = useRef(new Set<string>()), seenDocuments=useRef(new Set<string>());
  async function load(next?: string) {
    if (!scope) return;
    const epoch = ++request.current;
    setLoading(true); setFailed(false);
    try {
      if (next && consumed.current.has(next)) throw new Error("重复分页");
      const page = await coreCommand<DocumentsListDto>("documents_list", next ? {cursor:next} : {});
      if (epoch !== request.current || currentScope.current!==scope) return;
      verifyInteractivePage(page,next,seenDocuments.current,consumed.current);
      const found: InteractiveSceneTarget[] = [];
      let unknown = 0;
      for (let i=0;i<page.documents.length;i+=sceneBatchSize) {
        const result = await listInteractiveSceneCandidates(page.documents.slice(i,i+sceneBatchSize));
        if (epoch !== request.current || currentScope.current!==scope) return;
        found.push(...result.scenes); unknown += result.unverified;
      }
      if (!next) {consumed.current.clear();seenDocuments.current.clear();}
      page.documents.forEach(row=>seenDocuments.current.add(row.document_id));
      if (next) consumed.current.add(next);
      setRows(old=>next?[...old,...found.filter(item=>!old.some(v=>v.scene.document_id===item.scene.document_id))]:found);
      setUnverified(old=>next?old+unknown:unknown);setCursor(page.next_cursor);setKnown(true);setListedScope(scope);
    } catch { if (epoch===request.current) setFailed(true); }
    finally { if (epoch===request.current) setLoading(false); }
  }
  useLayoutEffect(()=>{request.current++;setListedScope(null);setRows([]);setCursor(null);setKnown(false);setFailed(false);setUnverified(0);setLoading(false);consumed.current.clear();seenDocuments.current.clear();if(scope)void load();return()=>{request.current++;};},[scope]);
  const currentRows=listedScope===scope?rows:[];
  return <section className="learning-interactive-catalog" aria-label="互动课件目录" data-context-surface="learning" data-context-identity={scope??undefined}>
    <div className="interactive-catalog-actions">
      <p>继续已保存的课堂互动、图示和演示。打开时会核对课件和材料的固定版本。</p>
      <Button data-context-command="refresh" variant="secondary" disabled={!scope||loading} onClick={()=>void load()}><RefreshCw size={16}/>刷新课件</Button></div>
    {!scope && <p role="status">核对工作区后可读取已保存课件。</p>}
    {loading&&<p role="status">正在核对课件目录…</p>}
    {failed&&<StatusBanner title="课件目录读取失败，保留已读取的记录。" tone="danger" />}
    {unverified>0&&<p role="status">有 {unverified} 份记录未能核对，未列为可打开课件。</p>}
    {known&&!failed&&!currentRows.length&&!cursor&&<EmptyState compact icon={MonitorPlay} title={unverified?"暂无已核对的互动课件":"还没有已保存的互动课件"}
      description={unverified?"请回到课程核对原场景和版本。":"可从课程里导入课堂场景，或在下方体验内置样课。"}
      action={onCourses&&<Button data-context-command="open" variant="secondary" onClick={onCourses}>前往课程</Button>}/>}
    {currentRows.length>0&&<ul className="stitch-learning-course-list" aria-label="已保存互动课件">{currentRows.map(row=><li key={row.scene.document_id}
      data-context-surface="learning" data-context-identity={JSON.stringify([scope,row.scene,row.source])}>
      <button type="button" data-context-command="open" data-context-label="打开固定课件" data-context-reason={loading?"正在核对课件目录":"当前视图不支持打开课件"} disabled={!onOpen||loading} onClick={()=>{const ticket=request.current;onOpen?.(row,()=>interactiveSelectionCurrent(scope,currentScope.current,ticket,request.current));}}>{documentDisplayTitle(row.title,true)}</button>
      <small>互动候选 · 课件 V{row.scene.version} · 固定材料 V{row.source.version} · 打开时核对可呈现性</small>
    </li>)}</ul>}
    {cursor&&<Button data-context-command="view" variant="secondary" disabled={loading} onClick={()=>void load(cursor)}>查找更多互动课件</Button>}
    <details className="interactive-sample-disclosure" data-context-native="" open={sample} onToggle={event=>setSample(event.currentTarget.open)}>
      <summary>体验内置样课（不是我的课程，不计学习记录）</summary>
      {sample&&<Suspense fallback={<p role="status">正在打开内置课件…</p>}><InteractiveSample/></Suspense>}
    </details>
  </section>;
}

import { useEffect, useRef, useState } from "react";
import type { DeepTutorMaterialSnapshotDto as Snapshot } from "../api/generated/core-contract";
import { studyArchivePage, type ArchiveScope, type StudyArchiveEntry } from "../presentation/studyArchive";

export function StudyArchive({material, scope}:{material:Snapshot;scope:ArchiveScope}) {
  const [records,setRecords]=useState<StudyArchiveEntry[]>([]);
  const [more,setMore]=useState<string|null|undefined>();
  const [incomplete,setIncomplete]=useState(false);
  const [status,setStatus]=useState<"idle"|"loading"|"ready"|"error">("idle");
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  async function read() {
    if (active.current) return;
    const request=active.current=new AbortController();
    try {
      setStatus("loading");
      const page=await studyArchivePage(material,scope,request.signal,more??undefined);
      if (request.signal.aborted) return;
      setRecords(old=>[...old,...page.entries]);
      setIncomplete(old=>old||page.incomplete);
      setMore(page.next);
      setStatus("ready");
    } catch {
      if (!request.signal.aborted) setStatus("error");
    } finally { active.current=null; }
  }
  return <section aria-label="恢复前的学习记录">
    {status!=="ready" || more ? <button type="button" disabled={status==="loading"} onClick={()=>void read()}>
      {status==="loading"?"正在核对历史记录…":more?"继续查找恢复前的学习记录":"查看恢复前的学习记录"}
    </button>:null}
    {status==="error" || incomplete ? <p role="alert">部分记录无法核对，请重新打开材料后再查。</p>:null}
    {status==="ready" && !more && !incomplete && !records.length ? <p role="status">未找到这版材料恢复前的学习记录。</p>:null}
    {records.length>0 && <p>恢复前的记录只供查看。新练习需要重新授权。</p>}
    {records.map(entry=><article key={entry.journal.document_id} style={{overflowWrap:"anywhere"}}>
      <h4>恢复前 · 学习记录第 {entry.journal.version} 版</h4>
      <p>{entry.purpose}</p>
      {entry.question && <p>{entry.question}</p>}
      {entry.answers.map((answer,i)=><p key={i}>第 {i+1} 次作答：{answer.text} · {answer.correct===true?"与参考答案一致":answer.correct===false?"与参考答案不同":"未判定"}</p>)}
      {entry.feedback.map((text,i)=><p key={i}>我的反馈：{text}</p>)}
      {entry.pending && <p>仍有未确认的请求，未重新执行。</p>}
    </article>)}
  </section>;
}

import { AaosButton } from "../design-system/AaosPrimitives";
import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { useEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { DocumentDto, DocumentsListDto, DocumentSummaryDto, MachineTaskRowDto, MachineTasksPageDto, ObjectReferenceDto, SourceJobsDto } from "../api/generated/core-contract";
import { stateLabel } from "../presentation/labels";
import { machineExcerpt, machineTime } from "../presentation/machineHistory";
import { parseResearch } from "../presentation/researchRecord";
import { JOURNEY_NAMESPACE, validSnapshot } from "../presentation/deepTutorJourney";

export interface MaterialPin {
  documentId?:string;
  version?:number;
  digest?:string;
  sourceId?:string;
  revision?:string;
}
function matches(pin:MaterialPin,ref:ObjectReferenceDto){
  if(ref.kind==="source")return !!pin.sourceId&&ref.source_id===pin.sourceId&&ref.sha256===pin.revision;
  return ref.kind==="document"&&!!pin.documentId&&ref.document_id===pin.documentId&&ref.version===pin.version;
}
function usedByTask(pin:MaterialPin,row:MachineTaskRowDto){
  if(row.scope!=="runtime.material.answer")return false;
  try{
    const material=JSON.parse(row.conditions)?.plan?.request?.material;
    if(material?.kind==="document")return matches(pin,material)&&material.content_sha256===pin.digest;
    return !pin.documentId&&!!pin.sourceId&&material?.kind==="transform"&&material.source_id===pin.sourceId&&material.raw_sha256===pin.revision;
  }catch{return false;}
}

function relationship(pin:MaterialPin,doc:DocumentDto){
  const attrs=(doc.editor_json as {attrs?:Record<string,unknown>}|null)?.attrs;
  const study=(attrs?.[JOURNEY_NAMESPACE] as {material?:unknown}|undefined)?.material;
  if(validSnapshot(study)&&study.document_id===pin.documentId&&study.version===pin.version&&study.content_sha256===pin.digest)return "学习记录";
  const research=parseResearch(attrs?.archeaxis_research);
  if(research?.materials.some(m=>matches(pin,m.reference)))return "研究材料";
  if(pin.sourceId&&doc.source_id===pin.sourceId&&doc.source_revision===pin.revision)return "同源文档";
  return null;
}

// Keyed by the fixed material identity in Inspector. Only expand links on request.
export function MaterialDetails({pin,onOpen}:{pin:MaterialPin;onOpen?:(reference:ObjectReferenceDto)=>void}){
  const alive=useRef(false);
  const [jobs,setJobs]=useState<SourceJobsDto|null>();
  const [linked,setLinked]=useState<{doc:DocumentSummaryDto;label:string}[]>([]);
  const [tasks,setTasks]=useState<MachineTaskRowDto[]>([]);
  const [cursor,setCursor]=useState<string|null>();
  const [taskCursor,setTaskCursor]=useState<string|null>();
  const [queue,setQueue]=useState<DocumentSummaryDto[]>([]);
  const [loading,setLoading]=useState(false);
  const [errors,setErrors]=useState(0);
  const [message,setMessage]=useState("");
  const source_id=pin.sourceId;
  useEffect(()=>{
    alive.current=true;
    let current=true;
    if(source_id)void coreCommand<SourceJobsDto>("source_jobs",{source_id}).then(result=>{
      if(result.source_id!==source_id||result.jobs.some(job=>job.input_ref!==source_id))throw new Error();
      if(current)setJobs(result);
    }).catch(()=>{if(current)setJobs(null);});
    return ()=>{alive.current=false;current=false;};
  },[source_id]);

  async function read(kind:"links"|"tasks"){
    if(loading)return;
    setLoading(true);setMessage("");
    try{
      if(kind==="tasks"){
        const page=await coreCommand<MachineTasksPageDto>("machine_tasks_list",taskCursor?{cursor:taskCursor}:{});
        if(!alive.current)return;
        if(taskCursor&&page.next_cursor===taskCursor)throw new Error();
        setTasks(old=>old.concat(page.items.filter(row=>usedByTask(pin,row)&&!old.some(t=>t.task_id===row.task_id))));
        setTaskCursor(page.next_cursor);
        return;
      }
      let pending=queue;
      if(!pending.length){
        const page=await coreCommand<DocumentsListDto>("documents_list",cursor?{cursor}:{});
        if(!alive.current)return;
        if(cursor&&page.next_cursor===cursor)throw new Error();
        pending=page.documents;
        setCursor(page.next_cursor);
      }
      // Limit reads per click even when a workspace has a large document list.
      for(const item of pending.slice(0,8)){
        if(!alive.current)return;
        if(item.document_id===pin.documentId)continue;
        try{
          const doc=await coreCommand<DocumentDto>("document_version",{document_id:item.document_id,version:item.version});
          if(!alive.current)return;
          if(doc.document_id!==item.document_id||doc.version!==item.version||doc.content_sha256!==item.content_sha256)throw new Error();
          const label=relationship(pin,doc);
          if(label)setLinked(old=>old.some(x=>x.doc.document_id===doc.document_id)?old:[...old,{doc:item,label}]);
        }catch{if(alive.current)setErrors(n=>n+1);}
      }
      if(alive.current)setQueue(pending.slice(8));
    }catch{if(alive.current)setMessage("未能读取本批记录，已显示的结果保留。请重新读取。");}
    finally{if(alive.current)setLoading(false);}
  }

  return <section className="material-details" aria-label="本材料的记录">
    <div role="group" aria-label="查找这份材料的记录">
      {(cursor!==null||queue.length>0)&&<AaosButton disabled={loading} onClick={()=>void read("links")}>{cursor===undefined?"查找关联记录":"继续核对文档"}（每次最多 8 份）</AaosButton>}
      {taskCursor!==null&&<AaosButton disabled={loading} onClick={()=>void read("tasks")}>{taskCursor===undefined?"查找本版提问":"继续查找提问"}</AaosButton>}
      {(loading||message)&&<p role="status">{loading?"正在查找…":message}</p>}
    </div>
    {source_id&&<><h3>原件处理</h3>
      {jobs===undefined?"正在核对…":jobs===null?"无法核对处理记录，请重新打开详情。":!jobs.jobs.length?"没有处理任务。原件已保存。":
        [...jobs.jobs].sort((a,b)=>(b.completed_at??b.created_at).localeCompare(a.completed_at??a.created_at)).slice(0,5).map(job=>
          <p key={job.job_id}>{machineTime(job.completed_at??job.created_at)} · {stateLabel(job.state)}{job.error?" · 请查看解析结果":""}</p>)}
      {jobs&&(jobs.jobs_capped||jobs.jobs.length>5)&&<small>只显示最近五项。</small>}</>}
    <h3>同源文档、研究与学习</h3>
    {cursor===undefined&&!loading&&<p>尚未查询关联记录。</p>}
    {linked.map(({doc,label})=><p key={doc.document_id}>{label} · {documentDisplayTitle(doc.title)} · 第 {doc.version} 版
      {onOpen&&<AaosButton onClick={()=>onOpen({kind:"document",document_id:doc.document_id,version:doc.version})}>查看固定版本</AaosButton>}</p>)}
    {cursor!==undefined&&!linked.length&&!loading&&<p>已核对的文档中未找到关联。</p>}
    {errors>0&&<p>{errors} 份文档未能核对。</p>}
    <h3>本版材料问答</h3>
    {taskCursor===undefined&&!loading&&<p>尚未查询本版提问。</p>}
    {tasks.map(row=><p key={row.task_id}>{machineExcerpt(row)||"材料提问"} · {machineTime(row.recorded_at)} · {stateLabel(row.outcome)}</p>)}
    {taskCursor!==undefined&&!tasks.length&&<p>已读取的任务中没有匹配的提问。</p>}
  </section>;
}

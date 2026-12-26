import { useEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { AnchorResolutionDto } from "../api/generated/core-contract";
import { visibleCitation } from "../presentation/citationVisibility";
import { readPinnedSource } from "../presentation/readingPlace";
import { transformSelection, verifyFixedTransformReadback } from "../presentation/fixedTransformExcerpt";
import type { SourceJourneyTarget } from "../presentation/sourceJourney";

type Excerpt=Awaited<ReturnType<typeof verifyFixedTransformReadback>>;

export function FixedTransformReader({target,active,onReturn}:{
  target:SourceJourneyTarget;active:boolean;onReturn?:()=>void;
}) {
  const [result,setResult]=useState<{target:SourceJourneyTarget;excerpt?:Excerpt;error?:string}>();
  const marker=useRef<HTMLElement>(null);
  const [shown,setShown]=useState(false);
  const excerpt=result?.target===target ? result.excerpt : undefined;
  const failure=result?.target===target ? result.error : undefined;
  useEffect(()=>{
    setShown(false);
    setResult(undefined);
    if(!active || !target.extracted)return;
    let current=true;
    const {anchor_id,position}=target.extracted;
    async function load() {
      try {
        const selected=transformSelection(position);
        const source=await readPinnedSource(target);
        if(!current)return;
        if("error" in source)throw Error();
        const resolve=()=>coreCommand<AnchorResolutionDto>("anchor_resolve",{source_id:target.source_id,anchor_id});
        const anchorBefore=await resolve();
        if(!current)return;
        if(anchorBefore.status!=="CURRENT" || anchorBefore.position!==position ||
          anchorBefore.source_id!==target.source_id || anchorBefore.anchor_id!==anchor_id ||
          anchorBefore.source_revision!==target.source_revision || anchorBefore.current_source_revision!==target.source_revision ||
          anchorBefore.scope!=="locator_provenance_only")throw Error();
        const job={job_id:selected.jobId};
        const jobBefore=await coreCommand("jobs_get",job);
        if(!current)return;
        const [transform,output]=await Promise.all([
          coreCommand("source_job_transform",{source_id:target.source_id,...job}),
          coreCommand("job_output",{...job,kind:"text"}),
        ]);
        if(!current)return;
        const [jobAfter,anchorAfter]=await Promise.all([coreCommand("jobs_get",job),resolve()]);
        if(!current)return;
        const checked=await verifyFixedTransformReadback({source:target,anchorId:anchor_id,
          anchorBefore,anchorAfter,jobBefore,jobAfter,transform,output});
        if(current)setResult({target,excerpt:checked});
      }catch{
        if(current)setResult({target,error:"固定提取正文的位置未能核对。不会改读原文件或最新产物。"});
      }
    }
    void load();
    return()=>{current=false;};
  },[target,active]);
  useEffect(()=>{
    if(!active || !excerpt)return;
    const frame=requestAnimationFrame(()=>{
      const mark=marker.current;
      if(!mark?.isConnected || mark.closest("[hidden],[inert],[aria-hidden='true']"))return;
      mark.scrollIntoView?.({block:"center",inline:"nearest",behavior:"instant"});
      const range=mark.ownerDocument.createRange();
      range.selectNodeContents(mark);
      const displayed=visibleCitation(mark,range,excerpt.quote);
      if(displayed)mark.focus({preventScroll:true});
      setShown(displayed && mark.ownerDocument.activeElement===mark);
    });
    return()=>cancelAnimationFrame(frame);
  },[excerpt,active]);
  return <section className="stitch-reader-page" aria-label="固定提取正文">
    <h2>固定提取正文</h2>
    <p>这是已保存的转换产物，不是原文件的位置。</p>
    {onReturn&&<button type="button" onClick={onReturn}>返回同一课时</button>}
    {failure?<p role="alert">{failure}</p>:!excerpt?<p role="status">正在核对固定提取正文…</p>:<>
      <p>转换版本 {excerpt.transformId} · 任务尝试 {excerpt.attempt}</p>
      <p role="status">{shown?"已定位固定提取正文引文。":"固定引文已核对。高亮是否可见尚未确认。"}</p>
      <pre aria-label="已核对的提取正文">{excerpt.before}<mark ref={marker} tabIndex={-1} aria-label="固定引文">{excerpt.quote}</mark>{excerpt.after}</pre>
    </>}
  </section>;
}

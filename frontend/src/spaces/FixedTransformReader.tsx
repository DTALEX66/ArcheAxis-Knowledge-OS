import { useEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { AnchorResolutionDto } from "../api/generated/core-contract";
import { OpticalLayer } from "../design-system/OpticalLayer";
import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { revealCitation, visibleCitation } from "../presentation/citationVisibility";
import { readPinnedSource } from "../presentation/readingPlace";
import { transformSelection, verifyFixedTransformReadback } from "../presentation/fixedTransformExcerpt";
import type { SourceJourneyTarget } from "../presentation/sourceJourney";

type Excerpt=Awaited<ReturnType<typeof verifyFixedTransformReadback>>;

export function FixedTransformReader({target,active,onReturn,navigation}:{
  target:SourceJourneyTarget;active:boolean;onReturn?:()=>void;navigation?:React.ReactNode;
}) {
  const [read, retry] = useState(0);
  const [result,setResult]=useState<{target:SourceJourneyTarget;read:number;title?:string;excerpt?:Excerpt;error?:string}>();
  const currentResult=active && result?.target===target && result.read===read ? result : undefined;
  const marker=useRef<HTMLElement>(null);
  const [shown,setShown]=useState(false);
  const excerpt=currentResult?.excerpt;
  const failure=currentResult?.error;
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
        if(current)setResult({target,read,title:source.source.original_name,excerpt:checked});
      }catch{
        if(current)setResult({target,read,error:"暂时无法核对这份固定正文。不会改读原文件或最新产物。"});
      }
    }
    void load();
    return()=>{current=false;};
  },[target,active,read]);

  function locate(quote:string) {
    const mark=marker.current;
    if(!mark?.isConnected || mark.closest("[hidden],[inert],[aria-hidden='true']"))return;
    const range=mark.ownerDocument.createRange();
    range.selectNodeContents(mark);
    revealCitation(mark,range);
    const displayed=visibleCitation(mark,range,quote);
    if(displayed)mark.focus({preventScroll:true});
    setShown(displayed && mark.ownerDocument.activeElement===mark);
  }
  useEffect(()=>{
    if(!active || !excerpt)return;
    const frame=requestAnimationFrame(()=>locate(excerpt.quote));
    return()=>cancelAnimationFrame(frame);
  },[excerpt,active]);

  return <section className="stitch-reader-page fixed-transform-reader" data-business-glass-frame="peer" aria-label="固定提取正文">
    <OpticalLayer role="pane"/>
    {navigation}
    <header>
      <div>
        <h2>{currentResult?.title ? documentDisplayTitle(currentResult.title) : "课时引文"}</h2>
        <p>引文来自已保存的提取正文。标记位置仅对应这一版正文。</p>
      </div>
      <div role="group" aria-label="引文操作">
        {onReturn&&<button type="button" onClick={onReturn}>返回同一课时</button>}
        {excerpt&&<button type="button" className="tide-primary" onClick={()=>locate(excerpt.quote)}>回到引文</button>}
      </div>
    </header>
    {failure?<div className="fixed-transform-notice">
      <p role="alert">{failure}</p>
      <button type="button" onClick={()=>retry(n=>n+1)}>重试此版本</button>
    </div>:!excerpt?<p role="status">正在核对固定提取正文…</p>:<>
      <pre aria-label="已核对的提取正文" tabIndex={0}>{excerpt.before}<mark ref={marker} tabIndex={-1} aria-label="固定引文">{excerpt.quote}</mark>{excerpt.after}</pre>
      <footer>
        <p role="status">{shown?"已定位固定提取正文引文。":"已核对引文，可点“回到引文”重新定位。"}</p>
        <details><summary>版本详情</summary><p>转换记录 {excerpt.transformId} · 第 {excerpt.attempt} 次处理</p></details>
      </footer>
    </>}
  </section>;
}

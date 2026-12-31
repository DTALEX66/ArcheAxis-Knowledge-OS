import { useEffect, useRef, useState, type ReactElement } from "react";
import { coreCommand } from "../api/core";
import { AaosButton, AaosDialog } from "../design-system/AaosPrimitives";
import { validSnapshot } from "../presentation/deepTutorJourney";
import { object, sameValue } from "../presentation/exchangeProof";
import { documentPin, readOutlineSummary, type DocumentPin } from "../presentation/openMaicGeneration";
import { pblPreparation, readPracticeDocument } from "../presentation/pblPracticeHandoff";
import type { ResourceLanding } from "../presentation/personalAssetVisit";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import { preparationText } from "./CanonicalTeachingSpace";

type Request = Extract<ResourceLanding,{kind:"document"}>;
type Reading = {request:Request; scope:string; attempt:number; body?:ReactElement};
const listStyle={padding:0,margin:"0.75em 0",listStyle:"none",display:"grid",gap:"0.5em"} as const;

// The human question projection verifies the selected snapshot in Core. Never
// read the candidate document or ask for a post-submission answer review here.
async function readQuestion(pin:DocumentPin) {
  const view=object(await coreCommand("learning_deeptutor_question_view",{body:{question_document:pin}}));
  if(view.schema!=="archeaxis.deeptutor-question-view/v1" || !sameValue(view.question_document,pin) ||
    !validSnapshot(view.source_material) || view.source_material.document_id===pin.document_id ||
    view.provider_executed!==false || view.authorization_effect!=="none" || view.independent_mastery!=="not_established" ||
    (view.question_status!=="current" && view.question_status!=="historical") ||
    typeof view.question_version!=="string" || !/^sha256:[0-9a-f]{64}$/.test(view.question_version))throw Error();
  const question=object(view.question), options=Object.entries(object(question.options));
  if(typeof question.question!=="string" || !question.question.trim() ||
    Object.keys(question).some(key=>!["question_id","question","question_type","options"].includes(key)) ||
    options.length>64 || options.some(([key,value])=>!key.trim()||typeof value!=="string"))throw Error();
  const visible=options.filter(([,value])=>String(value).trim());
  return <article aria-label="固定题目">
    <p style={{whiteSpace:"pre-wrap"}}>{question.question}</p>
    {visible.length>0 && <ul style={listStyle}>{visible.map(([key,value])=><li key={key}>
      <bdi>{key}</bdi>　<span style={{whiteSpace:"pre-wrap"}}>{String(value)}</span>
    </li>)}</ul>}
    <p className="aaos-help">{view.question_status==="historical"?"历史题目 · ":""}
      材料第 {view.source_material.version} 版 · {view.source_snapshot_status==="current"?"版本一致":
        view.source_snapshot_status==="historical"?"历史材料":"材料版本待核对"}</p>
  </article>;
}

async function readDetail({page,category,row}:Request) {
  const pin=documentPin(row);
  if(!validSnapshot(pin))throw Error();
  if(page==="06" && category==="question")return readQuestion(pin);
  if(page==="06" && category==="plan"){
    const doc=await readPracticeDocument(pin), binding=pblPreparation(doc);
    if(!binding)throw Error();
    const text=preparationText(doc);
    const [scene]=await Promise.all([readPracticeDocument(binding.scene),readPracticeDocument(binding.material)]);
    const candidate=object(object(object(scene.editor_json).attrs).archeaxis_openmaic_scene_candidate);
    const item=object(object(candidate.worker_document).scene);
    const {milestones}=object(object(item.content).projectV2);
    if(!Array.isArray(milestones))throw Error();
    const match=milestones.map(object).filter(entry=>entry.id===binding.milestone_id);
    if(match.length!==1 || typeof match[0].title!=="string" || !match[0].title.trim())throw Error();
    return <article aria-label="固定实践准备">
      {!text.split("\n").includes(match[0].title) && <h3>{match[0].title}</h3>}
      <p className="aaos-help">课件第 {binding.scene.version} 版 · 材料第 {binding.material.version} 版</p>
      <p style={{whiteSpace:"pre-wrap"}}>{text}</p>
    </article>;
  }
  if(page==="07" && category==="outline"){
    const summary=await readOutlineSummary(pin);
    const heading=summary.mode==="replay"?"离线回放候选":summary.mode==="interactive"?"互动课堂":"课程";
    return <article aria-label="固定课堂提纲">
      <h3>{heading} · {summary.chapters.length} 章</h3>
      <p className="aaos-help">{summary.mode==="replay"
        ? "章节来自外部提供的回放内容，来源未经核实。未调用模型，仅显示标题。"
        : <>来源《{summary.material.title}》第 {summary.material.version} 版</>}</p>
      <ol style={listStyle}>{summary.chapters.map((title,index)=><li key={index}>
        <span aria-hidden="true">{index+1}. </span>{title}
      </li>)}</ol>
    </article>;
  }
  throw Error();
}

export function LearningDocumentDialog({request,onReturn}:{request:Request;onReturn:()=>void}) {
  const working=useOptionalCoreWorkingState();
  const scope=JSON.stringify([working?.server?.workspace_id,working?.server?.restore_epoch]);
  const blocked=!!working && (!working.server || working.server.recovery_requires_confirmation ||
    working.status==="blocked" || working.status==="recovery" || working.status==="loading");
  const binding=useRef<{request:Request;scope:string}>();
  const [attempt,retry]=useState(0);
  const [reading,setReading]=useState<Reading>();
  useEffect(()=>{
    if(blocked){setReading(undefined);return;}
    if(binding.current?.request!==request)binding.current={request,scope};
    const selection={request,scope,attempt};
    if(binding.current.scope!==scope){setReading(selection);return;}
    let live=true;
    queueMicrotask(()=>{
      if(live)void readDetail(request).then(body=>{if(live)setReading({...selection,body});},
        ()=>{if(live)setReading(selection);});
    });
    return ()=>{live=false;};
  },[request,scope,attempt,blocked]);
  const current=!blocked && reading?.request===request && reading.scope===scope && reading.attempt===attempt ? reading : undefined;
  const title=request.category==="outline"?"课堂提纲":request.category==="plan"?"实践准备":"练习题";
  return <AaosDialog open material="floating" title={title} description={"第 "+request.row.version+" 版 · 只读"}
    onOpenAutoFocus={event=>{if(event.target instanceof HTMLElement){event.preventDefault();event.target.focus({preventScroll:true});}}}
    onOpenChange={open=>{if(!open)onReturn();}}>
    {blocked && working?.status!=="loading" ? <p role="alert">当前工作区暂时无法读取，请返回我的资源重新选择。</p>
      : !current ? <p role="status">正在核对固定版本…</p>
      : current.body ?? <p role="alert">{request.category==="outline"
        ? "无法核对已存提纲和来源，请返回我的资源重新选择。"
        : "无法核对所选"+title+"的固定版本，已停止打开。"}</p>}
    <div className="aaos-dialog-actions">
      {current && !current.body && <AaosButton variant="secondary" onClick={()=>retry(n=>n+1)}>重新核对</AaosButton>}
      <AaosButton onClick={onReturn}>返回我的资源</AaosButton>
    </div>
  </AaosDialog>;
}

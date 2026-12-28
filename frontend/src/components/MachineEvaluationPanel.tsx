import { useEffect, useLayoutEffect, useId, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import { machineTime, machineExcerpt } from "../presentation/machineHistory";
import type { MachineTaskRowDto, MachineTasksPageDto, CoreOperation, DocumentDto, MachineAnswerSnapshotDto, MachineDocumentsPageDto, MachineDocumentSummaryDto, MachineEvaluationDto, MachineEvaluationRequestDto, MachineJudgmentDto, MachineRubricDto, MachineRubricSnapshotDto } from "../api/generated/core-contract";
import { assertCoreDto } from "../api/generated/core-contract";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { RawReceiptButton } from "./DiagnosticConsole";
import { AaosIcon } from "./AaosIcon";
import type { RubricResourceLanding } from "../presentation/personalAssetVisit";
import type { ObjectReference } from "../api/generated/research-contract";
import { useOptionalCoreWorkingState } from "../presentation/useCoreWorkingState";
import type { WorkingView } from "../presentation/coreWorkingState";

type Outcome = MachineJudgmentDto["outcome"];
type Attempt = { operation: CoreOperation; body: MachineRubricDto | MachineEvaluationRequestDto; metadata: unknown; title: string; namespace: string; expectedId?: string };
function object(v: unknown): Record<string, unknown> { if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("对象格式不符"); return v as Record<string, unknown>; }
function canonical(v: unknown): string { return JSON.stringify(v, (_k, x: unknown) => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string,unknown>).sort(([a],[b])=>a.localeCompare(b))) : x); }
function bytes(v: string) { return new TextEncoder().encode(v).length; }
function metadata(d: DocumentDto, key: string): unknown { return object(object(d.editor_json).attrs)[key]; }
function checkDoc(d: DocumentDto, a: Attempt) {
  if (d.document_id !== a.expectedId || d.version !== 1 || d.title !== a.title || d.source_id !== null || d.source_revision !== null
    || canonical(metadata(d,a.namespace)) !== canonical(a.metadata)) throw new Error("冻结写入身份不符");
}
function checkSnapshot(s: MachineAnswerSnapshotDto, id: string) {
  if (s.task_id !== id || s.receipt.task_id !== id || !["runtime.answer","runtime.retest"].includes(s.receipt.scope)
    || !s.original_answer.trim() || s.evaluation_authority !== "human_observation_only" || s.grants_machine_qualification !== false
    || s.grants_human_mastery !== false || s.grants_professional_truth !== false) throw new Error("机器答案快照身份不符");
}
function rubricFrom(d: DocumentDto): MachineRubricDto {
  const r = assertCoreDto<MachineRubricDto>("MachineRubricDto",metadata(d,"archeaxis_machine_rubric"));
  if (r.schema !== "archeaxis.machine-rubric/v1" || !Array.isArray(r.criteria) || !r.criteria.length || r.criteria.length > 64
    || new Set(r.criteria.map(c=>c.criterion_id)).size !== r.criteria.length || r.criteria.some(c=>!c.label?.trim() || !c.expectation?.trim())) throw new Error("不支持此历史评测准则，原文仍保留");
  return r;
}
const overall = (items: MachineJudgmentDto[]): Outcome => items.some(x=>x.outcome==="failed") ? "failed" : items.some(x=>x.outcome==="unmeasured") ? "unmeasured" : "passed";

const outcomeLabel=(outcome:Outcome)=>outcome==="passed"?"通过":outcome==="failed"?"未通过":"未测评";
function JudgmentState({outcome,count}:{outcome:Outcome;count?:number}){
  return <span className="journey-judgment-state" data-outcome={outcome}>
    <AaosIcon name={outcome==="passed"?"Review":outcome==="failed"?"Close":"Help"} size={16}/>
    {outcomeLabel(outcome)}{count===undefined?null:<strong>{count}</strong>}
  </span>;
}
function JudgmentSummary({items,label}:{items:MachineJudgmentDto[];label:string}){
  return <div className="journey-judgment-summary" role="group" aria-label={label}>
    {(["passed","failed","unmeasured"] as const).map(outcome=><JudgmentState key={outcome} outcome={outcome} count={items.filter(j=>j.outcome===outcome).length}/>)}
  </div>;
}

type HistoryEvidence<T> = { phase:"closed"|"loading"|"failed" } | { phase:"ready"; value:T };
/** Saved evaluation bindings are read targets only. No current form, source traversal or execution. */
function HistoricalEvaluationEvidence({evaluation}:{evaluation:MachineEvaluationDto}){
  const active=useRef(true),epochs=useRef({rubric:0,answer:0}),inflight=useRef({rubric:false,answer:false});
  const [rubric,setRubric]=useState<HistoryEvidence<{doc:DocumentDto;body:MachineRubricDto}>>({phase:"closed"});
  const [answer,setAnswer]=useState<HistoryEvidence<MachineAnswerSnapshotDto>>({phase:"closed"});
  useEffect(()=>{active.current=true;return()=>{active.current=false;epochs.current.rubric++;epochs.current.answer++;};},[]);
  async function readRubric(){
    if(inflight.current.rubric)return;
    const epoch=++epochs.current.rubric,pin=evaluation.rubric;inflight.current.rubric=true;setRubric({phase:"loading"});
    try{
      const doc=await coreCommand<DocumentDto>("document_version",{document_id:pin.document_id,version:pin.version});
      if(doc.document_id!==pin.document_id||doc.version!==pin.version||doc.content_sha256!==pin.content_sha256)throw new Error("历史准则身份不符");
      const body=rubricFrom(doc),judged=new Set(evaluation.judgments.map(j=>j.criterion_id));
      if(judged.size!==evaluation.judgments.length||body.criteria.length!==judged.size||!body.criteria.every(c=>judged.has(c.criterion_id)))throw new Error("历史准则与判断记录不匹配");
      if(active.current&&epoch===epochs.current.rubric)setRubric({phase:"ready",value:{doc,body}});
    }catch{if(active.current&&epoch===epochs.current.rubric)setRubric({phase:"failed"});}
    finally{if(epoch===epochs.current.rubric)inflight.current.rubric=false;}
  }
  async function readAnswer(){
    if(inflight.current.answer)return;
    const epoch=++epochs.current.answer;inflight.current.answer=true;setAnswer({phase:"loading"});
    try{
      const saved=await coreCommand<MachineAnswerSnapshotDto>("machine_answer_snapshot",{task_id:evaluation.task_id});
      checkSnapshot(saved,evaluation.task_id);
      if(saved.knowledge_id!==evaluation.knowledge_id||saved.original_answer_sha256!==evaluation.original_answer_sha256||saved.task_receipt_sha256!==evaluation.task_receipt_sha256)throw new Error("历史答案身份不符");
      if(active.current&&epoch===epochs.current.answer)setAnswer({phase:"ready",value:saved});
    }catch{if(active.current&&epoch===epochs.current.answer)setAnswer({phase:"failed"});}
    finally{if(epoch===epochs.current.answer)inflight.current.answer=false;}
  }
  return <>
    <section aria-label="历史评测绑定依据">
      <h4>当次评测的固定依据</h4>
      <p>按需读取当时绑定的原回答与准则；不会调用模型、替换当前评测或产生新授权。</p>
      <p>已记录固定准则第 {evaluation.rubric.version} 版；内容读取成功并核对固定身份后才显示对应准则名称。</p>
      <button type="button" aria-expanded={rubric.phase==="ready"} aria-disabled={rubric.phase==="loading"} onClick={()=>rubric.phase==="ready"?setRubric({phase:"closed"}):void readRubric()}>{rubric.phase==="ready"?"收起历史固定准则":rubric.phase==="failed"?"重试历史固定准则":"读取历史固定准则"}</button>
      {rubric.phase==="ready"?<><p>{rubric.value.body.title} · 第 {rubric.value.doc.version} 版</p><p>{rubric.value.body.purpose}</p></>:null}
      {rubric.phase==="loading"?<p role="status">正在读取历史固定准则…</p>:rubric.phase==="failed"?<p role="alert">未能确认该历史准则，原判断记录保留。不会替换为其他版本。</p>:null}
      <button type="button" aria-expanded={answer.phase==="ready"} aria-disabled={answer.phase==="loading"} onClick={()=>answer.phase==="ready"?setAnswer({phase:"closed"}):void readAnswer()}>{answer.phase==="ready"?"收起历史原回答":answer.phase==="failed"?"重试历史原回答":"读取历史原回答"}</button>
      {answer.phase==="ready"?<section aria-label="历史固定原回答"><h4>当次原问题</h4><p>{answer.value.question}</p><h4>当次原回答 · {answer.value.model_version}</h4><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{answer.value.original_answer}</pre></section>:null}
      {answer.phase==="loading"?<p role="status">正在读取历史原回答…</p>:answer.phase==="failed"?<p role="alert">未能确认该固定原回答，原判断记录保留。不会生成新回答。</p>:null}
    </section>
    <ul className="journey-judgment-records">{evaluation.judgments.map((j,index)=>{
      const criterion=rubric.phase==="ready"?rubric.value.body.criteria.find(c=>c.criterion_id===j.criterion_id):undefined;
      return <li key={j.criterion_id}><div className="journey-judgment-heading"><strong>{criterion?criterion.label:`准则 ${index+1}`}</strong><JudgmentState outcome={j.outcome}/></div>
        {criterion?<p>固定准则预期：{criterion.expectation}</p>:null}<p>{j.basis}</p>
      </li>;
    })}</ul>
  </>;
}
type FixedRubric = {doc:DocumentDto;body:MachineRubricDto};
type ResourceRubricRead = {landing:RubricResourceLanding;scope:string;phase:"loading"|"failed"} | {landing:RubricResourceLanding;scope:string;phase:"ready";value:FixedRubric};
/** The P23 departure is a read-only fixed request. It never chooses a
 * different active evaluation or rewrites a rubric/answer draft. */
function ResourceRubricEvidence({landing,blocked,onUse,onOpenReference}:{landing:RubricResourceLanding;blocked:boolean;onUse:(value:FixedRubric)=>void;onOpenReference?:(reference:ObjectReference)=>void}){
  const working=useOptionalCoreWorkingState(),session=working?.session;
  const scope=JSON.stringify(landing.basis??null);
  function permitted(snapshot:WorkingView|null){
    // Standalone component fixtures may omit a workspace. Every accepted
    // product landing carries its original Core workspace/restore identity.
    if(!session)return !landing.basis;
    return !!snapshot?.server&&!!landing.basis&&["ready","unsaved","saving"].includes(snapshot.status)&&
      !snapshot.server.recovery_requires_confirmation&&snapshot.server.workspace_id===landing.basis.workspace_id&&
      snapshot.server.restore_epoch===landing.basis.restore_epoch;
  }
  const fence=useRef({landing,session,retired:false});
  if(fence.current.landing!==landing)fence.current={landing,session,retired:false};
  if(fence.current.session!==session||!permitted(working))fence.current.retired=true;
  const usable=!fence.current.retired;
  const [read,setRead]=useState<ResourceRubricRead>();
  const [retry,setRetry]=useState(0);
  const current=usable&&read?.landing===landing&&read.scope===scope?read:undefined;
  const valid=()=>fence.current.landing===landing&&fence.current.session===session&&!fence.current.retired&&permitted(session?.getSnapshot()??null);
  useEffect(()=>{
    if(!usable||!valid())return;
    let alive=true;
    // Retire the old visiting intent on any unsafe transition, even if
    // React coalesces a subsequent ready notification before rendering it.
    const unsubscribe=session?.subscribe(()=>{
      if(!permitted(session.getSnapshot())&&fence.current.landing===landing){
        fence.current.retired=true;
        if(alive)setRead(undefined);
      }
    });
    setRead({landing,scope,phase:"loading"});
    void (async()=>{
      try{
        if(!valid())return;
        const pin=landing.pin;
        if(!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,255}$/.test(pin.document_id)||!Number.isSafeInteger(pin.version)||pin.version<1||
          !/^[a-f0-9]{64}$/.test(pin.content_sha256))throw new Error("固定准则请求身份不符");
        const doc=await coreCommand<DocumentDto>("document_version",{document_id:pin.document_id,version:pin.version});
        if(doc.document_id!==pin.document_id||doc.version!==pin.version||doc.content_sha256!==pin.content_sha256||
           doc.source_id!==null||doc.source_revision!==null)throw new Error("固定准则身份不符");
        const body=rubricFrom(doc);
        if(doc.title!==body.title||await documentRequestIdentity(body.request_id)!==doc.document_id)throw new Error("不是该准则的保存记录");
        if(alive&&valid())setRead({landing,scope,phase:"ready",value:{doc,body}});
      }catch{if(alive&&valid())setRead({landing,scope,phase:"failed"});}
    })();
    return ()=>{alive=false;unsubscribe?.();};
  },[landing,scope,session,retry,usable]);
  return <section aria-label="固定评测准则" className="journey-review" tabIndex={-1}>
    <h3>{current?.phase==="ready"?current.value.body.title:"固定评测准则"}</h3>
    {!usable?<p role="alert">工作区状态未确认或已变化。请返回我的资源重新核对固定准则；原评测和草稿保留。</p>:current?.phase==="ready"?<>
      <p>已核对固定第 {current.value.doc.version} 版 · 更新日期：{landing.updatedAt?.slice(0,10)??"日期未记录"}</p>
      <p>{current.value.body.purpose}</p>
      <p>此处只读。不会自动选用准则、更改原回答或覆盖草稿。</p>
      <ol aria-label="固定准则条目">{current.value.body.criteria.map(c=><li key={c.criterion_id}><strong>{c.label}</strong><p>{c.expectation}</p></li>)}</ol>
      <section aria-label="固定准则来源"><h4>来源 · {current.value.body.sources.length} 项</h4>
        {current.value.body.sources.length?<ul>{current.value.body.sources.map((ref,i)=><li key={i}>{onOpenReference?<button type="button" onClick={()=>{if(valid())onOpenReference(structuredClone(ref));}}>查看{ref.kind==="source"?"固定原件":ref.kind==="document"?"固定文档 · 第 "+ref.version+" 版":"固定知识"} {i+1}</button>:<span>{ref.kind==="document"?"固定文档 · 第 "+ref.version+" 版":ref.kind==="source"?"固定原件":"固定知识"} {i+1}</span>}</li>)}</ul>:<p>此准则没有记录引用来源。</p>}
      </section>
      <button type="button" disabled={blocked} onClick={()=>{if(valid())onUse(current.value);}}>使用此准则进行评测</button>
      {blocked&&<p>现有准则或评测草稿保留；请先完成当前操作再选择。</p>}
      <RawReceiptButton label="固定评测准则版本详细信息" category="data" payload={current.value.doc}/>
    </>:current?.phase==="failed"?<><p role="alert">无法核对该固定准则。未替换为其他版本；原评测和草稿保留。</p><button type="button" onClick={()=>setRetry(value=>value+1)}>重试固定准则</button></>:<p role="status">正在读取固定评测准则…</p>}
  </section>;
}
/** Human observations only; the finite Core routes enforce the trusted actor. */
export function MachineEvaluationPanel({ taskId,resourceRubric,onOpenReference }: { taskId?: string;resourceRubric?:RubricResourceLanding;onOpenReference?:(reference:ObjectReference)=>void }) {
  const owner = useId(); const alive = useRef(true); const lock = useRef(false);
  const epochs = useRef({task:0,rubric:0,history:0});
  const [busy,setBusy] = useState(false); const [message,setMessage] = useState("");
  const [error,setError] = useState<unknown>(null);
  function failed(reason:unknown, text:string){ if(alive.current){setError(reason);setMessage(text);} }
  const [taskInput,setTaskInput] = useState(""); const [snapshot,setSnapshot] = useState<MachineAnswerSnapshotDto|null>(null);
  const [rubric,setRubric] = useState<{doc:DocumentDto;body:MachineRubricDto}|null>(null);
  const [reviewer,setReviewer] = useState(""); const [basis,setBasis] = useState(""); const [judgments,setJudgments] = useState<MachineJudgmentDto[]>([]);
  const [title,setTitle] = useState(""); const [purpose,setPurpose] = useState("");
  const [criteria,setCriteria] = useState([{criterion_id:crypto.randomUUID(),label:"",expectation:""}]);
  const [rubricRows,setRubricRows] = useState<MachineDocumentSummaryDto[]>([]); const [rubricCursor,setRubricCursor] = useState<string|null>(null);
  const [evaluationRows,setEvaluationRows] = useState<MachineDocumentSummaryDto[]>([]); const [evaluationCursor,setEvaluationCursor] = useState<string|null>(null);
  const [historical,setHistorical] = useState<DocumentDto|null>(null);
  const rubricAttempt = useRef<Attempt|null>(null); const evaluationAttempt = useRef<Attempt|null>(null);
  const [,redraw] = useState(0); const [savedEvaluation,setSavedEvaluation] = useState("");
  const formSignature = canonical({task:snapshot?.task_id,rubric:rubric?.doc.document_id,version:rubric?.doc.version,reviewer,basis,judgments});
  const evaluationEdits = !!reviewer || !!basis || judgments.some(j=>!!j.basis || j.outcome!=="unmeasured");
  const evalDirty = !!evaluationAttempt.current || (evaluationEdits && formSignature!==savedEvaluation);
  const rubricDirty = !!rubricAttempt.current || !!title || !!purpose || criteria.some(c=>!!c.label || !!c.expectation);
  function useResourceRubric(value:FixedRubric){
    if(lock.current||evalDirty||rubricDirty){setMessage("请先完成当前准则或评测草稿。");return;}
    setRubric(value);setJudgments(value.body.criteria.map(c=>({criterion_id:c.criterion_id,outcome:"unmeasured",basis:""})));
    setSavedEvaluation("");setError(null);setMessage("已明确选用固定评测准则。原回答保持不变。");
  }
  useEffect(()=>{alive.current=true; return ()=>{alive.current=false; epochs.current.task++; epochs.current.rubric++; epochs.current.history++;
    for(const suffix of ["rubric","evaluation"]) window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:`${owner}-${suffix}`,dirty:false}}));};},[owner]);
  useEffect(()=>{window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:`${owner}-rubric`,dirty:rubricDirty || busy && !!rubricAttempt.current}}));
    window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:`${owner}-evaluation`,dirty:evalDirty || busy && !!evaluationAttempt.current}}));},[owner,rubricDirty,evalDirty,busy]);
  // taskId is a hint only. New model receipts never replace an edited evaluation.
  function applyHint() { if(evalDirty || lock.current) {setMessage("请先保存当前评测。");return;} setTaskInput(taskId??""); }
  function begin() { if(lock.current) return false; lock.current=true;setError(null);setBusy(true);return true; }
  function end() {lock.current=false;if(alive.current){setBusy(false);redraw(x=>x+1);}}
  const [answers,setAnswers]=useState<MachineTaskRowDto[]|null>(null);
  const [next,setNext]=useState<string|null>(null);
  async function browse(more=false){
    if(!begin())return;
    try{
      const page=await coreCommand<MachineTasksPageDto>("machine_tasks_list",more&&next?{cursor:next}:{});
      if(!alive.current)return;
      if(new Set(page.items.map(row=>row.task_id)).size!==page.items.length || (more&&next&&page.next_cursor===next))throw new Error("回答分页不一致");
      const rows=page.items.filter(row=>row.outcome!=="failed" && ["runtime.answer","runtime.retest"].includes(row.scope));
      setAnswers(old=>more&&old?[...old,...rows.filter(row=>!old.some(x=>x.task_id===row.task_id))]:rows);
      setNext(page.next_cursor);
      setMessage("只读取历史记录，未调用模型。");
    }catch(reason){failed(reason,"历史回答读取失败，原评测已保留。");}
    finally{end();}
  }
  async function loadTask(row?:MachineTaskRowDto) {
    if(evalDirty){setMessage("请先完成或清空本地评测。");return;} if(!begin())return;
    const epoch=++epochs.current.task, id=row?.task_id??taskInput;
    try {const s=await coreCommand<MachineAnswerSnapshotDto>("machine_answer_snapshot",{task_id:id});checkSnapshot(s,id);
      if(row&&(s.receipt.scope!==row.scope||s.model_version!==row.model_version||s.receipt.conditions!==row.conditions||s.receipt.recorded_at!==row.recorded_at))throw new Error("所选回答已变化");
      if(alive.current && epoch===epochs.current.task){setTaskInput(id);setSnapshot(s);setReviewer("");setBasis("");setJudgments(old=>old.map(j=>({...j,outcome:"unmeasured",basis:""})));setSavedEvaluation("");setMessage("已读取原回答，未调用模型。");}}
    catch(reason){failed(reason,"原答案读取失败，原表单已保留。");} finally{end();}
  }
  async function list(kind:"rubric"|"evaluation",more=false) {
    if(!begin())return; const cursor=kind==="rubric"?rubricCursor:evaluationCursor;
    try{const page=await coreCommand<MachineDocumentsPageDto>(kind==="rubric"?"machine_rubrics_list":"machine_evaluations_list",more&&cursor?{cursor}:{});
      if(more && cursor && page.next_cursor===cursor)throw new Error("分页未推进");if(!alive.current)return;
      const update=(old:MachineDocumentSummaryDto[])=>more?[...old,...page.items.filter(row=>!old.some(p=>p.document_id===row.document_id))]:page.items;
      if(kind==="rubric"){setRubricRows(update);setRubricCursor(page.next_cursor);}else{setEvaluationRows(update);setEvaluationCursor(page.next_cursor);}
      setMessage("已读取本页记录。");
    }catch(reason){failed(reason,"列表读取失败，原表单已保留。");}finally{end();}
  }
  async function openRubric(row:MachineDocumentSummaryDto,version=row.version) {
    if(evalDirty){setMessage("切换准则前请先完成或清空评测。");return;}if(!begin())return;
    const epoch=++epochs.current.rubric;
    try{const doc=await coreCommand<DocumentDto>("document_version",{document_id:row.document_id,version});
      if(doc.document_id!==row.document_id || doc.version!==version || (version===row.version&&doc.content_sha256!==row.content_sha256))throw new Error("评测准则版本不符");
      const body=rubricFrom(doc);if(alive.current&&epoch===epochs.current.rubric){setRubric({doc,body});setJudgments(body.criteria.map(c=>({criterion_id:c.criterion_id,outcome:"unmeasured",basis:""})));setSavedEvaluation("");setMessage("已固定评测准则版本。");}}
    catch(reason){failed(reason,"无法读取准则，原评测已保留。");}finally{end();}
  }
  async function openHistory(row:MachineDocumentSummaryDto,version=row.version) {
    if(!begin())return; const epoch=++epochs.current.history;
    try{const doc=await coreCommand<DocumentDto>("document_version",{document_id:row.document_id,version});
      if(doc.document_id!==row.document_id || doc.version!==version || (version===row.version&&doc.content_sha256!==row.content_sha256))throw new Error("历史身份不符");
      const e=assertCoreDto<MachineEvaluationDto>("MachineEvaluationDto",metadata(doc,"archeaxis_machine_evaluation"));
      if(e.schema!=="archeaxis.machine-evaluation/v1")throw new Error("不支持历史结构");
      if(alive.current&&epoch===epochs.current.history){setHistorical(doc);setMessage("历史评测只读，原表单已保留。");}}
    catch(reason){failed(reason,"无法读取历史，原表单已保留。");}finally{end();}
  }
  async function execute(kind:"rubric"|"evaluation",readOnly=false) {
    const slot=kind==="rubric"?rubricAttempt:evaluationAttempt;if(!begin())return;
    try {
      if(!slot.current){
        if(readOnly)throw new Error("没有冻结请求");
        const request_id=crypto.randomUUID();
        if(kind==="rubric"){
          if(!title.trim()||bytes(title)>512||!purpose.trim()||bytes(purpose)>512||!criteria.length||criteria.some(c=>!c.label.trim()||bytes(c.label)>512||!c.expectation.trim()||bytes(c.expectation)>4096))throw new Error("请完整填写评测准则和各项预期，并遵守长度限制");
          const body:MachineRubricDto={schema:"archeaxis.machine-rubric/v1",request_id,title,purpose,criteria:structuredClone(criteria),sources:[]};
          slot.current={operation:"machine_rubric_create",body,metadata:body,title,namespace:"archeaxis_machine_rubric"};
        }else{
          if(!snapshot||!rubric||!reviewer.trim()||bytes(reviewer)>128||!basis.trim()||bytes(basis)>16384||judgments.some(j=>!j.basis.trim()||bytes(j.basis)>4096))throw new Error("请先读取回答、选择评测准则，并填写逐项人工依据及署名");
          const pinned:MachineRubricSnapshotDto={document_id:rubric.doc.document_id,version:rubric.doc.version,content_sha256:rubric.doc.content_sha256};
          const body:MachineEvaluationRequestDto={request_id,task_id:snapshot.task_id,rubric:pinned,reviewer,basis,judgments:structuredClone(judgments),outcome:overall(judgments)};
          const e:MachineEvaluationDto={...body,schema:"archeaxis.machine-evaluation/v1",knowledge_id:snapshot.knowledge_id,original_answer_sha256:snapshot.original_answer_sha256,task_receipt_sha256:snapshot.task_receipt_sha256};
          slot.current={operation:"machine_evaluation_create",body,metadata:e,title:"人工机器评测",namespace:"archeaxis_machine_evaluation"};
        }
      }
      const a=slot.current;if(!a.expectedId)a.expectedId=await documentRequestIdentity(a.body.request_id);
      let ack:DocumentDto|null=null;
      if(!readOnly){ack=await coreCommand<DocumentDto>(a.operation,{body:a.body});checkDoc(ack,a);}
      const doc=await coreCommand<DocumentDto>("document_version",{document_id:a.expectedId,version:1});checkDoc(doc,a);
      if(ack&&ack.content_sha256!==doc.content_sha256)throw new Error("写入读回 hash 不符");
      if(!alive.current)return;
      if(kind==="rubric") {setRubricRows(old=>[{document_id:doc.document_id,version:doc.version,title:doc.title,content_sha256:doc.content_sha256},...old.filter(x=>x.document_id!==doc.document_id)]);setTitle("");setPurpose("");setCriteria([{criterion_id:crypto.randomUUID(),label:"",expectation:""}]);}
      else {setSavedEvaluation(formSignature);setHistorical(doc);setEvaluationRows(old=>[{document_id:doc.document_id,version:doc.version,title:doc.title,content_sha256:doc.content_sha256},...old.filter(x=>x.document_id!==doc.document_id)]);}
      slot.current=null;setMessage("已登记并核对固定版本。");
    }catch(reason){failed(reason,slot.current?"保存待核对，请检查原提交结果。":"请补齐必填项和评测依据。");}
    finally{end();}
  }
  const historyValue=historical?metadata(historical,"archeaxis_machine_evaluation") as MachineEvaluationDto:null;
  const recordView=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    if(historical&&recordView.current){
      recordView.current.focus({preventScroll:true});
      recordView.current.scrollIntoView?.({block:"start",behavior:"instant"});
    }
  },[historical]);
  return <section aria-label="人工机器评测" className="semantic-panel">
    <h2>人工机器评测</h2>
    {resourceRubric&&<ResourceRubricEvidence landing={resourceRubric} blocked={busy||evalDirty||rubricDirty} onUse={useResourceRubric} onOpenReference={onOpenReference}/>}
    {snapshot?<p className="journey-result">{savedEvaluation===formSignature?"已保存本次评阅":evalDirty?"评阅草稿待保存":rubric?"待逐项评阅":"待选择评测准则"} · {snapshot.question}</p>:null}{message?<p role={error!=null?"alert":"status"}>{message}</p>:null}{error!=null?<RawReceiptButton label="评测操作失败" payload={error}/>:null}
    <details><summary>查看评测说明</summary><p>先读取原回答，选择一版准则，再逐项填写人工判断和署名。</p><p>评测只记录判断，不会自动采纳为知识。</p></details>
    {taskId&&<p> <button disabled={busy} onClick={applyHint}>选择刚才的回答</button></p>}
    <fieldset disabled={busy||!!evaluationAttempt.current}><legend>选择要评测的回答</legend>
      <button type="button" onClick={()=>void browse()}>按问题查找历史回答</button>
      {answers && <section aria-label="历史回答">
        {answers.length===0 && <p>已读取的记录中没有可评测的知识回答。</p>}
        {answers.map((row,i)=><button key={row.task_id} type="button" disabled={evalDirty}
          aria-pressed={snapshot?.task_id===row.task_id} onClick={()=>void loadTask(row)}>
          {machineExcerpt(row)||"知识回答"} · {machineTime(row.recorded_at)} · {row.model_version} · 第 {i+1} 条
        </button>)}
        {next&&<button type="button" onClick={()=>void browse(true)}>更多历史回答</button>}
      </section>}
      <details><summary>按编号选择历史回答</summary><label>回答记录编号<input value={taskInput} onChange={e=>setTaskInput(e.target.value)}/></label></details>
      <p>{taskInput?"读取所选回答后开始评测。":"请先选择一条回答。"}</p><button onClick={()=>void loadTask()}>读取所选回答</button>
    </fieldset>
    {snapshot&&<section aria-label="固定原答案"><details open={!rubric}><summary>查看固定原答案 · {snapshot.model_version}</summary><p>{snapshot.question}</p><pre>{snapshot.original_answer}</pre><RawReceiptButton label="机器答案快照" payload={snapshot}/></details></section>}
    <section aria-label="评测准则"><h3>评测准则</h3>
      <button disabled={busy} onClick={()=>void list("rubric")}>浏览评测准则</button><button disabled={busy||!rubricCursor} title={!rubricCursor?"没有更多评测准则":undefined} onClick={()=>void list("rubric",true)}>更多评测准则</button>
      {rubricRows.map(row=><HistoryRow key={row.document_id} row={row} busy={busy} verb="选择评测准则" onOpen={v=>void openRubric(row,v)}/>)}
      <details><summary>新评测准则{rubricAttempt.current?" · 待核对提交":rubricDirty?" · 未保存草稿":""}</summary><fieldset disabled={busy||!!rubricAttempt.current}><legend>人工定义准则</legend>
      <label>准则标题<input value={title} onChange={e=>setTitle(e.target.value)}/></label><label>准则用途<input value={purpose} onChange={e=>setPurpose(e.target.value)}/></label>
      {criteria.map((c,i)=><div key={c.criterion_id}><label>准则名称 {i+1}<input value={c.label} onChange={e=>setCriteria(old=>old.map((x,n)=>n===i?{...x,label:e.target.value}:x))}/></label><label>准则预期 {i+1}<textarea value={c.expectation} onChange={e=>setCriteria(old=>old.map((x,n)=>n===i?{...x,expectation:e.target.value}:x))}/></label></div>)}
      <button disabled={criteria.length>=64} onClick={()=>setCriteria(old=>[...old,{criterion_id:crypto.randomUUID(),label:"",expectation:""}])}>增加准则</button>
    </fieldset><button disabled={busy} onClick={()=>void execute("rubric")}>{rubricAttempt.current?"重试同一次准则保存":"保存评测准则"}</button>
      <button disabled={busy||!rubricAttempt.current} title={!rubricAttempt.current?"当前没有待确认的准则保存请求":undefined} onClick={()=>void execute("rubric",true)}>检查待确认的准则保存</button>
      </details>
    </section>
    {rubric&&<details><summary>已选评测准则：{rubric.doc.title} · 第 {rubric.doc.version} 版。</summary><RawReceiptButton label="评测准则版本详细信息" category="data" payload={rubric.doc}/></details>}
    {!snapshot||!rubric?<p>先读取固定原回答，再选择已保存的准则版本，即可开始逐项评测。</p>:null}
    <fieldset hidden={!snapshot||!rubric} disabled={busy||!!evaluationAttempt.current||!snapshot||!rubric}><legend>逐项人工判断</legend>
      {snapshot&&rubric?<JudgmentSummary items={judgments} label="当前评测的判断分布"/>:null}
      <label>评测者署名<input value={reviewer} onChange={e=>setReviewer(e.target.value)}/></label><label>整体评测依据<textarea value={basis} onChange={e=>setBasis(e.target.value)}/></label>
      {rubric?.body.criteria.map((c,i)=><div key={c.criterion_id}><h4>{c.label}</h4><p>{c.expectation}</p>
        <label>判断 {i+1}<select value={judgments[i]?.outcome??"unmeasured"} onChange={e=>setJudgments(old=>old.map((j,n)=>n===i?{...j,outcome:e.target.value as Outcome}:j))}><option value="unmeasured">未测评</option><option value="passed">通过此准则</option><option value="failed">未通过此准则</option></select></label>
        <label>人工依据 {i+1}<textarea value={judgments[i]?.basis??""} onChange={e=>setJudgments(old=>old.map((j,n)=>n===i?{...j,basis:e.target.value}:j))}/></label></div>)}
    </fieldset>
    <p hidden={!snapshot||!rubric}>整体观察：{judgments.length ? overall(judgments) === "passed" ? "通过" : overall(judgments) === "failed" ? "未通过" : "未测评" : "未测评"}</p>
    <button disabled={busy||!snapshot||!rubric} title={!snapshot||!rubric?"需要先读取回答并选择评测准则":undefined} onClick={()=>void execute("evaluation")}>{evaluationAttempt.current?"重试同一次评测":"登记人工评测"}</button>
    <button disabled={busy||!evaluationAttempt.current} title={!evaluationAttempt.current?"当前没有待确认的评测请求":undefined} onClick={()=>void execute("evaluation",true)}>检查待确认的评测</button>
    <button hidden={!snapshot||!rubric} disabled={busy||!!evaluationAttempt.current} onClick={()=>{setReviewer("");setBasis("");setJudgments(old=>old.map(j=>({...j,outcome:"unmeasured",basis:""})));setSavedEvaluation("");setError(null);setMessage("本地评测已清空，历史保留。");}}>清空本地评测</button>
    <button disabled={busy} onClick={()=>void list("evaluation")}>读取评测历史</button><button disabled={busy||!evaluationCursor} title={!evaluationCursor?"没有更多评测":undefined} onClick={()=>void list("evaluation",true)}>下一页评测</button>
    {evaluationRows.map(row=><HistoryRow key={row.document_id} row={row} busy={busy} verb="查看评测" onOpen={v=>void openHistory(row,v)}/>)}
    {historical&&historyValue&&<section aria-label="固定历史评测" className="journey-review" ref={recordView} tabIndex={-1}>
      <div className="journey-current">
        <h3>{historical.title}</h3>
        <strong>整体结果：{historyValue.outcome === "passed" ? "通过" : historyValue.outcome === "failed" ? "未通过" : "未测评"}</strong>
      </div>
      <p>历史评阅 · 只读 · 第 {historical.version} 版 · 人工署名：{historyValue.reviewer}</p>
      <p>{historyValue.basis}</p>
      <JudgmentSummary items={historyValue.judgments} label="历史评测的判断分布"/>
      <HistoricalEvaluationEvidence key={canonical({document_id:historical.document_id,version:historical.version,content_sha256:historical.content_sha256})} evaluation={historyValue}/>
      <RawReceiptButton label="历史人工评测" payload={historical}/>
    </section>}

  </section>;
}
function HistoryRow({row,busy,verb,onOpen}:{row:MachineDocumentSummaryDto;busy:boolean;verb:string;onOpen:(version:number)=>void}) {
  const [version,setVersion]=useState(String(row.version));
  return <div className="journey-version"><span>{row.title} · 最新第 {row.version} 版</span><label>{verb}版本<input type="number" min={1} value={version} disabled={busy} onChange={e=>setVersion(e.target.value)}/></label><button disabled={busy||!Number.isInteger(Number(version))||Number(version)<1||Number(version)>row.version} onClick={()=>onOpen(Number(version))}>{verb} {row.title}</button></div>;
}

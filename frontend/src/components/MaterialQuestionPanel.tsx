import {MaterialCompanion} from "./MaterialCompanion";
import {materialModelFailureMessage} from "../api/machineFailure";
import "./MaterialQuestionPanel.css";
import { reportGuideReceipt } from "../presentation/guideReceipts";
import {configuredDestination,materialNeedsAsync,materialConsented,resolveProductModel,ModelBindingRequiredError} from "../runtime/modelBinding";
import type {ModelLane,ResolvedModel} from "../api/generated/model-configuration-contract";
import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {coreCommand} from "../api/core";
import {assertMaterialQuestionDto} from "../api/generated/material-question";
import type {MaterialContextDto,MaterialContextRequestDto,MaterialQuestionRequestDto,MaterialQuestionPreviewDto,MaterialQuestionPlanDto,MaterialQuestionJournalDto} from "../api/generated/material-question";
import {RawReceiptButton} from "./DiagnosticConsole";
import {FrozenRequestSummary} from "./FrozenRequestSummary";
import {AaosDialog} from "../design-system/AaosPrimitives";
import {textareaOriginalRange,selectReadOnlyText} from "../presentation/originalTextSelection";
import {sameValue} from "../presentation/exchangeProof";
import {truncateAtCodePointBoundary} from "../presentation/deepTutorCodepoints";
import {boundMaterialPlan,boundMaterialStatus,checkedMaterialText,materialDigest as hash,type DocumentSource} from "../presentation/materialQuestionReceipt";
type SavedQuestion={plan:MaterialQuestionPlanDto;digest:string};
type MaterialHistory={verified:SavedQuestion[];unverified:number};
type MaterialReadback="idle"|"reading"|"error"|{text:string};
export function MaterialQuestionPanel({material,text,materialTitle,documentSource,onOpenModelSettings,modelPurpose="material"}:{modelPurpose?:"material"|"research";material:MaterialContextDto;text:string;materialTitle?:string;documentSource?:DocumentSource;onOpenModelSettings?:()=>void}){
 const research=modelPurpose==="research";
 const defaultPurpose=research?"围绕证据进行科研分析":"理解当前材料";
 const [question,setQuestion]=useState(""),[purpose,setPurpose]=useState(defaultPurpose),[range,setRange]=useState({start:0,end:0}),[plan,setPlan]=useState<Record<string,unknown>|null>(null),[receipt,setReceipt]=useState<Record<string,unknown>|null>(null),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const [unconfirmedId,setUnconfirmedId]=useState<string|null>(null);
 const [lane,setLane]=useState<ModelLane>("fast");
 const [budgetNeedsPreview,setBudgetNeedsPreview]=useState(false);
 const [asynchronous,setAsynchronous]=useState(research);
 const [cloudProfile,setCloudProfile]=useState<ResolvedModel|null>(null);
 const [cloudUpload,setCloudUpload]=useState(false),[cloudCost,setCloudCost]=useState(false);
 const frozen=useRef<MaterialQuestionRequestDto|null>(null),epoch=useRef(0),active=useRef<string|null>(null),admitted=useRef<string|null>(null),cancelRequest=useRef<string|null>(null);
 const [issue,setIssue]=useState<{origin:unknown;label:string}|null>(null);
 const [invalidRange,setInvalidRange]=useState(false);
 const [restoreChoice,setRestoreChoice]=useState<SavedQuestion|null>(null);
 const [history,setHistory]=useState<MaterialHistory|null>(null);
 const contextKey=JSON.stringify([material,documentSource,modelPurpose]);
 const checkEpoch=useRef(0);
 const selectionDetails=useRef<HTMLDetailsElement>(null);
 const companionDraft=useRef<string|null>(null);
 const [readback,setReadback]=useState<MaterialReadback>("idle");
 const [companionConcealed,setCompanionConcealed]=useState(false);
 useLayoutEffect(()=>{
  setReadback("idle");setCompanionConcealed(false);
  const autoDraft=companionDraft.current;
  companionDraft.current=null;
  if(autoDraft) setQuestion(value=>value===autoDraft?"":value);
  return ()=>{checkEpoch.current++;};
 },[contextKey,text,range.start,range.end,invalidRange]);
 useEffect(()=>{epoch.current++;setRestoreChoice(null);setHistory(null);admitted.current=null;frozen.current=null;setIssue(null);setInvalidRange(false);setPlan(null);setReceipt(null);setRange({start:0,end:0});setUnconfirmedId(null);setMessage("");setBusy(false);setBudgetNeedsPreview(false);setCloudProfile(null);setCloudUpload(false);setCloudCost(false);return()=>{epoch.current++;active.current=null;};},[contextKey,text]);
 function invalidate(resetCloud=true){setRestoreChoice(null);setHistory(null);admitted.current=null;frozen.current=null;setIssue(null);setMessage("");setPlan(null);setReceipt(null);setBudgetNeedsPreview(false);if(resetCloud){setCloudProfile(null);setCloudUpload(false);setCloudCost(false);}}
 function select(area:HTMLTextAreaElement){
  if(busy||unconfirmedId||active.current||companionConcealed)return;invalidate();setInvalidRange(false);
  if(area.selectionStart===area.selectionEnd){setRange({start:0,end:0});return;}
  try{setRange(textareaOriginalRange(text,area.selectionStart,area.selectionEnd));}
  catch{setRange({start:0,end:0});setInvalidRange(true);}
 }
 async function selectedRange(){
  return {start_utf16:range.start,end_utf16:range.end,quote_sha256:await hash(text.slice(range.start,range.end))};
 }
 // This read is independent of model resolution, consent and any frozen question.
 async function checkMaterial(){
  if(invalidRange)return;
  const check=++checkEpoch.current;
  if(readback==="reading"||typeof readback==="object"){setReadback("idle");setCompanionConcealed(false);return;}
  setReadback("reading");
  try{
   const body:MaterialContextRequestDto={material,selection:selected?await selectedRange():null};
   if(check!==checkEpoch.current)return;
   const value=await coreCommand<unknown>("material_context_prepare",{body});
   if(check!==checkEpoch.current)return;
   const verified=await checkedMaterialText(value,body,text,documentSource);
   if(check===checkEpoch.current)setReadback({text:verified});
  }catch{if(check===checkEpoch.current)setReadback("error");}
 }
 async function prepare(){if(unconfirmedId||invalidRange||busy)return;const e=epoch.current;
  invalidate(false);setBusy(true);try{
  const body:MaterialQuestionRequestDto={request_id:crypto.randomUUID(),material,selection:selected?await selectedRange():null,question,purpose,model:null,max_tokens:2048,timeout_s:120,preview:true,confirmed_plan_sha256:null,cloud_upload_confirmed:false,cloud_unknown_cost_confirmed:false};
  if(research)body.model_purpose="research";
  if(asynchronous||research)body.execution_mode="async";
  const resolved=await resolveProductModel(modelPurpose,lane);if(e!==epoch.current)return;
  if(research&&!resolved)throw new ModelBindingRequiredError("科研模型未配置，请在设置 → 模型与连接中绑定科研模型或兼容主模型。");
  if(materialNeedsAsync(resolved)){body.execution_mode="async";setAsynchronous(true);}
  if(resolved&&configuredDestination(resolved)!=="local"){
   body.execution_mode="async";setAsynchronous(true);
   if(JSON.stringify(cloudProfile)!==JSON.stringify(resolved)){setCloudProfile(resolved);setCloudUpload(false);setCloudCost(false);setMessage(configuredDestination(resolved)==="cloud"?"请核对云端目的地和材料，并确认上传与未知费用后重新预览。":"请核对自建服务目的地与材料，确认上传后重新预览。");return;}
   if(!materialConsented(resolved,cloudUpload,cloudCost)){setMessage(configuredDestination(resolved)==="cloud"?"请先确认材料上传和未知费用。":"请先确认材料上传至自建服务。");return;}
   body.cloud_upload_confirmed=true;body.cloud_unknown_cost_confirmed=configuredDestination(resolved)==="cloud"&&cloudCost;
  }else{setCloudProfile(null);setCloudUpload(false);setCloudCost(false);}
  if(resolved){body.model_configuration=resolved;body.model=resolved.profile.model;body.max_tokens=resolved.profile.max_tokens;body.timeout_s=resolved.profile.timeout_s;}
  const result=await coreCommand<Record<string,unknown>>("material_question",{body});if(e!==epoch.current)return;
  const preview=assertMaterialQuestionDto<MaterialQuestionPreviewDto>("MaterialQuestionPreviewDto",result);
  if(await boundMaterialPlan(preview.plan,body,text,documentSource)!==preview.plan_sha256)throw Error("preview digest");
  if(e!==epoch.current)return;
  frozen.current={...body,preview:false,confirmed_plan_sha256:preview.plan_sha256};setPlan(result);setBudgetNeedsPreview(false);setReceipt(null);setMessage("核对问题、范围、用途和模型目的地后确认提问。");
 }catch(error){if(e===epoch.current){setIssue({origin:error,label:"材料提问准备失败"});setMessage(error instanceof ModelBindingRequiredError?error.message:"材料准备失败：请核对已保存版本、提取结果与模型配置。");}}finally{if(e===epoch.current)setBusy(false);}}
 async function receive(value:Record<string,unknown>,body:MaterialQuestionRequestDto,e:number,source:"submit"|"poll"|"manual"|"history"){
  const checked=await boundMaterialStatus(value,body);
  if(e!==epoch.current||frozen.current!==body)return;
  if("outcome" in checked){
   const history=source==="history",manual=source==="manual";
   const success=history?"原请求历史回执已读回；没有再次推理。":manual?"原请求状态已读回，没有再次推理。":"回答已记录，仍是待判断的模型候选。";
   const failure=history?"原请求执行失败，历史回执已读回；没有再次推理。":manual?"原请求执行失败，状态已读回，没有再次推理。":"提问失败，原请求和材料保留。";
   setIssue(null);setReceipt(checked);setUnconfirmedId(null);
   if (!history && !research) reportGuideReceipt({ kind:"ask", status:checked.outcome==="succeeded" ? "answered"
     : checked.reason_code==="material_question_cancelled" ? "cancelled" : "failed" });
   setMessage(checked.outcome==="succeeded"?success:
     checked.reason_code==="material_question_cancelled"?"材料提问已取消，提供者是否停止尚未确认。":
     checked.reason_code==="material_destination_unverified"?"未能核对实际回答的模型或地址，未发布答案。原请求和材料保留。":
     materialModelFailureMessage(checked.reason_code,checked.diagnostics)??failure);
   return;
  }
  const state=checked.execution_state;
  if(source==="submit"||(state==="RUNNING"&&body.execution_mode!=="async")||
    (state==="NOT_EXECUTED"&&(source==="poll"||admitted.current===body.request_id)))throw Error("contradictory material status");
  setReceipt(checked);
  if(state==="NOT_EXECUTED"){
   setUnconfirmedId(null);setMessage("已确认原请求尚未执行，可以确认原计划。");
  }else if(state==="RUNNING"){
   admitted.current=body.request_id;
   setMessage("正在处理原材料请求；关闭页面只停止等待，不会自动取消。");
   return true;
  }else setMessage(source==="history"?"执行结果尚未确认，请继续查询原请求。":source==="poll"?"执行状态未确认，保留原请求；可显式查询，没有自动重试。":"原请求结果仍未确认，请继续查询。");
 }
 async function poll(body:MaterialQuestionRequestDto,e:number){
  const deadline=Date.now()+body.timeout_s*1000+5000;
  while(e===epoch.current&&active.current===body.request_id&&Date.now()<deadline){
   const value=await coreCommand<Record<string,unknown>>("material_question_status",{body:{request_id:body.request_id}});
   if(e!==epoch.current||active.current!==body.request_id)return;
   if(!await receive(value,body,e,"poll"))return;
   await new Promise(resolve=>setTimeout(resolve,300));
  }
  if(e===epoch.current&&active.current===body.request_id)setMessage("等待终态的时限已到；原请求保留，请显式查询，没有自动重试。");
 }
 async function execute(){const body=frozen.current;if(!body||busy||active.current||finished||invalidRange||unconfirmedId||budgetNeedsPreview||!materialConsented(body.model_configuration,body.cloud_upload_confirmed,body.cloud_unknown_cost_confirmed))return;const e=epoch.current;active.current=body.request_id;setRestoreChoice(null);setIssue(null);setUnconfirmedId(body.request_id);setBusy(true);try{
  const result=await coreCommand<Record<string,unknown>>(body.execution_mode==="async"?"material_question_submit":"material_question",{body});if(e!==epoch.current)return;
  if(result.schema==="archeaxis.material-answer/v1"){await receive(result,body,e,"submit");return;}
  if(body.execution_mode!=="async")throw new Error("receipt");
  assertMaterialQuestionDto("MaterialQuestionAdmissionDto",result);
  if(result.request_id!==body.request_id||result.plan_sha256!==body.confirmed_plan_sha256||result.task_id!=="material_answer_"+await hash(body.request_id)||result.restore_epoch!==(plan?.plan as Record<string,unknown>|undefined)?.restore_epoch||result.workspace_id!==(plan?.plan as Record<string,unknown>|undefined)?.workspace_id)throw new Error("admission identity");
  if(e!==epoch.current)return;
  admitted.current=body.request_id;setReceipt(result);setMessage("材料请求已受理；尚未取得最终回答。");await poll(body,e);
 }catch(error){if(e===epoch.current){setIssue({origin:error,label:"提问结果未确认"});setMessage(body.execution_mode!=="async"?"材料请求状态未确认，请查询原请求。":"结果未确认；请查询原请求状态，不另发新请求。");}}finally{if(active.current===body.request_id)active.current=null;if(e===epoch.current)setBusy(false);}}

 async function cancel(){const request_id=active.current;if(!request_id||cancelRequest.current===request_id)return;const e=epoch.current;cancelRequest.current=request_id;
  try{const result=await coreCommand<Record<string,unknown>>("material_question_cancel",{body:{request_id}});if(result.request_id!==request_id||typeof result.cancel_requested!=="boolean")throw new Error("cancel identity");if(e===epoch.current&&active.current===request_id)setMessage(result.cancel_requested?"取消已请求，等待实际回执；提供者停止状态未确认。":"该请求已不接受取消，请查询原请求终态。");}
  catch(error){if(e===epoch.current&&active.current===request_id){setIssue({origin:error,label:"取消未确认"});setMessage("取消未确认；原请求仍保留，可重试取消或等待实际回执。");}}
  finally{if(cancelRequest.current===request_id)cancelRequest.current=null;}}
 // Pick only locally verified plans for this exact saved material version and block.
 // DeepTutor's reading sessions inspired visible history; this uses AAOS's existing
 // bounded Core journal instead of importing a conversation store or new model calls.
 async function activateSaved(chosen:SavedQuestion,e:number,confirmReplacement=false){
   if(e!==epoch.current)return;
   if(!confirmReplacement && !finished && (question!=="" || purpose!==defaultPurpose || selected || invalidRange || plan || lane!=="fast" || asynchronous!==research || cloudProfile)){
     setRestoreChoice(chosen);return;
   }
   await restoreSaved(chosen,e);
 }
 async function recover(chosen?:SavedQuestion,confirmReplacement=false,showHistory=false){if(unconfirmedId||busy)return;setIssue(null);setRestoreChoice(null);setHistory(null);const e=epoch.current;setBusy(true);try{
   if(chosen){await activateSaved(chosen,e,confirmReplacement);return;}
   const value=await coreCommand<unknown>("material_question_status",{body:{request_id:null}});if(e!==epoch.current)return;
   const journal=assertMaterialQuestionDto<MaterialQuestionJournalDto>("MaterialQuestionJournalDto",value);
   if(new Set(journal.plans.map(p=>p.request.request_id)).size!==journal.plans.length)throw Error("duplicate journal request");
   const saved=journal.plans.filter(p=>sameValue(p.request.material,material)&&(p.request.model_purpose??"material")===modelPurpose);
   if(!saved.length){setMessage(research?"最近 16 个材料请求中没有本版科研分析记录；未创建新推理。":"最近 16 个材料请求中没有当前版本；未创建新推理。");return;}
   if(!showHistory){
     // The existing latest request action remains deterministic, including
     // cancelled/failed requests. A corrupt latest row never silently falls
     // back to an older success; users can explicitly inspect the history.
     const plan=saved[0], digest=await boundMaterialPlan(plan,plan.request,text,documentSource);
     if(e!==epoch.current)return;
     await activateSaved({plan,digest},e);return;
   }
   const verified:SavedQuestion[]=[];
   let unverified=0;
   for(const plan of saved){
     try{const digest=await boundMaterialPlan(plan,plan.request,text,documentSource);if(e!==epoch.current)return;verified.push({plan,digest});}
     catch{if(e!==epoch.current)return;unverified++;}
   }
   if(!verified.length)throw Error("no verified material history");
   // Multiple rows are not one conversation. Never query or replay any of them
   // until the user picks a verified original request, nor silently skip a bad row.
   setMessage("");setHistory({verified,unverified});
 }catch(error){if(e===epoch.current){setIssue({origin:error,label:"提问历史未确认"});setMessage("材料请求历史未确认，当前输入保留。");}}finally{if(e===epoch.current)setBusy(false);}}
 async function restoreSaved({plan:saved,digest}:SavedQuestion,e:number){
   const {request:body}=saved,selection=body.selection;
   ++checkEpoch.current;setReadback("idle");setCompanionConcealed(false);
   const recovered={...body,preview:false,confirmed_plan_sha256:digest};
   setInvalidRange(false);frozen.current=recovered;setUnconfirmedId(body.request_id);setReceipt(null);setPlan({schema:"archeaxis.material-question-preview/v1",plan:saved,plan_sha256:digest});setQuestion(body.question);setPurpose(body.purpose);setLane(body.model_configuration?.lane??"fast");setAsynchronous(body.execution_mode==="async");setCloudProfile(body.model_configuration&&configuredDestination(body.model_configuration)!=="local"?body.model_configuration:null);setCloudUpload(body.cloud_upload_confirmed===true);setCloudCost(body.cloud_unknown_cost_confirmed===true);setRange(selection?{start:selection.start_utf16,end:selection.end_utf16}:{start:0,end:0});
   setBudgetNeedsPreview(false);
   await queryOriginal(recovered,e,"history");
 }
 async function queryOriginal(body:MaterialQuestionRequestDto,e:number,source:"history"|"manual"){
  const value=await coreCommand<Record<string,unknown>>("material_question_status",{body:{request_id:body.request_id}});
  if(e!==epoch.current||!await receive(value,body,e,source)||e!==epoch.current||frozen.current!==body)return;
  active.current=body.request_id;
  try{await poll(body,e);}finally{if(active.current===body.request_id)active.current=null;}
 }
 async function readUnconfirmed(){
  const body=frozen.current;
  if(!body||body.request_id!==unconfirmedId||busy)return;
  setIssue(null);const e=epoch.current;setBusy(true);
  try{await queryOriginal(body,e,"manual");}
  catch(error){if(e===epoch.current){setIssue({origin:error,label:"原请求状态未确认"});setMessage("原请求状态未确认，冻结请求保留。");}}
  finally{if(e===epoch.current)setBusy(false);}
 }
 const answer=receipt?.answer as Record<string,unknown>|undefined;
 const selected = range.end > range.start;
 const finished=receipt?.schema==="archeaxis.material-answer/v1" && (receipt.outcome==="succeeded"||receipt.outcome==="failed");
 return <section aria-label={research?"固定版本科研分析":"固定版本材料问答"} className="material-question">
  <h4>{research?"科研分析":"材料问答"}</h4>
  {research&&<p>使用设置中的科研模型分析当前固定证据，回答仅供判断，不自动写入研究或知识库。</p>}
  <details ref={selectionDetails} className="material-question-range" hidden={companionConcealed} aria-hidden={companionConcealed||undefined}>
   <summary>选择问答片段</summary>
   <label>材料问答选区<textarea readOnly value={text.replace(/\r\n?/g,"\n")} disabled={busy||!!unconfirmedId||companionConcealed} onKeyDown={selectReadOnlyText} onSelect={e=>select(e.currentTarget)}/></label>
  </details>
  <div className="material-readback">
   <button type="button" className={readback==="idle"||readback==="error"?"tide-primary":undefined} disabled={invalidRange} aria-expanded={typeof readback==="object"} onClick={()=>void checkMaterial()}>
    {readback==="reading"?"停止等待":typeof readback==="object"?"收起本次材料":"核对本次材料"}
   </button>
   <small>仅在本机读取，不调用模型，不授权外发。</small>
   {readback==="reading"?<p role="status">正在读取本次材料…</p>:null}
   {readback==="error"?<p role="alert">未能核对本次材料。请检查已保存版本或重新选择较短的片段。</p>:null}
   {typeof readback==="object"?<>
    <p role="status">{material.kind==="document"?"已保存文档第 "+material.version+" 版":"固定提取结果"} · {selected?"仅所选片段":material.kind==="document"&&material.block_id?"指定内容块":"全文"}</p>
    {selected ? <MaterialCompanion quote={readback.text}
      start={text.slice(0,range.start).split(/\r\n?|\n/).length}
      end={text.slice(0,range.end).split(/\r\n?|\n/).length}
      onConceal={() => { if (selectionDetails.current) selectionDetails.current.open=false;setCompanionConcealed(true); }}
      onReveal={() => setCompanionConcealed(false)}
      source={materialTitle || (material.kind === "document" ? "已保存文档" : "固定提取结果")}
      allowDraft={!busy && !unconfirmedId && !plan && !receipt && !question && !restoreChoice && !invalidRange}
      onDraft={draft => { invalidate(); companionDraft.current=draft; setQuestion(draft); }} /> :
      <pre tabIndex={0} aria-label="本次材料正文">{readback.text}</pre>}
   </>:null}
  </div>
  <label>材料模型通道<select disabled={busy||!!unconfirmedId} value={lane} onChange={e=>{invalidate();setLane(e.target.value as ModelLane);}}>
    <option value="fast">快速</option><option value="deep">深度</option>
  </select></label>
  <label className="material-check"><input type="checkbox" aria-label="离开此页后继续提问" checked={research||asynchronous} disabled={research||busy||!!unconfirmedId||!!cloudProfile}
    onChange={e=>{invalidate();setAsynchronous(e.target.checked);}}/>离开此页后继续提问（需保持程序运行）</label>
  <label>材料问题<input value={question} disabled={busy||!!unconfirmedId} onChange={e=>{invalidate();companionDraft.current=null;setQuestion(e.target.value);}}/></label>
  <label>提问用途<input value={purpose} disabled={busy||!!unconfirmedId} onChange={e=>{invalidate();setPurpose(e.target.value);}}/></label>
  {cloudProfile?<section aria-label={configuredDestination(cloudProfile)==="cloud"?"云端材料发送确认":"自建服务材料发送确认"}>
    <p>目的地：{cloudProfile.profile.endpoint}（{configuredDestination(cloudProfile)==="cloud"?"PUBLIC_HTTPS":"PRIVATE_NETWORK"}）</p>
    {configuredDestination(cloudProfile)==="self_hosted"&&cloudProfile.profile.endpoint.startsWith("http://")&&<p role="alert">此自建服务使用未加密 HTTP，请确认网络可信。</p>}
    <p>材料：{materialTitle||"当前已保存材料"}，{selected?"仅所选片段":"当前固定版本全文"}；同时发送问题与用途。</p>
    {configuredDestination(cloudProfile)==="cloud"&&<p>费用未知（unknown cost），暂无估算。</p>}
    <label className="material-check"><input type="checkbox" checked={cloudUpload} disabled={busy||!!unconfirmedId} onChange={e=>{invalidate(false);setCloudUpload(e.target.checked);}}/>我确认向上述{configuredDestination(cloudProfile)==="cloud"?"云端目的地":"自建服务"}上传本次材料与问题</label>
    {configuredDestination(cloudProfile)==="cloud"&&<label className="material-check"><input type="checkbox" checked={cloudCost} disabled={busy||!!unconfirmedId} onChange={e=>{invalidate(false);setCloudCost(e.target.checked);}}/>我确认费用未知并继续本次请求</label>}
  </section>:null}
  {invalidRange?<p role="alert">选区截断了字符，请重新选择完整的文字。</p>:
    !cloudProfile && !plan?<p className="material-scope">{selected?"提问范围 · 仅所选片段":"提问范围 · 固定版本全文"}</p>:null}
  {selected&&!companionConcealed&&<details><summary>查看所选片段</summary><p>已选文本：{text.slice(range.start,range.end)}</p></details>}
  {restoreChoice&&<div role="group" aria-label="选择要恢复的提问">
    <p>上次提问为「{restoreChoice.plan.request.question}」（{restoreChoice.plan.request.selection?"选区":"全文"}）。切换将替换当前问题、用途和选区。</p>
    <button type="button" onClick={()=>setRestoreChoice(null)}>保留当前输入</button>
    <button type="button" onClick={()=>void recover(restoreChoice,true)}>切换到这条记录</button>
  </div>}
  <div className="material-controls">
    <button disabled={busy||!!unconfirmedId||invalidRange||!question.trim()||!purpose.trim()} onClick={()=>void prepare()}>预览材料提问</button>
    <div className="material-history-actions" role="group" aria-label="恢复材料提问记录">
      <button disabled={busy||!!unconfirmedId} onClick={()=>void recover()}>恢复本版材料的上次提问</button>
      <button disabled={busy||!!unconfirmedId} onClick={()=>void recover(undefined,false,true)}>查看本版提问记录</button>
    </div>
    <AaosDialog material="floating" title="本版材料提问记录" description="仅显示 Core 最近 16 个材料请求中已核对当前版本的记录，按最近请求在前排列；选择后只读取原请求状态，不重新发送。" open={history!==null} onOpenChange={open=>{if(!open)setHistory(null);}} contentClassName="material-history-dialog">
      {history&&<>
        {history.unverified>0&&<p role="status">有 {history.unverified} 条当前版本记录未能核对，未提供恢复入口。</p>}
        <ol className="material-history-list">
          {history.verified.map((entry,index)=>{const r=entry.plan.request;const selection=r.selection;
            const first=selection?text.slice(0,selection.start_utf16).split(/\r\n?|\n/).length:0;
            const last=selection?text.slice(0,selection.end_utf16).split(/\r\n?|\n/).length:0;
            const short=truncateAtCodePointBoundary(r.question,160);
            return <li key={r.request_id}>
              <p>{short}{short.length<r.question.length?"…":""}</p>
              <small>{selection?`所选片段 · 第 ${first}–${last} 行`:"当前固定版本全文"} · {r.purpose}</small>
              <button type="button" onClick={()=>void recover(entry)} aria-label={`恢复第 ${index+1} 条原请求`}>恢复原请求</button>
            </li>;
          })}
        </ol>
        <button type="button" onClick={()=>setHistory(null)}>关闭提问记录</button>
      </>}
    </AaosDialog>
    {plan && <>
      {frozen.current && <FrozenRequestSummary historical={finished} request={frozen.current}
        materialPresentation={materialTitle?{identity:material,title:materialTitle}:undefined}
        destinationCandidates={(plan.plan as {destination_candidates?:string[]}|undefined)?.destination_candidates}/>}
      <RawReceiptButton label="提问材料与目的地计划" payload={{schema:plan.schema,plan_sha256:plan.plan_sha256,request_id:frozen.current?.request_id}} category="runtime"/>
      {(!finished||receipt.outcome==="failed") && <button disabled={busy||!!unconfirmedId||finished||budgetNeedsPreview||!!cloudProfile&&!materialConsented(cloudProfile,cloudUpload,cloudCost)}
        onClick={()=>void execute()}>确认发送本次提问</button>}
    </>}
    {busy&&active.current?<button onClick={()=>void cancel()}>取消材料提问</button>:null}
    {finished&&receipt.outcome==="failed"&&receipt.reason_code!=="material_question_cancelled"&&<p>这次没有得到回答。原问题和材料仍在。请先在模型设置中检查所选服务，重新预览后才能发起新提问。</p>}
  {unconfirmedId&&!busy&&<p>只查询上次提问的结果，不会再次发送材料。</p>}
  {unconfirmedId&&!busy?<button disabled={busy} onClick={()=>void readUnconfirmed()}>查询未确认材料请求</button>:null}
  </div>
  {finished&&receipt.outcome==="succeeded"&&typeof answer?.answer==="string"?<p style={{whiteSpace:"pre-wrap"}}>{answer.answer}</p>:null}
  {message?<p role="status">{message}</p>:null}
  {research&&onOpenModelSettings&&<button type="button" disabled={busy||!!unconfirmedId} onClick={onOpenModelSettings}>前往科研模型设置</button>}
  {issue?<RawReceiptButton label={issue.label} failure={issue.origin} payload={{request_id:frozen.current?.request_id,stage:issue.label}}/>
    :receipt?<RawReceiptButton label="来源与实际模型回执" payload={{schema:receipt.schema,request_id:receipt.request_id,
      task_id:receipt.task_id,outcome:receipt.outcome,execution_state:receipt.execution_state,reason_code:receipt.reason_code,
      model:answer?.model??receipt.model,plan_sha256:receipt.plan_sha256,answer_sha256:receipt.answer_sha256,
      diagnostics:receipt.diagnostics,material}}/>:null}
  {receipt?.outcome==="failed"&&receipt.reason_code==="material_no_final_answer"?<div className="material-settings-guidance"><p>需要调整输出预算时，请在设置的模型与连接中修改已绑定的模型。原请求只读保留；修改后重新预览才会产生新请求。</p>{onOpenModelSettings&&<button type="button" disabled={busy||!!unconfirmedId} onClick={()=>{setBudgetNeedsPreview(true);onOpenModelSettings();}}>前往模型与连接</button>}</div>:null}</section>;
}

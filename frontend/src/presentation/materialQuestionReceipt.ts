import {assertMaterialQuestionDto} from "../api/generated/material-question";
import type {MaterialAnswerDto,MaterialQuestionPendingDto,MaterialQuestionPlanDto,MaterialQuestionRequestDto} from "../api/generated/material-question";
import {readMachineFailureDiagnostics} from "../api/machineFailure";
import {sameValue,sha256} from "./exchangeProof";

export const materialDigest=(text:string)=>sha256(new TextEncoder().encode(text));

// Rust consumes the preview fields and omits false opt-ins and absent profiles.
function comparable(body:MaterialQuestionRequestDto) {
  return {...body,model_configuration:body.model_configuration??null,
    cloud_upload_confirmed:body.cloud_upload_confirmed??false,
    cloud_unknown_cost_confirmed:body.cloud_unknown_cost_confirmed??false};
}

export type DocumentSource = {source_id:string|null;source_revision:string|null};

export async function boundMaterialPlan(plan:MaterialQuestionPlanDto,body:MaterialQuestionRequestDto,text:string,documentSource?:DocumentSource) {
  const {material,selection,model_configuration:config}=body;
  const {context,request}=plan;
  const expected={...body,preview:false,confirmed_plan_sha256:null};
  if(!sameValue(comparable(request),comparable(expected))||
    !sameValue(context.material,material)||!sameValue(context.selection,selection))
    throw Error("material plan identity");
  const origin=material.kind==="transform"
    ?{source_id:material.source_id,source_revision:material.raw_sha256,job_id:material.job_id,transform_id:material.transform_id}
    :documentSource;
  if(origin && !sameValue(context.provenance,origin))throw Error("material provenance");
  const start=selection?.start_utf16??0,end=selection?.end_utf16??text.length;
  const split=(n:number)=>/[\uD800-\uDBFF]/.test(text.charAt(n-1))&&/[\uDC00-\uDFFF]/.test(text.charAt(n));
  if(start>=end||end>text.length||split(start)||split(end))throw Error("material selection");
  const quote=new TextEncoder().encode(text.slice(start,end));
  if(context.bytes!==quote.length||context.context_sha256!==await sha256(quote)||
    (selection&&selection.quote_sha256!==context.context_sha256))throw Error("material quote");
  if(material.kind==="transform" && material.transform_sha256!==(selection?await materialDigest(text):context.context_sha256))
    throw Error("material transform text");
  const cloud=config?.profile.protocol==="openai-buffered";
  if((body.execution_mode==="async"&&!plan.workspace_id)||
    (config&&(config.purpose!=="material"||body.model!==config.profile.model||
      config.profile.endpoint!==plan.destination_candidates[0]||config.restore_epoch!==plan.restore_epoch||
      (body.execution_mode==="async"&&config.workspace_id!==plan.workspace_id)))||
    plan.destination!==(cloud?"PUBLIC_HTTPS":"LOCAL_LOOPBACK_ONLY")||
    plan.selection_policy!==(config?"frozen_material_purpose_profile":"existing_owned_local_worker_probe")||
    plan.network_scope!==(cloud?"single_confirmed_material_upload":config?"configured_numeric_loopback_endpoint":"fixed_owned_local_worker")||
    (cloud?(!body.cloud_upload_confirmed||!body.cloud_unknown_cost_confirmed||body.execution_mode!=="async"||
      plan.cost_status!=="UNKNOWN_EXPLICITLY_ACCEPTED"||!config.profile.endpoint.startsWith("https://")):
      !/^http:\/\/(127\.0\.0\.1|\[::1\]):\d+(\/v1)?$/.test(plan.destination_candidates[0])))
    throw Error("material destination");
  return materialDigest(JSON.stringify(plan));
}

// Both live answers and explicit status reads must refer to the exact confirmed plan.
// A journal lookup with no plan is insufficient to declare a request safe to repeat.
export async function boundMaterialStatus(value:Record<string,unknown>,body:MaterialQuestionRequestDto) {
  if(value.request_id!==body.request_id||!body.confirmed_plan_sha256)throw Error("material request identity");
  if(value.schema!=="archeaxis.material-answer/v1"){
    const pending=assertMaterialQuestionDto<MaterialQuestionPendingDto>("MaterialQuestionPendingDto",value);
    if(!pending.plan||await materialDigest(JSON.stringify(pending.plan))!==body.confirmed_plan_sha256)
      throw Error("material pending identity");
    return pending;
  }
  const {diagnostics,...fields}=value;
  const safe=readMachineFailureDiagnostics(diagnostics);
  const result=assertMaterialQuestionDto<MaterialAnswerDto>("MaterialAnswerDto",safe?{...fields,diagnostics:safe}:fields);
  if(result.task_id!=="material_answer_"+await materialDigest(body.request_id)||
    result.plan_sha256!==body.confirmed_plan_sha256||await materialDigest(JSON.stringify(result.plan))!==result.plan_sha256)
    throw Error("material terminal identity");
  const {answer,answer_sha256,reason_code}=result;
  const profile=body.model_configuration?.profile;
  if(result.outcome==="succeeded"){
    if(reason_code!==null||!answer?.answer.trim()||!answer.model.trim()||
      answer_sha256!==await materialDigest(answer.answer)||
      ((profile||answer.endpoint!==undefined)&&answer.endpoint!==result.plan.destination_candidates[0])||
      (profile&&(profile.model!==answer.model||profile.protocol!==answer.protocol)))
      throw Error("material answer identity");
  }else if(answer!==null||answer_sha256!==null||!reason_code?.trim()){
    throw Error("material failure identity");
  }
  return result;
}

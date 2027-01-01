import {configuredDestination,materialNeedsAsync,materialConsented} from "../runtime/modelBinding";
import {assertMaterialQuestionDto} from "../api/generated/material-question";
import type {MaterialAnswerDto,MaterialContextProofDto,MaterialContextRequestDto,MaterialContextResultDto,MaterialQuestionPendingDto,MaterialQuestionPlanDto,MaterialQuestionRequestDto} from "../api/generated/material-question";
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

// Local readback and the eventual question plan must describe exactly the same range.
async function boundContext(context:MaterialContextProofDto,{material,selection}:MaterialContextRequestDto,text:string,documentSource?:DocumentSource) {
  if(!sameValue(context.material,material)||!sameValue(context.selection,selection))
    throw Error("material context identity");
  const origin=material.kind==="transform"
    ?{source_id:material.source_id,source_revision:material.raw_sha256,job_id:material.job_id,transform_id:material.transform_id}
    :documentSource;
  if(origin && !sameValue(context.provenance,origin))throw Error("material provenance");
  const start=selection?.start_utf16??0,end=selection?.end_utf16??text.length;
  const split=(n:number)=>/[\uD800-\uDBFF]/.test(text.charAt(n-1))&&/[\uDC00-\uDFFF]/.test(text.charAt(n));
  if(start>=end||end>text.length||split(start)||split(end))throw Error("material selection");
  const expected=text.slice(start,end);
  const quote=new TextEncoder().encode(expected);
  if(context.bytes!==quote.length||context.context_sha256!==await sha256(quote)||
    (selection&&selection.quote_sha256!==context.context_sha256))throw Error("material quote");
  if(material.kind==="transform" && material.transform_sha256!==(selection?await materialDigest(text):context.context_sha256))
    throw Error("material transform text");
  return expected;
}

export async function checkedMaterialText(value:unknown,body:MaterialContextRequestDto,text:string,documentSource?:DocumentSource) {
  const result=assertMaterialQuestionDto<MaterialContextResultDto>("MaterialContextResultDto",value);
  const expected=await boundContext(result.proof,body,text,documentSource);
  if(!expected.trim()||result.text!==expected)throw Error("material readback text");
  return result.text;
}

export async function boundMaterialPlan(plan:MaterialQuestionPlanDto,body:MaterialQuestionRequestDto,text:string,documentSource?:DocumentSource) {
  const config=body.model_configuration;
  const purpose=body.model_purpose??"material";
  const expected={...body,preview:false,confirmed_plan_sha256:null};
  if(!sameValue(comparable(plan.request),comparable(expected)))throw Error("material plan identity");
  await boundContext(plan.context,body,text,documentSource);
  const destination=configuredDestination(config),cloud=destination==="cloud",external=destination!=="local";
  const endpoint=plan.destination_candidates[0];
  const expectedScope=cloud?"single_confirmed_material_upload":destination==="self_hosted"?(endpoint.startsWith("http://")?"single_confirmed_unencrypted_private_upload":"single_confirmed_private_upload"):config?"configured_numeric_loopback_endpoint":"fixed_owned_local_worker";
  if((body.execution_mode==="async"&&!plan.workspace_id)||
    (purpose==="research"&&!config)||
    (config&&(config.purpose!==purpose||body.model!==config.profile.model||
      config.profile.endpoint!==endpoint||config.restore_epoch!==plan.restore_epoch||
      (body.execution_mode==="async"&&config.workspace_id!==plan.workspace_id)))||
    plan.destination!==(cloud?"PUBLIC_HTTPS":external?"PRIVATE_NETWORK":"LOCAL_LOOPBACK_ONLY")||
    plan.selection_policy!==(config?(purpose==="research"?"frozen_research_purpose_profile":"frozen_material_purpose_profile"):"existing_owned_local_worker_probe")||
    plan.network_scope!==expectedScope||
    ((purpose==="research"||materialNeedsAsync(config))&&body.execution_mode!=="async")||
    !materialConsented(config,body.cloud_upload_confirmed,body.cloud_unknown_cost_confirmed)||
    (cloud?(plan.cost_status!=="UNKNOWN_EXPLICITLY_ACCEPTED"||!endpoint.startsWith("https://")):
     external?!/^https?:\/\/(?:[0-9]+(?:\.[0-9]+){3}|\[[0-9a-fA-F:]+\]):\d+(?:\/[A-Za-z0-9_-]+)*$/.test(endpoint):
     !/^http:\/\/(127\.0\.0\.1|\[::1\]):\d+(?:\/[A-Za-z0-9_-]+)*$/.test(endpoint)))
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

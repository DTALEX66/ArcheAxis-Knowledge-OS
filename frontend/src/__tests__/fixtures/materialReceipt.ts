import {createHash} from "node:crypto";
import type {MaterialQuestionPreviewDto,MaterialQuestionRequestDto} from "../../api/generated/material-question";

// Synthetic Rust-shaped values. Compute digests independently of the UI verifier.
const digest=(value:string)=>createHash("sha256").update(value,"utf8").digest("hex");
export function materialPreviewFixture(body:MaterialQuestionRequestDto,text:string):MaterialQuestionPreviewDto{
 const request=structuredClone({...body,preview:false,confirmed_plan_sha256:null});
 if(!request.cloud_upload_confirmed)delete request.cloud_upload_confirmed;
 if(!request.cloud_unknown_cost_confirmed)delete request.cloud_unknown_cost_confirmed;
 if(!request.model_configuration)delete request.model_configuration;
 const {material,selection,model_configuration:config}=request;
 const destination=config?.provider?.destination??(config?.profile.protocol==="openai-buffered"?"cloud":"local");
 const cloud=destination==="cloud",privateNetwork=destination==="self_hosted";
 const quote=selection?text.slice(selection.start_utf16,selection.end_utf16):text;
 const provenance=material.kind==="transform"?
  {source_id:material.source_id,source_revision:material.raw_sha256,job_id:material.job_id,transform_id:material.transform_id}:
  {source_id:null,source_revision:null};
 const plan:MaterialQuestionPreviewDto["plan"]={
  schema:"archeaxis.material-question-plan/v1",request,
  context:{material,selection,provenance,context_sha256:digest(quote),bytes:new TextEncoder().encode(quote).length,authority:"unverified_material"},
  destination:cloud?"PUBLIC_HTTPS":privateNetwork?"PRIVATE_NETWORK":"LOCAL_LOOPBACK_ONLY",
  destination_candidates:[config?.profile.endpoint??"http://127.0.0.1:1234/v1"],
  selection_policy:config?(request.model_purpose==="research"?"frozen_research_purpose_profile":"frozen_material_purpose_profile"):"existing_owned_local_worker_probe",
  network_scope:cloud?"single_confirmed_material_upload":privateNetwork?(config?.profile.endpoint.startsWith("http://")?"single_confirmed_unencrypted_private_upload":"single_confirmed_private_upload"):config?"configured_numeric_loopback_endpoint":"fixed_owned_local_worker",
  restore_epoch:config?.restore_epoch??"initial",usage:null,cost:null,
  ...(request.execution_mode==="async"?{workspace_id:config?.workspace_id??"a".repeat(32)}:{}),
  ...(cloud?{cost_status:"UNKNOWN_EXPLICITLY_ACCEPTED" as const}:{}),
 };
 return {schema:"archeaxis.material-question-preview/v1",plan,plan_sha256:digest(JSON.stringify(plan))};
}

export function materialAnswerFixture(preview:MaterialQuestionPreviewDto,answer:string|null,reason:string|null=null,diagnostics?:unknown){
 const {plan,plan_sha256}=structuredClone(preview);
 const {request_id,model_configuration:config}=plan.request;
 return {schema:"archeaxis.material-answer/v1",request_id,task_id:"material_answer_"+digest(request_id),
  plan,plan_sha256,outcome:answer===null?"failed":"succeeded",reason_code:reason,
  answer:answer===null?null:{answer,model:config?.profile.model??"synthetic",endpoint:plan.destination_candidates[0],protocol:config?.profile.protocol??"openai"},
  answer_sha256:answer===null?null:digest(answer),authority:"candidate",grants_knowledge_acceptance:false,
  provider_stop_state:reason==="material_question_cancelled"?"UNKNOWN":"NOT_REQUESTED",
  ...(diagnostics?{diagnostics}:{})};
}

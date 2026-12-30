import {sameValue,sha256} from "../presentation/exchangeProof";
import {configuredDestination} from "../runtime/modelBinding";
import {coreCommand} from "./core";
import type {ConversationCatalogDto,ConversationCreateDto,ConversationEventDto,ConversationHistoryRequestDto,ConversationIdentityDto,ConversationPreviewDto,ConversationReceiptDto,ConversationRequestDto,ConversationSessionDto,ConversationStatusDto,ConversationCancelDto} from "./generated/conversation";
export const conversationConsumer="archeaxis" as const;
function object(v:unknown):Record<string,unknown>{if(!v||typeof v!=="object"||Array.isArray(v))throw new Error("conversation_object_required");return v as Record<string,unknown>;}
function session(v:unknown,id?:string):ConversationSessionDto{const r=object(v);if(r.schema!=="archeaxis.conversation-session/v1"||r.consumer!==conversationConsumer||r.delivery!=="BUFFERED"||typeof r.session_id!=="string"||(id&&r.session_id!==id)||!Array.isArray(r.events)||!Array.isArray(r.requests)||!Number.isSafeInteger(r.last_sequence))throw new Error("conversation_session_mismatch");let last=0;for(const value of r.events){const e=object(value);if(e.session_id!==r.session_id||typeof e.request_id!=="string"||!Number.isSafeInteger(e.sequence)||(e.sequence as number)<=last||!["accepted","completed","failed","cancelled"].includes(String(e.kind))||e.delivery!=="BUFFERED")throw new Error("conversation_event_identity_mismatch");last=e.sequence as number;}return r as ConversationSessionDto;}
export function mergeConversationEvents(prior:ConversationEventDto[],incoming:ConversationEventDto[],sessionId:string):ConversationEventDto[]{const bySequence=new Map(prior.map(e=>[e.sequence,e]));for(const event of incoming){if(event.session_id!==sessionId)throw new Error("late_cross_session_event");const old=bySequence.get(event.sequence);if(old&&JSON.stringify(old)!==JSON.stringify(event))throw new Error("conversation_sequence_conflict");bySequence.set(event.sequence,event);}return [...bySequence.values()].sort((a,b)=>a.sequence-b.sequence);}
function result(v:unknown,identity:ConversationIdentityDto):ConversationReceiptDto|ConversationStatusDto{const r=object(v);if(r.session_id!==identity.session_id||r.request_id!==identity.request_id||r.delivery!=="BUFFERED"||!["archeaxis.conversation-receipt/v1","archeaxis.conversation-status/v1"].includes(String(r.schema)))throw new Error("conversation_result_identity_mismatch");return r as ConversationReceiptDto|ConversationStatusDto;}
export const conversation={
 async create(body:ConversationCreateDto){return session(await coreCommand("conversation_session_create",{body}),body.session_id);},
 async history(body:ConversationHistoryRequestDto){const value=await coreCommand("conversation_history",{body});if(body.session_id)return session(value,body.session_id);const r=object(value);if(r.schema!=="archeaxis.conversation-catalog/v1"||!Array.isArray(r.sessions)||r.sessions.some(s=>object(s).consumer!==conversationConsumer))throw new Error("conversation_catalog_mismatch");return r as ConversationCatalogDto;},
 async preview(body:ConversationRequestDto){const r=object(await coreCommand("conversation_request",{body:{...body,preview:true,confirmed_plan_sha256:null}}));if(r.schema!=="archeaxis.conversation-preview/v1"||typeof r.plan_sha256!=="string"||object(object(r.plan).request).session_id!==body.session_id||object(object(r.plan).request).request_id!==body.request_id)throw new Error("conversation_preview_identity_mismatch");
  const preview=r as ConversationPreviewDto,plan=preview.plan,configuration=body.model_configuration;
  const destination=configuredDestination(configuration);
  if(destination!=="local"){
    if(preview.network_performed!==false||!configuration||plan.model_binding!=="frozen_conversation_provider"||plan.destination!==(destination==="cloud"?"PUBLIC_HTTPS":"PRIVATE_NETWORK")
      ||plan.workspace_id!==configuration.workspace_id||plan.restore_epoch!==configuration.restore_epoch
      ||!sameValue(plan.destination_candidates,[configuration.profile.endpoint])
      ||!sameValue(plan.request,{...body,preview:false,confirmed_plan_sha256:null})
      ||typeof preview.external_context!=="string"||!preview.external_context.trim()
      ||new TextEncoder().encode(preview.external_context).length>128000
      ||await sha256(new TextEncoder().encode(preview.external_context))!==plan.context_sha256
      ||await sha256(new TextEncoder().encode(JSON.stringify(plan)))!==preview.plan_sha256)
      throw Error("conversation_external_preview_identity_mismatch");
  }else if(plan.destination!=="LOCAL_LOOPBACK_ONLY"||preview.external_context!==undefined)throw Error("conversation_preview_identity_mismatch");
  return preview;},
 async execute(body:ConversationRequestDto){return result(await coreCommand("conversation_request",{body:{...body,preview:false}}),body);},
 async status(body:ConversationIdentityDto){return result(await coreCommand("conversation_status",{body:{session_id:body.session_id,request_id:body.request_id}}),body);},
 async cancel(body:ConversationIdentityDto){const r=object(await coreCommand("conversation_cancel",{body:{session_id:body.session_id,request_id:body.request_id}}));if(r.session_id!==body.session_id||r.request_id!==body.request_id||typeof r.cancel_requested!=="boolean")throw new Error("conversation_cancel_identity_mismatch");return r as ConversationCancelDto;},
};

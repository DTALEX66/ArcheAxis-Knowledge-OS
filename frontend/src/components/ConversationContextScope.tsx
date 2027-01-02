import {useState} from "react";
import {assertCoreDto, type CharacterContext} from "../api/generated/core-contract";
import type {ConversationPlanDto, ConversationPreviewDto} from "../api/generated/conversation";
import {sameValue} from "../presentation/exchangeProof";

/** Present only the frozen context returned by Core, not live preferences, inferred grants or a model capability. */
function recognisedPlan(preview:ConversationPreviewDto):boolean {
  const plan=preview.plan;
  return preview.network_performed===false && /^[a-f0-9]{64}$/.test(preview.plan_sha256)
    && plan?.schema==="archeaxis.conversation-plan/v1" && plan.consumer==="archeaxis" && plan.delivery==="BUFFERED"
    && typeof plan.restore_epoch==="string" && plan.restore_epoch.length>0
    && typeof plan.context_sha256==="string" && /^[a-f0-9]{64}$/.test(plan.context_sha256);
}
function frozenMemory(plan:ConversationPlanDto):CharacterContext|null {
  try {
    const memory=assertCoreDto<CharacterContext>("CharacterContext",plan.character_context);
    const model=plan.request.model_configuration;
    if(memory.restore_epoch!==plan.restore_epoch || (plan.workspace_id!==undefined && memory.workspace_id!==plan.workspace_id)
      || (model && (memory.workspace_id!==model.workspace_id || memory.restore_epoch!==model.restore_epoch))
      || memory.grants.length!==0 || memory.knowledge_admitted!==false
      || !Number.isSafeInteger(memory.revision)
      || new Set(memory.approved_memories.map(row=>row.id)).size!==memory.approved_memories.length
      || (!memory.enabled && (memory.preferences!=="" || memory.learning_goals!=="" || memory.approved_memories.length!==0))) return null;
    return memory;
  } catch {return null;}
}
function materialScope(plan:ConversationPlanDto) {
  const {request,material_proof:proof}=plan;
  if(request.purpose==="companion" && request.material===null && request.selection===null && proof===null) return "未附加固定材料";
  if(request.purpose==="material_learning" && request.material && proof?.authority==="unverified_material"
    && sameValue(proof.material,request.material) && sameValue(proof.selection,request.selection)
    && typeof proof.context_sha256==="string" && /^[a-f0-9]{64}$/.test(proof.context_sha256)
    && Number.isSafeInteger(proof.bytes) && proof.bytes>=0) return "固定材料 · 未采纳为知识";
  return "材料范围待核对";
}

/** Concise scope from the same frozen proof as the full explanation. Never infer a grant from the model or an unconfirmed plan. */
export function conversationScopeSummary(preview:ConversationPreviewDto):string {
  if (!recognisedPlan(preview)) return "本次权限范围待核对";
  const plan=preview.plan;
  const destination=plan.destination==="LOCAL_LOOPBACK_ONLY"?"本机服务":plan.destination==="PRIVATE_NETWORK"?"自建网络":plan.destination==="PUBLIC_HTTPS"?"公网服务":"目的地待核对";
  const consent=plan.destination==="LOCAL_LOOPBACK_ONLY"?"未授权外发":plan.destination==="PRIVATE_NETWORK"||plan.destination==="PUBLIC_HTTPS"?"本次外发待确认":"外发范围待核对";
  return `${destination} · ${materialScope(plan)} · ${consent}`;
}

/** Read-only, opt-in explanation of the exact preview. No additional Core read, grant or model request. */
export function ConversationContextScope({preview,inline=false}:{preview:ConversationPreviewDto;inline?:boolean}){
  const [expanded,setExpanded]=useState(false);
  const plan=preview.plan,recognised=recognisedPlan(preview);
  const memory=recognised?frozenMemory(plan):null;
  const material=recognised?materialScope(plan):"材料范围待核对";
  const memoryLabel=memory?(memory.enabled?`记忆 ${memory.approved_memories.length} 条`:"记忆已停用"):"记忆范围待核对";
  const policy=recognised && plan.request.purpose==="companion" && plan.answer_policy==="companion_general"?"一般陪伴 · 候选回答":
    recognised && plan.request.purpose==="material_learning" && plan.answer_policy==="grounded"?"材料学习 · 候选回答":"回答策略待核对";
  const explanation=<>

      <dl>
        <dt>材料</dt><dd>{material}</dd>
        <dt>会话历史</dt><dd>{recognised?"至多此前 8 次请求，仅作为上下文。":"历史范围待核对"}</dd>
        <dt>人物记忆</dt><dd>{memory?memory.enabled?`已启用 · 冻结档案 v${memory.revision}`:"已停用，不带入偏好或记忆":"记忆范围待核对"}</dd>
        <dt>AI 库授权</dt><dd>{recognised&&memory?"本次会话未消费 AI 库授权；人物记忆不是知识或操作权限。":"本次授权范围待核对，不能推定已授权知识。"}</dd>
        <dt>回答边界</dt><dd>{policy}</dd>
      </dl>
      {memory?.enabled && <>
        <p>偏好：{memory.preferences||"未填写"}</p>
        <p>学习目标：{memory.learning_goals||"未填写"}</p>
        {memory.approved_memories.length>0&&<ul aria-label="本次获准记忆">{memory.approved_memories.map(row=><li key={row.id}><p>{row.text}</p><small>来源：{row.provenance}</small></li>)}</ul>}
      </>}
      <small>仅展示本次冻结预览。更改档案后需重新预览，执行时由 Core 再次核对。</small>
    </>;
  if(inline)return <section className="frozen-request-summary" aria-label="会话冻结上下文"><h4>本次上下文 · {memoryLabel}</h4>{explanation}</section>;
  return <details className="frozen-request-summary" aria-label="会话冻结上下文" onToggle={event=>setExpanded(event.currentTarget.open)}>
    <summary>本次上下文 · {memoryLabel}</summary>{expanded&&explanation}
  </details>;
}

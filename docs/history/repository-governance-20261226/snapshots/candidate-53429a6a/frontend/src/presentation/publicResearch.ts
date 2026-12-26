import { useEffect, useMemo, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import { assertCoreDto, type PublicResearchRequest, type PublicResearchTarget, type PublicResearchReceiptDto, type PublicResearchJournalDto, type PublicResearchCancelDto, type PublicResearchSelectionDto, type PublicResearchHitDto } from "../api/generated/core-contract";
import { assertUiWorkingState, type UiWorkingStateRead } from "../api/generated/ui-working-state-contract";
import type { PublicResearchCommunitySite, PublicResearchFamily, PublicResearchSnapshot } from "../components/PublicResearchPanel";
import { captureEvidenceComparisons, evidenceHash, type ComparisonChoice, type EvidenceComparison } from "./publicEvidenceComparison";

import {assertPublicResearchP05Dto as checkP05, type EgressGrantIssued, type EgressGrantRevoked, type P05SearchRequest} from "../../../packages/contracts/generated/public-research-p05";

function refusalMessage(reason?:string,status?:number){
 if(reason==="public_query_egress_expired")return "本次授权已到期，请确认范围后重新授权。";
 if(reason==="public_query_egress_revoked")return "本次授权已撤回，不会自动重试。";
 if(status===422)return "关键词、用途或请求格式不符合要求，请检查后重试。";
 if(status===403||status===401)return "当前没有有效授权，请核对工作区和检索范围。";
 if(status===409)return "请求或工作区版本冲突，请先回读原请求。";
 if(status===404)return "未找到对应的授权或记录，请检查工作区。";
 if(status===503)return "服务暂不可用，请保留请求并稍后回读。";
 return "公开检索未确认；保留请求身份，可显式回读。没有自动重试。";
}
type Phase="idle"|"loading"|"read"|"failed"|"cancelled";
type State={grant:EgressGrantIssued|null;revoking:boolean;phase:Phase;target:PublicResearchTarget|null;frozen:PublicResearchRequest|null;receipt:PublicResearchReceiptDto|null;journal:PublicResearchReceiptDto[];message:string;acting:boolean};
const initial=():State=>({grant:null,revoking:false,phase:"idle",target:null,frozen:null,receipt:null,journal:[],message:"",acting:false});
const sameTarget=(a:PublicResearchTarget,b:PublicResearchTarget)=>a.workspace_id===b.workspace_id&&a.restore_epoch===b.restore_epoch&&a.request_id===b.request_id;
async function scope(){const state=assertUiWorkingState<UiWorkingStateRead>("Read",await coreCommand("ui_state_read"));if(state.recovery_requires_confirmation)throw Error("workspace recovery pending");return {workspace_id:state.workspace_id,restore_epoch:state.restore_epoch};}
function boundReceipt(value:unknown,target:PublicResearchTarget,frozen:PublicResearchRequest|null){const receipt=assertCoreDto<PublicResearchReceiptDto>("PublicResearchReceiptDto",value);if(!sameTarget(receipt,target))throw Error("receipt identity");if(frozen&&(receipt.query!==frozen.query||receipt.limit!==frozen.limit||(receipt.community_site??"academia")!==(frozen.community_site??"academia")||receipt.families.length!==frozen.families.length||!frozen.families.every((f,i)=>receipt.families[i]===f)))throw Error("query identity");return receipt;}

// Every asynchronous continuation belongs to one view generation. Core owns the
// durable journal; mounting, page switches and cancellation never retry a query.
export function usePublicResearch(owner:string,onMaterialize:(selection:PublicResearchSelectionDto,identity:string)=>boolean|"already-present",onCompare?:(bindings:readonly EvidenceComparison[])=>boolean){
 const store=useRef(new Map<string,State>()),current=useRef(owner),generation=useRef(0),alive=useRef(true),callback=useRef(onMaterialize),comparisonCallback=useRef(onCompare);
 const [,redraw]=useState(0);callback.current=onMaterialize;comparisonCallback.current=onCompare;
 if(current.current!==owner){
  const previous=store.current.get(current.current);
  if(previous&&(previous.phase==="loading"||previous.acting)){previous.phase=previous.phase==="loading"?"failed":previous.phase;previous.acting=false;previous.message="页面已切换；原请求身份与结果保留，执行状态需显式回读。";}
  current.current=owner;generation.current++;
 }
 if(!store.current.has(owner))store.current.set(owner,initial());
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;};},[]);
 const state=store.current.get(owner)!;
 function update(patch:Partial<State>){Object.assign(state,patch);if(alive.current&&current.current===owner)redraw(n=>n+1);}
 function begin(){return {ticket:++generation.current,owner};}
 function valid(run:ReturnType<typeof begin>){return alive.current&&current.current===run.owner&&generation.current===run.ticket;}
 async function search(query:string,families:PublicResearchFamily[],communitySite:PublicResearchCommunitySite="academia",purpose="研究资料对照"){
  if(state.phase==="loading"||state.acting||state.revoking)return;
  try {checkP05("EgressQueryText",query);checkP05("EgressPurpose",purpose);}
  catch {update({message:"请输入有效的公开关键词和用途（用途最多 128 字节，无首尾空格或控制字符）；没有发出请求。"});return;}
  if(!query.trim()||[...query].length>1000||new TextEncoder().encode(query).length>4000||!families.length||new Set(families).size!==families.length||families.some(f=>!["encyclopedia","community","research"].includes(f))||!["academia","stats"].includes(communitySite)){update({message:"关键词或来源范围超过公开检索限制；没有发出请求。"});return;}
  const chosen=[...families];
  const run=begin();update({phase:"loading",receipt:null,target:null,frozen:null,grant:null,message:""});
  try{const identity=await scope();if(!valid(run))return;
   const plan={...identity,query,families:chosen,limit:3,purpose,...(chosen.includes("community")?{community_site:communitySite}:{})};
   const body=checkP05("EgressGrantCreateRequest",{...plan,destination:"public_research",ttl_seconds:120});
   const grant=checkP05<EgressGrantIssued>("EgressGrantIssued",await coreCommand("public_research_egress_grant",{body}));
   if(!valid(run))return;
   if(grant.workspace_id!==identity.workspace_id||grant.restore_epoch!==identity.restore_epoch||
      grant.purpose!==purpose||grant.query!==query||grant.limit!==plan.limit||
      grant.community_site!==(plan.community_site??"academia")||grant.families.join()!==chosen.join()||
      grant.expires_at-grant.issued_at!==120)throw Error("grant binding");
   update({grant});
   const currentScope=await scope();
   if(!valid(run))return;
   if(currentScope.workspace_id!==identity.workspace_id||currentScope.restore_epoch!==identity.restore_epoch)throw Error("scope changed");
   if(grant.expires_at<=Math.floor(Date.now()/1000)){
    update({phase:"failed",message:refusalMessage("public_query_egress_expired")});return;
   }
   const request=checkP05<P05SearchRequest>("P05SearchRequest",{...plan,request_id:crypto.randomUUID(),egress_grant:grant.grant_id});
   update({target:{...identity,request_id:request.request_id},frozen:request});
   const receipt=boundReceipt(checkP05("P05ReceiptDto",await coreCommand("public_research_search",{body:request})),request,request);
   if(valid(run))update({phase:"read",receipt,message:receipt.state==="failed"?refusalMessage(receipt.reason_code??undefined):""});
  }catch(error){
   const failure=error as {publicReason?:string;status?:number}|null;
   if(valid(run))update({phase:"failed",message:!state.target&&!failure?.status?"授权或工作区未确认，没有发出检索。":refusalMessage(failure?.publicReason,failure?.status)});
  }
 }
 async function revoke(){
  const grant=state.grant;if(!grant||state.revoking)return;
  const aborting=state.phase==="loading";
  if(aborting)generation.current++;
  update({revoking:true,...(aborting?{phase:"cancelled" as const}:{}),message:"正在撤回本次外发授权…"});
  try{
   const identity=await scope();
   if(identity.workspace_id!==grant.workspace_id||identity.restore_epoch!==grant.restore_epoch)throw Error("scope changed");
   const result=checkP05<EgressGrantRevoked>("EgressGrantRevoked",await coreCommand("public_research_egress_revoke",{body:{grant_id:grant.grant_id}}));
   if(result.grant_id!==grant.grant_id||result.binding_sha256!==grant.binding_sha256||result.workspace_id!==identity.workspace_id||result.restore_epoch!==identity.restore_epoch)throw Error("grant identity");
   if(state.grant===grant)update({grant:null,message:"本次外发授权已撤回。已保存记录仍可回读，远端停止状态未知。"});
  }catch{if(state.grant===grant)update({message:"撤回未确认，请核对工作区并重试撤回。"});}
  finally{update({revoking:false});}
 }
 async function cancel(){const target=state.target;if(state.phase!=="loading")return;const run=begin();update({phase:"cancelled",message:"本页已停止等待；远端是否停止仍未知。"});if(!target)return;
  try{const identity=await scope();if(identity.workspace_id!==target.workspace_id||identity.restore_epoch!==target.restore_epoch)throw Error("execution epoch changed");if(!valid(run))return;const result=assertCoreDto<PublicResearchCancelDto>("PublicResearchCancelDto",await coreCommand("public_research_cancel",{body:target}));if(result.request_id!==target.request_id)throw Error("cancel identity");if(valid(run))update({message:result.cancel_requested?"已请求取消；执行状态与远端停止状态仍未知，请显式回读。":"取消未确认；原请求身份保留，请显式回读。"});}catch{if(valid(run))update({message:"取消回执未确认；原请求身份保留，远端状态未知。"});}
 }
 async function read(candidate?:PublicResearchReceiptDto){const target=candidate?{workspace_id:candidate.workspace_id,restore_epoch:candidate.restore_epoch,request_id:candidate.request_id}:state.target;const frozen=candidate??state.frozen;if(!target||state.phase==="loading"||state.acting)return;const run=begin();update({acting:true,message:""});
  try{const identity=await scope();if(!valid(run))return;const receipt=boundReceipt(await coreCommand("public_research_read",{body:{...identity,request_id:target.request_id}}),target,frozen);if(valid(run))update({target,frozen:receipt,receipt,phase:"read"});}catch{if(valid(run))update({message:"回读未确认；保留原请求与已有结果，没有重新检索。"});}finally{if(valid(run))update({acting:false});}
 }
 async function list(){if(state.phase==="loading"||state.acting)return;const run=begin();update({acting:true,message:""});try{const identity=await scope();if(!valid(run))return;const result=assertCoreDto<PublicResearchJournalDto>("PublicResearchJournalDto",await coreCommand("public_research_list",{body:identity}));if(valid(run))update({journal:result.receipts,message:`已读取最近请求：${result.receipts.length} 条；没有重新检索。`});}catch{if(valid(run))update({message:"请求记录读取失败；已有请求与结果保留。"});}finally{if(valid(run))update({acting:false});}}
 async function materialize(hit:PublicResearchHitDto){const receipt=state.receipt;
  const matches=receipt?.channels?.flatMap(channel=>channel.family===hit.family?channel.hits.filter(row=>row.id===hit.id).map(row=>({channel,hit:row})):[])??[];
  if(!receipt||matches.length!==1||matches[0].hit.provider!==matches[0].channel.provider||matches[0].hit.family!==hit.family||state.acting||state.phase==="loading")return;
  const run=begin();update({acting:true,message:""});const target={workspace_id:receipt.workspace_id,restore_epoch:receipt.restore_epoch,request_id:receipt.request_id};
  try{const identity=await scope();if(!valid(run))return;
   const result=assertCoreDto<PublicResearchSelectionDto>("PublicResearchSelectionDto",await coreCommand("public_research_materialize",{body:{...identity,request_id:target.request_id,family:hit.family,hit_id:hit.id}}));
   const raw=matches[0].channel.raw_source;
   if(result.request_id!==target.request_id||result.family!==hit.family||result.hit_id!==hit.id||result.representation!==hit.representation||result.truncated!==hit.truncated||!raw||result.raw_reference.source_id!==raw.source_id||result.raw_reference.sha256!==raw.sha256)throw Error("selection identity");
   if(!valid(run))return;
   const {reference,raw_reference}=result;
   const materialIdentity=await evidenceHash(new TextEncoder().encode(JSON.stringify([
    result.request_id,result.family,result.hit_id,reference.source_id,reference.sha256,
    raw_reference.source_id,raw_reference.sha256,
   ])));
   if(!valid(run))return;
   const beforeAppend=await scope();if(beforeAppend.workspace_id!==identity.workspace_id||beforeAppend.restore_epoch!==identity.restore_epoch)throw Error("draft scope changed");
   if(!valid(run))return;
   const kept=callback.current(result,materialIdentity);
   update({message:kept==="already-present"?"这条公开结果的固定快照和原始 API 已在研究材料中。"
    :kept?"已将派生快照与原始 API 加入材料草稿；未核验，仍需保存。"
    :"固定快照已保全，材料草稿未改变；请处理保存限制后显式再加入。"});
  }catch{if(valid(run))update({message:"固定材料加入未确认；输入与已取得结果保留，没有自动重试。"});}finally{if(valid(run))update({acting:false});}
 }
 async function compare(choices:readonly ComparisonChoice[]):Promise<boolean>{
  const receipt=state.receipt;if(!receipt||!comparisonCallback.current||state.acting||state.phase!=="read")return false;
  const run=begin();update({acting:true,message:"正在固定所选派生快照与定位；尚未追加比较草稿。"});
  try{
   const identity=await scope();if(!valid(run))return false;
   const guard=async()=>{if(!valid(run))throw Error("comparison view changed");const latest=await scope();if(!valid(run)||latest.workspace_id!==identity.workspace_id||latest.restore_epoch!==identity.restore_epoch)throw Error("comparison scope changed");};
   const bindings=await captureEvidenceComparisons(receipt,choices,identity,guard);
   await guard();
   if(!valid(run))return false;
   const kept=comparisonCallback.current?.(bindings)===true;
   update({message:kept?"人工判断已绑定固定来源与派生快照定位，加入未决草稿；仍需保存，独立性未知，未知识采用。":"固定来源已保全；草稿未追加，请处理保存限制后显式重试。"});return kept;
   }catch{if(valid(run))update({message:"比较来源或定位未确认（每段完整引文最多16KiB）；未追加研究记录。输入与选择保留，可显式重试。"});return false;}
  finally{if(valid(run))update({acting:false});}
 }
 const snapshot=useMemo<PublicResearchSnapshot>(()=>state.phase==="read"&&state.receipt?.channels?{status:"read",query:state.receipt.query,families:state.receipt.families,communitySite:state.receipt.community_site??"academia",channels:state.receipt.channels,hits:state.receipt.channels.flatMap(c=>c.hits.map(h=>({...h,retrievedAt:h.retrieved_at,freeAccess:h.free_access})))}:{status:state.phase==="read"?"failed":state.phase},[state.phase,state.receipt]);
 return {...state,snapshot,search,cancel,revoke,read,list,materialize,compare};
}

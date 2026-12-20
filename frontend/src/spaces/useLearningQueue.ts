import {useEffect, useState} from "react";
import {coreCommand} from "../api/core";
import {ApiError} from "../api/client";
import {courseLearningTarget} from "../presentation/courseLearningTarget";
import type {WorkspaceReviewItem} from "../presentation/workspaceReview";

type Access = "current" | "history" | "restricted" | "unchecked";
export function learningAccess(key:string, value:unknown):Access {
  if(!value || typeof value!=="object")return "unchecked";
  const a=value as Record<string,unknown>;
  if(a.item_key!==key)return "unchecked";
  if(a.restricted===true)return "restricted";
  if(typeof a.knowledge_id!=="string" || !a.knowledge_id || a.knowledge_version!==a.knowledge_id ||
    typeof a.assessment_id!=="string" || !a.assessment_id || typeof a.question!=="string" || !a.question.trim())return "unchecked";
  const binding=a.knowledge_state as Record<string,unknown>|undefined;
  if(!binding || binding.knowledge_id!==a.knowledge_id)return "unchecked";
  if(binding.status!=="accepted")return "restricted";
  if(binding.active===true && binding.currentness==="current")return "current";
  return binding.active===false && binding.currentness==="superseded" && courseLearningTarget(key) ? "history" : "restricted";
}

// The queue's deadline is a schedule, never permission to start an exercise.
// Keep only a status for the visible batch. Opening still re-reads the exact
// assessment and its history. Never persist or use these preview reads as answers.
export function useLearningQueue(rows:WorkspaceReviewItem[], active:boolean, scope:string) {
  const [limit,setLimit]=useState(8);
  const [result,setResult]=useState<{rows:WorkspaceReviewItem[];scope:string;access:Map<string,Access>}>();
  const access=active && result?.scope===scope && result.rows===rows ? result.access : undefined;
  useEffect(()=>{
    if(!active || !rows.length){setResult(undefined);return;}
    let stale=false;
    const outstanding=rows.slice(0,limit).filter(row=>!access?.has(row.item_key));
    if(!outstanding.length)return;
    async function readPage(){
      const next=new Map(access);
      for(let n=0;n<outstanding.length&&!stale;n+=4){
        await Promise.all(outstanding.slice(n,n+4).map(async ({item_key})=>{
          try {
            const dto=await coreCommand("assessment_get",{item_key});
            next.set(item_key,learningAccess(item_key,dto));
          }catch(error){
            next.set(item_key,error instanceof ApiError&&error.status===403?"restricted":"unchecked");
          }
        }));
      }
      if(!stale)setResult({rows,scope,access:next});
    }
    void readPage();
    return ()=>{stale=true;};
  },[active,rows,scope,limit,access]);
  const visible=rows.slice(0,access?.size??0);
  return {access,visible,checking:active&&visible.length<Math.min(rows.length,limit),
    more:rows.length>limit,showMore:()=>setLimit(n=>n+8)};
}

import type { MachineTaskRowDto } from "../api/generated/core-contract";
import { localDateTime } from "./display";

export function machineTime(value?:string) {
  if(!value)return "时间未记录";
  // SQLite CURRENT_TIMESTAMP is UTC even without a trailing zone.
  return localDateTime(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)?value.replace(" ","T")+"Z":value);
}

export function machineSummary(row: Pick<MachineTaskRowDto,"scope"|"conditions"|"outcome">) {
  if(!["runtime.answer","runtime.retest","runtime.material.answer"].includes(row.scope))return null;
  try{
    const data=JSON.parse(row.conditions);
    const question=row.scope==="runtime.material.answer"?data?.plan?.request?.question:data?.question;
    const answer=row.outcome!=="failed"?data?.answer?.answer:undefined;
    const clean=(value:unknown)=>typeof value==="string"?value.trim():"";
    return {question:clean(question),answer:clean(answer)};
  }catch{return null;}
}

export function machineExcerpt(row:MachineTaskRowDto){
  const summary=machineSummary(row);
  if(!summary)return "";
  const clip=(text:string,n:number)=>Array.from(text).slice(0,n).join("")+(Array.from(text).length>n?"…":"");
  return [clip(summary.question,48),summary.answer?"回答 · "+clip(summary.answer,36):""].filter(Boolean).join("　");
}

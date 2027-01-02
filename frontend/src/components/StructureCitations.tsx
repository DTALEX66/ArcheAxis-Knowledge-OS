import { sheetAddress } from "../presentation/sheetAddress";
import { useLayoutEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import { verifiedJobOutput } from "../presentation/jobContentExecution";
import { timeLabel } from "../presentation/subtitleLocation";
import { utf8Sha256 } from "./TranscriptionCues";
import type { AnchorDto } from "../api/generated/core-contract";

// Copy only identity fields the existing workers report. A UI ordinal is not a
// persisted locator, and equal text is not enough to choose between two records.
const LOCATION_DISCRIMINATORS=["record","position","name","line","symbol_kind","sheet","row","column","coordinate","column_name","level"] as const;
function nativeQuote(node:Record<string,unknown>,format:unknown):string|null {
 const {value,source_lexeme:lexeme}=node;
 if(typeof value==="string")return value.trim()?value:null;
 if((format!=="json"&&format!=="jsonl")||node.kind!=="object_path"||typeof lexeme!=="string"||!lexeme
  ||!(value===null||typeof value==="boolean"||typeof value==="number"&&Number.isFinite(value)))return null;
 try{return JSON.parse(lexeme)===value?lexeme:null;}catch{return null;}
}
function nativeWhere(entries:unknown[],node:Record<string,unknown>,format:unknown):Record<string,string|number>|undefined {
 const matches=entries.filter((entry):entry is Record<string,unknown>=>Boolean(entry)&&typeof entry==="object"&&!Array.isArray(entry)
  &&(entry as Record<string,unknown>).kind===node.kind&&(entry as Record<string,unknown>).path===node.path);
 const recordOnly=format==="jsonl"&&typeof node.value!=="string";
 if(matches.length===1&&!recordOnly)return undefined;
 if(recordOnly&&(typeof node.record!=="number"||!Number.isSafeInteger(node.record)||node.record<1))throw new Error("JSONL record missing");
 const where:Record<string,string|number>={};
 for(const field of recordOnly?["record"] as const:LOCATION_DISCRIMINATORS){
  const value=node[field];
  if(typeof value==="string"&&value.length>0||typeof value==="number"&&Number.isSafeInteger(value))where[field]=value;
 }
 const narrowed=matches.filter(entry=>Object.entries(where).every(([field,value])=>entry[field]===value));
 if(narrowed.length!==1||narrowed[0]!==node)throw new Error("native location remains ambiguous");
 return where;
}
function sameNativeWhere(actual:unknown,expected:unknown):boolean {
 if(!actual||!expected||typeof actual!=="object"||typeof expected!=="object"||Array.isArray(actual)||Array.isArray(expected))return false;
 const received=actual as Record<string,unknown>,wanted=expected as Record<string,unknown>;
 const keys=Object.keys(wanted);
 return Object.keys(received).length===keys.length&&keys.every(key=>Object.hasOwn(received,key)
  &&(typeof wanted[key]==="string"||typeof wanted[key]==="number")&&received[key]===wanted[key]);
}

export function StructureCitations({sourceId, revision, jobId, kind, onAnchor, onQuote, spreadsheet=false}:{spreadsheet?:boolean;sourceId:string;revision:string;jobId:string;kind:"worker_structure"|"pdf_line"|"ocr_line"|"format_location"|"subtitle_time";onAnchor?:(anchor:AnchorDto)=>void;onQuote?:(anchor:AnchorDto, quote:string)=>void}) {
 const [busy,setBusy]=useState(false),[message,setMessage]=useState("");const epoch=useRef(0);const flight=useRef<number|null>(null);const savedBindings=useRef(new Set<string>());
 const [ordinal,setOrdinal]=useState("1");
 const [preview,setPreview]=useState<{path:string;content:string;binding:string}|null>(null);
 const isSubtitle=kind==="subtitle_time";
 const isOds=kind==="format_location"&&(spreadsheet||!!onQuote);
 const [cells,setCells]=useState<{addresses:string[];stamp:string}|null>(null);
 const [query,setQuery]=useState("");
 function selectOrdinal(value:string){setOrdinal(value);setPreview(null);setMessage("");}
 const matching:{name:string;value:string}[]=[];
 if(cells){
   const filter=query.trim().toLowerCase().replace(/[\s·]+/g,"");
   for(let i=0;i<cells.addresses.length&&matching.length<13;i++){
     const name=cells.addresses[i];
     if(name.toLowerCase().replace(/[\s·]+/g,"").includes(filter))matching.push({name,value:String(i+1)});
   }
 }
 const needsPreview=isSubtitle||isOds;
 // Bind the mounted identity before the first click. A passive reset can discard its in-flight preview.
 useLayoutEffect(()=>{epoch.current++;flight.current=null;savedBindings.current.clear();setBusy(false);setMessage("");setOrdinal("1");setPreview(null);setCells(null);setQuery("");return()=>{epoch.current++;};},[sourceId,revision,jobId,kind,isOds]);
 async function cite(previewOnly=false,browse=false){
  if(flight.current!==null||needsPreview&&!previewOnly&&(!preview||savedBindings.current.has(preview.binding)))return;
  const current=epoch.current;flight.current=current;setBusy(true);
  try{
   const [state,textRaw,structureRaw,lossRaw]=await Promise.all([coreCommand<Record<string,unknown>>("jobs_get",{job_id:jobId}),coreCommand("job_output",{job_id:jobId,kind:"text"}),coreCommand("job_output",{job_id:jobId,kind:"document_structure"}),coreCommand("job_output",{job_id:jobId,kind:"loss_report"})]);
   const [text,structure,loss]=await Promise.all([verifiedJobOutput(textRaw,"text"),verifiedJobOutput(structureRaw,"document_structure"),verifiedJobOutput(lossRaw,"loss_report")]);
   if(current!==epoch.current)return;
   if(state.job_id!==jobId||state.input_ref!==sourceId||state.state!=="succeeded"||!Number.isSafeInteger(state.attempt)||Number(state.attempt)<1)throw new Error("task identity");
   const formatFacts=kind==="format_location"?JSON.parse(loss.content)?.params?.format:null;
   const entries=kind==="format_location"?formatFacts?.locations:(kind==="worker_structure"||isSubtitle)?JSON.parse(loss.content)?.params?.worker_structure:JSON.parse(structure.content);
   const chars=Array.from(text.content);
   if(!Array.isArray(entries))throw new Error("structure missing");
   const valid=entries.filter(n=>kind==="format_location"?n&&typeof n.kind==="string"&&typeof n.path==="string"&&n.path&&nativeQuote(n,formatFacts?.format):n&&typeof n.kind==="string"&&Array.isArray(n.path)&&n.path.length&&Number.isSafeInteger(n.char_start)&&Number.isSafeInteger(n.char_end)&&n.char_start>=0&&n.char_end>n.char_start&&n.char_end<=chars.length&&chars.slice(n.char_start,n.char_end).join("").trim());
   if(isOds){
     const stamp=JSON.stringify([state.attempt,text.metadata.sha256,structure.metadata.sha256,loss.metadata.sha256]);
     if(browse){
       if(formatFacts?.format!=="ods"||!valid.length)throw new Error("missing spreadsheet");
       const addresses=valid.map(n=>{
         if(n.kind!=="odf_table_cell"||n.path!==n.sheet+"/r"+n.row+"c"+n.column||!n.sheet||
           !Number.isSafeInteger(n.row)||n.row<1||!Number.isSafeInteger(n.column)||n.column<1)throw new Error("invalid cell");
         return sheetAddress(n.path);
       });
       setCells({addresses,stamp});setQuery("");setPreview(null);setMessage("");return;
     }
     if(cells&&cells.stamp!==stamp){
       setCells(null);setPreview(null);setOrdinal("");setMessage("表格处理结果已变化，请重新选择单元格。");return;
     }
   }
   const index=Number(ordinal)-1;if(!Number.isSafeInteger(index)||index<0)throw new Error("invalid selection");
   const node=valid[index];
   if(!node)throw new Error("locatable content missing");
   if(isOds&&(formatFacts?.format!=="ods"||node.kind!=="odf_table_cell"||node.path!==`${node.sheet}/r${node.row}c${node.column}`))throw new Error("invalid spreadsheet address");
   const where=kind==="format_location"?nativeWhere(entries,node,formatFacts?.format):undefined;
   const quote=kind==="format_location"?nativeQuote(node,formatFacts?.format):chars.slice(node.char_start,node.char_end).join("");
   if(!quote||(kind==="format_location"&&!text.content.includes(quote)))throw new Error("native value missing from projection");
   const checksum=await utf8Sha256(quote);
   let position:Record<string,unknown>={type:kind,job_id:jobId,attempt:state.attempt,kind:node.kind,path:node.path};
   let path=Array.isArray(node.path)?node.path.join(" / "):node.path;
   if(isOds)path=sheetAddress(node.path)+"（"+node.path+"）";
   if(isSubtitle){
    const cueIndex=entries.indexOf(node);
    const start=node.offset_ms,duration=node.duration_ms,end=start+duration;
    if(cueIndex<0||node.kind!=="cue"||!Number.isSafeInteger(start)||start<0||!Number.isSafeInteger(duration)||duration<=0||!Number.isSafeInteger(end))throw new Error("subtitle receipt missing verified time");
    const snapshot=await coreCommand<Record<string,unknown>>("source_job_transform",{source_id:sourceId,job_id:jobId});
    if(snapshot.source_id!==sourceId||snapshot.raw_sha256!==revision||snapshot.job_id!==jobId||snapshot.content!==text.content)throw new Error("subtitle original identity");
    position={type:"time",job_id:jobId,attempt:state.attempt,cue_index:cueIndex,start_ms:start,end_ms:end,result_sha256:loss.metadata.sha256};
    path=`字幕 ${cueIndex+1} · ${timeLabel(start)} – ${timeLabel(end)}`;
   }
   if(where)position.where=where;
   if(kind==="pdf_line"||kind==="ocr_line")Object.assign(position,{char_start:node.char_start,char_end:node.char_end,result_sha256:structure.metadata.sha256});
   if(kind==="ocr_line")position.loss_sha256=loss.metadata.sha256;
   if(current!==epoch.current)return;
   const binding=JSON.stringify({sourceId,revision,position,checksum,text_sha256:text.metadata.sha256,structure_sha256:structure.metadata.sha256,loss_sha256:loss.metadata.sha256});
   if(previewOnly){setPreview({path,content:quote,binding});setMessage(savedBindings.current.has(binding)?(isOds?"该单元格已保存并解析。":"该时间段已保存并解析。"):"所选位置已读取，尚未保存引用。");return;}
   if(preview&&preview.binding!==binding)throw new Error("preview changed");
   const anchor=await coreCommand<AnchorDto>("anchor_create",{source_id:sourceId,body:{revision,position:JSON.stringify(position),checksum}});
   if(current!==epoch.current)return;
   const saved=JSON.parse(anchor.position);
   if(!anchor.anchor_id||anchor.source_id!==sourceId||anchor.source_revision!==revision||anchor.location_status!=="located"
    ||saved.checksum!==checksum||Object.entries(position).some(([key,value])=>key==="where"?!sameNativeWhere(saved[key],value):JSON.stringify(saved[key])!==JSON.stringify(value)))throw new Error("anchor identity");
   const resolved=await coreCommand<Record<string,unknown>>("anchor_resolve",{source_id:sourceId,anchor_id:anchor.anchor_id});
   if(current!==epoch.current)return;
   if(resolved.status!=="CURRENT"||resolved.scope!=="locator_provenance_only"||resolved.source_id!==sourceId||resolved.anchor_id!==anchor.anchor_id||resolved.source_revision!==revision||resolved.current_source_revision!==revision||needsPreview&&resolved.position!==anchor.position)throw new Error("resolution unverified");
   if(needsPreview)savedBindings.current.add(binding);
   setMessage(isSubtitle?`${path}已保存并解析。`:`第 ${index+1} 个非空结构位置引用已保存并解析；定位校验不代表内容正确。`);onAnchor?.(anchor);onQuote?.(anchor,quote);
  }catch{if(current===epoch.current)setMessage("结构位置引用未确认；保留原件和任务结果后重试。");}
  finally{if(current===epoch.current&&flight.current===current){flight.current=null;setBusy(false);}}
 }
 const alreadySaved=needsPreview&&preview!==null&&savedBindings.current.has(preview.binding);
 return <section aria-label="转换结构引用" data-context-surface="structure-citation" data-context-identity={JSON.stringify([sourceId,revision,jobId,kind,ordinal,!!preview])}>{isOds?<div>
   <p>按工作表和单元格选择，预览后再引用。</p>
   <button disabled={busy} onClick={()=>void cite(true,true)}>浏览单元格</button>
   {cells?<div role="group" aria-label="按地址选择单元格">
     <label>查找工作表或单元格<input type="search" value={query} disabled={busy} onChange={e=>setQuery(e.target.value)} /></label>
     {matching.slice(0,12).map(({name,value})=><button key={value} disabled={busy} aria-pressed={ordinal===value} onClick={()=>selectOrdinal(value)}>{name}</button>)}
     {!matching.length?<p>没有匹配的非空单元格。</p>:matching.length>12?<p>已显示前 12 项，请输入更完整的地址。</p>:null}
     {cells.addresses[Number(ordinal)-1]?<p>已选 {cells.addresses[Number(ordinal)-1]}</p>:null}
   </div>:null}
 </div>:<p>选择本次任务中非空结构位置的顺序，系统会再次检查原件和处理记录。</p>}<label>引用位置序号 <input type="number" min="1" step="1" value={ordinal} disabled={busy} onChange={event=>selectOrdinal(event.target.value)}/></label><button data-context-command="inspect" data-context-reason="正在读取结构位置" disabled={busy} onClick={()=>void cite(true)}>预览所选引用</button>{preview?<div aria-label="所选引用预览"><p>{preview.path}</p><pre>{preview.content}</pre>{!alreadySaved&&<p>引用时会再次核对内容。</p>}</div>:null}<button data-context-command="cite" data-context-reason={busy?"正在核对引用":alreadySaved?"此位置已引用":"请先预览位置"} disabled={busy||alreadySaved||(needsPreview&&!preview)} onClick={()=>void cite()}>{isSubtitle?"引用此字幕段":"引用所选结构位置"}</button>{message?<p role="status">{message}</p>:null}</section>;
}

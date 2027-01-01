import { useEffect, useRef, useState } from "react";
import { previewWorkspaceRestore, confirmWorkspaceRestore } from "../api/workspaceRestore";
import { coreCommand } from "../api/core";
import { RawReceiptButton } from "./DiagnosticConsole";
import { WorkspaceStorage } from "./WorkspaceStorage";
import { updateDraftOwners } from "../workspace/draftProtection";
import { assertCoreDto, type BackupsListDto, type UnavailableBackupDto } from "../api/generated/core-contract";
function backup(value:unknown):Record<string,unknown>{
 if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("invalid backup");
 const item=value as Record<string,unknown>;
 if(typeof item.backup_id!=="string"||!/^[a-f0-9]{32}$/.test(item.backup_id)||item.filename!==`${item.backup_id}.sqlite`||typeof item.filename!=="string"||!/^[a-f0-9]{32}\.sqlite$/.test(item.filename)||typeof item.sha256!=="string"||!/^[a-f0-9]{64}$/.test(item.sha256)||!Number.isInteger(item.bytes)||(item.bytes as number)<=0||!(typeof item.schema_version==="string"||Number.isInteger(item.schema_version))||typeof item.sqlite_version!=="string"||!Array.isArray(item.source_sha_list)||item.source_sha_list.some(sha=>typeof sha!=="string"||!/^[a-f0-9]{64}$/.test(sha)))throw new Error("invalid backup metadata");
 return item;
}
/** Four logical libraries share the same original objects. */
function BackupStorageSummary({busy}:{busy:boolean}){
 return <section className="stitch-storage-summary" aria-label="本地资料与存储">
  <h3>本地资料与存储</h3>
  <p>四个业务库共用一份本机资料。跨库引用同一原件时无需重复保存。</p>
  <dl className="stitch-storage-libraries" aria-label="四个业务库的内容归属">
   <div><dt>资料库</dt><dd>原件、笔记、灵感与经验</dd></div>
   <div><dt>学习库</dt><dd>学习计划、课程、练习与复习记录（按需）</dd></div>
   <div><dt>研究库</dt><dd>研究问题、证据、比较与成果（按需）</dd></div>
   <div><dt>AI 库</dt><dd>可复用知识资产、授权与纠正记录（按需）</dd></div>
  </dl>
  <WorkspaceStorage disabled={busy}/>
  <details><summary>资料保管与清理说明</summary><p>原件、笔记、引用所需的处理结果、历史和恢复资料都不是可随意删除的缓存。构建缓存与临时文件应由独立维护流程处理。迁移或回收空间前，先备份并核对可恢复性。</p></details>
 </section>;
}
export function BackupPanel({hasUnsavedDrafts=false}:{hasUnsavedDrafts?:boolean}){
 const busyRef=useRef(false);const draftDirty=useRef(false);const draftOwners=useRef(new Set<string>());const [unsaved,setUnsaved]=useState(false);
 useEffect(()=>{const listener=(event:Event)=>{draftDirty.current=updateDraftOwners(draftOwners.current,(event as CustomEvent<unknown>).detail);setUnsaved(draftDirty.current);};window.addEventListener("archeaxis-draft-dirty",listener);return()=>window.removeEventListener("archeaxis-draft-dirty",listener);},[]);

 const [selected,setSelected]=useState<Record<string,unknown>|null>(null);const [preview,setPreview]=useState<Record<string,unknown>|null>(null);
 const [failure,setFailure]=useState<{label:string;origin:unknown}|null>(null);
 function start(){
  if(busyRef.current)return false;
  busyRef.current=true;setBusy(true);setFailure(null);setMessage("");return true;
 }
 function finish(){busyRef.current=false;setBusy(false);}
 function fail(label:string,summary:string,origin:unknown){setFailure({label,origin});setMessage(summary);}
 async function select(item:Record<string,unknown>){
  if(!start())return;
  setSelected(item);setPreview(null);
  try{
   const checked=await previewWorkspaceRestore(String(item.backup_id),String(item.sha256));
   setPreview(checked);
   setMessage(checked.restore_available===false?"备份检查通过；当前宿主仅支持检查，尚不支持执行恢复。":"备份检查通过，尚未恢复。");
  }catch(error){fail("备份检查错误","备份检查失败，当前工作区未改变。",error);}
  finally{finish();}
 }
 async function restore(){
  if(draftDirty.current||hasUnsavedDrafts){setMessage("请先保存未完成的草稿。");return;}
  if(preview?.restore_available===false){setMessage("当前宿主尚不支持执行恢复；当前工作区未改变。");return;}
  if(!selected||!preview||!start())return;
  window.dispatchEvent(new CustomEvent("workspace-restore-start"));
  let confirmed=false;
  const backupId=String(selected.backup_id), sha=String(selected.sha256);
  const receipt={operation:"workspace_restore_confirm",backup_id:backupId,sha256:sha,at:new Date().toISOString()};
  try{
   await confirmWorkspaceRestore(backupId,sha);
   confirmed=true;setSelected(null);
   window.dispatchEvent(new CustomEvent("archeaxis-workspace-restored"));
  }catch{ /* A lost acknowledgement does not prove that the old workspace is still live. */ }
  finally{
   const message=confirmed?"整个工作区已恢复，并已重新打开确认。":"恢复结果暂未确认，请核对当前工作区。";
   setPreview(null);setMessage(message);finish();
   // Only carry a bounded outcome across the restore boundary. No old log,
   // draft, response body, file path or exception can cross with it.
   window.dispatchEvent(new CustomEvent("workspace-invalidated",{detail:{confirmed,message,
    receipt:{...receipt,result:confirmed?"restored_and_restarted":"unknown"}}}));
   window.dispatchEvent(new CustomEvent("workspace-restore-finish"));
  }
 }

 const [items,setItems]=useState<Record<string,unknown>[]>([]);const [unavailable,setUnavailable]=useState<UnavailableBackupDto[]>([]);const [message,setMessage]=useState("");const [busy,setBusy]=useState(false),[listed,setListed]=useState(false);
 // Backup identifiers are random, not creation dates; keep exact identity in diagnostics.
 const labelFor=(id:string)=>{
  const suffix=id.slice(-8),matches=[...new Set([...items.map(item=>String(item.backup_id)),...unavailable.map(item=>item.backup_id)])].filter(value=>value.endsWith(suffix)).sort();
  return `备份 · 尾号 ${suffix}${matches.length>1?` · 同尾号 ${matches.indexOf(id)+1}`:""}`;
 };
 async function create(){
  if(!start())return;
  try{const receipt=backup(await coreCommand("workspace_backup",{body:{}}));setItems(previous=>[receipt,...previous.filter(item=>item.backup_id!==receipt.backup_id)]);setMessage("备份已创建。");}
  catch(error){fail("创建备份错误","备份结果未知，请先刷新列表。",error);}finally{finish();}
 }
 async function refresh(){
  if(!start())return;
  try{
   const result=assertCoreDto<BackupsListDto>("BackupsListDto",await coreCommand("workspace_backups"));
   const next=result.backups.map(backup);
   const invalid=result.unavailable_backups??[];
   if(selected&&!next.some(item=>item.backup_id===selected.backup_id&&item.sha256===selected.sha256)){
    setSelected(null);setPreview(null);
   }
   setItems(next);setUnavailable(invalid);setListed(true);setMessage("备份列表已刷新。");
  }
  catch(error){fail("备份列表读取错误","备份列表读取失败，原列表仍保留。",error);}finally{finish();}
 }
 return <><BackupStorageSummary busy={busy}/><section aria-label="一致备份"><h3>产品资料备份</h3><button disabled={busy} onClick={()=>void create()}>创建备份</button><button disabled={busy} onClick={()=>void refresh()}>刷新备份列表</button>{!listed&&<p>尚未读取完整备份列表；可刷新查看已保留的备份。</p>}{message?<p role={failure?"alert":"status"}>{message} {failure&&<RawReceiptButton label={failure.label} payload={failure.origin} category="data"/>}</p>:null}{selected&&preview?.restore_available===false?<div role="group" aria-label="只读备份检查结果"><p>备份已通过实际核心检查；此宿主尚不支持安全执行整个工作区恢复。当前工作区未改变。</p><button disabled={busy} onClick={()=>{setSelected(null);setPreview(null);setMessage("已取消检查，当前工作区未改变。");}}>取消检查</button></div>:null}{selected&&preview&&preview.restore_available!==false?<div role="group" aria-label="确认恢复整个工作区"><p>恢复目标：{labelFor(String(selected.backup_id))} · {String(preview.source_count)} 个来源。会替换整个工作区，不是恢复单篇文档的旧版本。</p><p>当前资料和原件会先另行保留。原 AI 使用授权将失效，需要重新明确授权。</p>{unsaved||hasUnsavedDrafts?<p role="alert">草稿尚未保存，请先保存或保留文字。</p>:null}<button disabled={busy||unsaved||hasUnsavedDrafts} onClick={()=>void restore()}>确认恢复整个工作区</button><button disabled={busy} onClick={()=>{setSelected(null);setPreview(null);setMessage("已取消恢复，当前工作区未改变。");}}>取消恢复</button></div>:null}<ul>{items.map(item=><li key={String(item.backup_id)}><strong>{labelFor(String(item.backup_id))}</strong><button disabled={busy} onClick={()=>void select(item)}>检查此备份</button><RawReceiptButton label="备份详细信息" category="data" payload={{backup:item,...(selected?.backup_id===item.backup_id&&preview?{restore_preview:preview}:{})}} /></li>)}</ul>
  {unavailable.length?<section aria-label="无法核验的备份"><p role="status">有 {unavailable.length} 份备份无法核验，已保留。</p><ul>{unavailable.map(item=><li key={item.backup_id}><strong>{labelFor(item.backup_id)}</strong><button disabled>此备份无法恢复</button><RawReceiptButton label="无法核验的备份详情" payload={item}/></li>)}</ul></section>:null}
 </section></>;
}

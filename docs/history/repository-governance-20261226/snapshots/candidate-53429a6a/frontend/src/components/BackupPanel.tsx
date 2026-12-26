import { useEffect, useRef, useState } from "react";
import { previewWorkspaceRestore, confirmWorkspaceRestore } from "../api/workspaceRestore";
import { coreCommand } from "../api/core";
import { RawReceiptButton } from "./DiagnosticConsole";
import { updateDraftOwners } from "../workspace/draftProtection";
import { assertCoreDto, type BackupsListDto, type UnavailableBackupDto } from "../api/generated/core-contract";
function backup(value:unknown):Record<string,unknown>{
 if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("invalid backup");
 const item=value as Record<string,unknown>;
 if(typeof item.backup_id!=="string"||!/^[a-f0-9]{32}$/.test(item.backup_id)||item.filename!==`${item.backup_id}.sqlite`||typeof item.filename!=="string"||!/^[a-f0-9]{32}\.sqlite$/.test(item.filename)||typeof item.sha256!=="string"||!/^[a-f0-9]{64}$/.test(item.sha256)||!Number.isInteger(item.bytes)||(item.bytes as number)<=0||!(typeof item.schema_version==="string"||Number.isInteger(item.schema_version))||typeof item.sqlite_version!=="string"||!Array.isArray(item.source_sha_list)||item.source_sha_list.some(sha=>typeof sha!=="string"||!/^[a-f0-9]{64}$/.test(sha)))throw new Error("invalid backup metadata");
 return item;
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
   setPreview(await previewWorkspaceRestore(String(item.backup_id),String(item.sha256)));
   setMessage("备份检查通过，尚未恢复。");
  }catch(error){fail("备份检查错误","备份检查失败，当前工作区未改变。",error);}
  finally{finish();}
 }
 async function restore(){
  if(draftDirty.current||hasUnsavedDrafts){setMessage("请先保存未完成的草稿。");return;}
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

 const [items,setItems]=useState<Record<string,unknown>[]>([]);const [unavailable,setUnavailable]=useState<UnavailableBackupDto[]>([]);const [message,setMessage]=useState("");const [busy,setBusy]=useState(false);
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
   setItems(next);setUnavailable(invalid);setMessage("备份列表已刷新。");
  }
  catch(error){fail("备份列表读取错误","备份列表读取失败，原列表仍保留。",error);}finally{finish();}
 }
 return <section aria-label="一致备份"><h3>产品资料备份</h3><button disabled={busy} onClick={()=>void create()}>创建备份</button><button disabled={busy} onClick={()=>void refresh()}>刷新备份列表</button>{message?<p role={failure?"alert":"status"}>{message} {failure&&<RawReceiptButton label={failure.label} payload={failure.origin} category="data"/>}</p>:null}{selected&&preview?<div role="group" aria-label="确认恢复整个工作区"><p>恢复目标：{String(selected.filename)} · {String(preview.source_count)} 个来源。会替换整个工作区，不是恢复单篇文档的旧版本。</p><p>当前资料和原件会先另行保留。原 AI 使用授权将失效，需要重新明确授权。</p>{unsaved||hasUnsavedDrafts?<p role="alert">草稿尚未保存，请先保存或保留文字。</p>:null}<button disabled={busy||unsaved||hasUnsavedDrafts} onClick={()=>void restore()}>确认恢复整个工作区</button><button disabled={busy} onClick={()=>{setSelected(null);setPreview(null);setMessage("已取消恢复，当前工作区未改变。");}}>取消恢复</button></div>:null}<ul>{items.map(item=><li key={String(item.backup_id)}><strong>{String(item.filename)}</strong><button disabled={busy} onClick={()=>void select(item)}>检查此备份</button><RawReceiptButton label="备份详细信息" category="data" payload={{backup:item,...(selected?.backup_id===item.backup_id&&preview?{restore_preview:preview}:{})}} /></li>)}</ul>
  {unavailable.length?<section aria-label="无法核验的备份"><p role="status">有 {unavailable.length} 份备份无法核验，已保留。</p><ul>{unavailable.map(item=><li key={item.backup_id}><strong>{item.filename}</strong><button disabled>此备份无法恢复</button><RawReceiptButton label="无法核验的备份详情" payload={item}/></li>)}</ul></section>:null}
 </section>;
}

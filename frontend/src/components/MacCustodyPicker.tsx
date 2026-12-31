import { useEffect,useId,useRef,useState } from "react";
import { coreCommand } from "../api/core";
import { confirmedImport,type ImportReceipt } from "../presentation/importReceipt";
import { freezeMacSelected,planMacSelection,type PickedRow,type PickerRefusal,type FrozenImport } from "../presentation/macCustodySelection";

// Native window marker is a routing hint, not an authorization credential. Existing Host
// command remains the sole identity/authorization boundary. Windows never invokes this path.
export function isMacNativeCandidate():boolean{
  return typeof window!=="undefined"&&typeof navigator!=="undefined"&&/^Mac/.test(navigator.platform)&&Boolean(window.__TAURI__?.core?.invoke);
}
export type MacPickerStatus="OTHER"|"CHECKING"|"READY"|"UNAVAILABLE";
export function useMacPickerStatus():MacPickerStatus{
  const [state,setState]=useState<MacPickerStatus>(()=>isMacNativeCandidate()?"CHECKING":"OTHER");
  useEffect(()=>{if(!isMacNativeCandidate())return;let alive=true;const invoke=window.__TAURI__?.core?.invoke;
    if(!invoke){setState("UNAVAILABLE");return}
    void invoke("recovery_status").then(value=>{if(!alive)return;const r=value as Record<string,unknown>|null;
      setState(r?.state==="ready"&&r.backend_available===true&&r.mac_host_scope==="partial_material_notes_picker"?"READY":"UNAVAILABLE");
    }).catch(()=>{if(alive)setState("UNAVAILABLE")});return()=>{alive=false};
  },[]);
  return state;
}
export const pickerMessage:Record<PickerRefusal,string>={
 CANCELLED:"已取消选择，未读取或导入新文件。",UNAVAILABLE:"Mac 原件接入暂不可用，未读取文件。",EMPTY:"未收到文件，可能选择了空目录或系统拒绝了访问。",
 UNSUPPORTED_FORMAT:"未识别的资料格式，未导入；请选择支持的文件。",EXCLUDED_MEMBER:"隐藏或排除目录中的成员，未读取。",INVALID_SELECTION:"所选文件清单无法确认，未导入。",
 LIMIT_EXCEEDED:"超过此次文件数量或体积上限，请缩小选择范围。",READ_DENIED:"所选文件无法读取或系统拒绝访问，未导入。",READ_FAILED:"未能完整读取所选文件，未导入。",UNCONFIRMED:"本地保存回执未确认；保留相同已读内容，勿重复选择。"
};
type Row={picked:PickedRow;status:PickerRefusal|"SELECTED"|"IMPORTED";receipt?:ImportReceipt;attempt?:FrozenImport};
export function MacCustodyDirectory({onOpenSource}:{onOpenSource?:(id:string,jobId?:string,revision?:string)=>void}){
 const owner=useId();
 const [rows,setRows]=useState<Row[]>([]),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const live=useRef(true), running=useRef(false),picker=useRef<HTMLInputElement>(null);
 useEffect(()=>{const input=picker.current;if(!input)return;const cancel=()=>setMessage(pickerMessage.CANCELLED);input.addEventListener("cancel",cancel);return()=>input.removeEventListener("cancel",cancel)},[]);
 useEffect(()=>{live.current=true;return()=>{live.current=false}},[]);
 const pending=rows.some(r=>r.attempt&&r.status==="UNCONFIRMED");
 useEffect(()=>{window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner,dirty:busy||pending}}));return()=>{window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner,dirty:false}}))}},[owner,busy,pending]);
 function pick(files:File[]){
   if(running.current||pending)return;const plan=planMacSelection(files,"directory");
   if(plan.outcome!=="PREVIEW"){setMessage(pickerMessage[plan.outcome]);return}
   setRows(plan.rows.map(picked=>({picked,status:picked.refusal??"SELECTED"})));setMessage("请核对选定目录资料，确认后才读取并保存。");
 }
 async function importRows(){
   if(running.current)return;running.current=true;setBusy(true);setMessage("");
   let next=rows.slice();
   try{
     for(let i=0;i<next.length;i++){
       if(!live.current)break;const row=next[i];
       if(row.status!=="SELECTED"&&row.status!=="UNCONFIRMED")continue;
       let attempt=row.attempt;
       if(!attempt){
         const result=await freezeMacSelected(row.picked);
         if(!live.current)break;
         if(result.outcome!=="READ"){next[i]={...row,status:result.outcome};setRows(next.slice());continue;}
         attempt=result.attempt;
       }
       try{
         const receipt=confirmedImport(await coreCommand("source_import",{body:attempt.body}),attempt.sha256);
         next[i]={picked:row.picked,status:"IMPORTED",receipt};if(live.current)setRows(next.slice());
       }catch{
         next[i]={picked:row.picked,status:"UNCONFIRMED",attempt};if(live.current){setRows(next.slice());setMessage(pickerMessage.UNCONFIRMED);}break;
       }
     }
   }finally{running.current=false;if(live.current)setBusy(false)}
 }
 return <section aria-label="Mac 原件目录选择" aria-busy={busy}>
   <h4>选择文件夹中的原件</h4>
   <p>本机系统选择器只提供用户选择的文件。先核对再保存；仅保留原件，不执行转换或创建批次任务。目录相对路径仅用于当前清单展示，原件库保存文件名。最多200项、单文件64 MiB、合计256 MiB。</p>
   <label>选择一个文件夹<input type="file" aria-label="选择文件夹" disabled={busy||pending} multiple {...({webkitdirectory:"",directory:""} as Record<string,string>)} ref={picker} onChange={event=>{const files=Array.from(event.target.files??[]);event.target.value="";pick(files)}}/></label>
   {rows.length>0?<><ul>{rows.map(row=><li key={row.picked.relative}>{row.picked.relative} · {row.picked.bytes} 字节 · {row.status==="SELECTED"?"待确认":row.status==="IMPORTED"?row.receipt?.duplicate?"原件已存在并核对":"原件已保管":pickerMessage[row.status]}{row.receipt&&onOpenSource?<button type="button" disabled={busy} onClick={()=>onOpenSource(row.receipt!.source_id,undefined,row.receipt!.sha256)}>查看原件</button>:null}</li>)}</ul><button type="button" disabled={busy||!rows.some(r=>r.status==="SELECTED"||r.status==="UNCONFIRMED")} onClick={()=>void importRows()}>{pending?"核对并重试同一份内容":"确认保存上方待选原件"}</button></>:null}
   {message?<p role="status">{message}</p>:null}
 </section>;
}

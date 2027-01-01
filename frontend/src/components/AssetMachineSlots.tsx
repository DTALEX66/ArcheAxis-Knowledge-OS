import { useLayoutEffect,useRef,useState } from "react";
import type { AssetPacketRequest,AssetSnapshot } from "../api/generated/ai-asset-contract";
import { readAssetConsumption,type AssetConsumption } from "../presentation/assetConsumption";
import { ObjectReferencePicker } from "./ObjectReferencePicker";
import { RawReceiptButton } from "./DiagnosticConsole";
import { failureMessage } from "../presentation/labels";
import { compactIdentity } from "../presentation/display";
type Operation = "answer"|"retest";
type PendingAsset = {pin:AssetSnapshot; expected?:AssetPacketRequest; refresh:boolean};
/** Two optional asset slots supplement, never replace, mandatory knowledge grants. */
export function AssetMachineSlots({initial,onAnswer,onRetest,blocked,onHoldChange}: {
 onHoldChange?:(operation:Operation,held:boolean)=>void;
 initial?:AssetPacketRequest;onAnswer:(value:AssetConsumption|null)=>void;onRetest:(value:AssetConsumption|null)=>void;blocked:()=>boolean;
}) {
 const [answer,setAnswer]=useState<AssetConsumption|null>(null),[retest,setRetest]=useState<AssetConsumption|null>(null),[picker,setPicker]=useState<"answer"|"retest"|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState<unknown>(null);
 const generation=useRef(0),mounted=useRef(true);
 const [pending,setPending]=useState<Partial<Record<Operation,PendingAsset>>>({});
 function commit(operation:Operation,value:AssetConsumption|null){
   if(operation==="answer"){setAnswer(value);onAnswer(value);}
   else{setRetest(value);onRetest(value);}
 }
 function hold(operation:Operation,request?:PendingAsset){
   setPending(old=>({...old,[operation]:request}));
   onHoldChange?.(operation,!!request);
 }
 function cancel(operation:Operation){
   if(blocked())return;
   generation.current++;commit(operation,null);hold(operation);
   setPicker(null);setError(null);setMessage("已取消资产选择。");
 }
 useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;generation.current++;};},[]);
 async function select(operation:Operation,pin:AssetSnapshot,expected?:AssetPacketRequest,refresh=false){
   const g=++generation.current;
   // An explicit choice cannot silently reuse the old asset or run without one.
   // Only a verified selection or explicit cancel releases this operation.
   hold(operation,{pin,expected,refresh});
   setBusy(true);setError(null);setMessage("");
   try{
     if(!refresh&&blocked())return;
     const value=await readAssetConsumption(pin,operation,expected);
     if(!mounted.current||g!==generation.current)return;
     if(!refresh&&blocked()){setMessage("已保留草稿，未切换资产。");return;}
     commit(operation,value);hold(operation);
     setPicker(null);setMessage("已选择资产授权。");
   }catch(e){
     if(!mounted.current||g!==generation.current)return;
     const old=operation==="answer"?answer:retest;
     if(old)commit(operation,{...old,current:false});
     setError(e);
   }finally{if(mounted.current&&g===generation.current)setBusy(false);}
 }
 const initialKey=initial?JSON.stringify(initial):"";
 useLayoutEffect(()=>{if(initial&&(initial.operation==="answer"||initial.operation==="retest"))void select(initial.operation,initial.grant,initial);},[initialKey]);
 return <section aria-label="独立 AI 资产消费槽" className="semantic-panel asset-machine-slots">
  <h3>AI 资产授权（可选）</h3>
  <p>知识仍需单独授权。</p>
  <div className="asset-operation-slots">
   {(["answer","retest"] as const).map(op=>{
    const value=op==="answer"?answer:retest,attempt=pending[op];
    const label=op==="answer"?"回答":"复测";
    return <section key={op} aria-label={op==="answer"?"资产回答授权":"资产复测授权"}>
     {value?<h4>{op==="answer"?"回答资产":"复测资产"}</h4>:null}
     <button disabled={busy} onClick={()=>{if(!blocked()){generation.current++;setError(null);setPicker(op);}}}>选择实际{op==="answer"?"回答":"复测"}资产授权</button>
     {value?<><p title={value.request.asset.document_id}>{compactIdentity(value.request.asset.document_id)} · v{value.request.asset.version}；授权 v{value.request.grant.version}；用途 {value.request.purpose}</p>
       <p>{!value.current?"授权不可用，请重新核对":attempt?"上次选择已暂停使用。":"运行时会核对授权"}</p>
       {!attempt&&<button disabled={busy} onClick={()=>void select(op,value.request.grant,value.request,true)}>核对{label}资产当前授权</button>}
       <RawReceiptButton label={`${op} 固定资产与授权`} payload={value}/></>:null}
     {attempt&&<><p role="status">{label}已暂停。{busy?"正在核对资产授权。":"请重试，或取消资产选择后继续。"}</p>
       {!busy&&<button onClick={()=>void select(op,attempt.pin,attempt.expected,attempt.refresh)}>重试{label}资产授权</button>}</>}
     {(attempt||value)&&<button disabled={busy} onClick={()=>cancel(op)}>取消{label}资产选择</button>}</section>;
   })}
  </div>
  {picker?<><ObjectReferencePicker disabled={busy} onSnapshot={pin=>void select(picker,pin)}/><button disabled={busy} onClick={()=>{generation.current++;setPicker(null);}}>取消资产授权选择</button></>:null}{error!=null?<><p role="alert">{failureMessage(error)}</p><RawReceiptButton label="资产授权读取失败" payload={error}/></>:message?<p role="status">{message}</p>:null}</section>;
}

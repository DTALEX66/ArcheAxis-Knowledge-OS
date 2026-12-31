import {useEffect,useRef,useState} from "react";
import {AaosButton,AaosField} from "../design-system/AaosPrimitives";
import {coreCommand} from "../api/core";
import {ApiError} from "../api/client";
import type {ModelConfiguration,ModelProbeRequest,ModelProbeReceipt,ModelProbeCancelReceipt} from "../api/generated/model-configuration-contract";

/** Saved identity only. No endpoint, arbitrary prompt, or credential is sent by this panel. */
export function ModelConnectionProbe({configuration,profileId,disabled,onObservation}:{
 configuration:ModelConfiguration;profileId:string;disabled:boolean;
 onObservation?:(operation:ModelProbeRequest["operation"], outcome:"passed"|"unknown")=>void;
}){
 const profile=configuration.profiles[profileId];
 const options=configuration.options?.[profileId],provider=options&&configuration.providers?.[options.provider_id];
 const textProbe=!options||options.capabilities.includes("text");
 const destination=provider?.destination??(profile?.protocol==="openai-buffered"?"cloud":"local");
 const [external,setExternal]=useState(false),[usage,setUsage]=useState(false);
 const [directory,setDirectory]=useState<ModelProbeReceipt|null>(null),[inference,setInference]=useState<ModelProbeReceipt|null>(null);
 const [running,setRunning]=useState<ModelProbeRequest|null>(null),[message,setMessage]=useState("");
 const [query,setQuery]=useState(""),[page,setPage]=useState(0);
 const active=useRef<ModelProbeRequest|null>(null),epoch=useRef(0);
 const identity=JSON.stringify([configuration.workspace_id,configuration.restore_epoch,configuration.revision,profileId]);
 useEffect(()=>{epoch.current++;active.current=null;setExternal(false);setUsage(false);setDirectory(null);setInference(null);setRunning(null);setMessage("");setQuery("");setPage(0);return()=>{epoch.current++;active.current=null;};},[identity]);
 useEffect(()=>{if(disabled){setExternal(false);setUsage(false);}},[disabled]);
 const unavailable=disabled||!profile||configuration.revision===0||!!running;
 async function start(operation:ModelProbeRequest["operation"]){
  if(unavailable||active.current||destination!=="local"&&!external||operation==="inference"&&(!usage||!textProbe))return;
  const request:ModelProbeRequest={workspace_id:configuration.workspace_id,restore_epoch:configuration.restore_epoch,revision:configuration.revision,profile_id:profileId,operation,request_id:crypto.randomUUID(),external_confirmed:destination!=="local"&&external,usage_confirmed:operation==="inference"&&usage,...(operation==="inference"?{feature:"text" as const}:{})};
  active.current=request;setRunning(request);setMessage("");onObservation?.(operation,"unknown");setExternal(false);setUsage(false);
  if(operation==="inventory"){setDirectory(null);setPage(0);setQuery("");}else setInference(null);
  const generation=epoch.current;
  try{
   const reply=await coreCommand<ModelProbeReceipt>("model_configuration_probe",{body:request});
   if(generation!==epoch.current||active.current?.request_id!==request.request_id)return;
   if(reply.profile_id!==profileId||reply.revision!==request.revision||reply.operation!==operation||
      (operation==="inventory"?(reply.status!=="DIRECTORY_READ"||reply.observed_model!==null||reply.usage!==null):
       (reply.status!=="INFERENCE_PASSED"||reply.observed_model!==profile.model||reply.models.length!==0)))throw Error("probe identity mismatch");
   onObservation?.(operation,"passed");
   if(operation==="inventory"){setDirectory(reply);setMessage("目录读取成功，不代表推理或业务能力已验证。");}
   else{setInference(reply);setMessage("固定合成文本推理通过；未验证其他能力或用户业务。");}
  }catch(error){if(generation===epoch.current&&active.current?.request_id===request.request_id)setMessage(error instanceof ApiError?error.message:"检测未通过或结果未知。不会自动重试；请检查连接与授权。");}
  finally{if(generation===epoch.current&&active.current?.request_id===request.request_id){active.current=null;setRunning(null);}}
 }
 async function cancel(){
  const request=active.current;if(!request)return;const generation=epoch.current;
  try{const reply=await coreCommand<ModelProbeCancelReceipt>("model_configuration_probe_cancel",{body:{request_id:request.request_id}});
   if(generation!==epoch.current||active.current?.request_id!==request.request_id)return;
   if(reply.request_id!==request.request_id)throw Error("probe cancel identity");
   setMessage(reply.cancel_requested?"已请求停止；供应商实际停止状态未知。":"未确认停止；等待原检测结果。");
  }catch{if(generation===epoch.current&&active.current?.request_id===request.request_id)setMessage("未确认取消，实际执行状态未知。");}
 }
 if(!profile||configuration.revision===0)return null;
 const matched=directory?.models.filter(m=>m.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))??[];
 const totalPages=Math.max(1,Math.ceil(matched.length/30));
 return <section className="model-credential-section model-probe-section" aria-label="已保存连接检测">
  <h4>已保存连接检测</h4><p>{provider?.name??"现有连接"} · {profile.model} · 配置版本 {configuration.revision}。{disabled?"请先保存或放弃设置草稿。":"目录和固定合成文本推理分别验证，不会发送个人资料。"}</p>
  <p>已配置传输目标：{{local:"本机",self_hosted:"自建服务",cloud:"云端"}[destination]}。检测回执不证明任意中间代理的实际推理位置；本机地址不等于离线运行。</p>
  {destination!=="local"&&<label className="material-check"><input type="checkbox" checked={external} disabled={unavailable} onChange={e=>setExternal(e.target.checked)}/>确认本次检测连接已配置的{destination==="cloud"?"云端":"自建"}服务</label>}
  {textProbe?<label className="material-check"><input type="checkbox" checked={usage} disabled={unavailable} onChange={e=>setUsage(e.target.checked)}/>允许本次固定合成文本推理，可能存在未知用量或费用</label>:<p>此连接未声明语言能力，仅可读取目录。</p>}
  <div className="model-profile-actions">
   <AaosButton disabled={unavailable||(destination!=="local"&&!external)} onClick={()=>void start("inventory")}>读取已保存连接目录</AaosButton>
   <AaosButton disabled={unavailable||!textProbe||!usage||destination!=="local"&&!external} onClick={()=>void start("inference")}>验证固定文本推理</AaosButton>
   {running&&<AaosButton onClick={()=>void cancel()}>取消检测</AaosButton>}
  </div>
  {running&&<p role="status">检测进行中，未确认结果。</p>}
  {message&&<p role="status">{message}</p>}
  {directory&&<details><summary>目录回执 · {directory.models.length} 个模型</summary>
   <AaosField label="筛选目录模型" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/>
   <ul>{matched.slice(page*30,page*30+30).map(m=><li key={m}>{m}</li>)}</ul>
   <p>筛选 {matched.length} 项 · {page+1}/{totalPages}</p>
   {totalPages>1&&<div className="model-profile-actions"><AaosButton disabled={page===0} onClick={()=>setPage(p=>p-1)}>上一页</AaosButton><AaosButton disabled={page+1>=totalPages} onClick={()=>setPage(p=>p+1)}>下一页</AaosButton></div>}
  </details>}
  {inference&&<p>实际响应模型：{inference.observed_model}；用量 {inference.usage?Object.entries(inference.usage).map(([k,v])=>`${k} ${v}`).join("，"):"未报告"}。</p>}
 </section>;
}

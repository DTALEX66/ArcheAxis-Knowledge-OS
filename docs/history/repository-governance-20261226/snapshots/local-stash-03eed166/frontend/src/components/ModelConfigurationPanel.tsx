import { failureMessage } from "../presentation/labels";
import {RawReceiptButton} from "./DiagnosticConsole";
import {useAaosConfirm} from "../design-system/AaosPrimitives";
import {sameValue} from "../presentation/exchangeProof";
import {useDraftOwner} from "../workspace/draftProtection";
import { useEffect, useId, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import { ModelDirectory } from "./ModelDirectory";
import { ScanSearch } from "lucide-react";
import { diagnoseModelConnection } from "../runtime/modelConnection";
import { addLocalProfile, fillLocalBindings, localDirectoryBase, lmStudio, type LocalOption, type LocalChoices, LM_STUDIO_DEFAULT_MAX_TOKENS } from "../runtime/lmStudioPreset";
import type { ModelConfiguration, ModelPurpose, ModelLane, ModelProfile } from "../api/generated/model-configuration-contract";
import "./ModelConfiguration.css";
const purposes: ModelPurpose[] = ["answer","retest","material","companion","document_check","embedding"];
const lanes: ModelLane[] = ["fast","deep"];
const purposeNames: Record<ModelPurpose,string> = {
 answer:"AI 回答",retest:"AI 复测",material:"材料问答",companion:"日常陪伴",document_check:"文档核验",embedding:"向量嵌入",
};
function profileUses(bindings:ModelConfiguration["bindings"],profileId:string,skipMaterial?:ModelLane){
 return [...new Set(bindings.filter(row=>row.profile_id===profileId &&
  !(row.purpose==="material"&&row.lane===skipMaterial))
  .map(row=>purposeNames[row.purpose]+(row.lane==="deep"?"（深度）":"（快速）")))];
}
const blank: ModelProfile = {endpoint:lmStudio.endpoint,protocol:lmStudio.protocol,model:"",credential_ref:null,max_tokens:LM_STUDIO_DEFAULT_MAX_TOKENS,timeout_s:120};
type ConnectionStatus = {status:"idle"|"testing"|"success"|"error";message?:string;latency_ms?:number};
async function saveConfiguration(configuration:ModelConfiguration){
 const saved=await coreCommand<ModelConfiguration>("model_configuration_put",{body:{expected_revision:configuration.revision,configuration}});
 window.dispatchEvent(new Event("archeaxis-model-configuration-saved"));
 return saved;
}
export function ModelConfigurationPanel({materialBudgetLane}:{materialBudgetLane?:ModelLane}={}){
 const budgetScopeId=useId();
 const replace=useAaosConfirm(),draftOwner=useDraftOwner("model-configuration");
 const [secret,setSecret]=useState("");
 const [snapshot,setSnapshot]=useState<ModelConfiguration|null>(null);
 const [draftProfiles,setDraftProfiles]=useState<ModelConfiguration["profiles"]>({});
 const [profileEdited,setProfileEdited]=useState(false);
 const [profileId,setProfileId]=useState("local"); const [profile,setProfile]=useState<ModelProfile>(blank);
 const [bindings,setBindings]=useState<ModelConfiguration["bindings"]>([]);const [message,setMessage]=useState("");const [busy,setBusy]=useState(false);
 const [connectionStatus,setConnectionStatus]=useState<ConnectionStatus>({status:"idle"});
 const [failure,setFailure]=useState<{action:string;origin:unknown}|null>(null);
 function clearFeedback(){
  setFailure(null);setMessage("");setQuickMessage("");setConnectionStatus({status:"idle"});
  connectionRequest.current++;connectionAbort.current?.abort();
 }
 function failureLink(){
  return failure&&<RawReceiptButton label={failure.action} category="runtime" payload={failure.origin}/>;
 }
 function reportFailure(error:unknown,action="模型连接错误"){
  setFailure({action,origin:error});
  const message=error instanceof Error?error.message:"";
  if(message==="连接诊断仅支持无凭据、无查询参数的 HTTP 数值 loopback 地址。")return "只支持这台电脑的本地服务地址（例如 http://127.0.0.1:1234/v1），不要填用户名、密码或查询参数。";
  const missing=/^本地服务尚未提供 ([a-zA-Z0-9._/-]{1,120})，请先加载相应模型。$/.exec(message);
  if(missing)return `本机缺少当前用途需要的模型“${missing[1]}”，请先加载相应模型，再重试。`;
  if(message==="本机服务没有可用的对话模型；请先在 LM Studio 加载模型并启动服务。")return "请先在本机模型服务中加载对话模型并启动服务，再重试连接。";
  return failureMessage(error);
 }
 const connectionRequest=useRef(0),connectionAbort=useRef<AbortController|null>(null);
 const presetRequest=useRef(0);
 const configurationRequest=useRef(0);
 useEffect(()=>{if(materialBudgetLane)void load();return()=>{configurationRequest.current++;};},[materialBudgetLane]);
 useEffect(()=>{setDirectory(null);setQuickBusy(false);return()=>{presetRequest.current++;};},[materialBudgetLane]);
 useEffect(()=>{connectionRequest.current++;connectionAbort.current?.abort();setConnectionStatus({status:"idle"});setFailure(previous=>previous?.action==="模型配置保存错误"?previous:null);return()=>{connectionRequest.current++;connectionAbort.current?.abort();};},[profileId,profile]);
 function editing(){setDirectory(null);if(!failure){setMessage("");setQuickMessage("");}}
 function editProfile(value:ModelProfile){editing();if(value.protocol!==profile.protocol)setSecret("");setProfile(value);setProfileEdited(true);}
 function newProfile(protocol:ModelProfile["protocol"]){
  const cloud=protocol==="openai-buffered";
  const previous=profilesWithEdit();
  const prefix=cloud?"cloud":"local";
  let id=prefix;
  for(let index=2;Object.hasOwn(previous,id);index++)id=prefix+"-"+index;
  editing();setSecret("");setDraftProfiles(previous);setProfileId(id);
  setProfile({...blank,protocol,endpoint:"",timeout_s:cloud?60:blank.timeout_s});
  setProfileEdited(false);
 }
 function switchProtocol(protocol:ModelProfile["protocol"]){
  const crossesBoundary=(protocol==="openai-buffered")!==(profile.protocol==="openai-buffered");
  if(crossesBoundary&&(Object.hasOwn(draftProfiles,profileId)||bindings.some(b=>b.profile_id===profileId))){
   newProfile(protocol);
   return;
  }
  editProfile({...profile,protocol,...(crossesBoundary?{endpoint:"",model:"",credential_ref:null}:{}),
    timeout_s:protocol==="openai-buffered"?Math.min(profile.timeout_s,60):profile.timeout_s});
 }
 function profilesWithEdit(){return {...draftProfiles,...(profileEdited||Object.hasOwn(draftProfiles,profileId)?{[profileId]:profile}:{})};}
 // Saving commits every edited profile, including those no longer selected.
 const draft=profilesWithEdit();
 // The worker appends /models or /chat/completions directly to this address.
 // Show exactly what will be written, including edits on another draft tab.
 const addressChanges: {id:string;endpoint:string}[]=[];
 const saveProfiles=Object.fromEntries(Object.entries(draft).map(([id,value])=>{
  const previous=snapshot&&Object.hasOwn(snapshot.profiles,id)?snapshot.profiles[id]:undefined;
  if(materialBudgetLane||(previous?.protocol===value.protocol&&previous.endpoint===value.endpoint))return [id,value];
  const trimmed=value.endpoint.replace(/\/+$/,"");
  const base=value.protocol==="openai"?localDirectoryBase(trimmed,value.protocol):null;
  if(base&&base!==value.endpoint)addressChanges.push({id,endpoint:base});
  return [id,{...value,endpoint:base??trimmed}];
 }));
 const oldRoot=profile.protocol==="openai"&&snapshot?.profiles[profileId]?.protocol==="openai"&&
   snapshot.profiles[profileId].endpoint===profile.endpoint&&!profile.endpoint.endsWith("/v1")&&
   localDirectoryBase(profile.endpoint,profile.protocol);
 const changed=!!snapshot&&(!sameValue(snapshot.profiles,draft)||!sameValue(snapshot.bindings,bindings));
 const dirty=changed||!!secret;
 useEffect(()=>{
  window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:draftOwner,dirty}}));
 },[draftOwner,dirty]);
 useEffect(()=>()=>{window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner:draftOwner,dirty:false}}));},[draftOwner]);
 async function replaceDraft(action:"read"|"connect"){
  if(busy||quickBusy)return;
  if(dirty&&!await replace.request({
    title:"放弃未保存的修改？",
    description:action==="read"?"重读会替换模型配置草稿。":"读取本机目录后，可选择模型并确认保存。",
    cancelLabel:"保留草稿",confirmLabel:action==="read"?"放弃并重读":"放弃并连接",tone:"danger",
  }))return;
  setSecret("");
  if(action==="read")await load();else await quickConnect();
 }
 const draftNotice=changed?<p role="status">模型配置有未保存的修改。</p>:null;
 function selectProfile(id:string){editing();setSecret("");const drafts=profilesWithEdit();setDraftProfiles(drafts);setProfileId(id);setProfile(Object.hasOwn(drafts,id)?drafts[id]:blank);setProfileEdited(false);}
 async function storeCredential(){
  const value=secret;setSecret("");if(!value)return;setDirectory(null);clearFeedback();setBusy(true);
  try{const invoke=window.__TAURI__?.core?.invoke;if(!invoke)throw new Error("native_required");
   const reference=await invoke("model_credential_create",{secret:value});
   if(typeof reference!=="string"||!/^aak_cred_[a-f0-9]{32}$/.test(reference))throw new Error("invalid_reference");
   editProfile({...profile,credential_ref:reference});setMessage("凭证已存入本机安全存储；请保存配置以绑定引用。");
  }catch{setFailure({action:"凭证写入错误",origin:{operation:"model_credential_create",result:"unconfirmed"}});setMessage("安全存储写入失败，输入已清空。");}finally{setSecret("");setBusy(false);}
 }
 async function load(){setDirectory(null);clearFeedback();const request=++configurationRequest.current;setBusy(true);try{const value=await coreCommand<ModelConfiguration>("model_configuration_get");if(request!==configurationRequest.current)return;setSnapshot(value);setDraftProfiles(value.profiles);setBindings(value.bindings);const id=(materialBudgetLane?value.bindings.find(binding=>binding.purpose==="material"&&binding.lane===materialBudgetLane)?.profile_id:undefined)??(materialBudgetLane?"":Object.keys(value.profiles)[0]??"local");setProfileId(id);setProfile(Object.hasOwn(value.profiles,id)?value.profiles[id]:blank);setProfileEdited(false);setMessage(`已读取版本 ${value.revision}；保存后新请求使用用途绑定。`);}catch(error){if(request===configurationRequest.current){setFailure({action:"模型配置读取错误",origin:error});setMessage("配置读取失败，已保留草稿。");}}finally{if(request===configurationRequest.current)setBusy(false);}}
 async function save(){if(!snapshot||!changed)return;setDirectory(null);clearFeedback();setBusy(true);try{const configuration={...snapshot,profiles:saveProfiles,bindings};const value=await saveConfiguration(configuration);setSnapshot(value);setDraftProfiles(value.profiles);setBindings(value.bindings);setProfile(value.profiles[profileId]??profile);setProfileEdited(false);setMessage(materialBudgetLane?`已保存版本 ${value.revision}；请回到材料问答点击“预览材料提问”，核对后确认新请求。旧请求不会重试。`:`已保存版本 ${value.revision}，新请求生效。`);}catch(error){
   const status=(error as {status?:unknown}|null)?.status;
   setFailure({action:"模型配置保存错误",origin:error});
   setMessage(typeof status==="number"&&[400,401,403,409,422].includes(status)
    ?"保存被拒绝，请核对配置与版本。":"保存结果未知，已保留草稿，请核对后再操作。");
  }finally{setBusy(false);}}
 const [quickBusy,setQuickBusy]=useState(false);
 const [quickMessage,setQuickMessage]=useState("");
 const [directory,setDirectory]=useState<{
   request:number; configuration:ModelConfiguration; saved:ModelConfiguration["profiles"]; draftOnly:boolean
 }|null>(null);
 async function quickConnect(draftOnly=false){
  if(busy||quickBusy)return;
  if(draftOnly&&secret){setMessage("请先将密钥存入本机安全存储或清空输入，再选择本地模型。");return;}
  clearFeedback();setQuickBusy(true);setDirectory(null);
  const request=++presetRequest.current;
  try{
   const saved=draftOnly&&snapshot?snapshot:await coreCommand<ModelConfiguration>("model_configuration_get");
   if(request!==presetRequest.current)return;
   // Draft edits can be retained but never expand the list of contacted services.
   const configuration=draftOnly?{...saved,profiles:profilesWithEdit(),bindings}:saved;
   setDirectory({request,configuration,saved:saved.profiles,draftOnly});
  }catch(error){
   if(request===presetRequest.current)setQuickMessage(reportFailure(error,"模型配置读取错误"));
  }finally{if(request===presetRequest.current)setQuickBusy(false);}
 }
 async function applySelection(inventory:LocalOption[],choices:LocalChoices,single?:LocalOption){
  if(!directory||busy||quickBusy)return;
  const {configuration:current,draftOnly,request}=directory;
  setQuickBusy(true);clearFeedback();
  let submitted=false;
  try{
   const next=single?{...current,profiles:{...current.profiles}}:fillLocalBindings(current,inventory,choices,draftOnly);
   const id=single?addLocalProfile(next.profiles,single)
     :next.bindings.find(binding=>binding.purpose==="material"&&binding.lane===(materialBudgetLane??"fast"))?.profile_id??Object.keys(next.profiles)[0]??"local";
   const draftMode=draftOnly||!!single;
   setDirectory(null);
   submitted=!draftMode;
   const value=draftMode?next:await saveConfiguration(next);
   if(request!==presetRequest.current)return;
   if(!draftOnly)setSnapshot(draftMode?current:value);
   setDraftProfiles(value.profiles);setBindings(value.bindings);setProfileId(id);setProfile(value.profiles[id]??blank);setProfileEdited(false);
   if(single)setMessage("所选模型已在配置草稿中，用途保持不变。");
   else if(draftOnly)setMessage("已补齐缺失的用途绑定，保存后生效。");
   else setQuickMessage("已保存所选模型，新配置输出预算为 4096，已有配置与绑定保留。");
  }catch(error){
   if(request!==presetRequest.current)return;
   if(!submitted){
    setQuickMessage(error instanceof Error&&error.message.includes("32 个模型")?error.message:"请重新查找并选择本机目录中的模型。");
    return;
   }
   setFailure({action:"模型配置保存错误",origin:error});
   const status=(error as {status?:unknown}|null)?.status;
   setQuickMessage(typeof status==="number"&&[400,401,403,409,422].includes(status)
    ?"保存被拒绝，请重新读取模型配置并核对版本。":"未确认保存结果，请先读取模型配置核对，旧请求不会重试。");
  }finally{if(request===presetRequest.current)setQuickBusy(false);}
 }
 const chooseLocal=directory&&<ModelDirectory key={directory.request}
  configuration={directory.configuration} saved={directory.saved} draftOnly={directory.draftOnly}
  canAdd={!materialBudgetLane} onApply={applySelection} onCancel={()=>setDirectory(null)}/>;
 async function testConnection(){
  setDirectory(null);
  if(profile.protocol==="openai-buffered"){setConnectionStatus({status:"error",message:"云端配置仅在已确认的材料请求中使用；此处不发送云端诊断。"});return;}
  clearFeedback();const request=++connectionRequest.current;const controller=new AbortController();connectionAbort.current=controller;
  const timer=setTimeout(()=>controller.abort(),5000),start=performance.now();setConnectionStatus({status:"testing"});
  try{const message=await diagnoseModelConnection(profile,controller.signal);if(connectionRequest.current===request)setConnectionStatus({status:"success",message,latency_ms:Math.round(performance.now()-start)});}
  catch(error){if(connectionRequest.current===request){const summary=reportFailure(error);setConnectionStatus({status:"error",message:controller.signal.aborted?"连接诊断超时；可重试，配置草稿保留。":summary});}}
  finally{clearTimeout(timer);}
 }
 if(materialBudgetLane){
  const boundId=snapshot?.bindings.find(binding=>binding.purpose==="material"&&binding.lane===materialBudgetLane)?.profile_id;
  const bound=boundId&&snapshot&&Object.hasOwn(snapshot.profiles,boundId)&&profileId===boundId;
  const otherUses=bound&&snapshot?profileUses(snapshot.bindings,profileId,materialBudgetLane):[];
  return <section className="model-quick-start" aria-label="当前材料模型输出预算">
   {replace.dialog}<h4>材料{materialBudgetLane==="deep"?"深度":"快速"}通道的输出预算</h4>
   {bound&&snapshot?<><p>当前配置：{profileId}；模型：{profile.model}；已保存预算：{snapshot.profiles[profileId].max_tokens} token。</p>
    <details><summary>查看说明</summary><p>若模型耗尽输出预算，可调至 4096。保存不会重试旧请求。</p></details>
    {profile.protocol==="openai-buffered"?<p>这是云端配置；更高预算可能增加费用。保存设置不会发送材料。</p>:null}
    <fieldset disabled={busy||quickBusy}><legend>配置版本 {snapshot.revision}</legend>
     <p id={budgetScopeId}>{otherUses.length
      ? "共用配置，保存后也影响"+otherUses.join("、")+"的新请求。"
      : "仅影响本通道的新请求。"}</p>
     <label>最大输出 token <input aria-describedby={budgetScopeId} type="number" min="128" max="4096" step="1" value={profile.max_tokens} onChange={e=>editProfile({...profile,max_tokens:Number(e.target.value)})}/></label>
     {draftNotice}<button type="button" aria-describedby={budgetScopeId} disabled={!profileEdited||!Number.isInteger(profile.max_tokens)||profile.max_tokens<128||profile.max_tokens>4096} onClick={()=>void save()}>保存材料输出预算</button>
    </fieldset></>:snapshot?<><p>当前材料通道尚未绑定有效模型，请先明确连接并保存用途绑定。</p><button type="button" disabled={busy||quickBusy} onClick={()=>void replaceDraft("connect")}>{quickBusy?"正在连接…":"读取本机模型目录"}</button>{chooseLocal}</>:null}
   <button type="button" disabled={busy||quickBusy} onClick={()=>void replaceDraft("read")}>重新读取材料模型配置</button>
   <p role="status">{message}</p>{!quickMessage&&connectionStatus.status!=="error"&&failureLink()}{quickMessage?<p role="status">{quickMessage}{failureLink()}</p>:null}
  </section>;
 }
 const draftUses=profileUses(bindings,profileId);
 const otherShared=snapshot?Object.keys(draft).flatMap(id=>{
   if(id===profileId)return [];
   const uses=profileUses(bindings,id);
   if(uses.length<2||sameValue(draft[id],snapshot.profiles[id])&&sameValue(uses,profileUses(snapshot.bindings,id)))return [];
   return [id+"（"+uses.join("、")+"）"];
 }):[];
 const sharedScope=draftUses.length>1?budgetScopeId:undefined;
 const otherScope=otherShared.length?budgetScopeId+"-remaining":undefined;
 const saveScope=[sharedScope,otherScope].filter(Boolean).join(" ")||undefined;
 return <div className="card" style={{padding:16}}>{replace.dialog}<h2>产品模型与用途绑定</h2>{draftNotice}<section className="model-quick-start" aria-label="快速连接本机模型">
    <div className="mdl-start">
     <span className="mdl-signal"><ScanSearch size={27} aria-hidden="true"/></span>
     <div><h3>自动查找本机模型</h3><p>读取 LM Studio、Ollama 和已保存的本机服务目录。只在点击后查找。</p></div>
     <button type="button" disabled={busy||quickBusy} onClick={()=>void replaceDraft("connect")}>{quickBusy?"处理中…":"一键查找"}</button>
    </div>
    {!directory?.draftOnly&&chooseLocal}
    {quickMessage&&<p role="status">{quickMessage}{failureLink()}</p>}
    <details className="mdl-detail"><summary>查找哪些服务</summary>
     <p>LM Studio　GET http://127.0.0.1:1234/v1/models</p>
     <p>Ollama　GET http://127.0.0.1:11434/api/tags</p>
     <p>其他地址仅限已保存的本机 HTTP 回环服务。读取模型配置后可手动添加地址、协议和模型名称。</p>
    </details>
   </section><button disabled={busy||quickBusy} onClick={()=>void replaceDraft("read")}>读取模型配置</button>{snapshot&&<details className="model-advanced" open><summary>高级配置（协议、端点、凭据、用途绑定）</summary><fieldset disabled={busy||quickBusy}><legend>配置版本 {snapshot.revision}</legend><div className="model-profile-actions">
    <button type="button" onClick={()=>newProfile("openai")}>新增本地配置</button>
    <button type="button" onClick={()=>newProfile("openai-buffered")}>新增云端配置</button>
    <button type="button" onClick={()=>void quickConnect(true)}>从本机目录选择模型</button>
   </div>{directory?.draftOnly&&chooseLocal}<div className="model-pairs"><label>选择配置 <select value={profileId} onChange={e=>selectProfile(e.target.value)}>{Array.from(new Set([...Object.keys(draftProfiles),profileId])).filter(Boolean).map(id=><option key={id} value={id}>{id}</option>)}</select></label><label>配置名称 <input value={profileId} onChange={e=>selectProfile(e.target.value)} /></label></div><label>协议 <select value={profile.protocol} onChange={e=>switchProtocol(e.target.value as ModelProfile["protocol"])}><option value="openai">本地 OpenAI 兼容</option><option value="ollama">本地 Ollama</option><option value="openai-buffered">云端 OpenAI 兼容（仅材料问答）</option></select></label>
   <label>{profile.protocol==="openai-buffered"?"云端 HTTPS 服务地址 ":"本地服务地址 "}<input value={profile.endpoint} onChange={e=>{
     const endpoint=e.target.value;
     if(profile.protocol==="openai-buffered"){
      setSecret("");editProfile({...profile,endpoint,credential_ref:null});
     }else editProfile({...profile,endpoint});
    }}/></label>
   {oldRoot&&<p>已保留原服务地址。测试连接只读取 {oldRoot}/models，实际请求仍使用原地址。若服务要求 /v1，请手动补全并保存。</p>}
   {addressChanges.map(({id,endpoint})=><p key={id}>{id} 将保存为 {endpoint}</p>)}
   <button type="button" disabled={profile.protocol==="openai-buffered"||connectionStatus.status==="testing"||!profile.endpoint} onClick={()=>void testConnection()}>{connectionStatus.status==="testing"?"测试中...":"测试连接"}</button>{connectionStatus.status==="success"&&<p role="status">已找到模型，尚未测试回答。 <RawReceiptButton label="模型连接诊断" category="runtime" payload={{profile_id:profileId,endpoint:profile.endpoint,protocol:profile.protocol,model:profile.model,...connectionStatus}}/></p>}
   {connectionStatus.status==="error"&&<p role="alert">{connectionStatus.message} {failureLink()}</p>}{profile.protocol==="openai-buffered"?<><p>更换地址后需重新绑定凭证。仅支持公网 HTTPS 域名。每次材料请求单独确认上传及未知费用。</p><label>凭证引用 <input placeholder="aak_cred_ + 32 位小写十六进制" value={profile.credential_ref??""} onChange={e=>editProfile({...profile,credential_ref:e.target.value||null})}/></label><p>仅填凭证引用，请勿填密钥。</p><label>新增云端密钥 <input type="password" autoComplete="off" maxLength={2560} value={secret} onChange={e=>{editing();setSecret(e.target.value);}}/></label><button type="button" disabled={!secret||busy} onClick={()=>void storeCredential()}>存入本机安全存储</button><button type="button" disabled={!secret} onClick={()=>setSecret("")}>清空密钥输入</button><p>密钥仅存本机，请填写所选服务提供的模型 ID。</p></>:null}<label>模型名称 <input value={profile.model} onChange={e=>editProfile({...profile,model:e.target.value})}/></label>{sharedScope?<p id={sharedScope}>按当前绑定，共用配置的用途为{draftUses.join("、")}。保存后对新请求生效。</p>:null}<div className="model-pairs"><label>最大输出 token <input aria-describedby={sharedScope} type="number" min="128" max="4096" value={profile.max_tokens} onChange={e=>editProfile({...profile,max_tokens:Number(e.target.value)})}/></label><label>超时秒数 <input type="number" min="1" max={profile.protocol==="openai-buffered"?60:120} value={profile.timeout_s} onChange={e=>editProfile({...profile,timeout_s:Number(e.target.value)})}/></label></div>
   <h3>各用途使用的配置</h3>
   <p>课程讲解在学习库单独选择本地配置。跨文献比较暂无独立模型通道。向量嵌入和文档核验需手动分配。</p>
   <p>{profile.protocol==="openai-buffered"?"只有材料问答可选择云端配置。请选择快速或深度，用途不会自动切换。":"按需选择。没有绑定的用途不会自动调用其他模型。"}</p>
   <div className="model-pairs">{purposes.flatMap(purpose=>lanes.map(lane=><label key={`${purpose}-${lane}`}>{purposeNames[purpose]} / {lane==="fast"?"快速":"深度"} <select value={bindings.find(b=>b.purpose===purpose&&b.lane===lane)?.profile_id??""} onChange={e=>{editing();setBindings([...bindings.filter(b=>b.purpose!==purpose||b.lane!==lane),...(e.target.value?[{purpose,lane,profile_id:e.target.value}]:[])]);}}><option value="">未绑定</option>{Array.from(new Set([...Object.keys(draftProfiles),profileId])).filter(id=>Boolean(id)&&(purpose==="material"||(id===profileId?profile:draftProfiles[id])?.protocol!=="openai-buffered")).map(id=><option key={id} value={id}>{id}</option>)}</select></label>))}</div>{otherScope?<p id={otherScope}>本次还会保存共用配置 {otherShared.join("、")}，对新请求生效。</p>:null}<button aria-describedby={saveScope} disabled={!changed} onClick={()=>void save()}>保存配置与用途绑定</button></fieldset></details>}<p role="status">{message}</p>{!quickMessage&&connectionStatus.status!=="error"&&failureLink()}</div>;
}

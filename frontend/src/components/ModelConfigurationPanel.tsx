import { FutureHostBoundary, useFutureHostReadBasis, settingsHostObject, responseWorkspace } from "./FutureHostBoundary";
import { failureMessage } from "../presentation/labels";
import {RawReceiptButton} from "./DiagnosticConsole";
import {AaosButton,AaosField,useAaosConfirm} from "../design-system/AaosPrimitives";
import {AaosSelect} from "../design-system/AaosSelect";
import {sameValue} from "../presentation/exchangeProof";
import {useDraftOwner} from "../workspace/draftProtection";
import { useEffect, useId, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import { ModelConnectionProbe } from "./ModelConnectionProbe";
import { StructuredModelConnection } from "./StructuredModelConnection";
import { ModelDirectory } from "./ModelDirectory";
import { ScanSearch } from "lucide-react";
import { diagnoseModelConnection } from "../runtime/modelConnection";
import { validConfigurationCredentials, validCredentialReference, validLegacyCredential } from "../runtime/modelConnectionPolicy";
import { addLocalProfile, fillLocalBindings, IncompatibleLocalModel, localDirectoryBase, lmStudio, type LocalOption, type LocalChoices, LM_STUDIO_DEFAULT_MAX_TOKENS } from "../runtime/lmStudioPreset";
import type { ModelConfiguration, ModelPurpose, ModelLane, ModelProfile } from "../api/generated/model-configuration-contract";
import { modelCategories, candidateForNewPurpose, unsupportedLegacyLocalCredential, inheritedModelForPurpose, mainPurposes, emptyRouting, changeMainModel, changePurposeAssignment, ruleFor, materializeRouting } from "../runtime/modelPurposeCategories";
import "./ModelConfiguration.css";
const lanes: ModelLane[] = ["fast","deep"];
const purposeNames: Record<ModelPurpose,string> = {
 answer:"AI 回答",retest:"AI 复测",material:"材料问答",companion:"日常陪伴",document_check:"文档核验",embedding:"向量嵌入",
 rerank:"检索重排",speech_input:"语音识别",speech_output:"语音合成",vision:"视觉理解",ocr:"识别辅助",course:"学习课程",research:"科研分析",
};
function profileUses(bindings:ModelConfiguration["bindings"],profileId:string,skipMaterial?:ModelLane){
 return [...new Set(bindings.filter(row=>row.profile_id===profileId &&
  !(row.purpose==="material"&&row.lane===skipMaterial))
  .map(row=>purposeNames[row.purpose]+(row.lane==="deep"?"（深度）":"（快速）")))];
}
// A receipt here is evidence of a saved connection probe only. Neither this
// description nor a compatible binding proves that a business path has run.
const purposeRoute: Record<ModelPurpose,string> = {
 answer:"本机文本",retest:"本机文本",material:"本机 / 授权外部文本",companion:"本机 / 授权外部文本",
 document_check:"授权云端 OpenAI 兼容接口",embedding:"本机向量 · 单独绑定",rerank:"本机重排 · 单独绑定",
 speech_input:"独立本机组件",speech_output:"独立本机组件",vision:"本机视觉",ocr:"专用识别组件",
 course:"本机课程生成",research:"本机 / 授权外部文本",
};
// The settings contract can retain both lanes. The current course and global
// search interfaces each consume one fixed lane, independently of what is saved.
function configurationOnly(purpose:ModelPurpose,lane:ModelLane){
 if(purpose==="course"&&lane==="fast")return "仅保存，课程生成使用深度通道";
 if((purpose==="embedding"||purpose==="rerank")&&lane==="deep")return "仅保存，全局语义搜索使用快速通道";
 return "";
}
type ProbeObservation = Partial<Record<"inventory"|"inference","passed"|"unknown">>;
const probeKey=(config:ModelConfiguration,id:string)=>JSON.stringify([config.workspace_id,config.restore_epoch,config.revision,id]);
const blank: ModelProfile = {endpoint:lmStudio.endpoint,protocol:lmStudio.protocol,model:"",credential_ref:null,max_tokens:LM_STUDIO_DEFAULT_MAX_TOKENS,timeout_s:120};
type ConnectionStatus = {status:"idle"|"testing"|"success"|"error";message?:string;latency_ms?:number};
const credentialWarning="尚未保存：请核对所有配置的凭证引用。云端配置必须绑定本机安全存储返回的凭证引用。请勿粘贴密钥。自建服务需使用私网 IP 和端口，携带凭证时须使用 HTTPS。";
class InvalidConfigurationCredential extends Error {}
async function saveConfiguration(configuration:ModelConfiguration, previous:ModelConfiguration["profiles"]){
 if(!validConfigurationCredentials(configuration,previous))throw new InvalidConfigurationCredential(credentialWarning);
 const saved=await coreCommand<ModelConfiguration>("model_configuration_put",{body:{expected_revision:configuration.revision,configuration}});
 window.dispatchEvent(new Event("archeaxis-model-configuration-saved"));
 return saved;
}
export function ModelConfigurationPanel({materialBudgetLane,futureHostActive=false}:{materialBudgetLane?:ModelLane;futureHostActive?:boolean}={}){
 const futureHost=useFutureHostReadBasis();
 const budgetScopeId=useId();
 const advancedPanel=useRef<HTMLDetailsElement>(null);
 const revealPurpose=(key:string)=>{
   const panel=advancedPanel.current;
   if(!panel)return;
   panel.open=true;
   const heading=panel.ownerDocument.getElementById(budgetScopeId+"-purpose-"+key);
   heading?.focus({preventScroll:true});
   heading?.scrollIntoView?.({block:"start",inline:"nearest"});
 };
 const replace=useAaosConfirm(),draftOwner=useDraftOwner("model-configuration");
 const [secret,setSecret]=useState("");
 const [profileQuery,setProfileQuery]=useState("");
 const [profileScope,setProfileScope]=useState<"all"|"local"|"self_hosted"|"cloud">("all");
 const [snapshot,setSnapshot]=useState<ModelConfiguration|null>(null);
 const [probeObservations,setProbeObservations]=useState<Record<string,ProbeObservation>>({});
 const [showStructured,setShowStructured]=useState(false);
 const [draftProviders,setDraftProviders]=useState<NonNullable<ModelConfiguration["providers"]>>({});
 const [draftOptions,setDraftOptions]=useState<NonNullable<ModelConfiguration["options"]>>({});
 const [draftProfiles,setDraftProfiles]=useState<ModelConfiguration["profiles"]>({});
 const [profileEdited,setProfileEdited]=useState(false);
 const [profileId,setProfileId]=useState("local"); const [profile,setProfile]=useState<ModelProfile>(blank);
 const [preferences,setPreferences]=useState<ModelConfiguration["routing"]>();
 const [speech,setSpeech]=useState<ModelConfiguration["speech"]>();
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
 function changeSpeech(next:ModelConfiguration["speech"], changedDirection?:"speech_input"|"speech_output"){
  editing();setSpeech(next);
  // The prior generic matrix never dispatched audio. Explicit audio settings replace
  // only that direction's old placeholder rules, not unrelated model assignments.
  const remove=(purpose:ModelPurpose)=>changedDirection?purpose===changedDirection:purpose==="speech_input"||purpose==="speech_output";
  setBindings(old=>old.filter(binding=>!remove(binding.purpose)));
  setPreferences(old=>old?{...old,rules:old.rules.filter(rule=>!remove(rule.purpose))}:old);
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
 const routing={profiles:draft,bindings,providers:draftProviders,options:draftOptions,routing:preferences};
 const currentOption=draftOptions[profileId];const currentProvider=currentOption&&draftProviders[currentOption.provider_id];
 const legacyLocalCredential=unsupportedLegacyLocalCredential(routing,profileId);
 // The worker appends /models or /chat/completions directly to this address.
 // Show exactly what will be written, including edits on another draft tab.
 const addressChanges: {id:string;endpoint:string}[]=[];
 const saveProfiles=Object.fromEntries(Object.entries(draft).map(([id,value])=>{
  const previous=snapshot&&Object.hasOwn(snapshot.profiles,id)?snapshot.profiles[id]:undefined;
  if(materialBudgetLane||draftOptions[id]||(previous?.protocol===value.protocol&&previous.endpoint===value.endpoint))return [id,value];
  const trimmed=value.endpoint.replace(/\/+$/,"");
  const base=value.protocol==="openai"?localDirectoryBase(trimmed,value.protocol):null;
  if(base&&base!==value.endpoint)addressChanges.push({id,endpoint:base});
  return [id,{...value,endpoint:base??trimmed}];
 }));
 const oldRoot=profile.protocol==="openai"&&snapshot?.profiles[profileId]?.protocol==="openai"&&
   snapshot.profiles[profileId].endpoint===profile.endpoint&&!profile.endpoint.endsWith("/v1")&&
   localDirectoryBase(profile.endpoint,profile.protocol);
 const changed=!!snapshot&&(!sameValue(snapshot.profiles,draft)||!sameValue(snapshot.bindings,bindings)||!sameValue(snapshot.providers??{},draftProviders)||!sameValue(snapshot.options??{},draftOptions)||!sameValue(snapshot.routing??emptyRouting(),preferences??emptyRouting())||!sameValue(snapshot.speech??null,speech??null));
 const invalidCredentials=!validConfigurationCredentials({...routing,profiles:saveProfiles},snapshot?.profiles??{});
 function speechStatus(direction:"speech_input"|"speech_output"){
  const input=direction==="speech_input";
  const choice=input?speech?.asr:speech?.tts;
  const blocked=lanes.filter(lane=>ruleFor(routing,direction,lane)?.assignment==="disabled");
  if(choice==="disabled"||blocked.length>=(input?2:1))return dirty?"禁用草稿 · 待保存":"已禁用";
  const status=!choice?"未配置":dirty?"待保存":"已配置 · 本页未核验组件";
  return !blocked.length?status:status+(blocked[0]==="fast"?" · 音频转写已禁用":" · 视频转写已禁用");
 }
 const indexProfile=!!snapshot?.bindings.some(b=>b.purpose==="embedding"&&b.profile_id===profileId);
 const indexNotice=indexProfile?<p>此配置已绑定向量嵌入。更换模型或修改参数需要单独迁移索引，当前设置保留原配置。</p>:null;
 const dirty=changed||!!secret||showStructured;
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
  setSecret("");setShowStructured(false);
  if(action==="read")await load();else await quickConnect();
 }
 const draftNotice=changed?<p role="status">模型配置有未保存的修改。</p>:null;
 function selectProfile(id:string){editing();setSecret("");const drafts=profilesWithEdit();setDraftProfiles(drafts);setProfileId(id);setProfile(Object.hasOwn(drafts,id)?drafts[id]:blank);setProfileEdited(false);}
 async function storeCredential(){
  const value=secret;setSecret("");if(!value)return;setDirectory(null);clearFeedback();setBusy(true);
  try{const invoke=window.__TAURI__?.core?.invoke;if(!invoke)throw new Error("native_required");
   const reference=await invoke("model_credential_create",{secret:value});
   if(!validCredentialReference(reference))throw new Error("invalid_reference");
   editProfile({...profile,credential_ref:reference});setMessage("凭证已存入本机安全存储；请保存配置以绑定引用。");
  }catch{setFailure({action:"凭证写入错误",origin:{operation:"model_credential_create",result:"unconfirmed"}});setMessage("安全存储写入失败，输入已清空。");}finally{setSecret("");setBusy(false);}
 }
 async function load(){setProbeObservations({});setDirectory(null);clearFeedback();const request=++configurationRequest.current;setBusy(true);try{const value=await coreCommand<ModelConfiguration>("model_configuration_get");if(request!==configurationRequest.current)return;setSnapshot(value);setDraftProviders(value.providers??{});setDraftOptions(value.options??{});setDraftProfiles(value.profiles);setBindings(value.bindings);setPreferences(value.routing);setSpeech(value.speech);const id=(materialBudgetLane?value.bindings.find(binding=>binding.purpose==="material"&&binding.lane===materialBudgetLane)?.profile_id:undefined)??(materialBudgetLane?"":Object.keys(value.profiles)[0]??"local");setProfileId(id);setProfile(Object.hasOwn(value.profiles,id)?value.profiles[id]:blank);setProfileEdited(false);setMessage(`已读取版本 ${value.revision}；保存后新请求使用用途绑定。`);}catch(error){if(request===configurationRequest.current){setFailure({action:"模型配置读取错误",origin:error});setMessage("配置读取失败，已保留草稿。");}}finally{if(request===configurationRequest.current)setBusy(false);}}
 async function save(){if(!snapshot||!changed)return;if(invalidCredentials){setMessage(credentialWarning);return;}setDirectory(null);clearFeedback();setBusy(true);try{const configuration={...snapshot,profiles:saveProfiles,bindings:materializeRouting({...routing,profiles:saveProfiles}),...(preferences?{routing:preferences}:{}),...(Object.keys(draftProviders).length?{providers:draftProviders}:{}),...(Object.keys(draftOptions).length?{options:draftOptions}:{})};if(speech)configuration.speech=speech;else delete configuration.speech;const value=await saveConfiguration(configuration,snapshot.profiles);setSnapshot(value);setDraftProviders(value.providers??{});setDraftOptions(value.options??{});setDraftProfiles(value.profiles);setBindings(value.bindings);setPreferences(value.routing);setSpeech(value.speech);setProfile(value.profiles[profileId]??profile);setProfileEdited(false);setMessage(materialBudgetLane?`已保存版本 ${value.revision}；请回到材料问答点击“预览材料提问”，核对后确认新请求。旧请求不会重试。`:`已保存版本 ${value.revision}，新请求生效。`);}catch(error){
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
   const configuration=draftOnly?{...saved,profiles:profilesWithEdit(),bindings,...(preferences?{routing:preferences}:{}),...(Object.keys(draftProviders).length?{providers:draftProviders}:{}),...(Object.keys(draftOptions).length?{options:draftOptions}:{})}:saved;
   if(draftOnly){if(speech)configuration.speech=speech;else delete configuration.speech;}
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
   const value=draftMode?next:await saveConfiguration(next,current.profiles);
   if(request!==presetRequest.current)return;
   if(!draftOnly)setSnapshot(draftMode?current:value);
   setDraftProviders(value.providers??{});setDraftOptions(value.options??{});setDraftProfiles(value.profiles);setBindings(value.bindings);setPreferences(value.routing);setSpeech(value.speech);setProfileId(id);setProfile(value.profiles[id]??blank);setProfileEdited(false);
   if(single)setMessage("所选模型已在配置草稿中，用途保持不变。");
   else if(draftOnly)setMessage("已补齐缺失的用途绑定，保存后生效。");
   else setQuickMessage("已保存所选模型，新配置输出预算为 4096，已有配置与绑定保留。");
  }catch(error){
   if(request!==presetRequest.current)return;
   if(!submitted){
    setQuickMessage(error instanceof IncompatibleLocalModel||error instanceof Error&&error.message.includes("32 个模型")?error.message:"请重新查找并选择本机目录中的模型。");
    return;
   }
   if(error instanceof InvalidConfigurationCredential){setQuickMessage(credentialWarning);return;}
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
    {currentProvider?.destination==="self_hosted"?<p>这是自建服务。保存设置不会发送材料。</p>:
     (currentProvider?.destination==="cloud"||profile.protocol==="openai-buffered")?<p>这是云端配置；更高预算可能增加费用。保存设置不会发送材料。</p>:null}
    {indexNotice}
    <fieldset disabled={busy||quickBusy||indexProfile}><legend>配置版本 {snapshot.revision}</legend>
     <p id={budgetScopeId}>{otherUses.length
      ? "共用配置，保存后也影响"+otherUses.join("、")+"的新请求。"
      : "仅影响本通道的新请求。"}</p>
     <label>最大输出 token <input aria-describedby={budgetScopeId} type="number" min="128" max="4096" step="1" value={profile.max_tokens} onChange={e=>editProfile({...profile,max_tokens:Number(e.target.value)})}/></label>
     {draftNotice}{changed&&invalidCredentials?<p role="alert">{credentialWarning}</p>:null}<button type="button" aria-describedby={budgetScopeId} disabled={!profileEdited||invalidCredentials||!Number.isInteger(profile.max_tokens)||profile.max_tokens<128||profile.max_tokens>4096} onClick={()=>void save()}>保存材料输出预算</button>
    </fieldset></>:snapshot?<><p>当前材料通道尚未绑定有效模型，请先明确连接并保存用途绑定。</p><button type="button" disabled={busy||quickBusy} onClick={()=>void replaceDraft("connect")}>{quickBusy?"正在连接…":"读取本机模型目录"}</button>{chooseLocal}</>:null}
   <button type="button" disabled={busy||quickBusy} onClick={()=>void replaceDraft("read")}>重新读取材料模型配置</button>
   <p role="status">{message}</p>{!quickMessage&&connectionStatus.status!=="error"&&failureLink()}{quickMessage?<p role="status">{quickMessage}{failureLink()}</p>:null}
  </section>;
 }
 // Directory filters are presentation only. Preserve the selected ID even when
 // it is outside a filter; never rewrite a saved profile or binding here.
 const ids=Array.from(new Set([...Object.keys(draftProfiles),profileId])).filter(Boolean);
 const profileMatches=ids.filter(id=>{
  const item=id===profileId?profile:draftProfiles[id];
  const option=draftOptions[id];const provider=option&&draftProviders[option.provider_id];
  const destination=provider?.destination??(item?.protocol==="openai-buffered"?"cloud":"local");
  return (profileScope==="all"||profileScope===destination) &&
    (!profileQuery.trim()||[id,item?.model??"",item?.endpoint??""].some(v=>v.toLocaleLowerCase().includes(profileQuery.trim().toLocaleLowerCase())));
 });
 const visibleProfileIds=ids.filter(id=>profileMatches.includes(id)||id===profileId);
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
 return <section className="model-settings-view" aria-label="产品模型与用途绑定">{replace.dialog}
  <FutureHostBoundary page="P19" anchor="settings.models" active={futureHostActive&&!busy&&!quickBusy&&!failure&&!dirty}
    scope={futureHost.scope} object={settingsHostObject(responseWorkspace(snapshot),snapshot?.revision)} objectScope={responseWorkspace(snapshot)}/>
  <header className="model-settings-heading"><h2>产品模型与用途绑定</h2>{draftNotice}</header>
  <section className="model-quick-start" aria-label="快速连接本机模型">
    <div className="mdl-start">
     <span className="mdl-signal"><ScanSearch size={24} aria-hidden="true"/></span>
     <div><h3>自动查找本机模型</h3><p>读取 LM Studio、Ollama 和已保存的本机服务目录。只在点击后查找。</p></div>
     <div className="model-connect-actions">
      <AaosButton aria-describedby={!snapshot?budgetScopeId+"-account":undefined} disabled={busy||quickBusy} onClick={()=>void replaceDraft("read")}>读取模型配置</AaosButton>
      <AaosButton variant="primary" disabled={busy||quickBusy} onClick={()=>void replaceDraft("connect")}>{quickBusy?"处理中…":"一键查找"}</AaosButton>
     </div>
    </div>
    {!snapshot&&<p id={budgetScopeId+"-account"}>登录或断开 ChatGPT 请先读取模型配置，再选择「自定义供应商与模型」中的「官方账号授权」。</p>}
    {!directory?.draftOnly&&chooseLocal}
    {quickMessage&&<p role="status">{quickMessage}{failureLink()}</p>}
    <details className="mdl-detail"><summary>查找哪些服务</summary>
     <p>LM Studio　GET http://127.0.0.1:1234/v1/models</p>
     <p>Ollama　GET http://127.0.0.1:11434/api/tags</p>
     <p>其他地址仅限已保存的本机 HTTP 回环服务。读取模型配置后可手动添加地址、协议和模型名称。</p>
    </details>
   </section>
   {snapshot&&<nav className="model-purpose-links" aria-label="定位模型用途">
    <button type="button" onClick={()=>revealPurpose("main")}>主模型 <span>快速与深度</span></button>
    {modelCategories.map((category,index)=>category.purposes.length
     ?<button key={category.name} type="button" onClick={()=>revealPurpose(String(index))}>{category.name} <span>{category.purposes.length} 项用途</span></button>
     :<span key={category.name}>{category.name} · 预留</span>)}
   </nav>}
   {snapshot&&<details className="model-advanced" ref={advancedPanel} open><summary>高级配置（协议、端点、凭据、用途绑定）</summary>
   <fieldset disabled={busy||quickBusy}><legend>配置版本 {snapshot.revision}</legend>
    <div className="model-settings-workbench">
     <section className="model-settings-directory" aria-label="模型配置目录">
      <h3>配置目录</h3>
      <p>已保存 {Object.keys(snapshot.profiles).length} 个配置 · 筛选 {profileMatches.length} 项。</p>
      <div className="model-filter-input">
       <AaosField label="查找配置" type="search" value={profileQuery} onChange={event=>setProfileQuery(event.currentTarget.value)}/>
       {profileQuery&&<AaosButton variant="ghost" aria-label="清空配置搜索" onClick={()=>setProfileQuery("")}>清空</AaosButton>}
      </div>
      <AaosSelect<"all"|"local"|"self_hosted"|"cloud"> label="配置范围" value={profileScope} disabled={busy||quickBusy} onValueChange={setProfileScope}
       options={[{value:"all",label:"全部配置"},{value:"local",label:"本地配置"},{value:"self_hosted",label:"自建配置"},{value:"cloud",label:"云端配置"}]}/>
      <label>选择配置 <select className="aaos-input" value={profileId} onChange={e=>selectProfile(e.target.value)}>
       {visibleProfileIds.map(id=><option key={id} value={id}>{id}</option>)}
      </select></label>
      {profileId&&!profileMatches.includes(profileId)&&<p role="status">当前配置不匹配筛选，保留当前选择。</p>}
      <div className="model-profile-actions">
       <AaosButton onClick={()=>newProfile("openai")}>新增本地配置</AaosButton>
       <AaosButton onClick={()=>newProfile("openai-buffered")}>新增云端配置</AaosButton>
       <AaosButton aria-expanded={showStructured} aria-describedby={budgetScopeId+"-account"} onClick={()=>setShowStructured(v=>!v)}>自定义供应商与模型</AaosButton>
       <AaosButton onClick={()=>void quickConnect(true)}>从本机目录选择模型</AaosButton>
      </div>
      <p id={budgetScopeId+"-account"}>在「自定义供应商与模型」的接入方式中选择「官方账号授权」，可登录或断开 ChatGPT。</p>
     </section>
     <section className="model-settings-inspector" aria-label="当前配置详情">
      <div className="model-settings-inspector-title"><h3>当前配置</h3>
       <span className="model-source-tag">{currentProvider?({local:"本地",self_hosted:"自建",cloud:"云端"}[currentProvider.destination])+" · "+currentProvider.name:profile.protocol==="openai-buffered"?"云端 · 仅材料问答":"本地服务"}</span></div>
      <div className="model-pairs">
       <AaosField label="配置名称" value={profileId} aria-describedby={budgetScopeId+"-profile-name"} onChange={e=>selectProfile(e.target.value)}/>
       <label>协议 <select disabled={!!currentProvider||indexProfile} className="aaos-input" value={profile.protocol} onChange={e=>switchProtocol(e.target.value as ModelProfile["protocol"])}><option value="openai">本地 OpenAI 兼容</option><option value="ollama">{currentProvider?.destination==="self_hosted"?"自建 Ollama":"本地 Ollama"}</option><option value="openai-buffered">{currentProvider?"OpenAI Chat Completions":"云端 OpenAI 兼容（仅材料问答）"}</option>{currentProvider&&!["openai","ollama","openai-buffered"].includes(profile.protocol)&&<option value={profile.protocol}>{profile.protocol}</option>}</select></label>
      </div>
      <p id={budgetScopeId+"-profile-name"}>按名称定位或新建配置，不会重命名原配置或更改已有用途绑定。</p>
      {indexNotice}
      {legacyLocalCredential&&<section className="model-credential-section" aria-label="本机旧凭证配置恢复">
       <h4>本机旧凭证引用不支持执行</h4>
       <p>保留了旧版模型配置和用途。当前本机执行与已保存连接检测不接受此旧引用；清除的是配置草稿中的引用，不会删除安全存储中的凭证，也不会改变模型、地址或已有绑定。</p>
       <AaosButton disabled={indexProfile} onClick={()=>editProfile({...profile,credential_ref:null})}>清除本机旧凭证引用</AaosButton>
       {indexProfile&&<p>此配置已绑定向量索引，须先按原有索引迁移流程处理，不能在此修改。</p>}
      </section>}
      <AaosField readOnly={!!currentProvider||indexProfile} label={currentProvider?"供应商服务地址":profile.protocol==="openai-buffered"?"云端 HTTPS 服务地址":"本地服务地址"} value={profile.endpoint} onChange={e=>{
       const endpoint=e.target.value;
       if(profile.protocol==="openai-buffered"){setSecret("");editProfile({...profile,endpoint,credential_ref:null});}
       else editProfile({...profile,endpoint});
      }}/>
      {oldRoot&&<p>已保留原服务地址。测试连接只读取 {oldRoot}/models，实际请求仍使用原地址。若服务要求 /v1，请手动补全并保存。</p>}
      {addressChanges.map(({id,endpoint})=><p key={id}>{id} 将保存为 {endpoint}</p>)}
      <AaosField label="模型名称" readOnly={indexProfile} value={profile.model} onChange={e=>editProfile({...profile,model:e.target.value})}/>
      <div className="model-test-row">
       <AaosButton disabled={!!currentProvider||profile.protocol==="openai-buffered"||connectionStatus.status==="testing"||!profile.endpoint} onClick={()=>void testConnection()}>{connectionStatus.status==="testing"?"测试中...":"测试连接"}</AaosButton>
       <p>目录与模型名称检查，不验证推理、加载状态或回答质量。</p>
      </div>
      {connectionStatus.status==="success"&&<p role="status">已找到模型，尚未测试回答。 <RawReceiptButton label="模型连接诊断" category="runtime" payload={{profile_id:profileId,endpoint:profile.endpoint,protocol:profile.protocol,model:profile.model,...connectionStatus}}/></p>}
      {connectionStatus.status==="error"&&<p role="alert">{connectionStatus.message} {failureLink()}</p>}
      {!currentProvider&&profile.protocol==="openai-buffered"?<section className="model-credential-section" aria-label="云端凭证">
       <h4>云端凭证</h4><p>更换地址后需重新绑定凭证。仅支持公网 HTTPS 域名。每次材料请求单独确认上传及未知费用。</p>
       <AaosField label="凭证引用" autoComplete="off" spellCheck={false} aria-invalid={!validLegacyCredential(profile)} placeholder="aak_cred_ + 32 位小写十六进制" value={profile.credential_ref??""} onChange={e=>editProfile({...profile,credential_ref:e.target.value||null})}/>
       <p>仅填凭证引用，请勿填密钥。</p>
       <AaosField label="新增云端密钥" type="password" autoComplete="off" maxLength={2560} value={secret} onChange={e=>{editing();setSecret(e.target.value);}}/>
       <div className="model-profile-actions"><AaosButton disabled={!secret||busy} onClick={()=>void storeCredential()}>存入本机安全存储</AaosButton><AaosButton disabled={!secret} onClick={()=>setSecret("")}>清空密钥输入</AaosButton></div>
       <p>密钥仅存本机，请填写所选服务提供的模型 ID。</p>
      </section>:null}
      {sharedScope?<p id={sharedScope}>按当前绑定，共用配置的用途为{draftUses.join("、")}。保存后对新请求生效。</p>:null}
      <div className="model-pairs model-budget-row">
       <AaosField label="最大输出 token" readOnly={indexProfile} aria-describedby={sharedScope} type="number" min="128" max="4096" value={profile.max_tokens} onChange={e=>editProfile({...profile,max_tokens:Number(e.target.value)})}/>
       <AaosField label="超时秒数" readOnly={indexProfile} type="number" min="1" max={(currentProvider?currentProvider.destination==="cloud":profile.protocol==="openai-buffered")?60:120} value={profile.timeout_s} onChange={e=>editProfile({...profile,timeout_s:Number(e.target.value)})}/>
      </div>
     </section>
    </div>
    {!unsupportedLegacyLocalCredential(snapshot,profileId)&&<ModelConnectionProbe key={probeKey(snapshot,profileId)} configuration={snapshot} profileId={profileId} disabled={busy||quickBusy||dirty}
     onObservation={(operation,outcome)=>{const key=probeKey(snapshot,profileId);setProbeObservations(old=>({...old,[key]:{...old[key],[operation]:outcome}}));}}/>}
    {showStructured&&<StructuredModelConnection profiles={draft} providers={draftProviders} disabled={busy||quickBusy} onCancel={()=>setShowStructured(false)} onAdd={(id,next,providerId,provider,options)=>{
      editing();setDraftProfiles({...profilesWithEdit(),[id]:next});setProfileId(id);setProfile(next);setProfileEdited(false);
      setDraftProviders({...draftProviders,[providerId]:provider});setDraftOptions({...draftOptions,[id]:options});setShowStructured(false);
      setMessage("已加入供应商和模型配置草稿；请明确配置用途并保存。");
     }}/>}
    {currentProvider&&<p>供应商、服务地址和凭证保持绑定。若要更换连接，请新增配置；已登记能力和真实业务验证相互独立。</p>}
    {directory?.draftOnly&&chooseLocal}
    <section className="model-purpose-section" aria-label="各用途使用的配置">
     <h3>各用途使用的配置</h3>
     <p>回答、复测、材料问答、陪伴和科研分析默认使用快速通道。向自建或云端服务发送内容需逐次确认。检测回执只说明本次连接检测结果，实际业务另验。</p>
     {snapshot.revision===0&&<p>首次保存后，未绑定的用途不会再使用原来的本机启动配置。请一并核对检索、视觉和音频设置。</p>}
     <p>图像描述使用视觉快速通道，视频帧描述使用深度通道。仅支持声明视觉能力的本机 OpenAI 兼容或 Ollama 服务。未绑定时仍可处理视频音频与解码。</p>
     <div className="model-main-assignment"><h4 id={budgetScopeId+"-purpose-main"} tabIndex={-1}>主模型</h4><p>快速和深度通道分别设置主模型。选择“随主模型”时按顺序分配兼容模型。恢复未设置后，下次新增或调整首选主模型时可自动分配。手动绑定、明确留空和禁用的用途会保留。运行失败不会自动换模型。</p>
      {lanes.map(lane=>{const mains=(preferences?.main_models??[]).filter(m=>m.lane===lane);const label=lane==="fast"?"快速":"深度";const canAdd=mainPurposes.some(p=>candidateForNewPurpose(routing,profileId,p));return <div className="model-main-lane" key={lane}><strong>{label}主模型</strong>
       {mains.length?<ol className="model-main-list">{mains.map((m,index)=><li key={m.profile_id}><span>{m.profile_id}</span><AaosButton variant="ghost" disabled={index===0||unsupportedLegacyLocalCredential(routing,m.profile_id)} aria-label={label+"设为首选 "+m.profile_id} onClick={()=>{editing();const next=changeMainModel(routing,m.profile_id,lane,"first");setPreferences(next.routing);setBindings(next.bindings);}}>首选</AaosButton><AaosButton variant="ghost" aria-label={label+"移除主模型 "+m.profile_id} onClick={()=>{editing();const next=changeMainModel(routing,m.profile_id,lane,"remove");setPreferences(next.routing);setBindings(next.bindings);}}>移除</AaosButton></li>)}</ol>:<span>未设置主模型</span>}
       <AaosButton disabled={!canAdd||mains.some(m=>m.profile_id===profileId)||((preferences?.main_models.length??0)>=64)} onClick={()=>{editing();const next=changeMainModel(routing,profileId,lane,"add");setPreferences(next.routing);setBindings(next.bindings);}}>加入当前模型至{label}主模型</AaosButton></div>;})}
     </div>
     <table className="model-purpose-matrix"><thead><tr><th scope="col">领域 / 用途</th><th scope="col">快速</th><th scope="col">深度</th></tr></thead>
      {modelCategories.map((category,index)=><tbody key={category.name}><tr className="model-category-heading"><th tabIndex={-1} id={budgetScopeId+"-purpose-"+index} colSpan={3} scope="rowgroup">{category.name}</th></tr>
       {category.name==="音频"?<tr><td colSpan={3}><div className="model-pairs model-speech-selection">
        <label>本机语音识别<select aria-label="本机语音识别" className="aaos-input" value={speech?.asr??""} onChange={e=>changeSpeech({asr:e.target.value||"disabled",tts:speech?.tts??"disabled"},"speech_input")}>
         <option value="" disabled>未配置</option><option value="installed">使用已安装的本机转写组件</option><option value="faster-whisper-base">Whisper Base</option><option value="faster-whisper-large-v3-turbo">Whisper Large V3 Turbo</option><option value="disabled">禁用</option>
         {speech?.asr&&!["installed","disabled","faster-whisper-base","faster-whisper-large-v3-turbo"].includes(speech.asr)&&<option value={speech.asr}>{speech.asr}（已保存，需实际资源）</option>}
        </select></label>
        <label>本机语音合成<select aria-label="本机语音合成" className="aaos-input" value={speech?.tts??""} onChange={e=>changeSpeech({asr:speech?.asr??"disabled",tts:(e.target.value||"disabled") as NonNullable<ModelConfiguration["speech"]>["tts"]},"speech_output")}>
         <option value="" disabled>未配置</option><option value="installed">使用已安装的本机语音组件</option><option value="kokoro-v1_1-zh:zf_001">Kokoro 中文</option><option value="disabled">禁用</option>
        </select></label>
        <p className="model-purpose-status">语音识别 · {speechStatus("speech_input")}。语音合成 · {speechStatus("speech_output")}。</p>
        <p>音频转写和视频转写共用本机识别组件，回答朗读使用本机语音合成。外部音频协议暂未接入。选择后仍需核实组件和资源。</p>
        {preferences?.rules.some(r=>r.assignment==="disabled"&&(r.purpose==="speech_input"||r.purpose==="speech_output"))&&<p>旧通道禁用仍生效；重新选择对应音频组件可替换该旧标记。</p>}
        {speech&&<AaosButton onClick={()=>changeSpeech(undefined)}>清除音频配置</AaosButton>}
       </div></td></tr>:category.purposes.length===0?<tr><td colSpan={3}>已保留扩展位置；尚未接入执行器。</td></tr>:category.purposes.map(purpose=><tr key={purpose}><th scope="row">{purposeNames[purpose]}<small>{purposeRoute[purpose]}{purpose==="ocr"?"；模型绑定预留":purpose==="document_check"?"；本机暂未接线":""}</small></th>{lanes.map(lane=>{
       if(purpose==="document_check"&&lane==="fast")return <td key={lane}><small>预留；专业核验使用深度通道</small></td>;
       const boundId=materializeRouting(routing).find(b=>b.purpose===purpose&&b.lane===lane)?.profile_id??"";
       const lockedIndex=purpose==="embedding"&&snapshot.bindings.some(b=>b.purpose==="embedding"&&b.lane===lane);
       const options=ids.filter(id=>candidateForNewPurpose(routing,id,purpose)||id===boundId);
       const rule=ruleFor(routing,purpose,lane);
       const inherited=inheritedModelForPurpose(routing,purpose,lane);
       const blockedInherit=!!inherited&&unsupportedLegacyLocalCredential(routing,inherited.profile_id)&&rule?.assignment!=="inherit";
       const selection=rule?.assignment==="manual_empty"?":empty":rule?.assignment==="disabled"?":disable":rule?.assignment==="inherit"?":inherit":boundId;
       const observation=probeObservations[probeKey(snapshot,boundId)];
       const purposeProbe=purpose==="vision"?"视觉推理未核":purpose==="embedding"?"向量计算未核":purpose==="rerank"?"重排未核":
        observation?.inference==="passed"?"固定文本检测通过":observation?.inference==="unknown"?"文本检测未确认":"文本未检测";
       const directoryProbe=observation?.inventory==="passed"?"目录已读":observation?.inventory==="unknown"?"目录检测未确认":"目录未检测";
       const storageNote=configurationOnly(purpose,lane);
       const status=purpose==="ocr"?(rule?.assignment==="disabled"?(dirty?"禁用预留绑定待保存":"已禁用预留绑定")+"，独立识别不受影响":"模型绑定预留，独立组件另验"):
        rule?.assignment==="manual_empty"?(dirty?"留空草稿 · 待保存":"已留空 · 不会自动分配，可随时选择模型"):
        rule?.assignment==="disabled"?(dirty?"禁用草稿 · 待保存":"已禁用"):
        !boundId?(rule?.assignment==="inherit"?"无兼容主模型":options.length?"未配置":"无兼容配置"):
        dirty?"配置草稿 · 待保存":unsupportedLegacyLocalCredential(routing,boundId)?"已保存 · 此路线未适配（旧本机凭证引用不支持执行）":!candidateForNewPurpose(routing,boundId,purpose)?"已保存 · 此路线未适配":
        storageNote?"已配置":`已配置 · ${directoryProbe} · ${purposeProbe} · 本用途业务未核`;
       const statusId=`${budgetScopeId}-${purpose}-${lane}-status`;
       return <td key={lane}><label><span className="aaos-sr-only">{purposeNames[purpose]} / {lane==="fast"?"快速":"深度"}</span><select aria-label={purposeNames[purpose]+" / "+(lane==="fast"?"快速":"深度")} aria-describedby={statusId} disabled={lockedIndex} className="aaos-input" value={selection} onChange={e=>{editing();const next=changePurposeAssignment(routing,purpose,lane,e.target.value||":default");setPreferences(next.routing);setBindings(next.bindings);}}>
        <option value="">{selection?"恢复未设置":"未设置"}</option>
        {purpose!=="ocr"&&<option value=":empty">明确留空</option>}
        {mainPurposes.includes(purpose)&&<option value=":inherit" disabled={blockedInherit}>随主模型{rule?.assignment==="inherit"?(boundId?" · "+boundId:" · 无兼容模型"):""}</option>}<option value=":disable">禁用用途绑定</option>{options.map(id=><option key={id} value={id}>{id}</option>)}
       </select></label><small id={statusId} className="model-purpose-status">{status}{storageNote&&" · "+storageNote}{lockedIndex?" · 变更需迁移索引":purpose==="embedding"&&boundId?" · 保存后变更需迁移索引":""}</small></td>;})}</tr>)}
      </tbody>)}
     </table>
    </section>
    {otherScope?<p id={otherScope}>本次还会保存共用配置 {otherShared.join("、")}，对新请求生效。</p>:null}
    {changed&&invalidCredentials?<p role="alert" id={budgetScopeId+"-credentials"}>{credentialWarning}</p>:null}
    <div className="model-save-row"><AaosButton variant="primary" aria-describedby={[saveScope,changed&&invalidCredentials?budgetScopeId+"-credentials":undefined].filter(Boolean).join(" ")||undefined} disabled={!changed||invalidCredentials||showStructured} onClick={()=>void save()}>保存配置与用途绑定</AaosButton></div>
   </fieldset></details>}
   <p role="status">{message}</p>{!quickMessage&&connectionStatus.status!=="error"&&failureLink()}
 </section>;
}

import {useRef,useState} from "react";
import {ChatGptAccount} from "./ChatGptAccount";
import {MODEL_CONNECTION_PRESETS,type ModelConnectionPreset} from "../api/generated/model-connection-presets";
import {modelConnectionMethods,isConfigurableMethod,connectionMethodReferences,type ModelConnectionMethod} from "../runtime/modelConnectionMethods";
import {authFor,numericModelEndpoint,validCredentialReference} from "../runtime/modelConnectionPolicy";
import {AaosButton,AaosField} from "../design-system/AaosPrimitives";
import type {ModelConfiguration,ModelProfile,ModelProviderConnection,ModelConnectionOptions} from "../api/generated/model-configuration-contract";
type Destination=ModelProviderConnection["destination"];
type Protocol=ModelProviderConnection["protocol"];
type Capability=ModelConnectionOptions["capabilities"][number];
const protocolNames:Record<Protocol,string>={openai:"OpenAI 兼容",ollama:"Ollama","openai-buffered":"OpenAI Chat Completions","openai-responses":"OpenAI Responses",anthropic:"Anthropic Messages",gemini:"Gemini API"};
const protocols:Record<Destination,Protocol[]>={local:["openai","ollama","openai-responses"],self_hosted:["ollama","openai-buffered","openai-responses","anthropic","gemini"],cloud:["openai-buffered","openai-responses","anthropic","gemini"]};
const capabilities:Record<Capability,string>={text:"语言",reasoning:"推理",vision:"视觉",ocr:"识别",embedding:"向量",rerank:"重排",structured:"结构化",tools:"工具",stream:"流式",speech_input:"语音识别",speech_output:"语音合成"};
const token=(s:string)=>/^[A-Za-z0-9_-]{1,128}$/.test(s);
export function StructuredModelConnection({profiles,providers,disabled,onAdd,onCancel}:{
 profiles:ModelConfiguration["profiles"];providers:NonNullable<ModelConfiguration["providers"]>;disabled:boolean;
 onAdd:(id:string,profile:ModelProfile,providerId:string,provider:ModelProviderConnection,options:ModelConnectionOptions)=>void;onCancel:()=>void;
}){
 const [method,setMethod]=useState<ModelConnectionMethod>("api");
 const [destination,setDestination]=useState<Destination>("cloud"),[protocol,setProtocol]=useState<Protocol>("openai-buffered");
 const [presetId,setPresetId]=useState(""),[presetQuery,setPresetQuery]=useState("");
 const [existing,setExisting]=useState(""),[providerId,setProviderId]=useState(""),[name,setName]=useState(""),[endpoint,setEndpoint]=useState("");
 const [model,setModel]=useState(""),[id,setId]=useState(""),[displayName,setDisplayName]=useState("");
 const [credential,setCredential]=useState(""),[secret,setSecret]=useState(""),[privateAuth,setPrivateAuth]=useState(false);
 const credentialTarget=useRef(0);
 const [caps,setCaps]=useState<Capability[]>(["text"]),[context,setContext]=useState(32768),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const selected=existing?providers[existing]:undefined;
 const preset:ModelConnectionPreset|undefined=MODEL_CONNECTION_PRESETS.find(item=>item.id===presetId);
 const presetUnsupported=!!preset&&(preset.protocol==="unsupported"||preset.auth==="unsupported");
 const auth=selected?.auth??(destination==="cloud"||destination==="self_hosted"&&privateAuth?authFor(protocol):"none");
 const connection:ModelProviderConnection=selected??{name,destination,protocol,endpoint:endpoint.trim().replace(/\/+$/,""),auth,credential_ref:auth==="none"?null:credential};
 const endpointWarning=connection.destination==="local"&&!numericModelEndpoint(connection.endpoint,"local")
  ?"请输入本机 HTTP 回环地址和端口，例如 http://127.0.0.1:1234/v1。"
  :connection.destination!=="self_hosted"?"":!numericModelEndpoint(connection.endpoint,"self_hosted")
  ?"请输入私网 IP 和端口，例如 http://192.168.1.10:8080/v1。"
  :auth!=="none"&&!connection.endpoint.startsWith("https://")?"携带授权凭证的自建连接须使用 HTTPS。":"";
 const valid=isConfigurableMethod(method)&&!presetUnsupported&&token(id)&&!Object.hasOwn(profiles,id)&&!!model.trim()&&!!displayName.trim()&&
  !endpointWarning&&(selected||token(providerId)&&!Object.hasOwn(providers,providerId)&&!!name.trim()&&!!connection.endpoint&&(auth==="none"||validCredentialReference(credential)))&&caps.length>0&&Number.isSafeInteger(context)&&context>1024&&context<=2097152&&!secret;
 async function secureStore(){const value=secret,target=credentialTarget.current;setSecret("");setBusy(true);setMessage("");
  try{const invoke=window.__TAURI__?.core?.invoke;if(!invoke)throw new Error();const result=await invoke("model_credential_create",{secret:value});if(!validCredentialReference(result))throw new Error();
   if(target!==credentialTarget.current){setMessage("连接已更改。凭证已存入本机，但未绑定到新连接。");return;}
   setCredential(result);setMessage("凭证已保存为本机安全存储引用，尚未验证连接。");}
  catch{setMessage("未确认安全存储写入；密钥输入已清空。");}finally{setBusy(false);}
 }
 function resetSecret(){credentialTarget.current++;setCredential("");setSecret("");setMessage("");}
 function changeMethod(next:ModelConnectionMethod){
  setMethod(next);setExisting("");setPresetId("");setProviderId("");setName("");setEndpoint("");resetSecret();
  setDestination(next==="local_service"?"local":"cloud");setProtocol(next==="local_service"?"openai":"openai-buffered");setPrivateAuth(false);
 }
 function selectExisting(value:string){
  setExisting(value);setPresetId("");resetSecret();
  const provider=providers[value];
  if(provider){setMethod(provider.destination==="cloud"?"api":"local_service");}
 }
 function applyPreset(id:string){
  setPresetId(id);resetSecret();setModel("");setDisplayName("");setCaps(["text"]);
  const item:ModelConnectionPreset|undefined=MODEL_CONNECTION_PRESETS.find(p=>p.id===id);
  if(!item){setProviderId("");setName("");setEndpoint("");return;}
  let key=item.id;for(let n=2;Object.hasOwn(providers,key);n++)key=item.id+"-"+n;
  setProviderId(key);setName(item.name);setDestination(item.destination);setEndpoint(item.endpoint);setMethod(item.destination==="cloud"?"api":"local_service");
  if(item.protocol!=="unsupported")setProtocol(item.protocol);
  setPrivateAuth(item.destination==="self_hosted"&&item.auth!=="none"&&item.auth!=="unsupported");
 }
 const filteredPresets=MODEL_CONNECTION_PRESETS.filter(p=>p.id===presetId||!presetQuery.trim()||[p.name,p.id].some(v=>v.toLowerCase().includes(presetQuery.trim().toLowerCase())));

 return <section className="model-credential-section" aria-label="新增供应商与模型">
  <h4>供应商与模型</h4>{isConfigurableMethod(method)&&<p>自定义供应商或复用已有连接。此处只保存声明及凭证引用，不调用模型。能力和连接状态分别验证。</p>}
  <label>接入方式 <select className="aaos-input" value={method} disabled={disabled||busy} onChange={e=>changeMethod(e.target.value as ModelConnectionMethod)}>{modelConnectionMethods.map(item=><option key={item.id} value={item.id}>{item.label} · {item.status}</option>)}</select></label>
  <p>{modelConnectionMethods.find(item=>item.id===method)?.description}</p>
  {!isConfigurableMethod(method)?<div className="model-preset-note" aria-label="接入状态">
    {method==="account"&&<ChatGptAccount disabled={disabled||busy}/>}
    <p><strong>尚未接入执行器。</strong> {method==="account"?"账号授权和目录查询不授予业务调用权限。":"此方式不能加入可调用配置。"}</p>
    <ul>{connectionMethodReferences[method as keyof typeof connectionMethodReferences].map(item=><li key={item.url}><a href={item.url} target="_blank" rel="noreferrer">{item.label}</a></li>)}</ul>
    <AaosButton disabled={busy} onClick={onCancel}>取消</AaosButton>
  </div>:<>
  <label>配置来源 <select className="aaos-input" value={existing} onChange={e=>selectExisting(e.target.value)}><option value="">新建连接</option>{Object.entries(providers).map(([key,item])=><option key={key} value={key}>{item.name}</option>)}</select></label>
  {!selected&&<>
   <div className="model-pairs">
    <AaosField label="筛选供应商预设" type="search" value={presetQuery} onChange={e=>setPresetQuery(e.target.value)}/>
    <label>供应商预设 <select className="aaos-input" value={presetId} onChange={e=>applyPreset(e.target.value)}><option value="">自定义（手动配置）</option>
    {(["local","self_hosted","cloud"] as const).map(location=><optgroup key={location} label={{local:"本机",self_hosted:"自建",cloud:"云端"}[location]}>
     {filteredPresets.filter(p=>p.destination===location).map(p=><option key={p.id} value={p.id}>{p.name}{p.protocol==="unsupported"?"（尚未适配）":""}</option>)}</optgroup>)}</select></label>
   </div>
   {preset&&<div className="model-preset-note"><p>{preset.setup}</p><p>{presetUnsupported?"尚未接入此服务的正式协议；不能将其保存为可调用配置。":"预设仅填写公开连接参数；模型 ID 与凭证由用户提供，不代表已连接。"}</p><a href={preset.source} target="_blank" rel="noreferrer">官方接入说明</a></div>}
   <div className="model-pairs"><AaosField label="供应商标识" value={providerId} onChange={e=>setProviderId(e.target.value)}/><AaosField label="供应商名称" value={name} onChange={e=>setName(e.target.value)}/></div>
   <div className="model-pairs"><label>服务位置 <select className="aaos-input" value={destination} onChange={e=>{const next=e.target.value as Destination;setDestination(next);setMethod(next==="cloud"?"api":"local_service");setProtocol(protocols[next][0]);setEndpoint("");setPrivateAuth(false);resetSecret();}}><option value="local">本地</option><option value="self_hosted">自建服务</option><option value="cloud">云端</option></select></label>
   <label>服务协议 <select className="aaos-input" value={protocol} onChange={e=>{setProtocol(e.target.value as Protocol);setPrivateAuth(false);resetSecret();}}>{protocols[destination].map(p=><option key={p} value={p}>{protocolNames[p]}</option>)}</select></label></div>
   <AaosField label="服务端点" value={endpoint} onChange={e=>{setEndpoint(e.target.value);resetSecret();}}/>
   {destination==="self_hosted"&&(authFor(protocol)==="none"?<p>此自建协议只支持无凭证连接。</p>:<label><input type="checkbox" checked={privateAuth} onChange={e=>{setPrivateAuth(e.target.checked);resetSecret();}}/>使用此自建服务的授权凭证</label>)}
   {endpointWarning&&<p role="status">{endpointWarning}</p>}
   {auth!=="none"&&!endpointWarning&&<><AaosField label="安全凭证引用" value={credential} onChange={e=>setCredential(e.target.value)} autoComplete="off"/><AaosField label="写入新密钥" value={secret} type="password" autoComplete="off" maxLength={2560} onChange={e=>setSecret(e.target.value)}/><AaosButton disabled={!secret||busy||disabled} onClick={()=>void secureStore()}>写入本机安全存储</AaosButton></>}
  </>}
  <div className="model-pairs"><AaosField label="模型配置标识" value={id} onChange={e=>setId(e.target.value)}/><AaosField label="模型显示名称" value={displayName} onChange={e=>setDisplayName(e.target.value)}/></div>
  <AaosField label="服务模型 ID" value={model} onChange={e=>setModel(e.target.value)}/><AaosField label="上下文 token" type="number" min={1025} max={2097152} value={context} onChange={e=>setContext(Number(e.target.value))}/>
  <div className="model-profile-actions" aria-label="声明模型能力">{(Object.keys(capabilities) as Capability[]).map(cap=><label key={cap}><input type="checkbox" checked={caps.includes(cap)} onChange={e=>setCaps(old=>e.target.checked?[...old,cap]:old.filter(v=>v!==cap))}/>{capabilities[cap]}</label>)}</div>
  <p>能力声明不是验证结果。配置保存后，只有 Core 支持并获授权的链路可以执行。</p>{message&&<p role="status">{message}</p>}
  <div className="model-profile-actions"><AaosButton disabled={!valid||busy||disabled} variant="primary" onClick={()=>{const key=existing||providerId;onAdd(id,{endpoint:connection.endpoint,protocol:connection.protocol,credential_ref:connection.credential_ref,model:model.trim(),max_tokens:1024,timeout_s:60},key,connection,{provider_id:key,name:displayName.trim(),context_tokens:context,concurrency:1,capabilities:caps,parameters:{}});}}>加入配置草稿</AaosButton><AaosButton disabled={busy} onClick={onCancel}>取消</AaosButton></div>
 </>}</section>;
}

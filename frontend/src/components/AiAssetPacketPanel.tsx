import { useDocumentWriteLease } from "../workspace/documentSessions";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { coreCommand } from "../api/core";
import type { DocumentDto } from "../api/generated/core-contract";
import type { AiAsset, AssetContextGrant, AssetSnapshot, AssetPacketRequest, AssetPacketResponse } from "../api/generated/ai-asset-contract";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { localExpiryValue, parseLocalExpiry, expiryDescription } from "../presentation/localExpiry";
import { failureMessage } from "../presentation/labels";
import { readAssetConsumption } from "../presentation/assetConsumption";
import { ObjectReferencePicker } from "./ObjectReferencePicker";
import { RawReceiptButton } from "./DiagnosticConsole";
import { AaosButton, AaosDialog } from "../design-system/AaosPrimitives";
import { focusVisibleTarget } from "../presentation/focus";
import {useOptionalCoreWorkingState} from "../presentation/useCoreWorkingState";

type Obj=Record<string,unknown>;
const record=(v:unknown):Obj=>{if(!v||typeof v!=="object"||Array.isArray(v))throw new Error("对象不兼容");return v as Obj;};
const order=(v:unknown):unknown=>Array.isArray(v)?v.map(order):v&&typeof v==="object"?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,order(x)])):v;
const eq=(a:unknown,b:unknown)=>JSON.stringify(order(a))===JSON.stringify(order(b));
const snap=(d:DocumentDto):AssetSnapshot=>({document_id:d.document_id,version:d.version,content_sha256:d.content_sha256});
/** Human host prepares a manual packet. No peer delivery or model execution is claimed. */
export function AiAssetPacketPanel({asset,parseAsset,parseGrant,packetCommand,onUse,actionHost,draftHost,selectionBusy=false,onPendingChange}: {
  asset:DocumentDto|null;parseAsset:(v:unknown)=>AiAsset|null;parseGrant:(v:unknown)=>AssetContextGrant|null;
  packetCommand:(request:AssetPacketRequest)=>Promise<AssetPacketResponse>;onUse?:(request:AssetPacketRequest)=>void;
  actionHost?:HTMLDivElement|null;draftHost?:HTMLDivElement|null;selectionBusy?:boolean;onPendingChange?:(pending:boolean)=>void;
}) {
  const owner=useId(),mounted=useRef(true),busyRef=useRef(false),generation=useRef(0),serial=useRef(0);
  const [value,setValue]=useState<AssetContextGrant|null>(null),valueRef=useRef<AssetContextGrant|null>(null),[base,setBase]=useState<DocumentDto|null>(null),baseRef=useRef<DocumentDto|null>(null),[dirty,setDirty]=useState(false),dirtyRef=useRef(false);
  const documentLease=useDocumentWriteLease(base?.document_id);
  const [busy,setBusy]=useState(false),[error,setError]=useState<unknown>(null),[message,setMessage]=useState(""),[picking,setPicking]=useState(false),pickingRef=useRef(false),[receipt,setReceipt]=useState<AssetPacketResponse|null>(null);
  const write=useRef<{op:"document_create"|"document_draft";payload:Obj;id:string;version:number;title:string;source_id:string|null;source_revision:string|null;serial:number;value:AssetContextGrant;acknowledgedSha?:string}|null>(null),request=useRef<AssetPacketRequest|null>(null);
  const [showPacket,setShowPacket]=useState(false);
  const packetView=useRef<HTMLDivElement>(null);
  const packetToggle=useRef<HTMLButtonElement>(null);
  const grantEditorId=useId(),purposeInput=useRef<HTMLTextAreaElement>(null),focusNewGrant=useRef(false);
  const grantTrigger=useRef<HTMLButtonElement>(null),returnGrantFocus=useRef(false);
  const grantSummary=useRef<HTMLDivElement>(null),disappearingAction=useRef<HTMLElement|null>(null);
  function rememberGrantAction(element:Element|null=document.activeElement){
    disappearingAction.current=element instanceof HTMLElement&&element===document.activeElement&&grantSummary.current?.contains(element)?element:null;
  }
  useEffect(()=>{
    if(focusNewGrant.current&&value){focusNewGrant.current=false;purposeInput.current?.focus();}
    if(returnGrantFocus.current&&!value){returnGrantFocus.current=false;grantTrigger.current?.focus();}
    const action=disappearingAction.current;
    disappearingAction.current=null;
    const target=grantSummary.current;
    if(action&&!action.isConnected&&document.activeElement===document.body&&target?.isConnected&&!target.closest('[hidden],[inert],[aria-hidden="true"]'))target.focus({preventScroll:true});
  },[value,base]);
  useEffect(()=>{
    if(!receipt)setShowPacket(false);
    else if(showPacket)packetView.current?.focus({preventScroll:true});
  },[showPacket,receipt]);
  const [grantWrite,setGrantWrite]=useState<"saving"|"revoking"|null>(null);
  const [expiry,setExpiry]=useState<string|null>(null),expiryRef=useRef<string|null>(null);
  const anchoredGrant=actionHost!==undefined||draftHost!==undefined;
  const [historicalSelection,setHistoricalSelection]=useState(false);
  const [grantFieldsOpen,setGrantFieldsOpen]=useState(false);
  const [discardSavedOpen,setDiscardSavedOpen]=useState(false);
  const discardSavedRequest=useRef<{base:DocumentDto;value:AssetContextGrant;serial:number;scope:string;contextEpoch:number;opener:HTMLButtonElement;confirmed:boolean}|null>(null);
  const [clock,setClock]=useState(()=>Math.floor(Date.now()/1000));
  const expired=(time:number|null|undefined)=>time!=null&&time<=Math.floor(Date.now()/1000);
  const adoptedAsset=(doc:DocumentDto|null)=>{
    if(!doc)return false;
    try{const parsed=parseAsset(record(record(doc.editor_json).attrs).archeaxis_ai_asset);return !!parsed&&parsed.state==="adopted"&&!expired(parsed.expires_at);}catch{return false;}
  };
  // Presentation only: a title belongs to the exact previously read asset
  // identity. Never borrow a different version/hash/title or invent a title
  // for an authorization opened cold from history.
  const working=useOptionalCoreWorkingState();
  const titleScope=working?(working.server&&!["loading","blocked","recovery"].includes(working.status)?JSON.stringify([working.server.workspace_id,working.server.restore_epoch]):null):"standalone";
  const titleScopeRef=useRef(titleScope);titleScopeRef.current=titleScope;
  const knownAssetTitles=useRef<{scope:string|null;titles:Map<string,string>}>({scope:titleScope,titles:new Map()});
  useEffect(()=>{
    if(knownAssetTitles.current.scope!==titleScope)knownAssetTitles.current={scope:titleScope,titles:new Map()};
    if(titleScope===null||!asset?.title?.trim())return;
    const key=JSON.stringify(order(snap(asset))),titles=knownAssetTitles.current.titles;
    titles.set(key,asset.title);
    if(titles.size>64){
      const oldest=titles.keys().next().value;
      if(oldest!==undefined)titles.delete(oldest);
    }
  },[titleScope,asset?.document_id,asset?.version,asset?.content_sha256,asset?.title]);
  const contextKey=JSON.stringify([asset?snap(asset):null,selectionBusy]);
  const context=useRef({asset,selectionBusy,key:contextKey,epoch:0});
  context.current={asset,selectionBusy,key:contextKey,epoch:context.current.epoch+(context.current.key===contextKey?0:1)};
  const mismatchedSelection=(grant:AssetContextGrant|null)=>!!grant&&(!context.current.asset||!eq(grant.asset,snap(context.current.asset)));
  const newUseBlocked=(grant:AssetContextGrant|null)=>context.current.selectionBusy||!adoptedAsset(context.current.asset)||mismatchedSelection(grant);
  const selectionMismatch=mismatchedSelection(value);
  const grantAssetTitle=value?(asset&&eq(value.asset,snap(asset))&&asset.title.trim()?asset.title:(titleScope!==null&&knownAssetTitles.current.scope===titleScope?knownAssetTitles.current.titles.get(JSON.stringify(order(value.asset))):undefined)):undefined;
  const selectionFenced=selectionBusy||selectionMismatch||!adoptedAsset(asset);
  const savedExpiry=!!base&&value?.state==="granted"&&expired(value.expires_at);
  const historicalReadOnly=selectionFenced||savedExpiry||value?.state==="revoked";
  const canRevokeHistorical=!selectionBusy&&(!anchoredGrant||!selectionMismatch||historicalSelection);
  let assetExpiry:number|null|undefined;
  if(asset)try{assetExpiry=parseAsset(record(record(asset.editor_json).attrs).archeaxis_ai_asset)?.expires_at;}catch{/* failed parse remains non-adopted */}
  // Render expiry promptly; operations also check the current time at invocation.
  useEffect(()=>{
    const candidates=[value?.expires_at,assetExpiry].filter((end):end is number=>end!=null&&end>Math.floor(Date.now()/1000));
    if(!candidates.length)return;
    const end=Math.min(...candidates);
    const timer=window.setTimeout(()=>setClock(Math.floor(Date.now()/1000)),Math.min(2_147_000_000,Math.max(1,end*1000-Date.now()+10)));
    return()=>window.clearTimeout(timer);
  },[value?.expires_at,assetExpiry,clock]);
  function publish(){const pending=dirtyRef.current||!!write.current||!!request.current||pickingRef.current||busyRef.current||expiryRef.current!==null;onPendingChange?.(pending);window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner,dirty:pending}}));}
  function setGrant(v:AssetContextGrant|null,b:DocumentDto|null,isDirty:boolean){valueRef.current=v;baseRef.current=b;dirtyRef.current=isDirty;setValue(v);setBase(b);setDirty(isDirty);publish();}
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;generation.current++;onPendingChange?.(false);window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner,dirty:false}}));};},[]);
  function edit(change:Partial<AssetContextGrant>){if(newUseBlocked(valueRef.current)||write.current||!valueRef.current||busyRef.current||!documentLease.canWrite||valueRef.current.state==="revoked"||(baseRef.current&&valueRef.current.state==="granted"&&expired(valueRef.current.expires_at)))return;serial.current++;setGrant({...valueRef.current,...change,state:"candidate"},baseRef.current,true);setReceipt(null);}
  function start(){if(context.current.selectionBusy||pickingRef.current)return;if(dirtyRef.current||write.current||request.current||busyRef.current||expiryRef.current!==null){setMessage("请先处理未确认的授权。");return;}if(!asset){setMessage("请先选择已保存的资产。");return;}let v:AiAsset|null=null;try{v=parseAsset(record(record(asset.editor_json).attrs).archeaxis_ai_asset);}catch{setError("不兼容资产只读，不能授权。");return;}if(!v||v.state!=="adopted"||expired(v.expires_at)){setMessage("请先采用尚未到期的资产再授权。");return;}setHistoricalSelection(false);setGrantFieldsOpen(false);generation.current++;serial.current++;setReceipt(null);setError(null);setMessage("");focusNewGrant.current=true;setGrant({schema:"archeaxis.asset-context-grant/v1",asset:snap(asset),purpose:"",consumer:"manual-context-packet",operations:["read_packet"],authorization_basis:"",expires_at:null,state:"candidate"},null,true);}
  async function open(s:AssetSnapshot,doc:DocumentDto){if(context.current.selectionBusy)return;if(dirtyRef.current||write.current||request.current||busyRef.current||expiryRef.current!==null){setError("当前授权草稿保留。");return;}let grant:AssetContextGrant|null=null;try{grant=parseGrant(record(record(doc.editor_json).attrs).archeaxis_asset_context_grant);}catch{setError("不兼容授权只读。");return;}if(!grant||!eq(s,snap(doc))){setError("未知授权只读。");return;}generation.current++;serial.current++;setReceipt(null);setError(null);setMessage("");rememberGrantAction();setHistoricalSelection(true);setGrantFieldsOpen(false);setGrant(structuredClone(grant),doc,false);pickingRef.current=false;setPicking(false);publish();}
  async function save(state?:AssetContextGrant["state"]){try{await documentLease.write(()=>saveGrant(state));}catch(error){setError(error);}}
  async function saveGrant(state?:AssetContextGrant["state"]){if(context.current.selectionBusy||!valueRef.current||busyRef.current||pickingRef.current||expiryRef.current!==null)return;if(state!=="revoked"&&(newUseBlocked(valueRef.current)||(baseRef.current&&valueRef.current.state==="granted"&&expired(valueRef.current.expires_at)))){setMessage("请先选择授权绑定的固定资产，再修改或创建新使用。");return;}if(state==="revoked"&&((anchoredGrant&&mismatchedSelection(valueRef.current)&&!historicalSelection)||!baseRef.current||dirtyRef.current||valueRef.current.state!=="granted"||request.current))return;
    if(write.current){setMessage("请先核对原保存结果。");return;}if(state===undefined&&valueRef.current.state==="granted"&&!dirtyRef.current)return;
    if(state==="granted"&&expired(valueRef.current.expires_at)){setError("授权期限已到，请核对期限后重新明确授权。");return;}if(state==="granted"&&(!valueRef.current.purpose.trim()||!valueRef.current.authorization_basis.trim())){setError("授权前请填写用途和依据。");return;}
    busyRef.current=true;setBusy(true);setMessage("");setGrantWrite(state==="revoked"?"revoking":"saving");setError(null);publish();try{if(!write.current){const v=structuredClone({...valueRef.current,...(state?{state}:{})}),b=baseRef.current,old=b?record(b.editor_json):{type:"doc",content:[]},editor={...old,attrs:{...(old.attrs?record(old.attrs):{}),archeaxis_asset_context_grant:v}},id=`assetgrant_${crypto.randomUUID()}`;
      write.current=b?{op:"document_draft",payload:{document_id:b.document_id,body:{expected_version:b.version,editor_json:editor}},id:b.document_id,version:b.version+1,title:b.title,source_id:b.source_id,source_revision:b.source_revision,serial:serial.current,value:v}:{op:"document_create",payload:{body:{create_request_id:id,title:"AI 资产使用授权",editor_json:editor}},id:await documentRequestIdentity(id),version:1,title:"AI 资产使用授权",source_id:null,source_revision:null,serial:serial.current,value:v};}
      const f=write.current;
      const written=await coreCommand<DocumentDto>(f.op,structuredClone(f.payload));
      if(!matchesGrant(f,written))throw new Error("授权响应与提交的版本不符。");
      f.acknowledgedSha=written.content_sha256;
      await verifySaved(f);
    }catch(e){
      const status=(e as {status?:number})?.status;
      const refused=!write.current?.acknowledgedSha&&[400,401,403,409,422].includes(status??0);
      if(refused)write.current=null;
      setError(e);setMessage(refused?"授权变更被拒绝，请重新读取记录确认当前状态。":"授权保存待核对，未自动重试。");
    }finally{busyRef.current=false;if(mounted.current){setGrantWrite(null);setBusy(false);publish();}}}
  type Pending=NonNullable<typeof write.current>;
  function matchesGrant(f:Pending,d:DocumentDto){
    return d.document_id===f.id&&d.version===f.version&&d.title===f.title&&d.source_id===f.source_id&&
      d.source_revision===f.source_revision&&eq(d.editor_json,record(f.payload.body).editor_json)&&
      eq(parseGrant(record(record(d.editor_json).attrs).archeaxis_asset_context_grant),f.value);
  }
  async function verifySaved(f:Pending){
    const read=await coreCommand<DocumentDto>("document_get",{document_id:f.id});
    if(!mounted.current||write.current!==f||!valueRef.current)return;
    if(!matchesGrant(f,read)||(f.acknowledgedSha!==undefined&&read.content_sha256!==f.acknowledgedSha))
      throw new Error("授权回读不一致，尚未确认。");
    write.current=null;
    setGrant(serial.current===f.serial?f.value:valueRef.current,read,serial.current!==f.serial);
    setMessage(f.value.state==="revoked"?"授权已撤回，历史记录和此前取出的手工包保留。":"已保存并核对授权。");
  }
  async function recheck(){
    if(context.current.selectionBusy||busyRef.current||!write.current)return;
    busyRef.current=true;setBusy(true);setError(null);
    try{await verifySaved(write.current);}
    catch(error){setError(error);setMessage("仍未核对到原保存结果，本次只读取记录。");}
    finally{busyRef.current=false;if(mounted.current){setGrantWrite(null);setBusy(false);publish();}}
  }
  async function packet(){const grant=valueRef.current,b=baseRef.current;if(!grant||!b||newUseBlocked(grant)||(!request.current&&expired(grant.expires_at))||busyRef.current||write.current||pickingRef.current||expiryRef.current!==null||(!request.current&&(dirtyRef.current||grant.state!=="granted")))return;
    if(grant.consumer!=="manual-context-packet"||!grant.operations.includes("read_packet")){setError("请先授权准备手工包。");return;}
    busyRef.current=true;setBusy(true);setError(null);setMessage("");publish();try{if(!request.current)request.current={request_id:`packet_${crypto.randomUUID()}`,grant:snap(b),asset:structuredClone(grant.asset),purpose:grant.purpose,consumer:"manual-context-packet",operation:"read_packet"};const f=request.current,result=await packetCommand(structuredClone(f));
      const r=result.receipt,p=result.packet;if(r.request_id!==f.request_id||!eq(r.asset,f.asset)||!eq(r.grant,f.grant)||r.purpose!==f.purpose||r.consumer!==f.consumer||r.operation!==f.operation||r.packet_sha256!==result.packet_sha256||p.purpose!==f.purpose||p.consumer!==f.consumer||!eq(p.asset,f.asset)||!eq(p.grant,f.grant)||p.operation!=="read_packet"||!/^[a-f0-9]{64}$/.test(result.packet_sha256)||!/^[a-f0-9]{64}$/.test(r.request_sha256)||r.tool_execution!=="NOT_EXECUTED"||r.grants_machine_qualification!==false||r.grants_human_mastery!==false||p.reference_only_sources!==true||p.items.some(item=>item.engine_execution!=="NOT_EXECUTED"||item.grants_professional_truth!==false||item.grants_human_mastery!==false||item.grants_machine_qualification!==false)||r.delivery_status!=="PREPARED_NOT_SENT_TO_PEER"||r.model_execution!=="NOT_EXECUTED"||p.tool_execution!=="NOT_EXECUTED"||p.private_session_access!==false||p.machine_qualification!==false||p.human_mastery!==false||p.professional_truth!==false||!p.items.length||!eq(p.items[0].snapshot,f.asset))throw new Error("上下文包身份或安全回执不符");request.current=null;setReceipt(result);setMessage("");
    }catch(e){
      const refused=[400,401,403,409,422].includes((e as {status?:number})?.status??0);
      if(refused)request.current=null;
      setError(e);
      setMessage(refused?"本次手工包请求被拒绝，请重新核对固定版本和使用授权。":"手工包结果待核对，可重试原请求。");
    }finally{busyRef.current=false;if(mounted.current){setBusy(false);publish();}}}
  async function use(operation:"answer"|"retest"){
    if(!baseRef.current||!valueRef.current||newUseBlocked(valueRef.current)||expired(valueRef.current.expires_at)||valueRef.current.state!=="granted"||!valueRef.current.operations.includes(operation)||dirtyRef.current||busyRef.current||write.current||request.current||expiryRef.current!==null)return;
    const g=++generation.current,contextEpoch=context.current.epoch;let selected:AssetPacketRequest|undefined;
    busyRef.current=true;setBusy(true);setError(null);publish();
    try{const current=await readAssetConsumption(snap(baseRef.current),operation);if(mounted.current&&g===generation.current&&context.current.epoch===contextEpoch){selected=structuredClone(current.request);setMessage("已选资产，仍需知识授权。");}}
    catch(e){if(mounted.current&&g===generation.current)setError(e);}
    finally{busyRef.current=false;if(mounted.current){setBusy(false);publish();}}
    // Release this owner's read lock before the host evaluates its navigation guard.
    if(selected&&mounted.current&&g===generation.current&&context.current.epoch===contextEpoch&&!newUseBlocked(valueRef.current)&&!expired(valueRef.current?.expires_at))onUse?.(selected);
  }
  let savedGrant:AssetContextGrant|null=null;
  if(base&&value)try{
    const reading=parseGrant(record(record(base.editor_json).attrs).archeaxis_asset_context_grant);
    if(reading&&eq(reading.asset,value.asset))savedGrant=reading;
  }catch{/* 不兼容回读不能显示为有效授权。 */}
  const grantStatus=grantWrite==="revoking"?"正在撤销，等待核对保存结果。":
    grantWrite==="saving"?"正在保存授权，等待核对。":
    write.current?"授权保存结果待核对，未自动重试。":
    !base?"授权草稿，尚未生效。":
    !savedGrant?"此固定版本的授权待核对。":
    savedGrant.state==="revoked"?"已撤销此固定版本的授权。":
    savedGrant.state==="candidate"?"已读回授权候选，尚未生效。":
    savedGrant.expires_at!=null&&savedGrant.expires_at<=Math.floor(Date.now()/1000)?"此固定版本的授权已过期。":
    "已读回此固定版本的授权记录；使用前仍需核对。";
  // Visibility mirrors start() only. Core still checks the fixed version at write/use.
  const adopted = adoptedAsset(asset);
  const isNewDraft=!!value&&!base;
  function cancelNewGrant(){
    if(!valueRef.current||baseRef.current||busyRef.current||pickingRef.current||write.current||request.current)return;
    generation.current++;serial.current++;expiryRef.current=null;setExpiry(null);
    setReceipt(null);setError(null);setMessage("");returnGrantFocus.current=true;setGrant(null,null,false);
  }
  function canDiscardSaved(){return !!baseRef.current&&!!valueRef.current&&dirtyRef.current&&!busyRef.current&&!write.current&&!request.current&&!pickingRef.current&&expiryRef.current===null&&!context.current.selectionBusy&&titleScopeRef.current!==null;}
  function requestDiscardSaved(opener:HTMLButtonElement){
    if(!canDiscardSaved()||!baseRef.current||!valueRef.current||titleScopeRef.current===null)return;
    discardSavedRequest.current={base:baseRef.current,value:valueRef.current,serial:serial.current,scope:titleScopeRef.current,contextEpoch:context.current.epoch,opener,confirmed:false};
    setDiscardSavedOpen(true);
  }
  async function confirmDiscardSaved(){
    const req=discardSavedRequest.current;
    const sameDraft=()=>!!req&&mounted.current&&req.base===baseRef.current&&req.value===valueRef.current&&req.serial===serial.current&&req.scope===titleScopeRef.current&&req.contextEpoch===context.current.epoch;
    if(!req||!sameDraft()||!canDiscardSaved()){
      setDiscardSavedOpen(false);setMessage("当前授权或草稿已变化，未放弃任何修改。");return;
    }
    req.confirmed=true;setDiscardSavedOpen(false);busyRef.current=true;setBusy(true);setError(null);publish();
    try{
      // Read only; do not submit new version or change the old grant. A changed,
      // unavailable or fenced read is not permission to restore an old grant.
      const read=await coreCommand<DocumentDto>("document_get",{document_id:req.base.document_id});
      if(!sameDraft()){if(mounted.current)setMessage("工作区或选择已变化，未放弃当前草稿。");return;}
      const original=parseGrant(record(record(read.editor_json).attrs).archeaxis_asset_context_grant);
      if(!original||!eq(snap(read),snap(req.base))||read.title!==req.base.title||read.source_id!==req.base.source_id||read.source_revision!==req.base.source_revision||!eq(read.editor_json,req.base.editor_json)||!eq(read.context_grant_access,req.base.context_grant_access)||read.context_grant_access?.fenced)throw new Error("保存授权的身份或状态已变化。");
      generation.current++;serial.current++;setGrantFieldsOpen(false);
      setGrant(structuredClone(original),read,false);setMessage("已放弃未保存修改，已保存授权版本不变。");
    }catch(error){
      if(!sameDraft())return;
      // The user explicitly chose to discard local edits. An unavailable exact
      // read clears the local selection, never marks the original as revoked or valid.
      generation.current++;serial.current++;setGrantFieldsOpen(false);setGrant(null,null,false);setError(error);
      setMessage("已放弃未保存修改；原授权状态未核对，请重新选择已保存的授权。");
    }finally{busyRef.current=false;if(mounted.current){setBusy(false);publish();}}
  }
  function restoreDiscardSavedFocus(event:Event){
    event.preventDefault();const req=discardSavedRequest.current;discardSavedRequest.current=null;if(!req)return;
    focusVisibleTarget(req.confirmed?grantSummary.current:req.opener,grantSummary.current);
  }
  const readyForUse=!!value&&!!base&&!!savedGrant&&savedGrant.state==="granted"&&eq(savedGrant,value)&&!selectionFenced&&!savedExpiry&&!dirty&&!busy&&!write.current&&!request.current&&expiry===null&&value.state==="granted";
  const manualPrimary=readyForUse&&value?.consumer==="manual-context-packet"&&value.operations.includes("read_packet");
  const localPrimary=readyForUse&&value?.consumer==="local-machine"&&onUse?(value.operations.includes("answer")?"answer":value.operations.includes("retest")?"retest":null):null;
  function assetUnavailableSummary(){
    if(!asset)return "没有可操作的当前固定版本。";
    try{
      const parsed=parseAsset(record(record(asset.editor_json).attrs).archeaxis_ai_asset);
      if(parsed?.state==="candidate")return "此固定版本尚未采用，不能新建使用授权。";
      if(parsed?.state==="withdrawn")return "此固定版本的资产已撤回，不能新建使用授权。";
      if(parsed?.state==="adopted"&&expired(parsed.expires_at))return "此固定资产已到期，不能新建使用授权。";
    }catch{/* Keep the original permission gates; describe only the unreadable content. */}
    return "此固定资产的内容尚无法识别，不能新建使用授权。";
  }
  const currentGrantSummary=selectionBusy?"正在读取另一固定版本，使用操作暂停。":!adopted?assetUnavailableSummary():!value||selectionMismatch?"当前固定版本的使用授权尚未读取核对。":write.current||grantWrite?grantStatus:dirty||expiry!==null?"授权编辑尚未保存；当前使用已暂停。":grantStatus;
  const newGrant = adopted && <AaosButton ref={grantTrigger} variant={manualPrimary||localPrimary||isNewDraft||write.current?"secondary":"primary"} className={manualPrimary||localPrimary||isNewDraft||write.current?undefined:"tide-primary"} aria-controls={grantEditorId}
    disabled={selectionBusy||busy||dirty||picking||!!write.current||!!request.current||expiry!==null}
    onClick={start}>为当前已采用资产新建授权</AaosButton>;

  const grantTextFields = value ? <div className="tide-grant-text-fields">
    <label>使用用途<textarea ref={purposeInput} disabled={historicalReadOnly||busy||!documentLease.canWrite||!!write.current||value.state==="revoked"} value={value.purpose} onChange={e=>edit({purpose:e.target.value})}/></label>
    <label>使用授权依据<textarea disabled={historicalReadOnly||busy||!documentLease.canWrite||!!write.current||value.state==="revoked"} value={value.authorization_basis} onChange={e=>edit({authorization_basis:e.target.value})}/></label>
  </div> : null;
  const mayConfirm=!!value&&value.state!=="granted"&&!!value.purpose.trim()&&!!value.authorization_basis.trim()&&!expired(value.expires_at)&&expiry===null;
  const grantActions=value?<><div className="tide-ai-actions tide-grant-primary">
    <AaosButton variant={mayConfirm||value.state==="granted"?"secondary":"primary"} className={mayConfirm||value.state==="granted"?undefined:"tide-primary"} disabled={historicalReadOnly||busy||!!write.current||expiry!==null||(value.state==="granted"&&!dirty)} onClick={()=>void save()}>保存授权候选</AaosButton>
    <AaosButton variant={mayConfirm?"primary":"secondary"} className={mayConfirm?"tide-primary":undefined} disabled={historicalReadOnly||busy||!!write.current||expiry!==null||!mayConfirm} onClick={()=>void save("granted")}>
      {value.consumer==="manual-context-packet"?"明确授权手工包":"明确授权本地机器"}
    </AaosButton>
  </div>{value.state==="candidate"&&!mayConfirm?<p className="tide-ai-muted">明确授权前须填写用途和授权依据，核对使用端、操作及期限。保存候选不会授权。</p>:null}</>:null;
  const grantSafetyActions=value?<div className="tide-ai-actions tide-grant-history-actions">
    {base&&dirty?<AaosButton type="button" variant="secondary" disabled={!canDiscardSaved()} onClick={event=>requestDiscardSaved(event.currentTarget)}>放弃授权未保存修改</AaosButton>:null}
     {value.state==="granted"&&base&&!dirty&&!write.current?<AaosButton data-context-surface="grant-record" data-context-identity={JSON.stringify([base.document_id,base.version,base.content_sha256])} data-context-command="remove" data-context-confirm="撤回这份已保存的使用授权，保留历史记录。" data-context-reason="请核对权限、授权状态或未完成的请求" disabled={!canRevokeHistorical||busy||!documentLease.canWrite||!!request.current||expiry!==null} onClick={event=>{rememberGrantAction(event.currentTarget);void save("revoked");}}>撤回使用授权</AaosButton>:null}
    {write.current?<AaosButton data-context-command="inspect" disabled={selectionBusy||busy} onClick={event=>{rememberGrantAction(event.currentTarget);void recheck();}}>核对原保存结果</AaosButton>:null}
  </div>:null;
  const manualButton=value?<AaosButton variant={manualPrimary||request.current?"primary":"secondary"} className={manualPrimary||request.current?"tide-primary":undefined}
    disabled={selectionFenced||(!request.current&&savedExpiry)||showPacket||value.consumer!=="manual-context-packet"||busy||expiry!==null||!!write.current||(!request.current&&(dirty||value.state!=="granted"||!value.operations.includes("read_packet")))}
    onClick={()=>void packet()}>{request.current?"重试原手工包请求":"准备手工上下文包"}</AaosButton>:null;
  const localButton=(op:"answer"|"retest")=>value?<AaosButton key={op} variant={localPrimary===op?"primary":"secondary"} className={localPrimary===op?"tide-primary":undefined}
    disabled={historicalReadOnly||busy||dirty||expiry!==null||!!write.current||!!request.current||value.state!=="granted"||!value.operations.includes(op)}
    onClick={()=>void use(op)}>{op==="answer"?"使用实际资产授权进入回答":"使用实际资产授权进入复测"}</AaosButton>:null;
  const portalNext=manualPrimary?manualButton:localPrimary?localButton(localPrimary):newGrant;
  const scopeGrant=asset&&value&&!selectionMismatch&&base&&!selectionBusy?savedGrant:null;
  const nextGrantAction=selectionBusy?"等待固定版本读回":write.current||grantWrite?"核对原保存结果":request.current?"核对原手工包请求":dirty||expiry!==null?"保存或处理授权草稿":!adopted?"核对固定资产与采用状态":manualPrimary?"准备手工包（不自动外发）":localPrimary?localPrimary==="answer"?"进入本地回答":"进入独立复测":scopeGrant?.state==="revoked"?"查阅历史或另行授权":"选择已保存授权或另行明确授权";
  const grantFields=value?<>{!isNewDraft?grantTextFields:null}<label>授权到期时间（本地时间）<input type="datetime-local" step="1" disabled={historicalReadOnly||busy||!documentLease.canWrite||!!write.current||value.state==="revoked"} value={expiry??localExpiryValue(value.expires_at)??""} onChange={e=>{if(historicalReadOnly)return;expiryRef.current=e.target.value;setExpiry(e.target.value);publish();}}/></label><p>当前到期：{expiryDescription(value.expires_at)}{expiry!==null?" · 请应用或取消修改":""}</p>{localExpiryValue(value.expires_at)===null?<><p role="status">日期选择器无法显示原到期时间，已保留原值。</p><button disabled={historicalReadOnly||busy||!documentLease.canWrite||value.state==="revoked"} onClick={()=>{if(historicalReadOnly)return;expiryRef.current="";setExpiry("");publish();}}>修改为不限时</button></>:null}{expiry!==null?<><button disabled={historicalReadOnly||busy||!documentLease.canWrite||value.state==="revoked"} onClick={()=>{if(historicalReadOnly)return;try{const n=parseLocalExpiry(expiry, value.expires_at);edit({expires_at:n});expiryRef.current=null;setExpiry(null);publish();}catch(e){setError(e instanceof Error?e.message:"到期时间无效，原时间保留。");}}}>应用授权到期时间</button><button onClick={()=>{expiryRef.current=null;setExpiry(null);publish();}}>取消授权到期时间修改</button></>:null}<label>授权使用端<select disabled={historicalReadOnly||busy||value.state==="revoked"||!!write.current||!!request.current} value={value.consumer} onChange={e=>edit({consumer:e.target.value as AssetContextGrant["consumer"],operations:e.target.value==="local-machine"?["answer"]:["read_packet"]})}><option value="manual-context-packet">手工上下文包</option><option value="local-machine">本地机器回答与复测</option></select></label>{value.consumer==="local-machine"?<fieldset disabled={historicalReadOnly||busy||value.state==="revoked"||!!write.current||!!request.current}><legend>独立允许的模型用途</legend>{(["answer","retest"] as const).map(op=><label key={op}><input type="checkbox" checked={value.operations.includes(op)} onChange={e=>edit({operations:e.target.checked?[...value.operations,op]:value.operations.filter(x=>x!==op)})}/>{op==="answer"?"回答":"独立复测"}</label>)}</fieldset>:null}{grantActions}</>:null;
  const panel=<section aria-label="资产使用授权与手工交换" className="tide-ai-panel tide-ai-grant" data-context-surface="asset-authorization" data-context-identity={JSON.stringify([base?.document_id,base?.version,base?.content_sha256])} data-context-readonly={!documentLease.canWrite}>
  {isNewDraft?<div className="tide-ai-actions tide-asset-editor-heading"><h3>新建固定版本授权</h3>
    {!write.current&&!request.current?<button type="button" disabled={busy||picking} onClick={cancelNewGrant}>取消授权草稿</button>:null}</div>:<h3>使用授权与手工上下文包</h3>}
  <AaosDialog role="alertdialog" title="放弃授权未保存修改？" description="只放弃本地编辑，并重新读取原保存的固定授权；此操作不会修改或撤回原授权。" open={discardSavedOpen} onOpenChange={setDiscardSavedOpen} onCloseAutoFocus={restoreDiscardSavedFocus}>
     <AaosButton type="button" variant="secondary" onClick={()=>setDiscardSavedOpen(false)}>继续编辑</AaosButton>
     <AaosButton type="button" variant="primary" onClick={()=>void confirmDiscardSaved()}>确认放弃</AaosButton>
   </AaosDialog>
   {receipt&&showPacket?<div className="tide-ai-body tide-packet-result" role="region" aria-label="手工包内容"
     tabIndex={0} ref={packetView} onKeyDown={event=>{
       if(event.key==="Escape"&&!event.nativeEvent.isComposing&&!event.defaultPrevented){
         event.preventDefault();event.stopPropagation();setShowPacket(false);packetToggle.current?.focus();
       }
     }}>
     <p>准备时的用途：{receipt.packet.purpose}</p>
     {receipt.packet.items.map(item=><article key={item.snapshot.document_id}>
       <h4>资产 v{item.snapshot.version}</h4><details className="tide-reference-technical"><summary>手工包固定指纹</summary><p>{item.snapshot.content_sha256}</p></details>
       <p>{typeof item.content==="string"?item.content:JSON.stringify(item.content,null,2)}</p>
       <p>来源 {item.provenance.length} 项 · 适用范围 {item.scope.length} 项</p>
       {item.reference_states?.map((state,i)=><p key={i}>
         {i<item.scope.length?"范围 "+(i+1):"来源 "+(i+1-item.scope.length)} · {({
           current:"当前版本",superseded:"已有后续版本",not_current:"非当前版本",
           unavailable:"无法读取",not_applicable:"固定引用，不适用知识版本判断",
         })[state.currentness]}
       </p>)}
       {!item.reference_states&&<p>此版本未返回引用状态。</p>}
     </article>)}
  </div>:null}
  <div className="tide-ai-body" id={grantEditorId} role="region" aria-label="固定版授权" tabIndex={0} ref={grantSummary} hidden={!!receipt&&showPacket}>
  {!documentLease.canWrite?<p role="status">另一视图正在编辑，当前只读。</p>:null}{value&&!anchoredGrant&&newGrant}{!isNewDraft?<><details><summary>查看说明</summary><p>手工包仅包含选定版本，准备后不会自动发送或执行。</p></details><button disabled={selectionBusy||busy||dirty||!!write.current||!!request.current} onClick={()=>{if(context.current.selectionBusy)return;pickingRef.current=true;setPicking(true);publish();}}>选择已保存资产授权</button></>:null}
  {picking?<><ObjectReferencePicker disabled={selectionBusy||busy} onSnapshot={(s,d)=>void open(s,d)}/><button onClick={()=>{pickingRef.current=false;setPicking(false);publish();}}>取消授权选择</button></>:null}
  {value?<><p className="tide-grant-draft-status">{selectionMismatch?"历史授权（非当前选项）：":"授权绑定："}{grantAssetTitle??"固定资产标题待核对"} · v{value.asset.version}</p>{selectionMismatch?<p role="status">此授权与当前所选资产不同，仍绑定原固定资产，不代表当前资产已获得授权。可查看或撤回旧授权；发起新使用或修改前请先选择其绑定资产。{!canRevokeHistorical?" 此处仅显示旧记录；请通过已保存授权选择原记录后再明确撤回。":""}</p>:null}<p className={isNewDraft?"tide-grant-draft-status":undefined} role="status" aria-atomic="true">{isNewDraft?<>{`资产 v${value.asset.version} · `}</>:null}<span>{grantStatus}</span></p>
  {isNewDraft?<>{grantTextFields}<p className="tide-grant-draft-status">{value.operations.map(op=>op==="answer"?"本地回答":op==="retest"?"本地复测":"读取手工包").join("、")||"未选择用途"} · 到期：{expiryDescription(value.expires_at)}</p></>:<dl className="tide-ai-facts">
    <div><dt>固定版本</dt><dd>资产 v{value.asset.version}{base?` · 授权记录 v${base.version}`:" · 未保存授权"}</dd></div>
    <div><dt>用途</dt><dd>{value.purpose.trim()||"未填写"}</dd></div>
    <div><dt>使用范围</dt><dd>{value.operations.map(op=>op==="answer"?"本地回答":op==="retest"?"本地复测":"读取手工包").join("、")||"未选择"}</dd></div>
    <div><dt>到期</dt><dd>{expiryDescription(value.expires_at)}</dd></div>
  </dl>}{grantSafetyActions}<p>{value.state==="revoked"?"这份授权已撤回，不能再凭它创建新任务。以前取出的手工包不会被远程删除。":value.state==="granted"?"撤回后将停止这份授权的后续使用，已采用的资产版本与历史记录保留。":"保存候选不会授予使用权限。请先核对版本、用途与期限。"}</p><details className="tide-reference-technical"><summary>固定身份与技术详情</summary><p>授权绑定：{value.asset.document_id} · v{value.asset.version} · {value.asset.content_sha256.slice(0,10)}</p><p>完整指纹：{value.asset.content_sha256}</p><RawReceiptButton label="完整使用授权" payload={value}/></details>{anchoredGrant&&!isNewDraft?<details open={grantFieldsOpen||dirty||expiry!==null} onToggle={event=>{if(!dirty&&expiry===null)setGrantFieldsOpen(event.currentTarget.open);}}>
      <summary>编辑授权设置</summary>{grantFields}
    </details>:grantFields}{dirty||expiry!==null?<small>有未保存的修改</small>:null}
  </>:null}
  {onUse&&value?.consumer==="local-machine"?<div className="tide-ai-actions tide-grant-history-actions">{(["answer","retest"] as const).filter(op=>!actionHost||localPrimary!==op).map(localButton)}</div>:null}</div>
  <div className="tide-ai-feedback">
   {receipt?<><div className="tide-packet-controls">
     <button ref={packetToggle} type="button" data-context-command="inspect" aria-expanded={showPacket} onClick={()=>setShowPacket(!showPacket)}>
       {showPacket?"返回固定版授权":(value?.state==="revoked"||error!=null||request.current?"查看历史手工包":"查看已准备的手工包")+" · "+receipt.packet.items.length+" 项"}
     </button>
     <RawReceiptButton label="完整手工上下文包与实际回执" payload={receipt}/>
   </div><p role="status">{receipt.duplicate?"已取回原手工包，未发送或执行。":"已准备手工包，未发送或执行。"}</p></>:null}{message?<p role="status">{message}</p>:null}{error!=null?<><p role="alert">{failureMessage(error)}</p><RawReceiptButton label="资产授权错误详细信息" payload={error}/></>:null}
  </div>
  <div className="tide-ai-actions">
   {value?(actionHost&&(manualPrimary||value.consumer!=="manual-context-packet")?null:manualButton):adopted?(anchoredGrant?null:newGrant):actionHost?null:<p>{selectionBusy||asset?currentGrantSummary:"保存并采用资产后，可为该版本单独授权。"}</p>}{actionHost&&(manualPrimary||localPrimary)?newGrant:null}
  </div>
  </section>;
  return <>{actionHost?createPortal(<><div className="tide-current-grant-summary" role="status"><strong>固定版使用授权</strong><span>当前版本：{currentGrantSummary}</span><small>适用范围（记录）：{scopeGrant&&base?`授权记录 v${base.version} · ${scopeGrant.consumer==="manual-context-packet"?"手工包":"本地机器"} · ${scopeGrant.operations.map(op=>op==="answer"?"回答":op==="retest"?"独立复测":"读取").join("、")||"未选择"} · ${expiryDescription(scopeGrant.expires_at)}`:isNewDraft?"授权草稿尚未生效":"尚未核对固定版授权"}</small><small>下一步：{nextGrantAction}</small></div><div className="tide-ai-actions">{portalNext}</div></>,actionHost):null}
    {draftHost&&isNewDraft?createPortal(panel,draftHost):panel}</>;
}

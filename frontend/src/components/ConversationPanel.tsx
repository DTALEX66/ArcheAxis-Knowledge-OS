import { MotionCue } from "./MotionCue";
import { XiaoqiVoiceButton } from "./XiaoqiVoiceButton";
import type {ModelLane} from "../api/generated/model-configuration-contract";
import {useEffect,useRef,useState,useSyncExternalStore} from "react";
import type {MaterialContextDto,MaterialSelectionDto} from "../api/generated/conversation";
import {CompanionSession} from "../companion/CompanionSession";
import {useOptionalCompanionSession,useStandaloneCompanionSession,useCompanionIdentityVerification} from "../companion/CompanionSessionProvider";
import {RawReceiptButton} from "./DiagnosticConsole";
import {FrozenRequestSummary} from "./FrozenRequestSummary";
import {ConversationContextScope,conversationScopeSummary} from "./ConversationContextScope";
import {XiaoqiAvatar, type XiaoqiPresentation} from "./XiaoqiAvatar";
import {AaosButton,AaosDialog} from "../design-system/AaosPrimitives";
import {GlassSegmentedControl} from "../design-system/GlassControls";
import {xiaoqiImages, xiaoqiStateLabels, type XiaoqiState} from "../companion/xiaoqiAssets";
import {useOptionalCoreWorkingState} from "../presentation/useCoreWorkingState";
import {CHARACTER_PRESENTATION_EVENT,isCharacterPresentation,readCharacterPresentation,rememberCharacterPresentation} from "../companion/characterPresentation";
function answerText(value:unknown):string{if(!value||typeof value!=="object")return "";const answer=(value as Record<string,unknown>).answer;return typeof answer==="string"?answer:"";}
type Props={materialTitle?:string;material?:MaterialContextDto;selection?:MaterialSelectionDto;slot?:"home"|"reader"|"sidebar"|"full";sidebarHelpHidden?:boolean;onOpenAiLibrary?:()=>void;onOpenMemoryProfile?:()=>void;onOpenModelSettings?:()=>void};
function compactCharacterViewport(){return window.innerWidth<1280||window.innerHeight<800;}
export function ConversationPanel(props:Props){
 const shared=useOptionalCompanionSession();
 return shared?<ConversationView {...props} session={shared}/>:<StandaloneConversation {...props}/>;
}
function StandaloneConversation(props:Props){const session=useStandaloneCompanionSession();return <ConversationView {...props} session={session}/>;}
function ConversationView({material,materialTitle,selection,slot="full",sidebarHelpHidden=false,session,onOpenAiLibrary,onOpenMemoryProfile,onOpenModelSettings}:Props&{session:CompanionSession}){
 const working=useOptionalCoreWorkingState();
 const workspaceId=working?.server?.workspace_id;
 const defaultCharacterView=():XiaoqiPresentation=>slot==="sidebar"&&!compactCharacterViewport()?"portrait":"avatar";
 const [characterView,setCharacterView]=useState<XiaoqiPresentation>(()=>slot==="sidebar"?(readCharacterPresentation(workspaceId)??defaultCharacterView()):"avatar");
 const [displaySettings,setDisplaySettings]=useState(false);
 const [hovering,setHovering]=useState(false);
 const [focused,setFocused]=useState(false);
 const {sessions,current,question,lane,preview,result,message,busy,paused,active,outstandingId,confirmedReceipts}=useSyncExternalStore(session.subscribe,session.getSnapshot,session.getSnapshot);
 const verifyIdentity=useCompanionIdentityVerification();
 const view=useRef({});
 const [uploadConfirmed,setUploadConfirmed]=useState(false),[costConfirmed,setCostConfirmed]=useState(false);
 useEffect(()=>{setUploadConfirmed(false);setCostConfirmed(false);},[preview?.plan_sha256]);
 const external=preview?.plan.destination==="PUBLIC_HTTPS"||preview?.plan.destination==="PRIVATE_NETWORK";
 const cloud=preview?.plan.destination==="PUBLIC_HTTPS";
 const contextKey=JSON.stringify({material,selection});
 useEffect(()=>{session.contextChanged(view.current,contextKey);},[session,contextKey]);
 useEffect(()=>{
  if(slot!=="sidebar")return;
  setCharacterView(readCharacterPresentation(workspaceId)??defaultCharacterView());
  // A layout action is explicit; resizing itself must not overwrite a saved view.
  const present=(event:Event)=>{
   const requested=(event as CustomEvent<{presentation?:unknown}>).detail?.presentation;
   if(!isCharacterPresentation(requested))return;
   setCharacterView(requested); rememberCharacterPresentation(requested,workspaceId);
  };
  window.addEventListener(CHARACTER_PRESENTATION_EVENT,present);
  return()=>window.removeEventListener(CHARACTER_PRESENTATION_EVENT,present);
 },[slot,workspaceId]);
 const selectCharacterView=(value:XiaoqiPresentation)=>{setCharacterView(value);rememberCharacterPresentation(value,workspaceId);};
 const terminal=session.terminal(),uncertain=session.uncertain();
 const lastKind=current?.events.at(-1)?.kind;
 // A verified terminal receipt owns presentation even while its history is still being read.
 const terminalDuringHistory=Boolean(busy&&active&&terminal);
 const visibleState:XiaoqiState=terminal==="cancelled"?"interrupted":terminal==="failed"?"failed":terminal==="completed"?"completed":busy&&active?"thinking":uncertain?"idle":preview?"awaiting_approval":lastKind==="cancelled"?"interrupted":lastKind==="failed"?"failed":lastKind==="completed"?"completed":"idle";
 const requestState = (state: string) => ({completed: "已完成", failed: "未完成", cancelled: "已取消", EXECUTING: "结果待确认"}[state] ?? "待核对");
 const characterHint=paused?"先核对工作区，确认后可继续。":uncertain?"结果尚未确认，请查询原请求。":terminalDuringHistory?(terminal==="completed"?"回答已返回；历史仍在核对。":terminal==="failed"?"本次未完成；历史仍在核对。":"本次已中断；历史仍在核对。"):terminal==="completed"?"回答已返回，可以查看依据并指出错误。":terminal==="failed"?"本次未完成，可以查询原请求或查看诊断。":terminal==="cancelled"?"本次已中断，草稿和会话历史仍保留。":busy&&active?"正在处理已确认的请求。":preview?"检查材料与请求后，再确认执行。":"可以从一段材料或一个问题开始。";
 const characterStatus=paused?"工作区待核对":uncertain?"请求待核对":xiaoqiStateLabels[visibleState];
 const cue = paused || uncertain ? "attention"
   : busy && !terminalDuringHistory ? "working"
   : visibleState==="failed" || visibleState==="interrupted" ? "attention"
   : visibleState==="completed" ? "confirmed"
   : hovering || focused || preview ? "nearby" : "rest";
 const catalogButton=<button data-context-command="refresh" data-context-reason={paused?"请先核对工作区":"正在处理会话"} disabled={busy||paused} onClick={()=>void session.refreshCatalog()}>重读会话目录</button>;
 const savedSessions=<label>已保存会话<select disabled={busy||paused} value={current?.session_id??""} onChange={e=>void session.load(e.target.value)}><option value="">选择会话</option>{sessions.map((s,index)=><option key={s.session_id} value={s.session_id}>{s.title} · {index+1}</option>)}</select></label>;
 const historyControls=current?<><RawReceiptButton label="会话运行记录" payload={current} visibleLabel="查看会话诊断"/><button data-context-command="history" disabled={busy||paused} onClick={()=>void session.load(current.session_id)}>重读历史</button></>:null;
 const reader=slot==="reader";
 const readerDraftScope=paused?"工作区待核对 · 本次请求范围待核对":uncertain?"请查询原请求 · 本次范围以原冻结记录为准":busy&&active?"正在处理已确认请求 · 范围以原冻结记录为准":`本机工作区 · ${material?"已选材料，待冻结核对":selection?"选区范围待核对":"未附固定材料"} · 新问题未授权外发`;
 const frozenRequest=preview?<FrozenRequestSummary request={preview.plan.request} materialPresentation={material&&materialTitle?{identity:material,title:materialTitle}:undefined} destinationCandidates={preview.plan.destination_candidates}/>:null;
 const previewDiagnostic=preview?<RawReceiptButton label="会话冻结请求与目的地" payload={preview} category="runtime"/>:null;
 const resultDiagnostic=result?<RawReceiptButton label="原请求会话回执" payload={result}/>:null;
 const requestQueries=current?current.requests.map((r,index)=><button key={r.request_id} data-context-surface="conversation-request" data-context-identity={JSON.stringify([current.session_id,r.request_id])} data-context-command="details" disabled={busy||paused} onClick={()=>void session.readRequest(r.request_id)}>查询第 {index+1} 次提问 · {requestState(confirmedReceipts.find(receipt=>receipt.request_id===r.request_id)?.state??r.state)}</button>):[];
 return <section hidden={slot==="sidebar"&&sidebarHelpHidden} style={slot==="sidebar"&&sidebarHelpHidden?{display:"none"}:undefined} aria-label={slot==="full"?"正式陪伴会话":`${{home:"首页",reader:"阅读区",sidebar:"侧栏"}[slot]}知知会话`} data-companion-slot={slot} data-context-surface="companion" data-context-identity={JSON.stringify([slot,current?.session_id,current?.last_sequence,active?.request_id,outstandingId])}>
  <div className={`companion-context-header${slot==="sidebar"?" companion-character-header":""}`} data-character-view={characterView} data-character-state={visibleState}><XiaoqiAvatar state={visibleState} size="md" presentation={characterView} statusLabel={characterStatus}/><div className="companion-character-copy">{slot==="sidebar"?<div className="companion-character-identity"><strong className="companion-character-name">知知</strong><span className="companion-character-state" role="status" aria-live="polite"><MotionCue kind="feedback" phase={cue}/>{characterStatus}</span></div>:null}<h3>{material?"材料学习会话":"本地陪伴会话"}</h3>
  <p role={slot==="sidebar"?undefined:"status"}>{characterHint}</p>{slot==="sidebar"?<AaosDialog material="floating" brief title="知知设置" description="选择显示方式，仅改变萌宠画幅，保留当前会话。" open={displaySettings} onOpenChange={setDisplaySettings}
    contentClassName="sideglass-qi-settings" overlayClassName="sideglass-qi-settings-overlay"
    trigger={<button type="button" className="companion-display-trigger">知知设置</button>}>
    <div className="companion-display-dialog-bar"><img src={xiaoqiImages.idle} alt="" width={48} height={48}/><button type="button" onClick={()=>setDisplaySettings(false)} aria-label="关闭知知设置">关闭</button></div>
    <p>萌宠显示</p>
    <GlassSegmentedControl ariaLabel="知知展示方式" className="companion-character-views"
      options={[{value:"portrait",label:"半身"},{value:"figure",label:"全幅"},{value:"avatar",label:"收起萌宠"}] as const}
      value={characterView} onValueChange={selectCharacterView}/>
    </AaosDialog>:null}</div></div>
  {paused&&verifyIdentity?<button onClick={()=>void verifyIdentity()}>核对陪伴工作区</button>:null}
  {(onOpenAiLibrary||onOpenMemoryProfile||onOpenModelSettings)?<details className="companion-session-management"><summary>相关工作区</summary><div aria-label="知识与模型入口">
   {onOpenAiLibrary?<AaosButton variant="ghost" disabled={paused} onClick={onOpenAiLibrary}>AI 库</AaosButton>:null}
   {onOpenMemoryProfile?<AaosButton variant="ghost" disabled={paused} title="AI 库 → 纠正、评测与复测 → 人物档案与获准记忆" onClick={onOpenMemoryProfile}>人物档案</AaosButton>:null}
   {onOpenModelSettings?<AaosButton variant="ghost" disabled={paused} onClick={onOpenModelSettings}>模型与连接</AaosButton>:null}
  </div></details>:null}
   <div className="companion-session-actions" onPointerEnter={()=>setHovering(true)}
     onPointerLeave={()=>setHovering(false)} onPointerCancel={()=>setHovering(false)}
     onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}>{slot!=="sidebar"&&!reader?catalogButton:null}
   <button className={slot==="sidebar"||!current?"companion-create-primary":undefined} disabled={busy||paused} onClick={()=>void session.create()}>新建陪伴会话</button></div>
   {reader?<details className="companion-session-management"><summary>会话与历史管理</summary><div aria-label="会话管理操作">{catalogButton}{savedSessions}{historyControls}</div></details>:slot!=="sidebar"?savedSessions:null}
   {reader&&!preview?<div className="companion-scope-summary" role="status" aria-label="本次权限范围">{readerDraftScope}</div>:null}
  {current?<>
    <p>当前会话：{current.title}</p>{slot!=="sidebar"&&!reader?historyControls:null}
   {current.events.map(event=><div key={event.sequence}>
    {event.kind==="accepted"?<p>{"question" in event.data?event.data.question:""}</p>:null}
    {event.kind==="completed"&&"answer" in event.data&&answerText(event.data.answer)!==""?<><p className="companion-answer-text">{answerText(event.data.answer)}</p><XiaoqiVoiceButton text={answerText(event.data.answer)} scope={JSON.stringify([current.session_id,event.request_id])} disabled={paused}/></>:null}
    {event.kind==="failed"||event.kind==="cancelled"?<p>{requestState(event.kind)}，可以查看诊断或查询原请求。</p>:null}
   </div>)}
   {confirmedReceipts.filter(r=>r.state==="completed"&&answerText(r.answer)!==""&&!current.events.some(e=>e.request_id===r.request_id&&e.kind==="completed"&&"answer" in e.data&&answerText(e.data.answer)!=="")).map(r=><div key={r.request_id}><p className="companion-answer-text">{answerText(r.answer)}</p><XiaoqiVoiceButton text={answerText(r.answer)} scope={JSON.stringify([current.session_id,r.request_id])} disabled={paused}/></div>)}
   {(current.events.at(-1)?.sequence??0)<current.last_sequence?<button data-context-command="history" disabled={busy||paused} onClick={()=>void session.more()}>读取后续会话事件</button>:null}
   <label>会话模型通道<select disabled={busy||paused||uncertain} value={lane} onChange={e=>{session.setLane(e.target.value as ModelLane);}}><option value="fast">快速</option><option value="deep">深度</option></select></label>
   <label>会话问题<textarea disabled={busy||paused} value={question} onChange={e=>{session.setQuestion(e.target.value);}}/></label>
   <button disabled={busy||paused||uncertain||!question.trim()} onClick={()=>void session.prepare({material,selection},view.current)}>预览会话请求</button>
    {preview?<>{reader&&!external?<details key={preview.plan_sha256} className="companion-session-management" aria-label="本次权限范围"><summary>{conversationScopeSummary(preview)}</summary>{frozenRequest}<ConversationContextScope preview={preview} inline/>{previewDiagnostic}</details>:<>{reader?<div className="companion-scope-summary" role="status" aria-label="本次权限范围">{conversationScopeSummary(preview)}</div>:null}{frozenRequest}<ConversationContextScope key={preview.plan_sha256} preview={preview}/>{slot!=="sidebar"?previewDiagnostic:null}</>}{external&&<section aria-label="会话外发确认" data-context-native=""><p>以下是本次会话实际发送的上下文（包括此前会话、已授权记忆及所选材料）。问题见上方，{cloud?"本次费用未知。":"自建服务仅限本次请求。"}{preview.plan.destination==="PRIVATE_NETWORK"&&preview.plan.destination_candidates[0]?.startsWith("http://")?"未加密 HTTP，仅在可信网络使用。":""}</p><details><summary>查看本次完整上下文</summary><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{preview.external_context}</pre></details><label><input type="checkbox" checked={uploadConfirmed} onChange={e=>setUploadConfirmed(e.target.checked)}/>我确认向上述目的地发送本次会话与上下文</label>{cloud&&<label><input type="checkbox" checked={costConfirmed} onChange={e=>setCostConfirmed(e.target.checked)}/>我确认费用未知并继续本次请求</label>}</section>}<button disabled={busy||paused||uncertain||!!external&&(!uploadConfirmed||!!cloud&&!costConfirmed)} onClick={()=>void session.execute(external?{upload:uploadConfirmed,cost:costConfirmed}:undefined)}>{external?"确认发送本次会话":"确认执行同一会话请求"}</button></>:null}
   {busy&&active&&!terminal?<button data-context-command="cancel" data-context-confirm="请求停止本次会话。实际结果以原请求回执为准。" data-context-disabled={paused} onClick={()=>void session.cancel()}>取消会话请求</button>:null}
  </>:null}
  {uncertain&&outstandingId?<><p role="status">请求状态未确认，请查询原请求。</p><button data-context-command="details" disabled={busy||paused} onClick={()=>void session.readRequest(outstandingId)}>查询未确认请求</button></>:null}
   {requestQueries.at(-1)??null}
   {requestQueries.length>1?<details key={current?.session_id} className="companion-session-management"><summary>较早历史提问 · {requestQueries.length-1} 次</summary><div aria-label="较早历史提问查询">{requestQueries.slice(0,-1)}</div></details>:null}
   {slot!=="sidebar"?resultDiagnostic:null}
  {message?<p role="status">{message}</p>:null}
   {slot==="sidebar"?<details className="companion-session-management"><summary>会话与历史管理</summary><div aria-label="会话管理操作">{catalogButton}{savedSessions}{historyControls}{previewDiagnostic}{resultDiagnostic}</div></details>:null}
 </section>;
}

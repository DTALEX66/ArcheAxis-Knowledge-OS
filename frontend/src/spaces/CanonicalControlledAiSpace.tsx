import { useResourceLanding } from "../presentation/personalAssetVisit";
import { Button, PageHeader, SecondaryRail, Toolbar } from "../design-system/shell";
import {GlassSurface} from "../design-system/GlassSurface";
import { KeyRound, ClipboardCheck, History } from "lucide-react";
import {CharacterMemoryPanel} from "../components/CharacterMemoryPanel";
import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {CanonicalContextSpace} from "./CanonicalContextSpace";
import {CanonicalAiJourneySpace} from "./CanonicalAiJourneySpace";
import {CanonicalMachineReceiptsSpace} from "./CanonicalMachineReceiptsSpace";
import {CanonicalAiAssetsSpace} from "./CanonicalAiAssetsSpace";
import {parseAiAsset,parseAssetGrant,prepareAssetPacket} from "../api/aiAssets";
import type {AssetPacketRequest} from "../api/generated/ai-asset-contract";
import type {ContextConsumptionDto} from "../api/generated/core-contract";
import type {ObjectReference} from "../api/generated/research-contract";
import type {FolderBatchSelection} from "../presentation/ingestRelations";
import type { GrantWrite } from "../presentation/useRetainedGrant";
import "./stitch-ai.css";
import "./tide-ai.css";

/** The three formal pages retain one journey; grants are still explicit Core documents. */
export function CanonicalControlledAiSpace({parentReturn,pageId,onOpenPage,onOpenReference,initialLearningItemKey,onOpenFolderBatch,receiptReturnPage="13",futureHostActive=false}:{futureHostActive?:boolean;receiptReturnPage?:"13"|"14";parentReturn?:import("react").ReactNode;onOpenFolderBatch?:(selection:FolderBatchSelection)=>void;pageId:string;onOpenPage?:(id:string, keepRailFocus?:boolean, onAccepted?:()=>void)=>boolean|void|"pending";onOpenReference?:(reference:ObjectReference)=>void;initialLearningItemKey?:string}){
 const [visited,setVisited]=useState(()=>new Set([pageId]));
 const [original,setOriginal]=useState<ContextConsumptionDto>();
 const [corrected,setCorrected]=useState<ContextConsumptionDto>();
 const [asset,setAsset]=useState<AssetPacketRequest>();
 const [slot,setSlot]=useState<"original"|"corrected">("original");
 const [proposedKnowledge,setProposedKnowledge]=useState<string>();
 const [boundKnowledge,setBoundKnowledge]=useState<string>();
 const [taskId,setTaskId]=useState<string>();
 const [taskOpenRequest,setTaskOpenRequest]=useState(0);
 const [error,setError]=useState<string|null>(null);
 const [contextPane,setContextPane]=useState<"assets"|"context">(()=>initialLearningItemKey?"context":"assets");
 const [grantWrite,setGrantWrite]=useState<GrantWrite>();
 // A switch now moves the same command row between the cross-asset workspace
 // and the single context peer. Keep focus on the selected real button, not
 // on a detached old header. Programmatic navigation must not steal focus.
 const workspaceRef=useRef<HTMLElement>(null);
 const pendingSwitchFocus=useRef<"assets"|"context"|null>(null);
 function switchContextPane(next:"assets"|"context"){
   if(next===contextPane)return;
   pendingSwitchFocus.current=next;setContextPane(next);
 }
 useLayoutEffect(()=>{
   if(pageId!=="13"||pendingSwitchFocus.current!==contextPane)return;
   pendingSwitchFocus.current=null;
   workspaceRef.current?.querySelector<HTMLElement>('[aria-label="上下文对象类型"] button[aria-pressed="true"]:not([disabled])')?.focus({preventScroll:true});
 },[pageId,contextPane]);
 useEffect(()=>{setVisited(previous=>new Set([...previous,pageId]));},[pageId]);
 useEffect(()=>{if(initialLearningItemKey)setContextPane("context");},[initialLearningItemKey]);
 const assetRequest=useResourceLanding(pageId);
 const rubricLanding=futureHostActive&&pageId==="14"&&assetRequest?.kind==="rubric"?assetRequest:undefined;
 useEffect(()=>{if(assetRequest?.kind==="document" && pageId==="13")setContextPane("assets");},[assetRequest,pageId]);
 function openContext(next:"original"|"corrected"="original",id?:string){setContextPane("context");setSlot(next);setProposedKnowledge(id);setBoundKnowledge(id);setError(null);onOpenPage?.("13");}
 const contextActions=pageId==="13"?<Toolbar label="AI 资产与授权工具" className="stitch-ai-object-switcher"><div role="group" aria-label="上下文对象类型"><Button variant="secondary" aria-pressed={contextPane==="context"} onClick={()=>switchContextPane("context")}>授权上下文</Button><Button variant="secondary" aria-pressed={contextPane==="assets"} onClick={()=>switchContextPane("assets")}>AI 资产候选</Button></div><details><summary>查看说明</summary><p>上下文限定 AI 可用的知识、用途、操作和时限，使用时会再次核对。</p><p>保存或采用资产不会自动授权。</p></details></Toolbar>:null;
 const assetsActive=pageId==="13"&&contextPane==="assets";
 const pages=[["13","项目记忆与上下文"],["14","纠正、评测与复测"],["22","任务与记录"]] as const;
 return <section ref={workspaceRef} className="stitch-ai-space" aria-label="AI 受控工作区" data-ai-receipts-header={pageId==="22"||undefined} data-ai-context-header={pageId==="13"&&contextPane==="context"||undefined} data-ai-assets-header={assetsActive||undefined}>
  <SecondaryRail className="tide-section-rail" title="AI 库" label="AI 工作流" items={pages.map(([id,label])=>({
      key:id, label, icon:id==="13"?KeyRound:id==="14"?ClipboardCheck:History,
      current:pageId===id, disabled:!onOpenPage, onSelect:()=>onOpenPage?.(id),
    }))} />
  {(visited.has("13")||pageId==="13")?<div className="stitch-ai-context-layout" hidden={pageId!=="13"}>

   <div hidden={contextPane!=="assets"} className="stitch-ai-object-pane stitch-ai-asset-workspace" aria-label="资产候选工作区">
   <CanonicalAiAssetsSpace futureHostActive={futureHostActive&&assetsActive} workspaceHeader={assetsActive?<PageHeader className="tide-ai-assets-header" sideglassStage sideglassCompact="toolbar" actions={<>{contextActions}{parentReturn}</>} title="可复用知识资产"/>:undefined} onUseAsset={value=>{setAsset(structuredClone(value));onOpenPage?.("14");}} parseAsset={parseAiAsset} parseGrant={parseAssetGrant} packetCommand={prepareAssetPacket} onOpenReference={onOpenReference}/>
   </div><GlassSurface as="div" material="pane" lens={false} className="sideglass-stage-body stitch-ai-card stitch-ai-object-pane" hidden={contextPane!=="context"} aria-label="授权上下文工作区">
   {pageId==="13"&&contextPane==="context"&&<PageHeader sideglassStage sideglassCompact="toolbar" title="知识使用授权" actions={<>{contextActions}{parentReturn}</>}/>}
   <div className="tide-context-scroll" data-business-scroll-owner="ai-context-pane" role="region" aria-label="上下文滚动区域" tabIndex={0}>
   <p className="sideglass-object-guidance">先核对知识、固定版本和用途；采用不等于授权，撤回保留历史。</p>
   {slot==="corrected"?<p>请为纠正后的知识单独授权复测。</p>:null}
   <CanonicalContextSpace active={pageId==="13"&&contextPane==="context"} onGrantWrite={setGrantWrite} initialLearningItemKey={slot==="original"?initialLearningItemKey:undefined} proposedKnowledgeId={proposedKnowledge} onKnowledgeBound={setBoundKnowledge} onOpenReference={onOpenReference} onUse={(value,grant)=>{if(boundKnowledge&&grant.knowledge_id!==boundKnowledge){setError("请选择这条知识对应的授权。");return;}if(slot==="corrected"){if(!grant.operations.includes("retest")){setError("请先允许本地复测。");return;}setCorrected(value);}else setOriginal(value);setError(null);onOpenPage?.("14");}}/>
   {error?<p role="alert">{error}</p>:null}
   </div></GlassSurface>
  </div>:null}
  {(visited.has("14")||pageId==="14")?<GlassSurface as="div" material="pane" lens={false} className="sideglass-stage-body stitch-ai-stage" hidden={pageId!=="14"}>
    <div className="stitch-ai-card"><CanonicalAiJourneySpace resourceRubric={rubricLanding} onOpenReference={onOpenReference} returnAction={parentReturn} supplementalContent={<details className="journey-option"><summary>人物档案与获准记忆</summary><CharacterMemoryPanel/></details>} active={pageId==="14"} grantWrite={grantWrite} initialConsumption={original} initialRetestConsumption={corrected} initialAssetConsumption={asset} onOpenContext={openContext} onTask={setTaskId} onOpenReceipts={id=>onOpenPage?.("22",false,()=>{setTaskId(id);setTaskOpenRequest(value=>value+1);})}/></div></GlassSurface>:null}
  {(visited.has("22")||pageId==="22")?<GlassSurface as="div" material="pane" lens={false} className="sideglass-stage-body stitch-ai-card" hidden={pageId!=="22"}>{pageId==="22"&&<PageHeader sideglassStage sideglassCompact="toolbar" title="调用与处理历史" actions={receiptReturnPage==="14"&&onOpenPage?<Button variant="secondary" onClick={()=>onOpenPage("14")}>返回纠正与复测</Button>:parentReturn??(onOpenPage?<Button variant="secondary" onClick={()=>onOpenPage("13")}>返回 AI 库</Button>:undefined)}/>}<p className="sideglass-object-guidance">查看 AI 调用、资料处理与文件夹导入记录。</p><CanonicalMachineReceiptsSpace headerInParent futureHostActive={futureHostActive&&pageId==="22"} initialTaskId={taskId} initialTaskRequest={taskOpenRequest} active={pageId==="22"} onOpenFolderBatch={onOpenFolderBatch}/></GlassSurface>:null}
 </section>;
}

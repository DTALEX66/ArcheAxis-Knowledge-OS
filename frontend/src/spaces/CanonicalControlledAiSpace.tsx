import { useResourceLanding } from "../presentation/personalAssetVisit";
import { Button, PageHeader, RailBranch, SecondaryRail, Toolbar } from "../design-system/shell";
import {GlassSurface} from "../design-system/GlassSurface";
import { KeyRound, ClipboardCheck, History, Library, FileStack, FolderOpen, ListChecks, BrainCircuit } from "lucide-react";
import {CharacterMemoryPanel} from "../components/CharacterMemoryPanel";
import {useEffect,useLayoutEffect,useRef,useState} from "react";
import {CanonicalContextSpace} from "./CanonicalContextSpace";
import {CanonicalAiJourneySpace, type ContextSelectionRequest} from "./CanonicalAiJourneySpace";
import {CanonicalMachineReceiptsSpace, type ReceiptPane} from "./CanonicalMachineReceiptsSpace";
import {CanonicalAiAssetsSpace} from "./CanonicalAiAssetsSpace";
import {parseAiAsset,parseAssetGrant,prepareAssetPacket} from "../api/aiAssets";
import type {AssetPacketRequest} from "../api/generated/ai-asset-contract";
import type {ContextConsumptionDto,ContextGrantDto} from "../api/generated/core-contract";
import type {ObjectReference} from "../api/generated/research-contract";
import type {FolderBatchSelection} from "../presentation/ingestRelations";
import type { GrantWrite } from "../presentation/useRetainedGrant";
import "./stitch-ai.css";
import "./tide-ai.css";

/** The three formal pages retain one journey; grants are still explicit Core documents. */
export function CanonicalControlledAiSpace({parentReturn,pageId,active=true,onOpenPage,onOpenReference,initialLearningItemKey,onOpenFolderBatch,receiptReturnPage="13",futureHostActive=false}:{active?:boolean;futureHostActive?:boolean;receiptReturnPage?:"13"|"14";parentReturn?:import("react").ReactNode;onOpenFolderBatch?:(selection:FolderBatchSelection)=>void;pageId:string;onOpenPage?:(id:string, keepRailFocus?:boolean, onAccepted?:()=>void)=>boolean|void|"pending";onOpenReference?:(reference:ObjectReference)=>void;initialLearningItemKey?:string}){
 const [visited,setVisited]=useState(()=>new Set([pageId]));
 const [contextSelection,setContextSelection]=useState<ContextSelectionRequest>();
 const [asset,setAsset]=useState<AssetPacketRequest>();
 const [slot,setSlot]=useState<"original"|"corrected">("original");
 const [proposedKnowledge,setProposedKnowledge]=useState<string>();
 const [boundKnowledge,setBoundKnowledge]=useState<string>();
 // Only the explicit receipt action may replace a retained task selection.
 const [taskId,setTaskId]=useState<string>();
 const [taskOpenRequest,setTaskOpenRequest]=useState(0);
 const [error,setError]=useState<string|null>(null);
 const [contextPane,setContextPane]=useState<"assets"|"context">(()=>initialLearningItemKey?"context":"assets");
 const [grantWrite,setGrantWrite]=useState<GrantWrite>();
 const [receiptPane,setReceiptPane]=useState<ReceiptPane>("history");
 const sectionTitle=useRef<HTMLHeadingElement>(null);
 const restoreTitleFocus=useRef(false);
 // Keep both workspaces mounted. A rejected page change must not alter the
 // retained knowledge, grant, draft or selected receipt in the background.
 function selectWorkspace(id:"13"|"14"|"22",apply:()=>void){
   if(id===pageId)apply();
   else onOpenPage?.(id,false,apply);
 }
 function choosePane(id:"13"|"22",current:boolean,apply:()=>void){
   if(id===pageId&&current){sectionTitle.current?.focus({preventScroll:true});return;}
   selectWorkspace(id,()=>{
     restoreTitleFocus.current=true;
     apply();
   });
 }
 useLayoutEffect(()=>{
   if(!restoreTitleFocus.current)return;
   restoreTitleFocus.current=false;
   sectionTitle.current?.focus({preventScroll:true});
 },[pageId,receiptPane,contextPane]);
 useEffect(()=>{setVisited(previous=>new Set([...previous,pageId]));},[pageId]);
 useEffect(()=>{if(initialLearningItemKey)setContextPane("context");},[initialLearningItemKey]);
 const assetRequest=useResourceLanding(pageId);
 const rubricLanding=futureHostActive&&pageId==="14"&&assetRequest?.kind==="rubric"?assetRequest:undefined;
 useEffect(()=>{if(assetRequest?.kind==="document" && pageId==="13")setContextPane("assets");},[assetRequest,pageId]);
 function openContext(next:"original"|"corrected"="original",id?:string){
   selectWorkspace("13",()=>{
     setContextPane("context");setSlot(next);setProposedKnowledge(id);setBoundKnowledge(id);setError(null);
   });
 }
 function acceptContext(value:ContextConsumptionDto,grant:ContextGrantDto){
   if(boundKnowledge&&grant.knowledge_id!==boundKnowledge){setError("请选择这条知识对应的授权。");return;}
   if(slot==="corrected"&&!grant.operations.includes("retest")){setError("请先允许本地复测。");return;}
   selectWorkspace("14",()=>{
     // Reusing the same fixed grant is still a new user choice. Only the
     // accepted navigation may replace the target slot on the retained page.
     setContextSelection(prior=>({slot,sequence:(prior?.sequence??0)+1,snapshot:value}));
     setError(null);
   });
 }
 const contextActions=pageId==="13"?<Toolbar label="AI 资产与授权工具" className="stitch-ai-object-switcher"><details><summary>查看说明</summary><p>上下文限定 AI 可用的知识、用途、操作和时限，使用时会再次核对。</p><p>保存或采用资产不会自动授权。</p></details></Toolbar>:null;
 const assetsActive=pageId==="13"&&contextPane==="assets";
 const selectedReceipt=receiptPane==="folder"&&!onOpenFolderBatch?"history":receiptPane;
 const titleFocus={headingRef:sectionTitle,headingProps:{tabIndex:-1}};
 const receiptChoices=[
   ["history","AI 任务记录",History],
   ["processing","资料处理任务",ListChecks],
   ["folder","文件夹导入批次",FolderOpen],
 ] as const;
 return <section className="stitch-ai-space" aria-label="AI 受控工作区" data-ai-receipts-header={pageId==="22"||undefined} data-ai-context-header={pageId==="13"&&contextPane==="context"||undefined} data-ai-assets-header={assetsActive||undefined}>
  <SecondaryRail className="tide-section-rail" title="AI库" label="AI 工作流">
   <RailBranch label="知识与记忆" icon={BrainCircuit} current={pageId==="13"}>
    <div className="aaos-rail-list" role="group" aria-label="上下文对象类型">
     {([["assets","AI 资产候选",Library],["context","授权上下文",KeyRound]] as const).map(([key,label,Icon])=>
       <button key={key} type="button" className="aaos-rail-item" aria-pressed={pageId==="13"&&contextPane===key}
         disabled={pageId!=="13"&&!onOpenPage} onClick={()=>choosePane("13",contextPane===key,()=>setContextPane(key))}>
         <Icon size={18} aria-hidden/><span className="aaos-rail-label">{label}</span>
       </button>)}
    </div>
   </RailBranch>
   <button type="button" className="aaos-rail-item" aria-current={pageId==="14"?"page":undefined}
     disabled={!onOpenPage} onClick={()=>onOpenPage?.("14")}>
     <ClipboardCheck size={18} aria-hidden/><span className="aaos-rail-label">纠正、评测与复测</span>
   </button>
   <RailBranch label="任务与记录" icon={FileStack} current={pageId==="22"}>
    <div className="aaos-rail-list" role="group" aria-label="任务内容类型">
     {receiptChoices.map(([key,label,Icon])=>key==="folder"&&!onOpenFolderBatch?null:
       <button key={key} type="button" className="aaos-rail-item" aria-pressed={pageId==="22"&&selectedReceipt===key}
         disabled={pageId!=="22"&&!onOpenPage} onClick={()=>choosePane("22",selectedReceipt===key,()=>setReceiptPane(key))}>
         <Icon size={18} aria-hidden/><span className="aaos-rail-label">{label}</span>
       </button>)}
    </div>
   </RailBranch>
  </SecondaryRail>
  {(visited.has("13")||pageId==="13")?<div className="stitch-ai-context-layout" hidden={pageId!=="13"}>

   <div hidden={contextPane!=="assets"} className="stitch-ai-object-pane stitch-ai-asset-workspace" aria-label="资产候选工作区">
   <CanonicalAiAssetsSpace futureHostActive={futureHostActive&&assetsActive} workspaceHeader={assetsActive?<PageHeader {...titleFocus} className="tide-ai-assets-header" sideglassStage sideglassCompact="toolbar" actions={<>{contextActions}{parentReturn}</>} title="可复用知识资产"/>:undefined} onUseAsset={value=>{const snapshot=structuredClone(value);selectWorkspace("14",()=>setAsset(snapshot));}} parseAsset={parseAiAsset} parseGrant={parseAssetGrant} packetCommand={prepareAssetPacket} onOpenReference={onOpenReference}/>
   </div><GlassSurface as="div" material="pane" lens={false} className="sideglass-stage-body stitch-ai-card stitch-ai-object-pane" hidden={contextPane!=="context"} aria-label="授权上下文工作区">
   {pageId==="13"&&contextPane==="context"&&<PageHeader {...titleFocus} sideglassStage sideglassCompact="toolbar" title="知识使用授权" actions={<>{contextActions}{parentReturn}</>}/>}
   <div className="tide-context-scroll" data-business-scroll-owner="ai-context-pane" role="region" aria-label="上下文滚动区域" tabIndex={0}>
   <p className="sideglass-object-guidance">先核对知识、固定版本和用途；采用不等于授权，撤回保留历史。</p>
   {slot==="corrected"?<p>请为纠正后的知识单独授权复测。</p>:null}
   <CanonicalContextSpace active={active&&pageId==="13"&&contextPane==="context"} onGrantWrite={setGrantWrite} initialLearningItemKey={slot==="original"?initialLearningItemKey:undefined} proposedKnowledgeId={proposedKnowledge} onKnowledgeBound={setBoundKnowledge} onOpenReference={onOpenReference} onUse={acceptContext}/>
   {error?<p role="alert">{error}</p>:null}
   </div></GlassSurface>
  </div>:null}
  {(visited.has("14")||pageId==="14")?<GlassSurface as="div" material="pane" lens={false} className="sideglass-stage-body stitch-ai-stage" hidden={pageId!=="14"}>
    <div className="stitch-ai-card"><CanonicalAiJourneySpace resourceRubric={rubricLanding} onOpenReference={onOpenReference} returnAction={parentReturn} supplementalContent={<details className="journey-option"><summary>人物档案与获准记忆</summary><CharacterMemoryPanel/></details>} active={active&&pageId==="14"} grantWrite={grantWrite} contextSelection={contextSelection} initialAssetConsumption={asset} onOpenContext={openContext} onOpenReceipts={id=>onOpenPage?.("22",false,()=>{setReceiptPane("history");setTaskId(id);setTaskOpenRequest(value=>value+1);})}/></div></GlassSurface>:null}
  {(visited.has("22")||pageId==="22")?<GlassSurface as="div" material="pane" lens={false} className="sideglass-stage-body stitch-ai-card" hidden={pageId!=="22"}>{pageId==="22"&&<PageHeader {...titleFocus} sideglassStage sideglassCompact="toolbar" title={selectedReceipt==="processing"?"资料处理任务":selectedReceipt==="folder"?"文件夹导入批次":"调用与处理历史"} actions={receiptReturnPage==="14"&&onOpenPage?<Button variant="secondary" onClick={()=>onOpenPage("14")}>返回纠正与复测</Button>:parentReturn??(onOpenPage?<Button variant="secondary" onClick={()=>onOpenPage("13")}>返回 AI 库</Button>:undefined)}/>}<p className="sideglass-object-guidance">{selectedReceipt==="history"?"查看已保存的调用与复测结果。读取记录不会再次执行任务。":selectedReceipt==="folder"?"选择已登记的导入批次，回到原批次查看并继续。":"选择本机来源，查看处理步骤、进度和可继续的任务。"}</p><CanonicalMachineReceiptsSpace pane={selectedReceipt} headerInParent futureHostActive={futureHostActive&&pageId==="22"} initialTaskId={taskId} initialTaskRequest={taskOpenRequest} active={pageId==="22"} onOpenFolderBatch={onOpenFolderBatch}/></GlassSurface>:null}
 </section>;
}

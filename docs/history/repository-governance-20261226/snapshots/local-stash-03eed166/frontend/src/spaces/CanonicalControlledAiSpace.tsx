import {CharacterMemoryPanel} from "../components/CharacterMemoryPanel";
import {useEffect,useState} from "react";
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
export function CanonicalControlledAiSpace({pageId,onOpenPage,onOpenReference,initialLearningItemKey,onOpenFolderBatch}:{onOpenFolderBatch?:(selection:FolderBatchSelection)=>void;pageId:string;onOpenPage?:(id:string)=>void;onOpenReference?:(reference:ObjectReference)=>void;initialLearningItemKey?:string}){
 const [visited,setVisited]=useState(()=>new Set([pageId]));
 const [original,setOriginal]=useState<ContextConsumptionDto>();
 const [corrected,setCorrected]=useState<ContextConsumptionDto>();
 const [asset,setAsset]=useState<AssetPacketRequest>();
 const [slot,setSlot]=useState<"original"|"corrected">("original");
 const [proposedKnowledge,setProposedKnowledge]=useState<string>();
 const [boundKnowledge,setBoundKnowledge]=useState<string>();
 const [taskId,setTaskId]=useState<string>();
 const [error,setError]=useState<string|null>(null);
 const [contextPane,setContextPane]=useState<"assets"|"context">("context");
 const [grantWrite,setGrantWrite]=useState<GrantWrite>();
 useEffect(()=>{setVisited(previous=>new Set([...previous,pageId]));},[pageId]);
 function openContext(next:"original"|"corrected"="original",id?:string){setContextPane("context");setSlot(next);setProposedKnowledge(id);setBoundKnowledge(id);setError(null);onOpenPage?.("13");}
 const pages=[["13","项目记忆与上下文"],["14","纠正、评测与复测"],["22","任务与记录"]] as const;
 return <section className="stitch-ai-space" aria-label="AI 受控工作区">
  <header className="commercial-ai-heading"><h2>AI 库</h2><p>选择资料和版本，再决定允许的用途。撤回后保留历史记录。</p></header>
  <nav className="stitch-ai-nav" aria-label="AI 工作流">{pages.map(([id,label])=><button key={id} type="button" aria-current={pageId===id?"page":undefined} disabled={!onOpenPage} onClick={()=>onOpenPage?.(id)}>{label}</button>)}</nav>
  {(visited.has("13")||pageId==="13")?<div className="stitch-ai-context-layout" hidden={pageId!=="13"}>
   <div className="stitch-ai-object-switcher"><details><summary>查看说明</summary><p>上下文限定 AI 可用的知识、用途、操作和时限，使用时会再次核对。</p><p>保存或采用资产不会自动授权。</p></details><div role="group" aria-label="上下文对象类型"><button type="button" aria-pressed={contextPane==="context"} onClick={()=>setContextPane("context")}>授权上下文</button><button type="button" aria-pressed={contextPane==="assets"} onClick={()=>setContextPane("assets")}>AI 资产候选</button></div></div>
   <div hidden={contextPane!=="assets"} className="stitch-ai-object-pane" aria-label="资产候选工作区">
   <CanonicalAiAssetsSpace onUseAsset={value=>{setAsset(structuredClone(value));onOpenPage?.("14");}} parseAsset={parseAiAsset} parseGrant={parseAssetGrant} packetCommand={prepareAssetPacket} onOpenReference={onOpenReference}/>
   </div><div className="stitch-ai-card stitch-ai-object-pane" hidden={contextPane!=="context"} aria-label="授权上下文工作区">
   {slot==="corrected"?<p>请为纠正后的知识单独授权复测。</p>:null}
   <CanonicalContextSpace active={pageId==="13"&&contextPane==="context"} onGrantWrite={setGrantWrite} initialLearningItemKey={slot==="original"?initialLearningItemKey:undefined} proposedKnowledgeId={proposedKnowledge} onKnowledgeBound={setBoundKnowledge} onOpenReference={onOpenReference} onUse={(value,grant)=>{if(boundKnowledge&&grant.knowledge_id!==boundKnowledge){setError("请选择这条知识对应的授权。");return;}if(slot==="corrected"){if(!grant.operations.includes("retest")){setError("请先允许本地复测。");return;}setCorrected(value);}else setOriginal(value);setError(null);onOpenPage?.("14");}}/>
   {error?<p role="alert">{error}</p>:null}
   </div>
  </div>:null}
  {(visited.has("14")||pageId==="14")?<div className="stitch-ai-stage" hidden={pageId!=="14"}><div className="stitch-ai-card"><CanonicalAiJourneySpace active={pageId==="14"} grantWrite={grantWrite} initialConsumption={original} initialRetestConsumption={corrected} initialAssetConsumption={asset} onOpenContext={openContext} onTask={setTaskId} onOpenReceipts={id=>{setTaskId(id);onOpenPage?.("22");}}/></div><details className="stitch-ai-card"><summary>人物档案与获准记忆</summary><CharacterMemoryPanel/></details></div>:null}
  {(visited.has("22")||pageId==="22")?<div className="stitch-ai-card" hidden={pageId!=="22"}><CanonicalMachineReceiptsSpace initialTaskId={taskId} active={pageId==="22"} onOpenFolderBatch={onOpenFolderBatch}/><button onClick={()=>onOpenPage?.("14")}>返回纠正与复测</button></div>:null}
 </section>;
}

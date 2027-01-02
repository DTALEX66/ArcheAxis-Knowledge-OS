import { useResourceLanding } from "../presentation/personalAssetVisit";
import { FutureHostBoundary, useFutureHostReadBasis, fixedDocumentObject } from "../components/FutureHostBoundary";
import {GlassSurface} from "../design-system/GlassSurface";
import { useDocumentWriteLease } from "../workspace/documentSessions";
import { useEffect, useId, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import { ApiError } from "../api/client";
import { assertCoreDto, type DocumentDto, type MachineDocumentsPageDto, type MachineDocumentSummaryDto, type MachineRubricDto, type SourceDto, type KnowledgeDto } from "../api/generated/core-contract";
import type { AiAsset, AssetSnapshot, AssetReview, AssetContextGrant, AssetPacketRequest, AssetPacketResponse } from "../api/generated/ai-asset-contract";
import type { ObjectReference } from "../api/generated/research-contract";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import { localExpiryValue, parseLocalExpiry, expiryDescription } from "../presentation/localExpiry";
import { failureMessage } from "../presentation/labels";
import { RawReceiptButton } from "../components/DiagnosticConsole";
import { ObjectReferencePicker } from "../components/ObjectReferencePicker";
import { AiAssetPacketPanel } from "../components/AiAssetPacketPanel";
import { AaosButton, AaosDialog } from "../design-system/AaosPrimitives";
import { focusVisibleTarget } from "../presentation/focus";
import { AaosIcon } from "../components/AaosIcon";
import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { KnowledgeCurrentnessNotice } from "../components/KnowledgeCurrentnessNotice";
import { ReaderVersionTimeline } from "../components/ReaderVersionTimeline";

type Obj=Record<string,unknown>;
type Draft={value:AiAsset;envelope:Obj;base:DocumentDto|null;serial:number;dirty:boolean};
type SaveAction=AiAsset["state"]|"review";
type HistoryReadKey={base:AssetSnapshot;version:number;generation:number;seq:number;serial:number};
type HistoricalAsset={base:AssetSnapshot;document:DocumentDto;asset:AiAsset};
type HistoryNotice={key:HistoryReadKey;phase:"loading"|"failed";reason?:unknown};
type Attempt={operation:"document_create"|"document_draft";payload:Obj;id:string;version:number;title:string;serial:number;value:AiAsset;source_id:string|null;source_revision:string|null};
const object=(v:unknown):Obj=>{if(!v||typeof v!=="object"||Array.isArray(v))throw new Error("不兼容的资产对象");return v as Obj;};
const ordered=(v:unknown):unknown=>Array.isArray(v)?v.map(ordered):v&&typeof v==="object"?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,ordered(x)])):v;
const equal=(a:unknown,b:unknown)=>JSON.stringify(ordered(a))===JSON.stringify(ordered(b));
const snapshot=(d:DocumentDto):AssetSnapshot=>({document_id:d.document_id,version:d.version,content_sha256:d.content_sha256});
function matchesAssetRow(row:MachineDocumentSummaryDto, doc:DocumentDto){
  return doc.document_id===row.document_id&&doc.version===row.version&&doc.content_sha256===row.content_sha256&&doc.title===row.title;
}
function assetStage(asset:AiAsset){
  if(asset.state==="withdrawn")return {state:"已撤回",next:"查看历史"};
  if(asset.state==="adopted")return {state:"已采用",next:"查看固定版与使用授权"};
  if(asset.review?.outcome==="passed")return {state:"评审通过 · 待采用",next:"查看评审与采用"};
  if(asset.review?.outcome==="failed")return {state:"评审未通过",next:"查看依据与修订"};
  if(asset.review?.outcome==="unmeasured")return {state:"评审未完成",next:"查看依据并继续评审"};
  return {state:"待评审",next:"核对来源并评审"};
}
function AssetQueueRow({row,selected,disabled,parseAsset,onOpen}:{
  row:MachineDocumentSummaryDto;selected:boolean;disabled:boolean;parseAsset:(value:unknown)=>AiAsset|null;onOpen:()=>void;
}){
  const [result,setResult]=useState<{asset:AiAsset|null}|null>(null);
  useEffect(()=>{
    let active=true;
    setResult(null);
    void coreCommand<DocumentDto>("document_get",{document_id:row.document_id}).then(doc=>{
      if(!active)return;
      const asset=matchesAssetRow(row,doc)?parseAsset(object(object(doc.editor_json).attrs).archeaxis_ai_asset):null;
      setResult({asset});
    }).catch(()=>{if(active)setResult({asset:null});});
    return ()=>{active=false;};
  },[row.document_id,row.version,row.content_sha256,row.title,parseAsset]);
  const stage=result?.asset?assetStage(result.asset):null;
  return <li data-context-surface="asset-candidate" data-context-identity={JSON.stringify([row.document_id,row.version,row.content_sha256])}>
    <div className="tide-queue-record"><button type="button" className="tide-queue-title" data-context-command="open" data-context-label={"查看资产 V"+row.version} aria-current={selected?"true":undefined}
      disabled={disabled} onClick={onOpen}>{row.title} · v{row.version}</button>
      <span className="tide-ai-chip">{stage?.state??(result?"状态未核对":"正在读取状态…")}</span></div>
    <small>{stage?.next??"打开记录查看固定版本"}</small>
  </li>;
}
/** Fixed saved data is a read view, never an editable draft or a claim that a source is reachable. */
type ReferenceDisplay={identity:string; text:string; matched:boolean; detail?:string};
function FixedReferenceRow({label,reference,index,onOpen}:{label:string;reference:ObjectReference;index:number;onOpen?:(ref:ObjectReference)=>void}){
  const identity=JSON.stringify(reference);
  const [display,setDisplay]=useState<ReferenceDisplay|null>(null);
  const shown=display?.identity===identity?display:null;
  const kind=reference.kind==="document"?"文档 v"+reference.version:reference.kind==="source"?"原件":"知识";
  useEffect(()=>{
    let active=true;
    setDisplay(null);
    async function read(){
      let text="",matched=false;
      // Existing pinned reader remains responsible for original bytes and human review.
      // Metadata reads never replace the exact stored reference.
      if(reference.kind==="document"){
        const doc=await coreCommand<DocumentDto>("document_version",{document_id:reference.document_id,version:reference.version});
        matched=doc.document_id===reference.document_id&&doc.version===reference.version&&(!reference.block_id||doc.blocks.some(b=>b.block_id===reference.block_id));
        if(matched)text=documentDisplayTitle(doc.title);
      }else if(reference.kind==="source"){
        const source=await coreCommand<SourceDto>("source_get",{source_id:reference.source_id});
        matched=source.source_id===reference.source_id&&source.sha256===reference.sha256;
        if(matched)text=source.original_name;
      }else{
        const knowledge=await coreCommand<KnowledgeDto>("knowledge_get",{id:reference.knowledge_id});
        matched=knowledge.knowledge_id===reference.knowledge_id;
        if(matched&&typeof knowledge.body==="string")text="知识摘录 · "+Array.from(knowledge.body.trim().replace(/\s+/g," ")).slice(0,44).join("");
      }
      if(active)setDisplay({identity,text,matched});
    }
    void read().catch(reason=>{if(active)setDisplay({identity,text:"",matched:false,detail:failureMessage(reason)});});
    return()=>{active=false;};
  },[identity]);
  return <li className="tide-reference-row">
    <AaosButton variant="ghost" className="tide-reference-link" disabled={!onOpen} onClick={()=>onOpen?.(reference)}
      aria-label={`查看${label} ${index+1} · ${kind}${shown?.matched&&shown.text?" · "+shown.text:""}`}>
      <span className="tide-reference-ordinal" aria-hidden="true">{index+1}</span>
      <AaosIcon name={reference.kind==="knowledge"?"Knowledge":"Source"} size={17}/>
      <span className="tide-reference-name">{shown?.matched&&shown.text?shown.text:label}</span>
      <span className="tide-reference-kind">{kind}</span>
    </AaosButton>
    <small className="tide-reference-status">{!shown?"正在读取引用名称…":!shown.matched?"引用暂时无法核对，未替换":reference.kind==="knowledge"?"知识身份已匹配 · 当前版本及内容仍待核对":"引用身份已匹配 · 正文待人工核对"}</small>
    {shown?.detail?<small role="status">{shown.detail}</small>:null}
    <details className="tide-reference-technical"><summary>固定引用身份</summary>
      <small>{reference.kind==="document"?reference.document_id+(reference.block_id?" · 块 "+reference.block_id:""):reference.kind==="source"?reference.source_id+" · 指纹 "+reference.sha256:reference.knowledge_id}</small>
      <RawReceiptButton label={"固定"+label+" "+(index+1)+" 身份"} payload={reference}/>
    </details>
  </li>;
}
function FixedAssetReferences({label,items,onOpen}:{label:string;items:AiAsset["provenance"];onOpen?:(ref:ObjectReference)=>void}){
  const [expanded,setExpanded]=useState(false);
  const entry=(ref:ObjectReference,index:number)=><FixedReferenceRow key={JSON.stringify([ref,index])} label={label} reference={ref} index={index} onOpen={onOpen}/>;
  return <div className="tide-fixed-references">
    <h4>{label} · {items.length} 项固定引用</h4>
    {!items.length?<p className="tide-ai-muted">未登记引用。</p>:<>
      <ul>{items.slice(0,2).map(entry)}</ul>
      {items.length>2?<details onToggle={event=>setExpanded(event.currentTarget.open)}><summary>查看其余 {items.length-2} 项{label}</summary>{expanded?<ul>{items.slice(2).map((ref,index)=>entry(ref,index+2))}</ul>:null}</details>:null}
    </>}
  </div>;
}
function FixedAssetReading({doc,asset,dirty,onOpenReference}:{doc:DocumentDto;asset:AiAsset;dirty:boolean;onOpenReference?:(ref:ObjectReference)=>void}){
  const structured=typeof asset.content!=="string",content=structured?(JSON.stringify(asset.content,null,2)??""):asset.content as string;
  const characters=Array.from(content);
  const long=characters.length>160;
  return <section className="tide-fixed-reading" aria-label="固定版本只读内容与引用">
    <h4>固定版本内容 · v{doc.version}</h4>
    {dirty?<p className="tide-ai-muted">下方为已保存版本，未保存的编辑不会覆盖其内容和引用。</p>:null}
    {structured?<details><summary>查看保存的结构化内容</summary><pre aria-label="固定版本完整内容">{content}</pre></details>:content?<p className="tide-fixed-content">{long?"内容预览（前 160 字）：":""}{long?characters.slice(0,160).join(""):content}</p>:<p className="tide-ai-muted">未填写内容。</p>}
    {long&&!structured?<details><summary>查看固定版本完整内容</summary><pre aria-label="固定版本完整内容">{content}</pre></details>:null}
    <FixedAssetReferences label="实际来源" items={asset.provenance} onOpen={onOpenReference}/>
    <FixedAssetReferences label="适用范围" items={asset.scope} onOpen={onOpenReference}/>
    {(asset.provenance.length||asset.scope.length)?<p className="tide-ai-muted">引用为此版本保存的记录；请打开对应引用核对原件及可用状态。</p>:null}
  </section>;
}
/** History projects only the authorised, read-back response; no eager reference or packet reads. */
function HistoricalAssetReading({record,currentVersion,onOpenReference}:{record:HistoricalAsset;currentVersion:number;onOpenReference?:(reference:ObjectReference)=>void}){
  const {document:doc,asset}=record;
  const content=typeof asset.content==="string"?asset.content:JSON.stringify(asset.content,null,2);
  const savedState=assetStage(asset).state;
  const kindLabel={memory:"记忆",knowledge_package:"知识包",rule:"规则",skill:"技能",experience:"经验"}[asset.kind];
  const refs=(label:string,items:ObjectReference[])=><div className="tide-fixed-references" aria-label={`历史${label}`}>
    <h4>历史{label} · {items.length} 项固定引用</h4>
    {!items.length?<p className="tide-ai-muted">该版本未登记。</p>:<ul>{items.map((reference,index)=>{
      const kind=reference.kind==="document"?"文档 v"+reference.version:reference.kind==="source"?"原件":"知识";
      return <li className="tide-reference-row" key={JSON.stringify([reference,index])}>
        <span className="tide-reference-name">{label} {index+1} · {kind}</span>
        {onOpenReference?<AaosButton variant="ghost" onClick={()=>onOpenReference(reference)}>查看历史{label} {index+1}</AaosButton>:null}
        <details className="tide-reference-technical"><summary>该版本记录的固定身份</summary>
          <small>{reference.kind==="document"?reference.document_id+(reference.block_id?" · 块 "+reference.block_id:""):reference.kind==="source"?reference.source_id+" · 指纹 "+reference.sha256:reference.knowledge_id}</small>
        </details>
      </li>;
    })}</ul>}
  </div>;
  const snapshots=(label:string,items:AssetSnapshot[])=><div className="tide-fixed-references" aria-label={label}>
    <h4>{label} · {items.length} 项</h4>
    {!items.length?<p className="tide-ai-muted">该版本无记录。</p>:<ul>{items.map((item,index)=><li key={JSON.stringify([item,index])}><strong>{label} {index+1} · v{item.version}</strong>
      <details><summary>固定版本身份</summary><p>{item.document_id} · 指纹 {item.content_sha256}</p></details></li>)}</ul>}
  </div>;
  return <section className="tide-fixed-reading" aria-label="历史资产只读检视">
    <h4 tabIndex={0}>历史 v{doc.version} 只读</h4>
    <p>{documentDisplayTitle(doc.title)} · {doc.version===currentVersion?"所选为当前保存版的只读回执":`当前已保存 v${currentVersion}，此处仅显示旧版 v${doc.version}`}</p>
    <p className="tide-ai-muted">仅为该固定版本当时保存的记录，不代表当前采用、引用可用或使用授权；不会修改资产、准备上下文包或执行任务。</p>
    <dl className="tide-ai-facts">
      <div><dt>历史记录状态</dt><dd>{savedState}</dd></div>
      <div><dt>历史资产类型</dt><dd>{kindLabel}</dd></div>
      <div><dt>历史用途</dt><dd>{asset.purpose||"未填写"}</dd></div>
      <div><dt>该版本记录的到期</dt><dd>{expiryDescription(asset.expires_at)}</dd></div>
    </dl>
    <h4>历史资产正文</h4>
    {content?<pre className="tide-fixed-content" aria-label="历史资产完整正文" style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{content}</pre>:<p className="tide-ai-muted">该版本未填写内容。</p>}
    {refs("来源",asset.provenance)}
    {refs("适用范围",asset.scope)}
    {(asset.provenance.length||asset.scope.length)?<p className="tide-ai-muted">这里不自动读取引用内容；如需核对，由你打开对应固定引用，当前可用状态另行核对。</p>:null}
    {snapshots("历史知识包成员",asset.members)}
    {snapshots("历史冲突版本",asset.conflicts)}
    {asset.revises?snapshots("历史修订依据",[asset.revises]):null}
    {asset.review?<details><summary>此版本保存的人工评审</summary>
      <p>记录结果：{{passed:"通过",failed:"未通过",unmeasured:"未测量"}[asset.review.outcome]} · {asset.review.reviewer||"未填写署名"}</p>
      <p>{asset.review.basis}</p>
      <ul>{asset.review.judgments.map((j,i)=><li key={JSON.stringify([j.criterion_id,i])}>准则 {i+1}（{j.criterion_id}） · {{passed:"通过",failed:"未通过",unmeasured:"未测量"}[j.outcome]}<p>{j.basis}</p></li>)}</ul>
      {snapshots("评审绑定资产",[asset.review.asset])}{snapshots("评审绑定准则",[asset.review.rubric])}
    </details>:<p className="tide-ai-muted">该版本没有已保存的人工评审。</p>}
    <details><summary>历史文档身份与诊断</summary><p>{doc.document_id} · v{doc.version} · 指纹 {doc.content_sha256}</p>
      {doc.source_id?<p>该记录载明关联原件 {doc.source_id} · {doc.source_revision||"原件版本未记录"}</p>:null}
      <RawReceiptButton label="完整资产历史" payload={doc}/>
    </details>
  </section>;
}
const GRANT_PENDING_NOTICE="请先取消或保存当前授权草稿，或核对待处理的授权操作。当前固定资产保留。";
const blank=():Draft=>({value:{schema:"archeaxis.ai-asset/v1",kind:"memory",content:"",purpose:"",scope:[],provenance:[],expires_at:null,state:"candidate",members:[],conflicts:[],revises:null,review:null,source_payload:null},envelope:{type:"doc",content:[]},base:null,serial:0,dirty:false});
/** Parser supplied by the generated-contract integration. Never strip unsupported fields. */
export function CanonicalAiAssetsSpace({parseAsset,onOpenReference,parseGrant,packetCommand,onUseAsset,workspaceHeader,futureHostActive=false}: {
  futureHostActive?:boolean;
  workspaceHeader?:import("react").ReactNode;
  parseAsset:(value:unknown)=>AiAsset|null;onOpenReference?:(reference:ObjectReference)=>void;
  parseGrant:(value:unknown)=>AssetContextGrant|null;packetCommand:(request:AssetPacketRequest)=>Promise<AssetPacketResponse>;onUseAsset?:(request:AssetPacketRequest)=>void;
}) {
  const futureHost=useFutureHostReadBasis();
  const draft=useRef<Draft>(blank()),attempt=useRef<Attempt|null>(null),saving=useRef(false),mounted=useRef(true),epoch=useRef(0),listEpoch=useRef(0),historyEpoch=useRef(0),owner=useId();
  const [,redraw]=useState(0),[rows,setRows]=useState<MachineDocumentSummaryDto[]>([]),[cursor,setCursor]=useState<string|null>(null),[listRevision,setListRevision]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState<unknown>(null),[message,setMessage]=useState("");
  const [editorOpen,setEditorOpen]=useState(false),[visibleCount,setVisibleCount]=useState(6);
  const [listing,setListing]=useState(true),[listFailure,setListFailure]=useState<{reason:unknown}|null>(null);
  const [confirmedShortCount,setConfirmedShortCount]=useState<number|null>(null);
  const [grantPendingView,setGrantPendingView]=useState(false);
  const editorId=useId(),assetTitle=useRef<HTMLHeadingElement>(null),editorTitle=useRef<HTMLHeadingElement>(null);
  const newCandidateButton=useRef<HTMLButtonElement>(null),grantPending=useRef(false),assetWorkspace=useRef<HTMLElement>(null);
  const editorReturnFocus=useRef<{opener:Element|null}|null>(null);
  const [discardOpen,setDiscardOpen]=useState(false);
  const discardRequest=useRef<{draft:Draft;serial:number;opener:HTMLButtonElement;confirmed:boolean}|null>(null);
  const [grantActionHost,setGrantActionHost]=useState<HTMLDivElement|null>(null);
  const [grantDraftHost,setGrantDraftHost]=useState<HTMLDivElement|null>(null);
  const [unsupported,setUnsupported]=useState<DocumentDto|null>(null),[history,setHistory]=useState<HistoricalAsset|null>(null),[historyVersion,setHistoryVersion]=useState("1"),[historyNotice,setHistoryNotice]=useState<HistoryNotice|null>(null);
  const historyHeading=useRef<HTMLHeadingElement>(null);
  const [picker,setPicker]=useState<"scope"|"provenance"|"members"|"conflicts"|"revises"|"rubric"|null>(null),pickerRef=useRef<typeof picker>(null);
  const [raw,setRaw]=useState<string|null>(null),rawRef=useRef<string|null>(null),[expiry,setExpiry]=useState<string|null>(null),expiryRef=useRef<string|null>(null),[rubric,setRubric]=useState<MachineRubricDto|null>(null),[review,setReview]=useState<AssetReview|null>(null);
  const documentLease=useDocumentWriteLease(draft.current.base?.document_id);
  const reviewPending=useRef(false);
  useEffect(()=>{reviewPending.current=review!==null;publish();},[review]);
  function publish(){if(!mounted.current)return;redraw(x=>x+1);window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner,dirty:draft.current.dirty||!!attempt.current||saving.current||!!pickerRef.current||rawRef.current!==null||expiryRef.current!==null||reviewPending.current}}));}
  function selectPicker(v:typeof picker){pickerRef.current=v;setPicker(v);publish();}
  function transient(content:string|null){rawRef.current=content;setRaw(content);publish();}
  function grantBlocked(){if(!grantPending.current)return false;setMessage(GRANT_PENDING_NOTICE);assetWorkspace.current?.querySelector<HTMLElement>('.tide-ai-grant [aria-label="固定版授权"]')?.focus({preventScroll:true});return true;}
  function edit(change:Partial<AiAsset>){if(grantBlocked()||saving.current||!documentLease.canWrite||unsupported||draft.current.value.state==="withdrawn")return;historyEpoch.current++;draft.current={...draft.current,value:{...draft.current.value,...change,state:"candidate",review:null},serial:draft.current.serial+1,dirty:true};setReview(null);setRubric(null);publish();}
  const blocked=()=>{if(grantBlocked())return true;if(saving.current||draft.current.dirty||attempt.current||pickerRef.current||rawRef.current!==null||expiryRef.current!==null||reviewPending.current){setMessage("请先保存或取消当前编辑。");return true;}return false;};
  function readAsset(d:DocumentDto){const asset=parseAsset(object(object(d.editor_json).attrs).archeaxis_ai_asset);if(!asset)throw new Error("资产元数据不兼容；完整原文只读");return asset;}
  async function list(next?:string){
    const seq=++listEpoch.current;setConfirmedShortCount(null);setListing(true);setListFailure(null);
    try{
      const page=await coreCommand<MachineDocumentsPageDto>("ai_assets_list",next?{cursor:next}:{});
      if(seq!==listEpoch.current||!mounted.current)return;
      setRows(old=>next?[...old,...page.items.filter(x=>!old.some(y=>x.document_id===y.document_id))]:page.items);
      if(!next)setVisibleCount(6);
      // A complete *first* Core page can prove a small list. Never infer
      // the total from a cursor continuation or a retained/error result.
      if(next===undefined&&page.next_cursor===null&&page.items.length>0&&page.items.length<=4&&new Set(page.items.map(row=>row.document_id)).size===page.items.length)setConfirmedShortCount(page.items.length);
      setCursor(page.next_cursor);setListRevision(seq);
    }catch(reason){if(seq===listEpoch.current&&mounted.current)setListFailure({reason});}
    finally{if(seq===listEpoch.current&&mounted.current)setListing(false);}
  }
  useEffect(()=>{mounted.current=true;void list();return()=>{mounted.current=false;epoch.current++;listEpoch.current++;historyEpoch.current++;window.dispatchEvent(new CustomEvent("archeaxis-draft-dirty",{detail:{owner,dirty:false}}));};},[]);
  const assetRequest=useResourceLanding("13");
  useEffect(()=>{
    if(assetRequest?.kind!=="document")return;
    let live=true;
    void open(assetRequest.row,()=>live);
    return ()=>{live=false;};
  },[assetRequest]);
  async function open(row:MachineDocumentSummaryDto,live?:()=>boolean){if(blocked())return;const hostRead=futureHost.capture(),id=row.document_id;const seq=++epoch.current,serial=draft.current.serial;setBusy(true);setError(null);try{const doc=await coreCommand<DocumentDto>("document_get",{document_id:id});if(seq!==epoch.current||!mounted.current||live&&!live())return;if(!matchesAssetRow(row,doc))throw new Error("资产版本或内容已变化，请刷新列表后重新选择。");if(serial!==draft.current.serial||draft.current.dirty){setMessage("读取期间编辑已保留。");return;}let value:AiAsset;try{value=readAsset(doc);}catch{setUnsupported(doc);setEditorOpen(false);return;}draft.current={value:structuredClone(value),envelope:structuredClone(object(doc.editor_json)),base:futureHost.remember(doc,hostRead),serial:0,dirty:false};setUnsupported(null);setEditorOpen(false);setHistory(null);setReview(null);setRubric(null);publish();}catch(e){if(seq===epoch.current&&mounted.current){setError(e);setMessage("未打开该资产。请刷新列表后重试。");}}finally{if(seq===epoch.current&&mounted.current)setBusy(false);}}
  function verify(d:DocumentDto,f:Attempt){return d.document_id===f.id&&d.version===f.version&&d.title===f.title&&d.source_id===f.source_id&&d.source_revision===f.source_revision&&equal(d.editor_json,object(f.payload.body).editor_json)&&equal(readAsset(d),f.value);}
  async function save(state?:SaveAction){if(grantBlocked())return;try{await documentLease.write(()=>saveAsset(state));}catch(error){setError(error);}}
  async function saveAsset(state?:SaveAction){const hostRead=futureHost.capture();if(saving.current||unsupported)return;if(pickerRef.current||rawRef.current!==null||expiryRef.current!==null){setMessage("先提交或取消临时输入。");return;}const current=draft.current;
    if(state&&attempt.current){setMessage("先核对原保存结果，再更改状态。");return;}
    // A persisted review retains its original asset/rubric snapshots. Core validates
    // semantic equality again; changing only state/review does not invalidate it.
    const adoptionReview=review??current.value.review;
    if(review&&!attempt.current&&state!=="review"&&state!=="adopted"){setMessage("请先保存或取消评审。");return;}
    if(state==="review"&&(!current.base||current.dirty||!review||!equal(review.asset,snapshot(current.base))||!review.reviewer.trim()||!review.basis.trim()||review.judgments.some(j=>!j.basis.trim()))){setMessage("保存候选后再填写评审依据。");return;}
    if(state==="adopted"&&(!current.base||current.dirty||!adoptionReview||adoptionReview.outcome!=="passed"||(review&&!equal(review.asset,snapshot(current.base))))){setMessage("请先保存候选并逐项评审。");return;}
    historyEpoch.current++;saving.current=true;setBusy(true);setError(null);publish();let ack=false;
    try{if(!attempt.current){const savedReview=state==="review"&&review?{...review,outcome:review.judgments.some(j=>j.outcome==="failed")?"failed" as const:review.judgments.some(j=>j.outcome==="unmeasured")?"unmeasured" as const:"passed" as const}:adoptionReview;
      const value=structuredClone({...current.value,...(state?{state:state==="review"?"candidate" as const:state,review:state==="adopted"||state==="review"?savedReview:current.value.review}:{})});const editor={...current.envelope,attrs:{...(current.envelope.attrs?object(current.envelope.attrs):{}),archeaxis_ai_asset:value}},requestId=`asset_${crypto.randomUUID()}`;
      attempt.current=current.base?{operation:"document_draft",payload:{document_id:current.base.document_id,body:{expected_version:current.base.version,editor_json:editor}},id:current.base.document_id,version:current.base.version+1,title:current.base.title,serial:current.serial,value,source_id:current.base.source_id,source_revision:current.base.source_revision}:{operation:"document_create",payload:{body:{create_request_id:requestId,title:value.purpose.trim()||"AI 资产候选",editor_json:editor}},id:await documentRequestIdentity(requestId),version:1,title:value.purpose.trim()||"AI 资产候选",serial:current.serial,value,source_id:null,source_revision:null};}
      const f=attempt.current,written=await coreCommand<DocumentDto>(f.operation,structuredClone(f.payload));ack=true;const read=await coreCommand<DocumentDto>("document_get",{document_id:f.id});if(!verify(written,f)||!verify(read,f)||written.content_sha256!==read.content_sha256)throw new Error("资产保存回读不一致");current.base=futureHost.remember(read,hostRead);current.envelope=structuredClone(object(read.editor_json));if(current.serial===f.serial)current.value=structuredClone(f.value);current.dirty=current.serial!==f.serial;attempt.current=null;setReview(null);setRubric(null);setMessage(current.dirty?"已确认提交版本，后续草稿已保留。":"已保存并核对资产。");void list();
    }catch(e){if(!ack&&e instanceof ApiError&&[400,403,422].includes(e.status))attempt.current=null;setError(e);setMessage(attempt.current?"保存结果待核对，已保留草稿。":"未保存，已保留草稿。");}finally{saving.current=false;if(mounted.current){setBusy(false);publish();}}}
  async function reconcile(){const hostRead=futureHost.capture(),f=attempt.current;if(!f||saving.current)return;historyEpoch.current++;saving.current=true;publish();try{const read=await coreCommand<DocumentDto>("document_get",{document_id:f.id});if(!verify(read,f))throw new Error("读回版本不符，已保留草稿");const current=draft.current;current.base=futureHost.remember(read,hostRead);current.envelope=structuredClone(object(read.editor_json));if(current.serial===f.serial)current.value=structuredClone(f.value);current.dirty=current.serial!==f.serial;attempt.current=null;setReview(null);setRubric(null);setMessage("已确认原保存，后续草稿已保留。");void list();}catch(e){setError(e);}finally{saving.current=false;publish();}}
  function historyCurrent(key:HistoryReadKey){
    const base=draft.current.base;
    return mounted.current&&!!base&&key.generation===historyEpoch.current&&key.seq===epoch.current&&key.serial===draft.current.serial&&equal(key.base,snapshot(base));
  }
  function closeHistory(){historyEpoch.current++;setHistory(null);setHistoryNotice(null);historyHeading.current?.focus({preventScroll:true});historyHeading.current?.scrollIntoView?.({block:"nearest"});}
  async function readHistory(version=Number(historyVersion)){
    if(!draft.current.base||saving.current||pickerRef.current||rawRef.current!==null||expiryRef.current!==null||unsupported)return;
    const base=draft.current.base,key:HistoryReadKey={base:snapshot(base),version,generation:++historyEpoch.current,seq:epoch.current,serial:draft.current.serial};
    if(!Number.isSafeInteger(version)||version<1||version>base.version){setHistoryNotice({key,phase:"failed",reason:"请输入已有版本。"});return;}
    setHistoryVersion(String(version));setHistoryNotice({key,phase:"loading"});
    try{
      const doc=await coreCommand<DocumentDto>("document_version",{document_id:base.document_id,version});
      if(doc.document_id!==base.document_id||doc.version!==version||!/^[a-f0-9]{64}$/.test(doc.content_sha256)||
        (version===base.version&&doc.content_sha256!==base.content_sha256))throw new Error("历史身份不符");
      const asset=readAsset(doc);
      if(historyCurrent(key)){setHistory({base:key.base,document:doc,asset});setHistoryNotice(null);}
    }catch(reason){if(historyCurrent(key))setHistoryNotice({key,phase:"failed",reason});}
  }
  function reference(ref:ObjectReference){const target=pickerRef.current;if(target!=="scope"&&target!=="provenance")return;edit({[target]:[...draft.current.value[target],ref]});selectPicker(null);}
  function picked(s:AssetSnapshot,doc:DocumentDto){const target=pickerRef.current;if(target==="rubric"){if(!draft.current.base||draft.current.dirty)return;try{const value=assertCoreDto<MachineRubricDto>("MachineRubricDto",object(object(doc.editor_json).attrs).archeaxis_machine_rubric);setRubric(value);setReview({asset:snapshot(draft.current.base),rubric:s,reviewer:"",basis:"",judgments:value.criteria.map(c=>({criterion_id:c.criterion_id,outcome:"unmeasured",basis:""})),outcome:"unmeasured"});}catch(e){setError(e);}}else if(target==="members"||target==="conflicts")edit({[target]:[...draft.current.value[target],s]});else if(target==="revises")edit({revises:s});selectPicker(null);}
  const current=draft.current,v=current.value,readonly=busy||!documentLease.canWrite||v.state==="withdrawn"||!!unsupported,adoptionReview=review??v.review;
  const feedback = <>{message?<p role="status">{message}</p>:null}{error!=null?<><p role="alert">{failureMessage(error)}</p><RawReceiptButton label="资产操作失败" payload={error}/></>:null}</>;
  const recoveryActions=attempt.current?<div className="tide-ai-actions"><button disabled={busy} onClick={()=>void save()}>重试原资产保存</button><button disabled={busy} onClick={()=>void reconcile()}>核对原资产保存</button></div>:null;
  const selection=current.base&&!unsupported?current.base:null;
  const inspected=selection&&history&&equal(history.base,snapshot(selection))?history:null;
  const historyStatus=historyNotice&&historyCurrent(historyNotice.key)&&selection?historyNotice:null;
  // Read-only facts are projected from the exact saved DTO, not the current edit buffer.
  let fixedAsset:AiAsset|null=null;
  if(selection)try{fixedAsset=readAsset(selection);}catch{/* A failed parse is not a verified read view. */}
  const shownFacts=selection?fixedAsset:v;
  const stage=selection&&fixedAsset?assetStage(fixedAsset):null;
  const recordLabel=selection?`《${selection.title}》 · v${selection.version}`:"资产候选草稿";
  const editLabel=v.state==="withdrawn"||!documentLease.canWrite?"查看内容与历史":"编辑资产";
  const reviewDisabled=readonly||v.state!=="candidate"||current.dirty||!current.base||!!attempt.current;
  function newCandidate(){
    if(blocked())return;
    epoch.current++;historyEpoch.current++;draft.current=blank();setUnsupported(null);setHistory(null);setReview(null);setRubric(null);
    setError(null);setMessage("");setEditorOpen(true);publish();
  }
  function closeEditor(){if(blocked())return;editorReturnFocus.current={opener:document.activeElement};setEditorOpen(false);}
  // Discard is only a local editor operation. Never abandon a submitted/uncertain
  // write, authorization, review or transient input through this confirmation.
  function canDiscardDraft(){return draft.current.dirty&&!saving.current&&!busy&&!attempt.current&&!grantPending.current&&!pickerRef.current&&rawRef.current===null&&expiryRef.current===null&&!reviewPending.current&&!review&&!unsupported;}
  function requestDiscard(opener:HTMLButtonElement){
    if(!canDiscardDraft())return;
    discardRequest.current={draft:draft.current,serial:draft.current.serial,opener,confirmed:false};
    setDiscardOpen(true);
  }
  function confirmDiscard(){
    const request=discardRequest.current,d=draft.current;
    if(!request||request.draft!==d||request.serial!==d.serial||!canDiscardDraft()){
      setDiscardOpen(false);setMessage("当前操作或草稿已变化，未放弃任何修改。");return;
    }
    let restored:Draft;
    try{restored=d.base?{value:structuredClone(readAsset(d.base)),envelope:structuredClone(object(d.base.editor_json)),base:d.base,serial:d.serial+1,dirty:false}:{...blank(),serial:d.serial+1};}
    catch(error){setError(error);setDiscardOpen(false);return;}
    epoch.current++;historyEpoch.current++;draft.current=restored;
    setHistory(null);setError(null);
    setMessage(d.base?"已放弃未保存修改，已保存版本不变。":"已放弃未保存候选。");
    request.confirmed=true;setDiscardOpen(false);closeEditor();publish();
  }
  function restoreDiscardFocus(event:Event){
    event.preventDefault();
    const request=discardRequest.current;discardRequest.current=null;
    if(!request)return;
    if(request.confirmed)focusVisibleTarget(draft.current.base?assetTitle.current:newCandidateButton.current,newCandidateButton.current);
    else focusVisibleTarget(request.opener,editorTitle.current);
  }
  useEffect(()=>{
    if(editorOpen||!editorReturnFocus.current)return;
    const {opener}=editorReturnFocus.current;editorReturnFocus.current=null;
    if(assetWorkspace.current?.closest('[hidden],[inert],[aria-hidden="true"]'))return;
    // Returning from the editor is an explicit new view, not a continued history scroll.
    const inspector=assetWorkspace.current?.querySelector<HTMLElement>(".tide-ai-asset-inspector");
    if(inspector)inspector.scrollTop=0;
    const actual=document.activeElement;
    if(actual!==document.body&&actual!==opener&&actual?.isConnected)return;
    const target=selection?assetTitle.current??newCandidateButton.current:newCandidateButton.current;
    target?.focus({preventScroll:true});
  },[editorOpen,selection?.document_id,selection?.version]);
  useEffect(()=>{if(selection&&!editorOpen)assetTitle.current?.focus();},[selection?.document_id,selection?.version]);
  useEffect(()=>{if(editorOpen)editorTitle.current?.focus();},[editorOpen]);
  const compactShort=confirmedShortCount!==null&&rows.length===confirmedShortCount&&visibleCount>=rows.length&&cursor===null&&listRevision>0&&!listing&&!listFailure&&!busy&&!selection&&!unsupported&&!editorOpen&&!current.dirty&&!attempt.current&&!saving.current&&!grantPendingView&&!grantPending.current&&!picker&&raw===null&&expiry===null&&!review&&!discardOpen&&error==null&&!message;
  return <section ref={assetWorkspace} aria-label="AI 基础资产" className="tide-ai-pair tide-assets tide-ai-overview" data-ai-assets-density={compactShort?"confirmed-short":undefined}>
  <GlassSurface as="div" material="pane" lens={false} className="sideglass-stage-body tide-ai-asset-main">
  {workspaceHeader}
  <div data-business-scroll-owner="ai-asset-pane" className="tide-ai-peer-scroll" role="region" aria-label="资产与评审滚动区域" tabIndex={0}>
  <div className="tide-grant-draft-host" ref={setGrantDraftHost}/>
  <section className="tide-ai-panel tide-ai-editor" id={editorId} hidden={!editorOpen||!!unsupported} aria-label="资产编辑与历史">
  {editorOpen&&!unsupported?<>
  <div className="tide-ai-actions tide-asset-editor-heading">
   <h3 ref={editorTitle} tabIndex={-1}>{selection?(readonly&&!busy?"资产内容与历史":"编辑与评审资产") : "新建资产候选"}</h3>
   <button type="button" onClick={closeEditor}>返回资产队列</button>
   {current.dirty?<AaosButton type="button" variant="secondary" disabled={!canDiscardDraft()} title={!canDiscardDraft()?"请先处理临时输入、评审或待核对的保存及授权":undefined} onClick={event=>requestDiscard(event.currentTarget)}>放弃本次未保存修改</AaosButton>:null}
  </div>
  <div className="tide-ai-body tide-asset-fields">
  {feedback}
  {picker?<><ObjectReferencePicker key={picker} rubricOnly={picker==="rubric"} disabled={busy} onPick={picker==="scope"||picker==="provenance"?reference:undefined} onSnapshot={picker!=="scope"&&picker!=="provenance"?picked:undefined} onOpenReference={onOpenReference}/><button onClick={()=>selectPicker(null)}>取消对象选择</button></>:null}
  {review&&rubric?<fieldset disabled={readonly||current.dirty||!!attempt.current}><legend>人工评审当前候选版本</legend><p>{rubric.title} · v{review.rubric.version}</p><label>评审人<input value={review.reviewer} onChange={e=>setReview({...review,outcome:"unmeasured",reviewer:e.target.value})}/></label><label>评审依据<textarea value={review.basis} onChange={e=>setReview({...review,outcome:"unmeasured",basis:e.target.value})}/></label>{rubric.criteria.map((c,i)=><div key={c.criterion_id}><p>{c.label}：{c.expectation}</p><label>判定 {c.label}<select value={review.judgments[i].outcome} onChange={e=>setReview({...review,outcome:"unmeasured",judgments:review.judgments.map((j,n)=>n===i?{...j,outcome:e.target.value as typeof j.outcome}:j)})}><option value="unmeasured">未测量</option><option value="passed">通过</option><option value="failed">未通过</option></select></label><label>依据 {c.label}<textarea value={review.judgments[i].basis} onChange={e=>setReview({...review,outcome:"unmeasured",judgments:review.judgments.map((j,n)=>n===i?{...j,basis:e.target.value}:j)})}/></label></div>)}<button disabled={!review.reviewer.trim()||!review.basis.trim()||review.judgments.some(j=>!j.basis.trim())} onClick={()=>void save("review")}>保存人工评审（保留候选）</button><button disabled={!review.reviewer.trim()||!review.basis.trim()||review.judgments.some(j=>j.outcome!=="passed"||!j.basis.trim())} onClick={()=>setReview({...review,outcome:"passed"})}>确认全部人工评审通过</button><button onClick={()=>{setReview(null);setRubric(null);}}>取消未提交评审</button></fieldset>:null}
  <div className="tide-asset-form-grid">
  <label>资产类型<select disabled={readonly} value={v.kind} onChange={e=>edit({kind:e.target.value as AiAsset["kind"],members:[]})}><option value="memory">记忆</option><option value="knowledge_package">知识包</option><option value="rule">规则</option><option value="skill">技能</option><option value="experience">经验</option></select></label>
  </div>
  <div className="tide-asset-form-grid tide-asset-text-fields">
  {typeof v.content==="string"&&raw===null?<label>资产内容<textarea disabled={readonly} value={v.content} onChange={e=>edit({content:e.target.value})}/></label>:null}
  {typeof v.content!=="string"?<p>已保留结构化内容，可按需展开高级编辑查看原文或修改。</p>:null}
  <label>资产用途<textarea disabled={readonly} value={v.purpose} onChange={e=>edit({purpose:e.target.value})}/></label>
  </div>
  <details open={expiry!==null||localExpiryValue(v.expires_at)===null}>
  <summary>资产到期时间：{expiryDescription(v.expires_at)}{v.expires_at!=null&&v.expires_at<=Math.floor(Date.now()/1000)?" · 已到期":""}{expiry!==null?" · 修改待应用":""}</summary>
  <div className="tide-asset-expiry">
  <label>资产到期时间（本地时间）<input type="datetime-local" step="1" disabled={readonly} value={expiry??localExpiryValue(v.expires_at)??""} onChange={e=>{expiryRef.current=e.target.value;setExpiry(e.target.value);publish();}}/></label>
  <p>当前到期：{expiryDescription(v.expires_at)}{expiry!==null?" · 请应用或取消修改":""}</p>
  {localExpiryValue(v.expires_at)===null?<><p role="status">日期选择器无法显示原到期时间，已保留原值。</p><button disabled={readonly} onClick={()=>{expiryRef.current="";setExpiry("");publish();}}>修改为不限时</button></>:null}
  {expiry!==null?<><button disabled={readonly} onClick={()=>{try{const n=parseLocalExpiry(expiry, v.expires_at);edit({expires_at:n});expiryRef.current=null;setExpiry(null);publish();}catch(e){setError(e instanceof Error?e.message:"到期时间无效，原时间保留。");}}}>应用到期时间</button><button onClick={()=>{expiryRef.current=null;setExpiry(null);publish();}}>取消到期时间修改</button></>:null}
  </div>
  </details>
  <div className="tide-ai-actions tide-asset-save">
     <button className="tide-primary" disabled={readonly||!!attempt.current} onClick={()=>void save()}>保存资产候选</button>
  </div>
  {recoveryActions}
  <details><summary>高级：结构化内容与完整引用</summary>{typeof v.content!=="string"?<pre aria-label="结构化内容原文">{JSON.stringify(v.content,null,2)}</pre>:null}<button disabled={readonly||raw!==null} onClick={()=>transient(JSON.stringify(v.content,null,2))}>编辑结构化内容</button><RawReceiptButton label="资产内容与引用详情" payload={v}/></details>
  {raw!==null?<><label>结构化内容草稿<textarea disabled={readonly} value={raw} onChange={e=>transient(e.target.value)}/></label><button disabled={readonly} onClick={()=>{try{edit({content:JSON.parse(raw)});transient(null);}catch{setError("结构化内容不完整，原资产未改变。");}}}>应用结构化内容</button><button onClick={()=>transient(null)}>取消结构化编辑</button></>:null}
  <div className="tide-asset-form-grid tide-asset-reference-fields">
  {(["provenance","scope"] as const).map(key=><fieldset key={key}><legend>{key==="provenance"?"实际来源":"适用范围"}</legend><button disabled={readonly} onClick={()=>selectPicker(key)}>添加{key==="provenance"?"来源":"范围"}</button>{v[key].map((r,i)=><div key={i}><button onClick={()=>onOpenReference?.(r)}>查看固定引用 {i+1}</button>{r.kind==="knowledge"?<KnowledgeCurrentnessNotice knowledgeId={r.knowledge_id} onOpenReference={onOpenReference}/>:null}<button disabled={readonly} onClick={()=>edit({[key]:v[key].filter((_,j)=>j!==i)})}>移除{{provenance:"来源",scope:"范围",members:"成员",conflicts:"冲突"}[key]} {i+1}</button></div>)}</fieldset>)}
  {(["members","conflicts"] as const).filter(key=>key!=="members"||v.kind==="knowledge_package"||v.members.length>0).map(key=><fieldset key={key}><legend>{key==="members"?"知识包成员版本":"冲突版本"}</legend>{key==="members"&&v.kind!=="knowledge_package"?<p className="tide-ai-muted">当前类型不能添加成员版本；已有固定关联仍可查看，按原有写入权限处理。</p>:<button disabled={readonly} title={readonly?"当前资产只读或没有写入权限":undefined} onClick={()=>selectPicker(key)}>添加{key==="members"?"成员":"冲突"}版本</button>}{v[key].map((s,i)=><div key={i}><button onClick={()=>onOpenReference?.({kind:"document",document_id:s.document_id,version:s.version,block_id:null})}>查看{key==="members"?"成员":"冲突"} {i+1} · v{s.version}</button><button disabled={readonly} onClick={()=>edit({[key]:v[key].filter((_,j)=>j!==i)})}>移除{{provenance:"来源",scope:"范围",members:"成员",conflicts:"冲突"}[key]} {i+1}</button></div>)}</fieldset>)}
  </div>
  <button disabled={readonly} onClick={()=>selectPicker("revises")}>选择修订原版本</button>{v.revises?<><button onClick={()=>onOpenReference?.({kind:"document",document_id:v.revises!.document_id,version:v.revises!.version,block_id:null})}>查看被修订版本 {v.revises.version}</button><button disabled={readonly} onClick={()=>edit({revises:null})}>取消修订关联</button></>:null}
  {current.base?<p>正在查看《{current.base.title}》第 {current.base.version} 版。{v.state==="withdrawn"?"已撤回，保留历史版本。":current.dirty?"修改尚未生效，请先保存当前版本。":v.state==="adopted"?"已采用。撤回后停止后续使用，旧版本和已产生的历史记录仍保留。":adoptionReview?.outcome==="passed"?"评审已通过，采用后仍需另行授权使用。":"请先完成人工评审，通过后才能采用。"}</p>:<p>先保存候选，再评审和采用。保存候选不会授权 AI 使用。</p>}
  {v.source_payload!==null?<RawReceiptButton label="保全来源载荷" payload={v.source_payload}/>:null}</div></>:null}
  </section>
  <section className="tide-ai-panel tide-ai-queue" data-context-surface="asset-queue" aria-label="已保存资产与评审队列">
    <h2>资产与评审队列</h2>
    <p className="tide-ai-muted">先核对知识、固定版本和用途，逐项评审；采用不等于授权，撤回保留历史。</p>
    <div className="tide-ai-actions tide-queue-toolbar">
      <AaosButton ref={newCandidateButton} type="button" variant={listFailure?"secondary":"primary"} className={listFailure?undefined:"tide-primary"} disabled={busy} onClick={newCandidate}>新建资产候选</AaosButton>
      <div className="aaos-read-recovery" data-read-failed={!!listFailure||undefined} role="group" aria-label="读取与恢复资产列表">
        {listFailure?<p role="alert">资产列表读取失败，请刷新。{rows.length?"保留上次读取的列表，当前未重新核对。":""}</p>:null}
        <AaosButton variant={listFailure?"primary":"secondary"} data-context-command="refresh" disabled={busy||listing} onClick={()=>void list()}>刷新资产</AaosButton>
        {listFailure?<RawReceiptButton label="资产列表读取失败" payload={listFailure.reason}/>:null}
      </div>
    </div>
    {listing?<p role="status">正在读取资产队列…</p>:null}
    {listRevision>0&&!listing&&!listFailure&&!rows.length?<div className="tide-ai-empty"><strong>还没有已保存的资产</strong><p>新建候选，记录用途和来源，再评审是否采用。</p></div>:null}
    <ul className="tide-asset-rows">{rows.slice(0,visibleCount).map(row=><AssetQueueRow key={`${listRevision}:${row.document_id}:${row.version}:${row.content_sha256}`}
      row={row} parseAsset={parseAsset} selected={!!selection&&matchesAssetRow(row,selection)} disabled={busy} onOpen={()=>void open(row)}/>)}</ul>
    {rows.length>visibleCount?<button type="button" onClick={()=>setVisibleCount(n=>n+6)}>显示更多已读取资产</button>:
      cursor?<button type="button" disabled={listing} onClick={()=>{setVisibleCount(n=>n+6);void list(cursor);}}>更多资产</button>:null}
    {!editorOpen&&!unsupported?<>{feedback}{recoveryActions}</>:null}
  </section>
  </div></GlassSurface>
  <GlassSurface as="div" material="pane" lens={false} className="sideglass-stage-body tide-ai-asset-inspector">
  <div data-business-scroll-owner="ai-asset-pane" className="tide-ai-peer-scroll" role="region" aria-label="固定版本与授权滚动区域" tabIndex={0}>
  <section className="tide-ai-panel tide-ai-selection" data-context-surface="current-asset" data-context-identity={selection?JSON.stringify(snapshot(selection)):undefined} data-context-readonly={readonly} aria-label="固定版本与下一步">
    <h2>固定版本与下一步</h2>
    <FutureHostBoundary page="P13" anchor="ai.assetInspector" active={futureHostActive&&!busy&&!current.dirty&&!attempt.current&&!unsupported}
      scope={futureHost.scope} object={fixedDocumentObject("ai-asset",selection)} objectScope={futureHost.scopeOf(selection)}/>
    {unsupported?<><h3>不兼容资产只读</h3><RawReceiptButton label="完整资产原文" payload={unsupported}/><button onClick={()=>setUnsupported(null)}>返回保留草稿</button>{feedback}</>:
      !selection&&!editorOpen?<div className="tide-ai-empty"><strong>尚未选择资产</strong><p>选择一条资产记录，查看状态、来源与适用范围。未选择固定版本时不能新建使用授权。</p></div>:
      <>
       <div className="tide-fixed-title">
        <h3 ref={assetTitle} tabIndex={-1}>{recordLabel}</h3>
        <span className="tide-ai-chip">{current.dirty?"未保存的候选":stage?.state??"候选草稿"}</span>
       </div>
       <div className="tide-fixed-authorization" ref={setGrantActionHost}/>
       {shownFacts?<dl className="tide-ai-facts">
        <div><dt>用途</dt><dd>{shownFacts.purpose||"未填写"}</dd></div>
        <div><dt>资产类型</dt><dd>{{memory:"记忆",knowledge_package:"知识包",rule:"规则",skill:"技能",experience:"经验"}[shownFacts.kind]}</dd></div>
        {!selection?<><div><dt>来源</dt><dd>{shownFacts.provenance.length?`${shownFacts.provenance.length} 项固定引用`:"未添加"}</dd></div>
        <div><dt>适用范围</dt><dd>{shownFacts.scope.length?`${shownFacts.scope.length} 项范围引用`:"未填写"}</dd></div></>:null}
        <div><dt>资产到期</dt><dd>{expiryDescription(shownFacts.expires_at)}</dd></div>
       </dl>:<p role="status">保存的资产内容尚未核对。</p>}
       {selection&&fixedAsset?<FixedAssetReading doc={selection} asset={fixedAsset} dirty={current.dirty} onOpenReference={onOpenReference}/>:null}
       {v.state==="withdrawn"?<p>这个版本不能再用于新任务；旧版本与历史仍可查。</p>:
         v.state==="adopted"&&!current.dirty?<p>采用此固定版本不会自动授予使用权限。</p>:
         <p>{selection?(v.review?.outcome==="failed"?"查看评审依据，修订后另行评审。":v.review?.outcome==="passed"?"可明确采用此评审版本；采用仍不会授权 AI 使用。":v.review?.outcome==="unmeasured"?"查看已保存的评审依据，补完未测量项后再决定是否采用。":"核对来源并根据实际准则评审；保存候选不授权 AI 使用。"):"先填写内容并保存候选；保存不会授权。"}</p>}
       <div className="tide-ai-actions tide-asset-object-tools" aria-label="资产工具与历史">
        {v.review?<RawReceiptButton label="已保存资产评审" payload={v.review}/>:null}
        {selection?<button type="button" data-context-command="history" aria-controls={editorId} aria-expanded={editorOpen} onClick={()=>editorOpen?closeEditor():setEditorOpen(true)}>{editorOpen?"收起编辑与历史":editLabel}</button>:null}
        {selection&&v.state==="candidate"&&adoptionReview?.outcome!=="passed"?<AaosButton variant="primary" className="tide-primary" disabled={reviewDisabled} onClick={()=>{setEditorOpen(true);selectPicker("rubric");}}>选择实际评审准则</AaosButton>:null}
        {selection&&(v.state==="candidate"||editorOpen)?<AaosButton variant={adoptionReview?.outcome==="passed"&&v.state==="candidate"?"primary":"secondary"} className={adoptionReview?.outcome==="passed"&&v.state==="candidate"?"tide-primary":undefined} disabled={readonly||!!attempt.current||current.dirty||v.state!=="candidate"||adoptionReview?.outcome!=="passed"} onClick={()=>void save("adopted")}>明确采用此评审版本</AaosButton>:null}
        {selection&&v.state!=="withdrawn"?<AaosButton variant="secondary" data-context-command="remove" data-context-label="撤回资产" data-context-confirm="撤回当前资产，保留版本历史。需继续使用时请重新核对授权。" data-context-reason="请先核对写入权限和未保存修改" disabled={readonly||!!attempt.current||current.dirty} onClick={()=>void save("withdrawn")}>撤回资产</AaosButton>:null}
       </div>
      </>}
  </section>
  {selection?<section className="tide-ai-panel tide-fixed-reading" data-context-surface="asset-history" data-context-identity={JSON.stringify([selection.document_id,selection.version,historyVersion])} aria-label="资产历史版本">
    <h3 ref={historyHeading} tabIndex={-1}>资产历史版本</h3>
    <p className="tide-ai-muted">读取固定版只查看其保存的记录，不覆盖当前资产或草稿。</p>
    <fieldset disabled={busy||raw!==null||expiry!==null||!!picker}>
      <legend>选择已保存版本</legend>
      <ReaderVersionTimeline key={JSON.stringify(snapshot(selection))} current={selection.version} viewed={inspected?.document.version} onRead={version=>void readHistory(version)}/>
      <label>历史版本<input type="number" min={1} max={selection.version} value={historyVersion} onChange={e=>{historyEpoch.current++;setHistoryVersion(e.target.value);}}/></label>
      <AaosButton type="button" variant="secondary" data-context-command="history" onClick={()=>void readHistory()}>读取资产历史</AaosButton>
    </fieldset>
    {historyStatus?.phase==="loading"?<p role="status">正在读取第 {historyStatus.key.version} 版…</p>:null}
    {historyStatus?.phase==="failed"?<div role="alert"><p>历史版本读取失败：{failureMessage(historyStatus.reason)}。{inspected?"保留上次已读取的固定版本。":"未显示未核对的历史记录。"}</p><RawReceiptButton label="历史读取失败详情" payload={historyStatus.reason}/></div>:null}
    {inspected?<><AaosButton type="button" variant="secondary" onClick={closeHistory}>关闭历史检视</AaosButton><HistoricalAssetReading key={JSON.stringify(snapshot(inspected.document))} record={inspected} currentVersion={selection.version} onOpenReference={onOpenReference}/></>:null}
  </section>:null}
  <AaosDialog role="alertdialog" title="放弃本次未保存修改？" description={current.base?"仅放弃尚未保存的编辑，已保存版本及历史不变。":"仅放弃这个尚未保存的候选，不会删除已保存资产。"} open={discardOpen} onOpenChange={setDiscardOpen} onCloseAutoFocus={restoreDiscardFocus}>
    <AaosButton type="button" variant="secondary" onClick={()=>setDiscardOpen(false)}>继续编辑</AaosButton>
    <AaosButton type="button" variant="primary" onClick={confirmDiscard}>确认放弃</AaosButton>
  </AaosDialog>
  <AiAssetPacketPanel actionHost={grantActionHost} draftHost={grantDraftHost} selectionBusy={busy} onPendingChange={pending=>{const previous=grantPending.current;grantPending.current=pending;if(previous!==pending&&mounted.current)setGrantPendingView(pending);if(previous&&!pending&&mounted.current)setMessage(message=>message===GRANT_PENDING_NOTICE?"":message);}} asset={current.dirty||attempt.current||unsupported||raw!==null||expiry!==null?null:current.base} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={packetCommand} onUse={onUseAsset}/>
  </div></GlassSurface>
  </section>;
}

import { documentDisplayTitle } from "../presentation/documentDisplayTitle";
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { coreCommand } from "../api/core";
import type { DocumentDto, KnowledgeDto, OriginalDto, SourceDto, AnchorResolutionDto } from "../api/generated/core-contract";
import type { ObjectReference } from "../api/generated/research-contract";
import { subRipPreview } from "./subRipPreview";
import { FixedTransformReader } from "../spaces/FixedTransformReader";
import type { SourceJourneyTarget } from "../presentation/sourceJourney";
import { transformSelection } from "../presentation/fixedTransformExcerpt";
import { MediaReader } from "./MediaReader";
import { RawReceiptButton } from "./DiagnosticConsole";
import { failureMessage, stateLabel } from "../presentation/labels";
import { KnowledgeCurrentnessNotice, type Currentness } from "./KnowledgeCurrentnessNotice";
import { DocumentBacklinks } from "./DocumentBacklinks";
import {useDisplayedDocument} from "../presentation/readerView";
import {useReadingPlaceSession} from "../presentation/useCoreReadingPlace";
const PdfReader = lazy(() => import("./PdfReader").then(m => ({ default: m.PdfReader })));
type Original = { dto: OriginalDto; bytes: Uint8Array; text: string | null };
function OriginalView({ value }: { value: Original }) {
  const [url,setUrl]=useState("");const [page,setPage]=useState(1);
  useEffect(()=>{
    if (!["image/png","image/jpeg","image/webp","image/gif"].includes(value.dto.media_type)) return;
    const owned=URL.createObjectURL(new Blob([value.bytes.slice().buffer],{type:value.dto.media_type}));setUrl(owned);
    return()=>URL.revokeObjectURL(owned);
  },[value]);
  const mime=value.dto.media_type;
  return <><p>{value.dto.name} · {mime} · {value.bytes.length} 字节</p><details><summary>内容指纹</summary><code>{value.dto.sha256}</code></details>
    {url ? <img src={url} alt={`原件 ${value.dto.name}`} /> : mime==="application/pdf" ? <Suspense fallback={<p role="status">正在加载原件阅读器…</p>}><PdfReader bytes={value.bytes} page={page} onPageChange={setPage}/></Suspense> : mime.startsWith("audio/") || mime.startsWith("video/") ? <MediaReader bytes={value.bytes} mediaType={mime}/> : mime==="application/x-subrip" ? subRipPreview(value.bytes, undefined, false) : value.text!==null ? <pre>{value.text}</pre> : <p>原件已校验；此格式暂无内嵌阅读器。</p>}
  </>;
}

type DocumentBlock = DocumentDto["blocks"][number];

/** Read on from the verified block without fetching a newer document or
 * overwriting the saved location. Embedded excerpts stay within their budget. */
function FixedContinuation({blocks, start}:{blocks:DocumentBlock[];start:number}) {
  const [limit,setLimit]=useState(24);
  if(start<0 || start+1>=blocks.length)return null;
  const end=Math.min(blocks.length,start+1+limit);
  return <details className="fixed-continuation">
    <summary>继续阅读此版本</summary>
    {blocks.slice(start+1,end).map(block=>
      <p key={block.block_id}>{block.text_projection}</p>)}
    {end<blocks.length && <button type="button" onClick={()=>setLimit(value=>value+24)}>显示更多正文</button>}
  </details>;
}

function headingRank(block: DocumentBlock): number | undefined {
  const level = (block.node_json as {attrs?: {level?: unknown}} | null)?.attrs?.level;
  return block.kind === "heading" && typeof level === "number" && Number.isInteger(level) && level >= 1 && level <= 6 ? level : undefined;
}

function fixedHeadingSection(blocks: DocumentBlock[], blockId: string): DocumentBlock[] {
  const start = blocks.findIndex(block => block.block_id === blockId);
  if (start < 0) throw new Error("此固定版本没有嵌入的标题。");
  const level = headingRank(blocks[start]);
  if (level === undefined) throw new Error("此固定区段的标题等级不可用。");
  const end = blocks.findIndex((block, index) => index > start && block.kind === "heading" && (headingRank(block) ?? 0) <= level);
  return blocks.slice(start, end < 0 ? blocks.length : end);
}

type PinnedReferenceProps = { reference:ObjectReference;onClose:()=>void;onOpenReference?:(reference:ObjectReference)=>void;expectedDocumentSha?:string;embedded?:boolean;headingSection?:boolean;learningBack?:string; learningKnowledgeActions?:(knowledge:KnowledgeDto,view:Currentness)=>ReactNode };

function fixedReferenceIdentity(reference: ObjectReference, expectedDocumentSha?: string, headingSection = false, embedded = false) {
  const pin=reference.kind==="document" ? [reference.kind,reference.document_id,reference.version,reference.block_id??null] :
    reference.kind==="source" ? [reference.kind,reference.source_id,reference.sha256] : [reference.kind,reference.knowledge_id];
  return JSON.stringify([pin,expectedDocumentSha??null,headingSection,embedded]);
}
/** Read-only object jump in the current surface. Never switches a pinned version to current. */
export function PinnedReferencePanel(props: PinnedReferenceProps) {
  // Scope every ephemeral read, error, extracted excerpt and object URL to the
  // fixed reference before the new React commit, not only after passive effects.
  // Object field ordering and a different callback don't change the fixed pin.
  const identity=fixedReferenceIdentity(props.reference,props.expectedDocumentSha,props.headingSection,props.embedded);
  return <PinnedReferenceContent key={identity} {...props}/>;
}
function PinnedReferenceContent({ reference, onClose, onOpenReference, expectedDocumentSha, embedded = false, headingSection = false, learningBack, learningKnowledgeActions }: PinnedReferenceProps) {
  const region=useRef<HTMLElement>(null);
  const [excerpt, setExcerpt] = useState<SourceJourneyTarget>();
  const excerptButton = useRef<HTMLButtonElement>(null);
  const blockText=useRef<HTMLPreElement>(null);
  const selection=useRef(0),sourceLock=useRef(false);
  const [loadedDocument,setLoadedDocument]=useState<{identity:string;value:DocumentDto;section?:DocumentBlock[]}|null>(null);
  const [knowledge,setKnowledge]=useState<KnowledgeDto|null>(null),[original,setOriginal]=useState<Original|null>(null);
  const [error,setError]=useState<string|null>(null),[retry,setRetry]=useState(0),[loading,setLoading]=useState(true);
  const [sourceBusy,setSourceBusy]=useState(false),[sourceError,setSourceError]=useState<string|null>(null);
  const [errorDetail,setErrorDetail]=useState<unknown>(null),[sourceErrorDetail,setSourceErrorDetail]=useState<unknown>(null);
  const identity=fixedReferenceIdentity(reference,expectedDocumentSha,headingSection,embedded);
  const loaded=loadedDocument?.identity===identity ? loadedDocument : null;
  const document=loaded?.value;
  const viewMissed=useDisplayedDocument(region,embedded?undefined:reference,
    !loading && !error && expectedDocumentSha===document?.content_sha256 ? document : undefined,useReadingPlaceSession());
  const pinnedBlock=reference.kind==="document" && reference.block_id
    ? document?.blocks.find(block=>block.block_id===reference.block_id)
    : undefined;
  const canReadOn=!!expectedDocumentSha && !embedded && pinnedBlock?.kind==="paragraph" && !!pinnedBlock.text_projection.trim();
  const paragraph=canReadOn ? document?.blocks.filter(block=>block.kind==="paragraph" && block.block_id && block.text_projection.trim()).indexOf(pinnedBlock) : undefined;
  useEffect(()=>{if (!embedded) {region.current?.focus();region.current?.scrollIntoView?.({block:"nearest"});}},[identity,embedded]);
  useEffect(()=>{
    const panel=region.current;
    if (!embedded && pinnedBlock && panel?.contains(panel.ownerDocument.activeElement)) {
      blockText.current?.scrollIntoView?.({block:"start",inline:"nearest",behavior:"instant"});
    }
  },[embedded,pinnedBlock]);
  useEffect(()=>{
    setExcerpt(undefined);
    selection.current++;sourceLock.current=false;setSourceBusy(false);setSourceError(null);
    let alive=true;setLoading(true);setError(null);setLoadedDocument(null);setKnowledge(null);setOriginal(null);
    async function load() {
      if (headingSection && (!embedded || reference.kind !== "document" || reference.version !== 1 || !reference.block_id)) {
        throw new Error("固定区段需要文档 v1 的标题引用。");
      }
      if (reference.kind==="document") {
        const d=await coreCommand<DocumentDto>("document_version",{document_id:reference.document_id,version:reference.version});
        if(d.document_id!==reference.document_id || d.version!==reference.version) throw new Error("返回对象与固定版本引用不符。");
        if(expectedDocumentSha&&d.content_sha256!==expectedDocumentSha)throw new Error("固定版本指纹与搜索观察不一致；未替换为其他版本。");
        if(reference.block_id && !d.blocks.some(b=>b.block_id===reference.block_id)) throw new Error("此固定版本没有引用的块；未替换为当前版本。");
        const section = headingSection && reference.block_id ? fixedHeadingSection(d.blocks, reference.block_id) : undefined;
        const length = section
          ? section.reduce((size, block) => size + block.text_projection.length, 0)
          : reference.block_id ? d.blocks.find(b=>b.block_id===reference.block_id)?.text_projection.length ?? 0 : d.text_projection.length;
        if(embedded && length > 1024 * 1024) throw new Error("内容超过单个嵌入的阅读预算，请打开固定引用阅读。");
        if(alive)setLoadedDocument({identity,value:d,section});
      } else if(reference.kind==="knowledge") {
        const k=await coreCommand<KnowledgeDto>("knowledge_get",{id:reference.knowledge_id});
        if(k.knowledge_id!==reference.knowledge_id)throw new Error("知识身份不符。");
        if(embedded && k.body.length > 1024 * 1024)throw new Error("知识正文超过单个嵌入的阅读预算，请打开固定引用阅读。");
        if(alive)setKnowledge(k);
      } else {
        const o=await coreCommand<OriginalDto>("source_original",{source_id:reference.source_id});
        if(o.source_id!==reference.source_id || o.sha256!==reference.sha256)throw new Error("原件身份或 SHA 与引用不符。");
        if(embedded && o.content_base64.length > 4 * Math.ceil(8 * 1024 * 1024 / 3)) throw new Error("原件超过单个嵌入的 8 MiB 预算，请打开固定引用阅读。");
        const bytes=Uint8Array.from(atob(o.content_base64),c=>c.charCodeAt(0));
        const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))).map(x=>x.toString(16).padStart(2,"0")).join("");
        if(digest!==reference.sha256)throw new Error("原件字节校验失败。");
        let text:string|null=null;
        if(o.media_type.startsWith("text/") || ["application/json","application/xml"].includes(o.media_type)) {
          try{text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{/* Original remains verified bytes, no fabricated decoding. */}
        }
        if(alive)setOriginal({dto:o,bytes,text});
      }
    }
    load().catch(e=>{if(alive){
      const readable=failureMessage(e);
      setError(`引用暂时无法读取，请核对来源或重新打开。${readable==="原件身份或 SHA 与引用不符。"?"原件与引用不一致，未显示其他来源。":readable}`);
      setErrorDetail(e instanceof Error?{...e,name:e.name,message:e.message}:e);
    }}).finally(()=>{if(alive)setLoading(false);});
    return()=>{alive=false;selection.current++;};
  },[identity,retry,embedded,headingSection]);
  async function openKnowledgeSource(locate = false) {
    if(!knowledge?.source_id || !onOpenReference || sourceLock.current)return;
    const generation=selection.current,id=knowledge.source_id;sourceLock.current=true;setSourceBusy(true);setSourceError(null);
    try {
      // The recent list may be paginated. Read only the bound source.
      const source=await coreCommand<SourceDto>("source_get",{source_id:id});
      if(selection.current!==generation)return;
      if(source.source_id!==id || !/^[a-f0-9]{64}$/.test(source.sha256) ||
        !/^[a-f0-9]{64}$/.test(source.source_revision))throw new Error("知识绑定的来源记录不可用；未换成其他原件。");
      if (!locate) {
        onOpenReference({kind:"source",source_id:id,sha256:source.sha256});
        return;
      }
      const anchor_id = knowledge.anchor_id;
      if (!anchor_id) return;
      const proof=await coreCommand<AnchorResolutionDto>("anchor_resolve",{source_id:id,anchor_id});
      if (selection.current!==generation) return;
      if (proof.status!=="CURRENT" || proof.scope!=="locator_provenance_only" ||
        proof.source_id!==id || proof.anchor_id!==anchor_id || proof.source_revision!==source.source_revision ||
        proof.current_source_revision!==source.source_revision || typeof proof.position!=="string") {
        throw new Error("固定引文未能核对。");
      }
      try { transformSelection(proof.position); }
      catch {
        setSourceError("这条引用没有可定位的提取正文选区。可以单独读取来源原件。");
        return;
      }
      setExcerpt({source_id:id,source_revision:source.source_revision,sha256:source.sha256,
        extracted:{anchor_id,position:proof.position}});
    } catch(reason) {if(selection.current===generation){setSourceError(`来源暂时无法读取，当前引用仍保留。${failureMessage(reason)}`);setSourceErrorDetail(reason instanceof Error?{...reason,name:reason.name,message:reason.message}:reason);}}
    finally {if(selection.current===generation){sourceLock.current=false;setSourceBusy(false);}}
  }
  const originalPreview = embedded && reference.kind === "source";
  return <aside ref={region} tabIndex={-1} className="ui-pinned-reference" aria-label={embedded ? "固定版本嵌入阅读" : "固定版本引用阅读"}>
    <header>{embedded ? <h5>{originalPreview ? "附件原件" : headingSection ? "固定标题区段" : reference.kind === "document" && reference.block_id ? "指定段落" : "嵌入内容"}</h5> : <h2>{learningBack ? "直接阅读" : "引用对象"}</h2>}<button type="button" onClick={onClose}>{learningBack ?? (originalPreview ? "收起预览" : embedded ? "收起嵌入" : "关闭引用")}</button></header>
    {!learningBack && <p>{originalPreview ? "只读 · 这里显示引用时的原件。" : embedded ? "只读 · 已固定版本，其他引用不会自动展开。" : "只读 · 正在查看固定版本，原有草稿不会改变。"}</p>}
    {loading?<p role="status">正在读取固定引用…</p>:error?<><p role="alert">{error}</p><RawReceiptButton label="引用读取错误详细信息" category="data" payload={errorDetail}/><button type="button" onClick={()=>setRetry(v=>v+1)}>重试引用</button></>:null}
    {document?<><h3>{documentDisplayTitle(document.title)} · 第 {document.version} 版</h3><details><summary>固定版本身份与内容指纹</summary><p>对象身份：<code>{document.document_id}</code></p><p>内容指纹：<code>{document.content_sha256}</code></p></details>
      {loaded?.section ? <section aria-label="固定标题区段"><h4>{loaded.section[0].text_projection}</h4>{loaded.section.slice(1).map(block =>
        <pre key={block.block_id}>{block.text_projection}</pre>
      )}</section> : pinnedBlock ? <section aria-label="引用片段">
        <h4>引用片段{paragraph!==undefined && paragraph>=0 ? " · 第 "+(paragraph+1)+" 段" : ""}</h4>
        <pre ref={blockText} data-fixed-reading="">{pinnedBlock.text_projection}</pre>
        {canReadOn && <FixedContinuation blocks={document.blocks} start={document.blocks.indexOf(pinnedBlock)}/>}
      </section>:<pre data-fixed-reading="">{document.text_projection}</pre>}
      {viewMissed && <small role="status">最近打开未能记录，已保存的阅读位置不变。</small>}
      {document.source_id && document.source_revision?<button type="button" disabled={!onOpenReference} onClick={()=>onOpenReference?.({kind:"source",source_id:document.source_id!,sha256:document.source_revision!})}>读取此版本的来源原件</button>:<p>此版本为独立文档，无来源原件绑定。</p>}
      {!embedded && <RawReceiptButton label="固定文档版本详情" payload={document}/>}
      {learningBack && <DocumentBacklinks document={document} historical onOpenReference={onOpenReference}/>}
    </>:null}
    {knowledge?<><h3>知识条目</h3>
      <p>固定版本 · {stateLabel(knowledge.status)}</p>
      <details><summary>知识对象身份</summary><p>对象身份：<code>{knowledge.knowledge_id}</code></p>
        <p>版本指纹：<code>{knowledge.version}</code></p></details><KnowledgeCurrentnessNotice knowledgeId={knowledge.knowledge_id} onOpenReference={onOpenReference} actions={learningBack&&!embedded&&learningKnowledgeActions ? view=>learningKnowledgeActions(knowledge,view) : undefined}/><pre>{knowledge.body}</pre><p>{knowledge.source_id ? "已绑定来源原件" : "无来源绑定"}；{knowledge.anchor_id ? "已记录引用位置" : "无引用位置"}</p>
      {knowledge.source_id && <button type="button" disabled={sourceBusy || !onOpenReference} onClick={()=>void openKnowledgeSource()}>读取知识绑定的来源原件</button>}
      {learningBack && knowledge.source_id && knowledge.anchor_id && <button type="button" ref={excerptButton}
        disabled={sourceBusy || !onOpenReference} aria-expanded={!!excerpt}
        onClick={()=>excerpt ? setExcerpt(undefined) : void openKnowledgeSource(true)}>
        {excerpt ? "收起提取正文" : "定位提取正文引文"}
      </button>}
      {excerpt && <div onKeyDown={event=>{
        if(event.key!=="Escape" || event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode===229)return;
        event.preventDefault();
        event.stopPropagation();
        setExcerpt(undefined);
        excerptButton.current?.focus();
      }}><FixedTransformReader target={excerpt} active/></div>}
      {sourceBusy && <p role="status">正在核对知识来源身份…</p>}{sourceError && <><p role="alert">{sourceError}</p><RawReceiptButton label="引用来源读取错误详细信息" category="data" payload={sourceErrorDetail}/></>}
    </>:null}
    {original?<OriginalView value={original}/>:null}
  </aside>;
}

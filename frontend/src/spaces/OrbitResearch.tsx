import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight, FileText, Link2 } from "lucide-react";
import { wikipediaLead } from "../presentation/wikipediaLead";
import { coreCommand } from "../api/core";
import type { DocumentDto, SourceDto } from "../api/generated/core-contract";
import type { ResearchDocument, ResearchMaterial, ObjectReference } from "../api/generated/research-contract";

type Original = Extract<ObjectReference,{kind:"source"}>;
type Material = ResearchMaterial & {reference:Original; publicInfo?:ReturnType<typeof publicInfo>};

// A response and its text projection are one piece of evidence. Keep both
// records in the editor. Only collapse a pair bound to the same saved source.
function pairedResponse(m:ResearchMaterial, value:ResearchDocument) {
  if(!/^(cmp|public)_raw_[0-9a-f]{64}$/.test(m.id) || !m.note.startsWith("原始 API 响应字节已保全"))return false;
  return value.materials.some(({reference:ref})=>ref.kind==="source" &&
    m.note.endsWith("对应派生快照："+ref.source_id+" / "+ref.sha256));
}

function boundQuote(m:ResearchMaterial) {
  const ref=m.reference, c=m.citation;
  return ref.kind==="source" && c?.source_sha256===ref.sha256 && c.read_snapshot_sha256===ref.sha256 ? c.quote : "";
}

function publicInfo(m:ResearchMaterial) {
  if(!/^(cmp_material|public_snapshot)_[0-9a-f]{64}$/.test(m.id)||m.reference.kind!=="source")return;
  const quote=boundQuote(m);
  if (m.citation && !quote) return;
  const separator="\n\n内容：\n";
  const cut=quote.startsWith("AAOS 派生内容快照（")?quote.indexOf(separator):-1;
  const header=cut<0?"":quote.slice(0,cut);
  const field=(key:string)=>header.split("\n").find(line=>line.startsWith(key+"："))?.slice(key.length+1);
  const url=field("地址");
  const wiki=field("来源")==="encyclopedia / wikipedia" &&
    /^pageid=(\d+);revid=(\d+);/.exec(field("定位说明")??"");
  const text=cut<0?quote:quote.slice(cut+separator.length);
  const lead=wiki && field("表示")==="wikitext" && field("内容范围")==="excerpt"
    ? wikipediaLead(text,field("定位说明"),url) : undefined;
  return {
    snapshotTitle:field("标题"),
    title:field("标题")||m.note.split("\n")[1],
    group:wiki?"wikipedia:"+wiki[1]:url,
    version:wiki?"维基修订 "+wiki[2]:undefined,
    text, lead,
  };
}

// Only use a public title when it belongs to this exact stored snapshot.
// A matching filename or a different revision of the same source is insufficient.
export function sourceCaption(material:ResearchMaterial|undefined, source:Pick<SourceDto,"source_id"|"sha256"|"original_name">) {
  const ref=material?.reference;
  if(!material||ref?.kind!=="source"||ref.source_id!==source.source_id||ref.sha256!==source.sha256)return source.original_name;
  if(/^(cmp|public)_raw_[0-9a-f]{64}$/.test(material.id)){
    const raw=/^public-research-[0-9a-f-]{36}-(?:encyclopedia|research|community)-([a-z0-9_-]+)\.json$/i.exec(source.original_name);
    if(raw)return raw[1]+" · 原始响应";
  }
  const citation=material.citation;
  if(citation?.source_sha256!==source.sha256||citation.read_snapshot_sha256!==source.sha256)return source.original_name;
  const info=publicInfo(material);
  if(!info?.snapshotTitle)return source.original_name;
  return info.snapshotTitle+" · "+(info.version||"派生快照");
}

function distinct(value:ResearchDocument) {
  const rows:Material[]=[];
  for(const m of value.materials) {
    const ref=m.reference;
    if(ref.kind!=="source" || pairedResponse(m,value))continue;
    const info=publicInfo(m);
    if(!rows.some(r=>r.reference.source_id===ref.source_id || r.reference.sha256===ref.sha256 ||
      (info?.group && r.publicInfo?.group===info.group)))rows.push({...m,reference:ref,publicInfo:info});
    if(rows.length===3)break;
  }
  return rows;
}

function excerpt(m:Material) {
  const lead=m.publicInfo?.lead;
  if (lead) return <>正文节选 · <span data-research-lead="">{lead}</span></>;
  return m.publicInfo?.text || boundQuote(m) || m.note || "未保存摘录，请打开原文核对。";
}

// Row order is not identity. An inserted conclusion must not replace a
// material note, nor may two versions of a linked original share a column.
function comparableFields(doc:ResearchDocument) {
  const fields=new Map<string,{label:string;text:string}>();
  fields.set("question",{label:"研究问题",text:doc.question});
  const groups=[
    ["结论",doc.conclusions],["未决",doc.unresolved],["假设",doc.hypotheses],
    ["实验",doc.experiments],["方法",doc.methods],["反证",doc.counterevidence]
  ] as const;
  for(const [label,rows] of groups)for(const {id,text} of rows)fields.set(JSON.stringify([label,id]),{label,text});
  for(const {id,reference:ref,citation:c,note} of doc.materials) {
    const target=ref.kind==="source"?[ref.source_id,ref.sha256,c?.anchor_id,c?.anchor_position_sha256]:
      ref.kind==="document"?[ref.document_id,ref.version,ref.block_id]:[ref.knowledge_id];
    fields.set(JSON.stringify(["材料",id,ref.kind,...target]),{label:"材料说明",text:note});
  }
  return fields;
}

export function researchChange(before:ResearchDocument,after:ResearchDocument) {
  const a=comparableFields(before),b=comparableFields(after);
  // Prefer an edit of the same row. Show additions/removals against an
  // explicitly absent side, never an unrelated neighbour.
  const edited=Array.from(b.keys()).find(k=>a.has(k)&&a.get(k)!.text!==b.get(k)!.text);
  const key=edited??Array.from(b.keys()).find(k=>!a.has(k))??Array.from(a.keys()).find(k=>!b.has(k));
  if(key===undefined)return null;
  const old=a.get(key),current=b.get(key);
  const left=Array.from(old?.text??""),right=Array.from(current?.text??"");
  let start=0,end=0;
  while(start<Math.min(left.length,right.length)&&left[start]===right[start])start++;
  while(end<Math.min(left.length,right.length)-start && left[left.length-end-1]===right[right.length-end-1])end++;
  return {label:(current??old)!.label,parts:[left,right].map((text,i)=>({
    missing:i?!current:!old,empty:text.length===0,
    prefix:(start>21?"…":"")+text.slice(Math.max(0,start-21),start).join(""),
    changed:text.slice(start,text.length-end).join(""),
    tail:text.slice(text.length-end).join("")
  }))};
}

export function OrbitResearch({doc,value,decode,open,opened,history,children}:{
  children?:ReactNode;
  doc:DocumentDto;value:ResearchDocument;
  decode:(d:DocumentDto)=>ResearchDocument|null;
  open:(material:Material)=>void;opened?:Original;history:(version:number)=>void;
}) {
  const [names,setNames]=useState(new Map<string,string>());
  const [previous,setPrevious]=useState<ResearchDocument|null>();
  const [seen,setSeen]=useState<string[]>([]);
  const [checked,setChecked]=useState<string[]>([]);
  const [claim,...sources]=distinct(value);
  const {document_id,version}=doc;
  useEffect(()=>{
    let live=true;
    // Bind display names to the few originals in this saved version. Do not
    // enumerate the current library while inspecting a read-only record.
    for(const {reference:ref} of distinct(value)){
      void coreCommand<SourceDto>("source_get",{source_id:ref.source_id}).then(source=>{
        if(live&&source.source_id===ref.source_id&&source.sha256===ref.sha256)
          setNames(prior=>new Map(prior).set(key(ref),source.original_name));
      }).catch(()=>{ /* The pinned hash remains visible without a display name. */ });
    }
    if(version>1)void coreCommand<DocumentDto>("document_version",{document_id,version:version-1}).then(prior=>{
      if(live)setPrevious(prior.document_id===document_id&&prior.version===version-1?decode(prior):null);
    }).catch(()=>{if(live)setPrevious(null);});
    return ()=>{live=false;};
  },[document_id,version,decode]);
  useEffect(()=>{
    if(!opened)return;
    const key=opened.source_id+":"+opened.sha256;
    setSeen(old=>old.includes(key)?old:[...old,key]);
  },[opened]);
  const key=(ref:Original)=>ref.source_id+":"+ref.sha256;
  const name=(ref:Original)=>names.get(key(ref))??"固定原件";
  const diff=previous?researchChange(previous,value):null;
  if(!claim)return null;
  const allChecked=sources.length===2 && [claim,...sources].every(m=>checked.includes(key(m.reference)));
  function status(ref:Original) {
    const id=key(ref);
    if(!seen.includes(id))return <small>已展示</small>;
    const done=checked.includes(id);
    return <label className="orbit-check">
      <input type="checkbox" checked={done} onChange={e=>setChecked(old=>e.target.checked?[...old,id]:old.filter(k=>k!==id))}/>
      {done?"人工已核对":"已打开原文 · 标记核对"}
    </label>;
  }
  return <section className="orbit-research" aria-label="固定原件与来源对照">
    <div className="orbit-claim">
      <div><small>{claim.publicInfo?.lead?"固定来源":boundQuote(claim)?"原文引文":"原件说明"}</small>{status(claim.reference)}</div>
      <h3>{excerpt(claim)}</h3>
      <button onClick={()=>open(claim)}><Link2 size={16}/>{name(claim.reference)} · 固定原件 {claim.reference.sha256.slice(0,10)} · 打开原文</button>
    </div>
    <header><h3>对照来源</h3><small>{allChecked&&"本次已逐项核对 · "}来源独立性待人工确认</small></header>
    <div className="orbit-pair">{sources.map((m,i)=>
      <article key={m.id}>
        <button onClick={()=>open(m)} aria-label={"打开来源 "+(i+1)+" 原文"}>
          <i><FileText size={16}/></i><span><b title={name(m.reference)}>{m.publicInfo?.title||name(m.reference)}</b>
          <small>{m.publicInfo?.version && m.publicInfo.version+" · "}{m.publicInfo?"派生快照":"固定原件"} {m.reference.sha256.slice(0,10)}</small></span>打开原文<ChevronRight size={14}/>
        </button>
        {status(m.reference)}
        <p tabIndex={0}>{excerpt(m)}</p>
      </article>)}
      {sources.length<2&&<p>还需绑定不同的来源原件。</p>}
    </div>
    <header><h3>版本对照</h3><small>研究记录{diff?" · "+diff.label:""} · 不改原件</small></header>
    {diff?<div className="orbit-pair orbit-diff">{diff.parts.map((part,i)=>
      <article key={i}>
        <header><b>V{version-1+i} 研究记录 · {i?"当前":"上一版"}</b>
          <button onClick={()=>history(version-1+i)}>查看记录<ChevronRight size={14}/></button></header>
        <p>{part.missing?"本版未记录":part.empty?"本版内容为空":<>{part.prefix}<mark>{part.changed}</mark>{part.tail}</>}</p>
      </article>)}</div>:<p>{version===1?"仅有一版研究记录。":previous===null?"上一版读取失败，无法比较。":!previous?"正在核对记录版本…":"所列正文没有变化，请查看记录核对其他字段。"}</p>}
    {children}
  </section>;
}

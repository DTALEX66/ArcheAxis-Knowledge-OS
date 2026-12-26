import { useMaterialVisit } from "../presentation/materialVisit";
import { useEffect, useRef, useState, type ReactNode } from "react";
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

// Selection-only records and partial citations may not contain the snapshot
// header. Use the saved hit only if the generated pair agrees in both directions.
function pairedWork(m:ResearchMaterial,byId:Map<string,ResearchMaterial>){
  const ref=m.reference;
  if(ref.kind!=="source"||!m.note.startsWith("公开资料派生快照（未核验，未知识采用）\n"))return;
  const cmp=m.id.startsWith("cmp_material_");
  const peer=byId.get(m.id.replace(/^(cmp_material|public_snapshot)_/,cmp?"cmp_raw_":"public_raw_"));
  const raw=peer?.reference;
  if(!peer||raw?.kind!=="source"||raw.source_id===ref.source_id)return;
  const [label,request,reverse,...extra]=peer.note.split("\n");
  if(extra.length||label!=="原始 API 响应字节已保全（未核验；不是文章全文）"||
    reverse!=="对应派生快照："+ref.source_id+" / "+ref.sha256)return;
  const forward=(cmp?"对应原始API：":"对应原始 API：")+raw.source_id+" / "+raw.sha256;
  if(!m.note.endsWith("\n"+request+"\n"+forward+(cmp?"\n定位仅指派生快照。":"")))return;
  const fields=/^请求 [a-zA-Z0-9_-]{1,128} \/ (encyclopedia|community|research) \/ (\S+)$/.exec(request);
  if(!fields)return;
  const [,family,hit]=fields;
  if(family==="encyclopedia"){
    const wiki=/^(wikipedia:en:[1-9]\d*):[1-9]\d*$/.exec(hit);
    if(wiki)return wiki[1];
    if(/^https:\/\/dbpedia\.org\/resource\/[^\s/?#]+$/.test(hit))return hit;
  }
  if(family==="community"&&/^stackexchange:(academia|stats):question:[1-9]\d*$/.test(hit))return hit;
  if(family==="research"&&/^https:\/\/(openalex\.org\/W[1-9]\d*|doi\.org\/10\.\d{4,9}\/[^\s?#]+)$/.test(hit))return hit;
}

function publicInfo(m:ResearchMaterial,byId?:Map<string,ResearchMaterial>) {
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
  const question=field("来源")==="community / stackexchange" &&
    /^https:\/\/(stats|academia)\.stackexchange\.com\/questions\/([1-9]\d*)(?:\/[^/?#\s]*)?$/.exec(url??"");
  // Slugs and revisions change. Page IDs and question numbers are site-local.
  let group=url;
  if(wiki&&/^https:\/\/en\.wikipedia\.org\/w\/index\.php\?oldid=\d+$/.test(url??""))group="wikipedia:en:"+wiki[1];
  else if(question)group="stackexchange:"+question[1]+":question:"+question[2];
  else if(!header&&byId)group=pairedWork(m,byId);
  const text=cut<0?quote:quote.slice(cut+separator.length);
  const lead=wiki && field("表示")==="wikitext" && field("内容范围")==="excerpt"
    ? wikipediaLead(text,field("定位说明"),url) : undefined;
  return {
    snapshotTitle:field("标题"),
    title:field("标题")||m.note.split("\n")[1],
    group,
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
  const byId=new Map(value.materials.map(m=>[m.id,m]));
  for(const m of value.materials) {
    const ref=m.reference;
    if(ref.kind!=="source" || pairedResponse(m,value))continue;
    const info=publicInfo(m,byId);
    if(!rows.some(r=>r.reference.source_id===ref.source_id || r.reference.sha256===ref.sha256 ||
      (info?.group && r.publicInfo?.group===info.group)))rows.push({...m,reference:ref,publicInfo:info});
  }
  return rows;
}

function excerpt(m:Material) {
  const lead=m.publicInfo?.lead;
  if (lead) return <>正文节选 · <span data-research-lead="">{lead}</span></>;
  return m.publicInfo?.text || boundQuote(m) || m.note || "未保存摘录，请打开原文核对。";
}

// Only compare like with like. A changed material pin is removal + addition,
// never an edit of the note on a different original.
type Field={label:string;text:string};
const structured=(v:unknown):string=>JSON.stringify(v,(_,item)=>
 item && typeof item==="object" && !Array.isArray(item)
   ? Object.fromEntries(Object.keys(item).sort().map(k=>[k,item[k]])) : item,2);
function comparableFields(doc:ResearchDocument) {
  const fields=new Map<string,Field>();
  const put=(key:unknown[],label:string,text:string)=>fields.set(JSON.stringify(key),{label,text});
  put(["question"],"研究问题",doc.question);
  const groups=[
    ["结论",doc.conclusions],["未决",doc.unresolved],["假设",doc.hypotheses],
    ["实验",doc.experiments],["方法",doc.methods],["反证",doc.counterevidence]
  ] as const;
  for(const [label,rows] of groups)for(const row of rows){
    put([label,row.id,"text"],label,row.text);
    if("sources" in row){
      if(row.sources.length)put([label,row.id,"sources"],label+" · 来源",structured(row.sources));
      if(row.basis.length)put([label,row.id,"basis"],label+" · 依据",structured(row.basis));
    }else if(row.references.length)put([label,row.id,"references"],label+" · 引用",structured(row.references));
  }
  for(const {id,reference:ref,citation:c,note} of doc.materials) {
    const target=ref.kind==="source"?[ref.source_id,ref.sha256,c?.anchor_id,c?.anchor_position_sha256]:
      ref.kind==="document"?[ref.document_id,ref.version,ref.block_id??null]:[ref.knowledge_id];
    const pin=["材料",id,ref.kind,...target];
    put([...pin,"note"],"材料说明",note);
    put([...pin,"reference"],"材料 · 固定引用",structured(ref));
    if(c){
      put([...pin,"quote"],"材料 · 引文",c.quote);
      const {quote:_,...citationIdentity}=c;
      put([...pin,"citation"],"材料 · 引文定位与指纹",structured(citationIdentity));
    }
  }
  return fields;
}

function compareFields(a:Map<string,Field>,b:Map<string,Field>){
  const keys=[
    ...Array.from(b.keys()).filter(k=>a.has(k)&&a.get(k)!.text!==b.get(k)!.text),
    ...Array.from(b.keys()).filter(k=>!a.has(k)),...Array.from(a.keys()).filter(k=>!b.has(k)),
  ];
  return keys.map(key=>{
    const old=a.get(key),current=b.get(key);
    const left=Array.from(old?.text??""),right=Array.from(current?.text??"");
    let start=0,end=0;
    while(start<Math.min(left.length,right.length)&&left[start]===right[start])start++;
    while(end<Math.min(left.length,right.length)-start && left[left.length-end-1]===right[right.length-end-1])end++;
    return {key,label:(current??old)!.label,parts:[left,right].map((text,i)=>({
      missing:i?!current:!old,empty:text.length===0,
      prefix:text.slice(0,start).join(""),
      changed:text.slice(start,text.length-end).join(""),
      tail:text.slice(text.length-end).join("")
    }))};
  });
}
export function researchChanges(before:ResearchDocument,after:ResearchDocument) {
  return compareFields(comparableFields(before),comparableFields(after));
}
export function researchChange(before:ResearchDocument,after:ResearchDocument) {
  return researchChanges(before,after)[0]??null;
}
type ReadVersion={doc:DocumentDto;value:ResearchDocument};

function ResearchVersionComparison({doc,decode,history}:{
 doc:DocumentDto;decode:(d:DocumentDto)=>ResearchDocument|null;history:(version:number,expectedSha:string)=>void;
}){
 const [versions,setVersions]=useState<[string,string]>(()=>[doc.version>1?String(doc.version-1):"",String(doc.version)]);
 const [pair,setPair]=useState<[ReadVersion,ReadVersion]>();
 const [status,setStatus]=useState<"idle"|"reading"|"error"|"invalid">("idle");
 const seq=useRef(0);
 useEffect(()=>()=>{seq.current++;},[]);
 function edit(i:number,v:string){
   seq.current++;setPair(undefined);setStatus("idle");
   setVersions(([a,b])=>i===0?[v,b]:[a,v]);
 }
 async function compare(){
   const request=++seq.current;
   setPair(undefined);
   const [a,b]=versions.map(v=>/^[1-9]\d*$/.test(v.trim())?Number(v):NaN);
   if(a===b||[a,b].some(v=>!Number.isSafeInteger(v)||v>doc.version)){setStatus("invalid");return;}
   setStatus("reading");
   async function read(version:number):Promise<ReadVersion>{
     const current=version===doc.version;
     const result=await coreCommand<DocumentDto>(current?"document_get":"document_version",
       current?{document_id:doc.document_id}:{document_id:doc.document_id,version});
     if(result.document_id!==doc.document_id||result.version!==version||
       !/^[0-9a-f]{64}$/.test(result.content_sha256)||(current&&result.content_sha256!==doc.content_sha256))throw new Error("research version identity");
     const value=decode(result);
     if(!value)throw new Error("unsupported research");
     return {doc:result,value};
   }
   try{
     const result=await Promise.all([read(a),read(b)]);
     if(request===seq.current){setPair(result);setStatus("idle");}
   }catch{if(request===seq.current)setStatus("error");}
 }
 const diff=pair?compareFields(...pair.map(({doc:record,value})=>{
   const fields=comparableFields(value);
   fields.set("document-title",{label:"研究标题",text:record.title});
   return fields;
 }) as [Map<string,Field>,Map<string,Field>]):undefined;
 return <section aria-label="研究版本对照" className="orbit-compare">
   <h3>版本对照</h3>
   <p>只读比较同一研究的两个已存版本。差异不代表核对、采纳或回退。</p>
   {doc.version<2?<p>仅有一版研究记录。</p>:<>
     <form className="orbit-compare-controls" onSubmit={e=>{e.preventDefault();void compare();}}>
       <label>A 版<input inputMode="numeric" value={versions[0]} onChange={e=>edit(0,e.target.value)}/></label>
       <label>B 版<input inputMode="numeric" value={versions[1]} onChange={e=>edit(1,e.target.value)}/></label>
       <button type="submit" disabled={status==="reading"}>读取并比较版本</button>
     </form>
     {status==="reading"?<p role="status">正在读回 A / B 版本…</p>:null}
     {status==="invalid"?<p role="alert">请选择两个不同的已存版本（1–{doc.version}）。</p>:null}
     {status==="error"?<p role="alert">读取或版本身份核对失败，未显示差异。请核对当前保存版本后重试。</p>:null}
     {pair&&diff?<>
       <p role="status">{diff.length?`已读回两个固定版本 · ${diff.length} 项研究字段差异`:"已读回两个固定版本，研究字段无差异。"}</p>
       {diff.map(row=><section key={row.key} aria-label={row.label}>
         <h4>{row.label}</h4>
         <div className="orbit-pair orbit-diff">{row.parts.map((part,i)=><article key={i} aria-label={i?"B 版":"A 版"}>
           <p tabIndex={0}>{part.missing?"本版未记录":part.empty?"本版内容为空":<>{part.prefix}<mark>{part.changed}</mark>{part.tail}</>}</p>
         </article>)}</div>
       </section>)}
       <section className="orbit-version-identities" aria-label="对照版本记录">
         {pair.map(({doc:record},i)=><div key={i} className="orbit-version-identity">
           <div>
             <h4>{i?"B":"A"} · V{record.version} 研究记录</h4>
             <button type="button" className="study-link" aria-label={`查看 ${i?"B":"A"} 版记录`} onClick={()=>history(record.version,record.content_sha256)}>查看记录<ChevronRight size={14}/></button>
           </div>
           <details>
             <summary>内容指纹 · {record.content_sha256.slice(0,10)}</summary>
             <code tabIndex={0} aria-label={`${i?"B":"A"} 版完整内容指纹`}>{record.content_sha256}</code>
           </details>
         </div>)}
       </section>
     </>:null}
   </>}
 </section>;
}

/** The preview and the two comparison buttons must use exactly the same ordering and pins. */
export function comparisonCaption(value:ResearchDocument, ref:Original, original_name:string){
  const shown=distinct(value).slice(0,3);
  const index=shown.findIndex(m=>m.reference.source_id===ref.source_id && m.reference.sha256===ref.sha256);
  if(index<0)return original_name;
  return ["原件","A","B"][index]+" · "+sourceCaption(shown[index],{...ref,original_name});
}

export function OrbitResearch({doc,value,decode,open,opened,history,children}:{
  children?:ReactNode;
  doc:DocumentDto;value:ResearchDocument;
  decode:(d:DocumentDto)=>ResearchDocument|null;
  open:(material:Material)=>void;opened?:Original;history:(version:number,expectedSha:string)=>void;
}) {
  const [names,setNames]=useState(new Map<string,string>());
  const [seen,setSeen]=useState<string[]>([]);
  const [checked,setChecked]=useState<string[]>([]);
  const groups=distinct(value);
  const [claim,...sources]=groups.slice(0,3);
  const visit=useMaterialVisit();
  const {document_id,version}=doc;
  useEffect(()=>{
    let live=true;
    // Bind display names to the few originals in this saved version. Do not
    // enumerate the current library while inspecting a read-only record.
    for(const {reference:ref} of groups.slice(0,3)){
      void coreCommand<SourceDto>("source_get",{source_id:ref.source_id}).then(source=>{
        if(live&&source.source_id===ref.source_id&&source.sha256===ref.sha256)
          setNames(prior=>new Map(prior).set(key(ref),source.original_name));
      }).catch(()=>{ /* The pinned hash remains visible without a display name. */ });
    }
    return ()=>{live=false;};
  },[document_id,version,decode]);
  useEffect(()=>{
    if(!opened)return;
    const key=opened.source_id+":"+opened.sha256;
    if(!groups.slice(0,3).some(m=>m.reference.source_id===opened.source_id&&m.reference.sha256===opened.sha256))return;
    if(groups.length>1&&visit.status(opened)==="pending")visit.mark(opened,"comparing");
    setSeen(old=>old.includes(key)?old:[...old,key]);
  },[opened]);
  const key=(ref:Original)=>ref.source_id+":"+ref.sha256;
  const name=(ref:Original)=>names.get(key(ref))??"固定原件";
  const allChecked=!!claim&&sources.length===2 && [claim,...sources].every(m=>checked.includes(key(m.reference)));
  function status(ref:Original) {
    const id=key(ref);
    if(!seen.includes(id))return <small>已展示</small>;
    const done=checked.includes(id);
    return <label className="orbit-check">
      <input type="checkbox" checked={done} onChange={e=>{
        const yes=e.currentTarget.checked;
        visit.mark(ref,yes?"checked":"comparing");
        setChecked(old=>yes?[...old,id]:old.filter(k=>k!==id));
      }}/>
      {done?"人工已核对":"已打开原文 · 标记核对"}
    </label>;
  }
  return <section className="orbit-research" aria-label="固定原件与来源对照">
    {claim?<><div className="orbit-claim">
      <div><small>{claim.publicInfo?.lead?"固定来源":boundQuote(claim)?"原文引文":"原件说明"}</small>{status(claim.reference)}</div>
      <h3>{excerpt(claim)}</h3>
      <button onClick={()=>open(claim)}><Link2 size={16}/>{name(claim.reference)} · 固定原件 {claim.reference.sha256.slice(0,10)} · 打开原文</button>
    </div>
    <header><h3>对照来源</h3><small>{allChecked&&"本次已核对当前展示的 3 项 · "}来源独立性待人工确认</small></header>
    {groups.length>3&&<p>共 {groups.length} 组，当前展示前 3 组。其余请在「证据对比」中查看。</p>}
    <div className="orbit-pair">{sources.map((m,i)=>
      <article key={m.id}>
        <button onClick={()=>open(m)} aria-label={"打开来源 "+(i+1)+" 原文"}>
          <i><FileText size={16}/></i><span><b title={name(m.reference)}>{i===0?"A · ":"B · "}{m.publicInfo?.title||name(m.reference)}</b>
          <small>{m.publicInfo?.version && m.publicInfo.version+" · "}{m.publicInfo?"派生快照":"固定原件"} {m.reference.sha256.slice(0,10)}</small></span>打开原文<ChevronRight size={14}/>
        </button>
        {status(m.reference)}
        <p tabIndex={0}>{excerpt(m)}</p>
      </article>)}
      {sources.length<2&&<p>还需绑定不同的来源原件。</p>}
    </div>
    </>:null}
    <ResearchVersionComparison key={doc.document_id+":"+doc.version+":"+doc.content_sha256} doc={doc} decode={decode} history={history}/>
    {children}
  </section>;
}

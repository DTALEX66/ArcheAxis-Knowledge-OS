import { coreCommand } from "../api/core";
import { assertCoreDto, type AnchorDto, type AnchorResolutionDto, type OriginalDto, type PublicResearchHitDto, type PublicResearchReceiptDto, type PublicResearchScope, type PublicResearchSelectionDto } from "../api/generated/core-contract";
import type { DocumentRelation, DocumentRelations, ResearchEntry, ResearchCitation, ResearchDocument, ResearchMaterial } from "../api/generated/research-contract";

export const comparisonStances = { unclassified:"尚未判断", supports:"支持", opposes:"反对", conflict:"存在冲突", uncertain:"不确定" };
export type ComparisonStance = keyof typeof comparisonStances;
export type ComparisonChoice = { family:PublicResearchHitDto["family"]; id:string; stance:ComparisonStance };
export type EvidenceComparison = { id:string; query:string; stance:ComparisonStance; hit:PublicResearchHitDto; selection:PublicResearchSelectionDto; citation:ResearchCitation };
const same = (a:unknown,b:unknown):boolean => {
  if(Array.isArray(a))return Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>same(v,b[i]));
  if(a&&typeof a==="object")return !!b&&typeof b==="object"&&!Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&Object.entries(a).every(([k,v])=>same(v,(b as Record<string,unknown>)[k]));
  return a===b;
};

function mergePublicMaterials(current: ResearchMaterial[], incoming: readonly ResearchMaterial[]): ResearchMaterial[] {
  let materials=current;
  for (const item of incoming) {
    const occupied=materials.find(row=>row.id===item.id);
    if (occupied&&!same(occupied.reference,item.reference)) throw Error("public material identity collision");
    const citation=item.citation;
    const matches=(row:ResearchMaterial)=>same(row.reference,item.reference);
    // Two verified locators for the same range do not need duplicate cards.
    if (materials.some(row=>matches(row)&&(!citation||(row.citation&&same({...row.citation,anchor_id:citation.anchor_id},citation))))) continue;
    const uncited=citation ? materials.findIndex(row=>matches(row)&&!row.citation) : -1;
    if (uncited>=0) {
      materials=materials.map((row,index)=>index===uncited?{...row,citation}:row);
    } else {
      if (occupied) throw Error("public material citation collision");
      materials=[...materials,item];
    }
  }
  return materials;
}

export function appendPublicResearchSelection(research:ResearchDocument,selection:PublicResearchSelectionDto,identity:string):ResearchDocument {
  const content=selection.representation==="metadata"?"仅元数据；未取得摘要或全文":`${selection.representation}${selection.truncated?"；已截断":""}`;
  const request=`请求 ${selection.request_id} / ${selection.family} / ${selection.hit_id}`;
  const materials=mergePublicMaterials(research.materials,[{
    id:`public_snapshot_${identity}`,reference:structuredClone(selection.reference),
    note:`公开资料派生快照（未核验，未知识采用）\n${selection.title}\n${content}\n${selection.note}\n${request}\n对应原始 API：${selection.raw_reference.source_id} / ${selection.raw_reference.sha256}`,
  },{
    id:`public_raw_${identity}`,reference:structuredClone(selection.raw_reference),
    note:`原始 API 响应字节已保全（未核验；不是文章全文）\n${request}\n对应派生快照：${selection.reference.source_id} / ${selection.reference.sha256}`,
  }]);
  return materials===research.materials?research:{...research,materials};
}

export async function evidenceHash(bytes:Uint8Array):Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes.slice().buffer)),b=>b.toString(16).padStart(2,"0")).join("");
}

// Selection is by the exact frozen hit identity, never by URL grouping or a title.
// guard rechecks the view generation and actor workspace before every Core call.
export async function captureEvidenceComparisons(receipt:PublicResearchReceiptDto, choices:readonly ComparisonChoice[], actor:PublicResearchScope, guard:()=>Promise<void>):Promise<EvidenceComparison[]> {
  if(!["complete","partial"].includes(receipt.state)||!choices.length||choices.length>18)throw Error("comparison selection bounds");
  const seen=new Set<string>(),result:EvidenceComparison[]=[];
  for(const choice of choices){
    const key=JSON.stringify([choice.family,choice.id]);
    if(seen.has(key)||!Object.hasOwn(comparisonStances,choice.stance))throw Error("comparison selection identity");
    seen.add(key);
    const matches=receipt.channels?.flatMap(channel=>channel.family===choice.family?channel.hits.filter(hit=>hit.id===choice.id).map(hit=>({channel,hit})):[])??[];
    if(matches.length!==1||!matches[0].channel.raw_source||matches[0].hit.family!==choice.family||matches[0].hit.provider!==matches[0].channel.provider)throw Error("comparison hit missing");
    const {hit,channel}=matches[0],raw=channel.raw_source!;
    await guard();
    // The caller supplies fresh actor scope; it can differ from the historical receipt epoch.
    const selected=await coreCommand<PublicResearchSelectionDto>("public_research_materialize",{body:{...actor,request_id:receipt.request_id,family:hit.family,hit_id:hit.id}});
    const selection=assertCoreDto<PublicResearchSelectionDto>("PublicResearchSelectionDto",selected);
    if(selection.request_id!==receipt.request_id||selection.family!==hit.family||selection.hit_id!==hit.id||selection.title!==hit.title||selection.representation!==hit.representation||selection.truncated!==hit.truncated||!same(selection.raw_reference,raw))throw Error("comparison materialization mismatch");
    await guard();
    const original=await coreCommand<OriginalDto>("source_original",{source_id:selection.reference.source_id});
    if(original.source_id!==selection.reference.source_id||original.sha256!==selection.reference.sha256||!original.media_type.startsWith("text/"))throw Error("comparison source mismatch");
    const bytes=Uint8Array.from(atob(original.content_base64),c=>c.charCodeAt(0));
    // Always verify the complete retained snapshot, including provenance metadata.
    if(!bytes.length||await evidenceHash(bytes)!==selection.reference.sha256)throw Error("comparison snapshot bounds or hash");
    const snapshot=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(bytes);
    let quote=snapshot,start=0,end=bytes.length;
    if(bytes.length>16384){
      // Core materialize's exact v1 envelope determines the content offset. Never
      // search for a repeated excerpt/delimiter or cut the returned text to fit.
      const header=`AAOS 派生内容快照（不是上游原始字节；未作专业核验）\n来源：${hit.family} / ${hit.provider}\n标题：${hit.title}\n地址：${hit.url}\n取得时间：${hit.retrieved_at}\n原API来源：${raw.source_id}\n原API内容指纹：${raw.sha256}\n表示：${hit.representation}\n内容范围：${hit.content}\n许可：${hit.license??"未知"}\n截断：${hit.truncated}\n定位说明：${hit.locator??"未提供"}\n\n内容：\n`;
      const content=new TextEncoder().encode(hit.excerpt);
      if(!content.length||content.length>16384||snapshot!==header+hit.excerpt)throw Error("comparison snapshot content range");
      start=new TextEncoder().encode(header).length;end=start+content.length;quote=hit.excerpt;
    }
    const checksum=await evidenceHash(bytes.slice(start,end));
    await guard();
    const anchor=await coreCommand<AnchorDto>("anchor_create",{source_id:original.source_id,body:{revision:original.sha256,position:JSON.stringify({type:"text",start,end}),checksum}});
    const position=JSON.parse(anchor.position);
    if(!anchor.anchor_id||anchor.source_id!==original.source_id||anchor.source_revision!==original.sha256||anchor.location_status!=="located"||position.type!=="text"||position.start!==start||position.end!==end||position.checksum!==checksum||position.location_status!=="located")throw Error("comparison anchor mismatch");
    await guard();
    const resolved=await coreCommand<AnchorResolutionDto>("anchor_resolve",{source_id:original.source_id,anchor_id:anchor.anchor_id});
    if(resolved.status!=="CURRENT"||resolved.source_id!==original.source_id||resolved.anchor_id!==anchor.anchor_id||resolved.source_revision!==original.sha256||resolved.current_source_revision!==original.sha256||resolved.scope!=="locator_provenance_only"||resolved.position!==anchor.position)throw Error("comparison anchor unresolved");
    const citation:ResearchCitation={schema:"archeaxis.research-citation/v1",anchor_id:anchor.anchor_id,source_sha256:original.sha256,anchor_position_sha256:await evidenceHash(new TextEncoder().encode(anchor.position)),quote,quote_sha256:checksum,read_snapshot_sha256:original.sha256};
    const id=await evidenceHash(new TextEncoder().encode(JSON.stringify([receipt.request_id,hit.family,hit.id,selection.reference,citation.quote_sha256])));
    result.push({id,query:receipt.query,stance:choice.stance,hit:structuredClone(hit),selection:structuredClone(selection),citation});
  }
  await guard();
  return result;
}

function comparisonRelation(id:string, stance:ComparisonStance, target:DocumentRelation["target"]):DocumentRelation {
  return {id:`cmp_relation_${stance}_${id}`,kind:stance==="supports"?"supports":stance==="opposes"?"contradicts":"related",
    label:`作者判断：${comparisonStances[stance]}；未核验；独立性UNKNOWN；对照ID：${id}`,target};
}

/** Read-only projection of generated, unresolved comparisons. Leave independent notes and ambiguous rows alone. */
export function storedComparisonPreviews(research:ResearchDocument, relations:unknown) {
  const result=new Map<string,{title:string;judgment:string;scope:string;relation:DocumentRelation}>();
  let graph:DocumentRelations;
  try { graph=assertCoreDto<DocumentRelations>("DocumentRelationsDto",relations); } catch { return result; }
  for (const entry of research.unresolved) {
    const id=/^cmp_judgment_([a-z]+)_([a-f0-9]{64})$/.exec(entry.id);
    const [snapshot,raw]=entry.references;
    if(!id || !Object.hasOwn(comparisonStances,id[1]) || entry.references.length!==2
      || snapshot.kind!=="source" || raw.kind!=="source" || snapshot.source_id===raw.source_id) continue;
    const stance=id[1] as ComparisonStance, judgment=comparisonStances[stance];
    const relation=comparisonRelation(id[2],stance,snapshot);
    const rows=graph.relations.filter(row=>row.id===relation.id);
    if(rows.length!==1 || !same(rows[0],relation))continue;
    // A previous selection may have provided the same fixed source under a different material id.
    if(!research.materials.some(m=>same(m.reference,snapshot) && m.citation?.source_sha256===snapshot.sha256
      && m.citation.read_snapshot_sha256===snapshot.sha256
      && m.note.split("\n").some(line=>line==="对应原始API："+raw.source_id+" / "+raw.sha256 || line==="对应原始 API："+raw.source_id+" / "+raw.sha256))
      || !research.materials.some(m=>same(m.reference,raw)&&m.note.startsWith("原始 API 响应字节已保全（未核验；不是文章全文）\n")))continue;
    const lines=entry.text.split("\n");
    if(lines.length!==9 || lines[0]!=="作者判断："+judgment+"（未核验，未知识采用）" || !lines[1].startsWith("主题：")
      || lines[2]!=="来源独立性：UNKNOWN；相同地址分组不是独立证据判定。" || !lines[4].startsWith("标题：")
      || !lines[5].startsWith("地址：") || !lines[6].startsWith("取得时间：") || !lines[7].startsWith("许可：")
      || lines[8]!=="定位仅指完整Core派生快照；不是原API字节偏移或原站定位。") continue;
    const range=/^内容范围：(metadata|excerpt|full_text) \/ (wikitext|html_text|abstract|metadata)(；上游返回已截断)?$/.exec(lines[3]);
    if(!range)continue;
    const scope=range[1]==="metadata"||range[2]==="metadata"?"仅元数据":range[2]==="abstract"?"摘要":range[1]==="excerpt"?"摘录":"正文";
    const title=lines[4].slice(3).trim();
    result.set(entry.id,{title:title && title.length<=128 && !/[a-f0-9]{48,}|https?:\/\/|[\u202A-\u202E\u2066-\u2069]/i.test(title)?title:"公开资料",
      judgment,scope:scope+(range[3]?"（已截断）":""),relation:rows[0]});
  }
  return result;
}

// Deleting an authored judgment withdraws its generated graph assertion only.
// Never infer ownership from a shared source, a label, or a prefix alone.
export function withoutComparisonRelation(relations:unknown, entry:ResearchEntry):unknown {
  const match=/^cmp_judgment_([a-z]+)_([a-f0-9]{64})$/.exec(entry.id);
  const target=entry.references[0];
  if(!match||!Object.hasOwn(comparisonStances,match[1])||target?.kind!=="source"||!relations)return relations;
  let graph:DocumentRelations;
  try{graph=assertCoreDto<DocumentRelations>("DocumentRelationsDto",relations);}catch{return relations;}
  const expected=comparisonRelation(match[2],match[1] as ComparisonStance,target);
  const matches=graph.relations.filter(row=>row.id===expected.id);
  if(matches.length!==1||!same(matches[0],expected))return relations;
  return {...graph,relations:graph.relations.filter(row=>row.id!==expected.id)};
}

// Existing Research/Relations DTOs retain authored judgments and both CAS references.
// Pure merge: a failure leaves the caller's entire draft/envelope unchanged.
export function appendEvidenceComparisons(research:ResearchDocument, relations:unknown, bindings:readonly EvidenceComparison[]):{research:ResearchDocument;relations:DocumentRelations} {
  const next=structuredClone(research);
  const graph=relations===undefined?{schema:"archeaxis.relations/v1" as const,relations:[]}:structuredClone(assertCoreDto<DocumentRelations>("DocumentRelationsDto",relations));
  function append<T extends {id:string}>(rows:T[],item:T){const prior=rows.find(v=>v.id===item.id);if(prior){if(!same(prior,item))throw Error("comparison identity collision");}else rows.push(item);}
  for(const binding of bindings){
    const {id,query,stance,selection,citation,hit}=binding,ref=structuredClone(selection.reference),raw=structuredClone(selection.raw_reference);
    const judgment=`作者判断：${comparisonStances[stance]}（未核验，未知识采用）\n主题：${query}\n来源独立性：UNKNOWN；相同地址分组不是独立证据判定。\n内容范围：${hit.content} / ${selection.representation}${selection.truncated?"；上游返回已截断":""}\n标题：${hit.title}\n地址：${hit.url}\n取得时间：${hit.retrieved_at}\n许可：${hit.license??"未知"}\n定位仅指完整Core派生快照；不是原API字节偏移或原站定位。`;
    next.materials=mergePublicMaterials(next.materials,[
      {id:`cmp_material_${id}`,reference:ref,citation:structuredClone(citation),note:`公开资料派生快照（未核验，未知识采用）\n${selection.title}\n请求 ${selection.request_id} / ${selection.family} / ${selection.hit_id}\n对应原始API：${raw.source_id} / ${raw.sha256}\n定位仅指派生快照。`},
      {id:`cmp_raw_${id}`,reference:raw,note:`原始 API 响应字节已保全（未核验；不是文章全文）\n请求 ${selection.request_id} / ${selection.family} / ${selection.hit_id}\n对应派生快照：${ref.source_id} / ${ref.sha256}`},
    ]);
    // One entry per hit, not per URL. Conflicts/uncertainty remain explicitly unresolved.
    append(next.unresolved,{id:`cmp_judgment_${stance}_${id}`,text:judgment,references:[ref,raw]});
    // The complete query stays in the referenced authored entry. A stable ID
    // links this compact graph label to that entry without cutting the query.
    append(graph.relations,comparisonRelation(id,stance,ref));
  }
  // Core's relation label limit is UTF-8 bytes (not the generic DTO's string
  // length). Validate the entire merged envelope before the caller mutates it.
  assertCoreDto<DocumentRelations>("DocumentRelationsDto",graph);
  const ids=new Set<string>(),token=(v:unknown,max=256):v is string=>typeof v==="string"&&v!=="."&&v!==".."&&v.length>0&&v.length<=max&&/^[A-Za-z0-9_.-]+$/.test(v);
  if(graph.relations.length>256)throw Error("comparison relation budget");
  for(const relation of graph.relations){
    if(Object.keys(relation).some(k=>!["id","kind","label","target"].includes(k))||!token(relation.id,128)||!/^[A-Za-z0-9_-]+$/.test(relation.id)||ids.has(relation.id)||new TextEncoder().encode(relation.label).length>1024)throw Error("comparison relation shape or byte budget");
    ids.add(relation.id);
    const ref=relation.target,allowed=ref.kind==="source"?["kind","source_id","sha256"]:ref.kind==="document"?["kind","document_id","version","block_id"]:["kind","knowledge_id"];
    if(Object.keys(ref).some(k=>!allowed.includes(k)))throw Error("comparison reference shape");
    if(ref.kind==="source"?(!token(ref.source_id)||!/^[a-f0-9]{64}$/.test(ref.sha256)):ref.kind==="document"?(!token(ref.document_id)||!Number.isSafeInteger(ref.version)||ref.version<1||!(ref.block_id==null||token(ref.block_id))):!token(ref.knowledge_id))throw Error("comparison reference identity");
  }
  return {research:next,relations:graph};
}

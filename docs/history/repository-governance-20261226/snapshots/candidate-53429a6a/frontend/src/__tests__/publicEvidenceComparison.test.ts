import { beforeEach, expect, it, vi } from "vitest";
import { appendEvidenceComparisons, appendPublicResearchSelection, captureEvidenceComparisons, evidenceHash } from "../presentation/publicEvidenceComparison";
import type { PublicResearchReceiptDto, PublicResearchSelectionDto } from "../api/generated/core-contract";
import type { ResearchDocument } from "../api/generated/research-contract";

const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const actor={workspace_id:"0123456789abcdef0123456789abcdef",restore_epoch:"initial"};
const raw={kind:"source" as const,source_id:"raw_public",sha256:"a".repeat(64)};
const hit={id:"https://openalex.org/W123",family:"research" as const,provider:"openalex" as const,title:"Public metadata",url:"https://openalex.org/W123",retrieved_at:"2026-10-21T00:00:00Z",content:"metadata" as const,excerpt:"",locator:null,license:null,free_access:"unknown" as const,upstream_revision:null,representation:"metadata" as const,truncated:false};
const receipt:PublicResearchReceiptDto={schema:"archeaxis.public-research-receipt/v1",...actor,request_id:"saved_public",query:"public",families:["research"],limit:1,state:"complete",channels:[{family:"research",provider:"openalex",status:"complete",retrieved_at:hit.retrieved_at,request_url:"https://api.openalex.org/works?search=public",retry_after_seconds:null,error_code:null,hits:[hit],raw_source:raw,raw_representation:"http_entity_body_bytes"}],reason_code:null,provider_stop_state:"unknown",knowledge_admission:"not_executed"};
const choice={family:"research" as const,id:hit.id,stance:"supports" as const};
const empty=():ResearchDocument=>({schema:"archeaxis.research/v1",question:"Human question",materials:[],hypotheses:[],methods:[],experiments:[],counterevidence:[],conclusions:[],unresolved:[]});
// Frozen materialize v1 wire text, including the content separator. The offset
// must follow this exact envelope even when metadata repeats content fragments.
const snapshotHeader=(row:typeof hit)=>`AAOS 派生内容快照（不是上游原始字节；未作专业核验）\n来源：${row.family} / ${row.provider}\n标题：${row.title}\n地址：${row.url}\n取得时间：${row.retrieved_at}\n原API来源：raw_public\n原API内容指纹：${raw.sha256}\n表示：${row.representation}\n内容范围：${row.content}\n许可：${row.license??"未知"}\n截断：${row.truncated}\n定位说明：${row.locator??"未提供"}\n\n内容：\n`;
let text:string,bytes:Uint8Array,sha:string,selection:any,position:string;
beforeEach(async()=>{
 text="AAOS synthetic derived metadata\r\n原文😀";bytes=new TextEncoder().encode(text);sha=await evidenceHash(bytes);
 selection={schema:"archeaxis.public-research-selection/v1",request_id:receipt.request_id,family:"research",hit_id:hit.id,reference:{kind:"source",source_id:"derived_public",sha256:sha},raw_reference:raw,title:hit.title,representation:"metadata",truncated:false,note:"Synthetic metadata",knowledge_admission:"not_executed"};
 position=JSON.stringify({type:"text",start:0,end:bytes.length,checksum:sha,location_status:"located"});
 bridge.call.mockReset();bridge.call.mockImplementation(async(op:string,p:any)=>{
  if(op==="public_research_materialize"){expect(p.body).toEqual({...actor,request_id:receipt.request_id,family:"research",hit_id:hit.id});return selection;}
  if(op==="source_original")return {source_id:"derived_public",sha256:sha,name:"snapshot.txt",media_type:"text/plain",content_base64:btoa(String.fromCharCode(...bytes))};
  if(op==="anchor_create"){expect(p.body).toEqual({revision:sha,position:JSON.stringify({type:"text",start:0,end:bytes.length}),checksum:sha});return {anchor_id:"fixed_anchor",source_id:"derived_public",source_revision:sha,location_status:"located",position};}
  if(op==="anchor_resolve")return {anchor_id:"fixed_anchor",source_id:"derived_public",source_revision:sha,current_source_revision:sha,status:"CURRENT",scope:"locator_provenance_only",position};
  throw Error(op);
 });
});
it("pins complete CRLF/Unicode snapshot bytes and retains both sources as authored, unresolved evidence",async()=>{
 const guard=vi.fn(async()=>{}),bindings=await captureEvidenceComparisons(receipt,[choice],actor,guard);
 expect(guard).toHaveBeenCalledTimes(5);expect(bindings[0].citation).toMatchObject({quote:text,quote_sha256:sha,source_sha256:sha,read_snapshot_sha256:sha,anchor_position_sha256:await evidenceHash(new TextEncoder().encode(position))});
 const old=empty(),next=appendEvidenceComparisons(old,undefined,bindings);expect(old).toEqual(empty());
 expect(next.research.materials.map(m=>m.reference)).toEqual([selection.reference,raw]);
 expect(next.research.unresolved[0].references).toEqual([selection.reference,raw]);
 expect(next.research.unresolved[0].text).toContain("来源独立性：UNKNOWN");expect(next.research.unresolved[0].text).toContain("metadata");
 expect(next.relations.relations[0]).toMatchObject({kind:"supports",target:selection.reference});
 expect(appendEvidenceComparisons(next.research,next.relations,bindings)).toEqual(next);
 expect(bridge.call.mock.calls.map(c=>c[0])).toEqual(["public_research_materialize","source_original","anchor_create","anchor_resolve"]);
});

it.each(["add", "compare"] as const)("reuses both fixed references when %s is first, preserving the first rows and the author's notes", async (firstOperation) => {
  const [binding] = await captureEvidenceComparisons(receipt, [choice], actor, async () => {});
  const graph = { schema: "archeaxis.relations/v1" as const, relations: [{ id: "manual", kind: "related" as const, label: "Human relation", target: raw }] };
  const first = firstOperation === "add"
    ? { research: appendPublicResearchSelection(empty(), binding.selection, "first"), relations: graph }
    : appendEvidenceComparisons(empty(), graph, [binding]);
  first.research.materials[0].note = "My snapshot annotation";
  first.research.materials[1].note = "My raw response annotation";
  first.research.materials.reverse();
  const before = structuredClone(first);

  const result = firstOperation === "add"
    ? appendEvidenceComparisons(first.research, first.relations, [binding])
    : { research: appendPublicResearchSelection(first.research, binding.selection, "other"), relations: first.relations };

  expect(first).toEqual(before);
  expect(result.research.materials).toEqual([
    before.research.materials[0],
    { ...before.research.materials[1], citation: binding.citation },
  ]);
  expect(result.research.unresolved).toEqual([expect.objectContaining({
    references: [binding.selection.reference, raw], text: expect.stringContaining("作者判断：支持"),
  })]);
  expect(result.relations.relations).toEqual([
    graph.relations[0], expect.objectContaining({ kind: "supports", target: binding.selection.reference }),
  ]);
  expect(appendPublicResearchSelection(result.research, binding.selection, "another")).toBe(result.research);
  expect(appendEvidenceComparisons(result.research, result.relations, [binding])).toEqual(result);
});

it("reuses a raw response across separate hits while retaining distinct snapshots, source revisions and authored citation ranges", async () => {
  const [first] = await captureEvidenceComparisons(receipt, [choice], actor, async () => {});
  const another: PublicResearchSelectionDto = {
    ...first.selection,
    hit_id: "https://openalex.org/W456",
    reference: { ...first.selection.reference, source_id: "another_public" },
  };
  const revised: PublicResearchSelectionDto = {
    ...first.selection, reference: { ...first.selection.reference, sha256: "b".repeat(64) },
  };
  const secondRange = {
    ...first, id: "second_range", stance: "opposes" as const,
    citation: { ...first.citation, anchor_id: "second_anchor", anchor_position_sha256: "e".repeat(64), quote: "原文😀", quote_sha256: await evidenceHash(new TextEncoder().encode("原文😀")) },
  };
  const anotherHit = { ...first, id: "another_hit", hit: { ...first.hit, id: another.hit_id }, selection: another };
  let research = appendPublicResearchSelection(empty(), first.selection, "first");
  research = appendPublicResearchSelection(research, another, "another");
  research = appendPublicResearchSelection(research, revised, "revised");

  const result = appendEvidenceComparisons(research, undefined, [first, anotherHit, secondRange]);
  expect(result.research.materials.map(row => [row.reference, row.citation])).toEqual([
    [first.selection.reference, first.citation], [raw, undefined], [another.reference, first.citation],
    [revised.reference, undefined], [first.selection.reference, secondRange.citation],
  ]);
  expect(result.research.unresolved.map(row => row.references)).toEqual([
    [first.selection.reference, raw], [another.reference, raw], [first.selection.reference, raw],
  ]);
  expect(result.relations.relations.map(row => [row.kind, row.target])).toEqual([
    ["supports", first.selection.reference], ["supports", another.reference], ["contradicts", first.selection.reference],
  ]);
});

it("binds a fallback hit to its exact Crossref raw response while retaining the failed OpenAlex source",async()=>{
 const fallback=structuredClone(receipt),channel=fallback.channels![0];
 const fallbackRaw={...raw,source_id:"raw_crossref",sha256:"c".repeat(64)};
 const fallbackHit={...hit,id:"https://doi.org/10.1234/synthetic",url:"https://doi.org/10.1234/synthetic",provider:"crossref" as const};
 fallback.state="partial";fallback.channels=[{...channel,status:"limited",error_code:"rate_limited",hits:[]},{...channel,provider:"crossref",request_url:"https://api.crossref.org/works?query.bibliographic=public&rows=3",hits:[fallbackHit],raw_source:fallbackRaw}];
 selection={...selection,hit_id:fallbackHit.id,raw_reference:fallbackRaw};
 const previous=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation((op:string,p:any)=>{
  if(op==="public_research_materialize"){expect(p.body).toEqual({...actor,request_id:fallback.request_id,family:"research",hit_id:fallbackHit.id});return Promise.resolve(selection);}
  return previous(op,p);
 });
 const bindings=await captureEvidenceComparisons(fallback,[{...choice,id:fallbackHit.id}],actor,async()=>{});
 expect(bindings[0].hit.provider).toBe("crossref");expect(bindings[0].selection.raw_reference).toEqual(fallbackRaw);
 const next=appendEvidenceComparisons(empty(),undefined,bindings);
 expect(next.research.materials.map(row=>row.reference)).toEqual([selection.reference,fallbackRaw]);
 expect(fallback.channels[0]).toMatchObject({provider:"openalex",status:"limited",hits:[]});
});

it("rejects ambiguous or provider-forged hit ownership before materialization",async()=>{
 const duplicated=structuredClone(receipt);duplicated.channels!.push(structuredClone(duplicated.channels![0]));
 await expect(captureEvidenceComparisons(duplicated,[choice],actor,async()=>{})).rejects.toThrow("comparison hit missing");
 const forged=structuredClone(receipt);forged.channels![0].provider="crossref";
 await expect(captureEvidenceComparisons(forged,[choice],actor,async()=>{})).rejects.toThrow("comparison hit missing");
 expect(bridge.call).not.toHaveBeenCalled();
});
it.each(["opposes","conflict","uncertain","unclassified"] as const)("preserves %s as an authored judgment without inventing factual consensus",async stance=>{
 const bindings=await captureEvidenceComparisons(receipt,[{...choice,stance}],actor,async()=>{});
 const next=appendEvidenceComparisons(empty(),undefined,bindings);
 expect(next.relations.relations[0].kind).toBe(stance==="opposes"?"contradicts":"related");
 expect(next.research.unresolved[0].text).toContain("未核验，未知识采用");expect(next.research.conclusions).toEqual([]);
});
it.each(["raw_reference","hit_id","title"])("rejects mismatched materialized %s before reading source bytes",async field=>{
 selection={...selection,[field]:field==="raw_reference"?{...raw,sha256:"f".repeat(64)}:"changed"};
 await expect(captureEvidenceComparisons(receipt,[choice],actor,async()=>{})).rejects.toThrow();
 expect(bridge.call).toHaveBeenCalledTimes(1);
});
it("rejects wrong CAS bytes before creating a locator",async()=>{
 bytes=new TextEncoder().encode("wrong bytes");await expect(captureEvidenceComparisons(receipt,[choice],actor,async()=>{})).rejects.toThrow();
 expect(bridge.call.mock.calls.some(c=>c[0]==="anchor_create")).toBe(false);
});
it("refuses oversize snapshots without silently cutting their contents",async()=>{
 bytes=new Uint8Array(16385).fill(65);sha=await evidenceHash(bytes);selection.reference.sha256=sha;
 await expect(captureEvidenceComparisons(receipt,[choice],actor,async()=>{})).rejects.toThrow();
 expect(bridge.call.mock.calls.some(c=>c[0]==="anchor_create")).toBe(false);
});

it("locates the complete returned excerpt when the provenance header pushes its snapshot over the quote limit",async()=>{
  const excerpt="汉".repeat(5460)+"😀";
  const excerptBytes=new TextEncoder().encode(excerpt);
  expect(excerptBytes.length).toBe(16384);
  const longReceipt=structuredClone(receipt),longHit=longReceipt.channels![0].hits[0];
  Object.assign(longHit,{excerpt,title:"汉".repeat(30),content:"excerpt",representation:"abstract",locator:"#/abstract_inverted_index"});
  const prefix=snapshotHeader(longHit as typeof hit);
  text=prefix+excerpt;bytes=new TextEncoder().encode(text);sha=await evidenceHash(bytes);
  selection={...selection,title:longHit.title,representation:"abstract",reference:{...selection.reference,sha256:sha}};
  const start=new TextEncoder().encode(prefix).length,end=bytes.length,checksum=await evidenceHash(excerptBytes);
  position=JSON.stringify({type:"text",start,end,checksum,location_status:"located"});
  const previous=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation((op:string,p:any)=>{
    if(op==="anchor_create"){
      expect(p.body).toEqual({revision:sha,position:JSON.stringify({type:"text",start,end}),checksum});
      return Promise.resolve({anchor_id:"fixed_anchor",source_id:"derived_public",source_revision:sha,location_status:"located",position});
    }
    return previous(op,p);
  });
  const [binding]=await captureEvidenceComparisons(longReceipt,[choice],actor,async()=>{});
  expect(binding.citation).toMatchObject({quote:excerpt,quote_sha256:checksum,source_sha256:sha,read_snapshot_sha256:sha});
  expect(binding.citation.quote_sha256).not.toBe(sha);
  expect(binding.selection.reference.sha256).toBe(sha);
  expect(new TextDecoder().decode(bytes.slice(start,end))).toBe(excerpt);
  expect(appendEvidenceComparisons(empty(),undefined,[binding]).research.materials[0].citation?.quote).toBe(excerpt);
});

it.each(["wrong-content","missing-delimiter","oversize-excerpt","repeated-body","changed-header"])("refuses a large snapshot with %s instead of guessing a quote range",async variant=>{
  const longReceipt=structuredClone(receipt),longHit=longReceipt.channels![0].hits[0];
  longHit.excerpt=variant==="oversize-excerpt"?"A".repeat(16385):"A".repeat(16384);
  Object.assign(longHit,{content:"excerpt",representation:"abstract"});
  const prefix=snapshotHeader(longHit as typeof hit);
  text=(variant==="missing-delimiter"?prefix.replace("\n\n内容：\n","\n"):variant==="changed-header"?prefix.replace("原API来源：raw_public","原API来源：other_raw"):prefix)+longHit.excerpt+(variant==="wrong-content"?"changed":variant==="repeated-body"?longHit.excerpt:"");
  bytes=new TextEncoder().encode(text);sha=await evidenceHash(bytes);selection={...selection,representation:"abstract",reference:{...selection.reference,sha256:sha}};
  await expect(captureEvidenceComparisons(longReceipt,[choice],actor,async()=>{})).rejects.toThrow();
  expect(bridge.call.mock.calls.some(c=>c[0]==="anchor_create")).toBe(false);
});
it("requires the resolved locator's exact position rather than accepting CURRENT alone",async()=>{
 const original=bridge.call.getMockImplementation()!;bridge.call.mockImplementation((op:string,p:any)=>op==="anchor_resolve"?{anchor_id:"fixed_anchor",source_id:"derived_public",source_revision:sha,current_source_revision:sha,status:"CURRENT",scope:"locator_provenance_only",position:"{}"}:original(op,p));
 await expect(captureEvidenceComparisons(receipt,[choice],actor,async()=>{})).rejects.toThrow();
});
it("never returns a partial draft when a view/scope guard fails after a Core write",async()=>{
 let checks=0;await expect(captureEvidenceComparisons(receipt,[choice],actor,async()=>{if(++checks===4)throw Error("scope changed");})).rejects.toThrow("scope changed");
 expect(bridge.call.mock.calls.map(c=>c[0])).toEqual(["public_research_materialize","source_original","anchor_create"]);
});
it("preserves manual relations and rejects a changed generated identity instead of overwriting it",async()=>{
 const bindings=await captureEvidenceComparisons(receipt,[choice],actor,async()=>{});
 const graph={schema:"archeaxis.relations/v1" as const,relations:[{id:"manual",kind:"related" as const,label:"Human relation",target:raw}]};
 const next=appendEvidenceComparisons(empty(),graph,bindings);expect(next.relations.relations[0]).toEqual(graph.relations[0]);
 next.research.unresolved[0].text="Human correction";
 expect(()=>appendEvidenceComparisons(next.research,next.relations,bindings)).toThrow("identity collision");expect(next.research.unresolved[0].text).toBe("Human correction");
 expect(()=>appendEvidenceComparisons(empty(),{schema:"future/v9",relations:[]},bindings)).toThrow();
});


it("keeps a long public query lossless while every canonical relation label fits the Core UTF-8 bound",async()=>{
 const longQuery="界".repeat(400),bindings=await captureEvidenceComparisons({...receipt,query:longQuery},[choice],actor,async()=>{});
 const next=appendEvidenceComparisons(empty(),undefined,bindings);
 expect(next.research.unresolved[0].text).toContain(longQuery);
 expect(new TextEncoder().encode(next.relations.relations[0].label).length).toBeLessThanOrEqual(1024);
});

it.each(["label","duplicate_id","invalid_id","reference","count","extra_field"])("rejects an invalid existing %s before any partial draft/envelope merge",async field=>{
 const bindings=await captureEvidenceComparisons(receipt,[choice],actor,async()=>{}),research=empty();
 research.unresolved.push({id:"manual_entry",text:"Human annotation",references:[]});
 const manual={id:"manual",kind:"related",label:"Human relation",target:raw};
 const graph:any={schema:"archeaxis.relations/v1",relations:[manual]};
 if(field==="label")graph.relations[0].label="界".repeat(400);
 if(field==="duplicate_id")graph.relations.push(structuredClone(manual));
 if(field==="invalid_id")graph.relations[0].id="not valid";
 if(field==="reference")graph.relations[0].target={kind:"document",document_id:".",version:0,block_id:null};
 if(field==="count")graph.relations=Array.from({length:256},(_,i)=>({...manual,id:`manual_${i}`}));
 if(field==="extra_field")graph.relations[0].unknown="preserve, do not normalize";
 const before=structuredClone({research,graph});
 expect(()=>appendEvidenceComparisons(research,graph,bindings)).toThrow();
 expect({research,graph}).toEqual(before);
});

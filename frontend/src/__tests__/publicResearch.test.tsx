import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { usePublicResearch } from "../presentation/publicResearch";
import type { PublicResearchReceiptDto, PublicResearchRequest } from "../api/generated/core-contract";
import { assertUiWorkingState, type UiWorkingStateRead } from "../api/generated/ui-working-state-contract";
import {issuedGrant,receiptFields} from "./researchGrantFixture";
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const scope={workspace_id:"0123456789abcdef0123456789abcdef",restore_epoch:"initial"};
const restored="1".repeat(32),olderEpoch="2".repeat(32),changedScope="3".repeat(32);
const ui:UiWorkingStateRead={schema:"archeaxis.ui-working-state/v1",...scope,state_revision:0,state:{drafts:{},opened_documents:[],active_document:null,page_id:null},draft_digests:{},recovery_candidates:null,recovery_requires_confirmation:false,pending_document_id:null};
function receipt(request:PublicResearchRequest):PublicResearchReceiptDto{return {schema:"archeaxis.public-research-receipt/v1",...receiptFields(request) as PublicResearchRequest,state:"complete",channels:[{family:"research",provider:"openalex",status:"complete",retrieved_at:"2026-10-21T00:00:00Z",request_url:"https://api.openalex.org/works?search=public&per-page=1",retry_after_seconds:null,error_code:null,hits:[{id:"https://openalex.org/W123",family:"research",provider:"openalex",title:"Public result",url:"https://openalex.org/W123",retrieved_at:"2026-10-21T00:00:00Z",content:"metadata",excerpt:"",locator:null,license:null,free_access:"unknown",upstream_revision:null,representation:"metadata",truncated:false}],raw_source:{kind:"source",source_id:"raw_public",sha256:"a".repeat(64)},raw_representation:"http_entity_body_bytes"}],reason_code:null,provider_stop_state:"unknown",knowledge_admission:"not_executed"};}
let resolveSearch:(v:unknown)=>void;

it("sends three bounded hits and the selected forum site while retaining canonical source states",async()=>{
 const {result}=renderHook(()=>usePublicResearch("stats-page",()=>true));
 act(()=>{void result.current.search("public",["community","research"],"stats");});
 await waitFor(()=>expect(bridge.call).toHaveBeenCalledTimes(4));
 const request=bridge.call.mock.calls[3][1].body;
 expect(request).toEqual({...scope,request_id:expect.any(String),purpose:"研究资料对照",egress_grant:"eg_"+"a".repeat(32),query:"public",families:["community","research"],community_site:"stats",limit:3});
 const returned=receipt(request);
 returned.channels!.unshift({...returned.channels![0],family:"community",provider:"stackexchange",request_url:"https://api.stackexchange.com/2.3/search/advanced?site=stats",hits:[]});
 await act(async()=>resolveSearch(returned));
 expect(result.current.phase).toBe("read");
 expect(result.current.snapshot).toMatchObject({communitySite:"stats",families:["community","research"]});
});

it("rejects a different forum site in the receipt instead of binding it to the selected request",async()=>{
 const {result}=renderHook(()=>usePublicResearch("stats-page",()=>true));
 act(()=>{void result.current.search("public",["community","research"],"stats");});
 await waitFor(()=>expect(bridge.call).toHaveBeenCalledTimes(4));
 const request=bridge.call.mock.calls[3][1].body;
 await act(async()=>resolveSearch({...receipt(request),community_site:"academia"}));
 expect(result.current.phase).toBe("failed");expect(result.current.target?.request_id).toBe(request.request_id);expect(result.current.receipt).toBeNull();
});

it("rejects an arbitrary forum target before any bridge call",async()=>{
 const {result}=renderHook(()=>usePublicResearch("page-a",()=>true));
 await act(async()=>{await result.current.search("public",["community"],"stackoverflow" as "academia");});
 expect(bridge.call).not.toHaveBeenCalled();expect(result.current.message).toContain("没有发出请求");
});

it("reads DBpedia's fixed result when both fallback providers ran in the same request",async()=>{
  const {result}=renderHook(()=>usePublicResearch("double-fallback",()=>true));
  act(()=>{void result.current.search("spaced repetition",["encyclopedia","community","research"],"academia");});
  await waitFor(()=>expect(bridge.call).toHaveBeenCalledTimes(4));
  const returned=receipt(bridge.call.mock.calls[3][1].body);
  const base=returned.channels![0];
  const url="https://dbpedia.org/resource/Spaced_repetition";
  const dbpediaRaw={kind:"source" as const,source_id:"src_9d8b60d1f8b6c1eadec20a54",sha256:"31ccf6b9b40a7de4e8919b7d67a461f71fa941e67b0ffe2fdb56ca06f85f8ec1"};
  const unavailable={...base,status:"offline" as const,error_code:"network_unavailable",hits:[],raw_source:null};
  returned.state="partial";
  returned.channels=[
    {...unavailable,family:"encyclopedia",provider:"wikipedia",request_url:"https://en.wikipedia.org/w/api.php"},
    {...base,family:"community",provider:"stackexchange",request_url:"https://api.stackexchange.com/2.3/search/advanced",hits:[]},
    unavailable,
    {...base,family:"encyclopedia",provider:"dbpedia",raw_source:dbpediaRaw,
      request_url:"https://lookup.dbpedia.org/api/search?query=spaced+repetition&maxHits=3&format=json",
      hits:[{...base.hits[0],family:"encyclopedia",provider:"dbpedia",id:url,url,title:"Spaced repetition",
        content:"excerpt",excerpt:"Spaced repetition is a synthetic abstract.",representation:"abstract",
        locator:"dbpedia:lookup;comment",license:"CC BY-SA 3.0"}]},
    {...base,provider:"crossref",request_url:"https://api.crossref.org/works?query.bibliographic=spaced+repetition&rows=3",hits:[]},
  ];
  await act(async()=>resolveSearch(returned));
  expect(result.current.receipt).toEqual(returned);
  expect(result.current.snapshot).toMatchObject({status:"read",hits:[{provider:"dbpedia",id:url,locator:"dbpedia:lookup;comment"}]});
});

it("materializes Crossref using its own raw source while keeping the failed OpenAlex channel",async()=>{
 const accept=vi.fn(()=>true);const {result}=renderHook(()=>usePublicResearch("fallback",accept));
 act(()=>{void result.current.search("public",["research"]);});
 await waitFor(()=>expect(bridge.call).toHaveBeenCalledTimes(4));
 const returned=receipt(bridge.call.mock.calls[3][1].body),original=returned.channels![0];
 const crossrefHit={...original.hits[0],id:"https://doi.org/10.1234/synthetic",url:"https://doi.org/10.1234/synthetic",provider:"crossref" as const};
 const fallbackRaw={kind:"source" as const,source_id:"raw_crossref",sha256:"c".repeat(64)};
 returned.state="partial";returned.channels=[{...original,status:"limited",error_code:"rate_limited",hits:[]},{...original,provider:"crossref",request_url:"https://api.crossref.org/works?query.bibliographic=public&rows=3",hits:[crossrefHit],raw_source:fallbackRaw}];
 await act(async()=>resolveSearch(returned));
 const selection={schema:"archeaxis.public-research-selection/v1",request_id:returned.request_id,family:"research",hit_id:crossrefHit.id,reference:{kind:"source",source_id:"derived_crossref",sha256:"d".repeat(64)},raw_reference:fallbackRaw,title:crossrefHit.title,representation:"metadata",truncated:false,note:"Synthetic fallback metadata",knowledge_admission:"not_executed"};
 const previous=bridge.call.getMockImplementation()!;bridge.call.mockImplementation((op:string,p:any)=>op==="public_research_materialize"?Promise.resolve(selection):previous(op,p));
 await act(async()=>{await result.current.materialize(crossrefHit);});
 expect(accept).toHaveBeenCalledWith(selection,expect.stringMatching(/^[a-f0-9]{64}$/));
 expect(result.current.receipt?.channels?.[0]).toMatchObject({provider:"openalex",status:"limited",hits:[]});
 expect(result.current.receipt?.channels?.[1].raw_source).toEqual(fallbackRaw);
});
beforeEach(()=>{assertUiWorkingState("Read",ui);bridge.call.mockReset();bridge.call.mockImplementation(async(op:string,p:any)=>{if(op==="ui_state_read")return ui;if(op==="public_research_egress_grant")return issuedGrant(p.body);if(op==="public_research_search")return new Promise(resolve=>{resolveSearch=resolve;});if(op==="public_research_read")return receipt({...p.body,query:"public",families:["research"],limit:3});if(op==="public_research_cancel")return {schema:"archeaxis.public-research-cancel/v1",request_id:p.body.request_id,cancel_requested:true,execution_state:"unknown",provider_stop_state:"unknown"};throw Error(op);});});
it("uses formal scoped body with explicit terms and never queries on mount",async()=>{const {result}=renderHook(()=>usePublicResearch("page-a",()=>true));expect(bridge.call).not.toHaveBeenCalled();act(()=>{void result.current.search("public",["research"]);});await waitFor(()=>expect(bridge.call).toHaveBeenCalledTimes(4));const request=bridge.call.mock.calls[3][1].body;expect(request).toEqual({...scope,request_id:expect.any(String),purpose:"研究资料对照",egress_grant:"eg_"+"a".repeat(32),query:"public",families:["research"],limit:3});await act(async()=>resolveSearch(receipt(request)));expect(result.current.receipt?.query).toBe("public");});
it("cancel stops waiting, retains identity and rejects a late result until explicit read",async()=>{const {result}=renderHook(()=>usePublicResearch("page-a",()=>true));act(()=>{void result.current.search("public",["research"]);});await waitFor(()=>expect(bridge.call).toHaveBeenCalledTimes(4));const request=bridge.call.mock.calls[3][1].body;await act(async()=>{await result.current.cancel();});expect(result.current.phase).toBe("cancelled");expect(result.current.target?.request_id).toBe(request.request_id);await act(async()=>resolveSearch(receipt(request)));expect(result.current.receipt).toBeNull();await act(async()=>{await result.current.read();});expect(result.current.receipt?.request_id).toBe(request.request_id);expect(bridge.call.mock.calls.filter(([op])=>op==="public_research_search")).toHaveLength(1);});
it("does not deliver late results into a different page",async()=>{const {result,rerender}=renderHook(({owner})=>usePublicResearch(owner,()=>true),{initialProps:{owner:"a"}});act(()=>{void result.current.search("public",["research"]);});await waitFor(()=>expect(bridge.call).toHaveBeenCalledTimes(4));const request=bridge.call.mock.calls[3][1].body;rerender({owner:"b"});await act(async()=>resolveSearch(receipt(request)));expect(result.current.receipt).toBeNull();});
it("retains an interrupted page's unknown request for explicit read after returning",async()=>{const {result,rerender}=renderHook(({owner})=>usePublicResearch(owner,()=>true),{initialProps:{owner:"a"}});act(()=>{void result.current.search("public",["research"]);});await waitFor(()=>expect(bridge.call).toHaveBeenCalledTimes(4));const request=bridge.call.mock.calls[3][1].body;rerender({owner:"b"});rerender({owner:"a"});await act(async()=>resolveSearch(receipt(request)));expect(result.current.phase).toBe("failed");expect(result.current.target?.request_id).toBe(request.request_id);expect(result.current.receipt).toBeNull();await act(async()=>{await result.current.read();});expect(result.current.receipt?.request_id).toBe(request.request_id);});
it("preserves unknown identity when cancellation fails and ignores the late search",async()=>{const original=bridge.call.getMockImplementation()!;bridge.call.mockImplementation((op:string,p:any)=>op==="public_research_cancel"?Promise.reject(Error("offline")):original(op,p));const {result}=renderHook(()=>usePublicResearch("a",()=>true));act(()=>{void result.current.search("public",["research"]);});await waitFor(()=>expect(bridge.call).toHaveBeenCalledTimes(4));const request=bridge.call.mock.calls[3][1].body;await act(async()=>{await result.current.cancel();});await act(async()=>resolveSearch(receipt(request)));expect(result.current.phase).toBe("cancelled");expect(result.current.target?.request_id).toBe(request.request_id);expect(result.current.message).toContain("取消回执未确认");expect(result.current.receipt).toBeNull();});
it("rejects malformed canonical receipts and preserves unknown request identity",async()=>{const {result}=renderHook(()=>usePublicResearch("a",()=>true));act(()=>{void result.current.search("public",["research"]);});await waitFor(()=>expect(bridge.call).toHaveBeenCalledTimes(4));const request=bridge.call.mock.calls[3][1].body;await act(async()=>resolveSearch({...receipt(request),knowledge_admission:"accepted"}));expect(result.current.phase).toBe("failed");expect(result.current.target?.request_id).toBe(request.request_id);expect(result.current.receipt).toBeNull();});
it("uses fresh actor scope to list, read and materialize frozen historical receipts without searching",async()=>{
 const fresh={...scope,restore_epoch:restored};
 const saved=receipt({...scope,request_id:"saved_public",query:"public",families:["research"],limit:1});
 const older={...saved,request_id:"older_public",restore_epoch:olderEpoch};
 const hit=saved.channels![0].hits[0],accept=vi.fn(()=>true);
 const selected={schema:"archeaxis.public-research-selection/v1",request_id:saved.request_id,family:hit.family,hit_id:hit.id,reference:{kind:"source",source_id:"derived_public",sha256:"b".repeat(64)},raw_reference:saved.channels![0].raw_source,title:hit.title,representation:hit.representation,truncated:false,note:"未核验",knowledge_admission:"not_executed"};
 bridge.call.mockImplementation(async(op:string,p:any)=>{
  if(op==="ui_state_read")return {...ui,...fresh};
  if(op==="public_research_list"){expect(p).toEqual({body:fresh});return {schema:"archeaxis.public-research-journal/v1",receipts:[saved,older],limit:16,scope:"latest_requests_only"};}
  if(op==="public_research_read"){expect(p).toEqual({body:{...fresh,request_id:saved.request_id}});return saved;}
  if(op==="public_research_materialize"){expect(p).toEqual({body:{...fresh,request_id:saved.request_id,family:hit.family,hit_id:hit.id}});return selected;}
  throw Error(op);
 });
 const {result}=renderHook(()=>usePublicResearch("a",accept));
 await act(async()=>{await result.current.list();});expect(result.current.journal).toEqual([saved,older]);expect(result.current.receipt).toBeNull();
 await act(async()=>{await result.current.read(saved);});expect(result.current.receipt).toEqual(saved);expect(result.current.target?.restore_epoch).toBe("initial");
 await act(async()=>{await result.current.materialize(hit);});expect(accept).toHaveBeenCalledWith(selected,expect.stringMatching(/^[a-f0-9]{64}$/));expect(result.current.receipt).toEqual(saved);
 expect(bridge.call.mock.calls.filter(([op])=>op==="public_research_search"||op==="public_research_cancel")).toHaveLength(0);
 expect(bridge.call.mock.calls.filter(([op])=>op==="ui_state_read")).toHaveLength(4);
});
it.each(["query","families","limit","restore_epoch","request_id"])("rejects changed frozen historical %s on explicit read",async field=>{
 const saved=receipt({...scope,request_id:"saved_public",query:"public",families:["research"],limit:1});
 const changed={...saved,[field]:field==="families"?["community"]:field==="limit"?2:"different"};
 bridge.call.mockImplementation(async(op:string)=>{if(op==="ui_state_read")return {...ui,restore_epoch:restored};if(op==="public_research_read")return changed;throw Error(op);});
 const {result}=renderHook(()=>usePublicResearch("a",()=>true));await act(async()=>{await result.current.read(saved);});
 expect(result.current.receipt).toBeNull();expect(result.current.message).toContain("回读未确认");
});
it.each(["restore_epoch","workspace_id"])("refuses draft append if actor %s changes while materializing a historical selection",async field=>{
 const fresh={...scope,restore_epoch:restored},saved=receipt({...scope,request_id:"saved_public",query:"public",families:["research"],limit:1});
 const hit=saved.channels![0].hits[0],accept=vi.fn(()=>true);let changed=false;
 bridge.call.mockImplementation(async(op:string,p:any)=>{
  if(op==="ui_state_read")return {...ui,...fresh,...(changed?{[field]:changedScope}:{})};
  if(op==="public_research_read")return saved;
  if(op==="public_research_materialize"){expect(p.body).toEqual({...fresh,request_id:saved.request_id,family:hit.family,hit_id:hit.id});changed=true;return {schema:"archeaxis.public-research-selection/v1",request_id:saved.request_id,family:hit.family,hit_id:hit.id,reference:{kind:"source",source_id:"derived_public",sha256:"b".repeat(64)},raw_reference:saved.channels![0].raw_source,title:hit.title,representation:hit.representation,truncated:false,note:"未核验",knowledge_admission:"not_executed"};}throw Error(op);
 });
 const {result}=renderHook(()=>usePublicResearch("a",accept));await act(async()=>{await result.current.read(saved);});await act(async()=>{await result.current.materialize(hit);});
 expect(accept).not.toHaveBeenCalled();expect(result.current.receipt).toEqual(saved);expect(result.current.message).toContain("未确认");
});
it("does not cancel a request from a previous execution epoch after restore",async()=>{
 const {result}=renderHook(()=>usePublicResearch("a",()=>true));act(()=>{void result.current.search("public",["research"]);});await waitFor(()=>expect(bridge.call).toHaveBeenCalledTimes(4));const request=bridge.call.mock.calls[3][1].body;
 const original=bridge.call.getMockImplementation()!;bridge.call.mockImplementation((op:string,p:any)=>op==="ui_state_read"?Promise.resolve({...ui,restore_epoch:restored}):original(op,p));
 await act(async()=>{await result.current.cancel();});await act(async()=>resolveSearch(receipt(request)));
 expect(bridge.call.mock.calls.filter(([op])=>op==="public_research_cancel")).toHaveLength(0);expect(result.current.target?.request_id).toBe(request.request_id);expect(result.current.phase).toBe("cancelled");expect(result.current.receipt).toBeNull();
});
it.each(["request_id","hit_id","raw_reference"])("rejects materialization with mismatched %s and keeps the receipt",async field=>{const accept=vi.fn(()=>true);const {result}=renderHook(()=>usePublicResearch("a",accept));act(()=>{void result.current.search("public",["research"]);});await waitFor(()=>expect(bridge.call).toHaveBeenCalledTimes(4));const request=bridge.call.mock.calls[3][1].body;const saved=receipt(request);await act(async()=>resolveSearch(saved));const hit=saved.channels![0].hits[0];const selection={schema:"archeaxis.public-research-selection/v1",request_id:request.request_id,family:"research",hit_id:hit.id,reference:{kind:"source",source_id:"derived_public",sha256:"b".repeat(64)},raw_reference:saved.channels![0].raw_source,title:hit.title,representation:hit.representation,truncated:false,note:"仅元数据，未核验",knowledge_admission:"not_executed"};bridge.call.mockImplementation(async(op:string)=>{if(op==="ui_state_read")return ui;if(op==="public_research_materialize")return {...selection,[field]:field==="raw_reference"?{...selection.raw_reference,sha256:"c".repeat(64)}:"wrong"};throw Error(op);});await act(async()=>{await result.current.materialize(hit);});expect(accept).not.toHaveBeenCalled();expect(result.current.receipt).toEqual(saved);expect(result.current.message).toContain("未确认");});
it("accepts only pinned selection identities, retaining results when the draft rejects append",async()=>{const accept=vi.fn(()=>false);const {result}=renderHook(()=>usePublicResearch("a",accept));act(()=>{void result.current.search("public",["research"]);});await waitFor(()=>expect(bridge.call).toHaveBeenCalledTimes(4));const request=bridge.call.mock.calls[3][1].body;const saved=receipt(request);await act(async()=>resolveSearch(saved));const hit=saved.channels![0].hits[0];bridge.call.mockImplementation(async(op:string,p:any)=>{if(op==="ui_state_read")return ui;if(op==="public_research_materialize"){expect(p.body).toEqual({...scope,request_id:request.request_id,family:"research",hit_id:hit.id});return {schema:"archeaxis.public-research-selection/v1",request_id:request.request_id,family:"research",hit_id:hit.id,reference:{kind:"source",source_id:"derived_public",sha256:"b".repeat(64)},raw_reference:saved.channels![0].raw_source,title:hit.title,representation:hit.representation,truncated:false,note:"未核验",knowledge_admission:"not_executed"};}throw Error(op);});await act(async()=>{await result.current.materialize(hit);});expect(accept).toHaveBeenCalledOnce();expect(result.current.receipt).toEqual(saved);expect(result.current.message).toContain("材料草稿未改变");});
it("rejects byte/codepoint overflow before any Core call",async()=>{const {result}=renderHook(()=>usePublicResearch("a",()=>true));await act(async()=>{await result.current.search("字".repeat(1001),["research"]);});expect(bridge.call).not.toHaveBeenCalled();});
it.each(["workspace_id","restore_epoch"])("does not submit a public query with invalid canonical %s",async field=>{
 const invalid={...ui,[field]:"invalid_scope"},accept=vi.fn(()=>true);
 bridge.call.mockImplementation(async(op:string)=>{if(op==="ui_state_read")return invalid;throw Error("must not submit query");});
 const {result}=renderHook(()=>usePublicResearch("a",accept));await act(async()=>{await result.current.search("public",["research"]);});
 expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["ui_state_read"]);expect(result.current.phase).toBe("failed");expect(result.current.target).toBeNull();expect(accept).not.toHaveBeenCalled();
});
it.each(["workspace_id","restore_epoch"])("does not materialize or append a draft with invalid actor %s",async field=>{
 const saved=receipt({...scope,request_id:"saved_public",query:"public",families:["research"],limit:1}),accept=vi.fn(()=>true);let invalid=false;
 bridge.call.mockImplementation(async(op:string)=>{if(op==="ui_state_read")return invalid?{...ui,[field]:"invalid_scope"}:ui;if(op==="public_research_read")return saved;throw Error("must not materialize");});
 const {result}=renderHook(()=>usePublicResearch("a",accept));await act(async()=>{await result.current.read(saved);});invalid=true;
 await act(async()=>{await result.current.materialize(saved.channels![0].hits[0]);});expect(bridge.call.mock.calls.filter(([op])=>op==="public_research_materialize")).toHaveLength(0);expect(accept).not.toHaveBeenCalled();expect(result.current.receipt).toEqual(saved);
});
it.each(["workspace_id","restore_epoch"])("rejects draft append when final canonical %s becomes invalid",async field=>{
 const saved=receipt({...scope,request_id:"saved_public",query:"public",families:["research"],limit:1}),hit=saved.channels![0].hits[0],accept=vi.fn(()=>true);let invalid=false;
 bridge.call.mockImplementation(async(op:string)=>{
  if(op==="ui_state_read")return invalid?{...ui,[field]:"invalid_scope"}:ui;
  if(op==="public_research_read")return saved;
  if(op==="public_research_materialize"){invalid=true;return {schema:"archeaxis.public-research-selection/v1",request_id:saved.request_id,family:hit.family,hit_id:hit.id,reference:{kind:"source",source_id:"derived_public",sha256:"b".repeat(64)},raw_reference:saved.channels![0].raw_source,title:hit.title,representation:hit.representation,truncated:false,note:"未核验",knowledge_admission:"not_executed"};}throw Error(op);
 });
 const {result}=renderHook(()=>usePublicResearch("a",accept));await act(async()=>{await result.current.read(saved);});await act(async()=>{await result.current.materialize(hit);});
 expect(bridge.call.mock.calls.filter(([op])=>op==="public_research_materialize")).toHaveLength(1);expect(accept).not.toHaveBeenCalled();expect(result.current.receipt).toEqual(saved);expect(result.current.message).toContain("未确认");
});


it.each(["workspace_id","restore_epoch"])("does not append a comparison after actor %s changes during materialization",async field=>{
 const saved=receipt({...scope,request_id:"saved_comparison",query:"public",families:["research"],limit:1});
 const hit=saved.channels![0].hits[0],accept=vi.fn(()=>true);let changed=false;
 bridge.call.mockImplementation(async(op:string)=>{
  if(op==="ui_state_read")return {...ui,...(changed?{[field]:changedScope}:{})};
  if(op==="public_research_read")return saved;
  if(op==="public_research_materialize"){changed=true;return {schema:"archeaxis.public-research-selection/v1",request_id:saved.request_id,family:hit.family,hit_id:hit.id,title:hit.title,representation:hit.representation,truncated:false,reference:{kind:"source",source_id:"derived_public",sha256:"b".repeat(64)},raw_reference:saved.channels![0].raw_source,note:"Unverified",knowledge_admission:"not_executed"};}
  throw Error(op);
 });
 const {result}=renderHook(()=>usePublicResearch("a",()=>true,accept));await act(async()=>{await result.current.read(saved);});
 await act(async()=>{expect(await result.current.compare([{family:hit.family,id:hit.id,stance:"supports"}])).toBe(false);});
 expect(accept).not.toHaveBeenCalled();expect(result.current.receipt).toEqual(saved);
 expect(bridge.call.mock.calls.some(([op])=>op==="source_original"||op==="anchor_create")).toBe(false);
 expect(result.current.message).toContain("未追加研究记录");
});

it.each(["a\0b","a\u0085b","a\u001fb","学".repeat(43)," 前导空白"])("rejects invalid grant purpose before IPC %j",async purpose=>{
 const {result}=renderHook(()=>usePublicResearch("scope",()=>true));
 await act(()=>result.current.search("public",["research"],"academia",purpose));
 expect(bridge.call).not.toHaveBeenCalled();
});
it.each(["expired","changedScope","wrongPlan"])("does not execute a stale grant: %s",async fault=>{
 let reads=0;
 bridge.call.mockImplementation(async(op,p)=>{
  if(op==="ui_state_read")return ++reads===2&&fault==="changedScope"?{...ui,restore_epoch:restored}:ui;
  const grant=issuedGrant(p.body);
  if(fault==="expired"){grant.issued_at-=121;grant.expires_at-=121;}
  if(fault==="wrongPlan")grant.query="other";
  return grant;
 });
 const {result}=renderHook(()=>usePublicResearch("scope",()=>true));
 await act(()=>result.current.search("public",["research"]));
 expect(bridge.call.mock.calls.map(([op])=>op)).not.toContain("public_research_search");
 expect(result.current.phase).toBe("failed");
});
it("revokes the issued grant and isolates late publication without cancelling history",async()=>{
 const previous=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation(async(op,p)=>op==="public_research_egress_revoke"?
  {...issuedGrant(bridge.call.mock.calls[1][1].body),state:"revoked",revoked_at:Math.floor(Date.now()/1000)}:previous(op,p));
 const {result}=renderHook(()=>usePublicResearch("scope",()=>true));
 act(()=>{void result.current.search("public",["research"]);});
 await waitFor(()=>expect(bridge.call).toHaveBeenCalledTimes(4));
 expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["ui_state_read","public_research_egress_grant","ui_state_read","public_research_search"]);
 await act(()=>result.current.revoke());
 expect(bridge.call).toHaveBeenLastCalledWith("public_research_egress_revoke",{body:{grant_id:"eg_"+"a".repeat(32)}});
 expect(result.current.grant).toBeNull();
 await act(async()=>resolveSearch(receipt(bridge.call.mock.calls[3][1].body)));
 expect(result.current.receipt).toBeNull();
 expect(result.current.phase).toBe("cancelled");
});

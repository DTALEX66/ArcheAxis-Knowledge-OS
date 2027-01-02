import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { OrbitResearch, comparisonCaption } from "../spaces/OrbitResearch";
import type { ResearchDocument, ResearchMaterial, ObjectReference } from "../api/generated/research-contract";
import type { DocumentDto } from "../api/generated/core-contract";

const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
afterEach(()=>{cleanup();bridge.call.mockReset();});

type Ref=Extract<ObjectReference,{kind:"source"}>;
const sha=(s:string)=>createHash("sha256").update(s).digest("hex");
const ref=(id:string,text:string):Ref=>({kind:"source",source_id:id,sha256:sha(text)});
const raw=ref("raw_api","actual API response bytes");
const independent=ref("independent","different original");
const original=ref("original","primary question original");
const envelope=[
 "AAOS 派生内容快照（不是上游原始字节；未作专业核验）",
 "来源：research / openalex","标题：Saved public source","地址：https://openalex.org/W123",
 "取得时间：2026-12-31T00:00:00Z","原API来源："+raw.source_id,"原API内容指纹："+raw.sha256,
 "表示：abstract","内容范围：excerpt","许可：未知","截断：false","定位说明：未提供"
].join("\n")+"\n\n内容：\nComplete saved excerpt.";
const snapshot=ref("snapshot",envelope);
const material=(id:string,reference:Ref,note:string):ResearchMaterial=>({id,reference,note});
function document(type:"exact"|"wrong_raw"|"partial"|"noncanonical"|"legacy"="exact"):ResearchDocument {
 const captured=type==="noncanonical"?envelope.replace("原API来源：","另一个字段："):envelope;
 const source=type==="noncanonical"?ref("snapshot",captured):snapshot;
 const quote=type==="partial"||type==="legacy"?"Complete saved excerpt.":captured;
 return {schema:"archeaxis.research/v1",question:"Question",materials:[
  material("primary",original,"Primary evidence"),
  {...material("public_snapshot_"+"a".repeat(64),source,"My annotated derived snapshot"),
   citation:{schema:"archeaxis.research-citation/v1",anchor_id:"fixed",source_sha256:source.sha256,
    read_snapshot_sha256:source.sha256,anchor_position_sha256:sha("position"),quote,quote_sha256:sha(quote)}},
  material("public_raw_"+"b".repeat(64),type==="wrong_raw"?ref(raw.source_id,"other response"):raw,
   type==="legacy"?"原始 API 响应字节已保全（未核验；不是文章全文）\n对应派生快照："+source.source_id+" / "+source.sha256:"My raw response annotation"),
  material("independent",independent,"Different existing source")
 ],hypotheses:[],methods:[],experiments:[],counterevidence:[],conclusions:[],unresolved:[]};
}
function view(value:ResearchDocument,opened?:Ref){
 const doc={document_id:"doc",version:2,content_sha256:sha("saved doc")} as DocumentDto;
 const open=vi.fn();
 bridge.call.mockImplementation(async (_:string,p:{source_id:string})=>{
  const found=value.materials.find(m=>m.reference.kind==="source"&&m.reference.source_id===p.source_id);
  return {source_id:p.source_id,sha256:(found?.reference as Ref).sha256,original_name:p.source_id+".txt"};
 });
 return {open,...render(<OrbitResearch doc={doc} value={value} decode={()=>null} open={open} opened={opened} history={vi.fn()}/>)};
}

describe("fixed research paired evidence after author annotations",()=>{
 it("reuses a proven raw response and snapshot as one displayed group without changing notes or marking review",async()=>{
  const value=document(); const saved=structuredClone(value);
  const {open}=view(value,independent);
  const region=within(screen.getByRole("region",{name:"固定原件与来源对照"}));
  const second=await region.findByRole("button",{name:"打开来源 2 原文"});
  await region.findByText("B · independent.txt");
  expect(second.textContent).toContain("independent.txt");
  expect(comparisonCaption(value,independent,"independent.txt")).toBe("B · independent.txt");
  expect(comparisonCaption(value,raw,"raw_api.txt")).toBe("raw_api.txt");
  expect(region.getByText("来源独立性待人工确认")).toBeDefined();
  const check=await region.findByRole("checkbox",{name:/已打开原文/});
  expect((check as HTMLInputElement).checked).toBe(false);
  expect(region.queryByText("人工已核对")).toBeNull();
  fireEvent.click(second);
  expect(open.mock.calls[0][0].reference).toEqual(independent);
  expect(value).toEqual(saved);
 });
 it.each(["wrong_raw","partial","noncanonical"] as const)("does not infer a paired response from %s evidence",async type=>{
  const value=document(type);view(value);
  const region=within(screen.getByRole("region",{name:"固定原件与来源对照"}));
  await region.findByText("B · raw_api.txt");
  expect(comparisonCaption(value,independent,"independent.txt")).toBe("independent.txt");
  expect(region.getByText("来源独立性待人工确认")).toBeDefined();
  expect(region.queryByRole("checkbox")).toBeNull();
 });
 it("preserves the earlier saved note-based pair display without writing evidence",async()=>{
  const value=document("legacy");view(value);
  const region=within(screen.getByRole("region",{name:"固定原件与来源对照"}));
  await region.findByText("B · independent.txt");
  expect(comparisonCaption(value,independent,"independent.txt")).toBe("B · independent.txt");
  expect(region.queryByRole("checkbox")).toBeNull();
 });
});

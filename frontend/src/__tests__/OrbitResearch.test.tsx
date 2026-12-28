import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { DocumentDto, PublicResearchSelectionDto } from "../api/generated/core-contract";
import type { ResearchDocument, ResearchMaterial } from "../api/generated/research-contract";
import { appendEvidenceComparisons, appendPublicResearchSelection } from "../presentation/publicEvidenceComparison";
import { comparisonCaption, OrbitResearch, publicMaterialDisplayNote } from "../spaces/OrbitResearch";

vi.mock("../api/core",()=>({coreCommand:vi.fn(async()=>{throw Error("name unavailable");})}));

const ref=(id:string)=>({kind:"source" as const,source_id:"source_"+id,sha256:id.repeat(64)});
const root={id:"base",note:"原始问题",reference:ref("a")};
function record(...materials:ResearchMaterial[]):ResearchDocument {
  return {schema:"archeaxis.research/v1",question:"比较",materials:[root,...materials],hypotheses:[],methods:[],
    experiments:[],counterevidence:[],conclusions:[],unresolved:[{id:"unknown",text:"来源独立性：UNKNOWN",references:[ref("a")]}]};
}
function selection(id:string,raw:string,hit_id:string,family:PublicResearchSelectionDto["family"]):PublicResearchSelectionDto {
  return {schema:"archeaxis.public-research-selection/v1",request_id:"00000000-0000-4000-8000-00000000000"+id,
    reference:ref(id),raw_reference:ref(raw),hit_id,family,title:"同名 41 克",note:"相同摘录",truncated:false,
    representation:"metadata",knowledge_admission:"not_executed"};
}

it("keeps all pins and the unknown judgment while moving a different work into B",()=>{
  let value=record();
  for(const [id,raw,hit] of [["b","c","wikipedia:en:31:2"],["d","e","wikipedia:en:31:5"],["f","1","wikipedia:en:32:2"]]){
    value=appendPublicResearchSelection(value,selection(id,raw,hit,"encyclopedia"),id.repeat(64));
  }
  const original=structuredClone(value),open=vi.fn();
  const props={value,open,doc:{document_id:"doc_a",version:1,content_sha256:"a".repeat(64)} as DocumentDto,history:vi.fn(),decode:()=>null};
  const view=render(<OrbitResearch {...props} opened={ref("d")}/>);
  expect(screen.getByText("来源独立性待人工确认")).toBeVisible();
  expect(screen.queryByRole("checkbox")).toBeNull();
  const first=screen.getByRole("button",{name:"打开来源 1 原文"});
  const button=screen.getByRole("button",{name:"打开来源 2 原文"});
  const stack=screen.getByRole("button",{name:"上下对照"});
  fireEvent.click(stack);
  expect(stack).toHaveAttribute("aria-pressed","true");
  expect(button.closest(".source-comparison")).toHaveAttribute("data-stacked","true");
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"并排对照"}));
  expect(button.closest(".source-comparison")).toHaveAttribute("data-stacked","false");
  expect(first).toHaveTextContent("A · 同名 41 克");
  expect(button).toHaveTextContent("B · 同名 41 克");
  for(const item of [first,button])expect(item).not.toHaveTextContent(/b{10}|f{10}/);
  expect(screen.getByRole("button",{name:/固定原件 .*打开原文/})).not.toHaveTextContent("a".repeat(10));
  button.focus();
  fireEvent.click(button);
  expect(open.mock.calls[0][0].reference).toEqual(ref("f"));
  view.rerender(<OrbitResearch {...props} opened={ref("f")}/>);
  expect(button).toHaveFocus();
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  expect(comparisonCaption(value,ref("b"),"one")).toBe("A · one");
  expect(comparisonCaption(value,ref("d"),"two")).toBe("two");
  expect(comparisonCaption(value,ref("f"),"three")).toBe("B · three");
  expect(value).toEqual(original);
});

it("projects only the exact metadata envelope; preserves author notes and fixed identities",()=>{
  const value=appendPublicResearchSelection(record(),selection("b","c","wikipedia:en:31:2","encyclopedia"),"b".repeat(64));
  const original=structuredClone(value);
  const snapshot=value.materials.find(m=>m.id.startsWith("public_snapshot_"))!;
  const raw=value.materials.find(m=>m.id.startsWith("public_raw_"))!;
  const byId=new Map(value.materials.map(m=>[m.id,m]));
  const display=publicMaterialDisplayNote(snapshot,byId);
  expect(display).toContain("同名 41 克");
  expect(display).toContain("仅元数据；未取得摘要或全文");
  expect(display).toContain("相同摘录");
  expect(display).not.toMatch(/请求 |source_c|c{64}/);
  expect(publicMaterialDisplayNote(raw,byId)).toContain("不是文章全文");
  expect(publicMaterialDisplayNote(raw,byId)).not.toMatch(/请求 |source_b|b{64}/);
  expect(publicMaterialDisplayNote(snapshot,new Map())).toBe(snapshot.note);
  const edited={...snapshot,note:snapshot.note+"\n作者补充：原件身份待核"};
  expect(publicMaterialDisplayNote(edited,byId)).toBe(edited.note);
  const mismatch={...raw,note:raw.note.replace("b".repeat(64),"d".repeat(64))};
  expect(publicMaterialDisplayNote(snapshot,new Map([[snapshot.id,snapshot],[raw.id,mismatch]]))).toBe(snapshot.note);
  const author={...root,note:"作者自由笔记：请求 记号 / "+"c".repeat(64)};
  expect(publicMaterialDisplayNote(author,byId)).toBe(author.note);
  const view=render(<OrbitResearch value={value} doc={{document_id:"doc_a",version:1,content_sha256:"a".repeat(64)} as DocumentDto} decode={()=>null} open={vi.fn()} history={vi.fn()}/>);
  const card=view.container.querySelector(".orbit-pair > article")!;
  expect(card).toHaveTextContent("仅元数据；未取得摘要或全文");
  expect(card).not.toHaveTextContent(/请求 |source_c|c{64}/);
  expect(value).toEqual(original);
});

it.each([
  ["research","https://doi.org/10.1000/abc","https://doi.org/10.1000/def"],
  ["research","https://openalex.org/W123","https://openalex.org/W124"],
  ["encyclopedia","https://dbpedia.org/resource/Quartz","https://dbpedia.org/resource/Q"],
  ["community","stackexchange:academia:question:41","stackexchange:stats:question:41"],
] as const)("only groups the matching saved identifier %s %s", (family,hit,other)=>{
  const one=appendPublicResearchSelection(record(),selection("b","c",hit,family),"b".repeat(64));
  const two=appendPublicResearchSelection(one,selection("d","e",hit,family),"d".repeat(64));
  const value=appendPublicResearchSelection(two,selection("f","1",other,family),"f".repeat(64));
  expect(comparisonCaption(value,ref("f"),"other")).toBe("B · other");
  two.materials.at(-1)!.note=two.materials.at(-1)!.note.replace(hit,other);
  expect(comparisonCaption(two,ref("d"),"changed")).toBe("B · changed");
  expect(comparisonCaption({...two,materials:two.materials.slice(0,-1)},ref("d"),"missing")).toBe("B · missing");
});

function question(id:string,site:string,slug:string){
  const reference=ref(id);
  const quote=["AAOS 派生内容快照（未作专业核验）","来源：community / stackexchange","标题：同名",
    "地址：https://"+site+".stackexchange.com/questions/41/"+slug,"定位说明：question_id=41;body","","内容：","41 克"].join("\n");
  return {id:"cmp_material_"+id.repeat(64),reference,note:"同名",citation:{schema:"archeaxis.research-citation/v1" as const,
    anchor_id:"anchor_"+id,source_sha256:reference.sha256,read_snapshot_sha256:reference.sha256,quote,
    quote_sha256:"1".repeat(64),anchor_position_sha256:"2".repeat(64)}};
}

it("recognizes changed question slugs only on the same site and with bound citations",()=>{
  const first=question("b","stats","before"),later=question("c","stats","after"),other=question("d","academia","before");
  const value=record(first,later,other);
  expect(comparisonCaption(value,other.reference,"other")).toBe("B · 同名 · 派生快照");
  expect(comparisonCaption(value,later.reference,"later")).toBe("later");
  later.citation.read_snapshot_sha256="9".repeat(64);
  expect(comparisonCaption(value,later.reference,"later")).toBe("B · later");
});

it("matches an excerpt-only comparison to a saved site and question without borrowing a caption",()=>{
  const first=question("b","stats","first"),later=question("c","stats","later"),other=question("d","academia","first");
  const id="stackexchange:stats:question:41",quote="41 克";
  const {research}=appendEvidenceComparisons(record(first),undefined,[{
    id:"c".repeat(64),query:"同名",stance:"uncertain",citation:{...later.citation,quote},
    selection:{...selection("c","e",id,"community"),representation:"html_text"},
    hit:{id,family:"community",provider:"stackexchange",title:"同名",url:"https://stats.stackexchange.com/questions/41/later",
      retrieved_at:"2026-12-21T00:00:00Z",content:"excerpt",excerpt:quote,locator:"question_id=41;body",license:null,
      free_access:"free",upstream_revision:null,representation:"html_text",truncated:false},
  }]);
  research.materials.push(other);
  expect(comparisonCaption(research,other.reference,"other")).toBe("B · 同名 · 派生快照");
  expect(comparisonCaption(research,later.reference,"later")).toBe("later");
  research.materials[2].citation!.source_sha256="0".repeat(64);
  expect(comparisonCaption(research,later.reference,"later")).toBe("B · later");
});

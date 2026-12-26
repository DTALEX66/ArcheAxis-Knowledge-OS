import { webcrypto } from "node:crypto";
import { beforeEach,describe,expect,it,vi } from "vitest";
import { render,screen,within } from "@testing-library/react";
import { JobContent } from "../components/JobContent";
import { jobContentCoreFixture,outputReceipt } from "./fixtures/jobContentCoreFixture";
import { verifiedJobOutput } from "../presentation/jobContentExecution";
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const revision="a".repeat(64);const state={job_id:"saved",input_ref:"source",state:"succeeded",attempt:2,request_id:"saved-request",error:null};
function fixture(change:{state?:Record<string,unknown>;saved?:Record<string,unknown>;listed?:Record<string,unknown>;loss?:unknown}={}){
 bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
  if(op==="capabilities_list")return {};
  // Real source_jobs projection does not carry request_id. Keep the fixture honest.
  if(op==="source_jobs")return {source_id:"source",jobs:[{job_id:"saved",input_ref:"source",kind:"office",state:"succeeded",attempt:2,...change.listed}],jobs_capped:false};
  if(op==="jobs_get")return {...state,...change.state};
  if(op==="job_output")return outputReceipt(p.kind,p.kind==="text"?"旧版本😀原产物":p.kind==="document_structure"?"[]":JSON.stringify(change.loss??{}));
  if(op==="job_quality")return {job_id:"saved",engine:"SIMULATED",engine_version:"fixture"};
  if(op==="source_job_transform")return {source_id:"source",job_id:"saved",transform_id:2,raw_sha256:revision,content:"旧版本😀原产物",...change.saved};
  throw new Error(`Unexpected operation ${op}`);
 });
}
const view=(name="report.xlsx")=>render(<JobContent sourceId="source" sourceRevision={revision} name={name} readOnly/>);
describe("SIMULATED generic persisted source-and-attempt binding",()=>{
 beforeEach(()=>{bridge.call.mockReset();vi.stubGlobal("crypto",webcrypto);});
 it.each(["valid","wrong-attempt","wrong-digest","missing"])("shows only verified saved subtitle text without runtime calls: %s", async mode=>{
  const text=outputReceipt("text",mode==="wrong-digest"?"changed":"旧版本😀原产物");
  const job=mode==="wrong-attempt"?{...state,attempt:1}:state;
  const subtitle_readback=mode==="missing"?null:{job,text_metadata:text.metadata,loss_report:outputReceipt("loss_report","{}")};
  fixture({listed:{kind:"subtitles"},saved:{subtitle_readback}});
  view("orbit.srt");
  if(mode==="valid"){
   await screen.findByText(/已读回保存的字幕正文/);
   expect(screen.getByLabelText("Core 提取正文")).toHaveTextContent("旧版本😀原产物");
  }else{
   await screen.findByText(/结果尚未确认，不会自动重新执行任务/);
   expect(screen.queryByLabelText("Core 提取正文")).toBeNull();
  }
  expect(events()).not.toContain("jobs_get");
  expect(events().some(op=>["job_output","job_enqueue","job_execute","anchor_create"].includes(op))).toBe(false);
  expect(screen.queryByRole("region",{name:"派生结果下载"})).toBeNull();
 });
 it("keeps normal subtitle downloads when a runtime is available",async()=>{
  fixture({listed:{kind:"subtitles"}});view("orbit.vtt");
  await screen.findByRole("button",{name:"下载派生结构.json"});
  expect(events().filter(op=>op==="source_job_transform")).toHaveLength(1);
  expect(events().filter(op=>op==="job_output")).toHaveLength(3);
 });
 it("reopens valid office without executing and enables only verified saved downloads",async()=>{
  fixture();view();expect(await screen.findByLabelText("Core 提取正文")).toHaveTextContent("旧版本😀原产物");expect(screen.getByRole("button",{name:"下载派生正文.txt"})).toBeInTheDocument();expect(bridge.call.mock.calls.some(([op])=>["job_enqueue","job_execute"].includes(op))).toBe(false);
 });
 it.each([{job_id:"other"},{input_ref:"other"},{state:"failed"},{attempt:0},{attempt:1},{attempt:null},{request_id:null},{request_id:""}])("rejects mismatched generic status %j",async(change)=>{
  fixture({state:change});view();await screen.findByText(/结果尚未确认，不会自动重新执行任务/);expect(screen.queryByLabelText("Core 提取正文")).toBeNull();expect(screen.queryByRole("button",{name:/下载派生正文/})).toBeNull();expect(bridge.call.mock.calls.some(([op])=>op==="job_execute")).toBe(false);
 });
 it.each([{raw_sha256:"b".repeat(64)},{raw_sha256:undefined},{transform_id:0},{transform_id:1.5},{transform_id:Number.NaN},{content:"another version"}])("rejects original revision or transform corruption %j",async(change)=>{
  fixture({saved:change});view();await screen.findByText(/结果尚未确认，不会自动重新执行任务/);expect(screen.queryByLabelText("Core 提取正文")).toBeNull();expect(screen.queryByRole("button",{name:/下载派生正文/})).toBeNull();
 });
 it.each([undefined,null,0])("requires real source-list attempt rather than inventing a download pin %j",async(attempt)=>{
  fixture({listed:{attempt}});view();await screen.findByText(/结果尚未确认，不会自动重新执行任务/);expect(screen.queryByLabelText("Core 提取正文")).toBeNull();
 });
 it("shows only verified snapshot links as inert text, including an empty anchor",async()=>{
  fixture({listed:{kind:"html"},loss:htmlLoss()});
  view("local-field-guide.html");
  const snapshot=within(await screen.findByRole("region",{name:"HTML 网页快照"}));
  expect(snapshot.getByText("网页标题：Local field guide")).toBeInTheDocument();
  expect(snapshot.getByRole("row",{name:"Field guide appendix #details"})).toBeInTheDocument();
  expect(snapshot.getByRole("row",{name:"无链接文字 javascript:void(0)"})).toBeInTheDocument();
  expect(snapshot.queryByRole("link")).toBeNull();
  expect(events()).not.toContain("job_execute");
 });
 it("keeps old link addresses without trusting their labels and hides mismatched metadata",async()=>{
  fixture({listed:{kind:"html"},loss:htmlLoss(revision,null)});
  const old=view("local-field-guide.html");
  const snapshot=within(await screen.findByRole("region",{name:"HTML 网页快照"}));
  expect(snapshot.getByText("旧转换记录的链接文字未核对，以下仅显示地址。")).toBeInTheDocument();
  expect(snapshot.queryByText("Field guide appendix")).toBeNull();
  expect(snapshot.getByText("#details")).toBeInTheDocument();
  old.unmount();
  fixture({listed:{kind:"html"},loss:htmlLoss("b".repeat(64))});
  view("local-field-guide.html");
  await screen.findByLabelText("Core 提取正文");
  expect(screen.queryByRole("region",{name:"HTML 网页快照"})).toBeNull();
 });
 it.each([
  {
   label: "saved scheduling",
   history: {available: true, total: 1, events: [{id: 1795285972687, cid: 1795284025520, ease: 4, ivl: 3}]},
   expected: "1795285972687 1795284025520 4 3 天",
  },
  {
   label: "empty scheduling",
   history: {available: true, total: 0, events: []},
   expected: "原包的复习日志中没有记录。",
  },
  {
   label: "absent scheduling",
   history: {available: false, total: null, events: []},
   expected: "原包未提供复习日志。",
  },
 ])("reads Anki $label without dispatching work", async ({history, expected}) => {
  fixture({listed: {kind: "archive"}, loss: ankiLoss({...history, origin: "imported_from_source"})});
  view("reviewed.apkg");
  const section = within(await screen.findByRole("region", {name: "Anki 来源复习记录"}));
  expect(history.events.length > 0 ? section.getByRole("row", {name: expected}) : section.getByText(expected)).toBeInTheDocument();
  expect(events()).not.toContain("job_enqueue");
  expect(events()).not.toContain("job_execute");
 });
 it("keeps previous Anki results readable when the review block was missing", async () => {
  fixture({listed: {kind: "archive"}, loss: ankiLoss(undefined)});
  view("older.colpkg");
  await screen.findByLabelText("Core 提取正文");
  expect(screen.queryByRole("region", {name: "Anki 来源复习记录"})).toBeNull();
  expect(events()).not.toContain("job_execute");
 });
 it("legacy fixture upgrade preserves existing wrong metadata so digest negative tests remain effective",async()=>{
  const adapter=jobContentCoreFixture(async()=>({content:"unchanged",metadata:{kind:"text",sha256:"f".repeat(64),byte_length:9}}));const dto=await adapter("job_output",{kind:"text"});await expect(verifiedJobOutput(dto,"text")).rejects.toThrow();
 });
});

function events(){return bridge.call.mock.calls.map(([op])=>op);}
function htmlLoss(source=revision, labelScope:string|null="anchor-text/v1"){
 return {engine:"python-worker-html",engine_version:"0.1.1",params:{
  source_sha256:source,link_labels:labelScope,worker_output:{title:"Local field guide",links:[
   {href:"#details",text:"Field guide appendix"},{href:"javascript:void(0)",text:""},
  ]},
 }};
}

function ankiLoss(history: unknown) {
 return {engine: "python-worker-archive", params: {
  container_profile: "anki-package",
  structure: {anki: {
   aaos_operation: "read_only_projection",
   scheduling_origin: "imported_from_source",
   source_review_history: history,
  }},
 }};
}

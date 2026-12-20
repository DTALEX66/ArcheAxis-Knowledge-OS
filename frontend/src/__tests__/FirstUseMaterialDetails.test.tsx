import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createHash, webcrypto } from "node:crypto";
import { MaterialDetails } from "../components/MaterialDetails";
import { SavedCitationResume } from "../spaces/SavedCitationResume";
import { EFFECTIVE_NAVIGATION_ENTRIES, navigationEntryMatches } from "../presentation/navigation";

const {call}=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:call}));
const sha=(value:string)=>createHash("sha256").update(value).digest("hex");
const body="第一句。西窗照度增加。";
const revision=sha(body);
const source={source_id:"s1",sha256:revision,source_revision:revision,original_name:"西窗.txt",imported_at:"2026-12-18"};
beforeEach(()=>{vi.stubGlobal("crypto",webcrypto);call.mockReset();});

it("routes everyday task names to real page identities",()=>{
  for(const [name,id] of [["上传","16"],["题库","16"],["OpenMAIC","07"],["作答","06"],["规划","17"]])
    expect(EFFECTIVE_NAVIGATION_ENTRIES.some(entry=>entry.page?.id===id&&navigationEntryMatches(entry,name))).toBe(true);
});

it("shows only a verified quote, and follows the unchanged saved locator",async()=>{
 const onRead=vi.fn((_target:import("../presentation/sourceJourney").SourceJourneyTarget)=>true);
 const position=JSON.stringify({type:"text",start:12,end:Buffer.byteLength(body),checksum:sha("西窗照度增加。")});
 const anchor={...source,anchor_id:"correct",location_status:"located",position};
 call.mockImplementation(async(op:string)=>{
   if(op==="sources_list")return {sources:[source]};
   if(op==="anchors_list")return {anchors:[anchor,{...anchor,anchor_id:"wrong",position:position.replace(sha("西窗照度增加。"),sha("别的内容"))}]};
   if(op==="source_original")return {...source,content_base64:Buffer.from(body).toString("base64")};
   throw new Error("unexpected mutation");
 });
 render(<SavedCitationResume onRead={onRead}/>);
 fireEvent.click(screen.getByText("查找已保存引文"));
 fireEvent.click(await screen.findByText("西窗.txt"));
 const button=await screen.findByRole("button",{name:/西窗照度增加/});
 expect(screen.getAllByText(/西窗照度增加/)).toHaveLength(1);
 fireEvent.click(button);
 expect(onRead.mock.calls[0][0].resume).toEqual({anchor_id:"correct",position});
 expect(call.mock.calls.map(c=>c[0])).toEqual(["sources_list","anchors_list","source_original"]);
});

it("filters task history by fixed version and digest and refuses unrelated processing rows",async()=>{
 const pin={sourceId:"s1",revision,documentId:"doc",version:2,digest:revision};
 const task=(question:string,version:number,hash=revision)=>({
   task_id:question,scope:"runtime.material.answer",outcome:"unmeasured",recorded_at:"2026-12-18 02:15:50",
   conditions:JSON.stringify({plan:{request:{question,material:{kind:"document",document_id:"doc",version,content_sha256:hash}}}})
 });
 call.mockImplementation(async(op:string)=>{
   if(op==="source_jobs")return {source_id:"s1",jobs:[{input_ref:"s2"}]};
   if(op==="machine_tasks_list")return {items:[task("正确提问",2),task("旧版提问",1),task("同名错版",2,sha("旧版"))],next_cursor:null};
   throw new Error("unexpected write");
 });
 render(<MaterialDetails pin={pin}/>);
 await screen.findByText(/无法核对处理记录/);
 fireEvent.click(screen.getByText("查找本版提问"));
 await waitFor(()=>expect(screen.getByText(/正确提问/)).toBeVisible());
 expect(screen.queryByText(/旧版提问|同名错版/)).toBeNull();
 expect(call.mock.calls.map(c=>c[0])).toEqual(["source_jobs","machine_tasks_list"]);
});

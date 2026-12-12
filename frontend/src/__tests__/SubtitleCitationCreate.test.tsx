import {beforeEach,describe,expect,it,vi} from "vitest";
import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {StructureCitations} from "../components/StructureCitations";
import {utf8Sha256} from "../components/TranscriptionCues";
const bridge=vi.hoisted(()=>vi.fn());
vi.mock("../api/core",()=>({coreCommand:bridge}));
const revision="a".repeat(64), quote="同文🌌", body=quote+"\n"+quote;
const make=(kind:string,content:string)=>utf8Sha256(content).then(sha256=>({content,metadata:{kind,sha256,byte_length:new TextEncoder().encode(content).length}}));
const row=(i:number,offset_ms:number,char_start:number)=>({kind:"cue",path:["cue-"+i],offset_ms,duration_ms:1000,char_start,char_end:char_start+3});
const choose=async()=>{fireEvent.change(screen.getByRole("spinbutton"),{target:{value:"2"}});fireEvent.click(screen.getByText("预览所选引用"));await screen.findByText("字幕 2 · 00:00:08.000 – 00:00:09.000");};
describe("explicit subtitle time anchor",()=>{
 beforeEach(()=>{bridge.mockReset();});
 async function install(){
  const text=await make("text",body),structure=await make("document_structure","[]"),loss=await make("loss_report",JSON.stringify({params:{worker_structure:[row(1,1000,0),row(2,8000,4)]}}));
  const state={source:"source",revision,pose:"",freeze:null as null|Promise<unknown>};
  bridge.mockImplementation(async(op,p)=>{
   if(op==="jobs_get")return {job_id:"j",attempt:1,input_ref:"source",state:"succeeded"};
   if(op==="job_output")return {text,document_structure:structure,loss_report:loss}[p.kind as "text"];
   if(op==="source_job_transform")return state.freeze??{job_id:"j",source_id:state.source,raw_sha256:state.revision,content:body};
   if(op==="anchor_create"){state.pose=JSON.stringify({...JSON.parse(p.body.position),checksum:p.body.checksum});return {anchor_id:"id",source_id:"source",source_revision:revision,location_status:"located",position:state.pose};}
   if(op==="anchor_resolve")return {anchor_id:"id",source_id:"source",source_revision:revision,current_source_revision:revision,status:"CURRENT",scope:"locator_provenance_only",position:state.pose};
   throw new Error(op);
  });
  return state;
 }
 const makeView=(sourceId="source")=><StructureCitations kind="subtitle_time" sourceId={sourceId} revision={revision} jobId="j"/>;
 const writes=()=>bridge.mock.calls.filter(x=>x[0]==="anchor_create");
 it("requires a preview and creates only the explicitly chosen same-text time once",async()=>{
  await install();render(makeView());expect(screen.getByText("引用此字幕段")).toBeDisabled();
  await choose();expect(writes()).toHaveLength(0);
  const commit=screen.getByText("引用此字幕段");
  act(()=>{fireEvent.click(commit);fireEvent.click(commit);});
  await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("已保存并解析"));
  expect(writes()).toHaveLength(1);
  expect(JSON.parse(writes()[0][1].body.position)).toMatchObject({type:"time",cue_index:1,start_ms:8000,end_ms:9000});
  expect(commit).toBeDisabled();
  expect(screen.getByLabelText("所选引用预览")).not.toHaveTextContent("尚未保存");
 });
 it("refuses an extraction bound to another revision",async()=>{
  const state=await install();render(makeView());await choose();state.revision="b".repeat(64);
  fireEvent.click(screen.getByText("引用此字幕段"));
  await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("未确认"));
  expect(writes()).toHaveLength(0);
 });
 it("does not send pending creates after switching originals",async()=>{
  const state=await install();const view=render(makeView());await choose();let resume:(value:unknown)=>void=()=>{};
  state.freeze=new Promise(resolve=>{resume=resolve;});
  fireEvent.click(screen.getByText("引用此字幕段"));
  await waitFor(()=>expect(bridge.mock.calls.filter(x=>x[0]==="source_job_transform")).toHaveLength(2));
  view.rerender(makeView("next"));
  await act(async()=>{resume({job_id:"j",source_id:"source",raw_sha256:revision,content:body});});
  expect(writes()).toHaveLength(0);
  expect(screen.queryByLabelText("所选引用预览")).not.toBeInTheDocument();
 });
});

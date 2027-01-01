import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import type { DocumentDto } from "../api/generated/core-contract";
import { MaterialReview } from "../components/MaterialReview";
import { OpenMaicLocalGeneration } from "../components/OpenMaicLocalGeneration";
import { CoreWorkingStateSession, type WorkingRead } from "../presentation/coreWorkingState";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";
import { issueKey, readReview, recordReview, sourceExcerpts, type Decision, type Review } from "../presentation/materialReview";
import { documentPin, generateOpenMaic, type GenerationRequest } from "../presentation/openMaicGeneration";
import { sha256 } from "../presentation/exchangeProof";

const bridge = vi.hoisted(()=>vi.fn());
const modelRead=vi.hoisted(()=>vi.fn());
vi.mock("../api/core",()=>({coreCommand:(op:string,p?:unknown)=>op==="model_configuration_get"?modelRead(op,p):bridge(op,p)}));
const scope={workspace_id:"a".repeat(32),restore_epoch:"initial"};
const doc:DocumentDto={document_id:"doc_pump",version:1,content_sha256:"a".repeat(64),source_id:"s1",
  source_revision:"1".repeat(64),title:"泵压",text_projection:"Pump pressure 10 kPa.",editor_json:{},blocks:[]};
const pin=(i:number)=>({source_id:"s"+i,source_revision:String(i).repeat(64),anchor_id:"anchor"+i,
  quote:i===1 ? doc.text_projection : "Pump pressure 10 kPa. Lab "+i,origin:"lab"+i+".example"});
const d:Decision={...scope,...documentPin(doc),issue_id:"pressure",target:pin(1),subject:"Pump pressure",
  unit:"kPa",action:"confirmed",evidence:[pin(2),pin(3)],expected_revision:2,note:""};
function fresh():Review {
  return {...scope,status:"confirmed",revision:3,confirmed_for_course:true,human_checked:true,
    record:{decision:structuredClone(d),revision:3,recorded_at:"2026-12-19 10:10:00"},
    locations:[1,2,3].map(i=>({...pin(i),position:{type:"text",start:0,end:pin(i).quote.length}}))};
}
async function mount(editor = false, pause?:Promise<void>, material = doc) {
  let saved:WorkingRead={...scope,schema:"archeaxis.ui-working-state/v1",state_revision:0,
    state:{drafts:{},opened_documents:[],active_document:null,page_id:"07",pending_original:null},
    draft_digests:{},pending_document_id:null,recovery_candidates:null,recovery_requires_confirmation:false};
  const session = new CoreWorkingStateSession({
    read:async()=>structuredClone(saved),
    write:async({state})=>{await pause;saved={...saved,state_revision:saved.state_revision+1,state:structuredClone(state)};return structuredClone(saved);},
    clearSaved:async()=>{throw Error();},recover:async()=>{throw Error();},
  });
  await session.load();
  const view=render(<CoreWorkingStateProvider session={session}>{editor
    ? <MaterialReview document={material} disabled={false}/>
    : <OpenMaicLocalGeneration pinnedMaterial={doc} initialGoal="理解压力" blocked={false} onBusy={vi.fn()} onOpen={vi.fn()}/>}
  </CoreWorkingStateProvider>);
  view.container.querySelector("details")!.open=true;
  return {...view,session};
}
beforeEach(()=>{bridge.mockReset();modelRead.mockReset().mockResolvedValue({...scope,revision:7,profiles:{course:{model:"synthetic-course",protocol:"ollama",credential_ref:null,endpoint:"http://127.0.0.1:11434"}},bindings:[{purpose:"course",lane:"deep",profile_id:"course"}]});});

it("preserves the open review and issue draft while the page position is being saved",async()=>{
  let resume!:()=>void;
  const {session,container}=await mount(true,new Promise<void>(r=>{resume=r;}));
  const input=screen.getByLabelText("疑点名称");
  fireEvent.change(input,{target:{value:"泵压"}});
  let saved!:Promise<WorkingRead>;
  act(()=>{session.change(s=>{s.page_id="03";});saved=session.flush();});
  expect(screen.getByLabelText("疑点名称")).toBe(input);
  await act(async()=>{resume();await saved;});
  expect(container.querySelector("details")!.open).toBe(true);
  expect(screen.getByLabelText("疑点名称")).toHaveValue("泵压");
  expect(bridge).not.toHaveBeenCalled();
});

it("allows a Chinese issue name and keeps existing issue keys stable",async()=>{
  expect(await issueKey(" pressure ")).toBe("pressure");
  expect(await issueKey("泵压")).toMatch(/^issue_sha_[0-9a-f]{64}$/);
});

it("reads only located byte ranges matching the original revision and checksum",async()=>{
  const raw="abc abc",bytes=new TextEncoder().encode(raw),revision=await sha256(bytes);
  const p={type:"text",start:4,end:7,location_status:"located",checksum:await sha256(bytes.slice(4))};
  const anchor={source_id:"s",source_revision:revision,anchor_id:"b",position:JSON.stringify(p)};
  bridge.mockResolvedValueOnce({source_id:"s",sha256:revision,name:"t.md",media_type:"text/plain",content_base64:btoa(raw)})
    .mockResolvedValueOnce({anchors:[anchor,{...anchor,source_id:"different"},{...anchor,position:JSON.stringify({...p,start:3})}]});
  expect((await sourceExcerpts("s",revision)).excerpts).toEqual([{source_id:"s",source_revision:revision,anchor_id:"b",origin:"",quote:"abc"}]);
});

async function subtitleReview() {
  const quote="潮位🌊", content=[quote,quote,quote].join("\n");
  const bytes=(v:string)=>new TextEncoder().encode(v);
  const hash=(v:string)=>sha256(bytes(v));
  const starts=[1000,5000,26000];
  const raw=starts.map((ms,i)=>[i+1,"00:00:"+String(ms/1000).padStart(2,"0")+",000 --> 00:00:"+String(ms/1000+1).padStart(2,"0")+",000",quote,""].join("\n")).join("\n");
  const revision=await hash(raw);
  const output=async(kind:string,content:string)=>({content,metadata:{kind,byte_length:bytes(content).length,sha256:await hash(content)}});
  const job={input_ref:"s1",job_id:"sub",attempt:1,state:"succeeded"};
  const loss=await output("loss_report",JSON.stringify({params:{worker_structure:starts.map((offset_ms,i)=>({
    kind:"cue",char_start:i*4,char_end:i*4+3,offset_ms,duration_ms:1000,
  }))}}));
  const text=await output("text",content);
  const checksum=await hash(quote);
  const positions=starts.map((start_ms,cue_index)=>({type:"time",location_status:"located",checksum,
    job_id:"sub",attempt:1,cue_index,start_ms,end_ms:start_ms+1000,result_sha256:loss.metadata.sha256}));
  const anchors=[...positions,{...positions[2],cue_index:0},{...positions[2],checksum:"0".repeat(64)}].map((p,i)=>({
    source_id:"s1",source_revision:revision,anchor_id:"cue-"+i,position:JSON.stringify(p),
    location_status:"located",checksum:p.checksum,
  }));
  const transform:Record<string,unknown>={source_id:"s1",raw_sha256:revision,job_id:"sub",content};
  let review:Review={...scope,status:"unreviewed",revision:0,human_checked:false,confirmed_for_course:false,record:null,locations:[]};
  bridge.mockImplementation(async(op,p)=>{
    if(op==="sources_list") return {sources:[]};
    if(op==="material_review_read") return review;
    if(op==="source_original") return {source_id:"s1",sha256:revision,name:"观测.srt",media_type:"text/plain",content_base64:btoa(String.fromCharCode(...bytes(raw)))};
    if(op==="anchors_list") return {anchors:[...anchors].reverse()};
    if(op==="source_job_transform") return transform;
    if(op==="jobs_get") return job;
    if(op==="job_output") return p.kind==="text"?text:loss;
    if(op==="material_review_record") {
      review={...review,status:"pending",revision:1,record:{decision:p.body,revision:1,recorded_at:"2026-12-21"},
        locations:[{...p.body.target,position:positions[2]}]};
      return review;
    }
    throw Error(op);
  });
  return {quote,revision,transform,text,loss,job};
}

it("keeps distinct same-text subtitle positions through the explicit review action",async()=>{
  const {quote,revision}=await subtitleReview();
  await mount(true,undefined,{...doc,source_revision:revision});
  fireEvent.change(screen.getByLabelText("疑点名称"),{target:{value:"tide-level"}});
  fireEvent.click(screen.getByText("读取或登记疑点"));
  const third=await screen.findByRole("option",{name:/字幕 3 · 00:00:26\.000/});
  expect(third).toHaveValue("cue-2");
  expect(screen.getAllByRole("option",{name:/潮位/})).toHaveLength(3);
  expect(bridge.mock.calls.filter(([op])=>op==="source_job_transform")).toHaveLength(1);
  fireEvent.change(screen.getByLabelText("待核原文引文"),{target:{value:"cue-2"}});
  fireEvent.change(screen.getByLabelText("待核原文原始出版域名"),{target:{value:"bay.example"}});
  fireEvent.change(screen.getByLabelText("共同主题"),{target:{value:"潮位"}});
  expect(bridge.mock.calls.some(([op])=>op==="material_review_record")).toBe(false);
  fireEvent.click(screen.getByText("登记待复核"));
  await screen.findByText("已保存并读回本版决定。");
  expect(screen.getByText(/字幕 3 · 00:00:26\.000/)).toBeVisible();
  expect(bridge.mock.calls.find(([op])=>op==="material_review_record")?.[1].body.target).toEqual({
    source_id:"s1",source_revision:revision,anchor_id:"cue-2",quote,origin:"bay.example",
  });
});

it("uses saved subtitle evidence offline and refuses stale or damaged receipts without fallback",async()=>{
  const {revision,transform,job,text,loss}=await subtitleReview();
  transform.subtitle_readback={job,loss_report:loss,text_metadata:text.metadata};
  const read=async()=>(await sourceExcerpts("s1",revision)).excerpts.map(row=>row.anchor_id);
  expect(await read()).toEqual(["cue-0","cue-1","cue-2"]);
  job.attempt++;
  expect(await read()).toEqual([]);
  job.attempt--;
  loss.content+=" ";
  expect(await read()).toEqual([]);
  transform.subtitle_readback=null;
  expect(await read()).toEqual([]);
  expect(bridge.mock.calls.some(([op])=>op==="jobs_get"||op==="job_output")).toBe(false);
});

it("rejects scope, version, location, decision and independent readback mismatches",async()=>{
  for(const alter of [(v:Review)=>v.restore_epoch="old",(v:Review)=>v.record!.decision.version=2,
    (v:Review)=>v.locations[1].source_id="s1",(v:Review)=>v.record!.decision.action="checked",
    (v:Review)=>v.record!.decision.target.source_revision="8".repeat(64)]) {
    const copy=fresh();alter(copy);bridge.mockResolvedValueOnce(copy);
    await expect(readReview(doc,scope,"pressure")).rejects.toThrow();
  }
  bridge.mockResolvedValueOnce(fresh()).mockResolvedValueOnce({...fresh(),revision:4});
  await expect(recordReview(doc,d)).rejects.toThrow();
  expect(bridge.mock.calls.filter(([op])=>op==="material_review_record")).toHaveLength(1);
});

it("never resends an unknown result or conflates a read with a decision",async()=>{
  bridge.mockImplementation(async op=>{
    if(op==="sources_list") return {sources:[]};
    if(op==="material_review_read") return fresh();
    throw new ApiError(502,"unknown");
  });
  await mount(true);
  fireEvent.change(screen.getByLabelText("疑点名称"),{target:{value:"pressure"}});
  fireEvent.click(screen.getByText("读取或登记疑点"));
  await screen.findByText("已确认保留");
  expect(bridge.mock.calls.map(([op])=>op)).toEqual(["material_review_read","sources_list"]);
  fireEvent.click(screen.getByText("返回待复核"));
  await screen.findByText(/保存结果未知/);
  expect(screen.queryByText("已确认保留")).toBeNull();
  expect(bridge.mock.calls.filter(([op])=>op==="material_review_record")).toHaveLength(1);
});

it("checks again before dispatch and refuses a changed confirmation",async()=>{
  const stale=fresh();
  stale.revision=stale.record!.revision=4;
  stale.record!.decision.expected_revision=3;
  bridge.mockResolvedValueOnce(fresh()).mockResolvedValueOnce(stale);
  await mount();
  fireEvent.click(screen.getByLabelText("使用已确认的资料校对结果"));
  fireEvent.change(screen.getByLabelText("资料库中的疑点名称"),{target:{value:"pressure"}});
  const create=screen.getByText("确认在本机生成大纲");
  expect(create).toBeDisabled();
  fireEvent.click(screen.getByText("读取本版校对结果"));
  await waitFor(()=>expect(create).toBeEnabled());
  fireEvent.click(create);
  await screen.findByText(/资料校对已变化/);
  expect(bridge.mock.calls.map(([op])=>op)).toEqual(["material_review_read","material_review_read"]);
  expect(modelRead).toHaveBeenCalledTimes(2);
  expect(create).toBeDisabled();
});

it("keeps the original review mandatory across dispatch and reports a decision lost during generation",async()=>{
  const changed=new ApiError(422,"MATERIAL_REVIEW_CHANGED");
  changed.openMaicReason="MATERIAL_REVIEW_CHANGED";
  bridge.mockResolvedValueOnce(fresh()).mockResolvedValueOnce(fresh()).mockRejectedValueOnce(changed);
  await mount();
  fireEvent.click(screen.getByLabelText("使用已确认的资料校对结果"));
  fireEvent.change(screen.getByLabelText("资料库中的疑点名称"),{target:{value:"pressure"}});
  fireEvent.click(screen.getByText("读取本版校对结果"));
  const create=screen.getByText("确认在本机生成大纲");
  await waitFor(()=>expect(create).toBeEnabled());
  fireEvent.click(create);
  await screen.findByText(/模型已运行，校对决定随后发生变化/);
  expect(bridge.mock.calls.map(([op])=>op)).toEqual(["material_review_read","material_review_read","course_openmaic_outline_generate"]);
  expect(bridge.mock.calls[2][1].body).toMatchObject({
    require_confirmed_review:true,confirmed_review:{issue_id:"pressure",revision:3},
    local_profile:{...scope,revision:7,profile_id:"course"},
  });
});

it("keeps the same confirmed pin on all three generation routes, even on 409",async()=>{
  bridge.mockRejectedValue(new ApiError(409,"MATERIAL_REVIEW_REQUIRED"));
  const requests:GenerationRequest[]=[
    {stage:"outline",id:"a",expectedDocument:"1",material:documentPin(doc),sourceText:"Pump",requirement:"test",mode:"lesson"},
    {stage:"outline",id:"b",expectedDocument:"2",material:documentPin(doc),sourceText:"Pump",requirement:"test",mode:"interactive"},
    {stage:"scene",id:"c",expectedDocument:"3",material:documentPin(doc),outline:documentPin(doc),choice:{id:"slide",title:"S",kind:"slide",index:0}},
  ];
  const confirmed={issue_id:"pressure",revision:3};
  await expect(generateOpenMaic(requests[0],null,{require_confirmed_review:true} as never)).rejects.toThrow(/未发送生成请求/);
  for(const request of requests) await expect(generateOpenMaic(request,null,{require_confirmed_review:true,confirmed_review:confirmed})).rejects.toThrow();
  expect(bridge.mock.calls.map(([op])=>op)).toEqual(["course_openmaic_outline_generate","course_openmaic_interactive_outline_generate","course_openmaic_scene_generate"]);
  for(const [,payload] of bridge.mock.calls) expect(payload.body).toMatchObject({source:documentPin(doc),require_confirmed_review:true,confirmed_review:confirmed});
});

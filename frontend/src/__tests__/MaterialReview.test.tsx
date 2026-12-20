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
vi.mock("../api/core",()=>({coreCommand:bridge}));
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
async function mount(editor = false, pause?:Promise<void>) {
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
    ? <MaterialReview document={doc} disabled={false}/>
    : <OpenMaicLocalGeneration pinnedMaterial={doc} initialGoal="理解压力" blocked={false} onBusy={vi.fn()} onOpen={vi.fn()}/>}
  </CoreWorkingStateProvider>);
  view.container.querySelector("details")!.open=true;
  return {...view,session};
}
beforeEach(()=>{bridge.mockReset();});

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

import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { JobContent } from "../components/JobContent";
import { outputReceipt } from "./fixtures/jobContentCoreFixture";

const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
vi.mock("../components/MaterialQuestionPanel",()=>({MaterialQuestionPanel:()=>null}));
const revision="a".repeat(64),text="甲\r\n同文😀\r\n同文😀";
const research={document_id:"study",version:1,content_sha256:"b".repeat(64),conclusion_id:"c1"};
const props={sourceId:"source",sourceRevision:revision,name:"test.xlsx"};
const writeCount=()=>bridge.call.mock.calls.filter(([op])=>op==="knowledge_from_transform"||op==="knowledge_from_research_transform").length;
beforeEach(()=>{vi.stubGlobal("crypto",webcrypto);bridge.call.mockReset();});
afterEach(()=>{vi.unstubAllGlobals();});

function fixture(fromResearch:boolean,mode:"get"|"lost"|"origin"|"late"|"version"="get"){
 const create=fromResearch?"knowledge_from_research_transform":"knowledge_from_transform";
 const identity={knowledge_id:"saved-id",source_id:"source",status:"candidate",anchor_id:"anchor",...(fromResearch?{research_origin:research}:{})};
 const saved={...identity,body:"我的判断",version:"knowledge-v1"};
 let gets=0;
 let finish:(()=>void)|undefined;
 bridge.call.mockImplementation(async(op:string,p:Record<string,unknown>={})=>{
  switch(op){
   case "capabilities_list":return {};
   case "source_jobs":return {source_id:"source",jobs:[{job_id:"saved",input_ref:"source",kind:"office",state:"succeeded",attempt:2}],jobs_capped:false};
   case "jobs_get":return {job_id:"saved",input_ref:"source",state:"succeeded",attempt:2,request_id:"saved-request"};
   case "job_output":return outputReceipt(p.kind,p.kind==="text"?text:p.kind==="document_structure"?"[]":"{}");
   case "job_quality":return {job_id:p.job_id,engine:"SIMULATED"};
   case "source_job_transform":return {source_id:"source",job_id:"saved",transform_id:2,raw_sha256:revision,content:text};
   case create:
    if(mode==="lost")throw Error("SIMULATED lost POST acknowledgement");
    return {...identity,raw_sha256:revision,job_id:"saved",transform_id:2};
   case "knowledge_get":
    gets++;
    if(mode==="late")return new Promise(resolve=>{finish=()=>resolve(saved);});
    if(gets===1)throw Error("SIMULATED GET failed after commit");
    if(mode==="origin")return {...saved,research_origin:{...research,version:2}};
    if(mode==="version")return {...saved,version:""};
    return saved;
   default:throw Error("Unexpected operation "+op);
  }
 });
 return {create,finish:()=>finish?.(),gets:()=>gets};
}

async function submit(){
 const quote=await screen.findByLabelText<HTMLTextAreaElement>("选择实际引文");
 quote.setSelectionRange(2,6);fireEvent.select(quote);
 fireEvent.change(screen.getByLabelText("知识候选正文"),{target:{value:"我的判断"}});
 fireEvent.click(screen.getByRole("button",{name:"创建知识候选"}));
 return quote;
}

it.each([false,true])("SIMULATED same candidate retry reads only the acknowledged ID, research=%s",async fromResearch=>{
 const f=fixture(fromResearch);const onKnowledge=vi.fn(),dirty=vi.fn();
 render(<JobContent {...props} researchOrigin={fromResearch?research:undefined} onKnowledge={onKnowledge} onDirtyChange={dirty}/>);
 await submit();
 const retry=await screen.findByRole("button",{name:"重新读取候选"});
 expect(screen.queryByRole("button",{name:"创建知识候选"})).toBeNull();
 expect(bridge.call).toHaveBeenCalledWith(f.create,{body:expect.objectContaining({quote:"同文😀",selection_start_utf16:3,selection_end_utf16:7})});
 expect(dirty.mock.calls.at(-1)).toEqual([true]);
 fireEvent.click(retry);
 fireEvent.click(await screen.findByRole("button",{name:"前往知识库审核"}));
 expect(writeCount()).toBe(1);
 expect(bridge.call.mock.calls.filter(([op])=>op==="knowledge_get")).toEqual([["knowledge_get",{id:"saved-id"}],["knowledge_get",{id:"saved-id"}]]);
 expect(onKnowledge).toHaveBeenCalledWith({knowledge_id:"saved-id",anchor_id:"anchor",source_id:"source",source_revision:revision,sha256:revision,job_id:"saved",transform_id:2,...(fromResearch?{research_origin:research}:{})});
 if(fromResearch){
  expect(screen.queryByRole("button",{name:"创建知识候选"})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"重新读取审核状态"}));
  await screen.findByRole("button",{name:"前往知识库审核"});
  expect(bridge.call.mock.calls.filter(([op])=>op==="knowledge_get").at(-1)).toEqual(["knowledge_get",{id:"saved-id"}]);
  expect(bridge.call.mock.calls.filter(([op])=>op==="knowledge_get")).toHaveLength(3);
  expect(writeCount()).toBe(1);
 }else expect(screen.getByRole("button",{name:"创建知识候选"})).toBeDisabled();
 expect(dirty.mock.calls.at(-1)).toEqual([false]);
});

it("SIMULATED a repeated quote at another position cannot redirect a pending read to a second research candidate",async()=>{
 const f=fixture(true);const dirty=vi.fn();
 render(<JobContent {...props} researchOrigin={research} onDirtyChange={dirty}/>);
 const quote=await submit();
 const retry=await screen.findByRole("button",{name:"重新读取候选"});
 quote.setSelectionRange(7,11);fireEvent.select(quote);
 fireEvent.click(retry);
 expect(await screen.findByText(/当前正文或选区变更未保存/)).toBeVisible();
 expect(writeCount()).toBe(1);expect(f.gets()).toBe(2);expect(dirty.mock.calls.at(-1)).toEqual([true]);
 expect(screen.getByLabelText("知识候选正文")).toHaveValue("我的判断");
});

it("SIMULATED missing write acknowledgement asks for an explicit check without submitting again",async()=>{
 fixture(false,"lost");render(<JobContent {...props}/>);await submit();
 fireEvent.click(await screen.findByRole("button",{name:"已核对，继续编辑"}));
 expect(screen.getByLabelText("知识候选正文")).toHaveValue("我的判断");
 expect(screen.getByRole("button",{name:"创建知识候选"})).toBeEnabled();
 expect(writeCount()).toBe(1);expect(bridge.call.mock.calls.some(([op])=>op==="knowledge_get")).toBe(false);
});

it.each(["origin","version"] as const)("SIMULATED invalid %s on repeated read keeps the input and original read-only action",async mode=>{
 const f=fixture(true,mode);render(<JobContent {...props} researchOrigin={research}/>);await submit();
 fireEvent.click(await screen.findByRole("button",{name:"重新读取候选"}));
 await waitFor(()=>expect(f.gets()).toBe(2));
 expect(await screen.findByText(/候选读回未确认/)).toBeVisible();
 expect(screen.queryByRole("button",{name:"前往知识库审核"})).toBeNull();
 expect(screen.queryByRole("button",{name:"创建知识候选"})).toBeNull();expect(writeCount()).toBe(1);
});

it.each(["version","conclusion","source"] as const)("SIMULATED late read cannot publish after changing %s",async field=>{
 const f=fixture(true,"late");const ui=render(<JobContent {...props} researchOrigin={research}/>);
 await submit();await waitFor(()=>expect(f.gets()).toBe(1));
 const origin=field==="version"?{...research,version:2}:field==="conclusion"?{...research,conclusion_id:"other"}:research;
 ui.rerender(<JobContent {...props} sourceRevision={field==="source"?"c".repeat(64):revision} researchOrigin={origin}/>);
 await act(async()=>{f.finish();});
 expect(screen.queryByRole("button",{name:"前往知识库审核"})).toBeNull();
 expect(screen.queryByRole("button",{name:"重新读取候选"})).toBeNull();expect(writeCount()).toBe(1);
});

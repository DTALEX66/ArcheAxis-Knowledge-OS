import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { GlobalObjectSearch } from "../components/GlobalObjectSearch";

const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const hash="a".repeat(64);
const found={documents:[{document_id:"fixed-document",title:"温度资料",head:"具体内容",version:3,content_sha256:hash}],document_count:1,
  items:[],count:0,transforms:[{transform_id:1,source_id:"fixed-original",engine:"srt",head:"温度字幕"}],transform_count:1};
const resultName="提取文本 · 温度字幕";
beforeEach(()=>{bridge.call.mockReset();});

const scope={workspace_id:"demo",restore_epoch:"initial"};
const directory={...scope,total:0,items:[],next_cursor:null};
async function loadResults() {
  fireEvent.click(screen.getByRole("button",{name:"搜索本地内容"}));
  return await screen.findByRole("button",{name:resultName});
}

it("blocks result activation during same-query IME composition, then permits explicit selection again",async()=>{
  bridge.call.mockImplementation(async(op:string)=>op==="search"?found:op==="ui_state_read"?scope:op==="personal_resources_query"?directory:{source_id:"fixed-original",sha256:hash});
  const open=vi.fn(),view=render(<GlobalObjectSearch query="温度" onOpen={open}/>);
  const result=await loadResults();
  view.rerender(<GlobalObjectSearch query="温度" composing onOpen={open}/>);
  expect(result).toBeDisabled();
  fireEvent.click(result);
  expect(open).not.toHaveBeenCalled();
  view.rerender(<GlobalObjectSearch query="温度" onOpen={open}/>);
  expect(result).toBeEnabled();
  fireEvent.click(result);
  await act(async()=>{});
  expect(open).toHaveBeenCalledTimes(1);expect(open).toHaveBeenCalledWith({kind:"source",source_id:"fixed-original",sha256:hash},undefined);
});

it("does not let a pending original read interrupt the next IME composition, even when it ends with the same text",async()=>{
  let resolveOld!:(value:unknown)=>void;
  let reads=0;
  bridge.call.mockImplementation((op:string)=>{
    if(op==="search")return Promise.resolve(found);
    if(op==="ui_state_read")return Promise.resolve(scope);
    if(op==="personal_resources_query")return Promise.resolve(directory);
    expect(op).toBe("source_original");
    if(++reads===1)return new Promise(resolve=>{resolveOld=resolve;});
    return Promise.resolve({source_id:"fixed-original",sha256:hash});
  });
  const open=vi.fn(),view=render(<GlobalObjectSearch query="温度" onOpen={open}/>);
  const result=await loadResults();
  fireEvent.click(result);
  expect(bridge.call).toHaveBeenCalledWith("source_original",{source_id:"fixed-original"});
  view.rerender(<GlobalObjectSearch query="温度" composing onOpen={open}/>);
  view.rerender(<GlobalObjectSearch query="温度" onOpen={open}/>);
  await act(async()=>resolveOld({source_id:"fixed-original",sha256:hash}));
  expect(open).not.toHaveBeenCalled();
  expect(result).toBeEnabled();
  fireEvent.click(result);
  await act(async()=>{});
  expect(open).toHaveBeenCalledTimes(1);expect(open).toHaveBeenCalledWith({kind:"source",source_id:"fixed-original",sha256:hash},undefined);
});

it("discards an already-started text search when composition begins before the query string changes",async()=>{
  let resolveOld!:(value:unknown)=>void;
  bridge.call.mockImplementation((op:string)=>op==="search"?new Promise(resolve=>{resolveOld=resolve;}):Promise.resolve({sources:[]}));
  const view=render(<GlobalObjectSearch query="温度" onOpen={vi.fn()}/>);
  fireEvent.click(screen.getByRole("button",{name:"搜索本地内容"}));
  view.rerender(<GlobalObjectSearch query="温度" composing onOpen={vi.fn()}/>);
  view.rerender(<GlobalObjectSearch query="温度" onOpen={vi.fn()}/>);
  await act(async()=>resolveOld(found));
  expect(screen.queryByRole("button",{name:resultName})).not.toBeInTheDocument();
  expect(screen.getByRole("button",{name:"搜索本地内容"})).toBeEnabled();
});

it("invalidates a pending semantic result open on same-query composition; a fresh selection retains fixed knowledge identity",async()=>{
  const candidate={knowledge_id:"knowledge-fixed",knowledge_version:"knowledge-fixed",body:"温度校准知识",anchor_id:"anchor-fixed",source_id:"source-fixed",source_revision:hash};
  let resolveOld!:(value:unknown)=>void;let reads=0;
  bridge.call.mockImplementation((op:string)=>{
    if(op==="model_configuration_get")return Promise.resolve({revision:0});
    if(op==="semantic_search")return Promise.resolve({status:"PARTIAL",candidate_count:1,candidates:[candidate],embedding:{complete:true,rank:[{knowledge_id:candidate.knowledge_id}]},reranker:{complete:false,rank:[]}});
    if(++reads===1)return new Promise(resolve=>{resolveOld=resolve;});
    return Promise.resolve(candidate);
  });
  const open=vi.fn(),view=render(<GlobalObjectSearch query="温度" onOpen={open}/>);
  fireEvent.click(screen.getByRole("button",{name:"语义搜索已接受知识"}));
  const result=await screen.findByRole("button",{name:candidate.body});
  fireEvent.click(result);
  view.rerender(<GlobalObjectSearch query="温度" composing onOpen={open}/>);
  view.rerender(<GlobalObjectSearch query="温度" onOpen={open}/>);
  await act(async()=>resolveOld(candidate));
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(result);
  await act(async()=>{});
  expect(open).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith({kind:"knowledge",knowledge_id:candidate.knowledge_version});
});

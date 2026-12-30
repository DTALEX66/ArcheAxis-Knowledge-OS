import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GlobalObjectSearch } from "../components/GlobalObjectSearch";
import { CommandPalette } from "../components/CommandPalette";
const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const sha="a".repeat(64);
const legacyConfig={revision:0};
const found={items:[{knowledge_id:"kn-fixed",status:"candidate",active:false,head:"中文知识"}],count:1,
  transforms:[{transform_id:7,source_id:"source-fixed",engine:"text",head:"中文提取"}],transform_count:1,
  documents:[{document_id:"document-fixed",title:"中文笔记",head:"内容",version:3,content_sha256:sha}],document_count:1};
beforeEach(()=>{bridge.call.mockReset();});
it("SIMULATED: opens exact document version/SHA and immutable knowledge identity using Core search",async()=>{
  bridge.call.mockResolvedValue(found);const open=vi.fn();render(<GlobalObjectSearch query="中文" onOpen={open}/>);
  const user=userEvent.setup();await user.click(screen.getByRole("button",{name:"搜索本地内容"}));
  await user.click(await screen.findByRole("button",{name:"文档 · 中文笔记 · v3"}));
  expect(open).toHaveBeenLastCalledWith({kind:"document",document_id:"document-fixed",version:3},sha);
  await user.click(screen.getByRole("button",{name:"知识 · 中文知识"}));
  expect(open).toHaveBeenLastCalledWith({kind:"knowledge",knowledge_id:"kn-fixed"},undefined);
  expect(bridge.call).toHaveBeenCalledWith("search",{q:"中文",active_only:false});
  expect(bridge.call.mock.calls.some(([op])=>op==="machine_answer")).toBe(false);
});
it("resolves extracted text to its actual original source SHA without inventing an anchor",async()=>{
  bridge.call.mockImplementation(async(op:string)=>op==="search"?found:{source_id:"source-fixed",sha256:sha});
  const open=vi.fn();render(<GlobalObjectSearch query="中文" onOpen={open}/>);const user=userEvent.setup();
  await user.click(screen.getByRole("button",{name:"搜索本地内容"}));await user.click(await screen.findByRole("button",{name:"提取文本 · 中文提取"}));
  expect(open).toHaveBeenCalledWith({kind:"source",source_id:"source-fixed",sha256:sha},undefined);
  expect(bridge.call).toHaveBeenCalledWith("source_original",{source_id:"source-fixed"});
});
it("never navigates a source identity mismatch",async()=>{
  bridge.call.mockImplementation(async(op:string)=>op==="search"?found:{source_id:"wrong",sha256:sha});
  const open=vi.fn();render(<GlobalObjectSearch query="中文" onOpen={open}/>);const user=userEvent.setup();
  await user.click(screen.getByRole("button",{name:"搜索本地内容"}));await user.click(await screen.findByRole("button",{name:"提取文本 · 中文提取"}));
  await screen.findByRole("alert");expect(open).not.toHaveBeenCalled();
});
it("does not turn unavailable or incompatible search into zero results",async()=>{
  bridge.call.mockRejectedValue(new Error("offline"));render(<GlobalObjectSearch query="中文" onOpen={()=>{}}/>);const user=userEvent.setup();
  await user.click(screen.getByRole("button",{name:"搜索本地内容"}));await screen.findByRole("alert");
  expect(screen.queryByText(/0 个对象结果/)).not.toBeInTheDocument();
  bridge.call.mockResolvedValue({...found,document_count:2});await user.click(screen.getByRole("button",{name:"搜索本地内容"}));
  await screen.findByRole("alert");expect(screen.queryByRole("button",{name:"文档 · 中文笔记 · v3"})).not.toBeInTheDocument();
});
it("rejects stale results after query changes and respects composition and UTF-8 bounds",async()=>{
  let finish!:(value:unknown)=>void;bridge.call.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  const view=render(<GlobalObjectSearch query="旧" onOpen={()=>{}}/>);
  fireEvent.click(screen.getByRole("button",{name:"搜索本地内容"}));view.rerender(<GlobalObjectSearch query="新" composing onOpen={()=>{}}/>);
  await act(async()=>finish(found));expect(screen.queryByRole("button",{name:"文档 · 中文笔记 · v3"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"搜索本地内容"}));expect(bridge.call).toHaveBeenCalledTimes(1);
  view.rerender(<GlobalObjectSearch query={"中".repeat(171)} onOpen={()=>{}}/>);
  fireEvent.click(screen.getByRole("button",{name:"搜索本地内容"}));await screen.findByRole("alert");expect(bridge.call).toHaveBeenCalledTimes(1);
});
it("mounts actual content search in the global command and closes after opening the selected object",async()=>{
  bridge.call.mockResolvedValue(found);const open=vi.fn();render(<CommandPalette onNavigate={()=>{}} onOpenObject={open}/>);
  const user=userEvent.setup();await user.click(screen.getByRole("button",{name:"打开全局命令"}));
  await user.type(screen.getByRole("searchbox"),"中文");await user.click(screen.getByRole("button",{name:"搜索本地内容"}));
  await user.click(await screen.findByRole("button",{name:"文档 · 中文笔记 · v3"}));
  expect(open).toHaveBeenCalledWith({kind:"document",document_id:"document-fixed",version:3},sha);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

const semanticCandidate = {
  knowledge_id: "knowledge_fixed", knowledge_version: "knowledge_fixed",
  body: "固定的温度校准知识", status: "accepted", receipt_hash: sha, anchor_id: "anchor_original",
  source_id: "source_original", source_revision: sha, current_source_revision: sha,
};
const semanticRank = {
  knowledge_id: semanticCandidate.knowledge_id, knowledge_version: semanticCandidate.knowledge_version,
  anchor_id: semanticCandidate.anchor_id, source_id: semanticCandidate.source_id,
  source_revision: semanticCandidate.source_revision, score: 0.75,
};
const noRank = { complete: false, rank: [] };
const baseSemantic = { q: "温度", schema: "archeaxis.semantic-search/v1", candidate_count: 1,
  candidates: [semanticCandidate], index_persisted: false };
const selectedKnowledge = {
  knowledge_id: semanticCandidate.knowledge_id, body: semanticCandidate.body,
  anchor_id: semanticCandidate.anchor_id, source_id: semanticCandidate.source_id,
};

it("runs semantic query only by explicit click and opens its exact saved knowledge", async () => {
  bridge.call.mockImplementation(async(op:string) => {
    if(op==="model_configuration_get")return legacyConfig;
    if(op==="semantic_search")return {...baseSemantic,status:"AVAILABLE",complete:true,
      embedding:{complete:true,rank:[semanticRank]},
      reranker:{complete:true,rank:[{...semanticRank,yes_logprob:-0.25,no_logprob:-2,reasoning_tokens:0}]}};
    if(op==="knowledge_get")return selectedKnowledge;
    throw new Error(op);
  });
  const open = vi.fn();
  render(<GlobalObjectSearch query=" 温度 " onOpen={open}/>);
  expect(bridge.call).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"语义搜索已接受知识"}));
  expect(await screen.findByText("按重排结果显示 1 / 1 条知识。")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:semanticCandidate.body}));
  await act(async()=>{});
  expect(bridge.call.mock.calls).toEqual([
    ["model_configuration_get"],
    ["semantic_search",{body:{q:"温度"}}],
    ["knowledge_get",{id:semanticCandidate.knowledge_id}],
  ]);
  expect(open).toHaveBeenCalledWith({kind:"knowledge",knowledge_id:semanticCandidate.knowledge_version});
});

it("labels partial vector ranking and refuses mismatched saved knowledge", async () => {
  bridge.call.mockImplementation(async(op:string) => op==="model_configuration_get"?legacyConfig:op==="semantic_search"
    ? {...baseSemantic,status:"PARTIAL",complete:false,embedding:{complete:true,rank:[semanticRank]},reranker:noRank}
    : {...selectedKnowledge,anchor_id:"other_anchor"});
  const open = vi.fn();
  render(<GlobalObjectSearch query="温度" onOpen={open}/>);
  fireEvent.click(screen.getByRole("button",{name:"语义搜索已接受知识"}));
  expect(await screen.findByText("语义查询部分可用。按向量相似度显示 1 / 1 条知识。")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:semanticCandidate.body}));
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(open).not.toHaveBeenCalled();
});

it("uses the classifier only after a verified legacy search and explicit choice", async () => {
  bridge.call.mockImplementation(async(op)=>op==="model_configuration_get"?legacyConfig:{
    ...baseSemantic,status:"PARTIAL",complete:false,embedding:noRank,
    reranker:{complete:true,protocol:"qwen-classifier-pooled-yes/v1",
      rank:[{...semanticRank,score_kind:"qwen-classifier-pooled-yes/v1"}]},
  });
  render(<GlobalObjectSearch query="温度" onOpen={()=>{}}/>);
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"语义搜索已接受知识"}));
  const classifier=await screen.findByRole("checkbox",{name:/使用本机分类重排/});
  expect(classifier).not.toBeChecked();
  await screen.findByText("语义查询部分可用。按重排结果显示 1 / 1 条知识。");
  fireEvent.click(classifier);
  fireEvent.click(screen.getByRole("button",{name:"语义搜索已接受知识"}));
  await screen.findByText("语义查询部分可用。按重排结果显示 1 / 1 条知识。");
  expect(bridge.call).toHaveBeenCalledTimes(4);
  expect(bridge.call).toHaveBeenLastCalledWith("semantic_search",{body:{q:"温度",reranker:"local-classifier"}});
});

it.each([
  ["UNAVAILABLE",baseSemantic,"本机语义模型或排序服务暂不可用。仍可按文字搜索。"],
  ["EMPTY",{...baseSemantic,candidate_count:0,candidates:[]},"工作区暂无已接受的知识。可以按文字搜索资料。"],
])("distinguishes %s and retains ordinary search", async (status,receipt,message) => {
  bridge.call.mockImplementation(async(op:string) => op==="model_configuration_get"?legacyConfig:op==="semantic_search"
    ? {...receipt,status,complete:false,embedding:noRank,reranker:noRank}
    : found);
  render(<GlobalObjectSearch query="温度" onOpen={()=>{}}/>);
  fireEvent.click(screen.getByRole("button",{name:"语义搜索已接受知识"}));
  expect(await screen.findByText(message)).toBeInTheDocument();
  expect(screen.queryByRole("list",{name:"本地语义搜索结果"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"搜索本地内容"}));
  expect(await screen.findByRole("button",{name:"文档 · 中文笔记 · v3"})).toBeInTheDocument();
  expect(bridge.call).toHaveBeenCalledWith("search",{q:"温度",active_only:false});
});

it("ignores late semantic results when query composition changes", async () => {
  let finish!:(result:unknown)=>void;
  bridge.call.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  const view=render(<GlobalObjectSearch query="温度" onOpen={()=>{}}/>);
  fireEvent.click(screen.getByRole("button",{name:"语义搜索已接受知识"}));
  view.rerender(<GlobalObjectSearch query="校准" composing onOpen={()=>{}}/>);
  await act(async()=>finish({...baseSemantic,status:"PARTIAL",complete:false,
    embedding:{complete:true,rank:[semanticRank]},reranker:noRank}));
  expect(screen.getByRole("button",{name:"语义搜索已接受知识"})).toBeDisabled();
  expect(screen.queryByRole("list",{name:"本地语义搜索结果"})).not.toBeInTheDocument();
  expect(bridge.call).toHaveBeenCalledTimes(1);
});

const empty={items:[],count:0,documents:[],document_count:0,transforms:[],transform_count:0};
const scope={workspace_id:"demo",restore_epoch:"epoch-1"};
const source={pin:{kind:"source",id:"new-id",revision:sha},title:"观测.TXT",current:true,
 source_id:"new-id",source_revision:sha,permissions:{read:true},library:"materials"};
const page={...scope,total:1,next_cursor:null,items:[source]};

it("queries the authorized source index by name and binds an unparsed file to its original hash",async()=>{
 bridge.call.mockImplementation(async op=>op==="search"?empty:op==="ui_state_read"?scope:page);
 const open=vi.fn();
 render(<GlobalObjectSearch query=".txt" onOpen={open}/>);
 fireEvent.click(screen.getByRole("button",{name:"搜索本地内容"}));
 fireEvent.click(await screen.findByRole("button",{name:"原件 · 观测.TXT"}));
 expect(bridge.call).toHaveBeenCalledWith("personal_resources_query",{body:{...scope,sort:"updated_desc",limit:24,
   cursor:null,filter:{kind:"source",library:"materials",q:".txt"}}});
 expect(open).toHaveBeenCalledWith({kind:"source",source_id:"new-id",sha256:sha},undefined);
 expect(screen.queryByText(/文件名检索不完整/)).toBeNull();
});
it.each([{...page,restore_epoch:"other"},{...page,items:[{...source,source_revision:"malformed"}]},
 {...page,items:[{...source,permissions:{read:false}}]}])("does not open or silently bypass a mismatched file page",async bad=>{
 bridge.call.mockImplementation(async op=>op==="search"?empty:op==="ui_state_read"?scope:bad);
 render(<GlobalObjectSearch query=".txt" onOpen={vi.fn()}/>);
 fireEvent.click(screen.getByRole("button",{name:"搜索本地内容"}));
 expect(await screen.findByText(/文件名检索不完整/)).toBeVisible();
 expect(screen.queryByText("原件 · 观测.TXT")).toBeNull();
 expect(screen.queryByText(/0 个对象结果/)).toBeNull();
 expect(bridge.call.mock.calls.map(([op])=>op)).not.toContain("sources_list");
});
it("moves through live local results without changing the saved text or invoking a navigation command",async()=>{
 bridge.call.mockImplementation(async op=>op==="search"?found:op==="ui_state_read"?scope:page);
 const open=vi.fn(),navigate=vi.fn(),user=userEvent.setup();
 render(<CommandPalette onNavigate={navigate} onOpenObject={open}/>);
 await user.click(screen.getByRole("button",{name:"打开全局命令"}));
 const input=screen.getByRole("searchbox");
 await user.type(input,"观测{Enter}");
 const first=await screen.findByRole("button",{name:"文档 · 中文笔记 · v3"});
 await user.keyboard("{ArrowDown}");expect(first).toHaveFocus();
 await user.keyboard("{ArrowUp}");expect(input).toHaveFocus();
 await user.keyboard("{ArrowDown}{End}");
 expect(screen.getByRole("button",{name:"原件 · 观测.TXT"})).toHaveFocus();
 await user.keyboard("{Home}{Enter}");
 expect(open).toHaveBeenCalledWith({kind:"document",document_id:"document-fixed",version:3},sha);
 expect(navigate).not.toHaveBeenCalled();
});

const configured={revision:2,workspace_id:"a".repeat(32),restore_epoch:"initial",
  bindings:[{purpose:"embedding",lane:"fast",profile_id:"vector"},{purpose:"rerank",lane:"deep",profile_id:"ranking"}],
  profiles:{vector:{model:"user-vector"},ranking:{model:"user-ranker"}}};
const selection={workspace_id:configured.workspace_id,restore_epoch:"initial",revision:2,lane:"fast"};
const modelBindings={embedding:{profile_id:"vector",model:"user-vector"},rerank:null};
it("uses the saved quick retrieval lane and rejects legacy model selection",async()=>{
  bridge.call.mockImplementation(async(op)=>op==="model_configuration_get"?configured:
    {...baseSemantic,status:"PARTIAL",complete:false,embedding:{complete:true,rank:[semanticRank]},reranker:noRank,
      model_selection:selection,model_bindings:modelBindings});
  render(<GlobalObjectSearch query="温度" onOpen={()=>{}}/>);
  fireEvent.click(screen.getByRole("button",{name:"语义搜索已接受知识"}));
  await screen.findByText(/按向量相似度显示/);
  expect(bridge.call.mock.calls).toEqual([["model_configuration_get"],["semantic_search",{body:{q:"温度",model_selection:selection}}]]);
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
});
it.each([{...configured,bindings:[]},{...configured,routing:{main_models:[],rules:[{purpose:"embedding",lane:"fast",assignment:"disabled"}]}}])(
  "does not run legacy search when configured retrieval is unbound or disabled",async cfg=>{
  bridge.call.mockResolvedValue(cfg);
  render(<GlobalObjectSearch query="温度" onOpen={()=>{}}/>);
  fireEvent.click(screen.getByRole("button",{name:"语义搜索已接受知识"}));
  await screen.findByText(/快速检索模型未配置或已禁用/);
  expect(bridge.call.mock.calls).toEqual([["model_configuration_get"]]);
});
it("does not display mismatched configured search receipt",async()=>{
  bridge.call.mockImplementation(async(op)=>op==="model_configuration_get"?configured:
    {...baseSemantic,status:"PARTIAL",complete:false,embedding:{complete:true,rank:[semanticRank]},reranker:noRank,
      model_selection:selection,model_bindings:{...modelBindings,embedding:{profile_id:"other",model:"other"}}});
  render(<GlobalObjectSearch query="温度" onOpen={()=>{}}/>);
  fireEvent.click(screen.getByRole("button",{name:"语义搜索已接受知识"}));
  await screen.findByRole("alert");
  expect(screen.queryByRole("button",{name:semanticCandidate.body})).not.toBeInTheDocument();
});

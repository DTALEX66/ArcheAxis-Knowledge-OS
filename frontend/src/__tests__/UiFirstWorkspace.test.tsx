import { projectCoreReading } from "../presentation/readingPlace";
import {useLayoutEffect,type ReactNode} from "react";
import {CoreReadingPlaceProvider,useCoreReadingPlace} from "../presentation/useCoreReadingPlace";
import {decodeReading} from "../presentation/coreReadingPlace";
import {getLearningItemButton} from "../test/learningQueue";
import { CommandPalette } from "../components/CommandPalette";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CanonicalWorkspaceSpace } from "../spaces/CanonicalWorkspaceSpace";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";
import { CoreWorkingStateSession, type WorkingRead } from "../presentation/coreWorkingState";
import { resolveNavigationHash } from "../presentation/navigation";
import { UI_PAGES } from "../presentation/uiPages";
const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
afterEach(()=>{cleanup();bridge.call.mockReset();});
const readingScope={workspace_id:"e".repeat(32),restore_epoch:"initial"};
function Scope({children}:{children:ReactNode}){
  const session=useCoreReadingPlace()?.session;
  useLayoutEffect(()=>{session?.setScope(readingScope);},[session]);
  return children;
}
describe("UI-first real object entry",()=>{
  it("returns focus to the citation trigger on Escape and closes when focus leaves",async()=>{
    const sha="a".repeat(64);
    bridge.call.mockImplementation(async(op:string)=>({
      documents_list:{documents:[]},learning_items:{items:[]},
      sources_list:{sources:[{source_id:"s",sha256:sha,source_revision:sha,original_name:"focus.txt"}]},
    }[op]));
    const read=vi.fn(()=>true);
    render(<CanonicalWorkspaceSpace onNavigate={vi.fn()} onReadSource={read}/>);
    const trigger=await screen.findByRole("button",{name:"查找已保存引文"});
    const header=within(screen.getByRole("group",{name:"工作台概览"}));
    expect(header.queryByRole("button",{name:"查找文档"})).toBeNull();
    expect(screen.queryByRole("button",{name:"查找文档"})).toBeNull();
    const search=screen.getByRole("searchbox");
    search.focus();
    fireEvent.change(search,{target:{value:"本地"}});
    fireEvent.keyDown(search,{key:"Escape"});
    expect(search).toHaveValue("");
    expect(search).toHaveFocus();
    const list=within(screen.getByLabelText("手动引文回链"));
    trigger.focus();
    fireEvent.click(trigger);
    const row=await list.findByRole("button",{name:"focus.txt"});
    row.focus();
    fireEvent.keyDown(row,{key:"Escape"});
    expect(trigger).toHaveAttribute("aria-expanded","false");
    expect(trigger).toHaveFocus();
    fireEvent.click(trigger);
    const again=await list.findByRole("button",{name:"focus.txt"});
    fireEvent.blur(again,{relatedTarget:search});
    expect(trigger).toHaveAttribute("aria-expanded","false");
    expect(read).not.toHaveBeenCalled();
  });
  it("only routes a confirmed empty library to first import",async()=>{
    const navigate=vi.fn();
    bridge.call.mockImplementation(async(op:string)=>({
      documents_list:{documents:[]},learning_items:{items:[]},sources_list:{sources:[]},
      reading_place_read:{...readingScope,revision:0,status:"empty",place:null,saved_at:null,locator:null},
    }[op]));
    const server:WorkingRead={schema:"archeaxis.ui-working-state/v1",workspace_id:"e".repeat(32),restore_epoch:"initial",state_revision:0,state:{drafts:{},opened_documents:[],active_document:null,page_id:"01",pending_original:null},draft_digests:{},pending_document_id:null,recovery_candidates:null,recovery_requires_confirmation:false};
    const session=new CoreWorkingStateSession({read:async()=>structuredClone(server),write:vi.fn(),clearSaved:vi.fn(),recover:vi.fn()});
    await session.load();
    render(<CoreWorkingStateProvider session={session}><CoreReadingPlaceProvider><Scope><CanonicalWorkspaceSpace onNavigate={navigate} onReadSource={()=>true}/></Scope></CoreReadingPlaceProvider></CoreWorkingStateProvider>);
    const next=within(await screen.findByRole("region",{name:"开启你的知识空间"}));
    expect(screen.queryByText("接续阅读")).toBeNull();
    expect(screen.queryByRole("region",{name:"接续阅读"})).toBeNull();
    expect(screen.getAllByRole("button",{name:/^导入(第一份资料|资料|文件)$/})).toHaveLength(1);
    const search=next.getByRole("searchbox",{name:"搜索本地知识与资料"});
    const start=next.getByRole("button",{name:"导入资料"});
    expect(next.queryByRole("button",{name:/知识笔记|继续学习|学习课堂/})).toBeNull();
    expect(screen.queryByLabelText("工作台快捷任务")).toBeNull();
    const form=next.getByRole("search");
    expect(search.parentElement).toBe(form);
    expect(start.parentElement).toBe(form);
    expect(start).toHaveAttribute("type","button");
    expect(form).toHaveClass("home-search-bar");
    expect(form.querySelector("form, .stitch-workbench-search, [aria-expanded]")).toBeNull();
    search.focus();
    expect(search).toHaveFocus();
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(start);
    expect(navigate).toHaveBeenCalledWith("intake");
    expect(next.queryByRole("button",{name:"打开资料库"})).toBeNull();
  });
  it("retains a revision and paragraph independently of original-file membership",async()=>{
    const scope={workspace_id:"test-pin",restore_epoch:"epoch"};
    const pin={kind:"document" as const,document_id:"B",version:1,block_id:"block2",paragraph:2,content_sha256:"c".repeat(64)};
    bridge.call.mockResolvedValue({...pin,title:"B 观测记录",blocks:[
      {kind:"paragraph",block_id:"block1",text_projection:"第一段"},
      {kind:"paragraph",block_id:pin.block_id,text_projection:"第二段"},
    ]});
    const {paragraph,...place}=pin;
    const wire={...scope,revision:1,status:"resumable",place,saved_at:"2026-12-19T10:00:00Z",locator:{type:"paragraph",paragraph,block_id:pin.block_id}};
    expect((await projectCoreReading(decodeReading(wire,scope))).document).toEqual(pin);
    expect(()=>decodeReading(wire,{...scope,restore_epoch:"other"})).toThrow();
    expect(bridge.call).toHaveBeenCalledTimes(1);
    expect(bridge.call).toHaveBeenCalledWith("document_version",{document_id:pin.document_id,version:pin.version});
    localStorage.removeItem("aaos.reading-place.v1."+JSON.stringify(["test-pin","epoch"]));
  });
  it("resumes only an explicitly chosen saved location on the matching original",async()=>{
    const sha="a".repeat(64);
    const source={source_id:"source2",sha256:sha,source_revision:sha,original_name:"orbit.srt"};
    const position=JSON.stringify({type:"time",start_ms:2500,end_ms:4500,cue_index:1,job_id:"job",attempt:1,checksum:sha,result_sha256:sha});
    const anchor={...source,anchor_id:"second",position,location_status:"located"};
    bridge.call.mockImplementation(async(op:string)=>({
      documents_list:{documents:[]},learning_items:{items:[]},sources_list:{sources:[{...source,source_id:"first"},source]},
      anchors_list:{anchors:[{...anchor,anchor_id:"old",source_revision:"b".repeat(64)},anchor]},
    }[op]));
    const read=vi.fn(()=>true);
    render(<CanonicalWorkspaceSpace onNavigate={vi.fn()} onReadSource={read}/>);
    fireEvent.click(await screen.findByRole("button",{name:"查找已保存引文"}));
    fireEvent.click((await within(screen.getByLabelText("手动引文回链")).findAllByRole("button",{name:"orbit.srt"}))[1]);
    expect(screen.queryByRole("heading",{name:"从第一份资料开始"})).toBeNull();
    expect(screen.queryByRole("button",{name:"继续阅读"})).toBeNull();
    expect(screen.queryByRole("button",{name:"打开资料库"})).toBeNull();
    expect(screen.getByRole("button",{name:"查看全部"})).toBeVisible();
    await screen.findByText(/此引文的位置无法核对/);
    expect(read).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"定位 · 字幕 2 · 00:00:02.500 – 00:00:04.500"}));
    expect(read).toHaveBeenCalledWith({source_id:source.source_id,source_revision:sha,sha256:sha,resume:{anchor_id:"second",position}});
  });
  it("SIMULATED: keeps the workbench heading, description and actions visible while loading and after an empty read", async()=>{
    let finishDocuments: (value: unknown) => void = () => { throw new Error("documents read did not start"); };
    bridge.call.mockImplementation((operation:string)=>{
      if(operation === "documents_list") return new Promise(resolve=>{finishDocuments=resolve;});
      if(operation === "learning_items") return Promise.resolve({items:[]});
      throw new Error(`Unexpected operation: ${operation}`);
    });
    const navigate=vi.fn();
    render(<CanonicalWorkspaceSpace onNavigate={navigate}/>);
    const overview=within(screen.getByRole("group",{name:"工作台概览"}));
    const expectActions=(importLabel:string)=>{
      for(const name of [importLabel,"新建笔记与阅读","查找文档"]){
        expect(overview.getByRole("button",{name})).toBeVisible();
        expect(overview.getByRole("button",{name})).toBeEnabled();
      }
    };
    expect(screen.getByRole("status")).toHaveTextContent("正在读取本地工作区");
    expect(overview.getByRole("heading",{name:"今日工作台"})).toBeVisible();
    expect(screen.queryByRole("button",{name:"继续阅读"})).toBeNull();
    expectActions("导入资料");
    fireEvent.click(overview.getByRole("button",{name:"导入资料"}));
    expect(navigate).toHaveBeenLastCalledWith("intake");

    finishDocuments({documents:[]});
    expect(await overview.findByRole("heading",{name:"今日工作台"})).toBeVisible();
    await waitFor(()=>expect(screen.queryByText("正在读取本地工作区…")).toBeNull());
    expectActions("导入资料");
    fireEvent.click(overview.getByRole("button",{name:"导入资料"}));
    expect(navigate.mock.calls).toEqual([["intake"],["intake"]]);
  });
  it("keeps the last due task reachable in the workbench pane",async()=>{
    const items=Array.from({length:8},(_,i)=>({item_key:"due_"+i,next_review:"2020-01-0"+(i+1)+"T00:00:00Z"}));
    bridge.call.mockImplementation(async(op:string)=>({
      documents_list:{documents:[]},learning_items:{items:[...items].reverse()},sources_list:{sources:[]}
    }[op]));
    const review=vi.fn();
    render(<CanonicalWorkspaceSpace onReadSource={()=>true} onNavigate={vi.fn()} onReviewItem={review}/>);
    const plan=within(screen.getByLabelText("今天接着做"));
    await plan.findByText(/8 个已到期/);
    const tasks=plan.getAllByRole("listitem");
    expect(tasks).toHaveLength(8);
    fireEvent.click(within(tasks[7]).getByRole("button"));
    expect(review).toHaveBeenCalledWith("due_7");
  });
  it("separates the saved snapshot total from the filter's loaded document count",async()=>{
    bridge.call.mockImplementation(async(op:string)=>({
      documents_list:{documents:[{document_id:"first_doc",title:"首篇文档",version:1}],snapshot_count:508,next_cursor:"more"},
      learning_items:{items:[]},sources_list:{sources:[]}
    }[op]));
    render(<CanonicalWorkspaceSpace onNavigate={vi.fn()} onReadSource={()=>true} onOpenDocument={vi.fn()}/>);
    const plan=within(screen.getByLabelText("今天接着做"));
    const recent=within(screen.getByRole("region",{name:"最近资料列表"}));
    expect(plan.queryByText(/已保存文档/)).toBeNull();
    fireEvent.click(await recent.findByText("已保存文档 · 508 篇"));
    expect(recent.getByText("已加载 1 篇 · 匹配 1 篇")).toBeVisible();
    expect(recent.getByRole("button",{name:"全部资料 →"})).toBeEnabled();
  });
  it("keeps the real desktop review visible and discloses the saved documents without a duplicate route", async()=>{
    bridge.call.mockImplementation(async(op:string)=>({
      documents_list:{documents:[{document_id:"kept_doc",title:"保留文档",version:2,source_id:null,source_revision:null,content_sha256:"hash"}]},
      learning_items:{items:[{item_key:"due_item",next_review:"2020-01-01T00:00:00Z"}]}, sources_list:{sources:[]}
    }[op]));
    const navigate=vi.fn(),open=vi.fn(),review=vi.fn();
    render(<CanonicalWorkspaceSpace onNavigate={navigate} onReadSource={()=>true} onOpenDocument={open} onReviewItem={review}/>);
    const plan=within(screen.getByLabelText("今天接着做"));
    const recent=within(screen.getByRole("region",{name:"最近资料列表"}));
    const disclosure=await recent.findByText("已保存文档 · 1 篇");
    expect(plan.queryByText(/已保存文档/)).toBeNull();
    expect(recent.getAllByText("已保存文档 · 1 篇")).toHaveLength(1);
    expect(disclosure.closest("details")).not.toHaveAttribute("open");
    fireEvent.click(getLearningItemButton("due_item"));expect(review).toHaveBeenCalledWith("due_item");
    fireEvent.click(disclosure);expect(disclosure.closest("details")).toHaveAttribute("open");
    fireEvent.click(recent.getByRole("button",{name:"保留文档 独立文档 第 2 版"}));expect(open).toHaveBeenCalledWith("kept_doc");
  });
  it("P01 keeps the pending review status independent of loaded saved documents",async()=>{
    let finish!:(value:unknown)=>void;
    bridge.call.mockImplementation((op:string)=>{
      if(op==="documents_list")return Promise.resolve({documents:[{document_id:"doc_only",title:"已存文档",version:1}],snapshot_count:1,next_cursor:null});
      if(op==="learning_items")return new Promise(resolve=>{finish=resolve});
      if(op==="sources_list")return Promise.resolve({sources:[]});
      return Promise.resolve({});
    });
    render(<CanonicalWorkspaceSpace onNavigate={vi.fn()} onReadSource={()=>true} onOpenDocument={vi.fn()}/>);
    const recent=within(screen.getByRole("region",{name:"最近资料列表"}));
    await recent.findByText("已保存文档 · 1 篇");
    const plan=within(screen.getByLabelText("今天接着做"));
    expect(plan.getByText("正在读取工作区安排…")).toBeVisible();
    expect(plan.queryByText(/已保存文档/)).toBeNull();
    expect(plan.queryByText("今天暂无待办。")).toBeNull();
    finish({items:[]});
    expect(await plan.findByText("今天暂无待办。")).toBeVisible();
    expect(recent.getAllByText("已保存文档 · 1 篇")).toHaveLength(1);
  });
  it("SIMULATED: Stitch workbench preserves real object callbacks and uses the shared companion without a home conversation request", async()=>{
    bridge.call.mockImplementation(async(operation:string)=>operation==="documents_list"?{documents:[{document_id:"kept_doc",title:"保留文档",version:2,source_id:null,source_revision:null,content_sha256:"hash"}]}:{items:[{item_key:"due_item",next_review:"2020-01-01T00:00:00Z"}]});
    const navigate=vi.fn(),open=vi.fn(),review=vi.fn();
    render(<div className="cabin-shell" data-navigation-appearance="top"><CanonicalWorkspaceSpace onNavigate={navigate} onOpenDocument={open} onReviewItem={review}/></div>);
    fireEvent.click(await screen.findByRole("button",{name:"保留文档 独立文档 第 2 版"}));expect(open).toHaveBeenCalledWith("kept_doc");
    expect(getLearningItemButton("due_item")).toHaveTextContent("学习项目");
    fireEvent.click(getLearningItemButton("due_item"));expect(review).toHaveBeenCalledWith("due_item");
    fireEvent.click(screen.getByRole("button",{name:"导入资料"}));expect(navigate).toHaveBeenLastCalledWith("intake");
    fireEvent.click(screen.getByRole("button",{name:/查看全部学习条目/}));expect(navigate).toHaveBeenLastCalledWith("learning");
    fireEvent.click(screen.getByRole("button",{name:"查找文档"}));
    expect(screen.getByRole("searchbox")).toHaveFocus();
    const search = screen.getByRole("button",{name:"查找文档"});
    expect(search).toHaveAttribute("aria-expanded","true");
    expect(document.getElementById(search.getAttribute("aria-controls")!)).toContainElement(screen.getByRole("searchbox"));
    fireEvent.change(screen.getByRole("searchbox"),{target:{value:"继续查找"}});
    fireEvent.click(search);
    expect(search).toHaveAttribute("aria-expanded","false");
    expect(screen.queryByRole("searchbox")).toBeNull();
    fireEvent.click(search);
    expect(screen.getByRole("searchbox")).toHaveValue("继续查找");
    fireEvent.keyDown(screen.getByRole("searchbox"),{key:"Escape"});
    expect(search).toHaveFocus();
    expect(search).toHaveAttribute("aria-expanded","false");
    expect(screen.queryByText("与知知继续会话",{selector:"summary"})).toBeNull();
    expect(bridge.call.mock.calls.some(([operation])=>operation==="conversation_history")).toBe(false);
    expect(bridge.call.mock.calls.map(([operation])=>operation)).toEqual(["documents_list","learning_items"]);
  });
  it.each([false,true])("keeps local search usable after an empty retained snapshot or unrelated learning failure: %s",async(failed)=>{
    bridge.call.mockImplementation(async(operation:string)=>{
      if(operation==="documents_list")return {documents:[]};
      if(operation==="learning_items"){if(failed)throw new Error("learning unavailable");return {items:[]};}
      if(operation==="search")return {documents:[{document_id:"new_doc",title:"随后保存的笔记",head:"本地正文",version:1,source_id:null,content_sha256:"a".repeat(64)}],document_count:1};
      throw new Error(operation);
    });
    const open=vi.fn();render(<CanonicalWorkspaceSpace onNavigate={vi.fn()} onOpenDocument={open}/>);
    if(failed)await screen.findByRole("alert");else await screen.findByRole("heading",{name:"今日工作台"});
    fireEvent.click(screen.getByRole("button",{name:"查找文档"}));
    fireEvent.change(screen.getByRole("searchbox"),{target:{value:"随后保存"}});
    fireEvent.click(screen.getByRole("button",{name:"搜索文档"}));
    fireEvent.click(await screen.findByRole("button",{name:"随后保存的笔记 · 第 1 版"}));
    expect(open).toHaveBeenCalledWith("new_doc");
    expect(bridge.call).toHaveBeenCalledWith("search",{q:"随后保存",active_only:false});
  });
  it("shows the first-material entry only after a confirmed empty read and routes both real actions",async()=>{
    let finish:(value:unknown)=>void=()=>{};
    bridge.call.mockImplementation((operation:string)=>operation==="documents_list"?new Promise(resolve=>{finish=resolve;}):Promise.resolve({items:[]}));
    const navigate=vi.fn();render(<CanonicalWorkspaceSpace onNavigate={navigate}/>);
    expect(screen.getByRole("status")).toHaveTextContent("正在读取");
    finish({documents:[]});await waitFor(()=>expect(screen.queryByText("正在读取本地工作区…")).toBeNull());
    fireEvent.click(screen.getByRole("button",{name:/导入资料/}));
    fireEvent.click(screen.getByRole("button",{name:/新建笔记与阅读/}));
    expect(navigate.mock.calls).toEqual([["intake"],["library"]]);
    expect(screen.queryByText(/到期复习/)).toBeNull();
    expect(bridge.call.mock.calls.map(([operation])=>operation)).toEqual(["documents_list","learning_items"]);
  });
  it("SIMULATED: opens the returned stable document ID without a save or model call",async()=>{
    bridge.call.mockImplementation(async(operation:string)=>operation==="documents_list"?{documents:[{document_id:"doc_actual",title:"中文笔记",version:4,source_id:null,source_revision:null,content_sha256:"hash"}]}:{items:[]});
    const open=vi.fn();render(<CanonicalWorkspaceSpace onNavigate={vi.fn()} onOpenDocument={open}/>);
    fireEvent.click(await screen.findByRole("button",{name:"中文笔记 独立文档 第 4 版"}));
    expect(open).toHaveBeenCalledWith("doc_actual");
    expect(bridge.call.mock.calls.map(([operation])=>operation)).toEqual(["documents_list","learning_items"]);
  });
  it("SIMULATED: a refused Core read remains unavailable and retries instead of displaying an empty workspace",async()=>{
    bridge.call.mockRejectedValue(new Error("offline"));
    render(<CanonicalWorkspaceSpace onNavigate={vi.fn()}/>);
    expect(await screen.findAllByRole("alert")).toHaveLength(2);
    expect(screen.queryByText("还没有已保存文档，可从新建笔记开始。")).toBeNull();
    bridge.call.mockResolvedValue({documents:[],items:[]});
    fireEvent.click(screen.getByRole("button",{name:"重新读取工作区"}));
    await waitFor(()=>expect(screen.queryByRole("alert")).toBeNull());
    await screen.findByRole("heading",{name:"今日工作台"});
  });
  it("finds a new semantic page through global commands without treating its backing space as the page",async()=>{
    const onPage=vi.fn(); const onNavigate=vi.fn();
    render(<CommandPalette onNavigate={onNavigate} onPage={onPage}/>);
    fireEvent.click(screen.getByRole("button",{name:"打开全局命令"}));
    fireEvent.change(screen.getByRole("searchbox"),{target:{value:"纠正、评测与复测"}});
    fireEvent.click(await screen.findByRole("option"));
    expect(onPage).toHaveBeenCalledWith("14");
    expect(onNavigate).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });  it("keeps old hash identities while resolving every new semantic page",()=>{
    expect(resolveNavigationHash("#space=library")).toEqual({spaceId:"library",pageId:"02",capabilityId:null});
    expect(resolveNavigationHash("#home")).toEqual({spaceId:"workspace",pageId:"01",capabilityId:null});
    for(const page of UI_PAGES)expect(resolveNavigationHash(`#page=${page.id}`)).toEqual({spaceId:page.space,capabilityId:null,pageId:page.id});
    expect(resolveNavigationHash("#page=99")).toBeNull();
  });
});


it("SIMULATED due items with one shared title keep separate original callback identities",async()=>{
  const keys=[`course:${"a".repeat(64)}:artifact:${"b".repeat(64)}`,`course:${"c".repeat(64)}:artifact:${"d".repeat(64)}`];
  bridge.call.mockImplementation(async(operation:string)=>{
    if(operation==="documents_list")return {documents:[]};
    if(operation==="learning_items")return {items:keys.map(item_key=>({item_key,display_title:"同名复习主题",next_review:"2020-01-01T00:00:00Z"})),count:2};
    throw new Error(operation);
  });
  const review=vi.fn();render(<CanonicalWorkspaceSpace onNavigate={vi.fn()} onReviewItem={review}/>);
  await waitFor(()=>expect(screen.getAllByRole("button",{name:"同名复习主题"})).toHaveLength(2));
  for(const key of keys){
    const button=getLearningItemButton(key);
    expect(button).toHaveTextContent("同名复习主题");
    expect(screen.queryByRole("button",{name:key})).not.toBeInTheDocument();
    fireEvent.click(button);
  }
  expect(review.mock.calls).toEqual(keys.map(key=>[key]));
  expect(bridge.call.mock.calls.map(([operation])=>operation)).toEqual(["documents_list","learning_items"]);
});

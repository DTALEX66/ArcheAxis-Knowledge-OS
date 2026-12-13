import {getLearningItemButton} from "../test/learningQueue";
import { CommandPalette } from "../components/CommandPalette";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CanonicalWorkspaceSpace } from "../spaces/CanonicalWorkspaceSpace";
import { resolveNavigationHash } from "../presentation/navigation";
import { UI_PAGES } from "../presentation/uiPages";
const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
afterEach(()=>{cleanup();bridge.call.mockReset();});
describe("UI-first real object entry",()=>{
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
      for(const name of [importLabel,"新建笔记与阅读","查找文档","打开学习空间"]){
        expect(overview.getByRole("button",{name})).toBeVisible();
        expect(overview.getByRole("button",{name})).toBeEnabled();
      }
    };
    expect(screen.getByRole("status")).toHaveTextContent("正在读取本地工作区");
    expect(overview.getByRole("heading",{name:"今日工作台"})).toBeVisible();
    expect(overview.getByText("继续阅读已保存文档，处理已到期的复习。")).toBeVisible();
    expectActions("导入资料");
    fireEvent.click(overview.getByRole("button",{name:"导入资料"}));
    expect(navigate).toHaveBeenLastCalledWith("intake");

    finishDocuments({documents:[]});
    expect(await overview.findByRole("heading",{name:"从第一份资料开始"})).toBeVisible();
    expect(overview.getByText("导入资料，或先记下一个想法。")).toBeVisible();
    expectActions("导入第一份资料");
    fireEvent.click(overview.getByRole("button",{name:"导入第一份资料"}));
    expect(navigate.mock.calls).toEqual([["intake"],["intake"]]);
  });
  it("SIMULATED: Stitch workbench preserves real object callbacks and uses the shared companion without a home conversation request", async()=>{
    bridge.call.mockImplementation(async(operation:string)=>operation==="documents_list"?{documents:[{document_id:"kept_doc",title:"保留文档",version:2,source_id:null,source_revision:null,content_sha256:"hash"}]}:{items:[{item_key:"due_item",next_review:"2020-01-01T00:00:00Z"}]});
    const navigate=vi.fn(),open=vi.fn(),review=vi.fn();
    render(<div className="cabin-shell" data-navigation-appearance="top"><CanonicalWorkspaceSpace onNavigate={navigate} onOpenDocument={open} onReviewItem={review}/></div>);
    fireEvent.click(await screen.findByRole("button",{name:"保留文档 · 第 2 版"}));expect(open).toHaveBeenCalledWith("kept_doc");
    expect(getLearningItemButton("due_item")).toHaveTextContent("学习项目");
    fireEvent.click(getLearningItemButton("due_item"));expect(review).toHaveBeenCalledWith("due_item");
    fireEvent.click(screen.getByRole("button",{name:"导入资料"}));expect(navigate).toHaveBeenLastCalledWith("intake");
    fireEvent.click(screen.getByRole("button",{name:"打开学习空间"}));expect(navigate).toHaveBeenLastCalledWith("learning");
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
    expect(screen.queryByText("与小栖继续会话",{selector:"summary"})).toBeNull();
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
    if(failed)await screen.findByRole("alert");else await screen.findByRole("heading",{name:"从第一份资料开始"});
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
    expect(screen.queryByRole("heading",{name:"从第一份资料开始"})).toBeNull();
    finish({documents:[]});await screen.findByRole("heading",{name:"从第一份资料开始"});
    fireEvent.click(screen.getByRole("button",{name:/导入第一份资料/}));
    fireEvent.click(screen.getByRole("button",{name:/新建笔记与阅读/}));
    expect(navigate.mock.calls).toEqual([["intake"],["library"]]);
    expect(screen.queryByText(/到期复习/)).toBeNull();
    expect(bridge.call.mock.calls.map(([operation])=>operation)).toEqual(["documents_list","learning_items"]);
  });
  it("SIMULATED: opens the returned stable document ID without a save or model call",async()=>{
    bridge.call.mockImplementation(async(operation:string)=>operation==="documents_list"?{documents:[{document_id:"doc_actual",title:"中文笔记",version:4,source_id:null,source_revision:null,content_sha256:"hash"}]}:{items:[]});
    const open=vi.fn();render(<CanonicalWorkspaceSpace onNavigate={vi.fn()} onOpenDocument={open}/>);
    fireEvent.click(await screen.findByRole("button",{name:"中文笔记 · 第 4 版"}));
    expect(open).toHaveBeenCalledWith("doc_actual");
    expect(bridge.call.mock.calls.map(([operation])=>operation)).toEqual(["documents_list","learning_items"]);
  });
  it("SIMULATED: a refused Core read remains unavailable and retries instead of displaying an empty workspace",async()=>{
    bridge.call.mockRejectedValue(new Error("offline"));
    render(<CanonicalWorkspaceSpace onNavigate={vi.fn()}/>);
    await screen.findByRole("alert");
    expect(screen.queryByText("还没有已保存文档，可从新建笔记开始。")).toBeNull();
    bridge.call.mockResolvedValue({documents:[],items:[]});
    fireEvent.click(screen.getByRole("button",{name:"重新读取工作区"}));
    await waitFor(()=>expect(screen.queryByRole("alert")).toBeNull());
    await screen.findByRole("heading",{name:"从第一份资料开始"});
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
    expect(resolveNavigationHash("#space=library")).toEqual({spaceId:"library",capabilityId:null});
    expect(resolveNavigationHash("#home")).toEqual({spaceId:"workspace",capabilityId:null});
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

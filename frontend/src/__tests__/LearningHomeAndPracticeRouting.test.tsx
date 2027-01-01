import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { webcrypto } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { LearningPracticeList } from "../spaces/LearningPracticeList";
import { CanonicalLearningSpace } from "../spaces/CanonicalLearningSpace";

type Working = {
  status:"ready"|"blocked"|"recovery";
  server:{workspace_id:string;restore_epoch:string;recovery_requires_confirmation:boolean};
  state:{pending_reviews:Record<string,never>;learning_drafts:Record<string,never>};
};
const io=vi.hoisted(()=>({call:vi.fn(),working:null as Working|null,open:vi.fn(),start:vi.fn(),practice:vi.fn(),review:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:io.call}));
vi.mock("../presentation/useCoreWorkingState",()=>({useOptionalCoreWorkingState:()=>io.working}));

const row=(item_key:string,display_title:string)=>({item_key,display_title,next_review:"2020-01-01T00:00:00Z"});
const list=(items:ReturnType<typeof row>[])=>({items,count:items.length});
function assessment(item_key:string){
  const knowledge_id="fixed-v1-"+item_key;
  return {item_key,knowledge_id,knowledge_version:knowledge_id,assessment_id:"question-"+item_key,question:"独立题目",
    knowledge_state:{knowledge_id,status:"accepted",active:true,currentness:"current"}};
}
function workspace(id:string,epoch="initial",status:Working["status"]="ready"):Working {
  return {status,server:{workspace_id:id,restore_epoch:epoch,recovery_requires_confirmation:status==="recovery"},
    state:{pending_reviews:{},learning_drafts:{}}};
}
const listView=(review:boolean)=><LearningPracticeList review={review} open={io.open} courses={()=>{}} tools={<span>保留的工具</span>}/>;
const overviewView=()=> <CanonicalLearningSpace overview={{
  saved:true,heading:"学习位置待确认",hint:"暂时无法读取原位置",startLabel:"重新核对",onStart:io.start,
  onPractice:io.practice,onReview:io.review,
}}/>;
function onlyReads(){expect(io.call.mock.calls.every(([op])=>["learning_items","assessment_get"].includes(op))).toBe(true);}
beforeEach(()=>{
  vi.stubGlobal("crypto",webcrypto);io.working=null;vi.resetAllMocks();
  io.call.mockImplementation(async (op:string,p:{item_key:string})=>{
    if(op==="learning_items")return list([row("a","已核对练习")]);
    if(op==="assessment_get")return assessment(p.item_key);
    throw Error("unexpected "+op);
  });
});
it.each([false,true])("current item opens the exact chosen stage; review=%s",async(review)=>{
  render(listView(review));
  const button=await screen.findByRole("button",{name:review?/已核对练习 查看反馈与修订/:/已核对练习 开始练习/});
  fireEvent.click(button);
  expect(io.open).toHaveBeenCalledTimes(1);
  expect(io.open).toHaveBeenCalledWith("a",review?"12":"11");
  onlyReads();
});
it("reviews only a checked page, keeps 9th hidden until explicit paging, and conceals restricted title",async()=>{
  io.call.mockImplementation(async(op,p)=>{
    if(op==="learning_items")return list(Array.from({length:9},(_,n)=>row(String(n),"题目 "+n)));
    if(op==="assessment_get")return p.item_key==="3"?{item_key:"3",restricted:true}:assessment(p.item_key);
    throw Error(op);
  });
  render(listView(true));
  expect(await screen.findByRole("button",{name:/题目 7/})).toBeVisible();
  expect(screen.queryByRole("button",{name:/题目 8/})).toBeNull();
  expect(screen.queryByText("题目 3")).toBeNull();
  expect(screen.getByRole("button",{name:/学习记录暂不可用 重新核对/})).toBeVisible();
  expect(io.call.mock.calls.filter(([op])=>op==="assessment_get")).toHaveLength(8);
  fireEvent.click(screen.getByRole("button",{name:"查看更多复盘项目"}));
  fireEvent.click(await screen.findByRole("button",{name:/题目 8/}));
  expect(io.open).toHaveBeenCalledWith("8","12");
  onlyReads();
});
it("a workspace switch never previews retained IDs in the new workspace or discloses its old title",async()=>{
  io.working=workspace("first");
  let resolveNew!: (value:ReturnType<typeof list>)=>void;
  io.call.mockImplementation(async(op,p)=>{
    if(op==="learning_items")return io.working?.server.workspace_id==="first"
      ? list([row("old-private","旧空间私有标题")]) : new Promise(resolve=>{resolveNew=resolve;});
    if(op==="assessment_get")return assessment(p.item_key);
    throw Error(op);
  });
  const view=render(listView(true));
  expect(await screen.findByText("旧空间私有标题")).toBeVisible();
  io.call.mockClear();io.working=workspace("second");view.rerender(listView(true));
  expect(screen.queryByText("旧空间私有标题")).toBeNull();
  await waitFor(()=>expect(resolveNew).toBeDefined());
  expect(io.call).not.toHaveBeenCalledWith("assessment_get",{item_key:"old-private"});
  await act(async()=>resolveNew(list([row("new","新空间练习")])));
  expect(await screen.findByText("新空间练习")).toBeVisible();
  expect(io.call).not.toHaveBeenCalledWith("assessment_get",{item_key:"old-private"});
  onlyReads();
});
it("recovery blocks previews and tools, and a late list never takes effect",async()=>{
  io.working=workspace("first");
  let late!:(value:ReturnType<typeof list>)=>void;
  io.call.mockImplementation(async(op)=>op==="learning_items"?new Promise(resolve=>{late=resolve;}):Promise.reject(Error(op)));
  const view=render(listView(false));await waitFor(()=>expect(late).toBeDefined());
  io.working=workspace("first","restored","recovery");view.rerender(listView(false));
  await act(async()=>late(list([row("late","不应显示的晚回记录")])));
  expect(screen.getByText(/当前工作区待核对/)).toBeVisible();
  expect(screen.queryByText("保留的工具")).toBeNull();
  expect(screen.queryByText("不应显示的晚回记录")).toBeNull();
  expect(io.call.mock.calls.map(([op])=>op)).toEqual(["learning_items"]);
});
it("P06 keeps an unverified saved position as a genuine independent retry with a current due item",async()=>{
  render(overviewView());
  expect(await screen.findByText("已核对练习")).toBeVisible();
  expect(screen.getByText(/保存的学习位置不会因此更换/)).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"重新核对"}));
  expect(io.start).toHaveBeenCalledTimes(1);expect(io.practice).not.toHaveBeenCalled();expect(io.review).not.toHaveBeenCalled();
  onlyReads();
});
it("P06 keeps the saved retry even if the only queue item is restricted",async()=>{
  io.call.mockImplementation(async(op,p)=>op==="learning_items"?list([row("hidden","旧练习真实标题")]):{item_key:p.item_key,restricted:true});
  render(overviewView());
  await waitFor(()=>expect(io.call).toHaveBeenCalledWith("assessment_get",{item_key:"hidden"}));
  expect(screen.queryByText("旧练习真实标题")).toBeNull();
  const resume=screen.getByRole("button",{name:"重新核对"});fireEvent.click(resume);
  expect(io.start).toHaveBeenCalledTimes(1);expect(io.practice).not.toHaveBeenCalled();onlyReads();
});
it("P06 queue failure and saved-position retry have distinct actual controls; queue read may recover",async()=>{
  let failed=true;
  io.call.mockImplementation(async(op,p)=>{
    if(op==="learning_items"){if(failed)throw Error("offline");return list([row("a","已核对练习")]);}
    if(op==="assessment_get")return assessment(p.item_key);
    throw Error(op);
  });
  render(overviewView());
  expect(await screen.findByText(/复习队列未能读取/)).toBeVisible();
  const queue=within(screen.getByRole("region",{name:"今日与其它学习项目"}));
  expect(screen.getByRole("button",{name:"重新核对"})).toBeEnabled();
  failed=false;fireEvent.click(queue.getByRole("button",{name:"刷新学习队列"}));
  expect(await screen.findByText("已核对练习")).toBeVisible();
  expect(io.start).not.toHaveBeenCalled();expect(io.practice).not.toHaveBeenCalled();onlyReads();
});
it("P06 retained scope does not query or show prior queue IDs in a newly loaded workspace",async()=>{
  io.working=workspace("first");
  let next!:(value:ReturnType<typeof list>)=>void;
  io.call.mockImplementation(async(op,p)=>{
    if(op==="learning_items")return io.working?.server.workspace_id==="first"?list([row("old","旧复习")]):new Promise(resolve=>{next=resolve;});
    if(op==="assessment_get")return assessment(p.item_key);
    throw Error(op);
  });
  const view=render(overviewView());expect(await screen.findByText("旧复习")).toBeVisible();
  io.call.mockClear();io.working=workspace("second");view.rerender(overviewView());
  expect(screen.queryByText("旧复习")).toBeNull();await waitFor(()=>expect(next).toBeDefined());
  expect(io.call).not.toHaveBeenCalledWith("assessment_get",{item_key:"old"});
  await act(async()=>next(list([row("new","新复习")])));
  expect(await screen.findByText("新复习")).toBeVisible();expect(io.call).not.toHaveBeenCalledWith("assessment_get",{item_key:"old"});onlyReads();
});

it("P06 does not resurrect pre-blocked rows when the same workspace becomes available again",async()=>{
  io.working=workspace("first");
  let reload!:(value:ReturnType<typeof list>)=>void;let reads=0;
  io.call.mockImplementation(async(op,p)=>{
    if(op==="learning_items")return ++reads===1?list([row("old","旧复习")]):new Promise(resolve=>{reload=resolve;});
    if(op==="assessment_get")return assessment(p.item_key);
    throw Error(op);
  });
  const view=render(overviewView());expect(await screen.findByText("旧复习")).toBeVisible();
  io.call.mockClear();io.working=workspace("first","initial","blocked");view.rerender(overviewView());
  expect(screen.queryByText("旧复习")).toBeNull();expect(screen.getByText(/当前工作区待核对/)).toBeVisible();
  io.working=workspace("first");view.rerender(overviewView());
  expect(screen.queryByText("旧复习")).toBeNull();await waitFor(()=>expect(reload).toBeDefined());
  expect(io.call).not.toHaveBeenCalledWith("assessment_get",{item_key:"old"});
  await act(async()=>reload(list([row("fresh","核对后的复习")])));
  expect(await screen.findByText("核对后的复习")).toBeVisible();onlyReads();
});

it("P06 keeps a new learning exit independent of the saved retry",async()=>{
 const openLibrary=vi.fn();render(<CanonicalLearningSpace overview={{saved:true,heading:"学习位置待确认",startLabel:"重新核对",onStart:io.start,onStartNew:openLibrary,onPractice:io.practice,onReview:io.review}}/>);
 const exit=await screen.findByRole("button",{name:"从资料库开始新学习（保留原位置）"});fireEvent.click(exit);expect(openLibrary).toHaveBeenCalledOnce();expect(io.start).not.toHaveBeenCalled();expect(io.practice).not.toHaveBeenCalled();
 expect(screen.getByRole("button",{name:"重新核对"})).toBeVisible();onlyReads();
});

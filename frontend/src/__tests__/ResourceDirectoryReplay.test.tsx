import {act,fireEvent,render,renderHook,screen,waitFor} from "@testing-library/react";
import {beforeEach,expect,it,vi} from "vitest";
import {ApiError} from "../api/client";
import {pinKey,type ResourceItem,type ResourcePage,type ResourceQuery,type ResourceScope} from "../api/personalResources";
import {useResourceDirectory} from "../spaces/useResourceDirectory";
import {PersonalAssetsSpace} from "../spaces/PersonalAssetsSpace";

const core=vi.hoisted(()=>vi.fn());
vi.mock("../api/core",async original=>({...await original<typeof import("../api/core")>(),coreCommand:core}));
const initialScope={workspace_id:"a".repeat(32),restore_epoch:"initial"};
const criteria:ResourceQuery={view:"all",filter:{},sort:"updated_desc",group_by_source:false,limit:40};
type QueryBody=ResourceQuery&ResourceScope;
type Issued={body:QueryBody;start:number;epoch:number};
const makeRows=(n:number,prefix="笔记"):ResourceItem[]=>Array.from({length:n},(_,i)=>({
  pin:{kind:"document",id:"doc-"+(prefix==="笔记"?"original":"new")+"-"+i,revision:"1:"+"a".repeat(64)},title:prefix+"-"+i,category:"note",
  library:"materials",version:1,page:"03",summary:"固定摘要",format:"txt",tags:[],status:"saved",
  created_at:null,updated_at:null,source_id:null,source_revision:null,preview:"text",ai_status:"not_granted",
  ai_scope:null,relations:[],detail:null,locator:null,current:true,permissions:{read:true,organize:true},
  favorite:false,collections:[],viewed_at:null,
}));
let rows:ResourceItem[],scope:ResourceScope,revision:number,epoch:number;
let issued:Map<string,Issued>,requests:QueryBody[],beforeQuery:((body:QueryBody,index:number)=>Promise<void>)|undefined;
const previewCalls=()=>core.mock.calls.filter(([op])=>op==="personal_resources_preview");
const writes=()=>core.mock.calls.filter(([op])=>op==="personal_resources_organize");
const keys=(values:ResourceItem[])=>values.map(item=>pinKey(item.pin));
const queryError=()=>new ApiError(409,"cursor binding changed","incompatible");
function deferred(){let release!:()=>void;const promise=new Promise<void>(resolve=>{release=resolve;});return {promise,release};}
function changedRows(next:ResourceItem[]){rows=next;epoch++;revision++;}
// Transport fixture, not a Core implementation or latency benchmark. Bind
// every cursor to its precise query/scope/limit and ordered visible snapshot.
function bound(body:QueryBody){const {cursor,...rest}=body;return JSON.stringify(rest);}
beforeEach(()=>{
  rows=makeRows(1000);scope={...initialScope};revision=0;epoch=0;issued=new Map();requests=[];beforeQuery=undefined;
  core.mockReset();
  core.mockImplementation(async(op,request)=>{
    if(op==="ui_state_read")return {...scope};
    if(op==="personal_resources_query"){
      const body=structuredClone(request.body) as QueryBody,limit=body.limit??40;
      requests.push(body);const index=requests.length-1;
      if(beforeQuery)await beforeQuery(body,index);
      if(body.workspace_id!==scope.workspace_id||body.restore_epoch!==scope.restore_epoch||
        !Number.isInteger(limit)||limit<1||limit>100)throw queryError();
      const prior=body.cursor?issued.get(body.cursor):undefined;
      if(body.cursor&&(!prior||prior.epoch!==epoch||bound(prior.body)!==bound(body)))throw queryError();
      const start=prior?.start??0;
      const q=body.filter?.q??"",visible=rows.filter(row=>row.title.includes(q));
      const items=visible.slice(start,start+limit),end=start+items.length;
      const next_cursor=end<visible.length?"opaque-"+index:null;
      if(next_cursor)issued.set(next_cursor,{body,start:end,epoch});
      const page:ResourcePage={schema:"archeaxis.personal-resources/v1",...scope,revision,total:visible.length,items,next_cursor,
        collections:[],views:[],facets:{categories:["note"],formats:["txt"],tags:[],statuses:["saved"],ai_statuses:["not_granted"]}};
      return page;
    }
    if(op==="personal_resources_preview"){
      const pin=request.body.pin;
      const item=rows.find(row=>pinKey(row.pin)===pinKey(pin));
      if(!item?.permissions.read)throw new ApiError(403,"withdrawn","incompatible");
      return {...scope,revision,item:{...item,detail:"固定正文："+item.title},related:[]};
    }
    if(op==="personal_resources_organize"){
      expect(request.body.action).toBe("viewed");
      expect(request.body.expected_revision).toBe(revision);
      expect(rows.some(row=>pinKey(row.pin)===pinKey(request.body.pin))).toBe(true);
      return {...scope,revision:++revision};
    }
    throw new Error(op);
  });
});
const start=()=>renderHook(({active,query}:{active:boolean;query:ResourceQuery})=>useResourceDirectory(active,query),
  {initialProps:{active:true,query:criteria}});
type Hook=ReturnType<typeof start>;
async function count(hook:Hook,n:number){
  await waitFor(()=>{expect(hook.result.current.loading).toBe(false);expect(hook.result.current.page?.items).toHaveLength(n);});
}
async function initialPages(hook:Hook,n:number){
  await count(hook,40);
  for(let end=80;end<=n;end+=40){act(()=>hook.result.current.loadMore());await count(hook,end);}
  expect(requests).toHaveLength(n/40);
  expect(requests.every(request=>request.limit===40)).toBe(true);
}
async function select(hook:Hook,item:ResourceItem){
  act(()=>hook.result.current.choose(item.pin));
  await waitFor(()=>expect(hook.result.current.detail?.item.pin).toEqual(item.pin));
  await waitFor(()=>expect(writes()).toHaveLength(1));
}
function park(hook:Hook){
  hook.rerender({active:false,query:criteria});
  expect(hook.result.current.page).toBeUndefined();
  expect(hook.result.current.detail).toBeUndefined();
}
function replay(hook:Hook){hook.rerender({active:true,query:criteria});}
it("replays all 800 previously loaded exact pins in eight fresh 100-row windows and appends with that same cursor limit",async()=>{
  const hook=start();
  await initialPages(hook,800);
  const before=keys(hook.result.current.page!.items),selected=rows[799];
  await select(hook,selected);
  park(hook);
  const gate=deferred();
  beforeQuery=async(_,index)=>{if(index===27)await gate.promise;};
  replay(hook);
  await waitFor(()=>expect(requests).toHaveLength(28));
  const replayRequests=requests.slice(20);
  expect(replayRequests).toHaveLength(8);
  expect(replayRequests.map(request=>request.limit)).toEqual(Array(8).fill(100));
  expect(replayRequests.map(request=>request.cursor)).toEqual([null,...Array.from({length:7},(_,i)=>"opaque-"+(20+i))]);
  expect(hook.result.current.page).toBeUndefined();
  expect(hook.result.current.detail).toBeUndefined();
  expect(previewCalls()).toHaveLength(1);
  expect(writes()).toHaveLength(1);
  gate.release();
  await count(hook,800);
  expect(keys(hook.result.current.page!.items)).toEqual(before);
  await waitFor(()=>expect(hook.result.current.detail?.item.pin).toEqual(selected.pin));
  expect(previewCalls()).toHaveLength(2);
  expect(writes()).toHaveLength(1);
  act(()=>hook.result.current.loadMore());await count(hook,900);
  expect(requests.at(-1)).toMatchObject({limit:100,cursor:"opaque-27"});
  act(()=>hook.result.current.loadMore());await count(hook,1000);
  expect(requests.at(-1)).toMatchObject({limit:100,cursor:"opaque-28"});
  expect(hook.result.current.page?.next_cursor).toBeNull();
  expect(keys(hook.result.current.page!.items)).toEqual(keys(rows));
  expect(writes()).toHaveLength(1);
});
it("does not reveal any previous rows or the old selected fixed version after a fresh replay loses authorization",async()=>{
  const hook=start();await initialPages(hook,120);
  const old=rows[119];await select(hook,old);park(hook);
  // A different fixed revision with the same document id is not the old pin;
  // and a second formerly visible row has been withdrawn entirely.
  changedRows(rows.filter(row=>row!==rows[10]).map(row=>row===old?{...row,pin:{...row.pin,revision:"2:"+"b".repeat(64)},version:2,title:"新版本-119"}:row));
  const gate=deferred();beforeQuery=async(_,index)=>{if(index===4)await gate.promise;};
  replay(hook);
  await waitFor(()=>expect(requests).toHaveLength(5));
  expect(hook.result.current.page).toBeUndefined();
  expect(hook.result.current.detail).toBeUndefined();
  gate.release();await count(hook,120);
  expect(requests.slice(3).map(request=>request.limit)).toEqual([60,60]);
  expect(hook.result.current.selected).toBeUndefined();
  expect(hook.result.current.detail).toBeUndefined();
  expect(keys(hook.result.current.page!.items)).not.toContain(pinKey(old.pin));
  expect(hook.result.current.page!.items.some(row=>row.title==="笔记-10")).toBe(false);
  expect(previewCalls()).toHaveLength(1);
  expect(writes()).toHaveLength(1);
});
it.each(["return","append"] as const)("resets adaptive cursors on a changed restore/workspace scope (%s)",async mode=>{
  const hook=start();await initialPages(hook,120);await select(hook,rows[119]);
  park(hook);
  if(mode==="append"){
    replay(hook);await count(hook,120);
    await waitFor(()=>expect(hook.result.current.detail).toBeDefined());
    expect(requests.slice(3).map(request=>request.limit)).toEqual([60,60]);
  }
  const before=requests.length;
  scope={workspace_id:"b".repeat(32),restore_epoch:"restored"};
  // A new scope has its own revision counter and resources.
  rows=makeRows(130,"新工作区");epoch++;revision=0;
  if(mode==="return")replay(hook);else act(()=>hook.result.current.loadMore());
  await count(hook,40);
  expect(requests.slice(before)).toHaveLength(1);
  expect(requests.at(-1)).toMatchObject({...scope,limit:40,cursor:null});
  expect(hook.result.current.selected).toBeUndefined();
  expect(hook.result.current.detail).toBeUndefined();
  expect(hook.result.current.page?.items.every(row=>row.title.startsWith("新工作区-"))).toBe(true);
  expect(hook.result.current.notice).toContain("工作区已恢复或切换");
  expect(writes()).toHaveLength(1);
});
it.each(["cursor","revision"] as const)("discards the entire replay and restarts at default limit after conflict (%s)",async mode=>{
  const hook=start();await initialPages(hook,120);await select(hook,rows[119]);park(hook);
  const retry=deferred();
  beforeQuery=async(_,index)=>{
    if(index===4){
      if(mode==="cursor")throw queryError();
      // A successful response with a changed organization revision must
      // still be rejected by the real multi-window consistency guard.
      revision++;
    }
    if(index===5)await retry.promise;
  };
  replay(hook);
  await waitFor(()=>expect(requests).toHaveLength(6));
  expect(hook.result.current.page).toBeUndefined();
  expect(hook.result.current.detail).toBeUndefined();
  expect(requests.slice(3).map(r=>[r.limit,r.cursor])).toEqual([[60,null],[60,"opaque-3"],[40,null]]);
  expect(previewCalls()).toHaveLength(1);
  retry.release();await count(hook,40);
  expect(hook.result.current.selected).toBeUndefined();
  expect(hook.result.current.detail).toBeUndefined();
  expect(writes()).toHaveLength(1);
});
it("rejects a read-disabled row from any replay page and never commits its earlier partial results",async()=>{
  const hook=start();await initialPages(hook,120);park(hook);
  changedRows(rows.map(row=>row.title==="笔记-100"?{...row,permissions:{read:false,organize:false}}:row));
  const retry=deferred();beforeQuery=async(_,index)=>{if(index===5)await retry.promise;};
  replay(hook);
  await waitFor(()=>expect(requests).toHaveLength(6));
  expect(hook.result.current.page).toBeUndefined();
  retry.release();await count(hook,40);
  expect(requests.slice(3).map(r=>[r.limit,r.cursor])).toEqual([[60,null],[60,"opaque-3"],[40,null]]);
  expect(hook.result.current.page!.items.some(row=>!row.permissions.read)).toBe(false);
  expect(previewCalls()).toHaveLength(0);
  expect(writes()).toHaveLength(0);
});
it("a filter change starts a new default cursor and late replay results cannot replace it",async()=>{
  const hook=start();await initialPages(hook,120);park(hook);
  const gate=deferred();beforeQuery=async(_,index)=>{if(index===3)await gate.promise;};
  replay(hook);await waitFor(()=>expect(requests).toHaveLength(4));
  const filter={...criteria,filter:{q:"笔记-999"}};
  hook.rerender({active:true,query:filter});await count(hook,1);
  expect(requests[4]).toMatchObject({limit:40,cursor:null,filter:{q:"笔记-999"}});
  expect(hook.result.current.page!.items[0].title).toBe("笔记-999");
  await act(async()=>{gate.release();await gate.promise;});
  expect(requests).toHaveLength(5);
  expect(hook.result.current.page!.items.map(row=>row.title)).toEqual(["笔记-999"]);
  expect(writes()).toHaveLength(0);
});
it("real P23 controls restore the refreshed row, scroll position and focus only after every adaptive window arrives",async()=>{
  rows=makeRows(200);
  const view=render(<PersonalAssetsSpace active/>);
  await screen.findByRole("button",{name:"预览 笔记-39"});
  fireEvent.click(screen.getByRole("button",{name:"加载更多 · 40 / 200"}));
  await screen.findByRole("button",{name:"预览 笔记-79"});
  fireEvent.click(screen.getByRole("button",{name:"加载更多 · 80 / 200"}));
  const before=await screen.findByRole("button",{name:"预览 笔记-119"});
  const list=screen.getByRole("region",{name:"资源浏览区"});
  list.scrollTop=1400;fireEvent.scroll(list);fireEvent.click(before);
  await screen.findByText("固定正文：笔记-119");
  await waitFor(()=>expect(writes()).toHaveLength(1));
  view.rerender(<PersonalAssetsSpace active={false}/>);
  expect(before).not.toBeInTheDocument();
  expect(screen.queryByText("固定正文：笔记-119")).not.toBeInTheDocument();
  list.scrollTop=0;
  const gate=deferred();beforeQuery=async(_,index)=>{if(index===4)await gate.promise;};
  view.rerender(<PersonalAssetsSpace active/>);
  await waitFor(()=>expect(requests).toHaveLength(5));
  expect(screen.queryByRole("button",{name:"预览 笔记-0"})).not.toBeInTheDocument();
  expect(screen.queryByText("固定正文：笔记-119")).not.toBeInTheDocument();
  expect(list.scrollTop).toBe(0);
  gate.release();
  const returned=await screen.findByRole("button",{name:"预览 笔记-119"});
  await screen.findByText("固定正文：笔记-119");
  expect(returned).not.toBe(before);
  await waitFor(()=>expect(returned).toHaveFocus());
  expect(list.scrollTop).toBe(1400);
  expect(requests.slice(3).map(r=>[r.limit,r.cursor])).toEqual([[60,null],[60,"opaque-3"]]);
  expect(previewCalls()).toHaveLength(2);
  expect(writes()).toHaveLength(1);
  fireEvent.click(screen.getByRole("button",{name:"加载更多 · 120 / 200"}));
  await screen.findByRole("button",{name:"预览 笔记-179"});
  expect(requests.at(-1)).toMatchObject({limit:60,cursor:"opaque-4"});
},10000);

it("does not append stale favorites across a concurrent organization change",async()=>{
  const hook=start();
  await count(hook,40);
  // Membership did not change, so the cursor itself remains valid.
  rows[0]={...rows[0],favorite:true};
  revision++;
  act(()=>hook.result.current.loadMore());
  await waitFor(()=>expect(hook.result.current.page?.items[0].favorite).toBe(true));
  expect(requests.map(request=>request.cursor)).toEqual([null,"opaque-0",null]);
  expect(hook.result.current.page?.items).toHaveLength(40);
  act(()=>hook.result.current.loadMore());
  await count(hook,80);
  expect(writes()).toHaveLength(0);
});

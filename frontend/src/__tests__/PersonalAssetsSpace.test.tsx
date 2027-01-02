import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { createHash, webcrypto } from "node:crypto";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { chooseRadix } from "../test/chooseRadix";
import { PersonalAssetsSpace } from "../spaces/PersonalAssetsSpace";
import { ApiError } from "../api/client";
import { categoryHint,resourceCaption } from "../spaces/resourceLabels";
import type { ResourceItem, ResourcePage } from "../api/personalResources";

const core=vi.hoisted(()=>vi.fn());
vi.mock("../api/core",async original=>({...await original<typeof import("../api/core")>(),coreCommand:core}));
const scope={workspace_id:"a".repeat(32),restore_epoch:"initial"};
const row:ResourceItem={
  pin:{kind:"document",id:"doc-pinned",revision:"1:"+"a".repeat(64)},title:"旧笔记",category:"note",
  library:"materials",version:1,page:"03",summary:"摘要",format:"txt",tags:[],status:"saved",
  created_at:null,updated_at:null,source_id:null,source_revision:null,preview:"text",ai_status:"not_granted",
  ai_scope:null,relations:[],detail:null,locator:null,current:true,permissions:{read:true,organize:true},
  favorite:false,collections:[],viewed_at:null,
};
it("keeps same-name citations distinguishable without repeating translated resource types",()=>{
  const citation={...row,category:"citation",format:"anchor",version:null,source_revision:"abcdef0123456789",
    pin:{kind:"anchor",id:"anchor-000001",revision:"rev"},locator:{start:0,end:7}};
  expect(categoryHint(citation)).toBe("引用");
  expect(resourceCaption(citation)).toBe("选段 0–7 · 原件版本 abcdef01 · 标记 000001");
  expect(resourceCaption({...citation,pin:{...citation.pin,id:"anchor-000002"}})).not.toBe(resourceCaption(citation));
  expect(categoryHint({...row,version:null,category:"assessment",format:"question"})).toBe("测评题目");
});
const page:ResourcePage={schema:"archeaxis.personal-resources/v1",...scope,revision:0,total:1,items:[row],
  next_cursor:null,collections:[],views:[],facets:{categories:["note"],formats:["txt"],tags:[],statuses:["saved"],ai_statuses:["not_granted"]}};
let revision=0;
let revoked=false;
const writes=()=>core.mock.calls.filter(([op])=>op==="personal_resources_organize");
const queries=()=>core.mock.calls.filter(([op])=>op==="personal_resources_query");
beforeEach(()=>{
  revision=0;revoked=false;core.mockReset();
  core.mockImplementation(async(op,request)=>{
    if(op==="ui_state_read")return scope;
    if(op==="personal_resources_query"){
      expect(request.body.filter).toStrictEqual(JSON.parse(JSON.stringify(request.body.filter)));
      return revoked?{...page,revision,items:[],total:0}:{...page,revision};
    }
    if(op==="personal_resources_preview"){
      if(revoked)throw new ApiError(403,"withdrawn","incompatible");
      return {...scope,revision,item:{...row,detail:"固定正文"},related:[]};
    }
    if(op==="personal_resources_organize")return {...scope,revision:++revision};
    throw new Error(op);
  });
});
it.each([
  ["classroom","07","candidate","核对并打开课堂候选"],
  ["courseware","07","saved","核对并打开课件"],
  ["outline","07","candidate","查看固定课堂提纲"],
  ["plan","06","saved","查看固定实践准备"],
  ["question","06","saved","查看固定题目"],
])("P23 labels verified learning documents (%s)",async (category,destination,status,name)=>{
  const lesson:ResourceItem={...row,category,title:"光与色",page:destination,library:"learning",status};
  const original=core.getMockImplementation()!;
  core.mockImplementation(async(op,request)=>{
    if(op==="personal_resources_query")return {...page,revision,items:[lesson]};
    if(op==="personal_resources_preview")return {...scope,revision,item:lesson,related:[]};
    return original(op,request);
  });
  const open=vi.fn(),user=userEvent.setup();
  render(<PersonalAssetsSpace active onOpenResource={open} onOpenReference={vi.fn()}/>);
  await user.click(await screen.findByRole("button",{name:"预览 光与色"}));
  await screen.findByRole("button",{name});
  if(["plan","question","outline"].includes(category))expect(screen.queryByRole("button",{name:"固定版本"})).toBeNull();
  await user.click(await screen.findByRole("button",{name}));
  await waitFor(()=>expect(open).toHaveBeenCalledWith(lesson,expect.any(Function)));
});
it("P23 retains the preview if a native lesson loses its binding during recheck",async()=>{
  const lesson:ResourceItem={...row,pin:{kind:"artifact",id:"lesson-1",revision:"a".repeat(64)},version:null,
    category:"courseware",title:"光与色",page:"07",library:"learning",status:"candidate",
    locator:{course_id:"course-1",renderer:"native-lesson"},relations:[{kind:"course",id:"course-1",revision:"b".repeat(64)}]};
  const original=core.getMockImplementation()!;
  let changed=false;
  core.mockImplementation(async(op,request)=>{
    if(op==="personal_resources_query")return {...page,revision,items:[lesson]};
    if(op==="personal_resources_preview")return {...scope,revision,item:changed?{...lesson,relations:[]}:lesson,related:[]};
    return original(op,request);
  });
  const open=vi.fn(),user=userEvent.setup();
  render(<PersonalAssetsSpace active onOpenResource={open}/>);
  await user.click(await screen.findByRole("button",{name:"预览 光与色"}));
  const entry=await screen.findByRole("button",{name:/^进入.*课程/});
  changed=true;
  await user.click(entry);
  expect(await screen.findByText("原位置已更新，保留当前固定版本。")).toBeVisible();
  expect(open).not.toHaveBeenCalled();
});
it("keeps recent membership scoped to viewed versions across title, added and updated ordering",async()=>{
  const viewed={...row,viewed_at:"2026-12-28",current:false};
  const newer={...row,pin:{...row.pin,revision:"2:"+"b".repeat(64)},title:"未查看的新版",version:2};
  const initial=core.getMockImplementation()!;
  core.mockImplementation(async(op,request)=>{
    if(op!=="personal_resources_query")return initial(op,request);
    const items=request.body.view==="viewed"?[viewed]:[newer];
    return {...page,items,total:items.length};
  });
  render(<PersonalAssetsSpace active/>);
  await screen.findByRole("button",{name:"预览 未查看的新版"});
  fireEvent.click(screen.getByRole("button",{name:"最近使用"}));
  await waitFor(()=>expect(queries().at(-1)?.[1].body).toMatchObject({view:"viewed",sort:"viewed_desc"}));
  const sort=screen.getByRole("combobox",{name:"排序"});
  expect(screen.queryByRole("group",{name:"最近使用方式"})).toBeNull();
  for(const [label,value] of [["标题升序","title_asc"],["最近添加","created_desc"],["最近更新","updated_desc"]]){
    await chooseRadix(sort,label);
    await waitFor(()=>expect(queries().at(-1)?.[1].body).toMatchObject({view:"viewed",sort:value}));
    expect(await screen.findByRole("button",{name:"预览 旧笔记"})).toBeVisible();
    expect(screen.queryByRole("button",{name:"预览 未查看的新版"})).toBeNull();
  }
  fireEvent.click(screen.getByRole("button",{name:"全部资源"}));
  expect(await screen.findByRole("button",{name:"预览 未查看的新版"})).toBeVisible();
  expect(queries().at(-1)?.[1].body).toMatchObject({view:"all",sort:"updated_desc"});
  expect(screen.queryByRole("button",{name:"预览 旧笔记"})).toBeNull();
  expect(writes()).toHaveLength(0);
});
it("reads on entry, records only a displayed selection and rechecks before opening the editor", async()=>{
  const open=vi.fn(),user=userEvent.setup();
  render(<PersonalAssetsSpace active onOpenDocument={open}/>);
  const show=await screen.findByRole("button",{name:"预览 旧笔记"});
  await user.click(screen.getByRole("button",{name:"网格"}));
  expect(screen.getByLabelText("缩略图大小")).toBeInTheDocument();
  expect(writes()).toHaveLength(0);
  await user.click(show);
  expect(await screen.findByText("固定正文")).toBeVisible();
  await waitFor(()=>expect(writes()).toHaveLength(1));
  expect(writes()[0][1].body).toMatchObject({...scope,action:"viewed",expected_revision:0,pin:row.pin});
  await user.click(screen.getByRole("button",{name:"打开编辑与导出"}));
  expect(open).toHaveBeenCalledWith(row.pin.id,expect.any(HTMLButtonElement),{kind:"document",page:"03",category:"note",row:{document_id:row.pin.id,version:1,content_sha256:"a".repeat(64),title:row.title,source_id:null,source_revision:null}});
  expect(core.mock.calls.filter(([op])=>op==="personal_resources_preview")).toHaveLength(2);
  await user.click(screen.getByRole("button",{name:"关闭预览"}));
  await waitFor(()=>expect(show).toHaveFocus());
  expect(writes()).toHaveLength(1);
});
it("shows only the matching original version and explains that collection membership keeps a reference",async()=>{
  const original={kind:"source",id:"source_test",revision:"b".repeat(64)};
  const initial=core.getMockImplementation()!;
  core.mockImplementation(async(op,request)=>op==="personal_resources_preview" ? {
    ...scope,revision,item:{...row,source_id:original.id,source_revision:original.revision,detail:"长篇正文".repeat(400)},
    related:[
      {relation:"original",pin:{...original,revision:"c".repeat(64)},title:"其他版本",category:"original",version:null},
      {relation:"original",pin:original,title:"本次原件",category:"original",version:null},
    ],
  }:initial(op,request));
  render(<PersonalAssetsSpace active/>);
  fireEvent.click(await screen.findByRole("button",{name:"预览 旧笔记"}));
  const source=await screen.findByText("本次原件 · 固定版本 bbbbbbbb");
  expect(source).toBeVisible();
  expect(screen.queryByText("其他版本 · 固定版本 bbbbbbbb")).toBeNull();
  const preview=screen.getByText("长篇正文".repeat(400));
  expect(source.compareDocumentPosition(preview)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"加入集合"}));
  expect(screen.getByText("集合只保存此版本的引用，不复制资源。")).toBeVisible();
  expect(writes().some(([,request])=>request.body.action==="collection_add")).toBe(false);
});
it("restores the filtered origin by full pin after visiting a related original outside the results",async()=>{
  const pin={kind:"source",id:"source_test",revision:"b".repeat(64)};
  const source={...row,pin,source_id:pin.id,source_revision:pin.revision,category:"original",title:"关联原件.txt",version:null,detail:"原件内容"};
  const note={...row,source_id:pin.id,source_revision:pin.revision,detail:"笔记内容"};
  const other={...note,pin:{...row.pin,revision:"2:"+"c".repeat(64)},version:2,title:"新版笔记"};
  const initial=core.getMockImplementation()!;
  let reordered=false;
  core.mockImplementation(async(op,request)=>{
    if(op==="personal_resources_query")return {...page,revision,items:reordered?[other,note]:[note,other],total:2};
    if(op==="personal_resources_preview")return request.body.pin.kind==="source" ? {...scope,revision,item:source,related:[]} :
      {...scope,revision,item:note,related:[{relation:"original",pin,title:source.title,category:source.category,version:null}]};
    return initial(op,request);
  });
  const read=vi.fn(()=>true),view=render(<PersonalAssetsSpace active onReadSource={read}/>);
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"笔记"}});
  await waitFor(()=>expect(queries().at(-1)?.[1].body.filter.q).toBe("笔记"));
  const list=screen.getByRole("region",{name:"资源浏览区"});
  list.scrollTop=640;fireEvent.scroll(list);
  fireEvent.click(await screen.findByRole("button",{name:"预览 旧笔记"}));
  fireEvent.click(await screen.findByText("关联资源 · 1"));
  await waitFor(()=>expect(writes()).toHaveLength(1));
  fireEvent.click(screen.getByRole("button",{name:/关联原件\.txt/}));
  await waitFor(()=>expect(writes()).toHaveLength(2));
  fireEvent.click(await screen.findByRole("button",{name:"阅读原件"}));
  await waitFor(()=>expect(read).toHaveBeenCalledWith({source_id:pin.id,source_revision:pin.revision,sha256:pin.revision,originalOnly:true},expect.any(Function)));
  view.rerender(<PersonalAssetsSpace active={false} onReadSource={read}/>);
  list.scrollTop=0;reordered=true;
  view.rerender(<PersonalAssetsSpace active onReadSource={read}/>);
  expect(await screen.findByText("原件内容")).toBeVisible();
  const originalRow=screen.getByRole("button",{name:"预览 旧笔记"});
  await waitFor(()=>expect(originalRow).toHaveFocus());
  expect(originalRow).toHaveAttribute("aria-pressed","false");
  expect(list.scrollTop).toBe(640);
  expect(screen.getByRole("searchbox")).toHaveValue("笔记");
  expect(writes()).toHaveLength(2);
});
it.each(["favorites","collection"] as const)("closes only the removed row after a %s membership write",async view=>{
  const collection="常读",item={...row,favorite:true,collections:[collection],detail:"已选内容"};
  const initial=core.getMockImplementation()!;
  const action=view==="favorites"?"favorite_remove":"collection_remove";
  let removed=false;
  core.mockImplementation(async(op,request)=>{
    if(op==="personal_resources_query")return {...page,revision,collections:[collection],items:removed?[]:[item],total:removed?0:1};
    if(op==="personal_resources_preview")return {...scope,revision,item,related:[]};
    if(op==="personal_resources_organize"&&request.body.action===action)removed=true;
    return initial(op,request);
  });
  render(<PersonalAssetsSpace active/>);
  await screen.findByRole("button",{name:"预览 旧笔记"});
  fireEvent.click(screen.getByRole("button",{name:view==="favorites"?"我的收藏":"我的集合"}));
  await waitFor(()=>expect(queries().at(-1)?.[1].body.view).toBe(view));
  fireEvent.click(await screen.findByRole("button",{name:"预览 旧笔记"}));
  expect(await screen.findByText("已选内容")).toBeVisible();
  await waitFor(()=>expect(writes()).toHaveLength(1));
  if(view==="collection")fireEvent.click(screen.getByRole("button",{name:"管理集合"}));
  fireEvent.click(screen.getByRole("button",{name:view==="favorites"?"取消收藏":"移出集合“常读”"}));
  expect(await screen.findByText(view==="favorites"?"还没有收藏":"集合中还没有资源")).toBeVisible();
  expect(screen.queryByLabelText("资源详情")).toBeNull();
  expect(screen.queryByText("已选内容")).toBeNull();
  expect(writes().map(([,request])=>[request.body.action,request.body.pin])).toEqual([["viewed",row.pin],[action,row.pin]]);
  expect(core.mock.calls.filter(([op])=>op==="personal_resources_preview")).toHaveLength(1);
});
it("drops inaccessible rows and refuses a preview after an access change",async()=>{
  render(<PersonalAssetsSpace active/>);
  const show=await screen.findByRole("button",{name:"预览 旧笔记"});
  revoked=true;
  fireEvent.click(show);
  expect(await screen.findByText("当前没有访问权限。")).toBeVisible();
  await waitFor(()=>expect(screen.queryByText("旧笔记")).not.toBeInTheDocument());
  expect(screen.queryByText("固定正文")).not.toBeInTheDocument();
  expect(writes()).toHaveLength(0);
});
it("sends search and favorites to Core, keeps the query across a retained panel visit",async()=>{
  const view=render(<PersonalAssetsSpace active/>);
  await screen.findByRole("button",{name:"预览 旧笔记"});
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"最早"}});
  await waitFor(()=>expect(queries().at(-1)?.[1].body.filter.q).toBe("最早"));
  view.rerender(<PersonalAssetsSpace active={false}/>);
  view.rerender(<PersonalAssetsSpace active/>);
  expect(screen.getByRole("searchbox")).toHaveValue("最早");
  fireEvent.click(screen.getByText("我的收藏"));
  await waitFor(()=>expect(queries().at(-1)?.[1].body).toMatchObject({view:"favorites",filter:{q:""},cursor:null}));
  expect(writes()).toHaveLength(0);
});

it("clears a completed favorite notice when leaving its query",async()=>{
  render(<PersonalAssetsSpace active/>);
  fireEvent.click(await screen.findByRole("button",{name:"收藏 旧笔记"}));
  expect(await screen.findByText("已收藏")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"最近使用"}));
  await waitFor(()=>expect(queries().at(-1)?.[1].body.view).toBe("viewed"));
  expect(screen.queryByText("已收藏")).toBeNull();
  expect(writes()).toHaveLength(1);
});
it.each(["confirmed","rejected"] as const)("keeps the return version warning through a late %s favorite write",async outcome=>{
  const initial=core.getMockImplementation()!;
  const newer={...row,version:2,title:"修订笔记",pin:{...row.pin,revision:"2:"+"b".repeat(64)}};
  let returned=false,release!:()=>void;
  const reply=new Promise<void>(resolve=>{release=resolve;});
  core.mockImplementation(async(op,request)=>{
    if(op==="personal_resources_query"&&returned)return {...page,revision,items:[newer]};
    if(op==="personal_resources_organize"&&request.body.action==="favorite_add"){
      await reply;
      if(outcome==="rejected")throw new ApiError(403,"revoked");
    }
    return initial(op,request);
  });
  const view=render(<PersonalAssetsSpace active/>);
  fireEvent.click(await screen.findByRole("button",{name:"预览 旧笔记"}));
  await waitFor(()=>expect(writes()).toHaveLength(1));
  const favorite=screen.getByRole("button",{name:"收藏 旧笔记"});
  await waitFor(()=>expect(favorite).toBeEnabled());
  fireEvent.click(favorite);
  await waitFor(()=>expect(writes()).toHaveLength(2));
  view.rerender(<PersonalAssetsSpace active={false}/>);
  returned=true;
  view.rerender(<PersonalAssetsSpace active/>);
  expect(await screen.findByText(/所选资源的版本已变化/)).toBeVisible();
  const before=queries().length;
  release();
  await waitFor(()=>expect(queries().length).toBeGreaterThan(before));
  await waitFor(()=>expect(screen.getByRole("button",{name:"收藏 修订笔记"})).toBeEnabled());
  expect(screen.getByText(/所选资源的版本已变化/)).toBeVisible();
  expect(screen.queryByText("已收藏")).toBeNull();
  expect(screen.queryByText("当前没有访问权限。")).toBeNull();
  expect(writes()).toHaveLength(2);
  expect(core.mock.calls.filter(([op])=>op==="personal_resources_preview")).toHaveLength(1);
});
it("explains a replaced version after a P23 return without opening or marking its successor",async()=>{
  const view=render(<PersonalAssetsSpace active/>);
  fireEvent.click(await screen.findByRole("button",{name:"预览 旧笔记"}));
  await screen.findByText("固定正文");
  await waitFor(()=>expect(writes()).toHaveLength(1));
  view.rerender(<PersonalAssetsSpace active={false}/>);
  const newer={...row,version:2,title:"修订笔记",pin:{...row.pin,revision:"2:"+"b".repeat(64)}};
  const prior=core.getMockImplementation()!;
  core.mockImplementation(async(op,req)=>op==="personal_resources_query"
    ? {...page,revision,items:[newer]} : prior(op,req));
  view.rerender(<PersonalAssetsSpace active/>);
  expect(await screen.findByText(/所选资源的版本已变化/)).toBeVisible();
  expect(screen.getByRole("button",{name:"预览 修订笔记"})).toBeVisible();
  expect(screen.queryByText("固定正文")).toBeNull();
  expect(core.mock.calls.filter(([op])=>op==="personal_resources_preview")).toHaveLength(1);
  expect(writes()).toHaveLength(1);
});

// A real Dock switch disconnects the original button and temporarily clamps
// scrollTop to zero. Deliberately hold the fresh scope result across that gap.
it.each(["return","gesture","revoked","rail","epoch"] as const)("restores only a fresh, untouched P23 visit (%s)",async mode=>{
  const view=render(<PersonalAssetsSpace active/>);
  const before=await screen.findByRole("button",{name:"预览 旧笔记"});
  const list=screen.getByRole("region",{name:"资源浏览区"});
  list.scrollTop=1400;
  fireEvent.scroll(list);
  fireEvent.click(before);
  await screen.findByText("固定正文");
  await waitFor(()=>expect(writes()).toHaveLength(1));
  const previews=()=>core.mock.calls.filter(([op])=>op==="personal_resources_preview").length;
  const count=previews();
  view.rerender(<PersonalAssetsSpace active={false}/>);
  expect(before).not.toBeInTheDocument();
  expect(screen.queryByText("固定正文")).not.toBeInTheDocument();
  list.scrollTop=0;
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const fresh=mode==="epoch"?{...scope,restore_epoch:"next"}:scope;
  core.mockImplementationOnce(async(op)=>{
    expect(op).toBe("ui_state_read");
    await gate;
    return fresh;
  });
  if(mode==="epoch")core.mockImplementationOnce(async(op)=>{
    expect(op).toBe("personal_resources_query");
    return {...page,...fresh,revision};
  });
  revoked=mode==="revoked";
  view.rerender(<PersonalAssetsSpace active keepRailFocus={mode==="rail"}/>);
  expect(screen.queryByText("旧笔记")).not.toBeInTheDocument();
  expect(screen.queryByText("固定正文")).not.toBeInTheDocument();
  const search=screen.getByRole("searchbox");
  if(mode==="gesture"){fireEvent.pointerDown(search);search.focus();}
  release();
  if(mode==="revoked"){
    await screen.findByText("还没有可浏览的资源");
    expect(screen.queryByText("旧笔记")).not.toBeInTheDocument();
    expect(previews()).toBe(count);
  }else{
    const row=await screen.findByRole("button",{name:"预览 旧笔记"});
    expect(row).not.toBe(before);
    if(mode==="epoch"){
      await screen.findByText("工作区已恢复或切换，已按当前权限重新读取。");
      expect(previews()).toBe(count);
      expect(screen.queryByText("固定正文")).not.toBeInTheDocument();
    }else{
      await screen.findByText("固定正文");
      await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
      expect(previews()).toBe(count+1);
    }
    if(mode==="return")await waitFor(()=>expect(row).toHaveFocus());
    else expect(row).not.toHaveFocus();
  }
  if(mode==="gesture")expect(search).toHaveFocus();
  expect(list.scrollTop).toBe(mode==="return"||mode==="rail"?1400:0);
  expect(writes()).toHaveLength(1);
});
it("withdraws the previous page and inspector while a manual refresh rechecks access",async()=>{
  render(<PersonalAssetsSpace active/>);
  fireEvent.click(await screen.findByRole("button",{name:"预览 旧笔记"}));
  await screen.findByText("固定正文");
  await waitFor(()=>expect(writes()).toHaveLength(1));
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  core.mockImplementationOnce(async(op)=>{
    expect(op).toBe("ui_state_read");
    await gate;
    return scope;
  });
  revoked=true;
  fireEvent.click(screen.getByRole("button",{name:"刷新资源"}));
  expect(screen.queryByText("固定正文")).not.toBeInTheDocument();
  expect(screen.queryByText("旧笔记")).not.toBeInTheDocument();
  release();
  await screen.findByText("还没有可浏览的资源");
  expect(core.mock.calls.filter(([op])=>op==="personal_resources_preview")).toHaveLength(1);
  expect(writes()).toHaveLength(1);
});

it("labels actual list fields, preserves full descriptions, and keeps grid selection independent",async()=>{
  const other:ResourceItem={...row,pin:{kind:"document",id:"second",revision:"1:"+"b".repeat(64)},title:"另一个很长的笔记标题用于核对原完整名称",category:"document",
    current:false,permissions:{read:true,organize:false},updated_at:"2026-12-28T01:02:03Z"};
  // The mock supplies two distinct real resource pins, not repeated copies.
  core.mockImplementation(async(op)=>{
    if(op==="ui_state_read")return scope;
    if(op==="personal_resources_query")return {...page,revision,total:2,items:[row,other]};
    throw new Error(op);
  });
  render(<PersonalAssetsSpace active/>);
  const header=await screen.findByRole("group",{name:"资源列表列名"});
  for(const label of ["名称","类型","归属库","状态","更新时间","收藏"])expect(header).toHaveTextContent(label);
  const item=screen.getByRole("button",{name:"预览 "+other.title});
  expect(item.getAttribute("aria-description")).toContain("类型：文档");
  expect(item.getAttribute("aria-description")).toContain("归属库：资料库");
  expect(item.getAttribute("aria-description")).toContain("更新时间：2026-12-28");
  expect(screen.queryByRole("button",{name:"收藏 "+other.title})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"网格"}));
  expect(screen.queryByRole("group",{name:"资源列表列名"})).not.toBeInTheDocument();
  expect(screen.getByRole("button",{name:"预览 "+other.title})).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"列表"}));
  expect(screen.getByRole("group",{name:"资源列表列名"})).toBeInTheDocument();
  expect(writes()).toHaveLength(0);
});
it("offers import or a free note only for the actual empty directory and performs no automatic write",async()=>{
  core.mockImplementation(async(op)=>{
    if(op==="ui_state_read")return scope;
    if(op==="personal_resources_query")return {...page,revision,total:0,items:[]};
    throw new Error(op);
  });
  const openPage=vi.fn();
  const {container}=render(<PersonalAssetsSpace active onOpenPage={openPage}/>);
  await screen.findByText("还没有可浏览的资源");
  const work=container.querySelector(".resource-work");
  expect(work).toHaveAttribute("data-resource-compact","empty");
  const importEntry=screen.getByRole("button",{name:"添加资料"});
  const noteEntry=screen.getByRole("button",{name:"打开阅读与编辑写笔记"});
  expect(importEntry).toBeEnabled();expect(noteEntry).toBeEnabled();expect(openPage).not.toHaveBeenCalled();
  fireEvent.click(noteEntry);expect(openPage).toHaveBeenLastCalledWith("03");
  fireEvent.click(importEntry);expect(openPage).toHaveBeenLastCalledWith("16");
  expect(writes()).toHaveLength(0);
  expect(core.mock.calls.every(([op])=>["ui_state_read","personal_resources_query"].includes(op))).toBe(true);
  fireEvent.change(screen.getByRole("searchbox",{name:"搜索我的资源"}),{target:{value:"没有匹配"}});
  await screen.findByRole("button",{name:"清空搜索与筛选"});
  await waitFor(()=>expect(work).toHaveAttribute("data-resource-compact","empty"));
  expect(screen.queryByRole("button",{name:"打开阅读与编辑写笔记"})).toBeNull();
  expect(screen.queryByRole("button",{name:"添加资料"})).toBeNull();
  expect(writes()).toHaveLength(0);
});

it("distinguishes a genuine empty directory from a loaded subset",async()=>{
  core.mockImplementation(async(op)=>{
    if(op==="ui_state_read")return scope;
    if(op==="personal_resources_query")return {...page,revision,total:1200,next_cursor:"next"};
    throw new Error(op);
  });
  render(<PersonalAssetsSpace active/>);
  await screen.findByRole("button",{name:"预览 旧笔记"});
  expect(screen.getByText(/1,200 项 · 已显示 1 项/)).toBeVisible();
  expect(screen.queryByText("还没有可浏览的资源")).not.toBeInTheDocument();
  expect(screen.getByRole("searchbox").closest(".resource-work")).not.toHaveAttribute("data-resource-compact");
  expect(screen.getByRole("button",{name:"加载更多 · 1 / 1200"})).toBeInTheDocument();
  expect(writes()).toHaveLength(0);
});

it("keeps exact source-revision grouping and one adjacent independent-resource heading",async()=>{
  const source=(revision:string):ResourceItem=>({...row,pin:{kind:"source",id:"shared-original",revision},title:"同名原件",category:"original",version:null,source_id:"shared-original",source_revision:revision});
  const independent={...row,pin:{kind:"document",id:"independent2",revision:"1:"+"b".repeat(64)},title:"另一独立笔记"};
  const rows=[source("a".repeat(64)),source("b".repeat(64)),row,independent];
  core.mockImplementation(async(op)=>{
    if(op==="ui_state_read")return scope;
    if(op==="personal_resources_query")return {...page,revision,total:4,items:rows};
    throw new Error(op);
  });
  const view=render(<PersonalAssetsSpace active/>);
  await screen.findByRole("button",{name:"预览 另一独立笔记"});
  const versions=["同名 1 · 固定版本 aaaaaaaa","同名 2 · 固定版本 bbbbbbbb"];
  for(const mode of ["列表","网格"]){
    fireEvent.click(screen.getByRole("button",{name:mode}));
    screen.getAllByRole("button",{name:"预览 同名原件"}).forEach((button,index)=>{
      expect(button).toHaveTextContent(versions[index]);
      expect(button.getAttribute("aria-description")).toContain(versions[index]);
    });
    expect(screen.getAllByRole("button",{name:"收藏 同名原件"}).map(control=>control.getAttribute("aria-description"))).toEqual(versions);
  }
  fireEvent.click(screen.getByRole("button",{name:"多选"}));
  expect(screen.getAllByRole("checkbox",{name:"选择 同名原件"}).map(control=>control.getAttribute("aria-description"))).toEqual(versions);
  fireEvent.click(screen.getByRole("button",{name:"退出多选"}));
  fireEvent.click(screen.getByRole("button",{name:"按来源"}));
  await waitFor(()=>expect(queries().at(-1)?.[1].body.group_by_source).toBe(true));
  await waitFor(()=>expect([...view.container.querySelectorAll(".resource-group")].map(node=>node.textContent)).toEqual(["同名原件 · 同名 1 · 固定版本 aaaaaaaa","同名原件 · 同名 2 · 固定版本 bbbbbbbb","独立资源"]));
  expect(screen.getAllByRole("button",{name:"预览 同名原件"})).toHaveLength(2);
  expect(writes()).toHaveLength(0);
});

it.each([
  ["04","graph","document","学习库 · 双链与图谱","进入双链与图谱"],
  ["21","canvas","document","学习库 · 画布与视觉表达","进入画布与视觉表达"],
  ["21","canvas","canvas","学习库 · 画布与视觉表达","查看画布与视觉表达页面（不定位本条）"],
  ["03","canvas","document","资料库 · 阅读与编辑","打开编辑与导出"],
  ["03","check","check","资料库 · 阅读与编辑",null],
] as const)("keeps the research index separate from the P%s %s destination for kind %s",async(pageId,category,kind,destination,label)=>{
  const item:ResourceItem={...row,library:"research",page:pageId,category,
    pin:kind==="document"?row.pin:{kind,id:"projection",revision:"b".repeat(64)},version:kind==="canvas"?null:row.version};
  const initial=core.getMockImplementation()!;
  core.mockImplementation(async(op,request)=>{
    if(op==="personal_resources_query")return {...page,revision,items:[item]};
    if(op==="personal_resources_preview")return {...scope,revision,item,related:[]};
    return initial(op,request);
  });
  const open=vi.fn(),edit=vi.fn();
  render(<PersonalAssetsSpace active onOpenResource={open} onOpenDocument={edit}/>);
  fireEvent.click(await screen.findByRole("button",{name:"预览 旧笔记"}));
  expect((await screen.findByText("索引归属")).nextElementSibling).toHaveTextContent("研究库");
  const method=!label?"仅可预览本条":kind==="canvas"?"仅打开页面":"核对版本后定位";
  expect(screen.getByText("关联页面").nextElementSibling).toHaveTextContent(destination+" · "+method);
  if(label){
    fireEvent.click(screen.getByRole("button",{name:label}));
    if(pageId==="03")await waitFor(()=>expect(edit).toHaveBeenCalledWith(row.pin.id,expect.any(HTMLButtonElement),
      expect.objectContaining({kind:"document",row:expect.objectContaining({version:1,content_sha256:"a".repeat(64)})})));
    else await waitFor(()=>expect(open).toHaveBeenCalledWith(item,expect.any(Function)));
  }else{
    expect(screen.queryByRole("button",{name:"打开编辑与导出"})).toBeNull();
    expect(open).not.toHaveBeenCalled();expect(edit).not.toHaveBeenCalled();
  }
});
it.each(["transform","check","unsupported-anchor"] as const)("does not advertise a P03 object entrance without a locator (%s)",async kind=>{
  const item:ResourceItem={...row,pin:{kind:kind==="unsupported-anchor"?"anchor":kind,id:"derived-test",revision:"c".repeat(64)},title:"固定派生对象",category:kind==="unsupported-anchor"?"citation":"transform",source_id:"source_test",source_revision:"b".repeat(64),locator:kind==="unsupported-anchor"?{type:"epub",chapter:1}:null,version:null};
  core.mockImplementation(async(op,request)=>{
    if(op==="ui_state_read")return scope;
    if(op==="personal_resources_query")return {...page,items:[item]};
    if(op==="personal_resources_preview"){
      if(request.body.pin.kind==="source")return {...scope,revision,item:{...item,pin:request.body.pin,category:"original"},related:[]};
      return {...scope,revision,item,related:[]};
    }
    if(op==="personal_resources_organize")return {...scope,revision:++revision};
    throw new Error(op);
  });
  const navigate=vi.fn(),read=vi.fn(()=>true);
  render(<PersonalAssetsSpace active onOpenPage={navigate} onReadSource={read}/>);
  fireEvent.click(await screen.findByRole("button",{name:"预览 固定派生对象"}));
  expect(await screen.findByText(/尚无已核对的直接业务入口/)).toBeVisible();
  expect(screen.queryByRole("button",{name:"进入阅读与编辑"})).not.toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"核对并定位固定引文"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"查看原件"}));
  await waitFor(()=>expect(read).toHaveBeenCalledWith({source_id:"source_test",source_revision:"b".repeat(64),sha256:"b".repeat(64),originalOnly:true},expect.any(Function)));
  expect(navigate).not.toHaveBeenCalled();
});

function resourceAnchorFixture(pdf=false){
  const source={source_id:"source_test",source_revision:"b".repeat(64),sha256:"b".repeat(64),
    original_name:pdf?"真实书.pdf":"真实文本.txt",imported_at:"2026-12-28"};
  const position=JSON.stringify(pdf?{location_status:"located",type:"pdf_line",kind:"line",path:["page-7","line-2"]}:
    {location_status:"located",type:"text",start:0,end:6,checksum:"c".repeat(64)});
  const digest=createHash("sha256");
  for(const part of [source.source_id,source.source_revision,position]){
    const bytes=Buffer.from(part,"utf8"),frame=Buffer.alloc(8);frame.writeBigUInt64BE(BigInt(bytes.length));
    digest.update(frame).update(bytes);
  }
  const item:ResourceItem={...row,pin:{kind:"anchor",id:"anchor_test",revision:digest.digest("hex")},title:"固定引文",
    category:"citation",version:null,source_id:source.source_id,source_revision:source.source_revision,
    locator:pdf?{type:"pdf_line",path:["page-7","line-2"]}:{type:"text",start:0,end:6}};
  const proof={source_id:source.source_id,anchor_id:item.pin.id,status:"CURRENT",scope:"locator_provenance_only",source_revision:source.source_revision,current_source_revision:source.source_revision,position,reason:"locator_revalidated"};
  return {source,position,item,proof};
}
it.each(["text","pdf","changed","stale","late"] as const)("binds citation departure to the verified anchor and current selection (%s)",async mode=>{
  vi.stubGlobal("crypto",webcrypto);
  onTestFinished(()=>{vi.unstubAllGlobals();});
  const {source,position,item,proof}=resourceAnchorFixture(mode==="pdf");
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  core.mockImplementation(async(op,request)=>{
    if(op==="ui_state_read")return scope;
    if(op==="personal_resources_query")return {...page,total:2,items:[item,row]};
    if(op==="personal_resources_preview")return {...scope,revision,item:request.body.pin.kind==="anchor"?item:row,related:[]};
    if(op==="personal_resources_organize")return {...scope,revision:++revision};
    if(op==="source_get")return source;
    if(op==="anchor_resolve"){
      if(mode==="late")await gate;
      return {...proof,position:mode==="changed"?position.replace('"end":6','"end":7'):position,status:mode==="stale"?"STALE":"CURRENT"};
    }
    throw new Error(op);
  });
  const read=vi.fn(()=>true);render(<PersonalAssetsSpace active onReadSource={read}/>);
  fireEvent.click(await screen.findByRole("button",{name:"预览 固定引文"}));
  const label=mode==="pdf"?"核对引用所在页":"核对并定位固定引文";
  fireEvent.click(await screen.findByRole("button",{name:label}));
  if(mode==="late"){
    await waitFor(()=>expect(core.mock.calls.some(([op])=>op==="anchor_resolve")).toBe(true));
    fireEvent.click(screen.getByRole("button",{name:"预览 旧笔记"}));release();
    await screen.findByRole("heading",{name:"旧笔记"});
    await new Promise(resolve=>setTimeout(resolve,0));
    expect(read).not.toHaveBeenCalled();
  } else if(mode==="changed"||mode==="stale"){
    expect(await screen.findByText(/固定引文已变化或暂不可用/)).toBeVisible();
    expect(read).not.toHaveBeenCalled();
  } else {
    const pin={source_id:source.source_id,source_revision:source.source_revision,sha256:source.sha256,originalOnly:true};
    await waitFor(()=>expect(read).toHaveBeenCalledWith(
      mode==="pdf"?{...pin,pdfPage:7}:{...pin,resume:{anchor_id:item.pin.id,position}},expect.any(Function)));
  }
  expect(core.mock.calls.filter(([op])=>op==="personal_resources_organize").every(([,request])=>request.body.action==="viewed")).toBe(true);
});


it("does not turn a fixed rubric departure into a generic P14 jump if classification changed during its recheck",async()=>{
 const rubric={...row,pin:{kind:"document",id:"p23-rubric",revision:"1:"+"d".repeat(64)},title:"固定评测标准",category:"rubric",library:"ai",page:"14"} as ResourceItem;
 let changed=false;const original=core.getMockImplementation()!;
 core.mockImplementation(async(op,request)=>{
   if(op==="personal_resources_query")return {...page,revision,items:[rubric]};
   if(op==="personal_resources_preview")return {...scope,revision,item:{...rubric,category:changed?"evaluation":"rubric",detail:"固定资源摘要"},related:[]};
   return original(op,request);
 });
 const open=vi.fn(),user=userEvent.setup();
 render(<PersonalAssetsSpace active onOpenResource={open}/>);
 await user.click(await screen.findByRole("button",{name:"预览 固定评测标准"}));
 expect(await screen.findByText("固定资源摘要")).toBeVisible();
 await waitFor(()=>expect(writes()).toHaveLength(1));
 changed=true;
 await user.click(screen.getByRole("button",{name:"打开固定评测准则"}));
 expect(await screen.findByText("原位置已更新，保留当前固定版本。")).toBeVisible();
 expect(open).not.toHaveBeenCalled();
 expect(writes()).toHaveLength(1);
});

it("P23 keeps the research preview when the same knowledge ID now points to a different conclusion",async()=>{
  const origin={document_id:"study",version:4,content_sha256:"a".repeat(64),conclusion_id:"judgment1"};
  const finding:ResourceItem={...row,pin:{kind:"knowledge",id:"finding1",revision:"finding1"},
    version:null,category:"result",title:"双向学习的参与者",page:"05",library:"research",
    status:"candidate",locator:{research_origin:origin}};
  const original=core.getMockImplementation()!;
  let changed=false;
  core.mockImplementation(async(op,request)=>{
    if(op==="personal_resources_query")return {...page,revision,items:[finding]};
    if(op==="personal_resources_preview")return {...scope,revision,related:[],item:changed?
      {...finding,locator:{research_origin:{...origin,conclusion_id:"judgment2"}}}:finding};
    return original(op,request);
  });
  const open=vi.fn(),user=userEvent.setup();
  render(<PersonalAssetsSpace active onOpenResource={open}/>);
  await user.click(await screen.findByRole("button",{name:"预览 双向学习的参与者"}));
  const action=await screen.findByRole("button",{name:"查看固定研究结论"});
  changed=true;
  await user.click(action);
  expect(await screen.findByText("原位置已更新，保留当前固定版本。")).toBeVisible();
  expect(open).not.toHaveBeenCalled();
});

it("compacts a confirmed filtered single match but not a one-row page with more results",async()=>{
  const original=core.getMockImplementation()!;
  core.mockImplementation(async(op,request)=>{
    if(op==="personal_resources_query"&&request.body.filter.q==="many")
      return {...page,revision,total:1200,next_cursor:"bound-next"};
    return original(op,request);
  });
  const {container}=render(<PersonalAssetsSpace active/>);
  await screen.findByRole("button",{name:"预览 旧笔记"});
  const work=container.querySelector(".resource-work")!;
  expect(work).not.toHaveAttribute("data-resource-compact");
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"only"}});
  await waitFor(()=>expect(work).toHaveAttribute("data-resource-compact","single-filtered"));
  fireEvent.click(screen.getByRole("button",{name:"预览 旧笔记"}));
  await waitFor(()=>expect(work).not.toHaveAttribute("data-resource-compact"));
  fireEvent.keyDown(work,{key:"Escape"});
  await waitFor(()=>expect(work).toHaveAttribute("data-resource-compact","single-filtered"));
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"many"}});
  await screen.findByRole("button",{name:"加载更多 · 1 / 1200"});
  expect(work).not.toHaveAttribute("data-resource-compact");
});

it("keeps preview copy concise for a resource without a verified business entrance",async()=>{
  const resource:ResourceItem={...row,pin:{kind:"check",id:"preview-only",revision:"c".repeat(64)},title:"只读摘要",category:"check",version:null,summary:"保留的真实摘要",detail:null};
  const original=core.getMockImplementation()!;
  core.mockImplementation(async(op,request)=>{
    if(op==="personal_resources_query")return {...page,revision,items:[resource]};
    if(op==="personal_resources_preview")return {...scope,revision,item:resource,related:[]};
    return original(op,request);
  });
  const open=vi.fn();render(<PersonalAssetsSpace active onOpenResource={open}/>);
  fireEvent.click(await screen.findByRole("button",{name:"预览 只读摘要"}));
  const inspector=await screen.findByRole("complementary",{name:"资源详情"});
  expect(within(inspector).getByText("保留预览 · 尚无已核对的直接业务入口")).toBeVisible();
  expect(within(inspector).getByText("资源摘要")).toBeVisible();
  expect(within(inspector).getByText("保留的真实摘要")).toBeVisible();
  expect(within(inspector).queryByText(/当前保留资源摘要，尚无直接定位入口/)).not.toBeInTheDocument();
  expect(within(inspector).getByText("AI 使用")).toBeVisible();
  expect(open).not.toHaveBeenCalled();
});
it("keeps preview copy truthful inside fullscreen without inventing an above-page action",async()=>{
  const original=core.getMockImplementation()!;
  core.mockImplementation(async(op,request)=>{
    if(op==="personal_resources_preview")return {...scope,revision,item:row,related:[]};
    return original(op,request);
  });
  const open=vi.fn();render(<PersonalAssetsSpace active onOpenDocument={open}/>);
  fireEvent.click(await screen.findByRole("button",{name:"预览 旧笔记"}));
  const inspector=await screen.findByRole("complementary",{name:"资源详情"});
  expect(within(inspector).getByRole("button",{name:"打开编辑与导出"})).toBeEnabled();
  expect(within(inspector).getByText("资源摘要")).toBeVisible();
  expect(within(inspector).queryByText("可从上方入口查看所属业务。")).not.toBeInTheDocument();
  fireEvent.click(within(inspector).getByRole("button",{name:"全屏预览"}));
  const dialog=await screen.findByRole("dialog",{name:"旧笔记"});
  expect(within(dialog).getByText("资源摘要")).toBeVisible();
  expect(within(dialog).getByText("摘要")).toBeVisible();
  expect(within(dialog).queryByText("可从上方入口查看所属业务。")).not.toBeInTheDocument();
  expect(within(dialog).queryByRole("button",{name:"打开编辑与导出"})).not.toBeInTheDocument();
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("button",{name:"退出全屏"}));
  expect(within(inspector).getByRole("button",{name:"打开编辑与导出"})).toBeEnabled();
});

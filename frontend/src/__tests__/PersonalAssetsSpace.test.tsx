import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
  expect(open).toHaveBeenCalledWith(row.pin.id,expect.any(HTMLButtonElement));
  expect(core.mock.calls.filter(([op])=>op==="personal_resources_preview")).toHaveLength(2);
  await user.click(screen.getByRole("button",{name:"关闭预览"}));
  await waitFor(()=>expect(show).toHaveFocus());
  expect(writes()).toHaveLength(1);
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

import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PersonalAssetsSpace } from "../spaces/PersonalAssetsSpace";
import { ApiError } from "../api/client";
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

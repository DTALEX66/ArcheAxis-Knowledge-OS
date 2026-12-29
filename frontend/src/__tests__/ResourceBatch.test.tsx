import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PersonalAssetsSpace } from "../spaces/PersonalAssetsSpace";
import { ApiError } from "../api/client";
import type { ResourceItem, ResourcePage } from "../api/personalResources";

const core=vi.hoisted(()=>vi.fn());
vi.mock("../api/core",async original=>({...await original<typeof import("../api/core")>(),coreCommand:core}));
const scope={workspace_id:"a".repeat(32),restore_epoch:"initial"};
const items:ResourceItem[]=["松","竹","梅","只读"].map((title,index)=>({
  pin:{kind:"document",id:"doc"+index,revision:"2:"+"a".repeat(64)},title,category:"note",
  library:"materials",version:2,page:"03",summary:"摘要",format:"txt",tags:[],status:"saved",
  created_at:null,updated_at:null,source_id:null,source_revision:null,preview:"text",ai_status:"not_granted",
  ai_scope:null,relations:[],detail:null,locator:null,current:true,permissions:{read:true,organize:index<3},
  favorite:false,collections:[],viewed_at:null,
}));
let result:ResourcePage;
let respond:(n:number)=>Promise<unknown>;
const writes=()=>core.mock.calls.filter(([op])=>op==="personal_resources_organize").map(([,q])=>q.body);
const button=(name:string)=>screen.getByRole("button",{name});
const row=(name:string)=>screen.getByRole("checkbox",{name:"选择 "+name});
beforeEach(()=>{
  result={schema:"archeaxis.personal-resources/v1",...scope,revision:3,total:items.length,items,
    next_cursor:null,collections:["画册"],views:[],facets:{categories:["note"],formats:["txt"],tags:[],statuses:["saved"],ai_statuses:[]}};
  respond=async()=>({...scope,revision:++result.revision});
  core.mockReset();
  core.mockImplementation(async(op,q)=>{
    if(op==="ui_state_read")return result;
    if(op==="personal_resources_query"){
      const filtered=items.filter(item=>item.title.includes(q.body.filter?.q??""));
      return {...result,items:filtered,total:filtered.length};
    }
    if(op==="personal_resources_organize")return respond(writes().length);
    throw new Error(op);
  });
});
async function pick(){
  const view=render(<PersonalAssetsSpace active/>);
  await screen.findByRole("button",{name:"预览 松"});
  fireEvent.click(button("多选"));
  fireEvent.click(button("选中已显示的 3 项"));
  return view;
}
async function review(){
  const view=await pick();
  fireEvent.click(button("整理所选 · 3"));
  await screen.findByRole("dialog");
  return view;
}
it("keeps preview, selection, favorites and filtered-out pins independent",async()=>{
  const user=userEvent.setup();
  await pick();
  expect(screen.queryByRole("checkbox",{name:"选择 只读"})).toBeNull();
  await user.click(button("网格"));
  expect(row("竹")).toBeChecked();
  expect(writes()).toHaveLength(0);
  expect(core.mock.calls.some(([op])=>op==="personal_resources_preview")).toBe(false);
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"竹"}});
  await screen.findByText(/当前列表外 2 项/);
  await user.click(button("整理所选 · 1"));
  const dialog=await screen.findByRole("dialog");
  expect(within(dialog).getAllByRole("listitem")).toHaveLength(1);
  expect(dialog).toHaveTextContent("竹");
  await user.keyboard("{Escape}");
  await waitFor(()=>expect(button("整理所选 · 1")).toHaveFocus());
  expect(writes()).toHaveLength(0);
  await user.click(button("清空选择"));
  expect(screen.getByRole("searchbox")).toHaveValue("竹");
  expect(row("竹")).not.toBeChecked();
});
it("submits only reviewed pins and threads each confirmed revision to the next item",async()=>{
  await review();
  fireEvent.click(button("移除 竹"));
  fireEvent.click(button("确认处理 2 项"));
  await screen.findByText(/整理完成/);
  expect(writes()).toEqual([0,2].map((id,i)=>({...scope,action:"favorite_add",pin:items[id].pin,expected_revision:3+i})));
  fireEvent.click(button("关闭"));
  await waitFor(()=>expect(screen.getByText("已选 0 项")).toBeVisible());
});
it.each(["rejected","disconnect","wrong revision","wrong scope"] as const)("stops without retry after %s",async mode=>{
  respond=async n=>{
    if(n===1)return {...scope,revision:++result.revision};
    if(mode==="rejected")throw new ApiError(409,"changed","incompatible");
    if(mode==="disconnect")throw new Error("disconnected");
    return {...scope,revision:mode==="wrong revision"?101:5,restore_epoch:mode==="wrong scope"?"new":"initial"};
  };
  await review();
  fireEvent.click(button("确认处理 3 项"));
  const dialog=screen.getByRole("dialog");
  await within(dialog).findByText(mode==="rejected"?"未成功":"结果未知");
  expect(within(dialog).getByText("未处理")).toBeVisible();
  expect(within(dialog).getByText("已确认")).toBeVisible();
  expect(writes()).toHaveLength(2);
});
it("cancels subsequent items without losing the in-flight receipt or issuing a duplicate",async()=>{
  let release!:()=>void;
  respond=async()=>{await new Promise<void>(resolve=>{release=resolve;});return {...scope,revision:++result.revision};};
  await review();
  const submit=button("确认处理 3 项");
  fireEvent.click(submit);fireEvent.click(submit);
  fireEvent.click(button("停止后续操作"));
  expect(screen.getByText(/等待当前项/)).toBeVisible();
  release();
  await screen.findByText(/已停止/);
  expect(writes()).toHaveLength(1);
  expect(screen.getAllByText("未处理")).toHaveLength(2);
});
it("discards parked review and does not resume the next write",async()=>{
  let release!:()=>void;
  respond=async()=>{await new Promise<void>(resolve=>{release=resolve;});return {...scope,revision:++result.revision};};
  const view=await review();
  fireEvent.click(button("确认处理 3 项"));
  view.rerender(<PersonalAssetsSpace active={false}/>);
  release();
  view.rerender(<PersonalAssetsSpace active/>);
  await screen.findByRole("button",{name:"预览 松"});
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(writes()).toHaveLength(1);
});
it("clears selection when refresh reads a different workspace",async()=>{
  await pick();
  result={...result,restore_epoch:"restored"};
  fireEvent.click(button("刷新资源"));
  await screen.findByText(/工作区已恢复或切换/);
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(writes()).toHaveLength(0);
});
it("navigates within a control column and exits multiple selection using Escape",async()=>{
  const user=userEvent.setup();
  await pick();
  row("松").focus();
  await user.keyboard("{ArrowDown}");
  expect(row("竹")).toHaveFocus();
  await user.keyboard("{End}");
  expect(row("梅")).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(button("多选")).toHaveFocus();
  expect(writes()).toHaveLength(0);
});

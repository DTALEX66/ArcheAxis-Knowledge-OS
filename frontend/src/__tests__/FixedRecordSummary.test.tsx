import { beforeEach, expect, it, vi } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FixedRecordSummary } from "../spaces/FixedRecordSummary";
import type { RecordSummaryRequest } from "../presentation/personalAssetVisit";

const { call, basis, server }=vi.hoisted(()=>{
  const basis={workspace_id:"a".repeat(32),restore_epoch:"current"};
  return {call:vi.fn(),basis,server:{...basis,recovery_requires_confirmation:false}};
});
vi.mock("../api/core",()=>({coreCommand:call}));
vi.mock("../presentation/useCoreWorkingState",()=>({useOptionalCoreWorkingState:()=>({status:"ready",server})}));
beforeEach(()=>{call.mockReset();Object.assign(server,basis,{recovery_requires_confirmation:false});});

const hash="f".repeat(64);
const request:RecordSummaryRequest={kind:"record-summary",page:"05",category:"experiment",basis,pin:{kind:"experiment",id:"saved",revision:"2:"+hash}};
const row={...request,library:"research",version:2,current:true,status:"recorded",permissions:{read:true},title:"已存单摆",summary:"第 2 版结果",
  detail:"第 2 版结果 · 1000 步",updated_at:null,relations:[]};
const result={...basis,item:row,related:[]};

it("reads the exact result only and drops it after a scope change or an unmatched refresh",async()=>{
  const user=userEvent.setup();
  call.mockResolvedValueOnce(result).mockResolvedValueOnce({...result,item:{...row,pin:{...row.pin,revision:"3:"+hash}}});
  const view=<FixedRecordSummary request={request} onReturn={vi.fn()}/>;
  const ui=render(view);
  expect(await screen.findByText(/1000 步/)).toBeInTheDocument();
  expect(call).toHaveBeenCalledWith("personal_resources_preview",{body:{...basis,pin:request.pin}});
  await user.click(screen.getByRole("button",{name:"重新核对"}));
  expect(await screen.findByRole("alert")).toHaveTextContent("未能核对");
  expect(screen.queryByText(/1000 步/)).toBeNull();
  server.restore_epoch="changed";
  ui.rerender(<FixedRecordSummary request={request} onReturn={vi.fn()}/>);
  expect(screen.getByRole("alert")).toHaveTextContent("工作区已变化");
  expect(call.mock.calls.map(c=>c[0])).toEqual(["personal_resources_preview","personal_resources_preview"]);
});

it("shows current grant scope and verified references only, without consuming a permission or its raw document",async()=>{
  const grant:RecordSummaryRequest={kind:"record-summary",page:"13",category:"authorization",pin:{kind:"document",id:"grant",revision:"2:"+hash},basis};
  const known={kind:"document",id:"linked",revision:"1:"+hash};
  call.mockResolvedValue({...basis,item:{...row,...grant,library:"ai",status:"granted",title:"练习材料",ai_status:"revoked",
    ai_scope:null,relations:[known],summary:"练习材料授权",detail:"private grant detail"},
    related:[{pin:known,title:"练习来源",version:1,relation:"reference"},
      {pin:{...known,id:"other"},title:"unrelated",relation:"reference"},{pin:known,title:"derived",relation:"derived"}]});
  render(<FixedRecordSummary request={grant} onReturn={vi.fn()}/>);
  expect(await screen.findByText("授权已撤销")).toBeInTheDocument();
  expect(screen.getByText(/练习来源/)).toBeInTheDocument();
  expect(screen.queryByText(/private grant detail|unrelated|derived|已授权特定用途/)).toBeNull();
  expect(call.mock.calls.map(c=>c[0])).toEqual(["personal_resources_preview"]);
});

it("does not use a late experiment response in an activity, or disclose an answer",async()=>{
  let finish!:(data:unknown)=>void;
  call.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const activity:RecordSummaryRequest={kind:"record-summary",page:"06",category:"activity",pin:{kind:"activity",id:"practice",revision:hash},basis};
  call.mockResolvedValue({...result,item:{...row,...activity,library:"learning",version:null,title:"课堂练习",status:"current",summary:"已提交 1 次",detail:"hidden answer"}});
  const ui=render(<FixedRecordSummary request={request} onReturn={vi.fn()}/>);
  await waitFor(()=>expect(call).toHaveBeenCalledTimes(1));
  ui.rerender(<FixedRecordSummary request={activity} onReturn={vi.fn()}/>);
  await screen.findByText("已提交 1 次");
  await act(async()=>finish(result));
  expect(screen.queryByText(/1000 步|hidden answer/)).toBeNull();
  expect(screen.getByText("已提交 1 次")).toBeInTheDocument();
});

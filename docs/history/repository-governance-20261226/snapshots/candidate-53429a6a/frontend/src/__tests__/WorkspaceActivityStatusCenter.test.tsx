// @vitest-environment jsdom
import { afterEach,describe,expect,it,vi } from "vitest";
import {useState} from "react";
import {render,screen,waitFor} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {ActivityDock} from "../components/ActivityDock";
import {chooseRadix} from "../test/chooseRadix";
import {stateLabel} from "../presentation/labels";
const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
afterEach(()=>{delete window.__TAURI__;vi.clearAllMocks()});
describe("R459 compact activity projection",()=>{
  it("SIMULATED: one existing task read owner, no footer, actual selected result and explicit task route",async()=>{
    window.__TAURI__={core:{invoke:vi.fn()}};
    bridge.call.mockImplementation(async(op:string,body?:Record<string,unknown>)=>{
      if(op==="sources_list")return {sources:[{source_id:"s1",sha256:"a".repeat(64),original_name:"合成原件"}]};
      if(op==="source_jobs"&&body?.source_id==="s1")return {source_id:"s1",jobs_capped:false,jobs:[{job_id:"j1",input_ref:"s1",state:"succeeded",attempt:1,error:null,created_at:"2026-12-25T00:00:00Z",completed_at:"2026-12-25T00:00:01Z"}]};
      throw new Error("unexpected "+op);
    });
    const onTasks=vi.fn(),onResult=vi.fn(),onSummary=vi.fn(),user=userEvent.setup();
    function Harness(){const [host,setHost]=useState<HTMLDivElement|null>(null);return <><details><summary>工作状态</summary><div ref={setHost}/></details><ActivityDock embedded host={host} onTasks={onTasks} onResult={onResult} onSummary={onSummary}/></>;}
    render(<Harness/>);
    await waitFor(()=>expect(onSummary).toHaveBeenCalledWith({text:"处理记录：1 条",alert:false}));
    expect(document.querySelector("footer.activity-dock")).toBeNull();
    expect(bridge.call.mock.calls.filter(([op])=>op==="sources_list")).toHaveLength(1);
    await user.click(screen.getByText("工作状态"));
    await user.click(screen.getByRole("button",{name:"任务与记录"}));expect(onTasks).toHaveBeenCalledOnce();
    await user.click(screen.getByText("最近处理结果"));
    const select=screen.getByRole("combobox",{name:"最近处理记录"});
    await chooseRadix(select,`合成原件 · ${stateLabel("succeeded")}`);
    await user.click(screen.getByRole("button",{name:"查看处理结果"}));
    expect(onResult).toHaveBeenCalledWith({source_id:"s1",sha256:"a".repeat(64),jobId:"j1"});
    expect(bridge.call.mock.calls.filter(([op])=>op==="source_jobs")).toHaveLength(1);
    await user.click(screen.getByRole("button",{name:"刷新任务"}));
    await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="sources_list")).toHaveLength(2));
  });
});

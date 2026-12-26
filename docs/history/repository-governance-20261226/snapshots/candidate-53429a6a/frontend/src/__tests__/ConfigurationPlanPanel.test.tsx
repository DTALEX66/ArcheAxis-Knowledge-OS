import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConfigurationPlanPanel } from "../components/ConfigurationPlanPanel";
import { resetDiagnostics,useDiagnosticState } from "../presentation/diagnostics";
const read = vi.hoisted(() => vi.fn());
vi.mock("../api/uiHost", () => ({ readHostConfigurationPlans: read }));
describe("configuration plan read surface", () => {
  beforeEach(() => { read.mockReset(); resetDiagnostics(); });
  it("reads only on demand and preserves unknown values, unavailable install and module qualification", async () => {
    read.mockResolvedValue({configuration_revision:1,configuration_sha256:"b".repeat(64),modules:[{capability:"text.extract",enabled:false}, {capability:"course.openmaic.scene-build",enabled:true}, {capability:"deeptutor.question.turn",enabled:false}],plans:[
      {plan_id:"existing",profile_id:"local",model:"synthetic-model",mode:"existing_service",source:"http://127.0.0.1:1234/v1",version:null,artifact_sha256:null,size_bytes:null},
      {plan_id:"download",profile_id:"local",model:"synthetic-model",mode:"local_download",source:null,version:null,artifact_sha256:null,size_bytes:null}
    ]});
    render(<ConfigurationPlanPanel/>);
    expect(read).not.toHaveBeenCalled();
    await userEvent.setup().click(screen.getByRole("button",{name:"读取配置与部署计划"}));
    await screen.findByText(/已读取当前配置/);
    expect(screen.getByText(/文字解析 · 已停用 · 实际运行尚未验证/)).toBeVisible();
    expect(screen.getByText(/来源：未知，尚无获准来源/)).toBeInTheDocument();
    expect(screen.getByText(/来源：http:\/\/127.0.0.1:1234\/v1 · 版本：未知 · 大小：未知/)).toBeVisible();
    expect(document.body).not.toHaveTextContent(/SHA-256|text\.extract|openmaic|deeptutor/i);
    const probe=renderHook(()=>useDiagnosticState());
    await userEvent.setup().click(screen.getByRole("button",{name:"查看诊断：本机配置与下载计划"}));
    const entry=probe.result.current.entries.find(row=>row.label==="本机配置与下载计划")!;
    expect(entry.payload).toMatchObject({configuration_revision:1,configuration_sha256:"b".repeat(64),
      modules:[{capability:"text.extract",enabled:false},{capability:"course.openmaic.scene-build",display_name:"课件场景生成"},{capability:"deeptutor.question.turn",display_name:"练习出题"}],
      plans:[{plan_id:"existing",profile_id:"local",artifact_sha256:null},{plan_id:"download",profile_id:"local",artifact_sha256:null}]});
    probe.unmount();
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(read).toHaveBeenCalledTimes(1);
  });
  it("filters both old cloud plan rows, ambiguous and orphan rows, keeping the exact local endpoint", async () => {
    function pair(profile_id:string,source:string,model=profile_id) {
      const row={profile_id,model,version:null,artifact_sha256:null,size_bytes:null};
      return [
        {...row,plan_id:profile_id+"-download",mode:"local_download",source:null},
        {...row,plan_id:profile_id+"-service",mode:"existing_service",source},
      ];
    }
    read.mockResolvedValue({configuration_revision:7,configuration_sha256:"a".repeat(64),
      modules:[{capability:"text.extract",enabled:true}],plans:[
        ...pair("cloud","https://api.example.org/v1","shared"),
        ...pair("local","http://[::1]:11434","shared"),
        ...pair("invalid","http://127.0.0.1:65536"),
        ...pair("lookalike","http://127.0.0.1.example.org:1234"),
        ...pair("ambiguous","http://127.0.0.1:1234"),
        pair("ambiguous","https://api.example.org/v1")[1],
        pair("orphan","http://127.0.0.1:1234")[0],
        pair("local","http://[::1]:11434","mismatched")[0],
      ]});
    const view=render(<ConfigurationPlanPanel/>);
    await userEvent.setup().click(screen.getByRole("button",{name:"读取配置与部署计划"}));
    await screen.findByText(/上次读取的配置版本 7/);
    expect(screen.getByText(/未保存的模型草稿/)).toBeVisible();
    expect(screen.getByText(/已启用（可能为默认设置）/)).toBeVisible();
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.getByText(/来源：http:\/\/\[::1\]:11434 ·/)).toBeVisible();
    expect(view.container.textContent).not.toMatch(/cloud|example.org|invalid|lookalike|ambiguous|orphan|mismatched/);
  });
  it("clears a saved snapshot and discards a late read without unlocking a newer request", async () => {
    const snapshot={configuration_revision:1,configuration_sha256:"a".repeat(64),modules:[],plans:[]};
    let old!:(value:unknown)=>void, fresh!:(value:unknown)=>void;
    read.mockResolvedValueOnce(snapshot)
      .mockImplementationOnce(()=>new Promise(done=>{old=done;}))
      .mockImplementationOnce(()=>new Promise(done=>{fresh=done;}));
    const user=userEvent.setup();
    render(<ConfigurationPlanPanel/>);
    const button=screen.getByRole("button",{name:"读取配置与部署计划"});
    await user.click(button);
    await screen.findByText(/配置版本 1/);
    const saved=()=>act(()=>{window.dispatchEvent(new Event("archeaxis-model-configuration-saved"));});
    saved();
    expect(screen.queryByText(/配置版本 1/)).toBeNull();
    expect(screen.getByText(/请重新读取计划/)).toBeVisible();
    expect(read).toHaveBeenCalledTimes(1);
    await user.click(button);
    saved();
    await user.click(button);
    await act(async()=>old(snapshot));
    expect(screen.queryByText(/配置版本 1/)).toBeNull();
    expect(button).toBeDisabled();
    await act(async()=>fresh({...snapshot,configuration_revision:3}));
    expect(screen.getByText(/配置版本 3/)).toBeVisible();
    expect(button).toBeEnabled();
    expect(read).toHaveBeenCalledTimes(3);
  });
  it("drops old workspace errors and snapshots across restore and invalidation", async () => {
    let reject!:(error:Error)=>void;
    read.mockImplementationOnce(()=>new Promise((_,failed)=>{reject=failed;}))
      .mockResolvedValueOnce({configuration_revision:2,configuration_sha256:"b".repeat(64),modules:[],plans:[]});
    const user=userEvent.setup();
    render(<ConfigurationPlanPanel/>);
    const button=screen.getByRole("button",{name:"读取配置与部署计划"});
    await user.click(button);
    act(()=>{window.dispatchEvent(new Event("workspace-restore-start"));});
    expect(button).toBeDisabled();
    act(()=>{window.dispatchEvent(new Event("workspace-restore-finish"));});
    await user.click(button);
    await screen.findByText(/配置版本 2/);
    await act(async()=>reject(new Error("old workspace")));
    expect(screen.queryByText(/读取失败/)).toBeNull();
    expect(screen.getByText(/配置版本 2/)).toBeVisible();
    act(()=>{window.dispatchEvent(new Event("workspace-invalidated"));});
    expect(screen.queryByText(/配置版本 2/)).toBeNull();
    expect(read).toHaveBeenCalledTimes(2);
  });
  it("discards a prior read before failure and never auto-retries", async () => {
    read.mockResolvedValueOnce({configuration_revision:1,configuration_sha256:"a".repeat(64),modules:[],plans:[]}).mockRejectedValueOnce(new Error("transport loss"));
    render(<ConfigurationPlanPanel/>);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button",{name:"读取配置与部署计划"}));
    await screen.findByText(/这个版本没有可展示的本机服务计划/);
    await user.click(screen.getByRole("button",{name:"读取配置与部署计划"}));
    await screen.findByText(/计划读取失败，当前状态未知/);
    expect(screen.queryByText(/配置版本 1/)).not.toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(2);
  });
  it("unmounting a pending read never changes the next panel", async () => {
    let resolve!: (value: unknown) => void;
    read.mockImplementation(() => new Promise(done => { resolve = done; }));
    const first = render(<ConfigurationPlanPanel/>);
    await userEvent.setup().click(screen.getByRole("button",{name:"读取配置与部署计划"}));
    first.unmount();
    render(<ConfigurationPlanPanel/>);
    await act(async () => resolve({configuration_revision:99,configuration_sha256:"a".repeat(64),modules:[],plans:[]}));
    expect(screen.getByText("尚未读取计划。")).toBeInTheDocument();
    expect(screen.queryByText(/配置版本 99/)).not.toBeInTheDocument();
  });
});

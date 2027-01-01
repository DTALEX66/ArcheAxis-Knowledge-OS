import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, resolve } from "node:path";
import { CanonicalResourcesSpace, readCapabilityDecision, readResourceHandshake } from "../spaces/CanonicalResourcesSpace";
import { RESOURCE_CATALOG } from "../api/generated/resource-catalog";
import { FUTURE_SLOTS } from "../api/generated/future-slot-projection";
import { futureTitles, futurePlanningScope } from "../spaces/futurePlanningPresentation";
import { CAPABILITY_ENABLED_BASIS } from "../api/capabilitySettings";
import { chooseRadix } from "../test/chooseRadix";
import { safeDiagnosticDetails } from "../presentation/diagnosticDetails";
import { beginDiagnosticObservation, recordDiagnosticFailure, useDiagnosticState } from "../presentation/diagnostics";

const bridge = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));
vi.mock("../templates/TemplateWorkspace", () => ({ TemplateWorkspace: ({ onDirtyChange }: { onDirtyChange?: (dirty: boolean) => void }) => <section aria-label="真实模板回调测试"><button onClick={() => onDirtyChange?.(true)}>产生模板草稿</button><button onClick={() => onDirtyChange?.(false)}>完成模板处理</button></section> }));
const repository = basename(process.cwd()) === "frontend" ? resolve(process.cwd(), "..") : process.cwd();

function sourceButtons(){const list=screen.getByRole("list",{name:"来源列表"});return within(list).queryAllByRole("button");}
function firstSourcePage(){for(let i=0;i<10;i++){const prev=screen.queryByRole("button",{name:"上一页来源"});if(!prev||prev.hasAttribute("disabled"))return;fireEvent.click(prev);}throw new Error("pagination did not reach first page");}
function allSourceRows(){firstSourcePage();const seen=new Map<string,string>();for(let i=0;i<10;i++){for(const button of sourceButtons()){expect(button.textContent).not.toMatch(/^(启用|禁用|安装|授权|升级)\s/);const key=button.closest("li")?.getAttribute("data-resource-key");expect(key).toBeTruthy();expect(seen.has(key!)).toBe(false);seen.set(key!,button.textContent??"");}const next=screen.queryByRole("button",{name:"下一页来源"});if(!next||next.hasAttribute("disabled")){firstSourcePage();return seen;}fireEvent.click(next);}throw new Error("pagination exceeded all catalog rows");}
function locateSource(name:RegExp){firstSourcePage();for(let i=0;i<10;i++){const result=sourceButtons().find(button=>name.test(button.textContent??""));if(result)return result;const next=screen.queryByRole("button",{name:"下一页来源"});if(!next||next.hasAttribute("disabled"))break;fireEvent.click(next);}throw new Error(`source not visible through directory pages: ${name}`);}
function locateSourceKey(key:string){firstSourcePage();for(let i=0;i<10;i++){const result=sourceButtons().find(button=>button.closest("li")?.getAttribute("data-resource-key")===key);if(result)return result;const next=screen.queryByRole("button",{name:"下一页来源"});if(!next||next.hasAttribute("disabled"))break;fireEvent.click(next);}throw new Error(`source not visible through directory pages: ${key}`);}

describe("resource source catalog", () => {
  beforeEach(() => { bridge.call.mockReset(); bridge.call.mockResolvedValue({ capabilities: [] }); });

  it("preserves all68 original envelopes/all115conflicts and actual input byte bindings", () => {
    const original = JSON.parse(readFileSync(resolve(repository, "docs/current/OSS-ABSORPTION-SURFACE-CROSSWALK-20261008.json"), "utf8"));
    expect(RESOURCE_CATALOG.entries.map(entry => entry.original_surface)).toEqual(original.entries);
    expect(RESOURCE_CATALOG.entries).toHaveLength(68);
    expect(new Set(RESOURCE_CATALOG.entries.map(entry => entry.stable_key)).size).toBe(68);
    expect(RESOURCE_CATALOG.entries.reduce((sum, entry) => sum + (entry.original_surface.conflicts as unknown[]).length, 0)).toBe(115);
    for (const source of RESOURCE_CATALOG.sources) expect(createHash("sha256").update(readFileSync(resolve(repository, source.path))).digest("hex")).toBe(source.sha256);
  });

  it("shows allseven classes and donor modes without installation or qualification claims", async () => {
    render(<CanonicalResourcesSpace/>);
    await userEvent.setup().click(screen.getByRole("tab",{name:"接入来源与运行设置"}));
    await screen.findByText(/当前没有返回可确认的能力设置/);
    const directory = screen.getByRole("region", { name: "资源目录" });
    expect(directory).toHaveAttribute("data-source-selection","waiting");
    expect(within(directory).getByRole("heading",{name:"选择一项来源"})).toBeVisible();
    expect(within(directory).getByText(/不是能力数量/)).toBeVisible();
    expect([...allSourceRows().keys()]).toEqual(RESOURCE_CATALOG.entries.map(entry=>entry.stable_key));
    const category=screen.getByRole("combobox",{name:"来源类别"});
    category.focus();fireEvent.keyDown(category,{key:"ArrowDown"});expect(await screen.findAllByRole("option")).toHaveLength(8);const all=screen.getByRole("option",{name:"全部来源"});all.focus();fireEvent.keyDown(all,{key:"Escape"});await waitFor(()=>expect(category).toHaveFocus());
    expect(within(directory).queryByRole("button", { name: /^(安装|升级|启用)(?:\s|$)/ })).not.toBeInTheDocument();
    expect(bridge.call).toHaveBeenCalledTimes(1);
    expect(bridge.call).toHaveBeenCalledWith("capabilities_list");
  });

  it("moves focus to the requested page, keeps a filtered selection and restores the search",async()=>{
    const user=userEvent.setup();
    render(<CanonicalResourcesSpace/>);
    await user.click(screen.getByRole("tab",{name:"接入来源与运行设置"}));
    await user.click(sourceButtons()[1]);
    await user.click(screen.getByRole("button",{name:"下一页来源"}));
    expect(sourceButtons()[0]).toHaveFocus();
    await user.click(screen.getByRole("button",{name:"返回所选来源页"}));
    expect(sourceButtons()[1]).toHaveFocus();
    const search=screen.getByRole("textbox",{name:"查找资源"});
    fireEvent.change(search,{target:{value:"nomatch.aaos.000"}});
    expect(screen.getByText(/已选来源不在当前/)).toBeVisible();
    await user.click(screen.getByRole("button",{name:"清空来源筛选"}));
    expect(search).toHaveFocus();
    expect(sourceButtons()[1]).toHaveAttribute("aria-pressed","true");
    expect(bridge.call.mock.calls).toEqual([["capabilities_list"]]);
  });

  it("renders one accessible row action and a decorative category glyph across every resource entry",async()=>{
    render(<CanonicalResourcesSpace/>);
    await userEvent.setup().click(screen.getByRole("tab",{name:"接入来源与运行设置"}));
    await screen.findByText(/当前没有返回可确认的能力设置/);
    const glyphKeys=new Set<string>();
    for(let i=0;i<10;i++){
      for(const button of sourceButtons()){
        const li=button.closest("li")!;
        const icon=button.querySelector("svg.resource-class-icon");
        expect(icon).toHaveAttribute("aria-hidden","true");
        expect(icon).toHaveAttribute("focusable","false");
        expect(button.querySelector(".resources-row-copy > strong")?.textContent?.trim()).toBeTruthy();
        expect(button.querySelector(".resources-row-meta > span:first-child")?.textContent?.trim()).toBeTruthy();
        expect(button.querySelector(".resource-directory-observation")?.textContent?.trim()).toBeTruthy();
        expect(within(li).getAllByRole("button")).toEqual([button]);
        const key=li.getAttribute("data-resource-key")!;expect(glyphKeys.has(key)).toBe(false);glyphKeys.add(key);
      }
      const next=screen.queryByRole("button",{name:"下一页来源"});
      if(!next||next.hasAttribute("disabled"))break;
      fireEvent.click(next);
    }
    expect([...glyphKeys]).toEqual(RESOURCE_CATALOG.entries.map(entry=>entry.stable_key));
    expect(bridge.call.mock.calls).toEqual([["capabilities_list"]]);
  });

  it("uses only the exact registered route and current read to show directory status; filters are readonly and preserve the selected detail",async()=>{
    const user=userEvent.setup();
    const make=(capability:string,enabled:boolean,health:string)=>({capability,enabled,enabled_basis:CAPABILITY_ENABLED_BASIS,health});
    bridge.call.mockResolvedValue({capabilities:[
      make("media.transcribe",true,"handshake_ready"),make("media.video",false,"healthy"),
      {...make("canvas.structure",true,"healthy"),enabled_known:false},make("openmaic",true,"healthy")
    ]});
    render(<CanonicalResourcesSpace/>);
    await user.click(screen.getByRole("tab",{name:"接入来源与运行设置"}));
    await screen.findByText(/已读取 4 项能力状态/);
    const list=screen.getByRole("list",{name:"来源列表"});
    const rows=allSourceRows();expect([...rows.keys()]).toEqual(RESOURCE_CATALOG.entries.map(entry=>entry.stable_key));
    expect(rows.get("fasterwhisper")).toContain("开关已确认启用 · 连接有响应");
    expect(rows.get("ffmpeg")).toContain("开关已确认禁用 · 连接有响应");
    expect(rows.get("jsoncanvas")).toContain("开关状态未知 · 连接有响应");
    expect(rows.get("jsoncanvas")).not.toContain("开关已确认启用");
    expect(rows.get("openmaic")).toContain("无独立操作入口");
    expect(rows.get("openmaic")).not.toContain("连接有响应");
    expect(within(list).queryByRole("button",{name:/^(启用|禁用|安装|授权)\s/})).not.toBeInTheDocument();
    await user.click(locateSource(/FFmpeg/i));
    expect(screen.getByRole("region",{name:"资源目录"})).toHaveAttribute("data-source-selection","selected");
    const filter=screen.getByRole("combobox",{name:"状态筛选"});
    await chooseRadix(filter,"开关启用且连接有响应");
    expect(within(list).getAllByRole("button")).toHaveLength(1);
    expect(within(list).getByRole("button",{name:/faster-whisper/i})).toHaveTextContent("连接有响应");
    const detail=screen.getByRole("complementary",{name:"资源来源详情"});
    expect(detail).toHaveTextContent("FFmpeg");
    expect(detail).toHaveTextContent("已选来源不在当前筛选结果，仍保留其详情");
    await chooseRadix(filter,"开关已确认禁用");
    expect(within(list).getAllByRole("button")).toHaveLength(1);
    expect(within(list).getByRole("button",{name:/FFmpeg/i})).toHaveAttribute("aria-pressed","true");
    await chooseRadix(filter,"状态待确认");
    expect(within(list).getAllByRole("button")).toHaveLength(5);
    expect(within(list).getByRole("button",{name:/JSON Canvas/})).toBeInTheDocument();
    await chooseRadix(filter,"无独立操作入口");
    expect([...allSourceRows().keys()]).toEqual(RESOURCE_CATALOG.entries.filter(entry=>!entry.declared_runtime_route).map(entry=>entry.stable_key));
    await chooseRadix(filter,"全部状态");
    expect([...allSourceRows().keys()]).toEqual(RESOURCE_CATALOG.entries.map(entry=>entry.stable_key));
    expect(bridge.call.mock.calls).toEqual([["capabilities_list"]]);
  });

  it("never carries a previous confirmed directory status through refresh, failure or a stale response",async()=>{
    const user=userEvent.setup();
    const rows={capabilities:[{capability:"media.transcribe",enabled:true,enabled_basis:CAPABILITY_ENABLED_BASIS,health:"handshake_ready"}]};
    let finishOld!:(value:unknown)=>void;
    bridge.call.mockResolvedValueOnce(rows).mockImplementationOnce(()=>new Promise(resolve=>{finishOld=resolve;})).mockRejectedValueOnce(new Error("latest offline"));
    render(<CanonicalResourcesSpace/>);
    await user.click(screen.getByRole("tab",{name:"接入来源与运行设置"}));
    await screen.findByText(/已读取 1 项能力状态/);
    const list=screen.getByRole("list",{name:"来源列表"});
    const speech=()=>within(list).getByRole("button",{name:/faster-whisper/i});
    await user.click(locateSource(/faster-whisper/i));
    const filter=screen.getByRole("combobox",{name:"状态筛选"});
    await chooseRadix(filter,"开关启用且连接有响应");
    expect(within(list).getAllByRole("button")).toHaveLength(1);
    const refresh=screen.getByRole("button",{name:"刷新工作区能力设置"});
    await user.click(refresh);
    expect(within(list).queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByRole("complementary",{name:"资源来源详情"})).toHaveTextContent("正在核对当前状态");
    await user.click(refresh);
    await screen.findByRole("alert");
    await act(async()=>finishOld(rows));
    expect(within(list).queryAllByRole("button")).toHaveLength(0);
    await chooseRadix(filter,"状态待确认");
    expect(within(list).getAllByRole("button")).toHaveLength(7);
    expect(speech()).toHaveTextContent("读取失败 · 状态待确认");
    expect(speech()).not.toHaveTextContent("开关已确认启用");
    expect(speech()).toHaveAttribute("aria-pressed","true");
    expect(bridge.call.mock.calls).toEqual([["capabilities_list"],["capabilities_list"],["capabilities_list"]]);
  });

  it("keeps source fingerprints in diagnostics while preserving the exact evidence", async () => {
    const entry = RESOURCE_CATALOG.entries.find(item => item.qualification.evidence.version.source_refs.length > 0)!;
    render(<CanonicalResourcesSpace/>);
    await userEvent.setup().click(screen.getByRole("tab",{name:"接入来源与运行设置"}));
    await screen.findByText(/当前没有返回可确认的能力设置/);
    const button = locateSourceKey(entry.stable_key);
    await userEvent.setup().click(button);
    const summary = screen.getByText("版本、许可、权限与运行依据");
    expect(summary.closest("details")).not.toHaveAttribute("open");
    await userEvent.setup().click(summary);
    expect(summary.closest("details")).toHaveAttribute("open");
    const evidence = screen.getByRole("region", { name: "版本证据" });
    const diagnostics = renderHook(() => useDiagnosticState());
    expect(evidence).not.toHaveTextContent(entry.qualification.evidence.version.source_refs[0].sha256);
    const diagnostic = within(evidence).getByRole("button", { name: "查看版本证据：版本证据来源与原始登记" });
    expect(diagnostic).toHaveTextContent("查看版本证据");
    await userEvent.setup().click(diagnostic);
    expect(diagnostics.result.current.entries[0].payload).toEqual(entry.qualification.evidence.version);
  });

  it("keeps business observations visible while the selected source's uniquely named evidence opens the existing diagnostic context only on demand", async()=>{
    const user=userEvent.setup();render(<CanonicalResourcesSpace/>);
    await user.click(screen.getByRole("tab",{name:"接入来源与运行设置"}));
    await screen.findByText(/当前没有返回可确认的能力设置/);
    const entry=RESOURCE_CATALOG.entries.find(item=>item.stable_key==="deeptutor")!;
    const dir=screen.getByRole("region",{name:"资源目录"});await user.click(locateSource(/练习与教学反馈/));
    const detail=within(dir).getByRole("complementary",{name:"资源来源详情"});
    expect(within(detail).getByRole("region",{name:"使用条件"})).toBeVisible();
    expect(within(detail).getByRole("region",{name:"使用提醒"})).toBeVisible();
    expect(within(detail).getByRole("region",{name:"资源连接状态"})).toBeVisible();
    const disclosure=within(detail).getByText("版本、许可、权限与运行依据").closest("details")!;
    expect(disclosure).not.toHaveAttribute("open");
    const links=Array.from(detail.querySelectorAll<HTMLButtonElement>("button[data-diagnostic-label]"));
    expect(links.length).toBeGreaterThan(5);
    expect(links.every(link=>disclosure.contains(link))).toBe(true);
    expect(new Set(links.map(link=>link.textContent)).size).toBe(links.length);
    const diag=renderHook(useDiagnosticState);
    await user.click(disclosure.querySelector("summary")!);
    const full=within(detail).getByRole("button",{name:"查看完整来源登记：完整供体与历史冲突登记"});
    await user.click(full);
    expect(diag.result.current.entries[0].payload).toEqual(safeDiagnosticDetails(entry));
    expect(bridge.call.mock.calls).toEqual([["capabilities_list"]]);
  });

  it("searches the lastentry and原冲突, retains declared reasons and frozen activation", async () => {
    const user = userEvent.setup(); render(<CanonicalResourcesSpace/>);
    await userEvent.setup().click(screen.getByRole("tab",{name:"接入来源与运行设置"}));
    await user.type(screen.getByRole("textbox", { name: "查找资源" }), "xyflow");
    await user.click(screen.getByRole("button", { name: /xyflow|XYFlow|xyFlow|React Flow/i }));
    const details = screen.getByRole("complementary", { name: "资源来源详情" });
    expect(details).toHaveTextContent("未来候选");
    expect(within(details).getByRole("region", { name: "使用条件" })).toBeInTheDocument();
    await user.clear(screen.getByRole("textbox", { name: "查找资源" }));
    await user.type(screen.getByRole("textbox", { name: "查找资源" }), "capability-id-is-not-a-declared-route");
    expect(screen.getByText(/筛选结果/)).not.toHaveTextContent("筛选结果 0 项");
  });

  it("distinguishes historical source selection and activation from current connection status", async () => {
    const user = userEvent.setup();
    render(<CanonicalResourcesSpace/>);
    await user.click(screen.getByRole("tab", { name: "接入来源与运行设置" }));
    await screen.findByText(/当前没有返回可确认的能力设置/);
    const detail = screen.getByRole("complementary", { name: "资源来源详情" });
    const findSource = locateSourceKey;

    expect([...allSourceRows().values()].join("\n")).not.toMatch(/DeepTutor|OpenMAIC/i);
    await user.click(locateSource(/互动课件与讲解/));
    expect(within(detail).getByRole("heading", { name: "互动课件与讲解" })).toBeVisible();
    await user.click(locateSource(/练习与教学反馈/));
    const historical=within(detail).getByText("版本、许可、权限与运行依据",{selector:"summary"});
    expect(historical.closest("details")).not.toHaveAttribute("open");
    expect(within(detail).getByRole("region", { name: "使用条件" })).toHaveTextContent("本次任务授权仍需另行确认；历史记录不代表当前可用");
    expect(within(detail).getByText(/登记时选择：当时未选用/)).not.toBeVisible();
    await user.click(historical);expect(within(detail).getByText(/登记时选择：当时未选用/)).toBeVisible();expect(within(detail).getByText(/登记时启用条件：当时冻结/)).toBeVisible();
    expect(within(detail).getByRole("region", { name: "资源连接状态" })).toHaveTextContent("没有独立操作入口；此来源可能仅用于内部组件或参考，不表示可直接使用");
    expect(within(detail).getByRole("region", { name: "资源连接状态" })).not.toHaveTextContent("工作区开关已确认");
    expect(detail).not.toHaveTextContent("当前选择：暂未选用");

    await user.click(findSource("tiptap"));
    const selectedHistory=within(detail).getByText("版本、许可、权限与运行依据",{selector:"summary"});expect(selectedHistory.closest("details")).not.toHaveAttribute("open");await user.click(selectedHistory);expect(within(detail).getByText(/登记时选择：当时选用/)).toBeVisible();
    expect(detail).not.toHaveTextContent("当前选择：当前选用");
  });

  it("shows live route permission separately and does not promote donor qualification", async () => {
    bridge.call.mockResolvedValue({ capabilities: [{ capability: "media.transcribe", enabled: false, enabled_basis: "the workspace's capability record; an absent record means enabled", health: "handshake_ready" }] });
    render(<CanonicalResourcesSpace/>);
    await userEvent.setup().click(screen.getByRole("tab",{name:"接入来源与运行设置"}));
    await screen.findByText(/已读取 1 项能力状态/);
    await userEvent.setup().click(locateSource(/faster-whisper/i));
    const relation = screen.getByRole("region", { name: "资源连接状态" });
    expect(relation).toHaveTextContent("工作区开关已确认禁用");
    expect(relation).toHaveTextContent("尚未确认");
    expect(relation).toHaveTextContent("运行状态与工作区开关不能授予具体任务的执行权限");
    const capabilities = screen.getByRole("region", { name: "工作区能力设置与连接" });
    expect(capabilities).toHaveTextContent("音频转写 · 工作区开关已确认禁用 · 连接状态 连接已响应，运行尚未确认");
    expect(within(capabilities).getByRole("button",{name:"启用音频转写"})).toBeEnabled();
    expect(capabilities).not.toHaveTextContent("media.transcribe");
    expect(capabilities).not.toHaveTextContent("handshake_ready");
    expect(within(screen.getByRole("complementary", { name: "资源来源详情" })).queryByRole("button", { name: /^(启用|安装)(?:\s|$)/ })).not.toBeInTheDocument();
  });

  it("labels unknown permission and health honestly while retaining their exact diagnostic values", async () => {
    const capabilities = [{ capability: "media.video", health: "future_health" }];
    bridge.call.mockResolvedValue({ capabilities });
    render(<CanonicalResourcesSpace/>);
    await userEvent.setup().click(screen.getByRole("tab",{name:"接入来源与运行设置"}));
    const region = screen.getByRole("region", { name: "工作区能力设置与连接" });
    await within(region).findByText(/视频内容处理 · 工作区开关状态未知，暂不可变更或据此执行 · 连接状态 尚未确认/);
    expect(within(region).queryByRole("button", { name: /^(启用|禁用)/ })).not.toBeInTheDocument();
    expect(region).not.toHaveTextContent(/media\.video|future_health|UNKNOWN/);
    const diagnostics = renderHook(useDiagnosticState);
    await userEvent.setup().click(within(region).getByRole("button", { name: "查看运行详情：能力运行详细信息" }));
    expect(diagnostics.result.current.entries[0].payload).toEqual({ state: "read", rows: capabilities });
    expect(bridge.call.mock.calls).toEqual([["capabilities_list"]]);
  });

  it.each([
    {enabled:true}, {enabled:false},
    {enabled:true, enabled_known:false, enabled_basis:"the workspace's capability record; an absent record means enabled"},
    {enabled:false, enabled_known:false, enabled_basis:"the workspace's capability record; an absent record means enabled"},
  ])("rejects unconfirmed UI setting with no write affordance (%j)",async (fields)=>{
    const row={capability:"media.transcribe",health:"handshake_ready",...fields};
    bridge.call.mockResolvedValue({capabilities:[row]});
    render(<CanonicalResourcesSpace/>);
    const user=userEvent.setup();
    await user.click(screen.getByRole("tab",{name:"接入来源与运行设置"}));
    await screen.findByText(/已读取 1 项能力状态/);
    await user.click(locateSource(/faster-whisper/i));
    const relation=screen.getByRole("region",{name:"资源连接状态"});
    const current=screen.getByRole("region",{name:"工作区能力设置与连接"});
    expect(relation).toHaveTextContent("工作区开关状态未知，暂不可变更或据此执行");
    expect(relation).toHaveTextContent("连接已响应，运行尚未确认");
    expect(current).toHaveTextContent("工作区开关状态未知，暂不可变更或据此执行");
    expect(current).not.toHaveTextContent("工作区开关已确认");
    expect(within(current).queryByRole("button",{name:/^(启用|禁用)/})).not.toBeInTheDocument();
    expect(bridge.call.mock.calls).toEqual([["capabilities_list"]]);
  });

  it("explicit 503 capability refusal is not a successful toggle and is never automatically resent",async()=>{
    const basis="the workspace's capability record; an absent record means enabled";
    const known={capability:"text.extract",enabled:true,enabled_basis:basis,health:"handshake_ready"};
    const unknown={...known,enabled:false,enabled_known:false,enabled_basis:"UNKNOWN: the capability record could not be read, so whether this capability is enabled is unknown; execution is refused until the record is readable"};
    const failure=Object.assign(new Error("capability text.extract cannot run: the workspace capability settings could not be read, so its permission state is unknown; execution is refused until the record is readable"),{status:503,body:{schema:"archeaxis.capability-refusal/v1",code:"AAK-CAP-002",capability:"text.extract",capability_state:"UNKNOWN",retryable:true}});
    bridge.call.mockResolvedValueOnce({capabilities:[known]}).mockRejectedValueOnce(failure).mockResolvedValueOnce({capabilities:[unknown]});
    render(<CanonicalResourcesSpace/>);
    const user=userEvent.setup();
    await user.click(screen.getByRole("tab",{name:"接入来源与运行设置"}));
    await user.click(await screen.findByRole("button",{name:"禁用文字解析"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("变更未获确认");
    const current=screen.getByRole("region",{name:"工作区能力设置与连接"});
    expect(current).toHaveTextContent("工作区开关状态未知，暂不可变更或据此执行");
    expect(within(current).queryByRole("button",{name:/^(启用|禁用)/})).not.toBeInTheDocument();
    expect(screen.queryByText(/文字解析已禁用，工作区设置已确认/)).not.toBeInTheDocument();
    expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["capabilities_list","capability_set_enabled","capabilities_list"]);
    expect(bridge.call).toHaveBeenCalledWith("capability_set_enabled",{capability:"text.extract",enabled:false});
  });

  it("keeps the complete catalog when handshake is unavailable or malformed", async () => {
    bridge.call.mockRejectedValue(new Error("offline")); render(<CanonicalResourcesSpace/>);
    await userEvent.setup().click(screen.getByRole("tab",{name:"接入来源与运行设置"}));
    await screen.findByRole("alert"); expect(screen.getByRole("alert")).toHaveTextContent("无法确认工作区能力设置与连接");
    const diagnostics=renderHook(useDiagnosticState);await userEvent.setup().click(screen.getByRole("button",{name:"查看运行详情：能力运行详细信息"}));
    expect(diagnostics.result.current.entries[0].payload).toMatchObject({details:{state:"failed"},error:{message:"offline"}});
    expect([...allSourceRows().keys()]).toEqual(RESOURCE_CATALOG.entries.map(entry=>entry.stable_key));
    bridge.call.mockResolvedValue({ capabilities: [{ capability: "media.video" }, { capability: "media.video" }] });
    await userEvent.setup().click(screen.getByRole("button", { name: "刷新工作区能力设置" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("无法确认工作区能力设置与连接"));
    expect(screen.queryByText(/已读回 2 条/)).not.toBeInTheDocument();
  });

  it("ignores an older successful response after the latest failed read", async () => {
    let resolveOld!: (value: unknown) => void;
    bridge.call.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; })).mockRejectedValueOnce(new Error("latest offline"));
    render(<CanonicalResourcesSpace/>);
    await userEvent.setup().click(screen.getByRole("tab",{name:"接入来源与运行设置"}));
    await userEvent.setup().click(screen.getByRole("button", { name: "刷新工作区能力设置" }));
    await screen.findByRole("alert");
    await act(async () => resolveOld({ capabilities: [{ capability: "old", enabled: true }] }));
    expect(screen.getByRole("alert")).toHaveTextContent("无法确认工作区能力设置与连接");
    expect(screen.queryByText(/old · 权限/)).not.toBeInTheDocument();
  });

  it("changes one explicit setting and confirms a fresh readback rather than optimistic success", async () => {
    const basis = "the workspace's capability record; an absent record means enabled";
    let enabled = true;
    bridge.call.mockImplementation(async (operation, payload) => {
      if (operation === "capability_set_enabled") {
        enabled = payload.enabled;
        return { capability: { capability: "text.extract", enabled, enabled_basis: basis } };
      }
      return { capabilities: [{ capability: "text.extract", enabled, enabled_basis: basis }] };
    });
    render(<CanonicalResourcesSpace/>);
    await userEvent.setup().click(screen.getByRole("tab",{name:"接入来源与运行设置"}));
    await userEvent.setup().click(await screen.findByRole("button", { name: "禁用文字解析" }));
    await screen.findByText(/文字解析已禁用，工作区设置已确认/);
    expect(bridge.call).toHaveBeenCalledWith("capability_set_enabled", { capability: "text.extract", enabled: false });
    await userEvent.setup().click(screen.getByRole("button", { name: "启用文字解析" }));
    await screen.findByText(/文字解析已启用，工作区设置已确认/);
    expect(bridge.call.mock.calls.filter(([op]) => op === "capabilities_list")).toHaveLength(3);
  });

  it("does not repeat an uncertain write; reads the persisted decision even when the ACK is lost", async () => {
    const basis = "the workspace's capability record; an absent record means enabled";
    let enabled = true;
    bridge.call.mockImplementation(async operation => {
      if (operation === "capability_set_enabled") { enabled = false; throw new Error("reply lost"); }
      return { capabilities: [{ capability: "text.extract", enabled, enabled_basis: basis }] };
    });
    render(<CanonicalResourcesSpace/>);
    await userEvent.setup().click(screen.getByRole("tab",{name:"接入来源与运行设置"}));
    await userEvent.setup().click(await screen.findByRole("button", { name: "禁用文字解析" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("变更未获确认");
    expect(await screen.findByRole("button", { name: "启用文字解析" })).toBeEnabled();
    expect(bridge.call.mock.calls.filter(([op]) => op === "capability_set_enabled")).toHaveLength(1);
    expect(screen.queryByText(/已禁用，工作区设置已确认/)).not.toBeInTheDocument();
    const diagnostics = renderHook(useDiagnosticState);
    await userEvent.setup().click(screen.getByRole("button", { name: "查看变更未确认详情：能力变更未确认" }));
    expect(diagnostics.result.current.entries[0].payload).toMatchObject({message:"reply lost"});
    expect(bridge.call.mock.calls.filter(([op]) => op === "capability_set_enabled")).toHaveLength(1);
  });

  it("opens the exact failed readback without a second read or write", async () => {
    const basis = "the workspace's capability record; an absent record means enabled";
    const row = { capability: "text.extract", enabled: true, enabled_basis: basis };
    const cause = Object.assign(new Error("readback interrupted"), { status: 503 });
    bridge.call.mockResolvedValueOnce({ capabilities: [row] })
      .mockResolvedValueOnce({ capability: { ...row, enabled: false } })
      .mockImplementationOnce(async () => {
        recordDiagnosticFailure("capabilities_list", cause, beginDiagnosticObservation());
        throw cause;
      });
    const user = userEvent.setup();
    render(<CanonicalResourcesSpace/>);
    await user.click(screen.getByRole("tab", {name:"接入来源与运行设置"}));
    await user.click(await screen.findByRole("button", {name:"禁用文字解析"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("文字解析的变更未获确认");
    const diagnostics = renderHook(useDiagnosticState);
    const source = diagnostics.result.current.entries.find(e => e.automatic && (e.payload as {status?:number})?.status === 503)!;
    expect(source).toBeDefined();
    act(() => recordDiagnosticFailure("capabilities_list", {status:401}, beginDiagnosticObservation()));
    await user.click(screen.getByRole("button", { name:"查看运行详情：能力运行详细信息" }));
    expect(diagnostics.result.current.selected).toBe(source.sequence);
    expect(bridge.call.mock.calls.map(([op]) => op)).toEqual(["capabilities_list","capability_set_enabled","capabilities_list"]);
  });

  it("rejects a mismatched ACK and a readback that contradicts the requested setting", async () => {
    const basis = "the workspace's capability record; an absent record means enabled";
    bridge.call.mockImplementation(async operation => operation === "capability_set_enabled"
      ? { capability: { capability: "text.extract", enabled: false, enabled_basis: basis } }
      : { capabilities: [{ capability: "text.extract", enabled: true, enabled_basis: basis }] });
    render(<CanonicalResourcesSpace/>);
    await userEvent.setup().click(screen.getByRole("tab",{name:"接入来源与运行设置"}));
    await userEvent.setup().click(await screen.findByRole("button", { name: "禁用文字解析" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("变更未获确认");
    expect(screen.queryByText(/已禁用，工作区设置已确认/)).not.toBeInTheDocument();
    expect(() => readCapabilityDecision({ capability: { capability: "another", enabled: false, enabled_basis: basis } }, "text.extract", false)).toThrow();
    expect(() => readCapabilityDecision({ capability: { capability: "text.extract", enabled: "false", enabled_basis: basis } }, "text.extract", false)).toThrow();
  });

  it("locks refresh and duplicate decisions while one setting write is pending", async () => {
    const basis = "the workspace's capability record; an absent record means enabled";
    let finish!: (value: unknown) => void;
    let enabled = true;
    bridge.call.mockImplementation(operation => operation === "capability_set_enabled"
      ? new Promise(resolve => { finish = resolve; })
      : Promise.resolve({ capabilities: [{ capability: "text.extract", enabled, enabled_basis: basis }] }));
    render(<CanonicalResourcesSpace/>);
    await userEvent.setup().click(screen.getByRole("tab",{name:"接入来源与运行设置"}));
    await userEvent.setup().click(await screen.findByRole("button", { name: "禁用文字解析" }));
    expect(screen.getByRole("button", { name: "刷新工作区能力设置" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "禁用文字解析" })).not.toBeInTheDocument();
    enabled = false;
    await act(async () => finish({ capability: { capability: "text.extract", enabled, enabled_basis: basis } }));
    await screen.findByText(/已禁用，工作区设置已确认/);
    expect(bridge.call.mock.calls.filter(([op]) => op === "capability_set_enabled")).toHaveLength(1);
  });

  it("blocks tab unmount while templates are dirty and publishes only its own owner", async () => {
    const seen: { owner: string; dirty: boolean }[] = [];
    const listener = (event: Event) => seen.push((event as CustomEvent).detail);
    window.addEventListener("archeaxis-draft-dirty", listener);
    const dirty = vi.fn(); const user = userEvent.setup();
    const view = render(<CanonicalResourcesSpace onDirtyChange={dirty}/>);
    await user.click(screen.getByRole("tab", { name: "学科模板" }));
    await user.click(screen.getByRole("button", { name: "产生模板草稿" }));
    await user.click(screen.getByRole("tab", { name: "接入来源与运行设置" }));
    expect(screen.getByRole("region", { name: "真实模板回调测试" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("未保存修改或待确认操作");
    expect(seen.at(-1)?.dirty).toBe(true); expect(dirty).toHaveBeenLastCalledWith(true);
    await user.click(screen.getByRole("button", { name: "完成模板处理" }));
    await user.click(screen.getByRole("tab", { name: "接入来源与运行设置" }));
    expect(screen.getByRole("region", { name: "资源目录" })).toBeInTheDocument();
    view.unmount(); expect(seen.at(-1)?.dirty).toBe(false);
    expect(new Set(seen.map(event => event.owner)).size).toBe(1);
    window.removeEventListener("archeaxis-draft-dirty", listener);
  });


  it("opens real extension sources by default, focuses one existing switch, and lists only the six unintegrated resource futures",async()=>{
    const basis=CAPABILITY_ENABLED_BASIS;
    bridge.call.mockResolvedValue({capabilities:[{capability:"media.transcribe",enabled:true,enabled_basis:basis,health:"healthy"}]});
    const user=userEvent.setup();render(<CanonicalResourcesSpace/>);
    expect(screen.getByRole("tab",{name:"接入来源与运行设置"})).toHaveAttribute("aria-selected","true");
    await screen.findByText(/已读取 1 项能力状态/);const source=locateSource(/faster-whisper/i);await user.click(source);
    const focus=screen.getByRole("button",{name:"禁用音频转写"});await user.click(screen.getByRole("button",{name:"定位此来源的工作区开关"}));expect(focus).toHaveFocus();
    expect(screen.getAllByRole("button",{name:"禁用音频转写"})).toHaveLength(1);
    await user.click(locateSource(/互动课件与讲解/));expect(screen.queryByRole("button",{name:"定位此来源的工作区开关"})).toBeNull();
    const planned=screen.getByText("尚未接入的扩展计划（6 项）",{selector:"summary"});await user.click(planned);
    const container=planned.closest("details")!;expect([...container.querySelectorAll('[data-planned-slot]')].map(node=>node.getAttribute("data-planned-slot"))).toEqual(["F18","F20","F21","F22","F23","F26"]);
    for(const slot of FUTURE_SLOTS.filter(slot=>slot.landing_page==="P15")){
      const item=container.querySelector<HTMLElement>(`[data-planned-slot="${slot.id}"]`)!;
      expect(within(item).getByRole("heading",{name:futureTitles[slot.id]})).toBeVisible();
      expect(within(item).getByText("规划范围："+futurePlanningScope(slot.id))).toBeVisible();
    }
    expect(container).toHaveTextContent("未接入、未确认安装、未启用、未授权");expect(within(container).queryByRole("button")).toBeNull();
    expect(bridge.call.mock.calls).toEqual([["capabilities_list"]]);
  });
  it("invalidates a pending old-workspace toggle, suppresses stale ACK, and never reads or writes while restoring",async()=>{
    const known={capability:"text.extract",enabled:true,enabled_basis:CAPABILITY_ENABLED_BASIS};let finish!:(value:unknown)=>void;
    bridge.call.mockResolvedValueOnce({capabilities:[known]}).mockImplementationOnce(()=>new Promise(resolve=>finish=resolve)).mockResolvedValueOnce({capabilities:[{...known,enabled:false}]});
    const dirty=vi.fn(),user=userEvent.setup(),seen:boolean[]=[];const listen=(e:Event)=>seen.push((e as CustomEvent).detail.dirty);window.addEventListener("archeaxis-draft-dirty",listen);
    try{render(<CanonicalResourcesSpace onDirtyChange={dirty}/>);await user.click(await screen.findByRole("button",{name:"禁用文字解析"}));expect(seen.at(-1)).toBe(true);expect(dirty).toHaveBeenLastCalledWith(true);
      act(()=>window.dispatchEvent(new Event("workspace-restore-start")));expect(screen.getByText(/工作区正在恢复，暂停读取/)).toBeVisible();const refresh=screen.getByRole("button",{name:"刷新工作区能力设置"});expect(refresh).toBeDisabled();expect(screen.queryByRole("button",{name:"禁用文字解析"})).toBeNull();expect(seen.at(-1)).toBe(false);
      act(()=>{window.dispatchEvent(new Event("workspace-invalidated"));window.dispatchEvent(new Event("workspace-restore-finish"));});expect(refresh).toBeEnabled();expect(screen.getByText(/工作区已变化，请重新读取/)).toBeVisible();
      await user.click(refresh);const next=await screen.findByRole("button",{name:"启用文字解析"});expect(next).toBeEnabled();
      await act(async()=>finish({capability:{...known,enabled:false}}));expect(next).toBeEnabled();expect(screen.queryByText(/文字解析已禁用，工作区设置已确认/)).toBeNull();expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["capabilities_list","capability_set_enabled","capabilities_list"]);
    }finally{window.removeEventListener("archeaxis-draft-dirty",listen);}
  });
  it("publishes global dirty until a normal toggle has its new exact readback",async()=>{
    const known={capability:"text.extract",enabled:true,enabled_basis:CAPABILITY_ENABLED_BASIS};let finish!:(value:unknown)=>void;
    bridge.call.mockResolvedValueOnce({capabilities:[known]}).mockResolvedValueOnce({capability:{...known,enabled:false}}).mockImplementationOnce(()=>new Promise(resolve=>finish=resolve));
    const dirty=vi.fn(),user=userEvent.setup();render(<CanonicalResourcesSpace onDirtyChange={dirty}/>);await user.click(await screen.findByRole("button",{name:"禁用文字解析"}));await waitFor(()=>expect(finish).toBeTypeOf("function"));expect(dirty).toHaveBeenLastCalledWith(true);
    await user.click(screen.getByRole("tab",{name:"学科模板"}));expect(screen.getByRole("tab",{name:"接入来源与运行设置"})).toHaveAttribute("aria-selected","true");expect(screen.queryByText(/已禁用，工作区设置已确认/)).toBeNull();
    await act(async()=>finish({capabilities:[{...known,enabled:false}]}));await screen.findByText(/已禁用，工作区设置已确认/);expect(dirty).toHaveBeenLastCalledWith(false);
  });

  it("keeps the selected real source and all connection/future actions across local pages, searches all 68, and focuses its existing details",async()=>{
    const user=userEvent.setup();render(<CanonicalResourcesSpace/>);await screen.findByText(/当前没有返回可确认的能力设置/);
    expect(sourceButtons()).toHaveLength(8);expect(screen.getByRole("button",{name:"上一页来源"})).toBeDisabled();expect(screen.getByText("第 1 / 9 页 · 68 项")).toBeVisible();
    const last=locateSourceKey(RESOURCE_CATALOG.entries.at(-1)!.stable_key);await user.click(last);
    const detail=screen.getByRole("complementary",{name:"资源来源详情"});expect(within(detail).getByRole("heading",{level:3})).toHaveFocus();expect(screen.getByText("第 9 / 9 页 · 68 项")).toBeVisible();expect(screen.getByRole("button",{name:"下一页来源"})).toBeDisabled();
    fireEvent.click(screen.getByRole("button",{name:"上一页来源"}));expect(detail).toHaveTextContent("已选来源位于第 9 页，详情仍保留");await user.click(screen.getByRole("button",{name:"返回所选来源页"}));expect(screen.getByText("第 9 / 9 页 · 68 项")).toBeVisible();
    expect(sourceButtons().find(button=>button.closest("li")?.getAttribute("data-resource-key")===RESOURCE_CATALOG.entries.at(-1)!.stable_key)).toHaveAttribute("aria-pressed","true");
    fireEvent.change(screen.getByRole("textbox",{name:"查找资源"}),{target:{value:"xyflow"}});expect(within(screen.getByRole("list",{name:"来源列表"})).getByRole("button",{name:/xyflow|React Flow/i})).toBeVisible();
    fireEvent.change(screen.getByRole("textbox",{name:"查找资源"}),{target:{value:""}});expect(screen.getByText("第 1 / 9 页 · 68 项")).toBeVisible();expect([...allSourceRows().keys()]).toEqual(RESOURCE_CATALOG.entries.map(entry=>entry.stable_key));
    expect(screen.getByRole("region",{name:"工作区能力设置与连接"})).toBeVisible();expect(screen.getByText("尚未接入的扩展计划（6 项）",{selector:"summary"})).toBeVisible();expect(bridge.call.mock.calls).toEqual([["capabilities_list"]]);
  });

  it("keeps raw conflict totals and historical names behind their existing disclosures while usage limits stay visible",async()=>{
    const user=userEvent.setup();render(<CanonicalResourcesSpace/>);await screen.findByText(/当前没有返回可确认的能力设置/);
    const dir=screen.getByRole("region",{name:"资源目录"});expect(within(dir).getByText(/历史登记 68 项来源，原始登记冲突 115 条/)).not.toBeVisible();
    const source=locateSourceKey("apachetika");expect(source).toHaveTextContent("Apache Tika");expect(source).not.toHaveTextContent("apache/tika");await user.click(source);
    const detail=screen.getByRole("complementary",{name:"资源来源详情"});expect(within(detail).getByRole("region",{name:"使用条件"})).toHaveTextContent("本次任务授权仍需另行确认");expect(within(detail).getByText(/登记时选择/)).not.toBeVisible();
    await user.click(within(detail).getByText("版本、许可、权限与运行依据",{selector:"summary"}));expect(within(detail).getByText(/登记时选择/)).toBeVisible();
    await user.click(within(dir).getByText("资源目录登记与启用规则",{selector:"summary"}));expect(within(dir).getByText(/历史登记 68 项来源，原始登记冲突 115 条/)).toBeVisible();expect(bridge.call.mock.calls).toEqual([["capabilities_list"]]);
  });

  it.each([null, {}, { capabilities: null }, { capabilities: [null] }, { capabilities: [{ capability: "x", enabled: "yes" }] }, { capabilities: [{ capability: "x", health: 4 }] }])("rejects partial handshake %j", value => {
    expect(() => readResourceHandshake(value)).toThrow();
  });
});

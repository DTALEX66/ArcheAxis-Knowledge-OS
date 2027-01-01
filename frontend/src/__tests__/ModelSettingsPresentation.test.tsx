import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {render,screen,waitFor,within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {ModelConfigurationPanel} from "../components/ModelConfigurationPanel";
import {chooseRadix} from "../test/chooseRadix";
import type {ModelConfiguration} from "../api/generated/model-configuration-contract";

const core=vi.hoisted(()=>vi.fn());
vi.mock("../api/core",()=>({coreCommand:core}));
const local={endpoint:"http://127.0.0.1:1234/v1",protocol:"openai" as const,model:"same-model",credential_ref:null,max_tokens:512,timeout_s:20};
const cloud={endpoint:"https://cloud.invalid/v1",protocol:"openai-buffered" as const,model:"cloud-model",credential_ref:null,max_tokens:512,timeout_s:40};
const initial:ModelConfiguration={schema:"archeaxis.model-configuration/v1",revision:3,workspace_id:"a".repeat(32),restore_epoch:"synthetic",profiles:{local,cloud},bindings:[{purpose:"answer",lane:"deep",profile_id:"local"}]};
beforeEach(()=>{core.mockReset().mockImplementation(async(op,args)=>op==="model_configuration_get"?initial:{...args.body.configuration,revision:4});});
afterEach(()=>vi.unstubAllGlobals());
async function open(){
 const user=userEvent.setup();
 render(<ModelConfigurationPanel/>);await user.click(screen.getByRole("button",{name:"读取模型配置"}));return user;
}
it("seven settings categories with real purpose bindings, filter preserves selection and never writes",async()=>{
 const user=await open();
 const matrix=screen.getByRole("table");
 expect(within(matrix).getAllByRole("row")).toHaveLength(20);
 expect(screen.getByRole("heading",{name:"主模型"})).toBeVisible();
 for(const category of ["语言","视觉","检索","音频","科研","生成扩展"]) expect(within(matrix).getByText(category,{exact:true})).toBeVisible();
 expect(screen.getByLabelText("本机语音识别")).toBeEnabled();
 expect(screen.getByLabelText("本机语音合成")).toBeEnabled();
 expect(screen.queryByLabelText("文档核验 / 快速")).toBeNull();
 expect(screen.getByLabelText("文档核验 / 深度")).toBeEnabled();
 for(const p of ["AI 回答","AI 复测","材料问答","日常陪伴","学习课程","视觉理解","识别辅助","向量嵌入","检索重排","科研分析"]){
  for(const lane of ["快速","深度"])expect(screen.getByLabelText(p+" / "+lane)).toBeEnabled();
 }
 await chooseRadix(screen.getByRole("combobox",{name:"配置范围"}),"云端配置");
 expect(screen.getByLabelText("选择配置")).toHaveValue("local");
 expect(screen.getByText("当前配置不匹配筛选，保留当前选择。")).toBeVisible();
 await user.type(screen.getByLabelText("查找配置"),"not-found");
 expect(screen.getByLabelText("选择配置")).toHaveValue("local");
 await user.click(screen.getByRole("button",{name:"清空配置搜索"}));
 await user.selectOptions(screen.getByLabelText("选择配置"),"cloud");
 expect(screen.getByLabelText("模型名称")).toHaveValue("cloud-model");
 expect(core.mock.calls).toEqual([["model_configuration_get"]]);
});
it("cloud is only eligible for material purpose; credential stored explicitly, route change clears ref; save remains CAS",async()=>{
 const invoke=vi.fn(async()=> "aak_cred_"+"f".repeat(32));vi.stubGlobal("__TAURI__",{core:{invoke}});
 const user=await open();
 expect(within(screen.getByLabelText("AI 回答 / 快速")).queryByRole("option",{name:"cloud"})).toBeNull();
 expect(within(screen.getByLabelText("材料问答 / 快速")).getByRole("option",{name:"cloud"})).toBeInTheDocument();
 await user.selectOptions(screen.getByLabelText("选择配置"),"cloud");
 expect(screen.getByRole("button",{name:"测试连接"})).toBeDisabled();
 const secret=screen.getByLabelText("新增云端密钥");
 await user.type(secret,"synthetic-only-key");
 expect(invoke).not.toHaveBeenCalled();
 await user.click(screen.getByRole("button",{name:"存入本机安全存储"}));
 await waitFor(()=>expect(screen.getByLabelText("凭证引用")).toHaveValue("aak_cred_"+"f".repeat(32)));
 expect(secret).toHaveValue("");
 expect(core.mock.calls).toEqual([["model_configuration_get"]]);
 await user.clear(screen.getByLabelText("云端 HTTPS 服务地址"));
 await user.type(screen.getByLabelText("云端 HTTPS 服务地址"),"https://other.invalid/v1");
 expect(screen.getByLabelText("凭证引用")).toHaveValue("");
 expect(invoke).toHaveBeenCalledTimes(1);
 await user.type(secret,"second-test");
 await user.click(screen.getByRole("button",{name:"存入本机安全存储"}));
 await user.selectOptions(screen.getByLabelText("材料问答 / 深度"),"cloud");
 await user.click(screen.getByRole("button",{name:"保存配置与用途绑定"}));
 await screen.findByText(/已保存版本 4/);
 const write=core.mock.calls.find(c=>c[0]==="model_configuration_put")![1].body;
 expect(write.expected_revision).toBe(3);
 expect(write.configuration.profiles.local).toEqual(local);
 expect(write.configuration.profiles.cloud.credential_ref).toBe("aak_cred_"+"f".repeat(32));
 expect(write.configuration.bindings).toContainEqual({purpose:"material",lane:"deep",profile_id:"cloud"});
 expect(JSON.stringify(write)).not.toContain("second-test");
});
it("local inventory has stable same-name IDs; real Radix source and search are not requests, preserve selected route",async()=>{
 const invoke=vi.fn(async()=>({schema:"archeaxis.local-model-inventory/v1",models:["same","another"],loaded_status:"UNKNOWN",inference_status:"NOT_EXECUTED"}));
 vi.stubGlobal("__TAURI__",{core:{invoke}});
 const user=await open();
 await user.click(screen.getByRole("button",{name:"从本机目录选择模型"}));
 await screen.findByText(/筛选 4 \/ 4 个模型/);
 expect(invoke).toHaveBeenCalledTimes(2);
 const fast=screen.getByLabelText("快速模型");
 await user.selectOptions(fast,within(fast).getByRole("option",{name:/same · LM Studio/}));
 await chooseRadix(screen.getByRole("combobox",{name:"本机目录来源"}),"Ollama");
 expect(fast).toHaveValue(JSON.stringify(["openai","http://127.0.0.1:1234/v1","same"]));
 expect(within(fast).queryByRole("option",{name:/another · LM Studio/})).toBeNull();
 await user.type(screen.getByLabelText("查找本机模型"),"none-matched");
 expect(screen.getByText(/筛选 0 \/ 4 个模型。已选模型保留/)).toBeVisible();
 expect(invoke).toHaveBeenCalledTimes(2);
 await user.click(screen.getByRole("button",{name:"清空本机模型搜索"}));
 const deep=screen.getByLabelText("深度模型");
 await user.selectOptions(deep,within(deep).getByRole("option",{name:/same · Ollama/}));
 await user.click(screen.getByRole("button",{name:"应用到草稿"}));
 await screen.findByText(/已补齐缺失的用途绑定/);
 expect(core.mock.calls).toEqual([["model_configuration_get"]]);
 await user.click(screen.getByRole("button",{name:"保存配置与用途绑定"}));
 const write=core.mock.calls.find(c=>c[0]==="model_configuration_put")![1].body.configuration;
 expect(write.profiles.local).toEqual(local);
 expect(write.profiles.cloud).toEqual(cloud);
 expect(write.bindings).toContainEqual(initial.bindings[0]);
 expect(write.profiles[write.bindings.find((x:any)=>x.purpose==="material"&&x.lane==="fast").profile_id].protocol).toBe("openai");
 expect(write.profiles[write.bindings.find((x:any)=>x.purpose==="material"&&x.lane==="deep").profile_id].protocol).toBe("ollama");
 expect(invoke).toHaveBeenCalledTimes(2);
});
it("a rejected CAS keeps draft and does not retry, real confirm can retain it",async()=>{
 core.mockImplementation(async op=>{if(op==="model_configuration_get")return initial;throw {status:409};});
 const user=await open();
 await user.type(screen.getByLabelText("模型名称"),"-draft");
 await user.click(screen.getByRole("button",{name:"保存配置与用途绑定"}));
 await screen.findByText(/保存被拒绝/);
 await user.click(screen.getByRole("button",{name:"读取模型配置"}));
 await user.click(screen.getByRole("button",{name:"保留草稿"}));
 expect(screen.getByLabelText("模型名称")).toHaveValue("same-model-draft");
 expect(core.mock.calls.map(c=>c[0])).toEqual(["model_configuration_get","model_configuration_put"]);
});
it("local test confirms inventory only and preserves config on failure",async()=>{
 const invoke=vi.fn().mockResolvedValueOnce({schema:"archeaxis.local-model-inventory/v1",models:["same-model"],loaded_status:"UNKNOWN",inference_status:"NOT_EXECUTED"}).mockRejectedValueOnce({code:"HTTP_FAILURE",status:503});
 vi.stubGlobal("__TAURI__",{core:{invoke}});
 const user=await open();
 await user.click(screen.getByRole("button",{name:"测试连接"}));
 expect(await screen.findByText(/已找到模型，尚未测试回答/)).toBeVisible();
 await user.click(screen.getByRole("button",{name:"测试连接"}));
 expect(await screen.findByRole("alert")).toBeVisible();
 expect(screen.getByLabelText("模型名称")).toHaveValue("same-model");
 expect(core.mock.calls).toEqual([["model_configuration_get"]]);
});

import {futureHostFixture,HOST_FIXTURE_SCOPE} from "../test/futureHostFixture";
it("future model seam observes saved response scope and exact revision only, not model/credential details or a permission",async()=>{
 const h=await futureHostFixture();core.mockImplementation(async(op)=>op==="model_configuration_get"?{...initial,restore_epoch:HOST_FIXTURE_SCOPE.restoreEpoch}:Promise.reject(new Error(op)));
 const user=userEvent.setup();render(h.wrap(<ModelConfigurationPanel futureHostActive/>));
 await user.click(screen.getByRole("button",{name:"读取模型配置"}));
 await waitFor(()=>expect(h.spy.mock.calls.at(-1)?.[1].object?.version.state).toBe("fixed"));
 const calls=h.spy.mock.calls.slice(-2);expect(calls.every(([,c])=>c.scope?.workspaceId===HOST_FIXTURE_SCOPE.workspaceId&&c.objectScope?.restoreEpoch===HOST_FIXTURE_SCOPE.restoreEpoch&&c.object?.version.state==="fixed"&&c.object.version.revision==="3")).toBe(true);
 expect(h.spy.mock.results.slice(-2).every(r=>r.value?.authorized===false&&r.value?.renderSlot===false)).toBe(true);
 expect(document.querySelectorAll("[data-future-host-plan]")).toHaveLength(2);
 await user.click(screen.getByRole("button",{name:"自定义供应商与模型"}));
 expect(document.querySelector(".future-host-plans")).toBeNull();
 await user.click(screen.getByRole("button",{name:"取消"}));
 expect(document.querySelectorAll("[data-future-host-plan]")).toHaveLength(2);
 await user.type(screen.getByLabelText("模型名称")," changed");
 expect(document.querySelector(".future-host-plans")).toBeNull();
 expect(core.mock.calls).toEqual([["model_configuration_get"]]);expect(h.call).toHaveBeenCalledTimes(1);h.spy.mockRestore();
});

it("shows binding, directory and fixed-text receipt independently of business evidence; draft never inherits a saved probe",async()=>{
 const user=await open();
 const bound=screen.getByLabelText("AI 回答 / 深度");
 const missing=screen.getByLabelText("AI 回答 / 快速");
 expect(bound).toHaveAccessibleDescription("已配置 · 目录未检测 · 文本未检测 · 本用途业务未核");
 expect(missing).toHaveAccessibleDescription("未配置");
 expect(core.mock.calls).toEqual([["model_configuration_get"]]);
 core.mockImplementation(async(op,args)=>{
   if(op==="model_configuration_probe")return {operation:args.body.operation,profile_id:"local",revision:3,
     status:args.body.operation==="inventory"?"DIRECTORY_READ":"INFERENCE_PASSED",models:args.body.operation==="inventory"?["same-model"]:[],
     observed_model:args.body.operation==="inventory"?null:"same-model",usage:null};
   throw new Error("unexpected operation");
 });
 await user.click(screen.getByRole("button",{name:"读取已保存连接目录"}));
 await screen.findByText(/目录读取成功/);
 expect(bound).toHaveAccessibleDescription("已配置 · 目录已读 · 文本未检测 · 本用途业务未核");
 await user.click(screen.getByLabelText(/允许本次固定合成文本推理/));
 await user.click(screen.getByRole("button",{name:"验证固定文本推理"}));
 await screen.findByText(/固定合成文本推理通过/);
 expect(bound).toHaveAccessibleDescription("已配置 · 目录已读 · 固定文本检测通过 · 本用途业务未核");
 await user.selectOptions(missing,"local");
 expect(missing).toHaveAccessibleDescription("配置草稿 · 待保存");
 expect(bound).toHaveAccessibleDescription("配置草稿 · 待保存");
 expect(core.mock.calls.filter(([op])=>op==="model_configuration_probe")).toHaveLength(2);
});

it("retains old local credentials, prevents new use and clears only a draft reference",async()=>{
 const oldProfile={...local,credential_ref:"aak_cred_"+"b".repeat(32)};
 const legacy:ModelConfiguration={...initial,profiles:{local:oldProfile,second:{...local,model:"second"}},bindings:[{purpose:"answer",lane:"deep",profile_id:"local"}]};
 core.mockImplementation(async(op,args)=>op==="model_configuration_get"?legacy:{...args.body.configuration,revision:4});
 const user=await open();
 expect(screen.getByLabelText("AI 回答 / 深度")).toHaveValue("local");
 expect(screen.getByLabelText("AI 回答 / 深度")).toHaveAccessibleDescription(/旧本机凭证引用不支持执行/);
 expect(within(screen.getByLabelText("AI 复测 / 快速")).queryByRole("option",{name:"local"})).toBeNull();
 expect(screen.getByRole("button",{name:"加入当前模型至快速主模型"})).toBeDisabled();
 expect(screen.queryByRole("button",{name:"读取已保存连接目录"})).toBeNull();
 expect(screen.getByText("本机旧凭证引用不支持执行")).toBeVisible();
 await user.click(screen.getByRole("button",{name:"清除本机旧凭证引用"}));
 expect(core.mock.calls).toEqual([["model_configuration_get"]]);
 expect(screen.getByLabelText("AI 回答 / 深度")).toHaveAccessibleDescription("配置草稿 · 待保存");
 expect(screen.queryByRole("button",{name:"读取已保存连接目录"})).toBeNull();
 await user.click(screen.getByRole("button",{name:"保存配置与用途绑定"}));
 await screen.findByText(/已保存版本 4/);
 const write=core.mock.calls.find(c=>c[0]==="model_configuration_put")![1].body;
 expect(write.expected_revision).toBe(3);
 expect(write.configuration.profiles.local).toEqual({...oldProfile,credential_ref:null});
 expect(write.configuration.profiles.second).toEqual(legacy.profiles.second);
 expect(write.configuration.bindings).toEqual(legacy.bindings);
 expect(screen.getByRole("button",{name:"读取已保存连接目录"})).toBeEnabled();
 expect(screen.getByLabelText("AI 回答 / 深度")).toHaveAccessibleDescription("已配置 · 目录未检测 · 文本未检测 · 本用途业务未核");
 expect(core.mock.calls.map(c=>c[0])).toEqual(["model_configuration_get","model_configuration_put"]);
});

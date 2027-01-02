import {beforeEach,afterEach,it,expect,vi} from "vitest";
import {render,screen,waitFor,within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {ModelConfigurationPanel} from "../components/ModelConfigurationPanel";
import {DiagnosticCenter} from "../components/DiagnosticConsole";
import {MachineAnswerPanel} from "../components/MachineAnswerPanel";
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const profile={endpoint:"http://127.0.0.1:1234/v1",protocol:"openai",model:"configured",credential_ref:null,max_tokens:512,timeout_s:20};
const configuration={schema:"archeaxis.model-configuration/v1",workspace_id:"a".repeat(32),restore_epoch:"initial",revision:3,profiles:{local:profile},bindings:[{purpose:"answer",lane:"deep",profile_id:"local"}]};
const onSaved=vi.fn();
beforeEach(()=>{bridge.call.mockReset();onSaved.mockClear();});
afterEach(()=>{
 window.removeEventListener("archeaxis-model-configuration-saved",onSaved);
 vi.unstubAllGlobals();
});

it.each(["http://127.0.0.1:8100","http://[::1]:8101/"])("keeps old profiles byte-for-byte and saves a new OpenAI root where the directory was tested: %s",async endpoint=>{
 const legacy={...profile,endpoint:"http://127.0.0.1:1234"};
 const native={...profile,protocol:"ollama",endpoint:"http://127.0.0.1:11434"};
 const initial={...configuration,profiles:{local:legacy,native}};
 bridge.call.mockImplementation(async(op,p)=>op==="model_configuration_get"?initial:{...p.body.configuration,revision:4});
 const fetcher=vi.fn().mockImplementation(async()=>Response.json({data:[{id:"manual"}]}));
 vi.stubGlobal("fetch",fetcher);
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);
 await user.click(screen.getByText("读取模型配置"));
 await user.click(screen.getByText("新增本地配置"));
 const base=endpoint.replace(/\/$/,"")+"/v1";
 await user.type(screen.getByLabelText("本地服务地址"),endpoint.replace("[","[["));
 await user.type(screen.getByLabelText("模型名称"),"manual");
 await user.click(screen.getByText("测试连接"));
 expect(fetcher.mock.calls.map(([url])=>url)).toEqual([base+"/models"]);
 await user.selectOptions(screen.getByLabelText("选择配置"),"local");
 expect(screen.getByLabelText("本地服务地址")).toHaveValue(legacy.endpoint);
 expect(bridge.call.mock.calls).toEqual([["model_configuration_get"]]);
 expect(screen.getByText("local-2 将保存为 "+base)).toBeVisible();
 expect(screen.getByText(/已保留原服务地址/)).toBeVisible();
 await user.click(screen.getByText("保存配置与用途绑定"));
 const write=bridge.call.mock.calls[1][1].body.configuration;
 expect(write.profiles["local-2"].endpoint).toBe(base);
 expect(write.profiles.local).toEqual(legacy);
 expect(write.profiles.native).toEqual(native);
 expect(write.bindings).toEqual(initial.bindings);
});

it("leaves an existing OpenAI root unchanged on a budget edit and binds /v1 only after explicitly changing the destination",async()=>{
 const initial={...configuration,profiles:{local:{...profile,endpoint:"http://127.0.0.1:9000"}}};
 bridge.call.mockImplementation(async(op,p)=>op==="model_configuration_get"?initial:{...p.body.configuration,revision:p.body.expected_revision+1});
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);
 await user.click(screen.getByText("读取模型配置"));
 await user.clear(screen.getByLabelText("最大输出 token"));
 await user.type(screen.getByLabelText("最大输出 token"),"1024");
 await user.click(screen.getByText("保存配置与用途绑定"));
 expect(bridge.call.mock.calls[1][1].body.configuration.profiles.local).toEqual({...initial.profiles.local,max_tokens:1024});
 await user.clear(screen.getByLabelText("本地服务地址"));
 await user.type(screen.getByLabelText("本地服务地址"),"http://127.0.0.1:9001");
 expect(screen.getByText("local 将保存为 http://127.0.0.1:9001/v1")).toBeVisible();
 await user.click(screen.getByText("保存配置与用途绑定"));
 expect(screen.getByLabelText("本地服务地址")).toHaveValue("http://127.0.0.1:9001/v1");
 expect(bridge.call.mock.calls[2][1].body.expected_revision).toBe(4);
});

it("opens the actual material DEEP binding without rewriting its old budget, then saves only the explicit budget edit",async()=>{
 const initial={...configuration,profiles:{unrelated:profile,deep:{...profile,model:"deep-model",endpoint:"http://127.0.0.1:1234/v1/",max_tokens:2048}},bindings:[...configuration.bindings,{purpose:"material",lane:"deep",profile_id:"deep"},{purpose:"companion",lane:"deep",profile_id:"deep"}]};
 bridge.call.mockImplementation(async(op:string,p:any)=>op==="model_configuration_get"?initial:{...p.body.configuration,revision:4});
 const user=userEvent.setup();render(<ModelConfigurationPanel materialBudgetLane="deep"/>);
 expect(await screen.findByLabelText("最大输出 token")).toHaveValue(2048);
 expect(screen.getByText(/当前配置：deep；模型：deep-model；已保存预算：2048/)).toBeInTheDocument();
 const scope = screen.getByText("共用配置，保存后也影响日常陪伴（深度）的新请求。");
 expect(scope).toBeVisible();
 expect(scope.closest("details")).toBeNull();
 expect(screen.getByRole("button",{name:"保存材料输出预算"})).toHaveAccessibleDescription(scope.textContent!);
 expect(screen.getByLabelText("最大输出 token")).toHaveAccessibleDescription(scope.textContent!);
 expect(screen.getByRole("button",{name:"保存材料输出预算"})).toBeDisabled();
 expect(bridge.call.mock.calls.every(c=>c[0]==="model_configuration_get")).toBe(true);
 await user.clear(screen.getByLabelText("最大输出 token"));await user.type(screen.getByLabelText("最大输出 token"),"4096");
 expect(bridge.call.mock.calls.some(c=>c[0]==="model_configuration_put")).toBe(false);
 await user.click(screen.getByRole("button",{name:"保存材料输出预算"}));await screen.findByText(/请回到材料问答点击/);
 const write=bridge.call.mock.calls.find(c=>c[0]==="model_configuration_put")![1].body;
 expect(write).toEqual({expected_revision:3,configuration:{...initial,profiles:{...initial.profiles,deep:{...initial.profiles.deep,max_tokens:4096}}}});
 expect(bridge.call.mock.calls.every(c=>["model_configuration_get","model_configuration_put"].includes(c[0]))).toBe(true);
});

it("shows other material lanes by profile ID and removes stale sharing after a fresh read",async()=>{
 const sameModel={...profile,model:"shared-model",max_tokens:1024};
 const shared={...configuration,profiles:{a:sameModel,b:sameModel},bindings:[
  {purpose:"material",lane:"fast",profile_id:"a"},{purpose:"material",lane:"deep",profile_id:"a"},
  {purpose:"answer",lane:"fast",profile_id:"b"},{purpose:"retest",lane:"fast",profile_id:"a"},
 ]};
 const single={...shared,revision:4,bindings:[shared.bindings[0],shared.bindings[2]]};
 bridge.call.mockResolvedValueOnce(shared).mockResolvedValueOnce(single);
 render(<ModelConfigurationPanel materialBudgetLane="fast"/>);
 const input=await screen.findByLabelText("最大输出 token");
 expect(input).toHaveAccessibleDescription("共用配置，保存后也影响材料问答（深度）、AI 复测（快速）的新请求。");
 await userEvent.setup().click(screen.getByRole("button",{name:"重新读取材料模型配置"}));
 await waitFor(()=>expect(input).toHaveAccessibleDescription("仅影响本通道的新请求。"));
 expect(screen.queryByText(/共用配置/)).toBeNull();
 expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["model_configuration_get","model_configuration_get"]);
});

it("updates the settings warning for an unsaved binding without submitting it",async()=>{
 bridge.call.mockResolvedValue({...configuration,bindings:[...configuration.bindings,{purpose:"material",lane:"fast",profile_id:"local"}]});
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);
 await user.click(screen.getByRole("button",{name:"读取模型配置"}));
 await screen.findByText(/高级配置/);
 const save=screen.getByRole("button",{name:"保存配置与用途绑定"});
 expect(save).toHaveAccessibleDescription(/AI 回答（深度）、材料问答（快速）/);
 await user.selectOptions(screen.getByLabelText("材料问答 / 快速"),"");
 expect(screen.queryByText(/共用配置/)).toBeNull();
 expect(save).not.toHaveAttribute("aria-describedby");
 expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["model_configuration_get"]);
});

it("shows changed shared profiles in the save scope after switching to a different profile",async()=>{
 const shared={...configuration,profiles:{local:profile,other:{...profile,model:"other"}},bindings:[
  ...configuration.bindings,{purpose:"material",lane:"fast",profile_id:"local"},{purpose:"companion",lane:"fast",profile_id:"other"}
 ]};
 bridge.call.mockImplementation(async(op:string,p:any)=>op==="model_configuration_get"?shared:{...p.body.configuration,revision:4});
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);
 await user.click(screen.getByRole("button",{name:"读取模型配置"}));await screen.findByText(/高级配置/);
 const output=screen.getByLabelText("最大输出 token");
 await user.clear(output);await user.type(output,"1024");await user.selectOptions(screen.getByLabelText("选择配置"),"other");
 expect(output).toHaveValue(512);expect(screen.getByText("模型配置有未保存的修改。")).toBeVisible();
 const save=screen.getByRole("button",{name:"保存配置与用途绑定"});
 expect(save).toHaveAccessibleDescription(/local.*AI 回答（深度）、材料问答（快速）/);
 await user.click(save);await screen.findByText(/已保存版本 4/);
 expect(screen.queryByText(/有未保存的修改/)).toBeNull();
 expect(bridge.call.mock.calls.filter(([op])=>op==="model_configuration_put")).toEqual([["model_configuration_put",{
   body:{expected_revision:3,configuration:{...shared,profiles:{...shared.profiles,local:{...profile,max_tokens:1024}}}}
 }]]);
});
it("declining reload or quick connect keeps the unsaved model, draft binding and outgoing calls unchanged",async()=>{
 bridge.call.mockResolvedValue(configuration);const inventory=vi.fn();vi.stubGlobal("fetch",inventory);
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);
 await user.click(screen.getByRole("button",{name:"读取模型配置"}));await screen.findByText(/高级配置/);
 await user.type(screen.getByLabelText("模型名称"),"-draft");await user.selectOptions(screen.getByLabelText("材料问答 / 快速"),"local");
 for(const name of ["读取模型配置","一键查找"]){
  const trigger=screen.getByRole("button",{name});await user.click(trigger);
  expect(await screen.findByRole("alertdialog",{name:"放弃未保存的修改？"})).toBeVisible();
  await user.keyboard("{Escape}");await waitFor(()=>expect(trigger).toHaveFocus());
  expect(screen.getByLabelText("模型名称")).toHaveValue("configured-draft");
  expect(screen.getByLabelText("材料问答 / 快速")).toHaveValue("local");
 }
 expect(inventory).not.toHaveBeenCalled();expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["model_configuration_get"]);
});
it("only discards an edited material budget after explicit reload confirmation",async()=>{
 bridge.call.mockResolvedValue({...configuration,bindings:[{purpose:"material",lane:"deep",profile_id:"local"}]});
 const user=userEvent.setup();render(<ModelConfigurationPanel materialBudgetLane="deep"/>);
 const output=await screen.findByLabelText("最大输出 token");await user.clear(output);await user.type(output,"1536");
 await user.click(screen.getByRole("button",{name:"重新读取材料模型配置"}));
 expect(bridge.call.mock.calls).toHaveLength(1);expect(output).toHaveValue(1536);
 await user.click(screen.getByRole("button",{name:"放弃并重读"}));await waitFor(()=>expect(output).toHaveValue(512));
 expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["model_configuration_get","model_configuration_get"]);
});
it("follows a changed material budget lane and ignores its stale read without creating an unbound profile",async()=>{
 let oldRead!:(value:unknown)=>void;
 const initial={...configuration,profiles:{fast:{...profile,max_tokens:1024}},bindings:[{purpose:"material",lane:"fast",profile_id:"fast"}]};
 bridge.call.mockImplementationOnce(()=>new Promise(resolve=>{oldRead=resolve;})).mockResolvedValue(initial);
 const view=render(<ModelConfigurationPanel materialBudgetLane="deep"/>);view.rerender(<ModelConfigurationPanel materialBudgetLane="fast"/>);
 expect(await screen.findByLabelText("最大输出 token")).toHaveValue(1024);
 oldRead({...initial,profiles:{deep:{...profile,max_tokens:2048}},bindings:[{purpose:"material",lane:"deep",profile_id:"deep"}]});
 await waitFor(()=>expect(screen.getByText(/当前配置：fast/)).toBeInTheDocument());
 view.rerender(<ModelConfigurationPanel materialBudgetLane="deep"/>);await screen.findByText(/当前材料通道尚未绑定有效模型/);
 expect(screen.queryByLabelText("最大输出 token")).toBeNull();expect(bridge.call.mock.calls.every(c=>c[0]==="model_configuration_get")).toBe(true);
});

async function choose(user:ReturnType<typeof userEvent.setup>,draft=false){
 const button=await screen.findByRole("button",{name:draft?"应用到草稿":"保存所选模型与用途"});
 expect(button).toBeDisabled();
 expect(bridge.call.mock.calls.some(c=>c[0]==="model_configuration_put")).toBe(false);
 for(const [label,value] of [["快速模型","picker-local"],["深度模型",draft?"picker-other":"picker-long"]]){
  const box=screen.queryByLabelText(label);
  if(box){expect(box).toHaveValue("");await user.selectOptions(box,within(box).getByRole("option",{name:new RegExp(`^${value} · LM Studio`)}));}
 }
 await user.click(button);
}
it("generates a two-model draft from live inventory and saves eight missing lanes through the original CAS",async()=>{
 window.addEventListener("archeaxis-model-configuration-saved",onSaved);
 const initial={...configuration,revision:0,profiles:{},bindings:[]};
 bridge.call.mockImplementation(async(op:string,p:any)=>op==="model_configuration_get"?initial:{...p.body.configuration,revision:1});
 const fetcher=vi.fn().mockImplementation(async()=>Response.json({data:[{id:"picker-local"},{id:"picker-other"}]}));vi.stubGlobal("fetch",fetcher);
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);await user.click(screen.getByText("读取模型配置"));await user.click(screen.getByText("从本机目录选择模型"));await choose(user,true);await screen.findByText(/已补齐缺失/);
 expect(bridge.call.mock.calls.some(c=>c[0]==="model_configuration_put")).toBe(false);
 expect(fetcher.mock.calls.map(([url])=>url)).toEqual(["http://127.0.0.1:1234/v1/models","http://127.0.0.1:11434/api/tags"]);
 expect(screen.getByLabelText("日常陪伴 / 深度")).toHaveValue("lmstudio-deep");expect(screen.getByLabelText("向量嵌入 / 快速")).toHaveValue("");
 expect(onSaved).not.toHaveBeenCalled();
 await user.click(screen.getByText("保存配置与用途绑定"));await screen.findByText(/已保存版本 1/);
 expect(onSaved).toHaveBeenCalledTimes(1);
 expect(onSaved.mock.calls[0][0]).not.toHaveProperty("detail");
 const saved=bridge.call.mock.calls.find(c=>c[0]==="model_configuration_put")![1].body;
 expect(saved.expected_revision).toBe(0);expect(saved.configuration.bindings).toHaveLength(8);expect(Object.keys(saved.configuration.profiles)).toHaveLength(2);
 expect(saved.configuration.profiles["lmstudio-deep"].model).toBe("picker-other");
 expect(saved.configuration.profiles["lmstudio-fast"].max_tokens).toBe(4096);
 expect(saved.configuration.profiles["lmstudio-deep"].max_tokens).toBe(4096);
});

it("quick connects fresh product lanes with 4096 output tokens through one explicit CAS and no inference",async()=>{
 window.addEventListener("archeaxis-model-configuration-saved",onSaved);
 const initial={...configuration,revision:0,profiles:{},bindings:[]};
 bridge.call.mockImplementation(async(op:string,p:any)=>op==="model_configuration_get"?initial:{...p.body.configuration,revision:1});
 const fetcher=vi.fn().mockImplementation(async()=>Response.json({data:[{id:"embedding-model"},{id:"picker-local"},{id:"picker-long"}]}));vi.stubGlobal("fetch",fetcher);
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);
 await user.click(screen.getByRole("button",{name:"一键查找"}));
 await choose(user);await screen.findByText(/新配置输出预算为 4096/);
 expect(onSaved).toHaveBeenCalledTimes(1);
 expect(onSaved.mock.calls[0][0]).not.toHaveProperty("detail");
 const writes=bridge.call.mock.calls.filter(c=>c[0]==="model_configuration_put");expect(writes).toHaveLength(1);
 const saved=writes[0][1].body;
 expect(saved.expected_revision).toBe(0);expect(saved.configuration.bindings).toHaveLength(8);
 expect(saved.configuration.profiles.lmstudio).toMatchObject({model:"picker-local",max_tokens:4096});
 expect(saved.configuration.profiles["lmstudio-deep"]).toMatchObject({model:"picker-long",max_tokens:4096});
 expect(fetcher.mock.calls.map(([url])=>url)).toEqual(["http://127.0.0.1:1234/v1/models","http://127.0.0.1:11434/api/tags"]);
 expect(bridge.call.mock.calls.every(c=>["model_configuration_get","model_configuration_put"].includes(c[0]))).toBe(true);
});

it("quick connection keeps saved profiles and bindings, allocating new 4096 profiles around existing names",async()=>{
 const initial={...configuration,profiles:{lmstudio:profile,index:{...profile,model:"embedding-model"}},bindings:[{purpose:"material",lane:"fast",profile_id:"lmstudio"},{purpose:"embedding",lane:"fast",profile_id:"index"}]};
 bridge.call.mockImplementation(async(op:string,p:any)=>op==="model_configuration_get"?initial:{...p.body.configuration,revision:4});
 vi.stubGlobal("fetch",vi.fn().mockImplementation(async()=>Response.json({data:[{id:"picker-local"},{id:"picker-long"}]})));
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);
 await user.click(screen.getByRole("button",{name:"一键查找"}));await choose(user);await screen.findByText(/已有配置与绑定保留/);
 const saved=bridge.call.mock.calls.find(c=>c[0]==="model_configuration_put")![1].body.configuration;
 expect(saved.profiles.lmstudio).toEqual(profile);expect(saved.profiles.index).toEqual(initial.profiles.index);
 expect(saved.bindings).toEqual(expect.arrayContaining(initial.bindings));
 expect(saved.bindings.filter((binding:any)=>binding.purpose==="material"&&binding.lane==="fast")).toEqual([initial.bindings[0]]);
 expect(saved.profiles["lmstudio-2"]).toMatchObject({model:"picker-local",max_tokens:4096});
 expect(saved.profiles["lmstudio-deep"].max_tokens).toBe(4096);
 expect(screen.getByLabelText("最大输出 token")).toHaveValue(512);
});

it("reading and reconnecting complete existing bindings never rewrites their saved budgets",async()=>{
 const initial={...configuration,profiles:{lmstudio:profile},bindings:["answer","retest","material","companion"].flatMap(purpose=>["fast","deep"].map(lane=>({purpose,lane,profile_id:"lmstudio"})))};
 bridge.call.mockResolvedValue(initial);
 vi.stubGlobal("fetch",vi.fn().mockImplementation(async()=>Response.json({data:[{id:"picker-local"}]})));
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);
 await user.click(screen.getByText("读取模型配置"));expect(screen.getByLabelText("最大输出 token")).toHaveValue(512);
 expect(bridge.call.mock.calls.every(c=>c[0]==="model_configuration_get")).toBe(true);
 await user.click(screen.getByRole("button",{name:"一键查找"}));await screen.findByText(/未重复保存/);
 expect(screen.getByLabelText("最大输出 token")).toHaveValue(512);
 expect(bridge.call.mock.calls.every(c=>c[0]==="model_configuration_get")).toBe(true);
});

it("keeps edited custom profiles, existing bindings and embedding identity while filling missing lanes",async()=>{
 const initial={...configuration,profiles:{...configuration.profiles,index:{...profile,model:"embedding-model"}},bindings:[...configuration.bindings,{purpose:"embedding",lane:"fast",profile_id:"index"}]};
 bridge.call.mockImplementation(async(op:string,p:any)=>op==="model_configuration_get"?initial:{...p.body.configuration,revision:4});
 vi.stubGlobal("fetch",vi.fn().mockImplementation(async()=>Response.json({data:[{id:"picker-local"},{id:"picker-other"}]})));
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);await user.click(screen.getByText("读取模型配置"));await user.clear(screen.getByLabelText("模型名称"));await user.type(screen.getByLabelText("模型名称"),"custom-edited");
 await user.click(screen.getByText("从本机目录选择模型"));await choose(user,true);await screen.findByText(/已补齐缺失/);
 expect(screen.getByLabelText("AI 回答 / 深度")).toHaveValue("local");expect(screen.getByLabelText("向量嵌入 / 快速")).toHaveValue("index");
 await user.selectOptions(screen.getByLabelText("选择配置"),"local");expect(screen.getByLabelText("模型名称")).toHaveValue("custom-edited");
 await user.click(screen.getByText("保存配置与用途绑定"));await screen.findByText(/已保存版本 4/);
 const saved=bridge.call.mock.calls.find(c=>c[0]==="model_configuration_put")![1].body.configuration;
 expect(saved.profiles.local.model).toBe("custom-edited");expect(saved.profiles.index).toEqual(initial.profiles.index);expect(saved.bindings).toEqual(expect.arrayContaining(initial.bindings));
});

it("keeps a draft on lost save acknowledgement and links one failure without retrying",async()=>{
 bridge.call.mockImplementation(async(op:string)=>{if(op==="model_configuration_get")return configuration;throw Error("SYNTHETIC transport");});
 const user=userEvent.setup();render(<><ModelConfigurationPanel/><DiagnosticCenter/></>);
 await user.click(screen.getByText("读取模型配置"));
 await screen.findByText(/高级配置/);
 await user.type(screen.getByLabelText("模型名称"),"-edited");
 await user.click(screen.getByText("保存配置与用途绑定"));
 expect(await screen.findByText(/保存结果未知/)).toBeVisible();
 expect(screen.getByLabelText("模型名称")).toHaveValue("configured-edited");
 expect(screen.getAllByRole("button",{name:/查看诊断.*模型配置保存错误/})).toHaveLength(1);
 const trigger=screen.getByRole("button",{name:/查看诊断.*模型配置保存错误/});await user.click(trigger);
 expect(await screen.findByRole("dialog",{name:"系统与诊断"})).toBeVisible();
 await user.keyboard("{Escape}");await waitFor(()=>expect(trigger).toHaveFocus());
 expect(screen.getByLabelText("模型名称")).toHaveValue("configured-edited");
 expect(screen.getByText(/保存结果未知/)).toBeVisible();
 expect(screen.queryByText(/保存被拒绝|已保存版本/)).toBeNull();
 expect(bridge.call.mock.calls.filter(c=>c[0]==="model_configuration_put")).toHaveLength(1);
});

it("cancels directory selection without partial draft changes and keeps a CAS-rejected draft",async()=>{
 window.addEventListener("archeaxis-model-configuration-saved",onSaved);
 bridge.call.mockImplementation(async(op:string)=>{if(op==="model_configuration_get")return configuration;throw Object.assign(new Error("SYNTHETIC CAS conflict"),{status:409});});
 const fetcher=vi.fn().mockImplementationOnce(async()=>Response.json({data:[{id:"picker-local"},{id:"picker-long"}]})).mockImplementation(async()=>Response.json({data:[{id:"picker-local"},{id:"picker-other"}]}));vi.stubGlobal("fetch",fetcher);
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);await user.click(screen.getByText("读取模型配置"));await user.click(screen.getByText("从本机目录选择模型"));await user.click(await screen.findByRole("button",{name:"取消选择"}));
 expect(screen.getByLabelText("材料问答 / 快速")).toHaveValue("");expect(screen.getByLabelText("模型名称")).toHaveValue("configured");
 await user.click(screen.getByText("从本机目录选择模型"));await choose(user,true);await screen.findByText(/已补齐缺失/);await user.click(screen.getByText("保存配置与用途绑定"));await screen.findByText(/保存被拒绝/);
 expect(onSaved).not.toHaveBeenCalled();
 expect(screen.getByLabelText("材料问答 / 深度")).toHaveValue("lmstudio-deep");expect(bridge.call.mock.calls.find(c=>c[0]==="model_configuration_put")![1].body.expected_revision).toBe(3);
});
it("switches to existing names without overwriting them and preserves incomplete edits across profile switches",async()=>{
 const initial={...configuration,profiles:{...configuration.profiles,other:{...profile,model:"other-model"}}};
 bridge.call.mockImplementation(async(op:string,p:any)=>op==="model_configuration_get"?initial:{...p.body.configuration,revision:4});
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);await user.click(screen.getByText("读取模型配置"));
 await user.clear(screen.getByLabelText("本地服务地址"));await user.type(screen.getByLabelText("本地服务地址"),"http://127.0.0.1:4321/v1");await user.clear(screen.getByLabelText("模型名称"));
 await user.selectOptions(screen.getByLabelText("选择配置"),"other");expect(screen.getByLabelText("模型名称")).toHaveValue("other-model");
 await user.selectOptions(screen.getByLabelText("选择配置"),"local");expect(screen.getByLabelText("模型名称")).toHaveValue("");expect(screen.getByLabelText("本地服务地址")).toHaveValue("http://127.0.0.1:4321/v1");
 await user.type(screen.getByLabelText("模型名称"),"edited-local");await user.clear(screen.getByLabelText("配置名称"));await user.type(screen.getByLabelText("配置名称"),"other");
 expect(screen.getByLabelText("模型名称")).toHaveValue("other-model");await user.click(screen.getByText("保存配置与用途绑定"));await screen.findByText(/已保存版本 4/);
 const saved=bridge.call.mock.calls.find(c=>c[0]==="model_configuration_put")![1].body.configuration;
 expect(saved.profiles.other).toEqual(initial.profiles.other);expect(saved.profiles.local.model).toBe("edited-local");
});
it("aborts an outstanding preset directory request when its presentation closes",async()=>{
 let signal:AbortSignal|undefined;
 bridge.call.mockResolvedValue(configuration);vi.stubGlobal("fetch",vi.fn((_url,options)=>{signal=options.signal;return new Promise((_resolve,reject)=>signal!.addEventListener("abort",()=>reject(Error("aborted"))));}));
 const user=userEvent.setup();const view=render(<ModelConfigurationPanel/>);await user.click(screen.getByText("读取模型配置"));await user.click(screen.getByText("从本机目录选择模型"));
 expect(signal?.aborted).toBe(false);view.unmount();expect(signal?.aborted).toBe(true);expect(bridge.call.mock.calls.some(c=>c[0]==="model_configuration_put")).toBe(false);
});
it.each(["constructor","toString","__proto__"])("treats new profile name %s as an own draft without prototype lookup",async name=>{
 bridge.call.mockImplementation(async(op:string,p:any)=>op==="model_configuration_get"?configuration:{...p.body.configuration,revision:4});
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);await user.click(screen.getByText("读取模型配置"));await user.clear(screen.getByLabelText("配置名称"));await user.type(screen.getByLabelText("配置名称"),name);
 expect(screen.getByLabelText("模型名称")).toHaveValue("");await user.type(screen.getByLabelText("模型名称"),"new-model");await user.click(screen.getByText("保存配置与用途绑定"));await screen.findByText(/已保存版本 4/);
 const profiles=bridge.call.mock.calls.find(c=>c[0]==="model_configuration_put")![1].body.configuration.profiles;
 expect(Object.hasOwn(profiles,name)).toBe(true);expect(profiles[name].model).toBe("new-model");expect(profiles.local).toEqual(profile);
});
it("does not save unedited placeholder profiles on first read or after switching away from a real edit", async()=>{
 const empty={...configuration,revision:0,profiles:{},bindings:[]};
 bridge.call.mockImplementation(async(op:string,p:any)=>{
   if(op==="model_configuration_get")return empty;
   if(op==="model_configuration_put")return {...p.body.configuration,revision:1};
   throw new Error("Unexpected model operation: "+op);
 });
 const user=userEvent.setup();
 render(<ModelConfigurationPanel/>);
 await user.click(screen.getByText("读取模型配置"));
 await user.click(await screen.findByText("高级配置（协议、端点、凭据、用途绑定）",{exact:true}));
 const save=await screen.findByRole("button",{name:"保存配置与用途绑定"});
 expect(save).toBeDisabled();
 expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["model_configuration_get"]);
 await user.type(screen.getByLabelText("模型名称"),"real-model");
 expect(save).toBeEnabled();
 await user.clear(screen.getByLabelText("配置名称"));
 await user.type(screen.getByLabelText("配置名称"),"scratch");
 expect(screen.getByLabelText("模型名称")).toHaveValue("");
 expect(save).toBeEnabled();
 await user.click(save);
 await screen.findByText(/已保存版本 1/);
 const writes=bridge.call.mock.calls.filter(([op])=>op==="model_configuration_put");
 expect(writes).toHaveLength(1);
 const body=writes[0][1].body;
 expect(body.expected_revision).toBe(0);
 expect(body.configuration.workspace_id).toBe(empty.workspace_id);
 expect(body.configuration.restore_epoch).toBe(empty.restore_epoch);
 expect(Object.keys(body.configuration.profiles)).toEqual(["local"]);
 expect(body.configuration.profiles.local.model).toBe("real-model");
 expect(body.configuration.bindings).toEqual([]);
 expect(save).toBeDisabled();
});

it("blocks a DEEP machine answer before first configuration without invoking inference",async()=>{
 bridge.call.mockResolvedValue({...configuration,revision:0,profiles:{},bindings:[]});const user=userEvent.setup();render(<MachineAnswerPanel knowledgeId="k1"/>);
 await user.selectOptions(screen.getByLabelText("用途执行通道"),"deep");await user.type(screen.getByLabelText("实际问题"),"question");await user.click(screen.getByText("执行本地机器回答"));await screen.findByText(/回答用途配置未绑定/);
 expect(bridge.call.mock.calls.some(c=>c[0]==="machine_answer")).toBe(false);
});
it("SIMULATED edits one profile and writes fenced CAS plus purpose/lane bindings",async()=>{bridge.call.mockImplementation(async(op:string,p:any)=>op==="model_configuration_get"?configuration:{...p.body.configuration,revision:4});render(<ModelConfigurationPanel/>);const user=userEvent.setup();await user.click(screen.getByText("读取模型配置"));await user.clear(await screen.findByLabelText("模型名称"));await user.type(screen.getByLabelText("模型名称"),"updated");await user.selectOptions(screen.getByLabelText("AI 复测 / 快速"),"local");await user.click(screen.getByText("保存配置与用途绑定"));await screen.findByText(/已保存版本 4/);const write=bridge.call.mock.calls.find(c=>c[0]==="model_configuration_put")![1].body;expect(write.expected_revision).toBe(3);expect(write.configuration.workspace_id).toBe(configuration.workspace_id);expect(write.configuration.restore_epoch).toBe("initial");expect(write.configuration.profiles.local.model).toBe("updated");expect(write.configuration.bindings).toContainEqual({purpose:"retest",lane:"fast",profile_id:"local"});});
it("SIMULATED resolves DEEP once and freezes effective destination and budgets before answer",async()=>{bridge.call.mockImplementation(async(op:string,p:any)=>{if(op==="model_configuration_get")return configuration;if(op==="model_configuration_resolve")return {schema:"archeaxis.resolved-model/v1",workspace_id:configuration.workspace_id,restore_epoch:"initial",configuration_revision:3,configuration_sha256:"b".repeat(64),purpose:p.body.purpose,lane:p.body.lane,profile_id:"local",profile};throw new Error("SIMULATED lost ack");});render(<MachineAnswerPanel knowledgeId="k1"/>);const user=userEvent.setup();await user.selectOptions(screen.getByLabelText("用途执行通道"),"deep");await user.type(screen.getByLabelText("实际问题"),"question");await user.click(screen.getByText("执行本地机器回答"));await waitFor(()=>expect(bridge.call.mock.calls.some(c=>c[0]==="machine_answer")).toBe(true));const body=bridge.call.mock.calls.find(c=>c[0]==="machine_answer")![1].body;expect(body.model_configuration.lane).toBe("deep");expect(body.model_configuration.profile.endpoint).toBe(profile.endpoint);expect(body.model).toBe("configured");expect(body.max_tokens).toBe(512);expect(body.timeout_s).toBe(20);expect(bridge.call.mock.calls.filter(c=>c[0]==="model_configuration_resolve")).toHaveLength(1);});
it("SIMULATED missing binding blocks inference without ambient fallback",async()=>{bridge.call.mockImplementation(async(op:string)=>{if(op==="model_configuration_get")return configuration;throw new Error("unbound");});render(<MachineAnswerPanel knowledgeId="k1"/>);const user=userEvent.setup();await user.type(screen.getByLabelText("实际问题"),"question");await user.click(screen.getByText("执行本地机器回答"));await screen.findByText(/回答用途配置未绑定/);expect(bridge.call.mock.calls.some(c=>c[0]==="machine_answer")).toBe(false);});

it("SYNTHETIC cloud profiles bind only material FAST/DEEP and never run browser connection tests",async()=>{
 const initial={...configuration,profiles:{cloud:{...profile,endpoint:"https://api.openai.com/v1",protocol:"openai-buffered",credential_ref:"aak_cred_"+"a".repeat(32),timeout_s:60},local:profile},bindings:[]};
 bridge.call.mockImplementation(async(op:string,p:any)=>op==="model_configuration_get"?initial:{...p.body.configuration,revision:4});
 const fetcher=vi.fn();vi.stubGlobal("fetch",fetcher);const user=userEvent.setup();render(<ModelConfigurationPanel/>);
 await user.click(screen.getByText("读取模型配置"));expect(screen.getByLabelText("云端 HTTPS 服务地址")).toHaveValue("https://api.openai.com/v1");expect(screen.getByText("测试连接")).toBeDisabled();
 expect(Array.from((screen.getByLabelText("AI 回答 / 快速") as HTMLSelectElement).options).map(o=>o.value)).not.toContain("cloud");
 await user.selectOptions(screen.getByLabelText("材料问答 / 快速"),"cloud");await user.selectOptions(screen.getByLabelText("材料问答 / 深度"),"cloud");await user.click(screen.getByText("保存配置与用途绑定"));await screen.findByText(/已保存版本 4/);
 const saved=bridge.call.mock.calls.find(c=>c[0]==="model_configuration_put")![1].body.configuration;expect(saved.bindings).toEqual([{purpose:"material",lane:"fast",profile_id:"cloud"},{purpose:"material",lane:"deep",profile_id:"cloud"}]);expect(fetcher).not.toHaveBeenCalled();
});

it("writes a secret only to native Vault and keeps only its opaque reference in configuration",async()=>{
 const cloud={...configuration,profiles:{cloud:{...profile,protocol:"openai-buffered",endpoint:"https://api.openai.com/v1",credential_ref:null}},bindings:[]};
 bridge.call.mockImplementation(async(op:string,p:any)=>op==="model_configuration_get"?cloud:{...p.body.configuration,revision:4});
 const invoke=vi.fn().mockResolvedValue("aak_cred_"+"a".repeat(32));vi.stubGlobal("__TAURI__",{core:{invoke}});
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);await user.click(screen.getByText("读取模型配置"));
 await user.type(screen.getByLabelText("新增云端密钥"),"SYNTHETIC_SECRET");await user.click(screen.getByText("存入本机安全存储"));
 await screen.findByText(/凭证已存入/);expect(screen.getByLabelText("新增云端密钥")).toHaveValue("");
 expect(invoke).toHaveBeenCalledWith("model_credential_create",{secret:"SYNTHETIC_SECRET"});
 await user.click(screen.getByText("保存配置与用途绑定"));await screen.findByText(/已保存版本/);
 expect(JSON.stringify(bridge.call.mock.calls)).not.toContain("SYNTHETIC_SECRET");
 expect(screen.getByLabelText("凭证引用")).toHaveValue("aak_cred_"+"a".repeat(32));
 invoke.mockRejectedValue(new Error("SYNTHETIC_SECRET"));await user.type(screen.getByLabelText("新增云端密钥"),"SYNTHETIC_SECRET");await user.click(screen.getByText("存入本机安全存储"));
 await screen.findByText(/安全存储写入失败/);expect(screen.getByLabelText("新增云端密钥")).toHaveValue("");expect(document.body.textContent).not.toContain("SYNTHETIC_SECRET");
});

it("requires a fresh destination and model when crossing the local/cloud boundary without sending anything",async()=>{
 bridge.call.mockResolvedValue(configuration);
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);
 await user.click(screen.getByRole("button",{name:"读取模型配置"}));
 await user.selectOptions(await screen.findByLabelText("协议"),"openai-buffered");
 expect(screen.getByLabelText("云端 HTTPS 服务地址")).toHaveValue("");
 expect(screen.getByLabelText("模型名称")).toHaveValue("");
 expect(screen.getByRole("button",{name:"测试连接"})).toBeDisabled();
 await user.type(screen.getByLabelText("云端 HTTPS 服务地址"),"https://chosen.example.com/v1");
 await user.type(screen.getByLabelText("模型名称"),"my-remote");
 await user.selectOptions(screen.getByLabelText("协议"),"ollama");
 expect(screen.getByLabelText("本地服务地址")).toHaveValue("");
 expect(screen.getByLabelText("模型名称")).toHaveValue("");
 expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["model_configuration_get"]);
});

it("keeps old local bindings and requires explicit cloud assignment, even with an existing cloud ID",async()=>{
 const previous={...configuration,profiles:{local:profile,cloud:{...profile,model:"other"}}};
 bridge.call.mockImplementation(async(op:string,p:any)=>op==="model_configuration_get"?previous:{...p.body.configuration,revision:4});
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);
 await user.click(screen.getByText("读取模型配置"));
 await user.selectOptions(screen.getByLabelText("协议"),"openai-buffered");
 expect(screen.getByLabelText("配置名称")).toHaveValue("cloud-2");
 expect(screen.getByLabelText("AI 回答 / 深度")).toHaveValue("local");
 expect(screen.getByLabelText("材料问答 / 快速")).toHaveValue("");
 await user.type(screen.getByLabelText("云端 HTTPS 服务地址"),"https://chosen.example.com/v1");
 await user.type(screen.getByLabelText("凭证引用"),"aak_cred_"+"a".repeat(32));
 await user.type(screen.getByLabelText("新增云端密钥"),"TEMP");
 await user.type(screen.getByLabelText("云端 HTTPS 服务地址"),"/");
 expect(screen.getByLabelText("凭证引用")).toHaveValue("");
 expect(screen.getByLabelText("新增云端密钥")).toHaveValue("");
 await user.type(screen.getByLabelText("凭证引用"),"aak_cred_"+"b".repeat(32));
 await user.type(screen.getByLabelText("模型名称"),"custom");
 await user.selectOptions(screen.getByLabelText("材料问答 / 快速"),"cloud-2");
 await user.click(screen.getByText("保存配置与用途绑定"));
 await screen.findByText(/已保存版本 4/);
 const updated=bridge.call.mock.calls.find(c=>c[0]==="model_configuration_put")![1].body.configuration;
 expect(updated.profiles.local).toEqual(profile);
 expect(updated.profiles.cloud).toEqual(previous.profiles.cloud);
 expect(updated.bindings).toEqual([...previous.bindings,{purpose:"material",lane:"fast",profile_id:"cloud-2"}]);
});

it("SYNTHETIC prevents non-reference credential text crossing IPC, even from another retained profile; valid ref keeps binding and CAS",async()=>{
 const known="aak_cred_"+"a".repeat(32);
 const initial={...configuration,profiles:{local:profile,cloud:{...profile,protocol:"openai-buffered",endpoint:"https://service.example.com/v1",credential_ref:known}},bindings:[...configuration.bindings,{purpose:"material",lane:"fast",profile_id:"cloud"}]};
 bridge.call.mockImplementation(async(op:string,p:any)=>op==="model_configuration_get"?initial:{...p.body.configuration,revision:4});
 const invoke=vi.fn();const fetcher=vi.fn();vi.stubGlobal("__TAURI__",{core:{invoke}});vi.stubGlobal("fetch",fetcher);
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);await user.click(screen.getByRole("button",{name:"读取模型配置"}));await user.selectOptions(screen.getByLabelText("选择配置"),"cloud");
 const ref=screen.getByLabelText("凭证引用");const save=screen.getByRole("button",{name:"保存配置与用途绑定"});
 for(const value of ["","SYNTHETIC_NOT_A_REFERENCE","aak_cred_"+"A".repeat(32),"aak_cred_"+"a".repeat(32)+"x"]){
  await user.clear(ref);if(value)await user.paste(value);expect(ref).toHaveAttribute("aria-invalid","true");
  expect(save).toBeDisabled();expect(screen.getByRole("alert")).toHaveTextContent("尚未保存");
  await user.click(save);
 }
 await user.selectOptions(screen.getByLabelText("选择配置"),"local");await user.clear(screen.getByLabelText("模型名称"));await user.type(screen.getByLabelText("模型名称"),"edited-local");
 expect(save).toBeDisabled();expect(screen.getByRole("alert")).toHaveTextContent("核对所有配置");
 expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["model_configuration_get"]);expect(invoke).not.toHaveBeenCalled();expect(fetcher).not.toHaveBeenCalled();
 await user.selectOptions(screen.getByLabelText("选择配置"),"cloud");await user.clear(screen.getByLabelText("凭证引用"));const legitimate="aak_cred_"+"b".repeat(32);await user.paste(legitimate);
 expect(screen.getByLabelText("凭证引用")).toHaveAttribute("aria-invalid","false");expect(save).toBeEnabled();
 await user.click(save);await screen.findByText(/已保存版本 4/);
 const writes=bridge.call.mock.calls.filter(([op])=>op==="model_configuration_put");expect(writes).toHaveLength(1);const body=writes[0][1].body;
 expect(body.expected_revision).toBe(3);expect(body.configuration.bindings).toEqual(initial.bindings);expect(body.configuration.profiles.cloud.credential_ref).toBe(legitimate);expect(body.configuration.profiles.local.model).toBe("edited-local");
 expect(JSON.stringify(writes)).not.toContain("SYNTHETIC_NOT_A_REFERENCE");expect(invoke).not.toHaveBeenCalled();expect(fetcher).not.toHaveBeenCalled();
});

it("adds custom supplier and model through the existing saved configuration",async()=>{
 const user=userEvent.setup();bridge.call.mockImplementation(async(op,p)=>op==="model_configuration_get"?configuration:{...p.body.configuration,revision:4});
 render(<ModelConfigurationPanel/>);
 await user.click(screen.getByText("读取模型配置"));await user.click(screen.getByText("自定义供应商与模型"));
 await user.type(screen.getByLabelText("供应商标识"),"sample-provider");await user.type(screen.getByLabelText("供应商名称"),"Synthetic provider");
 await user.selectOptions(screen.getByLabelText("服务协议"),"gemini");await user.type(screen.getByLabelText("服务端点"),"https://example.com");
 await user.type(screen.getByLabelText("安全凭证引用"),"aak_cred_"+"a".repeat(32));await user.type(screen.getByLabelText("模型配置标识"),"sample-model");
 await user.type(screen.getByLabelText("模型显示名称"),"Synthetic model");await user.type(screen.getByLabelText("服务模型 ID"),"sample-model-v1");
 await user.click(screen.getByText("加入配置草稿"));
 expect(bridge.call.mock.calls.map(c=>c[0])).toEqual(["model_configuration_get"]);
 await user.selectOptions(screen.getByLabelText("科研分析 / 深度"),"sample-model");
 expect((screen.getByLabelText("AI 回答 / 深度") as HTMLSelectElement).querySelector('option[value="sample-model"]')).toBeNull();
 await user.click(screen.getByText("保存配置与用途绑定"));await screen.findByText(/已保存版本 4/);
 const saved=bridge.call.mock.calls.find(c=>c[0]==="model_configuration_put")![1].body.configuration;
 expect(saved.providers["sample-provider"]).toEqual({name:"Synthetic provider",destination:"cloud",protocol:"gemini",endpoint:"https://example.com",auth:"x-goog-api-key",credential_ref:"aak_cred_"+"a".repeat(32)});
 expect(saved.options["sample-model"].provider_id).toBe("sample-provider");expect(saved.bindings).toContainEqual({purpose:"research",lane:"deep",profile_id:"sample-model"});expect(saved.profiles.local).toEqual(profile);
});

it("saves and rereads ordered main models, manual binding and explicitly disabled purpose",async()=>{
 let current={...configuration,profiles:{local:profile,second:{...profile,model:"second"}}};
 bridge.call.mockImplementation(async(op,p)=>op==="model_configuration_get"?current:(current={...p.body.configuration,revision:p.body.expected_revision+1}));
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);
 await user.click(screen.getByText("读取模型配置"));
 await user.selectOptions(screen.getByLabelText("AI 复测 / 快速"),":disable");
 await user.click(screen.getByText("加入当前模型至快速主模型"));
 await user.selectOptions(screen.getByLabelText("选择配置"),"second");
 await user.click(screen.getByText("加入当前模型至快速主模型"));
 await user.click(screen.getByLabelText("快速设为首选 second"));
 await user.click(screen.getByText("保存配置与用途绑定"));
 const saved:any=current;
 expect(saved.routing.main_models.map((m:any)=>m.profile_id)).toEqual(["second","local"]);
 expect(saved.bindings.find((b:any)=>b.purpose==="answer"&&b.lane==="fast").profile_id).toBe("second");
 expect(saved.bindings.find((b:any)=>b.purpose==="answer"&&b.lane==="deep").profile_id).toBe("local");
 expect(saved.bindings.some((b:any)=>b.purpose==="retest"&&b.lane==="fast")).toBe(false);
 await user.click(screen.getByText("读取模型配置"));
 expect(screen.getByLabelText("AI 复测 / 快速")).toHaveValue(":disable");
 expect(screen.getByLabelText("AI 回答 / 快速")).toHaveValue(":inherit");
 expect(screen.getByLabelText("快速设为首选 second")).toBeDisabled();
});

it("does not request resolve or inference when a saved answer purpose is disabled",async()=>{
 bridge.call.mockImplementation(async(op:string)=>{if(op==="model_configuration_get")return {...configuration,routing:{main_models:[{lane:"fast",profile_id:"local"}],rules:[{purpose:"answer",lane:"fast",assignment:"disabled"}]}};throw new Error("unexpected call "+op);});
 const {resolveProductModel}=await import("../runtime/modelBinding");
 await expect(resolveProductModel("answer","fast")).rejects.toThrow("当前用途已禁用");
 expect(bridge.call.mock.calls).toEqual([["model_configuration_get"]]);
});

it("persists independent speech configuration, replaces only selected legacy disable, and clears safely",async()=>{
 const initial={...configuration,routing:{main_models:[],rules:[{purpose:"speech_input",lane:"fast",assignment:"disabled"},{purpose:"speech_output",lane:"deep",assignment:"disabled"},{purpose:"course",lane:"fast",assignment:"disabled"}]}};
 let saved:any=initial;
 bridge.call.mockImplementation(async(op:string,p:any)=>op==="model_configuration_get"?saved:(saved={...p.body.configuration,revision:p.body.expected_revision+1}));
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);
 await user.click(screen.getByText("读取模型配置"));
 await user.selectOptions(screen.getByLabelText("本机语音识别"),"faster-whisper-base");
 expect(screen.getByLabelText("本机语音合成")).toHaveValue("disabled");
 await user.click(screen.getByText("保存配置与用途绑定"));
 expect(saved.speech).toEqual({asr:"faster-whisper-base",tts:"disabled"});
 expect(saved.routing.rules.map((r:any)=>r.purpose)).toEqual(["speech_output","course"]);
 await user.selectOptions(screen.getByLabelText("本机语音合成"),"installed");
 await user.click(screen.getByText("保存配置与用途绑定"));
 expect(saved.speech).toEqual({asr:"faster-whisper-base",tts:"installed"});
 expect(saved.routing.rules.map((r:any)=>r.purpose)).toEqual(["course"]);
 await user.click(screen.getByText("清除音频配置"));
 await user.click(screen.getByText("保存配置与用途绑定"));
 expect(saved.speech).toBeUndefined();
 expect(saved.routing.rules.map((r:any)=>r.purpose)).toEqual(["course"]);
 expect(saved.bindings).toEqual(initial.bindings);
});

it("manual_empty: P19 keeps a cleared lane across save, reload and main model changes",async()=>{
 let current:any={...configuration,revision:0,bindings:[],profiles:{local:profile,second:{...profile,model:"second"}}};
 const {assertModelConfigurationDto}=await import("../api/generated/model-configuration-contract");
 bridge.call.mockImplementation(async(op,p)=>{
  if(op==="model_configuration_get")return structuredClone(current);
  if(op!=="model_configuration_put")throw new Error("unexpected operation "+op);
  const draft=p.body.configuration;
  expect(p.body.expected_revision).toBe(current.revision);
  assertModelConfigurationDto("ModelConfiguration",draft);
  current=structuredClone({...draft,revision:current.revision+1});return current;
 });
 const fetcher=vi.fn();vi.stubGlobal("fetch",fetcher);
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);
 await user.click(screen.getByText("读取模型配置"));
 const fast=()=>screen.getByLabelText("日常陪伴 / 快速");
 const deep=()=>screen.getByLabelText("日常陪伴 / 深度");
 const save=()=>user.click(screen.getByText("保存配置与用途绑定"));
 expect(fast()).toHaveValue("");
 await user.selectOptions(deep(),"second");
 await user.click(screen.getByText("加入当前模型至快速主模型"));
 expect(fast()).toHaveValue(":inherit");
 await user.selectOptions(fast(),":empty");
 expect(fast()).toHaveAccessibleDescription(/留空.*待保存/);
 await save();await screen.findByText(/已保存版本 1/);
 expect(current.routing.rules).toContainEqual({purpose:"companion",lane:"fast",assignment:"manual_empty"});
 expect(current.bindings.some((b:any)=>b.purpose==="companion"&&b.lane==="fast")).toBe(false);
 await user.click(screen.getByText("读取模型配置"));
 expect(fast()).toHaveValue(":empty");
 expect(fast()).toHaveAccessibleDescription(/已留空.*不会自动分配/);
 await user.selectOptions(screen.getByLabelText("选择配置"),"second");
 await user.click(screen.getByText("加入当前模型至快速主模型"));
 await user.click(screen.getByLabelText("快速设为首选 second"));
 await user.click(screen.getByLabelText("快速移除主模型 local"));
 expect(fast()).toHaveValue(":empty");expect(deep()).toHaveValue("second");
 await save();await screen.findByText(/已保存版本 2/);
 expect(current.routing.rules).toContainEqual({purpose:"companion",lane:"fast",assignment:"manual_empty"});
 expect(current.bindings.filter((b:any)=>b.purpose==="companion")).toEqual([{purpose:"companion",lane:"deep",profile_id:"second"}]);
 await user.selectOptions(fast(),"");
 await save();await screen.findByText(/已保存版本 3/);
 expect(current.routing.rules.some((rule:any)=>rule.purpose==="companion"&&rule.lane==="fast")).toBe(false);
 expect(current.bindings.some((b:any)=>b.purpose==="companion"&&b.lane==="fast")).toBe(false);
 await user.selectOptions(screen.getByLabelText("选择配置"),"local");
 await user.click(screen.getByText("加入当前模型至快速主模型"));
 expect(fast()).toHaveValue(":inherit");expect(deep()).toHaveValue("second");
 expect(fetcher).not.toHaveBeenCalled();
});

it("manual_empty: a version conflict preserves the empty draft and disabled saved rule",async()=>{
 const saved={...configuration,routing:{main_models:[],rules:[{purpose:"answer",lane:"fast",assignment:"disabled"}]}};
 bridge.call.mockImplementation(async(op:string)=>{
  if(op==="model_configuration_get")return saved;
  if(op==="model_configuration_put")throw {status:409};
  throw Error("unexpected call "+op);
 });
 window.addEventListener("archeaxis-model-configuration-saved",onSaved);
 const user=userEvent.setup();render(<ModelConfigurationPanel/>);
 await user.click(screen.getByText("读取模型配置"));
 const select=screen.getByLabelText("AI 回答 / 快速");
 expect(select).toHaveValue(":disable");
 await user.selectOptions(select,":empty");
 await user.click(screen.getByText("保存配置与用途绑定"));
 await screen.findByText(/保存被拒绝，请核对配置与版本/);
 expect(select).toHaveValue(":empty");
 expect(select).toHaveAccessibleDescription(/留空.*待保存/);
 expect(saved.routing.rules[0].assignment).toBe("disabled");
 expect(onSaved).not.toHaveBeenCalled();
 expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["model_configuration_get","model_configuration_put"]);
});

it("manual_empty: explicit clear stops before resolve and before the legacy local route",async()=>{
 const {resolveProductModel}=await import("../runtime/modelBinding");
 for(const revision of [3,0]){
  bridge.call.mockResolvedValueOnce({...configuration,revision,routing:{main_models:[],rules:[{purpose:"answer",lane:"fast",assignment:"manual_empty"}]}});
  await expect(resolveProductModel("answer","fast")).rejects.toThrow("已留空");
 }
 expect(bridge.call.mock.calls).toEqual([["model_configuration_get"],["model_configuration_get"]]);
});

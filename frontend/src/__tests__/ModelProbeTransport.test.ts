import {afterEach,it,expect,vi} from "vitest";
import {coreCommand} from "../api/core";
const request={workspace_id:"a".repeat(32),restore_epoch:"initial",revision:1,profile_id:"synthetic",operation:"inference",request_id:"req",external_confirmed:true,usage_confirmed:true,feature:"text"};
const reply={operation:"inference",profile_id:"synthetic",revision:1,status:"INFERENCE_PASSED",models:[],observed_model:"synthetic",usage:{input_tokens:2,output_tokens:1}};
afterEach(()=>vi.unstubAllGlobals());
it("maps saved identity probes to finite native bridge only",async()=>{
 const invoke=vi.fn().mockResolvedValue({status:200,body:reply});vi.stubGlobal("__TAURI__",{core:{invoke}});
 expect(await coreCommand("model_configuration_probe",{body:request})).toEqual(reply);
 expect(invoke).toHaveBeenCalledWith("core_command",{request:{operation:"model_configuration_probe",payload:{body:request}}});
});
it("rejects caller transport overrides and incompatible receipts",async()=>{
 const invoke=vi.fn().mockResolvedValue({status:200,body:{...reply,secret:"synthetic"}});vi.stubGlobal("__TAURI__",{core:{invoke}});
 await expect(coreCommand("model_configuration_probe",{body:{...request,endpoint:"https://example.com"}})).rejects.toThrow(/未发送/);
 expect(invoke.mock.calls.filter(([cmd,args])=>cmd==="core_command"&&args.request.operation==="model_configuration_probe")).toHaveLength(0);
 await expect(coreCommand("model_configuration_probe",{body:request})).rejects.toThrow(/格式不兼容/);
});

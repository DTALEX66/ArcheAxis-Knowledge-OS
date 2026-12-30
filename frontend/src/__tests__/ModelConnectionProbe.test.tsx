import {describe,it,expect,vi,beforeEach} from "vitest";
import {fireEvent,render,screen} from "@testing-library/react";
import {ModelConnectionProbe} from "../components/ModelConnectionProbe";
import type {ModelConfiguration} from "../api/generated/model-configuration-contract";
const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const config:ModelConfiguration={schema:"archeaxis.model-configuration/v1",workspace_id:"a".repeat(32),restore_epoch:"initial",revision:3,profiles:{cloud:{endpoint:"https://example.com/v1",protocol:"openai-buffered",model:"synthetic",credential_ref:"aak_cred_"+"a".repeat(32),max_tokens:1024,timeout_s:60}},bindings:[]};
beforeEach(()=>bridge.call.mockReset());
describe("model probes",()=>{
 it("requires explicit external and inference consent and sends saved identity only",async()=>{
  bridge.call.mockImplementation(async(op,p)=>op!=="model_configuration_probe"?{}:({operation:p.body.operation,profile_id:"cloud",revision:3,status:p.body.operation==="inventory"?"DIRECTORY_READ":"INFERENCE_PASSED",models:p.body.operation==="inventory"?["synthetic"]:[],observed_model:p.body.operation==="inventory"?null:"synthetic",usage:p.body.operation==="inventory"?null:{input_tokens:4,output_tokens:1}}));
  render(<ModelConnectionProbe configuration={config} profileId="cloud" disabled={false}/>);
  const inventory=screen.getByText("读取已保存连接目录"),inference=screen.getByText("验证固定文本推理");
  expect(inventory).toBeDisabled();expect(inference).toBeDisabled();
  fireEvent.click(screen.getByLabelText("确认本次检测连接已配置的云端服务"));fireEvent.click(inventory);
  await screen.findByText(/目录读取成功/);expect(inference).toBeDisabled();
  const probeCalls=()=>bridge.call.mock.calls.filter(([op])=>op==="model_configuration_probe");const request=probeCalls()[0][1].body;
  expect(request).toEqual({workspace_id:config.workspace_id,restore_epoch:"initial",revision:3,profile_id:"cloud",operation:"inventory",request_id:expect.any(String),external_confirmed:true,usage_confirmed:false});
  expect(JSON.stringify(request)).not.toContain("example.com");
  fireEvent.click(screen.getByLabelText("确认本次检测连接已配置的云端服务"));fireEvent.click(screen.getByLabelText(/允许本次固定合成文本推理/));fireEvent.click(inference);
  await screen.findByText(/固定合成文本推理通过/);
  expect(probeCalls()[1][1].body).toMatchObject({operation:"inference",feature:"text",usage_confirmed:true,external_confirmed:true});
  expect(probeCalls()[1][1].body.request_id).not.toBe(request.request_id);
 });
 it("refuses mismatched receipts and never retries",async()=>{
  bridge.call.mockResolvedValue({operation:"inference",profile_id:"cloud",revision:4,status:"INFERENCE_PASSED",models:[],observed_model:"synthetic",usage:null});
  render(<ModelConnectionProbe configuration={config} profileId="cloud" disabled={false}/>);
  fireEvent.click(screen.getByLabelText("确认本次检测连接已配置的云端服务"));fireEvent.click(screen.getByLabelText(/允许本次固定合成文本推理/));fireEvent.click(screen.getByText("验证固定文本推理"));
  await screen.findByText(/检测未通过或结果未知/);expect(bridge.call).toHaveBeenCalledTimes(1);expect(screen.queryByText(/实际响应模型/)).toBeNull();
 });
 it("does not test an unsaved configuration",()=>{render(<ModelConnectionProbe configuration={config} profileId="cloud" disabled/>);expect(screen.getByText("读取已保存连接目录")).toBeDisabled();expect(screen.getByText("验证固定文本推理")).toBeDisabled();expect(bridge.call).not.toHaveBeenCalled();});
});

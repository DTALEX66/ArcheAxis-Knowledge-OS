import { beforeEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MachineAnswerPanel } from "../components/MachineAnswerPanel";
import { assertCoreDto } from "../api/generated/core-contract";
import { createHash, webcrypto } from "node:crypto";
const bridge = vi.hoisted(() => ({call: vi.fn()}));
vi.mock("../api/core", () => ({coreCommand: bridge.call}));
const reply = {schema:"archeaxis.machine-inventory/v1",status:"READ_VERIFIED",listed_model_count:1,selected_model_listed:true,loaded_status:"UNKNOWN",inference_status:"NOT_EXECUTED",usage:null,cost:null,evidence_scope:"MODEL_INVENTORY_ONLY"};
beforeEach(() => { bridge.call.mockReset(); });

it("keeps inventory read-only when refresh fails, never adds a task model selector", async()=>{
  bridge.call.mockResolvedValueOnce({...reply,model_choices:["m1"]}).mockRejectedValueOnce(new Error("synthetic inventory failure"));
  render(<MachineAnswerPanel knowledgeId="k1"/>);
  const user=userEvent.setup();
  expect(screen.queryByLabelText("兼容模式本地回答模型")).not.toBeInTheDocument();
  expect(screen.getByText(/模型统一由「设置 → 模型与连接」/)).toBeInTheDocument();
  await user.click(screen.getByRole("button",{name:"探测本地模型清单"}));
  await screen.findByText(/共 1 项，推理未验证/);
  await user.click(screen.getByRole("button",{name:"探测本地模型清单"}));
  await screen.findByText("清单读取失败，请重新探测。");
  expect(screen.queryByRole("option",{name:"m1"})).not.toBeInTheDocument();
});

it("probes only after an explicit click and blocks a duplicate pending request", async () => {
  let resolve!: (value: unknown) => void;
  bridge.call.mockImplementation(() => new Promise(done => {resolve = done;}));
  render(<MachineAnswerPanel knowledgeId="k1" />);
  expect(bridge.call).not.toHaveBeenCalled();
  const user = userEvent.setup(); const button = screen.getByRole("button", {name:"探测本地模型清单"});
  await user.click(button); await user.click(button);
  expect(bridge.call).toHaveBeenCalledTimes(1);
  expect(bridge.call).toHaveBeenCalledWith("machine_inventory");
  resolve(reply);
  await waitFor(() => expect(screen.getByLabelText("本地模型清单探测结果")).toHaveTextContent("共 1 项，推理未验证"));
});

it("ignores a late result after changing knowledge", async () => {
  let resolve!: (value: unknown) => void;
  bridge.call.mockImplementation(() => new Promise(done => {resolve = done;}));
  const ui = render(<MachineAnswerPanel knowledgeId="k1" />);
  await userEvent.setup().click(screen.getByRole("button", {name:"探测本地模型清单"}));
  ui.rerender(<MachineAnswerPanel knowledgeId="k2" />);
  resolve(reply);
  await waitFor(() => expect(screen.getByLabelText("本地模型清单探测结果")).toBeEmptyDOMElement());
  expect(screen.getByLabelText("本地模型清单探测结果")).not.toHaveTextContent("共 1 项");
});

it("rejects fake availability, leaked fields and fabricated failed counts", () => {
  expect(assertCoreDto("MachineInventoryDto", reply)).toEqual(reply);
  for(const model_choices of [[""],["m\n"],["m".repeat(257)],Array(257).fill("m")])expect(()=>assertCoreDto("MachineInventoryDto",{...reply,model_choices})).toThrow();
  for (const patch of [{loaded_status:"LOADED"},{inference_status:"PASS"},{endpoint:"SYNTHETIC_PRIVATE"},{status:"READ_FAILED"},{listed_model_count:257},{listed_model_count:-1},{listed_model_count:Infinity},{cost:0}]) {
    expect(() => assertCoreDto("MachineInventoryDto", {...reply,...patch})).toThrow();
  }
  expect(assertCoreDto("MachineInventoryDto", {...reply,status:"READ_FAILED",listed_model_count:null,selected_model_listed:null})).toBeTruthy();
});

it("freezes the globally configured model and retains the lost-ACK request", async () => {
  vi.stubGlobal("crypto", webcrypto);
  const requests: Record<string,unknown>[]=[];
  let doc: Record<string,unknown>;
  const profile={endpoint:"http://127.0.0.1:1234/v1",protocol:"openai",model:"m1",credential_ref:null,max_tokens:4096,timeout_s:120};
  const workspace="a".repeat(32);
  const configuration={schema:"archeaxis.model-configuration/v1",revision:7,profiles:{saved:profile},bindings:[{purpose:"answer",lane:"fast",profile_id:"saved"}],workspace_id:workspace,restore_epoch:"initial"};
  const resolved={schema:"archeaxis.resolved-model/v1",configuration_revision:7,configuration_sha256:"b".repeat(64),purpose:"answer",lane:"fast",profile_id:"saved",profile,workspace_id:workspace,restore_epoch:"initial"};
  bridge.call.mockImplementation(async(operation:string,payload?:{body:Record<string,unknown>})=>{
    if(operation==="model_configuration_get")return configuration;
    if(operation==="model_configuration_resolve")return resolved;
    if(operation==="machine_inventory")return {...reply,model_choices:["m1","m2"]};
    if(operation==="machine_answer"){
      const request=payload!.body; requests.push(structuredClone(request));
      if(requests.length===1)throw new Error("synthetic lost ACK");
      doc={schema:"archeaxis.machine-answer/v1",answer_id:"answer_req_"+createHash("sha256").update(String(request.client_request_id)).digest("hex"),client_request_id:request.client_request_id,knowledge_id:"k1",question:request.question,authority:"candidate",answer:{answer:"synthetic answer",model:"m1",requested_model:"m1"},request:{schema:"archeaxis.machine-answer-request/v1",knowledge_id:"k1",question:request.question,max_tokens:request.max_tokens,timeout_s:120,context_grant:null,context_sha256:"a".repeat(64),model:"m1"}};
      return doc;
    }
    if(operation==="machine_task_get")return {task_id:doc.answer_id,scope:"runtime.answer",outcome:"unmeasured",model_version:"m1",knowledge_version:"k1@v1",conditions:JSON.stringify(doc)};
    throw new Error("unexpected operation");
  });
  render(<MachineAnswerPanel knowledgeId="k1"/>);
  const user=userEvent.setup();
  await user.click(screen.getByRole("button",{name:"探测本地模型清单"}));
  expect(screen.queryByLabelText("兼容模式本地回答模型")).not.toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText("本次输出预算"),"4096");
  await user.type(screen.getByLabelText("实际问题"),"synthetic question");
  await user.click(screen.getByRole("button",{name:"执行本地机器回答"}));
  await waitFor(()=>expect(screen.getByLabelText("本次输出预算")).toBeDisabled());
  expect(screen.getByLabelText("本次输出预算")).toBeDisabled();
  await user.click(screen.getByRole("button",{name:"重试同一回答请求"}));
  expect(screen.queryByLabelText("真实机器回答")).not.toBeInTheDocument();
  expect(screen.getByRole("button",{name:"重试同一回答请求"})).toBeDisabled();
  expect(requests).toHaveLength(1);
  expect(requests[0].model).toBe("m1"); expect(requests[0].model_configuration).toEqual(resolved); expect(typeof requests[0].client_request_id).toBe("string");
  expect(requests[0].max_tokens).toBe(4096);
  vi.unstubAllGlobals();
});

it("refuses a new task with an unbound saved configuration; no model inventory fallback", async () => {
  const user=userEvent.setup();
  bridge.call.mockImplementation(async (operation:string)=>{
    if(operation==="model_configuration_get")return {schema:"archeaxis.model-configuration/v1",revision:7,profiles:{},bindings:[],workspace_id:"a".repeat(32),restore_epoch:"initial"};
    if(operation==="model_configuration_resolve")throw new Error("MODEL_BINDING_REQUIRED");
    throw new Error("unexpected operation");
  });
  render(<MachineAnswerPanel knowledgeId="k1"/>);
  await user.type(screen.getByLabelText("实际问题"),"synthetic question");
  await user.click(screen.getByRole("button",{name:"执行本地机器回答"}));
  await screen.findByText("回答用途配置未绑定或读取失败，请在设置中检查。");
  expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["model_configuration_get","model_configuration_resolve"]);
});

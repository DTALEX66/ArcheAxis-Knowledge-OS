import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {webcrypto} from "node:crypto";
import {ConversationContextScope,conversationScopeSummary} from "../components/ConversationContextScope";
import {ConversationPanel} from "../components/ConversationPanel";
import type {ConversationPreviewDto, ConversationRequestDto} from "../api/generated/conversation";

const bridge=vi.hoisted(()=>({call:vi.fn()}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const workspace="a".repeat(32),epoch="initial";
const request:ConversationRequestDto={session_id:"session_a",request_id:"request_a",purpose:"companion",material:null,selection:null,question:"合成问题",model:null,max_tokens:2048,timeout_s:120,preview:false,confirmed_plan_sha256:null};
function frozen(body:ConversationRequestDto=request, enabled=true):ConversationPreviewDto {
  return {schema:"archeaxis.conversation-preview/v1",network_performed:false,plan_sha256:"b".repeat(64),plan:{
    schema:"archeaxis.conversation-plan/v1",request:body,consumer:"archeaxis",session_sequence:0,
    context_sha256:"c".repeat(64),material_proof:null,restore_epoch:epoch,delivery:"BUFFERED",
    destination:"LOCAL_LOOPBACK_ONLY",destination_candidates:["http://127.0.0.1:1234/v1"],model_binding:"legacy_owned_local_probe",usage:null,cost:null,
    answer_policy:"companion_general",character_context:{schema:"archeaxis.character-context/v1",workspace_id:workspace,restore_epoch:epoch,revision:2,
      enabled,preferences:enabled?"合成偏好":"",learning_goals:enabled?"合成学习目标":"",approved_memories:enabled?[{id:"memory_a",text:"合成获准记忆",provenance:"合成来源"}]:[],
      authority:"human_preferences_only",grants:[],knowledge_admitted:false}
  }};
}
async function expand(){
  const details=screen.getByLabelText("会话冻结上下文") as HTMLDetailsElement;
  const summary=details.querySelector("summary")!;
  fireEvent.click(summary);
  await waitFor(()=>expect(details.open).toBe(true));
  return within(details);
}
beforeEach(()=>{bridge.call.mockReset();vi.stubGlobal("crypto",webcrypto);});
afterEach(()=>vi.unstubAllGlobals());

it("reveals only the actual frozen character context on explicit disclosure, never grants knowledge",async()=>{
  render(<ConversationContextScope preview={frozen()}/>);
  expect(screen.getByText("本次上下文 · 记忆 1 条")).toBeVisible();
  expect(screen.queryByText("合成获准记忆")).toBeNull();
  const scope=await expand();
  expect(await scope.findByText("合成获准记忆")).toBeVisible();
  expect(scope.getByText("已启用 · 冻结档案 v2")).toBeVisible();
  expect(scope.getByText("未附加固定材料")).toBeVisible();
  expect(scope.getByText("本次会话未消费 AI 库授权；人物记忆不是知识或操作权限。")).toBeVisible();
  expect(scope.getByText("一般陪伴 · 候选回答")).toBeVisible();
  expect(bridge.call).not.toHaveBeenCalled();
});
it.each(["disabled","epoch","grant","missing"] as const)("keeps %s memory truthful, without showing unverified contents",async mode=>{
  const preview=frozen(request,mode!=="disabled");
  if(mode==="epoch")preview.plan.character_context!.restore_epoch="different";
  if(mode==="grant")preview.plan.character_context!.grants=["unexpected" as unknown];
  if(mode==="missing")delete preview.plan.character_context;
  render(<ConversationContextScope preview={preview}/>);
  expect(screen.getByText(mode==="disabled"?"本次上下文 · 记忆已停用":"本次上下文 · 记忆范围待核对")).toBeVisible();
  const scope=await expand();
  expect(await scope.findByText(mode==="disabled"?"已停用，不带入偏好或记忆":"记忆范围待核对")).toBeVisible();
  expect(scope.queryByText("合成获准记忆")).toBeNull();
  if(mode!=="disabled")expect(scope.getByText("本次授权范围待核对，不能推定已授权知识。")).toBeVisible();
});
it.each([true,false])("describes material evidence as unadmitted or unverified (matching=%s)",async matching=>{
  const material={kind:"document" as const,document_id:"doc_a",version:2,content_sha256:"d".repeat(64),block_id:null};
  const selected={start_utf16:0,end_utf16:2,quote_sha256:"e".repeat(64)};
  const preview=frozen({...request,purpose:"material_learning",material,selection:selected});
  preview.plan.answer_policy="grounded";
  preview.plan.material_proof={material:matching?material:{...material,version:3},selection:selected,provenance:{source_id:null,source_revision:null},context_sha256:"f".repeat(64),bytes:3,authority:"unverified_material"};
  render(<ConversationContextScope preview={preview}/>);
  const scope=await expand();
  expect(await scope.findByText(matching?"固定材料 · 未采纳为知识":"材料范围待核对")).toBeVisible();
  expect(scope.getByText("材料学习 · 候选回答")).toBeVisible();
  expect(scope.getByText("本次会话未消费 AI 库授权；人物记忆不是知识或操作权限。")).toBeVisible();
});

const summary={session_id:"session_a",title:"合成会话",last_sequence:0,consumer:"archeaxis"};
const session={schema:"archeaxis.conversation-session/v1",...summary,events:[],requests:[],delivery:"BUFFERED",cross_project_consumer:"UNVERIFIED"};
it("explicit navigation is inert for inference and the view shows the actual preview before confirmation",async()=>{
  const openAiLibrary=vi.fn(),openMemoryProfile=vi.fn(),openModelSettings=vi.fn();
  bridge.call.mockImplementation(async(op,p)=>{
    if(op==="model_configuration_get")return {revision:0};
    if(op==="conversation_history")return p.body.session_id?session:{schema:"archeaxis.conversation-catalog/v1",sessions:[summary],limit:16};
    if(op==="conversation_request"&&p.body.preview)return frozen({...p.body,preview:false,confirmed_plan_sha256:null});
    throw Error("Unexpected operation: "+op);
  });
  render(<ConversationPanel slot="sidebar" onOpenAiLibrary={openAiLibrary} onOpenMemoryProfile={openMemoryProfile} onOpenModelSettings={openModelSettings}/>);
  await screen.findByText("合成会话 · 1");
  fireEvent.click(screen.getByText("相关工作区"));
  fireEvent.click(screen.getByRole("button",{name:"AI 库"}));
  fireEvent.click(screen.getByRole("button",{name:"人物档案"}));
  fireEvent.click(screen.getByRole("button",{name:"模型与连接"}));
  expect(openAiLibrary).toHaveBeenCalledTimes(1);expect(openMemoryProfile).toHaveBeenCalledTimes(1);expect(openModelSettings).toHaveBeenCalledTimes(1);
  expect(bridge.call.mock.calls.every(([op])=>op==="conversation_history")).toBe(true);
  fireEvent.change(screen.getByLabelText("已保存会话"),{target:{value:"session_a"}});
  await screen.findByText("当前会话：合成会话");
  fireEvent.change(screen.getByLabelText("会话问题"),{target:{value:"合成问题"}});
  fireEvent.click(screen.getByText("预览会话请求"));
  expect(await screen.findByText("本次上下文 · 记忆 1 条")).toBeVisible();
  expect(screen.getByText("确认执行同一会话请求")).toBeEnabled();
  expect(bridge.call.mock.calls.filter(([op])=>op==="conversation_request")).toHaveLength(1);
  expect(bridge.call.mock.calls.find(([op])=>op==="conversation_request")![1].body).toMatchObject({purpose:"companion",material:null,selection:null,preview:true});
  fireEvent.change(screen.getByLabelText("会话问题"),{target:{value:"新问题"}});
  expect(screen.queryByLabelText("会话冻结上下文")).toBeNull();
  expect(screen.queryByText("确认执行同一会话请求")).toBeNull();
});

it("reader keeps the local draft and frozen permission summary compact without changing execution",async()=>{
  bridge.call.mockImplementation(async(op,p)=>{
    if(op==="model_configuration_get")return {revision:0};
    if(op==="conversation_history")return p.body.session_id?session:{schema:"archeaxis.conversation-catalog/v1",sessions:[summary],limit:16};
    if(op==="conversation_request"&&p.body.preview)return frozen({...p.body,preview:false,confirmed_plan_sha256:null});
    throw Error("Unexpected operation: "+op);
  });
  render(<ConversationPanel slot="reader"/>);
  expect(screen.getByRole("status",{name:"本次权限范围"})).toHaveTextContent("本机工作区 · 未附固定材料 · 新问题未授权外发");
  fireEvent.click(screen.getByText("会话与历史管理"));
  await screen.findByText("合成会话 · 1");
  fireEvent.change(screen.getByLabelText("已保存会话"),{target:{value:"session_a"}});
  await screen.findByText("当前会话：合成会话");
  expect(screen.getByLabelText("会话问题")).toBeVisible();
  fireEvent.change(screen.getByLabelText("会话问题"),{target:{value:"合成问题"}});
  fireEvent.click(screen.getByText("预览会话请求"));
  const scope=await screen.findByLabelText("本次权限范围") as HTMLDetailsElement;
  expect(scope.tagName).toBe("DETAILS");expect(scope.open).toBe(false);
  expect(scope.querySelector("summary")).toHaveTextContent("本机服务 · 未附加固定材料 · 未授权外发");
  expect(screen.getByLabelText("会话问题")).toBeVisible();
  expect(screen.getByText("确认执行同一会话请求")).toBeEnabled();
  expect(bridge.call.mock.calls.filter(([op])=>op==="conversation_request")).toHaveLength(1);
  fireEvent.click(scope.querySelector("summary")!);
  await waitFor(()=>expect(scope.open).toBe(true));
  expect(within(scope).getByText("合成获准记忆")).toBeVisible();
  expect(within(scope).getByText("本次会话未消费 AI 库授权；人物记忆不是知识或操作权限。")).toBeVisible();
  expect(bridge.call.mock.calls.filter(([op])=>op==="conversation_request")).toHaveLength(1);
  fireEvent.change(screen.getByLabelText("会话问题"),{target:{value:"新问题"}});
  expect(screen.queryByText("确认执行同一会话请求")).toBeNull();
  expect(screen.getByRole("status",{name:"本次权限范围"})).toHaveTextContent("新问题未授权外发");
});
it("uses only a recognised frozen jurisdiction and never describes a network preview as an existing grant",()=>{
  const preview=frozen();
  expect(conversationScopeSummary(preview)).toBe("本机服务 · 未附加固定材料 · 未授权外发");
  preview.plan.destination="PUBLIC_HTTPS";
  expect(conversationScopeSummary(preview)).toBe("公网服务 · 未附加固定材料 · 本次外发待确认");
  preview.plan.destination="PRIVATE_NETWORK";
  expect(conversationScopeSummary(preview)).toBe("自建网络 · 未附加固定材料 · 本次外发待确认");
  preview.plan_sha256="invalid";
  expect(conversationScopeSummary(preview)).toBe("本次权限范围待核对");
});

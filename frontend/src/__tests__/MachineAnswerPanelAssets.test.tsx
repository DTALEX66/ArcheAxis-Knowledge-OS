import { within } from "@testing-library/react";
import { beforeEach,afterEach,it,expect,vi } from "vitest";
import { createHash,webcrypto } from "node:crypto";
import { fireEvent,render,screen,waitFor } from "@testing-library/react";
import { MachineAnswerPanel } from "../components/MachineAnswerPanel";
import { ApiError } from "../api/client";
import type { AssetPacketRequest } from "../api/generated/ai-asset-contract";
import { CoreWorkingStateSession, type WorkingRead, type WorkingTransport } from "../presentation/coreWorkingState";
import { CoreWorkingStateProvider } from "../presentation/useCoreWorkingState";
type J=Record<string,any>;
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock("../api/core",()=>({coreCommand:(op:string,...args:unknown[])=>op==="model_configuration_get"?Promise.resolve({schema:"archeaxis.model-configuration/v1",revision:0,workspace_id:"a".repeat(32),restore_epoch:"initial",profiles:{},bindings:[]}):bridge.call(op,...args)}));
const knowledge={document_id:"knowledge_grant",version:1,content_sha256:"a".repeat(64),purpose:"真实知识用途"};
const asset:AssetPacketRequest={request_id:"selection_only",asset:{document_id:"asset",version:2,content_sha256:"b".repeat(64)},grant:{document_id:"asset_grant",version:3,content_sha256:"c".repeat(64)},purpose:"固定资产用途",consumer:"local-machine",operation:"answer"};
const metadata=(b:J,operation="answer")=>({schema:"archeaxis.machine-asset-context/v1",asset:b.asset_context_grant.asset,grant:b.asset_context_grant.grant,consumer:"local-machine",operation,packet_sha256:"d".repeat(64),member_snapshots:[],tool_execution:"NOT_EXECUTED",private_session_access:false});
function answer(b:J){return {schema:"archeaxis.machine-answer/v1",answer_id:"answer_req_"+createHash("sha256").update(b.client_request_id).digest("hex"),client_request_id:b.client_request_id,knowledge_id:b.knowledge_id,question:b.question,answer:{answer:"SIMULATED回答",model:"fixture"},authority:"candidate",request:{schema:"archeaxis.machine-answer-request/v1",knowledge_id:b.knowledge_id,question:b.question,max_tokens:b.max_tokens,timeout_s:b.timeout_s,context_grant:b.context_grant,context_sha256:"e".repeat(64),knowledge_context_sha256:"f".repeat(64),asset_context_grant:structuredClone(b.asset_context_grant),asset_client_request_id:b.client_request_id,asset_context:metadata(b)}};}
const task=(v:J)=>({task_id:v.answer_id,conditions:JSON.stringify(v),scope:"runtime.answer",knowledge_version:v.knowledge_id+"@v1",model_version:v.answer.model,outcome:"unmeasured"});
beforeEach(()=>{vi.stubGlobal("crypto",webcrypto);bridge.call.mockReset();});afterEach(()=>vi.unstubAllGlobals());
it("knowledge grant remains mandatory and selection does not infer",()=>{render(<MachineAnswerPanel knowledgeId="k" scoped assetScoped assetContextGrant={asset}/>);fireEvent.change(screen.getByLabelText("实际问题"),{target:{value:"问题"}});expect(screen.getByRole("button",{name:"执行本地机器回答"})).toBeDisabled();expect(bridge.call).not.toHaveBeenCalled();});
it("UNKNOWN freezes full asset request while later selection/question changes cannot mutate retry",async()=>{let saved:J|null=null;const requests:J[]=[];bridge.call.mockImplementation(async(op,p)=>{if(op==="machine_answer"){requests.push(structuredClone(p.body));saved=answer(p.body);if(requests.length===1)throw new ApiError(502,"lost ack");return saved;}if(op==="machine_task_get")return task(saved!);throw new Error(op);});const view=render(<MachineAnswerPanel knowledgeId="k" scoped contextGrant={knowledge} assetScoped assetContextGrant={asset}/>);fireEvent.change(screen.getByLabelText("实际问题"),{target:{value:"原问题"}});fireEvent.click(screen.getByRole("button",{name:"执行本地机器回答"}));await screen.findByText(/回答结果待核对，请读取历史/);view.rerender(<MachineAnswerPanel knowledgeId="k" scoped contextGrant={knowledge} assetScoped assetContextGrant={{...asset,purpose:"后来用途"}}/>);fireEvent.change(screen.getByLabelText("实际问题"),{target:{value:"后来草稿"}});fireEvent.click(screen.getByRole("button",{name:"重试同一回答请求"}));expect(screen.queryByLabelText("真实机器回答")).not.toBeInTheDocument();expect(requests).toHaveLength(1);expect(screen.getByRole("button",{name:"重试同一回答请求"})).toBeDisabled();expect(requests[0].asset_context_grant.request_id).not.toBe("selection_only");expect(requests[0].asset_context_grant.purpose).toBe("固定资产用途");expect(screen.getByLabelText("实际问题")).toHaveValue("后来草稿");});
it("every new explicit answer gets fresh asset request ID rather than reusing selection",async()=>{let saved:J|null=null;const requests:J[]=[];bridge.call.mockImplementation(async(op,p)=>{if(op==="machine_answer"){requests.push(structuredClone(p.body));return saved=answer(p.body);}if(op==="machine_task_get")return task(saved!);throw new Error(op);});render(<MachineAnswerPanel knowledgeId="k" scoped contextGrant={knowledge} assetScoped assetContextGrant={asset}/>);fireEvent.change(screen.getByLabelText("实际问题"),{target:{value:"问题一"}});fireEvent.click(screen.getByRole("button",{name:"执行本地机器回答"}));await screen.findByLabelText("真实机器回答");fireEvent.change(screen.getByLabelText("实际问题"),{target:{value:"问题二"}});fireEvent.click(screen.getByRole("button",{name:"执行本地机器回答"}));await waitFor(()=>expect(requests).toHaveLength(2));await screen.findByLabelText("真实机器回答");expect(requests[0].asset_context_grant.request_id).not.toBe(requests[1].asset_context_grant.request_id);expect(requests[1].asset_context_grant.asset).toEqual(asset.asset);});
it.each(["grant","operation","private_session_access"])("wrong asset receipt %s cannot publish a model answer",async field=>{bridge.call.mockImplementation(async(op,p)=>{if(op!=="machine_answer")throw new Error("must not trust");const v=answer(p.body);if(field==="grant")v.request.asset_context.grant={...asset.grant,version:99};else (v.request.asset_context as J)[field]=field==="operation"?"retest":true;return v;});render(<MachineAnswerPanel knowledgeId="k" scoped contextGrant={knowledge} assetScoped assetContextGrant={asset}/>);fireEvent.change(screen.getByLabelText("实际问题"),{target:{value:"问题"}});fireEvent.click(screen.getByRole("button",{name:"执行本地机器回答"}));await screen.findByText(/回答结果待核对，请读取历史/);expect(screen.queryByLabelText("真实机器回答")).not.toBeInTheDocument();expect(bridge.call).toHaveBeenCalledTimes(1);});
it("withdrawn selection pauses new execution but leaves history controls intact",()=>{const view=render(<MachineAnswerPanel knowledgeId="k" scoped contextGrant={knowledge} assetScoped assetContextGrant={asset}/>);fireEvent.change(screen.getByLabelText("实际问题"),{target:{value:"草稿"}});view.rerender(<MachineAnswerPanel knowledgeId="k" scoped contextGrant={knowledge} assetScoped/>);expect(screen.getByRole("button",{name:"执行本地机器回答"})).toBeDisabled();expect(screen.getByRole("button",{name:"读取机器学习历史"})).toBeEnabled();expect(screen.getByLabelText("实际问题")).toHaveValue("草稿");expect(bridge.call).not.toHaveBeenCalled();});
it.each(["purpose","request_id","asset_client_request_id"])("same pins with wrong raw asset %s cannot acknowledge the frozen answer",async field=>{
 bridge.call.mockImplementation(async(op,p)=>{if(op!=="machine_answer")throw new Error("must not accept");const v=answer(p.body);if(field==="asset_client_request_id")v.request.asset_client_request_id="other_machine";else (v.request.asset_context_grant as J)[field]="changed";return v;});
 render(<MachineAnswerPanel knowledgeId="k" scoped contextGrant={knowledge} assetContextGrant={asset}/>);fireEvent.change(screen.getByLabelText("实际问题"),{target:{value:"问题"}});fireEvent.click(screen.getByRole("button",{name:"执行本地机器回答"}));await screen.findByText(/回答结果待核对，请读取历史/);expect(screen.queryByLabelText("真实机器回答")).not.toBeInTheDocument();expect(screen.getByRole("button",{name:"重试同一回答请求"})).toBeDisabled();
});
it.each(["purpose","request_id","asset_client_request_id"])("UNKNOWN history with changed %s leaves the original request frozen",async field=>{
 let original:J|null=null;const requests:J[]=[];let row:J;
 bridge.call.mockImplementation(async(op,p)=>{if(op==="machine_answer"){requests.push(structuredClone(p.body));original=answer(p.body);if(requests.length===1)throw new ApiError(502,"lost ack");return original;}if(op==="machine_tasks_list"){const changed=structuredClone(original!);if(field==="asset_client_request_id")changed.request.asset_client_request_id="other_machine";else changed.request.asset_context_grant[field]="changed";row=task(changed);return {items:[row],next_cursor:null};}if(op==="machine_task_get")return requests.length===1?row:task(original!);throw new Error(op);});
 render(<MachineAnswerPanel knowledgeId="k" scoped contextGrant={knowledge} assetContextGrant={asset}/>);fireEvent.change(screen.getByLabelText("实际问题"),{target:{value:"问题"}});fireEvent.click(screen.getByRole("button",{name:"执行本地机器回答"}));await screen.findByText(/回答结果待核对，请读取历史/);fireEvent.click(screen.getByRole("button",{name:"读取机器学习历史"}));await screen.findAllByRole("button",{name:"查看原回答任务"});fireEvent.click(document.querySelector<HTMLButtonElement>('li[data-task-id^="answer_req_"] button')!);await screen.findByText(/历史记录不符，执行状态待核对/);expect(screen.queryByLabelText("真实机器回答")).not.toBeInTheDocument();fireEvent.click(screen.getByRole("button",{name:"重试同一回答请求"}));expect(screen.queryByLabelText("真实机器回答")).not.toBeInTheDocument();expect(requests).toHaveLength(1);expect(screen.getByRole("button",{name:"重试同一回答请求"})).toBeDisabled();
});
it("frozen request retains strict acknowledgement checks when current asset props disappear",async()=>{
 let calls=0;bridge.call.mockImplementation(async(op,p)=>{if(op!=="machine_answer")throw new Error("must not accept");if(++calls===1)throw new ApiError(502,"lost ack");const v=answer(p.body);v.request.timeout_s=999;return v;});
 const view=render(<MachineAnswerPanel knowledgeId="k" contextGrant={knowledge} assetContextGrant={asset}/>);fireEvent.change(screen.getByLabelText("实际问题"),{target:{value:"问题"}});fireEvent.click(screen.getByRole("button",{name:"执行本地机器回答"}));await screen.findByText(/回答结果待核对，请读取历史/);view.rerender(<MachineAnswerPanel knowledgeId="k"/>);fireEvent.click(screen.getByRole("button",{name:"重试同一回答请求"}));expect(calls).toBe(1);expect(screen.getByRole("button",{name:"重试同一回答请求"})).toBeDisabled();expect(screen.queryByLabelText("真实机器回答")).not.toBeInTheDocument();
});
it("executed asset answer withheld is never automatically retried",async()=>{bridge.call.mockRejectedValue(new ApiError(403,"WITHHELD","unavailable",{execution_state:"EXECUTED_BUT_WITHHELD",answer_published:false,audit_status:"RECORDED",audit_task_id:"withheld_"+"a".repeat(64)}));render(<MachineAnswerPanel knowledgeId="k" scoped contextGrant={knowledge} assetScoped assetContextGrant={asset}/>);fireEvent.change(screen.getByLabelText("实际问题"),{target:{value:"原问题"}});fireEvent.click(screen.getByRole("button",{name:"执行本地机器回答"}));await screen.findByRole("button",{name:"结束已执行但未发布的请求，保留草稿"});expect(screen.getByRole("button",{name:"执行本地机器回答"})).toBeDisabled();expect(screen.queryByRole("button",{name:"重试同一回答请求"})).not.toBeInTheDocument();expect(bridge.call).toHaveBeenCalledTimes(1);});
it.each(["valid","invalid"])("source asset answer requires independent retest asset and validates %s execution budget",async(mode)=>{
 const original={schema:"archeaxis.machine-answer/v1",answer_id:"old",knowledge_id:"k",question:"原问题",answer:{answer:"原回答",model:"fixture"},authority:"candidate",request:{asset_context:metadata({asset_context_grant:asset})}};
 const correction={answer_id:"old",failed_task_id:"evaluation_old",correction_candidate_id:"corrected",corrects_knowledge_id:"k",question:"原问题",machine_answer:"原回答",corrected_answer:"更正内容",error_note:"依据",reviewer:"本人"};
 const evaluation={...original,correction},failed={...task(evaluation),task_id:"evaluation_old",scope:"runtime.evaluation.failed",outcome:"failed"};let result:J|null=null;const requests:J[]=[];
 bridge.call.mockImplementation(async(op,p)=>{if(op==="machine_tasks_list")return {items:[failed],next_cursor:null};if(op==="knowledge_get")return {knowledge_id:"corrected",body:"更正内容",version:"v2",status:"accepted"};if(op==="machine_task_get")return p.task_id==="old"?task(original):p.task_id==="evaluation_old"?failed:{...task(result!),scope:"runtime.retest",retest_of:result!.retest_of};if(op==="machine_retest"){const b=p.body;requests.push(structuredClone(b));const raw={retest_of:b.retest_of,knowledge_id:b.knowledge_id,question:b.question,max_tokens:b.max_tokens,context_grant:b.context_grant,asset_context_grant:b.asset_context_grant};result={schema:"archeaxis.machine-retest/v1",answer_id:"retest",retest_task_id:"retest",retest_of:b.retest_of,knowledge_id:b.knowledge_id,question:b.question,answer:{answer:"SIMULATED复测",model:"fixture"},authority:"candidate",request:raw,execution_request:{schema:"archeaxis.machine-retest-execution/v1",request:raw,timeout_s:mode==="invalid"?121:120,context_sha256:"e".repeat(64),knowledge_context_sha256:"f".repeat(64),asset_context:metadata(b,"retest")}};return result;}throw new Error(op);});
 const view=render(<MachineAnswerPanel knowledgeId="k" scoped contextGrant={knowledge} retestContextGrant={knowledge}/>);fireEvent.click(screen.getByRole("button",{name:"读取机器学习历史"}));fireEvent.click(await savedTaskButton("evaluation_old", "查看使用者纠正记录"));await screen.findByLabelText("真实机器回答");expect(screen.getByRole("button",{name:"以已接受纠正知识运行独立复测"})).toBeDisabled();
 view.rerender(<MachineAnswerPanel knowledgeId="k" scoped contextGrant={knowledge} retestContextGrant={knowledge} retestAssetScoped retestAssetContextGrant={{...asset,operation:"retest"}}/>);fireEvent.click(screen.getByRole("button",{name:"以已接受纠正知识运行独立复测"}));if(mode==="valid"){await screen.findByLabelText("独立复测机器回答");}else{await screen.findByText(/复测结果待核对/);expect(screen.queryByLabelText("独立复测机器回答")).not.toBeInTheDocument();view.rerender(<MachineAnswerPanel knowledgeId="k" scoped contextGrant={knowledge} retestContextGrant={knowledge} retestAssetScoped retestAssetContextGrant={{...asset,operation:"retest",purpose:"变更用途"}}/>);expect(screen.getByRole("button",{name:"重试上次复测"})).toBeDisabled();fireEvent.click(screen.getByRole("button",{name:"重试上次复测"}));}expect(requests).toHaveLength(1);expect(requests[0].asset_context_grant.operation).toBe("retest");expect(requests[0].asset_context_grant.request_id).not.toBe("selection_only");
});

async function savedTaskButton(taskId: string, expectedAction: string) {
  return waitFor(() => {
    const rows = [...document.querySelectorAll('[aria-label="既有机器学习任务"] li[data-task-id]')]
      .filter(row => row.getAttribute("data-task-id") === taskId);
    expect(rows).toHaveLength(1);
    return within(rows[0] as HTMLElement).getByRole("button", { name: expectedAction });
  });
}

const retestFormat = {
  json_schema: { name: "archeaxis_response", schema: {
    additionalProperties: false, properties: { conclusion: { type: "string" } },
    required: ["conclusion"], type: "object",
  }, strict: true }, type: "json_schema",
};
const retestFormatDigest = createHash("sha256").update(JSON.stringify(retestFormat)).digest("hex");

it.each([false, true])("requires a verified successor and its own grant (broken lineage: %s)", async brokenEdge => {
  const original = { schema: "archeaxis.machine-answer/v1", answer_id: "old", knowledge_id: "k",
    question: "原问题", answer: { answer: "原回答", model: "fixture" }, authority: "candidate", request: {} };
  const evaluation = { ...original, correction: { answer_id: "old", failed_task_id: "evaluation_old",
    correction_candidate_id: "corrected", corrects_knowledge_id: "k", question: "原问题", machine_answer: "原回答",
    corrected_answer: "既有纠正正文", error_note: "原依据", reviewer: "本人" } };
  const failed = { ...task(evaluation), task_id: "evaluation_old", scope: "runtime.evaluation.failed", outcome: "failed" };
  const successorGrant = { ...knowledge, document_id: "successor_grant", version: 2, purpose: "后继知识独立复测" };
  const entries: Record<string, J> = {
    corrected: { knowledge_id: "corrected", body: "既有纠正正文", version: "v2", status: "accepted",
      supersedes: [], superseded_by: brokenEdge ? ["unrelated"] : ["superseded", "unavailable"] },
    superseded: { knowledge_id: "superseded", body: "过时后继", version: "v3", status: "accepted",
      supersedes: ["corrected"], superseded_by: ["successor"] },
    successor: { knowledge_id: "successor", body: "当前后继正文", version: "v4", status: "accepted",
      supersedes: ["superseded"], superseded_by: [] },
    unavailable: { knowledge_id: "unavailable", body: "未接受后继", version: "v5", status: "candidate",
      supersedes: ["corrected"], superseded_by: [] },
    unrelated: { knowledge_id: "unrelated", body: "不相关正文", version: "v6", status: "accepted",
      supersedes: ["different-parent"], superseded_by: [] },
  };
  const onRetestTarget = vi.fn();
  const wire: J[] = [];
  let result: J | undefined;
  const retestRow = () => ({ ...task(result!), scope: "runtime.retest", retest_of: "evaluation_old" });
  bridge.call.mockImplementation(async (op, p) => {
    if (op === "machine_tasks_list") return { items: [result ? retestRow() : failed], next_cursor: null };
    if (op === "machine_task_get") return p.task_id === "evaluation_old" ? failed : p.task_id === "old" ? task(original) : retestRow();
    if (op === "knowledge_get") return entries[p.id];
    if (op === "knowledge_qualification") {
      const current = p.id === "successor" || p.id === "unrelated";
      return { knowledge_id: p.id, exists: true, active: current,
        currentness: current ? "current" : "not_current", status: entries[p.id].status };
    }
    if (op !== "machine_retest") throw new Error(op);
    wire.push(structuredClone(p.body));
    const { timeout_s, ...request } = p.body;
    result = { schema: "archeaxis.machine-retest/v1", answer_id: "retest_successor", retest_task_id: "retest_successor",
      retest_of: request.retest_of, knowledge_id: request.knowledge_id, question: request.question, request,
      answer: { answer: "SIMULATED 后继复测", model: "fixture" }, authority: "candidate", prior: { ...failed, conditions: evaluation },
      execution_request: { schema: "archeaxis.machine-retest-execution/v1", request, timeout_s, context_sha256: "e".repeat(64) } };
    return structuredClone(result);
  });
  const panel = (grant?: typeof knowledge, grantTarget?: string) => <MachineAnswerPanel knowledgeId="k" scoped contextGrant={knowledge}
    retestContextGrant={grant} retestGrantKnowledgeId={grantTarget} onRetestTarget={onRetestTarget} />;
  const view = render(panel(knowledge, "corrected"));
  fireEvent.click(screen.getByRole("button", { name: "读取机器学习历史" }));
  fireEvent.click(await savedTaskButton("evaluation_old", "查看使用者纠正记录"));
  await screen.findByLabelText("真实机器回答");
  fireEvent.click(screen.getByRole("button", { name: "读取纠正后继" }));
  if (brokenEdge) {
    await screen.findByText(/后续修订待核对|暂无可复测的后续修订/);
    expect(bridge.call).toHaveBeenCalledWith("knowledge_get", { id: "unrelated" });
    expect(screen.queryByRole("button", { name: /^选择后继复测/ })).not.toBeInTheDocument();
    expect(wire).toHaveLength(0);
    expect(screen.getByLabelText("正确答案")).toHaveValue("既有纠正正文");
    return;
  }
  const select = await screen.findByRole("button", { name: "选择后继复测 successor" });
  expect(bridge.call).toHaveBeenCalledWith("knowledge_qualification", { id: "successor" });
  expect(screen.queryByRole("button", { name: "选择后继复测 superseded" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "选择后继复测 unavailable" })).not.toBeInTheDocument();
  expect(onRetestTarget).not.toHaveBeenCalledWith("successor");
  expect(wire).toHaveLength(0);
  fireEvent.click(select);
  expect(onRetestTarget).toHaveBeenLastCalledWith("successor");
  expect(screen.getByRole("button", { name: "以已接受纠正知识运行独立复测" })).toBeDisabled();
  expect(screen.getByLabelText("正确答案")).toHaveValue("既有纠正正文");
  view.rerender(panel(successorGrant));
  expect(screen.getByRole("button", { name: "以已接受纠正知识运行独立复测" })).toBeDisabled();

  view.rerender(panel(successorGrant, "successor"));
  fireEvent.click(screen.getByRole("button", { name: "以已接受纠正知识运行独立复测" }));
  await screen.findByLabelText("独立复测机器回答");
  expect(wire).toHaveLength(1);
  expect(wire[0]).toMatchObject({ knowledge_id: "successor", retest_of: "evaluation_old", question: "原问题",
    context_grant: successorGrant });
  expect(screen.getByLabelText("正确答案")).toHaveValue("既有纠正正文");

  view.unmount();
  render(panel());
  fireEvent.click(screen.getByRole("button", { name: "读取机器学习历史" }));
  fireEvent.click(await savedTaskButton("retest_successor", "查看独立复测任务"));
  await screen.findByLabelText("独立复测机器回答");
  expect(screen.getByLabelText("复测使用的知识")).toHaveTextContent(/^successor$/);
  expect(screen.getByLabelText("正确答案")).toHaveValue("既有纠正正文");
  expect(wire).toHaveLength(1);
});

it.each([
  ["exact", null, null],
  ["stored request format mismatch", "request", "wrong-format"],
  ["stored request format missing", "request", "missing-format"],
  ["stored request digest mismatch", "request", "wrong-digest"],
  ["stored request digest missing", "request", "missing-digest"],
  ["stored execution format missing", "execution", "missing-format"],
  ["stored execution digest mismatch", "execution", "wrong-digest"],
] as const)("freezes the linked structured retest and validates %s", async (_case, location, mutation) => {
  const original = { schema: "archeaxis.machine-answer/v1", answer_id: "old", knowledge_id: "k",
    question: "原问题", answer: { answer: "原回答", model: "fixture" }, authority: "candidate",
    request: { asset_context: metadata({ asset_context_grant: asset }), response_format: retestFormat,
      response_format_sha256: retestFormatDigest } };
  const correction = { answer_id: "old", failed_task_id: "evaluation_old", correction_candidate_id: "corrected",
    corrects_knowledge_id: "k", question: "原问题", machine_answer: "原回答", corrected_answer: "更正内容",
    error_note: "依据", reviewer: "本人" };
  const evaluation = { ...original, correction };
  const failed = { ...task(evaluation), task_id: "evaluation_old", scope: "runtime.evaluation.failed", outcome: "failed" };
  let result: J | undefined;
  let state: WorkingRead = { schema: "archeaxis.ui-working-state/v1", workspace_id: "a".repeat(32), restore_epoch: "initial",
    state_revision: 0, state: { drafts: {}, opened_documents: [], active_document: null, page_id: null }, draft_digests: {},
    pending_document_id: null, recovery_candidates: null, recovery_requires_confirmation: false };
  const clearMachine: NonNullable<WorkingTransport["clearMachine"]> = vi.fn(async request => {
    expect(state.state.pending_machine?.[request.journal_id]?.operation).toBe("retest");
    const next = structuredClone(state.state);
    delete next.pending_machine;
    state = { ...state, state: next, state_revision: state.state_revision + 1 };
    return structuredClone(state);
  });
  const transport: WorkingTransport = {
    read: async () => structuredClone(state),
    write: async request => {
      state = { ...state, state: structuredClone(request.state), state_revision: state.state_revision + 1 };
      return structuredClone(state);
    },
    clearMachine, clearSaved: vi.fn(), recover: vi.fn(),
  };
  const wireRequests: J[] = [];
  function storedRetest() {
    const stored = structuredClone(result!);
    const target = location === "execution" ? stored.execution_request.request : stored.request;
    if (mutation === "wrong-format") target.response_format = {
      ...retestFormat, json_schema: { ...retestFormat.json_schema, schema: {
        ...retestFormat.json_schema.schema, properties: { conclusion: { type: "boolean" } },
      } },
    };
    if (mutation === "missing-format") delete target.response_format;
    if (mutation === "wrong-digest") target.response_format_sha256 = "0".repeat(64);
    if (mutation === "missing-digest") delete target.response_format_sha256;
    return { ...task(stored), scope: "runtime.retest", retest_of: stored.retest_of };
  }
  bridge.call.mockImplementation(async (op, payload) => {
    if (op === "machine_tasks_list") return { items: [result ? storedRetest() : failed], next_cursor: null };
    if (op === "knowledge_get") return { knowledge_id: "corrected", body: "更正内容", version: "v2", status: "accepted" };
    if (op === "machine_task_get") return payload.task_id === "old" ? task(original)
      : payload.task_id === "evaluation_old" ? failed : storedRetest();
    if (op !== "machine_retest") throw new Error(op);
    const body = structuredClone(payload.body);
    wireRequests.push(body);
    const staged = Object.values(state.state.pending_machine ?? {});
    expect(staged).toHaveLength(1);
    expect(staged[0]).toMatchObject({ operation: "retest", owner_knowledge_id: "k", body });
    const { timeout_s, ...request } = body;
    const saved = { ...request, response_format_sha256: retestFormatDigest };
    result = { schema: "archeaxis.machine-retest/v1", answer_id: "retest", retest_task_id: "retest",
      retest_of: body.retest_of, knowledge_id: body.knowledge_id, question: body.question,
      answer: { answer: '{"conclusion":"SIMULATED复测"}', model: "fixture", response_format: retestFormat,
        response_format_sha256: retestFormatDigest, format_validation: "VALID", answer_source: "content",
        finish_reason: "stop", truncated: false }, authority: "candidate",
      request: saved, prior: { ...failed, conditions: evaluation },
      execution_request: { schema: "archeaxis.machine-retest-execution/v1", request: structuredClone(saved), timeout_s,
        context_sha256: "e".repeat(64), knowledge_context_sha256: "f".repeat(64), asset_context: metadata(body, "retest") } };
    return structuredClone(result);
  });
  const panel = (session: CoreWorkingStateSession) => <CoreWorkingStateProvider session={session}>
    <MachineAnswerPanel knowledgeId="k" scoped contextGrant={knowledge} retestContextGrant={knowledge}
      retestAssetScoped retestAssetContextGrant={{ ...asset, operation: "retest" }} />
  </CoreWorkingStateProvider>;
  const first = new CoreWorkingStateSession(transport);
  await first.load();
  const view = render(panel(first));
  fireEvent.click(screen.getByRole("button", { name: "读取机器学习历史" }));
  fireEvent.click(await savedTaskButton("evaluation_old", "查看使用者纠正记录"));
  await screen.findByLabelText("真实机器回答");
  fireEvent.click(screen.getByRole("button", { name: "以已接受纠正知识运行独立复测" }));
  await waitFor(() => expect(wireRequests).toHaveLength(1));
  expect(wireRequests[0]).toMatchObject({ retest_of: "evaluation_old", knowledge_id: "corrected", question: "原问题",
    response_format: retestFormat, context_grant: knowledge });
  expect(wireRequests[0]).not.toHaveProperty("response_format_sha256");
  if (mutation) {
    await screen.findByText(/复测结果待核对/);
    expect(screen.queryByLabelText("独立复测机器回答")).not.toBeInTheDocument();
    expect(Object.values(state.state.pending_machine ?? {})[0]?.body).toEqual(wireRequests[0]);
    expect(clearMachine).not.toHaveBeenCalled();
    return;
  }
  await screen.findByLabelText("独立复测机器回答");
  expect(clearMachine).toHaveBeenCalledOnce();
  view.unmount();
  const cold = new CoreWorkingStateSession(transport);
  await cold.load();
  render(panel(cold));
  fireEvent.click(screen.getByRole("button", { name: "读取机器学习历史" }));
  fireEvent.click(await savedTaskButton("retest", "查看独立复测任务"));
  await screen.findByLabelText("独立复测机器回答");
  expect(wireRequests).toHaveLength(1);
});

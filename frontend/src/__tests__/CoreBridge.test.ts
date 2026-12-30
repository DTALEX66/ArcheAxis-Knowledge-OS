import { afterEach, describe, expect, it, vi } from "vitest";
import { coreCommand, listKnowledgeLedger, verifyCanonicalCore } from "../api/core";
import { ApiError } from "../api/client";

afterEach(() => { delete window.__TAURI__; });
it.each(["course_openmaic_outline_generate","course_openmaic_interactive_outline_generate","course_openmaic_scene_generate"] as const)(
  "distinguishes admission and post-model review changes on %s",async operation=>{
    const invoke=vi.fn()
      .mockResolvedValueOnce({status:409,body:{code:"MATERIAL_REVIEW_REQUIRED",worker_invoked:false}})
      .mockResolvedValueOnce({status:422,body:{code:"AAK-VAL-001",stage:"local_model",retryable:false,
        worker_outcome:{status:"MATERIAL_REVIEW_CHANGED"}}});
    window.__TAURI__={core:{invoke}};
    await expect(coreCommand(operation,{})).rejects.toMatchObject({status:409,openMaicReason:"MATERIAL_REVIEW_REQUIRED"});
    await expect(coreCommand(operation,{})).rejects.toMatchObject({status:422,openMaicReason:"MATERIAL_REVIEW_CHANGED"});
    expect(invoke).toHaveBeenCalledTimes(2);
  },
);
it.each([false, true])("reads currentness on projected knowledge nodes (provenance %s)", async (provenance) => {
  const document = {kind:"document", document_id:"doc_center", version:2, block_id:null};
  const target = {kind:"knowledge", knowledge_id:"knowledge_1"};
  const center = {document_id:"doc_center", version:2, content_sha256:"a".repeat(64)};
  const knowledgeNode = {key:"knowledge", reference:target, status:"resolved", currentness:"current", object:{...target}};
  const body = {
    schema:"archeaxis.relation-projection/v1", snapshot_sha256:"b".repeat(64), center,
    derived_only:true, scope:"current_source_versions_to_pinned_center",
    nodes:[{key:"doc",reference:document,status:"resolved",object:center},knowledgeNode],
    edges:[{id:"edge",from:"doc",to:"knowledge",direction:"outgoing",origin:"document_relation",
      relation:{id:"fixed_relation",kind:"supports",label:"来源支持固定知识",target},source_snapshot:center,
      ...(provenance ? {provenance:{kind:"ai_inferred"}} : {})}],
    scan:{scanned:1,next_cursor:null,complete:true}, unsupported_sources:[], projection_truncated:false, omitted_edges:0,
  };
  const invoke=vi.fn().mockResolvedValue({status:200,body});
  window.__TAURI__={core:{invoke}};
  const input={document_id:"doc_center",version:2,...(provenance?{provenance:true}:{})};
  await expect(coreCommand("document_graph",input)).resolves.toEqual(body);
  invoke.mockResolvedValueOnce({status:200,body:{...body,nodes:[body.nodes[0],{...knowledgeNode,currentness:"invented"}]}});
  await expect(coreCommand("document_graph",input)).rejects.toMatchObject({status:502,code:"incompatible"});
});
it("SIMULATED saved knowledge ledger forwards a cursor and checks readback and fallback", async () => {
  const item = {knowledge_id:"knowledge_1", status:"accepted", active:true, currentness:"current",
    created_at:"2026-11-30 00:00:00", head:"工程记录"};
  const body = {schema:"archeaxis.knowledge-ledger/v1", items:[item], next_cursor:null, snapshot_count:51};
  const invoke = vi.fn().mockResolvedValue({status:200, body});
  window.__TAURI__ = {core:{invoke}};
  await expect(listKnowledgeLedger("previous_cursor")).resolves.toEqual(body);
  expect(invoke).toHaveBeenCalledWith("core_command", {request:{
    operation:"knowledge_ledger_list", payload:{cursor:"previous_cursor"},
  }});
  invoke.mockResolvedValueOnce({status:200, body:{...body, items:[{...item, active:undefined}]}});
  await expect(listKnowledgeLedger()).rejects.toMatchObject({status:502, code:"incompatible"});
  invoke.mockResolvedValueOnce({status:405, body:{}});
  await expect(listKnowledgeLedger()).rejects.toMatchObject({status:405, code:"incompatible"});
});
it.each([undefined,[],[{backup_id:"c".repeat(32),filename:`${"c".repeat(32)}.sqlite`,code:"AAK-BACKUP-INVALID",message:"SIMULATED preserved"}]])("SIMULATED optional unavailable backups decode without changing valid backups",async(unavailable)=>{
  const body={backups:[],...(unavailable===undefined?{}:{unavailable_backups:unavailable})};
  window.__TAURI__={core:{invoke:vi.fn().mockResolvedValue({status:200,body})}};
  await expect(coreCommand("workspace_backups")).resolves.toEqual(body);
});
it.each([null,[{backup_id:"bad",filename:"bad.sqlite",code:"AAK-BACKUP-INVALID",message:"preserved"}],[{backup_id:"c".repeat(32),filename:"bad.sqlite",code:"INVENTED",message:"preserved"}]])("SIMULATED unavailable backup metadata cannot bypass the generated decoder",async(unavailable_backups)=>{
  window.__TAURI__={core:{invoke:vi.fn().mockResolvedValue({status:200,body:{backups:[],unavailable_backups}})}};
  await expect(coreCommand("workspace_backups")).rejects.toMatchObject({status:502,code:"incompatible"});
});
describe("finite Core bridge", () => {
  it("retains unknown model/cost and rejects invented connected status",async()=>{
    const body={schema:"archeaxis.machine-configuration/v1",worker_registered:true,selection_source:"EXPLICIT_LAUNCH",availability:"CONFIGURED_UNVERIFIED",model_identity:null,destination:"LOCAL_LOOPBACK_ONLY",material_scope:"AUTHORIZED_KNOWLEDGE_AND_EXPLICIT_QUESTION",inference_status:"NOT_EXECUTED",loaded_status:"UNKNOWN",usage:null,cost:null,network_performed:false,evidence_scope:"LAUNCH_POLICY_ONLY"};
    const invoke=vi.fn().mockResolvedValue({status:200,body});window.__TAURI__={core:{invoke}};
    expect(await coreCommand("machine_configuration")).toEqual(body);
    expect(invoke).toHaveBeenCalledWith("core_command",{request:{operation:"machine_configuration",payload:{}}});
    invoke.mockResolvedValue({status:200,body:{...body,availability:"CONNECTED",cost:0}});
    await expect(coreCommand("machine_configuration")).rejects.toThrow();
  });
  it.each(["3.51.3","3.50.7","3.44.6","3.52.0"])("accepts a fixed SQLite version %s",async(sqlite_version)=>{
    window.__TAURI__={core:{invoke:vi.fn().mockResolvedValue({status:200,body:{runtime:"archeaxis-api",contract:"0.1.0-outline",schema_version:7,sqlite_version}})}};
    await expect(verifyCanonicalCore()).resolves.toBeUndefined();
  });
  it.each(["3.46.0","3.51.2",undefined])("rejects an old or missing SQLite version %s",async(sqlite_version)=>{
    window.__TAURI__={core:{invoke:vi.fn().mockResolvedValue({status:200,body:{runtime:"archeaxis-api",contract:"0.1.0-outline",schema_version:7,sqlite_version}})}};
    await expect(verifyCanonicalCore()).rejects.toMatchObject({message:"本地核心需更新。"});
  });
  it("forwards only a business operation and payload, never an HTTP URL or token", async () => {
    const invoke = vi.fn().mockResolvedValue({ status: 200, body: { runtime: "archeaxis-api", contract: "0.1.0-outline", schema_version: 7, sqlite_version: "3.51.3" } });
    window.__TAURI__ = { core: { invoke } };
    await verifyCanonicalCore();
    expect(invoke).toHaveBeenCalledWith("core_command", { request: { operation: "system_version", payload: {} } });
  });
  it("distinguishes a missing object, a refused argument, a core fault and an identity refusal", async () => {
    const cases: Array<[number, RegExp]> = [
      [404, /暂时找不到这项内容，请刷新列表后重试/],
      [400, /这项操作未获允许，请检查填写的内容后重试/],
      [503, /这项操作暂时未能完成，请查看问题记录后重试/],
      [403, /你暂时不能进行这项操作，请检查是否已获得授权/],
    ];
    for (const [status, pattern] of cases) {
      window.__TAURI__ = { core: { invoke: vi.fn().mockResolvedValue({ status, body: {} }) } };
      await expect(coreCommand("sources_list")).rejects.toMatchObject({status, message:expect.stringMatching(pattern), code:status === 403 ? "unauthorized" : "unavailable"});
    }
  });
  it("reports version conflict and rejects malformed status instead of returning success", async () => {
    const invoke = vi.fn().mockResolvedValue({ status: 409, body: {} });
    window.__TAURI__ = { core: { invoke } };
    await expect(coreCommand("document_draft", {})).rejects.toMatchObject({ status: 409 });
    invoke.mockResolvedValue({ status: "200", body: {} });
    await expect(coreCommand("sources_list")).rejects.toMatchObject({ status: 502 });
  });
  it("validates successful DTO bodies and withholds raw native exception text", async () => {
    const invoke = vi.fn().mockResolvedValue({status:200,body:{sources:[{source_id:"partial"}]}});
    window.__TAURI__={core:{invoke}};
    await expect(coreCommand("sources_list")).rejects.toMatchObject({status:502,code:"incompatible"});
    invoke.mockRejectedValue("CORE_RESPONSE_INVALID private transport details");
    await expect(coreCommand("sources_list")).rejects.toMatchObject({status:502,message:"本地核心暂时无法响应，请保留草稿后重试。"});
  });
  it("accepts only a structurally complete machine retest receipt", async () => {
    const receipt={schema:"archeaxis.machine-retest/v1",retest_task_id:"retest_1",answer_id:"retest_1",retest_of:"evaluation_1",knowledge_id:"knowledge_1",question:"fixture question",answer:{answer:"fixture answer"},authority:"candidate",prior:{},request:{},note:"human comparison required"};
    const invoke=vi.fn().mockResolvedValue({status:200,body:receipt});
    window.__TAURI__={core:{invoke}};
    await expect(coreCommand("machine_retest",{body:{retest_of:"evaluation_1",knowledge_id:"knowledge_1",question:"fixture question"}})).resolves.toEqual(receipt);
    invoke.mockResolvedValue({status:200,body:{...receipt,authority:"accepted"}});
    await expect(coreCommand("machine_retest",{body:{}})).rejects.toMatchObject({status:502,code:"incompatible"});
  });
});

it.each(["machine_answer", "machine_retest"] as const)("SIMULATED %s retains safe machine failure without raw diagnostics",async(operation)=>{
  window.__TAURI__={core:{invoke:vi.fn().mockResolvedValue({status:503,body:{schema:"archeaxis.machine-call-failure/v1",operation:operation==="machine_answer"?"answer":"retest",reason_code:"NO_FINAL_ANSWER",execution_state:"UNVERIFIED",answer_published:false,message:"SYNTHETIC_PRIVATE",stderr:"SYNTHETIC_PRIVATE"}})}};
  const error=await coreCommand(operation,{}).catch(error=>error);
  if (!(error instanceof ApiError)) throw new Error("Expected finite Core failure");
  expect(error.machineFailure).toEqual({reason_code:"NO_FINAL_ANSWER",execution_state:"UNVERIFIED",answer_published:false});
  expect(error.message).toContain("模型未返回最终答案");
  expect(JSON.stringify(error)).not.toContain("SYNTHETIC_PRIVATE");
});
it.each(["SYNTHETIC_PRIVATE","__proto__"])("SIMULATED unknown machine reason %s stays generic",async(reason_code)=>{
  window.__TAURI__={core:{invoke:vi.fn().mockResolvedValue({status:503,body:{schema:"archeaxis.machine-call-failure/v1",operation:"retest",reason_code,execution_state:"UNVERIFIED",answer_published:false}})}};
  const error=await coreCommand("machine_retest",{}).catch(error=>error);
  if (!(error instanceof ApiError)) throw new Error("Expected finite Core failure");
  expect(error.machineFailure).toBeUndefined();
  expect(error.message).not.toContain(reason_code);
});

it.each([
  ["course_openmaic_outline_generate", 504, "AAK-WORKER-001", "NO_FINAL_ANSWER", "local_model", false, true],
  ["course_openmaic_scene_generate", 504, "AAK-WORKER-001", "MODEL_TIMEOUT", "local_model", false, true],
  ["course_openmaic_interactive_outline_generate", 422, "AAK-VAL-001", "MODEL_REJECTED", "local_model", false, true],
  ["course_openmaic_outline_generate", 504, "OTHER", "NO_FINAL_ANSWER", "local_model", false, false],
  ["course_openmaic_outline_generate", 504, "AAK-WORKER-001", "MODEL_REJECTED", "local_model", false, false],
  ["course_openmaic_outline_generate", 504, "AAK-WORKER-001", "PRIVATE", "local_model", false, false],
  ["course_openmaic_outline_generate", 504, "AAK-WORKER-001", "NO_FINAL_ANSWER", "parse", false, false],
  ["course_openmaic_outline_generate", 504, "AAK-WORKER-001", "NO_FINAL_ANSWER", "local_model", true, false],
  ["documents_list", 504, "AAK-WORKER-001", "NO_FINAL_ANSWER", "local_model", false, false],
] as const)("SIMULATED %s only reports an explicit local model failure (%i %s %s %s %s)", async (operation, status, code, failure, stage, retryable, valid) => {
  const invoke = vi.fn().mockResolvedValue({ status, body: { code, stage, retryable, message: "PRIVATE", worker_outcome: { status: failure, reason: "PRIVATE" } } });
  window.__TAURI__ = { core: { invoke } };
  const error = await coreCommand(operation, {}).catch(e => e);
  expect(error).toBeInstanceOf(ApiError);
  if (!(error instanceof ApiError)) throw new Error("Expected a finite local generation failure");
  expect(error.openMaicReason).toBe(valid ? failure : undefined);
  expect(error.message + JSON.stringify(error)).not.toContain("PRIVATE");
  expect(invoke).toHaveBeenCalledTimes(1);
});

it.each([
  [504, "AAK-WORKER-001", "NO_FINAL_ANSWER", "REASONING_ONLY", "local_model", true],
  [422, "AAK-VAL-001", "INVALID_MODEL_OUTPUT", "MODEL_NONSTOP", "local_model", true],
  [422, "AAK-VAL-001", "INVALID_MODEL_OUTPUT", "PRIVATE", "local_model", false],
  [504, "AAK-WORKER-001", "NO_FINAL_ANSWER", "REASONING_ONLY", "replay", false],
] as const)("SIMULATED course error %i %s %s %s %s only carries safe measurements", async (status, code, failure, reason, stage, valid) => {
  const outcome = {status:failure, reason, finish_reason:"length", max_tokens:2048, timeout_s:110,
    usage:{input_tokens:-1, output_tokens:2048, total_tokens:2**53, raw:"PRIVATE"},
    requested_model:"PRIVATE", observed_model:"PRIVATE", reasoning_content:"PRIVATE", user:"PRIVATE", api_key:"PRIVATE"};
  const invoke = vi.fn().mockResolvedValue({status, body:{code, stage, retryable:false, worker_outcome:outcome}});
  window.__TAURI__ = {core:{invoke}};
  const error = await coreCommand("course_openmaic_scene_generate", {}).catch(e => e);
  if (!(error instanceof ApiError)) throw new Error("Expected a finite local generation failure");
  expect(error.openMaicMeasurements).toEqual(valid
    ? {finish_reason:"length", max_tokens:2048, timeout_s:110, usage:{output_tokens:2048}} : undefined);
  expect(JSON.stringify(error)).not.toContain("PRIVATE");
  expect(invoke).toHaveBeenCalledOnce();
});

it("SIMULATED malformed course metrics are absent even for a recognized 504", async () => {
  const worker_outcome = {status:"NO_FINAL_ANSWER", finish_reason:"PRIVATE", max_tokens:-1, timeout_s:"PRIVATE",
    usage:{input_tokens:true, output_tokens:"PRIVATE", total_tokens:2**53}, content:"PRIVATE"};
  window.__TAURI__ = {core:{invoke:vi.fn().mockResolvedValue({status:504,
    body:{code:"AAK-WORKER-001", stage:"local_model", retryable:false, worker_outcome}})}};
  const error = await coreCommand("course_openmaic_scene_generate", {}).catch(e => e);
  if (!(error instanceof ApiError)) throw new Error("Expected a finite local generation failure");
  expect(error.openMaicReason).toBe("NO_FINAL_ANSWER");
  expect(error.openMaicMeasurements).toBeUndefined();
  expect(JSON.stringify(error)).not.toContain("PRIVATE");
});

it.each(["machine_answer","machine_retest"] as const)("SIMULATED %s keeps a typed timeout and finite phase without claiming success",async operation=>{
 const diagnostics={request_stage:"model_request",discovery_elapsed_s:0.25,elapsed_s:5,error_type:"TimeoutError"};
 window.__TAURI__={core:{invoke:vi.fn().mockResolvedValue({status:503,body:{schema:"archeaxis.machine-call-failure/v1",operation:operation==="machine_answer"?"answer":"retest",reason_code:"MODEL_CALL_TIMEOUT",execution_state:"UNVERIFIED",answer_published:false,diagnostics:{...diagnostics,raw:"PRIVATE"}}})}};
 const error=await coreCommand(operation,{}).catch(error=>error);expect(error).toBeInstanceOf(ApiError);
 if(!(error instanceof ApiError))throw Error("Expected finite timeout");
 expect(error.machineFailure).toEqual({reason_code:"MODEL_CALL_TIMEOUT",execution_state:"UNVERIFIED",answer_published:false,diagnostics});expect(error.message).toContain("模型服务调用超时");expect(JSON.stringify(error)).not.toContain("PRIVATE");
});

it.each(["machine_answer","machine_retest"] as const)("SIMULATED %s preserves measured failure fields and strips raw provider data",async(operation)=>{
  const diagnostics={requested_model:"synthetic-model",observed_model:null,finish_reason:"length",answer_source:"reasoning_content",elapsed_s:2.5,max_tokens:2048,usage:{input_tokens:12,output_tokens:2048}};
  window.__TAURI__={core:{invoke:vi.fn().mockResolvedValue({status:503,body:{schema:"archeaxis.machine-call-failure/v1",operation:operation==="machine_answer"?"answer":"retest",reason_code:"NO_FINAL_ANSWER",execution_state:"UNVERIFIED",answer_published:false,diagnostics:{...diagnostics,stderr:"SYNTHETIC_PRIVATE",usage:{...diagnostics.usage,raw:"SYNTHETIC_PRIVATE"}}}})}};
  const error=await coreCommand(operation,{}).catch(error=>error);
  expect(error).toBeInstanceOf(ApiError);
  if (!(error instanceof ApiError)) throw new Error("Expected finite Core failure");
  expect(error.machineFailure?.diagnostics).toEqual(diagnostics);
  expect(JSON.stringify(error)).not.toContain("SYNTHETIC_PRIVATE");
});


it("SIMULATED learning titles remain optional for an older Core and accept 80 Unicode scalars",async()=>{
  const legacy={items:[{item_key:"original-long-item-key",next_review:null}],count:1};
  const invoke=vi.fn().mockResolvedValue({status:200,body:legacy});window.__TAURI__={core:{invoke}};
  await expect(coreCommand("learning_items")).resolves.toEqual(legacy);
  const current={items:[{...legacy.items[0],display_title:"🛰".repeat(80)}],count:1};
  invoke.mockResolvedValue({status:200,body:current});
  await expect(coreCommand("learning_items")).resolves.toEqual(current);
});
it.each([null,"","🛰".repeat(81),42])("SIMULATED rejects a supplied malformed learning title %s",async(display_title)=>{
  const body={items:[{item_key:"original-long-item-key",next_review:null,display_title}],count:1};
  window.__TAURI__={core:{invoke:vi.fn().mockResolvedValue({status:200,body})}};
  await expect(coreCommand("learning_items")).rejects.toMatchObject({status:502,code:"incompatible"});
});

it("accepts a real-shaped embedded relation receipt through the finite runtime validator", async () => {
 const body={schema:"archeaxis.ingest-relations/v1",workspace_id:"workspace",restore_epoch:"initial",batch_id:"batch",ordinal:0,input_kind:"immutable_original_markdown",source_id:"source",source_revision:"a".repeat(64),relative_path:"note.md",
  document:{document_id:"doc",source_id:"source",source_revision:"a".repeat(64),title:"Note",version:2,editor_json:{type:"doc",content:[]},text_projection:"",content_sha256:"b".repeat(64),blocks:[]},
  added_relations:0,updated_relations:1,loss:["original_source_links_not_current_document_body"],links:[{ordinal:0,target:"peer",label:null,syntax:"wiki",embed:true,fragment:null,fragment_is_block:false,status:"resolved_reference",reason:"embed_presentation_requested",relation_id:"ingest_fixed",target_ordinal:1}]};
 const invoke=vi.fn().mockResolvedValue({status:200,body}); window.__TAURI__={core:{invoke}};
 await expect(coreCommand("ingest_member_relations_apply",{batch_id:"batch",ordinal:0})).resolves.toEqual(body);
 invoke.mockResolvedValue({status:200,body:{...body,updated_relations:-1}});
 await expect(coreCommand("ingest_member_relations_apply",{})).rejects.toMatchObject({status:502,code:"incompatible"});
 invoke.mockResolvedValue({status:200,body:{...body,links:[{...body.links[0],reason:"invented_render_success"}]}});
 await expect(coreCommand("ingest_member_relations_apply",{})).rejects.toMatchObject({status:502,code:"incompatible"});
});


function semanticFixture(status: "AVAILABLE"|"PARTIAL"|"UNAVAILABLE"|"EMPTY") {
  const candidate={knowledge_id:"k_synthetic",knowledge_version:"k_synthetic",body:"SYNTHETIC accepted knowledge",status:"accepted",receipt_hash:"synthetic",anchor_id:null,source_id:null,source_revision:null,current_source_revision:null};
  const rank={knowledge_id:candidate.knowledge_id,knowledge_version:candidate.knowledge_version,score:0.5,anchor_id:null,source_id:null,source_revision:null};
  const empty=status==="EMPTY", available=status==="AVAILABLE", ranked=status==="PARTIAL"||available;
  return {schema:"archeaxis.semantic-search/v1",q:"synthetic query",status,complete:available,candidate_count:empty?0:1,candidates:empty?[]:[candidate],embedding:{complete:ranked,rank:ranked?[rank]:[]},reranker:{complete:available,rank:available?[{...rank,yes_logprob:-1,no_logprob:-1,reasoning_tokens:0}]:[]},index_persisted:false,...(empty?{}:{batches:[{candidate_ids:[candidate.knowledge_id],worker_outcome:{document:{status}}}],ranking_basis:"SYNTHETIC query-time worker receipt"})};
}

it.each(["AVAILABLE","PARTIAL","UNAVAILABLE","EMPTY"] as const)("SIMULATED semantic %s retains its exact qualification",async status=>{
  const body=semanticFixture(status);const invoke=vi.fn().mockResolvedValue({status:200,body});window.__TAURI__={core:{invoke}};
  await expect(coreCommand("semantic_search",{body:{q:body.q}})).resolves.toEqual(body);
  expect(invoke).toHaveBeenCalledWith("core_command",{request:{operation:"semantic_search",payload:{body:{q:body.q}}}});
});
it.each([{}, {body:{q:" "}}, {body:{q:"x".repeat(2049)}}, {body:{q:"q",model:"override"}}, {body:{q:"q",candidates:[]}}, {body:{q:"q"},endpoint:"https://example.invalid"}])("SIMULATED semantic invalid input never invokes native transport",async payload=>{
  const invoke=vi.fn();window.__TAURI__={core:{invoke}};
  await expect(coreCommand("semantic_search",payload)).rejects.toMatchObject({status:422});
  expect(invoke).not.toHaveBeenCalled();
});
it.each(["query","count","foreign","version","duplicate","score","nonfinite","complete","batch","index","missing"])("SIMULATED semantic rejects %s readback",async mutation=>{
  const body:any=semanticFixture("PARTIAL");
  if(mutation==="query")body.q="different";
  if(mutation==="count")body.candidate_count=2;
  if(mutation==="foreign")body.embedding.rank[0].knowledge_id="foreign";
  if(mutation==="version")body.embedding.rank[0].knowledge_version="other";
  if(mutation==="duplicate")body.embedding.rank.push({...body.embedding.rank[0]});
  if(mutation==="score")body.embedding.rank[0].score=2;
  if(mutation==="nonfinite")body.embedding.rank[0].score=Infinity;
  if(mutation==="complete")body.complete=true;
  if(mutation==="batch")body.batches[0].candidate_ids=["foreign"];
  if(mutation==="index")body.index_persisted=true;
  if(mutation==="missing")delete body.candidates[0].knowledge_version;
  window.__TAURI__={core:{invoke:vi.fn().mockResolvedValue({status:200,body})}};
  await expect(coreCommand("semantic_search",{body:{q:"synthetic query"}})).rejects.toMatchObject({status:502,code:"incompatible"});
});
it.each([401,403,409,422,500,502,503,504])("SIMULATED semantic HTTP %s is not a ranking or raw diagnostic",async status=>{
  const invoke=vi.fn().mockResolvedValue({status,body:{code:"AAK-WORKER-001",message:"SYNTHETIC_PRIVATE",retryable:status===503}});window.__TAURI__={core:{invoke}};
  const error=await coreCommand("semantic_search",{body:{q:"synthetic query"}}).catch(error=>error);
  if (!(error instanceof ApiError)) throw new Error("Expected semantic HTTP failure");
  expect(error).toMatchObject({status});expect(error.message).not.toContain("SYNTHETIC_PRIVATE");expect(invoke).toHaveBeenCalledTimes(1);
});

it("treats only a confirmed absent initial reading position as empty, leaving ordinary failures logged", async () => {
  const api = await import("../api/core");
  const diagnostics = await import("../presentation/diagnostics");
  const log = vi.spyOn(diagnostics, "recordDiagnosticFailure");
  const id = "doc_req_" + "b".repeat(64);
  const missing = { status: 404, body: { code: "AAK-DOC-002" } };
  const invoke = vi.fn().mockResolvedValue(missing);
  window.__TAURI__ = { core: { invoke } };
  try {
    await expect(api.readInitialScenePosition(id)).resolves.toBeNull();
    expect(invoke).toHaveBeenCalledWith("core_command", { request: { operation: "document_get", payload: { document_id: id } } });
    expect(log).not.toHaveBeenCalled();
    await expect(coreCommand("document_get", { document_id: id })).rejects.toMatchObject({ status: 404 });
    for (const response of [{status: 404, body: {}}, {status: 403, body: missing.body}, {status: 500, body: missing.body}]) {
      invoke.mockResolvedValueOnce(response);
      await expect(api.readInitialScenePosition(id)).rejects.toMatchObject({ status: response.status });
    }
    expect(log).toHaveBeenCalledTimes(4);
    expect(invoke).toHaveBeenCalledTimes(5);
  } finally { log.mockRestore(); }
});

it.each(["exact", "other stage", "other status", "retryable"])("identifies only rejected slide replies (%s)", async scenario => {
  const invoke = vi.fn().mockResolvedValue({status:422,body:{
    code:"AAK-VAL-001", stage:scenario==="other stage"?"replay":"slide_reply", retryable:scenario==="retryable",
    worker_outcome:{status:scenario==="other status"?"OTHER":"QUARANTINED", reason:"PRIVATE"}
  }});
  window.__TAURI__={core:{invoke}};
  const error=await coreCommand("course_openmaic_scene_generate",{}).catch(e=>e);
  if(!(error instanceof ApiError)) throw new Error("Expected a slide refusal");
  expect(error.openMaicReason).toBe(scenario==="exact"?"INVALID_SLIDE":undefined);
  expect(error.message + JSON.stringify(error)).not.toContain("PRIVATE");
  expect(invoke).toHaveBeenCalledTimes(1);
});

it.each(["exact", "different operation", "wrong stage", "wrong outcome", "different cause", "retryable", "empty"] as const)(
  "maps a rejected outline shape only on an exact replay refusal (%s)", async scenario => {
    const body = {
      code: "AAK-VAL-001", stage: scenario === "wrong stage" ? "local_model" : "replay",
      retryable: scenario === "retryable", message: "PRIVATE",
      worker_outcome: {
        status: scenario === "wrong outcome" ? "OTHER" : "UPSTREAM_RESULT_NOT_ADMITTED",
        differences: scenario === "empty" ? [] : [{ kind: scenario === "different cause" ? "OTHER" : "OUTLINE_COUNT_OR_SHAPE_UNSUPPORTED" }],
      },
    };
    const invoke = vi.fn().mockResolvedValue({ status: 422, body });
    window.__TAURI__ = { core: { invoke } };
    const op = scenario === "different operation" ? "course_openmaic_scene_generate" : "course_openmaic_outline_generate";
    const error = await coreCommand(op, {}).catch(e => e);
    expect(error).toBeInstanceOf(ApiError);
    if (!(error instanceof ApiError)) throw new Error("Expected an outline refusal");
    expect(error.openMaicReason).toBe(scenario === "exact" ? "INVALID_OUTLINE" : undefined);
    expect(error.message + JSON.stringify(error)).not.toContain("PRIVATE");
    expect(invoke).toHaveBeenCalledTimes(1);
  },
);

it("semantic configuration must be returned intact and unavailable legs cannot supply ranks",async()=>{
 const pin={workspace_id:"a".repeat(32),restore_epoch:"initial",revision:1,lane:"fast"};
 const bindings={embedding:{profile_id:"vector",model:"custom-vector"},rerank:null};
 const body={...semanticFixture("PARTIAL"),model_selection:pin,model_bindings:bindings};
 const invoke=vi.fn().mockResolvedValue({status:200,body});window.__TAURI__={core:{invoke}};
 await expect(coreCommand("semantic_search",{body:{q:body.q,model_selection:pin}})).resolves.toEqual(body);
 invoke.mockResolvedValue({status:200,body:{...body,model_selection:{...pin,revision:2}}});
 await expect(coreCommand("semantic_search",{body:{q:body.q,model_selection:pin}})).rejects.toMatchObject({status:502});
 invoke.mockResolvedValue({status:200,body:{...body,model_bindings:{embedding:null,rerank:{profile_id:"rank",model:"rank"}}}});
 await expect(coreCommand("semantic_search",{body:{q:body.q,model_selection:pin}})).rejects.toMatchObject({status:502});
 await expect(coreCommand("semantic_search",{body:{q:body.q,model_selection:pin,reranker:"local-classifier"}})).rejects.toMatchObject({status:422});
});

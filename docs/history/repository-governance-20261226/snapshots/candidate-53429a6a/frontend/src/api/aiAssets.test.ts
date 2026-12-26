import { createHash, webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { prepareAssetPacket } from "./aiAssets";
import type { AssetPacketRequest, AssetReferenceState } from "./generated/ai-asset-contract";

vi.mock("../presentation/diagnostics", () => ({ beginDiagnosticObservation:vi.fn(), recordDiagnosticFailure:vi.fn() }));
const invoke=vi.fn();
beforeEach(()=>{
  vi.stubGlobal("crypto",webcrypto);
  vi.stubGlobal("__TAURI__",{core:{invoke}});
  invoke.mockReset();
});
afterEach(()=>vi.unstubAllGlobals());

const request: AssetPacketRequest={
  request_id:"packet_demo", consumer:"manual-context-packet", operation:"read_packet", purpose:"手工参考",
  grant:{document_id:"grant_1",version:3,content_sha256:"b".repeat(64)},
  asset:{document_id:"asset_1",version:2,content_sha256:"a".repeat(64)},
};
function response(mode:"current"|"legacy"|"unavailable"="current") {
  // Shape of ai_asset::packet_items, including currentness of both scope and provenance.
  const source={kind:"source",source_id:"s1",sha256:"e".repeat(64)} as const;
  const knowledge={kind:"knowledge",knowledge_id:"k1"} as const;
  const states:AssetReferenceState[]=[
    {reference:{...source},readable:true,currentness:"not_applicable"},
    mode==="unavailable" ? {reference:{...knowledge},readable:false,status:"missing",currentness:"unavailable"}
      : {reference:{...knowledge},readable:true,status:"deprecated",currentness:"superseded",
         active:false,superseded_by:"k2",successor_count:1,valid_to:null},
  ];
  const item={
    snapshot:{...request.asset}, kind:"memory", content:{body:"仅供本机核对"}, purpose:"保存经验",
    scope:[source], provenance:[knowledge],
    ...(mode==="legacy"?{}:{reference_states:states}),
    engine_execution:"NOT_EXECUTED",grants_professional_truth:false,
    grants_human_mastery:false,grants_machine_qualification:false,
  };
  const {request_id,...binding}=structuredClone(request);
  const packet={schema:"archeaxis.ai-context-packet/v1",...binding,items:[item],reference_only_sources:true,
    private_session_access:false,tool_execution:"NOT_EXECUTED",machine_qualification:false,human_mastery:false,professional_truth:false};
  const bytes=JSON.stringify(packet,(_k,v)=>v && typeof v==="object" && !Array.isArray(v)
    ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
  const packet_sha256=createHash("sha256").update(bytes).digest("hex");
  return {packet,packet_sha256,duplicate:false,
    audit_task_id:"context_packet_ad38c6551b8591ca536cefc4ace16ba39b767c7ad1564af9a7a60ccc6365559b",
    receipt:{schema:"archeaxis.ai-context-packet-receipt/v1",request_id,...structuredClone(binding),
      request_sha256:"f6573dce150ced7506f48e074fb141efb415688ad84605157e077ed0570ada00",
      packet_sha256,delivery_status:"PREPARED_NOT_SENT_TO_PEER",model_execution:"NOT_EXECUTED",
      tool_execution:"NOT_EXECUTED",grants_machine_qualification:false,grants_human_mastery:false}};
}

it("passes a Core manual packet with superseded provenance through the actual command adapter",async()=>{
  const body=response();
  invoke.mockResolvedValue({status:200,body});
  const input=structuredClone(request);
  const pending=prepareAssetPacket(input);
  input.grant.version++;
  expect(await pending).toEqual(body);
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(invoke).toHaveBeenCalledWith("core_command",{request:{operation:"ai_asset_packet",payload:{body:request}}});
});
it.each(["legacy","unavailable"] as const)("retains %s reference evidence on exact manual replay",async mode=>{
  const body={...response(mode),duplicate:true};
  invoke.mockResolvedValue({status:200,body});
  expect(await prepareAssetPacket(request)).toEqual(body);
  expect(invoke).toHaveBeenCalledTimes(1);
});
it.each(["pin","purpose","receipt","request hash","audit id","reference","missing state","unknown flag","active","execution","content","both digests"])(
  "refuses a mismatched %s without issuing a second request",async field=>{
    const body=response(), item=body.packet.items[0];
    if(field==="pin")body.packet.grant.version++;
    if(field==="purpose")body.receipt.purpose="别的用途";
    if(field==="receipt")body.receipt.packet_sha256="0".repeat(64);
    if(field==="content")item.content.body="改过的内容";
    if(field==="both digests")body.packet_sha256=body.receipt.packet_sha256="0".repeat(64);
    if(field==="request hash")body.receipt.request_sha256="0".repeat(64);
    if(field==="audit id")body.audit_task_id="context_packet_"+"0".repeat(64);
    if(field==="reference")item.reference_states!.reverse();
    if(field==="missing state")item.reference_states!.pop();
    if(field==="unknown flag")Object.assign(item.reference_states![0],{grants_human_mastery:true});
    if(field==="active")Object.assign(item.reference_states![1],{active:true});
    if(field==="execution")body.receipt.model_execution="EXECUTED";
    invoke.mockResolvedValue({status:200,body});
    await expect(prepareAssetPacket(request)).rejects.toThrow();
    expect(invoke).toHaveBeenCalledTimes(1);
  });
it("does not reuse the previously prepared packet after Core refuses the same request",async()=>{
  const body=response();
  invoke.mockResolvedValueOnce({status:200,body}).mockResolvedValueOnce({status:403,body:null});
  expect(await prepareAssetPacket(request)).toEqual(body);
  await expect(prepareAssetPacket(request)).rejects.toMatchObject({status:403});
  expect(invoke).toHaveBeenCalledTimes(2);
});
it.each([{operation:"retest"},{consumer:"local-machine"},{request_id:""},{grant:{...request.grant,version:0}}] as const)(
  "rejects invalid manual packet input before dispatch: %j",async change=>{
    await expect(prepareAssetPacket({...request,...change})).rejects.toThrow();
    expect(invoke).not.toHaveBeenCalled();
  });

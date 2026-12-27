import { beforeEach,afterEach,it,expect,vi } from "vitest";
import { webcrypto } from "node:crypto";
import { act,fireEvent,render,screen,waitFor,within } from "@testing-library/react";
import { AiAssetPacketPanel } from "../components/AiAssetPacketPanel";
import { DiagnosticConsole } from "../components/DiagnosticConsole";
import { resetDiagnostics } from "../presentation/diagnostics";
import { parseLocalExpiry } from "../presentation/localExpiry";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import type { DocumentDto } from "../api/generated/core-contract";
import type { AiAsset,AssetContextGrant,AssetPacketRequest,AssetPacketResponse } from "../api/generated/ai-asset-contract";
type J=Record<string,any>;
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const asset:AiAsset={schema:"archeaxis.ai-asset/v1",kind:"rule",content:"惰性规则，不执行",purpose:"工作参考",scope:[],provenance:[],expires_at:null,state:"adopted",members:[],conflicts:[],revises:null,review:null,source_payload:null};
const doc:DocumentDto={document_id:"asset",version:2,title:"资产",source_id:null,source_revision:null,content_sha256:"a".repeat(64),blocks:[],text_projection:"",editor_json:{type:"doc",attrs:{archeaxis_ai_asset:asset},content:[]}};
const parseAsset=(v:unknown)=>v as AiAsset,parseGrant=(v:unknown)=>v as AssetContextGrant;
function response(request:AssetPacketRequest):AssetPacketResponse{return {packet:{schema:"archeaxis.ai-context-packet/v1",asset:request.asset,grant:request.grant,purpose:request.purpose,consumer:request.consumer,operation:"read_packet",items:[{snapshot:request.asset,kind:"rule",content:asset.content,purpose:asset.purpose,scope:[],provenance:[],engine_execution:"NOT_EXECUTED",grants_professional_truth:false,grants_human_mastery:false,grants_machine_qualification:false}],reference_only_sources:true,private_session_access:false,tool_execution:"NOT_EXECUTED",machine_qualification:false,human_mastery:false,professional_truth:false},packet_sha256:"b".repeat(64),receipt:{schema:"archeaxis.ai-context-packet-receipt/v1",request_id:request.request_id,request_sha256:"c".repeat(64),packet_sha256:"b".repeat(64),asset:request.asset,grant:request.grant,purpose:request.purpose,consumer:request.consumer,operation:"read_packet",delivery_status:"PREPARED_NOT_SENT_TO_PEER",model_execution:"NOT_EXECUTED",tool_execution:"NOT_EXECUTED",grants_machine_qualification:false,grants_human_mastery:false},audit_task_id:"audit_task_real_fixture",duplicate:false};}
let docs:Map<string,DocumentDto>,writes:J[];
beforeEach(()=>{vi.stubGlobal("crypto",webcrypto);writes=[];docs=new Map();bridge.call.mockReset();bridge.call.mockImplementation(async(op,p:J)=>{if(op==="document_get")return structuredClone(docs.get(p.document_id));if(op==="document_create"){writes.push(structuredClone(p));const id=await documentRequestIdentity(p.body.create_request_id);if(!docs.has(id))docs.set(id,{...doc,document_id:id,title:p.body.title,version:1,editor_json:p.body.editor_json});return structuredClone(docs.get(id));}if(op==="document_draft"){writes.push(structuredClone(p));const old=docs.get(p.document_id)!;const next={...old,version:old.version+1,editor_json:p.body.editor_json};docs.set(p.document_id,next);return structuredClone(next);}throw new Error("unexpected "+op);});});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
async function authorize(){fireEvent.click(screen.getByRole("button",{name:"为当前已采用资产新建授权"}));fireEvent.change(screen.getByLabelText("使用用途"),{target:{value:"手工接续"}});fireEvent.change(screen.getByLabelText("使用授权依据"),{target:{value:"本人明确决定"}});fireEvent.click(screen.getByRole("button",{name:"明确授权手工包"}));await screen.findByText("已读回此固定版本的授权记录；使用前仍需核对。");await waitFor(()=>expect(screen.getByRole("button",{name:"准备手工上下文包"})).toBeEnabled());}
it("candidate asset cannot grant and candidate authorization saves without complete purpose",async()=>{render(<AiAssetPacketPanel asset={{...doc,editor_json:{type:"doc",attrs:{archeaxis_ai_asset:{...asset,state:"candidate"}}}}} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={vi.fn()}/>);expect(screen.queryByRole("button",{name:"为当前已采用资产新建授权"})).toBeNull();
 expect(screen.queryByRole("button",{name:"保存授权候选"})).toBeNull();
 await screen.findByText("此固定版本尚未采用，不能新建使用授权。");expect(writes).toEqual([]);});
it.each([
  ["candidate","此固定版本尚未采用，不能新建使用授权。"],
  ["withdrawn","此固定版本的资产已撤回，不能新建使用授权。"],
  ["expired","此固定资产已到期，不能新建使用授权。"],
  ["null","此固定资产的内容尚无法识别，不能新建使用授权。"],
  ["throw","此固定资产的内容尚无法识别，不能新建使用授权。"],
] as const)("reports only the known fixed asset restriction (%s), without offering new use", (mode,summary)=>{
 const actionHost=document.createElement("div");document.body.append(actionHost);
 const packet=vi.fn(),onUse=vi.fn();
 const fixed:DocumentDto={...doc,version:3,editor_json:{type:"doc",attrs:{archeaxis_ai_asset:{...asset,state:mode==="candidate"?"candidate":mode==="withdrawn"?"withdrawn":"adopted",expires_at:mode==="expired"?1:null}},content:[]}};
 const decode=(v:unknown)=>{if(mode==="throw")throw new Error("invalid fixture content");return mode==="null"?null:parseAsset(v);};
 try{
  const props={asset:fixed,parseAsset:decode,parseGrant,packetCommand:packet,onUse,actionHost};
  const view=render(<AiAssetPacketPanel {...props}/>);
  expect(within(actionHost).getByRole("status")).toHaveTextContent("当前版本："+summary);
  expect(screen.getAllByText("当前版本："+summary)).toHaveLength(1);
  expect(screen.queryByRole("button",{name:"为当前已采用资产新建授权"})).toBeNull();
  expect(screen.queryByRole("button",{name:"准备手工上下文包"})).toBeNull();
  expect(screen.queryByRole("button",{name:/使用实际资产授权进入/})).toBeNull();
  expect(screen.getByRole("button",{name:"选择已保存资产授权"})).toBeEnabled();
  view.rerender(<AiAssetPacketPanel {...props} selectionBusy/>);
  expect(within(actionHost).getByRole("status")).toHaveTextContent("正在读取另一固定版本，使用操作暂停。");
  expect(screen.getByRole("button",{name:"选择已保存资产授权"})).toBeDisabled();
  expect(writes).toEqual([]);expect(bridge.call).not.toHaveBeenCalled();expect(packet).not.toHaveBeenCalled();expect(onUse).not.toHaveBeenCalled();
 }finally{actionHost.remove();}
});
it("discards an unsubmitted new grant in the main column and returns focus without a write",()=>{
 const actionHost=document.createElement("div"),draftHost=document.createElement("div");
 document.body.append(actionHost,draftHost);
 const packet=vi.fn(),published=vi.fn();window.addEventListener("archeaxis-draft-dirty",published);
 try{
  render(<AiAssetPacketPanel asset={doc} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={packet} actionHost={actionHost} draftHost={draftHost}/>);
  const start=screen.getByRole("button",{name:"为当前已采用资产新建授权"});expect(actionHost).toContainElement(start);
  fireEvent.click(start);const purpose=screen.getByLabelText("使用用途");expect(draftHost).toContainElement(purpose);expect(purpose).toHaveFocus();
  const basis=screen.getByLabelText("使用授权依据"), save=screen.getByRole("button",{name:"保存授权候选"});
  expect(purpose.compareDocumentPosition(basis)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(basis.compareDocumentPosition(save)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByRole("button",{name:"选择已保存资产授权"})).toBeNull();
  fireEvent.change(purpose,{target:{value:"尚未提交"}});
  fireEvent.click(screen.getByRole("button",{name:"取消授权草稿"}));
  expect(screen.queryByLabelText("使用用途")).toBeNull();expect(draftHost).toBeEmptyDOMElement();expect(start).toHaveFocus();
  expect(published.mock.calls.at(-1)?.[0].detail.dirty).toBe(false);
  expect(writes).toEqual([]);expect(packet).not.toHaveBeenCalled();
  fireEvent.click(start);expect(screen.getByLabelText("使用用途")).toHaveValue("");
 }finally{window.removeEventListener("archeaxis-draft-dirty",published);actionHost.remove();draftHost.remove();}
});
it("keeps an uncertain new grant out of the discard path",async()=>{
 bridge.call.mockRejectedValueOnce(new Error("lost grant write acknowledgement"));
 render(<AiAssetPacketPanel asset={doc} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={vi.fn()}/>);
 fireEvent.click(screen.getByRole("button",{name:"为当前已采用资产新建授权"}));
 fireEvent.click(screen.getByRole("button",{name:"保存授权候选"}));
 await screen.findByText("授权保存待核对，未自动重试。");
 expect(screen.queryByRole("button",{name:"取消授权草稿"})).toBeNull();
 expect(screen.getByRole("button",{name:"核对原保存结果"})).toBeInTheDocument();
});
it("manual context packet is prepared only after explicit saved authorization and withdrawal retains receipt",async()=>{const packet=vi.fn(async (r:AssetPacketRequest)=>response(r));render(<AiAssetPacketPanel asset={doc} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={packet}/>);await authorize();expect(packet).not.toHaveBeenCalled();fireEvent.click(screen.getByRole("button",{name:"准备手工上下文包"}));await screen.findByText("已准备手工包，未发送或执行。");expect(packet.mock.calls[0][0].consumer).toBe("manual-context-packet");expect(packet.mock.calls[0][0].asset).toEqual({document_id:"asset",version:2,content_sha256:"a".repeat(64)});fireEvent.click(screen.getByRole("button",{name:"撤回使用授权"}));await waitFor(()=>expect(screen.getByRole("button",{name:"准备手工上下文包"})).toBeDisabled());expect(screen.getByText("已准备手工包，未发送或执行。")).toBeInTheDocument();});
it("lost packet acknowledgement freezes exact identity for explicit retry",async()=>{let first=true;const packet=vi.fn(async (r:AssetPacketRequest)=>{if(first){first=false;throw new Error("lost packet ack");}return {...response(r),duplicate:true};});render(<AiAssetPacketPanel asset={doc} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={packet}/>);await authorize();fireEvent.click(screen.getByRole("button",{name:"准备手工上下文包"}));await screen.findByRole("alert");expect(packet).toHaveBeenCalledTimes(1);fireEvent.click(screen.getByRole("button",{name:"重试原手工包请求"}));await screen.findByText("已取回原手工包，未发送或执行。");expect(packet.mock.calls[0][0]).toEqual(packet.mock.calls[1][0]);});
it.each(["grant","purpose","delivery_status"])("rejects %s mismatch instead of claiming prepared or delivered",async(field)=>{const packet=vi.fn(async (r:AssetPacketRequest)=>{const out=response(r);if(field==="grant")out.receipt.grant={...out.receipt.grant,version:99};else if(field==="purpose")out.packet.purpose="错用途";else (out.receipt as J).delivery_status="DELIVERED";return out;});render(<AiAssetPacketPanel asset={doc} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={packet}/>);await authorize();fireEvent.click(screen.getByRole("button",{name:"准备手工上下文包"}));await screen.findByRole("alert");expect(screen.queryByText("已准备手工包，未发送或执行。")).not.toBeInTheDocument();expect(screen.getByRole("button",{name:"重试原手工包请求"})).toBeInTheDocument();});

it("reads a packet in place and returns to the same saved grant with Escape",async()=>{
 const packet=vi.fn(async(r:AssetPacketRequest)=>response(r));
 render(<AiAssetPacketPanel asset={doc} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={packet}/>);
 await authorize();
 fireEvent.click(screen.getByRole("button",{name:"准备手工上下文包"}));
 const trigger=await screen.findByRole("button",{name:/查看已准备的手工包/});
 fireEvent.click(trigger);
 const summary=screen.getByRole("region",{name:"手工包内容"});
 expect(summary).toHaveFocus();expect(summary).toHaveTextContent("准备时的用途：手工接续");
 expect(summary).toHaveTextContent("此版本未返回引用状态");
 expect(screen.queryByRole("region",{name:"固定版授权"})).toBeNull();
 expect(screen.getByRole("button",{name:"准备手工上下文包"})).toBeDisabled();
 fireEvent.keyDown(summary,{key:"Escape"});
 expect(trigger).toHaveFocus();
 expect(screen.getByLabelText("使用用途")).toHaveValue("手工接续");
 expect(packet).toHaveBeenCalledTimes(1);
});
it("releases a refused request so a user can reselect a saved grant without replaying the packet",async()=>{
 const packet=vi.fn(async()=>{throw Object.assign(new Error("old grant"),{status:403});});
 render(<AiAssetPacketPanel asset={doc} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={packet}/>);
 await authorize();
 fireEvent.click(screen.getByRole("button",{name:"准备手工上下文包"}));
 await screen.findByText(/本次手工包请求被拒绝/);
 expect(screen.queryByText("重试原手工包请求")).toBeNull();
 expect(screen.getByRole("button",{name:"选择已保存资产授权"})).toBeEnabled();
 expect(screen.queryByText(/已准备手工包/)).toBeNull();
 expect(packet).toHaveBeenCalledTimes(1);
});

it("local authorization expiry requires apply and keeps candidate permission until explicit authorization",async()=>{
 const packet=vi.fn();render(<AiAssetPacketPanel asset={doc} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={packet}/>);fireEvent.click(screen.getByRole("button",{name:"为当前已采用资产新建授权"}));fireEvent.change(screen.getByLabelText("使用用途"),{target:{value:"限时参考"}});fireEvent.change(screen.getByLabelText("使用授权依据"),{target:{value:"本人决定"}});const local="2033-08-10T11:12:39";fireEvent.change(screen.getByLabelText("授权到期时间（本地时间）"),{target:{value:local}});expect(screen.getByRole("button",{name:"明确授权手工包"})).toBeDisabled();expect(writes).toEqual([]);fireEvent.click(screen.getByRole("button",{name:"为当前已采用资产新建授权"}));expect(parseLocalExpiry((screen.getByLabelText("授权到期时间（本地时间）") as HTMLInputElement).value)).toBe(parseLocalExpiry(local));fireEvent.click(screen.getByRole("button",{name:"取消授权到期时间修改"}));expect(screen.getByLabelText("授权到期时间（本地时间）")).toHaveValue("");
 fireEvent.change(screen.getByLabelText("授权到期时间（本地时间）"),{target:{value:local}});fireEvent.click(screen.getByRole("button",{name:"应用授权到期时间"}));fireEvent.click(screen.getByRole("button",{name:"保存授权候选"}));await screen.findByText("已读回授权候选，尚未生效。");expect(writes[0].body.editor_json.attrs.archeaxis_asset_context_grant.expires_at).toBe(parseLocalExpiry(local));expect(writes[0].body.editor_json.attrs.archeaxis_asset_context_grant.state).toBe("candidate");expect(screen.getByRole("button",{name:"准备手工上下文包"})).toBeDisabled();expect(packet).not.toHaveBeenCalled();
});

it.each([false,true])("keeps the full packet audit and duplicate=%s behind the diagnostic action",async(duplicate)=>{
 resetDiagnostics();const packet=vi.fn(async(r:AssetPacketRequest)=>({...response(r),duplicate}));render(<><AiAssetPacketPanel asset={doc} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={packet}/><DiagnosticConsole/></>);
 await authorize();fireEvent.click(screen.getByRole("button",{name:"准备手工上下文包"}));await screen.findByText(duplicate?"已取回原手工包，未发送或执行。":"已准备手工包，未发送或执行。");
 expect(screen.queryByText(/audit_task_real_fixture/)).not.toBeInTheDocument();fireEvent.click(screen.getByRole("button",{name:"查看诊断：完整手工上下文包与实际回执"}));
 expect(screen.getByRole("region",{name:"诊断控制台"})).toHaveTextContent('"audit_task_id": "audit_task_real_fixture"');expect(screen.getByRole("region",{name:"诊断控制台"})).toHaveTextContent('"duplicate": '+String(duplicate));
 expect(packet.mock.calls[0][0].asset).toEqual({document_id:"asset",version:2,content_sha256:"a".repeat(64)});
});

it("checks the same written withdrawal without replaying it after a failed read",async()=>{
  render(<AiAssetPacketPanel asset={doc} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={vi.fn()}/>);
  await authorize();
  const original=bridge.call.getMockImplementation()!;
  let failed=false;
  bridge.call.mockImplementation(async(op,p)=>{
    if(op==="document_get"&&!failed){failed=true;throw new Error("read interrupted");}
    return original(op,p);
  });
  fireEvent.click(screen.getByRole("button",{name:"撤回使用授权"}));
  await screen.findByText("授权保存待核对，未自动重试。");
  expect(screen.queryByText(/^授权已撤回/)).toBeNull();
  expect(screen.getByRole("button",{name:"准备手工上下文包"})).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"核对原保存结果"}));
  await screen.findByText(/^授权已撤回/);
  expect(screen.queryByRole("button",{name:"撤回使用授权"})).toBeNull();
  expect(writes).toHaveLength(2);
  expect(writes[1].body.expected_version).toBe(1);
  expect(writes[1].body.editor_json.attrs.archeaxis_asset_context_grant.asset).toEqual({document_id:"asset",version:2,content_sha256:"a".repeat(64)});
});

it("withdrawal reads back the fixed version; write uncertainty never reports success or retained permission",async()=>{
 const packet=vi.fn();render(<AiAssetPacketPanel asset={doc} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={packet}/>);
 await authorize();
 const original=bridge.call.getMockImplementation()!;
 let failAck=true;
 bridge.call.mockImplementation(async(op,p)=>{
   if(op==="document_draft"&&failAck){
     await original(op,p);
     throw new Error("write committed but acknowledgement lost");
   }
   if(op==="document_draft")return structuredClone(docs.get(p.document_id));
   return original(op,p);
 });
 fireEvent.click(screen.getByRole("button",{name:"撤回使用授权"}));
 await screen.findByText("授权保存待核对，未自动重试。");
 expect(screen.queryByText("授权已撤回，历史记录和此前取出的手工包保留。")).not.toBeInTheDocument();
 expect(screen.queryByText("已读回此固定版本的授权记录；使用前仍需核对。")).not.toBeInTheDocument();
 expect(screen.getByRole("button",{name:"准备手工上下文包"})).toBeDisabled();
 expect(bridge.call.mock.calls.filter(([op])=>op==="document_draft")).toHaveLength(1);
 failAck=false;
 fireEvent.click(screen.getByRole("button",{name:"核对原保存结果"}));
 await screen.findByText("授权已撤回，历史记录和此前取出的手工包保留。");
 const attempts=bridge.call.mock.calls.filter(([op])=>op==="document_draft");
 expect(attempts).toHaveLength(1);
 expect(packet).not.toHaveBeenCalled();
});

it("does not invent a cold history title from the current different asset",async()=>{
 const packet=vi.fn(async(r:AssetPacketRequest)=>response(r));
 const props={parseAsset,parseGrant,packetCommand:packet};
 const original=render(<AiAssetPacketPanel asset={doc} {...props}/>);
 await authorize();const record=[...docs.values()][0];original.unmount();
 const other={...doc,document_id:"other_asset",title:"其他资产",content_sha256:"d".repeat(64)};
 render(<AiAssetPacketPanel asset={other} {...props}/>);
 const fallback=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation((op,p)=>op==="documents_list"?Promise.resolve({documents:[{document_id:record.document_id,title:record.title,version:record.version}],next_cursor:null,snapshot_count:1}):fallback(op,p));
 fireEvent.click(screen.getByRole("button",{name:"选择已保存资产授权"}));
 fireEvent.click(screen.getByRole("button",{name:"浏览已保存文档"}));
 const option=await screen.findByRole("option",{name:/AI 资产使用授权 · 第 1 版/});
 fireEvent.change(screen.getByLabelText("选择文档"),{target:{value:(option as HTMLOptionElement).value}});
 fireEvent.click(await screen.findByRole("button",{name:"加入此文档版本"}));
 expect(await screen.findByText("历史授权（非当前选项）：固定资产标题待核对 · v2")).toBeVisible();
 expect(screen.queryByText("历史授权（非当前选项）：其他资产 · v2")).toBeNull();
 expect(screen.getByRole("button",{name:"准备手工上下文包"})).toBeDisabled();
 expect(writes).toHaveLength(1);expect(packet).not.toHaveBeenCalled();
});

it("keeps a saved authorization readable and revocable when a different asset is selected, but blocks new use or modification",async()=>{
 const packet=vi.fn(async(r:AssetPacketRequest)=>response(r));
 const other={...doc,document_id:"other_asset",title:"其他资产",version:2,content_sha256:"d".repeat(64)};
 const ui=render(<AiAssetPacketPanel asset={doc} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={packet}/>);
 await authorize();
 const old=structuredClone(writes[0].body.editor_json.attrs.archeaxis_asset_context_grant.asset);
 ui.rerender(<AiAssetPacketPanel asset={other} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={packet}/>);
 expect(screen.getByText("此授权与当前所选资产不同，仍绑定原固定资产，不代表当前资产已获得授权。可查看或撤回旧授权；发起新使用或修改前请先选择其绑定资产。")).toBeVisible();
 expect(screen.getByText("历史授权（非当前选项）：资产 · v2")).toBeVisible();
 expect(screen.queryByText("历史授权（非当前选项）：其他资产 · v2")).toBeNull();
 const identity=screen.getByText("固定身份与技术详情");expect(identity.closest("details")).not.toHaveAttribute("open");fireEvent.click(identity);expect(screen.getByText("授权绑定：asset · v2 · aaaaaaaaaa")).toBeVisible();
 expect(screen.getByRole("button",{name:"准备手工上下文包"})).toBeDisabled();
 expect(screen.getByRole("button",{name:"明确授权手工包"})).toBeDisabled();
 expect(screen.getByLabelText("使用用途")).toBeDisabled();
 expect(screen.getByRole("button",{name:"撤回使用授权"})).toBeEnabled();
 expect(packet).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"撤回使用授权"}));
 await screen.findByText("已撤销此固定版本的授权。");
 expect(writes[1].body.editor_json.attrs.archeaxis_asset_context_grant.asset).toEqual(old);
 expect(writes[1].body.editor_json.attrs.archeaxis_asset_context_grant.state).toBe("revoked");
});

it.each(["no current pin","different hash","selection in flight"] as const)("R460 anchors all new use and writes when %s",async(reason)=>{
 const host=document.createElement("div"),draft=document.createElement("div");document.body.append(host,draft);
 const packet=vi.fn(async(r:AssetPacketRequest)=>response(r)),onUse=vi.fn(),uiProps={parseAsset,parseGrant,packetCommand:packet,onUse,actionHost:host,draftHost:draft};
 try{
  const ui=render(<AiAssetPacketPanel {...uiProps} asset={doc}/>);
  await authorize();
  expect(within(host).getByRole("button",{name:"准备手工上下文包"})).toHaveAttribute("data-variant","primary");
  const before=writes.length;
  ui.rerender(<AiAssetPacketPanel {...uiProps}
    asset={reason==="no current pin"?null:reason==="different hash"?{...doc,content_sha256:"d".repeat(64)}:doc}
    selectionBusy={reason==="selection in flight"}/>);
  expect(screen.getByRole("button",{name:"准备手工上下文包"})).toBeDisabled();
  expect(screen.getByText("保存授权候选")).toBeDisabled();
  expect(screen.getByRole("button",{name:"撤回使用授权"})).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"准备手工上下文包"}));
  fireEvent.click(screen.getByText("保存授权候选"));
  fireEvent.click(screen.getByRole("button",{name:"撤回使用授权"}));
  expect(writes).toHaveLength(before);expect(packet).not.toHaveBeenCalled();expect(onUse).not.toHaveBeenCalled();
  expect(host).not.toHaveTextContent("当前固定版本已获得授权");
 }finally{host.remove();draft.remove();}
});
it("R460 saved grant expiry remains visible and blocks new consumption and edits",async()=>{
 const packet=vi.fn(),now=Date.now(),nowSpy=vi.spyOn(Date,"now").mockReturnValue(now);
 const ui=render(<AiAssetPacketPanel asset={doc} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={packet}/>);
 fireEvent.click(screen.getByRole("button",{name:"为当前已采用资产新建授权"}));
 fireEvent.change(screen.getByLabelText("使用用途"),{target:{value:"有限参考"}});
 fireEvent.change(screen.getByLabelText("使用授权依据"),{target:{value:"本人决定"}});
 const local="2033-08-10T11:12:39";
 fireEvent.change(screen.getByLabelText("授权到期时间（本地时间）"),{target:{value:local}});
 fireEvent.click(screen.getByRole("button",{name:"应用授权到期时间"}));
 fireEvent.click(screen.getByRole("button",{name:"明确授权手工包"}));
 await screen.findByText("已读回此固定版本的授权记录；使用前仍需核对。");
 nowSpy.mockReturnValue(parseLocalExpiry(local)!*1000+1000);
 ui.rerender(<AiAssetPacketPanel asset={doc} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={packet}/>);
 expect(screen.getByText("此固定版本的授权已过期。")).toBeVisible();
 expect(screen.getByRole("button",{name:"准备手工上下文包"})).toBeDisabled();
 expect(screen.getByLabelText("使用用途")).toBeDisabled();
 expect(screen.getByRole("button",{name:"撤回使用授权"})).toBeEnabled();
 fireEvent.click(screen.getByRole("button",{name:"准备手工上下文包"}));
 expect(packet).not.toHaveBeenCalled();expect(writes).toHaveLength(1);
});
it("R460 a late local preflight never navigates on a different exact asset pin",async()=>{
 const onUse=vi.fn(),packet=vi.fn(),uiProps={parseAsset,parseGrant,packetCommand:packet,onUse};
 const ui=render(<AiAssetPacketPanel asset={doc} {...uiProps}/>);
 fireEvent.click(screen.getByRole("button",{name:"为当前已采用资产新建授权"}));
 fireEvent.change(screen.getByLabelText("使用用途"),{target:{value:"有限回答"}});
 fireEvent.change(screen.getByLabelText("使用授权依据"),{target:{value:"本人决定"}});
 fireEvent.change(screen.getByLabelText("授权使用端"),{target:{value:"local-machine"}});
 fireEvent.click(screen.getByRole("button",{name:"明确授权本地机器"}));
 await screen.findByText("已读回此固定版本的授权记录；使用前仍需核对。");
 docs.set(doc.document_id,doc);
 const saved=[...docs.values()].find(d=>d.document_id!==doc.document_id)!;
 const fallback=bridge.call.getMockImplementation()!;
 let resolveRead!:(value:DocumentDto)=>void;
 bridge.call.mockImplementation((op,p)=>op==="document_get"&&p.document_id===saved.document_id?new Promise<DocumentDto>(resolve=>{resolveRead=resolve;}):fallback(op,p));
 fireEvent.click(screen.getByRole("button",{name:"使用实际资产授权进入回答"}));
 expect(resolveRead).toBeDefined();
 ui.rerender(<AiAssetPacketPanel asset={{...doc,content_sha256:"f".repeat(64)}} {...uiProps}/>);
 await act(async()=>{resolveRead(saved);});
 await waitFor(()=>expect(screen.getByRole("button",{name:"选择已保存资产授权"})).toBeEnabled());
 expect(onUse).not.toHaveBeenCalled();expect(packet).not.toHaveBeenCalled();expect(writes).toHaveLength(1);
});

it("R460 anchored no-pin history can revoke only after choosing the actual saved old grant",async()=>{
 const host=document.createElement("div"),draftHost=document.createElement("div");document.body.append(host,draftHost);
 const packet=vi.fn(),props={parseAsset,parseGrant,packetCommand:packet,actionHost:host,draftHost};
 try{
  const ui=render(<AiAssetPacketPanel asset={doc} {...props}/>);
  await authorize();
  const old=writes[0].body.editor_json.attrs.archeaxis_asset_context_grant.asset;
  const record=[...docs.values()][0];
  ui.rerender(<AiAssetPacketPanel asset={null} {...props}/>);
  expect(screen.getByRole("button",{name:"撤回使用授权"})).toBeDisabled();
  const fallback=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation((op,p)=>op==="documents_list"?Promise.resolve({documents:[{document_id:record.document_id,title:record.title,version:record.version}],next_cursor:null,snapshot_count:1}):fallback(op,p));
  fireEvent.click(screen.getByRole("button",{name:"选择已保存资产授权"}));
  fireEvent.click(screen.getByRole("button",{name:"浏览已保存文档"}));
  const option=await screen.findByRole("option",{name:/AI 资产使用授权 · 第 1 版/});
  fireEvent.change(screen.getByLabelText("选择文档"),{target:{value:(option as HTMLOptionElement).value}});
  const selectHistory=await screen.findByRole("button",{name:"加入此文档版本"});
  selectHistory.focus();
  fireEvent.click(selectHistory);
  await waitFor(()=>expect(screen.getByRole("button",{name:"撤回使用授权"})).toBeEnabled());
  expect(screen.getByRole("region",{name:"固定版授权"})).toHaveFocus();
  expect(screen.getByRole("button",{name:"准备手工上下文包"})).toBeDisabled();
  const revoke=screen.getByRole("button",{name:"撤回使用授权"});
  revoke.focus();
  fireEvent.click(revoke);
  await screen.findByText("已撤销此固定版本的授权。");
  await waitFor(()=>expect(screen.getByRole("region",{name:"固定版授权"})).toHaveFocus());
  expect(writes).toHaveLength(2);expect(writes[1].body.editor_json.attrs.archeaxis_asset_context_grant.asset).toEqual(old);
  expect(writes[1].body.editor_json.attrs.archeaxis_asset_context_grant.state).toBe("revoked");expect(packet).not.toHaveBeenCalled();
 }finally{host.remove();draftHost.remove();}
});

it("cancels edits to a saved asset grant with exact readback and no write, then permits explicit fixed withdrawal",async()=>{
 const packet=vi.fn();render(<AiAssetPacketPanel asset={doc} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={packet}/>);
 await authorize();const saved=structuredClone([...docs.values()][0]);
 fireEvent.change(screen.getByLabelText("使用用途"),{target:{value:""}});
 fireEvent.change(screen.getByLabelText("使用授权依据"),{target:{value:"仅编辑中的新依据"}});
 expect(screen.queryByRole("button",{name:"撤回使用授权"})).toBeNull();
 const discard=screen.getByRole("button",{name:"放弃授权未保存修改"});discard.focus();fireEvent.click(discard);
 let dialog=await screen.findByRole("alertdialog",{name:"放弃授权未保存修改？"});
 expect(within(dialog).getByRole("button",{name:"继续编辑"})).toHaveFocus();
 fireEvent.click(within(dialog).getByRole("button",{name:"继续编辑"}));await waitFor(()=>expect(discard).toHaveFocus());
 expect(screen.getByLabelText("使用用途")).toHaveValue("");
 expect(screen.getByLabelText("使用授权依据")).toHaveValue("仅编辑中的新依据");
 expect(writes).toHaveLength(1);
 fireEvent.click(discard);dialog=await screen.findByRole("alertdialog");
 const before=bridge.call.mock.calls.filter(([op])=>op==="document_get").length;
 fireEvent.click(within(dialog).getByRole("button",{name:"确认放弃"}));
 await screen.findByText("已放弃未保存修改，已保存授权版本不变。");
 expect(bridge.call.mock.calls.filter(([op])=>op==="document_get")).toHaveLength(before+1);
 expect(screen.getByRole("region",{name:"固定版授权"})).toHaveFocus();
 expect(screen.getByLabelText("使用用途")).toHaveValue("手工接续");
 expect(screen.getByLabelText("使用授权依据")).toHaveValue("本人明确决定");
 expect(docs.get(saved.document_id)).toEqual(saved);expect(writes).toHaveLength(1);expect(packet).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"撤回使用授权"}));
 await screen.findByText("授权已撤回，历史记录和此前取出的手工包保留。");
 const fixed=structuredClone(saved.editor_json) as J;fixed.attrs.archeaxis_asset_context_grant.state="revoked";
 expect(writes[1]).toEqual({document_id:saved.document_id,body:{expected_version:1,editor_json:fixed}});
 expect(packet).not.toHaveBeenCalled();
});

it.each(["changed","offline","fenced"])("discard of saved asset grant clears local edits but never restores unverified authority (%s)",async(mode)=>{
 const packet=vi.fn();render(<AiAssetPacketPanel asset={doc} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={packet}/>);
 await authorize();const saved=structuredClone([...docs.values()][0]);const prior=bridge.call.getMockImplementation()!;
 fireEvent.change(screen.getByLabelText("使用用途"),{target:{value:"不提交的变更"}});
 fireEvent.click(screen.getByRole("button",{name:"放弃授权未保存修改"}));const dialog=await screen.findByRole("alertdialog");
 bridge.call.mockImplementation(async(op,p)=>{
   if(op==="document_get"&&p.document_id===saved.document_id){
     if(mode==="offline")throw Error("read refused");
     if(mode==="changed")return {...saved,version:2,content_sha256:"b".repeat(64)};
     return {...saved,context_grant_access:{workspace_id:"workspace_one",restore_epoch:"after_restore",fenced:true}};
   }
   return prior(op,p);
 });
 fireEvent.click(within(dialog).getByRole("button",{name:"确认放弃"}));
 await screen.findByText("已放弃未保存修改；原授权状态未核对，请重新选择已保存的授权。");
 expect(screen.queryByRole("button",{name:"撤回使用授权"})).toBeNull();
 expect(screen.queryByRole("button",{name:"准备手工上下文包"})).toBeNull();
 expect(screen.getByRole("button",{name:"选择已保存资产授权"})).toBeEnabled();
 expect(writes).toHaveLength(1);expect(docs.get(saved.document_id)).toEqual(saved);expect(packet).not.toHaveBeenCalled();
});

it("saved asset grant discard is unavailable while a previous edit write remains uncertain",async()=>{
 const packet=vi.fn();render(<AiAssetPacketPanel asset={doc} parseAsset={parseAsset} parseGrant={parseGrant} packetCommand={packet}/>);
 await authorize();const prior=bridge.call.getMockImplementation()!;
 fireEvent.change(screen.getByLabelText("使用用途"),{target:{value:"待核对的授权候选"}});
 bridge.call.mockImplementation(async(op,p)=>{const r=await prior(op,p);if(op==="document_draft")throw Error("lost grant update ACK");return r;});
 fireEvent.click(screen.getByRole("button",{name:"保存授权候选"}));
 await screen.findByText("授权保存待核对，未自动重试。");
 expect(screen.getByRole("button",{name:"放弃授权未保存修改"})).toBeDisabled();
 expect(screen.getByRole("button",{name:"核对原保存结果"})).toBeVisible();
 expect(screen.getByLabelText("使用用途")).toHaveValue("待核对的授权候选");
 expect(writes).toHaveLength(2);expect(packet).not.toHaveBeenCalled();
});

import { beforeEach,afterEach,it,expect,vi } from "vitest";
import { webcrypto } from "node:crypto";
import { execFileSync } from "node:child_process";
import { basename, resolve } from "node:path";
import { render,screen,fireEvent,waitFor,within } from "@testing-library/react";
import { CanonicalAiAssetsSpace } from "../spaces/CanonicalAiAssetsSpace";
import { documentRequestIdentity } from "../presentation/documentRequestIdentity";
import type { DocumentDto } from "../api/generated/core-contract";
import { localExpiryValue, parseLocalExpiry } from "../presentation/localExpiry";
import { parseAiAsset } from "../api/aiAssets";
import type { AiAsset,AssetContextGrant } from "../api/generated/ai-asset-contract";
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock("../api/core",()=>({coreCommand:bridge.call}));
type J=Record<string,any>;
const asset=(state:AiAsset["state"]="candidate"):AiAsset=>({schema:"archeaxis.ai-asset/v1",kind:"memory",content:"原始内容",purpose:"",scope:[],provenance:[],expires_at:null,state,members:[],conflicts:[],revises:null,review:null,source_payload:{unknown:[1,null,"保留"]}});
function dto(id:string,value:AiAsset=asset(),version=1):DocumentDto{return {document_id:id,title:id,version,source_id:null,source_revision:null,content_sha256:"a".repeat(64),blocks:[],text_projection:"原文",editor_json:{type:"doc",attrs:{archeaxis_ai_asset:value,unknownOwner:{x:[null,"原值"]}},content:[{type:"future",payload:{bytes:"不丢"}}]}};}
const parse=(v:unknown)=>{const x=v as J;return x?.schema==="archeaxis.ai-asset/v1"&&!('future' in x)?structuredClone(x) as AiAsset:null;};
const props={parseAsset:parse,parseGrant:()=>null as AssetContextGrant|null,packetCommand:vi.fn()};
let docs:Map<string,DocumentDto>,writes:J[],original:(op:string,p?:J)=>Promise<unknown>;
beforeEach(()=>{vi.stubGlobal("crypto",webcrypto);docs=new Map([["asset_saved",dto("asset_saved")]]);writes=[];bridge.call.mockReset();original=async(op,p={})=>{
 if(op==="ai_assets_list")return {items:[...docs.values()].map(d=>({document_id:d.document_id,title:d.title,version:d.version,content_sha256:d.content_sha256})),next_cursor:null};
 if(op==="document_get")return structuredClone(docs.get(p.document_id));
 if(op==="document_version")return dto(p.document_id,asset(),p.version);
 if(op==="document_create"){writes.push(structuredClone(p));const id=await documentRequestIdentity(p.body.create_request_id);if(!docs.has(id))docs.set(id,{...dto(id),title:p.body.title,editor_json:structuredClone(p.body.editor_json)});return structuredClone(docs.get(id));}
 if(op==="document_draft"){writes.push(structuredClone(p));const old=docs.get(p.document_id)!;const next={...old,version:old.version+1,editor_json:structuredClone(p.body.editor_json)};docs.set(p.document_id,next);return structuredClone(next);}
 throw new Error(`unimplemented ${op}`);
};bridge.call.mockImplementation(original);});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
async function open(){fireEvent.click(await screen.findByRole("button",{name:"asset_saved · v1"}));fireEvent.click(await screen.findByRole("button",{name:"编辑资产"}));await waitFor(()=>expect(screen.getByLabelText("资产内容")).toHaveValue("原始内容"));}
it("saves incomplete inert candidates for all five kinds without knowledge or rubric prerequisite",async()=>{render(<CanonicalAiAssetsSpace {...props}/>);fireEvent.click(screen.getByRole("button",{name:"新建资产候选"}));for(const kind of ["memory","knowledge_package","rule","skill","experience"]){fireEvent.change(screen.getByLabelText("资产类型"),{target:{value:kind}});fireEvent.change(screen.getByLabelText("资产内容"),{target:{value:`惰性 ${kind}`}});fireEvent.click(screen.getByRole("button",{name:"保存资产候选"}));await waitFor(()=>expect(writes.at(-1)?.body.editor_json.attrs.archeaxis_ai_asset.kind).toBe(kind));await screen.findByText("已保存并核对资产。");expect(writes.at(-1)?.body.editor_json.attrs.archeaxis_ai_asset.state).toBe("candidate");expect(writes.at(-1)?.body.editor_json.attrs.archeaxis_ai_asset.review).toBeNull();await waitFor(()=>expect(screen.getByRole("button",{name:"保存资产候选"})).toBeEnabled());}expect(props.packetCommand).not.toHaveBeenCalled();});
it("preserves complete envelope and source payload on semantic edits",async()=>{render(<CanonicalAiAssetsSpace {...props}/>);await open();fireEvent.change(screen.getByLabelText("资产用途"),{target:{value:"新用途"}});fireEvent.click(screen.getByRole("button",{name:"保存资产候选"}));await screen.findByText("已保存并核对资产。");const editor=writes[0].body.editor_json;expect(editor.attrs.unknownOwner).toEqual({x:[null,"原值"]});expect(editor.content).toEqual([{type:"future",payload:{bytes:"不丢"}}]);expect(editor.attrs.archeaxis_ai_asset.source_payload).toEqual(asset().source_payload);});
it("lost acknowledgement retries identical identity and retains later draft",async()=>{let first=true;bridge.call.mockImplementation(async(op,p)=>{const result=await original(op,p);if(op==="document_create"&&first){first=false;throw new Error("lost ack");}return result;});render(<CanonicalAiAssetsSpace {...props}/>);fireEvent.click(screen.getByRole("button",{name:"新建资产候选"}));fireEvent.change(screen.getByLabelText("资产内容"),{target:{value:"发送版本"}});fireEvent.click(screen.getByRole("button",{name:"保存资产候选"}));await screen.findByRole("alert");fireEvent.change(screen.getByLabelText("资产内容"),{target:{value:"随后草稿"}});fireEvent.click(screen.getByRole("button",{name:"重试原资产保存"}));await screen.findByText("已确认提交版本，后续草稿已保留。");expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);expect(screen.getByLabelText("资产内容")).toHaveValue("随后草稿");expect(docs.size).toBe(2);});
it.each(["document_id","title","source_id"])("rejects wrong %s ACK even when metadata/body match",async(field)=>{bridge.call.mockImplementation(async(op,p)=>{const result=await original(op,p) as J;if(op==="document_create")result[field]="unexpected";return result;});render(<CanonicalAiAssetsSpace {...props}/>);fireEvent.click(screen.getByRole("button",{name:"新建资产候选"}));fireEvent.click(screen.getByRole("button",{name:"保存资产候选"}));await screen.findByRole("alert");expect(screen.getByRole("button",{name:"核对原资产保存"})).toBeInTheDocument();expect(screen.queryByText("已保存并核对资产。")).not.toBeInTheDocument();});
it("unknown metadata stays readonly without strip or overwrite",async()=>{(docs.get("asset_saved")!.editor_json as J).attrs.archeaxis_ai_asset.future={unknown:"raw"};render(<CanonicalAiAssetsSpace {...props}/>);fireEvent.click(await screen.findByRole("button",{name:"asset_saved · v1"}));await screen.findByText("不兼容资产只读");expect(screen.queryByLabelText("资产内容")).not.toBeInTheDocument();expect(writes).toEqual([]);});
it("invalid structured input protects switching and cancellation preserves the original",async()=>{render(<CanonicalAiAssetsSpace {...props}/>);await open();fireEvent.click(screen.getByText("高级：结构化内容与完整引用"));fireEvent.click(screen.getByRole("button",{name:"编辑结构化内容"}));fireEvent.change(screen.getByLabelText("结构化内容草稿"),{target:{value:'{"incomplete":'}});fireEvent.click(screen.getByRole("button",{name:"应用结构化内容"}));await screen.findByRole("alert");fireEvent.click(screen.getByRole("button",{name:"新建资产候选"}));expect(screen.getByLabelText("结构化内容草稿")).toHaveValue('{"incomplete":');fireEvent.click(screen.getByRole("button",{name:"保存资产候选"}));expect(writes).toEqual([]);fireEvent.click(screen.getByRole("button",{name:"取消结构化编辑"}));expect(screen.getByLabelText("资产内容")).toHaveValue("原始内容");});
it("withdrawal keeps history readable and rejects new edits/adoption",async()=>{render(<CanonicalAiAssetsSpace {...props}/>);await open();fireEvent.click(screen.getByRole("button",{name:"撤回资产"}));await screen.findByText("已保存并核对资产。");expect(screen.getByLabelText("资产内容")).toBeDisabled();expect(screen.getByRole("button",{name:"明确采用此评审版本"})).toBeDisabled();fireEvent.click(screen.getByRole("button",{name:"读取资产历史"}));await screen.findByText("历史 v1 只读");expect((docs.get("asset_saved")!.editor_json as J).attrs.archeaxis_ai_asset.state).toBe("withdrawn");});
it("late history response cannot replace or publish across subsequent edits",async()=>{let resolve!:(v:unknown)=>void;bridge.call.mockImplementation((op,p)=>op==="document_version"?new Promise(r=>resolve=r):original(op,p));render(<CanonicalAiAssetsSpace {...props}/>);await open();fireEvent.click(screen.getByRole("button",{name:"读取资产历史"}));fireEvent.change(screen.getByLabelText("资产内容"),{target:{value:"新草稿"}});resolve(dto("asset_saved"));await waitFor(()=>expect(screen.getByLabelText("资产内容")).toHaveValue("新草稿"));expect(screen.queryByText("历史 v1 只读")).not.toBeInTheDocument();});
it("adoption requires review of exact saved candidate and actual rubric criteria, later edits reset adoption",async()=>{
 const rubric={...dto("rubric"),version:3,editor_json:{type:"doc",attrs:{archeaxis_machine_rubric:{schema:"archeaxis.machine-rubric/v1",request_id:"rubric_req",title:"实际评审",purpose:"资产评审",criteria:[{criterion_id:"fidelity",label:"保真",expectation:"与来源相符"}],sources:[]}},content:[]}};
 bridge.call.mockImplementation(async(op,p)=>{if(op==="machine_rubrics_list")return {items:[{document_id:"rubric",title:"实际评审",version:3,content_sha256:rubric.content_sha256}],next_cursor:null};if(op==="document_get"&&p.document_id==="rubric")return rubric;return original(op,p);});
 render(<CanonicalAiAssetsSpace {...props}/>);await open();fireEvent.click(screen.getByRole("button",{name:"选择实际评审准则"}));fireEvent.click(screen.getByRole("button",{name:"浏览评测准则"}));await screen.findByRole("option",{name:"实际评审 · 第 3 版"});fireEvent.change(screen.getByLabelText("选择准则"),{target:{value:"rubric"}});await screen.findByRole("button",{name:"使用此准则版本"});fireEvent.click(screen.getByRole("button",{name:"使用此准则版本"}));
 fireEvent.change(screen.getByLabelText("评审人"),{target:{value:"本人"}});fireEvent.change(screen.getByLabelText("评审依据"),{target:{value:"逐项核对实际来源"}});fireEvent.change(screen.getByLabelText("判定 保真"),{target:{value:"passed"}});fireEvent.change(screen.getByLabelText("依据 保真"),{target:{value:"实际来源固定版本"}});fireEvent.click(screen.getByRole("button",{name:"确认全部人工评审通过"}));fireEvent.click(screen.getByRole("button",{name:"明确采用此评审版本"}));await screen.findByText("已保存并核对资产。");const v=writes[0].body.editor_json.attrs.archeaxis_ai_asset;expect(v.state).toBe("adopted");expect(v.review.asset).toEqual({document_id:"asset_saved",version:1,content_sha256:"a".repeat(64)});expect(v.review.rubric).toEqual({document_id:"rubric",version:3,content_sha256:"a".repeat(64)});fireEvent.change(screen.getByLabelText("资产内容"),{target:{value:"变更后需重审"}});expect(screen.getByRole("button",{name:"明确采用此评审版本"})).toBeDisabled();fireEvent.click(screen.getByRole("button",{name:"保存资产候选"}));await waitFor(()=>expect(writes).toHaveLength(2));expect(writes[1].body.editor_json.attrs.archeaxis_ai_asset.state).toBe("candidate");expect(writes[1].body.editor_json.attrs.archeaxis_ai_asset.review).toBeNull();
});


// Review outcomes are authored observations, never model or professional truth.
function reviewRubric(version=3):DocumentDto{return {...dto("rubric"),version,content_sha256:String(version).repeat(64),editor_json:{type:"doc",attrs:{archeaxis_machine_rubric:{schema:"archeaxis.machine-rubric/v1",request_id:`rubric_${version}`,title:"实际评审",purpose:"资产评审",criteria:[{criterion_id:"fit",label:"适用性",expectation:"限所评审的来源与版本"},{criterion_id:"conflict",label:"冲突",expectation:"记录实际比较依据"}],sources:[]}},content:[]}};}
function installReviewPicker(current=reviewRubric()){
 const state={rubric:current};
 bridge.call.mockImplementation(async(op,p)=>{
  if(op==="machine_rubrics_list")return {items:[{document_id:"rubric",title:"实际评审",version:state.rubric.version,content_sha256:state.rubric.content_sha256}],next_cursor:null};
  if(op==="document_get"&&p.document_id==="rubric")return structuredClone(state.rubric);
  return original(op,p);
 });
 return state;
}
async function pickReview(){
 fireEvent.click(screen.getByRole("button",{name:"选择实际评审准则"}));
 fireEvent.click(screen.getByRole("button",{name:"浏览评测准则"}));
 const option=await screen.findByRole("option",{name:/实际评审 · 第 /});
 fireEvent.change(screen.getByLabelText("选择准则"),{target:{value:(option as HTMLOptionElement).value}});
 fireEvent.click(await screen.findByRole("button",{name:"使用此准则版本"}));
 await screen.findByLabelText("评审人");
}
function fillReview(first:"failed"|"unmeasured"|"passed",second:"failed"|"unmeasured"|"passed"="passed"){
 fireEvent.change(screen.getByLabelText("评审人"),{target:{value:"独立审查者"}});
 fireEvent.change(screen.getByLabelText("评审依据"),{target:{value:"比较所选来源的固定版本"}});
 for(const [label,outcome] of [["适用性",first],["冲突",second]]){
  fireEvent.change(screen.getByLabelText(`判定 ${label}`),{target:{value:outcome}});
  fireEvent.change(screen.getByLabelText(`依据 ${label}`),{target:{value:`${label}：固定版本的独立观察`}});
 }
}
const savedMessage="已保存并核对资产。";
it.each(["failed","unmeasured","passed"] as const)("explicitly persists %s review as a candidate and retains snapshots on reopen",async(outcome)=>{
 installReviewPicker();render(<CanonicalAiAssetsSpace {...props}/>);await open();await pickReview();fillReview(outcome);
 fireEvent.click(screen.getByRole("button",{name:"保存人工评审（保留候选）"}));await screen.findByText(savedMessage);
 const stored=(docs.get("asset_saved")!.editor_json as J).attrs.archeaxis_ai_asset;
 expect(stored.state).toBe("candidate");expect(stored.review.outcome).toBe(outcome);
 expect(stored.review.asset).toEqual({document_id:"asset_saved",version:1,content_sha256:"a".repeat(64)});
 expect(stored.review.rubric).toEqual({document_id:"rubric",version:3,content_sha256:"3".repeat(64)});
 expect(stored.review.reviewer).toBe("独立审查者");expect(stored.review.judgments).toHaveLength(2);
 fireEvent.click(screen.getByRole("button",{name:"新建资产候选"}));
 fireEvent.click(await screen.findByRole("button",{name:"asset_saved · v2"}));
 await screen.findByRole("button",{name:"查看诊断：已保存资产评审"});
 expect(screen.getByRole("button",{name:"明确采用此评审版本"}))[outcome==="passed"?"toBeEnabled":"toBeDisabled"]();
 if(outcome==="passed"){
  fireEvent.click(screen.getByRole("button",{name:"明确采用此评审版本"}));
  await waitFor(()=>expect(writes).toHaveLength(2));await screen.findByText(savedMessage);
  expect(writes[1].body.editor_json.attrs.archeaxis_ai_asset.state).toBe("adopted");
  expect(writes[1].body.editor_json.attrs.archeaxis_ai_asset.review).toEqual(stored.review);
 }
});
it("does not silently discard a pending negative review through ordinary candidate saving",async()=>{
 installReviewPicker();render(<CanonicalAiAssetsSpace {...props}/>);await open();await pickReview();fillReview("failed");
 fireEvent.click(screen.getByRole("button",{name:"保存资产候选"}));
 await screen.findByText("请先保存或取消评审。");
 expect(writes).toHaveLength(0);expect(screen.getByLabelText("评审人")).toHaveValue("独立审查者");
 expect(screen.getByLabelText("判定 适用性")).toHaveValue("failed");
 fireEvent.click(screen.getByRole("button",{name:"取消未提交评审"}));
 fireEvent.click(screen.getByRole("button",{name:"保存资产候选"}));await screen.findByText(savedMessage);
 expect(writes[0].body.editor_json.attrs.archeaxis_ai_asset.review).toBeNull();
});
it("aggregates failed before unmeasured and retains every per-criterion observation",async()=>{
 installReviewPicker();render(<CanonicalAiAssetsSpace {...props}/>);await open();await pickReview();fillReview("failed","unmeasured");
 fireEvent.click(screen.getByRole("button",{name:"保存人工评审（保留候选）"}));await screen.findByText(savedMessage);
 const review=writes[0].body.editor_json.attrs.archeaxis_ai_asset.review;
 expect(review.outcome).toBe("failed");expect(review.judgments.map((j:J)=>j.outcome)).toEqual(["failed","unmeasured"]);
});
it("replacing rubric snapshot starts an unmeasured review instead of copying old judgments",async()=>{
 const picker=installReviewPicker();render(<CanonicalAiAssetsSpace {...props}/>);await open();await pickReview();fillReview("passed");
 fireEvent.click(screen.getByRole("button",{name:"确认全部人工评审通过"}));
 fireEvent.click(screen.getByRole("button",{name:"取消未提交评审"}));picker.rubric=reviewRubric(4);
 await pickReview();expect(screen.getByLabelText("判定 适用性")).toHaveValue("unmeasured");
 expect(screen.getByRole("button",{name:"明确采用此评审版本"})).toBeDisabled();fillReview("unmeasured");
 fireEvent.click(screen.getByRole("button",{name:"保存人工评审（保留候选）"}));await screen.findByText(savedMessage);
 expect(writes[0].body.editor_json.attrs.archeaxis_ai_asset.review.rubric).toEqual({document_id:"rubric",version:4,content_sha256:"4".repeat(64)});
});
it("semantic asset edits invalidate a persisted passing review before any later adoption",async()=>{
 installReviewPicker();render(<CanonicalAiAssetsSpace {...props}/>);await open();await pickReview();fillReview("passed");
 fireEvent.click(screen.getByRole("button",{name:"保存人工评审（保留候选）"}));await screen.findByText(savedMessage);
 fireEvent.change(screen.getByLabelText("资产内容"),{target:{value:"不同适用版本的内容"}});
 expect(screen.getByRole("button",{name:"明确采用此评审版本"})).toBeDisabled();
 fireEvent.click(screen.getByRole("button",{name:"保存资产候选"}));await waitFor(()=>expect(writes).toHaveLength(2));await screen.findByText(savedMessage);
 expect(writes[1].body.editor_json.attrs.archeaxis_ai_asset.review).toBeNull();
 expect(writes[1].body.editor_json.attrs.archeaxis_ai_asset.state).toBe("candidate");
 expect(screen.getByRole("button",{name:"明确采用此评审版本"})).toBeDisabled();
});
it("retries a frozen negative review exactly after a lost ACK while preserving later asset draft",async()=>{
 installReviewPicker();const pickerBridge=bridge.call.getMockImplementation()!;let first=true;let ack:unknown;
 bridge.call.mockImplementation(async(op,p)=>{
  if(op==="document_draft"){
   if(first){first=false;ack=await original(op,p);throw new Error("lost review ACK");}
   writes.push(structuredClone(p));return structuredClone(ack);
  }
  return pickerBridge(op,p);
 });
 render(<CanonicalAiAssetsSpace {...props}/>);await open();await pickReview();fillReview("failed");
 fireEvent.click(screen.getByRole("button",{name:"保存人工评审（保留候选）"}));await screen.findByRole("alert");
 expect(screen.getByLabelText("评审人")).toHaveValue("独立审查者");
 expect(screen.getByLabelText("判定 适用性")).toBeDisabled();
 fireEvent.change(screen.getByLabelText("资产内容"),{target:{value:"未确认的原后继续编辑的候选"}});
 fireEvent.click(screen.getByRole("button",{name:"重试原资产保存"}));
 await screen.findByText("已确认提交版本，后续草稿已保留。");
 expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);
 expect(writes[0].body.editor_json.attrs.archeaxis_ai_asset.review.outcome).toBe("failed");
 expect(screen.getByLabelText("资产内容")).toHaveValue("未确认的原后继续编辑的候选");
 expect(screen.getByRole("button",{name:"明确采用此评审版本"})).toBeDisabled();
});

it("reconciles a saved passing review after lost ACK, closes transient inputs and permits later adoption",async()=>{
 installReviewPicker();const pickerBridge=bridge.call.getMockImplementation()!;let first=true;
 bridge.call.mockImplementation(async(op,p)=>{const result=await pickerBridge(op,p);if(op==="document_draft"&&first){first=false;throw new Error("lost review ACK");}return result;});
 render(<CanonicalAiAssetsSpace {...props}/>);await open();await pickReview();fillReview("passed");
 fireEvent.click(screen.getByRole("button",{name:"保存人工评审（保留候选）"}));await screen.findByRole("alert");
 const persisted=(docs.get("asset_saved")!.editor_json as J).attrs.archeaxis_ai_asset.review;
 fireEvent.click(screen.getByRole("button",{name:"核对原资产保存"}));
 await screen.findByText("已确认原保存，后续草稿已保留。");
 expect(screen.queryByLabelText("评审人")).not.toBeInTheDocument();
 expect(screen.queryByRole("button",{name:"核对原资产保存"})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"新建资产候选"}));
 await waitFor(()=>expect(screen.getByLabelText("资产内容")).toHaveValue(""));
 fireEvent.click(await screen.findByRole("button",{name:"asset_saved · v2"}));
 await screen.findByRole("button",{name:"查看诊断：已保存资产评审"});
 expect(screen.getByRole("button",{name:"明确采用此评审版本"})).toBeEnabled();
 fireEvent.click(screen.getByRole("button",{name:"明确采用此评审版本"}));
 await screen.findByText(savedMessage);expect(writes).toHaveLength(2);
 expect(writes[1].body.editor_json.attrs.archeaxis_ai_asset.state).toBe("adopted");
 expect(writes[1].body.editor_json.attrs.archeaxis_ai_asset.review).toEqual(persisted);
});

it("plain JSON-looking text stays text and structured existing content is retained without conversion",async()=>{
 const content={nested:[null,{value:"原结构"}],enabled:false};docs.set("asset_saved",dto("asset_saved",{...asset(),content}));render(<CanonicalAiAssetsSpace {...props}/>);
 fireEvent.click(await screen.findByRole("button",{name:"asset_saved · v1"}));fireEvent.click(await screen.findByRole("button",{name:"编辑资产"}));const structured=await screen.findByLabelText("结构化内容原文");expect(structured.closest("details")).not.toHaveAttribute("open");fireEvent.click(screen.getByText("高级：结构化内容与完整引用"));expect(structured.closest("details")).toHaveAttribute("open");expect(structured).toHaveTextContent("原结构");expect(screen.queryByLabelText("资产内容")).not.toBeInTheDocument();fireEvent.change(screen.getByLabelText("资产用途"),{target:{value:"新的说明"}});fireEvent.click(screen.getByRole("button",{name:"保存资产候选"}));await screen.findByText("已保存并核对资产。");expect(writes[0].body.editor_json.attrs.archeaxis_ai_asset.content).toEqual(content);
 fireEvent.click(screen.getByRole("button",{name:"新建资产候选"}));fireEvent.change(screen.getByLabelText("资产内容"),{target:{value:'{"looks":"structured"}'}});fireEvent.click(screen.getByRole("button",{name:"保存资产候选"}));await waitFor(()=>expect(writes).toHaveLength(2));expect(writes[1].body.editor_json.attrs.archeaxis_ai_asset.content).toBe('{"looks":"structured"}');
});
it("local expiry edits are staged, cancelable and stored as exact seconds only after apply",async()=>{
 docs.set("asset_saved",dto("asset_saved",{...asset(),expires_at:0}));render(<CanonicalAiAssetsSpace {...props}/>);await open();expect(parseLocalExpiry((screen.getByLabelText("资产到期时间（本地时间）") as HTMLInputElement).value)).toBe(0);
 const local="2031-06-15T09:08:37";fireEvent.change(screen.getByLabelText("资产到期时间（本地时间）"),{target:{value:local}});fireEvent.click(screen.getByRole("button",{name:"保存资产候选"}));fireEvent.click(screen.getByRole("button",{name:"新建资产候选"}));expect(writes).toEqual([]);expect(parseLocalExpiry((screen.getByLabelText("资产到期时间（本地时间）") as HTMLInputElement).value)).toBe(parseLocalExpiry(local));
 fireEvent.click(screen.getByRole("button",{name:"取消到期时间修改"}));expect(parseLocalExpiry((screen.getByLabelText("资产到期时间（本地时间）") as HTMLInputElement).value)).toBe(0);fireEvent.change(screen.getByLabelText("资产到期时间（本地时间）"),{target:{value:local}});fireEvent.click(screen.getByRole("button",{name:"应用到期时间"}));fireEvent.click(screen.getByRole("button",{name:"保存资产候选"}));await waitFor(()=>expect(writes).toHaveLength(1));expect(writes[0].body.editor_json.attrs.archeaxis_ai_asset.expires_at).toBe(parseLocalExpiry(local));expect(writes[0].body.editor_json.attrs.archeaxis_ai_asset.state).toBe("candidate");
});
it("unrepresentable persisted expiry is explained and preserved on unrelated edits",async()=>{
 docs.set("asset_saved",dto("asset_saved",{...asset(),expires_at:Number.MAX_SAFE_INTEGER}));render(<CanonicalAiAssetsSpace {...props}/>);await open();expect(screen.getByText(/日期选择器无法显示原到期时间/)).toBeInTheDocument();fireEvent.change(screen.getByLabelText("资产用途"),{target:{value:"只改用途"}});fireEvent.click(screen.getByRole("button",{name:"保存资产候选"}));await waitFor(()=>expect(writes).toHaveLength(1));expect(writes[0].body.editor_json.attrs.archeaxis_ai_asset.expires_at).toBe(Number.MAX_SAFE_INTEGER);
});
it("date presentation round-trips epoch and subminute seconds and rejects normalized invalid dates",()=>{
 for(const seconds of [0,1,1949812347])expect(parseLocalExpiry(localExpiryValue(seconds)!)).toBe(seconds);
 expect(parseLocalExpiry("2030-01-01T10:11:23.000")).toBe(parseLocalExpiry("2030-01-01T10:11:23"));expect(()=>parseLocalExpiry("2030-01-01T10:11:23.123")).toThrow();expect(localExpiryValue(Number.MAX_SAFE_INTEGER)).toBeNull();expect(parseLocalExpiry("")).toBeNull();
 for(const input of ["2025-02-29T10:00:00","2030-04-31T11:00:00","2030-01-01T24:00:00","1960-01-01T12:00:00","not-a-date"])expect(()=>parseLocalExpiry(input)).toThrow();
});

it.each(["America/New_York", "Australia/Lord_Howe"])("preserves saved DST occurrences and rejects ambiguous new times in %s",(zone)=>{
 const frontend=basename(process.cwd())==="frontend"?process.cwd():resolve(process.cwd(),"frontend");
 const helper=resolve(frontend,"src/presentation/localExpiry.ts");
 const typescript=resolve(frontend,"node_modules/typescript");
 const script=`const ts=require(${JSON.stringify(typescript)}),fs=require('node:fs');
 const config=ts.readConfigFile(${JSON.stringify(resolve(frontend,"tsconfig.json"))},ts.sys.readFile);
 const target=ts.convertCompilerOptionsFromJson(config.config.compilerOptions,${JSON.stringify(frontend)}).options.target;
 const out={exports:{}};new Function('exports',ts.transpileModule(fs.readFileSync(${JSON.stringify(helper)},'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target}}).outputText)(out.exports);
 const {localExpiryValue,parseLocalExpiry,expiryDescription}=out.exports;
 const ny=process.env.TZ==='America/New_York';
 const early=ny?1793511000:Date.parse('2026-04-04T14:45:00Z')/1000;
 const late=ny?1793514600:Date.parse('2026-04-04T15:15:00Z')/1000;
 const text=localExpiryValue(late);let ambiguous='',gap='';
 try{parseLocalExpiry(text);}catch(e){ambiguous=e.message;}
 try{parseLocalExpiry(ny?'2026-03-08T02:30:00':'2026-10-04T02:15:00');}catch(e){gap=e.message;}
 const ordinary=ny?'2026-11-01T03:30:11':'2026-04-05T03:15:11';
 console.log(JSON.stringify({zone:Intl.DateTimeFormat().resolvedOptions().timeZone,early,late,text,
 sameDisplay:localExpiryValue(early)===text,preservedEarly:parseLocalExpiry(text,early),preservedLate:parseLocalExpiry(text+'.000',late),
 ambiguous,gap,ordinary:parseLocalExpiry(ordinary),expectedOrdinary:new Date(ordinary).getTime()/1000,
 descriptionsDiffer:expiryDescription(early)!==expiryDescription(late),description:expiryDescription(late),
 expectedDescription:new Date(late*1000).toLocaleString()+'（'+new Intl.DateTimeFormat(undefined,{timeZoneName:'shortOffset'}).formatToParts(new Date(late*1000)).find(part=>part.type==='timeZoneName').value+'）',
 epoch:parseLocalExpiry(localExpiryValue(0),0),clear:parseLocalExpiry('',late)}));`;
 const result=JSON.parse(execFileSync(process.execPath,["-e",script],{env:{...process.env,TZ:zone},encoding:"utf8"}));
 expect(result.zone).toBe(zone);expect(result.sameDisplay).toBe(true);
 expect(result.late-result.early).toBe(zone==="America/New_York"?3600:1800);
 expect(result.preservedEarly).toBe(result.early);expect(result.preservedLate).toBe(result.late);
 expect(result.ambiguous).toContain("出现两次");expect(result.gap).toContain("有效的本地日期");
 expect(result.ordinary).toBe(result.expectedOrdinary);expect(result.descriptionsDiffer).toBe(true);expect(result.description).toBe(result.expectedDescription);expect(result.description).toMatch(/（GMT[^）]+）$/);
 expect(result.epoch).toBe(0);expect(result.clear).toBeNull();
});

it("lands on the real queue and keeps the editor hidden until explicitly requested",async()=>{
 render(<CanonicalAiAssetsSpace {...props}/>);
 expect(await screen.findByText("待评审")).toBeVisible();
 expect(screen.queryByRole("textbox",{name:"资产内容"})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"asset_saved · v1"}));
 expect(await screen.findByRole("heading",{name:"《asset_saved》 · v1"})).toBeVisible();
 expect(screen.getByRole("button",{name:"选择实际评审准则"})).toBeEnabled();
 expect(screen.queryByRole("textbox",{name:"资产内容"})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"编辑资产"}));
 expect(screen.getByRole("heading",{name:"编辑与评审资产"})).toHaveFocus();
 expect(screen.getByRole("textbox",{name:"资产内容"})).toHaveValue("原始内容");
 expect(writes).toEqual([]);
});
it("marks a changed fixed version unknown instead of offering adoption or a new grant",async()=>{
 bridge.call.mockImplementation(async(op,p)=>op==="document_get"?dto(p.document_id,asset("adopted"),2):original(op,p));
 render(<CanonicalAiAssetsSpace {...props}/>);
 expect(await screen.findByText("状态未核对")).toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:"asset_saved · v1"}));
 expect(await screen.findByText("未打开该资产。请刷新列表后重试。")).toBeVisible();
 expect(screen.queryByRole("button",{name:"为当前已采用资产新建授权"})).not.toBeInTheDocument();
 expect(screen.queryByRole("region",{name:"固定版本只读内容与引用"})).not.toBeInTheDocument();
 expect(writes).toEqual([]);
});
it("distinguishes an unavailable queue from a genuinely empty one",async()=>{
 bridge.call.mockRejectedValueOnce(new Error("offline"));render(<CanonicalAiAssetsSpace {...props}/>);
 expect(await screen.findByRole("alert")).toHaveTextContent("资产列表读取失败");
 const recovery=screen.getByRole("group",{name:"读取与恢复资产列表"});
 expect(within(recovery).getByRole("alert")).toHaveTextContent("资产列表读取失败");
 expect(within(recovery).getByRole("button",{name:"查看诊断：资产列表读取失败"})).toBeVisible();
 expect(screen.queryByText("还没有已保存的资产")).not.toBeInTheDocument();
 docs.clear();fireEvent.click(within(recovery).getByRole("button",{name:"刷新资产"}));
 expect(await screen.findByText("还没有已保存的资产")).toBeVisible();
 expect(writes).toEqual([]);
});

it("places the adopted version's own grant action before its metadata and opens an unissued draft",async()=>{
 docs.set("asset_saved",dto("asset_saved",{...asset("adopted"),purpose:"固定版本的用途"}));render(<CanonicalAiAssetsSpace {...props}/>);
 expect(screen.queryByRole("button",{name:"为当前已采用资产新建授权"})).not.toBeInTheDocument();
 fireEvent.click(await screen.findByRole("button",{name:"asset_saved · v1"}));
 const grant=await screen.findByRole("button",{name:"为当前已采用资产新建授权"});
 expect(within(screen.getByRole("region",{name:"固定版本与下一步"})).getByRole("button",{name:grant.textContent!})).toBe(grant);
 expect(grant.compareDocumentPosition(screen.getByText("固定版本的用途"))&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 fireEvent.click(grant);
 expect(screen.getByRole("textbox",{name:"使用用途"})).toHaveFocus();
 expect(screen.getByText("授权草稿，尚未生效。")).toBeVisible();
 expect(grant).toBeDisabled();expect(writes).toEqual([]);
});
it("keeps the editor ahead of the queue and blocks a return with unsaved content",async()=>{
 render(<CanonicalAiAssetsSpace {...props}/>);await open();
 const editor=screen.getByRole("region",{name:"资产编辑与历史"}),queue=screen.getByRole("region",{name:"已保存资产与评审队列"});
 expect(editor.compareDocumentPosition(queue)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 const inspector=screen.getByRole("region",{name:"固定版本与下一步"}).closest<HTMLElement>(".tide-ai-asset-inspector")!;
 inspector.scrollTop=53;
 fireEvent.click(within(editor).getByRole("button",{name:"返回资产队列"}));
 expect(screen.queryByRole("region",{name:"资产编辑与历史"})).not.toBeInTheDocument();
 expect(inspector.scrollTop).toBe(0);
 expect(screen.getByRole("heading",{name:"《asset_saved》 · v1"})).toHaveFocus();
 await open();fireEvent.change(screen.getByLabelText("资产内容"),{target:{value:"不能丢的草稿"}});
 inspector.scrollTop=37;
 fireEvent.click(within(editor).getByRole("button",{name:"返回资产队列"}));
 expect(screen.getByText("请先保存或取消当前编辑。")).toBeVisible();
 expect(inspector.scrollTop).toBe(37);
 expect(screen.getByLabelText("资产内容")).toHaveValue("不能丢的草稿");expect(writes).toEqual([]);
});

it("ordinary discard keeps a new experience draft on cancel, then releases it without creating an asset",async()=>{
 render(<CanonicalAiAssetsSpace {...props}/>);
 const create=await screen.findByRole("button",{name:"新建资产候选"});
 fireEvent.click(create);
 fireEvent.change(screen.getByLabelText("资产类型"),{target:{value:"experience"}});
 fireEvent.change(screen.getByLabelText("资产内容"),{target:{value:"本次经验待考虑"}});
 fireEvent.change(screen.getByLabelText("资产用途"),{target:{value:"试用目的"}});
 const discard=screen.getByRole("button",{name:"放弃本次未保存修改"});
 discard.focus();fireEvent.click(discard);
 let dialog=await screen.findByRole("alertdialog",{name:"放弃本次未保存修改？"});
 expect(within(dialog).getByText("仅放弃这个尚未保存的候选，不会删除已保存资产。")).toBeVisible();
 expect(within(dialog).getByRole("button",{name:"继续编辑"})).toHaveFocus();
 fireEvent.click(within(dialog).getByRole("button",{name:"继续编辑"}));
 await waitFor(()=>expect(discard).toHaveFocus());
 expect(screen.getByLabelText("资产类型")).toHaveValue("experience");
 expect(screen.getByLabelText("资产内容")).toHaveValue("本次经验待考虑");
 expect(screen.getByLabelText("资产用途")).toHaveValue("试用目的");
 expect(writes).toEqual([]);
 fireEvent.click(discard);dialog=await screen.findByRole("alertdialog");
 fireEvent.click(within(dialog).getByRole("button",{name:"确认放弃"}));
 await waitFor(()=>expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
 await waitFor(()=>expect(create).toHaveFocus());
 expect(screen.queryByRole("region",{name:"资产编辑与历史"})).not.toBeInTheDocument();
 expect(screen.getByText("已放弃未保存候选。")).toBeVisible();
 expect(docs.size).toBe(1);expect(writes).toEqual([]);
 fireEvent.click(create);
 expect(screen.getByLabelText("资产类型")).toHaveValue("memory");
 expect(screen.getByLabelText("资产内容")).toHaveValue("");
 expect(screen.getByLabelText("资产用途")).toHaveValue("");
});

it("ordinary discard restores the exact saved candidate envelope, version and original text without writing",async()=>{
 const saved=structuredClone(docs.get("asset_saved")!);
 render(<CanonicalAiAssetsSpace {...props}/>);await open();
 fireEvent.change(screen.getByLabelText("资产内容"),{target:{value:"只在编辑中的经验"}});
 fireEvent.change(screen.getByLabelText("资产用途"),{target:{value:"不保存的新用途"}});
 fireEvent.click(screen.getByRole("button",{name:"放弃本次未保存修改"}));
 const dialog=await screen.findByRole("alertdialog");
 expect(within(dialog).getByText("仅放弃尚未保存的编辑，已保存版本及历史不变。")).toBeVisible();
 fireEvent.click(within(dialog).getByRole("button",{name:"确认放弃"}));
 await waitFor(()=>expect(screen.getByRole("heading",{name:"《asset_saved》 · v1"})).toHaveFocus());
 expect(screen.getByText("已放弃未保存修改，已保存版本不变。")).toBeVisible();
 expect(screen.queryByRole("region",{name:"资产编辑与历史"})).not.toBeInTheDocument();
 expect(docs.get("asset_saved")).toEqual(saved);expect(writes).toEqual([]);
 fireEvent.click(screen.getByRole("button",{name:"编辑资产"}));
 expect(screen.getByLabelText("资产内容")).toHaveValue("原始内容");
 expect(screen.getByLabelText("资产用途")).toHaveValue("");
 fireEvent.change(screen.getByLabelText("资产用途"),{target:{value:"后来明确保存的用途"}});
 fireEvent.click(screen.getByRole("button",{name:"保存资产候选"}));
 await screen.findByText("已保存并核对资产。");
 expect(writes).toHaveLength(1);expect(writes[0].body.expected_version).toBe(1);
 expect(writes[0].body.editor_json).toEqual({...(saved.editor_json as J),attrs:{...(saved.editor_json as J).attrs,archeaxis_ai_asset:{...asset(),purpose:"后来明确保存的用途"}}});
});

it("ordinary discard never abandons a pending or unacknowledged save and keeps original retry identity",async()=>{
 let release!:()=>void;
 bridge.call.mockImplementation(async(op,p)=>{
   if(op==="document_create"&&!release){
     await new Promise<void>(resolve=>{release=resolve;});
     await original(op,p);throw new Error("lost ACK for original candidate");
   }
   return original(op,p);
 });
 render(<CanonicalAiAssetsSpace {...props}/>);
 fireEvent.click(screen.getByRole("button",{name:"新建资产候选"}));
 fireEvent.change(screen.getByLabelText("资产内容"),{target:{value:"待核对的提交"}});
 fireEvent.click(screen.getByRole("button",{name:"保存资产候选"}));
 await waitFor(()=>expect(release).toBeTypeOf("function"));
 expect(screen.getByRole("button",{name:"放弃本次未保存修改"})).toBeDisabled();
 fireEvent.click(screen.getByRole("button",{name:"放弃本次未保存修改"}));
 expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
 release();
 await screen.findByRole("alert");
 fireEvent.change(screen.getByLabelText("资产内容"),{target:{value:"仍须保留的后续草稿"}});
 expect(screen.getByRole("button",{name:"放弃本次未保存修改"})).toBeDisabled();
 fireEvent.click(screen.getByRole("button",{name:"放弃本次未保存修改"}));
 expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
 expect(screen.getByLabelText("资产内容")).toHaveValue("仍须保留的后续草稿");
 expect(writes).toHaveLength(1);
 fireEvent.click(screen.getByRole("button",{name:"重试原资产保存"}));
 await screen.findByText("已确认提交版本，后续草稿已保留。");
 expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);
 expect(screen.getByLabelText("资产内容")).toHaveValue("仍须保留的后续草稿");
 expect(screen.getByRole("button",{name:"放弃本次未保存修改"})).toBeEnabled();
});

it("ordinary discard does not let a newer draft or unapplied transient input be silently discarded",async()=>{
 render(<CanonicalAiAssetsSpace {...props}/>);await open();
 fireEvent.change(screen.getByLabelText("资产内容"),{target:{value:"编辑一"}});
 fireEvent.click(screen.getByText("高级：结构化内容与完整引用"));
 fireEvent.click(screen.getByRole("button",{name:"编辑结构化内容"}));
 expect(screen.getByRole("button",{name:"放弃本次未保存修改"})).toBeDisabled();
 fireEvent.click(screen.getByRole("button",{name:"取消结构化编辑"}));
 const textarea=screen.getByLabelText("资产内容");
 fireEvent.click(screen.getByRole("button",{name:"放弃本次未保存修改"}));
 const dialog=await screen.findByRole("alertdialog");
 // Synthetic cross-event change while the modal is open simulates a stale confirmation.
 fireEvent.change(textarea,{target:{value:"编辑二"}});
 fireEvent.click(within(dialog).getByRole("button",{name:"确认放弃"}));
 await waitFor(()=>expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
 expect(screen.getByText("当前操作或草稿已变化，未放弃任何修改。")).toBeVisible();
 expect(screen.getByLabelText("资产内容")).toHaveValue("编辑二");
 expect(writes).toEqual([]);
});

it("restores a usable queue trigger after closing the unsaved but untouched new candidate",async()=>{
 render(<CanonicalAiAssetsSpace {...props}/>);
 const create=await screen.findByRole("button",{name:"新建资产候选"});
 create.focus();fireEvent.click(create);
 const editor=screen.getByRole("region",{name:"资产编辑与历史"});
 const back=within(editor).getByRole("button",{name:"返回资产队列"});
 back.focus();fireEvent.click(back);
 expect(screen.queryByRole("region",{name:"资产编辑与历史"})).not.toBeInTheDocument();
 expect(screen.getByRole("button",{name:"新建资产候选"})).toHaveFocus();
 expect(writes).toEqual([]);
});
it("reads saved asset content and exact source and scope references without entering an editor or writing",async()=>{
 const provenance=[{kind:"source" as const,source_id:"original_saved",sha256:"b".repeat(64)},{kind:"document" as const,document_id:"evidence_saved",version:2,block_id:"fixed_block"},{kind:"knowledge" as const,knowledge_id:"third_saved"}];
 const scope=[{kind:"document" as const,document_id:"scope_saved",version:3,block_id:null}];
 const long="固定正文甲".repeat(60);
 docs.set("asset_saved",dto("asset_saved",{...asset(),content:long,provenance,scope}));
 const openReference=vi.fn();
 render(<CanonicalAiAssetsSpace {...props} onOpenReference={openReference}/>);
 fireEvent.click(await screen.findByRole("button",{name:"asset_saved · v1"}));
 const reading=await screen.findByRole("region",{name:"固定版本只读内容与引用"});
 expect(within(reading).getByText("内容预览（前 160 字）：" + Array.from(long).slice(0,160).join(""))).toBeVisible();
 expect(within(reading).getByText("实际来源 · 3 项固定引用")).toBeVisible();
 expect(within(reading).getByText("适用范围 · 1 项固定引用")).toBeVisible();
 fireEvent.click(within(reading).getByRole("button",{name:"查看实际来源 1 · 原件"}));
 fireEvent.click(within(reading).getByRole("button",{name:"查看实际来源 2 · 文档 v2"}));
 fireEvent.click(within(reading).getByRole("button",{name:/^查看适用范围 1 · 文档 v3/}));
 expect(openReference.mock.calls).toEqual([[provenance[0]],[provenance[1]],[scope[0]]]);
 fireEvent.click(within(reading).getByText("查看固定版本完整内容"));
 expect(within(reading).getByLabelText("固定版本完整内容")).toHaveTextContent(long);
 fireEvent.click(within(reading).getByText("查看其余 1 项实际来源"));
 fireEvent.click(await within(reading).findByRole("button",{name:"查看实际来源 3 · 知识"}));
 expect(openReference).toHaveBeenLastCalledWith(provenance[2]);
 expect(screen.queryByRole("textbox",{name:"资产内容"})).not.toBeInTheDocument();
 expect(writes).toEqual([]);
 expect(props.packetCommand).not.toHaveBeenCalled();
});
it("keeps the saved reading content and facts immutable while a separate draft is edited",async()=>{
 docs.set("asset_saved",dto("asset_saved",{...asset(),purpose:"已经保存的用途"}));
 render(<CanonicalAiAssetsSpace {...props}/>);
 await open();
 const reading=screen.getByRole("region",{name:"固定版本只读内容与引用"});
 fireEvent.change(screen.getByLabelText("资产内容"),{target:{value:"完全不同的未保存草稿"}});
 fireEvent.change(screen.getByLabelText("资产用途"),{target:{value:"草稿用途"}});
 expect(within(reading).getByText("原始内容")).toBeVisible();
 expect(within(reading).getByText("下方为已保存版本，未保存的编辑不会覆盖其内容和引用。")).toBeVisible();
 const fixed=screen.getByRole("region",{name:"固定版本与下一步"});
 expect(within(fixed).getByText("已经保存的用途")).toBeVisible();
 expect(within(fixed).queryByText("草稿用途")).toBeNull();
 expect(writes).toEqual([]);
});

it("keeps an opened authorization and exact selected asset together, including an empty draft",async()=>{
 docs.set("asset_saved",dto("asset_saved",asset("adopted"),2));
 docs.set("asset_other",dto("asset_other",asset("adopted"),3));
 render(<CanonicalAiAssetsSpace {...props}/>);
 fireEvent.click(await screen.findByRole("button",{name:"asset_saved · v2"}));
 const trigger=await screen.findByRole("button",{name:"为当前已采用资产新建授权"});
 const inspector=screen.getByRole("region",{name:"固定版本与下一步"});
 expect(within(inspector).getByText("适用范围（记录）：尚未核对固定版授权")).toBeVisible();
 expect(within(inspector).getByText("下一步：选择已保存授权或另行明确授权")).toBeVisible();
 fireEvent.click(trigger);
 expect(within(inspector).getByText("适用范围（记录）：授权草稿尚未生效")).toBeVisible();
 const other=await screen.findByRole("button",{name:"asset_other · v3"});
 const fixed=screen.getByRole("region",{name:"固定版本与下一步"});
 const grant=screen.getByRole("region",{name:"固定版授权"});
 const before=bridge.call.mock.calls.filter(([op,p])=>op==="document_get"&&p.document_id==="asset_other").length;
 fireEvent.click(other);
 expect(within(fixed).getByRole("heading",{name:"《asset_saved》 · v2"})).toBeVisible();
 expect(screen.getByText("请先取消或保存当前授权草稿，或核对待处理的授权操作。当前固定资产保留。")).toBeVisible();
 expect(within(grant).getByLabelText("使用用途")).toHaveValue("");
 expect(grant).toHaveFocus();
 fireEvent.change(within(grant).getByLabelText("使用用途"),{target:{value:"仅 A 授权草稿"}});
 fireEvent.change(within(grant).getByLabelText("使用授权依据"),{target:{value:"固定 A"}});
 fireEvent.click(other);fireEvent.click(screen.getByRole("button",{name:"新建资产候选"}));
 expect(within(grant).getByLabelText("使用用途")).toHaveValue("仅 A 授权草稿");
 expect(within(grant).getByLabelText("使用授权依据")).toHaveValue("固定 A");
 expect(within(grant).getByText("授权绑定：asset_saved · v2")).toBeVisible();
 fireEvent.click(within(grant).getByText("固定身份与技术详情"));
 expect(within(grant).getByText("授权绑定：asset_saved · v2 · aaaaaaaaaa")).toBeVisible();
 expect(within(fixed).getByRole("heading",{name:"《asset_saved》 · v2"})).toBeVisible();
 expect(bridge.call.mock.calls.filter(([op,p])=>op==="document_get"&&p.document_id==="asset_other")).toHaveLength(before);
 expect(writes).toEqual([]);
 fireEvent.click(screen.getByRole("button",{name:"取消授权草稿"}));
 await waitFor(()=>expect(trigger).toHaveFocus());
 expect(screen.queryByText("请先取消或保存当前授权草稿，或核对待处理的授权操作。当前固定资产保留。")).not.toBeInTheDocument();
 fireEvent.click(other);
 await screen.findByRole("heading",{name:"《asset_other》 · v3"});
 expect(screen.queryByLabelText("使用用途")).not.toBeInTheDocument();
 expect(writes).toEqual([]);
});
it("keeps an uncertain authorization write pinned and does not permit asset switching or discard",async()=>{
 docs.set("asset_saved",dto("asset_saved",asset("adopted"),2));
 docs.set("asset_other",dto("asset_other",asset("adopted"),3));
 bridge.call.mockImplementation(async(op,p)=>{if(op==="document_create")throw new Error("lost authorization ACK");return original(op,p);});
 render(<CanonicalAiAssetsSpace {...props}/>);
 fireEvent.click(await screen.findByRole("button",{name:"asset_saved · v2"}));
 fireEvent.click(await screen.findByRole("button",{name:"为当前已采用资产新建授权"}));
 fireEvent.change(screen.getByLabelText("使用用途"),{target:{value:"仅 A"}});
 fireEvent.change(screen.getByLabelText("使用授权依据"),{target:{value:"固定 A"}});
 fireEvent.click(screen.getByRole("button",{name:"明确授权手工包"}));
 await screen.findByText("授权保存待核对，未自动重试。");
 expect(screen.queryByRole("button",{name:"取消授权草稿"})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"asset_other · v3"}));
 expect(screen.getByRole("heading",{name:"《asset_saved》 · v2"})).toBeVisible();
 expect(screen.getByRole("button",{name:"核对原保存结果"})).toBeVisible();
 expect(screen.getByLabelText("使用用途")).toHaveValue("仅 A");
 expect(screen.getByText("授权绑定：asset_saved · v2")).toBeVisible();
 fireEvent.click(screen.getByText("固定身份与技术详情"));
 expect(screen.getByText("授权绑定：asset_saved · v2 · aaaaaaaaaa")).toBeVisible();
});

it("R460 exact source metadata becomes a human label without claiming reviewed content or changing pins",async()=>{
 const source={kind:"source" as const,source_id:"source_fixed",sha256:"b".repeat(64)},wrong={kind:"source" as const,source_id:"source_wrong",sha256:"c".repeat(64)};
 docs.set("asset_saved",dto("asset_saved",{...asset(),provenance:[source,wrong]}));
 bridge.call.mockImplementation(async(op,p)=>op==="source_get"?{source_id:p.source_id,sha256:"b".repeat(64),source_revision:"b".repeat(64),original_name:p.source_id==="source_fixed"?"真实潮位原件.tsv":"不能显示的错名.tsv",imported_at:"2026-01-01T00:00:00Z"}:original(op,p));
 const openReference=vi.fn();
 render(<CanonicalAiAssetsSpace {...props} onOpenReference={openReference}/>);
 fireEvent.click(await screen.findByRole("button",{name:"asset_saved · v1"}));
 const named=await screen.findByRole("button",{name:"查看实际来源 1 · 原件 · 真实潮位原件.tsv"});
 expect(within(named).getByText("真实潮位原件.tsv")).toBeVisible();
 expect(within(named).getByText("原件",{exact:true})).toBeVisible();
 expect(named.querySelector("[data-aaos-icon=Source]")).not.toBeNull();
 await screen.findByText("引用暂时无法核对，未替换");
 expect(screen.queryByText(/不能显示的错名/)).toBeNull();
 expect(screen.getByText("引用身份已匹配 · 正文待人工核对")).toBeVisible();
 const identity=screen.getAllByText("固定引用身份")[0];expect(identity.closest("details")).not.toHaveAttribute("open");
 fireEvent.click(identity);expect(screen.getByText("source_fixed · 指纹 "+source.sha256)).toBeVisible();
 fireEvent.click(named);expect(openReference).toHaveBeenCalledWith(source);
 expect(writes).toEqual([]);expect(props.packetCommand).not.toHaveBeenCalled();
});

it("keeps same-named matched fixed source and scope references visibly numbered and opens each exact identity",async()=>{
 const first={kind:"source" as const,source_id:"source_a",sha256:"b".repeat(64)};
 const second={kind:"source" as const,source_id:"source_b",sha256:"c".repeat(64)};
 docs.set("asset_saved",dto("asset_saved",{...asset(),provenance:[first,second],scope:[second,first]}));
 bridge.call.mockImplementation(async(op,p)=>{
  if(op==="source_get"){
   const fixed=p.source_id===first.source_id?first:second;
   return {source_id:fixed.source_id,sha256:fixed.sha256,source_revision:fixed.sha256,original_name:"同名潮位.tsv",imported_at:"2026-01-01T00:00:00Z"};
  }
  return original(op,p);
 });
 const openReference=vi.fn();
 render(<CanonicalAiAssetsSpace {...props} onOpenReference={openReference}/>);
 fireEvent.click(await screen.findByRole("button",{name:"asset_saved · v1"}));
 const reading=await screen.findByRole("region",{name:"固定版本只读内容与引用"});
 for(const [label,refs] of [["实际来源",[first,second]],["适用范围",[second,first]]] as const){
  for(const [index,ref] of refs.entries()){
   const button=await within(reading).findByRole("button",{name:`查看${label} ${index+1} · 原件 · 同名潮位.tsv`});
   expect(within(button).getByText(String(index+1),{exact:true})).toBeVisible();
   expect(within(button).getByText("同名潮位.tsv")).toBeVisible();
   expect(within(button).getByText("原件",{exact:true})).toBeVisible();
   expect(button).not.toHaveTextContent(ref.sha256);expect(button).not.toHaveTextContent(ref.source_id);
   fireEvent.click(button);expect(openReference).toHaveBeenLastCalledWith(ref);
  }
 }
 expect(openReference.mock.calls).toEqual([[first],[second],[second],[first]]);
 expect(writes).toEqual([]);expect(props.packetCommand).not.toHaveBeenCalled();
});

it("mounts the shared command row inside the real left glass peer before its independent scroll, never a third peer",async()=>{
 const action=vi.fn();
 render(<CanonicalAiAssetsSpace {...props} workspaceHeader={<div data-sideglass-compact-header="toolbar"><h2>可复用知识资产</h2><button onClick={action}>授权上下文</button></div>}/>);
 const heading=screen.getByRole("heading",{name:"可复用知识资产"});
 const peer=heading.closest(".tide-ai-asset-main")!;
 expect(peer).toHaveAttribute("data-glass-surface","pane");
 expect(heading.parentElement?.parentElement).toBe(peer);
 const leftScroll=screen.getByRole("region",{name:"资产与评审滚动区域"});
 const rightScroll=screen.getByRole("region",{name:"固定版本与授权滚动区域"});
 expect(heading.parentElement?.nextElementSibling).toBe(leftScroll);
 expect(peer).not.toContainElement(rightScroll);
 expect(rightScroll.parentElement).toHaveAttribute("data-glass-surface","pane");
 expect(peer.parentElement?.querySelectorAll(':scope > [data-glass-surface="pane"]')).toHaveLength(2);
 fireEvent.click(screen.getByRole("button",{name:"授权上下文"}));expect(action).toHaveBeenCalledTimes(1);
 await waitFor(()=>expect(screen.getByRole("button",{name:"刷新资产"})).toBeEnabled());
 expect(writes).toHaveLength(0);
});

import {futureHostFixture,HOST_FIXTURE_SCOPE} from "../test/futureHostFixture";
it("future asset seam binds only the exact saved selected asset, never editing draft or authorization",async()=>{
 const h=await futureHostFixture();render(h.wrap(<CanonicalAiAssetsSpace {...props} futureHostActive/>));
 await open();
 const recent=h.spy.mock.calls.slice(-2);
 expect(recent.map(([id])=>id)).toEqual(["ai.memoryAdapter","ai.scopeConflictInspector"]);
 expect(recent.every(([,c])=>c.object?.id==="asset_saved"&&c.object.version.state==="fixed"&&c.objectScope?.workspaceId===HOST_FIXTURE_SCOPE.workspaceId&&c.permission.state==="not-read")).toBe(true);
 expect(h.spy.mock.results.slice(-2).every(r=>r.value?.authorized===false&&r.value?.renderSlot===false)).toBe(true);
 h.spy.mockClear();fireEvent.change(screen.getByLabelText("资产用途"),{target:{value:"没有保存的用途"}});
 expect(h.spy).not.toHaveBeenCalled();expect(writes).toHaveLength(0);expect(props.packetCommand).not.toHaveBeenCalled();expect(h.call).toHaveBeenCalledTimes(1);
});

it("presents a fixed historical asset as business content, separately from current rights, without writes or eager reference reads",async()=>{
  const oldSource={kind:"source" as const,source_id:"source_history",sha256:"b".repeat(64)};
  const oldScope={kind:"document" as const,document_id:"scope_history",version:3,block_id:null};
  const member={document_id:"member_history",version:2,content_sha256:"d".repeat(64)};
  const conflict={document_id:"conflict_history",version:1,content_sha256:"e".repeat(64)};
  const oldText="历史正文甲".repeat(90)+"尾部可读取";
  const previous:AiAsset={...asset("adopted"),kind:"knowledge_package",content:oldText,purpose:"旧版有效的用途描述",
    provenance:[oldSource],scope:[oldScope],members:[member],conflicts:[conflict],
    review:{asset:{document_id:"asset_saved",version:1,content_sha256:"b".repeat(64)},
      rubric:{document_id:"rubric_history",version:1,content_sha256:"d".repeat(64)},
      reviewer:"历史评审人",basis:"历史人工依据",outcome:"passed",
      judgments:[{criterion_id:"fidelity",outcome:"passed",basis:"历史已核对"}]}};
  const latest:AiAsset={...asset("withdrawn"),content:"当前已撤回正文",purpose:"当前用途"};
  expect(parseAiAsset(previous)).not.toBeNull();expect(parseAiAsset(latest)).not.toBeNull();
  docs.set("asset_saved",{...dto("asset_saved",latest,2),content_sha256:"c".repeat(64)});
  bridge.call.mockImplementation(async(op,p)=>op==="document_version"?{...dto(p.document_id,previous,p.version),content_sha256:"b".repeat(64)}:original(op,p));
  const openReference=vi.fn(),packetCommand=vi.fn();
  render(<CanonicalAiAssetsSpace {...props} parseAsset={parseAiAsset} onOpenReference={openReference} packetCommand={packetCommand}/>);
  fireEvent.click(await screen.findByRole("button",{name:"asset_saved · v2"}));
  const history=await screen.findByRole("region",{name:"资产历史版本"});
  fireEvent.click(within(history).getByRole("button",{name:"只读查看第 1 版"}));
  const read=await within(history).findByRole("region",{name:"历史资产只读检视"});
  expect(within(read).getByText("历史 v1 只读")).toBeVisible();
  expect(within(read).getByText("旧版有效的用途描述")).toBeVisible();
  expect(within(read).getByText("已采用")).toBeVisible();
  expect(within(read).getByLabelText("历史资产完整正文")).toHaveTextContent(oldText);
  expect(read.closest('[data-business-scroll-owner="ai-asset-pane"]')).toBe(screen.getByRole("region",{name:"固定版本与授权滚动区域"}));
  expect(within(read).getByText("历史来源 · 1 项固定引用")).toBeVisible();
  expect(within(read).getByText("历史适用范围 · 1 项固定引用")).toBeVisible();
  expect(within(read).getByText("历史知识包成员 · 1 项")).toBeVisible();
  expect(within(read).getByText("历史冲突版本 · 1 项")).toBeVisible();
  expect(within(read).getByText(/不代表当前采用、引用可用或使用授权/)).toBeVisible();
  fireEvent.click(within(read).getByText("此版本保存的人工评审"));
  expect(within(read).getByText("历史人工依据")).toBeVisible();
  expect(screen.getByText("这个版本不能再用于新任务；旧版本与历史仍可查。")).toBeVisible();
  expect(within(read).queryByRole("button",{name:/明确采用|撤回资产|授权资产|生成手工包/})).not.toBeInTheDocument();
  expect(openReference).not.toHaveBeenCalled();
  expect(bridge.call.mock.calls.filter(([op])=>["source_get","knowledge_get","document_package_export","ai_asset_packet"].includes(op))).toEqual([]);
  fireEvent.click(within(read).getByRole("button",{name:"查看历史来源 1"}));
  expect(openReference.mock.calls).toEqual([[oldSource]]);
  fireEvent.click(within(history).getByRole("button",{name:"关闭历史检视"}));
  expect(within(history).queryByRole("region",{name:"历史资产只读检视"})).not.toBeInTheDocument();
  expect(within(history).getByRole("heading",{name:"资产历史版本"})).toHaveFocus();
  expect(writes).toEqual([]);expect(packetCommand).not.toHaveBeenCalled();
});

it("retains the last verified historical view on a mismatched version and does not publish a late response after asset switch",async()=>{
  const old={...asset(),content:"已核对历史全文",purpose:"已核对历史用途"};
  docs.set("asset_saved",{...dto("asset_saved",{...asset(),content:"当前三版"},3),content_sha256:"c".repeat(64)});
  docs.set("asset_other",{...dto("asset_other",{...asset(),content:"另一资产"},2),content_sha256:"d".repeat(64)});
  let finish!:(v:unknown)=>void;
  let pending=false;
  bridge.call.mockImplementation(async(op,p)=>{
    if(op!=="document_version")return original(op,p);
    if(pending)return new Promise(r=>finish=r);
    if(p.version===2)return dto("wrong_asset",{...asset(),content:"禁止显示的错身份"},2);
    return {...dto(p.document_id,old,p.version),content_sha256:"b".repeat(64)};
  });
  render(<CanonicalAiAssetsSpace {...props} parseAsset={parseAiAsset}/>);
  fireEvent.click(await screen.findByRole("button",{name:"asset_saved · v3"}));
  const history=await screen.findByRole("region",{name:"资产历史版本"});
  fireEvent.click(within(history).getByRole("button",{name:"只读查看第 1 版"}));
  await within(history).findByText("已核对历史全文");
  fireEvent.click(within(history).getByRole("button",{name:"只读查看第 2 版"}));
  await within(history).findByRole("alert");
  expect(within(history).getByText("已核对历史全文")).toBeVisible();
  expect(within(history).queryByText("禁止显示的错身份")).not.toBeInTheDocument();
  pending=true;fireEvent.click(within(history).getByRole("button",{name:"只读查看第 2 版"}));
  await within(history).findByText("正在读取第 2 版…");
  fireEvent.click(await screen.findByRole("button",{name:"asset_other · v2"}));
  await screen.findByText("《asset_other》 · v2");
  finish(dto("asset_saved",{...asset(),content:"禁止跨对象发布的旧回执"},2));
  await waitFor(()=>expect(screen.getByRole("region",{name:"固定版本只读内容与引用"})).toHaveTextContent("另一资产"));
  expect(screen.queryByText("禁止跨对象发布的旧回执")).not.toBeInTheDocument();
  expect(screen.queryByRole("region",{name:"历史资产只读检视"})).not.toBeInTheDocument();
  expect(writes).toEqual([]);
});

it("does not attach a rubric replaced since opening the fixed-version selector",async()=>{
 const state=installReviewPicker();
 render(<CanonicalAiAssetsSpace {...props}/>);await open();
 fireEvent.click(screen.getByRole("button",{name:"选择实际评审准则"}));
 fireEvent.click(screen.getByRole("button",{name:"浏览评测准则"}));
 await screen.findByRole("option",{name:"实际评审 · 第 3 版"});
 state.rubric=reviewRubric(4);
 fireEvent.change(screen.getByLabelText("选择准则"),{target:{value:"rubric"}});
 expect(await screen.findByRole("alert")).toHaveTextContent("评测准则版本已变化");
 expect(screen.queryByRole("button",{name:"使用此准则版本"})).toBeNull();
 expect(screen.queryByLabelText("评审人")).toBeNull();
 expect(bridge.call.mock.calls.some(([op])=>op==="documents_list")).toBe(false);
});

it("prioritizes asset content and keeps expiry risk visible without showing unavailable membership",async()=>{
  docs.set("asset_saved",dto("asset_saved",{...asset(),expires_at:0}));
  render(<CanonicalAiAssetsSpace {...props}/>);await open();
  const content=screen.getByLabelText("资产内容");
  const expiry=screen.getByText(/^资产到期时间：.*已到期/);
  expect(expiry).toBeVisible();
  expect(content.compareDocumentPosition(expiry)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(expiry.closest("details")).not.toHaveAttribute("open");
  expect(screen.getByLabelText("资产到期时间（本地时间）")).not.toBeVisible();
  expect(screen.queryByRole("button",{name:"添加成员版本"})).not.toBeInTheDocument();
  fireEvent.click(expiry);
  expect(screen.getByLabelText("资产到期时间（本地时间）")).toBeVisible();
  expect(parseLocalExpiry((screen.getByLabelText("资产到期时间（本地时间）") as HTMLInputElement).value)).toBe(0);
  fireEvent.change(screen.getByLabelText("资产类型"),{target:{value:"knowledge_package"}});
  expect(screen.getByRole("button",{name:"添加成员版本"})).toBeVisible();
  expect(writes).toEqual([]);
});
it("keeps already saved member associations visible without offering inapplicable addition",async()=>{
  const legacy={...asset(),members:[{document_id:"member_saved",version:1,content_sha256:"b".repeat(64)}]};
  docs.set("asset_saved",dto("asset_saved",legacy));
  render(<CanonicalAiAssetsSpace {...props}/>);await open();
  expect(screen.getByRole("button",{name:"查看成员 1 · v1"})).toBeVisible();
  expect(screen.queryByRole("button",{name:"添加成员版本"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"移除成员 1"}));
  expect(screen.queryByRole("button",{name:"查看成员 1 · v1"})).not.toBeInTheDocument();
  expect(writes).toEqual([]);
});

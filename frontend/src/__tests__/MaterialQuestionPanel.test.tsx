import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {fireEvent,render,screen,waitFor,act,within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {createHash,webcrypto} from "node:crypto";
import type {MaterialContextRequestDto,MaterialContextResultDto,MaterialQuestionRequestDto} from "../api/generated/material-question";
import {materialPreviewFixture,materialAnswerFixture} from "./fixtures/materialReceipt";
import {MaterialQuestionPanel} from "../components/MaterialQuestionPanel";
const bridge=vi.hoisted(()=>({call:vi.fn(),configuration:{revision:0} as Record<string,unknown>}));vi.mock("../api/core",()=>({coreCommand:(op:string,p:unknown)=>op==="model_configuration_get"?Promise.resolve(bridge.configuration):bridge.call(op,p)}));
const material={kind:"document" as const,document_id:"doc_a",version:1,content_sha256:"a".repeat(64),block_id:null};
const previews=new Map<string,ReturnType<typeof materialPreviewFixture>>();
function previewFor(body:MaterialQuestionRequestDto,text="saved material"){
 const preview=materialPreviewFixture(body,text);
 previews.set(body.request_id,preview);
 return preview;
}
function journalFor(body:MaterialQuestionRequestDto,text="saved material"){
 return {schema:"archeaxis.material-question-journal/v1",plans:[previewFor(body,text).plan],limit:16,scope:"latest_requests_only"};
}
function answerFor(id:string,answer:string|null,reason:string|null=null,diagnostics?:unknown){
 return materialAnswerFixture(previews.get(id)!,answer,reason,diagnostics);
}
function pendingFor(id:string,state:"NOT_EXECUTED"|"RUNNING"|"UNKNOWN"){
 return {request_id:id,plan:previews.get(id)!.plan,execution_state:state,answer_published:false,provider_stop_state:"UNKNOWN"};
}
it.each(["accepted","refused","wrong-id","missing-ack"])("checks the exact material cancellation acknowledgment: %s",async mode=>{
 let finish!:(value:unknown)=>void;let running:Record<string,unknown>={};
 bridge.call.mockImplementation((op,p)=>{
  if(op==="material_question_cancel")return Promise.resolve({request_id:mode==="wrong-id"?"other":running.request_id,...(mode==="missing-ack"?{}:{cancel_requested:mode!=="refused"})});
  if(p.body.preview)return Promise.resolve(previewFor(p.body,"saved"));
  running=p.body;return new Promise(resolve=>{finish=resolve;});
 });
 render(<MaterialQuestionPanel material={material} text="saved"/>);fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"question"}});fireEvent.click(screen.getByText("预览材料提问"));await screen.findByText("确认发送本次提问");
 fireEvent.click(screen.getByText("确认发送本次提问"));fireEvent.click(await screen.findByText("取消材料提问"));
 await screen.findByText(mode==="accepted"?"取消已请求，等待实际回执；提供者停止状态未确认。":mode==="refused"?"该请求已不接受取消，请查询原请求终态。":"取消未确认；原请求仍保留，可重试取消或等待实际回执。");
 expect(bridge.call.mock.calls.find(c=>c[0]==="material_question_cancel")![1].body).toEqual({request_id:running.request_id});
 expect(bridge.call.mock.calls.filter(c=>c[0]==="material_question"&&!c[1].body.preview)).toHaveLength(1);
 await act(async()=>finish(answerFor(String(running.request_id),null,"material_question_cancelled")));
});
it.each(["reject","wrong-id","invalid-outcome"])("keeps recovered request locked when its status returns %s",async mode=>{
 const request={request_id:"saved_request",material,selection:null,question:"saved question",purpose:"learning",model:null,max_tokens:128,timeout_s:5,preview:false,confirmed_plan_sha256:null};let reads=0;
 bridge.call.mockImplementation(async(op,p)=>{
  expect(op).toBe("material_question_status");if(p.body.request_id===null)return journalFor(request);
  if(++reads===1){if(mode==="reject")throw Error("SYNTHETIC status unavailable");return {...answerFor(request.request_id,"unconfirmed answer"),request_id:mode==="wrong-id"?"other_request":request.request_id,outcome:mode==="invalid-outcome"?"invalid":"succeeded"};}
  return answerFor(request.request_id,"SYNTHETIC confirmed recovery");
 });
 render(<MaterialQuestionPanel material={material} text="saved material"/>);fireEvent.click(screen.getByText("恢复本版材料的上次提问"));await screen.findByText("材料请求历史未确认，当前输入保留。");
 expect(screen.getByLabelText("材料问题")).toHaveValue("saved question");expect(screen.getByLabelText("材料模型通道")).toBeDisabled();expect(screen.getByText("确认发送本次提问")).toBeDisabled();expect(screen.queryByText("unconfirmed answer")).toBeNull();
 fireEvent.click(screen.getByText("查询未确认材料请求"));await screen.findByText("SYNTHETIC confirmed recovery");expect(bridge.call.mock.calls.at(-1)?.[1].body).toEqual({request_id:request.request_id});expect(bridge.call.mock.calls.every(c=>c[0]==="material_question_status")).toBe(true);
});
beforeEach(()=>{vi.stubGlobal("crypto",webcrypto);bridge.call.mockReset();previews.clear();bridge.configuration={revision:0};});afterEach(()=>vi.unstubAllGlobals());

const digestText=(text:string)=>createHash("sha256").update(text).digest("hex");
function localRead({material,selection}:MaterialContextRequestDto,text:string):MaterialContextResultDto {
 const provenance=material.kind==="document"?{source_id:null,source_revision:null}:
  {source_id:material.source_id,source_revision:material.raw_sha256,job_id:material.job_id,transform_id:material.transform_id};
 return {schema:"archeaxis.material-context/v1",network_performed:false,text,proof:{material,selection,provenance,
  context_sha256:digestText(text),bytes:new TextEncoder().encode(text).length,authority:"unverified_material"}};
}
it("checks only original CRLF and emoji bytes locally without a question, model or permission",async()=>{
 const text="甲\r\n😀乙",quote="\r\n😀";
 const selection={start_utf16:1,end_utf16:5,quote_sha256:digestText(quote)};
 bridge.call.mockResolvedValue(localRead({material,selection},quote));
 render(<MaterialQuestionPanel material={material} text={text}/>);
 const area=screen.getByLabelText("材料问答选区") as HTMLTextAreaElement;
 area.setSelectionRange(1,4);fireEvent.select(area);
 expect(bridge.call).not.toHaveBeenCalled();
 fireEvent.click(screen.getByText("核对本次材料"));
 const body=await screen.findByLabelText("本次材料正文");
 expect(body.textContent).toBe(quote);
 expect(body).toHaveAttribute("tabindex","0");
 expect(bridge.call.mock.calls).toEqual([["material_context_prepare",{body:{material,selection}}]]);
 expect(screen.queryByText("确认发送本次提问")).toBeNull();
 area.setSelectionRange(0,1);fireEvent.select(area);
 expect(screen.queryByLabelText("本次材料正文")).toBeNull();
});

it("selects complete graphemes in both directions by keyboard without changing the pinned text",async()=>{
 const text="甲\r\n👩\u200d🔬e\u0301乙",quote="👩\u200d🔬e\u0301";
 render(<MaterialQuestionPanel material={material} text={text}/>);
 const area=screen.getByLabelText("材料问答选区") as HTMLTextAreaElement;
 area.focus();
 const press=(key:string,shiftKey=false,ctrlKey=false)=>{
  fireEvent.keyDown(area,{key,shiftKey,ctrlKey});fireEvent.keyUp(area,{key,shiftKey,ctrlKey});
 };
 press("End",false,true);press("ArrowLeft");press("ArrowLeft",true);press("ArrowLeft",true);
 expect([area.selectionStart,area.selectionEnd,area.selectionDirection]).toEqual([2,2+quote.length,"backward"]);
 expect(area.value.slice(area.selectionStart,area.selectionEnd)).toBe(quote);
 press("ArrowLeft");press("ArrowRight",true);press("ArrowRight",true);
 expect([area.selectionStart,area.selectionEnd,area.selectionDirection]).toEqual([2,2+quote.length,"forward"]);
 fireEvent.keyDown(area,{key:"ArrowRight",isComposing:true});
 expect(area.value.slice(area.selectionStart,area.selectionEnd)).toBe(quote);
 expect(bridge.call).not.toHaveBeenCalled();
 bridge.call.mockResolvedValue(localRead({material,selection:{start_utf16:3,end_utf16:3+quote.length,quote_sha256:digestText(quote)}},quote));
 fireEvent.click(screen.getByText("核对本次材料"));
 expect((await screen.findByLabelText("本次材料正文")).textContent).toBe(quote);
 expect(area.value).toBe(text.replace("\r\n","\n"));
});

it("checks the full pinned extraction and preserves an independently frozen question when collapsed",async()=>{
 const text="saved material";
 const transform={kind:"transform" as const,source_id:"src_a",raw_sha256:"a".repeat(64),job_id:"job_a",transform_id:2,transform_sha256:digestText(text)};
 bridge.call.mockImplementation(async(op,p)=>op==="material_context_prepare"?localRead(p.body,text):previewFor(p.body,text));
 render(<MaterialQuestionPanel material={transform} text={text}/>);
 fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"保留这个问题"}});
 fireEvent.click(screen.getByText("预览材料提问"));
 const confirm=await screen.findByText("确认发送本次提问");
 fireEvent.click(screen.getByText("核对本次材料"));
 expect(await screen.findByLabelText("本次材料正文")).toHaveTextContent(text);
 fireEvent.click(screen.getByText("收起本次材料"));
 expect(screen.queryByLabelText("本次材料正文")).toBeNull();
 expect(confirm).toBeEnabled();
 expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["material_question","material_context_prepare"]);
 expect(bridge.call.mock.calls[1][1]).toEqual({body:{material:transform,selection:null}});
});

it.each(["version","range","stop"])("discards a delayed material read after a change to %s",async(change)=>{
 let finish!:(result:unknown)=>void;
 bridge.call.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
 const view=render(<MaterialQuestionPanel material={material} text="原始全文"/>);
 fireEvent.click(screen.getByText("核对本次材料"));
 if(change==="version")view.rerender(<MaterialQuestionPanel material={{...material,version:2}} text="原始全文"/>);
 else if(change==="range"){
  const area=screen.getByLabelText("材料问答选区") as HTMLTextAreaElement;
  area.setSelectionRange(0,2);fireEvent.select(area);
 }else fireEvent.click(screen.getByText("停止等待"));
 await act(async()=>finish(localRead({material,selection:null},"原始全文")));
 expect(screen.queryByLabelText("本次材料正文")).toBeNull();
 expect(screen.getByText("核对本次材料")).toBeEnabled();
 expect(bridge.call).toHaveBeenCalledTimes(1);
});

it.each(["text","digest","bytes","selection","material","provenance","network"])("does not display mismatched %s from material readback",async(bad)=>{
 const result=localRead({material,selection:null},"正文");
 switch(bad){
  case "text":result.text="foreign response";break;
  case "digest":result.proof.context_sha256="0".repeat(64);break;
  case "bytes":result.proof.bytes++;break;
  case "selection":result.proof.selection={start_utf16:0,end_utf16:2,quote_sha256:digestText("正文")};break;
  case "material":result.proof.material={...material,version:2};break;
  case "provenance":result.proof.provenance={source_id:"src_b",source_revision:"b".repeat(64)};break;
 }
 bridge.call.mockResolvedValue(bad==="network"?{...result,network_performed:true}:result);
 render(<MaterialQuestionPanel material={material} documentSource={{source_id:null,source_revision:null}} text="正文"/>);
 fireEvent.click(screen.getByText("核对本次材料"));
 expect(await screen.findByRole("alert")).toHaveTextContent("未能核对本次材料");
 expect(screen.queryByLabelText("本次材料正文")).toBeNull();
 expect(screen.queryByText("foreign response")).toBeNull();
 expect(bridge.call).toHaveBeenCalledTimes(1);
});

it.each([["fast",1024],["deep",2048]] as const)("SYNTHETIC recovers %s no-final-answer through the exact bound budget and an explicitly previewed new request",async(lane,budget)=>{
 const base={endpoint:"http://127.0.0.1:1234/v1",protocol:"openai",model:"unrelated",credential_ref:null,max_tokens:512,timeout_s:120};
 const configuration={schema:"archeaxis.model-configuration/v1",workspace_id:"a".repeat(32),restore_epoch:"initial",revision:3,profiles:{unrelated:base,chosen:{...base,model:"qwen3.5-4b",max_tokens:budget}},bindings:[{purpose:"material",lane,profile_id:"chosen"},{purpose:"companion",lane:"fast",profile_id:"chosen"}]};
 bridge.configuration=configuration;
 bridge.call.mockImplementation(async(op,p)=>{
  if(op==="model_configuration_resolve"){
   const current=bridge.configuration as typeof configuration;
   return {schema:"archeaxis.resolved-model/v1",workspace_id:current.workspace_id,restore_epoch:current.restore_epoch,configuration_revision:current.revision,configuration_sha256:"c".repeat(64),purpose:"material",lane:p.body.lane,profile_id:"chosen",profile:structuredClone(current.profiles.chosen)};
  }
  if(op==="model_configuration_put"){bridge.configuration={...p.body.configuration,revision:4};return bridge.configuration;}
  if(p.body.preview)return previewFor(p.body);
  return p.body.max_tokens===budget?answerFor(p.body.request_id,null,"material_no_final_answer",{finish_reason:"length"}):answerFor(p.body.request_id,"SYNTHETIC recovered final answer");
 });
 const openSettings=vi.fn();render(<MaterialQuestionPanel material={material} text="saved material" onOpenModelSettings={openSettings}/>);
 fireEvent.change(screen.getByLabelText("材料模型通道"),{target:{value:lane}});fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"original question"}});fireEvent.click(screen.getByText("预览材料提问"));
 fireEvent.click(await screen.findByText("确认发送本次提问"));await screen.findByText(/模型在输出上限处停止/);
 const original=structuredClone(bridge.call.mock.calls.find(([op,p])=>op==="material_question"&&!p.body.preview)![1].body);
 fireEvent.click(screen.getByRole("button",{name:"前往模型与连接"}));
 expect(openSettings).toHaveBeenCalledTimes(1);
 expect(screen.queryByLabelText("最大输出 token")).toBeNull();
 expect(bridge.call.mock.calls.some(([op])=>op==="model_configuration_put")).toBe(false);
 // Simulate the user's independent successful settings save; the business page itself cannot save any model.
 bridge.configuration={...configuration,revision:4,profiles:{...configuration.profiles,chosen:{...configuration.profiles.chosen,max_tokens:4096}}};
 expect(screen.getByRole("region",{name:"原请求"})).toHaveTextContent(`最多 ${budget} token`);
 expect(screen.getByText("确认发送本次提问")).toBeDisabled();expect(screen.getByLabelText("材料问题")).toHaveValue("original question");
 expect(bridge.call.mock.calls.filter(([op,p])=>op==="material_question"&&!p.body.preview)).toHaveLength(1);
 expect(bridge.call.mock.calls.find(([op,p])=>op==="material_question"&&!p.body.preview)![1].body).toEqual(original);
 fireEvent.click(screen.getByText("预览材料提问"));await waitFor(()=>expect(screen.getByRole("region",{name:"待确认请求"})).toHaveTextContent("最多 4096 token"));
 expect(screen.queryByRole("region",{name:"当前材料模型输出预算"})).toBeNull();
 const next=bridge.call.mock.calls.filter(([op,p])=>op==="material_question"&&p.body.preview).at(-1)![1].body;
 expect(next.request_id).not.toBe(original.request_id);expect(next).toMatchObject({max_tokens:4096,model_configuration:{configuration_revision:4,lane,profile_id:"chosen"}});
 expect(bridge.call.mock.calls.filter(([op,p])=>op==="material_question"&&!p.body.preview)).toHaveLength(1);
 fireEvent.click(screen.getByText("确认发送本次提问"));await screen.findByText("SYNTHETIC recovered final answer");
 expect(bridge.call.mock.calls.filter(([op,p])=>op==="material_question"&&!p.body.preview)).toHaveLength(2);
});

it("SYNTHETIC opening the central settings never edits or replays a recovered request",async()=>{
 const profile={endpoint:"http://127.0.0.1:1234/v1",protocol:"openai",model:"existing",credential_ref:null,max_tokens:2048,timeout_s:120};
 bridge.configuration={schema:"archeaxis.model-configuration/v1",workspace_id:"a".repeat(32),restore_epoch:"initial",revision:1,profiles:{local:profile},bindings:[{purpose:"material",lane:"fast",profile_id:"local"}]};
 const request={request_id:"real-shape-failed",material,selection:null,question:"old question",purpose:"understand",model:"existing",max_tokens:2048,timeout_s:120,preview:false,confirmed_plan_sha256:null};
 bridge.call.mockImplementation(async(op,p)=>{expect(op).toBe("material_question_status");return p.body.request_id===null?journalFor(request):answerFor(request.request_id,null,"material_no_final_answer");});
 const openSettings=vi.fn();render(<MaterialQuestionPanel material={material} text="saved material" onOpenModelSettings={openSettings}/>);
 fireEvent.click(screen.getByRole("button",{name:"恢复本版材料的上次提问"}));
 fireEvent.click(await screen.findByRole("button",{name:"前往模型与连接"}));
 expect(openSettings).toHaveBeenCalledTimes(1);expect(screen.queryByLabelText("最大输出 token")).toBeNull();
 expect(screen.getByRole("region",{name:"原请求"})).toHaveTextContent("最多 2048 token");
 expect(bridge.call.mock.calls.every(([op])=>op==="material_question_status")).toBe(true);
});
it.each(["length","stop"])("explains a missing final answer with finish reason %s without retrying or exposing reasoning",async finishReason=>{
 bridge.call.mockImplementation(async(_op,p)=>p.body.preview
  ?previewFor(p.body)
  :answerFor(p.body.request_id,null,"material_no_final_answer",{finish_reason:finishReason,answer_source:"reasoning_content",max_tokens:2048,reasoning_content:"PRIVATE reasoning must stay absent"}));
 render(<MaterialQuestionPanel material={material} text="saved material"/>);
 fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"question"}});fireEvent.click(screen.getByText("预览材料提问"));
 fireEvent.click(await screen.findByText("确认发送本次提问"));
 await screen.findByText(finishReason==="length"
  ?"模型在输出上限处停止，未生成最终回答；可在模型设置调整预算后预览新请求。原请求保留，没有自动重试。"
  :"模型未返回最终回答；原请求与材料保留，没有自动重试。");
 expect(screen.queryByText("PRIVATE reasoning must stay absent")).toBeNull();
 expect(bridge.call.mock.calls.filter(([op,p])=>op==="material_question"&&!p.body.preview)).toHaveLength(1);
 expect(screen.getByText("预览材料提问")).toBeEnabled();
});
it("invalid text boundaries never change a question into full material or upload a preview",async()=>{
 const text="甲😀乙";
 render(<MaterialQuestionPanel material={material} text={text}/>);
 fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"检查选区"}});
 const area=screen.getByLabelText("材料问答选区") as HTMLTextAreaElement;
 area.setSelectionRange(1,2);fireEvent.select(area);
 expect(screen.getByRole("alert")).toHaveTextContent("请重新选择完整的文字");
 expect(screen.queryByText("提问范围 · 固定版本全文")).toBeNull();
 expect(screen.getByText("预览材料提问")).toBeDisabled();
 expect(screen.getByText("核对本次材料")).toBeDisabled();
 fireEvent.click(screen.getByText("预览材料提问"));
 expect(bridge.call).not.toHaveBeenCalled();
 area.setSelectionRange(1,3);fireEvent.select(area);
 expect(screen.getByText("提问范围 · 仅所选片段")).toBeVisible();
 expect(screen.getByText("预览材料提问")).toBeEnabled();
});
it("retains the original input and links a preparation error to diagnostics without showing it",async()=>{
 bridge.call.mockRejectedValueOnce(new Error("Synthetic /data/private/document.txt"));
 render(<MaterialQuestionPanel material={material} text="测试"/>);
 fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"未提交的问题"}});
 fireEvent.click(screen.getByText("预览材料提问"));
 const diagnostic=await screen.findByRole("button",{name:"查看诊断：材料提问准备失败"});
 expect(diagnostic).toBeEnabled();
 expect(screen.queryByText(/private|document\.txt/)).toBeNull();
 expect(screen.getByLabelText("材料问题")).toHaveValue("未提交的问题");
 expect(bridge.call).toHaveBeenCalledTimes(1);
 fireEvent.change(screen.getByLabelText("提问用途"),{target:{value:"修正用途"}});
 expect(screen.queryByText(/材料准备失败/)).toBeNull();
 expect(diagnostic).not.toBeInTheDocument();
});
it("does not preview or infer an unconfigured DEEP material request",async()=>{
 render(<MaterialQuestionPanel material={material} text="material"/>);fireEvent.change(screen.getByLabelText("材料模型通道"),{target:{value:"deep"}});fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"question"}});fireEvent.click(screen.getByText("预览材料提问"));await screen.findByText(/DEEP 尚未配置/);expect(bridge.call).not.toHaveBeenCalled();
});
it.each(["lost-response","invalid-receipt"])("retains a submitted %s request and only queries the original ID",async mode=>{
 let id="";
 bridge.call.mockImplementation(async(op,p)=>{
  if(op==="material_question_status")return answerFor(p.body.request_id,"SYNTHETIC recovered");
  if(p.body.preview)return previewFor(p.body,"material");
  id=p.body.request_id;if(mode==="lost-response")throw Error("SYNTHETIC lost acknowledgement");return {schema:"wrong",request_id:id};
 });
 render(<MaterialQuestionPanel material={material} text="material"/>);fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"question"}});fireEvent.click(screen.getByText("预览材料提问"));await screen.findByText("确认发送本次提问");fireEvent.click(screen.getByText("确认发送本次提问"));await screen.findByText("材料请求状态未确认，请查询原请求。");
 for(const label of ["材料问题","提问用途","材料模型通道","材料问答选区"])expect(screen.getByLabelText(label)).toBeDisabled();
 expect(screen.getByText("预览材料提问")).toBeDisabled();expect(screen.getByText("确认发送本次提问")).toBeDisabled();
 fireEvent.click(screen.getByText("查询未确认材料请求"));await screen.findByText("SYNTHETIC recovered");expect(bridge.call.mock.calls.filter(c=>c[0]==="material_question")).toHaveLength(2);expect(bridge.call.mock.calls.find(c=>c[0]==="material_question_status")![1].body).toEqual({request_id:id});expect(screen.getByLabelText("材料模型通道")).toBeEnabled();
});
it.each([1024,3072])("resolves the selected DEEP material lane with saved budget %i and freezes it across confirmation",async maxTokens=>{
 bridge.configuration={revision:3,workspace_id:"a".repeat(32),restore_epoch:"initial"};
 const resolved={workspace_id:"a".repeat(32),restore_epoch:"initial",schema:"archeaxis.resolved-model/v1",configuration_revision:3,configuration_sha256:"c".repeat(64),purpose:"material",lane:"deep",profile_id:"mtp",profile:{endpoint:"http://127.0.0.1:1234/v1",protocol:"openai",model:"aaos-deep-27b-mtp",credential_ref:null,max_tokens:maxTokens,timeout_s:120}};
 bridge.call.mockImplementation(async(op,p)=>op==="model_configuration_resolve"?resolved:p.body.preview?previewFor(p.body,"material"):answerFor(p.body.request_id,"SYNTHETIC DEEP"));
 render(<MaterialQuestionPanel material={material} text="material"/>);fireEvent.change(screen.getByLabelText("材料模型通道"),{target:{value:"deep"}});fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"question"}});fireEvent.click(screen.getByText("预览材料提问"));await screen.findByText("确认发送本次提问");
 expect(bridge.call.mock.calls.find(c=>c[0]==="model_configuration_resolve")![1].body).toEqual({purpose:"material",lane:"deep"});
 const preview=bridge.call.mock.calls.find(c=>c[0]==="material_question")![1].body;
 expect(preview).toMatchObject({model:"aaos-deep-27b-mtp",max_tokens:maxTokens,model_configuration:resolved});
 fireEvent.click(screen.getByText("确认发送本次提问"));await screen.findByText("SYNTHETIC DEEP");
 expect(bridge.call.mock.calls.filter(c=>c[0]==="model_configuration_resolve")).toHaveLength(1);
 expect(bridge.call.mock.calls.filter(c=>c[0]==="material_question")[1][1].body).toEqual({...preview,preview:false,confirmed_plan_sha256:previews.get(preview.request_id)!.plan_sha256});
 fireEvent.change(screen.getByLabelText("材料模型通道"),{target:{value:"fast"}});expect(screen.queryByText("确认发送本次提问")).toBeNull();
});
it("previews exact Unicode selection and executes only the explicitly confirmed frozen request",async()=>{
 bridge.call.mockImplementation(async(op,p)=>{expect(op).toBe("material_question");return p.body.preview?previewFor(p.body,"前缀原文😀后缀"):answerFor(p.body.request_id,"SIMULATED answer");});
 render(<MaterialQuestionPanel material={material} text="前缀原文😀后缀"/>);fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"解释选区"}});
 const area=screen.getByLabelText("材料问答选区") as HTMLTextAreaElement;area.setSelectionRange(2,6);fireEvent.select(area);fireEvent.click(screen.getByText("预览材料提问"));await screen.findByText("确认发送本次提问");expect(bridge.call).toHaveBeenCalledTimes(1);
 const preview=bridge.call.mock.calls[0][1].body;expect(preview.selection).toEqual({start_utf16:2,end_utf16:6,quote_sha256:Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",new TextEncoder().encode("原文😀")))).map(x=>x.toString(16).padStart(2,"0")).join("")});
 fireEvent.click(screen.getByText("确认发送本次提问"));await screen.findByText("SIMULATED answer");expect(bridge.call.mock.calls[1][1].body).toEqual({...preview,preview:false,confirmed_plan_sha256:previews.get(preview.request_id)!.plan_sha256});
});
it("changing objects discards delayed preview and never binds it to the new material",async()=>{
 let resolve!:(value:unknown)=>void;bridge.call.mockImplementation(()=>new Promise(r=>{resolve=r;}));const view=render(<MaterialQuestionPanel material={material} text="first"/>);fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"question"}});fireEvent.click(screen.getByText("预览材料提问"));await waitFor(()=>expect(bridge.call).toHaveBeenCalledTimes(1));view.rerender(<MaterialQuestionPanel material={{...material,document_id:"doc_b"}} text="second"/>);await act(async()=>resolve(previewFor(bridge.call.mock.calls[0][1].body,"first")));expect(screen.queryByText("确认发送本次提问")).toBeNull();
});
it("maps textarea LF offsets to the original CRLF quote and clears selection on object change",async()=>{
 bridge.call.mockImplementation(async(_op,p)=>previewFor(p.body,"前\r\n原文😀"));
 const view=render(<MaterialQuestionPanel material={material} text={"前\r\n原文😀"}/>);fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"question"}});
 const area=screen.getByLabelText("材料问答选区") as HTMLTextAreaElement;area.setSelectionRange(2,6);fireEvent.select(area);fireEvent.click(screen.getByText("预览材料提问"));await screen.findByText("确认发送本次提问");expect(bridge.call.mock.calls[0][1].body.selection).toMatchObject({start_utf16:3,end_utf16:7});
 view.rerender(<MaterialQuestionPanel material={{...material,document_id:"doc_b"}} text="new"/>);expect(screen.getByText("提问范围 · 固定版本全文")).toBeTruthy();
});
it("reads a persisted same-version request without performing inference",async()=>{
 const request={request_id:"old_request",material:{block_id:null,content_sha256:material.content_sha256,document_id:material.document_id,kind:"document" as const,version:1},selection:null,question:"old question",purpose:"learning",model:null,max_tokens:128,timeout_s:5,preview:false,confirmed_plan_sha256:null};
 bridge.call.mockImplementation(async(op,p)=>{expect(op).toBe("material_question_status");return p.body.request_id===null?journalFor(request,"material"):answerFor("old_request","historical answer");});
 render(<MaterialQuestionPanel material={material} text="material"/>);fireEvent.click(screen.getByText("恢复本版材料的上次提问"));await screen.findByText("historical answer");expect(bridge.call).toHaveBeenCalledTimes(2);expect(screen.getByLabelText("材料问题")).toHaveProperty("value","old question");
});

it("SIMULATED recovery restores original CRLF/emoji selection and queries the same frozen request",async()=>{
 const text="前\r\n原文😀后";
 const quote_sha256=Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",new TextEncoder().encode(text.slice(3,7))))).map(x=>x.toString(16).padStart(2,"0")).join("");
 const request={request_id:"selected_request",material,selection:{start_utf16:3,end_utf16:7,quote_sha256},question:"恢复选区",purpose:"理解",model:null,max_tokens:128,timeout_s:5,preview:false,confirmed_plan_sha256:null};
 let statusReads=0;
 bridge.call.mockImplementation(async(op,p)=>{expect(op).toBe("material_question_status");return p.body.request_id===null?journalFor(request,text):++statusReads===1?pendingFor(request.request_id,"UNKNOWN"):answerFor(request.request_id,"recovered selection answer");});
 render(<MaterialQuestionPanel material={material} text={text}/>);fireEvent.click(screen.getByText("恢复本版材料的上次提问"));
 await screen.findByText(/执行结果尚未确认/);expect(screen.getByText("已选文本：原文😀")).toBeInTheDocument();
 expect(screen.getByText("确认发送本次提问")).toBeDisabled();fireEvent.click(screen.getByText("查询未确认材料请求"));await screen.findByText("recovered selection answer");
 expect(bridge.call.mock.calls.some(([op])=>op==="material_question")).toBe(false);expect(bridge.call.mock.calls.at(-1)?.[1].body).toEqual({request_id:request.request_id});
});

it("SIMULATED recovery rejects a historical selection whose quote does not match this material",async()=>{
 const request={request_id:"bad_selection",material,selection:{start_utf16:0,end_utf16:4,quote_sha256:"f".repeat(64)},question:"bad",purpose:"理解",model:null,max_tokens:128,timeout_s:5,preview:false,confirmed_plan_sha256:null};
 bridge.call.mockImplementation(async()=>journalFor(request,"other material"));
 render(<MaterialQuestionPanel material={material} text="other material"/>);fireEvent.click(screen.getByText("恢复本版材料的上次提问"));
 await screen.findByText("材料请求历史未确认，当前输入保留。");expect(screen.queryByText("确认发送本次提问")).toBeNull();
 expect(bridge.call).toHaveBeenCalledTimes(1);
});

it("SIMULATED cancel refusal is shown and the same running request can be cancelled again",async()=>{
 let finish!:(value:unknown)=>void;
 bridge.call.mockImplementation((op,p)=>op==="material_question_cancel"?Promise.reject(new Error("HTTP 503")):p.body.preview?Promise.resolve(previewFor(p.body,"saved")):new Promise(r=>{finish=r;}));
 render(<MaterialQuestionPanel material={material} text="saved"/>);fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"question"}});fireEvent.click(screen.getByText("预览材料提问"));await screen.findByText("确认发送本次提问");
 fireEvent.click(screen.getByText("确认发送本次提问"));const cancel=await screen.findByText("取消材料提问");fireEvent.click(cancel);
 await screen.findByText("取消未确认；原请求仍保留，可重试取消或等待实际回执。");fireEvent.click(cancel);await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="material_question_cancel")).toHaveLength(2));
 const request=bridge.call.mock.calls.find(([op,p])=>op==="material_question"&&!p.body.preview)![1].body;
 await act(async()=>finish(answerFor(request.request_id,"completed despite cancel failure")));await screen.findByText("completed despite cancel failure");
});

it("SIMULATED late cancel ACK does not replace a completed request's result",async()=>{
 let finish!:(value:unknown)=>void,ack!:(value:unknown)=>void;
 bridge.call.mockImplementation((op,p)=>op==="material_question_cancel"?new Promise(r=>{ack=r;}):p.body.preview?Promise.resolve(previewFor(p.body,"saved")):new Promise(r=>{finish=r;}));
 render(<MaterialQuestionPanel material={material} text="saved"/>);fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"question"}});fireEvent.click(screen.getByText("预览材料提问"));await screen.findByText("确认发送本次提问");fireEvent.click(screen.getByText("确认发送本次提问"));fireEvent.click(await screen.findByText("取消材料提问"));
 const request=bridge.call.mock.calls.find(([op,p])=>op==="material_question"&&!p.body.preview)![1].body;
 await act(async()=>finish(answerFor(request.request_id,"finished")));await screen.findByText("回答已记录，仍是待判断的模型候选。");
 await act(async()=>ack({request_id:request.request_id}));expect(screen.getByText("回答已记录，仍是待判断的模型候选。")).toBeInTheDocument();
});

it("closing a view does not cancel its recorded backend execution",async()=>{
 let finish!:(value:unknown)=>void;
 bridge.call.mockImplementation((op,p)=>{expect(op).toBe("material_question");return p.body.preview?Promise.resolve(previewFor(p.body)):new Promise(r=>{finish=r;});});
 const view=render(<MaterialQuestionPanel material={material} text="saved material"/>);
 fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"question"}});fireEvent.click(screen.getByText("预览材料提问"));await screen.findByText("确认发送本次提问");
 fireEvent.click(screen.getByText("确认发送本次提问"));await waitFor(()=>expect(bridge.call).toHaveBeenCalledTimes(2));const request=bridge.call.mock.calls[1][1].body;
 view.unmount();expect(bridge.call).toHaveBeenCalledTimes(2);
 await act(async()=>finish(answerFor(request.request_id,"late")));expect(bridge.call).toHaveBeenCalledTimes(2);
});

it("freezes the configured Material profile once and keeps it for execution retry",async()=>{
 bridge.configuration={revision:1,workspace_id:"a".repeat(32),restore_epoch:"initial"};
 const resolved={schema:"archeaxis.resolved-model/v1",workspace_id:"a".repeat(32),restore_epoch:"initial",configuration_revision:1,configuration_sha256:"c".repeat(64),purpose:"material",lane:"fast",profile_id:"local",profile:{endpoint:"http://127.0.0.1:1234/v1",protocol:"openai",model:"fixed-material-model",credential_ref:null,max_tokens:512,timeout_s:9}};
 bridge.call.mockImplementation(async(op,p)=>op==="model_configuration_resolve"?resolved:p.body.preview?previewFor(p.body):answerFor(p.body.request_id,"configured"));
 render(<MaterialQuestionPanel material={material} text="saved material"/>);fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"question"}});fireEvent.click(screen.getByText("预览材料提问"));await screen.findByText("确认发送本次提问");
 expect(bridge.call.mock.calls[0]).toEqual(["model_configuration_resolve",{body:{purpose:"material",lane:"fast"}}]);
 const preview=bridge.call.mock.calls[1][1].body;expect(preview).toMatchObject({model_configuration:resolved,model:"fixed-material-model",max_tokens:512,timeout_s:9});
 fireEvent.click(screen.getByText("确认发送本次提问"));await screen.findByText("configured");expect(bridge.call.mock.calls[2][1].body.model_configuration).toEqual(resolved);expect(bridge.call.mock.calls.filter(([op])=>op==="model_configuration_resolve")).toHaveLength(1);
});

it("shows the actual material title bound to the frozen saved version without changing the confirmed request",async()=>{
 bridge.call.mockImplementation(async(_op,p)=>p.body.preview?previewFor(p.body,"original"):answerFor(p.body.request_id,null,"material_destination_unverified"));
 render(<MaterialQuestionPanel material={material} text="original" materialTitle="已读材料标题"/>);fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"冻结问题"}});fireEvent.click(screen.getByText("预览材料提问"));await screen.findByText("确认发送本次提问");
 expect(screen.getByRole("region",{name:"待确认请求"})).toHaveTextContent("《已读材料标题》，已保存文档第 1 版");const frozen=structuredClone(bridge.call.mock.calls[0][1].body);
 fireEvent.click(screen.getByText("确认发送本次提问"));await screen.findByText("未能核对实际回答的模型或地址，未发布答案。原请求和材料保留。");expect(bridge.call.mock.calls[1][1].body).toEqual({...frozen,preview:false,confirmed_plan_sha256:previews.get(frozen.request_id)!.plan_sha256});expect(bridge.call.mock.calls[1][1].body).not.toHaveProperty("materialTitle");
});

it.each(["execute","status","history"])("reports a failed material timeout after %s without repeating inference",async mode=>{
 const saved={request_id:"timeout_saved",material,selection:null,question:"saved question",purpose:"learning",model:null,max_tokens:128,timeout_s:5,preview:false,confirmed_plan_sha256:null};
 bridge.call.mockImplementation(async(op,p)=>{
  if(op==="material_question_status"&&p.body.request_id===null)return journalFor(saved);
  if(p.body.preview)return previewFor(p.body);
  if(mode==="status"&&op==="material_question")throw Error("SYNTHETIC lost ACK");
  return answerFor(p.body.request_id,null,"material_model_timeout");
 });
 render(<MaterialQuestionPanel material={material} text="saved material"/>);
 if(mode==="history")fireEvent.click(screen.getByText("恢复本版材料的上次提问"));
 else {
  fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"question"}});fireEvent.click(screen.getByText("预览材料提问"));fireEvent.click(await screen.findByText("确认发送本次提问"));
  if(mode==="status")fireEvent.click(await screen.findByText("查询未确认材料请求"));
 }
 await screen.findByText("模型调用超时，未生成可用回答；原请求已保留，没有自动重试。");
 expect(screen.queryByText("回答已记录，仍是待判断的模型候选。")).toBeNull();
 expect(bridge.call.mock.calls.filter(([op,p])=>op==="material_question"&&!p.body.preview)).toHaveLength(mode==="history"?0:1);
});

async function asyncPreview(body:MaterialQuestionRequestDto){return previewFor(body,"material");}
async function digest(text:string){return Array.from(new Uint8Array(await webcrypto.subtle.digest("SHA-256",new TextEncoder().encode(text)))).map(x=>x.toString(16).padStart(2,"0")).join("");}
async function asyncAck(body:Record<string,unknown>){return {schema:"archeaxis.material-question-admission/v1",request_id:body.request_id,task_id:"material_answer_"+await digest(String(body.request_id)),plan_sha256:body.confirmed_plan_sha256,workspace_id:"a".repeat(32),restore_epoch:"initial",admission_state:"ACCEPTED",execution_state:"RUNNING",answer_published:false,provider_stop_state:"UNKNOWN"};}
function chooseAsync(){fireEvent.click(screen.getByLabelText("离开此页后继续提问"));fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"question"}});fireEvent.click(screen.getByText("预览材料提问"));}
it("SYNTHETIC async submission freezes mode, polls running to terminal, and never submits a second inference",async()=>{
 let preview:Awaited<ReturnType<typeof asyncPreview>>;let reads=0;
 bridge.call.mockImplementation(async(op,p)=>{
  if(op==="material_question")return preview=await asyncPreview(p.body);
  if(op==="material_question_submit")return asyncAck(p.body);
  if(op==="material_question_status")return ++reads===1?{request_id:p.body.request_id,plan:preview.plan,execution_state:"RUNNING",answer_published:false,provider_stop_state:"UNKNOWN"}:answerFor(p.body.request_id,"SYNTHETIC async result");
  throw Error(op);
 });
 render(<MaterialQuestionPanel material={material} text="material"/>);chooseAsync();fireEvent.click(await screen.findByText("确认发送本次提问"));
 await screen.findByText("正在处理原材料请求；关闭页面只停止等待，不会自动取消。");await screen.findByText("SYNTHETIC async result");
 const submitted=bridge.call.mock.calls.filter(([op])=>op==="material_question_submit");expect(submitted).toHaveLength(1);expect(submitted[0][1].body).toMatchObject({execution_mode:"async",timeout_s:120,preview:false});expect(reads).toBe(2);
 expect(bridge.call.mock.calls.filter(([op])=>op==="material_question")).toHaveLength(1);
});
it.each(["wrong-id","wrong-plan","terminal-disguise","unknown-field","lost-ack"])("SYNTHETIC async %s retains the request and never retries inference",async mode=>{
 bridge.call.mockImplementation(async(op,p)=>{
  if(op==="material_question")return asyncPreview(p.body);
  if(op==="material_question_submit"){
   if(mode==="lost-ack")throw Error("lost ACK");const ack=await asyncAck(p.body);
   return mode==="wrong-id"?{...ack,request_id:"other"}:mode==="wrong-plan"?{...ack,plan_sha256:"f".repeat(64)}:mode==="terminal-disguise"?{...ack,answer_published:true}:mode==="unknown-field"?{...ack,endpoint:"http://remote.invalid"}:ack;
  }
  if(op==="material_question_status")return answerFor(p.body.request_id,null,"material_model_timeout");
  throw Error(op);
 });
 render(<MaterialQuestionPanel material={material} text="material"/>);chooseAsync();fireEvent.click(await screen.findByText("确认发送本次提问"));await screen.findByText("结果未确认；请查询原请求状态，不另发新请求。");
 expect(bridge.call.mock.calls.some(([op])=>op==="material_question_status")).toBe(false);fireEvent.click(screen.getByText("查询未确认材料请求"));await screen.findByText("模型调用超时，未生成可用回答；原请求已保留，没有自动重试。");
 expect(bridge.call.mock.calls.filter(([op])=>op==="material_question_submit")).toHaveLength(1);
});
it("SYNTHETIC async view exit ignores delayed status and does not cancel the Core-owned request",async()=>{
 let finish!:(v:unknown)=>void;
 bridge.call.mockImplementation(async(op,p)=>op==="material_question"?asyncPreview(p.body):op==="material_question_submit"?asyncAck(p.body):new Promise(r=>{finish=r;}));
 const view=render(<MaterialQuestionPanel material={material} text="material"/>);chooseAsync();fireEvent.click(await screen.findByText("确认发送本次提问"));await waitFor(()=>expect(bridge.call.mock.calls.some(([op])=>op==="material_question_status")).toBe(true));
 const request=bridge.call.mock.calls.find(([op])=>op==="material_question_submit")![1].body;view.rerender(<MaterialQuestionPanel material={{...material,document_id:"other"}} text="other"/>);
 await act(async()=>finish(answerFor(request.request_id,"late old async result")));expect(screen.queryByText("late old async result")).toBeNull();expect(bridge.call.mock.calls.some(([op])=>op==="material_question_cancel")).toBe(false);
});
it("SYNTHETIC async UNKNOWN stops polling while keeping explicit status recovery",async()=>{
 let preview:Awaited<ReturnType<typeof asyncPreview>>;
 bridge.call.mockImplementation(async(op,p)=>op==="material_question"?(preview=await asyncPreview(p.body)):op==="material_question_submit"?asyncAck(p.body):{request_id:p.body.request_id,plan:preview.plan,execution_state:"UNKNOWN",answer_published:false,provider_stop_state:"UNKNOWN"});
 render(<MaterialQuestionPanel material={material} text="material"/>);chooseAsync();fireEvent.click(await screen.findByText("确认发送本次提问"));await screen.findByText("执行状态未确认，保留原请求；可显式查询，没有自动重试。");
 expect(screen.getByText("查询未确认材料请求")).toBeEnabled();expect(bridge.call.mock.calls.filter(([op])=>op==="material_question_status")).toHaveLength(1);expect(screen.getByLabelText("离开此页后继续提问")).toBeDisabled();
});

it("SYNTHETIC async cancel remains explicit and keeps the provider state unknown until terminal",async()=>{
 let finish!:(v:unknown)=>void;let id="";
 bridge.call.mockImplementation(async(op,p)=>{
  if(op==="material_question")return asyncPreview(p.body);
  if(op==="material_question_submit"){id=p.body.request_id;return asyncAck(p.body);}
  if(op==="material_question_cancel")return {request_id:p.body.request_id,cancel_requested:true,execution_state:"UNKNOWN",provider_stop_state:"UNKNOWN"};
  return new Promise(r=>{finish=r;});
 });
 render(<MaterialQuestionPanel material={material} text="material"/>);chooseAsync();fireEvent.click(await screen.findByText("确认发送本次提问"));await waitFor(()=>expect(bridge.call.mock.calls.some(([op])=>op==="material_question_status")).toBe(true));
 fireEvent.click(screen.getByText("取消材料提问"));await screen.findByText("取消已请求，等待实际回执；提供者停止状态未确认。");
 await act(async()=>finish(answerFor(id,null,"material_question_cancelled")));await screen.findByText("材料提问已取消，提供者是否停止尚未确认。");
 expect(bridge.call.mock.calls.filter(([op])=>op==="material_question_submit")).toHaveLength(1);expect(bridge.call.mock.calls.find(([op])=>op==="material_question_cancel")![1].body).toEqual({request_id:id});
});

it.each(["material","research"] as const)("SYNTHETIC cloud consent for %s precedes preview, is frozen for submit, and edits revoke consent",async(modelPurpose)=>{
 bridge.configuration={revision:1,workspace_id:"a".repeat(32),restore_epoch:"initial"};
 const resolved={schema:"archeaxis.resolved-model/v1",workspace_id:"a".repeat(32),restore_epoch:"initial",configuration_revision:1,configuration_sha256:"c".repeat(64),purpose:modelPurpose,lane:"fast",profile_id:"cloud",profile:{endpoint:"https://api.openai.com/v1",protocol:"openai-buffered",model:"synthetic-cloud",credential_ref:"aak_cred_"+"a".repeat(32),max_tokens:512,timeout_s:9}};
 bridge.call.mockImplementation(async(op,p)=>op==="model_configuration_resolve"?resolved:p.body.preview?previewFor(p.body):answerFor(p.body.request_id,"SYNTHETIC cloud answer"));
 render(<MaterialQuestionPanel modelPurpose={modelPurpose} material={material} text="saved material" materialTitle="测试材料"/>);
 fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"cloud question"}});fireEvent.click(screen.getByText("预览材料提问"));
 await screen.findByRole("region",{name:"云端材料发送确认"});expect(bridge.call.mock.calls.filter(([op])=>op==="material_question")).toHaveLength(0);
 expect(screen.getByText(/费用未知（unknown cost）/)).toBeInTheDocument();expect(screen.getByText(/PUBLIC_HTTPS/)).toHaveTextContent(resolved.profile.endpoint);
 fireEvent.click(screen.getByLabelText("我确认向上述云端目的地上传本次材料与问题"));fireEvent.click(screen.getByText("预览材料提问"));await screen.findByText("请先确认材料上传和未知费用。");expect(bridge.call.mock.calls.filter(([op])=>op==="material_question")).toHaveLength(0);
 fireEvent.click(screen.getByLabelText("我确认费用未知并继续本次请求"));fireEvent.click(screen.getByText("预览材料提问"));await screen.findByText("确认发送本次提问");
 const preview=structuredClone(bridge.call.mock.calls.find(([op])=>op==="material_question")![1].body);expect(preview).toMatchObject({cloud_upload_confirmed:true,cloud_unknown_cost_confirmed:true,execution_mode:"async"});expect(preview.model_purpose).toBe(modelPurpose==="research"?"research":undefined);
 fireEvent.click(screen.getByText("确认发送本次提问"));await screen.findByText("SYNTHETIC cloud answer");expect(bridge.call.mock.calls.at(-1)![1].body).toEqual({...preview,preview:false,confirmed_plan_sha256:previews.get(preview.request_id)!.plan_sha256});
 fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"changed question"}});expect(screen.queryByText("确认发送本次提问")).toBeNull();fireEvent.click(screen.getByText("预览材料提问"));await screen.findByRole("region",{name:"云端材料发送确认"});expect(screen.getByLabelText("我确认向上述云端目的地上传本次材料与问题")).not.toBeChecked();
});

// Synthetic status replies, independent of the production Core and any model.
it.each(["empty","blank","missing-answer","wrong-digest","wrong-task","altered-plan","foreign-plan","failed-with-answer","wrong-provider"])(
 "keeps %s terminal responses frozen until the original receipt is verified",async bad=>{
 let id="";
 bridge.call.mockImplementation(async(op,p)=>{
  if(op==="material_question_status")return answerFor(p.body.request_id,"verified answer");
  if(p.body.preview)return previewFor(p.body);
  id=p.body.request_id;
  const reply=answerFor(id,bad==="empty"?"":bad==="blank"?"  ":"unverified answer");
  switch(bad){
   case "missing-answer":return {...reply,answer:null,answer_sha256:null};
   case "wrong-digest":return {...reply,answer_sha256:"f".repeat(64)};
   case "wrong-task":return {...reply,task_id:"material_answer_"+"a".repeat(64)};
   case "altered-plan":reply.plan.request.purpose="unexpected";break;
   case "foreign-plan":return materialAnswerFixture(materialPreviewFixture({...p.body,purpose:"unexpected"},"saved material"),"unverified answer");
   case "failed-with-answer":return {...reply,outcome:"failed",reason_code:"material_model_timeout"};
   case "wrong-provider":return {...reply,answer:{...reply.answer,endpoint:"https://other.invalid/v1"}};
  }
  return reply;
 });
 render(<MaterialQuestionPanel material={material} text="saved material"/>);
 fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"question"}});
 fireEvent.click(screen.getByText("预览材料提问"));fireEvent.click(await screen.findByText("确认发送本次提问"));
 await screen.findByText("材料请求状态未确认，请查询原请求。");
 expect(screen.getAllByRole("status")).toHaveLength(1);
 expect(screen.getByText("确认发送本次提问")).toBeDisabled();
 expect(screen.getByLabelText("材料问题")).toBeDisabled();
 expect(screen.queryByText("unverified answer")).toBeNull();
 fireEvent.click(screen.getByText("查询未确认材料请求"));
 await screen.findByText("verified answer");
 expect(bridge.call.mock.calls.at(-1)).toEqual(["material_question_status",{body:{request_id:id}}]);
 expect(bridge.call.mock.calls.filter(([op,p])=>op==="material_question"&&!p.body.preview)).toHaveLength(1);
});

it.each(["no-plan","other-plan","published","extra-field","bad-answer"])(
 "rejects %s manual readback and releases only after a matching NOT_EXECUTED report",async bad=>{
 let reads=0;
 bridge.call.mockImplementation(async(op,p)=>{
  if(op==="material_question"){
   if(p.body.preview)return previewFor(p.body);
   throw Error("lost acknowledgement");
  }
  const id=p.body.request_id;
  const pending=pendingFor(id,"NOT_EXECUTED");
  if(++reads>1)return pending;
  switch(bad){
   case "no-plan":return {...pending,plan:null};
   case "other-plan":return {...pending,plan:{...pending.plan,restore_epoch:"b".repeat(32)}};
   case "published":return {...pending,answer_published:true};
   case "extra-field":return {...pending,outcome:"succeeded"};
   case "bad-answer":return answerFor(id," ");
  }
 });
 render(<MaterialQuestionPanel material={material} text="saved material"/>);
 fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"question"}});
 fireEvent.click(screen.getByText("预览材料提问"));fireEvent.click(await screen.findByText("确认发送本次提问"));
 fireEvent.click(await screen.findByText("查询未确认材料请求"));
 await screen.findByText("原请求状态未确认，冻结请求保留。");
 expect(screen.getByText("确认发送本次提问")).toBeDisabled();
 expect(screen.getByLabelText("材料问题")).toBeDisabled();
 fireEvent.click(screen.getByText("查询未确认材料请求"));
 await screen.findByText("已确认原请求尚未执行，可以确认原计划。");
 expect(screen.getByText("确认发送本次提问")).toBeEnabled();
 expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["material_question","material_question","material_question_status","material_question_status"]);
});

it("never releases an accepted async request on contradictory NOT_EXECUTED or a foreign terminal reply",async()=>{
 let reads=0;
 bridge.call.mockImplementation(async(op,p)=>{
  if(op==="material_question")return asyncPreview(p.body);
  if(op==="material_question_submit")return asyncAck(p.body);
  const id=p.body.request_id;
  if(++reads===1){
   const reply=answerFor(id,"other result");
   reply.plan.request.question="some other question";
   return reply;
  }
  return reads===2?pendingFor(id,"NOT_EXECUTED"):answerFor(id,"original async result");
 });
 render(<MaterialQuestionPanel material={material} text="material"/>);chooseAsync();
 fireEvent.click(await screen.findByText("确认发送本次提问"));
 await screen.findByText("结果未确认；请查询原请求状态，不另发新请求。");
 expect(screen.queryByText("other result")).toBeNull();
 fireEvent.click(screen.getByText("查询未确认材料请求"));
 await screen.findByText("原请求状态未确认，冻结请求保留。");
 expect(screen.getByText("确认发送本次提问")).toBeDisabled();
 fireEvent.click(screen.getByText("查询未确认材料请求"));await screen.findByText("original async result");
 expect(bridge.call.mock.calls.filter(([op])=>op==="material_question_submit")).toHaveLength(1);
});

it.each(["source","revision","job","transform","text","valid"])("binds a transform question to its original job and bytes: %s",async mode=>{
 const text="正文😀";
 const transform={kind:"transform" as const,source_id:"src_1",raw_sha256:"b".repeat(64),job_id:"job_1",transform_id:17,
  transform_sha256:await digest(mode==="text"?"旧正文":text)};
 bridge.call.mockImplementation(async(_op,p)=>{
  const preview=previewFor(p.body,text),proof=preview.plan.context.provenance;
  if(mode==="source")proof.source_id="src_2";
  if(mode==="revision")proof.source_revision="c".repeat(64);
  if(mode==="job")proof.job_id="job_2";
  if(mode==="transform")proof.transform_id=18;
  return {...preview,plan_sha256:await digest(JSON.stringify(preview.plan))};
 });
 render(<MaterialQuestionPanel material={transform} text={text}/>);
 fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"查哪一处？"}});
 fireEvent.click(screen.getByText("预览材料提问"));
 await waitFor(()=>expect(screen.getByLabelText("材料问题")).toBeEnabled());
 expect(!!screen.queryByText("确认发送本次提问")).toBe(mode==="valid");
 expect(bridge.call).toHaveBeenCalledTimes(1);
});

it("rejects a historical plan for a different document source before reading an answer",async()=>{
 const saved={request_id:"prior",material,selection:null,question:"旧问题",purpose:"learning",model:null,max_tokens:128,timeout_s:5,preview:false,confirmed_plan_sha256:null};
 bridge.call.mockImplementation(async(_op,p)=>p.body.request_id===null?journalFor(saved):answerFor("prior","wrong source"));
 render(<MaterialQuestionPanel material={material} text="saved material" documentSource={{source_id:"src_1",source_revision:"b".repeat(64)}}/>);
 fireEvent.click(screen.getByText("恢复本版材料的上次提问"));
 await waitFor(()=>expect(screen.getByLabelText("材料问题")).toBeEnabled());
 expect(screen.queryByText("wrong source")).toBeNull();
 expect(bridge.call).toHaveBeenCalledTimes(1);
});

it("preserves a different draft and selection until the user chooses the exact saved plan",async()=>{
 const saved={request_id:"prior",material,selection:null,question:"旧问题",purpose:"learning",model:null,max_tokens:128,timeout_s:5,preview:false,confirmed_plan_sha256:null};
 bridge.call.mockImplementation(async(op,p)=>{
  expect(op).toBe("material_question_status");
  return p.body.request_id===null?journalFor(saved):answerFor("prior","saved response");
 });
 render(<MaterialQuestionPanel material={material} text="saved material"/>);
 const area=screen.getByLabelText("材料问答选区") as HTMLTextAreaElement;
 area.setSelectionRange(0,5);fireEvent.select(area);
 fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"尚未提交的问题"}});
 fireEvent.click(screen.getByText("恢复本版材料的上次提问"));
 await waitFor(()=>expect(screen.getByLabelText("材料问题")).toBeEnabled());
 expect(screen.getByLabelText("材料问题")).toHaveValue("尚未提交的问题");
 expect(screen.getByText("已选文本：saved")).toBeInTheDocument();
 expect(bridge.call).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByText("保留当前输入"));
 expect(screen.queryByText("切换到这条记录")).toBeNull();
 fireEvent.click(screen.getByText("恢复本版材料的上次提问"));
 fireEvent.click(await screen.findByText("切换到这条记录"));
 await screen.findByText("saved response");
 expect(screen.getByLabelText("材料问题")).toHaveValue("旧问题");
 expect(screen.getByRole("region",{name:"原请求"})).toHaveTextContent("当前版本全文");
 expect(screen.queryByText("确认发送本次提问")).toBeNull();
 expect(bridge.call.mock.calls.map(([,p])=>p.body.request_id)).toEqual([null,null,"prior"]);
});

it.each(["digest","purpose","context","destination"])("does not freeze a mismatched preview %s",async bad=>{
 bridge.call.mockImplementation(async(_op,p)=>{
  const preview=previewFor(p.body);
  if(bad==="digest")return {...preview,plan_sha256:"f".repeat(64)};
  if(bad==="purpose")preview.plan.request.purpose="other";
  if(bad==="context")preview.plan.context.context_sha256="f".repeat(64);
  if(bad==="destination")preview.plan.destination="PUBLIC_HTTPS";
  return {...preview,plan_sha256:await digest(JSON.stringify(preview.plan))};
 });
 render(<MaterialQuestionPanel material={material} text="saved material"/>);
 fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"original"}});
 fireEvent.click(screen.getByText("预览材料提问"));
 await screen.findByText(/材料准备失败/);expect(screen.getByLabelText("材料问题")).toHaveValue("original");
 expect(screen.queryByText("确认发送本次提问")).toBeNull();
 expect(bridge.call.mock.calls).toHaveLength(1);
});

import {sameReviewVersion,ReviewConsolidation} from "../components/ReviewConsolidation";
import {normalizeSelectedText} from "../presentation/deepTutorSelection";

it("recalls a verified selection offline, then drafts without granting or sending",async()=>{
 const text="前\r\n😀观点\r\n后",quote="😀观点";
 const transform={kind:"transform" as const,source_id:"src_a",raw_sha256:"a".repeat(64),job_id:"job_a",transform_id:2,transform_sha256:digestText(text)};
 bridge.call.mockImplementation(async(op,p)=>{
  expect(op).toBe("material_context_prepare");
  expect(p.body.selection).toEqual({start_utf16:3,end_utf16:7,quote_sha256:digestText(quote)});
  return localRead(p.body,quote);
 });
 render(<MaterialQuestionPanel material={transform} text={text}/>);
 const area=screen.getByLabelText("材料问答选区") as HTMLTextAreaElement;
 area.closest("details")!.open=true;area.setSelectionRange(2,6);fireEvent.select(area);
 fireEvent.click(screen.getByText("核对本次材料"));
 fireEvent.click(await screen.findByText("遮住原文，试着回忆"));
 expect(screen.queryByLabelText("本次材料正文")).toBeNull();
 expect(area.closest("details")?.open).toBe(false);
 fireEvent.change(screen.getByLabelText("用自己的话回忆"),{target:{value:"我记得有两个条件"}});
 fireEvent.click(screen.getByText("对照原文"));
 expect(screen.getByLabelText("本次材料正文").textContent).toBe(quote);
 fireEvent.click(screen.getByText("把回忆填入追问"));
 expect((screen.getByLabelText("材料问题") as HTMLInputElement).value).toContain("我记得有两个条件");
 expect(screen.getByText("解释片段")).toBeDisabled();
 expect(bridge.call).toHaveBeenCalledTimes(1);
 expect(screen.queryByText("确认发送本次提问")).toBeNull();
 area.setSelectionRange(0,1);fireEvent.select(area);
 expect(screen.queryByLabelText("片段伴读")).toBeNull();
 expect(screen.getByLabelText("材料问题")).toHaveValue("");
});

it("rejects a false readback and never offers companion actions",async()=>{
 bridge.call.mockImplementation(async(_op,p)=>localRead(p.body,"wrong"));
 render(<MaterialQuestionPanel material={material} text="fixed"/>);
 const area=screen.getByLabelText("材料问答选区") as HTMLTextAreaElement;
 area.setSelectionRange(0,3);fireEvent.select(area);
 fireEvent.click(screen.getByText("核对本次材料"));
 await screen.findByText(/未能核对本次材料/);
 expect(screen.queryByLabelText("片段伴读")).toBeNull();
});

it("consolidates only typed reviews of the same assessment, knowledge and question version",()=>{
 const base={assessmentId:"a",knowledgeVersion:"k",questionVersion:"q",answer:"甲  乙",correct:true,rating:3,nextReview:null,eventId:4};
 const rows=[base,{...base,knowledgeVersion:"old",eventId:3},{...base,assessmentId:"other",eventId:2},
  {...base,questionVersion:null,eventId:1},{...base,answer:"甲 乙",correct:false,eventId:0}];
 const bound=sameReviewVersion(rows,{assessment_id:"a",knowledge_version:"k",question_version:"q"});
 expect(bound.map(row=>row.eventId)).toEqual([4,0]);
 render(<ReviewConsolidation rows={bound}/>);
 expect(screen.getByLabelText("同版复习对照")).toHaveTextContent("仅空白格式不同");
 expect(screen.getByLabelText("同版复习对照")).toHaveTextContent("自评答错 1 次");
 expect(rows.length).toBe(5);
 expect(normalizeSelectedText("a".repeat(11999)+"😀")).toBe("a".repeat(11999));
});

it("offers every verified current-version request but reads only the explicitly selected original",async()=>{
 const text="甲\r\n😀资料\r\n乙";
 const base={material,selection:null,question:"第一条",purpose:"理解",model:null,max_tokens:128,timeout_s:5,preview:false,confirmed_plan_sha256:null};
 const old={...base,request_id:"older",question:"另一轮问题"};
 const selected={...base,request_id:"newer",question:"最近一轮问题",selection:{start_utf16:3,end_utf16:7,quote_sha256:digestText(text.slice(3,7))}};
 const otherVersion={...base,request_id:"different_ver",material:{...material,version:2}};
 const journal={...journalFor(selected,text),plans:[previewFor(selected,text).plan,previewFor(otherVersion,text).plan,previewFor(old,text).plan]};
 bridge.call.mockImplementation(async(op,p)=>{
  expect(op).toBe("material_question_status");
  if(p.body.request_id===null)return journal;
  expect(p.body.request_id).toBe("older");return answerFor("older","历史回答，不进行推理");
 });
 render(<MaterialQuestionPanel material={material} text={text}/>);
 fireEvent.click(screen.getByText("查看本版提问记录"));
 const dialog=await screen.findByRole("dialog",{name:"本版材料提问记录"});
 expect(within(dialog).getAllByRole("listitem")).toHaveLength(2);
 expect(within(dialog).getByText("最近一轮问题")).toBeInTheDocument();
 expect(within(dialog).getByText("另一轮问题")).toBeInTheDocument();
 expect(within(dialog).queryByText("第一条")).toBeNull();
 expect(bridge.call).toHaveBeenCalledTimes(1);
 fireEvent.click(within(dialog).getByRole("button",{name:"恢复第 2 条原请求"}));
 await screen.findByText("历史回答，不进行推理");
 expect(screen.getByLabelText("材料问题")).toHaveValue("另一轮问题");
 expect(bridge.call.mock.calls.map(([,p])=>p.body.request_id)).toEqual([null,"older"]);
 expect(screen.queryByRole("button",{name:"确认发送本次提问"})).toBeNull();
});

it("requires replacement confirmation when the user selects any record with an existing draft",async()=>{
 const base={material,selection:null,question:"旧记录一",purpose:"理解",model:null,max_tokens:128,timeout_s:5,preview:false,confirmed_plan_sha256:null};
 const newest={...base,request_id:"new"},older={...base,request_id:"old",question:"旧记录二"};
 const journal={...journalFor(newest),plans:[previewFor(newest).plan,previewFor(older).plan]};
 bridge.call.mockImplementation(async(op,p)=>{expect(op).toBe("material_question_status");return p.body.request_id===null?journal:answerFor("old","第二条历史回答");});
 render(<MaterialQuestionPanel material={material} text="saved material"/>);
 fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"自己的草稿"}});
 fireEvent.click(screen.getByText("查看本版提问记录"));
 const dialog=await screen.findByRole("dialog",{name:"本版材料提问记录"});
 fireEvent.click(within(dialog).getByRole("button",{name:"恢复第 2 条原请求"}));
 expect(await screen.findByRole("group",{name:"选择要恢复的提问"})).toHaveTextContent("旧记录二");
 expect(screen.getByLabelText("材料问题")).toHaveValue("自己的草稿");
 expect(bridge.call).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByText("切换到这条记录"));await screen.findByText("第二条历史回答");
 expect(bridge.call.mock.calls.map(([,p])=>p.body.request_id)).toEqual([null,"old"]);
});

it("reports corrupted current-version entries, prevents recovery from them and never auto-chooses the remaining row",async()=>{
 const base={material,selection:null,question:"可核对记录",purpose:"理解",model:null,max_tokens:128,timeout_s:5,preview:false,confirmed_plan_sha256:null};
 const good={...base,request_id:"good"},bad={...base,request_id:"bad",question:"不该显示的损坏记录"};
 const broken=previewFor(bad).plan;broken.context.context_sha256="f".repeat(64);
 const journal={...journalFor(good),plans:[broken,previewFor(good).plan]};
 bridge.call.mockImplementation(async(op,p)=>{expect(op).toBe("material_question_status");expect(p.body.request_id).toBeNull();return journal;});
 render(<MaterialQuestionPanel material={material} text="saved material"/>);
 fireEvent.click(screen.getByText("查看本版提问记录"));
 const dialog=await screen.findByRole("dialog",{name:"本版材料提问记录"});
 expect(within(dialog).getByText("有 1 条当前版本记录未能核对，未提供恢复入口。")).toBeInTheDocument();
 expect(within(dialog).queryByText("不该显示的损坏记录")).toBeNull();
 expect(within(dialog).getAllByRole("listitem")).toHaveLength(1);
 fireEvent.click(within(dialog).getByText("关闭提问记录"));
 await waitFor(()=>expect(screen.queryByRole("dialog",{name:"本版材料提问记录"})).toBeNull());
 expect(screen.getByLabelText("材料问题")).toHaveValue("");
 expect(bridge.call).toHaveBeenCalledTimes(1);
});

it("rejects duplicate journal identities and stale material dialog without querying status",async()=>{
 const base={material,selection:null,question:"旧记录",purpose:"理解",model:null,max_tokens:128,timeout_s:5,preview:false,confirmed_plan_sha256:null};
 const item={...base,request_id:"same"},older={...base,request_id:"another"};
 const a=previewFor(item).plan,b=previewFor(older).plan;
 bridge.call.mockResolvedValue({...journalFor(item),plans:[a,a]});
 const rendered=render(<MaterialQuestionPanel material={material} text="saved material"/>);
 fireEvent.click(screen.getByText("查看本版提问记录"));await screen.findByText("材料请求历史未确认，当前输入保留。");
 expect(bridge.call).toHaveBeenCalledTimes(1);expect(screen.queryByRole("dialog")).toBeNull();
 bridge.call.mockResolvedValue({...journalFor(item),plans:[a,b]});
 fireEvent.click(screen.getByText("查看本版提问记录"));await screen.findByRole("dialog",{name:"本版材料提问记录"});
 rendered.rerender(<MaterialQuestionPanel material={{...material,version:2}} text="saved material"/>);
 await waitFor(()=>expect(screen.queryByRole("dialog",{name:"本版材料提问记录"})).toBeNull());
 expect(bridge.call).toHaveBeenCalledTimes(2);
});

it("closes the existing Radix record dialog with Escape, without restoring or discarding a draft",async()=>{
 const base={material,selection:null,question:"历史",purpose:"理解",model:null,max_tokens:128,timeout_s:5,preview:false,confirmed_plan_sha256:null};
 const one={...base,request_id:"one"},two={...base,request_id:"two"};
 bridge.call.mockResolvedValue({...journalFor(one),plans:[previewFor(one).plan,previewFor(two).plan]});
 render(<MaterialQuestionPanel material={material} text="saved material"/>);
 const user=userEvent.setup();
 await user.type(screen.getByLabelText("材料问题"),"自己的草稿");
 await user.click(screen.getByText("查看本版提问记录"));
 await screen.findByRole("dialog",{name:"本版材料提问记录"});
 await user.keyboard("{Escape}");
 await waitFor(()=>expect(screen.queryByRole("dialog",{name:"本版材料提问记录"})).toBeNull());
 expect(screen.getByLabelText("材料问题")).toHaveValue("自己的草稿");
 expect(bridge.call).toHaveBeenCalledTimes(1);
});


it("keeps the original last-request action deterministic for an existing cancelled request after a prior success",async()=>{
 const base={material,selection:null,question:"旧记录",purpose:"理解",model:null,max_tokens:128,timeout_s:5,preview:false,confirmed_plan_sha256:null};
 const recent={...base,request_id:"cancelled",question:"最近取消"},past={...base,request_id:"prior"};
 const journal={...journalFor(recent),plans:[previewFor(recent).plan,previewFor(past).plan]};
 bridge.call.mockImplementation(async(op,p)=>{expect(op).toBe("material_question_status");if(!p.body.request_id)return journal;expect(p.body.request_id).toBe("cancelled");return answerFor("cancelled",null,"material_question_cancelled");});
 render(<MaterialQuestionPanel material={material} text="saved material"/>);
 fireEvent.click(screen.getByText("恢复本版材料的上次提问"));
 await screen.findByText("材料提问已取消，提供者是否停止尚未确认。");
 expect(screen.getByLabelText("材料问题")).toHaveValue("最近取消");
 expect(screen.queryByRole("dialog",{name:"本版材料提问记录"})).toBeNull();
 expect(bridge.call.mock.calls.map(([,p])=>p.body.request_id)).toEqual([null,"cancelled"]);
});

it("conceals every quote mirror in the companion area, then restores the same exact quote on comparison",async()=>{
 const text="前缀 正确原文😀 结尾",quote="正确原文😀";
 bridge.call.mockResolvedValue(localRead({material,selection:{start_utf16:3,end_utf16:9,quote_sha256:digestText(quote)}},quote));
 render(<MaterialQuestionPanel material={material} text={text}/>);
 const area=screen.getByLabelText("材料问答选区") as HTMLTextAreaElement;
 area.closest("details")!.open=true;area.setSelectionRange(3,9);fireEvent.select(area);
 const mirror=screen.getByText("查看所选片段");mirror.closest("details")!.open=true;
 expect(screen.getByText("已选文本："+quote)).toBeVisible();
 fireEvent.click(screen.getByText("核对本次材料"));
 fireEvent.click(await screen.findByText("遮住原文，试着回忆"));
 expect(area.closest("details")).toHaveAttribute("hidden");
 expect(area).toBeDisabled();
 expect(screen.queryByRole("textbox",{name:"材料问答选区"})).toBeNull();
 expect(screen.queryByText("查看所选片段")).toBeNull();
 expect(screen.queryByText("已选文本："+quote)).toBeNull();
 expect(screen.queryByLabelText("本次材料正文")).toBeNull();
 expect(screen.getByText("本次伴读内的原文已遮挡，独立材料阅读器不受影响。按 Esc 可对照原文。")).toBeInTheDocument();
 fireEvent.click(screen.getByText("对照原文"));
 expect(screen.getByLabelText("本次材料正文").textContent).toBe(quote);
 expect(area.closest("details")).not.toHaveAttribute("hidden");
 expect(area).toBeEnabled();
 expect(screen.getByText("查看所选片段").closest("details")!.open).toBe(false);
 expect(bridge.call).toHaveBeenCalledTimes(1);
});

it("exiting a concealed companion clears the mask and does not hide the next material",async()=>{
 const text="原文内容";
 bridge.call.mockResolvedValue(localRead({material,selection:{start_utf16:0,end_utf16:2,quote_sha256:digestText("原文")}},"原文"));
 const view=render(<MaterialQuestionPanel material={material} text={text}/>);
 const area=screen.getByLabelText("材料问答选区") as HTMLTextAreaElement;
 area.setSelectionRange(0,2);fireEvent.select(area);
 fireEvent.click(screen.getByText("核对本次材料"));fireEvent.click(await screen.findByText("遮住原文，试着回忆"));
 fireEvent.click(screen.getByText("收起本次材料"));
 expect(area.closest("details")).not.toHaveAttribute("hidden");
 expect(screen.queryByLabelText("片段伴读")).toBeNull();
 fireEvent.click(screen.getByText("核对本次材料"));fireEvent.click(await screen.findByText("遮住原文，试着回忆"));
 view.rerender(<MaterialQuestionPanel material={{...material,version:2}} text="新版本材料"/>);
 expect(screen.getByLabelText("材料问答选区").closest("details")).not.toHaveAttribute("hidden");
 expect(screen.queryByLabelText("片段伴读")).toBeNull();
});

it("uses Escape only for the current recall card, preserves its recalled text until selecting B, and makes no write/model calls",async()=>{
 const text="甲原文😀乙原文";
 bridge.call.mockImplementation(async(op,p)=>{
  expect(op).toBe("material_context_prepare");
  const selection=p.body.selection;return localRead(p.body,text.slice(selection.start_utf16,selection.end_utf16));
 });
 const user=userEvent.setup();
 render(<MaterialQuestionPanel material={material} text={text}/>);
 const area=screen.getByLabelText("材料问答选区") as HTMLTextAreaElement;
 area.setSelectionRange(0,3);fireEvent.select(area);
 fireEvent.click(screen.getByText("核对本次材料"));fireEvent.click(await screen.findByText("遮住原文，试着回忆"));
 const recall=screen.getByLabelText("用自己的话回忆");await user.type(recall,"只属于A的回忆");
 expect(recall).toHaveAccessibleName("用自己的话回忆");
 expect(screen.getByLabelText("用自己的话回忆",{exact:true})).toBe(recall);
 expect(screen.getByRole("textbox",{name:/^用自己的话回忆$/})).toBe(recall);
 await user.keyboard("{Escape}");
 expect(screen.getByLabelText("本次材料正文")).toHaveTextContent("甲原文");
 expect(recall).toHaveValue("只属于A的回忆");
 expect(area).toBeEnabled();
 area.setSelectionRange(5,8);fireEvent.select(area);
 fireEvent.click(screen.getByText("核对本次材料"));fireEvent.click(await screen.findByText("遮住原文，试着回忆"));
 expect(screen.getByLabelText("用自己的话回忆")).toHaveValue("");
 fireEvent.click(screen.getByText("对照原文"));
 expect(screen.getByLabelText("本次材料正文")).toHaveTextContent("乙原文");
 expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["material_context_prepare","material_context_prepare"]);
});

it("does not resurrect a pending companion read when explicitly restoring a same-selection saved question",async()=>{
 const text="原文内容",quote="原文",selection={start_utf16:0,end_utf16:2,quote_sha256:digestText(quote)};
 const saved={material,selection,request_id:"previous_same_range",question:"以前所选的问题",purpose:"理解",model:null,max_tokens:128,timeout_s:5,preview:false,confirmed_plan_sha256:null};
 let resolveRead!:(value:unknown)=>void;
 bridge.call.mockImplementation(async(op,p)=>{
  if(op==="material_context_prepare")return new Promise(r=>{resolveRead=r;});
  expect(op).toBe("material_question_status");
  return p.body.request_id===null?journalFor(saved,text):answerFor(saved.request_id,"原回答");
 });
 render(<MaterialQuestionPanel material={material} text={text}/>);
 const area=screen.getByLabelText("材料问答选区") as HTMLTextAreaElement;
 area.setSelectionRange(0,2);fireEvent.select(area);fireEvent.click(screen.getByText("核对本次材料"));
 await waitFor(()=>expect(resolveRead).toBeTypeOf("function"));
 fireEvent.click(screen.getByText("恢复本版材料的上次提问"));
 fireEvent.click(await screen.findByText("切换到这条记录"));
 await screen.findByText("原回答");
 await act(async()=>resolveRead(localRead({material,selection},quote)));
 expect(screen.queryByLabelText("片段伴读")).toBeNull();
 expect(screen.getByLabelText("材料问题")).toHaveValue("以前所选的问题");
 expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["material_context_prepare","material_question_status","material_question_status"]);
});

it.each(["cloud","self_hosted","local"] as const)("structured provider %s uses real destination and consent, not protocol",async destination=>{
 const cloud=destination==="cloud",external=destination!=="local";
 const endpoint=cloud?"https://example.com":destination==="self_hosted"?"http://192.168.1.9:1234/v1":"http://127.0.0.1:1234/v1";
 const protocol=cloud?"gemini":destination==="self_hosted"?"openai-buffered":"openai";
 const credential_ref=cloud?"aak_cred_"+"a".repeat(32):null;
 const profile={endpoint,protocol,credential_ref,model:"synthetic-provider",max_tokens:512,timeout_s:9};
 const resolved={schema:"archeaxis.resolved-model/v1",workspace_id:"a".repeat(32),restore_epoch:"initial",configuration_revision:1,configuration_sha256:"c".repeat(64),purpose:"material",lane:"fast",profile_id:"configured",profile,
 provider:{name:"Synthetic",destination,protocol,endpoint,auth:cloud?"x-goog-api-key":"none",credential_ref},options:{provider_id:"synthetic",name:"Synthetic",context_tokens:4096,concurrency:1,capabilities:["text"],parameters:{}}};
 bridge.configuration={revision:1,workspace_id:resolved.workspace_id,restore_epoch:"initial"};
 bridge.call.mockImplementation(async(op,p)=>op==="model_configuration_resolve"?resolved:p.body.preview?previewFor(p.body):answerFor(p.body.request_id,"SYNTHETIC structured answer"));
 render(<MaterialQuestionPanel material={material} text="saved material"/>);
 fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"structured question"}});fireEvent.click(screen.getByText("预览材料提问"));
 if(external){
  await screen.findByRole("region",{name:cloud?"云端材料发送确认":"自建服务材料发送确认"});
  expect(bridge.call.mock.calls.filter(([op])=>op==="material_question")).toHaveLength(0);
  fireEvent.click(screen.getByLabelText(cloud?"我确认向上述云端目的地上传本次材料与问题":"我确认向上述自建服务上传本次材料与问题"));
  if(cloud){fireEvent.click(screen.getByLabelText("我确认费用未知并继续本次请求"));}else{expect(screen.queryByLabelText("我确认费用未知并继续本次请求")).toBeNull();}
  fireEvent.click(screen.getByText("预览材料提问"));
 }
 await screen.findByText("确认发送本次提问");
 const request=bridge.call.mock.calls.find(([op])=>op==="material_question")![1].body;
 expect(request).toMatchObject({execution_mode:"async",cloud_upload_confirmed:external,cloud_unknown_cost_confirmed:cloud,model_configuration:resolved});
 fireEvent.click(screen.getByText("确认发送本次提问"));await screen.findByText("SYNTHETIC structured answer");
});

it("research uses only its configured purpose and frozen async plan, with no automatic knowledge adoption",async()=>{
 bridge.configuration={revision:1,workspace_id:"a".repeat(32),restore_epoch:"initial"};
 const resolved={schema:"archeaxis.resolved-model/v1",workspace_id:"a".repeat(32),restore_epoch:"initial",configuration_revision:1,configuration_sha256:"c".repeat(64),purpose:"research",lane:"fast",profile_id:"research",profile:{endpoint:"http://127.0.0.1:1234/v1",protocol:"openai",model:"fixed-research-model",credential_ref:null,max_tokens:512,timeout_s:9}};
 bridge.call.mockImplementation(async(op,p)=>op==="model_configuration_resolve"?resolved:p.body.preview?previewFor(p.body):answerFor(p.body.request_id,"SYNTHETIC research candidate"));
 render(<MaterialQuestionPanel modelPurpose="research" material={material} text="saved material"/>);
 expect(screen.getByLabelText("离开此页后继续提问")).toBeChecked();
 fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"证据如何验证？"}});
 fireEvent.click(screen.getByText("预览材料提问"));await screen.findByText("确认发送本次提问");
 expect(bridge.call.mock.calls[0]).toEqual(["model_configuration_resolve",{body:{purpose:"research",lane:"fast"}}]);
 expect(bridge.call.mock.calls[1][1].body).toMatchObject({model_purpose:"research",model_configuration:resolved,execution_mode:"async"});
 fireEvent.click(screen.getByText("确认发送本次提问"));await screen.findByText("SYNTHETIC research candidate");
 expect(bridge.call.mock.calls.map(c=>c[0])).toEqual(["model_configuration_resolve","material_question","material_question_submit"]);
});
it("unconfigured research cannot fall back to the legacy worker",async()=>{
 render(<MaterialQuestionPanel modelPurpose="research" material={material} text="saved material"/>);
 fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"证据如何验证？"}});
 fireEvent.click(screen.getByText("预览材料提问"));await screen.findByText(/科研模型未配置/);
 expect(bridge.call).not.toHaveBeenCalled();expect(screen.queryByText("确认发送本次提问")).toBeNull();
});
it("research history never restores the same version's generic material request",async()=>{
 const base={request_id:"generic_only",material,selection:null,question:"generic only",purpose:"learning",model:null,max_tokens:128,timeout_s:5,preview:false,confirmed_plan_sha256:null};
 bridge.call.mockResolvedValue(journalFor(base));
 render(<MaterialQuestionPanel modelPurpose="research" material={material} text="saved material"/>);
 fireEvent.click(screen.getByText("恢复本版材料的上次提问"));
 await screen.findByText(/最近 16 个材料请求中没有本版科研分析记录/);
 expect(bridge.call.mock.calls).toEqual([["material_question_status",{body:{request_id:null}}]]);
});
it("research rejects a returned material-purpose plan even when its digest is internally valid",async()=>{
 bridge.configuration={revision:1,workspace_id:"a".repeat(32),restore_epoch:"initial"};
 const resolved={schema:"archeaxis.resolved-model/v1",workspace_id:"a".repeat(32),restore_epoch:"initial",configuration_revision:1,configuration_sha256:"c".repeat(64),purpose:"research",lane:"fast",profile_id:"research",profile:{endpoint:"http://127.0.0.1:1234/v1",protocol:"openai",model:"fixed-research-model",credential_ref:null,max_tokens:512,timeout_s:9}};
 bridge.call.mockImplementation(async(op,p)=>{
  if(op==="model_configuration_resolve")return resolved;
  const preview=previewFor(p.body);
  preview.plan.selection_policy="frozen_material_purpose_profile";
  return {...preview,plan_sha256:digestText(JSON.stringify(preview.plan))};
 });
 render(<MaterialQuestionPanel modelPurpose="research" material={material} text="saved material"/>);
 fireEvent.change(screen.getByLabelText("材料问题"),{target:{value:"证据如何验证？"}});
 fireEvent.click(screen.getByText("预览材料提问"));await screen.findByText(/材料准备失败/);
 expect(screen.queryByText("确认发送本次提问")).toBeNull();
});

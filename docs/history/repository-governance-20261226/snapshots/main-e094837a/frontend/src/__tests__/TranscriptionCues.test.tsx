import { describe,it,expect,vi,beforeEach } from "vitest";
import { render,renderHook,screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TranscriptionCues,transcriptionProof,utf8Sha256 } from "../components/TranscriptionCues";
import { resetDiagnostics, useDiagnostics } from "../presentation/diagnostics";
const bridge=vi.hoisted(()=>({call:vi.fn()}));vi.mock("../api/core",()=>({coreCommand:bridge.call}));
const proof={sourceId:"s",revision:"a".repeat(64),jobId:"successful-job",attempt:2,resultSha256:"b".repeat(64),durationMs:2000,cueToleranceMs:0,cues:[{start_ms:100,end_ms:1000,text:"数值37"}]};
async function anchor(status:string) {return {anchor_id:"a",source_id:"s",source_revision:proof.revision,location_status:status,position:JSON.stringify({type:"time",job_id:proof.jobId,attempt:proof.attempt,cue_index:0,start_ms:100,end_ms:1000,result_sha256:proof.resultSha256,checksum:await utf8Sha256("数值37")})};}
describe("receipt-bound transcription cues",()=>{
 beforeEach(()=>{bridge.call.mockReset();resetDiagnostics();});
 it("binds original successful job and UTF8 cue checksum without autoplay",async()=>{
  bridge.call.mockResolvedValue(await anchor("located"));const seek=vi.fn();render(<TranscriptionCues proof={proof} onTimeSeek={seek}/>);
  expect(seek).not.toHaveBeenCalled();await userEvent.setup().click(screen.getByRole("button",{name:"引用时间段"}));
  await screen.findByText(/识别忠实度仍需独立核验/);
  expect(bridge.call).toHaveBeenCalledWith("anchor_create",{source_id:"s",body:{revision:proof.revision,position:JSON.stringify({type:"time",job_id:"successful-job",attempt:2,cue_index:0,start_ms:100,end_ms:1000,result_sha256:proof.resultSha256}),checksum:await utf8Sha256("数值37")}});
 });
 it("does not infer silence from no verified cue and never offers an anchor",()=>{render(<TranscriptionCues proof={{...proof,cues:[]}}/>);expect(screen.getByText(/没有通过时间范围校验的语音片段/)).toBeInTheDocument();expect(screen.queryByRole("button",{name:"引用时间段"})).not.toBeInTheDocument();});
 it("does not convert API refusal into located",async()=>{bridge.call.mockRejectedValue(new Error("400"));render(<TranscriptionCues proof={proof}/>);await userEvent.setup().click(screen.getByRole("button",{name:"引用时间段"}));await screen.findByText(/时间引用未确认/);expect(screen.queryByText(/关联已校验/)).not.toBeInTheDocument();});
 it("displays unverified explicitly",async()=>{bridge.call.mockResolvedValue(await anchor("unverified"));render(<TranscriptionCues proof={proof}/>);await userEvent.setup().click(screen.getByRole("button",{name:"引用时间段"}));await screen.findByText(/定位尚未校验/);expect(screen.queryByText(/关联已校验/)).not.toBeInTheDocument();});
 it("rejects wrong identity,digest and illegal times",async()=>{
  const content=JSON.stringify({params:{worker_output:{duration_ms:2000,cues:proof.cues}}});const output={content,metadata:{kind:"loss_report",sha256:await utf8Sha256(content),byte_length:new TextEncoder().encode(content).length}};
  const state={job_id:proof.jobId,input_ref:"s",attempt:2,state:"succeeded"};
  const sourceJob={...state,kind:"transcribe"};
  await expect(transcriptionProof("s",proof.revision,proof.jobId,state,output,sourceJob)).resolves.toMatchObject({jobId:proof.jobId});
  await expect(transcriptionProof("other",proof.revision,proof.jobId,state,output,sourceJob)).rejects.toThrow();
  await expect(transcriptionProof("s",proof.revision,proof.jobId,state,{...output,metadata:{...output.metadata,sha256:"wrong"}},sourceJob)).rejects.toThrow();
  for(const changed of [{kind:"media"},{job_id:"other"},{input_ref:"other"},{attempt:3},{state:"failed"}])await expect(transcriptionProof("s",proof.revision,proof.jobId,state,output,{...sourceJob,...changed})).rejects.toThrow();
  const invalid=JSON.stringify({params:{worker_output:{duration_ms:2000,cues:[{start_ms:0,end_ms:2001,text:"bad"}]}}});
  await expect(transcriptionProof("s",proof.revision,proof.jobId,state,{content:invalid,metadata:{kind:"loss_report",sha256:await utf8Sha256(invalid),byte_length:invalid.length}},sourceJob)).rejects.toThrow();
 });

 it("accepts only the engine-declared speech pad and marks the cue that uses it",async()=>{
  const declared=JSON.stringify({params:{worker_output:{duration_ms:4500,cues:[{start_ms:0,end_ms:4640,text:"Learning evidence anchor."}],loss_receipt:{params:{cue_duration_tolerance_ms:400}}}}});
  const output={content:declared,metadata:{kind:"loss_report",sha256:await utf8Sha256(declared),byte_length:new TextEncoder().encode(declared).length}};
  const state={job_id:proof.jobId,input_ref:"s",attempt:2,state:"succeeded"};
  const accepted=await transcriptionProof("s",proof.revision,proof.jobId,state,output,{...state,kind:"transcribe"});
  expect(accepted.cueToleranceMs).toBe(400);
  render(<TranscriptionCues proof={accepted}/>);
  expect(screen.getByText(/超出容器 0.140 秒/)).toBeInTheDocument();
  const beyond=JSON.stringify({params:{worker_output:{duration_ms:4500,cues:[{start_ms:0,end_ms:4901,text:"too far"}],loss_receipt:{params:{cue_duration_tolerance_ms:400}}}}});
  await expect(transcriptionProof("s",proof.revision,proof.jobId,state,{content:beyond,metadata:{kind:"loss_report",sha256:await utf8Sha256(beyond),byte_length:beyond.length}},{...state,kind:"transcribe"})).rejects.toThrow();
  const undeclared=JSON.stringify({params:{worker_output:{duration_ms:4500,cues:[{start_ms:0,end_ms:4640,text:"no declaration"}]}}});
  await expect(transcriptionProof("s",proof.revision,proof.jobId,state,{content:undeclared,metadata:{kind:"loss_report",sha256:await utf8Sha256(undeclared),byte_length:undeclared.length}},{...state,kind:"transcribe"})).rejects.toThrow();
 });
 it("preserves the 25 ms video tail and seeks to its valid start without offering a fixed citation",async()=>{
  const durationMs=11735, cue={start_ms:8560,end_ms:11760,text:"The blue circle contains seven notes."};
  const content=JSON.stringify({params:{
    worker_output:{duration_ms:durationMs,cues:[cue]},
    asr:{params:{cue_duration_tolerance_ms:400}},
  }});
  const state={job_id:proof.jobId,input_ref:"s",attempt:2,state:"succeeded"};
  const bound=await transcriptionProof("s",proof.revision,proof.jobId,state,
    {content,metadata:{kind:"loss_report",sha256:await utf8Sha256(content),byte_length:new TextEncoder().encode(content).length}},
    {...state,kind:"video"},"video");
  const seek=vi.fn();
  render(<TranscriptionCues proof={bound} onTimeSeek={seek}/>);
  expect(screen.getByText(cue.text)).toBeVisible();
  expect(screen.getByText(/超出容器 0.025 秒/)).toBeVisible();
  expect(screen.getByText("结束时间超出媒体时长，无法建立固定时间引用。")).toBeVisible();
  expect(screen.queryByRole("button",{name:"引用时间段"})).toBeNull();
  expect(seek).not.toHaveBeenCalled();
  await userEvent.setup().click(screen.getByRole("button",{name:"定位到媒体时间"}));
  expect(seek).toHaveBeenCalledWith(8.56);
  expect(bridge.call).not.toHaveBeenCalled();
 });
 it("preserves all-unlocated audio without a video title or anchor",()=>{
  render(<TranscriptionCues proof={{...proof,cues:[],pipeline:{alignment_status:"partial",raw_cues:[{start_ms:87290,end_ms:88290,text:"original tail"}],alignment_issues:[{index:0,start_ms:87290,end_ms:88290,location_status:"unlocated"}]}}}/>);
  expect(screen.getByLabelText("转写定位状态")).toHaveTextContent("处理状态：部分完成");
  expect(screen.getByLabelText("转写定位状态")).not.toHaveTextContent("partial");
  expect(screen.getByText(/原始转写含无法定位/)).toBeInTheDocument();
  expect(screen.queryByLabelText("独立视频帧识别结果")).not.toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"引用时间段"})).not.toBeInTheDocument();
  expect(bridge.call).not.toHaveBeenCalled();
 });
 it("reads video partial stages as independent descriptions and never anchors frames",()=>{
  render(<TranscriptionCues proof={{...proof,cues:[],pipeline:{pipeline_state:"partial",visual_results:[{state:"succeeded",sampling_seek_requested_ms:27000,description:"independent frame description"},{state:"failed",sampling_seek_requested_ms:54000,reason:"visual_sample_failed"}]}}}/>);
  expect(screen.getByLabelText("独立视频帧识别结果")).toHaveTextContent("27.000");
  expect(screen.getByText("independent frame description")).toBeInTheDocument();
  expect(screen.getByText(/疑点：抽样帧识别失败/)).toBeInTheDocument();
  const region=screen.getByLabelText("独立视频帧识别结果");expect(region).toHaveTextContent("帧 1：已完成");expect(region).toHaveTextContent("帧 2：失败");expect(region).not.toHaveTextContent(/partial|succeeded|visual_sample_failed/);
  expect(screen.queryByRole("button",{name:"引用时间段"})).not.toBeInTheDocument();
  expect(bridge.call).not.toHaveBeenCalled();
 });
 it("seeks by the fixed source's actual frame time and leaves approximate or invalid positions informational",async()=>{
  const frame={state:"succeeded",source_sha256:proof.revision,frame_sha256:"c".repeat(64),
    timing_precision:"container_pts",sampling_seek_requested_ms:3911,actual_pts_ms:4000};
  const seek=vi.fn();
  render(<TranscriptionCues onTimeSeek={seek} proof={{...proof,durationMs:11735,cues:[],pipeline:{visual_results:[
    frame,
    {...frame,timing_precision:"requested_seek_approximate"},
    {...frame,source_sha256:"d".repeat(64)},
    {...frame,actual_pts_ms:11735},
  ]}}}/>);
  const region=screen.getByLabelText("独立视频帧识别结果");
  expect(region).toHaveTextContent("实际帧时间 4.000 秒");
  expect(screen.getAllByText(/请求时间 3.911 秒（近似）/)).toHaveLength(3);
  expect(screen.getAllByRole("button",{name:/定位到第 .* 帧/})).toHaveLength(1);
  expect(seek).not.toHaveBeenCalled();
  await userEvent.setup().click(screen.getByRole("button",{name:"定位到第 1 帧"}));
  expect(seek).toHaveBeenCalledTimes(1);
  expect(seek).toHaveBeenCalledWith(4);
  expect(bridge.call).not.toHaveBeenCalled();
 });
 it("shows verified frame timeout and HTTP status without exposing provider text",()=>{
  render(<TranscriptionCues proof={{...proof,pipeline:{pipeline_state:"partial",visual_results:[
    {state:"failed",reason:"visual_sample_failed",caption_error_code:"transport_timeout"},
    {state:"failed",reason:"visual_sample_failed",caption_error_code:"http_response",caption_http_status:400},
    {state:"failed",reason:"visual_sample_failed",caption_error_code:"http_response",caption_http_status:"private provider text"},
  ]}}}/>);
  const frames=screen.getByLabelText("独立视频帧识别结果");
  expect(frames).toHaveTextContent("本地视觉请求超时");
  expect(frames).toHaveTextContent("本地视觉服务返回 HTTP 400");
  expect(frames).toHaveTextContent("本地视觉服务返回 HTTP 错误");
  expect(frames).not.toHaveTextContent("private provider text");
 });
 it("accepts only explicitly requested video job proof, not an audio identity",async()=>{
  const content=JSON.stringify({params:{worker_output:{duration_ms:2000,cues:[],pipeline_state:"partial",visual_results:[]}}});
  const output={content,metadata:{kind:"loss_report",sha256:await utf8Sha256(content),byte_length:new TextEncoder().encode(content).length}};
  const state={job_id:proof.jobId,input_ref:"s",attempt:2,state:"succeeded"};
  await expect(transcriptionProof("s",proof.revision,proof.jobId,state,output,{...state,kind:"video"},"video")).resolves.toMatchObject({pipeline:{pipeline_state:"partial"}});
  await expect(transcriptionProof("s",proof.revision,proof.jobId,state,output,{...state,kind:"transcribe"},"video")).rejects.toThrow();
 });

 it("shows processing partial even when yielded cue alignment is complete",()=>{
  render(<TranscriptionCues proof={{...proof,pipeline:{processing_status:"partial",alignment_status:"complete",processing_error:{stage:"segment_iteration",error_type:"RuntimeError"},alignment_issues:[]}}}/>);
  expect(screen.getByLabelText("转写定位状态")).toHaveTextContent("处理状态：部分完成");
  expect(screen.getByRole("cell",{name:"数值37"})).toBeInTheDocument();
  expect(screen.getByRole("button",{name:"引用时间段"})).toBeInTheDocument();
  expect(bridge.call).not.toHaveBeenCalled();
 });

 it("keeps unknown frame states unconfirmed and original phase values available in diagnostics",async()=>{
  const pipeline={processing_status:"future_phase",alignment_status:"unlocated",visual_results:[{state:"future_frame",reason:"future_reason",sampling_seek_requested_ms:1000},{state:"partial",reason:"model_output_truncated",description:"已完成的部分描述"}]};
  render(<TranscriptionCues proof={{...proof,cues:[],pipeline}}/>);const diagnostics=renderHook(useDiagnostics);
  const region=screen.getByLabelText("独立视频帧识别结果");
  expect(region).toHaveTextContent("处理状态：状态未知");expect(region).toHaveTextContent("帧 1：状态未知");expect(region).toHaveTextContent("原因尚未确认，请查看状态与诊断");
  expect(region).toHaveTextContent("帧 2：部分完成");expect(region).toHaveTextContent("疑点：模型描述被截断");expect(region).toHaveTextContent("可用语音原文仍保留");
  expect(region).not.toHaveTextContent(/future_phase|future_frame|future_reason|model_output_truncated/);
  expect(screen.queryByRole("button",{name:"引用时间段"})).not.toBeInTheDocument();
  await userEvent.setup().click(screen.getByRole("button",{name:"状态与诊断：阶段与原始定位记录"}));
  expect(diagnostics.result.current[0].payload).toMatchObject(pipeline);expect(bridge.call).not.toHaveBeenCalled();
 });

});

import { useEffect, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import { RawReceiptButton } from "./DiagnosticConsole";
import type { AnchorDto } from "../api/generated/core-contract";
import { Section } from "./RealData";
import { describeSplit, splitProgressFromWorkerOutput } from "../presentation/mediaEstimate";
import { stateLabel } from "../presentation/labels";

function processingStateLabel(value: unknown): string {
  if (value === "complete") return "已完成";
  if (value === "partial") return "部分完成";
  if (value === "unlocated") return "尚未定位";
  return value === undefined || value === null ? "未提供" : stateLabel(value);
}
function frameReasonLabel(item: Record<string, unknown>): string {
  if (item.reason === "model_output_truncated") return "模型描述被截断";
  if (item.reason === "visual_sample_failed") {
    switch (item.caption_error_code) {
      case "transport_timeout": return "抽样帧识别失败（本地视觉请求超时）";
      case "transport_connection": return "抽样帧识别失败（本地视觉连接中断）";
      case "http_response": {
        const status = item.caption_http_status;
        return typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 599
          ? `抽样帧识别失败（本地视觉服务返回 HTTP ${status}）`
          : "抽样帧识别失败（本地视觉服务返回 HTTP 错误）";
      }
      default: return "抽样帧识别失败";
    }
  }
  return item.reason === undefined || item.reason === null ? "识别未完成" : "原因尚未确认，请查看状态与诊断";
}

// A bounded view of a verified job receipt, never a second persistence DTO.
export interface TranscriptionProof {
  sourceId: string; revision: string; jobId: string; attempt: number; resultSha256: string;
  durationMs: number; cueToleranceMs: number; cues: Array<{ start_ms: number; end_ms: number; text: string }>; pipeline?: Record<string,unknown>;
}

function verifiedFrameTime(item: Record<string, unknown>, proof: TranscriptionProof): number | undefined {
  const time = item.actual_pts_ms;
  if (item.timing_precision !== "container_pts" || item.source_sha256 !== proof.revision
    || typeof item.frame_sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(item.frame_sha256)
    || typeof time !== "number" || !Number.isSafeInteger(time) || time < 0 || time >= proof.durationMs) return;
  return time / 1000;
}

export async function utf8Sha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, "0")).join("");
}
export async function transcriptionProof(sourceId:string, revision:string|undefined,
  jobId:string, state:Record<string,unknown>, lossOutput:Record<string,unknown>, sourceJob:Record<string,unknown>, expectedKind:"transcribe"|"video"="transcribe"):Promise<TranscriptionProof> {
  if (!revision || !/^[a-f0-9]{64}$/i.test(revision) || state.job_id!==jobId || state.input_ref!==sourceId
    || !Number.isSafeInteger(state.attempt) || Number(state.attempt)<1 || state.state!=="succeeded"
    || typeof lossOutput.content!=="string") throw new Error("transcription identity missing");
  if (!sourceJob || sourceJob.job_id!==jobId || sourceJob.input_ref!==sourceId || sourceJob.kind!==expectedKind
    || sourceJob.state!=="succeeded" || sourceJob.attempt!==state.attempt) throw new Error("source job identity mismatch");
  const metadata=lossOutput.metadata as Record<string,unknown>|undefined;
  if (!metadata || metadata.kind!=="loss_report" || metadata.sha256!==await utf8Sha256(lossOutput.content)
    || metadata.byte_length!==new TextEncoder().encode(lossOutput.content).byteLength) throw new Error("transcription receipt digest mismatch");
  const params=JSON.parse(lossOutput.content)?.params;
  const output=params?.worker_output;
  // The engine declares how far its own speech padding may push a measured cue past the
  // container duration. Only that declared window is accepted; an undeclared overflow or a
  // cue beyond it is still an invalid position, so this never becomes a blanket tolerance.
  const workerTolerance=output?.loss_receipt?.params?.cue_duration_tolerance_ms;
  const declared=expectedKind==="video"
    ? params?.asr?.params?.cue_duration_tolerance_ms??workerTolerance
    : workerTolerance;
  const tolerance=Number.isSafeInteger(declared)&&declared>=0&&declared<=2000?declared:0;
  const invalidCue=(cue:unknown):boolean=>{
    if(!cue||typeof cue!=="object")return true;
    const row=cue as Record<string,unknown>;
    const start=row.start_ms,end=row.end_ms;
    return !Number.isSafeInteger(start)||!Number.isSafeInteger(end)
      ||(start as number)<0||(start as number)>=(end as number)
      ||(end as number)>output.duration_ms+tolerance||typeof row.text!=="string";
  };
  if (!output || !Number.isSafeInteger(output.duration_ms) || output.duration_ms<0 || !Array.isArray(output.cues)
    || output.cues.some(invalidCue)) throw new Error("invalid transcription cues");
  const cues:TranscriptionProof["cues"]=output.cues.map((cue:Record<string,unknown>)=>({
    start_ms:cue.start_ms as number, end_ms:cue.end_ms as number, text:cue.text as string,
  }));
  return {sourceId,revision,jobId,attempt:Number(state.attempt),resultSha256:String(metadata.sha256),durationMs:output.duration_ms,cueToleranceMs:tolerance,cues,pipeline:output};
}
export function TranscriptionCues({proof,onTimeSeek,onAnchor}:{proof:TranscriptionProof;onTimeSeek?:(seconds:number)=>void;onAnchor?:(anchor:AnchorDto)=>void}) {
  const [message,setMessage]=useState(""); const [busy,setBusy]=useState(false); const [page,setPage]=useState(0); const epoch=useRef(0);
  useEffect(()=>{epoch.current++;setMessage("");setBusy(false);setPage(0);return()=>{epoch.current++;};},[proof]);
  const hasDuration=Number.isSafeInteger(proof.durationMs)&&proof.durationMs>0;
  async function cite(index:number) {
    if(busy)return; const current=epoch.current; const cue=proof.cues[index];if(!cue||!hasDuration||cue.end_ms>proof.durationMs)return;setBusy(true);
    try {
      const checksum=await utf8Sha256(cue.text);if(current!==epoch.current)return;
      const anchor=await coreCommand<AnchorDto>("anchor_create",{source_id:proof.sourceId,body:{revision:proof.revision,
        position:JSON.stringify({type:"time",job_id:proof.jobId,attempt:proof.attempt,cue_index:index,start_ms:cue.start_ms,end_ms:cue.end_ms,result_sha256:proof.resultSha256}),checksum}});
      if(current!==epoch.current)return;
      const located=JSON.parse(anchor.position);
      if(!anchor.anchor_id||anchor.source_id!==proof.sourceId||anchor.source_revision!==proof.revision
        ||located.type!=="time"||located.job_id!==proof.jobId||located.attempt!==proof.attempt
        ||located.cue_index!==index||located.start_ms!==cue.start_ms||located.end_ms!==cue.end_ms
        ||located.result_sha256!==proof.resultSha256||located.checksum!==checksum)throw new Error("anchor receipt identity mismatch");
      setMessage(anchor.location_status==="located"?"时间与转写回执关联已校验；识别忠实度仍需独立核验。":"时间引用已记录，定位尚未校验。");onAnchor?.(anchor);
    } catch {if(current===epoch.current)setMessage("时间引用未确认，请保留转写结果后重试。");}
    finally {if(current===epoch.current)setBusy(false);}
  }
  // A recording that was transcribed in segments may have been reopened before the last segment
  // ran; the transcript below would then be only the part that finished, so it says so here rather
  // than looking like the whole recording.
  const split=splitProgressFromWorkerOutput(proof.pipeline);
  return <Section title="真实转写时间段"><p>来自成功任务 {proof.jobId}，尝试 {proof.attempt}；定位校验不代表识别正确。</p>
    {/* A property of the persisted receipt (this transcript covers only the finished windows), stated
        in plain text every time the panel opens. The panel's announce path is the message below, so a
        reopen never re-announces the same partial-coverage fact. */}
    {split&&split.status!=="complete"?<p>{describeSplit(split)}</p>:null}
    {proof.cues.length?<><table className="data-table"><thead><tr><th>时间</th><th>转写文本</th><th>操作</th></tr></thead><tbody>{proof.cues.slice(page*30,(page+1)*30).map((cue,offset)=>{const index=page*30+offset;
      const outside=hasDuration&&cue.end_ms>proof.durationMs;
      return <tr key={index}><td>{(cue.start_ms/1000).toFixed(3)}–{(cue.end_ms/1000).toFixed(3)} 秒{outside?<span>（超出容器 {((cue.end_ms-proof.durationMs)/1000).toFixed(3)} 秒，按引擎声学填充保留）</span>:null}</td><td>{cue.text}</td><td>{onTimeSeek&&hasDuration&&cue.start_ms<proof.durationMs?<button onClick={()=>onTimeSeek(cue.start_ms/1000)}>定位到媒体时间</button>:null}
      {hasDuration&&!outside?<button disabled={busy} onClick={()=>void cite(index)}>引用时间段</button>
        :<span>{outside?"结束时间超出媒体时长，无法建立固定时间引用。":"媒体时长未确认，暂无法建立固定时间引用。"}</span>}</td></tr>;})}</tbody></table>{proof.cues.length>30?<nav aria-label="转写时间段分页"><button disabled={page===0} onClick={()=>setPage(value=>value-1)}>上一组时间段</button><span>{page+1} / {Math.ceil(proof.cues.length/30)}</span><button disabled={(page+1)*30>=proof.cues.length} onClick={()=>setPage(value=>value+1)}>下一组时间段</button></nav>:null}</>:<p>没有通过时间范围校验的语音片段；原始文本与无法定位记录仍在损失回执，不能据此判断没有语音。</p>}
    {proof.pipeline?<section aria-label={Array.isArray(proof.pipeline.visual_results)?"独立视频帧识别结果":"转写定位状态"}>
      <p>处理状态：{processingStateLabel(proof.pipeline.pipeline_state??proof.pipeline.processing_status??proof.pipeline.alignment_status)}；未定位片段：{Array.isArray(proof.pipeline.alignment_issues)?proof.pipeline.alignment_issues.length:0}。</p>
      {Array.isArray(proof.pipeline.visual_results) ? <>
        <p>抽样帧描述与语音原文独立；未抽样区间没有视觉分析。</p>
        <ul>{proof.pipeline.visual_results.map((entry: unknown, index: number) => {
          const item = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
          const frameTime = hasDuration ? verifiedFrameTime(item, proof) : undefined;
          const requested = item.sampling_seek_requested_ms;
          return <li key={index}>
            <p>帧 {index + 1}：{processingStateLabel(item.state)}。{frameTime !== undefined
              ? `实际帧时间 ${frameTime.toFixed(3)} 秒。`
              : typeof requested === "number" && Number.isFinite(requested)
                ? `请求时间 ${(requested / 1000).toFixed(3)} 秒（近似）。`
                : "帧时间未知。"}</p>
            {onTimeSeek && frameTime !== undefined
              ? <button onClick={() => onTimeSeek(frameTime)}>定位到第 {index + 1} 帧</button> : null}
            {typeof item.description === "string" ? <p>{item.description}</p> : null}
            {item.state !== "succeeded" ? <p>疑点：{frameReasonLabel(item)}；可用语音原文仍保留。</p>
              : <p>模型描述仍需语义核验。</p>}
          </li>;
        })}</ul>
      </> : null}
      {Array.isArray(proof.pipeline.alignment_issues)&&proof.pipeline.alignment_issues.length?<p>原始转写含无法定位的片段；正文没有截断，不提供这些片段的时间引用。</p>:null}
      <RawReceiptButton label="阶段与原始定位记录" payload={{state:proof.pipeline.pipeline_state,processing_status:proof.pipeline.processing_status,alignment_status:proof.pipeline.alignment_status,stages:proof.pipeline.stages,processing_error:proof.pipeline.processing_error,alignment_issues:proof.pipeline.alignment_issues,visual_results:proof.pipeline.visual_results}} />
    </section>:null}
    {message?<p role="status">{message}</p>:null}</Section>;
}

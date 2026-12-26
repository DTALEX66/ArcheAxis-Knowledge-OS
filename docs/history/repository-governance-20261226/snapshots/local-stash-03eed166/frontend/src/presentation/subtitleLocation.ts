import { verifiedJobOutput } from "./jobContentExecution";
import { utf8Sha256 } from "../components/TranscriptionCues";

export function timeLabel(ms:number) {
  const n=(v:number,d=2)=>String(v).padStart(d,"0");
  return `${n(Math.floor(ms/3600000))}:${n(Math.floor(ms/60000)%60)}:${n(Math.floor(ms/1000)%60)}.${n(ms%1000,3)}`;
}

export function subtitleTiming(location:Record<string,unknown>) {
  const {type,job_id,attempt,cue_index,start_ms,end_ms,result_sha256,checksum}=location;
  if(type!=="time"||typeof job_id!=="string"||!job_id||
    typeof attempt!=="number"||!Number.isSafeInteger(attempt)||attempt<1||
    typeof cue_index!=="number"||!Number.isSafeInteger(cue_index)||cue_index<0||
    typeof start_ms!=="number"||!Number.isSafeInteger(start_ms)||start_ms<0||
    typeof end_ms!=="number"||!Number.isSafeInteger(end_ms)||end_ms<=start_ms||
    typeof result_sha256!=="string"||!/^[a-f0-9]{64}$/.test(result_sha256)||
    typeof checksum!=="string"||!/^[a-f0-9]{64}$/.test(checksum)) return null;
  return {job_id,attempt,cue_index,start_ms,end_ms,result_sha256,checksum,label:`${timeLabel(start_ms)} – ${timeLabel(end_ms)}`};
}

// Absent on a runtime-enabled Core. An explicit null means the worker-less
// projection could not supply valid evidence and must not trigger a fallback.
export function savedSubtitleOutputs(transform: Record<string, unknown>) {
  const saved = transform.subtitle_readback;
  if (saved === undefined) return null;
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw new Error("missing saved subtitle evidence");
  const row = saved as Record<string, unknown>;
  return {job: row.job, loss: row.loss_report, text: {content: transform.content, metadata: row.text_metadata}};
}

export async function subtitleLocation(sourceId:string, revision:string, location:Record<string,unknown>, job:unknown, transform:unknown, loss:unknown, text:unknown) {
  const pin=subtitleTiming(location);
  if(!pin) return null;
  const j=job as Record<string,unknown>|null, t=transform as Record<string,unknown>|null;
  if(j?.job_id!==pin.job_id||j.input_ref!==sourceId||j.state!=="succeeded"||j.attempt!==pin.attempt||
     t?.job_id!==pin.job_id||t.source_id!==sourceId||t.raw_sha256!==revision) return null;
  try {
    const [receipt,body]=await Promise.all([verifiedJobOutput(loss,"loss_report"),verifiedJobOutput(text,"text")]);
    if(receipt.metadata.sha256!==pin.result_sha256||t.content!==body.content) return null;
    const facts=JSON.parse(receipt.content);
    const cues=facts?.params?.worker_structure;
    if(!Array.isArray(cues)) return null;
    const cue=cues[pin.cue_index];
    if(cue?.kind!=="cue"||cue.offset_ms!==pin.start_ms||cue.duration_ms!==pin.end_ms-pin.start_ms||
      !Number.isSafeInteger(cue.char_start)||!Number.isSafeInteger(cue.char_end)||
      cue.char_start<0||cue.char_end<=cue.char_start) return null;
    const chars=Array.from(body.content);
    if(cue.char_end>chars.length) return null;
    const quote=chars.slice(cue.char_start,cue.char_end).join("");
    if(await utf8Sha256(quote)!==pin.checksum) return null;
    return {sourceId,revision,index:pin.cue_index,label:pin.label,quote};
  }catch{return null;}
}

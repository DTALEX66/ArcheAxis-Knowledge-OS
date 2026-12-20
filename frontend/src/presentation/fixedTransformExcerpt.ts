import type { AnchorResolutionDto, SourceDto } from "../api/generated/core-contract";
import { pinnedSuccess, verifiedJobOutput } from "./jobContentExecution";

type Selection = {jobId:string;transformId:number;start:number;end:number;quote:string};
type SourcePin = Pick<SourceDto,"source_id"|"source_revision"|"sha256">;
const hex = /^[a-f0-9]{64}$/;
function record(value:unknown):Record<string,unknown> {
  if (!value || typeof value!=="object" || Array.isArray(value)) throw new Error("invalid transform evidence");
  return value as Record<string,unknown>;
}

/** Offsets in the frozen transform text, not the original file or textarea. */
export function transformSelection(raw:string):Selection {
  const value=record(JSON.parse(raw));
  const {schema,job_id,transform_id,selection_start_utf16:start,selection_end_utf16:end,quote}=value;
  if (schema!=="archeaxis.transform-text-selection/v1" ||
    typeof job_id!=="string" || !/^[A-Za-z0-9_.-]{1,256}$/.test(job_id) || job_id==="." || job_id===".." ||
    typeof transform_id!=="number" || !Number.isSafeInteger(transform_id) || transform_id<1 ||
    typeof start!=="number" || typeof end!=="number" || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
    start<0 || end<=start || typeof quote!=="string" || quote.length!==end-start)
    throw new Error("invalid fixed transform selection");
  return {jobId:job_id,transformId:transform_id,start,end,quote};
}

function fixedPosition(proof:AnchorResolutionDto,source:SourcePin,anchorId:string) {
  if (proof.source_id!==source.source_id || proof.anchor_id!==anchorId ||
    proof.source_revision!==source.source_revision || proof.current_source_revision!==source.source_revision ||
    proof.status!=="CURRENT" || proof.scope!=="locator_provenance_only" || typeof proof.position!=="string")
    throw new Error("fixed transform anchor is not current");
  return proof.position;
}

/** Verify receipts obtained around an exact job read. Does not fetch, modify or locate raw bytes. */
export async function verifyFixedTransformReadback({source,anchorId,anchorBefore,anchorAfter,jobBefore,jobAfter,transform,output}:{
  source:SourcePin;anchorId:string;anchorBefore:AnchorResolutionDto;anchorAfter:AnchorResolutionDto;
  jobBefore:unknown;jobAfter:unknown;transform:unknown;output:unknown;
}) {
  if (!hex.test(source.source_revision) || !hex.test(source.sha256)) throw new Error("invalid original identity");
  const raw=fixedPosition(anchorBefore,source,anchorId);
  const selected=transformSelection(raw);
  if (fixedPosition(anchorAfter,source,anchorId)!==raw) throw new Error("fixed transform position changed");
  const before=record(jobBefore),after=record(jobAfter);
  pinnedSuccess(before,selected.jobId,source.source_id);
  pinnedSuccess(after,selected.jobId,source.source_id);
  if (before.attempt!==after.attempt || before.request_id!==after.request_id)
    throw new Error("fixed transform job attempt changed");
  const item=record(transform);
  if (item.job_id!==selected.jobId || item.source_id!==source.source_id ||
    item.raw_sha256!==source.sha256 || item.transform_id!==selected.transformId)
    throw new Error("wrong fixed transform identity");
  const {content,metadata}=await verifiedJobOutput(output,"text");
  if (content!==item.content) throw new Error("fixed transform does not match persisted output");
  // A Rust UTF-8 string contains only Unicode scalars. JS boundaries must not cut an astral character.
  const splitsPair=(at:number)=>at>0&&at<content.length&&/[\uD800-\uDBFF]/.test(content[at-1])&&/[\uDC00-\uDFFF]/.test(content[at]);
  if (selected.end>content.length || splitsPair(selected.start) || splitsPair(selected.end) ||
    content.slice(selected.start,selected.end)!==selected.quote ||
    new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(new TextEncoder().encode(selected.quote))!==selected.quote)
    throw new Error("fixed UTF-16 excerpt does not match");
  return {jobId:selected.jobId,transformId:selected.transformId,attempt:before.attempt as number,
    outputSha256:metadata.sha256 as string,before:content.slice(0,selected.start),quote:selected.quote,after:content.slice(selected.end)};
}

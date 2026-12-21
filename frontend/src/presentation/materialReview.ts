import { coreCommand } from "../api/core";
import type { AnchorDto, DocumentDto, OriginalDto } from "../api/generated/core-contract";
import { sameValue, sha256, verifiedOriginal } from "./exchangeProof";
import { savedSubtitleOutputs, subtitleLocation, subtitleTiming } from "./subtitleLocation";

export type ReviewScope = { workspace_id: string; restore_epoch: string };
export type Pin = { source_id: string; source_revision: string; anchor_id: string; quote: string; origin: string };
export type Action = "pending" | "checked" | "confirmed" | "revised";
type Target = Pick<DocumentDto, "document_id" | "version" | "content_sha256">;
export type Decision = Target & ReviewScope & {
  expected_revision: number; action: Action; issue_id: string; subject: string; unit: string;
  target: Pin; evidence: Pin[]; note: string;
};
export type Review = ReviewScope & {
  status: Action | "unreviewed" | "needs_review"; revision: number;
  record: {decision: Decision; recorded_at: string; revision: number} | null;
  human_checked: boolean; confirmed_for_course: boolean;
  locations: (Omit<Pin,"origin"> & {position: Record<string, unknown>})[];
};

export async function issueKey(name: string) {
  const key = name.trim().normalize();
  if (!key || key.length > 120) throw new Error("请填写疑点名称。");
  return /^[a-zA-Z0-9_.-]+$/.test(key) && !key.startsWith("issue_sha_")
    ? key : "issue_sha_" + await sha256(new TextEncoder().encode(key));
}

export function reviewKey(doc: Target, issue_id: string) {
  return { document_id: doc.document_id, version: doc.version, issue_id };
}

function verify(value: Review, doc: DocumentDto, scope: ReviewScope, issue: string) {
  const reject = () => { throw new Error("校对记录与当前资料或工作区不符，请重新读取。"); };
  if (!scope.workspace_id || !scope.restore_epoch || value.workspace_id !== scope.workspace_id
    || value.restore_epoch !== scope.restore_epoch || !Array.isArray(value.locations)
    || !Number.isSafeInteger(value.revision) || value.revision < 0) reject();
  if (!value.record) {
    if (value.status !== "unreviewed" || value.revision !== 0 || value.human_checked !== false
      || value.confirmed_for_course !== false || value.locations.length) reject();
    return value;
  }
  const d = value.record.decision;
  if (value.revision !== value.record.revision || value.revision !== d.expected_revision + 1
    || d.issue_id !== issue || d.document_id !== doc.document_id || d.version !== doc.version
    || d.content_sha256 !== doc.content_sha256 || !doc.source_id || !doc.source_revision
    || d.target.source_id !== doc.source_id || d.target.source_revision !== doc.source_revision
    || !Array.isArray(d.evidence) || !["pending","checked","confirmed","revised"].includes(d.action)
    || typeof d.subject !== "string" || typeof d.unit !== "string" || typeof d.note !== "string") reject();
  if (value.status === "needs_review") {
    if (value.human_checked !== false || value.confirmed_for_course !== false) reject();
    return value;
  }
  if (d.workspace_id !== scope.workspace_id || d.restore_epoch !== scope.restore_epoch
    || d.action !== value.status || value.human_checked !== (d.action !== "pending")
    || value.confirmed_for_course !== (d.action === "confirmed")
    || (d.action !== "pending" && d.evidence.length < (d.action === "checked" ? 1 : 2))) reject();
  const pins = [d.target, ...d.evidence];
  if (pins.length !== value.locations.length || new Set(pins.map(p=>p.source_revision)).size !== pins.length) reject();
  pins.forEach((pin,i) => {
    const place = value.locations[i];
    if (!pin.anchor_id || !pin.source_id || !/^[0-9a-f]{64}$/.test(pin.source_revision) || !pin.quote.trim()
      || !pin.origin || !place.position?.type || place.anchor_id !== pin.anchor_id || place.quote !== pin.quote
      || place.source_id !== pin.source_id || place.source_revision !== pin.source_revision) reject();
  });
  return value;
}

export async function readReview(doc: DocumentDto, scope: ReviewScope, issue: string) {
  return verify(await coreCommand<Review>("material_review_read", {body: reviewKey(doc,issue)}), doc, scope, issue);
}

export async function recordReview(doc: DocumentDto, input: Decision) {
  const receipt = await coreCommand<Review>("material_review_record", {body:input});
  const latest = await readReview(doc, input, input.issue_id);
  if (!sameValue(receipt,latest) || !sameValue(latest.record?.decision,input)
      || latest.status !== input.action || latest.revision !== input.expected_revision+1) {
    throw new Error("校对结果尚未核实。");
  }
  return latest;
}

export function reviewSubtitleLabel(position:Record<string,unknown>) {
  const timing = subtitleTiming(position);
  return timing ? "字幕 " + (timing.cue_index + 1) + " · " + timing.label : null;
}

async function subtitleEvidence(source_id:string, job_id:string) {
  const transform = await coreCommand<Record<string,unknown>>("source_job_transform",{source_id,job_id});
  const saved = savedSubtitleOutputs(transform);
  if (saved) return {transform,...saved};
  const [job,loss,text] = await Promise.all([
    coreCommand("jobs_get",{job_id}),
    coreCommand("job_output",{job_id,kind:"loss_report"}),
    coreCommand("job_output",{job_id,kind:"text"}),
  ]);
  return {transform,job,loss,text};
}

export async function sourceExcerpts(source_id:string, source_revision:string) {
  const [asset, rows] = await Promise.all([
    coreCommand<OriginalDto>("source_original",{source_id}),
    coreCommand<{anchors: AnchorDto[]}>("anchors_list",{source_id}),
  ]);
  const bytes = await verifiedOriginal({source_id,sha256:source_revision},asset);
  const excerpts: Pin[] = [];
  // Keep display labels out of the strict Pin payload and caches local to this read.
  const labels = new Map<string,string>();
  const jobs = new Map<string,ReturnType<typeof subtitleEvidence>>();
  const byJob = new Map<string,{index:number;pin:Pin}[]>();
  let unavailable = 0;
  for(const anchor of rows.anchors) {
    if (anchor.source_id !== source_id || anchor.source_revision !== source_revision || !anchor.anchor_id) continue;
    try {
      const p = JSON.parse(anchor.position);
      if (p.type === "time" && /\.(srt|vtt)$/i.test(asset.name)) {
        const timing = subtitleTiming(p);
        const label = reviewSubtitleLabel(p);
        if (anchor.location_status !== "located" || p.location_status !== "located" || !timing || !label) {
          unavailable++;
          continue;
        }
        const result = jobs.get(timing.job_id) ?? subtitleEvidence(source_id,timing.job_id);
        jobs.set(timing.job_id,result);
        const {transform,job,loss,text} = await result;
        const cue = await subtitleLocation(source_id,source_revision,p,job,transform,loss,text);
        if (!cue?.quote.trim() || new TextEncoder().encode(cue.quote).length > 8192) {
          unavailable++;
          continue;
        }
        labels.set(anchor.anchor_id,label);
        const group = byJob.get(timing.job_id) ?? [];
        group.push({index:cue.index,pin:{source_id,source_revision,anchor_id:anchor.anchor_id,origin:"",quote:cue.quote}});
        byJob.set(timing.job_id,group);
        continue;
      }
      if (p.location_status !== "located" || p.type !== "text" || !Number.isSafeInteger(p.start)
        || !Number.isSafeInteger(p.end) || p.start < 0 || p.end <= p.start || p.end > bytes.length || p.end-p.start > 8192) continue;
      const selected = bytes.subarray(p.start,p.end);
      const quote = new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(selected);
      if (quote.trim() && await sha256(selected) === p.checksum) {
        excerpts.push({source_id,source_revision,anchor_id:anchor.anchor_id,origin:"",quote});
      }
    } catch { unavailable++; }
  }
  // Anchor creation order can differ from subtitle order, even within a second.
  for (const group of byJob.values()) {
    for (const row of group.sort((a,b)=>a.index-b.index)) excerpts.push(row.pin);
  }
  return {bytes,excerpts,labels,unavailable};
}

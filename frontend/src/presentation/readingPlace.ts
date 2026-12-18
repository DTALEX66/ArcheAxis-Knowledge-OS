import { coreCommand } from "../api/core";
import { ApiError } from "../api/client";
import { verifiedJobOutput } from "./jobContentExecution";
import { utf8Sha256 } from "../components/TranscriptionCues";
import type { AnchorResolutionDto, DocumentDto, SourceDto } from "../api/generated/core-contract";
import { sheetAddress } from "./sheetAddress";
import { subtitleTiming } from "./subtitleLocation";
import type { SourceJourneyTarget } from "./sourceJourney";

export type Place = Required<Pick<SourceJourneyTarget, "source_id" | "source_revision" | "sha256" | "resume">>;
type DocumentPlace = {kind:"document";document_id:string;version:number;block_id:string;content_sha256:string;paragraph:number};
type PagePlace = Omit<Place,"resume"> & {pdfPage:number};
type Identity = {workspace_id: string; restore_epoch: string};
export const placeChanged = "aaos-reading-place-changed";

function keyOf(scope: Identity) {
  if (!scope.workspace_id || !scope.restore_epoch) throw Error("工作区身份未确认");
  return "aaos.reading-place.v1." + JSON.stringify([scope.workspace_id,scope.restore_epoch]);
}

// A local UI preference, never an authoring operation or an implicit citation.
export function savePlace(scope: Identity, place: Place | DocumentPlace | PagePlace) {
  const key = keyOf(scope);
  const raw = JSON.stringify(place);
  localStorage.setItem(key, raw);
  if (localStorage.getItem(key) !== raw) throw Error("未读回位置");
  window.dispatchEvent(new Event(placeChanged));
}

export function citationLabel(source:SourceDto, raw:string) {
  const loc=JSON.parse(raw);
  if (/\.ods$/i.test(source.original_name) && loc.type==="format_location" && loc.kind==="odf_table_cell"
      && typeof loc.path==="string" && /^.+\/r[1-9]\d*c[1-9]\d*$/.test(loc.path)) return sheetAddress(loc.path);
  if (/\.pdf$/i.test(source.original_name) && loc.type==="pdf_line" && Array.isArray(loc.path)
      && /^page-[1-9]\d*$/.test(loc.path[0])) return "第 "+loc.path[0].slice(5)+" 页";
  const cue=subtitleTiming(loc);
  if (cue && /\.(srt|vtt)$/i.test(source.original_name)) return "字幕 "+(cue.cue_index+1)+" · "+cue.label;
  if (/\.(md|txt)$/i.test(source.original_name) && loc.type==="text" && Number.isSafeInteger(loc.start)
      && Number.isSafeInteger(loc.end) && loc.start>=0 && loc.start<loc.end) return "正文 · 字节 "+loc.start+"–"+loc.end;
  return null;
}

type SourcePin = Pick<Place, "source_id" | "source_revision" | "sha256">;
type ReadFailure = {error:string; retry?:boolean};
export type SavedReading = {
  document?:DocumentPlace;
  documentTitle?:string;
  source?:SourceDto;
  target?:Place | PagePlace;
  label?:string;
  error?:string;
  retry?:boolean;
};
const validId = (id:unknown) => typeof id==="string" && /^[A-Za-z0-9_-]{1,128}$/.test(id);
const validHash = (hash:unknown) => typeof hash==="string" && /^[a-f0-9]{64}$/.test(hash);

// Neither the recent files nor the anchor inventory is an exhaustive index.
export async function readPinnedSource(pin:SourcePin):Promise<{source:SourceDto} | ReadFailure> {
  if (!validId(pin.source_id) || !validHash(pin.source_revision) || !validHash(pin.sha256))
    return {error:"保存的原件版本信息不完整，原记录保留。"};
  try {
    const source = await coreCommand<SourceDto>("source_get", {source_id:pin.source_id});
    if (source.source_id!==pin.source_id || source.source_revision!==pin.source_revision || source.sha256!==pin.sha256)
      return {error:"固定版本不可用，未切换到新版。"};
    return {source};
  } catch (error) {
    return error instanceof ApiError && error.status===404
      ? {error:"找不到已保存的原件，请在资料库核对。"}
      : {error:"暂时无法核对原件，已保存的位置保留。",retry:true};
  }
}

export async function resolvePosition(source:SourceDto, anchor:Place["resume"]) {
  const proof = await coreCommand<AnchorResolutionDto>("anchor_resolve", {
    source_id:source.source_id, anchor_id:anchor.anchor_id,
  });
  if (proof.source_id!==source.source_id || proof.anchor_id!==anchor.anchor_id ||
      proof.scope!=="locator_provenance_only" || proof.status!=="CURRENT" ||
      proof.source_revision!==source.source_revision || proof.current_source_revision!==source.source_revision ||
      proof.position!==anchor.position) return null;
  return proof.position;
}

async function readPinnedDocument(pin:DocumentPlace):Promise<SavedReading> {
  // Recent documents only describe the latest revision. Verify the saved one before showing its title.
  let snapshot:DocumentDto;
  try {
    snapshot=await coreCommand<DocumentDto>("document_version",{document_id:pin.document_id,version:pin.version});
  } catch (error) {
    return error instanceof ApiError && error.status===404
      ? {error:"找不到已保存的文档版本，原位置保留。"}
      : {error:"暂时无法核对文档版本，原位置保留。",retry:true};
  }
  if (snapshot?.document_id!==pin.document_id || snapshot.version!==pin.version ||
      snapshot.content_sha256!==pin.content_sha256 || typeof snapshot.title!=="string")
    return {error:"固定文档版本不符，未切换到新版。"};
  // SavedParagraph numbers nonempty paragraphs, excluding headings and other blocks.
  const blocks=Array.isArray(snapshot.blocks) ? snapshot.blocks : [];
  const paragraphs=blocks.filter(block=>block?.kind==="paragraph" && typeof block.text_projection==="string" && block.text_projection.trim() && block.block_id);
  if (paragraphs[pin.paragraph-1]?.block_id!==pin.block_id || blocks.filter(block=>block?.block_id===pin.block_id).length!==1)
    return {error:"固定版本中找不到对应段落，原位置保留。"};
  return {document:pin, documentTitle:snapshot.title.trim() || "未命名文档",
    label:"固定文档 V"+pin.version+" · 第 "+pin.paragraph+" 段"};
}

export async function readPlace(scope: Identity):Promise<SavedReading> {
  try {
    const raw = localStorage.getItem(keyOf(scope));
    if (raw === null) return {};
    const p: Place | DocumentPlace | PagePlace = JSON.parse(raw);
    if ("kind" in p) {
      if (p.kind!=="document" || !Number.isSafeInteger(p.version) || p.version<1 ||
          typeof p.document_id!=="string" || !p.document_id || typeof p.block_id!=="string" || !p.block_id ||
          !Number.isSafeInteger(p.paragraph) || p.paragraph<1 || !validHash(p.content_sha256))
        return {error:"保存的文档版本或段落信息不完整，原记录保留。"};
      return await readPinnedDocument(p);
    }
    const lookup = await readPinnedSource(p);
    if ("error" in lookup) return lookup;
    const {source} = lookup;
    if ("pdfPage" in p) {
      if ("resume" in p || !Number.isSafeInteger(p.pdfPage) || p.pdfPage<1 || !/\.pdf$/i.test(source.original_name))
        return {error:"已保存的页码无法识别，原记录保留。"};
      return {source,label:"第 "+p.pdfPage+" 页",target:{source_id:p.source_id,source_revision:p.source_revision,sha256:p.sha256,pdfPage:p.pdfPage}};
    }
    if (!validId(p.resume?.anchor_id) || typeof p.resume.position !== "string")
      return {error:"引文位置不完整，原记录保留。"};
    const label = citationLabel(source, p.resume.position);
    if (!label) return {error:"已存位置无法识别，请重新选择。"};
    try {
      if (!await resolvePosition(source,p.resume))
        return {error:"保存的引文与原位置不符，原记录保留。"};
    } catch (error) {
      return error instanceof ApiError && error.status===404
        ? {error:"找不到该版本的已保存引文，原记录保留。"}
        : {error:"暂时无法核对引文，原记录保留。",retry:true};
    }
    return {source, label, target:{source_id:source.source_id,source_revision:source.source_revision,
      sha256:source.sha256,resume:{anchor_id:p.resume.anchor_id,position:p.resume.position}}};
  } catch {
    return {error:"无法读取保存的阅读位置，原记录保留。"};
  }
}

export type OdsCell = {job_id:string; attempt:number; path:string; value:string};
export function odsCellFromPosition(raw:string, value:string):OdsCell|undefined {
  const p=JSON.parse(raw);
  if(p?.type!=="format_location"||p.kind!=="odf_table_cell")return undefined;
  if(p.location_status!=="located"||typeof p.path!=="string"||!/^.+\/r[1-9]\d*c[1-9]\d*$/.test(p.path)
    ||typeof p.job_id!=="string"||!p.job_id||!Number.isSafeInteger(p.attempt)||p.attempt<1)throw new Error("ODS locator");
  return {job_id:p.job_id,attempt:p.attempt,path:p.path,value};
}

// Read the pinned extraction again. Never substitute an equal value from a
// different worksheet, a newer job, or the authored quote for the original.
export async function readOdsCell(sourceId:string, cell:OdsCell, checksum?:string):Promise<OdsCell> {
  const {job_id,attempt,path}=cell;
  const [job,raw]=await Promise.all([
    coreCommand<Record<string,unknown>>("jobs_get",{job_id}),
    coreCommand("job_output",{job_id,kind:"loss_report"}),
  ]);
  if(job.job_id!==job_id||job.input_ref!==sourceId||job.state!=="succeeded"||job.attempt!==attempt)throw new Error("ODS job identity");
  const loss=await verifiedJobOutput(raw,"loss_report");
  const facts=JSON.parse(loss.content)?.params?.format;
  if(facts?.format!=="ods"||!Array.isArray(facts.locations))throw new Error("ODS receipt");
  const matches=facts.locations.filter((node:Record<string,unknown>)=>node?.kind==="odf_table_cell"&&node.path===path);
  const node=matches[0];
  if(matches.length!==1||path!==`${node.sheet}/r${node.row}c${node.column}`||typeof node.value!=="string"||!node.value.trim())throw new Error("ODS cell identity");
  if (checksum===undefined) {
    if (node.value!==cell.value) throw new Error("ODS quote mismatch");
  } else if (await utf8Sha256(node.value)!==checksum) throw new Error("ODS cell checksum mismatch");
  return {job_id,attempt,path:node.path,value:node.value};
}

export function pdfPageFromPosition(raw: string): number | undefined {
  const position = JSON.parse(raw);
  const path = position?.type === "pdf_line" && position.path?.[0];
  if (typeof path !== "string" || !/^page-[1-9]\d*$/.test(path)) return undefined;
  const page = Number(path.slice(5));
  return Number.isSafeInteger(page) ? page : undefined;
}

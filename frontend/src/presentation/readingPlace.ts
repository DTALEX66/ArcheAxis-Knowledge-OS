import { coreCommand } from "../api/core";
import { isOdsCellPath, matchesPinnedLocator, pdfLinePage, readPdfPageProof, type ReadingSnapshot } from "./coreReadingPlace";
import { ApiError } from "../api/client";
import { verifiedJobOutput } from "./jobContentExecution";
import { utf8Sha256 } from "../components/TranscriptionCues";
import type { AnchorResolutionDto, DocumentDto, SourceDto } from "../api/generated/core-contract";
import { sheetAddress } from "./sheetAddress";
import { subtitleTiming } from "./subtitleLocation";
import type { SourceJourneyTarget } from "./sourceJourney";

export type Place = Required<Pick<SourceJourneyTarget, "source_id" | "source_revision" | "sha256" | "resume">>;
type PdfPageTarget = Required<Pick<SourceJourneyTarget,"source_id"|"source_revision"|"sha256"|"pdfPage"|"pdfPageCount">>;
type DocumentPlace = {kind:"document";document_id:string;version:number;block_id:string;content_sha256:string;paragraph:number};
export function citationLabel(source:SourceDto, raw:string) {
  const loc=JSON.parse(raw);
  if (/\.ods$/i.test(source.original_name) && loc.type==="format_location" && loc.kind==="odf_table_cell"
      && isOdsCellPath(loc.path)) return sheetAddress(loc.path);
  if (/\.pdf$/i.test(source.original_name) && loc.type==="pdf_line") {
    const page=pdfLinePage(loc.path);
    return page===undefined ? null : "第 "+page+" 页";
  }
  const cue=subtitleTiming(loc);
  if (cue && /\.(srt|vtt)$/i.test(source.original_name)) return "字幕 "+(cue.cue_index+1)+" · "+cue.label;
  if (/\.(md|txt)$/i.test(source.original_name) && loc.type==="text" && Number.isSafeInteger(loc.start)
      && Number.isSafeInteger(loc.end) && loc.start>=0 && loc.start<loc.end) return "正文 · 字节 "+loc.start+"–"+loc.end;
  return null;
}

type SourcePin = Pick<Place, "source_id" | "source_revision" | "sha256">;
type FailureKind = "unavailable" | "refused" | "unknown";
type ReadFailure = {error:string; retry?:boolean; failureKind?:FailureKind};
export type FixedReading =
  | {kind:"source"; target:SourcePin; verifiedPage?:{page:number;pageCount:number}}
  | {kind:"document"; target:Pick<DocumentPlace,"document_id"|"version"|"content_sha256">};

/** A page-only recovery is read-only navigation, never an exact line resume or a new bookmark. */
export function fixedSourceOpenTarget(recovery:Extract<FixedReading,{kind:"source"}>):SourceJourneyTarget {
  const page=recovery.verifiedPage;
  return page ? {...recovery.target,pdfPage:page.page,pdfPageCount:page.pageCount}
    : {...recovery.target,originalOnly:true};
}
export function fixedPageRecoveryLabel(recovery:FixedReading|undefined):string|undefined {
  return recovery?.kind==="source"&&recovery.verifiedPage
    ? "打开固定 PDF 第 "+recovery.verifiedPage.page+" 页（不定位行）" : undefined;
}

function commandFailure(error:unknown, missing:string, unknown:string):ReadFailure {
  if (error instanceof ApiError) {
    if (error.status===401 || error.status===403)
      return {error:"读取请求被拒绝，已保存的位置保留。",failureKind:"refused"};
    if (error.status===404) return {error:missing,failureKind:"unavailable"};
  }
  return {error:unknown,failureKind:"unknown",retry:true};
}
export type SavedReading = {
  document?:DocumentPlace;
  documentTitle?:string;
  source?:SourceDto;
  target?:Place|PdfPageTarget;
  presence?:"empty"|"no_place";
  label?:string;
  error?:string;
  retry?:boolean;
  failureKind?:FailureKind;
  fixedReading?:FixedReading;
};
const validId = (id:unknown) => typeof id==="string" && /^[A-Za-z0-9_-]{1,128}$/.test(id);
const validHash = (hash:unknown) => typeof hash==="string" && /^[a-f0-9]{64}$/.test(hash);

/** Optional, read-only eligibility on the exact source. Old Hosts reject the
 * nonempty GET; callers keep page save unavailable instead of inventing proof. */
export async function verifiedPdfPageCount(pin:SourcePin):Promise<number> {
  if (!validId(pin.source_id)||!validHash(pin.source_revision)||pin.sha256!==pin.source_revision)throw Error("PDF source identity");
  const proof=await coreCommand("reading_place_read",{source_id:pin.source_id,source_revision:pin.source_revision});
  return readPdfPageProof(proof,pin).page_count;
}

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
    return commandFailure(error,"找不到已保存的原件，请在资料库核对。","暂时无法核对原件，已保存的位置保留。");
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
    return commandFailure(error,"找不到已保存的文档版本，原位置保留。","暂时无法核对文档版本，原位置保留。");
  }
  if (snapshot?.document_id!==pin.document_id || snapshot.version!==pin.version ||
      snapshot.content_sha256!==pin.content_sha256 || typeof snapshot.title!=="string")
    return {error:"固定文档版本不符，未切换到新版。"};
  // SavedParagraph numbers nonempty paragraphs, excluding headings and other blocks.
  const blocks=Array.isArray(snapshot.blocks) ? snapshot.blocks : [];
  const paragraphs=blocks.filter(block=>block?.kind==="paragraph" && typeof block.text_projection==="string" && block.text_projection.trim() && block.block_id);
  if (paragraphs[pin.paragraph-1]?.block_id!==pin.block_id || blocks.filter(block=>block?.block_id===pin.block_id).length!==1)
    return {error:"固定版本中找不到对应段落，原位置保留。",documentTitle:snapshot.title.trim() || "未命名文档",
      fixedReading:{kind:"document", target:{document_id:pin.document_id,version:pin.version,content_sha256:pin.content_sha256}}};
  return {document:pin, documentTitle:snapshot.title.trim() || "未命名文档",
    label:"固定文档 V"+pin.version+" · 第 "+pin.paragraph+" 段"};
}

export async function projectCoreReading(snapshot:ReadingSnapshot):Promise<SavedReading> {
  const {status,place,locator}=snapshot;
  if (status==="empty"||status==="no_place")return {presence:status};
  if (status==="source_unavailable")return {error:"找不到已保存的原件，请在资料库核对。"};
  if (status==="version_unavailable")return {error:"固定版本不可用，未切换到新版。"};
  if (!place)throw Error("missing pinned place");
  const pin=place.kind!=="document"?{kind:"source" as const,target:{source_id:place.source_id,source_revision:place.source_revision,sha256:place.source_revision}}:
    {kind:"document" as const,target:{document_id:place.document_id,version:place.version,content_sha256:place.content_sha256}};
  const fixedOnly=(error:string):SavedReading=>({error,fixedReading:pin});
  if(status==="fixed_only")return fixedOnly("只有固定版本可用；打开后不会恢复阅读位置。");
  if(status==="locator_invalid")return fixedOnly("已保存位置无法定位，原记录保留。");
  if(!locator)throw Error("missing locator");
  if(place.kind==="document"){
    if(typeof locator.paragraph!=="number"||typeof place.block_id!=="string")throw Error("missing document locator");
    return readPinnedDocument({...place,block_id:place.block_id,paragraph:locator.paragraph});
  }
  if(place.kind==="pdf_page") {
    if(pin.kind!=="source"||locator.type!=="pdf_page"||locator.source_revision!==place.source_revision||
      locator.page!==place.page||typeof locator.page_count!=="number")throw Error("missing PDF page locator");
    const lookup=await readPinnedSource(pin.target);
    if("error" in lookup)return lookup;
    const {source}=lookup;
    try {
      const pageCount=await verifiedPdfPageCount(pin.target);
      if(pageCount!==locator.page_count||place.page>pageCount)
        return {...fixedOnly("固定 PDF 页数不符，原位置保留。"),source};
      return {source,label:"固定 PDF · 第 "+place.page+" 页 / "+pageCount,
        target:{...pin.target,pdfPage:place.page,pdfPageCount:pageCount}};
    }catch(error){
      if(error instanceof ApiError&&error.status===422)
        return {...fixedOnly("固定 PDF 页数已无法核对，原位置保留。"),source};
      const failure=commandFailure(error,"找不到固定 PDF 页数回执，原位置保留。","暂时无法核对固定 PDF 页数，原位置保留。");
      return failure.failureKind==="unavailable"?{...fixedOnly(failure.error),source}:failure;
    }
  }
  if(!place.anchor_id||pin.kind!=="source")throw Error("missing source anchor");
  const lookup=await readPinnedSource(pin.target);
  if("error" in lookup)return lookup;
  const {source}=lookup;
  try {
    const proof=await coreCommand<AnchorResolutionDto>("anchor_resolve",{source_id:place.source_id,anchor_id:place.anchor_id});
    if(proof.source_id!==place.source_id||proof.anchor_id!==place.anchor_id||proof.scope!=="locator_provenance_only"||
      proof.status!=="CURRENT"||proof.source_revision!==place.source_revision||proof.current_source_revision!==place.source_revision||
      typeof proof.position!=="string"||!matchesPinnedLocator(proof.position,locator))
      return {...fixedOnly("保存的引文与原位置不符，原记录保留。"),source};
    const label=citationLabel(source,proof.position);
    if(!label)return {...fixedOnly("已存位置无法识别，原记录保留。"),source};
    if(locator.type==="pdf_line"){
      // The renderer has a verified page route but no authoritative line-to-canvas
      // mapping. Only offer the page after exact source, anchor and count checks.
      const page=pdfLinePage(locator.path);
      if(page===undefined)return {...fixedOnly("已存 PDF 页码无法识别，原记录保留。"),source};
      try {
        const pageCount=await verifiedPdfPageCount(pin.target);
        if(page>pageCount)return {...fixedOnly("已存 PDF 行的页码超出固定版本页数，原记录保留。"),source};
        return {source,error:"已核对固定 PDF 第 "+page+" 页，但此阅读器尚不能定位到所存 PDF 行；原记录保留。",
          fixedReading:{...pin,verifiedPage:{page,pageCount}}};
      }catch(error){
        if(error instanceof ApiError&&error.status===422)
          return {...fixedOnly("固定 PDF 页数已无法核对，原记录保留。"),source};
        const failure=commandFailure(error,"找不到固定 PDF 页数回执，原记录保留。","暂时无法核对固定 PDF 页数，原记录保留。");
        return failure.failureKind==="unavailable"?{...fixedOnly(failure.error),source}:failure;
      }
    }
    return {source,label,target:{...pin.target,resume:{anchor_id:place.anchor_id,position:proof.position}}};
  } catch(error) {
    const failure=commandFailure(error,"找不到该版本的已保存引文，原记录保留。","暂时无法核对引文，原记录保留。");
    return failure.failureKind==="unavailable"?{...fixedOnly(failure.error),source}:failure;
  }
}

export type OdsCell = {job_id:string; attempt:number; path:string; value:string};
function assertOdsLocator({job_id,attempt,path}:Pick<OdsCell,"job_id"|"attempt"|"path">) {
  if (!isOdsCellPath(path) || typeof job_id!=="string" || !job_id.trim()
      || !Number.isSafeInteger(attempt) || attempt<1) throw new Error("ODS locator");
}
export function odsCellFromPosition(raw:string, value:string):OdsCell|undefined {
  const p=JSON.parse(raw);
  if(p?.type!=="format_location"||p.kind!=="odf_table_cell")return undefined;
  if(p.location_status!=="located")throw new Error("ODS locator");
  assertOdsLocator(p);
  return {job_id:p.job_id,attempt:p.attempt,path:p.path,value};
}

// Read the pinned extraction again. Never substitute an equal value from a
// different worksheet, a newer job, or the authored quote for the original.
async function odsExtraction(sourceId:string, cell:OdsCell, checksum?:string) {
  assertOdsLocator(cell);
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
  if (typeof node.sheet!=="string" || !Number.isSafeInteger(node.row) || !Number.isSafeInteger(node.column)
      || node.row<1 || node.column<1) throw new Error("ODS coordinates");
  return {cell:{job_id,attempt,path,value:node.value as string},sheet:node.sheet as string,row:Number(node.row),
    column:Number(node.column),locations:facts.locations as Record<string,unknown>[]};
}

export async function readOdsCell(sourceId:string, cell:OdsCell, checksum?:string):Promise<OdsCell> {
  return (await odsExtraction(sourceId,cell,checksum)).cell;
}

export type OdsWindow = OdsCell & {
  sheet:string;row:number;column:number;
  columns:number[]; rows:{number:number; values:(string|null)[]}[];
};

/** Only the pinned cell is a quote. Context must be from the same extraction and sheet. */
export async function readOdsWindow(sourceId:string, cell:OdsCell, checksum?:string):Promise<OdsWindow> {
  const verified=await odsExtraction(sourceId,cell,checksum);
  const {sheet,row,column,locations}=verified;
  const range=(at:number,count:number)=>Array.from({length:count},(_,i)=>Math.max(1,at-2)+i).filter(Number.isSafeInteger);
  const rows=range(row,4),columns=range(column,3);
  const values=new Map<string,string|null>();
  for (const item of locations) {
    if(item?.kind!=="odf_table_cell" || item.sheet!==sheet || typeof item.value!=="string"
      || typeof item.row!=="number" || !rows.includes(item.row) || typeof item.column!=="number" || !columns.includes(item.column)) continue;
    const key=sheet+"/r"+item.row+"c"+item.column;
    if(item.path!==key) continue;
    values.set(key,values.has(key)?null:item.value);
  }
  return {...verified.cell,sheet,row,column,columns,rows:rows.map(number=>({
    number,values:columns.map(col=>values.get(sheet+"/r"+number+"c"+col)??null),
  }))};
}

export function pdfPageFromPosition(raw: string): number | undefined {
  const position = JSON.parse(raw);
  return position?.type === "pdf_line" ? pdfLinePage(position.path) : undefined;
}

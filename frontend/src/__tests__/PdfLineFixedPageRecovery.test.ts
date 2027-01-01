import {beforeEach, expect, it, vi} from "vitest";
import {renderHook, waitFor} from "@testing-library/react";
import {ApiError} from "../api/client";
import {decodeReading} from "../presentation/coreReadingPlace";
import {fixedPageRecoveryLabel, fixedSourceOpenTarget, projectCoreReading, type SavedReading} from "../presentation/readingPlace";
import {projectWorkbenchResume} from "../presentation/workbenchResume";
import {useLearningStart} from "../spaces/useLearningStart";

const bridge=vi.hoisted(()=>({call:vi.fn(),reading:undefined as unknown,working:{status:"ready",server:{workspace_id:"test-space",restore_epoch:"initial",recovery_requires_confirmation:false}}}));
vi.mock("../api/core",()=>({coreCommand:bridge.call}));
vi.mock("../presentation/useCoreReadingPlace",()=>({useCoreReadingPlace:()=>bridge.reading}));
vi.mock("../presentation/useCoreWorkingState",()=>({useOptionalCoreWorkingState:()=>bridge.working}));
const digest="a".repeat(64), checksum="b".repeat(64);
const scope={workspace_id:"test-space",restore_epoch:"initial"};
const pin={source_id:"src_pdf",source_revision:digest,sha256:digest};
const source={...pin,original_name:"固定原件.pdf",imported_at:"2026-01-01"};
const locator={type:"pdf_line",job_id:"pdf",attempt:1,kind:"line",path:["page-2","line-8"],
  char_start:4,char_end:18,result_sha256:digest,checksum};
const place={kind:"source",source_id:pin.source_id,source_revision:digest,anchor_id:"a_old"};
const anchorProof={source_id:pin.source_id,anchor_id:place.anchor_id,scope:"locator_provenance_only",
  status:"CURRENT",source_revision:digest,current_source_revision:digest,
  position:JSON.stringify({...locator,location_status:"located"})};
const pageProof={source_id:pin.source_id,source_revision:digest,page_count:3};
const savedWire={...scope,revision:1,status:"resumable",place,locator,saved_at:"2026-12-19T10:00:00Z"};
const snapshot=()=>decodeReading(structuredClone(savedWire),scope);

beforeEach(()=>{bridge.call.mockReset();
  bridge.call.mockImplementation(async(op:string)=>{
    if(op==="source_get")return source;
    if(op==="anchor_resolve")return anchorProof;
    if(op==="reading_place_read")return pageProof;
    throw Error(op);
  });
});

it("uses the verified existing PDF page as an explicitly non-line recovery without changing the saved pin",async()=>{
  const before=snapshot(), untouched=structuredClone(before);
  const saved=await projectCoreReading(before);
  expect(saved.error).toContain("不能定位到所存 PDF 行");
  expect(saved.target).toBeUndefined();
  expect(saved.fixedReading).toEqual({kind:"source",target:pin,verifiedPage:{page:2,pageCount:3}});
  const projected=projectWorkbenchResume({pending:false,saved,hasDocumentOpener:true});
  expect(projected.kind).toBe("unavailable");
  expect(fixedTarget(saved)).toEqual({...pin,pdfPage:2,pdfPageCount:3});
  expect(fixedPageRecoveryLabel(saved.fixedReading)).toBe("打开固定 PDF 第 2 页（不定位行）");
  expect(bridge.call.mock.calls).toEqual([
    ["source_get",{source_id:pin.source_id}],
    ["anchor_resolve",{source_id:pin.source_id,anchor_id:place.anchor_id}],
    ["reading_place_read",{source_id:pin.source_id,source_revision:digest}],
  ]);
  expect(before).toEqual(untouched);
});

function fixedTarget(saved:SavedReading) {
  if(saved.fixedReading?.kind!=="source")throw Error("no fixed source recovery");
  return fixedSourceOpenTarget(saved.fixedReading);
}

it.each([
  {path:["page-3","line-8"]},
  {path:["page-2","line-9"]},
  {char_end:17},
  {checksum:"c".repeat(64)},
])("refuses to offer a page when any exact anchor field differs: %j",async difference=>{
  bridge.call.mockImplementation(async(op:string)=>op==="source_get"?source:op==="anchor_resolve"?
    {...anchorProof,position:JSON.stringify({...locator,...difference,location_status:"located"})}:pageProof);
  const saved=await projectCoreReading(snapshot());
  expect(saved.error).toContain("保存的引文与原位置不符");
  expect(saved.target).toBeUndefined();
  expect(fixedTarget(saved)).toEqual({...pin,originalOnly:true});
  expect(fixedPageRecoveryLabel(saved.fixedReading)).toBeUndefined();
  expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["source_get","anchor_resolve"]);
});

it("refuses an out-of-inventory page rather than clamping to the first or last page",async()=>{
  bridge.call.mockImplementation(async(op:string)=>op==="source_get"?source:op==="anchor_resolve"?anchorProof:{...pageProof,page_count:1});
  const saved=await projectCoreReading(snapshot());
  expect(saved.error).toContain("页码超出固定版本页数");
  expect(saved.target).toBeUndefined();
  expect(fixedTarget(saved)).toEqual({...pin,originalOnly:true});
});

it.each([404,422])("retains the explicit original-only fallback when PDF page eligibility is unavailable (%i)",async code=>{
  bridge.call.mockImplementation(async(op:string)=>{
    if(op==="source_get")return source;
    if(op==="anchor_resolve")return anchorProof;
    throw new ApiError(code,"page proof unavailable");
  });
  const saved=await projectCoreReading(snapshot());
  expect(saved.target).toBeUndefined();
  expect(fixedTarget(saved)).toEqual({...pin,originalOnly:true});
  expect(fixedPageRecoveryLabel(saved.fixedReading)).toBeUndefined();
});

it.each([403,503])("does not offer unverified page navigation when the proof read is refused or unknown (%i)",async code=>{
  bridge.call.mockImplementation(async(op:string)=>{
    if(op==="source_get")return source;
    if(op==="anchor_resolve")return anchorProof;
    throw new ApiError(code,"page proof unavailable");
  });
  const saved=await projectCoreReading(snapshot());
  expect(saved.target).toBeUndefined(); expect(saved.fixedReading).toBeUndefined();
  expect(projectWorkbenchResume({pending:false,saved,hasDocumentOpener:true}).kind).toBe(code===403?"refused":"unknown");
});

it("rejects a competing original revision before resolving any anchor or page",async()=>{
  bridge.call.mockResolvedValue({...source,source_revision:"d".repeat(64)});
  const saved=await projectCoreReading(snapshot());
  expect(saved.error).toContain("固定版本不可用");
  expect(saved.fixedReading).toBeUndefined(); expect(saved.target).toBeUndefined();
  expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["source_get"]);
});

it("preserves the original fixed-only branch without manufacturing a PDF page",async()=>{
  const saved=await projectCoreReading(decodeReading({...savedWire,status:"fixed_only",locator:null},scope));
  expect(saved.target).toBeUndefined();
  expect(fixedTarget(saved)).toEqual({...pin,originalOnly:true});
  expect(bridge.call).not.toHaveBeenCalled();
});

it("P06 offers the same explicit page recovery and refuses a stale click after the saved record changes",async()=>{
  const captured=snapshot();
  let live=captured;
  bridge.reading={phase:"ready",snapshot:captured,session:{getScope:()=>scope,getSnapshot:()=>({phase:"ready",snapshot:live}),refresh:vi.fn()}};
  const read=bridge.call.getMockImplementation()!;
  bridge.call.mockImplementation(async(op:string,payload:Record<string,unknown>)=>
    op==="documents_list"?{documents:[],next_cursor:null}:read(op,payload));
  const route=vi.fn(()=>true);
  const {result}=renderHook(()=>useLearningStart({enabled:true,page:"06",hasCourses:false,onReadSource:route}));
  await waitFor(()=>expect(result.current.next.openFixedLabel).toBe("打开固定 PDF 第 2 页（不定位行）"));
  expect(result.current.next.startLabel).toBe("重新核对");
  expect(result.current.next.verifiedPosition).toBeUndefined();
  result.current.next.onOpenFixed?.();
  expect(route).toHaveBeenCalledWith({...pin,pdfPage:2,pdfPageCount:3});
  live={...captured,revision:2};
  route.mockClear();
  result.current.next.onOpenFixed?.();
  expect(route).not.toHaveBeenCalled();
  expect(bridge.call.mock.calls.some(([op])=>op==="reading_place_write")).toBe(false);
});

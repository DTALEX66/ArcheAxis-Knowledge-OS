import {describe,expect,it,vi} from "vitest";
import {ApiError} from "../api/client";
import {CoreReadingPlaceSession,decodeReading,matchesPinnedLocator,readPdfPageProof,assertReadingWrite,type ReadingSnapshot} from "../presentation/coreReadingPlace";
const scope={workspace_id:"b".repeat(32),restore_epoch:"initial"};
const newScope={...scope,restore_epoch:"e".repeat(32)};
const hash="a".repeat(64);
const place={kind:"source" as const,source_id:"src-two",source_revision:hash,anchor_id:"second"};
const locator={type:"text",start:32,end:47,checksum:hash};
const empty:ReadingSnapshot={...scope,revision:0,status:"no_place",place:null,saved_at:null,locator:null};
const confirmed:ReadingSnapshot={...scope,revision:1,status:"resumable",place,saved_at:"2026-12-19T10:00:00Z",locator};
const make=()=>{const read=vi.fn().mockResolvedValueOnce(empty).mockResolvedValue(confirmed),write=vi.fn().mockResolvedValue(confirmed);
 const session=new CoreReadingPlaceSession({read,write});session.setScope(scope);return {session,read,write};};
const verify=(loc:Record<string,unknown>)=>matchesPinnedLocator(JSON.stringify({...locator,location_status:"located"}),loc);
describe("scoped Core bookmark authority",()=>{
 it("coalesces initial reads and writes only through explicit exact CAS plus independent GET",async()=>{
  const {session,read,write}=make();session.setScope({...scope});await Promise.all([session.refresh(),session.refresh()]);
  expect(read).toHaveBeenCalledTimes(1);expect(write).not.toHaveBeenCalled();
  const pending=session.save(place,verify);
  expect(await session.save(place,verify)).toBe("not-ready");
  expect(await pending).toBe("saved");
  expect(write.mock.calls).toEqual([[{...scope,expected_revision:0,place}]]);
  expect(read).toHaveBeenCalledTimes(2);expect(session.getSnapshot().snapshot).toEqual(confirmed);
 });
 it.each(["shifted","wrong write version","changed timestamp","missing readback"])("never confirms a %s post-write readback",async mode=>{
  const {session,read,write}=make();await session.refresh();
  if(mode==="wrong write version")write.mockResolvedValueOnce({...confirmed,revision:2});
  if(mode==="shifted")read.mockResolvedValueOnce({...confirmed,locator:{...locator,end:48}});
  if(mode==="changed timestamp")read.mockResolvedValueOnce({...confirmed,saved_at:"2026-12-19T10:00:01Z"});
  if(mode==="missing readback")read.mockRejectedValueOnce(new ApiError(503,"unavailable"));
  expect(await session.save(place,verify)).toBe("unknown");
  expect(session.getSnapshot()).toEqual({phase:"unknown",snapshot:empty});
  expect(await session.save(place,verify)).toBe("not-ready");
  expect(write).toHaveBeenCalledTimes(1);
 });
 it("reads a conflict but never sends the stale request again",async()=>{
  const {session,read,write}=make();await session.refresh();write.mockRejectedValueOnce(new ApiError(409,"conflict"));
  expect(await session.save(place,verify)).toBe("conflict");await session.refresh();
  expect(read).toHaveBeenCalledTimes(2);expect(write).toHaveBeenCalledTimes(1);
  expect(session.getSnapshot().snapshot).toEqual(confirmed);
 });
 it("retains the previous record after explicit refusal and ignores a late old-scope response",async()=>{
  const {session,read,write}=make();await session.refresh();write.mockRejectedValueOnce(new ApiError(422,"invalid"));
  expect(await session.save(place,verify)).toBe("rejected");
  expect(session.getSnapshot().snapshot).toEqual(empty);
  let release!:(value:unknown)=>void;read.mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  const earlier=session.refresh();await Promise.resolve();
  read.mockResolvedValueOnce({...empty,...newScope});session.setScope(newScope);await session.refresh();
  release(confirmed);await earlier;
  expect(session.getSnapshot().snapshot).toEqual({...empty,...newScope});
 });
 it("rejects wrong scopes, extra locator keys, UTF-8 spans without checksums, and false empty state",()=>{
  expect(()=>decodeReading({...confirmed,...newScope},scope)).toThrow();
  expect(()=>decodeReading({...confirmed,locator:{...locator,unit:"percentage"}},scope)).toThrow();
  expect(()=>decodeReading({...confirmed,locator:{type:"text",start:0,end:4}},scope)).toThrow();
  expect(()=>decodeReading({...empty,revision:1},scope)).toThrow();
 });
});


describe("fixed PDF page bookmark",()=>{
  const pdf={kind:"pdf_page" as const,source_id:"src-pdf",source_revision:hash,page:2};
  const loc={type:"pdf_page",source_revision:hash,page:2,page_count:3};
  const record:ReadingSnapshot={...confirmed,place:pdf,locator:loc};
  it("confirms the exact explicit page CAS and independent readback",async()=>{
    const read=vi.fn().mockResolvedValueOnce(empty).mockResolvedValue(record),write=vi.fn().mockResolvedValue(record);
    const session=new CoreReadingPlaceSession({read,write});
    session.setScope(scope);await session.refresh();
    expect(write).not.toHaveBeenCalled();
    expect(await session.save(pdf,v=>JSON.stringify(v)===JSON.stringify(loc))).toBe("saved");
    expect(write.mock.calls).toEqual([[{...scope,expected_revision:0,place:pdf}]]);
    expect(await read()).toEqual(record);
  });
  it("rejects wrong page/count/source and cannot turn a line anchor into a page bookmark",()=>{
    expect(()=>decodeReading({...record,locator:{...loc,page:1}},scope)).toThrow();
    expect(()=>decodeReading({...record,locator:{...loc,page_count:1}},scope)).toThrow();
    expect(()=>decodeReading({...record,locator:{...loc,source_revision:"c".repeat(64)}},scope)).toThrow();
    expect(()=>decodeReading({...record,place},scope)).toThrow();
    expect(()=>assertReadingWrite({...scope,expected_revision:0,place:{...pdf,page:0}})).toThrow();
    expect(()=>assertReadingWrite({...scope,expected_revision:0,place:{...pdf,page:2,anchor_id:"foreign"}})).toThrow();
    expect(()=>readPdfPageProof({source_id:pdf.source_id,source_revision:hash,page_count:3},pdf)).not.toThrow();
    expect(()=>readPdfPageProof({source_id:"other",source_revision:hash,page_count:3},pdf)).toThrow();
    expect(()=>readPdfPageProof({source_id:pdf.source_id,source_revision:hash,page_count:0},pdf)).toThrow();
    expect(()=>readPdfPageProof({...record},pdf)).toThrow();
  });
});

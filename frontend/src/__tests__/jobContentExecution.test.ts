import { webcrypto } from "node:crypto";
import { beforeEach,describe,expect,it,vi } from "vitest";
import { freezeRegisteredImageAttempt, registeredImageDispatch, registeredImageQueued, freezeManualAttempt,pinnedSuccess,verifiedJobOutput,verifiedSplitProgress } from "../presentation/jobContentExecution";
import { outputReceipt } from "./fixtures/jobContentCoreFixture";
describe("Registered PDF image execution identity", () => {
  const job = "pdf-page-4", source = "shared-raster", revision = "c".repeat(64);
  const queued = {job_id:job, input_ref:source, kind:"image", state:"queued", attempt:null,
    attempts:[], attempts_capped:false, request_id:null, error:null};
  beforeEach(() => vi.stubGlobal("crypto", webcrypto));

  it("sends only the original queued job, and just reads the admitted request", () => {
    const a = freezeRegisteredImageAttempt(queued, job, source, revision, "page-4");
    expect(a.job_id).toBe(job);
    expect(Object.isFrozen(a)).toBe(true);
    expect(Object.isFrozen(a.body)).toBe(true);
    expect(registeredImageDispatch(queued, a)).toBe("send");
    for (const state of ["running", "succeeded"]) {
      const attempt = {attempt:1, state, request_id:a.request_id, budget:a.body};
      const current = {...queued, ...attempt, attempts:[attempt]};
      expect(registeredImageDispatch(current, a)).toBe("read");
      expect(() => registeredImageDispatch({...current,job_id:"pdf-page-3"}, a)).toThrow();
      expect(() => registeredImageDispatch({...current,request_id:"foreign"}, a)).toThrow();
      expect(() => registeredImageDispatch({...current,attempts:[attempt,attempt]}, a)).toThrow();
      expect(() => registeredImageDispatch({...current,attempts:[{...attempt,budget:{...a.body,split:true}}]}, a)).toThrow();
    }
  });

  it("rejects a different page with identical image, incomplete history, or a started request", () => {
    for (const mutation of [{job_id:"pdf-page-3"},{input_ref:"other"},{kind:"pdf"},{attempts_capped:true},
      {attempts:[{}]},{attempts:undefined},{attempt:1},{request_id:"prior"},{state:"running"},{error:"rejected"}]) {
      const row = {...queued,...mutation};
      expect(registeredImageQueued(row, job, source)).toBe(false);
      expect(() => freezeRegisteredImageAttempt(row, job, source, revision, "page-4")).toThrow();
    }
    expect(() => freezeRegisteredImageAttempt(queued, job, source, undefined, "page-4")).toThrow();
  });
});

describe("SIMULATED manual result integrity",()=>{
 beforeEach(()=>vi.stubGlobal("crypto",webcrypto));
 it("requires actual source hash and freezes distinct request IDs with route budgets",()=>{expect(()=>freezeManualAttempt("s",undefined,"office","i",false)).toThrow();const one=freezeManualAttempt("s","a".repeat(64),"office","i",false),two=freezeManualAttempt("s","a".repeat(64),"transcribe","i",true);expect(one.body.deadline_ms).toBe(60000);expect(two.body).toEqual({deadline_ms:300000,split:true,words:false});expect(one.request_id).not.toBe(two.request_id);expect(Object.isFrozen(two.body)).toBe(true);});
 it.each(["text","document_structure","loss_report"] as const)("checks exact UTF8 bytes and digest of %s rather than JSON reserialization",async(kind)=>{const good=outputReceipt(kind," 中文😀 1.0\n");await expect(verifiedJobOutput(good,kind)).resolves.toEqual(good);for(const delta of [{kind:"wrong"},{sha256:"b".repeat(64)},{byte_length:good.metadata.byte_length+1}])await expect(verifiedJobOutput({...good,metadata:{...good.metadata,...delta}},kind)).rejects.toThrow();await expect(verifiedJobOutput({content:good.content},kind)).rejects.toThrow();});
 it.each([undefined,null,"",0])("requires a nonempty actual request identity for pinned success %j",request_id=>{expect(()=>pinnedSuccess({job_id:"j",input_ref:"s",state:"succeeded",attempt:1,request_id},"j","s")).toThrow();});
 it("does not call missing/unknown/inconsistent window evidence complete or ready for next round",()=>{
  const loss=(windows:unknown)=>({params:{worker_output:{windows}}});expect(verifiedSplitProgress({})).toBeNull();
  expect(verifiedSplitProgress(loss({status:"unknown",windows_expected:2,windows_present:1,windows_missing:[1]}))).toBeNull();
  expect(verifiedSplitProgress(loss({status:"complete",windows_expected:2,windows_present:1,windows_missing:[1]}))).toBeNull();
  expect(verifiedSplitProgress(loss({status:"partial",windows_expected:2,windows_present:1,windows_missing:[1],windows_resumed:[]}))).toMatchObject({status:"partial"});
  expect(verifiedSplitProgress(loss({status:"complete",windows_expected:2,windows_present:2,windows_missing:[],windows_resumed:[0]}))).toMatchObject({status:"complete"});
 });
});

import { createHash, webcrypto } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { subtitleLocation } from "../presentation/subtitleLocation";

beforeAll(()=>Object.defineProperty(globalThis,"crypto",{configurable:true,value:webcrypto}));
const sha=(value:string)=>createHash("sha256").update(value).digest("hex");
const quote="观测🌌";
const text=quote+"\n"+quote;
const cues=[{kind:"cue",offset_ms:1050,duration_ms:1150,char_start:0,char_end:3},
 {kind:"cue",offset_ms:8030,duration_ms:1370,char_start:4,char_end:7}];
const loss=JSON.stringify({params:{worker_structure:cues}});
const output=(kind:string,content:string)=>({content,metadata:{kind,sha256:sha(content),byte_length:Buffer.byteLength(content)}});
const job={job_id:"job",state:"succeeded",attempt:1,input_ref:"source"};
const transform={source_id:"source",job_id:"job",raw_sha256:"a".repeat(64),content:text};
const position={type:"time",job_id:"job",attempt:1,cue_index:1,start_ms:8030,end_ms:9400,result_sha256:sha(loss),checksum:sha(quote)};
const run=(at=position,work=job,result=transform)=>subtitleLocation("source",transform.raw_sha256,at,work,result,output("loss_report",loss),output("text",text));
describe("subtitle time anchor excerpt",()=>{
 it("keeps identical Unicode quotes in separate time slots",async()=>{
   expect(await run()).toMatchObject({index:1,label:"00:00:08.030 – 00:00:09.400",quote});
   expect(await run({...position,cue_index:0,start_ms:1050,end_ms:2200})).toMatchObject({index:0,label:"00:00:01.050 – 00:00:02.200",quote});
 });
 it.each([{cue_index:0},{start_ms:8031},{end_ms:9399},{checksum:"b".repeat(64)},{result_sha256:"b".repeat(64)}])("rejects inconsistent locator %j",async(change)=>{
   expect(await run({...position,...change})).toBeNull();
 });
 it("rejects stale attempt or detached original instead of matching quote text",async()=>{
   expect(await run(position,{...job,attempt:2})).toBeNull();
   expect(await run(position,job,{...transform,raw_sha256:"b".repeat(64)})).toBeNull();
   expect(await run(position,job,{...transform,source_id:"other"})).toBeNull();
 });
});

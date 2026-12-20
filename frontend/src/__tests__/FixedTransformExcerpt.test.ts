import {createHash,webcrypto} from "node:crypto";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {transformSelection,verifyFixedTransformReadback} from "../presentation/fixedTransformExcerpt";

const source={source_id:"source-id",source_revision:"a".repeat(64),sha256:"b".repeat(64)};
const anchorId="anchor-id",jobId="job-fixed",transformId=17;
const quote="二😀";
const content="一\r\n"+quote+"\r\n中间\n"+quote+"\r";
const start=content.lastIndexOf(quote);
function position(begin=start,end=start+quote.length,selection=quote){
  return JSON.stringify({schema:"archeaxis.transform-text-selection/v1",job_id:jobId,
    transform_id:transformId,selection_start_utf16:begin,selection_end_utf16:end,quote:selection});
}
function fixture(){
  const anchor={anchor_id:anchorId,source_id:source.source_id,source_revision:source.source_revision,
    current_source_revision:source.source_revision,status:"CURRENT" as const,scope:"locator_provenance_only" as const,
    reason:"transform_selection_revalidated",position:position()};
  const job={job_id:jobId,input_ref:source.source_id,request_id:"request-fixed",attempt:2,state:"succeeded"};
  return {source,anchorId,anchorBefore:{...anchor},anchorAfter:{...anchor},jobBefore:{...job},jobAfter:{...job},
    transform:{job_id:jobId,source_id:source.source_id,raw_sha256:source.sha256,transform_id:transformId,content},
    output:{content,metadata:{kind:"text",sha256:createHash("sha256").update(content).digest("hex"),byte_length:Buffer.byteLength(content)}}};
}
beforeEach(()=>vi.stubGlobal("crypto",webcrypto));
afterEach(()=>vi.unstubAllGlobals());

it("takes the second UTF-16 range despite repeats, CRLF and astral scalars",async()=>{
  const proved=await verifyFixedTransformReadback(fixture());
  expect(proved.before).toBe(content.slice(0,start));
  expect(proved.quote).toBe(quote);
  expect(proved.after).toBe("\r");
  expect(proved.before+proved.quote+proved.after).toBe(content);
});
it.each(["raw schema","surrogate split","wrong quote","changed anchor","attempt","request","identity","forged output","mismatched full text"] as const)(
  "refuses %s rather than finding similar text or reading latest",async reason=>{
    const x=fixture();
    if(reason==="raw schema")x.anchorBefore.position='{"type":"text","start":0,"end":3}';
    if(reason==="surrogate split")x.anchorAfter.position=x.anchorBefore.position=position(start+1,start+2,quote.slice(1,2));
    if(reason==="wrong quote")x.anchorAfter.position=x.anchorBefore.position=position(start,start+quote.length,"三😀");
    if(reason==="changed anchor")x.anchorAfter.position=position(content.indexOf(quote),content.indexOf(quote)+quote.length);
    if(reason==="attempt")x.jobAfter.attempt++;
    if(reason==="request")x.jobAfter.request_id="different";
    if(reason==="identity")x.transform.transform_id++;
    if(reason==="forged output")x.output.metadata.sha256="f".repeat(64);
    if(reason==="mismatched full text")x.transform.content+="同一句不等于同一产物";
    await expect(verifyFixedTransformReadback(x)).rejects.toThrow();
  });
it("does not parse saved raw-source byte locators as transform proof",()=>{
  expect(()=>transformSelection('{"type":"text","start":0,"end":3}')).toThrow();
});

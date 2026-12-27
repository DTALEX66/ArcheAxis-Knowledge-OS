import { webcrypto } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
const bridge = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));
import { parseOpenMaicCourse, OPENMAIC_COMMIT } from "../adapters/openmaicCourse";
import { parseOpenMaic17CourseManifest, parseOpenMaicCourseV2, OPENMAIC_17_ADAPTER, OPENMAIC_17_COMMIT } from "../adapters/openmaicCourseV2";
import { courseActivity } from "../presentation/importedCourseAttempts";
import { importedCourseEditor, prepareCourseImport, preserveCourseOriginal, reopenCourseImport, saveCourseImport } from "../presentation/importedCourseStorage";
import { sha256 } from "../presentation/exchangeProof";
import { slideText, type ImportedCourse } from "../presentation/importedCourse";
import { openMaicFixture } from "../test/fixtures/openmaic";
import { openMaic13Fixture } from "../test/fixtures/openmaicV2";
import official from "../test/fixtures/openmaicV17.json?raw";

// Synthetic materials exported by official v1.7.1 createClassroomManifest,
// source blob c762bc1b90ac910cca4d9792e65cb29c47ef4f56 + types 6e38dfc339cba81cb89bcac62e52aaf0b54f4e66.
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const officialBytes = () => new TextEncoder().encode(official);
const fixture = () => JSON.parse(official);
beforeEach(()=>{vi.stubGlobal("crypto",webcrypto);bridge.call.mockReset();});

describe("OpenMAIC 1.7.1 explicit format-1 JSON subset",()=>{
  it("reads exact bytes emitted by the official 1.7.1 exporter through the fixed latest adapter",async()=>{
    const selected=officialBytes(), p=await prepareCourseImport(selected,"manifest.json");
    expect(await sha256(selected)).toBe("4b2509d8c908bcd477c570d0f6d6817e279f71c5a95568138878bc959d6f1673");
    expect(p.adapter).toBe(OPENMAIC_17_ADAPTER);expect(p.bytes).toEqual(selected);
    expect(p.draft.title).toBe("材料核对");expect(p.draft.scenes.map(s=>s.kind)).toEqual(["slide","quiz"]);
    expect(slideText(p.draft.scenes[0].slide!.elements[0].content)).toBe("核对原件 & 来源");
    expect(p.draft.scenes[1].questions[0].answer).toEqual(["source"]);
    // The boundary is stated in plain language (not JSON/adapter jargon) for the lesson surface.
    expect(p.draft.report.join(" ")).toContain("不是完整课包");
    expect(p.draft.report.join(" ")).not.toMatch(/appVersion|适配器版本|受控 JSON/);
    expect(() => parseOpenMaicCourseV2(selected)).toThrow("appVersion");
    expect(bridge.call).not.toHaveBeenCalled();
  });
  it("accepts explicitly empty optional metadata while original bytes and stable request remain exact",async()=>{
    const input={...fixture(),requiredCapabilities:[],pblProjects:[]};const selected=bytes(input);
    const p=await prepareCourseImport(selected,"manifest.json");
    expect(await prepareCourseImport(selected,"manifest.json")).toEqual(p);
    expect(JSON.parse(new TextDecoder().decode(p.bytes))).toEqual(input);
    expect(p.draft.scenes).toEqual(parseOpenMaic17CourseManifest(officialBytes()).scenes);
    expect(p.requestId).not.toBe((await prepareCourseImport(officialBytes(),"manifest.json")).requestId);
  });
  it.each([
    ["requirements",(v:any)=>v.requiredCapabilities=["pbl-v3"],"requiredCapabilities"],
    ["unknown requirement",(v:any)=>v.requiredCapabilities=["other"],"requiredCapabilities"],
    ["bad requirements",(v:any)=>v.requiredCapabilities=null,"requiredCapabilities"],
    ["PBL projects",(v:any)=>v.pblProjects=[{id:"x"}],"pblProjects"],
    ["bad project shape",(v:any)=>v.pblProjects={},"pblProjects"],
    ["PBL scene",(v:any)=>v.scenes[0].type="pbl","scenes[0].type"],
    ["interactive scene",(v:any)=>v.scenes[0].type="interactive","scenes[0].type"],
    ["script",(v:any)=>v.scenes[0].content.canvas.elements[0].content="<script>never()</script>","elements[0].content"],
    ["remote image",(v:any)=>v.scenes[0].content.canvas.background={type:"image",image:{src:"https://example.invalid/p.png"}},"background.type"],
    ["media",(v:any)=>v.mediaIndex={"audio/a.wav":{type:"audio"}},"mediaIndex"],
    ["generated speech",(v:any)=>v.scenes[0].actions=[{type:"speech",text:"never"}],"actions"],
    ["future root",(v:any)=>v.extraCapability=true,"extraCapability"],
  ])("refuses %s before any write, not silently downgraded",async(_name,mutate,path)=>{
    const input=fixture();mutate(input);
    await expect(prepareCourseImport(bytes(input),"unsupported.json")).rejects.toThrow(path as string);
    expect(bridge.call).not.toHaveBeenCalled();
  });
  it("retains known 1.2.1, 1.3.0, 0.0.0 import identities but refuses new unknown quiz-only input",async()=>{
    expect((await prepareCourseImport(bytes(openMaicFixture()),"manifest.json")).adapter).toBe("openmaic-manifest/v1");
    expect((await prepareCourseImport(bytes(openMaic13Fixture()),"manifest.json")).adapter).toBe("openmaic-1.3.0-manifest/v2");
    expect((await prepareCourseImport(bytes({...openMaic13Fixture(),appVersion:"0.0.0"}),"manifest.json")).adapter).toBe("openmaic-1.3.0-manifest/v2");
    await expect(prepareCourseImport(bytes({...openMaicFixture(),appVersion:"1.4.0"}),"manifest.json")).rejects.toThrow("appVersion");
    expect(bridge.call).not.toHaveBeenCalled();
  });
  it("stores 1.7.1 provenance separately from the longstanding local attempt protocol, reopens original bytes, and refuses tamper",async()=>{
    const prepared=await prepareCourseImport(officialBytes(),"manifest.json");
    const original={source_id:"source1",sha256:prepared.sha256,content_base64:btoa(Array.from(prepared.bytes,b=>String.fromCharCode(b)).join(""))};
    let saved:any;
    bridge.call.mockImplementation(async(op,payload)=>{
      if(op==="source_import")return {source_id:"source1",sha256:prepared.sha256,duplicate:false};
      if(op==="source_original")return structuredClone(original);
      if(op==="document_create"){saved={...payload.body,document_id:prepared.documentId,version:1,content_sha256:"a".repeat(64),text_projection:"测试课件",blocks:[]};return structuredClone(saved);}
      if(op==="document_get")return structuredClone(saved);
      throw new Error(op);
    });
    const result=await saveCourseImport(prepared);
    expect(result.course.schema).toBe("archeaxis.imported-course/v2");
    expect(result.course.provenance).toMatchObject({adapter:OPENMAIC_17_ADAPTER,adapter_upstream_version:"1.7.1",upstream_commit:OPENMAIC_17_COMMIT,sha256:prepared.sha256});
    expect((await reopenCourseImport(result.document.document_id)).course).toEqual(result.course);
    const activity=await courseActivity(result.document,1,result.course.scenes[1].questions[0]);
    expect(activity.provider).toEqual({id:"openmaic",version:"1.3.0"}); // existing Core attempt-protocol version, not origin of imported bytes
    expect(activity.material.content_sha256).toBe(result.document.content_sha256);
    saved.editor_json.attrs.archeaxis_imported_course.provenance.upstream_commit="0".repeat(40);
    await expect(reopenCourseImport(result.document.document_id)).rejects.toThrow("候选原件身份无效");
    saved.editor_json.attrs.archeaxis_imported_course.provenance.upstream_commit=OPENMAIC_17_COMMIT;
    const originalBase64=original.content_base64;original.content_base64=btoa("changed bytes");
    await expect(reopenCourseImport(result.document.document_id)).rejects.toThrow("原件实际字节与 SHA 不符");
    original.content_base64=originalBase64;
    saved.editor_json.attrs.archeaxis_imported_course.scenes[0].slide.elements[0].content="changed candidate";
    await expect(reopenCourseImport(result.document.document_id)).rejects.toThrow("课程候选与原件不一致");
    await expect(saveCourseImport({...prepared,adapter:"openmaic-manifest/v1"})).rejects.toThrow("已变化");
  });
  it.each(["1.3.0","0.0.0"])("keeps original saved %s adapter and reopens its frozen bytes",async appVersion=>{
    const prepared=await prepareCourseImport(bytes({...openMaic13Fixture(),appVersion}),"manifest.json");
    const original={source_id:"source1",sha256:prepared.sha256,content_base64:btoa(Array.from(prepared.bytes,b=>String.fromCharCode(b)).join(""))};
    let stored:any;
    bridge.call.mockImplementation(async(op,payload)=>{
      if(op==="source_import")return {source_id:"source1",sha256:prepared.sha256,duplicate:false};
      if(op==="source_original")return structuredClone(original);
      if(op==="document_create"){stored={...payload.body,document_id:prepared.documentId,version:1,content_sha256:"a".repeat(64),text_projection:"course",blocks:[]};return structuredClone(stored);}
      if(op==="document_get")return structuredClone(stored);
      throw new Error(op);
    });
    const result=await saveCourseImport(prepared);
    expect(result.course.provenance).toMatchObject({adapter:"openmaic-1.3.0-manifest/v2",adapter_upstream_version:"1.3.0"});
    expect((await reopenCourseImport(result.document.document_id)).course).toEqual(result.course);
    expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["source_import","source_original","document_create","document_get","document_get","source_original"]);
  });
  it("reopens old v1 saved unknown-version bytes without silently migrating an old identity",async()=>{
    const raw={...openMaicFixture(),appVersion:"1.4.0"},source=bytes(raw),hash=await sha256(source);
    const course:ImportedCourse={...parseOpenMaicCourse(source),schema:"archeaxis.imported-course/v1",status:"candidate",grounding:"external_unverified",human_review_required:true,
      provenance:{adapter:"openmaic-manifest/v1",upstream_commit:OPENMAIC_COMMIT,file_name:"manifest.json",source_id:"source1",sha256:hash,byte_length:source.length}};
    const saved={document_id:"old",version:1,source_id:"source1",source_revision:hash,content_sha256:"a".repeat(64),title:`外部课程候选 · ${course.title}`,text_projection:"quiz",editor_json:importedCourseEditor(course)};
    bridge.call.mockImplementation(async op=>op==="document_get"?structuredClone(saved):{source_id:"source1",sha256:hash,content_base64:btoa(Array.from(source,b=>String.fromCharCode(b)).join(""))});
    expect((await reopenCourseImport("old")).course).toEqual(course);
    await expect(prepareCourseImport(source,"manifest.json")).rejects.toThrow("appVersion");
  });
  it("unsupported latest package remains preservable as exact bytes only, not a course",async()=>{
    const source=bytes({...fixture(),requiredCapabilities:["pbl-v3"]}),hash=await sha256(source);
    bridge.call.mockImplementation(async op=>op==="source_import"?{source_id:"source1",sha256:hash,duplicate:false}:{source_id:"source1",sha256:hash,content_base64:btoa(Array.from(source,b=>String.fromCharCode(b)).join(""))});
    await expect(prepareCourseImport(source,"pbl.json")).rejects.toThrow("requiredCapabilities");
    expect(await preserveCourseOriginal(source,"pbl.json")).toEqual({sourceId:"source1",sha256:hash});
    expect(bridge.call.mock.calls.map(([op])=>op)).toEqual(["source_import","source_original"]);
  });
});

import {describe,it,expect} from "vitest";
import {modelCategories,candidateForPurpose,candidateForNewPurpose,materializeRouting,changeMainModel,changePurposeAssignment,ruleFor} from "../runtime/modelPurposeCategories";
import type {ModelConfiguration,ModelProfile} from "../api/generated/model-configuration-contract";
const local:ModelProfile={endpoint:"http://127.0.0.1:1234/v1",protocol:"openai",model:"local",credential_ref:null,max_tokens:512,timeout_s:40};
const cloud:ModelProfile={endpoint:"https://example.com",protocol:"openai-buffered",model:"cloud",credential_ref:"aak_cred_"+"a".repeat(32),max_tokens:512,timeout_s:40};
const config:ModelConfiguration={workspace_id:"a".repeat(32),restore_epoch:"initial",schema:"archeaxis.model-configuration/v1",revision:3,profiles:{local,cloud},bindings:[{purpose:"material",lane:"fast",profile_id:"cloud"}]};
describe("seven settings domains",()=>{
 it("maps each internal purpose to one domain",()=>{const purposes=modelCategories.flatMap(c=>[...c.purposes]);expect(modelCategories.map(c=>c.name)).toEqual(["语言","视觉","检索","音频","科研","生成扩展"]);expect(purposes.length).toBe(13);expect(new Set(purposes).size).toBe(13);});
 it("bulk assignment preserves existing bindings",()=>{const selected=changeMainModel(config,"local","fast","add");const bindings=selected.bindings;expect(bindings.find(b=>b.purpose==="material")).toEqual(config.bindings[0]);expect(bindings.some(b=>b.purpose==="research"&&b.profile_id==="local")).toBe(true);expect(bindings.some(b=>["vision","embedding","speech_input"].includes(b.purpose))).toBe(false);expect(changeMainModel({...config,...selected},"local","fast","add").bindings).toEqual(bindings);});
 it("does not infer unsupported cloud routes",()=>{expect(candidateForPurpose(config,"cloud","answer")).toBe(false);expect(candidateForPurpose(config,"cloud","research")).toBe(false);expect(candidateForPurpose(config,"local","vision")).toBe(false);expect(changeMainModel(config,"cloud","deep","add").bindings).toEqual([...config.bindings,{purpose:"material",lane:"deep",profile_id:"cloud"}]);});
});

import {fillLocalBindings,localOption,lmStudio} from "../runtime/lmStudioPreset";
it("persists preference order, explicit override and disable, without filling a disabled route",()=>{
 const two={...config,profiles:{...config.profiles,second:{...local,model:"second"}}};
 const disabled={...two,...changePurposeAssignment(two,"retest","fast",":disable")};
 const first={...disabled,...changeMainModel(disabled,"local","fast","add")};
 const second={...first,...changeMainModel(first,"second","fast","add")};
 const preferred={...second,...changeMainModel(second,"second","fast","first")};
 expect(preferred.routing.main_models.map(p=>p.profile_id)).toEqual(["second","local"]);
 expect(preferred.bindings.find(b=>b.purpose==="answer")?.profile_id).toBe("second");
 expect(preferred.bindings.find(b=>b.purpose==="material")?.profile_id).toBe("cloud");
 expect(preferred.bindings.some(b=>b.purpose==="retest")).toBe(false);
 expect(ruleFor(preferred,"retest","fast")?.assignment).toBe("disabled");
 const explicit={...preferred,...changePurposeAssignment(preferred,"answer","fast","local")};
 const removed={...explicit,...changeMainModel(explicit,"second","fast","remove")};
 expect(removed.bindings.find(b=>b.purpose==="answer")?.profile_id).toBe("local");
 const none={...removed,...changeMainModel(removed,"local","fast","remove")};
 expect(none.bindings.some(b=>b.purpose==="research")).toBe(false);
 expect(ruleFor(none,"research","fast")?.assignment).toBe("inherit");
 const option=localOption(lmStudio,"local");
 const quick=fillLocalBindings(none,[option],{fast:option.key,deep:option.key},true);
 expect(quick.bindings.some(b=>b.purpose==="retest"&&b.lane==="fast")).toBe(false);
});

it("only compatible explicitly declared local vision profiles can inherit vision",()=>{
 const profile={...local,model:"vision-model"};
 const vision={...config,profiles:{...config.profiles,vision:profile},providers:{vision:{name:"Local",destination:"local" as const,protocol:"openai" as const,endpoint:profile.endpoint,auth:"none" as const,credential_ref:null}},options:{vision:{provider_id:"vision",name:"Vision",context_tokens:8192,concurrency:1,capabilities:["vision" as const],parameters:{}}}};
 expect(candidateForPurpose(vision,"vision","vision")).toBe(true);
 expect(candidateForPurpose(vision,"vision","answer")).toBe(false);
 expect(changeMainModel(vision,"vision","deep","add").bindings).toContainEqual({purpose:"vision",lane:"deep",profile_id:"vision"});
 expect(candidateForPurpose({...vision,profiles:{...vision.profiles,vision:{...profile,endpoint:profile.endpoint.replace("/v1","")}}},"vision","vision")).toBe(false);
});

it("inherits only the supported deep professional checker, not local or unsupported cloud protocols",()=>{
 const cfg:ModelConfiguration={...config,providers:{cloud:{name:"Custom",destination:"cloud",protocol:"openai-buffered",endpoint:cloud.endpoint,auth:"bearer",credential_ref:cloud.credential_ref}},options:{cloud:{provider_id:"cloud",name:"Professional",context_tokens:8192,concurrency:1,capabilities:["text"],parameters:{}}}};
 expect(candidateForPurpose(cfg,"cloud","document_check")).toBe(true);
 expect(changeMainModel(cfg,"cloud","deep","add").bindings).toContainEqual({purpose:"document_check",lane:"deep",profile_id:"cloud"});
 expect(changeMainModel(cfg,"cloud","fast","add").bindings.some(b=>b.purpose==="document_check")).toBe(false);
 expect(candidateForPurpose({...cfg,options:{cloud:{...cfg.options!.cloud,parameters:{temperature:0.5}}}},"cloud","document_check")).toBe(false);
 expect(changeMainModel(cfg,"local","deep","add").bindings.some(b=>b.purpose==="document_check")).toBe(false);
});

it("retains legacy credential bindings without admitting new local routes",()=>{
 const legacy:ModelConfiguration={...config,profiles:{bad:{...local,credential_ref:"aak_cred_"+"b".repeat(32)},good:local},bindings:[{purpose:"answer",lane:"fast",profile_id:"bad"}],routing:{main_models:[{lane:"fast",profile_id:"bad"}],rules:[{purpose:"answer",lane:"fast",assignment:"inherit"}]}};
 expect(candidateForPurpose(legacy,"bad","answer")).toBe(true);
 expect(candidateForNewPurpose(legacy,"bad","answer")).toBe(false);
 expect(candidateForNewPurpose(legacy,"bad","material")).toBe(false);
 expect(candidateForNewPurpose(legacy,"good","answer")).toBe(true);
 expect(materializeRouting(legacy)).toEqual(legacy.bindings);
 expect(changeMainModel(legacy,"bad","deep","add")).toEqual({routing:legacy.routing,bindings:legacy.bindings});
 expect(changePurposeAssignment(legacy,"retest","fast","bad")).toEqual({routing:legacy.routing,bindings:legacy.bindings});
 expect(changePurposeAssignment(legacy,"retest","fast",":inherit")).toEqual({routing:legacy.routing,bindings:legacy.bindings});
 const append=changeMainModel(legacy,"good","fast","add");
 expect(append.bindings).toContainEqual(legacy.bindings[0]);
 expect(append.bindings.some(binding=>binding.purpose!=="answer"&&binding.profile_id==="bad")).toBe(false);
 const cleared={...legacy,profiles:{...legacy.profiles,bad:{...legacy.profiles.bad,credential_ref:null}}};
 expect(candidateForNewPurpose(cleared,"bad","answer")).toBe(true);
 expect(materializeRouting(cleared)).toEqual(legacy.bindings);
 expect(changePurposeAssignment(cleared,"retest","fast","bad").bindings).toContainEqual({purpose:"retest",lane:"fast",profile_id:"bad"});
});

import {describe,it,expect} from "vitest";
import {modelCategories,candidateForPurpose,fillMainModel} from "../runtime/modelPurposeCategories";
import type {ModelConfiguration,ModelProfile} from "../api/generated/model-configuration-contract";
const local:ModelProfile={endpoint:"http://127.0.0.1:1234/v1",protocol:"openai",model:"local",credential_ref:null,max_tokens:512,timeout_s:40};
const cloud:ModelProfile={endpoint:"https://example.com",protocol:"openai-buffered",model:"cloud",credential_ref:"aak_cred_"+"a".repeat(32),max_tokens:512,timeout_s:40};
const config:ModelConfiguration={workspace_id:"a".repeat(32),restore_epoch:"initial",schema:"archeaxis.model-configuration/v1",revision:3,profiles:{local,cloud},bindings:[{purpose:"material",lane:"fast",profile_id:"cloud"}]};
describe("seven settings domains",()=>{
 it("maps each internal purpose to one domain",()=>{const purposes=modelCategories.flatMap(c=>[...c.purposes]);expect(modelCategories.map(c=>c.name)).toEqual(["语言","视觉","检索","音频","科研","生成扩展"]);expect(purposes.length).toBe(13);expect(new Set(purposes).size).toBe(13);});
 it("bulk assignment preserves existing bindings",()=>{const bindings=fillMainModel(config,"local","fast");expect(bindings.find(b=>b.purpose==="material")).toEqual(config.bindings[0]);expect(bindings.some(b=>b.purpose==="research"&&b.profile_id==="local")).toBe(true);expect(bindings.some(b=>["vision","embedding","speech_input"].includes(b.purpose))).toBe(false);expect(fillMainModel({...config,bindings},"local","fast")).toEqual(bindings);});
 it("does not infer unsupported cloud routes",()=>{expect(candidateForPurpose(config,"cloud","answer")).toBe(false);expect(candidateForPurpose(config,"cloud","research")).toBe(false);expect(candidateForPurpose(config,"local","vision")).toBe(false);expect(fillMainModel(config,"cloud","deep")).toEqual([...config.bindings,{purpose:"material",lane:"deep",profile_id:"cloud"}]);});
});

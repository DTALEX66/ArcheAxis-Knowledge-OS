import {describe,expect,it} from "vitest";
import {assertModelConfigurationDto,type ModelConfiguration,type ResolvedModel} from "../api/generated/model-configuration-contract";
import {assertMaterialQuestionDto} from "../api/generated/material-question";
const identity={workspace_id:"1".repeat(32),restore_epoch:"initial"};
const profile={endpoint:"https://model.synthetic.dev",protocol:"gemini",model:"synthetic-model",credential_ref:"aak_cred_"+"a".repeat(32),max_tokens:512,timeout_s:45} as const;
const provider={name:"Synthetic provider",destination:"cloud",protocol:profile.protocol,endpoint:profile.endpoint,auth:"x-goog-api-key",credential_ref:profile.credential_ref} as const;
const options={provider_id:"synthetic",name:"Synthetic",context_tokens:4096,concurrency:1,capabilities:["text","reasoning"] as const,parameters:{temperature:0.2}};
const resolved={...identity,schema:"archeaxis.resolved-model/v1",configuration_revision:3,configuration_sha256:"b".repeat(64),purpose:"research",lane:"deep",profile_id:"synthetic",profile,provider,options:{...options,capabilities:[...options.capabilities]}} satisfies ResolvedModel;
describe("configuration transport",()=>{
 it("accepts current resolved models",()=>{expect(assertModelConfigurationDto("ResolvedModel",resolved)).toEqual(resolved);expect(assertMaterialQuestionDto("ResolvedModel",resolved)).toEqual(resolved);});
 it("accepts new and old settings; rejects invalid provider maps",()=>{
 const config:ModelConfiguration={...identity,schema:"archeaxis.model-configuration/v1",revision:3,profiles:{synthetic:profile},bindings:[{purpose:"research",lane:"deep",profile_id:"synthetic"}],providers:{synthetic:provider},options:{synthetic:resolved.options!}};
 expect(assertModelConfigurationDto("ModelConfiguration",config)).toEqual(config);
 const {providers:_p,options:_o,...legacy}=config;
 expect(assertModelConfigurationDto("ModelConfiguration",{...legacy,profiles:{},bindings:[]})).toEqual({...legacy,profiles:{},bindings:[]});
 expect(()=>assertModelConfigurationDto("ModelConfiguration",{...config,providers:{synthetic:{...provider,secret:"synthetic"}}})).toThrow();
 expect(()=>assertModelConfigurationDto("ModelConfiguration",{...config,options:{synthetic:{...resolved.options!,parameters:{temperature:3}}}})).toThrow();
 expect(()=>assertModelConfigurationDto("ModelConfiguration",{...config,options:{synthetic:{...resolved.options!,capabilities:["text","text"]}}})).toThrow();
 });
 it("rejects unknown protocols and raw secret fields",()=>{const raw={...resolved,provider:{...provider,secret:"not-a-key"}};expect(()=>assertModelConfigurationDto("ResolvedModel",raw)).toThrow();expect(()=>assertMaterialQuestionDto("ResolvedModel",raw)).toThrow();expect(()=>assertModelConfigurationDto("ResolvedModel",{...resolved,profile:{...profile,protocol:"unsupported"}})).toThrow();});
});

it("accepts persisted main preferences and rejects malformed assignment metadata",()=>{
 const config:ModelConfiguration={...identity,schema:"archeaxis.model-configuration/v1",revision:3,profiles:{synthetic:profile},bindings:[],routing:{main_models:[{lane:"deep",profile_id:"synthetic"}],rules:[{purpose:"research",lane:"deep",assignment:"disabled"}]}};
 expect(assertModelConfigurationDto("ModelConfiguration",config)).toEqual(config);
 expect(assertMaterialQuestionDto("ModelConfiguration",config)).toEqual(config);
 expect(()=>assertModelConfigurationDto("ModelConfiguration",{...config,routing:{...config.routing,rules:[{purpose:"research",lane:"deep",assignment:"retry"}]}})).toThrow();
});

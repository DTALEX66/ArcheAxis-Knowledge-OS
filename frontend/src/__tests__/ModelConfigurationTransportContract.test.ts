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


// JSON Schema uniqueItems is structural, regardless of key ordering in transport JSON.
it("enforces semantic uniqueness in both current model routing DTO validators",()=>{
 const checks=[assertModelConfigurationDto,assertMaterialQuestionDto];
 const config={...identity,schema:"archeaxis.model-configuration/v1",revision:3,profiles:{synthetic:profile},bindings:[]};
 function permutations(entries: [string,string][]): Record<string,string>[] {
  if(entries.length===0)return [{}];
  return entries.flatMap(([k,v],i)=>permutations(entries.filter((_,j)=>j!==i)).map(rest=>({[k]:v,...rest})));
 }
 for(const [key,entry] of Object.entries({
  main_models:{lane:"deep",profile_id:"synthetic"},
  rules:{purpose:"research",lane:"deep",assignment:"disabled"}
 })){
  const orders=permutations(Object.entries(entry));
  for(const name of ["ModelRoutingPreferences","ModelConfiguration"]){
   const dto=(items:Record<string,string>[])=>{
    const routing={main_models:[],rules:[],[key]:items};
    return name==="ModelConfiguration"?{...config,routing}:routing;
   };
   for(const check of checks){
    for(const first of orders){
     expect(check(name,dto([first]))).toEqual(dto([first]));
     for(const second of orders)expect(()=>check(name,dto([first,second]))).toThrow();
    }
   }
  }
 }
 const distinct={main_models:[{lane:"deep",profile_id:"synthetic"},{profile_id:"synthetic",lane:"fast"}],
  rules:[{purpose:"research",lane:"deep",assignment:"disabled"},{assignment:"disabled",purpose:"research",lane:"fast"}]};
 for(const check of checks){
  expect(check("ModelRoutingPreferences",distinct)).toEqual(distinct);
  expect(check("ModelConfiguration",{...config,routing:distinct})).toEqual({...config,routing:distinct});
  expect(()=>check("ResolvedModel",{...resolved,options:{...resolved.options!,capabilities:["text","text"]}})).toThrow();
  expect(check("ResolvedModel",resolved)).toEqual(resolved);
 }
});

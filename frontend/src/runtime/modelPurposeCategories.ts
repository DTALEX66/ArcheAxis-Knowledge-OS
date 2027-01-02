import type { ModelConfiguration, ModelLane, ModelPurpose } from "../api/generated/model-configuration-contract";
export const modelCategories = [
 {name:"语言",purposes:["answer","retest","material","companion","document_check","course"]},
 {name:"视觉",purposes:["vision","ocr"]},
 {name:"检索",purposes:["embedding","rerank"]},
 {name:"音频",purposes:["speech_input","speech_output"]},
 {name:"科研",purposes:["research"]},
 {name:"生成扩展",purposes:[]},
] as const satisfies ReadonlyArray<{name:string;purposes:readonly ModelPurpose[]}>;
type RoutingConfig = Pick<ModelConfiguration,"profiles"|"providers"|"options"|"bindings">;
// UI candidate filtering is advisory; Core validates the actual configuration.
export function candidateForPurpose(config:RoutingConfig,id:string,purpose:ModelPurpose):boolean {
 const profile=config.profiles[id];if(!profile)return false;
 const option=config.options?.[id],provider=option&&config.providers?.[option.provider_id];
 const localPort=/^http:\/\/(?:127\.0\.0\.1|\[::1\]):([1-9]\d{0,4})(?:\/v1)?$/.exec(profile.endpoint)?.[1];
 const localPath=!!localPort&&Number(localPort)<=65535&&["openai","ollama"].includes(profile.protocol);
 const localText=localPath&&profile.credential_ref===null&&(!option||(provider?.destination==="local"&&option.capabilities.includes("text")&&Object.keys(option.parameters).length===0));
 if(option){
  if(!provider||provider.protocol!==profile.protocol||provider.endpoint!==profile.endpoint||provider.credential_ref!==profile.credential_ref||
   provider.destination==="local"&&provider.auth!=="none")return false;
  if(purpose==="material"||purpose==="research"||purpose==="companion"&&provider.destination!=="local")return option.capabilities.includes("text");
  if(purpose==="document_check")return provider.destination==="cloud"&&provider.protocol==="openai-buffered"&&provider.auth==="bearer"&&profile.credential_ref!==null&&option.capabilities.includes("text")&&Object.keys(option.parameters).length===0&&new TextEncoder().encode(profile.model).length<=249&&!profile.model.startsWith("openai/");
  if(purpose==="vision")return provider.destination==="local"&&localPath&&profile.credential_ref===null&&Object.keys(option.parameters).length===0&&option.capabilities.includes("vision")&&
   (profile.protocol==="openai"?profile.endpoint.endsWith("/v1"):!profile.endpoint.endsWith("/v1"));
  if(purpose==="embedding"||purpose==="rerank")return provider.destination==="local"&&localPath&&profile.credential_ref===null&&Object.keys(option.parameters).length===0&&
   (purpose==="embedding"?option.capabilities.includes("embedding")&&(profile.protocol==="openai"||!profile.endpoint.endsWith("/v1")):option.capabilities.includes("rerank")&&profile.protocol==="openai");
  return ["answer","retest","companion","course"].includes(purpose)&&localText;
 }
 if(profile.protocol==="openai-buffered")return purpose==="material";
 if(purpose==="course"||purpose==="research")return localText;
 // Core can read legacy embedding bindings. Semantic search still requires
 // explicit capabilities, so never offer new bindings to a legacy profile.
 return ["answer","retest","material","companion"].includes(purpose);
}
// Historical local credentials remain serializable by Core, but its local
// executor and saved probe refuse this route. New choices must not imply
// execution readiness or silently rewrite existing retained bindings.
export function unsupportedLegacyLocalCredential(config:RoutingConfig,id:string):boolean {
 const profile=config.profiles[id];
 return !!profile&&!config.options?.[id]&&["openai","ollama"].includes(profile.protocol)&&profile.credential_ref!==null;
}
export function candidateForNewPurpose(config:RoutingConfig,id:string,purpose:ModelPurpose):boolean {
 return !unsupportedLegacyLocalCredential(config,id)&&candidateForPurpose(config,id,purpose);
}
export const mainPurposes: readonly ModelPurpose[] = ["answer","retest","material","companion","course","research","vision","document_check"];
export const emptyRouting = (): NonNullable<ModelConfiguration["routing"]> => ({main_models:[],rules:[]});
type RoutingPreferences = NonNullable<ModelConfiguration["routing"]>;
type ScopedRouting = RoutingConfig & {routing?:RoutingPreferences};
export function ruleFor(config:ScopedRouting,purpose:ModelPurpose,lane:ModelLane){
 return config.routing?.rules.find(r=>r.purpose===purpose&&r.lane===lane);
}
// Mirror Core's historical retention rule when materializing existing bindings.
export function inheritedModelForPurpose(config:ScopedRouting,purpose:ModelPurpose,lane:ModelLane){
 return config.routing?.main_models.find(m=>m.lane===lane&&candidateForPurpose(config,m.profile_id,purpose)&&(purpose!=="document_check"||!!config.options?.[m.profile_id]));
}
// Explicit settings changes materialize bindings; dispatch never traverses the priority list.
export function materializeRouting(config:ScopedRouting):ModelConfiguration["bindings"]{
 const routing=config.routing??emptyRouting();
 const bindings=config.bindings.filter(b=>!ruleFor(config,b.purpose,b.lane));
 for(const rule of routing.rules){
  if(rule.assignment!=="inherit"||!mainPurposes.includes(rule.purpose))continue;
  const model=inheritedModelForPurpose(config,rule.purpose,rule.lane);
  if(model)bindings.push({purpose:rule.purpose,lane:rule.lane,profile_id:model.profile_id});
 }
 return bindings;
}
export function changeMainModel(config:ScopedRouting,id:string,lane:ModelLane,operation:"add"|"first"|"remove"){
 const current=config.routing??emptyRouting();
 if(operation!=="remove"&&!mainPurposes.some(p=>candidateForNewPurpose(config,id,p)))return {routing:current,bindings:config.bindings};
 const matching=(m:RoutingPreferences["main_models"][number])=>m.lane===lane&&m.profile_id===id;
 const remaining=current.main_models.filter(m=>!matching(m));
 const entry={lane,profile_id:id};
 const main_models=operation==="remove"?remaining:operation==="first"?[entry,...remaining]:current.main_models.some(matching)?current.main_models:[...remaining,entry];
 const rules=[...current.rules];
 if(operation!=="remove")for(const purpose of mainPurposes){
  if((purpose!=="document_check"||lane==="deep")&&!ruleFor(config,purpose,lane)&&!config.bindings.some(b=>b.purpose===purpose&&b.lane===lane)&&candidateForNewPurpose(config,id,purpose)&&(purpose!=="document_check"||!!config.options?.[id])){
   const effective=inheritedModelForPurpose({...config,routing:{main_models,rules}},purpose,lane);
   // An incompatible first legacy main must not receive new inherited routes.
   if(effective&&candidateForNewPurpose(config,effective.profile_id,purpose))rules.push({purpose,lane,assignment:"inherit"});
  }
 }
 const routing:RoutingPreferences={main_models,rules};
 return {routing,bindings:materializeRouting({...config,routing})};
}
export function changePurposeAssignment(config:ScopedRouting,purpose:ModelPurpose,lane:ModelLane,selection:string){
 const current=config.routing??emptyRouting();
 const rules=current.rules.filter(r=>r.purpose!==purpose||r.lane!==lane);
 const bindings=config.bindings.filter(b=>b.purpose!==purpose||b.lane!==lane);
 // Only a deliberate reset removes the rule. Existing unassigned lanes
 // have no rule and retain the original first-main-model behavior.
 if(selection===""||selection===":empty"){
  if(purpose==="speech_input"||purpose==="speech_output"||purpose==="ocr"||purpose==="document_check"&&lane!=="deep")
   return {routing:current,bindings:config.bindings};
  rules.push({purpose,lane,assignment:"manual_empty"});
 }else if(selection===":disable"||selection===":inherit"){
  if(selection===":inherit"){
   if(!mainPurposes.includes(purpose)||purpose==="document_check"&&lane!=="deep")return {routing:current,bindings:config.bindings};
   const effective=inheritedModelForPurpose(config,purpose,lane);
   if(effective&&unsupportedLegacyLocalCredential(config,effective.profile_id)&&ruleFor(config,purpose,lane)?.assignment!=="inherit")return {routing:current,bindings:config.bindings};
  }
  rules.push({purpose,lane,assignment:selection===":disable"?"disabled":"inherit"});
 }else if(selection!==":default"){
  if(!candidateForNewPurpose(config,selection,purpose)||purpose==="document_check"&&lane!=="deep")
   return {routing:current,bindings:config.bindings};
  bindings.push({purpose,lane,profile_id:selection});
 }
 const routing:RoutingPreferences={...current,rules};
 return {routing,bindings:materializeRouting({...config,routing,bindings})};
}

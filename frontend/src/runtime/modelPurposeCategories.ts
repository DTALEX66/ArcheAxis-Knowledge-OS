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
 const localPath=/^http:\/\/(?:127\.0\.0\.1|\[::1\]):[1-9]\d{0,4}(?:\/v1)?$/.test(profile.endpoint)&&["openai","ollama"].includes(profile.protocol);
 const localText=localPath&&profile.credential_ref===null&&(!option||(provider?.destination==="local"&&option.capabilities.includes("text")&&Object.keys(option.parameters).length===0));
 if(option){
  if(!provider)return false;
  if(purpose==="material"||purpose==="research")return option.capabilities.includes("text");
  if(purpose==="embedding"||purpose==="rerank")return provider.destination==="local"&&localPath&&profile.credential_ref===null&&Object.keys(option.parameters).length===0&&
   (purpose==="embedding"?option.capabilities.includes("embedding")&&(profile.protocol==="openai"||!profile.endpoint.endsWith("/v1")):option.capabilities.includes("rerank")&&profile.protocol==="openai");
  return ["answer","retest","companion","course"].includes(purpose)&&localText;
 }
 if(profile.protocol==="openai-buffered")return purpose==="material";
 if(purpose==="course"||purpose==="research")return localText;
 return ["answer","retest","material","companion","document_check","embedding"].includes(purpose);
}
export function fillMainModel(config:RoutingConfig,id:string,lane:ModelLane):ModelConfiguration["bindings"] {
 const covered:ModelPurpose[]=["answer","retest","material","companion","course","research"];
 return [...config.bindings,...covered.filter(p=>!config.bindings.some(b=>b.purpose===p&&b.lane===lane)&&candidateForPurpose(config,id,p)).map(p=>({purpose:p,lane,profile_id:id}))];
}

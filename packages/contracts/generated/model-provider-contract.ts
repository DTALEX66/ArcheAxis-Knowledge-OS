// GENERATED from packages/contracts/v1/model-provider.schema.json. Do not hand edit.
// Schema SHA256: a4dcc936dcf50c366b89810fdf42b65b904c90c764402c029197f808673d2b85
// Registry SHA256: e965311738f1cea3eb7ce07cfa81cce1c34e638a3c2b724e89367b94b1d587fb
// Source catalog: @cherrystudio/provider-registry 0.11.3 @ 6db105e3e575aae1e969d04e8d0c827e26f1f48a (MIT); snapshot drops price/endpoint/documentation-url fields; no calls.
export type ModelId = string;
export type ProviderId = string;
export type Sha1 = string;
export type Sha256 = string;
export type SourceFile = { "path": string; "blob": Sha1; "sha256": Sha256; "vendored_as": string };
export type LocalDuplicate = { "path": "providers.json"; "vendored_as": "upstream/providers.json"; "local_duplicate_of": "data/providers.json"; "blob": Sha1; "sha256": Sha256; "note": string };
export type Catalog = { "package": string; "version": string; "repository": string; "commit": Sha1; "package_path": string; "license": "MIT"; "license_file": "LICENSE"; "license_blob": Sha1; "license_sha256": Sha256; "source_files": Array<SourceFile>; "local_duplicates": Array<LocalDuplicate> };
export type Policy = { "read_only": true; "auto_enable": false; "auto_authorize": false; "credentials_included": false; "real_prices": false; "real_calls": false; "implicit_fallback": false; "notes": Array<string> };
export type SdkPin = { "name": string; "language": "python" | "node"; "version": string; "license": "Apache-2.0" | "MIT"; "upstream_commit": Sha1 | null; "installed": boolean; "installation_evidence": string | null; "license_evidence": string };
export type SdkPins = { "openai": SdkPin | null; "anthropic": SdkPin | null; "gemini": SdkPin | null; "ollama": SdkPin | null; "lmstudio": SdkPin | null; "local-kokoro": SdkPin | null };
export type Provider = { "id": ProviderId; "display_name": string; "kind": "cloud" | "local"; "catalog_provider_id": string | null; "license": "Apache-2.0" | "MIT" | "LicenseRef-AAOS-Local-Channel"; "adapter": string; "execution": "NOT_WIRED" | "EXISTING_CHANNEL_NOT_WIRED"; "notes": string };
export type Model = { "id": ModelId; "provider_id": ProviderId; "model_id": string; "display_name": string; "source": string; "capabilities": Array<"text" | "vision" | "structured_output" | "tool_use" | "embedding" | "speech">; "context_window": number | null; "max_output_tokens": number | null; "qualification": "NOT_QUALIFIED" | "EXISTING_LOCAL_CHANNEL" | "EXISTING_FIXED_IDENTITY" };
export type PurposeRoute = { "purpose": "answer" | "retest" | "material" | "document_check" | "embedding" | "companion" | "speech"; "capability": "text" | "embedding" | "speech"; "routes": { "fast": ModelId; "deep": ModelId } };
export type Registry = { "schema": "archeaxis.model-provider-registry/v1"; "registry_id": string; "catalog": Catalog; "policy": Policy; "allowed_licenses": Array<string>; "sdk_pins": SdkPins; "providers": Array<Provider>; "models": Array<Model>; "purposes": Array<PurposeRoute> };
export type ResolveRequest = { "purpose": "answer" | "retest" | "material" | "document_check" | "embedding" | "companion" | "speech"; "lane": "fast" | "deep"; "model"?: ModelId | null; "fallback_mode"?: "none" | "explicit"; "fallback"?: Array<ModelId> };
export type EmbeddingIdentity = { "existing_model_id": string | null; "index_model_id": "text-embedding-qwen3-embedding-0.6b"; "preserved": boolean; "state": "PRESERVED" | "NO_EXISTING_BINDING"; "migration": "NOT_REQUIRED" | "NOT_PERFORMED"; "index_persisted": false; "dimension": "UNKNOWN"; "model_version": "UNVERIFIED"; "identity_basis": "FULL_V1_IDENTITY_MATCH" | "NO_V1_BINDING" };
export type LegacyConfiguration = { "source": "v1_model_configuration"; "read": true; "revision": number; "v1_purpose": "answer" | "retest" | "material" | "document_check" | "embedding" | "companion" | "none"; "binding_present": boolean; "profile_id": string | null; "credential_bound": boolean; "protocol_match": boolean | null; "model_match": boolean | null; "permission_gate": "machine.answer" | "search.semantic" | null; "permission_gate_state": "ENABLED" | "DISABLED" | "NO_KNOWN_GATE" | "NOT_EVALUATED"; "execution": "NOT_WIRED" | "EXISTING_CHANNEL_NOT_WIRED"; "note": string };
export type Readiness = { "registered": true; "sdk_pin_required": boolean; "sdk_installed": boolean; "execution": "NOT_WIRED" | "EXISTING_CHANNEL_NOT_WIRED"; "wired": false; "authorization": "NOT_GRANTED"; "invoked": false; "real_calls": 0; "classification": Array<"REGISTERED" | "SDK_NOT_INSTALLED" | "SDK_NOT_APPLICABLE" | "NOT_WIRED" | "EXISTING_CHANNEL_NOT_WIRED" | "NOT_GRANTED"> };
export type Execution = { "state": "NOT_WIRED" | "EXISTING_CHANNEL_NOT_WIRED"; "invoked": false; "real_calls": 0; "sdk_installed": boolean };
export type ResolvedProvider = { "id": ProviderId; "display_name": string; "kind": "cloud" | "local"; "license": "Apache-2.0" | "MIT" | "LicenseRef-AAOS-Local-Channel"; "adapter": string; "execution": "NOT_WIRED" | "EXISTING_CHANNEL_NOT_WIRED" };
export type FallbackCandidate = { "model_id": ModelId; "provider_id": ProviderId; "capability": "text" | "embedding" | "speech"; "execution": "NOT_WIRED" | "EXISTING_CHANNEL_NOT_WIRED" };
export type Fallback = { "mode": "none" | "explicit"; "candidates": Array<FallbackCandidate>; "attempted": Array<ModelId> };
export type ResolvedRoute = { "schema": "archeaxis.model-provider-resolution/v1"; "purpose": "answer" | "retest" | "material" | "document_check" | "embedding" | "companion" | "speech"; "lane": "fast" | "deep"; "required_capability": "text" | "embedding" | "speech"; "provider": ResolvedProvider; "model": Model; "sdk": SdkPin | null; "execution": Execution; "fallback": Fallback; "embedding_identity": EmbeddingIdentity | null; "legacy_configuration": LegacyConfiguration; "readiness": Readiness; "authorization": "NOT_GRANTED" };
export type Rejection = { "error": string; "message": string };
export type ModelProviderDtoByName = { ModelId: ModelId; ProviderId: ProviderId; Sha1: Sha1; Sha256: Sha256; SourceFile: SourceFile; LocalDuplicate: LocalDuplicate; Catalog: Catalog; Policy: Policy; SdkPin: SdkPin; SdkPins: SdkPins; Provider: Provider; Model: Model; PurposeRoute: PurposeRoute; Registry: Registry; ResolveRequest: ResolveRequest; EmbeddingIdentity: EmbeddingIdentity; LegacyConfiguration: LegacyConfiguration; Readiness: Readiness; Execution: Execution; ResolvedProvider: ResolvedProvider; FallbackCandidate: FallbackCandidate; Fallback: Fallback; ResolvedRoute: ResolvedRoute; Rejection: Rejection };
const definitions: Record<string,Schema> = {"ModelId":{"type":"string","pattern":"^[a-z0-9][a-z0-9-]*/[A-Za-z0-9][A-Za-z0-9._-]*$","maxLength":160},"ProviderId":{"type":"string","pattern":"^[a-z0-9][a-z0-9-]*$","maxLength":64},"Sha1":{"type":"string","pattern":"^[0-9a-f]{40}$"},"Sha256":{"type":"string","pattern":"^[0-9a-f]{64}$"},"SourceFile":{"type":"object","additionalProperties":false,"required":["path","blob","sha256","vendored_as"],"properties":{"path":{"type":"string","minLength":1,"maxLength":200},"blob":{"$ref":"#/$defs/Sha1"},"sha256":{"$ref":"#/$defs/Sha256"},"vendored_as":{"type":"string","pattern":"^upstream/[A-Za-z0-9._/-]+$","maxLength":200}}},"LocalDuplicate":{"type":"object","additionalProperties":false,"required":["path","vendored_as","local_duplicate_of","blob","sha256","note"],"properties":{"path":{"const":"providers.json"},"vendored_as":{"const":"upstream/providers.json"},"local_duplicate_of":{"const":"data/providers.json"},"blob":{"$ref":"#/$defs/Sha1"},"sha256":{"$ref":"#/$defs/Sha256"},"note":{"type":"string","minLength":1,"maxLength":320}}},"Catalog":{"type":"object","additionalProperties":false,"required":["package","version","repository","commit","package_path","license","license_file","license_blob","license_sha256","source_files","local_duplicates"],"properties":{"package":{"type":"string","minLength":1,"maxLength":128},"version":{"type":"string","pattern":"^[0-9]+\\.[0-9]+\\.[0-9]+$"},"repository":{"type":"string","minLength":1,"maxLength":256},"commit":{"$ref":"#/$defs/Sha1"},"package_path":{"type":"string","minLength":1,"maxLength":200},"license":{"const":"MIT"},"license_file":{"const":"LICENSE"},"license_blob":{"$ref":"#/$defs/Sha1"},"license_sha256":{"$ref":"#/$defs/Sha256"},"source_files":{"type":"array","minItems":8,"maxItems":8,"items":{"$ref":"#/$defs/SourceFile"}},"local_duplicates":{"type":"array","minItems":1,"maxItems":1,"items":{"$ref":"#/$defs/LocalDuplicate"}}}},"Policy":{"type":"object","additionalProperties":false,"required":["read_only","auto_enable","auto_authorize","credentials_included","real_prices","real_calls","implicit_fallback","notes"],"properties":{"read_only":{"const":true},"auto_enable":{"const":false},"auto_authorize":{"const":false},"credentials_included":{"const":false},"real_prices":{"const":false},"real_calls":{"const":false},"implicit_fallback":{"const":false},"notes":{"type":"array","minItems":1,"maxItems":16,"items":{"type":"string","minLength":1,"maxLength":320}}}},"SdkPin":{"type":"object","additionalProperties":false,"required":["name","language","version","license","upstream_commit","installed","installation_evidence","license_evidence"],"properties":{"name":{"type":"string","minLength":1,"maxLength":64},"language":{"enum":["python","node"]},"version":{"type":"string","pattern":"^[0-9]+\\.[0-9]+\\.[0-9]+$"},"license":{"enum":["Apache-2.0","MIT"]},"upstream_commit":{"anyOf":[{"$ref":"#/$defs/Sha1"},{"type":"null"}]},"installed":{"type":"boolean"},"installation_evidence":{"anyOf":[{"type":"string","minLength":1,"maxLength":320},{"type":"null"}]},"license_evidence":{"type":"string","minLength":1,"maxLength":320}}},"SdkPins":{"type":"object","additionalProperties":false,"required":["openai","anthropic","gemini","ollama","lmstudio","local-kokoro"],"properties":{"openai":{"anyOf":[{"$ref":"#/$defs/SdkPin"},{"type":"null"}]},"anthropic":{"anyOf":[{"$ref":"#/$defs/SdkPin"},{"type":"null"}]},"gemini":{"anyOf":[{"$ref":"#/$defs/SdkPin"},{"type":"null"}]},"ollama":{"anyOf":[{"$ref":"#/$defs/SdkPin"},{"type":"null"}]},"lmstudio":{"anyOf":[{"$ref":"#/$defs/SdkPin"},{"type":"null"}]},"local-kokoro":{"anyOf":[{"$ref":"#/$defs/SdkPin"},{"type":"null"}]}}},"Provider":{"type":"object","additionalProperties":false,"required":["id","display_name","kind","catalog_provider_id","license","adapter","execution","notes"],"properties":{"id":{"$ref":"#/$defs/ProviderId"},"display_name":{"type":"string","minLength":1,"maxLength":80},"kind":{"enum":["cloud","local"]},"catalog_provider_id":{"anyOf":[{"type":"string","minLength":1,"maxLength":64},{"type":"null"}]},"license":{"enum":["Apache-2.0","MIT","LicenseRef-AAOS-Local-Channel"]},"adapter":{"type":"string","minLength":1,"maxLength":80},"execution":{"enum":["NOT_WIRED","EXISTING_CHANNEL_NOT_WIRED"]},"notes":{"type":"string","minLength":1,"maxLength":320}}},"Model":{"type":"object","additionalProperties":false,"required":["id","provider_id","model_id","display_name","source","capabilities","context_window","max_output_tokens","qualification"],"properties":{"id":{"$ref":"#/$defs/ModelId"},"provider_id":{"$ref":"#/$defs/ProviderId"},"model_id":{"type":"string","minLength":1,"maxLength":160},"display_name":{"type":"string","minLength":1,"maxLength":160},"source":{"type":"string","minLength":1,"maxLength":160},"capabilities":{"type":"array","minItems":1,"maxItems":8,"uniqueItems":true,"items":{"enum":["text","vision","structured_output","tool_use","embedding","speech"]}},"context_window":{"anyOf":[{"type":"integer","minimum":1,"maximum":100000000},{"type":"null"}]},"max_output_tokens":{"anyOf":[{"type":"integer","minimum":1,"maximum":100000000},{"type":"null"}]},"qualification":{"enum":["NOT_QUALIFIED","EXISTING_LOCAL_CHANNEL","EXISTING_FIXED_IDENTITY"]}}},"PurposeRoute":{"type":"object","additionalProperties":false,"required":["purpose","capability","routes"],"properties":{"purpose":{"enum":["answer","retest","material","document_check","embedding","companion","speech"]},"capability":{"enum":["text","embedding","speech"]},"routes":{"type":"object","additionalProperties":false,"required":["fast","deep"],"properties":{"fast":{"$ref":"#/$defs/ModelId"},"deep":{"$ref":"#/$defs/ModelId"}}}}},"Registry":{"type":"object","additionalProperties":false,"required":["schema","registry_id","catalog","policy","allowed_licenses","sdk_pins","providers","models","purposes"],"properties":{"schema":{"const":"archeaxis.model-provider-registry/v1"},"registry_id":{"type":"string","minLength":1,"maxLength":128},"catalog":{"$ref":"#/$defs/Catalog"},"policy":{"$ref":"#/$defs/Policy"},"allowed_licenses":{"type":"array","minItems":1,"maxItems":8,"uniqueItems":true,"items":{"type":"string","minLength":1,"maxLength":80}},"sdk_pins":{"$ref":"#/$defs/SdkPins"},"providers":{"type":"array","minItems":6,"maxItems":16,"items":{"$ref":"#/$defs/Provider"}},"models":{"type":"array","minItems":1,"maxItems":64,"items":{"$ref":"#/$defs/Model"}},"purposes":{"type":"array","minItems":7,"maxItems":7,"items":{"$ref":"#/$defs/PurposeRoute"}}}},"ResolveRequest":{"type":"object","additionalProperties":false,"required":["purpose","lane"],"properties":{"purpose":{"enum":["answer","retest","material","document_check","embedding","companion","speech"]},"lane":{"enum":["fast","deep"]},"model":{"anyOf":[{"$ref":"#/$defs/ModelId"},{"type":"null"}]},"fallback_mode":{"enum":["none","explicit"]},"fallback":{"type":"array","maxItems":8,"items":{"$ref":"#/$defs/ModelId"}}}},"EmbeddingIdentity":{"type":"object","additionalProperties":false,"required":["existing_model_id","index_model_id","preserved","state","migration","index_persisted","dimension","model_version","identity_basis"],"properties":{"existing_model_id":{"anyOf":[{"type":"string","minLength":1,"maxLength":256},{"type":"null"}]},"index_model_id":{"const":"text-embedding-qwen3-embedding-0.6b"},"preserved":{"type":"boolean"},"state":{"enum":["PRESERVED","NO_EXISTING_BINDING"]},"migration":{"enum":["NOT_REQUIRED","NOT_PERFORMED"]},"index_persisted":{"const":false},"dimension":{"const":"UNKNOWN"},"model_version":{"const":"UNVERIFIED"},"identity_basis":{"enum":["FULL_V1_IDENTITY_MATCH","NO_V1_BINDING"]}}},"LegacyConfiguration":{"type":"object","additionalProperties":false,"required":["source","read","revision","v1_purpose","binding_present","profile_id","credential_bound","protocol_match","model_match","permission_gate","permission_gate_state","execution","note"],"properties":{"source":{"const":"v1_model_configuration"},"read":{"const":true},"revision":{"type":"integer","minimum":0,"maximum":9007199254740991},"v1_purpose":{"enum":["answer","retest","material","document_check","embedding","companion","none"]},"binding_present":{"type":"boolean"},"profile_id":{"anyOf":[{"type":"string","minLength":1,"maxLength":128},{"type":"null"}]},"credential_bound":{"type":"boolean"},"protocol_match":{"anyOf":[{"type":"boolean"},{"type":"null"}]},"model_match":{"anyOf":[{"type":"boolean"},{"type":"null"}]},"permission_gate":{"anyOf":[{"enum":["machine.answer","search.semantic"]},{"type":"null"}]},"permission_gate_state":{"enum":["ENABLED","DISABLED","NO_KNOWN_GATE","NOT_EVALUATED"]},"execution":{"enum":["NOT_WIRED","EXISTING_CHANNEL_NOT_WIRED"]},"note":{"type":"string","minLength":1,"maxLength":320}}},"Readiness":{"type":"object","additionalProperties":false,"required":["registered","sdk_pin_required","sdk_installed","execution","wired","authorization","invoked","real_calls","classification"],"properties":{"registered":{"const":true},"sdk_pin_required":{"type":"boolean"},"sdk_installed":{"type":"boolean"},"execution":{"enum":["NOT_WIRED","EXISTING_CHANNEL_NOT_WIRED"]},"wired":{"const":false},"authorization":{"const":"NOT_GRANTED"},"invoked":{"const":false},"real_calls":{"const":0},"classification":{"type":"array","minItems":3,"maxItems":5,"uniqueItems":true,"items":{"enum":["REGISTERED","SDK_NOT_INSTALLED","SDK_NOT_APPLICABLE","NOT_WIRED","EXISTING_CHANNEL_NOT_WIRED","NOT_GRANTED"]}}}},"Execution":{"type":"object","additionalProperties":false,"required":["state","invoked","real_calls","sdk_installed"],"properties":{"state":{"enum":["NOT_WIRED","EXISTING_CHANNEL_NOT_WIRED"]},"invoked":{"const":false},"real_calls":{"const":0},"sdk_installed":{"type":"boolean"}}},"ResolvedProvider":{"type":"object","additionalProperties":false,"required":["id","display_name","kind","license","adapter","execution"],"properties":{"id":{"$ref":"#/$defs/ProviderId"},"display_name":{"type":"string","minLength":1,"maxLength":80},"kind":{"enum":["cloud","local"]},"license":{"enum":["Apache-2.0","MIT","LicenseRef-AAOS-Local-Channel"]},"adapter":{"type":"string","minLength":1,"maxLength":80},"execution":{"enum":["NOT_WIRED","EXISTING_CHANNEL_NOT_WIRED"]}}},"FallbackCandidate":{"type":"object","additionalProperties":false,"required":["model_id","provider_id","capability","execution"],"properties":{"model_id":{"$ref":"#/$defs/ModelId"},"provider_id":{"$ref":"#/$defs/ProviderId"},"capability":{"enum":["text","embedding","speech"]},"execution":{"enum":["NOT_WIRED","EXISTING_CHANNEL_NOT_WIRED"]}}},"Fallback":{"type":"object","additionalProperties":false,"required":["mode","candidates","attempted"],"properties":{"mode":{"enum":["none","explicit"]},"candidates":{"type":"array","maxItems":8,"items":{"$ref":"#/$defs/FallbackCandidate"}},"attempted":{"type":"array","maxItems":0,"items":{"$ref":"#/$defs/ModelId"}}}},"ResolvedRoute":{"type":"object","additionalProperties":false,"required":["schema","purpose","lane","required_capability","provider","model","sdk","execution","fallback","embedding_identity","legacy_configuration","readiness","authorization"],"properties":{"schema":{"const":"archeaxis.model-provider-resolution/v1"},"purpose":{"enum":["answer","retest","material","document_check","embedding","companion","speech"]},"lane":{"enum":["fast","deep"]},"required_capability":{"enum":["text","embedding","speech"]},"provider":{"$ref":"#/$defs/ResolvedProvider"},"model":{"$ref":"#/$defs/Model"},"sdk":{"anyOf":[{"$ref":"#/$defs/SdkPin"},{"type":"null"}]},"execution":{"$ref":"#/$defs/Execution"},"fallback":{"$ref":"#/$defs/Fallback"},"embedding_identity":{"anyOf":[{"$ref":"#/$defs/EmbeddingIdentity"},{"type":"null"}]},"legacy_configuration":{"$ref":"#/$defs/LegacyConfiguration"},"readiness":{"$ref":"#/$defs/Readiness"},"authorization":{"const":"NOT_GRANTED"}}},"Rejection":{"type":"object","additionalProperties":false,"required":["error","message"],"properties":{"error":{"type":"string","minLength":1,"maxLength":64},"message":{"type":"string","minLength":1,"maxLength":512}}}};

type Schema = { [key: string]: any } | boolean;
const own = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v,i) => sameJson(v,b[i]));
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const keys=Object.keys(a); return keys.length===Object.keys(b).length && keys.every(k=>own(b,k)&&sameJson((a as Record<string,unknown>)[k],(b as Record<string,unknown>)[k]));
  }
  return false;
}
// Reject values JSON cannot faithfully carry (non-finite numbers, cycles, non-plain objects).
function isJson(value: unknown, stack = new Set<object>()): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (!value || typeof value !== "object" || stack.has(value) || Object.getOwnPropertySymbols(value).length) return false;
  if (!Array.isArray(value) && Object.getPrototypeOf(value)!==Object.prototype && Object.getPrototypeOf(value)!==null) return false;
  stack.add(value);
  let valid: boolean;
  if (Array.isArray(value)) valid=Object.keys(value).length===value.length && Object.getOwnPropertyNames(value).length===value.length+1 && Array.from({length:value.length},(_,i)=>{const d=Object.getOwnPropertyDescriptor(value,String(i));return !!d&&own(d,"value")&&isJson(d.value,stack);}).every(Boolean);
  else valid=Object.keys(value).length===Object.getOwnPropertyNames(value).length && Object.keys(value).every(k=>{const d=Object.getOwnPropertyDescriptor(value,k);return !!d&&own(d,"value")&&isJson(d.value,stack);});
  stack.delete(value); return valid;
}
function validate(node: Schema, value: unknown): boolean {
  if (node===true) return true;
  if (node===false) return false;
  if (node.$ref) {
    const name=node.$ref.replace(/^#\/\$defs\//,"");
    if (!own(definitions,name) || !validate(definitions[name],value)) return false;
  }
  if (own(node,"const") && !sameJson(node.const,value)) return false;
  if (node.enum && !node.enum.some((v:unknown)=>sameJson(v,value))) return false;
  if (node.anyOf && !node.anyOf.some((child:Schema)=>validate(child,value))) return false;
  if (node.oneOf && node.oneOf.filter((child:Schema)=>validate(child,value)).length!==1) return false;
  if (node.allOf && !node.allOf.every((child:Schema)=>validate(child,value))) return false;
  if (node.not && validate(node.not,value)) return false;
  if (Array.isArray(node.type)) {
    if (!node.type.some((type:string)=>validate({...node,type},value))) return false;
  } else if (node.type) {
    switch(node.type) {
      case "null": if(value!==null)return false;break;
      case "boolean": if(typeof value!=="boolean")return false;break;
      case "number": if(typeof value!=="number"||!Number.isFinite(value))return false;break;
      case "integer": if(typeof value!=="number"||!Number.isSafeInteger(value))return false;break;
      case "string": if(typeof value!=="string")return false;break;
      case "array": if(!Array.isArray(value))return false;break;
      case "object": if(!value||typeof value!=="object"||Array.isArray(value))return false;break;
      default: return false;
    }
  }
  if (typeof value==="number") {
    if(node.minimum!==undefined&&value<node.minimum)return false;
    if(node.maximum!==undefined&&value>node.maximum)return false;
    if(node.exclusiveMinimum!==undefined&&value<=node.exclusiveMinimum)return false;
    if(node.exclusiveMaximum!==undefined&&value>=node.exclusiveMaximum)return false;
    if(node.multipleOf!==undefined&&!Number.isInteger(value/node.multipleOf))return false;
  }
  if (typeof value==="string") {
    const length=Array.from(value).length;
    if(node.minLength!==undefined&&length<node.minLength)return false;
    if(node.maxLength!==undefined&&length>node.maxLength)return false;
    if(node.pattern!==undefined&&!new RegExp(node.pattern,"u").test(value))return false;
  }
  if (Array.isArray(value)) {
    if(node.minItems!==undefined&&value.length<node.minItems)return false;
    if(node.maxItems!==undefined&&value.length>node.maxItems)return false;
    if(Array.isArray(node.prefixItems)) {
      for(let i=0;i<node.prefixItems.length;i++) { if(i<value.length && !validate(node.prefixItems[i],value[i])) return false; }
    }
    if(node.items===false) {
      if(value.length>((Array.isArray(node.prefixItems))?node.prefixItems.length:0)) return false;
    } else if(node.items!==undefined && !value.every(v=>validate(node.items,v))) return false;
    if(node.uniqueItems&&value.some((v,i)=>value.slice(0,i).some(p=>sameJson(v,p)))) return false;
  }
  if(value&&typeof value==="object"&&!Array.isArray(value)) {
    const keys=Object.keys(value),properties=node.properties??{};
    if(node.minProperties!==undefined&&keys.length<node.minProperties)return false;
    if(node.maxProperties!==undefined&&keys.length>node.maxProperties)return false;
    if(node.required&&!node.required.every((k:string)=>own(value,k)))return false;
    for (const key of keys) {
      const item=(value as Record<string,unknown>)[key];
      if(own(properties,key)) {if(!validate(properties[key],item))return false;}
      else if(node.additionalProperties===false)return false;
      else if(typeof node.additionalProperties==="object"&&!validate(node.additionalProperties,item))return false;
    }
  }
  return true;
}
export function assertModelProviderDto<T>(name: keyof ModelProviderDtoByName, value: unknown): T {
  let valid=false;
  try { valid=own(definitions,name)&&isJson(value)&&validate(definitions[name],value); } catch { valid=false; }
  if(!valid) throw new Error(`Invalid model-provider contract: ${name}`);
  return value as T;
}
